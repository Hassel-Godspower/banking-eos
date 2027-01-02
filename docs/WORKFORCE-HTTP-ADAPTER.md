# Workforce HTTP Adapter and Tenant-Safe Persistence

The framework-neutral HTTP adapter defines three server routes: employee task read (GET `/api/workforce/tasks/:taskId`), employee submission (POST `/api/workforce/tasks/:taskId/submit`) and supervisor review (POST `/api/workforce/tasks/:taskId/review`). The host must pass its validated server-side session object to a `WorkforceSessionResolver`; request bodies cannot supply the principal, institution, actor, task owner or supervisor identity. Timestamps and correlation IDs are generated server-side. The adapter does not implement cookies, OIDC, SAML, CSRF, rate limiting or a web framework integration.

Every PostgreSQL task read and state transition now starts a customer-database transaction and sets `app.institution_id` transaction-locally before touching RLS-protected rows. A transition locks the row, compares its expected state, updates it and appends its immutable event in the same transaction. Never call these adapters with a shared HighValue database or a DB role that bypasses RLS.

The host still must supply the real BE-004 session/authorization adapter, evidence-reference verifier, SOP revision source, and customer database transaction host. The adapter is a transport boundary, not a substitute for production authentication or authorization.
