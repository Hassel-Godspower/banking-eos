# IPE Provisioning Execution Engine

Status: execution foundation implemented; provider-specific production executors and approval persistence adapters remain customer deployment work.

## Execution path

1. A customer administrator approves an immutable institution configuration revision.
2. The installer prepares a dependency-ordered plan and persists its digest and steps in the customer's PostgreSQL database.
3. A customer-managed worker calls `ProvisioningExecutionService.execute` using trusted actor context supplied by the BE-004 authentication/authorization integration.
4. The service checks `institution.provisioning.execute` with BE-004, loads the plan within the institution-scoped database transaction, verifies the plan digest, and resolves external-change approvals from a server-side `ExternalStepApprovalResolver`.
5. The customer starts the worker with `pnpm --filter @highvalue/banking-eos-customer-provisioning run:provisioning`, supplying the institution ID, operation ID and the customer's BE-004 adapter path through its environment.
6. The worker loads the customer's durable approval resolver and exact registered handlers, then calls `ProvisioningExecutionService` under the institution-scoped database transaction.
7. `ProvisioningOrchestrator` processes dependencies sequentially. It skips completed steps, refuses unapproved external changes, claims work using a database lease, and passes the stable idempotency key and an abort signal to the registered handler.
8. Completion, failure, timeout and operation status are persisted in the customer's database.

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

The included `DenyExternalStepApprovals` is the safe default. Until the customer's durable approval registry and BE-004 approval workflow are connected, external identity-provider registration and integration registration remain blocked.

## Current supported scope and limitations

Implemented:
- authenticated-service authorization boundary for execution;
- tenant-scoped plan retrieval with integrity verification;
- explicit handler allowlist and idempotency-key propagation;
- database worker leases, expired-lease reclamation and lease-owner fencing;
- step timeout and cancellation signal;
- regression tests for authorization, allowlisting, timeout, stale-worker recovery and cross-tenant isolation.

Not yet implemented:
- a standard, built-in durable external approval table and administrator approval UI/API (the worker requires the customer adapter to supply this);
- concrete institution/organisation/module persistence handlers for the full plan;
- production OIDC/SAML, Cloudflare, directory, HR or core-banking integration adapters;
- always-on worker daemon lifecycle, queue scheduling, distributed backoff and operational telemetry;
- provider reconciliation for ambiguous network timeouts;
- customer-site deployment and end-to-end security validation.

The engine must not mark an institution fully ready until the configured handlers have performed and verified all required steps. A registered local handler is not a substitute for an external provider integration.

## Deployment boundary

The worker, installer API, PostgreSQL database, approval store, secret manager and execution handlers run within the customer's on-premises/private-cloud/hybrid environment. Air-gapped deployments use customer-supplied offline artifacts and do not call public provider APIs. No HighValue-hosted worker receives customer configuration or secrets.


## Customer worker configuration

The customer supplies a module at `BANKING_EOS_BE004_ADAPTER` that exports `createProvisioningWorkerAdapters({ pool })`. It must return:
- `authorization.assertAllowed`: BE-004 decision for `institution.provisioning.execute`;
- `approvals.getApprovedStepIds`: institution- and operation-scoped durable approval evidence;
- `handlers`: an explicit list of `ProvisioningStepHandler` implementations;
- `createWorkerContext({ institutionId, operationId })`: trusted service-principal actor, institution, correlation ID and timestamp.

Required environment: `DATABASE_URL`, `BANKING_EOS_BE004_ADAPTER`, `BANKING_EOS_INSTITUTION_ID`, `BANKING_EOS_OPERATION_ID`. Optional: `BANKING_EOS_DATABASE_ROLE`, `PGSSLMODE`, `PGSSLROOTCERT`, `PGSSLCERT`, `PGSSLKEY`.

The worker opens only the customer's database connection. Remote PostgreSQL connections require TLS verification by default. The database role is applied transaction-locally by `PostgresProvisioningDatabase`; it must be a non-owner, non-BYPASSRLS role with only the required grants. The worker prints a redacted operation summary, not handler output or credentials. Exit code 0 means the plan reached ready; exit code 2 means blocked/retryable/terminal work; exit code 1 means startup or runtime failure.
