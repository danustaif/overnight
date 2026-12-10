import { createPublicClient, http, type Address } from "viem";
import { base } from "viem/chains";
import { MarCal } from "marcal";
import { SPOKE, GIVER, USDC, AGENT, spokeAbi, erc20Abi } from "../contracts";
import { etClock, inWeekendFreeze } from "../freeze";

export const publicClient = createPublicClient({ chain: base, transport: http(process.env.BASE_RPC_URL || undefined) });

/** The two grants the worker requires before it will act for a user (SOT 16.1). */
export async function onchainGrants(user: Address) {
  const [giverApproved, allowanceRaw] = await Promise.all([
    publicClient.readContract({ address: SPOKE, abi: spokeAbi, functionName: "isPositionManager", args: [user, GIVER] }),
    publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "allowance", args: [user, AGENT] }),
  ]);
  return { giverApproved, allowanceRaw };
}

// Same rule the worker uses (src/marketCalendar.ts): Fri 20:00 to Sun 20:00 ET, plus NYSE holidays.
export function oracleFrozenNow(): boolean {
  const clock = etClock();
  return inWeekendFreeze(clock) || (clock.weekday <= 4 && new MarCal().isHolidayOrWeekend());
}
