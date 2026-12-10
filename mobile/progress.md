# Mobile UI Progress

- Ngày thực hiện: 2026-11-20
- Công việc: Thu gọn lề ngang và các cỡ chữ/chỉ số lớn trên giao diện mobile; điều chỉnh bố cục chỉ số theo màn hình hẹp và cỡ chữ hệ thống.
- Các file đã chỉnh sửa:
  - `src/styles/app.scss`
  - `src/styles/generated/styles.ts` (sinh lại từ SCSS)
  - `src/features/dashboard/DashboardScreen.tsx`
  - `src/features/prediction/ForecastListScreen.tsx`
  - `src/features/prediction/components/ForecastDetailUI.tsx`
- Kết quả kiểm tra: `npm run check` và `npm run lint` hoàn tất không báo lỗi.
- Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator.

## 2026-11-20 — Cân đối nút trang quét

- Công việc: Cố định chiều cao tối thiểu và chiều rộng bằng nhau cho các nút quét; đồng nhất viền, giảm khoảng cách và đệm ngang để nhãn/icon được căn giữa ổn định trên màn hình hẹp.
- File đã chỉnh sửa: `src/styles/app.scss`, `src/styles/generated/styles.ts`.
- Kiểm tra: `npm run check` thành công; `npm run lint` không có lỗi, còn 1 cảnh báo hook có sẵn trong `ForecastNotificationsScreen.tsx`.
- Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator.

## 2026-11-20 — Placeholder và chữ trong ô nhập

- Công việc: Rút gọn placeholder tìm kiếm nông trại và các gợi ý dài trong form; căn giữa chữ trong các ô nhập, giảm đệm dọc để tránh cắt dòng; chuyển ô lý do thao tác thành nhiều dòng.
- Các file đã chỉnh sửa: `src/styles/app.scss`, `src/styles/generated/styles.ts`, `src/features/farms/FarmScreens.tsx`, `src/features/farms/FarmForms.tsx`, `src/features/farms/ConnectedFarmsScreen.tsx`, `src/features/farms/components/FarmUI.tsx`, `src/features/followup/FollowupScreen.tsx`.
- Kiểm tra: `npm run check` thành công; `npm run lint` không có lỗi, còn 1 cảnh báo hook trong `ForecastNotificationsScreen.tsx`.
- Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator.

## 2026-11-20 — Quản lý nông trại và ruộng

- Công việc: Đưa sửa nông trại ra thẻ trong danh sách nông trại, sửa ruộng ra thẻ trong danh sách ruộng; thêm nút tạo ở các danh sách tương ứng. Form sửa có lưu/xóa; chặn xóa mục đang có mục con. Giới hạn thẻ dữ liệu 560 dp và bỏ ghi chú nông trại/vị trí tự do của ruộng khỏi giao diện.
- Backend: Thêm `PUT` và `DELETE /api/farm/plots/{id}`; xóa bị từ chối nếu ruộng có mùa vụ. Cập nhật tài liệu API.
- Các file chính: `mobile/src/features/farms/FarmScreens.tsx`, `FarmForms.tsx`, `FarmWorkspace.tsx`, `client.ts`, `components/FarmUI.tsx`, route `mobile/src/app/farms/[farmId]/plots/[plotId]/edit.tsx`, `mobile/src/styles/app.scss`, `backend/app/farm.py`, `backend/app/repositories/sqlite.py`, `backend/app/repositories/mysql.py`, `backend/docs/FARM_HIERARCHY.md`.
- Kiểm tra: `npm run check` thành công; `npm run lint` không lỗi và còn 1 cảnh báo hook tại `ForecastNotificationsScreen.tsx`; kiểm tra cú pháp Python thành công; `git diff --check` sạch.
- Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator. Chưa chạy bộ kiểm thử backend.

## 2026-11-20 — Sửa lỗi trang chỉnh sửa ruộng

- Nguyên nhân: Trang sửa ruộng bị bọc hai lần trong `FarmPage`, tạo SafeArea/ScrollView/navigation lồng nhau.
- Sửa: Chỉ để `PlotEditForm` sở hữu trang; trạng thái nông trại chưa tải/không tồn tại vẫn hiển thị trang chờ hoặc lỗi riêng.
- Kiểm tra: `npm run check` thành công; lint không lỗi (1 cảnh báo hook có sẵn ở `ForecastNotificationsScreen.tsx`); bộ kiểm thử `test_farm_hierarchy.py` chạy 8 kiểm thử, đạt.

## 2026-11-20 — Bỏ nút Hủy khỏi form nông trại/ruộng

- Công việc: Xóa nút Hủy trong form thêm/sửa nông trại và ruộng; dùng nút quay lại trên đầu trang.
- Kiểm tra: `npm run check` thành công; lint không lỗi, còn cảnh báo hook có sẵn ở `ForecastNotificationsScreen.tsx`.

## 2026-11-20 — Sửa lưu thay đổi ruộng chưa có diện tích

- Nguyên nhân: Form sửa bắt buộc diện tích nên không lưu được thay đổi tên cho ruộng cũ có `area_ha = null`.
- Sửa: Cho phép để trống diện tích trong form sửa; form tạo ruộng mới vẫn yêu cầu nhập diện tích. Nếu để trống khi sửa, API lưu diện tích `null`.
- Kiểm tra: `npm run check` thành công; lint không lỗi (1 cảnh báo hook có sẵn); gọi API PUT với diện tích `null` trả 200 và nội dung thay đổi.

## 2026-11-20 — Điều tra lỗi 405 khi lưu ruộng

- Kiểm tra API hiện tại: tạo ruộng, `PUT /api/farm/plots/{id}` với tên/diện tích thay đổi (kể cả `area_ha: null`), rồi tải danh sách lại đều trả 200 và có dữ liệu mới.
- Phát hiện môi trường: `mobile/.env` trỏ tới `127.0.0.1:5000`; Android đang reverse cổng 5000 nhưng hiện không có backend lắng nghe trên máy này. Vì vậy 405 đến từ một backend khác/phiên bản cũ, không phải route hiện tại trong workspace.
- Hành động cần thiết: khởi động lại backend đang được ứng dụng sử dụng từ mã nguồn mới.

## 2026-11-20 — Thiết kế lại giao diện (Organic Biophilic)

**Công việc đã thực hiện**
- Phân tích skill đã cài (`ui-ux-pro-max`, `design-system`, `ui-styling`...). Dùng `ui-ux-pro-max --design-system` → phong cách *Organic Biophilic* (xanh lá nông nghiệp, bo góc 16–24, bóng mềm), quy tắc: tương phản ≥ 4.5:1, touch target ≥ 44px, không dùng emoji làm icon.
- Chuẩn hoá toàn bộ màu: trước đó mỗi nhóm màn hình dùng một bảng màu khác (7 màu nền, ~8 xanh navy, ~8 xanh teal/lục). Nay dùng token SCSS (`$ink`, `$primary`, `$primarySoft`, `$bg`, `$surface`, `$divider`, `$border`, `$muted`, `$warn*`, `$danger*`) ở đầu `app.scss`.
- Đồng bộ nền trang (`$bg`), card bo 22px + bóng xanh rừng mềm, nút bo 16px, màu chữ phụ đậm hơn để đủ tương phản. Màu series biểu đồ/cảm biến (xanh dương, tím) giữ nguyên.
- Nút chính của Farm đổi sang nền `$primary` + chữ trắng.

**File đã chỉnh sửa**: `src/styles/app.scss` (+ `generated/styles.ts`), `src/app/_layout.tsx`, `src/app/farms/_layout.tsx`, các component/screen có màu inline (BottomNavigation, Design, Screen, FarmUI, HomeUI, ScanUI, ProfileUI, ForecastDetailUI, ReportCharts, ReportDocumentPreview, ReportsScreen, ProfileScreen, ForecastListScreen, ForecastNotificationsScreen, AlertsScreen, CameraScreen, RecommendationsScreen, AnalysisResult, AuthField). Không đổi logic/API.

**Kết quả kiểm tra**: `npm run styles` OK; `expo lint` 0 lỗi (1 cảnh báo cũ); `node --test`: 58/61 pass (3 test cần backend Flask `backend/checks/mobile_http.py`); chưa xem trên thiết bị/emulator.

**Vấn đề còn tồn tại**: `tsc` báo lỗi có sẵn ở `_layout.tsx` (`translucent` không có trong StatusBarProps); cần xem trực quan trên emulator để tinh chỉnh.

## 2026-11-20 — Cải tiến bố cục Home và Tài khoản

- Home: ảnh ruộng cao hơn, tên nông trại/ruộng chồng lên ảnh, nút "Đổi ruộng"; thêm hàng 4 lối tắt (Khám lúa, Dự báo, Báo cáo, Nhiệm vụ); thẻ số đo có icon chip + nhãn trạng thái, số lớn hơn; thẻ "Dự báo" thành CTA nền tối.
- Tài khoản: thẻ danh tính nền xanh rừng đậm, icon cài đặt dạng ô màu; sửa màu Switch (bật = xanh).
- File: `DashboardScreen.tsx`, `HomeUI.tsx`, `ProfileScreen.tsx`, `app.scss`. Không đổi logic/API.
- Kiểm tra: `npm run styles` OK; lint 0 lỗi; `tsc` chỉ còn lỗi cũ ở `_layout.tsx`. Chưa xem trên emulator.

## 2026-11-21 — Header cố định, avatar tài khoản, thanh điều hướng mới

- Thêm `src/components/AppHeader.tsx` (header cố định ngoài ScrollView: nút quay lại, tiêu đề + eyebrow, nút hành động, avatar → `/profile`).
- Áp dụng cho Home, Nông trại, Dự báo, Khám lúa/Lịch sử, Thông báo, các trang Tài khoản/Báo cáo (ProfilePage) và `Screen` (Công việc, đổi mật khẩu...). Avatar chỉ hiện ở trang cấp trên (Home, Nông trại gốc, Dự báo, Khám lúa, Thông báo).
- Thanh điều hướng 5 nút: dạng viên thuốc nổi, nhãn luôn hiện, tab chọn có nền xanh nhạt, nút Quét nổi bật ở giữa.
- File: AppHeader.tsx, BottomNavigation.tsx, Screen.tsx, FarmUI.tsx, ProfileUI.tsx, ScanUI.tsx, ForecastListScreen.tsx, ForecastNotificationsScreen.tsx, DashboardScreen.tsx, app.scss.
- Kiểm tra: styles OK, lint 0 lỗi (1 cảnh báo cũ), tsc chỉ còn lỗi cũ `_layout.tsx`. Chưa xem trên emulator.

## 2026-11-21 — Sửa chữ bị cắt, Home về bản trước, thiết kế lại trang Quét

