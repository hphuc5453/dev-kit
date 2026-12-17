# Khung `CLAUDE.md` (gọn — chỉ trỏ tới nơi chứa chi tiết)

CLAUDE.md được nạp ở **mọi** phiên → giữ ≤ ~30 dòng. Chi tiết để trong `docs/`. Repo đã có CLAUDE.md → chỉ bổ sung mục còn thiếu, giữ nguyên phần của user.

```markdown
# <Tên dự án>

<Stack 1 dòng: framework + DB + cache...>. Package manager: <npm/pnpm/uv/...>.

- Tuân theo [docs/code-standards.md](docs/code-standards.md) cho mọi code mới và code được sửa.
- Ngưỡng độ phức tạp được lint enforce: hàm ≤ 50 dòng, cyclomatic ≤ 10, lồng ≤ 3, tham số ≤ 4, file ≤ 300 dòng. Không dùng disable-comment để lách — tách hàm.
- Baseline verify, bug đã biết, nợ kỹ thuật: [docs/tech-debt.md](docs/tech-debt.md).
- Verify trước khi xong việc: `<typecheck>` · `<lint>` · `<test>` — file đã thay đổi phải sạch (lint 0 error / 0 warning). Không sửa lỗi có sẵn ở file ngoài task (có thể là phần của người khác), chỉ báo lại. Hook dev-kit verify-gate tự chạy các lệnh trong `.claude/verify.json`.
- Test: chỉ viết cho hàm xử lý logic thuần và hook/handler có xử lý phức tạp; UI và hook/handler chỉ gọi API không viết test (kiểm tra tay).
- Spec/tài liệu yêu cầu nằm ở: `<docs/specs/...>` (dùng `/dev-kit:check-spec`). File sinh ra của dev-kit (spec-check, design doc, plan) nằm ở `.dev-kit/`, không lên git. File `*-spec-check.md` đã chốt là nguồn đúng cho yêu cầu: brainstorming/writing-plans đọc nó, không hỏi lại phần đã chốt.
```

# Khung `docs/tech-debt.md`

```markdown
# Tech debt & baseline

Cập nhật: <YYYY-MM-DD>

## Baseline verify
| Lệnh | Kết quả lúc setup | Ghi chú |
|---|---|---|
| `<lint>` | <N> warning (rule độ phức tạp mới bật) | Danh sách file bên dưới; sửa dần, không thêm mới |

## Vi phạm độ phức tạp có sẵn
| File:dòng | Rule | Giá trị | Ưu tiên |
|---|---|---|---|

## Bug đã biết
| Mô tả | Nơi | Trạng thái |
|---|---|---|

## Backlog nợ kỹ thuật
- ...
```

# `.claude/verify.json` (hook verify-gate đọc file này)

```json
{
  "commands": [
    "<typecheck cả project>",
    { "run": "<lint không auto-fix, fail khi có warning> {files}", "ext": ["<.ts>"] },
    { "run": "<chạy test liên quan> {files}", "ext": ["<.ts>"] }
  ],
  "maxAttempts": 3,
  "timeoutSec": 600
}
```
- Thứ tự: nhanh trước, chậm sau (typecheck → lint → test). Hook chỉ chặn vì lỗi ở file đã thay đổi (chưa commit, gồm file mới).
- `{files}` = các file đã thay đổi, đã quote sẵn (không đặt trong dấu nháy). Gọi thẳng tool nhận danh sách file, không qua script đã gắn sẵn `.` (vd `eslint .`). Ví dụ: `npx eslint --max-warnings 0 --no-warn-ignored {files}` (flat config), `ruff check --force-exclude {files}`, `npx vitest related --run --passWithNoTests {files}`, `npx jest --findRelatedTests --passWithNoTests {files}`.
- `ext`: luôn khai báo khi dùng `{files}`, để không đưa `.md`, `.json`... vào tool.
- Tool cần cả project (`tsc`, `mypy`, `go build`) hoặc không nhận danh sách file → không dùng `{files}`. Hook vẫn chạy cả repo nhưng chỉ chặn khi output có đường dẫn của file đã thay đổi.
- Monorepo hoặc tool in đường dẫn tính từ package → tách lệnh theo package và đặt `"cwd": "packages/<tên>"`; không gộp qua turbo/nx.
- Lint phải **fail khi có warning** (vd ESLint `--max-warnings 0`), nếu không ngưỡng warn sẽ không chặn được.
- Lệnh chậm (e2e, build Docker) không đưa vào — chỉ những gì chạy được trong vài phút.
- File này commit vào repo để cả team dùng chung.
