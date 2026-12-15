import { sameLocalDay } from "./format";
import { DEFAULT_SETTINGS, type Point, type PointUpdate, type Settings } from "./types";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// When a point was last prayed. A never-prayed point counts as one full cadence ago, so it is due now.
// A new update (not yet prayed for) also makes the point due: it counts as prayed one cadence before the update.
// The real date (lastPrayedAt) does not change, so the screens still show when you really prayed.
export function lastPrayed(p: Point): number {
  const real = p.lastPrayedAt ?? p.createdAt - p.cadenceDays * DAY;
  if (p.lastUpdateAt && p.lastUpdateAt > (p.lastPrayedAt ?? 0)) return Math.min(real, p.lastUpdateAt - p.cadenceDays * DAY);
  return real;
}

export function isEligible(p: Point): boolean {
  return p.status === "active";
}

// Urgent until a date, or until the user removes it.
export function isUrgent(p: Point, now: number): boolean {
  return !!p.urgentNoEnd || (!!p.urgentUntil && p.urgentUntil > now);
}

// How overdue a point is. 1.0 means "exactly due". Not capped.
export function rawRatio(p: Point, now: number): number {
  const sinceHours = Math.max(0, now - lastPrayed(p)) / HOUR;
  return sinceHours / (p.cadenceDays * 24);
}

// Urgent points get no boost here: they show once a day with the first cards (see dayStart).
export function score(p: Point, now: number, s: Settings): number {
  return Math.min(rawRatio(p, now), s.ratioCap);
}

// Oldest first. Ties go to the smaller id, so the order is stable.
function byOldest(a: Point, b: Point): number {
  return lastPrayed(a) - lastPrayed(b) || a.id.localeCompare(b.id);
}

// When a point is next due (last prayed + goal gap).
export function nextDue(p: Point): number {
  return lastPrayed(p) + p.cadenceDays * DAY;
}

// Due or overdue: the goal gap has passed.
export function isDue(p: Point, now: number): boolean {
  return rawRatio(p, now) >= 1;
}

// Today's first cards, set once when the day starts:
//   1. Guaranteed daily points not yet prayed today (oldest first by creation).
//   2. Urgent points not yet prayed today (oldest last-prayed date first). While urgent, a point is a daily point.
//   3. Wild cards: due points prayed longest ago (neglectSlots of them).
//   4. Hard limit: points not prayed for maxGapDays or more, not already picked (oldest first).
export function dayStart(points: Point[], s: Settings, now: number): string[] {
  const notPrayedToday = (p: Point) => !(p.lastPrayedAt && sameLocalDay(p.lastPrayedAt, now));
  const dailies = points
    .filter((p) => p.daily && isEligible(p) && notPrayedToday(p))
    .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  const urgent = points.filter((p) => !p.daily && isEligible(p) && isUrgent(p, now) && notPrayedToday(p)).sort(byOldest);
  const rotation = points.filter((p) => inRotation(p, now));
  const wild = rotation
    .filter((p) => isDue(p, now))
    .sort(byOldest)
    .slice(0, Math.max(0, s.neglectSlots));
  const taken = new Set(wild.map((p) => p.id));
  const forced = rotation
    .filter((p) => !taken.has(p.id) && now - lastPrayed(p) >= s.maxGapDays * DAY)
    .sort(byOldest);
  return [...dailies, ...urgent, ...wild, ...forced].map((p) => p.id);
}

// Points that take turns one at a time. Daily and urgent points are not in the rotation.
// A seed or gift point (followUpFrom) is not either: it comes up only on its follow-up schedule.
function inRotation(p: Point, now: number): boolean {
  return !p.daily && isEligible(p) && !isUrgent(p, now) && p.followUpFrom === undefined;
}

// ---- Follow-up schedule: praise after an answer, seeds sown, gifts ----

// The same day of the month, n months later (Jan 31 + 1 month = the last day of February).
export function addMonths(ms: number, n: number): number {
  const d = new Date(ms);
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return d.getTime();
}

// The date of one step ("2w" or "3m", see parseSteps): weeks by days, months by the calendar.
export function addStep(ms: number, step: string): number {
  const n = parseInt(step);
  if (!step.endsWith("w")) return addMonths(ms, n);
  const d = new Date(ms);
  d.setDate(d.getDate() + 7 * n);
  return d.getTime();
}

// Step dates: the start of the day of each step after `from`, soonest first.
function stepDates(from: number, s: Settings): { step: string; at: number }[] {
  return (s.followUpSteps ?? DEFAULT_SETTINGS.followUpSteps)
    .map((step) => ({ step, at: new Date(addStep(from, step)).setHours(0, 0, 0, 0) }))
    .sort((a, b) => a.at - b.at);
}

