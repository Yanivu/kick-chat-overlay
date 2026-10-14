import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { KickChat } from './kick.js';
import { normalize } from './normalize.js';
import { tokenize, finalizeParts } from './parts.js';
import { SettingsStore } from './settings.js';
import { FeatureManager } from './features.js';
import { Hub } from './sse.js';
import { makeTest, TEST_TYPES } from './testdata.js';

const HISTORY_SIZE = 200;
const SLUG_RE = /^[a-zA-Z0-9_-]{1,40}$/;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const LOOPBACK_HOST_RE = /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::\d+)?$/i;

/**
 * @param {object} opts
 * @param {string} opts.root      project folder
 * @param {boolean} [opts.lan]    allow requests from other machines (HOST=0.0.0.0)
 * @param {boolean} [opts.autoConnect]
 */
export async function createApp({ root, lan = false, autoConnect = true, dataDir, log = console }) {
  const publicDir = path.join(root, 'public');
  const featuresDir = path.join(root, 'features');
  const store = new SettingsStore(path.join(dataDir || path.join(root, 'data'), 'settings.json'), log);
  store.load();

  const hub = new Hub();
  const kick = new KickChat({ log });
  const history = [];
  const giftChunks = new Set();
  let queue = Promise.resolve();

  const broadcast = (event, data) => hub.broadcast(event, data);

  const core = {
    getChannel: () => kick.channel,
    broadcast,
    findMessage: (id) => history.find((m) => m.id === id) || null,
    injectMessage: (partial, opts = {}) => processMessage(buildMessage(partial, opts)),
    deleteMessage(id) {
      const m = core.findMessage(String(id));
      if (m) m.removed = true;
      broadcast('delete', { id: String(id) });
    },
    deleteUserMessages(user) {
      const name = String(typeof user === 'string' ? user : user?.slug || user?.name || '').toLowerCase();
      const id = typeof user === 'object' ? user?.id ?? null : null;
      for (const m of history) {
        if ((name && (m.user?.slug === name || m.user?.name?.toLowerCase() === name)) || (id != null && m.user?.id === id)) m.removed = true;
      }
      broadcast('delete-user', { name, id });
    },
    clearOverlay() {
      for (const m of history) m.removed = true;
      broadcast('clear', {});
    },
  };

  const features = new FeatureManager({ dir: featuresDir, store, core, log });

  function buildMessage(partial = {}, { from } = {}) {
    const text = String(partial.text ?? '');
    const user = partial.user || {};
    const name = String(user.name ?? '');
    return {
      id: String(partial.id ?? `local-${crypto.randomUUID()}`),
      kind: partial.kind === 'event' ? 'event' : 'chat',
      event: partial.event ?? null,
      time: Number(partial.time) || Date.now(),
      user: { id: user.id ?? null, name, slug: String(user.slug || name).toLowerCase(), color: user.color ?? null, badges: user.badges || [], roles: user.roles || [] },
      text,
      parts: Array.isArray(partial.parts) ? partial.parts : tokenize(text),
      reply: partial.reply ?? null,
      classes: Array.isArray(partial.classes) ? partial.classes : [],
      flags: partial.flags || {},
      meta: partial.meta || {},
      previewOnly: !!(partial.previewOnly ?? from?.previewOnly),
    };
  }

  /** Every message goes through here: features -> history -> overlays. */
  function processMessage(msg) {
    const run = queue.then(async () => {
      const { msg: out, hiddenBy } = await features.runMessage(msg);
      out.parts = finalizeParts(out.parts || []);
      out.hiddenBy = hiddenBy;
      history.push(out);
      if (history.length > HISTORY_SIZE) history.splice(0, history.length - HISTORY_SIZE);
      broadcast('chat', out);
      return out;
    });
    queue = run.catch((err) => log.error('[pipeline]', err));
    return run;
  }

  async function handleRaw({ event, data }, origin = {}) {
    const r = normalize(event, data, kick.channel);
    if (!r) return;
    if (r.type === 'chat') {
      r.msg.previewOnly = !!origin.previewOnly;
      await processMessage(r.msg);
      return;
    }
    const evt = { ...r.evt, previewOnly: !!origin.previewOnly };
    // Big gift-sub bombs arrive in several chunks that share a correlation id.
    const chunk = evt.chunk;
    if (chunk?.correlation_id) {
      const first = !giftChunks.has(chunk.correlation_id);
      giftChunks.add(chunk.correlation_id);
      if (chunk.chunk_index >= chunk.total_chunks - 1) giftChunks.delete(chunk.correlation_id);
      if (!first) return;
    }
    if (evt.type === 'other') log.debug?.(`[kick] unhandled event ${evt.name}`);
    await features.runKickEvent(evt);
  }

  kick.on('raw', (r) => handleRaw(r).catch((err) => log.error('[kick] event failed:', err)));
  kick.on('status', (s) => broadcast('status', s));
  kick.on('channel', (ch) => {
    log.info(`[kick] ${ch.username}: channel ${ch.channelId}, chatroom ${ch.chatroomId}`);
    features.runChannel(ch);
  });

  await features.load();

  function state() {
    return { version: features.version, status: kick.status(), channel: store.data.channel, features: features.info() };
  }

  async function connectChannel(slug) {
    store.data.channel = slug;
    store.save();
    try {
      await kick.connect(slug);
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  }

  // ---------- HTTP ----------

  function send(res, status, body, headers = {}) {
    res.writeHead(status, { 'cache-control': 'no-store', ...headers });
    res.end(body);
  }
  const json = (res, status, obj) => send(res, status, JSON.stringify(obj), { 'content-type': 'application/json; charset=utf-8' });

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 2_000_000) throw new HttpError(413, 'Request too large');
      chunks.push(c);
    }
    if (!size) return {};
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new HttpError(400, 'Body must be JSON');
    }
  }

  function serveFile(res, file) {
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) return send(res, 404, 'Not found', { 'content-type': 'text/plain' });
      res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store', 'content-length': st.size });
      fs.createReadStream(file).pipe(res);
    });
  }

  function safeJoin(base, rel) {
    const target = path.resolve(base, '.' + path.sep + rel);
    if (target !== base && !target.startsWith(base + path.sep)) return null;
    return target;
  }

  /** Stop other websites in your browser from changing your overlay. */
  function checkTrusted(req) {
    const host = req.headers.host || '';
    if (!lan && !LOOPBACK_HOST_RE.test(host)) throw new HttpError(403, 'Forbidden host');
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin && origin !== `http://${host}`) throw new HttpError(403, 'Cross-site request blocked');
      if (!(req.headers['content-type'] || '').includes('application/json')) throw new HttpError(415, 'Use Content-Type: application/json');
    }
  }

  function feature(id) {
    const f = features.get(id);
    if (!f) throw new HttpError(404, `No feature "${id}"`);
    return f;
  }

  function featureInfo(f) {
    return features.info().find((x) => x.id === f.id);
  }

  async function api(req, res, url) {
    const p = url.pathname;
    const m = req.method;
    let match;

    if (m === 'GET' && p === '/api/state') return json(res, 200, state());
    if (m === 'GET' && p === '/api/history') return json(res, 200, { messages: history });
    if (m === 'GET' && p === '/api/events') {
      const client = hub.add(req, res, { client: url.searchParams.get('client') || 'unknown' });
      hub.send(client, 'hello', { version: features.version });
      return;
    }

    if (m === 'POST' && p === '/api/channel') {
      const { slug } = await readBody(req);
      const clean = String(slug || '').trim().replace(/^https?:\/\/(www\.)?kick\.com\//i, '').replace(/\/.*$/, '');
      if (!SLUG_RE.test(clean)) throw new HttpError(400, 'Enter a Kick channel name, like "xqc"');
      await connectChannel(clean);
      return json(res, 200, { status: kick.status() });
    }
    if (m === 'POST' && p === '/api/channel/disconnect') {
      store.data.channel = '';
      store.save();
      kick.disconnect();
      return json(res, 200, { status: kick.status() });
    }

    if (m === 'POST' && p === '/api/features/reload') {
      await features.load();
      broadcast('features', { version: features.version });
      return json(res, 200, state());
    }
    if ((match = p.match(/^\/api\/features\/([^/]+)$/)) && m === 'PUT') {
      const f = feature(decodeURIComponent(match[1]));
      if (f.error) throw new HttpError(409, 'This feature failed to load; fix the error and click Reload features');
      const body = await readBody(req);
      if (body.values && typeof body.values === 'object') {
        store.setValues(f, body.values);
        await features.settingsChanged(f);
      }
      if (typeof body.enabled === 'boolean') await features.setEnabled(f, body.enabled);
      const info = featureInfo(f);
      broadcast('settings', info);
      return json(res, 200, info);
    }
    if ((match = p.match(/^\/api\/features\/([^/]+)\/reset$/)) && m === 'POST') {
      const f = feature(decodeURIComponent(match[1]));
      store.reset(f);
      await features.settingsChanged(f);
      const info = featureInfo(f);
      broadcast('settings', info);
      return json(res, 200, info);
    }
    if ((match = p.match(/^\/api\/features\/([^/]+)\/actions\/([^/]+)$/)) && m === 'POST') {
      const f = feature(decodeURIComponent(match[1]));
      if (!f.active) throw new HttpError(409, `Turn on "${f.name}" first`);
      const { payload } = await readBody(req);
      const result = await features.runAction(f, decodeURIComponent(match[2]), payload);
      return json(res, 200, { ok: true, result: result ?? null });
    }
    if ((match = p.match(/^\/api\/features\/([^/]+)\/message-actions\/([^/]+)$/)) && m === 'POST') {
      const f = feature(decodeURIComponent(match[1]));
      if (!f.active) throw new HttpError(409, `Turn on "${f.name}" first`);
      const { messageId } = await readBody(req);
      const msg = core.findMessage(String(messageId));
      if (!msg) throw new HttpError(404, 'That message is no longer in history');
      const result = await features.runMessageAction(f, decodeURIComponent(match[2]), msg);
      return json(res, 200, { ok: true, result: result ?? null });
    }

    if ((match = p.match(/^\/api\/messages\/([^/]+)\/hide$/)) && m === 'POST') {
      core.deleteMessage(decodeURIComponent(match[1]));
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/overlay/clear') {
      core.clearOverlay();
      return json(res, 200, { ok: true });
    }
    if (m === 'POST' && p === '/api/test') {
      const { type = 'chat', toObs = false } = await readBody(req);
      if (!TEST_TYPES.includes(type)) throw new HttpError(400, `Unknown test type "${type}"`);
      await handleRaw(makeTest(type, kick.channel), { previewOnly: !toObs });
      return json(res, 200, { ok: true });
    }

    if (m === 'GET' && p === '/api/settings/export') {
      store.flush();
      return send(res, 200, JSON.stringify(store.data, null, 2), {
        'content-type': 'application/json; charset=utf-8',
        'content-disposition': 'attachment; filename="kick-overlay-settings.json"',
      });
    }
    if (m === 'POST' && p === '/api/settings/import') {
      const { data } = await readBody(req);
      if (!data || typeof data !== 'object' || typeof data.features !== 'object') throw new HttpError(400, 'That file is not an exported settings file');
      await features.stopAll();
      store.replace(data);
      store.flush();
      await features.load();
      broadcast('features', { version: features.version });
      if (store.data.channel && store.data.channel !== kick.channel?.slug) connectChannel(store.data.channel).catch(() => {});
      return json(res, 200, state());
    }

    throw new HttpError(404, 'Unknown API route');
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    let p = url.pathname;
    try {
      try { p = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'Bad URL'); }
      checkTrusted(req);
      if (p.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      if (p === '/') return send(res, 302, '', { location: '/dashboard' });
      if (p === '/overlay' || p === '/overlay/') return serveFile(res, path.join(publicDir, 'overlay', 'index.html'));
      if (p === '/dashboard' || p === '/dashboard/') return serveFile(res, path.join(publicDir, 'dashboard', 'index.html'));
      let match;
      if ((match = p.match(/^\/features\/([^/]+)\/(.+)$/))) {
        const [, id, rest] = match;
        // Only browser-side files of a feature are public, never feature.js.
        if (!features.get(id) || !(rest === 'overlay.js' || rest === 'overlay.css' || rest.startsWith('assets/'))) throw new HttpError(404, 'Not found');
        const file = safeJoin(path.join(featuresDir, id), rest);
        if (!file) throw new HttpError(404, 'Not found');
        return serveFile(res, file);
      }
      const file = safeJoin(publicDir, p);
      if (!file) throw new HttpError(404, 'Not found');
      return serveFile(res, file);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500) log.error('[http]', err);
      if (res.headersSent) return res.end();
      if (p.startsWith('/api/') || status !== 404) return json(res, status, { error: status === 500 ? `Server error: ${err.message}` : err.message });
      return send(res, status, err.message, { 'content-type': 'text/plain; charset=utf-8' });
    }
  }

  const server = http.createServer(handler);

  if (autoConnect && store.data.channel) {
    connectChannel(store.data.channel).catch((err) => log.warn(`[kick] could not connect to ${store.data.channel}: ${err.message}`));
  }

  return {
    server,
    store,
    features,
    kick,
    history,
    handleRaw,
    async close() {
      kick.disconnect();
      await features.stopAll();
      hub.close();
      store.flush();
      await new Promise((r) => {
        server.close(() => r());
        server.closeAllConnections?.();
      });
    },
  };
}
