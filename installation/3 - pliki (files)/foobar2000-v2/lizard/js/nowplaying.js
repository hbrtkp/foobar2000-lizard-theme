// lizard for foobar2000 - now playing panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Also hosts the add-to-playlist picker opened by the heart in the player bar.
// Shows the playing track (or the focused one when stopped), what comes next
// in the playlist and file details. Nothing here polls: everything is driven by
// foobar2000 callbacks. The optional level meter is the only timer and is off
// by default.

var NP = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    info: null,
    upNext: [],
    upNextTitle: '',
    tab: 'next',
    levels: [],
    timer: 0
};

NP.refresh = function () {
    var h = fb.GetNowPlaying() || fb.GetFocusItem();
    NP.info = LZ.trackInfo(h);
    NP.buildUpNext();
    NP.updateTimer();
    window.Repaint();
};

// The list the playing track belongs to, whole: every track of it, the playing one
// marked. Only the rows on screen are read (a playlist may hold tens of thousands).
NP.list = { key: '', pi: -1, items: null, count: 0, at: -1, rows: {}, kept: 0, scroll: 0, viewH: 0, reveal: false };
NP.dropList = function () {
    var L = NP.list;
    if (L.items) L.items.Dispose();
    NP.list = { key: '', pi: -1, items: null, count: 0, at: -1, rows: {}, kept: 0, scroll: 0, viewH: 0, reveal: false };
};

NP.buildUpNext = function (changed) {
    NP.upNextTitle = '';
    var loc = plman.GetPlayingItemLocation();
    if (!loc.IsValid) {
        // nothing plays: the list goes. A track that plays from the queue leaves it as it is.
        if (!fb.IsPlaying) NP.dropList();
        else if (NP.list.pi >= 0 && NP.list.pi < plman.PlaylistCount) NP.upNextTitle = plman.GetPlaylistName(NP.list.pi).replace(/^\u25C6\s*/, '');
        NP.list.at = -1;
        return;
    }
    var L = NP.list, pi = loc.PlaylistIndex, count = plman.GetPlaylistItemCount(pi), key = plman.GetGUID(pi) + ':' + count;
    NP.upNextTitle = plman.GetPlaylistName(pi).replace(/^\u25C6\s*/, '');
    if (changed || key !== L.key || !L.items) {
        if (L.items) L.items.Dispose();
        L.items = plman.GetPlaylistItems(pi);
        L.rows = {};
        L.kept = 0;
        if (key.split(':')[0] !== L.key.split(':')[0]) L.scroll = 0;       // another list: from its top
        L.key = key;
        L.count = count;
        L.reveal = true;
    }
    L.pi = pi;
    if (L.at !== loc.PlaylistItemIndex) L.reveal = true;
    L.at = loc.PlaylistItemIndex;
};

// One row of the list (read when it comes on screen, then kept).
NP.listRow = function (i) {
    var L = NP.list, r = L.rows[i];
    if (r) return r;
    if (L.kept > 600) {
        L.rows = {};
        L.kept = 0;
    }
    var h = L.items.GetItem(i);
    r = L.rows[i] = { handle: h, line: LZ.tf('$if2(%title%,%filename%)\t$if2(%artist%,?)\t%length%').EvalWithMetadb(h).split('\t') };
    L.kept++;
    return r;
};

// ---------------------------------------------------------------- level meter (optional)

NP.updateTimer = function () {
    var want = LZ.cfg.visualiser && fb.IsPlaying && !fb.IsPaused && window.IsVisible;
    if (want && !NP.timer) {
        NP.timer = window.SetInterval(NP.sample, 50);
    } else if (!want && NP.timer) {
        window.ClearInterval(NP.timer);
        NP.timer = 0;
        NP.levels = [];
        window.Repaint();
    }
};

NP.sample = function () {
    var chunk = fb.GetAudioChunk(0.1);
    if (!chunk) return;
    var data = chunk.Data.toArray(), ch = chunk.ChannelCount, n = chunk.SampleCount;
    var bands = 40, per = Math.max(1, Math.floor(n / bands)), out = [];
    for (var b = 0; b < bands; b++) {
        var sum = 0, start = b * per * ch, end = Math.min(data.length, start + per * ch);
        for (var i = start; i < end; i += ch) sum += data[i] * data[i];
        var rms = Math.sqrt(sum / per);
        var db = 20 * Math.log(Math.max(rms, 1e-6)) / Math.LN10;
        out.push(LZ.clamp((db + 54) / 54, 0, 1));
    }
    NP.levels = out;
    window.RepaintRect(NP.vis.x, NP.vis.y, NP.vis.w, NP.vis.h);
};

NP.vis = { x: 0, y: 0, w: 0, h: 0 };

// ---------------------------------------------------------------- painting

function on_size() {
    NP.w = window.Width;
    NP.h = window.Height;
    LZ.reportSize('row');
}

// The genre chip: the first genre and, when the track has more of them, how many more ("+2").
// It is never wider than max: the name is then cut short with dots, the count stays. Returns
// the width drawn (0 when there is no room for it at all).
NP.genreWidth = function (text, more) {
    var f = LZ.F.monoS;
    return Math.ceil(LZ.width(text, f)) + (more ? Math.ceil(LZ.width(more, f)) + LZ.s(8) : 0) + LZ.s(26);
};

NP.genreChip = function (gr, text, more, x, y, max) {
    var c = LZ.c, s = LZ.s, f = LZ.F.monoS;
    var full = NP.genreWidth(text, more), w = Math.min(Math.floor(max), full), h = s(18), mw = more ? Math.ceil(LZ.width(more, f)) + s(8) : 0;
    if (w < full && w < s(48) + mw) return 0;
    LZ.rrect(gr, x, y, w, h, s(5), c.purpleBg, c.purpleBd);
    LZ.icon(gr, LZ.I.tag, 8, c.purple, x + s(3), y, s(16), h);
    LZ.text(gr, text, f, c.purple, x + s(18), y, w - s(22) - mw, h, 0);
    if (more) LZ.text(gr, more, f, c.purple, x + w - mw - s(6), y, mw + s(2), h, 1);
    return w;
};

