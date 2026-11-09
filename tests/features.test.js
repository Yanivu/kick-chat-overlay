// Loads the real browser scripts and feature files into Node (they attach to globalThis.KO).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/shared/parts.js';
import '../public/shared/normalize.js';
import '../public/shared/settings.js';
import '../public/shared/features.js';
import '../public/shared/fonts.js';
import '../features/index.js';

const KO = globalThis.KO;
for (const id of KO.featureList) await import(`../features/${id}/feature.js`);
const feature = (id) => KO.features.find((f) => f.id === id);

/** Minimal stand-in for the api object overlay.js gives each feature. */
function fakeApi(f, config = { features: {} }, extra = {}) {
  const sent = [];
  return { sent, settings: () => KO.featureState(f, config).values, channel: () => null, sendMessage: (m) => sent.push(m), ...extra };
}

const chat = (text, name = 'viewer') => KO.normalize('App\\Events\\ChatMessageEvent', { id: 'x', content: text, type: 'message', sender: { id: 1, username: name, identity: { badges: [] } } }).msg;

test('every listed feature registers without errors', () => {
  for (const id of KO.featureList) {
    assert.ok(feature(id), `${id} did not register`);
    assert.equal(feature(id).error, null, `${id}: ${feature(id).error}`);
  }
});

test('settings survive the link round trip, and defaults stay out of it', () => {
  const config = { channel: 'xqc', features: { appearance: { values: { fontSize: 30, textColor: '#ff0000' } }, filters: { enabled: false } } };
  const encoded = KO.encodeConfig(config, KO.features);
  assert.match(encoded, /^[A-Za-z0-9_-]+$/, 'link-safe characters only');
  const back = KO.decodeConfig(encoded);
  assert.equal(back.channel, 'xqc');
  assert.equal(KO.featureState(feature('appearance'), back).values.fontSize, 30);
  assert.equal(KO.featureState(feature('filters'), back).enabled, false);
  assert.deepEqual(JSON.parse(Buffer.from(encoded, 'base64url').toString()), {
    c: 'xqc',
    f: { appearance: { v: { fontSize: 30, textColor: '#ff0000' } }, filters: { e: 0 } },
  });
  assert.deepEqual(KO.decodeConfig(KO.encodeConfig({ channel: '', features: {} }, KO.features)), { channel: '', features: {} });
});

test('a tampered or broken link falls back to safe values', () => {
  const evil = Buffer.from(JSON.stringify({ c: '../x', f: { appearance: { v: { fontSize: 9999, textColor: 'red;}', textDirection: 'sideways' } } } })).toString('base64url');
  const config = KO.decodeConfig(evil);
  assert.equal(config.channel, '');
  const { values } = KO.featureState(feature('appearance'), config);
  assert.equal(values.fontSize, 64);
  assert.equal(values.textColor, '#ffffff');
  assert.equal(values.textDirection, 'ltr');
  assert.deepEqual(KO.decodeConfig('%%%not base64'), { channel: '', features: {} });
});

test('filters hide commands and bots, and censor blocked words', () => {
  const f = feature('filters');
  const api = fakeApi(f, { features: { filters: { values: { blockedWords: ['darn'] } } } });
  assert.equal(f.def.onMessage(chat('!points'), api), null);
  assert.equal(f.def.onMessage(chat('hi', 'BotRix'), api), null);
  const kept = f.def.onMessage(chat('well darn it'), api);
  assert.equal(KO.textOf(kept.parts), 'well **** it');
});

test('the message pipeline drops what a feature hides and survives a crashing feature', () => {
  const broken = { f: { id: 'broken', def: { onMessage() { throw new Error('boom'); } } }, api: {} };
  const entries = [broken, { f: feature('filters'), api: fakeApi(feature('filters')) }];
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal(KO.runOnMessage(entries, chat('!points')), null);
    assert.equal(KO.textOf(KO.runOnMessage(entries, chat('hi')).parts), 'hi');
  } finally {
    console.error = quiet;
  }
});

