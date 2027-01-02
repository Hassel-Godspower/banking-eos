import{describe,it,expect,vi}from"vitest";
import{PostgresTaskLifecycleStore,type WorkforcePgClient,type WorkforcePgTransactionHost}from"../src/postgres-lifecycle-store.js";
import type{SopTaskOccurrence}from"../src/sop-kpi.js";
const row={institution_id:"bank-01",task_id:"task-01",sop_id:"sop-01",sop_revision:1,employee_id:"employee-01",department_unit_id:"branch-01",supervisor_id:"supervisor-01",scheduled_for:"2027-01-02T00:00:00Z",due_at:"2027-01-02T23:59:00Z",idempotency_key:"idem-01",state:"assigned",completed_step_ids:[],evidence_refs:[]};
function host(){
 const query=vi.fn(async(sql:string,_params?:unknown[]):Promise<{rows:unknown[];rowCount:number}>=>sql.includes("SELECT *")?{rows:[row],rowCount:1}:sql.startsWith("UPDATE")?{rows:[],rowCount:1}:{rows:[],rowCount:1});
 const client:WorkforcePgClient={query:query as unknown as WorkforcePgClient["query"]};
 const db:WorkforcePgTransactionHost={query:query as unknown as WorkforcePgTransactionHost["query"],transaction:async work=>work(client)};
 return{db,query};
}
describe("PostgresTaskLifecycleStore institution context",()=>{
 it("sets transaction-local institution RLS context before reading",async()=>{const x=host();const store=new PostgresTaskLifecycleStore(x.db);expect((await store.getTask({institutionId:"bank-01",taskId:"task-01"}))?.taskId).toBe("task-01");expect(x.query.mock.calls[0][0]).toContain("set_config('app.institution_id',$1,true)");expect(x.query.mock.calls[0][1]).toEqual(["bank-01"])});
 it("lists only tenant-scoped employee tasks with a bounded query",async()=>{const x=host();const store=new PostgresTaskLifecycleStore(x.db);expect(await store.listTasks({institutionId:"bank-01",employeeId:"employee-01",limit:20})).toHaveLength(1);expect(x.query.mock.calls[0][0]).toContain("set_config('app.institution_id',$1,true)");expect(x.query.mock.calls[1][0]).toContain("employee_id=$2");expect(x.query.mock.calls[1][1]).toEqual(["bank-01","employee-01",null,20])});
 it("rejects an ambiguous employee/supervisor queue scope",async()=>{const x=host();const store=new PostgresTaskLifecycleStore(x.db);await expect(store.listTasks({institutionId:"bank-01",limit:10})).rejects.toThrow(/Exactly one/);});
 it("sets RLS context and atomically updates plus appends an event",async()=>{const x=host();const store=new PostgresTaskLifecycleStore(x.db);const task:SopTaskOccurrence={institutionId:"bank-01",taskId:"task-01",sopId:"sop-01",sopRevision:1,employeeId:"employee-01",departmentUnitId:"branch-01",supervisorId:"supervisor-01",scheduledFor:"2027-01-02T00:00:00Z",dueAt:"2027-01-02T23:59:00Z",idempotencyKey:"idem-01",state:"submitted",completedStepIds:["step-01"],evidenceRefs:[],submittedAt:"2027-01-02T10:00:00Z"};expect(await store.transition({institutionId:"bank-01",taskId:"task-01",expectedState:"assigned",next:task,eventType:"task.submitted",actorType:"employee",actorId:"employee-01",occurredAt:"2027-01-02T10:00:00Z",correlationId:"corr-01",payload:{}})).toBe("updated");expect(x.query.mock.calls[0][0]).toContain("set_config");expect(x.query.mock.calls.some(c=>c[0].includes("INSERT INTO workforce_governance.sop_task_events"))).toBe(true)});
});
