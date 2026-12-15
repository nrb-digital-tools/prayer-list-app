// Today's list of cards, step by step. No screen code here, so it is easy to test.
import type { SessionSnapshot } from "./db";
import { dayStart, isUrgent, nextCard, type Round } from "./scoring";
import type { Point, PointUpdate, Settings } from "./types";

// A new day: daily points, wild cards, and hard-limit points first.
export function newDay(points: Point[], s: Settings, now: number): SessionSnapshot {
  return { version: 2, startedAt: now, cards: dayStart(points, s, now).map((id) => ({ id })), roundStart: 0 };
}

// Guaranteed daily points and urgent points added after the day started (or edited to daily or urgent)
// are added before the next card, if they are not in today's list yet and not prayed today.
export function addMissingDailies(snap: SessionSnapshot, points: Point[], now: number): SessionSnapshot {
  const inList = new Set(snap.cards.map((c) => c.id));
  const missing = dayStart(points.filter((p) => p.daily || isUrgent(p, now)), { neglectSlots: 0, maxGapDays: Infinity } as Settings, now).filter(
    (id) => !inList.has(id),
  );
  if (!missing.length) return snap;
  const firstOpen = snap.cards.findIndex((c) => !c.result);
  const at = firstOpen === -1 ? snap.cards.length : firstOpen;
  const cards = [...snap.cards.slice(0, at), ...missing.map((id) => ({ id })), ...snap.cards.slice(at)];
  return { ...snap, cards, roundStart: snap.roundStart > at ? snap.roundStart + missing.length : snap.roundStart };
}

// The ids shown and postponed in the current round.
export function roundOf(snap: SessionSnapshot): Round {
  const cards = snap.cards.slice(snap.roundStart);
  return { shown: cards.map((c) => c.id), later: cards.filter((c) => c.result === "later").map((c) => c.id) };
}

// Index of the card on screen: the first card with no result whose point is still active. -1 if none.
export function currentIndex(snap: SessionSnapshot, isActive: (id: string) => boolean): number {
  return snap.cards.findIndex((c) => !c.result && isActive(c.id));
}

// Add the next card. Starts a new round when every point has had its turn.
// Returns the same snapshot when there is nothing to add (no non-daily points).
export function addNext(snap: SessionSnapshot, points: Point[], s: Settings, now: number, answered: PointUpdate[] = []): SessionSnapshot {
  let next = nextCard(points, s, now, roundOf(snap), answered);
  let roundStart = snap.roundStart;
  if (next === "newRound") {
    roundStart = snap.cards.length;
    next = nextCard(points, s, now, { shown: [], later: [] }, answered);
  }
  if (!next || next === "newRound") return snap;
  return { ...snap, roundStart, cards: [...snap.cards, { id: next }] };
}

// Save what you did with the card at index i.
export function record(snap: SessionSnapshot, i: number, result: "prayed" | "later"): SessionSnapshot {
  return { ...snap, cards: snap.cards.map((c, j) => (j === i ? { ...c, result } : c)) };
}

export function targetReached(minutes: number, s: Settings): boolean {
  return minutes >= s.targetMinutes;
}

// ---- Prayer timer (Start / Pause) ----

// One card counts at most this much, so a timer left running cannot add hours by mistake.
export const MAX_CARD_SECONDS = 30 * 60;

// The timer fields. The Pray screen keeps them in its session; Pray through list keeps its own.
export type TimerState = Pick<SessionSnapshot, "cardMs" | "timerSince">;

// Seconds counted for the card on screen (capped).
export function cardSeconds(snap: TimerState, now: number): number {
  const ms = (snap.cardMs ?? 0) + (snap.timerSince !== undefined ? Math.max(0, now - snap.timerSince) : 0);
  return Math.min(Math.round(ms / 1000), MAX_CARD_SECONDS);
}

export function startTimer<T extends TimerState>(snap: T, now: number): T {
  return snap.timerSince !== undefined ? snap : { ...snap, timerSince: now };
}

export function pauseTimer<T extends TimerState>(snap: T, now: number): T {
  if (snap.timerSince === undefined) return snap;
  return { ...snap, timerSince: undefined, cardMs: (snap.cardMs ?? 0) + Math.max(0, now - snap.timerSince) };
}

// A new card starts at 0. A running timer keeps running for it; a paused one stays paused.
export function resetCardTime<T extends TimerState>(snap: T, now: number): T {
  return { ...snap, cardMs: 0, timerSince: snap.timerSince !== undefined ? now : undefined };
}

// ---- Previous card ----

// The nearest card before index `from` that has a result and whose point is still active. -1 if none.
export function previousIndex(snap: SessionSnapshot, from: number, isActive: (id: string) => boolean): number {
  for (let i = from - 1; i >= 0; i--) if (snap.cards[i].result && isActive(snap.cards[i].id)) return i;
  return -1;
}

// Time on the card on screen so far, not capped.
function msSoFar(snap: SessionSnapshot, now: number): number {
  return (snap.cardMs ?? 0) + (snap.timerSince !== undefined ? Math.max(0, now - snap.timerSince) : 0);
}

// Show the earlier card at index `to`. On the first step back, keep the time of the card you left.
// The earlier card starts at 0. A running timer keeps running; a paused one stays paused.
export function goBack(snap: SessionSnapshot, to: number, now: number): SessionSnapshot {
  const stashMs = snap.backTo === undefined ? msSoFar(snap, now) : snap.stashMs;
  return { ...snap, backTo: to, stashMs, cardMs: 0, timerSince: snap.timerSince !== undefined ? now : undefined };
}

// Back to the card you left, with its time. Time on the earlier card is dropped here (Prayed saves it first).
export function returnToCurrent(snap: SessionSnapshot, now: number): SessionSnapshot {
  return { ...snap, backTo: undefined, stashMs: undefined, cardMs: snap.stashMs ?? 0, timerSince: snap.timerSince !== undefined ? now : undefined };
}

// ---- Away with the timer running (ask when you come back) ----

// Ask only when the app was away (in the background or closed) for longer than this.
export const AWAY_ASK_MS = 10 * 60_000;

// The app went to the background. Remember when, if the timer runs (the first time counts).
export function markHidden(snap: SessionSnapshot, now: number): SessionSnapshot {
  if (snap.timerSince === undefined || snap.hiddenAt !== undefined) return snap;
  return { ...snap, hiddenAt: now };
}

// The app is back. A short time away is simply kept. A long one is saved in `away`, so the screen can ask.
export function markBack(snap: SessionSnapshot, now: number): SessionSnapshot {
  if (snap.hiddenAt === undefined) return snap;
  const away = Math.max(0, now - snap.hiddenAt);
  if (snap.timerSince === undefined || away <= AWAY_ASK_MS) return { ...snap, hiddenAt: undefined };
  return { ...snap, hiddenAt: undefined, away };
}

// Your answer: keep `keepMs` of the time away (all of it, none, or some). The rest comes off the card on screen.
export function resolveAway(snap: SessionSnapshot, now: number, keepMs: number): SessionSnapshot {
  const away = snap.away ?? 0;
  const drop = away - Math.min(Math.max(0, keepMs), away);
  return {
    ...snap,
    away: undefined,
    cardMs: Math.max(0, msSoFar(snap, now) - drop),
    timerSince: snap.timerSince !== undefined ? now : undefined,
  };
}
