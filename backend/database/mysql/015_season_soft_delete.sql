-- A farmer can delete an ended season. The row stays, hidden from the farmer API,
-- because devices, forecasts and follow-up records still refer to it.
INSERT INTO schema_versions VALUES(15,'running');
ALTER TABLE crop_cycles ADD deleted_at VARCHAR(40) NULL;
UPDATE schema_versions SET status='complete' WHERE version=15;
