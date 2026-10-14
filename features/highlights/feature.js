// Adds CSS classes to messages; overlay.css + overlay.js do the styling.

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ROLE_ORDER = ['broadcaster', 'moderator', 'vip', 'og', 'founder', 'subscriber'];

let seen = new Set();

export default {
  name: 'Highlights',
  description: 'Make important messages stand out: mentions of you, keywords, chosen users, roles and first-time chatters.',
  order: 30,
  settings: [
    { group: 'Highlight messages', key: 'mentions', type: 'toggle', label: 'Messages that mention you', default: true },
    { group: 'Highlight messages', key: 'keywords', type: 'list', label: 'Keywords', placeholder: 'One per line, e.g. giveaway' },
    { group: 'Highlight messages', key: 'users', type: 'list', label: 'Always highlight these users', placeholder: 'One username per line' },
    { group: 'Highlight messages', key: 'highlightColor', type: 'color', label: 'Highlight color', default: '#53fc18' },
    { group: 'Highlight messages', key: 'highlightStyle', type: 'select', label: 'Highlight style', default: 'glow', options: [{ value: 'glow', label: 'Glow + tint' }, { value: 'border', label: 'Border only' }, { value: 'fill', label: 'Solid fill' }] },

    { group: 'First-time chatters', key: 'firstMessage', type: 'toggle', label: 'Tag the first message from each chatter this stream', default: true, help: 'Resets when the server restarts or you reconnect.' },
    { group: 'First-time chatters', key: 'firstLabel', type: 'text', label: 'Tag text', default: '👋 First message', showIf: { key: 'firstMessage' } },

    { group: 'Roles', key: 'roleColors', type: 'toggle', label: 'Color-code broadcaster, mods, VIPs and subs', default: false, help: 'Adds a colored edge. Looks best with the "Box" or "Bubble" style.' },
    { group: 'Roles', key: 'broadcasterColor', type: 'color', label: 'Broadcaster', default: '#e9113c', showIf: { key: 'roleColors' } },
    { group: 'Roles', key: 'moderatorColor', type: 'color', label: 'Moderators', default: '#00b85c', showIf: { key: 'roleColors' } },
    { group: 'Roles', key: 'vipColor', type: 'color', label: 'VIPs', default: '#e9369b', showIf: { key: 'roleColors' } },
    { group: 'Roles', key: 'ogColor', type: 'color', label: 'OGs & founders', default: '#ffc83d', showIf: { key: 'roleColors' } },
    { group: 'Roles', key: 'subscriberColor', type: 'color', label: 'Subscribers', default: '#9b5de5', showIf: { key: 'roleColors' } },
  ],

  start() {
    seen = new Set();
  },

  onChannel() {
    seen = new Set();
  },

  onMessage(msg, api) {
    if (msg.kind !== 'chat') return msg;
    const s = api.settings();
    const text = msg.text.toLowerCase();
    const user = (msg.user?.name || '').toLowerCase();
    const channel = api.channel();
    let hit = false;

    if (s.mentions && channel) {
      const names = [channel.username, channel.slug].filter(Boolean).map((n) => escapeRe(n.toLowerCase()));
      if (new RegExp(`@(?:${names.join('|')})(?![\\p{L}\\p{N}_])`, 'u').test(text)) hit = true;
    }
    if (!hit && s.keywords?.some((k) => k && text.includes(k.toLowerCase()))) hit = true;
    if (!hit && s.users?.some((u) => u.replace(/^@/, '').toLowerCase() === user)) hit = true;
    if (hit) msg.classes.push('hl', `hl-${s.highlightStyle}`);

    if (s.firstMessage && user && !seen.has(user)) {
      // Preview-only test messages show the tag but don't count as "seen".
      if (!msg.previewOnly) seen.add(user);
      if (!channel || user !== channel.slug.toLowerCase()) {
        msg.classes.push('first-msg');
        msg.meta.firstLabel = s.firstLabel;
      }
    }

    if (s.roleColors) {
      const roles = msg.user?.roles || [];
      let role = ROLE_ORDER.find((r) => roles.includes(r));
      if (role === 'founder') role = 'og';
      if (role) msg.classes.push('role-edge', `role-${role}`);
    }
    return msg;
  },
};
