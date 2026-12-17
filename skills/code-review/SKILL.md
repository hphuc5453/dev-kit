---
name: code-review
description: Review thay đổi code trước khi tạo PR — mặc định diff của branch hiện tại so với main (kể cả chưa commit), hoặc một PR theo số/URL; chỉ báo lỗi do thay đổi gây ra, không tìm bug cũ; tìm bug logic, edge case, lỗ hổng bảo mật, breaking change, vi phạm CLAUDE.md/code-standards, ngưỡng độ phức tạp, test thiếu, code thừa; kiểm chứng từng lỗi trước khi báo, báo cáo dạng bảng, trỏ đúng dòng mới gây lỗi. Thêm --fix để sửa các lỗi đã kiểm chứng. Cũng dùng khi nhận góp ý review từ người khác. Dùng khi user nói "review", "code review", "xem lại code", "soát trước khi merge", "code này ổn chưa", "--fix".
argument-hint: "[số PR | URL PR | branch] [--fix]"
---

# dev-kit:code-review

Mục tiêu: tìm lỗi **thật** trong thay đổi, đủ chính xác để sửa ngay. Một lỗi đúng có bằng chứng giá trị hơn mười lỗi đoán.

**Phạm vi: chỉ thay đổi trong diff** (dòng thêm, sửa, xoá). Chỉ báo lỗi do diff **gây ra hoặc làm tệ hơn**. Bug đã có từ trước và không bị diff làm tệ hơn → bỏ qua hoàn toàn: không tìm, không kiểm chứng, không báo, không sửa, không ghi tech-debt.

## 1. Xác định target
- `$ARGUMENTS` có số PR / URL → `gh pr view <pr> --json url,title,body,baseRefName,headRefName,headRefOid,files` + `gh pr diff <pr>`. Chỉ đọc code trong working tree khi `git rev-parse HEAD` trùng `headRefOid` và file đó không có thay đổi chưa commit; không thì đọc file ở đúng commit `headRefOid` (`git show <headRefOid>:<path>`, hoặc `gh api` nếu máy chưa có commit). Có `--fix` mà PR không phải branch đang checkout → hỏi trước khi checkout.
- Có tên branch → diff `<main>...<branch>`.
- Mặc định → branch hiện tại, gồm cả thay đổi chưa commit: `git diff $(git merge-base <main> HEAD)`, cộng các file untracked liên quan (mọi dòng đều là dòng mới). Main = `git symbolic-ref refs/remotes/origin/HEAD`, không có thì `main`/`master`.
- Diff rỗng → báo không có gì để review, dừng.
- **Đánh số dòng của diff** bằng Bash (`<skill>` là "Base directory" hiển thị khi skill được nạp) và dùng kết quả này để review:
  - PR: `gh pr diff <pr> | node "<skill>/scripts/annotate-diff.cjs" --pr-url <url>` (`<url>` lấy từ `gh pr view`).
  - Local: thêm `--no-ext-diff --no-color --src-prefix=a/ --dst-prefix=b/` vào lệnh `git diff` ở trên rồi pipe vào script (không có `--pr-url`).
  - Kết quả: `+ 87 |` là dòng mới thêm, `- 83 |` là dòng đã xoá (số ở bản cũ), không có dấu là **code cũ**. Không tự tính số dòng từ header `@@`.
  - Script lỗi → tự xác định dòng từ diff và nói rõ trong báo cáo là số dòng chưa được script kiểm tra.
- Diff lớn (> ~1500 dòng) → review theo từng nhóm file, nói rõ đã chia lượt.

## 2. Đọc ngữ cảnh
- CLAUDE.md, `docs/code-standards.md`, `.claude/verify.json`.
- Mục đích thay đổi: mô tả PR, commit message, plan (`.dev-kit/plans/`), spec-check (`*-spec-check.md`) nếu có.
- Bắt đầu từ diff. Code ngoài diff chỉ đọc **để hiểu và kiểm chứng thay đổi**, không soát lỗi trong đó:
  - đọc hàm/khối bao quanh chỗ đổi, không đọc cả file nếu không cần;
  - chỉ mở code khác khi cần trả lời một câu hỏi cụ thể về thay đổi. Ví dụ: hàm đổi chữ ký hoặc hành vi thì nơi gọi có hỏng không (Grep tên hàm); code mới gọi hàm cũ có đúng cách không; phần bị xoá còn nơi nào dùng không.

