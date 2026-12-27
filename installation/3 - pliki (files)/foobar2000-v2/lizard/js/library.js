// lizard for foobar2000 - library browser panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Albums as cards (cover, title, tracks), a list of artists that opens the
// artist's albums, EPs and singles, and a list of genres that opens its albums.
// It lives in its own Columns UI layout ("lizard library") because a panel
// cannot replace the playlist view inside the same layout.
//
// Speed: the library is sorted once by foobar2000 and read in slices, so the
// window never freezes; only the cards on screen are drawn; track lists are read
// when a card first becomes visible and a limited number of them is kept.

var LIB = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    all: null,          // every library track, sorted by album
    albums: [],         // { artist, album, year, genre, start, count, secs }
    artists: [],        // { name, key, albums: [index], tracks }
    genres: [],
    types: [],          // release types: { name, key, albums: [index], tracks, secs }
    ready: false,
    pos: 0,
    timer: 0,
    rescan: 0,
    items: [],          // what the current view shows: labels, cards or tiles, each with y and h
    total: 0,
    scroll: 0,
    remember: LZ.dict(),       // scroll position of the lists, to come back to
    filter: '',
    sel: -1,            // selected track (index in LIB.all)
    rows: {},           // album index -> track rows that were read
    rowOrder: [],
    drag: null,
    stateKey: ''
};

LZ.Art.limit = 120;

// An album is the tracks of one folder that share an album title. The library is
// therefore read folder by folder: two copies of an album (FLAC and MP3) stay
// apart, and a compilation without an ALBUM ARTIST tag stays in one piece even
// though every track has another artist. The albums are put in artist order
// afterwards (LIB.arrange).
LIB.SORT = '$directory_path(%path%) | %album% | %discnumber% | %tracknumber% | %filename%';

// Release type: read from the tags below (MusicBrainz Picard and similar taggers),
// all values joined with ";". Change the lists here if your tags use other names.
// The release types (tags read, names, order) live in core.js (LZ.Release), because the
// statistics use them too.
LIB.TYPE_TAGS = LZ.Release.TYPE_TAGS;
LIB.TYPES = LZ.Release.TYPES;
LIB.VALUES = LZ.Release.VALUES;
LIB.PRIORITY = LZ.Release.PRIORITY;
LIB.typePattern = LZ.Release.typePattern;
LIB.typeOf = LZ.Release.typeOf;

// What is read for every track when the library is gone through, and for the rows of an album.
LIB.SCAN_FIELDS = ['$meta(album artist)', '%album%', '$left(%date%,4)', '$meta(genre,0)', '%length_seconds%', '$directory_path(%path%)',
    LIB.typePattern(), '$if2(%artist%,?)', '%discnumber%', '$if2(%set subtitle%,%discsubtitle%)',
    '$if2($meta(label,0),$meta(publisher,0))', '%catalognumber%', '%added%'];
LIB.SCAN = LIB.SCAN_FIELDS.join('\t') + ' #8';      // also the mark of the list kept on disk: change it and the list is made anew
LIB.ROW_FIELDS = ['$if(%tracknumber%,$num(%tracknumber%,2),)', '$if2(%title%,%filename%)', '%artist%', '$upper($ext(%path%))', '%__encoding%', '%length%',
    '%path%|%subsong%', '$if2(%jsp3_playcount%,0)', '$if2(%jsp3_rating%,0)', '$meta(genre,0)', '%__bitspersample%', '%samplerate%', '%bitrate%',
    '$info(codec_profile)'];

// Several fields for every track of a list, read in one go and split at the tabs.
// A tag that itself contains a tab (it happens in badly written files) shifts the
// columns; such a row is recognised by its number of columns and read again field by field.
LIB.evalRows = function (list, fields) {
    var rows = LZ.tf(fields.join('\t')).EvalWithMetadbs(list).toArray(), out = [], n = fields.length;
    for (var i = 0; i < rows.length; i++) {
        var r = rows[i].split('\t');
        if (r.length !== n) {
            var h = list.GetItem(i);
            r = [];
            for (var k = 0; k < n; k++) r.push(LZ.tf(fields[k]).EvalWithMetadb(h).replace(/[\t\r\n]+/g, ' '));
            h.Dispose();
        }
        out.push(r);
    }
    return out;
};

// ---------------------------------------------------------------- reading the library

// Reads the library on the side, in slices. What is on screen is replaced only
// when a reading is complete, so lists never point at albums that are not there.
LIB.scan = function (force) {
    if (LIB.timer) window.ClearTimeout(LIB.timer);
    LIB.timer = 0;
    var old = LIB.job;
    if (old) {
        if (old.rest) old.rest.Dispose();
        old.all.Dispose();
    }
    var all = LIB.source();
    // The list of albums is kept on disk. When it still fits the library it is used
    // as it is and the browser is there at once, without reading 200,000 tracks.
    var kept = force ? null : LIB.loadIndex(all);
    if (kept) {
        LIB.job = null;
        LIB.arrange(kept, true);
        LIB.adopt({ all: all, albums: kept, count: all.Count });
        LIB.index();
        LIB.ready = true;
        LIB.fromIndex = true;
        LIB.build();
        LIB.ask();
        window.Repaint();
        return;
    }
    LIB.job = { all: all, count: all.Count, rest: all.Clone(), albums: [], pos: 0 };
    LIB.step();
};

// ---------------------------------------------------------------- the list of albums kept on disk

LIB.INDEX = LZ.dataDir + 'library-index.tsv';
LIB.INDEX_ID = 'lizard-index 1';

LIB.saveIndex = function () {
    var clean = function (v) { return String(v).replace(/[\t\r\n]/g, ' '); };
    var lines = [LIB.INDEX_ID + '\t' + LIB.count + '\t' + LZ.hash(LIB.SORT + LIB.SCAN)];
    for (var i = 0; i < LIB.albums.length; i++) {
        var a = LIB.albums[i];
        var discs = [];
        for (var k = 0; a.discs && k < a.discs.length; k++) {
            var d = a.discs[k];
            discs.push([d.no, d.from, d.count, Math.round(d.secs), clean(d.name).replace(/[\u0001\u0002]/g, ' ')].join('\u0001'));
        }
        lines.push([clean(a.key.split('\n')[0]), clean(a.album), clean(a.aa), clean(a.first), a.mixed ? 1 : 0, clean(a.year), clean(a.genre), a.type,
            a.start, a.count, Math.round(a.secs), discs.join('\u0002'), clean(a.label || ''), clean(a.cat || ''), clean(a.added || '')].join('\t'));
    }
    utils.WriteTextFile(LIB.INDEX, lines.join('\n'));
};

// Returns the albums from the kept list, or null when the list does not fit the
// library any more (another number of tracks, another order, or an album that no
// longer starts where the list says).
LIB.loadIndex = function (all) {
    // why a kept list was not used is written to the foobar2000 console (View > Console)
    var no = function (why) {
        console.log('lizard: the kept list of albums is not used (' + why + '); the library is read again');
        return null;
    };
    var lines = LZ.readLines(LIB.INDEX);
    if (!lines.length) return null;
    var head = lines[0].split('\t');
    if (head[0] !== LIB.INDEX_ID || head[2] !== LZ.hash(LIB.SORT + LIB.SCAN)) return no('made by another version');
    if (parseInt(head[1], 10) !== all.Count) return no('the library has ' + all.Count + ' tracks, the list was made for ' + head[1]);
    var albums = [], total = 0, i;
    for (i = 1; i < lines.length; i++) {
        var f = lines[i].split('\t');
        if (f.length < 11) continue;
        var a = { key: f[0] + '\n' + LZ.lower(f[1]), dir: f[0], album: f[1], aa: f[2], first: f[3], firstLow: LZ.lower(f[3]), mixed: f[4] === '1',
            year: /^\d{4}$/.test(f[5]) ? f[5] : '', genre: f[6], type: f[7], start: parseInt(f[8], 10), count: parseInt(f[9], 10), secs: parseInt(f[10], 10) || 0 };
        if (f[11]) {
            var dl = f[11].split('\u0002');
            a.discs = [];
            for (var k = 0; k < dl.length; k++) {
                var df = dl[k].split('\u0001');
                a.discs.push({ no: parseInt(df[0], 10) || k + 1, from: parseInt(df[1], 10) || 0, count: parseInt(df[2], 10) || 0, secs: parseInt(df[3], 10) || 0, name: df[4] || '' });
            }
        }
        a.label = f[12] || '';
        a.cat = f[13] || '';
        a.added = f[14] || '';
        LIB.sealDiscs(a);
        total += a.count;
        albums.push(a);
    }
    if (!albums.length || total !== all.Count) return no('its albums hold ' + total + ' tracks, the library ' + all.Count);
    var step = Math.max(1, Math.floor(albums.length / 24)), flat = function (v) { return LZ.trim(String(v).replace(/[\t\r\n]+/g, ' ')); };
    for (i = 0; i < albums.length; i += step) {
        var b = albums[i];
        if (b.start < 0 || b.start >= all.Count) return no('an album lies outside the library');
        var h = all.GetItem(b.start), dirNow = LZ.tf('$directory_path(%path%)').EvalWithMetadb(h), albumNow = LZ.tf('%album%').EvalWithMetadb(h);
        h.Dispose();
        if (flat(LZ.albumDir(dirNow)) !== flat(b.dir) || LZ.lower(flat(albumNow)) !== LZ.lower(flat(b.album))) return no('the order of the library changed');
    }
    return albums;
};

// Makes the result of a reading the data on screen.
LIB.adopt = function (J) {
    // click areas drawn for the old data must not be used on the new
    LIB.hit.reset();
    LIB.sortOpen = false;
    if (LIB.all) {
        LIB.disposeHandles();
        LIB.all.Dispose();
    }
    LIB.all = J.all;
    LIB.albums = J.albums;
    LIB.count = J.count;
    LIB.gen = (LIB.gen || 0) + 1;       // (what was worked out for the list of before does not hold any more)
    LIB.rows = {};
    LIB.rel = {};
    LIB.rowOrder = [];
    LIB.sel = -1;
};

// Names the artist of every album and puts the albums in artist / year / title order.
// Artist of an album: its ALBUM ARTIST tag; without one, the artist of its tracks
// when they all agree, otherwise "Various Artists".
LIB.arrange = function (albums, inOrder) {
    var various = LZ.t('lib.various');
    for (var i = 0; i < albums.length; i++) {
        var a = albums[i];
        a.artist = LZ.trim(a.aa) || (a.mixed ? various : (LZ.trim(a.first) || '?'));
        // VA, V.A., Various ...: one artist, so compilations find each other
        if (LZ.isVarious(a.artist)) a.artist = various;
        a.various = a.artist === various;
        a.artistLow = LZ.lower(a.artist);
        a.find = LZ.fold(a.artistLow + ' ' + a.album);
        a.albumLow = LZ.lower(a.album);
        a.order = a.artistLow + '\n' + (a.year || '0000') + '\n' + a.albumLow + '\n' + a.key;
    }
    // the list kept on disk was written in this order: no need to sort 30,000 albums again
    if (!inOrder) albums.sort(function (x, y) { return x.order < y.order ? -1 : (x.order > y.order ? 1 : 0); });
    LIB.orders = {};
};

// The whole library in album order. Sorting a large library takes a moment, so
// foobar2000 is asked to keep a sorted autoplaylist ("lizard library", hidden
// from the sidebar); reading it back is instant. Sorting here is the fallback.
LIB.source = function () {
    if (!fb.IsLibraryEnabled()) return fb.CreateHandleList();
    var idx = LZ.cfg.libSourceGuid ? plman.FindByGUID(LZ.cfg.libSourceGuid) : -1;
    if (idx >= 0 && LZ.cfg.libSourceSort !== LIB.SORT) {
        plman.RemovePlaylist(idx);
        idx = -1;
    }
    if (idx < 0) {
        idx = plman.CreateAutoPlaylist(plman.PlaylistCount, '\u25C6 lizard library', 'ALL', LIB.SORT, 1);
        if (idx >= 0) {
            LZ.cfg.libSourceGuid = plman.GetGUID(idx);
            LZ.cfg.libSourceSort = LIB.SORT;
            LZ.saveCfg();
        }
    }
    var all;
    if (idx >= 0) {
        all = plman.GetPlaylistItems(idx);
        if (all.Count) return all;
        // just created and not filled yet: sort here this once; when foobar2000 has
        // filled the playlist the library is read again (on_playlist_items_added)
        all.Dispose();
    }
    all = fb.GetLibraryItems();
    all.SortByFormat(LIB.SORT, 1);
    return all;
};

// foobar2000 brings its sorted list of the library up to date in its own time - also some time after it said
// that the library changed, when the library has already been read again here (and an album that was just
// copied is then known with some of its tracks only). So the list itself is watched too: when it holds
// another number of tracks than was read, the library is read again.
LIB.sourceMoved = function (playlistIndex) {
    if (!LZ.cfg.libSourceGuid || plman.GetGUID(playlistIndex) !== LZ.cfg.libSourceGuid) return;
    var have = LIB.job ? LIB.job.count : LIB.count;
    if (!have || plman.GetPlaylistItemCount(playlistIndex) !== have) LIB.later();
};

function on_playlist_items_added(playlistIndex) {
    LIB.sourceMoved(playlistIndex);
    LIB.plChanged(playlistIndex);
}

function on_playlist_items_removed(playlistIndex) {
    LIB.sourceMoved(playlistIndex);
    LIB.plChanged(playlistIndex);
}

function on_playlist_items_reordered(playlistIndex) {
    LIB.plChanged(playlistIndex);
}

// playlists were renamed, removed or put in another order
function on_playlists_changed() {
    var st = LIB.state();
    if (st.view !== 'plist') return;
    if (plman.FindByGUID(st.playlist) < 0) {
        LIB.open('albums');         // the playlist on screen is gone
    } else {
        LIB.plAt();
        if (LIB.PL && LIB.PL.idx >= 0) LIB.PL.name = plman.GetPlaylistName(LIB.PL.idx);
        window.Repaint();
    }
}

// The playlist that is shown as cards changed - here or anywhere else.
LIB.plChanged = function (playlistIndex) {
    LIB.guestChanged();
    if (!LIB.PL || playlistIndex !== plman.FindByGUID(LIB.PL.guid)) return;
    // what was read from it is out of date - also when another view is on screen now and it is opened again later
    LIB.plDirty = true;
    if (LIB.state().view === 'plist') LIB.plSoon();
};

LIB.disposeHandles = function () {
    for (var i = 0; i < LIB.albums.length; i++) {
        if (LIB.albums[i].handle) LIB.albums[i].handle.Dispose();
    }
};

// One slice: the next few thousand tracks are turned into album records.
LIB.step = function () {
    LIB.timer = 0;
    var J = LIB.job;
    if (!J) return;
    var n = Math.min(LIB.ready ? 1500 : 4000, J.count - J.pos);
    if (n > 0) {
        var part = J.rest.Take(n), rows = LIB.evalRows(part, LIB.SCAN_FIELDS);
        part.Dispose();
        var next = J.rest.Drop(n);
        J.rest.Dispose();
        J.rest = next;
        var last = J.albums.length ? J.albums[J.albums.length - 1] : null;
        for (var i = 0; i < rows.length; i++) {
            // folder + album title: the tracks are in this order, so an album is one run
            // (a folder of one disc counts as the folder above it, so the discs of a release are one album)
            var r = rows[i], adir = LZ.albumDir(r[5]), key = adir + '\n' + LZ.lower(r[1]), who = LZ.trim(r[7]) || '?';
            r[0] = LZ.trim(r[0]);       // an ALBUM ARTIST tag of blanks is no album artist
            if (!last || last.key !== key) {
                last = { key: key, aa: r[0], first: who, firstLow: LZ.lower(who), mixed: false, album: r[1], year: /^\d{4}$/.test(r[2]) ? r[2] : '', genre: r[3],
                    type: LIB.typeOf(r[6] || ''), start: J.pos + i, count: 0, secs: 0, discs: [], dk: null, label: '', cat: '' };
                if (J.albums.length) LIB.sealDiscs(J.albums[J.albums.length - 1]);
                J.albums.push(last);
            } else if (!last.mixed && LZ.lower(who) !== last.firstLow) {
                last.mixed = true;
            }
            if (!last.aa && r[0]) last.aa = r[0];
            if (!last.label && r[10] && r[10] !== '?') last.label = LZ.trim(r[10]);
            if (!last.cat && r[11] && r[11] !== '?') last.cat = LZ.trim(r[11]);
            // when its newest track came into the library ("2026-11-27 21:15:03"; nothing without Playback Statistics)
            if (r[12] && r[12] > (last.added || '') && /^\d{4}-/.test(r[12])) last.added = r[12];
            // the discs of the album: a new one begins where the disc number or the folder changes
            var dno = parseInt(r[8], 10) || 0, dk = dno + '|' + r[5];
            if (last.dk !== dk) {
                var fold = r[5] !== adir ? LZ.discFolder(r[5]) : null, dsub = r[9] && r[9] !== '?' ? LZ.trim(r[9]) : '';
                last.dk = dk;
                last.discs.push({ no: dno || (fold ? fold.no : 0) || last.discs.length + 1, name: dsub || (fold ? fold.name : ''), from: last.count, count: 0, secs: 0,
                    dir: r[5], tagged: dno > 0, fno: fold ? fold.no : 0 });
            }
            var disc = last.discs[last.discs.length - 1];
            disc.count++;
            disc.secs += parseFloat(r[4]) || 0;
            last.count++;
            last.secs += parseFloat(r[4]) || 0;
        }
        J.pos += n;
    }
    LIB.pos = J.pos;
    LIB.total2 = J.count;
    if (J.pos < J.count) {
        LIB.timer = window.SetTimeout(LIB.step, LIB.ready ? 45 : 15);
    } else {
        J.rest.Dispose();
        J.rest = null;
        if (J.albums.length) LIB.sealDiscs(J.albums[J.albums.length - 1]);
        LIB.arrange(J.albums);
        LIB.adopt(J);
        LIB.job = null;
        LIB.index();
        LIB.ready = true;
        LIB.fromIndex = false;
        LIB.build();
        LIB.ask();
        // kept for the next time the browser opens
        window.SetTimeout(LIB.saveIndex, 60);
    }
    window.Repaint();
};

// Artists, genres and record labels with the albums that belong to them.
LIB.index = function () {
    var byArtist = LZ.dict(), byGenre = LZ.dict(), byLabel = LZ.dict(), i;
    LIB.artists = [];
    LIB.genres = [];
    LIB.labels = [];
    LIB.artistByKey = byArtist;
    LIB.moreKept = null;
    for (i = 0; i < LIB.albums.length; i++) {
        var a = LIB.albums[i], ak = a.artistLow, g = a.genre || LZ.t('lib.noGenre'), gk = LZ.lower(g);
        if (!byArtist[ak]) LIB.artists.push(byArtist[ak] = { name: a.artist, key: ak, albums: [], tracks: 0 });
        byArtist[ak].albums.push(i);
        byArtist[ak].tracks += a.count;
        if (!byGenre[gk]) LIB.genres.push(byGenre[gk] = { name: g, key: gk, albums: [], tracks: 0 });
        byGenre[gk].albums.push(i);
        byGenre[gk].tracks += a.count;
        // an album without the tag belongs to no label
        if (a.label) {
            var lk = LZ.lower(a.label);
            if (!byLabel[lk]) LIB.labels.push(byLabel[lk] = { name: a.label, key: lk, albums: [], tracks: 0 });
            byLabel[lk].albums.push(i);
            byLabel[lk].tracks += a.count;
        }
    }
    LIB.byKey = LZ.dict();
    LIB.byStart = [];
    for (i = 0; i < LIB.albums.length; i++) {
        LIB.byKey[LIB.albums[i].key] = i;
        LIB.byStart.push(i);
    }
    // the albums in the order of their tracks in the library list (to find the album of a track)
    LIB.byStart.sort(function (p, q) { return LIB.albums[p].start - LIB.albums[q].start; });
    LIB.spec = {};
    if (LIB.specJob) LIB.dropSpecial();
    // (by plain letters - LZ.fold -, worked out once per name)
    var keyed = function (list) { for (var n = 0; n < list.length; n++) list[n].sk = LZ.fold(list[n].key); };
    var byName = function (x, y) { return x.sk < y.sk ? -1 : (x.sk > y.sk ? 1 : (x.key < y.key ? -1 : (x.key > y.key ? 1 : 0))); };
    keyed(LIB.artists);
    keyed(LIB.genres);
    keyed(LIB.labels);
    LIB.artists.sort(byName);
    LIB.genres.sort(byName);
    LIB.labels.sort(byName);
    LIB.dropLogos();         // the pictures of artists and labels are looked for again
    // release types, in the fixed order, with how many releases and how long
    var byType = LZ.dict();
    LIB.types = [];
    for (i = 0; i < LIB.TYPES.length; i++) LIB.types.push(byType[LIB.TYPES[i][0]] = { name: LIB.TYPES[i][1], key: LIB.TYPES[i][0], albums: [], tracks: 0, secs: 0 });
    for (i = 0; i < LIB.albums.length; i++) {
        var t = byType[LIB.albums[i].type];
        t.albums.push(i);
        t.tracks += LIB.albums[i].count;
        t.secs += LIB.albums[i].secs;
    }
    // the type with the largest share of the collection comes first
    LIB.types.sort(function (x, y) { return y.albums.length - x.albums.length; });
    // fresh numbers for the badges in the sidebar
    var was = LZ.readJSON(LZ.dataDir + 'libcounts.json', null);
    // (release types count when they have albums - those are the tiles of the Releases view)
    var typeCount = 0;
    for (i = 0; i < LIB.types.length; i++) if (LIB.types[i].albums.length) typeCount++;
    // (Recently added lists the albums with a track that came in the last four weeks: counted the same way)
    var recent = 0, cut = LIB.cutDate(LIB.SPECIAL.recent.days);
    for (i = 0; i < LIB.albums.length; i++) if (LIB.albums[i].added && LIB.albums[i].added >= cut) recent++;
    if (!was || was.tracks !== LIB.count || was.albums !== LIB.albums.length || was.artists !== LIB.artists.length || was.genreCount !== LIB.genres.length ||
            was.labels !== LIB.labels.length || was.types !== typeCount || was.recent !== recent) {
        LZ.writeJSON(LZ.dataDir + 'libcounts.json', { ts: utils.Now(), tracks: LIB.count, albums: LIB.albums.length, artists: LIB.artists.length, genreCount: LIB.genres.length,
            labels: LIB.labels.length, types: typeCount, recent: recent });
        LZ.notify('library');
    }
};

LIB.length = function (sec) {
    sec = Math.round(sec);
    if (sec >= 86400) return LZ.t('foot.days', Math.floor(sec / 86400), Math.floor((sec % 86400) / 3600));
    return LZ.dur(sec);
};

// Track rows of one album, read when its card is first shown. A limited number
// of albums is kept.
// The i-th track of an album: from the list of the library, or - for an album that
// is not in the library (LIB.guestFor) - from the list that album brings along.
LIB.item = function (a, i) {
    return a.list ? a.list.GetItem(i) : LIB.all.GetItem(a.start + i);
};

LIB.tracks = function (ai) {
    if (LIB.rows[ai]) return LIB.rows[ai];
    var a = LIB.albums[ai], list = fb.CreateHandleList();
    for (var i = 0; i < a.count; i++) {
        var h = LIB.item(a, i);
        list.AddItem(h);
        h.Dispose();
    }
    var raw = LIB.evalRows(list, LIB.ROW_FIELDS), out = [];
    list.Dispose();
    for (i = 0; i < raw.length; i++) {
        var r = raw[i];
        out.push({ no: r[0], title: r[1], artist: r[2], codec: r[3], lossless: r[4] === 'lossless', length: r[5], id: r[6],
            plays: parseInt(r[7], 10) || 0, rating: Math.min(5, parseInt(r[8], 10) || 0), genre: r[9] || '',
            bits: parseInt(r[10], 10) || 0, rate: parseInt(r[11], 10) || 0, kbps: parseInt(r[12], 10) || 0, profile: r[13] || '' });
    }
    LIB.rows[ai] = out;
    LIB.rowOrder.push(ai);
    while (LIB.rowOrder.length > 80) delete LIB.rows[LIB.rowOrder.shift()];
    return out;
};

// Covers are kept as small pictures in data\thumbs, so a list that was shown
// once (artists above all) appears at once the next time.
LIB.cover = function (ai, size) {
    var a = LIB.albums[ai];
    if (!a) return null;
    if (!a.handle) a.handle = LIB.item(a, 0);
    return LZ.Art.get(a.handle, size || 92, true);
};

LIB.handles = function (ai, only) {
    var a = LIB.albums[ai], list = fb.CreateHandleList();
    for (var i = 0; a && i < a.count; i++) {
        if (only !== undefined && only !== i) continue;
        var h = LIB.item(a, i);
        list.AddItem(h);
        h.Dispose();
    }
    return list;
};

// ---------------------------------------------------------------- what the view shows

LIB.state = function () {
    var v = LZ.cfg.lib || {};
    return { view: v.view || 'albums', artist: v.artist || '', genre: v.genre || '', type: v.type || '', album: v.album || '', playlist: v.playlist || '', label: v.label || '' };
};

LIB.kind = function (a) {
    return a.count >= 7 ? 'albums' : (a.count >= 4 ? 'eps' : 'singles');
};

// text is expected in lower case already for albums (a.find); names are lowered here
// (letters with marks are found by their plain letter, as in the search: "lona" finds the name with the Polish L)
LIB.filterFor = '';
LIB.filterKey = '';
LIB.match = function (text) {
    if (!LIB.filter) return true;
    if (LIB.filterFor !== LIB.filter) {
        LIB.filterFor = LIB.filter;
        LIB.filterKey = LZ.fold(LIB.filter);
    }
    return LZ.fold(text).indexOf(LIB.filterKey) >= 0;
};

// After the tracks of an album were counted: an album of one disc keeps no list of discs. Several discs get
// a heading each (also when they lie in one folder and differ only by the disc number of the tags); the names
// of the discs are shown when they differ ("Live in Rosario", "Live in Cordoba").
LIB.sealDiscs = function (a) {
    var d = a.discs, i;
    delete a.dk;
    a.heads = false;
    a.named = false;
    // fresh from the scan: a folder in which only some tracks have a disc number is one disc (the tags are
    // incomplete; the tracks without a number would stand under a heading of their own, "Disc 2", for no reason)
    if (d && d.length && d[0].dir !== undefined) {
        var loose = LZ.dict(), out = [];
        for (i = 0; i < d.length; i++) if (!d[i].tagged) loose[d[i].dir] = true;
        for (i = 0; i < d.length; i++) {
            var prev = out[out.length - 1], x = d[i];
            if (prev && prev.dir === x.dir && loose[x.dir]) {
                prev.count += x.count;
                prev.secs += x.secs;
                if (!prev.name) prev.name = x.name;
            } else {
                if (loose[x.dir]) x.no = x.fno || out.length + 1;
                out.push(x);
            }
        }
        for (i = 0; i < out.length; i++) {
            delete out[i].dir;
            delete out[i].tagged;
            delete out[i].fno;
        }
        d = a.discs = out;
    }
    if (!d || d.length < 2) {
        a.discs = null;
        return;
    }
    a.heads = true;
    for (i = 1; i < d.length; i++) if (LZ.lower(d[i].name) !== LZ.lower(d[0].name)) a.named = true;
};
// Which disc (index in a.discs) the track at place i of the album is on.
LIB.discOf = function (a, i) {
    for (var k = a.discs.length - 1; k > 0; k--) if (i >= a.discs[k].from) return k;
    return 0;
};
// Medium, catalogue number and number of discs of an album, from the tags of its first track.
LIB.rel = {};
LIB.release = function (a) {
    var r = LIB.rel[a.key];
    if (r) return r;
    var h = LIB.item(a, 0), f = LZ.tf('$if2(%media type%,%media%)\t%catalognumber%\t%totaldiscs%\t%discnumber%').EvalWithMetadb(h).split('\t');
    h.Dispose();
    var m = LZ.media(f[0]);
    r = { media: m ? m.name : '', icon: m ? m.icon : LZ.I.cd, cat: f[1] && f[1] !== '?' ? LZ.trim(f[1]) : '', total: parseInt(f[2], 10) || 0, no: parseInt(f[3], 10) || 0 };
    LIB.rel[a.key] = r;
    return r;
};