- Kiểm tra trên thiết bị thật (font scale 1.35): tiêu đề/eyebrow header và nhãn thanh điều hướng bị cắt → thêm `adjustsFontSizeToFit`, `maxFontSizeMultiplier`, nút Lịch sử thành icon, rút ngắn eyebrow.
- Giảm cỡ chữ toàn bộ `app.scss` (≥15px giảm 1–4px, trừ ô nhập và header/nav).
- Trang chủ: bỏ header cố định, trở về thiết kế trước (header trong nội dung, không avatar).
- Trang Quét: khung "viewfinder" chạm để chụp, hàng nút Chụp/Tải, 3 chip mẹo, bỏ thẻ trùng lặp.
- Ghi chú: khi thao tác thử qua adb vô tình chọn một ảnh trong thư viện làm ảnh đại diện ở form Chỉnh sửa hồ sơ (chưa lưu, thoát màn hình là mất).

## 2026-11-21 — Thử nền kem ấm
- Đổi token nền: `$bg #f7f3e8`, `$surface #fbf8f0`, `$divider #e9e3d3`, `$border #d9d2bf` (+ các màu cùng giá trị trong tsx/_layout). Bản nền sage cũ: `#eef5f0 / #f3f8f4 / #e0eae3 / #cddbd2`.
- Đính chính: avatar tài khoản trên thiết bị thử đang hiển thị ảnh lá lúa do thao tác adb vô tình chọn và lưu ảnh; cần đổi lại trong Tài khoản > Chỉnh sửa hồ sơ.

## 2026-11-21 — Nút gọn, tìm kiếm, trang Quét
- Nông trại/Ruộng: nút "Sửa" thành icon bút chì ở góc thẻ; "Thêm nông trại/ruộng/mùa vụ" thành nút "+" trên header (empty state vẫn có nút); bỏ dòng "Xem thông tin…" và đoạn chú thích cuối trang; rút gọn mô tả.
- Ô tìm kiếm: placeholder "Tìm kiếm".
- Trang Quét: 3 mẹo (Đủ sáng / Lấy nét / Thấy vết lá) thành một thẻ có icon, không bấm được; rút gọn chữ thẻ AI.
- Header: nút icon/quay lại dùng nền xanh nhạt để dễ thấy.

## 2026-11-21 — Nền tối, ô chỉ số IoT, chi tiết dự báo
- Giao diện tối: token mới `$bg #0a1410`, `$card #12231c`, `$ink #e8f3ec` (chữ), `$accent #4fd8a0` (chữ/icon nhấn), `$strong #14664b` (nền nút/thẻ đậm), `$muted/$subtle` sáng hơn; StatusBar chuyển `light`; authTheme chuyển tối; màu literal trong tsx đổi theo. Bản sáng cũ lưu ở scratchpad `app.light.scss`.
- Home: 4 ô IoT thành lưới 2×2, mỗi ô có màu nhấn riêng (cam/xanh dương/tím/ngọc), icon, số lớn và thanh gauge theo thang.
- Chi tiết dự báo: header cố định, thẻ hero theo mức nguy cơ (ruộng, mùa vụ, kết luận, thời gian), 4 ô số đo màu như Home, thu gọn gợi ý/chữ; bỏ nút "Quay lại danh sách ruộng" (cả bản API và preview).
- Kiểm tra: styles OK, lint 0 lỗi, tsc chỉ còn lỗi cũ `_layout.tsx`; đã xem Home, Dự báo, Chi tiết, Nông trại trên thiết bị.

## 2026-11-21 — Đổi nền tối sang xanh navy
- Nền xanh-đen bị đánh giá xấu → đổi sang navy-slate: `$bg #0e1726`, `$card #16233a`, `$surface #1a2a42`, `$divider #25364f`, `$border #344a66`, chữ `#eaf1f8`, muted `#9fb2cb`, subtle `#7388a3`. Xanh lá giữ làm màu nhấn. Đổi đồng bộ trong scss/ts/tsx/authTheme.

## 2026-11-21 — Quay lại nền kem ấm, chữ xanh đen
- Token: `$bg #f7f3e8`, `$card #ffffff`, `$surface #fbf8f0`, `$divider #e9e3d3`, `$border #d9d2bf`, chữ `$ink #12332b` (xanh đen), muted `#566a63`, `$accent #0b7a54`, `$strong #12332b`. StatusBar `dark`, authTheme sáng. Giữ nguyên các bố cục mới (ô IoT 2×2, hero dự báo, header cố định...).

## 2026-11-21 — Thiết kế lại trang Đổi mật khẩu
- Dùng khung `ProfilePage` (header cố định + nút quay lại), thẻ hero xanh đen "Bảo vệ tài khoản", thẻ form 3 trường, thanh đo độ mạnh mật khẩu (chỉ gợi ý hiển thị), checklist quy tắc (12–128 ký tự, khớp xác nhận), nút Lưu và ghi chú backend chưa hỗ trợ lưu.
- File: `ChangePasswordScreen.tsx`, `app/change-password.tsx`, `app.scss`. Logic validate/submit giữ nguyên.

## 2026-11-21 — Tối ưu độ mượt
- Ảnh `rice-field-morning` 2,6 MB (1774×887 PNG) → JPG 900×450 ~85 KB (`rice-field-morning.jpg`, giữ PNG gốc); giảm thời gian giải mã khi vào Trang chủ.
- Stack: `animation: 'fade'` 140 ms + `freezeOnBlur` (màn hình ẩn không render lại) ở `_layout.tsx` và `farms/_layout.tsx`.
- `useFarmData`: stale-while-revalidate — không bật spinner khi đã có dữ liệu mỗi lần focus lại màn hình.
- Lưu ý: Expo Go ở chế độ dev chậm hơn bản release nhiều.

## 2026-11-22 — Header các trang con hoà màu nền
- `.appHeader` (app.scss): bỏ bo góc dưới, bỏ đổ bóng/elevation, nền `$card` → `$bg` (trùng nền trang); vẫn cố định phía trên, ngoài ScrollView. Áp dụng cho mọi trang dùng `AppHeader` (trừ Trang chủ, Đăng nhập, Đăng ký). Chạy lại `npm run styles`.
- Kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx` (`translucent` của StatusBar), không liên quan.

## 2026-11-24 — Trang chủ chỉ hiện số đo ESP32 thật
- Bỏ fallback sang khung IoT giả lập (`iotPreview`) trong `usePlotIot`: khi ruộng chưa có số đo ESP32 thì không hiện số giả; chỉ dùng số đo thật (ESP32 hoặc dữ liệu giờ nếu có).
- Trang chủ giữ đủ 4 ô; pH đất và lượng mưa hiện "Chưa có thiết bị" vì ESP32 không đo (`HomeMetric` prop `noDevice`, file `HomeUI.tsx`).
- File: `DashboardScreen.tsx`, `IotPreviewContext.tsx`.
- Dữ liệu: gán `ESP32_NODE_01` vào ruộng `tam2` (bảng `esp32_device_bindings`) để API trả số đo cho ruộng này.
- Kiểm tra: eslint sạch; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`.
- Tồn tại: màn Dự báo (`ForecastDetailContent`, `ForecastListScreen`) vẫn dùng `IOT_PREVIEW_ENABLED`, chưa chỉnh.

## 2026-11-25 11:04 — Hiển thị đúng kết quả nghi ngờ khi quét bệnh
- Công việc: `uncertain_lesion` trước đây hiện "Chưa phát hiện dấu hiệu bệnh"; nay hiện cảnh báo "Có dấu hiệu bất thường, cần kiểm tra thêm" kèm thông điệp từ server. Kết quả không có `diagnosis` (xem lại từ lịch sử, API v1) và thẻ lịch sử không có vùng bệnh nay ghi "Chưa có kết luận bệnh".
- File: `src/features/diagnosis/scanHelpers.ts`, `AnalysisResult.tsx`, `HistoryScreen.tsx`.
- Kiểm tra: chạy `resultSummary` với 5 trạng thái đúng nội dung. Lint còn 6 lỗi + 1 cảnh báo như trước khi sửa. `tsc --noEmit` còn 7 lỗi ngoài phần sửa (`_layout.tsx` và các module chưa cài: expo-file-system, expo-print, expo-sharing, fflate). Chưa xem trên thiết bị.
- # Vấn đề còn tồn tại: backend không lưu `diagnosis.status` nên Lịch sử chưa phân biệt được lần quét nghi ngờ; cần đổi backend/database (phải xin phép). Cần `npm install` để hết lỗi thiếu module.

## 2026-11-30 — Design tokens Modern AgriTech và Bottom Navigation
- Công việc: Đổi bảng màu, thêm token spacing/bo góc/đổ bóng; chuẩn hoá chữ cho các style dùng chung (tiêu đề trang, section, card, nhãn, badge, KPI); nút/ô nhập chính cao 48, bo 12; thẻ bo 14–16, viền 1px, elevation 1. Tab Bar mới cao 62 (cộng safe area), nút Quét 50x50 nhô 12; vùng cuộn có Tab Bar chừa đáy 95. Đưa Tab Bar ra ngoài KeyboardAvoidingView ở Screen và FarmPage. Giữ nguyên logic điều hướng.
- Quyết định: Nhãn tab chưa chọn dùng #4B5563 (#9CA3AF quá nhạt cho chữ 11px); chữ trên nền cảnh báo dùng #92400E.
- File: `src/constants/theme.ts` (mới), `src/styles/app.scss`, `src/styles/generated/styles.ts`, `BottomNavigation.tsx`, `Screen.tsx`, `FarmUI.tsx`, `authTheme.ts`, `app/_layout.tsx`, `app/farms/_layout.tsx`, các file TSX/TS có mã màu cũ.
- Kiểm tra: `npm run check` còn 1 lỗi có sẵn (`translucent` ở `_layout.tsx`); lint 0 lỗi, 1 cảnh báo có sẵn; `node --test scripts/*.test.mjs` 58/61 đạt, 3 test HTTP cần chạy qua `backend/checks/mobile_http.py` (chưa chạy).
- # Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator. Cỡ chữ, padding và card lồng nhau trong style riêng của từng màn hình chưa chỉnh (giai đoạn tiếp theo). Màu biểu đồ báo cáo và file PDF giữ nguyên.

