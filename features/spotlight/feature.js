// Adds a "Spotlight" button to every message in the dashboard's live chat.
// Clicking it shows that message big on stream; overlay.js draws the card.

export default {
  name: 'Spotlight',
  description: 'Feature any chat message on stream: hover a message in the Live chat panel and click ★ Spotlight.',
  order: 60,
  settings: [
    { key: 'position', type: 'select', label: 'Position', default: 'top', options: [
      { value: 'top', label: 'Top' }, { value: 'middle', label: 'Middle' }, { value: 'bottom', label: 'Bottom' },
    ] },
    { key: 'duration', type: 'range', label: 'Show for', min: 0, max: 120, step: 5, unit: 's', zeroLabel: 'Until hidden', default: 15, help: 'Slide to 0 to keep it up until you click "Hide spotlight".' },
    { key: 'scale', type: 'range', label: 'Size', min: 1, max: 2.5, step: 0.1, unit: '×', default: 1.4 },
    { key: 'accentColor', type: 'color', label: 'Accent color', default: '#53fc18' },
    { key: 'label', type: 'text', label: 'Label', default: 'Chat spotlight' },
  ],
  messageActions: {
    show: {
      label: '★ Spotlight',
      description: 'Show this message big on stream',
      run(msg, api) {
        api.emit('show', { msg });
        return `Spotlighting ${msg.user?.name || 'message'}`;
      },
    },
  },
  actions: {
    hide: {
      label: 'Hide spotlight',
      run(_payload, api) {
        api.emit('hide');
        return 'Spotlight hidden';
      },
    },
  },
};
