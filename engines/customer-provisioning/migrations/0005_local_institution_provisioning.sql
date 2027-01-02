-- Local institutional records created only inside the customer-owned database.
-- These tables store institutional metadata, never banking customer accounts or transactions.
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_installations (
  institution_id text PRIMARY KEY,
  deployment_id text NOT NULL,
  legal_name text NOT NULL,
  display_name text NOT NULL,
  institution_type text NOT NULL,
  country_code char(2) NOT NULL,
  config_revision integer NOT NULL CHECK (config_revision > 0),
  installation_state text NOT NULL CHECK (installation_state IN ('configuring','ready')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_setup_snapshots (
  institution_id text NOT NULL,
  config_revision integer NOT NULL CHECK (config_revision > 0),
  schema_version text NOT NULL,
  content jsonb NOT NULL,
  content_digest char(64) NOT NULL CHECK (content_digest ~ '^[a-f0-9]{64}$'),
  approved_by text NOT NULL,
  approved_at timestamptz NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,config_revision)
);
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_org_units (
  institution_id text NOT NULL,
  unit_id text NOT NULL,
  config_revision integer NOT NULL CHECK (config_revision > 0),
  name text NOT NULL,
  unit_kind text NOT NULL CHECK (unit_kind IN ('head-office','branch','subsidiary','department','team')),
  parent_unit_id text,
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,unit_id),
  CHECK (parent_unit_id IS NULL OR parent_unit_id <> unit_id)
);
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_role_profiles (
  institution_id text NOT NULL,
  role_profile_id text NOT NULL,
  config_revision integer NOT NULL CHECK (config_revision > 0),
  name text NOT NULL,
  scope text NOT NULL CHECK (scope IN ('institution','entity','branch','department','team','self')),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,role_profile_id)
);
-- Module enablement is entitlement/configuration metadata only; it does not grant permissions.
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_enabled_modules (
  institution_id text NOT NULL,
  module_id text NOT NULL CHECK (module_id IN ('organisation','workforce','task-workflow','communication','documents','reporting','integration-hub')),
  config_revision integer NOT NULL CHECK (config_revision > 0),
  enabled boolean NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (institution_id,module_id)
);
CREATE TABLE IF NOT EXISTS customer_provisioning.institution_readiness (
  institution_id text NOT NULL,
  config_revision integer NOT NULL CHECK (config_revision > 0),
  operation_id text NOT NULL,
  state text NOT NULL CHECK (state IN ('ready')),
  verified_at timestamptz NOT NULL DEFAULT now(),
  evidence jsonb NOT NULL,
  PRIMARY KEY (institution_id,config_revision),
  UNIQUE (institution_id,operation_id)
);
DO $block$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'institution_installations','institution_setup_snapshots','institution_org_units',
    'institution_role_profiles','institution_enabled_modules','institution_readiness'
  ] LOOP
    EXECUTE format('ALTER TABLE customer_provisioning.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('ALTER TABLE customer_provisioning.%I FORCE ROW LEVEL SECURITY',table_name);
    EXECUTE format('DROP POLICY IF EXISTS %I ON customer_provisioning.%I',table_name || '_tenant_scope',table_name);
    EXECUTE format(
      'CREATE POLICY %I ON customer_provisioning.%I USING (institution_id = current_setting(''app.institution_id'',true)) WITH CHECK (institution_id = current_setting(''app.institution_id'',true))',
      table_name || '_tenant_scope',table_name
    );
  END LOOP;
END $block$;
REVOKE ALL ON TABLE
  customer_provisioning.institution_installations,
  customer_provisioning.institution_setup_snapshots,
  customer_provisioning.institution_org_units,
  customer_provisioning.institution_role_profiles,
  customer_provisioning.institution_enabled_modules,
  customer_provisioning.institution_readiness FROM PUBLIC;