NP.paint = function (gr) {
    var c = LZ.c, s = LZ.s, w = NP.w, h = NP.h, info = NP.info;
    NP.hit.reset();
    gr.Clear(c.bg);
    var pad = s(6), x0 = pad, y0 = pad, cw = w - pad * 2, ch = h - pad * 2;
    var folded = NP.folded();
    // the same build as the middle panel: a grey frame with a header, and a white card in it
    LZ.rrect(gr, x0, y0, cw, ch, s(8), folded ? c.panel : c.inset, c.border);
    if (folded) {
        // folded: a narrow strip with the button that opens the panel again
        var fh = LZ.railHeader(gr, x0, y0, cw, fb.IsPlaying ? c.green : c.faint), fhov = NP.hit.hover === 'unfold';
        if (fhov) LZ.rrect(gr, x0 + s(4), y0 + fh + s(6), cw - s(8), s(32), s(7), c.hover, null);
        LZ.icon(gr, LZ.I.chevronLeft, 12, fhov ? c.strong : c.muted, x0, y0 + fh + s(6), cw, s(32));
        NP.hit.add('unfold', x0, y0, cw, fh + s(44), { click: function () { NP.fold(false); }, tip: LZ.t('np.unfold') });
        return;
    }
    if (NP.pick) {
        NP.paintPicker(gr, x0, y0, cw, ch);
        return;
    }
    if (NP.out) {
        NP.paintOutput(gr, x0, y0, cw, ch);
        return;
    }
    if (NP.about) {
        LZ.About.paint(gr, NP.hit, x0, y0, cw, ch, NP.closeAbout);
        return;
    }
    var playing = fb.IsPlaying;
    var mode = LZ.cfg.side, sideCount = mode === 'queue' ? NP.queue.length : (NP.side ? NP.side.rows.length : 0);
    var headLabel = mode ? LZ.t('nav.' + mode) + (sideCount ? '  \u00B7  ' + sideCount : '') : (playing ? LZ.t('np.title') : LZ.t('np.selected'));
    var hh = LZ.cardHeader(gr, x0, y0, cw, headLabel, playing ? c.green : c.faint);
    // button that folds the panel away
    var fx = x0 + cw - s(38), fhov2 = NP.hit.hover === 'fold';
    if (fhov2) LZ.rrect(gr, fx, y0 + s(5), s(30), hh - s(10), s(7), c.hover, null);
    LZ.icon(gr, LZ.I.sideClose, 11, fhov2 ? c.strong : c.muted, fx, y0, s(30), hh);
    NP.hit.add('fold', fx, y0, s(30), hh, { click: function () { NP.fold(true); }, tip: LZ.t('np.fold') });
    if (mode) {
        // back to Now playing
        var bxx = fx - s(30), bhov = NP.hit.hover === 'sideback';
        if (bhov) LZ.rrect(gr, bxx, y0 + s(5), s(28), hh - s(10), s(7), c.hover, null);
        LZ.icon(gr, LZ.I.close, 10, bhov ? c.strong : c.muted, bxx, y0, s(28), hh);
        NP.hit.add('sideback', bxx, y0, s(28), hh, { click: function () { NP.setSide(''); }, tip: LZ.t('np.backToPlaying') });
    }
    // from here on everything is drawn on the white card inside the frame
    LZ.rrect(gr, x0 + s(8), y0 + hh + s(8), cw - s(16), ch - hh - s(16), s(8), c.panel, c.border);
    x0 += s(8);
    cw -= s(16);
    y0 += s(8);
    ch -= s(16);
    var y = y0 + hh + s(14), x = x0 + s(14), iw = cw - s(28);
    if (mode) {
        // Queue, History or Loved take the whole card
        NP.paintSide(gr, mode, x, y - s(2), iw, y0 + ch - s(10));
        return;
    }

    if (!info) {
        LZ.text(gr, LZ.t('np.nothing'), LZ.F.body, c.muted, x, y, iw, s(40), 0);
        return;
    }

    // track card
    var cov = s(112);
    var img = LZ.Art.get(info.handle, 112);
    if (img === undefined) LZ.noArt(gr, x, y, cov, cov);
    else LZ.cover(gr, img, x, y, cov, cov);
    var tx = x + cov + s(14), tw = iw - cov - s(14);
    LZ.text(gr, info.title, LZ.F.title, c.strong, tx, y, tw, s(24), 0);
    LZ.text(gr, info.artist, LZ.F.body, c.muted, tx, y + s(25), tw, s(18), 0);
    var alb = info.album ? info.album + (info.year ? ' (' + info.year + ')' : '') : '';
    LZ.text(gr, alb, LZ.F.body, c.muted, tx, y + s(42), tw, s(18), 0);
    var cy = y + s(66);
    if (info.genre) {
        var more = info.genres > 1 ? '+' + (info.genres - 1) : '';
        var gw = NP.genreChip(gr, info.genre, more, tx, cy, tw);
        // all of it in a tip when there is more than what is shown: more genres, or a name cut short
        if (gw && (more || gw < NP.genreWidth(info.genre, more))) NP.hit.add('genre', tx, cy, gw, s(18), { tip: LZ.tf('[%genre%]').EvalWithMetadb(info.handle) });
        cy += s(23);
    }
    var cx = tx;
    // the kind of file; an MP3 also says how it was encoded ("MP3 CBR 320 kbps", "MP3 VBR V0")
    var fmt = info.format || info.codec;
    if (fmt === 'MP3') fmt = LZ.exactFormat({ format: 'MP3', kbps: info.bitrate, profile: info.profile });
    cx += LZ.chip(gr, fmt, cx, cy, LZ.codecKind(info), null, false, tw) + s(5);
    var rg = info.rgAlbum || info.rgTrack;
    if (rg) {
        var rgt = 'RG ' + rg.replace(' dB', '');
        if (cx + LZ.chipWidth(rgt) < tx + tw) LZ.chip(gr, rgt, cx, cy, 'n');
    }
    y += cov + s(12);

    // optional level meter
    if (LZ.cfg.visualiser) {
        var vh = s(40);
        NP.vis = { x: x, y: y, w: iw, h: vh };
        var n = NP.levels.length;
        if (n) {
            var bw = iw / n;
            for (var b = 0; b < n; b++) {
                var lh = Math.max(s(2), NP.levels[b] * vh);
                gr.FillRectangle(x + b * bw + 1, y + vh - lh, Math.max(1, bw - 2), lh, b % 7 === 0 ? c.blue : c.green);
            }
        } else {
            gr.DrawLine(x, y + vh - 0.5, x + iw, y + vh - 0.5, 1, c.borderSoft);
        }
        y += vh + s(10);
    }

    // tabs
    var tabs = [['next', LZ.t('np.upNext')], ['info', LZ.t('np.info')]];
    var tabX = x, tabH = s(34);
    for (var t = 0; t < tabs.length; t++) {
        var tf = LZ.F.body, tl = Math.ceil(LZ.width(tabs[t][1], tf)) + s(24);
        var on = NP.tab === tabs[t][0];
        LZ.text(gr, tabs[t][1], tf, on ? c.strong : (NP.hit.hover === 'tab' + t ? c.text : c.muted), tabX, y, tl, tabH, 2);
        if (on) gr.FillRectangle(tabX + s(4), y + tabH - s(2), tl - s(8), s(2), c.green);
        NP.hit.add('tab' + t, tabX, y, tl, tabH, { click: (function (k) { return function () { NP.tab = k; window.Repaint(); }; })(tabs[t][0]) });
        tabX += tl;
    }
    gr.DrawLine(x0 + 1, y + tabH - 0.5, x0 + cw - 1, y + tabH - 0.5, 1, c.border);
    y += tabH + s(8);

    var bottom = y0 + ch - s(8);
    if (NP.tab === 'next') {
        NP.paintUpNext(gr, x, y, iw, bottom);       // the list cuts itself off at the bottom
    } else {
        gr.PushLayer(x0 + 1, y, cw - 2, Math.max(0, bottom - y));
        NP.hit.within(y, Math.max(y, bottom));
        NP.paintInfo(gr, x, y, iw, bottom, info);
        NP.hit.within();
        gr.PopLayer();
    }
};
function on_paint(gr) {
    NP.paint(gr);
    LZ.Kbd.ring(gr, NP.hit);        // the keyboard cursor, over everything
}

// What is queued, drawn above the tracks that follow in the playlist. Each row
// can be taken off the queue; "Clear" empties it.
NP.queue = [];
NP.loadQueue = function () {
    NP.queue = LZ.Queue.read().items;
    if (LZ.cfg.side === 'queue') NP.selClear();       // the rows moved
};

// The covers of queued tracks come from the small pictures kept on disk. A cover
// that is not there (the track was queued before its picture was saved, or with
// foobar2000's own menu) is fetched once: the tracks are looked up in the library
// in one go and asked for their picture, which then appears by itself.
NP.queueArtAsked = {};
NP.queueArtTimer = 0;
NP.queueArt = function () {
    NP.queueArtTimer = 0;
    var want = [], seen = LZ.dict();
    for (var i = 0; i < NP.queue.length && want.length < 30; i++) {
        var e = NP.queue[i];
        if (!e.art || seen[e.art] || NP.queueArtAsked[e.art]) continue;
        seen[e.art] = true;
        if (LZ.Art.fromDisk(e.art, 40) !== undefined) continue;
        NP.queueArtAsked[e.art] = true;
        want.push(e);
    }
    if (!want.length) return;
    var hl = LZ.Queue.ordered(want);
    for (var k = 0; k < hl.Count; k++) {
        var h = hl.GetItem(k);
        LZ.Art.get(h, 40, true);
    }
    hl.Dispose();
    window.Repaint();       // some were on disk after all
};

// ---------------------------------------------------------------- selecting rows of the side lists

// Click selects one row, Ctrl+click adds or removes one, Shift+click selects the
// stretch from the last clicked row. Up / Down move (with Shift: extend), Ctrl+A
// selects everything, Delete takes the selected rows off the queue or out of Loved,
// Esc lets go of the selection.
NP.sel = {};
NP.selAnchor = -1;
NP.selLast = -1;

NP.selClear = function () {
    NP.sel = {};
    NP.selAnchor = -1;
    NP.selLast = -1;
};

NP.sideCount = function () {
    return LZ.cfg.side === 'queue' ? NP.queue.length : (NP.side ? NP.side.rows.length : 0);
};

NP.selList = function () {
    var out = [];
    for (var k in NP.sel) if (LZ.has(NP.sel, k) && NP.sel[k]) out.push(parseInt(k, 10));
    return out.sort(function (a, b) { return a - b; });
};

NP.selRange = function (from, to, keep) {
    if (!keep) NP.sel = {};
    for (var i = Math.min(from, to); i <= Math.max(from, to); i++) NP.sel[i] = true;
};

NP.selClick = function (i) {
    LZ.setPlace('side');        // a click into the list: this is where you are now
    var ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
    if (shift && NP.selAnchor >= 0) {
        NP.selRange(NP.selAnchor, i, ctrl);
    } else if (ctrl) {
        NP.sel[i] = !NP.sel[i];
        NP.selAnchor = i;
    } else {
        NP.sel = {};
        NP.sel[i] = true;
        NP.selAnchor = i;
    }
    NP.selLast = i;
    window.Repaint();
};

// Keeps the row that was just reached with the keyboard on screen.
NP.selShow = function (i) {
    if (LZ.cfg.side === 'queue') {
        var fits = NP.qFits || 1;
        if (i < (NP.qOff || 0)) NP.qOff = i;
        else if (i >= (NP.qOff || 0) + fits) NP.qOff = i - fits + 1;
    } else if (NP.side) {
        var rh = LZ.s(46), viewH = NP.sideViewH || rh;
        if (i * rh < NP.side.scroll) NP.side.scroll = i * rh;
        else if ((i + 1) * rh > NP.side.scroll + viewH) NP.side.scroll = (i + 1) * rh - viewH;
    }
};

NP.selDelete = function () {
    var picked = NP.selList(), mode = LZ.cfg.side;
    if (!picked.length) return;
    var next = Math.max(0, picked[0]);
    if (mode === 'queue') {
        LZ.Queue.removeMany(picked);
        NP.loadQueue();
    } else if (mode === 'loved' && NP.side) {
        for (var k = picked.length - 1; k >= 0; k--) NP.unlove(picked[k], true);
        NP.unloved();
        NP.hit.reset();
    } else {
        return;         // History is not a list to delete from
    }
    NP.selClear();
    // the row that slid into the place of the first removed one is selected next
    var n = NP.sideCount();
    if (n) {
        next = Math.min(next, n - 1);
        NP.sel[next] = true;
        NP.selAnchor = NP.selLast = next;
        NP.selShow(next);
    }
    window.Repaint();
};

