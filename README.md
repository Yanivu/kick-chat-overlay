# Kick Chat Overlay

OBS chat overlay showing **Kick.com** chat on stream, plus dashboard to customize. Nothing runs in background: overlay connects to Kick itself, whether OBS opens it from your website (free, GitHub Pages) or straight from this folder. Every extra (filters, 7TV emotes, alerts…) is small **feature** you toggle on/off; add your own anytime.

## Put it on your own website (free)

GitHub Pages hosts repo as website: no files needed on PC, and dashboard can upload reward sounds. Do once:

1. Repo must be **public** (or have GitHub Pro): on github.com, open repo → **Settings** → **General** → *Danger Zone* → **Change visibility** → Public. No passwords or keys in it.
2. **Settings** → **Pages** → *Build and deployment*: Source **Deploy from a branch**, Branch **main**, folder **/ (root)**, **Save**.
3. After minute or two, dashboard lives at **`https://<your GitHub name>.github.io/kick-chat-overlay/`**. Use that from now on; copy OBS links from there.

Settings from PC dashboard don't move over automatically. To bring chat settings: take old chat OBS link, keep everything from `#c=` on, put `https://<your GitHub name>.github.io/kick-chat-overlay/public/dashboard/index.html` in front. Website dashboard opens with those settings. Then copy new OBS link into OBS. Re-upload reward sounds from PC folder with ⬆.

When repo changes on GitHub (e.g. new feature), website updates itself within minute or two.

## Set it up

1. Open your website (above), or double-click **`Dashboard.html`** in this folder. Chrome or Edge best.
2. Type Kick channel name, click **Set channel**. Preview starts showing chat.
3. Change anything; preview updates live.
4. Click **Copy OBS link**.
5. In OBS: **Sources → + → Browser**. Leave **Local file** unticked, paste link into **URL**, set width `400`, height `700`.

**Changed settings later?** Copy link again, paste over old one in Browser source (double-click source in OBS). Settings live inside link, so dashboard shows orange notice until you do.

Link from website works on any PC. Link from `Dashboard.html` points to this folder on this PC: if OBS runs on different computer, put folder on that computer and open `Dashboard.html` there.

## Reward sounds

Play sound when viewer redeems channel point reward. Sounds get own Browser source in OBS, so they keep playing when chat hidden and get own Audio Mixer fader.

1. Get sounds in:
   - **On your website:** press **⬆** next to reward, pick sound file (mp3, wav, ogg…). Uploads to website, ready ~minute later; row tells you when. First time, dashboard asks for GitHub key to allow upload. *Upload to your website* (right of tab) walks you through making one; it can only change this repo, kept only in that browser.
   - **From this folder:** put files in **`features/reward-sounds/sounds/`** (`ding.wav` is sample), type file name. Full path (`C:\Sounds\boom.mp3`) works too, but only from `Dashboard.html`: website can't play files from your PC.
   - `https://` link to online sound works either way.
2. On **Reward sounds** tab, type each reward name exactly as on Kick next to its sound. **▶** plays it right there, same as OBS, and reports if file not found. *Any other reward* = optional sound for unlisted rewards.
3. Set channel at top if not done (sound link listens to it), then click **Copy sound link** (top right of tab).
4. In OBS: **Sources → + → Browser**, name it "Reward sounds". Leave **Local file** unticked, paste link into **URL**, tick **Control audio via OBS**. Any size; nothing shows on screen.
5. OBS only plays sound from sources in live scene, so add source to each scene needing sounds (**Sources → + → Browser → Add Existing**). To hear sounds yourself, open **Edit → Advanced Audio Properties**, set source's Audio Monitoring to **Monitor and Output**.

Real redemptions play only in OBS, never in dashboard, so no double sound while dashboard open. To test for real, redeem reward from second Kick account. Like chat link, copy sound link again after changing sounds.

**Sound doesn't play?**
1. OBS **Audio Mixer** must show **Reward sounds** fader. If not, open source properties, tick **Control audio via OBS**. Also check source is in live scene, eye icon on.
2. Fader moves but silent? Normal: OBS sends it to stream, not speakers. Set Audio Monitoring to **Monitor and Output** (step 5 above).
3. Fader doesn't move: check reward name on Reward sounds tab exactly matches Kick, and channel was set when copying sound link (or relay, below).

## Reward sounds through Kick's official API

Optional. Default: reward sounds follow Kick's live chat feed, no setup. Alternative: get redemptions from Kick's official API. That's Kick's supported route, and lets queued rewards play only once mod accepts them. Kick only sends these to server, so run small free one on Cloudflare ("worker", in `worker/`). GitHub repo deploys it for you. ~15 minutes, once:

