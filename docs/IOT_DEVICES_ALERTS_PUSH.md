# Thiết bị IoT, cảnh báo và push

Quyết định ngày 25/11/2026: admin đăng ký thiết bị trước; cảnh báo mức `high`, `medium`, mỗi thửa và mỗi bệnh tối
đa một lần trong 6 giờ (đổi ngày 04/12/2026: 24 giờ, xem "Cảnh báo"); push qua Expo cho chủ thửa; idempotency `running` hết hạn sau 5 phút. Cần MySQL.

## Cấp phát thiết bị

- ID thiết bị không phân biệt hoa thường, kể cả khi gán số đo vào thửa.
- Admin đăng ký: `POST /api/admin/devices` với trường mới `device_uid` (ID mà ESP32 gửi), cùng `season_id`,
  `device_code`, `sensor_type`. Đăng ký xong, số đo tự vào thửa đó. Quy tắc cũ vẫn áp dụng: mỗi thửa một thiết bị
  cho mỗi `sensor_type`. `PUT /api/admin/iot/bindings` cũng là thao tác gán của admin.
- Lỗi: `invalid_device_uid` (422), `device_uid_exists` (409), `device_bound_elsewhere` (409). Tiền tố `released:`
  được hệ thống giữ riêng.
- Khi có `device_uid` mà không gửi `source`, bản ghi là `field`; không có `device_uid` thì mặc định `mock` như cũ.

### Gỡ đăng ký để chuyển thiết bị

`POST /api/admin/devices/<id>/release` (vai trò admin, không cần body). Trả `{"released_device_uid": "..."}`.

- Giữ bản ghi và mọi dữ liệu đã lưu. Bản ghi mất ID phần cứng (đổi thành `released:<id>`), mất `sensor_type` (thửa
  cũ đăng ký được thiết bị mới cùng loại), chuyển `inactive`, và binding của ID đó bị xoá.
- Sau đó đăng ký lại `device_uid` cho mùa vụ khác bằng `POST /api/admin/devices`.
- Số đo cũ vẫn thuộc thửa cũ; chủ mới chỉ thấy số đo nhận sau khi đăng ký. Số đo đến trong lúc chưa đăng ký không
  gắn vào thửa nào.
- Lỗi: `404 not_found`; `409 nothing_to_release` (bản ghi mock, raw, không có ID phần cứng, hoặc đã gỡ).
- Chỉ gán đè bằng `PUT /api/admin/iot/bindings` **không** chuyển được quyền sở hữu: bản đăng ký vẫn ở thửa cũ.
- Thiết bị chỉ có binding, không có bản đăng ký, thì gỡ bằng `PUT /api/admin/iot/bindings` với `plot_id: null`.
- Chủ thửa gửi số đo qua `POST /api/iot/ingest` được ngay sau khi admin đăng ký, không cần tự gán thêm.
- Người dùng `PUT /api/iot/bindings`: chỉ được dùng thiết bị đã đăng ký cho thửa của mình, để chuyển giữa các thửa
  của mình. **Mới:** `404 device_not_registered`. Giữ nguyên: `409 device_already_bound`.
- Thiết bị đã claim trước đây vẫn dùng được, vì binding cũ được tính là đã gán.

## Cảnh báo

| Mức vi khí hậu | `alerts.severity` | Ghi cảnh báo |
|---|---|---|
| `high` (đạo ôn) | `high` | Có |
| `medium` (khô vằn) | `warning` | Có |
| `warning` (đốm nâu hoặc độ ẩm cao) | `info` | Có, **không gửi push** |
| `safe` | | Không |

Đổi ngày 02/12/2026: mọi mức mà Trang chủ mobile cảnh báo đều có trong danh sách cảnh báo (quyết định ngày
25/11/2026 trước đó bỏ qua mức `warning`). Cùng một bệnh trên cùng thửa chỉ ghi lại sau **24 giờ** (đổi ngày 04/12/2026, trước đó 6 giờ; D-15). Mức
độ ẩm cao không có bệnh cũng theo thời gian chờ này. Ngưỡng admin và ngưỡng nguy cơ dự báo vẫn chờ 6 giờ.

### Trạng thái kết nối thiết bị

- `device_offline` (`warning`): thiết bị im lặng quá 5 phút. Được ghi khi chủ thửa tải danh sách cảnh báo,
  hoặc ở mỗi lượt của tiến trình gửi push (mục "Gửi push"), tuỳ bên nào thấy trước.
- Thửa mà thiết bị đã bị chuyển đi (từng nhận số đo trong 24 giờ qua) cũng được ghi `device_offline`, với nội dung
  "thiết bị có thể đã được chuyển sang ruộng khác hoặc mất kết nối".