// Returns true when the key was used.
NP.selKey = function (vkey) {
    var mode = LZ.cfg.side, n = NP.sideCount();
    if (!mode || NP.pick || !n) return false;
    var ctrl = utils.IsKeyPressed(0x11), shift = utils.IsKeyPressed(0x10);
    if (vkey === 65 && ctrl) {
        NP.selRange(0, n - 1, false);
        NP.selAnchor = 0;
        NP.selLast = n - 1;
    } else if (vkey === 46) {
        NP.selDelete();
    } else if (vkey === 27) {
        NP.selClear();
    } else if (vkey === 38 || vkey === 40 || vkey === 36 || vkey === 35) {
        var at = NP.selLast < 0 ? (vkey === 38 ? n : -1) : NP.selLast;
        var to = vkey === 36 ? 0 : (vkey === 35 ? n - 1 : LZ.clamp(at + (vkey === 38 ? -1 : 1), 0, n - 1));
        if (shift && NP.selAnchor >= 0) NP.selRange(NP.selAnchor, to, false);
        else {
            NP.sel = {};
            NP.sel[to] = true;
            NP.selAnchor = to;
        }
        NP.selLast = to;
        NP.selShow(to);
    } else if (vkey === 13 && NP.selLast >= 0 && mode !== 'queue') {
        NP.playSide(NP.selLast);
    } else {
        return false;
    }
    window.Repaint();
    return true;
};

NP.paintQueue = function (gr, x, y, w, bottom) {
    var c = LZ.c, s = LZ.s, rh = s(46), th = s(36);
    var label = LZ.t('queue.title').toUpperCase() + '  \u00B7  ' + NP.queue.length, clear = LZ.t('queue.clear');
    var cw = Math.ceil(LZ.width(clear, LZ.F.small)) + s(14), hovC = NP.hit.hover === 'qclear';
    LZ.text(gr, label, LZ.F.label, c.greenTx, x, y, w - cw, s(22), 0);
    LZ.rrect(gr, x + w - cw, y + s(1), cw, s(20), s(6), hovC ? c.hover : null, hovC ? c.border : null);
    LZ.text(gr, clear, LZ.F.small, hovC ? c.strong : c.muted, x + w - cw, y + s(1), cw, s(20), 2);
    NP.hit.add('qclear', x + w - cw, y + s(1), cw, s(24), { click: function () {
        // (one track is put back in a moment; a whole queue is asked about first)
        if (NP.queue.length < 2 || utils.MessageBox(LZ.t('queue.clearConfirm', LZ.num(NP.queue.length)), 'lizard', 4 + 32) === 6) LZ.Queue.clear();
    } });
    y += s(24);
    // opened as the queue: as many as fit, and the wheel moves through the rest
    var whole = LZ.cfg.side === 'queue', shown = whole ? NP.queue.length : Math.min(NP.queue.length, 6);
    var fits = Math.max(1, Math.floor((bottom - y) / rh));
    NP.qOff = whole ? LZ.clamp(NP.qOff || 0, 0, Math.max(0, NP.queue.length - fits)) : 0;
    NP.qFits = fits;
    NP.qTop = y;
    // the scrollbar has a strip of its own: rows, their highlight and the time end before it
    var bar = whole && NP.queue.length > fits ? s(12) : 0, full = w;
    if (bar) LZ.scrollbar(gr, x + full - s(4), y, fits * rh, fits, NP.queue.length, NP.qOff);
    w = full - bar;
    var drag = whole && NP.drag && NP.drag.on ? NP.drag : null, moving = drag ? NP.dragRows(drag) : [];
    for (var i = NP.qOff; i < shown && y + rh <= bottom; i++) {
        var e = NP.queue[i], id = 'q' + i, hov = !drag && (NP.hit.hover === id || NP.hit.hover === id + 'x'), picked = whole && NP.sel[i];
        if (drag && moving.indexOf(i) >= 0) LZ.rrect(gr, x - s(4), y + 1, w + s(8), rh - 2, s(7), c.greenBg, c.greenBd);
        else if (picked) LZ.rrect(gr, x - s(4), y + 1, w + s(8), rh - 2, s(7), c.sel, null);
        else if (hov) LZ.rrect(gr, x - s(4), y + 1, w + s(8), rh - 2, s(7), c.hover, null);
        // the cover comes from the small pictures on disk: no search through the library
        var img = e.art ? LZ.Art.fromDisk(e.art, 40) : undefined;
        if (img === undefined && e.art && !NP.queueArtAsked[e.art] && !NP.queueArtTimer) NP.queueArtTimer = window.SetTimeout(NP.queueArt, 80);
        if (img === undefined || img === null) LZ.noArt(gr, x, y + (rh - th) / 2, th, th);
        else LZ.cover(gr, img, x, y + (rh - th) / 2, th, th);
        var dw = Math.ceil(LZ.width(e.length, LZ.F.mono)) + s(4), rightW = hov ? s(26) : dw;
        LZ.text(gr, e.title, LZ.F.body, c.strong, x + th + s(10), y + s(6), w - th - rightW - s(14), s(18), 0);
        LZ.text(gr, e.artist, LZ.F.small, c.muted, x + th + s(10), y + s(23), w - th - rightW - s(14), s(16), 0);
        if (hov) {
            var hx = NP.hit.hover === id + 'x';
            LZ.icon(gr, LZ.I.close, 9, hx ? c.red : c.muted, x + w - s(26), y, s(26), rh);
        } else {
            LZ.text(gr, e.length, LZ.F.mono, c.muted, x + w - dw, y, dw, rh, 1);
        }
        NP.hit.add(id, x - s(4), y, w + s(8), rh, whole ? { click: (function (k) { return function () { NP.selClick(k); }; })(i), qrow: i, tip: LZ.t('queue.dragTip') } : {});
        NP.hit.add(id + 'x', x + w - s(26), y, s(26), rh, { click: (function (k) { return function () { LZ.Queue.remove(k); }; })(i), tip: LZ.t('queue.remove') });
        y += rh;
    }
    if (drag && drag.to >= 0) {
        // where the dragged rows will land
        var ly = NP.qTop + (drag.to - NP.qOff) * rh;
        if (ly >= NP.qTop - 1 && ly <= bottom) {
            gr.FillRectangle(x - s(4), ly - s(1), w + s(8), s(2), c.green);
            LZ.dot(gr, x - s(4), ly, s(3.5), c.green);
        }
    }
    w = full;
    if (NP.queue.length > shown) {
        LZ.text(gr, LZ.t('queue.more', NP.queue.length - shown), LZ.F.small, c.muted, x, y, w, s(20), 0);
        y += s(22);
    }
    return y + s(8);
};

// ---------------------------------------------------------------- dragging queue rows

// A row of the queue (or the selected rows, when the one that is grabbed is among
// them) is dragged up or down to another place.
NP.drag = null;       // { row, y0, on, to }
NP.dragRows = function (d) {
    return NP.sel[d.row] ? NP.selList() : [d.row];
};

NP.dragMove = function (y) {
    var d = NP.drag, rh = LZ.s(46), n = NP.queue.length;
    if (!d.on && Math.abs(y - d.y0) > LZ.s(5)) {
        d.on = true;
        LZ.tip('');
    }
    if (!d.on) return;
    // near the edges the list moves along
    var fits = NP.qFits || 1;
    if (y < NP.qTop + rh / 3 && NP.qOff > 0) NP.qOff--;
    else if (y > NP.qTop + fits * rh - rh / 3 && NP.qOff < n - fits) NP.qOff++;
    d.to = LZ.clamp(Math.round((y - NP.qTop) / rh) + (NP.qOff || 0), 0, n);
    window.Repaint();
};

NP.dragDrop = function () {
    var d = NP.drag;
    NP.drag = null;
    if (!d || !d.on || d.to < 0) return;
    var rows = NP.dragRows(d), at = LZ.Queue.move(rows, d.to);
    NP.loadQueue();
    if (at >= 0) {
        NP.selRange(at, at + rows.length - 1, false);
        NP.selAnchor = at;
        NP.selLast = at + rows.length - 1;
    }
    NP.hit.reset();
    window.Repaint();
};

