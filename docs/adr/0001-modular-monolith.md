# ADR-0001: Modular Monolith First

Status: Accepted

Decision: Begin with a modular monolith with event-driven internal architecture. Enforce domain ownership, contracts and independent tests. Extract services only when evidence supports the operational cost.

Rationale: Establish clear boundaries without premature distributed-system complexity.
