CREATE TABLE IF NOT EXISTS customer_provisioning.installer_audit_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  institution_id text NOT NULL,
  actor_id text NOT NULL,
  correlation_id text NOT NULL,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS installer_audit_timeline_idx
  ON customer_provisioning.installer_audit_events (institution_id, occurred_at, event_id);
REVOKE ALL ON customer_provisioning.installer_audit_events FROM PUBLIC;
