import { formatUnits, parseUnits, type Address } from "viem";
import { config, AAVE_V4_BASE, USDC_BASE, USDC_DECIMALS } from "./config.js";
import { getUserAccountData, getUserFundingState, findReserveId, verifySpokeBelongsToHub, stateAtTx } from "./chainReader.js";
import { isOracleFreezeWindow } from "./marketCalendar.js";
import { decide, sizeRepay } from "./decisionEngine.js";
import { observe } from "./perception.js";
import { think, agentEnabled, AGENT_MODEL } from "./agentBrain.js";
import { computeRepayAmountRaw } from "./repayAmount.js";
import { executeProtectiveRepay } from "./repayExecutor.js";
import { getAgentAccount, syncPolicy, capRaw } from "./cdp.js";
import { migrate, listActiveUsers, isKilled, heartbeat, recordCheck, logEvent, closeDb, type UserRow } from "./db.js";

const POLL_INTERVAL_SECONDS = Number(process.env.POLL_INTERVAL_SECONDS ?? "300");
const SPOKE = AAVE_V4_BASE.mag7SpokeCandidate;
const usdc = (raw: bigint) => formatUnits(raw, USDC_DECIMALS);
// ponytail: in-memory throttle for "watch" assessments; a restart may assess once more, harmless.
const lastAssessment = new Map<string, number>();

async function checkUser(u: UserRow, agent: Address, usdcReserveId: number, marketFrozen: boolean) {
  const [account, funding] = await Promise.all([
    getUserAccountData(SPOKE, u.address),
    getUserFundingState(u.address, agent, usdcReserveId),
  ]);
  const hf = account.healthFactor;

  if (!funding.giverApproved) return recordCheck(u.address, hf, "Inactive: Aave position manager approval is missing");
  if (funding.allowanceRaw === 0n) return recordCheck(u.address, hf, "Inactive: USDC allowance to the agent is 0");

  const pullable = funding.allowanceRaw < funding.balanceRaw ? funding.allowanceRaw : funding.balanceRaw;
  const threshold = Number(u.safety_threshold);
  const simulated = u.simulate_freeze && !marketFrozen;
  const decision = decide({
    healthFactor: hf,
    isFreezeWindow: marketFrozen || u.simulate_freeze,
    remainingBudgetUsd: Number(usdc(pullable)),
    safetyThreshold: threshold,
  });
  if (decision.action === "noop") return recordCheck(u.address, hf, decision.reason);

  // Perceive: Aave's own price sources, their recent volatility, time until the oracle resumes.
  const obs = await observe({
    spokeAddress: SPOKE,
    user: u.address,
    usdcReserveId,
    healthFactor: hf,
    threshold,
    debtUsdc: Number(usdc(funding.debtRaw)),
    budgetUsdc: Number(usdc(pullable)),
    oracleFrozen: marketFrozen,
    simulatedFreeze: simulated,
  }).catch((err) => {
    console.warn(`[agent] perception failed for ${u.address}: ${(err as Error).message}`);
    return null;
  });

  // Reason: Claude proposes. Any failure (no key, timeout, refusal) leaves `thought` null → fixed rule.
  const reasonWith = async (mode: "must_act" | "watch") => {
    if (!obs || !agentEnabled()) return null;
    try {
      return await think(mode, obs, config.maxRepayPerTxUsd);
    } catch (err) {
      console.warn(`[agent] reasoning failed for ${u.address}, using the fixed rule: ${(err as Error).message}`);
      return null;
    }
  };

  if (decision.action === "watch") {
    // Close to the threshold: assess and tell the owner, move nothing. At most once an hour per wallet.
    const last = lastAssessment.get(u.address) ?? 0;
    if (Date.now() - last < 60 * 60_000) return recordCheck(u.address, hf, decision.reason);
    lastAssessment.set(u.address, Date.now());
    const thought = await reasonWith("watch");
    if (thought) {
      await logEvent(u.address, "AGENT_ASSESSMENT", {
        summary: thought.plan.summary,
        reasoning: thought.plan.reasoning,
        model: thought.model,
        healthFactor: hf,
        threshold,
        observation: obs,
        simulatedFreeze: simulated,
      });
    }
    return recordCheck(u.address, hf, thought?.plan.summary ?? decision.reason);
  }

  const thought = await reasonWith("must_act");
  // Bound: the guardrails turn the proposal into an amount (floor, max target); never skip a needed repay.
  const sized = sizeRepay({
    healthFactor: hf,
    threshold,
    debtUsdc: Number(usdc(funding.debtRaw)),
    proposal: thought ? { action: thought.plan.action, targetHealthFactor: thought.plan.target_health_factor } : null,
  });

  const amountRaw = computeRepayAmountRaw({
    chunkRaw: parseUnits(sized.amountUsd.toFixed(USDC_DECIMALS), USDC_DECIMALS),
    debtRaw: funding.debtRaw,
    allowanceRaw: funding.allowanceRaw,
    balanceRaw: funding.balanceRaw,
    capRaw: capRaw(),
  });
  if (amountRaw === 0n) {
    await logEvent(u.address, "REPAY_SKIPPED", { reason: "nothing to pull (no debt, allowance or balance)", healthFactor: hf });
    return recordCheck(u.address, hf, "Repay needed, but there is no debt, allowance or balance to use");
  }

  const result = await executeProtectiveRepay(agent, u.address, usdcReserveId, amountRaw);
  // A repaid result always has [pull, approve, repay] first; read the position as of the repay's block.
  const after = result.status === "repaid"
    ? await stateAtTx(SPOKE, u.address, usdcReserveId, result.txHashes[2] as `0x${string}`)
        .then((s) => ({ healthFactor: s.healthFactor, debtUsdc: usdc(s.debtRaw), block: Number(s.blockNumber) }))
        .catch(() => null)
    : null;
  await logEvent(u.address, `REPAY_${result.status.toUpperCase()}`, {
    reason: thought?.plan.summary ?? decision.reason,
    // The full decision trail: what the agent saw, what it proposed, and what the guardrails changed.
    agent: thought
      ? { model: thought.model, action: thought.plan.action, targetHealthFactor: thought.plan.target_health_factor, reasoning: thought.plan.reasoning }
      : null,
    // The agent's text names its intended amount; say so when the hard caps cut it down.
    sizing:
      Number(usdc(amountRaw)) < sized.amountUsd - 0.005
        ? { ...sized, note: [sized.note, `Capped to ${usdc(amountRaw)} USDC by your budget, balance, debt or the per-transaction limit`].filter(Boolean).join(". ") }
        : sized,
    observation: obs,
    healthFactor: hf,
    debtUsdc: usdc(funding.debtRaw),
    after,
    threshold,
    amountUsdc: usdc(amountRaw),
    simulatedFreeze: simulated, // demo override, recorded so it can never pass as a real freeze
    txHashes: result.txHashes,
    error: result.error,
  });

  // users.last_health_factor keeps the pre-repay reading: a "latest" re-read right after a repay can
  // still return the pre-repay state on a load-balanced RPC (seen on mainnet). `after` above is block-pinned.
  const label = { dry_run: "Dry run: would repay", repaid: "Repaid", refunded: "Repay failed, funds returned:", failed: "Repay FAILED:" }[result.status];
  await recordCheck(u.address, hf, `${label} ${usdc(amountRaw)} USDC${result.error ? ` (${result.error})` : ""}`);
}

