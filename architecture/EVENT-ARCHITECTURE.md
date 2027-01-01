# Event Architecture

Use domain events for cross-engine notifications and a transactional outbox to avoid dual-write loss. Events carry event ID, event type, schema version, institution ID, aggregate ID, occurrence time, actor context, correlation ID and minimal payload.

Consumers must be idempotent. Provide retry policy, dead-letter handling, replay controls, schema compatibility and operational monitoring. Do not publish secrets or unnecessary personal/sensitive data. Consumers re-check authorization before exposing data to users.

Example event families: institution.created; organisation.relationship.changed; workforce.employee.appointed; task.assigned; workflow.approval.completed; document.published; integration.connection.failed; security.incident.opened.
