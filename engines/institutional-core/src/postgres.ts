import { AsyncLocalStorage } from "node:async_hooks";
import type { Institution, LegalEntity, JurisdictionAssignment, InstitutionalSetting } from "./domain.js";
import type { AuditPort, EventOutbox, InstitutionRepository, LegalEntityRepository, JurisdictionRepository, SettingRepository, UnitOfWork } from "./ports.js";
import { ConflictError } from "./errors.js";

export interface QueryResult<Row = Record<string, unknown>> {
  rows: Row[];
  rowCount: number | null;
}
export interface PgQueryable {
  query<Row = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<QueryResult<Row>>;
}
export interface PgClient extends PgQueryable { release(): void; }
export interface PgPool extends PgQueryable { connect(): Promise<PgClient>; }

type DbInstitution = {
  id: string; code: string; legal_name: string; trading_name: string | null;
  institution_type: string; status: Institution["status"]; country_code: string;
  default_currency: string; default_time_zone: string; default_locale: string;
  created_at: Date | string; updated_at: Date | string; version: number;
};
const iso = (value: Date | string): string => value instanceof Date ? value.toISOString() : new Date(value).toISOString();
function mapInstitution(row: DbInstitution): Institution {
  return {
    id: row.id, code: row.code, legalName: row.legal_name,
    ...(row.trading_name ? { tradingName: row.trading_name } : {}),
    institutionType: row.institution_type, status: row.status, countryCode: row.country_code,
    defaultCurrency: row.default_currency, defaultTimeZone: row.default_time_zone,
    defaultLocale: row.default_locale, createdAt: iso(row.created_at), updatedAt: iso(row.updated_at),
    version: Number(row.version),
  };
}

/** Shares the transaction opened by PostgresUnitOfWork with every adapter in the request. */
export class PgExecutionContext {
  private readonly storage = new AsyncLocalStorage<PgQueryable>();
  constructor(private readonly pool: PgPool) {}
  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<QueryResult<Row>> {
    return (this.storage.getStore() ?? this.pool).query<Row>(sql, values);
  }
  run<T>(client: PgQueryable, work: () => Promise<T>): Promise<T> {
    return this.storage.run(client, work);
  }
}

export class PostgresUnitOfWork implements UnitOfWork {
  constructor(private readonly pool: PgPool, private readonly context: PgExecutionContext) {}
  async run<T>(work: () => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await this.context.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* retain the original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }
}

