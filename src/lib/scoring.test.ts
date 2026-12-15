import { describe, expect, it } from "vitest";
import { addMonths, dayStart, followUpsDue, isDue, lastPrayed, nextCard, nextDue, nextFollowUp, rawRatio, score, type Round } from "./scoring";
import { addMissingDailies, addNext, AWAY_ASK_MS, cardSeconds, currentIndex, goBack, markBack, markHidden, resolveAway, MAX_CARD_SECONDS, newDay, pauseTimer, previousIndex, record, resetCardTime, returnToCurrent, roundOf, startTimer, targetReached } from "./session";
import { minutesToday } from "./stats";
import { followUpLabel, parseSteps, stepsText } from "./format";
import { DEFAULT_SETTINGS, type Point, type PointUpdate, type Settings } from "./types";
import type { SessionSnapshot } from "./db";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;

let n = 0;
function pt(over: Partial<Point> & { daysAgo?: number }): Point {
  const { daysAgo = 0, ...rest } = over;
  const id = rest.id ?? `p${++n}`;
  return {
    id,
    title: id,
    cadenceDays: 7,
    status: "active",
    createdAt: NOW - 1000 * DAY,
    updatedAt: NOW,
    lastPrayedAt: NOW - daysAgo * DAY,
    ...rest,
  };
}

const S: Settings = { ...DEFAULT_SETTINGS, neglectSlots: 1 };
const R0: Round = { shown: [], later: [] };

describe("ratio and score", () => {
  it("is 1.0 when a point is exactly due", () => {
    expect(rawRatio(pt({ daysAgo: 7 }), NOW)).toBeCloseTo(1);
  });
  it("is 0 right after praying", () => {
    expect(score(pt({ daysAgo: 0 }), NOW, S)).toBe(0);
  });
  it("grows with time (aging)", () => {
    const p = pt({ daysAgo: 7 });
    expect(score(p, NOW + 7 * DAY, S)).toBeGreaterThan(score(p, NOW, S));
  });
  it("caps the ratio", () => {
    const p = pt({ cadenceDays: 1, daysAgo: 500 });
    expect(score(p, NOW, S)).toBe(S.ratioCap);
  });
  it("has no urgent boost (urgent points are picked like daily points instead)", () => {
    const p = pt({ daysAgo: 0, urgentNoEnd: true });
    expect(score(p, NOW, S)).toBe(0);
  });
  it("ignores old priority values (priority was removed)", () => {
    expect(score(pt({ daysAgo: 7, priority: 3 }), NOW, S)).toBeCloseTo(score(pt({ daysAgo: 7, priority: 1 }), NOW, S));
  });
});

describe("never-prayed points", () => {
  it("are due right away (ratio 1.0)", () => {
    const p = pt({ id: "new", cadenceDays: 7, createdAt: NOW, lastPrayedAt: undefined });
    expect(rawRatio(p, NOW)).toBeCloseTo(1);
    expect(isDue(p, NOW)).toBe(true);
  });
  it("come before points that were just prayed for", () => {
    const fresh = [1, 2, 3].map((i) => pt({ id: `f${i}`, daysAgo: 0 }));
    const brandNew = pt({ id: "new", createdAt: NOW, lastPrayedAt: undefined });
    expect(nextCard([...fresh, brandNew], S, NOW, R0)).toBe("new");
  });
});

describe("a new update makes the point due", () => {
  it("counts the point as prayed one goal gap before the update", () => {
    // monthly point prayed a week ago, update added today: due now, as if prayed a month ago
    const p = pt({ id: "m", cadenceDays: 30, daysAgo: 7, lastUpdateAt: NOW });
    expect(lastPrayed(p)).toBe(NOW - 30 * DAY);
    expect(isDue(p, NOW)).toBe(true);
    expect(rawRatio(p, NOW)).toBeCloseTo(1);
  });
  it("does not make an overdue point less overdue", () => {
    const p = pt({ cadenceDays: 7, daysAgo: 20, lastUpdateAt: NOW });
    expect(lastPrayed(p)).toBe(NOW - 20 * DAY);
  });
  it("stops counting once the point is prayed after the update", () => {
    const p = pt({ cadenceDays: 30, lastPrayedAt: NOW - 1000, lastUpdateAt: NOW - 2000 });
    expect(lastPrayed(p)).toBe(NOW - 1000);
    expect(isDue(p, NOW)).toBe(false);
  });
});

