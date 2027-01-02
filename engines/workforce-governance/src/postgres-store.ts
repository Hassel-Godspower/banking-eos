import { createHash } from "node:crypto";
import type { SopOccurrenceStore } from "./scheduler.js";
import type { SopTaskOccurrence } from "./sop-kpi.js";

export interface WorkforcePgQueryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}

/** Atomic occurrence insert + initial audit event. The query adapter must already
 * be connected to the customer's database with app.institution_id set transaction-locally. */
export class PostgresSopOccurrenceStore implements SopOccurrenceStore {
  constructor(private readonly db: WorkforcePgQueryable) {}
  async createIfAbsent(task: SopTaskOccurrence): Promise<"created" | "already-exists"> {
    if (!task.institutionId || !task.taskId || !task.idempotencyKey) throw new Error("Institution, task and idempotency identifiers are required.");
    const eventId = "sop_evt_" + createHash("sha256").update(task.idempotencyKey + ":assigned").digest("hex").slice(0, 32);
    const result = await this.db.query<{ task_id: string }>(
      `WITH inserted AS (
        INSERT INTO workforce_governance.sop_task_occurrences (
          institution_id,task_id,sop_id,sop_revision,employee_id,department_unit_id,
          supervisor_id,scheduled_for,due_at,idempotency_key,state,completed_step_ids,evidence_refs
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'assigned','[]'::jsonb,'[]'::jsonb)
        ON CONFLICT (institution_id,idempotency_key) DO NOTHING
        RETURNING task_id,employee_id,supervisor_id,scheduled_for,due_at
      ), event_insert AS (
        INSERT INTO workforce_governance.sop_task_events (
          institution_id,event_id,task_id,event_type,actor_type,actor_id,occurred_at,correlation_id,payload
        )
        SELECT $1,$11,task_id,'task.assigned','system','system:sop-scheduler',now(),$10,
          jsonb_build_object('employeeId',employee_id,'supervisorId',supervisor_id,'scheduledFor',scheduled_for,'dueAt',due_at)
        FROM inserted
        RETURNING event_id
      )
      SELECT task_id FROM inserted`,
      [task.institutionId,task.taskId,task.sopId,task.sopRevision,task.employeeId,
       task.departmentUnitId,task.supervisorId,task.scheduledFor,task.dueAt,
       task.idempotencyKey,eventId],
    );
    return result.rows.length === 1 ? "created" : "already-exists";
  }
}
