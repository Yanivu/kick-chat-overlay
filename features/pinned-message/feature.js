// Mirrors Kick's pinned chat message as a banner on the overlay.
(() => {
  let timer;

  function draw(api, message) {
    clearTimeout(timer);
    api.stage.replaceChildren();
    if (!message) return;
    const banner = document.createElement('div');
    banner.className = 'pinned';
    const label = document.createElement('div');
    label.className = 'pinned-label';
    label.textContent = api.settings().label;
    banner.append(label, api.render(message));
    api.stage.append(banner);
  }

  KO.register('pinned-message', {
    name: 'Pinned message',
    description: 'When you or a mod pins a message in Kick chat, show it as a banner on the overlay.',
    order: 70,
    css: true,
    settings: [
      { key: 'position', type: 'select', label: 'Position', default: 'top', options: [{ value: 'top', label: 'Top of overlay' }, { value: 'bottom', label: 'Bottom of overlay' }] },
      { key: 'label', type: 'text', label: 'Label', default: '📌 Pinned' },
      { key: 'accentColor', type: 'color', label: 'Accent color', default: '#ffc83d' },
    ],

    onSettings(s, api) {
      api.stage.dataset.position = s.position;
      api.setVar('--pin-accent', s.accentColor);
      const label = api.stage.querySelector('.pinned-label');
      if (label) label.textContent = s.label;
    },

    onKickEvent(evt, api) {
      if (evt.type === 'unpin') draw(api, null);
      if (evt.type !== 'pin' || !evt.message) return;
      draw(api, evt.message);
      // Kick's own pin expires after its duration; follow that.
      timer = setTimeout(() => draw(api, null), Math.min(evt.durationSec || 1200, 86400) * 1000);
    },

    stop() {
      clearTimeout(timer);
    },
  });
})();
