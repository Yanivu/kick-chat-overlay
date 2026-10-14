import { renderMessage, el } from '/shared/render.js';
import { buildForm } from '/dashboard/form.js';

const $ = (sel) => document.querySelector(sel);
const FEED_MAX = 300;
const FEED_LOOK = { showBadges: true, showCosmeticBadges: true, showLevelBadges: false, showReplies: true, useUserColors: true, showColon: true };

const store = {
  get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

const state = {
  features: [],
  selected: store.get('dash.selected', 'appearance'),
  status: { state: 'idle', message: 'Not connected', channel: null },
  channel: '',
};
const feed = new Map(); // message id -> { msg, row }
let loaded = false;

// ---------- helpers ----------

async function api(method, url, body) {
  const opts = { method, headers: {} };
  if (method !== 'GET') {
    opts.headers['content-type'] = 'application/json';
    opts.body = JSON.stringify(body ?? {});
  }
  const res = await fetch(url, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

let toastTimer;
function toast(text, isError = false) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.toggle('error', isError);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 2500);
}

const featureById = (id) => state.features.find((f) => f.id === id);

function switchEl(checked, label, disabled = false) {
  const sw = el('span', 'switch');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  input.disabled = disabled;
  input.setAttribute('aria-label', label);
  sw.append(input, el('span'));
  return { sw, input };
}

// ---------- connection status ----------

function renderStatus() {
  const s = state.status;
  $('#status').dataset.state = s.state;
  $('.status-text').textContent = s.message;
  $('.status-text').title = s.message;
  const active = s.state !== 'idle' && s.state !== 'error';
  $('#disconnect-btn').hidden = !active;
  const input = $('#channel-input');
  if (document.activeElement !== input && state.channel && !input.value) input.value = state.channel;
}

$('#channel-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const slug = $('#channel-input').value.trim();
  if (!slug) return $('#channel-input').focus();
  const btn = $('#connect-btn');
  btn.disabled = true;
  try {
    const { status } = await api('POST', '/api/channel', { slug });
    state.status = status;
    state.channel = slug;
    renderStatus();
  } catch (err) {
    toast(err.message, true);
  } finally {
    btn.disabled = false;
  }
});