describe("dayStart (first cards of the day)", () => {
  it("puts daily points first, then wild cards, then hard-limit points", () => {
    const d = pt({ id: "d", daily: true, daysAgo: 1 });
    const due = pt({ id: "due", daysAgo: 10 });
    const old = pt({ id: "old", cadenceDays: 365, daysAgo: 70 }); // not due, but past the 60-day hard limit
    const fresh = pt({ id: "fresh", daysAgo: 1 });
    expect(dayStart([fresh, old, due, d], S, NOW)).toEqual(["d", "due", "old"]);
  });
  it("wild cards take only due points, oldest last-prayed date first", () => {
    const yearly = pt({ id: "yearly", cadenceDays: 365, daysAgo: 50 }); // oldest date, but not due
    const a = pt({ id: "a", daysAgo: 20 });
    const b = pt({ id: "b", daysAgo: 30 });
    const c = pt({ id: "c", daysAgo: 8 });
    expect(dayStart([yearly, a, b, c], { ...S, neglectSlots: 2 }, NOW)).toEqual(["b", "a"]);
  });
  it("has no wild cards when nothing is due", () => {
    expect(dayStart([pt({ id: "a", daysAgo: 1 })], { ...S, neglectSlots: 2 }, NOW)).toEqual([]);
  });
  it("leaves out daily points prayed today, and answered or archived points", () => {
    const d = pt({ id: "d", daily: true, lastPrayedAt: NOW - 1000 });
    const ans = pt({ id: "ans", status: "answered", daysAgo: 99 });
    const arc = pt({ id: "arc", status: "archived", daysAgo: 99 });
    expect(dayStart([d, ans, arc], S, NOW)).toEqual([]);
  });
  it("brings a daily point back the next day, whatever its cadence", () => {
    const d = pt({ id: "d", daily: true, cadenceDays: 365, daysAgo: 1 });
    expect(dayStart([d], S, NOW)).toEqual(["d"]);
  });
  it("puts urgent points right after the daily points, before wild cards", () => {
    const d = pt({ id: "d", daily: true, daysAgo: 1 });
    const due = pt({ id: "due", daysAgo: 10 });
    const u1 = pt({ id: "u1", daysAgo: 1, urgentNoEnd: true }); // urgent, not due
    const u2 = pt({ id: "u2", daysAgo: 3, urgentUntil: NOW + DAY });
    expect(dayStart([due, u1, d, u2], S, NOW)).toEqual(["d", "u2", "u1", "due"]);
  });
  it("leaves out urgent points prayed today, and points whose urgent time has ended", () => {
    const prayed = pt({ id: "prayed", lastPrayedAt: NOW - 1000, urgentNoEnd: true });
    const ended = pt({ id: "ended", daysAgo: 1, urgentUntil: NOW - 1000 });
    expect(dayStart([prayed, ended], S, NOW)).toEqual([]);
  });
  it("does not use an urgent point as a wild card or a hard-limit point too", () => {
    const u = pt({ id: "u", cadenceDays: 365, daysAgo: 70, urgentNoEnd: true });
    expect(dayStart([u], { ...S, neglectSlots: 2 }, NOW)).toEqual(["u"]);
  });
  it("ignores old snooze dates (snooze was removed)", () => {
    const p = pt({ id: "snz", daysAgo: 99, snoozedUntil: NOW + DAY });
    expect(dayStart([p], S, NOW)).toContain("snz");
  });
});