## 2026-11-30 — Thiết kế lại Trang chủ
- Công việc: Header gọn (bỏ lời chào), thẻ chọn ruộng ngang ảnh 64x64, 4 thao tác nhanh không khung, banner cảnh báo mảnh, lưới IoT 2x2 nền trắng với thanh 4px, banner dự báo 72 giờ. Giữ nguyên state, hook dữ liệu, điều hướng và testID.
- Thay đổi hiển thị: Badge "Trực tuyến" chỉ hiện khi số đo mới trong 5 phút, còn lại là "Ngoại tuyến" (API không có cờ trạng thái thiết bị). Nội dung cảnh báo chi tiết và mã ESP32 chuyển vào bảng cảm biến. Thẻ ruộng không còn hiện địa chỉ. Chấm đỏ ở chuông dựa trên cảnh báo của ruộng đang chọn, không phải số thông báo chưa đọc.
- File: `DashboardScreen.tsx`, `dashboard/components/HomeUI.tsx`, `app.scss`, `styles.ts`.
- Kiểm tra: `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 58/61, 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator.

## 2026-11-30 — Thiết kế lại Danh sách và Chi tiết dự báo
- Công việc: Header "Dự báo mùa vụ" kèm dòng tóm tắt; bỏ khung xám quanh nông trại; thẻ ruộng mới với 4 chỉ số trên một hàng. Chi tiết: hero viền theo mức nguy cơ có vòng tròn mức độ, ô số đo dùng chung với Trang chủ, khoảng cách 12px, khuyến nghị dạng checklist có nút "Mở Khám lúa AI".
- Sửa lỗi: Trang chi tiết trắng khi ruộng chưa có số đo ESP32; nay hiện trạng thái chờ.
- Nội dung: Không hiển thị tỷ lệ % nguy cơ vì không có dữ liệu xác suất; điểm mô hình (đường API) ghi là "điểm". Tên bệnh và mô tả vết đạo ôn theo `alert.disease` của cảnh báo. Bỏ ghi chú "mưa tích lũy 24 giờ" vì ESP32 không đo mưa.
- File: `ForecastListScreen.tsx`, `ForecastDetailContent.tsx`, `PreviewForecastDetail.tsx`, `ForecastDetailUI.tsx`, `riskLevel.ts` (mới), `AppHeader.tsx` (thêm `subtitle`), `app.scss`, `styles.ts`.
- Kiểm tra: `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 58/61, 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator. `PlotForecastScreen` và lịch sử dự báo chỉ hưởng style mới. `IOT_PREVIEW_ENABLED` vẫn bật.

## 2026-11-30 — Thiết kế lại Khám lúa AI và Báo cáo thống kê
- Khám lúa: khung ngắm cao 220 (viền nét đứt, 4 góc), 2 nút cao 46, 3 mẹo dạng pill cao 32, thẻ "Kết quả AI" có trạng thái chờ; kết quả có độ tin cậy và thanh mức độ, khung lưu ý vàng nhạt.
- Báo cáo: bộ lọc Ruộng/Kỳ trên 1 hàng; segmented control 4 chỉ số, 1 biểu đồ kèm trung bình/cao nhất/thấp nhất; thẻ AI và thẻ xem trước gọn lại (bỏ bản thu nhỏ trang giấy và danh sách giờ quét, vẫn còn trong bản xem 2 trang); nút Xuất PDF cố định trên Tab Bar.
- Ghi chú dữ liệu: nguồn báo cáo `preview` chỉ có số đo mới nhất là thật, các ngày trước được mô phỏng; thẻ quan trắc hiện cảnh báo này.
- File: `DiagnosisScreen.tsx`, `ScanUI.tsx`, `AnalysisResult.tsx`, `ReportsScreen.tsx`, `ReportCharts.tsx`, `reportModel.ts` (thêm hàm thống kê), `ProfileUI.tsx` (thêm `footer`), `scripts/reports.test.mjs`, `app.scss`, `styles.ts`.
- Kiểm tra: `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 59/62 (thêm 1 test mới đạt), 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator. Lịch sử quét và chi tiết lần quét dùng chung style nên đổi cỡ chữ/khoảng cách theo.

## 2026-11-30 — Nông trại, Đăng nhập/Đăng ký và Tài khoản
- Nông trại: chuẩn hoá cỡ chữ/khoảng đệm; dữ liệu mẫu demo đổi sang "Nông trại Hòa Khánh", "Ruộng bậc thang 01/02", "Vụ Đông Xuân 2026" (demo luôn ở ngày 25/90). Dữ liệu tài khoản thật không đổi.
- Thẻ mùa vụ: tag giống lúa (đọc từ `cultivation-profile`, thiếu thì ghi "Lúa"), trạng thái, ngày x/y và thanh tiến độ. Không có ngày kết thúc thì không vẽ thanh.
- Đăng nhập/Đăng ký/Quên mật khẩu: header #12332B cao 180 bo đáy 24 (logo, AEGIS, khẩu hiệu), form đặt trực tiếp trên nền, input 46, dòng chuyển trang 1 hàng; status bar chữ sáng khi đang ở các màn này.
- Tài khoản: thẻ định danh padding 16, gộp menu thành 1 danh sách, icon 36.
- File: `FarmScreens.tsx`, `FarmWorkspace.tsx`, `farms/client.ts` (thêm `riceVariety`, chỉ đọc), `seasonProgress.ts` (mới), `dashboard/mock.ts`, `AlertsScreen.tsx`, `AuthLayout.tsx`, `LoginScreen.tsx`, `RegisterScreen.tsx`, `ForgotPasswordScreen.tsx`, `ProfileScreen.tsx`, `app.scss`, `styles.ts`, `scripts/season-progress.test.mjs` (mới).
- Kiểm tra: `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 61/64, 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: Chưa kiểm tra trực quan trên thiết bị/emulator. Chi tiết ruộng gọi thêm 1 request hồ sơ cho mỗi mùa vụ. Thông báo, form thêm/sửa, hồ sơ cá nhân và lịch sử quét chủ yếu hưởng style chung.

