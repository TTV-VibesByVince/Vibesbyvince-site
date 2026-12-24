// VibesByVince — shared pieces for the Streamers Toolbox graphics tools
//
// Everything here runs in the visitor's browser: logos are read straight
// from their device and drawn on a canvas, nothing is uploaded.
//
//   TB.brand        name, logo and colors, shared by every graphics tool,
//                   so what you type in one tool is already in the next
//   TB.brandFields  builds the inputs for it (call once per tool)
//   TB.onBrand      run a function whenever the branding changes
//   TB.drawBackground / fitLines / drawLines / drawLogo   canvas drawing
//   TB.download     save a canvas as a PNG
//   TB.downloadZip  save several files as one .zip

const TB = (() => {
  const THEMES = [
    { id: 'vibes', name: 'Vibes', bg1: '#16062b', bg2: '#8a2bff', accent: '#ff7ade', text: '#ffffff' },
    { id: 'electric', name: 'Electric', bg1: '#050b24', bg2: '#1f4dff', accent: '#37f2e0', text: '#ffffff' },
    { id: 'ember', name: 'Ember', bg1: '#1c0606', bg2: '#c22a12', accent: '#ffc247', text: '#ffffff' },
    { id: 'toxic', name: 'Toxic', bg1: '#04140d', bg2: '#0c6b45', accent: '#a6ff4d', text: '#ffffff' },
    { id: 'rose', name: 'Rose', bg1: '#2a0618', bg2: '#c81e6a', accent: '#ffd0e4', text: '#ffffff' },
    { id: 'mono', name: 'Mono', bg1: '#0c0c0f', bg2: '#3c3d47', accent: '#d5d7e0', text: '#ffffff' },
    { id: 'cotton', name: 'Cotton', bg1: '#ffe3f4', bg2: '#bfe0ff', accent: '#8a1f86', text: '#26103d' },
    { id: 'sunny', name: 'Sunny', bg1: '#ffe14d', bg2: '#ff9d2e', accent: '#7a1f00', text: '#241200' },
  ];
  const COLOR_FIELDS = [['bg1', 'Background 1'], ['bg2', 'Background 2'], ['accent', 'Accent'], ['text', 'Text']];
  const MAX_LOGO_PX = 1600; // plenty for the biggest graphic, and keeps redraws quick

  const { id: themeId, name: _n, ...startColors } = THEMES[0];
  const brand = { name: '', logo: null, logoName: '', theme: themeId, colors: startColors };

  /* ---------- sharing changes between tools ---------- */

  const listeners = [];
  const onBrand = (fn) => listeners.push(fn);
  const changed = () => listeners.forEach((fn) => fn());

  /* ---------- images ---------- */

  // Reads a picture file into a canvas no larger than maxPx on a side.
  async function readImage(file, maxPx = MAX_LOGO_PX) {
    if (!file || !file.type.startsWith('image/')) throw new Error('not an image');
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      // an SVG without a size reports 0
      const w = img.naturalWidth || 1000;
      const h = img.naturalHeight || 1000;
      const scale = Math.min(1, maxPx / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w * scale));
      c.height = Math.max(1, Math.round(h * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /* ---------- branding inputs ---------- */

  function brandFields(root, prefix) {
    root.innerHTML = `
      <label class="fld"><span class="label">Your name</span>
        <input class="field" type="text" id="${prefix}-name" maxlength="40" autocomplete="off" spellcheck="false" placeholder="YourName"></label>
      <div class="fld">
        <span class="label" id="${prefix}-logo-l">Logo (optional)</span>
        <div class="logo-pick">
          <label class="drop"><input class="sr" type="file" accept="image/*" aria-labelledby="${prefix}-logo-l"><span class="drop__text">Choose a picture, or drop one here</span></label>
          <button class="small-btn" type="button" data-remove hidden>Remove</button>
        </div>
        <p class="fld-msg" role="status" data-msg></p>
      </div>
      <fieldset class="fld"><legend class="label">Colors</legend>
        <div class="themes">${THEMES.map((t) => `
          <label class="theme" style="--a:${t.bg1};--b:${t.bg2};--c:${t.accent}"><input class="sr" type="radio" name="${prefix}-theme" value="${t.id}"><span class="theme__dot" aria-hidden="true"></span><span>${t.name}</span></label>`).join('')}
        </div>
        <div class="colors">${COLOR_FIELDS.map(([key, label]) => `
          <label class="color"><input type="color" data-color="${key}"><span>${label}</span></label>`).join('')}
        </div>
        <p class="fld-msg" data-contrast hidden>Your text may be hard to read on these background colors.</p>
      </fieldset>`;

    const nameEl = root.querySelector(`#${prefix}-name`);
    const fileEl = root.querySelector('input[type="file"]');
    const drop = root.querySelector('.drop');
    const remove = root.querySelector('[data-remove]');
    const msg = root.querySelector('[data-msg]');

    nameEl.addEventListener('input', () => { brand.name = nameEl.value; changed(); });

    async function useFile(file) {
      if (!file) return;
      try {
        brand.logo = await readImage(file);
        brand.logoName = file.name;
        msg.textContent = '';
        changed();
      } catch {
        msg.textContent = "That file couldn't be opened as a picture. Try a PNG or JPG.";
      }
    }
    fileEl.addEventListener('change', () => { useFile(fileEl.files[0]); fileEl.value = ''; });
    drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', (e) => {
      e.preventDefault();
      drop.classList.remove('is-over');
      useFile(e.dataTransfer.files[0]);
    });
    remove.addEventListener('click', () => {
      brand.logo = null;
      brand.logoName = '';
      changed();
      fileEl.focus();
    });

    root.addEventListener('change', (e) => {
      if (e.target.name !== `${prefix}-theme`) return;
      const { id, name, ...colors } = THEMES.find((t) => t.id === e.target.value);
      brand.theme = id;
      brand.colors = colors;
      changed();
    });
    root.addEventListener('input', (e) => {
      const key = e.target.dataset.color;
      if (!key) return;
      brand.theme = null; // no longer one of the presets
      brand.colors = { ...brand.colors, [key]: e.target.value };
      changed();
    });

    function sync() {
      if (nameEl.value !== brand.name) nameEl.value = brand.name;
      root.querySelector('.drop__text').textContent = brand.logo ? brand.logoName : 'Choose a picture, or drop one here';
      remove.hidden = !brand.logo;
      root.querySelectorAll('[type="radio"]').forEach((r) => { r.checked = r.value === brand.theme; });
      root.querySelectorAll('[data-color]').forEach((c) => { c.value = brand.colors[c.dataset.color]; });
      const { bg1, bg2, text } = brand.colors;
      root.querySelector('[data-contrast]').hidden = Math.min(contrast(text, bg1), contrast(text, bg2)) >= 2.5;
    }
    onBrand(sync);
    sync();
  }

  /* ---------- colors ---------- */

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const alpha = (hex, a) => `rgba(${rgb(hex).join(',')},${a})`;

  // WCAG contrast ratio between two colors (1 to 21)
  function contrast(a, b) {
    const lum = (hex) => {
      const [r, g, bl] = rgb(hex).map((v) => {
        const c = v / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
    };
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }

  /* ---------- drawing ---------- */

  // style: 'glow', 'gradient', 'slashes' or 'dots'
  function drawBackground(ctx, w, h, colors, style) {
    const { bg1, bg2, accent } = colors;
    ctx.save();
    ctx.fillStyle = bg1;
    ctx.fillRect(0, 0, w, h);

    if (style === 'glow') {
      const blob = (x, y, r, color, a) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, alpha(color, a));
        g.addColorStop(0.5, alpha(color, a * 0.35));
        g.addColorStop(1, alpha(color, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      };
      const r = Math.max(w, h);
      blob(w * 0.12, h * 1.05, r * 0.6, bg2, 0.95);
      blob(w * 0.95, h * -0.05, r * 0.5, bg2, 0.75);
      blob(w * 0.8, h * 1.2, r * 0.32, accent, 0.4);
    } else {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, bg1);
      g.addColorStop(1, bg2);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }

    if (style === 'slashes') {
      // slanted bars in two opposite corners, clear of the middle
      const lean = Math.min(h * 0.45, w * 0.12);
      const unit = Math.min(w * 0.02, h * 0.07);
      const bar = (x, bw, a) => {
        ctx.fillStyle = alpha(accent, a);
        ctx.beginPath();
        ctx.moveTo(x + lean, 0);
        ctx.lineTo(x + lean + bw, 0);
        ctx.lineTo(x + bw, h);
        ctx.lineTo(x, h);
        ctx.fill();
      };
      bar(w - lean * 0.55 - unit, w, 0.16);
      bar(w - lean * 0.55 - unit * 2.6, unit, 0.5);
      bar(w - lean * 0.55 - unit * 3.7, unit * 0.5, 0.3);
      bar(-w - lean * 0.45 + unit, w, 0.1);
      bar(-lean * 0.45 + unit * 2, unit * 0.5, 0.3);
    }

    if (style === 'dots') {
      // dots that shrink away from the top right and bottom left corners
      const step = Math.max(8, Math.min(w, h) / 22);
      const reach = Math.max(w, h) * 0.42;
      ctx.fillStyle = alpha(accent, 0.4);
      ctx.beginPath();
      for (let row = 0, y = step / 2; y < h + step; y += step, row++) {
        for (let x = row % 2 ? step : step / 2; x < w + step; x += step) {
          const near = Math.min(Math.hypot(w - x, y), Math.hypot(x, h - y));
          const r = step * 0.36 * (1 - near / reach);
          if (r < step * 0.04) continue;
          ctx.moveTo(x + r, y);
          ctx.arc(x, y, r, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }
    ctx.restore();
  }

  const FONTS = {
    rajdhani: (size) => `700 ${size}px Rajdhani, Inter, system-ui, sans-serif`,
    inter: (size) => `600 ${size}px Inter, system-ui, sans-serif`,
  };
  // the canvas doesn't wait for web fonts by itself
  const fontsReady = Promise.all(Object.values(FONTS).map((f) => document.fonts.load(f(40))))
    .catch(() => {});

  function wrap(ctx, text, maxW) {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxW) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
    return lines;
  }

  // Finds the biggest size up to `size` at which the text fits maxW in at
  // most maxLines lines. Returns everything drawLines needs.
  function fitLines(ctx, text, font, size, maxW, maxLines = 1) {
    let lines;
    for (;;) {
      ctx.font = FONTS[font](size);
      lines = maxLines > 1 ? wrap(ctx, text, maxW) : [text];
      const wide = Math.max(...lines.map((l) => ctx.measureText(l).width));
      if ((lines.length <= maxLines && wide <= maxW) || size <= 6) break;
      size = Math.max(6, size * 0.96);
    }
    const last = ctx.measureText(lines[lines.length - 1]);
    const cap = ctx.measureText('H').actualBoundingBoxAscent;
    const lead = size * 1.06;
    return {
      lines, font, size, cap, lead,
      width: Math.max(...lines.map((l) => ctx.measureText(l).width)),
      height: cap + lead * (lines.length - 1),
      descent: last.actualBoundingBoxDescent,
    };
  }

  // x is the left edge, middle or right edge, depending on align
  function drawLines(ctx, t, x, top, color, align) {
    ctx.font = FONTS[t.font](t.size);
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    t.lines.forEach((line, i) => ctx.fillText(line, x, top + t.cap + t.lead * i));
  }

  function drawLogo(ctx, logo, x, y, w, h, round) {
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    if (round) {
      ctx.beginPath();
      ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 2, 0, Math.PI * 2);
      ctx.clip();
      // fill the circle: crop the longer side
      const side = Math.min(logo.width, logo.height);
      ctx.drawImage(logo, (logo.width - side) / 2, (logo.height - side) / 2, side, side, x, y, w, h);
    } else {
      ctx.drawImage(logo, x, y, w, h);
    }
    ctx.restore();
  }

  /* ---------- saving ---------- */

  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

  function saveBlob(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return name;
  }

  function download(canvas, parts) {
    return new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('no image'));
        resolve(saveBlob(blob, `${[...parts.map(slug).filter(Boolean), `${canvas.width}x${canvas.height}`].join('-')}.png`));
      }, 'image/png');
    });
  }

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
  const downloadZip = (files, name) => saveBlob(zip(files), name);

  // runs fn at most once per frame, however often it's asked to
  function perFrame(fn) {
    let queued = false;
    return () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => { queued = false; fn(); });
    };
  }

  return {
    THEMES, brand, onBrand, brandFields, readImage, fontsReady,
    drawBackground, fitLines, drawLines, drawLogo, download, png, downloadZip, slug, perFrame, contrast, alpha,
  };
})();
