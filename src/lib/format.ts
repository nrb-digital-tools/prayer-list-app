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

// Follow-up steps typed in Settings ("1, 3, 6, 12"): whole months from 1 to 600, sorted, no repeats.
// Undefined if nothing valid was typed (then the old steps stay).
export function parseMonths(text: string): number[] | undefined {
  const list = text.split(/[\s,;]+/).filter(Boolean).map(Number);
  if (!list.length || list.some((n) => !Number.isInteger(n) || n < 1 || n > 600)) return undefined;
  return [...new Set(list)].sort((a, b) => a - b);
}

// A follow-up step: "1 month", "3 months", "1 year", "2 years", "18 months".
export function followUpLabel(months: number): string {
  if (months % 12 === 0) return months === 12 ? "1 year" : `${months / 12} years`;
  return months === 1 ? "1 month" : `${months} months`;
}

export function lastPrayedLabel(lastPrayedAt: number | undefined): string {
  return lastPrayedAt === undefined ? "Never prayed yet" : `Last prayed ${ago(lastPrayedAt)}`;
}