$('#disconnect-btn').addEventListener('click', async () => {
  try {
    const { status } = await api('POST', '/api/channel/disconnect');
    state.status = status;
    renderStatus();
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- sidebar ----------

async function setEnabled(f, enabled) {
  try {
    const info = await api('PUT', `/api/features/${encodeURIComponent(f.id)}`, { enabled });
    updateFeature(info, true);
  } catch (err) {
    toast(err.message, true);
    renderSidebar();
  }
}

function renderSidebar() {
  const list = $('#feature-list');
  list.replaceChildren();
  for (const f of state.features) {
    const li = el('li', 'feature-item');
    li.classList.toggle('selected', f.id === state.selected);
    li.classList.toggle('off', !f.enabled);
    const { sw, input } = switchEl(f.enabled, `Turn ${f.name} on or off`, f.core || !!f.error);
    input.addEventListener('change', () => setEnabled(f, input.checked));
    const name = el('button', 'fname', f.name);
    name.type = 'button';
    name.addEventListener('click', () => select(f.id));
    li.addEventListener('click', (e) => { if (e.target === li) select(f.id); });
    li.append(sw, name);
    if (f.error) {
      const err = el('span', 'err', '!');
      err.title = 'This feature failed to load';
      li.append(err);
    }
    list.append(li);
  }
}

function select(id) {
  state.selected = id;
  store.set('dash.selected', id);
  renderSidebar();
  renderEditor();
}

// ---------- editor ----------

const pending = new Map(); // feature id -> { values, timer }
let savedTimer;

function flashSaved() {
  const s = document.querySelector('.saved');
  if (!s) return;
  s.classList.add('show');
  clearTimeout(savedTimer);
  savedTimer = setTimeout(() => s.classList.remove('show'), 1200);
}

function queueSave(f, key, value) {
  let p = pending.get(f.id);
  if (!p) pending.set(f.id, (p = { values: {}, timer: null }));
  p.values[key] = value;
  clearTimeout(p.timer);
  p.timer = setTimeout(async () => {
    pending.delete(f.id);
    try {
      const info = await api('PUT', `/api/features/${encodeURIComponent(f.id)}`, { values: p.values });
      updateFeature(info, false);
      flashSaved();
    } catch (err) {
      toast(err.message, true);
    }
  }, 150);
}

function renderEditor() {
  const box = $('#editor');
  const f = featureById(state.selected) || state.features[0];
  box.replaceChildren();
  if (!f) {
    box.append(el('p', 'muted', 'No features found. Add a folder to features/ and click ↻.'));
    return;
  }
  state.selected = f.id;

  const head = el('div', 'editor-head');
  const titles = el('div');
  titles.style.flex = '1';
  titles.append(el('h1', null, f.name));
  if (f.description) titles.append(el('p', null, f.description));
  head.append(titles);
  if (!f.core && !f.error) {
    const { sw, input } = switchEl(f.enabled, `Turn ${f.name} on or off`);
    input.addEventListener('change', () => setEnabled(f, input.checked));
    head.append(sw);
  }
  box.append(head);

  if (f.error) {
    const n = el('div', 'notice error');
    n.append(el('b', null, 'This feature failed to load. '), document.createTextNode('Fix the error in its feature.js, then click ↻ Reload features.'));
    n.append(el('pre', null, f.error));
    box.append(n);
    return;
  }
  if (!f.enabled) box.append(el('div', 'notice', 'This feature is off. Turn it on with the switch to use it on your overlay.'));
  if (f.status) box.append(el('div', 'notice feature-status', f.status));

  if (f.actions.length) {
    const row = el('div', 'actions-row');
    for (const a of f.actions) {
      const b = el('button', 'btn small', a.label);
      b.type = 'button';
      if (a.description) b.title = a.description;
      b.disabled = !f.enabled;
      b.addEventListener('click', async () => {
        try {
          const { result } = await api('POST', `/api/features/${encodeURIComponent(f.id)}/actions/${encodeURIComponent(a.id)}`, {});
          toast(typeof result === 'string' ? result : `${a.label}: done`);
        } catch (err) {
          toast(err.message, true);
        }
      });
      row.append(b);
    }
    box.append(row);
  }

  if (f.settings.length) {
    box.append(buildForm(f, (key, value) => queueSave(f, key, value)));
    const foot = el('div', 'editor-foot');
    const reset = el('button', 'btn small ghost', 'Reset to defaults');
    reset.type = 'button';
    reset.addEventListener('click', async () => {
      if (!confirm(`Reset all "${f.name}" settings to their defaults?`)) return;
      try {
        const info = await api('POST', `/api/features/${encodeURIComponent(f.id)}/reset`);
        updateFeature(info, true);
        toast('Settings reset');
      } catch (err) {
        toast(err.message, true);
      }
    });
    foot.append(reset, el('span', 'saved', 'Saved ✓'));
    box.append(foot);
  } else if (!f.actions.length) {
    box.append(el('p', 'muted', 'This feature has no settings.'));
  }
}

/** Apply new info for one feature. forceEditor re-renders even if the user is typing. */
function updateFeature(info, forceEditor) {
  const i = state.features.findIndex((f) => f.id === info.id);
  if (i === -1) state.features.push(info);
  else state.features[i] = info;
  renderSidebar();
  if (info.id !== state.selected) return;
  const editing = $('#editor').contains(document.activeElement) || pending.has(info.id);
  if (forceEditor || !editing) renderEditor();
}

$('#reload-btn').addEventListener('click', async () => {
  try {
    const s = await api('POST', '/api/features/reload');
    applyState(s);
    const broken = s.features.filter((f) => f.error).length;
    toast(broken ? `Reloaded — ${broken} feature(s) have errors` : 'Features reloaded', !!broken);
  } catch (err) {
    toast(err.message, true);
  }
});

$('#import-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!confirm('Replace all current settings with this file?')) return;
    applyState(await api('POST', '/api/settings/import', { data }));
    toast('Settings imported');
  } catch (err) {
    toast(`Import failed: ${err.message}`, true);
  }
});

// ---------- preview & tests ----------

const preview = $('#preview');
function setPreviewBg(bg) {
  store.set('dash.bg', bg);
  for (const b of document.querySelectorAll('#bg-picker button')) b.classList.toggle('on', b.dataset.bg === bg);
  preview.contentWindow?.postMessage({ type: 'preview-bg', value: bg }, location.origin);
}
preview.src = `/overlay?preview=1&bg=${encodeURIComponent(store.get('dash.bg', 'checker'))}`;
setPreviewBg(store.get('dash.bg', 'checker'));
$('#bg-picker').addEventListener('click', (e) => {
  const bg = e.target.closest('button')?.dataset.bg;
  if (bg) setPreviewBg(bg);
});

const testObs = $('#test-obs');
testObs.checked = store.get('dash.testObs', '0') === '1';
testObs.addEventListener('change', () => store.set('dash.testObs', testObs.checked ? '1' : '0'));

$('#test-buttons').addEventListener('click', async (e) => {
  const type = e.target.closest('button')?.dataset.test;
  if (!type) return;
  try {
    await api('POST', '/api/test', { type, toObs: testObs.checked });
  } catch (err) {
    toast(err.message, true);
  }
});

$('#clear-btn').addEventListener('click', async () => {
  try {
    await api('POST', '/api/overlay/clear');
  } catch (err) {
    toast(err.message, true);
  }
});

// ---------- live chat feed ----------

function tagsFor(msg) {
  const tags = [];
  if (msg.previewOnly) tags.push(['test', 'Test']);
  if (msg.hiddenBy) tags.push(['hidden', `Hidden by ${featureById(msg.hiddenBy)?.name || msg.hiddenBy}`]);
  if (msg.removed) tags.push(['removed', 'Removed from overlay']);
  return tags;
}

function renderRow(msg) {
  const row = el('div', 'feed-row');
  row.classList.toggle('dim', !!(msg.hiddenBy || msg.removed));
  row.append(renderMessage(msg, FEED_LOOK));
  const tags = tagsFor(msg);
  if (tags.length) {
    const t = el('div', 'tags');
    for (const [cls, text] of tags) t.append(el('span', `tag ${cls}`, text));
    row.append(t);
  }
  const actions = el('div', 'feed-actions');
  for (const f of state.features) {
    if (!f.enabled) continue;
    for (const a of f.messageActions) {
      const b = el('button', 'btn', a.label);
      b.type = 'button';
      if (a.description) b.title = a.description;
      b.addEventListener('click', async () => {
        try {
          const { result } = await api('POST', `/api/features/${encodeURIComponent(f.id)}/message-actions/${encodeURIComponent(a.id)}`, { messageId: msg.id });
          if (typeof result === 'string') toast(result);
        } catch (err) {
          toast(err.message, true);
        }
      });
      actions.append(b);
    }
  }
  if (!msg.removed && !msg.hiddenBy) {
    const hide = el('button', 'btn', 'Hide');
    hide.type = 'button';
    hide.title = 'Remove this message from the overlay';
    hide.addEventListener('click', () => api('POST', `/api/messages/${encodeURIComponent(msg.id)}/hide`).catch((err) => toast(err.message, true)));
    actions.append(hide);
  }
  if (actions.childNodes.length) row.append(actions);
  return row;
}

function addToFeed(msg) {
  const box = $('#feed');
  box.querySelector('.empty')?.remove();
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
  const existing = feed.get(msg.id);
  const row = renderRow(msg);
  if (existing) existing.row.replaceWith(row);
  else box.append(row);
  feed.set(msg.id, { msg, row });
  while (feed.size > FEED_MAX) {
    const [id, entry] = feed.entries().next().value;
    entry.row.remove();
    feed.delete(id);
  }
  if (nearBottom) box.scrollTop = box.scrollHeight;
}

function markRemoved(predicate) {
  for (const entry of feed.values()) {
    if (entry.msg.removed || !predicate(entry.msg)) continue;
    entry.msg.removed = true;
    const row = renderRow(entry.msg);
    entry.row.replaceWith(row);
    entry.row = row;
  }
}

function rerenderFeed() {
  for (const entry of feed.values()) {
    const row = renderRow(entry.msg);
    entry.row.replaceWith(row);
    entry.row = row;
  }
}

// ---------- OBS dialog ----------

const overlayUrl = `${location.origin}/overlay`;
$('#obs-url').value = overlayUrl;
$('#dock-url').value = `${location.origin}/dashboard`;
$('#obs-help-btn').addEventListener('click', () => $('#obs-dialog').showModal());

async function copy(input) {
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand('copy');
  }
  toast('Copied');
}
$('#copy-url').addEventListener('click', () => copy($('#obs-url')));
$('#copy-dock').addEventListener('click', () => copy($('#dock-url')));

