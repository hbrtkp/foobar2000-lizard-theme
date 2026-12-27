// lizard for foobar2000 - core
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Shared by every lizard panel: configuration, language, palette, fonts,
// drawing helpers, hit regions, album art cache and the event bus.
// JScript Panel 3 supports ECMAScript 5 only - keep this file ES5.

var LZ = {
    VERSION: '1.1.4',
    AUTHOR: 'Hubert Kapu\u015Bci\u0144ski',
    DONATE: { paypal: 'https://www.paypal.com/paypalme/hbrtkp', buycoffee: 'https://buycoffee.to/hbrtkp' },
    REPO: 'https://github.com/hbrtkp/foobar2000-lizard-theme',     // where new versions are, and where problems are reported
    root: fb.ProfilePath + 'lizard\\',
    events: {},
    tfCache: {},
    widthCache: {},
    widthCacheSize: 0,
    fontCache: {}
};
LZ.dataDir = LZ.root + 'data\\';
// Some failures are expected and passed over: a file that is not there yet, an answer that is no JSON, a
// function an older JScript Panel does not have. They leave no trace - which also hides the one that was not
// expected. With "debug": true in config.json each of them is written to the console with its place.
LZ.oops = function (e, where) {
    if (LZ.cfg && LZ.cfg.debug) console.log('lizard (debug) ' + where + ': ' + (e && e.message ? e.message : e));
};
utils.CreateFolder(LZ.dataDir);

// ---------------------------------------------------------------- basics

LZ.clamp = function (v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
};

LZ.pad2 = function (n) {
    return n < 10 ? '0' + n : '' + n;
};

LZ.clone = function (o) {
    return JSON.parse(JSON.stringify(o));
};

// Fills missing keys of target from defaults (recursively for plain objects). A value of another kind than
// its default (a text where a number belongs: a file that was damaged or written by hand) gives way to the
// default too, so that nothing further on meets a value it cannot work with.
LZ.defaults = function (target, defs) {
    if (!target || typeof target !== 'object' || target instanceof Array) target = {};
    for (var k in defs) {
        if (!defs.hasOwnProperty(k)) continue;
        var d = defs[k], t = target[k];
        if (t === undefined || t === null) {
            target[k] = LZ.clone(d);
        } else if (d !== null && d !== undefined && (typeof t !== typeof d || (t instanceof Array) !== (d instanceof Array) || (typeof t === 'number' && !isFinite(t)))) {
            target[k] = LZ.clone(d);
        } else if (typeof d === 'object' && !(d instanceof Array)) {
            LZ.defaults(t, d);
        }
    }
    return target;
};

// Whether a value read from a file is built as expected. The pattern: 'n' a number, 's' a text, 'b' yes or
// no, '?' anything; [p] a list of p; [p, q] a list that begins with a p and a q; { name: p } a table with
// these entries ({ '*': p }: every entry is a p). A file that does not fit is treated as missing - it is
// made anew - instead of failing somewhere further on.
LZ.fits = function (v, p) {
    var k, i, own = Object.prototype.hasOwnProperty;
    if (p === '?') return true;
    if (p === 'n') return typeof v === 'number' && isFinite(v);
    if (p === 's') return typeof v === 'string';
    if (p === 'b') return typeof v === 'boolean';
    if (p instanceof Array) {
        if (!(v instanceof Array)) return false;
        if (p.length === 1) {
            for (i = 0; i < v.length; i++) if (!LZ.fits(v[i], p[0])) return false;
            return true;
        }
        if (v.length < p.length) return false;
        for (i = 0; i < p.length; i++) if (!LZ.fits(v[i], p[i])) return false;
        return true;
    }
    if (!v || typeof v !== 'object' || v instanceof Array) return false;
    for (k in p) {
        if (!own.call(p, k)) continue;
        if (k === '*') {
            for (i in v) if (own.call(v, i) && !LZ.fits(v[i], p[k])) return false;
        } else if (!LZ.fits(v[k], p[k])) {
            return false;
        }
    }
    return true;
};
// A table read from a file, with only the entries that are built as expected (the others are left out).
LZ.fitting = function (table, p) {
    var out = LZ.dict(), k;
    if (!table || typeof table !== 'object' || table instanceof Array) return out;
    for (k in table) if (Object.prototype.hasOwnProperty.call(table, k) && LZ.fits(table[k], p)) out[k] = table[k];
    return out;
};
LZ.readShaped = function (path, pattern, fallback) {
    var v = LZ.readJSON(path, null);
    if (v === null || v === undefined) return fallback;
    if (LZ.fits(v, pattern)) return v;
    console.log('lizard: ' + String(path).replace(/^.*\\/, '') + ' is not built as expected and is left aside');
    return fallback;
};

// Text files are read through these two. A file may come back with Windows line
// ends or with a byte order mark in front (it depends on what wrote it), and a
// list that is compared line by line must not stumble over either.
LZ.readText = function (path) {
    var s = '';
    try {
        s = utils.ReadUTF8(path) || '';
    } catch (e) { LZ.oops(e, 'core#1'); }
    return s.charCodeAt(0) === 0xFEFF ? s.substr(1) : s;
};

LZ.lines = function (text) {
    return text ? String(text).replace(/\r\n?/g, '\n').split('\n') : [];
};

LZ.readLines = function (path) {
    return LZ.lines(LZ.readText(path));
};

// A table looked up by names that come from tags (artists, labels, genres, titles ...) must hold nothing
// of its own: an ordinary object answers to "constructor", "toString" and the like with what every object
// has, and an artist of that name was taken for one that is known already. LZ.dict() makes a table without
// any of that; LZ.has() asks whether a table (of either kind) holds a name; LZ.dictOf() turns what was read
// from a file into such tables, all the way down.
LZ.dict = function () {
    return Object.create ? Object.create(null) : {};
};
LZ.has = function (o, k) {
    return Object.prototype.hasOwnProperty.call(o, k);
};
LZ.dictOf = function (v) {
    if (!v || typeof v !== 'object') return v;
    var k, out;
    if (v instanceof Array) {
        for (k = 0; k < v.length; k++) if (v[k] && typeof v[k] === 'object') v[k] = LZ.dictOf(v[k]);
        return v;
    }
    out = LZ.dict();
    for (k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = v[k] && typeof v[k] === 'object' ? LZ.dictOf(v[k]) : v[k];
    return out;
};

LZ.readJSON = function (path, fallback) {
    try {
        var s = LZ.readText(path);
        return s ? JSON.parse(s) : fallback;
    } catch (e) {
        console.log('lizard: cannot parse ' + path);
        return fallback;
    }
};

LZ.writeJSON = function (path, obj) {
    return utils.WriteTextFile(path, JSON.stringify(obj));
};

LZ.clean = function (s) {
    // Removes characters that would break the tab separated data files.
    return String(s === undefined || s === null ? '' : s).replace(/[\t\r\n]+/g, ' ');
};

LZ.lower = function (s) {
    return String(s).toLowerCase();
};

// Letters with marks count as their plain letter wherever names are compared: the search ("bjork" finds
// Bjork with dots), the filters, and the order of lists - a name that begins with a Polish, Czech or French
// letter stands with its plain letter (L, S, Z, E ...), not after Z where its code would put it.
LZ.FOLD = {};
(function () {
    var groups = ['a\u00E0\u00E1\u00E2\u00E3\u00E4\u00E5\u0105\u0101', 'c\u00E7\u0107\u010D', 'd\u010F\u0111', 'e\u00E8\u00E9\u00EA\u00EB\u0119\u011B\u0113', 'g\u011F', 'i\u00EC\u00ED\u00EE\u00EF\u012B\u0131', 'l\u0142\u013E', 'n\u00F1\u0144\u0148', 'o\u00F2\u00F3\u00F4\u00F5\u00F6\u00F8\u0151\u014D', 'r\u0159', 's\u015B\u0161\u015F\u00DF', 't\u0165\u0163', 'u\u00F9\u00FA\u00FB\u00FC\u016F\u0171\u016B', 'y\u00FD\u00FF', 'z\u017A\u017C\u017E'];
    for (var g = 0; g < groups.length; g++) for (var k = 1; k < groups[g].length; k++) LZ.FOLD[groups[g].charAt(k)] = groups[g].charAt(0);
})();
// small letters, no marks
LZ.fold = function (text) {
    var s = String(text).toLowerCase();
    if (/[^\x00-\x7F]/.test(s)) s = s.replace(/[^\x00-\x7F]/g, function (ch) { return LZ.FOLD[ch] || ch; });
    return s;
};
// The order of two names: by their plain letters; names that differ only in marks or capitals by their code,
// so that the order is always the same.
LZ.byName = function (a, b) {
    var x = LZ.fold(a), y = LZ.fold(b);
    return x < y ? -1 : (x > y ? 1 : (a < b ? -1 : (a > b ? 1 : 0)));
};

LZ.trim = function (s) {
    return String(s).replace(/^\s+|\s+$/g, '');
};

// Asks for one line of text. Returns null when the dialog was cancelled
// (utils.InputBox alone returns the default value on Cancel).
LZ.ask = function (prompt, title, value) {
    try {
        return utils.InputBox(prompt, title || 'lizard', value || '', true);
    } catch (e) {
        return null;
    }
};

LZ.tf = function (pattern) {
    var o = LZ.tfCache[pattern];
    if (!o) {
        o = fb.TitleFormat(pattern);
        LZ.tfCache[pattern] = o;
    }
    return o;
};

// ---------------------------------------------------------------- event bus

LZ.on = function (name, fn) {
    if (!LZ.events[name]) LZ.events[name] = [];
    LZ.events[name].push(fn);
};

LZ.emit = function (name, a, b, c, d, e) {
    var list = LZ.events[name];
    if (!list) return;
    for (var i = 0; i < list.length; i++) list[i](a, b, c, d, e);
};

LZ.notify = function (name, info) {
    window.NotifyOthers('lizard:' + name, info === undefined ? '' : info);
};

// The search takes the whole window. For that the top bar must know how high the
// window is, so the panels below it report their height ('row': a panel that is as
// high as the middle of the window, 'bar': the player bar). While the search is
// open the panels are squeezed and say nothing.
LZ.searchOpen = false;
LZ.reportSize = function (kind) {
    if (!LZ.searchOpen && window.Height > 1) LZ.notify('sizeIs', kind + ':' + window.Height);
};

// ---------------------------------------------------------------- configuration

LZ.DEFAULTS = {
    language: 'en',
    debug: false,                // true: failures that are passed over are written to the console (LZ.oops)
    appearance: 'auto',          // auto (follow Columns UI) | dark | light
    lightPalette: 'paper',       // paper | sand | mint | slate | contrast
    layoutMain: 'lizard',
    layoutStats: 'lizard stats',
    layoutLibrary: 'lizard library',
    lib: { view: 'albums', artist: '', genre: '', type: '', typeName: '' },   // what the library browser shows
    libGuid: '',                 // playlist the library browser plays from
    libSourceGuid: '',           // sorted autoplaylist the library browser reads from
    libSourceSort: '',
    browseGuid: '',
    browseView: '',
    browseKeepGuid: '',
    browseKeepView: '',
    visualiser: false,
    navCollapsed: false,
    windowButtons: true,         // Minimise / Close in the top bar: the window runs without the Windows title bar (UI Wizard)
    side: '',                    // what the panel on the right shows besides Now playing: queue | history | loved
    npCollapsed: false,          // the Now playing panel folded to a narrow strip
    npWidth: 380,
    libSort: 'artist',           // order of the Albums view: artist | cat | album | year, with "-" for descending
    labelSort: 'artist',         // order of the albums of one record label: the same choice
    artistSort: 'year',          // order of the albums of one artist (inside Albums / EPs / Singles): year | album | cat, with "-" for descending
    // pictures of artists, logos of labels and missing covers from MusicBrainz / Wikimedia / the Cover Art Archive /
    // Discogs (off until switched on; bg: false in the settings file keeps the fetching to the tiles on screen)
    pics: { on: false, discogs: '' },
    shuffle: false,              // lizard's shuffle: the tracks of where you are, in a random order you can see
    shuffleFrom: '',             // playlist the current shuffle was made from
    shuffleScope: '',            // what the current mix was made of: lib, playlist, history, loved, queue
    shuffleLabel: '',            // its name, for the tooltip of the shuffle button
    place: 'lib',                // what was clicked last: the library browser ('lib') or a list of the right panel ('side')
    waveform: false,             // the track as three bands instead of the thin progress bar              // seekbar drawn as a waveform that is learned while listening
    hideBars: true,              // hide foobar2000's own toolbars and status bar
    barsApplied: false,
    recentPlaylists: [],
    navWidth: 284,
    toast: { enabled: true, skipFullscreen: true, skipFocused: true, position: 'top-right', seconds: 5, launch: 'shell', launchOk: '' },
    lastfm: { user: '', apiKey: '', autoSync: true },
    listenbrainz: { user: '', autoSync: true },
    stats: { rescanDays: 7 },
    startView: 'playing',        // what a new start of foobar2000 shows: 'playing' (Now playing) or 'last' (the view that was open) - Settings
    playsV: 0,                   // 1: the play counts of foo_playcount were taken over into lizard's own counter; 2: the dates too; 3: the ratings
    sleepAt: 0,                  // sleep timer: the moment playback stops (seconds since 1970; 0: off) ...
    sleepAlbum: false,           // ... or: at the end of the album that plays
    topBy: 'albums',             // Most played is listed by 'artists', 'albums' or 'tracks'
    lovedStale: false,           // a heart was given: copies of that track are still to be looked for (LZ.Side.refresh)
    lovedGuid: '',               // kept lists of the panel on the right (LZ.Side): the loved tracks ...
    historyGuid: ''              // ... and what was heard lately
};

LZ.cfgPath = LZ.dataDir + 'config.json';
LZ.cfgKept = LZ.dataDir + 'config.bak.json';
// The settings as the file holds them. A file that cannot be read (a write that did not finish, an edit by
// hand that went wrong) must not cost every setting: it is put aside as config.damaged.json for a look, and
// the copy of the last settings that were good takes its place.
LZ.cfgRead = function () {
    var text = LZ.readText(LZ.cfgPath), o = null;
    if (!LZ.trim(text)) return {};          // a new installation: no file yet
    try {
        o = JSON.parse(text);
    } catch (e) { LZ.oops(e, 'core#2'); }
    if (o && typeof o === 'object' && !(o instanceof Array)) return o;
    var kept = LZ.readJSON(LZ.cfgKept, null);
    if (!kept || typeof kept !== 'object' || kept instanceof Array) kept = {};
    utils.WriteTextFile(LZ.dataDir + 'config.damaged.json', text);
    LZ.writeJSON(LZ.cfgPath, kept);
    console.log('lizard: config.json could not be read. It is kept as config.damaged.json; the settings of the last good copy (config.bak.json) are used.');
    return kept;
};
LZ.cfg = LZ.defaults(LZ.cfgRead(), LZ.DEFAULTS);

// Every panel has its own script engine and its own copy of the settings. A panel
// that saves therefore sends only what IT changed (compared with what it last saw),
// and the file is merged the same way. Sending the whole copy would let a panel
// with an old copy undo what another panel has just set - which is how the shuffle
// button of one panel could disagree with the other.
LZ.cfgSeen = {};
LZ.cfgMark = function () {
    for (var k in LZ.cfg) if (LZ.cfg.hasOwnProperty(k)) LZ.cfgSeen[k] = JSON.stringify(LZ.cfg[k]);
};
LZ.cfgMark();

LZ.saveCfg = function () {
    var patch = {}, n = 0, k;
    for (k in LZ.cfg) {
        if (!LZ.cfg.hasOwnProperty(k)) continue;
        var j = JSON.stringify(LZ.cfg[k]);
        if (j !== LZ.cfgSeen[k]) {
            patch[k] = LZ.cfg[k];
            LZ.cfgSeen[k] = j;
            n++;
        }
    }
    if (!n) return;
    var file = LZ.cfgRead();
    // (what was just read was good: it is the copy to fall back on, kept once per start of a panel)
    if (!LZ.cfgCopied) {
        LZ.cfgCopied = true;
        var n0 = 0;
        for (k in file) if (file.hasOwnProperty(k)) n0++;
        if (n0) LZ.writeJSON(LZ.cfgKept, file);
    }
    for (k in patch) if (patch.hasOwnProperty(k)) file[k] = patch[k];
    LZ.writeJSON(LZ.cfgPath, file);
    LZ.notify('cfg', JSON.stringify(patch));
};

// the sidebar of the first versions was narrower
if (LZ.cfg.navWidth === 240 || LZ.cfg.navWidth === 264) LZ.cfg.navWidth = 284;
// 1.0.0: the thin progress bar is the standard look; settings kept from test versions follow once
if (LZ.cfg.seekV !== 1) {
    LZ.cfg.waveform = false;
    LZ.cfg.seekV = 1;
}
// 1.1.0: Albums has the orders of a label's view; "year" of 1.0.0 meant the newest first
if (LZ.cfg.sortV !== 1) {
    if (LZ.cfg.libSort === 'year') LZ.cfg.libSort = 'year-';
    LZ.cfg.sortV = 1;
}

// Is one of these settings among the ones that changed? (no list: everything may have)
LZ.touches = function (keys, list) {
    if (!keys) return true;
    for (var i = 0; i < keys.length; i++) if (list.indexOf(keys[i]) >= 0) return true;
    return false;
};

// A panel sets its own size through the limits Columns UI respects. Setting a limit
// makes Columns UI lay the whole window out again, so it is done only when the
// value really changes - otherwise every saved setting would make the window twitch.
LZ.sized = { w: -1, lo: -1, hi: -1 };
LZ.setWidth = function (w) {
    if (LZ.sized.w === w) return;
    var grow = w > LZ.sized.w;
    LZ.sized.w = w;
    if (grow) {
        window.MaxWidth = w;
        window.MinWidth = w;
    } else {
        window.MinWidth = w;
        window.MaxWidth = w;
    }
};
// The sidebar and the panel on the right keep their width; the middle of the window gets what is left. In
// a narrow window, or at a large scale of Windows, that can be too little for the page. The panel in the
// middle says how many points it has and how many it needs ('room'); the panels at the sides then make room
// by themselves - first the right panel folds to its strip, then, if that is not enough, the sidebar becomes
// its rail of icons - and come back when there is room for them again. None of this touches the settings:
// what the user chose (folded or not) stays chosen. A panel the user opens all the same is left open.
// A brake for the case no test foresaw: a panel that has changed its width by itself five times within eight
// seconds stops doing so until foobar2000 starts again (it stays as it is; the buttons still work).
LZ.Brake = function () {
    this.at = [];
    this.locked = false;
};
LZ.Brake.prototype.ok = function () {
    if (this.locked) return false;
    var now = utils.Now();
    this.at.push(now);
    while (this.at.length && now - this.at[0] > 8) this.at.shift();
    if (this.at.length > 4) {
        this.locked = true;
        console.log('lizard: a panel kept changing its width - making room by itself is off until foobar2000 starts again');
        return false;
    }
    return true;
};
LZ.reportRoom = function (need) {
    if (window.Width > 0) LZ.notify('room', Math.round(window.Width / LZ.scale) + '|' + need);
};
LZ.setHeight = function (lo, hi) {
    if (hi === undefined) hi = lo;
    if (LZ.sized.lo === lo && LZ.sized.hi === hi) return;
    var grow = hi > LZ.sized.hi;
    LZ.sized.lo = lo;
    LZ.sized.hi = hi;
    if (grow) {
        window.MaxHeight = hi;
        window.MinHeight = lo;
    } else {
        window.MinHeight = lo;
        window.MaxHeight = hi;
    }
};

// ---------------------------------------------------------------- language

LZ.loadLang = function () {
    LZ.Len = LZ.readJSON(LZ.root + 'lang\\en.json', {});
    LZ.L = LZ.cfg.language === 'en' ? LZ.Len : LZ.readJSON(LZ.root + 'lang\\' + LZ.cfg.language + '.json', LZ.Len);
};

// LZ.t('key', arg0, arg1...) - {0}, {1} in the string are replaced by arguments.
LZ.t = function (key) {
    var s = LZ.L[key];
    if (s === undefined) s = LZ.Len[key];
    if (s === undefined) return key;
    for (var i = 1; i < arguments.length; i++) {
        s = s.split('{' + (i - 1) + '}').join(arguments[i]);
    }
    return s;
};

// LZ.tn('key', n, arg1...) - a text that carries a count: {0} is the count with its thousands separator, and when the
// count is exactly one the text of 'key.1' is taken ("1 album", not "1 albums"). A language that words its counts so
// that they fit every number ("albumow: 1") simply has no 'key.1'.
LZ.tn = function (key, n) {
    var one = key + '.1', args = [+n === 1 && (LZ.L[one] !== undefined || (LZ.L[key] === undefined && LZ.Len[one] !== undefined)) ? one : key, LZ.num(n)];
    for (var i = 2; i < arguments.length; i++) args.push(arguments[i]);
    return LZ.t.apply(null, args);
};

LZ.num = function (n) {
    n = Math.round(n);
    var neg = n < 0, s = String(Math.abs(n)), out = '';
    var sep = LZ.t('_thousands');
    while (s.length > 3) {
        out = sep + s.substr(s.length - 3) + out;
        s = s.substr(0, s.length - 3);
    }
    return (neg ? '-' : '') + s + out;
};

LZ.dec = function (n, digits) {
    return n.toFixed(digits).replace('.', LZ.t('_decimal'));
};

// 4:37, 1:12:43
LZ.dur = function (sec) {
    sec = isFinite(sec) ? Math.max(0, Math.round(sec)) : 0;
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h > 0 ? h + ':' + LZ.pad2(m) + ':' + LZ.pad2(s) : m + ':' + LZ.pad2(s);
};

// "18 h 42 m" below 100 hours, "1 041 h" above
LZ.hours = function (sec) {
    var h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
    var H = LZ.t('unit.h'), M = LZ.t('unit.min');
    if (h >= 100) return LZ.num(h) + ' ' + H;
    if (h === 0) return m + ' ' + M;
    return h + ' ' + H + ' ' + m + ' ' + M;
};

// What was typed for a time, in minutes: "90", "90 min", "1h", "1,5 h", "1h30", "1:30". 0: not a time.
LZ.minutesOf = function (text) {
    var t = LZ.trim(LZ.lower(text === undefined || text === null ? '' : text)).replace(/,/g, '.'), m;
    if ((m = /^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minut[a-z]*)?\.?$/.exec(t))) return Math.round(+m[1]);
    if ((m = /^(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hours?|g|godz[a-z]*)\.?$/.exec(t))) return Math.round(+m[1] * 60);
    if ((m = /^(\d+)\s*(?:h|hr|hrs|hours?|g|godz[a-z]*\.?|:)\s*(\d{1,2})\s*(?:m|min|mins|minut[a-z]*)?\.?$/.exec(t)) && +m[2] < 60) return +m[1] * 60 + +m[2];
    return 0;
};
// a day and a month, in the order of the language ("23 Dec" / "Dec 23")
LZ.dayLabel = function (day, month) {
    return LZ.t('dateShort', day, LZ.monthShort(month));
};
LZ.monthShort = function (i) {
    return LZ.t('monthsShort').split(',')[i];
};

LZ.weekday = function (i) {
    // 0 = Monday
    return LZ.t('weekdaysShort').split(',')[i];
};

LZ.dateLabel = function (ts) {
    var d = new Date(ts * 1000);
    return LZ.t('dateFormat', d.getDate(), LZ.monthShort(d.getMonth()), d.getFullYear());
};

// ---------------------------------------------------------------- colours

LZ.hex = function (h, alpha) {
    if (h.charAt(0) === '#') h = h.substr(1);
    var r = parseInt(h.substr(0, 2), 16), g = parseInt(h.substr(2, 2), 16), b = parseInt(h.substr(4, 2), 16);
    var a = alpha === undefined ? 255 : Math.round(alpha * 255);
    return ((a << 24) | (r << 16) | (g << 8) | b);
};

