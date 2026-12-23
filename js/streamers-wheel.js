// VibesByVince — Streamers Toolbox: Wheel (the tab on /streamers)
//
// A spin-the-wheel picker. The list lives only in this page (nothing is
// sent or saved, unless "Show on stream" is on: streamers-stage.js). The winner is picked first with crypto.getRandomValues,
// then the wheel is spun so it lands on that slice, so every option has
// exactly the same chance whatever the animation does.

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('wh-canvas');
  if (!canvas) return;

  const { randomBelow, cleanName, readList, bindUpload } = window.ToolboxList; // streamers-list.js
  const { TAU, SPIN_MS, colorFor, drawWheel, spinWheel } = window.ToolboxShow; // streamers-show.js
  const stage = window.ToolboxStage; // streamers-stage.js

  const MAX_OPTIONS = 200;
  const MAX_LEN = 40;

  let options = ['Fortnite', 'Horror game', "Chat's pick", 'Just Chatting', 'Something new', 'Minecraft'];
  let rotation = 0; // radians, clockwise
  let spinning = false;
  let starter = true; // still the example list: an upload replaces it

  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function draw() {
    $('wh-thin').hidden = drawWheel(canvas, options, rotation);
  }

  /* ---------- list ---------- */

  function renderList() {
    const list = $('wh-list');
    list.textContent = '';
    options.forEach((text, i) => {
      const li = document.createElement('li');
      li.className = 'wh__item';
      const dot = document.createElement('span');
      dot.className = 'wh__dot';
      dot.style.background = colorFor(i, options.length).bg;
      const name = document.createElement('span');
      name.className = 'wh__name';
      name.textContent = text;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'wh__del';
      del.setAttribute('aria-label', `Remove ${text}`);
      del.textContent = '×';
      del.addEventListener('click', () => {
        if (spinning) return;
        options.splice(i, 1);
        changed();
        $('wh-input').focus();
      });
      li.append(dot, name, del);
      list.appendChild(li);
    });
    const n = options.length;
    $('wh-count').textContent = n === 1 ? '1 option' : `${n} options`;
    $('wh-spin').disabled = n < 2 || spinning;
    $('wh-hub').disabled = n < 2 || spinning;
    $('wh-clear').disabled = !n || spinning;
    $('wh-shuffle').disabled = n < 2 || spinning;
  }

  function changed() {
    starter = false;
    renderList();
    draw();
    stage.changed('wheel');
  }

  function say(text, ok = false) {
    const msg = $('wh-msg');
    msg.textContent = text;
    msg.classList.toggle('fld-msg--ok', ok);
  }

  const clean = (s) => cleanName(s, MAX_LEN);

  // adds names to the list; returns how many fitted
  function addItems(items) {
    const parts = items.map(clean).filter(Boolean);
    let added = 0;
    for (const p of parts) {
      if (options.length >= MAX_OPTIONS) break;
      options.push(p);
      added++;
    }
    say(added < parts.length ? `The wheel holds up to ${MAX_OPTIONS} options, so ${parts.length - added} didn't fit.` : '');
    if (added) changed();
    return added;
  }

  const addText = (raw) => addItems(raw.split(/[\n,]/));

  /* ---------- uploading a list ---------- */

  async function loadFile(file) {
    if (spinning || !file) return;
    let items;
    try {
      items = await readList(file, MAX_LEN);
    } catch (err) {
      return say(err.message);
    }
    if (spinning) return; // a spin started while the file was loading
    if (starter) options = [];
    const before = options.length;
    const added = addItems(items);
    if (!added) return;
    $('wh-result').hidden = true;
    if (added === items.length) say(`Added ${added} option${added === 1 ? '' : 's'} from ${file.name}.`, true);
    else if (!before) say(`Added the first ${added} of ${items.length} from ${file.name}. The wheel holds up to ${MAX_OPTIONS}.`);
  }

  bindUpload($('wh-file'), $('wh-drop'), loadFile);

  $('wh-add').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('wh-input');
    if (spinning) return;
    if (addText(input.value)) input.value = '';
    input.focus();
  });

  $('wh-input').addEventListener('paste', (e) => {
    const text = (e.clipboardData || window.clipboardData).getData('text');
    if (!/[\n,]/.test(text) || spinning) return;
    e.preventDefault();
    addText(text);
  });

  $('wh-shuffle').addEventListener('click', () => {
    for (let i = options.length - 1; i > 0; i--) {
      const j = randomBelow(i + 1);
      [options[i], options[j]] = [options[j], options[i]];
    }
    changed();
  });

  $('wh-clear').addEventListener('click', () => {
    options = [];
    $('wh-result').hidden = true;
    changed();
    $('wh-input').focus();
  });

  /* ---------- spinning ---------- */

  // the pointer is on the right (angle 0); returns the slice under it
  function sliceAtPointer() {
    const seg = TAU / options.length;
    const a = (((-rotation) % TAU) + TAU) % TAU;
    return Math.min(options.length - 1, Math.floor(a / seg));
  }

  function spin() {
    if (spinning || options.length < 2) return;
    spinning = true;
    renderList();
    $('wh-result').hidden = true;
    canvas.closest('.wh__wheel').classList.remove('is-won');

    const n = options.length;
    const seg = TAU / n;
    const winner = randomBelow(n);
    const offset = 0.15 + (randomBelow(1000) / 1000) * 0.7; // not on a line
    const target = -(winner + offset) * seg;
    stage.play('wheel', { options, from: rotation, target, name: options[winner] });
    const move = reduced() ? { turns: 1, ms: 600 } : { turns: 6, ms: SPIN_MS };
    spinWheel({ from: rotation, target, ...move }, (r) => { rotation = r; draw(); }, (end) => {
      rotation = end;
      finish(sliceAtPointer());
    });
  }

  function finish(i) {
    const name = options[i];
    $('wh-winner').textContent = name;
    $('wh-result').hidden = false;
    canvas.closest('.wh__wheel').classList.add('is-won');
    spinning = false;
    if ($('wh-remove').checked) {
      options.splice(i, 1);
      changed();
    } else {
      renderList();
      draw();
      stage.changed('wheel');
    }
  }

  $('wh-spin').addEventListener('click', spin);
  $('wh-hub').addEventListener('click', spin);

  // redraw when the wheel changes size or the fonts arrive
  new ResizeObserver(draw).observe(canvas);
  document.fonts.load('700 20px Rajdhani').then(draw, () => {});
  renderList();
  draw();
  stage.register('wheel', () => ({ options, rotation }));
})();
