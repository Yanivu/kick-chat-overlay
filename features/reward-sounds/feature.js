// Plays a sound when a viewer redeems a channel point reward.
//
// This feature has its own OBS Browser source (ownSource): it never runs in the
// chat overlay. The dashboard's "Reward sounds" tab edits it, tests each sound,
// and gives the link for that source (overlay link + &only=reward-sounds).
//
// Redemptions come from Kick's live chat feed, or, when a relay is set, from
// Kick's official API through the streamer's own relay (worker/ in this repo),
// which passes Kick's webhooks on over a WebSocket.
(() => {
  const FOLDER = '../../features/reward-sounds/sounds/';
  const MAX_WAITING = 10; // a burst of redemptions beyond this is skipped, not played minutes later
  const STALL_MS = 10000;
  const PING_MS = 30000; // keeps the relay connection alive through proxies
  const SEEN_MAX = 200; // redemption ids remembered, so each one plays once

  const LOAD_ERROR = "Couldn't load the sound. Check the file name (and that the file is in the sounds folder), the full path, or the link.";
  const BLOCKED = "The browser blocked the sound. Check that autoplay isn't blocked in its site settings, or try Chrome.";
  const STALLED = "The sound didn't start within 10 seconds.";
  const TOO_MANY = 'Too many sounds were waiting, so this one was skipped.';

  /** Reward titles match ignoring upper/lower case and extra spaces. */
  const titleKey = (title) => String(title ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

  const encodePath = (segments) => segments.map((s) => encodeURIComponent(s)).join('/');

  /**
   * A sound as typed in the dashboard -> URL to play, or null if it can't be one.
   * Accepts a file name in this feature's sounds/ folder, a full path on this PC
   * (C:\Sounds\boom.mp3 or /Users/me/boom.mp3), or an http(s)/file link.
   */
  function soundUrl(value) {
    const v = String(value ?? '').trim().replace(/^["']+|["']+$/g, '').trim(); // Windows "Copy as path" adds quotes
    if (!v) return null;
    if (/^(?:https?|file):\/\//i.test(v)) {
      try { return new URL(v).href; } catch { return null; }
    }
    if (/^[a-z]:[\\/]/i.test(v)) {
      const [drive, ...rest] = v.replace(/\\/g, '/').split('/');
      const segments = rest.filter(Boolean);
      return segments.length ? `file:///${drive}/${encodePath(segments)}` : null;
    }
    if (v.startsWith('/')) {
      const segments = v.split('/').filter(Boolean);
      return segments.length ? `file:///${encodePath(segments)}` : null;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // javascript:, data:, ...
    const segments = v.replace(/\\/g, '/').split('/');
    if (segments.some((s) => !s || s === '.' || s === '..')) return null;
    return FOLDER + encodePath(segments);
  }

  /** Setting items ("<reward title>\t<sound>") -> lookup table. Title "*" = any other reward. */
  function parseSounds(items, warn = () => {}) {
    const byTitle = new Map();
    let fallback = null;
    for (const item of items || []) {
      const text = String(item);
      const tab = text.indexOf('\t');
      const title = tab < 0 ? '' : text.slice(0, tab).trim();
      const sound = tab < 0 ? '' : text.slice(tab + 1).trim();
      const url = soundUrl(sound);
      if (!title || !url) {
        warn(`skipped "${text.replace(/\t/g, ' → ')}": it needs a reward name and a sound file, path or link`);
        continue;
      }
      if (title === '*') fallback = { title, sound, url };
      else byTitle.set(titleKey(title), { title, sound, url });
    }
    return { byTitle, fallback };
  }

  /**
   * The relay's address as typed in the dashboard -> its WebSocket URL, or null.
   * https only, or http on this PC (a relay run with `wrangler dev` for testing).
   */
  function relayUrl(value) {
    const v = String(value ?? '').trim();
    if (!v) return null;
    let u;
    try { u = new URL(v); } catch { return null; }
    if (u.username || u.password) return null;
    const local = u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
    if (u.protocol !== 'https:' && !local) return null;
    return `${local ? 'ws' : 'wss'}://${u.host}/events`;
  }

  // ---------- Playback ----------

  let sounds = { byTitle: new Map(), fallback: null };
  let volume = 0.8;
  const queue = []; // { url, title, api } waiting for their turn
  const playing = new Map(); // Audio -> cancel()
  let busy = false; // a queued sound is playing

  function play(item, done) {
    const { api } = item;
    const audio = new Audio(item.url);
    audio.volume = volume;
    let finished = false;
    const finish = (error) => {
      if (finished) return;
      finished = true;
      clearTimeout(stall);
      playing.delete(audio);
      if (error) {
        api.log(`could not play ${item.url} for "${item.title}": ${error}`);
        api.report({ title: item.title, state: 'error', message: error });
      } else {
        api.report({ title: item.title, state: 'done' });
      }
      done();
    };
    const stall = setTimeout(() => { audio.pause(); finish(STALLED); }, STALL_MS);
    playing.set(audio, () => {
      finished = true;
      clearTimeout(stall);
      audio.pause();
    });
    audio.addEventListener('playing', () => {
      clearTimeout(stall);
      if (!finished) api.report({ title: item.title, state: 'playing' });
    });
    audio.addEventListener('ended', () => finish());
    audio.addEventListener('error', () => finish(LOAD_ERROR));
    api.log(`"${item.title}" → ${item.url}`);
    let started;
    try {
      started = audio.play();
    } catch (err) {
      return finish(err?.name === 'NotAllowedError' ? BLOCKED : LOAD_ERROR);
    }
    started?.catch?.((err) => finish(err?.name === 'NotAllowedError' ? BLOCKED : LOAD_ERROR));
  }

  function next() {
    const item = queue.shift();
    busy = !!item;
    if (item) play(item, next);
  }

  function enqueue(item, waitTurn) {
    if (!waitTurn) return play(item, () => {});
    if (queue.length >= MAX_WAITING) {
      item.api.log(`skipped "${item.title}": ${TOO_MANY}`);
      item.api.report({ title: item.title, state: 'error', message: TOO_MANY });
      return;
    }
    queue.push(item);
    if (busy) item.api.report({ title: item.title, state: 'queued' });
    else next();
  }

  function stopAll() {
    queue.length = 0;
    busy = false;
    for (const cancel of playing.values()) cancel();
    playing.clear();
  }

  function playReward(title, api) {
    const hit = sounds.byTitle.get(titleKey(title)) || sounds.fallback;
    if (!hit) {
      api.log(`no sound for the reward "${title}"`);
      api.report({ title, state: 'nomatch' });
      return;
    }
    enqueue({ url: hit.url, title, api }, api.settings().queue);
  }

  // ---------- Kick's official API, through the relay ----------

  let playWhen = 'instant';
  // live: connected, and the relay said it hears a channel. Only then does it
  // replace the live chat feed; otherwise the live feed keeps playing rewards.
  let relay = null; // { url, ws, timer, ping, retry, closed, live }
  const seen = new Set(); // redemption ids already played (oldest first)

  function onRelayMessage(r, data, api) {
    if (data === 'pong') return;
    let msg;
    try { msg = JSON.parse(data); } catch { return; }
    if (msg?.type === 'hello') {
      r.live = !!msg.channel;
      api.log(msg.channel ? `the relay gets rewards from ${msg.channel}` : 'the relay is not logged in to Kick yet (open its page and click "Log in with Kick"), so the live chat feed plays rewards for now');
      return;
    }
    if (msg?.type !== 'reward') return;
    // Kick sends a redemption again when a mod accepts or rejects it.
    const status = String(msg.status ?? '');
    if (status === 'rejected') return;
    if (playWhen === 'accepted' && status !== 'accepted') return;
    const id = String(msg.id ?? '');
    if (id) {
      if (seen.has(id)) return;
      seen.add(id);
      if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value);
    }
    playReward(String(msg.title ?? ''), api);
  }

  function connectRelay(url, api) {
    disconnectRelay();
    const r = { url, ws: null, timer: null, ping: null, retry: 0, closed: false, live: false };
    relay = r;
    const retryLater = () => {
      if (r.closed) return;
      const delay = Math.min(30000, 1000 * 2 ** r.retry++);
      api.log(`no connection to the relay, retrying in ${Math.round(delay / 1000)} s`);
      r.timer = setTimeout(open, delay);
    };
    function open() {
      if (r.closed) return;
      let ws;
      try {
        ws = new WebSocket(url);
      } catch (err) {
        api.log(`can't connect to the relay: ${err?.message || err}`);
        return retryLater();
      }
      r.ws = ws;
      ws.onopen = () => {
        r.retry = 0;
        api.log(`connected to the relay ${url}`);
        clearInterval(r.ping);
        r.ping = setInterval(() => { try { ws.send('ping'); } catch { /* closing */ } }, PING_MS);
      };
      ws.onmessage = (e) => onRelayMessage(r, e.data, api);
      ws.onclose = () => {
        clearInterval(r.ping);
        if (r.ws !== ws) return;
        r.ws = null;
        if (r.live) api.log('lost the relay, so the live chat feed plays rewards until it is back');
        r.live = false;
        retryLater();
      };
    }
    open();
  }

  function disconnectRelay() {
    const r = relay;
    if (!r) return;
    relay = null;
    r.closed = true;
    clearTimeout(r.timer);
    clearInterval(r.ping);
    const ws = r.ws;
    r.ws = null;
    if (ws) {
      ws.onclose = null;
      try { ws.close(); } catch { /* already closed */ }
    }
  }

  KO.register('reward-sounds', {
    name: 'Reward sounds',
    description: 'Plays a sound when a viewer redeems one of your channel point rewards. It has its own Browser source in OBS.',
    order: 45,
    ownSource: true,
    settings: [
      // Edited on the dashboard's Reward sounds tab: one "<reward title>\t<sound>" per item.
      { key: 'sounds', type: 'list', label: 'Sounds', default: [] },
      { group: 'Playback', key: 'volume', type: 'range', label: 'Volume', min: 0, max: 100, unit: '%', default: 80 },
      { group: 'Playback', key: 'queue', type: 'toggle', label: 'Wait for the previous sound to finish', help: 'Off: sounds can play over each other.', default: true },
      {
        group: "Kick's official API",
        key: 'relay',
        type: 'text',
        label: 'Kick API relay',
        placeholder: 'https://kick-reward-relay.you.workers.dev',
        help: "Your relay's address, if you set one up (README: \"Reward sounds through Kick's official API\"). Leave it empty to use Kick's live chat feed.",
        maxLength: 200,
        default: '',
      },
      {
        group: "Kick's official API",
        key: 'playWhen',
        type: 'select',
        label: 'Rewards that wait in your request queue',
        options: [
          { value: 'instant', label: 'Play right away, when redeemed' },
          { value: 'accepted', label: 'Play once a mod accepts them' },
        ],
        help: 'Needs the relay: the live chat feed only says when a reward is redeemed.',
        default: 'instant',
      },
    ],

    // exposed for tests
    soundUrl,
    parseSounds,
    titleKey,
    relayUrl,

    onSettings(s, api) {
      sounds = parseSounds(s.sounds, (m) => api.log(m));
      volume = Math.max(0, Math.min(1, s.volume / 100));
      for (const audio of playing.keys()) audio.volume = volume;
      playWhen = s.playWhen;
      if (s.relay.trim() && !relayUrl(s.relay)) api.log(`"${s.relay}" isn't a relay address. It should look like https://kick-reward-relay.you.workers.dev`);
      // The dashboard's test player plays only its tests, so it never connects.
      const url = api.preview ? null : relayUrl(s.relay);
      if (url === (relay?.url ?? null)) return;
      if (url) connectRelay(url, api);
      else disconnectRelay();
    },

    stop() {
      stopAll();
      disconnectRelay();
    },

    onKickEvent(evt, api) {
      if (evt.type !== 'reward') return;
      // The dashboard only plays its own tests: OBS's sound source plays real
      // redemptions, and both at once would be heard twice on stream.
      if (api.preview && !evt.test) return;
      // While the relay works, real redemptions come from Kick's official API
      // instead; the live feed's copy would play the sound twice.
      if (relay?.live && !evt.test) return;
      playReward(evt.title, api);
    },
  });
})();
