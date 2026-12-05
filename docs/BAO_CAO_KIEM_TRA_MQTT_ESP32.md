# BÁO CÁO RÀ SOÁT BẢO MẬT MQTT & HIỆN TRẠNG THỬ NGHIỆM ESP32

*Dự án: AEGIS | Ngày lập: 05/12/2026 | Trạng thái: Rà soát từ mã nguồn & tài liệu dự án*

---

## 1. Bối cảnh rủi ro trước ngày 26/11 và Hiện trạng hệ thống

Trước ngày 26/11, cấu hình MQTT mặc định cũ (broker công cộng `broker.hivemq.com`, cổng `1883` không mã hóa, topic cố định `nckh_aegis_c1se21/farm/sensors` viết sẵn trong mã nguồn) tồn tại 4 rủi ro nghiêm trọng:

1. Ai biết topic cũng gửi được số đo giả gây cảnh báo bệnh sai cho nông dân.
2. Người ngoài đọc được toàn bộ số đo do dùng broker công cộng và dữ liệu không mã hóa.
3. Topic không phải bí mật vì nằm trong mã nguồn của repo public.
4. Mọi máy dev/test chạy Backend đều tự nối vào cùng topic gây lẫn dữ liệu lạ vào database.

Hiện tại, mã nguồn Backend (`backend/app/mqtt_settings.py`) và gói triển khai (`deploy/`) đã khắc phục triệt để các rủi ro trên:

| Hạng mục | Trước 26/11 (Rủi ro) | Hiện tại trong mã nguồn (Đã sửa) |
|---|---|---|
| **Tự động kết nối** | Backend tự kết nối MQTT khi khởi động | Tắt mặc định (`AEGIS_MQTT_ENABLED=0`). Chỉ chạy khi cấu hình biến môi trường. |
| **Máy chủ Broker** | `broker.hivemq.com` (công cộng) | Không gán sẵn. Gói `deploy/` dùng Mosquitto riêng của nhóm. |
| **Cổng & Mã hóa** | Cổng `1883`, không mã hóa | Bắt buộc TLS cổng `8883` và kiểm tra chứng chỉ CA (`AEGIS_MQTT_TLS=1`). |
| **Xác thực & ACL** | Không cần tài khoản/mật khẩu | Tắt anonymous (`allow_anonymous false`); mỗi thiết bị 1 tài khoản + ACL riêng. |
| **Topic & Định danh** | Topic cố định dùng chung | Dạng `aegis/devices/<device_uid>/telemetry`; ACL khóa thiết bị chỉ ghi đúng topic của mình. |

---

## 2. Giải đáp chi tiết các câu hỏi rà soát

### Câu 1: ESP32 đang gửi lên máy chủ MQTT nào (Mosquitto của nhóm, dịch vụ thuê trên mạng, hay máy chủ công cộng không cần đăng nhập)?
- **Về phía Backend & hạ tầng triển khai (đã xác minh trong repo):** Hệ thống đã loại bỏ hoàn toàn broker công cộng không đăng nhập. Gói triển khai (`deploy/compose.yaml`, `deploy/mosquitto/mosquitto.conf`) chạy **Mosquitto riêng của nhóm** qua TLS cổng `8883`. Ngoài ra Backend cũng hỗ trợ các dịch vụ broker thuê ngoài nếu đáp ứng đủ TLS, tài khoản riêng từng thiết bị và ACL theo topic (theo `docs/IOT_MQTT_SETUP.md`).
- **Về phía thiết bị ESP32 thực tế:** `[Cần thành viên phần cứng xác nhận]` Nếu mạch ESP32 đang nạp firmware cũ (trỏ vào `broker.hivemq.com:1883`) thì phải nạp lại firmware mới trỏ về Mosquitto TLS của nhóm (cổng `8883`, kèm chứng chỉ `ca.crt`) mới kết nối được với Backend hiện tại.

### Câu 2: Có dùng tài khoản và mật khẩu riêng cho thiết bị không?
- **Về phía hệ thống (đã xác minh trong repo):** **CÓ.** Cấu hình `deploy/mosquitto/mosquitto.conf` đặt `allow_anonymous false`, sử dụng `password_file` và `acl_file`. Mỗi thiết bị ESP32 được cấp một tài khoản riêng qua script `deploy/mqtt.sh user <device_uid>` (username trùng `device_uid`) và chỉ được phép ghi vào đúng topic của chính nó (`pattern write aegis/devices/%u/telemetry`), giúp thu hồi từng thiết bị khi cần và chống giả mạo thiết bị khác.
- **Về phía firmware đang chạy trên mạch:** `[Cần thành viên phần cứng xác nhận đã nạp username/password riêng vào firmware hay chưa]`.

