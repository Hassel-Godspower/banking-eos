# Banking EOS Experience Centre

## Purpose

The Experience Centre is the public-facing product demonstration and conversion experience for prospective institutions. It must help a visitor understand the platform, explore its operating model, test a fictional or non-sensitive institution profile, see an illustrative institutional workspace, and move into a qualified deployment conversation or purchase/download flow.

The browser prototype is at `experience-centre/index.html`. The repository homepage at `index.html` is the central Banking EOS product site and preview gallery. It loads published entries from `previews/registry.json`, so product builds can be opened from one homepage.

## Visitor journey

1. **Discover** — understand Banking EOS as an institutional operating system, not a core banking transaction engine.
2. **Explore** — open published product builds from the central homepage gallery.
3. **Configure** — use the Experience Centre to enter a fictional/non-sensitive institution name, type, jurisdiction, workforce band, departments, roles and selected modules.
4. **Preview** — see an illustrative workspace with organisation units, reporting hierarchy, role profiles, modules and synthetic management indicators.
5. **Convert** — request deployment information through HighValue Solutions.

## Preview safety and honesty

- The Experience Centre processes institution-builder input in the browser and does not submit it to a server.
- Do not enter credentials, customer records, account numbers, personal data or confidential information.
- Previews are illustrative only. They are not validated configurations, security assessments, compliance certifications, deployment plans or live software instances.
- Never connect the public demo to BE-004, customer databases, production integrations, real employee directories or the provisioning orchestrator.
- Preview-generated content cannot create accounts, grant permissions, provision infrastructure or call external systems.
- Escape visitor-entered values before rendering. Obtain consent and define retention before collecting contact information.
- Use synthetic demo records only.

## Preview gallery registry

`previews/registry.json` is the source of truth for public preview cards. Each entry contains a stable ID, title, category, version, publication status, short description and URL. Only entries with `status: "published"` are rendered. URLs must be HTTP(S); external links open separately with `noopener`.

When a new Vercel, web, mobile or desktop preview is ready, add or update its registry entry in the same pull request as the build. Keep old builds as `retired` or `draft` rather than deleting provenance. Never register private customer deployments, authenticated internal URLs, temporary credentials or customer data. The homepage gallery is intentionally a public directory, not a deployment control plane.

Validate the gallery with `pnpm test:homepage-previews`. The Experience Centre has its own browser-only validation via `pnpm test:experience-centre`.

## Current Experience Centre capabilities

- Institution profile form with departments, role profiles and module selections.
- Generated illustrative institutional dashboard.
- Installer readiness walkthrough for on-premises, private-cloud, hybrid and air-gapped targets.
- Role switcher with executive, control/compliance, manager and employee workspace views.
- Sample approval workflow with simulated states.
- Sample institution loader.
- Responsive layout and explicit demo-mode disclosure.
- No server persistence and no external calls from the Experience Centre simulation.

## Not represented as live capabilities

The public previews do not execute the customer installer, authenticate through BE-004, create a real institution, generate signed employee applications, provision temporal links, connect to banking systems or issue licences. Those remain customer-deployment and product-release workstreams.

## Future preview evolution

- Add guided tours for employee app generation, temporal link expiry/revocation, governance, audit and reporting.
- Add isolated server-generated previews only after privacy, retention and security design.
- Add purchase and installer downloads only after server-side entitlement checks and signed release distribution.
- Keep all demo input isolated from customer provisioning APIs.

## Acceptance gates

- Mobile and desktop usability.
- Keyboard-accessible form and clear focus states.
- Input escaping and length limits.
- Clear simulation disclaimer and safe-data warning.
- No live provisioning, access grants or banking integrations.
- Automated Experience Centre and homepage gallery validation passes in CI.
- CTA links resolve to approved sales / purchase / release endpoints.
- Privacy notice and consent are present before any future personal-data collection.
