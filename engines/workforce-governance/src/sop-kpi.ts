/**
 * Institution-scoped SOP execution and KPI measurement domain contracts.
 * This module is deliberately provider-neutral: BE-004 remains the authority
 * for identity, permissions and supervisor relationships.
 */
export type SopCadence = "daily" | "weekly" | "monthly" | "ad-hoc";
export type SopTaskState = "assigned" | "in-progress" | "submitted" | "confirmed" | "returned" | "overdue" | "cancelled";
export type KpiDirection = "higher-is-better" | "lower-is-better" | "target-range";
export type KpiAggregation = "sum" | "average" | "count" | "latest" | "percentage";

export interface SopStep {
  id: string;
  title: string;
  instruction: string;
  required: boolean;
  evidenceRequired: boolean;
}
export interface SopScheduleRule {
  /** ISO weekday numbers: Monday=1 ... Sunday=7. */
  weekdays?: number[];
  /** Calendar day 1..31 for monthly SOPs. */
  dayOfMonth?: number;
}
export interface SopDefinition {
  institutionId: string;
  sopId: string;
  revision: number;
  title: string;
  departmentUnitId: string;
  applicableRoleProfileIds: string[];
  cadence: SopCadence;
  timeZone: string;
  dueTimeLocal?: string;
  scheduleRule?: SopScheduleRule;
  steps: SopStep[];
  effectiveFrom: string;
  effectiveUntil?: string;
  authoredBy: string;
  approvedBy?: string;
  approvedAt?: string;
  status: "draft" | "published" | "retired";
}
export interface SopTaskOccurrence {
  institutionId: string;
  taskId: string;
  sopId: string;
  sopRevision: number;
  employeeId: string;
  departmentUnitId: string;
  supervisorId: string;
  scheduledFor: string;
  dueAt: string;
  idempotencyKey: string;
  state: SopTaskState;
  completedStepIds: string[];
  evidenceRefs: string[];
  employeeNote?: string;
  submittedAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewNote?: string;
}
export interface KpiDefinition {
  institutionId: string;
  kpiId: string;
  revision: number;
  name: string;
  departmentUnitId: string;
  applicableRoleProfileIds: string[];
  unit: string;
  direction: KpiDirection;
  aggregation: KpiAggregation;
  target: number;
  lowerBound?: number;
  upperBound?: number;
  period: "daily" | "weekly" | "monthly" | "quarterly";
  source: "manual-attested" | "system-integration";
  authoredBy: string;
  approvedBy?: string;
  approvedAt?: string;
  status: "draft" | "published" | "retired";
}
export interface KpiObservation {
  institutionId: string;
  kpiId: string;
  revision: number;
  subjectEmployeeId: string;
  periodStart: string;
  periodEnd: string;
  value: number;
  sourceRef: string;
  recordedBy: string;
  recordedAt: string;
  attestedBy?: string;
  attestedAt?: string;
}
export interface KpiAssessment {
  status: "below-target" | "on-target" | "above-target" | "outside-range";
  target: number;
  actual: number;
  variance: number;
  attainmentPercent: number | null;
}


export function validateKpiDefinition(kpi: KpiDefinition): string[] {
  const errors: string[] = [];
  if (!id(kpi.institutionId) || !id(kpi.kpiId) || !id(kpi.departmentUnitId)) errors.push("KPI institution, ID and department scope are required.");
  if (!Number.isSafeInteger(kpi.revision) || kpi.revision < 1) errors.push("KPI revision must be positive.");
  if (!kpi.name.trim() || !kpi.unit.trim()) errors.push("KPI name and measurement unit are required.");
  if (!kpi.applicableRoleProfileIds.length || !unique(kpi.applicableRoleProfileIds)) errors.push("KPI must target unique role profiles.");
  if (!["higher-is-better", "lower-is-better", "target-range"].includes(kpi.direction)) errors.push("Unsupported KPI direction.");
  if (!["sum", "average", "count", "latest", "percentage"].includes(kpi.aggregation)) errors.push("Unsupported KPI aggregation.");
  if (!Number.isFinite(kpi.target)) errors.push("KPI target must be finite.");
  if (!["daily", "weekly", "monthly", "quarterly"].includes(kpi.period)) errors.push("Unsupported KPI period.");
  if (!["manual-attested", "system-integration"].includes(kpi.source)) errors.push("Unsupported KPI source.");
  if (kpi.direction === "target-range" && (kpi.lowerBound === undefined || kpi.upperBound === undefined || !Number.isFinite(kpi.lowerBound) || !Number.isFinite(kpi.upperBound) || kpi.lowerBound > kpi.upperBound)) errors.push("Target-range KPI requires valid finite lower and upper bounds.");
  if (kpi.status === "published" && (!kpi.approvedBy || kpi.approvedBy === kpi.authoredBy || !date(kpi.approvedAt))) errors.push("Published KPI requires a timestamped approval by someone other than its author.");
  return errors;
}

