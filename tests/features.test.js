// Loads the real browser scripts and feature files into Node (they attach to globalThis.KO).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../public/shared/parts.js';
import '../public/shared/normalize.js';
import '../public/shared/settings.js';
import '../public/shared/features.js';
import '../public/shared/fonts.js';
import '../public/shared/testdata.js';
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

test('features with their own Browser source only run on their own link', () => {
  const sounds = feature('reward-sounds');
  assert.equal(sounds.ownSource, true);
  assert.equal(KO.runsHere(sounds, null), false, 'not in the chat overlay');
  assert.equal(KO.runsHere(feature('appearance'), null), true);
  assert.equal(KO.runsHere(sounds, 'reward-sounds'), true);
  assert.equal(KO.runsHere(feature('chat-alerts'), 'reward-sounds'), false, 'nothing else on the sound link');
});

test('a test reward from the dashboard can carry its own title', () => {
  const evt = KO.normalize(...Object.values(KO.makeTest('reward', null, { title: 'Scare me' }))).evt;
  assert.equal(evt.type, 'reward');
  assert.equal(evt.title, 'Scare me');
  assert.ok(KO.makeTest('reward', null).data.reward_title, 'random sample title without one');
});

// ---------- Reward sounds ----------

const rewardSounds = () => feature('reward-sounds');
const reward = (title, test = false) => ({ ...KO.normalize('RewardRedeemedEvent', { username: 'viewer', reward_title: title }).evt, ...(test ? { test } : {}) });

/** Stand-in for the browser's Audio element. */
class FakeAudio {
  static made = [];
  constructor(url) {
    Object.assign(this, { url, volume: 1, paused: true, listeners: {} });
    FakeAudio.made.push(this);
  }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] || []) fn(); }
  play() { this.paused = false; return Promise.resolve(); }
  pause() { this.paused = true; }
}

/** Runs fn with the fake Audio, an api for the given settings, and the reports it got. */
async function withSounds(values, fn, extra = {}) {
  const f = rewardSounds();
  const realAudio = globalThis.Audio;
  globalThis.Audio = FakeAudio;
  FakeAudio.made = [];
  const reports = [];
  const api = { ...fakeApi(f, { features: { 'reward-sounds': { values } } }), preview: false, report: (d) => reports.push(d), log: () => {}, ...extra };
  try {
    f.def.onSettings(api.settings(), api);
    await fn(api, reports);
  } finally {
    f.def.stop(api); // also clears the stall timers
    globalThis.Audio = realAudio;
  }
}

test('reward sounds: file names, full paths and links become playable URLs', () => {
  const { soundUrl } = rewardSounds().def;
  assert.equal(soundUrl('ding.wav'), '../../features/reward-sounds/sounds/ding.wav');
  assert.equal(soundUrl('my sounds/boom #1.mp3'), '../../features/reward-sounds/sounds/my%20sounds/boom%20%231.mp3');
  assert.equal(soundUrl('"C:\\Sounds\\קול 1.mp3"'), `file:///C:/Sounds/${encodeURIComponent('קול 1.mp3')}`);
  assert.equal(soundUrl('/Users/me/boom.mp3'), 'file:///Users/me/boom.mp3');
  assert.equal(soundUrl('https://example.com/a.mp3?x=1'), 'https://example.com/a.mp3?x=1');
  for (const bad of ['', '   ', 'javascript:alert(1)', 'data:audio/wav;base64,AAAA', '../secret.mp3', 'a/../../b.mp3', 'C:\\']) {
    assert.equal(soundUrl(bad), null, bad);
  }
});

test('reward sounds: titles match ignoring case and spaces, * catches the rest', () => {
  const { parseSounds, titleKey } = rewardSounds().def;
  const warnings = [];
  const { byTitle, fallback } = parseSounds(['Hydrate!\tding.wav', '  SCARE   me \tboom.mp3', 'no tab here', 'Bad\tjavascript:x', '*\thttps://example.com/any.mp3'], (m) => warnings.push(m));
  assert.deepEqual([...byTitle.keys()], ['hydrate!', 'scare me']);
  assert.equal(byTitle.get(titleKey('Scare Me')).url, '../../features/reward-sounds/sounds/boom.mp3');
  assert.equal(fallback.url, 'https://example.com/any.mp3');
  assert.equal(warnings.length, 2);
});

