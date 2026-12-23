// VibesByVince — Worker entry point.
//
// This project deploys via Cloudflare Workers (with static assets), not
// classic Pages, so routing works a little differently than a Pages
// Functions `/functions` folder would. `wrangler.jsonc` sets
// `run_worker_first: ["/api/*"]`, which means every request EXCEPT ones
// starting with /api/ is served directly from the static files and never
// even reaches this script. Only /api/* traffic runs the code below.

import { handleFortnite } from './fortnite.js';
import { handleCalendar, nextStream } from './calendar.js';
import { handleStreamTeams } from './streamteams.js';
import { handleClip } from './clip.js';
import { handleVibesmas } from './vibesmas.js';
import { handleStage } from './stage.js';
import { handleUsername } from './username.js';
import { handleChatBadges } from './chat-badges.js';

// the live connection behind "Show on stream" (a Durable Object)
export { StageRoom } from './stage.js';

const CHANNEL_ID = 'UCyqkH9sniDc1bEQwDcpky9w';

// Security headers for everything this Worker answers (the static pages get
// the same ones from the _headers file). No includeSubDomains on HSTS: it
// must only cover this site, not the other services on the same domain.
const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'SAMEORIGIN',
};

function secured(res) {
  if (res.webSocket) return res; // a live connection, not a page
  // redirects and passed-through responses have read-only headers: copy first
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!out.headers.has(k)) out.headers.set(k, v);
  }
  return out;
}

export default {
  async fetch(request, env, ctx) {
    return secured(await route(request, env, ctx));
  },
};

async function route(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/youtube') {
      return handleYoutube();
    }

    if (url.pathname === '/api/schedule') {
      return handleSchedule(env);
    }

    if (url.pathname === '/api/clip') {
      return handleClip(request, env);
    }

    if (url.pathname === '/api/tiktok') {
      return handleTiktok(request, env);
    }

    if (url.pathname === '/api/projects') {
      return handleProjects();
    }

    if (url.pathname.startsWith('/api/project-image/')) {
      return handleProjectImage(url.pathname.slice('/api/project-image/'.length));
    }

    // Fortnite Hub (/fortnite) — see worker/fortnite.js
    if (url.pathname.startsWith('/api/fortnite/')) {
      return handleFortnite(request, env, url);
    }

    // Stream teams raid finder (/streamteams) — see worker/streamteams.js
    if (url.pathname === '/api/streamteams' || url.pathname.startsWith('/api/streamteams/')) {
      return handleStreamTeams(request, env, url);
    }

    // Stream calendar (/calendar, /calendar/admin) — see worker/calendar.js
    if (url.pathname === '/api/calendar' || url.pathname.startsWith('/api/calendar/')) {
      return handleCalendar(request, env, url);
    }

    // Vibesmas Tournament (/vibesmas) — see worker/vibesmas.js
    if (url.pathname === '/api/vibesmas' || url.pathname.startsWith('/api/vibesmas/')) {
      return handleVibesmas(request, env, url, ctx);
    }

    // Streamers Toolbox "Username Check" — see worker/username.js
    if (url.pathname === '/api/streamers/username-check') {
      return handleUsername(request, env, url);
    }

    // Streamers Toolbox "On-Stream Chat" badge pictures — see worker/chat-badges.js
    if (url.pathname === '/api/streamers/chat-badges') {
      return handleChatBadges(request, env, url);
    }

    // Streamers Toolbox "Show on stream" — see worker/stage.js
    if (url.pathname.startsWith('/api/streamers/stage/')) {
      return handleStage(request, env, url);
    }

    // Videos (the easter egg, the Vibesmas logo): serve with Range support for iPhone Safari
    if (url.pathname.startsWith('/assets/video/')) {
      return handleVideo(request, env);
    }

    // Fallback safety net — shouldn't normally be reached given
    // run_worker_first is scoped to /api/* and /assets/video/*.
    return env.ASSETS.fetch(request);
}

