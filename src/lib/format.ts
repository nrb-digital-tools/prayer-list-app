const DAY = 86_400_000;

// "today", "1 day ago", "12 days ago", "3 months ago"
export function ago(ms: number, now = Date.now()): string {
  const days = Math.floor(Math.max(0, now - ms) / DAY);
  if (days < 1) return "today";
  if (days === 1) return "1 day ago";
  if (days < 60) return `${days} days ago`;
  return `${Math.floor(days / 30)} months ago`;
}

export function dateLabel(ms: number): string {
  return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function sameLocalDay(a: number, b: number): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

export const CADENCE_PRESETS: { days: number; label: string }[] = [
  { days: 1, label: "Every day" },
  { days: 3, label: "Every 3 days" },
  { days: 7, label: "Every week" },
  { days: 14, label: "Every 2 weeks" },
  { days: 30, label: "Every month" },
  { days: 90, label: "Every 3 months" },
];

export function cadenceLabel(days: number): string {
  return CADENCE_PRESETS.find((c) => c.days === days)?.label ?? `Every ${days} days`;
}

// "YYYY-MM-DD" for a date input, in local time, and back (noon, so a time zone change keeps the day).
export const dateValue = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const fromDateValue = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return new Date(y, m - 1, d, 12).getTime();
};

// Follow-up steps: "1w" = 1 week, "3m" = 3 months. Years are kept as months ("1y" -> "12m").
// Read the text typed in Settings ("1w, 2w, 1m, 3m, 6m, 1y"; also "2 weeks", "1 year"; a number with no unit = months).
// Returns the steps shortest first, with no repeats, or undefined if any part is not valid (then the old steps stay).
export function parseSteps(text: string): string[] | undefined {
  const out: string[] = [];
  const rest = text.replace(/(\d+)\s*([a-z]*)/gi, (_, num: string, unit: string) => {
    const n = Number(num);
    const u = unit.toLowerCase();
    if (["w", "week", "weeks"].includes(u) && n >= 1 && n <= 520) out.push(`${n}w`);
    else if (["", "m", "month", "months"].includes(u) && n >= 1 && n <= 600) out.push(`${n}m`);
    else if (["y", "year", "years"].includes(u) && n >= 1 && n <= 50) out.push(`${n * 12}m`);
    else out.push("bad");
    return " ";
  });
  if (!out.length || out.includes("bad") || /[^\s,;]/.test(rest)) return undefined;
  const days = (step: string) => parseInt(step) * (step.endsWith("w") ? 7 : 30.44);
  return [...new Set(out)].sort((a, b) => days(a) - days(b));
}

// The steps as text for the Settings field: "1w, 2w, 1m, 1y".
export function stepsText(steps: string[]): string {
  return steps.map((st) => (st.endsWith("m") && parseInt(st) % 12 === 0 ? `${parseInt(st) / 12}y` : st)).join(", ");
}

// A follow-up step in words: "1 week", "2 weeks", "3 months", "1 year", "18 months", "2 years".
export function followUpLabel(step: string): string {
  const n = parseInt(step);
  if (step.endsWith("w")) return n === 1 ? "1 week" : `${n} weeks`;
  if (n % 12 === 0) return n === 12 ? "1 year" : `${n / 12} years`;
  return n === 1 ? "1 month" : `${n} months`;
}

export function lastPrayedLabel(lastPrayedAt: number | undefined): string {
  return lastPrayedAt === undefined ? "Never prayed yet" : `Last prayed ${ago(lastPrayedAt)}`;
}

