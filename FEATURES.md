# Writing features

A feature is a folder in `features/`:

```
features/my-feature/
  feature.js     required: settings + hooks
  overlay.css    optional: styles added to the overlay while the feature is on (set css: true)
  assets/        optional: images or sounds, used as ../../features/my-feature/assets/…
```

Start by copying `features/_template`, then add the folder name to `features/index.js`. Folders starting with `_` are never loaded. Refresh the dashboard (F5) and the OBS Browser source to pick up changes.

Everything runs inside the overlay page (in OBS, and in the dashboard preview). The files are plain scripts, not modules, because OBS opens the page straight from disk. Wrap your code in `(() => { ... })();` so your variable names can't clash with other features.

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

All hooks are optional. If one throws, the error goes to the browser console and the overlay keeps running.

### Settings

Each entry becomes a control in the dashboard, and its value is checked automatically.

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

Every field takes `key`, `type`, `label`, `default`, and optionally:

- `group: 'Heading'` puts fields under a heading.
- `help: 'text'` shows a hint under the field.
- `wide: true` makes the field full width.
- `showIf: { key: 'otherKey' }` shows the field only when another field is on. Also accepts `{ key, equals: v }` or `{ key, notEquals: v }`, where `v` may be an array.

Settings are saved in the OBS link, and only values that differ from the default take up space there.

### The `api` object

| | |
|---|---|
| `api.settings()` | current settings values (every key, defaults filled in) |
| `api.channel()` | connected channel `{ slug, username, channelId, userId, chatroomId, avatar }` or `null` |
| `api.sendMessage(msg)` | add a message to chat (it goes through every feature's `onMessage` too) |
| `api.deleteMessage(id)` / `api.deleteUserMessages(user)` / `api.clearOverlay()` | remove messages from the screen |
| `api.stage` | a full-screen layer for your feature to draw into (removed when the feature is turned off) |
| `api.render(msg)` | builds a message element styled like chat |
| `api.setVar(name, value)` | sets a CSS variable on the page, e.g. `api.setVar('--my-color', s.color)` |
| `api.preview` | `true` inside the dashboard preview |
| `api.report(data)` | send `data` to the dashboard (it arrives as a `ko-report` message); does nothing in OBS |
| `api.log(...)` | print to the browser console |

Helpers from the shared scripts are on `KO`, e.g. `KO.mapText(parts, fn)` runs `fn(text)` over every text part of a message (return a string, an array of parts, or `null` for no change).

Only use `textContent` (never `innerHTML`) for anything that came from chat.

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

To restyle messages, push a class in `onMessage` (`msg.classes.push('vip-glow')`) and style it in `overlay.css`.

Every message element has `dir="ltr"` or `dir="rtl"` (Appearance → Text direction can flip rows for Hebrew or Arabic). For spacing next to the name or badges, use `margin-inline-start` / `margin-inline-end` instead of left/right so it follows the row, and target `.msg[dir="rtl"]` for anything else that should mirror. `KO.textDir(parts)` tells you which way a message's text reads (`'rtl'`, `'ltr'`, or `null` for emotes only).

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
| `other` | `name`, `data`: any event Kick sends that isn't handled above |

Events from the dashboard's test buttons also have `test: true`.

## Features with their own Browser source

Set `ownSource: true` for a feature that shouldn't live inside the chat overlay, like **Reward sounds** (`features/reward-sounds`). It then never runs in the chat overlay. Instead it runs on its own link, the overlay page plus `&only=<feature id>`: only that feature starts, and chat is hidden. The chat link leaves out its settings, so editing them doesn't make the chat link out of date. Reward sounds has its own tab in the dashboard, with a Copy link button for this link (see `public/dashboard/sounds.js`). It can also take redemptions from Kick's official API instead of `onKickEvent`: with its **Kick API relay** setting, it opens a WebSocket to the streamer's relay (`worker/`), and then ignores the live feed's `reward` events so nothing plays twice.

## Example: sound on new subscriber

`features/sub-sound/feature.js` (put `ding.mp3` in `features/sub-sound/assets/`, and add `'sub-sound'` to `features/index.js`)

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

In OBS, tick **Control audio via OBS** on the Browser source to mix the sound. This example plays from the chat overlay; the built-in **Reward sounds** feature shows the fuller version: its own Browser source, a queue, file paths and links, and a test button for each sound.

## More ideas

- **Text-to-speech** for channel point rewards (`onKickEvent` `reward` → `speechSynthesis`)
- **Chat goal bar**: count subs during the stream and draw a bar in `api.stage`
- **Custom badges** for specific users via `onMessage` → `msg.user.badges.push({ type: 'custom', image: 'https://…', source: 'role' })`
