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

// Load everything once per page. Module scripts never re-execute for the same src, so a second
// load would leave the figure registry empty: share one promise (and one registry) instead.
let loading: Promise<{ libs: Awaited<ReturnType<typeof loadLibs>>; CUSTOM: Record<string, FigureDef> }> | null = null;
const loadLibs = () =>
  Promise.all([
    import("gsap"),
    import("gsap/ScrollTrigger"),
    import("gsap/SplitText"),
    import("gsap/ScrambleTextPlugin"),
    import("gsap/CustomEase"),
    import("lenis"),
    import("@lucasmarkes/hairline"),
  ]);
function loadOnce(w: HairlineWindow) {
  loading ??= (async () => {
    // Custom figures run on the hairline-create kernel: a classic script defining the global HL,
    // then each figure module registers itself through the global hairline(...) callback.
    await loadScript("/landing/hl-kernel.js");
    const CUSTOM: Record<string, FigureDef> = {};
    w.hairline = (f) => { CUSTOM[f.name] = f; };
    const [libs] = await Promise.all([loadLibs(), ...["freeze", "gap", "repay"].map((n) => loadScript(`/landing/figures/${n}.js`, true))]);
    await document.fonts.ready;
    return { libs, CUSTOM };
  })();
  return loading;
}

export function LandingRuntime() {
  useEffect(() => {
    const w = window as HairlineWindow;
    let cleanup: (() => void) | undefined;
    let cancelled = false;

    // The flag is set only when init actually runs. React StrictMode (dev) mounts, unmounts and
    // remounts at once: the first, cancelled pass must not block the second, or the page stays hidden.
    loadOnce(w)
      .then(({ libs, CUSTOM }) => {
        if (cancelled || w.__ogLanding) return; // a second init would draw every figure twice
        w.__ogLanding = true;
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
      })
      .catch((err) => {
        // The CSS hides parts of the page until the motion script runs (html.motion). If it can't
        // start, drop that class so the page shows its complete static composition.
        console.error("Landing motion failed to start:", err);
        document.documentElement.classList.remove("motion");
      });

    return () => {
      cancelled = true;
      if (cleanup) {
        cleanup();
        w.__ogLanding = false;
      }
    };
  }, []);
  return null;
}
