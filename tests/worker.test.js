// The Kick reward relay (worker/src/index.js), run in Node with a fake Durable
// Object, a test signing key and a fake Kick API.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { Relay } from '../worker/src/index.js';
import { EVENT, isFresh } from '../worker/src/kick.js';

const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
  true,
  ['sign', 'verify'],
);
const spki = Buffer.from(await crypto.subtle.exportKey('spki', publicKey)).toString('base64');
const PEM = `-----BEGIN PUBLIC KEY-----\n${spki.match(/.{1,64}/g).join('\n')}\n-----END PUBLIC KEY-----`;

async function sign(id, ts, body) {
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(`${id}.${ts}.${body}`));
  return Buffer.from(sig).toString('base64');
}

function makeEnv(extra = {}) {
  const store = new Map();
  const sockets = [];
  const state = {
    storage: {
      get: async (k) => structuredClone(store.get(k)),
      put: async (k, v) => { store.set(k, structuredClone(v)); },
    },
    getWebSockets: () => sockets,
    acceptWebSocket: (ws) => sockets.push(ws),
  };
  const relay = new Relay(state, {});
  const env = {
    KICK_CLIENT_ID: 'cid',
    KICK_CLIENT_SECRET: 'csecret',
    KICK_USERNAME: 'Cozy_Gamer',
    KICK_PUBLIC_KEY: PEM,
    RELAY: {
      idFromName: (n) => n,
      get: () => ({ fetch: (input, init) => relay.fetch(input instanceof Request ? input : new Request(input, init)) }),
    },
    ...extra,
  };
  return { env, store, sockets };
}

const listener = () => ({ sent: [], send(m) { this.sent.push(JSON.parse(m)); } });

const redemption = (over = {}) => ({
  id: 'r1',
  user_input: 'stay hydrated',
  status: 'pending',
  redeemed_at: '2026-12-16T10:00:00Z',
  reward: { id: 'w1', title: 'Hydrate!', cost: 100, description: '' },
  redeemer: { user_id: 5, username: 'bob' },
  broadcaster: { user_id: 42, username: 'Cozy_Gamer' },
  ...over,
});

async function postWebhook(env, data, { id = 'msg-1', ts = new Date().toISOString(), type = EVENT, tamper = false } = {}) {
  const body = JSON.stringify(data);
  const signature = await sign(id, ts, body);
  return worker.fetch(new Request('https://relay.test/webhook', {
    method: 'POST',
    body: tamper ? body.replace('Hydrate', 'Hacked') : body,
    headers: {
      'Kick-Event-Message-Id': id,
      'Kick-Event-Message-Timestamp': ts,
      'Kick-Event-Signature': signature,
      'Kick-Event-Type': type,
      'Kick-Event-Version': '1',
    },
  }), env);
}

/** Replaces global fetch with a fake Kick API for the duration of fn. */
async function withKick(routes, fn) {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const key = `${init.method || 'GET'} ${u.origin}${u.pathname}`;
    calls.push({ key, url: u, init });
    const handler = routes[key];
    if (!handler) return new Response('{"message":"not faked"}', { status: 500 });
    const [status, body] = handler(u, init);
    return new Response(JSON.stringify(body), { status });
  };
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = real;
  }
}

const callbackRequest = (state = 'st8', cookieState = 'st8') => new Request(`https://relay.test/callback?code=abc&state=${state}`, {
  headers: { Cookie: `other=1; ko_oauth=${cookieState}.verifier123` },
});

test('worker: a signed redemption reaches every sound source once', async () => {
  const { env, sockets, store } = makeEnv();
  store.set('channel', { userId: 42, name: 'Cozy_Gamer' });
  sockets.push(listener(), listener());

  const res = await postWebhook(env, redemption());
  assert.equal(res.status, 200);
  for (const s of sockets) {
    assert.deepEqual(s.sent, [{ type: 'reward', id: 'r1', title: 'Hydrate!', user: 'bob', text: 'stay hydrated', status: 'pending', at: '2026-12-16T10:00:00Z' }]);
  }

  // Kick retries with the same message id: not sent again.
  await postWebhook(env, redemption());
  assert.equal(sockets[0].sent.length, 1);
  // The same redemption accepted later is a new message.
  await postWebhook(env, redemption({ status: 'accepted' }), { id: 'msg-2' });
  assert.equal(sockets[0].sent.length, 2);
  assert.equal(sockets[0].sent[1].status, 'accepted');

  const status = await worker.fetch(new Request('https://relay.test/status'), env);
  assert.equal(status.headers.get('Access-Control-Allow-Origin'), '*');
  const body = await status.json();
  assert.equal(body.ready, true);
  assert.equal(body.channel, 'Cozy_Gamer');
  assert.equal(body.listeners, 2);
  assert.equal(body.last.status, 'accepted');
});