LIB.cardH = function (a, rows) {
    var s = LZ.s;
    return s(14) + Math.max(s(92), s(50) + (rows === undefined ? a.count : rows) * s(26)) + s(12);
};

// "FLAC 16/44.1 kHz", "MP3 320 kbps": the exact format of a track (used on the album page).
LIB.exactFormat = function (r) {
    return r ? LZ.exactFormat({ format: r.codec, lossless: r.lossless, bits: r.bits, rate: r.rate, kbps: r.kbps, profile: r.profile }) : '';
};

// Builds the list of things to draw with their positions. Cheap: numbers only.
LIB.build = function () {
    var s = LZ.s, st = LIB.state(), items = [], y = 0, i, list, a;
    if (st.view === 'plist' && plman.FindByGUID(st.playlist) < 0) {
        // the playlist that was on screen is gone (deleted while lizard was closed): Albums instead
        LZ.cfg.lib = { view: 'albums', artist: '', genre: '', type: '', typeName: '' };
        LZ.saveCfg();
        st = LIB.state();
    }
    var key = st.view + '|' + st.artist + '|' + st.genre + '|' + st.type + '|' + st.album + '|' + st.playlist + '|' + st.label;
    if (key !== LIB.stateKey) {
        // another list: remember where this one was and go to where the new one was left
        if (LIB.stateKey) LIB.place(LIB.stateKey, LIB.scroll);
        LIB.scroll = LIB.remember[key] || 0;
        // (the list may still be loading: it is brought to that place as soon as it is long enough)
        LIB.wish = LIB.scroll;
        LIB.stateKey = key;
        LIB.filter = '';
        LIB.placesLater();
        // "Now playing" opens with the playing track in view
        if (st.view === 'playing') LIB.followAsk = true;
    }
    // only: the tracks of the album to show (History and Loved show the ones that count); folder: name the card by its folder
    var card = function (ai, only, folder) {
        if (!LIB.albums[ai]) return;
        var ca = LIB.albums[ai], heads = !only && ca.heads;
        var h = LIB.cardH(ca, only ? only.length : (heads ? ca.count + ca.discs.length : undefined));
        items.push({ type: 'card', ai: ai, y: y, h: h, only: only || null, folder: !!folder, heads: heads });
        y += h + s(10);
    };
    // tiles: artists are round portraits, release types are wide rows, genres small cards
    var tiles = function (src, type) {
        var avail = LIB.w - s(34), cols, th, gap, most = 1, sum = 0, n = 0;
        if (type === 'artist' || type === 'imprint') {
            cols = Math.max(2, Math.floor(avail / s(158)));
            th = s(190);
            gap = 0;
        } else if (type === 'type') {
            cols = Math.max(1, Math.min(3, Math.floor(avail / s(380))));
            th = s(78);
            gap = s(10);
            for (i = 0; i < src.length; i++) {
                most = Math.max(most, src[i].albums.length);
                sum += src[i].albums.length;
            }
        } else {
            cols = Math.max(1, Math.floor(avail / s(250)));
            th = s(58);
            gap = s(8);
        }
        for (i = 0; i < src.length; i++) {
            if (!LIB.match(src[i].name) || (type === 'type' && !src[i].albums.length)) continue;
            items.push({ type: type, ref: src[i], col: n % cols, cols: cols, y: y, h: th, gap: gap, most: most, sum: Math.max(1, sum) });
            n++;
            if (n % cols === 0) y += th + gap;
        }
        if (n % cols !== 0) y += th + gap;
    };
    if (st.view === 'playing' || st.view === 'album') {
        // one album as a page: the playing one ("Now playing") or one that was opened
        var pi = LIB.pageAlbum(st);
        if (pi !== -1) {
            var pa = LIB.albums[pi], mf = LIB.moreFrom(pi), more = mf.list, rowsH = (pa.count + (pa.heads ? pa.discs.length : 0)) * s(34), room = LIB.h - s(70);
            // other albums of the artist sit at the bottom edge; on a low window they give way to the tracks
            var moreH = more.length && room >= s(248) + s(36) + s(34) * 4 + s(240) ? s(240) : 0;
            items.push({ type: 'page', ai: pi, more: more, moreTotal: mf.total, moreH: moreH, y: 0, h: s(248) + s(36) + rowsH + s(10) + moreH });
            y = items[0].h;
        }
    } else if (st.view === 'artists' && !st.artist) {
        tiles(LIB.artists, 'artist');
    } else if (st.view === 'genres' && !st.genre) {
        tiles(LIB.genres, 'genre');
    } else if (st.view === 'labels' && !st.label) {
        tiles(LIB.labels, 'imprint');
    } else if (st.view === 'labels') {
        // the albums of one record label
        var lk = LZ.lower(st.label);
        for (i = 0; i < LIB.labels.length; i++) {
            if (LIB.labels[i].key !== lk) continue;
            list = LIB.sortAlbums(LIB.labels[i].albums, LZ.cfg.labelSort);
            for (var lq = 0; lq < list.length; lq++) if (LIB.albums[list[lq]] && LIB.match(LIB.albums[list[lq]].find)) card(list[lq]);
        }
    } else if (st.view === 'releases' && !st.type) {
        tiles(LIB.types, 'type');
    } else if (st.view === 'releases') {
        for (i = 0; i < LIB.types.length; i++) {
            if (LIB.types[i].key === st.type) {
                list = LIB.types[i].albums;
                for (var z = 0; z < list.length; z++) if (LIB.albums[list[z]] && LIB.match(LIB.albums[list[z]].find)) card(list[z]);
            }
        }
    } else if (st.view === 'artists') {
        // one artist: albums, then EPs, then singles
        var who = LZ.lower(st.artist), groups = { albums: [], eps: [], singles: [] }, order = ['albums', 'eps', 'singles'];
        for (i = 0; i < LIB.artists.length; i++) {
            if (LIB.artists[i].key === who) {
                list = LIB.artists[i].albums;
                for (var k = 0; k < list.length; k++) {
                    a = LIB.albums[list[k]];
                    if (a && LIB.match(a.find)) groups[LIB.kind(a)].push(list[k]);
                }
            }
        }
        // (each of the three in the order of the Sort button; the oldest first is how they are kept)
        var asort = LIB.ARTIST_SORTS.indexOf(LZ.cfg.artistSort) < 0 ? 'year' : LZ.cfg.artistSort;
        for (i = 0; i < order.length; i++) {
            if (!groups[order[i]].length) continue;
            items.push({ type: 'label', text: LZ.t('lib.' + order[i]) + '  \u00B7  ' + groups[order[i]].length, y: y, h: s(30) });
            y += s(34);
            var inOrder = asort === 'year' ? groups[order[i]] : LIB.sortAlbums(groups[order[i]], asort);
            for (var m = 0; m < inOrder.length; m++) card(inOrder[m]);
        }
    } else {
        var gk = st.view === 'genres' ? LZ.lower(st.genre) : null;
        if (gk !== null) {
            for (i = 0; i < LIB.genres.length; i++) {
                if (LIB.genres[i].key === gk) {
                    list = LIB.genres[i].albums;
                    for (var q = 0; q < list.length; q++) {
                        if (LIB.albums[list[q]] && LIB.match(LIB.albums[list[q]].find)) card(list[q]);
                    }
                }
            }
        } else if (st.view === 'folders') {
            // every folder as a card, in the order of the folders on disk
            var byFolder = LIB.order('folder');
            for (i = 0; i < byFolder.length; i++) {
                a = LIB.albums[byFolder[i]];
                if (LIB.match(a.find) || LIB.match(LZ.lower(a.key.split('\n')[0]))) card(byFolder[i], null, true);
            }
        } else if (st.view === 'plist') {
            // a playlist: a strip with the totals, then a card for every run of tracks of one album
            var P = LIB.plNeed(st.playlist);
            if (P && P.rows.length) {
                items.push({ type: 'plhead', y: y, h: s(64) });
                y += s(64) + s(12);
                for (i = 0; i < P.groups.length; i++) {
                    var pg = P.groups[i], showRows = [], whole = !LIB.filter || LIB.match(pg.find);
                    for (var pk = 0; pk < pg.count; pk++) if (whole || LIB.match(P.rows[pg.from + pk].find)) showRows.push(pg.from + pk);
                    if (!showRows.length) continue;
                    var ph = s(14) + Math.max(s(92), s(50) + showRows.length * s(26)) + s(12);
                    items.push({ type: 'plcard', g: i, rows: showRows, y: y, h: ph });
                    y += ph + s(10);
                }
                if (items.length === 1) items = [];         // the filter left nothing
            }
        } else if (st.view === 'top') {
            // the ranking: a strip with the totals and the switch, then the rows in two columns (one in a narrow window)
            var ranked = LIB.special('top'), rcols = LIB.w >= s(1000) ? 2 : 1, rh = s(74), rgap = s(10), shown = 0, sum = 0;
            if (ranked && ranked.length) {
                var by = LIB.topBy(), rrows = by === 'albums' ? ranked : ranked[by];
                for (i = 0; i < ranked.length; i++) sum += ranked[i].plays;
                items.push({ type: 'rankhead', y: y, h: s(64), data: { by: by, count: rrows.length, plays: sum } });
                y += s(64) + s(12);
                for (i = 0; i < rrows.length && shown < LIB.TOP_ROWS; i++) {
                    var rr = rrows[i];
                    if (!LIB.rankShown(by, rr)) continue;
                    // a track is known to "what is on screen" as its album with that one track
                    items.push({ type: 'rank', kind: by, ai: by === 'artists' ? undefined : rr.ai, only: by === 'tracks' ? [rr.pos - LIB.albums[rr.ai].start] : undefined,
                        row: rr, n: i, col: shown % rcols, cols: rcols, y: y, h: rh, gap: rgap, most: rrows[0].plays });
                    shown++;
                    if (shown % rcols === 0) y += rh + rgap;
                }
                if (shown % rcols) y += rh + rgap;
            }
        } else if (LIB.SPECIAL[st.view]) {
            // History, Loved, Recently added: found by reading the library (LIB.special)
            var found = LIB.special(st.view);
            for (i = 0; found && i < found.length; i++) {
                if (LIB.albums[found[i].ai] && LIB.match(LIB.albums[found[i].ai].find)) card(found[i].ai, found[i].only);
            }
        } else {
            var sorted = LIB.order(LZ.cfg.libSort);
            for (i = 0; i < sorted.length; i++) {
                if (LIB.match(LIB.albums[sorted[i]].find)) card(sorted[i]);
            }
        }
    }
    LIB.items = items;
    LIB.total = y;
};

LIB.open = function (view, artist, genre, type, album, label) {
    var typeName = '';
    for (var i = 0; i < LIB.TYPES.length; i++) if (LIB.TYPES[i][0] === type) typeName = LIB.TYPES[i][1];
    var page = album && LIB.byKey && LZ.has(LIB.byKey, album) ? LIB.albums[LIB.byKey[album]] : null;
    LZ.cfg.lib = { view: view, artist: artist || '', genre: genre || '', type: type || '', typeName: typeName, album: album || '',
        albumName: page ? page.album : '', albumArtist: page ? page.artist : '', label: label || '' };
    LZ.cfg.place = 'lib';
    LZ.saveCfg();
    LIB.build();
    window.Repaint();
};

LIB.back = function () {
    var st = LIB.state();
    if (LIB.filter) {
        LIB.filter = '';
        LIB.build();
        window.Repaint();
    } else if (st.view === 'album' || st.view === 'playing' || st.view === 'plist') {
        LIB.open('albums');
    } else if (st.artist || st.genre || st.type || st.label) {
        LIB.open(st.view);
    }
};

// ---------------------------------------------------------------- playing

// The Albums view and the albums of one record label can be put in order by artist (the order
// the albums are kept in), catalogue number, album title or year; "-" at the end means descending.
LIB.LABEL_SORTS = ['artist', 'artist-', 'cat', 'cat-', 'album', 'album-', 'year', 'year-'];
// The albums of one artist are his own, so there the choice is year, album title or catalogue number
// (inside the three groups: albums, EPs, singles); the oldest first is the order they are kept in.
LIB.ARTIST_SORTS = ['year', 'year-', 'album', 'album-', 'cat', 'cat-'];
// The views with a Sort button: Albums, the albums of one record label, the albums of one artist.
LIB.sortable = function (st) {
    return st.view === 'albums' || (st.view === 'labels' && !!st.label) || (st.view === 'artists' && !!st.artist);
};
// Where the choice of the Sort button is kept for the view that is open (one for Albums, one for labels, one for artists).
LIB.sortFor = function () {
    var st = LIB.state();
    if (st.view === 'artists' && st.artist) return { list: LIB.ARTIST_SORTS, cfg: 'artistSort', pre: 'lib.lsort.', w: 250 };
    return { list: LIB.LABEL_SORTS, cfg: st.view === 'labels' && st.label ? 'labelSort' : 'libSort', pre: 'lib.lsort.', w: 250 };
};
// "BED9" before "BED10": runs of digits are compared as numbers.
LIB.natural = function (a, b) {
    var ra = a.match(/\d+|\D+/g) || [], rb = b.match(/\d+|\D+/g) || [];
    for (var i = 0; i < ra.length && i < rb.length; i++) {
        var x = ra[i], y = rb[i];
        if (/^\d/.test(x) && /^\d/.test(y)) {
            if (+x !== +y) return +x - +y;
            if (x.length !== y.length) return x.length - y.length;
        } else if (x !== y) return x < y ? -1 : 1;
    }
    return ra.length - rb.length;
};
// Albums (indexes) in an order of LIB.LABEL_SORTS. An album without the value asked for (no catalogue
// number, no year) comes last in both directions; equal ones keep the order by artist and year.
LIB.sortAlbums = function (list, sort) {
    if (LIB.LABEL_SORTS.indexOf(sort) < 0) sort = 'artist';
    var desc = /-$/.test(sort), by = sort.replace(/-$/, ''), out = list.slice(), place = {}, keys = {}, i;
    // (the value each album is put in order by is worked out once: the whole library may be the list)
    for (i = 0; i < list.length; i++) {
        var a = LIB.albums[list[i]];
        place[list[i]] = i;
        keys[list[i]] = by === 'cat' ? LZ.lower(a.cat || '') : (by === 'album' ? LZ.fold(a.albumLow || '') : (by === 'year' ? (/^\d{4}$/.test(a.year) ? a.year : '') : LZ.fold(a.artistLow || '')));
    }
    out.sort(function (p, q) {
        var x = keys[p], y = keys[q], d;
        if (!x !== !y) return x ? -1 : 1;
        d = x === y ? 0 : (by === 'cat' ? LIB.natural(x, y) : (x < y ? -1 : 1));
        if (d) return desc ? -d : d;
        return place[p] - place[q];
    });
    return out;
};
LIB.orders = {};
LIB.order = function (sort) {
    if (sort !== 'folder' && LIB.LABEL_SORTS.indexOf(sort) < 0) sort = 'artist';
    if (LIB.orders[sort]) return LIB.orders[sort];
    var n = LIB.albums.length, out = [], i, keys = [];
    for (i = 0; i < n; i++) out.push(i);
    if (sort === 'folder') {
        for (i = 0; i < n; i++) keys.push(LZ.lower(LIB.albums[i].key));
        // ties keep the artist order
        out.sort(function (x, y) { return keys[x] < keys[y] ? -1 : (keys[x] > keys[y] ? 1 : x - y); });
    } else if (sort !== 'artist') {
        out = LIB.sortAlbums(out, sort);
    }
    LIB.orders[sort] = out;
    return out;
};


// ---------------------------------------------------------------- a playlist, as cards

// A playlist is shown like the albums are: cards with a cover, one for every run of
// tracks that come from one album, in the order of the playlist. It is read from the
// playlist itself (not from the list of the library), so tracks from outside the
// library are shown as well.
//   LIB.PL          { guid, idx, name, items, rows, groups, secs, canRemove, canMove, sel, anchor }
//   rows[i]         the i-th track of the playlist: { id, title, artist, no, length, secs, codec, lossless, genre, find }
//   groups[k]       { from, count, key, album, artist, year, secs, ai (the album in the library, when it is there) }
// And it is edited here: rows are selected (Ctrl, Shift, Ctrl+A), removed (the cross,
// Delete) and dragged to another place - a row, the selected rows or a whole album.
// foobar2000 moves a run of neighbouring tracks in one go (plman.MovePlaylistSelection),
// so a selection is moved run by run; the playing track stays the playing track.
LIB.PL = null;
LIB.plDirty = false;
LIB.plDrag = null;
LIB.plSwallow = false;
LIB.PL_FIELDS = ['%path%|%subsong%', '$directory_path(%path%)', '%album%', '$meta(album artist)', '$if2(%artist%,?)', '$if2(%title%,%filename%)',
    '$if(%tracknumber%,$num(%tracknumber%,2),)', '%length%', '%length_seconds%', '$upper($ext(%path%))', '%__encoding%', '$left(%date%,4)', '$meta(genre,0)'];

LIB.plLoad = function (guid) {
    var idx = guid ? plman.FindByGUID(guid) : -1, old = LIB.PL;
    if (old && old.items) old.items.Dispose();
    LIB.PL = null;
    if (idx < 0) return null;
    var items = plman.GetPlaylistItems(idx), raw = items.Count ? LIB.evalRows(items, LIB.PL_FIELDS) : [], rows = [], groups = [], last = null, secs = 0, mask = 0, i;
    var various = LZ.t('lib.various');
    for (i = 0; i < raw.length; i++) {
        var r = raw[i], key = LZ.albumDir(r[1]) + '\n' + LZ.lower(r[2]), len = parseFloat(r[8]) || 0;
        rows.push({ id: r[0], title: r[5], artist: r[4], no: r[6], length: r[7], secs: len, codec: r[9], lossless: r[10] === 'lossless', genre: r[12] || '', find: LZ.lower(r[5] + ' ' + r[4]) });
        if (!last || last.key !== key) groups.push(last = { key: key, from: i, count: 0, album: r[2] === '?' ? '' : r[2], aa: r[3], first: r[4], mixed: false, year: /^\d{4}$/.test(r[11]) ? r[11] : '', secs: 0 });
        else if (LZ.lower(r[4]) !== LZ.lower(last.first)) last.mixed = true;
        last.count++;
        last.secs += len;
        secs += len;
    }
    var distinct = LZ.dict(), albums = 0;
    for (i = 0; i < groups.length; i++) {
        var g = groups[i];
        // an album that stands in the playlist in two places is still one album
        if (!LZ.has(distinct, g.key)) {
            distinct[g.key] = true;
            albums++;
        }
        // named as the browser names the artist of an album
        g.artist = LZ.trim(g.aa) || (g.mixed ? various : (LZ.trim(g.first) || '?'));
        if (LZ.isVarious(g.artist)) g.artist = various;
        g.artistLow = LZ.lower(g.artist);
        g.find = LZ.fold(g.artistLow + ' ' + g.album);
        g.ai = LIB.byKey && LZ.has(LIB.byKey, g.key) ? LIB.byKey[g.key] : -1;
    }
    try {
        mask = plman.GetPlaylistLockFilterMask(idx);
    } catch (e) {
        mask = plman.IsAutoPlaylist(idx) ? 7 : 0;
    }
    var keep = old && old.guid === guid && old.rows.length === rows.length;
    LIB.PL = { guid: guid, idx: idx, name: plman.GetPlaylistName(idx), auto: plman.IsAutoPlaylist(idx), canAdd: !(mask & 1), canRemove: !(mask & 2), canMove: !(mask & 4),
        items: items, rows: rows, groups: groups, albums: albums, secs: secs, sel: {}, anchor: keep ? old.anchor : -1 };
    LIB.plPull();
    return LIB.PL;
};

// The playlist that is to be shown (read anew when it is another one, or when it changed).
LIB.plNeed = function (guid) {
    if (!LIB.PL || LIB.PL.guid !== guid || LIB.plDirty) LIB.plLoad(guid);
    LIB.plDirty = false;
    var P = LIB.PL;
    if (P) {
        // playlists may have been put in another order meanwhile
        P.idx = plman.FindByGUID(P.guid);
        if (P.idx < 0) {
            LIB.PL = null;
            return null;
        }
        P.name = plman.GetPlaylistName(P.idx);
    }
    return LIB.PL;
};

// The playlist changed (here or anywhere else): shown anew in a moment, at the same place.
LIB.plTimer = 0;
LIB.plSoon = function () {
    LIB.plDirty = true;
    if (LIB.plTimer) return;
    LIB.plTimer = window.SetTimeout(function () {
        LIB.plTimer = 0;
        if (LIB.state().view !== 'plist') return;
        LIB.build();
        window.Repaint();
    }, 30);
};

// Playlists are known to foobar2000 by their place in its list, and that place changes
// when playlists are added, removed or put in another order: looked up before every use.
LIB.plAt = function () {
    var P = LIB.PL;
    if (!P) return -1;
    P.idx = plman.FindByGUID(P.guid);
    return P.idx;
};

// Is what the cards show still what the playlist holds? When the playlist changed a
// moment ago (somewhere else) and the cards were not drawn anew yet, the places of
// the rows are out of date: nothing is removed, moved or played by them then - the
// cards are read again instead.
LIB.plFresh = function () {
    var P = LIB.PL;
    if (LIB.plAt() < 0) return false;
    if (!LIB.plDirty && plman.GetPlaylistItemCount(P.idx) === P.rows.length) return true;
    LIB.plSoon();
    return false;
};

// What is selected in the cards is what is selected in the playlist for foobar2000
// as well - so its own commands (Edit > Remove, Delete or Ctrl+A when foobar2000
// takes the key itself, the list view) work on the same tracks as the cards show.
//   plPush: the selection of the cards is given to foobar2000
//   plPull: the selection foobar2000 has is shown in the cards
LIB.PL_PULL_MAX = 20000;
LIB.plPushed = 0;
LIB.plPush = function () {
    var P = LIB.PL;
    if (!LIB.plFresh()) return;
    var sel = LIB.plSelected();
    LIB.plPushed = new Date().getTime();
    try {
        plman.ClearPlaylistSelection(P.idx);
        if (sel.length) {
            plman.SetPlaylistSelection(P.idx, sel, true);
            plman.SetPlaylistFocusItem(P.idx, P.sel[P.anchor] ? P.anchor : sel[0]);
        }
    } catch (e) { LZ.oops(e, 'library#1'); }
};

LIB.plPull = function () {
    var P = LIB.PL, sel = {};
    if (LIB.plAt() < 0 || P.rows.length > LIB.PL_PULL_MAX) return;
    try {
        for (var i = 0; i < P.rows.length; i++) if (plman.IsPlaylistItemSelected(P.idx, i)) sel[i] = true;
        P.sel = sel;
    } catch (e) { LZ.oops(e, 'library#2'); }
};

// foobar2000 says a selection changed (in whichever playlist): when it was not the cards that did it, they follow.
function on_playlist_items_selection_change() {
    if (LIB.state().view !== 'plist' || !LIB.PL || LIB.plDirty || (LIB.plDrag && LIB.plDrag.on)) return;
    if (new Date().getTime() - LIB.plPushed < 300) return;
    LIB.plPull();
    window.Repaint();
}

LIB.plSelected = function () {
    var P = LIB.PL, out = [];
    if (!P) return out;
    for (var k in P.sel) if (LZ.has(P.sel, k) && P.sel[k] && +k < P.rows.length) out.push(+k);
    return out.sort(function (a, b) { return a - b; });
};

// The rows that are on screen now (all of them, or the ones the typed filter leaves), in order.
LIB.plShown = function () {
    var out = [];
    for (var i = 0; i < LIB.items.length; i++) if (LIB.items[i].type === 'plcard') out = out.concat(LIB.items[i].rows);
    return out;
};

// A click on a row: that row alone; with Ctrl it is added or taken out; with Shift everything up to it.
LIB.plClick = function (pi) {
    var P = LIB.PL, ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
    if (!P) return;
    if (shift && P.anchor >= 0) {
        var shown = LIB.plShown(), a = shown.indexOf(P.anchor), b = shown.indexOf(pi);
        if (!ctrl) P.sel = {};
        if (a >= 0 && b >= 0) for (var i = Math.min(a, b); i <= Math.max(a, b); i++) P.sel[shown[i]] = true;
    } else if (ctrl) {
        P.sel[pi] = !P.sel[pi];
        P.anchor = pi;
    } else {
        P.sel = {};
        P.sel[pi] = true;
        P.anchor = pi;
    }
    LIB.plPush();
    window.Repaint();
};

LIB.plPlay = function (pi) {
    var P = LIB.PL;
    if (!LIB.plFresh() || pi < 0 || pi >= plman.GetPlaylistItemCount(P.idx)) return;
    LZ.cfg.place = 'lib';
    LZ.saveCfg();
    plman.ExecutePlaylistDefaultAction(P.idx, pi);
};

LIB.plHandles = function (indexes) {
    var P = LIB.PL, list = fb.CreateHandleList();
    for (var i = 0; P && i < indexes.length; i++) {
        if (indexes[i] >= P.items.Count) continue;
        var h = P.items.GetItem(indexes[i]);
        list.AddItem(h);
        h.Dispose();
    }
    return list;
};

// What the playlist was before a change is kept, so Edit > Undo (Ctrl+Z here) brings it back.
LIB.plBackup = function () {
    try {
        plman.UndoBackup(LIB.PL.idx);
    } catch (e) { LZ.oops(e, 'library#3'); }
};

// Takes tracks off the playlist (indexes into it).
LIB.plRemove = function (indexes) {
    var P = LIB.PL;
    if (!P || !P.canRemove || !indexes.length || !LIB.plFresh()) return;
    LIB.plBackup();
    LIB.plPushed = new Date().getTime();
    plman.ClearPlaylistSelection(P.idx);
    plman.SetPlaylistSelection(P.idx, indexes, true);
    plman.RemovePlaylistSelection(P.idx);
    P.sel = {};
    P.anchor = -1;
    LIB.plSoon();
};

