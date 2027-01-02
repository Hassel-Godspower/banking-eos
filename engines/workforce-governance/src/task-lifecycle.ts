import { submitSopTask, type SopDefinition, type SopTaskOccurrence } from "./sop-kpi.js";
export type WorkforceAction="workforce.task.read.own"|"workforce.task.submit.own"|"workforce.task.review.team";
export interface WorkforcePrincipal{institutionId:string;actorId:string}
export interface TaskActionAuthorizer{authorize(input:{principal:WorkforcePrincipal;action:WorkforceAction;task:SopTaskOccurrence}):Promise<boolean>}
export interface EvidenceReference{reference:string;mediaType:string;sizeBytes:number;sha256:string}
export interface WorkforceEvidencePolicy{validate(input:{institutionId:string;employeeId:string;evidence:EvidenceReference[]}):Promise<boolean>}
export interface SopRevisionSource{getRevision(input:{institutionId:string;sopId:string;revision:number}):Promise<SopDefinition|null>}
export interface TaskLifecycleStore{
 getTask(input:{institutionId:string;taskId:string}):Promise<SopTaskOccurrence|null>;
 listTasks(input:{institutionId:string;employeeId?:string;supervisorId?:string;state?:SopTaskOccurrence["state"];limit:number}):Promise<SopTaskOccurrence[]>;
 listTasks(input:{institutionId:string;employeeId?:string;supervisorId?:string;state?:SopTaskOccurrence["state"];limit:number}):Promise<SopTaskOccurrence[]>;
 transition(input:{institutionId:string;taskId:string;expectedState:SopTaskOccurrence["state"];next:SopTaskOccurrence;eventType:"task.submitted"|"task.confirmed"|"task.returned";actorType:"employee"|"supervisor";actorId:string;occurredAt:string;correlationId:string;payload:Record<string,unknown>}):Promise<"updated"|"conflict">;
}
const id=(v:string)=>/^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(v);
const time=(v:string)=>Number.isFinite(Date.parse(v));
export class WorkforceTaskCommandService{
 constructor(private store:TaskLifecycleStore,private auth:TaskActionAuthorizer,private evidencePolicy:WorkforceEvidencePolicy,private sops:SopRevisionSource){}
 private async load(p:WorkforcePrincipal,taskId:string,action:WorkforceAction){
  if(!id(p.institutionId)||!id(p.actorId)||!id(taskId))throw Error("Trusted institution, actor and task identities are required.");
  const task=await this.store.getTask({institutionId:p.institutionId,taskId});
  if(!task||task.institutionId!==p.institutionId)throw Error("Task not found.");
  if(!await this.auth.authorize({principal:p,action,task}))throw Error("BE-004 authorization denied this task action.");
  return task;
 }
 async listMyTasks(p:WorkforcePrincipal,limit=50){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("Task list limit must be between 1 and 100.");
  const tasks=await this.store.listTasks({institutionId:p.institutionId,employeeId:p.actorId,limit});
  const allowed:SopTaskOccurrence[]=[];for(const task of tasks){if(task.institutionId!==p.institutionId||task.employeeId!==p.actorId)continue;if(await this.auth.authorize({principal:p,action:"workforce.task.read.own",task}))allowed.push(task)}return allowed;
 }
 async listReviewQueue(p:WorkforcePrincipal,limit=50){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("Task list limit must be between 1 and 100.");
  const tasks=await this.store.listTasks({institutionId:p.institutionId,supervisorId:p.actorId,state:"submitted",limit});
  const allowed:SopTaskOccurrence[]=[];for(const task of tasks){if(task.institutionId!==p.institutionId||task.supervisorId!==p.actorId||task.state!=="submitted"||task.employeeId===p.actorId)continue;if(await this.auth.authorize({principal:p,action:"workforce.task.review.team",task}))allowed.push(task)}return allowed;
 }
 async listMyTasks(p:WorkforcePrincipal,limit=50){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("Task list limit must be between 1 and 100.");
  const tasks=await this.store.listTasks({institutionId:p.institutionId,employeeId:p.actorId,limit});
  const allowed:SopTaskOccurrence[]=[];for(const task of tasks){if(task.institutionId!==p.institutionId||task.employeeId!==p.actorId)continue;if(await this.auth.authorize({principal:p,action:"workforce.task.read.own",task}))allowed.push(task)}return allowed;
 }
 async listReviewQueue(p:WorkforcePrincipal,limit=50){
  if(!Number.isInteger(limit)||limit<1||limit>100)throw Error("Task list limit must be between 1 and 100.");
  const tasks=await this.store.listTasks({institutionId:p.institutionId,supervisorId:p.actorId,state:"submitted",limit});
  const allowed:SopTaskOccurrence[]=[];for(const task of tasks){if(task.institutionId!==p.institutionId||task.supervisorId!==p.actorId||task.state!=="submitted"||task.employeeId===p.actorId)continue;if(await this.auth.authorize({principal:p,action:"workforce.task.review.team",task}))allowed.push(task)}return allowed;
 }
 async readAssignedTask(p:WorkforcePrincipal,taskId:string){
  const t=await this.load(p,taskId,"workforce.task.read.own");
  if(t.employeeId!==p.actorId)throw Error("Only the assigned employee may read this task.");
  return t;
 }
 async submit(i:{principal:WorkforcePrincipal;taskId:string;completedStepIds:string[];evidence:EvidenceReference[];note?:string;submittedAt:string;correlationId:string}):Promise<"submitted"|"conflict">{
  const t=await this.load(i.principal,i.taskId,"workforce.task.submit.own");
  if(t.employeeId!==i.principal.actorId)throw Error("Only the assigned employee may submit this task.");
  if(!time(i.submittedAt)||!id(i.correlationId)||!Array.isArray(i.completedStepIds)||i.completedStepIds.length>100||i.completedStepIds.some(x=>!id(x)))throw Error("Submission metadata is invalid.");
  if(!Array.isArray(i.evidence)||i.evidence.length>50||i.evidence.some(e=>!id(e.reference)||!/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(e.mediaType)||!Number.isSafeInteger(e.sizeBytes)||e.sizeBytes<1||e.sizeBytes>26214400||!/^[a-f0-9]{64}$/i.test(e.sha256)))throw Error("Evidence metadata is invalid.");
  if(!await this.evidencePolicy.validate({institutionId:t.institutionId,employeeId:t.employeeId,evidence:i.evidence}))throw Error("Customer evidence policy rejected the evidence references.");
  const sop=await this.sops.getRevision({institutionId:t.institutionId,sopId:t.sopId,revision:t.sopRevision});
  if(!sop||sop.institutionId!==t.institutionId||sop.sopId!==t.sopId||sop.revision!==t.sopRevision)throw Error("The exact SOP revision pinned to this task is unavailable.");
  const completed=[...new Set(i.completedStepIds)];
  const next=submitSopTask({task:t,sop,actorId:i.principal.actorId,completedStepIds:completed,evidenceRefs:i.evidence.map(e=>e.reference),note:i.note,submittedAt:i.submittedAt});
  const result=await this.store.transition({institutionId:t.institutionId,taskId:t.taskId,expectedState:t.state,next,eventType:"task.submitted",actorType:"employee",actorId:i.principal.actorId,occurredAt:i.submittedAt,correlationId:i.correlationId,payload:{completedStepIds:completed,evidence:i.evidence,note:next.employeeNote??null}});
  return result==="updated"?"submitted":"conflict";
 }
 async review(i:{principal:WorkforcePrincipal;taskId:string;decision:"confirm"|"return";note?:string;reviewedAt:string;correlationId:string}):Promise<"confirmed"|"returned"|"conflict">{
  const t=await this.load(i.principal,i.taskId,"workforce.task.review.team");
  if(t.supervisorId!==i.principal.actorId||t.employeeId===i.principal.actorId)throw Error("Only the currently authorized assigned supervisor may review; self-approval is prohibited.");
  if(t.state!=="submitted")throw Error("Only submitted tasks can be reviewed.");
  if(!time(i.reviewedAt)||!id(i.correlationId))throw Error("Review timestamp and correlation ID are required.");
  const note=i.note?.trim().slice(0,2000);
  if(i.decision==="return"&&!note)throw Error("A return decision requires a reason.");
  const next={...t,state:i.decision==="confirm"?"confirmed" as const:"returned" as const,reviewedBy:i.principal.actorId,reviewedAt:i.reviewedAt,reviewNote:note};
  const result=await this.store.transition({institutionId:t.institutionId,taskId:t.taskId,expectedState:"submitted",next,eventType:i.decision==="confirm"?"task.confirmed":"task.returned",actorType:"supervisor",actorId:i.principal.actorId,occurredAt:i.reviewedAt,correlationId:i.correlationId,payload:{decision:i.decision,note:note??null,sopId:t.sopId,sopRevision:t.sopRevision}});
  return result==="conflict"?"conflict":next.state;
 }
}
export function calculateConfirmedTaskKpi(i:{assigned:number;confirmed:number;periodStart:string;periodEnd:string}){
 if(!Number.isSafeInteger(i.assigned)||!Number.isSafeInteger(i.confirmed)||i.assigned<0||i.confirmed<0||i.confirmed>i.assigned||!time(i.periodStart)||!time(i.periodEnd)||Date.parse(i.periodEnd)<Date.parse(i.periodStart))throw Error("Confirmed-task KPI inputs are invalid.");
 return {assigned:i.assigned,confirmed:i.confirmed,confirmationRate:i.assigned===0?0:Math.round(i.confirmed/i.assigned*10000)/100,periodStart:i.periodStart,periodEnd:i.periodEnd};
}
