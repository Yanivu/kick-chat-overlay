// Feature registry. Every features/<id>/feature.js calls KO.register('<id>', {...}),
// and features/index.js lists which folders to load (a page opened from disk
// can't list a folder). See FEATURES.md for what a feature can do.
(() => {
  const KO = (globalThis.KO ??= {});
  const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

  KO.features = [];

  const blank = (id) => ({ id, name: id, description: '', order: 50, core: false, enabledByDefault: true, css: false, ownSource: false, settings: [], def: {}, error: null });
  const sort = () => KO.features.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

  function register(id, def) {
    const f = blank(id);
    try {
      if (!ID_RE.test(String(id))) throw new Error('feature ids may only use letters, numbers, "-" and "_"');
      if (!def || typeof def !== 'object') throw new Error('KO.register needs a settings object as its second argument');
      Object.assign(f, {
        def,
        name: String(def.name || id),
        description: String(def.description || ''),
        order: Number.isFinite(def.order) ? def.order : 50,
        core: !!def.core,
        enabledByDefault: def.enabledByDefault !== false,
        css: !!def.css,
        ownSource: !!def.ownSource,
        settings: KO.normalizeSchema(def.settings, id),
      });
    } catch (err) {
      f.error = err.message;
    }
    KO.features = KO.features.filter((x) => x.id !== f.id);
    KO.features.push(f);
    sort();
    return f;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error(`could not load ${src}`));
      document.head.append(s);
    });
  }

  /** Loads features/index.js and every feature it lists. base = URL of the features folder. */
  async function loadFeatures(base) {
    await loadScript(`${base}index.js`);
    const errors = {};
    const onError = (e) => {
      const m = /features\/([^/]+)\/feature\.js/.exec(e.filename || '');
      if (m) errors[m[1]] = `${e.message} (line ${e.lineno})`;
    };
    addEventListener('error', onError);
    await Promise.all((KO.featureList || []).map((id) =>
      loadScript(`${base}${encodeURIComponent(id)}/feature.js`).catch(() => { errors[id] = `features/${id}/feature.js was not found`; })));
    removeEventListener('error', onError);
    for (const id of KO.featureList || []) {
      if (KO.features.some((f) => f.id === id)) continue;
      KO.features.push({ ...blank(id), error: errors[id] || 'feature.js has an error (press F12 and check the Console for the line), or it never calls KO.register' });
    }
    sort();
    return KO.features;
  }

  /** Runs each active feature's onMessage in order. Returns the message, or null if a feature hid it. */
  function runOnMessage(entries, msg) {
    for (const { f, api } of entries) {
      if (typeof f.def.onMessage !== 'function') continue;
      let r;
      try {
        r = f.def.onMessage.call(f.def, msg, api);
      } catch (err) {
        console.error(`[${f.id}] onMessage failed`, err);
        continue;
      }
      if (r === null || r === false) return null;
      if (r && typeof r === 'object') msg = r;
    }
    return msg;
  }

  /**
   * Does a feature run on this page? Features with `ownSource: true` get their own
   * OBS Browser source (overlay link with &only=<id>) and never run in the chat overlay.
   */
  function runsHere(f, only) {
    return only ? f.id === only : !f.ownSource;
  }

  Object.assign(KO, { register, loadScript, loadFeatures, runOnMessage, runsHere });
})();