// Moves tracks (indexes, in rising order) so that they stand together in front of the
// track that is at `to` now (the number of tracks: at the end). Tracks behind that
// place are brought up first, run by run; then the ones before it are brought down,
// the last run first - each run in one step, so nothing else changes its order.
LIB.plMove = function (indexes, to) {
    var P = LIB.PL, n = P ? P.rows.length : 0, i;
    if (!P || !P.canMove || !indexes.length || !LIB.plFresh()) return false;
    to = LZ.clamp(to, 0, n);
    var before = [], after = [];
    for (i = 0; i < indexes.length; i++) (indexes[i] < to ? before : after).push(indexes[i]);
    // already there?
    var first = to - before.length, same = true;
    for (i = 0; i < indexes.length && same; i++) if (indexes[i] !== first + i) same = false;
    if (same) return false;
    var runs = function (list) {
        var out = [];
        for (var k = 0; k < list.length; k++) {
            if (out.length && out[out.length - 1][1] === list[k] - 1) out[out.length - 1][1] = list[k];
            else out.push([list[k], list[k]]);
        }
        return out;
    };
    var step = function (a, b, delta) {
        if (!delta) return;
        var sel = [];
        for (var k = a; k <= b; k++) sel.push(k);
        LIB.plPushed = new Date().getTime();
        plman.ClearPlaylistSelection(P.idx);
        plman.SetPlaylistSelection(P.idx, sel, true);
        plman.MovePlaylistSelection(P.idx, delta);
    };
    LIB.plBackup();
    var up = runs(after), down = runs(before), at = to, r;
    for (i = 0; i < up.length; i++) {
        r = up[i];
        step(r[0], r[1], at - r[0]);
        at += r[1] - r[0] + 1;
    }
    at = to;
    for (i = down.length - 1; i >= 0; i--) {
        r = down[i];
        step(r[0], r[1], at - 1 - r[1]);
        at -= r[1] - r[0] + 1;
    }
    // what was moved is what is selected now, here and in foobar2000 (the cards are read anew right after)
    var moved = [];
    for (i = 0; i < indexes.length; i++) moved.push(first + i);
    LIB.plPushed = new Date().getTime();
    plman.ClearPlaylistSelection(P.idx);
    plman.SetPlaylistSelection(P.idx, moved, true);
    plman.SetPlaylistFocusItem(P.idx, first);
    P.anchor = first;
    LIB.plDirty = true;
    LIB.build();
    window.Repaint();
    return true;
};

LIB.plUndo = function () {
    var P = LIB.PL;
    if (LIB.plAt() < 0) return;
    plman.ActivePlaylist = P.idx;           // Undo works on the active playlist
    var cmd = LZ.menuCommands(['edit/undo'])['edit/undo'];
    if (cmd) fb.RunMainMenuCommand(cmd.FullPath);
    LIB.plSoon();
};

// The menu of rows (indexes into the playlist) - of the selected rows, or of an album.
LIB.plMenu = function (indexes, gi, x, y) {
    var P = LIB.PL;
    if (!P || !indexes.length) return;
    var list = LIB.plHandles(indexes), m = window.CreatePopupMenu(), cm = fb.CreateContextMenuManager(), g = P.groups[gi];
    window.SetSelection(list);
    m.AppendMenuItem(0, 1, LZ.t(indexes.length > 1 ? 'lib.playAlbum' : 'lib.playTrack'));
    m.AppendMenuItem(0, 2, LZ.t(indexes.length > 1 ? 'queue.addAlbum' : 'queue.addTrack'));
    if (g && g.ai >= 0) m.AppendMenuItem(0, 4, LZ.t('lib.openAlbum'));
    LZ.PlMenu.append(m, 100, P.guid);       // to another playlist
    if (P.canRemove) {
        m.AppendMenuSeparator();
        m.AppendMenuItem(0, 3, LZ.t('pl.removeTracks'));
    }
    m.AppendMenuSeparator();
    cm.InitContext(list);
    cm.BuildMenu(m, 1000);
    var id = m.TrackPopupMenu(x, y);
    if (id === 1) LIB.plPlay(indexes[0]);
    else if (id === 2) LZ.Queue.add(list);
    else if (id === 3) LIB.plRemove(indexes);
    else if (id === 4) LIB.open('album', '', '', '', g.key);
    else if (id >= 1000) cm.ExecuteByID(id - 1000);
    else LZ.PlMenu.run(id, 100, list);
    cm.Dispose();
    m.Dispose();
    list.Dispose();
};

LIB.plGroupRows = function (gi) {
    var g = LIB.PL.groups[gi], out = [];
    for (var i = 0; g && i < g.count; i++) out.push(g.from + i);
    return out;
};

// ---- dragging

// The mouse went down on a row or on the head of a card: this may become a drag.
LIB.plDown = function (x, y) {
    var P = LIB.PL, r = LIB.hit.find(x, y);
    LIB.plDrag = null;
    if (!P || !P.canMove || LIB.filter || !r || P.rows.length < 2) return;
    if (r.plrow !== undefined) LIB.plDrag = { row: r.plrow, x0: x, y0: y, on: false, to: -1, rows: null };
    else if (r.plgroup !== undefined) LIB.plDrag = { group: r.plgroup, x0: x, y0: y, on: false, to: -1, rows: null };
};

// Where the dragged rows would land for this height of the mouse: an index into the playlist.
LIB.plTarget = function (y, whole) {
    var s = LZ.s, rh = s(26), by = LIB.viewTop, last = -1;
    for (var i = 0; i < LIB.items.length; i++) {
        var it = LIB.items[i];
        if (it.type !== 'plcard') continue;
        var top = by + it.y - LIB.scroll, g = LIB.PL.groups[it.g];
        last = g.from + g.count;
        if (y >= top + it.h + s(5)) continue;
        // an album goes between albums; rows go between rows
        if (whole) return y < top + it.h / 2 ? g.from : g.from + g.count;
        var k = Math.round((y - (top + s(56))) / rh);
        return it.rows[0] + LZ.clamp(k, 0, it.rows.length);
    }
    return last < 0 ? 0 : last;
};

LIB.plDragMove = function (x, y) {
    var D = LIB.plDrag, P = LIB.PL, s = LZ.s;
    if (!D || !P) return;
    if (!D.on) {
        if (Math.abs(y - D.y0) < s(6) && Math.abs(x - D.x0) < s(6)) return;
        D.on = true;
        if (D.group !== undefined) {
            D.rows = LIB.plGroupRows(D.group);
        } else if (P.sel[D.row]) {
            D.rows = LIB.plSelected();      // a selected row takes the whole selection along
        } else {
            D.rows = [D.row];
            P.sel = {};
            P.sel[D.row] = true;
            P.anchor = D.row;
            LIB.plPush();
        }
        LZ.tip('');
    }
    D.x = x;
    D.y = y;
    D.to = LIB.plTarget(y, D.group !== undefined);
    // near the upper or lower edge the list moves on by itself
    var edge = s(46), dir = y < LIB.viewTop + edge ? -1 : (y > LIB.viewBottom - edge ? 1 : 0);
    if (dir && !D.timer) {
        D.timer = window.SetInterval(function () {
            if (!LIB.plDrag || !LIB.plDrag.on || !LIB.plDrag.dir) return;
            LIB.scrollTo(LIB.scroll + LIB.plDrag.dir * LZ.s(22));
            LIB.plDrag.to = LIB.plTarget(LIB.plDrag.y, LIB.plDrag.group !== undefined);
            window.Repaint();
        }, 40);
    }
    D.dir = dir;
    window.SetCursor(32646);
    window.Repaint();
};

LIB.plDragEnd = function (drop) {
    var D = LIB.plDrag;
    LIB.plDrag = null;
    if (!D) return false;
    if (D.timer) window.ClearInterval(D.timer);
    if (!D.on) return false;
    if (drop && D.to >= 0) LIB.plMove(D.rows, D.to);
    window.SetCursor(32512);
    window.Repaint();
    return true;
};

// ---- files dropped from outside (Explorer, another panel of foobar2000)

// Tracks and folders dragged onto the cards are added to the playlist at the place
// they are dropped on (foobar2000 does the adding: it is told the playlist and the place).
//   LIB.plDrop      { to } while something is held over the cards
LIB.plDrop = null;
LIB.plDropAt = function (x, y) {
    var P = LIB.PL;
    if (LIB.state().view !== 'plist' || !P || !P.canAdd || !LIB.plFresh()) return -1;
    if (y < LIB.viewTop || y > LIB.viewBottom) return -1;
    // with a filter typed only some rows are shown: then to the end
    if (LIB.filter || !P.rows.length) return P.rows.length;
    return LIB.plTarget(y, false);
};

function on_drag_enter(action, x, y) {
    on_drag_over(action, x, y);
}

function on_drag_over(action, x, y) {
    var to = LIB.plDropAt(x, y), s = LZ.s, edge = s(46), dir = 0;
    action.Effect = to >= 0 ? 1 : 0;
    if (to >= 0 && LIB.items.length) {
        // near the upper or lower edge the list moves on
        dir = y < LIB.viewTop + edge ? -1 : (y > LIB.viewBottom - edge ? 1 : 0);
        if (dir) {
            LIB.scrollTo(LIB.scroll + dir * s(22));
            to = LIB.plDropAt(x, y);
        }
    }
    if ((LIB.plDrop ? LIB.plDrop.to : -1) !== to || dir) {
        LIB.plDrop = to >= 0 ? { to: to } : null;
        window.Repaint();
    }
}

function on_drag_leave() {
    if (!LIB.plDrop) return;
    LIB.plDrop = null;
    window.Repaint();
}

function on_drag_drop(action, x, y) {
    var to = LIB.plDropAt(x, y);
    LIB.plDrop = null;
    if (to < 0) {
        action.Effect = 0;
    } else {
        LIB.plBackup();
        action.Playlist = LIB.PL.idx;
        action.Base = Math.min(to, plman.GetPlaylistItemCount(LIB.PL.idx));
        action.ToSelect = true;
        action.Effect = 1;
        LZ.setPlace('lib');
    }
    window.Repaint();
}

// ---- drawing

// Six dots: "take hold here".
LIB.grip = function (gr, x, y, col) {
    var s = LZ.s;
    for (var a = 0; a < 2; a++) for (var b = 0; b < 3; b++) LZ.dot(gr, x + a * s(5), y + b * s(5), s(1.3), col);
};

// The strip above the cards: how much there is, what can be done, "Play them all".
LIB.paintPlHead = function (gr, it, x, y, w) {
    var c = LZ.c, s = LZ.s, P = LIB.PL, i;
    if (!P) return;
    var stats = [[LZ.num(P.rows.length), LZ.tn('pl.head.tracks', P.rows.length)], [LZ.num(P.albums), LZ.tn('pl.head.albums', P.albums)], [LIB.length(P.secs), LZ.t('pl.head.total')]];
    LZ.rrect(gr, x, y, w, it.h, s(8), c.inset, c.borderSoft);
    var label = LZ.t('lib.top.playAll'), bw = Math.ceil(LZ.width(label, LZ.F.body)) + s(44), bx = x + w - s(14) - bw, by = y + (it.h - s(32)) / 2;
    var sx = x + s(18), big = LZ.font(17, 600);
    for (i = 0; i < stats.length; i++) {
        var nw = Math.ceil(LZ.width(stats[i][0], big)), lw = Math.ceil(LZ.width(stats[i][1], LZ.F.small));
        if (sx + Math.max(nw, lw) > bx - s(16)) break;
        LZ.text(gr, stats[i][0], big, i === 0 ? c.greenTx : c.strong, sx, y + s(10), nw + s(6), s(24), 0);
        LZ.text(gr, stats[i][1], LZ.F.small, c.muted, sx, y + s(35), lw + s(6), s(18), 0);
        sx += Math.max(nw, lw) + s(36);
    }
    // why it cannot be edited just now, when there is room for it
    var hint = P.auto ? LZ.t('pl.hintAuto') : (LIB.filter && P.canMove ? LZ.t('pl.hintFilter') : ''), hw = Math.ceil(LZ.width(hint, LZ.F.small));
    if (hint && bx - s(18) - hw > sx) LZ.text(gr, hint, LZ.F.small, c.muted, bx - s(18) - hw, by, hw + s(4), s(32), 0);
    var hov = LIB.hit.hover === 'plall';
    LZ.rrect(gr, bx, by, bw, s(32), s(7), hov ? c.hover : c.greenBg, c.greenBd);
    LZ.icon(gr, LZ.I.play, 10, c.greenTx, bx + s(8), by, s(20), s(32), true);
    LZ.text(gr, label, LZ.F.body, c.greenTx, bx + s(30), by, bw - s(36), s(32), 0);
    var top = Math.max(by, LIB.viewTop), bottom = Math.min(by + s(32), LIB.viewBottom);
    if (bottom > top) LIB.hit.add('plall', bx, top, bw, bottom - top, { click: function () {
        var shown = LIB.plShown();
        if (shown.length) LIB.plPlay(shown[0]);
    } });
};

// One card: a run of tracks of one album, as they stand in the playlist.
// nowAt: the place of the playing track in this playlist (-1: it plays from elsewhere; then nowId tells).
LIB.paintPlCard = function (gr, it, x, y, w, nowId, nowAt) {
    var c = LZ.c, s = LZ.s, P = LIB.PL, g = P.groups[it.g], id = 'pc' + it.g, D = LIB.plDrag && LIB.plDrag.on ? LIB.plDrag : null, i;
    var carried = D && D.group === it.g;
    LZ.rrect(gr, x, y, w, it.h, s(8), c.panel, carried ? c.greenBd : c.border);
    var cs = s(92), cx = x + s(14), cy = y + s(14);
    if (!g.handle && g.from < P.items.Count) g.handle = P.items.GetItem(g.from);
    var img = g.handle ? LZ.Art.get(g.handle, 92, true) : null;
    if (img === undefined || img === null) LZ.noArt(gr, cx, cy, cs, cs);
    else LZ.cover(gr, img, cx, cy, cs, cs);
    var tx = cx + cs + s(16), tw = x + w - tx - s(14), btn = s(30), bx = x + w - s(14) - btn, by = y + s(14);
    var buttons = 1 + (P.canRemove ? 1 : 0) + (P.canMove && !LIB.filter ? 1 : 0), headW = tw - buttons * (btn + s(8)) - s(2);
    LZ.text(gr, g.album || LZ.t('lib.noAlbum'), LZ.font(14.5, 600), c.strong, tx, y + s(12), headW, s(22), 0);
    // "3 of 12 tracks" when the album is in the library and not all of it is here
    var whole = g.ai >= 0 && LIB.albums[g.ai] ? LIB.albums[g.ai].count : 0;
    var sub = g.artist + (g.year ? '  \u00B7  ' + g.year : '') + '  \u00B7  ' + (whole > g.count ? LZ.t('pl.ofAlbum', g.count, whole) : LZ.tn('lib.trackCount', g.count)) + '  \u00B7  ' + LZ.dur(g.secs);
    LZ.text(gr, sub, LZ.F.small, c.muted, tx, y + s(33), headW, s(18), 0);
    var headTop = Math.max(y, LIB.viewTop), headBottom = Math.min(y + s(56), LIB.viewBottom), all = LIB.plGroupRows(it.g);
    if (headBottom > headTop) {
        LIB.hit.add(id + 'h', x, headTop, w, headBottom - headTop, { plgroup: P.canMove && !LIB.filter ? it.g : undefined,
            click: g.ai >= 0 ? function () { LIB.open('album', '', '', '', g.key); } : null, tip: g.ai >= 0 ? LZ.t('lib.openAlbum') : '',
            right: function (mx, my) { LIB.plMenu(all, it.g, mx, my); } });
    }
    var button = function (bid, icon, tip, fn, drag) {
        var hovB = LIB.hit.hover === bid;
        LZ.rrect(gr, bx, by, btn, btn, s(8), hovB ? (icon === 'play' ? c.greenBg : c.hover) : c.raise, hovB && icon === 'play' ? c.greenBd : c.border);
        if (icon === 'grip') LIB.grip(gr, bx + s(12.5), by + s(10), hovB ? c.text : c.muted);
        else LZ.icon(gr, LZ.I[icon], icon === 'play' ? 11 : 9, hovB ? (icon === 'play' ? c.green : c.text) : c.muted, bx, by, btn, btn, icon === 'play');
        var bt = Math.max(by, LIB.viewTop), bb = Math.min(by + btn, LIB.viewBottom);
        if (bb > bt) LIB.hit.add(bid, bx, bt, btn, bb - bt, { click: fn, tip: tip, plgroup: drag ? it.g : undefined });
        bx -= btn + s(8);
    };
    button(id + 'p', 'play', LZ.t('lib.playAlbum'), function () { LIB.plPlay(it.rows[0]); });
    if (P.canRemove) button(id + 'x', 'close', LZ.t('pl.removeAlbum'), function () { LIB.plRemove(all); });
    if (P.canMove && !LIB.filter) button(id + 'g', 'grip', LZ.t('pl.dragAlbum'), null, true);
    // rows
    var rh = s(26), ry0 = y + s(56), wide = tw > s(520), count = it.rows.length, xW = P.canRemove ? s(24) : 0, right = x + w - s(14) - xW;
    var first = Math.max(0, Math.floor((LIB.viewTop - ry0) / rh)), last = Math.min(count - 1, Math.floor((LIB.viewBottom - ry0) / rh));
    var timeW = s(48), codecW = wide ? s(70) : 0, genreW = tw > s(680) ? s(170) : 0;
    for (i = first; i <= last; i++) {
        var pi = it.rows[i], r = P.rows[pi], ry = ry0 + i * rh, rid = 'pr' + pi;
        var playing = nowAt >= 0 ? pi === nowAt : (!!nowId && r.id === nowId), sel = !!P.sel[pi], hov = !D && (LIB.hit.hover === rid || LIB.hit.hover === rid + 'x');
        var lifted = D && (carried || D.rows.indexOf(pi) >= 0);
        if (playing) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.greenBg, null);
        else if (sel) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.sel, null);
        else if (hov) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.hover, null);
        var ink = lifted ? c.faint : (playing ? c.greenTx : c.text), soft = lifted ? c.faint : c.muted;
        if (playing) LZ.icon(gr, LZ.I.play, 8, c.green, tx, ry, Math.ceil(LZ.width('00', LZ.F.monoS)), rh - 1);
        else if (P.canMove && !LIB.filter && (hov || sel)) LIB.grip(gr, tx + s(3), ry + s(7.5), c.muted);
        else LZ.text(gr, r.no, LZ.F.monoS, c.muted, tx, ry, s(22), rh - 1, 0);
        var artW = tw > s(300) && r.artist && r.artist !== '?' && LZ.lower(r.artist) !== g.artistLow ? Math.round(tw * (wide ? 0.22 : 0.34)) : 0;
        var titleW = tw - xW - s(30) - timeW - codecW - genreW - artW - s(8);
        LZ.text(gr, r.title, LZ.F.body, ink, tx + s(30), ry, titleW, rh - 1, 0);
        if (artW) LZ.text(gr, r.artist, LZ.F.small, soft, tx + s(30) + titleW + s(8), ry, artW - s(8), rh - 1, 0);
        if (genreW) LZ.text(gr, r.genre, LZ.F.small, soft, right - timeW - codecW - genreW, ry, genreW - s(12), rh - 1, 0);
        if (codecW) LZ.text(gr, r.codec, LZ.F.monoS, lifted ? c.muted : (r.lossless ? c.greenTx : c.yellow), right - timeW - codecW, ry, codecW - s(8), rh - 1, 0);
        LZ.text(gr, r.length, LZ.F.monoS, soft, right - timeW, ry, timeW, rh - 1, 1);
        var top = Math.max(ry, LIB.viewTop), bottom = Math.min(ry + rh, LIB.viewBottom);
        if (bottom <= top) continue;
        LIB.hit.add(rid, tx - s(6), top, tw + s(12), bottom - top, { plrow: pi,
            click: (function (k) { return function () { LIB.plClick(k); }; })(pi),
            dbl: (function (k) { return function () { LIB.plPlay(k); }; })(pi),
            right: (function (k) { return function (mx, my) {
                if (!LIB.PL.sel[k]) {
                    LIB.PL.sel = {};
                    LIB.PL.sel[k] = true;
                    LIB.PL.anchor = k;
                    LIB.plPush();
                    window.Repaint();
                }
                LIB.plMenu(LIB.plSelected(), it.g, mx, my);
            }; })(pi) });
        // the cross takes this one track off the playlist
        if (P.canRemove && hov) {
            LZ.icon(gr, LZ.I.close, 8, LIB.hit.hover === rid + 'x' ? c.text : c.muted, right + s(2), ry, s(22), rh - 1);
            LIB.hit.add(rid + 'x', right, top, xW + s(6), bottom - top, { click: (function (k) { return function () { LIB.plRemove([k]); }; })(pi), tip: LZ.t('pl.removeTrack') });
        }
    }
    // where the dragged rows will land
    // (files dragged in from outside - Explorer, another panel - land between rows in the same way)
    if (!D && LIB.plDrop) D = { to: LIB.plDrop.to };
    if (D && D.to >= 0) {
        var at = -1;
        if (D.to >= it.rows[0] && D.to <= it.rows[count - 1]) at = it.rows.indexOf(D.to);
        else if (D.to === it.rows[count - 1] + 1) at = count;
        // between two cards the line is drawn once: at the foot of the upper one (and above the very first)
        if (at === 0 && it.g > 0) at = -1;
        if (at >= 0) {
            var ly = D.group !== undefined ? (at === 0 ? y - s(5) : y + it.h + s(5)) : ry0 + at * rh;
            var lx = D.group !== undefined ? x : tx - s(6), lw = D.group !== undefined ? w : tw + s(12);
            if (ly >= LIB.viewTop - s(2) && ly <= LIB.viewBottom) {
                gr.FillRectangle(lx, ly - s(1), lw, s(2), c.green);
                LZ.dot(gr, lx, ly, s(3.5), c.green);
            }
        }
    }
};

// What is being dragged, beside the pointer: the first title and how many go with it.
LIB.paintPlGhost = function (gr) {
    var D = LIB.plDrag, P = LIB.PL, c = LZ.c, s = LZ.s;
    if (!D || !D.on || !P || D.x === undefined) return;
    var name = D.group !== undefined ? (P.groups[D.group].album || LZ.t('lib.noAlbum')) : P.rows[D.rows[0]].title;
    var count = LZ.tn('lib.trackCount', D.rows.length), cw = LZ.chipWidth(count), gw = Math.min(s(360), Math.ceil(LZ.width(name, LZ.F.body)) + s(52) + (D.rows.length > 1 ? cw : 0)), gh = s(30);
    var gx = LZ.clamp(D.x + s(14), s(8), LIB.w - gw - s(12)), gy = LZ.clamp(D.y + s(10), LIB.viewTop, LIB.viewBottom - gh);
    LZ.rrect(gr, gx + s(3), gy + s(3), gw, gh, s(8), LZ.mix(c.panel, c.border, 0.8), null);
    LZ.rrect(gr, gx, gy, gw, gh, s(8), c.panel, c.greenBd);
    LIB.grip(gr, gx + s(11), gy + s(9.5), c.green);
    LZ.text(gr, name, LZ.F.body, c.strong, gx + s(28), gy, gw - s(38) - (D.rows.length > 1 ? cw + s(6) : 0), gh, 0);
    if (D.rows.length > 1) LZ.chip(gr, count, gx + gw - cw - s(10), gy + (gh - s(18)) / 2, 'g');
};

// ---------------------------------------------------------------- Most played

// What was played most, by lizard's own counter (a play is a track heard to its end):
// by artist, by album or by track - the switch in the strip above the list says which.
// Found like History and Loved: the plays of every track are read in slices
// (LIB.special) and added up for its album and its artist; kept until a play is counted.
//   LIB.spec.top            the albums, the most played first: { ai, plays, at }
//   LIB.spec.top.tracks     the tracks: { pos (place in the library list), ai, plays, at }
//   LIB.spec.top.artists    the artists of those tracks: { name, key, plays, at, tracks, best }
LIB.TOP_BY = ['artists', 'albums', 'tracks'];
LIB.TOP_ROWS = 20000;       // rows of the ranking that are listed

LIB.topBy = function () {
    return LIB.TOP_BY.indexOf(LZ.cfg.topBy) >= 0 ? LZ.cfg.topBy : 'albums';
};

LIB.rankDay = function (stamp) {
    var m = /^(\d{4})-(\d\d)-(\d\d)/.exec(stamp || '');
    return m ? LZ.t('dateFormat', parseInt(m[3], 10), LZ.monthShort(parseInt(m[2], 10) - 1), m[1]) : '';
};

// Title and artist of a track of the ranking (read when its row comes on screen).
LIB.rankTrack = function (r) {
    if (!r.info) {
        var h = LIB.all.GetItem(r.pos);
        r.info = LZ.tf('$if2(%title%,%filename%)\t$if2(%artist%,?)').EvalWithMetadb(h).split('\t');
        h.Dispose();
    }
    return r.info;
};

// Does a row of the ranking pass what was typed into the filter?
LIB.rankShown = function (by, r) {
    if (by === 'artists') return LIB.match(r.key);
    var a = LIB.albums[r.ai];
    return !!a && LIB.match(a.find);
};

LIB.rankStart = function (list, at, label) {
    if (!list.Count) return;
    LZ.cfg.place = 'lib';
    LZ.saveCfg();
    if (LZ.cfg.shuffle && plman.PlaybackOrder < 3) {
        var first = list.GetItem(at);
        LZ.Play.shuffle(list, first, label, '', 'lib');
        first.Dispose();
    } else {
        LZ.Play.start(list, at, '\u25C6 ' + label);
    }
};

// "Play them all": the ranking as one list, in its order - albums whole, tracks one
// by one, artists with their played tracks. from: the row of the tracks to begin with.
LIB.playTop = function (from) {
    var found = LIB.spec.top, by = LIB.topBy(), list = fb.CreateHandleList(), start = 0, k, i, h;
    if (!found) return;
    if (by === 'albums') {
        for (k = 0; k < found.length && list.Count < LIB.TOP_ROWS; k++) {
            var a = LIB.albums[found[k].ai];
            if (!a || !LIB.match(a.find)) continue;
            for (i = 0; i < a.count; i++) {
                h = LIB.all.GetItem(a.start + i);
                list.AddItem(h);
                h.Dispose();
            }
        }
    } else if (by === 'tracks') {
        for (k = 0; k < found.tracks.length && list.Count < LIB.TOP_ROWS; k++) {
            if (!LIB.rankShown(by, found.tracks[k])) continue;
            if (k === from) start = list.Count;
            h = LIB.all.GetItem(found.tracks[k].pos);
            list.AddItem(h);
            h.Dispose();
        }
    } else {
        for (k = 0; k < found.artists.length && list.Count < LIB.TOP_ROWS; k++) {
            if (LIB.rankShown(by, found.artists[k])) LIB.artistPlayed(found.artists[k], list);
        }
    }
    LIB.rankStart(list, start, LZ.t('nav.top'));
    list.Dispose();
};

// The played tracks of an artist of the ranking, the most played first, added to a list.
LIB.artistPlayed = function (ar, list) {
    if (!ar.sorted) {
        ar.tracks.sort(function (p, q) { return q.plays - p.plays || p.pos - q.pos; });
        ar.sorted = true;
    }
    for (var i = 0; i < ar.tracks.length; i++) {
        var h = LIB.all.GetItem(ar.tracks[i].pos);
        list.AddItem(h);
        h.Dispose();
    }
};

LIB.playArtistTop = function (ar) {
    var list = fb.CreateHandleList();
    LIB.artistPlayed(ar, list);
    LIB.rankStart(list, 0, ar.name);
    list.Dispose();
};

