// Connects to a Kick channel's chat, straight from the browser.
//
// Kick has no official chat API. Its web client talks to Pusher; we do the
// same. If Kick moves things again, this is the file that needs changes.
(() => {
  const KO = (globalThis.KO ??= {});

  // Kick's public Pusher key. Browsers can't ask Kick for the current key (that
  // endpoint has no CORS), so it's built in. If chat stops arriving and the
  // console shows "pusher error 4001", Kick rotated it: see CLAUDE.md.
  const PUSHER = { appKey: '34bf7a0ff419a2a775b9', cluster: 'us2' };

  class NotFound extends Error {}

  async function resolveChannel(slug) {
    let res;
    try {
      res = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`, { headers: { accept: 'application/json' } });
    } catch (err) {
      throw new Error(`Could not reach kick.com (${err.message})`);
    }
    if (res.status === 404) throw new NotFound(`Kick channel "${slug}" was not found`);
    if (!res.ok) throw new Error(`Kick returned HTTP ${res.status} while looking up "${slug}"`);
    const ch = await res.json().catch(() => null);
    if (!ch?.chatroom?.id) throw new Error(`Kick did not return chat info for "${slug}"`);
    return {
      slug: ch.slug || slug,
      username: ch.user?.username || ch.slug || slug,
      avatar: ch.user?.profile_pic || null,
      channelId: ch.id,
      userId: ch.user_id ?? ch.user?.id ?? null,
      chatroomId: ch.chatroom.id,
      subscriberBadges: (ch.subscriber_badges || [])
        .map((b) => ({ months: Number(b.months) || 0, src: b.badge_image?.src || null }))
        .filter((b) => b.src)
        .sort((a, b) => a.months - b.months),
    };
  }

  /**
   * onRaw({ event, channel, data })  every non-Pusher event from Kick
   * onStatus({ state, message })     connection state changes
   * onChannel(channel)               channel looked up
   */
  class KickChat {
    constructor({ onRaw = () => {}, onStatus = () => {}, onChannel = () => {} } = {}) {
      Object.assign(this, { onRaw, onStatus, onChannel });
      this.channel = null;
      this.ws = null;
      this.session = 0;
      this.retry = 0;
    }

    _setState(state, message) {
      this.state = { state, message };
      this.onStatus(this.state);
    }

    async connect(slug) {
      this.disconnect();
      const session = ++this.session;
      this.slug = slug;
      this._setState('connecting', `Looking up ${slug}…`);
      try {
        this.channel = await resolveChannel(slug);
      } catch (err) {
        if (session !== this.session) return;
        this._setState('error', err.message);
        // OBS often starts before the network is up, so keep trying (but not for a wrong name).
        if (!(err instanceof NotFound)) this.reconnectTimer = setTimeout(() => session === this.session && this.connect(slug), 15000);
        return;
      }
      if (session !== this.session) return;
      this.onChannel(this.channel);
      this._open(session);
    }

    disconnect() {
      this.session++;
      clearTimeout(this.reconnectTimer);
      clearInterval(this.watchdog);
      const ws = this.ws;
      this.ws = null;
      if (ws) try { ws.close(); } catch { /* already closed */ }
      this.channel = null;
      this.retry = 0;
      this._setState('idle', 'Not connected');
    }

    _open(session) {
      const ws = new WebSocket(`wss://ws-${PUSHER.cluster}.pusher.com/app/${PUSHER.appKey}?protocol=7&client=js&version=8.4.0&flash=false`);
      this.ws = ws;
      this.lastFrame = Date.now();
      this.pingSent = false;
      if (this.state.state !== 'reconnecting') this._setState('connecting', `Connecting to ${this.channel.username}'s chat…`);
      ws.onmessage = (e) => { if (session === this.session) this._onFrame(String(e.data)); };
      ws.onclose = () => {
        if (session !== this.session || this.ws !== ws) return;
        clearInterval(this.watchdog);
        this._scheduleReconnect(session);
      };
    }

    _send(obj) {
      try { this.ws?.send(JSON.stringify(obj)); } catch { /* socket closing */ }
    }

    _onFrame(raw) {
      this.lastFrame = Date.now();
      this.pingSent = false;
      let m;
      try { m = JSON.parse(raw); } catch { return; }
      const parse = (d) => {
        if (typeof d !== 'string') return d ?? {};
        try { return JSON.parse(d); } catch { return {}; }
      };
      switch (m.event) {
        case 'pusher:connection_established': {
          this.activityMs = (Number(parse(m.data).activity_timeout) || 120) * 1000;
          const { chatroomId, channelId } = this.channel;
          for (const name of [`chatrooms.${chatroomId}.v2`, `chatroom_${chatroomId}`, `chatrooms.${chatroomId}`, `channel_${channelId}`, `channel.${channelId}`]) {
            this._send({ event: 'pusher:subscribe', data: { auth: '', channel: name } });
          }
          this.retry = 0;
          this._setState('connected', `Connected to ${this.channel.username}`);
          clearInterval(this.watchdog);
          this.watchdog = setInterval(() => this._checkAlive(), 10000);
          return;
        }
        case 'pusher:ping':
          this._send({ event: 'pusher:pong', data: {} });
          return;
        case 'pusher:pong':
        case 'pusher_internal:subscription_succeeded':
          return;
        case 'pusher:error': {
          const d = parse(m.data);
          console.warn(`[kick] pusher error ${d.code ?? ''}: ${d.message ?? ''}`);
          return;
        }
        default:
          if (m.event && !m.event.startsWith('pusher')) this.onRaw({ event: m.event, channel: m.channel, data: parse(m.data) });
      }
    }

    _checkAlive() {
      const idle = Date.now() - this.lastFrame;
      if (idle > (this.activityMs || 120000) && !this.pingSent) {
        this.pingSent = true;
        this._send({ event: 'pusher:ping', data: {} });
      } else if (idle > (this.activityMs || 120000) + 30000) {
        // Don't wait for a close handshake on a dead socket; drop it and move on.
        const ws = this.ws;
        this.ws = null;
        clearInterval(this.watchdog);
        try { ws?.close(); } catch { /* ignore */ }
        this._scheduleReconnect(this.session);
      }
    }

    _scheduleReconnect(session) {
      const delay = Math.min(30000, 1000 * 2 ** this.retry) + Math.floor(Math.random() * 500);
      this.retry++;
      this._setState('reconnecting', `Connection lost, retrying in ${Math.round(delay / 1000)}s…`);
      this.reconnectTimer = setTimeout(() => { if (session === this.session) this._open(session); }, delay);
    }
  }

  Object.assign(KO, { resolveChannel, KickChat });
})();
