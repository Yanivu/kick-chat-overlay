// Settings live in the overlay link itself (overlay.html#c=...), so nothing
// needs to run or be saved anywhere. Only values that differ from a feature's
// defaults are stored, which keeps the link short.
//
// Config shape: { channel: 'slug', features: { [id]: { enabled?, values: {} } } }
(() => {
  const KO = (globalThis.KO ??= {});

  const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const FIELD_TYPES = ['text', 'textarea', 'number', 'range', 'toggle', 'color', 'select', 'list'];

  function optionValues(field) {
    return (field.options || []).map((o) => (o && typeof o === 'object' ? o.value : o));
  }

  function fallbackDefault(field) {
    switch (field.type) {
      case 'toggle': return false;
      case 'number': case 'range': return field.min ?? 0;
      case 'color': return '#ffffff';
      case 'select': return optionValues(field)[0] ?? '';
      case 'list': return [];
      default: return '';
    }
  }

  /** Coerce a value to what the field allows; falls back to the default. */
  function coerceValue(field, value) {
    const def = field.default;
    switch (field.type) {
      case 'toggle':
        if (typeof value === 'boolean') return value;
        if (value === 'true' || value === 'false') return value === 'true';
        return def;
      case 'number':
      case 'range': {
        let n = typeof value === 'number' ? value : parseFloat(value);
        if (!Number.isFinite(n)) return def;
        if (field.min != null) n = Math.max(field.min, n);
        if (field.max != null) n = Math.min(field.max, n);
        return n;
      }
      case 'color':
        return typeof value === 'string' && COLOR_RE.test(value.trim()) ? value.trim() : def;
      case 'select':
        return optionValues(field).includes(value) ? value : def;
      case 'list': {
        const arr = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/\r?\n/) : null;
        if (!arr) return def;
        return arr.map((v) => String(v).trim().slice(0, 300)).filter(Boolean).slice(0, 2000);
      }
      default:
        if (typeof value === 'string') return value.slice(0, field.maxLength ?? 50000);
        return def;
    }
  }

  /** Validates a feature's settings list and fills in defaults. Throws on mistakes. */
  function normalizeSchema(settings, id) {
    if (!Array.isArray(settings)) return [];
    const seen = new Set();
    return settings.filter((raw) => raw && typeof raw.key === 'string' && raw.key).map((raw) => {
      if (seen.has(raw.key)) throw new Error(`setting "${raw.key}" is defined twice`);
      seen.add(raw.key);
      const type = FIELD_TYPES.includes(raw.type) ? raw.type : 'text';
      const field = { ...raw, type, label: raw.label || raw.key };
      field.default = raw.default === undefined ? fallbackDefault(field) : coerceValue({ ...field, default: fallbackDefault(field) }, raw.default);
      if (type === 'select' && !(field.options || []).length) throw new Error(`select "${raw.key}" in ${id} has no options`);
      return field;
    });
  }

  /** { enabled, values } for a feature under a config, defaults filled in. */
  function featureState(feature, config) {
    const e = config?.features?.[feature.id] || {};
    const stored = e.values || {};
    const values = {};
    for (const field of feature.settings) {
      values[field.key] = Object.hasOwn(stored, field.key) ? coerceValue(field, stored[field.key]) : field.default;
    }
    const enabled = feature.core ? true : typeof e.enabled === 'boolean' ? e.enabled : feature.enabledByDefault !== false;
    return { enabled, values };
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** Config -> short string for the link. Drops everything that equals its default. */
  function encodeConfig(config, features) {
    const out = { c: config.channel || '' };
    for (const f of features) {
      if (f.error) continue;
      const { enabled, values } = featureState(f, config);
      const entry = {};
      if (!f.core && enabled !== (f.enabledByDefault !== false)) entry.e = enabled ? 1 : 0;
      for (const field of f.settings) {
        if (!same(values[field.key], field.default)) (entry.v ??= {})[field.key] = values[field.key];
      }
      if (Object.keys(entry).length) (out.f ??= {})[f.id] = entry;
    }
    const bytes = new TextEncoder().encode(JSON.stringify(out));
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  /** String from the link -> config. Bad or missing input gives an empty config. */
  function decodeConfig(str) {
    const config = { channel: '', features: {} };
    if (!str) return config;
    try {
      const bin = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
      const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0))));
      if (typeof raw.c === 'string' && /^[a-zA-Z0-9_-]{0,40}$/.test(raw.c)) config.channel = raw.c;
      for (const [id, entry] of Object.entries(raw.f && typeof raw.f === 'object' ? raw.f : {})) {
        if (!entry || typeof entry !== 'object') continue;
        config.features[id] = { values: entry.v && typeof entry.v === 'object' ? entry.v : {} };
        if (entry.e === 0 || entry.e === 1) config.features[id].enabled = entry.e === 1;
      }
    } catch {
      // A damaged link shouldn't break the overlay; fall back to defaults.
    }
    return config;
  }

  Object.assign(KO, { FIELD_TYPES, optionValues, fallbackDefault, coerceValue, normalizeSchema, featureState, encodeConfig, decodeConfig });
})();
