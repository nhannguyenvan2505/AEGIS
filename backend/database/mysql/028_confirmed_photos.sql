-- Ảnh quản trị viên đã xác nhận bệnh. Lưu ảnh thu nhỏ 64x64 để nhận ra đúng bức ảnh đó khi quét lại;
-- chỉ được dùng khi chủ ảnh còn đang đồng ý (lọc lúc tra cứu).
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(28,'running');

CREATE TABLE confirmed_photos (
  analysis_external_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  label VARCHAR(20) NOT NULL,
  thumbnail BLOB NOT NULL,
  aspect_ratio DOUBLE NOT NULL,
  confirmed_by CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  confirmed_at VARCHAR(40) NOT NULL,
  CHECK(label IN ('rice_blast','brown_spot','sheath_blight','healthy','other'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

UPDATE schema_versions SET status='complete' WHERE version=28;
