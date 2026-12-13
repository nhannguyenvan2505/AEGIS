-- Lưu mỗi ước lượng 72 giờ tới của từng thửa (mỗi thửa, mỗi giờ phát một bản) để đối chiếu với số đo thật
-- khi các giờ đó đã qua. `evaluation` được ghi một lần khi đủ cả cửa sổ. Không chứa dữ liệu cá nhân.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(23,'running');

CREATE TABLE esp32_projection_records (
  projection_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  plot_id CHAR(36) NOT NULL,
  issued_at VARCHAR(40) NOT NULL,
  horizon_hours INT NOT NULL,
  method VARCHAR(60) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  evaluation MEDIUMTEXT NULL,
  evaluated_at VARCHAR(40) NULL,
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_projection_plot_issue (plot_id, issued_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

UPDATE schema_versions SET status='complete' WHERE version=23;
