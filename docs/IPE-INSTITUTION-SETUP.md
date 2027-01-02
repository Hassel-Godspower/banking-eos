# IPE Institution Setup Contract v1.0

## Purpose

This contract connects the customer-facing installer/configuration experience to the durable provisioning orchestrator. It validates an institution setup document as untrusted input and derives a dependency-ordered provisioning plan. It does not itself perform infrastructure, identity-provider, DNS, banking-system or network changes.

## Customer journey

1. Bind the setup to a customer deployment and institution ID.
2. Capture legal/display identity, institution type and jurisdiction.
3. Capture locale, IANA time zone and ISO 4217 currency.
4. Define head office, branches, subsidiaries, departments and teams using stable IDs and parent references.
5. Define role names and scopes. These are descriptive profiles only; they do not grant permissions. BE-004 remains authoritative for identity and authorization.
6. Select modules from the approved module catalogue.
7. Optionally register OIDC/SAML issuer metadata and integration endpoint metadata. Credentials are never accepted in this document.
8. Validate the complete document and display field-level issues before any side effect.
9. Generate and review a dependency-ordered provisioning plan.
10. Submit the plan through an authenticated server boundary to the durable orchestrator.

## Validation and security rules

- Only schema version 1.0 is accepted; unsupported versions fail closed.
- Country and currency use ISO alpha codes; time zone uses an IANA-style identifier.
- Organisation and role IDs must be unique. Parent references must exist and the hierarchy must be acyclic.
- Module IDs must come from the allowlisted module catalogue.
- Identity issuer and integration endpoints must use HTTPS and cannot contain embedded credentials, query strings or fragments.
- Secret-like fields (password, secret, token, API key, private key, credential or connection string) are rejected at any nesting depth.
- The setup contract cannot define authorization grants or bypass BE-004.
- Customer secrets are resolved server-side from the customer's secret manager and are never returned to the browser or included in generated application bundles.

## Provisioning plan

The builder emits steps to establish the institution boundary, persist an immutable configuration revision, provision organisation structure, register role profiles, enable approved modules, optionally register federated identity and integration endpoints, and verify readiness.

External identity-provider and integration registration steps require explicit customer approval. The plan contains stable idempotency keys, dependency references, bounded retry policy and operation/institution/configuration scope.

The plan is data, not authority. Before each side effect, an executor must re-check actor authorization, institution scope, approved configuration revision, exact-step approval, idempotency and pre/postconditions.

## Implementation status

Implemented:
- Runtime validation of setup payloads.
- Secret-field rejection and safe HTTPS endpoint checks.
- Unique identifier and organisation hierarchy cycle checks.
- Approved module allowlist.
- Dependency-ordered provisioning plan generation.
- Explicit approval flags for external identity and integration changes.
- Unit tests for valid and invalid configurations and generated plans.

Implemented in the customer-owned installer milestone:
- PostgreSQL schema installation for BE-001 and customer provisioning, with migration checksums and advisory locking.
- Customer-hosted HTTP API and same-origin administrator console for configuration drafts, approval, plan preparation and operation status.
- Injected BE-004 bearer authentication and authorization integration points; no fallback login or alternate permission model.
- Immutable configuration revision persistence, digest verification before approval and customer-database audit events.
- Transaction-scoped institution context and PostgreSQL row-level security for configuration, operations, steps and audit events.
- Loopback-first server, body-size/rate limits, no-store/security headers and customer-owned Docker deployment example.

Still required before production acceptance:
- A real, reviewed BE-004 adapter connected to the institution's identity and policy services.
- Provider executors for infrastructure, identity-provider, integration and module provisioning, with external-step approval evidence and idempotency.
- Stale-worker lease/heartbeat recovery, compensation and disaster-recovery testing.
- Application generation, isolated build runner, source/license verification, artifact signing and employee app distribution.
- Customer-specific TLS gateway, monitoring, backup/restore and penetration/security testing.

The database installer and configuration/approval/plan/status workflow are executable foundations, not a complete production installer or completed infrastructure deployment.

## Authenticated installer service boundary

The next implementation increment adds `src/installer-service.ts`, an application-service boundary between a future HTTP installer host and the existing ICR/operation-store adapters.

- The host must authenticate the session and construct trusted actor, institution, correlation and timestamp context. These values must not be trusted from the request body.
- Draft creation, approval and provisioning-plan preparation each call the injected `AuthorizationBoundary` (BE-004 integration point) before touching persistence.
- Drafts are validated before persistence and must match the authorized institution scope.
- Provisioning plans can be prepared only from an approved, revalidated configuration revision; operation creation is delegated to the institution-scoped durable operation store.
- Audit events are emitted for draft save, approval and plan preparation.
- The service has no HTTP listener, session implementation, authorization implementation, provider executor or external side effects. A host must inject the real BE-004 adapter and customer-managed persistence/audit implementations.

Tests cover authorization denial, cross-institution rejection, approval gating and approved-revision-only plan creation. This is a server-side service boundary, not a deployed or production-ready installer API.


## Customer installation and API implementation

The customer-owned database installer and authenticated HTTP API now exist as executable package components. The installer applies the Institutional Core and provisioning migrations to the customer's PostgreSQL instance with checksum verification and a migration advisory lock. The API exposes institution-scoped draft, approval, provisioning-plan and operation-status routes, and writes installer audit events to the customer's database.

The HTTP host does not implement authentication. A customer deployment must inject a BE-004-backed authenticator that verifies credentials and derives trusted actor/institution context, plus the existing BE-004 authorization boundary. The server binds to loopback by default and must sit behind the customer's TLS gateway for remote access.

Draft approval re-reads and validates the persisted content and verifies its SHA-256 digest before the conditional approval transition. The plan/status API persists and reads only customer-scoped records.

This milestone is executable application infrastructure, not yet a production installer distribution: no provider executors, public exposure, app generation, external integrations, employee accounts or infrastructure changes are performed.