describe("nextCard (one card at a time)", () => {
  it("picks due points by score, then not-yet-due points by next due date", () => {
    const weeklyLate = pt({ id: "wl", cadenceDays: 7, daysAgo: 14 }); // ratio 2
    const monthlyLate = pt({ id: "ml", cadenceDays: 30, daysAgo: 45 }); // ratio 1.5
    const soon = pt({ id: "soon", cadenceDays: 7, daysAgo: 6 }); // due in 1 day
    const later = pt({ id: "later", cadenceDays: 30, daysAgo: 25 }); // due in 5 days
    const pts = [later, soon, monthlyLate, weeklyLate];
    const order: string[] = [];
    const round: Round = { shown: [], later: [] };
    for (let i = 0; i < 4; i++) {
      const id = nextCard(pts, S, NOW, round) as string;
      order.push(id);
      round.shown.push(id);
    }
    expect(order).toEqual(["wl", "ml", "soon", "later"]);
  });
  it("never picks an urgent point (it shows once a day with the first cards, like a daily point)", () => {
    const due = pt({ id: "due", daysAgo: 8 });
    const urgent = pt({ id: "urgent", daysAgo: 30, urgentNoEnd: true });
    expect(nextCard([due, urgent], S, NOW, R0)).toBe("due");
    expect(nextCard([urgent], S, NOW, R0)).toBeUndefined();
  });
  it("picks a point again when its urgent time has ended", () => {
    const p = pt({ id: "p", daysAgo: 8, urgentUntil: NOW - 1000 });
    expect(nextCard([p], S, NOW, R0)).toBe("p");
  });
  it("brings a Later point back after the due points, before not-yet-due points", () => {
    const a = pt({ id: "a", daysAgo: 20 });
    const b = pt({ id: "b", daysAgo: 10 });
    const notDue = pt({ id: "nd", daysAgo: 1 });
    const pts = [a, b, notDue];
    // "a" was shown and postponed. "b" (due) comes first, then "a" again, then the not-due point.
    expect(nextCard(pts, S, NOW, { shown: ["a"], later: ["a"] })).toBe("b");
    expect(nextCard(pts, S, NOW, { shown: ["a", "b"], later: ["a"] })).toBe("a");
    expect(nextCard(pts, S, NOW, { shown: ["a", "b", "a"], later: ["a"] })).toBe("nd");
  });
  it("never brings the card just postponed straight back when another card is available", () => {
    const a = pt({ id: "a", daysAgo: 1 }); // not due
    const b = pt({ id: "b", daysAgo: 2 }); // not due
    // "a" was just postponed and nothing is due: show "b" first, then "a" comes back
    expect(nextCard([a, b], S, NOW, { shown: ["a"], later: ["a"] })).toBe("b");
    expect(nextCard([a, b], S, NOW, { shown: ["a", "b"], later: ["a"] })).toBe("a");
    // with only one point, it does come back (there is nothing else)
    expect(nextCard([a], S, NOW, { shown: ["a"], later: ["a"] })).toBe("a");
  });
  it("a second Later waits for the next round", () => {
    const a = pt({ id: "a", daysAgo: 20 });
    expect(nextCard([a], S, NOW, { shown: ["a", "a"], later: ["a", "a"] })).toBe("newRound");
  });
  it("says newRound when every point has had its turn, and undefined when there are no points", () => {
    const a = pt({ id: "a", daysAgo: 1 });
    expect(nextCard([a], S, NOW, { shown: ["a"], later: [] })).toBe("newRound");
    expect(nextCard([], S, NOW, R0)).toBeUndefined();
  });
  it("never picks guaranteed daily points", () => {
    const d = pt({ id: "d", daily: true, daysAgo: 99 });
    expect(nextCard([d], S, NOW, R0)).toBeUndefined();
    expect(nextCard([d, pt({ id: "o", daysAgo: 1 })], S, NOW, R0)).toBe("o");
  });
  it("next due date is last prayed plus the goal gap", () => {
    expect(nextDue(pt({ cadenceDays: 7, daysAgo: 2 }))).toBe(NOW + 5 * DAY);
  });
});

