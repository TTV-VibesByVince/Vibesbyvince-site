// VibesByVince — Streamers Toolbox: Emote Resizer (the tab on /streamers)
//
// One picture in, every size Twitch asks for out. It all happens on canvases
// in the visitor's browser: the picture is never uploaded.
//
// Sizes and limits are from Twitch's help pages (Subscriber Emote Guide and
// Subscriber Badge Guide, checked December 2026).

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('em-canvas');
  if (!canvas) return;

  // the biggest size comes first; every other size is half of the one before
  const KINDS = {
    emote: { file: 'emote', sizes: [112, 56, 28], limit: 100, tip: 'On Twitch, turn off Auto-resize when you add the emote, then put each size in its own box.' },
    badge: { file: 'badge', sizes: [72, 36, 18], limit: 25, tip: 'Badges are tiny: a simple shape with one or two colors is easiest to read.' },
    discord: { file: 'discord', sizes: [128], limit: 256, tip: 'In Discord, add it under Server Settings, then Emoji.' },
  };
  const ZOOM = [0.5, 4];

  const state = {
    pic: null, // the picture as it was opened
    name: '',
    back: 'keep', // keep, person or color
    done: null, // the picture after the background step
    zoom: 1, // 1 = the whole picture just fits
    x: 0, // moved by this much of the square
    y: 0,
  };
  let job = 0; // so a slow cut-out of an old picture is ignored
  let made = []; // the finished canvases, biggest first
  let later = 0; // timer for redrawing the small sizes
  let outlined = {}; // the picture with its outline

  const picked = (name) => document.querySelector(`[name=${name}]:checked`).value;
  const makeCanvas = (w, h = w) => Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w)), height: Math.max(1, Math.round(h)) });

  /* ---------- backgrounds ---------- */

  // Takes away a plain background: starts at the edges and spreads through
  // every pixel close to the corner color, so the same color inside the
  // picture (white eyes on a white page) stays.
  function removeColor(pic, reach) {
    const { width: w, height: h } = pic;
    const out = makeCanvas(w, h);
    const ctx = out.getContext('2d');
    ctx.drawImage(pic, 0, 0);
    const img = ctx.getImageData(0, 0, w, h);
    const px = img.data;
    const corners = [0, w - 1, (h - 1) * w, h * w - 1].map((i) => i * 4);
    // the corner that is most like the others, in case one is covered
    const apart = (a, b) => Math.hypot(px[a] - px[b], px[a + 1] - px[b + 1], px[a + 2] - px[b + 2]);
    const total = (c) => corners.reduce((sum, o) => sum + apart(c, o), 0);
    const best = corners.reduce((a, b) => (total(b) < total(a) ? b : a));
    const ref = [px[best], px[best + 1], px[best + 2]];
    const far = (i) => Math.hypot(px[i * 4] - ref[0], px[i * 4 + 1] - ref[1], px[i * 4 + 2] - ref[2]);

    const gone = new Uint8Array(w * h);
    const queue = new Int32Array(w * h);
    let end = 0;
    const visit = (i) => {
      if (gone[i] || (px[i * 4 + 3] > 8 && far(i) > reach)) return;
      gone[i] = 1;
      queue[end++] = i;
    };
    for (let x = 0; x < w; x++) { visit(x); visit((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { visit(y * w); visit(y * w + w - 1); }
    for (let at = 0; at < end; at++) {
      const i = queue[at];
      const x = i % w;
      if (x > 0) visit(i - 1);
      if (x < w - 1) visit(i + 1);
      if (i >= w) visit(i - w);
      if (i < (h - 1) * w) visit(i + w);
    }

    for (let i = 0; i < w * h; i++) {
      if (gone[i]) { px[i * 4 + 3] = 0; continue; }
      const x = i % w;
      const edge = (x > 0 && gone[i - 1]) || (x < w - 1 && gone[i + 1]) || (i >= w && gone[i - w]) || (i < (h - 1) * w && gone[i + w]);
      if (!edge) continue;
      // an edge pixel is a mix of picture and background: make it partly
      // see-through and take the background color back out
      const a = Math.min(1, Math.max(0.25, (far(i) - reach * 0.5) / 120));
      for (let c = 0; c < 3; c++) px[i * 4 + c] = (px[i * 4 + c] - ref[c] * (1 - a)) / a;
      px[i * 4 + 3] *= a;
    }
    ctx.putImageData(img, 0, 0);
    return Cutout.fromAlpha(out);
  }

  function backMsg(text, ok = false) {
    $('em-backmsg').textContent = text;
    $('em-backmsg').classList.toggle('fld-msg--ok', ok);
  }

  // Works out state.done from the picture and the background choice.
  // fresh: start from a good size and position again
  async function prepare(fresh) {
    const mine = ++job;
    const { pic, back } = state;
    if (!pic) return;
    backMsg('');
    let done = null;
    if (back === 'color') {
      done = removeColor(pic, Number($('em-reach').value));
      if (!done) backMsg('There\'s no plain background around this picture, or "How much to remove" is too low.');
    } else if (back === 'person') {
      backMsg(Cutout.ready() ? 'Cutting out…' : 'Getting the cut-out tool ready. The first time takes a moment…', true);
      try {
        done = await Cutout.cut(pic);
        if (mine !== job) return;
        backMsg(done ? '' : "Couldn't find a person in this picture.");
      } catch {
        if (mine !== job) return;
        backMsg("The cut-out didn't work. Try again, or use a picture that's already cut out.");
      }
    }
    const clear = done || Cutout.fromAlpha(pic); // trims empty edges too
    state.done = clear || pic;
    if (fresh) {
      state.x = 0;
      state.y = 0;
      const { width: w, height: h } = state.done;
      state.zoom = clear ? 1 : Math.min(ZOOM[1], Math.max(w, h) / Math.min(w, h)); // a photo fills the square
    }
    update();
  }

  /* ---------- drawing ---------- */

  // shrinks in halves, which keeps small pictures clean and sharp
  function shrink(from, w, h) {
    let c = from;
    while (c.width > w * 2 && c.height > h * 2) {
      const half = makeCanvas(c.width / 2, c.height / 2);
      const x = half.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(c, 0, 0, half.width, half.height);
      c = half;
    }
    return c;
  }

  // a stand-in face until there's a picture
  const sample = (() => {
    const c = makeCanvas(400);
    const x = c.getContext('2d');
    const dot = (cx, cy, r, color) => { x.fillStyle = color; x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fill(); };
    dot(200, 200, 196, '#3dabff');
    dot(132, 165, 26, '#0d1430');
    dot(268, 165, 26, '#0d1430');
    x.lineWidth = 26;
    x.lineCap = 'round';
    x.strokeStyle = '#0d1430';
    x.beginPath();
    x.arc(200, 205, 96, 0.35, Math.PI - 0.35);
    x.stroke();
    return c;
  })();

  function drawMaster(size) {
    let pic = state.pic ? state.done : sample;
    const outline = picked('em-outline');
    if (outline !== 'none') {
      // kept until something changes, so dragging stays smooth
      if (outlined.from !== pic || outlined.color !== outline) {
        outlined = { from: pic, color: outline, pic: Cutout.outline(pic, outline, Math.max(pic.width, pic.height) * 0.035) };
      }
      pic = outlined.pic;
    }
    const c = makeCanvas(size);
    const ctx = c.getContext('2d');
    const shape = picked('em-shape');
    if (shape !== 'full') {
      ctx.beginPath();
      ctx.roundRect(0, 0, size, size, shape === 'circle' ? size / 2 : size * 0.18);
      ctx.clip();
    }
    const scale = (size / Math.max(pic.width, pic.height)) * state.zoom;
    const w = pic.width * scale;
    const h = pic.height * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(shrink(pic, w, h), (size - w) / 2 + state.x * size, (size - h) / 2 + state.y * size, w, h);
    return c;
  }

  const bytes = (url) => Math.floor((url.length - url.indexOf(',') - 1) * 0.75);
  const kb = (n) => `${Math.max(0.1, n / 1024).toFixed(1)} KB`;

  // the big picture only
  function drawBig() {
    const master = drawMaster(KINDS[picked('em-kind')].sizes[0] * 4);
    canvas.width = master.width;
    canvas.height = master.height;
    canvas.getContext('2d').drawImage(master, 0, 0);
    $('em-zoomval').textContent = `${Math.round(state.zoom * 100)}%`;
    return master;
  }

  // everything: the big picture, each size, the chat preview and the notes
  function update() {
    clearTimeout(later);
    const kind = KINDS[picked('em-kind')];
    const top = kind.sizes[0];
    const master = drawBig();

    made = kind.sizes.map((size) => {
      const c = makeCanvas(size);
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(shrink(master, size, size), 0, 0, size, size);
      return c;
    });
    const urls = made.map((c) => c.toDataURL('image/png'));
    const has = !!state.pic;

    $('em-sizes').replaceChildren(...made.map((c, i) => {
      const li = document.createElement('li');
      const img = new Image(c.width, c.height);
      img.src = urls[i];
      img.alt = '';
      const label = document.createElement('span');
      label.textContent = `${c.width} × ${c.height}`;
      const weight = document.createElement('small');
      weight.textContent = has ? kb(bytes(urls[i])) : '';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'small-btn';
      btn.dataset.save = i;
      btn.disabled = !has;
      btn.textContent = 'Save';
      btn.setAttribute('aria-label', `Save the ${c.width} by ${c.width} size`);
      li.append(img, label, weight, btn);
      return li;
    }));

    // how it looks in chat: screens with more pixels get the bigger sizes
    const show = kind.sizes.length > 1 ? kind.sizes[2] : 22;
    const set = kind.sizes.length > 1 ? `${urls[2]} 1x, ${urls[1]} 2x, ${urls[0]} 4x` : '';
    const pic = () => {
      const img = new Image(show, show);
      img.src = urls[urls.length - 1];
      if (set) img.srcset = set;
      img.alt = '';
      return img;
    };
    const badge = kind === KINDS.badge;
    for (const box of document.querySelectorAll('.em-chat')) {
      box.replaceChildren(...[['NightOwl', 'that was so good', 'a'], ['PixelPenny', 'one more game', 'b']].map(([who, text, tone], i) => {
        const line = document.createElement('p');
        const name = document.createElement('b');
        name.className = `em-chat__${tone}`;
        name.textContent = who;
        if (badge) line.append(pic(), ' ');
        line.append(name, `: ${text} `);
        if (!badge) line.append(pic(), ...(i ? [' ', pic()] : []));
        return line;
      }));
    }

    const heavy = has && urls.some((u) => bytes(u) > kind.limit * 1024);
    const cut = made[0].getContext('2d').getImageData(0, 0, top, top).data;
    let solid = true;
    for (let i = 3; i < cut.length && solid; i += 4) solid = cut[i] > 250;
    const src = state.done;
    const room = has ? (Math.max(src.width, src.height) / state.zoom) : top;
    $('em-warn').textContent = !has ? ''
      : heavy ? `One of these is over the ${kind.limit} KB limit. Try a simpler picture.`
        : room < top ? 'This picture is small, so it may look blurry. Use a bigger one if you have it.'
          : solid && badge ? 'Twitch wants badges to have a see-through background. Remove the background, or pick the Circle shape.' : '';
    $('em-tip').textContent = kind.tip;
    $('em-stage').classList.toggle('is-sample', !has);
    canvas.classList.toggle('is-draggable', has);
    canvas.tabIndex = has ? 0 : -1;
    $('em-move').hidden = !has;
    $('em-remove').hidden = !has;
    $('em-color-tools').hidden = state.back !== 'color';
    $('em-zoom').value = state.zoom;
    $('em-save').disabled = !has;
    $('em-save').textContent = made.length > 1 ? `Download all ${made.length} sizes` : 'Download PNG';
  }
  const refresh = TB.perFrame(update);
  // while something is being dragged, the small sizes wait for a pause
  const glide = TB.perFrame(() => {
    clearTimeout(later);
    later = setTimeout(update, 120);
    drawBig();
  });

  /* ---------- the picture ---------- */

  async function useFile(file) {
    if (!file) return;
    const msg = $('em-msg');
    try {
      const pic = await TB.readImage(file, 1200);
      state.pic = pic;
      state.name = file.name.replace(/\.[^.]*$/, '');
      $('em-filename').textContent = file.name;
      $('em-saved').textContent = '';
      msg.textContent = file.type === 'image/gif' ? 'If this GIF moves, only its first picture is used. This tool makes still emotes.' : '';
      state.done = pic;
      await prepare(true);
    } catch {
      msg.textContent = "That file couldn't be opened as a picture. Try a PNG or JPG.";
    }
  }
  const drop = $('em-drop');
  $('em-file').addEventListener('change', (e) => { useFile(e.target.files[0]); e.target.value = ''; });
  for (const area of [drop, $('em-stage')]) {
    area.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
    area.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    area.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('is-over');
      useFile(e.dataTransfer.files[0]);
    });
  }
  $('em-remove').addEventListener('click', () => {
    job++;
    Object.assign(state, { pic: null, done: null, zoom: 1, x: 0, y: 0 });
    $('em-filename').textContent = 'Choose a picture, or drop one here';
    $('em-msg').textContent = '';
    $('em-saved').textContent = '';
    backMsg('');
    update();
    $('em-file').focus();
  });

  /* ---------- controls ---------- */

  $('em-tool').addEventListener('change', (e) => {
    if (e.target.name === 'em-back') {
      state.back = e.target.value;
      refresh();
      prepare(true);
    } else if (e.target.type === 'radio') refresh();
  });
  const again = TB.perFrame(() => prepare(false));
  $('em-reach').addEventListener('input', again);
  $('em-zoom').addEventListener('input', (e) => { state.zoom = Number(e.target.value); glide(); });
  $('em-center').addEventListener('click', () => { state.x = 0; state.y = 0; refresh(); });

  const keep = (v) => Math.min(1.5, Math.max(-1.5, v));
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.pic) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { px: e.clientX, py: e.clientY, x: state.x, y: state.y };
    canvas.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    state.x = keep(drag.x + (e.clientX - drag.px) / canvas.clientWidth);
    state.y = keep(drag.y + (e.clientY - drag.py) / canvas.clientWidth);
    glide();
  });
  for (const type of ['pointerup', 'pointercancel']) {
    canvas.addEventListener(type, () => { drag = null; canvas.classList.remove('is-dragging'); });
  }
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step || !state.pic) return;
    e.preventDefault();
    state.x = keep(state.x + step[0] * 0.01);
    state.y = keep(state.y + step[1] * 0.01);
    refresh();
  });

  /* ---------- saving ---------- */

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  function crc32(data) {
    let c = 0xffffffff;
    for (const b of data) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // A plain .zip without compression: PNGs are already compressed.
  // files: [{ name (letters, numbers and dashes), data }]
  function zip(files) {
    const parts = [];
    const index = [];
    let at = 0;
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const { name, data } of files) {
      const label = new TextEncoder().encode(name);
      const info = new DataView(new ArrayBuffer(26)); // the part both headers share
      [[0, 20], [2, 0], [4, 0], [6, time], [8, date]].forEach(([o, v]) => info.setUint16(o, v, true));
      [[10, crc32(data)], [14, data.length], [18, data.length]].forEach(([o, v]) => info.setUint32(o, v, true));
      info.setUint16(22, label.length, true);
      const shared = new Uint8Array(info.buffer);
      parts.push(Uint8Array.of(0x50, 0x4b, 3, 4), shared, label, data);

      const tail = new DataView(new ArrayBuffer(14));
      tail.setUint32(10, at, true);
      index.push(Uint8Array.of(0x50, 0x4b, 1, 2, 20, 0), shared, new Uint8Array(tail.buffer).subarray(0, 14), label);
      at += 30 + label.length + data.length;
    }
    const size = index.reduce((n, p) => n + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, size, true);
    end.setUint32(16, at, true);
    return new Blob([...parts, ...index, end], { type: 'application/zip' });
  }

  const png = (c) => new Promise((ok, no) => { c.toBlob((b) => (b ? b.arrayBuffer().then((a) => ok(new Uint8Array(a)), no) : no(new Error('no image'))), 'image/png'); });
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  const title = () => slug(state.name) || KINDS[picked('em-kind')].file;

  async function save(work) {
    update(); // whatever was changed last
    try {
      $('em-saved').textContent = `Saved ${await work()}.`;
    } catch {
      $('em-saved').textContent = "The picture couldn't be made. Try again.";
    }
  }
  $('em-sizes').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-save]');
    if (!btn) return;
    const i = Number(btn.dataset.save);
    save(() => TB.download(made[i], [title()])).then(() => $('em-sizes').querySelectorAll('button')[i].focus());
  });
  $('em-save').addEventListener('click', () => save(async () => {
    if (made.length === 1) return TB.download(made[0], [title()]);
    const files = await Promise.all(made.map(async (c) => ({ name: `${title()}-${c.width}x${c.width}.png`, data: await png(c) })));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(zip(files));
    a.download = `${title()}-${KINDS[picked('em-kind')].file}-sizes.zip`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return `${a.download}. Open it to get your ${files.length} pictures`;
  }));

  update();
})();
