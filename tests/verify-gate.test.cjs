'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'hooks', 'verify-gate.cjs');

function makeRepo(commands) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vg-repo-'));
  const git = (...args) => spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'test');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'one\n');
  if (commands) {
    fs.mkdirSync(path.join(dir, '.claude'));
    fs.writeFileSync(path.join(dir, '.claude', 'verify.json'), JSON.stringify({ commands, maxAttempts: 2 }));
  }
  git('add', '.');
  git('commit', '-qm', 'init');
  return dir;
}

function hook(mode, dir, sessionId, env = {}, extra = {}) {
  return spawnSync('node', [SCRIPT, mode], {
    input: JSON.stringify({ session_id: sessionId, cwd: dir, ...extra }),
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

// Mở phiên rồi gọi fix-bug để bật gate.
function startGated(dir, sessionId) {
  hook('baseline', dir, sessionId);
  hook('skill', dir, sessionId, {}, {
    hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'dev-kit:fix-bug',
  });
}

const uid = () => `t-${process.pid}-${Math.random().toString(36).slice(2)}`;
// Lệnh chạy cả repo, báo lỗi ở a.txt (file mà các test sửa).
const FAIL = 'node -e "console.error(\'a.txt:1 lint boom\');process.exit(1)"';
const PASS = 'node -e "process.exit(0)"';

test('không có verify.json → cho qua', () => {
  const dir = makeRepo(null);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  assert.strictEqual(hook('stop', dir, uid()).status, 0);
});

test('không thay đổi so với baseline → không chạy verify', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  assert.strictEqual(hook('stop', dir, sid).status, 0);
});

test('có thay đổi + verify fail → exit 2 kèm output', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  const res = hook('stop', dir, sid);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /lint boom/);
});

test('fail quá maxAttempts → cho dừng với systemMessage', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  assert.strictEqual(hook('stop', dir, sid).status, 2);
  assert.strictEqual(hook('stop', dir, sid).status, 2);
  const res = hook('stop', dir, sid);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /systemMessage/);
});

test('verify pass → lần stop sau cùng trạng thái không chạy lại', () => {
  const dir = makeRepo([PASS]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x\n');
  assert.strictEqual(hook('stop', dir, sid).status, 0);
  fs.writeFileSync(path.join(dir, '.claude', 'verify.json'), JSON.stringify({ commands: [FAIL] }));
  // verify.json đổi nhưng nằm trong .claude/ đã commit → diff đổi → chạy lại và fail
  assert.strictEqual(hook('stop', dir, sid).status, 2);
});

test('DEV_KIT_VERIFY=off → cho qua', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  assert.strictEqual(hook('stop', dir, sid, { DEV_KIT_VERIFY: 'off' }).status, 0);
});

// Lệnh {files} fail nếu có file .txt chứa BAD. dirty.txt và new.txt đã có lỗi trước khi gọi skill.
function makeRepoWithDirtyFiles() {
  const dir = makeRepo([{ run: 'node check.cjs {files}', ext: ['.txt'] }]);
  fs.writeFileSync(path.join(dir, 'check.cjs'), `
    const bad = process.argv.slice(2).filter((f) => require('node:fs').readFileSync(f, 'utf8').includes('BAD'));
    console.log(bad.join(' '));
    process.exit(bad.length ? 1 : 0);
  `);
  fs.writeFileSync(path.join(dir, 'dirty.txt'), 'ok\n');
  spawnSync('git', ['add', '.'], { cwd: dir });
  spawnSync('git', ['commit', '-qm', 'setup'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'dirty.txt'), 'BAD\n');
  fs.writeFileSync(path.join(dir, 'new.txt'), 'BAD\n');
  return dir;
}

test('file sửa dở từ trước khi gọi skill, không đổi thêm → không bị tính, kể cả sau resume', () => {
  const dir = makeRepoWithDirtyFiles();
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'fixed\n');
  assert.strictEqual(hook('stop', dir, sid).status, 0);

  hook('baseline', dir, sid, {}, { source: 'resume' });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'BAD\n');
  const res = hook('stop', dir, sid);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /- a\.txt/);
  assert.doesNotMatch(res.stderr, /dirty\.txt|new\.txt/);
});

test('file sửa dở từ trước nhưng bị sửa thêm sau khi gọi skill → vẫn bị tính', () => {
  for (const file of ['dirty.txt', 'new.txt']) {
    const dir = makeRepoWithDirtyFiles();
    const sid = uid();
    startGated(dir, sid);
    fs.writeFileSync(path.join(dir, file), 'BAD, sửa thêm\n');
    const res = hook('stop', dir, sid);
    assert.strictEqual(res.status, 2, file);
    assert.ok(res.stderr.includes(`- ${file}`), file);
  }
});

function skip(dir, sessionId, files = []) {
  return spawnSync('node', [SCRIPT, 'skip', sessionId, ...files], { cwd: dir, encoding: 'utf8' });
}

test('verify fail → thông báo có lệnh skip kèm session id', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  const res = hook('stop', dir, sid);
  assert.strictEqual(res.status, 2);
  assert.ok(res.stderr.includes(`skip ${sid}`));
});

test('user bảo skip → dừng ngay, không lặp tới maxAttempts; file lỗi sửa tiếp thì kiểm tra lại', () => {
  const dir = makeRepo([FAIL]);
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
  assert.strictEqual(hook('stop', dir, sid).status, 2);
  const res = skip(dir, sid);
  assert.strictEqual(res.status, 0);
  assert.match(res.stdout, /- a\.txt/);
  assert.strictEqual(hook('stop', dir, sid).status, 0);

  // Sửa file khác: a.txt đã skip không làm chặn lại.
  fs.writeFileSync(path.join(dir, 'b.txt'), 'new\n');
  assert.strictEqual(hook('stop', dir, sid).status, 0);

  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed again\n');
  assert.strictEqual(hook('stop', dir, sid).status, 2);
});

test('skip chỉ bỏ qua file có lỗi, file lỗi khác vẫn bị chặn', () => {
  const dir = makeRepoWithDirtyFiles();
  const sid = uid();
  startGated(dir, sid);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'BAD\n');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'ok\n');
  assert.strictEqual(hook('stop', dir, sid).status, 2);
  skip(dir, sid);
  assert.strictEqual(hook('stop', dir, sid).status, 0);

  fs.writeFileSync(path.join(dir, 'b.txt'), 'BAD\n');
  const res = hook('stop', dir, sid);
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /- b\.txt/);
  assert.doesNotMatch(res.stderr, /- a\.txt/);
});
