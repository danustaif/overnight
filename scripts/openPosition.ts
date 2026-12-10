/**
 * SOT Ticket E3.3 — opens the demo position on Aave V4's Equities Hub from YOUR OWN wallet
 * (not the agent's). Supplies a small amount of a B20 stock as collateral, then borrows a
 * small amount of USDC against it.
 *
 * Run with `npm run open-position`. Defaults to a DRY PREVIEW (reads balances, computes
 * amounts, prints what WOULD happen) — pass --execute to actually send transactions, and
 * you'll still get one interactive "type yes" confirmation before anything real-money
 * happens (src/confirm.ts), unless CONFIRM=yes is set in the environment.
 *
 * Needs .env: USER_PRIVATE_KEY, MONITORED_USER_ADDRESS (must match), SUPPLY_B20_SYMBOL,
 * SUPPLY_AMOUNT, BORROW_USDC_AMOUNT.
 */
import { parseAbi, parseUnits, formatUnits, encodeFunctionData } from "viem";
import { config, AAVE_V4_BASE, B20_TOKENS_BASE, USDC_BASE, USDC_DECIMALS } from "../src/config.js";
import { spokeAbi, erc20Abi } from "../src/abi.js";
import { findReserveId, getUserAccountData, client } from "../src/chainReader.js";
import { getUserWalletClient } from "../src/userWallet.js";
import { confirmOrAbort } from "../src/confirm.js";

const spoke = parseAbi(spokeAbi);
const erc20 = parseAbi(erc20Abi);
const EXECUTE = process.argv.includes("--execute");

async function main() {
  const { walletClient, address } = getUserWalletClient();
  const tokenAddress = B20_TOKENS_BASE[config.demo.supplyB20Symbol];
  const spokeAddr = AAVE_V4_BASE.mag7SpokeCandidate;

  const tokenDecimals = await client.readContract({ address: tokenAddress, abi: erc20, functionName: "decimals" });
  const tokenBalance = await client.readContract({ address: tokenAddress, abi: erc20, functionName: "balanceOf", args: [address] });
  const supplyAmountRaw = parseUnits(config.demo.supplyAmount, tokenDecimals);
  const borrowAmountRaw = parseUnits(config.demo.borrowUsdcAmount, USDC_DECIMALS);

  const collateralReserveId = await findReserveId(spokeAddr, tokenAddress);
  const usdcReserveId = await findReserveId(spokeAddr, USDC_BASE as `0x${string}`);

  console.log(`Wallet: ${address}`);
  console.log(`Collateral: ${config.demo.supplyB20Symbol} (${tokenAddress}), reserveId ${collateralReserveId}, decimals ${tokenDecimals}`);
  console.log(`Your balance: ${formatUnits(tokenBalance, tokenDecimals)} ${config.demo.supplyB20Symbol}`);
  console.log(`Plan: supply ${config.demo.supplyAmount} ${config.demo.supplyB20Symbol}, then borrow ${config.demo.borrowUsdcAmount} USDC (reserveId ${usdcReserveId})`);

  if (tokenBalance < supplyAmountRaw) {
    throw new Error(
      `Insufficient balance: you have ${formatUnits(tokenBalance, tokenDecimals)} ${config.demo.supplyB20Symbol}, ` +
        `need ${config.demo.supplyAmount}. Buy some first (e.g. via Coinbase app) before running this.`,
    );
  }

  if (!EXECUTE) {
    console.log("\nDRY PREVIEW only — no transactions sent. Re-run with --execute to actually do this.");
    return;
  }

  await confirmOrAbort(
    `About to send REAL transactions on Base mainnet from ${address}:\n` +
      `  1. approve(spoke, ${config.demo.supplyAmount} ${config.demo.supplyB20Symbol})\n` +
      `  2. supply(reserveId=${collateralReserveId}, ${config.demo.supplyAmount} ${config.demo.supplyB20Symbol})\n` +
      `  3. setUsingAsCollateral(reserveId=${collateralReserveId}, true)\n` +
      `  4. borrow(reserveId=${usdcReserveId}, ${config.demo.borrowUsdcAmount} USDC)`,
  );

  console.log("\n1/4 approve...");
  const approveHash = await walletClient.writeContract({
    address: tokenAddress,
    abi: erc20,
    functionName: "approve",
    args: [spokeAddr, supplyAmountRaw],
  });
  console.log(`   tx: ${approveHash}`);
  await client.waitForTransactionReceipt({ hash: approveHash });

  console.log("2/4 supply...");
  const supplyHash = await walletClient.writeContract({
    address: spokeAddr,
    abi: spoke,
    functionName: "supply",
    args: [BigInt(collateralReserveId), supplyAmountRaw, address],
  });
  console.log(`   tx: ${supplyHash}`);
  await client.waitForTransactionReceipt({ hash: supplyHash });

  console.log("3/4 setUsingAsCollateral (best-effort — some Spokes auto-enable this on supply)...");
  try {
    const collHash = await walletClient.writeContract({
      address: spokeAddr,
      abi: spoke,
      functionName: "setUsingAsCollateral",
      args: [BigInt(collateralReserveId), true, address],
    });
    console.log(`   tx: ${collHash}`);
    await client.waitForTransactionReceipt({ hash: collHash });
  } catch (err) {
    console.log(`   skipped/failed (likely already enabled): ${(err as Error).message}`);
  }

  console.log("4/4 borrow...");
  const borrowHash = await walletClient.writeContract({
    address: spokeAddr,
    abi: spoke,
    functionName: "borrow",
    args: [BigInt(usdcReserveId), borrowAmountRaw, address],
  });
  console.log(`   tx: ${borrowHash}`);
  await client.waitForTransactionReceipt({ hash: borrowHash });

  const account = await getUserAccountData(spokeAddr, address);
  console.log(`\nDone. Health factor: ${account.healthFactor}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
