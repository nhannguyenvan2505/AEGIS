# Hướng dẫn cài đặt và chạy AEGIS (1 lệnh chạy luôn Android & Web Admin)

Tài liệu này hướng dẫn chạy toàn bộ hệ thống **AEGIS** trên **Windows**, gồm:
1. **MySQL nội bộ** (cổng `3308`) — lưu dữ liệu tài khoản, nông trại, chẩn đoán và số đo IoT.
2. **Backend API** (cổng `5000`) — phục vụ cả app Mobile (`/api/...`) và Web Admin (`/api/admin/...`).
3. **Web Admin** (cổng `5173`) — trang quản trị cho tài khoản `admin` (tự mở trình duyệt).
4. **App Mobile Android** (Expo, cổng `8081`) — chạy trên điện thoại thật, Android Studio Emulator hoặc LDPlayer.

> **Lưu ý:** Mọi lệnh bên dưới đều chạy tại **thư mục gốc `AEGIS`** (nơi chứa file `cachchay.md`, thư mục `backend/`, `mobile/`, `web_admin/`). Nếu chưa ở trong `AEGIS`, chạy `cd "<đường-dẫn>\AEGIS"` trước.

---

## Chạy hàng ngày: Dán 1 lệnh chạy cả Backend + Web Admin + Android

Sau khi đã cài đặt lần đầu ở **Phần 1**, mỗi lần mở máy bạn chỉ cần mở **1 cửa sổ PowerShell** tại thư mục gốc `AEGIS`, dán toàn bộ khối lệnh dưới đây và nhấn **Enter**:

```powershell
$root = (Get-Location).Path
& "$root\backend\.venv\Scripts\python.exe" backend\database\native_db.py start --only mysql
if (Get-Command adb -ErrorAction SilentlyContinue) {
  adb reverse tcp:5000 tcp:5000 2>$null
  adb reverse tcp:8081 tcp:8081 2>$null
}
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; & '.\backend\.venv\Scripts\python.exe' -u -X utf8 -B backend\serve_mobile.py --pilot-dir pilot_data\forecast-midterm"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\web_admin'; npm run dev -- --host 127.0.0.1"
Start-Sleep -Seconds 2
Start-Process "http://127.0.0.1:5173"
$env:EXPO_PUBLIC_API_URL = 'http://127.0.0.1:5000/api'
Set-Location "$root\mobile"
npm start
```

Lệnh trên sẽ tự động:
1. Bật **MySQL nội bộ** (`127.0.0.1:3308`).
2. Tự chạy `adb reverse` cho cổng `5000` và `8081` (nếu đã bật máy ảo / cắm cáp Android).
3. Mở 1 cửa sổ riêng chạy **Backend** (`http://127.0.0.1:5000`).
4. Mở 1 cửa sổ riêng chạy **Web Admin** và tự bật trình duyệt tại **http://127.0.0.1:5173**.
5. Chạy **Expo** ngay tại cửa sổ hiện tại để mở app Android:
   - **Android Studio Emulator**: bấm phím **`a`** ngay trong cửa sổ Expo.
   - **LDPlayer hoặc điện thoại cắm cáp**: mở app **Expo Go (SDK 57)** rồi quét mã QR, hoặc mở thêm 1 PowerShell khác chạy:
     ```powershell
     adb shell am start -a android.intent.action.VIEW -d "exp://127.0.0.1:8081" host.exp.exponent
     ```
   - Đăng nhập Mobile demo: `aegis.demo@example.test` / `AEGIS-Demo-2026!`.
   - Đăng nhập Web Admin: tài khoản `admin` đã tạo ở Phần 1 *(tài khoản nông dân không đăng nhập được Web Admin)*.

*(Nếu cần chạy thêm AI nhận diện ảnh ở cổng `8000`, mở thêm 1 PowerShell chạy `.\ai_service\.venv\Scripts\python.exe -u -X utf8 -B ai_service\api\app.py` — yêu cầu đã có checkpoint YOLO V4 và cài `ai_service\.venv`).*

