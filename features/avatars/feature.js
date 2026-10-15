// Shows each chatter's Kick profile picture next to their name.
// Kick's chat messages don't include pictures, so each chatter is looked up
// once (the same request Kick's own chat makes for its user cards).
(() => {
  const MAX_PARALLEL = 3; // keeps a busy chat from flooding Kick with lookups
  const cache = new Map(); // lower-case username -> Promise<picture URL | null>
  const waiting = [];
  let running = 0;

  function pump() {
    while (running < MAX_PARALLEL && waiting.length) {
      running++;
      waiting.shift()().finally(() => {
        running--;
        pump();
      });
    }
  }

  // shortcut: a failed lookup (rate limit included) counts as "no picture" until OBS reloads the overlay.
  function avatarUrl(channelSlug, username) {
    const key = username.toLowerCase();
    if (!cache.has(key)) {
      cache.set(key, new Promise((resolve) => {
        waiting.push(() => fetch(`https://kick.com/api/v2/channels/${encodeURIComponent(channelSlug)}/users/${encodeURIComponent(username)}`)
          .then((r) => (r.ok ? r.json() : null))
          .then((user) => resolve(/^https:\/\//.test(user?.profile_pic || '') ? user.profile_pic : null))
          .catch(() => resolve(null)));
        pump();
      }));
    }
    return cache.get(key);
  }

  KO.register('avatars', {
    name: 'Avatars',
    description: "Shows each chatter's Kick profile picture next to their name.",
    order: 35,
    enabledByDefault: false,
    css: true,
    settings: [
      { key: 'size', type: 'range', label: 'Size', min: 1, max: 2.5, step: 0.1, unit: '×', default: 1.4 },
      { key: 'shape', type: 'select', label: 'Shape', default: 'circle', options: [{ value: 'circle', label: 'Circle' }, { value: 'rounded', label: 'Rounded square' }, { value: 'square', label: 'Square' }] },
      { key: 'letter', type: 'toggle', label: "Show the first letter of the name when someone has no picture", default: true },
    ],

    avatarUrl, // exposed for tests

    onSettings(s, api) {
      api.setVar('--avatar-size', String(s.size));
    },

    onRender(msg, el, api) {
      const name = el.querySelector('.name');
      const username = msg.user?.name;
      if (!name || !username) return;
      const s = api.settings();
      const box = document.createElement('span');
      box.className = `avatar avatar-${s.shape}`;
      if (s.letter) box.textContent = [...username][0].toUpperCase();
      name.parentElement.prepend(box);
      const channel = api.channel();
      if (!channel) {
        if (!s.letter) box.remove();
        return;
      }
      avatarUrl(channel.slug, username).then((url) => {
        if (!url) {
          if (!s.letter) box.remove();
          return;
        }
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        box.textContent = '';
        box.classList.add('has-img');
        box.append(img);
      });
    },
  });
})();
