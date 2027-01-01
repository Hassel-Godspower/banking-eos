import { AsyncLocalStorage } from "node:async_hooks";
import type { Institution } from "./domain.js";
import type { AuditPort, EventOutbox, InstitutionRepository, UnitOfWork } from "./ports.js";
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
