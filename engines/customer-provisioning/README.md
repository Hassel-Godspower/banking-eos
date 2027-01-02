# Customer Provisioning & Activation Engine

This package defines provider-neutral contracts and the first executable orchestration layer for customer installation, institutional configuration, application generation and access-link provisioning.

## Subsystems
- IPE: installer/bootstrap and institution provisioning orchestration.
- ICR: versioned institutional configuration registry.
- AGE: application build and release orchestration.
- ATR: approved application-template and source registry.
- TLA: temporal link lifecycle and provider adapters.

## Provisioning orchestrator
`src/orchestrator.ts` validates a provisioning plan, rejects invalid dependencies/cycles, checks institution context, requires exact-step approval for external changes, and executes dependency-ordered steps through injected ports. The operation store must provide atomic idempotency claims and durable step state; the executor must enforce the step idempotency key at external boundaries.

The orchestrator is deliberately provider-neutral. It does not itself install hosts, persist database records, run untrusted AI-generated code, or make live Cloudflare changes. Those require concrete adapters and integration/security testing.

## Security
No secrets in manifests or generated bundles. No unpinned source. No automatic public exposure. Every external operation requires customer-authorized credentials and explicit policy. All generated artifacts are traceable to immutable inputs. AI output is untrusted and cannot change authority or policy.

## Status
Foundation contracts and orchestration logic are implemented. Durable database adapters, installer packages, institutional configuration UI, isolated build runner, artifact signing, Cloudflare API adapter and end-to-end tests remain future work.

## PostgreSQL persistence adapter

The ICR and operation-store adapters are exported from `src/postgres-store.ts`. They accept a customer-managed PostgreSQL query interface; the host supplies the connection pool and transaction/pool lifecycle. Operation creation, initial step rows and its initial audit event are written in one SQL statement. Configuration approval is a conditional transition from draft to approved, and configuration rows are never overwritten by this adapter.

The SQL migration intentionally does not create login roles or grant runtime permissions. Customer deployment automation must provision least-privilege roles and apply the migration using a separate migration identity. The current adapters are foundational and still require PostgreSQL integration tests, transaction/recovery testing and a reviewed stale-worker lease policy before production use.
## PostgreSQL integration tests

`tests/postgres.integration.test.ts` applies the provisioning schema to the CI PostgreSQL 16 service and verifies configuration approval, approved-revision lookup, atomic competing step claims, durable success state and rejection of operations based on unapproved revisions. Run with `BE001_TEST_DATABASE_URL` set to a disposable PostgreSQL database.
All operation-store state reads and transitions are scoped by both operation ID and institution ID. The PostgreSQL adapter refuses cross-institution step claims and state changes; the integration suite exercises this boundary.
