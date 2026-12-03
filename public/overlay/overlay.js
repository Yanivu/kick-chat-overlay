// The OBS overlay. Connects to Kick by itself, runs the enabled features, and
// draws chat. All settings come from the link: overlay/index.html#c=...
// (plus &p=<background> when the dashboard shows it as a preview, and
// &only=<feature id> for a feature that has its own Browser source, such as
// reward sounds: then only that feature runs and chat is hidden).
(() => {
  const KO = globalThis.KO;
  const chatEl = document.getElementById('chat');
  const stageEl = document.getElementById('stage');
  const fontLink = document.getElementById('font-link');

  let look = {};
  let preview = false;
  let slug = null;
  const active = new Map(); // feature id -> { f, api, stage, css, values, valuesKey }
  const live = new Map(); // message id -> { msg, el, born, timer }
  const giftChunks = new Set();

  const kick = new KO.KickChat({
    onRaw: handleRaw,
    onChannel: (ch) => each('onChannel', ch),
    onStatus: (status) => { if (preview) parent.postMessage({ type: 'ko-status', status }, '*'); },
  });

  // ---------- Features ----------

  const entries = () => KO.features.filter((f) => active.has(f.id)).map((f) => active.get(f.id));

  function call(entry, hook, ...args) {
    const fn = entry.f.def[hook];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn.call(entry.f.def, ...args, entry.api);
    } catch (err) {
      console.error(`[${entry.f.id}] ${hook} failed`, err);
      return undefined;
    }
  }

  function each(hook, ...args) {
    for (const e of entries()) call(e, hook, ...args);
  }

  function makeApi(f, entry) {
    return {
      id: f.id,
      get stage() { return entry.stage; },
      get preview() { return preview; },
      settings: () => entry.values,
      channel: () => kick.channel,
      render: (msg) => KO.renderMessage(msg, look),
      setVar: (name, value) => document.documentElement.style.setProperty(name, value),
      sendMessage: (partial) => processMessage(buildMessage(partial)),
      deleteMessage: (id) => removeMessage(String(id)),
      deleteUserMessages: removeUser,
      clearOverlay: () => { for (const id of [...live.keys()]) removeMessage(id); },
      // Tells the dashboard how something went (e.g. a test sound). Does nothing in OBS.
      report: (data) => { if (preview) parent.postMessage({ type: 'ko-report', feature: f.id, data }, '*'); },
      log: (...a) => console.log(`[${f.id}]`, ...a),
    };
  }

  function start(f, values) {
    const entry = { f, values, valuesKey: '', css: null, stage: document.createElement('div') };
    entry.stage.className = 'feature-stage';
    entry.stage.dataset.feature = f.id;
    stageEl.append(entry.stage);
    if (f.css) {
      entry.css = document.createElement('link');
      entry.css.rel = 'stylesheet';
      entry.css.href = `../../features/${encodeURIComponent(f.id)}/overlay.css`;
      document.head.append(entry.css);
    }
    entry.api = makeApi(f, entry);
    active.set(f.id, entry);
    call(entry, 'start');
    if (kick.channel) call(entry, 'onChannel', kick.channel);
  }

  function stop(id) {
    const entry = active.get(id);
    active.delete(id);
    call(entry, 'stop');
    entry.stage.remove();
    entry.css?.remove();
  }

  // ---------- Settings from the link ----------

  function hexToRgba(hex, alpha) {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16) || 0;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${Math.max(0, Math.min(1, alpha))})`;
  }

  function applyLook(values) {
    look = values;
    const s = document.documentElement.style;
    s.setProperty('--font', KO.fontStack(look.fontFamily, look.customFont));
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
    const href = KO.fontHref(look.fontFamily, look.customFont) || 'data:text/css,';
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
  }

  function apply() {
    const params = new URLSearchParams(location.hash.slice(1));
    const bg = params.get('p');
    preview = bg !== null;
    // Copy the class list first: removing while looping over the live list skips entries.
    document.body.classList.remove(...[...document.body.classList].filter((c) => c === 'preview' || c === 'solo' || c.startsWith('bg-')));
    if (preview) document.body.classList.add('preview', `bg-${bg || 'checker'}`);
    const only = params.get('only') || null;
    if (only) document.body.classList.add('solo');

    const config = KO.decodeConfig(params.get('c'));
    for (const f of KO.features) {
      if (f.error) continue;
      const { enabled, values } = KO.featureState(f, config);
      if (f.id === 'appearance' && !only) applyLook(values);
      if (!enabled || !KO.runsHere(f, only)) {
        if (active.has(f.id)) stop(f.id);
        continue;
      }
      if (!active.has(f.id)) start(f, values);
      const entry = active.get(f.id);
      const key = JSON.stringify(values);
      if (entry.valuesKey !== key) {
        entry.values = values;
        entry.valuesKey = key;
        call(entry, 'onSettings', values);
      }
    }
    if (config.channel !== slug) {
      slug = config.channel;
      if (slug) kick.connect(slug);
      else kick.disconnect();
    }
    rerenderAll();
  }

  // ---------- Messages ----------

  function buildMessage(partial = {}) {
    const text = String(partial.text ?? '');
    const user = partial.user || {};
    const name = String(user.name ?? '');
    return {
      id: String(partial.id ?? `local-${Date.now()}-${Math.random().toString(36).slice(2)}`),
      kind: partial.kind === 'event' ? 'event' : 'chat',
      event: partial.event ?? null,
      time: Date.now(),
      user: { id: user.id ?? null, name, slug: String(user.slug || name).toLowerCase(), color: user.color ?? null, badges: user.badges || [], roles: user.roles || [] },
      text,
      parts: Array.isArray(partial.parts) ? partial.parts : KO.tokenize(text),
      reply: partial.reply ?? null,
      classes: Array.isArray(partial.classes) ? partial.classes : [],
      meta: partial.meta || {},
    };
  }

  /** Every message goes through here: features' onMessage (in order) -> screen. */
  function processMessage(msg) {
    msg = KO.runOnMessage(entries(), msg);
    if (!msg) return;
    msg.parts = KO.finalizeParts(msg.parts || []);
    addMessage(msg);
  }

  /** test = true for the dashboard's test buttons (features see evt.test). */
  function handleRaw({ event, data }, test = false) {
    const r = KO.normalize(event, data, kick.channel);
    if (r.type === 'chat') return processMessage(r.msg);
    const evt = r.evt;
    if (test) evt.test = true;
    // Big gift-sub bombs arrive in several chunks that share a correlation id.
    const chunk = evt.chunk;
    if (chunk?.correlation_id) {
      const first = !giftChunks.has(chunk.correlation_id);
      giftChunks.add(chunk.correlation_id);
      if (chunk.chunk_index >= chunk.total_chunks - 1) giftChunks.delete(chunk.correlation_id);
      if (!first) return;
    }
    each('onKickEvent', evt);
  }

  function build(msg) {
    const node = KO.renderMessage(msg, look);
    for (const entry of entries()) {
      if (call(entry, 'onRender', msg, node) === false) return null;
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

  function addMessage(msg) {
    if (live.has(msg.id)) return;
    const node = build(msg);
    if (!node) return;
    if (look.animation && look.animation !== 'none') node.classList.add('anim-in', `in-${look.animation}`);
    const entry = { msg, el: node, born: Date.now(), timer: null };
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

  function removeUser(user) {
    const name = String(typeof user === 'string' ? user : user?.slug || user?.name || '').toLowerCase();
    const id = typeof user === 'object' ? user?.id ?? null : null;
    for (const [msgId, entry] of [...live]) {
      const u = entry.msg.user || {};
      if ((name && (u.slug === name || u.name?.toLowerCase() === name)) || (id != null && u.id === id)) removeMessage(msgId);
    }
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

  // The dashboard preview sends test events and "clear" (OBS never gets these).
  addEventListener('message', (e) => {
    if (parent === window || e.source !== parent) return;
    if (e.data?.type === 'ko-test') {
      const title = typeof e.data.title === 'string' ? e.data.title.slice(0, 100) : '';
      handleRaw(KO.makeTest(e.data.kind, kick.channel, { title }), true);
    }
    if (e.data?.type === 'ko-clear') for (const id of [...live.keys()]) removeMessage(id);
  });

  KO.loadFeatures('../../features/')
    .catch((err) => console.error('Could not load features:', err))
    .finally(() => {
      apply();
      addEventListener('hashchange', apply);
    });
})();
