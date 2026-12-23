// VibesByVince — Streamers Toolbox: QR Code (the tab on /streamers)
//
// Draws a link as a QR code on a canvas. The code itself is worked out by
// our own copy of Project Nayuki's encoder (assets/vendor/qrcodegen), so
// the link is never sent to anyone.

(() => {
  const $ = (id) => document.getElementById(id);
  const canvas = $('qr-canvas');
  if (!canvas) return;

  const SIZE = 1200; // pixels, big enough to print
  const QUIET = 4; // empty squares around the code, needed by scanners
  const SAMPLE = 'https://vibesbyvince.com/streamers';
  const THEMES = [
    { id: 'classic', name: 'Classic', fg: '#000000', bg: '#ffffff' },
    { id: 'vibes', name: 'Vibes', fg: '#4a0fa3', bg: '#ffffff' },
    { id: 'rose', name: 'Rose', fg: '#8f0f4f', bg: '#fff0f7' },
    { id: 'ocean', name: 'Ocean', fg: '#0a2f7a', bg: '#e8f6ff' },
    { id: 'forest', name: 'Forest', fg: '#0b4a2f', bg: '#effbf0' },
    { id: 'sunny', name: 'Sunny', fg: '#4d1d00', bg: '#ffe98a' },
  ];

  let fg = THEMES[0].fg;
  let bg = THEMES[0].bg;
  let logo = null;

  const picked = (name) => document.querySelector(`[name=${name}]:checked`).value;

  /* ---------- the link ---------- */

  // "twitch.tv/name" becomes "https://twitch.tv/name", because phones only
  // open a code that holds a full link. Anything else stays as typed.
  function readLink() {
    const text = $('qr-link').value.trim();
    if (!text) return { text: '' };
    if (/^[a-z][a-z0-9+.-]*:\S/i.test(text) && !/^[^/:]+\.[^/:]+:\d/.test(text)) return { text, link: true };
    if (/^[^\s/@]+\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(text)) return { text: `https://${text}`, link: true };
    return { text, link: false };
  }

  /* ---------- drawing ---------- */

  function encode(text) {
    const { QrCode } = qrcodegen;
    // the logo hides some squares, so the code needs the most backup
    return QrCode.encodeText(text, logo ? QrCode.Ecc.HIGH : QrCode.Ecc.MEDIUM);
  }

  function draw(text) {
    const qr = encode(text);
    const n = qr.size;
    const cell = Math.floor(SIZE / (n + QUIET * 2)); // whole pixels keep the edges sharp
    const start = Math.floor((SIZE - cell * n) / 2);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.fillStyle = fg;
    const round = picked('qr-shape') === 'round';
    const r = cell / 2;
    ctx.beginPath();
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!qr.getModule(x, y)) continue;
        const px = start + x * cell;
        const py = start + y * cell;
        if (!round) {
          ctx.rect(px, py, cell, cell);
          continue;
        }
        // only round a corner when no square touches it on either side
        const up = qr.getModule(x, y - 1);
        const down = qr.getModule(x, y + 1);
        const left = qr.getModule(x - 1, y);
        const right = qr.getModule(x + 1, y);
        ctx.roundRect(px, py, cell, cell, [
          up || left ? 0 : r, up || right ? 0 : r, down || right ? 0 : r, down || left ? 0 : r,
        ]);
      }
    }
    ctx.fill();

    if (logo) {
      // a patch in the background color, a whole number of squares wide
      let squares = Math.round(n * Number(picked('qr-size')));
      if (squares % 2 === 0) squares -= 1; // odd, so it sits in the middle
      const side = squares * cell;
      const at = start + ((n - squares) / 2) * cell;
      ctx.fillStyle = bg;
      ctx.fillRect(at, at, side, side);
      const room = side - cell * 0.8;
      const scale = room / Math.max(logo.width, logo.height);
      const w = logo.width * scale;
      const h = logo.height * scale;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(logo, at + (side - w) / 2, at + (side - h) / 2, w, h);
    }
    return n;
  }

  function checkColors() {
    const ratio = TB.contrast(fg, bg);
    const lightCode = TB.contrast(fg, '#000000') > TB.contrast(bg, '#000000');
    if (ratio < 3) return 'These colors are too close. Most phones won\'t be able to scan this.';
    if (lightCode) return 'A light code on a dark background doesn\'t scan on every phone. Try swapping the two colors.';
    if (ratio < 4.5) return 'These colors are a bit close. Test it on a few phones, or make the code darker.';
    return '';
  }

  function update() {
    const { text, link } = readLink();
    const n = draw(text || SAMPLE);
    $('qr-stage').classList.toggle('is-sample', !text);
    canvas.setAttribute('aria-label', text ? `QR code for ${text}` : 'Example QR code');
    $('qr-save').disabled = !text;
    $('qr-info').textContent = text ? (link ? `Opens ${text}` : `Shows the text "${text}"`) : 'Type a link to make your code';
    $('qr-linkmsg').textContent = text && !link
      ? 'That isn\'t a full web address, so phones will show it as plain text.'
      : n > 57 ? 'This link is long, which makes the squares tiny. A shorter link is easier to scan.' : '';
    $('qr-colormsg').textContent = checkColors();
    $('qr-fg').value = fg;
    $('qr-bg').value = bg;
    document.querySelectorAll('[name=qr-theme]').forEach((el) => {
      const t = THEMES.find((x) => x.id === el.value);
      el.checked = t.fg === fg && t.bg === bg;
    });
    $('qr-sizes').hidden = !logo;
    $('qr-remove').hidden = !logo;
  }
  const refresh = TB.perFrame(update);

  /* ---------- inputs ---------- */

  $('qr-themes').innerHTML = THEMES.map((t) => `
    <label class="theme" style="--a:${t.bg};--b:${t.bg};--c:${t.fg}"><input class="sr" type="radio" name="qr-theme" value="${t.id}"><span class="theme__dot" aria-hidden="true"></span><span>${t.name}</span></label>`).join('');

  $('qr-link').addEventListener('input', refresh);
  $('qr-fg').addEventListener('input', (e) => { fg = e.target.value; refresh(); });
  $('qr-bg').addEventListener('input', (e) => { bg = e.target.value; refresh(); });
  $('qr-tool').addEventListener('change', (e) => {
    if (e.target.name === 'qr-theme') ({ fg, bg } = THEMES.find((t) => t.id === e.target.value));
    if (e.target.type === 'radio') refresh();
  });

  async function useLogo(file) {
    if (!file) return;
    try {
      logo = await TB.readImage(file, 800);
      $('qr-filename').textContent = file.name;
      $('qr-logomsg').textContent = '';
      refresh();
    } catch {
      $('qr-logomsg').textContent = "That file couldn't be opened as a picture. Try a PNG or JPG.";
    }
  }
  const drop = $('qr-drop');
  $('qr-file').addEventListener('change', (e) => { useLogo(e.target.files[0]); e.target.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    useLogo(e.dataTransfer.files[0]);
  });
  $('qr-remove').addEventListener('click', () => {
    logo = null;
    $('qr-filename').textContent = 'Choose a picture, or drop one here';
    refresh();
    $('qr-file').focus();
  });

  $('qr-save').addEventListener('click', async () => {
    update(); // whatever was typed last
    try {
      const name = await TB.download(canvas, ['qr', readLink().text.replace(/^https?:\/\/(www\.)?/, '').slice(0, 40)]);
      $('qr-saved').textContent = `Saved ${name}. Scan it with your phone before you use it.`;
    } catch {
      $('qr-saved').textContent = "The picture couldn't be made. Try again.";
    }
  });

  update();
})();
