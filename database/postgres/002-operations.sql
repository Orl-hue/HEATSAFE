-- Lossless operational migration. Existing domain documents remain JSONB while
-- readings/forecasts retain the relational tables from migration 1.
CREATE TABLE heatsafe.app_documents (
  key text PRIMARY KEY CHECK (key IN ('state', 'config', 'users', 'auth-limits')),
  value jsonb NOT NULL,
  updated_at timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((key = 'auth-limits' AND jsonb_typeof(value) = 'array') OR
         (key <> 'auth-limits' AND jsonb_typeof(value) = 'object'))
);
-- TEXT preserves property ordering used by the existing journal's hash chain.
CREATE TABLE heatsafe.operation_events (
  sequence bigint PRIMARY KEY CHECK (sequence > 0),
  record text NOT NULL CHECK (octet_length(record) BETWEEN 1 AND 262144),
  CHECK ((record::jsonb ->> 'sequence')::bigint = sequence)
);
REVOKE ALL ON heatsafe.app_documents, heatsafe.operation_events FROM PUBLIC;
