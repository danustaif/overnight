import { test } from "node:test";
import assert from "node:assert/strict";
import { etClock, inWeekendFreeze } from "./marketCalendar.js";

const at = (weekday: number, hour: number, minute = 0) => inWeekendFreeze({ weekday, hour, minute });

test("freeze starts Friday 20:00 ET, not at midnight", () => {
  assert.equal(at(4, 19, 59), false);
  assert.equal(at(4, 20), true);
});

test("all of Saturday is frozen", () => {
  assert.equal(at(5, 0), true);
  assert.equal(at(5, 12), true);
});

test("freeze ends Sunday 20:00 ET, not at midnight", () => {
  assert.equal(at(6, 19, 59), true);
  assert.equal(at(6, 20), false);
});

test("weekdays are live", () => {
  assert.equal(at(0, 9), false);
  assert.equal(at(2, 23), false);
});

test("etClock converts to New York time, including daylight saving", () => {
  // 2026-12-12 01:30 UTC is Friday 20:30 EST (UTC-5)
  assert.deepEqual(etClock(new Date("2026-12-12T01:30:00Z")), { weekday: 4, hour: 20, minute: 30 });
  // 2026-07-10 23:59 UTC is Friday 19:59 EDT (UTC-4)
  assert.deepEqual(etClock(new Date("2026-07-10T23:59:00Z")), { weekday: 4, hour: 19, minute: 59 });
});
