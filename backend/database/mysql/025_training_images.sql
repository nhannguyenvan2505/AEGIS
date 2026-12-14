-- Người dùng đồng ý cho dùng ảnh quét để cải thiện AI (mặc định không; có dòng = đang đồng ý)
-- và quyết định giữ/loại của quản trị viên cho từng ảnh. Chỉ ảnh chụp từ lúc đồng ý được dùng.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(25,'running');

CREATE TABLE user_image_consents (
  user_external_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  consented_at VARCHAR(40) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE training_image_reviews (
  analysis_external_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  decision VARCHAR(10) NOT NULL,
  note VARCHAR(200) NULL,
  reviewed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  reviewed_at VARCHAR(40) NOT NULL,
  CHECK(decision IN ('accepted','rejected'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

UPDATE schema_versions SET status='complete' WHERE version=25;
