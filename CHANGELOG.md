# Changelog

All notable changes to lizard are written down here. Versions follow MAJOR.MINOR.PATCH:

- MAJOR – changes that need a new installation or break settings,
- MINOR – new features,
- PATCH – fixes.

Each entry says whether the layout has to be imported again.

## 1.1.3 – 2026-12-17

Layout: no need to import it again. Copy the new `lizard` folder over the old one (`lizard\data` stays).

### Changed

- **About lizard has addresses that can be clicked.** The window foobar2000 has for a message shows plain text, so an address in it could only be read. About (the settings menu of any panel) is now drawn by the theme: the project on GitHub – https://github.com/hbrtkp/foobar2000-lizard-theme, new here –, PayPal and BuyCoffee are rows that open their page in the browser. The Now playing panel shows it (and opens for it when it is folded); in the statistics layout it is a card over the page. Esc or the × closes it, and so does choosing Now playing, Queue, History or Loved (the panel then does what was asked: it folds, or shows that list); in Statistics a click beside the card closes it too. Where no panel can show it, the plain window is used as before, now with the address of the project.

- **Now playing in the sidebar slides the right panel out.** Until now this entry always folded the panel on the right (the page of the playing album took its room), so nothing in the sidebar brought the panel back. It now works as Queue, History and Loved do: a click shows the page of the playing album and slides the panel out, a second click folds it. A start of foobar2000 still begins with the panel folded.

### Fixed

- **"NaN" next to Releases in the sidebar.** Until the library browser had counted the library for the first time – a new installation that was opened in the statistics layout – the sidebar took its numbers from the scan of the statistics, which has a list where a number was expected. A badge is now shown for a number only.
- **Shuffle started from Most played was not told to the other panels.** "Play them all" or a row of the ranking, with shuffle on, mixed that list – but the player bar went on with what had been mixed before: the tip of the shuffle button named the earlier list, and switching shuffle off went by it.
- **Statistics, Library health: the tips of the two bar charts.** "Added per month" and "Decades" named their bars alike, so moving the mouse from a bar of one chart to the bar at the same place of the other left the tip of the first on screen.

## 1.1.2 – 2026-12-17

Layout: no need to import it again. Copy the new `lizard` folder over the old one (`lizard\data` stays).

Fixes found in a full round of tests: every panel at many sizes and scales of Windows, tags and files that are not what a script expects, dates, answers of the internet.

### Fixed

- **An artist, a label or a genre called "Constructor" stopped the library browser.** Names such as constructor, toString or \_\_proto\_\_ are also names of what every object of the script language has, and a table looked up by such a name answered with that instead of "not there": the browser failed while it read the library, and the statistics counted such an artist wrongly. Tables that are looked up by names from tags no longer hold anything of their own.
- **The collapsed sidebar in a low window.** Its sixteen icons need about 720 points of height – more than a small window has, and more than a usual screen has at 125 % or 150 % scale of Windows. Statistics then lay over the icon of the playlists, and the last icon was cut off. Now the icons move closer together, and when that is not enough the mouse wheel moves them; Statistics stays at the bottom.
- **Narrow panels and large scales of Windows (125 %, 150 %).** Several rows were longer than their panel, so buttons lay over each other or ran out of sight:
  - Album page: Play, Shuffle, Repeat, Add to queue and the menu. When the row does not fit, the buttons in the middle lose their words (an icon, with the word as its tip), then Play too.
  - Statistics: the tabs, "Scan now", the year and the way back. Words give way to icons step by step in the same way.
  - Statistics → Sources: the buttons of the Last.fm, ListenBrainz and import cards ran into the card beside them (first of all in Polish, where the words are longer). Each button now gets its share of the row.
  - Top bar: the search field reached under the buttons on the right in a narrow window.
  - Player bar: in a narrow window the five buttons in the middle and the volume lay over each other. The buttons move closer together and the volume slider gets shorter; below about 600 points Shuffle and Repeat are left out (both are on the album page and in the menu).
- **A row that was scrolled out of the list "Add to a playlist" could still be clicked.** 1.1.1 kept the album cards from taking clicks under the header of the library browser; the list "Add to a playlist" in the Now playing panel had the same fault, and a click on what is above the list could add the track to a playlist. Every list that scrolls now ends its click areas where it ends on screen.
- **Damaged files in `lizard\data`.** A file that was cut off or empty was already treated as missing; a file that could be read but held something else – a text where a number belongs, a list where a table belongs, as after an edit by hand or a file from another program – could stop a panel. Now a setting of another kind than its default gives way to the default, the kept results of the statistics (`library.json`, `stats-first.json`) are made anew when they are not built as expected, lines of the listening history that are no plays are passed over, and damaged entries of `pictures.json` and `covers.json` are left out.

## 1.1.1 – 2026-12-13

Layout: no need to import it again. Copy the new `lizard` folder over the old one (`lizard\data` stays).

### Added

