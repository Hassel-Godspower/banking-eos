-- BE-001 Institutional Core — initial PostgreSQL migration.
-- The migration runner wraps this file and its ledger write in one transaction.

CREATE SCHEMA IF NOT EXISTS institution_core;

CREATE TABLE institution_core.institutions (
  id text PRIMARY KEY,
  code varchar(32) NOT NULL UNIQUE,
  legal_name varchar(240) NOT NULL,
  trading_name varchar(240),
  institution_type varchar(80) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','configuring','active','suspended','deactivated')),
  country_code char(2) NOT NULL,
  default_currency char(3) NOT NULL,
  default_time_zone varchar(100) NOT NULL,
  default_locale varchar(35) NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  updated_by text
);

CREATE TABLE institution_core.legal_entities (
  id text PRIMARY KEY,
  institution_id text NOT NULL REFERENCES institution_core.institutions(id) ON DELETE RESTRICT,
  registered_name varchar(240) NOT NULL,
  entity_type varchar(80) NOT NULL,
  registration_identifier varchar(160) NOT NULL,
  registration_authority varchar(160) NOT NULL,
  jurisdiction_code varchar(16) NOT NULL,
  status varchar(32) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_verification','active','suspended','dissolved')),
  effective_from date NOT NULL,
  effective_to date,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL,
  created_by text,
  updated_by text,
  CHECK (effective_to IS NULL OR effective_to >= effective_from),
  UNIQUE (jurisdiction_code, registration_authority, registration_identifier)
);
CREATE INDEX legal_entities_institution_idx ON institution_core.legal_entities(institution_id);
CREATE INDEX legal_entities_status_idx ON institution_core.legal_entities(institution_id, status);

CREATE TABLE institution_core.jurisdiction_assignments (
  id text PRIMARY KEY,
  institution_id text NOT NULL REFERENCES institution_core.institutions(id) ON DELETE RESTRICT,
  legal_entity_id text REFERENCES institution_core.legal_entities(id) ON DELETE RESTRICT,
  jurisdiction_code varchar(16) NOT NULL,
  assignment_role varchar(32) NOT NULL CHECK (assignment_role IN ('incorporation','licensing','operation','data_residency','regulatory_reporting')),
  effective_from date NOT NULL,
  effective_to date,
  reference varchar(240),
  created_at timestamptz NOT NULL,
  created_by text,
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX jurisdiction_assignments_institution_idx ON institution_core.jurisdiction_assignments(institution_id, assignment_role);

CREATE TABLE institution_core.settings (
  id text PRIMARY KEY,
  institution_id text NOT NULL REFERENCES institution_core.institutions(id) ON DELETE RESTRICT,
  setting_key varchar(160) NOT NULL,
  setting_value jsonb NOT NULL,
  value_type varchar(16) NOT NULL CHECK (value_type IN ('string','number','boolean','json')),
  classification varchar(16) NOT NULL CHECK (classification IN ('public','internal','confidential','restricted')),
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL,
  created_by text,
  CHECK (effective_to IS NULL OR effective_to > effective_from)
);
CREATE INDEX institutional_settings_lookup_idx ON institution_core.settings(institution_id, setting_key, effective_from DESC);
