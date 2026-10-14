# Kick Chat Overlay

A chat overlay for OBS that shows your **Kick.com** chat on stream, with a dashboard to customize it live. Every extra (filters, 7TV emotes, alerts…) is a small **feature** you can turn on or off, and you can add your own at any time by dropping a folder into `features/`.

```
Kick chat ──(websocket)──► local server (start.bat) ──► OBS browser source  (/overlay)
                                     ▲
                                     └── dashboard in your browser or an OBS dock  (/dashboard)
```

## Start it

1. Install **Node.js 22 or newer** (LTS) from [nodejs.org](https://nodejs.org) if you don't have it.
2. Double-click **`start.bat`**. A window opens and the dashboard opens in your browser.
   (Or run `npm start` and open http://localhost:3737/dashboard.)
3. Type your Kick channel name and click **Connect**.

Keep the `start.bat` window open while you stream. Your settings are saved in `data/settings.json`, and the server reconnects to your channel on its own the next time you start it.

## Add it to OBS

1. **Sources → + → Browser**
2. URL: `http://localhost:3737/overlay`
3. Width `400`, height `700` (any size works; chat fills the box).
4. Turn **off** "Shutdown source when not visible", so messages keep arriving while the scene is hidden.

**Dashboard inside OBS (optional):** Docks → Custom Browser Docks… → name `Chat Overlay`, URL `http://localhost:3737/dashboard`.

The **Add to OBS** button in the dashboard has copy buttons for both URLs.

## What's included

| Feature | What it does |
|---|---|
| **Appearance** | Font (any Google Font), size, colors, box/bubble/stripe styles, animations, newest-on-top or bottom, fade-out timer, badges, emote size |
| **Filters** | Hide `!commands`, bots, chosen users, links, very long messages; censor or hide blocked words |
| **7TV emotes** | Your channel's 7TV emote set plus 7TV globals, including zero-width emotes |
| **Highlights** | Highlight mentions of you, keywords, or chosen users; tag first-time chatters; color-code roles |
| **Chat alerts** | Subs, resubs, gifted subs, raids, Kicks and channel point rewards appear as highlighted rows |
| **Mod sync** | Messages deleted on Kick, banned/timed-out users and chat clears disappear from the overlay |
| **Spotlight** | Hover any message in the dashboard's Live chat and click **★ Spotlight** to show it big on stream |
| **Pinned message** | When a message is pinned in Kick chat, it shows as a banner |
| **Custom CSS** | Write your own CSS for complete control (off by default) |

### Dashboard tips

- **Test buttons** under the preview send fake messages, subs, raids and more. They only show in the preview unless you tick *Send tests to OBS too*.
- **Hide** on a Live chat message removes it from the overlay. Messages your filters hid are shown dimmed with a tag saying which feature hid them.
- **Export / Import** saves all your settings to a file, which is handy for backups or for moving to another PC.

## Add your own features

1. Copy `features/_template` to a new folder, e.g. `features/my-feature`.
2. Edit `feature.js` (server side: settings, message hooks, buttons) and optionally `overlay.js` / `overlay.css` (what shows in OBS).
3. Click **↻** next to *Features* in the dashboard. No restart needed.

The dashboard builds the settings page from your feature's `settings` list automatically. If your feature has a bug, the dashboard shows the error and the file/line instead of crashing.

See **[FEATURES.md](FEATURES.md)** for the full API and examples.

## Other options

| Setting | How |
|---|---|
| Different port | `set PORT=4000` before `start.bat` (or `PORT=4000 npm start`) |
| OBS on another computer | `set HOST=0.0.0.0` and use `http://<this-pc-ip>:3737/overlay` in OBS |
| Show a warning in the overlay when the server is down | add `?debug` to the overlay URL (don't use this on stream) |
| Run the tests | `npm test` |
| Refresh Kick's badge icons (if Kick redesigns them) | `npm run update-badges` |

## How it connects to Kick

Kick has no official chat API. Like other chat tools, this app does what Kick's own website does: it looks up your channel at `kick.com/api/v2/channels/<name>`, asks `web.kick.com` for the current realtime credentials, and listens to the public chat channels over a Pusher websocket. It only reads public chat; it never logs in or posts messages.

If Kick changes how this works, only `src/kick.js` (connection) and `src/normalize.js` (message format) should need updates. If chat stops arriving, check the `start.bat` window for errors.

## Project layout

```
server.js            starts everything
start.bat            double-click launcher for Windows
src/
  kick.js            Kick connection (lookup, realtime config, auto-reconnect)
  normalize.js       Kick payloads → clean messages and events
  parts.js           message text → text / emote / mention / link parts
  features.js        loads features/ and runs their hooks
  settings.js        saves and validates settings (data/settings.json)
  app.js             HTTP API, live updates (Server-Sent Events), message pipeline
public/
  overlay/           the OBS page
  dashboard/         the dashboard
  shared/            message rendering used by both
features/            one folder per feature (see FEATURES.md)
tests/               npm test
```
