# Kick Chat Overlay: notes for Claude

OBS browser-source chat overlay for Kick.com, plus a live dashboard and a drop-in feature system. User docs: README.md (setup, OBS) and FEATURES.md (feature API). Read those first.

## Run / test

- `npm start` → http://localhost:3737/dashboard and /overlay. `PORT`, `HOST`, `DATA_DIR` env vars are supported (use `DATA_DIR` in tests so the user's `data/settings.json` isn't touched).
- `npm test` uses Node's built-in test runner (tests/). Keep it green.
- No npm dependencies on purpose (Node ≥ 22: global fetch/WebSocket). Don't add any without a strong reason.
- Visual checks: drive headless Chrome over the DevTools protocol (Page.navigate + Page.captureScreenshot). `chrome --screenshot` crashes on this page because of the open SSE stream.

## Architecture

Kick websocket → `src/kick.js` → `src/normalize.js` → `src/app.js` pipeline → each enabled feature's `onMessage` (in `order`) → history + SSE broadcast → `public/overlay` (OBS) and `public/dashboard`.
- Features live in `features/<id>/` (`feature.js` server side, optional `overlay.js`/`overlay.css` browser side). `features/_template` is ignored (leading underscore). The dashboard settings UI is generated from each feature's `settings` schema (`public/dashboard/form.js`).
- `public/shared/render.js` renders messages for both overlay and dashboard. Chat text only via textContent, never innerHTML.
- Settings: `data/settings.json` (gitignored), validated by `src/settings.js`.
- API protections in `src/app.js` `checkTrusted`: loopback Host header unless `HOST` is set; non-GET requests need a JSON content-type and a same-origin Origin. Keep these.

## Kick gotchas (learned the hard way)

- Kick has no official chat API. The Pusher key is fetched at runtime from `POST https://web.kick.com/api/v1/realtime/channels/{channelId}/chat/connection` with `accepted_providers: [{provider:'pusher'}]`. The old widely published key (32cbd69e…) stopped working in Oct 2026. Asking for both providers returns Kick's newer Centrifugo server instead; if Kick ever drops Pusher, that's the migration path.
- Don't send a fake browser User-Agent to kick.com: Cloudflare answers 403 "Request blocked by security policy". Node's default UA works.
- Channel lookup: `GET https://kick.com/api/v2/channels/{slug}` (CORS-open). Chat events are on `chatrooms.{chatroomId}.v2`; gifted subs and rewards on `chatroom_{chatroomId}`; hosts/raids on `chatrooms.{chatroomId}`; Kicks on `channel_{channelId}`. Kicks/reward payload fields were inferred from Kick's web bundle and not yet seen live; normalize.js reads them defensively.
- Role badges have no image URLs in payloads. `scripts/update-kick-badges.mjs` (`npm run update-badges`) extracts Kick's own SVG icons from kick.com's JS bundles into `public/shared/kick-badges/`. It adds `xmlns:xlink` (the founder badge breaks without it). Sub-gifter tiers are in `public/shared/badges.js`.
- 7TV: `https://7tv.io/v3/users/kick/{kick user_id}` (404 = no 7TV account).

## Compatibility

Overlay CSS/JS must run in OBS's browser source. OBS 30 ships Chromium 103, so avoid newer CSS such as `color-mix()` and `:has()` in overlay files.

## Open decisions / next steps

- The user doesn't want to launch `start.bat` manually. Measured cost of the Node server: ~56–65 MB RAM, ~0% CPU. Proposed options: (1) an OBS script that starts the server hidden when OBS opens and stops it on exit (user leaning this way), (2) hidden autostart at Windows login, (3) a serverless rewrite (overlay connects to Kick directly; loses dashboard Hide/Spotlight and live editing). Not decided yet.
- OBS was not installed on the original dev PC, so nothing OBS-specific has been tested inside OBS yet.
