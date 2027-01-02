DO $$ BEGIN
 ALTER TABLE workforce_governance.sop_task_occurrences ADD CONSTRAINT sop_task_occurrences_state_check CHECK(state IN('assigned','in-progress','submitted','confirmed','returned','overdue','cancelled'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE INDEX IF NOT EXISTS sop_task_occurrences_employee_queue_idx ON workforce_governance.sop_task_occurrences(institution_id,employee_id,due_at,state);
CREATE INDEX IF NOT EXISTS sop_task_occurrences_supervisor_queue_idx ON workforce_governance.sop_task_occurrences(institution_id,supervisor_id,due_at,state);