async function tick(agent: Address, usdcReserveId: number, syncedUsers: string): Promise<string> {
  const killed = await isKilled();
  await heartbeat({ agent, dryRun: config.dryRun, killed, intervalSeconds: POLL_INTERVAL_SECONDS });
  if (killed) return syncedUsers;

  const users = await listActiveUsers();
  const key = users.map((u) => u.address).join(",");
  if (key !== syncedUsers) {
    // The CDP Policy is what actually limits the agent, so it must track the user list.
    await syncPolicy(users.map((u) => u.address));
    await logEvent(null, "POLICY_SYNCED", { activeUsers: users.length });
  }

  const marketFrozen = isOracleFreezeWindow();
  // One user at a time: every transaction comes from the same agent account, so running users
  // in parallel would race on its nonce.
  for (const u of users) {
    try {
      await checkUser(u, agent, usdcReserveId, marketFrozen);
    } catch (err) {
      const message = (err as Error).message.slice(0, 500);
      await logEvent(u.address, "CHECK_ERROR", { message });
      await recordCheck(u.address, NaN, `Check failed: ${message.slice(0, 120)}`);
    }
  }
  return key;
}

async function main() {
  await migrate();
  if (!(await verifySpokeBelongsToHub(AAVE_V4_BASE.equitiesHub, 0n, SPOKE))) {
    throw new Error(`Spoke ${SPOKE} is not registered under Equities Hub. Refusing to start.`);
  }
  const agent = (await getAgentAccount()).address as Address;
  const usdcReserveId = await findReserveId(SPOKE, USDC_BASE);
  await logEvent(null, "WORKER_START", {
    agent,
    dryRun: config.dryRun,
    usdcReserveId,
    maxRepayPerTxUsd: config.maxRepayPerTxUsd,
    intervalSeconds: POLL_INTERVAL_SECONDS,
    reasoning: agentEnabled() ? AGENT_MODEL : "off (fixed rule)",
  });

  let stopping = false;
  let wake: (() => void) | null = null;
  const stop = () => {
    stopping = true;
    wake?.();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  let syncedUsers = "<never synced>"; // forces a sync on the first tick, even with zero users
  while (!stopping) {
    try {
      syncedUsers = await tick(agent, usdcReserveId, syncedUsers);
    } catch (err) {
      await logEvent(null, "WORKER_ERROR", { message: (err as Error).message.slice(0, 500) }).catch(() => {});
    }
    if (process.env.RUN_ONCE === "true") break;
    await new Promise<void>((resolve) => {
      wake = resolve;
      setTimeout(resolve, POLL_INTERVAL_SECONDS * 1000);
    });
  }
  await logEvent(null, "WORKER_STOP", {}).catch(() => {});
  await closeDb();
}

main().catch(async (err) => {
  console.error(err);
  await closeDb();
  process.exit(1);
});
