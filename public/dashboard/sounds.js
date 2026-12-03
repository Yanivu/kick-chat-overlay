// The dashboard's "Reward sounds" tab: one row per reward (name, sound, test).
// Rows are saved in the reward-sounds feature's `sounds` setting as
// "<reward title>\t<sound>" items; the title "*" is the sound for any other reward.
(() => {
  const KO = (globalThis.KO ??= {});

  const FALLBACK = '*';
  // Sent as the reward name when testing the "any other reward" sound.
  const FALLBACK_TEST_TITLE = 'Any other reward (test)';
  const BAD_SOUND = 'Use a file name like ding.wav, a full path like C:\\Sounds\\boom.mp3, or an https:// link.';
  const NO_ANSWER_MS = 15000;

  // Tabs and line breaks would break the saved format.
  const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();

  function button(className, text, label) {
    const b = KO.el('button', className, text);
    b.type = 'button';
    if (label) {
      b.setAttribute('aria-label', label);
      b.title = label;
    }
    return b;
  }

  function textInput(value, placeholder, label) {
    const input = KO.el('input');
    input.type = 'text';
    input.value = value;
    input.placeholder = placeholder;
    input.spellcheck = false;
    input.setAttribute('aria-label', label);
    return input;
  }

  /**
   * @param {object} feature  the registered reward-sounds feature
   * @param {object} values   its current settings values
   * @param {{ onChange(key, value), onTest(title) }} handlers
   * @returns {{ el: HTMLElement, showResult(report) }}
   */
  function buildSoundsEditor(feature, values, { onChange, onTest }) {
    const soundUrl = feature.def.soundUrl || (() => 'ok');
    const rows = []; // { el, title (input), sound (input), result, fallback }
    const waiting = new Map(); // test title -> { row, title, timer }

    const root = KO.el('div', 'sounds-editor');
    const group = KO.el('fieldset', 'group');
    group.append(KO.el('legend', null, 'Sounds'));
    const help = KO.el('p', 'sounds-help');
    help.append(
      "Type each reward's name exactly as it is on Kick, and the sound to play: a file name from the ",
      KO.el('code', null, 'features/reward-sounds/sounds'),
      ' folder (',
      KO.el('code', null, 'ding.wav'),
      ' is a sample), a full path like ',
      KO.el('code', null, 'C:\\Sounds\\boom.mp3'),
      ', or an https:// link. The file has to be on the PC that runs OBS.',
    );
    const list = KO.el('div', 'sound-rows');
    const head = KO.el('div', 'sound-row sound-head');
    head.append(KO.el('span', null, 'Reward name'), KO.el('span', null, 'Sound'));
    list.append(head);
    const addBtn = button('btn small', '+ Add sound');
    const anyBox = KO.el('div', 'sound-rows sound-any');
    group.append(help, list, addBtn, anyBox);

    function show(row, kind, text) {
      row.result.hidden = false;
      row.result.dataset.kind = kind;
      row.result.textContent = text;
    }

    function hide(row) {
      row.result.hidden = true;
      row.result.textContent = '';
      delete row.result.dataset.kind;
    }

    function save() {
      const items = [];
      for (const row of rows) {
        const sound = clean(row.sound.value);
        const title = row.fallback ? FALLBACK : clean(row.title.value);
        if (title && sound) items.push(`${title}\t${sound}`);
      }
      onChange('sounds', items);
    }

    function check(row) {
      const sound = clean(row.sound.value);
      if (sound && !soundUrl(sound)) show(row, 'warn', BAD_SOUND);
      else if (row.result.dataset.kind === 'warn') hide(row);
    }

    function waitForAnswer(w) {
      clearTimeout(w.timer);
      w.timer = setTimeout(() => {
        if (waiting.get(w.title) !== w) return;
        waiting.delete(w.title);
        show(w.row, 'error', 'No answer from the test player. Refresh this page (F5) and try again.');
      }, NO_ANSWER_MS);
    }

    function test(row) {
      const title = row.fallback ? FALLBACK_TEST_TITLE : clean(row.title.value);
      const sound = clean(row.sound.value);
      if (!title) return show(row, 'warn', "Type the reward's name first.");
      if (!sound) return show(row, 'warn', 'Type a sound first.');
      if (!soundUrl(sound)) return show(row, 'warn', BAD_SOUND);
      const old = waiting.get(title);
      if (old) clearTimeout(old.timer);
      const w = { row, title, timer: null };
      waiting.set(title, w);
      waitForAnswer(w);
      show(row, 'info', 'Starting…');
      onTest(title);
    }

    function makeRow(title, sound, fallback = false) {
      const el = KO.el('div', 'sound-row');
      const row = { el, title: null, sound: null, result: KO.el('div', 'sound-result'), fallback };
      row.result.hidden = true;
      if (fallback) {
        el.append(KO.el('span', 'sound-any-label', 'Any other reward'));
      } else {
        row.title = textInput(title, 'e.g. Hydrate!', 'Reward name');
        row.title.addEventListener('input', save);
        el.append(row.title);
      }
      row.sound = textInput(sound, fallback ? 'Empty = no sound' : 'ding.wav, C:\\Sounds\\boom.mp3 or https://…', fallback ? 'Sound for any other reward' : 'Sound');
      row.sound.addEventListener('input', () => {
        check(row);
        save();
      });
      const play = button('btn small', '▶', 'Test this sound');
      play.addEventListener('click', () => test(row));
      el.append(row.sound, play);
      if (fallback) {
        el.append(KO.el('span'));
      } else {
        const del = button('btn small ghost', '✕', 'Remove this sound');
        del.addEventListener('click', () => {
          rows.splice(rows.indexOf(row), 1);
          el.remove();
          save();
        });
        el.append(del);
      }
      el.append(row.result);
      check(row);
      return row;
    }

    function addRow(title = '', sound = '') {
      const row = makeRow(title, sound);
      rows.push(row);
      list.append(row.el);
      return row;
    }

    let anySound = '';
    for (const item of values.sounds || []) {
      const tab = item.indexOf('\t');
      if (tab < 0) continue;
      const title = item.slice(0, tab);
      const sound = item.slice(tab + 1);
      if (title === FALLBACK) anySound = sound;
      else addRow(title, sound);
    }
    if (!rows.length) addRow();
    addBtn.addEventListener('click', () => addRow().title.focus());

    const anyRow = makeRow('', anySound, true);
    rows.push(anyRow);
    anyBox.append(anyRow.el, KO.el('span', 'help', "Plays for rewards that aren't listed above. Leave it empty for no sound."));

    root.append(group);
    // Volume and the queue option are ordinary settings.
    root.append(KO.buildForm({ ...feature, settings: feature.settings.filter((f) => f.key !== 'sounds'), values }, onChange));

    /** A report from the test player (the overlay running in a hidden frame). */
    function showResult(report) {
      const w = waiting.get(report?.title);
      if (!w) return;
      clearTimeout(w.timer);
      switch (report.state) {
        case 'queued':
          show(w.row, 'info', 'Waiting for the sound before it to finish…');
          waitForAnswer(w);
          return;
        case 'playing':
          show(w.row, 'info', '▶ Playing…');
          return;
        case 'done':
          show(w.row, 'ok', '✓ Played');
          break;
        case 'nomatch':
          show(w.row, 'error', "No sound matched this reward's name.");
          break;
        default:
          show(w.row, 'error', `⚠ ${typeof report.message === 'string' ? report.message : 'The sound could not be played.'}`);
      }
      waiting.delete(w.title);
    }

    return { el: root, showResult };
  }

  Object.assign(KO, { buildSoundsEditor });
})();
