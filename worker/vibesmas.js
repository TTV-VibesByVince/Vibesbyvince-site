// VibesByVince — Vibesmas Tournament (/vibesmas).
//
// Public:
//   GET    /api/vibesmas                 roster, published scores, phase
//   POST   /api/vibesmas/signup          a duo signs up (waits for approval)
//   GET    /api/vibesmas/status?t=…      a duo's own sign-up, by its private key
//   PUT    /api/vibesmas/status?t=…      edit it (only while not approved)
//   DELETE /api/vibesmas/status?t=…      withdraw it
// Admin (Cloudflare Access + the same checks as the calendar admin):
//   GET    /api/vibesmas/admin/state
//   POST   /api/vibesmas/admin/add       Vince adds a team himself (approved,
//                                        works after sign-ups close)
//   POST   /api/vibesmas/admin/duo       approve / decline / reset / delete,
//                                        edit a team, remove one player
//   GET    /api/vibesmas/admin/scorestate, POST score / publish (one duo's
//                                        result, one game; vibesmas-scores.js)
//   GET    /api/vibesmas/admin/mods      mod codes; POST adds or removes one
//   POST   /api/vibesmas/admin/settings  phase, current game, outfit winner
//
// Mods (with a code): /api/vibesmas/mod/login, scorestate, score, publish
//
// Each duo gets a random private key when it signs up. Only a hash of the
// key is stored, so the key in the duo's status link can't be recovered
// from the database. New sign-ups are announced in a private Discord
// channel through the VIBESMAS_DISCORD_WEBHOOK secret (optional).
//
// Players without a partner can sign up alone ("free agents"). Vince pairs
// two of them in the admin, which creates an approved duo; both players'
// status links then show that duo.

import { db, requireAdmin, getSetting, setSetting, json } from './calendar.js';
import { appConfigured, appHelix } from './twitch-app.js';
import { proxied } from './streamteams.js';
import { scoreTables, modsRoute, modRoute, scoreRoute } from './vibesmas-scores.js';

export const TOURNAMENT = {
  start: '2026-12-12T17:00:00Z', // 9:00 AM PST / 10:00 AM MST
  regClose: '2026-12-06T06:59:59Z', // Sat Dec 5, 11:59:59 PM MST
  maxDuos: 40,
  games: 5,
  // duos can check in on their status page from 7:00 AM MST until 11:00 AM MST
  checkinOpen: '2026-12-12T14:00:00Z',
  checkinClose: '2026-12-12T18:00:00Z',
};
const PTS = { 1: 10, 2: 8, 3: 6, 4: 4, 5: 2 };
const PHASES = ['signups', 'live', 'review', 'final'];
const SIGNUPS_PER_DAY_PER_IP = 3;
const PUBLIC_CACHE_SECONDS = 15;
const EDIT_NOTIFY_MINUTES = 10; // see statusRoute

// ---------- database ----------

let ready = false;

