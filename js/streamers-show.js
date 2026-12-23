// VibesByVince — Streamers Toolbox: drawing shared by the Wheel and Raffle
// tabs and the browser source (/streamers/live), so all of them look and
// move the same.

window.ToolboxShow = (() => {
  const TAU = Math.PI * 2;
  const MIN_LABEL_PX = 8; // slices thinner than this get no name
  const COLORS = [
    { bg: '#9b5cff', ink: '#ffffff' }, // purple
    { bg: '#ff4fd8', ink: '#1a0716' }, // pink
    { bg: '#37f2e0', ink: '#06201d' }, // cyan
    { bg: '#2f5bff', ink: '#ffffff' }, // blue
  ];

  // Runs step(0 → 1) over ms, then done(). Returns a function that stops it.
  function animate(ms, step, done) {
    const start = performance.now();
    let id = 0;
    const frame = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / ms));
      step(t);
      if (t < 1) id = requestAnimationFrame(frame);
      else done();
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }

  /* ---------- the wheel ---------- */

  const SPIN_MS = 5200;

  // slice colours: repeat the four, but never put two of the same next to
  // each other, including where the last slice meets the first
  function colorFor(i, n) {
    if (n > 1 && i === n - 1 && n % COLORS.length === 1) return COLORS[2];
    return COLORS[i % COLORS.length];
  }

  // shrink a long name down to 65% of the normal size, then trim it
  function fitText(ctx, text, maxWidth, size) {
    for (let s = size; s >= size * 0.65; s -= 1) {
      ctx.font = `700 ${Math.round(s)}px Rajdhani, system-ui, sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) return text;
    }
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
    return t + '…';
  }

  // rotation is in radians, clockwise; the pointer is on the right (angle 0).
  // Returns false when there are too many options to fit the names.
  function drawWheel(canvas, options, rotation) {
    const ctx = canvas.getContext('2d');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = canvas.clientWidth || 520;
    if (canvas.width !== Math.round(size * dpr)) {
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = size / 2;
    const r = c - 6;
    ctx.clearRect(0, 0, size, size);

    // outer ring
    ctx.beginPath();
    ctx.arc(c, c, r + 4, 0, TAU);
    ctx.fillStyle = '#1b1128';
    ctx.fill();

    const n = options.length;
    if (!n) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, TAU);
      ctx.fillStyle = '#120b1c';
      ctx.fill();
      ctx.fillStyle = '#b3a6c9';
      ctx.font = `600 ${Math.round(size / 24)}px Inter, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Add some options', c, c - size / 7);
      return true;
    }

    const seg = TAU / n;
    // the name has to fit the slice's width partway out from the middle;
    // with lots of options the slices are too thin, so names are left off
    const sliceWidth = (TAU * r * 0.7) / n;
    const fontSize = Math.min(size / 17, sliceWidth * 0.85);
    const labels = fontSize >= MIN_LABEL_PX;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';

    for (let i = 0; i < n; i++) {
      const a0 = rotation + i * seg;
      const col = colorFor(i, n);
      ctx.beginPath();
      ctx.moveTo(c, c);
      ctx.arc(c, c, r, a0, a0 + seg);
      ctx.closePath();
      ctx.fillStyle = col.bg;
      ctx.fill();
      if (n > 1 && sliceWidth > 4) {
        ctx.strokeStyle = 'rgba(8, 5, 13, 0.55)';
        ctx.lineWidth = sliceWidth > 12 ? 2 : 1;
        ctx.stroke();
      }

      if (!labels) continue;
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(a0 + seg / 2);
      ctx.fillStyle = col.ink;
      ctx.fillText(fitText(ctx, options[i], r * 0.68, fontSize), r - 14, 0);
      ctx.restore();
    }

    // soft inner shadow for depth
    const g = ctx.createRadialGradient(c, c, r * 0.6, c, c, r);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.22)');
    ctx.beginPath();
    ctx.arc(c, c, r, 0, TAU);
    ctx.fillStyle = g;
    ctx.fill();
    return labels;
  }

  // Spins from one rotation to the target (where the winner is under the
  // pointer) after a number of full turns.
  function spinWheel({ from, target, turns = 6, ms = SPIN_MS }, onTurn, done) {
    const to = target + TAU * Math.ceil((from + TAU * turns - target) / TAU);
    return animate(ms, (t) => onTurn(from + (to - from) * (1 - Math.pow(1 - t, 4))), () => done(to % TAU));
  }

  /* ---------- the raffle's rolling names ---------- */

  const ROLL_MS = 5500;

  function reelRow(text) {
    const div = document.createElement('div');
    div.className = 'rf__row';
    const span = document.createElement('span');
    span.textContent = text;
    // long names get smaller letters; the longest wrap onto two lines
    if (text.length > 14) span.style.fontSize = `${Math.max(0.5, 14 / text.length)}em`;
    div.appendChild(span);
    return div;
  }

  // reel = the three-row window, with the strip of names inside it
  function makeReel(reel) {
    const strip = reel.querySelector('.rf__strip');
    // puts row i in the middle of the window
    const showRow = (i) => {
      strip.style.transform = `translateY(${(-(i - 1) * 100) / strip.children.length}%)`;
    };
    const look = (won, idle) => {
      reel.classList.toggle('is-won', won);
      reel.classList.toggle('is-idle', idle);
    };
    return {
      idle(text) {
        look(false, true);
        strip.replaceChildren(reelRow(''), reelRow(text), reelRow(''));
        showRow(1);
      },
      // a winner without the roll (the browser source was opened after it)
      won(name) {
        strip.replaceChildren(reelRow(''), reelRow(name), reelRow(''));
        showRow(1);
        look(true, false);
      },
      // rolls through the names; the second to last one is the winner
      roll(rows, skip, done) {
        const stop = rows.length - 2;
        strip.replaceChildren(...rows.map(reelRow));
        look(false, false);
        const end = () => {
          look(true, false);
          done();
        };
        if (skip) {
          showRow(stop);
          end();
          return () => {};
        }
        showRow(1);
        // starts fast, slows down smoothly to a stop
        return animate(ROLL_MS, (t) => showRow(1 + (stop - 1) * (1 - Math.pow(1 - t, 3.5))), end);
      },
    };
  }

  /* ---------- confetti ---------- */

  const PAPER = ['#9b5cff', '#ff4fd8', '#37f2e0', '#2f5bff', '#ffffff'];

  function makeConfetti(canvas) {
    let running = 0;
    const ctx = canvas.getContext('2d');

    function stop() {
      cancelAnimationFrame(running);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }

    function start() {
      stop();
      if (!canvas.clientWidth) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.scale(dpr, dpr);

      // two bursts, from the bottom corners in towards the middle
      const bits = Array.from({ length: 150 }, (_, i) => {
        const left = i % 2 === 0;
        return {
          x: left ? 0 : w,
          y: h * 0.75,
          vx: (left ? 1 : -1) * (0.15 + Math.random() * 0.75) * w,
          vy: -(0.7 + Math.random() * 1.1) * h,
          size: 5 + Math.random() * 6,
          color: PAPER[i % PAPER.length],
          angle: Math.random() * 6.3,
          spin: (Math.random() - 0.5) * 14,
        };
      });
      const LIFE = 2.8; // seconds
      let last = performance.now();
      let age = 0;
      const frame = (now) => {
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        age += dt;
        ctx.clearRect(0, 0, w, h);
        if (age >= LIFE) return;
        ctx.globalAlpha = Math.min(1, (LIFE - age) / 0.8);
        for (const b of bits) {
          b.vx *= 1 - 0.9 * dt;
          b.vy += 1.9 * h * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          b.angle += b.spin * dt;
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(b.angle);
          ctx.fillStyle = b.color;
          ctx.fillRect(-b.size / 2, -b.size / 4, b.size, b.size / 2);
          ctx.restore();
        }
        running = requestAnimationFrame(frame);
      };
      running = requestAnimationFrame(frame);
    }

    return { start, stop };
  }

  return { TAU, SPIN_MS, colorFor, drawWheel, spinWheel, makeReel, makeConfetti };
})();
