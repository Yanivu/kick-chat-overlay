// Wrapped in its own scope: features are plain scripts sharing one page.
(() => {
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const lowerSet = (list) => new Set((list || []).map((s) => s.trim().replace(/^@/, '').toLowerCase()).filter(Boolean));

  let cache = { key: '', re: null };
  function blockedRegex(words) {
    const key = words.join('\n');
    if (cache.key !== key) {
      const alts = words.map((w) => escapeRe(w.trim())).filter(Boolean);
      // Whole words only, so "ass" doesn't censor "class".
      cache = { key, re: alts.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts.join('|')})(?![\\p{L}\\p{N}])`, 'giu') : null };
    }
    return cache.re;
  }

  KO.register('filters', {
    name: 'Filters',
    description: 'Keep bots, commands, links and unwanted words off your overlay.',
    order: 10,
    settings: [
      { group: 'Commands & bots', key: 'hideCommands', type: 'toggle', label: 'Hide chat commands', default: true },
      { group: 'Commands & bots', key: 'commandPrefixes', type: 'text', label: 'Command prefixes', default: '!', help: 'Messages starting with any of these characters are hidden.', showIf: { key: 'hideCommands' } },
      { group: 'Commands & bots', key: 'bots', type: 'list', label: 'Bot accounts to hide', default: ['BotRix', 'KickBot', 'Fossabot', 'Nightbot', 'StreamElements', 'Sery_Bot', 'BotKick'] },
      { group: 'Commands & bots', key: 'hiddenUsers', type: 'list', label: 'Other users to hide', placeholder: 'One username per line' },

      { group: 'Words & links', key: 'blockedWords', type: 'list', label: 'Blocked words', placeholder: 'One word or phrase per line' },
      { group: 'Words & links', key: 'blockedAction', type: 'select', label: 'When a blocked word is used', default: 'censor', options: [{ value: 'censor', label: 'Replace it with ***' }, { value: 'hide', label: 'Hide the whole message' }] },
      { group: 'Words & links', key: 'hideLinks', type: 'toggle', label: 'Hide messages with links', default: false },
      { group: 'Words & links', key: 'maxLength', type: 'range', label: 'Hide messages longer than', min: 0, max: 500, step: 10, unit: ' chars', zeroLabel: 'No limit', default: 0, help: 'Useful against copy-paste spam.' },
    ],

    onMessage(msg, api) {
      const s = api.settings();
      const user = (msg.user?.name || '').toLowerCase();

      if (msg.kind === 'chat') {
        if (lowerSet(s.bots).has(user) || lowerSet(s.hiddenUsers).has(user)) return null;
        const prefixes = [...(s.commandPrefixes || '').replace(/\s/g, '')];
        if (s.hideCommands && prefixes.length && prefixes.includes(msg.text.trimStart()[0])) return null;
        if (s.hideLinks && KO.hasLink(msg.text)) return null;
        if (s.maxLength > 0 && KO.textOf(msg.parts).length > s.maxLength) return null;
      }

      const re = blockedRegex(s.blockedWords || []);
      if (re) {
        re.lastIndex = 0;
        if (re.test(msg.text)) {
          if (s.blockedAction === 'hide') return null;
          msg.parts = KO.mapText(msg.parts, (t) => t.replace(re, (m) => '*'.repeat(Math.min(m.length, 8))));
        }
      }
      return msg;
    },
  });
})();
