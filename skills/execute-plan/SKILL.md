---
name: execute-plan
description: Triển khai một plan (.dev-kit/plans/*.md) tuần tự trong phiên hiện tại — làm từng task theo đúng thứ tự bước, TDD hoặc skip-test theo dòng "Chế độ test" của plan, chạy và đọc output mọi lệnh verify, tick checkbox trong file plan, không tự commit (để user tự commit khi xong), ghi lại quyết định khi plan sai, tự review toàn branch ở cuối. Dùng khi user nói "chạy plan", "làm theo plan", "execute plan", "triển khai plan", hoặc sau khi dev-kit:write-plan được duyệt.
argument-hint: "<đường dẫn plan>"
---

# dev-kit:execute-plan

Tự làm plan, từng task một, trong phiên này. Plan đã làm phần suy nghĩ: làm đúng theo plan, chứng minh mỗi bước bằng lệnh đã chạy và output đã đọc, và để lại dấu vết sống sót qua việc chính mình quên (compact context).

**Không tự commit.** Không chạy `git commit`, không gọi `dev-kit:commit` hay `dev-kit:create-pr`, kể cả khi plan có bước commit. Mọi thay đổi để lại trong working tree cho user tự review và commit. Chỉ commit khi user yêu cầu rõ trong phiên này.

**Làm liên tục:** không dừng hỏi "làm tiếp không?" giữa các task. Giữa các tool call chỉ ghi tối đa một dòng ngắn.

**Quyết định, không đứng chờ.** Xung đột, chỗ mơ hồ, plan sai → tự quyết. Spec là căn cứ cao nhất, plan là lập luận của nó, phán đoán của mình giải quyết phần cả hai không trả lời. Mọi lệch khỏi plan phải ghi lại (mục 4). Lệch mà không ghi là quyết định giấu.

**Chỉ dừng hỏi user khi:**
1. thao tác không đảo ngược được hoặc phá huỷ (xoá dữ liệu, migration trên DB thật, `reset --hard`);
2. thao tác nhạy cảm bảo mật (secret, quyền, auth);
3. tác động ra ngoài repo cần hỏi trước theo thông lệ (push, merge, publish, gọi dịch vụ ngoài);
4. plan hỏng tới mức mọi hướng đi tiếp đều là đoán.

## 1. Chuẩn bị
- Đọc plan **một lần đầy đủ**. Plan có link Spec / Spec-check → đọc cả hai. Không tìm thấy spec → ghi vào mục Quyết định: "không có spec, các quyết định là tạm".
- Đọc dòng `**Chế độ test:**` → `TDD` hoặc `skip-test`. Không có dòng đó → coi là TDD.
- Đọc CLAUDE.md, `docs/code-standards.md`, `.claude/verify.json`.
- **Branch:** đang ở main/master → tạo branch mới theo quy ước của repo (mặc định `feat/<slug>`) trước khi sửa code; user đã nói rõ được làm trên main thì thôi. Working tree có thay đổi không thuộc plan → hỏi user trước khi bắt đầu.
- **Tiến độ:** nguồn đúng là checkbox trong file plan (không có commit để đối chiếu). Bước đã tick `- [x]` → đã xong, **không làm lại**; tiếp từ bước chưa tick đầu tiên. Sau khi bị compact, tin checkbox và `git status` / `git diff` hơn trí nhớ.
- **File của từng task:** ghi nhớ trong todo của task danh sách file task đã tạo/sửa (từ mục **Files** của plan + file thực tế đã đổi). Không có commit tách task, nên dọn code và verify của task dựa vào danh sách này.
- **Soát xung đột một lần** trước Task 1: mỗi task dùng thứ task trước cung cấp (khối Interfaces) → tên, chữ ký, kiểu có khớp không. Không khớp → quyết theo spec, ghi vào mục Quyết định, rồi bắt đầu.
- Tạo todo cho mỗi task.

## 2. Vòng lặp mỗi task
1. Đánh dấu todo của task là đang làm. Đọc lại **đúng đoạn của task đó** trong plan (không làm theo trí nhớ: trí nhớ chỉ là bản tóm tắt, plan có giá trị chính xác).
2. Làm từng bước theo thứ tự. Bước có lệnh và `Expected:` → chạy lệnh, đọc output, so sánh:
   - **Khớp** → tick `- [x]` bước đó trong file plan, sang bước tiếp.
   - **Code sai** → tìm nguyên nhân gốc theo bước 2 của `dev-kit:fix-bug` (lần ngược, mỗi lần một giả thuyết). Không vá triệu chứng cho khớp output.
   - **Plan sai** (bước mâu thuẫn spec, interface không khớp, lệnh không thể chạy) → thay đổi nhỏ nhất thoả spec, ghi vào mục Quyết định, làm tiếp.
3. Output dài (test suite, build) → ghi ra file trong scratchpad, đọc phần cuối; không đổ cả vào context.
4. **Dọn code** trước lần verify cuối của task: đọc lại diff các file của task (`git diff HEAD -- <file>`, file mới thì đọc cả file; phần do task trước sửa trong cùng file không thuộc task này), đối chiếu mục "Viết code đơn giản". Sửa tên chưa rõ, bỏ trùng lặp, gộp hàm bị tách vụn, bỏ phần thừa. Không đổi hành vi, không dọn code ngoài phạm vi task, giữ nguyên tên và chữ ký trong Interfaces. Có sửa → chạy lại verify của task, kể cả bước kiểm tra tay bị ảnh hưởng.
5. **Bước commit trong plan** (plan cũ hoặc do người viết thêm): không chạy. Tick và ghi thêm `(bỏ qua: execute-plan không tự commit)` để lần sau không dừng ở bước đó. Tick checkbox ngay khi bước xong, không để dồn.

### Viết code đơn giản (cả hai chế độ)
- Chọn cách đơn giản nhất đáp ứng đúng spec và chuẩn code của repo.
- Chỉ tách hàm khi nó là một ý trọn vẹn, có tên rõ; không tách chỉ để qua lint. Lint báo vượt ngưỡng → đơn giản hoá logic trước; vẫn vượt thì tách theo ý trọn vẹn. Không tắt rule.
- Không thêm option, lớp trừu tượng hay phần xử lý phòng hờ khi spec, test hoặc lỗi thực tế không cần. "Điểm cần soát kỹ" của plan và validate input từ bên ngoài vẫn phải xử lý, không tính là phòng hờ.

### Chế độ TDD
- Chỉ viết test cho code có logic theo mục "Phạm vi test" của `dev-kit:write-plan`: **hàm logic thuần** và **hook/handler có xử lý phức tạp**. Không viết test cho UI (component, màn hình, layout, render, snapshot, e2e giao diện) hay hook/handler chỉ gọi API rồi trả/gán kết quả. Plan có bước viết test UI → không làm, tick kèm `(bỏ qua: không test UI)`, ghi vào mục Quyết định và kiểm tra tay thay thế.
- **Không có code thuộc phạm vi test khi chưa có test fail trước.** Viết test → chạy → thấy fail **đúng lý do** (không phải lỗi cú pháp, import sai) → code tối thiểu → chạy thấy pass → dọn code, vẫn pass.
- Test pass ngay khi chưa có code → test chưa bắt được hành vi: sửa test, không đi tiếp.
- Lỡ viết code trước test → bỏ đoạn code đó, viết test, xem fail, rồi viết lại.
- Test kiểm tra hành vi thật; chỉ mock khi không tránh được (mạng, thời gian, dịch vụ ngoài).
- Task ghi `(không test tự động: ...)` → làm như chế độ skip-test cho task đó.

### Chế độ skip-test
- Không viết file test mới (trừ khi user yêu cầu).
- Bước verify: chạy **toàn bộ** lệnh trong `.claude/verify.json` (`{files}` = file task đã đổi và khớp `ext`, chạy trong `cwd` nếu có; hoặc lint + typecheck + test đang có theo CLAUDE.md). Lỗi có sẵn ở file ngoài task → không sửa, chỉ báo user. Test cũ fail vì thay đổi của task → sửa code, không sửa/tắt test để cho pass (trừ khi spec đổi hành vi đó, khi ấy ghi vào mục Quyết định).
- Bước kiểm tra tay: làm được bằng công cụ trong phiên (gọi API local, chạy CLI, chạy script) → tự làm và ghi kết quả; cần người (UI, thiết bị thật) → gom vào danh sách Kiểm tra tay để đưa user ở cuối.

## 3. Hợp đồng hoàn thành task
Trước khi coi task là xong, mọi điều sau phải đúng, có bằng chứng trong phiên này (không suy ra từ việc diff trông đúng):
- Mọi lệnh trong task đã chạy và đã đọc output; mọi `Expected:` đã so với output thật.
- Đã đọc lại diff của task và dọn code (mục 2, bước 4).
- Lần chạy verify cuối của task, sau khi dọn code, pass (TDD: test của task + test liên quan; skip-test: toàn bộ verify).
- Mọi lệch khỏi plan đã có dòng trong mục Quyết định.
- Mọi checkbox của task đã tick. Không có commit nào được tạo.

**Không nói "xong", "pass", "chạy được" khi chưa chạy lệnh chứng minh trong lượt đó.** Tránh "chắc là", "có vẻ", "nên sẽ pass". Thiếu một điều → task chưa xong: làm nốt.

## 4. Mục Quyết định
Thêm (hoặc nối vào) cuối file plan:

```markdown
## Quyết định khi triển khai
- Task <N>: <điều phát hiện> — <đã quyết gì và vì sao> — <cái giá nếu sai>
```

Task sau đụng cùng interface → đọc lại mục này, không dựa vào trí nhớ.

## 5. Review cuối
Xong task cuối:
1. Chạy toàn bộ verify của repo một lần nữa, đọc output.
2. Tự review toàn bộ thay đổi (`git diff $(git merge-base <main> HEAD)` cộng file untracked mới tạo) theo `dev-kit:code-review` (checklist trong `references/checklist.md` của skill đó), kèm "Điểm cần soát kỹ" của plan: kiểm tra từng dòng có thật sự được xử lý.
3. Lỗi `quan trọng` → sửa trong **một** lượt: mỗi lỗi có test tái hiện fail trước rồi pass (TDD, lỗi nằm trong hàm logic thuần hoặc hook/handler có xử lý phức tạp) hoặc bước kiểm tra lại cụ thể (skip-test), rồi chạy lại toàn bộ verify. Lỗi `nhỏ` → không sửa, liệt kê cho user. Chỉ review phần thay đổi, không tìm, báo hay sửa bug cũ.
4. Ghi rõ với user đây là **tự review của chính người viết code**, yếu hơn một lượt review độc lập; đề xuất chạy `dev-kit:code-review` trong phiên mới nếu thay đổi lớn hoặc rủi ro.

## 6. Báo cáo
- Task đã xong, file đã tạo/sửa (chưa commit), kết quả verify cuối (lệnh + kết quả).
- **Quyết định đã đưa ra**: chép đủ mục Quyết định, theo thứ tự, mỗi dòng kèm cái giá nếu sai.
- **Kiểm tra tay cần user làm** (skip-test hoặc task không test tự động được).
- **Lỗi nhỏ để lại** (nếu có).
- Bước tiếp: có spec-check → `dev-kit:recheck-spec`; không có → `dev-kit:code-review`; user review xong thì tự commit hoặc dùng `dev-kit:commit` / `dev-kit:create-pr`.

## Ngụy biện thường gặp
| Ý nghĩ | Thực tế |
|---|---|
| "Nhớ Task N nói gì rồi" | Nhớ bản tóm tắt. Đọc lại đoạn của task. |
| "Code trong plan đúng rồi, khỏi xem test fail" | Test chưa thấy fail thì chưa chứng minh gì. Chạy đi. |
| "Chạy hết test ở cuối cho nhanh" | Chạy theo từng bước mới biết bước nào làm hỏng. |
| "Plan sai chỗ này, cứ làm đúng là được" | Làm đúng, và ghi vào mục Quyết định. |
| "Vài task nữa mới tick checkbox" | Compact không chờ lúc thuận tiện. Checkbox là dấu vết duy nhất. Tick ngay khi bước xong. |
| "Commit cuối task cho an toàn" | User chưa review. Để thay đổi trong working tree; chỉ commit khi user yêu cầu. |
| "Hỏi user xem có làm tiếp không" | Chỉ 4 trường hợp ở đầu mới dừng. |
| "Thay đổi nhỏ, chắc pass" | "Chắc" không phải bằng chứng. Chạy lệnh. |
| "Sửa luôn mấy lỗi nhỏ cho gọn" | Mỗi lỗi nhỏ là thêm việc user không yêu cầu. Liệt kê, user quyết. |
