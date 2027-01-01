-- BE-001 Phase 1 hardening: institution-scoped registration identity and safe history triggers.
-- New migration only; never modify migrations already applied in customer environments.

-- Replace the original global uniqueness rule with institution-scoped uniqueness.
-- Discover the legacy constraint by definition rather than relying on PostgreSQL's
-- potentially truncated auto-generated identifier.
DO $$
DECLARE legacy_constraint record;
BEGIN
  FOR legacy_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'institution_core.legal_entities'::regclass
      AND contype = 'u'
      AND pg_get_constraintdef(oid) = 'UNIQUE (jurisdiction_code, registration_authority, registration_identifier)'
  LOOP
    EXECUTE format('ALTER TABLE institution_core.legal_entities DROP CONSTRAINT %I', legacy_constraint.conname);
  END LOOP;
END
$$;

ALTER TABLE institution_core.legal_entities
  ADD CONSTRAINT legal_entities_registration_institution_uk
  UNIQUE (institution_id, jurisdiction_code, registration_authority, registration_identifier);

-- Trigger functions execute with the privileges of this controlled function owner.
-- A fixed search_path prevents object-shadowing attacks against SECURITY DEFINER routines.
ALTER FUNCTION institution_core.capture_legal_entity_revision()
  SECURITY DEFINER SET search_path = pg_catalog, institution_core;
ALTER FUNCTION institution_core.capture_jurisdiction_revision()
  SECURITY DEFINER SET search_path = pg_catalog, institution_core;
ALTER FUNCTION institution_core.reject_revision_mutation()
  SECURITY DEFINER SET search_path = pg_catalog, institution_core;
ALTER FUNCTION institution_core.reject_audit_mutation()
  SECURITY DEFINER SET search_path = pg_catalog, institution_core;

-- Prevent public invocation of internal trigger functions.
REVOKE ALL ON FUNCTION institution_core.capture_legal_entity_revision() FROM PUBLIC;
REVOKE ALL ON FUNCTION institution_core.capture_jurisdiction_revision() FROM PUBLIC;
REVOKE ALL ON FUNCTION institution_core.reject_revision_mutation() FROM PUBLIC;
REVOKE ALL ON FUNCTION institution_core.reject_audit_mutation() FROM PUBLIC;
