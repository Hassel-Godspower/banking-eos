import { AsyncLocalStorage } from "node:async_hooks";
import type { ProvisioningPgQueryable, ProvisioningQueryResult } from "./postgres-store.js";

export interface ProvisioningPgClient extends ProvisioningPgQueryable { release(): void; }
export interface ProvisioningPgPool extends ProvisioningPgQueryable { connect(): Promise<ProvisioningPgClient>; }

/**
 * Transaction context for the customer-owned PostgreSQL adapters.
 * Each HTTP request executes within one institution scope and one transaction.
 * RLS policies use the transaction-local app.institution_id setting; it cannot
 * leak to the next request when the pooled connection is returned.
 */
export class PostgresProvisioningDatabase implements ProvisioningPgQueryable {
  private readonly context = new AsyncLocalStorage<ProvisioningPgQueryable>();

  constructor(private readonly pool: ProvisioningPgPool) {}

  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<ProvisioningQueryResult<Row>> {
    return (this.context.getStore() ?? this.pool).query<Row>(sql, values);
  }

  async runInInstitutionScope<T>(institutionId: string, work: () => Promise<T>): Promise<T> {
    if (!institutionId.trim()) throw new Error("A non-empty institution scope is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.institution_id',$1,true)", [institutionId]);
      const result = await this.context.run(client, work);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* preserve the original failure */ }
      throw error;
    } finally {
      client.release();
    }
  }
}
