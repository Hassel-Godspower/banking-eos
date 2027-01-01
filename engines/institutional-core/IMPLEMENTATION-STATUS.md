# BE-001 Implementation Status

## Implemented in this foundation slice
- Institutional and legal-entity domain types.
- Institution create/read/lifecycle application service.
- Institution code, legal name, country, currency, IANA time-zone and locale validation through an injected reference-data port.
- Institution-scoped repository lookup contract.
- Authorization, audit, unit-of-work and event-outbox ports.
- Versioned event and permission contracts.
- PostgreSQL migration for institutions, legal entities, jurisdiction assignments and typed institutional settings.
- OpenAPI outline for initial institution endpoints.
- Unit tests for creation, reference-data validation, lifecycle transition rejection and scope enforcement.
- CI workflow for typecheck and tests.

## Not yet production-complete
- PostgreSQL repository adapters and migration runner.
- Legal-entity, jurisdiction-assignment and settings application commands.
- Institution profile update and optimistic concurrency adapter.
- Authentication/authorization provider adapter.
- Transactional outbox and audit persistence adapters.
- API server/controller implementation and generated OpenAPI conformance tests.
- Reference-data packs and versioned ISO/IANA dataset strategy.
- Integration, migration, security and performance tests.

## Release gate
Do not deploy this slice as a production banking system. It is the first engine implementation foundation; production readiness requires the outstanding adapters, controls, tests and customer-environment validation.