describe("session (today's cards)", () => {
  const active = () => true;
  it("goes through the day-start cards, then adds one at a time, then starts new rounds", () => {
    const d = pt({ id: "d", daily: true, daysAgo: 1 });
    const a = pt({ id: "a", daysAgo: 10 });
    const b = pt({ id: "b", daysAgo: 1 });
    const pts = [d, a, b];
    let s = newDay(pts, S, NOW);
    expect(s.cards.map((c) => c.id)).toEqual(["d", "a"]); // daily, then 1 wild card
    s = record(s, 0, "prayed");
    s = record(s, 1, "prayed");
    expect(currentIndex(s, active)).toBe(-1);
    s = addNext(s, pts, S, NOW);
    expect(s.cards[2].id).toBe("b");
    s = record(s, 2, "prayed");
    // every non-daily point has had a turn: a new round starts, without the daily point
    s = addNext(s, pts, S, NOW);
    expect(s.roundStart).toBe(3);
    expect(["a", "b"]).toContain(s.cards[3].id);
    expect(roundOf(s).shown).toEqual([s.cards[3].id]);
  });
  it("skips cards for points that are no longer active", () => {
    let s = newDay([pt({ id: "a", daysAgo: 10 })], S, NOW);
    expect(currentIndex(s, (id) => id !== "a")).toBe(-1);
    s = record(s, 0, "later");
    expect(roundOf(s).later).toEqual(["a"]);
  });
  it("adds a daily point created after the day started, before the next card", () => {
    const a = pt({ id: "a", daysAgo: 10 });
    let s = record(newDay([a], S, NOW), 0, "prayed");
    s = addNext(s, [a, pt({ id: "b", daysAgo: 1 })], S, NOW);
    const d = pt({ id: "d", daily: true, createdAt: NOW, lastPrayedAt: undefined });
    s = addMissingDailies(s, [a, d], NOW);
    expect(s.cards.map((c) => c.id)).toEqual(["a", "d", "b"]);
    expect(addMissingDailies(s, [a, d], NOW)).toBe(s); // not added twice
    // already prayed today: not added
    const prayedToday = { ...d, id: "d2", lastPrayedAt: NOW - 1000 };
    expect(addMissingDailies(s, [prayedToday], NOW)).toBe(s);
  });
  it("adds a point marked urgent after the day started, before the next card", () => {
    const a = pt({ id: "a", daysAgo: 10 });
    const b = pt({ id: "b", daysAgo: 1 });
    let s = record(newDay([a, b], S, NOW), 0, "prayed");
    s = addNext(s, [a, b], S, NOW);
    expect(s.cards.map((c) => c.id)).toEqual(["a", "b"]);
    const c = pt({ id: "c", daysAgo: 2, urgentNoEnd: true });
    s = addMissingDailies(s, [a, b, c], NOW);
    expect(s.cards.map((x) => x.id)).toEqual(["a", "c", "b"]);
    // the card on screen was marked urgent but already prayed today: not added again
    expect(addMissingDailies(s, [{ ...a, urgentNoEnd: true, lastPrayedAt: NOW - 1000 }], NOW)).toBe(s);
  });
  it("adds nothing when there are only daily points", () => {
    const s = newDay([pt({ id: "d", daily: true, daysAgo: 1 })], S, NOW);
    expect(addNext(record(s, 0, "prayed"), [pt({ id: "d", daily: true, daysAgo: 0 })], S, NOW).cards).toHaveLength(1);
  });
  it("knows when the time target is reached", () => {
    expect(targetReached(29.9, { ...S, targetMinutes: 30 })).toBe(false);
    expect(targetReached(30, { ...S, targetMinutes: 30 })).toBe(true);
  });
  it("counts today's minutes from prayer logs only", () => {
    const today = new Date(NOW).setHours(12, 0, 0, 0);
    const logs = [
      { id: "1", pointId: "x", prayedAt: today, seconds: 600, updatedAt: today },
      { id: "2", pointId: "x", prayedAt: today + 1000, seconds: 300, updatedAt: today },
      { id: "3", pointId: "x", prayedAt: today - DAY, seconds: 900, updatedAt: today },
    ];
    expect(minutesToday(logs, today + 2000)).toBe(15);
  });
});

describe("prayer timer (Start / Pause)", () => {
  const base = newDay([], S, NOW);
  it("counts nothing until Start", () => {
    expect(cardSeconds(base, NOW + 60_000)).toBe(0);
  });
  it("counts by the clock while running, even with no screen updates (phone locked)", () => {
    const s = startTimer(base, NOW);
    expect(cardSeconds(s, NOW + 5 * 60_000)).toBe(300);
  });
  it("keeps the counted time when paused, and adds more after Start again", () => {
    let s = startTimer(base, NOW);
    s = pauseTimer(s, NOW + 60_000);
    expect(cardSeconds(s, NOW + 10 * 60_000)).toBe(60);
    s = startTimer(s, NOW + 10 * 60_000);
    expect(cardSeconds(s, NOW + 11 * 60_000)).toBe(120);
  });
  it("caps one card at 30 minutes", () => {
    expect(MAX_CARD_SECONDS).toBe(1800);
    expect(cardSeconds(startTimer(base, NOW), NOW + 5 * 3_600_000)).toBe(1800);
  });
  it("starts the next card at 0, still running if it was running", () => {
    const running = resetCardTime(startTimer(base, NOW), NOW + 60_000);
    expect(cardSeconds(running, NOW + 90_000)).toBe(30);
    const paused = resetCardTime(pauseTimer(startTimer(base, NOW), NOW + 60_000), NOW + 70_000);
    expect(paused.timerSince).toBeUndefined();
    expect(cardSeconds(paused, NOW + 999_000)).toBe(0);
  });
});