export function validateKpiObservation(observation: KpiObservation): string[] {
  const errors: string[] = [];
  if (!id(observation.institutionId) || !id(observation.kpiId) || !id(observation.subjectEmployeeId)) errors.push("KPI observation scope is invalid.");
  if (!Number.isSafeInteger(observation.revision) || observation.revision < 1) errors.push("KPI observation revision must be positive.");
  if (!Number.isFinite(observation.value) || !date(observation.periodStart) || !date(observation.periodEnd) || Date.parse(observation.periodEnd) < Date.parse(observation.periodStart)) errors.push("KPI observation value or period is invalid.");
  if (!id(observation.sourceRef) || !id(observation.recordedBy) || !date(observation.recordedAt)) errors.push("KPI observation provenance is required.");
  if ((observation.attestedBy === undefined) !== (observation.attestedAt === undefined) || (observation.attestedAt !== undefined && !date(observation.attestedAt))) errors.push("KPI attestation actor and timestamp must be supplied together.");
  return errors;
}

const id = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][A-Za-z0-9._:-]{1,127}$/.test(v);
const date = (v: unknown): v is string => typeof v === "string" && Number.isFinite(Date.parse(v));
const unique = (values: string[]) => new Set(values).size === values.length;

export function validateSopDefinition(sop: SopDefinition): string[] {
  const errors: string[] = [];
  if (!id(sop.institutionId) || !id(sop.sopId)) errors.push("SOP institutionId and sopId are required.");
  if (!Number.isSafeInteger(sop.revision) || sop.revision < 1) errors.push("SOP revision must be positive.");
  if (!sop.title.trim() || !id(sop.departmentUnitId)) errors.push("SOP title and department scope are required.");
  if (!sop.applicableRoleProfileIds.length || !unique(sop.applicableRoleProfileIds) || sop.applicableRoleProfileIds.some(x => !id(x))) errors.push("SOP must target unique valid role profile IDs.");
  if (!["daily", "weekly", "monthly", "ad-hoc"].includes(sop.cadence)) errors.push("Unsupported SOP cadence.");
  try { new Intl.DateTimeFormat("en", { timeZone: sop.timeZone }).format(new Date()); } catch { errors.push("SOP timeZone must be a valid IANA time zone."); }
  if (sop.dueTimeLocal !== undefined && !/^([01]\d|2[0-3]):[0-5]\d$/.test(sop.dueTimeLocal)) errors.push("dueTimeLocal must use HH:mm.");
  if (sop.scheduleRule?.weekdays && (sop.cadence !== "weekly" || !sop.scheduleRule.weekdays.length || new Set(sop.scheduleRule.weekdays).size !== sop.scheduleRule.weekdays.length || sop.scheduleRule.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7))) errors.push("Weekly scheduleRule weekdays must be unique ISO weekdays from 1 to 7.");
  if (sop.scheduleRule?.dayOfMonth !== undefined && (sop.cadence !== "monthly" || !Number.isInteger(sop.scheduleRule.dayOfMonth) || sop.scheduleRule.dayOfMonth < 1 || sop.scheduleRule.dayOfMonth > 31)) errors.push("Monthly scheduleRule dayOfMonth must be between 1 and 31.");
  if (!sop.steps.length || sop.steps.length > 100) errors.push("SOP must contain between 1 and 100 steps.");
  const stepIds = sop.steps.map(s => s.id);
  if (!unique(stepIds) || sop.steps.some(s => !id(s.id) || !s.title.trim() || !s.instruction.trim())) errors.push("SOP steps need unique IDs, titles and instructions.");
  if (!date(sop.effectiveFrom) || (sop.effectiveUntil && (!date(sop.effectiveUntil) || Date.parse(sop.effectiveUntil) <= Date.parse(sop.effectiveFrom)))) errors.push("SOP effective dates are invalid.");
  if (sop.status === "published" && (!sop.approvedBy || sop.approvedBy === sop.authoredBy || !date(sop.approvedAt))) errors.push("Published SOP requires a timestamped approval by someone other than its author.");
  return errors;
}