- **Sort button in the albums of one artist.** Open an artist in Artists and the Sort button (top right) orders his albums by year, album title or catalogue number, ascending or descending – inside the three groups (albums, EPs, singles). The choice is remembered on its own, apart from the one of Albums and the one of the labels; to begin with the order is the one it was, the oldest first. In the order of the catalogue number the cards show that number. The list of artists itself has no Sort button.

### Fixed

- **The Sort button did not always answer, and neither did the way back.** The click areas of an album card reached beyond the edge of the list: a card that was scrolled partly under the header was still there for the mouse. At such a place a click on Sort – or on the button that leads back from an artist, a label, a genre or a release type – opened or played that album instead; in a library of short cards (singles, EPs) that is a large part of the places a list can be scrolled to. What is scrolled out of the list no longer takes a click.
- **Tracks appeared in the queue that nobody had queued.** A script cannot read foobar2000's queue, so lizard keeps a list of its own and follows the hints foobar2000 gives ("added", "removed", "a queued track started"). A track started by hand – a double click, Play on an album – gives the same hints as foobar2000's own "Add to playback queue", and was read as such: the tracks that were selected at that moment, often the rest of the album, went on the list. And when foobar2000 emptied its queue on such a start (its default), the list kept what was on it.
  - A track that is started by hand now queues nothing, and the list is emptied when foobar2000 empties its queue.
  - The list puts itself right: a track that begins by itself and not from the queue shows that foobar2000's queue is empty, and the list is emptied too. A list that is wrong from an earlier version is right again at the next track.
  - Queueing a long list through lizard no longer risks being counted twice when foobar2000 is slow to confirm it.
- **The number next to Recently added** was the number of tracks added in the last four weeks as the statistics scan found it, up to a week ago – not what the view lists, and out of step with the other numbers. It is now the number of albums the view lists (albums with a track that came into the library in the last four weeks), counted by the library browser together with the other numbers. The list of albums kept on disk is made anew once after the update; with a large library that takes a moment in the background.

## 1.1.0 – 2026-12-11

Layout: no need to import it again. Copy the new `lizard` folder over the old one (`lizard\data` stays). The library is read anew once after the update.

### Added

- **Releases of several discs are one album.** Disc folders ("CD01 - Live in Rosario", "Disc 2", "LP1") that sit in one folder and carry the same album title are shown as one album in Albums, Artists, Folders, on the album page and in playlists opened as cards; the sleep timer's "after this album" waits for the last disc. Copies in folders of their own (FLAC next to MP3) stay separate albums.
- **Disc headings** in album cards and on the album page: medium and number, tracks and length – for every release of several discs, whether the discs lie in folders of their own or in one folder and differ only by the DISCNUMBER tag. The names of the discs (tag SET SUBTITLE / DISCSUBTITLE, or the name in the disc folder) are shown when they differ.
- **Medium, disc and catalogue number on the album page**: "CD 1/4", "WEB", "12\" Vinyl 2/2" from the tags MEDIA / MEDIA TYPE, DISCNUMBER and TOTALDISCS, and the number from CATALOGNUMBER. Each is left out when its tag is missing. The formats of the MusicBrainz list are recognised (CD and its kinds, SACD, DVD, Blu-ray, vinyl, shellac, cassette, digital media and so on), and the short words common in file names (WEB, FILE, LP, MC).
- **More from the tags in the Info tab of the right panel**, in four sections: listening; the release (label, catalogue number, barcode, country, release date and first release, status, type, medium, disc with its name); the track (track number, album artist, composer, lyricist, producer, remixer, DJ mix, conductor, performer, BPM, key, ISRC, language, comment); the file (format, bitrate, ReplayGain, size, length, folder). A row is shown only when the tag is there. The names the tags have in MP3 and in FLAC files are both read (PUBLISHER / LABEL, MEDIA TYPE / MEDIA, the MusicBrainz tags). A long tab scrolls; a value that is cut off is shown in full by the tooltip.
- **The chips of the album page have icons and stand in two rows**: genre, release type and plays; below them medium, format and catalogue number.
- **Labels** in the Library section of the sidebar: record labels from the LABEL tag (PUBLISHER in MP3 files), shown as tiles like Artists; a click opens the albums of the label. An album without the tag belongs to no label. The number next to the entry says how many labels there are; Releases now shows the number of release types in the same way. In the list-view layout the entry opens the library sorted by label.
- **Logos of your own for the labels**: a PNG or JPG file named like the label ("Bedrock Records.png") in the folder `lizard\data\labels` of the profile is shown on the tile; without one the tile shows the cover of the label's newest album. Characters that a file name cannot hold are written as `_`.
- **Sort button in Albums and in the view of one record label** (top right): by artist, catalogue number, album or year, each ascending or descending. An album without a catalogue number or a year comes last; numbers inside a catalogue number are compared as numbers ("BED9" before "BED10"). The cards show the catalogue number in the view of a label, and in Albums while they are in the order of that number.
- **Pictures of artists, logos of labels and missing covers from the internet** (Settings > Pictures from the internet; off until you switch it on). For a tile that comes into view without a picture lizard asks MusicBrainz which artist or label it is – by the MusicBrainz ids in the tags where there are any, by name otherwise, and then only an exact match counts – and follows its links: a picture or logo at Wikimedia Commons, the Wikidata item (image, logo image) and, with a personal Discogs token, Discogs. The picture is saved as `lizard\data\artists\<name>.jpg` or `lizard\data\labels\<name>.png` and shown on the tile from then on.
  - A picture of your own with that name is never replaced.
  - **The whole library, in the background.** The tiles on screen come first; when none of them waits, lizard goes through the library by itself – an artist, an album without a cover, a label, and so on in turn. It runs while a layout with the library browser is open, takes many hours with a large library (MusicBrainz allows one request a second) and goes on where it stopped after a new start.
  - **Covers only for albums that have none** – neither in the audio files nor as a picture in the folder, which foobar2000 itself is asked about. The release is named by the MusicBrainz ids of the tags or searched by artist and title (only the same title, the same artist and a full score count); the front picture comes from the Cover Art Archive or, with a token, from the search of Discogs. It is kept in `lizard\data\covers` and shown wherever the album has no cover of its own. Nothing is written into the music folders and no cover that is there is replaced.
  - MusicBrainz is asked at most once a second, one tile at a time. What has no picture is asked again after 30 days, what failed after an hour; a server that says "busy, try again later" is asked again after 4 and 8 seconds.
  - When one source does not give the picture, the next one is tried for the same name. A source that fails twice in a row is left alone for 15 minutes while the others go on. When nothing answers at all (three names in a row) lizard waits two minutes and then goes on by itself. A download that ends after lizard stopped waiting for it is still used.
  - Pictures of Wikimedia are fetched under the name of the theme and in a width Wikimedia keeps ready, as its rules for programs ask.
  - A downloaded file that turns out to be no picture is thrown away. A Discogs token that Discogs does not accept is reported once. When a request fails, the reason is written to the console of foobar2000 and to `lizard\data\pictures.json`; switching the setting off and on tries again at once.
  - What is sent: the names of artists and labels, the artist and title of albums without a cover and the MusicBrainz ids from the tags, to musicbrainz.org, wikidata.org, commons.wikimedia.org, coverartarchive.org and (with a token) api.discogs.com. Nothing else, and nothing while the switch is off.

