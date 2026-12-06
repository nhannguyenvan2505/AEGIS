-- Lưu cấu hình từ xa (chu kỳ gửi, SSID mục tiêu, trạng thái xác nhận) cho mạch ESP32.
-- Mật khẩu Wi-Fi không bao giờ được lưu vào cơ sở dữ liệu.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(21,'running');

CREATE TABLE esp32_device_configs (
  device_uid VARCHAR(100) NOT NULL PRIMARY KEY,
  interval_ms INT NULL,
  desired_ssid VARCHAR(64) NULL,
  last_ack_status VARCHAR(40) NULL,
  last_ack_ssid VARCHAR(64) NULL,
  last_ack_interval_ms INT NULL,
  updated_at DATETIME(6) NOT NULL,
  acked_at DATETIME(6) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

UPDATE schema_versions SET status='complete' WHERE version=21;
