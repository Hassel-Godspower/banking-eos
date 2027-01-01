-- Enforce tenant-consistent legal-entity references and one current setting version per key.
ALTER TABLE institution_core.legal_entities
  ADD CONSTRAINT legal_entities_institution_id_id_uk UNIQUE (institution_id,id);

ALTER TABLE institution_core.jurisdiction_assignments
  ADD CONSTRAINT jurisdiction_assignment_entity_tenant_fk
  FOREIGN KEY (institution_id,legal_entity_id)
  REFERENCES institution_core.legal_entities(institution_id,id)
  ON DELETE RESTRICT;

CREATE UNIQUE INDEX institutional_settings_one_open_version_idx
  ON institution_core.settings(institution_id,setting_key)
  WHERE effective_to IS NULL;

CREATE INDEX jurisdiction_assignments_effective_idx
  ON institution_core.jurisdiction_assignments(institution_id,jurisdiction_code,effective_from DESC);