test('chat alerts turn a gift event into an event row', () => {
  const f = feature('chat-alerts');
  const api = fakeApi(f);
  const evt = KO.normalize('GiftedSubscriptionsEvent', { gifter_username: 'Gen', gifted_usernames: ['a', 'b'] }).evt;
  f.def.onKickEvent(evt, api);
  assert.equal(api.sent.length, 1);
  assert.equal(api.sent[0].kind, 'event');
  assert.equal(api.sent[0].meta.headline, 'gifted 2 subs!');

  const hebrew = fakeApi(f, { features: { 'chat-alerts': { values: { resubText: 'חידש מנוי ל-{months} חודשים! {nope}' } } } });
  f.def.onKickEvent({ type: 'resub', user: evt.user, months: 6, text: '' }, hebrew);
  assert.equal(hebrew.sent[0].meta.headline, 'חידש מנוי ל-6 חודשים! {nope}');
});

test('filters count emotes by name for the length limit', () => {
  const f = feature('filters');
  const api = fakeApi(f, { features: { filters: { values: { maxLength: 100 } } } });
  assert.ok(f.def.onMessage(chat('[emote:4148074:HYPERCLAP] '.repeat(4)), api), 'four emotes are short on screen');
  assert.equal(f.def.onMessage(chat('a'.repeat(101)), api), null);
});

test('highlights never tags the streamer as a first-time chatter', () => {
  const f = feature('highlights');
  f.def.onChannel();
  const api = fakeApi(f, undefined, { channel: () => ({ username: 'cozy_gamer', slug: 'cozy-gamer' }) });
  assert.ok(!f.def.onMessage(chat('hi chat', 'cozy_gamer'), api).classes.includes('first-msg'));
  assert.ok(f.def.onMessage(chat('hi', 'newbie'), api).classes.includes('first-msg'));
});

test('avatars: one lookup per chatter, at most 3 at a time, only https pictures', async () => {
  const realFetch = globalThis.fetch;
  const pending = [];
  let inFlight = 0;
  let maxInFlight = 0;
  globalThis.fetch = (url) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    const user = decodeURIComponent(url.split('/').pop());
    return new Promise((resolve) => pending.push(() => {
      inFlight--;
      const pics = { Alice: 'https://files.kick.com/a.webp', Bob: null, Evil: 'javascript:alert(1)' };
      resolve(user in pics ? { ok: true, json: async () => ({ profile_pic: pics[user] }) } : { ok: false });
    }));
  };
  try {
    const { avatarUrl } = feature('avatars').def;
    const lookups = ['Alice', 'alice', 'Bob', 'Evil', 'Ghost'].map((u) => avatarUrl('xqc', u));
    while (pending.length) {
      pending.shift()();
      await new Promise((r) => setTimeout(r, 0));
    }
    assert.deepEqual(await Promise.all(lookups), ['https://files.kick.com/a.webp', 'https://files.kick.com/a.webp', null, null, null]);
    assert.equal(maxInFlight, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('avatars: when too many wait, the oldest is dropped and retried next time', async () => {
  const realFetch = globalThis.fetch;
  const held = [];
  globalThis.fetch = () => new Promise((resolve) => held.push(resolve));
  try {
    const { avatarUrl } = feature('avatars').def;
    for (let i = 0; i < 3; i++) avatarUrl('xqc', `busy${i}`); // fill the 3 running slots
    const oldest = avatarUrl('xqc', 'w0');
    for (let i = 1; i <= 50; i++) avatarUrl('xqc', `w${i}`); // 51 waiting: w0 is dropped
    assert.equal(await oldest, null);
    assert.notEqual(avatarUrl('xqc', 'w0'), oldest, 'w0 gets a fresh lookup');
  } finally {
    // Finish every queued lookup while the fake fetch is still in place.
    while (held.length) {
      held.shift()({ ok: false });
      await new Promise((r) => setTimeout(r, 0));
    }
    globalThis.fetch = realFetch;
  }
});

test('mod sync removes deleted messages', () => {
  const f = feature('mod-sync');
  const deleted = [];
  f.def.onKickEvent({ type: 'delete', messageId: 'm1' }, fakeApi(f, undefined, { deleteMessage: (id) => deleted.push(id) }));
  assert.deepEqual(deleted, ['m1']);
});
