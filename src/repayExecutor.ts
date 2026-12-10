import { concat, encodeFunctionData, parseAbi, type Address, type Hex, type TransactionReceipt } from "viem";
import { config, AAVE_V4_BASE, USDC_BASE, DATA_SUFFIX } from "./config.js";
import { giverPositionManagerAbi, erc20Abi } from "./abi.js";
import { client } from "./chainReader.js";
import { getCdp, capRaw } from "./cdp.js";
import { usdcMoved } from "./usdcFlow.js";

const giverAbi = parseAbi(giverPositionManagerAbi);
const erc20 = parseAbi(erc20Abi);

/** How a transaction ended. "unknown" means it may have been mined: never act as if it wasn't. */
type Sent =
  | { outcome: "success"; hash: string; receipt: TransactionReceipt }
  | { outcome: "reverted" | "not_sent"; hash?: string; error: string }
  | { outcome: "unknown"; hash: string; error: string };

async function send(agent: Address, to: Address, data: Hex): Promise<Sent> {
  let hash: string;
  try {
    ({ transactionHash: hash } = await getCdp().evm.sendTransaction({
      address: agent,
      transaction: { to, data: concat([data, DATA_SUFFIX]), value: 0n },
      network: config.cdp.network,
    }));
  } catch (err) {
    return { outcome: "not_sent", error: (err as Error).message };
  }
  try {
    const receipt = await client.waitForTransactionReceipt({ hash: hash as Hex });
    return receipt.status === "success"
      ? { outcome: "success", hash, receipt }
      : { outcome: "reverted", hash, error: `reverted: ${hash}` };
  } catch (err) {
    return { outcome: "unknown", hash, error: `no receipt for ${hash}: ${(err as Error).message}` };
  }
}

export type RepayResult = {
  status: "dry_run" | "repaid" | "refunded" | "failed";
  txHashes: string[];
  error?: string;
};

/**
 * SOT 16.1: pull from the user just in time, approve the Giver, repay on their behalf, and
 * return whatever was pulled but not spent. Amounts come from each receipt's own Transfer logs,
 * never from balance reads (SOT 16.5). If the repay's outcome is unknown, nothing is refunded
 * automatically, because refunding a repay that did land would pay the user twice.
 */
export async function executeProtectiveRepay(agent: Address, user: Address, usdcReserveId: number, amountRaw: bigint): Promise<RepayResult> {
  if (amountRaw <= 0n || amountRaw > capRaw()) {
    return { status: "failed", txHashes: [], error: `amount ${amountRaw} outside (0, cap ${capRaw()}]` };
  }
  if (config.dryRun) return { status: "dry_run", txHashes: [] };

  const giver = AAVE_V4_BASE.giverPositionManager;
  const txHashes: string[] = [];
  const track = (s: Sent) => {
    if (s.hash) txHashes.push(s.hash);
    return s;
  };

  const pull = track(await send(agent, USDC_BASE, encodeFunctionData({ abi: erc20, functionName: "transferFrom", args: [user, agent, amountRaw] })));
  if (pull.outcome === "unknown") return { status: "failed", txHashes, error: `MANUAL CHECK: pull outcome unknown. ${pull.error}` };
  if (pull.outcome !== "success") return { status: "failed", txHashes, error: `pull failed, nothing moved: ${pull.error}` };
  const pulled = usdcMoved(pull.receipt.logs, user, agent);

  let paid = 0n;
  let repayError: string | undefined;
  const approve = track(await send(agent, USDC_BASE, encodeFunctionData({ abi: erc20, functionName: "approve", args: [giver, pulled] })));
  if (approve.outcome === "success") {
    const repay = track(
      await send(agent, giver, encodeFunctionData({
        abi: giverAbi,
        functionName: "repayOnBehalfOf",
        args: [AAVE_V4_BASE.mag7SpokeCandidate, BigInt(usdcReserveId), pulled, user],
      })),
    );
    if (repay.outcome === "unknown") {
      return { status: "failed", txHashes, error: `MANUAL CHECK: repay outcome unknown, ${pulled} raw USDC of ${user} may be with the agent. ${repay.error}` };
    }
    if (repay.outcome === "success") paid = usdcMoved(repay.receipt.logs, agent, giver);
    else repayError = repay.error;
  } else {
    repayError = `approve failed: ${approve.error}`; // approve never moves USDC, so refunding is always safe here
  }

  const leftover = pulled - paid;
  if (leftover > 0n) {
    const refund = track(await send(agent, USDC_BASE, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [user, leftover] })));
    if (refund.outcome !== "success") {
      return { status: "failed", txHashes, error: `REFUND FAILED, agent holds ${leftover} raw USDC of ${user}: ${refund.error}` };
    }
  }

  if (repayError || paid === 0n) return { status: "refunded", txHashes, error: repayError ?? "repay moved no USDC" };
  return { status: "repaid", txHashes };
}