test('worker: rejects bad signatures, drops old webhooks', async () => {
  const { env, sockets, store } = makeEnv();
  store.set('channel', { userId: 42, name: 'Cozy_Gamer' });
  sockets.push(listener());

  assert.equal((await postWebhook(env, redemption(), { tamper: true })).status, 401);
  const old = new Date(Date.now() - 10 * 60 * 1000).toISOString();
  const late = await postWebhook(env, redemption(), { ts: old });
  assert.equal(late.status, 200, "genuine but late: Kick mustn't see a failure");
  assert.equal(await late.text(), 'Ignored: too old');
  const unsigned = await worker.fetch(new Request('https://relay.test/webhook', { method: 'POST', body: '{}' }), env);
  assert.equal(unsigned.status, 401);
  assert.equal(sockets[0].sent.length, 0);
});

test("worker: fetches Kick's signing key once and reuses it", async () => {
  const { env, sockets, store } = makeEnv({ KICK_PUBLIC_KEY: '' });
  store.set('channel', { userId: 42, name: 'Cozy_Gamer' });
  sockets.push(listener());
  const routes = { 'GET https://api.kick.com/public/v1/public-key': () => [200, { data: { public_key: PEM } }] };
  await withKick(routes, async (calls) => {
    assert.equal((await postWebhook(env, redemption(), { id: 'k1' })).status, 200);
    assert.equal((await postWebhook(env, redemption({ id: 'r2' }), { id: 'k2' })).status, 200);
    // A forged one doesn't refetch right away either.
    assert.equal((await postWebhook(env, redemption({ id: 'r3' }), { id: 'k3', tamper: true })).status, 401);
    assert.equal(calls.length, 1);
  });
  assert.deepEqual(sockets[0].sent.map((m) => m.id), ['r1', 'r2']);
});

test('worker: ignores other channels and other events', async () => {
  const { env, sockets, store } = makeEnv();
  sockets.push(listener());
  // Not logged in yet: nothing to match against.
  await postWebhook(env, redemption());
  store.set('channel', { userId: 42, name: 'Cozy_Gamer' });
  await postWebhook(env, redemption({ broadcaster: { user_id: 7, username: 'someone_else' } }), { id: 'msg-3' });
  const other = await postWebhook(env, { message_id: 'x' }, { id: 'msg-4', type: 'chat.message.sent' });
  assert.equal(other.status, 200);
  assert.equal(sockets[0].sent.length, 0);
});

test('worker: login needs the secrets, then sends you to Kick with PKCE', async () => {
  const bare = makeEnv({ KICK_CLIENT_SECRET: '', KICK_USERNAME: ' ' });
  const res = await worker.fetch(new Request('https://relay.test/login'), bare.env);
  assert.equal(res.status, 503);
  const html = await res.text();
  assert.match(html, /KICK_CLIENT_SECRET/);
  assert.match(html, /KICK_USERNAME/);

  const { env } = makeEnv();
  const go = await worker.fetch(new Request('https://relay.test/login'), env);
  assert.equal(go.status, 302);
  const to = new URL(go.headers.get('Location'));
  assert.equal(to.origin + to.pathname, 'https://id.kick.com/oauth/authorize');
  assert.equal(to.searchParams.get('client_id'), 'cid');
  assert.equal(to.searchParams.get('redirect_uri'), 'https://relay.test/callback');
  assert.equal(to.searchParams.get('code_challenge_method'), 'S256');
  assert.match(to.searchParams.get('scope'), /events:subscribe/);
  const cookie = go.headers.get('Set-Cookie');
  assert.match(cookie, new RegExp(`^ko_oauth=${to.searchParams.get('state')}\\.[\\w-]{43};`));
  assert.match(cookie, /HttpOnly/);
});

