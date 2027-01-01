import { AsyncLocalStorage } from "node:async_hooks";
import type { Institution, LegalEntity, JurisdictionAssignment, InstitutionalSetting } from "./domain.js";
import type { AuditPort, EventOutbox, InstitutionRepository, LegalEntityRepository, JurisdictionRepository, SettingRepository, UnitOfWork } from "./ports.js";
import { ConflictError } from "./errors.js";

export interface QueryResult<Row = Record<string, unknown>> { rows: Row[]; rowCount: number | null; }
export interface PgQueryable { query<Row = Record<string, unknown>>(text: string, values?: readonly unknown[]): Promise<QueryResult<Row>>; }
export interface PgClient extends PgQueryable { release(): void; }
export interface PgPool extends PgQueryable { connect(): Promise<PgClient>; }

type DbInstitution = {
  id:string; code:string; legal_name:string; trading_name:string|null; institution_type:string;
  status:Institution["status"]; country_code:string; default_currency:string; default_time_zone:string;
  default_locale:string; created_at:Date|string; updated_at:Date|string; version:number;
};
const iso=(value:Date|string):string=>value instanceof Date?value.toISOString():new Date(value).toISOString();
const optionalIso=(value:Date|string|null):string|undefined=>value==null?undefined:iso(value);
const dateOnly=(value:Date|string):string=>value instanceof Date?value.toISOString().slice(0,10):String(value).slice(0,10);
function mapInstitution(row:DbInstitution):Institution {
  return {id:row.id,code:row.code,legalName:row.legal_name,...(row.trading_name?{tradingName:row.trading_name}:{}),
    institutionType:row.institution_type,status:row.status,countryCode:row.country_code,defaultCurrency:row.default_currency,
    defaultTimeZone:row.default_time_zone,defaultLocale:row.default_locale,createdAt:iso(row.created_at),
    updatedAt:iso(row.updated_at),version:Number(row.version)};
}
export class PgExecutionContext {
  private readonly storage=new AsyncLocalStorage<PgQueryable>();
  constructor(private readonly pool:PgPool) {}
  query<Row=Record<string,unknown>>(sql:string,values?:readonly unknown[]):Promise<QueryResult<Row>> {
    return (this.storage.getStore()??this.pool).query<Row>(sql,values);
  }
  run<T>(client:PgQueryable,work:()=>Promise<T>):Promise<T>{return this.storage.run(client,work);}
}
export class PostgresUnitOfWork implements UnitOfWork {
  constructor(private readonly pool:PgPool,private readonly context:PgExecutionContext) {}
  async run<T>(work:()=>Promise<T>):Promise<T> {
    const client=await this.pool.connect();
    try { await client.query("BEGIN"); const result=await this.context.run(client,work); await client.query("COMMIT"); return result; }
    catch(error){try{await client.query("ROLLBACK");}catch{/* preserve original failure */}throw error;}
    finally{client.release();}
  }
}
export class PostgresInstitutionRepository implements InstitutionRepository {
  constructor(private readonly db:PgExecutionContext) {}
  async create(input:Institution):Promise<Institution> {
    try {
      const r=await this.db.query<DbInstitution>(
        `INSERT INTO institution_core.institutions
         (id,code,legal_name,trading_name,institution_type,status,country_code,default_currency,default_time_zone,default_locale,version,created_at,updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
        [input.id,input.code,input.legalName,input.tradingName??null,input.institutionType,input.status,input.countryCode,input.defaultCurrency,input.defaultTimeZone,input.defaultLocale,input.version,input.createdAt,input.updatedAt]);
      return mapInstitution(r.rows[0]!);
    } catch(error){if(typeof error==="object"&&error!==null&&"code" in error&&error.code==="23505")throw new ConflictError("Institution code or identifier is already registered.");throw error;}
  }
  async findById(id:string,scope:string):Promise<Institution|null>{
    const r=await this.db.query<DbInstitution>("SELECT * FROM institution_core.institutions WHERE id=$1 AND ($2='platform' OR id=$2)",[id,scope]);
    return r.rows[0]?mapInstitution(r.rows[0]):null;
  }
  async findByCode(code:string):Promise<Institution|null>{
    const r=await this.db.query<DbInstitution>("SELECT * FROM institution_core.institutions WHERE code=$1",[code]);
    return r.rows[0]?mapInstitution(r.rows[0]):null;
  }
  async update(current:Institution,next:Institution):Promise<Institution>{
    const r=await this.db.query<DbInstitution>(
      `UPDATE institution_core.institutions SET legal_name=$3,trading_name=$4,institution_type=$5,status=$6,
       country_code=$7,default_currency=$8,default_time_zone=$9,default_locale=$10,version=$11,updated_at=$12
       WHERE id=$1 AND version=$2 RETURNING *`,
      [current.id,current.version,next.legalName,next.tradingName??null,next.institutionType,next.status,next.countryCode,next.defaultCurrency,next.defaultTimeZone,next.defaultLocale,next.version,next.updatedAt]);
    if(!r.rows[0])throw new ConflictError("Institution was modified by another request; reload and retry.");
    return mapInstitution(r.rows[0]);
  }
}
export class PostgresAuditAdapter implements AuditPort {
  constructor(private readonly db:PgExecutionContext){}
  async record(e:Parameters<AuditPort["record"]>[0]):Promise<void>{
    await this.db.query(`INSERT INTO institution_core.audit_events (actor_id,institution_id,action,aggregate_id,occurred_at,correlation_id,reason) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [e.actorId,e.institutionId,e.action,e.aggregateId,e.occurredAt,e.correlationId,e.reason??null]);
  }
}
export class PostgresEventOutboxAdapter implements EventOutbox {
  constructor(private readonly db:PgExecutionContext){}
  async append(e:Parameters<EventOutbox["append"]>[0]):Promise<void>{
    await this.db.query(`INSERT INTO institution_core.event_outbox (id,event_type,event_version,institution_id,aggregate_id,occurred_at,actor_id,correlation_id,payload) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)`,
      [e.id,e.type,e.version,e.institutionId,e.aggregateId,e.occurredAt,e.actorId,e.correlationId,JSON.stringify(e.payload)]);
  }
}
type DbLegalEntity = {id:string;institution_id:string;registered_name:string;entity_type:string;registration_identifier:string;registration_authority:string;jurisdiction_code:string;status:LegalEntity["status"];effective_from:Date|string;effective_to:Date|string|null;created_at:Date|string;updated_at:Date|string;version:number};
type DbJurisdiction = {id:string;institution_id:string;legal_entity_id:string|null;jurisdiction_code:string;assignment_role:JurisdictionAssignment["role"];effective_from:Date|string;effective_to:Date|string|null;reference:string|null;created_at:Date|string;created_by:string};
type DbSetting = {id:string;institution_id:string;setting_key:string;setting_value:unknown;value_type:InstitutionalSetting["valueType"];classification:InstitutionalSetting["classification"];effective_from:Date|string;effective_to:Date|string|null;version:number;created_at:Date|string;created_by:string};
function mapLegalEntity(r:DbLegalEntity):LegalEntity{return {id:r.id,institutionId:r.institution_id,registeredName:r.registered_name,entityType:r.entity_type,registrationIdentifier:r.registration_identifier,registrationAuthority:r.registration_authority,jurisdictionCode:r.jurisdiction_code,status:r.status,effectiveFrom:dateOnly(r.effective_from),...(r.effective_to != null?{effectiveTo:dateOnly(r.effective_to)}:{}),createdAt:iso(r.created_at),updatedAt:iso(r.updated_at),version:Number(r.version)};}
function mapJurisdiction(r:DbJurisdiction):JurisdictionAssignment{return {id:r.id,institutionId:r.institution_id,legalEntityId:r.legal_entity_id??undefined,jurisdictionCode:r.jurisdiction_code,role:r.assignment_role,effectiveFrom:dateOnly(r.effective_from),...(optionalIso(r.effective_to)?{effectiveTo:optionalIso(r.effective_to)}:{}),reference:r.reference??undefined,createdAt:iso(r.created_at),createdBy:r.created_by};}
function mapSetting(r:DbSetting):InstitutionalSetting{return {id:r.id,institutionId:r.institution_id,key:r.setting_key,value:r.setting_value,valueType:r.value_type,classification:r.classification,effectiveFrom:iso(r.effective_from),...(optionalIso(r.effective_to)?{effectiveTo:optionalIso(r.effective_to)}:{}),version:Number(r.version),createdAt:iso(r.created_at),createdBy:r.created_by};}
export class PostgresLegalEntityRepository implements LegalEntityRepository {
  constructor(private readonly db:PgExecutionContext){}
  async create(e:LegalEntity):Promise<LegalEntity>{
    try{const r=await this.db.query<DbLegalEntity>(`INSERT INTO institution_core.legal_entities (id,institution_id,registered_name,entity_type,registration_identifier,registration_authority,jurisdiction_code,status,effective_from,effective_to,version,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [e.id,e.institutionId,e.registeredName,e.entityType,e.registrationIdentifier,e.registrationAuthority,e.jurisdictionCode,e.status,e.effectiveFrom,e.effectiveTo??null,e.version,e.createdAt,e.updatedAt]);return mapLegalEntity(r.rows[0]!);}
    catch(error){if(typeof error==="object"&&error!==null&&"code" in error&&error.code==="23505")throw new ConflictError("Legal entity registration is already recorded for this jurisdiction and authority.");throw error;}
  }
  async list(institutionId:string):Promise<LegalEntity[]>{const r=await this.db.query<DbLegalEntity>("SELECT * FROM institution_core.legal_entities WHERE institution_id=$1 ORDER BY registered_name,id",[institutionId]);return r.rows.map(mapLegalEntity);}
  async findById(id:string,institutionId:string):Promise<LegalEntity|null>{const r=await this.db.query<DbLegalEntity>("SELECT * FROM institution_core.legal_entities WHERE id=$1 AND institution_id=$2",[id,institutionId]);return r.rows[0]?mapLegalEntity(r.rows[0]):null;}
  async update(current:LegalEntity,next:LegalEntity):Promise<LegalEntity>{
    const r=await this.db.query<DbLegalEntity>(
      `UPDATE institution_core.legal_entities SET registered_name=$4,entity_type=$5,registration_identifier=$6,
       registration_authority=$7,jurisdiction_code=$8,status=$9,effective_from=$10,effective_to=$11,
       updated_at=$12,version=$13 WHERE id=$1 AND institution_id=$2 AND version=$3 RETURNING *`,
      [current.id,current.institutionId,current.version,next.registeredName,next.entityType,next.registrationIdentifier,
       next.registrationAuthority,next.jurisdictionCode,next.status,next.effectiveFrom,next.effectiveTo??null,next.updatedAt,next.version]);
    if(!r.rows[0])throw new ConflictError("Legal entity was modified by another request; reload and retry.");
    return mapLegalEntity(r.rows[0]);
  }
}
export class PostgresJurisdictionRepository implements JurisdictionRepository {
  constructor(private readonly db:PgExecutionContext){}
  async add(a:JurisdictionAssignment):Promise<JurisdictionAssignment>{
    const r=await this.db.query<DbJurisdiction>(`INSERT INTO institution_core.jurisdiction_assignments (id,institution_id,legal_entity_id,jurisdiction_code,assignment_role,effective_from,effective_to,reference,created_at,created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [a.id,a.institutionId,a.legalEntityId??null,a.jurisdictionCode,a.role,a.effectiveFrom,a.effectiveTo??null,a.reference??null,a.createdAt,a.createdBy]);return mapJurisdiction(r.rows[0]!);
  }
  async list(institutionId:string):Promise<JurisdictionAssignment[]>{const r=await this.db.query<DbJurisdiction>("SELECT * FROM institution_core.jurisdiction_assignments WHERE institution_id=$1 ORDER BY effective_from DESC,id",[institutionId]);return r.rows.map(mapJurisdiction);}
  async end(id:string,institutionId:string,effectiveTo:string):Promise<JurisdictionAssignment>{
    const r=await this.db.query<DbJurisdiction>(
      `UPDATE institution_core.jurisdiction_assignments SET effective_to=$3
       WHERE id=$1 AND institution_id=$2 AND effective_to IS NULL AND effective_from <= $3 RETURNING *`,
      [id,institutionId,effectiveTo]);
    if(!r.rows[0])throw new ConflictError("Jurisdiction assignment was not found, already ended, or has an invalid end date.");
    return mapJurisdiction(r.rows[0]);
  }
}
export class PostgresSettingRepository implements SettingRepository {
  constructor(private readonly db:PgExecutionContext){}
  async lock(institutionId:string,key:string):Promise<void>{
    // Must be called inside the shared unit of work, before reading the current revision.
    await this.db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[`banking-eos:setting:${institutionId}:${key}`]);
  }
  async upsert(s:InstitutionalSetting):Promise<InstitutionalSetting>{
    await this.lock(s.institutionId,s.key);
    await this.db.query("UPDATE institution_core.settings SET effective_to=$3 WHERE institution_id=$1 AND setting_key=$2 AND effective_to IS NULL AND effective_from < $3",[s.institutionId,s.key,s.effectiveFrom]);
    const r=await this.db.query<DbSetting>(`INSERT INTO institution_core.settings (id,institution_id,setting_key,setting_value,value_type,classification,effective_from,effective_to,version,created_at,created_by) VALUES ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [s.id,s.institutionId,s.key,JSON.stringify(s.value),s.valueType,s.classification,s.effectiveFrom,s.effectiveTo??null,s.version,s.createdAt,s.createdBy]);return mapSetting(r.rows[0]!);
  }
  async list(institutionId:string):Promise<InstitutionalSetting[]>{const r=await this.db.query<DbSetting>("SELECT * FROM institution_core.settings WHERE institution_id=$1 ORDER BY setting_key,effective_from DESC,version DESC",[institutionId]);return r.rows.map(mapSetting);}
}
