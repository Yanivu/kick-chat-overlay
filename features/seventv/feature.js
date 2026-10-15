// 7TV keys Kick channels by the streamer's Kick *user* id.
(() => {
  const API = 'https://7tv.io/v3';
  let emotes = new Map(); // name -> { url, zeroWidth }
  let loading = 0;

  async function getJson(url) {
    const res = await fetch(url);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`7TV returned HTTP ${res.status}`);
    return res.json();
  }

  function addSet(map, set) {
    for (const e of set?.emotes || []) {
      const host = e.data?.host;
      if (!e.name || !host?.url) continue;
      const files = (host.files || []).map((f) => f.name);
      const file = ['2x.webp', '1x.webp', '2x.gif', '2x.png'].find((f) => files.includes(f)) || '2x.webp';
      // Zero-width flag: 1 on the active emote, or 256 on the emote itself.
      const zeroWidth = !!((e.flags & 1) || (e.data?.flags & 256));
      map.set(e.name, { url: `https:${host.url}/${file}`, zeroWidth });
    }
  }

  async function load(api) {
    const run = ++loading;
    const s = api.settings();
    const channel = api.channel();
    const map = new Map();
    try {
      if (s.globalEmotes) addSet(map, await getJson(`${API}/emote-sets/global`));
      // Channel emotes override globals with the same name.
      if (s.channelEmotes && channel?.userId) addSet(map, (await getJson(`${API}/users/kick/${channel.userId}`))?.emote_set);
      if (run === loading) emotes = map;
      api.log(`${map.size} 7TV emotes loaded`);
    } catch (err) {
      api.log(`could not load 7TV emotes: ${err.message}`);
    }
  }

  KO.register('seventv', {
    name: '7TV emotes',
    description: 'Shows 7TV emotes (your channel set plus 7TV globals) in chat, including zero-width emotes. Changed your 7TV set? Refresh the browser source in OBS.',
    order: 15,
    settings: [
      { key: 'channelEmotes', type: 'toggle', label: "Your channel's 7TV emotes", default: true },
      { key: 'globalEmotes', type: 'toggle', label: '7TV global emotes', default: true },
    ],

    onSettings(_values, api) {
      load(api);
    },
    onChannel(_channel, api) {
      load(api);
    },

    onMessage(msg) {
      if (!emotes.size) return msg;
      msg.parts = KO.mapText(msg.parts, (text) => {
        const words = text.split(/(\s+)/);
        if (!words.some((w) => emotes.has(w))) return null;
        return words.filter((w) => w !== '').map((w) => {
          const e = emotes.get(w);
          return e ? { type: 'emote', name: w, url: e.url, provider: '7tv', zeroWidth: e.zeroWidth } : { type: 'text', text: w };
        });
      });
      return msg;
    },
  });
})();
