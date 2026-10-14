import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, finalizeParts, mapText, textOf, hasLink } from '../src/parts.js';
import { normalize } from '../src/normalize.js';
import { coerceValue, SettingsStore } from '../src/settings.js';

const sender = (extra = {}) => ({
  id: 7,
  username: 'Tester',
  slug: 'tester',
  identity: {
    color: '#E26EFF',
    badges: [{ type: 'moderator', text: 'Moderator' }, { type: 'subscriber', text: 'Subscriber', count: 5 }],
    badges_v2: [
      { name: 'level', badge_type: 'global', image_url: 'https://ext.cdn.kick.com/chat/badges/11.png', metadata: { level: 11 }, selected: false },
      { name: 'GOAT', badge_type: 'global', image_url: 'https://ext.cdn.kick.com/chat/badges/goat.png', selected: true },
    ],
  },
  ...extra,
});

test('tokenize splits Kick emotes from text', () => {
  const parts = tokenize('hi [emote:37226:KEKW] there');
  assert.deepEqual(parts.map((p) => p.type), ['text', 'emote', 'text']);
  assert.equal(parts[1].name, 'KEKW');
  assert.equal(parts[1].url, 'https://files.kick.com/emotes/37226/fullsize');
  assert.equal(textOf(parts), 'hi KEKW there');
});

test('finalizeParts finds links and mentions and merges text', () => {
  const parts = finalizeParts(mapText(tokenize('yo @Someone see https://kick.com/x. ok'), () => null));
  assert.deepEqual(parts.map((p) => p.type), ['text', 'mention', 'text', 'link', 'text']);
  assert.equal(parts[3].text, 'https://kick.com/x');
  assert.ok(hasLink('go to www.example.com now'));
  assert.ok(!hasLink('no links here'));
});

test('normalize: chat message with badges and reply', () => {
  const channel = { subscriberBadges: [{ months: 1, src: 'https://files.kick.com/sub1.png' }, { months: 3, src: 'https://files.kick.com/sub3.png' }] };
  const r = normalize('App\\Events\\ChatMessageEvent', {
    id: 'abc', content: 'hello [emote:1:wave]', type: 'reply', created_at: '2026-10-14T10:20:26+00:00', sender: sender(),
    metadata: { original_sender: { username: 'Other' }, original_message: { content: 'first [emote:2:pog]' } },
  }, channel);
  assert.equal(r.type, 'chat');
  const m = r.msg;
  assert.equal(m.id, 'abc');
  assert.equal(m.user.color, '#E26EFF');
  assert.deepEqual(m.user.roles, ['moderator', 'subscriber']);
  assert.equal(m.user.badges.find((b) => b.type === 'subscriber').image, 'https://files.kick.com/sub3.png');
  assert.ok(m.user.badges.some((b) => b.type === 'level'));
  assert.ok(m.user.badges.some((b) => b.type === 'cosmetic' && b.label === 'GOAT'));
  assert.deepEqual(m.reply, { user: 'Other', text: 'first pog' });
});

test('normalize: events', () => {
  assert.deepEqual(normalize('App\\Events\\MessageDeletedEvent', { id: 'x', message: { id: 'm1' } }).evt, { type: 'delete', messageId: 'm1' });
  const ban = normalize('App\\Events\\UserBannedEvent', { user: { id: 3, username: 'Bad', slug: 'bad' }, permanent: false, expires_at: '2026-01-01' }).evt;
  assert.equal(ban.type, 'ban');
  assert.equal(ban.user.slug, 'bad');
  const gift = normalize('GiftedSubscriptionsEvent', { gifter_username: 'Gen', gifted_usernames: ['a', 'b', 'c'] }).evt;
  assert.equal(gift.count, 3);
  const resub = normalize('App\\Events\\ChatMessageEvent', { id: 'r', type: 'celebration', content: 'yay', sender: sender(), metadata: { celebration: { total_months: 12 } } }).evt;
  assert.equal(resub.type, 'resub');
  assert.equal(resub.months, 12);
  const host = normalize('App\\Events\\StreamHostedEvent', { user: { username: 'Raider' }, message: { numberOfViewers: 50 } }).evt;
  assert.equal(host.viewers, 50);
  assert.equal(normalize('Something\\New', { a: 1 }).evt.type, 'other');
});

test('coerceValue validates every field type', () => {
  assert.equal(coerceValue({ type: 'range', min: 0, max: 10, default: 5 }, 99), 10);
  assert.equal(coerceValue({ type: 'number', default: 5 }, 'abc'), 5);
  assert.equal(coerceValue({ type: 'toggle', default: true }, 'false'), false);
  assert.equal(coerceValue({ type: 'color', default: '#000000' }, 'red; background:url(x)'), '#000000');
  assert.equal(coerceValue({ type: 'color', default: '#000000' }, '#12ab34'), '#12ab34');
  assert.equal(coerceValue({ type: 'select', options: ['a', { value: 'b' }], default: 'a' }, 'b'), 'b');
  assert.equal(coerceValue({ type: 'select', options: ['a'], default: 'a' }, 'zzz'), 'a');
  assert.deepEqual(coerceValue({ type: 'list', default: [] }, ' one \n\n two '), ['one', 'two']);
});

test('SettingsStore fills defaults and keeps core features on', () => {
  const store = new SettingsStore('unused.json', { warn() {} });
  const feature = { id: 'x', core: false, settings: [{ key: 'size', type: 'range', min: 1, max: 5, default: 3 }] };
  assert.deepEqual(store.getFeature(feature), { enabled: true, values: { size: 3 } });
  store.save = () => {};
  store.setValues(feature, { size: 50, unknown: 1 });
  assert.deepEqual(store.getFeature(feature).values, { size: 5 });
  store.setEnabled(feature, false);
  assert.equal(store.getFeature(feature).enabled, false);
  const core = { id: 'c', core: true, settings: [] };
  store.setEnabled(core, false);
  assert.equal(store.getFeature(core).enabled, true);
});
