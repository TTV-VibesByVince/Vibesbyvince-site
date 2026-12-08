// VibesByVince — Vibesmas score entry and mod codes.
//
// Vince (/api/vibesmas/admin/…) and mods (/api/vibesmas/mod/…) share the same
// score routes: scorestate, score, publish. Each duo's result is saved on its
// own with a "rev" that changes on every save, so people scoring at the same
// time can't overwrite each other without seeing it first.
//
// Split storm: a game can have 1 to MAX_CIRCLES circles, each with its own
// winner. Up to that many duos can share 1st place (10 points each); every
// other place stays unique, as the end-of-match screens show it.
//
// Mods sign in with a code Vince creates in the admin. Only a hash of each
// code is stored. A code can only read and write scores, stops working when
// Vince removes it, and expires on its own at MOD_CODES_END.

import { json } from './calendar.js';

export const MOD_CODES_END = '2026-12-15T07:00:00Z'; // end of Dec 14, MST
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L
const CODE_LENGTH = 10;
const MAX_MODS = 10;
export const MAX_CIRCLES = 4;
const MAX_FAILS = 10; // wrong codes per connection…
const FAIL_WINDOW_MS = 15 * 60000; // …in this long

const nowIso = () => new Date().toISOString();

export async function scoreTables(d) {
  await d.batch([
    d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_mods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      code_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    )`),
    d.prepare('CREATE TABLE IF NOT EXISTS vibesmas_mod_fails (ip_hash TEXT NOT NULL, at TEXT NOT NULL)'),
    d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_score_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      text TEXT NOT NULL
    )`),
  ]);
  for (const [table, col] of [
    ['vibesmas_scores', 'rev INTEGER NOT NULL DEFAULT 1'],
    ['vibesmas_scores', 'by_name TEXT'],
    ['vibesmas_games', 'circles INTEGER NOT NULL DEFAULT 1'],
  ]) {
    try {
      await d.prepare(`ALTER TABLE ${table} ADD COLUMN ${col}`).run();
    } catch {}
  }
}

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newCode() {
  let out = '';
  while (out.length < CODE_LENGTH) {
    for (const b of crypto.getRandomValues(new Uint8Array(32))) {
      // skip the top few values so every letter is equally likely
      if (b < 248 && out.length < CODE_LENGTH) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

const hashCode = (code) => sha256Hex(`vibesmas-mod:${code}`);
const newRev = () => (crypto.getRandomValues(new Uint32Array(1))[0] >>> 1) + 1;

async function body(request) {
  try {
    const b = await request.json();
    return b && typeof b === 'object' ? b : {};
  } catch {
    return {};
  }
}

// ---------- mod codes (Vince only) ----------

export async function modsRoute(request, d, log) {
  if (request.method === 'GET') {
    const { results } = await d.prepare('SELECT id, name, created_at, last_login_at FROM vibesmas_mods ORDER BY id').all();
    return json({ mods: results || [], end: MOD_CODES_END });
  }
  if (request.method !== 'POST') return json({ error: 'not_found' }, 404);
  const b = await body(request);
  if (b.action === 'remove') {
    const row = await d.prepare('SELECT * FROM vibesmas_mods WHERE id = ?').bind(Number(b.id)).first();
    if (!row) return json({ error: 'not_found' }, 404);
    await d.prepare('DELETE FROM vibesmas_mods WHERE id = ?').bind(row.id).run();
    await log(`removed ${row.name}'s mod code`);
    return json({ ok: true });
  }
  if (b.action !== 'add') return json({ error: 'bad_request' }, 400);
  const name = String(b.name || '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!name || name.length > 24) return json({ error: 'mod_name' }, 400);
  const { results } = await d.prepare('SELECT name FROM vibesmas_mods').all();
  if (results.length >= MAX_MODS) return json({ error: 'too_many_mods' }, 409);
  if (results.some((r) => r.name.toLowerCase() === name.toLowerCase())) return json({ error: 'mod_taken' }, 409);
  const code = newCode();
  await d.prepare('INSERT INTO vibesmas_mods (name, code_hash, created_at) VALUES (?, ?, ?)').bind(name, await hashCode(code), nowIso()).run();
  await log(`made a mod code for ${name}`);
  return json({ ok: true, name, code: `${code.slice(0, 5)}-${code.slice(5)}` }, 201);
}

// ---------- mod sign-in ----------

// The code is sent in a header on every request. Returns the mod or an error.
async function requireMod(request, env, d) {
  if (Date.now() > Date.parse(MOD_CODES_END)) return json({ error: 'codes_ended' }, 401);
  const ip = request.headers.get('cf-connecting-ip') || 'unknown';
  const ipHash = (await sha256Hex(`vibesmas-mod:${ip}:${env.TWITCH_CLIENT_SECRET || ''}`)).slice(0, 32);
  const since = new Date(Date.now() - FAIL_WINDOW_MS).toISOString();
  const fails = await d.prepare('SELECT COUNT(*) AS n FROM vibesmas_mod_fails WHERE ip_hash = ? AND at > ?').bind(ipHash, since).first();
  if (fails && fails.n >= MAX_FAILS) return json({ error: 'too_many_tries' }, 429);

  const code = String(request.headers.get('x-mod-code') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const mod = code.length === CODE_LENGTH ? await d.prepare('SELECT id, name FROM vibesmas_mods WHERE code_hash = ?').bind(await hashCode(code)).first() : null;
  if (mod) return mod;
  await d.batch([
    d.prepare('DELETE FROM vibesmas_mod_fails WHERE at < ?').bind(since),
    d.prepare('INSERT INTO vibesmas_mod_fails (ip_hash, at) VALUES (?, ?)').bind(ipHash, nowIso()),
  ]);
  return json({ error: 'bad_code' }, 401);
}

export async function modRoute(request, env, url, d, opts) {
  const mod = await requireMod(request, env, d);
  if (mod instanceof Response) return mod;
  const sub = url.pathname.slice('/api/vibesmas/mod/'.length);
  if (sub === 'login' && request.method === 'POST') {
    await d.prepare('UPDATE vibesmas_mods SET last_login_at = ? WHERE id = ?').bind(nowIso(), mod.id).run();
    return json({ ok: true, name: mod.name });
  }
  return (await scoreRoute(request, sub, d, { ...opts, actor: mod.name, isMod: true })) || json({ error: 'not_found' }, 404);
}

// ---------- scores (Vince and mods) ----------

const result = (s) => (s ? `#${s.placement}, ${s.kills} kill${s.kills === 1 ? '' : 's'}` : 'no score');

// opts: { actor, isMod, gameCount, start, phase(), purge(), log(actor, text) }
// Returns null when the address isn't one of the score routes.
export async function scoreRoute(request, sub, d, opts) {
  const method = request.method;
  if (sub === 'scorestate' && method === 'GET') {
    const [duos, scores, games, log, phase] = await Promise.all([
      d.prepare("SELECT id, name, p1_epic, p2_epic FROM vibesmas_duos WHERE status = 'approved' ORDER BY name COLLATE NOCASE").all(),
      d.prepare('SELECT game, duo_id, placement, kills, rev, by_name FROM vibesmas_scores').all(),
      d.prepare('SELECT game, published, circles FROM vibesmas_games').all(),
      d.prepare('SELECT id, at, actor, text FROM vibesmas_score_log ORDER BY id DESC LIMIT 40').all(),
      opts.phase(),
    ]);
    return json({
      me: opts.actor,
      gameCount: opts.gameCount,
      maxCircles: MAX_CIRCLES,
      locked: !!opts.isMod && phase === 'final',
      duos: duos.results || [],
      scores: scores.results || [],
      games: games.results || [],
      log: log.results || [],
    });
  }

  if (!['score', 'publish', 'circles'].includes(sub) || method !== 'POST') return null;
  if (opts.isMod && (await opts.phase()) === 'final') return json({ error: 'final' }, 403);
  const b = await body(request);
  const game = Number(b.game);
  if (!Number.isInteger(game) || game < 1 || game > opts.gameCount) return json({ error: 'bad_game' }, 400);
  const slog = (text) => d.prepare('INSERT INTO vibesmas_score_log (at, actor, text) VALUES (?, ?, ?)').bind(nowIso(), opts.actor, text).run();

  const gameRow = await d.prepare('SELECT published, circles FROM vibesmas_games WHERE game = ?').bind(game).first();
  // places this game's scores take; null when they can't all be right
  const placesProblem = async (circles) => {
    const { results } = await d
      .prepare("SELECT s.placement FROM vibesmas_scores s JOIN vibesmas_duos d ON d.id = s.duo_id AND d.status = 'approved' WHERE s.game = ?")
      .bind(game)
      .all();
    const winners = results.filter((r) => r.placement === 1).length;
    const others = results.filter((r) => r.placement !== 1).map((r) => r.placement);
    if (winners > circles) return { error: 'too_many_winners', winners, circles, count: results.length };
    if (new Set(others).size !== others.length) return { error: 'duplicate_placement', count: results.length };
    return { count: results.length };
  };

  if (sub === 'circles') {
    const circles = Number(b.circles);
    if (!Number.isInteger(circles) || circles < 1 || circles > MAX_CIRCLES) return json({ error: 'bad_circles' }, 400);
    const before = (gameRow && gameRow.circles) || 1;
    if (circles === before) return json({ ok: true });
    // a public game must stay valid: no fewer circles than it has winners
    if (gameRow && gameRow.published) {
      const check = await placesProblem(circles);
      if (check.error === 'too_many_winners') return json(check, 409);
    }
    await d
      .prepare('INSERT INTO vibesmas_games (game, published, circles, updated_at) VALUES (?, 0, ?, ?) ON CONFLICT(game) DO UPDATE SET circles = excluded.circles, updated_at = excluded.updated_at')
      .bind(game, circles, nowIso())
      .run();
    const text = `set game ${game} to ${circles} storm circle${circles === 1 ? '' : 's'} (was ${before})`;
    await slog(text);
    await opts.log(opts.actor, text);
    await opts.purge();
    return json({ ok: true });
  }

  if (sub === 'publish') {
    const on = b.publish === true;
    if (on) {
      const check = await placesProblem((gameRow && gameRow.circles) || 1);
      if (!check.count) return json({ error: 'no_scores' }, 409);
      if (check.error) return json(check, 409);
    }
    await d
      .prepare('INSERT INTO vibesmas_games (game, published, updated_at) VALUES (?, ?, ?) ON CONFLICT(game) DO UPDATE SET published = excluded.published, updated_at = excluded.updated_at')
      .bind(game, on ? 1 : 0, nowIso())
      .run();
    const text = `${on ? 'published' : 'unpublished'} game ${game}`;
    await slog(text);
    await opts.log(opts.actor, text);
    await opts.purge();
    return json({ ok: true });
  }

  // one duo's result in one game
  const duo = await d.prepare("SELECT id, name FROM vibesmas_duos WHERE id = ? AND status = 'approved'").bind(Number(b.duo)).first();
  if (!duo) return json({ error: 'duo_gone' }, 404);
  const clear = b.placement === null;
  const { placement, kills } = b;
  if (!clear) {
    if (!Number.isInteger(placement) || placement < 1 || placement > 100) return json({ error: 'bad_placement' }, 400);
    if (!Number.isInteger(kills) || kills < 0 || kills > 99) return json({ error: 'bad_kills' }, 400);
  }
  const read = () => d.prepare('SELECT game, duo_id, placement, kills, rev, by_name FROM vibesmas_scores WHERE game = ? AND duo_id = ?').bind(game, duo.id).first();
  const base = Number(b.rev) || 0; // the version this person was looking at; 0 = empty
  const before = await read();
  const rev = newRev();
  let done;
  if (clear) {
    done = await d.prepare('DELETE FROM vibesmas_scores WHERE game = ? AND duo_id = ? AND rev = ?').bind(game, duo.id, base).run();
  } else if (base) {
    done = await d
      .prepare('UPDATE vibesmas_scores SET placement = ?, kills = ?, rev = ?, by_name = ? WHERE game = ? AND duo_id = ? AND rev = ?')
      .bind(placement, kills, rev, opts.actor, game, duo.id, base)
      .run();
  } else {
    done = await d
      .prepare('INSERT INTO vibesmas_scores (game, duo_id, placement, kills, rev, by_name) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(game, duo_id) DO NOTHING')
      .bind(game, duo.id, placement, kills, rev, opts.actor)
      .run();
  }
  const current = await read();
  if (!done.meta.changes) {
    // the same result already there is as good as saved
    const same = current ? !clear && current.placement === placement && current.kills === kills : clear;
    return same ? json({ ok: true, score: current }) : json({ error: 'conflict', score: current }, 409);
  }
  const after = clear ? null : { game, duo_id: duo.id, placement, kills, rev, by_name: opts.actor };
  await slog(`Game ${game}, ${duo.name}: ${result(after)}${before ? ` (was ${result(before)})` : ''}`);
  await opts.purge();
  return json({ ok: true, score: after });
}
