# Thiết bị ảo

Thiết bị ảo là thiết bị đăng ký với nguồn `synthetic`. Số đo của chúng đi cùng luồng với mạch thật:
MQTT → backend → MySQL. Cần chạy migration 020 trước.

Chạy từ thư mục gốc `AEGIS`:

```powershell
# Gửi số đo liên tục (giữ cửa sổ này mở, Ctrl+C để dừng)
& .\backend\.venv\Scripts\python.exe tools\virtual_nodes\simulator.py

# Tạo 30 ngày lịch sử
& .\backend\.venv\Scripts\python.exe tools\virtual_nodes\seed_history.py --days 30

# Xoá toàn bộ số đo ảo
& .\backend\.venv\Scripts\python.exe tools\virtual_nodes\seed_history.py --delete
```

Thêm `--device MA_THIET_BI` để chỉ chạy một thiết bị.

## Thêm thiết bị ảo cho ruộng khác

Đăng ký thiết bị với nguồn `synthetic`, loại `soil_ph`, `rainfall` hoặc `air_climate`, kèm `device_uid`
chưa dùng. Simulator tự nhận ở chu kỳ kế tiếp. Mỗi ruộng chỉ có một thiết bị cho mỗi thông số.

## Lưu ý

- Số đo ảo `air_climate` gửi qua MQTT sinh cảnh báo và thông báo thật cho chủ ruộng. Lịch sử seed thì không.
- Khi thay bằng mạch thật: dừng giả lập, chạy `--delete` cho mã đó rồi đổi nguồn thiết bị.
- Broker hiện dùng là broker công cộng, ai biết topic cũng gửi được. Chỉ dùng cho demo.
