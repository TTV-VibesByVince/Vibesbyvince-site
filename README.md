# vibesbyvince.com

Single-page stream hub for VibesByVince. Plain HTML/CSS/JS, deployed on
Cloudflare Workers (static assets) — push to `main` and it redeploys.
`wrangler.jsonc` + `worker/index.js` handle the deploy config and the
dynamic routes (`/api/youtube`, `/api/schedule`, `/api/calendar/*`, `/api/tiktok`,
`/api/projects`, `/api/project-image/<repo>`, `/api/fortnite/*`, `/api/vibesmas/*`);
everything else is served directly as static files.

## Vibesmas Tournament (`/vibesmas`)

Fortnite Zero Build duos tournament on Saturday, December 12, 2026.

- `/vibesmas`: info, prizes, point system, rules and the approved duos.
  The hero plays `assets/video/vibesmas-loop.mp4` (muted loop).
- `/vibesmas/signup`: a duo signs up (duo name, Epic names, Twitch names
  for whoever streams, at least one Discord name, 21+ and rules boxes).
  Twitch names are checked against Twitch. Each duo gets a private status
  link (`/vibesmas/signup#k=<key>`, only a hash of the key is stored) to
  check approval, edit while not approved, or withdraw. Registration
  closes Dec 5, 11:59 PM MST; at most 40 approved duos.
- `/vibesmas/leaderboard`: live standings (refreshes every 30 s). Only
  games published in the admin count. Points: 1st 10, 2nd 8, 3rd 6, 4th 4,
  5th 2, +1 per duo kill; ties go to total kills.
- **Share the excitement** (`#share` on `/vibesmas`, `js/vibesmas-share.js`):
  ready-made images in `assets/vibesmas` (square, story, wide). The `-live`
  versions are used once sign-ups close or fill up. The text is part of the
  pictures, so remake them if the date, times or prizes change.
- **Free agents:** on `/vibesmas/signup`, "I need a partner" signs up one
  player (Epic and Discord required, Twitch if they'll stream, optional
  note). Vince pairs two of them in the admin's **Free agents** tab, which
  creates an approved duo (at least one must stream); both players' status
  links then show the duo. Removing that duo puts them back in the pool.
  Table `vibesmas_solo`.
- `/vibesmas/watch`: every streamer from the approved duos, live ones
  first (`/api/vibesmas/live`, cached 60 s). "Watch here" loads up to 4
  Twitch players side by side; nothing from Twitch loads until then.
- `/vibesmas/2026`: hall of fame. Shows champions, highlights (most kills,
  best single game), the sweater winner and final standings once the
  status is "review" (marked provisional) or "final".
- Status page extras for approved duos: game-day check-in (7:00 to
  11:00 AM MST, `checkinOpen` / `checkinClose` in `TOURNAMENT`), a
  "We're in" share image drawn in the browser (square and wide), and
  calendar links (`vibesmas/vibesmas-2026.ics`).
- Homepage card (`#vm-promo` in `index.html`, `updateVibesmasPromo` in
  `js/main.js`): countdown, then "Watch live", then "Results"; hides
  itself after January 15, 2027.
- "Let it snow" toggle on the public Vibesmas pages (`js/vibesmas-snow.js`),
  off by default and hidden for reduced motion.
- `/vibesmas/overlay`: in a normal browser, the overlay builder (streamers
  pick full panel / compact / ticker bar, corner, top 3/5/10, size, their own
  duo highlighted, see-through background, kills on/off, and copy a link).
  In OBS, or with any options in the address, it's the overlay itself
  (1920×1080, transparent). Old links (`?rows=5&side=left`) still work.
  Code: `js/vibesmas-overlay.js`, `css/vibesmas-overlay.css`.
  `?rows=5` sets how many duos show (3–10), `&side=left` moves the panel.
