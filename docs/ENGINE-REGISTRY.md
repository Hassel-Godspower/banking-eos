# Engine Specification Registry

Each engine specification must define purpose, boundaries, owned data, APIs, events, authorization rules, audit events, error model, dependencies, migration strategy, tests, versioning and operational metrics.

| ID | Engine | Initial responsibility |
|---|---|---|
| BE-001 | Institutional Core | Institution, legal entities, jurisdictions and global settings |
| BE-002 | Banking Model | Configurable banking profiles and capability packs |
| BE-003 | Organisation | Units, branches, positions and reporting relationships |
| BE-004 | Identity and Access | Authentication, authorization, scopes and delegation |
| BE-005 | Workforce | Employee lifecycle and assignments |
| BE-006 | Communication | Messaging, channels and formal correspondence |
| BE-007 | Workflow | Workflow definitions, versions and execution |
| BE-008 | Task Management | Assignment, execution, review and escalation |
| BE-009 | Document Management | Controlled documents, versions and retention |
| BE-010 | Meeting Management | Meetings, agendas, minutes and actions |
| BE-011 | Reporting | Configurable submissions and distribution |
| BE-012 | Intelligence | Search, analytics and decision support |
| BE-013 | Integration | External connector lifecycle and mappings |
| BE-014 | API Gateway | API exposure, routing and throttling |
| BE-015 | Notification | Email, SMS, push and in-app notifications |
| BE-016 | Audit | Protected audit records and integrity controls |
| BE-017 | Security | Security policy and platform safeguards |
| BE-018 | Policy Management | Institutional policies and attestations |
| BE-019 | Risk Management | Risk registers, assessments and treatment |
| BE-020 | Compliance | Obligations, controls and evidence |
| BE-021 | Incident Management | Operational and security incidents |
| BE-022 | Knowledge Management | Controlled knowledge base |
| BE-023 | Administration | Platform configuration and administration |
| BE-024 | Continuity Management | Business continuity and recovery coordination |

Initial implementation priority: BE-001, BE-003, BE-004 and BE-005. IDs are stable identifiers; changes require reviewed ADRs.

## Provisioning and delivery subsystems

These are cross-cutting platform subsystems, not separate banking business engines:

| ID | Subsystem | Responsibility |
|---|---|---|
| BE-IPE | Installer & Institutional Provisioning Engine | Customer installation, bootstrap, configuration validation and idempotent provisioning |
| BE-ICR | Institutional Configuration Registry | Versioned, approved institution configuration and reconciliation state |
| BE-AGE | Application Generation Engine | Reproducible institution-specific employee app build and release pipeline |
| BE-ATR | Application Template Registry | Allowlisted, pinned and licence-reviewed application source/templates |
| BE-TLA | Temporal Link & Access Engine | Expiring/revocable links and Cloudflare/customer-managed access adapters |

These identifiers are subsystem labels, not replacements for stable BE-001–BE-024 engine IDs.