NP.paintUpNext = function (gr, x, y, w, bottom) {
    var c = LZ.c, s = LZ.s;
    if (NP.queue.length) y = NP.paintQueue(gr, x, y, w, bottom);
    else if (NP.queueHint) {
        // opened from "Queue" in the sidebar while nothing is queued
        LZ.text(gr, LZ.t('queue.title').toUpperCase(), LZ.F.label, c.muted, x, y, w, s(22), 0);
        LZ.para(gr, LZ.t('queue.empty'), LZ.F.small, c.muted, x, y + s(24), w, s(54));
        y += s(84);
    }
    if (!fb.IsPlaying) {
        LZ.para(gr, LZ.t('np.notPlaying'), LZ.F.body, c.muted, x, y + s(4), w, s(60));
        return;
    }
    var L = NP.list;
    if (NP.upNextTitle) {
        LZ.text(gr, LZ.t('np.nextFrom', NP.upNextTitle).toUpperCase() + (L.count ? '  \u00B7  ' + LZ.num(L.count) : ''), LZ.F.label, c.muted, x, y, w, s(22), 0);
        y += s(24);
    }
    if (!L.items || !L.count) {
        LZ.para(gr, LZ.t('np.endOfPlaylist'), LZ.F.body, c.muted, x, y, w, s(60));
        return;
    }
    // every track of the playing list; the one that plays is marked and kept in view
    var rh = s(46), th = s(36), viewH = Math.max(0, bottom - y), total = L.count * rh, bar = total > viewH ? s(12) : 0;
    L.viewH = viewH;
    if (L.reveal && viewH > 0) {
        L.reveal = false;
        if (L.at >= 0 && (L.at * rh < L.scroll || (L.at + 1) * rh > L.scroll + viewH)) L.scroll = Math.max(0, (L.at - 1) * rh);
    }
    L.scroll = LZ.clamp(L.scroll, 0, Math.max(0, total - viewH));
    if (viewH <= 0) return;
    var first = Math.floor(L.scroll / rh), last = Math.min(L.count - 1, Math.floor((L.scroll + viewH) / rh)), rw = w - bar;
    gr.PushLayer(x - s(6), y, w + s(12), viewH);
    NP.hit.within(y, y + viewH);
    for (var i = first; i <= last; i++) {
        var it = NP.listRow(i), ry = y + i * rh - L.scroll, id = 'nl' + i, playing = i === L.at, hov = NP.hit.hover === id;
        if (playing) LZ.rrect(gr, x - s(4), ry + 1, rw + s(8), rh - 2, s(7), c.greenBg, null);
        else if (hov) LZ.rrect(gr, x - s(4), ry + 1, rw + s(8), rh - 2, s(7), c.hover, null);
        var img = LZ.Art.get(it.handle, 40);
        if (img === undefined || img === null) LZ.noArt(gr, x, ry + (rh - th) / 2, th, th);
        else LZ.cover(gr, img, x, ry + (rh - th) / 2, th, th);
        var dw = Math.ceil(LZ.width(it.line[2], LZ.F.mono)) + s(4);
        LZ.text(gr, it.line[0], LZ.F.body, playing ? c.greenTx : c.strong, x + th + s(10), ry + s(6), rw - th - dw - s(14), s(18), 0);
        LZ.text(gr, it.line[1], LZ.F.small, c.muted, x + th + s(10), ry + s(23), rw - th - dw - s(14), s(16), 0);
        LZ.text(gr, it.line[2], LZ.F.mono, playing ? c.greenTx : c.muted, x + rw - dw, ry, dw, rh, 1);
        var top = Math.max(ry, y), bot = Math.min(ry + rh, bottom);
        if (bot > top) NP.hit.add(id, x - s(4), top, rw + s(8), bot - top, {
            dbl: (function (k) { return function () { NP.playRow(k); }; })(i)
        });
    }
    NP.hit.within();
    gr.PopLayer();
    LZ.scrollbar(gr, x + w - s(4), y, viewH, viewH, total, L.scroll);
};

// Double click on a row of the list: that track plays, in the same list.
NP.playRow = function (i) {
    var L = NP.list;
    if (L.pi < 0 || L.pi >= plman.PlaylistCount || i >= plman.GetPlaylistItemCount(L.pi)) return;
    plman.ExecutePlaylistDefaultAction(L.pi, i);
};

// More about the playing track from its tags, for the Info tab. Every row tries the names a tag has in the
// different kinds of files (an MP3 has PUBLISHER and MEDIA TYPE where a FLAC has LABEL and MEDIA; the
// MusicBrainz tags of an MP3 are called "MUSICBRAINZ ALBUM STATUS" and the like).
NP.EXT = {
    label: ['label', 'publisher', 'organization'], catno: ['catalognumber', 'catalog'], barcode: ['barcode', 'upc', 'ean'],
    country: ['releasecountry', 'musicbrainz album release country', 'country'], released: ['date'],
    firstReleased: ['originaldate', 'original release date', 'originalyear'], status: ['releasestatus', 'musicbrainz album status'],
    type: ['releasetype', 'musicbrainz album type', 'release type'], medium: ['media type', 'media'],
    discNo: ['discnumber'], discTotal: ['totaldiscs'], discName: ['set subtitle', 'discsubtitle'], trackTotal: ['totaltracks'],
    genres: ['genre'], composer: ['composer'], lyricist: ['lyricist', 'writer'], producer: ['producer'],
    remixer: ['remixer', 'remixed by', 'mixartist'], djmix: ['djmixer'], conductor: ['conductor'], performer: ['performer'],
    bpm: ['bpm'], key: ['key', 'initialkey', 'initial key'], isrc: ['isrc'], language: ['language'], comment: ['comment']
};
NP.extKey = '';
NP.extData = null;
NP.ext = function (info) {
    var key = LZ.tf('%path%|%subsong%').EvalWithMetadb(info.handle);
    if (key === NP.extKey && NP.extData) return NP.extData;
    var out = LZ.dict(), k, i, v;
    for (k in NP.EXT) {
        if (!NP.EXT.hasOwnProperty(k)) continue;
        out[k] = '';
        for (i = 0; i < NP.EXT[k].length && !out[k]; i++) {
            v = LZ.trim(String(LZ.tf('[%' + NP.EXT[k][i] + '%]').EvalWithMetadb(info.handle)).replace(/\s+/g, ' '));
            if (v && v !== '?') out[k] = v;
        }
    }
    NP.extKey = key;
    NP.extData = out;
    return out;
};

// The Info tab: listening, then what the tags say about the release and the track, then the file.
// A row is shown only when there is something to show; the tab scrolls when it is longer than the panel.
NP.infoScroll = 0;
NP.infoMax = 0;
NP.infoRows = function (info) {
    var E = NP.ext(info), t = LZ.t;
    var day = function (v, n) { return v && v !== '?' ? v.substr(0, n) : '-'; };
    var cap = function (v) { return v ? v.charAt(0).toUpperCase() + v.slice(1) : ''; };
    // a release type the way the rest of lizard writes it ("EP", "DJ-Mix"); any other value as the tag has it, the first with a capital
    var kind = function (v, i) {
        var key = LZ.lower(LZ.trim(v));
        return key === 'ep' ? 'EP' : (key === 'dj-mix' || key === 'djmix' || key === 'dj mix' ? 'DJ-Mix' : (i ? LZ.trim(v) : cap(LZ.trim(v))));
    };
    // the first release is told only when it is another date than this release's
    var first = E.firstReleased && E.released.indexOf(E.firstReleased) !== 0 && (!E.released || E.firstReleased.indexOf(E.released) !== 0) ? E.firstReleased : '';
    var disc = E.discNo && (parseInt(E.discTotal, 10) > 1 || E.discName) ? E.discNo + (E.discTotal ? '/' + E.discTotal : '') + (E.discName ? '  \u00B7  ' + E.discName : '') : '';
    var no = parseInt(info.trackNo, 10) || 0, track = no ? no + (parseInt(E.trackTotal, 10) ? '/' + parseInt(E.trackTotal, 10) : '') : '';
    var fmt = info.format || info.codec || '';
    if (fmt === 'MP3') fmt = LZ.exactFormat({ format: 'MP3', kbps: info.bitrate, profile: info.profile });
    else if (info.lossless && info.bits && info.samplerate) fmt += ' ' + info.bits + '/' + (Math.round(info.samplerate / 100) / 10) + ' kHz';
    var other = info.albumArtist && info.albumArtist !== '?' && LZ.lower(info.albumArtist) !== LZ.lower(info.artist) ? info.albumArtist : '';
    // [name, value, look]: 'm' numbers and codes (the fixed-width font), 'y' the same in yellow, '' words
    var sections = [
        [t('info.sec.listening'), [
            [t('info.plays'), info.plays ? LZ.num(info.plays) : '-', 'm'],
            [t('info.rating'), info.rating ? new Array(Math.min(5, info.rating) + 1).join('\u2605') : '-', 'm'],
            [t('info.added'), day(info.added, 10), 'y'],
            [t('info.firstPlayed'), day(info.firstPlayed, 10), 'm'],
            [t('info.lastPlayed'), day(info.lastPlayed, 16), 'm']]],
        [t('info.sec.release'), [
            [t('info.label'), E.label, ''], [t('info.catno'), E.catno, 'm'], [t('info.barcode'), E.barcode, 'm'], [t('info.country'), E.country, ''],
            [t('info.released'), E.released, 'm'], [t('info.firstReleased'), first, 'm'], [t('info.status'), cap(E.status), ''], [t('info.type'), E.type.split(/\s*[;,]\s*/).map(kind).filter(function (v) { return !!v; }).join(', '), ''],
            [t('info.medium'), E.medium, ''], [t('info.disc'), disc, '']]],
        [t('info.sec.track'), [
            [t('info.trackNo'), track, 'm'], [t('info.albumArtist'), other, ''], [t('info.genres'), info.genres > 1 ? E.genres : '', ''],
            [t('info.composer'), E.composer, ''], [t('info.lyricist'), E.lyricist, ''], [t('info.producer'), E.producer, ''], [t('info.remixer'), E.remixer, ''],
            [t('info.djmix'), E.djmix, ''], [t('info.conductor'), E.conductor, ''], [t('info.performer'), E.performer, ''], [t('info.bpm'), E.bpm, 'm'],
            [t('info.key'), E.key, 'm'], [t('info.isrc'), E.isrc, 'm'], [t('info.language'), E.language, ''], [t('info.comment'), E.comment, '']]],
        [t('info.sec.file'), [
            [t('info.format'), fmt, 'm'], [t('info.bitrate'), info.bitrate ? LZ.num(info.bitrate) + ' kbps' : '', 'm'],
            [t('info.rgTrack'), info.rgTrack, 'm'], [t('info.rgAlbum'), info.rgAlbum, 'm'],
            [t('info.size'), info.size, 'm'], [t('info.length'), LZ.dur(info.length), 'm'], [t('info.folder'), info.folder, '', true]]]
    ];
    for (var i = 0; i < sections.length; i++) sections[i][1] = sections[i][1].filter(function (r) { return !!r[1] && r[1] !== '?'; });
    return sections.filter(function (sec) { return sec[1].length > 0; });
};

