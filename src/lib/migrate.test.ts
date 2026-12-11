// The database moved from version 1 to version 2 (new "time" store). Old data on the phone must stay.
import "fake-indexeddb/auto";
import { openDB } from "idb";
import { describe, expect, it } from "vitest";

describe("database upgrade 1 -> 2", () => {
  it("keeps the old data and adds the time store", async () => {
    // A version 1 database, as the app made it before.
    const old = await openDB("prayer-app", 1, {
      upgrade(db) {
        const points = db.createObjectStore("points", { keyPath: "id" });
        points.createIndex("by-status", "status");
        const updates = db.createObjectStore("updates", { keyPath: "id" });
        updates.createIndex("by-point", "pointId");
        db.createObjectStore("categories", { keyPath: "id" });
        const logs = db.createObjectStore("logs", { keyPath: "id" });
        logs.createIndex("by-point", "pointId");
        db.createObjectStore("meta");
      },
    });
    await old.put("points", { id: "p1", title: "Old point", cadenceDays: 7, status: "active", createdAt: 1, updatedAt: 1 });
    await old.put("logs", { id: "l1", pointId: "p1", prayedAt: 5, seconds: 60, updatedAt: 5 });
    await old.put("meta", { targetMinutes: 45 }, "settings");
    old.close();

    const { listPoints, listLogs, getSettings, addTime, listTime } = await import("./db");
    expect((await listPoints()).map((p) => p.title)).toEqual(["Old point"]);
    expect((await listLogs()).map((l) => l.seconds)).toEqual([60]);
    expect((await getSettings()).targetMinutes).toBe(45);
    await addTime(90, 1000);
    expect((await listTime()).map((t) => t.seconds)).toEqual([90]);
  });
});
