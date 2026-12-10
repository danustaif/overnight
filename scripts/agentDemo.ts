// Shows the agent reasoning on live mainnet price data, with no wallet and no transaction.
// The loan is hypothetical (flags below); collateral prices, volatility and the freeze clock are real.
//   npm run agent-demo -- --hf 1.04 --debt 40 --budget 25 --reserve 5
import "dotenv/config";
import { parseArgs } from "node:util";
import { AAVE_V4_BASE } from "../src/config.js";
import { collateralView, dropToLiquidationPct, hoursUntilOracleResumes, type Observation } from "../src/perception.js";
import { decide, sizeRepay } from "../src/decisionEngine.js";
import { think, AGENT_MODEL } from "../src/agentBrain.js";

const { values } = parseArgs({
  options: {
    hf: { type: "string", default: "1.04" },
    threshold: { type: "string", default: "1.08" },
    debt: { type: "string", default: "40" },
    budget: { type: "string", default: "25" },
    reserve: { type: "string", default: "5" }, // 5 = NVDA on the mag7 spoke
    cap: { type: "string", default: "10" },
  },
});

async function main() {
  const hf = Number(values.hf), threshold = Number(values.threshold);
  const frozen = hoursUntilOracleResumes() > 0;
  const hours = frozen ? hoursUntilOracleResumes() : 48; // outside a freeze, pretend a full weekend
  const c = await collateralView(AAVE_V4_BASE.mag7SpokeCandidate, Number(values.reserve), hours);
  const obs: Observation = {
    healthFactor: hf,
    threshold,
    dropToLiquidationPct: dropToLiquidationPct(hf),
    debtUsdc: Number(values.debt),
    budgetUsdc: Number(values.budget),
    oracleFrozen: frozen,
    simulatedFreeze: !frozen,
    hoursUntilOracleResumes: Math.round(hours * 10) / 10,
    collateral: [c],
    worstGapMove2SigmaPct: c.gapMove2SigmaPct,
  };
  const decision = decide({ healthFactor: hf, isFreezeWindow: true, remainingBudgetUsd: obs.budgetUsdc, safetyThreshold: threshold });
  console.log("Observation (live feed data):", JSON.stringify(obs, null, 2));
  console.log(`\nGuardrail mode: ${decision.action} (${decision.reason})`);
  if (decision.action === "noop") return;

  console.log(`Asking ${AGENT_MODEL}…`);
  const t0 = Date.now();
  const thought = await think(decision.action === "watch" ? "watch" : "must_act", obs, Number(values.cap));
  console.log(`\nAgent (${thought.model}, ${((Date.now() - t0) / 1000).toFixed(1)}s):`, JSON.stringify(thought.plan, null, 2));
  if (decision.action === "repay") {
    const sized = sizeRepay({ healthFactor: hf, threshold, debtUsdc: obs.debtUsdc, proposal: { action: thought.plan.action, targetHealthFactor: thought.plan.target_health_factor } });
    console.log("\nAfter guardrails:", sized, `(then capped at ${values.cap} USDC per transaction and the real allowance/balance/debt)`);
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exit(1);
});
