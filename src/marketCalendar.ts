import { MarCal } from "marcal";

const marCal = new MarCal();

export type EtClock = { weekday: number; hour: number; minute: number }; // weekday: 0 = Monday … 6 = Sunday

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Wall-clock time in New York (handles EST/EDT), via Intl rather than a fixed UTC offset. */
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

/**
 * Chainlink's tokenized-equity feeds publish Sunday 20:00 to Friday 20:00 ET and hold the last
 * price in between (SOT Section 1). True inside that weekend gap.
 */
export function inWeekendFreeze({ weekday, hour }: EtClock): boolean {
  if (weekday === 4) return hour >= 20; // Friday from 20:00
  if (weekday === 5) return true; // Saturday
  if (weekday === 6) return hour < 20; // Sunday until 20:00
  return false;
}

/**
 * Weekend gap from the exact ET schedule, plus NYSE holidays. marcal has no holiday-only check,
 * so a weekday on which isHolidayOrWeekend() is true is treated as a holiday.
 * ponytail: holidays are whole calendar days here; the feed's real holiday hours may be shifted
 * by up to 4h. Upgrade path: also treat a stale Chainlink updatedAt as frozen.
 */
export function isOracleFreezeWindow(now: Date = new Date()): boolean {
  const clock = etClock(now);
  if (inWeekendFreeze(clock)) return true;
  return clock.weekday <= 4 && marCal.isHolidayOrWeekend();
}
