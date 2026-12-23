// VibesByVince — Username Check (/streamers#username)
//
//   GET /api/streamers/username-check?name=<name>
//     → { name, results: { twitch: 'taken', youtube: 'free', ... } }
//
// Each result is one of
//   taken    a profile with this name exists
//   free     no profile found, so it looks free
//   invalid  the platform doesn't allow names like this
//   unknown  the platform didn't give a clear answer
//
// This is a best guess, not a promise. Twitch and Bluesky are asked through
// their official APIs; for the others the public profile page is requested
// and its answer read. That part is fragile: a platform can block servers,
// limit requests or change its pages at any time. Anything other than a
// clear yes or no must stay 'unknown', never 'free'. And a name without a
// profile can still be banned, reserved or recently deleted.
//
// Instagram isn't checked: its robots.txt doesn't allow automated visits.
// The page links to it so people can look for themselves.

import { appConfigured, appHelix } from './twitch-app.js';

const NAME = /^[a-z0-9._-]{2,30}$/;
const CACHE_SECONDS = 300;
const CACHE_SECONDS_UNSURE = 60; // something didn't answer: try again soon
const CACHE_VERSION = 1;
const TIMEOUT_MS = 7000;
const HEADERS = { 'user-agent': 'vibesbyvince.com (+https://vibesbyvince.com)', 'accept-language': 'en' };

// what each platform allows in a name (js/streamers-username.js explains
// these to the visitor, so keep the two in step)
const RULES = {
  twitch: /^[a-z0-9][a-z0-9_]{3,24}$/,
  youtube: /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/,
  tiktok: /^[a-z0-9._]{1,23}[a-z0-9_]$/,
  kick: /^[a-z0-9_]+$/,
  bluesky: /^[a-z0-9][a-z0-9-]{1,16}[a-z0-9]$/,
};

const get = (url) => fetch(url, { headers: HEADERS, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });

// only the status matters: drop the page itself, which can be megabytes
async function status(url) {
  const res = await get(url);
  if (res.body) await res.body.cancel();
  return res.status;
}

const byStatus = (code) => (code === 200 ? 'taken' : code === 404 ? 'free' : 'unknown');

const CHECKS = {
  async twitch(name, env) {
    if (!appConfigured(env)) return 'unknown';
    const j = await appHelix(env, `/users?login=${name}`);
    if (!Array.isArray(j.data)) return 'unknown';
    return j.data.length ? 'taken' : 'free';
  },

  async youtube(name) {
    return byStatus(await status(`https://www.youtube.com/@${name}`));
  },

  async kick(name) {
    // a name with _ gets a page address with - instead
    const pages = [...new Set([name, name.replace(/_/g, '-')])];
    const found = await Promise.all(pages.map(async (p) => byStatus(await status(`https://kick.com/${p}`))));
    if (found.includes('taken')) return 'taken';
    return found.every((f) => f === 'free') ? 'free' : 'unknown';
  },

  async tiktok(name) {
    const profile = `https://www.tiktok.com/@${name}`;
    if ((await status(`https://www.tiktok.com/oembed?url=${encodeURIComponent(profile)}`)) === 200) return 'taken';
    // private accounts can't be embedded either, but the page's data tells
    // them apart: 10221 = no such account, 10222 = private
    const res = await get(profile);
    if (res.status !== 200) {
      if (res.body) await res.body.cancel();
      return 'unknown';
    }
    const detail = (await res.text()).split('"webapp.user-detail":')[1];
    const code = detail && (detail.slice(0, 400).match(/"statusCode":(\d+)/) || [])[1];
    if (code === '10221') return 'free';
    if (code === '10222' || (detail && detail.startsWith('{"userInfo"'))) return 'taken';
    return 'unknown';
  },

  async bluesky(name) {
    const res = await get(`https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${name}.bsky.social`);
    const j = await res.json();
    if (res.status === 200 && j.did) return 'taken';
    return res.status === 400 && /unable to resolve handle/i.test(j.message || '') ? 'free' : 'unknown';
  },
};

export async function handleUsername(request, env, url) {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  if (request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'not_allowed' }, 403);
  const name = (url.searchParams.get('name') || '').trim().replace(/^@/, '').toLowerCase();
  if (!NAME.test(name)) return reply({ error: 'bad_name' }, 400);

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/streamers/username-check/__cache/${name}?v=${CACHE_VERSION}`);
  const hit = await cache.match(key);
  if (hit) return reply(await hit.json());

  // USERNAME_LIMITER in wrangler.jsonc; skipped if it isn't there
  if (env.USERNAME_LIMITER) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await env.USERNAME_LIMITER.limit({ key: `username:${ip}` });
    if (!success) return reply({ error: 'too_many' }, 429);
  }

  const results = {};
  await Promise.all(
    Object.keys(CHECKS).map(async (platform) => {
      if (!RULES[platform].test(name)) {
        results[platform] = 'invalid';
        return;
      }
      try {
        results[platform] = await CHECKS[platform](name, env);
      } catch (err) {
        console.error(`username ${platform}:`, err.name); // never the name typed
        results[platform] = 'unknown';
      }
    })
  );

  const data = { name, results };
  const seconds = Object.values(results).includes('unknown') ? CACHE_SECONDS_UNSURE : CACHE_SECONDS;
  await cache.put(key, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${seconds}` } }));
  return reply(data);
}

// browsers don't keep a copy, so the name isn't left in their cache
function reply(data, code = 200) {
  return new Response(JSON.stringify(data), {
    status: code,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