- `device_online` (`info`): tính theo **tài khoản chủ thửa**, không theo từng thửa. Phát khi (a) đây là số đo đầu tiên
  tài khoản nhận được từ thiết bị, kể cả lần chạy đầu ("Thiết bị IoT đã kết nối"), hoặc (b) số đo kết thúc một khoảng
  im lặng quá 5 phút của thiết bị trên bất kỳ thửa nào, nên chuyển thiết bị sang thửa khác không làm mất thông báo
  ("Thiết bị IoT đã kết nối lại"). Tính theo giờ Backend nhận. Nếu khoảng im lặng xảy ra trên chính thửa này và
  chưa được ghi thì Backend ghi bù `device_offline` cùng lúc. Cần migration 016.
- `device_offline` do tiến trình gửi push ghi thì có push "Thiết bị IoT mất kết nối" tới chủ thửa, nếu đợt im
  lặng chưa quá 24 giờ. Đợt cũ hơn (ví dụ thiết bị đã tắt từ trước khi bật push) chỉ ghi, không gửi. Ghi khi chủ
  thửa mở danh sách thì không gửi, vì họ đang xem. Mỗi đợt mất kết nối chỉ một cảnh báo.
- Cảnh báo cho thửa thiết bị đã rời đi cũng theo quy tắc push trên.
- `device_online` không gửi push.

Số đo có `observed_at` cũ hơn 6 giờ (gửi bù) không tạo cảnh báo vi khí hậu hay cảnh báo ngưỡng.

**Khoảng không có luật bệnh** (trên 26,5°C và dưới 28°C, độ ẩm từ 85%, ngoài khoảng đốm nâu): API trả
`alert.level = "warning"` với **`disease = null`**, tiêu đề "Theo dõi · Độ ẩm cao". Client không được giả định
mức `warning` luôn có tên bệnh. Mức này được ghi cảnh báo `info`. Ngưỡng của ba luật bệnh vẫn viết trong code và chưa
được người có chuyên môn bệnh lúa xác nhận trong hồ sơ.

### Ngưỡng do admin đặt

Dòng `alert_thresholds` đang bật với `metric` là `temperature` hoặc `humidity` tạo cảnh báo riêng
(`source_key = threshold:<id>`), bên cạnh luật bệnh:

- Phạm vi: có `plot_id` thì chỉ thửa đó; chỉ có `farm_id` thì mọi thửa của nông trại; không có cả hai thì mọi
  thửa. Các dòng khớp đều được áp dụng, không dòng nào ghi đè dòng khác.
- `severity` lấy từ dòng ngưỡng. `info` chỉ ghi cảnh báo, **không gửi push**.
- Thời gian chờ 6 giờ tính theo từng thửa và từng ngưỡng.
- `soil_moisture`, `soil_ph`, `confidence` chưa được dùng; `risk_probability` dùng cho dự báo (mục dưới). Tối đa
  50 ngưỡng cho một số đo.
- Ngưỡng toàn hệ thống đặt quá rộng sẽ tạo cảnh báo và push cho mọi thửa có thiết bị.

### Ngưỡng nguy cơ dự báo (`risk_probability`)

Chỉ chạy khi backend dùng MySQL (pilot hybrid). Mỗi dự báo pilot được chuyển sang MySQL (`app/mongo_delivery.py`,
`forecast_event`) có `status = forecast_ready` thì `app/risk_alerts.py`:

- ghi một dòng `risk_predictions` (bệnh `rice_blast`, `probability` = điểm mô hình, khung 72 giờ của dự báo,
  `risk_level`: dưới 0,25 `low`, dưới 0,5 `medium`, dưới 0,75 `high`, còn lại `critical`);
- so điểm với các dòng `alert_thresholds` đang bật có `metric = risk_probability`, cùng quy tắc phạm vi, `severity`,
  `info` không push và chờ 6 giờ như ngưỡng IoT ở trên; mỗi dòng khớp tạo cảnh báo `alert_type = high_risk`
  (`source_key = risk_threshold:<id>`, có `prediction_id`).

Dự báo thiếu dữ liệu (`insufficient_data`) không được ghi. Nội dung cảnh báo luôn nói đây là điểm mô hình thử nghiệm,
chưa hiệu chỉnh ngoài đồng, không phải chẩn đoán. Policy cảnh báo trong app của pilot
(`frontend/forecast_alert_policy.json`, ngưỡng cố định 0,5) giữ nguyên và chạy song song; hai nguồn có thể cùng báo
cho một dự báo.

## API cảnh báo cho người dùng

