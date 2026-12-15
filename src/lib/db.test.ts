import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  addCategory,
  addLogSeconds,
  addTime,
  fixDayMinutes,
  listTime,
  addUpdate,
  createPoint,
  deletePoint,
  deleteUpdate,
  editUpdate,
  getPoint,
  listPoints,
  listAnsweredUpdates,
  listCategories,
  listLogs,
  listUpdates,
  setUpdateAnswered,
  markAnswered,
  markPrayed,
  renameCategory,
  reopenPoint,
} from "./db";
import { currentItem } from "./items";
import { exportBackup, importBackup, validateBackup } from "./backup";

describe("list points", () => {
  it("shows the next item each time it is prayed, then wraps", async () => {
    const p = await createPoint({ title: "Communities", cadenceDays: 7, items: ["A", "B", "C"], itemIndex: 0 });
    const seen: (string | undefined)[] = [];
    for (let i = 0; i < 4; i++) {
      const cur = (await getPoint(p.id))!;
      seen.push(currentItem(cur)?.text);
      await markPrayed(p.id);
    }
    expect(seen).toEqual(["A", "B", "C", "A"]);
    expect(currentItem((await getPoint(p.id))!)?.text).toBe("B");
  });
  it("does not change a point without a list", async () => {
    const p = await createPoint({ title: "Plain", cadenceDays: 7 });
    await markPrayed(p.id);
    expect((await getPoint(p.id))!.itemIndex).toBeUndefined();
  });
});

describe("db", () => {
  it("creates a point, prays for it, and keeps updates", async () => {
    const p = await createPoint({ title: "Missionary A", cadenceDays: 7 });
    await addUpdate(p.id, "Arrived on the field");
    await addUpdate(p.id, "Visa approved");
    await markPrayed(p.id, p.createdAt + 5000);
    expect((await getPoint(p.id))!.lastPrayedAt).toBe(p.createdAt + 5000);
    expect(await listUpdates(p.id)).toHaveLength(2);
  });

  it("keeps every update until one is removed, newest first", async () => {
    const p = await createPoint({ title: "Missionary B", cadenceDays: 7 });
    const a = await addUpdate(p.id, "First");
    await new Promise((r) => setTimeout(r, 2));
    const b = await addUpdate(p.id, "Second");
    await new Promise((r) => setTimeout(r, 2));
    await addUpdate(p.id, "Third");
    await markPrayed(p.id, Date.now());
    await markPrayed(p.id, Date.now() + 1000);
    expect((await listUpdates(p.id)).map((u) => u.text)).toEqual(["Third", "Second", "First"]);
    await deleteUpdate(b.id);
    expect((await listUpdates(p.id)).map((u) => u.text)).toEqual(["Third", "First"]);
    expect((await listUpdates(p.id)).some((u) => u.id === a.id)).toBe(true);
  });

  it("answers and reopens a point", async () => {
    const p = await createPoint({ title: "Healing", cadenceDays: 3 });
    await markAnswered(p.id);
    expect((await getPoint(p.id))!.status).toBe("answered");
    await reopenPoint(p.id);
    const again = (await getPoint(p.id))!;
    expect(again.status).toBe("active");
    expect(again.answeredAt).toBeUndefined();
  });

  it("round-trips a backup", async () => {
    const before = await exportBackup();
    const json = JSON.parse(JSON.stringify(before));
    const extra = await createPoint({ title: "Temp", cadenceDays: 30 });
    await deletePoint(extra.id);
    await importBackup(json);
    const after = await exportBackup();
    expect(after.points).toEqual(before.points);
    expect(after.updates).toHaveLength(before.updates.length);
    expect((await listPoints()).length).toBe(before.points.length);
  });

  it("backs up time entries, and restores an older backup that has none", async () => {
    await addTime(120);
    const withTime = JSON.parse(JSON.stringify(await exportBackup()));
    expect(withTime.time.length).toBeGreaterThan(0);
    await importBackup(withTime);
    expect((await listTime()).length).toBe(withTime.time.length);
    const { time: _t, ...older } = withTime; // a backup made before time entries existed
    await importBackup(older);
    expect(await listTime()).toEqual([]);
  });

  it("rejects a file that is not a backup", () => {
    expect(() => validateBackup({ hello: "world" })).toThrow();
  });
});

describe("answered updates", () => {
  it("marks an update answered, lists it, and can undo it", async () => {
    const p = await createPoint({ title: "Answered test", cadenceDays: 7 });
    const a = await addUpdate(p.id, "Open one");
    const b = await addUpdate(p.id, "Answered one");
    await setUpdateAnswered(b.id, 123);
    const all = await listUpdates(p.id);
    expect(all.find((u) => u.id === b.id)!.answeredAt).toBe(123);
    expect(all.find((u) => u.id === a.id)!.answeredAt).toBeUndefined();
    expect((await listAnsweredUpdates()).map((u) => u.id)).toContain(b.id);
    await setUpdateAnswered(b.id, undefined);
    expect((await listAnsweredUpdates()).map((u) => u.id)).not.toContain(b.id);
    expect(await listUpdates(p.id)).toHaveLength(2);
  });
});

describe("a new update makes the point due", () => {
  it("sets lastUpdateAt on the point; editing an update does not", async () => {
    const p = await createPoint({ title: "Bump me", cadenceDays: 30 });
    await markPrayed(p.id);
    const u = await addUpdate(p.id, "News");
    const after = (await getPoint(p.id))!;
    expect(after.lastUpdateAt).toBe(u.createdAt);
    expect(after.lastPrayedAt).toBeLessThanOrEqual(u.createdAt); // the real last-prayed date stays
    await new Promise((r) => setTimeout(r, 5));
    await editUpdate(u.id, "News, fixed");
    expect((await getPoint(p.id))!.lastUpdateAt).toBe(u.createdAt);
  });
});

