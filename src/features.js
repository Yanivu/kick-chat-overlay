// Loads every folder in features/ that has a feature.js and runs its hooks.
// See FEATURES.md for the full API a feature can use.

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { FIELD_TYPES, coerceValue, fallbackDefault } from './settings.js';

const ID_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

/** Readable error text: file + line + code for syntax errors, no Node internals. */
function describeError(err, file) {
  if (err instanceof SyntaxError) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    } catch (check) {
      const out = String(check.stderr || '').trim();
      const lines = out.split(/\r?\n/).filter((l) => !/^\s+at /.test(l) && !/^Node\.js v/.test(l));
      if (out) return lines.join('\n').trim();
    }
  }
  const stack = String(err?.stack || err);
  return stack.split(/\r?\n/).filter((l) => !/\(node:|at node:/.test(l)).join('\n');
}

function normalizeSchema(settings, id) {
  if (!Array.isArray(settings)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of settings) {
    if (!raw || typeof raw.key !== 'string' || !raw.key) continue;
    if (seen.has(raw.key)) throw new Error(`setting "${raw.key}" is defined twice`);
    seen.add(raw.key);
    const type = FIELD_TYPES.includes(raw.type) ? raw.type : 'text';
    const field = { ...raw, type, label: raw.label || raw.key };
    field.default = raw.default === undefined ? fallbackDefault(field) : coerceValue({ ...field, default: fallbackDefault(field) }, raw.default);
    if (type === 'select' && !(field.options || []).length) throw new Error(`select "${raw.key}" in ${id} has no options`);
    out.push(field);
  }
  return out;
}

function normalizeActions(actions) {
  if (!actions || typeof actions !== 'object') return [];
  return Object.entries(actions)
    .filter(([, a]) => a && typeof a.run === 'function')
    .map(([id, a]) => ({ id, label: a.label || id, description: a.description || '', run: a.run }));
}

export class FeatureManager {
  /**
   * @param {object} opts
   * @param {string} opts.dir      features folder
   * @param {import('./settings.js').SettingsStore} opts.store
   * @param {object} opts.core     functions the app exposes to features
   */
  constructor({ dir, store, core, log = console }) {
    this.dir = dir;
    this.store = store;
    this.core = core;
    this.log = log;
    this.features = [];
    this.byId = new Map();
    this.version = Date.now();
  }

  async load() {
    await this.stopAll();
    this.version = Date.now();
    const list = [];
    let entries = [];
    try {
      entries = fs.readdirSync(this.dir, { withFileTypes: true });
    } catch (err) {
      this.log.error(`[features] cannot read ${this.dir}: ${err.message}`);
    }
    for (const d of entries) {
      if (!d.isDirectory() || d.name.startsWith('_') || d.name.startsWith('.')) continue;
      const folder = path.join(this.dir, d.name);
      const file = path.join(folder, 'feature.js');
      if (!fs.existsSync(file)) continue;
      const f = {
        id: d.name,
        folder,
        name: d.name,
        description: '',
        order: 50,
        core: false,
        enabledByDefault: true,
        settings: [],
        actions: [],
        messageActions: [],
        hasOverlay: fs.existsSync(path.join(folder, 'overlay.js')),
        hasCss: fs.existsSync(path.join(folder, 'overlay.css')),
        def: {},
        error: null,
        status: null,
        clientData: null,
        active: false,
      };
      try {
        if (!ID_RE.test(d.name)) throw new Error('folder names may only use letters, numbers, "-" and "_"');
        const mod = await import(`${pathToFileURL(file).href}?v=${this.version}`);
        const def = mod.default;
        if (!def || typeof def !== 'object') throw new Error('feature.js must `export default { ... }`');
        Object.assign(f, {
          def,
          name: String(def.name || d.name),
          description: String(def.description || ''),
          order: Number.isFinite(def.order) ? def.order : 50,
          core: !!def.core,
          enabledByDefault: def.enabledByDefault !== false,
          settings: normalizeSchema(def.settings, d.name),
          actions: normalizeActions(def.actions),
          messageActions: normalizeActions(def.messageActions),
        });
      } catch (err) {
        f.error = describeError(err, file);
        f.hasOverlay = false;
        f.hasCss = false;
        this.log.error(`[features] ${d.name} failed to load:\n${f.error}`);
      }
      f.api = this._makeApi(f);
      list.push(f);
    }
    list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
    this.features = list;
    this.byId = new Map(list.map((f) => [f.id, f]));
    for (const f of list) if (this.isEnabled(f)) await this._start(f);
    this.log.info(`[features] loaded ${list.filter((f) => !f.error).length} feature(s)${list.some((f) => f.error) ? `, ${list.filter((f) => f.error).length} with errors` : ''}`);
  }

  get(id) {
    return this.byId.get(id) || null;
  }

