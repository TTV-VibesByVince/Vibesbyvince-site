// VibesByVince — Streamers Toolbox: Banner Maker
//
// The preview canvas is the full-size picture, just shown smaller, so the
// download is exactly what you see. The safe-area guide is a separate
// element on top of it and never ends up in the file.

(() => {
  // safe: the part that's visible everywhere; name and logo stay inside it
  const SIZES = {
    'twitch-banner': { w: 1200, h: 480 },
    'twitch-panel': { w: 320, h: 100 },
    'twitch-offline': { w: 1920, h: 1080 },
    'youtube-banner': {
      w: 2560, h: 1440, safe: { w: 1546, h: 423 }, guide: 'box',
      hint: 'TVs show the whole picture. Phones and computers only show the middle, so your name and logo stay inside the dashed box.',
    },
    'tiktok-profile': {
      w: 200, h: 200, safe: { w: 158, h: 122 }, guide: 'circle', stacked: true,
      hint: 'TikTok cuts profile pictures into a circle. Short names work best at this size.',
    },
    'kick-banner': { w: 1200, h: 380 },
  };

  const form = $('bn-form');
  const canvas = $('bn-canvas');
  const ctx = canvas.getContext('2d');
  const stage = $('bn-stage');
  const guide = $('bn-guide');

  TB.brandFields($('bn-brand'), 'bn');

  const value = (name) => form.elements[name].value;

  function draw() {
    const sizeId = value('size');
    const size = SIZES[sizeId];
    const { w, h } = size;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const { colors, logo } = TB.brand;
    const caps = form.elements.caps.checked;
    const name = (TB.brand.name.trim() || 'YourName');
    const tagline = value('tagline').trim();

    TB.drawBackground(ctx, w, h, colors, value('bg'));

    // the box everything has to fit in
    const pad = size.safe ? size.safe.w * 0.02 : Math.min(w * 0.07, h * 0.16);
    const bw = (size.safe ? size.safe.w : w) - pad * 2;
    const bh = (size.safe ? size.safe.h : h) - pad * 2;
    const bx = (w - bw) / 2;
    const by = (h - bh) / 2;

    const align = size.stacked ? 'center' : value('align');
    const place = size.stacked ? 'above' : value('place');
    const round = value('shape') === 'circle';
    const beside = !!logo && place !== 'above';

    // logo
    let lw = 0;
    let lh = 0;
    if (logo) {
      const ratio = round ? 1 : logo.width / logo.height;
      const maxH = bh * (beside ? 1 : 0.62) * (value('logoSize') / 100);
      const maxW = bw * (beside ? 0.45 : 0.9);
      lh = Math.min(maxH, maxW / ratio);
      lw = lh * ratio;
    }
    const gap = logo ? Math.min(bw, bh) * (beside ? 0.14 : 0.1) : 0;

    // text: shrinks until it fits next to (or under) the logo
    const tw = beside ? bw - lw - gap : bw;
    const th = beside || !logo ? bh : bh - lh - gap;
    const scale = value('textSize') / 100;
    const shown = caps ? name.toUpperCase() : name;
    let nameSize = Math.min(th * (tagline ? 0.62 : 0.8), bw * (size.stacked ? 0.34 : 0.17)) * scale;
    let nameT;
    let tagT;
    let between;
    let textH;
    for (let i = 0; i < 40; i++) {
      nameT = TB.fitLines(ctx, shown, value('font'), nameSize, tw, 1);
      // a long name with spaces can be bigger on two lines
      if (/\s/.test(shown)) {
        const two = TB.fitLines(ctx, shown, value('font'), nameSize * 0.85, tw, 2);
        if (two.size > nameT.size * 1.25 && two.height < th * 0.75) nameT = two;
      }
      tagT = null;
      between = 0;
      textH = nameT.height;
      if (tagline) {
        // one line if it only has to shrink a little, otherwise two
        const want = Math.max(nameT.size * 0.32, Math.min(h * 0.055, nameT.size * 0.6));
        tagT = TB.fitLines(ctx, tagline, 'inter', want, tw, 1);
        if (tagT.size < want * 0.75) tagT = TB.fitLines(ctx, tagline, 'inter', want, tw, 2);
        between = Math.max(nameT.size * 0.24, nameT.descent + tagT.size * 0.45);
        textH += between + tagT.height + tagT.descent;
      }
      if (textH <= th) break;
      nameSize = Math.min(nameSize, nameT.size) * 0.95;
    }
    const textW = Math.max(nameT.width, tagT ? tagT.width : 0);

    // place the logo and text as one group
    const groupW = beside ? lw + gap + textW : Math.max(lw, textW);
    const groupX = align === 'left' ? bx : align === 'right' ? bx + bw - groupW : bx + (bw - groupW) / 2;
    let textX = groupX;
    let textTop = by + (bh - textH) / 2;
    if (beside) {
      const logoX = place === 'left' ? groupX : groupX + textW + gap;
      textX = place === 'left' ? groupX + lw + gap : groupX;
      TB.drawLogo(ctx, logo, logoX, by + (bh - lh) / 2, lw, lh, round);
    } else if (logo) {
      const top = by + (bh - lh - gap - textH) / 2;
      const logoX = align === 'left' ? groupX : align === 'right' ? groupX + groupW - lw : groupX + (groupW - lw) / 2;
      TB.drawLogo(ctx, logo, logoX, top, lw, lh, round);
      textTop = top + lh + gap;
    }
    // next to a logo, the text hugs the logo's side
    const textAlign = beside ? (place === 'left' ? 'left' : 'right') : align;
    const anchor = textAlign === 'left' ? textX : textAlign === 'right' ? textX + (beside ? textW : groupW) : textX + groupW / 2;
    TB.drawLines(ctx, nameT, anchor, textTop, colors.text, textAlign);
    if (tagT) TB.drawLines(ctx, tagT, anchor, textTop + nameT.height + between, colors.accent, textAlign);

    canvas.setAttribute('aria-label', `Banner preview: ${name}${tagline ? `, ${tagline}` : ''}`);
  }

  // everything around the canvas that depends on the size or the logo
  function syncControls() {
    const size = SIZES[value('size')];
    stage.style.setProperty('--w', `${size.w}px`);
    stage.style.setProperty('--ratio', size.w / size.h);
    $('bn-dims').textContent = `${size.w} × ${size.h} px`;
    $('bn-hint').textContent = size.hint || '';
    $('bn-hint').hidden = !size.hint;
    $('bn-guide-row').hidden = !size.guide;
    guide.hidden = !size.guide || !form.elements.guide.checked;
    guide.className = `guide guide--${size.guide}`;
    if (size.guide === 'box') {
      guide.style.width = `${(size.safe.w / size.w) * 100}%`;
      guide.style.height = `${(size.safe.h / size.h) * 100}%`;
    } else guide.style.width = guide.style.height = '100%';
    $('bn-logo-opts').hidden = !TB.brand.logo;
    $('bn-place').hidden = !!size.stacked;
    $('bn-align').hidden = !!size.stacked;
  }

  const redraw = TB.perFrame(() => { syncControls(); draw(); });
  form.addEventListener('input', redraw);
  form.addEventListener('submit', (e) => e.preventDefault());
  TB.onBrand(redraw);
  syncControls();
  draw();
  TB.fontsReady.then(redraw);

  $('bn-save').addEventListener('click', async () => {
    draw();
    const status = $('bn-status');
    try {
      const file = await TB.download(canvas, [TB.brand.name || 'my', value('size')]);
      status.textContent = `Saved as ${file}`;
    } catch {
      status.textContent = "Your browser couldn't save the picture. If you added an SVG logo, try a PNG instead.";
    }
  });
})();
