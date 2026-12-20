// VibesByVince — Streamers Toolbox: Schedule Graphic (data + drawing)
//
// Fully generic: nothing here reads this site's own calendar or calls any
// server. The schedule is whatever the visitor types in, and the picture is
// drawn on a canvas in their browser. Needs TB (js/streamers-canvas.js).
//
// The data model is kept apart from the drawing:
//
//   ScheduleArt.week(rows, startSunday)  rows typed in -> the 7 days in order,
//                                        each { id, short, long, streams[] }
//   ScheduleArt.draw(ctx, template, data, brand, bg)
//       data   { title, sub, tz, label, highlight, days }  (days from week())
//       brand  { name, logo, colors }  (TB.brand)
//       bg     glow | slashes | dots | gradient

const ScheduleArt = (() => {
  /* ---------- data ---------- */

  const DAYS = [
    { id: 'mon', short: 'Mon', long: 'Monday' },
    { id: 'tue', short: 'Tue', long: 'Tuesday' },
    { id: 'wed', short: 'Wed', long: 'Wednesday' },
    { id: 'thu', short: 'Thu', long: 'Thursday' },
    { id: 'fri', short: 'Fri', long: 'Friday' },
    { id: 'sat', short: 'Sat', long: 'Saturday' },
    { id: 'sun', short: 'Sun', long: 'Sunday' },
  ];

  // rows: [{ day: 'mon', time: '7 PM', game: 'Fortnite' }, ...]
  function week(rows, startSunday = false) {
    const days = startSunday ? [DAYS[6], ...DAYS.slice(0, 6)] : DAYS;
    return days.map((d) => ({
      ...d,
      streams: rows
        .filter((r) => r.day === d.id && (r.time.trim() || r.game.trim()))
        .map((r) => ({ time: r.time.trim(), game: r.game.trim() })),
    }));
  }

  // today's day id, from the visitor's own clock
  const todayId = () => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date().getDay()];

  const TEMPLATES = {
    grid: { label: 'Weekly grid', w: 1920, h: 1080, size: '1920 × 1080' },
    list: { label: 'Vertical list', w: 1080, h: 1920, size: '1080 × 1920' },
    today: { label: 'Today', w: 1080, h: 1080, size: '1080 × 1080' },
  };

  /* ---------- drawing helpers ---------- */

  const { alpha } = TB;
  const rajdhani = (s) => `700 ${s}px Rajdhani, Inter, system-ui, sans-serif`;
  const inter = (s, w = 600) => `${w} ${s}px Inter, system-ui, sans-serif`;

  // one line of text, letter-spaced, shrunk to fit maxW if needed
  function text(ctx, str, x, y, font, size, color, align = 'left', spacing = 0, maxW = Infinity) {
    ctx.save();
    let s = size;
    for (;;) {
      ctx.font = font(s);
      if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing * (s / size)}px`;
      if (ctx.measureText(str).width <= maxW || s < 10) break;
      s *= 0.94;
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    // letter spacing adds a gap after the last letter too; even it out
    const nudge = spacing && align === 'center' ? (spacing * (s / size)) / 2 : spacing && align === 'right' ? spacing * (s / size) : 0;
    ctx.fillText(str, x + nudge, y);
    ctx.restore();
    return s;
  }

  // a panel; `on` panels get the theme gradient and a glow
  function panel(ctx, c, x, y, w, h, r, on) {
    ctx.save();
    if (on) {
      ctx.shadowColor = alpha(c.accent, 0.4);
      ctx.shadowBlur = 40;
      const g = ctx.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, alpha(c.bg2, 0.92));
      g.addColorStop(1, alpha(c.bg1, 0.88));
      ctx.fillStyle = g;
    } else {
      ctx.fillStyle = alpha(c.bg1, 0.55);
    }
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = on ? alpha(c.accent, 0.55) : alpha(c.text, 0.12);
    ctx.lineWidth = on ? 3 : 2;
    ctx.stroke();
    ctx.restore();
  }

  // text color that reads on the accent color
  const onAccent = (c) => (TB.contrast(c.accent, '#0b0614') >= TB.contrast(c.accent, '#ffffff') ? '#0b0614' : '#ffffff');

  function pill(ctx, c, str, x, y, size, align = 'left') {
    ctx.save();
    ctx.font = rajdhani(size);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${size * 0.08}px`;
    const w = ctx.measureText(str).width + size * 1.1;
    const h = size * 1.45;
    const left = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    ctx.fillStyle = c.accent;
    ctx.shadowColor = alpha(c.accent, 0.6);
    ctx.shadowBlur = size * 0.8;
    ctx.beginPath();
    ctx.roundRect(left, y, w, h, h / 2);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = onAccent(c);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(str, left + w / 2 + size * 0.04, y + h / 2 + size * 0.05);
    ctx.restore();
    return { w, h };
  }

  function logo(ctx, c, img, x, y, size) {
    ctx.save();
    ctx.shadowColor = alpha(c.accent, 0.6);
    ctx.shadowBlur = size * 0.25;
    ctx.fillStyle = c.accent;
    ctx.beginPath();
    ctx.arc(x + size / 2, y + size / 2, size / 2 + size * 0.04, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    TB.drawLogo(ctx, img, x, y, size, size, true);
  }

  // Fits each stream (time above game) into w x h. Shrinks until it fits.
  function fitStreams(ctx, streams, w, h, timeSize, gameSize, maxLines) {
    let k = 1;
    for (;;) {
      const gap = 30 * k;
      // every game in one panel gets the same size: the smallest that fits all
      const first = streams.map((s) => (s.game ? TB.fitLines(ctx, s.game.toUpperCase(), 'rajdhani', gameSize * k, w, maxLines).size : Infinity));
      const shared = Math.min(gameSize * k, ...first);
      const blocks = streams.map((s) => {
        const game = s.game ? TB.fitLines(ctx, s.game.toUpperCase(), 'rajdhani', shared, w, maxLines) : null;
        const tSize = timeSize * k;
        const timeH = s.time ? tSize * 0.78 : 0;
        const space = s.time && game ? 14 * k : 0;
        return { s, game, tSize, timeH, space, height: timeH + space + (game ? game.height : 0) };
      });
      const total = blocks.reduce((a, b) => a + b.height, 0) + gap * (blocks.length - 1);
      if (total <= h || k < 0.35) return { blocks, total, gap };
      k *= 0.92;
    }
  }

  function drawStreams(ctx, c, fit, cx, top, align = 'center') {
    let y = top;
    fit.blocks.forEach((b) => {
      if (b.s.time) text(ctx, b.s.time.toUpperCase(), cx, y + b.timeH, inter, b.tSize, c.accent, align, b.tSize * 0.04);
      y += b.timeH + b.space;
      if (b.game) TB.drawLines(ctx, b.game, cx, y, c.text, align);
      y += (b.game ? b.game.height : 0) + fit.gap;
    });
  }

  const dim = (c, a = 0.5) => alpha(c.text, a);

  /* ---------- templates ---------- */

  const DRAW = {
    // 7 columns, one per day
    grid(ctx, d, b, c, W, H) {
      const top = 70;
      let x = 80;
      if (b.logo) {
        logo(ctx, c, b.logo, 80, top, 180);
        x = 300;
      }
      const rightW = 520;
      text(ctx, (d.title || 'Stream Schedule').toUpperCase(), x, top + 48, rajdhani, 46, c.accent, 'left', 8, W - x - rightW);
      const name = TB.fitLines(ctx, b.name || 'YourName', 'rajdhani', 132, W - x - rightW, 1);
      TB.drawLines(ctx, name, x, top + 80, c.text, 'left');

      let ry = top + 52;
      if (d.sub) {
        text(ctx, d.sub, W - 80, ry, rajdhani, 56, c.text, 'right', 2, rightW - 40);
        ry += 36;
      }
      if (d.tz) pill(ctx, c, `ALL TIMES ${d.tz.toUpperCase()}`, W - 80, ry + 10, 30, 'right');

      const gx = 70;
      const gap = 20;
      const cw = (W - gx * 2 - gap * 6) / 7;
      const cy = 330;
      const ch = H - cy - 70;
      d.days.forEach((day, i) => {
        const cx = gx + i * (cw + gap);
        const on = day.streams.length > 0;
        panel(ctx, c, cx, cy, cw, ch, 26, on);
        text(ctx, day.short.toUpperCase(), cx + cw / 2, cy + 74, rajdhani, 56, on ? c.text : dim(c, 0.45), 'center', 5);
        if (on) {
          ctx.fillStyle = c.accent;
          ctx.beginPath();
          ctx.roundRect(cx + cw / 2 - 32, cy + 96, 64, 7, 4);
          ctx.fill();
          const area = { top: cy + 140, h: ch - 170 };
          const fit = fitStreams(ctx, day.streams, cw - 30, area.h, 40, 62, 3);
          drawStreams(ctx, c, fit, cx + cw / 2, area.top + Math.max(0, (area.h - fit.total) / 2));
        } else {
          text(ctx, 'OFF', cx + cw / 2, cy + ch / 2 + 20, rajdhani, 54, dim(c, 0.28), 'center', 6);
        }
      });
    },

    // one row per day, tall for stories
    list(ctx, d, b, c, W, H) {
      let y = 100;
      if (b.logo) {
        logo(ctx, c, b.logo, W / 2 - 115, y, 230);
        y += 280;
      } else {
        y += 40;
      }
      const name = TB.fitLines(ctx, b.name || 'YourName', 'rajdhani', 136, W - 140, 1);
      TB.drawLines(ctx, name, W / 2, y, c.text, 'center');
      y += name.height + 74;
      text(ctx, (d.title || 'Stream Schedule').toUpperCase(), W / 2, y, rajdhani, 52, c.accent, 'center', 9, W - 140);
      y += 22;
      if (d.sub) {
        text(ctx, d.sub, W / 2, y + 50, inter, 38, dim(c, 0.8), 'center', 0, W - 140);
        y += 60;
      }
      y += 50;

      const bottom = H - (d.tz ? 170 : 90);
      const rowGap = 18;
      const heightOf = (day) => (day.streams.length ? 64 + day.streams.length * 82 : 92);
      const total = d.days.reduce((a, day) => a + heightOf(day), 0) + rowGap * 6;
      const k = Math.min(1.4, (bottom - y) / total);
      const x = 70;
      const w = W - 140;
      d.days.forEach((day) => {
        const h = heightOf(day) * k;
        const on = day.streams.length > 0;
        panel(ctx, c, x, y, w, h, 24 * k, on);
        // day badge
        const bw = 190 * k;
        if (on) {
          ctx.save();
          const g = ctx.createLinearGradient(x, y, x + bw, y + h);
          g.addColorStop(0, c.accent);
          g.addColorStop(1, alpha(c.accent, 0.7));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.roundRect(x + 12 * k, y + 12 * k, bw, h - 24 * k, 16 * k);
          ctx.fill();
          ctx.restore();
        }
        text(ctx, day.short.toUpperCase(), x + 12 * k + bw / 2, y + h / 2 + 20 * k, rajdhani, 58 * k, on ? onAccent(c) : dim(c, 0.4), 'center', 5 * k);
        const left = x + bw + 50 * k;
        if (!on) {
          text(ctx, 'Day off', left, y + h / 2 + 12 * k, inter, 32 * k, dim(c, 0.4), 'left');
        } else {
          const rowH = (h - 64 * k) / day.streams.length;
          day.streams.forEach((s, i) => {
            const mid = y + 32 * k + rowH * i + rowH / 2;
            let timeW = 0;
            if (s.time) {
              ctx.save();
              ctx.font = rajdhani(54 * k);
              if ('letterSpacing' in ctx) ctx.letterSpacing = `${2 * k}px`;
              timeW = Math.min(320 * k, ctx.measureText(s.time.toUpperCase()).width);
              ctx.restore();
              text(ctx, s.time.toUpperCase(), x + w - 36 * k, mid + 18 * k, rajdhani, 54 * k, c.accent, 'right', 2 * k, timeW + 1);
            }
            if (s.game) text(ctx, s.game.toUpperCase(), left, mid + 22 * k, rajdhani, 66 * k, c.text, 'left', 1, x + w - 36 * k - timeW - 30 * k - left);
          });
        }
        y += h + rowGap * k;
      });
      if (d.tz) text(ctx, `All times ${d.tz}`, W / 2, H - 90, inter, 36, dim(c, 0.75), 'center');
    },

    // one day up front, the rest of the week underneath
    today(ctx, d, b, c, W, H) {
      const top = 60;
      let x = 70;
      if (b.logo) {
        logo(ctx, c, b.logo, 70, top, 120);
        x = 214;
      }
      text(ctx, (d.title || 'Stream Schedule').toUpperCase(), x, top + 38, rajdhani, 34, c.accent, 'left', 6, W - x - 70);
      const name = TB.fitLines(ctx, b.name || 'YourName', 'rajdhani', 84, W - x - (d.tz ? 300 : 70), 1);
      TB.drawLines(ctx, name, x, top + 56, c.text, 'left');
      if (d.tz) text(ctx, `All times ${d.tz}`, W - 70, top + 56 + name.height, inter, 26, dim(c, 0.75), 'right');

      const day = d.days.find((x2) => x2.id === d.highlight) || d.days[0];
      const hx = 70;
      const hy = 230;
      const hw = W - 140;
      const hh = 440;
      panel(ctx, c, hx, hy, hw, hh, 34, true);
      const p = pill(ctx, c, (d.label || 'Today').toUpperCase(), hx + 44, hy + 40, 40);
      text(ctx, day.long.toUpperCase(), hx + 44 + p.w + 24, hy + 40 + p.h / 2 + 15, rajdhani, 42, dim(c, 0.85), 'left', 6);

      if (day.streams.length) {
        const [first, ...more] = day.streams;
        const room = hh - 150 - (more.length ? 60 : 0);
        const game = TB.fitLines(ctx, (first.game || 'Live').toUpperCase(), 'rajdhani', 132, hw - 88, 2);
        const timeSize = 74;
        const block = game.height + (first.time ? timeSize + 26 : 0);
        const k = Math.min(1, room / block);
        const g2 = k < 1 ? TB.fitLines(ctx, (first.game || 'Live').toUpperCase(), 'rajdhani', game.size * k, hw - 88, 2) : game;
        let y = hy + 150 + (room - (g2.height + (first.time ? (timeSize + 26) * k : 0))) / 2;
        TB.drawLines(ctx, g2, hx + 44, y, c.text, 'left');
        y += g2.height;
        if (first.time) text(ctx, first.time.toUpperCase(), hx + 44, y + (26 + timeSize * 0.8) * k, rajdhani, timeSize * k, c.accent, 'left', 3);
        if (more.length) {
          const rest = more.map((s) => [s.time, s.game].filter(Boolean).join(' · ')).join('   /   ');
          text(ctx, `Also: ${rest}`, hx + 44, hy + hh - 40, inter, 30, dim(c, 0.85), 'left', 0, hw - 88);
        }
      } else {
        text(ctx, 'DAY OFF', hx + 44, hy + 290, rajdhani, 130, c.text, 'left', 4, hw - 88);
        const i = d.days.indexOf(day);
        const next = [...d.days.slice(i + 1), ...d.days.slice(0, i)].find((x2) => x2.streams.length);
        if (next) {
          const s = next.streams[0];
          text(ctx, `Next stream: ${next.long}${s.time ? ` at ${s.time}` : ''}`, hx + 44, hy + 370, inter, 36, c.accent, 'left', 0, hw - 88);
        }
      }

      // the week strip
      const sy = 710;
      const sh = H - sy - 60;
      const gap = 12;
      const sw = (W - 140 - gap * 6) / 7;
      d.days.forEach((dd, i) => {
        const sx = 70 + i * (sw + gap);
        const on = dd.streams.length > 0;
        const lit = dd.id === day.id;
        panel(ctx, c, sx, sy, sw, sh, 18, lit);
        if (lit) {
          ctx.save();
          ctx.strokeStyle = c.accent;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.roundRect(sx, sy, sw, sh, 18);
          ctx.stroke();
          ctx.restore();
        }
        text(ctx, dd.short.toUpperCase(), sx + sw / 2, sy + 50, rajdhani, 36, on || lit ? c.text : dim(c, 0.4), 'center', 3);
        if (on) {
          const fit = fitStreams(ctx, dd.streams, sw - 16, sh - 90, 22, 30, 3);
          drawStreams(ctx, c, fit, sx + sw / 2, sy + 82);
        } else {
          text(ctx, 'OFF', sx + sw / 2, sy + sh / 2 + 30, rajdhani, 32, dim(c, 0.28), 'center', 4);
        }
      });
    },
  };

  function draw(ctx, template, data, brand, bg) {
    const { w: W, h: H } = TEMPLATES[template];
    const c = brand.colors;
    TB.drawBackground(ctx, W, H, c, bg);
    DRAW[template](ctx, data, brand, c, W, H);
  }

  return { DAYS, TEMPLATES, week, todayId, draw };
})();
