// VibesByVince — Vibesmas score entry, shared by /vibesmas/admin and
// /vibesmas/mod. Every duo saves on its own, other people's scores show up
// within a few seconds, and a score someone else changed is never replaced
// without asking.
//
// vibesmasScores(root, api) → { start, stop }
// api(path, body) resolves with the data or throws { code, message, data }.

window.vibesmasScores = (root, api) => {
  const PTS = { 1: 10, 2: 8, 3: 6, 4: 4, 5: 2 };
  const POLL_MS = 4000;
  const rows = new Map(); // duo id → row
  let S = null;
  let game = null;
  let timer = null;
  let running = false;
  let epoch = 0; // goes up with every save, so an older reply can't undo it
  let confirming = false;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };
  const button = (cls, text, fn) => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };

  // ---------- layout ----------

  const sel = el('select', 'vm-select');
  sel.setAttribute('aria-label', 'Game');
  sel.style.cssText = 'width:auto;min-height:44px';
  const state = el('span', 'vm-small');
  const search = el('input', 'vm-input');
  search.type = 'search';
  search.placeholder = 'Find a duo or player';
  search.setAttribute('aria-label', 'Find a duo or player');
  const missingBox = el('input');
  missingBox.type = 'checkbox';
  const missing = el('label', 'vm-row vm-sc-missing');
  missing.append(missingBox, 'Only duos without a score');
  // storm circles: how many winners this game can have
  const circlesSel = el('select', 'vm-select');
  circlesSel.setAttribute('aria-label', 'Storm circles in this game');
  circlesSel.style.cssText = 'width:auto;min-height:44px';
  const circlesLabel = el('label', 'vm-row vm-sc-circles');
  circlesLabel.append('Storm circles', circlesSel);
  const top = el('div', 'vm-row');
  top.append(sel, circlesLabel, state);
  const find = el('div', 'vm-row');
  find.append(search, missing);
  const help = el('p', 'vm-small');
  const list = el('div', 'vm-sc');
  const none = el('p', 'vm-empty', 'No duos match.');
  none.hidden = true;
  const warn = el('p', 'vm-small vm-sc-warn');
  warn.setAttribute('role', 'status');
  const actions = el('div', 'vm-row');
  const histTitle = el('h2', 'vm-sc-h', 'Score history');
  const hist = el('ol', 'vm-log vm-sc-hist');
  root.append(top, help, find, list, none, warn, actions, histTitle, hist);

  // ---------- one duo ----------

  const pub = () => !!S.games.find((g) => g.game === game && g.published);
  const circles = () => {
    const g = S.games.find((x) => x.game === game);
    return (g && g.circles) || 1;
  };
  const serverScore = (id) => S.scores.find((s) => s.game === game && s.duo_id === id) || null;
  const text = (s) => (s ? `#${s.placement}, ${s.kills} kill${s.kills === 1 ? '' : 's'}` : 'cleared');

  function makeRow(duo) {
    const r = { id: duo.id, base: null, dirty: false, saving: false, conflict: undefined, retry: false, error: '', typing: null };
    r.node = el('div', 'vm-sc-row');
    r.name = el('b');
    r.who = el('small');
    const who = el('div', 'vm-sc-who');
    who.append(r.name, r.who);
    const field = (label, min, max) => {
      const l = el('label', 'vm-sc-field', label);
      const i = el('input', 'vm-num');
      i.type = 'number';
      i.inputMode = 'numeric';
      i.min = min;
      i.max = max;
      l.append(i);
      i.addEventListener('input', () => {
        r.dirty = true;
        r.error = '';
        clearTimeout(r.typing);
        // public scores only change once the person leaves the row
        if (!pub()) r.typing = setTimeout(() => save(r), 2500);
        paint();
      });
      i.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') save(r);
      });
      return [l, i];
    };
    let pl, kl;
    [pl, r.p] = field('Place', '1', '100');
    [kl, r.k] = field('Kills', '0', '99');
    r.pts = el('span', 'vm-sc-pts');
    r.status = el('div', 'vm-sc-status');
    r.node.append(who, pl, kl, r.pts, r.status);
    r.node.addEventListener('focusout', (e) => {
      if (!r.node.contains(e.relatedTarget)) save(r);
    });
    rows.set(duo.id, r);
    return r;
  }

  function fill(r, s) {
    r.base = s;
    r.p.value = s ? s.placement : '';
    r.k.value = s ? s.kills : '';
    r.dirty = false;
    r.conflict = undefined;
    r.error = '';
    clearTimeout(r.typing);
  }

  // what's typed: {clear}, {placement, kills}, or {wait} when it's not complete
  function typed(r) {
    if (r.p.validity.badInput || r.k.validity.badInput) return { wait: 'Use whole numbers' };
    const p = r.p.value;
    const k = r.k.value;
    if (p === '' && k === '') return { clear: true };
    const pn = Number(p);
    const kn = Number(k);
    if (p === '') return { wait: 'Add the place' };
    if (!Number.isInteger(pn) || pn < 1 || pn > 100) return { wait: 'Place is 1 to 100' };
    if (k === '') return { wait: 'Add kills (0 if none)' };
    if (!Number.isInteger(kn) || kn < 0 || kn > 99) return { wait: 'Kills are 0 to 99' };
    return { placement: pn, kills: kn };
  }

  // a save already on its way is waited for instead of started twice
  function save(r) {
    if (!r.job) r.job = doSave(r).finally(() => (r.job = null));
    return r.job;
  }

  async function doSave(r) {
    clearTimeout(r.typing);
    if (!r.dirty || r.saving || r.conflict !== undefined || S.locked) return;
    const v = typed(r);
    if (v.wait) return paint();
    const b = r.base;
    if (v.clear ? !b : b && b.placement === v.placement && b.kills === v.kills) {
      r.dirty = false;
      return paint();
    }
    r.saving = true;
    r.retry = false;
    paint();
    const sent = `${r.p.value}/${r.k.value}`;
    epoch++;
    try {
      const out = await api('score', { game, duo: r.id, placement: v.clear ? null : v.placement, kills: v.clear ? null : v.kills, rev: b ? b.rev : 0 });
      store(r.id, out.score);
      r.base = out.score;
      r.dirty = `${r.p.value}/${r.k.value}` !== sent;
      if (r.dirty && !r.node.contains(document.activeElement)) setTimeout(() => save(r), 0);
    } catch (err) {
      if (err.code === 'conflict') {
        store(r.id, err.data.score);
        r.conflict = err.data.score;
      } else if (err.code && err.code !== 'server_error') {
        r.error = err.message;
      } else r.retry = true; // connection trouble: tried again on the next refresh
    }
    epoch++;
    r.saving = false;
    paint();
  }

  function store(id, s) {
    S.scores = S.scores.filter((x) => !(x.game === game && x.duo_id === id));
    if (s) S.scores.push(s);
  }

  // ---------- drawing ----------

  function paint() {
    if (!S) return;
    const places = new Map();
    rows.forEach((r) => {
      const n = r.p.value === '' ? null : Number(r.p.value);
      if (n) places.set(n, [...(places.get(n) || []), r]);
    });
    // 1st can be shared by one winner per storm circle; other places can't
    const n = circles();
    const dupes = [...places].filter(([p, rs]) => rs.length > (p === 1 ? n : 1));
    let shown = 0;
    let scored = 0;
    const q = search.value.trim().toLowerCase();
    rows.forEach((r) => {
      const v = typed(r);
      if (r.base) scored++;
      r.pts.textContent = v.placement ? `${(PTS[v.placement] || 0) + v.kills} pts` : '–';
      const dupe = dupes.some(([, rs]) => rs.includes(r));
      if (dupe) r.p.setAttribute('aria-invalid', 'true');
      else r.p.removeAttribute('aria-invalid');
      r.p.disabled = r.k.disabled = S.locked;
      const key = r.conflict !== undefined ? `c${r.conflict ? r.conflict.rev : 0}` : '';
      if (!key || r.drawn !== key) {
        r.status.textContent = '';
        r.status.className = 'vm-sc-status';
        const say = (t, cls) => r.status.append(el('span', cls || '', t));
        if (key) {
          r.status.classList.add('is-conflict');
          const c = r.conflict;
          say(c ? `${c.by_name || 'Someone'} saved ${text(c)}.` : 'Someone cleared this score.');
          r.status.append(
            button('vm-btn vm-btn--ghost vm-btn--small', 'Use theirs', () => {
              fill(r, c);
              paint();
            }),
            button('vm-btn vm-btn--small', 'Keep mine', () => {
              r.base = c;
              r.conflict = undefined;
              r.dirty = true;
              save(r);
            }),
          );
        } else if (r.saving) say('Saving…');
        else if (r.error) say(r.error, 'vm-bad');
        else if (r.retry) say('Not saved. Trying again…', 'vm-bad');
        else if (r.dirty && v.wait) say(v.wait, 'vm-sc-warn');
        else if (r.dirty) say('Not saved yet');
        else if (r.base) say(`✓ Saved${r.base.by_name ? ` by ${r.base.by_name}` : ''}`, 'vm-ok');
      }
      r.drawn = key;
      const match = !q || r.find.includes(q);
      // a row being worked on stays visible even once it has a score
      const keep = !missingBox.checked || !r.base || r.dirty || r.conflict !== undefined || r.node.contains(document.activeElement);
      r.node.hidden = !(match && keep);
      if (!r.node.hidden) shown++;
    });
    none.hidden = shown > 0;
    const live = pub();
    state.textContent = `${scored} of ${rows.size} scored · ${live ? 'on the leaderboard' : 'not public yet'}`;
    help.textContent = S.locked
      ? 'Results are final, so scores are locked.'
      : live
        ? "This game is public. Changes show on the leaderboard as soon as they're saved."
        : "Enter each duo's place and total duo kills. Each duo saves by itself. Leave a duo empty if they didn't play.";
    if (n > 1 && !S.locked) {
      help.textContent += ` The storm split into ${n} circles: enter 1 for every circle winner, even if their screen shows a different number. Everyone else gets the place on their end-of-match screen.`;
    }
    warn.textContent = dupes
      .map(([p, rs]) => {
        const names = rs.map((r) => r.name.textContent).join(', ');
        if (p !== 1) return `Same place (#${p}): ${names}.`;
        return n > 1
          ? `${rs.length} duos at #1, but this game is set to ${n} storm circles: ${names}.`
          : `Same place (#1): ${names}. If the storm split, set Storm circles to how many circles there were.`;
      })
      .join(' ');
    if (document.activeElement !== circlesSel) circlesSel.value = String(n);
    circlesSel.disabled = S.locked;
    paintActions(live);
  }

  let actionKey = '';
  function paintActions(live) {
    const key = `${game}|${live}|${confirming}|${S.locked}`;
    if (key === actionKey) return;
    actionKey = key;
    actions.textContent = '';
    if (S.locked) return;
    if (confirming) {
      const left = [...rows.values()].filter((r) => !r.base).length;
      actions.append(
        el('span', '', live ? `Take game ${game} off the leaderboard?` : left ? `${left} duo${left === 1 ? ' has' : 's have'} no score. Publish game ${game} anyway?` : `Publish game ${game}?`),
        button('vm-btn vm-btn--small', live ? 'Yes, unpublish' : 'Yes, publish', () => publish(!live)),
        button('vm-linkbtn', 'Cancel', () => {
          confirming = false;
          paint();
        }),
      );
    } else {
      actions.append(
        button(live ? 'vm-linkbtn' : 'vm-btn', live ? `Unpublish game ${game}` : `Publish game ${game}`, async () => {
          if (!live && !(await settled())) return;
          confirming = true;
          paint();
        }),
      );
    }
  }

  // Saves everything that can be saved. False (with a message) if a row needs attention.
  async function settled() {
    await Promise.all([...rows.values()].map((r) => save(r)));
    if (![...rows.values()].some((r) => r.dirty || r.saving || r.conflict !== undefined)) return true;
    search.value = '';
    missingBox.checked = false;
    paint();
    warn.textContent = 'Some scores on this game still need attention. Look for rows that aren’t saved.';
    const bad = [...rows.values()].find((r) => r.dirty || r.conflict !== undefined);
    if (bad) bad.node.scrollIntoView({ block: 'center' });
    return false;
  }

  async function publish(on) {
    confirming = false;
    try {
      await api('publish', { game, publish: on });
      await refresh();
    } catch (err) {
      paint();
      warn.textContent = err.message;
    }
  }

  function drawGames() {
    if (circlesSel.options.length !== S.maxCircles) {
      circlesSel.textContent = '';
      for (let i = 1; i <= S.maxCircles; i++) {
        const o = el('option', '', i === 1 ? '1 (normal)' : String(i));
        o.value = String(i);
        circlesSel.append(o);
      }
    }
    const want = Array.from({ length: S.gameCount }, (_, i) => {
      const g = i + 1;
      const p = S.games.some((x) => x.game === g && x.published);
      const draft = S.scores.some((x) => x.game === g);
      const info = S.games.find((x) => x.game === g);
      const split = info && info.circles > 1 ? ` · ${info.circles} circles` : '';
      return `Game ${g}${split}${p ? ' · public' : draft ? ' · draft' : ''}`;
    });
    if (sel.options.length !== want.length) {
      sel.textContent = '';
      want.forEach((t, i) => {
        const o = el('option', '', t);
        o.value = String(i + 1);
        sel.append(o);
      });
    }
    want.forEach((t, i) => {
      if (sel.options[i].textContent !== t) sel.options[i].textContent = t;
    });
    if (!game) {
      game = want.findIndex((t) => !t.endsWith('public')) + 1 || 1;
      sel.value = String(game);
    }
  }

  function sync() {
    drawGames();
    const ids = new Set(S.duos.map((d) => d.id));
    rows.forEach((r, id) => {
      if (ids.has(id)) return;
      clearTimeout(r.typing);
      r.node.remove();
      rows.delete(id);
    });
    S.duos.forEach((d, i) => {
      const fresh = !rows.has(d.id);
      const r = rows.get(d.id) || makeRow(d);
      r.name.textContent = d.name;
      r.who.textContent = `${d.p1_epic} + ${d.p2_epic}`;
      r.find = `${d.name} ${d.p1_epic} ${d.p2_epic}`.toLowerCase();
      [r.p, 'place', r.k, 'kills'].forEach((x, n, a) => n % 2 === 0 && x.setAttribute('aria-label', `${d.name} ${a[n + 1]}`));
      // only move rows that are out of place, so typing isn't interrupted
      if (list.children[i] !== r.node) list.insertBefore(r.node, list.children[i] || null);
      const s = serverScore(d.id);
      if (fresh) fill(r, s);
      else if (!r.dirty && !r.saving && r.conflict === undefined) {
        if ((s ? s.rev : 0) !== (r.base ? r.base.rev : 0)) fill(r, s);
      } else if (r.dirty && r.retry) save(r);
    });
    hist.textContent = '';
    S.log.forEach((l) => {
      const li = el('li');
      li.append(el('span', '', `${l.actor}: ${l.text}`), el('small', '', new Date(l.at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' })));
      hist.append(li);
    });
    if (!S.log.length) hist.append(el('li', 'vm-small', 'No scores yet.'));
    paint();
  }

  let failed = false;
  async function refresh() {
    const at = epoch;
    try {
      const data = await api('scorestate');
      failed = false;
      if (at !== epoch) return; // something was saved meanwhile
      S = data;
      sync();
    } catch (err) {
      if (err.code && err.code !== 'server_error') {
        stop();
        warn.textContent = err.message;
      } else if (!failed) {
        failed = true;
        warn.textContent = 'Connection lost. Trying again…';
      }
    }
  }

  async function loop() {
    if (!running) return;
    if (!document.hidden) await refresh();
    if (running) timer = setTimeout(loop, POLL_MS);
  }
  function start() {
    if (running) return;
    running = true;
    loop();
  }
  function stop() {
    running = false;
    clearTimeout(timer);
  }

  sel.addEventListener('change', async () => {
    const next = Number(sel.value);
    sel.value = String(game);
    if (!(await settled())) return;
    game = next;
    sel.value = String(next);
    confirming = false;
    rows.forEach((r, id) => fill(r, serverScore(id)));
    paint();
  });
  circlesSel.addEventListener('change', async () => {
    const want = Number(circlesSel.value);
    epoch++;
    try {
      await api('circles', { game, circles: want });
      const g = S.games.find((x) => x.game === game);
      if (g) g.circles = want;
      else S.games.push({ game, published: 0, circles: want });
    } catch (err) {
      circlesSel.value = String(circles());
      warn.textContent = err.message;
      epoch++;
      return;
    }
    epoch++;
    drawGames();
    paint();
  });
  search.addEventListener('input', paint);
  missingBox.addEventListener('change', paint);
  window.addEventListener('beforeunload', (e) => {
    if ([...rows.values()].some((r) => r.dirty || r.saving)) e.preventDefault();
  });

  return { start, stop };
};
