import type { ProvisioningPlan, ProvisioningStep } from "./index.js";

export type SetupModule = "organisation" | "workforce" | "task-workflow" | "communication" | "documents" | "reporting" | "integration-hub";

export interface InstitutionSetup {
  schemaVersion: "1.0";
  deploymentId: string;
  institutionId: string;
  legalName: string;
  displayName: string;
  institutionType: "commercial-bank" | "microfinance-bank" | "mortgage-bank" | "cooperative" | "credit-union" | "fintech" | "other-regulated";
  jurisdiction: { countryCode: string; regulatoryRegions: string[] };
  localisation: { locale: string; timeZone: string; currency: string };
  organisationUnits: Array<{ id: string; name: string; kind: "head-office" | "branch" | "subsidiary" | "department" | "team"; parentId?: string }>;
  roleProfiles: Array<{ id: string; name: string; scope: "institution" | "entity" | "branch" | "department" | "team" | "self" }>;
  enabledModules: SetupModule[];
  identity: { mode: "local-bootstrap" | "oidc" | "saml"; issuerUrl?: string; clientId?: string };
  integrations: Array<{ id: string; kind: "core-banking" | "hr" | "directory" | "document-management" | "other"; endpointUrl?: string }>;
}

export interface SetupIssue { path: string; code: string; message: string }
export interface SetupValidation { valid: boolean; issues: SetupIssue[] }

const allowedModules = new Set<SetupModule>(["organisation", "workforce", "task-workflow", "communication", "documents", "reporting", "integration-hub"]);
const secretField = /(password|passwd|secret|token|api[-_]?key|private[-_]?key|credential|connection[-_]?string)/i;
const record = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

function findSecretFields(value: unknown, path: string, issues: SetupIssue[]): void {
  if (Array.isArray(value)) { value.forEach((item, i) => findSecretFields(item, path + "[" + i + "]", issues)); return; }
  if (!record(value)) return;
  for (const [key, child] of Object.entries(value)) {
    const next = path + "." + key;
    if (secretField.test(key)) issues.push({ path: next, code: "SECRET_MATERIAL_FORBIDDEN", message: "Credentials must be supplied through the customer secret manager, not setup data." });
    findSecretFields(child, next, issues);
  }
}

function httpsEndpoint(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash;
  } catch { return false; }
}

