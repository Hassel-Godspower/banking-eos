-- Backfill explicit institution ownership onto child records so RLS checks are direct
-- and do not depend on visibility of rows inserted by sibling data-modifying CTEs.
ALTER TABLE customer_provisioning.provisioning_steps ADD COLUMN IF NOT EXISTS institution_id text;
UPDATE customer_provisioning.provisioning_steps s
SET institution_id=o.institution_id
FROM customer_provisioning.provisioning_operations o
WHERE o.operation_id=s.operation_id AND s.institution_id IS NULL;
ALTER TABLE customer_provisioning.provisioning_steps ALTER COLUMN institution_id SET NOT NULL;
DO $block$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='provisioning_steps_operation_institution_fk') THEN
    ALTER TABLE customer_provisioning.provisioning_steps
      ADD CONSTRAINT provisioning_steps_operation_institution_fk
      FOREIGN KEY (operation_id,institution_id)
      REFERENCES customer_provisioning.provisioning_operations(operation_id,institution_id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='provisioning_audit_operation_institution_fk') THEN
    ALTER TABLE customer_provisioning.provisioning_audit_events
      ADD CONSTRAINT provisioning_audit_operation_institution_fk
      FOREIGN KEY (operation_id,institution_id)
      REFERENCES customer_provisioning.provisioning_operations(operation_id,institution_id);
  END IF;
END $block$;

-- Force institution-scoped row access for the non-owner runtime database role.
-- The application sets app.institution_id transaction-locally per authenticated request.
ALTER TABLE customer_provisioning.institution_config_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.institution_config_revisions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS institution_config_tenant_scope ON customer_provisioning.institution_config_revisions;
CREATE POLICY institution_config_tenant_scope ON customer_provisioning.institution_config_revisions
  USING (institution_id = current_setting('app.institution_id', true))
  WITH CHECK (institution_id = current_setting('app.institution_id', true));

ALTER TABLE customer_provisioning.provisioning_operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.provisioning_operations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS provisioning_operations_tenant_scope ON customer_provisioning.provisioning_operations;
CREATE POLICY provisioning_operations_tenant_scope ON customer_provisioning.provisioning_operations
  USING (institution_id = current_setting('app.institution_id', true))
  WITH CHECK (institution_id = current_setting('app.institution_id', true));

ALTER TABLE customer_provisioning.provisioning_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.provisioning_steps FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS provisioning_steps_tenant_scope ON customer_provisioning.provisioning_steps;
CREATE POLICY provisioning_steps_tenant_scope ON customer_provisioning.provisioning_steps
  USING (institution_id = current_setting('app.institution_id', true))
  WITH CHECK (institution_id = current_setting('app.institution_id', true));

ALTER TABLE customer_provisioning.provisioning_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.provisioning_audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS provisioning_audit_tenant_scope ON customer_provisioning.provisioning_audit_events;
CREATE POLICY provisioning_audit_tenant_scope ON customer_provisioning.provisioning_audit_events
  USING (institution_id = current_setting('app.institution_id', true))
  WITH CHECK (institution_id = current_setting('app.institution_id', true));

ALTER TABLE customer_provisioning.installer_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_provisioning.installer_audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS installer_audit_tenant_scope ON customer_provisioning.installer_audit_events;
CREATE POLICY installer_audit_tenant_scope ON customer_provisioning.installer_audit_events
  USING (institution_id = current_setting('app.institution_id', true))
  WITH CHECK (institution_id = current_setting('app.institution_id', true));