describe("previous card", () => {
  const active = () => true;
  const day = (): SessionSnapshot => ({
    version: 2,
    startedAt: NOW,
    roundStart: 0,
    cards: [{ id: "a", result: "prayed" }, { id: "b", result: "later" }, { id: "c" }],
  });
  it("finds earlier cards with a result, one step at a time, skipping inactive points", () => {
    const s = day();
    expect(previousIndex(s, 2, active)).toBe(1);
    expect(previousIndex(s, 1, active)).toBe(0);
    expect(previousIndex(s, 0, active)).toBe(-1);
    expect(previousIndex(s, 2, (id) => id !== "b")).toBe(0);
  });
  it("keeps the time of the card you left, and gives it back when you return", () => {
    let s: SessionSnapshot = { ...day(), cardMs: 60_000, timerSince: NOW };
    s = goBack(s, 1, NOW + 30_000); // 90 s on card c so far
    expect(s.backTo).toBe(1);
    expect(s.stashMs).toBe(90_000);
    expect(cardSeconds(s, NOW + 40_000)).toBe(10); // the earlier card starts at 0, timer still running
    s = goBack(s, 0, NOW + 40_000); // further back: card c's time stays stashed
    expect(s.backTo).toBe(0);
    expect(s.stashMs).toBe(90_000);
    s = returnToCurrent(s, NOW + 50_000);
    expect(s.backTo).toBeUndefined();
    expect(s.stashMs).toBeUndefined();
    expect(cardSeconds(s, NOW + 50_000)).toBe(90);
    expect(s.timerSince).toBe(NOW + 50_000);
  });
  it("keeps a paused timer paused", () => {
    let s = goBack({ ...day(), cardMs: 5_000 }, 1, NOW);
    expect(s.timerSince).toBeUndefined();
    s = returnToCurrent(s, NOW + 99_000);
    expect(s.timerSince).toBeUndefined();
    expect(cardSeconds(s, NOW + 99_000)).toBe(5);
  });
});

describe("away with the timer running (ask when I come back)", () => {
  const MIN = 60_000;
  const base = (): SessionSnapshot => ({ version: 2, startedAt: NOW, roundStart: 0, cards: [{ id: "a" }], cardMs: 2 * MIN, timerSince: NOW });
  it("remembers when the app went away, only while the timer runs", () => {
    expect(markHidden(base(), NOW + MIN).hiddenAt).toBe(NOW + MIN);
    const paused = { ...base(), timerSince: undefined };
    expect(markHidden(paused, NOW + MIN)).toBe(paused);
    const twice = markHidden(markHidden(base(), NOW + MIN), NOW + 2 * MIN);
    expect(twice.hiddenAt).toBe(NOW + MIN); // the first time counts
  });
  it("asks only after more than 10 minutes away", () => {
    const hidden = markHidden(base(), NOW + MIN);
    const short = markBack(hidden, NOW + MIN + AWAY_ASK_MS - 1000);
    expect(short.hiddenAt).toBeUndefined();
    expect(short.away).toBeUndefined();
    const long = markBack(hidden, NOW + MIN + 25 * MIN);
    expect(long.hiddenAt).toBeUndefined();
    expect(long.away).toBe(25 * MIN);
  });
  it("keeps all, none, or some of the time away", () => {
    // 2 min before, 1 min on the card, then 25 min away: 28 min on the card so far.
    const back = markBack(markHidden(base(), NOW + MIN), NOW + 26 * MIN);
    const at = NOW + 26 * MIN;
    expect(cardSeconds(back, at)).toBe(28 * 60);
    const all = resolveAway(back, at, 25 * MIN);
    expect(cardSeconds(all, at)).toBe(28 * 60);
    expect(all.away).toBeUndefined();
    expect(all.timerSince).toBe(at); // still running
    expect(cardSeconds(resolveAway(back, at, 0), at)).toBe(3 * 60);
    expect(cardSeconds(resolveAway(back, at, 10 * MIN), at)).toBe(13 * 60);
  });
});

