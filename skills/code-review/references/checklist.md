# Checklist review

Chỉ soát phần thay đổi trong diff và ảnh hưởng của nó, không dùng checklist này để tìm bug trong code cũ. Đi qua theo nhóm thay đổi. Không phải mục nào cũng áp dụng; bỏ qua mục không liên quan, không ghi "N/A".

## Logic và edge case
- Điều kiện biên: rỗng, null/undefined, 0, số âm, rất lớn, chuỗi có khoảng trắng/Unicode, mảng một phần tử.
- Off-by-one, so sánh `<` / `<=`, làm tròn tiền tệ, múi giờ, định dạng ngày.
- Nhánh `else` / `default` bị quên; `switch` thiếu case mới thêm vào enum.
- Async: thiếu `await`, promise không bắt lỗi, race condition khi hai request song song, retry gây trùng.
- Trạng thái: cập nhật một nửa rồi lỗi (cần transaction hoặc rollback), cache không bị xoá khi dữ liệu đổi.
- Hành vi cũ bị đổi mà không có lý do trong plan/PR.

## Bảo mật
- Injection: SQL/NoSQL ghép chuỗi, shell command từ input, path traversal (`../`), template/HTML không escape (XSS).
- Authn/authz: endpoint mới có kiểm tra quyền chưa; kiểm tra quyền theo field client gửi lên (`role`, `userId`, header tự đặt); truy cập tài nguyên của user khác (IDOR).
- Secret: key/token/mật khẩu trong code, log, error message, response trả về client.
- Dữ liệu cá nhân (PII) bị log hoặc trả thừa.
- SSRF: URL do user cung cấp được server gọi tới.
- Upload: không giới hạn kích thước/loại file.
- Dependency mới: có cần thiết không, có bị bỏ bảo trì không.

## Breaking change
- Đổi chữ ký hàm/API công khai, đổi tên field response, đổi mã lỗi, đổi format event/message.
- Client khác (app mobile bản cũ, service khác, job) còn gọi kiểu cũ không.
- Config/env mới bắt buộc mà chưa có mặc định hoặc chưa ghi tài liệu.

## Dữ liệu và migration
- Migration có đảo ngược được không, chạy trên bảng lớn có khoá lâu không.
- Cột mới NOT NULL không có default trên bảng đã có dữ liệu.
- Dữ liệu cũ không khớp format mới.
- Index cho query mới.

## Hiệu năng
- N+1 query (query trong vòng lặp), gọi API/IO trong vòng lặp.
- Tải toàn bộ bảng/danh sách thay vì phân trang.
- Thuật toán O(n²) trên dữ liệu có thể lớn.
- Render lại không cần thiết (FE), thiếu memo ở chỗ nặng.

## Xử lý lỗi
- `try/catch` nuốt lỗi im lặng, `catch` trả giá trị mặc định che lỗi thật.
- Thông báo lỗi cho user có đúng text spec yêu cầu không.
- Lỗi từ dịch vụ ngoài: timeout, retry, fallback.

## Test
- Hàm logic thuần mới/đổi (tính toán, validate, parse, rule nghiệp vụ) và hook/handler có xử lý phức tạp (rẽ nhánh nghiệp vụ, biến đổi/gộp dữ liệu, xử lý lỗi/retry/huỷ, state nhiều bước) có test không. Không báo thiếu test cho UI (component/màn hình) hay hook/handler chỉ gọi API rồi trả/gán kết quả; test UI mới thêm (render, snapshot, e2e giao diện) → báo `nhỏ`: ngoài quy ước test.
- Test kiểm tra hành vi thật hay chỉ kiểm tra mock được gọi.
- Test có thể pass kể cả khi code sai không (assertion quá lỏng).
- Test phụ thuộc thời gian/thứ tự/mạng (flaky).

## Rule của repo và độ phức tạp
- Vi phạm quy tắc trong CLAUDE.md / code-standards (cấu trúc thư mục, đặt tên, chiều phụ thuộc giữa module).
- Ngưỡng: hàm ≤ 50 dòng · cyclomatic ≤ 10 · lồng ≤ 3 · tham số ≤ 4 · file ≤ 300 dòng (hoặc ngưỡng chặt hơn của repo). Chỉ báo khi diff làm vượt ngưỡng, hoặc làm phần đã vượt ngưỡng tăng thêm.
- Diff thêm comment tắt lint (`eslint-disable`, `# noqa`, `@ts-ignore`) không có lý do.

## Dễ đọc
Chỉ báo khi chỉ ra được chỗ gây khó hiểu và cách viết đơn giản hơn mà giữ nguyên hành vi; không báo vì sở thích. Nhãn `nhỏ`, trừ khi vi phạm rule bắt buộc của repo.
- Logic phức tạp hơn mức cần thiết.
- Hàm bị tách vụn: không phải một ý trọn vẹn, người đọc phải nhảy qua lại mới hiểu được luồng.
- Tên không nói rõ ý định hoặc không khớp với việc code làm.

## Code thừa
- Thay đổi không thuộc mục đích của PR (scope creep).
- Diff thêm code chết, log debug, code bị comment, TODO không có ticket; hoặc làm code đang dùng thành code chết.
- Code mới trùng lặp với hàm/component đã có sẵn trong repo (Grep trước khi báo).
- Abstraction mới chỉ dùng một chỗ (không tính hàm tách ra vì là một ý trọn vẹn, có tên rõ).
- Option hoặc phần xử lý phòng hờ mà spec, test hoặc lỗi thực tế không cần (không tính validate input từ bên ngoài).
