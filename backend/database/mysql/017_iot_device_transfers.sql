-- Chuyển thiết bị IoT giữa các ruộng của cùng một chủ sở hữu: lưu lịch sử và đặt ngưỡng "online".
-- Thiết bị giữ nguyên một bản ghi iot_devices (quan hệ 1-1 với ruộng); bảng này chỉ ghi lại từng lần chuyển.
-- Tên ruộng được chụp lại để lịch sử vẫn đọc được khi ruộng bị đổi tên hoặc xóa.
INSERT INTO schema_versions VALUES(17,'running');
CREATE TABLE iot_device_transfers(
 transfer_id BIGINT PRIMARY KEY AUTO_INCREMENT,
 device_id INT NOT NULL,
 from_field_id INT NULL, from_field_name VARCHAR(150) NULL,
 to_field_id INT NULL, to_field_name VARCHAR(150) NOT NULL,
 from_crop_cycle_id INT NULL, to_crop_cycle_id INT NULL,
 transferred_by INT NULL, reason VARCHAR(500) NULL,
 transferred_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
 FOREIGN KEY(device_id) REFERENCES iot_devices(device_id) ON DELETE CASCADE,
 FOREIGN KEY(from_field_id) REFERENCES farm_fields(field_id) ON DELETE SET NULL,
 FOREIGN KEY(to_field_id) REFERENCES farm_fields(field_id) ON DELETE SET NULL,
 FOREIGN KEY(transferred_by) REFERENCES users(user_id) ON DELETE SET NULL,
 INDEX idx_transfers_device_time(device_id,transferred_at),
 INDEX idx_transfers_to_field(to_field_id)
) ENGINE=InnoDB;
INSERT INTO system_settings(setting_key,setting_value,value_type,description)
VALUES('iot_online_threshold_minutes','10','integer','Thiết bị IoT có tín hiệu trong số phút này được coi là online')
ON DUPLICATE KEY UPDATE setting_key=setting_key;
UPDATE schema_versions SET status='complete' WHERE version=17;
