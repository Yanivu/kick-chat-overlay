# Writing features

Feature = folder in `features/`:

```
features/my-feature/
  feature.js     required: settings + hooks
  overlay.css    optional: styles added to the overlay while the feature is on (set css: true)
  assets/        optional: images or sounds, used as ../../features/my-feature/assets/…
```

Start by copying `features/_template`, then add folder name to `features/index.js`. Folders starting with `_` never loaded. Refresh dashboard (F5) and OBS Browser source to pick up changes.

Everything runs inside overlay page (in OBS, and in dashboard preview). Files are plain scripts, not modules, because OBS opens page straight from disk. Wrap code in `(() => { ... })();` so variable names can't clash with other features.

## How a message flows

```
Kick ─► normalize ─► onMessage of every enabled feature (in `order`) ─► onRender ─► screen
                         │ return null → hidden
Kick events ─► onKickEvent of every enabled feature
```

## feature.js

```js
(() => {
  KO.register('shout-outs', {          // must match the folder name
    name: 'Shout-outs',                // shown in the dashboard
    description: 'One sentence.',
    order: 80,                         // sidebar position and hook order (lower = earlier)
    enabledByDefault: true,
    css: false,                        // true = load overlay.css from this folder
    ownSource: false,                  // true = runs in its own OBS Browser source, not the chat overlay (see below)
    settings: [ /* see "Settings" */ ],

    start(api) {},                     // turned on (or overlay loaded)
    stop(api) {},                      // turned off: undo anything you added to the page
    onSettings(values, api) {},        // right after start, and whenever settings change
    onChannel(channel, api) {},        // connected to a Kick channel
    onMessage(msg, api) { return msg; },// return msg (changed or not), or null to hide it
    onRender(msg, el, api) {},         // message element about to appear; return false to skip it
    onKickEvent(evt, api) {},          // subs, raids, bans, ... (see "Kick events")
  });
})();
```

All hooks optional. If one throws, error goes to browser console, overlay keeps running.

### Settings

Each entry becomes dashboard control; value checked automatically.

| type | control | extra keys |
|---|---|---|
| `toggle` | switch | |
| `text` | one-line input | `placeholder` |
| `textarea` | multi-line input | `rows`, `placeholder` |
| `number` | number box | `min`, `max`, `step` |
| `range` | slider | `min`, `max`, `step`, `unit`, `zeroLabel` (text shown at 0) |
| `color` | color picker | |
| `select` | dropdown | `options: ['a', 'b']` or `[{ value, label }]` |
| `list` | textarea, one item per line → array of strings | `placeholder` |

Every field takes `key`, `type`, `label`, `default`, optionally:

- `group: 'Heading'` puts fields under heading.
- `help: 'text'` shows hint under field.
- `wide: true` makes field full width.
- `showIf: { key: 'otherKey' }` shows field only when other field on. Also accepts `{ key, equals: v }` or `{ key, notEquals: v }`; `v` may be array.

Settings saved in OBS link; only non-default values take space there.

### The `api` object

