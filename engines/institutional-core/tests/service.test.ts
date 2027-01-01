import { describe, expect, it, vi } from "vitest";
import { InstitutionalCoreService, type ReferenceDataValidator } from "../src/service.js";
import type { ActorContext, Institution, LegalEntity, JurisdictionAssignment, InstitutionalSetting } from "../src/domain.js";
import type { InstitutionRepository, LegalEntityRepository, JurisdictionRepository, SettingRepository, IdGenerator, Clock, AuthorizationPort, AuditPort, EventOutbox, UnitOfWork } from "../src/ports.js";

const actor: ActorContext = { actorId: "user-1", institutionId: "bootstrap", correlationId: "corr-1", permissions: new Set(["institution.create", "institution.lifecycle.manage", "institution.context.read"]) };
const refs: ReferenceDataValidator = {
  isSupportedCountry: (v) => v === "NG",
  isSupportedCurrency: (v) => v === "NGN",
  isValidIanaTimeZone: (v) => v === "Africa/Lagos",
  isSupportedLocale: (v) => v === "en-NG",
};
function setup() {
  const state: { stored: Institution | null } = { stored: null };
  const entities: LegalEntity[] = [];
  const assignments: JurisdictionAssignment[] = [];
  const settingRows: InstitutionalSetting[] = [];
  const repo: InstitutionRepository = {
    create: vi.fn(async (v) => { state.stored = v; return v; }),
    findById: vi.fn(async (id, scope) => state.stored?.id === id && (scope === "bootstrap" || scope === "platform" || scope === id) ? state.stored : null),
    findByCode: vi.fn(async (code) => state.stored?.code === code ? state.stored : null),
    update: vi.fn(async (_old, next) => { state.stored = next; return next; }),
  };
  const ids: IdGenerator = { next: (prefix) => `${prefix}-generated-1` };
  const clock: Clock = { now: () => new Date("2027-01-01T00:00:00.000Z") };
  const auth: AuthorizationPort = { assertAllowed: vi.fn(async () => undefined) };
  const audit: AuditPort = { record: vi.fn(async () => undefined) };
  const outbox: EventOutbox = { append: vi.fn(async () => undefined) };
  const uow: UnitOfWork = { run: async (work) => work() };
  const legalEntities: LegalEntityRepository = {
    create: vi.fn(async (v) => { entities.push(v); return v; }),
    list: vi.fn(async (institutionId) => entities.filter(x => x.institutionId === institutionId)),
    findById: vi.fn(async (id, institutionId) => entities.find(x => x.id === id && x.institutionId === institutionId) ?? null),
    update: vi.fn(async (_current, next) => { const index = entities.findIndex(x => x.id === next.id); if (index >= 0) entities[index] = next; return next; }),
  };
  const jurisdictions: JurisdictionRepository = {
    add: vi.fn(async (v) => { assignments.push(v); return v; }),
    list: vi.fn(async (institutionId) => assignments.filter(x => x.institutionId === institutionId)),
    end: vi.fn(async (id, institutionId, effectiveTo) => { const index = assignments.findIndex(x => x.id === id && x.institutionId === institutionId); if (index < 0) throw new Error("assignment not found"); assignments[index] = { ...assignments[index]!, effectiveTo }; return assignments[index]!; }),
  };
  const settings: SettingRepository = {
    lock: vi.fn(async () => undefined),
    upsert: vi.fn(async (v) => { settingRows.push(v); return v; }),
    list: vi.fn(async (institutionId) => settingRows.filter(x => x.institutionId === institutionId)),
  };
  return { service: new InstitutionalCoreService(repo, ids, clock, auth, audit, outbox, uow, refs, legalEntities, jurisdictions, settings), repo, audit, outbox, legalEntities, jurisdictions, settings };
}
const input = { code: "HV-BANK", legalName: "HighValue Demonstration Bank", institutionType: "commercial_bank", countryCode: "NG", defaultCurrency: "NGN", defaultTimeZone: "Africa/Lagos", defaultLocale: "en-NG" };

