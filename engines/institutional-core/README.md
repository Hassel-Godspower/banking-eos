# BE-001 — Institutional Core Engine

Status: Phase 1 implementation foundation.

## Responsibility
Own institutional identity and operating context: institution records, legal entities, jurisdiction assignments, registered locations, currencies, time zones, institutional settings and lifecycle.

## Non-responsibilities
No customer accounts, customer balances, deposits, withdrawals, payment execution, settlement, financial posting or core banking product ledger.

## Domain invariants
- Every institution has a stable immutable ID and unique institution code within its deployment.
- Legal entities belong to exactly one institution.
- Legal entity registration identifiers are unique within their issuing jurisdiction and identifier type.
- Jurisdiction assignments are effective-dated and must not overlap for the same institution and jurisdiction role unless an explicit multi-presence policy permits it.
- A legal entity cannot be activated without its required legal identity and jurisdiction data.
- Deactivation/suspension is audited and cannot erase historical records.
- Currency codes use ISO 4217 where applicable; time zones use IANA identifiers.
- Dates are stored as UTC instants; local display uses configured IANA time zone.
- All writes carry actor, institution context, correlation ID and idempotency context where applicable.

## Initial implementation
See `src/`, `migrations/`, `contracts/` and `tests/`. This package defines domain types and ports independently of a specific web framework or database driver.