- `/vibesmas/admin`: add a team yourself (approved straight away, also after
  sign-ups close; shows the team's status link once to send them),
  approve / decline (with a note the duo sees),
  mark or undo check-ins (and filter "Not checked in"),
  edit a team (name, players, who streams), remove one player before the
  tournament starts (the team is split and the other player goes back to
  Free agents, keeping the team's status link) or delete a whole team,
  enter each game's placements and kills, publish games, set the status
  (before / live / 24-hour review / final), the game in progress and the
  ugly Christmas sweater contest winner. Activity log on the side.
- `/vibesmas/mod` - score entry for mods. Vince makes each mod a code in the
  admin's Mods tab (stored only as a hash, shown once, removable, expires
  after Dec 14). Codes can only enter and publish scores; ten wrong codes
  from one connection lock it out for 15 minutes. Several people can score
  at once: each duo saves on its own, and a score changed by someone else
  asks before it's replaced. Each game has a Storm circles setting (1-4):
  when the storm splits, up to that many duos can share 1st (10 points each);
  every other place stays unique. Code: `worker/vibesmas-scores.js`,
  `js/vibesmas-scores.js` (also used by the admin), `js/vibesmas-mod.js`.
- Code: `worker/vibesmas.js` (tables `vibesmas_*` in the same D1 database,
  created automatically), `vibesmas.html`, `vibesmas/*.html`,
  `js/vibesmas*.js`, `css/vibesmas.css`. Tournament dates and the duo cap
  are in `TOURNAMENT` at the top of `worker/vibesmas.js`.

Setup:

1. **Admin login:** in Cloudflare Zero Trust → Access → Applications, edit
   the calendar admin application and add two more destinations:
   `vibesbyvince.com/vibesmas/admin` and `vibesbyvince.com/api/vibesmas/admin`.
   Same application means the same AUD tag and the same allowed email.
2. **Discord alerts (optional):** create a webhook on a private channel and
   save its URL as the secret `VIBESMAS_DISCORD_WEBHOOK`
   (Workers & Pages → vibesbyvince-site → Settings → Variables and Secrets).
   Each new or edited sign-up posts there with a link to the admin page.

## Stream schedule (`/calendar`)

The schedule lives on the site itself now. **Edit it only at
`/calendar/admin`**: every change is copied to the Twitch schedule
automatically (one way: site → Twitch; edits made directly on Twitch are
not read back).

- `/calendar` — public month view (list on phones), shown in each
  visitor's own time zone, plus an "Add to my calendar" feed at
  `/api/calendar/ics`.
- `/calendar/admin` — add / edit / delete streams, "repeat weekly for N
  weeks" (each week is its own entry), Twitch category search, Twitch
  sync status with Retry, and a one-time import from the old Twitch
  schedule + Google Calendar (repeating Twitch entries are split into
  individual weeks; the repeating series is only removed from Twitch once
  every weekly copy made it on).
- The homepage "next stream" card and the Fortnite page banner read from
  it via `/api/schedule`. Until the calendar has any streams, they still
  fall back to the Google Calendar feed (`CALENDAR_ICS_URL`).
- Code: `worker/calendar.js` (data, public + admin API, import),
  `worker/twitch.js` (Twitch sign-in + sync), `calendar.html`,
  `calendar/admin.html`, `js/calendar.js`, `js/calendar-admin.js`,
  `css/calendar.css`. Times are entered in Arizona time and stored in UTC.

### One-time setup (Cloudflare dashboard)

1. **Database:** Storage & Databases → D1 → Create → name it
   `vibesbyvince-calendar`. Put its Database ID in `wrangler.jsonc`
   (`d1_databases[0].database_id`). Tables are created automatically.
2. **Login for the admin page (Cloudflare Access / Zero Trust):** create a
   self-hosted application covering `vibesbyvince.com/calendar/admin` and
   `vibesbyvince.com/api/calendar/admin`, with a policy that allows only
   your email (one-time PIN). Then add Worker secrets:
   `ACCESS_TEAM_DOMAIN` (e.g. `yourteam.cloudflareaccess.com`),
   `ACCESS_AUD` (the application's Audience tag) and `ADMIN_EMAIL`.
   The Worker checks Access's signed token itself, so the admin API stays
   closed if any of these are missing or wrong.
3. **Twitch:** register an app at dev.twitch.tv/console with OAuth
   redirect URL
   `https://vibesbyvince.com/api/calendar/admin/twitch/callback`, then add
   Worker secrets `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET`. Open
   `/calendar/admin` → **Connect Twitch** (asks only for "Manage your
   schedule"). Twitch only allows Affiliates/Partners to add one-off
   schedule entries.
4. In `/calendar/admin`, press **Import now** once.

Local testing: `npx wrangler dev` uses a local database; put
`DEV_ADMIN_BYPASS=true` in `.dev.vars` (git-ignored) to open the admin page
on `127.0.0.1` without Access. The bypass only works on localhost.

## Updating your "latest TikTok" card

There's no free keyless "latest video" feed for TikTok, so you pick the
video. Open it on TikTok, copy its link, and paste it into
`data/latest-tiktok.json`:

```json
{
  "url": "https://www.tiktok.com/@vibesbyvince/video/1234567890123456789",
  "caption": ""
}
```

Commit and push. The full `tiktok.com/@vibesbyvince/video/...` link is
needed (short `vm.tiktok.com` share links won't work). Leave `caption`
empty to use the TikTok's own caption, or fill it in to override it.
`/api/tiktok` looks up the caption and cover image through TikTok's
public oEmbed endpoint. With `url` empty, the card just links to the
profile.

## How the dynamic bits work

- **Live status card** — client-side fetch to [DecAPI](https://decapi.me),
  a free keyless helper API built for stream overlays. Polls every 60s.
  Shows your current game when live, or the next-stream preview from
  `/api/schedule` (your Google Calendar, see above) when offline. Fails
  silently if unreachable. The Twitch link card also picks up a small
  "live" badge when you're live.
- **Latest clip** — `/api/clip` (`worker/clip.js`) finds the newest clip
  on the channel (last 7 days, then 30, then a year) using the Twitch app
  keys, and the card shows its thumbnail and title. Cached ~10 minutes.
  With no clips it links to `twitch.tv/vibesbyvince/clips`.
- **Latest YouTube upload** — `worker/index.js` handles requests to
  `/api/youtube` by reading your channel's public RSS feed server-side
  (avoids browser CORS issues) and returning the newest video. It can't
  specifically tell Shorts apart from regular uploads — it just shows
  whatever's newest. Every other URL on the site bypasses this script
  entirely and is served straight from the static files (see
  `run_worker_first` in `wrangler.jsonc`).
- **Latest TikTok** — `/api/tiktok` reads `data/latest-tiktok.json` and
  adds the caption and cover image from TikTok's oEmbed (see above).
- **Vibes Lab** — each card's description and preview image come from the
  GitHub repo itself (its description and social preview image), via
  `/api/projects` and `/api/project-image/<repo>`. Edit them on GitHub and
  the site follows within ~6 hours. Images are passed through the Worker so
  visitors never contact GitHub. To add a project, add its repo name to
  `PROJECT_REPOS` in `worker/index.js` and add a card in `index.html`.
- **Fonts** — Inter and Rajdhani are self-hosted in `assets/fonts`
  (SIL Open Font License, licence files alongside), so the page never
  contacts Google Fonts.
- **Departure Mono** — a pixel font (OFL, `assets/fonts/OFL-DepartureMono.txt`)
  for small labels and numbers: the "soon" chips on `/streamers`, Fortnite
  stat numbers and the Screens countdown. Use it through `var(--font-pixel)`.
- **Copy icons** — any button with `data-copy-icon` gets a copy icon that
  morphs into a checkmark when clicked (`js/copy-icon.js`, loaded as a
  module, using morphicons from `assets/vendor/morphicons`, MIT).
- **Background patterns** — the homepage's fading grid (`.bg-grid`) and the
  Vibes Lab panel's glow grid are recoloured CSS patterns from
  [Pattern Craft](https://github.com/megh-bari/pattern-craft) (MIT).
- **Privacy** — `privacy.html` describes exactly what the page loads.
  Update it if you ever add analytics, embeds, forms or cookies.
- **404 page** — unknown URLs get `404.html` (`not_found_handling` in
  `wrangler.jsonc`).

## Fortnite Hub (`/fortnite`)

`fortnite.html` + `css/fortnite.css` + `js/fortnite.js`, with its API in
`worker/fortnite.js`. Data comes from [fortnite-api.com](https://fortnite-api.com)
(unofficial; Epic has no public API), always fetched server-side and cached:

- **Item Shop** — `/api/fortnite/shop`, cached until the daily reset
  (00:00 UTC = 5:00 PM Arizona). No key needed.
- **Drop spot randomizer** — `/api/fortnite/map`, the current map and its
  named locations. No key needed. Marker positions use `MAP_FIT` in
  `worker/fortnite.js`; if markers drift after a big map change, re-fit it.
- **Stats lookup** — `/api/fortnite/stats`. Needs a free API key from
  fortnite-api.com stored as a Cloudflare **secret** named
  `FORTNITE_API_KEY` (same place as `CALENDAR_ICS_URL`). Without it the
  page says "being set up". Only players with public stats can be shown.
- **Images** — `/api/fortnite/img?u=…` passes fortnite-api.com images
  through the site; nothing else can be fetched through it.
- **Creator code** — `VibesByVince`, in `fortnite.html` (two places).
- **Challenges** — the `CHALLENGES` list in `js/fortnite.js`.

For local testing of the stats lookup, put `FORTNITE_API_KEY=...` in a
`.dev.vars` file (git-ignored) and run `npx wrangler dev`.

## Streamers Toolbox (`/streamers`)

`streamers.html` + `css/streamers.css` (loaded after `style.css`) +
`js/streamers.js`. Free tools for any streamer, one per tab, with the same
tab pattern as the Fortnite Hub; `/streamers#wheel` opens a tool directly.
The tabs are in three groups (On Stream, Graphics, Setup); only the open
group's tools show. To add a tool: a button (with its `data-group`) and a
panel in `streamers.html`, and its name in `TOOL_TABS` in `js/streamers.js`,
in the same order as the buttons. Tools not built yet have `is-soon` on their
tab button (shows a "soon" tag) and a "Coming soon" panel.

Every tool has its own rainbow color: `--tool` near the top of
`css/streamers.css`, one line per tab (a new tool needs one). `data-tool` on
`<body>` picks the open tool's color, and `var(--c)` uses it.
`js/streamers-electric.js` draws the spark around the open tab and the bolt
between tabs; it doesn't run for visitors who ask for reduced motion.

- **Name Overlay** (the one that opens first): an animated browser source for OBS / Meld
  showing the streamer's name with each service's logo in turn. The page
  is `streamers/overlay.html`; every setting is in its link
  (`/streamers/overlay?name=…&s=twitch,kick&style=cube&secs=5&gap=0`, full
  list at the top of `js/streamers-overlay.js`), so nothing is stored.
  `js/streamers-overlay.js` + `css/streamers-overlay.css` draw it (both the
  real overlay and the previews); `js/streamers-namebuilder.js` is the tab.
  Services and their colors and logos are in `SERVICES`.
- **Screens**: animated Starting Soon / Be Right Back / Thanks for Watching
  browser sources (1920 × 1080) with an optional countdown and socials. The
  page is `streamers/screen.html`; settings are in the link (options listed
  at the top of `js/streamers-screens.js`, which draws them with
  `css/streamers-screens.css`). `js/streamers-screenbuilder.js` is the tab.
  Themes and backgrounds are `THEMES` and `BGS` in `js/streamers-screens.js`.
- **On-Stream Chat**: Twitch chat as a browser source, `/streamers/chat?c=…`
  (options at the top of `js/streamers-chat.js`, which reads the chat and
  draws it with `css/streamers-chat.css`). It joins Twitch chat as an
  anonymous guest, so there's no login and no messages pass through this
  site. `js/streamers-chatbuilder.js` is the tab; its preview uses made-up
  messages. Badge pictures come from `worker/chat-badges.js` (Twitch app
  token, cached an hour). `streamers/chat.html` has a strict
  Content-Security-Policy because chat is written by strangers.
- **Thumbnails**: YouTube thumbnails (1280 × 720) and TikTok covers
  (1080 × 1920) drawn on a canvas in the browser; the picture is never
  uploaded. `js/streamers-thumbnails.js` holds the four templates (`DRAW`),
  the title layout (`*stars*` pick highlighted words) and picture dragging.
  "Cut out the person" is `js/streamers-cutout.js`, using Google's
  MediaPipe Selfie Segmenter stored in `assets/vendor/mediapipe/` (Apache
  2.0, see the README there). It runs in the browser and loads only when
  ticked. `streamers.html` sets `connect-src 'self'` so MediaPipe can't send
  its usage statistics to Google; keep that if you add anything to the page
  that calls another site.
- **Schedule Graphic**: a weekly schedule picture from what the visitor
  types (day, time, game rows). Fully generic: it never reads this site's
  calendar and makes no server calls. `js/streamers-schedule.js` is the data
  model (`week()`) and the three templates (`DRAW`: weekly grid 1920 × 1080,
  vertical list 1080 × 1920, today 1080 × 1080); `js/streamers-schedulebuilder.js`
  is the tab. Name, logo and colors come from `TB.brandFields`.
- **Wheel**: `js/streamers-wheel.js` draws a spin-the-wheel on a canvas.
  The winner is picked first with `crypto.getRandomValues` and the wheel is
  spun to land on it, so every option has the same chance. The list lives
  only in the page; nothing is sent or saved. Up to 200 options; when the
  slices get too thin for names, the names are left off the wheel. A list can also be uploaded
  (or dropped) as a `.txt` (one per line) or `.csv` (first column); the file
  is read in the browser and never uploaded anywhere.
- **Raffle**: `js/streamers-raffle.js` draws giveaway winners from up to
  10,000 names (typed, pasted or uploaded). Same rule as the Wheel: the
  winner is picked first, then the names roll to it. `js/streamers-list.js`
  holds what both tools share: the random picker and the file reader.
- **Show on stream** (Wheel and Raffle): one browser source link,
  `/streamers/live?id=...`, that plays the same spin or draw in OBS or Meld.
  `js/streamers-stage.js` (the Toolbox tab) sends to `js/streamers-live.js`
  (the browser source) through `worker/stage.js`, a Durable Object that only
  passes WebSocket messages along and stores nothing. The link's ID is made
  from a hash of a secret key kept in the streamer's browser, so the link can
  watch but not control. `js/streamers-show.js` is the drawing both sides
  share. Limits: 30 connections a minute per visitor, 6 viewers per link.
  `StageRoom` is declared in `wrangler.jsonc` (`migrations`), so that change
  has to go out with a normal deploy.
- **Mic Test**: `js/streamers-mic.js` shows a live level meter with the Web
  Audio API. It only asks for the microphone when Start is pressed, and stops
  it on Stop, on opening another tab or on leaving the page. Nothing is
  recorded or sent.
- **Channel Panels**: matching title pictures for the panels under a Twitch
  stream (320 px wide), saved one by one or in a `.zip`
  (`js/streamers-panels.js`). Uses the shared branding.
- **Emote Resizer**: `js/streamers-emotes.js` turns one picture into Twitch
  emote sizes (112, 56, 28 px, under 100 KB each), sub badge sizes (72, 36,
  18 px, 25 KB) or a 128 px Discord emoji. It can take away a plain
  background (`removeColor`) or cut out a person (`Cutout`), and packs the
  sizes in a small `.zip` it writes itself. Sizes and limits are in `KINDS`.
- **QR Code**: `js/streamers-qr.js` draws a link as a 1200 × 1200 QR code in
  the visitor's colors, with an optional logo. The encoder is a kept copy of
  Project Nayuki's (`assets/vendor/qrcodegen`, MIT), so the link never goes to
  an outside service. With a logo it uses the highest error correction.
- **Stream Settings**: a few questions in, OBS settings out
  (`js/streamers-settings.js`). The platforms' limits and where they came
  from are at the top of that file; check them now and then.
- **Username Check**: `js/streamers-username.js` asks
  `/api/streamers/username-check?name=` (`worker/username.js`), which checks
  Twitch and Bluesky through their APIs and YouTube, TikTok and Kick by their
  public profile pages. A best guess: anything unclear is "Can't tell", never
  "Looks free". Instagram's robots.txt doesn't allow automated visits, so
  that row is only a link. Answers are cached 5 minutes; 10 checks a minute
  per visitor.
- **Guest Cam**: `js/streamers-guestcam.js` makes two links (guest
  `?push=ID&password=PW&webcam`, OBS `?view=ID&password=PW&cleanoutput`)
  with a random ID and password made in the browser. They open our own copy
  of [VDO.Ninja](https://github.com/steveseguin/vdo.ninja) v30.2 in
  `guestcam/`, unchanged from the release (AGPL-3.0, see
  `guestcam/LICENCE.md`; any change to it must stay public). Only the front
  end is hosted: the handshake and TURN servers are VDO.Ninja's own, and
  video goes peer to peer, never through this site. Server-side setup files
  are kept for the source but not served (`.assetsignore`). To update, swap
  in a newer release folder and change the version in the tab's credit line.
- `js/streamers-canvas.js` (`TB`): shared code for the picture tools: color
  themes, reading pictures, canvas text and backgrounds, PNG saving.

## Stream teams raid finder (`/streamteams`)

`streamteams.html` + `css/streamteams.css` + `js/streamteams.js`, API in
`worker/streamteams.js`. Shows who's live across the Twitch teams in
`TEAMS` (edit that list to add or remove a team), with team, game, search
and sort filters, plus a "Copy /raid" button per streamer. Members on
several teams appear once with every team badge; `vibesbyvince` itself is
left out.

- Uses a Twitch *app* token from the same `TWITCH_CLIENT_ID` /
  `TWITCH_CLIENT_SECRET` as the calendar (public data only; it doesn't use
  your Twitch login).
- Live list cached 60 s at the edge, team rosters 6 h. Avatars and live
  previews pass through `/api/streamteams/img` (static-cdn.jtvnw.net only).
- Local design testing without Twitch keys: `STREAMTEAMS_SAMPLE=true` in
  `.dev.vars` (only works on localhost).

## The secret (easter egg)

Typing `vibes` or `matrix` anywhere (not while typing in a box), or tapping
the homepage banner / a page's title 5 times quickly on a phone, plays
`assets/video/vibes-matrix.mp4` full screen with sound, then offers
**Matrix mode**: the site in green-on-black with falling code
(`js/easter-egg.js`, `css/matrix.css`). Matrix mode lasts for the visit
(sessionStorage) until "exit matrix mode". Esc / Skip stops the video;
reduced-motion visitors are asked before it plays and get still code rain.
To change the secret words, edit `WORDS` in `js/easter-egg.js`. Tap
targets are elements with `data-egg-tap`.

## Local preview


```
python3 -m http.server 8000
```

Then open `http://localhost:8000`. Note the `/api/*` routes only
run on Cloudflare (or via `npx wrangler dev`), so locally those cards
will just show their fallback text.
