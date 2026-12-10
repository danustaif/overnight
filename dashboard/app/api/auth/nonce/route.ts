import { cookies } from "next/headers";
import { generateSiweNonce } from "viem/siwe";
import { json } from "../../../../lib/server/http";
import { sign, cookieOptions, NONCE_COOKIE, NONCE_TTL_SECONDS } from "../../../../lib/server/session";

export const dynamic = "force-dynamic";

// The nonce lives only in a signed, short-lived, httpOnly cookie, so the server stays stateless.
export async function GET() {
  const nonce = generateSiweNonce();
  (await cookies()).set(NONCE_COOKIE, sign({ nonce }, NONCE_TTL_SECONDS), cookieOptions(NONCE_TTL_SECONDS));
  return json({ nonce });
}
