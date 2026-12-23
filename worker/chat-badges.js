// VibesByVince — badge pictures for On-Stream Chat (js/streamers-chat.js)
//
//   GET /api/streamers/chat-badges?channel=<name>
//     → { badges: { 'moderator/1': '<picture id>', ... } }
//     → 404 { error: 'not_found' } when Twitch has no such channel
//
// Twitch's chat only says "subscriber/12"; which picture that is differs per
// channel and needs an app token. Everything here is public information, and
// no chat messages ever come through this site.

import { appConfigured, appHelix } from './twitch-app.js';

const CACHE_SECONDS = 3600;
const CACHE_VERSION = 1;

export async function handleChatBadges(request, env, url) {
  if (request.method !== 'GET') return reply({ error: 'method' }, 405);
  if (request.headers.get('sec-fetch-site') === 'cross-site') return reply({ error: 'not_allowed' }, 403);
  const channel = (url.searchParams.get('channel') || '').toLowerCase();
  if (!/^[a-z0-9_]{3,25}$/.test(channel)) return reply({ error: 'bad_name' }, 400);

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/streamers/chat-badges/__cache/${channel}?v=${CACHE_VERSION}`);
  const hit = await cache.match(key);
  if (hit) return reply(await hit.json());

  // CHAT_LIMITER in wrangler.jsonc; skipped if it isn't there
  if (env.CHAT_LIMITER) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await env.CHAT_LIMITER.limit({ key: `chat:${ip}` });
    if (!success) return reply({ error: 'too_many' }, 429);
  }
  if (!appConfigured(env)) return reply({ error: 'unavailable' }, 503);

  try {
    const user = (await appHelix(env, `/users?login=${channel}`)).data[0];
    if (!user) return reply({ error: 'not_found' }, 404);
    const [all, own] = await Promise.all([
      appHelix(env, '/chat/badges/global'),
      appHelix(env, `/chat/badges?broadcaster_id=${user.id}`),
    ]);
    const badges = {};
    for (const set of [...all.data, ...own.data]) { // the channel's own last, so they win
      for (const v of set.versions) {
        const id = (v.image_url_4x.match(/\/badges\/v1\/([a-f0-9-]{36})\//) || [])[1];
        if (id) badges[`${set.set_id}/${v.id}`] = id;
      }
    }
    const data = { badges };
    await cache.put(key, new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` } }));
    return reply(data);
  } catch (err) {
    console.error('chat badges:', err.message);
    return reply({ error: 'unavailable' }, 502);
  }
}

function reply(data, code = 200) {
  return new Response(JSON.stringify(data), {
    status: code,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });
}
