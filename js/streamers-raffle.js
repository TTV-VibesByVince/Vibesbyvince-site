// VibesByVince — Streamers Toolbox: Raffle (the tab on /streamers)
//
// Draws giveaway winners from a list of up to 10,000 names. The winner is
// picked first with crypto.getRandomValues, then the names roll past and
// stop on it, so the animation never affects the odds. Nothing is sent or
// saved, unless "Show on stream" is on: then the names that roll past are
// sent to the browser source (streamers-stage.js).

(() => {
  const $ = (id) => document.getElementById(id);
  const box = $('rf-names');
  if (!box) return;
  const { randomBelow, cleanName, readList, bindUpload } = window.ToolboxList; // streamers-list.js
  const { makeReel, makeConfetti } = window.ToolboxShow; // streamers-show.js
  const stage = window.ToolboxStage; // streamers-stage.js

  const MAX_ENTRIES = 10000;
  const MAX_LEN = 60;
  const ROLL_NAMES = 48; // names that roll past before the winner

  let winners = [];
  let drawing = false;
  let idleText = '';

  const reel = makeReel($('rf-reel'));
  const confetti = makeConfetti($('rf-confetti'));

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  const key = (name) => name.toLowerCase();

  function say(text, ok = false) {
    const msg = $('rf-msg');
    msg.textContent = text;
    msg.classList.toggle('fld-msg--ok', ok);
  }

  /* ---------- entrants ---------- */

  // One name per line, or separated by commas. A line in "quotes" is one
  // name even if it has a comma in it (uploads use this).
  function parseNames() {
    const out = [];
    for (const line of box.value.split('\n')) {
      const t = line.trim();
      const parts = /^".*"$/.test(t) && !t.includes('",') ? [t.slice(1, -1)] : t.split(',');
      for (const p of parts) {
        const name = cleanName(p, MAX_LEN);
        if (name) out.push(name);
      }
    }
    return out;
  }

  function entrants() {
    const all = parseNames();
    let list = all;
    if ($('rf-once').checked) {
      const seen = new Set();
      list = all.filter((n) => !seen.has(key(n)) && seen.add(key(n)));
    }
    const repeats = all.length - list.length;
    const over = Math.max(0, list.length - MAX_ENTRIES);
    list = list.slice(0, MAX_ENTRIES);
    let pool = list;
    if ($('rf-remove').checked && winners.length) {
      const won = new Set(winners.map(key));
      pool = list.filter((n) => !won.has(key(n)));
    }
    return { list, pool, repeats, over };
  }

  function refresh() {
    const { list, pool, repeats, over } = entrants();
    const bits = [plural(list.length, $('rf-once').checked ? 'entrant' : 'ticket')];
    if (repeats) bits.push(`${plural(repeats, 'repeat')} ignored`);
    if (pool.length !== list.length) bits.push(`${pool.length.toLocaleString('en-US')} left to draw`);
    $('rf-count').textContent = bits.join(' · ');
    $('rf-over').hidden = !over;
    $('rf-over').textContent = over
      ? `The raffle holds up to ${MAX_ENTRIES.toLocaleString('en-US')}. The last ${over.toLocaleString('en-US')} on the list won't be in the draw.`
      : '';

    box.readOnly = drawing;
    for (const id of ['rf-once', 'rf-remove', 'rf-file']) $(id).disabled = drawing;
    $('rf-clear').disabled = drawing || !box.value;
    $('rf-reset').disabled = drawing;
    $('rf-draw').disabled = drawing || !pool.length;
    $('rf-draw').textContent = drawing ? 'Drawing…' : winners.length ? 'Draw another' : 'Draw a winner';
    idleText = list.length ? 'Ready to draw' : 'Add some names';
    if (!drawing && !winners.length) reel.idle(idleText);
    if (!drawing && winners.length && list.length && !pool.length) say('Everyone on the list has won. Add more names or start over.');
    if (!drawing) stage.changed('raffle');
  }

  box.addEventListener('input', () => {
    say('');
    refresh();
  });
  $('rf-once').addEventListener('change', refresh);
  $('rf-remove').addEventListener('change', () => {
    say('');
    refresh();
  });

  $('rf-clear').addEventListener('click', () => {
    box.value = '';
    say('');
    refresh();
    box.focus();
  });

  async function loadFile(file) {
    if (drawing) return;
    let items;
    try {
      items = await readList(file, MAX_LEN);
    } catch (err) {
      return say(err.message);
    }
    if (drawing) return; // a draw started while the file was loading
    const lines = items.map((n) => (n.includes(',') ? `"${n}"` : n));
    const before = box.value.replace(/\s+$/, '');
    box.value = (before ? before + '\n' : '') + lines.join('\n');
    say(`Added ${plural(items.length, 'name')} from ${file.name}.`, true);
    refresh();
  }
  bindUpload($('rf-file'), $('rf-drop'), loadFile);

  /* ---------- the draw ---------- */

  function draw() {
    if (drawing) return;
    const { pool } = entrants();
    if (!pool.length) return;
    drawing = true;
    say('');
    confetti.stop();
    $('rf-live').textContent = '';

    const winner = pool[randomBelow(pool.length)];

    // names to roll past; the winner is always at the same spot
    const rows = [];
    for (let i = 0; i < ROLL_NAMES + 3; i++) {
      let name = pool[randomBelow(pool.length)];
      // try not to show the same name twice in a row
      for (let tries = 0; tries < 5 && name === rows[i - 1]; tries++) name = pool[randomBelow(pool.length)];
      rows.push(name);
    }
    rows[ROLL_NAMES + 1] = winner;
    stage.play('raffle', { rows });
    refresh();
    reel.roll(rows, reduced(), () => finish(winner));
  }

  function finish(winner) {
    drawing = false;
    winners.push(winner);
    $('rf-live').textContent = `Winner ${winners.length}: ${winner}`;
    renderWinners();
    refresh();
    if (!reduced()) confetti.start();
  }

  $('rf-draw').addEventListener('click', draw);

  /* ---------- winners ---------- */

  function renderWinners() {
    $('rf-won').hidden = !winners.length;
    $('rf-winners').replaceChildren(
      ...winners.map((name) => {
        const li = document.createElement('li');
        li.textContent = name;
        return li;
      })
    );
    const list = $('rf-winners');
    list.scrollTop = list.scrollHeight;
  }

  $('rf-copy').addEventListener('click', async () => {
    const text = winners.map((n, i) => `${i + 1}. ${n}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
      say('Winners copied.', true);
    } catch {
      say("Your browser blocked copying. Select the winners' names and copy them instead.");
    }
  });

  $('rf-reset').addEventListener('click', () => {
    if (drawing) return;
    winners = [];
    say('');
    confetti.stop();
    $('rf-live').textContent = '';
    renderWinners();
    refresh();
    $('rf-draw').focus();
  });

  refresh();
  stage.register('raffle', () => ({ text: idleText, winner: winners[winners.length - 1] || '' }));
})();
