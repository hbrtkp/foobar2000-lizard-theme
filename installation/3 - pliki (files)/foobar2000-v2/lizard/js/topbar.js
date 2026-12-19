// lizard for foobar2000 - top bar panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Main menu (the three lines), library search, notification switch, Dark / Light
// switch, settings and the window buttons. The stretch between the menu and the
// search field is left empty: it is where the window is grabbed to move it.

var TB = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    stats: false
};

LZ.setHeight(LZ.s(54));   // grows while the search palette is open (TB.setHeight)

TB.mainMenu = function (x, y) {
    var roots = ['File', 'Edit', 'View', 'Playback', 'Library', 'Help'];
    var m = window.CreatePopupMenu(), subs = [], mgrs = [], i;
    for (i = 0; i < roots.length; i++) {
        subs[i] = window.CreatePopupMenu();
        mgrs[i] = fb.CreateMainMenuManager(roots[i]);
        mgrs[i].BuildMenu(subs[i], (i + 1) * 1000);
        subs[i].AppendTo(m, 0, LZ.t('menu.' + roots[i].toLowerCase()));
    }
    var id = m.TrackPopupMenu(x, y);
    var k = Math.floor(id / 1000) - 1;
    // ExecuteByID takes the id relative to the base passed to BuildMenu
    if (k >= 0 && k < mgrs.length) mgrs[k].ExecuteByID(id - (k + 1) * 1000);
    for (i = 0; i < roots.length; i++) mgrs[i].Dispose();
    m.Dispose();
};

// Dark / Light switches Columns UI itself, so the playlist, the tabs and all
// lizard panels change together. lizard goes back to "Follow Columns UI".
TB.setMode = function (wantDark) {
    var follow = LZ.cfg.appearance === 'auto';
    if (follow && LZ.isDark() === wantDark) return;
    if (window.IsDark === wantDark || LZ.setColumnsMode(wantDark)) {
        if (!follow) {
            LZ.cfg.appearance = 'auto';
            LZ.applyConfig();
            LZ.saveCfg();
        }
        return;
    }
    // The mode file is missing: switch the lizard panels only and say where the
    // Columns UI setting is.
    LZ.cfg.appearance = wantDark ? 'dark' : 'light';
    LZ.applyConfig();
    LZ.saveCfg();
    utils.ShowPopupMessage(LZ.t('modeTip'), 'lizard');
};

TB.toggleToast = function () {
    LZ.cfg.toast.enabled = !LZ.cfg.toast.enabled;
    LZ.saveCfg();
    window.Repaint();
};

// ---------------------------------------------------------------- search palette

// Clicking the search field opens lizard's own search instead of the foobar2000
// search window. A panel cannot draw over its neighbours, so the top bar grows
// while the palette is open and the rest of the window moves down a little.
// The library is asked only after typing stops for a moment.
TB.search = null;
TB.BAR_H = LZ.s(54);
TB.OPEN_H = LZ.s(500);
TB.FILTERS = ['all', 'tracks', 'albums', 'artists', 'genres', 'commands'];

// The palette is only as high as what it shows (up to TB.OPEN_H), so it takes no
// more room from the window than its rows need.
TB.searchHeight = function () {
    var s = LZ.s, S = TB.search, content = 0;
    for (var i = 0; i < S.items.length; i++) content += S.items[i].label ? s(26) : (S.items[i].big ? s(46) : s(40));
    if (!S.rows.length) content = s(42);
    return Math.min(TB.OPEN_H, s(6) + s(46) + s(6) + content + s(34) + s(14));
};

// What the other panels said about their heights: together with the bar itself that is the window.
TB.sizes = { row: 0, bar: 0 };
TB.fullHeight = function () {
    return TB.sizes.row > 0 ? TB.BAR_H + TB.sizes.row + TB.sizes.bar : 0;
};

TB.setHeight = function () {
    // the search takes the whole window when its height is known; otherwise only the room its rows need
    var full = TB.search ? TB.fullHeight() : 0;
    TB.full = full > 0;
    var h = TB.search ? (full || TB.searchHeight()) : TB.BAR_H;
    LZ.setHeight(h);
};

TB.openSearch = function () {
    if (TB.search) return;
    TB.search = { text: '', edit: new LZ.Edit('', 120), sel: 0, first: 0, reveal: true, filter: 'all', tracks: [], albums: [], artists: [], genres: [], total: 0, items: [], rows: [], timer: 0, card: null };

    // the list must exist before the panel grows: changing the height repaints at once
    TB.buildItems();
    LZ.notify('searchOpen', '1');       // the panels below step aside
    TB.setHeight();
    window.Repaint();
};

TB.closeSearch = function () {
    if (!TB.search) return;
    if (TB.search.timer) window.ClearTimeout(TB.search.timer);
    TB.search = null;
    if (TB.indexList) {
        TB.indexList.Dispose();
        TB.indexList = null;
    }
    // the click areas of the palette go with it: a click that arrives before the next
    // repaint must not reach a field that is no longer there
    TB.hit.reset();
    TB.full = false;
    TB.setHeight();
    LZ.notify('searchOpen', '0');
    window.Repaint();
};

