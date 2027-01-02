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
  USING (EXISTS (
    SELECT 1 FROM customer_provisioning.provisioning_operations o
    WHERE o.operation_id = provisioning_steps.operation_id
      AND o.institution_id = current_setting('app.institution_id', true)
  ))
  WITH CHECK (EXISTS (
    SELECT 1 FROM customer_provisioning.provisioning_operations o
    WHERE o.operation_id = provisioning_steps.operation_id
      AND o.institution_id = current_setting('app.institution_id', true)
  ));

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
