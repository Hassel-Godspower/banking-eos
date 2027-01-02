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
Implemented foundation now includes PostgreSQL ICR/operation adapters, a customer-run schema installer, a customer-hosted authenticated HTTP API, a same-origin institution configuration console, persistent installer audit events, transaction-scoped tenant context and PostgreSQL RLS policies. Provider executors, application build runner, artifact signing, Cloudflare API adapter, external-system integrations and customer-environment end-to-end acceptance remain future work.

## PostgreSQL persistence adapter

The ICR and operation-store adapters are exported from `src/postgres-store.ts`. They accept a customer-managed PostgreSQL query interface; the host supplies the connection pool and transaction/pool lifecycle. Operation creation, initial step rows and its initial audit event are written in one SQL statement. Configuration approval is a conditional transition from draft to approved, and configuration rows are never overwritten by this adapter.

The SQL migration intentionally does not create login roles or grant runtime permissions. Customer deployment automation must provision least-privilege roles and apply the migration using a separate migration identity. The current adapters are foundational and still require PostgreSQL integration tests, transaction/recovery testing and a reviewed stale-worker lease policy before production use.
## PostgreSQL integration tests

`tests/postgres.integration.test.ts` applies the provisioning schema to the CI PostgreSQL 16 service and verifies configuration approval, approved-revision lookup, atomic competing step claims, durable success state and rejection of operations based on unapproved revisions. Run with `BE001_TEST_DATABASE_URL` set to a disposable PostgreSQL database.
All operation-store state reads and transitions are scoped by both operation ID and institution ID. The PostgreSQL adapter refuses cross-institution step claims and state changes; the integration suite exercises this boundary.


## Customer-owned installation and configuration workflow

### 1. Install the customer database schema

Run the installer from the repository root against a PostgreSQL 14+ database owned and administered by the customer:

```sh
DATABASE_URL='postgresql://<installer-user>:<password>@<customer-db-host>:5432/<database>' pnpm install:customer
```

The installer applies BE-001 Institutional Core migrations first, then customer-provisioning migrations. It records SHA-256 checksums in a customer-owned migration ledger, serializes concurrent installers with an advisory lock, and refuses modified previously-applied migrations. Remote database connections require TLS certificate verification. TLS disablement is restricted to loopback development hosts.

Use a dedicated migration identity; do not use the application's runtime database role for schema installation.

### 2. Host the authenticated installer API

The exported `createInstallerServer` / `listenInstallerServer` functions provide customer-hosted endpoints for saving drafts, approving configuration revisions, preparing provisioning plans and reading operation status. The server binds to loopback by default. Non-loopback binding requires an explicit opt-in and a customer-managed TLS/authentication gateway.

The host must inject a BE-004-backed `InstallerRequestAuthenticator` which verifies the credential and derives actor, institution and correlation context from trusted identity claims. The installer service separately invokes the injected authorization boundary for each operation. No development login, static admin password, trusted identity header or alternate permission store is provided.

### 3. Configure and approve an institution

A customer administrator submits the institution setup document to the drafts endpoint. The service validates it, checks institution scope, stores an immutable revision and writes an audit event in the customer's database. Approval re-reads and revalidates the stored draft, checks its content digest, then performs a conditional draft-to-approved transition. The approver is taken from the authenticated server context.

### 4. Prepare and inspect provisioning

Only an approved revision can be converted into a durable provisioning plan. The operation store binds the operation ID to the institution, approved revision and plan digest. The status endpoint returns institution-scoped operation and step states.

### API routes

- `POST /api/installer/v1/institutions/{institutionId}/configuration/drafts`
- `POST /api/installer/v1/institutions/{institutionId}/configuration/{revision}/approve`
- `POST /api/installer/v1/institutions/{institutionId}/provisioning/operations`
- `GET /api/installer/v1/institutions/{institutionId}/provisioning/operations/{operationId}`
- `GET /healthz`

The customer database contains the institution configuration, operation records and installer audit events. HighValue does not receive or host these records through this runtime.

### Explicit boundary

This release makes schema installation and the authenticated configuration/approval/plan/status API executable once the customer supplies its BE-004 authenticator/authorization adapter and customer-managed PostgreSQL connection. It does not yet execute infrastructure, identity-provider, core-banking or network changes; generate employee apps; create public links; or distribute a signed native installer. Provider executors, stale-worker lease recovery, approval evidence for external steps, hardened deployment packaging and customer-environment end-to-end security testing remain required before production acceptance.


### Run the customer-hosted installer service

After applying the database migrations and installing a reviewed customer BE-004 adapter module, start the service:

```sh
DATABASE_URL='postgresql://<runtime-user>:<password>@<customer-db-host>:5432/<database>' \
BANKING_EOS_BE004_ADAPTER='/opt/banking-eos/adapters/be004-installer-adapter.mjs' \
pnpm start:customer
```

The adapter module must export `createInstallerAdapters({ pool })` and return `authenticator.authenticate(request)` plus `authorization.assertAllowed({ actorId, institutionId, action, resourceId })`. The authenticator must verify the supplied Bearer token with BE-004 and derive all actor claims from verified credentials. Never trust actor IDs, institution IDs or permissions from request JSON or arbitrary headers.

The console is available at `/installer` on the same customer-hosted origin. It keeps the short-lived bearer token in the current tab only, does not use browser storage or third-party scripts, and submits to same-origin API routes. Serve it only through the customer's TLS reverse proxy/private gateway. The service itself binds to loopback by default.