LZ.mix = function (c1, c2, t) {
    var a1 = (c1 >>> 24) & 255, r1 = (c1 >> 16) & 255, g1 = (c1 >> 8) & 255, b1 = c1 & 255;
    var a2 = (c2 >>> 24) & 255, r2 = (c2 >> 16) & 255, g2 = (c2 >> 8) & 255, b2 = c2 & 255;
    var f = function (x, y) { return Math.round(x + (y - x) * t); };
    return ((f(a1, a2) << 24) | (f(r1, r2) << 16) | (f(g1, g2) << 8) | f(b1, b2));
};

LZ.toHex = function (c) {
    var h = function (v) { v = v.toString(16); return v.length < 2 ? '0' + v : v; };
    return '#' + h((c >> 16) & 255) + h((c >> 8) & 255) + h(c & 255);
};

// Every colour some text is written in keeps a contrast of 4.5 : 1 against the panel, the header of a card and
// its own tinted chip, in each palette (test26.js measures it). "faint" is for what is not text: the thumb of a
// scrollbar, a placeholder.
LZ.PALETTES = {
    dark: {
        bg: '#0d1117', panel: '#161b22', header: '#1c2333', inset: '#0d1117', raise: '#21262d',
        border: '#30363d', borderSoft: '#262c35', text: '#c9d1d9', strong: '#e6edf3', muted: '#848b96',
        faint: '#484f58', green: '#3fb950', greenTx: '#56d364', greenBd: '#238636', blue: '#58a6ff',
        red: '#f95f58', orange: '#d29922', orangeBd: '#9e6a03', purple: '#bc8cff', cyan: '#39c5cf',
        yellow: '#e3b341', track: '#252c37',
        h0: '#1b2028', h1: '#0e4429', h2: '#006d32', h3: '#26a641', h4: '#39d353',
        tint: 0.16
    },
    light: {
        bg: '#f6f8fa', panel: '#ffffff', header: '#eef1f5', inset: '#f6f8fa', raise: '#f3f5f8',
        border: '#d0d7de', borderSoft: '#e4e8ec', text: '#1f2328', strong: '#1f2328', muted: '#5e656e',
        faint: '#afb8c1', green: '#1a7f37', greenTx: '#197834', greenBd: '#4ac26b', blue: '#0861c9',
        red: '#bf1f2b', orange: '#895c00', orangeBd: '#d4a72c', purple: '#7648ca', cyan: '#1b7c83',
        yellow: '#966a00', track: '#e4e8ec',
        h0: '#ebedf0', h1: '#9be9a8', h2: '#40c463', h3: '#30a14e', h4: '#216e39',
        tint: 0.14
    }
};

// Light palette variants.
LZ.LIGHT_VARIANTS = {
    paper: {},
    sand: { bg: '#f4efe4', panel: '#fffcf5', header: '#ece4d3', inset: '#f4efe4', raise: '#efe8da', border: '#d9ccb2', borderSoft: '#e6dcc8', text: '#2b2418', strong: '#2b2418', green: '#5f7a12', greenTx: '#577011', greenBd: '#9db547' },
    mint: { bg: '#ecf6f0', panel: '#fbfefc', header: '#dff0e6', inset: '#ecf6f0', raise: '#e5f2ea', border: '#bfdccb', borderSoft: '#d3e8db', text: '#14261c', strong: '#14261c', green: '#0f7b4a', greenTx: '#0e7647', greenBd: '#4fb985' },
    slate: { bg: '#e9edf2', panel: '#f7f9fb', header: '#dde3ea', inset: '#e9edf2', raise: '#e2e7ee', border: '#c3ccd6', borderSoft: '#d4dbe3', text: '#1c2430', strong: '#1c2430', green: '#2f7d5b', greenTx: '#2b7253', greenBd: '#6bb592' },
    contrast: { bg: '#ffffff', panel: '#ffffff', header: '#f0f0f0', inset: '#ffffff', raise: '#f0f0f0', border: '#1f2328', borderSoft: '#8c959f', text: '#000000', strong: '#000000', muted: '#3d444d', green: '#0b6b2a', greenTx: '#0b6b2a', greenBd: '#0b6b2a' }
};

LZ.isDark = function () {
    if (LZ.cfg.appearance === 'dark') return true;
    if (LZ.cfg.appearance === 'light') return false;
    return window.IsDark;
};

LZ.buildPalette = function () {
    var dark = LZ.isDark();
    var src = LZ.clone(dark ? LZ.PALETTES.dark : LZ.PALETTES.light);
    if (!dark) {
        var v = LZ.LIGHT_VARIANTS[LZ.cfg.lightPalette] || {};
        for (var k in v) if (v.hasOwnProperty(k)) src[k] = v[k];
    }
    var c = {};
    for (var key in src) {
        if (src.hasOwnProperty(key) && typeof src[key] === 'string') c[key] = LZ.hex(src[key]);
    }
    var t = src.tint;
    // Tinted backgrounds are pre-mixed with the panel colour so drawing stays cheap.
    c.greenBg = LZ.mix(c.panel, c.green, t);
    c.blueBg = LZ.mix(c.panel, c.blue, t);
    c.redBg = LZ.mix(c.panel, c.red, t);
    c.orangeBg = LZ.mix(c.panel, c.orange, t);
    c.purpleBg = LZ.mix(c.panel, c.purple, t);
    c.blueBd = LZ.mix(c.panel, c.blue, 0.5);
    c.redBd = LZ.mix(c.panel, c.red, 0.5);
    c.purpleBd = LZ.mix(c.panel, c.purple, 0.5);
    c.white = LZ.hex('#ffffff');
    c.shadow = LZ.mix(c.bg, LZ.hex('#000000'), 0.12);         // under what floats above a page: a list that opened, a card
    c.sel = LZ.mix(c.panel, c.blue, dark ? 0.14 : 0.12);
    c.hover = LZ.mix(c.panel, c.strong, dark ? 0.05 : 0.04);
    c.heat = [c.h0, c.h1, c.h2, c.h3, c.h4];
    c.series = [c.green, c.blue, c.orange, c.purple, c.red, c.cyan];
    c.dark = dark;
    LZ.c = c;
};

// ---------------------------------------------------------------- fonts

LZ.scale = window.DPI / 96;
LZ.s = function (v) {
    return Math.round(v * LZ.scale);
};

LZ.pickFont = function (list) {
    for (var i = 0; i < list.length; i++) {
        if (utils.CheckFont(list[i])) return list[i];
    }
    return list[list.length - 1];
};

LZ.FAMILY = {
    ui: LZ.pickFont(['Rubik', 'Segoe UI Variable Text', 'Segoe UI']),
    mono: LZ.pickFont(['JetBrains Mono', 'Cascadia Mono', 'Consolas']),
    icon: LZ.pickFont(['Segoe Fluent Icons', 'Segoe MDL2 Assets'])
};

// size in px at 96 DPI
LZ.font = function (size, weight, kind) {
    var key = size + '|' + (weight || 400) + '|' + (kind || 'ui');
    var f = LZ.fontCache[key];
    if (!f) {
        f = JSON.stringify({ Name: LZ.FAMILY[kind || 'ui'], Size: size * LZ.scale, Weight: weight || 400 });
        LZ.fontCache[key] = f;
    }
    return f;
};

LZ.F = {
    label: LZ.font(10.5, 500),
    small: LZ.font(11.5),
    body: LZ.font(12.5),
    nav: LZ.font(13),
    strong: LZ.font(13, 500),
    title: LZ.font(17, 500),
    h1: LZ.font(24, 600),
    mono: LZ.font(11, 400, 'mono'),
    monoS: LZ.font(10, 400, 'mono'),
    monoB: LZ.font(18, 700, 'mono'),
    monoBig: LZ.font(30, 500, 'mono')
};

// Segoe Fluent Icons / MDL2 code points
LZ.I = {
    menu: '\uE700', settings: '\uE713', search: '\uE721', play: '\uE768', pause: '\uE769', flame: '\uE945',
    prev: '\uE892', next: '\uE893', shuffle: '\uE8B1', repeat: '\uE8EE',
    repeatOne: '\uE8ED', volume: '\uE767', mute: '\uE74F', heart: '\uEB51', heartFill: '\uEB52',
    sun: '\uE706', moon: '\uE708', home: '\uE80F', album: '\uE93C', artist: '\uE77B',
    tag: '\uE8EC', folder: '\uE8B7', history: '\uE81C', list: '\uE8FD', add: '\uE710',
    chart: '\uE9D2', speaker: '\uE7F5', refresh: '\uE72C', info: '\uE946', back: '\uE72B',
    recent: '\uE823', music: '\uE8D6', star: '\uE734', starFill: '\uE735',
    eq: '\uE9E9', link: '\uE71B', copy: '\uE8C8', chevron: '\uE70D', calendar: '\uE787',
    health: '\uE95E', cloud: '\uE753', check: '\uE73E', close: '\uE711', bell: '\uEA8F', collapse: '\uE76B', expand: '\uE76C',
    tags: '\uE8EC\u200B', queue: '\uE8FD\u200B', minus: '\uE921', more: '\uE712', queueAdd: '\uE710\u200B',
    library: '\uE8F1', clock: '\uE823\u200B', user: '\uE77B\u200B',
    headphones: '\uE7F6', globe: '\uE774', cd: '\uE958', hash: '\uE8EC\u200B\u200B', wave: '\uE9E9\u200B', release: '\uE93C\u200B',
    vinyl: '\uE93C\u200B\u200B', tape: '\uE8D6\u200B', drive: '\uEDA2', stamp: '\uE8F1\u200B',
    sideClose: '\uE76C\u200B', chevronLeft: '\uE76B\u200D'
};

// ---------------------------------------------------------------- drawing

// align: 0 left, 1 right, 2 centre. Text is vertically centred, single line, trimmed.
LZ.text = function (gr, s, font, colour, x, y, w, h, align) {
    if (w <= 0 || h <= 0) return;
    gr.WriteTextSimple(String(s), font, colour, x, y, w, h, align || 0, 2, 1, 1);
};

// Top aligned, wrapping text.
LZ.para = function (gr, s, font, colour, x, y, w, h) {
    if (w <= 0 || h <= 0) return;
    gr.WriteTextSimple(String(s), font, colour, x, y, w, h, 0, 0, 0, 2);
};

LZ.width = function (s, font) {
    var key = font + s;
    var w = LZ.widthCache[key];
    if (w === undefined) {
        if (LZ.widthCacheSize > 3000) {
            LZ.widthCache = {};
            LZ.widthCacheSize = 0;
        }
        w = utils.CalcTextWidth2(String(s), font);
        LZ.widthCache[key] = w;
        LZ.widthCacheSize++;
    }
    return w;
};

// Icons: Lucide (https://lucide.dev), ISC licence - see lizard\\licenses\\LUCIDE.txt.
// Only the drawing commands are kept; size and colour are added when an icon is made.
LZ.SVG = {
    'panel-right-close': '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M15 3v18"/> <path d="m8 9 3 3-3 3"/>',
    'menu': '<line x1="4" x2="20" y1="12" y2="12"/> <line x1="4" x2="20" y1="6" y2="6"/> <line x1="4" x2="20" y1="18" y2="18"/>',
    'settings': '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/> <circle cx="12" cy="12" r="3"/>',
    'search': '<circle cx="11" cy="11" r="8"/> <path d="m21 21-4.3-4.3"/>',
    'play': '<polygon points="6 3 20 12 6 21 6 3"/>',
    'pause': '<rect x="14" y="4" width="4" height="16" rx="1"/> <rect x="6" y="4" width="4" height="16" rx="1"/>',
    'skip-back': '<polygon points="19 20 9 12 19 4 19 20"/> <line x1="5" x2="5" y1="19" y2="5"/>',
    'skip-forward': '<polygon points="5 4 15 12 5 20 5 4"/> <line x1="19" x2="19" y1="5" y2="19"/>',
    'shuffle': '<path d="M2 18h1.4c1.3 0 2.5-.6 3.3-1.7l6.1-8.6c.7-1.1 2-1.7 3.3-1.7H22"/> <path d="m18 2 4 4-4 4"/> <path d="M2 6h1.9c1.5 0 2.9.9 3.6 2.2"/> <path d="M22 18h-5.9c-1.3 0-2.6-.7-3.3-1.8l-.5-.8"/> <path d="m18 14 4 4-4 4"/>',
    'repeat': '<path d="m17 2 4 4-4 4"/> <path d="M3 11v-1a4 4 0 0 1 4-4h14"/> <path d="m7 22-4-4 4-4"/> <path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    'repeat-1': '<path d="m17 2 4 4-4 4"/> <path d="M3 11v-1a4 4 0 0 1 4-4h14"/> <path d="m7 22-4-4 4-4"/> <path d="M21 13v1a4 4 0 0 1-4 4H3"/> <path d="M11 10h1v4"/>',
    'volume-2': '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/> <path d="M16 9a5 5 0 0 1 0 6"/> <path d="M19.364 18.364a9 9 0 0 0 0-12.728"/>',
    'volume-x': '<path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/> <line x1="22" x2="16" y1="9" y2="15"/> <line x1="16" x2="22" y1="9" y2="15"/>',
    'flame': '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    'heart': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
    'sun': '<circle cx="12" cy="12" r="4"/> <path d="M12 2v2"/> <path d="M12 20v2"/> <path d="m4.93 4.93 1.41 1.41"/> <path d="m17.66 17.66 1.41 1.41"/> <path d="M2 12h2"/> <path d="M20 12h2"/> <path d="m6.34 17.66-1.41 1.41"/> <path d="m19.07 4.93-1.41 1.41"/>',
    'moon': '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
    'audio-lines': '<path d="M2 10v3"/> <path d="M6 6v11"/> <path d="M10 3v18"/> <path d="M14 8v7"/> <path d="M18 5v13"/> <path d="M22 10v3"/>',
    'disc-3': '<circle cx="12" cy="12" r="10"/> <path d="M6 12c0-1.7.7-3.2 1.8-4.2"/> <circle cx="12" cy="12" r="2"/> <path d="M18 12c0 1.7-.7 3.2-1.8 4.2"/>',
    'mic-vocal': '<path d="m11 7.601-5.994 8.19a1 1 0 0 0 .1 1.298l.817.818a1 1 0 0 0 1.314.087L15.09 12"/> <path d="M16.5 21.174C15.5 20.5 14.372 20 13 20c-2.058 0-3.928 2.356-6 2-2.072-.356-2.775-3.369-1.5-4.5"/> <circle cx="16" cy="7" r="5"/>',
    'tag': '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/> <circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
    'tags': '<path d="m15 5 6.3 6.3a2.4 2.4 0 0 1 0 3.4L17 19"/> <path d="M9.586 5.586A2 2 0 0 0 8.172 5H3a1 1 0 0 0-1 1v5.172a2 2 0 0 0 .586 1.414L8.29 18.29a2.426 2.426 0 0 0 3.42 0l3.58-3.58a2.426 2.426 0 0 0 0-3.42z"/> <circle cx="6.5" cy="9.5" r=".5" fill="currentColor"/>',
    'folder-open': '<path d="m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2"/>',
    'history': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/> <path d="M3 3v5h5"/> <path d="M12 7v5l4 2"/>',
    'list-music': '<path d="M21 15V6"/> <path d="M18.5 18a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z"/> <path d="M12 12H3"/> <path d="M16 6H3"/> <path d="M12 18H3"/>',
    'list-ordered': '<line x1="10" x2="21" y1="6" y2="6"/> <line x1="10" x2="21" y1="12" y2="12"/> <line x1="10" x2="21" y1="18" y2="18"/> <path d="M4 6h1v4"/> <path d="M4 10h2"/> <path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/>',
    'plus': '<path d="M5 12h14"/> <path d="M12 5v14"/>',
    'chart-column': '<path d="M3 3v16a2 2 0 0 0 2 2h16"/> <path d="M18 17V9"/> <path d="M13 17V5"/> <path d="M8 17v-3"/>',
    'monitor-speaker': '<path d="M5.5 20H8"/> <path d="M17 9h.01"/> <rect width="10" height="16" x="12" y="4" rx="2"/> <path d="M8 6H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h4"/> <circle cx="17" cy="15" r="1"/>',
    'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/> <path d="M21 3v5h-5"/> <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/> <path d="M8 16H3v5"/>',
    'info': '<circle cx="12" cy="12" r="10"/> <path d="M12 16v-4"/> <path d="M12 8h.01"/>',
    'arrow-left': '<path d="m12 19-7-7 7-7"/> <path d="M19 12H5"/>',
    'sparkles': '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/> <path d="M20 3v4"/> <path d="M22 5h-4"/> <path d="M4 17v2"/> <path d="M5 18H3"/>',
    'music': '<path d="M9 18V5l12-2v13"/> <circle cx="6" cy="18" r="3"/> <circle cx="18" cy="16" r="3"/>',
    'star': '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
    'link': '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/> <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
    'copy': '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
    'chevron-right': '<path d="m9 18 6-6-6-6"/>',
    'chevron-left': '<path d="m15 18-6-6 6-6"/>',
    'calendar': '<path d="M8 2v4"/> <path d="M16 2v4"/> <rect width="18" height="18" x="3" y="4" rx="2"/> <path d="M3 10h18"/>',
    'heart-pulse': '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/> <path d="M3.22 12H9.5l.5-1 2 4.5 2-7 1.5 3.5h5.27"/>',
    'cloud': '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
    'check': '<path d="M20 6 9 17l-5-5"/>',
    'x': '<path d="M18 6 6 18"/> <path d="m6 6 12 12"/>',
    'bell': '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/> <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    'panel-left-close': '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M9 3v18"/> <path d="m16 15-3-3 3-3"/>',
    'panel-left-open': '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M9 3v18"/> <path d="m14 9 3 3-3 3"/>',
    'minus': '<path d="M5 12h14"/>',
    'ellipsis': '<circle cx="12" cy="12" r="1"/> <circle cx="19" cy="12" r="1"/> <circle cx="5" cy="12" r="1"/>',
    'list-plus': '<path d="M11 12H3"/> <path d="M16 6H3"/> <path d="M16 18H3"/> <path d="M18 9v6"/> <path d="M21 12h-6"/>',
    'library': '<path d="m16 6 4 14"/> <path d="M12 6v14"/> <path d="M8 8v12"/> <path d="M4 4v16"/>',
    'clock': '<circle cx="12" cy="12" r="10"/> <polyline points="12 6 12 12 16 14"/>',
    'headphones': '<path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/>',
    'globe': '<circle cx="12" cy="12" r="10"/> <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/> <path d="M2 12h20"/>',
    'disc': '<circle cx="12" cy="12" r="10"/> <circle cx="12" cy="12" r="2"/>',
    'stamp': '<path d="M5 22h14"/> <path d="M19.27 13.73A2.5 2.5 0 0 0 17.5 13h-11A2.5 2.5 0 0 0 4 15.5V17a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-1.5c0-.66-.26-1.3-.73-1.77Z"/> <path d="M14 13V8.5C14 7 15 7 15 5a3 3 0 0 0-3-3c-1.66 0-3 1-3 3s1 2 1 3.5V13"/>',
    'hash': '<line x1="4" x2="20" y1="9" y2="9"/> <line x1="4" x2="20" y1="15" y2="15"/> <line x1="10" x2="8" y1="3" y2="21"/> <line x1="16" x2="14" y1="3" y2="21"/>',
    'audio-waveform': '<path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/>',
    'disc-album': '<rect width="18" height="18" x="3" y="3" rx="2"/> <circle cx="12" cy="12" r="5"/> <path d="M12 12h.01"/>',
    'cassette-tape': '<rect width="20" height="16" x="2" y="4" rx="2"/> <circle cx="8" cy="10" r="2"/> <path d="M8 12h8"/> <circle cx="16" cy="10" r="2"/> <path d="m6 20 .7-2.9A1.4 1.4 0 0 1 8.1 16h7.8a1.4 1.4 0 0 1 1.4 1l.7 3"/>',
    'hard-drive': '<line x1="22" x2="2" y1="12" y2="12"/> <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/> <line x1="6" x2="6.01" y1="16" y2="16"/> <line x1="10" x2="10.01" y1="16" y2="16"/>',
    'user': '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/> <circle cx="12" cy="7" r="4"/>'
};

// Which drawing stands for which icon of the theme (the keys are the characters
// of the Windows icon font, which stays as the fallback).
LZ.ICONS = {};
(function () {
    var map = { menu: 'menu', settings: 'settings', search: 'search', play: 'play', pause: 'pause', prev: 'skip-back', next: 'skip-forward',
        shuffle: 'shuffle', repeat: 'repeat', repeatOne: 'repeat-1', volume: 'volume-2', mute: 'volume-x', heart: 'heart',
        heartFill: 'heart', sun: 'sun', moon: 'moon', home: 'audio-lines', album: 'disc-3', artist: 'mic-vocal', tag: 'tag', folder: 'folder-open',
        history: 'history', list: 'list-music', add: 'plus', chart: 'chart-column', speaker: 'monitor-speaker', refresh: 'refresh-cw', info: 'info',
        back: 'arrow-left', recent: 'sparkles', music: 'music', star: 'star', starFill: 'star', eq: 'audio-lines', link: 'link', copy: 'copy',
        chevron: 'chevron-right', calendar: 'calendar', health: 'heart-pulse', cloud: 'cloud', check: 'check', close: 'x', bell: 'bell',
        collapse: 'panel-left-close', expand: 'panel-left-open', tags: 'tags', queue: 'list-ordered', minus: 'minus', more: 'ellipsis',
        queueAdd: 'list-plus', library: 'library', clock: 'clock', user: 'user', flame: 'flame',
        sideClose: 'panel-right-close', chevronLeft: 'chevron-left',
        headphones: 'headphones', globe: 'globe', cd: 'disc', hash: 'hash', wave: 'audio-waveform', release: 'disc-album', vinyl: 'disc-3',
        tape: 'cassette-tape', drive: 'hard-drive', stamp: 'stamp' };
    for (var k in map) if (LZ.has(map, k) && LZ.I[k]) LZ.ICONS[LZ.I[k]] = map[k];
    LZ.ICONS['\uE76C'] = 'chevron-right';
})();

// Icons are drawn from the SVG data above, once per size and colour, and kept.
// If the SVG reader is not available the Windows icon font is used instead.
LZ.svgCache = {};
LZ.svgCount = 0;
LZ.svgOK = true;
LZ.svgImage = function (name, px, colour, filled, stroke) {
    var hex = LZ.toHex(colour), k = name + '|' + px + '|' + hex + (filled ? 'f' : '') + stroke;
    var img = LZ.svgCache[k];
    if (img === undefined) {
        if (LZ.svgCount > 500) {
            for (var old in LZ.svgCache) if (LZ.svgCache.hasOwnProperty(old) && LZ.svgCache[old]) LZ.svgCache[old].Dispose();
            LZ.svgCache = {};
            LZ.svgCount = 0;
        }
        img = null;
        try {
            img = utils.LoadSVG('<svg xmlns="http://www.w3.org/2000/svg" width="' + px + '" height="' + px + '" viewBox="0 0 24 24" fill="' +
                (filled ? hex : 'none') + '" stroke="' + hex + '" stroke-width="' + stroke + '" stroke-linecap="round" stroke-linejoin="round">' + LZ.SVG[name] + '</svg>') || null;
        } catch (e) { LZ.oops(e, 'core#3'); }
        LZ.svgCache[k] = img;
        LZ.svgCount++;
    }
    return img;
};