  isEnabled(f) {
    return !f.error && this.store.getFeature(f).enabled;
  }

  values(f) {
    return this.store.getFeature(f).values;
  }

  active() {
    return this.features.filter((f) => f.active);
  }

  _makeApi(f) {
    const core = this.core;
    const log = this.log;
    const store = this.store;
    return {
      id: f.id,
      log: (...a) => log.info(`[${f.id}]`, ...a),
      warn: (...a) => log.warn(`[${f.id}]`, ...a),
      error: (...a) => log.error(`[${f.id}]`, ...a),
      settings: () => store.getFeature(f).values,
      channel: () => core.getChannel(),
      emit: (type, data) => core.broadcast('feature-event', { feature: f.id, type, data }),
      setClientData: (data) => {
        f.clientData = data ?? null;
        core.broadcast('feature-data', { feature: f.id, data: f.clientData });
      },
      setStatus: (text) => {
        f.status = text ? String(text) : null;
        core.broadcast('feature-status', { feature: f.id, status: f.status });
      },
      sendMessage: (partial, opts) => core.injectMessage(partial, opts),
      deleteMessage: (id) => core.deleteMessage(id),
      deleteUserMessages: (user) => core.deleteUserMessages(user),
      clearOverlay: () => core.clearOverlay(),
      findMessage: (id) => core.findMessage(id),
      storage: {
        get: (key, fallback) => {
          const s = store.storage(f.id);
          return Object.hasOwn(s, key) ? s[key] : fallback;
        },
        set: (key, value) => {
          store.storage(f.id)[key] = value;
          store.save();
        },
      },
    };
  }

  async _call(f, hook, ...args) {
    const fn = f.def?.[hook];
    if (typeof fn !== 'function') return undefined;
    try {
      return await fn.call(f.def, ...args, f.api);
    } catch (err) {
      this.log.error(`[${f.id}] ${hook} failed:`, err);
      f.api.setStatus(`Error in ${hook}: ${err?.message || err}`);
      return undefined;
    }
  }

  async _start(f) {
    if (f.active || f.error) return;
    f.active = true;
    await this._call(f, 'start');
    const channel = this.core.getChannel();
    if (channel) await this._call(f, 'onChannel', channel);
  }

  async _stop(f) {
    if (!f.active) return;
    f.active = false;
    await this._call(f, 'stop');
    f.clientData = null;
    f.status = null;
  }

  async stopAll() {
    for (const f of this.features) await this._stop(f);
  }

  async setEnabled(f, enabled) {
    this.store.setEnabled(f, enabled);
    if (this.isEnabled(f)) await this._start(f);
    else await this._stop(f);
  }

  async settingsChanged(f) {
    if (f.active) await this._call(f, 'onSettings', this.values(f));
  }

  /** Runs onMessage hooks in order. Returns { msg, hiddenBy }. */
  async runMessage(msg) {
    for (const f of this.active()) {
      if (typeof f.def.onMessage !== 'function') continue;
      let r;
      try {
        r = await f.def.onMessage(msg, f.api);
      } catch (err) {
        this.log.error(`[${f.id}] onMessage failed:`, err);
        if (f.status !== `Error in onMessage: ${err?.message || err}`) f.api.setStatus(`Error in onMessage: ${err?.message || err}`);
        continue;
      }
      if (r === null || r === false) return { msg, hiddenBy: f.id };
      if (r && typeof r === 'object') msg = r;
    }
    return { msg, hiddenBy: null };
  }

  async runKickEvent(evt) {
    for (const f of this.active()) await this._call(f, 'onKickEvent', evt);
  }

  async runChannel(channel) {
    for (const f of this.active()) await this._call(f, 'onChannel', channel);
  }

  async runAction(f, actionId, payload) {
    const action = f.actions.find((a) => a.id === actionId);
    if (!action) throw new Error(`Unknown action "${actionId}"`);
    return action.run.call(f.def, payload ?? {}, f.api);
  }

  async runMessageAction(f, actionId, msg) {
    const action = f.messageActions.find((a) => a.id === actionId);
    if (!action) throw new Error(`Unknown message action "${actionId}"`);
    return action.run.call(f.def, msg, f.api);
  }

  /** What the dashboard and overlays get. */
  info() {
    return this.features.map((f) => {
      const { enabled, values } = f.error ? { enabled: false, values: {} } : this.store.getFeature(f);
      return {
        id: f.id,
        name: f.name,
        description: f.description,
        order: f.order,
        core: f.core,
        enabled,
        values,
        settings: f.settings,
        actions: f.actions.map(({ id, label, description }) => ({ id, label, description })),
        messageActions: f.messageActions.map(({ id, label, description }) => ({ id, label, description })),
        hasOverlay: f.hasOverlay,
        hasCss: f.hasCss,
        error: f.error,
        status: f.status,
        clientData: f.active ? f.clientData : null,
      };
    });
  }
}
