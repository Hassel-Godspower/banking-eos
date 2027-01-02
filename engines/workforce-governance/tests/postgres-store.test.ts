import { describe, expect, it, vi } from "vitest";
import { PostgresSopOccurrenceStore, type WorkforcePgQueryable } from "../src/postgres-store.js";
import type { SopTaskOccurrence } from "../src/sop-kpi.js";
const task:SopTaskOccurrence={institutionId:"bank-001",taskId:"sop_task_01",sopId:"branch-open",sopRevision:1,employeeId:"staff-01",departmentUnitId:"branch-01",supervisorId:"supervisor-01",scheduledFor:"2027-01-02T00:00:00.000Z",dueAt:"2027-01-02T07:30:00.000Z",idempotencyKey:"bank-001:branch-open:1:staff-01:2027-01-02T00:00:00.000Z",state:"assigned",completedStepIds:[],evidenceRefs:[]};
describe("PostgresSopOccurrenceStore",()=>{
 it("writes the task and initial event in one atomic statement",async()=>{
  const query=vi.fn().mockResolvedValue({rows:[{task_id:task.taskId}]});
  const store=new PostgresSopOccurrenceStore({query} as unknown as WorkforcePgQueryable);
  expect(await store.createIfAbsent(task)).toBe("created");
  expect(query).toHaveBeenCalledOnce();
  expect(query.mock.calls[0][0]).toContain("WITH inserted AS");
  expect(query.mock.calls[0][0]).toContain("event_insert AS");
  expect(query.mock.calls[0][1][0]).toBe(task.institutionId);
 });
 it("returns already-exists on an idempotency conflict",async()=>{
  const query=vi.fn().mockResolvedValue({rows:[]});
  const store=new PostgresSopOccurrenceStore({query} as unknown as WorkforcePgQueryable);
  expect(await store.createIfAbsent(task)).toBe("already-exists");
 });
});
