-- Keep soft-deleted cycles and their dependent history after plot removal.
INSERT INTO schema_versions VALUES (29,'running');
ALTER TABLE crop_cycles MODIFY field_id INT NULL;
UPDATE schema_versions SET status='complete' WHERE version=29;
