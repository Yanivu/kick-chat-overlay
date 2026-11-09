// Turns Kick events (subs, gifts, raids, Kicks, rewards) into highlighted
// rows in the chat overlay.
(() => {
  const TYPES = {
    sub: { toggle: 'subs', icon: '⭐', headline: (e) => (e.months > 1 ? `subscribed for ${e.months} months!` : 'just subscribed!') },
    resub: { toggle: 'subs', icon: '⭐', headline: (e) => `resubscribed for ${e.months} months!` },
    giftsub: { toggle: 'gifts', icon: '🎁', headline: (e) => `gifted ${e.count} sub${e.count === 1 ? '' : 's'}!` },
    host: { toggle: 'raids', icon: '🚀', headline: (e) => `is raiding with ${e.viewers} viewer${e.viewers === 1 ? '' : 's'}!` },
    kicks: { toggle: 'kicks', icon: '💚', headline: (e) => `sent ${e.amount.toLocaleString('en-US')} Kicks${e.giftName ? ` (${e.giftName})` : ''}!` },
    reward: { toggle: 'rewards', icon: '🏆', headline: (e) => `redeemed ${e.title}` },
  };

  // Your own wording (e.g. Hebrew): {months}, {count}, ... become the event's values.
  const fill = (template, evt) => template.replace(/\{(\w+)\}/g, (m, k) =>
    (typeof evt[k] === 'number' ? evt[k].toLocaleString('en-US') : typeof evt[k] === 'string' ? evt[k] : m));

  function rgba(hex, alpha) {
    let h = String(hex || '#000').replace('#', '');
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16) || 0;
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  KO.register('chat-alerts', {
    name: 'Chat alerts',
    description: 'Shows subs, gifted subs, raids, Kicks and channel point rewards as highlighted rows in chat.',
    order: 40,
    css: true,
    settings: [
      { group: 'Show', key: 'subs', type: 'toggle', label: 'Subscriptions & resubs', default: true },
      { group: 'Show', key: 'gifts', type: 'toggle', label: 'Gifted subs', default: true },
      { group: 'Show', key: 'raids', type: 'toggle', label: 'Raids / hosts', default: true },
      { group: 'Show', key: 'kicks', type: 'toggle', label: 'Kicks', default: true },
      { group: 'Show', key: 'minKicks', type: 'number', label: 'Minimum Kicks to show', min: 0, default: 0, showIf: { key: 'kicks' } },
      { group: 'Show', key: 'rewards', type: 'toggle', label: 'Channel point rewards', default: true },
      { group: 'Look', key: 'accentColor', type: 'color', label: 'Accent color', default: '#53fc18' },
      { group: 'Look', key: 'bgColor', type: 'color', label: 'Background', default: '#0b2a00' },
      { group: 'Look', key: 'bgOpacity', type: 'range', label: 'Background opacity', min: 0, max: 100, unit: '%', default: 80 },
      { group: 'Look', key: 'animate', type: 'toggle', label: 'Shimmer effect', default: true },
      { group: 'Wording', key: 'subText', type: 'text', label: 'New sub', placeholder: 'just subscribed!', help: 'Write these in any language. Leave a box empty for the English text. {months}, {count}, {viewers}, {amount}, {giftName} and {title} are replaced with the real values.' },
      { group: 'Wording', key: 'resubText', type: 'text', label: 'Resub', placeholder: 'resubscribed for {months} months!' },
      { group: 'Wording', key: 'giftsubText', type: 'text', label: 'Gifted subs', placeholder: 'gifted {count} subs!' },
      { group: 'Wording', key: 'hostText', type: 'text', label: 'Raid', placeholder: 'is raiding with {viewers} viewers!' },
      { group: 'Wording', key: 'kicksText', type: 'text', label: 'Kicks', placeholder: 'sent {amount} Kicks!' },
      { group: 'Wording', key: 'rewardText', type: 'text', label: 'Reward', placeholder: 'redeemed {title}' },
    ],

    onSettings(s, api) {
      api.setVar('--alert-accent', s.accentColor);
      api.setVar('--alert-bg', rgba(s.bgColor, s.bgOpacity / 100));
      document.body.classList.toggle('alerts-shimmer', !!s.animate);
    },

    stop() {
      document.body.classList.remove('alerts-shimmer');
    },

    onKickEvent(evt, api) {
      const type = TYPES[evt.type];
      if (!type) return;
      const s = api.settings();
      if (!s[type.toggle]) return;
      if (evt.type === 'kicks' && evt.amount < s.minKicks) return;
      const custom = s[`${evt.type}Text`].trim();
      api.sendMessage({
        kind: 'event',
        event: evt.type,
        user: evt.user,
        text: evt.text || '',
        meta: { icon: type.icon, headline: custom ? fill(custom, evt) : type.headline(evt) },
      });
    },
  });
})();
