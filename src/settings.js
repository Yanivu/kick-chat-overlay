// Persists everything the dashboard changes to data/settings.json.
//
// {
//   version: 1,
//   channel: 'slug',
//   features: { [featureId]: { enabled: bool, values: { ... } } },
//   storage:  { [featureId]: { ... } }      // free-form data features save
// }

import fs from 'node:fs';
import path from 'node:path';

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
export const FIELD_TYPES = ['text', 'textarea', 'number', 'range', 'toggle', 'color', 'select', 'list'];

export function optionValues(field) {
  return (field.options || []).map((o) => (o && typeof o === 'object' ? o.value : o));
}

export function fallbackDefault(field) {
  switch (field.type) {
    case 'toggle': return false;
    case 'number': case 'range': return field.min ?? 0;
    case 'color': return '#ffffff';
    case 'select': return optionValues(field)[0] ?? '';
    case 'list': return [];
    default: return '';
  }
}

/** Coerce an incoming value to what the field allows; falls back to the default. */
export function coerceValue(field, value) {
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

export class SettingsStore {
  constructor(file, log = console) {
    this.file = file;
    this.log = log;
    this.data = { version: 1, channel: '', features: {}, storage: {} };
    this.timer = null;
  }

  load() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.replace(raw);
    } catch (err) {
      if (err.code === 'ENOENT') return;
      const backup = `${this.file}.broken-${Date.now()}`;
      this.log.warn(`[settings] could not read ${this.file} (${err.message}); saved a copy to ${backup} and starting fresh`);
      try { fs.copyFileSync(this.file, backup); } catch { /* ignore */ }
    }
  }

  /** Replace all data (used by load and import). Values are validated lazily per feature. */
  replace(raw) {
    const obj = raw && typeof raw === 'object' ? raw : {};
    this.data = {
      version: 1,
      channel: typeof obj.channel === 'string' ? obj.channel : '',
      features: obj.features && typeof obj.features === 'object' ? obj.features : {},
      storage: obj.storage && typeof obj.storage === 'object' ? obj.storage : {},
    };
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 150);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    const json = JSON.stringify(this.data, null, 2);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    try {
      fs.writeFileSync(tmp, json);
      fs.renameSync(tmp, this.file);
    } catch {
      // Windows can refuse the rename while another program has the file open.
      fs.writeFileSync(this.file, json);
    }
  }

  _entry(id) {
    const e = this.data.features[id];
    if (e && typeof e === 'object') return e;
    return (this.data.features[id] = { values: {} });
  }

  /** Current { enabled, values } for a feature, with defaults filled in. */
  getFeature(feature) {
    const e = this.data.features[feature.id] || {};
    const stored = e.values || {};
    const values = {};
    for (const field of feature.settings) {
      values[field.key] = field.key in stored ? coerceValue(field, stored[field.key]) : field.default;
    }
    const enabled = feature.core ? true : typeof e.enabled === 'boolean' ? e.enabled : feature.enabledByDefault !== false;
    return { enabled, values };
  }

  setEnabled(feature, enabled) {
    if (feature.core) return;
    this._entry(feature.id).enabled = !!enabled;
    this.save();
  }

  setValues(feature, partial) {
    const entry = this._entry(feature.id);
    entry.values = entry.values && typeof entry.values === 'object' ? entry.values : {};
    for (const field of feature.settings) {
      if (partial && Object.hasOwn(partial, field.key)) entry.values[field.key] = coerceValue(field, partial[field.key]);
    }
    this.save();
  }

  reset(feature) {
    this._entry(feature.id).values = {};
    this.save();
  }

  storage(id) {
    const s = this.data.storage[id];
    return s && typeof s === 'object' ? s : (this.data.storage[id] = {});
  }
}
