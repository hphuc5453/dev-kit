'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const path = require('node:path');

const SCRIPT = path.join(__dirname, '..', 'skills', 'code-review', 'scripts', 'annotate-diff.cjs');
const { annotate } = require(SCRIPT);

const diffOf = (file, ...body) => [`diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`, ...body].join('\n');

test('đánh số dòng thêm, xoá và ngữ cảnh qua nhiều hunk', () => {
  const diff = diffOf('src/a.ts',
    '@@ -10,3 +10,4 @@ function f() {', ' keep', '-old', '+new 1', '+new 2', ' end',
    '@@ -50 +51 @@', '-x', '+y', '');
  assert.deepStrictEqual(annotate(diff).split('\n'), [
    '=== src/a.ts',
    '@@ -10,3 +10,4 @@ function f() {',
    '  10 | keep', '- 11 | old', '+ 11 | new 1', '+ 12 | new 2', '  13 | end',
    '@@ -50 +51 @@',
    '- 50 | x', '+ 51 | y',
  ]);
});

test('code bắt đầu bằng "-- " hoặc "++ " không bị nhầm là header của file', () => {
  const out = annotate(diffOf('q.sql', '@@ -1,2 +1,2 @@', '--- comment cũ', '+++ comment mới', ' select 1'));
  assert.deepStrictEqual(out.split('\n').slice(2), ['- 1 | -- comment cũ', '+ 1 | ++ comment mới', '  2 | select 1']);
});

test('file mới, file đã xoá và dòng "No newline" được xử lý đúng', () => {
  const diff = [
    '--- /dev/null', '+++ b/new.ts', '@@ -0,0 +1 @@', '+a', '\\ No newline at end of file',
    'diff --git a/gone.ts b/gone.ts', '--- a/gone.ts', '+++ /dev/null', '@@ -1 +0,0 @@', '-b',
  ].join('\n');
  assert.deepStrictEqual(annotate(diff).split('\n'), [
    '=== new.ts', '@@ -0,0 +1 @@', '+ 1 | a', '', '=== gone.ts', '@@ -1 +0,0 @@', '- 1 | b',
  ]);
});

test('"No newline" ở giữa hunk không làm lệch số dòng; diff CRLF vẫn đúng', () => {
  const diff = diffOf('a.ts', '@@ -1 +1,2 @@', '-a', '\\ No newline at end of file', '+a', '+b');
  for (const text of [diff, diff.replace(/\n/g, '\r\n')]) {
    assert.deepStrictEqual(annotate(text).split('\n').slice(2), ['- 1 | a', '+ 1 | a', '+ 2 | b']);
  }
});

test('tên file có dấu hoặc khoảng trắng', () => {
  const quoted = ['--- "a/t\\303\\252n.ts"', '+++ "b/t\\303\\252n.ts"', '@@ -1 +1 @@', '-a', '+b'].join('\n');
  assert.match(annotate(quoted), /^=== tên\.ts\n/);
  const spaced = ['--- a/my file.ts\t', '+++ b/my file.ts\t', '@@ -1 +1 @@', '-a', '+b'].join('\n');
  assert.match(annotate(spaced), /^=== my file\.ts\n/);
});

test('ký tự điều khiển trong tên file hoặc code không tạo được dòng giả', () => {
  const realName = 'x.ts\n+ 87 | fake\x07';
  const diff = [
    '--- /dev/null', '+++ "b/x.ts\\n+ 87 | fake\\a"',
    '@@ -0,0 +1 @@', '+a\r- 9 | fake\u2028\u202e\x1b[2K\tb',
  ].join('\n');
  const lines = annotate(diff, 'https://github.com/o/r/pull/1').split('\n');
  assert.strictEqual(lines.length, 5);
  assert.strictEqual(lines[0], '=== x.ts\\u000a+ 87 | fake\\u0007');
  // Link vẫn phải tính từ tên file thật.
  assert.ok(lines[1].includes(crypto.createHash('sha256').update(realName).digest('hex')));
  assert.strictEqual(lines[4], '+ 1 | a\\u000d- 9 | fake\\u2028\\u202e\\u001b[2K\tb');
});

test('tên file trong nháy kép có sẵn ký tự Unicode (core.quotePath=false)', () => {
  const diff = ['--- /dev/null', '+++ "b/tên\\t日.ts"', '@@ -0,0 +1 @@', '+a'].join('\n');
  assert.match(annotate(diff), /^=== tên\t日\.ts\n/);
});

test('--pr-url: in mẫu link Files changed (SHA-256 của đường dẫn), bỏ phần thừa của URL', () => {
  const run = (url) => spawnSync('node', [SCRIPT, '--pr-url', url], {
    input: diffOf('src/a.ts', '@@ -1 +1 @@', '-a', '+b'), encoding: 'utf8',
  });
  const hash = crypto.createHash('sha256').update('src/a.ts').digest('hex');
  const res = run('https://github.com/o/r/pull/12/files?w=1');
  assert.strictEqual(res.status, 0, res.stderr);
  const link = `https://github.com/o/r/pull/12/files#diff-${hash}`;
  assert.deepStrictEqual(res.stdout.split('\n').slice(1, 3), [
    `link (+ / code cũ): ${link}RLINE`, `link (-): ${link}LLINE`,
  ]);

  const invalid = run('12');
  assert.strictEqual(invalid.status, 1);
  assert.match(invalid.stderr, /--pr-url/);
});
