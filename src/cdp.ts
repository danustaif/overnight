import { CdpClient } from "@coinbase/cdp-sdk";
import type { Address } from "viem";
import { buildGuardianPolicyRules, GUARDIAN_POLICY_DESCRIPTION } from "./policy.js";
import { config, USDC_DECIMALS } from "./config.js";

let cdp: CdpClient | null = null;
export const getCdp = () => (cdp ??= new CdpClient());

// Kept from the original project name: CDP looks the agent wallet up by this name, so renaming
// it would create a new wallet at a new address and orphan every user's USDC allowance.
export const AGENT_ACCOUNT_NAME = "overnight-guardian-agent";

export const capRaw = () => BigInt(Math.round(config.maxRepayPerTxUsd * 10 ** USDC_DECIMALS));

export async function getAgentAccount() {
  return getCdp().evm.getOrCreateAccount({ name: AGENT_ACCOUNT_NAME });
}

// Stands in for "no users". Nobody can sign as the zero address, and USDC won't transfer from it,
// so a policy listing only this address matches nobody, which revokes everyone at once.
const NOBODY = "0x0000000000000000000000000000000000000000";

/**
 * Puts the current set of active users into the agent's account-level policy.
 * Updates the existing account policy in place, or creates and attaches one if none exists.
 */
export async function syncPolicy(users: string[]): Promise<string> {
  const account = await getAgentAccount();
  const policy = {
    description: GUARDIAN_POLICY_DESCRIPTION,
    rules: buildGuardianPolicyRules(users.length ? users : [NOBODY], account.address, capRaw()),
  };

  for (const id of account.policies ?? []) {
    const existing = await getCdp().policies.getPolicyById({ id });
    if (existing.scope === "account") {
      await getCdp().policies.updatePolicy({ id, policy });
      return id;
    }
  }

  const created = await getCdp().policies.createPolicy({ policy: { scope: "account", ...policy } });
  await getCdp().evm.updateAccount({ address: account.address as Address, update: { accountPolicy: created.id } });
  return created.id;
}
