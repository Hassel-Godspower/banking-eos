-- Append-oriented audit and transactional event outbox for BE-001.
CREATE TABLE institution_core.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id text NOT NULL,
  institution_id text NOT NULL REFERENCES institution_core.institutions(id) ON DELETE RESTRICT,
  action varchar(160) NOT NULL,
  aggregate_id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  correlation_id text NOT NULL,
  reason text,
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_institution_time_idx ON institution_core.audit_events(institution_id, occurred_at DESC);
CREATE INDEX audit_events_aggregate_idx ON institution_core.audit_events(aggregate_id, occurred_at DESC);

CREATE TABLE institution_core.event_outbox (
  id text PRIMARY KEY,
  event_type varchar(200) NOT NULL,
  event_version integer NOT NULL CHECK (event_version > 0),
  institution_id text NOT NULL REFERENCES institution_core.institutions(id) ON DELETE RESTRICT,
  aggregate_id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  actor_id text NOT NULL,
  correlation_id text NOT NULL,
  payload jsonb NOT NULL,
  published_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_outbox_pending_idx ON institution_core.event_outbox(created_at) WHERE published_at IS NULL;
CREATE INDEX event_outbox_aggregate_idx ON institution_core.event_outbox(aggregate_id, occurred_at);

-- Protect audit evidence from ordinary application-level mutation.
CREATE OR REPLACE FUNCTION institution_core.reject_audit_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON institution_core.audit_events
  FOR EACH ROW EXECUTE FUNCTION institution_core.reject_audit_mutation();
CREATE TRIGGER audit_events_no_truncate
  BEFORE TRUNCATE ON institution_core.audit_events
  FOR EACH STATEMENT EXECUTE FUNCTION institution_core.reject_audit_mutation();
REVOKE UPDATE, DELETE, TRUNCATE ON institution_core.audit_events FROM PUBLIC;
