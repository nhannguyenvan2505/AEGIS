-- "Latest reading per device" for a farm owner read every reading of the owner's
-- plots. With (device_uid, plot_id, reading_id) MySQL jumps to the last reading of
-- each device and plot (the query groups by both). Do not lead it with plot_id: the
-- plot report then picks this index for its time range and runs twice as slow.
INSERT INTO schema_versions VALUES(22,'running');
ALTER TABLE esp32_telemetry_readings ADD INDEX idx_esp32_device_plot_latest(device_uid,plot_id,reading_id);
UPDATE schema_versions SET status='complete' WHERE version=22;
