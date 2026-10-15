// Fonts offered in the dashboard. Weights must exist on Google Fonts or the
// stylesheet request fails, so they're listed per family.
(() => {
  const KO = (globalThis.KO ??= {});

  const FONTS = [
    { name: 'Inter', weights: '400;500;600;700;800' },
    { name: 'Poppins', weights: '400;500;600;700;800' },
    { name: 'Montserrat', weights: '400;500;600;700;800' },
    { name: 'Roboto', weights: '400;500;700;900' },
    { name: 'Nunito', weights: '400;600;700;800' },
    { name: 'Rubik', weights: '400;500;600;700;800' },
    { name: 'Outfit', weights: '400;500;600;700;800' },
    { name: 'Open Sans', weights: '400;600;700;800' },
    { name: 'Lato', weights: '400;700;900' },
    { name: 'Fredoka', weights: '400;500;600;700' },
    { name: 'Baloo 2', weights: '400;500;600;700;800' },
    { name: 'Comic Neue', weights: '400;700' },
    { name: 'Bebas Neue', weights: '400' },
    { name: 'Press Start 2P', weights: '400' },
    { name: 'System', weights: null },
  ];

  /** Google Fonts stylesheet URL for a family, or null for system fonts. */
  function fontHref(name, custom) {
    const family = (custom || '').trim() || name;
    if (!family || family === 'System') return null;
    const known = FONTS.find((f) => f.name === family);
    const spec = known?.weights ? `${family}:wght@${known.weights}` : family;
    return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(spec).replace(/%20/g, '+')}&display=swap`;
  }

  function fontStack(name, custom) {
    const family = (custom || '').trim() || name;
    const system = "'Segoe UI', system-ui, -apple-system, Roboto, Arial, sans-serif";
    if (!family || family === 'System') return system;
    return `'${family.replace(/['\\]/g, '')}', ${system}`;
  }

  Object.assign(KO, { FONTS, fontHref, fontStack });
})();
