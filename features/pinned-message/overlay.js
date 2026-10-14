function draw(ctx) {
  const data = ctx.data;
  ctx.stage.replaceChildren();
  if (!data?.message || (data.previewOnly && !ctx.preview)) return;
  const banner = document.createElement('div');
  banner.className = 'pinned';
  const label = document.createElement('div');
  label.className = 'pinned-label';
  label.textContent = ctx.settings.label;
  const msg = ctx.render(data.message);
  banner.append(label, msg);
  ctx.stage.append(banner);
}

export default {
  onSettings(s, ctx) {
    ctx.stage.dataset.position = s.position;
    ctx.setVar('--pin-accent', s.accentColor);
    draw(ctx);
  },
  onData(_data, ctx) {
    draw(ctx);
  },
};