async function handleYoutube() {
  try {
    const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
    const feedRes = await fetch(feedUrl, {
      cf: { cacheTtl: 1800, cacheEverything: true },
    });

    if (!feedRes.ok) {
      throw new Error(`feed fetch failed: ${feedRes.status}`);
    }

    const xml = await feedRes.text();
    const entryMatch = xml.match(/<entry>([\s\S]*?)<\/entry>/);
    if (!entryMatch) throw new Error('no entries in feed');

    const entry = entryMatch[1];
    const videoId = firstMatch(entry, /<yt:videoId>(.*?)<\/yt:videoId>/);
    const title = firstMatch(entry, /<media:title>(.*?)<\/media:title>/) || firstMatch(entry, /<title>(.*?)<\/title>/);
    const thumbnail = firstMatch(entry, /<media:thumbnail url="(.*?)"/);

    if (!videoId) throw new Error('no video id found');

    const data = {
      id: videoId,
      title: decodeXmlEntities(title || 'watch latest video'),
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnail: thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };

    return json(data, 200, 'public, max-age=600, s-maxage=1800');
  } catch (err) {
    console.error('youtube:', err);
    return json({ error: true }, 200, 'public, max-age=60');
  }
}

// ---------- /api/projects + /api/project-image/<repo> ----------
//
// The Vibes Lab cards show each repo's own GitHub description and social
// preview image, so editing them on GitHub updates the site too (within
// ~6 hours, the cache time). Both come from the repo's public GitHub page
// (its <meta> tags), which needs no API key and isn't subject to the
// 60-requests-an-hour limit of GitHub's unauthenticated API.
//
// Images are passed through this Worker rather than linked directly, so
// visitors' browsers never contact GitHub. Only the repos listed below can
// be looked up — the route can't be used to fetch anything else.

const GITHUB_OWNER = 'TTV-VibesByVince';
const PROJECT_REPOS = ['Govee-Lights-Controller', 'Vibes-TV'];
const PROJECT_IMAGE_HOSTS = ['repository-images.githubusercontent.com', 'opengraph.githubassets.com'];
const PROJECT_CACHE_SECONDS = 6 * 60 * 60;

