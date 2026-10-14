function rgba(hex, alpha) {
  let h = String(hex || '#000').replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16) || 0;
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export default {
  onSettings(s, ctx) {
    ctx.setVar('--alert-accent', s.accentColor);
    ctx.setVar('--alert-bg', rgba(s.bgColor, s.bgOpacity / 100));
    document.body.classList.toggle('alerts-shimmer', !!s.animate);
  },
  destroy() {
    document.body.classList.remove('alerts-shimmer');
  },
};
