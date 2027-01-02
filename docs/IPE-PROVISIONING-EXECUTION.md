# IPE Provisioning Execution Engine

Status: local institutional database handlers implemented for the core setup steps; external provider handlers and customer-specific BE-004 adapters remain deployment work.

## Execution path

1. A customer administrator approves an immutable institution configuration revision.
2. The installer prepares a dependency-ordered plan and persists its digest and steps in the customer's PostgreSQL database.
3. A customer-managed worker calls `ProvisioningExecutionService.execute` using trusted actor context supplied by the BE-004 authentication/authorization integration.
4. The service checks `institution.provisioning.execute` with BE-004, loads the plan within the institution-scoped database transaction, verifies the plan digest, and resolves external-change approvals from a server-side `ExternalStepApprovalResolver`.
5. The customer starts the worker with `pnpm --filter @highvalue/banking-eos-customer-provisioning run:provisioning`, supplying the institution ID, operation ID and the customer's BE-004 adapter path through its environment.
6. The worker loads the customer's durable approval resolver and exact registered handlers, then calls `ProvisioningExecutionService` under the institution-scoped database transaction.
7. `ProvisioningOrchestrator` processes dependencies sequentially. It skips completed steps, refuses unapproved external changes, claims work using a database lease, and passes the stable idempotency key and an abort signal to the registered handler.
8. Completion, failure, timeout and operation status are persisted in the customer's database.

## Local institutional provisioning pack

Migration `0005_local_institution_provisioning.sql` adds institution-scoped tables for installation state, immutable applied setup snapshots, organisation units, descriptive role profiles, enabled modules and readiness evidence. Every table has forced row-level security using the transaction-local `app.institution_id` scope.

`LocalInstitutionProvisioningHandlers` registers exactly these built-in local step IDs:
- `establish-institution-boundary`
- `persist-configuration-revision`
- `provision-organisation-structure`
- `register-role-profiles`
- `enable-approved-modules`
- `complete-provisioning-readiness`

Each handler re-reads the approved configuration from the customer's configuration registry, verifies its canonical SHA-256 digest and institution/deployment scope, and performs idempotent writes. Readiness is recorded only after the applied snapshot and configured record counts match the approved revision.

Role profiles are descriptive institutional metadata only. This pack does not create BE-004 users, roles, permission grants, policies or credentials. BE-004 remains the sole authority for identity and authorization. Module enablement is configuration metadata, not an entitlement or permission grant.

The local handler registry deliberately excludes `configure-federated-identity` and `register-integration-endpoints`. Those remain blocked unless a BE-004-authorized administrator approves the exact plan step IDs and the customer supplies reviewed provider handlers. No OIDC/SAML, Cloudflare, HR, directory or core-banking provider is called by this pack.

## Worker lease and recovery semantics

Migration `0004_provisioning_worker_leases.sql` adds a lease owner, expiry and heartbeat timestamp to each step.

- A step can be claimed once while pending, or reclaimed after a running worker's lease expires.
- Attempt counters are monotonic and calculated independently per step; a resumed worker automatically uses the next attempt for each step. A step at its retry limit becomes terminal.
- Only the current lease owner can mark a step succeeded or failed.
- A worker execution deadline is bounded by the step's configured timeout. The executor receives an AbortSignal and must stop local work when aborted.
- A step handler must make external calls idempotent using the supplied `idempotencyKey`. A timeout does not prove that a remote provider did not complete the request.
- If an external provider has no idempotency facility, its adapter must reconcile provider state before retrying; blind retries are not safe.

The lease is sized to exceed the configured step timeout. There is not yet a heartbeat loop for operations that need longer-running work; keep individual steps bounded and split long workflows into resumable steps.

## Handler safety

`RegisteredProvisioningStepExecutor` dispatches exact, explicitly registered step IDs only. It does not execute arbitrary shell strings, scripts, repository content or AI-generated commands. Unregistered step IDs fail closed.

Handlers must:
- run inside the customer-owned deployment;
- use customer-managed credentials from the customer's secret manager;
- enforce least privilege and explicit network destinations;
- honour AbortSignal and provider idempotency keys;
- return only a digest/reference, never credentials or sensitive response bodies;
- write auditable effects to the customer's systems.

AI-generated suggestions are not executable handlers and cannot grant permissions or approve a step.

## External change approval

The execution service does not accept approved step IDs from a browser request. It queries an injected server-side approval resolver and checks that every approved ID belongs to an external-change step in the stored plan.

Migration `0006_external_step_approvals.sql` adds a durable, institution-scoped approval table with operation/step foreign keys and forced RLS. `DurableExternalStepApprovalService` checks BE-004 actions `institution.provisioning.external-step.approve`, `institution.provisioning.external-step.revoke` and `institution.provisioning.approval.read`; it accepts only step IDs marked as external changes in the stored plan. Approval and revocation records are retained in the customer database. The worker uses `PostgresExternalStepApprovalStore` directly and rechecks each external step's current approval immediately before claiming it. The PostgreSQL claim statement also checks the active approval row in the same atomic update, closing the check/claim race. Revocation therefore blocks steps that have not yet been claimed; it cannot roll back an external action already in flight or completed. The safe `DenyExternalStepApprovals` implementation remains available for deployments that intentionally disable approvals.

## Remaining production requirements

- standard built-in durable external approval table and administrator approval UI/API;
- customer-specific BE-004 adapter and authenticated worker identity;
- reviewed provider adapters for OIDC/SAML, Cloudflare, directory, HR and core-banking integrations;
- worker daemon lifecycle, queue scheduling, distributed backoff and operational telemetry;
- provider reconciliation for ambiguous network timeouts;
- grants for the customer's non-owner runtime database role, followed by customer-environment RLS/security verification;
- end-to-end security acceptance in each target customer environment.

## Deployment boundary

The worker, installer API, PostgreSQL database, approval store, secret manager and execution handlers run within the customer's on-premises/private-cloud/hybrid environment. Air-gapped deployments use customer-supplied offline artifacts and do not call public provider APIs. No HighValue-hosted worker receives customer configuration or secrets.

## Customer worker configuration

The customer supplies a module at `BANKING_EOS_BE004_ADAPTER` that exports `createProvisioningWorkerAdapters({ pool })`. It must return BE-004 authorization, an explicit list of reviewed handlers, and a trusted worker-context factory. Durable approvals are stored and resolved by the built-in customer database approval store; no custom approval resolver is required.
- `authorization.assertAllowed`: BE-004 decision for `institution.provisioning.execute`;
- `handlers`: an explicit list of `ProvisioningStepHandler` implementations. The customer must combine the built-in local handlers with any separately reviewed provider handlers;
- `createWorkerContext({ institutionId, operationId })`: trusted service-principal actor, institution, correlation ID and timestamp.

Required environment: `DATABASE_URL`, `BANKING_EOS_BE004_ADAPTER`, `BANKING_EOS_INSTITUTION_ID`, `BANKING_EOS_OPERATION_ID`. Optional: `BANKING_EOS_DATABASE_ROLE`, `PGSSLMODE`, `PGSSLROOTCERT`, `PGSSLCERT`, `PGSSLKEY`.

The worker opens only the customer's database connection. Remote PostgreSQL connections require TLS verification by default. The database role is applied transaction-locally by `PostgresProvisioningDatabase`; it must be a non-owner, non-BYPASSRLS role with only the required grants. The worker prints a redacted operation summary, not handler output or credentials. Exit code 0 means the plan reached ready; exit code 2 means blocked/retryable/terminal work; exit code 1 means startup or runtime failure.
