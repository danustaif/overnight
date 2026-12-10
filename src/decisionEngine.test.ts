import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, SAFETY_THRESHOLD, REPAY_CHUNK_USD } from "./decisionEngine.js";

test("no-op when market is open, even with a dangerously low health factor", () => {
  const d = decide({ healthFactor: 1.0, isFreezeWindow: false, remainingBudgetUsd: 10 });
  assert.equal(d.action, "noop");
});

test("no-op when health factor is safely above threshold during freeze", () => {
  const d = decide({ healthFactor: 1.5, isFreezeWindow: true, remainingBudgetUsd: 10 });
  assert.equal(d.action, "noop");
});

test("repays when health factor is below threshold during freeze", () => {
  const d = decide({ healthFactor: 1.02, isFreezeWindow: true, remainingBudgetUsd: 10 });
  assert.equal(d.action, "repay");
  if (d.action === "repay") assert.equal(d.amountUsd, REPAY_CHUNK_USD);
});

test("repay amount is capped by remaining budget, not the fixed chunk", () => {
  const d = decide({ healthFactor: 1.02, isFreezeWindow: true, remainingBudgetUsd: 0.5 });
  assert.equal(d.action, "repay");
  if (d.action === "repay") assert.equal(d.amountUsd, 0.5);
});

test("no-op when budget is exhausted, even in a dangerous freeze-window scenario", () => {
  const d = decide({ healthFactor: 0.9, isFreezeWindow: true, remainingBudgetUsd: 0 });
  assert.equal(d.action, "noop");
});

test("uses the user's own threshold when set", () => {
  assert.equal(decide({ healthFactor: 1.5, isFreezeWindow: true, remainingBudgetUsd: 10, safetyThreshold: 2 }).action, "repay");
  assert.equal(decide({ healthFactor: 1.05, isFreezeWindow: true, remainingBudgetUsd: 10, safetyThreshold: 1.02 }).action, "watch"); // above threshold, inside the watch band: assess only
});

test("boundary: health factor exactly at threshold does not repay (strict safety margin)", () => {
  const d = decide({ healthFactor: SAFETY_THRESHOLD, isFreezeWindow: true, remainingBudgetUsd: 10 });
  assert.equal(d.action, "watch");
});

// ---------- agent guardrails ----------
import { WATCH_BAND, MAX_TARGET_HF, repayForTargetHf, sizeRepay } from "./decisionEngine.js";

test("close to the threshold during a freeze: watch, never repay", () => {
  const d = decide({ healthFactor: 1.08 * WATCH_BAND - 0.01, isFreezeWindow: true, remainingBudgetUsd: 10 });
  assert.equal(d.action, "watch");
});

test("repayForTargetHf restores exactly the target (HF' = HF·D/(D−r))", () => {
  const r = repayForTargetHf(1.05, 100, 1.5);
  assert.ok(Math.abs((1.05 * 100) / (100 - r) - 1.5) < 1e-9);
  assert.equal(repayForTargetHf(1.6, 100, 1.5), 0); // already above target
});

test("agent proposal sizes the repay toward its target", () => {
  const s = sizeRepay({ healthFactor: 1.05, threshold: 1.08, debtUsdc: 100, proposal: { action: "repay", targetHealthFactor: 1.5 } });
  assert.equal(s.source, "agent");
  assert.equal(s.targetHf, 1.5);
  assert.ok(Math.abs(s.amountUsd - 30) < 1e-9);
});

test("agent cannot skip a needed repay: hold below threshold still repays the floor", () => {
  const s = sizeRepay({ healthFactor: 1.0, threshold: 1.08, debtUsdc: 100, proposal: { action: "hold", targetHealthFactor: 1.2 } });
  assert.equal(s.amountUsd, REPAY_CHUNK_USD);
  assert.equal(s.source, "rule");
  assert.ok(s.note);
});

test("agent target is clamped to [threshold, MAX_TARGET_HF], NaN included", () => {
  const high = sizeRepay({ healthFactor: 1.0, threshold: 1.08, debtUsdc: 100, proposal: { action: "repay", targetHealthFactor: 50 } });
  assert.equal(high.targetHf, MAX_TARGET_HF);
  assert.ok(high.amountUsd <= 100);
  const nan = sizeRepay({ healthFactor: 1.0, threshold: 1.08, debtUsdc: 100, proposal: { action: "repay", targetHealthFactor: NaN } });
  assert.equal(nan.targetHf, 1.08);
  assert.ok(Math.abs(nan.amountUsd - 100 * (1 - 1 / 1.08)) < 1e-9); // falls back to the threshold itself
  const tiny = sizeRepay({ healthFactor: 1.07, threshold: 1.08, debtUsdc: 10, proposal: { action: "repay", targetHealthFactor: 1.08 } });
  assert.equal(tiny.amountUsd, REPAY_CHUNK_USD); // below the floor → floor
});

test("no agent (no key / error): fixed rule chunk", () => {
  const s = sizeRepay({ healthFactor: 1.0, threshold: 1.08, debtUsdc: 100, proposal: null });
  assert.deepEqual([s.amountUsd, s.source], [REPAY_CHUNK_USD, "rule"]);
});
