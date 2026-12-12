# 360đẹp · Kiểm tra và tối ưu ngày 12/12/2026

Đối chiếu với commit `13f18ba` trên nhánh `ux/usability-pass`. Phạm vi gồm web Next.js, app Expo, API, tác vụ kiểm duyệt, PostgreSQL, phân quyền, thư viện và CI. Các phép đo ngày 12/12 chạy cục bộ.

[Bảng tính năng theo vai trò, các luồng đã sửa và điều kiện mở bán](FEATURES.md)

## Triển khai production ngày 13/12/2026

- [Bản Next.js trên Vercel](https://vercel.com/tduong297-gmailcoms-projects/dep-radar/Het1vtf1YivNVVqEoSdeE5DfM42U) dùng mã trong thư mục làm việc, gồm các thay đổi chưa commit sau `13f18ba`. Build tạo đủ 88 trang tĩnh trong quá trình đóng gói. Cả hai tên miền trỏ tới bản mới. [360dep.vn](https://360dep.vn) chuyển hướng về [www.360dep.vn](https://www.360dep.vn).
- Supabase đã áp dụng 5 migration từ `20261212100000` đến `20261212100400`. Lịch sử khớp 111/111 phiên bản và lần chạy thử tiếp theo không còn migration chờ. CLI cảnh báo khi ghi cache pg-delta. Truy vấn trực tiếp đã xác nhận chỉ mục, chính sách, quyền đọc tin nhắn, hàm tính tiền và đổi lịch, cùng trigger kiểm tra trước khi chi.
- Đạt 14 kiểm tra HTTP, gồm chuyển hướng khách chưa đăng nhập và từ chối webhook thiếu xác thực. Chrome tải trang chủ, tìm kiếm và chính sách ở các chiều rộng 390 hoặc 1440 px. Không ghi nhận lỗi JavaScript trong các lượt này. Lần quét log Vercel ngay sau triển khai không thấy lỗi runtime. Dự án chưa cấu hình xuất log qua Vercel Drains.
- QR lịch hẹn đã bật từ trước. KYC vẫn tắt. Chưa gửi đơn, chuyển tiền thật hay phát hành ứng dụng iOS và Android trong lần triển khai này.
- Nếu cần quay lại, bản web trước là `dpl_9btrFrVoGxHaReVTxeKDUqT1pMgE`. Khôi phục web trên Vercel giữ nguyên migration Supabase.

## Kết quả đo được

| Chỉ số | Trước | Sau |
| --- | ---: | ---: |
| JavaScript tải lần đầu trên trang chủ | 256 kB | 188 kB |
| Tìm kiếm | 254 kB | 186 kB |
| Danh sách chuyên viên | 244 kB | 176 kB |
| Chi tiết dịch vụ | 252 kB | 184 kB |
| Đặt lịch | 283 kB | 269 kB |
| Đăng nhập | 235 kB | 166 kB |
| Hộp thư | 235 kB | 167 kB |
| Dữ liệu trả về cho một dòng hộp thư có 1.000 tin nhắn | 243.721 byte | 461 byte |
| Số tin chưa đọc hiển thị khi có 1.250 tin | 1.000 | 1.250 |
| Thời gian CPU trung vị để ghép 1.000 dịch vụ với 1.000 dòng giá | 10,96 ms | 0,66 ms |
| Lượt mở trang bị tràn ngang | 4/60 | 0/60 |
| Cảnh báo npm trên web, gồm công cụ phát triển | 27 | 0 |
| Cảnh báo npm trên app, gồm công cụ phát triển | 28 | 0 |

**Cách đo**

- JavaScript lấy từ cột First Load JS của `next build`, cùng cấu hình môi trường thử. Trang chủ giảm 26,6%. [Dữ liệu trình duyệt](browser.csv) ghi riêng số byte tài nguyên script do Chrome báo qua Resource Timing. Hai cách đo có phạm vi khác nhau.
- Dùng Chrome headless mở 12 URL ở các chiều rộng 320, 390, 768, 1.024 và 1.440 px. Dữ liệu dựng từ `lib/data.ts` gồm 7 chuyên viên, 19 tác phẩm, 27 dịch vụ đang niêm yết, 52 dòng giá và 15 đánh giá. Lỗi cũ ở trang chủ trên 3 kích thước và trang Sơn gel trơn ở 320 px. Sau sửa, cả 60 lượt đến đúng trang đích, không ghi nhận lỗi JavaScript, ảnh hỏng hoặc phản hồi HTTP từ 400 trở lên. Khách chưa đăng nhập vào Studio và Admin được chuyển đến đăng nhập.
- [Kiểm tra sau khi bổ sung phân trang](browser-final.csv) dùng lại 12 URL và 5 kích thước, cùng dữ liệu mẫu với danh sách đánh giá rỗng. Một lần chạy ban đầu ghi nhận React #418 ở trang chủ 320 px. Đã tái hiện và kiểm tra thêm ở phần dưới. Lần chạy đủ 60 lượt sau đó không có lỗi. Thử thêm 10 phiên Chrome mới ở 320 px, bấm Theo dõi và kiểm tra kết quả hiển thị, cả 10 lượt đều đạt.
- Thử cuộn danh mục, chuyển tab Theo dõi, xem thêm, gõ “nail” từ URL cũ có `vertical=beauty`, đổi qua Tác phẩm và Người làm, tải lại URL, chọn Sơn gel trơn và đi tới bước Nơi & giờ. Trong đoạn tìm và đổi tab, tắt tải trước cho thẻ kết quả giảm từ 7 yêu cầu tải trước ở bản trung gian xuống 0 yêu cầu RSC/Supabase. Bấm vào thẻ vẫn mở đúng trang. Chưa gửi đơn hoặc thanh toán.
- Đo bước ghép giá bằng Node.js 24.13.0 với 200 chuyên viên, mỗi người 5 dịch vụ, mỗi dịch vụ một giá. Kiểm tra hai kết quả bằng `deepStrictEqual`, làm nóng 5 lần rồi đo 21 vòng xen kẽ bằng `process.cpuUsage()`. Phép đo chỉ phản ánh bước ghép dữ liệu trong bộ nhớ.
- Đo hộp thư trên PostgreSQL 17.11 và PostgREST 14.5 với dữ liệu tổng hợp. So sánh dung lượng JSON của cùng một hội thoại, giảm 99,81%. Với 10.000 dòng mẫu, số lượt đọc trúng bộ đệm trong truy vấn thử giảm từ 184 còn 19 sau khi thêm chỉ mục. Thử riêng lịch sử 2.240 tin, đọc đủ trong 3 yêu cầu, đúng thứ tự ngay cả khi các tin trùng thời điểm qua ranh giới trang. Chưa đo độ trễ mạng và tải thực tế của production.

## Những vấn đề đã xử lý

| Khu vực | Thay đổi và tác động |
| --- | --- |
| Web | Hoãn nạp Supabase ở phần theo dõi cài đặt và thư viện tải video cho đến khi cần. Dùng dữ liệu cài đặt được máy chủ gửi sẵn. Giữ cập nhật khi quay lại tab hoặc sau 60 giây. Sửa tràn ngang ở thanh danh mục và lưới chi tiết dịch vụ. |
| Tìm kiếm và bảng giá | Lập chỉ mục theo chuyên viên, dịch vụ và tác phẩm. Ghép giá theo cặp ID chuyên viên và dịch vụ. Xếp giá theo tổng tối thiểu cần đặt, lọc nhà cung cấp đủ điều kiện và giữ bộ lọc trong URL. |
| Dữ liệu và quyền xem | Chạy song song các truy vấn độc lập sau khi xác thực. Chia nhóm giờ mở cửa theo tối đa 80 spa. Tách tác phẩm chủ sở hữu quản lý trong Studio khỏi danh sách công khai. Loại bài bị ẩn khỏi kết quả công khai, metadata và sitemap. |
| Chat | Hộp thư chỉ lấy tin cuối và số chưa đọc. Lịch sử dùng cặp thời gian và ID để phân trang ổn định. Mở 60 tin gần nhất, tải thêm khi người dùng chọn “Xem tin nhắn cũ hơn”. Chỉ ký ảnh thuộc trang đang tải, theo nhóm tối đa 100 đường dẫn duy nhất. Gộp các lần làm mới liên tiếp, giữ lịch sử cũ khi đọc lỗi, tránh đánh dấu đã đọc khi tải lịch sử thất bại. |
| Mobile | Cache công khai phiên bản 2 bỏ dữ liệu riêng của chủ hồ sơ và giá đã tắt. Ngừng đọc và dọn cache cũ. Loại phản hồi muộn sau khi đổi tài khoản hoặc thành phố. Cập nhật số chưa đọc dùng 2 truy vấn đếm thay cho việc đọc lại cả hồ sơ. Kiểm tra liên kết mở app trước khi phân tích URL. |
| Ảnh và video | Bỏ một lần sao chép toàn bộ vùng nhớ khi lọc thông tin vị trí MP4/MOV, tối đa 200 MiB mỗi tệp. Không tạo ảnh bìa cho clip bằng chứng. Giải phóng ảnh đã giải mã và giới hạn thời gian đọc video trên web. Ảnh chat có URL ký được tải trực tiếp. Tệp riêng tư mới dùng thời gian cache bằng 0 trong các luồng đã sửa. Tệp cũ giữ nguyên metadata. |
| Xác thực và hỗ trợ | Giữ cookie đã làm mới khi chuyển hướng, tiếp tục xác minh người dùng cho đường dẫn hạn chế. API auth và trợ giúp trả `private, no-store`. Đếm byte thực khi đọc request. Kiểm tra giới hạn bcrypt 72 byte UTF-8 cho mật khẩu mới. Che mẫu số điện thoại, email, OTP và một số mã định danh phổ biến trước khi gửi trợ lý và ghi log. Quy tắc che dữ liệu có thể bỏ sót các cách viết khác. |
| Kiểm duyệt | Kiểm tra nguồn và giới hạn dung lượng từng ảnh, đọc song song có giới hạn. Giữ nội dung trong hàng đợi nếu bộ lọc không trả kết quả hợp lệ hoặc gặp lỗi mạng tạm thời. |
| CI | Kiểm tra danh mục, typecheck, lint mobile và khả năng tương thích thư viện trong CI. Mở rộng danh sách tệp kích hoạt kiểm thử database. Nâng Next.js lên 15.5.29, Vitest lên 5.1.2 và các bản vá tương thích Expo SDK 57. |

## Kiểm chứng

- Web đạt `npm run typecheck`, `npm run lint`, `npm run catalog:check`, `npm run build` và `git diff --check`. Bản dựng tạo đủ 88 trang tĩnh. Webpack cảnh báo hai chuỗi lớn khi ghi cache dựng ứng dụng.
- Chạy `npm test -- --maxWorkers=2` có cấu hình PostgREST cục bộ đạt 423/423 ca trong 48 tệp, gồm 33 ca RLS. Kiểm thử mô phỏng cả hai trạng thái của cờ xác minh danh tính. Sản phẩm vẫn tắt KYC. Đã kiểm tra riêng 390/390 ca ngoại tuyến. Khi thiếu cấu hình kết nối, Vitest tự bỏ qua 33 ca RLS.
- PostgreSQL cục bộ áp dụng 108 migration và 2 tệp seed. Đạt 5 bộ SQL về đối tác, sàn, thanh toán, nghiệp vụ và MCN. Đã áp dụng thêm migration thứ 109 về chat và kiểm chứng qua API trong bộ RLS. Đọc thử dữ liệu trang dưới ba vai trò khách vãng lai, đối tác và khách hàng. Môi trường dùng phần mô phỏng Auth và Storage, không chạy dịch vụ cron hay pg_net thật.
- Mobile đạt typecheck, lint và xuất bundle Hermes cho iOS 6,5 MB và Android 6,7 MB bằng cấu hình thử. Kiểm tra trực tiếp tệp bundle và 29 tài nguyên iOS, 33 tài nguyên Android theo metadata sau thay đổi chat. Expo báo đúng bộ phiên bản khi kiểm tra bằng `expo install --check`. Đã mở trang chủ với dữ liệu thử trên iOS Simulator 26.5 qua Expo Go 57.0.9, xác nhận nội dung đã hiển thị sau khi Metro đóng gói. Lần đầu mở bị hết thời gian chờ. Bước chụp tự động bằng Maestro bị lỗi đường dẫn, đã kiểm tra bằng ảnh từ simctl. Bản Expo Go tạm đã gỡ, bản cũ 54.0.7 vẫn giữ nguyên. Đã cài Expo Go 57.0.9 trên máy ảo Android API 36 tạm. Android System UI liên tục không phản hồi, chưa xác nhận được giao diện app trên Android. Lần thử thứ hai đã khởi động được Android nhưng phải dừng trong lúc cài Expo Go khi ổ đĩa còn dưới 1 GB. Đã tắt và dọn máy ảo sau cả hai lần thử. Chưa thử trên điện thoại thật, chưa ký bản cài đặt hoặc chạy EAS Build.
- Chưa kiểm tra với Auth, Storage, Realtime, push, mô hình AI hay cổng thanh toán thật. Kiểm thử trợ lý và kiểm duyệt dùng phản hồi giả lập. Chưa chạy GitHub Actions từ xa.

## Trước khi phát hành

Năm migration đã thử cục bộ. Áp dụng theo thứ tự trước khi bật bản mới trên môi trường đích.

1. [20261212100000_inbox_booking_reads.sql](../../../supabase/migrations/20261212100000_inbox_booking_reads.sql) thêm hai chỉ mục một phần và tối ưu đánh giá chính sách RLS cho lịch hẹn và hội thoại. Lệnh tạo chỉ mục có thể chặn ghi trong lúc chạy. Chọn lúc ít giao dịch nếu bảng lớn.
2. [20261212100100_review_content_check.sql](../../../supabase/migrations/20261212100100_review_content_check.sql) cấp cho `service_role` quyền thực thi hàm kiểm tra nội dung. Nếu thiếu quyền, tác vụ kiểm duyệt sẽ hoãn xử lý.
3. [20261212100200_chat_read_cursor.sql](../../../supabase/migrations/20261212100200_chat_read_cursor.sql) bổ sung hàm xác nhận đã đọc theo tin cuối mà màn hình đã hiển thị. Bản mới cần hàm này để đồng bộ trạng thái đã đọc. Giữ nguyên hàm cũ cho app đã cài.
4. [20261212100300_checkout_state.sql](../../../supabase/migrations/20261212100300_checkout_state.sql) tính voucher và xác nhận nhận tiền theo cả giỏ, bổ sung thông tin chờ chi cho đối tác, kiểm tra báo cáo trên các dịch vụ đi kèm khi gửi và giữ yêu cầu chi. Không bật QR.
5. [20261212100400_reschedule_state.sql](../../../supabase/migrations/20261212100400_reschedule_state.sql) khoá dòng lịch khi gửi và trả lời đề nghị đổi giờ. Chặn ghi đè đề nghị chưa trả lời và đổi giờ khi lịch đã huỷ hoặc đã tới giờ.

Xem [kiểm thử nghiệp vụ sau cả năm migration](FEATURES.md#kiểm-thử-nghiệp-vụ).

Sau khi cập nhật môi trường thử, ưu tiên xác minh đăng nhập OAuth, đổi tài khoản khi ngoại tuyến, ký ảnh chat, nhận tin khi chuyển ứng dụng và đặt lịch đến bước xác nhận. Đối chiếu thời gian phản hồi, số truy vấn và tỷ lệ lỗi trước khi mở rộng phát hành.

## Kết quả xử lý phần tồn đọng

### Đồng bộ thời gian và tải trang

- Với đồng hồ trình duyệt chạy trước máy chủ 36 giờ, trang đặt lịch phát sinh React #418 ở 4/4 lượt. Dùng mốc giờ của yêu cầu trên máy chủ để dựng lịch, sau đó tính thời gian đã trôi qua. Dùng chung một bộ đếm cho lịch, đồng hồ xác nhận, đánh giá và các mốc thời gian hiển thị trên web. Ca kiểm thử dựng lịch lúc 23 giờ 59 phút 59 giây giờ Việt Nam giữ nguyên ngày đã chọn sau khi trình duyệt gắn sự kiện và kiểm tra lịch chuyển ngày sau 30 giây.
- Trang chủ xảy ra lỗi cấu trúc HTML ở 1/32 lượt trong đợt kiểm tra có đổi múi giờ, ngôn ngữ và giảm tốc độ CPU. Trong lần tái hiện ở 320 px, React tìm phần tử `main` khi đã tới thẻ dữ liệu có cấu trúc bên trong nó. Đã dùng Suspense để phần điều hướng và nội dung trang có thể gắn sự kiện độc lập. Giữ nguyên JSON-LD và HTML từ máy chủ. Đã tắt tải trước liên kết hộp thư, thông báo và lịch hẹn để tránh truy vấn riêng tư khi khách chưa bấm.
- [100 lượt Chrome sau sửa](hydration.csv) gồm 52 lượt trên trang chủ có bấm Theo dõi, 8 lượt mở trang đặt lịch, 20 lượt mở hồ sơ chuyên viên và 20 lượt mở trang dịch vụ. Đã thử 3 ngôn ngữ, 2 múi giờ và giới hạn tốc độ CPU ở một phần số lượt. 50 lượt chạy với đồng hồ lệch 36 giờ. 20 lượt trang chủ và 24 lượt trang chi tiết trì hoãn tải mã trang thêm 800 ms. Không có lỗi React, lỗi console hoặc tràn ngang trong đợt này. Đây là kết quả thử cục bộ, lỗi cách quãng vẫn có thể xảy ra trong điều kiện khác.
- Trong đợt kiểm tra mở rộng, lỗi React #418 còn xuất hiện trên hồ sơ chuyên viên tại 1.024 px và trang dịch vụ tại 768 px. Đã gom dữ liệu SEO và nội dung hồ sơ trong cùng ranh giới Suspense. Khi thử cho mọi trang tải trước phần điều hướng, trang chi tiết không tồn tại trả HTTP 200. Vì vậy chỉ áp dụng cho các đường dẫn danh mục công khai đã biết, kiểm tra mã dịch vụ, tác phẩm và chuyên viên trước khi trả phần giao diện đầu tiên. Đã xác nhận đường dẫn chuyên viên, dịch vụ, tác phẩm và trang không tồn tại đều trả 404 kèm `noindex`. Trang chủ và hồ sơ hợp lệ trả 200 với JSON-LD đọc được.
- [60 lượt kiểm tra giao diện trên bản dựng cuối](browser-recheck.csv) gồm 12 URL ở 5 kích thước. Đúng trang đích, không ghi nhận tràn ngang, ảnh lỗi đã tải, lỗi trang, lỗi console hoặc phản hồi HTTP từ 400 trở lên.
- Kiểm thử tự động trong [home-hydration.test.tsx](../../../tests/home-hydration.test.tsx) và [booking-recovery.test.ts](../../../tests/booking-recovery.test.ts) xác nhận trình duyệt giữ lại DOM ban đầu và thao tác được sau khi tải.

### Tin đã đọc

- Web chuyển việc xác nhận từ lúc máy chủ dựng trang sang lúc cuộc trò chuyện đã hiển thị trong tab đang mở. Khi kết nối lại, web tải lại tin mới. Trên mobile, màn hình phải đang được xem, app ở tiền cảnh, đã tải được hội thoại và người gửi không bị chặn. Dùng cả micro giây và ID để sắp xếp tin đến từ Realtime.
- Kiểm tra 62 tin cùng thời điểm qua 2 trang. Khi xác nhận đến tin thứ 61, tin thứ 62 cùng thông báo vẫn chưa đọc. Khi xác nhận đến tin cuối, thông báo được xóa khỏi số chưa đọc. Tài khoản ngoài cuộc trò chuyện và mã tin không khớp không làm đổi trạng thái.

### Thư viện Expo SDK 57

Cài sạch bằng `npm ci`. Cả `npm audit` và `npm audit --omit=dev` đều trả về 0 cảnh báo trên web và app tại thời điểm kiểm tra. Thư viện mobile giảm từ 28 xuống 9 sau các bản vá trong dải hỗ trợ, sau đó về 0 với ba điều chỉnh dưới đây. Kết quả phụ thuộc cơ sở dữ liệu cảnh báo của npm tại thời điểm chạy.

| Chuỗi | Thay đổi | Kiểm tra tương thích |
| --- | --- | --- |
| Expo Router → query-string → decode-uri-component | 0.2.2 → 0.5.1 | Gói cục bộ `compat/uri-decoder` chuyển default export ESM thành hàm CommonJS. Bản 0.5.1 thật được cài dưới tên `uri-decoder-esm`. Đã thử tiếng Việt, mã OAuth, URL lồng nhau, tham số lặp và ký tự mã hóa sai. |
| react-native-svg → css-select → css-what | 6.2.2 → 8.1.0 | Thử chọn phần tử SVG qua css-select, gồm class, thuộc tính và điều kiện loại trừ. |
| Expo → @expo/fingerprint → minimatch | 10.2.6 → 11.0.12 | Chạy công cụ tạo fingerprint trước và sau khi thay thư viện trên cùng mã nguồn. Cùng 164 nguồn và cùng giá trị băm. |

Ba thay đổi đã vượt dải phiên bản gốc mà gói cha yêu cầu. Kiểm tra lại bằng `npm run test:compat` trong `apps/mobile` khi nâng SDK. Bỏ từng override khi gói cha đã dùng bản vá tương thích. Vẫn cần xác nhận trên bản native ký thật trước phát hành.

### Danh sách dài và chat

- Dùng `lib/read-pages.ts` để truy vấn theo khóa sắp xếp có giá trị duy nhất. Giữ giới hạn 1.000 dòng cho mỗi yêu cầu và giữ bộ lọc, quyền đọc của phiên hiện tại. Nếu trang sau lỗi, hàm bỏ kết quả dở dang. Trên mobile, lỗi tải danh mục không ghi đè bản cache tốt.
- Đã áp dụng cho danh mục web và mobile, bảng giá, tác phẩm, đánh giá, thống kê, giờ mở cửa, danh sách đã lưu, theo dõi, hộp thư, sitemap và một số truy vấn cá nhân. Giới hạn chủ động từng màn hình như 50 thông báo gần nhất vẫn được giữ.
- PostgreSQL 17.11 và PostgREST 14.5 cục bộ với 2.475 bản ghi mẫu. Mỗi cách sắp xếp theo khóa giá, tác phẩm, đánh giá, chuyên viên và thống kê RPC đều đọc đủ 2.475 dòng sau 3 lần, đúng thứ tự và không trùng. Truy vấn có bộ lọc OR giữ đúng 1.975 dòng qua 2 trang.
- Thử 2.475 tin nhắn có nhiều thời điểm trùng nhau. Lấy đủ sau 42 lần đọc theo cửa sổ 60 tin. Mỗi lần lấy thêm tối đa một dòng để biết còn trang trước hay không. Kiểm thử riêng bao gồm mất quyền xem, chồng lặp khi cập nhật và phản hồi cũ đến muộn.

## Phạm vi còn cần theo dõi

Danh mục tổng hợp vẫn giữ các trang đã tải trong bộ nhớ để lọc cục bộ. Phân trang xử lý mất dữ liệu ở ngưỡng 1.000 dòng, còn tổng lượng dữ liệu vẫn tăng theo quy mô. Nên đo dung lượng phản hồi, Core Web Vitals, độ trễ p95 và bộ nhớ trên điện thoại thật khi có môi trường phù hợp.
