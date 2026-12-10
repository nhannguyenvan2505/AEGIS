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

---

## Phần 4: Triển khai (Deploy) lên máy chủ Linux

Dự án **AEGIS** đã được đóng gói sẵn để triển khai lên **1 máy chủ Linux (VPS/Cloud)** bằng **Docker Compose** (chi tiết đầy đủ xem tại [deploy/README.md](deploy/README.md) và [deploy/compose.yaml](deploy/compose.yaml)).

### Kiến trúc khi deploy
- `caddy` (mở cổng `80`, `443`): HTTPS tự động (Let's Encrypt), điều hướng `/api/*`, `/health`, `/static/*` về `backend` và các đường dẫn còn lại về `web-admin` (cùng origin nên không cần CORS).
- `web-admin` (React build): Chạy nội bộ sau Caddy.
- `backend` (Gunicorn) + `ai` (YOLO + Gatekeeper) + `forecast`: Chạy trên mạng nội bộ riêng; `ai` và `forecast` không mở ra ngoài.
- `mysql` (8.4) + `mongo` (7.0) + `mongo-outbox` + `db-init`: Lưu dữ liệu chính trên MySQL và đẩy log/telemetry sang MongoDB qua outbox.
- `mosquitto` (mở cổng `8883` TLS) + `mqtt-listener`: Nhận dữ liệu ESP32 có xác thực chứng chỉ & user/password.

### Các bước triển khai thực tế

#### 1. Chuẩn bị máy chủ Linux & tên miền
- Cài **Docker Engine** + **Docker Compose v2.20+**, `openssl`.
- Kiểm tra CPU x86-64 có hỗ trợ **AVX** (bắt buộc cho MongoDB 7.0): `grep -m1 -o avx /proc/cpuinfo`.
- Trỏ DNS tên miền về IP máy chủ (ví dụ `api.example.com` cho Web/API và `mqtt.example.com` cho broker MQTT — có thể dùng chung 1 tên miền) và mở firewall các cổng **`80`**, **`443`**, **`8883`**.

#### 2. Lấy mã nguồn & nạp trọng số model AI
Model weights không lưu trong Git (`ai_service/experiments/`). Trên máy chủ, clone repo và tải trọng số khớp SHA-256 theo [ai_service/DEPLOY.md](ai_service/DEPLOY.md):

```bash
git clone <url-repo> AEGIS && cd AEGIS
python3 tools/provision_midterm_model.py
```
> *Lưu ý:* Hoặc copy thư mục `ai_service/experiments/` từ máy phát triển lên đúng vị trí và đảm bảo user container (`uid 10001`) có quyền đọc.

#### 3. Cấu hình biến môi trường, chứng chỉ TLS & tài khoản MQTT
Di chuyển vào thư mục `deploy/`:

```bash
cd deploy
cp .env.example .env && chmod 600 .env
```
- Điền các biến trong `.env` (tạo mật khẩu/secret ngẫu nhiên bằng `openssl rand -hex 32`), đặc biệt chú ý `AEGIS_DOMAIN`, `AEGIS_MQTT_HOSTNAME`, `AEGIS_JWT_SECRET`, mật khẩu MySQL/Mongo và cấu hình `AEGIS_SMTP_*` (cổng `587` hoặc `465`) để gửi OTP đổi/quên mật khẩu.
- Tạo chứng chỉ TLS cho Mosquitto và tài khoản MQTT cho backend + thiết bị ESP32:
  ```bash
  sh mqtt.sh certs mqtt.example.com    # khớp với AEGIS_MQTT_HOSTNAME trong .env
  sh mqtt.sh backend-user
  sh mqtt.sh user ESP32-SHT30-01       # tên = device_uid trên mạch ESP32
  mkdir -p backups && sudo chown 10001 backups
  ```
- Chép file `deploy/secrets/mqtt/ca.crt` và thông tin tài khoản vào firmware ESP32.

#### 4. Build và khởi chạy toàn bộ stack
```bash
docker compose up -d --build
docker compose ps
curl -fsS https://<AEGIS_DOMAIN>/health
```
> *(Nếu cần bật thông báo đẩy Expo Push: đặt `AEGIS_PUSH_ENABLED=1` trong `.env` rồi chạy `docker compose --profile push up -d push`).*

#### 5. Khởi tạo Admin đầu tiên, đăng ký model & *(tùy chọn)* dữ liệu demo
1. Đăng ký 1 tài khoản thường qua `POST https://<AEGIS_DOMAIN>/api/auth/register` để lấy `user.id`, sau đó nâng quyền Admin:
   ```bash
   docker compose exec backend flask --app app bootstrap-admin <user.id> --reason "Admin dau tien"
   ```
2. Đăng ký thông tin model AI vào DB (thêm `--activate` nếu kích hoạt ngay):
   ```bash
   docker compose run --rm tools python3.11 database/register_models.py
   ```
3. *(Tùy chọn)* Tạo tài khoản nông dân & dữ liệu dự báo demo:
   ```bash
   docker compose exec backend python database/seed_forecast_demo.py --email demo@example.com
   ```
4. Đăng nhập Web Admin tại `https://<AEGIS_DOMAIN>/` để kiểm tra ngưỡng cảnh báo và đăng ký `device_uid` của ESP32 vào mùa vụ.

#### 6. Build lại Mobile App trỏ về server production
- Đổi `EXPO_PUBLIC_API_URL` sang `https://<AEGIS_DOMAIN>/api` thay vì `http://127.0.0.1:5000/api`, rồi build APK/AAB (qua EAS Build hoặc `expo prebuild`) để cài lên điện thoại thật.

### Lưu ý vận hành sau khi deploy
- **Kiểm tra gói deploy trước khi lên thật:** Có thể chạy `python deploy/acceptance.py` trên máy Linux sạch có Docker để kiểm tra tự động HTTPS, MQTT, DB và backup/restore.
- **Sao lưu & nâng cấp:** Luôn backup bằng `database/backup_deploy.py` trước khi `migrate.py` hoặc build bản mới (xem [deploy/README.md](deploy/README.md) mục 5–6).
