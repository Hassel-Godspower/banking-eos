import { describe, expect, it } from "vitest";
import { assessKpi, createSopTaskOccurrence, reviewSopTask, submitSopTask, validateSopDefinition, type SopDefinition } from "../src/sop-kpi.js";

const sop: SopDefinition = {
  institutionId: "bank-001", sopId: "cash-opening", revision: 3,
  title: "Daily cash operations opening checklist", departmentUnitId: "branch-001",
  applicableRoleProfileIds: ["cashier"], cadence: "daily", timeZone: "Africa/Lagos",
  dueTimeLocal: "08:30", steps: [
    { id: "vault-check", title: "Verify vault", instruction: "Complete dual-control vault verification.", required: true, evidenceRequired: true },
    { id: "system-check", title: "Check systems", instruction: "Confirm approved systems are available.", required: true, evidenceRequired: false },
  ],
  effectiveFrom: "2027-01-01T00:00:00.000Z", authoredBy: "ops-author",
  approvedBy: "ops-head", approvedAt: "2027-01-01T12:00:00Z", status: "published",
};
const task = () => createSopTaskOccurrence({
  sop, taskId: "task-001", employeeId: "staff-01", supervisorId: "supervisor-01",
  scheduledFor: "2027-01-02T07:00:00.000Z", dueAt: "2027-01-02T07:30:00.000Z",
});

describe("SOP lifecycle", () => {
  it("validates published SOPs with independent approval", () => {
    expect(validateSopDefinition(sop)).toEqual([]);
    expect(validateSopDefinition({ ...sop, approvedBy: sop.authoredBy })).toContain("Published SOP requires a timestamped approval by someone other than its author.");
  });
  it("rejects invalid recurrence rules", () => {
    expect(validateSopDefinition({ ...sop, cadence: "weekly", scheduleRule: { weekdays: [1, 1] } })).toContain("Weekly scheduleRule weekdays must be unique ISO weekdays from 1 to 7.");
    expect(validateSopDefinition({ ...sop, cadence: "monthly", scheduleRule: { dayOfMonth: 32 } })).toContain("Monthly scheduleRule dayOfMonth must be between 1 and 31.");
  });
  it("creates stable idempotent employee occurrences", () => {
    expect(task().idempotencyKey).toBe(task().idempotencyKey);
    expect(() => createSopTaskOccurrence({ sop, taskId: "task-001", employeeId: "staff-01", supervisorId: "staff-01", scheduledFor: "2027-01-02T07:00:00Z", dueAt: "2027-01-02T07:30:00Z" })).toThrow(/own SOP supervisor/);
  });
  it("requires the employee's required steps and evidence before supervisor review", () => {
    expect(() => submitSopTask({ task: task(), sop, actorId: "staff-01", completedStepIds: ["vault-check", "system-check"], evidenceRefs: [], submittedAt: "2027-01-02T07:25:00Z" })).toThrow(/Evidence is required/);
    const submitted = submitSopTask({ task: task(), sop, actorId: "staff-01", completedStepIds: ["vault-check", "system-check"], evidenceRefs: ["evidence:photo-1"], submittedAt: "2027-01-02T07:25:00Z" });
    expect(submitted.state).toBe("submitted");
    expect(() => reviewSopTask({ task: submitted, actorId: "staff-01", decision: "confirm", reviewedAt: "2027-01-02T07:28:00Z" })).toThrow(/assigned supervisor/);
    expect(reviewSopTask({ task: submitted, actorId: "supervisor-01", decision: "confirm", reviewedAt: "2027-01-02T07:28:00Z" }).state).toBe("confirmed");
  });
  it("requires a reason when supervisor returns a task", () => {
    const submitted = submitSopTask({ task: task(), sop, actorId: "staff-01", completedStepIds: ["vault-check", "system-check"], evidenceRefs: ["evidence:1"], submittedAt: "2027-01-02T07:25:00Z" });
    expect(() => reviewSopTask({ task: submitted, actorId: "supervisor-01", decision: "return", reviewedAt: "2027-01-02T07:30:00Z" })).toThrow(/requires a reason/);
    expect(reviewSopTask({ task: submitted, actorId: "supervisor-01", decision: "return", note: "Vault evidence is unreadable.", reviewedAt: "2027-01-02T07:30:00Z" }).state).toBe("returned");
  });
});
describe("KPI assessment", () => {
  it("assesses higher-is-better and lower-is-better without inventing source data", () => {
    expect(assessKpi({ institutionId: "bank-001", kpiId: "sla", revision: 1, name: "SLA", departmentUnitId: "ops", applicableRoleProfileIds: ["staff"], unit: "%", direction: "higher-is-better", aggregation: "percentage", target: 95, period: "monthly", source: "system-integration", authoredBy: "manager", approvedBy: "head", approvedAt: "2027-01-01T12:00:00Z", status: "published" }, 97).status).toBe("above-target");
    expect(assessKpi({ institutionId: "bank-001", kpiId: "errors", revision: 1, name: "Errors", departmentUnitId: "ops", applicableRoleProfileIds: ["staff"], unit: "count", direction: "lower-is-better", aggregation: "sum", target: 2, period: "daily", source: "manual-attested", authoredBy: "manager", approvedBy: "head", approvedAt: "2027-01-01T12:00:00Z", status: "published" }, 4).status).toBe("below-target");
  });
  it("handles target ranges explicitly", () => {
    expect(assessKpi({ institutionId: "bank-001", kpiId: "risk", revision: 1, name: "Risk", departmentUnitId: "ops", applicableRoleProfileIds: ["staff"], unit: "%", direction: "target-range", aggregation: "average", target: 5, lowerBound: 3, upperBound: 7, period: "monthly", source: "manual-attested", authoredBy: "manager", approvedBy: "head", approvedAt: "2027-01-01T12:00:00Z", status: "published" }, 8).status).toBe("outside-range");
  });
});
