// lizard for foobar2000 - statistics data layer
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Performance rules for big libraries (100 000+ tracks):
//  * the library is read only on demand and in small slices (about 30 ms of work
//    per timer tick), so foobar2000 stays responsive while a scan runs;
//  * results are cached on disk (data\library.json, data\lengths.tsv) and reused;
//  * listening history lives in plain text files (one per year / month) that are
//    read one file per timer tick, so opening the statistics never freezes the
//    window, even with hundreds of thousands of scrobbles;
//  * a year's numbers are computed from that year's slice of the (sorted) history.

var SD = {
    lib: null,
    scan: { running: false, done: 0, total: 0, error: '' },
    events: [],      // main listening history (Last.fm scrobbles, or local plays)
    local: [],       // local log: plays and skips
    source: 'none',  // lastfm | local | none
    lengths: null,
    all: null,       // whole-history aggregates
    models: {},
    loading: false,  // history files are being read
    loadSeq: 0,
    reloadWanted: false
};

SD.LIB_FIELDS = [
    '%artist%', '%title%', '%album%', '$if2(%album artist%,%artist%)', '$meta(genre,0)', '%date%',
    '%codec%', '%__bitspersample%', '%samplerate%', '%length_seconds%', '%filesize%', '%__encoding%',
    '$if(%replaygain_track_gain%,1,0)', '%added%', '$if(%tracknumber%,1,0)', LZ.Release.typePattern()
];
SD.LIB_PATTERN = SD.LIB_FIELDS.join('\t');
// minutes that split the tracks into groups by length
SD.LENGTH_STEPS = [2, 3, 4, 5, 7, 10];

SD.key = function (artist, title) {
    return LZ.lower(artist) + '\u0001' + LZ.lower(title);
};

SD.inc = function (map, k, n) {
    map[k] = (map[k] || 0) + (n === undefined ? 1 : n);
};

SD.top = function (map, n) {
    var arr = [];
    for (var k in map) if (LZ.has(map, k)) arr.push([k, map[k]]);
    arr.sort(function (a, b) { return b[1] - a[1]; });
    return n ? arr.slice(0, n) : arr;
};

SD.dayKey = function (d) {
    return d.getFullYear() + '-' + LZ.pad2(d.getMonth() + 1) + '-' + LZ.pad2(d.getDate());
};

// "2026-03-09" -> local noon of that day (never parsed as text: no time zone surprises)
SD.keyDate = function (key) {
    return new Date(+key.substr(0, 4), +key.substr(5, 2) - 1, +key.substr(8, 2), 12);
};

SD.keyTs = function (key) {
    return Math.round(SD.keyDate(key).getTime() / 1000);
};

// First index in SD.events (sorted by time) whose timestamp is >= ts.
SD.lowerBound = function (ts) {
    var lo = 0, hi = SD.events.length;
    while (lo < hi) {
        var mid = (lo + hi) >> 1;
        if (SD.events[mid].ts < ts) lo = mid + 1;
        else hi = mid;
    }
    return lo;
};

// ---------------------------------------------------------------- library scan

SD.loadLibrary = function () {
    SD.FIRST_SHAPE = { v: 'n', year: 'n', day: 's',
    model: { year: 'n', count: 'n', secs: 'n', months: ['n'], grid: [['n']], days: 'n', longest: { secs: 'n', ts: 'n' }, topDay: { key: 's', secs: 'n' },
        newArtists: 'n', newAlbums: 'n', albumsPlayed: 'n', discoveries: [{ key: 's', name: 's', first: 'n', count: 'n' }], skipped: ['?'], prevSecs: 'n',
        artistCount: 'n', trackCount: 'n', topArtists: [['s', 'n']], artistRank: [['s', 'n']], bestDays: [['s', 'n']], weekdays: ['n'], hours: ['n'],
        topAlbums: [['s', 'n']], topTracks: [['s', 'n']], discoveryMonth: 'n', peak: ['n'], favHour: 'n', skipTotal: 'n',
        calendar: { cells: [{ w: 'n', d: 'n', key: 's', secs: 'n', month: 'n', date: 'n', level: 'n' }], end: 's' }, names: { '*': '?' } },
    all: { years: ['n'], bestStreak: 'n', streak: 'n', since: 'n', yearCounts: { '*': 'n' }, onThisDay: ['?'] } };
SD.LIB_SHAPE = { ts: 'n', tracks: 'n', size: 'n', seconds: 'n', lossless: 'n', artists: 'n', albums: 'n', genreCount: 'n',
    codecs: [['s', 'n']], rates: [['s', 'n']], bits: [['s', 'n']], genres: [['s', 'n']], decades: [['s', 'n']], added: [['s', 'n']], recent: 'n',
    missing: { genre: 'n', date: 'n', rg: 'n', trackno: 'n', album: 'n' }, dupes: 'n', topArtists: [['s', 'n']], types: [['s', 'n']], lengths: ['n'],
    longest: { secs: 'n', title: 's', artist: 's' } };
SD.lib = LZ.dictOf(LZ.readShaped(LZ.dataDir + 'library.json', SD.LIB_SHAPE, null));
};

SD.libraryIsStale = function () {
    if (!SD.lib) return true;
    if (!fb.IsLibraryEnabled()) return false;
    // a library that grew or shrank since the last scan is read again
    var all = fb.GetLibraryItems(), count = all.Count;
    all.Dispose();
    if (count !== SD.lib.tracks) return true;
    // a scan from before these figures existed is done again
    if (!SD.lib.lengths || !SD.lib.types || !SD.lib.topArtists) return true;
    var days = (utils.Now() - SD.lib.ts) / 86400;
    return days > LZ.cfg.stats.rescanDays;
};

