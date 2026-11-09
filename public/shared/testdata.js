// Fake Kick payloads for the dashboard's test buttons. They are shaped like
// the real websocket data so they go through exactly the same code path.

(() => {
  const KO = (globalThis.KO ??= {});

  const NAMES = ['PixelPanda', 'cozy_gamer', 'Kickster99', 'moonwalker', 'GlitchQueen', 'NoScopeNate', 'luna_lofi', 'TurboTaco', 'xX_Sn1per_Xx', 'sleepy_owl'];
  const COLORS = ['#FF6B6B', '#4ECDC4', '#FFD93D', '#B388FF', '#A8E6CF', '#FF8B94', '#00B4D8', '#F72585', '#FFA62B', '#90F1EF'];
  const BADGES = [
    [],
    [],
    [{ type: 'subscriber', text: 'Subscriber', count: 3 }],
    [{ type: 'subscriber', text: 'Subscriber', count: 14 }],
    [{ type: 'moderator', text: 'Moderator' }, { type: 'subscriber', text: 'Subscriber', count: 8 }],
    [{ type: 'vip', text: 'VIP' }],
    [{ type: 'og', text: 'OG' }, { type: 'subscriber', text: 'Subscriber', count: 24 }],
    [{ type: 'founder', text: 'Founder' }, { type: 'sub_gifter', text: 'Sub Gifter', count: 25 }],
    [{ type: 'verified', text: 'Verified' }],
    [{ type: 'broadcaster', text: 'Broadcaster' }, { type: 'subscriber', text: 'Subscriber', count: 1 }],
    [{ type: 'sidekick', text: 'Sidekick' }, { type: 'sub_gifter', text: 'Sub Gifter', count: 100 }],
  ];
  const MESSAGES = [
    'W stream',
    'that was insane [emote:4148074:HYPERCLAP]',
    '[emote:37226:KEKW] [emote:37226:KEKW] [emote:37226:KEKW]',
    'hello chat 👋',
    'can we get a W in the chat',
    'no way that just happened [emote:5756662:AYAYA]',
    'this music slaps 🔥',
    'first time here, love the vibes',
    '[emote:4148074:HYPERCLAP]',
    'clip it!!',
    '@{streamer} what game are we playing next?',
    'is it just me or is this the best stream on kick rn',
    'gg wp [emote:3753119:asmonSmash]',
    'lmaooo the timing on that was perfect, I literally cannot stop laughing at how that played out',
    // Right-to-left lines, to preview Appearance → Text direction.
    'שלום לכולם! מה קורה?',
    'איזה משחק מטורף [emote:4148074:HYPERCLAP]',
    '@{streamer} אתה תותח, תמשיך ככה! ראיתי את הסטרים של אתמול והיה פשוט מושלם',
    'مرحبا بالجميع 👋',
  ];

  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const rand = (min, max) => min + Math.floor(Math.random() * (max - min + 1));

  function sender() {
    const name = pick(NAMES);
    return {
      id: rand(1000, 999999),
      username: name,
      slug: name.toLowerCase(),
      identity: { color: pick(COLORS), badges: pick(BADGES) },
    };
  }

  function chatData(channel, type = 'message', extra = {}) {
    const streamer = channel?.username || 'streamer';
    return {
      id: `test-${crypto.randomUUID()}`,
      chatroom_id: channel?.chatroomId ?? 0,
      content: pick(MESSAGES).replace('{streamer}', streamer),
      type,
      created_at: new Date().toISOString(),
      sender: sender(),
      ...extra,
    };
  }

  const TEST_TYPES = ['chat', 'reply', 'sub', 'resub', 'giftsub', 'host', 'kicks', 'reward', 'pin'];

  /** @returns {{event: string, data: object}} */
  function makeTest(type, channel) {
    switch (type) {
      case 'reply':
        return {
          event: 'App\\Events\\ChatMessageEvent',
          data: chatData(channel, 'reply', {
            metadata: { original_sender: { id: 1, username: pick(NAMES) }, original_message: { id: 'x', content: pick(MESSAGES).replace('{streamer}', 'streamer') } },
          }),
        };
      case 'sub':
        return { event: 'App\\Events\\SubscriptionEvent', data: { chatroom_id: channel?.chatroomId ?? 0, username: pick(NAMES), months: 1 } };
      case 'resub': {
        const d = chatData(channel, 'celebration');
        d.content = 'love this channel, here is to many more months!';
        d.metadata = { celebration: { type: 'subscription_renewed', total_months: rand(2, 36) } };
        return { event: 'App\\Events\\ChatMessageEvent', data: d };
      }
      case 'giftsub': {
        const n = pick([1, 5, 10, 25]);
        return {
          event: 'GiftedSubscriptionsEvent',
          data: { chatroom_id: channel?.chatroomId ?? 0, gifter_username: pick(NAMES), gifted_usernames: Array.from({ length: n }, () => pick(NAMES)), gifted_total: n },
        };
      }
      case 'host':
        return { event: 'App\\Events\\StreamHostedEvent', data: { user: { username: pick(NAMES) }, message: { numberOfViewers: rand(5, 800), optionalMessage: '' } } };
      case 'kicks':
        return {
          event: 'KicksGifted',
          data: { gift_transaction_id: crypto.randomUUID(), sender: { id: 1, username: pick(NAMES) }, gift: { amount: pick([100, 500, 1000, 5000]), name: pick(['Rage Quit', 'Hell Yeah', 'Full Send', 'Yap']) }, message: pick(['', 'take my kicks!', 'GG!']) },
        };
      case 'reward':
        return { event: 'RewardRedeemedEvent', data: { username: pick(NAMES), reward_title: pick(['Hydrate!', 'Do 10 pushups', 'Pick the next game']), user_input: pick(['', 'drink water bro', 'Minecraft']) } };
      case 'pin':
        return { event: 'App\\Events\\PinnedMessageCreatedEvent', data: { message: chatData(channel), duration: 1, pinnedBy: { username: channel?.username || 'streamer' } } };
      case 'chat':
      default:
        return { event: 'App\\Events\\ChatMessageEvent', data: chatData(channel) };
    }
  }

  Object.assign(KO, { TEST_TYPES, makeTest });
})();
