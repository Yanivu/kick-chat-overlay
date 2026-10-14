import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../src/app.js';
import { FeatureManager } from '../src/features.js';
import { SettingsStore } from '../src/settings.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quiet = { info() {}, warn() {}, error() {}, debug() {} };
let app;
let base;
let tmp;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kick-overlay-'));
  // Keep tests offline: 7TV would otherwise download emotes on start.
  fs.writeFileSync(path.join(tmp, 'settings.json'), JSON.stringify({ features: { seventv: { enabled: false } } }));
  app = await createApp({ root, dataDir: tmp, autoConnect: false, log: quiet });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.server.address().port}`;
});

after(async () => {
  await app.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const call = async (method, p, body, headers = {}) => {
  const res = await fetch(base + p, {
    method,
    headers: { ...(method === 'GET' ? {} : { 'content-type': 'application/json' }), ...headers },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  return { status: res.status, body: await res.json().catch(() => null) };
};

/** Collect SSE events until `until(events)` is true. */
async function listen(until, action) {
  const res = await fetch(`${base}/api/events?client=test`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  const events = [];
  let buf = '';
  const done = (async () => {
    for (;;) {
      const { value, done: end } = await reader.read();
      if (end) return;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) !== -1) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const ev = /^event: (.+)$/m.exec(block)?.[1];
        if (ev) events.push({ event: ev, data: JSON.parse(/^data: (.+)$/m.exec(block)?.[1] ?? 'null') });
      }
      if (until(events)) return;
    }
  })();
  await action();
  await Promise.race([done, new Promise((_, rej) => setTimeout(() => rej(new Error('timed out waiting for events')), 5000))]);
  reader.cancel();
  return events;
}

test('state lists the built-in features', async () => {
  const { status, body } = await call('GET', '/api/state');
  assert.equal(status, 200);
  const ids = body.features.map((f) => f.id);
  for (const id of ['appearance', 'filters', 'highlights', 'chat-alerts', 'mod-sync', 'spotlight']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('_template'));
  assert.ok(body.features.every((f) => !f.error), 'no feature has a load error');
});

test('settings are validated and broadcast', async () => {
  const events = await listen(
    (ev) => ev.some((e) => e.event === 'settings'),
    async () => {
      const { body } = await call('PUT', '/api/features/appearance', { values: { fontSize: 999, bubbleStyle: 'nope', textColor: '#123456' } });
      assert.equal(body.values.fontSize, 64);
      assert.equal(body.values.bubbleStyle, 'box');
      assert.equal(body.values.textColor, '#123456');
    },
  );
  assert.equal(events.find((e) => e.event === 'settings').data.id, 'appearance');
});

test('test messages flow to overlays as preview-only', async () => {
  const events = await listen(
    (ev) => ev.some((e) => e.event === 'chat'),
    () => call('POST', '/api/test', { type: 'chat' }),
  );
  const msg = events.find((e) => e.event === 'chat').data;
  assert.equal(msg.kind, 'chat');
  assert.equal(msg.previewOnly, true);
});

test('chat alerts turn a gift event into an event row', async () => {
  const events = await listen(
    (ev) => ev.some((e) => e.event === 'chat' && e.data.kind === 'event'),
    () => call('POST', '/api/test', { type: 'giftsub', toObs: true }),
  );
  const msg = events.find((e) => e.event === 'chat' && e.data.kind === 'event').data;
  assert.equal(msg.event, 'giftsub');
  assert.match(msg.meta.headline, /gifted \d+ subs?!/);
  assert.equal(msg.previewOnly, false);
});

test('filters hide commands and bots; mod sync removes deleted messages', async () => {
  const s = { id: 1, username: 'viewer', identity: { badges: [] } };
  await app.handleRaw({ event: 'App\\Events\\ChatMessageEvent', data: { id: 'cmd', content: '!points', type: 'message', sender: s } });
  await app.handleRaw({ event: 'App\\Events\\ChatMessageEvent', data: { id: 'bot', content: 'hi', type: 'message', sender: { ...s, username: 'BotRix' } } });
  await app.handleRaw({ event: 'App\\Events\\ChatMessageEvent', data: { id: 'ok', content: 'hello', type: 'message', sender: s } });
  const byId = (id) => app.history.find((m) => m.id === id);
  assert.equal(byId('cmd').hiddenBy, 'filters');
  assert.equal(byId('bot').hiddenBy, 'filters');
  assert.equal(byId('ok').hiddenBy, null);

  const events = await listen(
    (ev) => ev.some((e) => e.event === 'delete'),
    () => app.handleRaw({ event: 'App\\Events\\MessageDeletedEvent', data: { id: 'z', message: { id: 'ok' } } }),
  );
  assert.equal(events.find((e) => e.event === 'delete').data.id, 'ok');
  assert.equal(byId('ok').removed, true);
});

test('spotlight message action emits a feature event', async () => {
  const target = app.history.find((m) => m.kind === 'chat');
  const events = await listen(
    (ev) => ev.some((e) => e.event === 'feature-event'),
    () => call('POST', '/api/features/spotlight/message-actions/show', { messageId: target.id }),
  );
  const fe = events.find((e) => e.event === 'feature-event').data;
  assert.equal(fe.feature, 'spotlight');
  assert.equal(fe.type, 'show');
  assert.equal(fe.data.msg.id, target.id);
});

test('requests from other websites are rejected', async () => {
  assert.equal((await call('POST', '/api/overlay/clear', {}, { origin: 'https://evil.example' })).status, 403);
  const res = await fetch(`${base}/api/overlay/clear`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' });
  assert.equal(res.status, 415);
});

test('feature server code is never served to the browser', async () => {
  assert.equal((await fetch(`${base}/features/filters/feature.js`)).status, 404);
  assert.equal((await fetch(`${base}/features/spotlight/overlay.js`)).status, 200);
});

test('a broken feature is reported instead of crashing', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kick-features-'));
  try {
    fs.mkdirSync(path.join(dir, 'good'));
    fs.writeFileSync(path.join(dir, 'good', 'feature.js'), "export default { name: 'Good', settings: [{ key: 'n', type: 'range', min: 0, max: 3 }], onMessage(m) { return m.text === 'drop' ? null : m; } };");
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(path.join(dir, 'broken', 'feature.js'), 'export default { name: "Broken", oops( };');
    const store = new SettingsStore(path.join(dir, 'settings.json'), quiet);
    const fm = new FeatureManager({ dir, store, core: { getChannel: () => null, broadcast() {} }, log: quiet });
    await fm.load();
    const info = fm.info();
    assert.ok(info.find((f) => f.id === 'broken').error);
    assert.deepEqual(info.find((f) => f.id === 'good').values, { n: 0 });
    assert.equal((await fm.runMessage({ text: 'drop' })).hiddenBy, 'good');
    assert.equal((await fm.runMessage({ text: 'keep' })).hiddenBy, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
