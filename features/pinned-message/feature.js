// Mirrors Kick's pinned chat message as a banner on the overlay.
// Uses setClientData so a refreshed OBS source still shows the pin.

let timer;

export default {
  name: 'Pinned message',
  description: 'When you or a mod pins a message in Kick chat, show it as a banner on the overlay.',
  order: 70,
  settings: [
    { key: 'position', type: 'select', label: 'Position', default: 'top', options: [{ value: 'top', label: 'Top of overlay' }, { value: 'bottom', label: 'Bottom of overlay' }] },
    { key: 'label', type: 'text', label: 'Label', default: '📌 Pinned' },
    { key: 'accentColor', type: 'color', label: 'Accent color', default: '#ffc83d' },
  ],
  actions: {
    unpin: {
      label: 'Remove banner',
      run(_payload, api) {
        clearTimeout(timer);
        api.setClientData(null);
        return 'Pinned banner removed';
      },
    },
  },

  onKickEvent(evt, api) {
    if (evt.type === 'unpin') {
      clearTimeout(timer);
      api.setClientData(null);
    }
    if (evt.type !== 'pin' || !evt.message) return;
    clearTimeout(timer);
    api.setClientData({ message: evt.message, previewOnly: !!evt.previewOnly });
    // Kick's own pin expires after its duration; follow that.
    timer = setTimeout(() => api.setClientData(null), Math.min(evt.durationSec || 1200, 86400) * 1000);
  },

  stop() {
    clearTimeout(timer);
  },
};
