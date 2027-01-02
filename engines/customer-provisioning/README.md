# Customer Provisioning & Activation Engine

This package defines the provider-neutral contracts and lifecycle for customer installation, institutional configuration, application generation and access-link provisioning. It does not yet execute host installation, run untrusted AI-generated code, or make live Cloudflare changes.

## Subsystems
- IPE: installer/bootstrap and institution provisioning orchestration.
- ICR: versioned institutional configuration registry.
- AGE: application build and release orchestration.
- ATR: approved application-template and source registry.
- TLA: temporal link lifecycle and provider adapters.

See `docs/CUSTOMER-DEPLOYMENT-LIFECYCLE.md` and ADR-0007 for normative design.

## Security
No secrets in manifests or generated bundles. No unpinned source. No automatic public exposure. Every external operation requires customer-authorized credentials and explicit policy. All generated artifacts are traceable to immutable inputs. AI output is untrusted and cannot change authority or policy.

## Status
Foundation contracts and state models only. Provider implementations, production orchestration, installer packages, UI, Cloudflare API adapter, signing infrastructure and end-to-end tests remain future work.
