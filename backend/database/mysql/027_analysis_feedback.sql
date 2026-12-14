-- Người dùng báo kết quả quét sai và đáp án họ cho là đúng. Chỉ là gợi ý cho người duyệt ảnh,
-- không đổi kết quả đã lưu và không phải nhãn huấn luyện.
SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES(27,'running');

CREATE TABLE analysis_feedback (
  analysis_external_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  answer VARCHAR(20) NOT NULL,
  created_at VARCHAR(40) NOT NULL,
  CHECK(answer IN ('rice_blast','brown_spot','sheath_blight','healthy','other','unsure'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

UPDATE schema_versions SET status='complete' WHERE version=27;
