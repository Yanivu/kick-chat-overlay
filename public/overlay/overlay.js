import { renderMessage } from '/shared/render.js';
import { fontHref, fontStack } from '/shared/fonts.js';

const params = new URLSearchParams(location.search);
const PREVIEW = params.has('preview');
// The offline banner would show up on stream, so it's opt-in (?debug).
const DEBUG = params.has('debug');
const chatEl = document.getElementById('chat');
const stageEl = document.getElementById('stage');
const offlineEl = document.getElementById('offline');
const fontLink = document.getElementById('font-link');

if (PREVIEW) document.body.classList.add('preview', `bg-${params.get('bg') || 'checker'}`);

let look = {};
let features = new Map(); // id -> info from the server
let version = 0;
const modules = new Map(); // id -> { version, mod, ctx, css, stage }
const live = new Map(); // message id -> { msg, el, born, timer }

const getJSON = async (url) => {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
};

const visible = (m) => !m.hiddenBy && !m.removed && (PREVIEW || !m.previewOnly);

// ---------- Appearance ----------

function hexToRgba(hex, alpha) {
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, alpha))})`;
}

function applyLook(values) {
  const changed = JSON.stringify(values) !== JSON.stringify(look);
  look = values || {};
  const s = document.documentElement.style;
  s.setProperty('--font', fontStack(look.fontFamily, look.customFont));
  s.setProperty('--font-size', `${look.fontSize ?? 20}px`);
  s.setProperty('--font-weight', String(look.fontWeight ?? 600));
  s.setProperty('--name-weight', String(look.nameWeight ?? 800));
  s.setProperty('--text-color', look.textColor || '#fff');
  s.setProperty('--bg', hexToRgba(look.bgColor, (look.bgOpacity ?? 45) / 100));
  s.setProperty('--radius', `${look.radius ?? 10}px`);
  s.setProperty('--pad', `${look.padding ?? 8}px`);
  s.setProperty('--gap', `${look.gap ?? 6}px`);
  s.setProperty('--edge', `${look.edge ?? 10}px`);
  s.setProperty('--emote-scale', String(look.emoteScale ?? 1.5));
  s.setProperty('--accent', look.accentColor || '#53fc18');
  const href = fontHref(look.fontFamily, look.customFont) || 'data:text/css,';
  if (fontLink.getAttribute('href') !== href) fontLink.setAttribute('href', href);
  chatEl.className = [
    'chat',
    `dir-${look.direction || 'newest-bottom'}`,
    `align-${look.align || 'left'}`,
    `style-${look.bubbleStyle || 'box'}`,
    `shadow-${look.textShadow || 'soft'}`,
    `layout-${look.layout || 'inline'}`,
    look.bigEmoteOnly !== false ? 'big-emotes' : '',
  ].join(' ');
  if (changed) rerenderAll();
}

// ---------- Feature modules ----------

function makeCtx(id, stage) {
  return {
    id,
    preview: PREVIEW,
    stage,
    chat: chatEl,
    get settings() { return features.get(id)?.values || {}; },
    get data() { return features.get(id)?.clientData ?? null; },
    get look() { return look; },
    render: (msg) => renderMessage(msg, look),
    setVar: (name, value) => document.documentElement.style.setProperty(name, value),
  };
}

function callModule(entry, hook, ...args) {
  const fn = entry?.mod?.[hook];
  if (typeof fn !== 'function') return undefined;
  try {
    return fn.call(entry.mod, ...args, entry.ctx);
  } catch (err) {
    console.error(`[${entry.ctx.id}] ${hook} failed`, err);
    return undefined;
  }
}

async function loadModule(f) {
  const entry = { version, mod: null, ctx: null, css: null, stage: null };
  modules.set(f.id, entry);
  if (f.hasCss) {
    entry.css = document.createElement('link');
    entry.css.rel = 'stylesheet';
    entry.css.href = `/features/${encodeURIComponent(f.id)}/overlay.css?v=${version}`;
    document.head.append(entry.css);
  }
  entry.stage = document.createElement('div');
  entry.stage.className = 'feature-stage';
  entry.stage.dataset.feature = f.id;
  stageEl.append(entry.stage);
  entry.ctx = makeCtx(f.id, entry.stage);
  if (!f.hasOverlay) return;
  try {
    const mod = (await import(`/features/${encodeURIComponent(f.id)}/overlay.js?v=${version}`)).default || {};
    if (modules.get(f.id) !== entry) return; // unloaded while importing
    entry.mod = mod;
    await callModule(entry, 'init');
    callModule(entry, 'onSettings', f.values);
    if (f.clientData != null) callModule(entry, 'onData', f.clientData);
  } catch (err) {
    console.error(`[${f.id}] overlay.js failed to load`, err);
  }
}

function unloadModule(id) {
  const entry = modules.get(id);
  if (!entry) return;
  modules.delete(id);
  callModule(entry, 'destroy');
  entry.css?.remove();
  entry.stage?.remove();
}

async function syncFeature(f) {
  const want = f.enabled && !f.error && (f.hasOverlay || f.hasCss);
  const cur = modules.get(f.id);
  if (cur && (!want || cur.version !== version)) unloadModule(f.id);
  if (!want) return;
  if (!modules.get(f.id)) await loadModule(f);
  else callModule(modules.get(f.id), 'onSettings', f.values);
}

async function syncAll(list, newVersion) {
  version = newVersion;
  features = new Map(list.map((f) => [f.id, f]));
  for (const id of [...modules.keys()]) if (!features.has(id)) unloadModule(id);
  applyLook(features.get('appearance')?.values || {});
  for (const f of list) await syncFeature(f);
  rerenderAll();
}

// ---------- Messages ----------

function build(msg) {
  const node = renderMessage(msg, look);
  for (const entry of modules.values()) {
    if (callModule(entry, 'onMessage', msg, node) === false) return null;
  }
  return node;
}

function place(node) {
  if (look.direction === 'newest-top') chatEl.prepend(node);
  else chatEl.append(node);
}

function schedule(entry) {
  clearTimeout(entry.timer);
  const lifetime = Number(look.lifetime) || 0;
  if (lifetime <= 0) return;
  const left = lifetime * 1000 - (Date.now() - entry.born);
  entry.timer = setTimeout(() => removeMessage(entry.msg.id), Math.max(0, left));
}

function addMessage(msg, animate = true) {
  if (!visible(msg) || live.has(msg.id)) return;
  const node = build(msg);
  if (!node) return;
  if (animate && look.animation && look.animation !== 'none') node.classList.add('anim-in', `in-${look.animation}`);
  const entry = { msg, el: node, born: animate ? Date.now() : msg.time || Date.now(), timer: null };
  live.set(msg.id, entry);
  place(node);
  schedule(entry);
  trim();
}

function trim() {
  const max = Number(look.maxMessages) || 20;
  while (live.size > max) {
    const [id, entry] = live.entries().next().value;
    clearTimeout(entry.timer);
    entry.el.remove();
    live.delete(id);
  }
}

function removeMessage(id) {
  const entry = live.get(id);
  if (!entry) return;
  live.delete(id);
  clearTimeout(entry.timer);
  if (!look.animation || look.animation === 'none') return entry.el.remove();
  entry.el.classList.remove('anim-in');
  entry.el.classList.add('leaving');
  setTimeout(() => entry.el.remove(), 400);
}

let rerenderQueued = false;
function rerenderAll() {
  if (rerenderQueued) return;
  rerenderQueued = true;
  requestAnimationFrame(() => {
    rerenderQueued = false;
    chatEl.replaceChildren();
    for (const [id, entry] of [...live]) {
      const node = build(entry.msg);
      if (!node) { live.delete(id); clearTimeout(entry.timer); continue; }
      entry.el = node;
      place(node);
      schedule(entry);
    }
    trim();
  });
}

// ---------- Live connection ----------

function connect() {
  const es = new EventSource('/api/events?client=overlay');
  let first = true;
  es.addEventListener('hello', async (e) => {
    offlineEl.hidden = true;
    const { version: v } = JSON.parse(e.data);
    if (first && v === version) { first = false; return; }
    first = false;
    // Server restarted or features reloaded while we were away.
    const state = await getJSON('/api/state');
    await syncAll(state.features, state.version);
  });
  es.onerror = () => { offlineEl.hidden = !DEBUG; };
  es.addEventListener('chat', (e) => addMessage(JSON.parse(e.data)));
  es.addEventListener('delete', (e) => removeMessage(JSON.parse(e.data).id));
  es.addEventListener('delete-user', (e) => {
    const { name, id } = JSON.parse(e.data);
    for (const [msgId, entry] of [...live]) {
      const u = entry.msg.user || {};
      if ((name && (u.slug === name || u.name?.toLowerCase() === name)) || (id != null && u.id === id)) removeMessage(msgId);
    }
  });
  es.addEventListener('clear', () => { for (const id of [...live.keys()]) removeMessage(id); });
  es.addEventListener('settings', async (e) => {
    const f = JSON.parse(e.data);
    features.set(f.id, f);
    if (f.id === 'appearance') applyLook(f.values);
    else await syncFeature(f);
  });
  es.addEventListener('features', async () => {
    const state = await getJSON('/api/state');
    await syncAll(state.features, state.version);
  });
  es.addEventListener('feature-event', (e) => {
    const { feature, type, data } = JSON.parse(e.data);
    callModule(modules.get(feature), 'onEvent', type, data);
  });
  es.addEventListener('feature-data', (e) => {
    const { feature, data } = JSON.parse(e.data);
    const f = features.get(feature);
    if (f) f.clientData = data;
    callModule(modules.get(feature), 'onData', data);
  });
}

if (PREVIEW) {
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.data?.type !== 'preview-bg') return;
    document.body.className = document.body.className.replace(/\bbg-\S+/g, '').trim();
    document.body.classList.add(`bg-${e.data.value}`);
  });
}

async function boot() {
  try {
    const state = await getJSON('/api/state');
    await syncAll(state.features, state.version);
    if (look.showHistory !== false) {
      const { messages } = await getJSON('/api/history');
      const lifetime = (Number(look.lifetime) || 0) * 1000;
      for (const m of messages) {
        if (lifetime && Date.now() - (m.time || 0) > lifetime) continue;
        addMessage(m, false);
      }
    }
  } catch (err) {
    console.error('Overlay could not load its settings', err);
    offlineEl.hidden = !DEBUG;
  }
  connect();
}

boot();
