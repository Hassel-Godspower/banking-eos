-- BE-001 database least-privilege role template.
-- Execute as a controlled DBA/migration administrator after migrations are applied.
-- These are NOLOGIN group roles. Grant membership to customer-managed LOGIN roles separately.
-- Never reuse the migration login for application traffic.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'be001_runtime') THEN
    CREATE ROLE be001_runtime NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'be001_outbox_worker') THEN
    CREATE ROLE be001_outbox_worker NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'be001_audit_exporter') THEN
    CREATE ROLE be001_audit_exporter NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
END
$$;

REVOKE ALL ON SCHEMA institution_core FROM PUBLIC;
GRANT USAGE ON SCHEMA institution_core TO be001_runtime, be001_outbox_worker, be001_audit_exporter;

REVOKE ALL ON ALL TABLES IN SCHEMA institution_core FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA institution_core FROM PUBLIC;

-- Runtime application: no DDL, ownership, audit mutation, outbox delivery or DELETE rights.
GRANT SELECT, INSERT, UPDATE ON
  institution_core.institutions,
  institution_core.legal_entities,
  institution_core.jurisdiction_assignments,
  institution_core.settings
TO be001_runtime;
GRANT SELECT, INSERT ON institution_core.audit_events TO be001_runtime;
GRANT SELECT, INSERT ON institution_core.event_outbox TO be001_runtime;
GRANT SELECT ON
  institution_core.legal_entity_revisions,
  institution_core.jurisdiction_assignment_revisions
TO be001_runtime;
GRANT USAGE, SELECT ON SEQUENCE institution_core.audit_events_id_seq TO be001_runtime;

-- Worker can claim and acknowledge outbox rows but cannot rewrite event identity/payload.
GRANT SELECT ON institution_core.event_outbox TO be001_outbox_worker;
GRANT UPDATE (published_at, attempts, last_error)
  ON institution_core.event_outbox TO be001_outbox_worker;

-- Export access is read-only and should be audited by the export service itself.
GRANT SELECT ON
  institution_core.audit_events,
  institution_core.legal_entity_revisions,
  institution_core.jurisdiction_assignment_revisions
TO be001_audit_exporter;

-- Existing and future objects are not automatically exposed to PUBLIC.
ALTER DEFAULT PRIVILEGES IN SCHEMA institution_core
  REVOKE ALL ON TABLES FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA institution_core
  REVOKE ALL ON SEQUENCES FROM PUBLIC;

-- Example membership grants (run separately after creating customer-owned LOGIN roles):
-- GRANT be001_runtime TO banking_eos_app_login;
-- GRANT be001_outbox_worker TO banking_eos_worker_login;
-- GRANT be001_audit_exporter TO banking_eos_audit_export_login;
