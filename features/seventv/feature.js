import { mapText } from '../../src/parts.js';

// 7TV keys Kick channels by the streamer's Kick *user* id.
const API = 'https://7tv.io/v3';
let emotes = new Map(); // name -> { url, zeroWidth }
let loadedFor = null;

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`7TV returned HTTP ${res.status}`);
  return res.json();
}

function addSet(map, set) {
  let n = 0;
  for (const e of set?.emotes || []) {
    const host = e.data?.host;
    if (!e.name || !host?.url) continue;
    const files = (host.files || []).map((f) => f.name);
    const file = ['2x.webp', '1x.webp', '2x.gif', '2x.png'].find((f) => files.includes(f)) || '2x.webp';
    // Zero-width flag: 1 on the active emote, or 256 on the emote itself.
    const zeroWidth = !!((e.flags & 1) || (e.data?.flags & 256));
    map.set(e.name, { url: `https:${host.url}/${file}`, zeroWidth });
    n++;
  }
  return n;
}

async function load(api) {
  const s = api.settings();
  const channel = api.channel();
  const map = new Map();
  const notes = [];
  try {
    if (s.globalEmotes) notes.push(`${addSet(map, await getJson(`${API}/emote-sets/global`))} global`);
    if (s.channelEmotes && channel?.userId) {
      const user = await getJson(`${API}/users/kick/${channel.userId}`);
      // Channel emotes override globals with the same name.
      notes.push(user?.emote_set ? `${addSet(map, user.emote_set)} channel` : 'no 7TV account for this channel');
    } else if (s.channelEmotes) {
      notes.push('connect a channel to load its emotes');
    }
    emotes = map;
    loadedFor = channel?.userId ?? null;
    api.setStatus(`7TV emotes loaded: ${notes.join(', ')}.`);
  } catch (err) {
    api.setStatus(`Could not load 7TV emotes: ${err.message}`);
  }
}

export default {
  name: '7TV emotes',
  description: 'Shows 7TV emotes (your channel set plus 7TV globals) in chat, including zero-width emotes.',
  order: 15,
  settings: [
    { key: 'channelEmotes', type: 'toggle', label: "Your channel's 7TV emotes", default: true },
    { key: 'globalEmotes', type: 'toggle', label: '7TV global emotes', default: true },
  ],
  actions: {
    refresh: {
      label: '↻ Refresh emotes',
      description: 'Re-download emotes after you change your 7TV emote set',
      async run(_payload, api) {
        await load(api);
        return `Loaded ${emotes.size} emotes`;
      },
    },
  },

  async start(api) {
    emotes = new Map();
    await load(api);
  },
  async onChannel(channel, api) {
    if (channel.userId !== loadedFor) await load(api);
  },
  async onSettings(_values, api) {
    await load(api);
  },

  onMessage(msg) {
    if (!emotes.size) return msg;
    msg.parts = mapText(msg.parts, (text) => {
      const words = text.split(/(\s+)/);
      if (!words.some((w) => emotes.has(w))) return null;
      return words.filter((w) => w !== '').map((w) => {
        const e = emotes.get(w);
        return e ? { type: 'emote', name: w, url: e.url, provider: '7tv', zeroWidth: e.zeroWidth } : { type: 'text', text: w };
      });
    });
    return msg;
  },
};
