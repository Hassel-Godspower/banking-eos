import {randomUUID} from "node:crypto";
import type {SopTaskOccurrence} from "./sop-kpi.js";
import type {TaskLifecycleStore} from "./task-lifecycle.js";
export interface WorkforcePgClient{query<T=Record<string,unknown>>(sql:string,params?:unknown[]):Promise<{rows:T[];rowCount?:number|null}>}
export interface WorkforcePgTransactionHost extends WorkforcePgClient{transaction<T>(work:(client:WorkforcePgClient)=>Promise<T>):Promise<T>}
type Row={institution_id:string;task_id:string;sop_id:string;sop_revision:number;employee_id:string;department_unit_id:string;supervisor_id:string;scheduled_for:string;due_at:string;idempotency_key:string;state:SopTaskOccurrence["state"];completed_step_ids:string[];evidence_refs:string[];employee_note?:string|null;submitted_at?:string|null;reviewed_by?:string|null;reviewed_at?:string|null;review_note?:string|null};
function map(r:Row):SopTaskOccurrence{return {institutionId:r.institution_id,taskId:r.task_id,sopId:r.sop_id,sopRevision:Number(r.sop_revision),employeeId:r.employee_id,departmentUnitId:r.department_unit_id,supervisorId:r.supervisor_id,scheduledFor:new Date(r.scheduled_for).toISOString(),dueAt:new Date(r.due_at).toISOString(),idempotencyKey:r.idempotency_key,state:r.state,completedStepIds:r.completed_step_ids??[],evidenceRefs:r.evidence_refs??[],...(r.employee_note?{employeeNote:r.employee_note}:{}),...(r.submitted_at?{submittedAt:new Date(r.submitted_at).toISOString()}:{}),...(r.reviewed_by?{reviewedBy:r.reviewed_by}:{}),...(r.reviewed_at?{reviewedAt:new Date(r.reviewed_at).toISOString()}:{}),...(r.review_note?{reviewNote:r.review_note}:{})}}
/** All reads and writes set transaction-local tenant context on the same customer DB transaction. */
export class PostgresTaskLifecycleStore implements TaskLifecycleStore{
 constructor(private db:WorkforcePgTransactionHost){}
 async getTask(i:{institutionId:string;taskId:string}):Promise<SopTaskOccurrence|null>{
  return this.db.transaction(async c=>{
   await c.query("SELECT set_config('app.institution_id',$1,true)",[i.institutionId]);
   const r=await c.query<Row>("SELECT * FROM workforce_governance.sop_task_occurrences WHERE institution_id=$1 AND task_id=$2",[i.institutionId,i.taskId]);
   return r.rows[0]?map(r.rows[0]):null;
  });
 }
 async listTasks(i:{institutionId:string;employeeId?:string;supervisorId?:string;state?:SopTaskOccurrence["state"];limit:number}):Promise<SopTaskOccurrence[]>{
  if(Boolean(i.employeeId)===Boolean(i.supervisorId))throw new Error("Exactly one employee or supervisor scope is required.");
  return this.db.transaction(async c=>{
   await c.query("SELECT set_config('app.institution_id',$1,true)",[i.institutionId]);
   const result=i.employeeId
    ?await c.query<Row>("SELECT * FROM workforce_governance.sop_task_occurrences WHERE institution_id=$1 AND employee_id=$2 AND ($3::text IS NULL OR state=$3) ORDER BY due_at ASC,task_id ASC LIMIT $4",[i.institutionId,i.employeeId,i.state??null,i.limit])
    :await c.query<Row>("SELECT * FROM workforce_governance.sop_task_occurrences WHERE institution_id=$1 AND supervisor_id=$2 AND ($3::text IS NULL OR state=$3) ORDER BY due_at ASC,task_id ASC LIMIT $4",[i.institutionId,i.supervisorId,i.state??null,i.limit]);
   return result.rows.map(map);
  });
 }
 async transition(i:Parameters<TaskLifecycleStore["transition"]>[0]):Promise<"updated"|"conflict">{
  return this.db.transaction(async c=>{
   await c.query("SELECT set_config('app.institution_id',$1,true)",[i.institutionId]);
   const locked=await c.query<Row>("SELECT * FROM workforce_governance.sop_task_occurrences WHERE institution_id=$1 AND task_id=$2 FOR UPDATE",[i.institutionId,i.taskId]);
   if(!locked.rows[0]||locked.rows[0].state!==i.expectedState)return "conflict";
   const t=i.next;
   const u=await c.query("UPDATE workforce_governance.sop_task_occurrences SET state=$3,completed_step_ids=$4::jsonb,evidence_refs=$5::jsonb,employee_note=$6,submitted_at=$7,reviewed_by=$8,reviewed_at=$9,review_note=$10,updated_at=now() WHERE institution_id=$1 AND task_id=$2 AND state=$11",[i.institutionId,i.taskId,t.state,JSON.stringify(t.completedStepIds),JSON.stringify(t.evidenceRefs),t.employeeNote??null,t.submittedAt??null,t.reviewedBy??null,t.reviewedAt??null,t.reviewNote??null,i.expectedState]);
   if(u.rowCount===0)return "conflict";
   await c.query("INSERT INTO workforce_governance.sop_task_events(institution_id,event_id,task_id,event_type,actor_type,actor_id,occurred_at,correlation_id,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)",[i.institutionId,"sop_evt_"+randomUUID().replace(/-/g,""),i.taskId,i.eventType,i.actorType,i.actorId,i.occurredAt,i.correlationId,JSON.stringify(i.payload)]);
   return "updated";
  });
 }
}
