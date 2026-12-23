// VibesByVince — Streamers Toolbox: Username Check (the tab on /streamers)
//
// Asks our own server (worker/username.js) whether a name looks taken. The
// answers are a best guess, so the wording never promises a name is free.

(() => {
  const $ = (id) => document.getElementById(id);
  const form = $('uc-form');
  if (!form) return;

  // rule: shown when the platform doesn't allow the name (see RULES in
  // worker/username.js)
  const PLATFORMS = [
    { id: 'twitch', name: 'Twitch', url: (n) => `https://www.twitch.tv/${n}`, rule: 'Twitch names are 4 to 25 letters, numbers or underscores.' },
    { id: 'youtube', name: 'YouTube', url: (n) => `https://www.youtube.com/@${n}`, rule: 'YouTube names are 3 to 30 characters and start and end with a letter or number.' },
    { id: 'tiktok', name: 'TikTok', url: (n) => `https://www.tiktok.com/@${n}`, rule: 'TikTok names are 2 to 24 letters, numbers, underscores or dots, and can\'t end with a dot.' },
    { id: 'kick', name: 'Kick', url: (n) => `https://kick.com/${n}`, rule: 'Kick names only use letters, numbers and underscores.' },
    { id: 'bluesky', name: 'Bluesky', url: (n) => `https://bsky.app/profile/${n}.bsky.social`, rule: 'Bluesky names are 3 to 18 letters, numbers or dashes.' },
    { id: 'instagram', name: 'Instagram', url: (n) => `https://www.instagram.com/${n}/` },
  ];
  const STATES = {
    taken: ['Taken', 'Someone already has this name.', 'See profile'],
    free: ['Looks free', 'No profile found with this name.', 'Double-check'],
    unknown: ['Can\'t tell', 'No clear answer this time.', 'Check it yourself'],
    invalid: ['Not allowed', '', ''],
    manual: ['Check it', 'Instagram doesn\'t allow automatic checks.', 'Check it yourself'],
  };
  const ERRORS = {
    bad_name: 'Use 2 to 30 letters, numbers, dots, dashes or underscores, with no spaces.',
    too_many: 'That\'s a lot of checks! Wait a minute, then try again.',
  };

  let latest = 0; // only the newest check may show its answer

  function row(platform, name, state) {
    const [label, text, link] = STATES[state];
    const li = document.createElement('li');
    li.className = 'uc__row';
    const info = document.createElement('div');
    const title = document.createElement('span');
    title.className = 'uc__name';
    title.textContent = platform.name;
    const note = document.createElement('span');
    note.className = 'uc__note';
    note.textContent = state === 'invalid' ? platform.rule : text;
    info.append(title, note);
    const badge = document.createElement('span');
    badge.className = `uc__badge uc__badge--${state}`;
    badge.textContent = label;
    li.append(info, badge);
    if (link) {
      const a = document.createElement('a');
      a.className = 'uc__link';
      a.href = platform.url(encodeURIComponent(name));
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = link;
      a.setAttribute('aria-label', `${link} on ${platform.name}`);
      li.append(a);
    }
    return li;
  }

  function summary(name, results) {
    const count = (s) => Object.values(results).filter((r) => r === s).length;
    const bits = [];
    if (count('free')) bits.push(`looks free on ${count('free')}`);
    if (count('taken')) bits.push(`taken on ${count('taken')}`);
    if (count('invalid')) bits.push(`not allowed on ${count('invalid')}`);
    if (count('unknown')) bits.push(`no answer from ${count('unknown')}`);
    return `${name}: ${bits.join(', ')}.`;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('uc-input').value.trim().replace(/^@/, '').toLowerCase();
    const msg = $('uc-msg');
    msg.textContent = '';
    $('uc-results').hidden = true; // the last name's answers
    if (!name) return $('uc-input').focus();
    if (!/^[a-z0-9._-]{2,30}$/.test(name)) {
      msg.textContent = ERRORS.bad_name;
      return;
    }

    const turn = ++latest;
    const btn = $('uc-go');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    let data;
    try {
      const res = await fetch(`/api/streamers/username-check?name=${encodeURIComponent(name)}`);
      data = await res.json();
    } catch {
      data = { error: 'offline' };
    }
    if (turn !== latest) return;
    btn.disabled = false;
    btn.textContent = 'Check';
    if (!data.results) {
      msg.textContent = ERRORS[data.error] || 'The check didn\'t work. Try again in a moment.';
      return;
    }
    const state = (p) => (p.id === 'instagram' ? 'manual' : STATES[data.results[p.id]] ? data.results[p.id] : 'unknown');
    $('uc-summary').textContent = summary(data.name, data.results);
    $('uc-list').replaceChildren(...PLATFORMS.map((p) => row(p, data.name, state(p))));
    $('uc-results').hidden = false;
  });
})();
