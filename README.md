# Stroop

![STROOP: Name the colour of the ink. Not the word. Not what you hear.](docs/banner.jpg)

**Name the ink. Not the word. Not what you hear.**

A horror-styled reaction game built on the Stroop effect. A colour word flashes on screen, printed in an ink that usually doesn't match it. You have seconds to pick the ink while a voice reads the word aloud to pull you the wrong way. Pass each test to unlock the next. Pass the hardest one and a hidden mode opens.

It runs in the browser on desktop, tablet and phone, and plays best with headphones.

---

## The idea

In 1935 the psychologist John Ridley Stroop showed that people are slower and make more mistakes naming the ink of a word when the word names a different colour. Reading is so automatic that the brain reads **RED** before it registers the green ink, and then has to overrule itself. That delay is called the *Stroop effect*.

This game turns that delay into pressure:

- **Time limits** leave no room to second-guess.
- **A voice** reads the printed word aloud, adding a second wrong signal through your ears.
- **More colours** at higher levels mean more possible wrong answers.
- **In the last mode**, the answer buttons move and their labels are printed in misleading inks too.

The results page measures your own Stroop effect: how much slower you answered when the word and ink disagreed.

## How to play

1. On your first visit, choose **Turn on sound** (headphones recommended) or **Continue without sound**. The game remembers your answer for 30 days, then asks again. On later visits the music starts at your first tap or key press, because browsers block sound until you interact with the page.
2. Pick a difficulty from the menu.
3. After a 3‑2‑1 countdown, a word appears, for example **GREEN** printed in red ink.
4. Press the button for the **ink colour**. Here that's **RED**, not GREEN.
5. Answer before the bar under the word runs out. The screen flashes and buzzes when you're wrong, and the correct ink is shown.
6. At the end you get an evaluation report: stamped **PASSED** or **FAILED**, with your stats.

About 15% of rounds are a trap the other way: the word *matches* its ink. You can't win by always rejecting the word; you have to actually look.

## Difficulties

| Mode | Colours | Rounds | Time per round | To pass | Unlocks after |
| --- | --- | --- | --- | --- | --- |
| **Easy** | 3 | 10 | 6 s | 7 / 10 | open from the start |
| **Normal** | 6 | 20 | 3 s | 15 / 20 | passing Easy |
| **Hard** | 9 | 20 | 3 s | 20 / 20 (no mistakes) | passing Normal |
| **Overload** | 9 | unlimited | 3 s | none: score as high as you can | passing Hard |

- Locked modes show what you need to pass to open them.
- **Overload doesn't appear on the menu at all** until you pass Hard.

### Overload

- **2 minutes on the clock**, no round limit. Your score is the number of correct answers.
- **Every wrong answer or timeout costs 3 seconds**, so guessing fast drains the clock.
- **The buttons swap places every round**, so you can't rely on muscle memory.
- **The button labels lie too.** Each label is printed in a different one of the nine inks, never its own.

### Colours

Easy uses red, blue and green. Normal adds yellow, purple and orange. Hard and Overload add pink, cyan and white.

## The results report

After each run you get a typed evaluation sheet:

| Field | What it means |
| --- | --- |
| Score | Correct answers (out of the round count, or in two minutes for Overload) |
| Accuracy | Share of rounds answered correctly |
| Best streak | Longest run of correct answers in a row |
| Avg reaction | Average time to a correct answer |
| Fastest | Your quickest correct answer |
| Wrong / too slow | Mistakes vs. rounds where time ran out |
| Word interference | How much slower you were when word and ink disagreed: your personal Stroop effect |
| Previous best | Shown if you've played this mode before |

A row of ✓ ✗ – marks shows every round in order. If the run unlocked a new mode, a note on the report says so, and the main button takes you straight into it.

Best scores and passed modes are saved on your device.

## The voice

Every round, a voice reads the **printed word**, never the ink. It's there to mislead you. Choose who reads from **Voice** on the menu:

| Voice | Accent |
| --- | --- |
| Samantha (default) | American English (en-US) |
| Tessa | South African English (en-ZA) |
| Moira | Irish English (en-IE) |
| Karen | Australian English (en-AU) |
| Daniel | British English (en-GB) |
| Fred | American English, classic synthesiser (en-US) |
| Custom | Any voice installed on your device, with pitch and speed sliders |

The game uses the browser's built-in speech, so the voices are the ones your device already has. These six are Apple system voices: they are present on Macs, iPhones and iPads, but not on Android or Windows. The voice form marks each one as "on this device" or "not on this device". When a voice is missing, the game uses the device's default voice instead, retuned in pitch and speed so the six options still sound different from each other. You can also change the volume or switch the voice off.

