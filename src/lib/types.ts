// Data types. All times are milliseconds since 1970 (Date.now()).
// Every record has an id and updatedAt, so sync can be added later.

export type Theme = "system" | "light" | "dark";
export type PointStatus = "active" | "answered" | "archived";

export interface Point {
  id: string;
  title: string;
  details?: string;
  categoryId?: string;
  priority?: number; // old data only: priority was removed. Ignored.
  cadenceDays: number; // target gap between prayers
  status: PointStatus;
  createdAt: number;
  updatedAt: number;
  lastPrayedAt?: number; // empty until the first prayer (a new point is due at once)
  snoozedUntil?: number; // old data only: snooze was removed. Ignored.
  urgentUntil?: number; // urgent until this time
  urgentNoEnd?: boolean; // urgent until the user removes it
  answeredAt?: number;
  lastUpdateAt?: number; // time of the newest update: it makes the point due (see lastPrayed in scoring.ts)
  daily?: boolean; // guaranteed daily: shows every day and is not part of the rotation
  items?: string[]; // optional list: each time the point comes up, the next item shows
  itemIndex?: number; // which item shows next (0-based)
  // Follow-up schedule (Settings.followUpSteps after a start date). An answered point starts at answeredAt.
  followUpFrom?: number; // a seed sown or a gift: start date. Such a point comes up only on the schedule, not in the rotation.
  followUpDoneAt?: number; // last Prayed on this point while it had a schedule: steps up to this time are done
}

export interface PointUpdate {
  id: string;
  pointId: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  answeredAt?: number; // set when marked answered: it leaves the card but is kept
  followUpDoneAt?: number; // last Prayed on its point after the answer: praise steps up to this time are done
}

export interface Category {
  id: string;
  name: string;
  updatedAt: number;
}

export interface PrayerLog {
  id: string;
  pointId: string;
  prayedAt: number;
  item?: string; // the list item prayed for, if the point has a list
  seconds?: number; // time spent on the card (counted while the app is open)
  updatedAt: number;
}

// Timer time that is not on a Prayed card (Later, previous cards, Stop for now), and fixes made in Stats.
// Prayed cards keep their time on PrayerLog.seconds. Minutes = both together.
export interface TimeEntry {
  id: string;
  at: number; // the day it counts for
  seconds: number; // negative for a fix that takes time off
  updatedAt: number;
}

export interface Settings {
  targetMinutes: number; // daily prayer time target. Today ends its list when this is reached.
  neglectSlots: number; // wild cards: due points prayed longest ago, right after the daily points
  maxGapDays: number; // hard ceiling: older points are forced into the session
  ratioCap: number; // limits how large one point's ratio can grow
  theme: Theme;
  followUpSteps: string[]; // follow-up steps after the start date (answer, seed, or gift): "1w" = 1 week, "3m" = 3 months
}

export const DEFAULT_SETTINGS: Settings = {
  targetMinutes: 30,
  neglectSlots: 2,
  maxGapDays: 60,
  ratioCap: 10,
  theme: "system",
  followUpSteps: ["1w", "2w", "1m", "3m", "6m", "12m"],
};
