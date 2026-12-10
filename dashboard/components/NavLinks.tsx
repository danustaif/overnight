"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "./ConnectButton";

const LINKS = [
  { href: "/about", label: "About" },
  { href: "/docs", label: "Docs" },
  { href: "/risk", label: "Risks" },
];

/**
 * The right side of the header, matching the landing page's band: the same three links, then one
 * button. Where a wallet is needed (/app, /admin) that button connects it; elsewhere it leads to /app.
 */
export function NavLinks() {
  const path = usePathname();
  const needsWallet = path === "/app" || path === "/admin";
  return (
    <nav aria-label="Main" className="navlinks">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
          {l.label}
        </Link>
      ))}
      {needsWallet ? <ConnectButton /> : <Link href="/app" className="btn btn-primary">Guard my position</Link>}
    </nav>
  );
}
