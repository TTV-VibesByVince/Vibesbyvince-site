// VibesByVince — Streamers Toolbox: Thumbnails
//
// Draws a YouTube thumbnail (1280x720) or TikTok cover (1080x1920) on a
// canvas from a template, a title and a picture. Everything happens in the
// visitor's browser: the picture is read from their device and never
// uploaded. Needs TB (js/streamers-canvas.js) for colors, image reading and
// saving.
//
//   Title       *stars* around words draw them in the highlight color
//   Picture     drag it on the preview to move it, slider to zoom.
//               "Cut out the person" uses Cutout (js/streamers-cutout.js),
//               which runs on the visitor's device
//   Templates   Spotlight, Impact, Burst, Card (each lays itself out for
//               both sizes)

(() => {
  const root = document.getElementById('tb-thumbs');
  if (!root || typeof TB === 'undefined') return;
  const $ = (id) => document.getElementById(id);

  const FORMATS = {
    youtube: { w: 1280, h: 720, label: 'YouTube', size: '1280 × 720' },
    tiktok: { w: 1080, h: 1920, label: 'TikTok', size: '1080 × 1920' },
  };
  const TEMPLATES = { spotlight: 'Spotlight', impact: 'Impact', burst: 'Burst', card: 'Card' };
  const PLACEHOLDER = 'Your *big* title here';
  const MAX_PICTURE_PX = 2000;
  // TikTok's profile grid shows only the middle 3:4 of a cover
  const GRID_CROP = (1920 - 1440) / 2;

  const startTheme = TB.THEMES[0];
  const state = {
    format: 'youtube',
    template: 'spotlight',
    title: '',
    caps: true,
    badge: '',
    name: '',
    theme: startTheme.id,
    colors: { bg1: startTheme.bg1, bg2: startTheme.bg2, accent: startTheme.accent, text: startTheme.text },
    pic: null,      // the picture, as a canvas
    sticker: null,  // the same picture with a white outline (Burst)
    picName: '',
    cut: false,     // cut out the person
    cutPic: null,   // the cut-out, once it's ready
    picAlpha: false, // the picture came with a see-through background
    outline: 'white', // none | white | accent
    thick: 5,       // outline thickness, 1 to 10
    zoom: 1,
    ox: 0,          // picture offset, as a share of its area
    oy: 0,
    safe: true,
  };
  let dragArea = null; // where the picture sits in the big preview
  let outlined = { key: '', canvas: null }; // the cut-out with its outline
  let cutJob = 0; // so a slow cut-out of an old picture is ignored

  /* ---------- text ---------- */

  const titleFont = (s) => `italic 700 ${s}px Rajdhani, Inter, system-ui, sans-serif`;
  const smallFont = (s) => `600 ${s}px Inter, system-ui, sans-serif`;
  const fontsReady = Promise.all([document.fonts.load(titleFont(80)), document.fonts.load(smallFont(30))])
    .catch(() => {});

  // "I won *$1000*" -> words, each made of runs that are highlighted or not
  function parseTitle(text, caps) {
    if (caps) text = text.toUpperCase();
    const words = [];
    let hi = false;
    let word = null;
    for (const ch of text) {
      if (ch === '*') { hi = !hi; continue; }
      if (/\s/.test(ch)) { word = null; continue; }
      if (!word) { word = []; words.push(word); }
      const last = word[word.length - 1];
      if (last && last.hi === hi) last.t += ch;
      else word.push({ t: ch, hi });
    }
    return words;
  }

  // Biggest size, up to start, at which the words fit the box
  function fitTitle(ctx, words, box, maxLines, start) {
    let size = start;
    for (;;) {
      ctx.font = titleFont(size);
      const space = ctx.measureText(' ').width;
      const lines = [];
      let line = null;
      for (const word of words) {
        const w = word.reduce((sum, run) => sum + ctx.measureText(run.t).width, 0);
        if (line && line.w + space + w <= box.w) {
          line.words.push(word);
          line.w += space + w;
        } else {
          line = { words: [word], w };
          lines.push(line);
        }
      }
      const cap = ctx.measureText('H').actualBoundingBoxAscent;
      const lead = size * 0.94;
      const height = cap + lead * (lines.length - 1);
      const wide = Math.max(0, ...lines.map((l) => l.w));
      if ((lines.length <= maxLines && wide <= box.w && height <= box.h) || size < 14) {
        return { lines, size, cap, lead, height, space, wide };
      }
      size *= 0.95;
    }
  }

  // light text gets a dark outline, dark text a white one
  const inkFor = (color) => (TB.contrast(color, '#000000') >= TB.contrast(color, '#ffffff') ? '#0b0614' : '#ffffff');

  // Draws the title in box. Returns where it ended up, or null.
  function title(ctx, mode, colors, box, opts) {
    const { align = 'left', valign = 'middle', maxLines = 4, start = 150, tilt = 0 } = opts;
    let text = state.title.trim();
    let faint = false;
    if (!text && mode !== 'save') { text = PLACEHOLDER; faint = true; }
    if (!text) return null;
    const words = parseTitle(text, state.caps);
    if (!words.length) return null;

    const t = fitTitle(ctx, words, box, maxLines, start);
    const top = valign === 'bottom' ? box.y + box.h - t.height
      : valign === 'top' ? box.y
        : box.y + (box.h - t.height) / 2;

    ctx.save();
    if (tilt) {
      const cx = box.x + box.w / 2;
      const cy = top + t.height / 2;
      ctx.translate(cx, cy);
      ctx.rotate(tilt);
      ctx.translate(-cx, -cy);
    }
    if (faint) ctx.globalAlpha = 0.5;
    ctx.font = titleFont(t.size);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';

    const each = (fn) => t.lines.forEach((line, i) => {
      let x = align === 'center' ? box.x + (box.w - line.w) / 2
        : align === 'right' ? box.x + box.w - line.w
          : box.x;
      const y = top + t.cap + t.lead * i;
      line.words.forEach((word) => {
        word.forEach((run) => {
          fn(run, x, y);
          x += ctx.measureText(run.t).width;
        });
        x += t.space;
      });
    });

    // outline with a soft shadow under it, then the letters on top
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowOffsetY = t.size * 0.06;
    ctx.shadowBlur = t.size * 0.14;
    ctx.strokeStyle = inkFor(colors.text);
    ctx.lineWidth = t.size * 0.15;
    each((run, x, y) => ctx.strokeText(run.t, x, y));
    ctx.shadowColor = 'transparent';
    each((run, x, y) => {
      ctx.fillStyle = run.hi ? colors.accent : colors.text;
      ctx.fillText(run.t, x, y);
    });
    ctx.restore();

    const left = align === 'center' ? box.x + (box.w - t.wide) / 2 : align === 'right' ? box.x + box.w - t.wide : box.x;
    return { top, bottom: top + t.height, left, width: t.wide, size: t.size };
  }

  function badge(ctx, colors, u, x, y, anchor = 'left') {
    const text = state.badge.trim().toUpperCase();
    if (!text) return;
    ctx.save();
    ctx.font = titleFont(54 * u);
    const h = 80 * u;
    const w = ctx.measureText(text).width + 56 * u;
    const left = anchor === 'right' ? x - w : x;
    ctx.translate(left + w / 2, y + h / 2);
    ctx.rotate(-0.06);
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 24 * u;
    ctx.shadowOffsetY = 8 * u;
    ctx.fillStyle = colors.accent;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 16 * u);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = TB.contrast(colors.accent, '#0b0614') >= TB.contrast(colors.accent, '#ffffff') ? '#0b0614' : '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 0, 3 * u);
    ctx.restore();
  }

  function nameTag(ctx, colors, u, x, y, anchor = 'left') {
    const text = state.name.trim();
    if (!text) return;
    ctx.save();
    ctx.font = smallFont(30 * u);
    const h = 60 * u;
    const dot = 14 * u;
    const pad = 24 * u;
    const w = pad * 2 + dot + 14 * u + ctx.measureText(text).width;
    const left = anchor === 'right' ? x - w : anchor === 'center' ? x - w / 2 : x;
    ctx.fillStyle = 'rgba(8, 4, 18, 0.66)';
    ctx.strokeStyle = TB.alpha(colors.accent, 0.7);
    ctx.lineWidth = 2 * u;
    ctx.beginPath();
    ctx.roundRect(left, y, w, h, h / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = colors.accent;
    ctx.beginPath();
    ctx.arc(left + pad + dot / 2, y + h / 2, dot / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + pad + dot + 14 * u, y + h / 2 + u);
    ctx.restore();
  }

  /* ---------- the picture ---------- */

  // A white cut-out outline around the picture. Shows best on a PNG with a
  // see-through background; a normal photo just gets a white border.
  const makeSticker = (pic) => Cutout.outline(pic, '#ffffff', Math.max(4, Math.max(pic.width, pic.height) * 0.018));

  const isCut = () => !!(state.pic && state.cut && state.cutPic);

  // the cut-out person with the chosen outline (kept until something changes)
  function cutImage(colors) {
    if (state.outline === 'none') return state.cutPic;
    const color = state.outline === 'accent' ? colors.accent : '#ffffff';
    const key = `${color}|${state.thick}`;
    if (outlined.canvas && outlined.key === key && outlined.from === state.cutPic) return outlined.canvas;
    const px = Math.max(state.cutPic.width, state.cutPic.height) * 0.004 * state.thick;
    outlined = { key, from: state.cutPic, canvas: Cutout.outline(state.cutPic, color, px) };
    return outlined.canvas;
  }

  // cover: fills the area (cropping); contain: all of it shows, standing
  // on the bottom of the area
  function placePicture(area, fit, img = fit === 'contain' ? state.sticker : state.pic) {
    const base = fit === 'contain'
      ? Math.min(area.w / img.width, area.h / img.height)
      : Math.max(area.w / img.width, area.h / img.height);
    const scale = base * state.zoom;
    const w = img.width * scale;
    const h = img.height * scale;
    const cx = area.x + area.w / 2 + state.ox * area.w;
    const cy = (fit === 'contain' ? area.y + area.h - h / 2 : area.y + area.h / 2) + state.oy * area.h;
    return { img, x: cx - w / 2, y: cy - h / 2, w, h };
  }

  // clip: builds the path the picture is cut to (or null). A cut-out
  // person isn't clipped: they stand on the bottom of the area and may
  // pop out of it. between() draws anything that goes behind them.
  function picture(ctx, mode, colors, u, area, fit, clip, between) {
    const cut = isCut();
    ctx.save();
    if (clip) {
      ctx.beginPath();
      clip(ctx);
      ctx.clip();
    }
    if (state.pic && !cut) {
      const p = placePicture(area, fit);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(p.img, p.x, p.y, p.w, p.h);
    } else {
      if (fit === 'cover') {
        const g = ctx.createLinearGradient(area.x, area.y, area.x + area.w, area.y + area.h);
        g.addColorStop(0, TB.alpha(colors.bg2, 0.85));
        g.addColorStop(1, TB.alpha(colors.accent, 0.45));
        ctx.fillStyle = g;
        ctx.fillRect(area.x, area.y, area.w, area.h);
      }
      if (!state.pic && mode === 'preview') {
        ctx.font = smallFont(30 * u);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('Add a picture', area.x + area.w / 2, area.y + area.h / 2);
      }
    }
    ctx.restore();
    if (between) between();
    if (cut) {
      const p = placePicture(area, 'contain', cutImage(colors));
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 40 * u;
      ctx.shadowOffsetY = 12 * u;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(p.img, p.x, p.y, p.w, p.h);
      ctx.restore();
    }
    if (mode === 'preview') dragArea = { ...area, matrix: ctx.getTransform() };
  }

  const poly = (points) => (ctx) => {
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
  };

  /* ---------- templates ---------- */
  // Each draws the whole picture at W x H. u is 1 at 720 px on the short
  // side; P is true for the tall TikTok size.

  const DRAW = {
    // picture on one side behind a slanted, glowing edge
    spotlight(ctx, mode, c, W, H, u, P) {
      TB.drawBackground(ctx, W, H, c, 'glow');
      const edge = P ? [[W, H * 0.54], [0, H * 0.6]] : [[W * 0.5, 0], [W * 0.4, H]];
      const area = P ? { x: 0, y: 0, w: W, h: H * 0.6 } : { x: W * 0.4, y: 0, w: W * 0.6, h: H };
      picture(ctx, mode, c, u, area, 'cover', poly(P ? [[0, 0], [W, 0], ...edge] : [edge[0], [W, 0], [W, H], edge[1]]), () => {
        ctx.save();
        ctx.strokeStyle = c.accent;
        ctx.lineWidth = 12 * u;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 36 * u;
        ctx.beginPath();
        ctx.moveTo(...edge[0]);
        ctx.lineTo(...edge[1]);
        ctx.stroke();
        ctx.restore();
      });
      if (P) {
        title(ctx, mode, c, { x: 60 * u, y: H * 0.6 + 50 * u, w: W - 120 * u, h: H * 0.81 - H * 0.6 - 50 * u }, { align: 'center', maxLines: 4, start: 150 * u });
        badge(ctx, c, u, 50 * u, GRID_CROP + 30 * u);
        nameTag(ctx, c, u, W / 2, H * 0.83, 'center');
      } else {
        title(ctx, mode, c, { x: 56 * u, y: 120 * u, w: W * 0.47 - 56 * u, h: H - 240 * u }, { align: 'left', maxLines: 4, start: 150 * u });
        badge(ctx, c, u, 56 * u, 44 * u);
        nameTag(ctx, c, u, 56 * u, H - 104 * u);
      }
    },

    // picture fills everything, huge title along the bottom
    impact(ctx, mode, c, W, H, u, P) {
      ctx.fillStyle = c.bg1;
      ctx.fillRect(0, 0, W, H);
      picture(ctx, mode, c, u, { x: 0, y: 0, w: W, h: H }, 'cover', null);
      const shade = ctx.createLinearGradient(0, H * (P ? 0.35 : 0.25), 0, H * (P ? 0.88 : 1));
      shade.addColorStop(0, TB.alpha(c.bg1, 0));
      shade.addColorStop(1, TB.alpha(c.bg1, 0.94));
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, W, H);
      if (P) {
        ctx.fillStyle = TB.alpha(c.bg1, 0.94);
        ctx.fillRect(0, H * 0.88, W, H * 0.12);
      }
      const top = ctx.createLinearGradient(0, 0, 0, H * 0.25);
      top.addColorStop(0, 'rgba(0, 0, 0, 0.4)');
      top.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = top;
      ctx.fillRect(0, 0, W, H * 0.25);

      const box = P
        ? { x: 60 * u, y: H * 0.45, w: W - 120 * u, h: H * 0.82 - H * 0.45 }
        : { x: 60 * u, y: H * 0.4, w: W - 120 * u, h: H * 0.6 - 96 * u };
      const t = title(ctx, mode, c, box, { align: 'center', valign: 'bottom', maxLines: P ? 4 : 3, start: 180 * u });
      if (t) {
        const bw = Math.min(t.width * 0.45, 360 * u);
        ctx.save();
        ctx.fillStyle = c.accent;
        ctx.shadowColor = c.accent;
        ctx.shadowBlur = 24 * u;
        ctx.beginPath();
        ctx.roundRect(W / 2 - bw / 2, t.bottom + 26 * u, bw, 10 * u, 5 * u);
        ctx.fill();
        ctx.restore();
      }
      const y = P ? GRID_CROP + 30 * u : 44 * u;
      badge(ctx, c, u, W - 50 * u, y, 'right');
      nameTag(ctx, c, u, 50 * u, y + 10 * u);
    },

    // rays bursting out behind a cut-out picture
    burst(ctx, mode, c, W, H, u, P) {
      const [cx, cy] = P ? [W / 2, H * 0.42] : [W * 0.7, H * 0.55];
      const far = Math.hypot(W, H);
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, far * 0.6);
      glow.addColorStop(0, TB.alpha(c.accent, 0.9));
      glow.addColorStop(0.25, c.bg2);
      glow.addColorStop(1, c.bg1);
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.fillStyle = TB.alpha(c.bg1, 0.3);
      ctx.beginPath();
      const rays = 22;
      for (let i = 0; i < rays; i++) {
        const a = (i / rays) * Math.PI * 2;
        const b = a + Math.PI / rays;
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(a) * far, cy + Math.sin(a) * far);
        ctx.lineTo(cx + Math.cos(b) * far, cy + Math.sin(b) * far);
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();

      const area = P
        ? { x: 50 * u, y: H * 0.15, w: W - 100 * u, h: H * 0.47 }
        : { x: W * 0.42, y: 40 * u, w: W * 0.56, h: H - 40 * u };
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
      ctx.shadowBlur = 40 * u;
      ctx.shadowOffsetY = 12 * u;
      picture(ctx, mode, c, u, area, 'contain', null);
      ctx.restore();

      if (P) {
        title(ctx, mode, c, { x: 60 * u, y: H * 0.64, w: W - 120 * u, h: H * 0.18 }, { align: 'center', maxLines: 3, start: 150 * u, tilt: -0.05 });
        badge(ctx, c, u, 50 * u, GRID_CROP + 30 * u);
        nameTag(ctx, c, u, W / 2, H * 0.83, 'center');
      } else {
        title(ctx, mode, c, { x: 56 * u, y: 120 * u, w: W * 0.5 - 56 * u, h: H - 280 * u }, { align: 'left', maxLines: 4, start: 150 * u, tilt: -0.07 });
        badge(ctx, c, u, 56 * u, 44 * u);
        nameTag(ctx, c, u, 56 * u, H - 104 * u);
      }
    },

    // picture in a tilted, glowing card
    card(ctx, mode, c, W, H, u, P) {
      TB.drawBackground(ctx, W, H, c, 'dots');
      const card = P
        ? { cx: W / 2, cy: H * 0.38, w: W * 0.84, h: H * 0.34, tilt: -0.035 }
        : { cx: W * 0.71, cy: H * 0.5, w: W * 0.49, h: H * 0.68, tilt: 0.05 };
      const border = 12 * u;
      ctx.save();
      ctx.translate(card.cx, card.cy);
      ctx.rotate(card.tilt);
      ctx.shadowColor = TB.alpha(c.accent, 0.8);
      ctx.shadowBlur = 70 * u;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.roundRect(-card.w / 2 - border, -card.h / 2 - border, card.w + border * 2, card.h + border * 2, 28 * u);
      ctx.fill();
      ctx.shadowColor = 'transparent';
      const area = { x: -card.w / 2, y: -card.h / 2, w: card.w, h: card.h };
      picture(ctx, mode, c, u, area, 'cover', (x) => x.roundRect(area.x, area.y, area.w, area.h, 18 * u));
      ctx.restore();

      if (P) {
        title(ctx, mode, c, { x: 60 * u, y: H * 0.6, w: W - 120 * u, h: H * 0.21 }, { align: 'center', maxLines: 3, start: 150 * u });
        badge(ctx, c, u, W * 0.93, card.cy - card.h / 2 - 50 * u, 'right');
        nameTag(ctx, c, u, W / 2, H * 0.83, 'center');
      } else {
        title(ctx, mode, c, { x: 56 * u, y: 100 * u, w: W * 0.43 - 56 * u, h: H - 200 * u }, { align: 'left', maxLines: 4, start: 150 * u });
        badge(ctx, c, u, W * 0.96, card.cy - card.h / 2 - 40 * u, 'right');
        nameTag(ctx, c, u, 56 * u, H - 104 * u);
      }
    },
  };

  // mode: 'preview' (big preview), 'mini' (template buttons), 'save'
  function draw(ctx, mode, template = state.template) {
    const { w: W, h: H } = FORMATS[state.format];
    const u = Math.min(W, H) / 720;
    const P = H > W;
    DRAW[template](ctx, mode, state.colors, W, H, u, P);

    if (mode === 'preview' && P && state.safe) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(0, 0, W, GRID_CROP);
      ctx.fillRect(0, H - GRID_CROP, W, GRID_CROP);
      ctx.setLineDash([18, 12]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(0, GRID_CROP);
      ctx.lineTo(W, GRID_CROP);
      ctx.moveTo(0, H - GRID_CROP);
      ctx.lineTo(W, H - GRID_CROP);
      ctx.stroke();
      ctx.font = smallFont(30);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Hidden on your profile grid', W / 2, GRID_CROP / 2);
      ctx.fillText('Hidden on your profile grid', W / 2, H - GRID_CROP / 2);
      ctx.restore();
    }
  }

  /* ---------- page ---------- */

  const canvas = $('th-canvas');
  const stage = $('th-stage');

  function renderPreview() {
    const { w, h } = FORMATS[state.format];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    stage.style.setProperty('--w', `${w}px`);
    stage.style.setProperty('--ratio', w / h);
    const ctx = canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx, 'preview');
  }

  function renderMinis() {
    const { w, h } = FORMATS[state.format];
    const scale = (w > h ? 320 : 180) / w;
    root.querySelectorAll('[data-mini]').forEach((mini) => {
      mini.width = Math.round(w * scale);
      mini.height = Math.round(h * scale);
      const ctx = mini.getContext('2d');
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      draw(ctx, 'mini', mini.dataset.mini);
    });
  }

  const preview = TB.perFrame(renderPreview);
  const minis = TB.perFrame(renderMinis);
  const update = () => { preview(); minis(); syncControls(); };

  // controls
  $('th-templates').innerHTML = Object.entries(TEMPLATES).map(([id, label]) => `
    <label class="style-pick th-pick"><input class="sr" type="radio" name="th-template" value="${id}"${id === state.template ? ' checked' : ''}>
      <canvas class="th-pick__mini" data-mini="${id}" aria-hidden="true"></canvas>
      <span class="style-pick__name">${label}</span></label>`).join('');

  $('th-themes').innerHTML = TB.THEMES.map((t) => `
    <label class="theme" style="--a:${t.bg1};--b:${t.bg2};--c:${t.accent}"><input class="sr" type="radio" name="th-theme" value="${t.id}"${t.id === state.theme ? ' checked' : ''}><span class="theme__dot" aria-hidden="true"></span><span>${t.name}</span></label>`).join('');

  const zoomEl = $('th-zoom');
  const fileEl = $('th-file');
  const drop = root.querySelector('.drop');
  const msg = $('th-pic-msg');

  function syncControls() {
    const f = FORMATS[state.format];
    $('th-size').textContent = `${f.label} · ${f.size}`;
    $('th-safe-wrap').hidden = state.format !== 'tiktok';
    $('th-accent').value = state.colors.accent;
    root.querySelector('.drop__text').textContent = state.pic ? state.picName : 'Choose a picture, or drop one here';
    $('th-remove').hidden = !state.pic;
    $('th-pic-tools').hidden = !state.pic;
    $('th-cut').checked = state.cut;
    $('th-outline-tools').hidden = !isCut();
    root.querySelectorAll('[name="th-outline"]').forEach((r) => { r.checked = r.value === state.outline; });
    $('th-thick').value = state.thick;
    $('th-thick-wrap').hidden = state.outline === 'none';
    zoomEl.value = Math.round(state.zoom * 100);
    $('th-zoom-out').textContent = `${Math.round(state.zoom * 100)}%`;
    canvas.classList.toggle('is-draggable', !!state.pic);
    canvas.tabIndex = state.pic ? 0 : -1;
    root.querySelectorAll('[name="th-theme"]').forEach((r) => { r.checked = r.value === state.theme; });
  }

  root.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'th-format') state.format = t.value;
    else if (t.name === 'th-template') state.template = t.value;
    else if (t.name === 'th-theme') {
      const theme = TB.THEMES.find((x) => x.id === t.value);
      state.theme = theme.id;
      state.colors = { bg1: theme.bg1, bg2: theme.bg2, accent: theme.accent, text: theme.text };
    } else if (t.id === 'th-caps') state.caps = t.checked;
    else if (t.id === 'th-safe') state.safe = t.checked;
    else if (t.name === 'th-outline') state.outline = t.value;
    else if (t.id === 'th-cut') {
      state.cut = t.checked;
      state.zoom = 1;
      state.ox = 0;
      state.oy = 0;
      if (state.cut) startCut();
      else cutMsg('');
    } else return;
    update();
  });

  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.id === 'th-title') state.title = t.value;
    else if (t.id === 'th-badge') state.badge = t.value;
    else if (t.id === 'th-name') state.name = t.value;
    else if (t.id === 'th-accent') {
      state.colors = { ...state.colors, accent: t.value };
      state.theme = null;
    } else if (t.id === 'th-zoom') state.zoom = t.value / 100;
    else if (t.id === 'th-thick') state.thick = Number(t.value);
    else return;
    update();
  });

  async function useFile(file) {
    if (!file) return;
    try {
      state.pic = await TB.readImage(file, MAX_PICTURE_PX);
      state.sticker = makeSticker(state.pic);
      state.picName = file.name;
      // a PNG that's already cut out is used as it is
      state.cutPic = Cutout.fromAlpha(state.pic);
      state.picAlpha = !!state.cutPic;
      if (state.picAlpha) state.cut = true;
      state.zoom = 1;
      state.ox = 0;
      state.oy = 0;
      msg.textContent = '';
      cutMsg(state.picAlpha ? 'Your picture already has a see-through background, so it is used as it is.' : '', true);
      update();
      if (state.cut && !state.picAlpha) startCut();
    } catch {
      msg.textContent = "That file couldn't be opened as a picture. Try a PNG or JPG.";
    }
  }
  fileEl.addEventListener('change', () => { useFile(fileEl.files[0]); fileEl.value = ''; });
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('is-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    useFile(e.dataTransfer.files[0]);
  });
  // a picture dropped straight onto the preview works too
  stage.addEventListener('dragover', (e) => e.preventDefault());
  stage.addEventListener('drop', (e) => { e.preventDefault(); useFile(e.dataTransfer.files[0]); });

  $('th-remove').addEventListener('click', () => {
    state.pic = null;
    state.sticker = null;
    state.cutPic = null;
    state.picAlpha = false;
    cutJob++;
    cutMsg('');
    state.picName = '';
    update();
    fileEl.focus();
  });
  $('th-center').addEventListener('click', () => {
    state.zoom = 1;
    state.ox = 0;
    state.oy = 0;
    update();
  });

  /* ---------- cutting out the person ---------- */

  const cutMsgEl = $('th-cut-msg');
  function cutMsg(text, ok = false) {
    cutMsgEl.textContent = text;
    cutMsgEl.classList.toggle('fld-msg--ok', ok);
  }

  async function startCut() {
    if (!state.pic) return;
    if (state.picAlpha) {
      state.cutPic = Cutout.fromAlpha(state.pic);
      update();
      return;
    }
    const job = ++cutJob;
    const pic = state.pic;
    state.cutPic = null;
    const cutBox = $('th-cut');
    cutBox.disabled = true;
    cutMsg(Cutout.ready() ? 'Finding the person…' : 'Loading the cut-out tool. The first time takes a few seconds (about 14 MB)…');
    try {
      const done = await Cutout.cut(pic);
      if (job !== cutJob || pic !== state.pic) return;
      if (!done) {
        state.cut = false;
        cutMsg("Couldn't find a person in this picture. Try a clear photo of you facing the camera.");
      } else {
        state.cutPic = done;
        cutMsg('Done! Drag to move it, or change the outline below.', true);
      }
    } catch {
      if (job !== cutJob) return;
      state.cut = false;
      cutMsg("The cut-out tool couldn't load. Check your connection and try again.");
    } finally {
      if (job === cutJob) {
        cutBox.disabled = false;
        update();
      }
    }
  }

  /* ---------- moving the picture on the preview ---------- */

  // pointer position in the picture area's own units
  function toArea(e) {
    const r = canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) * canvas.width) / r.width;
    const y = ((e.clientY - r.top) * canvas.height) / r.height;
    const p = dragArea.matrix.inverse().transformPoint(new DOMPoint(x, y));
    return [p.x, p.y];
  }

  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (!state.pic || !dragArea) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = toArea(e);
    drag = { x, y, ox: state.ox, oy: state.oy };
    canvas.classList.add('is-dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const [x, y] = toArea(e);
    state.ox = drag.ox + (x - drag.x) / dragArea.w;
    state.oy = drag.oy + (y - drag.y) / dragArea.h;
    preview();
  });
  const endDrag = () => {
    if (!drag) return;
    drag = null;
    canvas.classList.remove('is-dragging');
    minis();
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // arrow keys nudge the picture, + and - zoom
  canvas.addEventListener('keydown', (e) => {
    if (!state.pic) return;
    const step = e.shiftKey ? 0.05 : 0.01;
    const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[e.key]) {
      state.ox += moves[e.key][0];
      state.oy += moves[e.key][1];
    } else if (e.key === '+' || e.key === '=') state.zoom = Math.min(3, state.zoom + 0.05);
    else if (e.key === '-') state.zoom = Math.max(0.5, state.zoom - 0.05);
    else return;
    e.preventDefault();
    update();
  });

  /* ---------- saving ---------- */

  $('th-save').addEventListener('click', async () => {
    const { w, h, label } = FORMATS[state.format];
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    draw(out.getContext('2d'), 'save');
    const done = $('th-saved');
    try {
      const file = await TB.download(out, [state.title.replace(/\*/g, '') || 'thumbnail', label]);
      done.textContent = `Saved ${file}`;
    } catch {
      done.textContent = "Your browser couldn't save the picture. Try another browser.";
    }
  });

  fontsReady.then(update);
  update();
})();
