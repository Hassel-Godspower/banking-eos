# ADR-0006: Event-Driven Integration

Status: Accepted

Decision: Use versioned domain events and a transactional outbox for reliable cross-engine and external integration workflows.

Rationale: Support loose coupling, replay, retries and resilient integration without cross-domain database writes.
