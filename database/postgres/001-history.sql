-- PostgreSQL/Supabase stage 1: private observation and forecast archive.
-- This is not an auth migration. No sample readings or seed users are created.
CREATE SCHEMA heatsafe;
REVOKE ALL ON SCHEMA heatsafe FROM PUBLIC;

CREATE TABLE heatsafe.schema_version (
  version integer PRIMARY KEY,
  checksum char(64) NOT NULL,
  applied_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE heatsafe.risk_classifications (
  code varchar(32) PRIMARY KEY,
  label varchar(64) NOT NULL,
  minimum_c numeric(5,1),
  maximum_exclusive_c numeric(5,1)
);
INSERT INTO heatsafe.risk_classifications (code, label, minimum_c, maximum_exclusive_c) VALUES
('below-caution', 'Below caution range', NULL, 27),
('caution', 'Caution', 27, 33),
('extreme-caution', 'Extreme caution', 33, 42),
('danger', 'Danger', 42, 52),
('extreme-danger', 'Extreme danger', 52, NULL),
('unavailable', 'Unavailable', NULL, NULL);

CREATE TABLE heatsafe.sensor_nodes (
  id varchar(128) PRIMARY KEY,
  name varchar(255) NOT NULL,
  latitude numeric(10,7) CHECK (latitude BETWEEN -90 AND 90),
  longitude numeric(10,7) CHECK (longitude BETWEEN -180 AND 180),
  coordinate_system varchar(16),
  last_received_at timestamptz(3),
  sampling_interval_seconds integer CHECK (sampling_interval_seconds BETWEEN 5 AND 3600),
  CHECK ((latitude IS NULL AND longitude IS NULL AND coordinate_system IS NULL) OR
         (latitude IS NOT NULL AND longitude IS NOT NULL AND coordinate_system IS NOT NULL AND coordinate_system = 'WGS84'))
);

CREATE TABLE heatsafe.sensor_readings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_id varchar(128) NOT NULL REFERENCES heatsafe.sensor_nodes(id),
  received_at timestamptz(3) NOT NULL,
  measured_at timestamptz(3),
  temperature_c numeric(5,2) NOT NULL CHECK (temperature_c BETWEEN -50 AND 80),
  humidity_pct numeric(5,2) NOT NULL CHECK (humidity_pct BETWEEN 0 AND 100),
  heat_index_c numeric(7,2) NOT NULL CHECK (heat_index_c > '-Infinity'::numeric AND heat_index_c < 'Infinity'::numeric),
  risk_category varchar(32) NOT NULL REFERENCES heatsafe.risk_classifications(code),
  battery_pct numeric(5,2) CHECK (battery_pct BETWEEN 0 AND 100),
  signal_pct numeric(5,2) CHECK (signal_pct BETWEEN 0 AND 100),
  solar_charging boolean,
  provenance varchar(255) NOT NULL
);
CREATE INDEX readings_node_time ON heatsafe.sensor_readings (node_id, received_at, id);
CREATE INDEX readings_time ON heatsafe.sensor_readings (received_at, id);

CREATE TABLE heatsafe.predicted_heat_index (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  node_id varchar(128) NOT NULL REFERENCES heatsafe.sensor_nodes(id),
  source_reading_id bigint NOT NULL REFERENCES heatsafe.sensor_readings(id),
  issued_at timestamptz(3) NOT NULL,
  target_at timestamptz(3) NOT NULL,
  horizon_minutes integer NOT NULL CHECK (horizon_minutes > 0),
  heat_index_c numeric(7,2) NOT NULL CHECK (heat_index_c > '-Infinity'::numeric AND heat_index_c < 'Infinity'::numeric),
  risk_category varchar(32) NOT NULL REFERENCES heatsafe.risk_classifications(code),
  model_version varchar(128) NOT NULL,
  method varchar(255) NOT NULL,
  training_provenance jsonb,
  validation_status varchar(16) NOT NULL DEFAULT 'unvalidated' CHECK (validation_status IN ('unvalidated', 'validated')),
  CHECK (target_at > issued_at)
);
CREATE INDEX forecasts_node_time ON heatsafe.predicted_heat_index (node_id, issued_at, id);
CREATE INDEX forecasts_time ON heatsafe.predicted_heat_index (issued_at, id);

REVOKE ALL ON ALL TABLES IN SCHEMA heatsafe FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA heatsafe FROM PUBLIC;