NP.paintInfo = function (gr, x, y, w, bottom, info) {
    var c = LZ.c, s = LZ.s, sections = NP.infoRows(info);
    var kw = Math.round(w * 0.38), rh = s(24), top = y, view = Math.max(0, bottom - y), yy = y - NP.infoScroll, n = 0;
    for (var k = 0; k < sections.length; k++) {
        if (k > 0) yy += s(8);
        LZ.text(gr, sections[k][0].toUpperCase(), LZ.F.label, c.muted, x, yy, w, s(24), 0);
        gr.DrawLine(x, yy + s(24) - 0.5, x + w, yy + s(24) - 0.5, 1, c.borderSoft);
        yy += s(28);
        for (var i = 0; i < sections[k][1].length; i++, n++, yy += rh) {
            var r = sections[k][1][i];
            if (yy + rh <= top || yy >= bottom) continue;
            var font = r[2] ? LZ.F.mono : LZ.F.body;
            LZ.text(gr, r[0], LZ.F.small, c.muted, x, yy, kw - s(6), rh, 0);
            LZ.text(gr, r[1], font, r[2] === 'y' ? c.yellow : c.strong, x + kw, yy, w - kw, rh, 0);
            // a value that is cut off is told in full by the tooltip (the folder always)
            if (r[3] || LZ.width(r[1], font) > w - kw) {
                NP.hit.add('inf' + n, x + kw, Math.max(yy, top), w - kw, Math.min(yy + rh, bottom) - Math.max(yy, top), { tip: r[1] });
            }
        }
    }
    var total = yy + NP.infoScroll - top + s(6);
    NP.infoMax = Math.max(0, Math.ceil(total - view));
    if (NP.infoScroll > NP.infoMax) {
        NP.infoScroll = NP.infoMax;
        window.Repaint();
    }
    LZ.scrollbar(gr, x + w + s(3), top, view, view, total, NP.infoScroll, false);
};


// ---------------------------------------------------------------- add-to-playlist picker

// Opened by the heart in the player bar. Drawn over this panel in the lizard
// style. Type to filter (after clicking into the panel), Esc closes, Enter picks
// the only match.
NP.pick = null;
NP.focused = false;

// ---------------------------------------------------------------- Queue, History, Loved in this panel

// History: what was played in the last four weeks, newest first. Loved: the tracks
// marked with the heart. Both are read from the library when the list is opened
// and kept until plays or marks change. (The queue is lizard's own list.)
NP.side = null;
NP.SIDE_MAX = 400;

NP.loadSide = function () {
    if (NP.side && NP.side.list) NP.side.list.Dispose();
    NP.side = null;
    var mode = LZ.cfg.side, list;
    if (mode !== 'history' && mode !== 'loved') return;
    list = LZ.sideList(mode);
    if (list.Count > NP.SIDE_MAX) {
        var cut = list.Take(NP.SIDE_MAX);
        list.Dispose();
        list = cut;
    }
    var raw = list.Count ? LZ.tf('$if2(%title%,%filename%)\t$if2(%artist%,?)\t%length%\t[%jsp3_last_played%]\t%path%|%subsong%').EvalWithMetadbs(list).toArray() : [], rows = [];
    for (var i = 0; i < raw.length; i++) {
        var r = raw[i].split('\t');
        rows.push({ title: r[0], artist: r[1], length: r[2], when: r[3] || '', id: r[4] });
    }
    NP.side = { mode: mode, list: list, rows: rows, scroll: 0, handles: {} };
};

NP.setSide = function (mode) {
    LZ.cfg.side = mode;
    LZ.cfg.place = mode ? 'side' : 'lib';
    LZ.saveCfg();
    NP.applySide();
};

// The setting changed (here or in the sidebar).
NP.applySide = function () {
    var mode = LZ.cfg.side || '';
    if ((NP.side ? NP.side.mode : '') !== (mode === 'queue' ? '' : mode)) NP.loadSide();
    if (mode === 'queue') NP.loadQueue();
    NP.sideMode = mode;
    NP.selClear();
    NP.hit.reset();
    window.Repaint();
};

// "2026-11-27 21:15:03" -> "27 Nov  21:15"
NP.whenLabel = function (stamp) {
    var m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(stamp);
    return m ? LZ.dayLabel(parseInt(m[3], 10), parseInt(m[2], 10) - 1) + '  ' + m[4] + ':' + m[5] : '';
};

NP.paintSide = function (gr, mode, x, y, w, bottom) {
    var c = LZ.c, s = LZ.s;
    if (mode === 'queue') {
        if (NP.queue.length) NP.paintQueue(gr, x, y, w, bottom);
        else LZ.para(gr, LZ.t('queue.empty'), LZ.F.body, c.muted, x, y + s(4), w, s(80));
        return;
    }
    var S = NP.side;
    if (!S || !S.rows.length) {
        LZ.para(gr, LZ.t(fb.IsLibraryEnabled() ? 'lib.none.' + mode : 'lib.noLibrary'), LZ.F.body, c.muted, x, y + s(4), w, s(80));
        return;
    }
    var rh = s(46), th = s(36), viewH = bottom - y, total = S.rows.length * rh, nowId = fb.IsPlaying ? LZ.tf('%path%|%subsong%').Eval() : '';
    S.scroll = LZ.clamp(S.scroll, 0, Math.max(0, total - viewH));
    NP.sideViewH = viewH;
    var bar = total > viewH ? s(12) : 0, first = Math.floor(S.scroll / rh), last = Math.min(S.rows.length - 1, Math.floor((S.scroll + viewH) / rh));
    gr.PushLayer(x - s(6), y, w + s(12), viewH);
    NP.hit.within(y, y + viewH);
    for (var i = first; i <= last; i++) {
        var r = S.rows[i], ry = y + i * rh - S.scroll, id = 'sd' + i, hov = NP.hit.hover === id, playing = r.id === nowId;
        if (NP.sel[i]) LZ.rrect(gr, x - s(4), ry + 1, w + s(8) - bar, rh - 2, s(7), c.sel, null);
        else if (playing) LZ.rrect(gr, x - s(4), ry + 1, w + s(8) - bar, rh - 2, s(7), c.greenBg, null);
        else if (hov) LZ.rrect(gr, x - s(4), ry + 1, w + s(8) - bar, rh - 2, s(7), c.hover, null);
        if (!S.handles[i]) S.handles[i] = S.list.GetItem(i);
        var img = LZ.Art.get(S.handles[i], 40, true), ty = ry + (rh - th) / 2;
        if (img === undefined || img === null) LZ.noArt(gr, x, ty, th, th);
        else LZ.cover(gr, img, x, ty, th, th);
        var right = mode === 'history' ? NP.whenLabel(r.when) : r.length, rw = Math.ceil(LZ.width(right, LZ.F.monoS)) + s(6);
        // Loved: the heart at the end of the row takes the track off the list
        var hw = mode === 'loved' ? s(30) : 0;
        var tw = w - th - s(12) - rw - bar - hw;
        LZ.text(gr, r.title, LZ.F.body, playing ? c.greenTx : c.strong, x + th + s(12), ry + s(6), tw, s(18), 0);
        LZ.text(gr, r.artist, LZ.F.small, c.muted, x + th + s(12), ry + s(24), tw, s(16), 0);
        LZ.text(gr, right, LZ.F.monoS, c.muted, x + w - rw - bar - hw, ry, rw, rh, 1);
        var top = Math.max(ry, y), bot = Math.min(ry + rh, bottom);
        if (bot > top) NP.hit.add(id, x - s(4), top, w + s(8) - bar, bot - top, {
            click: (function (k) { return function () { NP.selClick(k); }; })(i),
            dbl: (function (k) { return function () { NP.playSide(k); }; })(i),
            right: (function (k) { return function (mx, my) { NP.sideMenu(k, mx, my); }; })(i)
        });
        if (hw) {
            var hid = 'sdh' + i, hx = x + w - bar - hw + s(2), hhov = NP.hit.hover === hid;
            if (hhov) LZ.rrect(gr, hx, ry + s(9), s(28), s(28), s(7), c.raise, c.border);
            LZ.icon(gr, hhov ? LZ.I.heart : LZ.I.heartFill, 10, c.yellow, hx, ry, s(28), rh);
            if (bot > top) NP.hit.add(hid, hx, top, s(28), bot - top, {
                click: (function (k) { return function () { NP.unlove(k); }; })(i), tip: LZ.t('pick.unlove')
            });
        }
    }
    NP.hit.within();
    gr.PopLayer();
    LZ.scrollbar(gr, x + w - s(4), y, viewH, viewH, total, S.scroll);
};

// Double-click: the list becomes the playing list, starting at that track. With
// shuffle on it is a mix of this list (and of nothing else), with that track first.
NP.playSide = function (i) {
    var S = NP.side;
    if (!S || i >= S.list.Count) return;
    LZ.cfg.place = 'side';
    if (LZ.cfg.shuffle && plman.PlaybackOrder < 3) {
        var h = S.list.GetItem(i);
        LZ.Play.shuffleSide(S.mode, h);
    } else {
        LZ.Play.start(S.list, i, '\u25C6 ' + LZ.t('nav.' + S.mode));
    }
    LZ.saveCfg();
};

