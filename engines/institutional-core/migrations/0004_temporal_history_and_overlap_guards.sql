-- BE-001 Phase 1: immutable revisions and non-overlapping effective periods.
-- Applied migration files are immutable. Any correction must be a new migration.

CREATE TABLE institution_core.legal_entity_revisions (
  revision_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  legal_entity_id text NOT NULL,
  institution_id text NOT NULL,
  version integer NOT NULL,
  snapshot jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by text,
  UNIQUE (institution_id, legal_entity_id, version)
);

CREATE TABLE institution_core.jurisdiction_assignment_revisions (
  revision_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  assignment_id text NOT NULL,
  institution_id text NOT NULL,
  snapshot jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by text
);

CREATE OR REPLACE FUNCTION institution_core.capture_legal_entity_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO institution_core.legal_entity_revisions
    (legal_entity_id, institution_id, version, snapshot, changed_by)
  VALUES
    (OLD.id, OLD.institution_id, OLD.version, to_jsonb(OLD), current_setting('app.actor_id', true));
  RETURN NEW;
END;
$$;

CREATE TRIGGER legal_entity_revision_before_update
  BEFORE UPDATE ON institution_core.legal_entities
  FOR EACH ROW EXECUTE FUNCTION institution_core.capture_legal_entity_revision();

CREATE OR REPLACE FUNCTION institution_core.capture_jurisdiction_revision()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO institution_core.jurisdiction_assignment_revisions
    (assignment_id, institution_id, snapshot, changed_by)
  VALUES
    (OLD.id, OLD.institution_id, to_jsonb(OLD), current_setting('app.actor_id', true));
  RETURN NEW;
END;
$$;

CREATE TRIGGER jurisdiction_revision_before_update
  BEFORE UPDATE ON institution_core.jurisdiction_assignments
  FOR EACH ROW EXECUTE FUNCTION institution_core.capture_jurisdiction_revision();

-- Serialize overlap checks per logical assignment key, then reject intersecting periods.
CREATE OR REPLACE FUNCTION institution_core.prevent_jurisdiction_overlap()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  assignment_key text;
BEGIN
  assignment_key := concat_ws(':', NEW.institution_id, NEW.jurisdiction_code,
    NEW.assignment_role, coalesce(NEW.legal_entity_id, '<institution>'));
  PERFORM pg_advisory_xact_lock(hashtext('be001:jurisdiction:' || assignment_key));

  IF EXISTS (
    SELECT 1
    FROM institution_core.jurisdiction_assignments existing
    WHERE existing.institution_id = NEW.institution_id
      AND existing.jurisdiction_code = NEW.jurisdiction_code
      AND existing.assignment_role = NEW.assignment_role
      AND coalesce(existing.legal_entity_id, '<institution>') = coalesce(NEW.legal_entity_id, '<institution>')
      AND existing.id <> NEW.id
      AND daterange(existing.effective_from, coalesce(existing.effective_to + 1, 'infinity'::date), '[)')
          && daterange(NEW.effective_from, coalesce(NEW.effective_to + 1, 'infinity'::date), '[)')
  ) THEN
    RAISE EXCEPTION 'jurisdiction assignment effective period overlaps an existing assignment'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER jurisdiction_assignment_no_overlap
  BEFORE INSERT OR UPDATE OF institution_id, legal_entity_id, jurisdiction_code, assignment_role, effective_from, effective_to
  ON institution_core.jurisdiction_assignments
  FOR EACH ROW EXECUTE FUNCTION institution_core.prevent_jurisdiction_overlap();

-- Prevent a registration identity from being reused for overlapping periods in one institution.
CREATE OR REPLACE FUNCTION institution_core.prevent_legal_entity_registration_overlap()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  registration_key text;
BEGIN
  registration_key := concat_ws(':', NEW.institution_id, NEW.jurisdiction_code,
    NEW.registration_authority, NEW.registration_identifier);
  PERFORM pg_advisory_xact_lock(hashtext('be001:legal-entity:' || registration_key));

  IF EXISTS (
    SELECT 1
    FROM institution_core.legal_entities existing
    WHERE existing.institution_id = NEW.institution_id
      AND existing.jurisdiction_code = NEW.jurisdiction_code
      AND existing.registration_authority = NEW.registration_authority
      AND existing.registration_identifier = NEW.registration_identifier
      AND existing.id <> NEW.id
      AND daterange(existing.effective_from, coalesce(existing.effective_to + 1, 'infinity'::date), '[)')
          && daterange(NEW.effective_from, coalesce(NEW.effective_to + 1, 'infinity'::date), '[)')
  ) THEN
    RAISE EXCEPTION 'legal entity registration effective period overlaps an existing registration'
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER legal_entity_registration_no_overlap
  BEFORE INSERT OR UPDATE OF institution_id, jurisdiction_code, registration_authority,
    registration_identifier, effective_from, effective_to
  ON institution_core.legal_entities
  FOR EACH ROW EXECUTE FUNCTION institution_core.prevent_legal_entity_registration_overlap();

-- Revision history is append-only for application roles.
CREATE OR REPLACE FUNCTION institution_core.reject_revision_mutation()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'revision history is append-only' USING ERRCODE = '55000';
END;
$$;

CREATE TRIGGER legal_entity_revisions_append_only
  BEFORE UPDATE OR DELETE ON institution_core.legal_entity_revisions
  FOR EACH ROW EXECUTE FUNCTION institution_core.reject_revision_mutation();
CREATE TRIGGER legal_entity_revisions_no_truncate
  BEFORE TRUNCATE ON institution_core.legal_entity_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION institution_core.reject_revision_mutation();
CREATE TRIGGER jurisdiction_revisions_append_only
  BEFORE UPDATE OR DELETE ON institution_core.jurisdiction_assignment_revisions
  FOR EACH ROW EXECUTE FUNCTION institution_core.reject_revision_mutation();
CREATE TRIGGER jurisdiction_revisions_no_truncate
  BEFORE TRUNCATE ON institution_core.jurisdiction_assignment_revisions
  FOR EACH STATEMENT EXECUTE FUNCTION institution_core.reject_revision_mutation();

REVOKE UPDATE, DELETE, TRUNCATE ON institution_core.legal_entity_revisions FROM PUBLIC;
REVOKE UPDATE, DELETE, TRUNCATE ON institution_core.jurisdiction_assignment_revisions FROM PUBLIC;