async function vdb(env) {
  const d = await db(env); // also creates the shared settings table
  if (!d) return null;
  if (!ready) {
    await d.batch([
      d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_duos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        note TEXT,
        streams TEXT NOT NULL,
        p1_epic TEXT NOT NULL, p1_twitch TEXT, p1_discord TEXT,
        p2_epic TEXT NOT NULL, p2_twitch TEXT, p2_discord TEXT,
        token_hash TEXT NOT NULL UNIQUE,
        ip_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_scores (
        game INTEGER NOT NULL,
        duo_id INTEGER NOT NULL,
        placement INTEGER NOT NULL,
        kills INTEGER NOT NULL,
        PRIMARY KEY (game, duo_id)
      )`),
      d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_games (
        game INTEGER PRIMARY KEY,
        published INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      )`),
      d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_solo (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        status TEXT NOT NULL DEFAULT 'looking',
        epic TEXT NOT NULL,
        twitch TEXT,
        discord TEXT NOT NULL,
        streams INTEGER NOT NULL DEFAULT 0,
        note TEXT,
        duo_id INTEGER,
        token_hash TEXT NOT NULL UNIQUE,
        ip_hash TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )`),
      d.prepare(`CREATE TABLE IF NOT EXISTS vibesmas_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        at TEXT NOT NULL,
        actor TEXT NOT NULL,
        text TEXT NOT NULL
      )`),
    ]);
    // columns added after launch (ALTER fails harmlessly once they exist)
    try {
      await d.prepare('ALTER TABLE vibesmas_duos ADD COLUMN checked_in_at TEXT').run();
    } catch {}
    await scoreTables(d);
    ready = true;
  }
  return d;
}

// ---------- routing ----------

export async function handleVibesmas(request, env, url, ctx) {
  const path = url.pathname;
  const method = request.method;
  try {
    if (path.startsWith('/api/vibesmas/admin/')) {
      const admin = await requireAdmin(request, env);
      if (admin instanceof Response) return admin;
      const d = await vdb(env);
      if (!d) return json({ error: 'db_not_configured' }, 503);
      return await adminRoute(request, env, url, d, admin);
    }

    const d = await vdb(env);
    if (!d) return json({ error: 'db_not_configured' }, 503);

    if (path.startsWith('/api/vibesmas/mod/')) {
      const bad = method === 'GET' ? null : sameOrigin(request, url);
      if (bad) return bad;
      return await modRoute(request, env, url, d, scoreOpts(d));
    }

    if (path === '/api/vibesmas' && method === 'GET') return await publicState(env, d, ctx);
    if (path === '/api/vibesmas/signup' && method === 'POST') {
      const bad = sameOrigin(request, url);
      if (bad) return bad;
      return await signup(request, env, d, ctx);
    }
    if (path === '/api/vibesmas/live' && method === 'GET') return await liveRoute(env, d, ctx);
    if (path === '/api/vibesmas/status') {
      if (method !== 'GET') {
        const bad = sameOrigin(request, url);
        if (bad) return bad;
      }
      return await statusRoute(request, env, url, d, ctx);
    }
    return json({ error: 'not_found' }, 404);
  } catch (err) {
    console.error('vibesmas:', err);
    // details only for the admin page; the public gets a plain error
    const detail = path.startsWith('/api/vibesmas/admin/') ? { message: String(err && err.message ? err.message : err) } : {};
    return json({ error: 'server_error', ...detail }, 500);
  }
}

function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  if (!origin || origin !== url.origin) return json({ error: 'bad_origin' }, 403);
  return null;
}

// ---------- helpers ----------

const nowIso = () => new Date().toISOString();

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function clean(v, max) {
  return String(v == null ? '' : v)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max + 1);
}

const lower = (s) => (s ? s.toLowerCase() : s);

function regOpen(now = Date.now()) {
  return now <= Date.parse(TOURNAMENT.regClose);
}

async function log(d, actor, text) {
  await d.prepare('INSERT INTO vibesmas_log (at, actor, text) VALUES (?, ?, ?)').bind(nowIso(), actor, text).run();
}

// What the score routes (vibesmas-scores.js) need from here.
function scoreOpts(d) {
  return {
    gameCount: TOURNAMENT.games,
    phase: async () => (await readSettings(d)).phase,
    purge: purgePublic,
    log: (actor, text) => log(d, actor, text),
  };
}

async function approvedCount(d) {
  const r = await d.prepare("SELECT COUNT(*) AS n FROM vibesmas_duos WHERE status = 'approved'").first();
  return r ? r.n : 0;
}

// Points for one game result.
export function points(placement, kills) {
  return (PTS[placement] || 0) + kills;
}

// ---------- validation ----------

const TWITCH_RE = /^[A-Za-z0-9_]{4,25}$/;
const DISCORD_RE = /^[A-Za-z0-9_.]{2,32}$/;

function validateDuo(b) {
  if (!b || typeof b !== 'object') return { error: 'bad_request' };
  if (b.website) return { error: 'bad_request' }; // honeypot field bots fill in

  const name = clean(b.name, 32);
  if (name.length < 2) return { error: 'name_required' };
  if (name.length > 32) return { error: 'name_too_long' };

  const streams = ['p1', 'p2', 'both'].includes(b.streams) ? b.streams : null;
  if (!streams) return { error: 'streamer_required' };

  const players = [b.p1 || {}, b.p2 || {}].map((p, i) => {
    const n = i + 1;
    const epic = clean(p.epic, 16);
    const twitch = clean(p.twitch, 25).replace(/^@/, '').replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '');
    const discord = clean(p.discord, 32).replace(/^@/, '');
    return { n, epic, twitch, discord };
  });

  for (const p of players) {
    if (p.epic.length < 3 || p.epic.length > 16) return { error: 'epic_required', player: p.n };
    if (p.twitch && !TWITCH_RE.test(p.twitch)) return { error: 'twitch_invalid', player: p.n };
    if (p.discord && !DISCORD_RE.test(p.discord)) return { error: 'discord_invalid', player: p.n };
  }
  const mustStream = streams === 'both' ? [0, 1] : [streams === 'p1' ? 0 : 1];
  for (const i of mustStream) {
    if (!players[i].twitch) return { error: 'twitch_required', player: i + 1 };
  }
  if (!players[0].discord && !players[1].discord) return { error: 'discord_required' };
  if (lower(players[0].epic) === lower(players[1].epic)) return { error: 'same_player' };
  if (players[0].twitch && lower(players[0].twitch) === lower(players[1].twitch)) return { error: 'same_player' };
  if (!b.age21 || !b.streamVod || !b.rules) return { error: 'confirm_required' };

  return {
    duo: {
      name,
      streams,
      p1_epic: players[0].epic, p1_twitch: players[0].twitch || null, p1_discord: players[0].discord || null,
      p2_epic: players[1].epic, p2_twitch: players[1].twitch || null, p2_discord: players[1].discord || null,
    },
  };
}

// Duo name and players must not already be on another active sign-up.
async function checkConflicts(d, duo, exceptId = 0, exceptSolo = []) {
  const { results } = await d
    .prepare("SELECT id, name, p1_epic, p2_epic, p1_twitch, p2_twitch FROM vibesmas_duos WHERE status != 'declined' AND id != ?")
    .bind(exceptId)
    .all();
  const myEpics = [lower(duo.p1_epic), lower(duo.p2_epic)];
  const myTwitch = [lower(duo.p1_twitch), lower(duo.p2_twitch)].filter(Boolean);
  for (const r of results || []) {
    if (lower(r.name) === lower(duo.name)) return { error: 'name_taken' };
    const epics = [lower(r.p1_epic), lower(r.p2_epic)];
    const twitch = [lower(r.p1_twitch), lower(r.p2_twitch)].filter(Boolean);
    for (let i = 0; i < 2; i++) {
      if (epics.includes(myEpics[i])) return { error: 'player_taken', player: i + 1 };
    }
    if (myTwitch.some((t) => twitch.includes(t))) {
      return { error: 'player_taken', player: lower(duo.p1_twitch) && twitch.includes(lower(duo.p1_twitch)) ? 1 : 2 };
    }
  }
  const { results: solos } = await d
    .prepare("SELECT id, epic, twitch FROM vibesmas_solo WHERE status = 'looking' AND id NOT IN (?, ?)")
    .bind(exceptSolo[0] || 0, exceptSolo[1] || 0)
    .all();
  for (const r of solos || []) {
    for (let i = 0; i < 2; i++) {
      if (lower(r.epic) === myEpics[i] || (r.twitch && lower(r.twitch) === lower(duo[`p${i + 1}_twitch`]))) {
        return { error: 'player_looking', player: i + 1 };
      }
    }
  }
  return null;
}

// A free agent must not already be in a duo or looking twice.
async function checkSoloConflicts(d, solo, exceptId = 0) {
  const { results: duos } = await d
    .prepare("SELECT p1_epic, p2_epic, p1_twitch, p2_twitch FROM vibesmas_duos WHERE status != 'declined'")
    .all();
  for (const r of duos || []) {
    if ([lower(r.p1_epic), lower(r.p2_epic)].includes(lower(solo.epic))) return { error: 'player_taken', player: 1 };
    if (solo.twitch && [lower(r.p1_twitch), lower(r.p2_twitch)].includes(lower(solo.twitch))) return { error: 'player_taken', player: 1 };
  }
  const { results: solos } = await d.prepare("SELECT epic, twitch FROM vibesmas_solo WHERE status = 'looking' AND id != ?").bind(exceptId).all();
  for (const r of solos || []) {
    if (lower(r.epic) === lower(solo.epic) || (solo.twitch && r.twitch && lower(r.twitch) === lower(solo.twitch))) {
      return { error: 'already_looking' };
    }
  }
  return null;
}

function validateSolo(b) {
  if (!b || typeof b !== 'object') return { error: 'bad_request' };
  if (b.website) return { error: 'bad_request' };
  const p = b.player || {};
  const epic = clean(p.epic, 16);
  const twitch = clean(p.twitch, 25).replace(/^@/, '').replace(/^https?:\/\/(www\.)?twitch\.tv\//i, '');
  const discord = clean(p.discord, 32).replace(/^@/, '');
  const streams = b.streams === true;
  if (epic.length < 3 || epic.length > 16) return { error: 'epic_required', player: 1 };
  if (twitch && !TWITCH_RE.test(twitch)) return { error: 'twitch_invalid', player: 1 };
  if (streams && !twitch) return { error: 'twitch_required', player: 1 };
  if (!discord) return { error: 'solo_discord_required' };
  if (!DISCORD_RE.test(discord)) return { error: 'discord_invalid', player: 1 };
  if (!b.age21 || !b.streamVod || !b.rules) return { error: 'confirm_required' };
  return { solo: { epic, twitch: twitch || null, discord, streams: streams ? 1 : 0, note: clean(b.note, 140) || null } };
}

// Both Twitch names (when given) must be real channels. Skipped if the
// Twitch app keys aren't configured or Twitch is unreachable.
async function checkTwitch(env, duo) {
  if (!appConfigured(env)) return null;
  const names = [duo.p1_twitch, duo.p2_twitch].filter(Boolean);
  if (!names.length) return null;
  let found;
  try {
    const res = await appHelix(env, `/users?${names.map((n) => `login=${encodeURIComponent(n.toLowerCase())}`).join('&')}`);
    found = new Set((res.data || []).map((u) => u.login.toLowerCase()));
  } catch {
    return null;
  }
  if (duo.p1_twitch && !found.has(duo.p1_twitch.toLowerCase())) return { error: 'twitch_not_found', player: 1 };
  if (duo.p2_twitch && !found.has(duo.p2_twitch.toLowerCase())) return { error: 'twitch_not_found', player: 2 };
  return null;
}

// ---------- Discord notification ----------

function discordSafe(s) {
  return String(s || '').replace(/([\\*_~`|>#\[\]()@])/g, '\\$1');
}

function playerLine(epic, twitch, discord) {
  const bits = [`Epic **${discordSafe(epic)}**`];
  if (twitch) bits.push(`Twitch ${discordSafe(twitch)}`);
  if (discord) bits.push(`Discord ${discordSafe(discord)}`);
  return bits.join(' · ');
}

function notify(env, ctx, origin, title, duo) {
  const hook = env.VIBESMAS_DISCORD_WEBHOOK;
  if (!hook || !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(hook)) return;
  const content = [
    `🎄 **${title}: ${discordSafe(duo.name)}**`,
    `Player 1: ${playerLine(duo.p1_epic, duo.p1_twitch, duo.p1_discord)}`,
    `Player 2: ${playerLine(duo.p2_epic, duo.p2_twitch, duo.p2_discord)}`,
    `Review it: ${origin}/vibesmas/admin`,
  ].join('\n');
  const send = fetch(hook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  }).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(send);
}