SD.startScan = function () {
    if (SD.scan.running) return;
    if (!fb.IsLibraryEnabled()) {
        SD.scan.error = LZ.t('stats.noLibrary');
        LZ.emit('data');
        return;
    }
    if (fb.IsLibraryInitialised && !fb.IsLibraryInitialised()) {
        window.SetTimeout(SD.startScan, 2000);
        return;
    }
    var rest = fb.GetLibraryItems();
    var tf = LZ.tf(SD.LIB_PATTERN);
    // %added% is "YYYY-MM-DD HH:MM:SS", so "added in the last 4 weeks" is a text comparison
    var rd = new Date(new Date().getTime() - 28 * 86400000);
    var recentFrom = SD.dayKey(rd) + ' ' + LZ.pad2(rd.getHours()) + ':' + LZ.pad2(rd.getMinutes()) + ':' + LZ.pad2(rd.getSeconds());
    var a = {
        tracks: 0, size: 0, seconds: 0, lossless: 0, codecs: LZ.dict(), rates: LZ.dict(), bits: LZ.dict(), genres: LZ.dict(),
        decades: LZ.dict(), added: LZ.dict(), recent: 0,
        missing: { genre: 0, date: 0, rg: 0, trackno: 0, album: 0 },
        artists: LZ.dict(), albums: LZ.dict(), dupes: LZ.dict(),
        artistNames: LZ.dict(), types: LZ.dict(), lengths: [0, 0, 0, 0, 0, 0, 0], longest: { secs: 0, title: '', artist: '' }
    };
    var lengthLines = [], seen = LZ.dict(), yearMax = new Date().getFullYear() + 1;
    SD.scan = { running: true, done: 0, total: rest.Count, error: '' };
    LZ.emit('data');

    var step = function () {
        var t0 = new Date().getTime();
        while (rest.Count > 0 && new Date().getTime() - t0 < 25) {
            var part = rest.Take(1500);
            var next = rest.Drop(1500);
            rest.Dispose();
            rest = next;
            var rows = tf.EvalWithMetadbs(part).toArray();
            for (var i = 0; i < rows.length; i++) {
                var p = rows[i].split('\t');
                // a tag that itself holds a tab shifts every field after it (the year lands among the formats):
                // such a track is read again, field by field
                if (p.length > SD.LIB_FIELDS.length) {
                    var odd = part.GetItem(i);
                    p = [];
                    for (var f = 0; f < SD.LIB_FIELDS.length; f++) p.push(LZ.tf(SD.LIB_FIELDS[f]).EvalWithMetadb(odd).replace(/[\t\r\n]+/g, ' '));
                    odd.Dispose();
                }
                var len = parseFloat(p[9]) || 0;
                a.tracks++;
                a.size += parseFloat(p[10]) || 0;
                a.seconds += len;
                if (p[11] === 'lossless') {
                    a.lossless++;
                    SD.inc(a.bits, p[7] || '?');
                }
                SD.inc(a.codecs, p[6] || '?');
                var sr = parseFloat(p[8]);
                SD.inc(a.rates, sr ? String(Math.round(sr / 100) / 10) : '?');
                if (p[4]) SD.inc(a.genres, p[4]);
                else a.missing.genre++;
                // a year that cannot be right (a typing slip like 2104) is a date all the same, but it is no decade of music
                var y = parseInt(p[5].substr(0, 4), 10);
                if (y >= 1880 && y <= yearMax) SD.inc(a.decades, String(Math.floor(y / 10) * 10));
                else if (!(y > 1000)) a.missing.date++;
                if (p[12] !== '1') a.missing.rg++;
                if (p[14] !== '1') a.missing.trackno++;
                if (!p[2]) a.missing.album++;
                var art = LZ.lower(p[0]);
                SD.inc(a.artists, art);
                if (!a.artistNames[art]) a.artistNames[art] = p[0];
                SD.inc(a.types, LZ.Release.typeOf(p[15] || ''));
                var bucket = 0, mins = len / 60;
                while (bucket < SD.LENGTH_STEPS.length && mins >= SD.LENGTH_STEPS[bucket]) bucket++;
                a.lengths[bucket]++;
                if (len > a.longest.secs) a.longest = { secs: len, title: p[1], artist: p[0] };
                a.albums[LZ.lower(p[3]) + '|' + LZ.lower(p[2])] = 1;
                SD.inc(a.dupes, art + '|' + LZ.lower(p[1]) + '|' + Math.round(len / 3));
                if (/^\d{4}-\d\d/.test(p[13])) {
                    SD.inc(a.added, p[13].substr(0, 7));
                    if (p[13] >= recentFrom) a.recent++;
                }
                var k = SD.key(p[0], p[1]);
                if (!seen[k]) {
                    seen[k] = 1;
                    lengthLines.push(k + '\t' + Math.round(len));
                }
            }
            SD.scan.done += rows.length;
            part.Dispose();
        }
        LZ.emit('data');
        if (rest.Count > 0) {
            // about 25 ms of work, then a pause so the window stays responsive
            window.SetTimeout(step, 15);
            return;
        }
        rest.Dispose();
        SD.finishScan(a, lengthLines);
    };
    window.SetTimeout(step, 5);
};

SD.finishScan = function (a, lengthLines) {
    var dupes = 0;
    for (var k in a.dupes) if (LZ.has(a.dupes, k) && a.dupes[k] > 1) dupes += a.dupes[k] - 1;
    var added = SD.top(a.added).sort(function (x, y) { return x[0] < y[0] ? -1 : 1; }).slice(-24);
    SD.lib = {
        ts: utils.Now(),
        version: LZ.VERSION,
        tracks: a.tracks,
        size: a.size,
        seconds: a.seconds,
        lossless: a.lossless,
        artists: Object.keys(a.artists).length,
        albums: Object.keys(a.albums).length,
        genreCount: Object.keys(a.genres).length,
        codecs: SD.top(a.codecs, 60),
        rates: SD.top(a.rates, 12),
        bits: SD.top(a.bits, 5),
        genres: SD.top(a.genres, 1000),
        decades: SD.top(a.decades).sort(function (x, y) { return x[0] < y[0] ? -1 : 1; }),
        added: added,
        recent: a.recent,
        missing: a.missing,
        dupes: dupes,
        topArtists: SD.top(a.artists, 200).map(function (r) { return [a.artistNames[r[0]] || r[0], r[1]]; }),
        types: SD.top(a.types),
        lengths: a.lengths,
        longest: a.longest
    };
    LZ.writeJSON(LZ.dataDir + 'library.json', SD.lib);
    utils.WriteTextFile(LZ.dataDir + 'lengths.tsv', lengthLines.join('\n'));
    SD.lengths = null;
    SD.models = {};
    SD.scan.running = false;
    LZ.notify('library');
    LZ.emit('data');
};

SD.loadLengths = function () {
    if (SD.lengths) return;
    SD.lengths = LZ.dict();
    var lines = LZ.readLines(LZ.dataDir + 'lengths.tsv');
    for (var i = 0; i < lines.length; i++) {
        var t = lines[i].lastIndexOf('\t');
        if (t > 0) SD.lengths[lines[i].substr(0, t)] = parseInt(lines[i].substr(t + 1), 10);
    }
};

// ---------------------------------------------------------------- listening history

SD.readDir = function (folder) {
    if (!utils.IsFolder(folder)) return [];
    var files = utils.ListFiles(folder).toArray().filter(function (f) { return /\.tsv$/i.test(f); }).sort();
    var out = [];
    for (var i = 0; i < files.length; i++) {
        var lines = LZ.readLines(files[i]);
        for (var j = 0; j < lines.length; j++) {
            // a line is a play only when it begins with its time (seconds since 1970); anything else - a file
            // that was damaged, or is no history at all - is passed over
            var p = lines[j] ? lines[j].split('\t') : null;
            if (p && /^\d{1,10}$/.test(p[0]) && +p[0] > 0) out.push(p);
        }
    }
    return out;
};

SD.listTsv = function (folder) {
    if (!utils.IsFolder(folder)) return [];
    return utils.ListFiles(folder).toArray().filter(function (f) { return /\.tsv$/i.test(f); }).sort();
};

SD.parseLocal = function (r) {
    // (a time listened that is no number counts as unknown, as it did: the length of the track is taken then)
    return { ts: +r[0], len: isFinite(+r[1]) && r[1] !== '' && r[1] !== undefined ? +r[1] : -1, full: isFinite(+r[2]) ? +r[2] : 0, skip: r[3] === '1', a: r[4] || '', t: r[5] || '', al: r[6] || '' };
};

// Reads the history one file per timer tick (about 25 ms of work at a time) and
// calls done() when everything is in memory. A newer call replaces a running one.
SD.loadHistory = function (done) {
    var seq = ++SD.loadSeq;
    var jobs = [], i;
    var lf = SD.listTsv(LZ.dataDir + 'lastfm\\'), pf = SD.listTsv(LZ.dataDir + 'plays\\');
    for (i = 0; i < lf.length; i++) jobs.push([0, lf[i]]);
    for (i = 0; i < pf.length; i++) jobs.push([1, pf[i]]);
    var events = [], local = [], next = 0;
    SD.loading = true;
    SD.reloadWanted = false;
    LZ.emit('data');

    var finish = function () {
        var byTs = function (x, y) { return x.ts - y.ts; };
        local.sort(byTs);
        SD.local = local;
        if (events.length) {
            events.sort(byTs);
            SD.source = 'lastfm';
            SD.events = SD.withLocal(events, local);
            SD.loadLengths();
        } else {
            SD.source = local.length ? 'local' : 'none';
            SD.events = local.filter(function (e) { return !e.skip; });
        }
        SD.all = null;
        SD.models = {};
        SD.loading = false;
        SD.lite = false;
        if (SD.reloadWanted) {
            SD.loadHistory(done);
            return;
        }
        LZ.emit('data');
        window.SetTimeout(SD.saveFirst, 400);
        if (done) done();
    };

    var step = function () {
        if (seq !== SD.loadSeq) return;
        var t0 = new Date().getTime();
        while (next < jobs.length && new Date().getTime() - t0 < 25) {
            var job = jobs[next++], lines = LZ.readLines(job[1]);
            for (var j = 0; j < lines.length; j++) {
                if (!lines[j]) continue;
                var r = lines[j].split('\t');
                // (a line is a play only when it begins with its time; a damaged file has other lines)
                if (!/^\d{1,10}$/.test(r[0]) || +r[0] <= 0) continue;
                if (job[0] === 0) events.push({ ts: +r[0], a: r[1] || '', t: r[2] || '', al: r[3] || '', len: -1 });
                else local.push(SD.parseLocal(r));
            }
        }
        if (next < jobs.length) window.SetTimeout(step, 10);
        else finish();
    };
    window.SetTimeout(step, 1);
};

