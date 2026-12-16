# Kick Chat Overlay

A chat overlay for OBS that shows your **Kick.com** chat on stream, with a dashboard to customize it. Nothing needs to run in the background: the overlay connects to Kick by itself, whether OBS opens it from your own website (free, on GitHub Pages) or straight from this folder. Every extra (filters, 7TV emotes, alerts…) is a small **feature** you can turn on or off, and you can add your own anytime.

## Put it on your own website (free)

GitHub Pages can host this repository as a website, so you don't need the files on your PC, and you can upload reward sounds from the dashboard. Do this once:

1. The repository has to be **public** (or you need GitHub Pro): on github.com, open the repository → **Settings** → **General** → *Danger Zone* → **Change visibility** → Public. There are no passwords or keys in it.
2. **Settings** → **Pages** → *Build and deployment*: Source **Deploy from a branch**, Branch **main**, folder **/ (root)**, **Save**.
3. After a minute or two, your dashboard is at **`https://<your GitHub name>.github.io/kick-chat-overlay/`**. Use that from now on, and copy the OBS links from there.

Settings from a dashboard you used on your PC don't move over by themselves. To bring your chat settings along, take your old chat OBS link, keep everything from `#c=` on, and put `https://<your GitHub name>.github.io/kick-chat-overlay/public/dashboard/index.html` in front of it. The website's dashboard opens with those settings. Then copy the new OBS link into OBS. Reward sounds from your PC folder need uploading again with ⬆.

When this repository changes on GitHub (for example, a new feature), the website updates by itself within a minute or two.

## Set it up

1. Open your website (see above), or double-click **`Dashboard.html`** in this folder. Chrome or Edge work best.
2. Type your Kick channel name and click **Set channel**. The preview starts showing your chat.
3. Change anything you like; the preview updates as you go.
4. Click **Copy OBS link**.
5. In OBS: **Sources → + → Browser**. Leave **Local file** unticked, paste the link into **URL**, set width `400` and height `700`.

**Changed settings later?** Copy the link again and paste it over the old one in the Browser source (double-click the source in OBS). Your settings live inside the link, so the dashboard shows an orange notice until you do.

A link copied from your website works on any PC. A link copied from `Dashboard.html` points to this folder on this PC: if OBS runs on a different computer, put this folder on that computer and open `Dashboard.html` there.

## Reward sounds

Play a sound when a viewer redeems one of your channel point rewards. The sounds have their own Browser source in OBS, so they keep playing when chat is hidden and get their own fader in the Audio Mixer.

1. Get your sounds in:
   - **On your website:** press **⬆** next to a reward and pick a sound file (mp3, wav, ogg…). It's uploaded to your website and ready about a minute later; the row tells you when. The first time, the dashboard asks for a GitHub key so it's allowed to upload. *Upload to your website* (on the right of the tab) walks you through making one; it can only change this repository, and it's kept only in that browser.
   - **From this folder:** put the files in **`features/reward-sounds/sounds/`** (`ding.wav` is a sample) and type the file name. A full path (`C:\Sounds\boom.mp3`) works too, but only from `Dashboard.html`: a website isn't allowed to play files from your PC.
   - An `https://` link to a sound online works either way.
2. On the **Reward sounds** tab, type each reward's name exactly as it is on Kick next to its sound. **▶** plays it right there, the same way OBS will, and tells you if the file can't be found. *Any other reward* is an optional sound for rewards you didn't list.
3. Set your channel at the top if you haven't (the sound link listens to it), then click **Copy sound link** (top right on that tab).
4. In OBS: **Sources → + → Browser**, name it "Reward sounds". Leave **Local file** unticked, paste the link into **URL**, and tick **Control audio via OBS**. Any size works; nothing shows on screen.
5. OBS only plays sound from sources in the scene that's live, so add the source to each scene where you want sounds (**Sources → + → Browser → Add Existing**). To hear the sounds yourself, open **Edit → Advanced Audio Properties** and set the source's Audio Monitoring to **Monitor and Output**.

Real redemptions only play in OBS, never in the dashboard, so you don't hear them twice while the dashboard is open. To try it for real, redeem a reward from a second Kick account. Like the chat link, copy the sound link again after changing sounds.

**Sound doesn't play?**
1. OBS's **Audio Mixer** must show a **Reward sounds** fader. If it doesn't, open the source's properties and tick **Control audio via OBS**. Also check that the source is in the scene that's live, with its eye icon on.
2. The fader moves but you hear nothing? That's normal: OBS sends it to the stream, not your speakers. Set its Audio Monitoring to **Monitor and Output** (step 5 above).
3. The fader doesn't move: check that the reward's name on the Reward sounds tab is exactly the one on Kick, and that a channel was set when you copied the sound link (or a relay, below).

