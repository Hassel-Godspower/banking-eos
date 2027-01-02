# Banking EOS

A global, configurable institutional operating system for banks and regulated financial institutions. Banking EOS coordinates institutional structure, employees, communications, workflows, tasks, documents, meetings, reporting, governance and approved integrations.

**Boundary:** Banking EOS is an institutional operating system, not a core banking system or financial transaction-processing system. It does not own customer ledgers, deposits, withdrawals, payment execution, settlement, or financial posting.

## Explore the product

- **Banking EOS homepage and build gallery:** `index.html` — the central directory for published product builds and demos.
- **Experience Centre:** `experience-centre/index.html` — interactive institution builder, installer readiness walkthrough, synthetic dashboard, role views and sample approval flow.
- **Preview registry:** `previews/registry.json` — register each published build here with its URL, version, description and publication status.

Live previews:
- [Banking EOS homepage](https://banking-eos.vercel.app)
- [Experience Centre preview](https://banking-eos-experience-centre-rb444cp1r.vercel.app)

## Foundational decisions

- Institutional operating system with banking integrations.
- Global architecture from inception.
- Customer-owned on-premises and private-cloud deployment.
- Unified platform with independently configurable modules.
- Modular monolith with event-driven internal architecture.
- Product identity remains intentionally undecided.

## Engineering approach

HighValue Solutions will evaluate existing open-source repositories and commercial/proprietary systems as engineering references. Code reuse is permitted only where the applicable licence and terms allow it. Where code cannot lawfully be reused, the team may study independently observable concepts, architecture, interfaces and behaviour, then implement an original alternative without copying protected implementation or violating contractual restrictions.

Every candidate component must have a source-intake record, exact commit/version, licence and dependency audit, security review, provenance, reuse decision and adaptation history. No component is accepted into the product without review.

## Workforce SOP and KPI

- **SOP scheduler:** `engines/workforce-governance/src/scheduler.ts` expands approved schedules into bounded, timezone-aware, idempotent employee tasks. See `docs/WORKFORCE-SCHEDULER.md`.
- **SOP execution and review:** `task-lifecycle.ts` enforces employee submission, exact SOP-revision validation, BE-004 authorization adapter checks, supervisor confirmation/return and append-only PostgreSQL audit events. See `docs/WORKFORCE-TASK-EXECUTION.md`.
- **Employee/supervisor HTTP boundary:** `http-adapter.ts` defines trusted-session employee and supervisor task queues, task read, submission and review routes; PostgreSQL adapters set institution RLS context transaction-locally. See `docs/WORKFORCE-HTTP-ADAPTER.md`.
- **Customer PostgreSQL SOP revisions:** the revision adapter loads the exact immutable SOP revision pinned to each task and validates tenant scope before accepting a submission. See `docs/WORKFORCE-SOP-POSTGRES.md`.
- **SOP/KPI domain:** versioned SOPs, task occurrences, evidence metadata contracts and KPI assessment helpers. See `docs/WORKFORCE-SOP-KPI.md`.

## Initial documentation

See `docs/` for product requirements, architecture, registries, engineering standards and roadmap; see `docs/CUSTOMER-INSTALLATION.md` for the customer-owned database installer and security boundaries; see `docs/IPE-PROVISIONING-EXECUTION.md` for the worker execution, leases and handler model; see `docs/IPE-LOCAL-PROVISIONING.md` for the built-in local institution record handlers; and see `docs/EXPERIENCE-CENTRE.md` for the public demo and preview gallery. The interactive preview is in `experience-centre/`; `architecture/` contains technical architecture; `governance/` contains source acquisition and IP provenance; and `docs/adr/` contains accepted architecture decisions.

## Validation

Run `bash scripts/validate-foundation.sh`, `pnpm test:provisioning`, `pnpm test:experience-centre` and `pnpm test:homepage-previews` from the repository root.

## Ownership

This repository is maintained by HighValue Solutions. Product licensing and commercial distribution terms will be determined separately. Do not assume that the repository's visibility grants permission to reuse third-party components bundled or referenced here.