### Câu 3: Lúc thử, backend AEGIS có nhận và lưu được số đo không, hay mới chỉ xem trên serial monitor hoặc công cụ MQTT?
- **Kiểm thử phần mềm trong repo:** Đã kiểm chứng thành công luồng Backend nhận gói MQTT và lưu vào bảng `esp32_telemetry_readings` trên MySQL thông qua bộ test tự động (`backend/checks/test_iot_mqtt.py`) và diễn tập `deploy/acceptance.py` (giả lập gửi bằng `mosquitto_pub`).
- **Thử nghiệm với mạch ESP32 thật:** Trong repository hiện **CHƯA ghi nhận** biên bản/log nghiệm thu với ESP32 thật. `[Cần nhóm phần cứng/vận hành điền rõ: lần thử với mạch thật gần nhất đã thấy số đo lưu vào DB / hiển thị trên API GET /api/iot/latest và Web Admin (/devices) chưa, hay mới dừng ở bước xem trên Serial Monitor / công cụ MQTT]`.

### Câu 4: Bao lâu gửi một lần, và đã chạy liên tục lâu nhất bao lâu?
- **Trong repository hiện tại:** **CHƯA có** số liệu chu kỳ gửi và thời lượng chạy liên tục của mạch ESP32 thật (các bài test 168 giờ hoặc kiểm tra định kỳ trong `tools/` đều là kịch bản mô phỏng phần mềm, không phải phần cứng thật).
- **Số liệu thực tế cần điền từ nhóm phần cứng:**
  - Chu kỳ gửi trên firmware: `[Điền vào đây, ví dụ: mỗi 5 giây / 30 giây / 1 phút]`
  - Thời gian chạy liên tục lâu nhất đã thử: `[Điền vào đây, ví dụ: ... phút / ... giờ, số gói gửi / số gói nhận]`

### Câu 5: Có ảnh chụp hoặc log của lần thử không? Code firmware đang để ở đâu?
- **Vị trí code firmware:** Hiện tại **KHÔNG CÓ** trong repository `AEGIS` (đã kiểm tra toàn bộ cây thư mục, không có file `.ino`, `.cpp` hay `platformio.ini`; tài liệu `docs/IOT_MQTT_SETUP.md` có yêu cầu đưa firmware vào repo kèm file mẫu nhưng chưa được đẩy lên). `[Cần thành viên phần cứng bổ sung đường dẫn/link lưu code firmware hoặc commit vào thư mục firmware/ của repo, lưu ý tách Wi-Fi và mật khẩu MQTT ra file cấu hình không commit]`.
- **Ảnh chụp / log lần thử:** Hiện **CHƯA được lưu** trong repo. `[Cần đính kèm ảnh chụp Serial Monitor, ảnh màn hình Web Admin (/devices) hoặc log mqtt-listener đã xóa mật khẩu trước khi nộp]`.

---

## 3. Việc cần làm để hoàn tất nghiệm thu ESP32 thật

1. Đưa code firmware ESP32 vào repo (kèm file cấu hình mẫu, không commit mật khẩu Wi-Fi và mật khẩu MQTT).
2. Cập nhật firmware kết nối đúng Mosquitto TLS cổng `8883` (nạp `ca.crt`, đồng bộ giờ NTP, dùng `username = device_uid` và mật khẩu riêng, gửi JSON có `observed_at`).
3. Đăng ký `device_uid` trong Web Admin trước khi thiết bị gửi số đo.
4. Chạy nghiệm thu đủ 7 mục theo `docs/IOT_MQTT_SETUP.md` (mục 5): kiểm tra TLS, kiểm tra ACL, đối chiếu số đo trên Serial Monitor với API `/api/iot/latest`, kiểm tra tự kết nối lại khi mất Wi-Fi/restart broker, chạy liên tục theo thời lượng chốt và lưu lại ảnh chụp + log đã ẩn mật khẩu.
