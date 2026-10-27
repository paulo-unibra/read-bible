import type { ReadingPlan, ReadingPlanDay } from "../types";

export function getReadingPlanLateDays(
  plan: ReadingPlan,
  days: ReadingPlanDay[],
  now = new Date(),
): number {
  if (plan.isCompleted) return 0;

  // Compare calendar dates, preserving the plan's date without UTC shifts.
  const [year, month, day] = plan.startDate.split("T")[0].split("-").map(Number);
  const start = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (!Number.isFinite(start)) return 0;

  // Today's reading remains on time until the next calendar day.
  const dueDays = Math.min(plan.totalDays, Math.max(0, (today - start) / 86400000));
  const uniqueDays = new Map(days.map((reading) => [reading.dayNumber, reading]));
  const pendingDueDays = [...uniqueDays.values()].filter(
    (reading) => reading.dayNumber <= dueDays && !reading.isCompleted,
  ).length;
  // Readings completed ahead of schedule do not cancel older pending days.
  const completedAhead = [...uniqueDays.values()].filter(
    (reading) => reading.dayNumber > dueDays && reading.isCompleted,
  ).length;
  return Math.min(dueDays, Math.max(0, dueDays - plan.completedDays + completedAhead, pendingDueDays));
}

export function isReadingPlanLate(
  plan: ReadingPlan,
  days: ReadingPlanDay[],
  now = new Date(),
): boolean {
  return getReadingPlanLateDays(plan, days, now) > 0;
}

export type ReadingStatus =
  | { kind: "late"; lateDays: number }
  | { kind: "completed" }
  | { kind: "pending" }
  | { kind: "onTime" };

// Day number of the plan that matches today's calendar date (the start date is day 1).
// It may be <= 0 for a plan that has not started yet.
export function getCurrentPlanDay(plan: ReadingPlan, now = new Date()): number {
  const [year, month, day] = plan.startDate.split("T")[0].split("-").map(Number);
  const start = Date.UTC(year, month - 1, day);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  if (!Number.isFinite(start)) return 1;
  return Math.round((today - start) / 86400000) + 1;
}

// Status shown on the "Leitura de Hoje" card. `reading` is the card's reading, that is,
// the oldest unread day. Precedence: late > completed > pending > on time.
//  - late: a day before today is still unread.
//  - pending: the card shows today's reading (or an older one) and it is not read yet.
//  - onTime: today's reading was already read, so the card shows a future day.
export function getReadingStatus(
  plan: ReadingPlan,
  days: ReadingPlanDay[],
  reading: Pick<ReadingPlanDay, "isCompleted" | "dayNumber">,
  now = new Date(),
): ReadingStatus {
  const lateDays = getReadingPlanLateDays(plan, days, now);
  if (lateDays > 0) return { kind: "late", lateDays };
  if (reading.isCompleted) return { kind: "completed" };
  return reading.dayNumber <= getCurrentPlanDay(plan, now)
    ? { kind: "pending" }
    : { kind: "onTime" };
}
