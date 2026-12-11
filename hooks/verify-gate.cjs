#!/usr/bin/env node
// dev-kit verify-gate.
//   baseline: (SessionStart) ghi lại trạng thái working tree lúc mở phiên.
//   skill:    (UserPromptExpansion, PostToolUse Skill) bật gate khi gọi execute-plan/fix-bug/run-task,
//             tắt khi chuyển sang skill khác. Cách quyết định: xem verify-trigger.cjs.
//   stop:     (Stop) nếu gate đang bật và working tree khác baseline và khác lần verify pass gần nhất,
//             chạy các lệnh trong <repo>/.claude/verify.json. Chỉ lỗi ở file đã thay đổi
//             (chưa commit, gồm file untracked; trừ file sửa dở từ trước khi bật gate mà không đổi thêm)
//             → exit 2 để Claude sửa tiếp; lỗi ở file khác chỉ báo cho user, không chặn. Cách giới hạn phạm vi: xem verify-scope.cjs.
//   skip:     (Claude tự chạy khi user bảo bỏ qua lỗi) `node verify-gate.cjs skip <session_id> [file...]`:
//             chấp nhận lỗi hiện tại; file lỗi không bị kiểm tra lại tới khi bị sửa tiếp → không lặp tới maxAttempts.
// Repo không có .claude/verify.json → không làm gì. Tắt tạm: DEV_KIT_VERIFY=off.
'use strict';

const { spawnSync } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeCommand, isScoped, selectFiles, unverifiedFiles, expandCommand, relatedOutput, mentionedFiles,
} = require('./verify-scope.cjs');
const { gateChange } = require('./verify-trigger.cjs');

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_TIMEOUT_SEC = 600;
const TAIL_LINES = 80;
const TAIL_CHARS = 6000;
const MAX_LISTED_FILES = 30;
const STATE_DIR = path.join(os.tmpdir(), 'dev-kit-verify');

function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function git(args, cwd) {
  const res = spawnSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return res.status === 0 ? res.stdout : null;
}

function findRepoRoot(cwd) {
  const out = git(['rev-parse', '--show-toplevel'], cwd);
  return out ? out.trim() : null;
}

function loadConfig(root) {
  const file = path.join(root, '.claude', 'verify.json');
  if (!fs.existsSync(file)) return null;
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(cfg.commands) || cfg.commands.length === 0) return null;
  return {
    commands: cfg.commands.map(normalizeCommand),
    maxAttempts: cfg.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
    timeoutSec: cfg.timeoutSec ?? DEFAULT_TIMEOUT_SEC,
  };
}

// -z: giữ nguyên tên file có dấu/khoảng trắng (mặc định git sẽ escape).
function listFiles(args, root) {
  return (git([...args, '-z'], root) || '').split('\0').filter(Boolean);
}

function untrackedFiles(root) {
  return listFiles(['ls-files', '--others', '--exclude-standard'], root);
}

function changedFiles(root) {
  const tracked = listFiles(['diff', '--name-only', '--no-relative', 'HEAD'], root);
  return [...new Set([...tracked, ...untrackedFiles(root)])];
}

function fileHash(file) {
  try {
    return crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex');
  } catch {
    return null; // file đã xoá hoặc không đọc được
  }
}

// Nội dung các file đang sửa dở, dạng [file, hash], ghi lại lúc bật gate.
function dirtySnapshot(root) {
  return changedFiles(root).map((file) => [file, fileHash(path.join(root, file))]);
}

// Bỏ file đã sửa dở từ trước khi bật gate và từ đó tới giờ không đổi: không thuộc việc đang làm.
function changedSince(snapshot, root) {
  const before = new Map(snapshot);
  return changedFiles(root).filter((file) =>
    !before.has(file) || before.get(file) !== fileHash(path.join(root, file)));
}

function untrackedSignature(root) {
  return untrackedFiles(root)
    .map((file) => {
      try {
        const st = fs.statSync(path.join(root, file));
        return `${file}:${st.size}:${st.mtimeMs}`;
      } catch {
        return file;
      }
    })
    .join('\n');
}

// Dấu vân tay của working tree: thay đổi so với HEAD + file untracked.
function fingerprint(root) {
  const parts = [git(['diff', 'HEAD'], root) || '', untrackedSignature(root)];
  return crypto.createHash('sha1').update(parts.join('\0')).digest('hex');
}

function stateFile(sessionId) {
  return path.join(STATE_DIR, `${safeSessionId(sessionId)}.json`);
}

