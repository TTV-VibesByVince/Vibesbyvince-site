// VibesByVince — Streamers Toolbox: Name Overlay
//
// An animated overlay for OBS / Meld: the streamer's name with the logo of
// each place they stream, one after another, in one of four styles.
//
// Everything a streamer picks is stored in the link itself
// (/streamers/overlay?name=…&s=twitch,kick&style=cube…), so nothing is
// saved on the site. The same code draws the live previews on /streamers
// and the real overlay on /streamers/overlay.
//
// Link options:
//   name    the name to show (up to 30 characters)
//   s       services in the order they play, comma separated
//   <id>    a different name for one service, e.g. &twitch=OtherName
//   style   cube | neon | glitch | slam
//   secs    seconds each logo stays (2 to 20, default 5)
//   gap     seconds hidden after each round (0 = always shown, up to 600)
//   preview show on a dark background, for checking the link in a browser

const NameOverlay = (() => {
  // c: block color, glow: brighter version for text and neon, on: readable on c
  const SERVICES = {
    twitch: { label: 'Twitch', c: '#9146ff', glow: '#b88aff', on: '#fff', d: 'M11.64 5.93h1.43v4.28h-1.43m3.93-4.28H17v4.28h-1.43M7 2 3.43 5.57v12.86h4.29V22l3.57-3.57h2.86L20.57 12V2m-1.43 9.29-2.85 2.85h-2.86l-2.5 2.5v-2.5H7.71V3.43h11.43Z' },
    kick: { label: 'Kick', c: '#53fc18', glow: '#53fc18', on: '#0b1a05', d: 'M1.333 0h8v5.333H12V2.667h2.667V0h8v8H20v2.667h-2.667v2.666H20V16h2.667v8h-8v-2.667H12v-2.666H9.333V24h-8Z' },
    youtube: { label: 'YouTube', c: '#e6001f', glow: '#ff5468', on: '#fff', d: 'M21.58 7.19a2.75 2.75 0 0 0-1.94-1.95C17.9 4.75 12 4.75 12 4.75s-5.9 0-7.64.49a2.75 2.75 0 0 0-1.94 1.95A28.6 28.6 0 0 0 2 12a28.6 28.6 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.94 1.95c1.74.49 7.64.49 7.64.49s5.9 0 7.64-.49a2.75 2.75 0 0 0 1.94-1.95A28.6 28.6 0 0 0 22 12a28.6 28.6 0 0 0-.42-4.81ZM9.98 15.02V8.98L15.5 12Z' },
    tiktok: { label: 'TikTok', c: '#111118', glow: '#37f2e0', on: '#fff', d: 'M16.6 5.82c-.97-.95-1.5-2.24-1.5-3.62h-3.28v13.5c0 1.62-1.31 2.93-2.93 2.93a2.93 2.93 0 0 1-2.93-2.93 2.93 2.93 0 0 1 2.93-2.93c.3 0 .59.05.86.13V9.6a6.2 6.2 0 0 0-.86-.06A6.21 6.21 0 0 0 2.66 15.75 6.21 6.21 0 0 0 8.87 21.96a6.21 6.21 0 0 0 6.21-6.21V8.86a8.6 8.6 0 0 0 5.02 1.6V7.18a5.19 5.19 0 0 1-3.5-1.36Z' },
    instagram: { label: 'Instagram', c: '#d62f75', glow: '#ff6aa6', on: '#fff', d: 'M7.0301.084c-1.2768.0602-2.1487.264-2.911.5634-.7888.3075-1.4575.72-2.1228 1.3877-.6652.6677-1.075 1.3368-1.3802 2.127-.2954.7638-.4956 1.6365-.552 2.914-.0564 1.2775-.0689 1.6882-.0626 4.947.0062 3.2586.0206 3.6671.0825 4.9473.061 1.2765.264 2.1482.5635 2.9107.308.7889.72 1.4573 1.388 2.1228.6679.6655 1.3365 1.0743 2.1285 1.38.7632.295 1.6361.4961 2.9134.552 1.2773.056 1.6884.069 4.9462.0627 3.2578-.0062 3.668-.0207 4.9478-.0814 1.28-.0607 2.147-.2652 2.9098-.5633.7889-.3086 1.4578-.72 2.1228-1.3881.665-.6682 1.0745-1.3378 1.3795-2.1284.2957-.7632.4966-1.636.552-2.9124.056-1.2809.0692-1.6898.063-4.948-.0063-3.2583-.021-3.6668-.0817-4.9465-.0607-1.2797-.264-2.1487-.5633-2.9117-.3084-.7889-.72-1.4568-1.3876-2.1228C21.2982 1.33 20.628.9208 19.8378.6165 19.074.321 18.2017.1197 16.9244.0645 15.6471.0093 15.236-.005 11.977.0014 8.718.0076 8.31.0215 7.0301.0839m.1402 21.6932c-1.17-.0509-1.8053-.2453-2.2287-.408-.5606-.216-.96-.4771-1.3819-.895-.422-.4178-.6811-.8186-.9-1.378-.1644-.4234-.3624-1.058-.4171-2.228-.0595-1.2645-.072-1.6442-.079-4.848-.007-3.2037.0053-3.583.0607-4.848.05-1.169.2456-1.805.408-2.2282.216-.5613.4762-.96.895-1.3816.4188-.4217.8184-.6814 1.3783-.9003.423-.1651 1.0575-.3614 2.227-.4171 1.2655-.06 1.6447-.072 4.848-.079 3.2033-.007 3.5835.005 4.8495.0608 1.169.0508 1.8053.2445 2.228.408.5608.216.96.4754 1.3816.895.4217.4194.6816.8176.9005 1.3787.1653.4217.3617 1.056.4169 2.2263.0602 1.2655.0739 1.645.0796 4.848.0058 3.203-.0055 3.5834-.061 4.848-.051 1.17-.245 1.8055-.408 2.2294-.216.5604-.4763.96-.8954 1.3814-.419.4215-.8181.6811-1.3783.9-.4224.1649-1.0577.3617-2.2262.4174-1.2656.0595-1.6448.072-4.8493.079-3.2045.007-3.5825-.006-4.848-.0608M16.953 5.5864A1.44 1.44 0 1 0 18.39 4.144a1.44 1.44 0 0 0-1.437 1.4424M5.8385 12.012c.0067 3.4032 2.7706 6.1557 6.173 6.1493 3.4026-.0065 6.157-2.7701 6.1506-6.1733-.0065-3.4032-2.771-6.1565-6.174-6.1498-3.403.0067-6.156 2.771-6.1496 6.1738M8 12.0077a4 4 0 1 1 4.008 3.9921A3.9996 3.9996 0 0 1 8 12.0077' },
    discord: { label: 'Discord', c: '#5865f2', glow: '#8c96ff', on: '#fff', d: 'M20.32 4.37a19.8 19.8 0 0 0-4.93-1.53.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.26a18.3 18.3 0 0 0-5.48 0 12.6 12.6 0 0 0-.63-1.26.08.08 0 0 0-.08-.04c-1.71.29-3.36.8-4.93 1.53a.07.07 0 0 0-.03.03C.87 8.6.2 12.7.53 16.76a.08.08 0 0 0 .03.06 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-2a.08.08 0 0 0-.04-.11 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1 0-.13c.13-.09.25-.19.37-.28a.07.07 0 0 1 .08 0c3.93 1.79 8.18 1.79 12.06 0a.07.07 0 0 1 .08 0c.12.1.24.19.37.28a.08.08 0 0 1 0 .13c-.6.35-1.22.65-1.87.9a.08.08 0 0 0-.04.11c.36.7.78 1.37 1.23 2a.08.08 0 0 0 .08.03 19.8 19.8 0 0 0 6-3.03.08.08 0 0 0 .03-.06c.4-4.7-.67-8.76-2.83-12.37a.06.06 0 0 0-.03-.03ZM8.68 14.3c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.17 1.1 2.15 2.42 0 1.34-.94 2.42-2.15 2.42Zm6.65 0c-1.18 0-2.15-1.08-2.15-2.42 0-1.33.95-2.42 2.15-2.42 1.21 0 2.17 1.1 2.15 2.42 0 1.34-.93 2.42-2.15 2.42Z' },
    bluesky: { label: 'Bluesky', c: '#1185fe', glow: '#5cabff', on: '#fff', d: 'M5.202 2.857C7.954 4.922 10.913 9.11 12 11.358c1.087-2.247 4.046-6.436 6.798-8.501C20.783 1.366 24 .213 24 3.883c0 .732-.42 6.156-.667 7.037-.856 3.061-3.978 3.842-6.755 3.37 4.854.826 6.089 3.562 3.422 6.299-5.065 5.196-7.28-1.304-7.847-2.97-.104-.305-.152-.448-.153-.327 0-.121-.05.022-.153.327-.568 1.666-2.782 8.166-7.847 2.97-2.667-2.737-1.432-5.473 3.422-6.3-2.777.473-5.899-.308-6.755-3.369C.42 10.04 0 4.615 0 3.883c0-3.67 3.217-2.517 5.202-1.026' },
    x: { label: 'X', c: '#000000', glow: '#ffffff', on: '#fff', d: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z' },
  };
  const STYLES = ['cube', 'neon', 'glitch', 'slam'];
  const DEFAULTS = { name: '', services: [], names: {}, style: 'cube', secs: 5, gap: 0 };
  const W = 470; // the design is 470 × 130 and scales to fit whatever box it's in
  const H = 130;
  const SWAP_MS = 400; // how long the old one takes to leave

  /* ---------- the link ---------- */

  const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 30);

  function parse(search) {
    const q = new URLSearchParams(search);
    const services = [...new Set((q.get('s') || '').split(',').filter((id) => SERVICES[id]))];
    const names = {};
    for (const id of services) if (clean(q.get(id))) names[id] = clean(q.get(id));
    return {
      name: clean(q.get('name')),
      services,
      names,
      style: STYLES.includes(q.get('style')) ? q.get('style') : DEFAULTS.style,
      secs: clamp(parseFloat(q.get('secs')), 2, 20, DEFAULTS.secs),
      gap: clamp(parseFloat(q.get('gap')), 0, 600, DEFAULTS.gap),
      preview: q.has('preview'),
    };
  }

  function toQuery(cfg) {
    const q = new URLSearchParams();
    q.set('name', clean(cfg.name));
    q.set('s', cfg.services.join(','));
    for (const id of cfg.services) if (clean(cfg.names[id])) q.set(id, clean(cfg.names[id]));
    q.set('style', cfg.style);
    q.set('secs', cfg.secs);
    if (cfg.gap) q.set('gap', cfg.gap);
    // commas don't need escaping in a link, and %2C is harder to read
    return q.toString().replace(/%2C/gi, ',');
  }

  /* ---------- drawing helpers ---------- */

  const esc = (s) => s.replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
  const logo = (s) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${s.d}"/></svg>`;
  const vars = (s) => `--c:${s.c};--glow:${s.glow};--on:${s.on}`;
  const letters = (text, extra = () => '') => [...text]
    .map((ch, i) => `<span class="ch${extra(i)}" style="--i:${i};--r:${Math.random().toFixed(2)}">${esc(ch)}</span>`)
    .join('');

  // shrinks a name that's too long for its space
  function fit(root, max) {
    root.querySelectorAll('.nm').forEach((el) => {
      el.style.fontSize = '';
      const w = el.offsetWidth;
      if (w > max) el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * max) / w}px`;
    });
  }

  /* ---------- the four styles ---------- */
  // Each one has show(service, name) and hide(); `later` is a setTimeout
  // that gets cancelled if the overlay is stopped or changed.

  // Neon, Glitch and Slam: the old one plays its exit, then the new one enters
  function swapper(stage, later, cls, html, max) {
    let shown = false;
    const out = () => stage.firstElementChild && stage.firstElementChild.classList.add('out');
    return {
      show(s, name, opts) {
        out();
        later(() => {
          stage.innerHTML = `<div class="${cls}" style="${vars(s)}">${html(s, name, opts)}</div>`;
          fit(stage, max);
        }, shown ? SWAP_MS : 0);
        shown = true;
      },
      hide() {
        out();
        later(() => { stage.innerHTML = ''; }, SWAP_MS);
        shown = false;
      },
    };
  }

  const STYLE_MAKERS = {
    // a 3D block spins to the next logo and the name shoots out of it
    cube(stage, later) {
      stage.innerHTML = `<div class="cube-wrap gone"><div class="strip shut"></div>
        <div class="cube"><i>${[0, 90, 180, 270].map((deg) => `<b style="transform:rotateY(${deg}deg) translateZ(50px)"></b>`).join('')}</i></div></div>`;
      const wrap = stage.firstElementChild;
      const strip = wrap.querySelector('.strip');
      const faces = wrap.querySelectorAll('.cube b');
      const spin = wrap.querySelector('.cube i');
      let turn = 0;
      return {
        show(s, name, { secs }) {
          const wasGone = wrap.classList.contains('gone');
          strip.classList.add('shut');
          const face = faces[turn % 4];
          later(() => {
            face.style.cssText += `;background:${s.c};color:${s.on}`;
            face.innerHTML = logo(s);
            spin.style.transform = `translateZ(-50px) rotateY(${-90 * turn}deg)`;
            turn += 1;
            wrap.classList.remove('gone');
          }, wasGone ? 0 : 330);
          later(() => {
            strip.style.cssText = `${vars(s)};--t:${secs * 1000 - 900}ms`;
            strip.innerHTML = `<small>${esc(s.label)}</small><span class="nm">${letters(name)}</span>`;
            fit(strip, 285);
            strip.classList.remove('shut');
          }, wasGone ? 600 : 820);
        },
        hide() {
          strip.classList.add('shut');
          later(() => wrap.classList.add('gone'), 380);
        },
      };
    },

    // a sign that buzzes on in each service's color, one letter keeps flickering
    neon: (stage, later) => swapper(stage, later, 'neon', (s, name) => {
      const bad = Math.floor(Math.random() * name.length);
      return `<span class="lg">${logo(s)}</span><span class="nm">${letters(name, (i) => (i === bad ? ' bad' : ''))}</span>`;
    }, 350),

    // the old one tears apart, the new one snaps together
    glitch: (stage, later) => swapper(stage, later, 'gl', (s, name) => {
      const layer = `<div class="cut"><span class="lg">${logo(s)}</span><span class="nm">${esc(name)}</span></div>`;
      return layer.repeat(3);
    }, 350),

    // slabs of color wipe across and the name lands hard
    slam: (stage, later) => swapper(stage, later, 'slam', (s, name) => `<div class="s"></div><div class="s"></div><div class="s"></div>
      <span class="lg">${logo(s)}</span><span class="sm">${logo(s)}</span><span class="nm">${esc(name)}</span>`, 335),
  };

  /* ---------- running one ---------- */

  // Draws an overlay into `host` and keeps it cycling.
  // Returns { set(cfg), stop() }. maxGap caps the hidden time (for previews).
  function create(host, cfg, { maxGap = Infinity } = {}) {
    host.classList.add('nov-host');
    host.innerHTML = '<div class="nov"></div>';
    const box = host.firstElementChild;
    let timers = [];
    const later = (fn, ms) => timers.push(setTimeout(fn, ms));
    let style = null;
    let index = -1;
    let current = { ...DEFAULTS };

    const scale = () => {
      const k = Math.min(host.clientWidth / (W + 10), host.clientHeight / (H + 10));
      box.style.transform = `translate(-50%, -50%) scale(${k || 0})`;
    };
    new ResizeObserver(scale).observe(host);
    scale();

    function step() {
      const list = current.services;
      if (!list.length) return;
      index += 1;
      if (index >= list.length) {
        index = 0;
        const gap = Math.min(current.gap, maxGap);
        if (gap > 0) {
          style.hide();
          later(play, gap * 1000);
          return;
        }
      }
      play();
    }

    function play() {
      const id = current.services[index];
      const name = current.names[id] || current.name || 'YourName';
      style.show(SERVICES[id], name, current);
      later(step, current.secs * 1000);
    }

    async function set(cfg) {
      timers.forEach(clearTimeout);
      timers = [];
      current = { ...DEFAULTS, ...cfg };
      box.className = `nov nov--${current.style}`;
      box.innerHTML = '';
      style = STYLE_MAKERS[current.style](box, later);
      index = -1;
      // the name has to be measured in its real font
      await document.fonts.load('700 40px Rajdhani').catch(() => {});
      step();
    }

    set(cfg);
    return { set, stop: () => { timers.forEach(clearTimeout); timers = []; } };
  }

  // the overlay page itself (/streamers/overlay)
  const page = document.getElementById('name-overlay');
  if (page) {
    const cfg = parse(location.search);
    if (cfg.preview) document.documentElement.classList.add('nov-preview');
    if (!cfg.services.length && cfg.preview) {
      page.textContent = 'This link has no services in it. Make a new one at vibesbyvince.com/streamers';
    } else create(page, cfg);
  }

  return { SERVICES, STYLES, parse, toQuery, create };
})();