// An imported history (Last.fm, ListenBrainz, a file) and the plays made here are one history: a play
// that is in both - scrobbled and logged - counts once. The two clocks need not agree (a scrobble carries
// the moment the track began, give or take), so the same artist and title within the length of the track
// (at least two minutes) are the same play.
SD.withLocal = function (events, local) {
    var seen = LZ.dict(), out = events.slice(), i, j, k, list, dup, added = 0;
    for (i = 0; i < events.length; i++) {
        k = LZ.lower(events[i].a) + '\u0001' + LZ.lower(events[i].t);
        (seen[k] || (seen[k] = [])).push(events[i].ts);
    }
    for (i = 0; i < local.length; i++) {
        var e = local[i];
        if (e.skip) continue;
        k = LZ.lower(e.a) + '\u0001' + LZ.lower(e.t);
        list = seen[k] || (seen[k] = []);
        var near = Math.max(120, e.full || 0);
        for (dup = false, j = 0; j < list.length && !dup; j++) dup = Math.abs(list[j] - e.ts) <= near;
        if (dup) continue;
        list.push(e.ts);
        out.push(e);
        added++;
    }
    if (added) out.sort(function (x, y) { return x.ts - y.ts; });
    return out;
};
// A play or skip the player bar has just written to the log: add it without
// reading the files again.
SD.addLocal = function (line) {
    if (SD.loading) {
        SD.reloadWanted = true;
        return;
    }
    var e = SD.parseLocal(String(line).split('\t'));
    if (!e.ts) return;
    SD.local.push(e);
    if (!e.skip) {
        // (a play of this moment is the newest of all; with an imported history it stays "imported, and what was played here")
        SD.events.push(e);
        if (SD.source !== 'lastfm') SD.source = 'local';
        SD.all = null;
    }
    SD.models = {};
};

SD.duration = function (e) {
    if (e.len >= 0) return e.len;
    var l = SD.lengths ? SD.lengths[SD.key(e.a, e.t)] : 0;
    return l > 0 ? l : 210; // unknown track: assume 3.5 minutes
};

// Aggregates over the whole history: per-day totals, first appearance of artists
// and albums, list of years. Computed once per history load.
SD.computeAll = function () {
    if (SD.all) return SD.all;
    if (SD.loading && !SD.events.length) {
        // the history is still on its way: empty numbers for now (not kept)
        return { days: LZ.dict(), daySecs: LZ.dict(), firstArtist: LZ.dict(), firstAlbum: LZ.dict(), years: [new Date().getFullYear()], bestStreak: 0, streak: 0, since: 0, yearCounts: LZ.dict(), onThisDay: [] };
    }
    var days = LZ.dict(), daySecs = LZ.dict(), firstArtist = LZ.dict(), firstAlbum = LZ.dict(), years = LZ.dict(), yearCounts = LZ.dict(), thisDay = LZ.dict();
    var today = new Date(), tm = today.getMonth(), td = today.getDate();
    for (var i = 0; i < SD.events.length; i++) {
        var e = SD.events[i], d = new Date(e.ts * 1000), k = SD.dayKey(d);
        SD.inc(days, k);
        SD.inc(daySecs, k, SD.duration(e));
        years[d.getFullYear()] = 1;
        SD.inc(yearCounts, d.getFullYear());
        if (d.getMonth() === tm && d.getDate() === td && d.getFullYear() !== today.getFullYear()) {
            var slot = thisDay[d.getFullYear()] || (thisDay[d.getFullYear()] = { year: d.getFullYear(), plays: 0, artists: {}, names: {} });
            slot.plays++;
            SD.inc(slot.artists, LZ.lower(e.a));
            slot.names[LZ.lower(e.a)] = e.a;
        }
        var ak = LZ.lower(e.a);
        if (firstArtist[ak] === undefined) firstArtist[ak] = e.ts;
        var bk = ak + '|' + LZ.lower(e.al);
        if (e.al && firstAlbum[bk] === undefined) firstAlbum[bk] = e.ts;
    }
    years[new Date().getFullYear()] = 1;
    // streaks
    var keys = Object.keys(days).sort(), best = 0, run = 0, prev = null;
    for (var j = 0; j < keys.length; j++) {
        var cur = SD.keyDate(keys[j]);
        if (prev && Math.round((cur - prev) / 86400000) === 1) run++;
        else run = 1;
        if (run > best) best = run;
        prev = cur;
    }
    var current = 0, probe = new Date();
    if (!days[SD.dayKey(probe)]) probe.setDate(probe.getDate() - 1);
    while (days[SD.dayKey(probe)]) {
        current++;
        probe.setDate(probe.getDate() - 1);
    }
    SD.all = {
        days: days, daySecs: daySecs, firstArtist: firstArtist, firstAlbum: firstAlbum,
        years: Object.keys(years).map(Number).sort(function (a, b) { return b - a; }),
        bestStreak: best, streak: current,
        since: SD.events.length ? SD.events[0].ts : 0,
        yearCounts: yearCounts,
        // what was playing on today's date in earlier years, newest first
        onThisDay: Object.keys(thisDay).map(Number).sort(function (a, b) { return b - a; }).map(function (yy) {
            var t = thisDay[yy], top = SD.top(t.artists, 1)[0];
            return { year: yy, plays: t.plays, artist: top ? t.names[top[0]] : '', artistPlays: top ? top[1] : 0 };
        })
    };
    return SD.all;
};