## 2026-11-30 — Giới hạn 500 dòng mỗi file
- Kiểm tra: code viết tay TS/TSX/JS đều dưới 500 dòng (lớn nhất `FarmForms.tsx`, 217 dòng). Vượt giới hạn: `app.scss` (780) và `generated/styles.ts` (5725, tự sinh).
- Công việc: tách SCSS thành `_tokens` và 10 file theo tính năng; `build-styles.mjs` sinh mỗi file một module (1 style mỗi dòng), `styles.ts` chỉ gộp; build báo lỗi nếu trùng tên class.
- File: `src/styles/*.scss`, `src/styles/generated/*`, `scripts/build-styles.mjs`, `README.md`.
- Kiểm tra: 711 style trước và sau giống hệt nhau; file lớn nhất sau tách 131 dòng; `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 61/64, 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: nhiều file TSX có dòng rất dài nên số dòng thấp hơn so với khi format chuẩn; chưa đo được vì lệnh chạy Prettier tải ngoài bị chặn.

## 2026-11-30 — Format code bằng Prettier
- Công việc: thêm Prettier 3.6.2 (dev dependency), `.prettierrc.json`, `.prettierignore`, lệnh `npm run format`; format TS/TSX/JS/SCSS; tách thêm SCSS (`farmControls`, `scanHistory`, `forecastDetail`, `forecastHero`, `homeSheet`); file style tự sinh xuống dòng đầy đủ và tự chia phần.
- Dọn dẹp: từng xoá thử 5 file không dùng và 81 style, sau đó **khôi phục toàn bộ** theo yêu cầu; không xoá gì.
- Kiểm tra: 126 file code giữ nguyên cây cú pháp (đã gộp chữ JSX liền nhau); 711 style giống hệt; không file nào quá 500 dòng; Prettier check đạt; `npm run check` còn 1 lỗi có sẵn; lint còn 1 cảnh báo có sẵn; test 61/64, 3 test HTTP cần runner backend.
- # Vấn đề còn tồn tại: chưa kiểm tra trực quan trên thiết bị/emulator; chưa commit.

## 2026-12-01 — Sửa, kết thúc mùa vụ và chọn tên mùa vụ

- Công việc: Chọn tên mùa vụ từ danh sách 6 vụ (mùa cũ giữ được tên cũ); thêm sửa mùa vụ và kết thúc mùa vụ (có hộp xác nhận); chặn thêm mùa mới khi ruộng còn mùa chưa kết thúc (chặn cả ở Backend). Backend (theo yêu cầu): thêm `PUT /api/farm/seasons/<id>`, `POST /api/farm/seasons/<id>/end`, trả thêm `status`, `actual_end_date`. MySQL dùng cột có sẵn, không migration; SQLite thêm migration 9.
- Các file đã chỉnh sửa: `src/features/farms/{client.ts,seasonProgress.ts,FarmWorkspace.tsx,useFarmData.ts,FarmForms.tsx,FarmScreens.tsx,components/FarmUI.tsx}`, `src/app/farms/[farmId]/plots/[plotId]/seasons/[seasonId]/edit.tsx`, `src/styles/_farm.scss` và style sinh lại, `scripts/{season-progress,farm-http}.test.mjs`; `../backend/app/{farm.py,migrations.py,repositories/mysql.py,repositories/sqlite.py}`, `../backend/checks/{test_farm,test_farm_hierarchy,test_observability,test_mobile_filters,test_mysql_core}.py`.
- Kết quả kiểm tra: `npm run lint` 0 lỗi, 1 cảnh báo có sẵn; `tsc` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. `backend/checks/mobile_http.py` đạt 3/3. Test mùa vụ mới đạt trên SQLite và MySQL tạm. Bộ test Backend giữ nguyên 34 fail + 2 error có từ trước khi sửa.
- Vấn đề còn tồn tại: Chưa bấm thử giao diện mới trên thiết bị. Danh sách tên vụ chỉ ràng buộc ở app, Backend vẫn nhận tên tự do. Không mở lại được mùa đã kết thúc.

## 2026-12-01 — Gọn nút mùa vụ, khóa mùa đã kết thúc, xóa mùa, tên vụ dạng dropdown

- Công việc: Nút trên thẻ mùa vụ dạng nhỏ (mùa đang mở: Sửa, Kết thúc; mùa đã kết thúc: Xóa); Hủy/Lưu cùng một hàng; tên mùa vụ là ô đổ xuống, chọn xong thu lại. Mùa đã kết thúc không sửa được (app và Backend). Thêm `DELETE /api/farm/seasons/<id>` theo kiểu xóa mềm: ẩn khỏi app nông dân, giữ thiết bị/dự báo liên quan. MySQL migration 015 (cột `crop_cycles.deleted_at`), đã backup tại `D:/demoAEGIS/aegis-backups/truoc-migration-015` trước khi áp dụng; SQLite migration 10.
- Kết quả kiểm tra: lint 0 lỗi, 1 cảnh báo có sẵn; `tsc` còn 1 lỗi có sẵn; `mobile_http.py` 3/3; test MySQL tạm chỉ còn 1 lỗi cũ về dữ liệu ruộng. Toàn bộ test Backend trên SQLite còn 2 error do thiếu `FM02_PYTHON` và lỗi test lọc đã sửa (chạy lại đạt 6/6).
- Lưu ý: test pilot mặc định ghi vào MySQL đang cấu hình; khi chạy test đặt `AEGIS_STORAGE_BACKEND=sqlite`. Các lần chạy toàn bộ test ngày 30/11–01/12 đã tạo khoảng 70 pilot store trong database `aegis`, chưa dọn.
- # Vấn đề còn tồn tại: Chưa bấm thử các thao tác trên thiết bị. Ruộng từng có mùa vụ (kể cả đã xóa) không xóa được. Tài liệu API chưa cập nhật.

## 2026-12-01 — Gọn nút mùa vụ, khóa sửa và cho xóa mùa đã kết thúc, tên vụ dạng danh sách đổ xuống

- Công việc: Thẻ mùa vụ dùng nút nhỏ (mùa đang mở: Sửa, Kết thúc; mùa đã kết thúc: Xóa); form và hộp xác nhận xếp nút một hàng; tên mùa vụ là danh sách đổ xuống, chọn xong tự thu gọn. Backend: chặn sửa mùa đã kết thúc, thêm `DELETE /api/farm/seasons/<id>` (xóa mềm, giữ thiết bị và dữ liệu liên quan). Migration MySQL 015 (cột `crop_cycles.deleted_at`), SQLite migration 10.
- Các file đã chỉnh sửa: `src/features/farms/{client.ts,FarmWorkspace.tsx,FarmForms.tsx,FarmScreens.tsx,components/FarmUI.tsx}`, `src/styles/_farm.scss` và style sinh lại, `scripts/farm-http.test.mjs`; `../backend/database/mysql/015_season_soft_delete.sql`, `../backend/app/{farm.py,migrations.py,repositories/mysql.py,repositories/sqlite.py}`, các test trong `../backend/checks`.
- Kết quả kiểm tra: lint 0 lỗi, 1 cảnh báo có sẵn; `tsc` còn 1 lỗi có sẵn; `mobile_http.py` 3/3. Backend với `AEGIS_STORAGE_BACKEND=sqlite`: 422 test, còn 2 error do thiếu `FM02_PYTHON` (lỗi lọc test đã sửa và chạy lại 6/6). MySQL tạm: 57 test, 1 fail có sẵn ở dữ liệu ruộng.
- Vấn đề còn tồn tại: Chưa bấm thử trên thiết bị. Ruộng từng có mùa vụ (kể cả đã xóa) vẫn không xóa được. Chạy test backend mặc định sẽ ghi bảng `p_…` vào MySQL thật.

## 2026-12-01 — Xóa được dấu "/" khi nhập ngày mùa vụ

- Công việc: Ô ngày bắt đầu/kết thúc chỉ tự thêm "/" khi đang gõ; khi xóa thì xóa liên tiếp qua dấu "/".
- File đã chỉnh sửa: `src/features/farms/FarmForms.tsx`.
- Kết quả kiểm tra: Không chạy lint/typecheck theo yêu cầu người dùng.
- # Vấn đề còn tồn tại: Chưa thử trên thiết bị.

## 2026-12-01 — Thông báo dùng cảnh báo thật

- Công việc: Bỏ toàn bộ thông báo mẫu; màn Thông báo đọc `/api/alerts` (nguy cơ bệnh từ số đo IoT, ngưỡng, mất kết nối). Bấm thông báo thì đánh dấu đã đọc (lưu database) rồi mở trang chi tiết dự báo của ruộng. Chấm đỏ trên chuông theo số chưa đọc. Backend (đã được đồng ý): tạo cảnh báo `device_offline` khi thiết bị đã gán im lặng quá 5 phút, mỗi lần mất kết nối một cảnh báo; không migration.
- Các file đã chỉnh sửa: `../backend/app/{iot_alerts.py,alerts_api.py}`; `src/features/forecast-notifications/{client.ts,ForecastNotificationsScreen.tsx,NotificationCard.tsx,useUnreadAlerts.ts}`; `src/features/dashboard/DashboardScreen.tsx`.
- Kết quả kiểm tra: Không chạy test/lint/typecheck theo yêu cầu người dùng. Chỉ chạy thử câu SELECT thiết bị (chỉ đọc) và khởi động lại Backend.
- # Vấn đề còn tồn tại: Chưa thử trên thiết bị. Cảnh báo mất kết nối chỉ được tạo khi app tải thông báo, không gửi push. MQTT đang tắt.

## 2026-12-01 — Rút gọn trạng thái trống của trang Thông báo

- Công việc: Khi không có thông báo chỉ hiện biểu tượng chuông và "Chưa có thông báo"; ẩn dòng lưu ý khi danh sách trống.
- File đã chỉnh sửa: `src/features/forecast-notifications/ForecastNotificationsScreen.tsx`.
- Kết quả kiểm tra: Không chạy lint/typecheck theo yêu cầu người dùng.
- # Vấn đề còn tồn tại: Chưa thử trên thiết bị.

## 2026-12-01 — Build bản release và cài vào LDPlayer

- Công việc: Build APK release x86_64 và cài vào LDPlayer (`emulator-5554`), chạy không cần Expo Go/Metro; nối cổng 5000 bằng `adb reverse`. Dùng `GRADLE_USER_HOME=D:\dev-cache\gradle` và dọn output native cũ (`android/{build,app/build,app/.cxx}`, `node_modules/**/android/{build,.cxx}`) để hết lỗi đường dẫn quá 260 ký tự.
- Các file đã chỉnh sửa: `android/app/src/main/AndroidManifest.xml` (thêm `android:usesCleartextTraffic="true"`, đã được đồng ý; thư mục `android/` không được git theo dõi).
- Kết quả kiểm tra: `BUILD SUCCESSFUL`, cài `Success`, app mở tới Trang chủ; gọi `/health` từ LDPlayer trả HTTP 200. Không chạy lint/typecheck theo yêu cầu người dùng.
- # Vấn đề còn tồn tại: Chưa thử từng chức năng trên app. Chạy lại prebuild sẽ phải thêm lại thuộc tính cleartext. `scripts/run-android-emulator.ps1` vẫn dùng `.expo/gradle-home` nên có thể gặp lại lỗi đường dẫn dài.

## 2026-12-01 — Thu gọn trang Đăng nhập / Đăng ký

- Công việc: Đổi banner đầu trang thành thanh ngang (logo, tên và slogan, nút hỗ trợ); giảm khoảng cách tiêu đề, mô tả, ô nhập, nút gửi và phần cuối trang để vừa một màn hình. Trang Quên mật khẩu dùng chung bố cục nên cũng gọn theo.
- Các file đã chỉnh sửa: `src/features/auth/components/{AuthLayout,AuthField}.tsx`, `src/styles/_auth.scss`, `src/styles/generated/auth.ts` (tự sinh).
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx` (`translucent`). Không chạy lint.
- # Vấn đề còn tồn tại: Chưa xem trên thiết bị/LDPlayer. Khi mở bàn phím, hiện lỗi nhập liệu, màn hình quá thấp hoặc cỡ chữ hệ thống lớn thì vẫn có thể phải cuộn.

## 2026-12-01 — Xem thử trang Đăng nhập / Đăng ký bằng Expo Go (LDPlayer)

- Công việc: Chạy Metro bằng `NODE_OPTIONS=--dns-result-order=ipv4first npx expo start --go --localhost`, nối cổng 8081 và 5000 bằng `adb reverse`. Nếu thiếu tùy chọn IPv4, Metro chỉ nghe `::1` và Expo Go báo "Something went wrong".
- Các file đã chỉnh sửa: Không sửa code.
- Kết quả kiểm tra: Trên màn hình 540×960 (360×640dp), trang Đăng ký và Đăng nhập (kể cả khi có một dòng báo lỗi) hiển thị đủ trong một màn hình. Mục "Chưa xem trên thiết bị/LDPlayer" ở trên đã được kiểm tra.
- # Vấn đề còn tồn tại: Chưa thử khi mở bàn phím và chưa xem trang Quên mật khẩu.

## 2026-12-02 00:07 — Thiết kế lại trang Đăng nhập / Đăng ký theo ảnh mẫu

- Công việc: Nền trắng, đầu trang gồm nút quay lại, logo và tên app ở giữa, nút hỗ trợ; logo app mờ phía sau form; icon nằm bên trái ô nhập, ô nhập nền trắng hơi trong; nút gửi bo tròn có mũi tên; màu xanh đậm riêng cho nhóm trang xác thực. Trang Đăng ký còn 4 ô, bỏ dòng gợi ý độ dài mật khẩu (vẫn báo lỗi khi nhập sai). Trang Quên mật khẩu dùng chung bố cục nên đổi theo. Tách style quên/đổi mật khẩu sang file riêng.
- Các file đã chỉnh sửa: `src/features/auth/{authTheme.ts,RegisterScreen.tsx,ForgotPasswordScreen.tsx}`; `src/features/auth/components/{AuthLayout,AuthField}.tsx`; `src/styles/{_auth.scss,_authPassword.scss,app.scss}`; `src/styles/generated/` (tự sinh).
- Kết quả kiểm tra: `npm run styles` OK; Prettier OK cho các file xác thực. Không chạy lint/typecheck theo yêu cầu người dùng.
- # Vấn đề còn tồn tại: Chưa xem trên thiết bị/LDPlayer.

## 2026-12-02 — Nền ảnh ruộng lúa đầu trang

- Công việc: Thêm ảnh ruộng lúa (có sẵn) làm mờ dần ở đầu các trang ngoài nhóm dùng `AuthLayout`; header `AppHeader` chuyển sang nền trong suốt. Không cài thêm thư viện (dùng `experimental_backgroundImage`). Không áp dụng cho bảng trượt và trang xem trước báo cáo.
- Các file đã chỉnh sửa: `src/components/PageBackdrop.tsx` (mới), `src/components/Screen.tsx`, `ScanUI.tsx`, `FarmUI.tsx`, `ForecastListScreen.tsx`, `ForecastDetailUI.tsx`, `ForecastNotificationsScreen.tsx`, `ProfileUI.tsx`, `DashboardScreen.tsx`, `src/styles/{_base,_navigation}.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trên LDPlayer (Expo Go): Trang chủ, Nông trại, Dự báo, Tài khoản.
- # Vấn đề còn tồn tại: Chưa xem các trang con, nhóm Quét/Lịch sử, Thông báo và iOS. `FarmUI.tsx` vượt 500 dòng (507 trước thay đổi, 509 sau).

## 2026-12-02 — Thu gọn trang Tài khoản

- Công việc: Bỏ dòng "Thông tin cá nhân" (vẫn mở được bằng thẻ người dùng) và dòng "Ngôn ngữ"; gộp "Hỗ trợ / góp ý" và "Về AEGIS" thành "Hỗ trợ & giới thiệu" với một bảng chung. Nút "?" trên tiêu đề mở cùng bảng này.
- Các file đã chỉnh sửa: `src/features/profile/ProfileScreen.tsx`, `src/styles/_profile.scss`, `src/styles/generated/profile2.ts` (tự sinh).
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trang và bảng gộp trên LDPlayer (Expo Go).
- # Vấn đề còn tồn tại: Không.

## 2026-12-02 — Cân đối lại bố cục trang Tài khoản

- Công việc: Thẻ người dùng chuyển sang bố cục căn giữa (ảnh có viền, tên, email, nút "Xem hồ sơ"/"Đăng nhập"); thêm mô tả cho "Đổi mật khẩu"; biểu tượng menu màu xanh (áp dụng cả menu ở trang Chỉnh sửa hồ sơ vì dùng chung `ProfileSetting`); nút Đăng xuất có biểu tượng và nền đỏ nhạt (style nút `danger` dùng chung).
- Các file đã chỉnh sửa: `src/features/profile/{ProfileScreen.tsx,components/ProfileUI.tsx}`, `src/styles/_profile.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trang Tài khoản trên LDPlayer: vừa một màn hình 360×640dp.
- # Vấn đề còn tồn tại: Chưa xem trạng thái chưa đăng nhập và trang Chỉnh sửa hồ sơ.

