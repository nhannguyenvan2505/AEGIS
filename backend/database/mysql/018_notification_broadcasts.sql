-- Thông báo do admin soạn (gửi toàn bộ người dùng hoặc chủ sở hữu của các nông trại được chọn).
-- Mỗi người nhận có một dòng `in_app` (luôn xem được trong app) và, nếu có push token đang hoạt động,
-- thêm một dòng `push` để tiến trình gửi Expo xử lý. Các dòng cùng một đợt gửi có chung broadcast_id.
-- Thông báo cũ (sinh từ cảnh báo) mang category='alert' và không có broadcast_id.
INSERT INTO schema_versions VALUES(18,'running');
ALTER TABLE notifications
 ADD COLUMN category ENUM('alert','system','maintenance','advisory','announcement') NOT NULL DEFAULT 'alert',
 ADD COLUMN created_by INT NULL,
 ADD COLUMN broadcast_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD INDEX idx_notifications_broadcast(broadcast_id),
 ADD INDEX idx_notifications_inbox(user_id,channel,created_at),
 ADD FOREIGN KEY(created_by) REFERENCES users(user_id) ON DELETE SET NULL;
-- broadcast_id do client sinh ra làm khóa chính: bấm đúp hoặc gửi lại cùng một yêu cầu không gửi hai lần.
-- Không có sửa tại chỗ hay xóa: "sửa" là soạn một đợt gửi MỚI, trỏ về đợt cũ bằng parent_broadcast_id;
-- đợt cũ và thông báo đã gửi giữ nguyên.
CREATE TABLE notification_broadcasts(
 broadcast_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 title VARCHAR(200) NOT NULL, message TEXT NOT NULL,
 category ENUM('system','maintenance','advisory','announcement') NOT NULL,
 scope ENUM('all','farms') NOT NULL, farm_ids JSON NULL,
 recipient_count INT NOT NULL, push_count INT NOT NULL DEFAULT 0,
 parent_broadcast_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
 created_by INT NULL, created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 FOREIGN KEY(created_by) REFERENCES users(user_id) ON DELETE SET NULL,
 FOREIGN KEY(parent_broadcast_id) REFERENCES notification_broadcasts(broadcast_id) ON DELETE SET NULL,
 INDEX idx_broadcasts_created(created_at)
) ENGINE=InnoDB;
UPDATE schema_versions SET status='complete' WHERE version=18;
