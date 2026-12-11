import { useEffect, useRef, useState } from "preact/hooks";
import { createPortal } from "preact/compat";
import type { Go } from "../App";
import {
  addUpdate,
  getSession,
  getSettings,
  listCategories,
  listLogs,
  listTime,
  addTime,
  listPoints,
  listUpdates,
  listAnsweredUpdates,
  deleteUpdate,
  editUpdate,
  setUpdateAnswered,
  markPrayed,
  addLogSeconds,
  saveSession,
  type SessionSnapshot,
  savePoint,
} from "../lib/db";
import { addMissingDailies, addNext, cardSeconds, currentIndex, goBack, markBack, MAX_CARD_SECONDS, newDay, pauseTimer, previousIndex, record, resetCardTime, resolveAway, returnToCurrent, startTimer, targetReached } from "../lib/session";
import { formatMinutes, minutesToday, streaks } from "../lib/stats";
import { BackupBanner } from "../components/BackupBanner";
import { UrgentControl } from "../components/UrgentControl";
import { UpdateEntry } from "../components/UpdateEntry";
import { urgentLabel } from "../lib/urgent";
import { verseForDay } from "../lib/verses";
import { currentItem } from "../lib/items";
import { cadenceLabel, dateLabel, followUpLabel, lastPrayedLabel, sameLocalDay } from "../lib/format";
import { followUpsDue } from "../lib/scoring";
import { DEFAULT_SETTINGS, type Category, type Point, type PointUpdate, type PrayerLog, type Settings, type TimeEntry } from "../lib/types";

function canRevisitIn(all: Point[], id: string | undefined) {
  const st = all.find((p) => p.id === id)?.status;
  return st === "active" || st === "answered";
}

// A card waiting to be shown needs an active point, or a point with a follow-up due (for example praise for an answered prayer).
function showable(all: Point[], answered: PointUpdate[], settings: Settings, now: number) {
  const ok = new Set(all.filter((p) => p.status === "active" || followUpsDue(p, answered, settings, now).length).map((p) => p.id));
  return (id: string) => ok.has(id);
}

// If no card is waiting, add the next one, unless today's time target is reached
// (then the target screen shows, until you tap "Keep praying").
function fill(snap: SessionSnapshot, all: Point[], settings: Settings, logs: PrayerLog[], time: TimeEntry[], answered: PointUpdate[]): SessionSnapshot {
  if (snap.backTo !== undefined) return snap; // an earlier card is on screen (previous card)
  const now = Date.now();
  const ok = showable(all, answered, settings, now);
  if (currentIndex(snap, ok) !== -1) return snap;
  let next = snap;
  if (snap.keepGoing || !targetReached(minutesToday(logs, now, time), settings)) next = addNext(snap, all, settings, now, answered);
  // No card left (target reached, or nothing to show): pause the timer, so waiting time does not count.
  if (currentIndex(next, ok) === -1) next = { ...pauseTimer(next, now), cardMs: 0 };
  return next;
}

