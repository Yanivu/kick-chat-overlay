(() => {
  let style = null;

  KO.register('custom-css', {
    name: 'Custom CSS',
    description: 'Write your own CSS for total control over the overlay. Useful classes: .msg, .name, .msg-text, .badge, .emote, .kind-event, .event-sub, .hl, .first-msg.',
    order: 100,
    enabledByDefault: false,
    settings: [
      {
        key: 'css',
        type: 'textarea',
        label: 'CSS',
        rows: 14,
        default: '/* Example: rounder bubbles with a green outline */\n.msg {\n  border-radius: 18px;\n  outline: 1px solid rgba(83, 252, 24, 0.4);\n}\n',
      },
    ],

    onSettings(s) {
      if (!style) document.head.append((style = document.createElement('style')));
      style.textContent = s.css || '';
    },

    stop() {
      style?.remove();
      style = null;
    },
  });
})();
