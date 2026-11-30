#!/usr/bin/env node
// Đánh số từng dòng của unified diff (đọc từ stdin) để code-review trỏ đúng dòng gây lỗi:
//   "+ 87 | code"  dòng mới thêm (số dòng ở bản mới)
//   "- 83 | code"  dòng đã xoá   (số dòng ở bản cũ)
//   "  86 | code"  code cũ, chỉ là ngữ cảnh (số dòng ở bản mới)
// --pr-url <url PR GitHub>: in thêm mẫu link tới từng dòng trong tab "Files changed";
// chỉ cần thay LINE bằng số dòng (R = bản mới, L = bản cũ).
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const PR_URL = /^https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/\d+/;
const ESCAPES = {
  a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', '"': '"', '\\': '\\',
};
// Ký tự điều khiển (trừ tab), xuống dòng Unicode và đổi chiều chữ: có thể tạo dòng giả hoặc che nội dung.
const UNSAFE = /[\x00-\x08\x0a-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

// Git đặt tên file có dấu trong nháy kép và đổi từng byte thành \ooo (bát phân).
function unquotePath(text) {
  if (!text.startsWith('"')) return text.replace(/\t$/, '');
  const quoted = Buffer.from(text.slice(1, text.lastIndexOf('"'))).toString('latin1');
  const bytes = quoted.replace(/\\([0-7]{3}|.)/g, (_, code) =>
    (code.length === 3 ? String.fromCharCode(parseInt(code, 8)) : ESCAPES[code] ?? code));
  return Buffer.from(bytes, 'latin1').toString('utf8');
}

// Tên file và code trong PR là dữ liệu không tin cậy: mỗi mục chỉ được in thành đúng một dòng.
function escapeUnsafe(text) {
  return text.replace(UNSAFE, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function filePath(line) {
  const name = unquotePath(line.slice(4));
  return name === '/dev/null' ? null : name.replace(/^[ab]\//, '');
}

function fileHeader(file, prUrl) {
  const header = ['', `=== ${file}`];
  if (prUrl) {
    const hash = crypto.createHash('sha256').update(file).digest('hex');
    const link = `${prUrl}/files#diff-${hash}`;
    header.push(`link (+ / code cũ): ${link}RLINE`, `link (-): ${link}LLINE`);
  }
  return header;
}

function startHunk(match) {
  const [oldLine, oldLeft, newLine, newLeft] = match.slice(1).map((value) => Number(value ?? 1));
  return { oldLine, oldLeft, newLine, newLeft };
}

// Đếm theo header @@ nên dòng code bắt đầu bằng "--" hay "++" không bị nhầm là header của file.
function annotateLine(line, hunk) {
  const sign = line[0] || ' ';
  if (sign === '\\') return null; // "\ No newline at end of file"
  const number = sign === '-' ? hunk.oldLine : hunk.newLine;
  if (sign !== '+') {
    hunk.oldLine += 1;
    hunk.oldLeft -= 1;
  }
  if (sign !== '-') {
    hunk.newLine += 1;
    hunk.newLeft -= 1;
  }
  return `${sign} ${number} | ${line.slice(1)}`;
}

function annotate(diff, prUrl) {
  const out = [];
  let oldPath = null;
  let hunk = null;
  for (const line of diff.split(/\r?\n/)) {
    if (hunk && (hunk.oldLeft > 0 || hunk.newLeft > 0)) {
      const annotated = annotateLine(line, hunk);
      if (annotated !== null) out.push(annotated);
      continue;
    }
    const match = line.match(HUNK);
    hunk = match ? startHunk(match) : null;
    if (match) out.push(line);
    else if (line.startsWith('--- ')) oldPath = filePath(line);
    else if (line.startsWith('+++ ')) out.push(...fileHeader(filePath(line) ?? oldPath, prUrl));
    // File nhị phân hoặc chỉ đổi tên không có dòng "---"/"+++".
    else if (/^(?:Binary files |rename (?:from|to) )/.test(line)) out.push(line);
  }
  return out.map(escapeUnsafe).join('\n').trimStart();
}

function parsePrUrl(args) {
  const index = args.indexOf('--pr-url');
  if (index === -1) return null;
  const match = (args[index + 1] || '').match(PR_URL);
  if (!match) throw new Error('--pr-url phải có dạng https://github.com/<owner>/<repo>/pull/<số>');
  return match[0];
}

function main() {
  try {
    const prUrl = parsePrUrl(process.argv.slice(2));
    process.stdout.write(`${annotate(fs.readFileSync(0, 'utf8'), prUrl)}\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { annotate };
