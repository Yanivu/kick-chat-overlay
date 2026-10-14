let timer;

function hide(ctx) {
  clearTimeout(timer);
  const card = ctx.stage.querySelector('.spotlight');
  if (!card) return;
  card.classList.add('out');
  setTimeout(() => card.remove(), 450);
}

export default {
  onSettings(s, ctx) {
    ctx.stage.dataset.position = s.position;
    ctx.setVar('--spot-accent', s.accentColor);
    ctx.setVar('--spot-scale', String(s.scale));
    const label = ctx.stage.querySelector('.spotlight-label');
    if (label) label.textContent = s.label;
  },

  onEvent(type, data, ctx) {
    if (type === 'hide') return hide(ctx);
    if (type !== 'show' || !data?.msg) return;
    ctx.stage.replaceChildren();
    clearTimeout(timer);
    const card = document.createElement('div');
    card.className = 'spotlight';
    const label = document.createElement('div');
    label.className = 'spotlight-label';
    label.textContent = ctx.settings.label;
    const body = ctx.render(data.msg);
    body.classList.remove('anim-in');
    card.append(label, body);
    ctx.stage.append(card);
    const seconds = Number(ctx.settings.duration) || 0;
    if (seconds > 0) timer = setTimeout(() => hide(ctx), seconds * 1000);
  },

  destroy() {
    clearTimeout(timer);
  },
};
