# 360dep - Làm Đẹp Tại Nhà — app iOS / Android

Tên hiển thị trên kho ứng dụng và cấu hình native: **360dep - Làm Đẹp Tại Nhà**
(24 ký tự, giới hạn kho là 30). `app.json` khai báo phiên bản **1.7.0**.
Tên dưới biểu tượng trên thiết bị đổi sau khi người dùng cài bản build mới.
Slug EAS `360dep`, bundle ID/package `vn.dep360.app` và scheme `dep360` giữ nguyên.

Ngày 28/10/2026: đã lưu tên mới trong App Store Connect ở bản nháp 1.2.2
(Prepare for Submission, chưa có build). Bản 1.2.1 đang Ready for Distribution.
Google Play đã nhận riêng thay đổi tên vào mục Changes in review, đang chạy quick checks;
release Android 1.2.1 (14) cũ vẫn chưa gửi duyệt. Tên mới chưa được xác nhận hiển thị công khai.

Expo Router (SDK 57), một app hai chế độ như web: **khách** và **360dep Đối tác** (thư mục `studio`, người làm). Chỉ tài khoản đã có hồ sơ đối tác mới thấy nút chuyển trong Tôi; khách chỉ thấy một dòng nhỏ cuối Tôi dẫn tới `/doi-tac`.
App đọc/ghi cùng Supabase với web, bằng **publishable/anon key**, qua cùng bảng, RLS và RPC.
Không có service-role key nào trong app, và không được thêm vào.

## Chạy

```bash
cd apps/mobile
npm install
cp .env.example .env.local   # điền EXPO_PUBLIC_SUPABASE_ANON_KEY (anon/publishable key, không phải service role)
npx expo start               # i = iOS simulator, a = Android
```

| Biến | Giá trị |
|---|---|
| `EXPO_PUBLIC_SUPABASE_URL` | `https://360dep.supabase.co` |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | anon / publishable key của project |

Thiếu biến thì app vẫn mở và nói rõ "App chưa kết nối máy chủ".

Build production cũng chấp nhận tên miền gốc của cùng dự án (`https://ohjrocksurzkypcbfkha.supabase.co`) để tương thích cấu hình EAS hiện có. OAuth dùng tên miền `360dep.supabase.co`.

**Đăng nhập Google** đi qua `dep360://auth/callback` (đã có trong Redirect URLs của Supabase).
Trong Expo Go, redirect là `exp://…` và Supabase sẽ không nhận; để thử đăng nhập cần development build:
`npx expo run:ios` (hoặc `eas build --profile development`, khi đã có tài khoản Expo/Apple).

Kiểm tra: `npx tsc --noEmit`, `npx expo lint`, `npx expo export --platform ios`.

## Dùng chung với web

`src/shared.ts` là cửa duy nhất vào `lib/` của web (alias `@shared/*` trong `tsconfig.json`,
`metro.config.js` thêm `../../lib` vào `watchFolders`). Chỉ các module thuần:
`design/tokens`, `types`, `catalog`, `feed` (`rankFeed`, `supplyIsThin`), `occasions`, `pricing`, `geo`, `trust`.
Không import `lib/utils.ts` (kéo theo clsx/tailwind-merge), `lib/supabase/*`, `lib/api/*`, `lib/auth/*`
(code server Next.js): bản dành cho app nằm ở `src/data/*` và đọc đúng các cột/join như `lib/api/snapshot.ts`.

Cột đang được thêm song song (`works.kind`, `works.video_path`, `bookings.delivery_*`, view `work_stats_30d`,
`pros.equipment`, bảng `model_profiles`) được đọc phòng thủ: thiếu cột thì app rơi về câu select cũ, không trắng màn hình.

## Đã làm