### Changed

- **A new start of foobar2000 opens Now playing.** Settings > Start in Now playing switches that off; then the view that was open is shown, as before. Switching the layout or the mode is no new start.
- **Every list of the library is found where it was left** – after another view (as before), and now also after Statistics or the playlist was on screen and after foobar2000 was closed and started again. The places of the 300 lists used last are kept in `lizard\data\places.json`.
- **The sidebar in a low window** scrolls (mouse wheel) instead of drawing its sections over each other; Insights stay at the bottom.
- **The counters in the sidebar stay when the library changes** (an album copied into the music folder, files removed): the number of tracks is the live one and the other numbers follow as soon as the library browser has counted again. Before, all of them but the track count disappeared – for good in a layout without the browser.
- **Now playing shows the whole album of the playing track** also right after its folder was copied into the library: the library is read again when the list of it that foobar2000 keeps has caught up, and until then the page is put together from what the library and the playing playlist have. Before, such an album could stay incomplete, with the playing track missing from the page.
- **Now playing follows the playing track**: when another track begins (shuffle, the next album) or the page is opened, the row of the playing track is brought into view. A list that was scrolled by hand in the last few seconds stays where it is, and so does the page of an album opened from the library.

## 1.0.0 – 2026-12-09

First public release.

- **Library browser**: Albums, Artists, Genres, Releases, Folders, Recently added, Most played; sorting and filtering; one folder is one album.
- **Album page** ("Now playing") with Play, Shuffle, Repeat, Add to queue, plays, clickable ratings, genre and exact format; also for tracks from outside the library.
- **Playlists as cards**: a playlist opens as album cards in its own order; selecting, removing, dragging tracks and albums, undo, dropping files from Explorer; the list view of Columns UI stays available.
- **"Add to playlist"** in the menus of albums, tracks and the rows of the right panel.
- **Right panel**: Now playing with all tracks of what plays and Info; Queue, History and Loved as lists; selecting rows with mouse and keyboard; the heart picker for playlists; the panel folds away.
- **Search** over the whole window: tracks, albums, artists, genres, playlists, commands; names that begin with the typed text first.
- **Own counter**: a play counts when a track is heard to its end; plays, hearts, ratings and dates in the statistics of JScript Panel 3; counts, dates and ratings of Playback Statistics are taken over once.
- **Player bar**: thin progress bar (optionally the track as three bands, learned while listening); shuffle that mixes what you switch it on at; repeat; heart; sleep timer; output device; volume.
- **Statistics**: Overview, Year in review, Library health, Sources (Last.fm, ListenBrainz, import from a CSV / JSON file).
- **Backup and restore** of counts, hearts, ratings, settings and the listening history.
- Track notifications, light and dark mode, five light palettes, English and Polish, keyboard shortcuts.
- Window without the Windows title bar (UI Wizard, Frame style "No Border") with lizard's own Minimise and Close buttons.
- Guide and brochure in Polish and English.
