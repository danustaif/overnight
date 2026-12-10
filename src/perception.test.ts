import { test } from "node:test";
import assert from "node:assert/strict";
import { dailyVolPct, gapMove2SigmaPct, dropToLiquidationPct, hoursUntilOracleResumes } from "./perception.js";

test("dropToLiquidationPct: HF 1.25 can fall 20%", () => {
  assert.ok(Math.abs(dropToLiquidationPct(1.25) - 20) < 1e-9);
  assert.equal(dropToLiquidationPct(0.9), 0);
});

test("dailyVolPct: constant 1% moves every 6h over 3 days ≈ 2% per day", () => {
  const pts = [];
  let p = 100;
  for (let i = 0; i < 13; i++) { pts.push({ price: p, t: 1_000_000 - i * 6 * 3600 }); p *= i % 2 ? 1.01 : 0.99; }
  const v = dailyVolPct(pts)!;
  assert.ok(v > 1.9 && v < 2.1, `got ${v}`);
  assert.equal(dailyVolPct(pts.slice(0, 5)), null); // too few points
});

test("gapMove2SigmaPct scales with sqrt(time)", () => {
  assert.ok(Math.abs(gapMove2SigmaPct(2, 96) - 8) < 1e-9); // 2σ·sqrt(4 days) = 2·2·2
});

test("hoursUntilOracleResumes: Saturday noon ET → Sunday 20:00 ET is 32h", () => {
  const satNoonEt = new Date("2026-12-12T17:00:00Z"); // EST = UTC−5
  assert.equal(hoursUntilOracleResumes(satNoonEt), 32);
  assert.equal(hoursUntilOracleResumes(new Date("2026-12-09T17:00:00Z")), 0); // Wednesday
});