Khách, 2 kiểu đặt (03/11/2026): Khám phá hỏi "Bạn muốn đặt thế nào?" rồi tới lưới Dịch vụ (ảnh minh hoạ luôn có nhãn) ·
Kiểu 1, Đặt theo dịch vụ (`yeu-cau/moi` → `post_job_checked`, chờ ở `yeu-cau/[id]`, Artist nhận trước được đơn) ·
Kiểu 2, Tự chọn Artist (tab `artist`: chọn dịch vụ, xem Artist và giá của họ, `pros/[id]` → `book/[proId]`) ·
Danh sách dịch vụ (`dich-vu/index`: chip danh mục, lọc Khu vực / Giá / Đánh giá / Sắp xếp) ·
Chi tiết dịch vụ (`dich-vu/[id]`: nối 2 kiểu) · Tìm (`tim`, mở từ ô tìm kiếm, không còn là tab) · Chi tiết bài (ảnh/clip, gói giá, theo dõi, lưu, "Mẫu tương tự", thanh đặt lịch dính đáy) · Hồ sơ người làm · Tìm + bộ lọc (bottom sheet) · Trang dịp · Đặt lịch 3 bước (`free_slots` → `create_booking`,
lỗi của database hiện nguyên văn) · Lịch hẹn + chi tiết (dòng thời gian, huỷ có lý do qua `cancel_booking`) ·
Tin nhắn (Realtime, `send_message`, `mark_thread_read`, `open_thread`) · Thông báo · Tôi (đã lưu, địa chỉ,
đổi sang Đối tác, mật khẩu, đăng xuất, xoá tài khoản) · Đăng nhập bằng số điện thoại hoặc email + mật khẩu (qua `/api/auth/*` của web rồi `setSession`), Google hoặc Apple; thêm/đổi số điện thoại trong Tôi (`set_my_phone`); tài khoản đăng ký bằng số được mời thêm email để lấy lại mật khẩu.

Studio: Hôm nay (lịch cần xác nhận với đếm ngược `confirm_by` + bấm để gọi, lịch hôm nay + chỉ đường,
thu nhập tuần từ lịch đã hoàn thành) · Việc mới (nhận theo giá khách chọn qua `take_job`) · Đăng tác phẩm
(camera/thư viện, ảnh được nén lại bằng expo-image-manipulator nên mất EXIF/GPS, tải lên bucket `works` dưới `<uid>/…`,
insert `works` như `saveWork()` của web) · Lịch · Tôi (bật/tắt nhận lịch).

Thêm trong bản này (thay cho link web):
- **Địa chỉ** thêm/sửa/xoá/đặt mặc định ngay trong app (`dia-chi/`, bảng `addresses` như `saveAddress()` của web).
- **Đặt lịch khi chưa đăng nhập**: bước 3 cho chọn thành phố/quận để ước tính phí; "Đăng nhập để đặt" mở đăng nhập
  rồi quay lại đúng bước, giữ nguyên lựa chọn. Có nút ✕ và hỏi trước khi bỏ lịch đang đặt.
- **Đăng yêu cầu** (nút ＋, `post_job`), **Yêu cầu của tôi** và trạng thái ghép lịch,
  **viết đánh giá** (`write_review`: sao, thẻ, chữ, tối đa 3 ảnh vào bucket `reviews`), **Tuyển mẫu** đang tạm đóng cùng xác minh danh tính.
- **Báo cáo / chặn** (nút ⋯ ở tin nhắn, bài đăng, hồ sơ, lịch hẹn, tin tuyển mẫu): báo cáo ghi bảng `reports` như
  `fileReport()`; chặn gọi `block_user` và ẩn ngay trên máy (lưu trong Keychain). Tôi › Người đã chặn.
- **Điều khoản**: lần đăng nhập đầu trên máy phải đồng ý (lưu SecureStore), link `/chinh-sach`.
- **Xoá tài khoản** trong Tôi: `delete_my_account()` rồi đăng xuất; app xoá ảnh trong thư mục của mình ở các bucket
  (best effort, không có service key).
- **Dữ liệu theo thành phố**: người làm lọc theo `city` trên server, chỉ tải tác phẩm/giá/đánh giá của họ; người ngoài
  thành phố (link, thông báo) tải riêng khi mở. Bản tải gần nhất lưu bằng AsyncStorage, hiện kèm "Đang offline".
- **Push**: sau đăng nhập (khi đã có quyền) và ngay khi cấp quyền, app lấy Expo push token và gọi
  `register_push_token(p_token, p_platform)`. Chạm thông báo mở `data.link` (đường dẫn web như `/bookings/<id>`
  được map sang màn hình app trong `src/data/routes.ts`).
- Giao diện: bottom sheet cao cố định, chân (Xoá lọc / Xem kết quả) dính đáy; Tìm có chế độ **Dịch vụ** trước, bộ lọc
  đang bật là chip bỏ được, không có kết quả thì mời "Đăng yêu cầu"; haptic chỉ khi chọn/xác nhận/lỗi; kéo tải lại
  màu hồng; đếm ngược chỉ chạy khi đang hiện; realtime tin chưa đọc chỉ trên hội thoại của mình.

