// The overlay itself reads these values (public/overlay/overlay.js), so this
// feature only needs to describe its settings.
KO.register('appearance', {
  name: 'Appearance',
  description: 'How chat looks: fonts, colors, message boxes, animation and layout.',
  core: true,
  order: 0,
  settings: [
    // Layout
    { group: 'Layout', key: 'direction', type: 'select', label: 'Newest messages', default: 'newest-bottom', options: [{ value: 'newest-bottom', label: 'At the bottom' }, { value: 'newest-top', label: 'At the top' }] },
    { group: 'Layout', key: 'align', type: 'select', label: 'Align', default: 'left', options: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }] },
    { group: 'Layout', key: 'textDirection', type: 'select', label: 'Text direction', default: 'ltr', options: [
      { value: 'ltr', label: 'Left to right' },
      { value: 'rtl', label: 'Right to left (Hebrew, Arabic…)' },
      { value: 'auto', label: "Match each message's language" },
    ], help: 'Right to left puts badges and names on the right. "Match each message" flips only the messages written in Hebrew or Arabic. Hebrew text always reads correctly, whichever you pick.' },
    { group: 'Layout', key: 'layout', type: 'select', label: 'Name position', default: 'inline', options: [{ value: 'inline', label: 'Same line as message' }, { value: 'stacked', label: 'Above the message' }] },
    { group: 'Layout', key: 'maxMessages', type: 'range', label: 'Max messages on screen', min: 1, max: 100, default: 20 },
    { group: 'Layout', key: 'lifetime', type: 'range', label: 'Hide messages after', min: 0, max: 300, step: 5, unit: 's', zeroLabel: 'Never', default: 0, help: 'Never = messages stay until newer ones push them out.' },
    { group: 'Layout', key: 'animation', type: 'select', label: 'Entry animation', default: 'slide-up', options: [
      { value: 'none', label: 'None' }, { value: 'fade', label: 'Fade' }, { value: 'slide-up', label: 'Slide up' },
      { value: 'slide-left', label: 'Slide from left' }, { value: 'slide-right', label: 'Slide from right' }, { value: 'pop', label: 'Pop' },
    ] },
    { group: 'Layout', key: 'edge', type: 'range', label: 'Padding around chat', min: 0, max: 60, unit: 'px', default: 10 },

    // Text
    { group: 'Text', key: 'fontFamily', type: 'select', label: 'Font', default: 'Inter', options: KO.FONTS.map((f) => f.name) },
    { group: 'Text', key: 'customFont', type: 'text', label: 'Any Google Font (optional)', placeholder: 'e.g. Pacifico', help: 'Overrides the font above. Use the exact name from fonts.google.com.' },
    { group: 'Text', key: 'fontSize', type: 'range', label: 'Text size', min: 10, max: 64, unit: 'px', default: 20 },
    { group: 'Text', key: 'fontWeight', type: 'select', label: 'Message weight', default: '600', options: [{ value: '400', label: 'Regular' }, { value: '500', label: 'Medium' }, { value: '600', label: 'Semi-bold' }, { value: '700', label: 'Bold' }, { value: '800', label: 'Extra bold' }] },
    { group: 'Text', key: 'textColor', type: 'color', label: 'Message color', default: '#ffffff' },
    { group: 'Text', key: 'textShadow', type: 'select', label: 'Text shadow', default: 'soft', options: [{ value: 'none', label: 'None' }, { value: 'soft', label: 'Soft' }, { value: 'strong', label: 'Strong' }, { value: 'outline', label: 'Outline' }] },
    { group: 'Text', key: 'accentColor', type: 'color', label: '@mention color', default: '#53fc18' },

    // Usernames
    { group: 'Usernames', key: 'useUserColors', type: 'toggle', label: "Use each chatter's Kick color", default: true },
    { group: 'Usernames', key: 'usernameColor', type: 'color', label: 'Username color', default: '#53fc18', showIf: { key: 'useUserColors', equals: false } },
    { group: 'Usernames', key: 'nameWeight', type: 'select', label: 'Username weight', default: '800', options: [{ value: '500', label: 'Medium' }, { value: '700', label: 'Bold' }, { value: '800', label: 'Extra bold' }, { value: '900', label: 'Black' }] },
    { group: 'Usernames', key: 'showColon', type: 'toggle', label: 'Colon after names', default: true, showIf: { key: 'layout', equals: 'inline' } },

    // Badges & emotes
    { group: 'Badges & emotes', key: 'showBadges', type: 'toggle', label: 'Role badges (mod, VIP, sub…)', default: true },
    { group: 'Badges & emotes', key: 'showCosmeticBadges', type: 'toggle', label: 'Kick event badges', default: true },
    { group: 'Badges & emotes', key: 'showLevelBadges', type: 'toggle', label: 'Kick level badges', default: false },
    { group: 'Badges & emotes', key: 'emoteScale', type: 'range', label: 'Emote size', min: 1, max: 3, step: 0.25, unit: '×', default: 1.5 },
    { group: 'Badges & emotes', key: 'bigEmoteOnly', type: 'toggle', label: 'Bigger emotes when a message is only emotes', default: true },
    { group: 'Badges & emotes', key: 'showReplies', type: 'toggle', label: 'Show what a reply is replying to', default: true },

    // Message box
    { group: 'Message box', key: 'bubbleStyle', type: 'select', label: 'Style', default: 'box', options: [
      { value: 'box', label: 'Box (full width)' }, { value: 'bubble', label: 'Bubble (fits text)' },
      { value: 'stripe', label: 'Box with color stripe' }, { value: 'none', label: 'No background' },
    ] },
    { group: 'Message box', key: 'bgColor', type: 'color', label: 'Background', default: '#000000', showIf: { key: 'bubbleStyle', notEquals: 'none' } },
    { group: 'Message box', key: 'bgOpacity', type: 'range', label: 'Background opacity', min: 0, max: 100, unit: '%', default: 45, showIf: { key: 'bubbleStyle', notEquals: 'none' } },
    { group: 'Message box', key: 'radius', type: 'range', label: 'Corner roundness', min: 0, max: 30, unit: 'px', default: 10, showIf: { key: 'bubbleStyle', notEquals: 'none' } },
    { group: 'Message box', key: 'padding', type: 'range', label: 'Inner padding', min: 0, max: 30, unit: 'px', default: 8 },
    { group: 'Message box', key: 'gap', type: 'range', label: 'Space between messages', min: 0, max: 30, unit: 'px', default: 6 },
  ],
});