// The strip above the ranking: the totals, the switch artists / albums / tracks, and "Play them all".
LIB.paintRankHead = function (gr, it, x, y, w) {
    var c = LZ.c, s = LZ.s, d = it.data, by = d.by, stats, i;
    if (by === 'artists') {
        stats = [[LZ.num(d.count), LZ.tn('lib.top.artists', d.count)], [LZ.num(d.plays), LZ.tn('lib.top.plays', d.plays)]];
    } else if (by === 'tracks') {
        stats = [[LZ.num(d.count), LZ.tn('lib.top.tracks', d.count)], [LZ.num(d.plays), LZ.tn('lib.top.plays', d.plays)],
            [Math.round(d.count * 100 / Math.max(1, LIB.count)) + '%', LZ.t('lib.top.shareTracks')]];
    } else {
        stats = [[LZ.num(d.count), LZ.tn('lib.top.albums', d.count)], [LZ.num(d.plays), LZ.tn('lib.top.plays', d.plays)],
            [Math.round(d.count * 100 / Math.max(1, LIB.albums.length)) + '%', LZ.t('lib.top.share')]];
    }
    LZ.rrect(gr, x, y, w, it.h, s(8), c.inset, c.borderSoft);
    var label = LZ.t('lib.top.playAll'), bw = Math.ceil(LZ.width(label, LZ.F.body)) + s(44), bx = x + w - s(14) - bw, by0 = y + (it.h - s(32)) / 2;
    var top = Math.max(by0, LIB.viewTop), bottom = Math.min(by0 + s(32), LIB.viewBottom);
    // the switch: by artist, by album, by track
    var names = [LZ.t('nav.artists'), LZ.t('nav.albums'), LZ.t('search.tracks')], ws = [], total = 0;
    for (i = 0; i < names.length; i++) {
        ws.push(Math.ceil(LZ.width(names[i], LZ.F.small)) + s(22));
        total += ws[i];
    }
    var gx = bx - s(12) - total - s(6);
    var sx = x + s(18), big = LZ.font(17, 600);
    for (i = 0; i < stats.length; i++) {
        var nw = Math.ceil(LZ.width(stats[i][0], big)), lw = Math.ceil(LZ.width(stats[i][1], LZ.F.small));
        if (sx + Math.max(nw, lw) > gx - s(16)) break;       // a narrow window: what fits
        LZ.text(gr, stats[i][0], big, i === 0 ? c.greenTx : c.strong, sx, y + s(10), nw + s(6), s(24), 0);
        LZ.text(gr, stats[i][1], LZ.F.small, c.muted, sx, y + s(35), lw + s(6), s(18), 0);
        sx += Math.max(nw, lw) + s(36);
    }
    LZ.rrect(gr, gx, by0, total + s(6), s(32), s(8), c.panel, c.border);
    var px = gx + s(3);
    for (i = 0; i < names.length; i++) {
        var on = LIB.TOP_BY[i] === by, hovS = LIB.hit.hover === 'rkby' + i;
        if (on) LZ.rrect(gr, px, by0 + s(3), ws[i], s(26), s(6), c.header, c.border);
        else if (hovS) LZ.rrect(gr, px, by0 + s(3), ws[i], s(26), s(6), c.hover, null);
        LZ.text(gr, names[i], LZ.F.small, on ? c.strong : c.muted, px, by0 + s(3), ws[i], s(26), 2);
        if (bottom > top) LIB.hit.add('rkby' + i, px, top, ws[i], bottom - top, { click: (function (k) { return function () {
            if (LZ.cfg.topBy === k) return;
            LZ.cfg.topBy = k;
            LZ.saveCfg();
            LIB.scroll = 0;
            LIB.build();
            window.Repaint();
        }; })(LIB.TOP_BY[i]) });
        px += ws[i];
    }
    var hov = LIB.hit.hover === 'rkall';
    LZ.rrect(gr, bx, by0, bw, s(32), s(7), hov ? c.hover : c.greenBg, c.greenBd);
    LZ.icon(gr, LZ.I.play, 10, c.greenTx, bx + s(8), by0, s(20), s(32), true);
    LZ.text(gr, label, LZ.F.body, c.greenTx, bx + s(30), by0, bw - s(36), s(32), 0);
    if (bottom > top) LIB.hit.add('rkall', bx, top, bw, bottom - top, { click: function () { LIB.playTop(); } });
};

// One row of the ranking - an artist, an album or a track: its place, a cover, the
// name, the plays as a number and as a bar measured against the first of the list,
// and when it was heard last.
LIB.paintRank = function (gr, it, x, y, w) {
    var c = LZ.c, s = LZ.s, r = it.row, kind = it.kind, ai = kind === 'artists' ? r.best.ai : r.ai, a = LIB.albums[ai];
    if (!a) return;
    var tw = Math.floor((w - it.gap * (it.cols - 1)) / it.cols), tx = x + it.col * (tw + it.gap), id = 'rk' + it.n;
    var hov = LIB.hit.hover === id, hovB = LIB.hit.hover === id + 'p';
    LZ.rrect(gr, tx, y, tw, it.h, s(8), hov || hovB ? c.hover : c.panel, hov || hovB ? c.greenBd : c.border);
    var cx = tx + s(12);
    LZ.text(gr, String(it.n + 1), LZ.font(13, 600), it.n < 3 ? c.greenTx : c.muted, cx - s(4), y, s(38), it.h, 2);
    cx += s(36);
    var cs = s(52), cy = y + (it.h - cs) / 2, img = LIB.cover(ai, 56);
    if (img === undefined || img === null) LZ.noArt(gr, cx, cy, cs, cs);
    else LZ.cover(gr, img, cx, cy, cs, cs);
    var btn = s(30), bx = tx + tw - s(12) - btn, by = y + (it.h - btn) / 2;
    LZ.rrect(gr, bx, by, btn, btn, s(8), hovB ? c.greenBg : c.raise, hovB ? c.greenBd : c.border);
    LZ.icon(gr, LZ.I.play, 11, hovB ? c.green : c.muted, bx, by, btn, btn, true);
    var rw = Math.min(s(150), Math.max(s(70), Math.round(tw * 0.24))), lx = cx + cs + s(14), rx = bx - s(14) - rw, lw = rx - s(12) - lx;
    var title, sub, open, play, menu = null, tip = LZ.t('lib.openAlbum'), tipPlay = LZ.t('lib.playAlbum');
    if (kind === 'artists') {
        title = r.name;
        sub = LZ.tn('lib.trackCount', r.tracks.length);
        // an artist the browser lists has a page of their own; one known from compilations only opens the album of their most played track
        var known = LIB.artistByKey[r.key];
        open = known ? function () { LIB.open('artists', known.name); } : function () { LIB.open('album', '', '', '', a.key); };
        play = function () { LIB.playArtistTop(r); };
        tip = known ? '' : tip;
        tipPlay = LZ.t('lib.top.playArtist');
    } else if (kind === 'tracks') {
        var info = LIB.rankTrack(r);
        title = info[0];
        sub = (info[1] || a.artist) + '  \u00B7  ' + (a.album || LZ.t('lib.noAlbum'));
        open = function () { LIB.open('album', '', '', '', a.key); };
        play = function () { LIB.playTop(it.n); };
        menu = function (mx, my) { LIB.menu(r.ai, r.pos - a.start, mx, my); };
        tipPlay = LZ.t('lib.top.playFrom');
    } else {
        title = a.album || LZ.t('lib.noAlbum');
        sub = a.artist + (a.year ? '  \u00B7  ' + a.year : '');
        open = function () { LIB.open('album', '', '', '', a.key); };
        play = function () { LIB.play(r.ai, 0); };
        menu = function (mx, my) { LIB.menu(r.ai, undefined, mx, my); };
    }
    LZ.text(gr, title, LZ.font(13.5, 600), c.strong, lx, y + s(11), lw, s(20), 0);
    LZ.text(gr, sub, LZ.F.small, c.muted, lx, y + s(31), lw, s(18), 0);
    LZ.rrect(gr, lx, y + s(56), lw, s(5), s(2.5), c.track, null);
    LZ.rrect(gr, lx, y + s(56), Math.max(s(5), Math.round(lw * r.plays / Math.max(1, it.most))), s(5), s(2.5), it.n < 3 ? c.green : LZ.mix(c.track, c.green, 0.55), null);
    LZ.text(gr, LZ.num(r.plays), LZ.font(15, 600), c.strong, rx, y + s(10), rw, s(22), 1);
    LZ.text(gr, LZ.tn('lib.top.unit', r.plays), LZ.F.small, c.muted, rx, y + s(31), rw, s(16), 1);
    if (r.at) LZ.text(gr, LZ.t('lib.top.last', LIB.rankDay(r.at)), LZ.F.small, c.muted, rx, y + s(48), rw, s(16), 1);
    var top = Math.max(y, LIB.viewTop), bottom = Math.min(y + it.h, LIB.viewBottom);
    if (bottom <= top) return;
    var opts = { click: open, tip: tip };
    if (menu) opts.right = menu;
    LIB.hit.add(id, tx, top, tw, bottom - top, opts);
    var bt = Math.max(by, LIB.viewTop), bb = Math.min(by + btn, LIB.viewBottom);
    if (bb > bt) LIB.hit.add(id + 'p', bx, bt, btn, bb - bt, { click: play, tip: tipPlay });
};

// ---------------------------------------------------------------- History, Loved, Recently added

// These three are found by reading one field of every track: when it was last
// played, whether it is loved, when it was added. On a large library that takes a
// moment, so it is done in slices; the result is kept until something changes.
LIB.SPECIAL = {
    history: { field: '[%jsp3_last_played%]', days: 28, subset: true, byDate: true },
    recent: { field: '%added%', days: 28, subset: false, byDate: true },
    loved: { field: '%jsp3_loved%', subset: true, byDate: false },
    // most played: the plays of every track, added up for its album (LIB.paintRank)
    top: { field: '$if2(%jsp3_playcount%,0)\t[%jsp3_last_played%]\t$if2(%artist%,?)', rank: true }
};
LIB.spec = {};          // view -> [{ ai, only, at }]
LIB.specJob = null;

// The album that holds the track at this place of the library list.
LIB.albumAt = function (pos) {
    var lo = 0, hi = LIB.byStart.length - 1;
    while (lo < hi) {
        var mid = (lo + hi + 1) >> 1;
        if (LIB.albums[LIB.byStart[mid]].start <= pos) lo = mid;
        else hi = mid - 1;
    }
    return LIB.byStart[lo];
};

LIB.dropSpecial = function () {
    var J = LIB.specJob;
    if (!J) return;
    if (J.timer) window.ClearTimeout(J.timer);
    if (J.rest) J.rest.Dispose();
    LIB.specJob = null;
};

// The moment so many days ago, written the way foobar2000 writes dates ("2026-11-27 21:15:03").
LIB.cutDate = function (days) {
    var d = new Date(new Date().getTime() - days * 86400000);
    return d.getFullYear() + '-' + LZ.pad2(d.getMonth() + 1) + '-' + LZ.pad2(d.getDate()) + ' ' + LZ.pad2(d.getHours()) + ':' + LZ.pad2(d.getMinutes()) + ':' + LZ.pad2(d.getSeconds());
};
LIB.special = function (view) {
    if (LIB.spec[view]) return LIB.spec[view];
    if (!LIB.ready) return null;
    if (LIB.specJob && LIB.specJob.view === view) return null;
    LIB.dropSpecial();
    var def = LIB.SPECIAL[view], cut = def.days ? LIB.cutDate(def.days) : '';
    LIB.specJob = { view: view, def: def, cut: cut, rest: LIB.all.Clone(), total: LIB.all.Count, pos: 0, hits: {}, tracks: [], artists: {}, timer: 0 };
    LIB.specStep();
    return LIB.spec[view] || null;
};

LIB.specStep = function () {
    var J = LIB.specJob;
    if (!J) return;
    J.timer = 0;
    var n = Math.min(20000, J.rest.Count), i;
    if (n > 0) {
        var part = J.rest.Take(n), vals = LZ.tf(J.def.field).EvalWithMetadbs(part).toArray();
        part.Dispose();
        var next = J.rest.Drop(n);
        J.rest.Dispose();
        J.rest = next;
        for (i = 0; i < vals.length; i++) {
            var v = vals[i], first = v.charCodeAt(0);
            // a date ("2026-11-27 21:15:03") not older than the limit, or a mark above zero
            var hit = J.cut ? (first >= 48 && first <= 57 && v >= J.cut) : parseInt(v, 10) > 0;
            if (!hit) continue;
            var ai = LIB.albumAt(J.pos + i), e = J.hits[ai] || (J.hits[ai] = { ai: ai, only: [], at: '', plays: 0 });
            if (J.def.rank) {
                // "12<tab>2026-11-27 21:15:03<tab>Artist": the plays of the track, when it was heard last, whose it is
                var p = v.split('\t'), plays = parseInt(p[0], 10) || 0, when = /^\d/.test(p[1] || '') ? p[1] : '', who = p.slice(2).join(' ') || '?';
                var tr = { pos: J.pos + i, ai: ai, plays: plays, at: when }, wk = LZ.lower(who);
                var ar = LZ.has(J.artists, wk) ? J.artists[wk] : (J.artists[wk] = { name: who, key: wk, plays: 0, at: '', tracks: [], best: tr });
                e.plays += plays;
                if (when > e.at) e.at = when;
                J.tracks.push(tr);
                ar.plays += plays;
                ar.tracks.push(tr);
                if (when > ar.at) ar.at = when;
                if (plays > ar.best.plays) ar.best = tr;
                continue;
            }
            e.only.push(J.pos + i - LIB.albums[ai].start);
            if (v > e.at) e.at = v;
        }
        J.pos += n;
    }
    if (J.rest.Count > 0) {
        J.timer = window.SetTimeout(LIB.specStep, 10);
        window.Repaint();
        return;
    }
    J.rest.Dispose();
    J.rest = null;
    var list = [];
    for (var k in J.hits) if (LZ.has(J.hits, k)) list.push(J.hits[k]);
    // newest first for the dated views; the order of the albums for Loved
    if (J.def.rank) {
        // the most played first - the albums, the tracks and the artists
        list.sort(function (p, q) { return q.plays - p.plays || p.ai - q.ai; });
        list.tracks = J.tracks.sort(function (p, q) { return q.plays - p.plays || p.pos - q.pos; });
        list.artists = [];
        for (k in J.artists) if (LZ.has(J.artists, k)) list.artists.push(J.artists[k]);
        list.artists.sort(function (p, q) { return q.plays - p.plays || LZ.byName(p.key, q.key); });
    } else list.sort(J.def.byDate ? function (p, q) { return p.at < q.at ? 1 : (p.at > q.at ? -1 : p.ai - q.ai); } : function (p, q) { return p.ai - q.ai; });
    if (!J.def.subset) for (i = 0; i < list.length; i++) list[i].only = null;
    LIB.spec[J.view] = list;
    LIB.specJob = null;
    if (LIB.state().view === J.view) LIB.build();
    window.Repaint();
};

// Plays, ratings or loved marks changed: History and Loved are found again a moment later.
LIB.specTimer = 0;
LIB.specStale = function () {
    // nothing found yet that could be out of date
    if (!LIB.spec.history && !LIB.spec.loved && !LIB.spec.top && !LIB.specJob) return;
    if (LIB.specTimer) window.ClearTimeout(LIB.specTimer);
    LIB.specTimer = window.SetTimeout(function () {
        LIB.specTimer = 0;
        delete LIB.spec.history;
        delete LIB.spec.loved;
        delete LIB.spec.top;
        var v = LIB.state().view;
        if (v === 'history' || v === 'loved' || v === 'top') {
            LIB.build();
            window.Repaint();
        }
    }, 2500);
};

// The list under the Sort button (drawn by lizard, in the look of the theme).
LIB.sortOpen = false;
LIB.setSort = function (sort) {
    LIB.sortOpen = false;
    var S = LIB.sortFor();
    if (sort && sort !== LZ.cfg[S.cfg]) {
        LZ.cfg[S.cfg] = sort;
        LZ.saveCfg();
        LIB.scroll = 0;
        LIB.build();
    }
    window.Repaint();
};

LIB.paintSortList = function (gr, right, top) {
    var S = LIB.sortFor(), SORTS = S.list;
    var c = LZ.c, s = LZ.s, rh = s(34), w = s(S.w), h = SORTS.length * rh + s(12), x = right - w, cur = SORTS.indexOf(LZ.cfg[S.cfg]);
    if (cur < 0) cur = 0;
    // anything outside the list closes it
    LIB.hit.add('sortclose', 0, 0, LIB.w, LIB.h, { click: function () { LIB.setSort(''); } });
    LZ.rrect(gr, x + s(2), top + s(3), w, h, s(10), c.shadow, null);
    LZ.rrect(gr, x, top, w, h, s(10), c.panel, c.border);
    for (var i = 0; i < SORTS.length; i++) {
        var ry = top + s(6) + i * rh, id = 'sort' + i, hov = LIB.hit.hover === id, on = i === cur;
        if (on) LZ.rrect(gr, x + s(6), ry + 1, w - s(12), rh - 2, s(7), c.greenBg, c.greenBd);
        else if (hov) LZ.rrect(gr, x + s(6), ry + 1, w - s(12), rh - 2, s(7), c.hover, null);
        if (on) LZ.icon(gr, LZ.I.check, 9, c.green, x + s(12), ry, s(22), rh);
        LZ.text(gr, LZ.t(S.pre + SORTS[i]), LZ.F.nav, on ? c.greenTx : c.strong, x + s(40), ry, w - s(52), rh, 0);
        LIB.hit.add(id, x + s(6), ry, w - s(12), rh, { click: (function (k) { return function () { LIB.setSort(k); }; })(SORTS[i]) });
    }
};

// Which album a page shows: the one of the playing track, or the one that was opened.
LIB.pageAlbum = function (st) {
    if (!LIB.ready) return -1;
    var key = st.album;
    if (st.view === 'playing') {
        if (!fb.IsPlaying) return -1;
        key = LZ.albumDir(LZ.tf('$directory_path(%path%)').Eval()) + '\n' + LZ.lower(LZ.tf('%album%').Eval());
        // a track that is not in the library has a page all the same: put together from the playlist it plays from
        if (!LZ.has(LIB.byKey, key)) return LIB.guestFor(key, -1);
        // the album is in the library but the playing track is not among its tracks: the library was read
        // before all files of the folder were there. Until it has been read again the page is put together
        // from what the library has and what the playlist has, so the playing track is on it in any case.
        if (!LIB.holdsPlaying(LIB.byKey[key])) return LIB.guestFor(key, LIB.byKey[key]);
    }
    return LZ.has(LIB.byKey, key) ? LIB.byKey[key] : -1;
};
// Whether the playing track is one of the tracks of an album of the library (asked once per track).
LIB.held = { sig: '', yes: true };
LIB.holdsPlaying = function (ai) {
    var id = LZ.tf('%path%|%subsong%').Eval(), sig = LIB.gen + '|' + ai + '|' + id;
    if (LIB.held.sig === sig) return LIB.held.yes;
    var rows = LIB.tracks(ai), yes = false;
    for (var i = 0; i < rows.length && !yes; i++) yes = rows[i].id === id;
    LIB.held = { sig: sig, yes: yes };
    return yes;
};

// ---------------------------------------------------------------- the page of a track that is not in the library

// "Now playing" shows the album of the playing track. A track from outside the
// library (files dragged into a playlist) has no album there, so one is put
// together for it: the tracks of the playing playlist that lie in the same folder
// and carry the same album tag, in the order of an album (disc, track, file name).
// The same is done for an album the library knows only in part (ai: that album): its
// tracks are added to those of the playlist, and the playing track is on the page always.
// It stands in LIB.albums under an index of its own (LIB.GUEST) - not counted, not
// listed, not searched - so the page draws, plays, rates and queues it like any album.
//   list    its tracks          pos     where each of them stands in the playlist
//   plGuid  that playlist       plCount how many tracks the playlist had then
LIB.GUEST = -2;
LIB.guest = null;
LIB.guestStale = false;
LIB.GUEST_MAX = 3000;
LIB.guestFor = function (key, ai) {
    var np = fb.GetNowPlaying();
    if (!np) return -1;
    var loc = plman.GetPlayingItemLocation(), pi = loc.IsValid ? loc.PlaylistIndex : -1, lib = ai >= 0 ? LIB.albums[ai] : null;
    var guid = pi >= 0 ? plman.GetGUID(pi) : '', count = pi >= 0 ? plman.GetPlaylistItemCount(pi) : 0, nowId = LZ.tf('%path%|%subsong%').Eval();
    var sig = key + '|' + guid + '|' + count + '|' + (pi < 0 || lib ? nowId : '') + (lib ? '|' + LIB.gen + ':' + ai : ''), old = LIB.guest, i;
    if (old && old.sig === sig && !LIB.guestStale) {
        LIB.albums[LIB.GUEST] = old;
        return LIB.GUEST;
    }
    // what could be on the page, and where each of them stands in the playlist (-1: not in it)
    var list = fb.CreateHandleList(), pos = [], h, part = fb.CreateHandleList(), at = [];
    if (pi >= 0) {
        var items = plman.GetPlaylistItems(pi), keys = LIB.evalRows(items, ['$directory_path(%path%)', '%album%']);
        for (i = 0; i < keys.length && at.length < LIB.GUEST_MAX; i++) {
            if (LZ.albumDir(keys[i][0]) + '\n' + LZ.lower(keys[i][1]) !== key) continue;
            h = items.GetItem(i);
            part.AddItem(h);
            h.Dispose();
            at.push(i);
        }
        items.Dispose();
    }
    // the tracks the library has of this album
    for (i = 0; lib && i < lib.count && at.length < LIB.GUEST_MAX; i++) {
        h = LIB.item(lib, i);
        part.AddItem(h);
        h.Dispose();
        at.push(-1);
    }
    // the playing track itself: it may be in neither (it plays from no playlist)
    part.AddItem(np);
    at.push(-1);
    var tags = LIB.evalRows(part, ['$num(%discnumber%,3)$num(%tracknumber%,6)', '%filename_ext%', '%path%|%subsong%']), order = [], seen = {};
    for (i = 0; i < tags.length; i++) {
        if (LZ.has(seen, tags[i][2])) continue;      // a track that is there twice is on the page once
        seen[tags[i][2]] = true;
        order.push(i);
    }
    order.sort(function (p, q) {
        var a = tags[p][0] + LZ.lower(tags[p][1]), b = tags[q][0] + LZ.lower(tags[q][1]);
        return a < b ? -1 : (a > b ? 1 : p - q);
    });
    for (i = 0; i < order.length; i++) {
        h = part.GetItem(order[i]);
        list.AddItem(h);
        h.Dispose();
        pos.push(at[order[i]]);
    }
    part.Dispose();
    var info = LIB.evalRows(list, ['$directory_path(%path%)', '%album%', '$meta(album artist)', '$if2(%artist%,?)', '$left(%date%,4)', '$meta(genre,0)', '%length_seconds%']);
    var various = LZ.t('lib.various'), g = { guest: true, sig: sig, key: key, dir: info[0][0], album: info[0][1] === '?' ? '' : info[0][1], aa: info[0][2], first: info[0][3], firstLow: LZ.lower(info[0][3]), mixed: false,
        year: /^\d{4}$/.test(info[0][4]) ? info[0][4] : '', genre: info[0][5] || '', type: lib ? lib.type : 'none', label: lib ? lib.label : '', cat: lib ? lib.cat : '', start: -1000000, count: list.Count, secs: 0, list: list, pos: pos, plGuid: guid, plCount: count };
    for (i = 0; i < info.length; i++) {
        g.secs += parseFloat(info[i][6]) || 0;
        if (LZ.lower(info[i][3]) !== g.firstLow) g.mixed = true;
    }
    // named as the browser names the artist of an album
    g.artist = LZ.trim(g.aa) || (g.mixed ? various : (LZ.trim(g.first) || '?'));
    if (LZ.isVarious(g.artist)) g.artist = various;
    g.various = g.artist === various;
    g.artistLow = LZ.lower(g.artist);
    if (old && old.list) old.list.Dispose();
    LIB.guest = g;
    LIB.guestStale = false;
    LIB.albums[LIB.GUEST] = g;
    delete LIB.rows[LIB.GUEST];         // its rows, and the "more from this artist" strip, are another album's now
    LIB.moreKept = null;
    return LIB.GUEST;
};

// A playlist changed: when the page of such an album is on screen, it is put together again.
LIB.guestTimer = 0;
LIB.guestChanged = function () {
    if (!LIB.guest) return;
    LIB.guestStale = true;
    if (LIB.state().view !== 'playing' || LIB.guestTimer) return;
    LIB.guestTimer = window.SetTimeout(function () {
        LIB.guestTimer = 0;
        if (LIB.state().view !== 'playing') return;
        LIB.build();
        window.Repaint();
    }, 80);
};

// Other albums of the same artist: the newest first, the ones without a year at the
// end. For a compilation ("Various Artists") there is no such order to speak of, so
// a different handful of compilations is shown every time another album opens.
// Returns { list, total } (total: how many albums the artist has, this one included).
LIB.moreKept = null;
LIB.moreFrom = function (ai) {
    var a = LIB.albums[ai], ref = LIB.artistByKey ? LIB.artistByKey[a.artistLow] : null;
    // files from outside the library by several artists: a handful of compilations would say nothing about them
    if (!ref || (a.guest && a.various)) return { list: [], total: 0 };
    if (LIB.moreKept && LIB.moreKept.ai === ai) return LIB.moreKept;
    var others = [], out = [], i;
    for (i = 0; i < ref.albums.length; i++) if (ref.albums[i] !== ai) others.push(ref.albums[i]);
    if (a.various) {
        for (i = 0; i < 14 && others.length; i++) out.push(others.splice(Math.floor(Math.random() * others.length), 1)[0]);
    } else {
        others.sort(function (p, q) {
            var yp = parseInt(LIB.albums[p].year, 10) || 0, yq = parseInt(LIB.albums[q].year, 10) || 0;
            if (yp !== yq) return yq - yp;          // newest first; no year counts as 0 and comes last
            return LIB.albums[p].albumLow < LIB.albums[q].albumLow ? -1 : (LIB.albums[p].albumLow > LIB.albums[q].albumLow ? 1 : p - q);
        });
        out = others.slice(0, 14);
    }
    LIB.moreKept = { ai: ai, list: out, total: ref.albums.length };
    return LIB.moreKept;
};

