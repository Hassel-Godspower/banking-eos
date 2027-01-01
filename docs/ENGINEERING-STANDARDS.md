# Engineering Standards

- TypeScript strict mode; validate external input at boundaries.
- Prefer explicit domain types, stable IDs and versioned contracts.
- Modular monolith first; no cross-engine private-table writes.
- Use service interfaces and domain events for cross-domain collaboration.
- Use transactional outbox for reliable event publication.
- Sensitive operations require server-side authorization and audit.
- Enforce RBAC and ABAC at API/service/data boundaries, not only in UI.
- Preserve effective-dated history for organisation and authority changes.
- Use migrations, compatibility checks and tested recovery procedures.
- Secrets never belong in source control or ordinary application tables.
- Add unit, integration, API, permission, workflow and security tests with features.
- Maintain SBOM, dependency pinning, licence inventory and vulnerability monitoring.
- Use structured logs with correlation IDs; never log credentials or sensitive payloads.
- Record material architectural changes as ADRs.
