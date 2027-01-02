# Banking EOS Experience Centre

## Purpose

The Experience Centre is the public-facing product demonstration and conversion experience for prospective institutions. It must help a visitor understand the platform, explore its operating model, test a fictional or non-sensitive institution profile, see an illustrative institutional workspace, and move into a qualified deployment conversation or purchase/download flow.

The initial browser prototype is located at `experience-centre/index.html`. It is a static, dependency-free demonstration and can be hosted as a static website path or subdomain. It is not the customer installer, not a production provisioning console and not connected to the PostgreSQL registry.

## Visitor journey

1. **Discover** — concise overview of Banking EOS and its boundary as an institutional operating system, not a core banking transaction engine.
2. **Explore** — guided journey covering installation, institutional configuration, provisioning and employee activation.
3. **Configure** — enter institution name, type, jurisdiction, workforce band, location band, departments, roles and selected modules.
4. **Preview** — render a simulated institutional workspace: institution identity, organisational units, reporting hierarchy, role profiles, selected modules and employee workspace concepts.
5. **Convert** — request deployment information, schedule a consultation, purchase an eligible licence, or download the installer after entitlement and release checks.

## Preview safety and honesty

- The initial prototype processes input in the visitor's browser and does not submit it to a server.
- Display a clear warning not to enter credentials, customer records, account numbers, personal data or confidential information.
- The preview is illustrative only. It must never be represented as a validated institutional configuration, security assessment, compliance certification, deployment plan or live software instance.
- Do not connect this public demo to BE-004, customer databases, production integrations, real employee directories or the provisioning orchestrator.
- Do not allow preview-generated content to create accounts, grant permissions, provision infrastructure or call external systems.
- Escape all visitor-entered values before rendering. Apply server-side validation and rate limits if a future version introduces server persistence or lead capture.
- Provide a clear data-retention notice before collecting contact information. Do not require personal details to use the preview.
- Use synthetic demo records only.

## Preview evolution

### Stage 1 — static browser simulation (implemented)

- Institutional profile form.
- Configurable department and role lists.
- Module selection.
- Generated institutional dashboard mock-up with explicitly synthetic management indicators.
- Installer readiness walkthrough covering on-premises, private-cloud, hybrid and air-gapped profiles; platform and database selection; simulated approval gates.
- Role switcher with distinct executive, control/compliance, manager and employee workspace views.
- Click-through sample approval workflow with clearly simulated states.
- Sample institution loader.
- Responsive layout and explicit demo-mode disclosure.
- Automated CI validation of inline JavaScript syntax, required interactions and the no-network browser-only boundary.
- No server persistence and no external calls.

### Stage 2 — guided product walkthrough (partially implemented)

Implemented in the browser prototype:
- Installer readiness walkthrough with deployment profile, operating environment and database strategy selection; output is simulated only.
- Synthetic management dashboard indicators inside the generated institutional preview.

Remaining guided tours:

- Institutional configuration and legal identity.
- Organisation chart, roles and reporting relationships.
- Workflow and approval designer.
- Employee portal and app-generation journey.
- Temporal link expiry and revocation concepts.
- Governance, audit and reporting.

Every screen must be labelled as a demonstration, and simulated actions must not imply that live infrastructure has changed.

### Stage 3 — server-generated preview and qualified lead handoff

Only after privacy, security and retention design:
- Validate a structured preview request against a versioned public-demo schema.
- Store only the minimum data required and obtain consent before contact capture.
- Generate a signed, expiring preview reference, not a production tenant or a reusable access credential.
- Keep preview data in an isolated demo store with automatic expiry and deletion.
- Allow the visitor to export a non-sensitive preview summary.
- Provide a consent-based handoff to sales / deployment assessment.
- Prevent public demo requests from reaching customer-owned provisioning APIs.

### Stage 4 — purchase and installer entitlement

- Explain licence editions, deployment options, support and implementation scope.
- Collect only necessary billing and contracting information through an approved payment/contract process.
- Verify entitlement server-side before offering an installer download.
- Serve signed, versioned installer packages with checksums, provenance, release notes and supported-platform matrix.
- Installer activation must still occur in the customer's own environment and must not use demo credentials or demo configuration.
- Never expose private signing keys or privileged deployment secrets in the public site.

## Conversion events to measure

Use privacy-respecting aggregate analytics for:
- Tour started/completed.
- Preview generated.
- Preview module selections (aggregate only).
- Deployment information requested.
- Sales consultation requested.
- Purchase started/completed.
- Installer download initiated/completed.

Do not log raw institution forms or confidential content into analytics.

## Acceptance gates

- Mobile and desktop usability.
- Keyboard-accessible form and clear focus states.
- Input escaping and length limits.
- No external requests from the Stage 1 preview.
- Clear simulation disclaimer and safe-data warning.
- No live provisioning, access grants or banking integrations.
- Role switching, sample workflow actions and installer readiness walkthrough remain local demonstrations.
- Management indicators are synthetic, illustrative values and are not derived from customer systems.
- Automated Experience Centre validation passes in CI.
- CTA links resolve to approved sales / purchase / release endpoints.
- Privacy notice and consent are present before any future personal-data collection.
- Automated tests for input validation, escaping, preview rendering and no-network behaviour before production promotion.

## Website integration

The static prototype is at `/experience-centre/` when hosted from the repository's static root, or can be mounted as a dedicated subdomain. The actual public product website/repository and deployment target must be confirmed before connecting its navigation, analytics, purchase system and installer distribution.
