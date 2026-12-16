# Kick Chat Overlay: notes for Claude

OBS browser-source chat overlay for Kick.com with a dashboard and a drop-in feature system. **No server of our own**: OBS loads `public/overlay/index.html` via a `…#c=<settings>` link, either from disk (`file:///`) or from the streamer's GitHub Pages site (`https://<user>.github.io/<repo>/`), and the page connects to Kick itself. Everything has to keep working both ways. User docs: README.md (setup, OBS, website) and FEATURES.md (feature API). Read those first.

## Run / test

- Open `Dashboard.html` (→ `public/dashboard/index.html`) in Chrome/Edge. It shows a live preview iframe of the overlay and the "Copy OBS link" button.
- `npm test` uses Node's built-in test runner (tests/). It imports the browser scripts for their side effects and reads `globalThis.KO`. Keep it green.
- No npm dependencies on purpose. Node is only for tests and `npm run update-badges`.
- Visual checks: drive headless Chrome over the DevTools protocol (Page.navigate to the `file:///` URL + Page.captureScreenshot). `chrome --screenshot` crashes on this page because of the open websocket.

## Architecture

- All browser code is **plain scripts, not ES modules**: Chrome blocks module scripts on `file://` pages. Each shared file is an IIFE that attaches to `globalThis.KO`; features call `KO.register('<id>', {...})` and must wrap their code in an IIFE (plain scripts share one global scope).
- `public/shared/`: `kick.js` (Pusher connection), `normalize.js` (Kick payloads → messages/events), `parts.js` (text/emote/mention/link parts), `settings.js` (schema validation, link encode/decode), `features.js` (registry + loader), `render.js` (message DOM, textContent only), `badges.js`, `fonts.js`, `testdata.js`.
- `public/overlay/overlay.js`: reads settings from `location.hash` (`c=` base64url JSON with only non-default values, `p=` preview background, `only=<feature id>`), starts/stops features, runs hooks: onMessage → finalizeParts → render → onRender. Re-applies on `hashchange`, which is how the dashboard preview updates live.
- Own-source features (`ownSource: true`, so far only `reward-sounds`): `KO.runsHere` keeps them out of the chat overlay. They run only on `…#c=…&only=<id>`, where nothing else starts, chat is hidden (`body.solo`) and `applyLook` is skipped. The chat link is encoded without them, and each gets its own link.
- Dashboard tabs, one per OBS Browser source: **Chat overlay** (sidebar of non-own-source features, preview, Copy OBS link) and **Reward sounds** (`public/dashboard/sounds.js` row editor, Copy sound link). Copied state is per link (`ko.copied`, `ko.copied.reward-sounds`), so each tab gets its own "changed" line and stale dot.
- Dashboard ↔ preview iframe: settings via the iframe's URL hash; test events / clear via `postMessage` (`ko-test` with optional `title`, `ko-clear`); connection status back via `ko-status`; feature results back via `ko-report` (`api.report`, preview only). Test events carry `evt.test = true`.
- Reward sounds tab: ▶ posts `ko-test` to a hidden test-player iframe: the sound link with no channel, the feature forced on, and `p=dark`. The first `ko-status` from it means its features are running, and tests clicked before that wait. In preview the feature plays only `evt.test` rewards: real ones play in OBS, and also playing them in an open dashboard would come through twice on stream. The iframe needs `allow="autoplay *"`. Plain `autoplay` means the frame's own origin, which a `file://` page never matches, so Chrome blocks the sound (verified in headless Chromium with its default autoplay policy). While `config.channel` is empty the tab shows a "No channel set" warning and Copy sound link refuses, because a sound link without a channel never hears a redemption.
- Reward sounds settings: `sounds` is a `list` of `"<reward title>\t<sound>"` items (`*` = any other reward), written by the tab's row editor. `soundUrl` takes a name in `features/reward-sounds/sounds/`, a Windows/macOS absolute path (→ `file:///`), or http(s)/file links, and rejects other schemes and `..`.
- Website: GitHub Pages serves the repo root from `main` as-is. `.nojekyll` stops Jekyll from processing it, and the root `index.html` redirects to the dashboard like `Dashboard.html` does. Everything uses relative paths, and Kick/7TV/Pusher accept any origin, so the same files work on `https://`. An `https://` page can't load `file:///` sounds, so the Sounds tab warns about PC paths there.
- Uploading sounds (website only, `public/dashboard/github.js`): ⬆ sends the file to `features/reward-sounds/sounds/<safe name>` on the repo's default branch through the GitHub contents API. To replace a file it lists the folder for its sha and asks first. Then it polls the site URL with HEAD and a cache-busting `?v=` until Pages serves it. The key is a fine-grained token (Contents: read and write on that repo), kept only in the dashboard's localStorage (`ko.ghToken`, `ko.ghRepo`) and sent only to api.github.com. Never put it in a link or settings. The repo is guessed from `<owner>.github.io/<repo>/`. ⬆ and the upload panel only appear on http(s) pages. Tested in tests/github.test.js with a fake fetch, and in Chromium against a faked API (Playwright `route`).
- Kick API relay (optional, `worker/src/index.js`, Cloudflare Worker + one SQLite Durable Object `Relay`, no deps, no `cloudflare:` imports so tests/worker.test.js loads it in Node): Kick POSTs `channel.reward.redemption.updated` webhooks to `/webhook`. The worker checks the RSA signature and timestamp, the broadcaster id saved at login, and repeated message ids (last 500), then sends `{type:'reward', id, title, user, text, status, at}` to every WebSocket on `/events`. Pings get an auto-response, so idle OBS sockets don't wake the DO. `/login` → `/callback` is OAuth 2.1 + PKCE (state and verifier in a short HttpOnly cookie). It refuses any account but the `KICK_USERNAME` secret, subscribes once (it lists first), saves `{userId, name}`, and **never stores the token**. `/` is a setup/status page, `/status` is JSON with CORS `*` for the dashboard's Check relay button, and `PUT /dev/channel` works only with `DEV=1` (wrangler dev). Deployed by `.github/workflows/deploy-worker.yml` (wrangler@4 via npx; Cloudflare and Kick keys come from repo secrets; Kick ones are skipped while empty).
- Reward sounds with a relay: the `relay` setting (https, or http on localhost) makes the feature open `wss://<host>/events` (not in preview), ping every 30 s, and reconnect with backoff up to 30 s. It then ignores non-test live-feed rewards. It skips `rejected`; with `playWhen: 'accepted'` it plays only `accepted`; each redemption id plays once (last 200). With a relay set, the dashboard's no-channel warning and copy refusal are off.
- `features/index.js` lists the feature folders (a page can't list a directory).
- The link is the only trust boundary: `decodeConfig` + `featureState` coerce every value against the schema.

## Kick gotchas (learned the hard way)

- Kick has no official chat API. The overlay uses Pusher key `34bf7a0ff419a2a775b9`, cluster `us2`, hardcoded in `public/shared/kick.js`, because the browser can't call Kick's config endpoint (no CORS). If Kick rotates it (console shows `pusher error 4001`), get the new one with: `POST https://web.kick.com/api/v1/realtime/channels/{channelId}/chat/connection` body `{"client":{"id":"<uuid>","type":"web"},"capabilities":{"accepted_providers":[{"provider":"pusher"}]}}` from Node/curl. The old widely published key (32cbd69e…) died in Oct 2026. Kick is also moving to Centrifugo (ask for both providers to see it); that's the migration path if Pusher goes away.
- Kick's channel API and 7TV both allow CORS from any origin, including `null` (file://). Pusher accepts any Origin.
- Don't send a fake browser User-Agent to kick.com from Node: Cloudflare answers 403.
- Chat events are on `chatrooms.{chatroomId}.v2`; gifted subs and rewards on `chatroom_{chatroomId}`; hosts/raids on `chatrooms.{chatroomId}`; Kicks on `channel_{channelId}`. Kicks/reward payload fields were inferred from Kick's web bundle and not yet seen live; normalize.js reads them defensively.
- Role badges have no image URLs in payloads. `scripts/update-kick-badges.mjs` extracts Kick's own SVG icons into `public/shared/kick-badges/` (adds `xmlns:xlink`, which the founder badge needs).
- 7TV: `https://7tv.io/v3/users/kick/{kick user_id}` (404 = no 7TV account).
- Chat payloads have no profile pictures. The Avatars feature uses `GET https://kick.com/api/v2/channels/{streamer slug}/users/{username}` → `profile_pic` (null = none). Use the username, not the slug: slugs turn `_` into `-` and 404 there.

- Kick's official API (`api.kick.com/public/v1`, OAuth at `id.kick.com`) delivers events **only by webhook**, so it needs a server: that's why the relay exists.
  - Facts taken from the typed npm clients `@nekiro/kick-api` and `kick-webhook-verify`, because docs.kick.com is blocked in the cloud sandbox:
    - Event `channel.reward.redemption.updated` v1, payload `{id, user_input, status: pending|accepted|rejected, redeemed_at, reward:{id,title,cost,description}, redeemer, broadcaster}`.
    - Subscribe with `POST /events/subscriptions` `{broadcaster_user_id, events:[{name,version:1}], method:'webhook'}`.
    - Webhook headers `Kick-Event-Message-Id|-Message-Timestamp|-Signature|-Type`. The signature is base64 RSA-SHA256 PKCS#1 v1.5 over `id.timestamp.body`, with the key from `GET /public-key` → `data.public_key`.
  - The token exchange needs `client_secret`.
  - The live feed's `RewardRedeemedEvent` (fields `reward_title`, `username`, `user_input`, `reward_background_color`, on `chatroom_{id}`) matches `kichat.js` and `kick-live-chat`.

## Compatibility

Overlay CSS/JS must run in OBS's browser source. OBS 30 ships Chromium 103, so avoid newer CSS such as `color-mix()` and `:has()`.

## Right-to-left

Appearance → Text direction (`textDirection`: `ltr` | `rtl` | `auto`). `renderMessage` sets `dir` on every `.msg` row (in `auto`, from `KO.textDir(parts)`, which counts Hebrew/Arabic letters vs others and skips mentions/links; event rows go by their headline's direction). The message text, reply text and event title also get their own `dir` so punctuation lands correctly even in an LTR row; mentions, links and reply names get `dir="auto"` or the `@` flips to the end. `.chat` itself stays LTR so Align left/right keeps meaning physical left/right (bubble placement). Rows align to their reading side (`.msg[dir=rtl]` → right), and stripes/role edges sit on the side the text starts from. Use `margin-inline-*` for spacing around names/badges/avatars.

## Status

- History: v1 had a local Node server (live dashboard edits, Hide/Spotlight from the dashboard). The user chose to drop it so nothing has to run in the background; Spotlight and the dashboard's live chat feed went with it.
- Not yet tested inside real OBS (OBS wasn't installed on the dev PC): confirm OBS accepts the `file:///…#c=` URL in a Browser source with "Local file" unticked.
- Reward sounds not yet tested with a real Kick redemption (the `RewardRedeemedEvent` shape is still inferred) or in OBS (`file://` audio, "Control audio via OBS"). The user's first try in OBS played nothing: OBS showed no Reward sounds fader (Control audio via OBS off, or the source not in the live scene).
- The Kick API relay is tested with unit tests and locally under `wrangler dev`, but not against real Kick or Cloudflare (both are blocked in the cloud sandbox). Unverified:
  - the exact Kick app settings labels
  - whether skip-queue rewards arrive as `pending` or `accepted`
  - whether a subscription survives the login token expiring (we assume it does, since tokens aren't kept)
- The website is live: the repo is public, and the Pages deployment from `main` succeeded (checked through the API). yanivu.github.io itself is blocked in the cloud sandbox, so nobody has opened it from here, and uploads against the real GitHub API aren't tested yet.
