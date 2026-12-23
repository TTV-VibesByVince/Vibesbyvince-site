// VibesByVince — the Wheel and Raffle browser source (/streamers/live?id=...)
//
// Only watches: the streamer's Toolbox tab says what to show and who won
// (js/streamers-stage.js, through worker/stage.js). Always animates, even
// if the computer has animations turned off, because this is for viewers.

(() => {
  const $ = (id) => document.getElementById(id);
  const { drawWheel, spinWheel, makeReel, makeConfetti } = window.ToolboxShow; // streamers-show.js
  const root = $('live');
  const canvas = $('lv-wheel');
  const reel = makeReel($('lv-reel'));
  const confetti = makeConfetti($('lv-confetti'));

  const RESULT_MS = 8000; // how long a winner stays up
  const PEEK_MS = 15000; // "Show it now"
  const GONE_MS = 6000; // hide when the streamer's tab is gone this long

  // opened in a normal browser tab rather than in OBS or Meld: dark background
  if (!window.obsstudio && window.top === window && !/\bOBS\b|Meld/i.test(navigator.userAgent)) document.documentElement.classList.add('is-preview');

  let state = null;
  let pending = null; // arrived during a spin, used after it
  let busy = false; // spinning, or showing the winner
  let peekUntil = 0;
  let stopAnim = () => {};
  let holdTimer = 0;
  let peekTimer = 0;
  let goneTimer = 0;
  let wheel = { options: [], rotation: 0 };

  const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const list = (v, max, len) => (Array.isArray(v) ? v.slice(0, max).map((s) => text(s, len)) : []);
  const num = (v) => (Number.isFinite(v) ? v : 0);

  const paint = () => drawWheel(canvas, wheel.options, wheel.rotation);

  function visible() {
    root.classList.toggle('is-on', !!state && (busy || state.always || Date.now() < peekUntil));
  }

  function setTool(tool) {
    root.dataset.tool = tool;
    if (tool === 'wheel') paint(); // the canvas has no size until it's shown
  }

  function result(name) {
    $('lv-result').hidden = !name;
    $('lv-winner').textContent = name;
  }

  function apply(m) {
    state = m;
    result('');
    if (m.tool === 'wheel') {
      wheel = { options: list(m.options, 200, 40), rotation: num(m.rotation) };
    } else {
      const winner = text(m.winner, 60);
      if (winner) reel.won(winner);
      else reel.idle(text(m.text, 40));
    }
    setTool(m.tool);
    visible();
  }

  function reset() {
    stopAnim();
    clearTimeout(holdTimer);
    confetti.stop();
    busy = false;
    pending = null;
  }

  function play(m) {
    reset();
    state = m;
    busy = true;
    result('');
    if (m.tool === 'wheel') {
      wheel = { options: list(m.options, 200, 40), rotation: num(m.from) };
      setTool('wheel');
      visible();
      stopAnim = spinWheel({ from: wheel.rotation, target: num(m.target) }, (r) => { wheel.rotation = r; paint(); }, () => {
        result(text(m.name, 40));
        won();
      });
    } else {
      const rows = list(m.rows, 60, 60);
      if (rows.length < 4) return reset();
      setTool('raffle');
      visible();
      stopAnim = reel.roll(rows, false, won);
    }
  }

  function won() {
    confetti.start();
    holdTimer = setTimeout(() => {
      busy = false;
      const next = pending;
      pending = null;
      // fade out first, so the change isn't seen
      if (state.always) return next ? apply(next) : result('');
      visible();
      holdTimer = setTimeout(() => (next ? apply(next) : result('')), 500);
    }, RESULT_MS);
  }

  function onMessage(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'bye') {
      clearTimeout(goneTimer);
      goneTimer = setTimeout(gone, GONE_MS); // a refresh comes back in time
      return;
    }
    if (m.type === 'off') return gone();
    if (m.tool !== 'wheel' && m.tool !== 'raffle') return;
    m.always = m.always === true;
    clearTimeout(goneTimer);
    if (m.type === 'play') return play(m);
    if (busy) {
      pending = m;
      return;
    }
    if (m.type === 'show') {
      peekUntil = Date.now() + PEEK_MS;
      clearTimeout(peekTimer);
      peekTimer = setTimeout(visible, PEEK_MS + 50);
    }
    clearTimeout(holdTimer);
    apply(m);
  }

  function gone() {
    reset();
    peekUntil = 0;
    state = null;
    visible();
  }

  /* ---------- the connection ---------- */

  const id = new URLSearchParams(location.search).get('id') || '';
  let retry = 0;

  function connect() {
    const ws = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/streamers/stage/${id}`);
    let ping = 0;
    let pong = 0;
    let over = false;
    const lost = (again) => {
      if (over) return;
      over = true;
      clearInterval(ping);
      clearTimeout(pong);
      ws.close();
      if (!again) return;
      clearTimeout(goneTimer);
      goneTimer = setTimeout(gone, GONE_MS);
      setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
    };
    ws.onopen = () => {
      retry = 0;
      $('lv-help').textContent = 'Connected. This shows up when you spin the wheel or draw a winner.';
      ping = setInterval(() => {
        ws.send('ping');
        clearTimeout(pong);
        pong = setTimeout(() => lost(true), 10000);
      }, 40000);
    };
    ws.onmessage = (e) => {
      if (e.data === 'pong') return clearTimeout(pong);
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      onMessage(m);
    };
    ws.onclose = (e) => lost(e.code !== 4002);
  }

  if (/^[A-Za-z0-9_-]{24}$/.test(id)) connect();
  else $('lv-help').textContent = 'This link is missing something. Copy it again from the Streamers Toolbox.';

  new ResizeObserver(paint).observe(canvas);
  document.fonts.load('700 20px Rajdhani').then(paint, () => {});
})();