// Everything one tab needs for one year, cached until the data changes.
SD.model = function (year) {
    if (SD.models[year]) return SD.models[year];
    var all = SD.computeAll();
    var now = new Date(), thisYear = now.getFullYear();
    var from = new Date(year, 0, 1).getTime() / 1000, to = new Date(year + 1, 0, 1).getTime() / 1000;
    var m = {
        year: year, count: 0, secs: 0, months: [], grid: [], artists: LZ.dict(), albums: LZ.dict(), tracks: LZ.dict(),
        names: LZ.dict(), days: 0, longest: { secs: 0, ts: 0 }, topDay: { key: '', secs: 0 },
        newArtists: 0, newAlbums: 0, albumsPlayed: 0, discoveries: [], skipped: [], prevSecs: 0
    };
    var i, d, h;
    for (i = 0; i < 12; i++) m.months.push(0);
    for (d = 0; d < 7; d++) {
        m.grid.push([]);
        for (h = 0; h < 24; h++) m.grid[d].push(0);
    }
    var sesStart = 0, sesEnd = 0, prevCut = new Date(year - 1, now.getMonth(), now.getDate()).getTime() / 1000;
    var prevFrom = new Date(year - 1, 0, 1).getTime() / 1000;
    // events are sorted by time: start at the previous year, stop after this one
    for (i = SD.lowerBound(prevFrom); i < SD.events.length; i++) {
        var e = SD.events[i];
        if (e.ts >= to) break;
        if (e.ts < from) {
            if (year !== thisYear || e.ts <= prevCut) m.prevSecs += SD.duration(e);
            continue;
        }
        var dt = new Date(e.ts * 1000), dur = SD.duration(e);
        m.count++;
        m.secs += dur;
        m.months[dt.getMonth()]++;
        m.grid[(dt.getDay() + 6) % 7][dt.getHours()]++;
        var ak = LZ.lower(e.a), bk = ak + '|' + LZ.lower(e.al), tk = ak + '|' + LZ.lower(e.t);
        SD.inc(m.artists, ak);
        if (e.al) SD.inc(m.albums, bk);
        SD.inc(m.tracks, tk);
        m.names[ak] = e.a;
        if (e.al) m.names[bk] = [e.al, e.a];
        m.names[tk] = [e.t, e.a];
        if (e.ts - sesEnd > 1800) sesStart = e.ts;
        sesEnd = e.ts + dur;
        if (sesEnd - sesStart > m.longest.secs) m.longest = { secs: sesEnd - sesStart, ts: sesStart };
    }
    for (var k in all.daySecs) {
        if (LZ.has(all.daySecs, k) && k.substr(0, 4) === String(year)) {
            m.days++;
            if (all.daySecs[k] > m.topDay.secs) m.topDay = { key: k, secs: all.daySecs[k] };
        }
    }
    var ak2;
    for (ak2 in all.firstArtist) {
        if (LZ.has(all.firstArtist, ak2) && all.firstArtist[ak2] >= from && all.firstArtist[ak2] < to) m.newArtists++;
    }
    for (ak2 in all.firstAlbum) {
        if (LZ.has(all.firstAlbum, ak2) && all.firstAlbum[ak2] >= from && all.firstAlbum[ak2] < to) m.newAlbums++;
    }
    m.albumsPlayed = Object.keys(m.albums).length;
    m.artistCount = Object.keys(m.artists).length;
    m.trackCount = Object.keys(m.tracks).length;
    m.topArtists = SD.top(m.artists, 5);
    m.artistRank = SD.top(m.artists, 40);
    // the days with the most music, and how the week and the day are shared out
    var dayList = [];
    for (k in all.daySecs) if (LZ.has(all.daySecs, k) && k.substr(0, 4) === String(year)) dayList.push([k, all.daySecs[k]]);
    dayList.sort(function (p, q) { return q[1] - p[1]; });
    m.bestDays = dayList.slice(0, 12);
    m.weekdays = [];
    m.hours = [];
    for (d = 0; d < 7; d++) {
        var ws = 0;
        for (h = 0; h < 24; h++) ws += m.grid[d][h];
        m.weekdays.push(ws);
    }
    for (h = 0; h < 24; h++) {
        var hs = 0;
        for (d = 0; d < 7; d++) hs += m.grid[d][h];
        m.hours.push(hs);
    }
    m.topAlbums = SD.top(m.albums, 5);
    m.topTracks = SD.top(m.tracks, 5);

    // discoveries: new artists of the current month (this year) or of the whole year
    var dFrom = year === thisYear ? new Date(year, now.getMonth(), 1).getTime() / 1000 : from;
    var found = [];
    for (ak2 in all.firstArtist) {
        if (LZ.has(all.firstArtist, ak2) && all.firstArtist[ak2] >= dFrom && all.firstArtist[ak2] < to) {
            found.push({ key: ak2, name: m.names[ak2] || ak2, first: all.firstArtist[ak2], count: m.artists[ak2] || 0 });
        }
    }
    found.sort(function (x, y) { return y.count - x.count; });
    m.discoveries = found.slice(0, 4);
    m.discoveryMonth = year === thisYear ? now.getMonth() : -1;

    // favourite hour and weekday
    var bestCell = 0;
    m.peak = null;
    for (d = 0; d < 7; d++) {
        for (h = 0; h < 24; h++) {
            if (m.grid[d][h] > bestCell) {
                bestCell = m.grid[d][h];
                m.peak = [d, h];
            }
        }
    }
    var hours = [];
    for (h = 0; h < 24; h++) {
        var sum = 0;
        for (d = 0; d < 7; d++) sum += m.grid[d][h];
        hours.push(sum);
    }
    m.favHour = m.count ? hours.indexOf(Math.max.apply(null, hours)) : -1;

    // skips (local log only)
    var skips = LZ.dict(), plays = LZ.dict(), names = LZ.dict();
    for (i = 0; i < SD.local.length; i++) {
        var l = SD.local[i];
        if (l.ts < from || l.ts >= to) continue;
        var key = LZ.lower(l.a) + '|' + LZ.lower(l.t);
        names[key] = [l.t, l.a];
        if (l.skip) SD.inc(skips, key);
        else SD.inc(plays, key);
    }
    var sk = SD.top(skips).filter(function (x) { return x[1] >= 2; });
    m.skipped = sk.slice(0, 3).map(function (x) {
        var p = plays[x[0]] || 0;
        return { title: names[x[0]][0], artist: names[x[0]][1], skips: x[1], rate: Math.round(100 * x[1] / (x[1] + p)) };
    });
    m.skipTotal = 0;
    for (var sk2 in skips) if (LZ.has(skips, sk2)) m.skipTotal += skips[sk2];

    m.calendar = SD.calendar(year, all);
    SD.models[year] = m;
    return m;
};

// 53 x 7 grid of levels 0-4. For the current year: the last 53 weeks.
SD.calendar = function (year, all) {
    var now = new Date(), end;
    if (year === now.getFullYear()) end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    else end = new Date(year, 11, 31);
    var endDow = (end.getDay() + 6) % 7; // Monday = 0
    var start = new Date(end.getFullYear(), end.getMonth(), end.getDate() - endDow - 52 * 7);
    var cells = [], values = [], d = new Date(start.getTime());
    for (var w = 0; w < 53; w++) {
        for (var day = 0; day < 7; day++) {
            var k = SD.dayKey(d), v = all.daySecs[k] || 0, future = d > end;
            cells.push({ w: w, d: day, key: k, secs: v, future: future, month: d.getMonth(), date: d.getDate() });
            if (v > 0 && !future) values.push(v);
            d.setDate(d.getDate() + 1);
        }
    }
    values.sort(function (a, b) { return a - b; });
    var q = function (p) { return values.length ? values[Math.min(values.length - 1, Math.floor(values.length * p))] : 0; };
    var t1 = q(0.25), t2 = q(0.5), t3 = q(0.8);
    for (var i = 0; i < cells.length; i++) {
        var s = cells[i].secs;
        cells[i].level = s <= 0 ? 0 : (s <= t1 ? 1 : (s <= t2 ? 2 : (s <= t3 ? 3 : 4)));
    }
    return { cells: cells, end: end };
};

// ---------------------------------------------------------------- the kept history

