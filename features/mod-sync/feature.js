KO.register('mod-sync', {
  name: 'Mod sync',
  description: 'When your mods delete a message, ban/time out someone, or clear chat on Kick, the overlay follows along.',
  order: 50,
  settings: [
    { key: 'deleted', type: 'toggle', label: 'Remove deleted messages', default: true },
    { key: 'banned', type: 'toggle', label: 'Remove all messages from banned or timed-out users', default: true },
    { key: 'cleared', type: 'toggle', label: 'Clear the overlay when chat is cleared', default: true },
  ],

  onKickEvent(evt, api) {
    const s = api.settings();
    if (evt.type === 'delete' && s.deleted) api.deleteMessage(evt.messageId);
    else if (evt.type === 'ban' && s.banned) api.deleteUserMessages(evt.user);
    else if (evt.type === 'clear' && s.cleared) api.clearOverlay();
  },
});
