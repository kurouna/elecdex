English | [日本語](panes-games.ja.md) | [简体中文](panes-games.zh-CN.md)

# Games panes: STEAM — elecdex

elecdex is a science-fiction terminal emulator and system monitor, a rewrite of eDEX-UI on Electron, Svelte and TypeScript. This page covers its pane for games: **STEAM** (*unreleased*), the Steam games installed on this computer as tiles, started with a click. It reads Steam's own files on this computer, writes nothing to them and makes no request to any network. It states what the pane reads, when, what it shows, how a game is started, and its settings. elecdex runs on Windows, macOS and Linux; it is developed and used on Windows, and macOS and Linux have only been built and run by the automated tests, so they are not sufficiently verified - the STEAM pane's Linux paths (Flatpak, snap, Debian's `steam`) have not been tried with a real Steam.

On this page:

- [STEAM](#steam)
- [Where it looks](#where-it-looks)
- [What is listed](#what-is-listed)
- [Starting a game](#starting-a-game)
- [Diagnostics](#diagnostics)
- [Settings](#settings)
- [Design documents](#design-documents)

## STEAM

| | |
| --- | --- |
| Where | picker: *steam*; **Ctrl+Shift+J** searches it, popping one up over the workspace if the layout has none. In no preset |
| Reads | This computer only: Steam's `libraryfolders.vdf`, each library's `appmanifest_<appid>.acf`, and the games' pictures in Steam's `appcache/librarycache` (on Linux also the `steam_icon_<appid>.png` Steam puts in the desktop's `hicolor` icons) |
| Updates | Only while the pane is seen: when it comes into view, then whenever a manifest or `libraryfolders.vdf` in a library's `steamapps` folder changes (gathered for 2 seconds). Nothing behind a tab or with the window minimised |
| Platforms | Windows, macOS, Linux (native, Flatpak and snap Steam) |
| Privacy | No network request. Nothing is written to Steam's files, and nothing is kept on disk: the list and the pictures are held in memory while a pane is seen |

<p align="center">
  <img src="../screenshots/pane-steam.jpg" alt="The STEAM pane on its own: a filter field with RECENT and A–Z beside it over a grid of made-up games, each icon drawn in the theme's accent colour, one marked UPDATE, and a footer saying 1 library · 0 hidden with an info mark">
  <br><sub>STEAM · made-up games and icons</sub>
</p>

- The games as tiles, played last first (**RECENT**) or by name (**A–Z**); the order is kept with the pane. A game never played comes after the played ones, by name.
- Type to filter; Enter starts the first match. Escape empties the filter, and puts away a pane popped up by its key.
- A game with an update waiting is marked **UPDATE**. Resting on a tile, or reaching it with the keyboard, opens a card with its size, when it was last played, its library (home shown as `~`), which Steam has it (Flatpak or snap) and its appid.
- The pictures take the theme's accent as the launcher's icons do, and show their own colours on hover (always, in the Business themes). A picture is asked for only when its tile scrolls into view, or is within half a pane of it; a game with none shows its initials, and is looked at again with the next change Steam makes.
- A game installed while the pane is open appears when Steam has finished it; one still downloading for the first time is counted under *hidden* until then.
- The footer says how many libraries were read and how many entries were left out; its ⓘ opens the [diagnostics](#diagnostics).

## Where it looks

| System | Places tried, in order |
| --- | --- |
| Windows | `steam.root` if set; the registry's `HKCU\Software\Valve\Steam\SteamPath`, then `HKLM\SOFTWARE\WOW6432Node\Valve\Steam\InstallPath` (read with `reg.exe`); `%ProgramFiles(x86)%\Steam` |
| macOS | `steam.root` if set; `~/Library/Application Support/Steam` |
| Linux | `steam.root` if set; `~/.steam/steam`, `~/.steam/root`, `~/.steam/debian-installation`, `$XDG_DATA_HOME/Steam` and `~/.local/share/Steam` (one if they are the same); Flatpak's `~/.var/app/com.valvesoftware.Steam/.local/share/Steam` and `…/data/Steam`; snap's `~/snap/steam/common/.local/share/Steam` |

- Every place is tried, and one reached twice (`~/.steam/steam` is a link to the data folder) is read once. A folder counts as a Steam when it holds `steamapps/libraryfolders.vdf` or `config/libraryfolders.vdf`.
- The libraries are those `libraryfolders.vdf` names, in both its present and its old form; a library that is not there (a drive taken out) is skipped and said so in the diagnostics.
- A game in two Steams (a native and a Flatpak one) is one tile: the copy played last, or the one found first.
- On macOS a library on another drive may make the system ask whether elecdex may read it; refused, it is skipped, and the diagnostics say where to allow it (Privacy & Security → Files and Folders).

## What is listed

| Left out | Why |
| --- | --- |
| A first install still downloading | Its manifest has neither the *installed* flag nor any depot yet. A game being updated stays, marked UPDATE |
| Tools | Proton, the Steam Linux Runtime, Steamworks Common Redistributables and other tools Steam installs, by their appid, their name, or a `toolmanifest.vdf` in their folder |
| Soundtracks | Steam installs a soundtrack under `steamapps/music/` rather than `common/`, and lists it as an app: there is nothing to start. An app with a folder under `common/` as well is shown. SteamVR, a tool with no `toolmanifest.vdf`, is shown |
| Broken manifests | One that does not parse, has no name, or names another appid than its file |
| Very large manifests | Over 1 MB: not read |
| Duplicates | The same game in a second Steam |

At most 64 libraries and 5,000 manifests are read; a manifest is read again only when its time or size changed.

## Starting a game

| System | How |
| --- | --- |
| Windows, macOS | `steam://rungameid/<appid>` handed to the system, which gives it to Steam; only if an app is registered for `steam://`, else the pane says none is |
| Linux, native Steam | `steam steam://rungameid/<appid>`, found on `PATH` (absolute entries only), else `/usr/games/steam` or `/usr/bin/steam` |
| Linux, Flatpak | `flatpak run com.valvesoftware.Steam steam://rungameid/<appid>` |
| Linux, snap | `snap run steam steam://rungameid/<appid>` |

- The page names a game by its appid only; the main process looks it up in its own list and builds the address itself, so no path, command or other `steam://` address can be sent from the page.
- A tile blinks for 0.6 seconds as it starts. Once Steam has taken it, the status line says `sent to Steam: <game>`: Steam itself may still be starting, and the game after it. Another game can be pressed while one is on its way; the same one twice starts it once. The line says the success of the game pressed last only, and any failure. A start that fails within 1.5 seconds (the command not found, an exit with an error) is said in red in the status line, and stays there for 4 seconds, not covered by the next press's notice. A popped-up pane goes when the blink of the game pressed last ends, unless a failure came after that press; a failure still in the status line then goes with it as a toast. A failure known after the pane went, or while it is behind a tab or minimised, is a toast.
- Steam decides the rest: it may ask to update the game first, or start itself.

## Diagnostics

With no Steam found the pane shows them in its place, with **LOOK AGAIN**, which looks for Steam now (no folder is watched while none is found, so a Steam installed meanwhile is found then); the pane's shortcut puts the keyboard on it. Otherwise the footer's ⓘ opens them over the list (ⓘ again, or Escape, closes them). **COPY** puts the text on the clipboard, to paste into an issue:

- elecdex's version, the system and how elecdex was installed (on Linux: the .deb, the AppImage);
- the program a game would be started with and where it was found, and the app registered for `steam://` (on Linux, where it may wait on `xdg-mime`, asked only over the list and when copying);
- each place tried and what was there (`ok`, `absent`, `no libraryfolders.vdf`, `unreadable`, `duplicate of …`), each library with its count of games or why it was not read, the folders watched;
- the form of `libraryfolders.vdf` (and why one was not read: too big, broken, unreadable), how many manifests were read and left out and why, and how the pictures are laid out in `librarycache`.

Your home folder is shown as `~` and your user name as `<user>`; no game's name and no account id is included. Other paths (`/mnt/games/…`) appear as they are, and the pane says so.

## Settings

| Key | Default | |
| --- | --- | --- |
| `steam.root` | `""` | The Steam folder to try first. Set in *Settings → steam* with **CHOOSE…**, in the system's own folder dialog, and only if the folder holds a Steam; **CLEAR** empties it. The page cannot set it otherwise; `settings.json` can be edited by hand |
| `steam.look` | `"icon"` | The tiles' pictures: `icon` (small square icons, as the launcher's), `cover` (the tall library covers), `logo` (the game's logo, else its icon; under a logo, which is the title itself, no name is written). Pictures kept by language (`logo_japanese.png`) are taken in the game's own language first, and the cover under both its names (`library_600x900`, `library_capsule`). One for every STEAM pane |

## Design documents

- [docs/steam.md](../steam.md) (Japanese): the whole design, with the reasons for each choice and the review record.
- [docs/steam-mock](../steam-mock/index.html): the mock the pane was built from.
