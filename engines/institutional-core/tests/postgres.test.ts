import { describe, expect, it, vi } from "vitest";
import {
  PgExecutionContext, PostgresInstitutionRepository, PostgresUnitOfWork,
  type PgClient, type PgPool, type QueryResult,
} from "../src/postgres.js";
import type { Institution } from "../src/domain.js";

function fakeResult<Row>(rows: Row[] = []): QueryResult<Row> {
  return { rows, rowCount: rows.length };
}
function fakePool(queryImpl: (sql: string, values?: readonly unknown[]) => Promise<QueryResult<any>> = async () => fakeResult()) {
  const statements: string[] = [];
  const client: PgClient = {
    query: vi.fn(async <Row>(sql: string, values?: readonly unknown[]) => {
      statements.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
      return await queryImpl(sql, values) as QueryResult<Row>;
    }),
    release: vi.fn(),
  };
  const pool: PgPool = {
    query: vi.fn(async <Row>(sql: string, values?: readonly unknown[]) => await queryImpl(sql, values) as QueryResult<Row>),
    connect: vi.fn(async () => client),
  };
  return { pool, client, statements };
}

describe("PostgreSQL persistence adapters", () => {
  it("commits a unit of work and routes adapter queries through its transaction client", async () => {
    const { pool, client, statements } = fakePool();
    const context = new PgExecutionContext(pool);
    const uow = new PostgresUnitOfWork(pool, context);
    await uow.run(async () => { await context.query("SELECT 1"); });
    expect(statements).toEqual(["BEGIN", "SELECT 1", "COMMIT"]);
    expect(client.release).toHaveBeenCalledOnce();
    expect(pool.query).not.toHaveBeenCalled();
  });

  it("rolls back failed work and always releases the connection", async () => {
    const { pool, client, statements } = fakePool();
    const context = new PgExecutionContext(pool);
    const uow = new PostgresUnitOfWork(pool, context);
    await expect(uow.run(async () => { throw new Error("write failed"); })).rejects.toThrow("write failed");
    expect(statements).toEqual(["BEGIN", "ROLLBACK"]);
    expect(client.release).toHaveBeenCalledOnce();
  });

  it("rejects stale institution updates using the persisted version", async () => {
    const { pool } = fakePool(async () => fakeResult());
    const context = new PgExecutionContext(pool);
    const repository = new PostgresInstitutionRepository(context);
    const current: Institution = {
      id: "inst-1", code: "BANK-1", legalName: "Example Bank", institutionType: "commercial_bank",
      status: "draft", countryCode: "NG", defaultCurrency: "NGN", defaultTimeZone: "Africa/Lagos",
      defaultLocale: "en-NG", createdAt: "2027-01-01T00:00:00.000Z", updatedAt: "2027-01-01T00:00:00.000Z", version: 1,
    };
    await expect(repository.update(current, { ...current, legalName: "Renamed Bank", version: 2 }))
      .rejects.toThrow(/modified by another request/);
  });
});
