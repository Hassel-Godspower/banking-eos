# BE-001 Institutional Core — Engine Specification v1.0

## 1. Purpose
Provide the authoritative institutional identity and configuration context consumed by all other Banking EOS engines.

## 2. Owned aggregates
- Institution: institutional identity, code, lifecycle, default locale, currency and time zone.
- LegalEntity: legal registration identity, type, status, registered name, jurisdiction and effective dates.
- JurisdictionAssignment: institution/legal entity presence and regulatory context over an effective period.
- InstitutionalSetting: typed, versioned setting with classification and effective dates.
- InstitutionalLocation: registered/operational location metadata (full branch hierarchy belongs to BE-003).

## 3. Lifecycle
Institution: draft → configuring → active → suspended → deactivated.
Legal entity: draft → pending_verification → active → suspended → dissolved.
Transitions are command-driven, permission-checked, reasoned and audited. Deactivation is not deletion.

## 4. Commands
CreateInstitution; UpdateInstitutionProfile; ActivateInstitution; SuspendInstitution; CreateLegalEntity; UpdateLegalEntity; ActivateLegalEntity; SuspendLegalEntity; AddJurisdictionAssignment; EndJurisdictionAssignment; SetInstitutionalSetting; ChangeInstitutionDefaults.

## 5. Queries
GetInstitution; GetInstitutionByCode; ListLegalEntities; GetLegalEntity; ListJurisdictions; GetInstitutionSettings; GetInstitutionSummary.

## 6. API outline
- POST /api/v1/institutions
- GET /api/v1/institutions/{institutionId}
- PATCH /api/v1/institutions/{institutionId}
- POST /api/v1/institutions/{institutionId}/activate
- POST /api/v1/institutions/{institutionId}/suspend
- POST /api/v1/institutions/{institutionId}/legal-entities
- GET /api/v1/institutions/{institutionId}/legal-entities
- POST /api/v1/institutions/{institutionId}/jurisdictions
- GET/PATCH /api/v1/institutions/{institutionId}/settings

## 7. Events
institution.created.v1; institution.profile_updated.v1; institution.activated.v1; institution.suspended.v1; legal_entity.created.v1; legal_entity.activated.v1; legal_entity.suspended.v1; jurisdiction.assignment_added.v1; jurisdiction.assignment_ended.v1; institutional_setting.changed.v1.

Events are emitted through the transactional outbox after the aggregate transaction commits.

## 8. Authorization
Read requires institution.context.read. Create requires institution.create. Profile updates require institution.profile.update. Lifecycle commands require institution.lifecycle.manage. Legal entity management requires institution.legal_entity.manage. Jurisdiction changes require institution.jurisdiction.manage. Settings require institution.settings.manage plus setting-specific scope. Enforce institution ID scope at service and repository boundaries. No UI-only enforcement.

## 9. Audit
Record actor, action, institution ID, aggregate ID, timestamp, correlation ID, reason, before/after hashes or redacted diff, source channel and outcome. Do not place secrets or unnecessary personal data in audit payloads.

## 10. Dependencies
Platform ID generation, authorization policy port, clock, audit port, repository ports, event outbox and database transaction boundary. No direct dependency on BE-003 or BE-004 internals.

## 11. Error model
ValidationError; NotFoundError; ConflictError; ForbiddenError; InvalidStateTransitionError; IdempotencyConflictError; PersistenceError. API adapter maps these to stable problem responses.

## 12. Acceptance criteria
Create and retrieve institution; enforce unique code; validate ISO currency and IANA time zone; manage legal entities and jurisdiction assignments; enforce lifecycle; scope all reads/writes; emit versioned events; audit all mutations; preserve historical state; pass unit, integration and authorization tests.
