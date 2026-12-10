import { test } from "node:test";
import assert from "node:assert/strict";
import { computeRepayAmountRaw } from "./repayAmount.js";

const base = { chunkRaw: 2_000_000n, debtRaw: 400_000n, allowanceRaw: 5_000_000n, balanceRaw: 9_000_000n, capRaw: 10_000_000n };

test("never pulls more than the user's actual debt", () => {
  assert.equal(computeRepayAmountRaw(base), 400_000n);
});

test("respects the user's on-chain allowance (their budget)", () => {
  assert.equal(computeRepayAmountRaw({ ...base, debtRaw: 9_000_000n, allowanceRaw: 1_500_000n }), 1_500_000n);
});

test("respects the user's USDC balance, so transferFrom can't revert on funds", () => {
  assert.equal(computeRepayAmountRaw({ ...base, debtRaw: 9_000_000n, balanceRaw: 300_000n }), 300_000n);
});

test("respects the policy cap", () => {
  assert.equal(computeRepayAmountRaw({ ...base, chunkRaw: 50_000_000n, debtRaw: 50_000_000n, allowanceRaw: 50_000_000n, balanceRaw: 50_000_000n }), 10_000_000n);
});

test("returns 0 when allowance was revoked", () => {
  assert.equal(computeRepayAmountRaw({ ...base, allowanceRaw: 0n }), 0n);
});
