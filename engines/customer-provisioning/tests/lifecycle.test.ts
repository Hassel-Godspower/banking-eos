import { describe, expect, it } from "vitest";
import { isLinkWithinTimeWindow, validateDeploymentManifest, type DeploymentManifest, type TemporalLinkRecord } from "../src/index.js";

const manifest: DeploymentManifest = {
  schemaVersion: "1.0", deploymentId: "dep-test", profile: "private-cloud",
  platformVersion: "0.1.0", customerManaged: true, externalExposure: "disabled",
  createdAt: "2027-01-02T09:00:00.000Z",
};

const link: TemporalLinkRecord = {
  linkId: "link-1", institutionId: "bank-a", resourceId: "release-1",
  tokenHash: "sha256:placeholder-test-hash", state: "active",
  policy: { audience: "employee", resourceType: "app-release", requiresAuthentication: true, singleUse: false, expiresAt: "2027-01-03T00:00:00.000Z" },
  provider: "customer-managed", createdBy: "admin-1", createdAt: "2027-01-02T09:00:00.000Z",
};

describe("customer provisioning lifecycle contracts", () => {
  it("accepts safe customer-managed deployment defaults", () => {
    expect(validateDeploymentManifest(manifest)).toEqual([]);
  });
  it("rejects external exposure for an air-gapped deployment", () => {
    expect(validateDeploymentManifest({ ...manifest, profile: "air-gapped", externalExposure: "approved" })).toContain("air-gapped deployments cannot enable external exposure");
  });
  it("requires an active link within its expiry window", () => {
    expect(isLinkWithinTimeWindow(link, new Date("2027-01-02T12:00:00.000Z"))).toBe(true);
    expect(isLinkWithinTimeWindow({ ...link, state: "revoked" }, new Date("2027-01-02T12:00:00.000Z"))).toBe(false);
    expect(isLinkWithinTimeWindow(link, new Date("2027-01-04T00:00:00.000Z"))).toBe(false);
  });
});
