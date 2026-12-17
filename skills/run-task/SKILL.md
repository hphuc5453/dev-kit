---
name: run-task
description: Chạy trọn một task từ yêu cầu tới diff sẵn sàng review theo mô hình "một agent làm, nhiều agent soát" — phiên chính làm dev xuyên suốt (check-spec → write-plan → execute-plan → sửa lỗi), còn tester (viết test chấp nhận từ spec trước khi có code), reviewer (review độc lập, không đọc plan) và QA (recheck-spec + verify) là subagent context mới, quyền hẹp; sửa lỗi tối đa 2 vòng, câu hỏi mở thành quyết định tạm, không tự commit. --solo cho task nhỏ (không subagent, không file spec-check/plan). Dùng khi user nói "run task", "chạy task", "làm trọn task này", "giao task", "làm từ đầu tới cuối".
argument-hint: "<yêu cầu | đường dẫn hoặc link spec | plan đang chạy dở> [--solo] [--skip-test]"
---

# dev-kit:run-task

Chạy một task từ yêu cầu tới **diff sẵn sàng cho người review**, như một nhóm dev nhỏ:

| Vai trò | Ai | Context | Quyền |
|---|---|---|---|
| Dev | phiên chính (bạn) | xuyên suốt: yêu cầu → plan → code → sửa lỗi | mọi quyền, trừ commit/push |
| Tester | agent `dev-kit:task-tester` | spec-check + Interfaces của plan, **không** thấy code | chỉ ghi file test |
| Reviewer | agent `dev-kit:task-reviewer` | diff + spec-check, **không** đọc plan | chỉ đọc |
| QA | agent `dev-kit:task-qa` | spec-check + code trên branch | chỉ ghi kết quả vào spec-check |

Lý do chia như vậy: phần **làm** cần giữ nguyên context (mỗi lần bàn giao giữa các agent là mất chi tiết), nên một agent làm hết. Phần **soát** cần góc nhìn chưa bị cách nghĩ của người làm dẫn dắt, nên giao cho agent mới.

## Nguyên tắc
- **Không tự commit, push, tạo PR.** Dừng ở bước báo cáo để user xem diff.
- **Làm liên tục**, không hỏi "làm tiếp không?". Chỉ dừng hỏi user khi:
  1. thao tác không đảo ngược được, nhạy cảm bảo mật, hoặc tác động ra ngoài repo (như `dev-kit:execute-plan`);
  2. không hiểu được yêu cầu, hoặc một câu hỏi mở làm phạm vi khác hẳn tuỳ câu trả lời (mọi hướng đều là đoán). Gom các câu đó, hỏi **một lần**.
- **Câu hỏi mở còn lại → quyết định tạm**, ghi lại, làm tiếp. User xem lại ở báo cáo cuối.
- **Bàn giao qua file**, không qua chat: spec-check, plan (mục `## Run-task` ghi tiến độ), kết quả recheck. Sau khi bị compact, tin file và `git status` hơn trí nhớ.
- **Giới hạn vòng:** review tối đa 2 vòng, QA tối đa 2 lần. Hết vòng mà còn lỗi → dừng sửa, báo user.
- verify-gate bật suốt quá trình (repo có `.claude/verify.json`): khi bạn định dừng, lỗi typecheck/lint/test ở file đã đổi sẽ bị chặn lại để sửa.

## 1. Đọc input
- Cờ: `--solo`, `--skip-test`. Phần còn lại là yêu cầu: text, đường dẫn spec (`.pdf/.md/.txt/.docx`), link docs, ticket. Link docs → luôn tải bản mới nhất theo mục "Đọc spec từ link" của `dev-kit:check-spec` (cả ở chế độ `--solo`: tải vào scratchpad).
- `$ARGUMENTS` là một plan có mục `## Run-task` → **tiếp tục** từ bước chưa tick đầu tiên (mục 4), dùng spec-check mà plan trỏ tới.
- Yêu cầu là báo lỗi (stack trace, "bị lỗi", "không chạy") → báo user dùng `dev-kit:fix-bug`, dừng.
- Không có yêu cầu → hỏi user rồi dừng.