export function createSopTaskOccurrence(input: {
  sop: SopDefinition; taskId: string; employeeId: string; supervisorId: string;
  scheduledFor: string; dueAt: string;
}): SopTaskOccurrence {
  const errors = validateSopDefinition(input.sop);
  if (errors.length) throw new Error("Invalid SOP: " + errors.join(" "));
  if (input.sop.status !== "published") throw new Error("Only a published SOP can create employee tasks.");
  if (!id(input.taskId) || !id(input.employeeId) || !id(input.supervisorId)) throw new Error("Task, employee and supervisor IDs are required.");
  if (input.employeeId === input.supervisorId) throw new Error("An employee cannot be their own SOP supervisor.");
  if (!date(input.scheduledFor) || !date(input.dueAt) || Date.parse(input.dueAt) < Date.parse(input.scheduledFor)) throw new Error("Task schedule and due date are invalid.");
  if (Date.parse(input.scheduledFor) < Date.parse(input.sop.effectiveFrom) || (input.sop.effectiveUntil && Date.parse(input.scheduledFor) >= Date.parse(input.sop.effectiveUntil))) throw new Error("Task occurrence is outside the SOP effective period.");
  return {
    institutionId: input.sop.institutionId, taskId: input.taskId, sopId: input.sop.sopId,
    sopRevision: input.sop.revision, employeeId: input.employeeId,
    departmentUnitId: input.sop.departmentUnitId, supervisorId: input.supervisorId,
    scheduledFor: input.scheduledFor, dueAt: input.dueAt,
    idempotencyKey: [input.sop.institutionId, input.sop.sopId, input.sop.revision, input.employeeId, input.scheduledFor].join(":"),
    state: "assigned", completedStepIds: [], evidenceRefs: [],
  };
}

export function submitSopTask(input: {
  task: SopTaskOccurrence; sop: SopDefinition; actorId: string;
  completedStepIds: string[]; evidenceRefs: string[]; note?: string; submittedAt: string;
}): SopTaskOccurrence {
  const { task, sop } = input;
  if (task.institutionId !== sop.institutionId || task.sopId !== sop.sopId || task.sopRevision !== sop.revision) throw new Error("Task and SOP revision scope mismatch.");
  if (input.actorId !== task.employeeId) throw new Error("Only the assigned employee may submit this SOP task.");
  if (!["assigned", "in-progress", "returned", "overdue"].includes(task.state)) throw new Error("Task is not in a submittable state.");
  const required = sop.steps.filter(s => s.required).map(s => s.id);
  if (required.some(stepId => !input.completedStepIds.includes(stepId))) throw new Error("All required SOP steps must be completed before submission.");
  if (input.completedStepIds.some(stepId => !sop.steps.some(s => s.id === stepId))) throw new Error("Submission contains an unknown SOP step.");
  if (sop.steps.some(s => s.evidenceRequired && input.completedStepIds.includes(s.id)) && !input.evidenceRefs.length) throw new Error("Evidence is required for one or more completed SOP steps.");
  if (!date(input.submittedAt) || input.evidenceRefs.some(ref => !id(ref))) throw new Error("Submission timestamp or evidence reference is invalid.");
  return { ...task, state: "submitted", completedStepIds: [...new Set(input.completedStepIds)], evidenceRefs: [...new Set(input.evidenceRefs)], employeeNote: input.note?.slice(0, 2000), submittedAt: input.submittedAt };
}

export function reviewSopTask(input: {
  task: SopTaskOccurrence; actorId: string; decision: "confirm" | "return";
  note?: string; reviewedAt: string;
}): SopTaskOccurrence {
  const { task } = input;
  if (task.state !== "submitted") throw new Error("Only submitted SOP tasks can be reviewed.");
  if (input.actorId !== task.supervisorId || input.actorId === task.employeeId) throw new Error("Only the assigned supervisor may review this task.");
  if (!date(input.reviewedAt)) throw new Error("Review timestamp is invalid.");
  if (input.decision === "return" && !input.note?.trim()) throw new Error("A return decision requires a reason.");
  return { ...task, state: input.decision === "confirm" ? "confirmed" : "returned", reviewedBy: input.actorId, reviewedAt: input.reviewedAt, reviewNote: input.note?.slice(0, 2000) };
}

export function assessKpi(definition: KpiDefinition, actual: number): KpiAssessment {
  const definitionErrors = validateKpiDefinition(definition);
  if (definitionErrors.length) throw new Error("Invalid KPI definition: " + definitionErrors.join(" "));
  if (definition.status !== "published") throw new Error("Only a published KPI can be assessed.");
  if (!Number.isFinite(actual) || !Number.isFinite(definition.target)) throw new Error("KPI values must be finite numbers.");
  if (definition.direction === "target-range") {
    if (definition.lowerBound === undefined || definition.upperBound === undefined || definition.lowerBound > definition.upperBound) throw new Error("Target-range KPI requires valid lower and upper bounds.");
    const within = actual >= definition.lowerBound && actual <= definition.upperBound;
    return { status: within ? "on-target" : "outside-range", target: definition.target, actual, variance: actual - definition.target, attainmentPercent: null };
  }
  const met = definition.direction === "higher-is-better" ? actual >= definition.target : actual <= definition.target;
  const ratio = definition.target === 0 ? null : (actual / definition.target) * 100;
  return { status: met ? (actual === definition.target ? "on-target" : "above-target") : "below-target", target: definition.target, actual, variance: actual - definition.target, attainmentPercent: ratio === null ? null : Math.round(ratio * 100) / 100 };
}