/** Validates the untrusted setup document received from an installer API. */
export function validateInstitutionSetup(input: unknown): SetupValidation {
  const issues: SetupIssue[] = [];
  if (!record(input)) return { valid: false, issues: [{ path: "$", code: "INVALID_DOCUMENT", message: "Setup must be a JSON object." }] };
  findSecretFields(input, "$", issues);
  const required = ["deploymentId", "institutionId", "legalName", "displayName"];
  for (const key of required) {
    const value = input[key];
    if (typeof value !== "string" || !value.trim() || value.length > 160) issues.push({ path: key, code: "REQUIRED_FIELD", message: "A non-empty value of at most 160 characters is required." });
  }
  if (input.schemaVersion !== "1.0") issues.push({ path: "schemaVersion", code: "UNSUPPORTED_SCHEMA", message: "Only schema version 1.0 is supported." });
  const types = ["commercial-bank", "microfinance-bank", "mortgage-bank", "cooperative", "credit-union", "fintech", "other-regulated"];
  if (!types.includes(String(input.institutionType))) issues.push({ path: "institutionType", code: "INVALID_TYPE", message: "Unsupported institution type." });

  const jurisdiction = record(input.jurisdiction) ? input.jurisdiction : {};
  if (typeof jurisdiction.countryCode !== "string" || !/^[A-Z]{2}$/.test(jurisdiction.countryCode)) issues.push({ path: "jurisdiction.countryCode", code: "INVALID_COUNTRY", message: "Use an ISO alpha-2 country code." });
  if (!Array.isArray(jurisdiction.regulatoryRegions) || jurisdiction.regulatoryRegions.some(x => typeof x !== "string" || !x.trim())) issues.push({ path: "jurisdiction.regulatoryRegions", code: "INVALID_REGIONS", message: "Regulatory regions must be non-empty labels." });

  const localisation = record(input.localisation) ? input.localisation : {};
  if (typeof localisation.locale !== "string" || !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(localisation.locale)) issues.push({ path: "localisation.locale", code: "INVALID_LOCALE", message: "Provide a locale such as en-NG." });
  if (typeof localisation.timeZone !== "string" || !/^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)+$/.test(localisation.timeZone)) issues.push({ path: "localisation.timeZone", code: "INVALID_TIME_ZONE", message: "Provide an IANA time-zone identifier." });
  if (typeof localisation.currency !== "string" || !/^[A-Z]{3}$/.test(localisation.currency)) issues.push({ path: "localisation.currency", code: "INVALID_CURRENCY", message: "Use an ISO 4217 currency code." });

  if (!Array.isArray(input.organisationUnits) || input.organisationUnits.length === 0) {
    issues.push({ path: "organisationUnits", code: "ORGANISATION_REQUIRED", message: "At least one organisation unit is required." });
  } else {
    const units = input.organisationUnits.filter(record);
    const ids = new Set<string>();
    for (const [i, unit] of units.entries()) {
      if (typeof unit.id !== "string" || !unit.id.trim() || ids.has(unit.id)) issues.push({ path: "organisationUnits[" + i + "].id", code: "DUPLICATE_OR_EMPTY_ID", message: "Organisation unit IDs must be unique and non-empty." });
      else ids.add(unit.id);
      if (typeof unit.name !== "string" || !unit.name.trim()) issues.push({ path: "organisationUnits[" + i + "].name", code: "NAME_REQUIRED", message: "Organisation unit name is required." });
      if (!["head-office", "branch", "subsidiary", "department", "team"].includes(String(unit.kind))) issues.push({ path: "organisationUnits[" + i + "].kind", code: "INVALID_UNIT_KIND", message: "Unsupported organisation unit kind." });
    }
    const byId = new Map(units.filter(u => typeof u.id === "string").map(u => [u.id as string, u]));
    for (const [i, unit] of units.entries()) {
      if (unit.parentId !== undefined && (typeof unit.parentId !== "string" || !ids.has(unit.parentId))) issues.push({ path: "organisationUnits[" + i + "].parentId", code: "UNKNOWN_PARENT", message: "Parent must reference an existing unit." });
      const seen = new Set<string>();
      let cursor: Record<string, unknown> | undefined = unit;
      while (cursor && typeof cursor.id === "string") {
        if (seen.has(cursor.id)) { issues.push({ path: "organisationUnits", code: "HIERARCHY_CYCLE", message: "Organisation hierarchy cannot contain cycles." }); break; }
        seen.add(cursor.id);
        cursor = typeof cursor.parentId === "string" ? byId.get(cursor.parentId) : undefined;
      }
    }
  }

  if (!Array.isArray(input.roleProfiles) || input.roleProfiles.length === 0) issues.push({ path: "roleProfiles", code: "ROLES_REQUIRED", message: "At least one role profile is required." });
  else {
    const ids = new Set<string>();
    input.roleProfiles.forEach((role, i) => {
      if (!record(role) || typeof role.id !== "string" || !role.id.trim() || ids.has(role.id)) issues.push({ path: "roleProfiles[" + i + "].id", code: "DUPLICATE_OR_EMPTY_ID", message: "Role profile IDs must be unique and non-empty." });
      else ids.add(role.id);
      if (!record(role) || typeof role.name !== "string" || !role.name.trim()) issues.push({ path: "roleProfiles[" + i + "].name", code: "NAME_REQUIRED", message: "Role profile name is required." });
      if (!record(role) || !["institution", "entity", "branch", "department", "team", "self"].includes(String(role.scope))) issues.push({ path: "roleProfiles[" + i + "].scope", code: "INVALID_ROLE_SCOPE", message: "Unsupported role scope." });
    });
  }

  if (!Array.isArray(input.enabledModules) || input.enabledModules.length === 0 || input.enabledModules.some(x => typeof x !== "string" || !allowedModules.has(x as SetupModule)) || new Set(input.enabledModules).size !== input.enabledModules.length) {
    issues.push({ path: "enabledModules", code: "INVALID_MODULE_SELECTION", message: "Select unique modules from the approved module catalogue." });
  }

  const identity = record(input.identity) ? input.identity : {};
  if (!["local-bootstrap", "oidc", "saml"].includes(String(identity.mode))) issues.push({ path: "identity.mode", code: "INVALID_IDENTITY_MODE", message: "Choose local-bootstrap, oidc or saml." });
  if ((identity.mode === "oidc" || identity.mode === "saml") && !httpsEndpoint(identity.issuerUrl)) issues.push({ path: "identity.issuerUrl", code: "INVALID_ISSUER", message: "Federated identity requires an HTTPS issuer without credentials, query or fragment." });

  if (!Array.isArray(input.integrations)) issues.push({ path: "integrations", code: "INVALID_INTEGRATIONS", message: "Integrations must be an array." });
  else {
    const ids = new Set<string>();
    input.integrations.forEach((integration, i) => {
      if (!record(integration) || typeof integration.id !== "string" || !integration.id.trim() || ids.has(integration.id)) issues.push({ path: "integrations[" + i + "].id", code: "DUPLICATE_OR_EMPTY_ID", message: "Integration IDs must be unique and non-empty." });
      else ids.add(integration.id);
      if (!record(integration) || !["core-banking", "hr", "directory", "document-management", "other"].includes(String(integration.kind))) issues.push({ path: "integrations[" + i + "].kind", code: "INVALID_INTEGRATION_KIND", message: "Unsupported integration kind." });
      if (record(integration) && integration.endpointUrl !== undefined && !httpsEndpoint(integration.endpointUrl)) issues.push({ path: "integrations[" + i + "].endpointUrl", code: "INVALID_ENDPOINT", message: "Integration endpoints must be HTTPS and contain no embedded credentials, query or fragment." });
    });
  }
  return { valid: issues.length === 0, issues };
}