// ---------- state & live updates ----------

function applyState(s) {
  state.features = s.features;
  state.status = s.status;
  state.channel = s.channel || '';
  if (!featureById(state.selected)) state.selected = state.features[0]?.id;
  renderStatus();
  renderSidebar();
  renderEditor();
  rerenderFeed();
}

function connectEvents() {
  const es = new EventSource('/api/events?client=dashboard');
  let first = true;
  es.addEventListener('hello', async () => {
    // Skip the first hello if boot() already loaded everything.
    if (first && loaded) { first = false; return; }
    first = false;
    try {
      applyState(await api('GET', '/api/state'));
      loaded = true;
    } catch { /* retry on next hello */ }
  });
  es.onerror = () => {
    state.status = { state: 'error', message: 'Lost contact with the overlay server — is start.bat still running?', channel: null };
    renderStatus();
  };
  es.addEventListener('status', (e) => { state.status = JSON.parse(e.data); renderStatus(); });
  es.addEventListener('chat', (e) => addToFeed(JSON.parse(e.data)));
  es.addEventListener('delete', (e) => { const { id } = JSON.parse(e.data); markRemoved((m) => m.id === id); });
  es.addEventListener('delete-user', (e) => {
    const { name, id } = JSON.parse(e.data);
    markRemoved((m) => (name && (m.user?.slug === name || m.user?.name?.toLowerCase() === name)) || (id != null && m.user?.id === id));
  });
  es.addEventListener('clear', () => markRemoved(() => true));
  es.addEventListener('settings', (e) => {
    const info = JSON.parse(e.data);
    const before = featureById(info.id);
    updateFeature(info, false);
    if (!before || before.enabled !== info.enabled) rerenderFeed();
  });
  es.addEventListener('features', async () => {
    try { applyState(await api('GET', '/api/state')); } catch (err) { toast(err.message, true); }
  });
  es.addEventListener('feature-status', (e) => {
    const { feature, status } = JSON.parse(e.data);
    const f = featureById(feature);
    if (!f) return;
    f.status = status;
    if (feature === state.selected) {
      const n = document.querySelector('.feature-status');
      if (n && status) n.textContent = status;
      else updateFeature(f, false);
    }
  });
}

async function boot() {
  try {
    applyState(await api('GET', '/api/state'));
    loaded = true;
    const { messages } = await api('GET', '/api/history');
    for (const m of messages.slice(-100)) addToFeed(m);
  } catch (err) {
    toast(`Could not reach the overlay server: ${err.message}`, true);
  }
  connectEvents();
}

boot();