## 2. Chuẩn bị (cả hai chế độ)
- Đọc CLAUDE.md, `docs/code-standards.md`, `.claude/verify.json`. Xác định branch main (`git symbolic-ref refs/remotes/origin/HEAD`, không có thì `main`/`master`).
- Đang ở main/master → tạo branch theo quy ước của repo (mặc định `feat/<slug>`) trước khi ghi bất kỳ file nào.
- Working tree có thay đổi không thuộc task → hỏi user trước khi bắt đầu.
- `<skill>` là "Base directory" hiển thị khi skill này được nạp; thư mục plugin là `<skill>/../..`.

## 3. Chế độ `--solo` (task nhỏ)
Không subagent, không tạo file spec-check hay plan. Hợp với việc sửa 1–3 file, chỉ có một cách làm.
1. **Hiểu yêu cầu:** đọc code liên quan. Viết vào todo danh sách "xong khi…" (mỗi ý kiểm tra được đúng/sai). Chỗ mơ hồ → quyết định tạm, ghi lại cho báo cáo.
2. **Làm:** theo mục "Viết code đơn giản" của `dev-kit:execute-plan` (`<skill>/../execute-plan/SKILL.md`). Thay đổi hành vi của **hàm logic thuần** hoặc **hook/handler có xử lý phức tạp** (theo mục "Phạm vi test" của `dev-kit:write-plan`), repo có test cho vùng đó và không có `--skip-test` → viết test trước, thấy fail đúng lý do, rồi code. UI và hook/handler chỉ gọi API → không viết test, kiểm tra tay.
3. **Verify:** chạy toàn bộ lệnh trong `.claude/verify.json` (`{files}` = file đã đổi), đọc output. Lỗi có sẵn ở file ngoài task → không sửa, chỉ báo.
4. **Tự review:** đọc diff (`git diff $(git merge-base <main> HEAD)` + file untracked mới) theo `<skill>/../code-review/references/checklist.md`. Lỗi `quan trọng` → sửa một lượt, chạy lại verify. Lỗi `nhỏ` → liệt kê.
5. **Báo cáo** theo mục 5, ghi rõ: đây là **tự review**, yếu hơn review độc lập. Task hoá ra lớn hơn dự kiến (hơn ~5 file, hoặc phải chọn giữa nhiều cách làm) → đề xuất chạy `dev-kit:code-review` trong phiên mới.

## 4. Chế độ đầy đủ

### Bước 1 — Chốt yêu cầu (dev)
Gọi skill `dev-kit:check-spec` với yêu cầu (bỏ các cờ). Làm theo skill đó, **trừ** chỗ dừng chờ user ở mục 4 và 6:
- Câu hỏi mở trả lời được từ codebase, chuẩn của repo hoặc thông lệ → chốt luôn, ghi `✔ đã chốt: <câu trả lời> (từ <nguồn>)`.
- Còn lại → ghi `⏳ Tạm: <quyết định> — <vì sao> — <nếu sai thì sửa ở đâu>` và làm tiếp. Chọn phương án hẹp nhất, dễ đổi nhất.
- Chỉ dừng theo điều 2 của mục Nguyên tắc.

Spec-check của task đã có sẵn → dùng lại, chỉ cập nhật nếu yêu cầu mới khác.

### Bước 2 — Lập plan (dev)
Gọi skill `dev-kit:write-plan <spec-check>` (thêm `--skip-test` nếu user truyền). Làm theo skill đó, **trừ**:
- Không đề xuất `dev-kit:brainstorm`. Có nhiều cách làm → tự chọn cách đơn giản nhất đáp ứng spec-check, ghi vào phần quyết định tạm của plan kèm phương án đã loại và lý do.
- Không hỏi "Plan đã đúng ý chưa?" ở mục 9.

Thêm vào **cuối** plan:

```markdown
## Run-task
- [x] 1. Chốt yêu cầu: <đường dẫn spec-check>
- [x] 2. Lập plan
- [ ] 3. Test chấp nhận: <file | bỏ qua: lý do>
- [ ] 4. Triển khai
- [ ] 5. Review vòng 1: <dòng REVIEW>
- [ ] 6. Review vòng 2: <dòng REVIEW | không cần>
- [ ] 7. QA lần 1: <dòng QA>
- [ ] 8. QA lần 2: <dòng QA | không cần>
```

