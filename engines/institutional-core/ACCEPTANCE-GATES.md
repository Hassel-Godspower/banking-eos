# BE-001 Acceptance and Security Gates v1.0

**Status:** Release-blocking acceptance specification.  
**Release policy:** Typecheck and unit tests are necessary, never sufficient.

## Release states
1. Engineering foundation.
2. Integration candidate.
3. Security-qualified candidate.
4. Release candidate.
5. Production approved.

A gate is PASS only when its evidence is attached to the release record. Missing evidence is NOT RUN, not PASS.

## Gate matrix

| Gate | Mandatory acceptance criteria | Evidence |
|---|---|---|
| G0 Product boundary | Institutional identity/context only; no customer ledger, payment execution, settlement or core banking posting | Approved scope/API/data review |
| G1 Domain correctness | Valid lifecycle transitions, stable IDs, effective dates, optimistic concurrency, no silent history overwrite | Domain and temporal tests |
| G2 Tenant isolation | Every read/write institution-scoped; cross-tenant IDs, nested references and list filters cannot leak or mutate | Two-tenant adversarial integration suite |
| G3 Authentication | Production OIDC/OAuth2 integration; issuer, audience, signature, expiry and revocation checks; MFA policy support | Identity integration report |
| G4 Authorization | Server-side RBAC+ABAC, deny by default, institution and resource scope, no client-supplied privilege trust | Complete command/API authorization matrix |
| G5 Segregation of duties | Restricted approvals and privileged administration enforce independent approval, delegation expiry and conflict checks | SoD policy tests |
| G6 Audit integrity | Actor, tenant, action, target, timestamp, correlation ID and outcome; tamper protections and independent copies | Database tamper tests and copy verification |
| G7 Transaction integrity | Domain change, audit record and outbox event commit or roll back atomically | Real PostgreSQL failure-injection tests |
| G8 Outbox delivery | Leasing, bounded retries/backoff, idempotent delivery, dead-letter path, replay controls and metrics | Worker integration tests |
| G9 Migration safety | Exact-byte checksums, immutable history, advisory lock, supported-version matrix and tested recovery | PostgreSQL upgrade report |
| G10 API contract | Running HTTP API matches OpenAPI; schemas, status codes, pagination, errors, auth and rate limits verified | API conformance report |
| G11 Data protection | TLS, encryption-at-rest guidance, secret manager, log redaction, retention and classification | Configuration review and leak tests |
| G12 Resilience | Timeouts, bounded retries, health/readiness, graceful shutdown, backup/restore and RPO/RTO | Fault-injection and restore report |
| G13 Supply chain | Pinned dependencies, lockfile, SBOM, licence/provenance, vulnerability and secret scans | Machine-readable scan artefacts |
| G14 Performance | Agreed workload baseline, bounded queries, pagination, indexes and measured latency/error targets | Repeatable benchmark |
| G15 Release operations | Signed/versioned artefact, migration compatibility, upgrade instructions, recovery plan and runbooks | Deployment rehearsal |

## Quantitative thresholds
- Zero unresolved Critical or High security findings. Any exception requires designated security authority approval; no exception can waive tenant isolation, authentication bypass, audit tampering or privilege escalation.
- 100% of exposed commands/endpoints have explicit authorization rules and positive/negative tests.
- 100% of tenant-owned database access paths are covered by tenant-isolation tests.
- 100% of security-sensitive mutations persist audit and outbox records in the same transaction.
- 100% of migrations pass on each supported PostgreSQL major version.
- 100% of backup/restore and upgrade rehearsal scenarios pass.
- No unreviewed dependency, licence, secret or provenance finding.
- Performance SLOs are agreed before benchmarking.

## Mandatory test suites
1. Domain unit tests: transitions, validation, date boundaries, version conflicts.
2. Authorization matrix: anonymous, no permission, wrong institution, wrong role, expired delegation, privileged and permitted actors.
3. Tenant isolation: two institutions; cross-tenant get/list/create/update, nested legal entity references and settings.
4. PostgreSQL integration: fresh migrations, upgrades, concurrent writes, rollback, constraints and advisory-lock contention.
5. Audit: UPDATE/DELETE/TRUNCATE attempts, runtime-role grants, actor attribution and export audit.
6. Outbox: crash before/after publish, duplicate delivery, timeout, retry exhaustion, poison event, lease expiry and replay.
7. HTTP/API: OpenAPI conformance, auth, input bounds, malformed JSON, pagination, errors and rate limits.
8. Security: SAST, dependency CVE, secret scan, DAST, injection tests and abuse/rate-limit tests.
9. Resilience: database, identity, queue, disk/object-store outages, process restart and graceful shutdown.
10. Operations: backup, restore, upgrade, recovery, monitoring and incident-runbook rehearsal.

## Release-blocking invariants
- Trusted institution scope is derived from authenticated server-side context, never blindly from request data.
- Missing authentication/authorization always denies.
- No legal entity, jurisdiction or setting can be read or mutated outside its institution.
- Domain, audit and outbox writes are atomic where required.
- Outbox insertion is not proof of event delivery.
- Runtime credentials cannot alter or erase audit records.
- Applied migrations are immutable; corrections use new migrations.
- No direct writes to another engine's private tables.
- Stable IDs and policy scope, not institution names/codes, drive authorization.
- No production secrets or real customer data in CI fixtures/logs.

## Independent sign-off
Required: engineering owner, security reviewer, database/reliability reviewer, product owner and release authority. The author of a security-sensitive change cannot be its sole approver.

## Current baseline
The repository has passing typecheck and unit tests in its current BE-001 CI workflow. These are foundation checks only. All other gates remain open until implemented, executed and evidenced.