// size is the size the icon font would use (points); bold draws a heavier line
LZ.icon = function (gr, glyph, size, colour, x, y, w, h, bold) {
    var name = LZ.svgOK ? LZ.ICONS[glyph] : '';
    if (name) {
        var px = Math.round(size * 1.5 * LZ.scale);
        var img = LZ.svgImage(name, px, colour, glyph === LZ.I.heartFill || glyph === LZ.I.starFill, bold ? 2.4 : 1.9);
        if (img) {
            gr.DrawImage(img, Math.round(x + (w - px) / 2), Math.round(y + (h - px) / 2), px, px, 0, 0, img.Width, img.Height);
            return;
        }
        LZ.svgOK = false;
    }
    gr.WriteTextSimple(glyph, LZ.font(size, 400, 'icon'), colour, x, y, w, h, 2, 2, 1, 0);
    if (bold) gr.WriteTextSimple(glyph, LZ.font(size, 400, 'icon'), colour, x + LZ.s(0.7), y, w, h, 2, 2, 1, 0);
};

LZ.rrect = function (gr, x, y, w, h, r, fill, stroke) {
    if (w <= 0 || h <= 0) return;
    if (fill !== null && fill !== undefined) gr.FillRoundedRectangle(x, y, w, h, r, r, fill);
    if (stroke !== null && stroke !== undefined) gr.DrawRoundedRectangle(x + 0.5, y + 0.5, w - 1, h - 1, r, r, 1, stroke);
};

LZ.dot = function (gr, cx, cy, r, colour) {
    gr.FillEllipse(cx, cy, r, r, colour);
};

// Kinds: g green, b blue, y orange, r red, p purple (genre), n neutral
LZ.chipColours = function (kind) {
    var c = LZ.c;
    switch (kind) {
    case 'g': return [c.green, c.greenBg, c.greenBd];
    case 'b': return [c.blue, c.blueBg, c.blueBd];
    case 'y': return [c.orange, c.orangeBg, c.orangeBd];
    case 'r': return [c.red, c.redBg, c.redBd];
    case 'p': return [c.purple, c.purpleBg, c.purpleBd];
    default: return [c.muted, null, c.border];
    }
};

LZ.chipWidth = function (text, font) {
    return Math.ceil(LZ.width(text, font || LZ.F.monoS)) + LZ.s(12);
};

// Draws a small rounded chip and returns its width. With max given the chip is never wider
// than that: its text is cut short with dots, and a chip with no room left is not drawn (0).
LZ.chip = function (gr, text, x, y, kind, font, pill, max) {
    font = font || LZ.F.monoS;
    var col = LZ.chipColours(kind);
    var full = LZ.chipWidth(text, font), w = max === undefined ? full : Math.min(full, Math.floor(max)), h = LZ.s(18);
    if (w < LZ.s(24) && w < full) return 0;
    LZ.rrect(gr, x, y, w, h, pill ? h / 2 : LZ.s(5), col[1], col[2]);
    if (w < full) LZ.text(gr, text, font, col[0], x + LZ.s(6), y, w - LZ.s(10), h, 0);
    else LZ.text(gr, text, font, col[0], x, y, w, h, 2);
    return w;
};

// A chip with a small icon in front of the text. Returns its width; draws nothing when x is null (to measure).
LZ.chipIcon = function (gr, glyph, text, x, y, kind) {
    var s = LZ.s, col = LZ.chipColours(kind), font = LZ.F.monoS, h = s(20), w = Math.ceil(LZ.width(text, font)) + s(29);
    if (x === null) return w;
    LZ.rrect(gr, x, y - s(1), w, h, s(5), col[1], col[2]);
    LZ.icon(gr, glyph, 8, col[0], x + s(5), y - s(1), s(14), h);
    LZ.text(gr, text, font, col[0], x + s(22), y - s(1), w - s(26), h, 0);
    return w;
};

// The one scrollbar of the theme: a 6 px track with a rounded thumb. x is the left edge
// of the track, y / h the track, offset / max where the content is. Returns the thumb
// as [top, height] (the library browser lets it be dragged).
LZ.scrollbar = function (gr, x, y, h, view, total, offset, hot) {
    var s = LZ.s, c = LZ.c;
    if (!(total > view) || h <= 0) return null;
    var th = Math.min(h, Math.max(s(30), h * view / total)), max = total - view;
    var ty = y + (h - th) * LZ.clamp(offset / max, 0, 1);
    LZ.rrect(gr, x, y, s(6), h, s(3), c.track, null);
    LZ.rrect(gr, x, ty, s(6), th, s(3), hot ? c.green : c.faint, null);
    return [ty, th];
};

// Width of a side panel folded to a strip (the same left and right).
LZ.RAIL_W = 58;

// Header of a folded side panel: the strip of the card header with the dot in the middle.
LZ.railHeader = function (gr, x, y, w, dotColour) {
    var h = LZ.s(38), c = LZ.c;
    gr.PushLayer(x + 1, y + 1, w - 2, h);
    LZ.rrect(gr, x + 1, y + 1, w - 2, h + LZ.s(10), LZ.s(7), c.header, null);
    gr.PopLayer();
    gr.DrawLine(x + 1, y + h + 0.5, x + w - 1, y + h + 0.5, 1, c.border);
    LZ.dot(gr, x + w / 2, y + h / 2, LZ.s(3.5), dotColour === undefined ? c.green : dotColour);
    return h;
};

LZ.card = function (gr, x, y, w, h) {
    LZ.rrect(gr, x, y, w, h, LZ.s(8), LZ.c.panel, LZ.c.border);
};

// Card header strip: green dot + label, returns the header height.
LZ.cardHeader = function (gr, x, y, w, label, dotColour) {
    var h = LZ.s(38), c = LZ.c;
    // the fill is inset by one pixel and has its own (smaller) corner radius, so
    // it never paints over the rounded border of the card
    gr.PushLayer(x + 1, y + 1, w - 2, h);
    LZ.rrect(gr, x + 1, y + 1, w - 2, h + LZ.s(10), LZ.s(7), c.header, null);
    gr.PopLayer();
    gr.DrawLine(x + 1, y + h + 0.5, x + w - 1, y + h + 0.5, 1, c.border);
    LZ.dot(gr, x + LZ.s(18), y + h / 2, LZ.s(3.5), dotColour === undefined ? c.green : dotColour);
    LZ.text(gr, String(label).toUpperCase(), LZ.F.label, c.muted, x + LZ.s(28), y, w - LZ.s(40), h, 0);
    return h;
};

// ---------------------------------------------------------------- About lizard
// The window foobar2000 has for a message shows plain text: an address in it cannot be clicked. So About is
// drawn by the theme - by the Now playing panel, or by Statistics in the layout that has no such panel -
// and its addresses are rows that open their page. A layout with neither falls back on the plain window.
LZ.About = {
    host: null,                  // the panel that can show it puts here the function that opens it
    timer: 0,
    links: function () {
        return [['about.project', 'GitHub', LZ.REPO], ['about.support', 'PayPal', LZ.DONATE.paypal], ['', 'BuyCoffee', LZ.DONATE.buycoffee]];
    },
    plain: function () {
        utils.ShowPopupMessage(LZ.t('about', LZ.VERSION, LZ.AUTHOR, LZ.DONATE.paypal, LZ.DONATE.buycoffee, LZ.REPO), 'lizard');
    },
    // Chosen in the settings menu of any panel.
    ask: function () {
        if (LZ.About.host) {
            LZ.About.host();
            return;
        }
        if (LZ.About.timer) window.ClearTimeout(LZ.About.timer);
        LZ.About.timer = window.SetTimeout(function () {
            LZ.About.timer = 0;
            LZ.About.plain();
        }, 250);
        LZ.notify('aboutOpen');
    },
    open: function (url) {
        try {
            utils.Run(url);
        } catch (e) {
            console.log('lizard: cannot open ' + url + ': ' + e.message);
        }
    },
    height: function () {
        return LZ.s(436);
    },
    // Drawn into the given rectangle with the click areas of the panel; close is what its button does.
    paint: function (gr, hit, x0, y0, cw, ch, close) {
        var c = LZ.c, s = LZ.s, links = LZ.About.links(), i;
        var hh = LZ.cardHeader(gr, x0, y0, cw, LZ.t('settings.about', LZ.VERSION));
        var bx = x0 + cw - s(36), by = y0 + (hh - s(26)) / 2;
        if (hit.hover === 'abclose') LZ.rrect(gr, bx, by, s(26), s(26), s(6), c.hover, null);
        LZ.icon(gr, LZ.I.close, 9, c.muted, bx, by, s(26), s(26));
        hit.add('abclose', bx, by, s(26), s(26), { click: close, tip: LZ.t('pick.close') });
        var top = y0 + hh + s(8), boxH = ch - hh - s(16);
        if (boxH <= s(4) || cw <= s(60)) return;        // (no room at all: the header and its button alone)
        LZ.rrect(gr, x0 + s(8), top, cw - s(16), boxH, s(8), c.panel, c.border);
        var x = x0 + s(8) + s(14), w = cw - s(16) - s(28), y = top + s(12);
        gr.PushLayer(x0 + s(9), top + 1, cw - s(18), boxH - 2);
        hit.within(top + 1, top + boxH - 1);
        // A low panel (a small window, a large scale of Windows) has no room for all of it. What goes first is what
        // is only read - the line about the data folder, then the rights, then the headings of the addresses and
        // some air - so that the three addresses, which are what one comes here to click, always fit.
        var labels = 0;
        for (i = 0; i < links.length; i++) if (links[i][0]) labels++;
        var rows = function (h) { return links.length * (h + s(4)); };
        var need = [s(12) + s(58) + s(52) + labels * s(24) + rows(s(48)) + s(40), s(12) + s(58) + s(52) + labels * s(24) + rows(s(48)), s(12) + s(58) + labels * s(24) + rows(s(48)), s(12) + s(58) + rows(s(40))];
        var tight = 0;
        while (tight < 3 && need[tight] > boxH) tight++;
        var name = 'lizard ' + LZ.VERSION, nw = Math.ceil(LZ.width(name, LZ.F.title));
        LZ.text(gr, name, LZ.F.title, c.strong, x, y, w, s(30), 0);
        LZ.text(gr, LZ.t('about.for'), LZ.F.small, c.muted, x + nw + s(8), y + s(3), w - nw - s(8), s(30), 0);
        y += s(34);
        LZ.text(gr, LZ.t('about.author', LZ.AUTHOR), LZ.F.body, c.strong, x, y, w, s(22), 0);
        y += s(24);
        if (tight < 2) {
            LZ.para(gr, LZ.t('about.rights', LZ.AUTHOR) + ' ' + LZ.t('about.free'), LZ.F.small, c.muted, x, y, w, s(48));
            y += s(52);
        }
        for (i = 0; i < links.length; i++) {
            if (links[i][0] && tight < 3) {
                LZ.text(gr, LZ.t(links[i][0]).toUpperCase(), LZ.F.label, c.muted, x, y, w, s(24), 0);
                y += s(24);
            }
            // a row for each address: a click opens the page in the browser
            var id = 'ablink' + i, hov = hit.hover === id, rh = tight < 3 ? s(48) : s(40), bs = tight < 3 ? s(34) : s(28), url = links[i][2];
            LZ.rrect(gr, x - s(6), y + s(1), w + s(12), rh - s(2), s(8), hov ? c.hover : c.raise, hov ? c.greenBd : c.border);
            LZ.rrect(gr, x, y + (rh - bs) / 2, bs, bs, s(8), c.panel, c.border);
            LZ.icon(gr, LZ.I.link, 11, hov ? c.green : c.muted, x, y + (rh - bs) / 2, bs, bs);
            LZ.text(gr, links[i][1], LZ.F.body, c.strong, x + bs + s(10), y + (tight < 3 ? s(6) : s(3)), w - bs - s(14), s(18), 0);
            LZ.text(gr, url.replace(/^https?:\/\/(www\.)?/, ''), LZ.F.small, hov ? c.green : c.greenTx, x + bs + s(10), y + (tight < 3 ? s(24) : s(20)), w - bs - s(14), s(18), 0);
            hit.add(id, x - s(6), y, w + s(12), rh, { click: (function (u) { return function () { LZ.About.open(u); }; })(url), tip: LZ.t('about.open', url) });
            y += rh + s(4);
        }
        y += s(6);
        if (tight < 1) LZ.para(gr, LZ.t('about.data'), LZ.F.small, c.muted, x, y, w, s(34));
        hit.within();
        gr.PopLayer();
    }
};
LZ.on('notify', function (name) {
    // the panel that shows About has answered: no need for the plain window
    if (name === 'aboutAck' && LZ.About.timer) {
        window.ClearTimeout(LZ.About.timer);
        LZ.About.timer = 0;
    }
});

// Album art placeholder
LZ.noArt = function (gr, x, y, w, h) {
    LZ.rrect(gr, x, y, w, h, LZ.s(6), LZ.c.header, LZ.c.border);
    LZ.icon(gr, LZ.I.music, Math.max(10, Math.round(w / LZ.scale / 3)), LZ.c.faint, x, y, w, h);
};

// Draws an image centre-cropped into a square box.
LZ.cover = function (gr, img, x, y, w, h) {
    if (!img) {
        LZ.noArt(gr, x, y, w, h);
        return;
    }
    var iw = img.Width, ih = img.Height, s = Math.min(iw, ih);
    gr.DrawImage(img, x, y, w, h, (iw - s) / 2, (ih - s) / 2, s, s);
    gr.DrawRectangle(x + 0.5, y + 0.5, w - 1, h - 1, 1, LZ.c.border);
};

// ---------------------------------------------------------------- text editing

// One line of text with a caret. Shared by the inline name field and the search
// field: typing, Backspace / Delete, Left / Right (with Ctrl: by word), Home /
// End, Ctrl+A / C / X / V, and a mouse click that puts the caret where you click.
LZ.Edit = function (text, max) {
    this.text = text || '';
    this.caret = this.text.length;
    this.all = !!text;          // everything selected: typing replaces it
    this.max = max || 200;
    this.scroll = 0;
    this.tx = 0;                // where the text started when it was last drawn
};

LZ.Edit.prototype.insert = function (str) {
    if (this.all) {
        this.text = '';
        this.caret = 0;
        this.all = false;
    }
    str = str.substr(0, Math.max(0, this.max - this.text.length));
    // (the text is full: half an emoji is not taken)
    if (/[\uD800-\uDBFF]$/.test(str) && this.text.length + str.length >= this.max) str = str.substr(0, str.length - 1);
    if (/^[\uDC00-\uDFFF]/.test(str) && !/[\uD800-\uDBFF]$/.test(this.text.substr(0, this.caret))) str = str.substr(1);
    this.text = this.text.substr(0, this.caret) + str + this.text.substr(this.caret);
    this.caret += str.length;
};

// One character back (-1) or on (1) from position i. The two halves an emoji is made of are one character.
LZ.Edit.prototype.next = function (i, dir) {
    var t = this.text, j = i + dir, hi = /[\uD800-\uDBFF]/, lo = /[\uDC00-\uDFFF]/;
    if (dir < 0 && j > 0 && lo.test(t.charAt(j)) && hi.test(t.charAt(j - 1))) j--;
    if (dir > 0 && j < t.length && hi.test(t.charAt(i)) && lo.test(t.charAt(j))) j++;
    return Math.max(0, Math.min(t.length, j));
};
LZ.Edit.prototype.clear = function () {
    this.text = '';
    this.caret = 0;
    this.all = false;
};

// Returns true when the key was a printable character.
LZ.Edit.prototype.char = function (code) {
    if (code < 32 || code === 127) return false;
    this.insert(String.fromCharCode(code));
    return true;
};

LZ.Edit.prototype.word = function (dir) {
    var i = this.caret, t = this.text;
    if (dir < 0) {
        while (i > 0 && t.charAt(i - 1) === ' ') i--;
        while (i > 0 && t.charAt(i - 1) !== ' ') i--;
    } else {
        while (i < t.length && t.charAt(i) !== ' ') i++;
        while (i < t.length && t.charAt(i) === ' ') i++;
    }
    return i;
};

// Returns 'text' when the text changed, 'caret' when only the caret or the
// selection moved, '' when the key is not an editing key.
LZ.Edit.prototype.key = function (vkey) {
    var ctrl = utils.IsKeyPressed(0x11), before = this.text;
    if (vkey === 8 || vkey === 46) {
        if (this.all) {
            this.clear();
        } else if (vkey === 8 && this.caret > 0) {
            var from = ctrl ? this.word(-1) : this.next(this.caret, -1);
            this.text = this.text.substr(0, from) + this.text.substr(this.caret);
            this.caret = from;
        } else if (vkey === 46 && this.caret < this.text.length) {
            this.text = this.text.substr(0, this.caret) + this.text.substr(ctrl ? this.word(1) : this.next(this.caret, 1));
        }
        return this.text !== before ? 'text' : 'caret';
    }
    if (vkey === 37 || vkey === 39 || vkey === 36 || vkey === 35) {
        if (vkey === 36 || (this.all && vkey === 37)) this.caret = 0;
        else if (vkey === 35 || (this.all && vkey === 39)) this.caret = this.text.length;
        else if (vkey === 37) this.caret = ctrl ? this.word(-1) : this.next(this.caret, -1);
        else this.caret = ctrl ? this.word(1) : this.next(this.caret, 1);
        this.all = false;
        return 'caret';
    }
    if (ctrl && vkey === 65) {
        this.all = this.text.length > 0;
        return 'caret';
    }
    if (ctrl && (vkey === 67 || vkey === 88)) {
        if (this.all) {
            utils.SetClipboardText(this.text);
            if (vkey === 88) this.clear();
        }
        return this.text !== before ? 'text' : 'caret';
    }
    if (ctrl && vkey === 86) {
        var clip = LZ.clean(utils.GetClipboardText());
        if (clip) this.insert(clip);
        return this.text !== before ? 'text' : 'caret';
    }
    return '';
};

// Width of the first n characters. A sentinel keeps trailing spaces measurable.
LZ.Edit.prototype.widthTo = function (n, font) {
    return n <= 0 ? 0 : LZ.width(this.text.substr(0, n) + '|', font) - LZ.width('|', font);
};

// A click at window position x puts the caret between the nearest two characters.
LZ.Edit.prototype.click = function (x, font) {
    var want = x - this.tx + this.scroll, best = 0, bestD = Math.abs(want);
    for (var i = 1; i <= this.text.length; i++) {
        var d = Math.abs(this.widthTo(i, font) - want);
        if (d < bestD) {
            bestD = d;
            best = i;
        }
    }
    this.caret = best;
    this.all = false;
};

// Draws the text and the caret inside x..x+w; long text scrolls so the caret stays visible.
LZ.Edit.prototype.draw = function (gr, x, y, w, h, font, colour, focused) {
    var c = LZ.c, s = LZ.s, full = this.widthTo(this.text.length, font), cx = this.widthTo(this.caret, font);
    if (full <= w - s(4)) this.scroll = 0;
    else this.scroll = LZ.clamp(this.scroll, Math.max(0, cx - w + s(6)), Math.min(cx, full - w + s(6)));
    this.tx = x;
    this.font = font;
    gr.PushLayer(x - 1, y, w + 2, h);
    if (this.all) gr.FillRectangle(x - this.scroll, y + s(4), full + s(2), h - s(8), c.sel);
    gr.WriteTextSimple(this.text, font, colour, x - this.scroll, y, full + s(40), h, 0, 2, 1, 0);
    if (focused && !this.all) gr.FillRectangle(x - this.scroll + cx, y + Math.round(h * 0.22), s(1.5), Math.round(h * 0.56), c.green);
    gr.PopLayer();
};

// ---------------------------------------------------------------- inline text input

// A one-line text field drawn by the panel itself, used instead of the Windows
// input box for naming playlists. The panel needs keyboard focus, which it gets
// from the click that starts the editing. Enter accepts, Esc or a click elsewhere
// cancels.
LZ.focused = false;
LZ.Input = {
    on: false,
    text: '',
    all: false,
    edit: null,
    rect: null,
    done: null,
    cancel: null,
    sync: function () {
        this.text = this.edit.text;
        this.all = this.edit.all;
        window.Repaint();
    },
    start: function (text, done, cancel) {
        if (this.on) this.finish(false);
        this.on = true;
        this.edit = new LZ.Edit(text || '', 200);
        this.done = done;
        this.cancel = cancel || null;
        this.rect = null;
        this.sync();
    },
    finish: function (ok) {
        if (!this.on) return;
        var t = LZ.trim(this.edit.text), done = this.done, cancel = this.cancel;
        this.on = false;
        this.done = this.cancel = this.rect = null;
        if (ok && t) done(t);
        else if (cancel) cancel();
        window.Repaint();
    },
    inside: function (x, y) {
        var r = this.rect;
        return !!r && x >= r[0] && x < r[0] + r[2] && y >= r[1] && y < r[1] + r[3];
    },
    click: function (x) {
        this.edit.click(x, LZ.F.body);
        this.sync();
    },
    char: function (code) {
        if (this.edit.char(code)) this.sync();
    },
    key: function (vkey) {
        if (vkey === 13) this.finish(true);
        else if (vkey === 27) this.finish(false);
        else if (this.edit.key(vkey)) this.sync();
    },
    draw: function (gr, x, y, w, h) {
        var c = LZ.c, s = LZ.s, f = LZ.F.body;
        this.rect = [x, y, w, h];
        LZ.rrect(gr, x, y, w, h, s(6), c.inset, LZ.focused ? c.greenBd : c.border);
        var tx = x + s(8), tw = w - s(16);
        if (!this.edit.text) {
            this.edit.tx = tx;
            LZ.text(gr, LZ.t(LZ.focused ? 'input.type' : 'input.click'), f, c.muted, tx, y, tw, h, 0);
            if (LZ.focused) gr.FillRectangle(tx - s(2), y + s(6), s(1.5), h - s(12), c.green);
            return;
        }
        this.edit.draw(gr, tx, y, tw, h, f, c.strong, LZ.focused);
    }
};

// ---------------------------------------------------------------- hit regions

LZ.Hit = function () {
    this.items = [];
    this.hover = '';
    this.clip = null;
    this.clips = [];
};

LZ.Hit.prototype.reset = function () {
    this.items = [];
    this.clip = null;
    this.clips = [];
};

// A list that is scrolled is drawn inside a layer, and what it draws beyond the edge is not seen. Its
// click areas must end there too: between within(top, bottom) and within() no area reaches out of that
// part - or a row scrolled under the header would take the click meant for a button of the header.
// (one inside another narrows it: a list inside a page that is scrolled itself)
LZ.Hit.prototype.within = function (top, bottom) {
    if (top === undefined) {
        this.clip = this.clips.length ? this.clips.pop() : null;
        return;
    }
    this.clips.push(this.clip);
    this.clip = this.clip ? [Math.max(top, this.clip[0]), Math.min(bottom, this.clip[1])] : [top, bottom];
};

// opts: { click: fn(x, y), right: fn(x, y), dbl: fn, tip: string, drop: fn(action) }
LZ.Hit.prototype.add = function (id, x, y, w, h, opts) {
    var o = opts || {};
    o.id = id;
    o.x = x;
    o.y = y;
    o.w = w;
    o.h = h;
    if (this.clip) {
        o.ct = this.clip[0];
        o.cb = this.clip[1];
    }
    this.items.push(o);
    return o;
};

LZ.Hit.prototype.find = function (x, y) {
    for (var i = this.items.length - 1; i >= 0; i--) {
        var r = this.items[i];
        if (r.ct !== undefined && (y < r.ct || y >= r.cb)) continue;
        if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r;
    }
    return null;
};

// Returns true when the hovered region changed (caller repaints).
LZ.Hit.prototype.move = function (x, y) {
    var r = this.find(x, y);
    var id = r ? r.id : '';
    window.SetCursor(r && (r.click || r.drag) ? 32649 : 32512);
    // a tip may be a function, so long lists do not build their texts on every paint
    LZ.tip(r && r.tip ? (typeof r.tip === 'function' ? r.tip(r) : r.tip) : '');
    if (id !== this.hover) {
        this.hover = id;
        return true;
    }
    return false;
};

