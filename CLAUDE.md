# Kick Chat Overlay: notes for Claude

OBS browser-source chat overlay for Kick.com, with dashboard + drop-in feature system. **No own server**: OBS loads `public/overlay/index.html` via `…#c=<settings>` link, from disk (`file:///`) or streamer's GitHub Pages site (`https://<user>.github.io/<repo>/`); page connects to Kick itself. Keep both ways working. User docs: README.md (setup, OBS, website), FEATURES.md (feature API). Read those first.

## Run / test

- Open `Dashboard.html` (→ `public/dashboard/index.html`) in Chrome/Edge. Shows live preview iframe of overlay + "Copy OBS link" button.
- `npm test` uses Node built-in test runner (tests/). Imports browser scripts for side effects, reads `globalThis.KO`. Keep green.
- No npm deps on purpose. Node only for tests and `npm run update-badges`.
- Visual checks: drive headless Chrome over DevTools protocol (Page.navigate to `file:///` URL + Page.captureScreenshot). `chrome --screenshot` crashes on this page due to open websocket.

## Architecture

- All browser code **plain scripts, not ES modules**: Chrome blocks module scripts on `file://` pages. Each shared file = IIFE attaching to `globalThis.KO`; features call `KO.register('<id>', {...})` and must wrap code in IIFE (plain scripts share one global scope).
- `public/shared/`: `kick.js` (Pusher connection), `normalize.js` (Kick payloads → messages/events), `parts.js` (text/emote/mention/link parts), `settings.js` (schema validation, link encode/decode), `features.js` (registry + loader), `render.js` (message DOM, textContent only), `badges.js`, `fonts.js`, `testdata.js`.
- `public/overlay/overlay.js`: reads settings from `location.hash` (`c=` base64url JSON, non-default values only; `p=` preview background; `only=<feature id>`), starts/stops features, runs hooks: onMessage → finalizeParts → render → onRender. Re-applies on `hashchange` — that's how dashboard preview updates live.
- Own-source features (`ownSource: true`, so far only `reward-sounds`): `KO.runsHere` keeps them out of chat overlay. Run only on `…#c=…&only=<id>`: nothing else starts, chat hidden (`body.solo`), `applyLook` skipped. Chat link encoded without them; each gets own link.
- Dashboard tabs, one per OBS Browser source: **Chat overlay** (sidebar of non-own-source features, preview, Copy OBS link) and **Reward sounds** (`public/dashboard/sounds.js` row editor, Copy sound link). Copied state per link (`ko.copied`, `ko.copied.reward-sounds`), so each tab gets own "changed" line + stale dot.
- Dashboard ↔ preview iframe: settings via iframe URL hash; test events / clear via `postMessage` (`ko-test` with optional `title`, `ko-clear`); connection status back via `ko-status`; feature results back via `ko-report` (`api.report`, preview only). Test events carry `evt.test = true`.
- Reward sounds tab: ▶ posts `ko-test` to hidden test-player iframe: sound link, no channel, feature forced on, `p=dark`. First `ko-status` from it = features running; tests clicked earlier wait. In preview, feature plays only `evt.test` rewards: real ones play in OBS; playing them in open dashboard too would double on stream. Iframe needs `allow="autoplay *"`. Plain `autoplay` = frame's own origin, which `file://` page never matches, so Chrome blocks sound (verified in headless Chromium, default autoplay policy). While `config.channel` empty, tab shows "No channel set" warning and Copy sound link refuses — sound link without channel never hears redemption.
- Reward sounds settings: `sounds` = `list` of `"<reward title>\t<sound>"` items (`*` = any other reward), written by tab's row editor. `soundUrl` takes name in `features/reward-sounds/sounds/`, Windows/macOS absolute path (→ `file:///`), or http(s)/file links; rejects other schemes and `..`.
- Website: GitHub Pages serves repo root from `main` as-is. `.nojekyll` stops Jekyll; root `index.html` redirects to dashboard like `Dashboard.html`. All paths relative; Kick/7TV/Pusher accept any origin, so same files work on `https://`. `https://` page can't load `file:///` sounds, so Sounds tab warns about PC paths there.
- Uploading sounds (website only, `public/dashboard/github.js`): ⬆ sends file to `features/reward-sounds/sounds/<safe name>` on repo default branch via GitHub contents API. To replace file, lists folder for its sha, asks first. Then polls site URL with HEAD + cache-busting `?v=` until Pages serves it. Key = fine-grained token (Contents: read and write on that repo), kept only in dashboard localStorage (`ko.ghToken`, `ko.ghRepo`), sent only to api.github.com. Never put it in link or settings. Repo guessed from `<owner>.github.io/<repo>/`. ⬆ + upload panel appear only on http(s) pages. Tested in tests/github.test.js with fake fetch, and in Chromium against faked API (Playwright `route`).
- Kick API relay (optional, `worker/src/index.js`, Cloudflare Worker + one SQLite Durable Object `Relay`, no deps, no `cloudflare:` imports so tests/worker.test.js loads it in Node): Kick POSTs `channel.reward.redemption.updated` webhooks to `/webhook`. Worker checks RSA signature + timestamp (bad or missing signature → 401; genuine but older than 5 min → 200 and dropped, so Kick doesn't count a failure), broadcaster id saved at login, repeated message ids (last 500), then sends `{type:'reward', id, title, user, text, status, at}` to every WebSocket on `/events`. Pings get auto-response, so idle OBS sockets don't wake DO. `/login` → `/callback` = OAuth 2.1 + PKCE (state + verifier in short HttpOnly cookie). Refuses any account but `KICK_USERNAME` secret, subscribes once (lists first), saves `{userId, name}`, **never stores token**. `/` = setup/status page, `/status` = JSON with CORS `*` for dashboard's Check relay button, `PUT /dev/channel` works only with `DEV=1` (wrangler dev). Deployed by `.github/workflows/deploy-worker.yml` (wrangler@4 via npx; Cloudflare + Kick keys from repo secrets; Kick ones skipped while empty). A `check` job without an environment gates the `deploy` job: on push without Cloudflare secrets it skips (no failed run/email, no empty environment); manual run without them fails with a clear error. The job's `environment: kick-reward-relay` records the workers.dev URL (grepped from the deploy output) as a GitHub deployment. On the website, the dashboard's `autoFillRelay` reads it with `KO.github.findRelay` (unauthenticated, public repos; no key, since the upload key lacks Deployments permission). It fills `relay` only when the relay's `/status` says ready + logged in, and only once per address (`ko.relayOffered`), so a cleared field stays cleared.
- Reward sounds with relay: `relay` setting (https, or http on localhost) makes feature open `wss://<host>/events` (not in preview), ping every 30 s, reconnect with backoff up to 30 s. Ignores non-test live-feed rewards only while relay is live (socket open + last `hello` named a channel); while connecting, disconnected or not logged in, live feed plays them, so a broken relay never silences sounds. Relay re-sends `hello` to open sockets on login, so they switch over without reconnecting. Skips `rejected`; with `playWhen: 'accepted'` plays only `accepted`; each redemption id plays once (last 200). With relay set, dashboard's no-channel warning + copy refusal off.
- `features/index.js` lists feature folders (page can't list directory).
- Link = only trust boundary: `decodeConfig` + `featureState` coerce every value against schema.

## Kick gotchas (learned the hard way)

- Kick has no official chat API. Overlay uses Pusher key `34bf7a0ff419a2a775b9`, cluster `us2`, hardcoded in `public/shared/kick.js`, because browser can't call Kick's config endpoint (no CORS). If Kick rotates it (console shows `pusher error 4001`), get new one with: `POST https://web.kick.com/api/v1/realtime/channels/{channelId}/chat/connection` body `{"client":{"id":"<uuid>","type":"web"},"capabilities":{"accepted_providers":[{"provider":"pusher"}]}}` from Node/curl. Old widely published key (32cbd69e…) died Oct 2026. Kick also moving to Centrifugo (ask for both providers to see it); that's migration path if Pusher goes away.
- Kick channel API + 7TV allow CORS from any origin, incl. `null` (file://). Pusher accepts any Origin.
- Don't send fake browser User-Agent to kick.com from Node: Cloudflare answers 403.
- Chat events on `chatrooms.{chatroomId}.v2`; gifted subs + rewards on `chatroom_{chatroomId}`; hosts/raids on `chatrooms.{chatroomId}`; Kicks on `channel_{channelId}`. Reward events (`RewardRedeemedEvent`) confirmed live (Dec 2026). Kicks payload fields still inferred from Kick web bundle, not yet seen live; normalize.js reads them defensively.
- Role badges have no image URLs in payloads. `scripts/update-kick-badges.mjs` extracts Kick's own SVG icons into `public/shared/kick-badges/` (adds `xmlns:xlink`, founder badge needs it).
- 7TV: `https://7tv.io/v3/users/kick/{kick user_id}` (404 = no 7TV account).
- Chat payloads have no profile pics. Avatars feature uses `GET https://kick.com/api/v2/channels/{streamer slug}/users/{username}` → `profile_pic` (null = none). Use username, not slug: slugs turn `_` into `-` and 404 there.

- Kick official API (`api.kick.com/public/v1`, OAuth at `id.kick.com`) delivers events **only by webhook**, so needs server: why relay exists.
  - Facts from typed npm clients `@nekiro/kick-api` and `kick-webhook-verify`, since docs.kick.com blocked in cloud sandbox:
    - Event `channel.reward.redemption.updated` v1, payload `{id, user_input, status: pending|accepted|rejected, redeemed_at, reward:{id,title,cost,description}, redeemer, broadcaster}`.
    - Subscribe with `POST /events/subscriptions` `{broadcaster_user_id, events:[{name,version:1}], method:'webhook'}`.
    - Webhook headers `Kick-Event-Message-Id|-Message-Timestamp|-Signature|-Type`. The signature is base64 RSA-SHA256 PKCS#1 v1.5 over `id.timestamp.body`, with the key from `GET /public-key` → `data.public_key`.
  - Token exchange needs `client_secret`.
  - Live feed's `RewardRedeemedEvent` (fields `reward_title`, `username`, `user_input`, `reward_background_color`, on `chatroom_{id}`) matches `kichat.js` and `kick-live-chat`.

## Compatibility

Overlay CSS/JS must run in OBS browser source. OBS 30 ships Chromium 103, so avoid newer CSS like `color-mix()` and `:has()`.

## Right-to-left

Appearance → Text direction (`textDirection`: `ltr` | `rtl` | `auto`). `renderMessage` sets `dir` on every `.msg` row (in `auto`, from `KO.textDir(parts)`, which counts Hebrew/Arabic letters vs others, skips mentions/links; event rows follow headline direction). Message text, reply text, event title get own `dir` so punctuation lands right even in LTR row; mentions, links, reply names get `dir="auto"` or `@` flips to end. `.chat` itself stays LTR so Align left/right keeps physical left/right meaning (bubble placement). Rows align to reading side (`.msg[dir=rtl]` → right); stripes/role edges sit on side text starts from. Use `margin-inline-*` for spacing around names/badges/avatars.

## Status

- History: v1 had local Node server (live dashboard edits, Hide/Spotlight from dashboard). User dropped it so nothing runs in background; Spotlight + dashboard live chat feed went with it.
- OBS accepts the `file:///…#c=…&only=reward-sounds` sound link in a Browser source with "Local file" unticked (confirmed by the live test below). Chat overlay link not yet checked in OBS.
- Reward sounds tested live (Dec 2026): a real redemption through the live feed played in OBS from a downloaded copy (`file://` sound, Control audio via OBS ticked). The first try was silent only because that box was unticked (no fader).
- Kick API relay tested with unit tests + locally under `wrangler dev`, not against real Kick or Cloudflare (both blocked in cloud sandbox). Unverified:
  - exact Kick app settings labels
  - whether skip-queue rewards arrive as `pending` or `accepted`
  - whether subscription survives login token expiring (assumed yes, since tokens not kept)
- Website live: repo public, Pages deployment from `main` succeeded (checked via API). yanivu.github.io itself blocked in cloud sandbox, so nobody opened it from here; uploads against real GitHub API untested.