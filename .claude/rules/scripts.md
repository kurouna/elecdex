---
paths:
  - "scripts/**"
  - "docs/demos.md"
---

# Generators and demo scripts

The asset generators and the demo recordings (docs/demos.md says how a demo is made, changed and
recorded). Every demo is Windows-only and needs `npm run build` first. Any demo records itself with
`--record` (scripts/demo-record.mjs starts scripts/demo-recorder.mjs, an Electron app of its own
that captures the take's window; nothing is added to elecdex). docs/demos.md section 1.
The always-loaded rules in [CLAUDE.md](../../CLAUDE.md) apply as well; this file loads when one of
the files above is read or edited.

```bash
npm run gen:icon       # build/icon.svg -> build/icon.png + resources/icons/icon.png
npm run gen:card       # README banner: public/elecdex_repo_card.svg
npm run gen:geo        # globe land points, country centroids, time zone table
npm run gen:cities     # weather picker city list (GeoNames)
npm run gen:orbit-map  # ORBIT map: land dots, and time zone lines (timezone-boundary-builder, ODbL)
npm run gen:sky        # SKY star chart: stars.bin and the sky's furniture (HYG CC BY-SA 4.0, d3-celestial BSD-3)
npm run gen:chip8      # CHIP-8 library + previews: resources/chip8/programs.json (--archive <dir> to update chip8Archive)
npm run gen:llama-licenses # the llama.cpp build's licences and its built-in code's: resources/translate/llama.cpp-licenses.txt (run when ENGINE_BUILD changes)
npm run gen:elec16     # ELEC-16 ROM: BASIC (e16c) -> basic.s, rom/*.s -> rom.json; soft/ -> soft.json
npm run gen:steam-art  # STEAM shot: made-up games' icons drawn from shapes -> tests/fixtures/steam/
npm run gen:screenshots # README screenshots in a demo profile (Windows; build first)
npm run demo:elec      # drives the ELEC pane for a screen recording (Windows; build first; --alone)
npm run demo:full      # the whole app for a screen recording, windowed (Windows; build first; --probe)
npm run demo:dev       # AI AGENT + GIT at work, then ORBIT, for a recording (Windows; build first; --probe)
npm run demo:devflow   # the dev preset in use: the way there, agent, git, load, Docker, clipboard, chat, shell, captioned (--ja or demo:devflow-ja: in Japanese; Windows; build first)
npm run demo:presets   # the layouts dialog stepping through every preset, for a recording (Windows; build first; --probe)
npm run demo:shorts    # the same in a tall 9:16 window, layouts in 2 or 3 tiers (--tiers=2|3; Windows; build first)
npm run demo:wifi      # the Wi-Fi pane on the train stub, 9:16, cards opening on the way (Windows; build first)
npm run demo:panes     # DOCKER, CLIPBOARD, NOW PLAYING and UTILITY at work, 16:9, under 30 s (Windows; build first)
npm run demo:panefx    # the panes at work in the dev preset: the switch, Ctrl+Shift+Arrow and the flare, Ctrl+Tab's flicker, a split, a drag that flies, a drop as a tab, forward, close and undo, captioned, 16:9 (Windows; build first)
npm run demo:cockpit   # the cockpit preset: CLUSTER's cards, a load on every core, forward, resized, Black (Windows; build first)
npm run demo:tour      # the introduction video: boot, presets, ETHERNET, ORBIT, agents, Docker, AWS STATUS and GITHUB STATUS, media, RSS, the palette, DISK MAP and STEAM, ELEC, themes (Windows; build first)
npm run demo:tour-black # the same tour in the Black theme (--theme=black), its themes ending on Black (Windows; build first)
npm run demo:tour-shorts # the same tour, 9:16 in two tiers, under 2 min, for Shorts (Windows; build first)
npm run demo:emacs     # Windows Emacs (emacs -nw) in the standard preset's shell, split with C-x 3 and brought forward: windows, dired, C-SPC, C-M-SPC, C-/, org, tetris, 16:9, ~30 s, no captions (needs Windows Emacs: ELECDEX_DEMO_EMACS or %LOCALAPPDATA%\emacs-*; Windows; build first)
npm run demo:keystream # KEYSTREAM: menu previews, a track typed on time through instrument changes, its result (Windows; build first)
npm run demo:snippets  # the clipboard pane's snippets: kept, written, moved, pasted into the shell, 16:9, under 30 s (Windows; build first)
npm run demo:whatsnew  # what v0.0.19-v0.0.20 added, most striking first: CHIP-8, files in the ai preset's chat, dev's agent tree and FETCH/PULL, 16:9 (Windows; build first)
npm run demo:whatsnew22 # what v0.0.22 added: the pocket's new BASIC, the PLAY-320's three games, MULQ in CODE, 16:9 (Windows; build first)
npm run demo:whatsnew34 # what v0.0.34 added: the GPU pane, CLUSTER's GPU lane, nested subagents, the git pane's PUSH, 16:9 (Windows; build first)
npm run demo:whatsnew36 # what v0.0.35-v0.0.36 added: the ETHERNET pane on a cable with CRC errors, brought forward, and the action palette, 16:9 (Windows; build first)
npm run demo:whatsnew38 # what v0.0.38 added: the ELEC-16's five skins modelled in light, GLASS following the theme, captioned, 16:9 (Windows; build first)
npm run demo:whatsnew44 # what v0.0.43-v0.0.44 added: standard to retro through the presets' shelf, ELEC-16 SCI's tab, →PRIME, SI prefixes, Π, mod, nlow, an inequality, captioned, 16:9 (Windows; build first)
npm run demo:elec16    # the ELEC-16 alone, 1280x600: BASIC, the SOFT CARD, CODE, the skins (Windows; build first)
npm run demo:sci       # ELEC-16 SCI alone in Black, 16:9, ~130 s: v2's CONST, CONV, Σ, ∫, CPLX, MATRIX, PROG first, then exact answers, %, a constant, EQUATION, STATS, BASE, its bodies, captioned (Windows; build first)
npm run demo:elec16-keys # the PC's keys pressing the pocket's and the calculator's keys (Shift, かな, Pause) and TUNE's SCREEN, side by side, captioned, 16:9, ~24 s (Windows; build first)
npm run demo:elec16-basic # how to find and use the ELEC-16: standard, Ctrl+Shift+G down to retro, the pocket forward, a BASIC program typed on the PC, LIST and RUN, captioned, 16:9, ~32 s (Windows; build first)
npm run demo:elec16-intro # the pocket and the calculator side by side, no games, captioned, 16:9, ~275 s, each brought forward in turn: power, ANS, strings, kana, AUTO and BEEP, RENUM, graphics, GPRINT, MON, the SOFT CARD, CODE, skins; then 2D exact, →PRIME, SI prefixes, Σ, ∫, CONST, CPLX, MATRIX, EQUATION, an inequality, STATS, nlow, BASE, its bodies with SIMPLE (Windows; build first)
npm run demo:logwatch  # LOG WATCH alone: a made-up log followed, a burst, filter, PATTERNS, MASK, two lines EXPLAINed by the stand-in, captioned, 16:9, ~55 s (Windows; build first)
npm run demo:aws       # AWS STATUS alone on the stand-in account: RESOURCES, forgotten rows and KEEP, the service cards and the drill-down, ELSEWHERE, the tabs, MASK, the paid calls and caps, captioned, 16:9, ~80 s (Windows; build first)
npm run demo:github    # GITHUB STATUS alone on the stand-in gh: QUEUE and its filters, the contribution grid, a stand-in githubstatus incident, INBOX, EVENTS, REPOS and a drill-down, MASK, captioned, 16:9, ~60 s (Windows; build first)
npm run demo:rss       # the RSS pane in the standard preset, its shells swapped for it: feeds found and added from an empty pane, marks, the article, TRANSLATE translating it for real with this PC's engine and 2B model, CARD, chips and find, TICKER, UNREAD; made-up feeds, site and pictures on 127.0.0.1, captioned, 16:9, ~80 s (Windows; build first; TRANSLATE set up once)
npm run demo:sky       # SKY alone for a short X video: the card and the angle between two, time run, VIEW dragged and the wheel zooming to the Moon at 3°, a planet's track, night vision, ASK (Windows; build first)
npm run demo:clock     # the CLOCK pane's faces in the standard preset: WEEK brought forward from the first frame, back in the strip, then LONGITUDE, AHEAD (two alarms it sets), TAPE, DIGITAL, SEGMENT, VECTOR, DIAL, KARMAN's wind tunnel, and last, briefly, LONGITUDE chosen in settings, captioned, 16:9, ~60 s (Windows; build first)
npm run demo:translate # TRANSLATE alone: SET UP with a pretended FETCH, LIVE on the spine, Easy Japanese, ROUND TRIP, HISTORY, Ctrl+Shift+Y, captioned, 16:9, ~115 s; the model and engine are this PC's (--from, --mbps; Windows; build first)
npm run demo:games     # the PLAY-320's three games played, bodies and themes changing, CORE beside (Windows; build first)
node scripts/eleclance-art.mjs           # ELECLANCE's pictures drawn afresh (overwrites its PNGs, the source)
node scripts/elecaircombat-art.mjs       # the same for ELECAIRCOMBAT
node scripts/elecdrill-art.mjs           # the same for ELECDRILL
node scripts/elecfighter-art.mjs [stage|title|screens]  # ELECFIGHTER's pictures: three.js renders the fighters in a hidden Electron window
node scripts/elecfighter/serve.mjs       # ELECFIGHTER's design viewer (viewer.html): the same three.js scene the bitmaps come from
node scripts/sync-calc.mjs <elecxzy>  # overwrite the vendored calculator from an elecxzy checkout
node scripts/instruments-wav.mjs [dir] [voice]  # the plugins' instruments to WAV files, to listen to
npx electron scripts/demo-recorder.mjs --check=<file>  # what a recording holds: its length, size and frames as PNGs beside it
node scripts/log-feed.mjs [file] [--format=jsonl|logfmt|generic|syslog|clf|plain] [--rate=20] [--encoding=utf-8|utf-16le|shift_jis] [--rotate=60]  # a made-up log for LOG WATCH
node scripts/elec16-guide-shots.mjs [pocket] [sci]  # the ELEC-16 guides' pictures (docs/elec16-guide/shots), new units on a demo profile (Windows; build first)
```
