// VibesByVince — Streamers Toolbox: Screens
//
// Animated full-screen scenes for OBS / Meld: Starting Soon, Be Right Back
// and Thanks for Watching, with an optional countdown and the streamer's
// socials. Like the Name Overlay, every setting lives in the link
// (/streamers/screen?screen=start&name=…), so nothing is stored. The same
// code draws the preview on /streamers and the real screen.
//
// Needs js/streamers-overlay.js first (for the service logos and colors).
//
// Link options:
//   screen  start | brb | end
//   name    the streamer's name (up to 30 characters)
//   head    headline (default depends on the screen, up to 40 characters)
//   sub     line under it (up to 60 characters, "-" for none)
//   mins    countdown in minutes, from when the scene is shown (0 = none, up to 120)
//   s       socials to show, in order, comma separated (same ids as the overlay)
//   <id>    the handle for one social, e.g. &twitch=vibesbyvince (defaults to name)
//   theme   one of THEMES
//   bg      aurora | synthwave | hype
//   fx      how the headline letters move: float | wave | bounce | pulse | still

const StreamScreens = (() => {
  const SERVICES = NameOverlay.SERVICES;

  const SCREENS = {
    start: { label: 'Starting Soon', head: 'Starting Soon', sub: 'Grab a drink and get comfy', mins: 5, done: "Here we go!" },
    brb: { label: 'Be Right Back', head: 'Be Right Back', sub: "Don't go anywhere", mins: 0, done: 'Back any second' },
    end: { label: 'Thanks for Watching', head: 'Thanks for Watching', sub: 'See you next stream', mins: 0, done: '' },
  };

  // bg1/bg2: background, accent: highlights, text: headline, panel: behind the socials
  const THEMES = {
    vibes: { label: 'Vibes', bg1: '#0d0420', bg2: '#8a2bff', accent: '#ff4fd8', text: '#ffffff', panel: 'rgba(10,4,24,0.55)' },
    electric: { label: 'Electric', bg1: '#020820', bg2: '#1f4dff', accent: '#37f2e0', text: '#ffffff', panel: 'rgba(2,8,32,0.55)' },
    ember: { label: 'Ember', bg1: '#160404', bg2: '#c22a12', accent: '#ffc247', text: '#ffffff', panel: 'rgba(22,4,4,0.55)' },
    toxic: { label: 'Toxic', bg1: '#021009', bg2: '#0c7a4d', accent: '#a6ff4d', text: '#ffffff', panel: 'rgba(2,16,9,0.55)' },
    sunset: { label: 'Sunset', bg1: '#1a0626', bg2: '#ff5e3a', accent: '#ffd23f', text: '#ffffff', panel: 'rgba(26,6,38,0.55)' },
    ice: { label: 'Ice', bg1: '#06121f', bg2: '#3aa8ff', accent: '#e6f6ff', text: '#ffffff', panel: 'rgba(6,18,31,0.55)' },
    mono: { label: 'Mono', bg1: '#08080a', bg2: '#4a4b55', accent: '#ffffff', text: '#ffffff', panel: 'rgba(0,0,0,0.5)' },
    cotton: { label: 'Cotton', bg1: '#ffd9f0', bg2: '#a9d6ff', accent: '#8a1f86', text: '#2a0f3f', panel: 'rgba(255,255,255,0.55)' },
  };
  const BGS = { aurora: 'Aurora', synthwave: 'Synthwave', hype: 'Hype' };
  const MOTIONS = { float: 'Float', wave: 'Wave', bounce: 'Bounce', pulse: 'Pulse', still: 'Still' };
  const W = 1920;
  const H = 1080;

  /* ---------- the link ---------- */

  const cut = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const clamp = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

  function parse(search) {
    const q = new URLSearchParams(search);
    const screen = SCREENS[q.get('screen')] ? q.get('screen') : 'start';
    const socials = [...new Set((q.get('s') || '').split(',').filter((id) => SERVICES[id]))].slice(0, 6);
    const handles = {};
    for (const id of socials) if (cut(q.get(id), 40)) handles[id] = cut(q.get(id), 40);
    return {
      screen,
      name: cut(q.get('name'), 30),
      head: cut(q.get('head'), 40),
      sub: cut(q.get('sub'), 60),
      mins: clamp(parseFloat(q.get('mins')), 0, 120, 0),
      socials,
      handles,
      theme: THEMES[q.get('theme')] ? q.get('theme') : 'vibes',
      bg: BGS[q.get('bg')] ? q.get('bg') : 'aurora',
      fx: MOTIONS[q.get('fx')] ? q.get('fx') : 'float',
      preview: q.has('preview'),
    };
  }

  function toQuery(cfg) {
    const q = new URLSearchParams();
    q.set('screen', cfg.screen);
    if (cut(cfg.name, 30)) q.set('name', cut(cfg.name, 30));
    if (cut(cfg.head, 40)) q.set('head', cut(cfg.head, 40));
    if (cut(cfg.sub, 60)) q.set('sub', cut(cfg.sub, 60));
    if (cfg.mins) q.set('mins', cfg.mins);
    if (cfg.socials.length) q.set('s', cfg.socials.join(','));
    for (const id of cfg.socials) if (cut(cfg.handles[id], 40)) q.set(id, cut(cfg.handles[id], 40));
    q.set('theme', cfg.theme);
    q.set('bg', cfg.bg);
    q.set('fx', cfg.fx);
    return q.toString().replace(/%2C/gi, ',');
  }

  /* ---------- drawing ---------- */

  const esc = (s) => s.replace(/[&<>"']/g, (m) => `&#${m.charCodeAt(0)};`);
  const logo = (s) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${s.d}"/></svg>`;
  const letters = (text) => [...text].map((ch, i) => `<span class="ch" style="--i:${i}" data-ch="${esc(ch)}">${esc(ch)}</span>`).join('');
  const two = (n) => String(n).padStart(2, '0');

  const BACKGROUNDS = {
    aurora: '<i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i><i class="stars"></i>',
    synthwave: '<i class="sky"></i><i class="sun"></i><i class="floor"><b></b></i><i class="haze"></i>',
    hype: '<i class="rays"></i><i class="band k1"></i><i class="band k2"></i><i class="band k3"></i><i class="speed"></i>',
  };

  function shrinkToFit(el, max) {
    el.style.fontSize = '';
    const w = el.scrollWidth;
    if (w > max) el.style.fontSize = `${(parseFloat(getComputedStyle(el).fontSize) * max) / w}px`;
  }

  // Draws a screen into `host` (scaled to fit) and keeps it moving.
  // Returns { set(cfg), stop() }.
  function create(host, cfg) {
    host.classList.add('ss-host');
    host.innerHTML = '<div class="ss"></div>';
    const box = host.firstElementChild;
    let timers = [];
    let ticks = [];
    let current = cfg;

    const scale = () => {
      const k = Math.min(host.clientWidth / W, host.clientHeight / H);
      box.style.transform = `translate(-50%, -50%) scale(${k || 0})`;
    };
    new ResizeObserver(scale).observe(host);
    scale();

    function stop() {
      timers.forEach(clearTimeout);
      ticks.forEach(clearInterval);
      timers = [];
      ticks = [];
    }

    async function set(next) {
      stop();
      current = next;
      const c = current;
      const screen = SCREENS[c.screen];
      const t = THEMES[c.theme];
      const head = c.head || screen.head;
      const sub = c.sub === '-' ? '' : c.sub || screen.sub;
      const mins = screen === SCREENS.end ? 0 : c.mins;

      box.className = `ss ss--${c.bg} ss--${c.screen} ss--fx-${c.fx || 'float'}`;
      for (const key of ['bg1', 'bg2', 'accent', 'text', 'panel']) box.style.setProperty(`--${key}`, t[key]);
      box.innerHTML = `
        <div class="ss-bg">${BACKGROUNDS[c.bg]}</div>
        <div class="ss-main">
          ${c.name ? `<div class="ss-name"><i></i><span>${esc(c.name)}</span><i></i></div>` : ''}
          <h1 class="ss-head"><span class="ss-head__in">${letters(head)}</span></h1>
          ${sub ? `<p class="ss-sub">${esc(sub)}</p>` : ''}
          ${mins ? '<div class="ss-count" role="timer"><span class="ss-count__num"></span></div>' : ''}
        </div>
        ${c.socials.length ? `<div class="ss-socials">${c.socials.map((id, i) => {
          const s = SERVICES[id];
          return `<span class="ss-soc" style="--c:${s.c};--on:${s.on};--glow:${s.glow};--i:${i}"><span class="ss-soc__logo">${logo(s)}</span><span class="ss-soc__name">${esc(c.handles[id] || c.name || s.label)}</span></span>`;
        }).join('')}</div>` : ''}`;

      await document.fonts.load('700 100px Rajdhani').catch(() => {});
      if (current !== c) return;
      shrinkToFit(box.querySelector('.ss-head__in'), W * 0.86);
      const subEl = box.querySelector('.ss-sub');
      if (subEl) shrinkToFit(subEl, W * 0.8);

      // countdown from when the screen is shown
      const num = box.querySelector('.ss-count__num');
      if (num) {
        const end = Date.now() + mins * 60000;
        let last = '';
        const tick = () => {
          const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
          const text = left ? `${Math.floor(left / 60)}:${two(left % 60)}` : screen.done;
          if (text === last) return;
          last = text;
          num.textContent = text;
          num.parentElement.classList.toggle('is-done', !left);
          // restart the little pop on each change
          num.classList.remove('pop');
          void num.offsetWidth;
          num.classList.add('pop');
        };
        tick();
        ticks.push(setInterval(tick, 250));
      }

      // the socials take turns lighting up
      const socs = box.querySelectorAll('.ss-soc');
      if (socs.length > 1) {
        let on = 0;
        socs[0].classList.add('is-on');
        ticks.push(setInterval(() => {
          socs[on].classList.remove('is-on');
          on = (on + 1) % socs.length;
          socs[on].classList.add('is-on');
        }, 2600));
      } else if (socs.length) socs[0].classList.add('is-on');
    }

    set(cfg);
    return { set, stop };
  }

  // the screen page itself (/streamers/screen)
  const page = document.getElementById('stream-screen');
  if (page) {
    const cfg = parse(location.search);
    if (cfg.preview) document.documentElement.classList.add('ss-preview');
    create(page, cfg);
  }

  return { SCREENS, THEMES, BGS, MOTIONS, parse, toQuery, create };
})();
