import { formatUnits, parseAbi, type Address } from "viem";
import { publicClient } from "./chain";
import { SPOKE, USDC } from "../contracts";

// The Equities Hub stock reserves on SPOKE (reserve 7 is USDC). Read from SPOKE.getReserve on
// Base mainnet, 2026-12-10. Every token has 8 decimals.
const STOCKS = [
  { id: 0, symbol: "AAPLc", name: "Apple", token: "0xb200000000000000000000C2e324d24d7eEcd1fb" },
  { id: 1, symbol: "AMZNc", name: "Amazon", token: "0xb200000000000000000000d9192b6B456483C2E8" },
  { id: 2, symbol: "GOOGLc", name: "Alphabet", token: "0xb2000000000000000000002D0BA3164cc74f58B7" },
  { id: 3, symbol: "METAc", name: "Meta", token: "0xb2000000000000000000008bC8786B856E61707C" },
  { id: 4, symbol: "MSFTc", name: "Microsoft", token: "0xB200000000000000000000Ab99cFa739E253872B" },
  { id: 5, symbol: "NVDAc", name: "NVIDIA", token: "0xb20000000000000000000078ee7ce2fE4908108C" },
  { id: 6, symbol: "TSLAc", name: "Tesla", token: "0xb2000000000000000000001e800a7f5189430cD0" },
  { id: 8, symbol: "SPCXc", name: "SpaceX", token: "0xb2000000000000000000007b9fcbd005511aCBd5" },
] as const satisfies readonly { id: number; symbol: string; name: string; token: Address }[];
const STOCK_DECIMALS = 8;

// ponytail: the only Aerodrome stock pools that exist, found with PoolFactory.getPool(stock, USDC)
// across v2 (stable/volatile) and Slipstream tick spacings on 2026-12-10. All v2 volatile, none has a
// gauge, so LP tokens can only sit in the wallet. Re-scan the factory when new pools appear.
const AERODROME_POOLS: Partial<Record<(typeof STOCKS)[number]["symbol"], Address>> = {
  AAPLc: "0x6b74fC52Dd84bEb8d2D1BE16732749Dee70C45e7",
  NVDAc: "0x2e39A9018330c8784956998185D23D9dB503d1F7",
  SPCXc: "0xe06988BF596e4F1f6aD8571D15148095597C86C1",
};

const spokeAbi = parseAbi([
  "function ORACLE() view returns (address)",
  "function getUserSuppliedAssets(uint256 reserveId, address user) view returns (uint256)",
]);
const oracleAbi = parseAbi(["function getReserveSource(uint256 reserveId) view returns (address)"]);
const feedAbi = parseAbi([
  "function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)",
  "function decimals() view returns (uint8)",
]);
const tokenAbi = parseAbi(["function balanceOf(address) view returns (uint256)"]);
const poolAbi = parseAbi([
  "function getReserves() view returns (uint256 reserve0, uint256 reserve1, uint256 blockTimestampLast)",
  "function token0() view returns (address)",
  "function totalSupply() view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

export type Venue = "wallet" | "aave" | "aerodrome";
export type Position = { symbol: string; name: string; venue: Venue; amount: number; usdc?: number; valueUsd: number | null };
export type Price = { symbol: string; priceUsd: number | null; updatedAt: number | null };

let oracle: Address | null = null;
const num = (raw: bigint, decimals: number) => Number(formatUnits(raw, decimals));

/** Every tokenized stock `user` holds on Base: idle in the wallet, collateral on Aave V4, or in an Aerodrome pool. */
export async function readPositions(user: Address): Promise<{ positions: Position[]; prices: Price[] }> {
  oracle ??= await publicClient.readContract({ address: SPOKE, abi: spokeAbi, functionName: "ORACLE" });
  const pools = Object.entries(AERODROME_POOLS) as [string, Address][];

  const [first, poolReads] = await Promise.all([
    publicClient.multicall({
      contracts: STOCKS.flatMap((s) => [
        { address: oracle!, abi: oracleAbi, functionName: "getReserveSource", args: [BigInt(s.id)] },
        { address: s.token, abi: tokenAbi, functionName: "balanceOf", args: [user] },
        { address: SPOKE, abi: spokeAbi, functionName: "getUserSuppliedAssets", args: [BigInt(s.id), user] },
      ] as const),
    }),
    publicClient.multicall({
      contracts: pools.flatMap(([, p]) => [
        { address: p, abi: poolAbi, functionName: "getReserves" },
        { address: p, abi: poolAbi, functionName: "token0" },
        { address: p, abi: poolAbi, functionName: "totalSupply" },
        { address: p, abi: poolAbi, functionName: "balanceOf", args: [user] },
      ] as const),
    }),
  ]);

  const feeds = STOCKS.map((_, i) => first[i * 3].result as Address | undefined);
  const feedReads = await publicClient.multicall({
    contracts: feeds.flatMap((f) => [
      { address: f!, abi: feedAbi, functionName: "latestRoundData" },
      { address: f!, abi: feedAbi, functionName: "decimals" },
    ] as const),
  });

  const prices: Price[] = STOCKS.map((s, i) => {
    const round = feeds[i] ? (feedReads[i * 2].result as readonly [bigint, bigint, bigint, bigint, bigint] | undefined) : undefined;
    const dec = feedReads[i * 2 + 1]?.result as number | undefined;
    return round && dec !== undefined
      ? { symbol: s.symbol, priceUsd: num(round[1], dec), updatedAt: Number(round[3]) }
      : { symbol: s.symbol, priceUsd: null, updatedAt: null };
  });

  const positions: Position[] = [];
  const value = (amount: number, i: number) => (prices[i].priceUsd === null ? null : amount * prices[i].priceUsd!);
  STOCKS.forEach((s, i) => {
    const supplied = (first[i * 3 + 2].result as bigint | undefined) ?? 0n;
    const wallet = (first[i * 3 + 1].result as bigint | undefined) ?? 0n;
    if (supplied > 0n) positions.push({ symbol: s.symbol, name: s.name, venue: "aave", amount: num(supplied, STOCK_DECIMALS), valueUsd: value(num(supplied, STOCK_DECIMALS), i) });
    if (wallet > 0n) positions.push({ symbol: s.symbol, name: s.name, venue: "wallet", amount: num(wallet, STOCK_DECIMALS), valueUsd: value(num(wallet, STOCK_DECIMALS), i) });
  });
  pools.forEach(([symbol], k) => {
    const [reserves, token0, supply, lp] = poolReads.slice(k * 4, k * 4 + 4).map((r) => r.result);
    if (!lp || !supply || (lp as bigint) === 0n) return;
    const [r0, r1] = reserves as readonly [bigint, bigint, bigint];
    const usdcFirst = (token0 as Address).toLowerCase() === USDC.toLowerCase();
    const share = (x: bigint) => (x * (lp as bigint)) / (supply as bigint);
    const stock = num(share(usdcFirst ? r1 : r0), STOCK_DECIMALS);
    const usdc = num(share(usdcFirst ? r0 : r1), 6);
    const i = STOCKS.findIndex((s) => s.symbol === symbol);
    const v = value(stock, i);
    positions.push({ symbol, name: STOCKS[i].name, venue: "aerodrome", amount: stock, usdc, valueUsd: v === null ? null : v + usdc });
  });
  return { positions, prices };
}

export const SCANNED = { aave: STOCKS.length, aerodromePools: Object.keys(AERODROME_POOLS) };
