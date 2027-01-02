CREATE SCHEMA IF NOT EXISTS customer_provisioning;

CREATE TABLE IF NOT EXISTS customer_provisioning.institution_config_revisions (
  institution_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  schema_version text NOT NULL,
  content jsonb NOT NULL,
  content_digest char(64) NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  status text NOT NULL CHECK (status IN ('draft','approved','superseded','rejected')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by text,
  approved_at timestamptz,
  PRIMARY KEY (institution_id, revision),
  CHECK ((status = 'approved') = (approved_by IS NOT NULL AND approved_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS institution_config_revisions_status_idx
  ON customer_provisioning.institution_config_revisions (institution_id, status, revision DESC);

CREATE TABLE IF NOT EXISTS customer_provisioning.provisioning_operations (
  operation_id text PRIMARY KEY,
  deployment_id text NOT NULL,
  institution_id text NOT NULL,
  config_revision integer NOT NULL,
  plan_digest char(64) NOT NULL CHECK (plan_digest ~ '^[a-f0-9]{64}$'),
  plan jsonb NOT NULL,
  state text NOT NULL CHECK (state IN ('provisioning','ready','failed-retryable','failed-terminal')),
  created_by text NOT NULL,
  correlation_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (operation_id, institution_id),
  FOREIGN KEY (institution_id, config_revision)
    REFERENCES customer_provisioning.institution_config_revisions (institution_id, revision)
);

CREATE TABLE IF NOT EXISTS customer_provisioning.provisioning_steps (
  operation_id text NOT NULL REFERENCES customer_provisioning.provisioning_operations(operation_id) ON DELETE RESTRICT,
  step_id text NOT NULL,
  idempotency_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('pending','running','succeeded','failed-retryable','failed-terminal')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  output_digest text,
  error_code text,
  started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (operation_id, step_id),
  UNIQUE (operation_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS provisioning_steps_recovery_idx
  ON customer_provisioning.provisioning_steps (state, updated_at)
  WHERE state IN ('running','failed-retryable');

CREATE TABLE IF NOT EXISTS customer_provisioning.provisioning_audit_events (
  event_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operation_id text NOT NULL REFERENCES customer_provisioning.provisioning_operations(operation_id) ON DELETE RESTRICT,
  institution_id text NOT NULL,
  actor_id text NOT NULL,
  correlation_id text NOT NULL,
  event_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS provisioning_audit_timeline_idx
  ON customer_provisioning.provisioning_audit_events (institution_id, operation_id, occurred_at, event_id);

REVOKE ALL ON SCHEMA customer_provisioning FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA customer_provisioning FROM PUBLIC;