NP.sideMenu = function (i, x, y) {
    var S = NP.side;
    if (!S || i >= S.list.Count) return;
    if (!NP.sel[i]) {
        NP.sel = {};
        NP.sel[i] = true;
        NP.selAnchor = NP.selLast = i;
        window.Repaint();
    }
    var one = fb.CreateHandleList(), rowsPicked = NP.selList();
    for (var q = 0; q < rowsPicked.length; q++) {
        var h = S.list.GetItem(rowsPicked[q]);
        one.AddItem(h);
        h.Dispose();
    }
    window.SetSelection(one);
    var m = window.CreatePopupMenu(), cm = fb.CreateContextMenuManager();
    m.AppendMenuItem(0, 1, LZ.t('lib.play'));
    m.AppendMenuItem(0, 2, LZ.t('queue.addTrack'));
    LZ.PlMenu.append(m, 100);
    if (S.mode === 'loved') m.AppendMenuItem(0, 3, LZ.t('pick.unlove'));
    m.AppendMenuSeparator();
    cm.InitContext(one);
    cm.BuildMenu(m, 1000);
    var id = m.TrackPopupMenu(x, y);
    if (id === 1) NP.playSide(i);
    else if (id === 2) LZ.Queue.add(one);
    else if (id === 3) NP.selDelete();
    else if (id >= 1000) cm.ExecuteByID(id - 1000);
    else LZ.PlMenu.run(id, 100, one);
    m.Dispose();
    cm.Dispose();
    one.Dispose();
};

// Takes a track off the Loved list (the same mark the heart of the player bar sets).
NP.unlove = function (i, many) {
    var S = NP.side;
    if (!S || S.mode !== 'loved' || i >= S.list.Count) return;
    var h = S.list.GetItem(i), one = fb.CreateHandleList(h);
    h.SetLoved(0);
    one.RefreshStats();      // the heart of the player bar and the kept list see it
    one.Dispose();
    h.Dispose();
    S.list.RemoveByIdx(i);
    S.rows.splice(i, 1);
    S.handles = {};          // the rows moved up
    if (many) return;        // the caller finishes once for all of them
    NP.unloved();
    NP.selClear();
    NP.hit.reset();
    window.Repaint();
};

// Tracks were taken out of Loved here: the kept list follows (and this panel does
// not need to read it again because of its own change).
NP.unloved = function () {
    NP.sideOwn = new Date().getTime();
    LZ.Side.loved(null);
    if (NP.sideTimer) {
        window.ClearTimeout(NP.sideTimer);
        NP.sideTimer = 0;
    }
};

// Plays or marks changed: the list is read again a moment later. When it turns out
// to be the same list, the selection and the place in it stay as they are.
NP.sideTimer = 0;
NP.sideOwn = 0;
NP.sideSoon = function (ms) {
    if (!NP.side) return;
    if (NP.sideTimer) window.ClearTimeout(NP.sideTimer);
    NP.sideTimer = window.SetTimeout(function () {
        NP.sideTimer = 0;
        if (!NP.side) return;
        var keep = NP.side.scroll, before = NP.side.rows.map(function (r) { return r.id; }).join('\n');
        var sel = NP.sel, anchor = NP.selAnchor, last = NP.selLast;
        NP.loadSide();
        if (!NP.side) return;
        NP.side.scroll = keep;
        if (NP.side.rows.map(function (r) { return r.id; }).join('\n') === before) {
            NP.sel = sel;
            NP.selAnchor = anchor;
            NP.selLast = last;
        } else {
            NP.selClear();
        }
        NP.hit.reset();
        window.Repaint();
    }, ms);
};

function on_library_items_changed(handles, fromhook) {
    if (fromhook && NP.side && new Date().getTime() - NP.sideOwn > 800) NP.sideSoon(2500);
}

// The panel sets its own width: full, or a narrow strip when folded.
// Folded for lack of room in the middle of the window (LZ.reportRoom) - not a setting. autoOff: the user
// opened the panel all the same; it is left alone until there is room for it again.
NP.autoFold = false;
NP.autoOff = false;
NP.folded = function () {
    return (LZ.cfg.npCollapsed || NP.autoFold) && !NP.overlay();
};
NP.applyWidth = function () {
    LZ.setWidth(LZ.s(NP.folded() ? LZ.RAIL_W : (LZ.cfg.npWidth || 380)));
};
// (the sidebar comes back first: this panel only when the sidebar is open again - two panels opening on the
// same news would take the room from each other and fold again)
NP.navAuto = false;
NP.roomHold = false;
NP.brake = new LZ.Brake();
NP.tell = function () {
    LZ.notify('npAuto', NP.autoFold ? '1' : (NP.autoOff ? 'x' : '0'));
};
NP.room = function (room, need) {
    var gain = (LZ.cfg.npWidth || 380) - LZ.RAIL_W, was = NP.autoFold, off = NP.autoOff;
    if (room >= need + gain) NP.autoOff = false;
    if (LZ.cfg.npCollapsed) NP.autoFold = false;
    else if (!NP.autoFold && room < need && !NP.autoOff) NP.autoFold = true;
    else if (NP.autoFold && room >= need + gain && !NP.navAuto && !NP.roomHold) NP.autoFold = false;
    if (NP.autoFold !== was && !NP.brake.ok()) NP.autoFold = was;
    if (NP.autoFold !== was || NP.autoOff !== off) NP.tell();
    if (NP.autoFold === was) return;
    NP.hit.reset();
    NP.applyWidth();
    window.Repaint();
};
// asked for by name (Now playing, Queue, History, Loved in the sidebar; the arrow of the strip): shown, room or not
NP.show = function () {
    if (!NP.autoFold) return;
    NP.autoFold = false;
    NP.autoOff = true;
    NP.tell();
    NP.hit.reset();
    NP.applyWidth();
    window.Repaint();
};

// something drawn over the panel (the playlist picker, the list of output devices) opens a folded panel
NP.overlay = function () {
    return NP.pick || NP.out || NP.about;
};

// ---------------------------------------------------------------- output devices

// Opened by the device button of the player bar: the devices foobar2000 can play
// through, in the look of the theme. A click chooses one.
// About lizard (the settings menu of any panel): the panel shows it in place of its own content.
NP.about = false;
NP.openAbout = function () {
    if (NP.pick) NP.closePicker();
    if (NP.out) NP.closeOutput();
    NP.about = true;
    NP.aboutSide = LZ.cfg.side || '';           // what the panel was set to when About opened
    NP.aboutFolded = !!LZ.cfg.npCollapsed;
    NP.hit.reset();
    NP.applyWidth();
    LZ.notify('aboutState', 1);
    window.Repaint();
};
NP.closeAbout = function () {
    if (!NP.about) return;
    NP.about = false;
    NP.hit.reset();
    NP.applyWidth();
    LZ.notify('aboutState', 0);
    window.Repaint();
};
LZ.About.host = NP.openAbout;

NP.out = null;
NP.openOutput = function () {
    var list = [];
    try {
        list = JSON.parse(fb.GetOutputDevices());
    } catch (e) { LZ.oops(e, 'nowplaying#1'); }
    if (NP.pick) NP.closePicker();
    if (NP.about) NP.closeAbout();
    NP.out = { list: list, scroll: 0 };
    NP.hit.reset();
    NP.applyWidth();
    LZ.notify('outState', 1);
    window.Repaint();
};

NP.closeOutput = function () {
    if (!NP.out) return;
    NP.out = null;
    NP.hit.reset();
    NP.applyWidth();
    LZ.notify('outState', 0);
    window.Repaint();
};

NP.paintOutput = function (gr, x0, y0, cw, ch) {
    var c = LZ.c, s = LZ.s, o = NP.out;
    var hh = LZ.cardHeader(gr, x0, y0, cw, LZ.t('tip.output'));
    var bx = x0 + cw - s(36), by = y0 + (hh - s(26)) / 2;
    if (NP.hit.hover === 'oclose') LZ.rrect(gr, bx, by, s(26), s(26), s(6), c.hover, null);
    LZ.icon(gr, LZ.I.close, 9, c.muted, bx, by, s(26), s(26));
    NP.hit.add('oclose', bx, by, s(26), s(26), { click: NP.closeOutput, tip: LZ.t('pick.close') });
    LZ.rrect(gr, x0 + s(8), y0 + hh + s(8), cw - s(16), ch - hh - s(16), s(8), c.panel, c.border);
    var x = x0 + s(8) + s(10), w = cw - s(16) - s(20), top = y0 + hh + s(8) + s(10), viewH = ch - hh - s(16) - s(20), rh = s(52);
    if (!o.list.length) {
        LZ.para(gr, LZ.t('out.none'), LZ.F.body, c.muted, x + s(4), top + s(4), w, s(60));
        return;
    }
    var total = o.list.length * rh, bar = total > viewH ? s(12) : 0;
    o.scroll = LZ.clamp(o.scroll, 0, Math.max(0, total - viewH));
    gr.PushLayer(x0 + s(9), top, cw - s(18), viewH);
    NP.hit.within(top, top + viewH);
    for (var i = 0; i < o.list.length; i++) {
        var ry = top + i * rh - o.scroll;
        if (ry + rh < top || ry > top + viewH) continue;
        var d = o.list[i], id = 'od' + i, hov = NP.hit.hover === id, on = !!d.active, rw = w - bar;
        if (on) LZ.rrect(gr, x, ry + s(2), rw, rh - s(4), s(8), c.greenBg, c.greenBd);
        else if (hov) LZ.rrect(gr, x, ry + s(2), rw, rh - s(4), s(8), c.hover, null);
        var bs = s(34), ix = x + s(8), iy = ry + (rh - bs) / 2;
        LZ.rrect(gr, ix, iy, bs, bs, s(8), on ? c.panel : c.raise, on ? c.greenBd : c.border);
        LZ.icon(gr, LZ.I.speaker, 11, on ? c.green : c.muted, ix, iy, bs, bs);
        // "Speakers (Device) [exclusive]": the note in square brackets becomes a small label
        var name = String(d.name || ''), note = '', m = /^(.*\S)\s*\[([^\]]+)\]\s*$/.exec(name);
        if (m) {
            name = m[1];
            note = m[2];
        }
        var right = x + rw - s(10);
        if (on) {
            LZ.icon(gr, LZ.I.check, 10, c.green, right - s(20), ry, s(20), rh);
            right -= s(26);
        }
        if (note) {
            var nw = LZ.chipWidth(note);
            LZ.chip(gr, note, right - nw, ry + (rh - s(18)) / 2, on ? 'g' : 'n');
            right -= nw + s(8);
        }
        var tx = ix + bs + s(12);
        LZ.text(gr, name, LZ.F.body, on ? c.greenTx : c.strong, tx, ry, right - tx, rh, 0);
        var ht = Math.max(ry, top), hb = Math.min(ry + rh, top + viewH);
        if (hb > ht) NP.hit.add(id, x, ht, rw, hb - ht, { click: (function (dev) { return function () {
            fb.SetOutputDevice(dev.output_id, dev.device_id);
            NP.closeOutput();
        }; })(d), tip: String(d.name || '') });
    }
    NP.hit.within();
    gr.PopLayer();
    LZ.scrollbar(gr, x + w - s(6), top, viewH, viewH, total, o.scroll);
};

