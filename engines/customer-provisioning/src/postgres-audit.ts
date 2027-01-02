import type { AuditContext, ProvisioningAuditSink } from "./index.js";
import type { ProvisioningPgQueryable } from "./postgres-store.js";

/** Writes installer lifecycle audit events into the customer's own database. */
export class PostgresProvisioningAuditSink implements ProvisioningAuditSink {
  constructor(private readonly db: ProvisioningPgQueryable) {}

  async record(event: string, context: AuditContext, details: Record<string, string | number | boolean | null>): Promise<void> {
    if (!context.institutionId.trim() || !context.actorId.trim() || !context.correlationId.trim()) {
      throw new Error("Complete trusted audit context is required.");
    }
    await this.db.query(
      `INSERT INTO customer_provisioning.installer_audit_events
       (institution_id,actor_id,correlation_id,event_type,details,occurred_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6)`,
      [context.institutionId, context.actorId, context.correlationId, event, JSON.stringify(details), context.occurredAt],
    );
  }
}