export class PostgresInstitutionRepository implements InstitutionRepository {
  constructor(private readonly db: PgExecutionContext) {}
  async create(input: Institution): Promise<Institution> {
    try {
      const result = await this.db.query<DbInstitution>(
        `INSERT INTO institution_core.institutions
         (id, code, legal_name, trading_name, institution_type, status, country_code, default_currency, default_time_zone, default_locale, version, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [input.id,input.code,input.legalName,input.tradingName ?? null,input.institutionType,input.status,input.countryCode,input.defaultCurrency,input.defaultTimeZone,input.defaultLocale,input.version,input.createdAt,input.updatedAt],
      );
      return mapInstitution(result.rows[0]!);
    } catch (error) {
      if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
        throw new ConflictError("Institution code or identifier is already registered.");
      }
      throw error;
    }
  }
  async findById(id: string, institutionScope: string): Promise<Institution | null> {
    const result = await this.db.query<DbInstitution>(
      "SELECT * FROM institution_core.institutions WHERE id = $1 AND ($2 = 'platform' OR id = $2)",
      [id, institutionScope],
    );
    return result.rows[0] ? mapInstitution(result.rows[0]) : null;
  }
  async findByCode(code: string): Promise<Institution | null> {
    const result = await this.db.query<DbInstitution>("SELECT * FROM institution_core.institutions WHERE code = $1", [code]);
    return result.rows[0] ? mapInstitution(result.rows[0]) : null;
  }
  async update(current: Institution, next: Institution): Promise<Institution> {
    const result = await this.db.query<DbInstitution>(
      `UPDATE institution_core.institutions SET legal_name=$3, trading_name=$4, institution_type=$5,
       status=$6, country_code=$7, default_currency=$8, default_time_zone=$9, default_locale=$10,
       version=$11, updated_at=$12 WHERE id=$1 AND version=$2 RETURNING *`,
      [current.id,current.version,next.legalName,next.tradingName ?? null,next.institutionType,next.status,next.countryCode,next.defaultCurrency,next.defaultTimeZone,next.defaultLocale,next.version,next.updatedAt],
    );
    if (!result.rows[0]) throw new ConflictError("Institution was modified by another request; reload and retry.");
    return mapInstitution(result.rows[0]);
  }
}

export class PostgresAuditAdapter implements AuditPort {
  constructor(private readonly db: PgExecutionContext) {}
  async record(entry: Parameters<AuditPort["record"]>[0]): Promise<void> {
    await this.db.query(
      `INSERT INTO institution_core.audit_events
       (actor_id,institution_id,action,aggregate_id,occurred_at,correlation_id,reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [entry.actorId,entry.institutionId,entry.action,entry.aggregateId,entry.occurredAt,entry.correlationId,entry.reason ?? null],
    );
  }
}

export class PostgresEventOutboxAdapter implements EventOutbox {
  constructor(private readonly db: PgExecutionContext) {}
  async append(event: Parameters<EventOutbox["append"]>[0]): Promise<void> {
    await this.db.query(
      `INSERT INTO institution_core.event_outbox
       (id,event_type,event_version,institution_id,aggregate_id,occurred_at,actor_id,correlation_id,payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [event.id,event.type,event.version,event.institutionId,event.aggregateId,event.occurredAt,event.actorId,event.correlationId,JSON.stringify(event.payload)],
    );
  }
}


type DbLegalEntity = {
  id:string; institution_id:string; registered_name:string; entity_type:string;
  registration_identifier:string; registration_authority:string; jurisdiction_code:string;
  status:LegalEntity["status"]; effective_from:Date|string; effective_to:Date|string|null;
  created_at:Date|string; updated_at:Date|string; version:number;
};
type DbJurisdiction = {
  id:string; institution_id:string; legal_entity_id:string|null; jurisdiction_code:string;
  assignment_role:JurisdictionAssignment["role"]; effective_from:Date|string; effective_to:Date|string|null;
  reference:string|null; created_at:Date|string; created_by:string;
};
type DbSetting = {
  id:string; institution_id:string; setting_key:string; setting_value:unknown;
  value_type:InstitutionalSetting["valueType"]; classification:InstitutionalSetting["classification"];
  effective_from:Date|string; effective_to:Date|string|null; version:number; created_at:Date|string; created_by:string;
};
const optionalIso = (value: Date|string|null): string|undefined => value == null ? undefined : iso(value);
function mapLegalEntity(row:DbLegalEntity):LegalEntity {
  return {id:row.id,institutionId:row.institution_id,registeredName:row.registered_name,entityType:row.entity_type,
    registrationIdentifier:row.registration_identifier,registrationAuthority:row.registration_authority,
    jurisdictionCode:row.jurisdiction_code,status:row.status,effectiveFrom:iso(row.effective_from),
    ...(optionalIso(row.effective_to)?{effectiveTo:optionalIso(row.effective_to)}:{}),
    createdAt:iso(row.created_at),updatedAt:iso(row.updated_at),version:Number(row.version)};
}
function mapJurisdiction(row:DbJurisdiction):JurisdictionAssignment {
  return {id:row.id,institutionId:row.institution_id,legalEntityId:row.legal_entity_id ?? undefined,
    jurisdictionCode:row.jurisdiction_code,role:row.assignment_role,effectiveFrom:iso(row.effective_from),
    ...(optionalIso(row.effective_to)?{effectiveTo:optionalIso(row.effective_to)}:{}),
    reference:row.reference ?? undefined,createdAt:iso(row.created_at),createdBy:row.created_by};
}
function mapSetting(row:DbSetting):InstitutionalSetting {
  return {id:row.id,institutionId:row.institution_id,key:row.setting_key,value:row.setting_value,
    valueType:row.value_type,classification:row.classification,effectiveFrom:iso(row.effective_from),
    ...(optionalIso(row.effective_to)?{effectiveTo:optionalIso(row.effective_to)}:{}),
    version:Number(row.version),createdAt:iso(row.created_at),createdBy:row.created_by};
}

export class PostgresLegalEntityRepository implements LegalEntityRepository {
  constructor(private readonly db:PgExecutionContext) {}
  async create(entity:LegalEntity):Promise<LegalEntity> {
    try {
      const result=await this.db.query<DbLegalEntity>(
        `INSERT INTO institution_core.legal_entities
         (id,institution_id,registered_name,entity_type,registration_identifier,registration_authority,jurisdiction_code,status,effective_from,effective_to,version,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [entity.id,entity.institutionId,entity.registeredName,entity.entityType,entity.registrationIdentifier,entity.registrationAuthority,entity.jurisdictionCode,entity.status,entity.effectiveFrom,entity.effectiveTo ?? null,entity.version,entity.createdAt,entity.updatedAt]);
      return mapLegalEntity(result.rows[0]!);
    } catch(error) {
      if(typeof error==="object" && error!==null && "code" in error && error.code==="23505") throw new ConflictError("Legal entity registration is already recorded for this jurisdiction and authority.");
      throw error;
    }
  }
  async list(institutionId:string):Promise<LegalEntity[]> {
    const result=await this.db.query<DbLegalEntity>("SELECT * FROM institution_core.legal_entities WHERE institution_id=$1 ORDER BY registered_name,id",[institutionId]);
    return result.rows.map(mapLegalEntity);
  }
  async findById(id:string,institutionId:string):Promise<LegalEntity|null> {
    const result=await this.db.query<DbLegalEntity>("SELECT * FROM institution_core.legal_entities WHERE id=$1 AND institution_id=$2",[id,institutionId]);
    return result.rows[0]?mapLegalEntity(result.rows[0]):null;
  }
}
export class PostgresJurisdictionRepository implements JurisdictionRepository {
  constructor(private readonly db:PgExecutionContext) {}
  async add(assignment:JurisdictionAssignment):Promise<JurisdictionAssignment> {
    const result=await this.db.query<DbJurisdiction>(
      `INSERT INTO institution_core.jurisdiction_assignments
       (id,institution_id,legal_entity_id,jurisdiction_code,assignment_role,effective_from,effective_to,reference,created_at,created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [assignment.id,assignment.institutionId,assignment.legalEntityId ?? null,assignment.jurisdictionCode,assignment.role,assignment.effectiveFrom,assignment.effectiveTo ?? null,assignment.reference ?? null,assignment.createdAt,assignment.createdBy]);
    return mapJurisdiction(result.rows[0]!);
  }
  async list(institutionId:string):Promise<JurisdictionAssignment[]> {
    const result=await this.db.query<DbJurisdiction>("SELECT * FROM institution_core.jurisdiction_assignments WHERE institution_id=$1 ORDER BY effective_from DESC,id",[institutionId]);
    return result.rows.map(mapJurisdiction);
  }
}
export class PostgresSettingRepository implements SettingRepository {
  constructor(private readonly db:PgExecutionContext) {}
  async upsert(setting:InstitutionalSetting):Promise<InstitutionalSetting> {
    // Close the previous effective version before inserting the replacement.
    await this.db.query(
      `UPDATE institution_core.settings SET effective_to=$3
       WHERE institution_id=$1 AND setting_key=$2 AND effective_to IS NULL AND effective_from < $3`,
      [setting.institutionId,setting.key,setting.effectiveFrom]);
    const result=await this.db.query<DbSetting>(
      `INSERT INTO institution_core.settings
       (id,institution_id,setting_key,setting_value,value_type,classification,effective_from,effective_to,version,created_at,created_by)
       VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [setting.id,setting.institutionId,setting.key,JSON.stringify(setting.value),setting.valueType,setting.classification,setting.effectiveFrom,setting.effectiveTo ?? null,setting.version,setting.createdAt,setting.createdBy]);
    return mapSetting(result.rows[0]!);
  }
  async list(institutionId:string):Promise<InstitutionalSetting[]> {
    const result=await this.db.query<DbSetting>("SELECT * FROM institution_core.settings WHERE institution_id=$1 ORDER BY setting_key,effective_from DESC,version DESC",[institutionId]);
    return result.rows.map(mapSetting);
  }
}
