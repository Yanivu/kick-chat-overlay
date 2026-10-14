// Connects to a Kick channel's chat.
//
// Kick has no official chat API. Its web client gets realtime credentials
// from web.kick.com and talks to Pusher; we do the same. If Kick moves things
// again, this is the only file that should need changes.

import { EventEmitter } from 'node:events';

// Note: don't send a browser User-Agent. Kick's bot protection blocks requests
// that claim to be Chrome but don't look like it.
// Last known working credentials, used only if the config endpoint fails.
const FALLBACK_PUSHER = { appKey: '34bf7a0ff419a2a775b9', cluster: 'us2' };

export async function resolveChannel(slug) {
  let res;
  try {
    res = await fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(slug)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    throw new Error(`Could not reach kick.com (${err.message})`);
  }
  if (res.status === 404) throw new Error(`Kick channel "${slug}" was not found`);
  if (res.status === 403) throw new Error('Kick blocked the channel lookup (bot protection). Wait a minute and try again.');
  if (!res.ok) throw new Error(`Kick returned HTTP ${res.status} while looking up "${slug}" (try again in a minute)`);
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

export async function fetchPusherConfig(channelId, log = console) {
  try {
    const res = await fetch(`https://web.kick.com/api/v1/realtime/channels/${channelId}/chat/connection`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        client: { id: crypto.randomUUID(), type: 'web' },
        capabilities: { accepted_providers: [{ provider: 'pusher' }] },
      }),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json();
    const conn = json?.data?.connections?.find((c) => c.provider === 'pusher');
    if (conn?.credentials?.app_key && conn.credentials.cluster) {
      return { appKey: conn.credentials.app_key, cluster: conn.credentials.cluster };
    }
    log.warn('[kick] realtime config had no Pusher connection, using fallback key');
  } catch (err) {
    log.warn(`[kick] could not fetch realtime config (${err.message}), using fallback key`);
  }
  return { ...FALLBACK_PUSHER };
}

/**
 * Events:
 *   'raw'    ({ event, channel, data })  every non-Pusher event from Kick
 *   'status' (status)                    connection state changes
 */
export class KickChat extends EventEmitter {
  constructor({ log = console } = {}) {
    super();
    this.log = log;
    this.channel = null;
    this.ws = null;
    this.session = 0;
    this.retry = 0;
    this.pusher = null;
    this.state = { state: 'idle', message: 'Not connected', channel: null };
  }

  status() {
    return this.state;
  }

  _setState(state, message) {
    const ch = this.channel;
    this.state = { state, message, channel: ch ? { slug: ch.slug, username: ch.username, avatar: ch.avatar } : null };
    this.emit('status', this.state);
  }

  async connect(slug) {
    this.disconnect();
    const session = ++this.session;
    this._setState('connecting', `Looking up ${slug}…`);
    let channel;
    try {
      channel = await resolveChannel(slug);
    } catch (err) {
      if (session === this.session) this._setState('error', err.message);
      throw err;
    }
    if (session !== this.session) return null;
    this.channel = channel;
    this.emit('channel', channel);
    this.pusher = await fetchPusherConfig(channel.channelId, this.log);
    if (session !== this.session) return null;
    this._open(session);
    return channel;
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
    const { appKey, cluster } = this.pusher;
    const ws = new WebSocket(`wss://ws-${cluster}.pusher.com/app/${appKey}?protocol=7&client=js&version=8.4.0&flash=false`);
    this.ws = ws;
    this.lastFrame = Date.now();
    this.pingSent = false;
    if (this.state.state !== 'reconnecting') this._setState('connecting', `Connecting to ${this.channel.username}'s chat…`);

    ws.onmessage = (e) => {
      if (session !== this.session) return;
      this._onFrame(String(e.data));
    };
    ws.onclose = () => {
      if (session !== this.session || this.ws !== ws) return;
      clearInterval(this.watchdog);
      this._scheduleReconnect(session);
    };
    ws.onerror = () => { /* onclose follows and handles reconnecting */ };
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
        const d = parse(m.data);
        this.activityMs = (Number(d.activity_timeout) || 120) * 1000;
        const { chatroomId, channelId } = this.channel;
        for (const name of [`chatrooms.${chatroomId}.v2`, `chatroom_${chatroomId}`, `chatrooms.${chatroomId}`, `channel_${channelId}`, `channel.${channelId}`]) {
          this._send({ event: 'pusher:subscribe', data: { auth: '', channel: name } });
        }
        this.retry = 0;
        this._setState('connected', `Connected to ${this.channel.username}`);
        clearInterval(this.watchdog);
        this.watchdog = setInterval(() => this._checkAlive(), 10000);
        this.watchdog.unref?.();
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
        this.log.warn(`[kick] pusher error ${d.code ?? ''}: ${d.message ?? ''}`);
        // 4000-4099: the connection settings are wrong (e.g. Kick rotated the key).
        if (d.code >= 4000 && d.code < 4100) this.needConfig = true;
        return;
      }
      default:
        if (!m.event || m.event.startsWith('pusher')) return;
        this.emit('raw', { event: m.event, channel: m.channel, data: parse(m.data) });
    }
  }

  _checkAlive() {
    const idle = Date.now() - this.lastFrame;
    if (idle > (this.activityMs || 120000) && !this.pingSent) {
      this.pingSent = true;
      this._send({ event: 'pusher:ping', data: {} });
    } else if (idle > (this.activityMs || 120000) + 30000) {
      // Don't wait for a close handshake on a dead socket; drop it and move on.
      this.log.warn('[kick] connection went quiet, reconnecting');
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
    this.reconnectTimer = setTimeout(async () => {
      if (session !== this.session) return;
      if (this.needConfig) {
        this.needConfig = false;
        this.pusher = await fetchPusherConfig(this.channel.channelId, this.log);
        if (session !== this.session) return;
      }
      this._open(session);
    }, delay);
  }
}