## Việc của chủ sản phẩm (cấu hình)

- **Sign in with Apple** (bắt buộc khi có Google, App Store 4.8): bật Apple trong Supabase Auth › Providers, điền
  Services ID/key từ Apple Developer, thêm `vn.dep360.app` vào Authorized Client IDs. `ios.usesAppleSignIn` đã bật.
  Khi `/auth/v1/settings` báo `external.apple: false` nút Apple ẩn; gọi được mà provider tắt thì báo rõ "chưa được bật trên máy chủ".
- **Push** đã có EAS projectId `68843a7f-0035-4213-b685-152a8d5f5afb` trong `app.json`, thuộc
  [@titanlabs/360dep](https://expo.dev/accounts/titanlabs/projects/360dep). Gửi push (Edge Function/cron) là việc phía server.
- **Universal links** cần Apple Team ID. Khi có, thêm `"ios": { "associatedDomains": ["applinks:www.360dep.vn"] }`
  vào `app.json` và file `https://www.360dep.vn/.well-known/apple-app-site-association` với appID
  `<TEAMID>.vn.dep360.app`.
- `ios.config.usesNonExemptEncryption = false` đã đặt (chỉ dùng HTTPS).

## Phạm vi tính năng

- App có đăng ký và chỉnh sửa hồ sơ đối tác, bảng giá, nơi phục vụ, giờ làm và gửi duyệt tại `/ho-so-doi-tac`. Quản lý ngày nghỉ trong `/studio/lich` và ví tại `/vi`.
- Chat có gửi ảnh. Chi tiết lịch hỗ trợ đổi giờ, báo vắng mặt và khiếu nại. Chặn tài khoản dùng `block_user` và `unblock_user`. Push có đăng ký và huỷ token.
- Nhóm MCN của đối tác mở trên web. Xác minh danh tính cũng dùng web khi được bật. Trình duyệt trong app có thể yêu cầu đăng nhập lại.
- Xem [trạng thái từng luồng và phạm vi đã kiểm thử](../../docs/audits/2026-12-12-audit-optimization/FEATURES.md).

- **Video:** chỉ hiện khi có cột `works.video_path`. Bucket `works` hiện chỉ nhận ảnh ≤ 5 MB, nên tải clip sẽ bị
  từ chối với câu báo rõ ràng. Clip được iOS xuất lại 720p, nhưng việc xoá metadata vị trí trong file video
  **chưa được kiểm chứng**: cần kiểm tra trước khi mở video cho người dùng thật.
- "Gần bạn, còn lịch" đổi thành "Gần bạn, đang nhận lịch": app chỉ biết người làm đang bật nhận lịch,
  không gọi `free_slots` cho từng người ở trang chủ.
- EAS đã liên kết `@titanlabs/360dep`; ba profile dùng môi trường tương ứng với hai biến backend công khai ở phạm vi project.
  `app.config.js` chặn build profile production nếu URL không phải dự án production hoặc khóa JWT không có role `anon`
  và đúng project ref. Không lấy cấu hình cloud build từ `.env.local` ở root: file đó dành cho QA local.
- Đã tạo app trên Apple `sai211dn@gmail.com`, team `Q8A7CBYV5Z`, ASC app `6819003877`, và Play `alexle@titanlabs.vn`.
  Hai build cloud đầu đã hủy do nhầm backend local; đã duyệt trần tổng phí 6 USD và build lại với production.
  iOS `1.0.0 (2)` đã được Apple xử lý trên TestFlight; AAB Android `1.0.0 (4)` đã được Google Play chấp nhận,
  đang ở dialog xác nhận phát hành internal (Chrome Control bị timeout kiểm tra quyền). Cả hai chưa gán tester.
  Chưa có nhóm/tester iOS được gán, chưa public release hoặc OTA.
  Xem [trạng thái phát hành](../../docs/RELEASE_PARTNER_2026-10-04.md).

## Android: code shrinking and push

- Release builds are shrunk and obfuscated (`expo-build-properties` in `app.json`). Google Play asks for this by February 2027. A library that finds classes by name can break only in a release build, so try a release APK on an emulator before shipping: sign-in, camera, library, clip, location, booking.
- Push does not work on Android yet: there is no Firebase project, so no `google-services.json` and no FCM key in EAS. `registerPushToken` fails quietly and no Android device is ever registered. iOS is not affected.
