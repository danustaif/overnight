// What the agent sees before it decides. Everything is read on-chain from the same sources Aave
// uses: the spoke's own oracle → the Chainlink feed per reserve → that feed's recent rounds.
import { parseAbi, type Address } from "viem";
import { client } from "./chainReader.js";
import { spokeAbi, aaveOracleAbi, chainlinkAggregatorAbi } from "./abi.js";
import { isOracleFreezeWindow } from "./marketCalendar.js";

const spoke = parseAbi(spokeAbi);
const oracleAbi = parseAbi(aaveOracleAbi);
const aggregator = parseAbi(chainlinkAggregatorAbi);

/** Feed rounds used for volatility. ~300 rounds is 2-3 days of a busy equity feed. */
const HISTORY_ROUNDS = 300;

export type CollateralView = {
  symbol: string; // from the feed's description, e.g. "NVDA"
  reserveId: number;
  priceUsd: number;
  feedAgeMinutes: number; // minutes since Aave's price source last moved
  dailyVolPct: number | null; // realized, from the feed's own recent rounds
  gapMove2SigmaPct: number | null; // a 2-sigma move over the time left until the oracle resumes
};

export type Observation = {
  healthFactor: number;
  threshold: number;
  dropToLiquidationPct: number; // how far collateral prices can fall before HF hits 1.0
  debtUsdc: number;
  budgetUsdc: number; // what the agent may still pull: min(allowance, balance)
  oracleFrozen: boolean;
  simulatedFreeze: boolean;
  hoursUntilOracleResumes: number;
  collateral: CollateralView[];
  worstGapMove2SigmaPct: number | null;
};

// ---------- pure math (unit-tested) ----------

/** Price drop that takes HF to exactly 1.0, assuming all collateral moves together. */
export const dropToLiquidationPct = (hf: number) => (hf > 1 ? (1 - 1 / hf) * 100 : 0);

/**
 * Realized volatility per calendar day from (price, time) points, newest first.
 * ponytail: calendar-time, so overnight and weekend gaps count as quiet time; good enough for a
 * 2-sigma risk hint the agent weighs, not for pricing. Upgrade path: trading-time weighting.
 */
export function dailyVolPct(all: { price: number; t: number }[]): number | null {
  // Feeds tick every few minutes; summing tiny tick-to-tick wiggles overstates volatility
  // (microstructure noise). Keep at most one point per hour.
  const points: typeof all = [];
  for (const p of all) if (!points.length || points[points.length - 1].t - p.t >= 3600) points.push(p);
  if (points.length < 10) return null;
  let sumSq = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const r = Math.log(points[i].price / points[i + 1].price);
    sumSq += r * r;
  }
  const days = (points[0].t - points[points.length - 1].t) / 86_400;
  return days > 0.25 ? Math.sqrt(sumSq / days) * 100 : null;
}

export const gapMove2SigmaPct = (dailyVol: number, hours: number) => 2 * dailyVol * Math.sqrt(Math.max(hours, 1) / 24);

/** Steps forward in 15-minute increments until the freeze window ends (0 when not frozen). */
export function hoursUntilOracleResumes(now: Date = new Date()): number {
  const step = 15 * 60 * 1000;
  for (let t = now.getTime(), n = 0; n < 6 * 24 * 4; t += step, n++) {
    if (!isOracleFreezeWindow(new Date(t))) return (t - now.getTime()) / 3_600_000;
  }
  return 144;
}

// ---------- chain reads ----------

let oracleAddress: Address | null = null;
let reserveCount = 0;
// Feed history is the same for every user, so one read per feed per tick (5-minute cache).
const feedCache = new Map<Address, { at: number; view: Omit<CollateralView, "reserveId" | "gapMove2SigmaPct"> }>();

