# Changelog

All notable changes to lizard are written down here. Versions follow MAJOR.MINOR.PATCH:

- MAJOR – changes that need a new installation or break settings,
- MINOR – new features,
- PATCH – fixes.

Each entry says whether the layout has to be imported again.

## 1.1.4 – 2026-12-24

Layout: no need to import it again. Copy the new `lizard` folder over the old one (`lizard\data` stays).

This version carries the repairs that came out of an audit of the whole theme, the fix of a reported bug (the genre label in the Now playing panel), and the repair of what screenshots taken in foobar2000 with a library of 216,000 tracks showed.

### Changed

- **One rule for a play.** The Plays counter and History have always counted a track that was heard to its end; the log the statistics are made of counted from the half of the track on, so the same track could have two numbers. The log now goes by the same rule: a play is a track heard to its end. A skip is a track replaced by another one before its half (or before four minutes); what lies in between is neither. What was logged until now stays as it is, and listens imported from Last.fm or ListenBrainz keep the rule of where they come from.
- **An imported history and what is played in foobar2000 are one history.** Once a history had been imported (Last.fm, ListenBrainz, a file), the statistics showed the imported listens only – whatever was played in foobar2000 afterwards was logged but not counted, unless it came back through a sync. Both are counted now; a play that is in both (scrobbled and logged) counts once.
- **Library health shows the numbers of albums and artists the sidebar shows.** The library browser counts an album as a folder and an artist as the artist of an album; the scan of the statistics counts by the tags of the tracks. One name showed two numbers. When the browser has counted the library, its numbers are used in both places.
- **Names are put in order by their plain letters.** In Artists, Genres and Labels, and in the orders "by artist" and "by title" of the Sort button, a name that begins with a Polish, Czech or French letter stood after Z. It now stands with its plain letter (Ł with L, Ś with S, É with E). The filter of the library and of the playlist picker finds such names by their plain letters too, as the search always did.
- **A narrow window: the panels at the sides make room by themselves.** The sidebar and the right panel keep their width, so in a narrow window – or at a Windows scale of 150 % or 200 % – the middle was left with too little for the page: buttons of the album page ended up outside the panel. Now the right panel folds to its strip when the middle has less than it needs, then the sidebar becomes its rail of icons; they come back, the sidebar first, when there is room again. The settings are not touched, and a panel that is asked for by name (Now playing, Queue, History, Loved, the arrow of the strip) is shown all the same. With both panels open the library needs about 1024 points of width; about 480 points is the least that is of use.
- **The keyboard reaches what the mouse reaches.** Tab and Shift+Tab move a frame over what can be clicked in a panel, Enter clicks it, Esc takes the frame away. The keys a panel had before work as before.
- **Text is easier to read.** Track numbers, the counters next to playlists, the hint of the filter and a few other texts were drawn in a colour meant for scrollbars (a contrast of about 2 : 1). Every colour text is written in now keeps 4.5 : 1 against its background, in the dark palette and in all five light ones, "contrast" included; the labels in the light palettes and the headings of the cards were adjusted for that.
- **The settings menu says where the fetching of pictures stands.** "Pictures from the internet" lists how many names have a picture, how many have none anywhere and how many are tried again, a break that is on and what went wrong last. Until now this was written to the console only.
- **A backup carries no keys of accounts.** The API key of Last.fm and the token of Discogs are left out of the backup file; restoring keeps the ones that are set.
- **Clear asks before it empties a queue of several tracks.**
- **Sleep timer: the time you type may be hours.** "1h", "1,5 h", "1h30" and "1:30" are understood next to minutes; what is no time says so instead of being passed over ("1h" used to set one minute).
- **The pictures in README, the guide and the brochure are screenshots of this version in foobar2000** (they were illustrations with a sample collection, drawn for 1.0.0). Labels, Genres, Recently added and Artists in dark mode are new among them; the picture of the search is still the illustration.

### Fixed

- **Now playing panel: a long genre ran past the edge of the panel.** A genre tag that holds several names in one value ("Hip-Hop, Pop Rap, Contemporary R&B"), or simply a long name, had its label drawn as wide as the text – over the frame of the panel and out of it. The label now keeps to the width of the panel: the name is cut short with dots, the count of further genres ("+2") stays in view, and the tip shows the whole tag. The label with the kind of file ("MP3 CBR 320 kbps") keeps to the panel in the same way when the panel is made very narrow.
- **A settings file that could not be read cost every setting.** A `config.json` that was cut short (a write that did not finish, an edit by hand that went wrong) was replaced by the defaults without a word. The damaged file is now kept as `config.damaged.json`, and the settings of the last good copy (`config.bak.json`) are used.
- **Esc with the list of the Sort button open** left the page of the artist instead of closing the list; in Albums it did nothing.
- **Backspace held down to empty the filter** went on to leave the view when the last letter was gone.
- **Backspace after an emoji** took away half of it.
- **About lizard in a low panel** (a small window, a large scale of Windows): the addresses at the bottom were cut off. The text that is only read now gives way, so the three addresses always fit.
- **An import that got no answer at all** stayed "running" until foobar2000 was started again. After a minute without an answer it is tried again like any other failure, and then ends with a message.
- **Another user name for Last.fm or ListenBrainz** added the new listens to those of the name before. The history of the name before is now replaced.
- **History from a file:** a date written day first with dots ("07.12.2026 16:20") is read; a file that is not UTF-8 is named instead of being imported with broken names.
- **The search did not find a name of one character** (an artist "M", an album "X"). One character now finds what is called exactly that.
- **The log of the track change notification grew with every track.** It holds the last start only now.
- **Volume:** a key changed it by 5 % of the slider, a notch of the wheel by 4 %. Both are 5 %.
- **History in the right panel** wrote its dates day first in every language, and listening times read "h" and "m" in Polish as well. Both follow the language file.
- **Statistics, the Last.fm tab:** a problem and a running import were told apart by the colour of a dot alone. A problem is a full dot, a running import a ring.
- **Playlist tabs:** "Close tab" on the only tab did nothing; it is greyed there.
- **Playlist footer:** in a narrow footer the text of the playlist and the text of the selection could run into each other.
- **One of something is written as one.** "1 albums", "1 tracks" and "1 plays" in Artists, Labels, Genres, the heading of a playlist, Most played, the search and the statistics read "1 album", "1 track", "1 play".
- **Statistics: the numbers at the axis of a chart were cut short** ("216,..." for 216,060) as soon as they had more than five characters. The axis takes the room its longest number needs.
- **Library health: a tag that holds a tab** (it happens in badly written files) shifted everything read for that track, so a year stood among the formats and "Added per month" had a bar named "/". Such a track is now read field by field, as the library browser already did; Now playing does the same. Press "Scan library now" once to have the page counted again.
- **Library health, Decades:** a year that cannot be right (2104) made a decade of its own after the 2020s.
- **Statistics, Sources: "Last sync" told its date twice** once the sync was older than a day and a half.
- **Year in review:** the range under the heading began "1 Jan" in English next to "Dec 24, 2026"; it follows the order of the language now. The count next to a top track has room for more than three digits.
- **Info tab:** the release type "EP" was written "Ep".
- **Library, a playlist: the shadow of a row being dragged** was cut off by a few pixels at the right edge of the list.
- **Pictures** are fetched from https addresses only, whatever the answer of a server says.
- **Keyboard shortcuts...** in the settings lists the keys of a playlist in the library (Delete, Ctrl+A, Ctrl+Z, Esc), which were missing.
- For a bug report: `"debug": true` in `config.json` writes the failures the theme passes over (a file that is not there, an answer that is no JSON) to the console.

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
