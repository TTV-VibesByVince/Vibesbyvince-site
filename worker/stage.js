// VibesByVince — "Show on stream" for the Wheel and Raffle (/streamers)
//
// OBS runs its own browser, so the streamer's tab has to tell the browser
// source when to spin and who won. Both connect here with a WebSocket and
// this passes the messages along. Nothing is stored: when somebody opens
// the browser source, the streamer's tab is asked to send the current state.
//
//   host    /api/streamers/stage/<id>   the streamer's tab, sends its secret
//           key as a WebSocket subprotocol (so it's never part of a URL)
//   viewer  /api/streamers/stage/<id>   the browser source, can only watch
//
// <id> is made from a SHA-256 of the key. So the browser source link never
// gives away the key, and nobody can control a stage from the link alone.

import { DurableObject } from 'cloudflare:workers';

const PATH = /^\/api\/streamers\/stage\/([A-Za-z0-9_-]{24})$/;
const KEY = /^[A-Za-z0-9_-]{32}$/;
const MAX_MESSAGE = 64 * 1024; // characters; a full 200-option wheel is far below this
const MAX_VIEWERS = 6; // per stage: OBS, a second PC, a preview...
const BURST = 40; // messages a host may send per 10 seconds

export async function stageId(key) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(hash)));
  return b64.replace(/\+/g, '-').replace(/\//g, '_').slice(0, 24);
}

const refuse = (text, status) => new Response(text, { status, headers: { 'cache-control': 'no-store' } });

export async function handleStage(request, env, url) {
  const id = (url.pathname.match(PATH) || [])[1];
  if (!id) return refuse('not found', 404);
  if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') return refuse('websocket only', 426);
  // only pages of this site may connect
  if (request.headers.get('origin') !== url.origin) return refuse('not allowed', 403);

  if (env.STAGE_LIMITER) {
    const ip = request.headers.get('cf-connecting-ip') || 'unknown';
    const { success } = await env.STAGE_LIMITER.limit({ key: `stage:${ip}` });
    if (!success) return refuse('too many', 429);
  }

  const protocols = (request.headers.get('sec-websocket-protocol') || '').split(',').map((s) => s.trim());
  let role = 'viewer';
  if (protocols[0] === 'stage-host') {
    if (!KEY.test(protocols[1] || '') || (await stageId(protocols[1])) !== id) return refuse('not allowed', 403);
    role = 'host';
  }

  // a fresh request, so the key doesn't travel any further
  const stub = env.STAGE.get(env.STAGE.idFromName(id));
  return stub.fetch(`https://stage/${role}`, { headers: { upgrade: 'websocket' } });
}

export class StageRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sent = []; // times of the host's recent messages
    // answered without waking this up, which keeps idle connections free
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async fetch(request) {
    const role = new URL(request.url).pathname.slice(1);
    const { 0: client, 1: server } = new WebSocketPair();
    const others = this.ctx.getWebSockets(role);
    this.ctx.acceptWebSocket(server, [role]);

    if (role === 'host') {
      // the newest tab takes over
      for (const ws of others) quietClose(ws, 4001, 'opened somewhere else');
      this.tellHost(false);
    } else {
      for (const ws of others.slice(0, Math.max(0, others.length + 1 - MAX_VIEWERS))) quietClose(ws, 4002, 'too many');
      this.tellHost(true);
    }
    const headers = role === 'host' ? { 'sec-websocket-protocol': 'stage-host' } : {};
    return new Response(null, { status: 101, webSocket: client, headers });
  }

  open(role, except) {
    return this.ctx.getWebSockets(role).filter((ws) => ws !== except && ws.readyState === WebSocket.OPEN);
  }

  // how many browser sources are open; joined = one just connected, so the
  // host should send the current state
  tellHost(joined, except) {
    const text = JSON.stringify({ type: 'viewers', n: this.open('viewer', except).length, joined });
    for (const ws of this.open('host')) quietSend(ws, text);
  }

  webSocketMessage(ws, message) {
    if (!this.ctx.getTags(ws).includes('host')) return; // viewers can only watch
    if (typeof message !== 'string' || message.length > MAX_MESSAGE) return quietClose(ws, 1009, 'too big');
    const now = Date.now();
    this.sent = this.sent.filter((t) => now - t < 10000);
    if (this.sent.length >= BURST) return;
    this.sent.push(now);
    for (const v of this.open('viewer')) quietSend(v, message);
  }

  webSocketClose(ws) {
    quietClose(ws, 1000, '');
    this.left(ws);
  }

  webSocketError(ws) {
    this.left(ws);
  }

  left(ws) {
    if (this.ctx.getTags(ws).includes('viewer')) return this.tellHost(false, ws);
    if (this.open('host', ws).length) return;
    for (const v of this.open('viewer')) quietSend(v, '{"type":"bye"}');
  }
}

function quietSend(ws, text) {
  try { ws.send(text); } catch { /* already gone */ }
}

function quietClose(ws, code, reason) {
  try { ws.close(code, reason); } catch { /* already closed */ }
}
