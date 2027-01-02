import { describe, expect, it } from "vitest";
import { DailySopScheduler, type WorkforceAssignee, type WorkforceScheduleSource, type SopOccurrenceStore } from "../src/scheduler.js";
import type { SopDefinition, SopTaskOccurrence } from "../src/sop-kpi.js";

const sop: SopDefinition = {
  institutionId:"bank-001",sopId:"branch-open",revision:1,title:"Branch opening",
  departmentUnitId:"branch-01",applicableRoleProfileIds:["cashier"],cadence:"daily",
  timeZone:"Africa/Lagos",dueTimeLocal:"08:30",steps:[{id:"vault-check",title:"Vault check",instruction:"Perform dual control.",required:true,evidenceRequired:true}],
  effectiveFrom:"2027-01-01T00:00:00Z",authoredBy:"ops-author",approvedBy:"ops-head",
  approvedAt:"2027-01-01T12:00:00Z",status:"published",
};
const roster: WorkforceAssignee[]=[{institutionId:"bank-001",employeeId:"staff-01",departmentUnitId:"branch-01",roleProfileId:"cashier",supervisorId:"supervisor-01",active:true}];
function harness(sops:SopDefinition[]=[sop], people:WorkforceAssignee[]=roster) {
  const saved=new Map<string,SopTaskOccurrence>();
  const source:WorkforceScheduleSource={
    async listPublishedSops(){return sops;},
    async listEligibleAssignees(){return people;},
  };
  const store:SopOccurrenceStore={
    async createIfAbsent(task){if(saved.has(task.idempotencyKey))return "already-exists";saved.set(task.idempotencyKey,task);return "created";},
  };
  return {scheduler:new DailySopScheduler(source,store),saved};
}
describe("DailySopScheduler",()=>{
  it("creates employee occurrences at the SOP's local due time",async()=>{
    const {scheduler,saved}=harness();
    const result=await scheduler.run({institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-02T23:59:59Z"});
    expect(result.created).toBe(1);
    expect([...saved.values()][0].dueAt).toBe("2027-01-02T07:30:00.000Z");
    expect([...saved.values()][0].supervisorId).toBe("supervisor-01");
  });
  it("is idempotent when the same schedule window is replayed",async()=>{
    const {scheduler}=harness();
    const input={institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-02T23:59:59Z"};
    expect((await scheduler.run(input)).created).toBe(1);
    const second=await scheduler.run(input);
    expect(second.created).toBe(0);
    expect(second.alreadyExisted).toBe(1);
  });
  it("does not schedule weekly or monthly work on the wrong calendar date",async()=>{
    const weekly={...sop,cadence:"weekly" as const};
    const monthly={...sop,cadence:"monthly" as const};
    const a=harness([weekly]), b=harness([monthly]);
    expect((await a.scheduler.run({institutionId:"bank-001",windowStart:"2027-01-03T00:00:00Z",windowEnd:"2027-01-03T23:59:59Z"})).created).toBe(0);
    expect((await b.scheduler.run({institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-02T23:59:59Z"})).created).toBe(0);
  });
  it("rejects cross-institution and invalid roster records",async()=>{
    const cross=harness([sop],[{...roster[0],institutionId:"other-bank"}]);
    await expect(cross.scheduler.run({institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-02T23:59:59Z"})).rejects.toThrow(/Roster adapter/);
    const wrongSop=harness([{...sop,institutionId:"other-bank"}]);
    await expect(wrongSop.scheduler.run({institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-02T23:59:59Z"})).rejects.toThrow(/outside the requested institution/);
  });
  it("resolves the authoritative roster separately for each occurrence date",async()=>{
    const asOf:string[]=[];
    const source:WorkforceScheduleSource={
      async listPublishedSops(){return [sop];},
      async listEligibleAssignees(input){asOf.push(input.asOf);return roster;},
    };
    const saved=new Map<string,SopTaskOccurrence>();
    const store:SopOccurrenceStore={async createIfAbsent(task){saved.set(task.idempotencyKey,task);return "created";}};
    const scheduler=new DailySopScheduler(source,store);
    const result=await scheduler.run({institutionId:"bank-001",windowStart:"2027-01-02T00:00:00Z",windowEnd:"2027-01-03T23:59:59Z"});
    expect(result.created).toBe(2);
    expect(asOf).toEqual(["2027-01-01T23:00:00.000Z","2027-01-02T23:00:00.000Z"]);
  });
  it("supports explicitly selected weekly weekdays",async()=>{
    const sunday={...sop,cadence:"weekly" as const,scheduleRule:{weekdays:[7]}};
    const {scheduler}=harness([sunday]);
    const result=await scheduler.run({institutionId:"bank-001",windowStart:"2027-01-03T00:00:00Z",windowEnd:"2027-01-03T23:59:59Z"});
    expect(result.created).toBe(1);
  });
  it("enforces bounded windows",async()=>{
    const {scheduler}=harness();
    await expect(scheduler.run({institutionId:"bank-001",windowStart:"2027-01-01T00:00:00Z",windowEnd:"2027-03-01T00:00:00Z"})).rejects.toThrow(/maximum/);
  });
});