// What "here" is for playing and shuffling:
//   * everything, on the plain lists (Albums, Folders, and the lists of all artists,
//     genres or release types) while nothing is typed into the filter;
//   * otherwise exactly what the browser shows: one album (its page, or Now playing),
//     one artist, one genre, one release type, what the filter left over, or the
//     tracks of Recently added (only those tracks, not the rest of their albums).
// Returns { all, label } or { all: false, albums: [album numbers], only: { album: [track numbers] }, label }.
LIB.context = function () {
    var st = LIB.state(), albums = [], only = LZ.dict(), seen = LZ.dict(), i, k;
    var whole = st.view === 'albums' || st.view === 'folders' || (st.view === 'artists' && !st.artist) ||
        (st.view === 'genres' && !st.genre) || (st.view === 'releases' && !st.type);
    if (whole && !LIB.filter) return { all: true, label: LZ.t('nav.' + st.view) };
    var take = function (ai, part) {
        if (seen[ai] || !LIB.albums[ai]) return;
        seen[ai] = true;
        albums.push(ai);
        if (part) only[ai] = part;
    };
    for (i = 0; i < LIB.items.length; i++) {
        var it = LIB.items[i];
        if (it.type === 'card' || it.type === 'page' || (it.type === 'rank' && it.ai !== undefined)) take(it.ai, it.only);
        else if (it.ref && it.ref.albums) for (k = 0; k < it.ref.albums.length; k++) take(it.ref.albums[k]);     // a tile: an artist, a genre, a type
    }
    var label = st.artist || st.genre || st.label || st.typeName || (albums.length === 1 ? LIB.albums[albums[0]].album : LZ.t('nav.' + (st.view === 'playing' || st.view === 'album' ? 'albums' : st.view)));
    if (LIB.filter) label += ' \u00B7 ' + LIB.filter;
    return { all: false, albums: albums, only: only, label: label };
};

// The tracks of a context as one list, at most `cap` of them. A context larger than
// that is not cut off at its beginning: its albums are taken in a random order, so
// a mix draws from all of it.
LIB.contextList = function (ctx, fromAlbum, cap) {
    var list = fb.CreateHandleList(), order = ctx.albums.slice(), n = order.length, total = 0, k, i;
    for (k = 0; k < n; k++) total += ctx.only && ctx.only[order[k]] ? ctx.only[order[k]].length : LIB.albums[order[k]].count;
    if (total > cap) {
        for (k = n - 1; k > 0; k--) {
            var j = Math.floor(Math.random() * (k + 1)), t = order[k];
            order[k] = order[j];
            order[j] = t;
        }
        // the album that was asked for is in it in any case
        var at = order.indexOf(fromAlbum);
        if (at > 0) {
            order[at] = order[0];
            order[0] = fromAlbum;
        }
    }
    for (k = 0; k < n && list.Count < cap; k++) {
        var ai = order[k], a = LIB.albums[ai], part = ctx.only ? ctx.only[ai] : null;
        for (i = 0; i < a.count; i++) {
            if (part && part.indexOf(i) < 0) continue;
            var h = LIB.item(a, i);
            list.AddItem(h);
            h.Dispose();
        }
    }
    return { list: list };
};

// Starts an album (at one of its tracks). The playing list is that album and nothing
// else. With shuffle on it is a random mix of where you are, starting with the track.
LIB.play = function (ai, track) {
    var a = LIB.albums[ai];
    if (!a) return;
    LZ.cfg.place = 'lib';
    if (a.guest) {
        // an album put together from a playlist: its tracks play where they stand in that playlist
        var gp = a.plGuid ? plman.FindByGUID(a.plGuid) : -1, gt = track || 0;
        LZ.saveCfg();
        if (gp >= 0 && plman.GetPlaylistItemCount(gp) === a.plCount && gt < a.pos.length && a.pos[gt] >= 0) {
            plman.ExecutePlaylistDefaultAction(gp, a.pos[gt]);
        } else {
            var gl = LIB.handles(ai);
            LZ.Play.start(gl, gt, '\u25C6 ' + (a.album || LZ.t('lib.noAlbum')));
            gl.Dispose();
        }
        return;
    }
    if (LZ.cfg.shuffle && plman.PlaybackOrder < 3) {
        var ctx = LIB.context(), h = LIB.all.GetItem(a.start + (track || 0));
        // an album that is not part of what is shown (a tile under "more from") is mixed by itself
        if (!ctx.all && ctx.albums.indexOf(ai) < 0) ctx = { all: false, albums: [ai], only: {}, label: a.album || LZ.t('lib.noAlbum') };
        var pool = ctx.all ? LIB.all.Clone() : LIB.contextList(ctx, ai, 60000).list;
        LZ.Play.shuffle(pool, h, ctx.label, '', 'lib');
        pool.Dispose();
        h.Dispose();
        LZ.saveCfg();
        return;
    }
    LZ.saveCfg();
    var list = LIB.handles(ai);
    LZ.Play.start(list, track || 0, '\u25C6 ' + (a.artist ? a.artist + ' \u2013 ' : '') + (a.album || LZ.t('lib.noAlbum')));
    list.Dispose();
};

// The shuffle button was pressed while the browser is on screen: mix what it shows.
// The playing track stays and comes first.
LIB.shuffleHere = function () {
    if (LIB.state().view === 'plist') {
        // a playlist is on screen: that playlist is mixed (and shuffle off goes back to it)
        if (LIB.plAt() >= 0 && fb.IsPlaying) LZ.Play.shufflePlaylist(LIB.PL.idx, fb.GetNowPlaying());
        return;
    }
    if (!LIB.ready) return;
    var ctx = LIB.context(), np = fb.IsPlaying ? fb.GetNowPlaying() : null;
    if (!np || (!ctx.all && !ctx.albums.length)) return;
    if (!ctx.all && ctx.albums[0] === LIB.GUEST && LIB.guest && LIB.guest.plGuid) {
        // the page of a track that is not in the library: the playlist it plays from is what is mixed
        var gp = plman.FindByGUID(LIB.guest.plGuid);
        if (gp >= 0 && !LZ.isInternal(gp)) {
            LZ.Play.shufflePlaylist(gp, np);
            return;
        }
    }
    var pool = ctx.all ? LIB.all.Clone() : LIB.contextList(ctx, ctx.albums[0], 60000).list;
    LZ.Play.shuffle(pool, np, ctx.label, '', 'lib');
    LZ.saveCfg();
    pool.Dispose();
};

// Shuffle was switched off while a mix from the browser plays: the album of the
// playing track is put around it in its own order, and the music carries on.
LIB.inOrder = function () {
    if (!LIB.ready || !fb.IsPlaying || LZ.Play.ownSpot() < 0) return;
    var ai = LIB.pageAlbum({ view: 'playing' });
    if (ai < 0) return;
    var a = LIB.albums[ai], rows = LIB.tracks(ai), id = LZ.tf('%path%|%subsong%').Eval(), at = -1, i;
    for (i = 0; i < rows.length; i++) if (rows[i].id === id) at = i;
    if (at < 0) return;
    var before = fb.CreateHandleList(), after = fb.CreateHandleList();
    for (i = 0; i < a.count; i++) {
        if (i === at) continue;
        var h = LIB.all.GetItem(a.start + i);
        (i < at ? before : after).AddItem(h);
        h.Dispose();
    }
    LZ.Play.around(before, after, '\u25C6 ' + (a.artist ? a.artist + ' \u2013 ' : '') + (a.album || LZ.t('lib.noAlbum')));
    before.Dispose();
    after.Dispose();
};

// Something asked for an album page (the search): open it, and select or start the track.
LIB.ask = function () {
    if (!LIB.ready) return;
    var a = LZ.LibAsk.take();
    if (!a || !LZ.has(LIB.byKey, a.album)) return;
    var ai = LIB.byKey[a.album], rows = LIB.tracks(ai), at = -1;
    for (var i = 0; a.id && i < rows.length; i++) if (rows[i].id === a.id) at = i;
    if (LIB.state().album !== a.album || LIB.state().view !== 'album') {
        LZ.cfg.lib = { view: 'album', artist: '', genre: '', type: '', typeName: '', album: a.album, albumName: LIB.albums[ai].album, albumArtist: LIB.albums[ai].artist };
        LZ.saveCfg();
        LIB.build();
    }
    if (at >= 0) {
        LIB.sel = LIB.albums[ai].start + at;
        // the chosen track is brought into view
        var sa = LIB.albums[ai];
        LIB.scroll = Math.max(0, (at + (sa.heads ? LIB.discOf(sa, at) + 1 : 0) - 3) * LZ.s(34));
    }
    if (a.play) LIB.play(ai, Math.max(0, at));
    window.Repaint();
};

LIB.menu = function (ai, track, x, y) {
    if (!LIB.albums[ai]) return;
    var list = LIB.handles(ai, track), m = window.CreatePopupMenu(), cm = fb.CreateContextMenuManager();
    // tells foobar2000 (and lizard's queue list) what the menu is about
    window.SetSelection(list);
    m.AppendMenuItem(0, 1, LZ.t(track === undefined ? 'lib.playAlbum' : 'lib.playTrack'));
    m.AppendMenuItem(0, 2, LZ.t(track === undefined ? 'queue.addAlbum' : 'queue.addTrack'));
    LZ.PlMenu.append(m, 100);
    m.AppendMenuSeparator();
    cm.InitContext(list);
    cm.BuildMenu(m, 1000);
    var id = m.TrackPopupMenu(x, y);
    if (id === 1) LIB.play(ai, track || 0);
    else if (id === 2) LZ.Queue.add(list);
    else if (id >= 1000) cm.ExecuteByID(id - 1000);
    else LZ.PlMenu.run(id, 100, list);
    cm.Dispose();
    m.Dispose();
    list.Dispose();
};

// ---------------------------------------------------------------- drawing

LIB.ROOM = 360;             // points the pages of the browser need (the page of an album is the widest)
function on_size() {
    LIB.w = window.Width;
    LIB.h = window.Height;
    LIB.build();
    LZ.reportRoom(LIB.ROOM);
}

LIB.paintCard = function (gr, it, x, y, w, nowId) {
    var c = LZ.c, s = LZ.s, a = LIB.albums[it.ai], id = 'c' + it.ai;
    LZ.rrect(gr, x, y, w, it.h, s(8), c.panel, c.border);
    // cover
    var cs = s(92), cx = x + s(14), cy = y + s(14), img = LIB.cover(it.ai);
    if (img === undefined || img === null) LZ.noArt(gr, cx, cy, cs, cs);
    else LZ.cover(gr, img, cx, cy, cs, cs);
    // title, artist and year, play button (a folder card is named by its folder)
    var tx = cx + cs + s(16), tw = x + w - tx - s(14), btn = s(30), dir = a.key.split('\n')[0];
    var title = it.folder ? (dir.split('\\').pop() || dir) : (a.album || LZ.t('lib.noAlbum'));
    LZ.text(gr, title, LZ.font(14.5, 600), c.strong, tx, y + s(12), tw - btn - s(10), s(22), 0);
    // a release of several discs says so: "4 x CD"
    var st0 = LIB.state();
    var R = a.discs ? LIB.release(a) : null, many = R ? '  \u00B7  ' + LZ.discLabel(R.media, 0, 0, a.discs.length) : '';
    // (the catalogue number: in the view of a label, and in Albums while they are in the order of that number)
    if (a.cat && (st0.view === 'labels' || (st0.view === 'albums' && /^cat/.test(LZ.cfg.libSort)) || (st0.view === 'artists' && /^cat/.test(LZ.cfg.artistSort)))) many = '  \u00B7  ' + a.cat + many;
    var sub = (it.folder ? dir : a.artist + (a.year ? '  \u00B7  ' + a.year : '')) + many + '  \u00B7  ' + LZ.tn('lib.trackCount', a.count) + '  \u00B7  ' + LZ.dur(a.secs);
    LZ.text(gr, sub, LZ.F.small, c.muted, tx, y + s(33), tw - btn - s(10), s(18), 0);
    var bx = x + w - s(14) - btn, by = y + s(14), hovB = LIB.hit.hover === id + 'p';
    LZ.rrect(gr, bx, by, btn, btn, s(8), hovB ? c.greenBg : c.raise, hovB ? c.greenBd : c.border);
    LZ.icon(gr, LZ.I.play, 11, hovB ? c.green : c.muted, bx, by, btn, btn, true);
    LIB.hit.add(id + 'h', x, y, w, s(56), { click: function () { LIB.open('album', '', '', '', a.key); }, tip: LZ.t('lib.openAlbum'),
        right: function (mx, my) { LIB.menu(it.ai, undefined, mx, my); } });
    LIB.hit.add(id + 'p', bx, by, btn, btn, { click: function () { LIB.play(it.ai, 0); }, tip: LZ.t('lib.playAlbum') });
    // tracks: only the ones inside the visible part of the panel
    var rows = LIB.tracks(it.ai), rh = s(26), ry0 = y + s(56), wide = tw > s(520), count = it.only ? it.only.length : rows.length;
    var first = Math.max(0, Math.floor((LIB.viewTop - ry0) / rh)), last = Math.min(count - 1, Math.floor((LIB.viewBottom - ry0) / rh));
    // several discs: each under a heading, which takes the room of one row
    var heads = it.heads ? a.discs : null;
    if (heads) first = Math.max(0, first - heads.length);
    // columns from the right: time, format, genre
    var timeW = s(48), codecW = wide ? s(70) : 0, genreW = tw > s(680) ? s(170) : 0;
    for (var i = first; i <= last; i++) {
        var ti = it.only ? it.only[i] : i, r = rows[ti];
        if (!r) continue;
        var dk = heads ? LIB.discOf(a, ti) : -1;
        var ry = ry0 + (i + dk + 1) * rh, rid = id + 't' + ti, gi = a.start + ti;
        if (ry > LIB.viewBottom) break;
        if (heads && heads[dk].from === ti && ry > LIB.viewTop) {
            var hy = ry - rh, hd = heads[dk], hf = LZ.tn('lib.trackCount', hd.count) + '  \u00B7  ' + LZ.dur(hd.secs), hfw = Math.ceil(LZ.width(hf, LZ.F.small));
            if (dk > 0) gr.DrawLine(tx - s(6), hy + 0.5, x + w - s(8), hy + 0.5, 1, c.borderSoft);
            var hcw = LZ.chip(gr, (R.media || LZ.t('lib.disc')) + ' ' + hd.no, tx - s(2), hy + (rh - s(18)) / 2, 'g');
            LZ.text(gr, a.named ? hd.name : '', LZ.font(12.5, 600), c.text, tx + hcw + s(8), hy, tw - hcw - hfw - s(24), rh, 0);
            LZ.text(gr, hf, LZ.F.small, c.muted, x + w - s(18) - hfw, hy, hfw + s(4), rh, 1);
        }
        if (ry + rh < LIB.viewTop) continue;
        var playing = r.id === nowId, sel = gi === LIB.sel, hov = LIB.hit.hover === rid;
        if (playing) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.greenBg, null);
        else if (sel) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.sel, null);
        else if (hov) LZ.rrect(gr, tx - s(6), ry, tw + s(12), rh - 1, s(6), c.hover, null);
        if (playing) LZ.icon(gr, LZ.I.play, 8, c.green, tx, ry, Math.ceil(LZ.width('00', LZ.F.monoS)), rh - 1);
        else LZ.text(gr, r.no, LZ.F.monoS, c.muted, tx, ry, s(22), rh - 1, 0);
        var artW = tw > s(300) && r.artist && r.artist !== '?' && LZ.lower(r.artist) !== a.artistLow ? Math.round(tw * (wide ? 0.22 : 0.34)) : 0;
        var titleW = tw - s(30) - timeW - codecW - genreW - artW - s(8);
        LZ.text(gr, r.title, LZ.F.body, playing ? c.greenTx : c.text, tx + s(30), ry, titleW, rh - 1, 0);
        if (artW) LZ.text(gr, r.artist, LZ.F.small, c.muted, tx + s(30) + titleW + s(8), ry, artW - s(8), rh - 1, 0);
        if (genreW) LZ.text(gr, r.genre, LZ.F.small, c.muted, x + w - s(14) - timeW - codecW - genreW, ry, genreW - s(12), rh - 1, 0);
        if (codecW) LZ.text(gr, r.codec, LZ.F.monoS, r.lossless ? c.greenTx : c.yellow, x + w - s(14) - timeW - codecW, ry, codecW - s(8), rh - 1, 0);
        LZ.text(gr, r.length, LZ.F.monoS, c.muted, x + w - s(14) - timeW, ry, timeW, rh - 1, 1);
        LIB.hit.add(rid, tx - s(6), Math.max(ry, LIB.viewTop), tw + s(12), Math.min(ry + rh, LIB.viewBottom) - Math.max(ry, LIB.viewTop), {
            click: (function (g) { return function () { LIB.sel = g; window.Repaint(); }; })(gi),
            dbl: (function (k) { return function () { LIB.play(it.ai, k); }; })(ti),
            right: (function (k, g) { return function (mx, my) { LIB.sel = g; window.Repaint(); LIB.menu(it.ai, k, mx, my); }; })(ti, gi)
        });
    }
};

// Colour and picture of each release type.
LIB.TYPE_LOOK = {
    promo: ['orange', 'star'], bootleg: ['red', 'link'], other: ['muted', 'tag'], single: ['cyan', 'disc1'], album: ['green', 'disc'],
    ep: ['blue', 'discPlus'], fm: ['purple', 'eq'], djmix: ['purple', 'disc2'], remix: ['orange', 'repeat'], ost: ['yellow', 'music'],
    live: ['red', 'volume'], mixtape: ['cyan', 'list'], comp: ['yellow', 'copy'], demo: ['blue', 'info'], none: ['faint', 'tagOff']
};

// Small drawings for the release types: records are drawn from circles, the rest
// uses icons the theme already has.
LIB.typeIcon = function (gr, kind, x, y, d, col) {
    var s = LZ.s, cx = x + d / 2, cy = y + d / 2, lw = s(1.6);
    if (kind === 'disc' || kind === 'disc1' || kind === 'discPlus') {
        var r = kind === 'disc' ? d * 0.3 : (kind === 'disc1' ? d * 0.19 : d * 0.25);
        if (kind === 'discPlus') cx -= d * 0.06;
        gr.DrawEllipse(cx, cy, r, r, lw, col);
        gr.DrawEllipse(cx, cy, r * 0.28, r * 0.28, lw, col);
        if (kind === 'discPlus') {
            var px = x + d * 0.8, py = y + d * 0.26, pl = d * 0.09;
            gr.DrawLine(px - pl, py, px + pl, py, lw, col);
            gr.DrawLine(px, py - pl, px, py + pl, lw, col);
        }
    } else if (kind === 'disc2') {
        var r2 = d * 0.17;
        gr.DrawEllipse(cx - r2 * 1.15, cy + d * 0.05, r2, r2, lw, col);
        gr.DrawEllipse(cx + r2 * 1.15, cy + d * 0.05, r2, r2, lw, col);
        gr.DrawLine(cx - r2 * 1.15, cy - d * 0.24, cx + r2 * 1.15, cy - d * 0.24, lw, col);
    } else {
        LZ.icon(gr, LZ.I[kind === 'tagOff' ? 'tag' : kind] || LZ.I.tag, 12, col, x, y, d, d);
        if (kind === 'tagOff') gr.DrawLine(x + d * 0.26, y + d * 0.74, x + d * 0.74, y + d * 0.26, lw, col);
    }
};

// One album as a page (the "Now playing" view): large cover, title and facts,
// Play / Shuffle / Add to queue, the tracks with plays and rating, and more albums
// of the same artist.
LIB.pageButton = function (gr, id, icon, label, x, y, primary, lit, action, tip) {
    var c = LZ.c, s = LZ.s, h = s(36), hov = LIB.hit.hover === id;
    var w = label ? Math.ceil(LZ.width(label, LZ.F.strong)) + s(54) : s(LIB.pgTight ? 36 : 44);
    // (a page too narrow even for the icons: Play and the menu stay, what does not fit between them is left out)
    if (LIB.pgRight && id !== 'pgplay' && x + w > LIB.pgRight - (id === 'pgmore' ? 0 : s(40))) return 0;
    var on = primary || lit;
    LZ.rrect(gr, x, y, w, h, s(8), on ? (hov ? c.green : c.greenBg) : (hov ? c.hover : c.raise), on ? c.greenBd : c.border);
    var col = on ? (hov ? c.panel : c.greenTx) : c.strong;
    LZ.icon(gr, icon, 11, col, x + (label ? s(10) : 0), y, label ? s(26) : w, h);
    if (label) LZ.text(gr, label, LZ.F.strong, col, x + s(38), y, w - s(46), h, 0);
    LIB.hit.add(id, x, y, w, h, { click: action, tip: tip || '' });
    return w + s(LIB.pgTight ? 4 : 10);
};

// Sets the rating of one track (kept where the plays are counted: the playback
// statistics of JScript Panel 3; copies of a track share it).
// Clicking the star that is the rating already removes the rating.
LIB.rate = function (ai, track, stars) {
    if (!LIB.albums[ai]) return;
    var rows = LIB.tracks(ai), r = rows[track];
    if (!r) return;
    var list = LIB.handles(ai, track);
    var value = r.rating === stars ? 0 : stars;
    for (var i = 0; i < list.Count; i++) {
        var h = list.GetItem(i);
        h.SetRating(value);          // 0 takes the rating away
        h.Dispose();
    }
    list.RefreshStats();
    list.Dispose();
    r.rating = value;       // shown at once; the stored value is read again when foobar2000 reports the change
    window.Repaint();
};