> The voices aren't bundled as audio files. Apple's licence for its system voices doesn't allow recording them for distribution. Making every device sound identical would need clips from a voice whose licence allows redistribution.

## Look and sound

The game is styled like found footage from an experiment you didn't sign up for.

- **Menu**: an old CRT television. The screen powers on with a bright line, scanlines roll over it, static bursts through now and then, and the picture tears and slips.
- **Gameplay**: a camcorder viewfinder, with corner brackets, a blinking ● REC and a timecode in Overload. The game screen is locked to exactly one screen height, so nothing shifts while you play.
- **Results**: a typed paper report with a rubber stamp.
- **Type**: scratched, heavy condensed lettering ([Anton](https://fonts.google.com/specimen/Anton)) for titles, the colour word and the buttons, and a worn typewriter face ([Special Elite](https://fonts.google.com/specimen/Special+Elite)) for everything else.

All audio is generated live in the browser. There are no sound files.

| Sound | When |
| --- | --- |
| Menu score | Starts the moment you pass the sound screen: a detuned drone, a broken music box that sometimes winds down, and scattered heartbeats, metal scrapes, distant clanks and breathing |
| Pass score | On the report after a pass or a new Overload record: a gentle, slightly wrong lullaby |
| Fail score | On the report after a fail: a chord that collapses, then a low hum and a slow heartbeat |
| Effects | Countdown beeps, a chime when you're right, an electric buzz when you're wrong, a pulse in the last 10 seconds of Overload |
| Ambience | A low fluorescent hum under gameplay |

## Controls

- **Mouse or touch**: tap an answer button.
- **Keyboard**: <kbd>1</kbd>–<kbd>9</kbd> pick the buttons in reading order (left to right, top to bottom). In Overload the order changes every round, so the keys follow the buttons.
- **Esc**: quit the current run, close a form, or leave the results page.

## Settings

Open **Settings** from the menu to switch on or off:

- **Music**, with a volume slider
- **Sound effects**
- **Ambience**

**Voice settings** and **Erase progress** are also there. Settings, progress and your sound answer are stored in your browser's `localStorage` (`stroop.settings.v1`, `stroop.progress.v1` and `stroop.sound.v1`), so they stay on that device.

If you chose **Continue without sound** on the opening screen, Settings shows a link to turn sound back on. That change is remembered too.

## Accounts and the leaderboard

Playing never needs an account, and neither does the leaderboard. Signing in with Google (**Sign in** on the menu) keeps scores and progress on every device.

- **Guests:** the first run of someone who isn't signed in creates a guest, which is a Supabase anonymous user. Their runs are checked and ranked like anyone else's.
  - **Name:** after the first run they finish, whatever the score, they're asked once for a name. That includes people who played before guests were ranked. Until then, or if they skip it, they're listed under a random one. They can change it later under **Guest** on the menu. Names go through the same word filter as versus nicknames.
  - **Signing in:** the guest's scores move to the account (`claim-guest`). The name moves too, if the account still has its random one.
  - **One browser:** clearing site data loses the guest. Their old score stays on the board, and the next run starts a new guest.
  - **If a guest can't be created** (anonymous sign-ins are off, or the server doesn't answer), the run plays unranked.

- **Your public name:** you start as a random `Subject-#######`. Change it under **Subject** on the menu (3–16 letters, numbers, `_` or `-`, unique). Your Google name and email are never shown.
- **Leaderboard:** shows the top 5 per mode. Ranking is by score, then by faster average reaction time, then by who got there first. If you're outside the top 5, your own position is shown underneath. Tabs only show modes you can see, so Overload stays secret until you unlock it.
- **Ranked runs:** every run is ranked, signed in or not. The viewfinder shows *ranked* in the corner, and the report says where the run placed.
- **Progress follows the account:** unlocked modes and personal bests are saved to the account.
  - **Signing in to an account that already has progress** loads that progress onto the device.
  - **First sign-in:** progress played as a guest on this device is copied to the new account.
  - **Signing back in on the same device:** anything earned while signed out is merged in, not lost.
  - **Leaderboard unaffected:** personal bests still come from the browser, so they never reach the leaderboard; only checked ranked runs do.
- **Account deletion:** **Delete account** in the same form removes your name, runs and scores for good.

### How scores are kept honest

1. **Bot check.** When a player starts a run, an invisible Cloudflare Turnstile check runs. The `start-run` Edge Function verifies it and issues the run with a random seed.
2. **Seeded rounds.** The seed decides every word, ink and button layout in that run.
3. **Server replay.** After the run, the game sends only what was pressed and when. The `finish-run` function replays the run from the seed with the same code (`supabase/functions/_shared/stroop.ts`) and scores it itself. It rejects:
   - reaction times faster than a human can read a colour
   - answers after an Overload clock ran out
   - runs submitted faster than their answers add up to
   - runs submitted twice
4. **Human check.** A script can read the ink from the page and click after a delay, which passes every check above. So `reviewRun` in the same file also looks at how the run was played:
   - **fast:** the middle reaction time is faster than people play that mode
   - **steady:** reaction times are too even
   - **no-slow-tail:** reaction times lack the long slow tail people have (Overload)
   - **flawless:** a long Overload run with no miss
   - **random-mistakes:** wrong answers on mismatched words never pick the written word, which is the mistake people make

   A suspicious run that would land in the top 10 is **held**: it stays off the board until approved. Suspicious runs further down are accepted, with their flags saved.
5. **Limits and bans.** A player can start 60 ranked runs an hour. Banned players can still play, unranked. A banned guest can come back as a new guest by clearing their browser data.
6. **Best score kept.** Only the best checked run per player and mode is stored.

Review held runs and moderate players from the Supabase SQL editor: see [Fair play and moderation](docs/backend-setup.md#part-8-fair-play-and-moderation).

If the bot check or the server is slow, the countdown holds on 2 for up to 1.5 seconds. After that the run still plays, just unranked.

## Versus

A private 1v1 race by invite link. Both players see the same question at the same moment, and the first correct answer takes the point.

- **Hosting** needs an account. Choose **Versus** on the menu, pick any mode you've unlocked (Overload included) and send the link.
- **Joining** doesn't. A friend opens the link and types a nickname, or plays under their username if they're signed in.
- **Two minutes**, with no question count.
- **A wrong answer** locks you out of that question; the other player can still take it. If both miss, or nobody answers in time, the next one comes up. There's no clock penalty in Overload here, because the clock is shared.
- **Result:** total points, wrong answers and average reaction time (right and wrong answers). Most points wins, then the faster average. Giving up (Esc) loses.
- **Separate from solo play:** matches don't touch the leaderboard, personal bests or unlocks.

How it works: once both are ready, the `versus` Edge Function makes the questions and stores them in the database, which only ever hands out the current one. Answers go straight to the `versus_buzz` database function, which locks the match so exactly one answer is first. "First" means first to reach the server, so a faster connection helps slightly. Guests have no account, so each seat is proved by a random token; only its hash is stored. The live channel (Supabase Realtime) only says "something changed". If it drops, the game still asks once a second.

Limits: 30 matches per host and 40 joins per IP address an hour. Banned players can't host. Guest nicknames go through a basic word filter (`nicknameProblem` in `supabase/functions/_shared/versus.ts`).

## Accessibility

- Every answer can be made from the keyboard.
- With sound off, the game is fully playable; feedback is also shown on screen.
- If your system asks for reduced motion, the CRT roll, static, tears, shake and flicker are switched off. The round timer still runs, because it's information rather than decoration.

---

## Running it

Requires Node.js 20 or newer.

```bash
npm install
npm run dev
```

Then open <http://localhost:3000>.

Accounts and the leaderboard need a Supabase project, a Google OAuth client and a Turnstile widget. [`docs/backend-setup.md`](docs/backend-setup.md) walks through all three, plus the `.env` values, `supabase db push --remote` and deploying the four Edge Functions. Without those `.env` values, the game runs fine and simply hides **Sign in**, **Leaderboard** and **Versus**.

**On a phone or tablet:** connect it to the same Wi-Fi and open `http://<your computer's local IP>:3000`. `next.config.ts` allows private network addresses (`192.168.*.*`, `10.*.*.*`, `172.*.*.*`, `*.local`) for the dev server. Without that, Next.js blocks its development scripts and the page loads but never responds to taps.

**Production build:**

```bash
npm run build
npm start
```

## Built with

- [Next.js 16](https://nextjs.org) (App Router), React 19 and TypeScript, exported as a static site.
- [Supabase](https://supabase.com): Google sign-in, Postgres, four Edge Functions (Deno) for ranked runs, guests and versus, and Realtime for versus updates.
- [Cloudflare Turnstile](https://www.cloudflare.com/products/turnstile/): an invisible bot check before ranked runs and versus matches.
- **Web Speech API** for the voice.
- **Web Audio API** for all music and sound effects, synthesised on the fly.
- Plain CSS for all visuals, including the scanlines, film grain and scratched type.

## Project layout

```
docs/
  banner.jpg           README header image
  backend-setup.md     Google, Supabase and Cloudflare setup
  seo-guide.md         how search works, what this site does for it, what to do next
supabase/
  config.toml          Edge Function settings
  migrations/          tables, access rules, leaderboard functions
  functions/
    _shared/stroop.ts  game rules and round generation (used by game AND server)
    _shared/versus.ts  versus types, codes, winner and nickname filter (game AND server)
    _shared/http.ts    helpers for the functions
    _shared/turnstile.ts  bot check
    start-run/         bot check, then issue a seeded run
    finish-run/        replay, score and keep the best
    claim-guest/       move a guest's scores to the account they sign in to
    versus/            open, join and start 1v1 matches
public/
  icons/               192/512 px and maskable app icons
  _headers             Cloudflare headers: caching, HTTPS, hide the pages.dev copy
  llms.txt             plain-text summary for AI assistants
src/
  app/
    layout.tsx         fonts, page metadata and structured data (search engines)
    page.tsx           mounts the game
    how-to-play/       rules, modes and the Stroop effect, for players and search engines
    privacy/           privacy policy
    terms/             terms of service
    auth/callback/     where Google sign-in returns to
    globals.css        all styling
    favicon.ico        16/32/48 px favicon (the misprinted S)
    icon1.png          32 px tab icon
    icon2.png          192 px icon for phones
    apple-icon.png     iPhone/iPad home-screen icon
    manifest.webmanifest  web app manifest (Android home screen)
    opengraph-image.jpg   1200×630 link preview (WhatsApp, Telegram, Facebook…)
    twitter-image.jpg     same image for X
    robots.ts          builds robots.txt
    sitemap.ts         builds sitemap.xml (add new pages here)
    not-found.tsx      the 404 page
  components/
    StroopGame.tsx     screen flow, music, unlocks
    SoundGate.tsx      opening "turn on sound" screen
    Menu.tsx           CRT menu and mode list
    Game.tsx           the game loop and viewfinder
    Results.tsx        the evaluation report
    Versus.tsx         hosting, joining, lobby and versus results
    VersusGame.tsx     the shared-question race
    SettingsPanel.tsx  settings form
    SoundbotPanel.tsx  voice picker
    AccountPanel.tsx   sign in, username, sign out, delete account
    LeaderboardPanel.tsx  top 5 per mode
    NamePanel.tsx      asks a guest for a leaderboard name
    AuthCallback.tsx   finishes Google sign-in
    ShareButton.tsx    share sheet on phones, copy link elsewhere
  lib/
    difficulty.ts      mode names and text (rules are in _shared/stroop.ts)
    colors.ts          the nine inks
    trial.ts           rounds and result stats
    supabase.ts        Supabase client (off when .env is missing)
    auth.ts            sign-in state, guests, username, account deletion
    guestName.ts       remembers that a guest was asked for a name
    turnstile.ts       invisible bot check
    ranked.ts          start-run / finish-run calls
    versus.ts          versus calls, live updates and invite links
    leaderboard.ts     reads the leaderboard
    soundbot.ts        voices and speech
    sfx.ts             sound effects and ambience
    bgm.ts             menu, pass and fail music
    narration.ts       result-page narrator (currently switched off)
    progress.ts        saved unlocks and best scores
    settings.ts        saved settings
```

## Tweaking the game

| To change | Edit |
| --- | --- |
| Rounds, timings, pass marks, penalties, unlock order | `RULES` in `supabase/functions/_shared/stroop.ts`, then redeploy all three functions |
| How often the word matches its ink (`CONGRUENT_CHANCE`) | `supabase/functions/_shared/stroop.ts`, then redeploy all three functions |
| Ink colours | `src/lib/colors.ts` (the order they're added is in `_shared/stroop.ts`) |
| Mode names and descriptions | `src/lib/difficulty.ts` |
| Voices and their tuning | `PERSONAS` in `src/lib/soundbot.ts` |
| Music | the scene functions in `src/lib/bgm.ts` |

### The results narrator (switched off)

The code includes a narrator who comments on each result. It speaks a line and prints it on the report under "Remarks", and the music dips while it talks. It is turned off for now while a final voice is chosen. To turn it back on, set `NARRATION_ENABLED = true` in `src/lib/narration.ts`; its lines are in the same file. Any recorded voice used for it must be audio you have the rights to.

## Credits

- Game concept: the Stroop colour-word test (J. R. Stroop, 1935).
- The atmosphere was inspired by Stroop-style puzzles in horror games such as *The Outlast Trials*. This is an independent project: it uses no names, characters, art, audio or other assets from that game.
- Fonts: Anton and Special Elite, both from Google Fonts under the SIL Open Font License.
