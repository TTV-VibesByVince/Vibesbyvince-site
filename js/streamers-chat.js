// VibesByVince — Streamers Toolbox: On-Stream Chat
//
// Twitch chat as a browser source for OBS / Meld. It joins the chat as an
// anonymous guest, the same as watching a channel without signing in, so
// the streamer never has to log in or give this site access. Messages go
// straight from Twitch to the overlay; they never pass through this site.
//
// The same code draws the preview on /streamers (with made-up messages) and
// the real overlay on /streamers/chat. Every setting is in the link:
//   c       the Twitch channel
//   style   clean | cube | neon | glitch | slam
//   size    text size in pixels (14 to 60, default 26)
//   stay    seconds a message stays (0 = until pushed out, default 30)
//   side    left | right
//   badges=0   no badges              alerts=0  no subs, gifts and raids
//   cmds=0     hide !commands         bots=1    show common bots
//   hide    more names to hide, comma separated
//   preview show the connection status on a dark background
//
// Guest reading ("justinfan" names) has worked for many years and most chat
// overlays use it, but Twitch doesn't promise it. If chat stops for
// everyone, look here first.

const ChatOverlay = (() => {
  const STYLES = ['clean', 'cube', 'neon', 'glitch', 'slam'];
  const DEFAULTS = { channel: '', style: 'cube', size: 26, stay: 30, side: 'left', badges: true, alerts: true, cmds: true, bots: false, hide: [] };
  const BOTS = ['nightbot', 'streamelements', 'streamlabs', 'moobot', 'fossabot', 'wizebot', 'soundalerts', 'sery_bot', 'botrixoficial', 'streamstickers'];
  const NAME_COLORS = ['#ff6b81', '#ff9f43', '#ffd23c', '#7bed6f', '#2ee6d0', '#5cc8ff', '#8fa4ff', '#c58cff', '#ff7ad9'];
  const MAX_SHOWN = 60;
  const MAX_WAITING = 40; // in a very fast chat, older waiting messages are skipped
  const CDN = 'https://static-cdn.jtvnw.net';

  /* ---------- the link ---------- */

  const login = (s) => String(s || '').trim().toLowerCase()
    .replace(/^(https?:\/\/)?(www\.|m\.)?twitch\.tv\//, '').replace(/^[@#]/, '').replace(/[/?].*$/, '');
  const isLogin = (s) => /^[a-z0-9_]{3,25}$/.test(s);
  const names = (s) => [...new Set(String(s || '').split(/[\s,]+/).map(login).filter(isLogin))].slice(0, 30);
  const number = (v, lo, hi, d) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);

  function parse(search) {
    const q = new URLSearchParams(search);
    const c = login(q.get('c'));
    return {
      channel: isLogin(c) ? c : '',
      style: STYLES.includes(q.get('style')) ? q.get('style') : DEFAULTS.style,
      size: number(q.get('size'), 14, 60, DEFAULTS.size),
      stay: number(q.get('stay'), 0, 600, DEFAULTS.stay),
      side: q.get('side') === 'right' ? 'right' : 'left',
      badges: q.get('badges') !== '0',
      alerts: q.get('alerts') !== '0',
      cmds: q.get('cmds') !== '0',
      bots: q.get('bots') === '1',
      hide: names(q.get('hide')),
      preview: q.has('preview'),
    };
  }

  function toQuery(cfg) {
    const q = new URLSearchParams({ c: cfg.channel, style: cfg.style, size: cfg.size, stay: cfg.stay });
    if (cfg.side === 'right') q.set('side', 'right');
    if (!cfg.badges) q.set('badges', '0');
    if (!cfg.alerts) q.set('alerts', '0');
    if (!cfg.cmds) q.set('cmds', '0');
    if (cfg.bots) q.set('bots', '1');
    if (cfg.hide.length) q.set('hide', cfg.hide.join(','));
    return q.toString().replace(/%2C/gi, ',');
  }

  /* ---------- colors ---------- */

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const light = (c) => {
    const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };

  // a chatter's own color, made lighter if it's too dark to read on stream
  function nameColor(color, who) {
    if (!/^#[0-9a-f]{6}$/i.test(color || '')) {
      let n = 0;
      for (const ch of who) n = (n * 31 + ch.charCodeAt(0)) >>> 0;
      return NAME_COLORS[n % NAME_COLORS.length];
    }
    let c = rgb(color);
    for (let i = 0; i < 12 && light(c) < 0.22; i++) c = c.map((v) => Math.round(v + (255 - v) * 0.15));
    return `rgb(${c.join(',')})`;
  }

  /* ---------- badges ---------- */

  // simple stand-ins for when Twitch's pictures aren't loaded
  const PLAIN = {
    broadcaster: ['#e91916', 'M5 7h8a1 1 0 0 1 1 1v2l4-3v10l-4-3v2a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z'],
    moderator: ['#00ad03', 'M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z'],
    vip: ['#e005b9', 'M7 5h10l4 5-9 10L3 10Z'],
    subscriber: ['#8205b4', 'm12 3 2.7 5.8 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3.1 1.2-6.2L3 9.6l6.3-.8Z'],
  };
  PLAIN.lead_moderator = PLAIN.moderator;
  PLAIN.founder = PLAIN.subscriber;

  function badge(key, pictures) {
    const [set] = key.split('/');
    if (/^[a-f0-9-]{36}$/.test(pictures[key] || '')) {
      const img = new Image();
      img.className = 'tc-badge';
      img.alt = '';
      img.src = `${CDN}/badges/v1/${pictures[key]}/3`;
      img.onerror = () => img.remove();
      return img;
    }
    if (!Object.hasOwn(PLAIN, set)) return '';
    const el = document.createElement('span');
    el.className = 'tc-badge';
    el.style.background = PLAIN[set][0];
    el.innerHTML = `<svg viewBox="0 0 24 24"><path fill="#fff" d="${PLAIN[set][1]}"/></svg>`;
    return el;
  }

  /* ---------- drawing ---------- */
  // A message is { id, user, userId, name, color, badges: ['set/version'],
  // text, emotes: [{ id or src, from, to }], action, notice }
  // Chat is written by strangers: names and text only ever go in as text.

  function words(msg, big) {
    const chars = [...msg.text]; // Twitch counts whole characters, so emoji are one
    const out = [];
    let at = 0;
    for (const e of [...msg.emotes].sort((a, b) => a.from - b.from)) {
      if (e.from < at || e.to >= chars.length) continue;
      if (e.from > at) out.push(chars.slice(at, e.from).join(''));
      const label = chars.slice(e.from, e.to + 1).join('');
      const img = new Image();
      img.className = 'tc-emote';
      img.alt = label;
      img.src = e.src || `${CDN}/emoticons/v2/${encodeURIComponent(e.id)}/default/dark/${big ? '3.0' : '2.0'}`;
      img.onerror = () => img.replaceWith(label);
      out.push(img);
      at = e.to + 1;
    }
    if (at < chars.length) out.push(chars.slice(at).join(''));
    return out;
  }

  const span = (cls, ...kids) => {
    const el = document.createElement('span');
    el.className = cls;
    el.append(...kids);
    return el;
  };

  function create(host, first) {
    const root = document.createElement('div');
    host.append(root);
    let cfg = { ...DEFAULTS };
    let pictures = {};
    let waiting = [];
    let frame = 0;

    function build(msg) {
      const el = document.createElement('div');
      el.className = `tc-msg${msg.notice ? ' tc-msg--notice' : ''}${msg.action ? ' tc-msg--action' : ''}`;
      el.dataset.id = msg.id || '';
      el.dataset.user = msg.userId || '';
      const color = nameColor(msg.color, msg.user || msg.name || '');
      el.style.setProperty('--u', color);
      const parts = color.startsWith('#') ? rgb(color) : color.match(/\d+/g).map(Number);
      el.style.setProperty('--on', light(parts) > 0.2 ? '#0c0812' : '#fff');
      if (msg.notice) el.append(span('tc-notice', msg.notice));
      if (msg.text) {
        const name = document.createElement('b');
        name.className = 'tc-name';
        name.textContent = msg.name;
        const head = span('tc-head');
        if (cfg.badges) head.append(...msg.badges.map((k) => badge(k, pictures)));
        head.append(name);
        const plain = [...msg.text].filter((_, i) => !msg.emotes.some((e) => i >= e.from && i <= e.to)).join('').trim();
        const onlyEmotes = !plain && msg.emotes.length > 0 && msg.emotes.length <= 3;
        const text = span('tc-text', ...words(msg, onlyEmotes || cfg.size > 32));
        if (onlyEmotes) text.classList.add('tc-text--big');
        el.append(head, ' ', text);
      }
      return el;
    }

    function leave(el) {
      if (el.classList.contains('is-leaving')) return;
      el.classList.add('is-leaving');
      setTimeout(() => el.remove(), 450);
    }

    // messages are added once per frame, however fast the chat is
    function flush() {
      frame = 0;
      for (const msg of waiting) {
        const el = build(msg);
        root.append(el);
        if (cfg.stay) setTimeout(() => leave(el), cfg.stay * 1000);
      }
      waiting = [];
      while (root.children.length > MAX_SHOWN) root.firstElementChild.remove();
    }

    const hidden = (msg) => {
      const who = msg.user || '';
      return (!cfg.bots && BOTS.includes(who)) || cfg.hide.includes(who)
        || (msg.notice && !cfg.alerts) || (!cfg.cmds && !msg.notice && /^!\w/.test(msg.text));
    };

    const api = {
      set(next) {
        cfg = { ...DEFAULTS, ...next };
        root.className = `tc tc--${cfg.style} tc--${cfg.side}`;
        root.style.setProperty('--size', `${cfg.size}px`);
      },
      pictures(map) { pictures = map || {}; },
      add(msg) {
        if (hidden(msg)) return;
        waiting.push(msg);
        if (waiting.length > MAX_WAITING) waiting.shift();
        // a page in the background gets no frames; OBS sources always do
        if (!frame) frame = requestAnimationFrame(flush);
      },
      // a moderator deleted one message, everything from one person, or it all
      remove({ id, userId }) {
        const gone = (m) => (id ? m.id === id : m.userId === userId);
        waiting = waiting.filter((m) => !gone(m));
        for (const el of [...root.children]) if (id ? el.dataset.id === id : el.dataset.user === userId) el.remove();
      },
      clear() { waiting = []; root.replaceChildren(); },
    };
    api.set(first);
    return api;
  }

  /* ---------- Twitch chat ---------- */

  const ESCAPES = { ':': ';', s: ' ', '\\': '\\', r: '', n: ' ' };

  // one line of chat: @tags :nick!user@host COMMAND #channel :text
  function readLine(line) {
    const m = line.match(/^(?:@(\S+) )?(?::(\S+) )?(\S+)(?: ((?:(?! :).)*))?(?: :(.*))?$/);
    if (!m) return null;
    const tags = {};
    for (const pair of (m[1] || '').split(';')) {
      const cut = pair.indexOf('=');
      if (cut > 0) tags[pair.slice(0, cut)] = pair.slice(cut + 1).replace(/\\(.?)/g, (_, c) => ESCAPES[c] ?? c);
    }
    return { tags, nick: (m[2] || '').split('!')[0], command: m[3], text: m[5] || '' };
  }

  function toMessage({ tags, nick, text }) {
    const me = text.match(/^\u0001ACTION (.*?)\u0001?$/);
    const user = (tags.login || nick || '').toLowerCase();
    const emotes = [];
    for (const group of (tags.emotes || '').split('/')) {
      const [id, spots] = group.split(':');
      for (const spot of (spots || '').split(',')) {
        const [from, to] = spot.split('-').map(Number);
        if (id && Number.isInteger(from) && Number.isInteger(to) && to >= from) emotes.push({ id, from, to });
      }
    }
    return {
      id: tags.id, user, userId: tags['user-id'], name: (tags['display-name'] || user).trim() || user, color: tags.color,
      badges: (tags.badges || '').split(',').filter(Boolean), text: me ? me[1] : text, emotes, action: !!me, notice: '',
    };
  }

  const NOTICES = ['sub', 'resub', 'subgift', 'submysterygift', 'giftpaidupgrade', 'anongiftpaidupgrade', 'primepaidupgrade', 'raid', 'announcement'];

  // Stays connected to one channel's chat. on.status(text) is only for the
  // preview: nothing about the connection is ever shown on stream.
  function connect(channel, view, onStatus = () => {}) {
    let ws = null;
    let tries = 0;
    let heard = 0;
    const gifts = new Set(); // big gifts, so each single gift isn't shown too

    function handle(line) {
      const msg = readLine(line);
      if (!msg) return;
      const { command, tags } = msg;
      if (command === 'PING') ws.send(`PONG :${msg.text}`);
      else if (command === 'RECONNECT') ws.close();
      else if (command === 'ROOMSTATE') { tries = 0; onStatus(`Connected to ${channel}. Waiting for messages…`); }
      else if (command === 'NOTICE') onStatus(msg.text);
      else if (command === 'PRIVMSG') { onStatus(''); view.add(toMessage(msg)); }
      else if (command === 'CLEARMSG') view.remove({ id: tags['target-msg-id'] });
      else if (command === 'CLEARCHAT') {
        if (tags['target-user-id']) view.remove({ userId: tags['target-user-id'] });
        else view.clear();
      } else if (command === 'USERNOTICE') {
        const kind = tags['msg-id'];
        const batch = tags['msg-param-community-gift-id'] || tags['msg-param-origin-id'];
        if (kind === 'submysterygift' && batch) gifts.add(batch);
        if (kind === 'subgift' && gifts.has(batch)) return;
        const out = toMessage(msg);
        if (NOTICES.includes(kind)) out.notice = kind === 'announcement' ? 'Announcement' : (tags['system-msg'] || '');
        if (out.notice || out.text) view.add(out);
      }
    }

    function open() {
      onStatus(`Connecting to ${channel}…`);
      const here = ws = new WebSocket('wss://irc-ws.chat.twitch.tv:443');
      heard = Date.now();
      here.onopen = () => {
        here.send('CAP REQ :twitch.tv/tags twitch.tv/commands');
        here.send(`NICK justinfan${10000 + Math.floor(Math.random() * 80000)}`);
        here.send(`JOIN #${channel}`);
      };
      here.onmessage = (e) => {
        heard = Date.now();
        for (const line of String(e.data).split('\r\n')) if (line) handle(line);
      };
      here.onclose = () => {
        if (here !== ws) return;
        ws = null;
        const wait = Math.min(30, 2 ** tries++);
        onStatus('Lost the connection. Trying again…');
        setTimeout(open, (wait + Math.random()) * 1000);
      };
    }

    // a dropped network doesn't always close the connection: ask, then
    // start over if nothing comes back
    setInterval(() => {
      if (!ws || ws.readyState > 1) return;
      const quiet = Date.now() - heard;
      if (quiet > 90000) {
        const old = ws;
        old.onclose = null;
        old.onmessage = null;
        old.close();
        open();
      } else if (quiet > 60000 && ws.readyState === 1) ws.send('PING :still-there');
    }, 10000);
    open();
  }

  async function loadBadges(channel) {
    const res = await fetch(`/api/streamers/chat-badges?channel=${encodeURIComponent(channel)}`);
    const data = await res.json().catch(() => ({}));
    return { found: res.status === 404 ? false : res.ok ? true : null, badges: data.badges || {} };
  }

  /* ---------- the overlay page ---------- */

  const page = document.getElementById('chat-overlay');
  if (page) {
    const cfg = parse(location.search);
    document.documentElement.classList.toggle('tc-preview', cfg.preview || !cfg.channel);
    const status = document.getElementById('chat-status');
    if (!cfg.channel) {
      status.textContent = 'This link has no Twitch channel in it. Make a new one at vibesbyvince.com/streamers';
    } else {
      const view = create(page, cfg);
      connect(cfg.channel, view, (text) => { if (cfg.preview) status.textContent = text; });
      if (cfg.badges) {
        let left = 5;
        const get = () => loadBadges(cfg.channel).then((r) => {
          view.pictures(r.badges);
          if (r.found === null) throw new Error('busy');
        }).catch(() => { if (left-- > 0) setTimeout(get, 60000); });
        get();
      }
    }
  }

  return { STYLES, DEFAULTS, parse, toQuery, login, isLogin, names, create, loadBadges, readLine, toMessage };
})();
