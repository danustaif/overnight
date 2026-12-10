// @ts-nocheck
// Landing behaviour: "Kinetic Ticker" v2 (prototype: stocksmaxxing/_backup/lab/ticker2/main.js).
// Same logic as the prototype; libraries are passed in (npm: gsap, lenis, @lucasmarkes/hairline;
// static: the hairline-create kernel HL and the custom figures freeze/gap/repay). Returns a cleanup.
export function initLanding({ gsap, ScrollTrigger, SplitText, ScrambleTextPlugin, CustomEase, Lenis, hairline, HL, CUSTOM }) {
  const disposers = [];
  const { hub, elevator, settle, padlock, relay, exploded, branches } = hairline;

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const seg = (p, a, b) => clamp((p - a) / (b - a)); // p mapped onto [a, b]

  /* ── custom Hairline figures (hairline-create kernel, loaded as the classic script hl-kernel.js) ── */
  // CUSTOM: the custom figures, registered by LandingRuntime after it loads /landing/hl-kernel.js and
  // /landing/figures/*.js (they call the global hairline(...) registry).

  function custom(name, el, value, onRead) {
    const f = CUSTOM[name];
    HL.inject(document);
    el.setAttribute("data-hairline", name);
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", f.means);
    const svg = HL.mk("svg", { viewBox: "0 0 400 320", "aria-hidden": "true" }, el);
    let text = "";
    const read = { get textContent() { return text; }, set textContent(v) { v = v ?? ""; if (v !== text) { text = v; onRead(v); } } };
    return f.mount({ stage: el, svg, read }, value ?? f.range[1]);
  }

  /** Scroll is the hand: a synthetic pointer at [x, y] in viewBox units. A real pointer may take the
   *  figure; when it leaves, the figure goes back to where the scroll left it. */
  // While the page is scrolling, scroll owns the figures. Chrome sends real pointer events when content
  // moves under a still mouse; if those reached a figure they would fight the scroll's synthetic pointer
  // every frame and the figure would flicker between two states (seen at the bottom of the page).
  let lastScroll = 0;
  addEventListener("scroll", () => (lastScroll = performance.now()), { passive: true });
  const scrolling = () => performance.now() - lastScroll < 800;

  function driver(el) {
    let cur = null, key = "";
    const fire = (type, p) => {
      const r = el.getBoundingClientRect();
      el.dispatchEvent(new PointerEvent(type, { clientX: r.left + (p[0] / 400) * r.width, clientY: r.top + (p[1] / 320) * r.height, pointerType: "mouse" }));
    };
    // capture runs before the figure's own listener on this element: drop real events mid-scroll
    for (const type of ["pointermove", "pointerdown", "pointerleave"]) {
      el.addEventListener(type, (e) => { if (e.isTrusted && scrolling()) e.stopImmediatePropagation(); }, true);
    }
    el.addEventListener("pointerleave", (e) => { if (e.isTrusted) setTimeout(() => cur && fire("pointermove", cur), 0); });
    return (p) => {
      const k = p[0].toFixed(1) + "," + p[1].toFixed(1);
      if (k === key) return;
      key = k; cur = p;
      fire("pointermove", p);
    };
  }

  /* ───── 02 · freeze: the pointer is "now", walking Fri 16:00 → Sun 22:00 ───── */
  const FREEZE_X = [105, 121, 137, 153, 168, 184, 200, 216, 232, 247, 263, 279, 295];
  const roWhen = $("#ro-when"), roFeed = $("#ro-feed");
  const elFreeze = $("#fig-freeze"), freezePins = $$(".pin", elFreeze);
  custom("freeze", elFreeze, 1, (t) => {
    if (t === "rest") return;
    roWhen.textContent = t;
    const j = ["fri 16:00", "fri 17:00", "fri 18:00", "fri 19:00", "fri 20:00", "sat 04:00", "sat 12:00", "sat 20:00", "sun 04:00", "sun 12:00", "sun 20:00", "sun 21:00", "sun 22:00"].indexOf(t);
    roFeed.textContent = j < 4 ? "live" : j < 10 ? "paused · Friday's price" : "resumed, lower";
    freezePins.forEach((el, k) => el.classList.toggle("on", k === (j < 4 ? 1 : j < 10 ? 0 : 2)));
  });
  const dFreeze = driver(elFreeze);
  const blind = (p) => {
    const s = clamp(p / 0.92) * 12, i = Math.floor(s);
    dFreeze([lerp(FREEZE_X[i], FREEZE_X[Math.min(12, i + 1)], s - i), 150]);
  };

  /* ───── 03 · gap: the block rides the shelf, plates slide in under it, then the step ───── */
  const roDay = $("#ro-gday"), roPlates = $("#ro-plates");
  const elGap = $("#fig-gap"), gapPins = $$(".pin", elGap);
  custom("gap", elGap, 12, (t) => {
    if (t === "rest") return;
    roDay.textContent = t === "open" ? "Open" : t === "liq" ? "Open" : t;
    gapPins[2].classList.toggle("on", t === "open" || t === "liq");
    gapPins[0].classList.toggle("on", t !== "open" && t !== "liq");
  });
  const dGap = driver(elGap);
  const gap = (p) => {
    const t = clamp(p / 0.88), wx = lerp(20, 161, smooth(t));
    const u = (wx - 20) / 89;
    roPlates.textContent = wx > 124 ? "3 · landed above the mark" : u > 0.8 ? "3" : u > 0.5 ? "2" : u > 0.2 ? "1" : "0";
    dGap([lerp(126.8, 276.4, smooth(t)), lerp(111.6, 186.4, smooth(t))]);
  };

  /* ───── 04 · the loop: four figures on one track ───── */
  const fig = { theme: "light", intensity: 0.6, play: false };
  const READS = ["NVDAc feed · paused", "2σ move, 48 h · 11.25%", "Hours to resume · 48", "Cushion · 3.8%",
    "Budget left · 25 USDC", "AAPLc feed · paused", "TSLAc feed · paused", "Health factor · 1.04"];
  const HUB_AT = [[205, 112], [260, 144], [328, 179], [263, 207], [201, 243], [131, 209], [76, 177], [136, 141]];
  const elHub = $("#fig-hub"), roRead = $("#ro-read");
  hub(elHub, { ...fig, label: "The agent at the centre reading eight inputs: each tile rises and its link turns solid as it is read." });
  const dHub = driver(elHub);
  let hubAt = -1;
  const perceive = (q) => {
    const i = Math.min(7, Math.floor(q * 8));
    if (i !== hubAt) { hubAt = i; roRead.textContent = READS[i]; }
    dHub(HUB_AT[i]);
  };

  const elElev = $("#fig-elevator"), roHf = $("#ro-hf"), floors = $$(".floors li");
  const FLOOR = { "floor 3": 0, "floor 2": 1, "floor 1": 2, ground: 3 };
  elevator(elElev, { ...fig, label: "Health factor as floors: liquidation, your threshold, the 1.2 target, 3 at the top. The car, your loan, rises from 1.04 to 1.2.",
    onRead: (t) => floors.forEach((f, i) => f.classList.toggle("on", FLOOR[t] === i)) });
  const dElev = driver(elElev);
  const reason = (q) => {
    roHf.textContent = lerp(1.04, 1.2, smooth(seg(q, 0.1, 0.85))).toFixed(2);
    dElev([300, lerp(250, 142, smooth(seg(q, 0.05, 0.8)))]);
  };

  const elSettle = $("#fig-settle"), rules = $$(".rules li");
  settle(elSettle, { ...fig, label: "Crooked tiles slide into a tree round a hub: the guardrails putting the model's proposal in order." });
  const dSettle = driver(elSettle);
  const guard = (q) => {
    const t = smooth(seg(q, 0, 0.85));
    dSettle([lerp(356, 203, t), lerp(102, 155, t)]);
    rules.forEach((r, i) => {
      const k = seg(q, 0.08 + i * 0.11, 0.2 + i * 0.11);
      r.style.opacity = 0.25 + 0.75 * k;
      r.style.transform = `translateY(${(1 - k) * 8}px)`;
    });
  };

  const elRepay = $("#fig-repay"), roRepay = $("#ro-repay");
  custom("repay", elRepay, 4, (t) => {
    roRepay.textContent = t === "rest" || t === "repay 0" ? "ready" : t.startsWith("cap") ? "stopped at the cap" : t.replace("repay", "repaid");
  });
  const dRepay = driver(elRepay);
  const act = (q) => dRepay([260, lerp(92, 206, smooth(seg(q, 0.04, 0.85)))]);

  const STEPS = [perceive, reason, guard, act];
  const track = $(".track"), progLis = $$(".steps-prog li"), words = $$(".panel .word");
  const loop = (p) => {
    // each panel holds while its figure scrubs, then the track slides to the next
    const s = p * 4, i = Math.min(3, Math.floor(s)), f = s - i, HOLD = 0.72;
    const at = i + (i < 3 && f > HOLD ? smooth((f - HOLD) / (1 - HOLD)) : 0);
    const vertical = innerWidth <= 760;
    track.style.transform = vertical ? `translate3d(0, ${-at * 25}%, 0)` : `translate3d(${-at * 25}%, 0, 0)`;
    STEPS.forEach((fn, j) => {
      // the last panel has no slide after it, so its figure takes the whole quarter
      const q = j < i ? 1 : j > i ? 0 : clamp(f / (i < 3 ? HOLD : 0.94));
      fn(q);
      progLis[j].style.setProperty("--f", q.toFixed(3));
      progLis[j].classList.toggle("on", j === Math.round(at));
      words[j].style.setProperty("--ww", (lerp(100, 62, smooth(clamp(q * 1.6)))).toFixed(1));
    });
  };

  /* ───── 05 · the gate: drawn on the same kernel, four calls pass, the fifth is shut out ───── */
  const elGate = $("#fig-gate"), chips = $$(".chip"), callLis = $$("#gate .legend li"), roGate = $("#ro-gate");
  const gate = (() => {
    const { Cam, fit, proj, facing, rings, prism, mk, put, solid } = HL;
    HL.inject(document);
    elGate.setAttribute("data-hairline", "gate");
    const svg = mk("svg", { viewBox: "0 0 400 320", "aria-hidden": "true" }, elGate);
    const SL = 26, PW = 4, N = 5, L = N * SL, Y0 = 30, T = 4, HG = 30, LT = 4, TX = 13, TY = 10, TZ = 9, YF = 58, YB = -12, Y_BACK = -26;
    const C = Cam(45, 0.5, 1.6);
    fit(C, [[-8, Y_BACK, -5], [L + 8, Y_BACK, -5], [L + 8, 72, -5], [-8, 72, -5], [0, Y0, HG + LT], [L, Y0, HG + LT]], 200, 166);
    const P = proj(C), front = facing(C);
    const g = mk("g", {}, svg);
    const [br, bi] = rings(-8, Y_BACK, L + 8, 72, 8, 2);
    put(solid(g), prism(P, front, br, bi, -5, 0));
    const back = mk("g", {}, g);
    let shutter;
    for (let k = 0; k <= N; k++) {
      if (k === N) {
        shutter = solid(g);
        const [sr, si] = rings((N - 1) * SL + PW / 2 + 0.6, Y0 + 1, N * SL - PW / 2 - 0.6, Y0 + T - 1, 0.6, 0.35);
        put(shutter, prism(P, front, sr, si, 0, HG * 0.62));
      }
      const [r, ri] = rings(k * SL - PW / 2, Y0, k * SL + PW / 2, Y0 + T, 1, 0.6);
      put(solid(g), prism(P, front, r, ri, 0, HG));
    }
    const [lr, li] = rings(-PW / 2 - 1, Y0 - 0.5, L + PW / 2 + 1, Y0 + T + 0.5, 1.5, 0.6);
    put(solid(g), prism(P, front, lr, li, HG, HG + LT));
    const fore = mk("g", {}, g);
    const tokens = Array.from({ length: N }, () => solid(fore));
    // chips sit over each slot's lintel
    chips.forEach((c, k) => {
      const [x, y] = P(k * SL + SL / 2, Y0 + T / 2, HG + LT);
      c.style.left = (x / 4) + "%";
      c.style.top = (y / 3.2) + "%";
    });
    const STOP = Y0 + T + TY / 2 + 1.2;
    return (p) => {
      const ys = [];
      tokens.forEach((tk, k) => {
        let y, moving;
        if (k < 4) {
          const f = seg(p, 0.04 + k * 0.15, 0.3 + k * 0.15);
          y = lerp(YF, YB, smooth(f)); moving = f > 0 && f < 1;
          chips[k].style.opacity = 0.35 + 0.65 * clamp(f * 1.6);
        } else {
          const f = seg(p, 0.66, 0.86), back = seg(p, 0.88, 1);
          y = lerp(YF, STOP, smooth(f)) + Math.sin(Math.PI * back) * 2.5; moving = f > 0 && f < 1;
        }
        ys.push(y);
        const cx = k * SL + SL / 2, [r, ri] = rings(cx - TX / 2, y - TY / 2, cx + TX / 2, y + TY / 2, 2, 0.8);
        put(tk, prism(P, front, r, ri, 0, TZ));
        tk.sil.classList.toggle("hi", moving);
        const layer = y < Y0 + T / 2 ? back : fore;
        if (tk.g.parentNode !== layer) layer.append(tk.g);
      });
      // paint back to front by x + y inside each layer
      for (const layer of [back, fore]) tokens.map((tk, k) => [tk, k * SL + ys[k]]).filter(([tk]) => tk.g.parentNode === layer).sort((a, b) => a[1] - b[1]).forEach(([tk]) => layer.append(tk.g));
      const hit = p >= 0.86;
      shutter.sil.classList.toggle("hi", hit);
      chips[4].classList.toggle("hit", hit);
      // the legend reads along: each call lights once its token is through, ELSE is struck at the shutter
      let passed = -1;
      callLis.forEach((li, k) => {
        const on = k < 4 ? seg(p, 0.04 + k * 0.15, 0.3 + k * 0.15) > 0.55 : hit;
        li.classList.toggle("on", on);
        if (on && k < 4) passed = k;
      });
      const say = hit ? "refused" : passed < 0 ? "waiting" : `R${passed + 1} signed`;
      if (roGate.textContent !== say) roGate.textContent = say;
    };
  })();

  /* ───── 06 · revoke: the shackle swings open as the allowance is pulled ───── */
  const elLock = $("#fig-padlock"), roAllow = $("#ro-allow");
  padlock(elLock, { ...fig, intensity: 0.8, label: "A padlock: the USDC allowance you gave the agent. Revoke it and the shackle swings open." });
  const dLock = driver(elLock);
  const revoke = (p) => {
    const t = smooth(seg(p, 0.03, 0.95));
    dLock([lerp(394, 200, t), lerp(20, 215, t)]);
    roAllow.textContent = p > 0.62 ? "0 · revoked" : "25 USDC";
  };

  /* ───── 07 · four steps: each lights one branch of the agent's path ───── */
  const elRelay = $("#fig-relay"), four = $$(".four li"), finalLine = $(".final-line"), relayPins = $$(".pin", elRelay);
  const LEAF = [[60, 140], [340, 140], [360, 240], [140, 262]];
  relay(elRelay, { ...fig, label: "The agent at the hub and four branches: your wallet, Aave's Giver, your USDC budget, your loan. Each step lights its path hop by hop." });
  const dRelay = driver(elRelay);
  const start = (p) => {
    const i = Math.min(3, Math.floor(p / 0.2));
    dRelay(LEAF[i]);
    four.forEach((li, j) => { li.classList.toggle("on", j <= i); li.style.setProperty("--f", clamp(p / 0.2 - j).toFixed(3)); });
    relayPins.forEach((el, j) => el.classList.toggle("on", j === i));
    finalLine.style.setProperty("--fw", lerp(96, 58, smooth(seg(p, 0.5, 1))).toFixed(1));
  };

  /* ───── 08 · what it is: the system as four layers, opened one per step ───── */
  const elSystem = $("#fig-system"), sysLis = $$("#product .plist li");
  exploded(elSystem, { ...fig, label: "The system in four layers: your loan on Aave, the frozen price feed, the agent's check, Aave's repay. Each opens in turn." });
  const dSystem = driver(elSystem);
  const SYS_Y = [96, 148, 200, 252];
  const system = (p) => {
    // one layer per step: the pointer steps down a layer as each line of the list lights
    const q = clamp(p / 0.9), i = Math.min(3, Math.floor(q * 4));
    dSystem([lerp(90, 320, smooth(q)), SYS_Y[i]]);
    sysLis.forEach((li, j) => li.classList.toggle("on", j <= i && p > 0.03));
  };

  /* ───── 09 · roadmap: a main line with a branch that forks off and merges back ───── */
  const elRoad = $("#fig-roadmap"), roadLis = $$("#roadmap .plist li");
  branches(elRoad, { ...fig, label: "A main line, Aave, with a branch forking off and merging back: each new venue joins the same guard. Each commit rises in turn." });
  const dRoad = driver(elRoad);
  const roadmap = (p) => {
    // walks the graph left to right: main line first, then the branch, as each roadmap line lights
    const q = clamp(p / 0.9);
    dRoad([lerp(40, 360, smooth(q)), lerp(190, 130, smooth(q))]);
    const i = Math.min(roadLis.length - 1, Math.floor(q * roadLis.length));
    roadLis.forEach((li, j) => li.classList.toggle("on", j <= i && p > 0.03));
  };

  const SCENES = { blind, gap, loop, gate, revoke, start, product: system, roadmap };

  /* ── ticker rows (illustrative prices; CLOSE is "Friday's last price") ── */
  const CLOSE = { NVDA: 181.22, AAPL: 231.4, TSLA: 412.07 };
  const DELTA = { NVDA: 1.06, AAPL: 0.42, TSLA: -3.18 };
  const ROWS = [
    { seq: ["NVDA", "AAPL", "TSLA"], speed: 0.034, dir: -1, rc: "#0A1A4A" },
    { seq: ["TSLA", "NVDA", "AAPL"], speed: 0.022, dir: 1, rc: "#A9BBEE" },
    { seq: ["AAPL", "TSLA", "NVDA"], speed: 0.046, dir: -1, rc: "#1F45D8" },
    { seq: ["NVDA", "TSLA", "AAPL"], speed: 0.018, dir: 1, rc: "#0A1A4A" },
    { seq: ["AAPL", "NVDA", "TSLA"], speed: 0.038, dir: -1, rc: "#A9BBEE" },
    { seq: ["TSLA", "AAPL", "NVDA"], speed: 0.026, dir: 1, rc: "#1F45D8" },
  ];
  const fmt = (n) => n.toFixed(2);
  const fmtD = (n) => (n >= 0 ? "+" : "−") + Math.abs(n).toFixed(2);
  const item = (s) => `<span class="tk"><span>${s}c</span><span class="px" data-s="${s}">${fmt(CLOSE[s])}</span><span class="dl" data-s="${s}">${fmtD(DELTA[s])}</span></span>`;
  const rowsEl = $(".rows");
  rowsEl.innerHTML = ROWS.map((r) => {
    const copy = r.seq.map(item).join("");
    return `<div class="row" style="--rc:${r.rc}"><div class="track-t">${copy}${copy}</div></div>`;
  }).join("");
  // Each row loops by translating -50%, so half its width must cover the screen. Grow only as far as
  // this screen needs: every extra copy is GPU memory and raster work in a layer thousands of px wide.
  for (const t of $$(".track-t", rowsEl)) {
    while (t.scrollWidth / 2 < innerWidth + 200) t.innerHTML += t.innerHTML;
  }

  /* ── band: where you are ── */
  const sceneEls = $$(".scene");
  const whereEls = sceneEls;
  const whereN = $(".where-n"), whereT = $(".where-t"), clockHTML = whereT.innerHTML;
  let whereAt = 0;
  const setWhere = (i) => {
    if (i === whereAt) return;
    whereAt = i;
    whereN.textContent = String(i + 1).padStart(2, "0") + "/" + String(whereEls.length).padStart(2, "0");
    whereT.innerHTML = i === 0 ? clockHTML : whereEls[i].dataset.name;
  };
  whereN.textContent = "01/" + String(whereEls.length).padStart(2, "0");

  if (reduce) {
    // complete and still: every figure at the state its copy describes; they still answer the pointer
    blind(0.5); gap(1); STEPS.forEach((fn) => fn(1)); gate(1); revoke(0.3); start(1); system(1); roadmap(1);
    // the band still says where you are, without scroll-linked motion
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && setWhere(whereEls.indexOf(e.target))), { rootMargin: "-50% 0px -50% 0px" });
    whereEls.forEach((el) => io.observe(el));
    const topBand = $(".top"), max = () => document.documentElement.scrollHeight - innerHeight;
    addEventListener("scroll", () => topBand.style.setProperty("--p", (scrollY / max()).toFixed(4)), { passive: true });
  } else {
    // LandingRuntime awaits document.fonts.ready before calling initLanding.
    const ctx = gsap.context(motion);
    disposers.push(() => ctx.revert());
  }

  function motion() {
    gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin, CustomEase);
    CustomEase.create("og", "M0,0 C0.32,0.72 0,1 1,1");

    const lenis = new Lenis({ lerp: 0.09, autoRaf: false });
    lenis.on("scroll", ScrollTrigger.update);
    const raf = (t) => lenis.raf(t * 1000);
    gsap.ticker.add(raf);
    disposers.push(() => { gsap.ticker.remove(raf); lenis.destroy(); });
    gsap.ticker.lagSmoothing(0);

    /* ───── HERO: live ticker → freeze at 20:00 → headline ───── */
    const hero = $(".hero");
    const status = $(".status-text"), hint = $(".hint");
    const tracks = $$(".track-t", rowsEl).map((el, i) => ({ el, p: Math.random(), ...ROWS[i] }));
    const rowEls = $$(".row", rowsEl);
    const st = { v: 1 };
    const price = { ...CLOSE };
    let heroVisible = true, closed = false;
    new IntersectionObserver(([e]) => (heroVisible = e.isIntersecting)).observe(hero.querySelector(".stage"));
    hero.classList.add("live");
    status.textContent = "Market open · prices live";
    const ctTime = () => $(".ct-time");
    if (ctTime()) ctTime().textContent = "19:59:30";

    const frac = (x) => ((x % 1) + 1) % 1;
    const move = (_, dt) => {
      if (!heroVisible || st.v < 0.0005) return;
      const k = (Math.min(dt, 50) / 1000) * st.v;
      for (const t of tracks) {
        t.p += t.dir * t.speed * k;
        t.el.style.transform = `translate3d(${(-50 * frac(t.p)).toFixed(3)}%,0,0)`;
      }
    };
    gsap.ticker.add(move);
    disposers.push(() => gsap.ticker.remove(move));
    // Scrambles digits only, settling left to right. ScrambleText also replaced the "." with a digit,
    // which is far wider, so every tick changed the row's width and the -50% loop jumped. With
    // tabular digits (landing.css .tk .px) and the dot kept, a price never changes width.
    const scramble = (el, text, dur) => {
      el._scr?.kill();
      el._step = -1;
      const o = { p: 0 };
      el._scr = gsap.to(o, {
        p: 1, duration: dur, ease: "none",
        onUpdate: () => {
          // 8 visible steps, not one per frame: each change re-rasters the whole row's layer.
          const step = Math.floor(o.p * 8);
          if (step === el._step) return;
          el._step = step;
          const n = Math.floor(o.p * text.length);
          el.textContent = text.replace(/\d/g, (d, i) => (i < n ? d : String((Math.random() * 10) | 0)));
        },
        onComplete: () => { el.textContent = text; },
      });
    };
    const setPrice = (s, val, dur = 0.5) => {
      $$(`.px[data-s="${s}"]`).forEach((el) => scramble(el, fmt(val), dur));
      $$(`.dl[data-s="${s}"]`).forEach((el) => (el.textContent = fmtD(val - CLOSE[s] + DELTA[s])));
    };
    const tickTimer = setInterval(() => {
      if (closed || !heroVisible || st.v < 0.3 || document.hidden) return;
      const s = Object.keys(price)[Math.floor(Math.random() * 3)];
      price[s] = Math.max(1, price[s] * (1 + (Math.random() - 0.5) * 0.006));
      setPrice(s, price[s]);
    }, 650);
    disposers.push(() => clearInterval(tickTimer));

    const freeze = gsap.timeline({ paused: true })
      .to(st, { v: 0, duration: 2.4, ease: "power3.out" }, 0)
      .to(hero, { "--w": 52, duration: 2.4, ease: "power2.inOut" }, 0)
      .set(".frost", { opacity: 1 }, 0.9)
      .fromTo(".frost i", { yPercent: 0 }, { yPercent: 100, duration: 1.2, ease: "power2.inOut" }, 0.9)
      .set(".frost", { opacity: 0 }, 2.15);
    const onClose = () => {
      closed = true;
      hero.classList.remove("live");
      Object.keys(CLOSE).forEach((s) => { price[s] = CLOSE[s]; setPrice(s, CLOSE[s], 0.6); });
      gsap.to(status, { duration: 0.6, scrambleText: { text: "Market closed · feed paused", chars: "upperCase" } });
      hint.textContent = "Feed resumes Sun 20:00 ET";
      freeze.timeScale(1).play();
    };
    const onOpen = () => {
      closed = false;
      hero.classList.add("live");
      gsap.to(status, { duration: 0.6, scrambleText: { text: "Market open · prices live", chars: "upperCase" } });
      hint.textContent = "Scroll to 20:00 ET";
      freeze.timeScale(2).reverse();
    };

    const CLOSE_AT = 0.16;
    const heroTl = gsap.timeline({
      defaults: { ease: "none" },
      scrollTrigger: {
        trigger: hero, start: "top top", end: "bottom 200%", scrub: true,
        onUpdate(self) {
          const p = self.progress, sec = 30 + Math.round(30 * Math.min(p / CLOSE_AT, 1)), el = ctTime();
          if (el) el.textContent = sec >= 60 ? "20:00:00" : `19:59:${String(sec).padStart(2, "0")}`;
          if (p >= CLOSE_AT && !closed) onClose();
          else if (p < CLOSE_AT && closed) onOpen();
        },
      },
    });
    heroTl.to(rowEls, { color: "#CDD9F8", duration: 0.08, stagger: 0.004, ease: "power1.out" }, CLOSE_AT);
    heroTl.fromTo(hero, { "--hw": 122 }, { "--hw": 58, duration: 0.42, ease: "power2.out" }, 0.24);
    $$(".h1-line").forEach((line, i) => {
      const at = 0.24 + i * 0.08;
      heroTl
        .fromTo(line, { opacity: 0 }, { opacity: 1, duration: 0.02 }, at)
        .to(line, { duration: 0.2, scrambleText: { text: line.textContent, chars: "AAPLCTSNVD0123456789.", revealDelay: 0.07, speed: 0.5 } }, at);
    });
    heroTl.fromTo(".hero-sub", { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.14, ease: "og" }, 0.7).to({}, { duration: 0.08 }, 0.92);

    /* ───── every other scene: its own scrub while stuck, then a handover as the next sheet slides over ───── */
    sceneEls.forEach((scene, i) => {
      const name = scene.id, render = SCENES[name];
      if (render) {
        render(0);
        ScrollTrigger.create({
          trigger: scene, start: "top top", end: scene.classList.contains("last") ? "bottom bottom" : "bottom 200%",
          onUpdate: (s) => render(s.progress),
        });
      }
      ScrollTrigger.create({ trigger: scene, start: "top 50%", onEnter: () => setWhere(i), onLeaveBack: () => setWhere(Math.max(0, i - 1)) });
      if (!i) return;

      // the sheet slides up over the last scene, which sinks back; the new content trails the sheet's edge
      const prevIn = $(".in", sceneEls[i - 1]), curIn = $(".in", scene);
      gsap.timeline({ scrollTrigger: { trigger: scene, start: "top bottom", end: "top top", scrub: true } })
        .fromTo(prevIn, { scale: 1, opacity: 1, yPercent: 0 }, { scale: 0.9, opacity: 0.15, yPercent: -6, ease: "power1.in" }, 0)
        .fromTo(curIn, { y: () => innerHeight * 0.16 }, { y: 0, ease: "power2.out" }, 0);

      // the headline rises out of its mask line, chars staggered, tied to the same handover
      const hl = $(".hl", scene);
      SplitText.create(hl, {
        type: "lines,chars", mask: "lines", autoSplit: true, charsClass: "ch",
        onSplit: (self) => gsap.fromTo(self.chars, { yPercent: 115 }, {
          yPercent: 0, ease: "power2.out", stagger: { amount: 0.5, from: "start" },
          scrollTrigger: { trigger: scene, start: "top 75%", end: "top 5%", scrub: true },
        }),
      });
    });

    // band progress
    const topBand = $(".top");
    ScrollTrigger.create({ start: 0, end: "max", onUpdate: (s) => topBand.style.setProperty("--p", s.progress.toFixed(4)) });

    ScrollTrigger.refresh();
  }

  return () => disposers.reverse().forEach((d) => d());
}
