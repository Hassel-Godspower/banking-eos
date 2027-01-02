# IPE Provisioning Execution Engine

Status: execution foundation implemented; provider-specific production executors and approval persistence adapters remain customer deployment work.

## Execution path

1. A customer administrator approves an immutable institution configuration revision.
2. The installer prepares a dependency-ordered plan and persists its digest and steps in the customer's PostgreSQL database.
3. A customer-managed worker calls `ProvisioningExecutionService.execute` using trusted actor context supplied by the BE-004 authentication/authorization integration.
4. The service checks `institution.provisioning.execute` with BE-004, loads the plan within the institution-scoped database transaction, verifies the plan digest, and resolves external-change approvals from a server-side `ExternalStepApprovalResolver`.
5. `ProvisioningOrchestrator` processes dependencies sequentially. It skips completed steps, refuses unapproved external changes, claims work using a database lease, and passes the stable idempotency key and an abort signal to the registered handler.
6. Completion, failure, timeout and operation status are persisted in the customer's database.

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
- durable external approval table and administrator approval UI/API;
- concrete institution/organisation/module persistence handlers for the full plan;
- production OIDC/SAML, Cloudflare, directory, HR or core-banking integration adapters;
- worker daemon lifecycle, queue scheduling, distributed backoff and operational telemetry;
- provider reconciliation for ambiguous network timeouts;
- customer-site deployment and end-to-end security validation.

The engine must not mark an institution fully ready until the configured handlers have performed and verified all required steps. A registered local handler is not a substitute for an external provider integration.

## Deployment boundary

The worker, installer API, PostgreSQL database, approval store, secret manager and execution handlers run within the customer's on-premises/private-cloud/hybrid environment. Air-gapped deployments use customer-supplied offline artifacts and do not call public provider APIs. No HighValue-hosted worker receives customer configuration or secrets.