// Everything that was listened to elsewhere and brought in - from the Last.fm API,
// from an export file, from ListenBrainz - lives in one place: data\lastfm\YYYY.tsv,
// one line per listen: time, artist, title, album and, for a listen that came from
// ListenBrainz, the mark "lb". A listen is kept once:
//   the same second, artist and title                       -> the same listen;
//   two sources (Last.fm and ListenBrainz) report one play  -> their clocks may differ
//   a little, so the same artist and title within two minutes count as one.
SD.Hist = {
    dir: LZ.dataDir + 'lastfm\\',
    NEAR: 120,
    // rows: [time, artist, title, album] each. opts.src: '' (Last.fm) or 'lb';
    // opts.replace: what this source brought before is dropped first.
    // One year per timer tick; done({ added, dup, removed, min, max }) at the end.
    merge: function (rows, opts, done) {
        var src = opts.src || '', byYear = {}, years = [], res = { added: 0, dup: 0, removed: 0, min: 0, max: 0 }, i, y, self = this;
        for (i = 0; i < rows.length; i++) {
            var uts = +rows[i][0];
            if (!(uts > 0)) continue;
            y = new Date(uts * 1000).getFullYear();
            if (!byYear[y]) {
                byYear[y] = [];
                years.push(y);
            }
            byYear[y].push(rows[i]);
        }
        utils.CreateFolder(this.dir);
        if (opts.replace) {
            // years this source has nothing for any more lose its old lines as well
            var old = utils.IsFolder(this.dir) ? utils.ListFiles(this.dir).toArray() : [];
            for (i = 0; i < old.length; i++) {
                var m = /\\(\d{4})\.tsv$/i.exec(old[i]);
                if (m && !byYear[m[1]]) {
                    byYear[m[1]] = [];
                    years.push(+m[1]);
                }
            }
        }
        var next = 0;
        var step = function () {
            if (next >= years.length) {
                done(res);
                return;
            }
            self.mergeYear(years[next++], byYear, src, !!opts.replace, res);
            window.SetTimeout(step, 5);
        };
        window.SetTimeout(step, 1);
    },
    mergeYear: function (y, byYear, src, replace, res) {
        var path = this.dir + y + '.tsv', lines = LZ.readLines(path), keep = [], seen = LZ.dict(), i, p, k, ts, list, j;
        for (i = 0; i < lines.length; i++) {
            if (!lines[i]) continue;
            p = lines[i].split('\t');
            if (replace && (p[4] || '') === src) {
                res.removed++;
                continue;
            }
            ts = +p[0];
            k = LZ.lower(p[1] || '') + '\u0001' + LZ.lower(p[2] || '');
            list = seen[k] || (seen[k] = []);
            list.push(ts, p[4] || '');
            keep.push(lines[i]);
        }
        var rows = byYear[y] || [], before = keep.length;
        for (i = 0; i < rows.length; i++) {
            var r = rows[i], dup = false;
            ts = +r[0];
            var artist = LZ.clean(r[1]), title = LZ.clean(r[2]), rs = r[4] === undefined ? src : r[4];
            if (!artist && !title) continue;
            k = LZ.lower(artist) + '\u0001' + LZ.lower(title);
            list = seen[k] || (seen[k] = []);
            for (j = 0; j < list.length && !dup; j += 2) {
                if (list[j] === ts || (list[j + 1] !== rs && Math.abs(list[j] - ts) <= this.NEAR)) dup = true;
            }
            if (dup) {
                res.dup++;
                continue;
            }
            list.push(ts, rs);
            keep.push(ts + '\t' + artist + '\t' + title + '\t' + LZ.clean(r[3]) + (rs ? '\t' + rs : ''));
            if (ts > res.max) res.max = ts;
            if (!res.min || ts < res.min) res.min = ts;
        }
        res.added += keep.length - before;
        if (!keep.length) {
            if (utils.IsFile(path)) utils.RemovePath(path);
            return;
        }
        keep.sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); });
        utils.WriteTextFile(path, keep.join('\n'));
    },
    // The totals shown on the page (kept with the state of Last.fm, where they always were).
    account: function (r) {
        var st = SD.LFM.state;
        st.count = Math.max(0, (st.count || 0) + r.added - r.removed);
        if (r.min && (!st.first || r.min < st.first)) st.first = r.min;
        SD.LFM.save();
    }
};

// ---------------------------------------------------------------- history from a file

