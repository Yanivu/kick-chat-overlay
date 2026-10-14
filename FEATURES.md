# Writing features

A feature is a folder in `features/`:

```
features/my-feature/
  feature.js     required: runs in the server (settings, message hooks, buttons)
  overlay.js     optional: runs in the OBS overlay (draw things, react to events)
  overlay.css    optional: styles added to the overlay while the feature is on
  assets/        optional: images/sounds, served at /features/my-feature/assets/…
```

Start by copying `features/_template`. Folders starting with `_` are ignored. After adding or editing a feature, click **↻** next to *Features* in the dashboard to reload; no restart is needed. The folder name is the feature's id.

## How a message flows

```
Kick ─► normalize ─► onMessage of every enabled feature (in `order`) ─► overlays + dashboard
                         │ return null → hidden (dashboard shows it dimmed)
Kick events ─► onKickEvent of every enabled feature
```

## feature.js

```js
export default {
  name: 'Shout-outs',                 // shown in the dashboard
  description: 'One sentence.',       // shown under the title
  order: 80,                          // sidebar position and hook order (lower = earlier)
  enabledByDefault: true,
  core: false,                        // true = can't be turned off

  settings: [ /* see "Settings" */ ],
  actions: { /* buttons on the feature's page */ },
  messageActions: { /* buttons on each Live chat message */ },

  start(api) {},                      // turned on (or server started while on)
  stop(api) {},                       // turned off / reloaded: clear timers here
  onChannel(channel, api) {},         // connected to a Kick channel
  onSettings(values, api) {},         // this feature's settings changed
  onMessage(msg, api) { return msg; },// return msg (changed or not), or null to hide it
  onKickEvent(evt, api) {},           // subs, raids, bans, ... (see "Kick events")
};
```

All hooks are optional and may be `async`. If a hook throws, the error is logged and shown on the feature's page, and the overlay keeps running.

### Settings

Each entry becomes a control, and its value is checked and saved automatically.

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

Read values with `api.settings()`; you always get every key, with defaults filled in.

### The `api` object

| | |
|---|---|
| `api.settings()` | current settings values |
| `api.channel()` | connected channel `{ slug, username, channelId, userId, chatroomId, avatar }` or `null` |
| `api.sendMessage(msg, { from })` | add a message to the overlay (goes through the normal pipeline). Pass the Kick event as `from` so test events stay preview-only |
| `api.emit(type, data)` | send a custom event to your `overlay.js` (`onEvent`) |
| `api.setClientData(data)` | state your `overlay.js` gets now **and** whenever OBS reloads (`onData` / `ctx.data`) |
| `api.setStatus(text)` | status line shown on your feature's page (`null` clears it) |
| `api.deleteMessage(id)` / `api.deleteUserMessages(user)` / `api.clearOverlay()` | remove messages from the overlay |
| `api.findMessage(id)` | look up a recent message |
| `api.storage.get(key, fallback)` / `api.storage.set(key, value)` | save small amounts of data across restarts |
| `api.log / warn / error(...)` | print to the server window |

You can `import` helpers from the project, e.g. `import { mapText } from '../../src/parts.js';`. `mapText(parts, fn)` runs `fn(text)` over every text part of a message. Return a string, an array of parts, or `null` for no change.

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
    { type: 'mention', text }, { type: 'link', text },   // added after your hooks run
  ],
  reply: { user, text } | null,
  classes: [],                           // CSS classes added to the message element
  meta: {},                              // free-form; for events: { icon, headline }
  previewOnly,                           // true for dashboard test messages
}
```

To restyle messages, push a class in `onMessage` (`msg.classes.push('vip-glow')`) and style it in `overlay.css`.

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
| `pin` / `unpin` | `message`, `durationSec`, `by` |
| `other` | `name`, `data`: any event Kick sends that isn't handled above |

Every event also has `previewOnly` (true when it came from a dashboard test button).

### Buttons

```js
actions: {
  reset: {
    label: 'Reset counter',
    description: 'tooltip text',
    run(payload, api) { api.storage.set('count', 0); return 'Counter reset'; }, // return text → toast
  },
},
messageActions: {
  shout: {
    label: '📣 Shout-out',
    run(msg, api) { api.emit('shout', { name: msg.user.name }); },
  },
},
```

## overlay.js

Runs in the OBS browser source (and the dashboard preview).

```js
export default {
  init(ctx) {},                       // loaded
  onSettings(settings, ctx) {},       // right after init, and on every settings change
  onMessage(msg, el, ctx) {},         // before a message element is shown; return false to skip it
  onEvent(type, data, ctx) {},        // from api.emit()
  onData(data, ctx) {},               // from api.setClientData()
  destroy(ctx) {},                    // turned off or reloaded: undo what init did
};
```

`ctx` gives you:

| | |
|---|---|
| `ctx.stage` | a full-screen layer for your feature to draw into (cleared on unload) |
| `ctx.chat` | the chat column element |
| `ctx.settings`, `ctx.data` | current settings / client data |
| `ctx.look` | the Appearance settings |
| `ctx.render(msg)` | builds a message element styled like chat |
| `ctx.setVar(name, value)` | sets a CSS variable on the page, e.g. `ctx.setVar('--my-color', s.color)` |
| `ctx.preview` | `true` inside the dashboard preview |

Only use `textContent` (never `innerHTML`) for anything that came from chat.

## Example: sound on new subscriber

`features/sub-sound/feature.js`

```js
export default {
  name: 'Sub sound',
  description: 'Plays a sound in OBS when someone subscribes.',
  settings: [{ key: 'volume', type: 'range', label: 'Volume', min: 0, max: 100, unit: '%', default: 60 }],
  onKickEvent(evt, api) {
    if (['sub', 'resub', 'giftsub'].includes(evt.type)) api.emit('play', { preview: evt.previewOnly });
  },
};
```

`features/sub-sound/overlay.js` (put `ding.mp3` in `features/sub-sound/assets/`)

```js
export default {
  onEvent(type, data, ctx) {
    if (type !== 'play' || (data.preview && !ctx.preview)) return;
    const audio = new Audio('/features/sub-sound/assets/ding.mp3');
    audio.volume = ctx.settings.volume / 100;
    audio.play();
  },
};
```

In OBS, tick **Control audio via OBS** on the browser source to mix the sound.

## More ideas

- **Text-to-speech** for channel point rewards (`onKickEvent` `reward` → `speechSynthesis` in overlay.js)
- **Chat goal bar**: count messages or subs with `api.storage`, draw a bar in `ctx.stage`
- **Word counter / poll**: tally `!vote 1` messages, show results with `api.setClientData`
- **Custom badges** for specific users via `onMessage` → `msg.user.badges.push({ type: 'custom', image: '…', source: 'role' })`
