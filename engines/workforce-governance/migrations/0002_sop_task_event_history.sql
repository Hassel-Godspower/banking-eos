-- Append-only event history for SOP task lifecycle.
CREATE TABLE IF NOT EXISTS workforce_governance.sop_task_events (
  institution_id text NOT NULL,
  event_id text NOT NULL,
  task_id text NOT NULL,
  event_type text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('system','employee','supervisor','service')),
  actor_id text NOT NULL,
  occurred_at timestamptz NOT NULL,
  correlation_id text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (institution_id,event_id),
  FOREIGN KEY (institution_id,task_id)
    REFERENCES workforce_governance.sop_task_occurrences(institution_id,task_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS sop_task_events_history_idx
  ON workforce_governance.sop_task_events(institution_id,task_id,occurred_at,event_id);
ALTER TABLE workforce_governance.sop_task_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.sop_task_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sop_task_events_institution_scope ON workforce_governance.sop_task_events;
CREATE POLICY sop_task_events_institution_scope ON workforce_governance.sop_task_events
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));
CREATE OR REPLACE FUNCTION workforce_governance.reject_task_event_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'SOP task event history is append-only';
END;
$$;
DROP TRIGGER IF EXISTS sop_task_events_no_update ON workforce_governance.sop_task_events;
CREATE TRIGGER sop_task_events_no_update
  BEFORE UPDATE OR DELETE ON workforce_governance.sop_task_events
  FOR EACH ROW EXECUTE FUNCTION workforce_governance.reject_task_event_mutation();
REVOKE ALL ON workforce_governance.sop_task_events FROM PUBLIC;
REVOKE ALL ON FUNCTION workforce_governance.reject_task_event_mutation() FROM PUBLIC;