const kickRoutes = ({ name = 'cozy-gamer', subscribed = false } = {}) => ({
  'POST https://id.kick.com/oauth/token': (u, init) => {
    const form = new URLSearchParams(init.body);
    assert.equal(form.get('client_secret'), 'csecret');
    assert.equal(form.get('code_verifier'), 'verifier123');
    assert.equal(form.get('redirect_uri'), 'https://relay.test/callback');
    return [200, { access_token: 'tok', token_type: 'Bearer', expires_in: 7200 }];
  },
  'GET https://api.kick.com/public/v1/users': () => [200, { data: [{ user_id: 42, name }], message: 'OK' }],
  'GET https://api.kick.com/public/v1/events/subscriptions': () => [200, { data: subscribed ? [{ id: 's1', event: EVENT, broadcaster_user_id: 42 }] : [] }],
  'POST https://api.kick.com/public/v1/events/subscriptions': () => [200, { data: [{ name: EVENT, version: 1, subscription_id: 's2' }] }],
});

test('worker: callback subscribes your channel once and keeps no token', async () => {
  const { env, store, sockets } = makeEnv();
  sockets.push(listener()); // a sound source that connected before the login
  await withKick(kickRoutes(), async (calls) => {
    const res = await worker.fetch(callbackRequest(), env);
    assert.equal(res.status, 200, await res.clone().text());
    const post = calls.find((c) => c.key === 'POST https://api.kick.com/public/v1/events/subscriptions');
    assert.deepEqual(JSON.parse(post.init.body), { broadcaster_user_id: 42, events: [{ name: EVENT, version: 1 }], method: 'webhook' });
    assert.equal(post.init.headers.Authorization, 'Bearer tok');
  });
  assert.deepEqual(store.get('channel'), { userId: 42, name: 'cozy-gamer' });
  assert.deepEqual(sockets[0].sent, [{ type: 'hello', channel: 'cozy-gamer' }], 'it hears about the login');
  assert.ok(![...store.values()].some((v) => JSON.stringify(v).includes('tok')), 'the token is not stored');

  // Logging in again doesn't add a second subscription.
  await withKick(kickRoutes({ subscribed: true }), async (calls) => {
    const res = await worker.fetch(callbackRequest(), env);
    assert.equal(res.status, 200);
    assert.ok(!calls.some((c) => c.key.startsWith('POST https://api.kick.com')));
  });
});

test('worker: callback refuses other accounts and expired logins', async () => {
  const { env, store } = makeEnv();
  await withKick(kickRoutes({ name: 'stranger' }), async (calls) => {
    const res = await worker.fetch(callbackRequest(), env);
    assert.equal(res.status, 403);
    assert.match(await res.text(), /stranger/);
    assert.ok(!calls.some((c) => c.key.startsWith('POST https://api.kick.com')));
  });
  await withKick(kickRoutes(), async (calls) => {
    const res = await worker.fetch(callbackRequest('st8', 'other'), env);
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  });
  assert.equal(store.get('channel'), undefined);
});

test('worker: callback explains Kick errors', async () => {
  const { env } = makeEnv();
  const routes = { ...kickRoutes(), 'POST https://api.kick.com/public/v1/events/subscriptions': () => [200, { data: [{ name: EVENT, version: 1, error: 'webhooks are not enabled for this app' }] }] };
  await withKick(routes, async () => {
    const res = await worker.fetch(callbackRequest(), env);
    assert.equal(res.status, 502);
    assert.match(await res.text(), /webhooks are not enabled/);
  });
});

test('worker: home page shows the URLs to paste into Kick, escaped', async () => {
  const { env, store } = makeEnv({ KICK_CLIENT_ID: '' });
  store.set('channel', { userId: 42, name: '<b>x</b>' });
  const res = await worker.fetch(new Request('https://relay.test/'), env);
  const html = await res.text();
  assert.match(html, /https:\/\/relay\.test\/callback/);
  assert.match(html, /https:\/\/relay\.test\/webhook/);
  assert.match(html, /KICK_CLIENT_ID/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>x<\/b>/);
});

test('worker: dev route only works with DEV=1', async () => {
  const { env } = makeEnv();
  const put = () => new Request('https://relay.test/dev/channel', { method: 'PUT', body: '{"userId":1,"name":"t"}' });
  assert.equal((await worker.fetch(put(), env)).status, 404);
  assert.equal((await worker.fetch(put(), { ...env, DEV: '1' })).status, 200);
});

test('worker: webhook timestamps', () => {
  const now = Date.parse('2026-12-16T10:00:00Z');
  assert.equal(isFresh('2026-12-16T09:58:00Z', now), true);
  assert.equal(isFresh('2026-12-16T09:50:00Z', now), false);
  assert.equal(isFresh(String(now / 1000), now), true);
  assert.equal(isFresh(String(now), now), true);
  assert.equal(isFresh('soon', now), false);
});
