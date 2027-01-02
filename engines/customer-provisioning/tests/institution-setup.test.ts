import { describe, expect, it } from "vitest";
import { createInstitutionProvisioningPlan, validateInstitutionSetup, type InstitutionSetup } from "../src/institution-setup.js";
import { validateProvisioningPlan } from "../src/orchestrator.js";

const base: InstitutionSetup = {
  schemaVersion: "1.0",
  deploymentId: "dep-001",
  institutionId: "inst-001",
  legalName: "Example Bank Plc",
  displayName: "Example Bank",
  institutionType: "commercial-bank",
  jurisdiction: { countryCode: "NG", regulatoryRegions: ["Nigeria"] },
  localisation: { locale: "en-NG", timeZone: "Africa/Lagos", currency: "NGN" },
  organisationUnits: [
    { id: "hq", name: "Head Office", kind: "head-office" },
    { id: "ops", name: "Operations", kind: "department", parentId: "hq" },
  ],
  roleProfiles: [{ id: "employee", name: "Employee", scope: "self" }],
  enabledModules: ["organisation", "workforce", "task-workflow"],
  identity: { mode: "local-bootstrap" },
  integrations: [],
};

describe("institution setup", () => {
  it("accepts a valid institution setup", () => {
    expect(validateInstitutionSetup(base)).toEqual({ valid: true, issues: [] });
  });

  it("rejects credentials in setup payloads", () => {
    const result = validateInstitutionSetup({ ...base, identity: { mode: "oidc", issuerUrl: "https://id.example.com", clientSecret: "never-store" } });
    expect(result.valid).toBe(false);
    expect(result.issues.some(issue => issue.code === "SECRET_MATERIAL_FORBIDDEN")).toBe(true);
  });

  it("rejects insecure endpoints and invalid module selections", () => {
    const result = validateInstitutionSetup({
      ...base,
      identity: { mode: "oidc", issuerUrl: "http://identity.example.com" },
      enabledModules: ["organisation", "unapproved"] as never,
      integrations: [{ id: "core", kind: "core-banking", endpointUrl: "https://user:pass@core.example.com" }],
    });
    expect(result.issues.some(issue => issue.code === "INVALID_ISSUER")).toBe(true);
    expect(result.issues.some(issue => issue.code === "INVALID_MODULE_SELECTION")).toBe(true);
    expect(result.issues.some(issue => issue.code === "INVALID_ENDPOINT")).toBe(true);
  });

  it("rejects cyclic organisation hierarchy", () => {
    const result = validateInstitutionSetup({
      ...base,
      organisationUnits: [
        { id: "a", name: "A", kind: "head-office", parentId: "b" },
        { id: "b", name: "B", kind: "department", parentId: "a" },
      ],
    });
    expect(result.issues.some(issue => issue.code === "HIERARCHY_CYCLE")).toBe(true);
  });

  it("rejects duplicate IDs and invalid jurisdiction", () => {
    const result = validateInstitutionSetup({
      ...base,
      jurisdiction: { countryCode: "NGA", regulatoryRegions: [] },
      organisationUnits: [{ id: "hq", name: "HQ", kind: "head-office" }, { id: "hq", name: "Duplicate", kind: "branch" }],
    });
    expect(result.issues.some(issue => issue.code === "DUPLICATE_OR_EMPTY_ID")).toBe(true);
    expect(result.issues.some(issue => issue.code === "INVALID_COUNTRY")).toBe(true);
  });
});

describe("institution provisioning plan", () => {
  it("builds a valid plan and approval-gates external identity and integration registration", () => {
    const setup: InstitutionSetup = {
      ...base,
      identity: { mode: "oidc", issuerUrl: "https://identity.example.com" },
      integrations: [{ id: "core", kind: "core-banking", endpointUrl: "https://core.example.com/api" }],
    };
    const plan = createInstitutionProvisioningPlan({ setup, operationId: "op-001", configRevision: 1, plannedAt: "2027-01-02T12:00:00.000Z" });
    expect(validateProvisioningPlan(plan)).toEqual([]);
    expect(plan.requiresApproval).toBe(true);
    expect(plan.steps.filter(step => step.requiresExternalChangeApproval).map(step => step.id)).toEqual(["configure-federated-identity", "register-integration-endpoints"]);
  });

  it("does not require external approval for local bootstrap with no integrations", () => {
    const plan = createInstitutionProvisioningPlan({ setup: base, operationId: "op-002", configRevision: 1, plannedAt: "2027-01-02T12:00:00.000Z" });
    expect(plan.requiresApproval).toBe(false);
    expect(validateProvisioningPlan(plan)).toEqual([]);
  });

  it("refuses to create a plan from invalid setup", () => {
    expect(() => createInstitutionProvisioningPlan({
      setup: { ...base, enabledModules: ["unapproved"] as never },
      operationId: "op-bad",
      configRevision: 1,
      plannedAt: "2027-01-02T12:00:00.000Z",
    })).toThrow(/Institution setup rejected/);
  });
});
