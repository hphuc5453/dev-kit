# Mẫu báo cáo review

Người đọc phải nắm được trong 10 giây: **có tạo/merge PR được không, có mấy lỗi, lỗi do dòng nào**. Chi tiết để phía dưới.

## Quy tắc trình bày
- Thứ tự cố định: kết luận → bảng tóm tắt → chi tiết lỗi quan trọng → bảng lỗi nhỏ → đã kiểm tra. Mục không có nội dung thì bỏ cả heading.
- **Bảng chỉ chứa câu ngắn** (mỗi ô ≤ 15 từ). Giải thích và code để ở phần chi tiết, không đặt trong bảng.
- Tên lỗi mô tả **điều người dùng hoặc dev thấy sai** ("Đơn bị huỷ hiện màu xanh"), không phải chi tiết code ("`badgeColor` thiếu nhánh").
- Mỗi mục trong phần chi tiết dài 1–2 câu. Không viết đoạn văn dài, không lặp lại cùng một ý ở nhiều mục.
- Chữ hiển thị của link là `tên-file:dòng`; trùng tên file thì thêm thư mục cha. Không in đường dẫn dài.
- `🔴` = quan trọng, `🟡` = nhỏ. Lỗi chưa chứng minh được → thêm `(nghi ngờ)` sau tên lỗi và mục **Còn thiếu** ở phần chi tiết. Lỗi nhỏ thì ghi ngay trong bảng.
- Đánh số liên tục trong cả báo cáo để user gọi theo số ("sửa 1, 3").

## Link
| Target | Dòng mới thêm hoặc code cũ có trong diff | Dòng đã xoá | Dòng ngoài diff |
|---|---|---|---|
| PR | chép `link (+ / code cũ)` của file, thay `LINE` bằng số dòng | chép `link (-)` của file, thay `LINE` bằng số dòng cũ | chỉ ghi `file:dòng`, không gắn link |
| Local | `path/file.ts#L<dòng>` | link tới dòng còn lại gần nhất; file đã bị xoá thì không gắn link | `path/file.ts#L<dòng>` |

Link PR đúng có dạng `.../files#diff-<mã>R87`: số dòng **viết liền**, không có dấu cách, nếu không link sẽ hỏng.

Số của dòng đã xoá là số ở bản cũ, luôn ghi kèm `(đã xoá)`.

## Ví dụ
Link trong ví dụ được rút gọn thành `<link>`.

````markdown
## Review PR #42: ⛔ Cần sửa 1 lỗi trước khi merge

| # | Mức | Lỗi | Dòng gây lỗi |
|---|---|---|---|
| 1 | 🔴 | Đơn bị huỷ hiện màu xanh như đơn thành công | [order-status.ts:24](<link>) |
| 2 | 🟡 | Biến `label` không được dùng | [order-row.tsx:18](<link>) |

### 🔴 1. Đơn bị huỷ hiện màu xanh như đơn thành công

**Dòng gây lỗi:** [order-status.ts:24](<link>) (mới thêm)
```diff
+ if (order.cancelledAt) return 'cancelled';
```
**Lỗi hiện ra ở:** `order-badge.tsx:61` (code cũ). `badgeColor` không có nhánh `cancelled` nên dùng màu xanh mặc định.

| Trước thay đổi | Sau thay đổi |
|---|---|
| Đơn bị huỷ là `failed`, màu đỏ | Đơn bị huỷ là `cancelled`, màu xanh |

**Tái hiện:** mở chi tiết một đơn có `cancelledAt`.

**Cách sửa:** thêm nhánh `cancelled` dùng màu xám vào `badgeColor`.

---

### 🟡 Lỗi nhỏ

| # | Dòng gây lỗi | Cách sửa |
|---|---|---|
| 2 | [order-row.tsx:18](<link>) | Xoá biến |

### Đã kiểm tra
- **Đã chạy:** typecheck và 12/12 test liên quan đều pass.
- **Chưa kiểm tra:** giao diện trên thiết bị thật.
````

## Ghi chú cho từng phần
- **Kết luận** (ở heading đầu tiên): `✅ Sẵn sàng tạo PR` (PR đã có: `✅ Sẵn sàng merge`) · `⛔ Cần sửa <n> lỗi trước khi tạo PR/merge` · `🔄 Cần bàn lại thiết kế`.
- **Dòng gây lỗi:** kèm 1–5 dòng `+`/`-` chép nguyên văn từ diff. Nhiều dòng cùng gây lỗi → trỏ vào dòng trực tiếp làm đổi hành vi.
- **Lỗi hiện ra ở:** chỉ ghi khi khác dòng gây lỗi. Ghi `(code cũ)` nếu dòng đó không phải dòng `+`, và giải thích dòng gây lỗi dẫn tới đó thế nào.
- **Trước / Sau thay đổi:** cho thấy lỗi do diff. Code hoàn toàn mới, không có hành vi cũ để so → bỏ bảng này.
- **Lỗi nhỏ:** không viết phần chi tiết riêng. Nếu lỗi hiện ra ở dòng khác, thêm `; hiện ra ở file:dòng` vào ô dòng gây lỗi.
- **Đã kiểm tra:** tối đa 5 gạch đầu dòng, gồm lệnh đã chạy kèm kết quả và những gì **chưa** kiểm tra được. Không kể lại quá trình review.
- **Không có lỗi:** chỉ ghi heading kết luận và phần "Đã kiểm tra".
