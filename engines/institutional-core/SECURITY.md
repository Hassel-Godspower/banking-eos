# BE-001 Security Baseline

## Mandatory controls
- All commands require a verified actor context and server-side authorization decision.
- Derive institution scope from trusted authentication/session context and policy; never trust a client-selected tenant as authority.
- Enforce RBAC and ABAC at service/API boundaries and at resource access. Default deny.
- Scope every repository query and mutation to institution ID; verify ownership of nested references.
- Separate identity, position, role, permission, authority, delegation and resource scope.
- Require segregation of duties for sensitive approvals and privileged operations.
- Do not log tokens, credentials, full restricted settings or unnecessary personal data.
- Store secrets in deployment secret management; never commit them.
- Use TLS in transit and customer-controlled encryption at rest for database, object storage and backups.
- Use separate database identities for migration, runtime, audit export and backup.
- Runtime database role must not own schemas/tables or have audit mutation/truncate or migration-ledger privileges.
- Audit records must include actor, tenant, action, target, timestamp, outcome and correlation ID.
- Domain mutation, audit record and outbox event must share a transaction when the operation requires all three.
- Outbox delivery must be idempotent, observable and recoverable; insertion is not delivery.
- Apply input bounds, pagination, query timeouts and rate limits at the API boundary.
- Run dependency, licence, SBOM, vulnerability and secret scans before release.
- Lifecycle suspension/deactivation and other high-risk changes must require reason capture and policy checks.

## Security verification
See `ACCEPTANCE-GATES.md` and `SECURITY-TEST-PLAN.md`. Security requirements are not considered implemented merely because this document describes them. Each control needs implementation, automated tests and release evidence.

## Current status
The current CI typecheck and unit tests are foundation checks. Production identity integration, full authorization policy matrix, two-tenant adversarial tests, database least-privilege verification, independent audit replication, DAST and operational recovery tests remain outstanding.
