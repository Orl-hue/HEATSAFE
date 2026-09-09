-- MySQL 8.0.16+ schema foundation. NOT used by the application runtime yet.
-- All DATETIME values are UTC. Pressure is intentionally excluded.
-- No DROP, DELETE, automatic retention, seed accounts, or fabricated readings.
CREATE TABLE risk_classifications (
  code VARCHAR(32) PRIMARY KEY,
  label VARCHAR(64) NOT NULL,
  minimum_c DECIMAL(5,1) NULL,
  maximum_exclusive_c DECIMAL(5,1) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

INSERT INTO risk_classifications (code, label, minimum_c, maximum_exclusive_c) VALUES
('below-caution', 'Below caution range', NULL, 27),
('caution', 'Caution', 27, 33),
('extreme-caution', 'Extreme caution', 33, 42),
('danger', 'Danger', 42, 52),
('extreme-danger', 'Extreme danger', 52, NULL),
('unavailable', 'Unavailable', NULL, NULL);

CREATE TABLE users (
  id VARCHAR(128) PRIMARY KEY,
  username VARCHAR(128) NOT NULL UNIQUE,
  password_salt VARCHAR(128) NOT NULL,
  password_hash VARCHAR(256) NOT NULL,
  role ENUM('administrator','operator','viewer') NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  session_version BIGINT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME(3) NULL,
  updated_at DATETIME(3) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE sensor_nodes (
  id VARCHAR(128) PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  latitude DECIMAL(10,7) NULL,
  longitude DECIMAL(10,7) NULL,
  coordinate_system VARCHAR(16) NULL,
  last_received_at DATETIME(3) NULL,
  sampling_interval_seconds INT UNSIGNED NULL,
  CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  CHECK ((latitude IS NULL AND longitude IS NULL AND coordinate_system IS NULL) OR
         (latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_system IS NOT NULL AND coordinate_system = 'WGS84')),
  CHECK (sampling_interval_seconds IS NULL OR sampling_interval_seconds BETWEEN 5 AND 3600)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Temperature, humidity and calculated HI share a record to preserve pairing.
CREATE TABLE sensor_readings (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  node_id VARCHAR(128) NOT NULL,
  received_at DATETIME(3) NOT NULL,
  measured_at DATETIME(3) NULL,
  temperature_c DECIMAL(5,2) NOT NULL,
  humidity_pct DECIMAL(5,2) NOT NULL,
  heat_index_c DECIMAL(7,2) NOT NULL,
  risk_category VARCHAR(32) NOT NULL,
  battery_pct DECIMAL(5,2) NULL,
  signal_pct DECIMAL(5,2) NULL,
  solar_charging BOOLEAN NULL,
  provenance VARCHAR(255) NOT NULL,
  FOREIGN KEY (node_id) REFERENCES sensor_nodes(id),
  FOREIGN KEY (risk_category) REFERENCES risk_classifications(code),
  INDEX readings_node_time (node_id, received_at, id),
  INDEX readings_time (received_at, id),
  CHECK (temperature_c BETWEEN -50 AND 80),
  CHECK (humidity_pct BETWEEN 0 AND 100),
  CHECK (battery_pct IS NULL OR battery_pct BETWEEN 0 AND 100),
  CHECK (signal_pct IS NULL OR signal_pct BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE predicted_heat_index (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  node_id VARCHAR(128) NOT NULL,
  source_reading_id BIGINT UNSIGNED NULL,
  issued_at DATETIME(3) NOT NULL,
  target_at DATETIME(3) NOT NULL,
  horizon_minutes INT UNSIGNED NOT NULL,
  heat_index_c DECIMAL(7,2) NOT NULL,
  risk_category VARCHAR(32) NOT NULL,
  model_version VARCHAR(128) NOT NULL,
  method VARCHAR(255) NOT NULL,
  training_provenance JSON NULL,
  validation_status ENUM('unvalidated','validated') NOT NULL DEFAULT 'unvalidated',
  FOREIGN KEY (node_id) REFERENCES sensor_nodes(id),
  FOREIGN KEY (source_reading_id) REFERENCES sensor_readings(id),
  FOREIGN KEY (risk_category) REFERENCES risk_classifications(code),
  INDEX forecasts_node_time (node_id, issued_at, id),
  CHECK (target_at > issued_at),
  CHECK (horizon_minutes > 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE alert_history (
  id VARCHAR(128) PRIMARY KEY,
  node_id VARCHAR(128) NOT NULL,
  source_kind ENUM('observed','predicted','device-health') NOT NULL,
  reading_id BIGINT UNSIGNED NULL,
  prediction_id BIGINT UNSIGNED NULL,
  severity VARCHAR(32) NOT NULL,
  status VARCHAR(32) NOT NULL,
  opened_at DATETIME(3) NOT NULL,
  details JSON NOT NULL,
  FOREIGN KEY (node_id) REFERENCES sensor_nodes(id),
  FOREIGN KEY (reading_id) REFERENCES sensor_readings(id),
  FOREIGN KEY (prediction_id) REFERENCES predicted_heat_index(id),
  INDEX alerts_node_time (node_id, opened_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE email_logs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  alert_id VARCHAR(128) NULL,
  occurred_at DATETIME(3) NOT NULL,
  status VARCHAR(32) NOT NULL,
  recipient VARCHAR(320) NOT NULL,
  details JSON NOT NULL,
  FOREIGN KEY (alert_id) REFERENCES alert_history(id),
  INDEX email_time (occurred_at, id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE system_settings (
  setting_key VARCHAR(128) PRIMARY KEY,
  setting_value JSON NOT NULL,
  updated_at DATETIME(3) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

-- Preserve the original journal sequence, hashes and payload on future import.
CREATE TABLE audit_events (
  sequence BIGINT UNSIGNED PRIMARY KEY,
  previous_hash VARCHAR(64) NOT NULL,
  event_hash CHAR(64) NOT NULL UNIQUE,
  occurred_at DATETIME(3) NOT NULL,
  actor VARCHAR(255) NOT NULL,
  action VARCHAR(128) NOT NULL,
  details JSON NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;

CREATE TABLE email_outbox (
  id VARCHAR(128) PRIMARY KEY,
  deduplication_key VARCHAR(255) NULL UNIQUE,
  queued_at DATETIME(3) NOT NULL,
  expires_at DATETIME(3) NOT NULL,
  status VARCHAR(32) NOT NULL,
  payload JSON NOT NULL,
  INDEX outbox_pending (status, expires_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin;
