import type { ActorContext, CreateInstitutionInput, Institution, InstitutionStatus, LegalEntity, CreateLegalEntityInput, JurisdictionAssignment, AddJurisdictionAssignmentInput, InstitutionalSetting, SetInstitutionalSettingInput } from "./domain.js";
import type { InstitutionRepository, LegalEntityRepository, JurisdictionRepository, SettingRepository, IdGenerator, Clock, AuthorizationPort, AuditPort, EventOutbox, UnitOfWork } from "./ports.js";
import { ConflictError, NotFoundError, ValidationError, InvalidStateTransitionError } from "./errors.js";

const CODE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const COUNTRY = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

export interface ReferenceDataValidator {
  isSupportedCountry(code: string): boolean;
  isSupportedCurrency(code: string): boolean;
  isValidIanaTimeZone(zone: string): boolean;
  isSupportedLocale(locale: string): boolean;
}

export class InstitutionalCoreService {
  constructor(
    private readonly institutions: InstitutionRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly auth: AuthorizationPort,
    private readonly audit: AuditPort,
    private readonly outbox: EventOutbox,
    private readonly uow: UnitOfWork,
    private readonly referenceData: ReferenceDataValidator,
  ) {}

  async createInstitution(actor: ActorContext, input: CreateInstitutionInput): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.create", actor.institutionId);
    this.validateCreateInput(input);
    const existing = await this.institutions.findByCode(input.code.trim().toUpperCase());
    if (existing) throw new ConflictError("Institution code is already registered.");

    const now = this.clock.now().toISOString();
    const institution: Institution = {
      id: this.ids.next("inst"),
      code: input.code.trim().toUpperCase(),
      legalName: input.legalName.trim(),
      tradingName: input.tradingName?.trim() || undefined,
      institutionType: input.institutionType.trim(),
      status: "draft",
      countryCode: input.countryCode.toUpperCase(),
      defaultCurrency: input.defaultCurrency.toUpperCase(),
      defaultTimeZone: input.defaultTimeZone,
      defaultLocale: input.defaultLocale,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };

    return this.uow.run(async () => {
      const created = await this.institutions.create(institution);
      await this.audit.record({ actorId: actor.actorId, institutionId: created.id, action: "institution.created", aggregateId: created.id, occurredAt: now, correlationId: actor.correlationId, reason: actor.reason });
      await this.outbox.append({ id: this.ids.next("evt"), type: "institution.created.v1", version: 1, institutionId: created.id, aggregateId: created.id, occurredAt: now, actorId: actor.actorId, correlationId: actor.correlationId, payload: { code: created.code, institutionType: created.institutionType, countryCode: created.countryCode } });
      return created;
    });
  }

  async getInstitution(actor: ActorContext, id: string): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.context.read", actor.institutionId);
    const institution = await this.institutions.findById(id, actor.institutionId);
    if (!institution) throw new NotFoundError("Institution was not found in the authorized scope.");
    return institution;
  }

  async changeLifecycle(actor: ActorContext, id: string, target: InstitutionStatus): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.lifecycle.manage", actor.institutionId);
    const current = await this.institutions.findById(id, actor.institutionId);
    if (!current) throw new NotFoundError("Institution was not found in the authorized scope.");
    const allowed: Record<InstitutionStatus, InstitutionStatus[]> = {
      draft: ["configuring", "deactivated"],
      configuring: ["active", "suspended", "deactivated"],
      active: ["suspended"],
      suspended: ["active", "deactivated"],
      deactivated: [],
    };
    if (!allowed[current.status].includes(target)) throw new InvalidStateTransitionError(`Cannot transition institution from ${current.status} to ${target}.`);
    if (target === "active" && (!current.legalName || !current.code || !current.countryCode || !current.defaultCurrency || !current.defaultTimeZone)) {
      throw new ValidationError("Institution is missing mandatory identity or operating-context fields.");
    }
    const now = this.clock.now().toISOString();
    const updated = { ...current, status: target, updatedAt: now, version: current.version + 1 };
    return this.uow.run(async () => {
      const saved = await this.institutions.update(current, updated);
      const action = target === "active" ? "institution.activated.v1" : target === "suspended" ? "institution.suspended.v1" : "institution.lifecycle_changed.v1";
      await this.audit.record({ actorId: actor.actorId, institutionId: id, action, aggregateId: id, occurredAt: now, correlationId: actor.correlationId, reason: actor.reason });
      await this.outbox.append({ id: this.ids.next("evt"), type: action, version: 1, institutionId: id, aggregateId: id, occurredAt: now, actorId: actor.actorId, correlationId: actor.correlationId, payload: { previousStatus: current.status, status: target } });
      return saved;
    });
  }

  private validateCreateInput(input: CreateInstitutionInput): void {
    if (!CODE.test(input.code.trim().toUpperCase())) throw new ValidationError("Institution code must be 3–32 characters and contain only letters, numbers, underscores or hyphens.");
    if (input.legalName.trim().length < 2 || input.legalName.trim().length > 240) throw new ValidationError("Legal name must contain 2–240 characters.");
    if (!input.institutionType.trim()) throw new ValidationError("Institution type is required.");
    if (!COUNTRY.test(input.countryCode.toUpperCase()) || !this.referenceData.isSupportedCountry(input.countryCode.toUpperCase())) throw new ValidationError("Country must be a supported ISO 3166-1 alpha-2 code.");
    if (!CURRENCY.test(input.defaultCurrency.toUpperCase()) || !this.referenceData.isSupportedCurrency(input.defaultCurrency.toUpperCase())) throw new ValidationError("Currency must be a supported ISO 4217 code.");
    if (!this.referenceData.isValidIanaTimeZone(input.defaultTimeZone)) throw new ValidationError("Time zone must be a valid IANA time-zone identifier.");
    if (!this.referenceData.isSupportedLocale(input.defaultLocale)) throw new ValidationError("Locale is not supported by this deployment.");
  }
}
