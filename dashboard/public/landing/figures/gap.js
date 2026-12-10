/**
 * Gap: a stepped plinth. A long high shelf holds the price where Friday left
 * it; at its near end the plinth steps down to the open. The loan is a block
 * standing on spacer plates. The pointer is the clock: it slides the block
 * along the shelf, and while it travels the agent slides plates in under it,
 * one at a time; past the edge the block drops by the gap. A dashed tide mark
 * on the riser is the liquidation level: the block's foot lands above it, or
 * it does not and the mark takes the bright stroke. The slider is the gap, in %.
 */
const {
  Cam, clamp, facing, fit, lerp, prism, proj, rings, seg, unproj, spring, stepS,
  tween, tset, tval, tdone, mk, pointer, put, register, disposer, solid,
} = HL;

const W = 46, L1 = 124, L2 = 178, H = 44, PB = 5, UNIT = 2;       // plinth; UNIT: world units per % of price
const BW = 26, BD = 30, BH = 20, PT = 5, NP = 3, C0 = 8;          // block, plates, the cushion without the agent (%)
const XA = 20, XS = L1 - BW / 2 - 2, XE = L1 + BW / 2 + 1, XB = L2 - BW / 2 - 4, D = 14;
const A = XE - XA, SMAX = A + D + (XB - XE), REST = (XS - XA) * 0.62;
const LZ = H - C0 * UNIT;                                          // the tide mark: liquidation, before any repay

/** Where the block stands at path length s: along the shelf, straight down the riser, then along the step. */
function along(s, low) {
  if (s <= A) return [XA + s, H];
  if (s <= A + D) return [XE, lerp(H, low, (s - A) / D)];
  return [XE + s - A - D, low];
}

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let gap = value, low = H - gap * UNIT;

  const C = Cam(45, 0.5, 1.5);
  fit(C, [[-6, -6, -PB], [L2 + 6, W + 6, -PB], [L2 + 6, -6, -PB], [-6, W + 6, -PB], [XA, W / 2, H + BH], [XS, W / 2, H + NP * PT + BH]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [br, bi] = rings(-6, -6, L2 + 6, W + 6, 8, 2);
  put(solid(g), prism(P, front, br, bi, -PB, 0));
  const [sr, si] = rings(0, 0, L1, W, 6, 1.6);
  put(solid(g), prism(P, front, sr, si, 0, H));
  // the tide mark sits on the riser, so it is painted after the shelf and before the step that hides its foot
  const tide = mk("path", { d: seg(P(L1, 5, LZ), P(L1, W - 5, LZ)), class: "dash nf" }, g);
  const step = solid(g), [lr, li] = rings(L1, 0, L2, W, 6, 1.6);
  const drawStep = () => put(step, prism(P, front, lr, li, 0, low));
  drawStep();

  // the loan: spacer plates under a block, all riding together; plates first, bottom up
  const plates = [];
  for (let i = 0; i < NP; i++) plates.push({ el: solid(g), tw: tween(i < 2 ? 1 : 0) });
  const block = solid(g);
  block.sil.classList.add("hi");

  const sp = spring(REST, { eps: 0.05 });
  let want = 2, drawn = "";

  const liq = () => sp.t > A && low + NP * PT < LZ;

  function draw(now) {
    let [x, z] = along(sp.x, low);
    const key = x.toFixed(2) + z.toFixed(2) + plates.map((p) => tval(p.tw, now).toFixed(3)).join();
    if (key === drawn) return;
    drawn = key;
    const [pr, pi] = rings(x - BW / 2 - 3, (W - BD) / 2 - 3, x + BW / 2 + 3, (W + BD) / 2 + 3, 3, 1);
    plates.forEach((p) => {
      const t = tval(p.tw, now) * PT;
      // a plate not slid in yet is not drawn at all, rather than as a sliver
      put(p.el, t < 0.1 ? { sil: "", crease: "" } : prism(P, front, pr, pi, z, z + t));
      z += t;
    });
    const [r, ri] = rings(x - BW / 2, (W - BD) / 2, x + BW / 2, (W + BD) / 2, 4, 1.4);
    put(block, prism(P, front, r, ri, z, z + BH));
  }

  const B = register(stage, (dt, now) => {
    const m = stepS(sp, dt);
    draw(now);
    return m || plates.some((p) => !tdone(p.tw, now));
  });
  bag.add(B.unregister);

  /** The pointer's time, as a path length and the plates the agent has slid in by then. */
  function aim(wx) {
    if (wx == null) return { s: REST, n: 2, label: "rest" };
    if (wx > L1) return { s: A + D + clamp(wx, XE, XB) - XE, n: NP, label: null };
    const x = clamp(wx, XA, XS), u = (x - XA) / (XS - XA);
    return { s: x - XA, n: u > 0.8 ? 3 : u > 0.5 ? 2 : u > 0.2 ? 1 : 0, label: u < 0.12 ? "fri" : u < 0.56 ? "sat" : "sun" };
  }

  let over = null;
  function retarget() {
    const { s, n, label } = aim(over), now = performance.now();
    sp.t = s;
    if (n !== want) {
      const from = n > want ? want : want - 1;
      plates.forEach((p, i) => tset(p.tw, i < n ? 1 : 0, now, Math.abs(i - from) * 50));
      want = n;
    }
    const bad = liq();
    block.sil.classList.toggle("hi", !bad);
    tide.classList.toggle("hi", bad);
    read.textContent = label ?? (bad ? "liq" : "open");
    B.wake();
  }

  bag.add(pointer(stage, {
    move: (p) => { over = unproj(C, p[0], p[1], H - 12)[0]; retarget(); },
    leave: () => { over = null; retarget(); },
  }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { gap = v; low = H - gap * UNIT; drawStep(); drawn = ""; retarget(); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "gap",
  means: "A loan on Friday's price: as the weekend passes, plates slide in under it, so the drop at the open lands above the liquidation mark.",
  rules: [1, 3, 5, 8],
  range: [6, 12, 20],
  tour: [[160, 128], [212, 154], [265, 181], null],
  mount,
});
