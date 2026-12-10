// The reasoning step. Claude reads the observation and proposes how far to restore the loan's
// health; it never moves funds itself. decisionEngine.sizeRepay bounds the proposal, then the
// executor, computeRepayAmountRaw and the CDP Policy bound it again.
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { repayForTargetHf, MAX_TARGET_HF, REPAY_CHUNK_USD } from "./decisionEngine.js";
import type { Observation } from "./perception.js";

export const AGENT_MODEL = process.env.AGENT_MODEL || "claude-opus-5-5";

const Plan = z.object({
  action: z.enum(["repay", "hold"]).describe("repay = restore health now; hold = do nothing this check"),
  target_health_factor: z.number().describe(`Health factor to restore to with this repay, between the user's threshold and ${MAX_TARGET_HF}`),
  summary: z.string().describe("One plain sentence for the loan owner: what you did or will do and why. Max 200 characters."),
  reasoning: z.string().describe("2 to 4 sentences: the numbers you weighed (gap risk, cushion, budget, time left) and the trade-off."),
});
export type Plan = z.infer<typeof Plan>;
export type Thought = { plan: Plan; model: string };

const SYSTEM = `You are the risk agent of Overnight Guardian. You protect one Aave V4 loan on Base whose collateral is tokenized US stocks and whose debt is USDC.

Why you exist: while US markets are closed (weekends, holidays) the Chainlink price feeds Aave uses stop updating, so Aave keeps valuing the collateral at Friday's price. When trading resumes the price can jump in one step (a gap), and a loan close to its limit is liquidated before anyone can react. The owner pre-approved a USDC budget that you may use to repay part of the debt during that window. Repaying does not lose the owner money: it converts their idle USDC into less debt. But it spends money they may want for something else, so restore only as much safety as the risk justifies.

How to judge:
- Health factor (HF) 1.0 means liquidation. "dropToLiquidationPct" is how far collateral prices can fall before that.
- "gapMove2SigmaPct" is a rough 2-sigma price move over the hours until the oracle resumes, from each feed's own recent volatility. A cushion smaller than that move is not safe.
- A target HF whose cushion comfortably covers the worst 2-sigma move is usually enough. Do not spend the whole budget when a smaller repay covers the risk.
- Each transaction is capped (maxRepayPerTxUsdc). A larger target is reached over several checks, about 5 minutes apart.
- Code enforces every limit after you: budget, debt, per-transaction cap, and a minimum repay of ${REPAY_CHUNK_USD} USDC whenever HF is below the owner's threshold. You cannot move funds above the threshold; in "watch" mode answer "hold" and give your assessment.

Write the summary to the owner in plain words, no jargon beyond "health factor". Never invent numbers that are not in the input.`;

let client: Anthropic | null = null;

/** Off when explicitly disabled; any failure in think() falls back to the fixed rule. */
export const agentEnabled = () => process.env.AGENT_LLM !== "off";

export async function think(mode: "must_act" | "watch", obs: Observation, maxRepayPerTxUsdc: number): Promise<Thought> {
  client ??= new Anthropic({ timeout: 60_000, maxRetries: 1 });

  // Precomputed so the model weighs options instead of doing arithmetic.
  const options = [obs.threshold + 0.05, 1.2, 1.35, 1.5, 2, MAX_TARGET_HF]
    .filter((t) => t > obs.healthFactor && t >= obs.threshold && t <= MAX_TARGET_HF)
    .map((t) => {
      const repay = repayForTargetHf(obs.healthFactor, obs.debtUsdc, t);
      return {
        targetHealthFactor: Number(t.toFixed(2)),
        repayUsdc: Number(repay.toFixed(2)),
        cushionPct: Number(((1 - 1 / t) * 100).toFixed(1)),
        withinBudget: repay <= obs.budgetUsdc,
        transactionsNeeded: Math.max(1, Math.ceil(repay / maxRepayPerTxUsdc)),
      };
    });

  const res = await client.beta.messages.parse({
    model: AGENT_MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "medium", format: betaZodOutputFormat(Plan) },
    system: SYSTEM,
    messages: [{ role: "user", content: JSON.stringify({ mode, observation: obs, maxRepayPerTxUsdc, options }) }],
  });
  if (res.stop_reason === "refusal") throw new Error("model declined");
  if (!res.parsed_output) throw new Error(`no structured output (stop_reason ${res.stop_reason})`);
  return { plan: res.parsed_output, model: res.model };
}