// The page fills the panel: cover and facts on top, the tracks in the middle
// (they scroll when there are many), other albums of the artist at the bottom edge.
LIB.paintPage = function (gr, it, x, y, w, h, nowId) {
    var c = LZ.c, s = LZ.s, a = LIB.albums[it.ai], ai = it.ai, i;
    if (!a) return;         // the library is being read anew this very moment
    var rows = LIB.tracks(ai);
    LZ.rrect(gr, x, y, w, h, s(8), c.panel, c.border);
    // top part on the header colour
    var hero = s(248);
    gr.PushLayer(x + 1, y + 1, w - 2, hero - 1);
    LZ.rrect(gr, x + 1, y + 1, w - 2, hero + s(12), s(7), c.header, null);
    gr.PopLayer();
    gr.DrawLine(x + 1, y + hero + 0.5, x + w - 1, y + hero + 0.5, 1, c.border);
    var cs = s(200), cx = x + s(24), cy = y + s(24), img = LIB.cover(ai, 200);
    if (img === undefined || img === null) LZ.noArt(gr, cx, cy, cs, cs);
    else LZ.cover(gr, img, cx, cy, cs, cs);
    var tx = cx + cs + s(28), tw = x + w - tx - s(24);
    // what is known about the album, as chips in two rows: the music (genre, release type, plays), then the release
    // (medium with the disc that plays - "CD 1/4" -, exact format such as "FLAC 16/44.1 kHz", catalogue number);
    // each only when the tags have it
    var plays = 0, most = 1, R = LIB.release(a), nowRow = -1, music = [], release = [];
    for (i = 0; i < rows.length; i++) {
        plays += rows[i].plays;
        most = Math.max(most, rows[i].plays);
        if (rows[i].id === nowId) nowRow = i;
    }
    if (a.genre) music.push([LZ.I.tag, a.genre, 'p']);
    for (i = 0; i < LIB.TYPES.length; i++) if (LIB.TYPES[i][0] === a.type && a.type !== 'none') music.push([LZ.I.release, LIB.TYPES[i][1], 'n']);
    if (plays) music.push([LZ.I.headphones, LZ.tn('lib.plays', plays), 'y']);
    var discNo = a.discs ? (nowRow >= 0 ? a.discs[LIB.discOf(a, nowRow)].no : 0) : R.no;
    var discText = LZ.discLabel(R.media, discNo, R.total, a.discs ? a.discs.length : 0);
    if (discText) release.push([R.icon, discText, 'b']);
    if (rows.length && rows[0].codec) release.push([LZ.I.wave, LIB.exactFormat(rows[0]), rows[0].lossless ? 'g' : 'y']);
    if (R.cat) release.push([LZ.I.hash, R.cat, 'n']);
    var chipRows = [music, release].filter(function (g) { return g.length > 0; });
    // with two rows of chips the title sits a little higher
    var up = chipRows.length > 1 ? s(14) : 0, ty = cy - up;
    LZ.dot(gr, tx + s(4), ty + s(34), s(3.5), c.blue);
    LZ.text(gr, LZ.t('lib.album').toUpperCase(), LZ.F.label, c.muted, tx + s(16), ty + s(24), tw, s(20), 0);
    LZ.text(gr, a.album || LZ.t('lib.noAlbum'), LZ.font(25, 700), c.strong, tx, ty + s(44), tw, s(44), 0);
    var facts = [a.year, LZ.tn('lib.trackCount', a.count) + ', ' + LIB.length(a.secs)].filter(function (v) { return !!v; });
    var aw = Math.min(tw * 0.5, Math.ceil(LZ.width(a.artist, LZ.F.strong)) + s(4));
    LZ.text(gr, a.artist, LZ.F.strong, c.text, tx, ty + s(90), aw, s(24), 0);
    LZ.text(gr, '  /  ' + facts.join('  /  '), LZ.F.body, c.muted, tx + aw, ty + s(90), tw - aw, s(24), 0);
    for (var cr = 0; cr < chipRows.length; cr++) {
        var kx = tx, ky = up ? ty + s(120) + cr * s(25) : cy + s(122);
        for (i = 0; i < chipRows[cr].length; i++) {
            var fact = chipRows[cr][i];
            if (kx + LZ.chipIcon(gr, fact[0], fact[1], null) > tx + tw) break;      // a narrow window: what does not fit is left out
            kx += LZ.chipIcon(gr, fact[0], fact[1], kx, ky, fact[2]) + s(6);
        }
    }
    // actions
    // (in a narrow panel, or at a large scale of Windows, the row is longer than the page is wide: then the
    // three buttons in the middle lose their words, and Play too if need be - an icon, with the word as its tip)
    var bx = tx, by = cy + s(160) + (up ? s(4) : 0), words = [LZ.t('lib.play'), LZ.t('play.shuffle'), LZ.t('play.repeat'), LZ.t('queue.addTrack')];
    var bw = function (t) { return (t ? Math.ceil(LZ.width(t, LZ.F.strong)) + s(54) : s(44)) + s(10); };
    var bare = bw(words[0]) + bw(words[1]) + bw(words[2]) + bw(words[3]) + s(44) <= tw ? 0 : (bw(words[0]) + 3 * bw('') + s(44) <= tw ? 1 : 2);
    LIB.pgTight = bare > 1 && 4 * bw('') + s(44) > tw;      // closer together when even the icons are too many
    LIB.pgRight = bare > 1 ? tx + tw : 0;
    bx += LIB.pageButton(gr, 'pgplay', LZ.I.play, bare > 1 ? '' : words[0], bx, by, true, false, function () { LIB.play(ai, 0); }, bare > 1 ? words[0] : '');
    bx += LIB.pageButton(gr, 'pgshuf', LZ.I.shuffle, bare ? '' : words[1], bx, by, false, !!LZ.cfg.shuffle || plman.PlaybackOrder >= 3, function () {
        // a switch: on mixes this album, off goes back to playing in order
        if (plman.PlaybackOrder >= 3) {
            plman.PlaybackOrder = 0;        // foobar2000's own shuffle was on: lizard's replaces it
            LZ.cfg.shuffle = false;
        }
        LZ.cfg.place = 'lib';
        if (LZ.cfg.shuffle) {
            // off, whatever was being mixed (this button and the one of the player bar are the same switch)
            var was = LZ.cfg.shuffleScope;
            LZ.cfg.shuffle = false;
            LZ.cfg.shuffleScope = '';
            LZ.cfg.shuffleLabel = '';
            LZ.Queue.unmix();
            if (was === 'history' || was === 'loved') {
                LZ.cfg.shuffleFrom = '';
                LZ.Play.orderSide(was);
            } else if (was !== 'queue' && !LZ.Play.unshuffle()) {
                LIB.inOrder();
            }
        } else {
            LZ.cfg.shuffle = true;
            // this album and nothing else. A track of it that is playing stays; the rest is mixed behind it.
            var pool = LIB.handles(ai), np = fb.IsPlaying ? fb.GetNowPlaying() : null;
            LZ.Play.shuffle(pool, np && pool.Find(np) >= 0 ? np : null, a.album || LZ.t('lib.noAlbum'), '', 'lib');
            pool.Dispose();
        }
        LZ.saveCfg();
        window.Repaint();
    }, bare ? words[1] : '');
    var order = plman.PlaybackOrder;
    bx += LIB.pageButton(gr, 'pgrepeat', order === 2 ? LZ.I.repeatOne : LZ.I.repeat, bare ? '' : words[2], bx, by, false, order === 1 || order === 2, function () {
        // three positions, like the button of the player bar: off, the playing list, this track
        plman.PlaybackOrder = order === 1 ? 2 : (order === 2 ? 0 : 1);
        window.Repaint();
    }, LZ.t(order === 2 ? 'tip.repeatTrack' : (order === 1 ? 'tip.repeat' : 'tip.repeatOff')));
    bx += LIB.pageButton(gr, 'pgqueue', LZ.I.queueAdd, bare ? '' : words[3], bx, by, false, false, function () {
        var list = LIB.handles(ai);
        LZ.Queue.add(list);
        list.Dispose();
    }, bare ? words[3] : '');
    LIB.pageButton(gr, 'pgmore', LZ.I.more, '', bx, by, false, false, function (mx, my) { LIB.menu(ai, undefined, mx, my); }, LZ.t('tip.more'));
    LIB.pgTight = false;
    LIB.pgRight = 0;

    // column titles
    var top = y + hero, lh = s(36), rh = s(34), px = x + s(24), right = x + w - s(24);
    var timeW = s(64), codecW = s(92), rateW = s(112), playW = w > s(760) ? s(170) : 0;
    var timeX = right - timeW, codecX = timeX - codecW, rateX = codecX - rateW, playX = rateX - playW - s(20);
    var titleX = px + s(52), titleW = (playW ? playX : rateX) - titleX - s(16);
    // the artist of each track, when the tracks do not all belong to the artist of the album
    var ownArtists = false, artistW = 0, artistX = 0;
    for (i = 0; i < rows.length && !ownArtists; i++) {
        if (rows[i].artist && rows[i].artist !== '?' && LZ.lower(rows[i].artist) !== a.artistLow) ownArtists = true;
    }
    if (ownArtists && titleW > s(300)) {
        artistW = Math.min(s(320), Math.round(titleW * 0.4));
        titleW -= artistW + s(16);
        artistX = titleX + titleW + s(16);
    }
    LZ.text(gr, '#', LZ.F.label, c.muted, px, top, s(40), lh, 0);
    LZ.text(gr, LZ.t('lib.colTitle').toUpperCase(), LZ.F.label, c.muted, titleX, top, titleW, lh, 0);
    if (artistW) LZ.text(gr, LZ.t('lib.colArtist').toUpperCase(), LZ.F.label, c.muted, artistX, top, artistW, lh, 0);
    if (playW) LZ.text(gr, LZ.t('lib.colPlays').toUpperCase(), LZ.F.label, c.muted, playX, top, playW, lh, 0);
    LZ.text(gr, LZ.t('lib.colRating').toUpperCase(), LZ.F.label, c.muted, rateX, top, rateW, lh, 0);
    LZ.text(gr, LZ.t('lib.colCodec').toUpperCase(), LZ.F.label, c.muted, codecX, top, codecW, lh, 0);
    LZ.text(gr, LZ.t('lib.colTime').toUpperCase(), LZ.F.label, c.muted, timeX, top, timeW, lh, 1);
    gr.DrawLine(x + 1, top + lh - 0.5, x + w - 1, top + lh - 0.5, 1, c.border);

    // tracks: between the column titles and the strip at the bottom; LIB.scroll moves them
    var ry0 = top + lh, areaBottom = y + h - it.moreH - 1, areaH = Math.max(0, areaBottom - ry0), zebra = LZ.mix(c.panel, c.bg, 0.55);
    // several discs: each under a heading, which takes the room of one row
    var heads = a.heads ? a.discs : null;
    // "Now playing" follows the music: when the playing track is not in view (another track began, the page
    // was opened), its row is brought there, a third of the way down, with what comes next below it
    var follow = LIB.followAsk && LIB.state().view === 'playing';
    LIB.followAsk = false;
    if (follow && nowRow >= 0 && areaH > rh) {
        var fk = heads ? LIB.discOf(a, nowRow) : -1, fy = (nowRow + fk + 1) * rh;
        var fTop = fy - (heads && heads[fk].from === nowRow ? rh : 0);      // (with the heading of its disc)
        if (fTop < LIB.scroll || fy + rh > LIB.scroll + areaH) {
            LIB.wish = null;
            LIB.scroll = LZ.clamp(fy - Math.floor((areaH - rh) / 3 / rh) * rh, 0, Math.max(0, LIB.total - LIB.bodyH));
        }
    }
    var first = Math.max(0, Math.floor(LIB.scroll / rh)), last = Math.min(rows.length - 1, Math.floor((LIB.scroll + areaH) / rh));
    if (heads) first = Math.max(0, first - heads.length);
    gr.PushLayer(x + 1, ry0, w - 2, areaH);
    LIB.hit.within(ry0, ry0 + areaH);
    for (i = first; i <= last; i++) {
        var dk = heads ? LIB.discOf(a, i) : -1;
        var r = rows[i], ry = ry0 + (i + dk + 1) * rh - LIB.scroll, rid = 'pg' + i, gi = a.start + i;
        if (ry >= ry0 + areaH) break;
        if (heads && heads[dk].from === i && ry > ry0) {
            var hy = ry - rh, hd = heads[dk], hf = LZ.tn('lib.trackCount', hd.count) + ', ' + LIB.length(hd.secs), hfw = Math.ceil(LZ.width(hf, LZ.F.small));
            gr.FillRectangle(x + 1, hy, w - 2, rh, c.header);
            gr.DrawLine(x + 1, hy + rh - 0.5, x + w - 1, hy + rh - 0.5, 1, c.borderSoft);
            var hcw = LZ.chip(gr, (R.media || LZ.t('lib.disc')) + ' ' + hd.no, px, hy + (rh - s(18)) / 2, 'g');
            LZ.text(gr, a.named ? hd.name : '', LZ.font(13, 600), c.strong, px + hcw + s(12), hy, w - s(72) - hcw - hfw, rh, 0);
            LZ.text(gr, hf, LZ.F.small, c.muted, right - hfw - s(4), hy, hfw + s(4), rh, 1);
        }
        if (ry + rh <= ry0) continue;
        var playing = r.id === nowId, sel = gi === LIB.sel, hov = LIB.hit.hover === rid || (LIB.hit.hover || '').indexOf('pgr' + i + '_') === 0;
        if (playing) gr.FillRectangle(x + 1, ry, w - 2, rh, c.greenBg);
        else if (sel) gr.FillRectangle(x + 1, ry, w - 2, rh, c.sel);
        else if (hov) gr.FillRectangle(x + 1, ry, w - 2, rh, c.hover);
        else if (i % 2) gr.FillRectangle(x + 1, ry, w - 2, rh, zebra);
        if (playing) LZ.icon(gr, LZ.I.play, 8, c.green, px, ry, Math.ceil(LZ.width('00', LZ.F.mono)), rh);
        else LZ.text(gr, r.no, LZ.F.mono, c.muted, px, ry, s(40), rh, 0);
        LZ.text(gr, r.title, LZ.F.nav, playing ? c.greenTx : c.strong, titleX, ry, titleW, rh, 0);
        if (artistW) LZ.text(gr, r.artist === '?' ? '' : r.artist, LZ.F.body, c.muted, artistX, ry, artistW, rh, 0);
        if (playW) {
            var barW = s(84), fill = r.plays ? Math.max(s(4), Math.round(barW * r.plays / most)) : 0;
            LZ.rrect(gr, playX, ry + rh / 2 - s(2), barW, s(4), s(2), c.track, null);
            if (fill) LZ.rrect(gr, playX, ry + rh / 2 - s(2), fill, s(4), s(2), c.blue, null);
            LZ.text(gr, LZ.num(r.plays), LZ.F.mono, c.muted, playX + barW + s(10), ry, playW - barW - s(10), rh, 0);
        }
        var hitTop = Math.max(ry, ry0), hitBottom = Math.min(ry + rh, areaBottom);
        if (hitBottom > hitTop) LIB.hit.add(rid, x, hitTop, w, hitBottom - hitTop, {
            click: (function (g) { return function () { LIB.sel = g; window.Repaint(); }; })(gi),
            dbl: (function (k) { return function () { LIB.play(ai, k); }; })(i),
            right: (function (k, g) { return function (mx, my) { LIB.sel = g; window.Repaint(); LIB.menu(ai, k, mx, my); }; })(i, gi)
        });
        // rating: the stars are buttons; the ones up to the mouse light up
        var over = -1;
        for (var q = 0; q < 5; q++) if (LIB.hit.hover === 'pgr' + i + '_' + q) over = q;
        for (var st2 = 0; st2 < 5; st2++) {
            var lit = over >= 0 ? st2 <= over : st2 < r.rating;
            LZ.icon(gr, LZ.I.starFill, 8, lit ? (over >= 0 ? c.orange : c.yellow) : c.faint, rateX + st2 * s(18), ry, s(18), rh);
            if (hitBottom > hitTop) LIB.hit.add('pgr' + i + '_' + st2, rateX + st2 * s(18), hitTop, s(18), hitBottom - hitTop, {
                click: (function (k, n) { return function () { LIB.rate(ai, k, n); }; })(i, st2 + 1), tip: LZ.t('lib.rate', st2 + 1)
            });
        }
        LZ.chip(gr, r.codec.split(' ')[0] || '?', codecX, ry + (rh - s(18)) / 2, r.lossless ? 'g' : 'y');
        LZ.text(gr, r.length, LZ.F.mono, c.muted, timeX, ry, timeW, rh, 1);
    }
    LIB.hit.within();
    gr.PopLayer();

    // more albums of the artist, always at the bottom edge of the page
    if (!it.moreH) return;
    var my0 = y + h - it.moreH, tile = s(150), gap = s(18), fit = Math.max(1, Math.floor((w - s(48) + gap) / (tile + gap)));
    gr.DrawLine(x + 1, my0 + 0.5, x + w - 1, my0 + 0.5, 1, c.borderSoft);
    my0 += s(10);
    LZ.dot(gr, px + s(4), my0 + s(11), s(3.5), c.green);
    LZ.text(gr, LZ.t('lib.moreFrom', a.artist).toUpperCase(), LZ.F.label, c.muted, px + s(16), my0, w * 0.6, s(22), 0);
    var all = LZ.t('lib.showAll', LZ.num(it.moreTotal || it.more.length + 1)), allW = Math.ceil(LZ.width(all, LZ.F.body)) + s(8), hovAll = LIB.hit.hover === 'pgall';
    LZ.text(gr, all, LZ.F.body, hovAll ? c.greenTx : c.muted, right - allW, my0, allW, s(22), 1);
    LIB.hit.add('pgall', right - allW, my0, allW, s(22), { click: function () { LIB.open('artists', a.artist); } });
    for (i = 0; i < Math.min(fit, it.more.length); i++) {
        var mi = it.more[i], m = LIB.albums[mi], mx0 = px + i * (tile + gap), mty = my0 + s(30), mid = 'pgm' + i, mh = LIB.hit.hover === mid;
        var mimg = LIB.cover(mi, 150);
        if (mimg === undefined || mimg === null) LZ.noArt(gr, mx0, mty, tile, tile);
        else LZ.cover(gr, mimg, mx0, mty, tile, tile);
        if (mh) gr.DrawRectangle(mx0 + 1, mty + 1, tile - 2, tile - 2, s(2), c.green);
        LZ.text(gr, m.album || LZ.t('lib.noAlbum'), LZ.F.nav, mh ? c.greenTx : c.strong, mx0, mty + tile + s(4), tile, s(20), 0);
        LZ.text(gr, m.year, LZ.F.small, c.muted, mx0, mty + tile + s(22), tile, s(18), 0);
        LIB.hit.add(mid, mx0, mty, tile, tile + s(40), { click: (function (k) { return function () { LIB.open('album', '', '', '', k); }; })(m.key) });
    }
};

// ---------------------------------------------------------------- pictures of artists and logos of labels

