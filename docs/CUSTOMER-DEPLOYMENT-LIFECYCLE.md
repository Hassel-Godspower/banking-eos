# Customer Deployment, Provisioning and Activation Lifecycle

## Purpose
Define how a customer installs Banking EOS, configures its institution, provisions employee applications and exposes approved access routes.

## 1. Installation
The customer selects an approved deployment profile: on-premises, private cloud, hybrid or air-gapped. The installer verifies supported OS/runtime, CPU and memory, storage, database, network, TLS, time synchronization, backup target and secret-management prerequisites. It creates no public route by default.

Installation outputs a deployment ID, installation manifest, platform version, component inventory, health report and bootstrap administrator activation instruction. Secrets are generated or supplied through a secret manager and are never written to logs or committed configuration.

## 2. Institution configuration
The authorized bootstrap administrator completes a guided setup:
- Institution identity, legal entities, jurisdictions and regulatory context.
- Banking profile(s), enabled modules and optional capabilities.
- Branches, subsidiaries, departments, positions and reporting relationships.
- Employee identity source, authentication provider and access policy.
- Workflows, communication channels, file/document rules and reporting framework.
- Integrations, API credentials, event mappings and network endpoints.
- Branding, localization, currencies, time zones and retention settings.
- Application delivery and external-link policy.

Configuration is validated as a whole and as individual domains. Invalid or conflicting settings block activation. Each accepted change produces a new immutable configuration revision and a diff.

## 3. Provisioning
The provisioning orchestrator plans dependencies, shows a dry-run plan, obtains explicit approval for external changes, and applies idempotent steps. It creates/configures institution-scoped records, modules, policies, storage namespaces, event subscriptions, integration registrations and initial admin roles. Each step has a stable idempotency key, precondition, postcondition, timeout, retry policy and compensation or documented manual recovery.

## 4. Application generation
The application request identifies institution, app profile, target platforms, enabled modules, branding, localization and configuration revision. The template registry resolves only approved templates and immutable source revisions. The build pipeline:
1. Verifies source repository, commit, licence, provenance and security status.
2. Generates a minimal, non-secret configuration manifest.
3. Uses deterministic generators and approved components; optional AI suggestions are treated as untrusted proposals.
4. Builds in an isolated, ephemeral runner with no production credentials.
5. Runs type, unit, integration, accessibility, dependency, SAST, secret and artifact checks.
6. Produces a software bill of materials, provenance attestation, test report, signed artifact and release record.
7. Publishes through a customer-selected artifact channel and registers the released version.

Institution-specific secrets are injected at runtime from the customer's secret manager. They must not be baked into app bundles, source, build logs or downloadable packages.

## 5. Portal and temporal links
The institution portal is the canonical employee entry point for sign-in, assigned tasks, notifications, messages and approved app downloads. Links may target an invitation, onboarding action, document, workflow, app release or portal route. Each link has an owner, target resource, scope, audience, authentication requirement, expiry, revocation state, rate limits and audit policy.

A random, high-entropy opaque token is stored only as a cryptographic hash. Tokens are single-use where appropriate. Sensitive resources require authentication and authorization at use time. Link possession alone does not confer institutional role or permanent access.

Cloudflare adapter responsibilities may include DNS, Tunnel, Access application and short-lived route configuration. All provider operations require customer authorization, least-privilege credentials, idempotency, reconciliation and audit. The provider can be replaced; platform-side checks remain mandatory.

## 6. Operations and change
Configuration updates produce a previewed reconciliation plan. App regeneration is triggered only when relevant configuration/template inputs change. Releases are versioned and rollback-capable. Links can be disabled centrally. Provider drift is detected and reconciled without overriding a deliberate customer change.

## 7. Required operational records
Deployment, institution, configuration revision, provisioning operation, template version, source commit, build, SBOM, attestation, release, link, provider resource, actor, timestamps, correlation ID, result and redacted error details.

## 8. Failure and recovery
Provisioning and provider operations use durable jobs and an outbox. Retry transient failures with bounded backoff; do not retry permanent validation or authorization failures. A partially completed deployment is visible and resumable. Rollback must not delete customer data or erase audit history. Recovery instructions identify safe manual actions and required approvals.
