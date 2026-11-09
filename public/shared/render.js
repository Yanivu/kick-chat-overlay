// Builds the DOM for one chat message. Used by the overlay and the dashboard.
// Chat text only ever goes through textContent, never innerHTML.

(() => {
  const KO = (globalThis.KO ??= {});

  const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const SAFE_URL_RE = /^https:\/\//i;
  const CLASS_RE = /^[a-z0-9_-]{1,64}$/i;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function isEmoteOnly(parts = []) {
    let emotes = 0;
    for (const p of parts) {
      if (p.type === 'emote') emotes++;
      else if (p.type !== 'text' || p.text.trim()) return false;
    }
    return emotes > 0;
  }

  function emoteImg(part) {
    if (!SAFE_URL_RE.test(part.url || '')) return document.createTextNode(part.name || '');
    const img = el('img', `emote emote-${part.provider || 'kick'}`);
    img.src = part.url;
    img.alt = part.name || '';
    img.title = part.name || '';
    img.decoding = 'async';
    return img;
  }

  function renderParts(parts = []) {
    const frag = document.createDocumentFragment();
    let lastEmote = null;
    for (const part of parts) {
      if (part.type === 'emote') {
        const img = emoteImg(part);
        if (part.zeroWidth && lastEmote) {
          // 7TV zero-width emotes stack on top of the emote before them.
          let stack = lastEmote.parentNode?.classList?.contains('emote-stack') ? lastEmote.parentNode : null;
          if (!stack) {
            stack = el('span', 'emote-stack');
            lastEmote.replaceWith(stack);
            stack.append(lastEmote);
          }
          img.classList.add('zero-width');
          stack.append(img);
          continue;
        }
        frag.append(img);
        lastEmote = img.tagName === 'IMG' ? img : null;
        continue;
      }
      if (part.type === 'text' && !part.text.trim()) {
        frag.append(document.createTextNode(part.text));
        continue;
      }
      lastEmote = null;
      // dir="auto" keeps "@name" and links in one piece inside right-to-left text
      // (otherwise the "@" jumps to the other end: "name@").
      if (part.type === 'mention' || part.type === 'link') {
        const span = el('span', part.type, part.text);
        span.dir = 'auto';
        frag.append(span);
      } else frag.append(document.createTextNode(part.text ?? ''));
    }
    return frag;
  }

  function renderBadges(user, look) {
    const wrap = el('span', 'badges');
    for (const b of user?.badges || []) {
      if (b.source === 'role' && look.showBadges === false) continue;
      if (b.source === 'cosmetic' && !look.showCosmeticBadges) continue;
      if (b.source === 'level' && !look.showLevelBadges) continue;
      // Channel sub badges and Kick's global badges come with an image URL;
      // role badges (mod, VIP, ...) use Kick's icons bundled in /shared/kick-badges.
      const src = b.image && SAFE_URL_RE.test(b.image) ? b.image : b.source === 'role' ? KO.badgeIconUrl(b.type, b.count) : null;
      if (!src) continue;
      const node = el('img');
      node.src = src;
      node.alt = b.label || b.type;
      const span = el('span', `badge badge-${CLASS_RE.test(b.type) ? b.type : 'other'}`);
      span.title = b.count ? `${b.label} (${b.count})` : b.label || b.type;
      span.append(node);
      wrap.append(span);
    }
    return wrap.childNodes.length ? wrap : null;
  }

  /**
   * @param {object} msg   message from the server
   * @param {object} look  appearance settings
   */
  function renderMessage(msg, look = {}) {
    const root = el('div', 'msg');
    root.classList.add(`kind-${msg.kind === 'event' ? 'event' : 'chat'}`);
    if (msg.event && CLASS_RE.test(msg.event)) root.classList.add(`event-${msg.event}`);
    for (const c of msg.classes || []) if (CLASS_RE.test(c)) root.classList.add(c);
    root.dataset.id = msg.id;
    root.dataset.user = msg.user?.slug || '';

    // Row direction (where badges and the name sit) comes from the Text
    // direction setting; the message text always reads in its own language's
    // direction, so "שלום!" keeps its "!" on the left even in a left-to-right row.
    const textDir = KO.textDir(msg.parts);
    // Alert rows go by their headline: English by default, or the streamer's own wording.
    const headDir = msg.kind === 'event' ? KO.textDir([{ type: 'text', text: msg.meta?.headline || '' }]) : null;
    const rowDir = look.textDirection === 'rtl' ? 'rtl'
      : look.textDirection === 'auto' ? (msg.kind === 'event' ? headDir : textDir) || 'ltr'
      : 'ltr';
    root.dir = rowDir;

    const userColor = look.useUserColors !== false && COLOR_RE.test(msg.user?.color || '') ? msg.user.color : look.usernameColor || '#53fc18';
    root.style.setProperty('--user-color', userColor);

    const name = el('span', 'name', msg.user?.name || '');

    if (msg.kind === 'event') {
      const head = el('div', 'event-head');
      if (msg.meta?.icon) head.append(el('span', 'event-icon', msg.meta.icon));
      const title = el('span', 'event-title');
      // Keeps "name just subscribed!" in reading order inside a right-to-left row.
      title.dir = headDir || 'auto';
      title.append(name, document.createTextNode(` ${msg.meta?.headline || ''}`));
      head.append(title);
      root.append(head);
      if (msg.parts?.length && msg.text?.trim()) {
        const body = el('div', 'msg-text');
        if (textDir) body.dir = textDir;
        body.append(renderParts(msg.parts));
        root.append(body);
      }
    } else {
      if (msg.reply && look.showReplies !== false) {
        const reply = el('div', 'msg-reply');
        const replyText = el('span', 'reply-text', String(msg.reply.text ?? ''));
        replyText.dir = KO.textDir([{ type: 'text', text: replyText.textContent }]) || 'auto';
        const replyUser = el('span', 'reply-user', `@${msg.reply.user}`);
        replyUser.dir = 'auto';
        reply.append(el('span', 'reply-arrow', rowDir === 'rtl' ? '↩ ' : '↪ '), replyUser, document.createTextNode(': '), replyText);
        root.append(reply);
      }
      const meta = el('span', 'msg-meta');
      const badges = renderBadges(msg.user, look);
      if (badges) meta.append(badges);
      meta.append(name);
      if (look.showColon !== false) meta.append(el('span', 'colon', ':'));
      const body = el('span', 'msg-text');
      if (textDir) body.dir = textDir;
      body.append(renderParts(msg.parts));
      root.append(meta, document.createTextNode(' '), body);
    }

    if (isEmoteOnly(msg.parts)) root.classList.add('emote-only');
    return root;
  }

  Object.assign(KO, { el, isEmoteOnly, renderParts, renderMessage });
})();
