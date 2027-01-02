import{describe,it,expect,vi}from"vitest";
import{createWorkforceTaskHttpHandler,type WorkforceSessionResolver}from"../src/http-adapter.js";
import type{WorkforceTaskCommandService}from"../src/task-lifecycle.js";
const principal={institutionId:"bank-01",actorId:"employee-01"};
function setup(){
 const commands={listMyTasks:vi.fn(async()=>[]),listReviewQueue:vi.fn(async()=>[]),readAssignedTask:vi.fn(async()=>({taskId:"task-01"})),submit:vi.fn(async()=>"submitted" as const),review:vi.fn(async()=>"confirmed" as const)} as unknown as WorkforceTaskCommandService;
 const sessions:WorkforceSessionResolver={resolvePrincipal:vi.fn(async({session})=>session==="valid"?principal:null)};
 const handler=createWorkforceTaskHttpHandler({sessions,commands,now:()=>"2027-01-02T10:00:00.000Z",correlationId:()=>"wf-correlation-01"});
 return{handler,commands,sessions};
}
describe("workforce HTTP adapter",()=>{
 it("rejects missing/invalid sessions before dispatch",async()=>{const x=setup();expect((await x.handler({method:"GET",path:"/api/workforce/tasks/task-01",session:null})).status).toBe(401);expect(x.commands.readAssignedTask).not.toHaveBeenCalled()});
 it("uses the trusted session principal, not a body-supplied actor",async()=>{const x=setup();await x.handler({method:"POST",path:"/api/workforce/tasks/task-01/submit",session:"valid",body:{actorId:"attacker",completedStepIds:["step-01"],evidence:[]}});expect(x.commands.submit).toHaveBeenCalledWith(expect.objectContaining({principal,taskId:"task-01"}))});
 it("exposes separate authenticated employee and supervisor queues",async()=>{const x=setup();expect((await x.handler({method:"GET",path:"/api/workforce/my-tasks",session:"valid"})).status).toBe(200);expect((await x.handler({method:"GET",path:"/api/workforce/review-queue",session:"valid"})).status).toBe(200);expect(x.commands.listMyTasks).toHaveBeenCalledWith(principal);expect(x.commands.listReviewQueue).toHaveBeenCalledWith(principal)});
 it("serves only the own-task read command",async()=>{const x=setup();expect((await x.handler({method:"GET",path:"/api/workforce/tasks/task-01",session:"valid"})).status).toBe(200);expect(x.commands.readAssignedTask).toHaveBeenCalledWith(principal,"task-01")});
 it("rejects malformed submission and review bodies",async()=>{const x=setup();expect((await x.handler({method:"POST",path:"/api/workforce/tasks/task-01/submit",session:"valid",body:{completedStepIds:"bad",evidence:[]}})).status).toBe(400);expect((await x.handler({method:"POST",path:"/api/workforce/tasks/task-01/review",session:"valid",body:{decision:"approve"}})).status).toBe(400)});
 it("uses server-generated timestamps and correlation IDs",async()=>{const x=setup();await x.handler({method:"POST",path:"/api/workforce/tasks/task-01/review",session:"valid",body:{decision:"confirm"}});expect(x.commands.review).toHaveBeenCalledWith({principal,taskId:"task-01",decision:"confirm",note:undefined,reviewedAt:"2027-01-02T10:00:00.000Z",correlationId:"wf-correlation-01"})});
});
