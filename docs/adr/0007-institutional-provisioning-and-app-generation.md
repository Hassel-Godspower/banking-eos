# ADR-0007: Customer-controlled institutional provisioning and application generation

- Status: Accepted architectural direction; implementation staged
- Date: 2027-01-02
- Scope: Customer-owned on-premises and private-cloud deployments

## Context
A customer installs Banking EOS, configures its institution, and expects the platform to provision an operational environment, institution-specific employee applications and controlled shareable access links. These capabilities must preserve customer data sovereignty and the platform's authoritative security boundary.

## Decision
The lifecycle is coordinated by the platform but split into independently deployable and replaceable subsystems:

1. Installer and Institutional Provisioning Engine (IPE): installation, bootstrap, institution configuration, validation and provisioning.
2. Application Generation Engine (AGE): selects approved templates/repositories, produces reproducible institution-specific applications, and verifies build artifacts.
3. Temporal Link and Access Engine (TLA): creates, expires, revokes and audits external access routes using a Cloudflare adapter initially.
4. Institutional Configuration Registry (ICR): versioned source of truth for approved institution configuration and provisioning state.
5. Application Template Registry (ATR): allowlisted repository/template catalogue with pinned revisions, licence metadata, build instructions and security status.

## Non-negotiable boundaries
- The customer's installation and institutional data remain under customer control.
- BE-001/ICR is authoritative for institutional configuration; BE-004 is authoritative for identity and authorization; generated apps cannot create their own permissions.
- AI is optional and assistive. AI output is untrusted input, must be reviewed/validated, and cannot grant access, approve a bank workflow, change security policy or execute financial transactions.
- Repository sources are allowlisted, pinned to immutable commit SHAs, licence-reviewed, vulnerability-scanned and built in an isolated environment. A restrictive licence is not permission to copy code; reuse must comply with its terms or be independently reimplemented from lawful specifications.
- Cloudflare is an adapter, not a security authority. A link never bypasses BE-004 authentication, authorization, policy evaluation or resource-level checks.
- The platform must support alternative build and link providers so customer deployments are not locked to GitHub, a particular AI provider or Cloudflare.
- External exposure is opt-in, explicit, scoped, logged and revocable. No public tunnel or DNS route is created by default.

## Provisioning state machine
`UNINITIALIZED -> INSTALLED -> BOOTSTRAP_REQUIRED -> CONFIGURING -> VALIDATING -> PROVISIONING -> READY`
Failure transitions enter `FAILED_RETRYABLE` or `FAILED_TERMINAL` with a redacted diagnostic and correlation ID. Changes after READY create a new configuration revision and a controlled reconciliation plan; they do not silently mutate the installation.

## Application generation state machine
`REQUESTED -> TEMPLATE_RESOLVED -> SOURCE_VERIFIED -> CONFIGURED -> BUILT -> TESTED -> SIGNED -> RELEASED`
Any failed gate blocks release. Generated artifact, template commit, configuration revision, toolchain, SBOM, test results and provenance must be recorded.

## Temporal link state machine
`REQUESTED -> POLICY_CHECKED -> PROVISIONED -> ACTIVE -> EXPIRED | REVOKED | DISABLED`
The database stores the authoritative link record, owner, resource, scope, policy, created/expiry/revocation timestamps and provider reference. Provider-side expiry is defense in depth; every request is checked against BE-004 and resource policy.

## Deployment profiles
- Air-gapped/on-premises: no required external dependency; local artifact and access providers must be supported.
- Private cloud: customer-managed network, identity, secrets, storage and database.
- Hybrid: optional Cloudflare Tunnel/Access adapter, enabled only after customer approval and network/security review.

## Consequences
The installer becomes a controlled bootstrap and reconciliation system, not a one-shot script. Application generation is a supply-chain pipeline, not arbitrary AI code execution. Shareable links are policy-bound access handles, not bearer credentials with unrestricted authority.

## Acceptance gates
- Installation is repeatable, idempotent and resumable.
- Customer configuration is schema-validated, versioned, exportable and restorable.
- Provisioning cannot cross customer/institution boundaries.
- Generated applications are reproducible from pinned inputs and pass signed build, dependency, secret, SAST and artifact checks.
- Link expiry/revocation is enforced by the platform even if provider configuration is stale.
- Provider outages do not corrupt institutional configuration or silently weaken access control.
- All lifecycle transitions are auditable and correlate to a deployment, config revision, actor and operation ID.
