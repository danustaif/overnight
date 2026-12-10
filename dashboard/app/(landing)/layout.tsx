import type { Metadata } from "next";
import "lenis/dist/lenis.css";
import "./landing.css";

export const metadata: Metadata = {
  title: "Overnight Guardian",
  description:
    "An AI agent that guards your Aave V4 stock-backed loan on Base while the price feeds are frozen over the weekend.",
};

// Anybody's width axis drives the ticker squeeze; Archivo for text; Martian Mono for clocks and calls.
const FONTS =
  "https://fonts.googleapis.com/css2?family=Anybody:wdth,wght@50..150,100..900&family=Archivo:wdth,wght@62..125,100..900&family=Martian+Mono:wdth,wght@75..112.5,100..800&display=swap";

// Marks the page as animated before first paint, so the pre-animation states in landing.css apply
// without a flash. Reduced-motion visitors never get the class and see the static composition.
const MOTION_BOOT = 'if(!matchMedia("(prefers-reduced-motion: reduce)").matches)document.documentElement.classList.add("motion")';

// Separate root layout: the landing has its own fonts and scripts, and shares nothing with the app shell.
export default function LandingLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MOTION_BOOT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href={FONTS} />
      </head>
      <body>{children}</body>
    </html>
  );
}