## Reward sounds through Kick's official API

Optional. By default, reward sounds follow Kick's live chat feed, which needs nothing set up. You can get redemptions from Kick's official API instead. That's Kick's supported route, and it lets queued rewards play only once a mod accepts them. Kick only sends these to a server, so you run a small free one on Cloudflare (a "worker", in `worker/`). Your GitHub repository deploys it for you. It takes about 15 minutes, once:

1. **Cloudflare:** make a free account at cloudflare.com and open **Workers & Pages** once. If it asks you to choose a `workers.dev` subdomain, choose one. Then go to **My Profile → API Tokens → Create Token**, use the **Edit Cloudflare Workers** template, and copy the token. Also copy your **Account ID**, shown on the Workers & Pages page.
2. **GitHub:** in your overlay repository, go to **Settings → Secrets and variables → Actions → New repository secret** and add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Open the repository's **Actions** tab, choose **Deploy worker**, and click **Run workflow**. When it finishes, the log of its *Deploy* step shows your relay's address, like `https://kick-reward-relay.you.workers.dev`. Open it: the page lists what's still missing.
4. **Kick:** go to **Settings → Developer** and create an app. Paste the **Redirect URL** and the **Webhook URL** shown on your relay's page, turn webhooks on, and tick the scopes **Read user information**, **Subscribe to events** and **Read channel rewards**. Copy the app's **Client ID** and **Client Secret**.
5. **GitHub** again: add the secrets `KICK_CLIENT_ID`, `KICK_CLIENT_SECRET`, and `KICK_USERNAME` (your Kick username). Then run **Deploy worker** again.
6. Open your relay's page and click **Log in with Kick**. It subscribes your channel to reward redemptions. Only the account in `KICK_USERNAME` can do this, and your login isn't kept.
7. **Dashboard → Reward sounds:** paste the relay's address into **Kick API relay** and click **Check relay**. Then **Copy sound link** and paste it over the old link in your OBS Reward sounds source.

The relay's page shows how many sound sources are listening and the last redemption it got, which helps when something doesn't play. Removing the address from **Kick API relay** (and copying the link again) goes back to the live feed.

## What's included

| Feature | What it does |
|---|---|
| **Appearance** | Font (any Google Font), size, colors, box/bubble/stripe styles, animations, newest-on-top or bottom, fade-out timer, badges, emote size, right-to-left chat for Hebrew/Arabic (whole overlay or per message) |
| **Filters** | Hide `!commands`, bots, chosen users, links, very long messages; censor or hide blocked words |
| **7TV emotes** | Your channel's 7TV emote set plus 7TV globals, including zero-width emotes |
| **Highlights** | Highlight mentions of you, keywords, or chosen users; tag first-time chatters; color-code roles |
| **Avatars** | Each chatter's Kick profile picture next to their name, or their first letter if they have none (off by default) |
| **Chat alerts** | Subs, resubs, gifted subs, raids, Kicks and channel point rewards appear as highlighted rows, worded in any language you like |
| **Reward sounds** | A sound of your choice for each channel point reward, from its own Browser source (see above) |
| **Mod sync** | Messages deleted on Kick, banned/timed-out users and chat clears disappear from the overlay |
| **Custom CSS** | Write your own CSS for complete control (off by default) |

The **test buttons** under the preview send fake messages, subs, raids and more. They only appear in the preview, never in OBS.

Role badges use Kick's own icons, and gift-sub badges change with the number of gifts, like on Kick.

## Add your own features

1. Copy `features/_template` to a new folder, e.g. `features/my-feature`.
2. Edit its `feature.js` (and `overlay.css` if you want styles).
3. Add the folder name to `features/index.js`.
4. Refresh the dashboard (F5), and refresh the Browser source in OBS.

The dashboard builds the settings page from your feature's `settings` list automatically. If your feature has a bug, it shows an error instead of breaking the overlay. See **[FEATURES.md](FEATURES.md)** for the full guide.

## Good to know

- **Troubleshooting:** right-click the Browser source in OBS → **Interact** shows the overlay; the dashboard preview behaves the same way, so problems usually show up there first. Press F12 in the dashboard to see errors.
- **Kick changes:** the overlay listens to the same public chat feed Kick's website uses (only reward sounds can use Kick's official API, through the relay above). If chat ever stops arriving, Kick probably changed something; see `CLAUDE.md` for what to update.
- **Node.js** is only needed for development: `npm test` runs the tests, and `npm run update-badges` re-downloads Kick's badge icons if Kick redesigns them.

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
