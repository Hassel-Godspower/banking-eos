# Database Architecture

PostgreSQL is the initial relational system of record for Banking EOS institutional data. Use logical schemas: platform, institution, organisation, identity, workforce, access, communication, workflow, tasks, documents, meetings, reporting, integration, audit, risk, compliance, incidents and continuity.

Initial entities: institutions, legal_entities, organisational_units, organisational_relationships, locations, positions, employees, employment_assignments, users, roles, permissions, access_policies, delegations, workflows, workflow_versions, workflow_instances, tasks, task_assignments, documents, document_versions, document_permissions, channels, messages, announcements, meetings, reports, report_submissions, integrations, integration_events and audit_events.

Rules: stable identifiers; foreign keys and constraints; institution/legal-entity boundary enforcement; effective-dated relationships; immutable approved workflow versions; actor attribution for sensitive changes; transactions for related writes; explicit retention; object-level authorization; migration versioning and restore testing.

Do not create customer ledger or transaction tables in the initial scope. External financial data is stored only where an approved integration and retention purpose require it, with source provenance.