### Biến thể chạy qua Wi-Fi (điện thoại thật không cắm cáp)
Đảm bảo điện thoại và máy tính dùng **cùng Wi-Fi**, sau đó chạy khối lệnh sau tại thư mục gốc `AEGIS` (lệnh tự lấy IPv4 của máy):

```powershell
$root = (Get-Location).Path
$ip = (Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.InterfaceAlias -notmatch 'Loopback|vEthernet' -and $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1 -ExpandProperty IPAddress)
Write-Host "IP may tinh: $ip" -ForegroundColor Green
& "$root\backend\.venv\Scripts\python.exe" backend\database\native_db.py start --only mysql
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; & '.\backend\.venv\Scripts\python.exe' -u -X utf8 -B backend\serve_mobile.py --host 0.0.0.0 --pilot-dir pilot_data\forecast-midterm"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$root\web_admin'; npm run dev -- --host 127.0.0.1"
Start-Sleep -Seconds 2
Start-Process "http://127.0.0.1:5173"
$env:EXPO_PUBLIC_API_URL = "http://${ip}:5000/api"
Set-Location "$root\mobile"
npm start
```

---

## Phần 1: Cài đặt lần đầu (chỉ làm 1 lần trên mỗi máy)

### Bước 1. Cài các phần mềm cần có trên Windows
1. **Git**: [https://git-scm.com/downloads](https://git-scm.com/downloads)
2. **Python 3.11 hoặc 3.12**: [https://www.python.org/downloads/](https://www.python.org/downloads/) *(tick **Add python.exe to PATH**)*.
3. **Node.js (LTS / 24+) và npm**: [https://nodejs.org/](https://nodejs.org/)
4. **MySQL Server 9.x** (ví dụ `9.3` hoặc `9.6`): [https://dev.mysql.com/downloads/mysql/](https://dev.mysql.com/downloads/mysql/)
5. **Môi trường chạy Android** (chọn 1 trong 3):
   - **Điện thoại Android thật**: bật **Tùy chọn nhà phát triển → Gỡ lỗi USB**, cài **Expo Go SDK 57**.
   - **Android Studio Emulator**: cài Android Studio + tạo máy ảo (ví dụ `Pixel_7`).
   - **LDPlayer**: bật sẵn giả lập + bật **ADB debugging** trong cài đặt LDPlayer.

> **Cảnh báo về Expo Go:** Dự án dùng **Expo SDK 57**. Nếu cài Expo Go bản mới hơn (SDK 58+) từ CH Play, app sẽ báo lỗi không mở được. Hãy cài đúng **Expo Go SDK 57** (`57.0.x`).

### Bước 2. Tải mã nguồn và cài toàn bộ thư viện + MySQL nội bộ
Mở PowerShell tại thư mục muốn chứa code và chạy:

```powershell
git clone https://github.com/nhannguyenvan2505/AEGIS.git
cd AEGIS
git checkout develop
git pull --ff-only

python -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

python -m venv forecast_demo\.venv
& .\forecast_demo\.venv\Scripts\python.exe -m pip install -r forecast_demo\requirements.txt

Set-Location mobile; npm ci; Set-Location ..
Set-Location web_admin; npm ci; Set-Location ..

& .\backend\.venv\Scripts\python.exe backend\database\setup_native_mysql.py
```

- Nếu `setup_native_mysql.py` báo không tìm thấy `mysqld.exe` (do cài MySQL bản khác `9.3`, ví dụ `9.6`), chạy lại bằng:
  ```powershell
  & .\backend\.venv\Scripts\python.exe backend\database\setup_native_mysql.py --mysqld "C:\Program Files\MySQL\MySQL Server 9.6\bin\mysqld.exe"
  ```
- Khi thấy `Native MySQL ready on 127.0.0.1:3308` là thành công.

### Bước 3. Tạo tài khoản mẫu & tài khoản Admin (lần đầu)
1. **Tài khoản nông dân mẫu cho Mobile** (tạo sẵn 2 ruộng & dữ liệu thử; khi hỏi `Demo password` gõ `AEGIS-Demo-2026!`, thấy `Shared demo ready` thì bấm `Ctrl + C`):
   ```powershell
   & .\backend\.venv\Scripts\python.exe -X utf8 -B tools\forecast_demo.py --email aegis.demo@example.test --model-python .\forecast_demo\.venv\Scripts\python.exe
   ```
2. **Tài khoản Admin cho Web Admin** (nhập mật khẩu 12–128 ký tự 2 lần):
   ```powershell
   & .\backend\.venv\Scripts\python.exe backend\checks\create_admin.py admin@aegis.local
   ```

---

## Phần 2: Cập nhật code & dữ liệu ESP32 (MQTT)

### Sau khi cập nhật code mới (`git pull`)
Nếu Backend báo `MySQL migrations [...] are not applied`: tắt các cửa sổ Backend, backup trước (đặt thư mục backup ngoài repo), rồi chạy migration ([backend/database/README.md](backend/database/README.md)):

```powershell
& .\backend\.venv\Scripts\python.exe backend\database\backup_deploy.py backup --out D:\aegis-backups\truoc-nang-cap --uploads backend\mysql-instance\uploads --no-mongo
& .\backend\.venv\Scripts\python.exe backend\database\migrate.py
```

### Nhận dữ liệu thực tế từ ESP32 (MQTT)
- Mặc định MQTT tắt. Để bật nhận nhiệt độ/độ ẩm từ ESP32, cấu hình biến `AEGIS_MQTT_*` theo [hướng dẫn MQTT](docs/IOT_MQTT_SETUP.md) trước khi chạy Backend.
- Gán thiết bị vào thửa trước khi thu số đo (`POST /api/admin/devices` hoặc trong Web Admin `/devices`).
- Payload JSON mẫu: `{"temperature": 25.4, "humidity": 87.5}`.
- Nếu muốn xem log chi tiết từng gói tin ESP32 ra màn hình riêng:
  ```powershell
  & .\backend\.venv\Scripts\python.exe -u -X utf8 -B tools\aegis_iot_listener.py --no-save
  ```

---

## Phần 3: Lỗi thường gặp và cách xử lý nhanh

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `fatal: not a git repository` | Chưa `cd` vào đúng thư mục gốc `AEGIS`. |
| `setup_native_mysql.py` không thấy `mysqld.exe` | Truyền thêm `--mysqld "C:\Program Files\MySQL\MySQL Server <bản>\bin\mysqld.exe"`. |
| Backend báo `MySQL migrations [...] are not applied` | Backup rồi chạy `backend\database\migrate.py` như Phần 2. |
| `Can't connect to MySQL server on '127.0.0.1'` | Chưa bật MySQL nội bộ; chạy lại khối lệnh khởi động ở đầu file. |
| Bấm `a` trong Expo báo lỗi `cannot connect to 127.0.0.1:5554` | Đang dùng **LDPlayer** — không bấm `a`, hãy dùng `adb shell am start -a android.intent.action.VIEW -d "exp://127.0.0.1:8081" host.exp.exponent`. |
| Mở Expo Go báo lỗi không tương thích SDK | Cài sai phiên bản Expo Go. Cần đúng **Expo Go SDK 57**. |
| Mobile báo `fetch failed` / không đăng nhập được | Kiểm tra cửa sổ Backend (`5000`) đã chạy chưa, chạy lại `adb reverse tcp:5000 tcp:5000` và `adb reverse tcp:8081 tcp:8081`. |
| `adb devices` không hiện máy | Bật **Gỡ lỗi USB** (điện thoại) hoặc **ADB debugging** (LDPlayer) rồi kiểm tra cáp. |
| Đăng nhập Web Admin báo không có quyền | Chỉ tài khoản `admin` mới vào được Web Admin; tạo bằng `backend\checks\create_admin.py`. |

---

## Tài liệu tham khảo thêm
- [NATIVE_MYSQL.md](backend/docs/NATIVE_MYSQL.md) — Chi tiết vận hành MySQL nội bộ.
- [README mobile](mobile/README.md) — Chi tiết ứng dụng Mobile.
- [README web_admin](web_admin/README.md) — Chi tiết giao diện quản trị Web Admin.
- [CLONE_DEMO.md](CLONE_DEMO.md) — Ghi chú phạm vi dữ liệu demo và mô phỏng.
