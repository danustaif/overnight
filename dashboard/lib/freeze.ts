// ponytail: same logic as ../src/marketCalendar.ts (tested there, 17 cases incl. DST). Kept
// dependency-free so it runs in the browser for the week band. Update both if the schedule changes.
export type EtClock = { weekday: number; hour: number; minute: number }; // weekday: 0 = Monday … 6 = Sunday

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function etClock(now: Date = new Date()): EtClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { weekday: WEEKDAYS.indexOf(get("weekday")), hour: Number(get("hour")), minute: Number(get("minute")) };
}

/** Chainlink equity feeds hold the last price from Friday 20:00 to Sunday 20:00 ET. */
export function inWeekendFreeze({ weekday, hour }: EtClock): boolean {
  if (weekday === 4) return hour >= 20;
  if (weekday === 5) return true;
  if (weekday === 6) return hour < 20;
  return false;
}

export const FREEZE_START_HOUR = 4 * 24 + 20; // hours since Monday 00:00 ET
export const FREEZE_END_HOUR = 6 * 24 + 20;
export const WEEK_HOURS = 7 * 24;
export const hourOfWeek = (c: EtClock) => c.weekday * 24 + c.hour + c.minute / 60;
