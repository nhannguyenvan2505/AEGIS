SET NAMES utf8mb4;
INSERT INTO schema_versions VALUES (26, 'running');

CREATE TABLE personal_tasks (
    id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
    user_id INT NOT NULL,
    description VARCHAR(500) NOT NULL,
    due_date DATE NOT NULL,
    done BOOLEAN NOT NULL DEFAULT FALSE,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    FOREIGN KEY (user_id) REFERENCES users(user_id) ON DELETE CASCADE,
    INDEX idx_tasks_owner (user_id, done, due_date, created_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

UPDATE schema_versions SET status='complete' WHERE version=26;