## 2026-12-02 — Bỏ khung xanh của thẻ người dùng

- Công việc: Bỏ nền xanh đậm sau thẻ người dùng ở trang Tài khoản; ảnh, tên, email nằm trên nền ruộng lúa với chữ đậm màu; nút "Xem hồ sơ" nền trắng chữ xanh.
- Các file đã chỉnh sửa: `src/features/profile/ProfileScreen.tsx`, `src/styles/_profile.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: Chưa xem trạng thái chưa đăng nhập và khi dùng ảnh đại diện thật.

## 2026-12-02 — Biểu tượng đặc, đường kẻ và khung menu trang Tài khoản

- Công việc: Biểu tượng menu chuyển sang Ionicons dạng đặc màu đen; đường kẻ ngăn dòng chỉ nằm dưới phần chữ; đẩy khung menu lên và tăng chiều cao dòng 54 → 60. `ProfileSetting` dùng chung nên menu đổi ảnh ở trang Chỉnh sửa hồ sơ cũng đổi theo.
- Các file đã chỉnh sửa: `src/features/profile/{ProfileScreen.tsx,components/ProfileUI.tsx}`, `src/styles/_profile.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` (sau khi đổi biểu tượng) còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trên LDPlayer. Sau khi đổi bộ biểu tượng phải chạy lại Metro với `--clear` vì app còn dùng bản cũ.
- # Vấn đề còn tồn tại: Chưa xem trang Chỉnh sửa hồ sơ.

## 2026-12-02 — Nút "Đăng nhập với Google" (chỉ giao diện)

- Công việc: Gắn nút Google có sẵn vào trang Đăng nhập; đổi chữ thành "Đăng nhập với Google"; bấm vào hiện "Tính năng chưa phát triển.". Chỉnh bo góc nút và khoảng cách dòng "hoặc". Chưa kết nối Google/Backend.
- Các file đã chỉnh sửa: `src/features/auth/{LoginScreen.tsx,authActions.ts,components/GoogleLoginButton.tsx}`, `src/styles/_auth.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trên LDPlayer: vừa một màn hình, bấm nút hiện đúng thông báo.
- # Vấn đề còn tồn tại: Đăng nhập Google chưa được phát triển.

## 2026-12-02 — Thay logo Google nhiều màu

- Công việc: Thay biểu tượng một màu trên nút Google bằng logo người dùng cung cấp. File gốc `logo-google.png` có ô caro vẽ thẳng vào ảnh nên tạo bản tách nền `logo-google-cutout.png` (96×96, cắt sát logo); giữ nguyên file gốc.
- Các file đã chỉnh sửa: `src/features/auth/components/GoogleLoginButton.tsx`, `src/styles/_auth.scss` và style sinh lại, `assets/icons/logo-google-cutout.png` (mới).
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: `logo-google.png` không được app sử dụng.

## 2026-12-02 — Bảng màu mới cho Đăng nhập, Đăng ký, Quên mật khẩu

- Công việc: Áp dụng Hướng 1 (AgriTech) có điều chỉnh: nền `#f8faf9`, tiêu đề `#162b22`, nội dung/nhãn `#2c3e35`, chữ phụ và placeholder `#52665c`, liên kết `#15803d`, nút chính `#195e3e` với chữ `#f8faf9`. "Quên mật khẩu?" chuyển sang màu liên kết. Chưa áp dụng cho phần còn lại của app và trang Đổi mật khẩu.
- Các file đã chỉnh sửa: `src/features/auth/{authTheme.ts,LoginScreen.tsx,components/AuthLayout.tsx}`, `src/styles/{_tokens,_auth,_authPassword}.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã xem 3 trang trên LDPlayer.
- # Vấn đề còn tồn tại: Chưa xem trạng thái đã gửi yêu cầu ở trang Quên mật khẩu.

## 2026-12-02 — Cố định logo nền ở 3 trang đăng nhập

- Công việc: Logo mờ trước đây canh giữa theo form nên lệch giữa Đăng nhập, Đăng ký, Quên mật khẩu. Chuyển ra ngoài `ScrollView`, đặt theo chiều cao cửa sổ (tâm ở 47%), không đổi vị trí khi cuộn.
- Các file đã chỉnh sửa: `src/features/auth/components/AuthLayout.tsx`, `src/styles/_auth.scss` và style sinh lại.
- Kết quả kiểm tra: `npm run styles` OK; `tsc --noEmit` còn 1 lỗi có sẵn ở `src/app/_layout.tsx`. Không chạy lint. Đã so ảnh chụp 3 trang trên LDPlayer: cùng vị trí.
- # Vấn đề còn tồn tại: Chưa thử khi mở bàn phím.

## 2026-12-02 — Thông báo cho cảnh báo IoT và trạng thái kết nối

- Công việc: (Backend, người dùng yêu cầu) Mọi mức cảnh báo vi khí hậu trên Trang chủ đều ghi vào Thông báo; mức `warning` (đốm nâu, độ ẩm cao) là `info`, không gửi push. Thêm thông báo "Thiết bị IoT đã kết nối lại" (ghi bù "mất kết nối" nếu chưa có). Mobile dùng biểu tượng `wifi`/`wifi-off`; Web admin thêm tên loại mới.
- Các file đã chỉnh sửa: `../backend/app/{iot_alerts.py,iot_mqtt.py,repositories/mysql.py}`, `../backend/database/mysql/016_device_online_alert.sql` (mới), `src/features/forecast-notifications/{client.ts,NotificationCard.tsx}`, `../web_admin/src/features/alerts/pages/AlertPages.tsx`, `../docs/IOT_DEVICES_ALERTS_PUSH.md`.
- Kết quả kiểm tra: Kiểm tra cú pháp/import Python OK; thử `raise_reconnect_alerts` bằng con trỏ giả 5/5 trường hợp đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`. Không chạy bộ test Backend, lint hay build web admin.
- # Vấn đề còn tồn tại: CHƯA chạy migration 016 (Backend trên nhánh này sẽ không khởi động cho tới khi chạy). Chưa sửa test: `backend/checks/test_mysql_core.py` còn mong đốm nâu không tạo cảnh báo và danh sách migration đến 15. Chưa thử với MySQL thật/thiết bị. `iot_mqtt.py` vượt 500 dòng từ trước.

## 2026-12-02 — Thông báo là phần chung của hệ thống

- Công việc: Bỏ dòng "DỰ BÁO IOT" trên tiêu đề trang Thông báo; đổi "Thông báo dự báo IoT" thành "Thông báo"; ở trang này thanh điều hướng sáng tab Trang chủ thay vì Dự báo.
- Các file đã chỉnh sửa: `src/features/forecast-notifications/ForecastNotificationsScreen.tsx`, `src/components/BottomNavigation.tsx`.
- Kết quả kiểm tra: `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`. Không chạy lint.
- # Vấn đề còn tồn tại: Chưa xem trên thiết bị.
- Bổ sung: Đã xem trang Thông báo trên LDPlayer: không còn "DỰ BÁO IOT", tab Trang chủ sáng, biểu tượng mất kết nối là `wifi-off`. Migration 016 vẫn `pending`.

## 2026-12-02 — Lọc thông báo theo ngày, tên nông trại/ruộng, áp dụng migration 016

