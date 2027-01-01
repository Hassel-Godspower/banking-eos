# Banking EOS — Master Architecture v1.0

## Product definition
A global, configurable institutional operating system for banks and regulated financial institutions. It coordinates institutional structure, workforce, communication, tasks, workflows, documents, meetings, reporting, governance, risk, compliance and approved integrations.

## System boundary
Banking EOS is not a core banking system or financial system of record. Initial exclusions: customer ledgers, deposits, withdrawals, payment execution, interbank settlement, customer balance computation, core loan interest calculation and financial posting. It may consume approved data and coordinate operational workflows and exceptions.

## Accepted decisions
- Institutional operating system with banking integrations.
- Global architecture from inception.
- Customer-owned on-premises and private-cloud deployment.
- Unified platform with independently configurable modules.
- Product identity deferred.
- Modular monolith with event-driven internal architecture.

## Design principles
Configuration over hardcoding; customer data sovereignty; separation of identity, position, role, authority and scope; effective-dated organisation; RBAC plus ABAC; segregation of duties; auditability; modular boundaries; jurisdiction-specific regulatory packs; optional AI with provider abstraction.

## Banking profiles
Commercial, microfinance, digital, investment, private, cooperative, development, Islamic, mortgage and universal banking profiles. Profiles are configuration packs, not separate codebases; multiple profiles may coexist.

## Platform engines
Institutional Core; Banking Model; Organisation; Identity and Access; Workforce; Communication; Workflow; Task Management; Document Management; Meeting Management; Reporting; Intelligence; Integration; API Gateway; Notification; Audit; Security; Policy Management; Risk Management; Compliance; Incident Management; Knowledge Management; Administration; Continuity Management.

## Application architecture
Begin with a modular monolith. Enforce domain boundaries, service contracts, domain events, independent tests and module activation rules. Extract services only when justified by scale, security or deployment requirements. Engines must not write directly to another engine's private tables.

## Shared services
PostgreSQL; durable queue; transactional outbox; object storage; identity provider; policy enforcement; audit pipeline; observability; secrets management; configuration; localization; backup and recovery.

## Multi-institution boundary
An installation represents one customer institution or configured group. It may contain legal entities, subsidiaries, countries, branches and departments. Separate installations remain possible where independent data environments are required.

## AI boundary
AI is optional and provider-agnostic. It may assist search, summarisation, classification and analysis. It must obey the requesting user's access scope and cannot autonomously approve, grant privileges or execute financial transactions.
