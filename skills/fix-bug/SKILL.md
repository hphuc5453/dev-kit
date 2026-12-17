---
name: fix-bug
description: Quy trình sửa bug cho mọi stack — tái hiện, tìm nguyên nhân gốc (không vá triệu chứng), trình bày cách sửa ngắn gọn và chờ user duyệt, sửa tối thiểu và chỉ trong các file đã duyệt, verify, báo lại (không tự sửa) vấn đề ngoài phạm vi; mặc định không tạo file test, thêm --add-test để viết test hồi quy fail trước. Dùng khi user báo lỗi, dán error/stack trace/log, nói "fix bug", "sửa lỗi", "sao chỗ này sai", "chạy không đúng", "lỗi trên prod/staging". Bước 2 (tìm nguyên nhân gốc) cũng là kỹ thuật debug mà các skill khác dùng khi gặp lỗi khó.
argument-hint: "<mô tả bug / error / stack trace / bước tái hiện> [--add-test]"
---

# dev-kit:fix-bug

Nguyên tắc:
- **Nguyên nhân gốc trước, sửa sau.** Không đoán rồi sửa thử nhiều lần.
- **Duyệt trước khi sửa**: trình bày cách fix dạng text ngắn, chờ user đồng ý (trừ khi user đã nói "sửa luôn").
- **Sửa tối thiểu**: chỉ thay đổi cần cho bug này. Refactor, dọn dẹp, bug khác phát hiện được → chỉ báo user, không làm kèm.
- **Khoá phạm vi file**: chỉ sửa, tạo, xoá file trong danh sách `File sẽ sửa` (mục 3). Cần thêm file → **dừng**, nói file nào, vì sao bug này cần, và chờ user duyệt. "Sửa luôn" chỉ bỏ bước chờ duyệt ban đầu: vẫn phải đưa danh sách trước khi sửa, chỉ gồm file bắt buộc cho bug được báo; thêm file sau đó vẫn phải hỏi.
- **Không đụng thay đổi có sẵn của user**: chạy `git status --short` trước khi sửa bất cứ gì (kể cả log tạm) để biết file nào đang sửa dở. Không hoàn nguyên, format hay dọn các thay đổi đó. Bỏ thay đổi thử thì chỉ gỡ đúng dòng mình thêm; không dùng `git checkout`, `git restore`, `git stash` hay `git reset` trên working tree của user.
- **Không tự commit**: để thay đổi trong working tree cho user review; chỉ commit khi user yêu cầu rõ.
- **Không tạo file test trừ khi có `--add-test`**: mặc định tái hiện và kiểm chứng bằng test đang có, script tạm trong scratchpad, gọi API local hoặc log — không thêm file test mới vào repo. Chỉ khi user truyền `--add-test` (hoặc nói rõ muốn thêm test) mới viết test hồi quy (mục 4).
- Tuân theo CLAUDE.md / code-standards của repo; code sửa vẫn phải qua ngưỡng độ phức tạp.

## 1. Hiểu & tái hiện
- Gom thông tin: hành vi mong đợi vs thực tế, input, môi trường (local/staging/prod), từ khi nào (`git log` gần đây trên vùng liên quan).
- Đọc `docs/tech-debt.md` (mục bug đã biết) — bug có thể đã được ghi nhận.
- Tái hiện bằng cách rẻ nhất: test đang có, script nhỏ trong scratchpad, gọi API local, hoặc đọc log. Ghi lại cách tái hiện để dùng lại ở mục 6. Thiếu thông tin để tái hiện → hỏi user đúng 1 lần, liệt kê cụ thể cần gì.
- Không tái hiện được → nói rõ, đưa giả thuyết có xếp hạng + cách kiểm chứng; không sửa mù.

## 2. Tìm nguyên nhân gốc
**Chưa tìm ra nguyên nhân gốc thì chưa đề xuất cách sửa.**

- **Đọc kỹ lỗi**: đọc hết stack trace, warning, mã lỗi, số dòng; thông báo lỗi thường đã chỉ thẳng nguyên nhân.
- **Xem thay đổi gần đây**: `git log` / `git diff` trên vùng liên quan, dependency hoặc config mới, khác biệt môi trường. Là regression và có mốc chạy đúng → `git bisect` trong một worktree tạm (`git worktree add --detach <thư mục trong scratchpad>`), xong thì gỡ worktree đó.
- **Lần ngược theo call stack**: lỗi hiện ra ở đâu → hàm nào gọi với giá trị sai → giá trị đó từ đâu tới → tiếp tục lên tới **nơi giá trị sai xuất hiện lần đầu**. Sửa ở đó, không sửa ở chỗ lỗi hiện ra.
- **Hệ thống nhiều tầng** (client → API → service → DB, CI → build → deploy): thêm log/instrument tạm tại **ranh giới mỗi tầng** (dữ liệu vào, dữ liệu ra, env/config có truyền xuống không), chạy một lần để biết **tầng nào** hỏng, rồi mới đào sâu tầng đó.
- **So với chỗ chạy đúng**: tìm code tương tự trong repo đang chạy đúng, liệt kê mọi khác biệt, kể cả khác biệt "chắc không ảnh hưởng".
- **Mỗi lần một giả thuyết**: viết ra "nguyên nhân là X vì Y", kiểm bằng thay đổi nhỏ nhất, mỗi lần đổi một biến. Sai → bỏ thay đổi thử đó, lập giả thuyết mới; không chồng thêm sửa đổi lên.
- **Kiểm chứng bằng bằng chứng** (log, test, query, output), không chỉ bằng đọc code. Không hiểu một điểm → nói thẳng "chưa hiểu X", không giả vờ.
- **3 lần thử thất bại → dừng**: mỗi lần sửa lại lộ ra vấn đề mới ở chỗ khác, hoặc cần sửa rất rộng → nhiều khả năng là vấn đề kiến trúc. Báo user những gì đã thử và thấy, bàn hướng trước khi thử lần 4.
- Tự hỏi: **cùng nguyên nhân này còn gây lỗi ở đâu khác?** (Grep pattern tương tự). Chỉ tìm và liệt kê vào `Ngoài phạm vi`, **không sửa** trừ khi user duyệt thêm.
- Phân biệt: lỗi logic · dữ liệu hỏng có sẵn · cấu hình/env · race condition · tích hợp bên thứ 3 · hiểu sai yêu cầu.
- Log/instrument và thay đổi thử ở bước này chỉ là tạm, được phép ở file ngoài `File sẽ sửa`, nhưng phải gỡ hết **trước khi** sang mục 3.