| | |
|---|---|
| `api.settings()` | current settings values (every key, defaults filled in) |
| `api.channel()` | connected channel `{ slug, username, channelId, userId, chatroomId, avatar }` or `null` |
| `api.sendMessage(msg)` | add message to chat (goes through every feature's `onMessage` too) |
| `api.deleteMessage(id)` / `api.deleteUserMessages(user)` / `api.clearOverlay()` | remove messages from screen |
| `api.stage` | full-screen layer for feature to draw into (removed when feature turned off) |
| `api.render(msg)` | builds message element styled like chat |
| `api.setVar(name, value)` | sets CSS variable on page, e.g. `api.setVar('--my-color', s.color)` |
| `api.preview` | `true` inside dashboard preview |
| `api.report(data)` | send `data` to dashboard (arrives as `ko-report` message); no-op in OBS |
| `api.log(...)` | print to browser console |

Shared-script helpers on `KO`, e.g. `KO.mapText(parts, fn)` runs `fn(text)` over every text part of message (return string, array of parts, or `null` for no change).

Only use `textContent` (never `innerHTML`) for anything from chat.

### Messages

```js
{
  id, kind: 'chat' | 'event', event,    // event: 'sub', 'giftsub', ... when kind is 'event'
  time,                                  // ms timestamp
  user: { id, name, slug, color, roles: ['moderator', 'vip', ...], badges: [...] },
  text,                                  // raw text (Kick emotes look like [emote:123:name])
  parts: [                               // what gets rendered; change this to change the output
    { type: 'text', text },
    { type: 'emote', name, url, provider, zeroWidth },
    { type: 'mention', text }, { type: 'link', text },   // added after onMessage hooks run
  ],
  reply: { user, text } | null,
  classes: [],                           // CSS classes added to the message element
  meta: {},                              // free-form; for events: { icon, headline }
}
```

To restyle messages, push class in `onMessage` (`msg.classes.push('vip-glow')`), style it in `overlay.css`.

Every message element has `dir="ltr"` or `dir="rtl"` (Appearance → Text direction can flip rows for Hebrew or Arabic). For spacing next to name or badges, use `margin-inline-start` / `margin-inline-end` instead of left/right so it follows row; target `.msg[dir="rtl"]` for anything else that should mirror. `KO.textDir(parts)` tells which way message text reads (`'rtl'`, `'ltr'`, or `null` for emotes only).

### Kick events (`onKickEvent`)

| `evt.type` | fields |
|---|---|
| `sub` | `user`, `months` |
| `resub` | `user`, `months`, `text` |
| `giftsub` | `user` (gifter), `count`, `recipients` |
| `host` | `user` (raider), `viewers`, `text` |
| `kicks` | `user`, `amount`, `giftName`, `text` |
| `reward` | `user`, `title`, `text` (viewer input), `color` |
| `delete` | `messageId` |
| `ban` / `unban` | `user`, `permanent`, `expiresAt`, `by` |
| `clear` | |
| `other` | `name`, `data`: any Kick event not handled above |

Dashboard test-button events also have `test: true`.

## Features with their own Browser source

Set `ownSource: true` for feature that shouldn't live inside chat overlay, like **Reward sounds** (`features/reward-sounds`). Then never runs in chat overlay. Runs on own link instead: overlay page plus `&only=<feature id>` — only that feature starts, chat hidden. Chat link leaves out its settings, so editing them doesn't make chat link stale. Reward sounds has own dashboard tab with Copy link button for this link (see `public/dashboard/sounds.js`). Can also take redemptions from Kick's official API instead of `onKickEvent`: with **Kick API relay** setting, opens WebSocket to streamer's relay (`worker/`), then ignores live feed's `reward` events while relay is live (connected + logged in to Kick) so nothing plays twice; otherwise live feed keeps playing them.

## Example: sound on new subscriber

`features/sub-sound/feature.js` (put `ding.mp3` in `features/sub-sound/assets/`, add `'sub-sound'` to `features/index.js`)

```js
(() => {
  KO.register('sub-sound', {
    name: 'Sub sound',
    description: 'Plays a sound when someone subscribes.',
    settings: [{ key: 'volume', type: 'range', label: 'Volume', min: 0, max: 100, unit: '%', default: 60 }],
    onKickEvent(evt, api) {
      if (!['sub', 'resub', 'giftsub'].includes(evt.type)) return;
      const audio = new Audio('../../features/sub-sound/assets/ding.mp3');
      audio.volume = api.settings().volume / 100;
      audio.play();
    },
  });
})();
```

In OBS, tick **Control audio via OBS** on Browser source to mix sound. This example plays from chat overlay; built-in **Reward sounds** feature shows fuller version: own Browser source, queue, file paths and links, test button per sound.

## More ideas

- **Text-to-speech** for channel point rewards (`onKickEvent` `reward` → `speechSynthesis`)
- **Chat goal bar**: count subs during stream, draw bar in `api.stage`
- **Custom badges** for specific users via `onMessage` → `msg.user.badges.push({ type: 'custom', image: 'https://…', source: 'role' })`