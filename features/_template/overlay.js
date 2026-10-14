// Runs inside the OBS overlay (a browser). Everything is optional.
// ctx: { id, settings, data, look, preview, stage, chat, render(msg), setVar(name, value) }

export default {
  // Once, when the overlay loads this feature.
  init(ctx) {},

  // Right after init, and whenever settings change in the dashboard.
  onSettings(settings, ctx) {
    ctx.setVar('--my-feature-color', settings.color);
  },

  // For each message element before it appears. Return false to skip it.
  onMessage(msg, el, ctx) {},

  // Custom events your feature.js sent with api.emit(type, data).
  onEvent(type, data, ctx) {},

  // State your feature.js set with api.setClientData(data).
  onData(data, ctx) {},

  // When the feature is turned off or reloaded. Undo anything init() did.
  destroy(ctx) {},
};
