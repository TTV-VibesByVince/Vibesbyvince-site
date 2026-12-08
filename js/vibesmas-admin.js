// VibesByVince — Vibesmas admin (/vibesmas/admin). Only reachable after
// signing in through Cloudflare Access; every API call is checked again on
// the server.

(() => {
  const $ = (id) => document.getElementById(id);
  const API = '/api/vibesmas/admin';
  let S = null;
  let filter = 'pending';

  const ERRORS = {
    started: "The tournament has started, so players can't be removed. No substitutes once it starts.",
    epic_required: 'Both players need an Epic name (3 to 16 characters).',
    twitch_required: 'The player marked as streaming needs a Twitch name.',
    twitch_invalid: "A Twitch name doesn't look right. Use just the name, like vibesbyvince.",
    twitch_not_found: "One of the Twitch names isn't a real channel. Check the spelling.",
    discord_invalid: "A Discord name doesn't look right.",
    discord_required: 'At least one player needs a Discord name.',
    same_player: 'Player 1 and Player 2 need to be different people.',
    player_looking: 'That player is signed up as a free agent. Remove them from Free agents first.',
    pick_two: 'Tick exactly two players to pair.',
    name_required: 'Give the duo a name.',
    no_streamer: "Neither player will stream. Every duo needs at least one streamer, so pair one of them with someone who'll stream.",
    player_taken: 'One of these players is already in another duo.',
    name_taken: 'Another duo already has that name.',
    not_signed_in: 'Your login expired. Reload the page to sign in again.',
    not_allowed: "This account isn't allowed to use the Vibesmas admin.",
    admin_not_configured: "The admin login isn't set up yet (ACCESS_TEAM_DOMAIN, ACCESS_AUD and ADMIN_EMAIL secrets).",
    db_not_configured: 'The database isn’t connected (D1 binding "DB").',
    bad_origin: 'That request was blocked. Reload the page and try again.',
    full: 'All 40 spots are taken. Remove or decline a duo first.',
    duplicate_placement: 'Two duos have the same place. Fix it before publishing.',
    too_many_winners: 'More duos are in 1st than this game has storm circles. Fix the places or change Storm circles.',
    bad_circles: 'Storm circles must be 1 to 4.',
    no_scores: "This game doesn't have any scores yet.",
    duo_gone: "This duo isn't approved anymore.",
    mod_name: "Enter the mod's name (24 characters at most).",
    mod_taken: 'That mod already has a code. Remove it first to make a new one.',
    too_many_mods: 'You can have 10 mods at most.',
    bad_placement: 'Placements must be whole numbers from 1 to 100.',
    bad_kills: 'Kills must be whole numbers from 0 to 99.',
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };

  async function api(path, body) {
    const res = await fetch(`${API}/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    let data = null;
    try {
      data = await res.json();
    } catch {}
    if (!res.ok) {
      const err = new Error(ERRORS[data && data.error] || (data && data.message) || `Error ${res.status}`);
      err.code = data && data.error;
      err.data = data;
      throw err;
    }
    return data;
  }

  let flashTimer;
  function flash(text) {
    $('error').hidden = true;
    $('flash').textContent = text;
    $('flash').hidden = false;
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => ($('flash').hidden = true), 4000);
  }
  function fail(err) {
    $('flash').hidden = true;
    $('error').textContent = err.message;
    $('error').hidden = false;
  }

  function when(iso) {
    try {
      return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    } catch {
      return iso;
    }
  }

  const scores = window.vibesmasScores($('pane-scores'), api);

  // ---------- tabs ----------

  document.querySelectorAll('[data-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
      ['approvals', 'agents', 'scores', 'results', 'mods'].forEach((t) => ($(`pane-${t}`).hidden = t !== b.dataset.tab));
      if (b.dataset.tab === 'scores') scores.start();
      if (b.dataset.tab === 'mods') loadMods();
    }),
  );
  document.querySelectorAll('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      filter = b.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach((x) => {
        x.setAttribute('aria-pressed', String(x === b));
        x.setAttribute('aria-selected', String(x === b));
      });
      renderDuos();
    }),
  );
  document.querySelector('[data-filter="pending"]').setAttribute('aria-selected', 'true');

  // ---------- approvals ----------

  const BADGE = { pending: ['Waiting', 'vm-badge--pending'], approved: ['Approved', 'vm-badge--approved'], declined: ['Declined', 'vm-badge--declined'] };

  function playersTable(d) {
    const wrap = el('div');
    wrap.style.overflowX = 'auto';
    const t = el('table', 'vm-mini');
    const head = el('tr');
    ['Player', 'Epic', 'Twitch', 'Discord', ''].forEach((h) => head.append(el('th', '', h)));
    const thead = el('thead');
    thead.append(head);
    const tbody = el('tbody');
    [1, 2].forEach((n) => {
      const p = d[`p${n}`];
      const tr = el('tr');
      tr.append(el('td', '', `Player ${n}`), el('td', '', p.epic));
      const tw = el('td');
      if (p.twitch) {
        const a = el('a', '', p.twitch);
        a.href = `https://twitch.tv/${encodeURIComponent(p.twitch)}`;
        a.target = '_blank';
        a.rel = 'noopener';
        tw.append(a);
      } else tw.append(el('span', 'vm-small', 'none'));
      const dc = el('td');
      dc.append(p.discord ? p.discord : el('span', 'vm-small', 'none'));
      const streams = d.streams === 'both' || d.streams === `p${n}`;
      const tags = [];
      if (streams) tags.push('streams');
      const contact = p.discord && (n === 1 || !d.p1.discord);
      if (contact) tags.push('Discord contact');
      tr.append(tw, dc, el('td', 'vm-ok', tags.join(' · ')));
      tbody.append(tr);
    });
    t.append(thead, tbody);
    wrap.append(t);
    return wrap;
  }

  function act(d, action, note) {
    return async () => {
      try {
        await api('duo', { id: d.id, action, note });
        flash(
          { approve: `${d.name} approved.`, decline: `${d.name} declined.`, pending: `${d.name} moved back to waiting.`, delete: `${d.name} removed.`, checkin: `${d.name} checked in.`, uncheckin: `${d.name}'s check-in undone.` }[action],
        );
        await load();
      } catch (err) {
        fail(err);
      }
    };
  }

  function duoCard(d) {
    const card = el('article', `vm-card${d.status === 'pending' ? ' vm-card--waiting' : ''}`);
    const head = el('div', 'vm-card__head');
    const left = el('div');
    left.append(el('b', '', d.name), el('small', '', `Signed up ${when(d.createdAt)}${d.updatedAt !== d.createdAt ? ` · edited ${when(d.updatedAt)}` : ''}`));
    const [label, cls] = BADGE[d.status] || BADGE.pending;
    head.append(left, el('span', `vm-badge ${cls}`, label));
    card.append(head, playersTable(d));
    if (d.note) card.append(el('p', 'vm-small', `Note: ${d.note}`));

    const row = el('div', 'vm-row');
    if (d.status !== 'approved') {
      const ok = el('button', 'vm-btn vm-btn--small', 'Approve');
      ok.type = 'button';
      const no = el('button', 'vm-btn vm-btn--danger vm-btn--small', d.status === 'declined' ? 'Update note' : 'Decline');
      no.type = 'button';
      const note = el('input', 'vm-input');
      note.placeholder = 'Optional note, shown on their status page';
      note.maxLength = 300;
      note.setAttribute('aria-label', `Note to ${d.name}`);
      note.value = d.note || '';
      ok.addEventListener('click', () => act(d, 'approve', note.value)());
      no.addEventListener('click', () => act(d, 'decline', note.value)());
      row.append(ok, no, note);
    } else {
      const ci = el('button', d.checkedInAt ? 'vm-linkbtn' : 'vm-btn vm-btn--ghost vm-btn--small', d.checkedInAt ? 'Undo check-in' : 'Mark checked in');
      ci.type = 'button';
      ci.addEventListener('click', act(d, d.checkedInAt ? 'uncheckin' : 'checkin'));
      row.append(el('span', d.checkedInAt ? 'vm-ok' : 'vm-small', d.checkedInAt ? `Checked in ${when(d.checkedInAt)}` : 'Not checked in'), ci);
      const back = el('button', 'vm-linkbtn', 'Move back to waiting');
      back.type = 'button';
      back.addEventListener('click', act(d, 'pending'));
      row.append(back);
    }
    card.append(row);

    // edit / remove a player / delete team
    const tools = el('div', 'vm-row');
    const confirmArea = el('div', 'vm-row');
    confirmArea.hidden = true;
    const btn = (text, cls, fn) => {
      const b = el('button', cls, text);
      b.type = 'button';
      b.addEventListener('click', fn);
      tools.append(b);
      return b;
    };
    const ask = (text, yesText, action, extra) => {
      tools.hidden = true;
      confirmArea.textContent = '';
      const yes = el('button', 'vm-btn vm-btn--danger vm-btn--small', yesText);
      yes.type = 'button';
      yes.addEventListener('click', async () => {
        try {
          await api('duo', { id: d.id, action, ...extra });
          flash(action === 'delete' ? `${d.name} deleted.` : `${extra.name} removed. ${extra.kept} is back in Free agents.`);
          await load();
        } catch (err) {
          fail(err);
        }
      });
      const keep = el('button', 'vm-linkbtn', 'Cancel');
      keep.type = 'button';
      keep.addEventListener('click', () => {
        confirmArea.hidden = true;
        tools.hidden = false;
      });
      confirmArea.append(el('span', 'vm-small', text), yes, keep);
      confirmArea.hidden = false;
    };
    btn('Edit team', 'vm-linkbtn', () => {
      card.replaceWith(editCard(d));
    });
    if (!started()) {
      [1, 2].forEach((n) => {
        const out = d[`p${n}`];
        const stay = d[`p${n === 1 ? 2 : 1}`];
        btn(`Remove ${out.twitch || out.epic}`, 'vm-linkbtn', () =>
          ask(
            `Take ${out.twitch || out.epic} off ${d.name}? The team is split up and ${stay.twitch || stay.epic} goes to Free agents to be paired again.`,
            `Yes, remove ${out.twitch || out.epic}`,
            'remove_player',
            { player: n, name: out.twitch || out.epic, kept: stay.twitch || stay.epic },
          ),
        );
      });
    }
    btn('Delete team', 'vm-linkbtn vm-bad', () =>
      ask(`Delete ${d.name} completely, with its scores? This can't be undone.`, `Yes, delete ${d.name}`, 'delete', {}),
    );
    card.append(tools, confirmArea);
    return card;
  }

  function started() {
    return Date.now() >= Date.parse(S.start);
  }

  // Inline form for changing a team's name, players and streamer. With no
  // team (d = null) it adds a new one.
  function editCard(d, done) {
    const adding = !d;
    d = d || { name: '', streams: 'p1', p1: {}, p2: {} };
    const card = el('article', 'vm-card');
    card.append(el('b', '', adding ? 'Add a team' : `Edit ${d.name}`));
    if (adding) card.append(el('p', 'vm-small', "It's approved straight away. Afterwards you get the team's status link to send them, so they can check in."));
    const form = el('form', 'vm-form');
    form.style.gap = '16px';
    form.noValidate = true;
    const input = (label, name, value, max) => {
      const l = el('label', 'vm-field', label);
      const i = el('input', 'vm-input');
      i.name = name;
      i.value = value || '';
      i.maxLength = max;
      i.autocomplete = 'off';
      l.append(i);
      return l;
    };
    form.append(input('Duo name', 'name', d.name, 32));
    const streams = el('label', 'vm-field', "Who's streaming");
    const sel = el('select', 'vm-select');
    sel.name = 'streams';
    [['p1', 'Player 1'], ['p2', 'Player 2'], ['both', 'Both']].forEach(([v, t]) => {
      const o = el('option', '', t);
      o.value = v;
      sel.append(o);
    });
    sel.value = d.streams;
    streams.append(sel);
    form.append(streams);
    [1, 2].forEach((n) => {
      const fs = el('fieldset', 'vm-fieldset');
      fs.append(el('legend', '', `Player ${n}`));
      const p = d[`p${n}`];
      fs.append(input('Epic name', `p${n}-epic`, p.epic, 16), input('Twitch name', `p${n}-twitch`, p.twitch, 25), input('Discord name', `p${n}-discord`, p.discord, 32));
      form.append(fs);
    });
    const err = el('p', 'vm-flash vm-flash--warn');
    err.hidden = true;
    const row = el('div', 'vm-row');
    const save = el('button', 'vm-btn vm-btn--small', adding ? 'Add team' : 'Save changes');
    save.type = 'submit';
    const cancel = el('button', 'vm-linkbtn', 'Cancel');
    cancel.type = 'button';
    cancel.addEventListener('click', () => (adding ? done() : card.replaceWith(duoCard(d))));
    row.append(save, cancel);
    form.append(err, row);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = (n) => form.elements[n].value.trim();
      const duo = {
        name: v('name'),
        streams: v('streams'),
        p1: { epic: v('p1-epic'), twitch: v('p1-twitch'), discord: v('p1-discord') },
        p2: { epic: v('p2-epic'), twitch: v('p2-twitch'), discord: v('p2-discord') },
      };
      try {
        if (adding) {
          const out = await api('add', { duo });
          done(out);
          flash(`${out.name} added and approved.`);
        } else {
          await api('duo', { id: d.id, action: 'edit', duo });
          flash(`${duo.name} saved.`);
        }
        await load();
      } catch (e2) {
        err.textContent = e2.message;
        err.hidden = false;
      }
    });
    card.append(form);
    return card;
  }

  // ---------- add a team ----------

  function closeAdd(out) {
    const box = $('add-team');
    box.textContent = '';
    $('add-btn').hidden = false;
    if (!out) return;
    // show the new team's status link once, to send to them (kept until
    // Done, even if another team is started)
    const link = `${location.origin}/vibesmas/signup#k=${out.token}`;
    const card = el('div', 'vm-card');
    card.append(
      el('b', '', `${out.name} is in.`),
      el('p', 'vm-small', "Send them this status link privately. It's where they check in on tournament day. It's only shown this once."),
    );
    const code = el('p', 'vm-mod-code vm-link-once', link);
    const row = el('div', 'vm-row');
    const copy = el('button', 'vm-btn vm-btn--small', 'Copy link');
    copy.type = 'button';
    copy.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(link);
        flash('Status link copied.');
      } catch {
        fail(new Error("Couldn't copy. Select the link and copy it yourself."));
      }
    });
    const ok = el('button', 'vm-linkbtn', 'Done');
    ok.type = 'button';
    ok.addEventListener('click', () => card.remove());
    row.append(copy, ok);
    card.append(code, row);
    $('add-links').prepend(card);
  }

  $('add-btn').addEventListener('click', () => {
    $('add-btn').hidden = true;
    const box = $('add-team');
    box.textContent = '';
    box.append(editCard(null, closeAdd));
    box.querySelector('input').focus();
  });

  // ---------- free agents ----------

  let picked = [];

  function renderAgents() {
    const agents = S.freeAgents || [];
    picked = picked.filter((id) => agents.some((a) => a.id === id));
    const list = $('agent-list');
    list.textContent = '';
    agents.forEach((a) => {
      const card = el('article', 'vm-card');
      const head = el('div', 'vm-card__head');
      const pick = el('label', 'vm-check');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = picked.includes(a.id);
      box.addEventListener('change', () => {
        if (box.checked) {
          picked.push(a.id);
          if (picked.length > 2) picked.shift();
        } else picked = picked.filter((id) => id !== a.id);
        renderAgents();
      });
      const who = el('span');
      who.append(el('b', '', a.epic), el('small', '', `Signed up ${when(a.createdAt)}`));
      pick.append(box, who);
      head.append(pick, el('span', a.streams ? 'vm-badge vm-badge--approved' : 'vm-badge vm-badge--pending', a.streams ? 'Will stream' : "Won't stream"));
      card.append(head);
      const facts = [a.twitch ? `Twitch: ${a.twitch}` : 'No Twitch', `Discord: ${a.discord}`];
      card.append(el('p', 'vm-small', facts.join(' · ')));
      if (a.note) card.append(el('p', '', `“${a.note}”`));
      const row = el('div', 'vm-row');
      const del = el('button', 'vm-linkbtn', 'Remove');
      del.type = 'button';
      del.addEventListener('click', async () => {
        try {
          await api('solo', { id: a.id, action: 'delete' });
          flash(`${a.epic} removed from the free agents.`);
          await load();
        } catch (err) {
          fail(err);
        }
      });
      row.append(del);
      card.append(row);
      list.append(card);
    });
    $('agent-empty').hidden = agents.length > 0;
    $('tab-agents').textContent = agents.length ? `Free agents (${agents.length})` : 'Free agents';

    const chosen = picked.map((id) => agents.find((a) => a.id === id));
    $('pair-picked').textContent = chosen.length ? `Picked: ${chosen.map((a) => a.epic).join(' + ')}` : 'Tick two players to pair them.';
    const noStreamer = chosen.length === 2 && !chosen.some((a) => a.streams && a.twitch);
    $('pair-warn').hidden = !noStreamer;
    $('pair-warn').textContent = noStreamer ? "Neither of these two will stream. Every duo needs a streamer." : '';
    $('pair-btn').disabled = chosen.length !== 2 || noStreamer;
  }

  $('pair-btn').addEventListener('click', async () => {
    try {
      await api('pair', { ids: picked, name: $('pair-name').value });
      flash(`Paired as ${$('pair-name').value.trim()}. They're on the roster now.`);
      picked = [];
      $('pair-name').value = '';
      await load();
    } catch (err) {
      fail(err);
    }
  });

  function renderDuos() {
    const list = $('duo-list');
    list.textContent = '';
    const shown = S.duos.filter((d) =>
      filter === 'all' ? true : filter === 'notin' ? d.status === 'approved' && !d.checkedInAt : d.status === filter,
    );
    shown.forEach((d) => list.append(duoCard(d)));
    const empty = $('duo-empty');
    empty.hidden = shown.length > 0;
    empty.textContent = { pending: 'Nobody is waiting. All caught up.', approved: 'No approved duos yet.', declined: 'No declined duos.', notin: 'Every approved duo is checked in.', all: 'No sign-ups yet.' }[filter];

    const n = (s) => S.duos.filter((d) => d.status === s).length;
    const checked = S.duos.filter((d) => d.status === 'approved' && d.checkedInAt).length;
    $('counts').textContent = `${n('pending')} waiting · ${n('approved')} of ${S.maxDuos} approved · ${checked} of ${n('approved')} checked in · ${S.regOpen ? 'sign-ups close Dec 5, 11:59 PM MST' : 'sign-ups closed'}`;
    $('tab-approvals').textContent = n('pending') ? `Approvals (${n('pending')})` : 'Approvals';
  }

  // ---------- mods ----------

  let newCode = '';
  function showCode(name, code) {
    newCode = code || '';
    $('mod-new').hidden = !code;
    $('mod-new-text').textContent = code ? `${name}'s code:` : '';
    $('mod-code').textContent = newCode;
  }

  async function loadMods() {
    try {
      const { mods } = await api('mods');
      const list = $('mod-list');
      list.textContent = '';
      mods.forEach((m) => {
        const card = el('article', 'vm-card');
        const row = el('div', 'vm-row');
        row.style.justifyContent = 'space-between';
        const who = el('div');
        who.append(el('b', '', m.name), el('div', 'vm-small', m.last_login_at ? `Last logged in ${when(m.last_login_at)}` : "Hasn't logged in yet"));
        const del = el('button', 'vm-linkbtn vm-bad', 'Remove');
        del.type = 'button';
        del.addEventListener('click', async () => {
          if (del.textContent === 'Remove') {
            del.textContent = `Yes, remove ${m.name}`;
            setTimeout(() => (del.textContent = 'Remove'), 5000);
            return;
          }
          try {
            await api('mods', { action: 'remove', id: m.id });
            showCode();
            flash(`${m.name}'s code no longer works.`);
            await loadMods();
            load();
          } catch (err) {
            fail(err);
          }
        });
        row.append(who, del);
        card.append(row);
        list.append(card);
      });
      $('mod-empty').hidden = mods.length > 0;
    } catch (err) {
      fail(err);
    }
  }

  $('mod-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const out = await api('mods', { action: 'add', name: $('mod-name').value });
      $('mod-name').value = '';
      showCode(out.name, out.code);
      await loadMods();
      load();
    } catch (err) {
      fail(err);
    }
  });
  async function copy(text, done) {
    try {
      await navigator.clipboard.writeText(text);
      flash(done);
    } catch {
      fail(new Error("Couldn't copy. Select the code and copy it yourself."));
    }
  }
  $('mod-copy-link').addEventListener('click', () => copy(`${location.origin}/vibesmas/mod#code=${newCode}`, 'Login link copied.'));
  $('mod-copy-code').addEventListener('click', () => copy(newCode, 'Code copied.'));

  // ---------- results ----------

  async function setting(body, msg) {
    try {
      await api('settings', body);
      flash(msg);
      await load();
    } catch (err) {
      fail(err);
    }
  }

  document.querySelectorAll('[data-phase]').forEach((b) =>
    b.addEventListener('click', () => {
      const labels = { signups: 'Status: before the tournament.', live: 'Status: live.', review: 'The 24-hour review window has started.', final: 'Results are marked final.' };
      setting({ phase: b.dataset.phase }, labels[b.dataset.phase]);
    }),
  );
  $('current-game').addEventListener('change', () => {
    const v = $('current-game').value;
    setting({ currentGame: v ? Number(v) : null }, v ? `Game ${v} marked as in progress.` : 'No game in progress.');
  });
  $('outfit-save').addEventListener('click', () => setting({ outfitWinner: $('outfit').value }, $('outfit').value ? 'Sweater contest winner saved.' : 'Sweater contest winner cleared.'));

  function renderResults() {
    document.querySelectorAll('[data-phase]').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.phase === S.phase)));
    const sel = $('current-game');
    sel.textContent = '';
    const none = el('option', '', 'None');
    none.value = '';
    sel.append(none);
    for (let g = 1; g <= S.games_total; g++) {
      const o = el('option', '', `Game ${g}`);
      o.value = String(g);
      sel.append(o);
    }
    sel.value = S.currentGame ? String(S.currentGame) : '';
    if (document.activeElement !== $('outfit')) $('outfit').value = S.outfitWinner || '';
  }

  function renderLog() {
    const ol = $('log');
    ol.textContent = '';
    S.log.forEach((l) => {
      const li = el('li');
      li.append(el('span', '', `${l.actor === 'sign-up' ? '' : `${l.actor} `}${l.text}`), el('small', '', when(l.at)));
      ol.append(li);
    });
    if (!S.log.length) ol.append(el('li', 'vm-small', 'Nothing yet.'));
  }

  // ---------- load ----------

  async function load() {
    try {
      const data = await api('state');
      // "games" is the list of scored games; "gameCount" is how many there are in total
      S = { ...data, games: Array.isArray(data.games) ? data.games : [], games_total: data.gameCount || 5 };
      $('signed-in').textContent = data.signedIn === 'local-dev' ? 'Local test mode' : `Signed in as ${data.signedIn}`;
      renderDuos();
      renderAgents();
      renderResults();
      renderLog();
    } catch (err) {
      fail(err);
    }
  }

  load();
})();
