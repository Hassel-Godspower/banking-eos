# BE-001 Implementation Status

## Implemented
- Institutional and legal-entity domain types.
- Institution creation, scoped retrieval and lifecycle application service.
- Institution code, legal name, country, currency, IANA time-zone and locale validation through an injected reference-data port.
- Institution-scoped repository contract and PostgreSQL institution repository.
- Optimistic concurrency on institution updates using the aggregate version.
- PostgreSQL transaction boundary using a connection-scoped execution context; service repository, audit and outbox writes participate in the same transaction.
- PostgreSQL audit-event and transactional-outbox persistence adapters.
- Append-only audit-table trigger and PUBLIC mutation revocation.
- Transactional migration runner with advisory locking, migration ledger and immutable checksum enforcement.
- PostgreSQL schema migrations for institutions, legal entities, jurisdiction assignments, settings, audit events and outbox records.
- Versioned event and permission contracts.
- OpenAPI outline for initial institution endpoints.
- Unit tests for creation, reference-data validation, lifecycle transition rejection and institution-scope enforcement.
- Adapter tests for transaction commit/rollback routing and optimistic concurrency conflicts.
- CI workflow for typecheck and unit tests.

## Still outstanding before production
- Complete legal-entity, jurisdiction-assignment and settings application commands and their PostgreSQL repositories.
- Institution profile update command and API/controller implementation.
- Production authentication/authorization provider adapter and platform provisioning boundary.
- Outbox publisher/worker with leasing, retry policy, dead-letter handling and delivery observability.
- Audit query/export API, independent audit replication and customer-specific retention/legal-hold policy.
- Migration manifest loader, deployment-integrated checksum generation and migration integration tests against supported PostgreSQL versions.
- Reference-data packs and versioned ISO/IANA dataset strategy.
- Generated OpenAPI conformance tests, integration tests, authorization tests, security tests and performance tests.
- Backup/restore and upgrade/rollback verification in representative customer environments.

## Release gate
Do not deploy this slice as a production banking system. The current work adds persistence infrastructure and transaction-safe audit/outbox writes, but the remaining commands, adapters, controls, integration tests and customer-environment validation are required before production readiness.
