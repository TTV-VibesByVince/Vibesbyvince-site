// VibesByVince — Streamers Toolbox: the Schedule Graphic tab
//
// Holds what the visitor types (the data) and hands it to ScheduleArt to
// draw. No server calls: nothing is loaded from or saved to this site.

(() => {
  const root = document.getElementById('sg-tool');
  if (!root || typeof ScheduleArt === 'undefined') return;
  const $ = (id) => document.getElementById(id);
  const { DAYS, TEMPLATES, week, todayId, draw } = ScheduleArt;
  const MAX_ROWS = 21;

  const BGS = { glow: 'Glow', slashes: 'Slashes', dots: 'Dots', gradient: 'Plain' };

  // the data model
  const state = {
    template: 'grid',
    bg: 'glow',
    title: 'Stream Schedule',
    sub: '',
    tz: '',
    startSunday: false,
    highlight: todayId(),
    label: 'Today',
    rows: [
      { day: 'mon', time: '7 PM', game: 'Fortnite' },
      { day: 'wed', time: '7 PM', game: 'Just Chatting' },
      { day: 'fri', time: '8 PM', game: 'Community Games' },
      { day: 'sat', time: '2 PM', game: 'Minecraft' },
    ],
  };

  const data = () => ({
    title: state.title.trim(),
    sub: state.sub.trim(),
    tz: state.tz.trim(),
    label: state.label.trim(),
    highlight: state.highlight,
    days: week(state.rows, state.startSunday),
  });

  /* ---------- drawing ---------- */

  const canvas = $('sg-canvas');
  const stage = $('sg-stage');

  function render(target, template, scale = 1) {
    const { w, h } = TEMPLATES[template];
    target.width = Math.round(w * scale);
    target.height = Math.round(h * scale);
    const ctx = target.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    draw(ctx, template, data(), TB.brand, state.bg);
  }

  const preview = TB.perFrame(() => {
    const { w, h, size, label } = TEMPLATES[state.template];
    render(canvas, state.template);
    stage.style.setProperty('--w', `${w}px`);
    stage.style.setProperty('--ratio', w / h);
    $('sg-size').textContent = `${label} · ${size}`;
  });
  const minis = TB.perFrame(() => {
    root.querySelectorAll('[data-mini]').forEach((mini) => {
      const t = mini.dataset.mini;
      render(mini, t, 300 / Math.max(TEMPLATES[t].w, TEMPLATES[t].h));
    });
  });
  const update = () => {
    preview();
    minis();
    $('sg-today-opts').hidden = state.template !== 'today';
    $('sg-add').disabled = state.rows.length >= MAX_ROWS;
    $('sg-count').textContent = state.rows.length >= MAX_ROWS ? `That's the most (${MAX_ROWS}).` : '';
  };

  /* ---------- controls ---------- */

  $('sg-templates').innerHTML = Object.entries(TEMPLATES).map(([id, t]) => `
    <label class="style-pick th-pick"><input class="sr" type="radio" name="sg-template" value="${id}"${id === state.template ? ' checked' : ''}>
      <canvas class="th-pick__mini" data-mini="${id}" aria-hidden="true"></canvas>
      <span class="style-pick__name">${t.label} <small class="th-dim">${t.size}</small></span></label>`).join('');

  $('sg-bg').innerHTML = Object.entries(BGS).map(([id, label]) => `
    <label><input class="sr" type="radio" name="sg-bg" value="${id}"${id === state.bg ? ' checked' : ''}><span>${label}</span></label>`).join('');

  const dayOptions = (sel, key = 'short') => DAYS.map((d) => `<option value="${d.id}"${d.id === sel ? ' selected' : ''}>${d[key]}</option>`).join('');
  $('sg-highlight').innerHTML = dayOptions(state.highlight, 'long');

  const esc = (s) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

  function drawRows(focus) {
    $('sg-rows').innerHTML = state.rows.map((r, i) => `
      <div class="sg-row" data-i="${i}">
        <select class="field sg-row__day" data-k="day" aria-label="Day, stream ${i + 1}">${dayOptions(r.day)}</select>
        <input class="field sg-row__time" data-k="time" type="text" maxlength="20" value="${esc(r.time)}" placeholder="7 PM" aria-label="Time, stream ${i + 1}" autocomplete="off">
        <input class="field sg-row__game" data-k="game" type="text" maxlength="40" value="${esc(r.game)}" placeholder="Game or show" aria-label="Game, stream ${i + 1}" autocomplete="off">
        <button class="small-btn sg-row__x" type="button" data-remove aria-label="Remove stream ${i + 1}">✕</button>
      </div>`).join('');
    $('sg-empty').hidden = state.rows.length > 0;
    if (focus != null) $('sg-rows').querySelectorAll('.sg-row')[focus]?.querySelector(focus === state.rows.length - 1 ? '[data-k="time"]' : '[data-k="day"]')?.focus();
  }

  $('sg-rows').addEventListener('input', (e) => {
    const row = e.target.closest('.sg-row');
    if (!row || !e.target.dataset.k) return;
    state.rows[row.dataset.i][e.target.dataset.k] = e.target.value;
    update();
  });
  $('sg-rows').addEventListener('change', (e) => {
    if (e.target.dataset.k !== 'day') return;
    state.rows[e.target.closest('.sg-row').dataset.i].day = e.target.value;
    update();
  });
  $('sg-rows').addEventListener('click', (e) => {
    if (!e.target.closest('[data-remove]')) return;
    const i = Number(e.target.closest('.sg-row').dataset.i);
    state.rows.splice(i, 1);
    drawRows();
    const rows = $('sg-rows').querySelectorAll('.sg-row');
    (rows[Math.min(i, rows.length - 1)]?.querySelector('[data-remove]') || $('sg-add')).focus();
    update();
  });

  $('sg-add').addEventListener('click', () => {
    if (state.rows.length >= MAX_ROWS) return;
    // suggest the day after the last one
    const last = state.rows[state.rows.length - 1];
    const next = last ? DAYS[(DAYS.findIndex((d) => d.id === last.day) + 1) % 7].id : 'mon';
    state.rows.push({ day: next, time: last ? last.time : '', game: '' });
    drawRows(state.rows.length - 1);
    update();
  });
  $('sg-clear').addEventListener('click', () => {
    state.rows = [];
    drawRows();
    $('sg-add').focus();
    update();
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'sg-template') state.template = t.value;
    else if (t.name === 'sg-bg') state.bg = t.value;
    else if (t.name === 'sg-start') state.startSunday = t.value === 'sun';
    else if (t.id === 'sg-highlight') state.highlight = t.value;
    else return;
    update();
  });
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'sg-title') state.title = t.value;
    else if (t.id === 'sg-sub') state.sub = t.value;
    else if (t.id === 'sg-tz') state.tz = t.value;
    else if (t.id === 'sg-label') state.label = t.value;
    else return;
    update();
  });

  $('sg-save').addEventListener('click', async () => {
    const out = document.createElement('canvas');
    render(out, state.template);
    const done = $('sg-saved');
    try {
      const file = await TB.download(out, [TB.brand.name || 'my', 'schedule', state.template]);
      done.textContent = `Saved ${file}`;
    } catch {
      done.textContent = "Your browser couldn't save the picture. Try another browser.";
    }
  });

  TB.brandFields($('sg-brand'), 'sg');
  TB.onBrand(update);
  drawRows();
  TB.fontsReady.then(update);
  update();
})();
