# Workforce SOP, Daily Tasks and KPI Foundation

## Product behaviour

Banking EOS treats an approved SOP as a controlled, versioned operating instruction. A published SOP is scoped to an institution, department/organisation unit and one or more role profiles. It contains ordered steps, required-step flags, evidence requirements, cadence, IANA time zone, local due time and an effective period. Publishing requires approval by an actor other than the author.

A scheduling service creates a distinct task occurrence for each eligible employee and schedule period. Occurrences carry the exact SOP revision and a stable idempotency key, so a retry does not create duplicate daily work. The scheduler must resolve the current employee-to-role, department and supervisor assignment through authoritative institutional records and BE-004; client-provided supervisor IDs or role claims are not trusted.

Employees see today's assigned SOP tasks, instructions, due times and required evidence. The employee submits completed step IDs and evidence references. Submission is not confirmation. The assigned supervisor receives a review queue and must explicitly confirm or return the task; a return requires a reason. The employee cannot approve their own task. Every transition must be persisted with actor, timestamp, institution, correlation ID and immutable event history by the service layer.

## KPI model

KPI definitions are versioned and scoped to departments and role profiles. Definitions specify unit, measurement direction, aggregation, target, period and source (manual-attested or system integration). Observations retain the source reference, recorder and timestamp; optional attestation is separate from data entry. KPI calculations must show the raw observation, target, variance, period and provenance. KPI status is not itself a disciplinary decision or an authorization signal.

Examples include processing accuracy, turnaround time, reconciliation completion, service-level attainment, control-review timeliness and approved training completion. Metrics must be measurable and have a clear denominator, period, source and accountable owner. Avoid simplistic cross-role rankings: roles and branches need comparable definitions and contextual interpretation.

## Separation of duties and control requirements

- BE-004 remains authoritative for identity, role membership, supervisor relationships and action/resource authorization.
- SOP author, publisher/approver, employee and supervisor are distinct audited actors. At minimum, author and publisher differ; employee and reviewer differ.
- A manager may review only tasks within the supervisor's current authorized scope. Recheck BE-004 immediately before review.
- SOP revision changes do not silently rewrite already-issued tasks. New occurrences use the currently effective approved revision.
- Evidence is stored in customer-controlled document storage; the database stores opaque evidence references, not public file URLs.
- Retention, legal hold, redaction and access to evidence are customer policy decisions.
- Missed deadlines create an overdue state and escalation event; they do not fabricate completion.
- KPI records must retain provenance and corrections as new auditable records, not overwrite historical facts.
- Customer-owned database and deployment boundaries apply; RLS is institution-scoped.
- SOPs cannot override regulatory controls, BE-004 permissions, maker-checker rules or transaction-system controls.

## Current implementation boundary

This milestone provides provider-neutral TypeScript contracts, validation, deterministic task occurrence creation, employee submission and supervisor review transition guards, KPI assessment helpers, tests and an institution-scoped PostgreSQL schema foundation.

It does **not** yet provide the production scheduler/queue, authenticated API routes, BE-004 adapter, supervisor-scope lookup, evidence upload/storage integration, notification delivery, event/audit writer, full immutable event log, KPI ingestion adapters, dashboards or end-to-end customer deployment. Do not expose these tables or functions directly to public clients. Implement those integrations before describing the feature as production-ready.


The scheduler resolves roster membership separately for each occurrence date, so a multi-day scheduling window does not freeze employee or supervisor assignments to the first day. Weekly schedules may select ISO weekdays (Monday=1); monthly schedules may select a calendar day (1-31). A monthly day that does not exist in a given month is naturally skipped.
