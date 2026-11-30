'use strict';

// verify-gate chỉ được chặn vì lỗi ở file đã thay đổi.
const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const HOOK = path.join(__dirname, '..', 'hooks', 'verify-gate.cjs');

function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), content);
  }
}

function git(dir, ...args) {
  const res = spawnSync('git', args, { cwd: dir, encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stderr);
}

// Repo đã commit `files`; script nằm ngoài repo đóng vai lệnh lint/typecheck/test.
function setup(files, scriptBody, buildCommands) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vs-repo-'));
  const script = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vs-bin-')), 'check.cjs');
  fs.writeFileSync(script, scriptBody);
  const config = JSON.stringify({ commands: buildCommands(`node "${script}"`) });
  write(dir, { ...files, '.claude/verify.json': config });
  git(dir, 'init', '-q');
  git(dir, 'config', 'user.email', 'test@example.com');
  git(dir, 'config', 'user.name', 'test');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'init');

  const sessionId = `s-${process.pid}-${Math.random().toString(36).slice(2)}`;
  const run = (mode, extra = {}) => spawnSync('node', [HOOK, mode], {
    input: JSON.stringify({ session_id: sessionId, cwd: dir, ...extra }),
    encoding: 'utf8',
    env: { ...process.env, DEV_KIT_VERIFY: '' },
  });
  run('baseline');
  run('skill', { hook_event_name: 'PostToolUse', tool_name: 'Skill', tool_input: { skill: 'dev-kit:execute-plan' } });
  return { dir, baseline: () => run('baseline', { source: 'resume' }), stop: () => run('stop') };
}

const printAndFail = (lines) => `console.log(${JSON.stringify(lines.join('\n'))}); process.exitCode = 1;`;
const ECHO_ARGS = 'console.log("ARGS=" + JSON.stringify(process.argv.slice(2))); process.exitCode = 1;';
const argsOf = (res) => JSON.parse(res.stderr.match(/ARGS=(.*)/)[1]);

function assertAllowed(res) {
  assert.strictEqual(res.status, 0, res.stderr);
  assert.strictEqual(res.stdout, '');
}

test('lệnh cả repo chỉ báo lỗi ở file không đổi → không chặn, báo user một lần', () => {
  const repo = setup(
    { 'src/mine.ts': '1', 'src/other.ts': '1' },
    printAndFail(['src/other.ts(1,1): error TS1']),
    (cmd) => [cmd],
  );
  write(repo.dir, { 'src/mine.ts': '2' });
  const res = repo.stop();
  assert.strictEqual(res.status, 0);
  assert.match(JSON.parse(res.stdout).systemMessage, /không chặn/);
  assertAllowed(repo.stop());
});

test('lệnh cả repo báo lỗi ở cả hai (đường dẫn tuyệt đối) → chỉ gửi lỗi của file đã đổi', () => {
  const repo = setup(
    { 'src/mine.ts': '1', 'src/other.ts': '1' },
    `const path = require('node:path');
     for (const name of ['other', 'mine']) {
       console.log(path.resolve('src', name + '.ts'));
       console.log('  1:1  error  problem-in-' + name);
       console.log('');
     }
     process.exitCode = 1;`,
    (cmd) => [cmd],
  );
  write(repo.dir, { 'src/mine.ts': '2' });
  const res = repo.stop();
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /problem-in-mine/);
  assert.doesNotMatch(res.stderr, /other/);
  assert.match(res.stderr, /KHÔNG sửa file khác/);
});

test('chỉ khớp trọn đường dẫn và bỏ qua dòng PASS', () => {
  const repo = setup(
    { 'a.ts': '1' },
    printAndFail(['data.ts:1 e', 'a.tsx:1 e', 'lib/a.ts:1 e', 'a.ts.snap e', 'PASS a.ts']),
    (cmd) => [cmd],
  );
  write(repo.dir, { 'a.ts': '2' });
  assert.strictEqual(repo.stop().status, 0);
});

test('lỗi ngoài phạm vi ở lệnh đầu không che lỗi của file đã đổi ở lệnh sau', () => {
  const repo = setup(
    { 'mine.ts': '1' },
    'console.log(process.argv[2] + ":1 error"); process.exitCode = 1;',
    (cmd) => [`${cmd} other.ts`, `${cmd} mine.ts`],
  );
  write(repo.dir, { 'mine.ts': '2' });
  assert.strictEqual(repo.stop().status, 2);
});

