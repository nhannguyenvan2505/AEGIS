# Hướng dẫn cài đặt và chạy AEGIS

Tài liệu này hướng dẫn chạy toàn bộ hệ thống **AEGIS** trên **Windows** (với **LDPlayer**, **Forecast Worker**, **Web Admin**, **Backend + MQTT** và **MySQL nội bộ**).

> **Lưu ý:** Thay `C:\Users\Admin\Project\AEGIS` và `D:\LDPlayer\LDPlayer9\adb.exe` bằng đúng đường dẫn trên máy của bạn nếu khác.

---

## Phần 1: Chạy hệ thống hàng ngày (7 bước)

### 1. Kiểm tra nhanh trước khi chạy *(tùy chọn)*
```powershell
cd C:\Users\Admin\Project\AEGIS
& .\backend\.venv\Scripts\python.exe -X utf8 -B backend\checks\test_auth.py
cd mobile
npm run check
```

### 2. Bật MySQL nội bộ (cổng `3308`)
```powershell
cd C:\Users\Admin\Project\AEGIS
& .\backend\.venv\Scripts\python.exe backend\database\native_db.py start --only mysql
```

### 3. Terminal 1 — Chạy Forecast Worker (cổng `8001`)
```powershell
cd C:\Users\Admin\Project\AEGIS
& .\forecast_demo\.venv\Scripts\python.exe -u -B forecast_demo\runtime\serve_synthetic_forecast.py --port 8001
```

### 4. Terminal 2 — Kết nối LDPlayer & chạy Mobile Expo (cổng `8081`)
*(Mở sẵn giả lập LDPlayer và bật **ADB debugging** trong cài đặt LDPlayer trước).*

```powershell
cd C:\Users\Admin\Project\AEGIS
& "D:\LDPlayer\LDPlayer9\adb.exe" reverse tcp:5000 tcp:5000
& "D:\LDPlayer\LDPlayer9\adb.exe" reverse tcp:8081 tcp:8081
$env:EXPO_PUBLIC_API_URL='http://127.0.0.1:5000/api'
cd mobile
npm start
```

### 5. Mở app trên LDPlayer
Mở một cửa sổ PowerShell mới (hoặc chạy sau khi Expo ở bước 4 đã sẵn sàng):

```powershell
& "D:\LDPlayer\LDPlayer9\adb.exe" shell am start -a android.intent.action.VIEW -d "exp://127.0.0.1:8081" host.exp.exponent
```

### 6. Terminal 3 — Chạy Web Admin (cổng `5173`)
```powershell
cd C:\Users\Admin\Project\AEGIS\web_admin
npm run dev -- --host 127.0.0.1
```
Mở trình duyệt vào **http://127.0.0.1:5173** để đăng nhập bằng tài khoản `admin`.

### 7. Terminal 4 — Chạy Backend + MQTT (cổng `5000`)
```powershell
cd C:\Users\Admin\Project\AEGIS
$env:AEGIS_MQTT_ENABLED='1'
$env:AEGIS_MQTT_BROKER='broker.hivemq.com'
$env:AEGIS_MQTT_PORT='1883'
$env:AEGIS_MQTT_TLS='0'
$env:AEGIS_MQTT_TOPIC='nckh_aegis_c1se21/farm/sensors'
$env:AEGIS_MQTT_ALLOW_INSECURE='1'
& .\backend\.venv\Scripts\python.exe -u -X utf8 -B backend\serve_mobile.py --pilot-dir pilot_data\forecast-midterm
```
> *Lưu ý:* Cấu hình `broker.hivemq.com` cổng `1883` (`AEGIS_MQTT_ALLOW_INSECURE='1'`) chỉ dùng để test/demo local; khi triển khai thực tế cần dùng broker có TLS cổng `8883` và tài khoản riêng theo [hướng dẫn MQTT](docs/IOT_MQTT_SETUP.md).