/** Builds a dependency-ordered plan only; no infrastructure or provider changes are executed here. */
export function createInstitutionProvisioningPlan(input: { setup: InstitutionSetup; operationId: string; configRevision: number; plannedAt: string }): ProvisioningPlan {
  const validation = validateInstitutionSetup(input.setup);
  if (!validation.valid) throw new Error("Institution setup rejected: " + validation.issues.map(x => x.path + ": " + x.code).join("; "));
  if (!input.operationId.trim()) throw new Error("operationId is required");
  if (!Number.isInteger(input.configRevision) || input.configRevision < 1) throw new Error("configRevision must be a positive integer");
  if (!Number.isFinite(Date.parse(input.plannedAt))) throw new Error("plannedAt must be a valid timestamp");
  const steps: ProvisioningStep[] = [];
  const add = (id: string, description: string, dependsOn: string[], external = false) => steps.push({
    id,
    idempotencyKey: "ipe:" + input.setup.institutionId + ":" + input.operationId + ":" + id,
    description,
    dependsOn,
    requiresExternalChangeApproval: external,
    timeoutSeconds: 120,
    retry: { maxAttempts: 3, backoffSeconds: [5, 30, 120] },
  });
  add("establish-institution-boundary", "Establish customer institution boundary and deployment binding.", []);
  add("persist-configuration-revision", "Persist the validated immutable institution configuration revision.", ["establish-institution-boundary"]);
  add("provision-organisation-structure", "Provision branches, departments, teams and reporting relationships.", ["persist-configuration-revision"]);
  add("register-role-profiles", "Register role profiles and scopes; BE-004 remains authoritative for authorization.", ["persist-configuration-revision"]);
  add("enable-approved-modules", "Enable selected modules from the approved module catalogue.", ["provision-organisation-structure", "register-role-profiles"]);
  if (input.setup.identity.mode !== "local-bootstrap") add("configure-federated-identity", "Register customer-approved OIDC/SAML identity provider; resolve secrets at runtime.", ["persist-configuration-revision"], true);
  if (input.setup.integrations.length) add("register-integration-endpoints", "Register customer integration endpoints without persisting credentials.", ["persist-configuration-revision"], true);
  const finalDependencies = steps.map(step => step.id);
  add("complete-provisioning-readiness", "Verify setup records and mark the institution ready for controlled activation.", finalDependencies);
  return {
    operationId: input.operationId,
    deploymentId: input.setup.deploymentId,
    institutionId: input.setup.institutionId,
    configRevision: input.configRevision,
    steps,
    plannedAt: input.plannedAt,
    requiresApproval: steps.some(step => step.requiresExternalChangeApproval),
  };
}
