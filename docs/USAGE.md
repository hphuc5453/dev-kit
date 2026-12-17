# Hướng dẫn sử dụng dev-kit

Tài liệu cho dev dùng dev-kit trong project hằng ngày. Tổng quan và lệnh cài nhanh: [README](../README.md).

## Bắt đầu nhanh: nên gọi skill nào?

| Tình huống | Gõ | Kết quả |
|---|---|---|
| Repo chưa dùng dev-kit (chưa có `.claude/verify.json`) | `/dev-kit:setup` | CLAUDE.md, chuẩn code, lint độ phức tạp, verify-gate |
| Có spec / ticket / AC, chưa code | `/dev-kit:check-spec <spec>` | File spec-check: yêu cầu có ID, edge case, câu hỏi mở |
| Không có docs, nhưng **mô tả đã cụ thể** (biết rõ cần gì) | `/dev-kit:check-spec <mô tả>` | Như trên, mô tả của bạn chính là spec |
| Spec-check đã chốt, **chỉ có một cách làm hợp lý**, task nhỏ | `Làm task theo <spec-check>, không cần brainstorm, làm luôn` | Code luôn, có test trước |
| Spec-check đã chốt, **chỉ có một cách làm hợp lý**, task lớn | `/dev-kit:write-plan <spec-check>` | Plan chia task ở `.dev-kit/plans/` |
| Spec-check đã chốt nhưng **còn phải chọn cách làm** (BE hay FE, có bảng mới không...) | `/dev-kit:brainstorm <spec-check>` | Bàn phương án → design doc ở `.dev-kit/specs/` |
| Chưa có spec, chỉ có ý tưởng hoặc mô tả còn mơ hồ | `/dev-kit:brainstorm <ý tưởng>` | Hỏi đáp → phương án → design doc |
| Design doc đã duyệt | `/dev-kit:write-plan <design doc>` | Plan, mặc định TDD |
| Task không cần / không muốn viết file test | `/dev-kit:write-plan <design doc> --skip-test` | Plan verify bằng lint/typecheck/test có sẵn + bước kiểm tra tay |
| Muốn giao trọn task, Claude tự chạy từ yêu cầu tới diff, có tester / reviewer / QA độc lập | `/dev-kit:run-task <yêu cầu / spec> [--skip-test]` | Spec-check, plan, code, test chấp nhận, kết quả review và QA. Không commit ([mục 16](#16-chạy-trọn-task--dev-kitrun-task)) |
| Giao task nhỏ (1–3 file, một cách làm) | `/dev-kit:run-task <yêu cầu> --solo` | Code + verify + tự review, không subagent, không file spec-check/plan |
| Đã có plan | `/dev-kit:execute-plan <plan>` | Claude làm tuần tự từng task, tự review ở cuối, không commit (bạn tự commit sau khi review) |
| Gặp bug | `/dev-kit:fix-bug <mô tả / log> [--add-test]` | Nguyên nhân gốc → duyệt → sửa → verify; `--add-test` để viết thêm test hồi quy |
| Không hiểu vì sao code viết vậy, nghi có cách tốt hơn | `/dev-kit:explain-code <file:line / hàm>` | Lý do có bằng chứng → đánh giá → đề xuất, chờ bạn chọn |
| Code xong, có spec | `/dev-kit:recheck-spec <spec-check>` | Chấm từng yêu cầu ✅/⚠️/❌/❓ |
| Trước khi tạo PR | `/dev-kit:code-review` (thêm `--fix` để sửa) | Danh sách lỗi đã kiểm chứng, xếp theo mức nghiêm trọng |
| Chỉ muốn commit | `/dev-kit:commit` (thêm `--vi` cho tiếng Việt) | Commit theo rule của repo |
| Commit + push + mở PR | `/dev-kit:create-pr` (`--vi`, `--draft`, `--base <branch>`) | PR theo template của repo, liệt kê các mục đã làm |

**Gõ slash command là chắc chắn nhất.** Khi bạn viết câu tự nhiên (vd "làm task này đi"), Claude tự chọn skill theo mô tả của skill, nên kết quả có thể khác ý bạn. Muốn bỏ bước bàn phương án thì nói rõ *"không cần brainstorm, làm luôn"*.

### Flow đầy đủ

```
spec / ticket
  → /dev-kit:check-spec      chốt YÊU CẦU (R1, R2…, edge case, câu hỏi mở)
  → /dev-kit:brainstorm      chốt CÁCH LÀM (bỏ qua nếu chỉ có một cách hợp lý)
  → /dev-kit:write-plan      chia task; --skip-test nếu không viết test
  → /dev-kit:execute-plan    làm tuần tự trong một phiên
  → /dev-kit:recheck-spec    chấm từng yêu cầu ✅/⚠️/❌
  → /dev-kit:code-review     review diff; --fix để sửa
  → /dev-kit:create-pr       commit + push + PR; --vi cho tiếng Việt
Chỉ commit: /dev-kit:commit
Bug: /dev-kit:fix-bug
Không hiểu code: /dev-kit:explain-code
Không có spec, mô tả cụ thể: bắt đầu từ /dev-kit:check-spec <mô tả>
Không có spec, chỉ có ý tưởng: bắt đầu từ /dev-kit:brainstorm
Giao trọn task (tự chạy check-spec → write-plan → execute-plan → review → recheck): /dev-kit:run-task
```

### check-spec và brainstorm khác nhau thế nào?
Hai skill bổ sung cho nhau, không thay thế nhau:

| | `/dev-kit:check-spec` | `/dev-kit:brainstorm` |
|---|---|---|
| Trả lời câu hỏi | Spec yêu cầu **gì**, chỗ nào thiếu hoặc mâu thuẫn | Làm **thế nào**, chọn phương án nào |
| Đầu ra | `*-spec-check.md`: nguồn đúng cho **yêu cầu** | `.dev-kit/specs/*-design.md`: nguồn đúng cho **cách làm** |
| Sau khi code | `/dev-kit:recheck-spec` chấm theo file này | Không có |

Khi gọi brainstorm hoặc write-plan sau check-spec, luôn trỏ tới file spec-check để skill không hỏi lại phần đã chốt.

### Nên bắt đầu từ check-spec hay brainstorm?
Chọn theo việc **bạn đã biết rõ cần làm gì chưa**, không theo việc có docs hay không.

| Tình huống | Bắt đầu từ | Ví dụ |
|---|---|---|
| Có spec / ticket / checklist / AC | `/dev-kit:check-spec <spec>` | `docs/specs/checkout.pdf`, ticket Jira dán vào |
| Không có docs, nhưng mô tả đã cụ thể: kể ra được từng việc cần có, kiểm tra được đúng/sai | `/dev-kit:check-spec <mô tả>` | "Thêm filter theo khoảng ngày cho trang đơn hàng, mặc định 7 ngày gần nhất, giữ filter khi chuyển trang" |
| Chỉ có ý tưởng, chưa rõ làm gì, cho ai, vì sao | `/dev-kit:brainstorm <ý tưởng>` | "Muốn có tính năng thông báo cho user" |
| Biết làm gì nhưng chưa biết làm thế nào | `/dev-kit:check-spec` → `/dev-kit:brainstorm <spec-check>` | "Áp mã giảm giá ở checkout", chưa chọn tính giá ở BE hay FE |
| Việc nhỏ, đủ thông tin, chỉ một cách làm | Không cần skill, nói "làm luôn" | "Đổi màu nút Lưu sang xanh" |

Mẹo nhận biết: thử viết ra 3–5 dòng "xong khi…". Viết được → check-spec. Không viết được → brainstorm.

Khi chạy check-spec chỉ với mô tả:
- Skill tự đánh ID `R1`, `R2`… cho từng ý trong mô tả. Mô tả càng ngắn thì phần **Câu hỏi mở** càng dài, vì skill không tự bịa yêu cầu bạn chưa nói.
- File kết quả nằm ở `.dev-kit/spec-checks/<slug>-spec-check.md`.
- Repo chưa có CLAUDE.md hay docs vẫn chạy được; skill dò phạm vi code bằng từ khoá trong mô tả.

Khi bắt đầu từ brainstorm (không qua check-spec): sẽ không có file spec-check, nên `/dev-kit:recheck-spec` lúc cuối phải trích yêu cầu từ design doc. Muốn chấm chặt theo từng ID thì sau khi design doc được duyệt, chạy `/dev-kit:check-spec <design doc>` trước `/dev-kit:write-plan`.

---

- [1. Cài đặt](#1-cài-đặt)
- [2. Áp dev-kit cho một repo — `/dev-kit:setup`](#2-áp-dev-kit-cho-một-repo--dev-kitsetup)
- [3. Chốt yêu cầu — `/dev-kit:check-spec`](#3-chốt-yêu-cầu--dev-kitcheck-spec)
- [4. Bàn cách làm — `/dev-kit:brainstorm`](#4-bàn-cách-làm--dev-kitbrainstorm)
- [5. Lập plan — `/dev-kit:write-plan`](#5-lập-plan--dev-kitwrite-plan)
- [6. Triển khai plan — `/dev-kit:execute-plan`](#6-triển-khai-plan--dev-kitexecute-plan)
- [7. Chấm spec sau khi code — `/dev-kit:recheck-spec`](#7-chấm-spec-sau-khi-code--dev-kitrecheck-spec)
- [8. Review — `/dev-kit:code-review`](#8-review--dev-kitcode-review)
- [9. Commit và PR — `/dev-kit:commit`, `/dev-kit:create-pr`](#9-commit-và-pr--dev-kitcommit-dev-kitcreate-pr)
- [10. Sửa bug — `/dev-kit:fix-bug`](#10-sửa-bug--dev-kitfix-bug)
- [11. Giải thích code — `/dev-kit:explain-code`](#11-giải-thích-code--dev-kitexplain-code)
- [12. Hook verify-gate](#12-hook-verify-gate)
- [13. Ví dụ một task từ đầu đến cuối](#13-ví-dụ-một-task-từ-đầu-đến-cuối)
- [14. Xử lý sự cố](#14-xử-lý-sự-cố)
- [15. Câu hỏi thường gặp](#15-câu-hỏi-thường-gặp)
- [16. Chạy trọn task — `/dev-kit:run-task`](#16-chạy-trọn-task--dev-kitrun-task)

---

## 1. Cài đặt

### Yêu cầu
- Claude Code (CLI, VS Code extension hoặc desktop app).
- `node` có trong `PATH`, vì hook verify-gate chạy bằng Node.
- `git`: verify-gate chỉ hoạt động trong git repo.
- `gh` (GitHub CLI) đã đăng nhập, nếu dùng `/dev-kit:create-pr` hoặc review PR theo số.

### Cài plugin đi kèm (khuyến nghị)
```
/plugin install security-guidance@claude-plugins-official
```
Plugin này cảnh báo bảo mật chạy ngầm. dev-kit vẫn chạy đủ flow khi không cài nó.

### Cài dev-kit

Từ GitHub (cho cả team):
```
/plugin marketplace add <owner>/dev-kit
/plugin install dev-kit@dev-kit
```

Từ thư mục local (khi đang phát triển chính dev-kit):
```
/plugin marketplace add <đường dẫn tới thư mục dev-kit>
/plugin install dev-kit@dev-kit
```

Khởi động lại phiên Claude Code. Gõ `/dev-kit:` để kiểm tra; danh sách gợi ý phải có đủ 11 skill: `setup`, `check-spec`, `brainstorm`, `write-plan`, `execute-plan`, `recheck-spec`, `code-review`, `commit`, `create-pr`, `fix-bug`, `explain-code`.

### Cập nhật và gỡ cài đặt
```
/plugin marketplace update dev-kit     # lấy bản mới, rồi khởi động lại phiên
/plugin uninstall dev-kit@dev-kit
/plugin marketplace remove dev-kit
```

---

## 2. Áp dev-kit cho một repo — `/dev-kit:setup`

Chạy **một lần cho mỗi repo**, với repo mới hoặc repo đang có code.

```
/dev-kit:setup
/dev-kit:setup apps/api        # chỉ định thư mục khác thư mục hiện tại
```

Bạn cũng có thể nói tự nhiên: "setup dev-kit cho repo này", "bật giới hạn độ phức tạp".

### Skill sẽ làm gì

| Bước | Việc | Bạn cần làm |
|---|---|---|
| 1. Khảo sát | Nhận diện stack, package manager và lệnh verify (ưu tiên lệnh CI đang chạy); đọc CLAUDE.md, config lint, file chuẩn có sẵn. Bước này chỉ đọc. | — |
| 2. Đề xuất | Trình bày bảng *hiện trạng → đề xuất* cho từng hạng mục, kể cả dependency mới (nếu có). | **Duyệt** hoặc chỉnh |
| 3. Áp dụng | Thêm rule lint độ phức tạp, đo số vi phạm có sẵn, tạo/bổ sung các file bên dưới. | Chọn cách xử lý vi phạm cũ (xem dưới) |
| 4. Verify | Chạy từng lệnh verify, báo kết quả. | Review rồi tự commit |

Skill **không ghi đè** file bạn đã có (chỉ đề xuất phần bổ sung), **không tự cài dependency** khi chưa hỏi bạn, và **không commit**.

### File được tạo hoặc bổ sung

| File | Nội dung | Commit? |
|---|---|---|
| `CLAUDE.md` | Khoảng 30 dòng: stack, link tới chuẩn code, ngưỡng độ phức tạp, lệnh verify, nơi để spec | Có |
| `docs/code-standards.md` | Chuẩn code của repo, điền theo cấu trúc và quy ước thật đang dùng | Có |
| `docs/tech-debt.md` | Baseline verify, vi phạm độ phức tạp có sẵn, bug đã biết, backlog nợ kỹ thuật | Có |
| `.claude/verify.json` | Danh sách lệnh cho hook verify-gate | **Có** (cả team dùng chung) |
| Config lint (`eslint.config.*`, `pyproject.toml`, `.golangci.yml`...) | Preset ngưỡng theo stack, xem [lint-presets.md](../skills/setup/references/lint-presets.md) | Có |

### Khi repo đã có sẵn vi phạm độ phức tạp
Skill sẽ hỏi bạn chọn một trong hai:
- **(a) Sửa dần**: liệt kê vi phạm vào `docs/tech-debt.md` và tạm loại trừ **đúng các file đó** khỏi lint. Khi sửa file nào thì gỡ file đó khỏi danh sách loại trừ. Phù hợp với repo lớn.
- **(b) Sửa ngay**: refactor từng file, có test để giữ nguyên hành vi.

### Ngưỡng độ phức tạp
Hàm ≤ 50 dòng · cyclomatic ≤ 10 · cognitive ≤ 15 · lồng ≤ 3 · tham số ≤ 4 · file ≤ 300 dòng. Repo chỉ được **siết chặt hơn**, không nới ra. Test, migration và file sinh tự động không bị áp ngưỡng.

---

## 3. Chốt yêu cầu — `/dev-kit:check-spec`

Dùng **trước khi code** cho task có tài liệu yêu cầu (spec, ticket, checklist, AC), hoặc chỉ có mô tả nhưng mô tả đã cụ thể. Mô tả còn mơ hồ thì dùng `/dev-kit:brainstorm` (xem [Nên bắt đầu từ check-spec hay brainstorm?](#nên-bắt-đầu-từ-check-spec-hay-brainstorm)). Skill **không sửa code** và không bàn cách làm.

### Cú pháp
```
/dev-kit:check-spec [đường dẫn spec] [nội dung task / AC]
```
- Spec hỗ trợ `.md`, `.txt`, `.pdf`, `.docx`. Đường dẫn tính từ root repo, có thể viết `@docs/...`.
- Spec cũng có thể là **link docs** (`https://...`), hợp với docs được cập nhật liên tục. Xem [Spec từ link](#spec-từ-link).
- Nội dung task có thể dán nhiều dòng gồm Goal, Checklist, AC và các ID như `UC_01`, `BR3`.
- Phải có ít nhất spec **hoặc** nội dung task.

Ví dụ:
```
/dev-kit:check-spec docs/specs/checkout.pdf
Goal: cho phép áp mã giảm giá ở bước thanh toán
AC1: mã hết hạn hiển thị "Mã giảm giá đã hết hạn"
AC2: mỗi đơn chỉ áp 1 mã
```

Không có spec, chỉ có mô tả:
```
/dev-kit:check-spec Thêm filter theo khoảng ngày cho trang đơn hàng, mặc định 7 ngày gần nhất, giữ filter khi chuyển trang
```

### Kết quả
- Danh sách yêu cầu có ID (`R1`, `R2`... nếu spec chưa đánh ID). Text bắt buộc như thông báo lỗi, label hay tên field được chép **nguyên văn**.
- Phần nào **đã có sẵn** trong code để tái dùng (kèm `file:line`), phần nào phải sửa hoặc làm mới.
- **Edge case** spec chưa nói tới: input rỗng, trùng lặp, quyền, phân trang, timeout, concurrency, dữ liệu cũ.
- **Câu hỏi mở** cần hỏi PM, design hoặc BE. Skill không tự bịa câu trả lời.
- Phạm vi in-scope / out-of-scope.

→ Chốt hết câu hỏi mở (trả lời trong chat, skill ghi vào file) rồi mới bắt đầu. Bước tiếp: làm luôn (task nhỏ), `/dev-kit:write-plan <spec-check>` (task lớn), hoặc `/dev-kit:brainstorm <spec-check>` (còn phải chọn cách làm).

### File kết quả
- Luôn ở `.dev-kit/spec-checks/<slug>-spec-check.md`, ví dụ `.dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md` (spec là file trong repo, link hay chỉ có mô tả đều vậy).

File gồm các mục: Tổng quan (bảng ID / hiện trạng) · Chi tiết từng yêu cầu · Edge case · Câu hỏi mở · Phạm vi · Thứ tự đề xuất. Sau khi code, `/dev-kit:recheck-spec` thêm kết quả chấm vào cuối file này.

### File sinh ra không lên git
Mọi file dev-kit sinh ra trong quá trình làm task nằm chung một thư mục `.dev-kit/` ở root repo:

```
.dev-kit/
  .gitignore              # chứa "*": cả thư mục không lên git, không cần sửa .gitignore của repo
  spec-checks/            # <slug>-spec-check.md, <slug>-sources/ (bản chụp docs từ link)
  specs/                  # design doc của brainstorm
  plans/                  # plan của write-plan / run-task
```

Skill tự tạo `.dev-kit/.gitignore` khi ghi file đầu tiên. Muốn đưa một file lên git (vd chia sẻ plan với team) → chép ra chỗ khác, hoặc `git add -f`. Spec-check cũ ở `docs/spec-checks/` hoặc cạnh spec vẫn được `recheck-spec` tìm thấy. Muốn để chỗ khác thì ghi rõ trong CLAUDE.md, `brainstorm` / `write-plan` sẽ theo.

### Spec từ link
```
/dev-kit:check-spec https://docs.example.com/payments/refund
/dev-kit:check-spec https://docs.example.com/payments/ Goal: hoàn tiền một phần   # cả mục docs: skill tự thêm --depth 1
/dev-kit:check-spec https://docs.google.com/document/d/<id>/edit mục "3. Hoàn tiền"   # doc lớn: chỉ lấy mục này và mục con
```
- Mỗi lần chạy, skill tải docs **mới nhất** bằng script `skills/check-spec/scripts/fetch-docs.cjs` về `.dev-kit/spec-checks/<slug>-sources/` (mỗi trang một file `.md` + `index.md`), rồi chỉ đọc những đoạn liên quan. Không đọc bằng WebFetch vì WebFetch trả bản tóm tắt, không chép nguyên văn được text lỗi/label.
- Script ưu tiên bản markdown gốc của site (header `Accept: text/markdown`, `<link rel="alternate">`, link GitHub blob → raw). Không có thì chuyển HTML sang markdown, bỏ nav/sidebar/footer/script. Thường nhẹ hơn HTML gốc 5–15 lần.
- **Chỉ lấy một mục**: nêu tiêu đề mục/heading trong lệnh → script chỉ giữ mục đó (và mục con), so không phân biệt hoa/thường, dấu. Hợp với doc lớn, chỉ một phần liên quan task. Tên mục không khớp → script in danh sách heading để chọn lại.
- **Google Docs**: doc chia sẻ "Bất kỳ ai có đường liên kết" được tải qua bản xuất markdown (trang `/edit` là cả ứng dụng web, nặng hơn hàng chục lần), ảnh nhúng bị bỏ. Doc chưa chia sẻ → dùng MCP Google Docs.
- Thư mục `<slug>-sources/` là bản chụp docs lúc chốt yêu cầu. Khi recheck, skill tải lại và so với bản chụp để báo phần docs đã đổi.
- Không dùng được cho: docs cần đăng nhập (Google Docs, Confluence, Notion, repo private: skill dùng MCP / `gh` nếu có), trang render hoàn toàn bằng JS (script báo exit 3: dùng browser MCP, hoặc đưa link bản markdown/raw).
- Chạy tay: `node skills/check-spec/scripts/fetch-docs.cjs <url> --out <dir> [--section "<tiêu đề>"]... [--depth 1] [--max-pages 30] [--prefix /docs/]`.

---

## 4. Bàn cách làm — `/dev-kit:brainstorm`

Dùng khi còn phải **chọn cách làm**, hoặc khi chỉ có ý tưởng, chưa rõ cần làm gì.

```
/dev-kit:brainstorm .dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md
/dev-kit:brainstorm Muốn có trang thống kê doanh thu theo tuần cho admin
```

Skill sẽ:
1. Đọc spec-check, code liên quan, CLAUDE.md trước khi hỏi. Không hỏi lại điều spec-check hoặc code đã trả lời.
2. Nhắc lại yêu cầu bằng lời của nó để bạn sửa, rồi hỏi **từng câu một**, ưu tiên câu về "vì sao" và điểm làm thay đổi thứ được build.
3. Đưa 2–3 phương án kèm đánh đổi và khuyến nghị, trong một tin nhắn riêng, để bạn chọn.
4. Viết design doc vào `.dev-kit/specs/YYYY-MM-DD-<slug>-design.md` (ngắn cho thay đổi nhỏ, đầy đủ cho dự án), tự rà, rồi đưa bạn duyệt.

Skill **không code** cho tới khi bạn duyệt design doc. Cần xem giao diện thì skill phác thảo bằng ASCII trong chat. Muốn bỏ phần hỏi đáp thì nói *"làm luôn"*: skill nêu các lựa chọn lớn nó tự quyết rồi làm.

Bước tiếp: `/dev-kit:write-plan <design doc>`.

---

## 5. Lập plan — `/dev-kit:write-plan`

```
/dev-kit:write-plan .dev-kit/specs/2026-11-27-ap-ma-giam-gia-design.md
/dev-kit:write-plan .dev-kit/specs/2026-11-27-ap-ma-giam-gia-design.md --skip-test
```

Plan lưu ở `.dev-kit/plans/YYYY-MM-DD-<slug>.md`, gồm:
- Header: Goal, Architecture, Tech Stack, link Spec / Spec-check, **Chế độ test**.
- **Ràng buộc chung** chép nguyên văn từ spec, và **Điểm cần soát kỹ** (input / tình huống lỗi dễ gây hại mà spec chưa nói tới).
- Các task, mỗi task có file cần tạo/sửa, interface dùng và cung cấp, các bước checkbox nhỏ (2–5 phút), lệnh chạy kèm kết quả mong đợi. Plan không có bước commit.

### Hai chế độ test

| | Mặc định (TDD) | `--skip-test` |
|---|---|---|
| Khi nào | Task có hàm logic thuần (tính toán, validate, parse, rule nghiệp vụ) hoặc hook/handler xử lý phức tạp | Task UI thuần, config, script một lần, hoặc bạn không muốn viết file test |
| Mỗi task | Viết test → chạy thấy fail → code → chạy thấy pass | Code → chạy lệnh trong `.claude/verify.json` (lint, typecheck, test đang có) → **kiểm tra tay** |
| Kiểm tra tay | Cho UI và hook/handler chỉ gọi API | Mỗi task có bước cụ thể: thao tác gì, mong đợi thấy gì |

Ở mọi chế độ và mọi cỡ task (kể cả `run-task`, `--solo`, `fix-bug --add-test`), test tự động **chỉ viết cho code có logic**: hàm xử lý logic thuần (input → output, không đụng UI hay IO) và hook/handler có xử lý phức tạp (rẽ nhánh nghiệp vụ, biến đổi/gộp dữ liệu, xử lý lỗi/retry/huỷ, state nhiều bước). UI (component, màn hình, layout, render, snapshot, e2e giao diện) và hook/handler chỉ gọi API rồi trả/gán kết quả không viết test, kiểm tra tay. Logic nằm lẫn trong UI thì tách ra hàm thuần hoặc hook rồi test phần đó.

Skill tự rà plan so với spec (yêu cầu nào chưa có task, bước mơ hồ, tên hàm lệch giữa các task) trước khi đưa bạn duyệt. Bước tiếp: `/dev-kit:execute-plan <plan>`.

---

## 6. Triển khai plan — `/dev-kit:execute-plan`

```
/dev-kit:execute-plan .dev-kit/plans/2026-11-27-ap-ma-giam-gia.md
```

- Đang ở main/master → skill tạo branch mới trước khi sửa code.
- Làm **tuần tự** từng task trong phiên hiện tại, không dừng hỏi giữa các task. Chỉ dừng khi gặp thao tác không đảo ngược được, liên quan bảo mật, tác động ra ngoài repo (push, publish), hoặc plan hỏng tới mức không đi tiếp được.
- Mỗi bước có lệnh thì chạy và so output với `Expected`. Tick checkbox trong file plan ngay khi xong mỗi bước, nên phiên bị ngắt hoặc compact vẫn làm tiếp đúng chỗ.
- **Không tự commit**: mọi thay đổi để lại trong working tree cho bạn review. Plan cũ có bước commit thì skill bỏ qua bước đó. Muốn commit thì dùng `/dev-kit:commit` hoặc `/dev-kit:create-pr`.
- Chế độ TDD: không có code khi chưa thấy test fail. Chế độ skip-test: chạy toàn bộ verify, gom các bước kiểm tra tay cần người làm để đưa bạn ở cuối.
- Cả hai chế độ đều ưu tiên cách viết đơn giản nhất: chỉ tách hàm khi nó là một ý trọn vẹn, không thêm option, lớp trừu tượng hay xử lý phòng hờ không cần thiết. Cuối mỗi task, skill đọc lại diff các file của task, dọn code rồi mới verify lần cuối.
- Plan sai chỗ nào → skill tự quyết theo spec và ghi vào mục **Quyết định khi triển khai** ở cuối plan.
- Xong hết → chạy lại verify, tự review toàn branch, sửa lỗi quan trọng, rồi báo: các quyết định đã đưa ra, kiểm tra tay bạn cần làm, lỗi nhỏ để lại.

Bước tiếp: `/dev-kit:recheck-spec` (nếu có spec-check), rồi `/dev-kit:code-review`.

---

## 7. Chấm spec sau khi code — `/dev-kit:recheck-spec`

```
/dev-kit:recheck-spec .dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md
/dev-kit:recheck-spec docs/specs/checkout.pdf      # tự tìm spec-check có Nguồn là file này
```

Skill chấm từng yêu cầu trong spec-check:

| Ký hiệu | Nghĩa |
|---|---|
| ✅ | Đạt, có bằng chứng `file:line`. Không có bằng chứng thì không được chấm ✅. |
| ⚠️ | Đạt một phần, hoặc text lệch so với spec |
| ❌ | Thiếu |
| ❓ | Không kiểm chứng được từ code, cần test tay hoặc hỏi PM |

Ngoài ra skill còn:
- Chạy lệnh verify ở chế độ chỉ đọc (không `--fix`). Lỗi thuộc task được ghi là **Blocker**; lỗi có sẵn từ trước được ghi riêng.
- Ghi chú yêu cầu nghiệp vụ quan trọng nhưng chưa có test.
- Liệt kê **phần làm thừa**: thay đổi trong diff không thuộc yêu cầu nào (dấu hiệu scope creep).

Spec từ link: skill tải lại docs vào thư mục tạm, so với bản chụp `<slug>-sources/` lúc check-spec. Docs đã đổi → yêu cầu bị ảnh hưởng chấm theo bản mới, ghi vào mục "Docs đã đổi từ lúc check-spec", và gợi ý chạy lại `/dev-kit:check-spec <link>` để cập nhật yêu cầu.

Kết quả được thêm vào cuối file spec-check dưới mục `## Kết quả recheck <ngày>`; mỗi lần chạy thêm một mục mới để thấy tiến độ. `/dev-kit:create-pr` đọc mục mới nhất để đưa vào mô tả PR. Chưa có spec-check thì skill trích yêu cầu từ spec gốc, tạo file rồi chấm. Skill **không sửa code**.

---

## 8. Review — `/dev-kit:code-review`

```
/dev-kit:code-review              # diff branch hiện tại so với main, kể cả chưa commit
/dev-kit:code-review --fix        # review rồi sửa luôn các lỗi đã kiểm chứng
/dev-kit:code-review 42           # review PR #42 (cần gh)
```

> **Gõ đủ `/dev-kit:code-review`.** Claude Code có sẵn một skill khác tên `/code-review`, với quy tắc và cách trình bày riêng. Nếu kết quả có `🟣 Pre-existing` và `Failure scenario` thì đó là skill có sẵn, không phải dev-kit.

- **Chỉ review phần thay đổi**: chỉ báo lỗi do diff gây ra hoặc làm tệ hơn, kể cả khi thay đổi làm hỏng nơi gọi nằm ngoài diff. Bug cũ không liên quan được bỏ qua hoàn toàn: không báo, không sửa, không ghi tech-debt.
- Đọc CLAUDE.md, code-standards, plan / spec-check (nếu có). Code ngoài diff (hàm bao quanh, nơi gọi) chỉ được đọc khi cần để hiểu và kiểm chứng thay đổi, không để tìm bug cũ.
- Soát theo checklist: logic và edge case, bảo mật, breaking change, dữ liệu/migration, hiệu năng, xử lý lỗi, test, rule của repo và ngưỡng độ phức tạp, dễ đọc, code thừa.
- **Mỗi lỗi được kiểm chứng** trước khi báo: phải có kịch bản cụ thể (input nào → sai gì). Lỗi khó đọc hoặc code thừa thì phải chỉ ra cách viết đơn giản hơn mà giữ nguyên hành vi. Chưa chứng minh được thì gắn nhãn `nghi ngờ`.
- Kết quả trong chat theo thứ tự: kết luận → bảng tóm tắt (🔴 quan trọng · 🟡 nhỏ) → chi tiết lỗi quan trọng (có bảng so sánh trước/sau thay đổi, nếu có hành vi cũ để so) → bảng lỗi nhỏ → những gì đã và chưa kiểm tra.
- Mỗi lỗi trỏ tới **dòng gây lỗi**, luôn là dòng được thêm hoặc xoá trong diff. Nếu lỗi hiện ra ở chỗ khác (có thể là code cũ), chỗ đó được ghi riêng. Script `annotate-diff.cjs` đánh số các dòng này và tạo link tới tab **Files changed** khi review PR.
- `--fix`: sửa lỗi quan trọng và nhỏ đã kiểm chứng, chạy verify, báo từng lỗi đã sửa / bỏ qua. Lỗi verify cũ không bị sửa, kể cả trong file thuộc diff; nếu lệnh còn fail vì lỗi cũ, skill chỉ báo một dòng. Không commit.

Có góp ý review từ người khác? Dán vào và nói "xử lý review này": skill kiểm tra từng góp ý trên code thật, hỏi lại mục chưa rõ trước khi sửa, phản biện có bằng chứng nếu góp ý sai.

---

## 9. Commit và PR — `/dev-kit:commit`, `/dev-kit:create-pr`

### `/dev-kit:commit`
```
/dev-kit:commit
/dev-kit:commit --vi
```
- Theo rule commit của repo (commitlint, CLAUDE.md, CONTRIBUTING, kiểu commit trong `git log`). Không có rule → conventional commits `type(scope): subject`.
- Mặc định tiếng Anh; `--vi` viết tiếng Việt (giữ `type(scope):`).
- Thay đổi tách rời rõ ràng → chia nhiều commit.
- Không commit file chứa secret (`.env`, key, credentials, `settings.local.json`); gặp thì bỏ ra và cảnh báo.
- Không push, không `--amend`, không `--no-verify`. Hook pre-commit fail → sửa nguyên nhân rồi tạo commit mới.

### `/dev-kit:create-pr`
```
/dev-kit:create-pr
/dev-kit:create-pr --vi --draft
/dev-kit:create-pr --base develop
```
1. Đang ở main → tạo branch theo quy ước của repo.
2. Còn thay đổi chưa commit → commit theo `/dev-kit:commit`.
3. Push với `-u`. Không force push.
4. Tạo PR bằng `gh`, điền theo PR template của repo nếu có. Branch đã có PR đang mở → cập nhật mô tả.

Mô tả PR gồm: tóm tắt, **các mục đã làm** (lấy từ plan, spec-check hoặc diff), cách test (lệnh verify đã chạy, bước kiểm tra tay), kết quả recheck-spec, và ghi chú (quyết định khi triển khai, breaking change, việc cần làm sau merge). Skill không bao giờ merge PR.

---

## 10. Sửa bug — `/dev-kit:fix-bug`

```
/dev-kit:fix-bug Đăng nhập bằng Google trên staging trả 500, log: TypeError: Cannot read properties of undefined (reading 'email') at auth.service.ts:88
```
Bạn cũng có thể dán thẳng stack trace hoặc log và nói "sửa lỗi này". Càng nhiều thông tin (bước tái hiện, môi trường, bắt đầu lỗi từ khi nào) thì càng nhanh.

Mặc định skill **không tạo file test**: tái hiện và kiểm chứng bằng test có sẵn, script tạm trong scratchpad, gọi API hoặc log. Muốn khoá bug bằng test hồi quy thì thêm `--add-test`:
```
/dev-kit:fix-bug Tính tổng đơn sai khi có mã giảm giá --add-test
```

### Quy trình

| Bước | Việc | Dừng chờ bạn? |
|---|---|---|
| 1. Tái hiện | Gom thông tin, đọc `docs/tech-debt.md` (có thể bug đã được ghi nhận), tái hiện bằng test, script hoặc log | Chỉ hỏi **một lần** nếu thiếu thông tin |
| 2. Nguyên nhân gốc | Lần ngược theo call stack tới nơi giá trị sai xuất hiện lần đầu, instrument ranh giới giữa các tầng, mỗi lần thử một giả thuyết, `git bisect` nếu là regression; 3 lần thử thất bại → dừng bàn với bạn | Chỉ khi thử 3 lần không ra |
| 3. Đề xuất | Trình bày ngắn: Nguyên nhân · Cách sửa · **File sẽ sửa** · Ảnh hưởng · Kiểm chứng · Ngoài phạm vi | **Có**, trừ khi bạn đã nói "sửa luôn" (vẫn đưa danh sách file trước khi sửa) |
| 4. Test hồi quy | **Chỉ khi có `--add-test`**: viết test tái hiện bug, test phải **fail** đúng lý do | — |
| 5. Sửa | Sửa tối thiểu tại nguyên nhân gốc, chỉ trong các file đã liệt kê | Khi cần sửa thêm file, kể cả khi bạn đã nói "sửa luôn" |
| 6. Verify | Chạy lại cách tái hiện → bug hết (có `--add-test` thì test hồi quy pass), file đã sửa sạch; soát lại để chắc không có thay đổi ngoài phạm vi | — |
| 7. Báo cáo | Nguyên nhân, thay đổi, cách đã kiểm chứng, việc bạn cần làm thêm, vấn đề ngoài phạm vi | Hỏi trước khi ghi vào `tech-debt.md` |

### Skill sẽ không làm
- Đoán rồi sửa thử nhiều lần. Nếu không tái hiện được, skill đưa ra giả thuyết có xếp hạng kèm cách kiểm chứng.
- Bọc `try/catch` nuốt lỗi hoặc thêm `if` đặc biệt để che triệu chứng.
- Sửa file ngoài danh sách, refactor kèm theo, hoặc sửa chỗ khác có cùng nguyên nhân khi bạn chưa duyệt. Những chỗ này chỉ được báo lại.
- Hoàn nguyên, format hay dọn các thay đổi bạn đang làm dở; chạy lệnh tự sửa cả repo (ví dụ `eslint . --fix`).
- Trộn việc dọn dữ liệu hỏng vào code runtime. Nếu cần, skill đề xuất script cleanup riêng, chạy tay và idempotent.

---

## 11. Giải thích code — `/dev-kit:explain-code`

```
/dev-kit:explain-code src/orders/order.service.ts:120-160 sao lại phải retry 3 lần ở đây?
```
Dùng khi code **chạy được** nhưng bạn không hiểu vì sao AI (hoặc ai đó) viết như vậy, hoặc nghi có cách tốt hơn. Có thể truyền `file:line`, tên hàm, commit, đoạn code dán vào, hoặc bôi đen code trong IDE rồi hỏi "sao viết vậy".

### Quy trình

| Bước | Việc | Dừng chờ bạn? |
|---|---|---|
| 1. Xác định | Đoạn code nào, câu hỏi thật là gì (làm gì / vì sao / có cần không / có cách tốt hơn không) | Chỉ hỏi 1 câu nếu chưa rõ |
| 2. Hiểu code | Đọc code, nơi gọi, nơi bị gọi, test liên quan; tóm luồng | — |
| 3. Tìm lý do | `git blame` / `git log`, plan, design doc, spec-check, tech-debt, CLAUDE.md, ngưỡng độ phức tạp, pattern của repo; kiểm chứng từng lý do | — |
| 4. Đánh giá | Soi phòng thủ thừa, abstraction thừa, tự viết lại helper có sẵn, lệch pattern, code chết, rủi ro thật | — |
| 5. Đề xuất | Tối đa 2 phương án cụ thể với repo + đánh đổi + khuyến nghị, hoặc "giữ nguyên" | — |
| 6. Trả lời | Luồng · Vì sao (**có bằng chứng** / **suy luận** / **không có lý do**) · Đánh giá · Đề xuất | **Có** |
| 7. Sau khi chọn | Thay đổi nhỏ: test chốt hành vi → sửa → verify. Lớn: `/dev-kit:brainstorm` hoặc ghi tech-debt. Là bug: `/dev-kit:fix-bug` | — |

### Khác `fix-bug` thế nào?
| | `/dev-kit:fix-bug` | `/dev-kit:explain-code` |
|---|---|---|
| Khi nào | Code chạy **sai** | Code chạy được nhưng **khó hiểu** hoặc nghi chưa tối ưu |
| Đầu ra | Bản sửa + test hồi quy | Giải thích có nguồn + đề xuất; chỉ sửa khi bạn chọn |

### Skill sẽ không làm
- Bịa lý do cho hợp lý. Không tìm thấy lý do thì nói thẳng, kể cả khi chính Claude viết đoạn đó.
- Sửa code trước khi bạn chọn phương án.
- Đổi kiến trúc hay sửa bug trong skill này; việc đó chuyển sang `brainstorm` hoặc `fix-bug`.

---

## 12. Hook verify-gate

Hook chặn Claude báo "xong" khi typecheck, lint hoặc test còn báo lỗi ở **các file đã thay đổi**, **chỉ khi đang dùng `/dev-kit:execute-plan`, `/dev-kit:fix-bug` hoặc `/dev-kit:run-task`**. Lỗi ở file khác (code cũ, phần của member khác) không chặn. Bạn không cần gọi hook; nó tự chạy.

### Điều kiện hoạt động
Hook chỉ chạy khi **đủ cả bốn** điều kiện:
1. Thư mục làm việc nằm trong git repo.
2. Repo có `.claude/verify.json` với `commands` không rỗng.
3. Biến môi trường `DEV_KIT_VERIFY` khác `off`.
4. Hook đang **bật**, tức là bạn đang dùng `execute-plan`, `fix-bug` hoặc `run-task`.

| Việc xảy ra | Hook |
|---|---|
| Gọi `execute-plan`, `fix-bug` hoặc `run-task` (bạn gõ hoặc Claude tự gọi) | Bật |
| Nhắn tiếp bình thường, không gọi skill (vd duyệt cách sửa của `fix-bug`) | Giữ nguyên |
| Claude tự gọi `commit` (khi bạn yêu cầu), `code-review` (vd review cuối của `execute-plan`), hoặc `check-spec`, `write-plan`, `recheck-spec` (các bước của `run-task`) | Giữ nguyên |
| Subagent gọi skill (vd reviewer, QA của `run-task`) | Giữ nguyên |
| Gọi bất kỳ skill nào khác, hoặc bạn tự gõ `/dev-kit:commit`, `/dev-kit:code-review`, `/dev-kit:check-spec`, `/dev-kit:write-plan`, `/dev-kit:recheck-spec` | Tắt |
| Mở phiên mới hoặc `/clear` | Tắt |
| Resume phiên cũ | Giữ nguyên |

Skill khác cũng tính cả skill ngoài dev-kit. Nếu hook bị tắt khi đang làm dở, gọi lại `execute-plan`, `fix-bug` hoặc `run-task` để bật lại. Hook chỉ tính các thay đổi từ lúc bật lại.

Tắt hook không bỏ các bước verify ghi trong chính skill, ví dụ `recheck-spec` và `code-review --fix` vẫn tự chạy lệnh verify.

Thiếu một điều kiện thì hook không làm gì, nên cài dev-kit không ảnh hưởng tới repo chưa setup.

### Cách hoạt động
```
Hook chuyển từ tắt sang bật, hoặc resume phiên
  └─► ghi "dấu vân tay" working tree = git diff HEAD + danh sách file untracked
      (lúc bật còn ghi nội dung các file đang sửa dở; resume giữ nguyên bản ghi này)

Mỗi lần Claude định kết thúc lượt
  ├─ hook đang tắt → bỏ qua
  ├─ working tree giống lúc ghi dấu vân tay, hoặc giống lần pass gần nhất → bỏ qua (không tốn thời gian)
  ├─ không có file nào trong phạm vi (xem bên dưới) → bỏ qua
  └─ khác → chạy lần lượt từng lệnh trong verify.json, dừng ở lỗi đầu tiên thuộc file đã thay đổi
        ├─ tất cả pass → ghi nhận trạng thái này, cho dừng
        ├─ chỉ có lỗi ngoài file đã thay đổi → cho dừng, hiện cảnh báo cho bạn (một lần cho mỗi trạng thái)
        ├─ lỗi ở file đã thay đổi, chưa quá maxAttempts → chặn dừng, gửi lỗi cho Claude sửa tiếp
        │     (bạn đã bảo skip lỗi đó → Claude chạy lệnh skip hook in kèm rồi dừng, không thử lại;
        │      file lỗi không bị kiểm tra lại tới khi bị sửa tiếp)
        └─ quá maxAttempts lần liên tiếp → cho dừng và hiện thông báo để bạn tự xem
```

### Phạm vi: chỉ file đã thay đổi
"File đã thay đổi" là file khác với `HEAD` (đã `git add` hay chưa đều tính) và file mới chưa track, trừ file bị `.gitignore`. **File bạn sửa dở từ trước khi hook bật và không đổi thêm cũng không được tính**; nếu file đó bị sửa tiếp thì cả file được tính. Hook không phân biệt được bạn hay Claude sửa file sau khi bật, nên Claude được dặn không động vào file mình không sửa. File đã commit không được tính, nên commit hay code pull về của người khác không bị kiểm tra. Ngoại lệ: khi đang merge dở, file từ nhánh kia cũng khác `HEAD` nên vẫn bị tính.

| Loại lệnh | Cách chạy | Khi nào chặn |
|---|---|---|
| Có `{files}` | Chỉ nhận các file đã thay đổi (bỏ file đã xoá). Không có file phù hợp thì bỏ qua lệnh. | Lệnh fail |
| Không có `{files}` | Chạy nguyên lệnh, vì typecheck thường cần cả project | Lệnh fail **và** output báo lỗi ở file đã thay đổi. Claude chỉ nhận các dòng liên quan tới file đó. |

Những điều cần biết:
- Phạm vi tính theo **file**, không theo dòng. Nếu bạn sửa file có sẵn lỗi cũ, lỗi cũ trong file đó vẫn bị tính.
- Với lệnh không có `{files}`, hook nhận biết lỗi qua đường dẫn file trong output. Nếu thay đổi của bạn chỉ gây lỗi ở file khác (ví dụ đổi type làm hỏng nơi gọi), hook chỉ cảnh báo, không chặn. CI chạy cả repo vẫn cần thiết.
- Nếu output không có đường dẫn đầy đủ (ví dụ `go test` chỉ in tên file), hook không nhận ra lỗi và chỉ cảnh báo. Nên dùng `{files}` khi tool hỗ trợ.
- Tool in đường dẫn tính từ package (hay gặp ở monorepo) thì phải đặt `cwd`.
- Đường dẫn trong `{files}` luôn bắt đầu bằng `./`. Trên Windows, đường dẫn có `%` hoặc `!` không được đưa vào lệnh vì `cmd.exe` có thể thay chúng bằng biến môi trường. Hook báo cho bạn các file chưa được kiểm tra này.

Khi bị chặn, Claude được dặn phải sửa thật: không tắt rule, không thêm `eslint-disable` hay `noqa` để lách. Nếu thật sự không sửa được, Claude phải giải thích lý do cho bạn.

### `.claude/verify.json`

```json
{
  "commands": [
    "npm run typecheck",
    { "run": "npx eslint --max-warnings 0 --no-warn-ignored {files}", "ext": [".ts", ".tsx"] },
    { "run": "npx vitest related --run --passWithNoTests {files}", "ext": [".ts", ".tsx"] }
  ],
  "maxAttempts": 3,
  "timeoutSec": 600
}
```

| Trường | Bắt buộc | Mặc định | Ý nghĩa |
|---|---|---|---|
| `commands` | Có | — | Lệnh chạy tuần tự. Mỗi lệnh là chuỗi hoặc object `{ run, ext, cwd }`. Exit code ≠ 0 là fail. |
| `run` | Có (nếu là object) | — | Lệnh cần chạy. `{files}` được thay bằng danh sách file **đã quote sẵn**, nên đừng đặt `{files}` trong dấu nháy. |
| `ext` | Không | mọi file | Chỉ xét file có đuôi này, ví dụ `[".ts", ".tsx"]`. Không có file nào khớp thì bỏ qua lệnh. |
| `cwd` | Không | root repo | Thư mục chạy lệnh. Chỉ xét file trong thư mục này; đường dẫn trong `{files}` tính từ đây. |
| `maxAttempts` | Không | `3` | Số lần fail liên tiếp tối đa trước khi cho dừng |
| `timeoutSec` | Không | `600` | Timeout cho **mỗi** lượt chạy, tính bằng giây. Danh sách `{files}` quá dài được chia thành nhiều lượt. |

Nguyên tắc chọn lệnh:
- Lệnh nhanh đặt trước, lệnh chậm đặt sau: typecheck → lint → test.
- Lint: gọi thẳng tool với `{files}`. `npm run lint -- {files}` vẫn lint cả repo nếu script là `eslint .`.
- Typecheck: không thêm `{files}` vào `tsc`, vì như vậy `tsc` không dùng `tsconfig.json`.
- Test: dùng chế độ chạy test liên quan, như `vitest related --run` hoặc `jest --findRelatedTests`.
- Lint phải **fail khi có warning**, ví dụ ESLint `--max-warnings 0`. Nếu không, các rule độ phức tạp ở mức warn sẽ không chặn được gì.
- Không dùng lệnh auto-fix (`--fix`) và không đưa e2e hay build Docker vào. Chỉ dùng lệnh chạy xong trong vài phút.
- **Tổng thời gian** mọi lệnh phải dưới 15 phút, vì giới hạn của hook là 900 giây.

Ví dụ cho các stack khác:

```jsonc
// Python
{ "commands": ["uv run mypy .", { "run": "uv run ruff check --force-exclude {files}", "ext": [".py"] }, "uv run pytest -q"] }

// Go
{ "commands": ["go build ./...", "golangci-lint run", "go test ./..."] }

// Java / Gradle
{ "commands": ["./gradlew check"] }

// Monorepo pnpm: tách theo package, đặt cwd để hook hiểu đúng đường dẫn
{ "commands": [
  { "run": "pnpm exec tsc --noEmit", "cwd": "packages/web", "ext": [".ts", ".tsx"] },
  { "run": "pnpm exec eslint --max-warnings 0 --no-warn-ignored {files}", "cwd": "packages/web", "ext": [".ts", ".tsx"] }
] }
```

> **Windows:** lệnh được chạy qua shell mặc định của hệ thống (`cmd.exe`). Các lệnh như `npm run ...`, `pnpm ...` hay `go ...` chạy bình thường. Cú pháp riêng của bash như `./script.sh` hay `VAR=x cmd` sẽ không chạy; hãy bọc chúng thành script trong `package.json` hoặc `Makefile`.

### Tắt tạm thời
Đặt biến môi trường `DEV_KIT_VERIFY=off` **trước khi** mở Claude Code:
```powershell
$env:DEV_KIT_VERIFY = "off"; claude      # PowerShell
```
```bash
DEV_KIT_VERIFY=off claude                # bash / zsh
```
Để tắt lâu dài cho riêng máy bạn, thêm `"env": { "DEV_KIT_VERIFY": "off" }` vào `.claude/settings.local.json`. Đừng xoá `verify.json` vì file này dùng chung cho cả team.

---

## 13. Ví dụ một task từ đầu đến cuối

Task: *"Thêm áp mã giảm giá ở checkout"*, spec ở `docs/specs/checkout.pdf`. Repo đã chạy `/dev-kit:setup` từ trước.

```
1. /dev-kit:check-spec docs/specs/checkout.pdf
   → .dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md: 8 yêu cầu, 3 câu hỏi mở
   → hỏi PM, trả lời trong chat, skill ghi vào file spec-check

2. Còn phải chọn: tính giá giảm ở BE hay FE?
   /dev-kit:brainstorm .dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md
   → chọn "tính ở BE" → .dev-kit/specs/2026-11-27-ap-ma-giam-gia-design.md → bạn duyệt
   (Nếu chỉ có một cách làm hợp lý: bỏ bước này, gọi thẳng /dev-kit:write-plan <spec-check>)

3. /dev-kit:write-plan .dev-kit/specs/2026-11-27-ap-ma-giam-gia-design.md
   → .dev-kit/plans/2026-11-27-ap-ma-giam-gia.md: 5 task, Chế độ test: TDD

4. /dev-kit:execute-plan .dev-kit/plans/2026-11-27-ap-ma-giam-gia.md
   → tạo branch feat/ap-ma-giam-gia, từng task: test fail → code → pass (không commit)

5. Claude định báo xong → verify-gate chạy
   → lint fail: hàm applyCoupon 72 dòng > 50 → Claude tự tách hàm → chạy lại, pass

6. /dev-kit:recheck-spec .dev-kit/spec-checks/ap-ma-giam-gia-spec-check.md
   → 7 ✅ · 1 ⚠️ (text lỗi lệch spec) → sửa → chạy lại → 8 ✅

7. /dev-kit:code-review --fix
8. /dev-kit:create-pr --vi
```

Task nhỏ, chỉ có một cách làm: sau bước 1 gõ `Làm task theo <spec-check>, không cần brainstorm, làm luôn`, rồi nhảy tới bước 6 (verify-gate không chạy vì không dùng `execute-plan`).

Task UI không cần file test: ở bước 3 thêm `--skip-test`; bước 4 sẽ chạy lint/typecheck/test có sẵn và cuối cùng đưa bạn danh sách kiểm tra tay.

Gặp bug trong lúc làm: dùng `/dev-kit:fix-bug <mô tả>`, xong quay lại bước đang dở. Không hiểu đoạn code Claude vừa viết: `/dev-kit:explain-code <file:line>`.

---

## 14. Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| Lỗi hook `Cannot find module '...\.claude\hooks\<tên>.cjs'` | `~/.claude/settings.json` gọi script không còn tồn tại. Đây không phải hook của dev-kit: hook của dev-kit nằm trong thư mục plugin, không nằm trong `~/.claude/hooks` | Khôi phục script, hoặc xoá mục gọi script đó trong `hooks` của `~/.claude/settings.json` rồi khởi động lại phiên |
| Hook không chạy | Không dùng `execute-plan`/`fix-bug`/`run-task` hoặc đã chuyển sang skill khác (xem [mục 12](#12-hook-verify-gate)), repo thiếu `.claude/verify.json`, không phải git repo, hoặc `DEV_KIT_VERIFY=off` đang được đặt | Chạy `/dev-kit:setup`; kiểm tra `git status`; kiểm tra env |
| Hook không chạy dù đã có file | `commands` rỗng, JSON sai cú pháp, hoặc plugin chưa được nạp | Kiểm tra JSON; chạy `/plugin` để xem dev-kit đã bật chưa; khởi động lại phiên |
| `node: command not found` | Node chưa có trong `PATH` của Claude Code | Cài Node hoặc thêm vào `PATH`, rồi mở lại Claude Code |
| Claude bị chặn vì lỗi không liên quan task | File đã thay đổi có sẵn lỗi cũ, hoặc lệnh có `{files}` vẫn kiểm tra cả repo (ví dụ `npm run lint -- {files}` với script `eslint .`) | Lỗi cũ: ghi vào `docs/tech-debt.md` và loại trừ đúng file đó. Lệnh sai: gọi thẳng tool với `{files}` |
| Cảnh báo "không báo lỗi ở file đã thay đổi nên không chặn" | Lỗi ở phần khác, lỗi gián tiếp, lệnh không chạy được/quá thời gian, hoặc output không có đường dẫn tính từ root | Chạy lại lệnh để xem. Nếu lỗi đúng là của file bạn sửa, dùng `{files}` hoặc đặt `cwd` |
| Hook "chạy mãi" hoặc bị ngắt giữa chừng | Lệnh verify quá chậm, tổng thời gian vượt 15 phút | Bỏ e2e và build khỏi `commands`; dùng lệnh chỉ chạy phần bị ảnh hưởng (`nx affected`, `turbo --filter`) |
| Đã sửa xong nhưng hook vẫn không chạy lại | Working tree giống hệt lần pass/cảnh báo gần nhất, hoặc mọi thay đổi đã commit (đây là hành vi đúng) | — |
| Muốn reset trạng thái hook | State lưu ở `<thư mục temp>/dev-kit-verify/<session-id>.json` | Xoá file đó, hoặc mở phiên mới / gõ `/clear` |
| Lệnh chạy được ở terminal nhưng fail trong hook (Windows) | Hook chạy qua `cmd.exe`, không phải bash/PowerShell | Bọc lệnh thành script `npm run ...` hoặc `make ...` |
| `/dev-kit:...` không hiện trong gợi ý | Chưa cài, hoặc chưa khởi động lại sau khi cài/cập nhật | `/plugin install dev-kit@dev-kit` rồi khởi động lại phiên |

---

## 15. Câu hỏi thường gặp

**Cài dev-kit có làm chậm repo chưa setup không?**
Không. Ở repo không có `.claude/verify.json`, hook thoát ngay.

**Có tự động sửa code khi lint fail không?**
Hook chỉ chặn và gửi lỗi cho Claude. Claude sẽ sửa trong lượt tiếp theo, giống như khi bạn báo lỗi cho Claude.

**Tôi tự sửa file ngoài Claude thì hook có chạy không?**
Có, nếu hook đang bật. Hook so sánh working tree trên máy bạn, không phân biệt bạn hay Claude sửa. Nếu có thay đổi mới kể từ lúc hook bật, khi Claude kết thúc lượt tiếp theo, mọi file chưa commit đều được verify.

**Có thể nới ngưỡng độ phức tạp cho repo của tôi không?**
dev-kit chỉ cho phép siết chặt hơn. Với code cũ vi phạm, hãy dùng cơ chế "sửa dần" (loại trừ từng file, ghi vào tech-debt) thay vì nới ngưỡng.

**check-spec có đọc được Google Docs hoặc Confluence không?**
Không trực tiếp. Hãy export ra `.pdf`, `.md` hoặc `.docx` rồi đặt vào repo, hoặc dán nội dung vào lệnh.

**Phát triển dev-kit thì test thế nào?**
Chạy `npm test` ở thư mục dev-kit (test hook verify-gate, điều kiện bật và phạm vi file, script detect-stack, annotate-diff và cấu trúc skill bằng `node:test`, không cần cài dependency). Sau khi sửa, chạy `/plugin marketplace update dev-kit` rồi khởi động lại phiên để dùng bản mới.

---

## 16. Chạy trọn task — `/dev-kit:run-task`

Giao một yêu cầu, Claude tự chạy cả quy trình như một nhóm dev nhỏ rồi dừng ở bước bạn xem diff. Nguyên tắc: **một agent làm, nhiều agent soát**.

| Vai trò | Ai | Thấy gì | Được làm gì |
|---|---|---|---|
| Dev | phiên chính | mọi thứ, xuyên suốt từ yêu cầu tới sửa lỗi | code, test, sửa lỗi; không commit |
| Tester | agent `task-tester` | spec-check + Interfaces của plan, **không** thấy code | chỉ ghi file test chấp nhận |
| Reviewer | agent `task-reviewer` | diff + spec-check, **không** đọc plan | chỉ đọc |
| QA | agent `task-qa` | spec-check + code trên branch | chỉ ghi kết quả recheck vào spec-check |

Phần làm giao cho một agent vì mỗi lần bàn giao giữa các agent là mất chi tiết. Phần soát giao cho agent mới vì người viết code thường review theo đúng cách mình đã nghĩ nên dễ bỏ sót lỗi của chính mình.

### Cú pháp
```
/dev-kit:run-task <yêu cầu / đường dẫn spec / ticket> [--skip-test]
/dev-kit:run-task <yêu cầu> --solo
/dev-kit:run-task .dev-kit/plans/<plan đang chạy dở>.md      # tiếp tục sau khi bị ngắt
```

### Chế độ đầy đủ
```
1. check-spec        → .dev-kit/spec-checks/<slug>-spec-check.md (câu hỏi mở → quyết định tạm ⏳)
2. write-plan        → .dev-kit/plans/<ngày>-<slug>.md, cuối plan có mục "## Run-task" ghi tiến độ
3. task-tester       → test chấp nhận (tên file có "acceptance"), fail vì chưa có code
                       (chỉ cho hàm logic thuần và hook/handler phức tạp; bỏ qua khi
                        --skip-test, repo không có lệnh test, hoặc task chỉ có UI)
4. execute-plan      → code tới khi test của plan và test chấp nhận đều pass
5. task-reviewer     → vòng 1; còn lỗi quan trọng → dev sửa → reviewer mới, vòng 2
6. task-qa           → recheck-spec + verify; còn ❌ → dev sửa → QA mới, lần 2
7. Báo cáo           → quyết định tạm cần bạn xác nhận, kết quả từng vòng soát, việc còn lại
```

- Claude chỉ dừng hỏi khi không hiểu được yêu cầu, khi một câu hỏi mở làm phạm vi khác hẳn tuỳ câu trả lời, hoặc khi sắp làm thao tác không đảo ngược được. Các câu hỏi mở khác được quyết định tạm, ghi `⏳ Tạm: …` trong spec-check, và liệt kê ở báo cáo cuối để bạn xác nhận.
- Dev không được sửa test chấp nhận để cho pass. Chỉ sửa khi test mâu thuẫn với spec-check, và phải ghi lại trong plan để reviewer soát.
- Review tối đa 2 vòng, QA tối đa 2 lần. Hết vòng mà vẫn còn lỗi thì Claude dừng sửa và báo lại cho bạn.
- Lỗi nhỏ và lỗi nghi ngờ không được sửa tự động, chỉ liệt kê.
- Không commit. Xem diff xong thì dùng `/dev-kit:create-pr`.

### Chế độ `--solo`
Cho task nhỏ (1–3 file, chỉ một cách làm): không gọi subagent, không tạo file spec-check hay plan. Claude đọc code, liệt kê các ý "xong khi…", code (có test trước nếu thay đổi hành vi của hàm logic thuần hoặc hook/handler có xử lý phức tạp và repo có test; UI và chỗ chỉ gọi API không viết test), chạy verify, tự review theo checklist của `code-review`, rồi báo cáo. Đây là tự review nên yếu hơn chế độ đầy đủ. Nếu task hoá ra lớn hơn dự kiến, Claude sẽ đề xuất chạy thêm `/dev-kit:code-review` trong phiên mới.

### Chi phí
Chế độ đầy đủ gọi 3–5 subagent, mỗi agent đọc lại code từ đầu, nên tốn token gấp nhiều lần so với tự làm. Hãy dùng nó cho task có spec và có nhiều yêu cầu cần chấm. Việc sửa vài dòng nên dùng `--solo`.

### Khi bị ngắt giữa chừng
Tiến độ nằm trong mục `## Run-task` ở cuối plan, mỗi bước xong được tick kèm kết quả. Gọi `/dev-kit:run-task <plan>` để chạy tiếp từ bước chưa tick.
