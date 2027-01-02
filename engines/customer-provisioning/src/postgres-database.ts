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
  private readonly perQueryScope = new AsyncLocalStorage<{ institutionId: string }>();

  constructor(private readonly pool: ProvisioningPgPool, private readonly options: { databaseRole?: string } = {}) {
    if (options.databaseRole && !/^[a-z_][a-z0-9_]{0,62}$/.test(options.databaseRole)) {
      throw new Error("databaseRole must be a safe PostgreSQL role identifier.");
    }
  }

  query<Row = Record<string, unknown>>(sql: string, values?: readonly unknown[]): Promise<ProvisioningQueryResult<Row>> {
    const transaction = this.context.getStore();
    if (transaction) return transaction.query<Row>(sql, values);
    const scope = this.perQueryScope.getStore();
    if (scope) return this.queryInScopedTransaction<Row>(scope.institutionId, sql, values);
    return this.pool.query<Row>(sql, values);
  }

  async runInInstitutionScope<T>(institutionId: string, work: () => Promise<T>): Promise<T> {
    if (!institutionId.trim()) throw new Error("A non-empty institution scope is required.");
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (this.options.databaseRole) await client.query('SET LOCAL ROLE "' + this.options.databaseRole + '"');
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
  /**
   * Worker mode: each database statement gets its own short transaction with
   * institution RLS context. This commits lease claims and step transitions
   * before handler work, so another worker can observe them and abandoned
   * leases can be recovered. Handlers must therefore be idempotent across
   * individual statements.
   */
  async runInInstitutionScopePerQuery<T>(institutionId: string, work: () => Promise<T>): Promise<T> {
    if (!institutionId.trim()) throw new Error("A non-empty institution scope is required.");
    return this.perQueryScope.run({ institutionId }, work);
  }

  private async queryInScopedTransaction<Row>(
    institutionId: string,
    sql: string,
    values?: readonly unknown[],
  ): Promise<ProvisioningQueryResult<Row>> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      if (this.options.databaseRole) await client.query('SET LOCAL ROLE "' + this.options.databaseRole + '"');
      await client.query("SELECT set_config('app.institution_id',$1,true)", [institutionId]);
      const result = await client.query<Row>(sql, values);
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
