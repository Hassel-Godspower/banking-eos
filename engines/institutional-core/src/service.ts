import type {
  ActorContext, CreateInstitutionInput, Institution, InstitutionStatus, LegalEntity,
  CreateLegalEntityInput, JurisdictionAssignment, AddJurisdictionAssignmentInput,
  InstitutionalSetting, SetInstitutionalSettingInput,
} from "./domain.js";
import type {
  InstitutionRepository, LegalEntityRepository, JurisdictionRepository, SettingRepository,
  IdGenerator, Clock, AuthorizationPort, AuditPort, EventOutbox, UnitOfWork,
} from "./ports.js";
import { ConflictError, NotFoundError, ValidationError, InvalidStateTransitionError } from "./errors.js";

const CODE = /^[A-Z0-9][A-Z0-9_-]{2,31}$/;
const COUNTRY = /^[A-Z]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KEY = /^[a-z][a-z0-9_.-]{1,159}$/;

export interface ReferenceDataValidator {
  isSupportedCountry(code: string): boolean;
  isSupportedCurrency(code: string): boolean;
  isValidIanaTimeZone(zone: string): boolean;
  isSupportedLocale(locale: string): boolean;
}

export type UpdateInstitutionInput = Partial<Omit<CreateInstitutionInput, "code">>;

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
    private readonly legalEntities?: LegalEntityRepository,
    private readonly jurisdictions?: JurisdictionRepository,
    private readonly settings?: SettingRepository,
  ) {}

  async createInstitution(actor: ActorContext, input: CreateInstitutionInput): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.create", actor.institutionId);
    this.validateCreateInput(input);
    const code = input.code.trim().toUpperCase();
    if (await this.institutions.findByCode(code)) throw new ConflictError("Institution code is already registered.");
    const now = this.clock.now().toISOString();
    const institution: Institution = {
      id: this.ids.next("inst"), code, legalName: input.legalName.trim(),
      tradingName: input.tradingName?.trim() || undefined, institutionType: input.institutionType.trim(),
      status: "draft", countryCode: input.countryCode.toUpperCase(),
      defaultCurrency: input.defaultCurrency.toUpperCase(), defaultTimeZone: input.defaultTimeZone,
      defaultLocale: input.defaultLocale, createdAt: now, updatedAt: now, version: 1,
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

  async updateInstitutionProfile(actor: ActorContext, id: string, patch: UpdateInstitutionInput): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.profile.update", actor.institutionId);
    const current = await this.institutions.findById(id, actor.institutionId);
    if (!current) throw new NotFoundError("Institution was not found in the authorized scope.");
    const nextInput: CreateInstitutionInput = {
      code: current.code, legalName: patch.legalName ?? current.legalName,
      tradingName: patch.tradingName ?? current.tradingName, institutionType: patch.institutionType ?? current.institutionType,
      countryCode: patch.countryCode ?? current.countryCode, defaultCurrency: patch.defaultCurrency ?? current.defaultCurrency,
      defaultTimeZone: patch.defaultTimeZone ?? current.defaultTimeZone, defaultLocale: patch.defaultLocale ?? current.defaultLocale,
    };
    this.validateCreateInput(nextInput);
    const now = this.clock.now().toISOString();
    const next: Institution = {
      ...current, legalName: nextInput.legalName.trim(), tradingName: nextInput.tradingName?.trim() || undefined,
      institutionType: nextInput.institutionType.trim(), countryCode: nextInput.countryCode.toUpperCase(),
      defaultCurrency: nextInput.defaultCurrency.toUpperCase(), defaultTimeZone: nextInput.defaultTimeZone,
      defaultLocale: nextInput.defaultLocale, updatedAt: now, version: current.version + 1,
    };
    return this.uow.run(async () => {
      const saved = await this.institutions.update(current, next);
      await this.audit.record({ actorId: actor.actorId, institutionId: id, action: "institution.profile.updated", aggregateId: id, occurredAt: now, correlationId: actor.correlationId, reason: actor.reason });
      await this.outbox.append({ id: this.ids.next("evt"), type: "institution.profile_updated.v1", version: 1, institutionId: id, aggregateId: id, occurredAt: now, actorId: actor.actorId, correlationId: actor.correlationId, payload: { version: saved.version } });
      return saved;
    });
  }

  async changeLifecycle(actor: ActorContext, id: string, target: InstitutionStatus): Promise<Institution> {
    await this.auth.assertAllowed(actor, "institution.lifecycle.manage", actor.institutionId);
    const current = await this.institutions.findById(id, actor.institutionId);
    if (!current) throw new NotFoundError("Institution was not found in the authorized scope.");
    const allowed: Record<InstitutionStatus, InstitutionStatus[]> = {
      draft: ["configuring", "deactivated"], configuring: ["active", "suspended", "deactivated"],
      active: ["suspended"], suspended: ["active", "deactivated"], deactivated: [],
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

  async createLegalEntity(actor: ActorContext, institutionId: string, input: CreateLegalEntityInput): Promise<LegalEntity> {
    const repo = this.requireRepo(this.legalEntities, "Legal-entity");
    await this.assertInstitution(actor, institutionId, "institution.legal_entity.manage");
    this.validateText(input.registeredName, "Registered name", 2, 240);
    this.validateText(input.entityType, "Entity type", 1, 80);
    this.validateText(input.registrationIdentifier, "Registration identifier", 1, 160);
    this.validateText(input.registrationAuthority, "Registration authority", 1, 160);
    this.validateJurisdiction(input.jurisdictionCode);
    this.validateDate(input.effectiveFrom, "Effective-from date");
    const now = this.clock.now().toISOString();
    const entity: LegalEntity = {
      id: this.ids.next("lent"), institutionId, registeredName: input.registeredName.trim(),
      entityType: input.entityType.trim(), registrationIdentifier: input.registrationIdentifier.trim(),
      registrationAuthority: input.registrationAuthority.trim(), jurisdictionCode: input.jurisdictionCode.toUpperCase(),
      status: "draft", effectiveFrom: input.effectiveFrom, createdAt: now, updatedAt: now, version: 1,
    };
    return this.uow.run(async () => {
      const saved = await repo.create(entity);
      await this.recordChange(actor, institutionId, saved.id, "institution.legal_entity.created", "institution.legal_entity_created.v1", { jurisdictionCode: saved.jurisdictionCode, status: saved.status });
      return saved;
    });
  }

  async listLegalEntities(actor: ActorContext, institutionId: string): Promise<LegalEntity[]> {
    const repo = this.requireRepo(this.legalEntities, "Legal-entity");
    await this.assertInstitution(actor, institutionId, "institution.context.read");
    return repo.list(institutionId);
  }

  async changeLegalEntityStatus(actor: ActorContext, institutionId: string, id: string, target: LegalEntity["status"]): Promise<LegalEntity> {
    const repo = this.requireRepo(this.legalEntities, "Legal-entity");
    await this.assertInstitution(actor, institutionId, "institution.legal_entity.manage");
    const current = await repo.findById(id, institutionId);
    if (!current) throw new NotFoundError("Legal entity was not found in this institution.");
    const transitions: Record<LegalEntity["status"], LegalEntity["status"][]> = {
      draft: ["pending_verification"],
      pending_verification: ["active", "suspended"],
      active: ["suspended"],
      suspended: ["active", "dissolved"],
      dissolved: [],
    };
    if (!transitions[current.status].includes(target)) {
      throw new InvalidStateTransitionError(`Cannot transition legal entity from ${current.status} to ${target}.`);
    }
    const now = this.clock.now().toISOString();
    const next: LegalEntity = { ...current, status: target, updatedAt: now, version: current.version + 1 };
    return this.uow.run(async () => {
      const saved = await repo.update(current, next);
      await this.recordChange(actor, institutionId, id, "institution.legal_entity.status_changed", "institution.legal_entity_status_changed.v1", { previousStatus: current.status, status: saved.status, version: saved.version });
      return saved;
    });
  }

  async addJurisdictionAssignment(actor: ActorContext, institutionId: string, input: AddJurisdictionAssignmentInput): Promise<JurisdictionAssignment> {
    const repo = this.requireRepo(this.jurisdictions, "Jurisdiction");
    await this.assertInstitution(actor, institutionId, "institution.jurisdiction.manage");
    this.validateJurisdiction(input.jurisdictionCode);
    this.validateDate(input.effectiveFrom, "Effective-from date");
    const roles = ["incorporation", "licensing", "operation", "data_residency", "regulatory_reporting"];
    if (!roles.includes(input.role)) throw new ValidationError("Unsupported jurisdiction assignment role.");
    if (input.reference !== undefined) this.validateText(input.reference, "Reference", 1, 240);
    if (input.legalEntityId) {
      const entities = this.requireRepo(this.legalEntities, "Legal-entity");
      if (!(await entities.findById(input.legalEntityId, institutionId))) throw new NotFoundError("Legal entity was not found in this institution.");
    }
    const now = this.clock.now().toISOString();
    const assignment: JurisdictionAssignment = {
      id: this.ids.next("jurs"), institutionId, legalEntityId: input.legalEntityId,
      jurisdictionCode: input.jurisdictionCode.toUpperCase(), role: input.role,
      effectiveFrom: input.effectiveFrom, reference: input.reference?.trim(),
      createdAt: now, createdBy: actor.actorId,
    };
    return this.uow.run(async () => {
      const saved = await repo.add(assignment);
      await this.recordChange(actor, institutionId, saved.id, "institution.jurisdiction.created", "institution.jurisdiction_created.v1", { jurisdictionCode: saved.jurisdictionCode, role: saved.role, legalEntityId: saved.legalEntityId ?? null });
      return saved;
    });
  }

  async listJurisdictionAssignments(actor: ActorContext, institutionId: string): Promise<JurisdictionAssignment[]> {
    const repo = this.requireRepo(this.jurisdictions, "Jurisdiction");
    await this.assertInstitution(actor, institutionId, "institution.context.read");
    return repo.list(institutionId);
  }

  async endJurisdictionAssignment(actor: ActorContext, institutionId: string, id: string, effectiveTo: string): Promise<JurisdictionAssignment> {
    const repo = this.requireRepo(this.jurisdictions, "Jurisdiction");
    await this.assertInstitution(actor, institutionId, "institution.jurisdiction.manage");
    this.validateDate(effectiveTo, "Effective-to date");
    return this.uow.run(async () => {
      const saved = await repo.end(id, institutionId, effectiveTo);
      await this.recordChange(actor, institutionId, id, "institution.jurisdiction.ended", "institution.jurisdiction_ended.v1", { jurisdictionCode: saved.jurisdictionCode, role: saved.role, effectiveTo });
      return saved;
    });
  }

  async setInstitutionalSetting(actor: ActorContext, institutionId: string, input: SetInstitutionalSettingInput): Promise<InstitutionalSetting> {
    const repo = this.requireRepo(this.settings, "Settings");
    await this.assertInstitution(actor, institutionId, "institution.settings.manage");
    if (!KEY.test(input.key)) throw new ValidationError("Setting key must be a lowercase dotted identifier.");
    if (!["public", "internal", "confidential", "restricted"].includes(input.classification)) throw new ValidationError("Unsupported data classification.");
    const validType = input.valueType === "string" ? typeof input.value === "string"
      : input.valueType === "number" ? typeof input.value === "number" && Number.isFinite(input.value)
      : input.valueType === "boolean" ? typeof input.value === "boolean"
      : input.valueType === "json" ? input.value !== undefined
      : false;
    if (!validType) throw new ValidationError("Setting value does not match its declared value type.");
    if (input.valueType === "json") {
      try { JSON.stringify(input.value); } catch { throw new ValidationError("Setting JSON value must be serializable."); }
    }
    if (!/^\d{4}-\d{2}-\d{2}T/.test(input.effectiveFrom) || Number.isNaN(Date.parse(input.effectiveFrom))) throw new ValidationError("Setting effective-from must be a valid ISO date-time.");
    return this.uow.run(async () => {
      await repo.lock(institutionId, input.key);
      const prior = await repo.list(institutionId);
      const versions = prior.filter(x => x.key === input.key).sort((a,b) => b.effectiveFrom.localeCompare(a.effectiveFrom));
      if (versions[0] && input.effectiveFrom <= versions[0].effectiveFrom) throw new ConflictError("A setting revision must have an effective date later than the latest recorded version.");
      const now = this.clock.now().toISOString();
      const setting: InstitutionalSetting = {
        id: this.ids.next("set"), institutionId, key: input.key, value: input.value,
        valueType: input.valueType, classification: input.classification, effectiveFrom: input.effectiveFrom,
        version: (versions[0]?.version ?? 0) + 1, createdAt: now, createdBy: actor.actorId,
      };
      const saved = await repo.upsert(setting);
      await this.recordChange(actor, institutionId, saved.id, "institution.setting.updated", "institution.setting_updated.v1", { key: saved.key, version: saved.version, classification: saved.classification });
      return saved;
    });
  }

  async listInstitutionalSettings(actor: ActorContext, institutionId: string): Promise<InstitutionalSetting[]> {
    const repo = this.requireRepo(this.settings, "Settings");
    await this.assertInstitution(actor, institutionId, "institution.context.read");
    return repo.list(institutionId);
  }

  private async assertInstitution(actor: ActorContext, institutionId: string, permission: string): Promise<void> {
    await this.auth.assertAllowed(actor, permission, institutionId);
    if (actor.institutionId !== "platform" && actor.institutionId !== institutionId) throw new NotFoundError("Institution was not found in the authorized scope.");
    if (!(await this.institutions.findById(institutionId, actor.institutionId))) throw new NotFoundError("Institution was not found in the authorized scope.");
  }

  private async recordChange(actor: ActorContext, institutionId: string, aggregateId: string, action: string, eventType: string, payload: Record<string, unknown>): Promise<void> {
    const now = this.clock.now().toISOString();
    await this.audit.record({ actorId: actor.actorId, institutionId, action, aggregateId, occurredAt: now, correlationId: actor.correlationId, reason: actor.reason });
    await this.outbox.append({ id: this.ids.next("evt"), type: eventType, version: 1, institutionId, aggregateId, occurredAt: now, actorId: actor.actorId, correlationId: actor.correlationId, payload });
  }

  private requireRepo<T>(repo: T | undefined, label: string): T {
    if (!repo) throw new Error(`${label} repository is not configured for this service instance.`);
    return repo;
  }
  private validateCreateInput(input: CreateInstitutionInput): void {
    this.validateText(input.legalName, "Legal name", 2, 240);
    if (!CODE.test(input.code.trim().toUpperCase())) throw new ValidationError("Institution code must be 3–32 characters and contain only letters, numbers, underscores or hyphens.");
    this.validateText(input.institutionType, "Institution type", 1, 80);
    if (!COUNTRY.test(input.countryCode.toUpperCase()) || !this.referenceData.isSupportedCountry(input.countryCode.toUpperCase())) throw new ValidationError("Country must be a supported ISO 3166-1 alpha-2 code.");
    if (!CURRENCY.test(input.defaultCurrency.toUpperCase()) || !this.referenceData.isSupportedCurrency(input.defaultCurrency.toUpperCase())) throw new ValidationError("Currency must be a supported ISO 4217 code.");
    if (!this.referenceData.isValidIanaTimeZone(input.defaultTimeZone)) throw new ValidationError("Time zone must be a valid IANA time-zone identifier.");
    if (!this.referenceData.isSupportedLocale(input.defaultLocale)) throw new ValidationError("Locale is not supported by this deployment.");
    if (input.tradingName !== undefined) this.validateText(input.tradingName, "Trading name", 1, 240);
  }
  private validateText(value: string, label: string, min: number, max: number): void {
    if (typeof value !== "string" || value.trim().length < min || value.trim().length > max) throw new ValidationError(`${label} must contain ${min}–${max} characters.`);
  }
  private validateJurisdiction(code: string): void {
    if (!/^[A-Za-z0-9-]{2,16}$/.test(code)) throw new ValidationError("Jurisdiction code must be 2–16 alphanumeric characters or hyphens.");
  }
  private validateDate(value: string, label: string): void {
    if (!DATE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`)) || new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) !== value) throw new ValidationError(`${label} must be a real ISO calendar date.`);
  }
}
