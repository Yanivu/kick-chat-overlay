// Builds a settings form from a feature's `settings` schema.
// Field types: text, textarea, number, range, toggle, color, select, list.

(() => {
  const KO = (globalThis.KO ??= {});

  let uid = 0;

  function isVisible(field, values) {
    const c = field.showIf;
    if (!c || !c.key) return true;
    const v = values[c.key];
    if ('equals' in c) return Array.isArray(c.equals) ? c.equals.includes(v) : v === c.equals;
    if ('notEquals' in c) return Array.isArray(c.notEquals) ? !c.notEquals.includes(v) : v !== c.notEquals;
    return !!v;
  }

  function toPickerColor(v) {
    const h = String(v || '').replace('#', '');
    if (/^[0-9a-f]{3}$/i.test(h)) return `#${h.split('').map((c) => c + c).join('')}`;
    if (/^[0-9a-f]{6,8}$/i.test(h)) return `#${h.slice(0, 6)}`;
    return '#000000';
  }

  function labelFor(field, id) {
    const label = KO.el('label', null, field.label);
    label.htmlFor = id;
    return label;
  }

  function help(field) {
    return field.help ? KO.el('span', 'help', field.help) : null;
  }

  function renderField(field, value, set) {
    const id = `fld-${++uid}`;
    const wrap = KO.el('div', 'field');
    wrap.dataset.key = field.key;
    if (field.wide || field.type === 'textarea' || field.type === 'list') wrap.classList.add('wide');

    switch (field.type) {
      case 'toggle': {
        wrap.classList.add('inline');
        const text = KO.el('div', 'text');
        text.append(labelFor(field, id));
        const h = help(field);
        if (h) text.append(h);
        const sw = KO.el('span', 'switch');
        const input = KO.el('input');
        input.type = 'checkbox';
        input.id = id;
        input.checked = !!value;
        input.addEventListener('change', () => set(input.checked));
        sw.append(input, KO.el('span'));
        wrap.append(text, sw);
        return wrap;
      }
      case 'range': {
        const row = KO.el('div', 'range-row');
        const input = KO.el('input');
        input.type = 'range';
        input.id = id;
        input.min = field.min ?? 0;
        input.max = field.max ?? 100;
        input.step = field.step ?? 1;
        input.value = value;
        const show = (v) => (Number(v) === 0 && field.zeroLabel ? field.zeroLabel : `${v}${field.unit || ''}`);
        const out = KO.el('output', null, show(value));
        input.addEventListener('input', () => {
          out.textContent = show(input.value);
          set(Number(input.value));
        });
        row.append(input, out);
        wrap.append(labelFor(field, id), row);
        break;
      }
      case 'number': {
        const input = KO.el('input');
        input.type = 'number';
        input.id = id;
        if (field.min != null) input.min = field.min;
        if (field.max != null) input.max = field.max;
        input.step = field.step ?? 'any';
        input.value = value;
        input.addEventListener('input', () => { if (input.value !== '') set(Number(input.value)); });
        wrap.append(labelFor(field, id), input);
        break;
      }
      case 'color': {
        const row = KO.el('div', 'color-row');
        const picker = KO.el('input');
        picker.type = 'color';
        picker.id = id;
        picker.value = toPickerColor(value);
        const text = KO.el('input');
        text.type = 'text';
        text.value = value;
        text.spellcheck = false;
        text.setAttribute('aria-label', `${field.label} (hex)`);
        picker.addEventListener('input', () => { text.value = picker.value; set(picker.value); });
        text.addEventListener('input', () => {
          if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(text.value.trim())) {
            picker.value = toPickerColor(text.value.trim());
            set(text.value.trim());
          }
        });
        row.append(picker, text);
        wrap.append(labelFor(field, id), row);
        break;
      }
      case 'select': {
        const select = KO.el('select');
        select.id = id;
        for (const o of field.options || []) {
          const opt = KO.el('option', null, typeof o === 'object' ? o.label ?? o.value : o);
          opt.value = typeof o === 'object' ? o.value : o;
          select.append(opt);
        }
        select.value = value;
        select.addEventListener('change', () => set(select.value));
        wrap.append(labelFor(field, id), select);
        break;
      }
      case 'list': {
        const ta = KO.el('textarea');
        ta.id = id;
        ta.rows = field.rows ?? 4;
        ta.placeholder = field.placeholder ?? 'One per line';
        ta.value = (value || []).join('\n');
        ta.spellcheck = false;
        ta.addEventListener('input', () => set(ta.value.split('\n').map((s) => s.trim()).filter(Boolean)));
        wrap.append(labelFor(field, id), ta);
        break;
      }
      case 'textarea': {
        const ta = KO.el('textarea');
        ta.id = id;
        ta.rows = field.rows ?? 6;
        ta.placeholder = field.placeholder ?? '';
        ta.value = value ?? '';
        ta.spellcheck = false;
        ta.addEventListener('input', () => set(ta.value));
        wrap.append(labelFor(field, id), ta);
        break;
      }
      default: {
        const input = KO.el('input');
        input.type = 'text';
        input.id = id;
        input.placeholder = field.placeholder ?? '';
        input.value = value ?? '';
        input.addEventListener('input', () => set(input.value));
        wrap.append(labelFor(field, id), input);
      }
    }
    const h = help(field);
    if (h) wrap.append(h);
    return wrap;
  }

  /**
   * @param {object} feature  a registered feature plus its current values
   * @param {(key: string, value: any) => void} onChange
   */
  function buildForm(feature, onChange) {
    const values = { ...feature.values };
    const form = KO.el('form', 'settings-form');
    form.addEventListener('submit', (e) => e.preventDefault());
    const groups = new Map();
    const rendered = [];

    for (const field of feature.settings) {
      const name = field.group || '';
      let group = groups.get(name);
      if (!group) {
        const fs = KO.el('fieldset', 'group');
        if (name) fs.append(KO.el('legend', null, name));
        const grid = KO.el('div', 'fields');
        fs.append(grid);
        form.append(fs);
        group = { fs, grid, fields: [] };
        groups.set(name, group);
      }
      const node = renderField(field, values[field.key], (v) => {
        values[field.key] = v;
        refresh();
        onChange(field.key, v);
      });
      group.grid.append(node);
      group.fields.push(node);
      rendered.push({ field, node });
    }

    function refresh() {
      for (const { field, node } of rendered) node.hidden = !isVisible(field, values);
      for (const g of groups.values()) g.fs.hidden = g.fields.every((n) => n.hidden);
    }
    refresh();
    return form;
  }

  Object.assign(KO, { buildForm });
})();