function notifySolo(env, ctx, origin, title, x) {
  const hook = env.VIBESMAS_DISCORD_WEBHOOK;
  if (!hook || !/^https:\/\/(discord|discordapp)\.com\/api\/webhooks\//.test(hook)) return;
  const content = [
    `🎄 **${title}**`,
    `${playerLine(x.epic, x.twitch, x.discord)}${x.streams ? ' · will stream' : ''}`,
    x.note ? `Note: ${discordSafe(x.note)}` : '',
    `Pair them up: ${origin}/vibesmas/admin`,
  ].filter(Boolean).join('\n');
  const send = fetch(hook, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  }).catch(() => {});
  if (ctx && ctx.waitUntil) ctx.waitUntil(send);
}

// ---------- public state ----------

let liveCache = { at: 0, key: '', set: new Set() };

async function liveLogins(env, logins) {
  if (!appConfigured(env) || !logins.length) return new Set();
  const key = logins.slice().sort().join(',');
  if (liveCache.key === key && Date.now() - liveCache.at < 60000) return liveCache.set;
  const set = new Set();
  try {
    for (let i = 0; i < logins.length; i += 100) {
      const chunk = logins.slice(i, i + 100);
      const res = await appHelix(env, `/streams?first=100&${chunk.map((l) => `user_login=${encodeURIComponent(l)}`).join('&')}`);
      for (const s of res.data || []) set.add(String(s.user_login).toLowerCase());
    }
  } catch {
    return liveCache.set;
  }
  liveCache = { at: Date.now(), key, set };
  return set;
}

function publicPlayers(r) {
  const streamers = r.streams === 'both' ? [1, 2] : [r.streams === 'p1' ? 1 : 2];
  return [1, 2].map((n) => {
    const twitch = r[`p${n}_twitch`];
    return {
      name: twitch || r[`p${n}_epic`],
      twitch: twitch || null,
      streams: streamers.includes(n),
    };
  });
}

