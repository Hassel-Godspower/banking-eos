# Workforce Task Execution, Review and KPI

Employees may read and submit only their own tasks. The authenticated server supplies the principal; browser-provided actor IDs are never trusted. Every command invokes an injected authorization adapter that must re-check current BE-004 identity, institution membership, role membership and supervisor scope. Missing or failed authorization denies the action.

Submission loads the exact SOP revision pinned to the task and reuses the domain validator: required steps must be completed and required evidence references supplied. Evidence bytes remain in customer-controlled storage. The workforce engine accepts only opaque reference, media type, byte count and SHA-256 metadata, subject to a customer evidence-policy adapter.

Supervisors may review only submitted tasks assigned to them by the authoritative roster. Self-approval is prohibited. Returning work requires a reason. Concurrent state changes return a conflict rather than overwriting a newer decision.

PostgresTaskLifecycleStore locks and re-reads the occurrence, checks expected state, updates the occurrence and appends an immutable event in one customer PostgreSQL transaction. The caller must establish institution-scoped RLS context (`app.institution_id`). The first KPI helper reports assigned count, supervisor-confirmed count and confirmation rate; employee submissions do not count as confirmed outcomes.

## Remaining production gates
A real BE-004 adapter and trusted session middleware; customer document-storage/evidence policy adapter; authenticated employee/supervisor APIs and UI; notifications and overdue escalation; durable scheduler daemon; PostgreSQL integration tests against the complete migration chain and customer roles; end-to-end customer deployment tests. This engine does not grant permissions, expose public endpoints, store evidence files, or connect to a HighValue-owned shared database.
