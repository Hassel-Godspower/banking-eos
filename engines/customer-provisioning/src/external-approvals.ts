import type { AuditContext, AuthorizationBoundary, ProvisioningAuditSink, ProvisioningPlan } from "./index.js";
import type { ProvisioningOperationStore } from "./orchestrator.js";
import type { ExternalStepApprovalResolver } from "./provisioning-execution.js";
import type { ProvisioningPgQueryable } from "./postgres-store.js";

export interface ExternalStepApprovalRecord {
  institutionId: string;
  operationId: string;
  stepId: string;
  status: "approved" | "revoked";
  approvedBy: string;
  approvedAt: string;
  revokedBy?: string;
  revokedAt?: string;
}
export interface ExternalStepApprovalService {
  approve(actor: AuditContext, institutionId: string, operationId: string, stepIds: string[]): Promise<ExternalStepApprovalRecord[]>;
  revoke(actor: AuditContext, institutionId: string, operationId: string, stepIds: string[]): Promise<ExternalStepApprovalRecord[]>;
  list(actor: AuditContext, institutionId: string, operationId: string): Promise<ExternalStepApprovalRecord[]>;
}

/** Durable resolver used by the customer-managed worker. Revoked approvals are never returned. */
export class PostgresExternalStepApprovalStore implements ExternalStepApprovalResolver {
  constructor(private readonly db: ProvisioningPgQueryable) {}
  async getApprovedStepIds(input: { institutionId: string; operationId: string }): Promise<ReadonlySet<string>> {
    const result = await this.db.query<{step_id:string}>(
      `SELECT step_id FROM customer_provisioning.provisioning_step_approvals
       WHERE institution_id=$1 AND operation_id=$2 AND status='approved'`,
      [input.institutionId,input.operationId],
    );
    return new Set(result.rows.map(row=>row.step_id));
  }
  async isStepApproved(input: { institutionId: string; operationId: string; stepId: string }): Promise<boolean> {
    const result = await this.db.query<{approved:boolean}>(
      `SELECT EXISTS (SELECT 1 FROM customer_provisioning.provisioning_step_approvals WHERE institution_id=$1 AND operation_id=$2 AND step_id=$3 AND status='approved') AS approved`,
      [input.institutionId,input.operationId,input.stepId],
    );
    return result.rows[0]?.approved === true;
  }
  async list(institutionId: string, operationId: string): Promise<ExternalStepApprovalRecord[]> {
    const result = await this.db.query<{
      institution_id:string;operation_id:string;step_id:string;status:"approved"|"revoked";
      approved_by:string;approved_at:Date|string;revoked_by:string|null;revoked_at:Date|string|null;
    }>(
      `SELECT institution_id,operation_id,step_id,status,approved_by,approved_at,revoked_by,revoked_at
       FROM customer_provisioning.provisioning_step_approvals
       WHERE institution_id=$1 AND operation_id=$2 ORDER BY step_id`,
      [institutionId,operationId],
    );
    const iso=(value:Date|string|null|undefined)=>value ? (value instanceof Date ? value.toISOString() : new Date(value).toISOString()) : undefined;
    return result.rows.map(row=>({
      institutionId:row.institution_id,operationId:row.operation_id,stepId:row.step_id,status:row.status,
      approvedBy:row.approved_by,approvedAt:iso(row.approved_at)!,
      ...(row.revoked_by ? {revokedBy:row.revoked_by}:{}),...(row.revoked_at ? {revokedAt:iso(row.revoked_at)}:{}),
    }));
  }
}

/** BE-004-authorized, plan-bound approval/revocation service. Request bodies never define plan step IDs. */
export class DurableExternalStepApprovalService implements ExternalStepApprovalService {
  constructor(
    private readonly db: ProvisioningPgQueryable,
    private readonly operations: ProvisioningOperationStore,
    private readonly authorization: AuthorizationBoundary,
    private readonly audit: ProvisioningAuditSink,
    private readonly store: PostgresExternalStepApprovalStore,
  ) {}

