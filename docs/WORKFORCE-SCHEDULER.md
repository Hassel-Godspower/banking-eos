# Workforce SOP Scheduler and Employee Task Engine

## Scheduling contract

`DailySopScheduler` is a provider-neutral scheduling service. It queries approved SOPs and an authoritative roster adapter for one institution, expands the requested bounded time window in each SOP's IANA timezone, and creates employee-specific task occurrences. The roster adapter must derive active employee status, department, role membership and current supervisor relationship from customer-controlled institutional records and BE-004; browser-supplied role or supervisor identifiers are never accepted.

- Daily SOPs create one occurrence per local calendar day.
- Weekly SOPs default to Monday. Monthly SOPs default to the first calendar day. Ad-hoc SOPs are not auto-scheduled.
- The local due time is converted to UTC using the SOP timezone; when omitted it defaults to 23:59 local time.
- Existing occurrences are protected by the deterministic idempotency key and the database unique constraint on (institution_id, idempotency_key). The store implementation must perform insert-if-absent atomically.
- Schedule windows are bounded to prevent accidental bulk task creation.
- SOP revisions are pinned to each occurrence; a later revision does not rewrite previously created work.

## Safe integration boundary

The scheduler deliberately does not ship a guessed BE-004 API, database connection, queue vendor, notification provider or privileged database adapter. Supply customer-specific implementations of `WorkforceScheduleSource` and `SopOccurrenceStore`. The roster source is a trusted server-side integration, not a public API parameter. A production adapter must establish tenant context on every database transaction and revalidate current employee/supervisor eligibility before any sensitive task review.

## Current milestone boundary

This milestone adds deterministic scheduling logic and tests. It does not yet include a daemon/cron/queue runner, concrete PostgreSQL occurrence store, authenticated employee or supervisor API, supervisor review endpoint, evidence upload, notifications, or append-only event persistence. Do not expose the scheduler interfaces directly to untrusted clients or describe this package as a complete production deployment.
