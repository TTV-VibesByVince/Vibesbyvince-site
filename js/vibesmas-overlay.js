// VibesByVince — Vibesmas stream overlay (/vibesmas/overlay).
//
// In OBS (or with options in the address) the page is the overlay itself:
// a transparent 1920x1080 browser source. In a normal browser with no
// options it's the builder, where a streamer picks a look and copies a link.
//
// Options (all optional, so old links keep working):
//   style=full|compact|ticker   pos=tl|tr|bl|br (ticker: top or bottom)
//   rows=3..10   size=s|m|l   duo=<duo id> (highlighted, always shown)
//   bg=see (see-through)   kills=0 (hide kills)   side=left (old: = pos=tl)

(() => {
  const STYLES = ['full', 'compact', 'ticker'];
  const POSITIONS = ['tl', 'tr', 'bl', 'br'];
  const SIZES = { s: 0.75, m: 1, l: 1.25 };
  const LIGHTS =
    '<path d="M0 4 Q 57 24 115 6 T 230 6 T 345 6 T 460 4" fill="none" stroke="#2c3b2f" stroke-width="2"/>' +
    [30, 86, 143, 200, 258, 315, 372, 430].map((x, i) => `<ellipse class="ov-bulb" cx="${x}" cy="16" rx="5" ry="7.5" fill="${['#e8364f', '#2fa866', '#f5c451', '#5aa9ff'][i % 4]}"/>`).join('');

  function parse(q) {
    const o = { style: 'full', pos: 'tr', rows: 5, size: 'm', duo: null, see: false, kills: true };
    if (STYLES.includes(q.get('style'))) o.style = q.get('style');
    const pos = q.get('pos');
    if (POSITIONS.includes(pos)) o.pos = pos;
    else if (pos === 't' || pos === 'b') o.pos = `${pos}r`;
    else if (q.get('side') === 'left') o.pos = 'tl';
    else if (o.style === 'ticker') o.pos = 'br';
    const rows = parseInt(q.get('rows') || '5', 10);
    o.rows = Math.min(10, Math.max(3, Number.isFinite(rows) ? rows : 5));
    if (SIZES[q.get('size')]) o.size = q.get('size');
    const duo = parseInt(q.get('duo') || '', 10);
    if (duo > 0) o.duo = duo;
    o.see = q.get('bg') === 'see';
    o.kills = q.get('kills') !== '0';
    return o;
  }

  function query(o) {
    const q = new URLSearchParams({ style: o.style, pos: o.style === 'ticker' ? o.pos[0] : o.pos });
    if (o.style !== 'ticker') {
      q.set('rows', String(o.rows));
      q.set('size', o.size);
    }
    if (o.duo) q.set('duo', String(o.duo));
    if (o.see) q.set('bg', 'see');
    if (!o.kills) q.set('kills', '0');
    return q.toString();
  }

  function badge(s) {
    if (s.phase === 'live') return [s.currentGame ? `Game ${s.currentGame} of ${s.games}` : 'Live', 'live'];
    if (s.phase === 'review') return ['Under review', 'review'];
    if (s.phase === 'final') return ['Final', 'final'];
    return ['Dec 12', ''];
  }

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = String(text);
    return n;
  };

  // The rows to show: the top ones, plus the streamer's duo if it's lower.
  function pick(s, o, n) {
    const all = s.standings || [];
    const top = all.slice(0, n);
    const mine = o.duo && all.find((d) => d.id === o.duo);
    return mine && !top.includes(mine) ? [...top, null, mine] : top;
  }

  function listRows(s, o, n) {
    const ol = el('ol');
    for (const d of pick(s, o, n)) {
      if (!d) {
        ol.append(el('li', 'ov-gap', '• • •'));
        continue;
      }
      const me = d.id === o.duo;
      const li = el('li', `${d.rank === 1 ? 'ov-first' : ''}${me ? ' ov-me' : ''}`);
      const who = el('div', 'ov-who');
      const name = el('b', '', d.name);
      if (me) name.append(el('span', 'ov-you', 'YOU'));
      who.append(name);
      if (o.kills) who.append(el('span', '', `${d.kills} kill${d.kills === 1 ? '' : 's'}`));
      li.append(el('span', `ov-rank${d.rank <= 3 ? ` ov-r${d.rank}` : ''}`, d.rank), who, el('span', 'ov-pts', d.total));
      ol.append(li);
    }
    return ol;
  }

  // Draws the overlay into root. Returns quickly without redrawing if
  // nothing visible changed, so the ticker keeps scrolling smoothly.
  function render(root, s, o) {
    const scored = (s.published || []).length > 0;
    const [btext, bcls] = badge(s);
    const key = JSON.stringify([o, btext, scored, pick(s, o, o.style === 'ticker' ? 10 : o.rows)]);
    if (root.dataset.key === key) return;
    root.dataset.key = key;
    root.textContent = '';
    const op = o.see ? 0.55 : 0.88;

    if (o.style === 'ticker') {
      const bar = el('section', `ov ov-ticker ${o.pos[0] === 't' ? 'ov-top' : 'ov-bottom'}`);
      bar.style.setProperty('--op', op);
      const label = el('div', 'ov-tlabel', 'Vibesmas');
      label.append(el('small', `ov-badge ${bcls}`, btext));
      const run = el('div', 'ov-run');
      const items = [];
      if (!scored) items.push(el('span', '', 'Scores appear after game 1 · Full standings at vibesbyvince.com/vibesmas'));
      else {
        for (const d of pick(s, o, 10)) {
          if (!d) continue;
          const it = el('span', d.id === o.duo ? 'ov-me' : '');
          it.append(el('b', '', d.rank), `${d.name} · ${d.total} pts${o.kills ? ` · ${d.kills} kills` : ''}`);
          items.push(it);
        }
      }
      if (scored) {
        // two copies side by side, so the loop has no gap
        const one = el('div', 'ov-copy');
        one.append(...items);
        run.append(one, one.cloneNode(true));
        run.style.animationDuration = `${Math.max(20, items.length * 5)}s`;
      } else {
        run.classList.add('ov-still');
        run.append(...items);
      }
      bar.append(label, run);
      root.append(bar);
      return;
    }

    const panel = el('section', `ov ov-${o.style} ov-${o.pos}`);
    panel.style.setProperty('--op', op);
    panel.style.transform = `scale(${SIZES[o.size]})`;
    panel.setAttribute('aria-label', 'Vibesmas leaderboard');
    const b = el('span', `ov-badge ${bcls}`, btext);
    if (o.style === 'full') {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'ov-lights');
      svg.setAttribute('viewBox', '0 0 460 30');
      svg.setAttribute('aria-hidden', 'true');
      svg.innerHTML = LIGHTS;
      const inner = el('div', 'ov-inner');
      const head = el('div', 'ov-head');
      const h = el('h1');
      h.append('Vibesmas', el('br'), 'Leaderboard');
      head.append(h, b);
      inner.append(head, el('div', 'ov-cane'));
      inner.append(scored ? listRows(s, o, o.rows) : el('p', 'ov-empty', 'Scores appear after game 1.'));
      const foot = el('p', 'ov-foot', 'Full standings at ');
      foot.append(el('b', '', 'vibesbyvince.com/vibesmas'));
      inner.append(foot);
      panel.append(svg, inner);
    } else {
      const head = el('div', 'ov-chead', 'Vibesmas');
      head.append(b);
      panel.append(head, scored ? listRows(s, o, o.rows) : el('p', 'ov-empty', 'Scores appear after game 1.'));
    }
    root.append(panel);
  }

  window.VibesmasOverlay = { parse, query, render, SIZES };
})();
