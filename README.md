# Banking EOS

A global, configurable institutional operating system for banks and regulated financial institutions. Banking EOS coordinates institutional structure, employees, communications, workflows, tasks, documents, meetings, reporting, governance and approved integrations.

**Boundary:** Banking EOS is an institutional operating system, not a core banking system or financial transaction-processing system. It does not own customer ledgers, deposits, withdrawals, payment execution, settlement, or financial posting.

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

## Initial documentation

See `docs/` for product requirements, architecture, registries, engineering standards and roadmap; see `docs/CUSTOMER-INSTALLATION.md` for the customer-owned database installer, authenticated configuration console, runtime deployment and security boundaries, and `docs/IPE-PROVISIONING-EXECUTION.md` for the worker execution, leases, handler allowlist and recovery model; see `docs/EXPERIENCE-CENTRE.md` for the public product demo and conversion journey. The initial static interactive preview is in `experience-centre/`; `architecture/` for technical architecture; `governance/` for source acquisition and IP provenance; and `docs/adr/` for accepted architecture decisions.

## Initial implementation sequence

1. Institutional Core (BE-001)
2. Organisation (BE-003)
3. Identity and Access (BE-004)
4. Workforce (BE-005)
5. Customer installation foundation

## Validation

Run `bash scripts/validate-foundation.sh` from the repository root.

## Ownership

This repository is maintained by HighValue Solutions. Product licensing and commercial distribution terms will be determined separately. Do not assume that the repository's visibility grants permission to reuse third-party components bundled or referenced here.