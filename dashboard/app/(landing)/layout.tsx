import type { Metadata } from "next";
import { Anybody, Archivo, Martian_Mono } from "next/font/google";
import "lenis/dist/lenis.css";
import "./landing.css";

export const metadata: Metadata = {
  title: "Overnight",
  description:
    "An AI agent that guards your Aave V4 stock-backed loan on Base while the price feeds are frozen over the weekend.",
};

// Anybody's width axis drives the ticker squeeze; Archivo for text; Martian Mono for clocks and calls.
// Self-hosted through next/font, the same files the app uses, so moving from here to /app reuses them
// and no third-party font CSS blocks the first paint.
const display = Anybody({ subsets: ["latin"], axes: ["wdth"], variable: "--font-display" });
const text = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-body" });
const mono = Martian_Mono({ subsets: ["latin"], axes: ["wdth"], variable: "--font-mono" });

// Marks the page as animated before first paint, so the pre-animation states in landing.css apply
// without a flash. Reduced-motion visitors never get the class and see the static composition.
const MOTION_BOOT = 'if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("motion")';

// Separate root layout: the landing has its own fonts and scripts, and shares nothing with the app shell.
export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