LZ.Hit.prototype.leave = function () {
    LZ.tip('');
    if (this.hover !== '') {
        this.hover = '';
        return true;
    }
    return false;
};

LZ.Hit.prototype.click = function (x, y, kind) {
    // a click outside an open text field cancels it (and then does its own job)
    if (LZ.Input.on) {
        if (LZ.Input.inside(x, y)) {
            if (!kind) LZ.Input.click(x);   // the caret goes where the mouse is
            return true;
        }
        LZ.Input.finish(false);
    }
    // (the mouse has taken over: the keyboard cursor goes)
    if (LZ.Kbd.id) {
        LZ.Kbd.id = '';
        window.Repaint();
    }
    var r = this.find(x, y);
    if (r && r[kind || 'click']) {
        r[kind || 'click'](x, y, r);
        return true;
    }
    return false;
};

// The keyboard reaches what the mouse reaches. Every panel has its click areas; Tab and Shift+Tab move a
// cursor from one to the next (in the order they are drawn: from the top down), Enter clicks the one it is on,
// Esc takes the cursor away. A ring shows where it is. The keys a panel had before stay as they were (arrows
// scroll, letters filter, Enter plays the selected row): the cursor only adds a way in. While text is typed
// the keys belong to the text.
LZ.Kbd = {
    id: '',             // the area the cursor is on, by its name (areas are made anew at every paint)
    hit: null,          // the click areas of this panel (given by its paint)
    w: 0, h: 0,
    // the areas the cursor can stand on: what can be clicked and is in view. A list or a card that lies over the
    // page (its closer covers the panel) keeps the cursor to itself.
    list: function () {
        var hit = this.hit, out = [], seen = {}, i, from = 0;
        if (!hit) return out;
        var big = this.w * this.h * 0.6;
        for (i = 0; i < hit.items.length; i++) if (hit.items[i].click && hit.items[i].w * hit.items[i].h >= big) from = i + 1;
        for (i = hit.items.length - 1; i >= from; i--) {
            var r = hit.items[i], cy = r.y + r.h / 2;
            if (!r.click || r.w <= 0 || r.h <= 0 || seen[r.id]) continue;
            if (r.x + r.w <= 0 || r.x >= this.w || cy < 0 || cy >= this.h) continue;
            if (r.ct !== undefined && (cy < r.ct || cy >= r.cb)) continue;
            seen[r.id] = true;
            out.unshift(r);
        }
        return out;
    },
    at: function (list) {
        for (var i = 0; i < list.length; i++) if (list[i].id === this.id) return i;
        return -1;
    },
    step: function (dir) {
        var list = this.list(), n = list.length;
        if (!n) return;
        var i = this.at(list);
        i = i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n;
        this.id = list[i].id;
        var r = list[i];
        LZ.tip(r.tip ? (typeof r.tip === 'function' ? r.tip(r) : r.tip) : '');
        window.Repaint();
    },
    // true: the key was the cursor's
    key: function (vkey) {
        if (vkey === 9) {
            this.step(utils.IsKeyPressed(0x10) ? -1 : 1);
            return true;
        }
        if (!this.id) return false;
        if (vkey === 27) {
            this.id = '';
            LZ.tip('');
            window.Repaint();
            return true;
        }
        if (vkey === 13) {
            var list = this.list(), i = this.at(list);
            if (i < 0) return false;
            var r = list[i];
            r.click(Math.round(r.x + r.w / 2), Math.round(r.y + r.h / 2), r);
            window.Repaint();
            return true;
        }
        return false;
    },
    // at the end of a paint: the ring around the area the cursor is on (only while the panel has the keyboard)
    ring: function (gr, hit) {
        this.hit = hit;
        this.w = window.Width;
        this.h = window.Height;
        if (!this.id || LZ.focused === false) return;
        var list = this.list(), i = this.at(list);
        if (i < 0) return;
        var r = list[i], top = r.ct !== undefined ? Math.max(r.y, r.ct) : r.y, bottom = r.ct !== undefined ? Math.min(r.y + r.h, r.cb) : r.y + r.h;
        var x = Math.max(1, r.x), w = Math.min(this.w - 1, r.x + r.w) - x, rad = Math.min(LZ.s(8), Math.max(2, Math.floor((bottom - top) / 2)));
        if (w < 4 || bottom - top < 4) return;
        LZ.rrect(gr, x, top, w, bottom - top, rad, null, LZ.c.blue);
        LZ.rrect(gr, x + 1, top + 1, w - 2, bottom - top - 2, Math.max(1, rad - 1), null, LZ.c.blue);
    }
};
// (a panel asks for all keys - Tab and Enter too; a JScript Panel that does not know the setting keeps its own)
try {
    window.DlgCode = 0x0004;
} catch (e) { LZ.oops(e, 'core#4'); }

LZ.tooltip = window.CreateTooltip('Segoe UI', 13 * LZ.scale);
LZ.tip = function (text) {
    if (!text) {
        if (LZ.tooltip.Text) {
            LZ.tooltip.Text = '';
            LZ.tooltip.Deactivate();
        }
        return;
    }
    if (LZ.tooltip.Text !== text) {
        LZ.tooltip.Text = text;
        LZ.tooltip.Activate();
    }
};

// ---------------------------------------------------------------- track helpers

LZ.TRACK_FIELDS = [
    '$if2(%title%,%filename%)', '$if2(%artist%,?)', '%album%', '$left(%date%,4)', '$meta(genre,0)',
    '$meta_num(genre)', '%codec%', '%__bitspersample%', '%samplerate%', '%bitrate%',
    '%replaygain_album_gain%', '%replaygain_track_gain%', '%length_seconds%', '%jsp3_loved%',
    '[%jsp3_rating%]', '$if2(%jsp3_playcount%,0)', '%__encoding%',
    '$if2(%album artist%,%artist%)', '%added%', '[%jsp3_first_played%]', '[%jsp3_last_played%]',
    '%filesize_natural%', '$directory_path(%path%)', '%tracknumber%', '%jsp3_skipcount%', '$upper($ext(%path%))',
    '$info(codec_profile)'
];
LZ.TRACK_PATTERN = LZ.TRACK_FIELDS.join('\t');

LZ.trackInfo = function (handle) {
    if (!handle) return null;
    var p = LZ.tf(LZ.TRACK_PATTERN).EvalWithMetadb(handle).split('\t');
    // a tag that itself holds a tab shifts every field after it: such a track is read again, field by field
    if (p.length > LZ.TRACK_FIELDS.length) {
        p = [];
        for (var f = 0; f < LZ.TRACK_FIELDS.length; f++) p.push(LZ.tf(LZ.TRACK_FIELDS[f]).EvalWithMetadb(handle).replace(/[\t\r\n]+/g, ' '));
    }
    var num = function (v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; };
    return {
        handle: handle,
        title: p[0], artist: p[1], album: p[2] === '?' ? '' : p[2], year: /^\d{4}$/.test(p[3]) ? p[3] : '', genre: p[4] === '?' ? '' : p[4], genres: num(p[5]),
        codec: p[6], bits: num(p[7]), samplerate: num(p[8]), bitrate: num(p[9]),
        rgAlbum: p[10] === '?' ? '' : p[10], rgTrack: p[11] === '?' ? '' : p[11], length: num(p[12]), loved: num(p[13]) > 0,
        rating: num(p[14]), plays: num(p[15]), lossless: p[16] === 'lossless',
        albumArtist: p[17], added: p[18], firstPlayed: p[19], lastPlayed: p[20],
        size: p[21], folder: p[22], trackNo: p[23], skips: num(p[24]),
        format: p[25] || '',       // the kind of file: MP3, FLAC, M4A, WAV ...
        profile: p[26] || ''       // how it was encoded: CBR, VBR V0 ... (MP3)
    };
};

// The exact format of a track: "FLAC 16/44.1 kHz", "MP3 CBR 320 kbps", "MP3 VBR V0",
// "M4A 256 kbps". f: { format, lossless, bits, rate, kbps, profile }.
// MP3 names how it was encoded: constant bitrate with its number, variable bitrate
// with the quality level the encoder was set to (V0 - V9) when the file says so.
LZ.exactFormat = function (f) {
    if (!f) return '';
    var name = f.format || '?', kbps = f.kbps ? ' ' + f.kbps + ' kbps' : '';
    if (f.lossless && f.rate) {
        return name + ' ' + (f.bits || 16) + '/' + String(Math.round(f.rate / 100) / 10).replace('.', LZ.t('_decimal')) + ' kHz';
    }
    if (name === 'MP3' && f.profile) {
        var p = LZ.trim(f.profile).toUpperCase().replace(/\s+/g, ' ');
        if (/^VBR V\d/.test(p)) return 'MP3 ' + p;
        if (p === 'CBR' || p === 'VBR' || p === 'ABR') return 'MP3 ' + p + kbps;
    }
    return name + kbps;
};

// "Various Artists" is written in many ways (VA, V.A., Various ...). They are one
// artist for the browser, so a compilation finds the other compilations.
LZ.isVarious = function (name) {
    var n = LZ.lower(LZ.trim(name)).replace(/[.\/_-]/g, ' ').replace(/\s+/g, ' ');
    n = LZ.trim(n);
    return n === 'va' || n === 'v a' || n === 'various' || n === 'various artists' || n === 'various artist' || n === 'varios artistas' ||
        n === 'varios' || n === 'verschiedene interpreten' || n === 'r\u00F3\u017Cni wykonawcy' || n === 'rozni wykonawcy' || n === 'sk\u0142adanka';
};

LZ.codecKind = function (info) {
    if (!info) return 'n';
    if (info.lossless) return 'g';
    var c = info.codec.toLowerCase();
    if (c.indexOf('opus') >= 0 || c.indexOf('vorbis') >= 0) return 'b';
    return 'y';
};

// ---------------------------------------------------------------- album art cache

// FNV-1a, 32 bit, as eight hex digits (two 16 bit halves keep the arithmetic exact).
LZ.hash = function (text) {
    var hi = 0x811c, lo = 0x9dc5;
    for (var i = 0; i < text.length; i++) {
        lo ^= text.charCodeAt(i) & 0xffff;
        var l = lo * 0x0193, h = hi * 0x0193 + lo * 0x0100 + (l >>> 16);
        lo = l & 0xffff;
        hi = h & 0xffff;
    }
    var hex = function (v) { v = v.toString(16); return '0000'.substr(v.length) + v; };
    return hex(hi) + hex(lo);
};

LZ.Art = {
    map: {},       // key -> image or null (no art)
    order: [],
    pending: {},   // key -> true while waiting
    busy: {},      // album -> key of the request that is running
    waiting: [],   // requests for an album that already has one running
    limit: 160,    // more than a large window shows at once, or the pictures would push each other out
    // Small pictures can be kept on disk (data\thumbs). Reading a picture out of
    // a music file takes a moment; reading back a small JPEG does not, so a list of
    // covers that was shown once appears at once the next time.
    dir: LZ.dataDir + 'thumbs\\',
    keep: {},      // key -> [folder, file, hash] for requests whose result is saved
    none: null,    // albums known to have no picture: { hash: 1 }
    noneNew: 0,
    budget: 24,    // how many pictures may still be read from disk before the window gets a breath
    kicked: 0,
    probing: {},   // album -> who asked whether it has a cover (probe)
    album: function (handle) {
        return LZ.tf('$directory_path(%path%)|%album%').EvalWithMetadb(handle);
    },
    // A cover that was fetched from the internet for an album that has none (library.js, LIB.Pics) lies in
    // data\covers, under a name made from the folder and the title of the album. It is shown wherever the
    // album has no cover of its own; the music folders are not touched.
    coverId: function (handle) {
        return LZ.hash(LZ.lower(LZ.albumId(handle)));
    },
    coverFile: function (handle) {
        var h = this.coverId(handle);
        return LZ.dataDir + 'covers\\' + h.substr(0, 2) + '\\' + h + '.jpg';
    },
    fetched: function (handle, size) {
        var file = this.coverFile(handle);
        if (!utils.IsFile(file)) return null;
        var img = utils.LoadImage(file), px = Math.max(50, Math.round(size * LZ.scale));
        if (!img) return null;
        // (a small tile does not need the whole picture; a JScript Panel that cannot make it smaller shows it whole)
        if (img.Width > px * 1.5) {
            try {
                var small = img.Resize(px, Math.max(1, Math.round(img.Height * px / img.Width)));
                if (small && small.Width) {
                    img.Dispose();
                    img = small;
                }
            } catch (e) { LZ.oops(e, 'core#5'); }
        }
        return img;
    },
    // Covers were fetched: what is known as "no picture" is looked at again.
    forget: function () {
        var keep = [], i;
        this.none = null;
        this.noneNew = 0;
        for (i = 0; i < this.order.length; i++) {
            if (this.map[this.order[i]] === null) delete this.map[this.order[i]];
            else keep.push(this.order[i]);
        }
        this.order = keep;
    },
    // Does the album of this track have a cover (in the file or in the folder)? The answer comes to `then`.
    // false: not asked - a picture of that album is being read right now.
    probe: function (handle, then) {
        var album = this.album(handle);
        if (this.busy[album]) return false;
        this.busy[album] = '?';
        this.probing[album] = then;
        handle.GetAlbumArtThumbAsync(window.ID, 0, 50);
        return album;
    },
    // (the answer to a probe did not come: the album is free again)
    unprobe: function (album) {
        if (this.busy[album] !== '?') return;
        delete this.busy[album];
        delete this.probing[album];
        this.turn(album);
    },
    noneSet: function () {
        if (!this.none) this.none = LZ.dictOf(LZ.readJSON(this.dir + 'none.json', {}) || {});
        return this.none;
    },
    // "This album has no picture" is believed for a week, then looked at again - a
    // cover that is added later would otherwise never be found.
    today: function () {
        return Math.floor(utils.Now() / 86400);
    },
    isNone: function (h) {
        var v = this.noneSet()[h];
        return !!v && v > 1 && this.today() - v < 7;
    },
    saveNone: function () {
        if (!this.noneNew) return;
        this.noneNew = 0;
        utils.CreateFolder(this.dir);
        LZ.writeJSON(this.dir + 'none.json', this.none);
    },
    store: function (k, image) {
        this.map[k] = image || null;
        this.order.push(k);
        while (this.order.length > this.limit) {
            var old = this.order.shift();
            if (this.map[old]) this.map[old].Dispose();
            delete this.map[old];
        }
    },
    // A small cover that was saved earlier, by the key of its album (no track needed).
    // undefined while there is none on disk yet.
    fromDisk: function (album, size) {
        var k = album + '|' + size;
        if (LZ.has(this.map, k)) return this.map[k];
        var h = LZ.hash(album), file = this.dir + h.substr(0, 2) + '\\' + h + '_' + size + '.jpg';
        if (this.isNone(h)) return null;
        if (!utils.IsFile(file)) return undefined;
        var img = utils.LoadImage(file);
        if (img) this.store(k, img);
        return img || undefined;
    },
    // Returns the cached image, null (no art) or undefined (loading).
    // onDisk: keep the picture in data\thumbs and look there first.
    get: function (handle, size, onDisk) {
        if (!handle) return null;
        var album = this.album(handle), k = album + '|' + size;
        if (LZ.has(this.map, k)) return this.map[k];
        if (this.pending[k]) return undefined;
        if (onDisk) {
            var h = LZ.hash(album), folder = this.dir + h.substr(0, 2) + '\\', file = h + '_' + size + '.jpg';
            if (this.isNone(h)) {
                this.store(k, null);
                return null;
            }
            if (utils.IsFile(folder + file)) {
                // only so many in one go, so a full screen of pictures never stalls the window;
                // the rest follow a moment later, in every panel
                if (this.budget <= 0) {
                    if (!this.kicked) this.kicked = window.SetTimeout(function () {
                        LZ.Art.kicked = 0;
                        LZ.Art.budget = 24;
                        LZ.emit('art');
                        window.Repaint();
                    }, 15);
                    return undefined;
                }
                this.budget--;
                var img = utils.LoadImage(folder + file);
                if (img) {
                    this.store(k, img);
                    return img;
                }
            }
            this.keep[k] = [folder, file, h];
        }
        this.pending[k] = true;
        // The "done" callback does not say which size it answers, so only one
        // request per album runs at a time; other sizes wait for their turn.
        if (this.busy[album]) this.waiting.push({ handle: handle, album: album, size: size, key: k });
        else this.request(handle, album, size, k);
        return undefined;
    },
    request: function (handle, album, size, k) {
        this.busy[album] = k;
        handle.GetAlbumArtThumbAsync(window.ID, 0, Math.max(50, Math.round(size * LZ.scale)));
    },
    done: function (handle, image) {
        var album = this.album(handle), k = this.busy[album];
        if (!k) {
            // nobody is waiting for this picture (the panel moved on) - free it
            if (image) image.Dispose();
            return;
        }
        delete this.busy[album];
        if (k === '?') {
            // somebody only asked whether there is a cover
            var then = this.probing[album], has = !!image;
            delete this.probing[album];
            if (image) image.Dispose();
            this.turn(album);
            if (then) then(has);
            return false;           // (nothing to paint)
        }
        delete this.pending[k];
        // no cover of its own: one that was fetched for this album
        if (!image) image = this.fetched(handle, parseInt(k.slice(k.lastIndexOf('|') + 1), 10) || 92);
        var f = this.keep[k];
        if (f) {
            delete this.keep[k];
            if (image) {
                utils.CreateFolder(f[0]);
                image.SaveAs(f[0] + f[1]);
            } else {
                this.noneSet()[f[2]] = this.today();
                if (++this.noneNew >= 40) this.saveNone();
            }
        }
        this.store(k, image);
        this.turn(album);
    },
    // the next request that waited for this album
    turn: function (album) {
        for (var i = 0; i < this.waiting.length; i++) {
            var w = this.waiting[i];
            if (w.album === album) {
                this.waiting.splice(i, 1);
                this.request(w.handle, w.album, w.size, w.key);
                break;
            }
        }
    }
};
// another panel fetched covers
LZ.on('notify', function (name) {
    if (name !== 'covers') return;
    LZ.Art.forget();
    LZ.emit('art');
    window.Repaint();
});

// ---------------------------------------------------------------- layout presets (Columns UI)

// Columns UI lists layout presets in the main menu. The exact path is looked up
// at run time so lizard does not depend on the menu wording.
// The list of all main menu commands is long; a panel that asks several times in a
// row (as every panel does while it starts) gets the same answer for a moment.
LZ.menuKept = null;
LZ.mainMenuList = function () {
    var now = new Date().getTime();
    if (LZ.menuKept && now - LZ.menuKept.at < 1200) return LZ.menuKept.list;
    var list = null;
    try {
        list = JSON.parse(fb.EnumerateMainMenuCommands());
    } catch (e) { LZ.oops(e, 'core#6'); }
    LZ.menuKept = list ? { at: now, list: list } : null;
    return list;
};

LZ.findLayoutCommand = function (presetName) {
    var list = LZ.mainMenuList();
    if (!list) return null;
    var want = '/' + presetName.toLowerCase();
    for (var i = 0; i < list.length; i++) {
        var p = list[i].FullPath.toLowerCase();
        if (p.indexOf('layout') >= 0 && p.substr(p.length - want.length) === want) return list[i];
    }
    return null;
};

// Finds main menu commands by the end of their path (lower case), for example
// '/show toolbars'. Returns { suffix: command } for the ones that exist.
LZ.menuCommands = function (suffixes) {
    var list = LZ.mainMenuList(), out = {};
    if (!list) return out;
    for (var i = 0; i < list.length; i++) {
        var p = list[i].FullPath.toLowerCase();
        for (var k = 0; k < suffixes.length; k++) {
            if (p.substr(p.length - suffixes[k].length) === suffixes[k]) out[suffixes[k]] = list[i];
        }
    }
    return out;
};

// Makes a checkable main menu command checked or unchecked. Returns false when
// the command does not exist.
LZ.menuSet = function (suffix, checked) {
    var cmd = LZ.menuCommands([suffix])[suffix];
    if (!cmd) return false;
    if (!!cmd.Checked !== !!checked) {
        fb.RunMainMenuCommand(cmd.FullPath);
        LZ.menuKept = null;         // what is ticked has changed
    }
    return true;
};

// foobar2000's own toolbars (menu bar, buttons, seekbar) and status bar repeat
// what lizard already shows. They are switched with the Columns UI commands
// View > Show toolbars / Show status bar, so they can always be brought back
// (lizard logo > View, or the Alt key).
LZ.setFoobarBars = function (show) {
    var a = LZ.menuSet('/show toolbars', show), b = LZ.menuSet('/show status bar', show);
    return a || b;
};

// Switches the Columns UI mode, and with it the playlist, the tabs and every
// lizard panel. Columns UI has menu commands for this (View > Mode); older
// versions get a tiny configuration file that holds nothing but the mode.
LZ.setColumnsMode = function (wantDark) {
    var suffix = wantDark ? '/mode/dark' : '/mode/light';
    var cmd = LZ.menuCommands([suffix])[suffix];
    if (cmd && fb.RunMainMenuCommand(cmd.FullPath)) return true;
    var file = LZ.root + 'columns-ui\\mode-' + (wantDark ? 'dark' : 'light') + '.fcl';
    if (!utils.IsFile(file)) return false;
    // (the panels are rebuilt by this: it is not a new start of foobar2000)
    LZ.writeJSON(LZ.dataDir + 'switch.json', { ts: utils.Now() });
    utils.Run(fb.FoobarPath + 'foobar2000.exe', '/columnsui:import-quiet "' + file + '"');
    return true;
};

// Is this a new start of foobar2000 - and not the panels being rebuilt because the layout or the mode was switched?
LZ.freshStart = function () {
    var sw = LZ.readJSON(LZ.dataDir + 'switch.json', null);
    return !(sw && utils.Now() - sw.ts >= 0 && utils.Now() - sw.ts <= 10);
};
LZ.switchLayout = function (presetName) {
    LZ.menuKept = null;
    var cmd = LZ.findLayoutCommand(presetName);
    // the panels are about to be rebuilt: this is not a fresh start of foobar2000
    if (cmd) LZ.writeJSON(LZ.dataDir + 'switch.json', { ts: utils.Now() });
    if (cmd && fb.RunMainMenuCommand(cmd.FullPath)) return true;
    utils.ShowPopupMessage(LZ.t('layoutMissing', presetName), 'lizard');
    return false;
};

// Is this panel part of the statistics layout? The statistics panel announces
// itself to the other panels ("statsHere"); the checked state of the Columns UI
// layout menu is used as a second source and looked up only once per preset name.
LZ.inStats = false;
LZ.statsMenu = { name: null, checked: false };
LZ.isStatsLayout = function () {
    if (LZ.inStats) return true;
    if (LZ.statsMenu.name !== LZ.cfg.layoutStats) {
        var cmd = LZ.findLayoutCommand(LZ.cfg.layoutStats);
        LZ.statsMenu = { name: LZ.cfg.layoutStats, checked: !!(cmd && cmd.Checked) };
    }
    return LZ.statsMenu.checked;
};

// The same for the library layout (album cards, artists, genres): its browser
// panel announces itself with "libHere".
LZ.inLibrary = false;
LZ.libMenu = { name: null, checked: false };
LZ.isLibraryLayout = function () {
    if (LZ.inLibrary) return true;
    if (LZ.libMenu.name !== LZ.cfg.layoutLibrary) {
        var cmd = LZ.findLayoutCommand(LZ.cfg.layoutLibrary);
        LZ.libMenu = { name: LZ.cfg.layoutLibrary, checked: !!(cmd && cmd.Checked) };
    }
    return LZ.libMenu.checked;
};

// Back to the layout with the playlist.
LZ.toMain = function () {
    if (LZ.isStatsLayout() || LZ.isLibraryLayout()) LZ.switchLayout(LZ.cfg.layoutMain);
};