---

## Phần 2: Cài đặt lần đầu (chỉ làm 1 lần trên mỗi máy)

### Bước 1. Cài các phần mềm cần có trên Windows
1. **Git**: [https://git-scm.com/downloads](https://git-scm.com/downloads)
2. **Python 3.11 hoặc 3.12**: [https://www.python.org/downloads/](https://www.python.org/downloads/) *(tick **Add python.exe to PATH**)*.
3. **Node.js (LTS / 24+) và npm**: [https://nodejs.org/](https://nodejs.org/)
4. **MySQL Server 9.x** (ví dụ `9.3` hoặc `9.6`): [https://dev.mysql.com/downloads/mysql/](https://dev.mysql.com/downloads/mysql/)
5. **LDPlayer** (bật **ADB debugging**) và cài **Expo Go SDK 57** (`57.0.x`) trong LDPlayer.

### Bước 2. Cài thư viện và khởi tạo MySQL nội bộ
Đứng tại thư mục gốc `AEGIS`, chạy:

```powershell
python -m venv backend\.venv
& .\backend\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt

python -m venv forecast_demo\.venv
& .\forecast_demo\.venv\Scripts\python.exe -m pip install -r forecast_demo\requirements.txt

Set-Location mobile; npm ci; Set-Location ..
Set-Location web_admin; npm ci; Set-Location ..

& .\backend\.venv\Scripts\python.exe backend\database\setup_native_mysql.py
```

- Nếu `setup_native_mysql.py` báo không tìm thấy `mysqld.exe` (do cài MySQL bản khác `9.3`, ví dụ `9.6`), truyền thêm cờ `--mysqld`:
  ```powershell
  & .\backend\.venv\Scripts\python.exe backend\database\setup_native_mysql.py --mysqld "C:\Program Files\MySQL\MySQL Server 9.6\bin\mysqld.exe"
  ```

### Bước 3. Tạo tài khoản mẫu & tài khoản Admin (lần đầu)
1. **Tài khoản nông dân mẫu cho Mobile** (khi hỏi `Demo password` gõ `AEGIS-Demo-2026!`, thấy `Shared demo ready` thì bấm `Ctrl + C`):
   ```powershell
   & .\backend\.venv\Scripts\python.exe -X utf8 -B tools\forecast_demo.py --email aegis.demo@example.test --model-python .\forecast_demo\.venv\Scripts\python.exe
   ```
2. **Tài khoản Admin cho Web Admin** (nhập mật khẩu 12–128 ký tự 2 lần):
   ```powershell
   & .\backend\.venv\Scripts\python.exe backend\checks\create_admin.py admin@aegis.local
   ```

---

## Phần 3: Lỗi thường gặp và cách xử lý nhanh

| Triệu chứng | Nguyên nhân & cách xử lý |
|---|---|
| `setup_native_mysql.py` không thấy `mysqld.exe` | Truyền thêm `--mysqld "C:\Program Files\MySQL\MySQL Server <bản>\bin\mysqld.exe"`. |
| Backend báo `MySQL migrations [...] are not applied` | Tắt Backend, backup trước rồi chạy `backend\database\migrate.py`. |
| `Can't connect to MySQL server on '127.0.0.1'` | Chưa bật MySQL nội bộ; chạy lại **Bước 2** ở Phần 1. |
| Mở Expo Go báo lỗi không tương thích SDK | Cài sai phiên bản Expo Go. Cần đúng **Expo Go SDK 57**. |
| Mobile báo `fetch failed` / không đăng nhập được | Kiểm tra Backend (`5000`) đã chạy chưa, chạy lại `adb reverse tcp:5000 tcp:5000` và `adb reverse tcp:8081 tcp:8081`. |
| Đăng nhập Web Admin báo không có quyền | Chỉ tài khoản `admin` mới vào được Web Admin; tạo bằng `backend\checks\create_admin.py`. |
