# API Architecture

Expose versioned REST APIs described by OpenAPI. Use authenticated service boundaries, request validation, consistent error envelopes, pagination, filtering, idempotency keys for retryable commands, correlation IDs and rate limits. WebSocket or server-sent event channels may deliver authorized live updates.

Cross-engine calls use documented application services or internal contracts. Never bypass domain authorization by calling repositories directly across engines. External integrations use scoped credentials, explicit data mappings, schema versions, quotas and revocation.

Every endpoint documents actor requirements, institution scope, resource scope, permissions, input/output schemas, audit behaviour, error cases and compatibility policy.