async function fetchRepoMeta(repo) {
  const pageUrl = `https://github.com/${GITHUB_OWNER}/${repo}`;
  const res = await fetch(pageUrl, {
    headers: { 'user-agent': 'vibesbyvince.com (+https://vibesbyvince.com)' },
    cf: { cacheTtl: PROJECT_CACHE_SECONDS, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`${repo}: ${res.status}`);
  const html = await res.text();

  const meta = (attr, name) => {
    const re = new RegExp(`<meta[^>]+${attr}="${name}"[^>]+content="([^"]*)"`, 'i');
    const m = html.match(re);
    return m ? decodeXmlEntities(m[1]) : null;
  };

  // GitHub's description tag reads "<repo description> - owner/repo".
  let description = meta('name', 'description') || '';
  const suffix = ` - ${GITHUB_OWNER}/${repo}`;
  if (description.endsWith(suffix)) description = description.slice(0, -suffix.length);

  const image = meta('property', 'og:image');
  let imageOk = false;
  try {
    imageOk = !!image && PROJECT_IMAGE_HOSTS.includes(new URL(image).hostname);
  } catch {
    imageOk = false;
  }

  return { repo, url: pageUrl, description: description.trim(), image: imageOk ? image : null };
}

async function handleProjects() {
  const results = await Promise.allSettled(PROJECT_REPOS.map(fetchRepoMeta));
  const projects = results
    .filter((r) => r.status === 'fulfilled')
    .map(({ value }) => ({
      repo: value.repo,
      url: value.url,
      description: value.description,
      image: value.image ? `/api/project-image/${value.repo}` : null,
    }));
  return json({ projects }, 200, `public, max-age=3600, s-maxage=${PROJECT_CACHE_SECONDS}`);
}

async function handleProjectImage(repo) {
  if (!PROJECT_REPOS.includes(repo)) {
    return new Response('not found', { status: 404 });
  }
  try {
    const { image } = await fetchRepoMeta(repo);
    if (!image) throw new Error('no preview image');

    const imgRes = await fetch(image, {
      cf: { cacheTtl: PROJECT_CACHE_SECONDS, cacheEverything: true },
    });
    const type = imgRes.headers.get('content-type') || '';
    if (!imgRes.ok || !type.startsWith('image/')) throw new Error('image fetch failed');

    return new Response(imgRes.body, {
      status: 200,
      headers: {
        'content-type': type,
        'cache-control': `public, max-age=86400, s-maxage=${PROJECT_CACHE_SECONDS}`,
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return new Response('not found', { status: 404, headers: { 'cache-control': 'public, max-age=300' } });
  }
}

// ---------- /api/tiktok ----------
//
// TikTok has no free keyless "latest video" feed, so the video is picked
// by hand: paste its link into data/latest-tiktok.json. This route reads
// that file from the static assets, then asks TikTok's public oEmbed
// endpoint (no key needed) for the caption and cover image. The cover
// URL TikTok returns is signed and expires, which is why it's looked up
// here (cached ~1h) instead of being stored in the JSON file.

async function handleTiktok(request, env) {
  try {
    const fileRes = await env.ASSETS.fetch(new URL('/data/latest-tiktok.json', request.url));
    if (!fileRes.ok) throw new Error(`latest-tiktok.json: ${fileRes.status}`);
    const file = await fileRes.json();

    const videoUrl = typeof file.url === 'string' ? file.url.trim() : '';
    if (!/^https:\/\/(www\.)?tiktok\.com\/@[\w.]+\/video\/\d+/.test(videoUrl)) {
      throw new Error('no TikTok video link set in data/latest-tiktok.json');
    }

    let title = file.caption || '';
    let thumbnail = null;
    try {
      const oembedRes = await fetch(
        `https://www.tiktok.com/oembed?url=${encodeURIComponent(videoUrl)}`,
        { cf: { cacheTtl: 3600, cacheEverything: true } }
      );
      if (oembedRes.ok) {
        const o = await oembedRes.json();
        if (!title && o.title) title = o.title;
        if (typeof o.thumbnail_url === 'string' && o.thumbnail_url.startsWith('https://')) {
          thumbnail = o.thumbnail_url;
        }
      }
    } catch {
      // oEmbed down — still return the link and caption from the file.
    }

    return json(
      { url: videoUrl, title: title || 'watch latest tiktok', thumbnail },
      200,
      'public, max-age=600, s-maxage=3600'
    );
  } catch (err) {
    console.error('tiktok:', err);
    return json({ error: true }, 200, 'public, max-age=60');
  }
}

// ---------- /api/schedule ----------
//
// Reads a public Google Calendar (iCal/ICS feed) server-side and returns
// the next upcoming event as { next, game }. The feed URL is NOT stored
// in this file or in git — it's read from env.CALENDAR_ICS_URL, a
// Cloudflare secret set in the dashboard (Settings/Bindings for this
// Worker). That keeps the calendar's address out of the public repo.
//
// Display is always formatted in America/Phoenix time, since that's
// where the schedule is actually run from. Parsing assumes any event
// time WITHOUT a "Z" (UTC) suffix is already in America/Phoenix local
// time (which has no DST, so this is a safe fixed -7:00 offset) unless
// Google's export marks it UTC directly.

async function handleSchedule(env) {
  // The site's own calendar (/calendar) comes first. Until it has any
  // streams in it, the old Google Calendar feed below is still used.
  try {
    const own = await nextStream(env);
    if (own) return json(own, 200, 'public, max-age=60');
  } catch {
    // fall through to Google Calendar
  }

  try {
    const icsUrl = env.CALENDAR_ICS_URL;
    if (!icsUrl) throw new Error('CALENDAR_ICS_URL is not configured');

    const res = await fetch(icsUrl, {
      cf: { cacheTtl: 900, cacheEverything: true },
    });
    if (!res.ok) throw new Error(`ics fetch failed: ${res.status}`);

    const icsText = await res.text();
    const events = parseIcsEvents(icsText);

    const now = Date.now();
    const upcoming = events
      .filter((e) => e.date && e.date.getTime() > now)
      .sort((a, b) => a.date - b.date);

    if (upcoming.length === 0) {
      return json({ next: null, game: null }, 200, 'public, max-age=300, s-maxage=600');
    }

    const nextEvent = upcoming[0];
    const formatted = new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'America/Phoenix',
      timeZoneName: 'short',
    }).format(nextEvent.date);

    return json(
      { next: formatted, game: nextEvent.summary || null },
      200,
      'public, max-age=300, s-maxage=600'
    );
  } catch (err) {
    console.error('schedule:', err);
    return json({ error: true }, 200, 'public, max-age=60');
  }
}

function parseIcsEvents(icsText) {
  // Unfold ICS line continuations (a line starting with a space/tab is a
  // continuation of the previous line) before splitting into lines.
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);

  const events = [];
  let current = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = {};
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current) events.push(current);
      current = null;
      continue;
    }
    if (!current) continue;

    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx);
    const value = line.slice(idx + 1);

    if (key === 'SUMMARY') current.summary = unescapeIcsText(value);
    if (key === 'DTSTART' || key.startsWith('DTSTART;')) {
      current.date = parseIcsDate(value);
    }
  }

  return events;
}

