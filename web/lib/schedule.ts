// Next run time of a collection schedule, in KST. Same rules as worker/geo_worker/schedule.py.

export type Sched = {
  frequency: "daily" | "weekly" | "biweekly" | "monthly";
  weekday: number;      // ISO 1 = Monday
  day_of_month: number; // 1–28
  hour: number;         // KST
  last_run_at?: Date | null;
};

export const FREQ_LABEL: Record<Sched["frequency"], string> = {
  daily: "매일",
  weekly: "매주",
  biweekly: "격주",
  monthly: "매월",
};
export const WEEKDAYS = ["", "월", "화", "수", "목", "금", "토", "일"];

const KST = 9 * 3600_000;
const DAY = 86_400_000;

/** Work in "KST wall-clock as UTC" so date math ignores the server time zone. */
const toK = (d: Date) => new Date(d.getTime() + KST);
const fromK = (d: Date) => new Date(d.getTime() - KST);
const at = (k: Date, hour: number) => new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), hour));
const isoDay = (k: Date) => ((k.getUTCDay() + 6) % 7) + 1;

export function nextRun(s: Sched, after: Date = new Date()): Date {
  const a = toK(after);
  if (s.frequency === "daily") {
    const c = at(a, s.hour);
    return fromK(c > a ? c : new Date(c.getTime() + DAY));
  }
  if (s.frequency === "monthly") {
    let y = a.getUTCFullYear(), m = a.getUTCMonth();
    for (let i = 0; i < 13; i++) {
      const c = new Date(Date.UTC(y, m, s.day_of_month, s.hour));
      if (c > a) return fromK(c);
      m += 1;
      if (m === 12) { m = 0; y += 1; }
    }
  }
  let start = a;
  if (s.frequency === "biweekly" && s.last_run_at) {
    const b = new Date(toK(s.last_run_at).getTime() + 13 * DAY);
    if (b > start) start = b;
  }
  const base = at(start, s.hour);
  const c = new Date(base.getTime() + ((s.weekday - isoDay(base) + 7) % 7) * DAY);
  return fromK(c > start ? c : new Date(c.getTime() + 7 * DAY));
}

export function describe(s: Sched): string {
  const h = `${String(s.hour).padStart(2, "0")}:00`;
  if (s.frequency === "daily") return `매일 ${h}`;
  if (s.frequency === "monthly") return `매월 ${s.day_of_month}일 ${h}`;
  return `${FREQ_LABEL[s.frequency]} ${WEEKDAYS[s.weekday]}요일 ${h}`;
}
