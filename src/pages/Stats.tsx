import { useEffect, useState } from "preact/hooks";
import { BarChart } from "../components/BarChart";
import { fixDayMinutes, listLogs, listTime } from "../lib/db";
import { buckets, formatMinutes, minutesToday, RANGE_COUNT, streaks, totalMinutes, type Range } from "../lib/stats";
import type { PrayerLog, TimeEntry } from "../lib/types";

// "YYYY-MM-DD" for a date input, in local time, and back.
const dateValue = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const fromDateValue = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

const UNIT: Record<Range, string> = { day: "day", week: "week", month: "month" };
const TITLE: Record<Range, string> = {
  day: "Minutes prayed per day (last 14 days)",
  week: "Minutes prayed per week (last 12 weeks)",
  month: "Minutes prayed per month (last 12 months)",
};

export function Stats({ back }: { back: () => void }) {
  const [logs, setLogs] = useState<PrayerLog[]>();
  const [time, setTime] = useState<TimeEntry[]>([]);
  const [range, setRange] = useState<Range>("day");
  const [table, setTable] = useState(false);
  // Fix minutes: the day picked and the minutes typed (empty = show the day's minutes now).
  const [fixDay, setFixDay] = useState(dateValue(Date.now()));
  const [fixMin, setFixMin] = useState("");
  const [fixMsg, setFixMsg] = useState("");

  async function load() {
    // Load both before the first draw, so the minutes never show without the time entries.
    const [l, t] = await Promise.all([listLogs(), listTime()]);
    setTime(t);
    setLogs(l);
  }
  useEffect(() => {
    load();
  }, []);

  if (!logs) return <p class="muted">Loading…</p>;

  const now = Date.now();
  const s = streaks(logs, now);
  const data = buckets(logs, range, now, undefined, time);
  const total = totalMinutes(data);
  const thisWeek = buckets(logs, "week", now, 1, time)[0];
  const today = buckets(logs, "day", now, 1, time)[0];
  const recorded = logs.some((l) => l.seconds) || time.length > 0;
  const fixDayMs = fixDay ? fromDateValue(fixDay) : now;
  const fixNow = Math.round(minutesToday(logs, fixDayMs, time));
  const fixIsToday = fixDay === dateValue(now);

  async function saveFix() {
    const n = Number(fixMin);
    if (fixMin.trim() === "" || !Number.isFinite(n) || n < 0) return setFixMsg("Type the minutes (0 or more).");
    await fixDayMinutes(fixDayMs, n);
    await load();
    setFixMin("");
    setFixMsg(`Saved: ${new Date(fixDayMs).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} is now ${formatMinutes(n)}.`);
  }

  return (
    <section class="stack">
      <button class="link" onClick={back}>← Back</button>
      <h1>Stats</h1>

      <div class="tiles">
        <div class="tile">
          <div class="tile-value">🔥 {s.current}</div>
          <div class="tile-label">day streak{s.current > 0 && !s.prayedToday ? " (pray today to keep it)" : ""}</div>
        </div>
        <div class="tile">
          <div class="tile-value">{s.longest}</div>
          <div class="tile-label">best streak (days)</div>
        </div>
        <div class="tile">
          <div class="tile-value">{formatMinutes(today.minutes)}</div>
          <div class="tile-label">today · {today.prayers} {today.prayers === 1 ? "prayer" : "prayers"}</div>
        </div>
        <div class="tile">
          <div class="tile-value">{formatMinutes(thisWeek.minutes)}</div>
          <div class="tile-label">this week · {thisWeek.prayers} {thisWeek.prayers === 1 ? "prayer" : "prayers"}</div>
        </div>
      </div>

      <div class="seg" role="group" aria-label="Time range">
        {(["day", "week", "month"] as Range[]).map((r) => (
          <button key={r} class={range === r ? "on" : ""} aria-pressed={range === r} onClick={() => setRange(r)}>
            {r === "day" ? "Days" : r === "week" ? "Weeks" : "Months"}
          </button>
        ))}
      </div>

      <div class="card stack">
        <h2>{TITLE[range]}</h2>
        <p class="small muted">
          Total {formatMinutes(total)} · average {formatMinutes(total / RANGE_COUNT[range])} per {UNIT[range]}
        </p>
        <BarChart data={data} label={TITLE[range]} />
        {!recorded && (
          <p class="small muted">No time recorded yet. Tap Start praying on the Pray screen to count your minutes.</p>
        )}
        <button class="link" onClick={() => setTable(!table)}>{table ? "Hide table" : "Show as table"}</button>
        {table && (
          <table class="data">
            <thead>
              <tr><th>{range === "day" ? "Day" : range === "week" ? "Week" : "Month"}</th><th>Minutes</th><th>Prayers</th></tr>
            </thead>
            <tbody>
              {[...data].reverse().map((b) => (
                <tr key={b.start}><td>{b.full}</td><td>{Math.round(b.minutes * 10) / 10}</td><td>{b.prayers}</td></tr>
              ))}
            </tbody>
          </table>
        )}
        <p class="small muted">Minutes come from the Start / Pause timer on the Pray screen, up to 30 minutes per card. All timer time counts, also on cards you tap Later. Prayers count only cards you mark Prayed.</p>
      </div>

      <div class="card stack fix-minutes">
        <h2>Fix minutes</h2>
        <p class="small muted">Forgot to pause the timer? Set the right minutes for a day. Prayers and the streak do not change.</p>
        <label>
          Day
          <input type="date" value={fixDay} max={dateValue(now)} onInput={(e) => { setFixDay((e.target as HTMLInputElement).value); setFixMin(""); setFixMsg(""); }} />
        </label>
        <label>
          Minutes
          <input type="number" min={0} inputMode="numeric" placeholder={String(fixNow)} value={fixMin} onInput={(e) => setFixMin((e.target as HTMLInputElement).value)} />
          <span class="small muted">
            Now: {formatMinutes(fixNow)}.{fixIsToday ? " The card on the Pray screen is added when you leave it." : ""}
          </span>
        </label>
        <button class="primary" onClick={saveFix}>Save minutes</button>
        {fixMsg && <p class="small">{fixMsg}</p>}
      </div>

      <p class="small muted">All time: {s.daysPrayed} {s.daysPrayed === 1 ? "day" : "days"} with prayer · {logs.length} {logs.length === 1 ? "prayer" : "prayers"} logged.</p>
    </section>
  );
}
