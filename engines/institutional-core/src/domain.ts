export type InstitutionStatus = "draft" | "configuring" | "active" | "suspended" | "deactivated";
export type LegalEntityStatus = "draft" | "pending_verification" | "active" | "suspended" | "dissolved";
export type JurisdictionRole = "incorporation" | "licensing" | "operation" | "data_residency" | "regulatory_reporting";
export type SettingValueType = "string" | "number" | "boolean" | "json";
export type DataClassification = "public" | "internal" | "confidential" | "restricted";

export interface Institution {
  id: string; code: string; legalName: string; tradingName?: string; institutionType: string;
  status: InstitutionStatus; countryCode: string; defaultCurrency: string; defaultTimeZone: string;
  defaultLocale: string; createdAt: string; updatedAt: string; version: number;
}
export interface LegalEntity {
  id: string; institutionId: string; registeredName: string; entityType: string;
  registrationIdentifier: string; registrationAuthority: string; jurisdictionCode: string;
  status: LegalEntityStatus; effectiveFrom: string; effectiveTo?: string;
  createdAt: string; updatedAt: string; version: number;
}
export interface JurisdictionAssignment {
  id: string; institutionId: string; legalEntityId?: string; jurisdictionCode: string;
  role: JurisdictionRole; effectiveFrom: string; effectiveTo?: string; reference?: string;
  createdAt: string; createdBy: string;
}
export interface InstitutionalSetting {
  id: string; institutionId: string; key: string; value: unknown; valueType: SettingValueType;
  classification: DataClassification; effectiveFrom: string; effectiveTo?: string;
  version: number; createdAt: string; createdBy: string;
}
export interface ActorContext {
  actorId: string; institutionId: string; correlationId: string; reason?: string;
  permissions: ReadonlySet<string>;
}
export interface CreateInstitutionInput {
  code: string; legalName: string; tradingName?: string; institutionType: string;
  countryCode: string; defaultCurrency: string; defaultTimeZone: string; defaultLocale: string;
}
export interface CreateLegalEntityInput {
  registeredName: string; entityType: string; registrationIdentifier: string;
  registrationAuthority: string; jurisdictionCode: string; effectiveFrom: string;
}
export interface AddJurisdictionAssignmentInput {
  legalEntityId?: string; jurisdictionCode: string; role: JurisdictionRole;
  effectiveFrom: string; reference?: string;
}
export interface SetInstitutionalSettingInput {
  key: string; value: unknown; valueType: SettingValueType;
  classification: DataClassification; effectiveFrom: string;
}
