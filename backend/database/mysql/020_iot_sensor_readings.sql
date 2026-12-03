-- Số đo cảm biến ngoài mạch nhiệt độ/độ ẩm (pH đất, lượng mưa): mỗi dòng một thông số.
-- Chỉ thêm bảng mới, không đổi bảng hay dữ liệu hiện có. Áp dụng bằng database/migrate.py.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(20,'running');

CREATE TABLE iot_sensor_readings (
  reading_id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_uid VARCHAR(100) NOT NULL,
  plot_id CHAR(36) NULL,
  metric ENUM('soil_ph','rainfall') NOT NULL,
  -- pH tại thời điểm đo, hoặc số mm mưa rơi kể từ bản tin trước.
  value DOUBLE NOT NULL,
  topic VARCHAR(200) NOT NULL DEFAULT '',
  source VARCHAR(30) NOT NULL DEFAULT 'esp32_mqtt',
  observed_at DATETIME(6) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_sensor_reading (device_uid, metric, observed_at),
  KEY idx_sensor_plot_time (plot_id, metric, observed_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

UPDATE schema_versions SET status='complete' WHERE version=20;
