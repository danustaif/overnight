import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { cookieToInitialState } from "wagmi";
import { Anybody, Archivo, Martian_Mono } from "next/font/google";
import { Providers } from "./providers";
import { wagmiConfig } from "../../lib/wagmi";
import { ConnectButton } from "../../components/ConnectButton";
import "./globals.css";
import "./guard.css";

// Same type system as the landing page ("Kinetic Ticker", app/(landing)/landing.css), self-hosted
// through next/font: Anybody (display, condensed via its width axis), Archivo (text), Martian Mono (labels).
const display = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-display" });
const text = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-body" });
const mono = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Overnight Guardian",
  description:
    "Protects your Aave V4 Equities Hub loan on Base while tokenized-stock prices are frozen overnight and on weekends.",
};

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Restores the wallet connection from its cookie during server render, so a refresh never
  // shows the page as disconnected while wagmi reconnects in the background.
  const initialState = cookieToInitialState(wagmiConfig, (await headers()).get("cookie"));
  return (
    <html lang="en" className={`${display.variable} ${text.variable} ${mono.variable}`}>
      <body>
        <Providers initialState={initialState}>
          <header className="topbar">
            <Link href="/" prefetch={false} className="wordmark">Overnight Guardian</Link>
            <div className="topbar-right">
              <ConnectButton />
            </div>
          </header>
          {children}
          <footer className="footer">
            <p>Experimental and unaudited. Not available to US persons. Software, not financial advice, and it can fail.</p>
            <nav aria-label="Footer">
              <Link href="/risk">Risks &amp; how to revoke</Link>
              <Link href="/" prefetch={false}>About</Link>
            </nav>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
