# Audit toàn hệ thống, 23/12/2026

Nhánh `ux/consistency-pass`. Soi web bản build thật ở 390, 1024 và 1440px: trang công khai với dữ liệu production (chỉ đọc), màn đăng nhập với Supabase local.

## Lỗi tính năng đã sửa

| Lỗi | Ảnh hưởng | Sửa ở |
|---|---|---|
| Artist không lưu được ngân hàng và QR nhận tiền trên web: `pro_id` nhận slug thay cho uuid | Lưu luôn thất bại, "Hiện mã QR" luôn trống. App không bị | `components/payout.tsx`, `tests/payout.test.tsx` |
| Địa chỉ lịch hẹn trên web thiếu phường và thành phố | Artist không biết khu vực; link chỉ đường, nội dung chia sẻ và lịch xuất ra có thể dẫn sai nơi | `lib/api/snapshot.ts` |
| Hạn nhận lịch luôn ghi "2 giờ", trong khi lịch đặt ban đêm có hạn tới sáng hôm sau | Khách và Artist đọc sai hạn (web và app) | trang đặt, chi tiết lịch, Studio |
| Bấm danh mục ở trang chủ ra trang tìm kiếm trống khi chưa có Artist nhận | Khách cụt đường | `app/search/search-view.tsx`: hiện dịch vụ để gửi nhu cầu |
| Form tuyển mẫu cho điền hết rồi mới bị từ chối | Mất công Artist | `app/studio/tuyen-mau/page.tsx` |

## Câu chữ sai sự thật đã sửa

- Cài đặt và ô đồng ý xác minh ghi ảnh CCCD "không được lưu". Thực tế ảnh được giữ kín khi cần nhân viên xem và xoá khi duyệt xong. Đã sửa theo Chính sách.
- Trang Artist nói tới xếp hạng theo xác minh khi xác minh đang đóng.
- Dịch vụ người mẫu đang đóng vẫn được mời ở trang chủ, tìm kiếm, SEO, trang đối tác và app. Đã ẩn theo `MODEL_SERVICES_OPEN` (`lib/launch.ts`).

## Giao diện đã đồng bộ

- Trạng thái đang chọn: màu hồng ở mọi chip, tab, ngày, giờ (quyết định 3/11/2026).
- Cách gọi "Artist" ở màn khách; tìm trợ giúp vẫn hiểu "người làm", "chuyên viên", "KTV".
- Tên thương hiệu "360đẹp".
- Trang chủ không bị cắt nút "Tất cả" quanh 1024px; dịch vụ chưa có ảnh dùng ảnh minh hoạ có nhãn.
- Ô ngày giờ "Chặn giờ" không bị cắt số trên điện thoại; nút số lượng 44px; nhãn danh mục đạt tương phản 4,5:1.
- Trang Spa trống có nút đặt Artist đến tận nơi.

## Luồng đã chạy thật trên Supabase local

- Đăng nhập khách, Artist, admin.
- Khách chọn Artist, đặt lịch, Artist nhận: số điện thoại chỉ hiện sau khi nhận, phí 20% đúng.
- Khách gửi nhu cầu, Artist nhận việc, hai bên có lịch đã xác nhận.
- Artist lưu ngân hàng, tải lại vẫn còn.

## Chưa kiểm

- App iOS/Android: mới qua typecheck và lint, chưa mở trên máy ảo.
- Gửi tin nhắn, đổi giờ, huỷ, hoàn thành, đánh giá, thanh toán QR: chưa bấm thật lần này.
- 33 test RLS bị bỏ qua vì chưa cấu hình database test.
- Một số tab admin chụp lúc đang tải, chưa xem kỹ.
- `/doi-tac` báo lỗi hydration một lần, tải lại 4 lần không gặp; chưa rõ nguyên nhân.

## Khi phát hành

- `supabase/seed/catalog.sql` đổi 3 câu mô tả (không đổi giá). Cần chạy lên production nếu muốn chữ trong database khớp với code.
- Sửa ở app chỉ tới người dùng qua bản app mới.

## Đề xuất chờ chốt

1. Bàn CSKH, Thu chi và chi tiết lịch của admin dùng chung thanh menu trái với các tab khác.
2. Tin nhắn hiện sẵn các lịch đã nhận để bắt đầu nhắn, thay vì "Chưa có tin nhắn nào".
3. Nguồn cung: production mới có 1 Artist công khai, chưa có ảnh đại diện và tác phẩm. Đây là điểm nghẽn lớn hơn giao diện.