function loadState(sessionId) {
  try {
    return JSON.parse(fs.readFileSync(stateFile(sessionId), 'utf8'));
  } catch {
    return {};
  }
}

function saveState(sessionId, state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(stateFile(sessionId), JSON.stringify(state));
}

function tail(text) {
  const lines = text.split(/\r?\n/).slice(-TAIL_LINES).join('\n');
  return lines.length > TAIL_CHARS ? lines.slice(-TAIL_CHARS) : lines;
}

function runCommand(command, cwd, timeoutSec) {
  const res = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutSec * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  const output = `${res.stdout || ''}${res.stderr || ''}`;
  if (res.error) return { ok: false, output: `${res.error.message}\n${output}` };
  return { ok: res.status === 0, output };
}

// null = pass hoặc không có file nào cần kiểm tra.
// related = lỗi thuộc phạm vi file đã thay đổi (lệnh có {files}, hoặc output nhắc tới file đó).
function checkCommand(command, changed, root, timeoutSec) {
  const files = selectFiles(command, changed, root);
  if (files.length === 0) return null;
  for (const line of expandCommand(command, files)) {
    const result = runCommand(line, path.join(root, command.cwd), timeoutSec);
    if (result.ok) continue;
    const scoped = isScoped(command);
    const output = scoped ? result.output : relatedOutput(result.output, command, files, root);
    const errorFiles = mentionedFiles(output, command, files, root);
    return { failed: command.run, files, errorFiles, output, related: scoped || output !== '' };
  }
  return null;
}

// Lỗi ngoài phạm vi không dừng vòng lặp: lệnh sau vẫn có thể bắt lỗi ở file đã thay đổi.
function runAll(cfg, root, changed) {
  const outside = [];
  for (const command of cfg.commands) {
    const failure = checkCommand(command, changed, root, cfg.timeoutSec);
    if (failure && failure.related) return { failure, outside };
    if (failure) outside.push(failure.failed);
  }
  return { failure: null, outside };
}

function formatFiles(files) {
  const listed = files.slice(0, MAX_LISTED_FILES).map((file) => `- ${file}`);
  const hidden = files.length - listed.length;
  if (hidden > 0) listed.push(`- ... và ${hidden} file khác (xem git status)`);
  return listed.join('\n');
}

function safeSessionId(sessionId) {
  return String(sessionId || 'default').replace(/[^\w-]/g, '_');
}

function skipCommand(sessionId) {
  // Dấu "/" chạy được cả ở bash lẫn PowerShell/cmd.
  return `node "${__filename.replace(/\\/g, '/')}" skip ${safeSessionId(sessionId)}`;
}

function blockStop(failure, attempt, maxAttempts, sessionId) {
  process.stderr.write(
    `[dev-kit verify-gate] Lệnh verify fail (lần ${attempt}/${maxAttempts}): \`${failure.failed}\`\n` +
      `File đã thay đổi trong phạm vi kiểm tra:\n${formatFiles(failure.files)}\n\n` +
      'Chỉ sửa file mà chính bạn đã thay đổi cho yêu cầu hiện tại. File trong danh sách nhưng không phải bạn sửa ' +
      '(vd user đang sửa song song) thì để nguyên và báo user. ' +
      'KHÔNG sửa file khác để verify pass: đó có thể là phần của người khác. ' +
      'Nếu lỗi nằm ở file khác: do thay đổi của bạn gây ra thì sửa lại thay đổi đó; có sẵn từ trước thì để nguyên và báo user. ' +
      'Không tắt rule, không thêm eslint-disable/noqa để lách; nếu thật sự không sửa được, giải thích lý do cho user.\n' +
      'Nếu user ĐÃ bảo bỏ qua/skip các lỗi này (vd lỗi có sẵn ở file cũ): KHÔNG sửa, KHÔNG thử lại; ' +
      `chạy \`${skipCommand(sessionId)}\` rồi dừng và báo user các lỗi đã bỏ qua. ` +
      'Không tự skip khi user chưa nói.\n\n' +
      `${tail(failure.output)}\n`,
  );
  process.exit(2);
}

function notifyUser(message) {
  process.stdout.write(JSON.stringify({ systemMessage: `[dev-kit verify-gate] ${message}` }));
}

function giveUp(failure, maxAttempts, notes) {
  const message =
    `\`${failure.failed}\` vẫn fail sau ${maxAttempts} lần sửa. ` +
    'Cho phép dừng để bạn xem; chạy lại lệnh verify để biết chi tiết.';
  notifyUser([message, ...notes].join('\n'));
  process.exit(0);
}

