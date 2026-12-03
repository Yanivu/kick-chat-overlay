# Kick Chat Overlay

A chat overlay for OBS that shows your **Kick.com** chat on stream, with a dashboard to customize it. Nothing needs to run in the background: OBS opens the overlay straight from this folder and it connects to Kick by itself. Every extra (filters, 7TV emotes, alerts…) is a small **feature** you can turn on or off, and you can add your own anytime.

## Set it up

1. Double-click **`Dashboard.html`**. It opens in your browser (Chrome or Edge work best).
2. Type your Kick channel name and click **Set channel**. The preview starts showing your chat.
3. Change anything you like; the preview updates as you go.
4. Click **Copy OBS link**.
5. In OBS: **Sources → + → Browser**. Leave **Local file** unticked, paste the link into **URL**, set width `400` and height `700`.

**Changed settings later?** Copy the link again and paste it over the old one in the Browser source (double-click the source in OBS). Your settings live inside the link, so the dashboard shows an orange notice until you do.

The link points to this folder on this PC. If OBS runs on a different computer, put this folder on that computer and open `Dashboard.html` there.

## Reward sounds

Play a sound when a viewer redeems one of your channel point rewards. The sounds have their own Browser source in OBS, so they keep playing when chat is hidden and get their own fader in the Audio Mixer.

1. Put your sound files (mp3, wav or ogg) in **`features/reward-sounds/sounds/`**. `ding.wav` is a sample. A full path (`C:\Sounds\boom.mp3`) or an `https://` link works too.
2. In the dashboard, open the **Reward sounds** tab. For each reward, type its name exactly as it is on Kick and the sound file. **▶** plays it right there, the same way OBS will, and tells you if the file can't be found. *Any other reward* is an optional sound for rewards you didn't list.
3. Click **Copy sound link** (top right on that tab).
4. In OBS: **Sources → + → Browser**, name it "Reward sounds". Leave **Local file** unticked, paste the link into **URL**, and tick **Control audio via OBS**. Any size works; nothing shows on screen.
5. OBS only plays sound from sources in the scene that's live, so add the source to each scene where you want sounds (**Sources → + → Browser → Add Existing**). To hear the sounds yourself, open **Edit → Advanced Audio Properties** and set the source's Audio Monitoring to **Monitor and Output**.

Real redemptions only play in OBS, never in the dashboard, so you don't hear them twice while the dashboard is open. To try it for real, redeem a reward from a second Kick account. Like the chat link, copy the sound link again after changing sounds.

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
- **Kick changes:** Kick has no official chat API. The overlay listens to the same public chat feed Kick's website uses. If chat ever stops arriving, Kick probably changed something; see `CLAUDE.md` for what to update.
- **Node.js** is only needed for development: `npm test` runs the tests, and `npm run update-badges` re-downloads Kick's badge icons if Kick redesigns them.

## Project layout

```
Dashboard.html       shortcut to the dashboard
public/
  overlay/           the page OBS shows (chat, or with &only=… a feature's own source)
  dashboard/         the dashboard
  shared/            Kick connection, message parsing, settings, rendering
features/            one folder per feature, plus index.js listing them
tests/               npm test
```