NP.fold = function (yes) {
    if (!yes) NP.show();
    LZ.cfg.npCollapsed = !!yes;
    NP.hit.reset();
    LZ.saveCfg();
    NP.applyWidth();
    window.Repaint();
};

NP.openPicker = function () {
    var h = fb.GetNowPlaying();
    if (!h) return;
    if (NP.out) NP.closeOutput();
    if (NP.about) NP.closeAbout();
    NP.pick = { handle: h, info: LZ.trackInfo(h), list: LZ.Pick.targets(h), filter: '', scroll: 0, listTop: 0, listH: 0, rowH: LZ.s(34) };
    NP.pick.recent = LZ.Pick.recent(NP.pick.list);
    NP.applyWidth();        // a folded panel opens for the picker
    LZ.notify('pickState', 1);
    window.Repaint();
};

NP.closePicker = function () {
    if (LZ.Input.on) LZ.Input.finish(false);
    if (NP.pick) LZ.notify('pickState', 0);
    NP.pick = null;
    NP.hit.reset();          // its click areas go with it (a click may arrive before the next repaint)
    NP.applyWidth();
    window.Repaint();
};

NP.finish = function (msg) {
    if (msg) LZ.notify('say', msg);
    NP.closePicker();
};

NP.filtered = function () {
    var p = NP.pick, f = LZ.fold(p.filter);
    if (!f) return p.list;
    return p.list.filter(function (t) { return LZ.fold(t.name).indexOf(f) >= 0; });
};

NP.pickRow = function (gr, t, key, x, y, w, h) {
    var c = LZ.c, s = LZ.s, hov = NP.hit.hover === key;
    if (hov) LZ.rrect(gr, x, y + 1, w, h - 2, s(7), c.hover, null);
    LZ.icon(gr, LZ.I.list, 10, t.has ? c.green : c.muted, x + s(4), y, s(24), h);
    var cnt = LZ.num(t.count), cw = Math.ceil(LZ.width(cnt, LZ.F.monoS)) + s(6);
    var right = x + w - s(8);
    if (t.has) {
        LZ.dot(gr, right - s(10), y + h / 2, s(9), c.green);
        LZ.icon(gr, LZ.I.check, 8, c.panel, right - s(19), y, s(18), h);
        right -= s(26);
    }
    LZ.text(gr, cnt, LZ.F.monoS, c.muted, right - cw, y, cw, h, 1);
    LZ.text(gr, t.name, LZ.F.body, t.has ? c.greenTx : (hov ? c.strong : c.text), x + s(32), y, right - cw - x - s(38), h, 0);
    NP.hit.add(key, x, y, w, h, {
        click: function () { if (NP.pick) NP.finish(LZ.Pick.toggle(t, NP.pick.handle)); },
        tip: t.has ? LZ.t('pick.removeTip') : LZ.t('pick.addTip')
    });
};

NP.paintPicker = function (gr, x0, y0, cw, ch) {
    var c = LZ.c, s = LZ.s, p = NP.pick, info = p.info;
    var hh = LZ.cardHeader(gr, x0, y0, cw, LZ.t('pick.title'));
    // close button
    var bx = x0 + cw - s(36), by = y0 + (hh - s(26)) / 2;
    if (NP.hit.hover === 'pclose') LZ.rrect(gr, bx, by, s(26), s(26), s(6), c.hover, null);
    LZ.icon(gr, LZ.I.close, 9, c.muted, bx, by, s(26), s(26));
    NP.hit.add('pclose', bx, by, s(26), s(26), { click: NP.closePicker, tip: LZ.t('pick.close') });
    // the white card inside the frame, as in the panel itself
    LZ.rrect(gr, x0 + s(8), y0 + hh + s(8), cw - s(16), ch - hh - s(16), s(8), c.panel, c.border);
    x0 += s(8);
    cw -= s(16);
    y0 += s(8);
    ch -= s(16);

    var x = x0 + s(14), w = cw - s(28), y = y0 + hh + s(12);
    // track
    var cov = s(44), img = LZ.Art.get(info.handle, 48);
    if (img === undefined) LZ.noArt(gr, x, y, cov, cov);
    else LZ.cover(gr, img, x, y, cov, cov);
    LZ.text(gr, info.title, LZ.F.strong, c.strong, x + cov + s(12), y + s(3), w - cov - s(12), s(20), 0);
    LZ.text(gr, info.artist, LZ.F.small, c.muted, x + cov + s(12), y + s(23), w - cov - s(12), s(18), 0);
    y += cov + s(14);

    // filter box
    var fh = s(34);
    LZ.rrect(gr, x, y, w, fh, s(8), c.inset, NP.focused ? c.greenBd : c.border);
    LZ.icon(gr, LZ.I.search, 10, NP.focused ? c.green : c.muted, x + s(6), y, s(24), fh);
    if (p.filter) {
        LZ.text(gr, p.filter, LZ.F.body, c.strong, x + s(32), y, w - s(40), fh, 0);
        if (NP.focused) {
            var tx = x + s(32) + Math.min(w - s(44), Math.ceil(LZ.width(p.filter, LZ.F.body)) + s(1));
            gr.FillRectangle(tx, y + s(9), s(1.5), fh - s(18), c.green);
        }
    } else {
        LZ.text(gr, LZ.t(NP.focused ? 'pick.typeNow' : 'pick.typeHint'), LZ.F.body, c.muted, x + s(32), y, w - s(40), fh, 0);
    }
    NP.hit.add('pfilter', x, y, w, fh, { click: function () {}, tip: LZ.t('pick.typeHint') });
    y += fh + s(10);

    // loved switch
    var lh = s(36), loved = parseInt(LZ.tf('%jsp3_loved%').EvalWithMetadb(info.handle), 10) > 0;
    LZ.rrect(gr, x, y, w, lh, s(8), loved ? c.greenBg : (NP.hit.hover === 'ploved' ? c.hover : c.raise), loved ? c.greenBd : c.border);
    LZ.icon(gr, loved ? LZ.I.heartFill : LZ.I.heart, 11, c.yellow, x + s(6), y, s(26), lh);
    LZ.text(gr, LZ.t('pick.loved'), LZ.F.body, loved ? c.greenTx : c.strong, x + s(36), y, w - s(100), lh, 0);
    var sw = s(34), sx = x + w - sw - s(10), sy = y + (lh - s(18)) / 2;
    LZ.rrect(gr, sx, sy, sw, s(18), s(9), loved ? c.green : c.track, null);
    LZ.dot(gr, loved ? sx + sw - s(9) : sx + s(9), sy + s(9), s(6.5), c.panel);
    NP.hit.add('ploved', x, y, w, lh, { click: function () { LZ.Pick.toggleLoved(info.handle); LZ.notify('say', ''); window.Repaint(); } });
    y += lh + s(8);

    // list (scrollable)
    var footH = s(54), bottom = y0 + ch - footH;
    p.listTop = y;
    p.listH = Math.max(0, bottom - y);
    var rows = [], i;
    var shown = NP.filtered();
    if (!p.filter && p.recent.length) {
        rows.push({ label: LZ.t('heart.recent') });
        for (i = 0; i < p.recent.length; i++) rows.push({ t: p.recent[i], key: 'pr' + i });
    }
    rows.push({ label: p.filter ? LZ.t('pick.matches', shown.length) : LZ.t('heart.all') });
    for (i = 0; i < shown.length; i++) rows.push({ t: shown[i], key: 'pa' + shown[i].idx });
    var labelH = s(26), total = 0;
    for (i = 0; i < rows.length; i++) total += rows[i].label ? labelH : p.rowH;
    p.scroll = LZ.clamp(p.scroll, 0, Math.max(0, total - p.listH));
    gr.PushLayer(x0 + 1, p.listTop, cw - 2, p.listH);
    NP.hit.within(p.listTop, p.listTop + p.listH);
    var ry = p.listTop - p.scroll;
    for (i = 0; i < rows.length; i++) {
        var rh = rows[i].label ? labelH : p.rowH;
        if (ry + rh >= p.listTop && ry <= bottom) {
            if (rows[i].label) LZ.text(gr, rows[i].label.toUpperCase(), LZ.F.label, c.muted, x + s(4), ry, w, labelH, 0);
            else NP.pickRow(gr, rows[i].t, rows[i].key, x, ry, w, rh);
        }
        ry += rh;
    }
    if (!shown.length) LZ.para(gr, LZ.t(p.filter ? 'pick.noMatch' : 'heart.none'), LZ.F.body, c.muted, x + s(4), ry + s(4), w, s(40));
    NP.hit.within();
    gr.PopLayer();
    LZ.scrollbar(gr, x0 + cw - s(9), p.listTop, p.listH, p.listH, total, p.scroll);

    // footer: new playlist
    gr.DrawLine(x0 + 1, bottom + 0.5, x0 + cw - 1, bottom + 0.5, 1, c.border);
    var fy = bottom + s(10), fh2 = s(34), hovN = NP.hit.hover === 'pnew';
    if (p.naming && LZ.Input.on) {
        // the name of the new playlist is typed right here
        LZ.Input.draw(gr, x, fy, w, fh2);
        return;
    }
    LZ.rrect(gr, x, fy, w, fh2, s(8), c.greenBg, c.greenBd);
    if (hovN) LZ.rrect(gr, x, fy, w, fh2, s(8), null, c.green);
    LZ.icon(gr, LZ.I.add, 10, c.green, x + s(6), fy, s(26), fh2);
    LZ.text(gr, LZ.t('heart.new'), LZ.F.body, c.greenTx, x + s(36), fy, w - s(44), fh2, 0);
    NP.hit.add('pnew', x, fy, w, fh2, { click: function () {
        p.naming = true;
        LZ.Input.start(info.artist, function (name) {
            NP.finish(LZ.Pick.create(info.handle, name));
        }, function () {
            if (NP.pick) NP.pick.naming = false;
        });
    } });
};