Tick và điền mỗi dòng **ngay khi** bước đó xong.

### Bước 3 — Test chấp nhận (tester)
Bỏ qua (ghi lý do vào dòng 3) khi: plan là `skip-test`, repo không có lệnh test (trong `.claude/verify.json` hay CLAUDE.md), hoặc Interfaces của plan không có hàm logic thuần hoặc hook/handler có xử lý phức tạp (task chỉ có UI / gọi API đơn giản).

Còn lại → gọi agent `dev-kit:task-tester` (mục 6) với: đường dẫn spec-check, đường dẫn plan, tên branch main. Ghi các file test và lệnh chạy vào dòng 3.

Với dev (bạn) từ đây: **test chấp nhận là đích phải đạt, không sửa để cho pass.** Chỉ được sửa khi test mâu thuẫn với spec-check: ghi vào mục "Quyết định khi triển khai" của plan, trích đúng câu trong spec-check. Reviewer sẽ soát lại chỗ sửa đó.

### Bước 4 — Triển khai (dev)
Gọi skill `dev-kit:execute-plan <plan>`. Làm theo skill đó, **trừ**:
- Lệnh chạy test chấp nhận (nếu có) thêm vào verify cuối của task cuối cùng; mọi test chấp nhận phải pass.
- Mục 5 (Review cuối): chỉ làm bước 1 (chạy toàn bộ verify). Bỏ bước 2–4: reviewer độc lập làm việc này.
- Bỏ mục 6 (Báo cáo): quay lại run-task, sang bước 5.

### Bước 5 — Review độc lập (reviewer), tối đa 2 vòng
**Vòng 1:** gọi agent `dev-kit:task-reviewer` với: tên branch main, đường dẫn spec-check, danh sách file test chấp nhận, `vòng 1`. **Không** đưa đường dẫn plan, không kể lý do mình làm vậy.

Đọc dòng `REVIEW: quan_trong=… nho=… nghi_ngo=…` cuối báo cáo, chép vào dòng 5 của plan.
- `quan_trong=0` → dòng 6 ghi `không cần`, sang bước 6.
- Còn lỗi quan trọng → **dev sửa**, với từng lỗi:
  - Kiểm chứng lại trên code. Đúng → sửa tối thiểu, đúng phạm vi lỗi. Plan TDD và lỗi đổi hành vi của hàm logic thuần hoặc hook/handler có xử lý phức tạp → test tái hiện fail trước rồi pass; lỗi ở UI hoặc chỗ chỉ gọi API → kiểm tra tay.
  - Sai (reviewer hiểu nhầm) → không sửa, ghi bằng chứng (`file:line`, test, trích spec-check).
  - Sửa xong tất cả → chạy toàn bộ verify, đọc output.
- **Vòng 2:** gọi một reviewer **mới** với cùng input, `vòng 2`, thêm bảng `# | Lỗi vòng 1 | Đã sửa ở file:line | Không sửa: bằng chứng`. Chép dòng REVIEW vào dòng 6.
- Sau vòng 2 còn lỗi quan trọng → không sửa tiếp, đưa vào báo cáo cho user quyết.

Lỗi `nhỏ` và `nghi ngờ`: không sửa, đưa vào báo cáo.

### Bước 6 — QA (qa), tối đa 2 lần
Gọi agent `dev-kit:task-qa` với: đường dẫn spec-check, tên branch main, file test chấp nhận và lệnh chạy, `lần 1`. Đọc dòng `QA: …`, chép vào dòng 7 của plan.
- `chua_dat=0`, `verify=pass`, không còn ⚠️ sửa được trong code (text lệch, thiếu edge case) → dòng 8 ghi `không cần`, sang bước 7.
- Còn lại → dev sửa các mục ❌ / ⚠️ / blocker verify theo gợi ý của QA (cùng quy tắc như sửa lỗi review), chạy toàn bộ verify, rồi gọi QA **mới** `lần 2`, chép vào dòng 8.
- ❓ (cần kiểm tra tay hoặc hỏi PM) → không sửa, đưa vào báo cáo.

