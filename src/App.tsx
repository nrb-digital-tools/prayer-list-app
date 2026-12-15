import { useEffect, useState } from "preact/hooks";
import { getSession, saveSession } from "./lib/db";
import { markHidden } from "./lib/session";
import { Today } from "./pages/Today";
import { Points } from "./pages/Points";
import { PointDetail } from "./pages/PointDetail";
import { PointForm } from "./pages/PointForm";
import { Answered } from "./pages/Answered";
import { SettingsPage } from "./pages/SettingsPage";
import { Stats } from "./pages/Stats";
import { ListPray } from "./pages/ListPray";

export type Tab = "today" | "points" | "answered" | "settings";
export type Route =
  | { page: "tab"; tab: Tab }
  | { page: "detail"; id: string; from: Tab }
  | { page: "form"; id?: string; from: Tab }
  | { page: "stats"; from: Tab }
  | { page: "list"; id: string; from: Tab }; // Pray through list

export type Go = (r: Route) => void;

const TABS: { tab: Tab; label: string; icon: string }[] = [
  { tab: "today", label: "Pray", icon: "🙏" },
  { tab: "points", label: "Points", icon: "📋" },
  { tab: "answered", label: "Answered", icon: "✅" },
  { tab: "settings", label: "Settings", icon: "⚙️" },
];

export function App() {
  const [route, setRoute] = useState<Route>({ page: "tab", tab: "today" });
  const activeTab: Tab = route.page === "tab" ? route.tab : route.from;

  // When the app goes to the background with the timer running, remember the time (from any screen).
  // When you come back after a while, the Pray screen asks how much of that time to count.
  useEffect(() => {
    const onChange = async () => {
      if (document.visibilityState !== "hidden") return;
      const s = await getSession();
      if (s) await saveSession(markHidden(s, Date.now()));
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  let body;
  if (route.page === "detail") body = <PointDetail id={route.id} back={() => setRoute({ page: "tab", tab: route.from })} go={setRoute} from={route.from} />;
  else if (route.page === "form") body = <PointForm id={route.id} done={(id) => setRoute(id ? { page: "detail", id, from: route.from } : { page: "tab", tab: route.from })} />;
  else if (route.page === "list") body = <ListPray id={route.id} back={() => setRoute({ page: "detail", id: route.id, from: route.from })} />;
  else if (route.page === "stats") body = <Stats back={() => setRoute({ page: "tab", tab: route.from })} />;
  else if (route.tab === "today") body = <Today go={setRoute} />;
  else if (route.tab === "points") body = <Points go={setRoute} />;
  else if (route.tab === "answered") body = <Answered go={setRoute} />;
  else body = <SettingsPage go={setRoute} />;

  return (
    <div class="shell">
      <main class="main">{body}</main>
      {/* Fixed at the bottom. The Pray screen puts its Start / Pause bar in the slot, right on top of the tabs. */}
      <div class="dock">
      <div id="dock-slot" />
      <nav class="tabbar">
        {TABS.map((t) => (
          <button
            key={t.tab}
            class={activeTab === t.tab ? "tab active" : "tab"}
            onClick={() => setRoute({ page: "tab", tab: t.tab })}
          >
            <span class="tab-icon">{t.icon}</span>
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      </div>
    </div>
  );
}
