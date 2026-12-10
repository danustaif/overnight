import { createWalletClient, http, type Address } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { base } from "viem/chains";
import { config, DATA_SUFFIX } from "./config.js";

/**
 * Wallet client for the DEMO user's own wallet (scripts/openPosition.ts,
 * scripts/approveGuardian.ts only — never used by the agent itself).
 * Throws early and clearly rather than letting viem fail on a malformed key later.
 */
export function getUserWalletClient() {
  const pk = config.demo.userPrivateKey;
  if (!pk) {
    throw new Error(
      "USER_PRIVATE_KEY is not set in .env. This must be the private key for your OWN demo " +
        "wallet (same address as MONITORED_USER_ADDRESS) — never your main wallet, never pasted anywhere but .env.",
    );
  }
  const normalized = pk.startsWith("0x") ? pk : `0x${pk}`;
  const account = privateKeyToAccount(normalized as `0x${string}`);
  if (account.address.toLowerCase() !== config.monitoredUser.toLowerCase()) {
    throw new Error(
      `USER_PRIVATE_KEY resolves to ${account.address}, which does not match ` +
        `MONITORED_USER_ADDRESS (${config.monitoredUser}). Refusing to continue — these must be the same wallet.`,
    );
  }
  const walletClient = createWalletClient({
    account,
    chain: base,
    transport: http(process.env.BASE_RPC_URL || undefined),
    dataSuffix: DATA_SUFFIX,
  });
  return { walletClient, address: account.address as Address };
}
