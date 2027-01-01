import { describe, expect, it, vi } from "vitest";
import { InstitutionalCoreService, type ReferenceDataValidator } from "../src/service.js";
import type { ActorContext, Institution } from "../src/domain.js";
import type { InstitutionRepository, IdGenerator, Clock, AuthorizationPort, AuditPort, EventOutbox, UnitOfWork } from "../src/ports.js";

const actor: ActorContext = { actorId: "user-1", institutionId: "bootstrap", correlationId: "corr-1", permissions: new Set(["institution.create", "institution.lifecycle.manage", "institution.context.read"]) };
const refs: ReferenceDataValidator = {
  isSupportedCountry: (v) => v === "NG",
  isSupportedCurrency: (v) => v === "NGN",
  isValidIanaTimeZone: (v) => v === "Africa/Lagos",
  isSupportedLocale: (v) => v === "en-NG",
};
function setup() {
  const state: { stored: Institution | null } = { stored: null };
  const repo: InstitutionRepository = {
    create: vi.fn(async (v) => { state.stored = v; return v; }),
    findById: vi.fn(async (id, scope) => state.stored?.id === id && scope === "bootstrap" ? state.stored : null),
    findByCode: vi.fn(async (code) => state.stored?.code === code ? state.stored : null),
    update: vi.fn(async (_old, next) => { state.stored = next; return next; }),
  };
  const ids: IdGenerator = { next: (prefix) => `${prefix}-generated-1` };
  const clock: Clock = { now: () => new Date("2027-01-01T00:00:00.000Z") };
  const auth: AuthorizationPort = { assertAllowed: vi.fn(async () => undefined) };
  const audit: AuditPort = { record: vi.fn(async () => undefined) };
  const outbox: EventOutbox = { append: vi.fn(async () => undefined) };
  const uow: UnitOfWork = { run: async (work) => work() };
  return { service: new InstitutionalCoreService(repo, ids, clock, auth, audit, outbox, uow, refs), repo, audit, outbox };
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
    await expect(service.createInstitution(actor, { ...input, defaultTimeZone: "Mars/Olympus" })).rejects.toThrow(/time zone/);
  });
  it("does not allow activation directly from draft", async () => {
    const { service } = setup();
    const created = await service.createInstitution(actor, input);
    await expect(service.changeLifecycle(actor, created.id, "active")).rejects.toThrow(/Cannot transition/);
  });
  it("enforces institution scope on reads", async () => {
    const { service } = setup();
    const created = await service.createInstitution(actor, input);
    await expect(service.getInstitution({ ...actor, institutionId: "other-institution" }, created.id)).rejects.toThrow(/not found/);
  });
});
