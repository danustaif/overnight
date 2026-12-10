import { json } from "../../../lib/server/http";
import { sessionAddress, isAdmin } from "../../../lib/server/session";
import { getUser, recentEvents, repayEvents } from "../../../lib/server/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const address = await sessionAddress();
  if (!address) return json({ signedIn: false });
  const [user, events, repays] = await Promise.all([getUser(address), recentEvents(address, 25), repayEvents(address)]);
  return json({ signedIn: true, address, isAdmin: isAdmin(address), user, events, repays });
}