export function Today({ go }: { go: Go }) {
  const [session, setSession] = useState<SessionSnapshot>();
  const [points, setPoints] = useState<Map<string, Point>>(new Map());
  const [cats, setCats] = useState<Category[]>([]);
  const [logs, setLogs] = useState<PrayerLog[]>([]);
  const [time, setTime] = useState<TimeEntry[]>([]);
  const [answered, setAnswered] = useState<PointUpdate[]>([]);
  const [updates, setUpdates] = useState<PointUpdate[]>([]);
  const [note, setNote] = useState("");
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [, setTick] = useState(0);
  const [awayKeep, setAwayKeep] = useState("10"); // minutes typed in the "away" question

  async function reloadPoints() {
    const [all, c, l, st, tm, au] = await Promise.all([listPoints(), listCategories(), listLogs(), getSettings(), listTime(), listAnsweredUpdates()]);
    setPoints(new Map(all.map((p) => [p.id, p])));
    setCats(c);
    setLogs(l);
    setTime(tm);
    setAnswered(au);
    setSettings(st);
    return { all, logs: l, settings: st, time: tm, answered: au };
  }

  // Start (or continue) today's cards. A session from an earlier day, or from an older app version, starts over.
  async function load(forceNewDay = false) {
    const data = await reloadPoints();
    let s = forceNewDay ? undefined : await getSession();
    if (!s || !sameLocalDay(s.startedAt, Date.now())) s = newDay(data.all, data.settings, Date.now());
    else s = markBack(addMissingDailies(s, data.all, Date.now()), Date.now()); // back from the background: see markBack
    // The earlier card shown again was archived or deleted: go back to the current card.
    if (s.backTo !== undefined && !canRevisitIn(data.all, s.cards[s.backTo]?.id)) s = returnToCurrent(s, Date.now());
    await update(fill(s, data.all, data.settings, data.logs, data.time, data.answered));
  }

  useEffect(() => {
    load();
    // Coming back to the app: reload, so the time away (saved by App.tsx) is seen.
    const onChange = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  const index = session ? currentIndex(session, showable([...points.values()], answered, settings, Date.now())) : -1;
  // An earlier card can be shown again if its point is active or answered (a praise card).
  const canRevisit = (id: string) => canRevisitIn([...points.values()], id);
  // Previous card: an earlier card shown again. Otherwise the current card.
  const backTo = session?.backTo;
  const revisiting = backTo !== undefined;
  const shownIndex = revisiting ? backTo : index;
  const current = shownIndex >= 0 ? points.get(session!.cards[shownIndex].id) : undefined;
  const earlierResult = revisiting ? session!.cards[backTo].result : undefined;
  const prevIndex = session ? previousIndex(session, revisiting ? backTo : index >= 0 ? index : session.cards.length, canRevisit) : -1;

  // Prayer time for the card on screen, from the Start / Pause timer.
  const elapsedSeconds = () => (session ? cardSeconds(session, Date.now()) : 0);
  const running = session?.timerSince !== undefined;
  // Redraw every 5 seconds while the timer runs, so the minutes line stays current.
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setTick((n) => n + 1), 5_000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    setUpdates([]);
    setAdding(false);
    setNote("");
    // Only open updates show on the card. Answered ones are kept on the point page and the Answered tab.
    if (current) listUpdates(current.id).then((u) => setUpdates(u.filter((x) => !x.answeredAt)));
  }, [shownIndex, current?.id]);

  async function update(next: SessionSnapshot) {
    setSession(next);
    await saveSession(next);
  }

  // Ignore a second tap while the first is still saving (a double tap must not count twice).
  const busy = useRef(false);
  async function once(action: () => Promise<void>) {
    if (busy.current) return;
    busy.current = true;
    try {
      await action();
    } finally {
      busy.current = false;
    }
  }

  // Save what you did with the card on screen, then bring the next card (if any).
  async function finish(result: "prayed" | "later") {
    if (!session || !current) return;
    const now = Date.now();
    if (revisiting) {
      // An earlier card shown again. Prayed does not count a second prayer: if the card was prayed,
      // its new time goes to that prayer. A card you tapped Later for is now prayed. Then back to the current card.
      if (result === "prayed") {
        if (earlierResult === "prayed") await addLogSeconds(current.id, cardSeconds(session, now));
        else await markPrayed(current.id, now, cardSeconds(session, now));
      } else await addTime(cardSeconds(session, now), now);
      const data = await reloadPoints();
      const next = result === "prayed" ? record(session, backTo, "prayed") : session;
      await update(fill(returnToCurrent(next, now), data.all, data.settings, data.logs, data.time, data.answered));
      return;
    }
    // Prayed saves the time with the prayer. Later saves it as other prayer time. The next card starts at 0
    // (the timer keeps running if it was).
    if (result === "prayed") await markPrayed(current.id, now, cardSeconds(session, now));
    else await addTime(cardSeconds(session, now), now);
    const data = await reloadPoints();
    await update(fill(resetCardTime(record(session, index, result), now), data.all, data.settings, data.logs, data.time, data.answered));
  }
  const prayed = () => once(() => finish("prayed"));
  const later = () => once(() => finish("later"));

  // Previous card: show the card before the one on screen (tap again to go further back).
  async function previous() {
    if (!session || prevIndex < 0) return;
    const now = Date.now();
    window.scrollTo(0, 0);
    // Going further back from an earlier card: save that card's time. (The current card's time is kept for later.)
    if (revisiting) {
      await addTime(cardSeconds(session, now), now);
      await reloadPoints();
    }
    await update(goBack(session, prevIndex, now));
  }
  async function backToCurrent() {
    if (!session) return;
    const now = Date.now();
    await addTime(cardSeconds(session, now), now); // time on the earlier card
    const data = await reloadPoints();
    await update(fill(returnToCurrent(session, now), data.all, data.settings, data.logs, data.time, data.answered));
  }

  // After the target: one more card at a time, until you stop. It never runs out (it starts new rounds).
  async function keepPraying() {
    if (!session) return;
    const data = await reloadPoints();
    await update(fill({ ...session, keepGoing: true }, data.all, data.settings, data.logs, data.time, data.answered));
  }

  async function toggleTimer() {
    if (!session) return;
    const now = Date.now();
    // On Start the verse and heading hide (focus mode), so start the card at the top of the screen.
    if (!running) window.scrollTo(0, 0);
    await update(running ? pauseTimer(session, now) : startTimer(session, now));
  }

  // Leave "keep praying" mode. The card on screen has not been prayed, so drop it (its time is saved).
  async function stop() {
    if (!session) return;
    const now = Date.now();
    if (index >= 0) await addTime(cardSeconds(session, now), now);
    await reloadPoints();
    const cards = index >= 0 ? session.cards.filter((_, j) => j !== index) : session.cards;
    await update({ ...pauseTimer(session, now), keepGoing: false, cards, cardMs: 0 });
  }

  // Save a change to the point on screen (used by the Urgent control).
  async function saveCurrent(changes: Partial<Point>) {
    if (!current) return;
    await savePoint({ ...current, ...changes });
    await reloadPoints();
  }

  async function saveNote() {
    if (!current || !note.trim()) return;
    const u = await addUpdate(current.id, note.trim());
    setUpdates((list) => [u, ...list]);
    setNote("");
    setAdding(false);
    // The update changed the point (lastUpdateAt). Reload it, so a later save from this card keeps that change.
    await reloadPoints();
  }

  // Updates stay on the card until you remove them: mark answered (kept) or delete (gone).
  async function answerUpdate(u: PointUpdate) {
    await setUpdateAnswered(u.id, Date.now());
    setUpdates((list) => list.filter((x) => x.id !== u.id));
  }
  async function editOne(u: PointUpdate, text: string) {
    await editUpdate(u.id, text);
    setUpdates((list) => list.map((x) => (x.id === u.id ? { ...x, text } : x)));
  }
  async function deleteOne(u: PointUpdate) {
    await deleteUpdate(u.id);
    setUpdates((list) => list.filter((x) => x.id !== u.id));
  }

  async function restored() {
    await load(true);
  }

  if (!session) return <p class="muted">Loading…</p>;

  const prayedToday = session.cards.filter((c) => c.result === "prayed").length;
  const minutes = minutesToday(logs, Date.now(), time) + (current ? elapsedSeconds() / 60 : 0);
  const shownMin = Math.floor(minutes);
  const progress = (
    <div class="progress" aria-label={`${shownMin} of ${settings.targetMinutes} minutes today`}>
      <span class="small muted">
        {shownMin} of {formatMinutes(settings.targetMinutes)} today
        {session.keepGoing ? " · keep praying" : ""}
      </span>
      <div class="bar"><div class="fill" style={{ width: `${Math.min(100, (minutes / settings.targetMinutes) * 100)}%` }} /></div>
      {current && (
        <button class={running ? "timer-btn on" : "timer-btn"} onClick={toggleTimer}>
          {running ? "❚❚ Pause" : "▶ Start praying"}
        </button>
      )}
    </div>
  );
  const cat = cats.find((c) => c.id === current?.categoryId);
  const streak = streaks(logs, Date.now());
  const verse = verseForDay(Date.now());
  const header = (
    <>
    <div class="row between">
      <h1>Pray</h1>
      {/* Always shown (also at 0). A tap opens Stats. */}
      <button
        class={streak.prayedToday ? "streak" : "streak at-risk"}
        title="Days in a row with at least one prayer. Tap for stats."
        onClick={() => go({ page: "stats", from: "today" })}
      >
        🔥 {streak.current} {streak.current === 1 ? "day" : "days"}
      </button>
    </div>
    <figure class="verse">
      <blockquote>“{verse.text}”</blockquote>
      <figcaption>— {verse.ref} ESV</figcaption>
    </figure>
    </>
  );

  // Away with the timer running: ask how much of that time to count (all, none, or some minutes).
  const awayMs = session?.away;
  async function answerAway(keepMs: number) {
    if (!session) return;
    await update(resolveAway(session, Date.now(), keepMs));
    setAwayKeep("10");
  }
  const awayPrompt = awayMs !== undefined && (
    <div class="away-overlay" role="dialog" aria-modal="true" aria-labelledby="away-title">
      <div class="card stack">
        <h2 id="away-title">Welcome back</h2>
        <p>The timer kept running while the app was away for {formatMinutes(awayMs / 60_000)}. How much of that time were you praying?</p>
        <button class="primary" onClick={() => once(() => answerAway(awayMs))}>All {formatMinutes(awayMs / 60_000)}</button>
        <button onClick={() => once(() => answerAway(0))}>None (count only until I left)</button>
        <div class="row">
          <input class="grow" type="number" min={0} inputMode="numeric" aria-label="Minutes to count" value={awayKeep} onInput={(e) => setAwayKeep((e.target as HTMLInputElement).value)} />
          <button onClick={() => once(() => answerAway(Math.max(0, Number(awayKeep) || 0) * 60_000))}>Count {Math.max(0, Number(awayKeep) || 0)} min</button>
        </div>
        <p class="small muted">One card counts at most {MAX_CARD_SECONDS / 60} minutes.</p>
      </div>
    </div>
  );

  // Previous card: go back through today's cards, one card per tap.
  const previousLink = prevIndex >= 0 && (
    <button class="link previous" onClick={() => once(previous)}>← Previous card</button>
  );

  if (!current) {
    const reached = targetReached(minutesToday(logs, Date.now(), time), settings);
    const noPoints = points.size === 0;
    return (
      <section>
        {header}
        <BackupBanner onRestored={restored} />
        {noPoints ? (
          <div class="card center">
            <p>You have no points to pray for yet.</p>
            <button class="primary" onClick={() => go({ page: "form", from: "today" })}>Add your first point</button>
          </div>
        ) : (
          <div class="card center stack">
            {progress}
            {reached ? (
              <>
                <p class="big">🙏 You reached today's {formatMinutes(settings.targetMinutes)}</p>
                <p class="muted">{prayedToday === 1 ? "1 prayer" : `${prayedToday} prayers`} today.</p>
              </>
            ) : (
              <>
                <p class="big">🙏 You prayed for every point today</p>
                <p class="muted">Add more points, or come back tomorrow.</p>
              </>
            )}
            {streak.current > 0 && (
              <p class="muted small">
                🔥 {streak.current}-day streak{streak.prayedToday ? "" : " (pray for one point today to keep it)"}
              </p>
            )}
            {reached && (
              <>
                <button class="primary" onClick={keepPraying}>Keep praying</button>
                <p class="muted small">“Keep praying” brings one more point at a time, until you stop.</p>
              </>
            )}
          </div>
        )}
        {previousLink}
        {awayPrompt}
      </section>
    );
  }

  const urgent = urgentLabel(current, Date.now());
  // Praise or follow-up steps due for this card. An earlier card shown again keeps no chip (its step is done).
  const followUps = revisiting ? [] : followUpsDue(current, answered, settings, Date.now());
  const item = currentItem(current);
  // An earlier prayed card: its list has moved on, so show the item from that prayer.
  const prayedItem =
    revisiting && earlierResult === "prayed" && item
      ? [...logs].filter((l) => l.pointId === current.id).sort((a, b) => b.prayedAt - a.prayedAt)[0]?.item
      : undefined;

  return (
    <section>
      {/* Focus mode: while the timer runs, only the card, the bar, and the tabs show.
          Hidden, not removed, so a banner you dismissed stays dismissed after Pause. */}
      <div hidden={running}>
        {header}
        <BackupBanner onRestored={restored} />
      </div>
      <div class="card">
        <div class="chips">
          {current.daily && <span class="chip">Daily</span>}
          {cat && <span class="chip">{cat.name}</span>}
          {urgent && <span class="chip urgent">{urgent}</span>}
          {revisiting && <span class="chip earlier">Earlier today · {earlierResult === "prayed" ? "prayed" : "later"}</span>}
          {followUps.map((f) => (
            <span class="chip praise" key={f.update?.id ?? f.kind}>
              {f.kind === "schedule" ? "Follow-up" : "Praise"} · {followUpLabel(f.months)} {f.kind === "schedule" ? "" : "since answered"}
            </span>
          ))}
        </div>
        <h2 class="point-title">{current.title}</h2>
        {!running && <p class="small muted timer-hint">Timer paused. Tap Start praying to count your prayer time.</p>}
        {revisiting && earlierResult === "prayed" && (
          <p class="small muted">You prayed for this earlier today. Prayed adds this time to that prayer. It does not count twice.</p>
        )}
        {current.details && <p class="details">{current.details}</p>}
        {followUps.filter((f) => f.update).map((f) => (
          <div class="item-box" key={f.update!.id}>
            <div class="small muted">Answered {dateLabel(f.update!.answeredAt!)}</div>
            <p class="item-text">{f.update!.text}</p>
          </div>
        ))}
        {item && prayedItem === undefined && (
          <div class="item-box">
            <div class="small muted">Today's item · {item.index + 1} of {item.total}</div>
            <p class="item-text">{item.text}</p>
          </div>
        )}
        {prayedItem !== undefined && (
          <div class="item-box">
            <div class="small muted">Item you prayed for</div>
            <p class="item-text">{prayedItem}</p>
          </div>
        )}
        {updates.length > 0 && (
          <div class="updates">
            <div class="small muted">{updates.length === 1 ? "1 update" : `${updates.length} updates`} · newest first</div>
            {/* All open updates, in a box that scrolls on its own when the list is long. */}
            <div class="updates-box">
              {updates.map((u) => (
                <UpdateEntry key={u.id} update={u} onAnswered={() => answerUpdate(u)} onReopen={() => {}} onDelete={() => deleteOne(u)} onEdit={(text) => editOne(u, text)} />
              ))}
            </div>
          </div>
        )}
        <p class="small muted">
          {lastPrayedLabel(current.lastPrayedAt)}
          {current.status === "answered"
            ? ` · answered ${dateLabel(current.answeredAt!)}`
            : current.followUpFrom !== undefined
              ? " · follow-up schedule"
              : current.daily
                ? " · every day"
                : ` · goal: ${cadenceLabel(current.cadenceDays).toLowerCase()}`}
        </p>

        {adding ? (
          <div class="stack">
            <textarea
              rows={3}
              placeholder="What is new? (for example, news from the field)"
              value={note}
              onInput={(e) => setNote((e.target as HTMLTextAreaElement).value)}
            />
            <div class="row">
              <button class="primary" onClick={saveNote}>Save update</button>
              <button onClick={() => setAdding(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div class="row wrap">
            <button class="primary big-btn" onClick={prayed}>Prayed ✓</button>
            {!revisiting && <button onClick={later}>Later</button>}
            <button onClick={() => setAdding(true)}>+ Update</button>
            {current.status === "active" && <UrgentControl point={current} save={saveCurrent} />}
            <button onClick={() => go({ page: "detail", id: current.id, from: "today" })}>Open</button>
          </div>
        )}
      </div>
      {revisiting && (
        <button class="back-current" onClick={() => once(backToCurrent)}>Back to current card →</button>
      )}
      {previousLink}
      {awayPrompt}
      {session.keepGoing && !revisiting && (
        <button class="link" onClick={stop}>Stop for now</button>
      )}
      {/* Minutes and Start / Pause stay on screen while you scroll. The spacer keeps the bar off the last buttons. */}
      <div class="timer-spacer" />
      {createPortal(<div class="timer-bar">{progress}</div>, document.getElementById("dock-slot")!)}
    </section>
  );
}