- Công việc: Nút trên tiêu đề trang Thông báo mở lịch chọn ngày (tự làm, không thêm thư viện); API `GET /api/alerts` nhận `from`/`to` và trả `farm_name`; thẻ thông báo có dòng "Nông trại · Ruộng". Sao lưu MySQL (`backend/database/backups/before-016.sql`, không đưa lên git) rồi chạy migration 016. Khởi động lại Backend và `tools/aegis_iot_listener.py`.
- Các file đã chỉnh sửa: `../backend/app/alerts_api.py`, `src/features/forecast-notifications/{ForecastNotificationsScreen,NotificationCard,DateFilterSheet}.tsx`, `src/features/forecast-notifications/{client,dateFilter}.ts`, `src/styles/_notifications.scss` và style sinh lại, `../backend/checks/test_mysql_core.py`, `../docs/IOT_DEVICES_ALERTS_PUSH.md`.
- Kết quả kiểm tra: 6 test cảnh báo trên MySQL native (database tạm) đạt; 20 test `test_iot_mqtt.py` (SQLite) đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`. Đã xem trên Expo Go: tên nông trại/ruộng, lịch, lọc ngày 01/12. Không chạy lint; chưa chạy `MySQLUpgradeTests` (cần Docker, đang tắt) và toàn bộ test còn lại.
- # Vấn đề còn tồn tại: Thiết bị IoT đang tạm tắt nên chưa thử thông báo kết nối lại và đốm nâu bằng thiết bị thật.

## 2026-12-02 — Build và cài bản release vào LDPlayer

- Công việc: Build APK release x86_64 từ nhánh `nvn/fix-loi-thong-bao-iot` (commit `9c790cd`) bằng `GRADLE_USER_HOME=D:\dev-cache\gradle`, TEMP trên ổ D; cài `adb install -r` vào `emulator-5554`, nối `adb reverse tcp:5000`.
- Các file đã chỉnh sửa: Không sửa code (chỉ build; thư mục `android/` không được git theo dõi).
- Kết quả kiểm tra: `BUILD SUCCESSFUL in 9m 31s`; cài `Success`; app mở được tới Trang chủ (chế độ chưa đăng nhập).
- # Vấn đề còn tồn tại: Chưa đăng nhập để xem Thông báo trên bản release.

## 2026-12-02 — Mục "Từ quản trị viên" trong màn Thông báo
- Công việc: màn Thông báo hiện thêm mục thông báo do admin gửi (dữ liệu thật từ `GET /api/notifications`): tải/rỗng/lỗi + thử lại, chạm để mở rộng và tự đánh dấu đã đọc (`POST /api/notifications/<id>/read`), nút "Đọc tất cả" (`POST /read-all`). Không có dữ liệu mẫu cho mục này. Không có push trên thiết bị.
- File: `src/features/forecast-notifications/adminClient.ts` (mới), `AdminMessages.tsx` (mới), `ForecastNotificationsScreen.tsx` (gắn component).
- Kiểm tra: `tsc --noEmit` chỉ còn lỗi có sẵn ở `_layout.tsx`; eslint thư mục này 0 lỗi, 1 cảnh báo có sẵn (useMemo). Chưa chạy trên thiết bị/emulator.
- # Vấn đề còn tồn tại: cần backend mới chạy (đã có route) và khởi động lại; chưa có push đẩy lên máy (Giai đoạn D).

## 2026-12-02 — Gộp thông báo quản trị vào danh sách "Mới nhất"
- Công việc: thông báo do admin gửi không còn là mục riêng phía trên; nằm chung danh sách với cảnh báo, xếp theo thời gian mới nhất, dùng chung tab Tất cả / Chưa đọc, lọc ngày và "Đọc tất cả". Thẻ quản trị nổi bật hơn (nền xanh nhạt, viền trái đậm, icon chuông nền xanh, nhãn "QUẢN TRỊ VIÊN" + loại). Chấm chưa đọc ở thanh dưới tính cả thông báo quản trị chưa đọc.
- File: `AdminNoticeCard.tsx`, `useAdminMessages.ts` (mới); `ForecastNotificationsScreen.tsx`, `useUnreadAlerts.ts` (sửa); `AdminMessages.tsx` (xoá).
- Kiểm tra: `tsc --noEmit` chỉ còn lỗi có sẵn ở `_layout.tsx`; eslint thư mục này sạch. Chưa kiểm tra lại trên máy ảo sau khi sửa.
- # Vấn đề còn tồn tại: chưa có phân trang (tải 50 thông báo quản trị gần nhất).

## 2026-12-02 — Cố định hai tab thông báo, bỏ nền nút trên header
- Công việc: hai nút "Tất cả" / "Chưa đọc" của màn Thông báo cố định dưới header (ngoài ScrollView), nền mờ nhẹ (trắng 70%, nút chọn xanh đen 90%). Các nút thao tác trên header (`appHeaderBack`, `appHeaderIconButton`) bỏ nền, chỉ còn biểu tượng; nút avatar giữ nguyên. Nút lịch sử quét ở màn Quét dùng chung style nên cũng bỏ nền.
- File: `ForecastNotificationsScreen.tsx`, `src/styles/_navigation.scss`, `src/styles/generated/navigation.ts` (chạy `npm run styles`).
- Kiểm tra: xem trên LDPlayer (Expo Go) sau khi khởi động lại; `tsc --noEmit` chỉ còn lỗi có sẵn ở `_layout.tsx`; eslint thư mục thông báo sạch.
- # Vấn đề còn tồn tại: chấm đỏ báo lọc ngày vẫn có viền trắng, chưa chụp khi đang lọc ngày.

## 2026-12-03 00:21 — Báo cáo ruộng lấy dữ liệu thật từ máy chủ (FAR-14)

- Công việc: Thêm API chỉ đọc `GET /api/farm/plots/{id}/report` (không đổi database; Backend đã được đồng ý) và nối màn hình Báo cáo, bản xem trước, PDF vào API đó; bỏ dữ liệu minh họa, pH đất, lượng mưa. Ảnh chẩn đoán ghi rõ là tính cả tài khoản; độ ướt lá và dự báo nguy cơ ghi chưa có dữ liệu. Chưa đăng nhập thì hiện lời mời đăng nhập.
- Các file đã chỉnh sửa: `../backend/app/{plot_report.py (mới),farm.py,repositories/mysql.py,repositories/sqlite.py}`, `../backend/checks/{test_plot_report.py (mới),test_mysql_core.py}`, `../backend/docs/{API.md,FARM_HIERARCHY.md}`, `../docs/API_REFERENCE.md` (sinh lại), `src/features/reports/`, `scripts/reports.test.mjs`.
- Kết quả kiểm tra: `test_plot_report.py` 6/6 (SQLite); `MySQLCoreTests` 44/44 (MySQL tạm). Toàn bộ test Backend trên SQLite: 436 test, 2 lỗi `FM02_PYTHON` có sẵn, 1 test giới hạn truy cập (`test_deploy`) trượt một lần rồi đạt khi chạy riêng 3 lần. `reports.test.mjs` 9/9 với bản giả của `fflate`. `tsc` và `eslint` còn lỗi do máy thiếu gói (`fflate`, `expo-print`, `expo-sharing`, `expo-file-system`) và 1 lỗi có sẵn ở `_layout.tsx`.
- # Vấn đề còn tồn tại: Chưa kiểm với `fflate`/`expo-print` thật, chưa chạy trên thiết bị, chưa tạo thử file PDF, chưa chạy bộ test hybrid trên nhánh này. Ảnh chẩn đoán chưa gắn với ruộng. Còn style `reportRisk*` không dùng. Prettier chưa cài nên chưa format tự động.

## 2026-12-03 00:27 — Kiểm báo cáo ruộng với thư viện thật

- Công việc: Chạy `npm ci` (806 gói theo `package-lock.json`); sửa test workbook đọc sai tiếng Việt khi dùng `fflate` thật; format 3 file báo cáo bằng Prettier; lấy báo cáo từ Backend SQLite tạm qua HTTP rồi in thử PDF bằng Edge.
- Các file đã chỉnh sửa: `scripts/reports.test.mjs`, `src/features/reports/{ReportsScreen.tsx,reportDocument.ts,components/ReportDocumentPreview.tsx}`.
- Kết quả kiểm tra: `reports.test.mjs` 9/9; `eslint` và `prettier --check` phần báo cáo đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; `expo export --platform android` thành công; test client qua `backend/checks/mobile_http.py` 3/3; PDF in bằng Edge đúng 2 trang A4 (cả trường hợp 90 ngày, 50 cảnh báo); file xlsx mở được dạng zip, XML hợp lệ.
- # Vấn đề còn tồn tại: Chưa chạy trên điện thoại/máy ảo, chưa tạo PDF bằng `expo-print` thật (bộ in Android có thể dàn trang khác Edge). Chưa chạy test hybrid trên nhánh này. Chưa chạy `followup-http.test.mjs` (cần bộ chạy riêng, không liên quan báo cáo).

## 2026-12-03 00:39 — Màn chi tiết dự báo: cảnh báo hiện tại và dự báo của model (việc 3, TC-FC-03)

- Công việc: Màn chi tiết vẫn hiện cảnh báo vi khí hậu ESP32 nhưng bỏ cách gọi "72 giờ tới" (chỉ suy từ số đo mới nhất) và lời khuyên về pH đất; thêm khối "Dự báo của model (dữ liệu mô phỏng)" có điểm chưa hiệu chuẩn, ghi chú hỗ trợ quyết định, nút cập nhật và lịch sử. Khối tự ẩn khi `/mobile/capabilities` báo Backend không có dịch vụ dự báo. Không đổi Backend.
- Các file đã chỉnh sửa: `src/features/prediction/{PreviewForecastDetail,ForecastDetailContent}.tsx`, `src/features/prediction/modelForecast.ts` (mới), `src/features/prediction/components/{ModelForecastCard,ForecastHistoryList}.tsx` (mới), `scripts/forecast-model.test.mjs` (mới).
- Kết quả kiểm tra: `forecast-model.test.mjs` đạt (trong 70 test, 67 đạt; 3 test HTTP cần bộ chạy riêng, `mobile_http.py` chạy 2 file trong số đó đạt 3/3); `eslint` phần dự báo đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; `expo export --platform android` thành công. Chạy code app với Backend pilot và model FM-02 thật: Backend thường thì khối ẩn, pilot cho điểm sau khi cập nhật.
- # Vấn đề còn tồn tại: CHƯA xem giao diện trên thiết bị. Dự báo chỉ chạy với Backend pilot và dữ liệu mô phỏng. Danh sách dự báo chưa hiện kết quả model; nút ở Trang chủ vẫn ghi "72 giờ tới"; khối mới chưa có đánh dấu đã đọc cảnh báo; màn dự báo theo API cũ và dữ liệu preview trong `iotPreview.ts` không còn dùng nhưng chưa xóa.

## 2026-12-03 01:00 — Nhãn độ tin cậy thấp trên kết quả chẩn đoán (TC-DET-04)

- Công việc: Thẻ kết quả hiện nhãn `confidence_label` do backend trả khi `confidence_level` là `low`, kèm một dòng tiếng Việt nhắc ra ruộng kiểm tra; trình đọc màn hình cũng đọc nhãn. Nhãn đi theo vùng có độ tin cậy cao nhất của mỗi bệnh. App không tự so ngưỡng.
- Các file đã chỉnh sửa: `src/features/diagnosis/{AnalysisResult.tsx,scanHelpers.ts}`, `src/types/domain.ts`, `scripts/scan.test.mjs`.
- Kết quả kiểm tra: `node --test scripts/*.test.mjs` 63/66 đạt, 3 test HTTP cần bộ chạy riêng; `backend/checks/mobile_http.py` đạt 3/3 (gồm 2 trong 3 test đó). `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`. ESLint còn 1 lỗi có sẵn (`Buffer` ở `scan.test.mjs`). `expo export --platform android` thành công.
- # Vấn đề còn tồn tại: Chưa xem trên điện thoại hay máy ảo, nên TC-DET-04 chưa ghi là đạt. Chưa chạy test HTTP của follow-up.

## 2026-12-03 01:20 — Ngừng sử dụng ruộng (TC-FARM-03)

- Công việc: Màn Sửa ruộng có nút "Ngừng sử dụng ruộng" / "Dùng lại ruộng". Ruộng ngừng sử dụng ghi "Ngừng sử dụng" trong danh sách, ẩn nút thêm mùa vụ, vẫn giữ lịch sử mùa vụ. Backend (đã được Nhân giao làm cả Backend và Mobile): `POST /api/farm/plots/{id}/deactivate` và `/activate`, ruộng trả thêm `status`; còn mùa vụ chưa kết thúc thì không ngừng được (409 `season_still_open`); ruộng ngừng sử dụng không thêm được mùa vụ (409 `plot_inactive`).
- Các file đã chỉnh sửa: `src/features/farms/{client.ts,FarmWorkspace.tsx,FarmForms.tsx,FarmScreens.tsx}`; backend: `app/farm.py`, `app/migrations.py`, `app/repositories/{mysql,sqlite}.py`, `checks/test_plot_state.py` (mới), `checks/test_mysql_core.py`, `checks/test_farm_hierarchy.py`, `checks/test_observability.py`, `docs/FARM_HIERARCHY.md`, `../docs/API_REFERENCE.md`.
- Kết quả kiểm tra: Backend SQLite 432 test đạt (201 bỏ qua); `test_mysql_core` trên MySQL tạm 45/45 đạt. Mobile: `node --test scripts/*.test.mjs` 62/65 đạt, 3 test HTTP cần bộ chạy riêng; `mobile_http.py` 3/3 đạt. `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; ESLint và Prettier thư mục `farms` đạt; `expo export --platform android` thành công.
- # Vấn đề còn tồn tại: Chưa xem trên điện thoại hay máy ảo. Thiết bị IoT đã gắn vào ruộng ngừng sử dụng vẫn gửi số đo và tạo cảnh báo. Màn chọn ruộng ở Trang chủ, Báo cáo, Dự báo vẫn liệt kê ruộng ngừng sử dụng.

## 2026-12-03 01:30 — Tìm và lọc lịch sử quét (FAR-13)

- Công việc: Màn Lịch sử quét có hàng nút lọc (Tất cả, Đạo ôn lá, Đốm nâu, Khô vằn, Chưa có kết luận) và nút lịch trên tiêu đề để lọc theo ngày (dùng lại lịch của trang Thông báo, thêm tham số `title`). Không có kết quả thì hiện "Không có lần quét phù hợp" và nút bỏ lọc. Backend (Nhân giao làm cả Backend và Mobile): `GET /api/disease/analyses` nhận `disease`, `result`, `from`, `to`; giá trị sai trả 400 `invalid_filter`.
- Các file đã chỉnh sửa: `src/features/diagnosis/HistoryScreen.tsx`, `src/features/forecast-notifications/DateFilterSheet.tsx`, `src/services/api.ts`, `src/types/domain.ts`, `src/styles/_scanHistory.scss` và `generated/scanHistory.ts`; backend: `app/routes.py`, `app/storage.py`, `app/repositories/{mysql,sqlite}.py`, `checks/test_history_filters.py` (mới), `checks/test_mysql_core.py`, `docs/API.md`.
- Kết quả kiểm tra: `test_history_filters` 2/2 và `test_mysql_core` trên MySQL tạm 45/45 đạt. Mobile: `node --test scripts/*.test.mjs` 62/65 đạt, 3 test HTTP cần bộ chạy riêng; `mobile_http.py` 3/3 đạt. `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; ESLint và Prettier các file đã sửa đạt; `expo export --platform android` thành công.
- # Vấn đề còn tồn tại: Chưa xem trên điện thoại hay máy ảo. Không có ô tìm kiếm chữ tự do: bản ghi chỉ có tên bệnh và ngày, nên tìm theo hai thứ đó. Lọc theo một ngày, chưa lọc theo khoảng nhiều ngày.

## 2026-12-03 — Lưu hồ sơ nông dân trên máy chủ

- Công việc: (Backend + Mobile, việc 10 trong bảng 17 việc) Thêm `GET`/`PUT /api/auth/profile` lưu họ tên và số điện thoại vào `users.full_name`/`users.phone` (MySQL có sẵn cột; SQLite thêm ở migration 12). Mobile đọc/lưu hồ sơ qua API khi đã đăng nhập, giữ bản sao trên máy để xem khi mất mạng; hồ sơ cũ chỉ có trên máy được gửi lên máy chủ một lần. Ảnh đại diện vẫn chỉ lưu trên điện thoại. Token bị từ chối thì đăng xuất như các màn khác.
- Các file đã chỉnh sửa: `src/features/profile/{profileModel.ts,profileStorage.ts,ProfileContext.tsx,EditProfileScreen.tsx}`, `scripts/profile.test.mjs`, `../backend/app/{auth.py,migrations.py,repositories/sqlite.py,repositories/mysql.py}`, `../backend/checks/{test_profile.py (mới),test_mysql_core.py,test_farm_hierarchy.py,test_observability.py}`, `../backend/docs/API.md`, `../docs/API_REFERENCE.md` (sinh lại).
- Kết quả kiểm tra: `profile.test.mjs` 9/9; toàn bộ `node --test` 68 test, 65 đạt, 3 test HTTP cần bộ chạy riêng và `backend/checks/mobile_http.py` 3/3 đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; `eslint` thư mục hồ sơ sạch; Prettier đạt; `expo export --platform android` thành công. Backend: `test_profile.py` 2/2, `test_mysql_core` 45/45 (MySQL tạm).
- # Vấn đề còn tồn tại: Chưa thử trên điện thoại. SQLite migration 12 bỏ qua số 11 vì nhánh `nvn/plot-deactivate` đã dùng; merge hai nhánh phải gộp tay tập version trong `test_farm_hierarchy.py`/`test_observability.py`. Web admin chưa cho sửa số điện thoại của nông dân.

## 2026-12-02 — Thông báo IoT không dẫn tới trang chi tiết dự báo
- Công việc: chạm vào thông báo IoT (`device_online`, `device_offline`) chỉ đánh dấu đã đọc, không mở trang chi tiết dự báo của ruộng nữa. Các thông báo khác (môi trường, bệnh, rủi ro cao) giữ nguyên hành vi mở dự báo.
- File: `src/features/forecast-notifications/ForecastNotificationsScreen.tsx` (hàm `openAlert`).
- Kiểm tra: `tsc --noEmit` chỉ còn lỗi có sẵn ở `_layout.tsx`; eslint thư mục này sạch. Chưa chạm thử trên máy ảo.
- # Vấn đề còn tồn tại: không.

## 2026-12-02 — Trang chủ tự chuyển sang Ngoại tuyến khi ruộng không còn nhận số đo
- Công việc: nhãn "Trực tuyến/Ngoại tuyến" ở Trang chủ trước đây tính bằng `new Date()` lúc vẽ màn hình, nên khi ruộng không còn nhận số đo mới (ví dụ thiết bị đã chuyển sang ruộng khác) màn hình không vẽ lại và nhãn đứng yên ở "Trực tuyến". Nay có đồng hồ tự chạy mỗi 15 giây nên quá ngưỡng 5 phút sẽ tự chuyển sang Ngoại tuyến.
- File: `src/features/dashboard/DashboardScreen.tsx`.
- Kiểm tra: `tsc --noEmit` chỉ còn lỗi có sẵn ở `_layout.tsx`; eslint thư mục dashboard sạch. Đã xem trên LDPlayer: tam2 hiện "Ngoại tuyến · 15:59" sau khi mở lại app. Chưa quan sát lúc tự chuyển từ Trực tuyến sang Ngoại tuyến mà không tải lại.
- # Vấn đề còn tồn tại: số đo cũ và banner "Cảnh báo sớm" vẫn hiện khi ruộng ngoại tuyến (chưa chỉnh, chờ quyết định).

## 2026-12-03 — Thông báo đẩy trên mobile và push khi thiết bị mất kết nối (việc 6, 7)

- Công việc: Cài `expo-notifications`, `expo-device` (`npx expo install`, người dùng cho phép). App xin quyền và gửi Expo push token lên `POST /api/notifications/push-tokens` sau khi đăng nhập, gỡ bằng `DELETE` trước khi đăng xuất (token của đúng phiên đã đăng ký), chạm thông báo có `alert_id` thì mở màn Thông báo; Android dùng kênh `default` mức HIGH. Bỏ qua đăng ký khi chạy máy ảo, Expo Go Android, hoặc chưa có `projectId` của Expo. Backend (người dùng yêu cầu việc 7): mỗi lượt `deliver_push.py` quét thiết bị im lặng, ghi `device_offline` và xếp push "Thiết bị IoT mất kết nối" nếu đợt im lặng chưa quá 24 giờ; không đổi database.
- Các file đã chỉnh sửa: `package.json`, `package-lock.json`, `app.json` (plugin `expo-notifications`), `src/features/push/{pushModel.ts,pushClient.ts,PushNotifications.tsx}` (mới), `src/app/_layout.tsx`, `src/state/AuthContext.tsx`, `scripts/push.test.mjs` (mới), `../backend/app/iot_alerts.py`, `../backend/database/deliver_push.py`, `../backend/checks/test_mysql_core.py`, `../docs/IOT_DEVICES_ALERTS_PUSH.md`.
- Kết quả kiểm tra: `push.test.mjs` 6/6; `node --test scripts/*.test.mjs` 75/78, 3 test HTTP cần `backend/checks/mobile_http.py` như trước; `eslint` và `prettier --check` phần sửa đạt; `tsc --noEmit` còn 1 lỗi có sẵn ở `_layout.tsx`; `expo export --platform android --clear` thành công. Backend: `test_mysql_core` 47/47 trên MySQL tạm (gồm `test_push_worker_sweep_pushes_a_fresh_outage_once` mới); toàn bộ test SQLite 444 test, OK (209 skipped).
- # Vấn đề còn tồn tại: Chưa có `projectId` (chưa chạy `eas init`) và chưa có credential FCM, nên app hiện chưa đăng ký push trên máy thật nào. Chưa thử trên điện thoại, chưa nhận được push thật. Expo Go trên Android không nhận push từ xa; cần development build. Thiết bị im lặng bị phát hiện trễ tối đa một chu kỳ `--poll` và chỉ khi tiến trình gửi push đang chạy.

## 2026-12-03 — Gộp develop vào nhánh thiết kế lại trang IoT

- Công việc: xử lý xung đột với phần push thiết bị mất kết nối. Cảnh báo cho ruộng mà thiết bị đã rời đi nay cũng gửi push (người dùng chọn); lượt quét push duyệt cả chủ ruộng chỉ còn ruộng vừa nhận số đo trong 24 giờ.
- Các file đã chỉnh sửa: `../backend/app/iot_alerts.py`, `../docs/IOT_DEVICES_ALERTS_PUSH.md`, `progress.md`.
- Kết quả kiểm tra: chỉ kiểm tra cú pháp `iot_alerts.py`; chưa chạy test, lint, typecheck.
- # Vấn đề còn tồn tại: chưa thử push cho cảnh báo rời ruộng.

## 2026-12-04 — Sửa lỗi TypeScript ở `_layout.tsx` (A5)

- Công việc: bỏ hai prop `translucent` và `backgroundColor` của `StatusBar`, vì `StatusBarProps` của `expo-status-bar` 57 không còn khai báo chúng. Nhánh `nvn/sua-loi-typescript-layout`.
- Các file đã chỉnh sửa: `src/app/_layout.tsx`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` toàn bộ mobile không còn lỗi; `eslint src/app/_layout.tsx` đạt; test mobile 81/81 đạt (78 chạy trực tiếp, 2 qua `backend/checks/mobile_http.py`, 1 qua bộ chạy tạm ngoài repo cho `followup-http.test.mjs`).
- # Vấn đề còn tồn tại: chưa mở app để kiểm tra điều hướng và vùng thanh trạng thái.

## 2026-12-04 — Sửa đường dẫn lặp /api (push token và hồ sơ)

- Công việc: `EXPO_PUBLIC_API_URL` đã có đuôi `/api`, nên bỏ tiền tố `/api` thừa ở hai lời gọi đăng ký/huỷ push token và đọc/lưu hồ sơ (trước đó server trả 404). Thêm test chặn lỗi lặp lại. Nhánh `nvn/sua-lap-api-mobile`.
- Các file đã chỉnh sửa: `src/features/push/pushClient.ts`, `src/features/profile/profileStorage.ts`, `scripts/api-paths.test.mjs`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` đạt; `eslint` ba file mã đạt; test mới không đạt trước khi sửa và đạt sau khi sửa; 79/82 test chạy trực tiếp đạt, 3 test cần server: 2 đạt qua `backend/checks/mobile_http.py` (bộ này 3/3), `followup-http.test.mjs` chưa chạy.
- # Vấn đề còn tồn tại: chưa thử trên điện thoại (lưu hồ sơ, đăng ký push token).

## 2026-12-05 — Giới hạn ô nhập diện tích ruộng và người phụ trách

- Công việc: ô "Diện tích (ha)" chỉ nhận số và một dấu phẩy thập phân (gõ "." tự đổi thành ","), tối đa 2 chữ số sau dấu phẩy và 10 ký tự. Ô "Người phụ trách" giới hạn 50 ký tự, một dòng. Ô nhập một dòng của form nông trại/ruộng/mùa vụ có chiều cao cố định 48px, không còn tự giãn cao. Nhánh `nvn/fix-giao-dien-mobile`.
- Các file đã chỉnh sửa: `src/features/farms/FarmForms.tsx`, `src/features/farms/components/FarmUI.tsx`, `src/styles/_farmControls.scss`, `src/styles/generated/farmControls.ts`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` đạt; chưa chạy lint và test.
- # Vấn đề còn tồn tại: chưa thử trên LDPlayer. `FarmForms.tsx` vượt 500 dòng từ trước (nay khoảng 650 dòng), cần tách sau.

## 2026-12-06 — Trang chủ: pH đất và lượng mưa là số mô phỏng
- Theo yêu cầu họp mentor 06/12: thêm lại hai ô pH đất và lượng mưa, giá trị ngẫu nhiên trong khoảng hợp lý (pH 5.5–7.0, mưa 0–15 mm), trôi nhẹ mỗi khi có số đo ESP32 mới. Ghi rõ nhãn "Mô phỏng" trên ô và "(mô phỏng)" ở bảng số đo.
- Không gửi lên API, không đưa vào dự báo. ESP32 vẫn chỉ đo nhiệt độ và độ ẩm.
- File: `dashboard/simulatedSensors.ts`, `DashboardScreen.tsx`, `HomeUI.tsx` (prop `simulated`), test `scripts/simulated-sensors.test.mjs`.

## 2026-12-10 08:02 — Giao diện mới trang Nông trại (phần 1/3)

- Công việc: nông trại đang mở hiện thẻ xanh kèm danh sách ruộng (mùa vụ và tình trạng lấy từ số đo ESP32 thật), nông trại khác thu gọn; nút "Thêm mới" mở bảng chọn Nông trại / Ruộng / Mùa vụ. Trang chi tiết nông trại dùng chung thẻ. Nhánh `nvn/giao-dien-nong-trai`.
- Các file đã chỉnh sửa: `src/features/farms/{FarmOverviewScreens.tsx,FarmScreens.tsx,fieldStatus.ts,useFarmPlots.ts}`, `src/features/farms/components/{FieldCards,AddSheet,FarmUI,FarmFloatingAction}.tsx`, `src/app/farms/index.tsx`, `src/app/farms/[farmId]/index.tsx`, `src/styles/{_farmList,_farm,_farmControls,app}.scss`, `progress.md`.
- Kết quả kiểm tra: `npm run check` đạt; `eslint` thư mục farms đạt; đã xem danh sách, bảng "Thêm mới" và trạng thái thu gọn trên LDPlayer.
- # Vấn đề còn tồn tại: trang chi tiết ruộng (phần 2) và các form thêm/sửa (phần 3) chưa đổi giao diện.

## 2026-12-10 — Chỉnh trang Nông trại theo góp ý

- Công việc: nhãn "QUẢN LÝ ĐỒNG RUỘNG" thành nền xanh đậm chữ trắng; ảnh nền các trang nông trại đổi sang ruộng lúa xanh; khi thu gọn hết nông trại hiện thêm Tổng quan (số thật), 3 lối tắt và thẻ mẹo thăm đồng.
- Các file đã chỉnh sửa: `src/components/{AppHeader,PageBackdrop}.tsx`, `src/features/farms/FarmOverviewScreens.tsx`, `src/features/farms/components/{FarmExtras,FarmUI}.tsx`, `src/styles/{_navigation,_farmList}.scss`, `assets/images/farm/`, `progress.md`.
- Kết quả kiểm tra: `npm run check` đạt; đã xem trạng thái thu gọn trên LDPlayer.
- # Vấn đề còn tồn tại: chưa làm phần 2 và 3.

## 2026-12-10 — Chỉnh trang Nông trại (đợt 2)

- Công việc: ảnh nền đậm màu hơn; khi thu gọn, nút "Thêm mới" nằm trong trang, thẻ mẹo thăm đồng (ảnh mới) đặt dưới nút; 3 lối tắt đổi thành Thông báo, Chăm sóc, Lịch sử quét.
- Các file đã chỉnh sửa: `src/components/PageBackdrop.tsx`, `src/features/farms/FarmOverviewScreens.tsx`, `src/features/farms/components/FarmExtras.tsx`, `src/styles/_farmList.scss`, `assets/images/farm/`, `progress.md`.
- Kết quả kiểm tra: `npm run check` đạt; đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: chưa làm phần 2 và 3.

## 2026-12-10 — Thẻ mẹo thăm đồng

- Công việc: đổi ảnh sang lúa buổi sáng đọng sương, viết mô tả dài hơn.
- Các file đã chỉnh sửa: `src/features/farms/components/FarmExtras.tsx`, `src/styles/_farmList.scss`, `assets/images/farm/`, `progress.md`.
- Kết quả kiểm tra: `npm run check` và `eslint` đạt; đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: ảnh chụp ở Philippines (chưa có ảnh Việt Nam phù hợp giấy phép).

## 2026-12-10 — Làm lại phần bên trong nông trại

- Công việc: thẻ nông trại có ảnh nền và 3 số tổng (ruộng, diện tích, đang trồng); mọi ruộng cùng một kiểu thẻ, hiện tình trạng, mùa vụ, nhiệt độ, độ ẩm và thời điểm đo; nút "Thêm mới" nằm cuối danh sách, không đè lên thẻ.
- Các file đã chỉnh sửa: `src/features/farms/FarmOverviewScreens.tsx`, `src/features/farms/components/{FieldCards,PlotCard,AddButton,FarmExtras}.tsx`, `src/styles/{_farmField,_farmList,app}.scss`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` và `eslint` đạt; đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: trang chi tiết ruộng và các form thêm/sửa chưa đổi giao diện.

## 2026-12-10 — Thêm pH đất và lượng mưa vào thẻ ruộng

- Công việc: thẻ ruộng có số đo hiện thêm pH đất và lượng mưa (số mô phỏng, cùng nguồn với trang chủ, không gắn nhãn theo quyết định của nhóm).
- Các file đã chỉnh sửa: `src/features/farms/components/PlotCard.tsx`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` và `eslint` đạt; đã xem trên LDPlayer.
- # Vấn đề còn tồn tại: ruộng chưa có số đo ESP32 thì không hiện bốn chỉ số.

## 2026-12-10 — Giao diện mới trang chi tiết ruộng (phần 2/3)

- Công việc: trang chi tiết ruộng chia 5 mục Tổng quan / Dự báo / Mùa vụ / Báo cáo / Thiết bị, dùng số đo ESP32 thật (pH và mưa là số mô phỏng như trang chủ). Nhánh `nvn/giao-dien-chi-tiet-ruong`.
- Các file đã chỉnh sửa: thêm `src/features/farms/{PlotDetailScreen.tsx,usePlotLive.ts}`, `src/features/farms/components/plot/*.tsx`, `src/styles/_plotDetail.scss`; xóa `src/features/farms/FarmScreens.tsx`; sửa `FarmUI.tsx`, `HomeStatusHero.tsx` (bộ chọn ruộng thành tùy chọn), `_farm.scss`, `app.scss`, route chi tiết ruộng, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` và `eslint` đạt; đã xem 5 mục trên LDPlayer.
- # Vấn đề còn tồn tại: chưa thử sửa/kết thúc/xóa mùa vụ trên giao diện mới; trang báo cáo chưa tự chọn sẵn ruộng; form thêm/sửa (phần 3) chưa đổi.

## 2026-12-10 — Giao diện mới trang Dự báo

- Công việc: danh sách có 3 ô tóm tắt (cần chú ý / ổn định / chưa có số đo), thẻ ruộng màu theo tình trạng, ruộng cảnh báo lên đầu; chi tiết dự báo sắp lại: tình trạng, nguy cơ 72 giờ, từng bệnh, việc nên làm, lý do. Nhánh `nvn/giao-dien-du-bao`.
- Các file đã chỉnh sửa: `src/features/prediction/{ForecastListScreen,PreviewForecastDetail}.tsx`, `useFieldReadings.ts`, `components/{ForecastFieldCard,ForecastDetailUI}.tsx`; xóa `components/Esp32RiskCard.tsx`; sửa `farms/{usePlotLive.ts,components/PlotCard.tsx,components/plot/ForecastTab.tsx}`, `dashboard/components/HomeStatusHero.tsx`, `src/styles/{_forecast,_forecastBoard,app}.scss`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` và `eslint` đạt; đã xem hai trang trên LDPlayer.
- # Vấn đề còn tồn tại: chưa thấy trạng thái cảnh báo vàng/đỏ vì ruộng thử đang ổn định.

## 2026-12-10 — Giao diện mới trang Cá nhân

- Công việc: thẻ hồ sơ nền ảnh, 3 số tổng nông trại/ruộng/diện tích, mỗi mục menu một thẻ (thêm Thông tin cá nhân, Lịch sử quét lá); làm mới trang thông tin cá nhân, chỉnh sửa hồ sơ, đổi mật khẩu. Nhánh `nvn/giao-dien-ca-nhan`.
- Các file đã chỉnh sửa: `src/features/profile/{ProfileScreen,PersonalInfoScreen,EditProfileScreen}.tsx`, `components/{ProfileUI,ProfileHome}.tsx`, `src/features/auth/ChangePasswordScreen.tsx`, `src/styles/{_profile,_profileHome,app}.scss`, `progress.md`.
- Kết quả kiểm tra: `tsc --noEmit` và `eslint` đạt; `profile.test.mjs` 8/9 (ca 4 lỗi ở `profileModel.ts`, không sửa); đã xem 4 trang trên LDPlayer.
- # Vấn đề còn tồn tại: chưa bấm thử lưu hồ sơ, đổi mật khẩu, đăng xuất.
