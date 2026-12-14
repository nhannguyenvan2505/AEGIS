# Cải thiện AI bằng ảnh người dùng (có người duyệt)

AI **không tự học**: model chỉ đổi khi một người huấn luyện lại ngoại tuyến và model mới đạt tiêu chí.

## Luồng

1. Người dùng bật **Cá nhân → Góp ảnh cải thiện AI** (mặc định tắt). Chỉ ảnh quét từ lúc bật được dùng.
2. Quản trị viên mở web admin → **Ảnh huấn luyện**, bấm **Giữ** hoặc **Loại**. Ảnh không phát hiện được gì hoặc kém chắc chắn đứng đầu.
3. Bấm **Tải bộ ảnh đã giữ**: file zip ảnh JPEG đã gỡ EXIF/GPS, không kèm danh tính (tối đa 500 ảnh).
4. Vẽ khung (giữ thư mục ngoài repo):

       python tools/label_training_images.py page aegis-anh-huan-luyen.zip D:\AEGIS-AI\anh_nguoi_dung\lo1
       python tools/label_training_images.py labels D:\AEGIS-AI\anh_nguoi_dung\lo1 khung.json

5. Huấn luyện lại với tập train V4 cộng lô mới; chỉ thay model nếu đạt tiêu chí **viết trước** trên bộ test cố định.

Gợi ý của model nằm trong `manifest.json`, **không** dùng làm nhãn: model sẽ học lại lỗi của chính nó.

## API

| Đường dẫn | Ai | Việc |
|---|---|---|
| `GET/PUT /api/auth/image-consent` | người dùng | đọc hoặc đổi `{"consented": true/false}` |
| `GET /api/admin/training-images?status=pending\|accepted\|rejected` | admin | hàng chờ |
| `GET /api/admin/training-images/<id>/image` | admin | ảnh đã gỡ thông tin |
| `PUT /api/admin/training-images/<id>` | admin | `{"decision": "accepted"\|"rejected"}` |
| `GET /api/admin/training-images/export` | admin | tải zip |

## Triển khai

Backup, chạy `backend/database/migrate.py` (migration **025**), cài lại `backend/requirements.txt` (thêm Pillow), rồi khởi động lại backend. Chưa chạy migration thì backend MySQL không khởi động.

## Giới hạn

- Rút đồng ý loại ảnh khỏi hàng chờ và các lần tải sau; không thu hồi được file zip đã tải hay model đã huấn luyện.
- Ảnh cần được giữ trên ổ đĩa bền của máy chủ; máy chủ xóa ổ khi deploy lại thì ảnh cũ mất.
- Chưa có văn bản điều khoản riêng tư đầy đủ; chỉ có lời giải thích ngắn cạnh công tắc.
