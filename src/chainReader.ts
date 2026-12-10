import { createPublicClient, http, parseAbi, type Address } from "viem";
import { base } from "viem/chains";
import { spokeAbi, hubAbi, chainlinkAggregatorAbi, erc20Abi } from "./abi.js";
import { AAVE_V4_BASE, USDC_BASE } from "./config.js";

export const client = createPublicClient({
  chain: base,
  transport: http(process.env.BASE_RPC_URL || undefined), // falls back to viem's default public Base RPC
});

const spoke = parseAbi(spokeAbi);
const hub = parseAbi(hubAbi);
const aggregator = parseAbi(chainlinkAggregatorAbi);

export type AccountData = {
  healthFactor: number; // WAD-scaled (1e18) value converted to a plain float, 1.0 = exactly at liquidation
  totalCollateralValue: bigint;
  totalDebtValueRay: bigint;
};

export async function getUserAccountData(spokeAddress: Address, user: Address): Promise<AccountData> {
  const result = await client.readContract({
    address: spokeAddress,
    abi: spoke,
    functionName: "getUserAccountData",
    args: [user],
  });
  const [, , healthFactorRaw, totalCollateralValue, totalDebtValueRay] = result as readonly [
    bigint, bigint, bigint, bigint, bigint, bigint, bigint,
  ];
  return {
    healthFactor: Number(healthFactorRaw) / 1e18,
    totalCollateralValue,
    totalDebtValueRay,
  };
}

/**
 * Health factor and USDC debt as of the block that mined `txHash`. Pinned to that block, so a
 * load-balanced RPC that lags behind can't answer with the pre-repay state.
 */
export async function stateAtTx(spokeAddress: Address, user: Address, usdcReserveId: number, txHash: `0x${string}`) {
  const { blockNumber } = await client.getTransactionReceipt({ hash: txHash });
  const [account, debtRaw] = await Promise.all([
    client.readContract({ address: spokeAddress, abi: spoke, functionName: "getUserAccountData", args: [user], blockNumber }),
    client.readContract({ address: spokeAddress, abi: spoke, functionName: "getUserTotalDebt", args: [BigInt(usdcReserveId), user], blockNumber }),
  ]);
  return { healthFactor: Number((account as readonly bigint[])[2]) / 1e18, debtRaw: debtRaw as bigint, blockNumber };
}

/** Reverse-lookup reserveId by matching `getReserve(i).underlying` against a known token address. */
export async function findReserveId(spokeAddress: Address, underlyingToken: Address): Promise<number> {
  const count = await client.readContract({
    address: spokeAddress,
    abi: spoke,
    functionName: "getReserveCount",
  });
  for (let i = 0n; i < (count as bigint); i++) {
    const reserve = await client.readContract({
      address: spokeAddress,
      abi: spoke,
      functionName: "getReserve",
      args: [i],
    });
    const underlying = (reserve as readonly [Address, Address, number, number, number, number, number])[0];
    if (underlying.toLowerCase() === underlyingToken.toLowerCase()) return Number(i);
  }
  throw new Error(`No reserve found on spoke ${spokeAddress} for token ${underlyingToken}`);
}

/** Confirm a candidate spoke address is actually registered under a hub+assetId. */
export async function verifySpokeBelongsToHub(hubAddress: Address, assetId: bigint, candidateSpoke: Address): Promise<boolean> {
  const count = await client.readContract({
    address: hubAddress,
    abi: hub,
    functionName: "getSpokeCount",
    args: [assetId],
  });
  for (let i = 0n; i < (count as bigint); i++) {
    const addr = await client.readContract({
      address: hubAddress,
      abi: hub,
      functionName: "getSpokeAddress",
      args: [assetId, i],
    });
    if ((addr as Address).toLowerCase() === candidateSpoke.toLowerCase()) return true;
  }
  return false;
}

const erc20 = parseAbi(erc20Abi);

/** Everything the worker needs to size a non-custodial pull for one user, in one round of reads. */
export async function getUserFundingState(user: Address, agent: Address, usdcReserveId: number) {
  const [debtRaw, allowanceRaw, balanceRaw, giverApproved] = await Promise.all([
    client.readContract({ address: AAVE_V4_BASE.mag7SpokeCandidate, abi: spoke, functionName: "getUserTotalDebt", args: [BigInt(usdcReserveId), user] }),
    client.readContract({ address: USDC_BASE, abi: erc20, functionName: "allowance", args: [user, agent] }),
    client.readContract({ address: USDC_BASE, abi: erc20, functionName: "balanceOf", args: [user] }),
    client.readContract({ address: AAVE_V4_BASE.mag7SpokeCandidate, abi: spoke, functionName: "isPositionManager", args: [user, AAVE_V4_BASE.giverPositionManager] }),
  ]);
  return {
    debtRaw: debtRaw as bigint,
    allowanceRaw: allowanceRaw as bigint,
    balanceRaw: balanceRaw as bigint,
    giverApproved: giverApproved as boolean,
  };
}

export type OracleReading = { price: bigint; updatedAt: number; ageSeconds: number };

export async function readChainlinkFeed(feedAddress: Address): Promise<OracleReading> {
  const [, answer, , updatedAt] = (await client.readContract({
    address: feedAddress,
    abi: aggregator,
    functionName: "latestRoundData",
  })) as readonly [bigint, bigint, bigint, bigint, bigint];
  const updatedAtNum = Number(updatedAt);
  return { price: answer, updatedAt: updatedAtNum, ageSeconds: Math.floor(Date.now() / 1000) - updatedAtNum };
}
