/**
 * Repay: a plinth with a tray of coins, the owner's budget, and beside it a
 * tall stack of discs, the debt. The pointer's height over the stack asks how
 * far to pay it down. One coin per disc: each coin lifts out of its slot, lands
 * on the top disc, and the two are gone together, staggered from the top. A
 * dashed ring round the stack is as low as the budget reaches; asking for more
 * stops there and the ring takes the bright stroke. The slider is the budget,
 * in coins.
 */
const {
  Cam, clamp, circ, facing, fit, lerp, open, prism, proj, rings, ringAt, run,
  tween, tset, tval, tdone, mk, pointer, put, register, disposer, solid,
} = HL;

const SLOTS = 6, DEBT = 9, CELL = 19, CR = 7.5, CT = 2.6, TRAY = 3;
const SX = 86, SY = 19, DR = 16, T = 5.4, REST = 1, X1 = SX + DR + 8, Y1 = 2 * CELL + 6;
const at = (ring, x, y) => ring.map((q) => ({ ...q, u: q.u + x, v: q.v + y }));
// slots in a 3 × 2 tray, filled from the far end; the coin nearest the stack is spent first
const slot = (c) => [CELL / 2 + Math.floor(c / 2) * CELL, CELL / 2 + (c % 2) * CELL];

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let budget = Math.round(value), k = REST, asked = -1;

  const C = Cam(45, 0.5, 2.5);
  fit(C, [[-6, -6, -5], [X1, Y1, -5], [X1, -6, -5], [-6, Y1, -5], [SX, SY, DEBT * T], [40, 19, 45]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [br, bi] = rings(-6, -6, X1, Y1, 8, 2);
  put(solid(g), prism(P, front, br, bi, -5, 0));
  const [tr, ti] = rings(-1, -1, 3 * CELL + 1, 2 * CELL + 1, 6, 1.6);
  put(solid(g), prism(P, front, tr, ti, 0, TRAY));
  // the slots: shallow rings in the tray's top, seen when their coin has gone
  const coinRing = circ(CR, 24), coinIn = circ(CR - 1.2, 24);
  for (let c = 0; c < SLOTS; c++) mk("path", { d: open(ringAt(P, at(coinRing, ...slot(c)), TRAY)) + "Z", class: "nf lo" }, g);
  const coins = [];
  for (let c = 0; c < SLOTS; c++) coins.push(solid(g));

  // the cap ring: its far arc before the stack, its near arc after it
  const capRing = at(circ(DR + 3.5, 32), SX, SY);
  const capFar = mk("path", { class: "dash nf" }, g);
  const discRing = at(circ(DR, 32), SX, SY), discIn = at(circ(DR - 1.4, 32), SX, SY);
  const discs = [];
  for (let i = 0; i < DEBT; i++) discs.push(solid(g));
  const capNear = mk("path", { class: "dash nf" }, g);
  const flying = mk("g", {}, g);                 // coins in the air or on the stack are painted over it

  // unit j pays off disc DEBT-1-j with coin budget-1-j; 0 is untouched, 1 is gone
  const units = [];
  for (let j = 0; j < DEBT; j++) units.push(tween(j < REST ? 1 : 0));
  const drop = (v) => clamp((v - 0.6) / 0.4, 0, 1);

  function drawCap() {
    const z = (DEBT - budget) * T;
    capFar.setAttribute("d", open(ringAt(P, run(capRing, (q) => !front(q)), z)));
    capNear.setAttribute("d", open(ringAt(P, run(capRing, front), z)));
  }
  drawCap();

  function draw(now) {
    let z = 0;
    const tops = [];
    for (let i = 0; i < DEBT; i++) {
      const v = tval(units[DEBT - 1 - i], now), h = T * (1 - drop(v));
      put(discs[i], h < 0.5 ? { sil: "", crease: "" } : prism(P, front, discRing, discIn, z, z + h));
      z += h;
      tops[i] = z;
    }
    const top = discs.findLastIndex((d) => d.sil.getAttribute("d"));
    discs.forEach((d, i) => d.sil.classList.toggle("hi", i === top && asked <= budget));
    for (let c = 0; c < SLOTS; c++) {
      const j = budget - 1 - c, v = c < budget ? tval(units[j], now) : 1, el = coins[c];
      // in its slot a coin is painted with the tray, behind the stack; once it lifts it is painted over the stack
      if (v <= 0) { if (el.g.parentNode === flying) capFar.before(el.g); }
      else if (el.g.parentNode !== flying) flying.append(el.g);
      const p = clamp(v / 0.6, 0, 1), [cx, cy] = slot(c), x = lerp(cx, SX, p), y = lerp(cy, SY, p);
      const z0 = lerp(TRAY, tops[DEBT - 1 - j], p) + Math.sin(Math.PI * p) * 18, h = CT * (1 - drop(v));
      if (h < 0.3) { put(el, { sil: "", crease: "" }); continue; }
      put(el, prism(P, front, at(coinRing, x, y), at(coinIn, x, y), z0, z0 + h));
    }
  }

  const B = register(stage, (_dt, now) => { draw(now); return units.some((u) => !tdone(u, now)); });
  bag.add(B.unregister);

  function setPaid(n, ask) {
    const now = performance.now(), from = Math.min(k, n);
    k = n; asked = ask;
    units.forEach((u, j) => tset(u, j < n ? 1 : 0, now, Math.abs(j - from) * 60));
    capFar.classList.toggle("hi", ask > budget);
    capNear.classList.toggle("hi", ask > budget);
    read.textContent = ask < 0 ? "rest" : ask > budget ? `cap ${budget}` : `repay ${n}`;
    B.wake();
  }

  // hit: the disc whose rest centre is nearest the pointer's screen height; rest discs never move
  const ys = discs.map((_, i) => P(SX, SY, (i + 0.5) * T)[1]);
  function hit([, y]) {
    const i = ys.reduce((b, c, n) => (Math.abs(c - y) < Math.abs(ys[b] - y) ? n : b), 0);
    return y < ys[DEBT - 1] - T * 2 ? 0 : DEBT - i;
  }

  bag.add(pointer(stage, {
    move: (p) => { const a = hit(p); setPaid(Math.min(a, budget), a); },
    leave: () => setPaid(REST, -1),
  }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => { budget = Math.round(v); drawCap(); setPaid(Math.min(asked < 0 ? REST : asked, budget), asked); },
    destroy: bag.dispose,
  };
}

hairline({
  name: "repay",
  means: "A tray of budget coins beside a stack of debt: each coin lands on the stack and takes one disc with it, never past the budget.",
  rules: [1, 2, 3, 4],
  range: [2, 4, 6],
  tour: [[260, 120], [260, 144], [260, 202], null],
  mount,
});
