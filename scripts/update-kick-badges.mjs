// Downloads Kick's role badge icons (moderator, VIP, OG, ...) from kick.com's
// web app into public/shared/kick-badges/. Run it again if Kick changes them:
//
//   npm run update-badges
//
// Kick ships these icons inside its JavaScript as {name, viewBox, body} SVG
// data, so we scan the site's script files for them.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'shared', 'kick-badges');

// Kick icon name -> file we write. Must match public/shared/badges.js.
const ROLE_ICONS = {
  HostBadge: 'broadcaster',
  ModeratorBadge: 'moderator',
  VIPBadge: 'vip',
  OGBadge: 'og',
  FounderBadge: 'founder',
  SubscriberBadge: 'subscriber',
  VerifiedBadge: 'verified',
  StaffBadge: 'staff',
  SidekickBadge: 'sidekick',
  BotBadge: 'bot',
};
const GIFT_RE = /^Gift(\d+)$/;
const ICON_RE = /\{name:"([A-Za-z0-9_]+)",viewBox:"([0-9. ]+)",body:(['"`])((?:\\.|(?!\3).)*)\3/g;

async function crawl() {
  const html = await (await fetch('https://kick.com/')).text();
  const queue = [...html.matchAll(/["'(]([^"'()\s]*\/[^"'()\s]+\.js)["')]/g)].map((m) => m[1]);
  const seen = new Set();
  const icons = new Map();
  while (queue.length && seen.size < 600) {
    let url;
    try { url = new URL(queue.shift(), 'https://kick.com/').href; } catch { continue; }
    if (seen.has(url) || !/kick\.com|\/_next\//.test(url)) continue;
    seen.add(url);
    let js;
    try { js = await (await fetch(url)).text(); } catch { continue; }
    for (const m of js.matchAll(ICON_RE)) {
      if (ROLE_ICONS[m[1]] || GIFT_RE.test(m[1])) icons.set(m[1], { viewBox: m[2], body: m[4].replace(/\\(['"`\\])/g, '$1') });
    }
    for (const m of js.matchAll(/["'`]((?:\/_next\/static|static)\/chunks\/[^"'`]+\.js)["'`]/g)) queue.push(m[1]);
  }
  return { icons, scanned: seen.size };
}

const { icons, scanned } = await crawl();
console.log(`Scanned ${scanned} script files, found ${icons.size} badge icons.`);
const missing = Object.keys(ROLE_ICONS).filter((n) => !icons.has(n));
if (icons.size === 0) {
  console.error('No badge icons found. Kick may have changed its site; existing badge files were left untouched.');
  process.exit(1);
}

fs.mkdirSync(OUT, { recursive: true });
const gifts = [];
for (const [name, { viewBox, body }] of icons) {
  if (!body.startsWith('<') || /<script|\son\w+=/i.test(body)) {
    console.warn(`Skipping ${name}: unexpected content`);
    continue;
  }
  const gift = GIFT_RE.exec(name);
  const file = gift ? `gift-${gift[1]}` : ROLE_ICONS[name];
  if (gift) gifts.push(Number(gift[1]));
  // Inline SVG in HTML tolerates xlink:href without a namespace; .svg files don't.
  const xlink = body.includes('xlink:') ? ' xmlns:xlink="http://www.w3.org/1999/xlink"' : '';
  fs.writeFileSync(path.join(OUT, `${file}.svg`), `<svg xmlns="http://www.w3.org/2000/svg"${xlink} viewBox="${viewBox}">${body}</svg>\n`);
}
gifts.sort((a, b) => a - b);
console.log(`Wrote ${icons.size} files to ${path.relative(process.cwd(), OUT) || OUT}`);
console.log(`Gift tiers: ${gifts.join(', ')} (GIFT_TIERS in public/shared/badges.js should match)`);
if (missing.length) console.warn(`Not found (will show no icon): ${missing.join(', ')}`);