Sửa sau QA mà đổi logic (không chỉ text) → ghi trong báo cáo rằng các thay đổi này chưa qua review độc lập.

## 5. Báo cáo cuối (rồi dừng)
Ngắn, theo thứ tự:
1. **Kết quả:** chế độ (đầy đủ / solo), branch, file đã tạo/sửa (chưa commit), kết quả verify cuối (lệnh + pass/fail).
2. **Quyết định tạm cần user xác nhận:** mọi mục `⏳` trong spec-check và quyết định tạm trong plan, mỗi dòng kèm "nếu sai thì sửa ở đâu".
3. **Đội soát:** test chấp nhận (số yêu cầu đã phủ), review (dòng REVIEW từng vòng), QA (dòng QA từng lần).
4. **Còn lại cho user:** lỗi quan trọng chưa sửa sau 2 vòng, lỗi nhỏ, nghi ngờ, kiểm tra tay, thay đổi chưa qua review độc lập.
5. **Bước tiếp:** user xem diff → `dev-kit:create-pr` (hoặc `dev-kit:commit`).

Không nói "xong", "pass" cho phần nào chưa có lệnh hoặc báo cáo subagent chứng minh trong lượt này.

## 6. Gọi subagent
- Dùng tool Agent, `subagent_type` là tên agent (`dev-kit:task-tester`, `dev-kit:task-reviewer`, `dev-kit:task-qa`), chạy foreground (cần kết quả để đi tiếp). Không chạy song song hai agent.
- Không tìm thấy agent type (plugin chưa nạp agent) → dùng `general-purpose`, đầu prompt dán nguyên phần thân của `<skill>/../../agents/<tên>.md` (bỏ frontmatter), dặn rõ phần "Được và không được" vì tool không bị giới hạn.
- Prompt chỉ chứa input mà agent đó cần (ghi ở mục "Input" trong file agent). Không dán tóm tắt của mình về code, không giải thích vì sao code viết vậy: điều đó làm mất tính độc lập.
- Báo cáo thiếu dòng trạng thái cuối (`TEST CHẤP NHẬN`, `REVIEW:`, `QA:`) → gọi lại một lần. Vẫn thiếu → tự làm bước đó theo skill tương ứng, ghi rõ trong báo cáo là **tự làm, không độc lập**.
- Sau mỗi subagent: `git status` để chắc nó không sửa file ngoài quyền (reviewer: không file nào; QA: chỉ spec-check; tester: chỉ file test). File trong `.dev-kit/` bị git bỏ qua nên không hiện trong `git status`: so thời gian sửa (`ls -lt .dev-kit/*/`). Có → hoàn tác đúng phần đó và ghi vào báo cáo.

## Ngụy biện thường gặp
| Ý nghĩ | Thực tế |
|---|---|
| "Mình hiểu code nhất, tự review cho nhanh" | Đó chính là lý do phải để người khác review. Gọi reviewer. |
| "Đưa plan cho reviewer để nó hiểu ý đồ" | Reviewer hiểu ý đồ sẽ chấm theo ý đồ, không chấm theo spec. Không đưa. |
| "Test chấp nhận này khó pass, sửa test cho nhanh" | Test là đích. Chỉ sửa khi nó mâu thuẫn spec-check, và phải ghi lại. |
| "Vòng 3 nữa là sạch" | Hết 2 vòng mà còn lỗi thì vấn đề nằm ở yêu cầu hoặc thiết kế. Báo user. |
| "Câu hỏi mở này nên hỏi user" | Chỉ hỏi khi mọi hướng đều là đoán. Còn lại quyết định tạm, ghi lại, làm tiếp. |
| "Xong rồi, commit luôn cho gọn" | User chưa xem diff. Dừng ở báo cáo. |
| "Task nhỏ nhưng cứ chạy đủ đội cho chắc" | Đủ đội tốn gấp nhiều lần token. Task nhỏ dùng `--solo`. |