describe("praying a card again (previous card)", () => {
  it("adds the time to the newest prayer of that point, with no new prayer", async () => {
    const p = await createPoint({ title: "Again", cadenceDays: 7, items: ["A", "B"], itemIndex: 0 });
    await markPrayed(p.id, Date.now() - 5000, 60);
    await markPrayed(p.id, Date.now(), 120);
    const before = (await getPoint(p.id))!;
    await addLogSeconds(p.id, 45);
    const logs = (await listLogs()).filter((l) => l.pointId === p.id).sort((a, b) => a.prayedAt - b.prayedAt);
    expect(logs.map((l) => l.seconds)).toEqual([60, 165]);
    const after = (await getPoint(p.id))!;
    expect(after.lastPrayedAt).toBe(before.lastPrayedAt);
    expect(after.itemIndex).toBe(before.itemIndex);
  });
});

describe("edit an update", () => {
  it("changes the text and keeps the date", async () => {
    const p = await createPoint({ title: "Edit me", cadenceDays: 7 });
    const u = await addUpdate(p.id, "Old text");
    await new Promise((r) => setTimeout(r, 5));
    await editUpdate(u.id, "New text");
    const [after] = await listUpdates(p.id);
    expect(after.text).toBe("New text");
    expect(after.createdAt).toBe(u.createdAt);
    expect(after.updatedAt).toBeGreaterThan(u.updatedAt);
  });
});

describe("rename a category", () => {
  it("changes the name and keeps the id, so its points stay in it", async () => {
    const c = await addCategory("Missonaries");
    const p = await createPoint({ title: "In category", cadenceDays: 7, categoryId: c.id });
    await renameCategory(c.id, "Missionaries");
    const after = (await listCategories()).find((x) => x.id === c.id)!;
    expect(after.name).toBe("Missionaries");
    expect((await getPoint(p.id))!.categoryId).toBe(c.id);
  });
});

describe("time not on a Prayed card", () => {
  it("saves time entries, and skips zero time", async () => {
    const before = (await listTime()).length;
    await addTime(0);
    await addTime(-5);
    await addTime(75, 1234);
    const all = await listTime();
    expect(all.length).toBe(before + 1);
    expect(all.find((t) => t.at === 1234)?.seconds).toBe(75);
  });
});

describe("fix the minutes of a day (Stats)", () => {
  it("sets a day to the minutes you type, up or down, and leaves prayers and other days alone", async () => {
    const { buckets, minutesToday } = await import("./stats");
    const p = await createPoint({ title: "Fix", cadenceDays: 7 });
    const now = Date.now();
    const yesterday = now - 86_400_000;
    await markPrayed(p.id, now, 3600); // 60 min today, as if the timer was left running
    await addTime(600, yesterday);
    const mins = async (at: number) => minutesToday(await listLogs(), at, await listTime());
    const before = { today: await mins(now), yesterday: await mins(yesterday) };
    await fixDayMinutes(now, before.today - 50); // take 50 minutes off today
    expect(await mins(now)).toBeCloseTo(before.today - 50, 5);
    expect(await mins(yesterday)).toBeCloseTo(before.yesterday, 5);
    await fixDayMinutes(yesterday, before.yesterday + 5);
    expect(await mins(yesterday)).toBeCloseTo(before.yesterday + 5, 5);
    await fixDayMinutes(now, 0);
    expect(await mins(now)).toBeCloseTo(0, 5);
    const prayers = buckets(await listLogs(), "day", now, 1)[0].prayers;
    expect(prayers).toBeGreaterThan(0); // the prayer still counts
  });
});

describe("follow-up schedule", () => {
  it("Prayed ends the due follow-up of the point and of its answered updates", async () => {
    const p = await createPoint({ title: "Praise", cadenceDays: 7 });
    const u = await addUpdate(p.id, "Job found");
    await setUpdateAnswered(u.id, 1000);
    await markAnswered(p.id);
    await markPrayed(p.id, 5000);
    expect((await getPoint(p.id))?.followUpDoneAt).toBe(5000);
    expect((await getPoint(p.id))?.status).toBe("answered");
    expect((await listUpdates(p.id))[0].followUpDoneAt).toBe(5000);
  });
  it("a normal point does not get the field", async () => {
    const p = await createPoint({ title: "Plain", cadenceDays: 7 });
    await markPrayed(p.id, 5000);
    expect((await getPoint(p.id))?.followUpDoneAt).toBeUndefined();
  });
});

describe("pray through a list", () => {
  it("Prayed on a chosen item saves that item and moves the list on from it", async () => {
    const p = await createPoint({ title: "Tribes", cadenceDays: 7, items: ["A", "B", "C"], itemIndex: 0 });
    await markPrayed(p.id, 1000, 60, 2);
    await markPrayed(p.id, 2000, 30, 1);
    const logs = (await listLogs()).filter((l) => l.pointId === p.id).sort((a, b) => a.prayedAt - b.prayedAt);
    expect(logs.map((l) => [l.item, l.seconds])).toEqual([["C", 60], ["B", 30]]);
    expect((await getPoint(p.id))?.itemIndex).toBe(2); // next is the item after B
    await markPrayed(p.id, 3000, 10, 2);
    expect((await getPoint(p.id))?.itemIndex).toBe(0); // after the last item, back to the first
  });
});
