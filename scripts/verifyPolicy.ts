/**
 * Proves the live CDP Policy (SOT 16.2) accepts exactly the four agent actions for a
 * registered user, and rejects the near misses. Uses cdp.policies.simulate(): no
 * broadcast, no gas, no money. Exits non-zero if any case disagrees with the expectation.
 *
 *   npm run verify-policy -- 0xRegisteredUser
 */
import { concat, encodeFunctionData, parseAbi, serializeTransaction, type Address, type Hex } from "viem";
import { base } from "viem/chains";
import { config, AAVE_V4_BASE, USDC_BASE, DATA_SUFFIX } from "../src/config.js";
import { erc20Abi, giverPositionManagerAbi } from "../src/abi.js";
import { getCdp, getAgentAccount, capRaw } from "../src/cdp.js";

const erc20 = parseAbi(erc20Abi);
const giver = parseAbi(giverPositionManagerAbi);
const STRANGER = "0x0000000000000000000000000000000000000002" as Address;

const tx = (to: Address, data: Hex) =>
  serializeTransaction({
    chainId: base.id, to, data: concat([data, DATA_SUFFIX]), value: 0n, nonce: 0, gas: 200_000n,
    maxFeePerGas: 1_000_000_000n, maxPriorityFeePerGas: 1_000_000_000n, type: "eip1559",
  });

async function main() {
  const user = (process.argv[2] ?? config.monitoredUser) as Address;
  if (!user) throw new Error("Pass a registered user address, or set MONITORED_USER_ADDRESS.");
  const agent = (await getAgentAccount()).address as Address;
  const ok = 1_000_000n;
  const over = capRaw() + 1n;
  const spoke = AAVE_V4_BASE.mag7SpokeCandidate;
  const G = AAVE_V4_BASE.giverPositionManager;

  const usdc = (fn: "transferFrom" | "approve" | "transfer", args: readonly unknown[]) =>
    tx(USDC_BASE, encodeFunctionData({ abi: erc20, functionName: fn, args } as never));
  const repay = (onBehalfOf: Address, amount: bigint, to: Address = G) =>
    tx(to, encodeFunctionData({ abi: giver, functionName: "repayOnBehalfOf", args: [spoke, 7n, amount, onBehalfOf] }));

  const cases: [string, string, "accept" | "reject"][] = [
    ["R1 pull from user", usdc("transferFrom", [user, agent, ok]), "accept"],
    ["R1 pull from stranger", usdc("transferFrom", [STRANGER, agent, ok]), "reject"],
    ["R1 pull to someone other than agent", usdc("transferFrom", [user, STRANGER, ok]), "reject"],
    ["R1 pull over cap", usdc("transferFrom", [user, agent, over]), "reject"],
    ["R2 approve Giver", usdc("approve", [G, ok]), "accept"],
    ["R2 approve someone else", usdc("approve", [STRANGER, ok]), "reject"],
    ["R3 refund user", usdc("transfer", [user, ok]), "accept"],
    ["R3 send to stranger", usdc("transfer", [STRANGER, ok]), "reject"],
    ["R4 repay for user", repay(user, ok), "accept"],
    ["R4 repay for stranger", repay(STRANGER, ok), "reject"],
    ["R4 repay over cap", repay(user, over), "reject"],
    ["R4 repay call sent to wrong contract", repay(user, ok, STRANGER), "reject"],
  ];

  let failures = 0;
  for (const [name, transaction, expected] of cases) {
    const r = await getCdp().policies.simulate({ operation: "sendEvmTransaction", address: agent, transaction, network: "base" });
    const pass = r.action === expected;
    if (!pass) failures++;
    console.log(`${pass ? "PASS" : "FAIL"}  ${name.padEnd(38)} expected ${expected}, got ${r.action} (${r.reason})`);
  }
  console.log(failures ? `\n${failures} case(s) FAILED` : "\nAll cases match.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
