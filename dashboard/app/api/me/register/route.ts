import { formatUnits, type Address } from "viem";
import { json, error, requireUser } from "../../../../lib/server/http";
import { registerUser, getUser, logEvent } from "../../../../lib/server/db";
import { onchainGrants } from "../../../../lib/server/chain";
import { USDC_DECIMALS } from "../../../../lib/contracts";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const guard = await requireUser(request, { mutation: true });
  if ("response" in guard) return guard.response;

  // Only wallets that already granted both on-chain permissions get a slot in the CDP Policy
  // (max 300 addresses). That also makes spam registrations cost the spammer gas.
  const grants = await onchainGrants(guard.address as Address);
  if (!grants.giverApproved) return error("Approve the Aave position manager first (step 1)", 409);
  if (grants.allowanceRaw === 0n) return error("Set a USDC protection budget first (step 2)", 409);

  const existing = await getUser(guard.address);
  await registerUser(guard.address);
  await logEvent(guard.address, existing ? "RESUMED" : "REGISTERED", {
    budgetUsdc: formatUnits(grants.allowanceRaw, USDC_DECIMALS),
  });
  return json({ user: await getUser(guard.address) });
}