describe("follow-up schedule (praise after an answer, seeds sown, gifts)", () => {
  // Local dates, so the test does not depend on the time zone.
  const d = (y: number, m: number, day: number, h = 12) => new Date(y, m - 1, day, h).getTime();
  const ANS = d(2026, 1, 31, 15); // answered on Jan 31, 3 pm
  const answered = (over: Partial<Point> = {}) => pt({ id: "ans", status: "answered", answeredAt: ANS, lastPrayedAt: ANS, ...over });
  const steps = (list: ReturnType<typeof followUpsDue>) => list.map((f) => f.step);
  // Month steps only, for the calendar tests. The default (with weeks) has its own test below.
  const M: Settings = { ...S, followUpSteps: ["1m", "3m", "6m", "12m"] };

  it("adds months by the calendar (Jan 31 + 1 month = Feb 28)", () => {
    expect(new Date(addMonths(ANS, 1)).getDate()).toBe(28);
    expect(new Date(addMonths(ANS, 1)).getMonth()).toBe(1);
    expect(new Date(addMonths(ANS, 12)).getFullYear()).toBe(2027);
  });
  it("an answered point is due for praise from the start of the day of each step (months)", () => {
    expect(followUpsDue(answered(), [], M, d(2026, 2, 27))).toEqual([]);
    expect(steps(followUpsDue(answered(), [], M, d(2026, 2, 28, 0) + 1000))).toEqual(["1m"]);
    expect(followUpsDue(answered(), [], M, d(2026, 2, 28))[0].kind).toBe("answered");
    expect(steps(followUpsDue(answered(), [], M, d(2026, 5, 1)))).toEqual(["3m"]); // the 1-month step was missed: only the newest counts
  });
  it("the default steps are 1 and 2 weeks, then 1, 3, 6, and 12 months", () => {
    expect(DEFAULT_SETTINGS.followUpSteps).toEqual(["1w", "2w", "1m", "3m", "6m", "12m"]);
    expect(followUpsDue(answered(), [], S, d(2026, 2, 6))).toEqual([]);
    expect(steps(followUpsDue(answered(), [], S, d(2026, 2, 7, 0) + 1000))).toEqual(["1w"]); // Jan 31 + 7 days
    const after1w = answered({ followUpDoneAt: d(2026, 2, 8) });
    expect(followUpsDue(after1w, [], S, d(2026, 2, 13))).toEqual([]);
    expect(steps(followUpsDue(after1w, [], S, d(2026, 2, 14)))).toEqual(["2w"]);
    expect(steps(followUpsDue(answered({ followUpDoneAt: d(2026, 2, 14) }), [], S, d(2026, 2, 28)))).toEqual(["1m"]);
    expect(steps(followUpsDue(answered(), [], S, d(2026, 2, 20)))).toEqual(["2w"]); // the 1-week step was missed
  });
  it("praying it ends that step; the next step comes later; after the last step it stops", () => {
    const p = answered({ followUpDoneAt: d(2026, 3, 1) });
    expect(followUpsDue(p, [], M, d(2026, 4, 29))).toEqual([]);
    expect(steps(followUpsDue(p, [], M, d(2026, 4, 30)))).toEqual(["3m"]); // Jan 31 + 3 months = Apr 30
    const done = answered({ followUpDoneAt: d(2027, 2, 1) });
    expect(followUpsDue(done, [], M, d(2030, 1, 1))).toEqual([]);
  });
  it("uses the steps from Settings", () => {
    const s2 = { ...M, followUpSteps: ["2m", "24m"] };
    expect(followUpsDue(answered(), [], s2, d(2026, 3, 15))).toEqual([]);
    expect(steps(followUpsDue(answered(), [], s2, d(2026, 4, 1)))).toEqual(["2m"]);
    expect(steps(followUpsDue(answered({ followUpDoneAt: d(2026, 4, 1) }), [], s2, d(2028, 2, 1)))).toEqual(["24m"]);
  });
  it("a seed or gift point follows the schedule from its start date; archived points never come up", () => {
    const seed = pt({ id: "seed", followUpFrom: ANS });
    expect(followUpsDue(seed, [], M, d(2026, 3, 1))[0]).toEqual({ step: "1m", kind: "schedule" });
    expect(followUpsDue({ ...seed, status: "archived" }, [], M, d(2026, 3, 1))).toEqual([]);
  });
  it("an answered update has its own schedule", () => {
    const p = pt({ id: "host" });
    const u: PointUpdate = { id: "u1", pointId: "host", text: "Visa came", createdAt: 0, updatedAt: 0, answeredAt: ANS };
    const other: PointUpdate = { ...u, id: "u2", pointId: "elsewhere" };
    const due = followUpsDue(p, [u, other], M, d(2026, 3, 1));
    expect(due).toEqual([{ step: "1m", kind: "update", update: u }]);
    expect(followUpsDue(p, [{ ...u, followUpDoneAt: d(2026, 3, 1) }], M, d(2026, 3, 2))).toEqual([]);
  });
  it("next follow-up date, for the labels", () => {
    expect(nextFollowUp(ANS, undefined, M)).toBe(new Date(2026, 1, 28).getTime());
    expect(nextFollowUp(ANS, d(2026, 3, 1), M)).toBe(new Date(2026, 3, 30).getTime());
    expect(nextFollowUp(ANS, d(2027, 2, 1), M)).toBeUndefined();
    expect(nextFollowUp(ANS, undefined, S)).toBe(new Date(2026, 1, 7).getTime()); // default: 1 week first
  });

  describe("on the Pray screen (nextCard)", () => {
    const now = d(2026, 3, 1);
    it("a due follow-up is a normal due card; a seed point that is not due never shows", () => {
      const seedLater = pt({ id: "seedLater", followUpFrom: d(2026, 2, 20) });
      expect(nextCard([answered(), seedLater], M, now, R0)).toBe("ans");
      expect(nextCard([answered(), seedLater], M, now, { shown: ["ans"], later: [] })).toBe("newRound");
      expect(nextCard([seedLater], M, now, R0)).toBeUndefined();
      expect(nextCard([answered({ followUpDoneAt: d(2026, 2, 28) })], M, now, R0)).toBeUndefined();
    });
    it("comes after overdue points (it counts as just due)", () => {
      const overdue = pt({ id: "late", daysAgo: 20, lastPrayedAt: now - 20 * DAY });
      expect(nextCard([answered(), overdue], M, now, R0)).toBe("late");
      expect(nextCard([answered(), overdue], M, now, { shown: ["late"], later: [] })).toBe("ans");
    });
    it("an answered update makes its point due", () => {
      const host = pt({ id: "host", lastPrayedAt: now - DAY });
      const fresh = pt({ id: "other", lastPrayedAt: now - 2 * DAY });
      const u: PointUpdate = { id: "u1", pointId: "host", text: "x", createdAt: 0, updatedAt: 0, answeredAt: ANS };
      expect(nextCard([host, fresh], M, now, R0)).toBe("other"); // not due: soonest next due date first
      expect(nextCard([host, fresh], M, now, R0, [u])).toBe("host");
    });
    it("daily points are not added again (they come every day anyway)", () => {
      const daily = answered({ status: "active", daily: true, answeredAt: undefined, followUpFrom: ANS });
      expect(nextCard([daily], M, now, R0)).toBeUndefined();
    });
    it("a seed point is not in the normal rotation or the wild cards", () => {
      const seed = pt({ id: "seed", followUpFrom: d(2026, 2, 20), daysAgo: 100 });
      expect(dayStart([seed], M, now)).toEqual([]);
    });
  });
});

describe("follow-up text", () => {
  it("reads the steps typed in Settings (w = weeks, m = months, y = years; no unit = months)", () => {
    expect(parseSteps("1w, 2w, 1m, 3m, 6m, 1y")).toEqual(["1w", "2w", "1m", "3m", "6m", "12m"]);
    expect(parseSteps("1 year 2 weeks, 3")).toEqual(["2w", "3m", "12m"]);
    expect(parseSteps("12m 1y 1Y")).toEqual(["12m"]);
    expect(parseSteps("5w 1m 4w")).toEqual(["4w", "1m", "5w"]);
    for (const bad of ["", "abc", "0w", "1.5m", "2x", "1w two"]) expect(parseSteps(bad)).toBeUndefined();
  });
  it("writes the steps back for the Settings field", () => {
    expect(stepsText(["1w", "2w", "1m", "12m", "18m", "24m"])).toBe("1w, 2w, 1m, 1y, 18m, 2y");
  });
  it("names the steps", () => {
    expect(["1w", "2w", "1m", "3m", "12m", "18m", "24m"].map(followUpLabel)).toEqual(["1 week", "2 weeks", "1 month", "3 months", "1 year", "18 months", "2 years"]);
  });
});
