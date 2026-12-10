/**
 * The two on-chain grants a user gives Overnight Guardian (SOT 16.1), from YOUR OWN wallet.
 * Real users do this in the web app; this script does the same for the repo owner's demo wallet.
 *
 *   1. spoke.setUserPositionManager(GIVER, true)  - skipped if already approved
 *   2. USDC.approve(AGENT, PROTECTION_BUDGET_USD)  - your total protection budget
 *
 * `npm run approve-guardian` previews; add `-- --execute` to send. REVOKE=true sets both back
 * to off (Giver not approved, allowance 0).
 */
import { parseAbi, parseUnits, formatUnits } from "viem";
import { AAVE_V4_BASE, USDC_BASE, USDC_DECIMALS } from "../src/config.js";
import { spokeAbi, erc20Abi } from "../src/abi.js";
import { client } from "../src/chainReader.js";
import { getAgentAccount } from "../src/cdp.js";
import { getUserWalletClient } from "../src/userWallet.js";
import { confirmOrAbort } from "../src/confirm.js";

const spoke = parseAbi(spokeAbi);
const erc20 = parseAbi(erc20Abi);
const EXECUTE = process.argv.includes("--execute");
const REVOKE = process.env.REVOKE === "true";
const budgetUsd = process.env.PROTECTION_BUDGET_USD ?? "2";

async function main() {
  const { walletClient, address } = getUserWalletClient();
  const agent = (await getAgentAccount()).address as `0x${string}`;
  const spokeAddr = AAVE_V4_BASE.mag7SpokeCandidate;
  const giver = AAVE_V4_BASE.giverPositionManager;

  const [giverApproved, allowance] = await Promise.all([
    client.readContract({ address: spokeAddr, abi: spoke, functionName: "isPositionManager", args: [address, giver] }),
    client.readContract({ address: USDC_BASE, abi: erc20, functionName: "allowance", args: [address, agent] }),
  ]);
  const targetAllowance = REVOKE ? 0n : parseUnits(budgetUsd, USDC_DECIMALS);
  const needGiverTx = giverApproved === REVOKE; // approved but revoking, or not approved but enabling
  const needAllowanceTx = allowance !== targetAllowance;

  console.log(`Wallet: ${address}\nAgent:  ${agent}`);
  console.log(`Giver approved: ${giverApproved}  ->  ${!REVOKE}${needGiverTx ? "" : " (no change)"}`);
  console.log(`USDC allowance to agent: ${formatUnits(allowance, USDC_DECIMALS)}  ->  ${formatUnits(targetAllowance, USDC_DECIMALS)}${needAllowanceTx ? "" : " (no change)"}`);

  if (!needGiverTx && !needAllowanceTx) return console.log("\nNothing to do.");
  if (!EXECUTE) return console.log("\nDRY PREVIEW only. Re-run with --execute to send.");

  await confirmOrAbort(
    REVOKE
      ? "About to REVOKE Overnight Guardian's access to your position and USDC on Base mainnet."
      : `About to let Overnight Guardian repay your Aave V4 USDC debt during oracle freezes, pulling at most ` +
          `${budgetUsd} USDC in total from your wallet (the allowance). Revoke any time with REVOKE=true.`,
  );

  if (needGiverTx) {
    const hash = await walletClient.writeContract({ address: spokeAddr, abi: spoke, functionName: "setUserPositionManager", args: [giver, !REVOKE] });
    await client.waitForTransactionReceipt({ hash });
    console.log(`setUserPositionManager tx: ${hash}`);
  }
  if (needAllowanceTx) {
    const hash = await walletClient.writeContract({ address: USDC_BASE, abi: erc20, functionName: "approve", args: [agent, targetAllowance] });
    await client.waitForTransactionReceipt({ hash });
    console.log(`USDC approve tx: ${hash}`);
  }
  console.log("Done.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
