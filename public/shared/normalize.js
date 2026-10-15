// Turns raw Kick realtime payloads into the shapes the rest of the app uses.
//
// Chat message (sent to overlays):
//   { id, kind: 'chat', time, user, text, parts, reply, classes, flags, meta }
// Kick event (passed to features' onKickEvent):
//   { type: 'sub'|'resub'|'giftsub'|'host'|'kicks'|'reward'|'delete'|'ban'|
//           'unban'|'clear'|'pin'|'unpin'|'other', user?, ... }
//
// Kick does not document these payloads, so every field is read defensively.

(() => {
  const KO = (globalThis.KO ??= {});

  const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
  const ROLE_TYPES = new Set(['broadcaster', 'moderator', 'vip', 'og', 'founder', 'verified', 'staff', 'sub_gifter', 'subscriber', 'trainwreckstv', 'sidekick']);

  const str = (v, fallback = '') => (v == null ? fallback : String(v));
  const lower = (v) => str(v).toLowerCase();

  function pickSubscriberBadge(badges, months) {
    let best = null;
    for (const b of badges) {
      if (b.months <= months && (!best || b.months > best.months)) best = b;
    }
    return (best || badges[0])?.src ?? null;
  }

  function normalizeUser(sender, channel) {
    const identity = sender?.identity || {};
    const badges = [];
    for (const b of identity.badges || []) {
      const type = lower(b?.type);
      if (!type) continue;
      const badge = { type, label: str(b.text, type), source: 'role' };
      if (b.count) badge.count = Number(b.count) || undefined;
      if (type === 'subscriber' && channel?.subscriberBadges?.length) {
        const src = pickSubscriberBadge(channel.subscriberBadges, Number(b.count) || 1);
        if (src) badge.image = src;
      }
      badges.push(badge);
    }
    for (const b of identity.badges_v2 || []) {
      if (!b?.image_url || ROLE_TYPES.has(lower(b.name))) continue;
      const isLevel = b.name === 'level';
      if (!isLevel && b.selected === false) continue;
      badges.push({
        type: isLevel ? 'level' : 'cosmetic',
        label: isLevel ? `Level ${b.metadata?.level ?? ''}`.trim() : str(b.name),
        image: str(b.image_url),
        source: isLevel ? 'level' : 'cosmetic',
      });
    }
    const name = str(sender?.username, 'unknown');
    return {
      id: sender?.id ?? null,
      name,
      slug: lower(sender?.slug || name),
      color: COLOR_RE.test(identity.color || '') ? identity.color : null,
      badges,
      roles: badges.filter((b) => b.source === 'role').map((b) => b.type),
    };
  }

  /** Event users only come with a name. */
  function simpleUser(name, extra = {}) {
    const n = str(name, 'Someone');
    return { id: extra.id ?? null, name: n, slug: lower(extra.slug || n), color: null, badges: [], roles: [] };
  }

  function normalizeChat(data, channel) {
    const reply = data?.type === 'reply' && data.metadata?.original_sender
      ? { user: str(data.metadata.original_sender.username), text: KO.stripEmoteCodes(data.metadata.original_message?.content) }
      : null;
    return {
      id: str(data?.id, `kick-${Date.now()}-${Math.random().toString(36).slice(2)}`),
      kind: 'chat',
      time: Date.parse(data?.created_at) || Date.now(),
      user: normalizeUser(data?.sender, channel),
      text: str(data?.content),
      parts: KO.tokenize(data?.content),
      reply,
      classes: [],
      flags: {},
      meta: {},
    };
  }

  const ev = (type, fields) => ({ type: 'event', evt: { type, ...fields } });

  /**
   * @returns {{type:'chat', msg}|{type:'event', evt}|null}
   */
  function normalize(eventName, data, channel) {
    data = data || {};
    switch (eventName) {
      case 'App\\Events\\ChatMessageEvent':
        if (data.type === 'celebration') {
          return ev('resub', {
            id: str(data.id),
            user: normalizeUser(data.sender, channel),
            months: Number(data.metadata?.celebration?.total_months) || 1,
            text: str(data.content),
          });
        }
        return { type: 'chat', msg: normalizeChat(data, channel) };

      case 'App\\Events\\MessageDeletedEvent':
        return ev('delete', { messageId: str(data.message?.id ?? data.id) });

      case 'App\\Events\\UserBannedEvent':
      case 'App\\Events\\UserUnbannedEvent':
        return ev(eventName.endsWith('UnbannedEvent') ? 'unban' : 'ban', {
          user: simpleUser(data.user?.username, { id: data.user?.id, slug: data.user?.slug }),
          permanent: !!data.permanent,
          expiresAt: data.expires_at ?? null,
          by: data.banned_by?.username ?? data.unbanned_by?.username ?? null,
        });

      case 'App\\Events\\ChatroomClearEvent':
        return ev('clear', {});

      case 'App\\Events\\SubscriptionEvent':
        return ev('sub', { user: simpleUser(data.username), months: Number(data.months) || 1, text: '' });

      case 'GiftedSubscriptionsEvent':
      case 'App\\Events\\GiftedSubscriptionsEvent': {
        const recipients = Array.isArray(data.gifted_usernames) ? data.gifted_usernames.map(String) : [];
        return ev('giftsub', {
          user: simpleUser(data.gifter_username || 'Anonymous'),
          count: Number(data.gifted_total) || recipients.length || 1,
          recipients,
          chunk: data.chunk_details ?? null,
          text: '',
        });
      }

      case 'App\\Events\\StreamHostedEvent':
        return ev('host', {
          user: simpleUser(data.user?.username ?? data.host_username),
          viewers: Number(data.message?.numberOfViewers ?? data.number_viewers ?? data.numberOfViewers) || 0,
          text: str(data.message?.optionalMessage ?? data.optional_message),
        });

      case 'KicksGifted':
        return ev('kicks', {
          user: simpleUser(data.sender?.username ?? data.username ?? data.user?.username, { id: data.sender?.id }),
          amount: Number(data.gift?.amount ?? data.amount) || 0,
          giftName: str(data.gift?.name),
          text: str(data.message),
        });

      case 'RewardRedeemedEvent':
        return ev('reward', {
          user: simpleUser(data.username ?? data.user?.username ?? data.redeemer?.username ?? data.user_name),
          title: str(data.reward_title ?? data.reward?.title ?? data.title, 'a reward'),
          text: str(data.user_input ?? data.input),
          color: COLOR_RE.test(data.reward_background_color || '') ? data.reward_background_color : null,
        });

      case 'App\\Events\\PinnedMessageCreatedEvent':
        return ev('pin', {
          message: data.message ? normalizeChat(data.message, channel) : null,
          durationSec: (Number(data.duration) || 20) * 60,
          by: data.pinnedBy?.username ?? null,
        });

      case 'App\\Events\\PinnedMessageDeletedEvent':
        return ev('unpin', {});

      default:
        return ev('other', { name: eventName, data });
    }
  }

  Object.assign(KO, { normalizeUser, simpleUser, normalizeChat, normalize });
})();
