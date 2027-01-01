# BE-001 Migration Operations

## Migration identity and immutability
- Migration IDs use the form `NNNN_lowercase_description`.
- Applied migration files are immutable. Corrections must be new forward migrations.
- The deployment build computes a SHA-256 checksum over the exact UTF-8 bytes of each SQL file and passes it as `SqlMigration.checksum`.
- Supply migrations in ascending ID order to `runMigrations(pool, migrations)`.
- The runner uses a PostgreSQL advisory lock and records each successful migration in `public.banking_eos_schema_migrations`.
- Each migration and its ledger insert execute in one transaction. A checksum mismatch stops startup; never edit an applied migration to resolve it.

## Runtime wiring
Create one `PgExecutionContext` per application process/pool, then share it with:
- `PostgresInstitutionRepository`
- `PostgresLegalEntityRepository`
- `PostgresJurisdictionRepository`
- `PostgresSettingRepository`
- `PostgresAuditAdapter`
- `PostgresEventOutboxAdapter`
- `PostgresUnitOfWork`

The service must receive the same repository, audit, outbox and unit-of-work instances. All setting revisions must be written inside the shared unit of work; the adapter takes a transaction-scoped advisory lock per institution and setting key. The execution context routes adapter SQL to the transaction client while a unit of work is active. Do not create separate execution contexts for these adapters.

## Database roles
Use a dedicated migration role for schema changes and a restricted runtime role for application traffic. Grant the runtime role only the schema/table operations needed by enabled engine features. Audit mutation is blocked by a database trigger and PUBLIC UPDATE/DELETE/TRUNCATE revocation; retain independent, access-controlled audit exports for tamper evidence and recovery.

## Operations
- Apply migrations in a staging environment before production.
- Back up the database and verify restore before schema upgrades.
- Monitor migration duration, lock waits, connection failures and migration-ledger state.
- Do not automatically roll back destructive schema changes; use forward corrective migrations and a tested recovery plan.

## 0004 — Temporal history and overlap guards
- Captures prior legal-entity and jurisdiction-assignment row snapshots before updates.
- Makes revision history append-only for ordinary application roles.
- Rejects overlapping effective periods for the same institution/jurisdiction/role/entity assignment key.
- Rejects overlapping effective periods for the same institution-scoped legal registration identity.
- Uses transaction-scoped advisory locks to serialize concurrent overlap checks.
- Actor attribution is read from the optional transaction-local PostgreSQL setting `app.actor_id`; unset attribution is NULL and must be populated by the application transaction adapter before claiming actor-attributed history.

## Least-privilege role provisioning
- Apply `ops/provision-database-roles.sql` as a controlled DBA after migrations.
- It creates NOLOGIN group roles for runtime, outbox worker and audit export; customer-owned LOGIN roles receive membership separately.
- The migration identity remains separate and must own/apply schema migrations only during controlled deployment.
- Runtime has no DELETE, DDL, schema ownership, audit UPDATE/DELETE/TRUNCATE or outbox acknowledgement rights.
- The outbox worker can update only delivery metadata columns, not event identity or payload.
- Audit export is read-only. The export service must separately record export activity.
- Review grants against the exact enabled module set and test effective privileges using the actual login roles before release.

## 0005 — Tenant-scoped registration identity and trigger privileges
- Replaces the original global legal-registration uniqueness rule with institution-scoped uniqueness. Different institutions may legitimately hold matching jurisdiction/authority/registration identifiers.
- Discovers the legacy unique constraint by its definition, avoiding dependence on PostgreSQL's truncated generated constraint name.
- Marks revision-capture and append-only guard trigger functions SECURITY DEFINER with a fixed search_path. This permits ordinary runtime updates to invoke protected history triggers without granting the runtime role direct write access to revision tables.
- Revokes PUBLIC execution on the internal trigger functions.
- The integration suite verifies cross-institution identifier reuse and runtime update/history behavior under SET ROLE.

