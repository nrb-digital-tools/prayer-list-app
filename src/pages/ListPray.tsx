import { useEffect, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import { addTime, getPoint, getSession, markPrayed, saveSession } from "../lib/db";
import { currentItem } from "../lib/items";
import { cardSeconds, MAX_CARD_SECONDS, pauseTimer, resetCardTime, startTimer, type TimerState } from "../lib/session";
import { formatMinutes } from "../lib/stats";
import type { Point } from "../lib/types";

// Pray through list: the items of one list point, one at a time, from the list's next item.
// Each item marked Prayed is one prayer (with its own time), and the list moves on from it.
// Skip goes to the next item; its time still counts. Time of the item on screen is saved when you leave.
export function ListPray({ id, back }: { id: string; back: () => void }) {
  const [point, setPoint] = useState<Point>();
  const [pos, setPos] = useState(0); // the item on screen (index in point.items)
  const [seen, setSeen] = useState(0); // items done this time (prayed or skipped)
  const [prayed, setPrayed] = useState(0);
  const [secondsSoFar, setSecondsSoFar] = useState(0); // time this time, not counting the item on screen
  const [timer, setTimer] = useState<TimerState>({ cardMs: 0 });
  const [, setTick] = useState(0);
  // The newest timer, for saving its time when the page closes (for example a tap on a tab).
  const live = useRef(timer);
  live.current = timer;
  const busy = useRef(false); // a fast double tap on Prayed counts once

  useEffect(() => {
    getPoint(id).then((p) => {
      setPoint(p);
      setPos(p ? (currentItem(p)?.index ?? 0) : 0);
    });
    // Pause the Pray screen timer, so the same minutes do not count twice.
    getSession().then((s) => {
      if (s && s.timerSince !== undefined) saveSession(pauseTimer(s, Date.now()));
    });
    return () => {
      addTime(cardSeconds(live.current, Date.now()));
    };
  }, [id]);

  const running = timer.timerSince !== undefined;
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, [running]);

  if (!point) return <p class="muted">Loading…</p>;
  const items = point.items ?? [];
  const total = items.length;
  const finished = seen >= total;

  // Prayed or Skip: save the item's time, then show the next item (or the end, after the whole list).
  async function next(result: "prayed" | "skip") {
    if (busy.current) return;
    busy.current = true;
    try {
      await step(result);
    } finally {
      busy.current = false;
    }
  }
  async function step(result: "prayed" | "skip") {
    const now = Date.now();
    const secs = cardSeconds(timer, now);
    if (result === "prayed") await markPrayed(id, now, secs, pos);
    else await addTime(secs, now);
    setSecondsSoFar((x) => x + secs);
    if (result === "prayed") setPrayed((x) => x + 1);
    setSeen((x) => x + 1);
    setPos((x) => (x + 1) % total);
    const reset = resetCardTime(timer, now);
    setTimer(seen + 1 >= total ? pauseTimer(reset, now) : reset);
  }

  const minutes = (secondsSoFar + (finished ? 0 : cardSeconds(timer, Date.now()))) / 60;
  const bar = (
    <div class="timer-bar">
      <div class="progress" aria-label={`${Math.floor(minutes)} minutes this time`}>
        <span class="small muted">
          {formatMinutes(minutes)} this time · {prayed} prayed
        </span>
        {!finished && (
          <button class={running ? "timer-btn on" : "timer-btn"} onClick={() => setTimer(running ? pauseTimer(timer, Date.now()) : startTimer(timer, Date.now()))}>
            {running ? "❚❚ Pause" : "▶ Start praying"}
          </button>
        )}
      </div>
    </div>
  );

  return (
    <section class="stack">
      <button class="link" onClick={back}>← Back</button>
      <div class="card">
        <div class="chips">
          <span class="chip">Pray through list</span>
        </div>
        <h2 class="point-title">{point.title}</h2>
        {finished ? (
          <>
            <p class="big">🙏 You prayed through the whole list</p>
            <p class="muted">
              {prayed} of {total} {total === 1 ? "item" : "items"} prayed, {formatMinutes(minutes)}.
            </p>
            <button class="primary" onClick={back}>Done</button>
          </>
        ) : (
          <>
            <div class="item-box">
              <div class="small muted">
                Item {pos + 1} of {total}
              </div>
              <p class="item-text">{items[pos]}</p>
            </div>
            {!running && <p class="small muted timer-hint">Timer paused. Tap Start praying to count your prayer time.</p>}
            <div class="row wrap">
              <button class="primary big-btn" onClick={() => next("prayed")}>Prayed ✓</button>
              <button onClick={() => next("skip")}>Skip</button>
              <button onClick={back}>Stop</button>
            </div>
            <p class="small muted">
              Each item you mark Prayed counts as one prayer. One item counts at most {MAX_CARD_SECONDS / 60} minutes.
            </p>
          </>
        )}
      </div>
      <div class="timer-spacer" />
      {createPortal(bar, document.getElementById("dock-slot")!)}
    </section>
  );
}
