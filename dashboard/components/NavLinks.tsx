"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/app", label: "App" },
  { href: "/about", label: "About" },
  { href: "/docs", label: "Docs" },
  { href: "/risk", label: "Risks" },
];

/** The same four pages in the header and the footer, with the current one marked. */
export function NavLinks({ label, risksLong = false }: { label: string; risksLong?: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label={label} className="navlinks">
      {LINKS.map((l) => (
        <Link key={l.href} href={l.href} aria-current={path === l.href ? "page" : undefined}>
          {l.href === "/risk" && risksLong ? "Risks & how to revoke" : l.label}
        </Link>
      ))}
    </nav>
  );
}