describe("InstitutionalCoreService", () => {
  it("creates a draft institution, audits it and appends a domain event", async () => {
    const { service, repo, audit, outbox } = setup();
    const result = await service.createInstitution(actor, input);
    expect(result.status).toBe("draft");
    expect(result.code).toBe("HV-BANK");
    expect(repo.create).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledOnce();
    expect(outbox.append).toHaveBeenCalledOnce();
  });
  it("rejects unsupported country/currency/time-zone values", async () => {
    const { service } = setup();
    await expect(service.createInstitution(actor, { ...input, countryCode: "XX" })).rejects.toThrow(/Country/);
    await expect(service.createInstitution(actor, { ...input, defaultCurrency: "XYZ" })).rejects.toThrow(/Currency/);
    await expect(service.createInstitution(actor, { ...input, defaultTimeZone: "Mars/Olympus" })).rejects.toThrow(/time zone/i);
  });
  it("updates institution profile with optimistic versioning, audit and outbox", async () => {
    const { service, repo, audit, outbox } = setup();
    const created = await service.createInstitution(actor, input);
    const updated = await service.updateInstitutionProfile(actor, created.id, { legalName: "HighValue Bank Group Plc" });
    expect(updated.legalName).toBe("HighValue Bank Group Plc");
    expect(updated.version).toBe(created.version + 1);
    expect(repo.update).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(outbox.append).toHaveBeenCalledTimes(2);
  });

  it("does not allow activation directly from draft", async () => {
    const { service } = setup();
    const created = await service.createInstitution(actor, input);
    await expect(service.changeLifecycle(actor, created.id, "active")).rejects.toThrow(/Cannot transition/);
  });
  it("creates legal entities with tenant scope, audit and outbox records", async () => {
    const { service, legalEntities, audit, outbox } = setup();
    const created = await service.createInstitution(actor, input);
    const platformActor = { ...actor, institutionId: "platform", permissions: new Set([...actor.permissions, "institution.legal_entity.manage"]) };
    const entity = await service.createLegalEntity(platformActor, created.id, {
      registeredName: "HighValue Bank Nigeria Limited", entityType: "company",
      registrationIdentifier: "RC-12345", registrationAuthority: "CAC",
      jurisdictionCode: "NG", effectiveFrom: "2027-01-01",
    });
    expect(entity.institutionId).toBe(created.id);
    expect(entity.status).toBe("draft");
    expect(legalEntities.create).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledTimes(2);
    expect(outbox.append).toHaveBeenCalledTimes(2);
  });

  it("rejects jurisdiction assignments referencing another institution's legal entity", async () => {
    const { service } = setup();
    const created = await service.createInstitution(actor, input);
    const platformActor = { ...actor, institutionId: "platform" };
    await expect(service.addJurisdictionAssignment(platformActor, created.id, {
      legalEntityId: "foreign-entity", jurisdictionCode: "NG", role: "licensing", effectiveFrom: "2027-01-01",
    })).rejects.toThrow(/Legal entity was not found/);
  });

  it("versions settings and rejects mismatched value types", async () => {
    const { service, settings } = setup();
    const created = await service.createInstitution(actor, input);
    const platformActor = { ...actor, institutionId: "platform" };
    const first = await service.setInstitutionalSetting(platformActor, created.id, {
      key: "security.mfa_required", value: true, valueType: "boolean",
      classification: "restricted", effectiveFrom: "2027-01-01T00:00:00.000Z",
    });
    expect(first.version).toBe(1);
    await expect(service.setInstitutionalSetting(platformActor, created.id, {
      key: "security.mfa_required", value: "yes", valueType: "boolean",
      classification: "restricted", effectiveFrom: "2027-02-01T00:00:00.000Z",
    })).rejects.toThrow(/does not match/);
    expect(settings.lock).toHaveBeenCalledWith(created.id, "security.mfa_required");
    expect(settings.upsert).toHaveBeenCalledOnce();
  });

  it("enforces legal entity lifecycle transitions and records each change", async () => {
    const { service, legalEntities, audit, outbox } = setup();
    const created = await service.createInstitution(actor, input);
    const platformActor = { ...actor, institutionId: "platform", permissions: new Set([...actor.permissions, "institution.legal_entity.manage"]) };
    const entity = await service.createLegalEntity(platformActor, created.id, {
      registeredName: "HighValue Bank Nigeria Limited", entityType: "company",
      registrationIdentifier: "RC-12345", registrationAuthority: "CAC",
      jurisdictionCode: "NG", effectiveFrom: "2027-01-01",
    });
    await expect(service.changeLegalEntityStatus(platformActor, created.id, entity.id, "active"))
      .rejects.toThrow(/Cannot transition/);
    const pending = await service.changeLegalEntityStatus(platformActor, created.id, entity.id, "pending_verification");
    const active = await service.changeLegalEntityStatus(platformActor, created.id, entity.id, "active");
    expect(pending.version).toBe(2);
    expect(active.status).toBe("active");
    expect(active.version).toBe(3);
    expect(legalEntities.update).toHaveBeenCalledTimes(2);
    expect(audit.record).toHaveBeenCalledTimes(4);
    expect(outbox.append).toHaveBeenCalledTimes(4);
  });

  it("ends a jurisdiction assignment with an effective date and audit evidence", async () => {
    const { service, jurisdictions, audit, outbox } = setup();
    const created = await service.createInstitution(actor, input);
    const platformActor = { ...actor, institutionId: "platform", permissions: new Set([...actor.permissions, "institution.jurisdiction.manage"]) };
    const assignment = await service.addJurisdictionAssignment(platformActor, created.id, {
      jurisdictionCode: "NG", role: "licensing", effectiveFrom: "2027-01-01",
    });
    const ended = await service.endJurisdictionAssignment(platformActor, created.id, assignment.id, "2027-12-31");
    expect(ended.effectiveTo).toBe("2027-12-31");
    expect(jurisdictions.end).toHaveBeenCalledOnce();
    expect(audit.record).toHaveBeenCalledTimes(3);
    expect(outbox.append).toHaveBeenCalledTimes(3);
  });

  it("enforces institution scope on reads", async () => {
    const { service } = setup();
    const created = await service.createInstitution(actor, input);
    await expect(service.getInstitution({ ...actor, institutionId: "other-institution" }, created.id)).rejects.toThrow(/not found/);
  });
});
