export type RepayAmountInput = {
  chunkRaw: bigint; // what the decision engine wants to repay
  debtRaw: bigint; // spoke.getUserTotalDebt — never pull more than can actually be repaid
  allowanceRaw: bigint; // USDC.allowance(user, agent) — the user's own on-chain budget
  balanceRaw: bigint; // USDC.balanceOf(user) — transferFrom would revert above this
  capRaw: bigint; // per-transaction cap, must match the CDP Policy's `value <= cap`
};

/** Smallest of all limits. 0n means "nothing can be pulled", and the caller must skip. */
export function computeRepayAmountRaw(i: RepayAmountInput): bigint {
  return [i.chunkRaw, i.debtRaw, i.allowanceRaw, i.balanceRaw, i.capRaw].reduce((a, b) => (b < a ? b : a));
}
