// ─────────────────────────────────────────────────────────────────────────────
// FEATURE TEMPLATE
//
// 1. Copy this whole folder and rename the copy (e.g. features/my-feature).
//    Folders starting with "_" are ignored, which is why this one never loads.
// 2. Edit the files. Delete overlay.js / overlay.css if you don't need them.
// 3. In the dashboard, click ↻ next to "Features". Your feature shows up with
//    a settings page generated from `settings` below.
//
// Full reference: FEATURES.md in the project folder.
// ─────────────────────────────────────────────────────────────────────────────

export default {
  name: 'My feature',
  description: 'One sentence shown at the top of the settings page.',
  order: 80, // position in the sidebar (lower = higher up)
  enabledByDefault: true,

  // Each entry becomes a control in the dashboard. Types:
  // text, textarea, number, range, toggle, color, select, list
  settings: [
    { key: 'greeting', type: 'text', label: 'Greeting', default: 'Welcome' },
    { key: 'color', type: 'color', label: 'Color', default: '#53fc18' },
    { key: 'words', type: 'list', label: 'Trigger words', help: 'One per line' },
  ],

  // Buttons on this feature's settings page.
  actions: {
    hello: {
      label: 'Say hello',
      run(payload, api) {
        api.sendMessage({ kind: 'event', user: { name: 'Overlay' }, text: '', meta: { icon: '👋', headline: api.settings().greeting } });
        return 'Sent!'; // shown as a toast in the dashboard
      },
    },
  },

  // Buttons on each message in the dashboard's Live chat panel.
  messageActions: {},

  // Runs when the feature is turned on (and at server start if it's on).
  start(api) {},

  // Runs when it's turned off or features are reloaded.
  stop(api) {},

  // Runs when the dashboard connects to a Kick channel.
  onChannel(channel, api) {},

  // Runs after this feature's settings change.
  onSettings(values, api) {},

  // Every chat message passes through here (in `order`). Change it and return
  // it, or return null to hide it from the overlay.
  onMessage(msg, api) {
    const words = api.settings().words.map((w) => w.toLowerCase());
    if (words.some((w) => msg.text.toLowerCase().includes(w))) msg.classes.push('my-feature-hit');
    return msg;
  },

  // Kick events: sub, resub, giftsub, host, kicks, reward, delete, ban,
  // unban, clear, pin, unpin, other.
  onKickEvent(evt, api) {},
};
