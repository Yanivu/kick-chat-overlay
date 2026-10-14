export default {
  onSettings(s, ctx) {
    ctx.setVar('--hl-color', s.highlightColor);
    ctx.setVar('--role-broadcaster', s.broadcasterColor);
    ctx.setVar('--role-moderator', s.moderatorColor);
    ctx.setVar('--role-vip', s.vipColor);
    ctx.setVar('--role-og', s.ogColor);
    ctx.setVar('--role-subscriber', s.subscriberColor);
  },

  onMessage(msg, el) {
    if (!msg.meta?.firstLabel) return;
    const tag = document.createElement('div');
    tag.className = 'first-tag';
    tag.textContent = msg.meta.firstLabel;
    el.prepend(tag);
  },
};
