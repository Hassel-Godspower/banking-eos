import { createHash } from "node:crypto";
import { createSopTaskOccurrence, validateSopDefinition, type SopDefinition, type SopTaskOccurrence } from "./sop-kpi.js";

export interface SopScheduleRule {
  /** ISO weekday numbers: Monday=1 ... Sunday=7. Defaults to Monday for weekly SOPs. */
  weekdays?: number[];
  /** Calendar day 1..31. Defaults to day 1 for monthly SOPs. */
  dayOfMonth?: number;
}
export interface WorkforceAssignee {
  institutionId: string;
  employeeId: string;
  departmentUnitId: string;
  roleProfileId: string;
  supervisorId: string;
  active: boolean;
}
export interface WorkforceScheduleSource {
  /** Must return only approved, effective SOPs in the requested institution. */
  listPublishedSops(input: { institutionId: string; from: string; through: string }): Promise<SopDefinition[]>;
  /**
   * Must resolve active employment, role membership and current supervisor scope
   * from authoritative customer records/BE-004. Never accept browser-supplied roster data.
   */
  listEligibleAssignees(input: {
    institutionId: string;
    departmentUnitId: string;
    roleProfileIds: string[];
    asOf: string;
  }): Promise<WorkforceAssignee[]>;
}
export interface SopOccurrenceStore {
  /** Must use a database transaction and UNIQUE(institution_id,idempotency_key) to be race-safe. */
  createIfAbsent(task: SopTaskOccurrence): Promise<"created" | "already-exists">;
}
export interface SchedulerRunResult {
  institutionId: string;
  datesEvaluated: number;
  eligibleAssignments: number;
  created: number;
  alreadyExisted: number;
  skippedByCadence: number;
}

type LocalParts = { year: number; month: number; day: number; hour: number; minute: number };
const dateKeyPattern = /^\d{4}-\d{2}-\d{2}$/;
const isoDate = (parts: LocalParts) => [parts.year, String(parts.month).padStart(2,"0"), String(parts.day).padStart(2,"0")].join("-");
const parseDateKey = (key: string) => {
  if (!dateKeyPattern.test(key)) throw new Error("Schedule window must resolve to valid calendar dates.");
  const [year, month, day] = key.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) throw new Error("Invalid calendar date.");
  return { year, month, day };
};
const addCalendarDays = (key: string, amount: number) => {
  const p = parseDateKey(key);
  const d = new Date(Date.UTC(p.year, p.month - 1, p.day + amount));
  return isoDate({ year:d.getUTCFullYear(), month:d.getUTCMonth()+1, day:d.getUTCDate(), hour:0, minute:0 });
};
const localPartsAt = (instant: Date, timeZone: string): LocalParts => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, year:"numeric", month:"2-digit", day:"2-digit",
    hour:"2-digit", minute:"2-digit", hourCycle:"h23",
  }).formatToParts(instant);
  const value = (type: string) => Number(parts.find(x => x.type === type)?.value);
  return { year:value("year"), month:value("month"), day:value("day"), hour:value("hour"), minute:value("minute") };
};
function localDateTimeToUtc(key: string, time: string, timeZone: string): string {
  const date = parseDateKey(key);
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) throw new Error("Local schedule time must use HH:mm.");
  const hour = Number(match[1]), minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new Error("Local schedule time is invalid.");
  const target = Date.UTC(date.year, date.month - 1, date.day, hour, minute);
  let guess = target;
  for (let i = 0; i < 6; i++) {
    const actual = localPartsAt(new Date(guess), timeZone);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    const delta = target - represented;
    if (delta === 0) return new Date(guess).toISOString();
    guess += delta;
  }
  // Fall back to a bounded exact search for unusual historical timezone transitions.
  for (let offset = -240; offset <= 240; offset++) {
    const candidate = target + offset * 60_000;
    const actual = localPartsAt(new Date(candidate), timeZone);
    if (actual.year===date.year && actual.month===date.month && actual.day===date.day && actual.hour===hour && actual.minute===minute) return new Date(candidate).toISOString();
  }
  throw new Error("The configured local schedule time does not exist in this time zone because of a clock transition.");
}
function localDateAt(instant: string, timeZone: string): string {
  return isoDate(localPartsAt(new Date(instant), timeZone));
}
function weekday(key: string): number {
  const p = parseDateKey(key);
  const day = new Date(Date.UTC(p.year,p.month-1,p.day)).getUTCDay();
  return day === 0 ? 7 : day;
}
function isDueOn(sop: SopDefinition, key: string): boolean {
  if (sop.cadence === "daily") return true;
  if (sop.cadence === "weekly") {
    const configured = sop.scheduleRule?.weekdays ?? [1];
    return configured.includes(weekday(key));
  }
  if (sop.cadence === "monthly") {
    const configured = sop.scheduleRule?.dayOfMonth ?? 1;
    return parseDateKey(key).day === configured;
  }
  return false;
}
function taskIdFor(idempotencyKey: string): string {
  return "sop_" + createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 32);
}

