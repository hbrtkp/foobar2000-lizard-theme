# lizard for foobar2000

A theme for **foobar2000** with **Columns UI** and **JScript Panel 3**: the library and playlists in cards, an album page, a queue, history, statistics and a search. Light and dark, in English and Polish.

**[Download the latest release](https://github.com/hbrtkp/foobar2000-lizard-theme/releases/latest)** · [Polski opis](README.pl.md) · [Changelog](CHANGELOG.md)

![Albums in light mode](screenshots/01-albums-light.jpg)

![The album page in dark mode](screenshots/02-now-playing-dark.jpg)

> Screenshots of lizard 1.1.4 in foobar2000; the picture of the search is an illustration with a sample collection.

## What it does

- **Library in cards** – Albums, Artists, Labels, Genres, Releases (release types), Folders, Recently added and Most played. An album is one folder, so two copies of a record (FLAC and MP3) stay apart and compilations without an "album artist" tag stay whole. Sort by artist, catalogue number, album or year; type to filter.
- **Album page** – "Now playing" shows the album the music comes from: Play, Shuffle, Repeat, Add to queue, plays and clickable star ratings per track, genre, release type, medium with the disc that plays ("CD 1/4"), exact format and catalogue number as chips with icons, more albums of the artist. Tracks from outside the library get a page too.
- **Releases of several discs** – disc folders ("CD01 - …", "Disc 2") with the same album title are one album; every disc gets a heading in the cards and on the album page, with its name when the discs are named differently.
- **Pictures of artists, logos of labels and missing covers** – optional: found through MusicBrainz and its links to Wikidata / Wikimedia Commons, the Cover Art Archive and, with your own token, Discogs; saved in `lizard\data`. The whole library is gone through in the background. A cover is fetched only for an album that has none; your music folders are not touched. Off until you switch it on in the settings; a picture of your own always wins.
- **Playlists as cards** – a playlist opens as album cards in its own order and is arranged right there: drag a track, a selection or a whole album, remove with the cross or Delete, undo with Ctrl+Z, drop files and folders from Explorer. "Add to playlist" is in the menu of every album and track.
- **Search over the whole window** – tracks, albums, artists, genres, playlists and commands in one field. Names that begin with what you typed come first; accents do not matter. Enter plays, Shift+Enter queues, Ctrl+Enter only shows.
- **Queue, History, Loved** – lists in the right panel; double-click plays from there, the heart adds the playing track to Loved or to a playlist. Rows are selected with mouse and keyboard (Ctrl, Shift, Ctrl+A, Delete).
- **Its own counter** – a play counts only when a track is heard to its end. Plays, hearts and ratings are kept in the statistics of JScript Panel 3 and shared by copies of the same track. "Most played" ranks artists, albums or tracks.
- **A calm player bar** – transport, a thin progress bar, output device, volume and a sleep timer (after a chosen time or at the end of the album). Optionally the bar becomes a picture of the track in three bands (bass, mids, highs), learned while you listen.
- **Shuffle that stays where you are** – it mixes what you switch it on at (an album, a list, a playlist) and adds nothing to the queue.
- **Statistics** – listening calendar, year in review, library health, "on this day". Older history comes in from Last.fm, ListenBrainz or a CSV / JSON file.
- **Backup** – counts, hearts, ratings, settings and the listening history in one file, to restore after a reinstall or on another computer.
- **Track notifications**, five light palettes, and a window without the Windows title bar (through the UI Wizard add-on).

| | |
|---|---|
| ![A playlist as cards](screenshots/03-playlist-cards-light.jpg) | ![Most played](screenshots/05-most-played-light.jpg) |
| ![Artists](screenshots/12-artists-light.jpg) | ![Labels](screenshots/13-labels-light.jpg) |
| ![Genres](screenshots/14-genres-light.jpg) | ![Releases](screenshots/04-releases-light.jpg) |
| ![Recently added](screenshots/16-recently-added-light.jpg) | ![Artists in dark mode](screenshots/15-artists-dark.jpg) |
| ![Statistics](screenshots/06-statistics-light.jpg) | ![Year in review](screenshots/07-year-in-review-light.jpg) |
| ![Sources of listening history](screenshots/08-sources-light.jpg) | ![Search](screenshots/10-search-light.jpg) |

![Right panel](screenshots/09-right-panel.jpg)

![Player bar](screenshots/11-player-bar.jpg)

## Requirements

- Windows 10 or 11
- [foobar2000](https://www.foobar2000.org/download) 2.x, 64-bit
- [Columns UI](https://www.foobar2000.org/components/view/foo_ui_columns) 3.3 or newer
- [JScript Panel 3](https://github.com/nnyj/jscript-panel-docs/releases)
- [UI Wizard](https://github.com/The-Wizardium/UI-Wizard) (removes the Windows title bar; lizard draws its own window buttons)
- recommended: [Playback Statistics](https://www.foobar2000.org/components/view/foo_playcount) (the date added for "Recently added"; its existing play counts and ratings are taken over on the first start)

## Installation

1. Install foobar2000 and the add-ons above; choose Columns UI as the interface.
2. Download the [latest release](https://github.com/hbrtkp/foobar2000-lizard-theme/releases/latest) and unpack it.
3. Close foobar2000 and copy the folder `lizard` from `installation/3 - pliki (files)/foobar2000-v2` into the profile folder (`%APPDATA%\foobar2000-v2`, or `profile` next to `foobar2000.exe` in a portable installation).
4. Run `installation/4 - uklad (layout)/Importuj - Import.cmd` (or import `lizard.fcl` in Preferences → Display → Columns UI). This replaces the current Columns UI layout.
5. Add your music folders in Preferences → Media Library, and set Preferences → Display → UI Wizard → Frame style to **No Border**.
6. Recommended: set the divider width to 0 (Preferences → Display → Columns UI → Layout → Misc) and switch off the Columns UI notification balloon.

The full guide with pictures, in English and Polish, is **`Instrukcja - Guide.html`** in the package. **`Broszura - Brochure.html`** (also as PDF) is a visual tour.

## Updating

Close foobar2000 and copy the new `lizard` folder over the old one. The folders `lizard\data` and `lizard\backup` stay, so settings, history and backups are kept. The changelog says when the layout has to be imported again.

## Good to know

- The first opening of the library reads every track once and keeps the list of albums; later openings are immediate. Covers and track pictures are cached the same way.
- Everything the theme writes is in `lizard\data` (and `lizard\backup`) in the profile folder.
- The window: with the sidebar and the right panel open the library needs about 1024 points of width (1280 px at a Windows scale of 125 %, 1536 px at 150 %, 2048 px at 200 %). In a narrower window the right panel folds by itself, then the sidebar becomes its rail of icons; about 480 points is the least that is of use.
- The keyboard reaches what the mouse reaches: Tab and Shift+Tab move a frame over what can be clicked in a panel, Enter clicks it.
- Setting up the Columns UI playlist view by hand? Every value is in `lizard\columns-ui\playlist-view.txt`.
- The old list with columns is still there: right-click a playlist → "Open in the list view". It is drawn by Columns UI, so its scrollbar and column headers cannot be themed.
- Reading the scrobble history from Last.fm needs an API key whose owner has Last.fm Pro; a file export or ListenBrainz works without a key.
- Release types are read from `RELEASETYPE` / MusicBrainz tags; the tables are at the top of the "release types" section of `lizard\js\core.js`.

## Problems and ideas

Please open an [issue](https://github.com/hbrtkp/foobar2000-lizard-theme/issues). For a script error, include the text of the error window (file and line number) and the versions of foobar2000, Columns UI and JScript Panel 3.

## Author and licence

Copyright © 2026 Hubert Kapuściński. All rights reserved. Free for personal, non-commercial use; you may change the files for yourself. Publishing or redistributing lizard or a modified version needs the author's written permission. See [LICENSE.txt](LICENSE.txt).

Icons: [Lucide](https://lucide.dev) (ISC). Fonts: Rubik and JetBrains Mono (SIL OFL 1.1). foobar2000, Columns UI, JScript Panel 3 and UI Wizard are separate products of their authors and are not included.

## Support

If lizard serves you well, you can support its development:

- PayPal: https://www.paypal.com/paypalme/hbrtkp
- BuyCoffee: https://buycoffee.to/hbrtkp
