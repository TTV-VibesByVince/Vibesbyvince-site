// VibesByVince — Streamers Toolbox: Wheel (the tab on /streamers)
//
// A spin-the-wheel picker. The list lives only in this page (nothing is
// sent or saved). The winner is picked first with crypto.getRandomValues,
// then the wheel is spun so it lands on that slice, so every option has
// exactly the same chance whatever the animation does.

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('wh-canvas');
  if (!canvas) return;

  const { randomBelow, cleanName, readList, bindUpload } = window.ToolboxList; // streamers-list.js

  const MAX_OPTIONS = 200;
  const MIN_LABEL_PX = 8; // slices thinner than this get no name
  const MAX_LEN = 40;
  const SPIN_MS = 5200;
  const COLORS = [
    { bg: '#9b5cff', ink: '#ffffff' }, // purple
    { bg: '#ff4fd8', ink: '#1a0716' }, // pink
    { bg: '#37f2e0', ink: '#06201d' }, // cyan
    { bg: '#2f5bff', ink: '#ffffff' }, // blue
  ];
  const TAU = Math.PI * 2;

  let options = ['Fortnite', 'Horror game', "Chat's pick", 'Just Chatting', 'Something new', 'Minecraft'];
  let rotation = 0; // radians, clockwise
  let spinning = false;
  let starter = true; // still the example list: an upload replaces it

  const ctx = canvas.getContext('2d');
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  // slice colours: repeat the four, but never put two of the same next to
  // each other, including where the last slice meets the first
  function colorFor(i, n) {
    if (n > 1 && i === n - 1 && n % COLORS.length === 1) return COLORS[2];
    return COLORS[i % COLORS.length];
  }

  /* ---------- drawing ---------- */

  // shrink a long name down to 65% of the normal size, then trim it
  function fitText(text, maxWidth, size) {
    for (let s = size; s >= size * 0.65; s -= 1) {
      ctx.font = `700 ${Math.round(s)}px Rajdhani, system-ui, sans-serif`;
      if (ctx.measureText(text).width <= maxWidth) return text;
    }
    let t = text;
    while (t.length > 1 && ctx.measureText(t + '…').width > maxWidth) t = t.slice(0, -1);
    return t + '…';
  }

  function draw() {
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
      return;
    }

    const seg = TAU / n;
    // the name has to fit the slice's width partway out from the middle;
    // with lots of options the slices are too thin, so names are left off
    const sliceWidth = (TAU * r * 0.7) / n;
    const fontSize = Math.min(size / 17, sliceWidth * 0.85);
    const labels = fontSize >= MIN_LABEL_PX;
    $('wh-thin').hidden = labels;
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
      ctx.fillText(fitText(options[i], r * 0.68, fontSize), r - 14, 0);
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
  }

  /* ---------- list ---------- */

  function renderList() {
    const list = $('wh-list');
    list.textContent = '';
    options.forEach((text, i) => {
      const li = document.createElement('li');
      li.className = 'wh__item';
      const dot = document.createElement('span');
      dot.className = 'wh__dot';
      dot.style.background = colorFor(i, options.length).bg;
      const name = document.createElement('span');
      name.className = 'wh__name';
      name.textContent = text;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'wh__del';
      del.setAttribute('aria-label', `Remove ${text}`);
      del.textContent = '×';
      del.addEventListener('click', () => {
        if (spinning) return;
        options.splice(i, 1);
        changed();
        $('wh-input').focus();
      });
      li.append(dot, name, del);
      list.appendChild(li);
    });
    const n = options.length;
    $('wh-count').textContent = n === 1 ? '1 option' : `${n} options`;
    $('wh-spin').disabled = n < 2 || spinning;
    $('wh-hub').disabled = n < 2 || spinning;
    $('wh-clear').disabled = !n || spinning;
    $('wh-shuffle').disabled = n < 2 || spinning;
  }

  function changed() {
    starter = false;
    renderList();
    draw();
  }

  function say(text, ok = false) {
    const msg = $('wh-msg');
    msg.textContent = text;
    msg.classList.toggle('fld-msg--ok', ok);
  }

  const clean = (s) => cleanName(s, MAX_LEN);

  // adds names to the list; returns how many fitted
  function addItems(items) {
    const parts = items.map(clean).filter(Boolean);
    let added = 0;
    for (const p of parts) {
      if (options.length >= MAX_OPTIONS) break;
      options.push(p);
      added++;
    }
    say(added < parts.length ? `The wheel holds up to ${MAX_OPTIONS} options, so ${parts.length - added} didn't fit.` : '');
    if (added) changed();
    return added;
  }

  const addText = (raw) => addItems(raw.split(/[\n,]/));

  /* ---------- uploading a list ---------- */

  async function loadFile(file) {
    if (spinning || !file) return;
    let items;
    try {
      items = await readList(file, MAX_LEN);
    } catch (err) {
      return say(err.message);
    }
    if (spinning) return; // a spin started while the file was loading
    if (starter) options = [];
    const before = options.length;
    const added = addItems(items);
    if (!added) return;
    $('wh-result').hidden = true;
    if (added === items.length) say(`Added ${added} option${added === 1 ? '' : 's'} from ${file.name}.`, true);
    else if (!before) say(`Added the first ${added} of ${items.length} from ${file.name}. The wheel holds up to ${MAX_OPTIONS}.`);
  }

  bindUpload($('wh-file'), $('wh-drop'), loadFile);

  $('wh-add').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('wh-input');
    if (spinning) return;
    if (addText(input.value)) input.value = '';
    input.focus();
  });

  $('wh-input').addEventListener('paste', (e) => {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\n,]/.test(text) || spinning) return;
    e.preventDefault();
    addText(text);
  });

  $('wh-shuffle').addEventListener('click', () => {
    for (let i = options.length - 1; i > 0; i--) {
      const j = randomBelow(i + 1);
      [options[i], options[j]] = [options[j], options[i]];
    }
    changed();
  });

  $('wh-clear').addEventListener('click', () => {
    options = [];
    $('wh-result').hidden = true;
    changed();
    $('wh-input').focus();
  });

  /* ---------- spinning ---------- */

  // the pointer is on the right (angle 0); returns the slice under it
  function sliceAtPointer() {
    const seg = TAU / options.length;
    const a = (((-rotation) % TAU) + TAU) % TAU;
    return Math.min(options.length - 1, Math.floor(a / seg));
  }

  const easeOut = (t) => 1 - Math.pow(1 - t, 4);

  function spin() {
    if (spinning || options.length < 2) return;
    spinning = true;
    renderList();
    $('wh-result').hidden = true;
    canvas.closest('.wh__wheel').classList.remove('is-won');

    const n = options.length;
    const seg = TAU / n;
    const winner = randomBelow(n);
    const offset = 0.15 + (randomBelow(1000) / 1000) * 0.7; // not on a line
    const target = -(winner + offset) * seg;
    const turns = reduced() ? 1 : 6;
    const from = rotation;
    const to = target + TAU * Math.ceil((from + TAU * turns - target) / TAU);
    const ms = reduced() ? 600 : SPIN_MS;
    const start = performance.now();

    const frame = (now) => {
      const t = Math.min(1, (now - start) / ms);
      rotation = from + (to - from) * easeOut(t);
      draw();
      if (t < 1) return requestAnimationFrame(frame);
      rotation = to % TAU;
      finish(sliceAtPointer());
    };
    requestAnimationFrame(frame);
  }

  function finish(i) {
    const name = options[i];
    $('wh-winner').textContent = name;
    $('wh-result').hidden = false;
    canvas.closest('.wh__wheel').classList.add('is-won');
    spinning = false;
    if ($('wh-remove').checked) {
      options.splice(i, 1);
      changed();
    } else {
      renderList();
      draw();
    }
  }

  $('wh-spin').addEventListener('click', spin);
  $('wh-hub').addEventListener('click', spin);

  // redraw when the wheel changes size or the fonts arrive
  new ResizeObserver(draw).observe(canvas);
  document.fonts.load('700 20px Rajdhani').then(draw, () => {});
  renderList();
  draw();
})();