// A listening history can be brought in without any API: export it with one of the
// usual tools and put the file into data\import\. Understood are
//   CSV / TSV   with a header (artist, album, track / title / name, uts / timestamp / date ...)
//               or without one: artist, album, track, date ("07 Dec 2026 16:20", as lastfm-to-csv writes)
//   JSON        pages of the Last.fm API as they are (user.getRecentTracks), or any list of
//               entries with artist, track name and time; also listens exported from ListenBrainz
//   JSON lines  one such entry per line (.jsonl / .ndjson / .ldjson)
// Times without a zone are taken as UTC, which is what these tools write.
SD.Imp = {
    dir: LZ.dataDir + 'import\\',
    busy: false,
    msg: '',
    error: '',
    MONTHS: { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 },
    files: function () {
        if (!utils.IsFolder(this.dir)) return [];
        return utils.ListFiles(this.dir).toArray().filter(function (f) { return /\.(csv|tsv|txt|json|jsonl|ndjson|ldjson)$/i.test(f); }).sort();
    },
    // seconds since 1970 from what a file says, or 0
    ts: function (v) {
        if (typeof v === 'number') return v > 100000000000 ? Math.floor(v / 1000) : Math.floor(v);
        v = LZ.trim(String(v === undefined || v === null ? '' : v));
        if (/^\d{9,10}$/.test(v)) return +v;
        if (/^\d{12,13}$/.test(v)) return Math.floor(+v / 1000);
        var m = /^(\d{1,2}) ([A-Za-z]{3})[a-z]*\.? (\d{4}),? +(\d{1,2}):(\d\d)(?::(\d\d))?$/.exec(v);
        if (m) {
            var mon = this.MONTHS[m[2].toLowerCase()];
            if (mon === undefined) return 0;
            return Math.floor(Date.UTC(+m[3], mon, +m[1], +m[4], +m[5], +(m[6] || 0)) / 1000);
        }
        // "07.12.2026 16:20" (day first, as a spreadsheet in Europe writes it)
        m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}),? +(\d{1,2}):(\d\d)(?::(\d\d))?$/.exec(v);
        if (m && +m[2] >= 1 && +m[2] <= 12) return Math.floor(Date.UTC(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)) / 1000);
        m = /^(\d{4})-(\d\d)-(\d\d)[T ](\d\d):(\d\d)(?::(\d\d))?(?:\.\d+)? ?(Z|UTC|[+-]\d\d:?\d\d)?$/.exec(v);
        if (m) {
            var t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) / 1000, z = m[7];
            if (z && z !== 'Z' && z !== 'UTC') {
                var off = (+z.substr(1, 2)) * 3600 + (+z.substr(z.length - 2)) * 60;
                t += z.charAt(0) === '-' ? off : -off;
            }
            return Math.floor(t);
        }
        return 0;
    },
    str: function (v) {
        if (v === undefined || v === null) return '';
        if (typeof v === 'string') return v;
        if (typeof v === 'number') return String(v);
        if (typeof v === 'object') return this.str(v['#text'] !== undefined ? v['#text'] : (v.name !== undefined ? v.name : (v.title !== undefined ? v.title : '')));
        return '';
    },
    first: function (o, names) {
        for (var i = 0; i < names.length; i++) {
            var v = o[names[i]];
            if (v !== undefined && v !== null && v !== '') return v;
        }
        return undefined;
    },
    // One entry of a JSON file as [time, artist, title, album, source], or null when it is not a listen.
    fromObject: function (o) {
        var tm = o.track_metadata;
        if (tm && typeof tm === 'object' && o.listened_at) {
            return [this.ts(o.listened_at), this.str(tm.artist_name), this.str(tm.track_name), this.str(tm.release_name), 'lb'];
        }
        if (o['@attr'] && o['@attr'].nowplaying) return null;
        var artist = this.str(this.first(o, ['artist', 'artist_name', 'artistName', 'artist_text', 'creator']));
        var title = this.str(this.first(o, ['name', 'track', 'title', 'track_name', 'trackName', 'song']));
        if (!artist || !title) return null;
        var d = this.first(o, ['date', 'uts', 'uts_timestamp', 'date_uts', 'timestamp', 'time', 'played_at', 'datetime', 'listened_at']), t = 0;
        if (d !== null && typeof d === 'object') t = this.ts(d.uts !== undefined ? d.uts : d['#text']);
        else t = this.ts(d);
        if (!t) return null;
        return [t, artist, title, this.str(this.first(o, ['album', 'album_name', 'albumName', 'album_text', 'release', 'release_name'])), ''];
    },
    // Every listen found anywhere inside a parsed JSON document.
    walk: function (root, out) {
        var stack = [root];
        while (stack.length) {
            var o = stack.pop(), i;
            if (o === null || typeof o !== 'object') continue;
            if (o instanceof Array) {
                for (i = o.length - 1; i >= 0; i--) stack.push(o[i]);
                continue;
            }
            var row = this.fromObject(o);
            if (row) {
                out.push(row);
                continue;
            }
            for (var k in o) if (o.hasOwnProperty(k) && o[k] !== null && typeof o[k] === 'object') stack.push(o[k]);
        }
    },
    // One line of a CSV file as its fields (quotes understood).
    split: function (line, sep) {
        if (line.indexOf('"') < 0) return line.split(sep);
        var out = [], cur = '', q = false;
        for (var i = 0; i < line.length; i++) {
            var ch = line.charAt(i);
            if (q) {
                if (ch === '"') {
                    if (line.charAt(i + 1) === '"') {
                        cur += '"';
                        i++;
                    } else {
                        q = false;
                    }
                } else {
                    cur += ch;
                }
            } else if (ch === '"') {
                q = true;
            } else if (ch === sep) {
                out.push(cur);
                cur = '';
            } else {
                cur += ch;
            }
        }
        out.push(cur);
        return out;
    },
    // Which column holds what: { a, t, al, d } (column numbers, -1: none) and whether the first line is a header.
    columns: function (first, sep) {
        var f = this.split(first, sep), i, n = f.length, map = { a: -1, t: -1, al: -1, d: -1, uts: -1, header: false };
        for (i = 0; i < n; i++) {
            var h = LZ.lower(LZ.trim(f[i])).replace(/[ _\-]+/g, '');
            if (/^(artist|artistname|artisttext|creator)$/.test(h)) map.a = i;
            else if (/^(track|title|name|song|trackname|tracktitle|songname|songtitle)$/.test(h)) map.t = i;
            else if (/^(album|albumname|albumtitle|albumtext|release|releasename)$/.test(h)) map.al = i;
            else if (/^(uts|utstimestamp|timestamp|dateuts|unixtime|unixtimestamp|listenedat|ts|epoch)$/.test(h)) map.uts = i;
            else if (/^(date|datetime|utctime|datetext|time|playedat|playedtime|scrobbletime|dateutc|datetimeplayed)$/.test(h)) map.d = i;
        }
        if (map.a >= 0 && map.t >= 0 && (map.uts >= 0 || map.d >= 0)) {
            map.header = true;
            if (map.uts >= 0) map.d = map.uts;
            return map;
        }
        // no header: the column that reads as a time tells which of the known layouts it is
        var d = -1;
        for (i = 0; i < n; i++) if (this.ts(f[i])) d = d < 0 ? i : d;
        map = { a: -1, t: -1, al: -1, d: d, header: false };
        if (d < 0) return null;
        if (n >= 4 && d === 3) {            // artist, album, track, date
            map.a = 0;
            map.al = 1;
            map.t = 2;
        } else if (n >= 4 && d === 0) {     // date, track, artist, album
            map.t = 1;
            map.a = 2;
            map.al = 3;
        } else if (n === 3 && d === 2) {    // artist, track, date
            map.a = 0;
            map.t = 1;
        } else if (n === 3 && d === 0) {    // date, artist, track
            map.a = 1;
            map.t = 2;
        } else {
            return null;
        }
        return map;
    },
    start: function () {
        if (this.busy) return;
        var files = this.files(), self = this;
        this.error = '';
        this.msg = '';
        if (!files.length) {
            utils.CreateFolder(this.dir);
            this.error = LZ.t('imp.noFiles');
            LZ.emit('data');
            return;
        }
        this.busy = true;
        var rows = [], bad = 0, unknown = [], fi = 0, lines = null, li = 0, map = null, sep = ',', jsonl = false;
        var now = utils.Now() + 86400;
        var take = function (row) {
            // a time before Last.fm existed, or one that is still to come, is a mistake of the file
            if (row && row[0] > 1000000000 && row[0] < now && (row[1] || row[2])) rows.push(row);
            else bad++;
        };
        var finish = function () {
            SD.Hist.merge(rows, { src: '' }, function (r) {
                SD.Hist.account(r);
                self.busy = false;
                self.msg = LZ.t('imp.done', LZ.num(r.added), LZ.num(r.dup), LZ.num(bad), files.length);
                if (unknown.length) self.error = LZ.t('imp.unknown', unknown.join(', '));
                LZ.writeJSON(LZ.dataDir + 'import-last.json', { ts: utils.Now(), msg: self.msg });
                if (r.added) SD.loadHistory();
                LZ.emit('data');
            });
        };
        var open = function () {
            var path = files[fi], name = path.replace(/^.*\\/, ''), text = LZ.readText(path), head = LZ.trim(text.substr(0, 200));
            self.msg = LZ.t('imp.reading', name, fi + 1, files.length);
            lines = null;
            jsonl = false;
            if (!head) return;
            // (bytes that are no UTF-8 come back as the replacement character: names would be kept wrong for good)
            if (text.indexOf('\uFFFD') >= 0) {
                unknown.push(name + ' (UTF-8?)');
                return;
            }
            if (head.charAt(0) === '[' || head.charAt(0) === '{') {
                var doc = null;
                try {
                    doc = JSON.parse(text);
                } catch (e) { LZ.oops(e, 'stats-data#1'); }
                if (doc !== null) {
                    var found = [];
                    self.walk(doc, found);
                    if (!found.length) unknown.push(name);
                    for (var i = 0; i < found.length; i++) take(found[i]);
                    return;
                }
                // not one document: one entry per line
                jsonl = true;
                lines = LZ.lines(text);
                li = 0;
                return;
            }
            lines = LZ.lines(text);
            li = 0;
            var firstLine = '';
            for (var k = 0; k < lines.length && !firstLine; k++) firstLine = lines[k];
            var tabs = firstLine.split('\t').length, semis = self.split(firstLine, ';').length, commas = self.split(firstLine, ',').length;
            sep = tabs >= 3 ? '\t' : (semis > commas ? ';' : ',');
            map = self.columns(firstLine, sep);
            if (!map) {
                unknown.push(name);
                lines = null;
                return;
            }
            if (map.header) li = lines.indexOf(firstLine) + 1;
        };
        var step = function () {
            var t0 = new Date().getTime();
            while (new Date().getTime() - t0 < 25) {
                if (!lines || li >= lines.length) {
                    if (fi >= files.length) {
                        finish();
                        return;
                    }
                    open();
                    fi++;
                    LZ.emit('data');
                    break;          // a file was read: the window gets its turn
                }
                for (var n = 0; n < 2000 && li < lines.length; n++, li++) {
                    var line = lines[li];
                    if (!line) continue;
                    if (jsonl) {
                        var o = null;
                        try {
                            o = JSON.parse(line);
                        } catch (e) { LZ.oops(e, 'stats-data#2'); }
                        if (o && typeof o === 'object') {
                            var got = [];
                            self.walk(o, got);
                            if (got.length) for (var g = 0; g < got.length; g++) take(got[g]);
                            else bad++;
                        } else {
                            bad++;
                        }
                        continue;
                    }
                    var f = self.split(line, sep);
                    take([self.ts(f[map.d]), LZ.trim(f[map.a] || ''), LZ.trim(f[map.t] || ''), map.al >= 0 ? LZ.trim(f[map.al] || '') : '', '']);
                }
            }
            window.SetTimeout(step, 5);
        };
        LZ.emit('data');
        window.SetTimeout(step, 1);
    }
};

