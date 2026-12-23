// VibesByVince — Streamers Toolbox: Raffle (the tab on /streamers)
//
// Draws giveaway winners from a list of up to 10,000 names. The winner is
// picked first with crypto.getRandomValues, then the names roll past and
// stop on it, so the animation never affects the odds. Nothing is sent or
// saved.

(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('rf-names');
  if (!box) return;
  const { randomBelow, cleanName, readList, bindUpload } = window.ToolboxList; // streamers-list.js

  const MAX_ENTRIES = 10000;
  const MAX_LEN = 60;
  const ROLL_MS = 5500;
  const ROLL_NAMES = 48; // names that roll past before the winner
  const COLORS = ['#9b5cff', '#ff4fd8', '#37f2e0', '#2f5bff', '#ffffff'];

  let winners = [];
  let drawing = false;

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  const key = (name) => name.toLowerCase();

  function say(text, ok = false) {
    const msg = $('rf-msg');
    msg.textContent = text;
    msg.classList.toggle('fld-msg--ok', ok);
  }

  /* ---------- entrants ---------- */

  // One name per line, or separated by commas. A line in "quotes" is one
  // name even if it has a comma in it (uploads use this).
  function parseNames() {
    const out = [];
    for (const line of box.value.split('\n')) {
      const t = line.trim();
      const parts = /^".*"$/.test(t) && !t.includes('",') ? [t.slice(1, -1)] : t.split(',');
      for (const p of parts) {
        const name = cleanName(p, MAX_LEN);
        if (name) out.push(name);
      }
    }
    return out;
  }

  function entrants() {
    const all = parseNames();
    let list = all;
    if ($('rf-once').checked) {
      const seen = new Set();
      list = all.filter((n) => !seen.has(key(n)) && seen.add(key(n)));
    }
    const repeats = all.length - list.length;
    const over = Math.max(0, list.length - MAX_ENTRIES);
    list = list.slice(0, MAX_ENTRIES);
    let pool = list;
    if ($('rf-remove').checked && winners.length) {
      const won = new Set(winners.map(key));
      pool = list.filter((n) => !won.has(key(n)));
    }
    return { list, pool, repeats, over };
  }

  function refresh() {
    const { list, pool, repeats, over } = entrants();
    const bits = [plural(list.length, $('rf-once').checked ? 'entrant' : 'ticket')];
    if (repeats) bits.push(`${plural(repeats, 'repeat')} ignored`);
    if (pool.length !== list.length) bits.push(`${pool.length.toLocaleString('en-US')} left to draw`);
    $('rf-count').textContent = bits.join(' · ');
    $('rf-over').hidden = !over;
    $('rf-over').textContent = over
      ? `The raffle holds up to ${MAX_ENTRIES.toLocaleString('en-US')}. The last ${over.toLocaleString('en-US')} on the list won't be in the draw.`
      : '';

    box.readOnly = drawing;
    for (const id of ['rf-once', 'rf-remove', 'rf-file']) $(id).disabled = drawing;
    $('rf-clear').disabled = drawing || !box.value;
    $('rf-reset').disabled = drawing;
    $('rf-draw').disabled = drawing || !pool.length;
    $('rf-draw').textContent = drawing ? 'Drawing…' : winners.length ? 'Draw another' : 'Draw a winner';
    if (!drawing && !winners.length) idle(list.length ? 'Ready to draw' : 'Add some names');
    if (!drawing && winners.length && list.length && !pool.length) say('Everyone on the list has won. Add more names or start over.');
  }

  box.addEventListener('input', () => {
    say('');
    refresh();
  });
  $('rf-once').addEventListener('change', refresh);
  $('rf-remove').addEventListener('change', () => {
    say('');
    refresh();
  });

  $('rf-clear').addEventListener('click', () => {
    box.value = '';
    say('');
    refresh();
    box.focus();
  });

  async function loadFile(file) {
    if (drawing) return;
    let items;
    try {
      items = await readList(file, MAX_LEN);
    } catch (err) {
      return say(err.message);
    }
    if (drawing) return; // a draw started while the file was loading
    const lines = items.map((n) => (n.includes(',') ? `"${n}"` : n));
    const before = box.value.replace(/\s+$/, '');
    box.value = (before ? before + '\n' : '') + lines.join('\n');
    say(`Added ${plural(items.length, 'name')} from ${file.name}.`, true);
    refresh();
  }
  bindUpload($('rf-file'), $('rf-drop'), loadFile);

  /* ---------- the draw ---------- */

  const strip = $('rf-strip');

  function row(text) {
    const div = document.createElement('div');
    div.className = 'rf__row';
    const span = document.createElement('span');
    span.textContent = text;
    // long names get smaller letters; the longest wrap onto two lines
    if (text.length > 14) span.style.fontSize = `${Math.max(0.5, 14 / text.length)}em`;
    div.appendChild(span);
    return div;
  }

  // puts row i in the middle of the three-row window
  const showRow = (i) => {
    strip.style.transform = `translateY(${(-(i - 1) * 100) / strip.children.length}%)`;
  };

  function idle(text) {
    $('rf-reel').classList.remove('is-won');
    $('rf-reel').classList.add('is-idle');
    strip.replaceChildren(row(''), row(text), row(''));
    showRow(1);
  }

  // starts fast, slows down smoothly to a stop
  const easeOut = (t) => 1 - Math.pow(1 - t, 3.5);

  function draw() {
    if (drawing) return;
    const { pool } = entrants();
    if (!pool.length) return;
    drawing = true;
    say('');
    stopConfetti();
    $('rf-live').textContent = '';

    const winner = pool[randomBelow(pool.length)];

    // names to roll past; the winner is always at the same spot
    const rows = [];
    for (let i = 0; i < ROLL_NAMES + 3; i++) {
      let name = pool[randomBelow(pool.length)];
      // try not to show the same name twice in a row
      for (let tries = 0; tries < 5 && name === rows[i - 1]; tries++) name = pool[randomBelow(pool.length)];
      rows.push(name);
    }
    const stop = ROLL_NAMES + 1;
    rows[stop] = winner;
    strip.replaceChildren(...rows.map(row));
    $('rf-reel').classList.remove('is-won', 'is-idle');
    refresh();

    if (reduced()) {
      showRow(stop);
      return finish(winner);
    }
    const start = performance.now();
    const frame = (now) => {
      const t = Math.min(1, Math.max(0, (now - start) / ROLL_MS));
      showRow(1 + (stop - 1) * easeOut(t));
      if (t < 1) return requestAnimationFrame(frame);
      finish(winner);
    };
    requestAnimationFrame(frame);
  }

  function finish(winner) {
    drawing = false;
    winners.push(winner);
    $('rf-reel').classList.add('is-won');
    $('rf-live').textContent = `Winner ${winners.length}: ${winner}`;
    renderWinners();
    refresh();
    confetti();
  }

  $('rf-draw').addEventListener('click', draw);

  /* ---------- winners ---------- */

  function renderWinners() {
    $('rf-won').hidden = !winners.length;
    $('rf-winners').replaceChildren(
      ...winners.map((name) => {
        const li = document.createElement('li');
        li.textContent = name;
        return li;
      })
    );
    const list = $('rf-winners');
    list.scrollTop = list.scrollHeight;
  }

  $('rf-copy').addEventListener('click', async () => {
    const text = winners.map((n, i) => `${i + 1}. ${n}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      say('Winners copied.', true);
    } catch {
      say("Your browser blocked copying. Select the winners' names and copy them instead.");
    }
  });

  $('rf-reset').addEventListener('click', () => {
    if (drawing) return;
    winners = [];
    say('');
    stopConfetti();
    $('rf-live').textContent = '';
    renderWinners();
    refresh();
    $('rf-draw').focus();
  });

  /* ---------- confetti ---------- */

  const canvas = $('rf-confetti');
  let confettiFrame = 0;

  function stopConfetti() {
    cancelAnimationFrame(confettiFrame);
    canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  }

  function confetti() {
    stopConfetti();
    if (reduced() || !canvas.clientWidth) return;
    const ctx = canvas.getContext('2d');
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
        color: COLORS[i % COLORS.length],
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
      confettiFrame = requestAnimationFrame(frame);
    };
    confettiFrame = requestAnimationFrame(frame);
  }

  refresh();
})();