async function readFeed(feed: Address) {
  const hit = feedCache.get(feed);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.view;

  const [latest, decimals, description] = await Promise.all([
    client.readContract({ address: feed, abi: aggregator, functionName: "latestRoundData" }),
    client.readContract({ address: feed, abi: aggregator, functionName: "decimals" }),
    client.readContract({ address: feed, abi: aggregator, functionName: "description" }).catch(() => "?"),
  ]);
  const scale = 10 ** Number(decimals);
  // Rounds below the current phase start fail and are dropped (allowFailure).
  const ids = Array.from({ length: HISTORY_ROUNDS }, (_, i) => latest[0] - BigInt(i + 1)).filter((id) => id > 0n);
  const rounds = await client.multicall({
    contracts: ids.map((id) => ({ address: feed, abi: aggregator, functionName: "getRoundData", args: [id] }) as const),
    batchSize: 64_000,
  });
  const points = [{ price: Number(latest[1]) / scale, t: Number(latest[3]) }];
  for (const r of rounds) {
    if (r.status !== "success") continue;
    const [, answer, , updatedAt] = r.result as readonly [bigint, bigint, bigint, bigint, bigint];
    if (updatedAt > 0n && answer > 0n) points.push({ price: Number(answer) / scale, t: Number(updatedAt) });
  }

  const view = {
    symbol: String(description).replace(/^Coinbase\s+/i, "").replace(/\s*\/\s*USD$/i, ""),
    priceUsd: points[0].price,
    feedAgeMinutes: Math.round((Date.now() / 1000 - points[0].t) / 60),
    dailyVolPct: dailyVolPct(points),
  };
  feedCache.set(feed, { at: Date.now(), view });
  return view;
}

async function ensureSpokeInfo(spokeAddress: Address) {
  if (!oracleAddress) {
    oracleAddress = await client.readContract({ address: spokeAddress, abi: spoke, functionName: "ORACLE" });
    reserveCount = Number(await client.readContract({ address: spokeAddress, abi: spoke, functionName: "getReserveCount" }));
  }
  return oracleAddress;
}

/** One collateral reserve as Aave prices it, with its volatility over `hours` of frozen oracle. */
export async function collateralView(spokeAddress: Address, reserveId: number, hours: number): Promise<CollateralView> {
  const oracle = await ensureSpokeInfo(spokeAddress);
  const feed = await client.readContract({ address: oracle, abi: oracleAbi, functionName: "getReserveSource", args: [BigInt(reserveId)] });
  const v = await readFeed(feed);
  return { ...v, reserveId, gapMove2SigmaPct: v.dailyVolPct === null ? null : gapMove2SigmaPct(v.dailyVolPct, hours) };
}

export async function observe(args: {
  spokeAddress: Address;
  user: Address;
  usdcReserveId: number;
  healthFactor: number;
  threshold: number;
  debtUsdc: number;
  budgetUsdc: number;
  oracleFrozen: boolean;
  simulatedFreeze: boolean;
}): Promise<Observation> {
  await ensureSpokeInfo(args.spokeAddress);
  const ids = Array.from({ length: reserveCount }, (_, i) => i).filter((i) => i !== args.usdcReserveId);
  const supplied = await Promise.all(
    ids.map((i) => client.readContract({ address: args.spokeAddress, abi: spoke, functionName: "getUserSuppliedAssets", args: [BigInt(i), args.user] })),
  );
  const held = ids.filter((_, k) => supplied[k] > 0n);

  // A simulated freeze has no real reopening time; assume a full weekend so the risk math is meaningful.
  const hours = args.oracleFrozen ? hoursUntilOracleResumes() : args.simulatedFreeze ? 48 : 0;
  const collateral: CollateralView[] = [];
  for (const reserveId of held) collateral.push(await collateralView(args.spokeAddress, reserveId, hours));
  const gaps = collateral.map((c) => c.gapMove2SigmaPct).filter((g): g is number => g !== null);

  return {
    healthFactor: args.healthFactor,
    threshold: args.threshold,
    dropToLiquidationPct: dropToLiquidationPct(args.healthFactor),
    debtUsdc: args.debtUsdc,
    budgetUsdc: args.budgetUsdc,
    oracleFrozen: args.oracleFrozen,
    simulatedFreeze: args.simulatedFreeze,
    hoursUntilOracleResumes: Math.round(hours * 10) / 10,
    collateral,
    worstGapMove2SigmaPct: gaps.length ? Math.max(...gaps) : null,
  };
}
