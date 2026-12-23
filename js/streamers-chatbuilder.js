// VibesByVince — Streamers Toolbox: On-Stream Chat builder (the tab on /streamers)
//
// Builds the chat link. The preview uses made-up messages and the same code
// OBS runs (js/streamers-chat.js); this page never connects to Twitch chat.

(() => {
  const $ = (id) => document.getElementById(id);
  const form = $('oc-form');
  if (!form) return;

  const cfg = { ...ChatOverlay.DEFAULTS };
  const emote = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 56 56"><circle cx="28" cy="28" r="26" fill="#ffd23c"/><circle cx="19" cy="23" r="4" fill="#241200"/><circle cx="37" cy="23" r="4" fill="#241200"/><path d="M15 33a14 14 0 0 0 26 0Z" fill="#241200"/></svg>')}`;
  // one smiley at every ":)" in the text
  const spots = (text) => [...text.matchAll(/:\)/g)].map((m) => ({ src: emote, from: m.index, to: m.index + 1 }));
  const say = (name, color, badges, text, notice = '') => ({ user: name.toLowerCase(), name, color, badges, text, emotes: spots(text), notice, action: false });
  const SAMPLES = [
    say('NightOwl', '#5cc8ff', ['subscriber/0'], 'hey hey, made it for the start :)'),
    say('PixelPenny', '#ff6bb5', ['vip/1'], 'love the new overlay'),
    say('GG_Gary', '#7bed6f', [], 'one more game? pleaseee'),
    say('ModMaya', '#ff9f43', ['moderator/1', 'subscriber/0'], 'be nice in chat everyone, have fun'),
    say('CozyKit', '#c58cff', ['subscriber/0'], '', 'CozyKit subscribed for 6 months!'),
    say('LuckyLou', '#1f1fff', [], ':) :)'),
    say('TacoTuesday', '', [], '!uptime'),
    say('NightOwl', '#5cc8ff', ['subscriber/0'], 'that was the cleanest win all night, I can\'t believe that last shot landed'),
    say('RaidLeader', '#ff6b81', [], '', '42 raiders from RaidLeader have joined!'),
  ];

  const box = $('oc-preview');
  const view = ChatOverlay.create(box, cfg);
  let next = 0;
  const add = () => { view.add(SAMPLES[next % SAMPLES.length]); next++; };
  const seen = () => box.offsetParent !== null && !document.hidden;

  function restart() {
    view.clear();
    view.set({ ...cfg, stay: 0 }); // samples always stay, so the preview is never empty
    next = 0;
    for (let i = 0; i < 5; i++) add();
  }
  setInterval(() => { if (seen()) add(); }, 2400);

  const linkUrl = () => `${location.origin}/streamers/chat?${ChatOverlay.toQuery(cfg)}`;

  function sync() {
    const ready = ChatOverlay.isLogin(cfg.channel);
    $('oc-link').value = ready ? linkUrl() : '';
    $('oc-link').placeholder = cfg.channel ? 'Check the channel name' : 'Type your Twitch channel first';
    $('oc-copy').disabled = !ready;
    $('oc-open').hidden = !ready;
    if (ready) $('oc-open').href = `${linkUrl()}&preview`;
    $('oc-copied').textContent = '';
  }

  // look the channel up once typing stops: catches typos, and gives the
  // preview that channel's own badges
  let timer = 0;
  let asked = '';
  function lookup() {
    clearTimeout(timer);
    const msg = $('oc-msg');
    msg.textContent = '';
    msg.classList.remove('fld-msg--ok');
    const { channel } = cfg;
    asked = channel;
    if (!channel) return;
    if (!ChatOverlay.isLogin(channel)) {
      msg.textContent = 'Twitch names are letters, numbers and underscores, with no spaces.';
      return;
    }
    timer = setTimeout(async () => {
      try {
        const { found, badges } = await ChatOverlay.loadBadges(channel);
        if (asked !== channel) return;
        if (found) {
          view.pictures(badges);
          restart();
        }
        msg.classList.toggle('fld-msg--ok', !!found);
        msg.textContent = found ? 'Found your channel.' : found === false ? 'Twitch has no channel with this name. Check the spelling.' : '';
      } catch { /* only a helper: the link works without it */ }
    }, 700);
  }

  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'oc-channel') {
      cfg.channel = ChatOverlay.login(t.value);
      sync();
      lookup();
      return;
    }
    if (t.id === 'oc-hide') cfg.hide = ChatOverlay.names(t.value);
    else if (t.name === 'oc-style') cfg.style = t.value;
    else if (t.name === 'oc-size') cfg.size = Number(t.value);
    else if (t.name === 'oc-stay') cfg.stay = Number(t.value);
    else if (t.name === 'oc-side') cfg.side = t.value;
    else if (t.id === 'oc-badges') cfg.badges = t.checked;
    else if (t.id === 'oc-alerts') cfg.alerts = t.checked;
    else if (t.id === 'oc-cmds') cfg.cmds = !t.checked;
    else if (t.id === 'oc-bots') cfg.bots = !t.checked;
    else return;
    sync();
    if (t.id !== 'oc-hide' && t.name !== 'oc-stay') restart();
  });

  $('oc-copy').addEventListener('click', async () => {
    const field = $('oc-link');
    try {
      await navigator.clipboard.writeText(field.value);
    } catch {
      field.select();
      document.execCommand('copy');
    }
    $('oc-copied').textContent = 'Copied! Paste it into a browser source.';
  });

  sync();
  restart();
})();
