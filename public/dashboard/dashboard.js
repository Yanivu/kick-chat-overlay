// Dashboard: edit settings, watch the live preview, copy the OBS link.
// Settings are encoded into the overlay link; the last state is also kept in
// this browser so the dashboard reopens where you left off.
(() => {
  const KO = globalThis.KO;
  const $ = (sel) => document.querySelector(sel);
  const OVERLAY_URL = new URL('../overlay/index.html', location.href).href;
  const SLUG_RE = /^[a-zA-Z0-9_-]{1,40}$/;

  const store = {
    get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
  };

  let config = { channel: '', features: {} };
  let selected = store.get('ko.selected', 'appearance');
  let bg = store.get('ko.bg', 'checker');
  let encoded = '';

  const featureById = (id) => KO.features.find((f) => f.id === id);
  const obsLink = () => `${OVERLAY_URL}#c=${encoded}`;

  let toastTimer;
  function toast(text, isError = false) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.toggle('error', isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 2500);
  }

  /** Re-encode settings and push them to the preview, link box and storage. */
  function save() {
    encoded = KO.encodeConfig(config, KO.features);
    store.set('ko.config', encoded);
    $('#preview').src = `${OVERLAY_URL}#c=${encoded}&p=${encodeURIComponent(bg)}`;
    $('#obs-url').value = obsLink();
    $('#changed').hidden = encoded === store.get('ko.copied', null);
  }

  const entry = (f) => (config.features[f.id] ??= { values: {} });

  // ---------- Channel ----------

  $('#channel-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const slug = $('#channel-input').value.trim().replace(/^https?:\/\/(www\.)?kick\.com\//i, '').replace(/\/.*$/, '');
    if (slug && !SLUG_RE.test(slug)) return toast('Enter a Kick channel name, like "xqc"', true);
    config.channel = slug;
    $('#channel-input').value = slug;
    save();
  });

  addEventListener('message', (e) => {
    if (e.source !== $('#preview').contentWindow || e.data?.type !== 'ko-status') return;
    $('#status').dataset.state = e.data.status.state;
    $('.status-text').textContent = e.data.status.message;
  });

  // ---------- Sidebar ----------

  function setEnabled(f, enabled) {
    entry(f).enabled = enabled;
    save();
    renderSidebar();
    if (f.id === selected) renderEditor();
  }

  function switchEl(checked, label, disabled) {
    const sw = KO.el('span', 'switch');
    const input = KO.el('input');
    input.type = 'checkbox';
    input.checked = checked;
    input.disabled = disabled;
    input.setAttribute('aria-label', label);
    sw.append(input, KO.el('span'));
    return { sw, input };
  }

  function renderSidebar() {
    const list = $('#feature-list');
    list.replaceChildren();
    for (const f of KO.features) {
      const enabled = !f.error && KO.featureState(f, config).enabled;
      const li = KO.el('li', 'feature-item');
      li.classList.toggle('selected', f.id === selected);
      li.classList.toggle('off', !enabled);
      const { sw, input } = switchEl(enabled, `Turn ${f.name} on or off`, f.core || !!f.error);
      input.addEventListener('change', () => setEnabled(f, input.checked));
      const name = KO.el('button', 'fname', f.name);
      name.type = 'button';
      name.addEventListener('click', () => select(f.id));
      li.append(sw, name);
      if (f.error) {
        const err = KO.el('span', 'err', '!');
        err.title = 'This feature failed to load';
        li.append(err);
      }
      list.append(li);
    }
  }

  function select(id) {
    selected = id;
    store.set('ko.selected', id);
    renderSidebar();
    renderEditor();
  }

  // ---------- Editor ----------

  function renderEditor() {
    const box = $('#editor');
    const f = featureById(selected) || KO.features[0];
    box.replaceChildren();
    if (!f) {
      box.append(KO.el('p', 'muted', 'No features found. Check features/index.js.'));
      return;
    }
    selected = f.id;
    const { enabled, values } = f.error ? { enabled: false, values: {} } : KO.featureState(f, config);

    const head = KO.el('div', 'editor-head');
    const titles = KO.el('div');
    titles.style.flex = '1';
    titles.append(KO.el('h1', null, f.name));
    if (f.description) titles.append(KO.el('p', null, f.description));
    head.append(titles);
    if (!f.core && !f.error) {
      const { sw, input } = switchEl(enabled, `Turn ${f.name} on or off`, false);
      input.addEventListener('change', () => setEnabled(f, input.checked));
      head.append(sw);
    }
    box.append(head);

    if (f.error) {
      const n = KO.el('div', 'notice error');
      n.append(KO.el('b', null, 'This feature failed to load. '), document.createTextNode('Fix its feature.js, then refresh this page (F5).'));
      n.append(KO.el('pre', null, f.error));
      box.append(n);
      return;
    }
    if (!enabled) box.append(KO.el('div', 'notice', 'This feature is off. Turn it on with the switch to use it on your overlay.'));

    if (!f.settings.length) {
      box.append(KO.el('p', 'muted', 'This feature has no settings.'));
      return;
    }
    box.append(KO.buildForm({ ...f, values }, (key, value) => {
      entry(f).values[key] = value;
      save();
    }));
    const foot = KO.el('div', 'editor-foot');
    const reset = KO.el('button', 'btn small ghost', 'Reset to defaults');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      if (!confirm(`Reset all "${f.name}" settings to their defaults?`)) return;
      entry(f).values = {};
      save();
      renderEditor();
    });
    foot.append(reset);
    box.append(foot);
  }

  // ---------- Preview, tests, OBS link ----------

  $('#bg-picker').addEventListener('click', (e) => {
    const b = e.target.closest('button')?.dataset.bg;
    if (!b) return;
    bg = b;
    store.set('ko.bg', bg);
    for (const btn of document.querySelectorAll('#bg-picker button')) btn.classList.toggle('on', btn.dataset.bg === bg);
    save();
  });

  const post = (data) => $('#preview').contentWindow?.postMessage(data, '*');
  $('#test-buttons').addEventListener('click', (e) => {
    const kind = e.target.closest('button')?.dataset.test;
    if (kind) post({ type: 'ko-test', kind });
  });
  $('#clear-btn').addEventListener('click', () => post({ type: 'ko-clear' }));

  $('#copy-btn').addEventListener('click', async () => {
    const input = $('#obs-url');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    store.set('ko.copied', encoded);
    $('#changed').hidden = true;
    toast('OBS link copied. Paste it into your Browser source URL.');
  });

  // ---------- Start ----------

  KO.loadFeatures('../../features/')
    .catch((err) => toast(`Could not load features: ${err.message}`, true))
    .finally(() => {
      // A link opened as dashboard/index.html#c=... wins over what this browser remembered.
      const fromLink = new URLSearchParams(location.hash.slice(1)).get('c');
      config = KO.decodeConfig(fromLink || store.get('ko.config', ''));
      $('#channel-input').value = config.channel;
      for (const btn of document.querySelectorAll('#bg-picker button')) btn.classList.toggle('on', btn.dataset.bg === bg);
      save();
      renderSidebar();
      renderEditor();
    });
})();