  approve(actor:AuditContext,institutionId:string,operationId:string,stepIds:string[]) {
    return this.change("approve",actor,institutionId,operationId,stepIds);
  }
  revoke(actor:AuditContext,institutionId:string,operationId:string,stepIds:string[]) {
    return this.change("revoke",actor,institutionId,operationId,stepIds);
  }
  async list(actor:AuditContext,institutionId:string,operationId:string) {
    this.assertScope(actor,institutionId,operationId);
    await this.authorization.assertAllowed({actorId:actor.actorId,institutionId,action:"institution.provisioning.approval.read",resourceId:operationId});
    const plan=await this.requirePlan(institutionId,operationId);
    const records=await this.store.list(institutionId,operationId);
    const allowed=new Set(plan.steps.filter(x=>x.requiresExternalChangeApproval).map(x=>x.id));
    if(records.some(x=>!allowed.has(x.stepId))) throw new Error("Approval store contains a step outside the external-change plan.");
    return records;
  }
  private async change(action:"approve"|"revoke",actor:AuditContext,institutionId:string,operationId:string,stepIds:string[]) {
    this.assertScope(actor,institutionId,operationId);
    if(!Array.isArray(stepIds)||stepIds.length===0||stepIds.length>100||stepIds.some(x=>typeof x!=="string"||!x.trim())||new Set(stepIds).size!==stepIds.length) {
      throw new Error("A unique list of one to 100 external step IDs is required.");
    }
    await this.authorization.assertAllowed({
      actorId:actor.actorId,institutionId,
      action:action==="approve"?"institution.provisioning.external-step.approve":"institution.provisioning.external-step.revoke",
      resourceId:operationId,
    });
    const plan=await this.requirePlan(institutionId,operationId);
    const allowed=new Set(plan.steps.filter(x=>x.requiresExternalChangeApproval).map(x=>x.id));
    for(const id of stepIds) if(!allowed.has(id)) throw new Error("Approval request includes a step outside the external-change plan.");
    const permissionAction=action==="approve"?"institution.provisioning.external-step.approve":"institution.provisioning.external-step.revoke";
    for(const id of stepIds) await this.authorization.assertAllowed({actorId:actor.actorId,institutionId,action:permissionAction,resourceId:operationId+":"+id});
    const records:ExternalStepApprovalRecord[]=[];
    for(const stepId of stepIds) {
      if(action==="approve") {
        const result=await this.db.query<{approved_at:Date|string}>(
          `INSERT INTO customer_provisioning.provisioning_step_approvals
           (institution_id,operation_id,step_id,status,approved_by,approved_at,revoked_by,revoked_at)
           VALUES ($1,$2,$3,'approved',$4,$5,NULL,NULL)
           ON CONFLICT (institution_id,operation_id,step_id) DO UPDATE SET
             status='approved',approved_by=EXCLUDED.approved_by,approved_at=EXCLUDED.approved_at,
             revoked_by=NULL,revoked_at=NULL,updated_at=now()
           RETURNING approved_at`,
          [institutionId,operationId,stepId,actor.actorId,actor.occurredAt],
        );
        records.push({institutionId,operationId,stepId,status:"approved",approvedBy:actor.actorId,approvedAt:result.rows[0]?.approved_at instanceof Date?result.rows[0].approved_at.toISOString():new Date(result.rows[0]?.approved_at ?? actor.occurredAt).toISOString()});
      } else {
        const result=await this.db.query<{approved_by:string;approved_at:Date|string}>(
          `UPDATE customer_provisioning.provisioning_step_approvals
           SET status='revoked',revoked_by=$4,revoked_at=$5,updated_at=now()
           WHERE institution_id=$1 AND operation_id=$2 AND step_id=$3 AND status='approved'
           RETURNING approved_by,approved_at`,
          [institutionId,operationId,stepId,actor.actorId,actor.occurredAt],
        );
        if(result.rows[0]) records.push({institutionId,operationId,stepId,status:"revoked",approvedBy:result.rows[0].approved_by,approvedAt:result.rows[0].approved_at instanceof Date?result.rows[0].approved_at.toISOString():new Date(result.rows[0].approved_at).toISOString(),revokedBy:actor.actorId,revokedAt:actor.occurredAt});
      }
    }
    await this.audit.record("institution.provisioning.external-step-approval."+action,actor,{
      operationId,stepCount:stepIds.length,stepIds:stepIds.join(","),
    });
    return records;
  }
  private async requirePlan(institutionId:string,operationId:string):Promise<ProvisioningPlan> {
    const plan=await this.operations.getPlan(institutionId,operationId);
    if(!plan) throw new Error("Provisioning operation was not found in the authorized institution scope.");
    return plan;
  }
  private assertScope(actor:AuditContext,institutionId:string,operationId:string) {
    if(!actor.actorId.trim()||!actor.correlationId.trim()||!Number.isFinite(Date.parse(actor.occurredAt))||actor.institutionId!==institutionId||!institutionId.trim()) throw new Error("Trusted actor and matching institution scope are required.");
    if(!/^[A-Za-z0-9_-]{8,128}$/.test(operationId)) throw new Error("Invalid operation ID.");
  }
}