function unverifiedNotes(files) {
  if (files.length === 0) return [];
  return [`CHƯA kiểm tra bằng lệnh {files} vì tên file có ký tự không an toàn với cmd.exe (%, !):\n${formatFiles(files)}`];
}

function outsideNotes(commands) {
  if (commands.length === 0) return [];
  const list = commands.map((command) => `\`${command}\``).join(', ');
  return [
    `${list} fail nhưng output không báo lỗi ở file đã thay đổi nên không chặn. ` +
      'Có thể là lỗi có sẵn ở phần khác, lỗi gián tiếp do thay đổi này, ' +
      'hoặc lệnh không chạy được/quá thời gian. Chạy lại lệnh để xem chi tiết.',
  ];
}

function handleBaseline(input, root) {
  const state = loadState(input.session_id);
  // Chỉ resume mới tiếp tục việc đang làm dở; phiên mới và /clear bắt đầu với gate tắt.
  const active = input.source === 'resume' && state.active === true;
  saveState(input.session_id, { ...state, active, baseline: fingerprint(root), failCount: 0 });
}

function handleSkill(input, root) {
  const active = gateChange(input);
  const state = loadState(input.session_id);
  if (active === null || active === Boolean(state.active)) return;
  // Baseline mới khi bật: thay đổi có từ trước skill không tự kích hoạt verify.
  // Resume giữ nguyên dirtyFiles: file Claude đã sửa trước đó vẫn thuộc việc đang làm.
  const started = active ? { baseline: fingerprint(root), dirtyFiles: dirtySnapshot(root) } : {};
  saveState(input.session_id, { ...state, ...started, active, failCount: 0 });
}

function handleStop(input, root, cfg) {
  const state = loadState(input.session_id);
  if (!state.active) return;
  const current = fingerprint(root);
  if (current === state.baseline || current === state.lastPass) return;

  const changed = changedSince(state.dirtyFiles || [], root);
  if (changed.length === 0) return;

  const { failure, outside } = runAll(cfg, root, changed);
  const notes = [...unverifiedNotes(unverifiedFiles(cfg.commands, changed, root)), ...outsideNotes(outside)];
  if (!failure) {
    // Lưu cả khi chỉ có cảnh báo, để không cảnh báo lặp lại mỗi lượt.
    saveState(input.session_id, { ...state, lastPass: current, failCount: 0 });
    if (notes.length > 0) notifyUser(notes.join('\n'));
    return;
  }
  const attempt = (state.failCount || 0) + 1;
  if (attempt > cfg.maxAttempts) {
    saveState(input.session_id, { ...state, failCount: 0 });
    giveUp(failure, cfg.maxAttempts, notes);
  }
  saveState(input.session_id, { ...state, failCount: attempt, lastFailure: failure.errorFiles });
  blockStop(failure, attempt, cfg.maxAttempts, input.session_id);
}

// User bảo bỏ qua lỗi: coi file lỗi như file sửa dở từ trước (changedSince bỏ qua tới khi bị sửa tiếp)
// và chấp nhận trạng thái hiện tại như một lần pass.
function handleSkip(sessionId, files, root) {
  const state = loadState(sessionId);
  const skipped = files.length > 0 ? files : state.lastFailure || [];
  const accepted = new Map(state.dirtyFiles || []);
  for (const file of skipped) accepted.set(file, fileHash(path.join(root, file)));
  saveState(sessionId, {
    ...state, dirtyFiles: [...accepted], lastPass: fingerprint(root), failCount: 0, lastFailure: [],
  });
  process.stdout.write(
    `[dev-kit verify-gate] Đã bỏ qua lỗi ở:\n${formatFiles(skipped)}\n` +
      'Các file này không bị kiểm tra lại cho tới khi bị sửa tiếp.\n',
  );
}

function main() {
  if (process.env.DEV_KIT_VERIFY === 'off') return;
  const mode = process.argv[2];
  // skip do Claude chạy tay: không có JSON qua stdin, đọc stdin có thể bị treo.
  if (mode === 'skip') {
    const root = findRepoRoot(process.cwd());
    if (root) handleSkip(process.argv[3], process.argv.slice(4), root);
    return;
  }
  const input = readStdinJson();
  const root = findRepoRoot(input.cwd || process.cwd());
  if (!root) return;
  const cfg = loadConfig(root);
  if (!cfg) return;

  if (mode === 'baseline') handleBaseline(input, root);
  if (mode === 'skill') handleSkill(input, root);
  if (mode === 'stop') handleStop(input, root, cfg);
}

main();
