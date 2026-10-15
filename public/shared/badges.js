// Kick sends role badges (mod, VIP, ...) as names without images, so we use
// Kick's own icons, saved in shared/kick-badges/ by
// scripts/update-kick-badges.mjs (run `npm run update-badges` to refresh).
(() => {
  const KO = (globalThis.KO ??= {});

  // Relative to this script, so any page that loads it finds the icons.
  const script = globalThis.document?.currentScript?.src;
  const BASE = script ? new URL('kick-badges/', script).href : 'kick-badges/';
  const ROLE_ICONS = new Set(['broadcaster', 'moderator', 'vip', 'og', 'founder', 'subscriber', 'verified', 'staff', 'sidekick', 'bot']);

  // Same as Kick: the gifter icon changes at these gift counts.
  const GIFT_TIERS = [1, 5, 10, 25, 50, 100, 150, 200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 950, 1000, 2000, 3000, 4000, 5000];

  /** URL of Kick's icon for a role badge, or null if there isn't one. */
  function badgeIconUrl(type, count) {
    if (type === 'sub_gifter') {
      const n = Math.max(1, Number(count) || 1);
      let tier = GIFT_TIERS[0];
      for (const t of GIFT_TIERS) if (n >= t) tier = t;
      return `${BASE}gift-${tier}.svg`;
    }
    return ROLE_ICONS.has(type) ? `${BASE}${type}.svg` : null;
  }

  Object.assign(KO, { badgeIconUrl });
})();