1. **Cloudflare:** make free account at cloudflare.com, open **Workers & Pages** once. If asked to choose `workers.dev` subdomain, choose one. Then go **My Profile → API Tokens → Create Token**, use **Edit Cloudflare Workers** template, copy token. Also copy **Account ID** from Workers & Pages page.
2. **GitHub:** in overlay repo, go **Settings → Secrets and variables → Actions → New repository secret**, add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Open repo **Actions** tab, choose **Deploy worker**, click **Run workflow**. When done, *Deploy* step log shows relay address, like `https://kick-reward-relay.you.workers.dev`. Open it: page lists what's still missing.
4. **Kick:** go **Settings → Developer**, create app. Paste **Redirect URL** and **Webhook URL** from relay page, turn webhooks on, tick scopes **Read user information**, **Subscribe to events**, **Read channel rewards**. Copy app's **Client ID** and **Client Secret**.
5. **GitHub** again: add secrets `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, `KICK_USERNAME` (your Kick username). Run **Deploy worker** again.
6. Open relay page, click **Log in with Kick**. Subscribes channel to reward redemptions. Only account in `KICK_USERNAME` can do this; login not kept.
7. **Dashboard → Reward sounds:** on your website, **Kick API relay** fills in by itself once step 6 is done (reload the page). From `Dashboard.html`, paste the relay address yourself; it's also on your repository page under **Environments → kick-reward-relay**. Click **Check relay**, then **Copy sound link** and paste it over the old link in your OBS Reward sounds source.

Relay page shows how many sound sources listening and last redemption received — useful when something doesn't play. Keep your channel set too: if relay is down or not logged in, sounds fall back to live feed. Remove address from **Kick API relay** (and copy link again) to return to live feed for good.

## What's included

| Feature | What it does |
|---|---|
| **Appearance** | Font (any Google Font), size, colors, box/bubble/stripe styles, animations, newest-on-top or bottom, fade-out timer, badges, emote size, right-to-left chat for Hebrew/Arabic (whole overlay or per message) |
| **Filters** | Hide `!commands`, bots, chosen users, links, very long messages; censor or hide blocked words |
| **7TV emotes** | Channel's 7TV emote set plus 7TV globals, incl. zero-width emotes |
| **Highlights** | Highlight mentions of you, keywords, or chosen users; tag first-time chatters; color-code roles |
| **Avatars** | Each chatter's Kick profile picture next to name, or first letter if none (off by default) |
| **Chat alerts** | Subs, resubs, gifted subs, raids, Kicks and channel point rewards show as highlighted rows, worded in any language |
| **Reward sounds** | Chosen sound per channel point reward, from own Browser source (see above) |
| **Mod sync** | Messages deleted on Kick, banned/timed-out users and chat clears vanish from overlay |
| **Custom CSS** | Write own CSS for full control (off by default) |

**Test buttons** under preview send fake messages, subs, raids, more. Appear only in preview, never in OBS.

Role badges use Kick's own icons; gift-sub badges change with gift count, like on Kick.

## Add your own features

1. Copy `features/_template` to new folder, e.g. `features/my-feature`.
2. Edit its `feature.js` (and `overlay.css` for styles).
3. Add folder name to `features/index.js`.
4. Refresh dashboard (F5), and refresh Browser source in OBS.

Dashboard builds settings page from feature's `settings` list automatically. Buggy feature shows error instead of breaking overlay. See **[FEATURES.md](FEATURES.md)** for full guide.

## Good to know

- **Troubleshooting:** right-click Browser source in OBS → **Interact** shows overlay; dashboard preview behaves same, so problems usually show there first. Press F12 in dashboard to see errors.
- **Kick changes:** overlay listens to same public chat feed Kick's website uses (only reward sounds can use official API, via relay above). If chat stops arriving, Kick probably changed something; see `CLAUDE.md` for what to update.
- **Node.js** only needed for development: `npm test` runs tests, `npm run update-badges` re-downloads Kick badge icons if Kick redesigns them.

## Project layout

```
Dashboard.html       shortcut to the dashboard (index.html does the same on the website)
public/
  overlay/           the page OBS shows (chat, or with &only=… a feature's own source)
  dashboard/         the dashboard
  shared/            Kick connection, message parsing, settings, rendering
features/            one folder per feature, plus index.js listing them
worker/              optional Cloudflare relay for Kick's official reward API
tests/               npm test
```