Bearer JWT, chỉ thấy cảnh báo của thửa mình. `id` chính là `data.alert_id` trong thông báo push.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/api/alerts?page=1&page_size=20&status=open&plot_id=<uuid>&from=<iso>&to=<iso>` | Mới nhất trước; mọi tham số đều tuỳ chọn |
| GET | `/api/alerts/<id>` | |
| POST | `/api/alerts/<id>/acknowledge` | `open` sang `acknowledged`; gọi lại vẫn trả 200 |

```json
{"success": true, "open_count": 2,
 "pagination": {"page": 1, "page_size": 20, "total": 2, "total_pages": 1, "has_next": false},
 "items": [{"id": 12, "plot_id": "<uuid>", "plot_name": "Ruộng 1", "farm_name": "Nông trại 1",
            "alert_type": "environment_anomaly", "severity": "warning",
            "title": "...", "message": "...", "status": "open",
            "generated_at": "2026-11-25T15:00:00+00:00", "resolved_at": null}]}
```

- `severity`: `info`, `warning`, `high`, `critical`. `status`: `open`, `acknowledged`, `resolved`.
- `open_count` tính theo bộ lọc `plot_id`, không theo `status`, `from` hay `to` (dùng cho huy hiệu số).
- `from` (tính cả) và `to` (không tính) lọc theo `generated_at`; phải là ISO 8601 có múi giờ. Mobile lọc một
  ngày bằng 00:00 giờ máy của ngày đó đến 00:00 ngày kế tiếp.
- Đánh dấu `resolved` vẫn là việc của admin.

| Status | `error.code` |
|---|---|
| 400 | `invalid_pagination`, `invalid_status`, `invalid_plot_id`, `invalid_time_range` |
| 401 | `unauthorized` |
| 404 | `alert_not_found`, `resource_not_found` (thửa không phải của mình) |
| 409 | `alert_resolved` |
| 429 | `rate_limit_exceeded` |
| 503 | `alerts_unavailable` (backend không dùng MySQL) |

## API push cho mobile

`POST /api/notifications/push-tokens` (Bearer):

```json
{"token": "ExponentPushToken[...]", "platform": "android"}
```

`DELETE /api/notifications/push-tokens` với `{"token": "ExponentPushToken[...]"}`.

| Status | `error.code` |
|---|---|
| 400 | `invalid_fields`, `invalid_push_token`, `invalid_platform` |
| 401 | `unauthorized` |
| 429 | `rate_limit_exceeded` |
| 503 | `push_unavailable` (backend không dùng MySQL) |

- Gọi `POST` sau mỗi lần đăng nhập và khi token đổi. Gọi `DELETE` **trước khi đăng xuất**; nếu không, máy vẫn
  nhận cảnh báo của tài khoản đó.
- Token thuộc tài khoản đăng ký gần nhất. Mỗi tài khoản tối đa 10 token đang hoạt động.
- Nội dung push: `title`, `body` là tiêu đề và thông điệp cảnh báo; `data = {"alert_id": 1, "plot_id": "<uuid>"}`.

App mobile tự làm các bước trên (`src/features/push`): xin quyền thông báo và gửi token sau khi đăng nhập, gỡ token
trước khi đăng xuất, chạm vào thông báo có `alert_id` thì mở màn Thông báo. App bỏ qua đăng ký, không báo lỗi, khi:

- chạy trên máy ảo, hoặc trong Expo Go trên Android (Expo Go không nhận push từ xa từ SDK 53, cần development build
  hoặc bản build);
- chưa có `projectId` của Expo (`extra.eas.projectId` trong `app.json`, có sau khi chạy `eas init`).

Để máy Android thật nhận push còn cần tải credential FCM của Firebase lên Expo (`eas credentials`). Các bước này
chưa làm trong repo.

## Gửi push

Tắt mặc định. Chạy tiến trình riêng cạnh backend:

```powershell
$env:AEGIS_PUSH_ENABLED = '1'
```

```powershell
& backend\.venv\Scripts\python.exe backend/database/deliver_push.py --poll 30
```

- Đặt `EXPO_ACCESS_TOKEN` nếu dự án Expo bật push security. App cần cấu hình credential push của Expo.
- Mỗi lượt, trước khi gửi, tiến trình kiểm mọi thiết bị đang im lặng và ghi `device_offline` (xem trên).
  Thiết bị im lặng được phát hiện trễ tối đa một chu kỳ `--poll`.
- Lỗi mạng, 429, 5xx: thử lại với backoff, tối đa 8 lần. Lỗi 4xx khác: `failed` ngay.
- Thông báo chờ quá 24 giờ bị đánh `failed: expired`, không gửi cảnh báo cũ.
- Receipt được kiểm sau 15 phút; `DeviceNotRegistered` sẽ tắt token.
- Gửi ít nhất một lần: tiến trình chết giữa lúc gửi và commit có thể gửi trùng.
- `ok` từ Expo không bảo đảm máy đã nhận.