NP.pickKey = function (vkey) {
    var p = NP.pick;
    if (!p) return false;
    if (vkey === 27) {
        NP.closePicker();
    } else if (vkey === 8) {
        p.filter = p.filter.substr(0, p.filter.length - 1);
        p.scroll = 0;
        window.Repaint();
    } else if (vkey === 13) {
        var shown = NP.filtered();
        if (shown.length === 1) NP.finish(LZ.Pick.toggle(shown[0], p.handle));
    } else {
        return false;
    }
    return true;
};

LZ.on('char', function (code) {
    if (!NP.pick || code < 32) return;
    NP.pick.filter += String.fromCharCode(code);
    NP.pick.scroll = 0;
    window.Repaint();
});

LZ.on('key', function (vkey) {
    if (NP.out) {
        if (vkey === 27) NP.closeOutput();
        return;
    }
    if (NP.about) {
        if (vkey === 27) NP.closeAbout();
        return;
    }
    if (NP.selKey(vkey)) return;
    NP.pickKey(vkey);
});

// the filter of the playlist picker keeps the keys while it is open
LZ.typing = function () {
    return !!NP.pick;
};

LZ.on('focus', function (is_focused) {
    NP.focused = is_focused;
    if (NP.pick) window.Repaint();
});

function on_mouse_wheel(step) {
    if (NP.pick) NP.pick.scroll -= step * NP.pick.rowH * 3;
    else if (NP.out) NP.out.scroll -= step * LZ.s(52) * 2;
    else if (LZ.cfg.side === 'queue') NP.qOff = (NP.qOff || 0) - step * 2;
    else if (NP.side) NP.side.scroll -= step * LZ.s(46) * 2;
    else if (NP.tab === 'next' && NP.list.items) NP.list.scroll -= step * LZ.s(46) * 2;
    else if (NP.tab === 'info' && NP.infoMax > 0) NP.infoScroll = LZ.clamp(NP.infoScroll - step * LZ.s(24) * 3, 0, NP.infoMax);
    else return;
    window.Repaint();
}

LZ.on('queue', function () {
    NP.loadQueue();
    window.Repaint();
});

LZ.on('notify', function (name, info) {
    if (name === 'sizePing') LZ.reportSize('row');
    if (name === 'room') {
        var rm = String(info).split('|');
        if (+rm[0] > 0) NP.room(+rm[0], +rm[1] || 360);
    }
    if (name === 'npShow') NP.show();
    if (name === 'navAuto' && !!info !== NP.navAuto) {
        // the sidebar has just changed its width: the room that was reported is no longer true. This panel
        // waits a moment and asks for the room again before it decides to come back.
        NP.navAuto = !!info;
        NP.roomHold = true;
        window.SetTimeout(function () {
            NP.roomHold = false;
            LZ.notify('roomPing');
        }, 300);
    }
    if (name === 'roomPing') NP.tell();
    if (name === 'queue') {
        NP.loadQueue();
        window.Repaint();
    }
    if (name === 'pickOpen') {
        // the heart is a switch: a second click closes the picker again
        LZ.notify('pickAck');
        if (NP.pick) NP.closePicker();
        else NP.openPicker();
    }
    if (name === 'aboutOpen') {
        LZ.notify('aboutAck');
        NP.openAbout();
    }
    // Now playing, Queue, History or Loved was chosen in another panel: About gives the panel back
    if (name === 'aboutClose') NP.closeAbout();
    if (name === 'outOpen') {
        // the device button is a switch as well
        LZ.notify('outAck');
        if (NP.out) NP.closeOutput();
        else NP.openOutput();
    }
});

// ---------------------------------------------------------------- mouse

function on_mouse_lbtn_down(x, y) {
    NP.drag = null;
    if (LZ.cfg.side !== 'queue' || NP.overlay() || NP.queue.length < 2) return;
    var r = NP.hit.find(x, y);
    if (r && r.qrow !== undefined) NP.drag = { row: r.qrow, y0: y, on: false, to: -1 };
}

function on_mouse_move(x, y) {
    if (NP.drag) {
        NP.dragMove(y);
        if (NP.drag.on) return;
    }
    if (NP.hit.move(x, y)) window.Repaint();
}

function on_mouse_leave() {
    if (NP.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    if (NP.drag && NP.drag.on) {
        NP.dragDrop();
        return;
    }
    NP.drag = null;
    NP.hit.click(x, y);
}

function on_mouse_lbtn_dblclk(x, y) {
    NP.hit.click(x, y, 'dbl');
}

function on_mouse_rbtn_up(x, y) {
    if (NP.pick) {
        NP.closePicker();
        return true;
    }
    if (NP.out) {
        NP.closeOutput();
        return true;
    }
    if (NP.about) {
        NP.closeAbout();
        return true;
    }
    // a row of History / Loved has its own menu
    if (NP.hit.click(x, y, 'right')) return true;
    var m = window.CreatePopupMenu();
    m.AppendMenuItem(LZ.cfg.visualiser ? 8 : 0, 1, LZ.t('settings.visualiser'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 2, LZ.t('settings.title'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id === 1) {
        LZ.cfg.visualiser = !LZ.cfg.visualiser;
        LZ.saveCfg();
        NP.updateTimer();
        window.Repaint();
    } else if (id === 2) {
        LZ.settingsMenu(x, y);
    }
    return true;
}

// ---------------------------------------------------------------- foobar2000 callbacks

function on_playback_new_track() {
    NP.refresh();
}

function on_playback_stop(reason) {
    if (reason !== 2) NP.refresh();
}

function on_playback_pause() {
    NP.updateTimer();
}

function on_playback_order_changed() {
    NP.buildUpNext();
    window.Repaint();
}

function on_item_focus_change() {
    if (!fb.IsPlaying) NP.refresh();
}

// "Up next" depends only on the playlist that is playing - changes in any other
// playlist (for example autoplaylists refreshing during a library scan) are ignored.
NP.playlistChanged = function (playlistIndex) {
    // the kept History / Loved list changed (a track ended, a heart was switched): show it straight away
    if (NP.side && playlistIndex === LZ.Side.index(NP.side.mode) && new Date().getTime() - NP.sideOwn > 800) NP.sideSoon(200);
    if (!fb.IsPlaying || playlistIndex !== plman.PlayingPlaylist) return;
    NP.buildUpNext(true);       // the list itself changed: read anew
    window.Repaint();
};

function on_playlist_items_added(playlistIndex) {
    NP.playlistChanged(playlistIndex);
}

function on_playlist_items_removed(playlistIndex) {
    NP.playlistChanged(playlistIndex);
}

function on_playlist_items_reordered(playlistIndex) {
    NP.playlistChanged(playlistIndex);
}

function on_metadb_changed(handle_list) {
    if (NP.info && handle_list.Find(NP.info.handle) >= 0) {
        NP.extKey = '';         // the tags of the Info tab are read again
        NP.refresh();
    }
}

function on_output_device_changed() {
    if (NP.out) NP.closeOutput();
}

LZ.on('config', function () {
    // the panel was asked to fold, to open or to show another list (wherever that was chosen): About is closed
    if (NP.about && ((LZ.cfg.side || '') !== NP.aboutSide || !!LZ.cfg.npCollapsed !== NP.aboutFolded)) NP.closeAbout();
    NP.updateTimer();
    NP.applyWidth();
    if ((LZ.cfg.side || '') !== NP.sideMode) NP.applySide();
});
NP.applyWidth();
NP.applySide();
LZ.notify('roomPing');

NP.loadQueue();
NP.refresh();
