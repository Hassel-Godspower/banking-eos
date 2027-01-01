export const INSTITUTIONAL_CORE_PERMISSIONS = [
  "institution.create",
  "institution.context.read",
  "institution.profile.update",
  "institution.lifecycle.manage",
  "institution.legal_entity.manage",
  "institution.jurisdiction.manage",
  "institution.settings.manage",
] as const;
export type InstitutionalCorePermission = typeof INSTITUTIONAL_CORE_PERMISSIONS[number];
