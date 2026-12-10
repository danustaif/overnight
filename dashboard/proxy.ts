import { NextResponse, type NextRequest } from "next/server";

// Hackathon rules exclude projects that enable US users, and Aave's Equities Hub is non-US only.
// Vercel sets x-vercel-ip-country on every request; locally it's absent, so nothing is blocked.
const BLOCKED_COUNTRIES = new Set(["US"]);

export function proxy(request: NextRequest) {
  const country = request.headers.get("x-vercel-ip-country");
  if (!country || !BLOCKED_COUNTRIES.has(country)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Not available in your region" }, { status: 451 });
  }
  return NextResponse.redirect(new URL("/blocked", request.url));
}

export const config = {
  // Everything except static assets and the two pages a blocked visitor must still be able to read.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|blocked|risk).*)"],
};
