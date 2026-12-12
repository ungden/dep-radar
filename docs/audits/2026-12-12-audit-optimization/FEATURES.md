# 360đẹp · Rà soát tính năng ngày 12/12/2026

**Hai cách đặt lịch đã có trên web và app.** Khách chọn đích danh người làm hoặc đăng yêu cầu với gói, giá và giờ cụ thể. Với yêu cầu công khai, người đủ điều kiện nhận trước sẽ được ghép lịch. Không có bước đấu giá hoặc chọn giữa nhiều báo giá.

Bảng dưới ghi nhận chức năng tìm thấy trong mã nguồn ngày 12/12. Phần kiểm thử phía dưới nêu riêng những thao tác đã chạy. [Cập nhật triển khai ngày 13/12](README.md#triển-khai-production-ngày-13122026) ghi nhận QR đã bật sẵn trên production, web và cơ sở dữ liệu đã cập nhật. Chưa gửi đơn thật, chuyển tiền hay phát hành app di động trong đợt này.

## Khách hàng, đối tác và vận hành

| Luồng | Web | App iOS và Android | Giới hạn cần lưu ý |
| --- | --- | --- | --- |
| Khám phá | Tìm theo dịch vụ, người làm, tác phẩm, khu vực, giá, xem hồ sơ và spa | Có tìm, lọc, xem hồ sơ, lưu và theo dõi | Đang nhận khách không đảm bảo còn chỗ ở giờ cụ thể. Kiểm tra giờ trống trong luồng đặt lịch. |
| Đặt đích danh | Chọn gói, số lượng, nhiều dịch vụ, địa điểm, giờ, báo giá và xác nhận | Có luồng đặt, giữ lựa chọn khi đăng nhập, đặt lại từ danh sách | Một số gói nhiều buổi hoặc có giao sản phẩm phải đặt riêng. Giá và giờ được kiểm tra lại khi đặt lại. |
| Đăng yêu cầu | Khách đăng ở `/requests`, đối tác nhận ở `/studio/jobs` | Có Yêu cầu của tôi và Việc mới | Đã thử hai đối tác nhận đồng thời qua API cục bộ, chỉ một người nhận thành công. |
| Liên lạc | Nhắn tin, gửi ảnh và vị trí, báo cáo, chặn | Có giao diện trong app và đăng ký nhận push | Nhắn tin mở sau khi ghép lịch, đóng khi công việc kết thúc. Cần thử push trên thiết bị thật. |
| Thực hiện lịch | Nhận, từ chối, báo đang đến, bắt đầu, hoàn thành, huỷ, đổi giờ, báo vắng, khiếu nại | Có thao tác tương ứng trong chi tiết lịch | Giới hạn theo vai trò, trạng thái và thời gian. Không đổi giờ cả giỏ nhiều dịch vụ từ màn hình này. |
| Sau buổi làm | Giao sản phẩm với gói phù hợp, đánh giá, đặt lại | Có giao và xác nhận file, đánh giá và đặt lại | Đã thử ghi nhận đường dẫn giao file và xác nhận bằng SQL. Đã chạy đánh giá qua API cục bộ. Chưa tải file thực. |
| Thanh toán | Trả trực tiếp, voucher, QR theo cấu hình, yêu cầu hoàn hoặc chi | Có giao diện tương ứng | QR của sàn và mã nhận tiền riêng của đối tác là hai luồng khác nhau. Chưa kiểm chứng giao dịch ngân hàng thật. |
| Studio | Hồ sơ, bảng giá, khu vực, tác phẩm, giờ làm, nghỉ, ví, thu nhập | Có các màn hình này trong app | Vào nhóm MCN từ app sẽ mở web khi tài khoản có liên kết. |
| Vận hành | Admin duyệt hồ sơ, xử lý báo cáo, hỗ trợ đặt lịch, voucher, thanh toán và MCN | Dùng web cho phần quản trị | Cần tài khoản đúng quyền. Chưa chạy xuyên suốt màn hình quản trị trên staging. |

## Điều kiện mở tính năng

- [Cờ phát hành](../../../lib/launch.ts) đang tắt xác minh CCCD, dịch vụ người mẫu và tuyển mẫu. Đối tác thông thường vẫn có thể đăng ký. Đặt tại studio của freelancer mặc định tắt và đọc cấu hình quản trị. Spa vẫn có luồng tại cơ sở.
- [Cấu hình thanh toán](../../../supabase/migrations/20261109025236_marketplace_payments.sql) mặc định tắt QR lịch hẹn. Khi được bật, khách tạo QR sau khi đối tác xác nhận, trước giờ hẹn và khi chưa trả tiền. Khoản nạp ví phí của đối tác là giao dịch khác.
- Đã sửa [trang chính sách](../../../app/chinh-sach/page.tsx) và [quy chế](../../../app/quy-che/page.tsx) theo cách hệ thống đang hoạt động. Yêu cầu hoàn cho lịch bị huỷ dùng số tiền QR thực thu. Chưa áp dụng phí huỷ online dự kiến. Không thay đổi phí, số tiền hoàn hay cờ mở bán. Cần rà soát nội dung trước khi công bố và diễn tập đối soát trước khi mở QR.
- [Năm migration của đợt audit](README.md#trước-khi-phát-hành) cần áp dụng theo thứ tự trên môi trường thử trước khi phát hành.

## Các lỗi chức năng đã sửa

| Tình huống | Kết quả sau sửa | Bằng chứng cục bộ |
| --- | --- | --- |
| Khách đặt lại từ chi tiết lịch web | Dùng chung đường dẫn với trang chủ và danh sách. Giữ từng dịch vụ, gói và số lượng trước khi kiểm tra giờ trống. | [Chi tiết lịch](../../../tests/booking-detail.test.tsx), [phục hồi giỏ](../../../tests/booking-recovery.test.ts) |
| Đối tác mở lịch đang làm trên web | Có thể bắt đầu từ 15 phút trước giờ hẹn. Vẫn thấy nút hoàn thành sau khi bắt đầu, dùng được từ giờ hẹn. Khách không còn thấy Đặt lại khi đang làm. | [Mốc thời gian](../../../tests/booking-actions.test.ts), [thao tác trên giao diện](../../../tests/booking-detail.test.tsx) |
| Khách báo người làm không đến | App khớp lý do huỷ do database lưu, dùng chung thời hạn khiếu nại 24 giờ với web. App ẩn huỷ lịch khi đã tới giờ. | [Quy tắc dùng chung](../../../tests/booking-actions.test.ts) |
| Có QR, voucher hoặc mất kết nối | Hiển thị tiền sau giảm giá trên app. Kiểm tra lại khi trạng thái lịch thay đổi, bỏ phản hồi cũ và cho thử lại khi lỗi. Không nhắc thu trực tiếp khi đã thấy QR đang chờ hoặc chưa đọc được trạng thái. | [Đọc và cập nhật QR](../../../tests/booking-checkout.test.tsx), [giao diện đối tác](../../../tests/booking-detail.test.tsx) |
| Khách hỏi trả tiền và hoàn tiền | Phân biệt trả trực tiếp với QR trong lịch. Nhắc không chuyển lần hai và hướng dẫn đối soát. | [Trợ giúp](../../../tests/help.test.ts) |
| Đổi giờ khi có thao tác đồng thời | Một đề nghị đang chờ không bị ghi đè. Đề nghị cũ không thể dời lịch đã huỷ, đã bắt đầu hoặc đã qua giờ. | [Kiểm thử đề nghị khi huỷ](../../../supabase/tests/checkout.sql) |
| Giỏ nhiều dịch vụ | Kiểm tra mức chi tối thiểu và số tiền voucher trên cả giỏ. Ghi vào ví một lần. Không tạo QR khi số dư bằng 0. | [Kiểm thử giỏ và sổ tiền](../../../supabase/tests/checkout.sql) |
| Đối tác chờ chi | Hiển thị thời điểm đủ 24 giờ, thiếu tài khoản ngân hàng, báo cáo đang xử lý và nút cập nhật. Kiểm tra tranh chấp cả dịch vụ đi kèm lúc gửi yêu cầu và lúc quản trị viên giữ khoản chi. | [Màn hình thanh toán](../../../tests/booking-checkout.test.tsx), [SQL](../../../supabase/tests/checkout.sql) |
| Tự hoàn thành và đánh giá | Dùng thời điểm bắt đầu thực tế khi tới trễ. Lịch chưa bắt đầu không hiện hẹn giờ tự hoàn thành. Báo trước rằng đánh giá của khách được đăng ngay khi gửi. Hạn viết vẫn là 14 ngày. | [Thời điểm và trạng thái](../../../tests/connection.test.ts), [quy tắc SQL](../../../supabase/tests/rules.sql) |

## Kiểm thử nghiệp vụ

Đã dựng PostgreSQL 17.11 cục bộ từ 111 migration và 2 tệp seed. Dùng PostgREST 14.5 với JWT cục bộ riêng từng vai trò. Mô phỏng các bảng Auth và Storage cần cho schema. Không chạy lịch cron thực, dịch vụ push bên ngoài hay kết nối ngân hàng.

- **Nhận việc đồng thời**. Dùng hai hồ sơ thử đủ điều kiện cùng khu vực, kiểm tra cả hai đủ điều kiện trước khi gửi hai lời gọi `take_job` đồng thời cho cùng yêu cầu. Một lời gọi nhận được ID, lời gọi còn lại bị từ chối. Xác nhận database chỉ có một lịch. Khách và đối tác nhắn tin, đổi từ 11 giờ sang 14 giờ, điều chỉnh giờ trên dữ liệu thử để bắt đầu, hoàn thành và đánh giá. Kiểm tra đánh giá của khách đã hiện trước lúc đối tác đánh giá.
- **Đặt trực tiếp và thanh toán**. Thử tạo lại cùng mã thao tác, giảm giá lớn hơn tổng giỏ, QR quá hạn, chuyển thiếu, chuyển trùng, huỷ mã chưa trả, tạo lại, xác nhận thanh toán, xử lý khiếu nại từng dịch vụ và đối soát chi. Thử thêm lịch do nhân viên hỗ trợ đặt, yêu cầu hoàn sau huỷ và ghi nhận mã chuyển tiền trùng.
- **Ví dụ đối soát đã chạy**. Tổng giỏ 270.000đ gồm 220.000đ tiền dịch vụ và 50.000đ di chuyển. Mã giảm 20.000đ có điều kiện tối thiểu 100.000đ. Trước sửa, máy chủ chỉ xét 90.000đ của dòng đầu và từ chối mã. Sau sửa, khách chuyển 250.000đ. Khoản chi ngân hàng cho đối tác là 250.000đ. Ví cộng 20.000đ bù voucher và trừ 44.000đ phí. Đối tác thực nhận 226.000đ, khớp báo giá.
- **Phân quyền**. Kiểm tra lại danh sách hàm được phép gọi sau khi thêm `mark_thread_read_through`. Không thay đổi quyền của người dùng trong lần sửa kiểm thử này.

## Mức kiểm chứng

- Vitest qua 443/443 ca, gồm 33 ca kiểm tra phân quyền qua API. Cả 5 bộ SQL đều qua trên cơ sở dữ liệu khởi tạo mới. Kiểm thử giao diện dùng React trong jsdom với API mô phỏng. Web qua kiểm tra kiểu, lint và build 88/88 trang. Expo qua kiểm tra kiểu, lint, kiểm tra tương thích và xuất gói Hermes iOS, Android.
- Cần xác minh trên staging với đăng nhập OAuth, ảnh chat có chữ ký, giao file thật, push khi đổi ứng dụng và thao tác của admin với sao kê thử. Chưa chạy bản mới trên thiết bị thật. Chưa phát hành lên production.