// A request that gets no answer at all (JScript Panel 3 never calls back) would leave an import "running"
// until foobar2000 is started again: after a minute it is taken as failed, which tries again and then gives up.
SD.WAIT = 60000;
SD.watch = function (src) {
    var task = src.task;
    if (src.guard) window.ClearTimeout(src.guard);
    src.guard = window.SetTimeout(function () {
        src.guard = 0;
        if (src.busy && src.task === task) src.response(task, false, '', 0);
    }, SD.WAIT);
};
SD.unwatch = function (src) {
    if (src.guard) window.ClearTimeout(src.guard);
    src.guard = 0;
};
// ---------------------------------------------------------------- ListenBrainz

// The listens of a ListenBrainz user are public: a user name is all it takes, no key.
// They are read page by page from the newest back (1000 at a time, "max_ts" names
// where the next page begins) - everything for a full import, otherwise until the
// newest listen that is here already.
SD.LB = {
    statePath: LZ.dataDir + 'listenbrainz-state.json',
    tmpDir: LZ.dataDir + 'lastfm\\lb\\',
    state: null,
    task: 0,
    busy: false,
    error: '',
    retries: 0,
    load: function () {
        this.state = LZ.readJSON(this.statePath, { lastTs: 0, lastSync: 0, job: null });
        if (this.state.err && this.state.err.msg) this.error = this.state.err.msg;
    },
    save: function () {
        LZ.writeJSON(this.statePath, this.state);
    },
    configured: function () {
        return !!(LZ.cfg.listenbrainz && LZ.cfg.listenbrainz.user);
    },
    refusedLately: function () {
        var e = this.state ? this.state.err : null;
        return !!(e && utils.Now() - (e.ts || 0) < 86400);
    },
    unseen: function () {
        return !!this.error && (!this.state || this.state.ack !== this.error);
    },
    ack: function () {
        if (!this.error) return;
        this.state.ack = this.error;
        this.save();
        LZ.emit('data');
    },
    start: function (full) {
        if (this.busy) return;
        if (!this.configured()) {
            this.error = LZ.t('lb.notConfigured');
            LZ.emit('data');
            return;
        }
        var st = this.state;
        if (!st.job) {
            // another user name: what the name before brought is replaced, not mixed with the new listens
            if (st.user && st.user !== LZ.cfg.listenbrainz.user) full = true;
            st.user = LZ.cfg.listenbrainz.user;
            st.job = { full: !!full, maxTs: utils.Now() + 60, stopAt: full ? 0 : st.lastTs, page: 1, got: 0 };
            utils.RemoveFolderRecursive(this.tmpDir);
            utils.CreateFolder(LZ.dataDir + 'lastfm\\');
            utils.CreateFolder(this.tmpDir);
            this.save();
        }
        this.busy = true;
        this.error = '';
        this.retries = 0;
        this.request();
        LZ.emit('data');
    },
    request: function () {
        var j = this.state.job;
        this.task = utils.HTTPRequestAsync(window.ID, 0, 'https://api.listenbrainz.org/1/user/' + encodeURIComponent(LZ.cfg.listenbrainz.user) +
            '/listens?count=1000&max_ts=' + j.maxTs, 'lizard-foobar2000/' + LZ.VERSION);
        SD.watch(this);
    },
    fail: function (msg, definite) {
        this.busy = false;
        this.error = msg;
        if (definite) this.state.err = { msg: msg, ts: utils.Now() };
        else delete this.state.err;
        this.save();
        LZ.emit('data');
    },
    response: function (task, success, text, status) {
        if (task !== this.task || !this.busy) return;
        SD.unwatch(this);
        var self = this, data = null;
        try {
            data = JSON.parse(text);
        } catch (e) { LZ.oops(e, 'stats-data#3'); }
        var list = data && data.payload && data.payload.listens;
        if (!success || !(list instanceof Array)) {
            // "no such user" is an answer; anything else (no connection, too many requests) is tried again
            if (status === 404) {
                this.fail(LZ.t('lb.noUser', LZ.cfg.listenbrainz.user), true);
                return;
            }
            if (this.retries < 5) {
                this.retries++;
                window.SetTimeout(function () { self.request(); }, (status === 429 ? 10000 : 4000) * this.retries);
                return;
            }
            this.fail(data && data.error ? String(data.error) : LZ.t('lastfm.httpError', status), false);
            return;
        }
        this.retries = 0;
        if (this.state.err) delete this.state.err;
        if (this.state.ack) delete this.state.ack;
        var job = this.state.job, lines = [], oldest = job.maxTs, reached = false;
        for (var i = 0; i < list.length; i++) {
            var l = list[i], ts = +l.listened_at, tm = l.track_metadata || {};
            if (!(ts > 0)) continue;
            if (ts < oldest) oldest = ts;
            if (ts <= job.stopAt) {
                reached = true;
                continue;
            }
            lines.push([ts, LZ.clean(tm.artist_name), LZ.clean(tm.track_name), LZ.clean(tm.release_name)].join('\t'));
        }
        if (lines.length) utils.WriteTextFile(this.tmpDir + 'p' + ('0000' + job.page).slice(-5) + '.tsv', lines.join('\n'));
        job.got += lines.length;
        job.page++;
        // the next page: everything older than the oldest listen of this one
        var done = !list.length || reached || oldest >= job.maxTs;
        job.maxTs = oldest;
        this.save();
        LZ.emit('data');
        if (done) this.finish();
        else window.SetTimeout(function () { self.request(); }, 400);
    },
    finish: function () {
        var job = this.state.job, rows = SD.readDir(this.tmpDir), self = this;
        SD.Hist.merge(rows, { src: 'lb', replace: !!job.full }, function (r) {
            utils.RemoveFolderRecursive(self.tmpDir);
            var st = self.state;
            for (var i = 0; i < rows.length; i++) if (+rows[i][0] > st.lastTs) st.lastTs = +rows[i][0];
            st.lastSync = utils.Now();
            st.added = r.added;
            st.job = null;
            self.save();
            SD.Hist.account(r);
            self.busy = false;
            SD.loadHistory();
        });
    }
};

// ---------------------------------------------------------------- Last.fm import

