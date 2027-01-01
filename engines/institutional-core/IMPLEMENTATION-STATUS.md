# BE-001 Implementation Status

## Implemented
- Institutional domain types and command input contracts.
- Institution creation, scoped retrieval, profile update and lifecycle application commands; profile changes use optimistic versioning and transactional audit/outbox records.
- Institution code, legal name, country, currency, IANA time-zone and locale validation through an injected reference-data port.
- Institution-scoped PostgreSQL institution repository and optimistic concurrency checks.
- PostgreSQL legal-entity repository with registration uniqueness handling.
- Legal entity creation, scoped listing and constrained lifecycle transition commands with optimistic concurrency.
- Jurisdiction assignment creation, scoped listing and effective-dated termination commands; linked legal entities are verified within the same institution.
- Institutional setting creation/versioning and scoped listing commands; value types and classifications are validated.
- Effective-dated setting revisions; per-institution/key advisory transaction lock is acquired before reading the latest revision and held through write, with a partial unique index for one open version.
- Date-only effective-date mapping is preserved separately from timestamp mapping.
- Shared PostgreSQL transaction context and unit-of-work adapter.
- PostgreSQL audit-event and transactional-outbox persistence adapters.
- Append-only audit trigger protections against UPDATE, DELETE and TRUNCATE.
- Transactional migration runner with advisory locking, ordered migration IDs, SHA-256 verification against exact SQL contents, migration ledger and immutable checksum enforcement.
- PostgreSQL schema migrations for institution, legal entity, jurisdiction, settings, audit and outbox records; tenant-consistent composite legal-entity reference constraint.
- Versioned domain event and permission contracts.
- OpenAPI contracts for institution, legal entity, jurisdiction assignment and institutional setting operations.
- Unit tests covering institution creation and profile updates, reference-data validation, institution and legal-entity lifecycle transition rejection, scope enforcement, legal entity creation, cross-institution legal-entity reference rejection, jurisdiction termination and setting revision validation.
- PostgreSQL adapter tests for transaction commit/rollback and optimistic concurrency conflicts.
- Migration 0004 captures legal-entity and jurisdiction-assignment prior-state revisions and rejects overlapping effective periods using transaction-scoped advisory locks.
- Migration 0005 changes legal-registration uniqueness from global to institution-scoped and secures trigger functions with SECURITY DEFINER plus a fixed search_path.
- PostgreSQL integration suite verifies different institutions may hold identical registration identifiers and that restricted runtime updates still invoke protected revision triggers.
- Real PostgreSQL integration suite covers migration ledger/checksums, cross-institution foreign-key rejection, temporal overlap rejection, revision capture/immutability and audit tamper protection.
- CI provisions PostgreSQL 16 and runs the real database integration suite.
- Least-privilege database role provisioning template separates runtime, outbox worker and audit-export identities.
- GitHub Actions CI workflow configured for typecheck and unit tests.

## Still outstanding before production
- Complete API/controller implementation and HTTP runtime; the OpenAPI contract currently documents the resource surface but is not yet served by a running API.
- Legal entity amendment/history query commands; jurisdiction assignment amendment commands and explicit temporal correction/replacement workflows.
- Domain-level temporal correction policy, including backdated amendments, future-dated changes, and explicit replacement/supersession semantics.
- Production authentication/authorization provider adapter, platform provisioning boundary and tested policy matrix.
- Outbox publisher/worker with leasing, retry policy, dead-letter handling, idempotent delivery and delivery observability.
- Audit query/export API, independent audit replication and customer-specific retention/legal-hold policy.
- Migration manifest loader and deployment-integrated SHA-256 checksum generation.
- Expand real PostgreSQL migration integration tests across every declared supported major version, including lock contention and upgrade recovery.
- Extend database role verification using customer-managed LOGIN roles (current CI uses SET ROLE from the test administrator) and test connection-level role membership in a deployment rehearsal.
- Versioned ISO country/currency/time-zone/locale reference-data packs.
- Generated OpenAPI conformance tests, full integration tests, security tests and performance tests.
- Backup/restore and upgrade/rollback verification in representative customer environments.

## Acceptance and security gate framework
- `ACCEPTANCE-GATES.md` defines G0-G15 with measurable evidence requirements.
- `SECURITY-TEST-PLAN.md` defines trust boundaries and 20 required abuse cases.
- `RELEASE-EVIDENCE-TEMPLATE.md` records candidate identity, gate status, artefacts and independent approvals.
- CI currently verifies typecheck, unit tests and PostgreSQL 16 integration tests. Production identity, API, outbox delivery, DAST, multi-version PostgreSQL, resilience and deployment gates remain NOT RUN until evidence is produced.

## Release gate
Do not deploy this slice as a production banking system. The governance commands and persistence adapters are implemented as a foundation, but API execution, production identity/policy integration, outbox delivery, database integration validation and customer-environment release tests remain required.