test('reward sounds: one at a time, in order, at the set volume', () => withSounds(
  { sounds: ['Hydrate!\tding.wav', '*\tany.mp3'], volume: 50 },
  async (api, reports) => {
    const f = rewardSounds();
    f.def.onKickEvent(reward('hydrate!'), api);
    f.def.onKickEvent(reward('Something else'), api);
    f.def.onKickEvent({ type: 'sub', user: {}, months: 1 }, api);
    assert.equal(FakeAudio.made.length, 1, 'the second sound waits');
    const [first] = FakeAudio.made;
    assert.equal(first.url, '../../features/reward-sounds/sounds/ding.wav');
    assert.equal(first.volume, 0.5);
    first.fire('playing');
    first.fire('ended');
    assert.equal(FakeAudio.made.length, 2);
    FakeAudio.made[1].fire('error');
    assert.deepEqual(reports.map((r) => [r.title, r.state]), [
      ['Something else', 'queued'],
      ['hydrate!', 'playing'],
      ['hydrate!', 'done'],
      ['Something else', 'error'],
    ]);
    assert.match(reports[3].message, /Couldn't load the sound/);
  },
));

test('reward sounds: overlap when not waiting, and stop silences everything', () => withSounds(
  { sounds: ['A\ta.mp3', 'B\tb.mp3'], queue: false },
  async (api) => {
    const f = rewardSounds();
    f.def.onKickEvent(reward('A'), api);
    f.def.onKickEvent(reward('B'), api);
    assert.equal(FakeAudio.made.length, 2);
    assert.ok(FakeAudio.made.every((a) => !a.paused));
    f.def.stop(api);
    assert.ok(FakeAudio.made.every((a) => a.paused));
  },
));

test('reward sounds: stop drops waiting sounds', () => withSounds(
  { sounds: ['A\ta.mp3'] },
  async (api) => {
    const f = rewardSounds();
    for (let i = 0; i < 3; i++) f.def.onKickEvent(reward('A'), api);
    f.def.stop(api);
    FakeAudio.made[0].fire('ended');
    assert.equal(FakeAudio.made.length, 1, 'nothing plays after stop');
  },
));

test('reward sounds: a blocked or missing sound reports why', () => withSounds(
  { sounds: ['A\ta.mp3'] },
  async (api, reports) => {
    const realPlay = FakeAudio.prototype.play;
    FakeAudio.prototype.play = () => Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' }));
    try {
      rewardSounds().def.onKickEvent(reward('A'), api);
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      FakeAudio.prototype.play = realPlay;
    }
    assert.equal(reports[0].state, 'error');
    assert.match(reports[0].message, /blocked/);
  },
));

test('reward sounds: the dashboard plays only its own tests', () => withSounds(
  { sounds: ['A\ta.mp3'] },
  async (api, reports) => {
    const f = rewardSounds();
    f.def.onKickEvent(reward('A'), api);
    assert.equal(FakeAudio.made.length, 0, 'a real redemption plays in OBS, not here');
    f.def.onKickEvent(reward('A', true), api);
    assert.equal(FakeAudio.made.length, 1);
    f.def.onKickEvent(reward('Unknown', true), api);
    assert.deepEqual(reports.at(-1), { title: 'Unknown', state: 'nomatch' });
  },
  { preview: true },
));

test('reward sounds: relay addresses', () => {
  const { relayUrl } = rewardSounds().def;
  assert.equal(relayUrl('https://kick-reward-relay.me.workers.dev'), 'wss://kick-reward-relay.me.workers.dev/events');
  assert.equal(relayUrl(' https://relay.example.com/status '), 'wss://relay.example.com/events', 'only the address counts');
  assert.equal(relayUrl('http://localhost:8787'), 'ws://localhost:8787/events');
  assert.equal(relayUrl('http://127.0.0.1:8787/'), 'ws://127.0.0.1:8787/events');
  for (const bad of ['', 'kick-reward-relay.me.workers.dev', 'http://relay.example.com', 'javascript:alert(1)', 'wss://relay.example.com', 'https://user:pw@relay.example.com']) {
    assert.equal(relayUrl(bad), null, bad);
  }
});

/** Stand-in for the browser's WebSocket. */
class FakeWebSocket {
  static made = [];
  constructor(url) {
    Object.assign(this, { url, sent: [], closed: false });
    FakeWebSocket.made.push(this);
  }
  send(m) { this.sent.push(m); }
  close() { this.closed = true; }
  receive(msg) { this.onmessage?.({ data: typeof msg === 'string' ? msg : JSON.stringify(msg) }); }
}

async function withRelay(values, fn, extra = {}) {
  const realWs = globalThis.WebSocket;
  globalThis.WebSocket = FakeWebSocket;
  FakeWebSocket.made = [];
  try {
    await withSounds({ relay: 'https://relay.example.com', ...values }, fn, extra);
  } finally {
    globalThis.WebSocket = realWs;
  }
}

const relayReward = (id, title, status = 'pending') => ({ type: 'reward', id, title, user: 'bob', text: '', status, at: '2026-12-16T10:00:00Z' });

test('reward sounds: with a relay, each redemption plays once and the live feed is ignored', () => withRelay(
  { sounds: ['Hydrate!\tding.wav', 'B\tb.mp3'], queue: false },
  async (api, reports) => {
    const f = rewardSounds();
    assert.equal(FakeWebSocket.made.length, 1);
    const [ws] = FakeWebSocket.made;
    assert.equal(ws.url, 'wss://relay.example.com/events');
    ws.onopen();
    ws.receive({ type: 'hello', channel: 'cozy_gamer' });
    ws.receive('pong');
    ws.receive('not json');

    ws.receive(relayReward('a1', 'hydrate!'));
    assert.deepEqual(FakeAudio.made.map((a) => a.url), ['../../features/reward-sounds/sounds/ding.wav']);
    ws.receive(relayReward('a1', 'hydrate!', 'accepted')); // the same redemption, accepted later
    ws.receive(relayReward('a2', 'B', 'rejected'));
    assert.equal(FakeAudio.made.length, 1);

    f.def.onKickEvent(reward('B'), api); // the live feed's copy of a redemption
    assert.equal(FakeAudio.made.length, 1);
    f.def.onKickEvent(reward('B', true), api); // dashboard tests still play
    assert.equal(FakeAudio.made.length, 2);

    ws.receive(relayReward('a3', 'Nope'));
    assert.deepEqual(reports.at(-1), { title: 'Nope', state: 'nomatch' });

    f.def.stop(api);
    assert.equal(ws.closed, true);
  },
));

test("reward sounds: the live feed keeps playing while the relay can't deliver", () => withRelay(
  { sounds: ['A\ta.mp3'], queue: false },
  async (api) => {
    const f = rewardSounds();
    const [ws] = FakeWebSocket.made;
    f.def.onKickEvent(reward('A'), api); // still connecting
    assert.equal(FakeAudio.made.length, 1);
    ws.onopen();
    ws.receive({ type: 'hello', channel: null }); // the relay isn't logged in to Kick
    f.def.onKickEvent(reward('A'), api);
    assert.equal(FakeAudio.made.length, 2);
    ws.receive({ type: 'hello', channel: 'cozy_gamer' }); // logged in now: the relay takes over
    f.def.onKickEvent(reward('A'), api);
    assert.equal(FakeAudio.made.length, 2);
    ws.onclose(); // lost the relay: back to the live feed
    f.def.onKickEvent(reward('A'), api);
    assert.equal(FakeAudio.made.length, 3);
  },
));

test('reward sounds: "once a mod accepts them" waits for accepted', () => withRelay(
  { sounds: ['*\tany.mp3'], playWhen: 'accepted' },
  async () => {
    const [ws] = FakeWebSocket.made;
    ws.receive(relayReward('b1', 'Queue me'));
    assert.equal(FakeAudio.made.length, 0);
    ws.receive(relayReward('b1', 'Queue me', 'accepted'));
    assert.equal(FakeAudio.made.length, 1);
  },
));

test('reward sounds: the relay reconnects, and settings changes reconnect or disconnect it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  await withRelay({ sounds: ['*\tany.mp3'] }, async (api) => {
    const f = rewardSounds();
    const [first] = FakeWebSocket.made;
    first.onopen();
    t.mock.timers.tick(30000);
    assert.deepEqual(first.sent, ['ping']);
    first.onclose();
    t.mock.timers.tick(999);
    assert.equal(FakeWebSocket.made.length, 1);
    t.mock.timers.tick(1);
    assert.equal(FakeWebSocket.made.length, 2, 'retried after 1 s');

    const same = { ...api.settings() };
    f.def.onSettings(same, api);
    assert.equal(FakeWebSocket.made.length, 2, 'unchanged address: same connection');
    f.def.onSettings({ ...same, relay: 'https://other.example.com' }, api);
    assert.equal(FakeWebSocket.made[1].closed, true);
    assert.equal(FakeWebSocket.made[2].url, 'wss://other.example.com/events');
    f.def.onSettings({ ...same, relay: '' }, api);
    assert.equal(FakeWebSocket.made[2].closed, true);
    t.mock.timers.tick(60000);
    assert.equal(FakeWebSocket.made.length, 3, 'no reconnect once removed');
  });
});

test("reward sounds: the dashboard's test player never connects to the relay", () => withRelay(
  { sounds: ['*\tany.mp3'] },
  async () => {
    assert.equal(FakeWebSocket.made.length, 0);
  },
  { preview: true },
));

test('mod sync removes deleted messages', () => {
  const f = feature('mod-sync');
  const deleted = [];
  f.def.onKickEvent({ type: 'delete', messageId: 'm1' }, fakeApi(f, undefined, { deleteMessage: (id) => deleted.push(id) }));
  assert.deepEqual(deleted, ['m1']);
});