function parseIcsDate(raw) {
  // Matches e.g. 20260908T170000Z or 20260908T170000
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (!m) return null;

  const [, y, mo, d, h, mi, s, z] = m;
  const y_ = +y, mo_ = +mo - 1, d_ = +d, h_ = +h, mi_ = +mi, s_ = +s;

  if (z === 'Z') {
    return new Date(Date.UTC(y_, mo_, d_, h_, mi_, s_));
  }

  // No explicit UTC marker — treat as America/Phoenix local time (fixed
  // UTC-7, no DST).
  return new Date(Date.UTC(y_, mo_, d_, h_, mi_, s_) + 7 * 60 * 60 * 1000);
}

function unescapeIcsText(str) {
  return str
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function firstMatch(str, regex) {
  const m = str.match(regex);
  return m ? m[1] : null;
}

function decodeXmlEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function json(data, status, cacheControl) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': cacheControl,
    },
  });
}

// ---------- /assets/video/* with Range support ----------
//
// The static file server always answers with the whole file. Safari (and
// iPhones in particular) won't play a video unless the server answers
// "Range: bytes=…" requests with 206 Partial Content, so video files are
// routed through here (see run_worker_first in wrangler.jsonc) and sliced.

async function handleVideo(request, env) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
  }

  // fetch the whole file from the static assets (without the Range header)
  const assetRes = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
  if (!assetRes.ok) return assetRes;

  const type = assetRes.headers.get('content-type') || 'video/mp4';
  const etag = assetRes.headers.get('etag');
  const base = {
    'content-type': type,
    'accept-ranges': 'bytes',
    'cache-control': 'public, max-age=86400',
    ...(etag ? { etag } : {}),
  };

  const range = request.headers.get('range');
  const buf = await assetRes.arrayBuffer();
  const size = buf.byteLength;

  if (!range) {
    return new Response(request.method === 'HEAD' ? null : buf, {
      status: 200,
      headers: { ...base, 'content-length': String(size) },
    });
  }

  // single range only: bytes=start-end, bytes=start-, bytes=-suffix
  const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  let start;
  let end;
  if (m && (m[1] || m[2])) {
    if (m[1] === '') {
      const suffix = Math.min(size, parseInt(m[2], 10));
      start = size - suffix;
      end = size - 1;
    } else {
      start = parseInt(m[1], 10);
      end = m[2] === '' ? size - 1 : Math.min(parseInt(m[2], 10), size - 1);
    }
  }
  if (start === undefined || start > end || start >= size) {
    return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${size}` } });
  }

  const part = new Uint8Array(buf, start, end - start + 1);
  return new Response(request.method === 'HEAD' ? null : part, {
    status: 206,
    headers: {
      ...base,
      'content-range': `bytes ${start}-${end}/${size}`,
      'content-length': String(part.byteLength),
    },
  });
}
