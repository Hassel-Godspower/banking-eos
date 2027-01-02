# Workforce SOP Scheduler and Employee Task Engine

## Scheduling contract

The provider-neutral `DailySopScheduler` expands approved SOPs into employee-specific task occurrences in each SOP's IANA timezone.

- Daily SOPs create one occurrence per local calendar day.
- Weekly SOPs default to Monday; `scheduleRule.weekdays` may select ISO weekdays (Monday=1 through Sunday=7).
- Monthly SOPs default to the first calendar day; `scheduleRule.dayOfMonth` may select 1-31. A date absent from a month is skipped.
- Ad-hoc SOPs are not automatically scheduled.
- Local due time is converted to UTC; omitted due time defaults to 23:59 local.
- Employee/department/role/supervisor roster is resolved separately for each occurrence date, not frozen to the first day of a multi-day run.
- Occurrences use deterministic task IDs and institution-scoped idempotency keys. The database unique constraint is the concurrency boundary.
- Windows are bounded to avoid accidental bulk task generation. Each task pins the exact SOP revision.

## Trusted integration boundary

The roster adapter must derive active employment, department, role membership and current supervisor relationship from customer-owned institutional records and BE-004. It is trusted server-side code, not browser input. The scheduler rejects cross-institution, inactive, out-of-scope and self-supervised assignments.

The PostgreSQL store requires the caller to use a customer-owned database connection with `app.institution_id` established transaction-locally and a least-privilege role subject to RLS. It does not create a connection, choose a tenant or bypass RLS.

## Current implementation boundary

This milestone adds deterministic recurrence expansion, timezone conversion, dated roster resolution, bounded execution, an atomic PostgreSQL occurrence insert with an initial append-only audit event, and unit tests.

It does **not** include a cron/queue daemon, concrete BE-004 roster adapter, authenticated employee/supervisor APIs, supervisor-scope revalidation, evidence upload, notifications, overdue escalation, KPI ingestion, dashboards or full customer-environment acceptance. The scheduler is callable engine logic, not an always-running service. Do not expose it to untrusted clients or describe the overall workforce feature as production-ready.
