/**
 * Freeze: a row of price tiles on a plinth, one tile per reading of the feed,
 * Friday afternoon to Sunday night. Each tile stands as tall as its price.
 * Over the weekend run an ice slab lies on the tiles' tops: under it every
 * tile holds Friday's last price, flat, and past it the feed comes back lower.
 * The pointer is now: tiles up to it stand, later ones sink to stubs, staggered
 * out from the pointer, and the slab rides the tallest tile under it. The
 * slider is how much the price moves while the feed is live.
 */
const {
  Cam, fit, prism, proj, facing, rings, tween, tset, tval, tdone,
  mk, pointer, put, register, disposer, solid,
} = HL;

const N = 13, CELL = 13, FOOT = 9.5, D = 20, BASE = 30, STUB = 3, SLAB = 4, F0 = 4, F1 = 9;
// each reading's distance from BASE, before the slider scales it: live, then frozen at Friday's last, then the gap
const MOVE = [-9, 3, -5, 7, 9, 9, 9, 9, 9, 9, -14, -10, -12];
const WHEN = ["fri 16:00", "fri 17:00", "fri 18:00", "fri 19:00", "fri 20:00", "sat 04:00", "sat 12:00",
  "sat 20:00", "sun 04:00", "sun 12:00", "sun 20:00", "sun 21:00", "sun 22:00"];

function mount({ stage, svg, read }, value) {
  const bag = disposer();
  let amp = value, act = -1;
  const price = (j) => BASE + MOVE[j] * amp;

  const C = Cam(45, 0.5, 1.72);
  fit(C, [[-5, -5, -5], [N * CELL + 5, D + 5, -5], [N * CELL + 5, -5, -5], [-5, D + 5, -5], [F0 * CELL, 0, BASE + 9 * 1.6 + SLAB]], 200, 166);
  const P = proj(C), front = facing(C);

  const g = mk("g", {}, svg);
  const [pr, pi] = rings(-5, -5, N * CELL + 5, D + 5, 7, 2);
  put(solid(g), prism(P, front, pr, pi, -5, 0));

  // tiles back to front; the slab is painted after the frozen run and before the tiles that come after it
  const tiles = [];
  let slab = null;
  for (let j = 0; j < N; j++) {
    const x0 = j * CELL + (CELL - FOOT) / 2, [ring, inner] = rings(x0, 0, x0 + FOOT, D, 2.4, 0.9);
    tiles.push({ ring, inner, tw: tween(price(j)), el: solid(g), drawn: NaN });
    if (j === F1) slab = solid(g);
  }
  const [sr, si] = rings(F0 * CELL + 1, -3, (F1 + 1) * CELL - 1, D + 3, 4, 1.4);
  let slabAt = NaN;
  slab.sil.classList.add("hi");

  function draw(now) {
    let top = 0;
    tiles.forEach((t, j) => {
      const h = Math.max(0.6, tval(t.tw, now));
      if (j >= F0 && j <= F1) top = Math.max(top, h);
      if (h === t.drawn) return;
      t.drawn = h;
      put(t.el, prism(P, front, t.ring, t.inner, 0, h));
    });
    if (top === slabAt) return;
    slabAt = top;
    put(slab, prism(P, front, sr, si, top, top + SLAB));
  }

  const B = register(stage, (_dt, now) => {
    draw(now);
    return tiles.some((t) => !tdone(t.tw, now));
  });
  bag.add(B.unregister);

  /** Now moves to reading a (-1: the whole weekend stands). Tiles after now sink, staggered out from the pointer. */
  function setNow(a) {
    if (a === act) return;
    const now = performance.now(), from = a >= 0 ? a : act;
    act = a;
    tiles.forEach((t, j) => {
      tset(t.tw, a < 0 || j <= a ? price(j) : STUB, now, Math.abs(j - from) * 40);
      t.el.sil.classList.toggle("hi", j === a && (a < F0 || a > F1));
    });
    slab.sil.classList.toggle("hi", a < 0 || (a >= F0 && a <= F1));
    read.textContent = a < 0 ? "rest" : WHEN[a];
    B.wake();
  }

  // hit: the tile whose rest centre is nearest the pointer's screen x; rest centres never move
  const cx = tiles.map((_, j) => P((j + 0.5) * CELL, D / 2, BASE / 2)[0]);
  const hit = ([x]) => cx.reduce((b, c, j) => (Math.abs(c - x) < Math.abs(cx[b] - x) ? j : b), 0);

  bag.add(pointer(stage, { move: (p) => setNow(hit(p)), leave: () => setNow(-1) }));
  bag.add(() => svg.replaceChildren());

  return {
    set: (v) => {
      amp = v;
      const now = performance.now();
      tiles.forEach((t, j) => tset(t.tw, act < 0 || j <= act ? price(j) : STUB, now, 0));
      B.wake();
    },
    destroy: bag.dispose,
  };
}

hairline({
  name: "freeze",
  means: "Price tiles, one per reading: live until Friday 20:00, then held flat under ice at Friday's price until Sunday 20:00.",
  rules: [1, 2, 5, 10],
  range: [0.4, 1, 1.6],
  tour: [[137, 100], [216, 130], [271, 178], null],
  mount,
});
