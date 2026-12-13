-- Lưu mỗi lần đánh giá đợt xâm nhiễm của từng thửa (mỗi thửa, mỗi giờ phát một bản) và các bệnh
-- người dùng ghi nhận trên thửa, để đối chiếu khoảng ngày triệu chứng đã dự báo với thực tế.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(24,'running');

CREATE TABLE esp32_infection_forecasts (
  forecast_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  plot_id CHAR(36) NOT NULL,
  issued_at VARCHAR(40) NOT NULL,
  season VARCHAR(20) NOT NULL,
  payload MEDIUMTEXT NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_infection_plot_issue (plot_id, issued_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE plot_disease_observations (
  observation_id BIGINT PRIMARY KEY AUTO_INCREMENT,
  plot_id CHAR(36) NOT NULL,
  disease VARCHAR(30) NOT NULL,
  observed_on CHAR(10) NOT NULL,
  source VARCHAR(20) NOT NULL,
  analysis_id CHAR(36) NULL,
  note VARCHAR(200) NULL,
  created_at VARCHAR(40) NOT NULL,
  UNIQUE KEY uq_observation (plot_id, disease, observed_on, source),
  INDEX idx_observation_plot_date (plot_id, observed_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

UPDATE schema_versions SET status='complete' WHERE version=24;
