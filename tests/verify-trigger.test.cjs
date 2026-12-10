'use strict';

// verify-gate chỉ chạy khi đang dùng execute-plan hoặc fix-bug.
const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, '..', 'hooks', 'verify-gate.cjs');
const FAIL = 'node -e "console.error(\'a.txt:1 boom\');process.exit(1)"';

const typed = (name) => ({
  hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: name,
});
const called = (skill, extra = {}) => ({
  hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill }, ...extra,
});

function startSession() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vt-repo-'));
  const git = (...args) => assert.strictEqual(spawnSync('git', args, { cwd: dir }).status, 0);
  fs.mkdirSync(path.join(dir, '.claude'));
  fs.writeFileSync(path.join(dir, '.claude', 'verify.json'), JSON.stringify({ commands: [FAIL] }));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  git('add', '.');
  git('commit', '-qm', 'init');

  const sessionId = `v-${process.pid}-${Math.random().toString(36).slice(2)}`;
  const run = (mode, extra = {}) => spawnSync('node', [HOOK, mode], {
    input: JSON.stringify({ session_id: sessionId, cwd: dir, ...extra }),
    encoding: 'utf8',
    env: { ...process.env, DEV_KIT_VERIFY: '' },
  });
  run('baseline', { source: 'startup' });
  return {
    edit: (text) => fs.writeFileSync(path.join(dir, 'a.txt'), text),
    start: (source) => run('baseline', { source }),
    skill(event) {
      const res = run('skill', event);
      // stdout của UserPromptExpansion bị đưa vào context của Claude → phải rỗng.
      assert.deepStrictEqual([res.status, res.stdout, res.stderr], [0, '', '']);
    },
    stop: () => run('stop').status,
  };
}

// Gọi lần lượt các skill, sửa file, rồi trả về exit code của Stop (2 = verify đã chạy và chặn).
function stopAfter(...events) {
  const session = startSession();
  events.forEach((event) => session.skill(event));
  session.edit('changed\n');
  return session.stop();
}

test('không gọi skill nào → không verify', () => {
  assert.strictEqual(stopAfter(), 0);
});

for (const name of ['dev-kit:execute-plan', 'dev-kit:fix-bug', 'fix-bug']) {
  test(`${name}: user gõ hoặc Claude tự gọi → verify`, () => {
    assert.strictEqual(stopAfter(typed(name)), 2);
    assert.strictEqual(stopAfter(called(name)), 2);
  });
}

test('skill khác, kể cả skill trùng tên của plugin khác → không verify', () => {
  for (const name of ['dev-kit:explain-code', 'dev-kit:setup', 'other:fix-bug']) {
    assert.strictEqual(stopAfter(typed(name)), 0, name);
    assert.strictEqual(stopAfter(called(name)), 0, name);
  }
});

test('chuyển từ fix-bug sang skill khác → ngừng verify', () => {
  assert.strictEqual(stopAfter(typed('dev-kit:fix-bug'), typed('dev-kit:explain-code')), 0);
  assert.strictEqual(stopAfter(typed('dev-kit:fix-bug'), called('dev-kit:explain-code')), 0);
});

test('commit/code-review: Claude tự gọi → giữ nguyên, user gõ → ngừng verify', () => {
  for (const name of ['dev-kit:commit', 'dev-kit:code-review']) {
    assert.strictEqual(stopAfter(typed('dev-kit:execute-plan'), called(name)), 2, name);
    assert.strictEqual(stopAfter(typed('dev-kit:execute-plan'), typed(name)), 0, name);
    assert.strictEqual(stopAfter(called(name)), 0, name);
  }
});

test('run-task: user gõ hoặc Claude tự gọi → verify', () => {
  assert.strictEqual(stopAfter(typed('dev-kit:run-task')), 2);
  assert.strictEqual(stopAfter(called('dev-kit:run-task')), 2);
});

test('run-task tự gọi check-spec, write-plan, execute-plan, recheck-spec → gate không tắt giữa chừng', () => {
  const steps = ['dev-kit:check-spec', 'dev-kit:write-plan', 'dev-kit:execute-plan', 'dev-kit:recheck-spec'];
  assert.strictEqual(stopAfter(typed('dev-kit:run-task'), ...steps.map((name) => called(name))), 2);
});

test('check-spec, write-plan, recheck-spec: user gõ → ngừng verify; Claude tự gọi khi gate tắt → không verify', () => {
  for (const name of ['dev-kit:check-spec', 'dev-kit:write-plan', 'dev-kit:recheck-spec']) {
    assert.strictEqual(stopAfter(typed('dev-kit:run-task'), typed(name)), 0, name);
    assert.strictEqual(stopAfter(called(name)), 0, name);
  }
});

test('run-task: file đổi trước khi gọi execute-plan (vd test chấp nhận) vẫn được verify', () => {
  const session = startSession();
  session.skill(typed('dev-kit:run-task'));
  session.skill(called('dev-kit:check-spec'));
  session.edit('test chấp nhận\n');
  session.skill(called('dev-kit:execute-plan'));
  assert.strictEqual(session.stop(), 2);
});

test('skill do subagent gọi và prompt MCP → giữ nguyên trạng thái', () => {
  const subagent = { agent_id: 'agent-1' };
  const mcpPrompt = { ...typed('mcp__x__y'), expansion_type: 'mcp_prompt' };
  assert.strictEqual(stopAfter(called('dev-kit:fix-bug', subagent)), 0);
  assert.strictEqual(stopAfter(typed('dev-kit:fix-bug'), called('dev-kit:setup', subagent), mcpPrompt), 2);
});

test('thay đổi có từ trước khi gọi skill → chỉ verify khi có thay đổi mới', () => {
  const session = startSession();
  session.edit('trước fix-bug\n');
  session.skill(typed('dev-kit:fix-bug'));
  assert.strictEqual(session.stop(), 0);
  session.edit('sau fix-bug\n');
  assert.strictEqual(session.stop(), 2);
});

test('gọi lại skill khi gate đang bật → không bỏ qua lỗi chưa sửa', () => {
  const session = startSession();
  session.skill(typed('dev-kit:execute-plan'));
  session.edit('changed\n');
  session.skill(called('dev-kit:fix-bug'));
  assert.strictEqual(session.stop(), 2);
});

test('resume giữ gate đang bật; startup và clear thì tắt', () => {
  for (const [source, expected] of [['resume', 2], ['startup', 0], ['clear', 0]]) {
    const session = startSession();
    session.skill(typed('dev-kit:fix-bug'));
    session.start(source);
    session.edit('changed\n');
    assert.strictEqual(session.stop(), expected, source);
  }
});
