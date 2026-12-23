// VibesByVince — Streamers Toolbox: Channel Panels (the tab on /streamers)
//
// A matching set of title pictures for the panels under a Twitch stream.
// Drawn on canvases in the visitor's browser; nothing is uploaded.
//
// Twitch shows panel pictures up to 320 px wide and 600 px high, under 1 MB
// (help page "How to Edit Info Panels", checked December 2026).

(() => {
  const $ = (id) => document.getElementById(id);
  const list = $('cp-rows');
  if (!list) return;

  const W = 320;
  const MAX = 20;
  const { SERVICES } = NameOverlay; // the platform logos

  // line drawings on a 24 × 24 grid
  const ICONS = {
    person: ['Person', 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 20.5c.8-4 4-6 8-6s7.2 2 8 6'],
    calendar: ['Calendar', 'M4 6h16v14H4ZM4 10.5h16M8 3v5M16 3v5'],
    rules: ['Checklist', 'M4 6l1.5 1.5L8 5M4 12.5 5.5 14 8 11.5M4 19l1.5 1.5L8 18M12 6.5h8M12 13h8M12 19.5h8'],
    heart: ['Heart', 'M12 20.5C5 15.5 3 12 3 8.7A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 1.7c0 3.3-2 6.8-9 11.8Z'],
    link: ['Link', 'M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12.3 6M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.3-1.3'],
    monitor: ['Computer', 'M3 4h18v12H3ZM9 20h6M12 16v4'],
    gamepad: ['Gamepad', 'M7.5 7h9a5 5 0 0 1 4.9 4l1 4.5a2.8 2.8 0 0 1-4.9 2.3L15.5 15h-7l-2 2.8a2.8 2.8 0 0 1-4.9-2.3l1-4.5a5 5 0 0 1 4.9-4ZM8 9.5v3M6.5 11h3M16 11h.01'],
    question: ['Question', 'M9 8.5a3 3 0 1 1 4.4 2.7c-1 .6-1.4 1.2-1.4 2.3M12 17h.01M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
    trophy: ['Trophy', 'M7 4h10v5a5 5 0 0 1-10 0ZM7 6H3.5c0 3 1.5 4.5 3.8 4.8M17 6h3.5c0 3-1.5 4.5-3.8 4.8M12 14v4M8 20h8'],
    gift: ['Gift', 'M4 11h16v9H4ZM3 7h18v4H3ZM12 7v13M12 7C8 7 7 5.5 7.5 4.3 8.5 2.5 12 4 12 7ZM12 7c4 0 5-1.5 4.5-2.7C15.5 2.5 12 4 12 7Z'],
    bag: ['Shop', 'M5 8h14l1 13H4ZM8.5 10.5V7a3.5 3.5 0 0 1 7 0v3.5'],
    mail: ['Mail', 'M3 5.5h18v13H3ZM3.5 6.5 12 13l8.5-6.5'],
    music: ['Music', 'M9 17.5V5l11-2v12.5M9 17.5a3 3 0 1 1-3-3 3 3 0 0 1 3 3ZM20 15.5a3 3 0 1 1-3-3 3 3 0 0 1 3 3Z'],
    mic: ['Microphone', 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3ZM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21'],
    star: ['Star', 'm12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8Z'],
  };

  const STYLES = { block: 'Block', slant: 'Slant', neon: 'Neon', line: 'Underline' };
  const START = [['About Me', 'person'], ['Schedule', 'calendar'], ['Rules', 'rules'], ['Discord', 's:discord'], ['Socials', 'link'], ['Support', 'heart']];
  const MORE = [['PC & Gear', 'monitor'], ['FAQ', 'question'], ['Games', 'gamepad'], ['Top Fans', 'trophy'], ['Giveaways', 'gift'], ['Merch', 'bag'], ['Business', 'mail'], ['Music', 'music'], ['YouTube', 's:youtube'], ['TikTok', 's:tiktok'], ['Instagram', 's:instagram'], ['X', 's:x']];

  let made = [];
  let next = 1;
  const row = ([text, icon]) => ({ id: next++, text, icon });
  let rows = START.map(row);

  const picked = (name) => document.querySelector(`[name=${name}]:checked`).value;

  /* ---------- drawing ---------- */

  function drawIcon(ctx, icon, cx, cy, size, color) {
    if (icon === 'logo') {
      const { logo } = TB.brand;
      if (!logo) return;
      const k = (size * 1.25) / Math.max(logo.width, logo.height);
      TB.drawLogo(ctx, logo, cx - (logo.width * k) / 2, cy - (logo.height * k) / 2, logo.width * k, logo.height * k, false);
      return;
    }
    ctx.save();
    ctx.translate(cx - size / 2, cy - size / 2);
    ctx.scale(size / 24, size / 24);
    if (icon.startsWith('s:')) {
      ctx.fillStyle = color;
      ctx.fill(new Path2D(SERVICES[icon.slice(2)].d), 'evenodd');
    } else {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(ICONS[icon][1]));
    }
    ctx.restore();
  }

  const poly = (ctx, ...points) => {
    ctx.beginPath();
    points.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x, y));
    ctx.closePath();
  };
  // black or white, whichever reads better on a color
  const on = (color) => (TB.contrast('#ffffff', color) > TB.contrast('#120a1e', color) ? '#ffffff' : '#120a1e');

  function draw(canvas, panel, opts) {
    const { style, h, align, caps } = opts;
    const { bg1, bg2, accent, text } = TB.brand.colors;
    canvas.width = W;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    const icon = panel.icon === 'none' || (panel.icon === 'logo' && !TB.brand.logo) ? '' : panel.icon;
    const label = (caps ? panel.text.toUpperCase() : panel.text).trim();
    const boxed = style === 'block' || style === 'slant'; // the icon has its own box on the left
    const size = Math.min(34, h * 0.42);
    const pad = 16;

    const wash = ctx.createLinearGradient(0, 0, W, 0);
    wash.addColorStop(0, bg1);
    wash.addColorStop(1, bg2);

    let left = pad;
    if (style === 'block') {
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.roundRect(0, 0, W, h, 10);
      ctx.fill();
      if (icon) {
        ctx.save();
        ctx.clip();
        ctx.fillStyle = accent;
        ctx.fillRect(0, 0, 66, h);
        ctx.restore();
        left = 66 + pad;
      }
    } else if (style === 'slant') {
      const lean = h * 0.28;
      poly(ctx, [lean, 0], [W, 0], [W - lean, h], [0, h]);
      ctx.fillStyle = wash;
      ctx.fill();
      ctx.save();
      ctx.clip();
      const edge = icon ? 74 : 14;
      poly(ctx, [0, 0], [edge + lean, 0], [edge, h], [0, h]);
      ctx.fillStyle = accent;
      ctx.fill();
      poly(ctx, [edge + lean + 6, 0], [edge + lean + 11, 0], [edge + 11, h], [edge + 6, h]);
      ctx.globalAlpha = 0.55;
      ctx.fill();
      ctx.restore();
      left = edge + lean / 2 + pad + 6;
    } else if (style === 'neon') {
      ctx.fillStyle = bg1;
      ctx.beginPath();
      ctx.roundRect(0, 0, W, h, 12);
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.beginPath();
      ctx.roundRect(5, 5, W - 10, h - 10, 9);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.shadowColor = accent;
      for (const blur of [14, 6]) { ctx.shadowBlur = blur; ctx.stroke(); }
      ctx.restore();
      left = pad + 6;
    } else {
      ctx.fillStyle = bg1;
      ctx.fillRect(0, 0, W, h);
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, accent);
      g.addColorStop(1, bg2);
      ctx.fillStyle = g;
      ctx.fillRect(0, h - 5, W, 5);
    }

    const mid = (style === 'line' ? h - 5 : h) / 2;
    if (icon && boxed) drawIcon(ctx, icon, style === 'slant' ? 41 : 33, mid, size, on(accent));
    const gap = icon && !boxed ? size + 12 : 0; // the icon sits beside the text
    const right = W - pad - (style === 'slant' ? h * 0.2 : style === 'neon' ? 6 : 0);
    if (style === 'neon') { ctx.shadowColor = accent; ctx.shadowBlur = 10; }
    if (!label) {
      if (gap) drawIcon(ctx, icon, align === 'center' ? W / 2 : left + size / 2, mid, size, accent);
      return;
    }
    const t = TB.fitLines(ctx, label, 'rajdhani', size * 1.05, right - left - gap, 1);
    const x = align === 'center' ? left + (right - left - gap - t.width) / 2 : left;
    if (gap) drawIcon(ctx, icon, x + size / 2, mid, size, style === 'neon' ? text : accent);
    TB.drawLines(ctx, t, x + gap, mid - t.cap / 2, text, 'left');
  }

  const options = () => ({ style: picked('cp-style'), h: Number(picked('cp-h')), align: picked('cp-align'), caps: $('cp-caps').checked });

  function update() {
    const opts = options();
    for (const mini of document.querySelectorAll('[data-cp-style]')) {
      draw(mini, { text: 'About Me', icon: 'person' }, { ...opts, style: mini.dataset.cpStyle, h: 80, align: 'left' });
    }
    const out = $('cp-out');
    made = rows.map((r, i) => {
      let item = out.children[i];
      if (!item) {
        item = document.createElement('li');
        item.innerHTML = '<canvas role="img"></canvas><button class="small-btn" type="button">Save</button>';
        out.append(item);
      }
      const canvas = item.firstElementChild;
      draw(canvas, r, opts);
      const name = r.text.trim() || `Panel ${i + 1}`;
      canvas.setAttribute('aria-label', `${name} panel`);
      item.lastElementChild.dataset.save = i;
      item.lastElementChild.setAttribute('aria-label', `Save the ${name} panel`);
      return canvas;
    });
    while (out.children.length > rows.length) out.lastElementChild.remove();
    $('cp-empty').hidden = rows.length > 0;
    $('cp-save').disabled = !rows.length;
    $('cp-save').textContent = rows.length === 1 ? 'Download the panel' : `Download all ${rows.length || ''} panels`.replace('  ', ' ');
    $('cp-size').textContent = `${W} × ${opts.h} each`;
    $('cp-logohint').hidden = !(rows.some((r) => r.icon === 'logo') && !TB.brand.logo);
  }
  const refresh = TB.perFrame(update);

  /* ---------- the list ---------- */

  const choice = (value, label) => `<option value="${value}">${label}</option>`;
  const iconList = choice('none', 'No icon') + choice('logo', 'Your logo')
    + `<optgroup label="Icons">${Object.entries(ICONS).map(([id, [label]]) => choice(id, label)).join('')}</optgroup>`
    + `<optgroup label="Platforms">${Object.entries(SERVICES).map(([id, s]) => choice(`s:${id}`, s.label)).join('')}</optgroup>`;

  function showRows() {
    list.replaceChildren(...rows.map((r, i) => {
      const el = document.createElement('div');
      el.className = 'cp-row';
      el.dataset.id = r.id;
      el.innerHTML = `<input class="field" type="text" maxlength="28" autocomplete="off" aria-label="Title of panel ${i + 1}">
        <select class="field" aria-label="Icon of panel ${i + 1}">${iconList}</select>
        <button class="small-btn" type="button" aria-label="Remove panel ${i + 1}">&times;</button>`;
      el.children[0].value = r.text;
      el.children[1].value = r.icon;
      return el;
    }));
    // only offer what isn't in the list yet
    const have = new Set(rows.map((r) => r.text.toLowerCase()));
    $('cp-more').replaceChildren(...[...START, ...MORE].filter(([t]) => !have.has(t.toLowerCase())).map(([t]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cp-chip';
      b.dataset.add = t;
      b.textContent = `+ ${t}`;
      b.disabled = rows.length >= MAX;
      return b;
    }));
    $('cp-add').disabled = rows.length >= MAX;
    refresh();
  }

  const rowOf = (el) => rows.find((r) => r.id === Number(el.closest('.cp-row').dataset.id));
  list.addEventListener('input', (e) => {
    rowOf(e.target)[e.target.tagName === 'SELECT' ? 'icon' : 'text'] = e.target.value;
    refresh();
  });
  list.addEventListener('click', (e) => {
    if (!e.target.closest('button')) return;
    const at = rows.indexOf(rowOf(e.target));
    rows.splice(at, 1);
    showRows();
    (list.children[Math.min(at, rows.length - 1)]?.querySelector('button') || $('cp-add')).focus();
  });
  $('cp-more').addEventListener('click', (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    rows.push(row([...START, ...MORE].find(([t]) => t === b.dataset.add)));
    showRows();
    ($('cp-more').querySelector('button') || $('cp-add')).focus();
  });
  $('cp-add').addEventListener('click', () => {
    rows.push(row(['', 'star']));
    showRows();
    list.lastElementChild.querySelector('input').focus();
  });

  /* ---------- options and saving ---------- */

  $('cp-styles').innerHTML = Object.entries(STYLES).map(([id, label], i) => `
    <label class="style-pick th-pick"><input class="sr" type="radio" name="cp-style" value="${id}"${i ? '' : ' checked'}>
      <canvas class="th-pick__mini" data-cp-style="${id}" width="${W}" height="80" aria-hidden="true"></canvas>
      <span class="style-pick__name">${label}</span></label>`).join('');
  $('cp-tool').addEventListener('change', (e) => { if (/^cp-(style|h|align)$/.test(e.target.name) || e.target.id === 'cp-caps') refresh(); });
  TB.brandFields($('cp-brand'), 'cp');
  TB.onBrand(refresh);
  TB.fontsReady.then(refresh);

  // two panels with the same title still need different file names
  function fileNames() {
    const used = new Set();
    return rows.map((r, i) => {
      const base = TB.slug(r.text) || `panel-${i + 1}`;
      let name = base;
      for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
      used.add(name);
      return name;
    });
  }
  async function save(work) {
    update();
    try {
      $('cp-saved').textContent = `Saved ${await work()}.`;
    } catch {
      $('cp-saved').textContent = "The pictures couldn't be made. Try again.";
    }
  }
  const one = (i) => TB.download(made[i], [`panel ${fileNames()[i]}`]);
  $('cp-out').addEventListener('click', (e) => {
    const b = e.target.closest('[data-save]');
    if (b) save(() => one(Number(b.dataset.save)));
  });
  $('cp-save').addEventListener('click', () => save(async () => {
    if (made.length === 1) return one(0);
    const names = fileNames();
    const files = await Promise.all(made.map(async (c, i) => ({ name: `${String(i + 1).padStart(2, '0')}-${names[i]}.png`, data: await TB.png(c) })));
    return `${TB.downloadZip(files, 'channel-panels.zip')}. Open it to get your ${files.length} pictures`;
  }));

  showRows();
})();