## 3. Soát
Đi qua `references/checklist.md` cho từng nhóm thay đổi, chỉ áp dụng cho phần thay đổi. Tập trung theo thứ tự:
1. Đúng logic và edge case (thứ người dùng sẽ gặp).
2. Bảo mật và dữ liệu.
3. Breaking change với code/client khác.
4. Rule của repo và ngưỡng độ phức tạp.
5. Test.
6. Dễ đọc, code thừa, trùng lặp, dọn dẹp.

Spec là tầm nhìn, không liệt kê mọi input. Hành vi spec không nói tới → chấm theo điều một người dùng hợp lý mong đợi.

## 4. Kiểm chứng từng lỗi
Trước khi báo, mỗi lỗi phải qua:
- **Do diff gây ra?** Làm bước này trước. So với code trước thay đổi (dòng `-` và dòng ngữ cảnh trong diff): với cùng kịch bản, code cũ đã sai như vậy và diff không làm tệ hơn → bỏ ngay. Code chỉ bị di chuyển, đổi tên hoặc format lại mà hành vi giữ nguyên không phải lỗi mới. Vẫn tính là lỗi của diff:
  - thay đổi làm hỏng nơi gọi, dù nơi đó không nằm trong diff;
  - code mới làm bug cũ xảy ra ở luồng mới, thường xuyên hơn hoặc nặng hơn;
  - diff xoá mất đoạn kiểm tra hoặc xử lý đang cần.
- **Tìm dòng gây lỗi**, tách riêng với nơi lỗi hiện ra:
  - **Dòng gây lỗi** phải là dòng `+` hoặc `-` trong kết quả của script. Không bao giờ là dòng code cũ, kể cả khi dòng đó nằm trong hunk.
  - **Nơi lỗi hiện ra** là dòng cho kết quả sai, có thể là code cũ hoặc ở file khác. Nếu nơi này là code cũ, lần ngược giá trị hoặc điều kiện dẫn tới đó cho tới dòng `+`/`-` làm nó thay đổi. Ví dụ: màu sai ở nhánh mặc định cũ vì một dòng mới ở file khác trả về type mà nhánh cũ không xử lý → dòng mới đó là dòng gây lỗi.
  - **Thử ngược:** nếu chỉ hoàn nguyên thay đổi ở dòng này (cùng các dòng buộc phải đi kèm), lỗi có hết không? Không hết → chưa đúng dòng, tìm tiếp. Dòng import, khai báo type hoặc truyền thêm field thường không phải dòng gây lỗi, trừ khi chính nó làm đổi hành vi.
  - Lỗi do **thiếu** code (thiếu nhánh, quên sửa nơi gọi) → trỏ vào dòng `+`/`-` khiến phần thiếu đó trở nên cần thiết.
  - Nơi cần sửa có thể khác dòng gây lỗi; ghi nơi cần sửa trong **Cách sửa**.
  - Không tìm được dòng `+`/`-` nào gây lỗi → không phải lỗi của diff, bỏ.
- Đọc lại đúng đoạn code (số dòng hiện tại, không theo trí nhớ).
- Viết được **kịch bản cụ thể**: input / trạng thái nào → kết quả sai gì / crash ở đâu. Riêng mục "Dễ đọc" và "Code thừa" không gây sai hành vi thì thay kịch bản bằng: đoạn nào khó hiểu hoặc thừa, vì sao, và cách viết đơn giản hơn mà giữ nguyên hành vi. "Thử ngược" khi đó là: bỏ thay đổi này thì chỗ khó hiểu hoặc phần thừa có hết không.
- Kiểm tra code ở chỗ khác chưa xử lý giùm (middleware, validate tầng trên, constraint DB, type đã chặn).
- Rẻ thì chạy thử (test sẵn có, script nhỏ trong scratchpad, gọi hàm).

Kịch bản không đứng được → bỏ. Có lý do nhưng chưa chứng minh được → giữ với nhãn `nghi ngờ`.