test('{files}: gồm file sửa và file mới; trừ file không đổi, đã xoá, sai ext', () => {
  const repo = setup(
    { 'src/mine.ts': '1', 'src/other.ts': '1', 'src/gone.ts': '1', 'note.md': '1' },
    ECHO_ARGS,
    (cmd) => [{ run: `${cmd} {files}`, ext: ['.ts'] }],
  );
  const special = "src/mới & lạ $x it's.ts";
  write(repo.dir, { 'src/mine.ts': '2', [special]: '1', '-flag.ts': '1', '@args.ts': '1', 'note.md': '2' });
  fs.rmSync(path.join(repo.dir, 'src/gone.ts'));
  const res = repo.stop();
  assert.strictEqual(res.status, 2);
  assert.deepStrictEqual(argsOf(res).sort(), ['./-flag.ts', './@args.ts', './src/mine.ts', `./${special}`].sort());
});

test('{files}: không có file phù hợp → bỏ qua lệnh', () => {
  const repo = setup({ 'note.md': '1' }, ECHO_ARGS, (cmd) => [{ run: `${cmd} {files}`, ext: ['.ts'] }]);
  write(repo.dir, { 'note.md': '2' });
  assertAllowed(repo.stop());
});

test('{files}: danh sách dài được chia nhiều lượt, lỗi ở lượt cuối vẫn bị bắt', () => {
  const repo = setup(
    { 'keep.ts': '1' },
    'if (process.argv.some((a) => a.includes("f299"))) { console.log("last batch"); process.exitCode = 1; }',
    (cmd) => [`${cmd} {files}`],
  );
  const names = Array.from({ length: 300 }, (_, i) => `${'long-name-'.repeat(4)}f${String(i).padStart(3, '0')}.ts`);
  write(repo.dir, Object.fromEntries(names.map((name) => [name, '1'])));
  const res = repo.stop();
  assert.strictEqual(res.status, 2);
  assert.match(res.stderr, /last batch/);
});

test('cwd + {files}: chỉ lấy file trong package, đường dẫn tính từ package', () => {
  const repo = setup(
    { 'packages/web/a.ts': '1', 'packages/api/a.ts': '1' },
    ECHO_ARGS,
    (cmd) => [{ run: `${cmd} {files}`, cwd: './packages/web/' }],
  );
  write(repo.dir, { 'packages/api/a.ts': '2' });
  assertAllowed(repo.stop());
  write(repo.dir, { 'packages/web/a.ts': '2', 'packages/web/@args.ts': '1' });
  const res = repo.stop();
  assert.strictEqual(res.status, 2);
  assert.deepStrictEqual(argsOf(res).sort(), ['./@args.ts', './a.ts']);
});

test('{files}: tên chứa %VAR% không bị shell thay; Windows báo là chưa kiểm tra', (t) => {
  process.env.VS_EXPAND = '" & echo INJECTED> injected.txt & rem "';
  t.after(() => delete process.env.VS_EXPAND);
  const repo = setup({ 'keep.ts': '1' }, ECHO_ARGS, (cmd) => [`${cmd} {files}`]);
  const name = '%VS_EXPAND%.ts';
  write(repo.dir, { [name]: '1' });

  const res = repo.stop();
  assert.ok(!fs.existsSync(path.join(repo.dir, 'injected.txt')));
  if (process.platform !== 'win32') {
    assert.deepStrictEqual(argsOf(res), [`./${name}`]);
    return;
  }
  assert.strictEqual(res.status, 0, res.stderr);
  const { systemMessage } = JSON.parse(res.stdout);
  assert.match(systemMessage, /CHƯA kiểm tra/);
  assert.ok(systemMessage.includes(name));

  // File an toàn trong cùng lệnh vẫn được kiểm tra.
  write(repo.dir, { 'keep.ts': '2' });
  const mixed = repo.stop();
  assert.strictEqual(mixed.status, 2);
  assert.deepStrictEqual(argsOf(mixed), ['./keep.ts']);
});

test('cwd + lệnh cả package: nhận ra đường dẫn tính từ package', () => {
  const repo = setup(
    { 'packages/web/src/a.ts': '1' },
    printAndFail(['src/a.ts(1,1): error TS1']),
    (cmd) => [{ run: cmd, cwd: 'packages/web' }],
  );
  write(repo.dir, { 'packages/web/src/a.ts': '2' });
  assert.strictEqual(repo.stop().status, 2);
});

test('working tree sạch sau khi commit → không chạy verify', () => {
  const repo = setup({ 'a.ts': '1' }, printAndFail(['a.ts:1 error']), (cmd) => [cmd]);
  write(repo.dir, { 'a.ts': '2' });
  repo.baseline();
  git(repo.dir, 'commit', '-qam', 'change');
  assertAllowed(repo.stop());
});