// Opens the library browser on Albums, Artists (optionally one artist) or Genres
// (optionally one genre). Without the library layout (an older import) the
// plain playlist view is used instead.
LZ.showLibrary = function (view, artist, genre) {
    if (!LZ.findLayoutCommand(LZ.cfg.layoutLibrary)) {
        if (LZ.VIEWS[view] && (LZ.VIEWS[view].query || LZ.VIEWS[view].build)) LZ.browse(view);
        else utils.ShowPopupMessage(LZ.t('layoutMissing', LZ.cfg.layoutLibrary), 'lizard');
        return;
    }
    LZ.cfg.lib = { view: view, artist: artist || '', genre: genre || '', type: '', typeName: '' };
    LZ.cfg.place = 'lib';
    LZ.saveCfg();
    if (!LZ.isLibraryLayout()) LZ.switchLayout(LZ.cfg.layoutLibrary);
};

// "Add to playlist" in the menus of albums and tracks: every playlist tracks can be
// added to (not the automatic ones, not locked ones, not lizard's own lists), and
// "New playlist...". The ids are base (new) and base + 1 + k (the k-th playlist).
//   LZ.PlMenu.append(menu, base, skipGuid)     adds the submenu (skipGuid: a playlist to leave out)
//   LZ.PlMenu.run(id, base, list)              true when the id was one of them; the tracks of list were added
LZ.PlMenu = {
    MAX: 200,
    targets: [],
    append: function (m, base, skipGuid) {
        var sub = window.CreatePopupMenu(), b = LZ.browseIndex(), first = true;
        this.targets = [];
        sub.AppendMenuItem(0, base, LZ.t('pl.addNew'));
        for (var i = 0; i < plman.PlaylistCount && this.targets.length < this.MAX; i++) {
            if (i === b || LZ.isInternal(i) || plman.IsAutoPlaylist(i)) continue;
            var guid = plman.GetGUID(i), locked = 0;
            if (guid === skipGuid) continue;
            try {
                locked = plman.GetPlaylistLockFilterMask(i) & 1;
            } catch (e) { LZ.oops(e, 'core#7'); }
            if (locked) continue;
            if (first) sub.AppendMenuSeparator();
            first = false;
            this.targets.push(guid);
            // an ampersand would be read as the mark of a shortcut letter
            sub.AppendMenuItem(0, base + this.targets.length, plman.GetPlaylistName(i).replace(/&/g, '&&'));
        }
        sub.AppendTo(m, 0, LZ.t('pl.addTo'));
    },
    run: function (id, base, list) {
        if (id < base || id > base + this.targets.length) return false;
        var idx;
        if (id === base) {
            var name = LZ.ask(LZ.t('pl.newPrompt'), 'lizard', LZ.t('pl.defaultName'));
            if (!name || !LZ.trim(name)) return true;
            idx = plman.CreatePlaylist(plman.PlaylistCount, LZ.trim(name));
        } else {
            idx = plman.FindByGUID(this.targets[id - base - 1]);
        }
        if (idx < 0 || !list || !list.Count) return true;
        try {
            plman.UndoBackup(idx);
        } catch (e) { LZ.oops(e, 'core#8'); }
        plman.InsertPlaylistItems(idx, plman.GetPlaylistItemCount(idx), list, false);
        return true;
    }
};

// A playlist is shown by the library browser, as cards of albums like everything else
// there (and edited there: tracks are dragged and removed in the cards). Without that
// browser - or when asked for: listView - it is shown in the list of the playlist layout.
LZ.showPlaylist = function (idx, listView) {
    if (idx < 0 || idx >= plman.PlaylistCount) return;
    plman.ActivePlaylist = idx;
    if (listView || !LZ.findLayoutCommand(LZ.cfg.layoutLibrary)) {
        if (LZ.isLibraryLayout() || LZ.isStatsLayout()) LZ.switchLayout(LZ.cfg.layoutMain);
        return;
    }
    LZ.cfg.lib = { view: 'plist', playlist: plman.GetGUID(idx), artist: '', genre: '', type: '', typeName: '' };
    LZ.cfg.place = 'lib';
    LZ.saveCfg();
    if (!LZ.isLibraryLayout()) LZ.switchLayout(LZ.cfg.layoutLibrary);
};

// "Where you are" decides what shuffle mixes. It is the thing that was clicked last:
// a list of the panel on the right (Queue, History, Loved) while that list is open,
// otherwise the library browser - or, in the layout with the playlist view, the playlist.
LZ.place = function () {
    var side = LZ.cfg.side;
    if (side && LZ.cfg.place === 'side' && !LZ.cfg.npCollapsed && !LZ.isStatsLayout()) return side;
    return LZ.isLibraryLayout() ? 'lib' : 'playlist';
};

LZ.setPlace = function (p) {
    if (LZ.cfg.place === p) return;
    LZ.cfg.place = p;
    LZ.saveCfg();
};

// History or Loved as a list of tracks, complete and in the order the panel shows.
LZ.sideList = function (mode) {
    if (mode !== 'history' && mode !== 'loved') return fb.CreateHandleList();
    return LZ.Side.list(mode);
};

// Is this one of the playlists lizard keeps for itself (never shown as a playlist)?
LZ.isInternal = function (idx) {
    if (idx < 0 || idx >= plman.PlaylistCount) return false;
    var g = plman.GetGUID(idx), c = LZ.cfg;
    if (g && (g === c.libGuid || g === c.libSourceGuid || g === c.lovedGuid || g === c.historyGuid)) return true;
    // one that was left behind (the settings were reset, say) is known by its name
    var name = plman.GetPlaylistName(idx);
    return name === LZ.Side.NAME.loved || name === LZ.Side.NAME.history || name === '\u25C6 lizard library';
};

// ---------------------------------------------------------------- History and Loved, kept

// Which tracks are loved, and which were heard lately, is written in the playback
// statistics of JScript Panel 3 - finding them means asking every track of the
// library, which takes a moment on a large one. So both lists are kept: each in a
// playlist of its own that the sidebar never shows. Opening History or Loved reads
// that playlist (at once); the heart and the end of a track keep it up to date.
//   Loved    in the order of the folders. Checked against the library once after
//            foobar2000 starts (LZ.Side.refresh), in case marks changed elsewhere.
//   History  what was heard to its end, the newest first, four weeks back.
LZ.Side = {
    NAME: { loved: '\u25C6 lizard loved', history: '\u25C6 lizard history' },
    KEY: { loved: 'lovedGuid', history: 'historyGuid' },
    DAYS: 28,
    HISTORY_MAX: 1000,
    timer: 0,
    soon: 0,
    index: function (mode) {
        var g = LZ.cfg[this.KEY[mode]];
        return g ? plman.FindByGUID(g) : -1;
    },
    // "2026-11-09 16:00:00": dates before this are too old for History
    cut: function () {
        var d = new Date((utils.Now() - this.DAYS * 86400) * 1000);
        return d.getFullYear() + '-' + LZ.pad2(d.getMonth() + 1) + '-' + LZ.pad2(d.getDate()) + ' ' + LZ.pad2(d.getHours()) + ':' + LZ.pad2(d.getMinutes()) + ':' + LZ.pad2(d.getSeconds());
    },
    // The slow way: every track of the library is asked. Used when there is no kept list yet.
    scan: function (mode) {
        var out = fb.CreateHandleList();
        if (!fb.IsLibraryEnabled()) return out;
        var all = fb.GetLibraryItems(), i, h;
        if (mode === 'loved') {
            var marks = LZ.tf('%jsp3_loved%').EvalWithMetadbs(all).toArray();
            for (i = 0; i < marks.length; i++) {
                if (!(parseInt(marks[i], 10) > 0)) continue;
                h = all.GetItem(i);
                out.AddItem(h);
                h.Dispose();
            }
            out.SortByFormat(LZ.VIEWS.loved.sort, 1);
        } else {
            // copies of one track (the same artist and title) share their date: one of them is listed
            var vals = LZ.tf('[%jsp3_last_played%]\t$lower($meta(artist,0) - %title%)').EvalWithMetadbs(all).toArray(), cut = this.cut(), rows = [], seen = {};
            for (i = 0; i < vals.length; i++) {
                var first = vals[i].charCodeAt(0);
                if (!(first >= 48 && first <= 57)) continue;
                var p = vals[i].split('\t');
                if (p[0] >= cut) rows.push([p[0], i, p[1]]);
            }
            rows.sort(function (a, b) { return a[0] < b[0] ? 1 : (a[0] > b[0] ? -1 : a[1] - b[1]); });
            for (i = 0; i < rows.length && out.Count < this.HISTORY_MAX; i++) {
                var k = rows[i][0] + '\n' + rows[i][2];
                if (seen[k]) continue;
                seen[k] = true;
                h = all.GetItem(rows[i][1]);
                out.AddItem(h);
                h.Dispose();
            }
        }
        all.Dispose();
        return out;
    },
    replace: function (idx, list) {
        plman.ClearPlaylist(idx);
        if (list.Count) plman.InsertPlaylistItems(idx, 0, list);
    },
    ensure: function (mode) {
        var idx = this.index(mode);
        if (idx >= 0 || !fb.IsLibraryEnabled()) return idx;
        var list = this.scan(mode);
        // one that is there already under this name (another panel made it this moment, or
        // the settings were reset) is taken instead of making a second
        for (var i = 0; i < plman.PlaylistCount && idx < 0; i++) if (plman.GetPlaylistName(i) === this.NAME[mode]) idx = i;
        if (idx < 0) idx = plman.CreatePlaylist(plman.PlaylistCount, this.NAME[mode]);
        this.replace(idx, list);
        list.Dispose();
        LZ.cfg[this.KEY[mode]] = plman.GetGUID(idx);
        LZ.saveCfg();
        return idx;
    },
    // The list as tracks, in the order it is shown.
    list: function (mode) {
        var idx = this.ensure(mode);
        if (idx < 0) return fb.CreateHandleList();
        var items = plman.GetPlaylistItems(idx);
        if (mode !== 'history' || !items.Count) return items;
        // only the last four weeks, the newest first (the dates are read from this handful of
        // tracks). Copies of one track share their date: the one heard last stands for them.
        var vals = LZ.tf('[%jsp3_last_played%]\t$lower($meta(artist,0) - %title%)').EvalWithMetadbs(items).toArray(), cut = this.cut(), rows = [], seen = {}, out = fb.CreateHandleList(), i;
        for (i = 0; i < vals.length; i++) {
            var p = vals[i].split('\t');
            if (/^\d/.test(p[0]) && p[0] >= cut) rows.push([p[0], i, p[1]]);
        }
        rows.sort(function (a, b) { return a[0] < b[0] ? 1 : (a[0] > b[0] ? -1 : a[1] - b[1]); });
        for (i = 0; i < rows.length; i++) {
            var k = rows[i][0] + '\n' + rows[i][2];
            if (seen[k]) continue;
            seen[k] = true;
            var h = items.GetItem(rows[i][1]);
            out.AddItem(h);
            h.Dispose();
        }
        items.Dispose();
        return out;
    },
    // The heart was switched (handle: the track that was marked, when one was). What
    // lost its mark leaves the list - copies of a track share the mark, so they go too.
    loved: function (handle) {
        var idx = this.index('loved');
        if (idx < 0) return;                    // no kept list yet: it is made when Loved is opened
        var items = plman.GetPlaylistItems(idx), keep = fb.CreateHandleList(), changed = false, i;
        if (handle && items.Find(handle) < 0) items.AddItem(handle);
        var marks = items.Count ? LZ.tf('%jsp3_loved%').EvalWithMetadbs(items).toArray() : [];
        for (i = 0; i < marks.length; i++) {
            if (!(parseInt(marks[i], 10) > 0)) continue;
            var h = items.GetItem(i);
            keep.AddItem(h);
            h.Dispose();
        }
        keep.SortByFormat(LZ.VIEWS.loved.sort, 1);
        var now = plman.GetPlaylistItems(idx);
        changed = !this.same(now, keep);
        now.Dispose();
        if (changed) this.replace(idx, keep);
        items.Dispose();
        keep.Dispose();
        // a track that was marked may have copies elsewhere in the library (they share
        // the mark): they are looked for on the side, a moment later. That this is still
        // to be done is written down, so a change of layout in between does not lose it.
        if (handle) {
            var self = this;
            if (!LZ.cfg.lovedStale) {
                LZ.cfg.lovedStale = true;
                LZ.saveCfg();
            }
            if (this.soon) window.ClearTimeout(this.soon);
            this.soon = window.SetTimeout(function () {
                self.soon = 0;
                self.refresh();
            }, 2500);
        }
    },
    same: function (a, b) {
        if (a.Count !== b.Count) return false;
        for (var i = 0; i < a.Count; i++) {
            var x = a.GetItem(i), y = b.GetItem(i), eq = x.Compare(y);
            x.Dispose();
            y.Dispose();
            if (!eq) return false;
        }
        return true;
    },
    // A track was heard to its end (the player bar says so): it goes to the top of History.
    played: function (handle) {
        var idx = this.index('history');
        if (idx < 0 || !handle) return;
        var items = plman.GetPlaylistItems(idx), at = items.Find(handle), n = items.Count, gone = [];
        items.Dispose();
        if (at >= 0) gone.push(at);
        for (var i = this.HISTORY_MAX - 1; i < n; i++) if (i !== at) gone.push(i);
        if (gone.length) {
            plman.ClearPlaylistSelection(idx);
            plman.SetPlaylistSelection(idx, gone, true);
            plman.RemovePlaylistSelection(idx);
        }
        var one = fb.CreateHandleList(handle);
        plman.InsertPlaylistItems(idx, 0, one);
        one.Dispose();
    },
    // The kept list is made anew from the library (after dates were taken over, say).
    rebuild: function (mode) {
        var idx = this.index(mode);
        if (idx < 0) return;
        var list = this.scan(mode);
        this.replace(idx, list);
        list.Dispose();
        if (mode === 'loved' && LZ.cfg.lovedStale) {
            LZ.cfg.lovedStale = false;
            LZ.saveCfg();
        }
    },
    // Loved, compared with the library a little at a time (once after foobar2000 starts):
    // marks set outside lizard, or copies of a loved track, find their way into the list.
    refresh: function () {
        if (this.timer || this.index('loved') < 0 || !fb.IsLibraryEnabled()) return;
        var rest = fb.GetLibraryItems(), out = fb.CreateHandleList(), tf = LZ.tf('%jsp3_loved%'), self = this;
        var step = function () {
            self.timer = 0;
            var n = Math.min(20000, rest.Count);
            if (n > 0) {
                var part = rest.Take(n), marks = tf.EvalWithMetadbs(part).toArray();
                for (var i = 0; i < marks.length; i++) {
                    if (!(parseInt(marks[i], 10) > 0)) continue;
                    var h = part.GetItem(i);
                    out.AddItem(h);
                    h.Dispose();
                }
                part.Dispose();
                var next = rest.Drop(n);
                rest.Dispose();
                rest = next;
            }
            if (rest.Count > 0) {
                self.timer = window.SetTimeout(step, 30);
                return;
            }
            rest.Dispose();
            var idx = self.index('loved');
            if (idx >= 0) {
                out.SortByFormat(LZ.VIEWS.loved.sort, 1);
                var now = plman.GetPlaylistItems(idx);
                if (!self.same(now, out)) self.replace(idx, out);
                now.Dispose();
            }
            out.Dispose();
            if (LZ.cfg.lovedStale) {
                LZ.cfg.lovedStale = false;
                LZ.saveCfg();
            }
        };
        this.timer = window.SetTimeout(step, 30);
    }
};

// Opens the page of the album a track belongs to, in the library browser, and
// optionally selects or starts that track. The browser may only just be on its way
// (another layout), so the wish is written down and carried out by the browser
// when it has read the library (LIB.ask).
LZ.LibAsk = {
    path: LZ.dataDir + 'libask.json',
    take: function () {
        var a = LZ.readJSON(this.path, null);
        if (!a) return null;
        utils.RemovePath(this.path);
        return utils.Now() - (a.ts || 0) <= 30 ? a : null;
    }
};

LZ.hasLibraryLayout = function () {
    return !!LZ.findLayoutCommand(LZ.cfg.layoutLibrary);
};

// ---- Discs and media of a release

