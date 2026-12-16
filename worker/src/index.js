// Kick reward relay: a Cloudflare Worker that receives channel point reward
// redemptions from Kick's official API (webhooks) and passes them on to the
// OBS sound source over a WebSocket. Setup: README.md, "Reward sounds through
// Kick's official API". Deployed by .github/workflows/deploy-worker.yml.
//
// Secrets (set by the workflow): KICK_CLIENT_ID, KICK_CLIENT_SECRET,
// KICK_USERNAME (the only Kick account allowed to connect its channel).
// The Kick login token is used once, to subscribe to the event, and never stored.
//
// No dependencies and no `cloudflare:` imports, so tests can load it in Node.

import { EVENT, base64url, importKey, verifySignature, isFresh } from './kick.js';

const KICK_API = 'https://api.kick.com/public/v1';
const KICK_OAUTH = 'https://id.kick.com';
const SCOPES = 'user:read events:subscribe channel:rewards:read';
const COOKIE = 'ko_oauth';
const SEEN_MAX = 500; // webhook message ids remembered, so a retried webhook plays once
const KEY_TTL_MS = 60 * 60 * 1000;

const REQUIRED = ['KICK_CLIENT_ID', 'KICK_CLIENT_SECRET', 'KICK_USERNAME'];
const missing = (env) => REQUIRED.filter((k) => !String(env[k] ?? '').trim());
// Kick slugs turn "_" into "-": compare names the same way.
const sameUser = (a, b) => String(a ?? '').trim().toLowerCase().replace(/_/g, '-') === String(b ?? '').trim().toLowerCase().replace(/_/g, '-');

// ---------- Small helpers ----------

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function text(status, body, headers = {}) {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', ...headers } });
}

function json(body, headers = {}) {
  return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } });
}

const randomToken = (bytes = 32) => base64url(crypto.getRandomValues(new Uint8Array(bytes)));

