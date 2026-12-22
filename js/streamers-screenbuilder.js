// VibesByVince — Streamers Toolbox: Screens builder (the tab on /streamers)
//
// One set of settings makes three links: Starting Soon, Be Right Back and
// Thanks for Watching. The preview is drawn by js/streamers-screens.js,
// the same code OBS runs. Nothing is saved: each link holds its settings.

(() => {
  const { SCREENS, THEMES, BGS, MOTIONS, toQuery, create } = StreamScreens;
  const { SERVICES } = NameOverlay;
  const MAX_SOCIALS = 6;

  const form = $('ss-form');
  const cfg = {
    screen: 'start',
    name: '',
    text: Object.fromEntries(Object.entries(SCREENS).map(([id, s]) => [id, { head: '', sub: '', mins: s.mins }])),
    socials: [],
    handles: {},
    theme: 'vibes',
    bg: 'aurora',
    fx: 'float',
  };

  /* ---------- building the inputs ---------- */

  $('ss-screen').innerHTML = Object.entries(SCREENS).map(([id, s]) => `
    <label><input class="sr" type="radio" name="screen" value="${id}"${id === cfg.screen ? ' checked' : ''}><span>${s.label}</span></label>`).join('');

  $('ss-socials').innerHTML = Object.entries(SERVICES).map(([id, s]) => `
    <div class="svc">
      <label class="svc__pick">
        <input type="checkbox" value="${id}">
        <span class="svc__logo" style="--c:${s.c};--on:${s.on}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${s.d}"/></svg></span>
        <span class="svc__name">${s.label}</span>
        <span class="svc__order" aria-hidden="true"></span>
      </label>
      <input class="field svc__alt" type="text" data-handle="${id}" maxlength="40" autocomplete="off" spellcheck="false"
        placeholder="Your ${s.label} name (blank = your name)" aria-label="Your name on ${s.label}" hidden>
    </div>`).join('');

  $('ss-themes').innerHTML = Object.entries(THEMES).map(([id, t]) => `
    <label class="theme" style="--a:${t.bg1};--b:${t.bg2};--c:${t.accent}"><input class="sr" type="radio" name="theme" value="${id}"${id === cfg.theme ? ' checked' : ''}><span class="theme__dot" aria-hidden="true"></span><span>${t.label}</span></label>`).join('');

  $('ss-bg').innerHTML = Object.entries(BGS).map(([id, label]) => `
    <label><input class="sr" type="radio" name="bg" value="${id}"${id === cfg.bg ? ' checked' : ''}><span>${label}</span></label>`).join('');

  $('ss-fx').innerHTML = Object.entries(MOTIONS).map(([id, label]) => `
    <label><input class="sr" type="radio" name="fx" value="${id}"${id === cfg.fx ? ' checked' : ''}><span>${label}</span></label>`).join('');

  $('ss-links').innerHTML = Object.entries(SCREENS).map(([id, s]) => `
    <div class="linkrow">
      <label class="label" for="ss-link-${id}">${s.label}</label>
      <div class="linkbox__row">
        <input class="field" type="text" id="ss-link-${id}" readonly>
        <button class="btn-primary btn-primary--sm" type="button" data-copy="${id}" data-copy-icon>Copy</button>
      </div>
    </div>`).join('');

  /* ---------- the preview and links ---------- */

  const screenCfg = (screen) => ({
    screen,
    name: cfg.name,
    head: cfg.text[screen].head,
    sub: cfg.text[screen].sub,
    mins: cfg.text[screen].mins,
    socials: cfg.socials,
    handles: cfg.handles,
    theme: cfg.theme,
    bg: cfg.bg,
    fx: cfg.fx,
  });
  const linkFor = (screen) => `${location.origin}/streamers/screen?${toQuery(screenCfg(screen))}`;

  const preview = create($('ss-preview'), screenCfg(cfg.screen));

  // the fields that belong to the screen being edited
  function syncScreenFields() {
    const t = cfg.text[cfg.screen];
    const s = SCREENS[cfg.screen];
    $('ss-head').value = t.head;
    $('ss-head').placeholder = s.head;
    $('ss-sub').value = t.sub;
    $('ss-sub').placeholder = s.sub;
    $('ss-count').hidden = cfg.screen === 'end';
    for (const r of form.elements.mins) r.checked = Number(r.value) === t.mins;
    $('ss-editing').textContent = s.label;
  }

  function syncForm() {
    for (const box of $('ss-socials').querySelectorAll('.svc')) {
      const pick = box.querySelector('[type="checkbox"]');
      const at = cfg.socials.indexOf(pick.value);
      box.querySelector('.svc__order').textContent = at === -1 ? '' : at + 1;
      box.querySelector('.svc__alt').hidden = at === -1;
      pick.disabled = at === -1 && cfg.socials.length >= MAX_SOCIALS;
    }
    for (const id of Object.keys(SCREENS)) $(`ss-link-${id}`).value = linkFor(id);
    $('ss-open').href = `${linkFor(cfg.screen)}&preview`;
    $('ss-copied').textContent = '';
  }

  let restart = null;
  function update(now) {
    syncForm();
    clearTimeout(restart);
    restart = setTimeout(() => preview.set(screenCfg(cfg.screen)), now ? 0 : 450);
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    const t = e.target;
    const text = cfg.text[cfg.screen];
    if (t.id === 'ss-name') cfg.name = t.value;
    else if (t.id === 'ss-head') text.head = t.value;
    else if (t.id === 'ss-sub') text.sub = t.value;
    else if (t.dataset.handle) cfg.handles[t.dataset.handle] = t.value;
    else if (t.name === 'mins') text.mins = Number(t.value);
    else if (t.name === 'theme') cfg.theme = t.value;
    else if (t.name === 'bg') cfg.bg = t.value;
    else if (t.name === 'fx') cfg.fx = t.value;
    else if (t.name === 'screen') {
      cfg.screen = t.value;
      syncScreenFields();
    } else if (t.type === 'checkbox') {
      cfg.socials = cfg.socials.filter((id) => id !== t.value);
      if (t.checked) cfg.socials.push(t.value);
    } else return;
    update(t.type !== 'text');
  });

  $('ss-links').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-copy]');
    if (!btn) return;
    const field = $(`ss-link-${btn.dataset.copy}`);
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.select();
      document.execCommand('copy');
    }
    $('ss-copied').textContent = `${SCREENS[btn.dataset.copy].label} link copied!`;
  });

  // Coming from the Name Overlay tab? Bring the name and services along.
  function borrowFromOverlay() {
    if (cfg.name || cfg.socials.length) return;
    const name = $('no-name') ? $('no-name').value.trim() : '';
    const picked = [...document.querySelectorAll('#no-services [type="checkbox"]:checked')].map((c) => c.value);
    if (!name) return;
    cfg.name = name;
    $('ss-name').value = name;
    cfg.socials = picked.slice(0, MAX_SOCIALS);
    for (const id of cfg.socials) {
      $('ss-socials').querySelector(`[value="${id}"]`).checked = true;
      const alt = document.querySelector(`#no-services [data-alt="${id}"]`);
      if (alt && alt.value.trim()) {
        cfg.handles[id] = alt.value.trim();
        $('ss-socials').querySelector(`[data-handle="${id}"]`).value = cfg.handles[id];
      }
    }
    update(true);
  }
  new MutationObserver(() => { if (!$('tab-screens').hidden) borrowFromOverlay(); })
    .observe($('tab-screens'), { attributes: true, attributeFilter: ['hidden'] });

  syncScreenFields();
  syncForm();
})();
