# BE-001 Security Test Plan

## Assets
Institution records; legal-entity and jurisdiction records; institutional settings; identity and access decisions; audit history; outbox events; database credentials; migration integrity; deployment secrets.

## Trust boundaries
1. Client to HTTP edge.
2. HTTP edge to authentication/authorization services.
3. Application service to PostgreSQL.
4. Domain transaction to audit and outbox tables.
5. Outbox worker to broker/consumers.
6. Deployment/migration identity to database.
7. Institution tenant boundary to another tenant.
8. Customer environment to external identity, messaging and monitoring providers.

## Threat actors
Unauthenticated caller; low-privilege employee; employee of another institution; compromised service account; malicious/careless administrator; compromised integration credential; database operator; malicious dependency or build artefact.

## Required abuse cases

| ID | Attack / failure | Expected result |
|---|---|---|
| SEC-001 | Missing/invalid token, wrong issuer/audience, bad signature | Reject before business operation |
| SEC-002 | Expired, revoked or disabled principal | Reject; no mutation |
| SEC-003 | Caller substitutes institution ID | Derive scope from trusted context; reject mismatch |
| SEC-004 | Cross-tenant resource ID enumeration | No data disclosure or mutation |
| SEC-005 | Low-privilege user invokes admin command | Deny server-side |
| SEC-006 | Client supplies role, permission or approval flag | Ignore untrusted privilege fields |
| SEC-007 | Actor approves own restricted change | SoD policy blocks or routes independently |
| SEC-008 | Concurrent profile/settings update | Deterministic conflict or serialized result; no lost update |
| SEC-009 | Runtime role updates/deletes/truncates audit | Database rejects |
| SEC-010 | Audit/outbox write fails after domain write | Entire transaction rolls back |
| SEC-011 | Duplicate/out-of-order event delivery | Idempotency/version policy prevents duplicate side effect |
| SEC-012 | Malformed/oversized JSON or unknown fields | Reject safely; bounded resource use |
| SEC-013 | SQL injection in identifiers/search/settings | Parameterized queries; no SQL execution |
| SEC-014 | Secrets/restricted settings appear in logs | Redacted; no secret exposure |
| SEC-015 | Migration checksum tampered or old migration edited | Migration process stops |
| SEC-016 | Runtime role attempts schema administration | Denied by separate DB role grants |
| SEC-017 | Identity provider/database unavailable | Protected operations fail closed; health state visible |
| SEC-018 | Worker crashes after publish before acknowledgement | Duplicate-safe retry; no silent event loss |
| SEC-019 | Excessive requests or expensive list query | Rate, size, page bounds and timeouts enforced |
| SEC-020 | Backup copied/restored by unauthorized actor | Encryption/access controls; restore verifies integrity |

## Authorization matrix
For every command and HTTP operation record operation ID, required permission, institution scope, resource predicate, actor state, delegation/SoD rule, permitted policy attributes, expected anonymous/unauthorized/wrong-tenant/authorized results, audit event and test ID.

Default is DENY. Hiding a UI control is not authorization.

## Database roles
Use separate identities:
- be001_migrator: schema and migration privileges, only during controlled deployment.
- be001_runtime: minimum DML/sequence privileges; no schema ownership, migration-ledger mutation or audit UPDATE/DELETE/TRUNCATE.
- be001_audit_exporter: narrowly scoped read/export; export activity audited.
- be001_backup: backup/replication privileges limited to deployment design.

Runtime must not be superuser, table owner or broad schema administrator. Verify grants on a clean installation.

## Execution requirements
- Disposable real PostgreSQL, not mocks alone.
- At least two institution tenants and distinct actors.
- Redacted logs and machine-readable reports.
- Deterministic concurrency tests using barriers, not sleep timing.
- Failure injection at each transaction boundary.
- Security scans against a deployed test build with synthetic data.
- Record tool versions, database version, commit SHA, environment and timestamps.

## Findings
Use a documented severity rubric and CVSS where applicable. Critical/High block release. Medium requires owner, due date and mitigation. Exceptions require named authority, rationale, compensating controls and expiry. No exception can waive tenant isolation or audit integrity.