// The folder of an album: a folder that only holds one disc of it ("CD01 - Live in Rosario",
// "Disc 2", "LP1") gives way to the folder above, so the discs of a release are one album.
LZ.DISC_DIR = /^(cd|disc|disk|dysk|p\u0142yta|plyta|dvd|lp|vinyl)[ _.#-]*(\d{1,2})(?!\d)[ _.:)\]-]*(.*)$/i;
LZ.albumDir = function (dir) {
    dir = String(dir);
    var at = dir.lastIndexOf('\\');
    return at > 0 && LZ.DISC_DIR.test(dir.slice(at + 1)) ? dir.slice(0, at) : dir;
};
// What the name of such a folder says: { no: 1, name: 'Live in Rosario' }, or null for any other folder.
LZ.discFolder = function (dir) {
    dir = String(dir);
    var m = LZ.DISC_DIR.exec(dir.slice(dir.lastIndexOf('\\') + 1));
    return m ? { no: parseInt(m[2], 10) || 0, name: LZ.trim(m[3].replace(/_/g, ' ').replace(/\s+/g, ' ')) } : null;
};
// One name for the album a track belongs to (the sleep timer asks whether the next track is of another album).
LZ.albumId = function (handle) {
    var p = LZ.tf('$directory_path(%path%)\t%album%').EvalWithMetadb(handle).split('\t');
    return LZ.albumDir(p[0]) + '|' + (p[1] || '');
};

// The medium from the MEDIA / MEDIA TYPE tag: the formats MusicBrainz knows (musicbrainz.org/doc/Release/Format)
// and the short words that are common in file names. [test, short name ('' = as it is written), icon]
LZ.MEDIA = [
    [/digital|download|^web|^file|^stream/i, 'WEB', 'globe'],
    [/^(dvb|sat|cable|fm|dab|radio|tv)\b/i, '', 'globe'],
    [/sacd/i, 'SACD', 'cd'],
    [/dualdisc/i, 'DualDisc', 'cd'],
    [/dvd.?audio/i, 'DVD-A', 'cd'],
    [/hd.?dvd/i, 'HD-DVD', 'cd'],
    [/dvd/i, 'DVD', 'cd'],
    [/blu.?ray/i, 'Blu-ray', 'cd'],
    [/laserdisc/i, 'LaserDisc', 'cd'],
    [/minidisc|^md$/i, 'MD', 'cd'],
    [/vinyldisc/i, 'VinylDisc', 'vinyl'],
    [/^(7|10|12)" ?(vinyl|shellac|acetate|flexi)/i, '', 'vinyl'],
    [/flexi/i, 'Flexi', 'vinyl'],
    [/shellac/i, 'Shellac', 'vinyl'],
    [/acetate|lathe/i, 'Acetate', 'vinyl'],
    [/vinyl|^lp$|gramophone|phonograph|edison|path. disc/i, 'Vinyl', 'vinyl'],
    [/cassette|^mc$|^tape$|elcaset/i, 'MC', 'tape'],
    [/^dat$|^dcc$|reel|wire rec|8.?track|4.?track|cartridge|hipac|playtape|vhs|vhd|betamax/i, '', 'tape'],
    [/usb|sd card|slotmusic|flash|floppy|zip disk|playbutton/i, '', 'drive'],
    [/hdcd/i, 'HDCD', 'cd'],
    [/shm.?cd/i, 'SHM-CD', 'cd'],
    [/blu.?spec/i, 'Blu-spec CD', 'cd'],
    [/hqcd/i, 'HQCD', 'cd'],
    [/cd.?r$|cd.?r\b/i, 'CD-R', 'cd'],
    [/svcd/i, 'SVCD', 'cd'],
    [/vcd/i, 'VCD', 'cd'],
    [/^cdv$/i, 'CDV', 'cd'],
    [/cd\+g/i, 'CD+G', 'cd'],
    [/cd|compact disc/i, 'CD', 'cd']
];
// { name: 'CD', icon: <character of LZ.I> }, or null when the tag is empty
LZ.media = function (raw) {
    raw = LZ.trim(String(raw || '').split(/[;,]/)[0]);
    if (!raw || raw === '?') return null;
    for (var i = 0; i < LZ.MEDIA.length; i++) {
        if (LZ.MEDIA[i][0].test(raw)) return { name: LZ.MEDIA[i][1] || (raw.length > 14 ? raw.slice(0, 13) + '\u2026' : raw), icon: LZ.I[LZ.MEDIA[i][2]] };
    }
    return { name: raw.length > 14 ? raw.slice(0, 13) + '\u2026' : raw, icon: LZ.I.cd };
};
// "CD 1/4", "4 x CD", "WEB"; without a medium "Disc 1/4"; '' when there is nothing to say.
// no: the disc that is meant (0: none), total: discs of the release, held: discs of it in the library
LZ.discLabel = function (media, no, total, held) {
    var word = media || LZ.t('lib.disc');
    total = Math.max(total || 0, held || 0);
    if (no > 0 && total > 1) return word + ' ' + no + '/' + Math.max(total, no);
    if (no > 1) return word + ' ' + no;             // the tags do not say how many discs there are
    if (held > 1) return held + ' \u00D7 ' + word;
    return media || '';
};

LZ.showAlbumOf = function (handle, trackId, play) {
    if (!handle) return;
    var p = LZ.tf('$directory_path(%path%)\t%album%\t$if2($meta(album artist),%artist%)').EvalWithMetadb(handle).split('\t');
    var key = LZ.albumDir(p[0]) + '\n' + LZ.lower(p[1]);
    LZ.cfg.lib = { view: 'album', artist: '', genre: '', type: '', typeName: '', album: key, albumName: p[1] || '', albumArtist: p[2] || '' };
    LZ.cfg.place = 'lib';
    LZ.writeJSON(LZ.LibAsk.path, { album: key, id: trackId || '', play: !!play, ts: utils.Now() });
    LZ.saveCfg();
    if (!LZ.isLibraryLayout()) LZ.switchLayout(LZ.cfg.layoutLibrary);
    else LZ.notify('libAsk');
};

// ---------------------------------------------------------------- library views

// Sort pattern that puts the newest date first. Sort patterns only sort upwards,
// so "2026-11-27 21:15:03" is turned into two numbers that shrink as time goes on.
LZ.newestFirst = function (field) {
    return '$sub(99999999,$replace($left(' + field + ',10),-,))$sub(999999,$replace($substr(' + field + ',12,19),:,))';
};

LZ.VIEWS = {
    // folder order: the tracks of one folder stay together (compilations too)
    albums: { icon: 'album', query: 'ALL', sort: '$directory_path(%path%) | %album% | %discnumber% | %tracknumber% | %filename%' },
    releases: { icon: 'copy' },   // library browser only
    artists: { icon: 'artist', query: 'ALL', sort: '%artist% | %date% | %album% | %discnumber% | %tracknumber%' },
    genres: { icon: 'tags', query: 'ALL', sort: '$meta(genre,0) | %album artist% | %date% | %album% | %discnumber% | %tracknumber%' },
    // record labels: the LABEL tag, or PUBLISHER as MP3 files call it
    labels: { icon: 'stamp', query: 'ALL', sort: '$if2($meta(label,0),$meta(publisher,0)) | %album artist% | %date% | %album% | %discnumber% | %tracknumber%' },
    folders: { icon: 'folder', query: 'ALL', sort: '%path%' },
    // "SORT BY" inside the query is not accepted when an autoplaylist is created from
    // a script, so newest-first is done with a sort pattern (see LZ.newestFirst).
    recent: { icon: 'recent', query: '%added% DURING LAST 4 WEEKS', sort: LZ.newestFirst('%added%'), needs: 'foo_playcount' },
    // What was heard to its end in the last four weeks (lizard's own record, the same one "Plays" counts with).
    history: { icon: 'history', sort: LZ.newestFirst('%jsp3_last_played%'), build: function () {
        return LZ.Side.list('history');
    } },
    // Most played, by lizard's own counter (full listens). The library browser shows it as
    // a ranking of albums; without that browser it is this list of tracks, the most played first.
    top: { icon: 'flame', sort: '$sub(99999999,$if2(%jsp3_playcount%,0))', build: function () {
        var out = fb.CreateHandleList();
        if (!fb.IsLibraryEnabled()) return out;
        var all = fb.GetLibraryItems(), n = LZ.tf('$if2(%jsp3_playcount%,0)').EvalWithMetadbs(all).toArray();
        for (var i = 0; i < n.length; i++) {
            if (!(parseInt(n[i], 10) > 0)) continue;
            var h = all.GetItem(i);
            out.AddItem(h);
            h.Dispose();
        }
        all.Dispose();
        out.SortByFormat(LZ.VIEWS.top.sort, 1);
        return out;
    } },
    // Tracks marked with the Loved switch of the heart picker (kept by JScript Panel 3).
    // The list is built by reading the mark of every library track, which is what the
    // heart itself does, rather than through a search query.
    loved: { icon: 'heart', sort: '$directory_path(%path%) | %album% | %discnumber% | %tracknumber% | %filename%', build: function () {
        return LZ.Side.list('loved');
    } }
};

// Fills a view that is an ordinary playlist built by lizard (see "build" above).
LZ.fillView = function (idx, def) {
    var hl = def.build();
    plman.ClearPlaylist(idx);
    if (hl.Count) plman.InsertPlaylistItems(idx, 0, hl);
    hl.Dispose();
};

LZ.browseIndex = function () {
    return LZ.cfg.browseGuid ? plman.FindByGUID(LZ.cfg.browseGuid) : -1;
};

// Library views are ONE managed autoplaylist that is replaced on demand, so the
// theme never keeps several library-wide autoplaylists alive. Also used by the
// statistics panel for "show tracks with missing tags" (custom query + label).
// Exception: a view that is being played is not thrown away - it stays as
// "\u25B6 name" until playback moves somewhere else, so the music does not stop
// at the end of the track just because another view was opened.
LZ.isPlayingFrom = function (idx) {
    return idx >= 0 && fb.IsPlaying && plman.PlayingPlaylist === idx;
};

// Removes the kept view once nothing plays from it. Returns true when removed.
LZ.dropKeptView = function () {
    if (!LZ.cfg.browseKeepGuid) return false;
    var k = plman.FindByGUID(LZ.cfg.browseKeepGuid);
    if (LZ.isPlayingFrom(k)) return false;
    if (k >= 0) plman.RemovePlaylist(k);
    LZ.cfg.browseKeepGuid = '';
    LZ.cfg.browseKeepView = '';
    LZ.saveCfg();
    return true;
};

LZ.browse = function (view, customQuery, customLabel, after) {
    var def = LZ.VIEWS[view];
    if (!def && !customQuery) return;
    if (def && def.needs && !fb.CheckComponent(def.needs)) {
        utils.ShowPopupMessage(LZ.t('needsComponent', def.needs), 'lizard');
        return;
    }
    LZ.dropKeptView();
    var idx = LZ.browseIndex();
    var kept = LZ.cfg.browseKeepGuid ? plman.FindByGUID(LZ.cfg.browseKeepGuid) : -1;
    if (!customQuery && idx >= 0 && LZ.cfg.browseView === view) {
        // a built list is brought up to date, unless it is playing right now
        if (def.build && !LZ.isPlayingFrom(idx)) LZ.fillView(idx, def);
        plman.ActivePlaylist = idx;
    } else if (!customQuery && kept >= 0 && LZ.cfg.browseKeepView === view) {
        // back to the view that is still playing: use it again instead of a copy
        if (idx >= 0) plman.RemovePlaylist(idx);
        kept = plman.FindByGUID(LZ.cfg.browseKeepGuid);
        plman.RenamePlaylist(kept, '\u25C6 ' + LZ.t('nav.' + view));
        LZ.cfg.browseGuid = LZ.cfg.browseKeepGuid;
        LZ.cfg.browseView = view;
        LZ.cfg.browseKeepGuid = '';
        LZ.cfg.browseKeepView = '';
        LZ.saveCfg();
        plman.ActivePlaylist = kept;
    } else {
        var at = plman.PlaylistCount;
        if (idx >= 0) {
            if (LZ.isPlayingFrom(idx) && kept < 0) {
                plman.RenamePlaylist(idx, '\u25B6 ' + plman.GetPlaylistName(idx).replace(/^\u25C6\s*/, ''));
                LZ.cfg.browseKeepGuid = LZ.cfg.browseGuid;
                LZ.cfg.browseKeepView = LZ.cfg.browseView;
                at = idx + 1;
            } else {
                plman.RemovePlaylist(idx);
                at = idx;
            }
        }
        var name = '\u25C6 ' + (customLabel || LZ.t('nav.' + view));
        var query = customQuery || def.query, sort = customQuery ? LZ.VIEWS.albums.sort : def.sort;
        var ni;
        if (!customQuery && def.build) {
            ni = plman.CreatePlaylist(at, name);
            LZ.fillView(ni, def);
        } else {
            ni = plman.CreateAutoPlaylist(at, name, query, sort, 1);
            // second try without sorting, in case the sort pattern is what was refused
            if (ni < 0) ni = plman.CreateAutoPlaylist(at, name, query, '', 0);
        }
        if (ni < 0) {
            LZ.cfg.browseGuid = '';
            LZ.cfg.browseView = '';
            LZ.saveCfg();
            utils.ShowPopupMessage(LZ.t('browseFailed', query), 'lizard');
            return;
        }
        LZ.cfg.browseGuid = plman.GetGUID(ni);
        LZ.cfg.browseView = customQuery ? 'custom' : view;
        LZ.saveCfg();
        plman.ActivePlaylist = ni;
    }
    // told before the layout is switched: switching rebuilds the panels
    if (after) after(LZ.cfg.browseGuid);
    LZ.toMain();
    window.Repaint();
};

// Select (and start) a track in a view that was just made. foobar2000 may fill a
// new autoplaylist a moment later and opening the view can rebuild the panels,
// so the wish is written down and carried out by whichever top bar is alive when
// the playlist has its tracks.
LZ.Pending = {
    path: LZ.dataDir + 'pending.json',
    set: function (guid, id, play) {
        LZ.writeJSON(this.path, { guid: guid, id: id || '', play: !!play, ts: utils.Now() });
        this.poll(0);
    },
    poll: function (n) {
        var p = LZ.readJSON(this.path, null);
        if (!p || !p.guid) return;
        if (utils.Now() - p.ts > 20) {
            utils.RemovePath(this.path);
            return;
        }
        var ni = plman.FindByGUID(p.guid), count = ni >= 0 ? plman.GetPlaylistItemCount(ni) : 0;
        if (!count) {
            if (n < 120) window.SetTimeout(function () { LZ.Pending.poll(n + 1); }, 120);
            return;
        }
        utils.RemovePath(this.path);
        var i = 0;
        if (p.id) {
            var items = plman.GetPlaylistItems(ni), ids = LZ.tf('%path%|%subsong%').EvalWithMetadbs(items).toArray();
            items.Dispose();
            for (var k = 0; k < ids.length; k++) {
                if (ids[k] === p.id) {
                    i = k;
                    break;
                }
            }
        }
        plman.ActivePlaylist = ni;
        plman.ClearPlaylistSelection(ni);
        plman.SetPlaylistSelectionSingle(ni, i, true);
        plman.SetPlaylistFocusItem(ni, i);
        if (p.play) plman.ExecutePlaylistDefaultAction(ni, i);
    }
};

// Where the fetching of pictures stands, as lines for the settings menu: how many names have a picture, how
// many have none anywhere, how many are tried again later; a break that is on; what went wrong last. (The
// library browser does the fetching and keeps these files; any panel can read them.)
LZ.PIC_SOURCES = { caa: 'Cover Art Archive', wikimedia: 'Wikimedia', discogs: 'Discogs', 'musicbrainz.org': 'MusicBrainz' };
LZ.picsStatus = function () {
    var known = LZ.readJSON(LZ.dataDir + 'pictures.json', null), st = LZ.readJSON(LZ.dataDir + 'pictures-status.json', null);
    var n = { ok: 0, none: 0, net: 0 }, out = [], last = null, k, now = utils.Now();
    if (known && typeof known === 'object' && !(known instanceof Array)) {
        for (k in known) {
            var e = known[k];
            if (!known.hasOwnProperty(k) || !e || typeof e.s !== 'string') continue;
            n[e.s === 'ok' || e.s === 'none' ? e.s : 'net']++;
            if (typeof e.e === 'string' && e.e && typeof e.t === 'number' && (!last || e.t > last.t)) last = e;
        }
    }
    if (!(n.ok + n.none + n.net)) return out;
    var clock = function (ts) {
        var d = new Date(ts * 1000);
        return d.getHours() + ':' + LZ.pad2(d.getMinutes());
    };
    out.push(LZ.t('pics.status', LZ.num(n.ok), LZ.num(n.none), LZ.num(n.net)));
    if (LZ.fits(st, { ts: 'n', pause: 'n' })) {
        if (st.pause > now) out.push(LZ.t('pics.paused', clock(st.pause)));
        if (st.off && typeof st.off === 'object') {
            for (k in st.off) if (st.off.hasOwnProperty(k) && typeof st.off[k] === 'number' && st.off[k] > now) out.push(LZ.t('pics.sourceOff', LZ.PIC_SOURCES[k] || k, clock(st.off[k])));
        }
    }
    if (last && now - last.t < 86400) out.push(LZ.t('pics.lastError', String(last.e).replace(/\s+/g, ' ').slice(0, 90)));
    return out;
};

// ---------------------------------------------------------------- settings menu (shared)

LZ.settingsMenu = function (x, y) {
    var m = window.CreatePopupMenu();
    var lang = window.CreatePopupMenu(), look = window.CreatePopupMenu(), pal = window.CreatePopupMenu();
    var lfm = window.CreatePopupMenu(), lay = window.CreatePopupMenu();
    var langs = [['en', 'English'], ['pl', 'Polski']];
    var i;
    for (i = 0; i < langs.length; i++) lang.AppendMenuItem(0, 10 + i, langs[i][1]);
    lang.CheckMenuRadioItem(10, 10 + langs.length - 1, 10 + (LZ.cfg.language === 'pl' ? 1 : 0));
    var modes = ['auto', 'dark', 'light'];
    for (i = 0; i < modes.length; i++) look.AppendMenuItem(0, 20 + i, LZ.t('appearance.' + modes[i]));
    look.CheckMenuRadioItem(20, 22, 20 + modes.indexOf(LZ.cfg.appearance));
    var pals = ['paper', 'sand', 'mint', 'slate', 'contrast'];
    for (i = 0; i < pals.length; i++) pal.AppendMenuItem(0, 30 + i, LZ.t('palette.' + pals[i]));
    pal.CheckMenuRadioItem(30, 34, 30 + Math.max(0, pals.indexOf(LZ.cfg.lightPalette)));
    lfm.AppendMenuItem(0, 40, LZ.t('lastfm.setUser'));
    lfm.AppendMenuItem(0, 41, LZ.t('lastfm.setKey'));
    lfm.AppendMenuItem(LZ.cfg.lastfm.autoSync ? 8 : 0, 42, LZ.t('lastfm.autoSync'));
    var nt = window.CreatePopupMenu(), npos = window.CreatePopupMenu(), ndur = window.CreatePopupMenu(), sup = window.CreatePopupMenu();
    var tc = LZ.cfg.toast, poses = ['top-right', 'top-left', 'bottom-right', 'bottom-left'], durs = [3, 5, 8];
    nt.AppendMenuItem(tc.enabled ? 8 : 0, 80, LZ.t('toast.enabled'));
    nt.AppendMenuItem(tc.skipFullscreen ? 8 : 0, 81, LZ.t('toast.skipFullscreen'));
    nt.AppendMenuItem(tc.skipFocused ? 8 : 0, 82, LZ.t('toast.skipFocused'));
    for (i = 0; i < poses.length; i++) npos.AppendMenuItem(0, 83 + i, LZ.t('toast.pos.' + poses[i]));
    npos.CheckMenuRadioItem(83, 86, 83 + Math.max(0, poses.indexOf(tc.position)));
    for (i = 0; i < durs.length; i++) ndur.AppendMenuItem(0, 87 + i, LZ.t('toast.seconds', durs[i]));
    ndur.CheckMenuRadioItem(87, 89, 87 + Math.max(0, durs.indexOf(tc.seconds)));
    npos.AppendTo(nt, 0, LZ.t('toast.position'));
    ndur.AppendTo(nt, 0, LZ.t('toast.duration'));
    nt.AppendMenuSeparator();
    nt.AppendMenuItem(0, 79, LZ.t('toast.test'));
    sup.AppendMenuItem(0, 90, 'PayPal');
    sup.AppendMenuItem(0, 91, 'BuyCoffee');
    lay.AppendMenuItem(0, 50, LZ.t('settings.layoutMain', LZ.cfg.layoutMain));
    lay.AppendMenuItem(0, 51, LZ.t('settings.layoutStats', LZ.cfg.layoutStats));

    lang.AppendTo(m, 0, LZ.t('settings.language'));
    look.AppendTo(m, 0, LZ.t('settings.appearance'));
    pal.AppendTo(m, 0, LZ.t('settings.palette'));
    nt.AppendTo(m, 0, LZ.t('settings.notifications'));
    m.AppendMenuItem(LZ.cfg.navCollapsed ? 8 : 0, 61, LZ.t('settings.navCollapsed'));
    m.AppendMenuItem(LZ.cfg.startView !== 'last' ? 8 : 0, 65, LZ.t('settings.startPlaying'));
    m.AppendMenuItem(LZ.cfg.hideBars ? 8 : 0, 62, LZ.t('settings.hideBars'));
    var frame = window.CreatePopupMenu();
    frame.AppendMenuItem(LZ.cfg.windowButtons ? 8 : 0, 74, LZ.t('frame.buttons'));
    frame.AppendMenuItem(0, 75, LZ.t('frame.how'));
    frame.AppendTo(m, 0, LZ.t('settings.frame'));
    var art = LZ.menuCommands(['/show artwork'])['/show artwork'];
    if (art) m.AppendMenuItem(art.Checked ? 8 : 0, 63, LZ.t('settings.playlistArt'));
    m.AppendMenuItem(LZ.cfg.visualiser ? 8 : 0, 60, LZ.t('settings.visualiser'));
    m.AppendMenuItem(LZ.cfg.waveform ? 8 : 0, 64, LZ.t('settings.waveform'));
    lfm.AppendTo(m, 0, 'Last.fm');
    var pic = window.CreatePopupMenu(), picCfg = LZ.cfg.pics || { on: false, discogs: '' };
    pic.AppendMenuItem(picCfg.on ? 8 : 0, 44, LZ.t('pics.on'));
    pic.AppendMenuItem(0, 45, LZ.t('pics.discogs') + (picCfg.discogs ? '  \u2713' : ''));
    // where the fetching stands (greyed lines: to read, not to click)
    var picLines = LZ.picsStatus();
    if (picLines.length) pic.AppendMenuSeparator();
    for (i = 0; i < picLines.length; i++) pic.AppendMenuItem(1, 46, picLines[i]);
    pic.AppendTo(m, 0, LZ.t('pics.title'));
    lay.AppendTo(m, 0, LZ.t('settings.layouts'));
    // sleep timer (the player bar keeps it) and the backup
    var sl = window.CreatePopupMenu(), sleepOn = LZ.cfg.sleepAt > 0 || LZ.cfg.sleepAlbum, mins = [15, 30, 45, 60, 90, 120];
    sl.AppendMenuItem(sleepOn ? 0 : 1, 110, LZ.t('sleep.turnOff'));
    sl.AppendMenuSeparator();
    for (i = 0; i < mins.length; i++) sl.AppendMenuItem(0, 111 + i, LZ.t('sleep.min', mins[i]));
    sl.AppendMenuItem(0, 130, LZ.t('sleep.custom'));
    sl.AppendMenuSeparator();
    sl.AppendMenuItem((fb.IsPlaying ? 0 : 1) | (LZ.cfg.sleepAlbum ? 8 : 0), 131, LZ.t('sleep.album'));
    sl.AppendTo(m, sleepOn ? 8 : 0, LZ.t('sleep.title'));
    var bk = window.CreatePopupMenu(), bkr = window.CreatePopupMenu(), backups = LZ.Backup.files().slice(0, 10);
    bk.AppendMenuItem(LZ.Backup.busy ? 1 : 0, 95, LZ.t('backup.make'));
    for (i = 0; i < backups.length; i++) bkr.AppendMenuItem(LZ.Backup.busy ? 1 : 0, 300 + i, LZ.Backup.label(backups[i]));
    if (!backups.length) bkr.AppendMenuItem(1, 299, LZ.t('backup.none'));
    bkr.AppendTo(bk, 0, LZ.t('backup.restore'));
    bk.AppendMenuSeparator();
    bk.AppendMenuItem(0, 97, LZ.t('backup.open'));
    bk.AppendTo(m, 0, LZ.t('backup.title'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 70, LZ.t('settings.preferences'));
    m.AppendMenuItem(0, 71, LZ.t('settings.openFolder'));
    m.AppendMenuItem(0, 73, LZ.t('settings.configure'));
    m.AppendMenuItem(0, 76, LZ.t('keys.title'));
    m.AppendMenuSeparator();
    sup.AppendTo(m, 0, LZ.t('settings.support'));
    m.AppendMenuItem(0, 72, LZ.t('settings.about', LZ.VERSION));

    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    var v;
    if (id >= 10 && id < 20) {
        if (langs[id - 10]) LZ.cfg.language = langs[id - 10][0];
    } else if (id >= 20 && id < 30) {
        if (modes[id - 20]) LZ.cfg.appearance = modes[id - 20];
    } else if (id >= 30 && id < 40) {
        if (pals[id - 30]) LZ.cfg.lightPalette = pals[id - 30];
    }
    else if (id === 40) {
        v = LZ.ask(LZ.t('lastfm.userPrompt'), 'Last.fm', LZ.cfg.lastfm.user);
        if (v === null) return;
        LZ.cfg.lastfm.user = LZ.trim(v);
    } else if (id === 41) {
        v = LZ.ask(LZ.t('lastfm.keyPrompt'), 'Last.fm', LZ.cfg.lastfm.apiKey);
        if (v === null) return;
        LZ.cfg.lastfm.apiKey = LZ.trim(v);
    } else if (id === 42) LZ.cfg.lastfm.autoSync = !LZ.cfg.lastfm.autoSync;
    else if (id === 44) {
        LZ.cfg.pics = { on: !picCfg.on, discogs: picCfg.discogs || '' };
    } else if (id === 45) {
        v = LZ.ask(LZ.t('pics.discogsPrompt'), 'Discogs', picCfg.discogs || '');
        if (v === null) return;
        LZ.cfg.pics = { on: !!picCfg.on, discogs: LZ.trim(v) };
    }
    else if (id === 50) {
        v = LZ.ask(LZ.t('settings.layoutPrompt'), 'lizard', LZ.cfg.layoutMain);
        if (!v || !LZ.trim(v)) return;
        LZ.cfg.layoutMain = LZ.trim(v);
    } else if (id === 51) {
        v = LZ.ask(LZ.t('settings.layoutPrompt'), 'lizard', LZ.cfg.layoutStats);
        if (!v || !LZ.trim(v)) return;
        LZ.cfg.layoutStats = LZ.trim(v);
    } else if (id === 60) LZ.cfg.visualiser = !LZ.cfg.visualiser;
    else if (id === 61) LZ.cfg.navCollapsed = !LZ.cfg.navCollapsed;
    else if (id === 65) LZ.cfg.startView = LZ.cfg.startView === 'last' ? 'playing' : 'last';
    else if (id === 62) {
        LZ.cfg.hideBars = !LZ.cfg.hideBars;
        LZ.cfg.barsApplied = true;
        LZ.setFoobarBars(!LZ.cfg.hideBars);
    } else if (id === 74) {
        LZ.cfg.windowButtons = !LZ.cfg.windowButtons;
    } else if (id === 75) {
        // the top bar knows the numbers for UI Wizard
        LZ.notify('frameHelp');
        LZ.emit('frameHelp');
        return;
    } else if (id === 64) {
        LZ.cfg.waveform = !LZ.cfg.waveform;
    } else if (id === 63) {
        fb.RunMainMenuCommand(art.FullPath);
        LZ.menuKept = null;
        return;
    }
    else if (id === 79) {
        LZ.Toast.show(fb.GetNowPlaying() || fb.GetFocusItem(), true);
        return;
    } else if (id === 80) tc.enabled = !tc.enabled;
    else if (id === 81) tc.skipFullscreen = !tc.skipFullscreen;
    else if (id === 82) tc.skipFocused = !tc.skipFocused;
    else if (id >= 83 && id <= 86) tc.position = poses[id - 83];
    else if (id >= 87 && id <= 89) tc.seconds = durs[id - 87];
    else if (id === 90 || id === 91) {
        utils.Run(id === 90 ? LZ.DONATE.paypal : LZ.DONATE.buycoffee);
        return;
    }
    else if (id === 70) {
        fb.ShowPreferences();
        return;
    } else if (id === 71) {
        utils.Run(LZ.root);
        return;
    } else if (id === 73) {
        window.ShowConfigure();
        return;
    } else if (id === 72) {
        LZ.About.ask();
        return;
    } else if (id === 76) {
        utils.ShowPopupMessage(LZ.t('keys.help'), 'lizard');
        return;
    } else if (id === 95) {
        LZ.Backup.make();
        return;
    } else if (id === 97) {
        utils.CreateFolder(LZ.Backup.dir);
        utils.Run(LZ.Backup.dir);
        return;
    } else if (id >= 300 && id < 300 + backups.length) {
        LZ.Backup.restore(backups[id - 300]);
        return;
    } else if (id >= 110 && id <= 131) {
        // the player bar runs the timer: told here, or asked from another panel
        var arg = id === 110 ? 'off' : (id === 131 ? 'album' : (id === 130 ? 'ask' : String(mins[id - 111])));
        if (arg === 'ask') {
            v = LZ.ask(LZ.t('sleep.customPrompt'), LZ.t('sleep.title'), '20');
            if (v === null) return;
            if (!LZ.minutesOf(v)) {
                LZ.say(LZ.t('sleep.bad'));
                return;
            }
            arg = String(LZ.minutesOf(v));
        }
        if (typeof PB !== 'undefined' && PB.Sleep) PB.Sleep.cmd(arg);
        else LZ.notify('cmd', 'sleep:' + arg);
        return;
    } else return;
    LZ.applyConfig();
    LZ.saveCfg();
};

// ---------------------------------------------------------------- backup

// Everything lizard has collected, in one file: for every track that has any - the
// plays, the heart, the rating, the skips, first and last played (the playback
// statistics of JScript Panel 3, which lizard counts with) - the settings, and the
// files of the listening history. profile\lizard\backup\lizard-backup-<date>.json
//
// Restoring never takes anything away: the higher number of plays stays, hearts and
// ratings are added where there are none, the earliest "first played" and the latest
// "last played" win, and a history file that exists is left as it is. Tracks are
// known by artist and title, the way JScript Panel 3 itself keeps its statistics.
LZ.say = function (text) {
    if (typeof PB !== 'undefined' && PB.say) PB.say(text);
    else LZ.notify('say', text);
};

// "2026-11-27 21:15:03" (local time, as foobar2000 writes dates) -> seconds since 1970, or 0
LZ.stampOf = function (text) {
    var m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)/.exec(text || '');
    if (!m) return 0;
    return Math.floor(new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() / 1000);
};

LZ.Backup = {
    dir: LZ.root + 'backup\\',
    busy: false,
    FIELDS: '[%jsp3_playcount%]\t[%jsp3_loved%]\t[%jsp3_rating%]\t[%jsp3_skipcount%]\t[%jsp3_first_played%]\t[%jsp3_last_played%]\t$lower($meta(artist,0) - %title%)',
    // settings that belong to this installation or this moment, not to a backup
    SKIP: /Guid$|^(playsV|seekV|place|side|shuffle|shuffleFrom|shuffleScope|shuffleLabel|sleepAt|sleepAlbum|lovedStale|libSourceSort|barsApplied|recentPlaylists)$/,
    HISTORY: ['plays', 'lastfm'],
    // A backup is a file that is passed on (to another computer, to someone who helps): what opens an account -
    // the API key of Last.fm, the token of Discogs - stays out of it. Restoring keeps the ones that are set.
    withoutKeys: function (cfg) {
        cfg = LZ.clone(cfg || {});
        if (cfg.lastfm && typeof cfg.lastfm === 'object') delete cfg.lastfm.apiKey;
        if (cfg.pics && typeof cfg.pics === 'object') delete cfg.pics.discogs;
        return cfg;
    },
    files: function () {
        if (!utils.IsFolder(this.dir)) return [];
        return utils.ListFiles(this.dir).toArray().filter(function (f) { return /\\lizard-backup-[^\\]*\.json$/i.test(f); }).sort().reverse();
    },
    // one row of FIELDS as [plays, loved, rating, skips, first, last] and the key of the track
    parse: function (row) {
        var p = row.split('\t');
        return {
            key: p.slice(6).join('\t'),
            v: [parseInt(p[0], 10) || 0, parseInt(p[1], 10) > 0 ? 1 : 0, Math.min(5, parseInt(p[2], 10) || 0), parseInt(p[3], 10) || 0, LZ.stampOf(p[4]), LZ.stampOf(p[5])]
        };
    },
    // The library, a slice at a time: each(part, rows) for every slice, then done().
    scan: function (each, done) {
        var rest = fb.GetLibraryItems(), tf = LZ.tf(this.FIELDS);
        var step = function () {
            var n = Math.min(10000, rest.Count);
            if (n > 0) {
                var part = rest.Take(n);
                each(part, tf.EvalWithMetadbs(part).toArray());
                part.Dispose();
                var next = rest.Drop(n);
                rest.Dispose();
                rest = next;
            }
            if (rest.Count > 0) {
                window.SetTimeout(step, 20);
                return;
            }
            rest.Dispose();
            done();
        };
        window.SetTimeout(step, 1);
    },
    make: function () {
        if (this.busy) return;
        if (!fb.IsLibraryEnabled()) {
            utils.ShowPopupMessage(LZ.t('lib.noLibrary'), 'lizard');
            return;
        }
        var self = this, stats = {}, count = 0, total = 0;
        this.busy = true;
        LZ.say(LZ.t('backup.making'));
        this.scan(function (part, rows) {
            total += rows.length;
            for (var i = 0; i < rows.length; i++) {
                var r = self.parse(rows[i]), v = r.v;
                if (!r.key || stats.hasOwnProperty(r.key) || !(v[0] || v[1] || v[2] || v[3] || v[4] || v[5])) continue;
                stats[r.key] = v;
                count++;
            }
        }, function () {
            var files = {}, nFiles = 0, i, k;
            for (i = 0; i < self.HISTORY.length; i++) {
                var folder = LZ.dataDir + self.HISTORY[i] + '\\', list = utils.IsFolder(folder) ? utils.ListFiles(folder).toArray() : [];
                for (k = 0; k < list.length; k++) {
                    if (!/\.tsv$/i.test(list[k])) continue;
                    files[self.HISTORY[i] + '\\' + list[k].replace(/^.*\\/, '')] = LZ.readText(list[k]);
                    nFiles++;
                }
            }
            // where the sources of the history stand (without what is only of the moment)
            var states = ['lastfm-state.json', 'listenbrainz-state.json'];
            for (i = 0; i < states.length; i++) {
                var st = LZ.readJSON(LZ.dataDir + states[i], null);
                if (!st) continue;
                delete st.job;
                delete st.err;
                files[states[i]] = JSON.stringify(st);
            }
            var d = new Date(), name = 'lizard-backup-' + d.getFullYear() + '-' + LZ.pad2(d.getMonth() + 1) + '-' + LZ.pad2(d.getDate()) + '-' + LZ.pad2(d.getHours()) + LZ.pad2(d.getMinutes()) + '.json';
            utils.CreateFolder(self.dir);
            var ok = LZ.writeJSON(self.dir + name, {
                lizard: 'backup', v: 1, made: utils.Now(), version: LZ.VERSION, library: total, tracks: count,
                config: self.withoutKeys(LZ.readJSON(LZ.cfgPath, {})), stats: stats, files: files
            });
            self.busy = false;
            LZ.say('');
            utils.ShowPopupMessage(ok === false ? LZ.t('backup.failed', self.dir + name) : LZ.t('backup.made', LZ.num(count), nFiles, name, self.dir), 'lizard');
        });
    },
    restore: function (path) {
        if (this.busy) return;
        var doc = LZ.readJSON(path, null), name = String(path).replace(/^.*\\/, ''), self = this;
        if (!doc || doc.lizard !== 'backup' || !doc.stats || typeof doc.stats !== 'object') {
            utils.ShowPopupMessage(LZ.t('backup.bad', name), 'lizard');
            return;
        }
        if (utils.MessageBox(LZ.t('backup.restoreConfirm', name, doc.made ? LZ.dateLabel(doc.made) : '?', LZ.num(doc.tracks || 0)), 'lizard', 4 + 32) !== 6) return;
        if (!fb.IsLibraryEnabled()) {
            utils.ShowPopupMessage(LZ.t('lib.noLibrary'), 'lizard');
            return;
        }
        var found = {}, nFound = 0, changedN = 0;
        this.busy = true;
        LZ.say(LZ.t('backup.restoring'));
        this.scan(function (part, rows) {
            var changed = fb.CreateHandleList();
            for (var i = 0; i < rows.length; i++) {
                var r = self.parse(rows[i]);
                if (!r.key || !doc.stats.hasOwnProperty(r.key)) continue;
                var w = doc.stats[r.key], c = r.v;
                if (!(w instanceof Array)) continue;
                if (!found[r.key]) {
                    found[r.key] = 1;
                    nFound++;
                }
                var plays = Math.max(c[0], +w[0] || 0), loved = c[1] || (w[1] ? 1 : 0), stars = c[2] || Math.min(5, +w[2] || 0), skips = Math.max(c[3], +w[3] || 0);
                var first = c[4] && w[4] ? Math.min(c[4], +w[4]) : (c[4] || +w[4] || 0), last = Math.max(c[5], +w[5] || 0);
                if (plays === c[0] && loved === c[1] && stars === c[2] && skips === c[3] && first === c[4] && last === c[5]) continue;
                var h = part.GetItem(i);
                if (plays !== c[0]) h.SetPlaycount(plays);
                if (loved !== c[1]) h.SetLoved(loved);
                if (stars !== c[2]) h.SetRating(stars);
                if (skips !== c[3]) h.SetSkipcount(skips);
                if (first !== c[4]) h.SetFirstPlayed(first);
                if (last !== c[5]) h.SetLastPlayed(last);
                changed.AddItem(h);
                h.Dispose();
                changedN++;
            }
            if (changed.Count) changed.RefreshStats();
            changed.Dispose();
        }, function () {
            // the files of the listening history: put back where there is none
            var files = doc.files || {}, written = 0, k;
            for (k in files) {
                if (!files.hasOwnProperty(k) || !/^((plays|lastfm)\\[^\\\/:*?"<>|]+\.tsv|(lastfm|listenbrainz)-state\.json)$/i.test(k)) continue;
                var target = LZ.dataDir + k;
                if (utils.IsFile(target)) continue;
                if (k.indexOf('\\') > 0) {
                    utils.CreateFolder(LZ.dataDir + k.replace(/\\[^\\]*$/, '') + '\\');
                    written++;
                }
                utils.WriteTextFile(target, String(files[k]));
            }
            // the settings, without what belongs to this installation
            var cfg = doc.config || {}, keys = [];
            for (k in cfg) {
                if (!cfg.hasOwnProperty(k) || self.SKIP.test(k) || !LZ.DEFAULTS.hasOwnProperty(k)) continue;
                // (a backup carries no keys of accounts: the ones set here stay)
                if (k === 'lastfm' && cfg[k] && typeof cfg[k] === 'object' && !cfg[k].apiKey) cfg[k].apiKey = LZ.cfg.lastfm.apiKey;
                if (k === 'pics' && cfg[k] && typeof cfg[k] === 'object' && !cfg[k].discogs) cfg[k].discogs = (LZ.cfg.pics || {}).discogs || '';
                if (JSON.stringify(LZ.cfg[k]) === JSON.stringify(cfg[k])) continue;
                LZ.cfg[k] = cfg[k];
                keys.push(k);
            }
            if (keys.length) {
                LZ.applyConfig(keys);
                LZ.saveCfg();
            }
            // the lists that are kept follow what was restored
            LZ.Side.rebuild('history');
            LZ.Side.rebuild('loved');
            // the statistics, when this is their panel, read the history again
            if (typeof SD !== 'undefined' && SD.loadHistory) {
                SD.LFM.load();
                SD.LB.load();
                SD.loadHistory();
            }
            self.busy = false;
            LZ.say('');
            window.Repaint();
            utils.ShowPopupMessage(LZ.t('backup.restored', LZ.num(nFound), LZ.num(doc.tracks || 0), LZ.num(changedN), written), 'lizard');
        });
    },
    label: function (path) {
        return String(path).replace(/^.*\\lizard-backup-/i, '').replace(/\.json$/i, '');
    }
};

// Lets the panel follow changed settings. keys: the names of the settings that
// changed (none given: anything may have). Language and palette are read again
// only when one of them is among the changes.
LZ.LOOK_KEYS = ['language', 'appearance', 'lightPalette'];
LZ.applyConfig = function (keys) {
    if (LZ.touches(keys, LZ.LOOK_KEYS)) {
        LZ.loadLang();
        LZ.buildPalette();
        LZ.widthCache = {};
        LZ.widthCacheSize = 0;
    }
    LZ.emit('config', keys);
    window.Repaint();
};

// ---------------------------------------------------------------- add to playlist (shared)

// Used by the heart in the player bar. The lizard-styled picker lives in the
// Now playing panel; the player bar falls back to a Windows menu when that
// panel is not in the current layout.
LZ.Pick = {
    // Playlists the track can be added to: everything except the managed library
    // view, autoplaylists and playlists locked against adding.
    targets: function (handle) {
        var out = [], browse = LZ.browseIndex();
        for (var i = 0; i < plman.PlaylistCount; i++) {
            if (i === browse || LZ.isInternal(i) || plman.IsAutoPlaylist(i) || (plman.GetPlaylistLockFilterMask(i) & 1)) continue;
            var count = plman.GetPlaylistItemCount(i), has = false;
            // membership check only for reasonably sized playlists, to keep it instant
            if (count > 0 && count <= 20000) {
                var items = plman.GetPlaylistItems(i);
                has = items.Find(handle) >= 0;
                items.Dispose();
            }
            out.push({ idx: i, name: plman.GetPlaylistName(i), count: count, has: has, guid: plman.GetGUID(i) });
        }
        return out;
    },
    recent: function (list) {
        var byGuid = {};
        for (var i = 0; i < list.length; i++) byGuid[list[i].guid] = list[i];
        return (LZ.cfg.recentPlaylists || []).map(function (g) { return byGuid[g]; }).filter(function (t) { return !!t; });
    },
    remember: function (guid) {
        var list = (LZ.cfg.recentPlaylists || []).filter(function (g) { return g !== guid; });
        list.unshift(guid);
        LZ.cfg.recentPlaylists = list.slice(0, 5);
        LZ.saveCfg();
    },
    add: function (idx, handle) {
        var hl = fb.CreateHandleList(handle);
        plman.InsertPlaylistItems(idx, plman.GetPlaylistItemCount(idx), hl, false);
        hl.Dispose();
        LZ.Pick.remember(plman.GetGUID(idx));
        return LZ.t('heart.added', plman.GetPlaylistName(idx));
    },
    remove: function (idx, handle) {
        var items = plman.GetPlaylistItems(idx), pos = [], first = items.Find(handle);
        // start at the first match: nothing before it has to be compared
        for (var j = first; j >= 0 && j < items.Count; j++) {
            if (j === first || items.GetItem(j).Compare(handle)) pos.push(j);
        }
        items.Dispose();
        if (!pos.length) return '';
        plman.ClearPlaylistSelection(idx);
        plman.SetPlaylistSelection(idx, pos, true);
        plman.RemovePlaylistSelection(idx, false);
        return LZ.t('heart.removed', plman.GetPlaylistName(idx));
    },
    // ticked = the track is already there, so choosing it takes the track out
    toggle: function (t, handle) {
        // the list was made when the picker opened; playlists may have been added, removed or moved since, so the playlist is looked up again
        var idx = t.guid ? plman.FindByGUID(t.guid) : t.idx;
        if (idx < 0 || LZ.isInternal(idx) || plman.IsAutoPlaylist(idx)) return '';
        return t.has ? LZ.Pick.remove(idx, handle) : LZ.Pick.add(idx, handle);
    },
    newPlaylist: function (handle, suggestion) {
        var name = LZ.ask(LZ.t('pl.newPrompt'), 'lizard', suggestion || '');
        if (!name || !LZ.trim(name)) return '';
        name = LZ.trim(name);
        var ni = plman.CreatePlaylist(plman.PlaylistCount, name);
        return LZ.Pick.add(ni, handle);
    },
    create: function (handle, name) {
        var ni = plman.CreatePlaylist(plman.PlaylistCount, name);
        return LZ.Pick.add(ni, handle);
    },
    toggleLoved: function (handle) {
        var loved = parseInt(LZ.tf('%jsp3_loved%').EvalWithMetadb(handle), 10) > 0;
        handle.SetLoved(loved ? 0 : 1);
        var hl = fb.CreateHandleList(handle);
        hl.RefreshStats();
        LZ.Side.loved(loved ? null : handle);       // the kept Loved list follows
        // an open Loved view follows the switch straight away
        var idx = LZ.cfg.browseView === 'loved' ? LZ.browseIndex() : -1;
        if (idx >= 0) {
            if (!loved) {
                plman.InsertPlaylistItems(idx, plman.GetPlaylistItemCount(idx), hl);
            } else {
                var items = plman.GetPlaylistItems(idx), at = items.Find(handle);
                items.Dispose();
                if (at >= 0) {
                    plman.ClearPlaylistSelection(idx);
                    plman.SetPlaylistSelectionSingle(idx, at, true);
                    plman.RemovePlaylistSelection(idx);
                }
            }
        }
        hl.Dispose();
        return !loved;
    }
};

// ---------------------------------------------------------------- release types

// Which tags say what kind of release an album is, the names shown and their order.
// Change these three tables to fit your own tags.
LZ.Release = {};
LZ.Release.TYPE_TAGS = ['releasetype', 'release type', 'musicbrainz album type', 'musicbrainz_albumtype', 'albumtype',
    'releasestatus', 'release status', 'musicbrainz album status', 'musicbrainz_albumstatus'];
// What is shown, in this order. When a release carries several values the first
// match in PRIORITY wins (a live album is "Live", a promo single is "Promo").
LZ.Release.TYPES = [['promo', 'Promo'], ['bootleg', 'Bootleg'], ['other', 'Other'], ['single', 'Single'], ['album', 'Album'], ['ep', 'EP'],
    ['fm', 'FM'], ['djmix', 'DJ-Mix'], ['remix', 'Remix'], ['ost', 'OST'], ['live', 'Live'], ['mixtape', 'Mixtape'], ['comp', 'Comp'], ['demo', 'Demo'], ['none', 'No Tag']];
LZ.Release.VALUES = { promotion: 'promo', promo: 'promo', bootleg: 'bootleg', other: 'other', single: 'single', album: 'album', ep: 'ep',
    broadcast: 'fm', 'dj-mix': 'djmix', djmix: 'djmix', 'dj mix': 'djmix', remix: 'remix', soundtrack: 'ost', live: 'live',
    'mixtape/street': 'mixtape', mixtape: 'mixtape', street: 'mixtape', compilation: 'comp', demo: 'demo' };
LZ.Release.PRIORITY = ['promo', 'bootleg', 'demo', 'djmix', 'mixtape', 'remix', 'ost', 'live', 'comp', 'fm', 'single', 'ep', 'album', 'other'];

LZ.Release.typePattern = function () {
    var parts = [];
    for (var i = 0; i < LZ.Release.TYPE_TAGS.length; i++) parts.push('[$meta_sep(' + LZ.Release.TYPE_TAGS[i] + ',;)]');
    return '$lower(' + parts.join(';') + ')';
};

// "album;live" -> 'live'; no value -> 'none'; a value lizard does not know -> 'other'
LZ.Release.typeOf = function (text) {
    var tokens = text.split(/[;,+]/), found = LZ.dict(), any = false;
    for (var i = 0; i < tokens.length; i++) {
        var t = LZ.trim(tokens[i]);
        if (!t || t === 'official') continue;
        any = true;
        if (LZ.Release.VALUES[t]) found[LZ.Release.VALUES[t]] = true;
    }
    if (!any) return 'none';
    for (i = 0; i < LZ.Release.PRIORITY.length; i++) if (found[LZ.Release.PRIORITY[i]]) return LZ.Release.PRIORITY[i];
    return 'other';
};


// ---------------------------------------------------------------- playing lists and shuffle

// lizard plays library content (an album, an artist, a whole view) and shuffled
// lists from one playlist of its own, kept out of the sidebar. A shuffle is a
// real list in random order, so "Up next" can show what is coming - foobar2000's
// own shuffle decides at the last moment and cannot be shown.
LZ.Play = {
    SHUFFLE_SIZE: 1000,
    ID: '%path%|%subsong%',
    playlist: function (name) {
        var idx = LZ.cfg.libGuid ? plman.FindByGUID(LZ.cfg.libGuid) : -1;
        if (idx < 0) {
            idx = plman.CreatePlaylist(plman.PlaylistCount, name);
            LZ.cfg.libGuid = plman.GetGUID(idx);
            LZ.saveCfg();
        } else {
            if (plman.GetPlaylistName(idx) !== name) plman.RenamePlaylist(idx, name);
            plman.ClearPlaylist(idx);
        }
        return idx;
    },
    // Puts the list into lizard's playlist and starts at index.
    start: function (list, index, name) {
        var idx = this.playlist(name);
        plman.InsertPlaylistItems(idx, 0, list);
        if (list.Count) plman.ExecutePlaylistDefaultAction(idx, LZ.clamp(index, 0, list.Count - 1));
        return idx;
    },
    // The same track keeps playing from where it was when the list under it is
    // swapped: the position is written down and picked up by the player bar.
    resumePath: LZ.dataDir + 'resume.json',
    keep: function (handle) {
        if (!handle || !fb.IsPlaying) return;
        LZ.writeJSON(this.resumePath, { id: LZ.tf(this.ID).EvalWithMetadb(handle), pos: fb.PlaybackTime, ts: utils.Now() });
    },
    // Returns the position to continue from when this track start is such a swap.
    resumed: function (handle, take) {
        var r = LZ.readJSON(this.resumePath, null);
        if (!r || utils.Now() - r.ts > 4 || !handle || LZ.tf(this.ID).EvalWithMetadb(handle) !== r.id) return -1;
        if (take) utils.RemovePath(this.resumePath);
        return r.pos;
    },
    // Is the playing track an entry of lizard's own playlist? Returns its place there, or -1.
    ownSpot: function () {
        var idx = LZ.cfg.libGuid ? plman.FindByGUID(LZ.cfg.libGuid) : -1;
        if (idx < 0 || !fb.IsPlaying) return -1;
        var loc = plman.GetPlayingItemLocation();
        return loc.IsValid && loc.PlaylistIndex === idx ? loc.PlaylistItemIndex : -1;
    },
    // The list under the playing track is replaced without touching the track itself:
    // everything else leaves lizard's playlist, `before` goes in front of the track and
    // `after` behind it. The music carries on without a break - nothing is started
    // again. Returns false when the playing track is not in lizard's playlist.
    around: function (before, after, name) {
        var at = this.ownSpot();
        if (at < 0) return false;
        var idx = plman.FindByGUID(LZ.cfg.libGuid), n = plman.GetPlaylistItemCount(idx), others = [], i;
        for (i = 0; i < n; i++) if (i !== at) others.push(i);
        plman.ClearPlaylistSelection(idx);
        if (others.length) {
            plman.SetPlaylistSelection(idx, others, true);
            plman.RemovePlaylistSelection(idx);
        }
        if (after && after.Count) plman.InsertPlaylistItems(idx, 1, after);
        if (before && before.Count) plman.InsertPlaylistItems(idx, 0, before);
        if (name && plman.GetPlaylistName(idx) !== name) plman.RenamePlaylist(idx, name);
        return true;
    },
    // A random selection from pool, with `first` in front, as the playing list.
    // scope: what the pool is (lib, playlist, history, loved) - kept so that switching
    // shuffle off knows what to put back in order.
    shuffle: function (pool, first, label, fromGuid, scope) {
        LZ.cfg.shuffleScope = scope || (fromGuid ? 'playlist' : 'lib');
        LZ.cfg.shuffleLabel = label || '';
        pool.Randomise();
        var list = pool.Take(this.SHUFFLE_SIZE), name = '\u25C6 ' + LZ.t('play.shuffle') + ' \u00B7 ' + label;
        if (first) {
            var at = list.Find(first);
            if (at >= 0) list.RemoveByIdx(at);
            if (list.Count >= this.SHUFFLE_SIZE) list.RemoveByIdx(list.Count - 1);
        }
        LZ.cfg.shuffleFrom = fromGuid || '';
        if (plman.PlaybackOrder !== 0) plman.PlaybackOrder = 0;
        var np = fb.IsPlaying ? fb.GetNowPlaying() : null, idx;
        if (first && np && np.Compare(first) && this.around(null, list, name)) {
            // the track that plays stays as it is; only what follows is mixed
            idx = plman.FindByGUID(LZ.cfg.libGuid);
        } else {
            if (first) {
                list.InsertItem(0, first);
                // the playing track goes on from where it is; a track that is only now chosen starts at its beginning
                if (np && np.Compare(first)) this.keep(first);
            }
            idx = this.start(list, 0, name);
        }
        list.Dispose();
        // what is mixed, and under which name, is for every panel to know (the player bar says it in the tip
        // of its button and puts it back in order when shuffle is switched off): saved here, not left to
        // whoever asked - a row played in a ranked list did not, and the bar went on with the old answer
        LZ.saveCfg();
        return idx;
    },
    // Shuffle of an ordinary playlist (the one that is playing or open).
    shufflePlaylist: function (src, first) {
        if (src < 0 || src >= plman.PlaylistCount) return;
        var pool = plman.GetPlaylistItems(src), label = plman.GetPlaylistName(src).replace(/^[\u25C6\u25B6]\s*/, '');
        var guid = plman.GetGUID(src);
        if (pool.Count) this.shuffle(pool, first, label, guid);
        pool.Dispose();
        LZ.saveCfg();
    },
    isOwn: function (idx) {
        return idx >= 0 && !!LZ.cfg.libGuid && plman.GetGUID(idx) === LZ.cfg.libGuid;
    },
    // Shuffle inside History or Loved: only the tracks of that list, `first` in front.
    shuffleSide: function (mode, first) {
        var pool = LZ.sideList(mode);
        if (pool.Count) this.shuffle(pool, first, LZ.t('nav.' + mode), '', mode);
        pool.Dispose();
    },
    // Shuffle off for such a mix: the list in its own order around the playing track
    // (behind it, when the track is not on the list). The music carries on.
    orderSide: function (mode) {
        var np = fb.IsPlaying ? fb.GetNowPlaying() : null;
        if (!np || this.ownSpot() < 0) return false;
        var list = LZ.sideList(mode), at = list.Find(np);
        var before = at > 0 ? list.Take(at) : fb.CreateHandleList(), after = list.Drop(at + 1);
        this.around(before, after, '\u25C6 ' + LZ.t('nav.' + mode));
        before.Dispose();
        after.Dispose();
        list.Dispose();
        return true;
    },
    // Shuffle off for a mix from the library while the library browser is not on screen
    // (the layout with the playlist view, the statistics): the album of the playing
    // track is looked up and put around the track in its own order.
    orderAlbum: function () {
        var np = fb.IsPlaying ? fb.GetNowPlaying() : null;
        if (!np || this.ownSpot() < 0 || !fb.IsLibraryEnabled()) return false;
        var key = LZ.tf('$directory_path(%path%)\t%album%').EvalWithMetadb(np), dir = key.split('\t')[0], found = null;
        try {
            found = fb.GetLibraryItems('%path% HAS "' + dir.replace(/"/g, '') + '"');
        } catch (e) { LZ.oops(e, 'core#9'); }
        if (!found) return false;
        found.SortByFormat('%discnumber% | %tracknumber% | %filename%', 1);
        var keys = LZ.tf('$directory_path(%path%)\t%album%').EvalWithMetadbs(found).toArray();
        var before = fb.CreateHandleList(), after = fb.CreateHandleList(), passed = false;
        for (var i = 0; i < keys.length; i++) {
            if (keys[i] !== key) continue;
            var h = found.GetItem(i);
            if (h.Compare(np)) passed = true;
            else (passed ? after : before).AddItem(h);
            h.Dispose();
        }
        found.Dispose();
        var done = passed && this.around(before, after, '\u25C6 ' + LZ.tf('$if2($meta(album artist),%artist%) \u2013 %album%').EvalWithMetadb(np));
        before.Dispose();
        after.Dispose();
        return done;
    },
    // Shuffle switched off: back to the playlist the shuffle was made from, at the same
    // track. Returns false when the mix was not made from a playlist (the library
    // browser then puts the album of the track in order: LIB.inOrder).
    unshuffle: function () {
        var src = LZ.cfg.shuffleFrom ? plman.FindByGUID(LZ.cfg.shuffleFrom) : -1, np = fb.IsPlaying ? fb.GetNowPlaying() : null;
        LZ.cfg.shuffleFrom = '';
        if (src < 0 || !np || !this.isOwn(plman.PlayingPlaylist)) return false;
        var items = plman.GetPlaylistItems(src), at = items.Find(np);
        items.Dispose();
        if (at < 0) return false;
        this.keep(np);
        plman.ExecutePlaylistDefaultAction(src, at);
        return true;
    }
};

// ---------------------------------------------------------------- playback queue

// foobar2000 has a playback queue, but a script panel can no longer read it
// (JScript Panel 3 removed those calls). lizard therefore keeps its own list of
// what is queued, in data\queue.json:
//   * what is queued through lizard is written down exactly;
//   * what is queued with foobar2000's own "Add to playback queue" is noted from
//     the tracks that were selected at that moment (the player bar does this);
//   * a queued track that starts playing is taken off the list.
// Removing and clearing go through foobar2000's own commands, so both stay equal.
LZ.Queue = {
    path: LZ.dataDir + 'queue.json',
    ID: '%path%|%subsong%',
    read: function () {
        var q = LZ.readJSON(this.path, null);
        return q && q.items instanceof Array ? q : { items: [], own: 0 };
    },
    write: function (q) {
        if (!q.items.length) delete q.before;      // an empty queue has no earlier order to go back to
        LZ.writeJSON(this.path, q);
        LZ.notify('queue');
        LZ.emit('queue');
    },
    entries: function (list) {
        var rows = LZ.tf(this.ID + '\t$if2(%title%,%filename%)\t$if2(%artist%,?)\t%length%\t%path%\t$directory_path(%path%)|%album%').EvalWithMetadbs(list).toArray(), out = [];
        var asked = {}, n = 0;
        for (var i = 0; i < rows.length; i++) {
            var r = rows[i].split('\t');
            // art: which small cover belongs to the entry. The cover is saved to disk now, while
            // the track is at hand, so the queue can show it later without searching the library.
            out.push({ id: r[0], title: r[1], artist: r[2], length: r[3], path: r[4], art: r[5] || '' });
            if (r[5] && !asked[r[5]] && n < 8) {
                asked[r[5]] = 1;
                n++;
                LZ.Art.get(list.GetItem(i), 40, true);
            }
        }
        return out;
    },
    add: function (list) {
        if (!list || !list.Count) return;
        var q = this.read();
        q.items = q.items.concat(this.entries(list));
        q.own = utils.Now();
        this.write(q);
        list.RunContextCommand('Add to playback queue');
        // (queueing a long list takes a while: foobar2000 tells of it afterwards, and that is still lizard's doing)
        this.stamp(this.read());
    },
    // The track of a queue entry, looked up in the library by its path.
    handle: function (entry) {
        var list = null, found = null;
        try {
            list = fb.GetLibraryItems('%path% IS "' + String(entry.path).replace(/"/g, '') + '"');
        } catch (e) { LZ.oops(e, 'core#10'); }
        if (!list) return null;
        var ids = LZ.tf(this.ID).EvalWithMetadbs(list).toArray();
        for (var i = 0; i < ids.length && !found; i++) if (ids[i] === entry.id) found = list.GetItem(i);
        list.Dispose();
        return found;
    },
    // The tracks of several entries, found with one search through the library per 30 entries.
    handles: function (entries) {
        var out = fb.CreateHandleList(), want = {}, i;
        for (i = 0; i < entries.length; i++) want[entries[i].id] = true;
        for (var from = 0; from < entries.length; from += 30) {
            var part = entries.slice(from, from + 30), list = null;
            var query = part.map(function (e) { return '%path% IS "' + String(e.path).replace(/"/g, '') + '"'; }).join(' OR ');
            try {
                list = fb.GetLibraryItems(query);
            } catch (e) { LZ.oops(e, 'core#11'); }
            if (!list) continue;
            var ids = LZ.tf(this.ID).EvalWithMetadbs(list).toArray();
            for (i = 0; i < ids.length; i++) {
                if (!want[ids[i]]) continue;
                want[ids[i]] = false;           // once each
                var h = list.GetItem(i);
                out.AddItem(h);
                h.Dispose();
            }
            list.Dispose();
        }
        return out;
    },
    // The tracks of the entries in the order of the entries.
    ordered: function (entries) {
        var found = this.handles(entries), out = fb.CreateHandleList(), byId = {}, i;
        var ids = found.Count ? LZ.tf(this.ID).EvalWithMetadbs(found).toArray() : [];
        for (i = 0; i < ids.length; i++) byId[ids[i]] = i;
        for (i = 0; i < entries.length; i++) {
            if (!LZ.has(byId, entries[i].id)) continue;
            var h = found.GetItem(byId[entries[i].id]);
            out.AddItem(h);
            h.Dispose();
        }
        found.Dispose();
        return out;
    },
    // Moves entries (indexes into the list) so that they sit in front of the entry
    // that is at `before` now (the length of the list: to the end). foobar2000 has no
    // command for moving inside its queue, so its queue is emptied and filled again
    // in the new order.
    move: function (indexes, before) {
        var q = this.read(), picked = {}, moving = [], head = [], tail = [], i;
        for (i = 0; i < indexes.length; i++) if (q.items[indexes[i]]) picked[indexes[i]] = true;
        for (i = 0; i < q.items.length; i++) {
            if (picked[i]) moving.push(q.items[i]);
            else (i < before ? head : tail).push(q.items[i]);
        }
        if (!moving.length) return -1;
        var next = head.concat(moving, tail), same = true;
        for (i = 0; i < next.length && same; i++) if (next[i] !== q.items[i]) same = false;
        if (same) return head.length;
        q.items = next;
        this.refill(q);
        return head.length;
    },
    // Marks "lizard is changing the queue right now" again, without telling the panels.
    // The player bar takes a change of foobar2000's queue for the user's own doing
    // unless the mark is fresh - and looking tracks up in a large library can take
    // longer than the mark lasts.
    stamp: function (q) {
        q.own = utils.Now();
        LZ.writeJSON(this.path, q);
    },
    // Writes the list down and makes foobar2000's queue follow its order.
    refill: function (q) {
        var cmd = LZ.menuCommands(['/flush playback queue'])['/flush playback queue'];
        q.own = utils.Now();
        this.write(q);
        if (cmd && fb.RunMainMenuCommand(cmd.FullPath)) {
            var hl = this.ordered(q.items);
            this.stamp(q);
            if (hl.Count) hl.RunContextCommand('Add to playback queue');
            hl.Dispose();
        }
    },
    // Shuffle inside the queue: what is queued is played in a random order. Nothing is
    // added and nothing leaves; the order it had is kept so that it can be put back.
    mix: function () {
        var q = this.read(), n = q.items.length, i;
        if (n < 2) return false;
        if (!q.before) q.before = q.items.map(function (e) { return e.id; });
        for (i = n - 1; i > 0; i--) {
            var j = Math.floor(Math.random() * (i + 1)), t = q.items[i];
            q.items[i] = q.items[j];
            q.items[j] = t;
        }
        this.refill(q);
        return true;
    },
    // ... and back: what is still queued returns to the order it was queued in
    // (tracks queued after the mix stay behind the others).
    unmix: function () {
        var q = this.read(), i;
        if (!q.before) return false;
        var rank = {}, was = q.before;
        delete q.before;
        for (i = was.length - 1; i >= 0; i--) rank[was[i]] = i;
        var rows = q.items.map(function (e, k) { return { e: e, r: LZ.has(rank, e.id) ? rank[e.id] : was.length + k, k: k }; });
        rows.sort(function (a, b) { return a.r - b.r || a.k - b.k; });
        q.items = rows.map(function (x) { return x.e; });
        if (q.items.length) this.refill(q);
        else this.write(q);
        return true;
    },
    // Takes several entries off the queue (indexes into the list).
    removeMany: function (indexes) {
        var q = this.read(), gone = {}, out = [], keep = [], i;
        for (i = 0; i < indexes.length; i++) if (q.items[indexes[i]]) gone[q.items[indexes[i]].id] = true;
        for (i = 0; i < q.items.length; i++) (gone[q.items[i].id] ? out : keep).push(q.items[i]);
        if (!out.length) return;
        if (!keep.length) {
            this.clear();
            return;
        }
        q.items = keep;
        q.own = utils.Now();
        this.write(q);
        var hl = this.handles(out);
        this.stamp(q);
        if (hl.Count) hl.RunContextCommand('Remove from playback queue');
        hl.Dispose();
    },
    remove: function (index) {
        var q = this.read(), entry = q.items[index];
        if (!entry) return;
        var h = this.handle(entry);
        // foobar2000 takes every copy of the track off its queue, so the list does too
        q.items = q.items.filter(function (e) { return e.id !== entry.id; });
        q.own = utils.Now();
        this.write(q);
        if (h) {
            var hl = fb.CreateHandleList(h);
            hl.RunContextCommand('Remove from playback queue');
            hl.Dispose();
        }
    },
    clear: function () {
        var q = this.read(), cmd = LZ.menuCommands(['/flush playback queue'])['/flush playback queue'], old = q.items;
        q.items = [];
        q.own = utils.Now();
        this.write(q);
        if (cmd && fb.RunMainMenuCommand(cmd.FullPath)) return;
        for (var i = 0; i < old.length; i++) {
            var h = this.handle(old[i]);
            if (!h) continue;
            var hl = fb.CreateHandleList(h);
            hl.RunContextCommand('Remove from playback queue');
            hl.Dispose();
        }
    },
    // foobar2000 starts with an empty queue; a layout switch (which also reloads
    // the panels) leaves a mark so the list is kept in that case.
    startup: function () {
        var sw = LZ.readJSON(LZ.dataDir + 'switch.json', null);
        if (sw && utils.Now() - sw.ts <= 10) return;
        if (this.read().items.length) this.write({ items: [], own: 0 });
    }
};

// ---------------------------------------------------------------- track change notification

// The notification is a small always-on-top window drawn by scripts\toast.ps1
// (Windows PowerShell + WinForms, both part of Windows). It never takes focus,
// can stay hidden while a full-screen app or game runs, and closes itself when
// the next notification arrives.
LZ.Toast = {
    pending: null,
    test: false,
    timer: 0,
    size: 120,
    show: function (handle, test) {
        if (!handle) return;
        if (!test && !LZ.cfg.toast.enabled) return;
        LZ.Toast.pending = handle;
        LZ.Toast.test = !!test;
        var img = LZ.Art.get(handle, LZ.Toast.size);
        if (img === undefined) {
            if (LZ.Toast.timer) window.ClearTimeout(LZ.Toast.timer);
            LZ.Toast.timer = window.SetTimeout(function () { LZ.Toast.fire(null); }, 1500);
            return;
        }
        LZ.Toast.fire(img);
    },
    onArt: function () {
        if (!LZ.Toast.pending) return;
        var img = LZ.Art.get(LZ.Toast.pending, LZ.Toast.size);
        if (img === undefined) return;
        if (LZ.Toast.timer) window.ClearTimeout(LZ.Toast.timer);
        LZ.Toast.fire(img);
    },
    fire: function (img) {
        var h = LZ.Toast.pending, t = LZ.cfg.toast, c = LZ.c;
        LZ.Toast.pending = null;
        LZ.Toast.timer = 0;
        if (!h) return;
        var info = LZ.trackInfo(h), dir = LZ.dataDir + 'toast\\', cover = '';
        utils.CreateFolder(dir);
        if (img && img.SaveAs(dir + 'cover.jpg')) cover = dir + 'cover.jpg';
        var sub = info.artist + (info.album ? ' \u2013 ' + info.album : '');
        var data = {
            id: String(new Date().getTime()) + Math.floor(Math.random() * 1000),
            label: LZ.t('toast.label'), title: info.title, sub: sub, cover: cover,
            position: t.position, seconds: t.seconds,
            skipFullscreen: t.skipFullscreen && !LZ.Toast.test, skipFocused: t.skipFocused && !LZ.Toast.test,
            colours: {
                bg: LZ.toHex(c.panel), border: LZ.toHex(c.border), text: LZ.toHex(c.strong),
                muted: LZ.toHex(c.muted), accent: LZ.toHex(c.green), art: LZ.toHex(c.header)
            }
        };
        utils.WriteTextFile(dir + 'toast.json', JSON.stringify(data));
        var args = '-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + LZ.root + 'scripts\\toast.ps1" -Data "' + dir + 'toast.json"';
        var method = LZ.Toast.method();
        // A way of starting the script that has not proved itself yet (and every
        // test) is checked through the short log the script keeps.
        // (the script adds a few lines to its log at every start: emptied each time, the log holds the last start only)
        utils.WriteTextFile(dir + 'toast-log.txt', '');
        if (LZ.Toast.test || t.launchOk !== method) LZ.Toast.checkLater(dir, args, method, LZ.Toast.test);
        if (!LZ.Toast.launch(args, method)) LZ.Toast.launch(args, 'run');
    },
    // Windows PowerShell by its full path: a bare "powershell.exe" is not found by
    // every way of starting a program.
    exe: function () {
        if (this.exePath) return this.exePath;
        var roots = [], i;
        try {
            roots.push(new ActiveXObject('WScript.Shell').ExpandEnvironmentStrings('%SystemRoot%'));
        } catch (e) { LZ.oops(e, 'core#12'); }
        var drives = ['C', 'D', 'E', 'F'];
        for (i = 0; i < drives.length; i++) roots.push(drives[i] + ':\\Windows');
        for (i = 0; i < roots.length; i++) {
            var p = roots[i] + '\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
            if (utils.IsFile(p)) return (this.exePath = p);
        }
        return (this.exePath = 'powershell.exe');
    },
    // Ways to start the script, best first:
    //   shell - through Windows Script Host with a hidden window: nothing flashes
    //   async - JScript Panel's background start
    //   run   - the ordinary start (a console window shows for a moment)
    METHODS: ['shell', 'async', 'run'],
    method: function () {
        var t = LZ.cfg.toast;
        if (t.launchV !== 2 || this.METHODS.indexOf(t.launch) < 0) {
            // settings from before the hidden start existed: begin with the best way again
            t.launch = 'shell';
            t.launchOk = '';
            t.launchV = 2;
            LZ.saveCfg();
        }
        return t.launch;
    },
    launch: function (args, method) {
        var exe = this.exe(), line = '-WindowStyle Hidden ' + args;
        try {
            if (method === 'shell') new ActiveXObject('WScript.Shell').Run('"' + exe + '" ' + line, 0, false);
            else if (method === 'async') utils.RunCmdAsync(window.ID, exe, line);
            else utils.Run(exe, line);
        } catch (e) {
            return false;
        }
        return true;
    },
    checkLater: function (dir, args, method, isTest) {
        window.SetTimeout(function () { LZ.Toast.check(dir, args, method, isTest); }, 6000);
    },
    // Did the script run? If not, the next way of starting it is tried; the one
    // that works is remembered. Only a test shows a message when none does.
    check: function (dir, args, method, isTest) {
        var log = LZ.trim(utils.ReadUTF8(dir + 'toast-log.txt')), t = LZ.cfg.toast;
        if (log && (!isTest || /\bshown\b/.test(log))) {
            if (t.launch !== method || t.launchOk !== method) {
                t.launch = method;
                t.launchOk = method;
                LZ.saveCfg();
            }
            return;
        }
        var next = this.METHODS[this.METHODS.indexOf(method) + 1];
        if (!log && next) {
            utils.WriteTextFile(dir + 'toast-log.txt', '');
            LZ.Toast.launch(args, next);
            LZ.Toast.checkLater(dir, args, next, isTest);
            return;
        }
        if (!isTest) return;
        var why = !log ? LZ.t('toast.diagNotStarted') : LZ.t('toast.diagFailed');
        utils.ShowPopupMessage(why + '\n\n' + LZ.t('toast.diagLog') + '\n' + (log || '-') + '\n\n' + LZ.t('toast.diagManual') + '\n"' + LZ.Toast.exe() + '" ' + args, 'lizard');
    }
};
LZ.on('art', LZ.Toast.onArt);

// ---------------------------------------------------------------- shared callbacks

function on_notify_data(name, info) {
    if (name === 'lizard:cfg') {
        // another panel changed some settings: take over exactly those
        var patch = null, keys = [];
        try {
            patch = typeof info === 'string' ? JSON.parse(info) : LZ.clone(info);
        } catch (e) { LZ.oops(e, 'core#13'); }
        if (!patch) return;
        for (var k in patch) {
            if (!patch.hasOwnProperty(k)) continue;
            LZ.cfg[k] = patch[k];
            LZ.cfgSeen[k] = JSON.stringify(patch[k]);
            keys.push(k);
        }
        LZ.defaults(LZ.cfg, LZ.DEFAULTS);
        if (keys.length) LZ.applyConfig(keys);
        return;
    }
    if (name === 'lizard:libHere') {
        if (!LZ.inLibrary) {
            LZ.inLibrary = true;
            LZ.emit('config');
            window.Repaint();
        }
        return;
    }
    if (name === 'lizard:statsHere') {
        if (!LZ.inStats) {
            LZ.inStats = true;
            LZ.emit('config');
            window.Repaint();
        }
        return;
    }
    if (name === 'lizard:searchOpen') LZ.searchOpen = info === '1';
    if (name.indexOf('lizard:') === 0) LZ.emit('notify', name.substr(7), info);
}

// ---------------------------------------------------------------- keyboard shortcuts

// A script panel gets the keys only while it has the keyboard (after a click into
// it), so every lizard panel knows the same shortcuts:
//   Space                 play / pause
//   Ctrl + Right / Left   next / previous track
//   Ctrl + Up / Down      volume
//   Ctrl + M              mute
//   Ctrl + S              shuffle
//   Ctrl + R              repeat: off, playlist, track
//   Ctrl + L              loved
// While text is being typed (search, a name, a filter) the keys belong to the text.
LZ.typing = function () {
    return false;        // panels with a text field of their own replace this
};

// The volume as a position of the slider: p in 0..1 is 50*log10(p) dB (p = 0.01 gives -100 dB, silence).
// One step - a key, a notch of the wheel - is a twentieth of the slider.
LZ.volToPos = function (db) {
    return db <= -100 ? 0 : LZ.clamp(Math.pow(10, db / 50), 0, 1);
};
LZ.posToVol = function (p) {
    return p <= 0.01 ? -100 : LZ.clamp(50 * Math.log(p) / Math.LN10, -100, 0);
};
LZ.volumeStep = function (dir) {
    fb.Volume = LZ.posToVol(LZ.clamp(LZ.volToPos(fb.Volume) + dir * 0.05, 0, 1));
};

LZ.ateSpace = false;
LZ.shortcut = function (vkey) {
    var ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10), alt = utils.IsKeyPressed(0x12);
    if (alt) return false;
    if (vkey === 32 && !ctrl && !shift) {
        fb.PlayOrPause();
        LZ.ateSpace = true;
        return true;
    }
    if (!ctrl || shift) return false;
    if (vkey === 39) fb.Next();
    else if (vkey === 37) fb.Prev();
    else if (vkey === 38) LZ.volumeStep(1);
    else if (vkey === 40) LZ.volumeStep(-1);
    else if (vkey === 77) fb.VolumeMute();
    else if (vkey === 82) plman.PlaybackOrder = plman.PlaybackOrder === 1 ? 2 : (plman.PlaybackOrder === 2 ? 0 : 1);
    else if (vkey === 83 || vkey === 76) {
        // these two belong to the player bar (it knows what is being mixed and shows the heart)
        LZ.notify('cmd', vkey === 83 ? 'shuffle' : 'love');
        LZ.emit('notify', 'cmd', vkey === 83 ? 'shuffle' : 'love');
    } else return false;
    return true;
};

// Keyboard: an open text field gets the keys first, then the shortcuts, then the panel.
function on_char(code) {
    if (code === 32 && LZ.ateSpace) {
        LZ.ateSpace = false;        // the space that paused the music is not text
        return;
    }
    if (LZ.Input.on) LZ.Input.char(code);
    else LZ.emit('char', code);
}

function on_key_down(vkey) {
    LZ.ateSpace = false;
    if (LZ.Input.on) {
        LZ.Input.key(vkey);
        return;
    }
    if (!LZ.typing() && LZ.Kbd.key(vkey)) return;
    if (!LZ.typing() && LZ.shortcut(vkey)) return;
    LZ.emit('key', vkey);
}

function on_focus(is_focused) {
    LZ.focused = is_focused;
    LZ.emit('focus', is_focused);
    if (LZ.Input.on) window.Repaint();
}

function on_colours_changed() {
    LZ.buildPalette();
    LZ.emit('config');
    window.Repaint();
}

function on_get_album_art_done(handle, art_id, image) {
    if (LZ.Art.done(handle, image) === false) return;
    LZ.emit('art');
    window.Repaint();
}

function on_http_request_done(task_id, success, response_text, status) {
    LZ.emit('http', task_id, success, response_text, status);
}

function on_script_unload() {
    LZ.Art.saveNone();
    LZ.emit('unload');
}

LZ.loadLang();
LZ.buildPalette();
// settings brought up to date above are written down once
LZ.saveCfg();
window.SetTimeout(function () {
    if (!LZ.inStats) LZ.notify('statsPing');
    if (!LZ.inLibrary) LZ.notify('libPing');
}, 300);