## 5. Phân loại và báo cáo
Nhãn (chỉ cho lỗi đã qua bước "Do diff gây ra?" ở mục 4):
- **quan trọng**: bug làm sai hành vi, lỗ hổng bảo mật, mất/hỏng dữ liệu, breaking change không chủ ý, vi phạm rule bắt buộc của repo.
- **nhỏ**: không gây sai hành vi (đặt tên, trùng lặp nhỏ, dọn dẹp, log).

Viết báo cáo trong chat **đúng theo mẫu** `references/report-template.md` (đọc file này trước khi viết): kết luận → bảng tóm tắt → chi tiết từng lỗi quan trọng → bảng lỗi nhỏ → đã kiểm tra. Không thay mẫu bằng danh sách đoạn văn dài.

Trước khi gửi, đối chiếu từng **dòng gây lỗi** với kết quả của script: đúng file, đúng số dòng, đúng dấu `+`/`-`, nội dung code khớp, link không có dấu cách và không còn chữ `LINE`. Sai thì sửa; không có dòng hợp lệ thì bỏ lỗi đó.

- Không khen chung chung, không "nhìn chung ổn" khi chưa soát hết. Không có lỗi nào → nói rõ đã soát những gì.
- Không báo lỗi trên code chưa đọc.

## 6. `--fix`
- Sửa các lỗi **quan trọng** và **nhỏ** đã kiểm chứng (bỏ qua mục `nghi ngờ`, liệt kê lại để user quyết).
- Lỗi đổi hành vi → có test tái hiện fail trước rồi pass, nếu lỗi nằm trong hàm logic thuần hoặc hook/handler có xử lý phức tạp và repo có test cho vùng đó; lỗi ở UI hoặc không có test → nêu bước kiểm tra tay.
- Mỗi sửa đổi tối thiểu, đúng phạm vi lỗi; không refactor kèm, không sửa bug cũ ở gần đó. Lỗi nằm ở nơi gọi bị diff làm hỏng → được sửa nơi gọi đó.
- Chạy toàn bộ lệnh verify (`{files}` trong verify.json = file thuộc diff), đọc output. Lỗi do diff hoặc do lần sửa này gây ra → sửa tiếp tới khi hết hoặc báo rõ lỗi còn lại. Lỗi cũ, kể cả trong file thuộc diff → không sửa, không liệt kê từng lỗi. Lệnh còn fail chỉ vì lỗi cũ → ghi một dòng `<lệnh> còn fail do lỗi cũ`, không báo là pass.
- Báo lại bằng bảng `# | Lỗi | Kết quả | Ghi chú`, giữ số thứ tự trong báo cáo. Kết quả: `đã sửa` (ghi chú: file:line) · `bỏ qua` (lý do) · `không cần sửa` (vì sao kiểm chứng lại thấy không phải lỗi).
- Không commit; gợi ý `dev-kit:commit` hoặc `dev-kit:create-pr`.

## 7. Khi nhận góp ý review (từ user, đồng nghiệp, bot)
1. Đọc hết góp ý. Mục nào chưa rõ → hỏi lại **trước khi sửa bất kỳ mục nào** (các mục có thể liên quan nhau).
2. Mỗi mục: kiểm tra trên code thật — đúng với codebase này không, có làm hỏng chỗ khác không, có lý do cho cách viết hiện tại không, có đúng trên mọi nền tảng/version repo hỗ trợ không.
3. Góp ý sai → phản biện bằng bằng chứng kỹ thuật (file:line, test, tài liệu). Góp ý đề nghị "làm cho chuẩn" một tính năng → Grep xem có ai dùng không; không ai dùng → đề xuất bỏ (YAGNI).
4. Góp ý mâu thuẫn quyết định user đã đưa ra → dừng, hỏi user.
5. Sửa theo thứ tự: chặn (bug, bảo mật) → đơn giản → phức tạp; mỗi mục kiểm tra riêng; chạy verify ở cuối.
6. Không trả lời kiểu "Bạn nói đúng quá!", "Góp ý tuyệt vời!". Nêu lại yêu cầu kỹ thuật, hoặc cứ làm.

## Bước tiếp
Sạch hoặc đã sửa xong → `dev-kit:create-pr` (hoặc `dev-kit:commit` nếu chỉ muốn commit).
