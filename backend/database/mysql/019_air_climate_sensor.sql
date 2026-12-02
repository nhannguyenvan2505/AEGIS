-- Thêm loại thiết bị tích hợp `air_climate` (nhiệt độ + độ ẩm không khí trên cùng một mạch) vào iot_devices.sensor_type.
-- Chỉ mở rộng ENUM: giữ nguyên bốn giá trị cũ nên không đổi dữ liệu hiện có. Áp dụng bằng database/migrate.py.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(19,'running');

SET @ddl = IF((SELECT COLUMN_TYPE FROM information_schema.columns
  WHERE table_schema=DATABASE() AND table_name='iot_devices' AND column_name='sensor_type') LIKE '%air_climate%',
  'DO 0',
  'ALTER TABLE iot_devices MODIFY COLUMN sensor_type ENUM(''temperature'',''humidity'',''soil_ph'',''rainfall'',''air_climate'') NULL');
PREPARE migration_step FROM @ddl;
EXECUTE migration_step;
DEALLOCATE PREPARE migration_step;

UPDATE schema_versions SET status='complete' WHERE version=19;
