import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { badgeIconUrl } from '../public/shared/badges.js';

const publicDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

test('sub gifter icon follows Kick gift tiers', () => {
  const tier = (n) => badgeIconUrl('sub_gifter', n);
  assert.equal(tier(undefined), '/shared/kick-badges/gift-1.svg');
  assert.equal(tier(4), '/shared/kick-badges/gift-1.svg');
  assert.equal(tier(5), '/shared/kick-badges/gift-5.svg');
  assert.equal(tier(99), '/shared/kick-badges/gift-50.svg');
  assert.equal(tier(120), '/shared/kick-badges/gift-100.svg');
  assert.equal(tier(999), '/shared/kick-badges/gift-950.svg');
  assert.equal(tier(1500), '/shared/kick-badges/gift-1000.svg');
  assert.equal(tier(99999), '/shared/kick-badges/gift-5000.svg');
});

test('role badges map to Kick icons, unknown ones to nothing', () => {
  assert.equal(badgeIconUrl('moderator'), '/shared/kick-badges/moderator.svg');
  assert.equal(badgeIconUrl('made_up_role'), null);
});

test('every icon the overlay can ask for exists', () => {
  const roles = ['broadcaster', 'moderator', 'vip', 'og', 'founder', 'subscriber', 'verified', 'staff', 'sidekick', 'bot'];
  const counts = [1, 5, 10, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000, 2000, 3000, 4000, 5000];
  const urls = [...roles.map((r) => badgeIconUrl(r)), ...counts.map((n) => badgeIconUrl('sub_gifter', n))];
  for (const url of urls) {
    const file = path.join(publicDir, url);
    assert.ok(fs.existsSync(file), `missing ${url}`);
    assert.match(fs.readFileSync(file, 'utf8'), /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  }
});
