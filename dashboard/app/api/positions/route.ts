import { NextResponse } from "next/server";
import { getAddress, isAddress } from "viem";
import { error } from "../../../lib/server/http";
import { readPositions, SCANNED } from "../../../lib/server/positions";

export const dynamic = "force-dynamic";

/** Public, unauthenticated: on-chain holdings are public, so no session is needed to read them. */
export async function GET(request: Request) {
  const address = new URL(request.url).searchParams.get("address") ?? "";
  if (!isAddress(address)) return error("A valid address is required", 400);
  try {
    const data = await readPositions(getAddress(address));
    return NextResponse.json({ ...data, scanned: SCANNED }, { headers: { "Cache-Control": "public, s-maxage=30, stale-while-revalidate=60" } });
  } catch {
    return error("Couldn't read Base right now. Try again in a minute.", 502);
  }
}
