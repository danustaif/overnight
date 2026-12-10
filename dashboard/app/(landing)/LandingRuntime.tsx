"use client";

import { useEffect } from "react";
import { initLanding } from "./runtime";

type FigureDef = { name: string };
type HairlineWindow = Window & { HL?: unknown; hairline?: (f: FigureDef) => void; __ogLanding?: boolean };

function loadScript(src: string, module = false) {
  return new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    if (module) s.type = "module";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.append(s);
  });
}

export function LandingRuntime() {
  useEffect(() => {
    const w = window as HairlineWindow;
    // The page builds its figures into the static markup once; a second init (React StrictMode in
    // dev) would draw every figure twice.
    if (w.__ogLanding) return;
    w.__ogLanding = true;
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      // Custom figures run on the hairline-create kernel: a classic script defining the global HL,
      // then each figure module registers itself through the global hairline(...) callback.
      await loadScript("/landing/hl-kernel.js");
      const CUSTOM: Record<string, FigureDef> = {};
      w.hairline = (f) => { CUSTOM[f.name] = f; };
      const [libs] = await Promise.all([
        Promise.all([
          import("gsap"),
          import("gsap/ScrollTrigger"),
          import("gsap/SplitText"),
          import("gsap/ScrambleTextPlugin"),
          import("gsap/CustomEase"),
          import("lenis"),
          import("@lucasmarkes/hairline"),
        ]),
        ...["freeze", "gap", "repay"].map((n) => loadScript(`/landing/figures/${n}.js`, true)),
      ]);
      await document.fonts.ready;
      if (cancelled) return;
      const [g, st, split, scramble, ease, l, hairline] = libs;
      cleanup = initLanding({
        gsap: g.gsap,
        ScrollTrigger: st.ScrollTrigger,
        SplitText: split.SplitText,
        ScrambleTextPlugin: scramble.ScrambleTextPlugin,
        CustomEase: ease.CustomEase,
        Lenis: l.default,
        hairline,
        HL: w.HL,
        CUSTOM,
      });
    })().catch((err) => {
      // The CSS hides parts of the page until the motion script runs (html.motion). If it can't
      // start, drop that class so the page shows its complete static composition.
      console.error("Landing motion failed to start:", err);
      document.documentElement.classList.remove("motion");
    });

    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);
  return null;
}
