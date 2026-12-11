// Giới hạn phạm vi verify-gate vào các file đã thay đổi:
//   - chọn file cho từng lệnh (lọc theo cwd, ext) và thay {files} trong lệnh;
//   - với lệnh chạy cả repo, lọc output để chỉ giữ lỗi ở file đã thay đổi.
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FILES_TOKEN = '{files}';
// cmd.exe giới hạn 8191 ký tự mỗi lệnh → chia danh sách file thành nhiều lượt chạy.
const MAX_FILES_CHARS = 6000;
const ANSI = /\x1b\[[0-9;]*m/g;
// Test runner in cả file pass (vd "PASS src/a.test.ts"); đó không phải lỗi.
const PASS_LINE = /^\s*(?:PASS|ok|✓|✔)\s|\bPASSED\b/;

function normalizeCommand(entry) {
  const command = typeof entry === 'string' ? { run: entry } : entry;
  const cwd = path.posix.normalize((command.cwd || '.').replace(/\\/g, '/')).replace(/\/$/, '');
  return { run: command.run, ext: command.ext, cwd };
}

function isScoped(command) {
  return command.run.includes(FILES_TOKEN);
}

// File (đường dẫn tương đối từ root) mà lệnh này cần kiểm tra.
function selectFiles(command, changed, root) {
  const prefix = command.cwd === '.' ? '' : `${command.cwd}/`;
  return changed.filter((file) => {
    if (!file.startsWith(prefix)) return false;
    if (command.ext && !command.ext.some((ext) => file.endsWith(ext))) return false;
    // File đã xoá thì không truyền vào {files} được.
    return !isScoped(command) || fs.existsSync(path.join(root, file));
  });
}

function relativeToCwd(file, cwd) {
  return cwd === '.' ? file : file.slice(cwd.length + 1);
}

// cmd.exe thay %VAR% (và !VAR! nếu bật delayed expansion) ngay cả trong dấu nháy kép,
// và không có cách escape an toàn khi qua shim .cmd → không đưa các tên này vào lệnh.
function canQuote(arg) {
  return process.platform !== 'win32' || !/[%!"\r\n]/.test(arg);
}

// Luôn thêm "./" để tool không hiểu tên bắt đầu bằng "-" là option, "@" là response file.
function quoteFile(arg) {
  if (process.platform === 'win32') return `"./${arg}"`;
  return `'./${arg.replace(/'/g, "'\\''")}'`;
}

// File thuộc phạm vi lệnh {files} nhưng bị expandCommand bỏ ra; nơi gọi phải báo cho user.
function unverifiedFiles(commands, changed, root) {
  const skipped = commands.filter(isScoped).flatMap((command) =>
    selectFiles(command, changed, root).filter((file) => !canQuote(relativeToCwd(file, command.cwd))));
  return [...new Set(skipped)];
}

function expandCommand(command, files) {
  if (!isScoped(command)) return [command.run];
  const batches = [];
  let size = Infinity;
  for (const name of files.map((file) => relativeToCwd(file, command.cwd)).filter(canQuote)) {
    const arg = quoteFile(name);
    if (size + arg.length + 1 > MAX_FILES_CHARS) {
      batches.push([]);
      size = 0;
    }
    batches[batches.length - 1].push(arg);
    size += arg.length + 1;
  }
  return batches.map((args) => command.run.split(FILES_TOKEN).join(args.join(' ')));
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Khớp trọn đường dẫn: "a.ts" không khớp "data.ts", "a.tsx" hay "lib/a.ts".
function fileMatcher(command, files, root) {
  const names = new Set(files.flatMap((file) => [file, relativeToCwd(file, command.cwd)]));
  const flags = process.platform === 'win32' ? 'i' : '';
  const alternatives = [...names].map(escapeRegExp).join('|');
  const pattern = new RegExp(`(?<![\\w./@-])(?:\\./)?(?:${alternatives})(?![\\w/-]|\\.\\w)`, flags);
  const rootPrefix = new RegExp(escapeRegExp(`${root.replace(/\\/g, '/')}/`), `g${flags}`);
  return (line) => pattern.test(line.replace(/\\/g, '/').replace(rootPrefix, ' '));
}

// Giữ dòng nhắc tới file đã thay đổi và các dòng thụt vào ngay sau nó
// (ESLint in đường dẫn ở một dòng, lỗi ở các dòng thụt vào bên dưới).
function relatedOutput(output, command, files, root) {
  const mentionsFile = fileMatcher(command, files, root);
  const kept = [];
  let inBlock = false;
  for (const line of output.replace(ANSI, '').split(/\r?\n/)) {
    const matched = !PASS_LINE.test(line) && mentionsFile(line);
    inBlock = matched || (inBlock && /^\s+\S/.test(line));
    if (inBlock) kept.push(line);
  }
  return kept.join('\n');
}

// File được nhắc tới trong output lỗi; output không nhắc file nào → trả lại cả danh sách.
function mentionedFiles(output, command, files, root) {
  const lines = output.replace(ANSI, '').split(/\r?\n/).filter((line) => !PASS_LINE.test(line));
  const mentioned = files.filter((file) => {
    const matches = fileMatcher(command, [file], root);
    return lines.some(matches);
  });
  return mentioned.length > 0 ? mentioned : files;
}

module.exports = {
  normalizeCommand, isScoped, selectFiles, unverifiedFiles, expandCommand, relatedOutput, mentionedFiles,
};
