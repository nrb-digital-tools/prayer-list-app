import { useEffect, useState } from "preact/hooks";
import type { Go } from "../App";
import { addCategory, deleteCategory, getSettings, listCategories, listLogs, renameCategory, saveSettings } from "../lib/db";
import { applyTheme } from "../lib/theme";
import { ESV_NOTICE } from "../lib/verses";
import { importBackup, shareBackup } from "../lib/backup";
import { streaks } from "../lib/stats";
import { DEFAULT_SETTINGS, type Category, type Settings, type Theme } from "../lib/types";
import { parseMonths } from "../lib/format";

export function SettingsPage({ go }: { go: Go }) {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS);
  const [cats, setCats] = useState<Category[]>([]);
  const [newCat, setNewCat] = useState("");
  const [renaming, setRenaming] = useState<string>(); // id of the category being renamed
  const [catName, setCatName] = useState("");
  const [msg, setMsg] = useState("");
  const [persisted, setPersisted] = useState<boolean>();
  const [streak, setStreak] = useState(0);
  // Show the fields only after the saved settings load. Otherwise a change typed
  // in that first moment is overwritten by the load and lost.
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getSettings().then((saved) => {
      setS(saved);
      setLoaded(true);
    });
    listCategories().then(setCats);
    listLogs().then((logs) => setStreak(streaks(logs, Date.now()).current));
    navigator.storage?.persisted?.().then(setPersisted).catch(() => {});
  }, []);

  async function change(next: Settings) {
    setS(next);
    // The time target applies at once. Wild cards and the hard limit apply from tomorrow's list.
    await saveSettings(next);
  }

  async function pickTheme(theme: Theme) {
    applyTheme(theme);
    setS({ ...s, theme });
    await saveSettings({ ...s, theme });
  }

  const num = (v: string, min: number, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= min ? n : fallback;
  };

  async function doExport() {
    const r = await shareBackup();
    setMsg(r === "cancelled" ? "Backup cancelled." : "Backup saved.");
  }

  async function doImport(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!confirm("This replaces ALL points on this device with the backup. Continue?")) return;
      await importBackup(data);
      setMsg("Backup restored.");
      setS(await getSettings());
      setCats(await listCategories());
    } catch (err) {
      setMsg(`Could not restore: ${(err as Error).message}`);
    }
  }

  if (!loaded) return <p class="muted">Loading…</p>;

  return (
    <section class="stack">
      <h1>Settings</h1>

      <button class="list-item" onClick={() => go({ page: "stats", from: "settings" })}>
        <span class="list-title">📊 Stats ›</span>
        <span class="small muted">🔥 {streak}-day streak · minutes per day, week, and month</span>
      </button>

      <div class="card stack">
        <h2>Appearance</h2>
        <div class="seg" role="group" aria-label="Theme">
          {(["system", "light", "dark"] as Theme[]).map((t) => (
            <button key={t} class={s.theme === t ? "on" : ""} aria-pressed={s.theme === t} onClick={() => pickTheme(t)}>
              {t === "system" ? "Match phone" : t === "light" ? "Light" : "Dark"}
            </button>
          ))}
        </div>
      </div>

      <div class="card stack">
        <h2>Daily session</h2>
        <label>
          Prayer time target (minutes per day)
          <input type="number" min={1} value={s.targetMinutes} onChange={(e) => change({ ...s, targetMinutes: Math.round(num((e.target as HTMLInputElement).value, 1, s.targetMinutes)) })} />
          <span class="small muted">The Pray screen brings cards until you reach this. All Start / Pause time counts. Then you can keep praying.</span>
        </label>
        <label>
          Wild cards (due points prayed longest ago, shown right after the daily and urgent points)
          <input type="number" min={0} value={s.neglectSlots} onChange={(e) => change({ ...s, neglectSlots: Math.round(num((e.target as HTMLInputElement).value, 0, s.neglectSlots)) })} />
        </label>
        <label>
          Hard limit: always include a point not prayed for this many days
          <input type="number" min={1} value={s.maxGapDays} onChange={(e) => change({ ...s, maxGapDays: Math.round(num((e.target as HTMLInputElement).value, 1, s.maxGapDays)) })} />
          <span class="small muted">Wild cards and the hard limit apply from tomorrow's list.</span>
        </label>
        <label>
          Follow-up steps (months after an answer, or after the start of a seed or gift)
          <input
            inputMode="numeric"
            value={s.followUpMonths.join(", ")}
            onChange={(e) => {
              const input = e.target as HTMLInputElement;
              const months = parseMonths(input.value);
              if (months) change({ ...s, followUpMonths: months });
              else input.value = s.followUpMonths.join(", "); // not valid: show the saved steps again
            }}
          />
          <span class="small muted">Whole months, with commas. An answered prayer or update comes up for praise at each step.</span>
        </label>
        <button onClick={() => change({ ...DEFAULT_SETTINGS, theme: s.theme })}>Reset to defaults</button>
      </div>

      <div class="card stack">
        <h2>Categories</h2>
        {cats.map((c) =>
          renaming === c.id ? (
            <div key={c.id} class="row">
              <input class="grow" aria-label="Category name" value={catName} onInput={(e) => setCatName((e.target as HTMLInputElement).value)} />
              <button class="primary" onClick={async () => { if (catName.trim()) { await renameCategory(c.id, catName.trim()); setRenaming(undefined); setCats(await listCategories()); } }}>Save</button>
              <button onClick={() => setRenaming(undefined)}>Cancel</button>
            </div>
          ) : (
            <div key={c.id} class="row between">
              <span>{c.name}</span>
              <span class="row">
                <button class="link" onClick={() => { setRenaming(c.id); setCatName(c.name); }}>Rename</button>
                <button class="link" onClick={async () => { if (confirm(`Delete category "${c.name}"? Its points are kept.`)) { await deleteCategory(c.id); setCats(await listCategories()); } }}>Delete</button>
              </span>
            </div>
          )
        )}
        <div class="row">
          <input class="grow" placeholder="New category" value={newCat} onInput={(e) => setNewCat((e.target as HTMLInputElement).value)} />
          <button onClick={async () => { if (newCat.trim()) { await addCategory(newCat.trim()); setNewCat(""); setCats(await listCategories()); } }}>Add</button>
        </div>
      </div>

      <div class="card stack">
        <h2>Backup</h2>
        <p class="small muted">Your data lives only on this device. Export a backup now and then. This matters most on iPhone, where Safari can erase data.</p>
        <button class="primary" onClick={doExport}>Export backup</button>
        <label class="file-btn">
          Restore from backup
          <input type="file" accept="application/json,.json" onChange={doImport} />
        </label>
        {msg && <p class="small">{msg}</p>}
        {persisted !== undefined && (
          <p class="small muted">Protected storage: {persisted ? "on" : "off (the browser may erase data if the device is low on space)"}.</p>
        )}
      </div>

      <div class="card stack">
        <h2>About</h2>
        <p class="small muted">{ESV_NOTICE}</p>
      </div>
    </section>
  );
}
