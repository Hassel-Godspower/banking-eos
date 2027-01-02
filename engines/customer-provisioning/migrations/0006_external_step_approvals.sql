-- Durable approvals for external provisioning changes. All records stay in the customer's database.
CREATE TABLE IF NOT EXISTS customer_provisioning.provisioning_step_approvals (
  institution_id text NOT NULL,
  operation_id text NOT NULL,
  step_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('approved','revoked')),
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL,
  revoked_by text,
  revoked_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,operation_id,step_id),
  FOREIGN KEY (operation_id,institution_id)
    REFERENCES customer_provisioning.provisioning_operations (operation_id,institution_id) ON DELETE RESTRICT,
  FOREIGN KEY (operation_id,step_id)
    REFERENCES customer_provisioning.provisioning_steps (operation_id,step_id) ON DELETE RESTRICT,
  CHECK ((status='approved' AND revoked_by IS NULL AND revoked_at IS NULL)
      OR (status='revoked' AND revoked_by IS NOT NULL AND revoked_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS provisioning_step_approvals_active_idx
  ON customer_provisioning.provisioning_step_approvals (institution_id,operation_id,step_id)
  WHERE status='approved';
ALTER TABLE customer_provisioning.provisioning_step_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.provisioning_step_approvals FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS provisioning_step_approvals_tenant_scope ON customer_provisioning.provisioning_step_approvals;
CREATE POLICY provisioning_step_approvals_tenant_scope
  ON customer_provisioning.provisioning_step_approvals
  USING (institution_id=current_setting('app.institution_id',true))
  WITH CHECK (institution_id=current_setting('app.institution_id',true));
REVOKE ALL ON TABLE customer_provisioning.provisioning_step_approvals FROM PUBLIC;
