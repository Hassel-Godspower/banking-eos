-- Customer-owned SOP, employee task attestations and KPI evidence foundation.
CREATE SCHEMA IF NOT EXISTS workforce_governance;
REVOKE ALL ON SCHEMA workforce_governance FROM PUBLIC;

CREATE TABLE IF NOT EXISTS workforce_governance.sop_definitions (
  institution_id text NOT NULL,
  sop_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  department_unit_id text NOT NULL,
  title text NOT NULL,
  cadence text NOT NULL CHECK (cadence IN ('daily','weekly','monthly','ad-hoc')),
  time_zone text NOT NULL,
  definition jsonb NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  authored_by text NOT NULL,
  approved_by text,
  approved_at timestamptz,
  effective_from timestamptz NOT NULL,
  effective_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,sop_id,revision),
  CHECK (effective_until IS NULL OR effective_until > effective_from),
  CHECK (status <> 'published' OR (approved_by IS NOT NULL AND approved_by <> authored_by AND approved_at IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS workforce_governance.sop_task_occurrences (
  institution_id text NOT NULL,
  task_id text NOT NULL,
  sop_id text NOT NULL,
  sop_revision integer NOT NULL,
  employee_id text NOT NULL,
  department_unit_id text NOT NULL,
  supervisor_id text NOT NULL,
  scheduled_for timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  idempotency_key text NOT NULL,
  state text NOT NULL CHECK (state IN ('assigned','in-progress','submitted','confirmed','returned','overdue','cancelled')),
  completed_step_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  evidence_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  employee_note text,
  submitted_at timestamptz,
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,task_id),
  UNIQUE (institution_id,idempotency_key),
  FOREIGN KEY (institution_id,sop_id,sop_revision)
    REFERENCES workforce_governance.sop_definitions(institution_id,sop_id,revision) ON DELETE RESTRICT,
  CHECK (employee_id <> supervisor_id),
  CHECK (due_at >= scheduled_for),
  CHECK ((state <> 'confirmed') OR (reviewed_by = supervisor_id AND reviewed_at IS NOT NULL)),
  CHECK ((state <> 'submitted') OR submitted_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS sop_tasks_employee_due_idx
  ON workforce_governance.sop_task_occurrences(institution_id,employee_id,due_at,state);
CREATE INDEX IF NOT EXISTS sop_tasks_supervisor_review_idx
  ON workforce_governance.sop_task_occurrences(institution_id,supervisor_id,submitted_at)
  WHERE state='submitted';

CREATE TABLE IF NOT EXISTS workforce_governance.kpi_definitions (
  institution_id text NOT NULL,
  kpi_id text NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  department_unit_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  definition jsonb NOT NULL,
  authored_by text NOT NULL,
  approved_by text,
  approved_at timestamptz,
  CHECK (status <> 'published' OR (approved_by IS NOT NULL AND approved_by <> authored_by AND approved_at IS NOT NULL)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,kpi_id,revision)
);
CREATE TABLE IF NOT EXISTS workforce_governance.kpi_observations (
  institution_id text NOT NULL,
  observation_id text NOT NULL,
  kpi_id text NOT NULL,
  kpi_revision integer NOT NULL,
  subject_employee_id text NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz NOT NULL,
  value numeric NOT NULL,
  source_ref text NOT NULL,
  recorded_by text NOT NULL,
  recorded_at timestamptz NOT NULL,
  attested_by text,
  attested_at timestamptz,
  PRIMARY KEY (institution_id,observation_id),
  FOREIGN KEY (institution_id,kpi_id,kpi_revision)
    REFERENCES workforce_governance.kpi_definitions(institution_id,kpi_id,revision) ON DELETE RESTRICT,
  CHECK (period_end >= period_start),
  CHECK ((attested_by IS NULL) = (attested_at IS NULL))
);

ALTER TABLE workforce_governance.sop_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.sop_definitions FORCE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.sop_task_occurrences ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.sop_task_occurrences FORCE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.kpi_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.kpi_definitions FORCE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.kpi_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE workforce_governance.kpi_observations FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS sop_definitions_institution_scope ON workforce_governance.sop_definitions;
CREATE POLICY sop_definitions_institution_scope ON workforce_governance.sop_definitions
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));
DROP POLICY IF EXISTS sop_tasks_institution_scope ON workforce_governance.sop_task_occurrences;
CREATE POLICY sop_tasks_institution_scope ON workforce_governance.sop_task_occurrences
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));
DROP POLICY IF EXISTS kpi_definitions_institution_scope ON workforce_governance.kpi_definitions;
CREATE POLICY kpi_definitions_institution_scope ON workforce_governance.kpi_definitions
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));
DROP POLICY IF EXISTS kpi_observations_institution_scope ON workforce_governance.kpi_observations;
CREATE POLICY kpi_observations_institution_scope ON workforce_governance.kpi_observations
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));

REVOKE ALL ON ALL TABLES IN SCHEMA workforce_governance FROM PUBLIC;
