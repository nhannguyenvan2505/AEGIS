# BÁO CÁO TRIỂN KHAI TỔNG HỢP CHUỖI GIỜ ESP32 & DỰ BÁO NGUY CƠ BỆNH LÚA

*Dự án: AEGIS | Ngày lập: 05/12/2026 | Phạm vi: Phương án 2 — Nối số đo ESP32 SHT30 vào chuỗi theo giờ & đánh giá nguy cơ bệnh lúa*

---

## 1. Mục tiêu

Trước khi bổ sung, dữ liệu thật từ cảm biến **ESP32 + SHT30** (lưu trong bảng `esp32_telemetry_readings`) mới chỉ phục vụ hiển thị biểu đồ thời gian thực và cảnh báo ngưỡng tại từng điểm đo tức thời. Trong khi đó, bài toán dự báo bệnh lúa cần đánh giá theo **chuỗi thời gian nhiều giờ liên tục** thay vì một thời điểm đơn lẻ.

Bản triển khai này tạo cầu nối trực tiếp từ bảng `esp32_telemetry_readings` sang chuỗi tổng hợp theo từng giờ UTC và chấm điểm nguy cơ 3 bệnh lúa phổ biến dựa trên các tài liệu kỹ thuật nông nghiệp tham khảo.

---

## 2. Thành phần mã nguồn đã triển khai

| Thành phần | Đường dẫn | Vai trò |
|---|---|---|
| Module tổng hợp & chấm điểm | `backend/app/esp32_hourly_forecast.py` | Gom số đo ESP32 theo khung 1 giờ (`aggregate_esp32_hourly`) và tính điểm nguy cơ (`assess_hourly_disease_risk`). |
| Tích hợp truy vấn & API | `backend/app/iot_mqtt.py` | Thêm hàm `query_esp32_hourly_forecast` và endpoint `GET /api/iot/hourly-forecast`. |
| Bộ kiểm thử đơn vị | `backend/checks/test_esp32_hourly_forecast.py` | Kiểm tra xử lý thiếu dữ liệu (`insufficient_data`) và logic chấm điểm Đạo ôn, Khô vằn, Đốm nâu. |

---

## 3. Quy trình xử lý dữ liệu theo chuỗi giờ

1. **Truy vấn dữ liệu thật theo thửa ruộng:**
   - Endpoint `GET /api/iot/hourly-forecast` xác thực người dùng (`@require_auth`) và kiểm tra quyền sở hữu `plot_id` (`owned(db, 'plots', plot_id)`).
   - Lấy toàn bộ bản ghi trong bảng `esp32_telemetry_readings` thuộc `plot_id` (hoặc các thửa của người dùng) trong cửa sổ `hours` giờ gần nhất (mặc định `72` giờ, cho phép `1..168` giờ).
2. **Gom nhóm theo từng khung 1 giờ (`aggregate_esp32_hourly`):**
   - Chia cửa sổ `[end_hour - window_hours, end_hour)` thành từng khung 1 giờ UTC.
   - Lọc bỏ các bản ghi sai định dạng hoặc ngoài giới hạn kỹ thuật (`-50..60°C`, `0..100%`).
   - Mỗi khung giờ đạt tối thiểu `min_samples_per_hour` (mặc định `1` mẫu) được đánh dấu `status: "complete"` với `avg_temperature_c`, `min_temperature_c`, `max_temperature_c`, `avg_humidity_pct`, `sample_count`. Khung không có mẫu được đánh dấu `status: "missing"`.
   - Tính `coverage_ratio = complete_hours / window_hours`.
3. **Kiểm tra điều kiện đủ dữ liệu:**
   - Nếu số giờ có dữ liệu ít hơn `MIN_COMPLETE_HOURS = 6`, hệ thống trả về `status: "insufficient_data"` và `diseases: {}` (không nội suy hay mặc định nguy cơ thấp khi thiếu dữ liệu).

---

## 4. Nguồn tài liệu tham khảo & đối chiếu xác thực (3 link gốc)

Các ngưỡng nhiệt độ, độ ẩm và yếu tố nguy cơ trong báo cáo được đối chiếu trực tiếp từ 3 tài liệu kỹ thuật nông nghiệp sau:

| Bệnh | Tác nhân gây bệnh | Điều kiện nhiệt độ, độ ẩm & canh tác theo tài liệu gốc | Link nguồn xác thực |
|---|---|---|---|
| **Đạo ôn** (`rice_blast`) | Nấm *Pyricularia oryzae* | Thời tiết **ẩm, lạnh, sương mù nhiều**, nhiệt độ khoảng **20–28°C**; ruộng bón thừa đạm, gieo sạ dày, giống mẫn cảm (TBR 225, J02, Bắc thơm số 7, Nếp cái hoa vàng, BC15...). | [chuongmy.hanoi.gov.vn — Hướng dẫn nhận biết và phòng trừ bệnh đạo ôn](https://chuongmy.hanoi.gov.vn/van-hoa-xa-hoi/huong-dan-cach-nhan-biet-benh-dao-on-tren-lua-va-cach-phong-tru-2803260327182428702.htm) |
| **Khô vằn** (`sheath_blight`) | Nấm *Rhizoctonia solani* | Thời tiết **nóng ẩm**, nhiệt độ khoảng **18–34°C** (**thuận lợi nhất 24–32°C**), **độ ẩm cao**, mưa nhiều hoặc sương mù sáng sớm; ruộng sạ dày, thừa đạm, ngập nước sâu kéo dài. | [ducthanhagri.com — Bệnh khô vằn hại lúa](https://ducthanhagri.com/benh-kho-van-hai-lua/) |
| **Đốm nâu** (`brown_spot`) | Nấm *Bipolaris oryzae* (*Cochliobolus miyabeanus*) | Môi trường **ẩm ướt, mưa nhiều, độ ẩm không khí cao, sương mù**, nhiệt độ **26–30°C**; thường bùng phát trên **đất nghèo dinh dưỡng, phèn, mặn, thiếu Silic, Kali, Kẽm**, sạ dày. | [baominhagri.com — Bệnh đốm nâu trên lúa: nguyên nhân và giải pháp](https://baominhagri.com/benh-dom-nau-tren-lua-nguyen-nhan-va-giai-phap-phong-tru-hieu-qua) |

---

## 5. Tiêu chí chấm điểm theo chuỗi giờ trong code

Khi đạt tối thiểu 6 giờ có dữ liệu, `assess_hourly_disease_risk` tính `risk_score` (`0.0` – `1.0`) và phân mức `risk_level` (`low` < 0.25, `medium` < 0.50, `high` < 0.75, `critical` >= 0.75). *(Lưu ý: khoảng nhiệt độ/độ ẩm bám theo 3 tài liệu trên; còn công thức trọng số giờ liên tục và biên độ là luật kỹ thuật thử nghiệm, chưa hiệu chỉnh bằng dữ liệu nhãn bệnh ngoài đồng).*

| Bệnh | Ngưỡng chuỗi giờ áp dụng trong code | Yếu tố khuếch đại |
|---|---|---|
| **Đạo ôn** (`rice_blast`) | `20.0–28.0°C` và `RH >= 85%` (vùng tối ưu `24.0–28.0°C` và `RH >= 90%`) | Chuỗi giờ liên tục kéo dài + **biên độ nhiệt ngày–đêm `>= 8.0°C`** (`+0.10`) + **lượng mưa giả lập/đo được `>= 2.0 mm/h` kết hợp ẩm cao** (`<= +0.12`). |
| **Khô vằn** (`sheath_blight`) | `24.0–32.0°C` và `RH >= 88%` (vùng tối ưu `28.0–32.0°C` và `RH >= 95%`) | Chuỗi giờ liên tục kéo dài + **lượng mưa giả lập/đo được `>= 3.5 mm/h` kết hợp ẩm cao** (`<= +0.12`). |
| **Đốm nâu** (`brown_spot`) | `25.0–30.0°C` và `RH >= 78%` | Chuỗi giờ liên tục + **độ ẩm biến động `>= 15.0%`** (`+0.15`) + **lượng mưa giả lập/đo được `>= 2.0 mm/h` kết hợp ẩm cao** (`<= +0.10`). |

Mỗi bệnh trả về kèm danh sách `reasons` giải thích rõ số giờ đạt ngưỡng, chuỗi giờ liên tục dài nhất, biên độ nhiệt/ẩm và số giờ mưa ẩm kết hợp (`rain_humid_hours`). Khi thửa ruộng chưa có cảm biến mưa vật lý trong bảng `iot_sensor_readings`, Backend tự sinh xác định lượng mưa theo giờ (`0..15 mm`, `simulated_rainfall.py`) gắn với độ ẩm không khí (hoặc chuỗi dự phóng 72h) để bổ sung thông tin vào cảnh báo thời gian thực và `rainfall_summary` (`source: "simulated_from_humidity"`).

---

## 6. Cách gọi API & cấu trúc phản hồi

- **Request:**
  ```http
  GET /api/iot/hourly-forecast?plot_id=<UUID_THUA_RUONG>&hours=72
  Authorization: Bearer <access_token>
  ```
- **Các trường chính trong JSON trả về:**
  - `status`: `"forecast_ready"` hoặc `"insufficient_data"`
  - `source`: `"esp32_hourly"`, `is_mock`: `false`, `field_validated`: `false`
  - `coverage`: `{ window_start, window_end, window_hours, complete_hours, missing_hours, coverage_ratio }`
  - `diurnal_swing_c`, `humidity_swing_pct`: biên độ nhiệt và độ ẩm trong 24h gần nhất
  - `diseases`: `{ rice_blast, sheath_blight, brown_spot }` (mỗi mục gồm `risk_score`, `risk_level`, `matching_hours`, `max_consecutive_hours`, `reasons`)
  - `hourly_series`: danh sách từng khung giờ (`start_at`, `status`, `sample_count`, `avg_temperature_c`, `min_temperature_c`, `max_temperature_c`, `avg_humidity_pct`)

---

## 7. Kết quả kiểm thử & Giới hạn

- **Đã kiểm tra trên máy:**
  - `python -m py_compile` cho `backend/app/esp32_hourly_forecast.py`, `backend/app/iot_mqtt.py`, `backend/checks/test_esp32_hourly_forecast.py`, `backend/checks/test_iot_mqtt.py`: **Đạt**.
  - `python -m unittest backend.checks.test_esp32_hourly_forecast -v`: **3/3 test đạt (`OK`)**.
- **Chưa chạy được tại local:** `backend/checks/test_iot_mqtt.py` chưa chạy trên máy hiện tại do chưa cài `backend\.venv` (thiếu thư viện `jwt`); cần chạy lại trên môi trường `.venv` / Docker / CI.
- **Giới hạn nghiệp vụ:** Mô hình chấm điểm hiện tại dựa trên luật nông học từ số đo nhiệt độ/độ ẩm SHT30 (`field_validated: false`), chưa hiệu chỉnh trọng số bằng dữ liệu nhãn bệnh thực tế ngoài đồng và chưa tự động kết hợp các biến canh tác (giống lúa, lượng đạm, pH đất).

