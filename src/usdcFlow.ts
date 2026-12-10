import { parseAbi, parseEventLogs, type Log } from "viem";
import { USDC_BASE } from "./config.js";

const transferEvent = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);

/**
 * USDC moved from `from` to `to`, read from a receipt's own logs. Used instead of balance
 * reads, because a load-balanced RPC can answer a read from a node that hasn't seen the
 * latest transaction yet (this caused a false refund on mainnet, SOT 16.5).
 */
export function usdcMoved(logs: Log[], from: string, to: string): bigint {
  return parseEventLogs({ abi: transferEvent, logs: logs.filter((l) => l.address.toLowerCase() === USDC_BASE.toLowerCase()) })
    .filter((l) => l.args.from.toLowerCase() === from.toLowerCase() && l.args.to.toLowerCase() === to.toLowerCase())
    .reduce((sum, l) => sum + l.args.value, 0n);
}