// Pages are fetched one at a time (about four requests per second at most) and
// each page is saved to data\lastfm\import\ straight away, so an import can be
// resumed after foobar2000 restarts or the layout is switched.
SD.LFM = {
    statePath: LZ.dataDir + 'lastfm-state.json',
    dir: LZ.dataDir + 'lastfm\\',
    importDir: LZ.dataDir + 'lastfm\\import\\',
    state: null,
    task: 0,
    busy: false,
    error: '',
    errorCode: 0,       // the number Last.fm gave with its refusal (33: the API key needs Last.fm Pro)
    retries: 0,
    load: function () {
        this.state = LZ.readJSON(this.statePath, { lastUts: 0, count: 0, lastSync: 0, first: 0, job: null });
        // a refusal by Last.fm stays true until something changes: it is shown again without asking again
        var e = this.state.err;
        if (e && e.code) {
            this.error = e.code === 33 ? LZ.t('lastfm.proRequired') : (e.msg || '');
            this.errorCode = e.code;
        }
    },
    // A message is new until the user said "Got it" - to exactly this message; another one is new again.
    mark: function () {
        return this.errorCode + '|' + this.error;
    },
    unseen: function () {
        return !!this.error && (!this.state || this.state.ack !== this.mark());
    },
    ack: function () {
        if (!this.error) return;
        this.state.ack = this.mark();
        this.save();
        LZ.emit('data');
    },
    // Last.fm refused lately (a wrong key, no Pro ...): the automatic sync waits a day before it asks again.
    refusedLately: function () {
        var e = this.state ? this.state.err : null;
        return !!(e && e.code && utils.Now() - (e.ts || 0) < 86400);
    },
    save: function () {
        LZ.writeJSON(this.statePath, this.state);
    },
    configured: function () {
        return !!(LZ.cfg.lastfm.user && LZ.cfg.lastfm.apiKey);
    },
    // full = true: download the whole history again
    start: function (full) {
        if (this.busy) return;
        if (!this.configured()) {
            this.error = LZ.t('lastfm.notConfigured');
            LZ.emit('data');
            return;
        }
        var st = this.state;
        if (!st.job) {
            // another user name: what the name before brought is replaced, not mixed with the new scrobbles
            if (st.user && st.user !== LZ.cfg.lastfm.user) full = true;
            st.user = LZ.cfg.lastfm.user;
            st.job = { full: !!full, from: full ? 0 : st.lastUts + 1, to: utils.Now(), page: 1, pages: 0, got: 0 };
            utils.RemoveFolderRecursive(this.importDir);
            utils.CreateFolder(this.importDir);
            this.save();
        }
        this.busy = true;
        this.error = '';
        this.errorCode = 0;
        this.retries = 0;
        this.request();
        LZ.emit('data');
    },
    url: function () {
        var j = this.state.job;
        return 'https://ws.audioscrobbler.com/2.0/?method=user.getrecenttracks&format=json&limit=200' +
            '&user=' + encodeURIComponent(LZ.cfg.lastfm.user) + '&api_key=' + encodeURIComponent(LZ.cfg.lastfm.apiKey) +
            '&page=' + j.page + (j.from ? '&from=' + j.from : '') + '&to=' + j.to;
    },
    request: function () {
        this.task = utils.HTTPRequestAsync(window.ID, 0, this.url(), 'lizard-foobar2000/' + LZ.VERSION);
        SD.watch(this);
    },
    fail: function (msg, code) {
        this.busy = false;
        this.error = msg;
        this.errorCode = code || 0;
        // an answer from Last.fm itself is remembered; a failed connection is not
        if (code) this.state.err = { code: code, msg: msg, ts: utils.Now() };
        else delete this.state.err;
        this.save();
        LZ.emit('data');
    },
    response: function (task, success, text, status) {
        if (task !== this.task) return;
        SD.unwatch(this);
        var self = this, data = null;
        try {
            data = JSON.parse(text);
        } catch (e) { LZ.oops(e, 'stats-data#4'); }
        if (!success || !data || data.error) {
            var api = data && data.error ? parseInt(data.error, 10) || 0 : 0;
            // Last.fm's own answer decides: 29 = rate limit, 8/11/16 = temporary. Without one
            // (no connection, a server error) it is worth trying again as well.
            var again = api ? (api === 29 || api === 8 || api === 11 || api === 16) : true;
            if (again && this.retries < 5) {
                this.retries++;
                window.SetTimeout(function () { self.request(); }, 4000 * this.retries);
                return;
            }
            // 33: since 1 December 2026 Last.fm answers reading requests only for keys whose owner has Last.fm Pro
            this.fail(api === 33 ? LZ.t('lastfm.proRequired') : (data && data.message ? data.message : LZ.t('lastfm.httpError', status)), api);
            return;
        }
        this.retries = 0;
        if (this.state.err) delete this.state.err;
        if (this.state.ack) delete this.state.ack;       // it works again: a later refusal is news once more
        var rt = data.recenttracks || {}, attr = rt['@attr'] || {};
        var list = rt.track || [];
        if (!(list instanceof Array)) list = [list];
        var job = this.state.job, lines = [];
        job.pages = parseInt(attr.totalPages, 10) || 0;
        for (var i = 0; i < list.length; i++) {
            var t = list[i];
            if (!t.date || (t['@attr'] && t['@attr'].nowplaying)) continue;
            var artist = t.artist ? (t.artist['#text'] || t.artist.name || '') : '';
            var album = t.album ? (t.album['#text'] || '') : '';
            lines.push([t.date.uts, LZ.clean(artist), LZ.clean(t.name), LZ.clean(album)].join('\t'));
        }
        utils.WriteTextFile(this.importDir + 'p' + ('0000' + job.page).slice(-5) + '.tsv', lines.join('\n'));
        job.got += lines.length;
        job.page++;
        this.save();
        LZ.emit('data');
        if (job.page <= job.pages) {
            window.SetTimeout(function () { self.request(); }, 250);
        } else {
            this.finish();
        }
    },
    finish: function () {
        var job = this.state.job, rows = SD.readDir(this.importDir), self = this;
        // into the files of the years, without what is there already; a full import replaces what came from Last.fm before
        SD.Hist.merge(rows, { src: '', replace: !!job.full }, function (r) {
            utils.RemoveFolderRecursive(self.importDir);
            var st = self.state;
            if (r.max > st.lastUts) st.lastUts = r.max;
            st.lastSync = utils.Now();
            st.job = null;
            SD.Hist.account(r);
            self.busy = false;
            SD.loadHistory();
        });
    }
};

LZ.on('http', function (task, success, text, status) {
    SD.LFM.response(task, success, text, status);
    SD.LB.response(task, success, text, status);
});

// ---------------------------------------------------------------- the first screen, kept

// Reading the whole listening history takes a few seconds on a long history. So
// that the statistics are there the moment they are opened, the numbers of the
// first screen (this year) are kept in a small file and shown at once; the history
// is read behind them and replaces them when it is complete.
SD.FIRST = LZ.dataDir + 'stats-first.json';
SD.lite = false;        // true while what is shown comes from the kept file

SD.saveFirst = function () {
    if (SD.loading || SD.lite || SD.source === 'none') return;
    var year = new Date().getFullYear(), all = SD.computeAll(), m = SD.model(year), keep = {}, k, i;
    // only what the pages draw: the long lists of every artist and track stay out
    var skip = { artists: 1, albums: 1, tracks: 1, names: 1 };
    for (k in m) if (m.hasOwnProperty(k) && !skip[k]) keep[k] = m[k];
    keep.names = LZ.dict();
    var named = [m.topArtists, m.artistRank, m.topAlbums, m.topTracks];
    for (i = 0; i < named.length; i++) {
        for (var j = 0; named[i] && j < named[i].length; j++) keep.names[named[i][j][0]] = m.names[named[i][j][0]];
    }
    LZ.writeJSON(SD.FIRST, {
        v: 1, year: year, day: SD.dayKey(new Date()), source: SD.source, model: keep,
        all: { years: all.years, bestStreak: all.bestStreak, streak: all.streak, since: all.since, yearCounts: all.yearCounts, onThisDay: all.onThisDay }
    });
};

SD.loadFirst = function () {
    var f = LZ.dictOf(LZ.readShaped(SD.FIRST, SD.FIRST_SHAPE, null)), year = new Date().getFullYear();
    if (!f || f.v !== 1 || f.year !== year || !f.model || !f.all || !f.model.calendar) return false;
    var a = f.all;
    a.days = LZ.dict();
    a.daySecs = LZ.dict();
    a.firstArtist = LZ.dict();
    a.firstAlbum = LZ.dict();
    // "on this day" belongs to the day the file was written
    if (f.day !== SD.dayKey(new Date())) a.onThisDay = [];
    SD.all = a;
    SD.models = {};
    SD.models[year] = f.model;
    SD.source = f.source || 'local';
    SD.lite = true;
    return true;
};

SD.init = function (done) {
    SD.loadLibrary();
    SD.LFM.load();
    SD.LB.load();
    SD.loadFirst();
    SD.loadHistory(done);
};
