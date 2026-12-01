-- A device sending readings again after an outage is listed as its own alert.
INSERT INTO schema_versions VALUES(16,'running');
ALTER TABLE alerts
 MODIFY alert_type ENUM('environment_anomaly','disease_detected','high_risk','device_offline','device_online') NOT NULL;
UPDATE schema_versions SET status='complete' WHERE version=16;
