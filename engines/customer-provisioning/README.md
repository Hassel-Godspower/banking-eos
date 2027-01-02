# Customer Provisioning & Activation Engine

This package defines provider-neutral contracts and the first executable orchestration layer for customer installation, institutional configuration, application generation and access-link provisioning.

## Subsystems
- IPE: installer/bootstrap and institution provisioning orchestration.
- ICR: versioned institutional configuration registry.
- AGE: application build and release orchestration.
- ATR: approved application-template and source registry.
- TLA: temporal link lifecycle and provider adapters.

## Provisioning orchestrator
`src/orchestrator.ts` validates a provisioning plan, rejects invalid dependencies/cycles, checks institution context, requires exact-step approval for external changes, and executes dependency-ordered steps through injected ports. The operation store must provide atomic idempotency claims and durable step state; the executor must enforce the step idempotency key at external boundaries.

The orchestrator is deliberately provider-neutral. It does not itself install hosts, persist database records, run untrusted AI-generated code, or make live Cloudflare changes. Those require concrete adapters and integration/security testing.

## Security
No secrets in manifests or generated bundles. No unpinned source. No automatic public exposure. Every external operation requires customer-authorized credentials and explicit policy. All generated artifacts are traceable to immutable inputs. AI output is untrusted and cannot change authority or policy.

## Status
Foundation contracts and orchestration logic are implemented. Durable database adapters, installer packages, institutional configuration UI, isolated build runner, artifact signing, Cloudflare API adapter and end-to-end tests remain future work.
