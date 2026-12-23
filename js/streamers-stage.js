// VibesByVince — Streamers Toolbox: "Show on stream" (Wheel and Raffle)
//
// Makes one private browser source link (/streamers/live?id=...) and sends
// spins and draws to it through worker/stage.js. The link is made from a
// secret key that stays in this browser, so the link can only watch.
// Nothing is sent until the streamer turns this on.
//
// The tools use window.ToolboxStage:
//   register(tool, getState)  how to ask a tool what it looks like now
//   changed(tool)             its look changed (sent if it's on stream)
//   play(tool, message)       a spin or draw is starting

window.ToolboxStage = (() => {
  const boxes = [...document.querySelectorAll('[data-stage]')];
  const KEY_STORE = 'vbv-stage-key'; // kept, so the OBS link stays the same
  const HIDE_STORE = 'vbv-stage-always';
  const ON_STORE = 'vbv-stage-on'; // this tab only: survives a refresh
  const PING_MS = 40000;

  const read = (store, k) => { try { return store.getItem(k); } catch { return null; } };
  const write = (store, k, v) => { try { v == null ? store.removeItem(k) : store.setItem(k, v); } catch { /* storage blocked */ } };

  const tools = {};
  let current = null; // the tool the stream is showing
  let key = null;
  let id = '';
  let on = false;
  let always = read(localStorage, HIDE_STORE) === '1';
  let ws = null;
  let live = false; // connected
  let viewers = 0;
  let retry = 0;
  let retryTimer = 0;
  let pingTimer = 0;
  let pongTimer = 0;
  let changeTimer = 0;
  let note = '';

  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const newKey = () => b64url(crypto.getRandomValues(new Uint8Array(24)));
  // must match stageId() in worker/stage.js
  const idFor = async (k) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(k)))).slice(0, 24);

  /* ---------- the box in each tab ---------- */

  for (const box of boxes) {
    const tool = box.dataset.stage;
    const act = tool === 'wheel' ? 'spin' : 'draw';
    box.innerHTML = `
      <div class="stg__head">
        <h3 class="stg__title">Show on stream</h3>
        <span class="stg__state" data-st="state" role="status"></span>
      </div>
      <p class="hint" data-st="intro">Get a link for OBS or Meld that shows only the ${tool === 'wheel' ? 'wheel' : 'rolling names'}, with a see-through background. The Wheel and Raffle share one link.</p>
      <button class="ghost-btn" type="button" data-st="on">Show on stream</button>
      <div class="stg__on" data-st="panel" hidden>
        <label class="label" for="st-link-${tool}">Browser source link</label>
        <div class="linkbox__row">
          <input class="field" type="text" id="st-link-${tool}" data-st="link" readonly>
          <button class="btn-primary btn-primary--sm" type="button" data-st="copy" data-copy-icon>Copy</button>
        </div>
        <ol class="steps">
          <li>In OBS, add a <b>Browser</b> source (in Meld, a <b>Browser</b> layer) and paste the link as the URL.</li>
          <li>Set the width and height to <b>800</b>.</li>
          <li>Press <b>Show it now</b> to see it and put it where you want it.</li>
          <li>Keep this tab open and ${act} here as usual. Your stream shows the same winner.</li>
        </ol>
        <label class="tick"><input type="checkbox" data-st="hide"> <span>Hide it between ${act}s</span></label>
        <div class="stg__btns">
          <button class="ghost-btn ghost-btn--sm" type="button" data-st="show">Show it now</button>
          <button class="ghost-btn ghost-btn--sm" type="button" data-st="new">New link</button>
          <button class="ghost-btn ghost-btn--sm" type="button" data-st="off">Turn off</button>
        </div>
        <p class="hint">Keep the link to yourself. Anyone with it can watch, but not ${act} or change the winner. While this is on, ${tool === 'wheel' ? 'your options are' : 'the names that roll past are'} sent through this site to your stream. They aren't saved.</p>
      </div>
      <p class="fld-msg" data-st="msg" role="status"></p>`;
    const el = (n) => box.querySelector(`[data-st="${n}"]`);
    el('on').addEventListener('click', () => {
      current = tool;
      turnOn();
      el('copy').focus();
    });
    el('off').addEventListener('click', () => {
      turnOff('');
      el('on').focus();
    });
    el('copy').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(el('link').value);
      } catch {
        el('link').select();
        document.execCommand('copy');
      }
      say('Link copied! Paste it into a browser source.', true);
    });
    el('new').addEventListener('click', async () => {
      send({ type: 'off' }); // clears the old link's source straight away
      disconnect();
      await useKey(newKey());
      connect();
      say('New link made. The old one no longer works, so update it in OBS or Meld.', true);
    });
    el('hide').addEventListener('change', (e) => {
      always = !e.target.checked;
      write(localStorage, HIDE_STORE, always ? '1' : null);
      current = tool;
      sendState();
      render();
    });
    el('show').addEventListener('click', () => {
      current = tool;
      sendState('show');
      say(viewers ? "It's on your stream." : 'Nothing has the link open yet. Add it to OBS or Meld first.', !!viewers);
    });
  }

  function say(text, ok = false) {
    note = text;
    for (const box of boxes) {
      const msg = box.querySelector('[data-st="msg"]');
      msg.textContent = text;
      msg.classList.toggle('fld-msg--ok', ok);
    }
  }

  function render() {
    for (const box of boxes) {
      const el = (n) => box.querySelector(`[data-st="${n}"]`);
      el('on').hidden = on;
      el('intro').hidden = on;
      el('panel').hidden = !on;
      el('link').value = id ? `${location.origin}/streamers/live?id=${id}` : '';
      el('hide').checked = !always;
      const state = el('state');
      state.textContent = !on ? '' : !live ? 'Connecting…' : viewers ? 'Connected' : 'Waiting for OBS or Meld';
      state.classList.toggle('is-live', on && live && viewers > 0);
      el('show').disabled = !live;
    }
  }

  /* ---------- the connection ---------- */

  async function useKey(k) {
    key = k;
    id = await idFor(k);
    write(localStorage, KEY_STORE, k);
  }

  async function turnOn() {
    if (on) return;
    on = true;
    write(sessionStorage, ON_STORE, current);
    say('');
    render();
    const saved = read(localStorage, KEY_STORE);
    await useKey(/^[A-Za-z0-9_-]{32}$/.test(saved || '') ? saved : newKey());
    if (on) connect();
  }

  function turnOff(text) {
    on = false;
    write(sessionStorage, ON_STORE, null);
    send({ type: 'off' });
    disconnect();
    say(text);
    render();
  }

  function disconnect() {
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
    clearTimeout(pongTimer);
    const old = ws;
    ws = null;
    live = false;
    viewers = 0;
    if (old) old.close(1000);
  }

  function connect() {
    disconnect();
    render();
    const sock = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/api/streamers/stage/${id}`, ['stage-host', key]);
    ws = sock;
    sock.onopen = () => {
      if (ws !== sock) return;
      live = true;
      retry = 0;
      pingTimer = setInterval(() => {
        sock.send('ping');
        clearTimeout(pongTimer);
        pongTimer = setTimeout(() => lost(sock), 10000);
      }, PING_MS);
      sendState();
      render();
    };
    sock.onmessage = (e) => {
      if (ws !== sock) return;
      if (e.data === 'pong') return clearTimeout(pongTimer);
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.type !== 'viewers') return;
      viewers = m.n;
      if (m.joined) sendState();
      if (viewers && note.startsWith('Nothing has')) say('');
      render();
    };
    sock.onclose = (e) => {
      if (ws !== sock) return;
      if (e.code === 4001) {
        ws = null;
        return turnOff('Show on stream was turned on in another tab, so it was turned off here.');
      }
      lost(sock);
    };
  }

  // connection dropped: keep trying, waiting longer each time
  function lost(sock) {
    if (ws !== sock) return;
    disconnect();
    render();
    retryTimer = setTimeout(connect, Math.min(30000, 1000 * 2 ** retry++));
  }

  function send(message) {
    if (live && ws && ws.readyState === 1) ws.send(JSON.stringify(message));
  }

  function sendState(type = 'state') {
    if (on && current && tools[current]) send({ type, tool: current, always, ...tools[current]() });
  }

  /* ---------- for the tools ---------- */

  function register(tool, getState) {
    tools[tool] = getState;
    // a refreshed tab picks up where it was
    if (!on && read(sessionStorage, ON_STORE) === tool) {
      current = tool;
      turnOn();
    }
  }

  function changed(tool) {
    if (!on || tool !== current) return;
    clearTimeout(changeTimer);
    changeTimer = setTimeout(sendState, 300);
  }

  function play(tool, message) {
    if (!on) return;
    current = tool;
    write(sessionStorage, ON_STORE, tool);
    clearTimeout(changeTimer);
    send({ type: 'play', tool, always, ...message });
  }

  render();
  return { register, changed, play };
})();