export class DailySopScheduler {
  constructor(
    private readonly source: WorkforceScheduleSource,
    private readonly store: SopOccurrenceStore,
    private readonly maxWindowDays = 31,
  ) {
    if (!Number.isInteger(maxWindowDays) || maxWindowDays < 1 || maxWindowDays > 366) throw new Error("maxWindowDays must be between 1 and 366.");
  }

  async run(input: { institutionId: string; windowStart: string; windowEnd: string }): Promise<SchedulerRunResult> {
    if (!input.institutionId.trim() || !Number.isFinite(Date.parse(input.windowStart)) || !Number.isFinite(Date.parse(input.windowEnd))) throw new Error("Institution and valid schedule window timestamps are required.");
    if (Date.parse(input.windowEnd) < Date.parse(input.windowStart)) throw new Error("Schedule window end must not precede its start.");
    const sops = await this.source.listPublishedSops({ institutionId:input.institutionId, from:input.windowStart, through:input.windowEnd });
    const result: SchedulerRunResult = { institutionId:input.institutionId, datesEvaluated:0, eligibleAssignments:0, created:0, alreadyExisted:0, skippedByCadence:0 };
    for (const sop of sops) {
      if (sop.institutionId !== input.institutionId) throw new Error("Schedule source returned an SOP outside the requested institution.");
      const errors = validateSopDefinition(sop);
      if (errors.length || sop.status !== "published") throw new Error("Schedule source returned an invalid or unpublished SOP.");
      const from = localDateAt(input.windowStart, sop.timeZone);
      const through = localDateAt(input.windowEnd, sop.timeZone);
      const days = Math.round((Date.parse(through+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86_400_000)+1;
      if (days > this.maxWindowDays) throw new Error("Schedule window exceeds the configured maximum of "+this.maxWindowDays+" calendar days.");
      for (let offset=0; offset<days; offset++) {
        const key=addCalendarDays(from,offset);
        const dueAt=localDateTimeToUtc(key,sop.dueTimeLocal ?? "23:59",sop.timeZone);
        const scheduledFor=localDateTimeToUtc(key,"00:00",sop.timeZone);
        const windowStart=Date.parse(input.windowStart), windowEnd=Date.parse(input.windowEnd);
        if (Date.parse(dueAt)<windowStart || Date.parse(dueAt)>windowEnd) continue;
        result.datesEvaluated++;
        if (!isDueOn(sop,key)) { result.skippedByCadence++; continue; }
        if (Date.parse(scheduledFor)<Date.parse(sop.effectiveFrom) ||
            (sop.effectiveUntil && Date.parse(scheduledFor)>=Date.parse(sop.effectiveUntil))) continue;
        // Resolve roster as-of each occurrence date so transfers, exits and supervisor changes
        // during a multi-day scheduling window are not frozen to its first day.
        const roster = await this.source.listEligibleAssignees({
          institutionId:input.institutionId, departmentUnitId:sop.departmentUnitId,
          roleProfileIds:sop.applicableRoleProfileIds, asOf:scheduledFor,
        });
        const seenEmployees = new Set<string>();
        for (const person of roster) {
          if (person.institutionId !== input.institutionId || person.departmentUnitId !== sop.departmentUnitId ||
              !sop.applicableRoleProfileIds.includes(person.roleProfileId) || !person.active ||
              !person.employeeId || !person.supervisorId || person.employeeId === person.supervisorId ||
              seenEmployees.has(person.employeeId)) {
            throw new Error("Roster adapter returned an inactive, duplicate, out-of-scope or self-supervised workforce assignment.");
          }
          seenEmployees.add(person.employeeId);
          result.eligibleAssignments++;
          const occurrence=createSopTaskOccurrence({
            sop, taskId:"pending", employeeId:person.employeeId, supervisorId:person.supervisorId,
            scheduledFor, dueAt,
          });
          const task={...occurrence,taskId:taskIdFor(occurrence.idempotencyKey)};
          const saved=await this.store.createIfAbsent(task);
          if(saved==="created") result.created++; else result.alreadyExisted++;
        }
      }
    }
    return result;
  }
}
