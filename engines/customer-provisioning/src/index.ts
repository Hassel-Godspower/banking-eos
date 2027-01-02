/** Provider-neutral contracts for the customer deployment lifecycle. */
export type DeploymentProfile = "on-premises" | "private-cloud" | "hybrid" | "air-gapped";
export type ProvisioningState =
  | "uninitialized" | "installed" | "bootstrap-required" | "configuring"
  | "validating" | "provisioning" | "ready" | "failed-retryable" | "failed-terminal";
export type GenerationState =
  | "requested" | "template-resolved" | "source-verified" | "configured"
  | "built" | "tested" | "signed" | "released" | "blocked";
export type TemporalLinkState = "requested" | "policy-checked" | "provisioned" | "active" | "expired" | "revoked" | "disabled";

export interface DeploymentManifest {
  schemaVersion: "1.0";
  deploymentId: string;
  profile: DeploymentProfile;
  platformVersion: string;
  customerManaged: true;
  externalExposure: "disabled" | "approval-required" | "approved";
  createdAt: string;
}

export interface InstitutionConfigurationRef {
  institutionId: string;
  revision: number;
  contentDigest: string;
  schemaVersion: string;
  approvedBy: string;
  approvedAt: string;
}

export interface ProvisioningStep {
  id: string;
  idempotencyKey: string;
  description: string;
  dependsOn: string[];
  requiresExternalChangeApproval: boolean;
  timeoutSeconds: number;
  retry: { maxAttempts: number; backoffSeconds: number[] };
}

export interface ProvisioningPlan {
  operationId: string;
  deploymentId: string;
  institutionId: string;
  configRevision: number;
  steps: ProvisioningStep[];
  plannedAt: string;
  requiresApproval: boolean;
}

export interface TemplateSource {
  templateId: string;
  repositoryUrl: string;
  commitSha: string;
  licenceId: string;
  licenceReviewedAt: string;
  securityStatus: "approved" | "quarantined" | "retired";
  supportedTargets: Array<"web" | "android" | "ios" | "desktop">;
}

export interface ApplicationBuildRequest {
  buildId: string;
  institutionId: string;
  configRevision: number;
  template: TemplateSource;
  target: "web" | "android" | "ios" | "desktop";
  brandingProfile: string;
  enabledModuleIds: string[];
  generatorVersion: string;
  aiAssistance: "disabled" | "suggestions-only";
}

export interface ApplicationBuildEvidence {
  buildId: string;
  sourceCommit: string;
  configRevision: number;
  artifactDigest: string;
  sbomDigest: string;
  provenanceDigest: string;
  testReportDigest: string;
  signature: string;
  signedBy: string;
  builtAt: string;
}

export interface LinkPolicy {
  audience: "employee" | "invited-user" | "external-collaborator" | "public";
  resourceType: "portal" | "app-release" | "invitation" | "document" | "workflow";
  requiresAuthentication: boolean;
  singleUse: boolean;
  expiresAt: string;
  maxUses?: number;
}

export interface TemporalLinkRecord {
  linkId: string;
  institutionId: string;
  resourceId: string;
  tokenHash: string;
  state: TemporalLinkState;
  policy: LinkPolicy;
  provider: "cloudflare" | "customer-managed";
  providerResourceId?: string;
  createdBy: string;
  createdAt: string;
  revokedAt?: string;
}

export interface AuditContext {
  actorId: string;
  institutionId: string;
  correlationId: string;
  occurredAt: string;
}

export interface ApplicationTemplateRegistry {
  resolve(templateId: string): Promise<TemplateSource>;
}

export interface IsolatedApplicationBuilder {
  build(request: ApplicationBuildRequest): Promise<{ artifactUri: string; digest: string }>;
}

export interface ApplicationReleaseVerifier {
  verify(request: ApplicationBuildRequest, artifact: { artifactUri: string; digest: string }): Promise<ApplicationBuildEvidence>;
}

export interface TemporalLinkProvider {
  provision(input: { linkId: string; resourceId: string; expiresAt: string; requiresAuthentication: boolean }): Promise<{ providerResourceId: string; url: string }>;
  revoke(providerResourceId: string): Promise<void>;
  inspect(providerResourceId: string): Promise<{ active: boolean; expiresAt?: string }>;
}

export interface AuthorizationBoundary {
  assertAllowed(input: { actorId: string; institutionId: string; action: string; resourceId?: string }): Promise<void>;
}

export interface ProvisioningAuditSink {
  record(event: string, context: AuditContext, details: Record<string, string | number | boolean | null>): Promise<void>;
}

/** Validates deployment manifest shape and safe defaults before any provisioning side effect. */
export function validateDeploymentManifest(value: DeploymentManifest): string[] {
  const errors: string[] = [];
  if (!value.deploymentId.trim()) errors.push("deploymentId is required");
  if (!value.platformVersion.trim()) errors.push("platformVersion is required");
  if (!value.customerManaged) errors.push("customer-managed ownership is required");
  if (!["on-premises", "private-cloud", "hybrid", "air-gapped"].includes(value.profile)) errors.push("unsupported deployment profile");
  if (!["disabled", "approval-required", "approved"].includes(value.externalExposure)) errors.push("invalid externalExposure policy");
  if (value.externalExposure === "approved" && value.profile === "air-gapped") errors.push("air-gapped deployments cannot enable external exposure");
  if (!Number.isFinite(Date.parse(value.createdAt))) errors.push("createdAt must be an ISO-compatible timestamp");
  return errors;
}

/** A link is usable only while active, unexpired and permitted by the authoritative policy engine. */
export function isLinkWithinTimeWindow(link: TemporalLinkRecord, now: Date = new Date()): boolean {
  return link.state === "active" && Number.isFinite(Date.parse(link.policy.expiresAt)) && Date.parse(link.policy.expiresAt) > now.getTime();
}

export * from "./orchestrator.js";
export * from "./postgres-store.js";

export * from "./institution-setup.js";

export * from "./installer-service.js";

export * from "./postgres-audit.js";
export * from "./installer-http.js";

export * from "./postgres-database.js";

export * from "./provisioning-execution.js";

export * from "./local-provisioning.js";

export * from "./external-approvals.js";