## 3. Đề xuất (dừng chờ duyệt)
Trình bày ngắn:
```
Nguyên nhân: <1–2 câu, kèm file:line>
Cách sửa:    <thay đổi gì, ở đâu>
File sẽ sửa: <từng file — vì sao bug này cần sửa file đó; có --add-test thì gồm cả file test>
Ảnh hưởng:   <chỗ khác dùng code này; dữ liệu cũ có cần migrate/cleanup không>
Kiểm chứng: <cách tái hiện sẽ chạy lại sau khi sửa; có --add-test thì ghi test hồi quy sẽ viết>
Ngoài phạm vi (không sửa): <chỗ khác cùng nguyên nhân, bug khác, nợ kỹ thuật — nếu có>
```
User duyệt cách sửa = duyệt đúng danh sách `File sẽ sửa`, không gồm mục `Ngoài phạm vi`.
Nếu có nhiều cách → nêu cách khuyến nghị + 1 phương án thay thế, kèm đánh đổi trong 1 dòng.

## 4. Test hồi quy (chỉ khi có `--add-test`)
Không có `--add-test` → bỏ qua mục này, sang mục 5.
- Viết test tái hiện bug ở mức thấp nhất có thể (unit > integration > e2e), theo vị trí/tên file test của repo.
- Chạy → phải **fail** đúng lý do của bug. Không fail → test chưa bắt được bug, xem lại bước 2.
- Chỉ viết test khi chỗ sửa nằm trong **hàm logic thuần** hoặc **hook/handler có xử lý phức tạp** (rẽ nhánh nghiệp vụ, biến đổi/gộp dữ liệu, xử lý lỗi/retry/huỷ, state nhiều bước). Bug ở UI, hook/handler chỉ gọi API rồi trả/gán kết quả, hoặc hạ tầng → không viết test kể cả có `--add-test`; ghi bước kiểm tra tay vào báo cáo.

## 5. Sửa
- Sửa tại nguyên nhân gốc, không thêm `try/catch` nuốt lỗi hay `if` đặc biệt để che triệu chứng.
- Dữ liệu hỏng đã tồn tại → đề xuất script cleanup/migration riêng (chạy tay, idempotent), không trộn vào code runtime nếu không cần.
- Không log secret/PII khi thêm log debug; gỡ log debug tạm trước khi xong.
- Script tái hiện tạm để trong scratchpad, không đưa vào repo.

## 6. Verify
- Chạy lại cách tái hiện ở mục 1 → bug không còn (có `--add-test` thì test hồi quy giờ **pass**); chạy toàn bộ verify của repo (`.claude/verify.json`, `{files}` = file đã đổi / CLAUDE.md) — file đã đổi phải sạch và không gây lỗi mới ở nơi khác. Lỗi có sẵn ở file khác → không sửa, chỉ báo. Hook verify-gate cũng chặn nếu file đã đổi còn lỗi. "File đã đổi" = file mình sửa cho bug này, không gồm file user sửa dở từ trước mà mình không sửa thêm.
- Bản sửa gây lỗi mới ở file ngoài danh sách → xem lại bản sửa trước; thật sự phải sửa file đó → hỏi user như mục "Khoá phạm vi file".
- Không chạy lệnh tự sửa cả repo (`eslint . --fix`, `prettier --write .`, `npm run format`...). Cần format → chỉ chạy trên file trong danh sách, và không chạy trên file user đang sửa dở.
- **Soát phạm vi trước khi báo xong**: so `git status --short` và `git diff HEAD` với trạng thái trước khi sửa. File ngoài danh sách do mình làm thay đổi → gỡ đúng phần mình thêm. Không chắc thay đổi là của ai → để nguyên, báo user. Trong file thuộc danh sách, mỗi đoạn mình sửa phải cần cho bug này.

## 7. Báo cáo
Ngắn gọn cho user:
- Nguyên nhân gốc (file:line) · thay đổi (link file) · cách đã kiểm chứng bug hết (test đã thêm nếu có `--add-test`) · kết quả verify.
- Việc user cần làm thêm (chạy script cleanup, deploy, kiểm tra tay). Không có `--add-test` → nhắc 1 dòng: có thể gọi lại với `--add-test` nếu muốn khoá bug bằng test hồi quy.
- Ngoài phạm vi: chỗ khác cùng nguyên nhân, bug khác, nợ kỹ thuật phát hiện được. Hỏi user có muốn ghi vào `docs/tech-debt.md` không; **chỉ ghi khi user đồng ý**.
- Gợi ý bước tiếp: `dev-kit:code-review`, rồi `dev-kit:commit` (chỉ commit) hoặc `dev-kit:create-pr` (commit + push + PR).
