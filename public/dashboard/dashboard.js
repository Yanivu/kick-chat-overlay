// Dashboard: edit settings, watch the live preview, copy the OBS links.
// Settings are encoded into the overlay links; the last state is also kept in
// this browser so the dashboard reopens where you left off.
//
// Two tabs, one per OBS Browser source: "Chat overlay" (every feature except
// those with ownSource) and "Reward sounds" (the reward-sounds feature, whose
// link adds &only=reward-sounds).
(() => {
  const KO = globalThis.KO;
  const $ = (sel) => document.querySelector(sel);
  const OVERLAY_URL = new URL('../overlay/index.html', location.href).href;
  const SLUG_RE = /^[a-zA-Z0-9_-]{1,40}$/;
  const SOUNDS = 'reward-sounds';

  const store = {
    get(key, fallback) { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
    remove(key) { try { localStorage.removeItem(key); } catch { /* private mode */ } },
  };

  // On the website (GitHub Pages) sounds are uploaded to the streamer's repository
  // through GitHub (github.js). Opened from disk, they go in the sounds folder instead.
  const onWebsite = /^https?:$/.test(location.protocol) && !!KO.github;
  const gh = {
    repo: () => store.get('ko.ghRepo', '') || KO.github?.repoFromLocation(location.href) || '',
    token: () => store.get('ko.ghToken', ''),
  };

  let config = { channel: '', features: {} };
  let selected = store.get('ko.selected', 'appearance');
  let bg = store.get('ko.bg', 'checker');
  let tab = store.get('ko.tab', 'chat') === 'sounds' ? 'sounds' : 'chat';
  const links = { chat: '', sounds: '' }; // encoded settings of each link

  // The Reward sounds tab tests sounds in a hidden copy of the sound overlay.
  let soundsEditor = null;
  let noChannel = null; // the tab's "no channel set" warning
  let relayNotice = null; // what auto-filling the relay found
  let relayLookup = false; // looked for the relay this page load
  let soundFrame = null;
  let soundFrameReady = false;
  const pendingTests = [];

  const featureById = (id) => KO.features.find((f) => f.id === id);
  const chatFeatures = () => KO.features.filter((f) => !f.ownSource);
  const soundFeature = () => {
    const f = featureById(SOUNDS);
    return f && !f.error ? f : null;
  };
  const chatLink = () => `${OVERLAY_URL}#c=${links.chat}`;
  const soundLink = () => `${OVERLAY_URL}#c=${links.sounds}&only=${SOUNDS}`;

  let toastTimer;
  function toast(text, isError = false) {
    const t = $('#toast');
    t.textContent = text;
    t.classList.toggle('error', isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 6000 : 2500);
  }

  /** The test player: the sound overlay with sounds on, no Kick connection, in preview mode. */
  function testPlayerUrl(f) {
    const entry = { ...(config.features[f.id] || {}), enabled: true };
    return `${OVERLAY_URL}#c=${KO.encodeConfig({ channel: '', features: { [f.id]: entry } }, [f])}&only=${f.id}&p=dark`;
  }

  /** Re-encode settings and push them to the previews, link boxes and storage. */
  function save() {
    store.set('ko.config', KO.encodeConfig(config, KO.features));
    links.chat = KO.encodeConfig(config, chatFeatures());
    $('#preview').src = `${OVERLAY_URL}#c=${links.chat}&p=${encodeURIComponent(bg)}`;
    $('#obs-url').value = chatLink();
    const f = soundFeature();
    if (f) {
      links.sounds = KO.encodeConfig(config, [f]);
      $('#sound-url').value = soundLink();
      if (soundFrame) soundFrame.src = testPlayerUrl(f);
    }
    renderChanged();
    renderNoChannel();
  }

  /** A relay (Kick's official API) set on the Reward sounds tab: the sound link then needs no channel. */
  function hasRelay() {
    const f = soundFeature();
    return !!f && !!f.def.relayUrl?.(KO.featureState(f, config).values.relay);
  }

  // The sound link listens to the channel saved in it: without one (and no relay) it never hears a redemption.
  function renderNoChannel() {
    if (noChannel) noChannel.hidden = !!config.channel || hasRelay();
  }

  const entry = (f) => (config.features[f.id] ??= { values: {} });

  // ---------- "Settings changed" notice ----------

  function changedLine(id) {
    const line = KO.el('div');
    const sounds = id === 'sounds';
    if (tab === id) {
      line.append(
        sounds ? 'Sound settings changed. Click ' : 'Settings changed. Click ',
        KO.el('b', null, sounds ? 'Copy sound link' : 'Copy OBS link'),
        sounds ? ' and paste it over the old link in your Reward sounds browser source.' : ' and paste it over the old link in your OBS browser source.',
      );
    } else {
      const open = KO.el('button', 'linkish', sounds ? 'Reward sounds' : 'Chat overlay');
      open.type = 'button';
      open.addEventListener('click', () => showTab(id));
      line.append(open, ' settings changed too: open that tab, copy its link again and paste it over the old one in OBS.');
    }
    return line;
  }

  function renderChanged() {
    const chatStale = links.chat !== store.get('ko.copied', null);
    // Only once the sound link was copied: people who don't use sounds never see this.
    const copiedSounds = store.get(`ko.copied.${SOUNDS}`, null);
    const soundsStale = !!soundFeature() && copiedSounds !== null && links.sounds !== copiedSounds;
    $('.tab[data-tab="chat"] .stale-dot').hidden = !chatStale;
    $('.tab[data-tab="sounds"] .stale-dot').hidden = !soundsStale;
    const box = $('#changed');
    box.replaceChildren();
    if (chatStale) box.append(changedLine('chat'));
    if (soundsStale) box.append(changedLine('sounds'));
    box.hidden = !box.childElementCount;
  }

  // ---------- Tabs ----------

  function showTab(id) {
    tab = id === 'sounds' ? 'sounds' : 'chat';
    store.set('ko.tab', tab);
    $('#tab-chat').hidden = tab !== 'chat';
    $('#tab-sounds').hidden = tab !== 'sounds';
    for (const b of document.querySelectorAll('.tab')) {
      const on = b.dataset.tab === tab;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
    }
    $('#copy-btn').textContent = tab === 'sounds' ? 'Copy sound link' : 'Copy OBS link';
    if (tab === 'sounds') {
      if (!soundsEditor) renderSoundsTab();
      startTestPlayer();
    }
    renderChanged();
  }

  $('.tabs').addEventListener('click', (e) => {
    const id = e.target.closest('.tab')?.dataset.tab;
    if (id) showTab(id);
  });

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
    if (e.source === $('#preview').contentWindow) {
      if (e.data?.type !== 'ko-status') return;
      $('#status').dataset.state = e.data.status.state;
      $('.status-text').textContent = e.data.status.message;
      return;
    }
    if (!soundFrame || e.source !== soundFrame.contentWindow) return;
    // The player reports its (idle) connection state once its features are running.
    if (e.data?.type === 'ko-status' && !soundFrameReady) {
      soundFrameReady = true;
      for (const msg of pendingTests.splice(0)) soundFrame.contentWindow.postMessage(msg, '*');
    }
    if (e.data?.type === 'ko-report' && e.data.feature === SOUNDS) soundsEditor?.showResult(e.data.data);
  });

  // ---------- Chat tab: sidebar ----------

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
    for (const f of chatFeatures()) {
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

  // ---------- Editors ----------

  function editorHead(f, enabled, onToggle) {
    const head = KO.el('div', 'editor-head');
    const titles = KO.el('div');
    titles.style.flex = '1';
    titles.append(KO.el('h1', null, f.name));
    if (f.description) titles.append(KO.el('p', null, f.description));
    head.append(titles);
    if (!f.core && !f.error) {
      const { sw, input } = switchEl(enabled, `Turn ${f.name} on or off`, false);
      input.addEventListener('change', () => onToggle(input.checked));
      head.append(sw);
    }
    return head;
  }

  function errorNotice(f) {
    const n = KO.el('div', 'notice error');
    n.append(KO.el('b', null, 'This feature failed to load. '), document.createTextNode('Fix its feature.js, then refresh this page (F5).'));
    n.append(KO.el('pre', null, f.error));
    return n;
  }

  function resetFoot(f, rerender) {
    const foot = KO.el('div', 'editor-foot');
    const reset = KO.el('button', 'btn small ghost', 'Reset to defaults');
    reset.type = 'button';
    reset.addEventListener('click', () => {
      if (!confirm(`Reset all "${f.name}" settings to their defaults?`)) return;
      entry(f).values = {};
      save();
      rerender();
    });
    foot.append(reset);
    return foot;
  }

  function renderEditor() {
    const box = $('#editor');
    const features = chatFeatures();
    const f = features.find((x) => x.id === selected) || features[0];
    box.replaceChildren();
    if (!f) {
      box.append(KO.el('p', 'muted', 'No features found. Check features/index.js.'));
      return;
    }
    selected = f.id;
    const { enabled, values } = f.error ? { enabled: false, values: {} } : KO.featureState(f, config);

    box.append(editorHead(f, enabled, (on) => setEnabled(f, on)));
    if (f.error) {
      box.append(errorNotice(f));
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
    box.append(resetFoot(f, renderEditor));
  }

  // Built once (switching tabs keeps half-typed rows); rebuilt only on reset.
  function renderSoundsTab() {
    const box = $('#sounds-editor');
    box.replaceChildren();
    soundsEditor = null;
    noChannel = null;
    relayNotice = null;
    const f = featureById(SOUNDS);
    if (!f) {
      box.append(KO.el('p', 'muted', `The ${SOUNDS} feature is missing. Check features/index.js.`));
      return;
    }
    const { enabled, values } = f.error ? { enabled: false, values: {} } : KO.featureState(f, config);
    const off = KO.el('div', 'notice', "Reward sounds are off, so OBS won't play them. Turn them on with the switch. (▶ still works here, so you can try them first.)");
    off.hidden = enabled;
    box.append(editorHead(f, enabled, (on) => {
      entry(f).enabled = on;
      off.hidden = on;
      save();
    }));
    if (f.error) {
      box.append(errorNotice(f));
      return;
    }
    soundsEditor = KO.buildSoundsEditor(f, values, {
      onChange: (key, value) => {
        entry(f).values[key] = value;
        save();
      },
      onTest: (title) => {
        const msg = { type: 'ko-test', kind: 'reward', title };
        if (soundFrameReady) soundFrame.contentWindow.postMessage(msg, '*');
        else pendingTests.push(msg);
      },
      onUpload: onWebsite ? uploadSoundFile : null,
    });
    noChannel = KO.el('div', 'notice warn');
    const focusChannel = KO.el('button', 'linkish', 'Type your channel');
    focusChannel.type = 'button';
    focusChannel.addEventListener('click', () => $('#channel-input').focus());
    noChannel.append(
      KO.el('b', null, 'No channel set. '),
      "The sound link can't hear any redemptions without your Kick channel. ",
      focusChannel,
      ' in the box at the top and click ',
      KO.el('b', null, 'Set channel'),
      ', then copy the sound link.',
    );
    const check = KO.el('div', 'relay-check');
    const checkBtn = KO.el('button', 'btn small', 'Check relay');
    checkBtn.type = 'button';
    const checkOut = KO.el('p', 'small gh-state');
    checkOut.setAttribute('aria-live', 'polite');
    checkBtn.addEventListener('click', () => checkRelay(f, checkOut));
    check.append(checkBtn, checkOut);
    relayNotice = KO.el('div', 'notice');
    relayNotice.hidden = true;
    box.append(noChannel, relayNotice, off, soundsEditor.el, check, resetFoot(f, renderSoundsTab));
    renderNoChannel();
    refreshSoundNames();
    autoFillRelay(f);
  }

  // ---------- Kick's official API: the relay ----------

  function setCheck(out, kind, ...parts) {
    out.dataset.kind = kind;
    out.replaceChildren(...parts);
  }

  function relayLink(base) {
    const a = KO.el('a', null, base);
    a.href = base;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  function showRelayNotice(kind, ...parts) {
    if (!relayNotice) return;
    relayNotice.className = kind === 'warn' ? 'notice warn' : 'notice';
    relayNotice.replaceChildren(...parts);
    relayNotice.hidden = false;
  }

  /**
   * On the website: the "Deploy worker" workflow records the relay's address on
   * GitHub, so fill it in by itself, but only once the relay hears Kick (with a
   * relay set, the live feed is ignored, so a relay that isn't logged in would
   * mean no sounds). Once per address: if you clear it, it stays cleared.
   */
  async function autoFillRelay(f) {
    if (relayLookup || !onWebsite || !gh.repo()) return;
    relayLookup = true;
    const relayValue = () => KO.featureState(f, config).values.relay.trim();
    if (relayValue()) return;
    let url;
    try {
      url = await KO.github.findRelay({ repo: gh.repo() });
    } catch {
      return; // best effort: pasting the address still works
    }
    if (!url || store.get('ko.relayOffered', '') === url) return;
    const s = await relayStatus(url);
    if (!s) return;
    if (!s.ready || !s.channel) {
      showRelayNotice('warn', 'Found your Kick API relay at ', relayLink(url), ", but it isn't logged in to Kick yet. Open it, click \"Log in with Kick\", then reload this page.");
      return;
    }
    if (relayValue()) return; // typed in the meantime
    entry(f).values.relay = url;
    store.set('ko.relayOffered', url);
    const input = $('#sounds-editor .field[data-key="relay"] input');
    if (input) input.value = url;
    save();
    showRelayNotice('ok', KO.el('b', null, '✓ Found your Kick API relay '), `(it gets rewards from ${s.channel}) and filled it in. Copy the sound link again and paste it over the old one in OBS.`);
  }

  /** The relay's /status (any page may read it), or null if it can't be reached. */
  async function relayStatus(base) {
    try {
      const res = await fetch(`${base}/status`, { cache: 'no-store' });
      const s = res.ok ? await res.json() : null;
      return s && typeof s === 'object' ? s : null;
    } catch {
      return null;
    }
  }

  /** Asks the relay how it's doing. */
  async function checkRelay(f, out) {
    const typed = KO.featureState(f, config).values.relay.trim();
    if (!typed) return setCheck(out, 'warn', 'Type your relay\'s address in "Kick API relay" first.');
    if (!f.def.relayUrl(typed)) return setCheck(out, 'error', "⚠ That isn't a relay address. It should look like https://kick-reward-relay.you.workers.dev");
    const base = new URL(typed).origin;
    setCheck(out, 'info', 'Checking…');
    const s = await relayStatus(base);
    if (!s) return setCheck(out, 'error', `⚠ Couldn't reach the relay at ${base}. Check the address, and that the "Deploy worker" workflow on GitHub finished.`);
    if (!s.ready) return setCheck(out, 'warn', "The relay is running, but its Kick keys are missing. Open ", relayLink(base), ' to see what to add.');
    if (!s.channel) return setCheck(out, 'warn', 'The relay is running, but not logged in to Kick yet. Open ', relayLink(base), ' and click "Log in with Kick".');
    const n = Number(s.listeners) || 0;
    setCheck(out, 'ok', `✓ The relay gets reward redemptions from ${s.channel}. Sound sources listening: ${n}.${n ? '' : ' Copy the sound link and paste it into OBS to connect one.'}`);
  }

  // ---------- Uploading sounds to the website ----------

  function setGhState(kind, text) {
    const p = $('#gh-state');
    p.dataset.kind = kind;
    p.textContent = text;
  }

  function showGhState() {
    if (gh.token()) setGhState('ok', `✓ Key saved. Uploads go to ${gh.repo() || '(type the repository above)'}.`);
    else setGhState('info', 'No key saved yet.');
  }

  /** Sounds already on the website, as suggestions in the sound boxes. */
  async function refreshSoundNames() {
    if (!onWebsite || !soundsEditor || !gh.repo()) return;
    try {
      const list = await KO.github.listSounds({ token: gh.token(), repo: gh.repo() });
      soundsEditor.setSoundNames(list.map((s) => s.name));
    } catch {
      // Only suggestions; uploading reports its own errors.
    }
  }

  async function uploadSoundFile(file, ui) {
    if (!gh.token()) {
      ui.status('warn', 'Set up uploading first: paste a GitHub key under "Upload to your website" (on the right).');
      $('#gh-token').focus();
      return;
    }
    ui.status('info', `Uploading ${file.name}…`);
    try {
      const done = await KO.github.uploadSound({
        token: gh.token(),
        repo: gh.repo(),
        file,
        confirmReplace: async (name) => confirm(`A sound called "${name}" is already on your website. Replace it?`),
      });
      if (!done) return ui.status('info', 'Not uploaded: the sound on your website was kept.');
      ui.done(done.name);
      refreshSoundNames();
      ui.status('info', `Uploaded ${done.name}. Your website is publishing it, usually within a minute…`);
      const url = new URL(`../../${KO.github.SOUNDS_DIR}/${encodeURIComponent(done.name)}`, location.href).href;
      if (await KO.github.waitUntilOnline(url)) ui.status('ok', `✓ ${done.name} is on your website. Press ▶ to test it.`);
      else ui.status('warn', `${done.name} was uploaded, but your website hasn't shown it yet. Check that GitHub Pages is on (repository Settings → Pages), then press ▶ in a minute.`);
    } catch (err) {
      ui.status('error', `⚠ ${err.message}`);
    }
  }

  function setupUploadPanel() {
    // On the website the README reads better on GitHub than as a raw file.
    const repo = KO.github?.repoFromLocation(location.href);
    if (onWebsite && repo) $('#api-guide').href = `https://github.com/${repo}#reward-sounds-through-kicks-official-api`;
    if (!onWebsite) return;
    $('#upload-panel').hidden = false;
    $('#gh-repo').value = gh.repo();
    showGhState();
    $('#gh-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const repo = $('#gh-repo').value.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$|\/+$/g, '');
      const token = $('#gh-token').value.trim() || gh.token();
      $('#gh-repo').value = repo;
      setGhState('info', 'Checking the key…');
      try {
        const { name } = await KO.github.checkAccess({ token, repo });
        store.set('ko.ghRepo', repo);
        store.set('ko.ghToken', token);
        $('#gh-token').value = '';
        setGhState('ok', `✓ The key works. Uploads go to ${name}.`);
        refreshSoundNames();
      } catch (err) {
        setGhState('error', `⚠ ${err.message}`);
      }
    });
    $('#gh-forget').addEventListener('click', () => {
      store.remove('ko.ghToken');
      $('#gh-token').value = '';
      setGhState('info', 'Key removed from this browser. You can also delete it on GitHub (Settings → Developer settings → Personal access tokens).');
    });
  }

  function startTestPlayer() {
    const f = soundFeature();
    if (soundFrame || !f) return;
    soundFrame = KO.el('iframe');
    soundFrame.title = 'Reward sounds test player';
    soundFrame.hidden = true;
    // Lets the frame play sound after a click on this page. It has to be "*":
    // plain "autoplay" only covers the frame's own origin, and a page opened
    // from disk has no origin that can match, so Chrome would block the sound.
    soundFrame.setAttribute('allow', 'autoplay *');
    soundFrame.src = testPlayerUrl(f);
    document.body.append(soundFrame);
  }

  // ---------- Preview, tests, OBS links ----------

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
    const sounds = tab === 'sounds';
    if (sounds && !soundFeature()) return toast('Reward sounds failed to load, so there is no link to copy. Refresh this page (F5).', true);
    if (sounds && !config.channel && !hasRelay()) {
      $('#channel-input').focus();
      return toast("Set your Kick channel first (top left), then copy the sound link. Without it, OBS can't hear redemptions.", true);
    }
    const input = sounds ? $('#sound-url') : $('#obs-url');
    try {
      await navigator.clipboard.writeText(input.value);
    } catch {
      input.select();
      document.execCommand('copy');
    }
    if (sounds) store.set(`ko.copied.${SOUNDS}`, links.sounds);
    else store.set('ko.copied', links.chat);
    renderChanged();
    toast(sounds ? 'Sound link copied. Paste it into your Reward sounds Browser source URL.' : 'OBS link copied. Paste it into your Browser source URL.');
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
      setupUploadPanel();
      showTab(tab);
    });
})();
