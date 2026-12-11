# dev-kit

Bộ dev dùng chung cho mọi project: tuân thủ rule của repo, code đơn giản (ngưỡng độ phức tạp được lint đo + hook ép), chốt yêu cầu, bàn cách làm, lập plan, triển khai, chấm spec, review, commit/PR, fix bug, giải thích code — tất cả trong một plugin, tự chỉnh được.

Hướng dẫn chi tiết (cách gọi từng skill, cấu hình verify-gate, ví dụ end-to-end, xử lý sự cố): **[docs/USAGE.md](docs/USAGE.md)**.

## Thành phần

| Việc | Thành phần |
|---|---|
| Setup rule + lint độ phức tạp cho repo | `/dev-kit:setup` |
| Chốt yêu cầu trước khi code (spec là file hoặc link docs: tải bản mới nhất về rồi mới đọc) | `/dev-kit:check-spec` |
| Bàn và chốt cách làm → design doc | `/dev-kit:brainstorm` |
| Lập plan chia task (TDD hoặc `--skip-test`) | `/dev-kit:write-plan` |
| Triển khai plan tuần tự trong một phiên | `/dev-kit:execute-plan` |
| Chạy trọn một task: dev làm xuyên suốt, tester / reviewer / QA là agent độc lập (`--solo` cho task nhỏ) | `/dev-kit:run-task` + agent `task-tester`, `task-reviewer`, `task-qa` |
| Chấm từng yêu cầu sau khi code (spec từ link: tải lại, báo phần docs đã đổi) | `/dev-kit:recheck-spec` |
| Review diff / PR, chỉ phần thay đổi (`--fix` để sửa) | `/dev-kit:code-review` (khác `/code-review` có sẵn của Claude Code) |
| Commit theo rule repo (`--vi`) | `/dev-kit:commit` |
| Commit + push + mở PR (`--vi`, `--draft`, `--base`) | `/dev-kit:create-pr` |
| Sửa bug theo nguyên nhân gốc (`--add-test` để viết test hồi quy) | `/dev-kit:fix-bug` |
| Giải thích vì sao code viết vậy + đề xuất hướng tốt hơn | `/dev-kit:explain-code` |
| Ép file đã thay đổi phải sạch typecheck/lint/test trước khi Claude báo xong | hook `verify-gate` (chỉ khi dùng `execute-plan`, `fix-bug`, `run-task`) |

Plugin đi kèm khuyến nghị: `security-guidance` (claude-plugins-official), cảnh báo bảo mật chạy ngầm.

## Flow

```
Repo mới ──► /dev-kit:setup ──► CLAUDE.md · code-standards · tech-debt · lint ngưỡng · .claude/verify.json   (1 lần / repo)

Task có spec ──► /dev-kit:check-spec ──► chốt câu hỏi mở
                         │
Ý tưởng ─────────────────┼──► /dev-kit:brainstorm (nếu còn phải chọn cách làm) ──► design doc
                         │
                         ▼
              /dev-kit:write-plan [--skip-test] ──► /dev-kit:execute-plan
              (bug: /dev-kit:fix-bug · chưa hiểu code: /dev-kit:explain-code)
                         │
                         ▼
              verify-gate (chỉ với execute-plan, fix-bug, run-task) chạy khi Claude định dừng: fail → phải sửa tiếp
                         │
                         ▼
              /dev-kit:recheck-spec ──► /dev-kit:code-review ──► /dev-kit:create-pr
                                                               (hoặc /dev-kit:commit)

Giao trọn task ──► /dev-kit:run-task <yêu cầu> [--solo] [--skip-test]
                   check-spec → write-plan → tester viết test chấp nhận → execute-plan
                   → reviewer độc lập (≤ 2 vòng) → QA recheck-spec (≤ 2 lần) → báo cáo, chờ bạn xem diff
```

## Cài đặt

```
# 1. Plugin đi kèm (tuỳ chọn)
/plugin install security-guidance@claude-plugins-official

# 2. dev-kit từ GitHub
/plugin marketplace add hphuc5453/dev-kit
/plugin install dev-kit@dev-kit
```

Chạy từ terminal (ngoài phiên Claude Code) thì dùng `claude plugin marketplace add hphuc5453/dev-kit` rồi `claude plugin install dev-kit@dev-kit`. Lệnh `install` không nhận URL GitHub trực tiếp, phải thêm marketplace trước. Cài xong thì khởi động lại phiên.

Đang phát triển dev-kit trên máy và muốn dùng bản local: `/plugin marketplace add <đường dẫn tới thư mục dev-kit>` thay cho bước thêm marketplace từ GitHub.

Cập nhật sau khi sửa dev-kit: `/plugin marketplace update dev-kit` rồi khởi động lại phiên.

## verify-gate

- Chỉ hoạt động ở repo có `.claude/verify.json` (do `/dev-kit:setup` tạo):
  ```json
  {
    "commands": [
      "npm run typecheck",
      { "run": "npx eslint --max-warnings 0 --no-warn-ignored {files}", "ext": [".ts", ".tsx"] }
    ],
    "maxAttempts": 3,
    "timeoutSec": 600
  }
  ```
- **Chỉ chạy khi dùng `/dev-kit:execute-plan`, `/dev-kit:fix-bug` hoặc `/dev-kit:run-task`** (bạn gõ hoặc Claude tự gọi). Chuyển sang skill khác, `/clear` hoặc mở phiên mới thì tắt; riêng `commit`, `code-review`, `check-spec`, `write-plan`, `recheck-spec` do Claude tự gọi giữa chừng thì không tắt.
- Lúc gọi skill ghi baseline working tree. Khi Claude định dừng: nếu code **không đổi** so với baseline hoặc so với lần pass gần nhất → bỏ qua; ngược lại chạy lần lượt các lệnh.
- **Chỉ chặn vì file đã thay đổi** (chưa commit, gồm file mới; không tính file sửa dở từ trước khi gọi skill mà không đổi thêm): `{files}` được thay bằng danh sách file đó; lệnh không có `{files}` vẫn chạy cả repo nhưng chỉ chặn khi output báo lỗi ở file đã đổi. Lỗi ở file khác chỉ báo cho bạn, và Claude được dặn không sửa file khác. Chi tiết: [USAGE §12](docs/USAGE.md#12-hook-verify-gate).
- Fail quá `maxAttempts` lần liên tiếp → cho dừng và báo user (tránh lặp vô hạn).
- Bạn đã bảo Claude **bỏ qua/skip** lỗi (vd lỗi lint có sẵn ở file cũ) → ở lần chặn đầu tiên Claude chạy lệnh `skip` mà hook in kèm rồi dừng luôn, không lặp tới `maxAttempts`. File đã skip không bị kiểm tra lại tới khi bị sửa tiếp.
- Tắt tạm: env `DEV_KIT_VERIFY=off`.

## Ngưỡng độ phức tạp (mọi stack)

Hàm ≤ 50 dòng · cyclomatic ≤ 10 · cognitive ≤ 15 · lồng ≤ 3 · tham số ≤ 4 · file ≤ 300 dòng. Preset theo stack: [skills/setup/references/lint-presets.md](skills/setup/references/lint-presets.md).

## Phát triển

```
npm test    # chạy mọi *.test.cjs trong tests/: hook verify-gate, script detect-stack và annotate-diff, cấu trúc skill (node:test, không cần dependency)
```

## Ghi công

Các skill `brainstorm`, `write-plan`, `execute-plan`, `code-review` và phần debug trong `fix-bug` được viết lại dựa trên một bộ skill mã nguồn mở theo giấy phép MIT. Chi tiết trong [NOTICE](NOTICE).
