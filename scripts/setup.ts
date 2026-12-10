/**
 * One-time / re-runnable: makes sure the agent's CDP Server Wallet exists and its account
 * policy is the v2 non-custodial policy (SOT 16.2) for the given users.
 *
 *   npm run setup                      # users = MONITORED_USER_ADDRESS from .env
 *   npm run setup -- 0xabc... 0xdef... # explicit users
 *
 * Talks only to the CDP API. Never touches the chain or moves money. Once the worker is
 * running it keeps the policy in sync with the database itself, so this is for bootstrap.
 */
import { config } from "../src/config.js";
import { getAgentAccount, syncPolicy } from "../src/cdp.js";

async function main() {
  const cliUsers = process.argv.slice(2).filter((a) => a.startsWith("0x"));
  const users = cliUsers.length ? cliUsers : [config.monitoredUser].filter(Boolean);
  if (!users.length) throw new Error("No users: pass addresses as arguments or set MONITORED_USER_ADDRESS.");

  const account = await getAgentAccount();
  console.log(`Agent account: ${account.address}`);
  const policyId = await syncPolicy(users);
  console.log(`Account policy ${policyId} now allows ${users.length} user(s): ${users.join(", ")}`);
  console.log("Run `npm run verify-policy` to prove it accepts the right calls and rejects the rest.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
