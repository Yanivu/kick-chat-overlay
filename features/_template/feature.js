// ─────────────────────────────────────────────────────────────────────────────
// FEATURE TEMPLATE
//
// 1. Copy this whole folder and rename the copy (e.g. features/my-feature).
// 2. Change 'my-feature' below to the folder name, and edit the rest.
// 3. Add the folder name to features/index.js.
// 4. Refresh the dashboard (F5). Your feature shows up with a settings page
//    generated from `settings` below.
//
// Folders starting with "_" are never loaded. Full reference: FEATURES.md.
// Everything runs inside the overlay page (and the dashboard preview).
// ─────────────────────────────────────────────────────────────────────────────

// Wrap in a function so your variables don't clash with other features.
(() => {
  KO.register('my-feature', {
    name: 'My feature',
    description: 'One sentence shown at the top of the settings page.',
    order: 80, // position in the sidebar and in the message pipeline (lower = earlier)
    enabledByDefault: true,
    css: true, // load overlay.css from this folder while the feature is on

    // Each entry becomes a control in the dashboard. Types:
    // text, textarea, number, range, toggle, color, select, list
    settings: [
      { key: 'color', type: 'color', label: 'Color', default: '#53fc18' },
      { key: 'words', type: 'list', label: 'Trigger words', help: 'One per line' },
    ],

    // Feature turned on (or overlay loaded). onSettings runs right after.
    start(api) {},

    // Feature turned off. Undo anything start/onSettings added to the page.
    stop(api) {},

    // Settings changed (and once after start).
    onSettings(values, api) {
      api.setVar('--my-feature-color', values.color);
    },

    // The overlay connected to a Kick channel.
    onChannel(channel, api) {},

    // Every chat message passes through here, in `order`. Change it and
    // return it, or return null to hide it.
    onMessage(msg, api) {
      const words = api.settings().words.map((w) => w.toLowerCase());
      if (words.some((w) => msg.text.toLowerCase().includes(w))) msg.classes.push('my-feature-hit');
      return msg;
    },

    // A message element is about to appear. Decorate it, or return false to skip it.
    onRender(msg, el, api) {},

    // Kick events: sub, resub, giftsub, host, kicks, reward, delete, ban,
    // unban, clear, pin, unpin, other.
    onKickEvent(evt, api) {},
  });
})();
