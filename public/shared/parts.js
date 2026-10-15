// A chat message's body is a list of "parts" so emotes, mentions and links
// can be rendered without ever putting chat text into innerHTML.
//
//   { type: 'text',    text }
//   { type: 'emote',   name, url, provider, zeroWidth? }
//   { type: 'mention', text }        e.g. "@someone"
//   { type: 'link',    text }
//
// Plain script (no modules) so pages opened straight from disk can load it.
(() => {
  const KO = (globalThis.KO ??= {});

  const KICK_EMOTE_RE = /\[emote:(\d+):([^\]]*)\]/g;
  const LINK_RE = /\b(?:https?:\/\/|www\.)[^\s<]+[^\s<.,:;"')\]!?]/gi;
  const MENTION_RE = /@[\p{L}\p{N}_]{2,30}/gu;

  const kickEmoteUrl = (id) => `https://files.kick.com/emotes/${id}/fullsize`;

  /** Split raw Kick content ("hi [emote:123:wave]") into text + emote parts. */
  function tokenize(content) {
    const text = String(content ?? '');
    const parts = [];
    let last = 0;
    for (const m of text.matchAll(KICK_EMOTE_RE)) {
      if (m.index > last) parts.push({ type: 'text', text: text.slice(last, m.index) });
      parts.push({ type: 'emote', name: m[2] || 'emote', url: kickEmoteUrl(m[1]), provider: 'kick' });
      last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ type: 'text', text: text.slice(last) });
    return parts;
  }

  /** Replace "[emote:123:name]" codes with just the emote name. */
  function stripEmoteCodes(content) {
    return String(content ?? '').replace(KICK_EMOTE_RE, (_, _id, name) => name);
  }

  /**
   * Run fn over every text part. fn(text) returns a string, an array of parts,
   * or null/undefined to leave the part unchanged.
   */
  function mapText(parts, fn) {
    const out = [];
    for (const part of parts) {
      if (part.type !== 'text') { out.push(part); continue; }
      const r = fn(part.text);
      if (r == null) out.push(part);
      else if (typeof r === 'string') { if (r) out.push({ type: 'text', text: r }); }
      else out.push(...r);
    }
    return out;
  }

  /** Plain-text view of parts (emotes become their names). */
  function textOf(parts) {
    return parts.map((p) => (p.type === 'emote' ? p.name : p.text ?? '')).join('');
  }

  function splitBy(text, re, type) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(re)) {
      if (m.index > last) out.push({ type: 'text', text: text.slice(last, m.index) });
      out.push({ type, text: m[0] });
      last = m.index + m[0].length;
    }
    if (!out.length) return null;
    if (last < text.length) out.push({ type: 'text', text: text.slice(last) });
    return out;
  }

  /** Final pass after features ran: mark links and @mentions, merge text runs. */
  function finalizeParts(parts) {
    let out = mapText(parts, (t) => splitBy(t, LINK_RE, 'link'));
    out = mapText(out, (t) => splitBy(t, MENTION_RE, 'mention'));
    const merged = [];
    for (const p of out) {
      const prev = merged[merged.length - 1];
      if (p.type === 'text' && prev?.type === 'text') prev.text += p.text;
      else if (p.type !== 'text' || p.text) merged.push({ ...p });
    }
    return merged;
  }

  function hasLink(text) {
    LINK_RE.lastIndex = 0;
    return LINK_RE.test(String(text ?? ''));
  }

  Object.assign(KO, { kickEmoteUrl, tokenize, stripEmoteCodes, mapText, textOf, finalizeParts, hasLink });
})();