// Standings from the published games only (or all saved games for admin).
function standings(duos, scores, publishedGames) {
  const rows = duos.map((r) => ({
    id: r.id,
    name: r.name,
    games: Array(TOURNAMENT.games).fill(null),
    total: 0,
    kills: 0,
  }));
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const s of scores) {
    if (!publishedGames.includes(s.game)) continue;
    const row = byId.get(s.duo_id);
    if (!row || s.game < 1 || s.game > TOURNAMENT.games) continue;
    const pts = points(s.placement, s.kills);
    row.games[s.game - 1] = { place: s.placement, kills: s.kills, pts };
    row.total += pts;
    row.kills += s.kills;
  }
  rows.sort((a, b) => b.total - a.total || b.kills - a.kills || a.name.localeCompare(b.name));
  let prev = null;
  rows.forEach((r, i) => {
    r.rank = prev && prev.total === r.total && prev.kills === r.kills ? prev.rank : i + 1;
    prev = r;
  });
  return rows;
}

async function readSettings(d) {
  const [phase, currentGame, outfit, reviewUntil] = await Promise.all([
    getSetting(d, 'vibesmas_phase'),
    getSetting(d, 'vibesmas_current_game'),
    getSetting(d, 'vibesmas_outfit'),
    getSetting(d, 'vibesmas_review_until'),
  ]);
  return {
    phase: PHASES.includes(phase) ? phase : 'signups',
    currentGame: currentGame ? Number(currentGame) : null,
    outfitWinner: outfit || null,
    reviewUntil: reviewUntil || null,
  };
}

async function publicState(env, d, ctx) {
  const cache = caches.default;
  const cacheKey = new Request('https://vibesbyvince.com/__cache/vibesmas/state/v1');
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const [{ results: duos }, { results: scores }, { results: games }, settings, lookingRow] = await Promise.all([
    d.prepare("SELECT * FROM vibesmas_duos WHERE status = 'approved' ORDER BY created_at").all(),
    d.prepare('SELECT * FROM vibesmas_scores').all(),
    d.prepare('SELECT game, circles FROM vibesmas_games WHERE published = 1').all(),
    readSettings(d),
    d.prepare("SELECT COUNT(*) AS n FROM vibesmas_solo WHERE status = 'looking'").first(),
  ]);
  const published = (games || []).map((g) => g.game).sort((a, b) => a - b);
  // games where the storm split: { "2": 3 } = game 2 had 3 circles (3 possible winners)
  const split = {};
  for (const g of games || []) if (g.circles > 1) split[g.game] = g.circles;

  const streamerLogins = [];
  for (const r of duos || []) {
    for (const p of publicPlayers(r)) if (p.streams && p.twitch) streamerLogins.push(p.twitch.toLowerCase());
  }
  const live = await liveLogins(env, streamerLogins);

  const roster = (duos || []).map((r) => {
    const players = publicPlayers(r).map((p) => ({ ...p, live: !!(p.twitch && live.has(p.twitch.toLowerCase())) }));
    return { id: r.id, name: r.name, players };
  });
  const rosterById = new Map(roster.map((r) => [r.id, r]));
  const table = standings(duos || [], scores || [], published).map((s) => ({ ...s, players: rosterById.get(s.id).players }));
  const mvp = highlights(table);

  const now = Date.now();
  const body = {
    now: new Date(now).toISOString(),
    start: TOURNAMENT.start,
    regClose: TOURNAMENT.regClose,
    maxDuos: TOURNAMENT.maxDuos,
    games: TOURNAMENT.games,
    approved: roster.length,
    lookingForPartner: lookingRow ? lookingRow.n : 0,
    regOpen: regOpen(now) && roster.length < TOURNAMENT.maxDuos,
    ...settings,
    published,
    split,
    standings: table,
    mvp,
  };
  const res = json(body, 200, `public, max-age=${PUBLIC_CACHE_SECONDS}`);
  ctx && ctx.waitUntil && ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}

async function purgePublic() {
  try {
    await caches.default.delete(new Request('https://vibesbyvince.com/__cache/vibesmas/state/v1'));
  } catch {}
}

// ---------- sign-up ----------

