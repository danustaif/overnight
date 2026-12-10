// The guardrails. The LLM (agentBrain.ts) proposes; these pure functions decide what is allowed.
// Every amount they return is still capped again by computeRepayAmountRaw (debt, allowance,
// balance, per-tx cap) and, on-chain, by the CDP Policy.

export type DecisionInput = {
  healthFactor: number; // 1.0 = exactly at liquidation threshold
  isFreezeWindow: boolean; // true when the Chainlink equity oracle is frozen (SOT Section 1)
  remainingBudgetUsd: number; // what the agent could still pull: min(user's allowance, user's USDC balance)
  safetyThreshold?: number; // per user (users.safety_threshold); defaults to SAFETY_THRESHOLD
};

export type Decision =
  | { action: "repay"; amountUsd: number; reason: string }
  | { action: "watch"; reason: string } // close to the threshold: the agent assesses, moves no funds
  | { action: "noop"; reason: string };

export const SAFETY_THRESHOLD = 1.08;
/** Above threshold but within 25% of it, the agent writes a risk assessment (no funds move). */
export const WATCH_BAND = 1.25;
/** The agent may not aim higher than this: repaying more than needed spends the user's USDC for nothing. */
export const MAX_TARGET_HF = 3;

// ponytail: the fixed chunk is the floor and the no-LLM fallback. The agent sizes above it from a
// target health factor; computeRepayAmountRaw caps every amount at debt, allowance, balance and cap.
export const REPAY_CHUNK_USD = 2;

export function decide(input: DecisionInput): Decision {
  const threshold = input.safetyThreshold ?? SAFETY_THRESHOLD;
  if (input.remainingBudgetUsd <= 0) {
    return { action: "noop", reason: "No budget left: USDC allowance or balance is 0" };
  }
  if (!input.isFreezeWindow) {
    return { action: "noop", reason: "Oracle is live (market open). No action needed" };
  }
  if (input.healthFactor >= threshold) {
    if (input.healthFactor < threshold * WATCH_BAND) {
      return { action: "watch", reason: `Health factor ${input.healthFactor.toFixed(3)} is close to your threshold ${threshold} during an oracle freeze` };
    }
    return { action: "noop", reason: `Health factor ${input.healthFactor.toFixed(3)} is above your threshold ${threshold}` };
  }
  const amountUsd = Math.min(REPAY_CHUNK_USD, input.remainingBudgetUsd);
  return { action: "repay", amountUsd, reason: `Health factor ${input.healthFactor.toFixed(3)} is below ${threshold} during an oracle freeze` };
}

/**
 * USDC to repay so HF reaches `target`: HF scales inversely with debt, HF' = HF·D/(D−r) ⇒ r = D·(1 − HF/target).
 * Exact when the debt is all USDC (the only borrow this app supports).
 */
export function repayForTargetHf(hf: number, debtUsdc: number, target: number): number {
  if (!(target > hf) || debtUsdc <= 0) return 0;
  return Math.min(debtUsdc, debtUsdc * (1 - hf / target));
}

export type AgentProposal = { action: "repay" | "hold"; targetHealthFactor: number };

export type SizedRepay = {
  amountUsd: number;
  targetHf: number | null;
  source: "agent" | "rule";
  note?: string; // set whenever a guardrail changed what the agent proposed
};

/**
 * Turns the agent's proposal into an amount, only ever called below the user's threshold during a
 * freeze. The agent decides how far to restore; it cannot skip the repay or aim past MAX_TARGET_HF.
 */
export function sizeRepay(i: { healthFactor: number; threshold: number; debtUsdc: number; proposal: AgentProposal | null }): SizedRepay {
  const floor = REPAY_CHUNK_USD;
  if (!i.proposal) return { amountUsd: floor, targetHf: null, source: "rule", note: "Agent unavailable, fixed rule used" };
  if (i.proposal.action === "hold") {
    return { amountUsd: floor, targetHf: null, source: "rule", note: "Agent proposed to hold below your threshold; the minimum repay ran anyway" };
  }
  const asked = i.proposal.targetHealthFactor;
  const target = Math.min(MAX_TARGET_HF, Math.max(Number.isFinite(asked) ? asked : 0, i.threshold));
  const amountUsd = Math.max(floor, repayForTargetHf(i.healthFactor, i.debtUsdc, target));
  return {
    amountUsd,
    targetHf: target,
    source: "agent",
    note: target !== asked ? `Target ${asked} was outside the allowed range, used ${target}` : undefined,
  };
}