function readCookie(request, name) {
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function page(status, title, bodyHtml, headers = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
body{margin:0;background:#0b0e0f;color:#e8ecef;font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:720px;margin:40px auto;padding:0 20px}
h1{font-size:22px;margin:0 0 16px}h2{font-size:15px;margin:24px 0 8px;color:#53fc18;text-transform:uppercase;letter-spacing:.05em}
code{display:inline-block;background:#1a1f22;border:1px solid #2a3135;border-radius:6px;padding:3px 8px;font:13px ui-monospace,Consolas,monospace;word-break:break-all;user-select:all}
.box{background:#14181a;border:1px solid #2a3135;border-radius:10px;padding:14px 16px;margin:0 0 12px}
.warn{border-color:rgba(255,176,32,.6);background:rgba(255,176,32,.08)}
a{color:#53fc18}.ok{color:#53fc18}.muted{color:#9aa4ab}
a.btn{display:inline-block;background:#53fc18;color:#061200;font-weight:700;text-decoration:none;padding:8px 14px;border-radius:8px}
</style></head><body><main><h1>${escapeHtml(title)}</h1>${bodyHtml}</main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...headers } });
}

// ---------- Kick API ----------

class KickError extends Error {}

async function kickCall(method, url, { token, form, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload;
  if (form) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    payload = new URLSearchParams(form).toString();
  } else if (body) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(url, { method, headers, body: payload });
  const raw = await res.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { /* not JSON */ }
  if (!res.ok) {
    const why = data?.message || data?.error_description || data?.error || raw.slice(0, 200) || res.statusText;
    throw new KickError(`Kick answered ${res.status} to ${method} ${new URL(url).pathname}: ${why}`);
  }
  return data;
}

// Kick's webhook signing key: fetched once per hour (KICK_PUBLIC_KEY overrides it, for tests).
let keyCache = null;
async function publicKey(env, refresh = false) {
  const pem = String(env.KICK_PUBLIC_KEY ?? '').trim();
  if (pem) return importKey(pem);
  // A refresh (after a failed check) refetches at most every 5 minutes, so forged
  // webhooks can't make us hammer Kick.
  const age = keyCache ? Date.now() - keyCache.at : Infinity;
  if (age < (refresh ? 5 * 60 * 1000 : KEY_TTL_MS)) return keyCache.key;
  const data = await kickCall('GET', `${KICK_API}/public-key`);
  const key = await importKey(String(data?.data?.public_key ?? ''));
  keyCache = { key, at: Date.now() };
  return key;
}

// ---------- Routes ----------

const relay = (env) => env.RELAY.get(env.RELAY.idFromName('main'));

async function relayState(env) {
  const res = await relay(env).fetch('https://relay/state');
  return res.json();
}

async function home(url, env) {
  const miss = missing(env);
  const state = await relayState(env);
  const parts = [];
  if (miss.length) {
    parts.push(`<div class="box warn"><b>Not set up yet.</b> Add these secrets to your GitHub repository (Settings → Secrets and variables → Actions), then run the <b>Deploy worker</b> workflow again:<br>${miss.map((m) => `<code>${escapeHtml(m)}</code>`).join(' ')}</div>`);
  }
  parts.push('<h2>Your Kick app</h2>');
  parts.push(`<div class="box">On kick.com: <b>Settings → Developer</b>, open your app (or create one) and paste:<br>
Redirect URL: <code>${escapeHtml(url.origin)}/callback</code><br>
Webhook URL: <code>${escapeHtml(url.origin)}/webhook</code><br>
<span class="muted">Turn webhooks on, and tick the scopes <b>Read user information</b>, <b>Subscribe to events</b> and <b>Read channel rewards</b>.</span></div>`);
  parts.push('<h2>Kick connection</h2>');
  if (state.channel) {
    parts.push(`<div class="box"><span class="ok">✓ Getting reward redemptions from <b>${escapeHtml(state.channel.name)}</b>.</span>${miss.length ? '' : ` <a href="/login">Log in again</a> if they stop arriving.`}</div>`);
  } else if (!miss.length) {
    parts.push(`<div class="box warn">Not connected to your channel yet.<br><br><a class="btn" href="/login">Log in with Kick</a></div>`);
  } else {
    parts.push('<div class="box muted">You can log in with Kick once the secrets above are added.</div>');
  }
  parts.push('<h2>OBS</h2>');
  parts.push(`<div class="box">Sound sources listening right now: <b>${Number(state.listeners) || 0}</b><br>
Last redemption: ${state.last ? `<b>${escapeHtml(state.last.title)}</b> by ${escapeHtml(state.last.user || 'someone')} (${escapeHtml(state.last.status)}), ${escapeHtml(state.last.at)}` : '<span class="muted">none yet</span>'}<br>
<span class="muted">In the dashboard's Reward sounds tab, paste this address into “Kick API relay”:</span> <code>${escapeHtml(url.origin)}</code></div>`);
  return page(200, 'Kick reward relay', parts.join('\n'));
}

async function login(url, env) {
  const miss = missing(env);
  if (miss.length) return page(503, 'Not set up yet', `<div class="box warn">Add these GitHub secrets and run the <b>Deploy worker</b> workflow again first: ${miss.map((m) => `<code>${escapeHtml(m)}</code>`).join(' ')}</div>`);
  const state = randomToken(16);
  const verifier = randomToken(32);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const auth = new URL(`${KICK_OAUTH}/oauth/authorize`);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('client_id', env.KICK_CLIENT_ID.trim());
  auth.searchParams.set('redirect_uri', `${url.origin}/callback`);
  auth.searchParams.set('scope', SCOPES);
  auth.searchParams.set('code_challenge', challenge);
  auth.searchParams.set('code_challenge_method', 'S256');
  auth.searchParams.set('state', state);
  return new Response(null, {
    status: 302,
    headers: {
      Location: auth.toString(),
      'Set-Cookie': `${COOKIE}=${state}.${verifier}; Max-Age=600; Path=/callback; HttpOnly; Secure; SameSite=Lax`,
    },
  });
}

async function callback(request, url, env) {
  const clear = { 'Set-Cookie': `${COOKIE}=; Max-Age=0; Path=/callback; HttpOnly; Secure; SameSite=Lax` };
  const again = '<p><a class="btn" href="/login">Try again</a> <a href="/">Back</a></p>';
  const miss = missing(env);
  if (miss.length) return page(503, 'Not set up yet', `<div class="box warn">Missing secrets: ${miss.map((m) => `<code>${escapeHtml(m)}</code>`).join(' ')}</div>`, clear);
  if (url.searchParams.get('error')) {
    return page(400, 'Kick login didn’t finish', `<div class="box warn">${escapeHtml(url.searchParams.get('error_description') || url.searchParams.get('error'))}</div>${again}`, clear);
  }
  const [state, verifier] = readCookie(request, COOKIE).split('.');
  if (!state || !verifier || state !== url.searchParams.get('state')) {
    return page(400, 'Login expired', `<div class="box warn">The login took too long or was opened in another browser. Start it again from this page.</div>${again}`, clear);
  }
  try {
    const token = await kickCall('POST', `${KICK_OAUTH}/oauth/token`, {
      form: {
        grant_type: 'authorization_code',
        client_id: env.KICK_CLIENT_ID.trim(),
        client_secret: env.KICK_CLIENT_SECRET.trim(),
        redirect_uri: `${url.origin}/callback`,
        code_verifier: verifier,
        code: url.searchParams.get('code') || '',
      },
    });
    const accessToken = token?.access_token;
    if (!accessToken) throw new KickError('Kick did not return a login token.');

    const users = await kickCall('GET', `${KICK_API}/users`, { token: accessToken });
    const me = Array.isArray(users?.data) ? users.data[0] : users?.data;
    if (!me?.user_id) throw new KickError('Kick did not say which account logged in.');
    if (!sameUser(me.name, env.KICK_USERNAME)) {
      return page(403, 'Wrong Kick account', `<div class="box warn">This relay belongs to <b>${escapeHtml(env.KICK_USERNAME)}</b>, but you logged in as <b>${escapeHtml(me.name)}</b>. Log out of Kick, or change the <code>KICK_USERNAME</code> secret.</div>${again}`, clear);
    }

    const subs = await kickCall('GET', `${KICK_API}/events/subscriptions?broadcaster_user_id=${encodeURIComponent(me.user_id)}`, { token: accessToken });
    const has = (Array.isArray(subs?.data) ? subs.data : []).some((s) => s?.event === EVENT);
    if (!has) {
      const made = await kickCall('POST', `${KICK_API}/events/subscriptions`, {
        token: accessToken,
        body: { broadcaster_user_id: me.user_id, events: [{ name: EVENT, version: 1 }], method: 'webhook' },
      });
      const failed = (Array.isArray(made?.data) ? made.data : []).find((r) => r?.error);
      if (failed) throw new KickError(`Kick refused the reward subscription: ${failed.error}`);
    }

    await relay(env).fetch('https://relay/channel', { method: 'PUT', body: JSON.stringify({ userId: me.user_id, name: me.name }) });
    return page(200, 'Connected', `<div class="box"><span class="ok">✓ Reward redemptions from <b>${escapeHtml(me.name)}</b> now come here.</span><br>Paste <code>${escapeHtml(url.origin)}</code> into “Kick API relay” on the dashboard's Reward sounds tab, then copy the sound link again.</div><p><a href="/">Back</a></p>`, clear);
  } catch (err) {
    const message = err instanceof KickError ? err.message : `Something went wrong: ${err?.message || err}`;
    return page(502, 'Couldn’t connect to Kick', `<div class="box warn">${escapeHtml(message)}</div>${again}`, clear);
  }
}

async function webhook(request, env) {
  const body = await request.text();
  const h = (name) => request.headers.get(name) || '';
  const messageId = h('Kick-Event-Message-Id');
  const timestamp = h('Kick-Event-Message-Timestamp');
  const signature = h('Kick-Event-Signature');
  if (!messageId || !timestamp || !signature) return text(401, 'Not signed by Kick');
  let ok = await verifySignature(await publicKey(env), messageId, timestamp, body, signature);
  // Kick may have rotated its key since we cached it.
  if (!ok && !String(env.KICK_PUBLIC_KEY ?? '').trim()) ok = await verifySignature(await publicKey(env, true), messageId, timestamp, body, signature);
  if (!ok) return text(401, 'Bad signature');
  // Genuine but late (e.g. Kick retrying after an outage): accept and drop it.
  // A 401 here would look like a broken endpoint to Kick.
  if (!isFresh(timestamp)) return text(200, 'Ignored: too old');
  if (h('Kick-Event-Type') !== EVENT) return text(200, 'Ignored: not a reward redemption');
  let data;
  try { data = JSON.parse(body); } catch { return text(400, 'Body is not JSON'); }
  const res = await relay(env).fetch('https://relay/publish', { method: 'POST', body: JSON.stringify({ messageId, data }) });
  return text(200, await res.text());
}

async function status(env) {
  const state = await relayState(env);
  return json(
    { ready: !missing(env).length, channel: state.channel?.name ?? null, listeners: Number(state.listeners) || 0, last: state.last ?? null },
    { 'Access-Control-Allow-Origin': '*' },
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const route = `${request.method} ${url.pathname}`;
    try {
      switch (route) {
        case 'GET /': return await home(url, env);
        case 'GET /login': return await login(url, env);
        case 'GET /callback': return await callback(request, url, env);
        case 'POST /webhook': return await webhook(request, env);
        case 'GET /events': return await relay(env).fetch(request);
        case 'GET /status': return await status(env);
        case 'PUT /dev/channel':
          // Local testing only (wrangler dev --var DEV:1): pretend a channel logged in.
          if (env.DEV !== '1') break;
          return await relay(env).fetch('https://relay/channel', { method: 'PUT', body: await request.text() });
        default:
          break;
      }
      return text(404, 'Not found');
    } catch (err) {
      console.error(route, err);
      return text(500, 'Something went wrong. Check the worker logs in Cloudflare.');
    }
  },
};

// ---------- Durable Object: the channel, recent ids, and the OBS connections ----------

export class Relay {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    // Answer the sound source's keep-alive without waking this object up.
    if (typeof state.setWebSocketAutoResponse === 'function' && typeof WebSocketRequestResponsePair === 'function') {
      state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    }
  }

  async fetch(request) {
    const url = new URL(request.url);
    const storage = this.state.storage;
    switch (url.pathname) {
      case '/events': {
        if (request.headers.get('Upgrade') !== 'websocket') return text(426, 'Connect with a WebSocket');
        const [client, server] = Object.values(new WebSocketPair());
        this.state.acceptWebSocket(server);
        const channel = await storage.get('channel');
        server.send(JSON.stringify({ type: 'hello', channel: channel?.name ?? null }));
        return new Response(null, { status: 101, webSocket: client });
      }
      case '/state':
        return json({
          channel: (await storage.get('channel')) ?? null,
          last: (await storage.get('last')) ?? null,
          listeners: this.state.getWebSockets().length,
        });
      case '/channel': {
        const { userId, name } = await request.json();
        await storage.put('channel', { userId: Number(userId), name: String(name ?? '') });
        // Sound sources that connected before the login switch over from the live feed now.
        const hello = JSON.stringify({ type: 'hello', channel: String(name ?? '') });
        for (const ws of this.state.getWebSockets()) {
          try { ws.send(hello); } catch { /* closing */ }
        }
        return text(200, 'Saved');
      }
      case '/publish': {
        const { messageId, data } = await request.json();
        const channel = await storage.get('channel');
        if (!channel || Number(data?.broadcaster?.user_id) !== channel.userId) return text(200, 'Ignored: not this channel');
        const seen = (await storage.get('seen')) || [];
        if (messageId && seen.includes(messageId)) return text(200, 'Ignored: already sent');
        if (messageId) {
          seen.push(messageId);
          if (seen.length > SEEN_MAX) seen.splice(0, seen.length - SEEN_MAX);
          await storage.put('seen', seen);
        }
        const msg = {
          type: 'reward',
          id: String(data?.id ?? ''),
          title: String(data?.reward?.title ?? ''),
          user: String(data?.redeemer?.username ?? ''),
          text: String(data?.user_input ?? ''),
          status: String(data?.status ?? ''),
          at: String(data?.redeemed_at ?? new Date().toISOString()),
        };
        await storage.put('last', msg);
        const out = JSON.stringify(msg);
        let sent = 0;
        for (const ws of this.state.getWebSockets()) {
          try { ws.send(out); sent++; } catch { /* closing */ }
        }
        return text(200, `Sent to ${sent} sound source(s)`);
      }
      default:
        return text(404, 'Not found');
    }
  }

  // Without auto-response support (older runtimes), answer pings here.
  webSocketMessage(ws, message) {
    if (message === 'ping') ws.send('pong');
  }

  webSocketClose(ws, code) {
    // 1005 and 1006 only describe a close; they can't be sent back.
    try { ws.close(!code || code === 1005 || code === 1006 ? 1000 : code, 'Closed'); } catch { /* already closed */ }
  }

  webSocketError(ws) {
    try { ws.close(1011, 'Error'); } catch { /* already closed */ }
  }
}
