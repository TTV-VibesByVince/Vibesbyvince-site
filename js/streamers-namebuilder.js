// VibesByVince — Streamers Toolbox: Name Overlay builder (the tab on /streamers)
//
// Builds the overlay link. The four style cards are live previews drawn by
// js/streamers-overlay.js, the same code OBS runs. Nothing is saved: the
// link holds every setting.

(() => {
  const { SERVICES, STYLES, toQuery, create } = NameOverlay;
  const STYLE_NAMES = { cube: 'Cube', neon: 'Neon', glitch: 'Glitch', slam: 'Slam' };
  const EXAMPLE = ['twitch', 'kick', 'youtube']; // shown in the previews until something is picked

  const form = $('no-form');
  const cfg = { name: '', services: ['twitch', 'kick', 'youtube'], names: {}, style: 'cube', secs: 5, gap: 0 };

  // services, in the order of the list; the order they play is the order they're ticked
  $('no-services').innerHTML = Object.entries(SERVICES).map(([id, s]) => `
    <div class="svc">
      <label class="svc__pick">
        <input type="checkbox" value="${id}"${cfg.services.includes(id) ? ' checked' : ''}>
        <span class="svc__logo" style="--c:${s.c};--on:${s.on}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${s.d}"/></svg></span>
        <span class="svc__name">${s.label}</span>
        <span class="svc__order" aria-hidden="true"></span>
      </label>
      <input class="field svc__alt" type="text" data-alt="${id}" maxlength="30" autocomplete="off" spellcheck="false"
        placeholder="Different name on ${s.label}? (optional)" aria-label="Your name on ${s.label}, if it's different"${cfg.services.includes(id) ? '' : ' hidden'}>
    </div>`).join('');

  // live previews, one per style
  const previews = {};
  $('no-styles').innerHTML = STYLES.map((style) => `
    <label class="style-pick">
      <input class="sr" type="radio" name="style" value="${style}"${style === cfg.style ? ' checked' : ''}>
      <span class="style-pick__scene" data-preview="${style}"></span>
      <span class="style-pick__name">${STYLE_NAMES[style]}</span>
    </label>`).join('');

  const previewCfg = (style) => ({ ...cfg, style, services: cfg.services.length ? cfg.services : EXAMPLE });
  for (const host of document.querySelectorAll('[data-preview]')) {
    previews[host.dataset.preview] = create(host, previewCfg(host.dataset.preview), { maxGap: 2 });
  }

  function linkUrl() {
    return `${location.origin}/streamers/overlay?${toQuery(cfg)}`;
  }

  // the parts that don't restart the animations
  function syncForm() {
    for (const box of form.querySelectorAll('.svc')) {
      const id = box.querySelector('[type="checkbox"]').value;
      const at = cfg.services.indexOf(id);
      box.querySelector('.svc__order').textContent = at === -1 ? '' : at + 1;
      box.querySelector('.svc__alt').hidden = at === -1;
    }
    const named = cfg.name.trim() || cfg.services.every((id) => (cfg.names[id] || '').trim());
    const ready = cfg.services.length > 0 && named;
    $('no-link').value = ready ? linkUrl() : '';
    $('no-link').placeholder = !named ? 'Type your name first' : 'Pick at least one place you stream';
    $('no-copy').disabled = !ready;
    $('no-open').hidden = !ready;
    if (ready) $('no-open').href = `${linkUrl()}&preview`;
    $('no-copied').textContent = '';
  }

  // restarting on every key press would be jumpy, so wait for a pause
  let restart = null;
  function update(now) {
    syncForm();
    clearTimeout(restart);
    restart = setTimeout(() => {
      for (const style of STYLES) previews[style].set(previewCfg(style));
    }, now ? 0 : 450);
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'no-name') {
      cfg.name = t.value;
    } else if (t.dataset.alt) {
      cfg.names[t.dataset.alt] = t.value;
    } else if (t.type === 'checkbox') {
      cfg.services = cfg.services.filter((id) => id !== t.value);
      if (t.checked) cfg.services.push(t.value);
    } else if (t.name === 'secs') {
      cfg.secs = Number(t.value);
    } else if (t.name === 'gap') {
      cfg.gap = Number(t.value);
    } else if (t.name === 'style') {
      cfg.style = t.value;
      syncForm(); // only the link changes
      return;
    } else return;
    update(t.type !== 'text');
  });

  $('no-copy').addEventListener('click', async () => {
    const field = $('no-link');
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.select();
      document.execCommand('copy');
    }
    $('no-copied').textContent = 'Copied! Paste it into a browser source.';
  });

  syncForm();
})();