// Every word must match; quotes keep words like AND or NOT from being read as operators.
TB.query = function (text) {
    var words = LZ.trim(text).replace(/"/g, ' ').split(/\s+/), out = [];
    for (var i = 0; i < words.length; i++) if (words[i]) out.push('"' + words[i] + '"');
    return out.join(' ');
};

TB.words = function (text) {
    var raw = LZ.lower(LZ.trim(text)).replace(/"/g, ' ').split(/\s+/), out = [];
    for (var i = 0; i < raw.length; i++) if (raw[i]) out.push(raw[i]);
    return out;
};

// ---------------------------------------------------------------- what matches, and how well

// Letters with marks are found by their plain letter ("bjork" finds Bjork with dots).
TB.FOLD = {};
(function () {
    var groups = ['a\u00E0\u00E1\u00E2\u00E3\u00E4\u00E5\u0105\u0101', 'c\u00E7\u0107\u010D', 'd\u010F\u0111', 'e\u00E8\u00E9\u00EA\u00EB\u0119\u011B\u0113', 'g\u011F', 'i\u00EC\u00ED\u00EE\u00EF\u012B\u0131', 'l\u0142\u013E', 'n\u00F1\u0144\u0148', 'o\u00F2\u00F3\u00F4\u00F5\u00F6\u00F8\u0151\u014D', 'r\u0159', 's\u015B\u0161\u015F\u00DF', 't\u0165\u0163', 'u\u00F9\u00FA\u00FB\u00FC\u016F\u0171\u016B', 'y\u00FD\u00FF', 'z\u017A\u017C\u017E'];
    for (var g = 0; g < groups.length; g++) for (var k = 1; k < groups[g].length; k++) TB.FOLD[groups[g].charAt(k)] = groups[g].charAt(0);
})();

// A name as it is compared: small letters, no marks, words separated by one space.
TB.norm = function (text) {
    var s = LZ.lower(text === undefined || text === null ? '' : text);
    if (/[^\x00-\x7F]/.test(s)) s = s.replace(/[^\x00-\x7F]/g, function (ch) { return TB.FOLD[ch] || ch; });
    return LZ.trim(s.replace(/[\s\-_.,;:!?()\[\]{}\/\\&+'"*#@~`^=<>|%$]+/g, ' '));
};

// How well a name answers what was typed (words: the typed words, phrase: the same as one text).
//   6  the name is exactly that            5  the name begins with it ("dj h" -> DJ Hell)
//   4  it stands at the beginning of a word inside the name (a little more the earlier it stands)
//   3  every typed word begins a word of the name, in any order
//   2  as 3, but a word of three or more letters may also stand inside a word
//   0  no match - one or two letters must always begin a word, so "h" does not find "Shadow"
TB.score = function (norm, words, phrase) {
    if (!norm) return 0;
    var i;
    for (i = 0; i < words.length; i++) if (norm.indexOf(words[i]) < 0) return 0;
    if (norm.indexOf(phrase) === 0) return norm.length === phrase.length ? 6 : 5;
    var padded = ' ' + norm, loose = false;
    var at = padded.indexOf(' ' + phrase);
    if (at >= 0) return 4 + 0.5 / (1 + at);         // the earlier in the name, the better
    for (i = 0; i < words.length; i++) {
        if (padded.indexOf(' ' + words[i]) >= 0) continue;
        if (words[i].length < 3) return 0;
        loose = true;
    }
    return loose ? 2 : 3;
};

// The best of a list: scoreOf gives the score of an entry (0: leave out), tie puts
// equal scores in order. Returns the first `limit` and how many there were in all.
TB.rank = function (list, scoreOf, tie, limit) {
    var hits = [], i;
    for (i = 0; i < list.length; i++) {
        var sc = scoreOf(list[i]);
        if (sc) hits.push([sc, i]);
    }
    hits.sort(function (a, b) { return b[0] - a[0] || tie(list[a[1]], list[b[1]]) || a[1] - b[1]; });
    var out = [];
    for (i = 0; i < hits.length && i < limit; i++) out.push(list[hits[i][1]]);
    out.total = hits.length;
    return out;
};

// ---------------------------------------------------------------- the library, as the browser knows it

// The library browser keeps a list of every album (data\library-index.tsv). The search
// reads it too: every artist, album and genre of the library is then looked through at
// once and in full - not only the first tracks a query happens to return. Without that
// list (the browser was never opened) the names are collected from a query instead.
TB.index = null;
TB.indexMark = '';
TB.indexList = null;      // the tracks of the library in the order of the list (for covers and for playing an album)
TB.RESULTS = 60;        // rows of one kind that are kept

TB.indexJob = null;
TB.loadIndex = function () {
    var path = LZ.dataDir + 'library-index.tsv', src = LZ.cfg.libSourceGuid ? plman.FindByGUID(LZ.cfg.libSourceGuid) : -1;
    if (src < 0 || !fb.IsLibraryEnabled()) {
        TB.index = null;
        return;
    }
    var count = plman.GetPlaylistItemCount(src), stamp = '';
    // read again only when the file changed (told by its date; failing that by its size)
    try {
        stamp = String(utils.GetLastModified(path));
    } catch (e) {
        try {
            stamp = 's' + utils.GetFileSize(path);
        } catch (e2) {
            stamp = '?';
        }
    }
    var mark = stamp + ':' + count;
    if ((TB.index && TB.indexMark === mark) || (TB.indexJob && TB.indexJob.mark === mark)) return;
    TB.index = null;
    TB.indexMark = '';
    var lines = LZ.readLines(path), head = lines.length ? lines[0].split('\t') : [];
    // the list must be the one of the library as it is now
    if (head[0] !== 'lizard-index 1' || parseInt(head[1], 10) !== count) {
        TB.indexJob = null;
        return;
    }
    // a long list is taken in a few thousand lines at a time, so the window never waits for it
    var J = TB.indexJob = { mark: mark, lines: lines, at: 1, albums: [], artists: [], genres: [], byArtist: LZ.dict(), byGenre: LZ.dict(), count: count, src: src };
    var various = LZ.t('lib.various');
    var step = function () {
        if (TB.indexJob !== J) return;          // a newer list is being read instead
        var end = Math.min(J.lines.length, J.at + 3000);
        for (var i = J.at; i < end; i++) {
            var f = J.lines[i].split('\t');
            if (f.length < 11) continue;
            // the artist of an album, named as the browser names it
            var artist = LZ.trim(f[2]) || (f[4] === '1' ? various : (LZ.trim(f[3]) || '?'));
            if (LZ.isVarious(artist)) artist = various;
            var an = TB.norm(artist), al = TB.norm(f[1]), ak = LZ.lower(artist), genre = LZ.trim(f[6]), gk = LZ.lower(genre);
            J.albums.push({ album: f[1], artist: artist, year: /^\d{4}$/.test(f[5]) ? f[5] : '', start: parseInt(f[8], 10) || 0, count: parseInt(f[9], 10) || 0, n: al, both: an + ' ' + al });
            if (!J.byArtist[ak]) J.artists.push(J.byArtist[ak] = { name: artist, n: an, count: 0 });
            J.byArtist[ak].count++;
            if (genre) {
                if (!J.byGenre[gk]) J.genres.push(J.byGenre[gk] = { name: genre, n: TB.norm(genre), count: 0 });
                J.byGenre[gk].count++;
            }
        }
        J.at = end;
        if (end < J.lines.length) {
            window.SetTimeout(step, 10);
            return;
        }
        TB.index = { albums: J.albums, artists: J.artists, genres: J.genres, count: J.count, src: J.src };
        TB.indexMark = J.mark;
        TB.indexJob = null;
        // a search that was answered without the list meanwhile is answered again, in full
        if (J.late && TB.search && LZ.trim(TB.search.text).length >= 2) TB.runSearch();
    };
    step();
    if (TB.indexJob) J.late = true;
};

TB.indexTracks = function () {
    if (!TB.indexList && TB.index && TB.index.src < plman.PlaylistCount && plman.GetPlaylistItemCount(TB.index.src) === TB.index.count) TB.indexList = plman.GetPlaylistItems(TB.index.src);
    return TB.indexList;
};

// Names (artists or genres) collected from the tracks a query returns - the way without the list of the browser.
TB.names = function (fields, pattern, raw, words, phrase, limit) {
    var conds = [], f, i;
    for (f = 0; f < fields.length; f++) {
        var one = [];
        for (i = 0; i < raw.length; i++) one.push(fields[f] + ' HAS "' + raw[i] + '"');
        conds.push('(' + one.join(' AND ') + ')');
    }
    var list = null, seen = LZ.dict(), all = [];
    try {
        list = fb.GetLibraryItems(conds.join(' OR '));
    } catch (e) {}
    if (!list) return all;
    var part = list.Take(6000);
    list.Dispose();
    var rows = LZ.tf(pattern).EvalWithMetadbs(part).toArray();
    part.Dispose();
    for (i = 0; i < rows.length; i++) {
        var vals = rows[i].split('\t');
        for (var v = 0; v < vals.length; v++) {
            var name = LZ.trim(vals[v]), low = LZ.lower(name);
            if (!name) continue;
            if (!seen[low]) all.push(seen[low] = { name: name, n: TB.norm(name), count: 0 });
            seen[low].count++;
        }
    }
    return TB.rank(all, function (e) { return TB.score(e.n, words, phrase); }, TB.byCount, limit);
};

// Equal scores: the name with more albums first, then by the alphabet.
TB.byCount = function (a, b) {
    return b.count - a.count || (a.n < b.n ? -1 : (a.n > b.n ? 1 : 0));
};

// Tracks: first the ones whose title answers, then the ones found by their artist or
// album. foobar2000 finds the candidates; they are put in order here.
TB.searchTracks = function (S, words, phrase, wantAlbums) {
    var raw = TB.words(S.text), seen = LZ.dict(), hits = [], parts = [], titleQ = [], i, cut = false;
    for (i = 0; i < raw.length; i++) titleQ.push('title HAS "' + raw[i] + '"');
    var tf = LZ.tf('$if2(%title%,%filename%)\t$if2(%artist%,?)\t%album%\t$if2(%album artist%,%artist%)\t%length%\t$left(%date%,4)\t%codec%\t%path%|%subsong%');
    var take = function (query, titleOnly) {
        var list = null;
        try {
            list = fb.GetLibraryItems(query);
        } catch (e) {}
        if (!list) return;
        if (list.Count > 4000) cut = true;
        var part = list.Take(4000);
        list.Dispose();
        var rows = tf.EvalWithMetadbs(part).toArray();
        for (var k = 0; k < rows.length; k++) {
            var r = rows[k].split('\t'), id = r[7], rank = 0, st = TB.score(TB.norm(r[0]), words, phrase);
            if (seen[id]) continue;
            if (st) {
                rank = 20 + st;
            } else if (!titleOnly) {
                var sa = TB.score(TB.norm(r[1]), words, phrase), sb = sa ? 0 : TB.score(TB.norm(r[2]), words, phrase);
                if (sa) rank = 10 + sa;
                else if (sb) rank = 5 + sb;
                else if (TB.score(TB.norm(r[0] + ' ' + r[1] + ' ' + r[2] + ' ' + r[3]), words, phrase)) rank = 1;
            }
            if (!rank) continue;
            seen[id] = true;
            hits.push({ rank: rank, at: hits.length, part: part, k: k, r: r });
        }
        parts.push(part);
    };
    take(titleQ.join(' AND '), true);
    take(TB.query(S.text), false);
    hits.sort(function (a, b) { return b.rank - a.rank || a.at - b.at; });
    S.total = hits.length;
    S.totalMore = cut;
    var albumsSeen = LZ.dict();
    for (i = 0; i < hits.length; i++) {
        var h = hits[i], r = h.r;
        if (S.tracks.length < TB.RESULTS) S.tracks.push({ handle: h.part.GetItem(h.k), title: r[0], artist: r[1], album: r[2], length: r[4] });
        if (wantAlbums && r[2]) {
            // without the list of the browser: the albums the found tracks are on
            var key = LZ.lower(r[3]) + '|' + LZ.lower(r[2]);
            if (!albumsSeen[key] && S.albums.length < TB.RESULTS) {
                albumsSeen[key] = true;
                S.albums.push({ handle: h.part.GetItem(h.k), album: r[2], artist: r[3], year: r[5], codec: r[6] });
            }
        }
        if (S.tracks.length >= TB.RESULTS && (!wantAlbums || S.albums.length >= TB.RESULTS)) break;
    }
    for (i = 0; i < parts.length; i++) parts[i].Dispose();
};

TB.runSearch = function () {
    var S = TB.search;
    if (!S) return;
    S.timer = 0;
    S.tracks = [];
    S.albums = [];
    S.artists = [];
    S.genres = [];
    S.total = 0;
    S.totalMore = false;
    var phrase = TB.norm(S.text), words = phrase ? phrase.split(' ') : [], raw = TB.words(S.text);
    if (phrase.length >= 2) TB.loadIndex();      // every artist, album and genre, when the browser has listed them (kept between searches)
    var lib = TB.index;
    if (phrase.length >= 2 && raw.length && fb.IsLibraryEnabled()) {
        var named = function (e) { return TB.score(e.n, words, phrase); };
        if (lib) {
            S.artists = TB.rank(lib.artists, named, TB.byCount, TB.RESULTS);
            S.genres = TB.rank(lib.genres, named, TB.byCount, TB.RESULTS);
            // an album by its title first; then by "artist title" (the albums of an artist that was typed)
            S.albums = TB.rank(lib.albums, function (a) {
                var t = TB.score(a.n, words, phrase);
                return t ? 10 + t : TB.score(a.both, words, phrase);
            }, function (a, b) { return a.both < b.both ? -1 : (a.both > b.both ? 1 : 0); }, TB.RESULTS);
        } else {
            // album artists, the same names the library browser lists
            S.artists = TB.names(['%album artist%', 'artist'], '$if2(%album artist%,$if2(%artist%,?))', raw, words, phrase, TB.RESULTS);
            S.genres = TB.names(['genre'], '$meta_sep(genre,\t)', raw, words, phrase, TB.RESULTS);
        }
        TB.searchTracks(S, words, phrase, !lib);
    }
    S.sel = 0;
    S.first = 0;
    TB.buildItems();
    window.Repaint();
};

TB.commands = function () {
    var views = ['albums', 'artists', 'labels', 'genres', 'releases', 'folders', 'recent', 'top', 'history', 'loved'], out = [], i;
    out.push({ title: LZ.t(LZ.isDark() ? 'cmd.light' : 'cmd.dark'), sub: LZ.t('cmd.view'), icon: LZ.isDark() ? 'sun' : 'moon', run: function () { TB.setMode(!LZ.isDark()); } });
    out.push({ title: LZ.t('nav.statistics'), sub: LZ.t('cmd.view'), icon: 'chart', run: function () { if (!TB.stats) LZ.switchLayout(LZ.cfg.layoutStats); } });
    for (i = 0; i < views.length; i++) {
        out.push({ title: LZ.t('nav.' + views[i]), sub: LZ.t('nav.library'), icon: LZ.VIEWS[views[i]].icon, run: (function (v) { return function () {
            if (v === 'history' || v === 'loved') {
                // these two are lists of the panel on the right
                LZ.notify('aboutClose');
                LZ.cfg.side = v;
                LZ.cfg.place = 'side';
                LZ.cfg.npCollapsed = false;
                LZ.saveCfg();
                if (TB.stats) LZ.switchLayout(LZ.hasLibraryLayout() ? LZ.cfg.layoutLibrary : LZ.cfg.layoutMain);
            } else {
                LZ.showLibrary(v);
            }
        }; })(views[i]) });
    }
    out.push({ title: LZ.t(LZ.cfg.toast.enabled ? 'cmd.toastOff' : 'cmd.toastOn'), sub: LZ.t('settings.notifications'), icon: 'bell', run: TB.toggleToast });
    out.push({ title: LZ.t('settings.preferences'), sub: 'foobar2000', icon: 'settings', run: function () { fb.ShowPreferences(); } });
    out.push({ title: LZ.t('cmd.classicSearch'), sub: 'foobar2000', icon: 'search', run: function () { fb.ShowLibrarySearchUI(TB.search ? TB.search.text : ''); } });
    return out;
};

// Flat list of what the palette shows: section labels and rows that can be chosen.
TB.buildItems = function () {
    var S = TB.search, f = S.filter, text = LZ.lower(LZ.trim(S.text)), items = [], i;
    var limit = function (all) { return f === 'all' ? all : TB.RESULTS; };
    // "Artists  \u00B7  7": how many there are, when the list shows one kind only (or there are more than shown)
    var head = function (name, shown, total, more) {
        return name + (total > shown || f !== 'all' ? '  \u00B7  ' + LZ.num(total) + (more ? '+' : '') : '');
    };
    var n;
    if ((f === 'all' || f === 'tracks') && S.tracks.length) {
        n = Math.min(S.tracks.length, limit(3));
        items.push({ label: head(LZ.t('search.tracks'), n, S.total, S.totalMore) });
        for (i = 0; i < n; i++) {
            items.push({ kind: 'track', big: true, handle: S.tracks[i].handle, title: S.tracks[i].title,
                sub: S.tracks[i].artist + (S.tracks[i].album ? ' \u2013 ' + S.tracks[i].album : ''), right: S.tracks[i].length, data: S.tracks[i] });
        }
    }
    if ((f === 'all' || f === 'albums') && S.albums.length) {
        n = Math.min(S.albums.length, limit(2));
        items.push({ label: head(LZ.t('search.albums'), n, S.albums.total || S.albums.length, false) });
        var tracks = TB.index ? TB.indexTracks() : null;
        for (i = 0; i < n; i++) {
            var a = S.albums[i];
            // an album of the browser's list: its first track stands for it (cover, format)
            if (!a.handle && tracks && a.start < tracks.Count) {
                a.handle = tracks.GetItem(a.start);
                a.codec = LZ.tf('%codec%').EvalWithMetadb(a.handle);
            }
            items.push({ kind: 'album', big: true, handle: a.handle, title: a.album, sub: a.artist + (a.year ? ', ' + a.year : ''), chip: a.codec, data: a });
        }
    }
    if ((f === 'all' || f === 'artists') && S.artists.length) {
        n = Math.min(S.artists.length, limit(2));
        items.push({ label: head(LZ.t('nav.artists'), n, S.artists.total || S.artists.length, false) });
        for (i = 0; i < n; i++) {
            items.push({ kind: 'artist', icon: 'artist', title: S.artists[i].name, sub: TB.index ? (S.artists[i].count === 1 ? LZ.t('lib.albumOne') : LZ.t('lib.albumCount', LZ.num(S.artists[i].count))) : LZ.t('search.artist'), name: S.artists[i].name });
        }
    }
    if ((f === 'all' || f === 'genres') && S.genres.length) {
        n = Math.min(S.genres.length, limit(2));
        items.push({ label: head(LZ.t('nav.genres'), n, S.genres.total || S.genres.length, false) });
        for (i = 0; i < n; i++) {
            items.push({ kind: 'genre', icon: 'tag', title: S.genres[i].name, sub: TB.index ? (S.genres[i].count === 1 ? LZ.t('lib.albumOne') : LZ.t('lib.albumCount', LZ.num(S.genres[i].count))) : LZ.t('search.genre'), name: S.genres[i].name });
        }
    }
    if (f === 'all' && text) {
        var pls = [];
        for (i = 0; i < plman.PlaylistCount && pls.length < 2; i++) {
            var name = plman.GetPlaylistName(i);
            if (LZ.isInternal(i)) continue;
            if (LZ.lower(name).indexOf(text) >= 0) pls.push({ kind: 'playlist', icon: 'list', title: name, sub: LZ.t('nav.playlists'), right: LZ.num(plman.GetPlaylistItemCount(i)), idx: i });
        }
        if (pls.length) items.push({ label: LZ.t('nav.playlists') });
        items = items.concat(pls);
    }
    if (f === 'all' || f === 'commands') {
        var cmds = TB.commands().filter(function (c) { return !text || LZ.lower(c.title).indexOf(text) >= 0 || LZ.lower(c.sub).indexOf(text) >= 0; });
        if (f === 'all') cmds = cmds.slice(0, text ? 3 : 5);
        if (cmds.length) items.push({ label: LZ.t('search.commands') });
        for (i = 0; i < cmds.length; i++) items.push({ kind: 'command', icon: cmds[i].icon, title: cmds[i].title, sub: cmds[i].sub, run: cmds[i].run });
    }
    S.items = items;
    S.rows = items.filter(function (it) { return !it.label; });
    TB.setHeight();
    S.sel = LZ.clamp(S.sel, 0, Math.max(0, S.rows.length - 1));
    S.reveal = true;
};

// Shows a search result as the library view and optionally starts it. The view is
// a new autoplaylist that foobar2000 may fill a moment later, and opening it can
// rebuild the panels, so selecting and starting is left to LZ.Pending.
TB.showAndPlay = function (query, label, handle, play) {
    var id = handle ? LZ.tf(LZ.Queue.ID).EvalWithMetadb(handle) : '';
    LZ.browse('custom', query, label, function (guid) {
        LZ.Pending.set(guid, id, play);
    });
};

TB.albumQuery = function (a) {
    var q = function (v) { return '"' + String(v).replace(/"/g, '') + '"'; };
    return 'album IS ' + q(a.album) + ' AND (album artist IS ' + q(a.artist) + ' OR artist IS ' + q(a.artist) + ')';
};

// Shift+Enter: the track or the whole album goes to the playback queue.
TB.queue = function (row) {
    var list = null;
    if (row.kind === 'track') {
        list = fb.CreateHandleList(row.handle);
    } else if (row.kind === 'album' && row.data.count && TB.indexTracks()) {
        // an album of the browser's list: exactly its tracks, in their order
        var all = TB.indexTracks();
        list = fb.CreateHandleList();
        for (var i = row.data.start; i < row.data.start + row.data.count && i < all.Count; i++) {
            var h = all.GetItem(i);
            list.AddItem(h);
            h.Dispose();
        }
    } else if (row.kind === 'album') {
        try {
            list = fb.GetLibraryItems(TB.albumQuery(row.data));
            list.SortByFormat(LZ.VIEWS.albums.sort, 1);
        } catch (e) {}
    }
    if (!list) return false;
    LZ.Queue.add(list);
    list.Dispose();
    return true;
};

TB.choose = function (row, onlyShow, toQueue) {
    var S = TB.search;
    if (!row || !S) return;
    if (toQueue && (row.kind === 'track' || row.kind === 'album')) {
        // the palette stays open so more can be queued
        if (TB.queue(row)) LZ.notify('say', LZ.t('queue.added', row.title));
        return;
    }
    var text = LZ.trim(S.text), q = function (v) { return '"' + String(v).replace(/"/g, '') + '"'; };
    var hasLibrary = LZ.hasLibraryLayout();
    TB.closeSearch();
    if (row.kind === 'artist') {
        if (hasLibrary) LZ.showLibrary('artists', row.name);
        else LZ.browse('custom', 'artist IS ' + q(row.name) + ' OR album artist IS ' + q(row.name), row.name);
    } else if (row.kind === 'genre') {
        if (hasLibrary) LZ.showLibrary('genres', '', row.name);
        else LZ.browse('custom', 'genre IS ' + q(row.name), row.name);
    } else if (row.kind === 'track') {
        // the page of the album the track is on, in the library browser, with the track chosen
        if (hasLibrary) LZ.showAlbumOf(row.handle, LZ.tf(LZ.Queue.ID).EvalWithMetadb(row.handle), !onlyShow);
        else TB.showAndPlay(TB.query(text), LZ.t('search.resultsFor', text), row.handle, !onlyShow);
    } else if (row.kind === 'album') {
        if (hasLibrary) LZ.showAlbumOf(row.handle, '', !onlyShow);
        else TB.showAndPlay(TB.albumQuery(row.data), row.data.album, null, !onlyShow);
    } else if (row.kind === 'playlist') {
        if (row.idx < plman.PlaylistCount) LZ.showPlaylist(row.idx);
    } else if (row.kind === 'command') {
        row.run();
    }
};

TB.searchChanged = function () {
    var S = TB.search;
    S.text = S.edit.text;
    if (S.timer) window.ClearTimeout(S.timer);
    S.timer = window.SetTimeout(TB.runSearch, 220);
    TB.buildItems();
    window.Repaint();
};

LZ.on('char', function (code) {
    if (TB.search && TB.search.edit.char(code)) TB.searchChanged();
});

// while the search is open every key belongs to its text field
LZ.typing = function () {
    return !!TB.search;
};

LZ.on('key', function (vkey) {
    var S = TB.search;
    if (!S) return;
    var ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
    if (vkey === 27) {
        TB.closeSearch();
    } else if (vkey === 13) {
        TB.choose(S.rows[S.sel], ctrl, shift);
    } else if (vkey === 38 || vkey === 40) {
        if (S.rows.length) S.sel = (S.sel + (vkey === 40 ? 1 : S.rows.length - 1)) % S.rows.length;
        S.reveal = true;
        window.Repaint();
    } else if (vkey === 33 || vkey === 34) {
        // Page Up / Page Down: a screen of rows
        if (S.rows.length) S.sel = LZ.clamp(S.sel + (vkey === 34 ? 8 : -8), 0, S.rows.length - 1);
        S.reveal = true;
        window.Repaint();
    } else if (vkey === 9) {
        S.filter = TB.FILTERS[(TB.FILTERS.indexOf(S.filter) + (shift ? TB.FILTERS.length - 1 : 1)) % TB.FILTERS.length];
        S.sel = 0;
        TB.buildItems();
        window.Repaint();
    } else {
        // everything else edits the text: arrows, Home / End, Backspace, Delete, Ctrl+V ...
        var what = S.edit.key(vkey);
        if (what === 'text') TB.searchChanged();
        else if (what) window.Repaint();
    }
});

// clicking in another panel ends the search
LZ.on('focus', function (is_focused) {
    if (!is_focused) TB.closeSearch();
    else if (TB.search) window.Repaint();
});

TB.paintSearch = function (gr) {
    var c = LZ.c, s = LZ.s, S = TB.search, w = TB.w, h = TB.h, i;
    var cw = Math.min(w - s(24), Math.max(s(620), Math.min(s(760), w - s(620)))), cx = Math.round((w - cw) / 2), cy = s(6), ch = h - s(14);
    if (TB.full) {
        cw = Math.min(w - s(48), s(900));
        cx = Math.round((w - cw) / 2);
        cy = Math.min(s(90), Math.round(h * 0.1));
        // as high as the rows need, at most what the window leaves
        var need = 0;
        for (i = 0; i < S.items.length; i++) need += S.items[i].label ? s(26) : (S.items[i].big ? s(46) : s(40));
        ch = Math.min(h - cy - s(40), Math.max(s(170), s(46) + s(6) + (S.rows.length ? need : s(42)) + s(34) + s(14)));
    }
    S.card = [cx, cy, cw, ch];
    LZ.rrect(gr, cx, cy, cw, ch, s(10), c.panel, c.greenBd);
    TB.hit.add('scard', cx, cy, cw, ch, { tip: '' });

    // input row with the filter chips
    var ih = s(46), x = cx + s(14);
    LZ.icon(gr, LZ.I.search, 12, c.green, x, cy, s(24), ih);
    var chipsW = 0, labels = [];
    for (i = 0; i < TB.FILTERS.length; i++) {
        labels.push(LZ.t('search.f.' + TB.FILTERS[i]));
        chipsW += LZ.chipWidth(labels[i]) + s(6);
    }
    var tx = x + s(32), tw = cw - s(60) - chipsW, font = LZ.font(14.5);
    if (S.edit.text) {
        S.edit.draw(gr, tx, cy, tw, ih, font, c.strong, LZ.focused);
    } else {
        S.edit.tx = tx;
        LZ.text(gr, LZ.t(LZ.focused ? 'search.type' : 'input.click'), font, c.muted, tx, cy, tw, ih, 0);
        if (LZ.focused) gr.FillRectangle(tx - s(2), cy + s(13), s(1.5), ih - s(26), c.green);
    }
    // a click in the text puts the caret there
    TB.hit.add('sinput', tx, cy, tw, ih, { click: function (mx) {
        if (!TB.search) return;
        TB.search.edit.click(mx, font);
        window.Repaint();
    } });
    var kx = cx + cw - s(12) - chipsW + s(6);
    for (i = 0; i < TB.FILTERS.length; i++) {
        var on = S.filter === TB.FILTERS[i], kw = LZ.chipWidth(labels[i]);
        LZ.chip(gr, labels[i], kx, cy + (ih - s(18)) / 2, on ? 'g' : 'n');
        TB.hit.add('sf' + i, kx, cy + s(8), kw, ih - s(16), { click: (function (f) { return function () {
            if (!TB.search) return;
            TB.search.filter = f;
            TB.search.sel = 0;
            TB.buildItems();
            window.Repaint();
        }; })(TB.FILTERS[i]) });
        kx += kw + s(6);
    }
    gr.DrawLine(cx + 1, cy + ih + 0.5, cx + cw - 1, cy + ih + 0.5, 1, c.border);

    // results
    var fh = s(34), top = cy + ih + s(6), bottom = cy + ch - fh - s(4), y = top, row = 0;
    if (!S.rows.length) {
        var msg = LZ.trim(S.text).length < 2 ? LZ.t('search.hint') : (S.timer ? LZ.t('search.searching') : LZ.t('search.nothing'));
        LZ.text(gr, msg, LZ.F.body, c.muted, cx + s(20), top + s(6), cw - s(40), s(30), 0);
    }
    // The list may be longer than the card: it moves by whole rows. S.first is the first
    // one drawn; the chosen row is brought into view after the keys moved it.
    var hOf = function (k) { return S.items[k].label ? s(26) : (S.items[k].big ? s(46) : s(40)); };
    var lastFrom = function (from) {
        var yy = top, k = from;
        while (k < S.items.length && yy + hOf(k) <= bottom) yy += hOf(k++);
        return k - 1;
    };
    var maxFirst = S.items.length, room = bottom - top;
    while (maxFirst > 0 && room - hOf(maxFirst - 1) >= 0) room -= hOf(--maxFirst);
    S.first = LZ.clamp(S.first || 0, 0, maxFirst);
    if (S.reveal && S.rows.length) {
        var selAt = S.items.indexOf(S.rows[S.sel]);
        if (selAt >= 0 && selAt <= S.first) S.first = selAt > 0 && S.items[selAt - 1].label ? selAt - 1 : selAt;
        while (selAt > lastFrom(S.first) && S.first < maxFirst) S.first++;
    }
    S.reveal = false;
    for (i = 0; i < S.first; i++) if (!S.items[i].label) row++;
    var lastDrawn = lastFrom(S.first);
    if (S.first > 0 || lastDrawn < S.items.length - 1) LZ.scrollbar(gr, cx + cw - s(9), top, bottom - top, lastDrawn - S.first + 1, S.items.length, S.first);
    for (i = S.first; i < S.items.length; i++) {
        var it = S.items[i];
        if (it.label) {
            if (y + s(26) > bottom) break;
            LZ.text(gr, it.label.toUpperCase(), LZ.F.label, c.muted, cx + s(20), y, cw - s(40), s(26), 0);
            y += s(26);
            continue;
        }
        var rh = it.big ? s(46) : s(40);
        if (y + rh > bottom) break;
        var sel = row === S.sel, rx = cx + s(8), rw = cw - s(16);
        if (sel) LZ.rrect(gr, rx, y, rw, rh - s(2), s(8), c.greenBg, c.greenBd);
        var ix = rx + s(8), isz = s(34), iy = y + (rh - s(2) - isz) / 2;
        if (it.handle) {
            var img = LZ.Art.get(it.handle, 34);
            if (img === undefined) LZ.noArt(gr, ix, iy, isz, isz);
            else LZ.cover(gr, img, ix, iy, isz, isz);
        } else {
            LZ.rrect(gr, ix, iy, isz, isz, s(7), c.raise, c.border);
            LZ.icon(gr, LZ.I[it.icon] || LZ.I.search, 10, c.muted, ix, iy, isz, isz);
        }
        var rightW = 0;
        if (sel) {
            rightW = LZ.chipWidth('Enter');
            LZ.chip(gr, 'Enter', rx + rw - s(10) - rightW, y + (rh - s(2) - s(18)) / 2, 'g');
        } else if (it.chip) {
            rightW = LZ.chipWidth(it.chip);
            LZ.chip(gr, it.chip, rx + rw - s(10) - rightW, y + (rh - s(2) - s(18)) / 2, 'g');
        } else if (it.right) {
            rightW = Math.ceil(LZ.width(it.right, LZ.F.mono)) + s(4);
            LZ.text(gr, it.right, LZ.F.mono, c.muted, rx + rw - s(10) - rightW, y, rightW, rh - s(2), 1);
        }
        var textX = ix + isz + s(12), textW = rw - (textX - rx) - rightW - s(22);
        LZ.text(gr, it.title, LZ.F.strong, sel ? c.greenTx : c.strong, textX, y + s(4), textW, s(19), 0);
        LZ.text(gr, it.sub, LZ.F.small, c.muted, textX, y + s(22), textW, s(17), 0);
        TB.hit.add('sr' + row, rx, y, rw, rh - s(2), { click: (function (r) { return function () { TB.choose(r, false); }; })(it), row: row });
        y += rh;
        row++;
    }

    // footer with the keys
    var fy = cy + ch - fh;
    gr.PushLayer(cx + 1, fy, cw - 2, fh - 1);
    LZ.rrect(gr, cx + 1, fy - s(12), cw - 2, fh + s(12) - 1, s(9), c.header, null);
    gr.PopLayer();
    gr.DrawLine(cx + 1, fy + 0.5, cx + cw - 1, fy + 0.5, 1, c.border);
    var keys = [['\u2191\u2193', 'search.k.move'], ['Enter', 'search.k.play'], ['Shift Enter', 'search.k.queue'], ['Ctrl Enter', 'search.k.show'], ['Tab', 'search.k.filter']];
    var fx = cx + s(14);
    for (i = 0; i < keys.length; i++) {
        fx += LZ.chip(gr, keys[i][0], fx, fy + (fh - s(18)) / 2, 'n') + s(6);
        var lab = LZ.t(keys[i][1]), lw = Math.ceil(LZ.width(lab, LZ.F.small)) + s(14);
        if (fx + lw > cx + cw - s(110)) break;
        LZ.text(gr, lab, LZ.F.small, c.muted, fx, fy, lw, fh, 0);
        fx += lw;
    }
    var escW = LZ.chipWidth('Esc'), closeLab = LZ.t('search.k.close'), clw = Math.ceil(LZ.width(closeLab, LZ.F.small));
    LZ.text(gr, closeLab, LZ.F.small, c.muted, cx + cw - s(14) - clw, fy, clw, fh, 0);
    LZ.chip(gr, 'Esc', cx + cw - s(20) - clw - escW, fy + (fh - s(18)) / 2, 'n');
};

function on_size() {
    TB.w = window.Width;
    TB.h = window.Height;
}

// the wheel moves through a long list of results
function on_mouse_wheel(step) {
    var S = TB.search;
    if (!S) return;
    S.first = Math.max(0, (S.first || 0) - step * 2);
    S.reveal = false;
    window.Repaint();
}

// ---------------------------------------------------------------- window without the Windows title bar

// The title bar is removed with the UI Wizard component, in its own preferences
// page. Its scripting interface does not work from JScript Panel 3 (every call
// fails and leaves an error behind that surfaces later as a script error), so
// lizard does not talk to it at all. What lizard adds is its own Minimise and
// Close buttons, switched on in the settings, and the numbers to type into UI
// Wizard so that the free part of the top bar moves the window.
TB.drag = null;       // the free stretch of the bar, as last drawn: [x, y, w, h]

TB.frameHelp = function () {
    var d = TB.drag || [0, 0, 0, TB.BAR_H];
    utils.ShowPopupMessage(LZ.t('frame.help', Math.round(d[0]), 0, Math.round(d[2]), Math.round(d[3])), 'lizard');
};

TB.minimise = function () {
    var cmds = LZ.menuCommands(['/hide', '/activate or hide']), cmd = cmds['/hide'] || cmds['/activate or hide'];
    if (cmd) fb.RunMainMenuCommand(cmd.FullPath);
};

TB.windowButton = function (gr, id, kind, x, y, bs, action, tip) {
    var c = LZ.c, s = LZ.s, hov = TB.hit.hover === id;
    if (hov) LZ.rrect(gr, x, y, bs, bs, s(7), kind === 'close' ? c.red : c.hover, null);
    LZ.icon(gr, kind === 'close' ? LZ.I.close : LZ.I.minus, 12, hov ? (kind === 'close' ? LZ.hex('#ffffff') : c.strong) : c.muted, x, y, bs, bs);
    TB.hit.add(id, x, y, bs, bs, { click: action, tip: tip });
};

function on_paint(gr) {
    var c = LZ.c, s = LZ.s, w = TB.w, h = TB.search ? TB.BAR_H : TB.h, hover = TB.hit.hover;
    TB.hit.reset();
    gr.Clear(c.bg);
    if (TB.search && TB.full) {
        // the search has the window to itself: nothing of the player is drawn
        TB.hit.add('sback', 0, 0, w, TB.h, { click: TB.closeSearch });       // a click beside the card closes it
        if (LZ.cfg.windowButtons) {
            var wb = s(34), wy = Math.round((TB.BAR_H - wb) / 2), wx = w - s(14) - wb;
            TB.windowButton(gr, 'wclose', 'close', wx, wy, wb, function () { fb.RunMainMenuCommand('File/Exit'); }, LZ.t('win.close'));
            TB.windowButton(gr, 'wmin', 'min', wx - wb - s(8), wy, wb, TB.minimise, LZ.t('win.min'));
        }
        TB.paintSearch(gr);
        return;
    }
    gr.DrawLine(0, TB.h - 0.5, w, TB.h - 0.5, 1, c.borderSoft);

    // the main menu of foobar2000 (File, Edit, View ...) behind the three lines
    var x = s(10), bs = s(34), y = Math.round((h - bs) / 2);
    if (hover === 'menu') LZ.rrect(gr, x, y, bs, bs, s(7), c.hover, null);
    LZ.icon(gr, LZ.I.menu, 13, hover === 'menu' ? c.strong : c.muted, x, y, bs, bs);
    TB.hit.add('menu', x, y, bs, bs, { click: function (mx, my) { TB.mainMenu(mx, my); }, tip: LZ.t('tip.menu') });
    x += bs + s(10);

    // the stretch up to the search field stays empty: it is the part of the bar that moves the window
    var searchW = Math.min(s(440), Math.max(s(180), w - s(620)));
    var searchX = Math.round((w - searchW) / 2);
    // (in a narrow window the field in the middle would reach under the buttons on the right: it gives way)
    var rightW = s(12) + bs + (LZ.cfg.windowButtons ? (bs + s(8)) * 2 + s(10) : 0) + s(8) + s(64) + s(8) + bs;
    var searchMax = w - rightW - s(12) - x;
    if (searchW > searchMax) searchW = Math.max(s(40), searchMax);
    searchX = LZ.clamp(searchX, x, Math.max(x, w - rightW - s(12) - searchW));

    // search pill
    var sh = s(36), sy = Math.round((h - sh) / 2);
    LZ.rrect(gr, searchX, sy, searchW, sh, s(8), hover === 'search' ? c.hover : c.inset, c.border);
    LZ.icon(gr, LZ.I.search, 11, c.muted, searchX + s(6), sy, s(24), sh);
    if (searchW > s(60)) LZ.text(gr, LZ.t('search.placeholder'), LZ.F.body, c.muted, searchX + s(32), sy, searchW - s(40), sh, 0);
    TB.hit.add('search', searchX, sy, searchW, sh, { click: TB.openSearch, tip: LZ.t('tip.search') });

    // right side: window buttons (for a window without the Windows title bar), settings, mode switch
    var rx = w - s(12) - bs;
    if (LZ.cfg.windowButtons) {
        TB.windowButton(gr, 'wclose', 'close', rx, y, bs, function () { fb.RunMainMenuCommand('File/Exit'); }, LZ.t('win.close'));
        TB.windowButton(gr, 'wmin', 'min', rx - bs - s(8), y, bs, TB.minimise, LZ.t('win.min'));
        rx -= (bs + s(8)) * 2 + s(10);
    }
    LZ.rrect(gr, rx, y, bs, bs, s(7), hover === 'settings' ? c.hover : c.inset, c.border);
    LZ.icon(gr, LZ.I.settings, 12, c.muted, rx, y, bs, bs);
    TB.hit.add('settings', rx, y, bs, bs, { click: function (mx, my) { LZ.settingsMenu(mx, my); }, tip: LZ.t('tip.settings') });

    var segW = s(64), segX = rx - s(8) - segW, dark = LZ.isDark();

    // notifications on / off (right-click: notification settings)
    var bx = segX - s(8) - bs, on = LZ.cfg.toast.enabled;
    LZ.rrect(gr, bx, y, bs, bs, s(7), hover === 'bell' ? c.hover : c.inset, c.border);
    LZ.icon(gr, LZ.I.bell, 12, on ? c.green : c.faint, bx, y, bs, bs);
    if (!on) gr.DrawLine(bx + s(9), y + s(21), bx + s(21), y + s(9), s(1.6), c.faint);
    TB.hit.add('bell', bx, y, bs, bs, {
        click: TB.toggleToast, right: function (mx, my) { LZ.settingsMenu(mx, my); },
        tip: LZ.t(on ? 'tip.toastOn' : 'tip.toastOff') + (on && LZ.cfg.toast.skipFullscreen ? '\n' + LZ.t('tip.toastFullscreen') : '')
    });
    LZ.rrect(gr, segX, y, segW, bs, s(8), c.inset, c.border);
    var half = (segW - s(6)) / 2;
    var onX = dark ? segX + s(3) : segX + s(3) + half;
    LZ.rrect(gr, onX, y + s(3), half, bs - s(6), s(6), c.header, c.border);
    LZ.icon(gr, LZ.I.moon, 11, dark ? c.strong : c.muted, segX + s(3), y, half, bs);
    LZ.icon(gr, LZ.I.sun, 11, dark ? c.muted : c.strong, segX + s(3) + half, y, half, bs);
    TB.hit.add('dark', segX, y, segW / 2, bs, { click: function () { TB.setMode(true); }, tip: LZ.t('tip.dark') });
    TB.hit.add('light', segX + segW / 2, y, segW / 2, bs, { click: function () { TB.setMode(false); }, tip: LZ.t('tip.light') });
    // the stretch between the sidebar button and the search field has nothing to click:
    // these are the numbers for the "caption area" in UI Wizard (see TB.frameHelp)
    TB.drag = [s(54), 0, Math.max(0, searchX - s(66)), h];
    if (TB.search) TB.paintSearch(gr);
}

function on_mouse_move(x, y) {
    var changed = TB.hit.move(x, y);
    // the row under the mouse becomes the chosen one
    if (TB.search) {
        var r = TB.hit.find(x, y);
        if (r && r.row !== undefined && r.row !== TB.search.sel) {
            TB.search.sel = r.row;
            changed = true;
        }
    }
    if (changed) window.Repaint();
}

function on_mouse_leave() {
    if (TB.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    // a click outside the palette closes it
    var k = TB.search && TB.search.card;
    if (k && !(x >= k[0] && x < k[0] + k[2] && y >= k[1] && y < k[1] + k[3])) TB.closeSearch();
    TB.hit.click(x, y);
}

function on_mouse_rbtn_up(x, y) {
    if (TB.search) {
        TB.closeSearch();
        return true;
    }
    if (!TB.hit.click(x, y, 'right')) LZ.settingsMenu(x, y);
    return true;
}

LZ.on('config', function () {
    TB.stats = LZ.isStatsLayout();
    TB.lib = LZ.isLibraryLayout();
});
TB.stats = LZ.isStatsLayout();
TB.lib = LZ.isLibraryLayout();

// First start: hide foobar2000's own toolbars and status bar once. After that the
// choice belongs to the user (settings menu, or View > Show toolbars).
window.SetTimeout(function () {
    if (!LZ.cfg.hideBars || LZ.cfg.barsApplied) return;
    if (LZ.setFoobarBars(false)) {
        LZ.cfg.barsApplied = true;
        LZ.saveCfg();
    }
}, 800);

LZ.on('notify', function (name, info) {
    if (name === 'frameHelp') TB.frameHelp();
    else if (name === 'sizeIs') {
        var part = String(info).split(':'), hgt = parseInt(part[1], 10) || 0;
        if (part[0] === 'row') TB.sizes.row = hgt;
        else if (part[0] === 'bar') TB.sizes.bar = hgt;
    }
});
LZ.notify('sizePing');
LZ.on('frameHelp', TB.frameHelp);

// something chosen in the search may still be waiting for its playlist (see LZ.Pending)
LZ.Pending.poll(0);

// the list of the library browser is read ahead of the first search, a little after the start
window.SetTimeout(function () { TB.loadIndex(); }, 3000);
