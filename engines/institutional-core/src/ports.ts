import type {
  ActorContext, Institution, LegalEntity, CreateInstitutionInput, JurisdictionAssignment,
  InstitutionalSetting,
} from "./domain.js";

export interface InstitutionRepository {
  create(input: Institution): Promise<Institution>;
  findById(id: string, institutionScope: string): Promise<Institution | null>;
  findByCode(code: string): Promise<Institution | null>;
  update(current: Institution, next: Institution): Promise<Institution>;
}
export interface LegalEntityRepository {
  create(entity: LegalEntity): Promise<LegalEntity>;
  list(institutionId: string): Promise<LegalEntity[]>;
  findById(id: string, institutionId: string): Promise<LegalEntity | null>;
  update(current: LegalEntity, next: LegalEntity): Promise<LegalEntity>;
}
export interface JurisdictionRepository {
  add(assignment: JurisdictionAssignment): Promise<JurisdictionAssignment>;
  list(institutionId: string): Promise<JurisdictionAssignment[]>;
  end(id: string, institutionId: string, effectiveTo: string): Promise<JurisdictionAssignment>;
}
export interface SettingRepository {
  lock(institutionId: string, key: string): Promise<void>;
  upsert(setting: InstitutionalSetting): Promise<InstitutionalSetting>;
  list(institutionId: string): Promise<InstitutionalSetting[]>;
}
export interface IdGenerator { next(prefix: string): string; }
export interface Clock { now(): Date; }
export interface AuthorizationPort {
  assertAllowed(actor: ActorContext, permission: string, resourceInstitutionId: string): Promise<void>;
}
export interface AuditPort {
  record(entry: { actorId: string; institutionId: string; action: string; aggregateId: string; occurredAt: string; correlationId: string; reason?: string }): Promise<void>;
}
export interface EventOutbox {
  append(event: { id: string; type: string; version: 1; institutionId: string; aggregateId: string; occurredAt: string; actorId: string; correlationId: string; payload: Record<string, unknown> }): Promise<void>;
}
export interface UnitOfWork { run<T>(work: () => Promise<T>): Promise<T>; }
export interface CreateInstitutionCommand { actor: ActorContext; input: CreateInstitutionInput; }
