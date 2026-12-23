// VibesByVince — Streamers Toolbox: the electric edge on the open tab
//
// A spark circles the open tab in that tool's color. Switching tools sends
// a quick bolt along the bar from the old tab to the new one. Decoration
// only: it's hidden from screen readers, takes no clicks, and doesn't run
// for people who ask their device for less motion (they keep the steady
// neon outline from css/streamers.css).

(() => {
  const bar = document.querySelector('.hub-tabs');
  const list = document.querySelector('.hub-tabs__inner');
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!bar || !ctx) return;
  canvas.className = 'hub-spark';
  canvas.setAttribute('aria-hidden', 'true');
  bar.append(canvas);

  const LAP_MS = 3400; // once around the tab
  const JITTER_MS = 60; // how often the lightning changes shape
  const BOLT_MS = 300; // tab to tab
  const FLASH_MS = 420; // the new tab lighting up
  const RADIUS = 10; // same as .hub-tab

  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  let open = null; // the tab the spark is on
  let color = '#fff';
  let bolt = null; // { from: element, color, start }
  let noise = [];
  let noiseAt = 0;

  // rectangle of a tab in canvas coordinates
  function box(tab, origin) {
    const r = tab.getBoundingClientRect();
    return { x: r.left - origin.left, y: r.top - origin.top, w: r.width, h: r.height };
  }

  // the point d pixels along a rounded rectangle, and which way is outward
  function around(b, d) {
    const r = RADIUS;
    const sides = [b.w - 2 * r, b.h - 2 * r];
    const corner = (Math.PI * r) / 2;
    const total = 2 * (sides[0] + sides[1]) + 4 * corner;
    d = ((d % total) + total) % total;
    const starts = [[b.x + r, b.y], [b.x + b.w, b.y + r], [b.x + b.w - r, b.y + b.h], [b.x, b.y + b.h - r]];
    const centers = [[b.x + b.w - r, b.y + r], [b.x + b.w - r, b.y + b.h - r], [b.x + r, b.y + b.h - r], [b.x + r, b.y + r]];
    const along = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const out = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (let i = 0; i < 4; i++) {
      const side = sides[i % 2];
      if (d <= side) return { x: starts[i][0] + along[i][0] * d, y: starts[i][1] + along[i][1] * d, nx: out[i][0], ny: out[i][1] };
      d -= side;
      if (d <= corner) {
        const a = -Math.PI / 2 + (i * Math.PI) / 2 + d / r;
        return { x: centers[i][0] + Math.cos(a) * r, y: centers[i][1] + Math.sin(a) * r, nx: Math.cos(a), ny: Math.sin(a) };
      }
      d -= corner;
    }
    return { x: b.x + r, y: b.y, nx: 0, ny: -1 };
  }
  const lap = (b) => 2 * (b.w + b.h) - 8 * RADIUS + 2 * Math.PI * RADIUS;

  // lightning: a soft wide glow, the color, then a white-hot core.
  // alphas fade it along its length
  function lightning(points, tint, strength) {
    for (const [width, style, alpha] of [[8, tint, 0.16], [3, tint, 0.75], [1.1, '#fff', 0.95]]) {
      ctx.lineWidth = width;
      ctx.strokeStyle = style;
      for (let i = 1; i < points.length; i++) {
        ctx.globalAlpha = alpha * strength * points[i].a;
        ctx.beginPath();
        ctx.moveTo(points[i - 1].x, points[i - 1].y);
        ctx.lineTo(points[i].x, points[i].y);
        ctx.stroke();
      }
    }
  }

  function arc(b, head, length, strength, seed) {
    const steps = Math.max(8, Math.round(length / 6));
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps; // 0 = tail, 1 = head
      const p = around(b, head - length * (1 - t));
      const push = noise[(i * 7 + seed) % noise.length] * 4 * Math.sin(Math.PI * Math.min(1, t * 1.05));
      points.push({ x: p.x + p.nx * push, y: p.y + p.ny * push, a: t * t, p });
    }
    lightning(points, color, strength);
    // two little forks near the head
    for (const at of [0.62, 0.86]) {
      const start = points[Math.round(steps * at)];
      const n = noise[(seed + Math.round(at * 40)) % noise.length];
      if (Math.abs(n) < 0.35) continue; // not every time
      const side = n > 0 ? 1 : -0.6;
      const mid = { x: start.x + start.p.nx * 4 * side + n * 3, y: start.y + start.p.ny * 4 * side + n * 3, a: 0.7 };
      lightning([start, mid, { x: mid.x + start.p.nx * 4 * side - n * 4, y: mid.y + start.p.ny * 4 * side + n * 4, a: 0.4 }], color, strength);
    }
  }

  function draw(now) {
    frame = requestAnimationFrame(draw);
    const tab = list.querySelector('.hub-tab.is-on');
    if (!tab) return;
    if (tab !== open) {
      if (open) bolt = { from: open, color, start: now };
      open = tab;
      color = getComputedStyle(tab).getPropertyValue('--tool').trim() || '#fff';
    }

    const origin = canvas.getBoundingClientRect();
    const scale = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(origin.width * scale);
    const h = Math.round(origin.height * scale);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, origin.width, origin.height);
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'butt'; // round ends overlap and look like beads

    if (now - noiseAt > JITTER_MS) {
      noiseAt = now;
      noise = Array.from({ length: 61 }, () => Math.random() * 2 - 1);
    }

    const b = box(tab, origin);
    let power = 1;
    if (bolt) {
      const age = now - bolt.start;
      // a tool in another group is hidden now: strike from the group's name
      const a = box(bolt.from.hidden ? bar.querySelector('.hub-group.is-on') : bolt.from, origin);
      const from = { x: a.x + a.w / 2, y: a.y + a.h / 2 };
      const to = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      if (age < BOLT_MS) {
        const reach = 1 - (1 - Math.min(1, age / (BOLT_MS * 0.6))) ** 3;
        const gone = Math.max(0, (age / BOLT_MS - 0.45) / 0.55); // the tail follows
        const dist = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        const steps = Math.max(6, Math.round(dist / 14));
        const points = [];
        for (let i = 0; i <= steps; i++) {
          const t = gone + (reach - gone) * (i / steps);
          const push = noise[(i * 5) % noise.length] * 9 * Math.sin((Math.PI * i) / steps);
          points.push({ x: from.x + (to.x - from.x) * t - ((to.y - from.y) / dist) * push, y: from.y + (to.y - from.y) * t + ((to.x - from.x) / dist) * push, a: 0.35 + 0.65 * (i / steps) });
        }
        lightning(points, color, 0.95);
      }
      const lit = (age - BOLT_MS * 0.5) / FLASH_MS;
      power = Math.max(0, Math.min(1, lit * 2));
      if (lit > 0 && lit < 1) {
        // the whole edge lights up as the bolt lands
        const total = lap(b);
        const ring = [];
        for (let i = 0; i <= 60; i++) {
          const p = around(b, (total * i) / 60);
          const push = noise[i % 60] * 3 * (1 - lit);
          ring.push({ x: p.x + p.nx * push, y: p.y + p.ny * push, a: 1 });
        }
        lightning(ring, color, (1 - lit) ** 2);
      }
      if (lit >= 1) bolt = null;
    }

    const total = lap(b);
    const head = ((now % LAP_MS) / LAP_MS) * total;
    arc(b, head, total * 0.34, power, 3);
    arc(b, head + total / 2, total * 0.2, power * 0.6, 31);
    ctx.globalAlpha = 1;
  }

  function start() {
    cancelAnimationFrame(frame);
    canvas.hidden = calm.matches;
    open = null;
    bolt = null;
    if (!calm.matches) frame = requestAnimationFrame(draw);
  }
  calm.addEventListener('change', start);
  start();
})();
