-- BE-001 Phase 1 hardening: institution-scoped registration identity and safe history triggers.
-- New migration only; never modify migrations already applied in customer environments.

-- Replace the original global uniqueness rule with institution-scoped uniqueness.
ALTER TABLE institution_core.legal_entities
  DROP CONSTRAINT legal_entities_jurisdiction_code_registration_authority_registration_identifier_key;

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