async function signup(request, env, d, ctx) {
  if (!regOpen()) return json({ error: 'registration_closed' }, 409);
  if ((await approvedCount(d)) >= TOURNAMENT.maxDuos) return json({ error: 'full' }, 409);

  const body = await readJson(request);

  // A few sign-ups a day per network, to stop spam filling the queue.
  const ip = request.headers.get('cf-connecting-ip') || '';
  const ipHash = ip ? (await sha256Hex(`vibesmas:${ip}:${env.TWITCH_CLIENT_SECRET || ''}`)).slice(0, 32) : null;
  if (ipHash) {
    const since = new Date(Date.now() - 86400000).toISOString();
    const r = await d
      .prepare('SELECT (SELECT COUNT(*) FROM vibesmas_duos WHERE ip_hash = ?1 AND created_at > ?2) + (SELECT COUNT(*) FROM vibesmas_solo WHERE ip_hash = ?1 AND created_at > ?2) AS n')
      .bind(ipHash, since)
      .first();
    if (r && r.n >= SIGNUPS_PER_DAY_PER_IP) return json({ error: 'too_many' }, 429);
  }

  if (body && body.solo === true) return await signupSolo(env, d, ctx, request, body, ipHash);

  const v = validateDuo(body);
  if (v.error) return json(v, 400);
  const conflict = await checkConflicts(d, v.duo);
  if (conflict) return json(conflict, 409);
  const tw = await checkTwitch(env, v.duo);
  if (tw) return json(tw, 400);

  const token = newToken();
  const t = nowIso();
  const x = v.duo;
  await d
    .prepare(`INSERT INTO vibesmas_duos (name, status, streams, p1_epic, p1_twitch, p1_discord, p2_epic, p2_twitch, p2_discord, token_hash, ip_hash, created_at, updated_at)
      VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(x.name, x.streams, x.p1_epic, x.p1_twitch, x.p1_discord, x.p2_epic, x.p2_twitch, x.p2_discord, await sha256Hex(token), ipHash, t, t)
    .run();
  await log(d, 'sign-up', `${x.name} signed up`);
  notify(env, ctx, new URL(request.url).origin, 'New Vibesmas sign-up', x);
  return json({ ok: true, token }, 201);
}

async function signupSolo(env, d, ctx, request, body, ipHash) {
  const v = validateSolo(body);
  if (v.error) return json(v, 400);
  const x = v.solo;
  const conflict = await checkSoloConflicts(d, x);
  if (conflict) return json(conflict, 409);
  const tw = await checkTwitch(env, { p1_twitch: x.twitch });
  if (tw) return json(tw, 400);
  const token = newToken();
  const t = nowIso();
  await d
    .prepare(`INSERT INTO vibesmas_solo (status, epic, twitch, discord, streams, note, token_hash, ip_hash, created_at, updated_at)
      VALUES ('looking', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(x.epic, x.twitch, x.discord, x.streams, x.note, await sha256Hex(token), ipHash, t, t)
    .run();
  await log(d, 'sign-up', `${x.epic} is looking for a partner`);
  notifySolo(env, ctx, new URL(request.url).origin, 'New free agent looking for a Vibesmas partner', x);
  await purgePublic();
  return json({ ok: true, token, solo: true }, 201);
}

function soloView(r) {
  return {
    status: r.status,
    epic: r.epic,
    twitch: r.twitch || '',
    discord: r.discord,
    streams: !!r.streams,
    note: r.note || '',
    createdAt: r.created_at,
    canEdit: r.status === 'looking' && regOpen(),
  };
}

// ---------- a duo's own status page ----------

function ownView(r) {
  return {
    name: r.name,
    status: r.status,
    note: r.note || null,
    streams: r.streams,
    p1: { epic: r.p1_epic, twitch: r.p1_twitch || '', discord: r.p1_discord || '' },
    p2: { epic: r.p2_epic, twitch: r.p2_twitch || '', discord: r.p2_discord || '' },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    canEdit: r.status !== 'approved' && regOpen(),
    checkedInAt: r.checked_in_at || null,
    checkinOpen: r.status === 'approved' && checkinOpen(),
    checkinOpens: TOURNAMENT.checkinOpen,
    checkinCloses: TOURNAMENT.checkinClose,
  };
}

async function statusRoute(request, env, url, d, ctx) {
  const token = url.searchParams.get('t') || '';
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return json({ error: 'not_found' }, 404);
  const hash = await sha256Hex(token);
  let row = await d.prepare('SELECT * FROM vibesmas_duos WHERE token_hash = ?').bind(hash).first();
  let pairedFrom = false;
  if (!row) {
    const solo = await d.prepare('SELECT * FROM vibesmas_solo WHERE token_hash = ?').bind(hash).first();
    if (!solo) return json({ error: 'not_found' }, 404);
    const duo = solo.status === 'paired' && solo.duo_id ? await d.prepare('SELECT * FROM vibesmas_duos WHERE id = ?').bind(solo.duo_id).first() : null;
    if (!duo) return await soloStatus(request, env, url, d, ctx, solo);
    row = duo;
    pairedFrom = true;
  }

  if (request.method === 'GET') return json({ duo: { ...ownView(row), ...(pairedFrom ? { canEdit: false, paired: true } : {}) } });

  if (pairedFrom && (request.method === 'PUT' || request.method === 'DELETE')) return json({ error: 'paired_locked' }, 409);

  if (request.method === 'PUT') {
    if (row.status === 'approved') return json({ error: 'locked' }, 409);
    if (!regOpen()) return json({ error: 'registration_closed' }, 409);
    const v = validateDuo(await readJson(request));
    if (v.error) return json(v, 400);
    const conflict = await checkConflicts(d, v.duo, row.id);
    if (conflict) return json(conflict, 409);
    const tw = await checkTwitch(env, v.duo);
    if (tw) return json(tw, 400);
    const x = v.duo;
    await d
      .prepare(`UPDATE vibesmas_duos SET name = ?, status = 'pending', streams = ?, p1_epic = ?, p1_twitch = ?, p1_discord = ?,
        p2_epic = ?, p2_twitch = ?, p2_discord = ?, updated_at = ? WHERE id = ?`)
      .bind(x.name, x.streams, x.p1_epic, x.p1_twitch, x.p1_discord, x.p2_epic, x.p2_twitch, x.p2_discord, nowIso(), row.id)
      .run();
    await log(d, 'sign-up', `${x.name} edited their sign-up`);
    // At most one Discord post per team every EDIT_NOTIFY_MINUTES, so a
    // status link can't be used to flood the channel. A declined team
    // sending its sign-up again is always announced.
    const recent = Date.now() - Date.parse(row.updated_at) < EDIT_NOTIFY_MINUTES * 60000;
    if (row.status === 'declined' || !recent) {
      notify(env, ctx, url.origin, row.status === 'declined' ? 'Vibesmas sign-up sent again' : 'Vibesmas sign-up edited', x);
    }
    const updated = await d.prepare('SELECT * FROM vibesmas_duos WHERE id = ?').bind(row.id).first();
    return json({ duo: ownView(updated) });
  }

  if (request.method === 'POST') {
    const b = (await readJson(request)) || {};
    if (row.status !== 'approved') return json({ error: 'not_approved' }, 409);
    if (!checkinOpen()) return json({ error: 'checkin_closed' }, 409);
    const at = b.checkin === false ? null : nowIso();
    await d.prepare('UPDATE vibesmas_duos SET checked_in_at = ? WHERE id = ?').bind(at, row.id).run();
    await log(d, 'check-in', at ? `${row.name} checked in` : `${row.name} undid their check-in`);
    const updated = await d.prepare('SELECT * FROM vibesmas_duos WHERE id = ?').bind(row.id).first();
    return json({ duo: ownView(updated) });
  }

  if (request.method === 'DELETE') {
    if (Date.now() >= Date.parse(TOURNAMENT.start)) return json({ error: 'locked' }, 409);
    await d.batch([
      d.prepare('DELETE FROM vibesmas_scores WHERE duo_id = ?').bind(row.id),
      d.prepare('DELETE FROM vibesmas_duos WHERE id = ?').bind(row.id),
    ]);
    await log(d, 'sign-up', `${row.name} withdrew`);
    if (row.status === 'approved') await purgePublic();
    return json({ ok: true });
  }

  return json({ error: 'not_found' }, 404);
}

async function soloStatus(request, env, url, d, ctx, solo) {
  if (request.method === 'GET') return json({ solo: soloView(solo) });

  if (request.method === 'PUT') {
    if (solo.status !== 'looking') return json({ error: 'locked' }, 409);
    if (!regOpen()) return json({ error: 'registration_closed' }, 409);
    const v = validateSolo(await readJson(request));
    if (v.error) return json(v, 400);
    const x = v.solo;
    const conflict = await checkSoloConflicts(d, x, solo.id);
    if (conflict) return json(conflict, 409);
    const tw = await checkTwitch(env, { p1_twitch: x.twitch });
    if (tw) return json(tw, 400);
    await d
      .prepare('UPDATE vibesmas_solo SET epic = ?, twitch = ?, discord = ?, streams = ?, note = ?, updated_at = ? WHERE id = ?')
      .bind(x.epic, x.twitch, x.discord, x.streams, x.note, nowIso(), solo.id)
      .run();
    await log(d, 'sign-up', `${x.epic} edited their free-agent sign-up`);
    const updated = await d.prepare('SELECT * FROM vibesmas_solo WHERE id = ?').bind(solo.id).first();
    return json({ solo: soloView(updated) });
  }

  if (request.method === 'DELETE') {
    await d.prepare('DELETE FROM vibesmas_solo WHERE id = ?').bind(solo.id).run();
    await log(d, 'sign-up', `${solo.epic} stopped looking for a partner`);
    await purgePublic();
    return json({ ok: true });
  }

  if (request.method === 'POST') return json({ error: 'not_approved' }, 409);
  return json({ error: 'not_found' }, 404);
}

// ---------- admin ----------

function adminDuo(r) {
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    note: r.note || '',
    streams: r.streams,
    p1: { epic: r.p1_epic, twitch: r.p1_twitch || '', discord: r.p1_discord || '' },
    p2: { epic: r.p2_epic, twitch: r.p2_twitch || '', discord: r.p2_discord || '' },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    checkedInAt: r.checked_in_at || null,
  };
}

async function adminRoute(request, env, url, d, admin) {
  const sub = url.pathname.slice('/api/vibesmas/admin/'.length);
  const actor = admin.email === 'local-dev' ? 'local test' : admin.email.split('@')[0];

  if (sub === 'state' && request.method === 'GET') {
    const [{ results: duos }, { results: scores }, { results: games }, { results: logRows }, settings] = await Promise.all([
      d.prepare('SELECT * FROM vibesmas_duos ORDER BY created_at').all(),
      d.prepare('SELECT * FROM vibesmas_scores').all(),
      d.prepare('SELECT * FROM vibesmas_games ORDER BY game').all(),
      d.prepare('SELECT * FROM vibesmas_log ORDER BY id DESC LIMIT 40').all(),
      readSettings(d),
    ]);
    const { results: solos } = await d.prepare("SELECT * FROM vibesmas_solo WHERE status = 'looking' ORDER BY created_at").all();
    return json({
      ...TOURNAMENT,
      ...settings,
      regOpen: regOpen(),
      signedIn: admin.email,
      duos: (duos || []).map(adminDuo),
      freeAgents: (solos || []).map((r) => ({ id: r.id, ...soloView(r) })),
      scores: scores || [],
      gameCount: TOURNAMENT.games,
      games: games || [],
      log: logRows || [],
    });
  }

  if (sub === 'duo' && request.method === 'POST') {
    const b = (await readJson(request)) || {};
    const id = Number(b.id);
    const row = await d.prepare('SELECT * FROM vibesmas_duos WHERE id = ?').bind(id).first();
    if (!row) return json({ error: 'not_found' }, 404);
    const note = clean(b.note, 300) || null;
    const action = b.action;
    if (action === 'approve') {
      if (row.status !== 'approved' && (await approvedCount(d)) >= TOURNAMENT.maxDuos) return json({ error: 'full' }, 409);
      await d.prepare("UPDATE vibesmas_duos SET status = 'approved', note = ?, updated_at = ? WHERE id = ?").bind(note, nowIso(), id).run();
      await log(d, actor, `approved ${row.name}`);
    } else if (action === 'decline') {
      await d.prepare("UPDATE vibesmas_duos SET status = 'declined', note = ?, updated_at = ? WHERE id = ?").bind(note, nowIso(), id).run();
      await log(d, actor, `declined ${row.name}`);
    } else if (action === 'pending') {
      await d.prepare("UPDATE vibesmas_duos SET status = 'pending', updated_at = ? WHERE id = ?").bind(nowIso(), id).run();
      await log(d, actor, `moved ${row.name} back to waiting`);
    } else if (action === 'checkin' || action === 'uncheckin') {
      const at = action === 'checkin' ? nowIso() : null;
      await d.prepare('UPDATE vibesmas_duos SET checked_in_at = ? WHERE id = ?').bind(at, id).run();
      await log(d, actor, at ? `checked in ${row.name}` : `undid ${row.name}'s check-in`);
    } else if (action === 'edit') {
      // Vince can change a team at any time (name, players, who streams).
      const v = validateDuo({ ...(b.duo || {}), age21: true, streamVod: true, rules: true });
      if (v.error) return json(v, 400);
      const x = v.duo;
      const { results: linked } = await d.prepare('SELECT id FROM vibesmas_solo WHERE duo_id = ?').bind(id).all();
      const conflict = await checkConflicts(d, x, id, (linked || []).map((r) => r.id));
      if (conflict) return json(conflict, 409);
      const tw = await checkTwitch(env, x);
      if (tw) return json(tw, 400);
      await d
        .prepare(`UPDATE vibesmas_duos SET name = ?, streams = ?, p1_epic = ?, p1_twitch = ?, p1_discord = ?,
          p2_epic = ?, p2_twitch = ?, p2_discord = ?, updated_at = ? WHERE id = ?`)
        .bind(x.name, x.streams, x.p1_epic, x.p1_twitch, x.p1_discord, x.p2_epic, x.p2_twitch, x.p2_discord, nowIso(), id)
        .run();
      await log(d, actor, `edited ${row.name}${row.name !== x.name ? ` (now ${x.name})` : ''}`);
    } else if (action === 'remove_player') {
      // Take one player off a team. The team is dissolved and the player
      // who stays goes back to the free agents, to be paired again.
      if (Date.now() >= Date.parse(TOURNAMENT.start)) return json({ error: 'started' }, 409);
      const out = Number(b.player);
      if (out !== 1 && out !== 2) return json({ error: 'bad_request' }, 400);
      const stay = out === 1 ? 2 : 1;
      const removed = row[`p${out}_epic`];
      const kept = row[`p${stay}_epic`];
      const t = nowIso();
      const { results: linked } = await d.prepare('SELECT * FROM vibesmas_solo WHERE duo_id = ?').bind(id).all();
      const stmts = [
        d.prepare('DELETE FROM vibesmas_scores WHERE duo_id = ?').bind(id),
        d.prepare('DELETE FROM vibesmas_duos WHERE id = ?').bind(id),
      ];
      const keptSolo = (linked || []).find((r) => lower(r.epic) === lower(kept));
      for (const r of linked || []) {
        if (r === keptSolo) {
          stmts.push(d.prepare("UPDATE vibesmas_solo SET status = 'looking', duo_id = NULL, updated_at = ? WHERE id = ?").bind(t, r.id));
        } else {
          stmts.push(d.prepare('DELETE FROM vibesmas_solo WHERE id = ?').bind(r.id));
        }
      }
      if (!keptSolo) {
        // a team that signed up together: the remaining player keeps the
        // team's status link, which now shows them as a free agent
        const streams = (row.streams === 'both' || row.streams === `p${stay}`) && row[`p${stay}_twitch`] ? 1 : 0;
        stmts.push(
          d
            .prepare(`INSERT INTO vibesmas_solo (status, epic, twitch, discord, streams, note, token_hash, created_at, updated_at)
              VALUES ('looking', ?, ?, ?, ?, ?, ?, ?, ?)`)
            .bind(kept, row[`p${stay}_twitch`], row[`p${stay}_discord`] || '', streams, `Was on ${row.name}`, row.token_hash, t, t),
        );
      }
      await d.batch(stmts);
      await log(d, actor, `removed ${removed} from ${row.name}; ${kept} is back in free agents`);
    } else if (action === 'delete') {
      await d.batch([
        d.prepare('DELETE FROM vibesmas_scores WHERE duo_id = ?').bind(id),
        d.prepare('DELETE FROM vibesmas_duos WHERE id = ?').bind(id),
        d.prepare("UPDATE vibesmas_solo SET status = 'looking', duo_id = NULL, updated_at = ? WHERE duo_id = ?").bind(nowIso(), id),
      ]);
      await log(d, actor, `deleted ${row.name}`);
    } else {
      return json({ error: 'bad_request' }, 400);
    }
    await purgePublic();
    return json({ ok: true });
  }

  if (sub === 'add' && request.method === 'POST') {
    // Vince adds a team himself, even after sign-ups close. It's approved
    // straight away and gets its own status link (for check-in) to send them.
    const b = (await readJson(request)) || {};
    const v = validateDuo({ ...(b.duo || {}), age21: true, streamVod: true, rules: true });
    if (v.error) return json(v, 400);
    const x = v.duo;
    if ((await approvedCount(d)) >= TOURNAMENT.maxDuos) return json({ error: 'full' }, 409);
    const conflict = await checkConflicts(d, x);
    if (conflict) return json(conflict, 409);
    const tw = await checkTwitch(env, x);
    if (tw) return json(tw, 400);
    const token = newToken();
    const t = nowIso();
    await d
      .prepare(`INSERT INTO vibesmas_duos (name, status, streams, p1_epic, p1_twitch, p1_discord, p2_epic, p2_twitch, p2_discord, token_hash, created_at, updated_at)
        VALUES (?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(x.name, x.streams, x.p1_epic, x.p1_twitch, x.p1_discord, x.p2_epic, x.p2_twitch, x.p2_discord, await sha256Hex(token), t, t)
      .run();
    await log(d, actor, `added ${x.name}`);
    await purgePublic();
    return json({ ok: true, name: x.name, token }, 201);
  }

  if (sub === 'pair' && request.method === 'POST') {
    const b = (await readJson(request)) || {};
    const ids = Array.isArray(b.ids) ? b.ids.map(Number) : [];
    if (ids.length !== 2 || ids[0] === ids[1]) return json({ error: 'pick_two' }, 400);
    const name = clean(b.name, 32);
    if (name.length < 2) return json({ error: 'name_required' }, 400);
    if (name.length > 32) return json({ error: 'name_too_long' }, 400);
    const a = await d.prepare("SELECT * FROM vibesmas_solo WHERE id = ? AND status = 'looking'").bind(ids[0]).first();
    const c = await d.prepare("SELECT * FROM vibesmas_solo WHERE id = ? AND status = 'looking'").bind(ids[1]).first();
    if (!a || !c) return json({ error: 'not_found' }, 404);
    if (!(a.streams && a.twitch) && !(c.streams && c.twitch)) return json({ error: 'no_streamer' }, 400);
    if ((await approvedCount(d)) >= TOURNAMENT.maxDuos) return json({ error: 'full' }, 409);
    const duo = {
      name,
      streams: a.streams && c.streams ? 'both' : a.streams ? 'p1' : 'p2',
      p1_epic: a.epic, p1_twitch: a.twitch, p1_discord: a.discord,
      p2_epic: c.epic, p2_twitch: c.twitch, p2_discord: c.discord,
    };
    const conflict = await checkConflicts(d, duo, 0, [a.id, c.id]);
    if (conflict) return json(conflict, 409);
    const t = nowIso();
    // the duo's own key is never handed out; each player keeps their own link
    const res = await d
      .prepare(`INSERT INTO vibesmas_duos (name, status, streams, p1_epic, p1_twitch, p1_discord, p2_epic, p2_twitch, p2_discord, token_hash, created_at, updated_at)
        VALUES (?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(name, duo.streams, a.epic, a.twitch, a.discord, c.epic, c.twitch, c.discord, await sha256Hex(newToken()), t, t)
      .run();
    const duoId = res.meta && res.meta.last_row_id;
    await d
      .prepare("UPDATE vibesmas_solo SET status = 'paired', duo_id = ?, updated_at = ? WHERE id IN (?, ?)")
      .bind(duoId, t, a.id, c.id)
      .run();
    await log(d, actor, `paired ${a.epic} and ${c.epic} as ${name}`);
    await purgePublic();
    return json({ ok: true, id: duoId });
  }

  if (sub === 'solo' && request.method === 'POST') {
    const b = (await readJson(request)) || {};
    const row = await d.prepare('SELECT * FROM vibesmas_solo WHERE id = ?').bind(Number(b.id)).first();
    if (!row) return json({ error: 'not_found' }, 404);
    if (b.action !== 'delete') return json({ error: 'bad_request' }, 400);
    await d.prepare('DELETE FROM vibesmas_solo WHERE id = ?').bind(row.id).run();
    await log(d, actor, `removed free agent ${row.epic}`);
    await purgePublic();
    return json({ ok: true });
  }

  if (sub === 'mods') return await modsRoute(request, d, (text) => log(d, actor, text));

  const scored = await scoreRoute(request, sub, d, { ...scoreOpts(d), actor: 'Vince' });
  if (scored) return scored;

  if (sub === 'settings' && request.method === 'POST') {
    const b = (await readJson(request)) || {};
    const changes = [];
    if (b.phase !== undefined) {
      if (!PHASES.includes(b.phase)) return json({ error: 'bad_request' }, 400);
      await setSetting(d, 'vibesmas_phase', b.phase);
      if (b.phase === 'review') {
        await setSetting(d, 'vibesmas_review_until', new Date(Date.now() + 86400000).toISOString());
      } else if (b.phase !== 'final') {
        await setSetting(d, 'vibesmas_review_until', null);
      }
      changes.push(`set the tournament to "${b.phase}"`);
    }
    if (b.currentGame !== undefined) {
      const g = b.currentGame === null ? null : Number(b.currentGame);
      if (g !== null && (!Number.isInteger(g) || g < 1 || g > TOURNAMENT.games)) return json({ error: 'bad_game' }, 400);
      await setSetting(d, 'vibesmas_current_game', g);
      changes.push(g ? `marked game ${g} as in progress` : 'cleared the game in progress');
    }
    if (b.outfitWinner !== undefined) {
      const w = clean(b.outfitWinner, 40) || null;
      await setSetting(d, 'vibesmas_outfit', w);
      changes.push(w ? `set the sweater contest winner to ${w}` : 'cleared the sweater contest winner');
    }
    for (const c of changes) await log(d, actor, c);
    await purgePublic();
    return json({ ok: true });
  }

  return json({ error: 'not_found' }, 404);
}

// ---------- check-in window ----------

function checkinOpen(now = Date.now()) {
  return now >= Date.parse(TOURNAMENT.checkinOpen) && now <= Date.parse(TOURNAMENT.checkinClose);
}

// ---------- MVP highlights (published games only) ----------

function highlights(table) {
  let mostKills = null;
  let bestGame = null;
  for (const r of table) {
    if (r.kills > 0 && (!mostKills || r.kills > mostKills.kills)) mostKills = { id: r.id, name: r.name, kills: r.kills };
    r.games.forEach((g, i) => {
      if (g && g.kills > 0 && (!bestGame || g.kills > bestGame.kills)) bestGame = { id: r.id, name: r.name, game: i + 1, kills: g.kills };
    });
  }
  return { mostKills, bestGame };
}

// ---------- who's live (/vibesmas/watch) ----------

async function liveRoute(env, d, ctx) {
  const cache = caches.default;
  const cacheKey = new Request('https://vibesbyvince.com/__cache/vibesmas/live/v1');
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const { results: duos } = await d.prepare("SELECT * FROM vibesmas_duos WHERE status = 'approved' ORDER BY created_at").all();
  const streamers = [];
  for (const r of duos || []) {
    for (const p of publicPlayers(r)) {
      if (p.streams && p.twitch) streamers.push({ duo: r.name, login: p.twitch.toLowerCase(), name: p.twitch });
    }
  }

  const users = new Map();
  const streams = new Map();
  let ok = appConfigured(env);
  if (ok && streamers.length) {
    try {
      for (let i = 0; i < streamers.length; i += 100) {
        const chunk = streamers.slice(i, i + 100);
        const q = chunk.map((s) => `login=${encodeURIComponent(s.login)}`).join('&');
        const uq = chunk.map((s) => `user_login=${encodeURIComponent(s.login)}`).join('&');
        const [u, st] = await Promise.all([appHelix(env, `/users?${q}`), appHelix(env, `/streams?first=100&${uq}`)]);
        for (const x of u.data || []) users.set(x.login.toLowerCase(), x);
        for (const x of st.data || []) streams.set(String(x.user_login).toLowerCase(), x);
      }
    } catch {
      ok = false;
    }
  }

  const minute = Math.floor(Date.now() / 60000);
  const list = streamers.map((s) => {
    const u = users.get(s.login);
    const st = streams.get(s.login);
    return {
      duo: s.duo,
      login: s.login,
      name: u ? u.display_name : s.name,
      avatar: u && u.profile_image_url ? proxied(u.profile_image_url.replace(/-\d+x\d+\./, '-70x70.')) : null,
      live: !!st,
      title: st ? st.title : null,
      game: st ? st.game_name : null,
      viewers: st ? st.viewer_count : null,
      startedAt: st ? st.started_at : null,
      preview: st && st.thumbnail_url ? proxied(`${st.thumbnail_url.replace('{width}', '640').replace('{height}', '360')}?m=${minute}`) : null,
    };
  });
  list.sort((a, b) => Number(b.live) - Number(a.live) || (b.viewers || 0) - (a.viewers || 0) || a.name.localeCompare(b.name));

  const res = json({ ok, streamers: list }, 200, 'public, max-age=60');
  ctx && ctx.waitUntil && ctx.waitUntil(cache.put(cacheKey, res.clone()));
  return res;
}