// A tile of an artist or of a record label shows a picture file named like it: data\artists\<name>.jpg,
// data\labels\<name>.png (also .jpeg, .gif). The file is looked for once; without one the tile shows the
// cover of the newest album. The files are put there by hand or by LIB.Pics below.
LIB.logos = LZ.dict();
LIB.logoKept = [];                  // the ids whose pictures are in memory, oldest first
LIB.LOGO_MAX = 120;
LIB.PIC_EXT = ['.png', '.jpg', '.jpeg', '.gif'];
LIB.keepLogo = function (id, img) {
    LIB.logos[id] = img || null;
    if (!img) return;
    LIB.logoKept.push(id);
    // a long walk through thousands of artists must not keep thousands of photos in memory
    while (LIB.logoKept.length > LIB.LOGO_MAX) {
        var old = LIB.logoKept.shift(), was = LIB.logos[old];
        if (old === id || !was) continue;
        delete LIB.logos[old];
        if (was.Dispose) was.Dispose();
    }
};
LIB.dropLogos = function () {
    for (var i = 0; i < LIB.logoKept.length; i++) {
        var was = LIB.logos[LIB.logoKept[i]];
        if (was && was.Dispose) was.Dispose();
    }
    LIB.logos = LZ.dict();
    LIB.logoKept = [];
};
LIB.picBase = function (kind, name) {
    return LZ.dataDir + (kind === 'artist' ? 'artists' : 'labels') + '\\' + String(name).replace(/[\\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '');
};
LIB.picture = function (kind, ref) {
    var id = kind + '|' + ref.key;
    if (LZ.has(LIB.logos, id)) return LIB.logos[id];
    var base = LIB.picBase(kind, ref.name), img = null;
    for (var i = 0; i < LIB.PIC_EXT.length && !img; i++) if (utils.IsFile(base + LIB.PIC_EXT[i])) img = utils.LoadImage(base + LIB.PIC_EXT[i]);
    LIB.keepLogo(id, img);
    return LIB.logos[id];
};

// Fetching the pictures. Off until it is switched on in the settings (names from the library are sent to
// MusicBrainz, Wikimedia and - with a token - Discogs). For a tile that comes into view without a picture:
//   1. which entity is it? the MusicBrainz ids of the tags say (artist id; for a label the release id, whose
//      release names its labels); without ids MusicBrainz is searched by name and only an exact match counts
//   2. the links of that entity: a picture / logo at Wikimedia Commons, its Wikidata item (image P18, logo
//      P154), its Discogs page
//   3. the picture is saved under the name of the artist / label; a file that is there is never replaced
// One thing at a time and MusicBrainz at most once a second, as it asks. What has no picture is asked
// again after 30 days, what failed after an hour.
// The tiles on screen come first. When none of them waits, the library is gone through in the background
// (LIB.Pics.crawl): an artist, an album without a cover, a label, and so on in turn. With a large library
// that takes many hours; it goes on wherever it stopped (what was asked is written to data\pictures.json).
// Covers (LIB.Pics.cover): only for an album that has none - neither in its files nor as a picture in its
// folder, which foobar2000 is asked about (LIB.Pics.probeTick). The release is named by the MusicBrainz ids
// of the tags, or searched by artist and title (only an exact match counts); the picture comes from the
// Cover Art Archive or, with a token, from Discogs, and is kept in data\covers - the music folders stay
// as they are.
// What can fail, and what follows:
//   - a source (Wikimedia, Discogs) does not give the picture: the next source is tried for the same name;
//     a source that failed twice in a row is left alone for 15 minutes, the others go on
//   - nothing answers at all, or MusicBrainz stays busy: after three names in a row a break of two minutes
LIB.Pics = {
    UA: 'lizard-foobar2000/' + LZ.VERSION + ' ( ' + LZ.REPO + ' )',
    MB: 'https://musicbrainz.org/ws/2/',
    GAP: 1100, AGAIN: 30 * 86400, SOON: 3600, MAXQ: 40, WAIT: 30000, DLWAIT: 45000, OFF: 900, PAUSE: 120,
    file: LZ.dataDir + 'pictures.json',
    known: null, queue: [], job: null, task: 0, then: null, lastMB: 0, guard: 0, unsaved: 0, dl: '', fails: 0, pause: 0, badToken: '',
    host: '', why: '', seen: null, req: null, off: LZ.dict(), bad: LZ.dict(), late: LZ.dict(), xhr: null, noPull: false,
    cur: null, coverQ: [], probeBusy: null, probeTimer: 0, has: null, hasNew: 0, saveTimer: 0, moreTimer: 0
};
// Whose server it is: the pictures and the answers of one source fail together.
LIB.Pics.group = function (host) {
    if (/(^|\.)(coverartarchive|archive)\.org$/i.test(host)) return 'caa';
    return /(^|\.)(wikimedia|wikidata)\.org$/i.test(host) ? 'wikimedia' : (/(^|\.)discogs\.com$/i.test(host) ? 'discogs' : String(host).toLowerCase());
};
// Is there a source that could give a picture of this kind right now?
LIB.Pics.canDo = function (kind) {
    return (!!this.token() && !this.isOff('discogs')) || !this.isOff(kind === 'album' ? 'caa' : 'wikimedia');
};
LIB.Pics.isOff = function (group) { return utils.Now() < (this.off[group] || 0); };
// The tiles on the screen are asked about again when a break is over.
LIB.Pics.wake = function (seconds) {
    var P = this;
    window.SetTimeout(function () {
        window.Repaint();
        P.next();
    }, seconds * 1000 + 500);
};
// Where the fetching stands, for the settings menu of any panel (LZ.picsStatus): a break that is on, a source
// that is left alone for a while. Written only when one of them begins or ends.
LIB.Pics.STATUS = LZ.dataDir + 'pictures-status.json';
LIB.Pics.note = function () {
    var offs = {}, k, now = utils.Now();
    for (k in this.off) if (LZ.has(this.off, k) && this.off[k] > now) offs[k] = this.off[k];
    this.save();
    LZ.writeJSON(this.STATUS, { ts: now, pause: this.pause > now ? this.pause : 0, off: offs });
};
// The settings were changed (switched on again, another token): what failed is tried anew at once.
LIB.Pics.fresh = function () {
    var P = this, k;
    if (P.seen === LZ.cfg.pics) return;
    if (P.seen !== null) {
        P.pause = 0;
        P.fails = 0;
        P.off = LZ.dict();
        P.bad = LZ.dict();
        P.xhrAt = 0;
        P.noPull = false;
        for (k in P.load()) if (LZ.has(P.known, k) && P.known[k].s === 'net') delete P.known[k];
    }
    P.seen = LZ.cfg.pics;
};
// The Discogs token to use: none when Discogs turned the one of the settings down in this session.
LIB.Pics.token = function () {
    var t = this.cfg().discogs || '';
    return t && t !== this.badToken ? t : '';
};
LIB.Pics.cfg = function () { return LZ.cfg.pics || { on: false, discogs: '' }; };
LIB.Pics.load = function () {
    if (!this.known) this.known = LZ.fitting(LZ.readJSON(this.file, null), { s: 's', t: 'n' });
    return this.known;
};
LIB.Pics.save = function () {
    if (this.known && this.unsaved) LZ.writeJSON(this.file, this.known);
    this.unsaved = 0;
};
// A tile without a picture was painted: line it up, unless it was asked lately.
LIB.Pics.want = function (kind, ref) {
    var P = this, i, job = P.eligible(kind, ref);
    if (!job || (P.job && P.job.id === job.id)) return;
    for (i = 0; i < P.queue.length; i++) if (P.queue[i].id === job.id) return;
    P.queue.push(job);
    if (P.queue.length > P.MAXQ) P.queue.shift();
    P.next();
};
// Is it time to ask about this artist / label? Returns what to ask, or null.
LIB.Pics.eligible = function (kind, ref) {
    var P = this, C = P.cfg();
    P.fresh();
    if (!C.on || !ref.name || /^(\?|various artists|various|va|unknown( artist)?)$/i.test(ref.name)) return null;
    var id = kind + '|' + ref.key;
    if (utils.Now() < P.pause || !P.canDo(kind) || !P.due(id)) return null;
    return { id: id, kind: kind, key: ref.key, name: ref.name, albums: ref.albums.slice(-3) };
};
// Not asked yet, or long enough ago (a new Discogs token is a reason to ask again about what had no picture).
LIB.Pics.due = function (id) {
    var k = this.load()[id];
    return !k || utils.Now() - k.t >= (k.s === 'net' ? this.SOON : this.AGAIN) || (k.s === 'none' && !!this.token() && !k.d);
};
LIB.Pics.next = function () {
    var P = this, more;
    if (P.job || !P.cfg().on) return;
    // nothing on screen waits: the library is gone through
    if (!P.queue.length) {
        more = P.crawl();
        if (more === 'more') {
            // (still looking for a name that is due: on in a moment - one such wait at a time)
            if (!P.moreTimer) {
                P.moreTimer = window.SetTimeout(function () {
                    P.moreTimer = 0;
                    P.next();
                }, 250);
            }
            return;
        }
        if (more) {
            more.bg = true;
            P.queue.push(more);
        }
    }
    // (what no source can give right now is asked about when a source is back)
    while (P.queue.length && !P.job) {
        more = P.queue.pop();       // what was seen last is on the screen now
        if (P.canDo(more.kind)) P.job = more;
    }
    if (!P.job) return;
    try {
        if (P.job.kind === 'album') P.cover(P.job);
        else P.identify(P.job);
    } catch (e) {
        P.done('net', 'error: ' + e.message);
    }
};
// One request; the answer comes to `then` as an object (null when the server said no) and the status.
// (Asked the way the Last.fm and ListenBrainz requests of the theme are: with the name of the theme as user agent.)
LIB.Pics.get = function (url, mb, then) {
    this.req = { url: url, mb: mb, then: then, tries: 0 };
    this.send(this.req, 0);
};
LIB.Pics.send = function (req, later) {
    var P = this, wait = Math.max(later, req.mb ? P.lastMB + P.GAP - Date.now() : 0, 0), job = P.job;
    window.SetTimeout(function () {
        if (P.job !== job) return;
        // switched off meanwhile: nothing more is asked, what was begun is dropped (and asked again when it is on)
        if (!P.cfg().on) {
            P.job = null;
            P.then = null;
            P.queue = [];
            return;
        }
        if (req.mb) P.lastMB = Date.now();
        P.then = req.then;
        P.host = (/^https?:\/\/([^\/?]+)/.exec(req.url) || ['', '?'])[1];
        P.task = utils.HTTPRequestAsync(window.ID, 0, req.url, P.UA);
        P.guard = window.SetTimeout(function () { if (P.job === job && P.then === req.then) P.lost(req, 'no answer from ' + P.host + ' within 30 seconds'); }, P.WAIT);
    }, wait);
};
// A request that brought nothing. MusicBrainz is needed for every name: the name is given up (and that counts
// towards the break). Another server is one source of several: the next one is tried.
LIB.Pics.lost = function (req, why) {
    var P = this, job = P.job;
    P.then = null;
    P.task = 0;
    if (req && !req.mb) P.failed(job, why);
    else P.done('net', why, true);
};
LZ.on('http', function (task, ok, text, status) {
    var P = LIB.Pics, then = P.then, obj = null;
    if (!P.job || task !== P.task || !then) return;
    window.ClearTimeout(P.guard);
    P.then = null;
    P.task = 0;
    // no answer at all, trouble at the server, or "slow down" (MusicBrainz says 503 to that): try again later
    var said = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').slice(0, 160);
    // "busy, try again later" (MusicBrainz says so now and then): the same request again, after 4 and after 8 seconds
    if (ok && (status === 503 || status === 429) && P.req && P.req.tries < 2) {
        P.req.tries++;
        P.send(P.req, 4000 * P.req.tries);
        return;
    }
    if (!ok || status >= 500 || status === 429) {
        P.lost(P.req, (ok ? 'status ' + status + ' from ' : 'no answer from ') + P.host + (said ? ': ' + said : ''));
        return;
    }
    if (!(status >= 400)) {
        try { obj = JSON.parse(text); } catch (e) { obj = null; }
        // an answer that is no JSON is no answer
        if (!obj) {
            P.lost(P.req, 'no JSON from ' + P.host + ' (status ' + status + '): ' + said);
            return;
        }
    }
    try {
        then(obj, status || 200);
    } catch (e2) {
        P.done('net', 'error: ' + e2.message);
    }
});
// The first MusicBrainz id in the given tags of the newest albums of the job.
LIB.Pics.tagId = function (job, fields, plain) {
    for (var n = job.albums.length - 1; n >= 0; n--) {
        var a = LIB.albums[job.albums[n]];
        if (!a || (plain && a.mixed)) continue;
        var h = LIB.item(a, 0), v = '';
        for (var i = 0; i < fields.length && !v; i++) v = (String(LZ.tf('[%' + fields[i] + '%]').EvalWithMetadb(h)).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [''])[0];
        h.Dispose();
        if (v) return v.toLowerCase();
    }
    return '';
};
LIB.Pics.identify = function (job) {
    var P = this, id;
    if (job.kind === 'artist') {
        id = P.tagId(job, ['musicbrainz_albumartistid', 'musicbrainz album artist id'], false) || P.tagId(job, ['musicbrainz_artistid', 'musicbrainz artist id'], true);
        if (id) P.links(job, id);
        else P.search(job);
        return;
    }
    // a label: the release of one of its albums names its labels
    id = P.tagId(job, ['musicbrainz_albumid', 'musicbrainz album id'], false);
    if (!id) {
        P.search(job);
        return;
    }
    P.get(P.MB + 'release/' + id + '?inc=labels&fmt=json', true, function (o) {
        var list = (o && o['label-info']) || [], hit = '', only = '';
        for (var i = 0; i < list.length; i++) {
            if (!list[i].label || !list[i].label.id) continue;
            only = only ? '-' : list[i].label.id;
            if (LZ.lower(list[i].label.name || '') === job.key) hit = list[i].label.id;
        }
        if (hit || (only && only !== '-')) P.links(job, hit || only);
        else P.search(job);
    });
};
LIB.Pics.search = function (job) {
    var P = this, what = job.kind === 'artist' ? 'artist' : 'label';
    var q = encodeURIComponent(what + ':"' + job.name.replace(/([+\-&|!(){}\[\]^"~*?:\\\/])/g, '\\$1') + '"');
    P.get(P.MB + what + '?query=' + q + '&limit=5&fmt=json', true, function (o) {
        if (!o) {               // (the query was turned down: nothing to find)
            P.done('none');
            return;
        }
        var list = o[what + 's'] || [], id = '';
        // only a result with the same name and a full score: a wrong picture is worse than none
        for (var i = 0; i < list.length && !id; i++) if (parseInt(list[i].score, 10) >= 95 && LZ.lower(list[i].name || '') === job.key) id = list[i].id;
        if (id) P.links(job, id);
        else P.done('none');
    });
};
LIB.Pics.links = function (job, mbid) {
    var P = this, what = job.kind === 'artist' ? 'artist' : 'label';
    P.get(P.MB + what + '/' + mbid + '?inc=url-rels&fmt=json', true, function (o) {
        if (!o) {               // (MusicBrainz does not know this id any more)
            P.done('none');
            return;
        }
        var rels = o.relations || [], m;
        job.commons = '';
        job.wikidata = '';
        job.discogs = '';
        for (var i = 0; i < rels.length; i++) {
            var url = rels[i].url && rels[i].url.resource ? String(rels[i].url.resource) : '', type = rels[i].type;
            if ((type === 'image' || type === 'logo') && !job.commons && (m = /commons\.wikimedia\.org\/wiki\/(?:File|Image):(.+)$/i.exec(url))) {
                try { job.commons = decodeURIComponent(m[1]); } catch (e) { job.commons = m[1]; }
            } else if (type === 'wikidata' && (m = /(Q\d+)\s*$/.exec(url))) job.wikidata = m[1];
            else if (type === 'discogs' && (m = /discogs\.com\/(?:[a-z]{2}\/)?(artist|label)\/(\d+)/i.exec(url))) job.discogs = m[2];
        }
        job.hasDiscogs = !!job.discogs;
        P.source(job);
    });
};
// The sources in turn: a file at Commons named by MusicBrainz, the Wikidata item, Discogs.
LIB.Pics.source = function (job) {
    var P = this, token = P.token();
    if (job.kind === 'album') {
        P.coverSource(job);
        return;
    }
    // (a source that is left alone for now is not asked; the name is then tried again in an hour)
    if ((job.commons || job.wikidata) && P.isOff('wikimedia')) {
        job.commons = '';
        job.wikidata = '';
        job.left = Math.max(job.left || 0, P.off.wikimedia);
    }
    if (job.discogs && token && P.isOff('discogs')) {
        job.discogs = '';
        job.left = Math.max(job.left || 0, P.off.discogs);
    }
    if (job.commons) {
        var file = job.commons;
        job.commons = '';
        P.get('https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=url&iiurlwidth=330&format=json&titles=' + encodeURIComponent('File:' + file), false, function (o) {
            var pages = (o && o.query && o.query.pages) || {}, url = '', k;
            for (k in pages) if (pages.hasOwnProperty(k) && pages[k].imageinfo && pages[k].imageinfo[0]) url = pages[k].imageinfo[0].thumburl || pages[k].imageinfo[0].url || '';
            if (url) P.fetch(job, url);
            else P.source(job);
        });
    } else if (job.wikidata) {
        var q = job.wikidata, prop = job.kind === 'artist' ? 'P18' : 'P154';
        job.wikidata = '';
        P.get('https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&entity=' + q + '&property=' + prop, false, function (o) {
            var cl = (o && o.claims && o.claims[prop]) || [], name = '';
            for (var i = 0; i < cl.length && !name; i++) {
                var dv = cl[i].mainsnak && cl[i].mainsnak.datavalue;
                if (dv && typeof dv.value === 'string') name = dv.value;
            }
            job.commons = name;
            P.source(job);
        });
    } else if (job.discogs && token) {
        var did = job.discogs;
        job.discogs = '';
        P.get('https://api.discogs.com/' + (job.kind === 'artist' ? 'artists/' : 'labels/') + did + '?token=' + encodeURIComponent(token), false, function (o, status) {
            if (status === 401 || status === 403) {
                // Discogs does not take the token: said once, and Discogs is left alone until the token changes
                P.badToken = token;
                utils.ShowPopupMessage(LZ.t('pics.badToken'), 'lizard');
            } else job.asked = true;
            var im = (o && o.images) || [], url = '';
            for (var i = 0; i < im.length; i++) {
                var u = im[i].uri || im[i].resource_url;
                if (u && (!url || im[i].type === 'primary')) url = u;
            }
            if (url) P.fetch(job, url);
            else P.source(job);
        });
    } else {
        P.end(job);
    }
};
// No source is left.
LIB.Pics.end = function (job) {
    if (job.err) this.done('net', job.err);
    else if (job.left) this.done('net', 'a source that failed before was left out for now', false, true);
    else this.done('none', job.soft || '');
};
// A source did not give the picture. hard: the server refused or did not answer (twice in a row: it is left
// alone for 15 minutes); not hard: it simply has nothing usable for this name. The next source is tried.
LIB.Pics.failed = function (job, why, soft) {
    var P = this, g = P.group(P.host);
    if (!job || P.job !== job) return;
    window.ClearTimeout(P.guard);
    if (P.xhr) {
        try { P.xhr.abort(); } catch (e) { LZ.oops(e, 'library#4'); }
        P.xhr = null;
    }
    P.dl = '';
    console.log('lizard pictures: ' + job.name + ' - ' + why);
    if (soft) {
        if (!job.soft) job.soft = why;
    } else {
        if (!job.err) job.err = why;
        P.bad[g] = (P.bad[g] || 0) + 1;
        if (P.bad[g] >= 2) {
            P.bad[g] = 0;
            P.off[g] = utils.Now() + P.OFF;
            console.log('lizard pictures: ' + g + ' failed twice in a row and is left alone for 15 minutes');
            P.note();
            P.wake(P.OFF);
        }
    }
    try {
        P.source(job);
    } catch (e2) {
        P.done('net', 'error: ' + e2.message);
    }
};
// Wikimedia gives its pictures only to who says who asks, and utils.DownloadFileAsync cannot say it. Such a
// download is made with the request object of Windows, under the same name as the other requests: it is
// asked five times a second whether it is done, and the bytes are written with ADODB.Stream.
// Says false when Windows has no such object (the download is then made the usual way).
// Windows has several such objects (the first one does not know the proxy of the system, the others do):
// one that cannot be made or gets no answer at all is not used again, the next one takes over.
LIB.Pics.XHR = ['MSXML2.ServerXMLHTTP.6.0', 'MSXML2.XMLHTTP.6.0', 'Microsoft.XMLHTTP'];
LIB.Pics.xhrAt = 0;
LIB.Pics.pull = function (job, url, path) {
    var P = this, x = null, at = P.xhrAt;
    for (; P.xhrAt < P.XHR.length && !x; ) {
        try {
            at = P.xhrAt;
            x = new ActiveXObject(P.XHR[at]);
            x.open('GET', url, true);
            x.setRequestHeader('User-Agent', P.UA);
            x.send();
        } catch (e) {
            x = null;
            P.xhrAt++;
        }
    }
    if (!x) return false;
    P.xhr = x;
    var ask = function () {
        if (P.job !== job || P.xhr !== x) return;
        var state = 4, status = 0, said = '';
        try { state = x.readyState; } catch (e1) { state = 4; }
        if (state !== 4) {
            window.SetTimeout(ask, 200);
            return;
        }
        P.xhr = null;
        try { status = x.status; } catch (e2) { status = 0; }
        if (!status && P.xhrAt === at && at + 1 < P.XHR.length) {
            P.xhrAt++;
            if (P.pull(job, url, path)) return;
        }
        if (status !== 200) {
            try { said = String(x.responseText).replace(/\s+/g, ' ').slice(0, 160); } catch (e3) { said = ''; }
            // (404: the file is gone - nothing wrong with the server)
            P.arrived(path, false, (status ? 'status ' + status : 'no answer') + (said ? ': ' + said : ''), status === 404 || status === 410);
            return;
        }
        try {
            var st = new ActiveXObject('ADODB.Stream');
            st.Type = 1;
            st.Open();
            st.Write(x.responseBody);
            st.SaveToFile(path, 2);
            st.Close();
        } catch (e4) {
            // (this way of downloading does not work here: the usual one is used from now on, also for this picture)
            console.log('lizard pictures: ' + job.name + ' - the picture could not be written (' + e4.message + '), the download of JScript Panel 3 is used instead');
            P.noPull = true;
            window.ClearTimeout(P.guard);
            if (utils.IsFile(path)) utils.RemovePath(path);
            P.fetch(job, url);
            return;
        }
        P.arrived(path, true, '');
    };
    window.SetTimeout(ask, 200);
    return true;
};
LIB.Pics.fetch = function (job, url) {
    // (the address comes out of the answer of a server: nothing but https is fetched)
    if (!/^https:\/\/[^\/\s]+\//i.test(String(url))) {
        this.failed(job, 'an address that is not https: ' + String(url).slice(0, 80));
        return;
    }
    var P = this, ext = (/\.(png|jpe?g|gif)(?:[?#].*)?$/i.exec(url) || ['', 'jpg'])[1].toLowerCase(), base = LIB.picBase(job.kind, job.name);
    // (a cover is kept under one name, whatever the picture is)
    if (job.kind === 'album') {
        base = job.base;
        ext = 'jpg';
    }
    // a picture that is there already (put there by hand meanwhile) stays
    for (var i = 0; i < LIB.PIC_EXT.length; i++) {
        if (utils.IsFile(base + LIB.PIC_EXT[i])) {
            P.done('ok');
            return;
        }
    }
    utils.CreateFolder(base.replace(/[^\\]*$/, ''));
    if (!P.cfg().on) {
        P.job = null;
        P.queue = [];
        return;
    }
    var path = P.dl = base + '.' + ext, own = false;
    P.host = (/^https?:\/\/([^\/?]+)/.exec(url) || ['', '?'])[1];
    if (P.group(P.host) === 'wikimedia' && !P.noPull) own = P.pull(job, url, path);
    if (!own) {
        // (the function is simply called: asking a host object whether it has a method says "no" also when it has)
        try {
            utils.DownloadFileAsync(window.ID, url, path);
        } catch (e) {
            P.done('net', 'utils.DownloadFileAsync did not work (' + e.message + '): a newer JScript Panel 3 may be needed');
            return;
        }
    }
    P.guard = window.SetTimeout(function () {
        if (P.job !== job || P.dl !== path) return;
        // (the file may be there although nobody said so)
        if (utils.IsFile(path)) {
            P.arrived(path, true, '');
            return;
        }
        // (a download of utils.DownloadFileAsync cannot be called off: when it ends after all, the picture is taken)
        if (!own) P.late[path] = job;
        P.failed(job, 'the download from ' + P.host + ' did not end within 45 seconds');
    }, P.DLWAIT);
};
// A download has ended (said by JScript Panel 3 or by the request object).
LIB.Pics.arrived = function (path, success, error_text, soft) {
    var P = this, job = P.job, img, id;
    if (!job || !P.dl || path !== P.dl) {
        P.afterAll(path, success);
        return;
    }
    window.ClearTimeout(P.guard);
    if (!success || !utils.IsFile(path)) {
        P.failed(job, 'the download from ' + P.host + ' failed' + (error_text ? ': ' + String(error_text).slice(0, 200) : ''), soft);
        return;
    }
    // what came must be a picture (not the page of an error): otherwise it is thrown away
    img = utils.LoadImage(path);
    id = job.id;
    if (!img) {
        utils.RemovePath(path);
        P.failed(job, 'what ' + P.host + ' sent is no picture', true);
        return;
    }
    P.bad[P.group(P.host)] = 0;
    P.done('ok');
    if (job.kind === 'album') img.Dispose();
    else LIB.keepLogo(id, img);
};
// A download that had been given up ended after all: its picture is taken, unless another one came meanwhile.
LIB.Pics.afterAll = function (path, success) {
    var P = this, was = P.late[path], id = was ? was.id : '', base = String(path).replace(/\.[^.\\]*$/, ''), i, img;
    if (!was) return;
    delete P.late[path];
    if (!success || !utils.IsFile(path)) return;
    for (i = 0; i < LIB.PIC_EXT.length; i++) {
        if (base + LIB.PIC_EXT[i] !== path && utils.IsFile(base + LIB.PIC_EXT[i])) {
            utils.RemovePath(path);
            return;
        }
    }
    img = utils.LoadImage(path);
    if (!img) {
        utils.RemovePath(path);
        return;
    }
    P.load()[id] = { s: 'ok', t: utils.Now() };
    P.unsaved++;
    P.save();
    if (was.kind === 'album') {
        img.Dispose();
        P.coverCame(was);
    } else {
        LIB.keepLogo(id, img);
    }
    window.Repaint();
};
// state: 'ok', 'none' (no picture: asked again in a month) or 'net' (it did not work: asked again in an hour).
// why: what went wrong, for the console of foobar2000 and for pictures.json - that is how a failure is found.
// conn: nothing answered or MusicBrainz stayed busy (counts towards the break). quiet: not for the console.
LIB.Pics.done = function (state, why, conn, quiet) {
    var P = this, job = P.job;
    if (!job) return;
    window.ClearTimeout(P.guard);
    if (P.xhr) {
        try { P.xhr.abort(); } catch (e) { LZ.oops(e, 'library#5'); }
        P.xhr = null;
    }
    P.job = null;
    P.then = null;
    P.task = 0;
    P.dl = '';
    P.load()[job.id] = { s: state, t: utils.Now() };
    if (why) {
        P.known[job.id].e = why;
        // (what a source said was put on the console when it said it)
        if (!quiet && why !== job.err && why !== job.soft) console.log('lizard pictures: ' + job.name + ' - ' + why);
    }
    // (a source was left out: the name is asked about again as soon as that source is back, not in an hour)
    if (state === 'net' && job.left && !job.err) P.known[job.id].t = job.left - P.SOON;
    // ("d": Discogs was asked too, or has no page for it - a token that comes later changes nothing)
    if (state === 'none' && (job.asked || !job.hasDiscogs)) P.known[job.id].d = 1;
    P.unsaved++;
    if (state === 'ok') {
        if (job.kind === 'album') P.coverCame(job);
        else delete LIB.logos[job.id];
        window.Repaint();
    }
    // a connection that does not work is not tried for every tile on the screen: after three such failures in
    // a row nothing is asked for two minutes. Any other failure is the trouble of one name: the others go on.
    if (state === 'net' && conn && ++P.fails >= 3) {
        P.fails = 0;
        P.queue = [];
        P.pause = utils.Now() + P.PAUSE;
        console.log('lizard pictures: three failures in a row, the next try in two minutes');
        P.note();
        P.wake(P.PAUSE);
    } else {
        if (!(state === 'net' && conn)) P.fails = 0;
        // (in the background there is no hurry: a second between two names, whichever servers they go to)
        window.SetTimeout(function () { P.next(); }, state === 'net' ? 1500 : (job.bg ? 1000 : 50));
    }
    // (a failure is written down at once: the file is where one looks for the reason; the rest a little later,
    // so the file - which names the whole library in the end - is not written after every name)
    if (state === 'net' && why && !quiet) P.save();
    else if (!P.saveTimer) {
        P.saveTimer = window.SetTimeout(function () {
            P.saveTimer = 0;
            P.save();
        }, 20000);
    }
};

// ---------------------------------------------------------------- the whole library, in the background

// What to ask about next when no tile waits: a job, 'more' (still looking: ask again in a moment) or null.
LIB.Pics.cursor = function () {
    var P = this;
    if (!P.cur || P.cur.gen !== LIB.gen) {
        P.cur = { gen: LIB.gen, artist: 0, label: 0, album: 0, turn: 0, endartist: 0, endlabel: 0, endalbum: 0 };
        P.coverQ = [];
    }
    return P.cur;
};
LIB.Pics.crawl = function () {
    var P = this, C = P.cfg(), kinds = ['artist', 'album', 'label'], more = false, n, kind, job;
    if (!C.on || C.bg === false || !LIB.ready || utils.Now() < P.pause) return null;
    var cur = P.cursor();
    for (n = 0; n < kinds.length; n++) {
        kind = kinds[(cur.turn + n) % kinds.length];
        if (!P.canDo(kind)) continue;
        job = kind === 'album' ? P.nextCover() : P.nextName(kind);
        if (job === 'more') more = true;
        else if (job) {
            cur.turn = (cur.turn + n + 1) % kinds.length;
            return job;
        }
    }
    return more ? 'more' : null;
};
// A list was gone through to its end: once more a quarter of an hour later (what failed is due after an hour).
LIB.Pics.again = function (kind, length) {
    var cur = this.cur, now = utils.Now();
    if (cur[kind] < length) return true;
    if (!cur['end' + kind]) cur['end' + kind] = now;
    if (now - cur['end' + kind] < 900) return false;
    cur['end' + kind] = 0;
    cur[kind] = 0;
    return length > 0;
};
// The next artist / label without a picture that is due. Only so many names are looked at in one go.
LIB.Pics.nextName = function (kind) {
    var P = this, cur = P.cur, list = kind === 'artist' ? LIB.artists : LIB.labels, n = 0, i, ref, job, base, there;
    if (!P.again(kind, list.length)) return null;
    while (cur[kind] < list.length && n++ < 150) {
        ref = list[cur[kind]++];
        job = P.eligible(kind, ref);
        if (!job) continue;
        // a picture that is there (put there by hand, or fetched before the notes were lost) is noted and left
        base = LIB.picBase(kind, ref.name);
        there = false;
        for (i = 0; i < LIB.PIC_EXT.length && !there; i++) there = utils.IsFile(base + LIB.PIC_EXT[i]);
        if (there) {
            P.known[job.id] = { s: 'ok', t: utils.Now() };
            P.unsaved++;
            continue;
        }
        return job;
    }
    return cur[kind] < list.length ? 'more' : null;
};

// ---------------------------------------------------------------- covers for albums that have none

// The name of an album for its fetched cover (the same as LZ.Art.coverId works out from a track).
LIB.Pics.coverId = function (a) {
    return LZ.hash(LZ.lower(a.key.split('\n')[0] + '|' + a.album));
};
// Albums that are known to have a cover of their own: { name: day it was seen } (data\covers.json).
LIB.Pics.hasSet = function () {
    if (!this.has) this.has = LZ.fitting(LZ.readJSON(LZ.dataDir + 'covers.json', null), 'n');
    return this.has;
};
LIB.Pics.saveHas = function () {
    if (this.has && this.hasNew) LZ.writeJSON(LZ.dataDir + 'covers.json', this.has);
    this.hasNew = 0;
};
// One album at a time, foobar2000 is asked whether it has a cover. Those without one wait in coverQ.
LIB.Pics.probeTick = function () {
    var P = this, C = P.cfg(), today = Math.floor(utils.Now() / 86400), n = 0;
    if (!C.on || C.bg === false || !LIB.ready || P.probeBusy || P.coverQ.length >= 10 || !P.canDo('album') || utils.Now() < P.pause) return;
    var cur = P.cursor(), has = P.hasSet();
    if (!P.again('album', LIB.albums.length)) {
        P.saveHas();
        return;
    }
    while (cur.album < LIB.albums.length && n++ < 400) {
        var ai = cur.album++, a = LIB.albums[ai];
        if (!a.album || a.album === '?' || !a.artist || a.artist === '?') continue;
        var h = P.coverId(a);
        if ((has[h] && today - has[h] < 30) || !P.due('album|' + h)) continue;
        var handle = LIB.item(a, 0), asked = LZ.Art.probe(handle, (function (ai2, h2, gen) {
            return function (yes) { P.probed(ai2, h2, gen, yes); };
        })(ai, h, cur.gen));
        if (asked === false) {              // (its picture is being read: the next round will ask)
            handle.Dispose();
            continue;
        }
        P.probeBusy = { album: asked, handle: handle, timer: window.SetTimeout(function () {
            // no answer for a whole minute: the album is left for the next round
            LZ.Art.unprobe(asked);
            P.probeEnd();
        }, 60000) };
        return;
    }
};
LIB.Pics.probed = function (ai, h, gen, yes) {
    var P = this, a = LIB.albums[ai];
    P.probeEnd();
    if (!P.cur || P.cur.gen !== gen || !a) return;
    if (yes) {
        P.hasSet()[h] = Math.floor(utils.Now() / 86400);
        if (++P.hasNew >= 300) P.saveHas();
        return;
    }
    P.coverQ.push({ ai: ai, key: a.key, h: h });
    P.next();
};
LIB.Pics.probeEnd = function () {
    var b = this.probeBusy;
    this.probeBusy = null;
    if (!b) return;
    window.ClearTimeout(b.timer);
    b.handle.Dispose();
};
// The next album without a cover, as something to ask about.
LIB.Pics.nextCover = function () {
    var P = this, q, a, handle, ids, i, arts = [], seen = LZ.dict();
    while (P.coverQ.length) {
        q = P.coverQ.shift();
        a = LIB.albums[q.ai];
        if (!a || a.key !== q.key || !P.due('album|' + q.h)) continue;
        handle = LIB.item(a, 0);
        ids = String(LZ.tf('[%musicbrainz_albumid%]|[$meta(musicbrainz album id)]\t[%musicbrainz_releasegroupid%]|[$meta(musicbrainz release group id)]').EvalWithMetadb(handle)).split('\t');
        var uuid = function (t) { return ((t || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [''])[0].toLowerCase(); };
        var file = LZ.Art.coverFile(handle);
        handle.Dispose();
        // (the folders of its discs: each has a "no picture" note of its own in the art cache)
        for (i = 0; i < (a.discs ? a.discs.length : 1); i++) {
            handle = LIB.item(a, a.discs ? a.discs[i].from : 0);
            var art = LZ.hash(LZ.Art.album(handle));
            handle.Dispose();
            if (!seen[art]) arts.push(art);
            seen[art] = true;
        }
        return { id: 'album|' + q.h, kind: 'album', key: a.key, name: a.artist + ' - ' + a.album, album: a.album, artist: a.various ? 'Various Artists' : a.artist, various: !!a.various,
            base: file.replace(/\.jpg$/, ''), arts: arts, rel: uuid(ids[0]), rg: uuid(ids[1]), hasDiscogs: true };
    }
    return null;
};
// The steps for one album: the release and the release group the tags name, else a search; Discogs last.
LIB.Pics.cover = function (job) {
    var P = this;
    if (utils.IsFile(job.base + '.jpg')) {
        P.done('ok');
        return;
    }
    utils.CreateFolder(LZ.dataDir + 'covers');
    job.steps = [];
    if (job.rel) job.steps.push(['caa', 'release/' + job.rel]);
    if (job.rg) job.steps.push(['caa', 'release-group/' + job.rg]);
    if (!job.rel && !job.rg) job.steps.push(['search']);
    job.steps.push(['discogs']);
    P.coverSource(job);
};
LIB.Pics.coverSource = function (job) {
    var P = this, step, token = P.token();
    while ((step = job.steps.shift())) {
        if (step[0] === 'discogs') {
            if (!token) continue;
            if (P.isOff('discogs')) {
                job.left = Math.max(job.left || 0, P.off.discogs);
                continue;
            }
            P.coverDiscogs(job, token);
            return;
        }
        // (the search only leads to the Cover Art Archive)
        if (P.isOff('caa')) {
            job.left = Math.max(job.left || 0, P.off.caa);
            continue;
        }
        if (step[0] === 'search') P.coverSearch(job);
        else P.caa(job, step[1]);
        return;
    }
    P.end(job);
};
// What the Cover Art Archive has for a release or a release group: the front picture, 500 pixels wide.
LIB.Pics.caa = function (job, what) {
    var P = this;
    P.get('https://coverartarchive.org/' + what, false, function (o) {
        var list = (o && o.images) || [], url = '', i, t;
        for (i = 0; i < list.length && !url; i++) {
            if (!list[i].front) continue;
            t = list[i].thumbnails || {};
            url = t['500'] || t.large || list[i].image || '';
        }
        if (url) P.fetch(job, String(url).replace(/^http:/i, 'https:'));
        else P.coverSource(job);
    });
};
LIB.Pics.lucene = function (text) {
    return String(text).replace(/([+\-&|!(){}\[\]^"~*?:\\\/])/g, '\\$1');
};
// No ids in the tags: MusicBrainz is searched by title and artist. Only a release group with the same
// title, the same artist and a full score counts - a wrong cover is worse than none.
LIB.Pics.coverSearch = function (job) {
    var P = this, q = 'releasegroup:"' + P.lucene(job.album) + '" AND artist:"' + P.lucene(job.artist) + '"';
    P.get(P.MB + 'release-group?query=' + encodeURIComponent(q) + '&limit=5&fmt=json', true, function (o) {
        var list = (o && o['release-groups']) || [], id = '', want = LZ.lower(job.album), who = LZ.lower(job.artist), i, j;
        for (i = 0; i < list.length && !id; i++) {
            if (parseInt(list[i].score, 10) < 95 || LZ.lower(list[i].title || '') !== want) continue;
            var credit = list[i]['artist-credit'] || [], all = '', hit = false;
            for (j = 0; j < credit.length; j++) {
                var nm = credit[j].name || (credit[j].artist && credit[j].artist.name) || '';
                all += nm + (credit[j].joinphrase || '');
                if (LZ.lower(nm) === who) hit = true;
            }
            if (hit || LZ.lower(all) === who) id = list[i].id;
        }
        if (id) job.steps.unshift(['caa', 'release-group/' + id]);
        P.coverSource(job);
    });
};
// Discogs: its search by title and artist; a result counts when it carries both.
LIB.Pics.coverDiscogs = function (job, token) {
    var P = this, url = 'https://api.discogs.com/database/search?type=release&per_page=5&release_title=' + encodeURIComponent(job.album);
    if (!job.various) url += '&artist=' + encodeURIComponent(job.artist);
    P.get(url + '&token=' + encodeURIComponent(token), false, function (o, status) {
        if (status === 401 || status === 403) {
            P.badToken = token;
            utils.ShowPopupMessage(LZ.t('pics.badToken'), 'lizard');
        } else job.asked = true;
        var list = (o && o.results) || [], pic = '', want = LZ.lower(job.album), who = LZ.lower(job.artist), i;
        for (i = 0; i < list.length && !pic; i++) {
            // "Artist - Title", the artist sometimes with a number: "Artist (2) - Title"
            var t = LZ.lower(list[i].title || ''), at = t.lastIndexOf(' - ' + want), img = list[i].cover_image || '';
            if (at < 0 || at + 3 + want.length !== t.length || !img || /spacer\.gif/i.test(img)) continue;
            // (a compilation is "Various" at Discogs: a title alone would match any record of that name)
            var by = t.slice(0, at).replace(/ \(\d+\)$/, '');
            if (job.various ? /^various/.test(by) : by === who) pic = img;
        }
        if (pic) P.fetch(job, pic);
        else P.coverSource(job);
    });
};
// A cover was saved: the notes "this album has no picture" go, here and in the other panels.
LIB.Pics.coverCame = function (job) {
    var none = LZ.Art.noneSet(), i;
    for (i = 0; i < job.arts.length; i++) delete none[job.arts[i]];
    utils.CreateFolder(LZ.Art.dir);
    LZ.writeJSON(LZ.Art.dir + 'none.json', none);
    LZ.Art.forget();
    LZ.notify('covers');
    LZ.emit('art');
    window.Repaint();
};
// Every quarter of a minute: is there something to do in the background?
LIB.Pics.beat = function () {
    var P = this, C = P.cfg(), on = C.on && C.bg !== false;
    if (on && !P.probeTimer) P.probeTimer = window.SetInterval(function () { P.probeTick(); }, 300);
    if (!on && P.probeTimer) {
        window.ClearInterval(P.probeTimer);
        P.probeTimer = 0;
    }
    if (on && !P.job) P.next();
};
window.SetInterval(function () { LIB.Pics.beat(); }, 15000);
window.SetTimeout(function () { LIB.Pics.beat(); }, 4000);
function on_download_file_done(path, success, error_text) {
    LIB.Pics.arrived(path, success, error_text);
}
LZ.on('unload', function () {
    LIB.Pics.save();
    LIB.Pics.saveHas();
});

LIB.paintTile = function (gr, it, x, y, w) {
    var c = LZ.c, s = LZ.s, ref = it.ref;
    var tw = Math.floor((w - it.gap * (it.cols - 1)) / it.cols), tx = x + it.col * (tw + it.gap), id = it.type + ref.key;
    var hov = LIB.hit.hover === id, top = Math.max(y, LIB.viewTop), bottom = Math.min(y + it.h, LIB.viewBottom);
    if (bottom > top) LIB.hit.add(id, tx, top, tw, bottom - top, { click: function () {
        if (it.type === 'artist') LIB.open('artists', ref.name);
        else if (it.type === 'imprint') LIB.open('labels', '', '', '', '', ref.name);
        else if (it.type === 'genre') LIB.open('genres', '', ref.name);
        else LIB.open('releases', '', '', ref.key);
    } });

    if (it.type === 'artist' || it.type === 'imprint') {
        // round portrait cut from the cover of the newest album of the artist (or of the record label)
        var d = s(112), r = d / 2, ix = tx + Math.round((tw - d) / 2), iy = y + s(28), ccx = ix + r, ccy = iy + r;
        var kind = it.type === 'imprint' ? 'label' : 'artist', pic = LIB.picture(kind, ref), logo = kind === 'label' ? pic : null;
        if (!pic) LIB.Pics.want(kind, ref);
        // (a photo of an artist fills the disc; its upper part is kept, where the faces are)
        var img = logo ? null : (pic || LIB.cover(ref.albums[ref.albums.length - 1], 112)), high = pic && !logo ? 0.25 : 0.5;
        if (logo) {
            // a logo is shown whole, on a white disc (most logos are drawn for a light ground)
            var lm = Math.max(logo.Width, logo.Height, 1), side = d * 0.66, lw = logo.Width * side / lm, lh = logo.Height * side / lm;
            gr.FillEllipse(ccx, ccy, r, r, c.white);
            gr.DrawImage(logo, ccx - lw / 2, ccy - lh / 2, lw, lh, 0, 0, logo.Width, logo.Height);
        } else if (img) {
            var iw = img.Width, ih = img.Height, m = Math.min(iw, ih);
            gr.DrawImage(img, ix, iy, d, d, (iw - m) / 2, (ih - m) * high, m, m);
            // the corners of the square picture are covered by a ring in the background colour
            var ring = r * 0.42 + s(2);
            gr.DrawEllipse(ccx, ccy, r + ring / 2, r + ring / 2, ring, c.inset);
        } else {
            gr.FillEllipse(ccx, ccy, r, r, c.header);
            LZ.text(gr, ref.name.charAt(0).toUpperCase(), LZ.font(30, 600), c.muted, ix, iy, d, d, 2);
        }
        gr.DrawEllipse(ccx, ccy, r - 1, r - 1, s(2), hov ? c.green : c.border);
        LZ.text(gr, ref.name, LZ.F.strong, hov ? c.greenTx : c.strong, tx + s(6), iy + d + s(8), tw - s(12), s(20), 2);
        LZ.text(gr, LZ.tn('lib.albumCount', ref.albums.length), LZ.F.small, c.muted, tx + s(6), iy + d + s(28), tw - s(12), s(18), 2);
        return;
    }

    LZ.rrect(gr, tx, y, tw, it.h, s(8), hov ? c.hover : c.panel, hov ? c.greenBd : c.border);
    if (it.type === 'type') {
        // wide row: picture, name and number, share of the library as a bar, total time
        var look = LIB.TYPE_LOOK[ref.key] || ['muted', 'tag'], col = c[look[0]] || c.muted;
        var bs = s(48), bx = tx + s(16), by = y + (it.h - bs) / 2;
        LZ.rrect(gr, bx, by, bs, bs, s(11), LZ.mix(c.panel, col, 0.14), LZ.mix(c.panel, col, 0.7));
        LIB.typeIcon(gr, look[1], bx, by, bs, col);
        var lx = bx + bs + s(16), lw2 = tx + tw - s(18) - lx, count = LZ.num(ref.albums.length);
        var cw = Math.ceil(LZ.width(count, LZ.F.mono)) + s(4);
        LZ.text(gr, ref.name, LZ.font(13.5, 600), c.strong, lx, y + s(9), lw2 - cw, s(20), 0);
        LZ.text(gr, count, LZ.F.mono, c.strong, lx + lw2 - cw, y + s(9), cw, s(20), 1);
        LZ.rrect(gr, lx, y + s(35), lw2, s(6), s(3), c.track, null);
        // the bar is the share of all albums (the same number as the percentage next to it)
        var fw = Math.max(s(6), Math.round(lw2 * ref.albums.length / Math.max(1, it.sum)));
        LZ.rrect(gr, lx, y + s(35), fw, s(6), s(3), col, null);
        var share = ref.albums.length * 100 / it.sum;
        LZ.text(gr, LIB.length(ref.secs), LZ.F.small, c.muted, lx, y + s(47), lw2 * 0.6, s(18), 0);
        LZ.text(gr, LZ.t('lib.share', share < 1 ? '<1' : Math.round(share)), LZ.F.small, c.muted, lx + lw2 * 0.4, y + s(47), lw2 * 0.6, s(18), 1);
        return;
    }
    var dd = s(34), dx = tx + s(12), dy = y + (it.h - dd) / 2;
    LZ.rrect(gr, dx, dy, dd, dd, dd / 2, c.header, c.border);
    LZ.icon(gr, LZ.I.tag, 10, c.green, dx, dy, dd, dd);
    LZ.text(gr, ref.name, LZ.F.strong, c.strong, dx + dd + s(12), y + s(9), tw - dd - s(40), s(20), 0);
    LZ.text(gr, LZ.tn('lib.albumCount', ref.albums.length) + '  \u00B7  ' + LZ.tn('lib.trackCount', ref.tracks), LZ.F.small, c.muted,
        dx + dd + s(12), y + s(30), tw - dd - s(40), s(18), 0);
};

LIB.paint = function (gr) {
    var c = LZ.c, s = LZ.s, w = LIB.w, h = LIB.h, pad = s(6), st = LIB.state(), i;
    LIB.hit.reset();
    gr.Clear(c.bg);
    var x0 = pad, y0 = pad, cw = w - pad * 2, ch = h - pad * 2;
    LZ.rrect(gr, x0, y0, cw, ch, s(8), c.inset, c.border);
    var typeName = '';
    for (i = 0; i < LIB.TYPES.length; i++) if (LIB.TYPES[i][0] === st.type) typeName = LIB.TYPES[i][1];
    var viewName = LZ.t(st.view === 'playing' ? 'nav.nowPlaying' : (st.view === 'album' ? 'nav.albums' : (st.view === 'plist' ? 'nav.playlists' : 'nav.' + st.view)));
    var pageIdx = st.view === 'album' ? LIB.pageAlbum(st) : -1;
    var what = st.artist || st.genre || st.label || typeName || (pageIdx >= 0 ? LIB.albums[pageIdx].album || LZ.t('lib.noAlbum') : '');
    if (st.view === 'plist') what = LIB.PL ? LIB.PL.name : (plman.FindByGUID(st.playlist) >= 0 ? plman.GetPlaylistName(plman.FindByGUID(st.playlist)) : '');
    var drilled = !!what;
    var title = viewName;
    var hh = LZ.cardHeader(gr, x0, y0, cw, drilled ? '' : title);
    if (drilled) {
        // back to the list of artists / genres
        var bw = Math.ceil(LZ.width(viewName.toUpperCase(), LZ.F.label)) + s(40), hovBack = LIB.hit.hover === 'back';
        LZ.rrect(gr, x0 + s(30), y0 + s(6), bw, hh - s(12), s(7), hovBack ? c.hover : c.raise, c.border);
        LZ.icon(gr, LZ.I.back, 8, c.muted, x0 + s(32), y0 + s(6), s(20), hh - s(12));
        LZ.text(gr, viewName.toUpperCase(), LZ.F.label, c.muted, x0 + s(52), y0 + s(6), bw - s(24), hh - s(12), 0);
        LZ.text(gr, what, LZ.F.strong, c.strong, x0 + s(40) + bw, y0, cw * 0.5, hh, 0);
        LIB.hit.add('back', x0 + s(30), y0 + s(6), bw, hh - s(12), { click: LIB.back, tip: LZ.t('lib.back') });
    }
    // right side of the header: the Sort button (Albums, the albums of one label, the albums of one artist) and, left of it, the filter and counts
    var rightEdge = x0 + cw - s(14), sortRight = 0;
    if (LIB.sortable(st) && LIB.ready) {
        var sl = LZ.t('lib.sort'), sw = Math.ceil(LZ.width(sl, LZ.F.small)) + s(40), sx = rightEdge - sw, shov = LIB.hit.hover === 'sort' || LIB.sortOpen;
        LZ.rrect(gr, sx, y0 + s(6), sw, hh - s(12), s(7), shov ? c.hover : c.raise, c.border);
        LZ.text(gr, sl, LZ.F.small, shov ? c.strong : c.text, sx + s(12), y0 + s(6), sw - s(34), hh - s(12), 0);
        LZ.icon(gr, LZ.I.chevron, 7, c.muted, sx + sw - s(24), y0 + s(6), s(16), hh - s(12));
        LIB.hit.add('sort', sx, y0 + s(6), sw, hh - s(12), { click: function () { LIB.sortOpen = !LIB.sortOpen; window.Repaint(); } });
        sortRight = rightEdge;
        rightEdge = sx - s(12);
    } else {
        LIB.sortOpen = false;
    }
    var info;
    var pct = LIB.total2 ? Math.round(LIB.pos * 100 / LIB.total2) : 0;
    if (!LIB.ready) info = LZ.t('lib.loading', pct);
    else if (LIB.job) info = LZ.t('lib.refreshing');
    else if (LIB.filter) info = LZ.t('lib.filter', LIB.filter);
    else info = LIB.isPage() ? '' : LZ.t('lib.typeToFilter');      // a single album has nothing to filter
    LZ.text(gr, info, LZ.F.small, LIB.filter ? c.greenTx : c.muted, x0 + cw * 0.4, y0, rightEdge - (x0 + cw * 0.4), hh, 1);

    // body
    var bx = x0 + s(12), by = y0 + hh + s(10), bw2 = cw - s(24) - s(10), bh = ch - hh - s(18);
    LIB.viewTop = by;
    LIB.viewBottom = by + bh;
    LIB.bodyH = bh;
    var most = Math.max(0, LIB.total - bh);
    if (LIB.wish !== null) {
        // the place where this list was left: reached once the list has loaded that far
        LIB.scroll = Math.min(LIB.wish, most);
        if (most >= LIB.wish || (LIB.ready && !LIB.specJob && LIB.items.length)) LIB.wish = null;
    }
    LIB.scroll = LZ.clamp(LIB.scroll, 0, most);
    if (!LIB.items.length) {
        var msg = !LIB.ready ? LZ.t('lib.loading', pct)
            : (LIB.specJob ? LZ.t('lib.loading', LIB.specJob.total ? Math.round(LIB.specJob.pos * 100 / LIB.specJob.total) : 0)
            : (st.view === 'playing' ? LZ.t(fb.IsPlaying ? 'lib.notInLibrary' : 'np.notPlaying')
                : (LIB.filter ? LZ.t('search.nothing') : LZ.t(!fb.IsLibraryEnabled() ? 'lib.noLibrary' : (LIB.SPECIAL[st.view] || st.view === 'plist' || st.view === 'labels' ? 'lib.none.' + st.view : 'lib.empty')))));
        // files held over a playlist that shows no cards (it is empty): the whole body takes them
        if (LIB.plDrop) LZ.rrect(gr, bx, by, bw2, Math.max(s(60), bh - s(6)), s(8), c.greenBg, c.greenBd);
        LZ.text(gr, LIB.plDrop ? LZ.t('pl.dropHere') : msg, LZ.F.body, LIB.plDrop ? c.greenTx : c.muted, bx + (LIB.plDrop ? s(16) : 0), by + (LIB.plDrop ? s(8) : 0), bw2 - s(32), s(40), 0);
        return;
    }
    var nowId = fb.IsPlaying ? LZ.tf('%path%|%subsong%').Eval() : '', nowAt = -1;
    if (st.view === 'plist' && LIB.PL && fb.IsPlaying) {
        // the playing track by its place in this playlist (a track may be in it twice)
        var loc = plman.GetPlayingItemLocation();
        if (loc.IsValid && loc.PlaylistIndex === LIB.plAt()) nowAt = loc.PlaylistItemIndex;
    }
    LZ.Art.budget = 28;     // pictures that may be read from disk in this paint
    gr.PushLayer(x0 + 1, by, cw - 2, bh);
    // (what is scrolled out of the body is not to be clicked either: a card under the header would take
    // the clicks meant for Sort and for the way back)
    LIB.hit.within(by, by + bh);
    // binary search for the first thing on screen
    var lo = 0, hi = LIB.items.length - 1;
    while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (LIB.items[mid].y + LIB.items[mid].h < LIB.scroll) lo = mid + 1;
        else hi = mid;
    }
    for (i = lo; i < LIB.items.length; i++) {
        var it = LIB.items[i], y = by + it.y - LIB.scroll;
        if (y > by + bh) break;
        if (it.type === 'card') LIB.paintCard(gr, it, bx, y, bw2, nowId);
        else if (it.type === 'page') LIB.paintPage(gr, it, bx, by, bw2, bh, nowId);
        else if (it.type === 'label') LZ.text(gr, it.text.toUpperCase(), LZ.F.label, c.muted, bx + s(4), y, bw2, it.h, 0);
        else if (it.type === 'rank') LIB.paintRank(gr, it, bx, y, bw2);
        else if (it.type === 'rankhead') LIB.paintRankHead(gr, it, bx, y, bw2);
        else if (it.type === 'plcard') LIB.paintPlCard(gr, it, bx, y, bw2, nowId, nowAt);
        else if (it.type === 'plhead') LIB.paintPlHead(gr, it, bx, y, bw2);
        else LIB.paintTile(gr, it, bx, y, bw2);
    }
    LIB.paintPlGhost(gr);
    LIB.hit.within();
    gr.PopLayer();
    // portraits just below the screen are fetched ahead, so scrolling meets ready pictures
    for (var ahead = 0; i < LIB.items.length && ahead < 24; i++, ahead++) {
        var nx = LIB.items[i];
        if (nx.type !== 'artist') break;
        LIB.cover(nx.ref.albums[nx.ref.albums.length - 1], 112);
    }
    // lizard scrollbar
    var barX = x0 + cw - s(11), bar = LZ.scrollbar(gr, barX, by, bh, bh, LIB.total, LIB.scroll, LIB.hit.hover === 'thumb' || LIB.drag);
    if (bar) {
        LIB.bar = { x: barX - s(4), y: by, w: s(14), h: bh, th: bar[1], ty: bar[0] };
        LIB.hit.add('track', LIB.bar.x, by, LIB.bar.w, bh, {});
        LIB.hit.add('thumb', LIB.bar.x, bar[0], LIB.bar.w, bar[1], {});
    } else {
        LIB.bar = null;
    }
    // the list of the Sort button lies over everything else
    if (LIB.sortOpen && sortRight) LIB.paintSortList(gr, sortRight, y0 + hh + s(4));
};
function on_paint(gr) {
    LIB.paint(gr);
    LZ.Kbd.ring(gr, LIB.hit);        // the keyboard cursor, over everything
}

// ---------------------------------------------------------------- mouse and keys

// Where each list was left (how far it was scrolled) is kept on disk too: a list is found where it was left
// also after another layout was on screen and after a new start of foobar2000. The 300 lists used last.
LIB.PLACES = LZ.dataDir + 'places.json';
LIB.wish = null;
LIB.placeOrder = [];
LIB.placesSaved = '';
LIB.placesTimer = 0;
LIB.place = function (key, v) {
    var at = LIB.placeOrder.indexOf(key);
    if (at >= 0) LIB.placeOrder.splice(at, 1);
    LIB.placeOrder.push(key);
    LIB.remember[key] = Math.max(0, Math.round(v) || 0);
    while (LIB.placeOrder.length > 300) delete LIB.remember[LIB.placeOrder.shift()];
};
LIB.loadPlaces = function () {
    var p = LZ.readJSON(LIB.PLACES, null), list = p && p.list && p.list.length ? p.list : [];
    for (var i = 0; i < list.length; i++) if (list[i] && typeof list[i][0] === 'string') LIB.place(list[i][0], list[i][1]);
};
LIB.savePlaces = function () {
    var list = [], i, text;
    if (LIB.placesTimer) window.ClearTimeout(LIB.placesTimer);
    LIB.placesTimer = 0;
    // (a list that is still on its way to the place it was left at keeps that place)
    if (LIB.stateKey) LIB.place(LIB.stateKey, LIB.wish !== null ? LIB.wish : LIB.scroll);
    for (i = 0; i < LIB.placeOrder.length; i++) list.push([LIB.placeOrder[i], LIB.remember[LIB.placeOrder[i]]]);
    text = JSON.stringify(list);
    if (text === LIB.placesSaved) return;
    LIB.placesSaved = text;
    LZ.writeJSON(LIB.PLACES, { list: list });
};
// (written a moment after the last move, and when the panel closes)
LIB.placesLater = function () {
    if (LIB.placesTimer) window.ClearTimeout(LIB.placesTimer);
    LIB.placesTimer = window.SetTimeout(function () {
        LIB.placesTimer = 0;
        LIB.savePlaces();
    }, 3000);
};
LIB.loadPlaces();
// (every scrolling by hand comes through here: wheel, scrollbar, keys)
LIB.followAsk = false;
LIB.touched = 0;
LIB.scrollTo = function (v) {
    LIB.touched = utils.Now();
    LIB.wish = null;
    LIB.placesLater();
    var max = Math.max(0, LIB.total - (LIB.bodyH || 0));
    v = LZ.clamp(v, 0, max);
    if (v !== LIB.scroll) {
        LIB.scroll = v;
        window.Repaint();
    }
};

function on_mouse_move(x, y) {
    if (LIB.plDrag) {
        LIB.plDragMove(x, y);
        if (LIB.plDrag && LIB.plDrag.on) return;
    }
    if (LIB.drag) {
        var b = LIB.bar;
        if (b && b.h > b.th) LIB.scrollTo((y - LIB.drag.dy - b.y) / (b.h - b.th) * (LIB.total - LIB.bodyH));
        return;
    }
    if (LIB.hit.move(x, y)) window.Repaint();
}

function on_mouse_leave() {
    if (LIB.plDrag && LIB.plDrag.on) return;        // the mouse is held: the drag goes on
    if (LIB.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_down(x, y) {
    var b = LIB.bar;
    if (!b || x < b.x || x >= b.x + b.w || y < b.y || y >= b.y + b.h) {
        // a playlist: a row or an album may be taken along from here
        LIB.plSwallow = false;
        if (LIB.state().view === 'plist') LIB.plDown(x, y);
        return;
    }
    // on the thumb: drag it; beside it: jump there and drag from its middle
    var onThumb = y >= b.ty && y < b.ty + b.th;
    LIB.drag = { dy: onThumb ? y - b.ty : b.th / 2 };
    if (!onThumb) on_mouse_move(x, y);
}

function on_mouse_lbtn_up(x, y) {
    if (LIB.drag) {
        LIB.drag = null;
        window.Repaint();
        return;
    }
    LZ.setPlace('lib');         // a click into the browser: this is where you are now (shuffle goes by it)
    if (LIB.plSwallow) {
        LIB.plSwallow = false;
        return;
    }
    if (LIB.plDragEnd(true)) return;        // something was dragged: it was dropped, that is no click
    LIB.hit.click(x, y);
}

function on_mouse_lbtn_dblclk(x, y) {
    LIB.hit.click(x, y, 'dbl');
}

function on_mouse_rbtn_up(x, y) {
    if (LIB.hit.click(x, y, 'right')) return true;
    var m = window.CreatePopupMenu();
    m.AppendMenuItem(LIB.job ? 1 : 0, 1, LZ.t('lib.reread'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 2, LZ.t('settings.title'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id === 1) LIB.scan(true);
    else if (id === 2) LZ.settingsMenu(x, y);
    return true;
}

function on_mouse_wheel(step) {
    LIB.sortOpen = false;
    LIB.scrollTo(LIB.scroll - step * LZ.s(90));
}

// One album as a page (Now playing, or an album that was opened)?
LIB.isPage = function () {
    var v = LIB.state().view;
    return v === 'playing' || v === 'album';
};

// typing filters the list that is on screen (the page of one album has no list:
// there a stray letter must not start a filter nobody sees - it would also take
// the Space key away from play / pause)
LZ.on('char', function (code) {
    if (code < 32 || code === 127 || LIB.isPage()) return;
    LIB.filter = LZ.lower(LIB.filter + String.fromCharCode(code)).substr(0, 60);
    LIB.scroll = 0;
    LIB.build();
    window.Repaint();
});

LZ.on('key', function (vkey) {
    var page = (LIB.bodyH || 300) - LZ.s(60);
    if (LIB.state().view === 'plist' && LIB.PL) {
        // the keys of a playlist: Esc lets go, Delete removes, Ctrl+A selects all, Ctrl+Z undoes
        var ctrl = utils.IsKeyPressed(0x11), picked = LIB.plSelected();
        if (vkey === 27 && LIB.plDrag) {
            // let go without moving anything; the mouse button that is still down must not click when it comes up
            LIB.plSwallow = LIB.plDragEnd(false);
            return;
        }
        if (vkey === 27 && picked.length && !LIB.filter) {
            LIB.PL.sel = {};
            LIB.plPush();
            window.Repaint();
            return;
        }
        if (vkey === 46 && picked.length) {
            LIB.plRemove(picked);
            return;
        }
        if (ctrl && vkey === 65) {
            var shown = LIB.plShown();
            LIB.PL.sel = {};
            for (var k = 0; k < shown.length; k++) LIB.PL.sel[shown[k]] = true;
            LIB.plPush();
            window.Repaint();
            return;
        }
        if (ctrl && vkey === 90) {
            LIB.plUndo();
            return;
        }
    }
    if (vkey === 27 && LIB.sortOpen) {
        // Esc closes what lies on top first: the list of the Sort button, and the page stays
        LIB.setSort('');
        window.Repaint();
        return;
    }
    if (vkey === 8 && LIB.filter) {
        LIB.filter = LIB.filter.substr(0, LIB.filter.length - 1);
        LIB.filterCut = new Date().getTime();
        LIB.build();
        window.Repaint();
    } else if (vkey === 8 && new Date().getTime() - (LIB.filterCut || 0) < 700) {
        // Backspace held down to empty the filter: the presses that follow the last letter do not leave the view
        LIB.filterCut = new Date().getTime();
    } else if (vkey === 27 || vkey === 8) {
        LIB.back();
    } else if (vkey === 33) {
        LIB.scrollTo(LIB.scroll - page);
    } else if (vkey === 34) {
        LIB.scrollTo(LIB.scroll + page);
    } else if (vkey === 36) {
        LIB.scrollTo(0);
    } else if (vkey === 35) {
        LIB.scrollTo(LIB.total);
    } else if (vkey === 38) {
        LIB.scrollTo(LIB.scroll - LZ.s(52));
    } else if (vkey === 40) {
        LIB.scrollTo(LIB.scroll + LZ.s(52));
    }
});

// ---------------------------------------------------------------- foobar2000 callbacks

// the Repeat switch of the album page shows what the player bar (or foobar2000's menu) set
function on_playback_order_changed() {
    window.Repaint();
}

function on_playback_new_track() {
    // "Now playing" follows the music: another album may be the one to show now, and the row of the new track
    // is brought into view - unless the list was scrolled by hand a moment ago (whoever did is reading it)
    if (LIB.state().view === 'playing') {
        LIB.build();
        // (another album: its page begins at the top, wherever the page of the album before was left)
        var pai = LIB.pageAlbum(LIB.state()), pkey = pai === -1 || !LIB.albums[pai] ? '' : LIB.albums[pai].key;
        if (pkey !== LIB.playKey) {
            LIB.playKey = pkey;
            LIB.wish = null;
            LIB.scroll = 0;
            LIB.followAsk = true;
        } else if (!LIB.drag && utils.Now() - LIB.touched >= 8) {
            LIB.followAsk = true;
        }
    }
    window.Repaint();
}

function on_playback_stop(reason) {
    if (reason !== 2) window.Repaint();
}

// The library changed: read it again once things have settled.
LIB.later = function () {
    if (LIB.rescan) window.ClearTimeout(LIB.rescan);
    LIB.rescan = window.SetTimeout(function () {
        LIB.rescan = 0;
        LIB.scan(true);
    }, 3000);
};

function on_library_items_added() {
    LIB.later();
}

function on_library_items_removed() {
    LIB.later();
}

// Tags changed: read again. Changes that only come from playback statistics
// (play counts, ratings, loved) do not alter the albums and are ignored.
function on_library_items_changed(handle_list, fromhook) {
    if (!fromhook) {
        LIB.later();
        return;
    }
    // plays / rating changed: the track rows on screen are read again
    LIB.rows = {};
    LIB.rel = {};
    LIB.rowOrder = [];
    LIB.specStale();
    window.Repaint();
}

LZ.on('art', function () {
    window.Repaint();
});

LZ.on('config', function (keys) {
    // only what changes the list makes it anew; the rest is a repaint
    if (LZ.touches(keys, ['lib', 'libSort', 'labelSort', 'artistSort', 'language'])) LIB.build();
    if (LZ.touches(keys, ['pics'])) LIB.Pics.beat();
    window.Repaint();
});

LZ.on('notify', function (name) {
    if (name === 'libPing') LZ.notify('libHere');
    else if (name === 'roomPing') LZ.reportRoom(LIB.ROOM);
    else if (name === 'shuffleLibrary') LIB.shuffleHere();
    else if (name === 'unshuffleLibrary') LIB.inOrder();
    else if (name === 'libAsk') LIB.ask();
});

// a filter that is being typed keeps the keys (Space is then a space, not play / pause)
LZ.typing = function () {
    return !!LIB.filter;
};

LZ.on('unload', function () {
    LIB.savePlaces();
    if (LIB.job) LIB.job.all.Dispose();
    if (LIB.all) LIB.all.Dispose();
});

LZ.inLibrary = true;
LZ.notify('libHere');
// A new start of foobar2000 opens "Now playing" (startView: 'last' in the settings keeps the view that was open);
// the other lists are found where they were left.
if (LZ.cfg.startView !== 'last' && LZ.freshStart() && LIB.state().view !== 'playing') {
    LZ.cfg.lib = { view: 'playing', artist: '', genre: '', type: '', typeName: '' };
    LZ.cfg.side = '';
    LZ.cfg.place = 'lib';
    LZ.cfg.npCollapsed = true;
    LZ.saveCfg();
}
LIB.scan();
// The kept list is trusted while foobar2000 runs (changes are reported). After a
// fresh start of foobar2000 it is read again once, on the side, in case tags were
// edited while lizard was not looking.
(function () {
    if (!LZ.freshStart()) return;
    window.SetTimeout(function () {
        if (LIB.fromIndex && !LIB.job) LIB.scan(true);
    }, 20000);
})();