// The newest step that has come and was not prayed yet (missed steps do not pile up).
function dueStep(from: number, doneAt: number | undefined, s: Settings, now: number): string | undefined {
  const after = Math.max(from, doneAt ?? 0);
  return stepDates(from, s).filter((d) => d.at <= now && d.at > after).pop()?.step;
}

// The next step date that is not done yet (it can be today or earlier, if it is due). Undefined after the last step.
export function nextFollowUp(from: number, doneAt: number | undefined, s: Settings): number | undefined {
  const after = Math.max(from, doneAt ?? 0);
  return stepDates(from, s).find((d) => d.at > after)?.at;
}

// The start of a point's own schedule: the answer date, or the seed or gift start date.
export function followUpStart(p: Point): number | undefined {
  if (p.status === "answered") return p.answeredAt;
  return p.status === "active" ? p.followUpFrom : undefined;
}

export interface FollowUp {
  step: string; // which step, for example "2w" or "3m"
  kind: "answered" | "schedule" | "update";
  update?: PointUpdate; // for kind "update": the answered update
}

// Follow-ups due now for this point: its own schedule, and one for each answered update.
export function followUpsDue(p: Point, answered: PointUpdate[], s: Settings, now: number): FollowUp[] {
  if (p.status === "archived") return [];
  const out: FollowUp[] = [];
  const from = followUpStart(p);
  const m = from !== undefined ? dueStep(from, p.followUpDoneAt, s, now) : undefined;
  if (m !== undefined) out.push({ step: m, kind: p.status === "answered" ? "answered" : "schedule" });
  for (const u of answered) {
    if (u.pointId !== p.id || !u.answeredAt) continue;
    const um = dueStep(u.answeredAt, u.followUpDoneAt, s, now);
    if (um !== undefined) out.push({ step: um, kind: "update", update: u });
  }
  return out;
}

// What has happened in the current round (a round = every non-daily point once).
export interface Round {
  shown: string[]; // ids shown in this round, in order (a point can appear twice if it was postponed)
  later: string[]; // ids postponed with "Later" in this round, in the order they were postponed
}

// The next card after the day-start cards. Guaranteed daily points and urgent points are never picked here.
//   a. Due or overdue points not yet shown in this round, by score (highest first).
//      A due follow-up (see followUpsDue) also makes a point due here, with score 1 (just due), even if it is
//      answered or a seed point. `answered` = all answered updates.
//   b. Points postponed with "Later" in this round that have not come back yet (first postponed first).
//      Each comes back once per round. A second "Later" waits for the next round.
//   c. Not-yet-due points not yet shown in this round, by next due date (soonest first).
// The card just shown is never picked again right away if another card is available
// (so "Later" never brings the same card straight back).
// Returns "newRound" when every point has had its turn, and undefined when there are no points at all.
export function nextCard(points: Point[], s: Settings, now: number, round: Round, answered: PointUpdate[] = []): string | "newRound" | undefined {
  const praise = new Set(points.filter((p) => !p.daily && !isUrgent(p, now) && followUpsDue(p, answered, s, now).length).map((p) => p.id));
  const pool = points.filter((p) => inRotation(p, now) || praise.has(p.id));
  if (pool.length === 0) return undefined;
  const shown = new Set(round.shown);
  const fresh = pool.filter((p) => !shown.has(p.id));

  const rank = (p: Point) => (inRotation(p, now) ? Math.max(score(p, now, s), praise.has(p.id) ? 1 : 0) : 1);
  const due = fresh
    .filter((p) => praise.has(p.id) || (inRotation(p, now) && isDue(p, now)))
    .sort((a, b) => rank(b) - rank(a) || byOldest(a, b));
  const ids = new Set(pool.map((p) => p.id));
  const timesShown = (id: string) => round.shown.filter((x) => x === id).length;
  const back = round.later.filter((id, i) => ids.has(id) && round.later.indexOf(id) === i && timesShown(id) === 1);
  const notDue = fresh
    .filter((p) => !due.includes(p))
    .sort((a, b) => nextDue(a) - nextDue(b) || a.id.localeCompare(b.id));

  const order = [...due.map((p) => p.id), ...back, ...notDue.map((p) => p.id)];
  if (order.length === 0) return "newRound";
  const last = round.shown[round.shown.length - 1];
  return order.find((id) => id !== last) ?? order[0];
}
