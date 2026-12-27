// lizard for foobar2000 - statistics panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Tabs: Overview, Year in review, Library health, Last.fm.
// All numbers come from stats-data.js; painting only reads cached models.

var ST = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    tab: 'overview',
    year: new Date().getFullYear(),
    scroll: 0,
    contentH: 0,
    bodyTop: 0,
    repaintQueued: false,
    handles: {},
    lookups: [],
    lookupTimer: 0
};

// ---------------------------------------------------------------- helpers

ST.queueRepaint = function () {
    if (ST.repaintQueued) return;
    ST.repaintQueued = true;
    window.SetTimeout(function () {
        ST.repaintQueued = false;
        window.Repaint();
    }, 120);
};

// A track of an artist / album, used only to fetch a cover. The library search
// behind it is not free on a big library, so it never runs while painting: the
// request is queued and answered one per timer tick, then the panel repaints.
ST.handleFor = function (kind, name, artist) {
    var key = kind + '|' + name + '|' + (artist || '');
    if (LZ.has(ST.handles, key)) return ST.handles[key];
    ST.handles[key] = null;
    ST.lookups.push({ key: key, kind: kind, name: name, artist: artist });
    if (!ST.lookupTimer) ST.lookupTimer = window.SetTimeout(ST.lookupStep, 40);
    return null;
};

ST.lookupStep = function () {
    ST.lookupTimer = 0;
    var job = ST.lookups.shift();
    if (!job) return;
    var q = function (v) { return '"' + String(v).replace(/"/g, '') + '"'; };
    var query = job.kind === 'artist' ? 'artist IS ' + q(job.name) + ' OR album artist IS ' + q(job.name)
        : 'album IS ' + q(job.name) + (job.artist ? ' AND (artist IS ' + q(job.artist) + ' OR album artist IS ' + q(job.artist) + ')' : '');
    try {
        var list = fb.GetLibraryItems(query);
        if (list.Count) {
            ST.handles[job.key] = list.GetItem(0);
            ST.queueRepaint();
        }
        list.Dispose();
    } catch (e) { LZ.oops(e, 'stats#1'); }
    if (ST.lookups.length) ST.lookupTimer = window.SetTimeout(ST.lookupStep, 40);
};

ST.button = function (gr, id, label, icon, x, y, primary, action, tip, maxW) {
    var c = LZ.c, s = LZ.s, f = LZ.F.body, h = s(32);
    var w = Math.ceil(LZ.width(label, f)) + s(icon ? 44 : 30);
    if (maxW && w > maxW) {         // its share of a row that is too short: the word that does not fit is the tip
        w = maxW;
        tip = tip || label;
    }
    var hov = ST.hit.hover === id;
    if (primary) LZ.rrect(gr, x, y, w, h, s(7), c.greenBg, c.greenBd);
    else LZ.rrect(gr, x, y, w, h, s(7), hov ? c.hover : c.raise, c.border);
    var col = primary ? c.greenTx : c.strong;
    if (icon) LZ.icon(gr, icon, 10, col, x + s(8), y, s(18), h);
    if (w - s(icon ? 34 : 26) > s(12)) LZ.text(gr, label, f, col, x + s(icon ? 28 : 13), y, w - s(icon ? 34 : 26), h, 0);
    ST.addHit(id, x, y, w, h, { click: action, tip: tip });
    return w;
};

// A row of buttons inside a card: [id, label, icon, primary, action, tip] each. When the card is too
// narrow for them (a small window, a large scale of Windows, the longer words of another language) the
// buttons would run into the card beside it; then each gets its share of the width.
ST.buttonRow = function (gr, x, y, w, list) {
    var s = LZ.s, gap = s(8), nat = [], sum = 0, i;
    for (i = 0; i < list.length; i++) {
        nat[i] = Math.ceil(LZ.width(list[i][1], LZ.F.body)) + s(list[i][2] ? 44 : 30);
        sum += nat[i];
    }
    var room = w - gap * (list.length - 1), bx = x;
    for (i = 0; i < list.length; i++) {
        var max = sum > room ? Math.max(s(34), Math.floor(room * nat[i] / sum)) : 0;
        bx += ST.button(gr, list[i][0], list[i][1], list[i][2], bx, y, list[i][3], list[i][4], list[i][5], max) + gap;
    }
};

// Adds a hit region in content coordinates (already shifted by scroll).
ST.addHit = function (id, x, y, w, h, opts) {
    if (y + h < ST.bodyTop || y > ST.bodyTop + ST.viewH) return;
    var top = Math.max(y, ST.bodyTop), bottom = Math.min(y + h, ST.bodyTop + ST.viewH);
    ST.hit.add(id, x, top, w, bottom - top, opts);
};

// Horizontal bar list: rows = [[label, value]], returns used height.
ST.hbars = function (gr, x, y, w, rows, fmt, colours, rowH, fixedMax, firstIndex) {
    var c = LZ.c, s = LZ.s;
    rowH = rowH || s(26);
    firstIndex = firstIndex || 0;
    var max = fixedMax || 0, i;
    if (!fixedMax) for (i = 0; i < rows.length; i++) max = Math.max(max, rows[i][1]);
    var lw = Math.round(w * 0.34), vw = s(64), bw = w - lw - vw - s(12);
    for (i = 0; i < rows.length; i++) {
        var ry = y + i * rowH;
        LZ.text(gr, rows[i][0], LZ.F.small, c.strong, x, ry, lw - s(6), rowH, 0);
        LZ.rrect(gr, x + lw, ry + rowH / 2 - s(3), bw, s(6), s(3), c.track, null);
        var fw = max ? Math.max(s(3), Math.round(bw * rows[i][1] / max)) : 0;
        if (fw) LZ.rrect(gr, x + lw, ry + rowH / 2 - s(3), fw, s(6), s(3), colours ? colours[(i + firstIndex) % colours.length] : (i + firstIndex === 0 ? c.green : c.blue), null);
        LZ.text(gr, fmt ? fmt(rows[i][1]) : LZ.num(rows[i][1]), LZ.F.mono, c.muted, x + w - vw, ry, vw, rowH, 1);
    }
    return rows.length * rowH;
};

// A bar list inside a card. When it is longer than the card it scrolls with the
// mouse wheel while the pointer is over the card; the header says which rows are shown.
ST.lists = {};
ST.scrollList = function (gr, key, x, y, w, h, hdr, rows, colours, rowH) {
    var c = LZ.c, s = LZ.s;
    rowH = rowH || s(26);
    var visible = Math.max(1, Math.floor((h - hdr - s(18)) / rowH));
    var L = ST.lists[key] || (ST.lists[key] = { off: 0 });
    L.x = x;
    L.y = y;
    L.w = w;
    L.h = h;
    L.live = true;
    L.max = Math.max(0, rows.length - visible);
    L.off = LZ.clamp(L.off, 0, L.max);
    ST.hbars(gr, x + s(16), y + hdr + s(10), w - s(32) - (L.max ? s(8) : 0), rows.slice(L.off, L.off + visible), null, colours, rowH, rows.length ? rows[0][1] : 0, L.off);
    if (L.max) {
        var info = (L.off + 1) + '\u2013' + Math.min(rows.length, L.off + visible) + ' / ' + LZ.num(rows.length);
        LZ.text(gr, info, LZ.F.monoS, c.muted, x + w * 0.4, y, w * 0.6 - s(14), hdr, 1);
        LZ.scrollbar(gr, x + w - s(11), y + hdr + s(10), h - hdr - s(20), visible, rows.length, L.off);
    }
};

// Vertical bars with labels underneath.
ST.vbars = function (gr, x, y, w, h, values, labels, hiIndex, partIndex, yTicks, idp) {
    var c = LZ.c, s = LZ.s, n = values.length;
    var max = 0, i;
    for (i = 0; i < n; i++) max = Math.max(max, values[i]);
    if (!max) max = 1;
    // the numbers of the axis get the room the longest of them needs ("216,060" is wider than "815")
    var L = yTicks ? Math.max(s(40), Math.ceil(LZ.width(LZ.num(max), LZ.F.monoS)) + s(14)) : 0, B = s(20), ih = h - B, bw = (w - L) / n;
    if (yTicks) {
        for (var t = 0; t <= 2; t++) {
            var yy = y + ih - ih * t / 2;
            gr.DrawLine(x + L, yy + 0.5, x + w, yy + 0.5, 1, c.borderSoft);
            LZ.text(gr, LZ.num(max * t / 2), LZ.F.monoS, c.muted, x - s(4), yy - s(8), L - s(2), s(16), 1);
        }
    }
    for (i = 0; i < n; i++) {
        var bh = Math.round(ih * values[i] / max);
        var bx = x + L + i * bw + bw * 0.18;
        var col = i === hiIndex ? c.green : c.blue;
        if (i === partIndex) {
            LZ.rrect(gr, bx, y + ih - bh, bw * 0.64, bh, s(3), LZ.mix(c.panel, col, 0.45), col);
        } else if (bh > 0) {
            LZ.rrect(gr, bx, y + ih - bh, bw * 0.64, bh, s(3), col, null);
        }
        LZ.text(gr, labels[i], LZ.F.monoS, i === hiIndex ? c.green : c.muted, x + L + i * bw, y + ih + s(2), bw, B - s(2), 2);
        ST.addHit((idp || 'vb') + i, x + L + i * bw, y, bw, ih, { label: labels[i], value: values[i], tip: ST.barTip });
    }
};

ST.barTip = function (r) {
    return (r.label ? r.label + ': ' : '') + LZ.num(r.value);
};

ST.statStrip = function (gr, x, y, w, items) {
    var c = LZ.c, s = LZ.s, h = s(92);
    LZ.card(gr, x, y, w, h);
    var first = s(260) > w * 0.3 ? w * 0.3 : s(260);
    var rest = (w - first - s(24)) / (items.length - 1);
    for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var ix = i === 0 ? x + s(22) : x + s(12) + first + rest * (i - 1);
        var iw = i === 0 ? first - s(22) : rest;
        if (i > 0) gr.DrawLine(ix + 0.5, y + s(18), ix + 0.5, y + h - s(18), 1, c.border);
        var tx = i === 0 ? ix : ix + s(22);
        LZ.text(gr, it.v, i === 0 ? LZ.F.monoBig : LZ.F.monoB, i === 0 ? c.green : c.strong, tx, y + s(14), iw - s(24), s(36), 0);
        LZ.text(gr, it.l.toUpperCase(), LZ.F.label, c.muted, tx, y + s(50), iw - s(24), s(16), 0);
        if (it.prog !== undefined) {
            LZ.rrect(gr, tx, y + s(70), iw - s(30), s(7), s(3.5), c.track, null);
            var pw = Math.round((iw - s(30)) * LZ.clamp(it.prog, 0, 1));
            if (pw > 0) LZ.rrect(gr, tx, y + s(70), pw, s(7), s(3.5), c.green, null);
        }
    }
    return h;
};

ST.cardWithHeader = function (gr, x, y, w, h, label, dot) {
    LZ.card(gr, x, y, w, h);
    return LZ.cardHeader(gr, x, y, w, label, dot);
};

// ---------------------------------------------------------------- header & banners

// Tabs, the scan button, the year and the way back, all inside the header band of the frame
// (fx, fy, fw: the frame; hh: the height of its header).
ST.paintHeader = function (gr, fx, fy, fw, hh) {
    var c = LZ.c, s = LZ.s, w = fx + fw;
    var tabs = [['overview', LZ.t('st.tab.overview'), LZ.I.home], ['year', LZ.t('st.tab.year'), LZ.I.calendar],
        ['health', LZ.t('st.tab.health'), LZ.I.health], ['lastfm', LZ.t('st.tab.sources'), LZ.I.cloud]];
    // the sources of the history (Last.fm, ListenBrainz, files): a problem of one of them, or work under way
    var srcError = SD.LFM.unseen() ? 'Last.fm: ' + SD.LFM.error : (SD.LB.unseen() ? 'ListenBrainz: ' + SD.LB.error : '');
    var srcBusy = SD.LFM.busy || SD.LB.busy || SD.Imp.busy;
    var x = fx + s(30) + Math.ceil(LZ.width(LZ.t('nav.statistics').toUpperCase(), LZ.F.label)) + s(18), y = fy + s(5), h = hh - s(10);
    // In a narrow panel (a small window, a large scale of Windows) the band is too short for all the words,
    // and its buttons would lie over each other. Then words are left out, an icon stays and the word is its
    // tip: first "Scan now", then the tabs, then the way back.
    var withYear = ST.tab === 'overview' || ST.tab === 'year', scanning = SD.scan.running, canScan = !scanning && fb.IsLibraryEnabled();
    var scanText = scanning ? LZ.t('st.scanPct', SD.scan.total ? Math.round(SD.scan.done * 100 / SD.scan.total) : 0) : LZ.t('st.scanNow');
    var yearText = function (level) { return (level >= 4 ? '' : LZ.t('st.range') + ' ') + ST.year; };
    var yearWide = function (level) { return withYear ? Math.ceil(LZ.width(yearText(level), LZ.F.body)) + s(34) + s(8) : 0; };
    var needs = function (level) {
        var n = x, k;
        for (k = 0; k < tabs.length; k++) n += (level >= 2 ? s(36) : Math.ceil(LZ.width(tabs[k][1], LZ.F.nav)) + s(42)) + (tabs[k][0] === 'lastfm' && (srcError || srcBusy) ? s(14) : 0) + s(4);
        n += s(8) + (scanning ? Math.ceil(LZ.width(scanText, LZ.F.body)) + s(16) : (canScan && level < 5 ? (level >= 1 ? s(36) : Math.ceil(LZ.width(scanText, LZ.F.nav)) + s(42)) : 0));
        return n + s(8) + yearWide(level) + (level >= 3 ? s(34) : Math.ceil(LZ.width(LZ.t('st.back'), LZ.F.body)) + s(40)) + s(10);
    };
    var bare = 0;
    while (bare < 5 && needs(bare) > w) bare++;         // (4: the year without the word before it; 5: no "Scan now" - Library health has it too)
    var yearW = yearWide(bare);
    for (var i = 0; i < tabs.length; i++) {
        var f = LZ.F.nav, tw = bare >= 2 ? s(36) : Math.ceil(LZ.width(tabs[i][1], f)) + s(42), on = ST.tab === tabs[i][0];
        var hov = ST.hit.hover === 'tab' + i;
        // the Last.fm tab says with a dot that it has something to tell: red for a problem, blue while it imports
        var dot = tabs[i][0] === 'lastfm' ? (srcError ? c.red : (srcBusy ? c.blue : 0)) : 0;
        if (dot) tw += s(14);
        if (on) LZ.rrect(gr, x, y, tw, h, s(7), c.panel, c.border);
        else if (hov) LZ.rrect(gr, x, y, tw, h, s(7), c.hover, null);
        LZ.icon(gr, tabs[i][2], 10, on ? c.strong : c.muted, x + s(8), y, s(20), h);
        if (bare < 2) LZ.text(gr, tabs[i][1], f, on ? c.strong : c.muted, x + s(30), y, tw - s(34) - (dot ? s(14) : 0), h, 0);
        // a problem is a full dot, an import that runs a ring: told by the shape, not by the colour alone
        if (dot && srcError) LZ.dot(gr, x + tw - s(15), y + h / 2, s(3.5), dot);
        else if (dot) gr.DrawEllipse(x + tw - s(15), y + h / 2, s(3.5), s(3.5), Math.max(1, s(1.5)), dot);
        ST.hit.add('tab' + i, x, y, tw, h, { click: (function (k) { return function () { ST.tab = k; ST.scroll = 0; window.Repaint(); }; })(tabs[i][0]),
            tip: dot && srcError ? srcError : (bare >= 2 ? tabs[i][1] : '') });
        x += tw + s(4);
    }
    // the library is read again from here (it used to be a button at the foot of Library health)
    x += s(8);
    var back = LZ.t('st.back'), bw = bare >= 3 ? s(34) : Math.ceil(LZ.width(back, LZ.F.body)) + s(40);
    var rightStart = w - s(10) - bw - yearW;
    if (scanning) {
        LZ.text(gr, scanText, LZ.F.body, c.muted, x + s(8), y, Math.max(0, rightStart - x - s(16)), h, 0);
    } else if (canScan && bare < 5) {
        var sl = scanText, sw = bare >= 1 ? s(36) : Math.ceil(LZ.width(sl, LZ.F.nav)) + s(42), shov = ST.hit.hover === 'rescan';
        var lastScan = SD.lib ? LZ.t('h.lastScan', LZ.dateLabel(SD.lib.ts)) : '';
        LZ.rrect(gr, x, y, sw, h, s(7), shov ? c.hover : c.raise, c.border);
        LZ.icon(gr, LZ.I.refresh, 10, shov ? c.green : c.muted, x + s(8), y, s(20), h);
        if (bare < 1) LZ.text(gr, sl, LZ.F.nav, c.strong, x + s(30), y, sw - s(34), h, 0);
        ST.hit.add('rescan', x, y, sw, h, { click: SD.startScan, tip: bare >= 1 ? sl + (lastScan ? ' \u2013 ' + lastScan : '') : lastScan });
    }
    // right: back + year
    var bx = w - s(10);
    bx -= bw;
    LZ.rrect(gr, bx, y, bw, h, s(7), ST.hit.hover === 'back' ? c.hover : c.raise, c.border);
    LZ.icon(gr, LZ.I.back, 10, c.strong, bx + s(8), y, s(18), h);
    if (bare < 3) LZ.text(gr, back, LZ.F.body, c.strong, bx + s(28), y, bw - s(32), h, 0);
    ST.hit.add('back', bx, y, bw, h, { click: function () { LZ.switchLayout(LZ.cfg.layoutMain); }, tip: bare >= 3 ? back : '' });
    if (withYear) {
        var label = yearText(bare);
        var yw = Math.ceil(LZ.width(label, LZ.F.body)) + s(34);
        bx -= yw + s(8);
        LZ.text(gr, label, LZ.F.body, ST.hit.hover === 'year' ? c.strong : c.text, bx, y, yw - s(18), h, 1);
        LZ.icon(gr, LZ.I.chevron, 8, c.muted, bx + yw - s(16), y, s(14), h);
        ST.hit.add('year', bx, y, yw, h, { click: ST.yearMenu });
    }
};

ST.yearMenu = function (x, y) {
    var years = SD.computeAll().years;
    var m = window.CreatePopupMenu();
    for (var i = 0; i < years.length; i++) m.AppendMenuItem(0, i + 1, String(years[i]));
    var cur = years.indexOf(ST.year);
    if (cur >= 0) m.CheckMenuRadioItem(1, years.length, cur + 1);
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id > 0 && id <= years.length) {
        ST.year = years[id - 1];
        window.Repaint();
    }
};

ST.banner = function (gr, x, y, w) {
    var c = LZ.c, s = LZ.s, msgs = [];
    // numbers kept from the last time are on screen already: the history is read behind them without a notice
    if (SD.loading && !SD.lite) msgs.push([LZ.t('st.loading'), -1, c.blue]);
    if (SD.scan.running) msgs.push([LZ.t('st.scanning', LZ.num(SD.scan.done), LZ.num(SD.scan.total)), SD.scan.total ? SD.scan.done / SD.scan.total : 0, c.blue]);
    if (SD.scan.error) msgs.push([SD.scan.error, -1, c.orange]);
    // what Last.fm has to say (an import under way, a refusal) is shown on the Last.fm tab; the tab carries a dot meanwhile
    var h = s(38);
    for (var i = 0; i < msgs.length; i++) {
        LZ.rrect(gr, x, y, w, h, s(8), c.panel, c.border);
        LZ.dot(gr, x + s(18), y + h / 2, s(3.5), msgs[i][2]);
        var pw = msgs[i][1] >= 0 ? s(160) : 0;
        LZ.text(gr, msgs[i][0], LZ.F.body, c.text, x + s(30), y, w - s(50) - pw, h, 0);
        if (pw) {
            LZ.rrect(gr, x + w - pw - s(16), y + h / 2 - s(3), pw, s(6), s(3), c.track, null);
            LZ.rrect(gr, x + w - pw - s(16), y + h / 2 - s(3), Math.max(s(3), pw * msgs[i][1]), s(6), s(3), msgs[i][2], null);
        }
        y += h + s(8);
    }
    return msgs.length * (h + s(8));
};

ST.empty = function (gr, x, y, w, title, text) {
    var c = LZ.c, s = LZ.s, h = s(150);
    LZ.card(gr, x, y, w, h);
    LZ.text(gr, title, LZ.F.title, c.strong, x + s(24), y + s(22), w - s(48), s(26), 0);
    LZ.para(gr, text, LZ.F.body, c.muted, x + s(24), y + s(56), Math.min(w - s(48), s(720)), s(70));
    return h;
};

// ---------------------------------------------------------------- overview

ST.paintOverview = function (gr, x, y, w) {
    var c = LZ.c, s = LZ.s, gap = s(12);
    if (SD.source === 'none') {
        if (SD.loading) return 0;
        return ST.empty(gr, x, y, w, LZ.t('st.noHistory.title'), LZ.t('st.noHistory.text'));
    }
    var m = SD.model(ST.year), all = SD.computeAll();
    var y0 = y;
    var prevYearCount = 0;
    if (all.yearCounts && all.yearCounts[ST.year - 1]) prevYearCount = all.yearCounts[ST.year - 1];
    y += ST.statStrip(gr, x, y, w, [
        { v: LZ.num(m.count), l: LZ.t(SD.source === 'lastfm' ? 'st.scrobblesIn' : 'st.playsIn', ST.year), prog: prevYearCount ? m.count / prevYearCount : undefined },
        { v: LZ.hours(m.secs), l: LZ.t('st.listeningTime') },
        { v: LZ.t(all.streak === 1 ? 'st.day' : 'st.days', all.streak), l: LZ.t('st.streak', all.bestStreak) },
        { v: LZ.num(m.newArtists), l: LZ.t('st.newArtists') }
    ]) + gap;

    // calendar
    var dayW = s(34), cell = Math.min(s(26), Math.floor((w - s(32) - dayW) / 53));
    var calH = s(38) + s(12) + s(18) + cell * 7 + s(44);
    var hh = ST.cardWithHeader(gr, x, y, w, calH, LZ.t('st.calendar'));
    // legend
    var lx = x + w - s(14), ly = y + (hh - s(11)) / 2;
    LZ.text(gr, LZ.t('st.more'), LZ.F.monoS, c.muted, lx - s(36), y, s(36), hh, 1);
    lx -= s(40);
    for (var l = 4; l >= 0; l--) {
        lx -= s(14);
        LZ.rrect(gr, lx, ly, s(11), s(11), s(2), c.heat[l], null);
    }
    LZ.text(gr, LZ.t('st.less'), LZ.F.monoS, c.muted, lx - s(44), y, s(40), hh, 1);
    var gx = x + s(16) + dayW, gy = y + hh + s(12) + s(18), cells = m.calendar.cells, lastMonth = -1;
    for (var d = 0; d < 7; d += 2) LZ.text(gr, LZ.weekday(d), LZ.F.monoS, c.muted, x + s(14), gy + d * cell, dayW, cell, 0);
    var g = Math.max(1, Math.round(cell * 0.16));
    for (var i = 0; i < cells.length; i++) {
        var ce = cells[i];
        if (ce.future) continue;
        var cx = gx + ce.w * cell, cy = gy + ce.d * cell;
        if (ce.d === 0 && ce.month !== lastMonth && ce.date <= 7) {
            LZ.text(gr, LZ.monthShort(ce.month), LZ.F.monoS, c.muted, cx, gy - s(18), s(40), s(16), 0);
            lastMonth = ce.month;
        }
        LZ.rrect(gr, cx, cy, cell - g, cell - g, s(2.5), c.heat[ce.level], null);
        if (ce.secs > 0) ST.addHit('cal' + i, cx, cy, cell, cell, { cell: ce, tip: ST.calTip });
    }
    var fy = gy + cell * 7 + s(10);
    var foot = LZ.t('st.mostActive') + ' ' + (m.topDay.key ? LZ.dateLabel(SD.keyTs(m.topDay.key)) + ', ' + LZ.hours(m.topDay.secs) : '-') +
        '     ' + LZ.t('st.daysWithMusic') + ' ' + m.days;
    LZ.text(gr, foot, LZ.F.small, c.muted, x + s(16), fy, w * 0.62, s(22), 0);
    var src = SD.source === 'lastfm' ? LZ.t('st.sourceLastfm', all.since ? new Date(all.since * 1000).getFullYear() : '-') : LZ.t('st.sourceLocal');
    LZ.text(gr, src, LZ.F.small, c.muted, x + w * 0.5, fy, w * 0.5 - s(16), s(22), 1);
    y += calH + gap;

    // bottom row
    var narrow = w < s(1050), colW = narrow ? (w - gap) / 2 : (w - gap * 2) / 3.3, rowH = s(268);
    var widths = narrow ? [colW, colW, w] : [colW * 1.3, colW, w - gap * 2 - Math.round(colW * 1.3) - Math.round(colW)];
    if (!narrow) {
        widths[0] = Math.round(widths[0]);
        widths[1] = Math.round(widths[1]);
    }
    var positions = [], px = x, py = y;
    for (var k = 0; k < 3; k++) {
        if (narrow && k === 2) {
            px = x;
            py += rowH + gap;
        }
        positions.push([px, py, widths[k]]);
        px += widths[k] + gap;
    }
    ST.whenCard(gr, positions[0][0], positions[0][1], positions[0][2], rowH, m);
    ST.discoveriesCard(gr, positions[1][0], positions[1][1], positions[1][2], rowH, m);
    ST.rankCard(gr, 'ovartists', positions[2][0], positions[2][1], positions[2][2], rowH, LZ.t('st.topArtistsOf', ST.year), m);
    y = py + rowH + gap;
    // the rest of the page: every year at a glance, the week, and this day in other years
    y += ST.fillRow(gr, x, y, w, [1.6, 1, 1.2], [
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t(SD.source === 'lastfm' ? 'st.scrobblesPerYear' : 'st.playsPerYear'));
            var years = all.years.slice().sort(function (p, q) { return p - q; }).slice(-22), vals = years.map(function (yy) { return all.yearCounts[yy] || 0; });
            ST.vbars(gr, cx + s(10), cy + hd + s(14), cw2 - s(24), ch - hd - s(28), vals, years.map(function (yy) { return "'" + String(yy).substr(2); }),
                vals.indexOf(Math.max.apply(null, vals)), years.indexOf(new Date().getFullYear()), true, 'yr');
        },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('st.byWeekday')), labels = [];
            for (var d2 = 0; d2 < 7; d2++) labels.push(LZ.weekday(d2));
            ST.vbars(gr, cx + s(10), cy + hd + s(14), cw2 - s(24), ch - hd - s(28), m.weekdays, labels, m.weekdays.indexOf(Math.max.apply(null, m.weekdays)), -1, true, 'wd');
        },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('st.onThisDay', LZ.dateLabel(utils.Now()).replace(/,?\s*\d{4}$/, ''))), rows = all.onThisDay, rh = s(40);
            if (!rows.length) LZ.para(gr, LZ.t('st.onThisDayNone'), LZ.F.body, c.muted, cx + s(16), cy + hd + s(14), cw2 - s(32), s(60));
            for (var r = 0; r < rows.length && (r + 1) * rh <= ch - hd - s(14); r++) {
                var ry = cy + hd + s(8) + r * rh, it = rows[r];
                LZ.text(gr, String(it.year), LZ.font(13, 700, 'mono'), r === 0 ? c.green : c.strong, cx + s(16), ry, s(56), rh, 0);
                LZ.text(gr, it.artist, LZ.F.body, c.strong, cx + s(76), ry + s(3), cw2 - s(170), s(18), 0);
                LZ.text(gr, LZ.tn('st.onThisDayRow', it.artistPlays), LZ.F.small, c.muted, cx + s(76), ry + s(20), cw2 - s(170), s(16), 0);
                LZ.text(gr, LZ.tn('st.plays', it.plays), LZ.F.mono, c.muted, cx + cw2 - s(96), ry, s(82), rh, 1);
            }
        }
    ]);
    return y - y0;
};

// A row of cards that takes what is left of the page (never less than a useful height).
// weights share out the width; each card is drawn by its function (x, y, w, h).
ST.fillRow = function (gr, x, y, w, weights, cards) {
    var s = LZ.s, gap = s(12), h = Math.max(s(250), ST.pageBottom - y), sum = 0, i;
    var n = w < s(900) ? 1 : cards.length;
    if (n === 1) {
        // narrow window: the cards go under each other
        for (i = 0; i < cards.length; i++) cards[i](x, y + i * (s(250) + gap), w, s(250));
        return cards.length * (s(250) + gap) - gap;
    }
    for (i = 0; i < n; i++) sum += weights[i];
    var cx = x, usable = w - gap * (n - 1);
    for (i = 0; i < n; i++) {
        var cw = i === n - 1 ? x + w - cx : Math.round(usable * weights[i] / sum);
        cards[i](cx, y, cw, h);
        cx += cw + gap;
    }
    return h;
};

// Artists of the year as a bar list that scrolls inside its card.
ST.rankCard = function (gr, key, x, y, w, h, label, m) {
    var hd = ST.cardWithHeader(gr, x, y, w, h, label);
    var rows = m.artistRank.map(function (r) { return [m.names[r[0]] || r[0], r[1]]; });
    ST.scrollList(gr, key, x, y, w, h, hd, rows);
};

// Tooltip of one calendar day - built only when the mouse is over it.
ST.calTip = function (r) {
    return LZ.dateLabel(SD.keyTs(r.cell.key)) + ' - ' + LZ.hours(r.cell.secs);
};

ST.whenCard = function (gr, x, y, w, h, m) {
    var c = LZ.c, s = LZ.s;
    var hh = ST.cardWithHeader(gr, x, y, w, h, LZ.t('st.when'));
    var gx = x + s(14) + s(34), gy = y + hh + s(14), gw = w - s(28) - s(34);
    var cw = gw / 24, chh = Math.min(s(22), (h - hh - s(80)) / 7), max = 0, d, hr;
    for (d = 0; d < 7; d++) for (hr = 0; hr < 24; hr++) max = Math.max(max, m.grid[d][hr]);
    for (d = 0; d < 7; d++) {
        LZ.text(gr, LZ.weekday(d), LZ.F.monoS, c.muted, x + s(14), gy + d * chh, s(34), chh, 0);
        for (hr = 0; hr < 24; hr++) {
            var v = m.grid[d][hr], lv = !v ? 0 : Math.min(4, 1 + Math.floor(3.999 * v / max));
            LZ.rrect(gr, gx + hr * cw, gy + d * chh, Math.max(1, cw - 2), chh - 2, s(2), c.heat[lv], null);
        }
    }
    var ly = gy + 7 * chh + s(2);
    var hl = [0, 6, 12, 18, 23];
    for (var i = 0; i < hl.length; i++) LZ.text(gr, LZ.pad2(hl[i]), LZ.F.monoS, c.muted, gx + hl[i] * cw - s(6), ly, cw + s(12), s(16), 2);
    if (m.peak) {
        var txt = LZ.t('st.peak') + ' ' + LZ.weekday(m.peak[0]) + ' ' + LZ.pad2(m.peak[1]) + ':00-' + LZ.pad2((m.peak[1] + 1) % 24) + ':00';
        LZ.text(gr, txt, LZ.F.small, c.strong, x + s(14), ly + s(22), w - s(28), s(20), 0);
    }
};

ST.discoveriesCard = function (gr, x, y, w, h, m) {
    var c = LZ.c, s = LZ.s;
    var hh = ST.cardWithHeader(gr, x, y, w, h, LZ.t('st.discoveries'));
    if (m.discoveryMonth >= 0) LZ.chip(gr, LZ.monthShort(m.discoveryMonth), x + w - s(14) - LZ.chipWidth(LZ.monthShort(m.discoveryMonth)), y + (hh - s(18)) / 2, 'g', LZ.F.monoS, true);
    var ry = y + hh + s(8);
    if (!m.discoveries.length) {
        LZ.para(gr, LZ.t('st.noDiscoveries'), LZ.F.body, c.muted, x + s(16), ry + s(6), w - s(32), s(60));
        return;
    }
    for (var i = 0; i < m.discoveries.length; i++) {
        var it = m.discoveries[i], rh = s(48);
        var hd = ST.handleFor('artist', it.name);
        var img = hd ? LZ.Art.get(hd, 40) : null;
        if (img === undefined) LZ.noArt(gr, x + s(16), ry + s(6), s(36), s(36));
        else LZ.cover(gr, img, x + s(16), ry + s(6), s(36), s(36));
        var cnt = LZ.num(it.count), bw = LZ.chipWidth(cnt);
        LZ.text(gr, it.name, LZ.F.body, c.strong, x + s(62), ry + s(6), w - s(84) - bw, s(18), 0);
        LZ.text(gr, LZ.t('st.firstPlay', LZ.dateLabel(it.first)), LZ.F.small, c.muted, x + s(62), ry + s(24), w - s(84) - bw, s(16), 0);
        LZ.chip(gr, cnt, x + w - s(14) - bw, ry + (rh - s(18)) / 2, 'g', LZ.F.monoS, true);
        ry += rh;
    }
};

// How long ago, for what is fresh ("7 min ago"); '' after a day and a half, when the date says it all.
ST.ago = function (ts) {
    var d = utils.Now() - ts;
    if (d < 90) return LZ.t('time.now');
    if (d < 5400) return LZ.t('time.min', Math.round(d / 60));
    if (d < 129600) return LZ.t('time.hours', Math.round(d / 3600));
    return '';
};
// "Dec 24, 2026 - 7 min ago" (with a middle dot), later the date alone
ST.when = function (ts) {
    var ago = ST.ago(ts);
    return LZ.dateLabel(ts) + (ago ? '  \u00B7  ' + ago : '');
};

// ---------------------------------------------------------------- year in review

ST.paintYear = function (gr, x, y, w) {
    var c = LZ.c, s = LZ.s, gap = s(12), y0 = y;
    if (SD.source === 'none') return SD.loading ? 0 : ST.empty(gr, x, y, w, LZ.t('st.noHistory.title'), LZ.t('st.noHistory.text'));
    var m = SD.model(ST.year);
    var now = new Date();

    // hero
    var hh = s(150);
    LZ.card(gr, x, y, w, hh);
    // gradient Start/End are relative to the rectangle
    gr.FillRectangle(x + 1, y + 1, Math.round(w * 0.5), hh - 2,
        JSON.stringify({ Start: [0, 0], End: [Math.round(w * 0.5), 0], Stops: [[0, LZ.mix(c.panel, c.green, 0.13)], [1, c.panel]] }));
    LZ.text(gr, LZ.t('st.yourYear', ST.year), LZ.font(34, 600), c.strong, x + s(26), y + s(20), w - s(300), s(46), 0);
    var range = ST.year === now.getFullYear() ? LZ.t('st.rangeTo', LZ.dateLabel(utils.Now()), LZ.dayLabel(1, 0)) : String(ST.year);
    var sub = range + '   /   ' + [LZ.tn('st.sub.plays', m.count), LZ.tn('st.sub.artists', m.artistCount), LZ.tn('st.sub.tracks', m.trackCount)].join(' / ');
    LZ.text(gr, sub, LZ.F.nav, c.muted, x + s(26), y + s(66), w - s(320), s(22), 0);
    ST.button(gr, 'copy', LZ.t('st.copySummary'), LZ.I.copy, x + s(26), y + s(100), true, function () {
        utils.SetClipboardText(ST.summary(m));
        utils.ShowPopupMessage(LZ.t('st.copied'), 'lizard');
    });
    var rx = x + w - s(26), hours = LZ.num(Math.round(m.secs / 3600));
    gr.DrawLine(rx - s(250) + 0.5, y + s(24), rx - s(250) + 0.5, y + hh - s(24), 1, c.border);
    LZ.text(gr, hours, LZ.font(52, 500, 'mono'), c.green, rx - s(230), y + s(22), s(230), s(64), 1);
    LZ.text(gr, LZ.t('st.hoursOfMusic').toUpperCase(), LZ.F.label, c.muted, rx - s(230), y + s(88), s(230), s(18), 1);
    if (m.prevSecs > 0) {
        var pct = Math.round(100 * (m.secs - m.prevSecs) / m.prevSecs);
        LZ.text(gr, LZ.t('st.vsYear', (pct >= 0 ? '+' : '') + pct + '%', ST.year - 1), LZ.F.body, pct >= 0 ? c.greenTx : c.red, rx - s(230), y + s(108), s(230), s(20), 1);
    }
    y += hh + gap;

    // artist of the year + top albums
    var rowH = s(222), aw = Math.min(s(340), Math.round(w * 0.28));
    var hdr = ST.cardWithHeader(gr, x, y, aw, rowH, LZ.t('st.artistOfYear'));
    var top = m.topArtists[0];
    if (top) {
        var name = m.names[top[0]] || top[0];
        var hd = ST.handleFor('artist', name);
        var img = hd ? LZ.Art.get(hd, 120) : null, cs = s(116);
        if (img === undefined) LZ.noArt(gr, x + s(16), y + hdr + s(16), cs, cs);
        else LZ.cover(gr, img, x + s(16), y + hdr + s(16), cs, cs);
        var tx = x + s(16) + cs + s(14), tw = aw - cs - s(46);
        LZ.para(gr, name, LZ.font(19, 500), c.strong, tx, y + hdr + s(18), tw, s(52));
        LZ.text(gr, LZ.tn('st.plays', top[1]), LZ.F.mono, c.muted, tx, y + hdr + s(74), tw, s(18), 0);
    }
    var bx = x + aw + gap, bw = w - aw - gap;
    hdr = ST.cardWithHeader(gr, bx, y, bw, rowH, LZ.t('st.topAlbums'));
    var n = Math.min(5, m.topAlbums.length), slot = (bw - s(32)) / 5, cov = Math.min(s(118), slot - s(14));
    for (var i = 0; i < n; i++) {
        var al = m.topAlbums[i], nm = m.names[al[0]] || [al[0], ''];
        var ax = bx + s(16) + i * slot, ay = y + hdr + s(14);
        var ah = ST.handleFor('album', nm[0], nm[1]);
        var aimg = ah ? LZ.Art.get(ah, 120) : null;
        if (aimg === undefined) LZ.noArt(gr, ax, ay, cov, cov);
        else LZ.cover(gr, aimg, ax, ay, cov, cov);
        LZ.chip(gr, '#' + (i + 1), ax + s(6), ay + s(6), i === 0 ? 'g' : 'n', LZ.F.monoS);
        LZ.text(gr, nm[0], LZ.F.small, c.strong, ax, ay + cov + s(6), slot - s(10), s(17), 0);
        LZ.text(gr, nm[1], LZ.F.small, c.muted, ax, ay + cov + s(22), slot - s(10), s(16), 0);
        LZ.text(gr, LZ.tn('st.plays', al[1]), LZ.F.monoS, c.muted, ax, ay + cov + s(37), slot - s(10), s(15), 0);
    }
    y += rowH + gap;

    // top tracks / months / facts
    var r2 = s(280), cw3 = (w - gap * 2) / 3;
    hdr = ST.cardWithHeader(gr, x, y, cw3, r2, LZ.t('st.topTracks'));
    var tmax = m.topTracks.length ? m.topTracks[0][1] : 1;
    for (i = 0; i < m.topTracks.length; i++) {
        var tr = m.topTracks[i], tn = m.names[tr[0]] || [tr[0], ''], ty = y + hdr + s(10) + i * s(44);
        LZ.text(gr, LZ.pad2(i + 1), LZ.F.mono, i === 0 ? c.green : c.muted, x + s(14), ty, s(24), s(36), 0);
        LZ.text(gr, tn[0], LZ.F.body, c.strong, x + s(42), ty + s(2), cw3 - s(150), s(18), 0);
        LZ.text(gr, tn[1], LZ.F.small, c.muted, x + s(42), ty + s(19), cw3 - s(150), s(16), 0);
        var barX = x + cw3 - s(104);
        LZ.rrect(gr, barX, ty + s(16), s(60), s(4), s(2), c.track, null);
        LZ.rrect(gr, barX, ty + s(16), Math.max(s(3), s(60) * tr[1] / tmax), s(4), s(2), i === 0 ? c.green : c.blue, null);
        LZ.text(gr, LZ.num(tr[1]), LZ.F.mono, c.muted, x + cw3 - s(64), ty, s(52), s(36), 1);
    }
    var mx = x + cw3 + gap;
    hdr = ST.cardWithHeader(gr, mx, y, cw3, r2, LZ.t(SD.source === 'lastfm' ? 'st.scrobblesPerMonth' : 'st.playsPerMonth'));
    var labels = [];
    for (i = 0; i < 12; i++) labels.push(LZ.monthShort(i).charAt(0).toUpperCase());
    var best = m.months.indexOf(Math.max.apply(null, m.months));
    var part = ST.year === now.getFullYear() ? now.getMonth() : -1;
    ST.vbars(gr, mx + s(10), y + hdr + s(14), cw3 - s(24), r2 - hdr - s(28), m.months, labels, best, part, true);
    var fx = mx + cw3 + gap;
    hdr = ST.cardWithHeader(gr, fx, y, cw3, r2, LZ.t('st.didYouKnow'));
    var facts = ST.facts(m);
    var fw = (cw3 - s(42)) / 2, fh = (r2 - hdr - s(42)) / 3;
    for (i = 0; i < facts.length; i++) {
        var fxx = fx + s(14) + (i % 2) * (fw + s(14)), fyy = y + hdr + s(14) + Math.floor(i / 2) * (fh + s(7));
        LZ.rrect(gr, fxx, fyy, fw, fh, s(8), c.inset, c.borderSoft);
        LZ.text(gr, facts[i][0], LZ.font(17, 700, 'mono'), c.strong, fxx + s(12), fyy + s(6), fw - s(20), s(24), 0);
        LZ.text(gr, facts[i][1].toUpperCase(), LZ.F.label, c.muted, fxx + s(12), fyy + s(30), fw - s(20), s(16), 0);
        LZ.text(gr, facts[i][2], LZ.F.small, c.muted, fxx + s(12), fyy + s(45), fw - s(20), s(16), 0);
    }
    y += r2 + gap;
    // the rest of the page: the artists of the year, the hours of the day, the biggest days
    y += ST.fillRow(gr, x, y, w, [1, 1, 1], [
        function (cx, cy, cw2, ch) { ST.rankCard(gr, 'yrartists', cx, cy, cw2, ch, LZ.t('st.topArtistsOf', ST.year), m); },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('st.byHour')), lab = [];
            for (var hq = 0; hq < 24; hq++) lab.push(hq % 3 === 0 ? LZ.pad2(hq) : '');
            ST.vbars(gr, cx + s(10), cy + hd + s(14), cw2 - s(24), ch - hd - s(28), m.hours, lab, m.hours.indexOf(Math.max.apply(null, m.hours)), -1, true, 'hr');
        },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('st.bestDays')), rh = s(30), top = m.bestDays.length ? m.bestDays[0][1] : 1;
            for (var b = 0; b < m.bestDays.length && (b + 1) * rh <= ch - hd - s(16); b++) {
                var by2 = cy + hd + s(8) + b * rh, day = m.bestDays[b], bw4 = cw2 - s(280);
                LZ.text(gr, LZ.pad2(b + 1), LZ.F.mono, b === 0 ? c.green : c.muted, cx + s(16), by2, s(26), rh, 0);
                LZ.text(gr, LZ.dateLabel(SD.keyTs(day[0])), LZ.F.body, c.strong, cx + s(46), by2, s(130), rh, 0);
                if (bw4 > s(30)) {
                    LZ.rrect(gr, cx + s(184), by2 + rh / 2 - s(3), bw4, s(6), s(3), c.track, null);
                    LZ.rrect(gr, cx + s(184), by2 + rh / 2 - s(3), Math.max(s(3), Math.round(bw4 * day[1] / top)), s(6), s(3), b === 0 ? c.green : c.blue, null);
                }
                LZ.text(gr, LZ.hours(day[1]), LZ.F.mono, c.muted, cx + cw2 - s(92), by2, s(78), rh, 1);
            }
        }
    ]);
    return y - y0;
};

ST.facts = function (m) {
    var lib = SD.lib;
    var fav = m.favHour >= 0 ? LZ.pad2(m.favHour) + ':00' : '-';
    return [
        [m.longest.secs ? LZ.hours(m.longest.secs) : '-', LZ.t('fact.longest'), m.longest.ts ? LZ.dateLabel(m.longest.ts) : ''],
        [fav, LZ.t('fact.favHour'), m.peak ? LZ.t('fact.peakDay', LZ.weekday(m.peak[0])) : ''],
        [LZ.num(m.days), LZ.t('fact.days'), LZ.t('fact.ofYear')],
        [lib ? Math.round(100 * lib.lossless / Math.max(1, lib.tracks)) + '%' : '-', LZ.t('fact.lossless'), LZ.t('fact.inLibrary')],
        [LZ.num(m.newAlbums), LZ.t('fact.newAlbums'), LZ.tn('fact.albumsPlayed', m.albumsPlayed)],
        [LZ.num(m.newArtists), LZ.t('fact.newArtists'), LZ.tn('fact.artistsPlayed', m.artistCount)]
    ];
};

ST.summary = function (m) {
    var out = [LZ.t('st.yourYear', ST.year), ''];
    out.push(LZ.t('st.hoursOfMusic') + ': ' + LZ.num(Math.round(m.secs / 3600)));
    out.push(LZ.t(SD.source === 'lastfm' ? 'st.scrobblesIn' : 'st.playsIn', ST.year) + ': ' + LZ.num(m.count));
    out.push('');
    out.push(LZ.t('st.topArtists') + ':');
    for (var i = 0; i < m.topArtists.length; i++) out.push('  ' + (i + 1) + '. ' + (m.names[m.topArtists[i][0]] || m.topArtists[i][0]) + ' (' + m.topArtists[i][1] + ')');
    out.push(LZ.t('st.topAlbums') + ':');
    for (i = 0; i < m.topAlbums.length; i++) {
        var a = m.names[m.topAlbums[i][0]] || [m.topAlbums[i][0], ''];
        out.push('  ' + (i + 1) + '. ' + a[1] + ' - ' + a[0] + ' (' + m.topAlbums[i][1] + ')');
    }
    out.push(LZ.t('st.topTracks') + ':');
    for (i = 0; i < m.topTracks.length; i++) {
        var t = m.names[m.topTracks[i][0]] || [m.topTracks[i][0], ''];
        out.push('  ' + (i + 1) + '. ' + t[1] + ' - ' + t[0] + ' (' + m.topTracks[i][1] + ')');
    }
    out.push('');
    out.push('lizard for foobar2000 ' + LZ.VERSION);
    return out.join('\r\n');
};

// ---------------------------------------------------------------- library health

// Albums and artists are counted in two places: by the library browser (an album is a folder, an artist the
// artist of an album - what its views list and the sidebar shows) and by the scan of the statistics (by the
// tags of the tracks). One name must not show two numbers: when the browser has counted this library, its
// numbers are the ones shown here too; the scan's own are used only until then. (The sidebar chooses the
// same way - NAV.loadLibCache.)
ST.counts = undefined;
ST.sameCounts = function (lib) {
    if (ST.counts === undefined) ST.counts = LZ.fits(LZ.readJSON(LZ.dataDir + 'libcounts.json', null), { tracks: 'n', albums: 'n', artists: 'n' }) ? LZ.readJSON(LZ.dataDir + 'libcounts.json', null) : null;
    var cnt = ST.counts;
    return cnt && Math.abs(cnt.tracks - lib.tracks) <= Math.max(50, Math.max(cnt.tracks, lib.tracks) * 0.02) ? cnt : null;
};
ST.paintHealth = function (gr, x, y, w) {
    var c = LZ.c, s = LZ.s, gap = s(12), y0 = y, lib = SD.lib, i;
    if (!lib) {
        var eh = ST.empty(gr, x, y, w, LZ.t('st.noScan.title'), LZ.t('st.noScan.text'));
        if (!SD.scan.running) ST.button(gr, 'scan', LZ.t('st.scanNow'), LZ.I.refresh, x + s(24), y + eh - s(48), true, SD.startScan);
        return eh;
    }
    var same = ST.sameCounts(lib);
    y += ST.statStrip(gr, x, y, w, [
        { v: LZ.num(lib.tracks), l: LZ.t('h.tracks', Math.round(100 * lib.lossless / Math.max(1, lib.tracks))), prog: lib.lossless / Math.max(1, lib.tracks) },
        { v: LZ.num(same ? same.albums : lib.albums), l: LZ.t('h.albums') },
        { v: LZ.num(same ? same.artists : lib.artists), l: LZ.t('h.artists') },
        { v: LZ.num(Math.round(lib.seconds / 86400)) + ' ' + LZ.t(Math.round(lib.seconds / 86400) === 1 ? 'h.dayShort' : 'h.daysShort'), l: LZ.t('h.duration') },
        { v: utils.FormatFileSize(lib.size), l: LZ.t('h.size') }
    ]) + gap;

    var rowH = s(292), cw = (w - gap * 2) / 3, hdr;
    // formats
    hdr = ST.cardWithHeader(gr, x, y, cw, rowH, LZ.t('h.formats'));
    ST.scrollList(gr, 'formats', x, y, cw, rowH, hdr, lib.codecs, LZ.c.series);
    // resolution
    var rx = x + cw + gap;
    hdr = ST.cardWithHeader(gr, rx, y, cw, rowH, LZ.t('h.resolution'));
    var rates = lib.rates.map(function (r) { return [r[0] === '?' ? '?' : r[0] + ' kHz', r[1]]; });
    var used = ST.hbars(gr, rx + s(16), y + hdr + s(10), cw - s(32), rates.slice(0, 5), null, [c.blue]);
    var bits = lib.bits.map(function (b) { return [b[0] + ' bit', b[1]]; });
    LZ.text(gr, LZ.t('h.bitDepth').toUpperCase(), LZ.F.label, c.muted, rx + s(16), y + hdr + s(14) + used, cw, s(20), 0);
    ST.hbars(gr, rx + s(16), y + hdr + s(36) + used, cw - s(32), bits.slice(0, 3), null, [c.purple]);
    // tag health
    var tx = rx + cw + gap;
    hdr = ST.cardWithHeader(gr, tx, y, cw, rowH, LZ.t('h.tags'));
    var issues = [
        ['genre', lib.missing.genre, 'genre MISSING'],
        ['date', lib.missing.date, 'date MISSING'],
        ['album', lib.missing.album || 0, 'album MISSING'],
        ['trackno', lib.missing.trackno, 'tracknumber MISSING'],
        ['rg', lib.missing.rg, 'replaygain_track_gain MISSING'],
        ['dupes', lib.dupes, null]
    ];
    var iy = y + hdr + s(8);
    for (i = 0; i < issues.length; i++) {
        var is = issues[i], ok = is[1] === 0;
        LZ.dot(gr, tx + s(20), iy + s(19), s(3.5), ok ? c.green : (is[0] === 'rg' || is[0] === 'dupes' ? c.orange : c.red));
        LZ.text(gr, LZ.t('h.issue.' + is[0]), LZ.F.body, c.strong, tx + s(32), iy, cw - s(170), s(38), 0);
        var cnt = LZ.num(is[1]), chipW = LZ.chipWidth(cnt);
        var btnX = tx + cw - s(16);
        if (is[2] && !ok) {
            var label = LZ.t('h.show'), bw2 = Math.ceil(LZ.width(label, LZ.F.small)) + s(18);
            btnX -= bw2;
            var hov = ST.hit.hover === 'iss' + i;
            LZ.rrect(gr, btnX, iy + s(8), bw2, s(22), s(6), hov ? c.hover : c.raise, c.border);
            LZ.text(gr, label, LZ.F.small, c.strong, btnX, iy + s(8), bw2, s(22), 2);
            ST.addHit('iss' + i, btnX, iy + s(8), bw2, s(22), {
                click: (function (q, k) { return function () { LZ.browse('custom', q, LZ.t('h.issue.' + k)); }; })(is[2], is[0])
            });
            btnX -= s(8);
        }
        LZ.chip(gr, cnt, btnX - chipW, iy + s(10), ok ? 'g' : 'n', LZ.F.monoS, true);
        iy += s(38);
    }
    y += rowH + gap;

    // genres / growth / decades
    var r2 = s(300);
    hdr = ST.cardWithHeader(gr, x, y, cw, r2, LZ.t('h.genres'));
    ST.scrollList(gr, 'genres', x, y, cw, r2, hdr, lib.genres, null, s(26));
    hdr = ST.cardWithHeader(gr, rx, y, cw, r2, LZ.t('h.growth'));
    if (lib.added && lib.added.length) {
        var vals = lib.added.map(function (a) { return a[1]; });
        var labs = lib.added.map(function (a, k) { return k % 3 === 0 ? a[0].substr(2, 2) + '/' + a[0].substr(5, 2) : ''; });
        ST.vbars(gr, rx + s(10), y + hdr + s(14), cw - s(24), r2 - hdr - s(28), vals, labs, -1, -1, true, 'add');
    } else {
        LZ.para(gr, LZ.t('h.noAdded'), LZ.F.body, c.muted, rx + s(16), y + hdr + s(14), cw - s(32), s(80));
    }
    hdr = ST.cardWithHeader(gr, tx, y, cw, r2, LZ.t('h.decades'));
    var dec = lib.decades.slice(-8);
    ST.vbars(gr, tx + s(10), y + hdr + s(14), cw - s(24), r2 - hdr - s(28), dec.map(function (d) { return d[1]; }),
        dec.map(function (d) { return "'" + d[0].substr(2); }), -1, -1, true, 'dec');       // (each chart of a page names its bars its own way)
    y += r2 + gap;

    // the rest of the page: release types, artists with the most tracks, how long the tracks are
    y += ST.fillRow(gr, x, y, w, [1, 1, 1], [
        function (cx, cy, cw2, ch) {
            var names = LZ.dict(), t;
            for (t = 0; t < LZ.Release.TYPES.length; t++) names[LZ.Release.TYPES[t][0]] = LZ.Release.TYPES[t][1];
            var rows = (lib.types || []).map(function (r) { return [names[r[0]] || r[0], r[1]]; });
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('h.types'));
            ST.scrollList(gr, 'types', cx, cy, cw2, ch, hd, rows, c.series);
        },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('h.topArtists'));
            ST.scrollList(gr, 'libartists', cx, cy, cw2, ch, hd, lib.topArtists || []);
        },
        function (cx, cy, cw2, ch) {
            var hd = ST.cardWithHeader(gr, cx, cy, cw2, ch, LZ.t('h.lengths')), steps = SD.LENGTH_STEPS, labels = ['<' + steps[0]], k;
            for (k = 1; k < steps.length; k++) labels.push(steps[k - 1] + '\u2013' + steps[k]);
            labels.push(steps[steps.length - 1] + '+');
            var vals = lib.lengths || [], foot = lib.longest && lib.longest.secs ? s(26) : 0;
            ST.vbars(gr, cx + s(10), cy + hd + s(14), cw2 - s(24), ch - hd - s(28) - foot, vals, labels, vals.indexOf(Math.max.apply(null, vals)), -1, true, 'len');
            if (foot) LZ.text(gr, LZ.t('h.longest', LZ.hours(lib.longest.secs), lib.longest.artist + ' \u2013 ' + lib.longest.title), LZ.F.small, c.muted,
                cx + s(16), cy + ch - s(30), cw2 - s(32), s(22), 0);
        }
    ]);
    return y - y0;
};

// ---------------------------------------------------------------- Last.fm tab

ST.paintLastfm = function (gr, x, y, w) {
    var c = LZ.c, s = LZ.s, gap = s(12), y0 = y;
    // Two cards in a row, as wide as the window lets them be and all of one height:
    // Last.fm beside ListenBrainz, the file import beside what is kept. A narrow window stacks them.
    var two = w >= s(860), colW = two ? Math.floor((w - gap) / 2) : w, xr = two ? x + colW + gap : x;
    var H = Math.max(s(270), s(38) + s(12) + ST.paraH(LZ.t('imp.text'), colW - s(36)) + s(8) + s(56) + s(44) + s(34));
    var place = function (n) { return two ? [n % 2 ? xr : x, y0 + Math.floor(n / 2) * (H + gap)] : [x, y0 + n * (H + gap)]; };
    var cards = [ST.lfmCard, ST.lbCard, ST.fileCard, ST.histCard];
    for (var i = 0; i < cards.length; i++) {
        var p = place(i);
        cards[i](gr, p[0], p[1], colW, H);
    }
    y = y0 + (two ? 2 : 4) * (H + gap);
    var noteH = ST.paraH(LZ.t('lastfm.note'), w - s(32)) + s(24);
    LZ.rrect(gr, x, y, w, noteH, s(8), c.inset, c.borderSoft);
    LZ.para(gr, LZ.t('lastfm.note'), LZ.F.small, c.muted, x + s(16), y + s(12), w - s(32), noteH - s(20));
    y += noteH + gap;
    // what a source has to tell (a refusal, a failed connection) stands at the very bottom,
    // until it was read: "Got it" takes the red dot off the tab
    y += ST.message(gr, 'lfm', SD.LFM, 'Last.fm', x, y, w);
    y += ST.message(gr, 'lb', SD.LB, 'ListenBrainz', x, y, w);
    return y - y0;
};

// One message of a source at the foot of the page. Returns the height it took (with the gap below).
ST.message = function (gr, id, src, name, x, y, w) {
    if (!src.error) return 0;
    var c = LZ.c, s = LZ.s, unseen = src.unseen(), pro = id === 'lfm' && src.errorCode === 33, tw = w - s(48);
    var textH = pro ? ST.paraH(LZ.t('lastfm.proText'), tw) : 0, buttons = pro || unseen;
    var h = s(46) + (pro ? textH + s(4) : 0) + (buttons ? s(46) : 0);
    LZ.rrect(gr, x, y, w, h, s(8), c.panel, unseen ? LZ.mix(c.border, c.red, 0.45) : c.border);
    LZ.dot(gr, x + s(18), y + s(23), s(3.5), unseen ? c.red : c.faint);
    LZ.text(gr, name + ': ' + src.error, LZ.F.strong, c.strong, x + s(30), y, w - s(46), s(46), 0);
    if (pro) LZ.para(gr, LZ.t('lastfm.proText'), LZ.F.small, c.muted, x + s(30), y + s(42), tw, textH);
    var by = y + h - s(44), row = [];
    if (unseen) {
        row.push([id + 'Ack', LZ.t('src.ack'), LZ.I.check, true, function () {
            src.ack();
            window.Repaint();
        }, LZ.t('src.ackTip')]);
    }
    if (pro) row.push(['lfmPro', LZ.t('lastfm.proLink'), LZ.I.link, false, function () { utils.Run('https://www.last.fm/pro'); }]);
    ST.buttonRow(gr, x + s(30), by, w - s(48), row);
    return h + s(12);
};

// Height a wrapping text of the small font needs in this width (an estimate with a line to spare).
ST.paraH = function (text, w) {
    return (Math.ceil(LZ.width(text, LZ.F.small) / Math.max(LZ.s(120), w)) + 1) * LZ.s(17);
};

// Label / value rows of a card; returns the y below them.
ST.rows = function (gr, rows, x, y, w, smallFrom) {
    var c = LZ.c, s = LZ.s;
    for (var i = 0; i < rows.length; i++) {
        LZ.text(gr, rows[i][0], LZ.F.body, c.muted, x + s(18), y, s(200), s(26), 0);
        LZ.text(gr, rows[i][1], smallFrom !== undefined && i >= smallFrom ? LZ.F.small : LZ.F.mono, c.strong, x + s(220), y, w - s(240), s(26), 0);
        y += s(28);
    }
    return y;
};

// One line at the foot of a card that says what is going on (kind: 'b' busy, 'r' problem, '' plain).
ST.statusLine = function (gr, text, kind, x, y, w) {
    var c = LZ.c, s = LZ.s;
    if (!text) return;
    if (kind) LZ.dot(gr, x + s(22), y + s(11), s(3.5), kind === 'r' ? c.red : c.blue);
    LZ.text(gr, text, LZ.F.small, kind === 'r' ? c.strong : c.muted, x + (kind ? s(34) : s(18)), y, w - s(52), s(22), 0);
};

ST.lfmCard = function (gr, x, y, cw, h1) {
    var c = LZ.c, s = LZ.s, cfg = LZ.cfg.lastfm, L = SD.LFM, job = L.state.job;
    var hdr = ST.cardWithHeader(gr, x, y, cw, h1, 'Last.fm', c.red);
    var ry = ST.rows(gr, [
        [LZ.t('lastfm.user'), cfg.user || LZ.t('lastfm.notSet')],
        [LZ.t('lastfm.apiKey'), cfg.apiKey ? cfg.apiKey.substr(0, 4) + '\u2026' + cfg.apiKey.substr(-4) : LZ.t('lastfm.notSet')],
        [LZ.t('lastfm.autoSyncLabel'), cfg.autoSync ? LZ.t('yes') : LZ.t('no')]
    ], x, y + hdr + s(14), cw);
    var bx = x + s(18), by = ry + s(12);
    ST.buttonRow(gr, bx, by, cw - s(36), [
        ['lfmUser', LZ.t('lastfm.setUser'), LZ.I.artist, false, function () { ST.setting(40); }],
        ['lfmKey', LZ.t('lastfm.setKey'), LZ.I.settings, false, function () { ST.setting(41); }],
        ['lfmGetKey', LZ.t('lastfm.getKey'), LZ.I.link, false, function () { utils.Run('https://www.last.fm/api/account/create'); }]
    ]);
    by += s(44);
    ST.buttonRow(gr, bx, by, cw - s(36), [
        ['lfmSync2', LZ.t('lastfm.syncNow'), LZ.I.refresh, true, function () { SD.LFM.start(false); }],
        ['lfmFull', LZ.t('lastfm.fullImport'), LZ.I.cloud, false, function () {
            if (utils.MessageBox(LZ.t('lastfm.fullConfirm'), 'Last.fm', 4 + 32) === 6) SD.LFM.start(true);
        }]
    ]);
    // an import that is under way: where it stands, and how far
    if (L.busy && job) {
        var pw = s(140), part = job.pages ? (job.page - 1) / job.pages : 0;
        ST.statusLine(gr, LZ.t('st.importing', job.page, job.pages || '?', LZ.num(job.got)), 'b', x, by + s(40), cw - pw - s(10));
        LZ.rrect(gr, x + cw - pw - s(18), by + s(48), pw, s(6), s(3), c.track, null);
        LZ.rrect(gr, x + cw - pw - s(18), by + s(48), Math.max(s(3), pw * part), s(6), s(3), c.blue, null);
    }
};

// A listening history from a file: no key, no account - an export put into the import folder.
ST.impSeen = { at: 0, n: 0 };
ST.fileCard = function (gr, x, y, cw, h) {
    var c = LZ.c, s = LZ.s, I = SD.Imp, textH = ST.paraH(LZ.t('imp.text'), cw - s(36));
    var now = new Date().getTime();
    if (now - ST.impSeen.at > 2000 || now < ST.impSeen.at) ST.impSeen = { at: now, n: I.files().length };
    var hdr = ST.cardWithHeader(gr, x, y, cw, h, LZ.t('imp.title'), c.green);
    var ty = y + hdr + s(12);
    LZ.para(gr, LZ.t('imp.text'), LZ.F.small, c.muted, x + s(18), ty, cw - s(36), textH);
    var ry = ST.rows(gr, [
        [LZ.t('imp.folder'), I.dir],
        [LZ.t('imp.waiting'), String(ST.impSeen.n)]
    ], x, ty + textH + s(8), cw, 0);
    var by = ry + s(6);
    ST.buttonRow(gr, x + s(18), by, cw - s(36), [
        ['impRun', LZ.t('imp.run'), LZ.I.refresh, true, function () {
            ST.impSeen.at = 0;
            SD.Imp.start();
        }],
        ['impFolder', LZ.t('imp.open'), LZ.I.link, false, function () {
            utils.CreateFolder(SD.Imp.dir);
            utils.Run(SD.Imp.dir);
        }]
    ]);
    ST.statusLine(gr, I.error || I.msg, I.busy ? 'b' : (I.error ? 'r' : ''), x, by + s(40), cw);
};

ST.lbCard = function (gr, x, y, cw, h) {
    var c = LZ.c, s = LZ.s, B = SD.LB, st = B.state || {}, cfg = LZ.cfg.listenbrainz;
    var hdr = ST.cardWithHeader(gr, x, y, cw, h, 'ListenBrainz', c.orange);
    var ry = ST.rows(gr, [
        [LZ.t('lastfm.user'), cfg.user || LZ.t('lastfm.notSet')],
        [LZ.t('lastfm.autoSyncLabel'), cfg.autoSync ? LZ.t('yes') : LZ.t('no')],
        [LZ.t('lastfm.lastSync'), st.lastSync ? ST.when(st.lastSync) : '-']
    ], x, y + hdr + s(14), cw);
    var bx = x + s(18), by = ry + s(12);
    ST.buttonRow(gr, bx, by, cw - s(36), [
        ['lbUser', LZ.t('lastfm.setUser'), LZ.I.artist, false, function () { ST.lbUser(); }],
        ['lbAuto', LZ.t('lb.auto'), LZ.I.settings, false, function () {
            LZ.cfg.listenbrainz.autoSync = !LZ.cfg.listenbrainz.autoSync;
            LZ.saveCfg();
            window.Repaint();
        }]
    ]);
    by += s(44);
    ST.buttonRow(gr, bx, by, cw - s(36), [
        ['lbSync', LZ.t('lastfm.syncNow'), LZ.I.refresh, true, function () { SD.LB.start(false); }],
        ['lbFull', LZ.t('lastfm.fullImport'), LZ.I.cloud, false, function () {
            if (utils.MessageBox(LZ.t('lb.fullConfirm'), 'ListenBrainz', 4 + 32) === 6) SD.LB.start(true);
        }]
    ]);
    var line = '', kind = '';
    if (B.busy && st.job) {
        line = LZ.t('lb.importing', st.job.page, LZ.num(st.job.got));
        kind = 'b';
    } else if (st.lastSync && !B.error) {
        line = LZ.tn('lb.last', st.added || 0);
    }
    ST.statusLine(gr, line, kind, x, by + s(40), cw);
};

ST.lbUser = function () {
    var v = LZ.ask(LZ.t('lb.userPrompt'), 'ListenBrainz', LZ.cfg.listenbrainz.user);
    if (v === null) return;
    v = LZ.trim(v);
    if (v !== LZ.cfg.listenbrainz.user) {
        // another user: the listens are counted from the beginning for this one
        SD.LB.state.lastTs = 0;
        SD.LB.state.job = null;
    }
    LZ.cfg.listenbrainz.user = v;
    SD.LB.error = '';
    delete SD.LB.state.err;
    delete SD.LB.state.ack;
    SD.LB.save();
    LZ.saveCfg();
    window.Repaint();
};

ST.histCard = function (gr, x, y, cw, h2) {
    var s = LZ.s, st = SD.LFM.state;
    var hdr = ST.cardWithHeader(gr, x, y, cw, h2, LZ.t('lastfm.historyCard'));
    var all = SD.computeAll();
    ST.rows(gr, [
        [LZ.t('lastfm.scrobbles'), LZ.num(st.count || 0)],
        [LZ.t('lastfm.since'), all.since && SD.source === 'lastfm' ? LZ.dateLabel(all.since) : '-'],
        [LZ.t('lastfm.lastSync'), st.lastSync ? ST.when(st.lastSync) : '-'],
        [LZ.t('lastfm.folder'), LZ.dataDir + 'lastfm\\']
    ], x, y + hdr + s(12), cw, 3);
};

// Uses the shared settings code for the two Last.fm prompts.
ST.setting = function (id) {
    var v;
    if (id === 40) {
        v = LZ.ask(LZ.t('lastfm.userPrompt'), 'Last.fm', LZ.cfg.lastfm.user);
        if (v === null) return;
        LZ.cfg.lastfm.user = LZ.trim(v);
    } else {
        v = LZ.ask(LZ.t('lastfm.keyPrompt'), 'Last.fm', LZ.cfg.lastfm.apiKey);
        if (v === null) return;
        LZ.cfg.lastfm.apiKey = LZ.trim(v);
    }
    // another name or key: what Last.fm said about the old one no longer counts
    SD.LFM.error = '';
    SD.LFM.errorCode = 0;
    if (SD.LFM.state.err || SD.LFM.state.ack) {
        delete SD.LFM.state.err;
        delete SD.LFM.state.ack;
        SD.LFM.save();
    }
    LZ.saveCfg();
    window.Repaint();
};

// ---------------------------------------------------------------- paint

ST.ROOM = 400;              // points the header of the statistics needs
function on_size() {
    ST.w = window.Width;
    ST.h = window.Height;
    LZ.reportSize('row');
    LZ.reportRoom(ST.ROOM);
}

ST.paint = function (gr) {
    var c = LZ.c, s = LZ.s;
    ST.hit.reset();
    for (var lk in ST.lists) if (LZ.has(ST.lists, lk)) ST.lists[lk].live = false;
    gr.Clear(c.bg);
    // the same build as the other panels: a grey frame with a header, white cards inside
    var pad = s(6), fx = pad, fy = pad, fw = ST.w - pad * 2, fh = ST.h - pad * 2;
    LZ.rrect(gr, fx, fy, fw, fh, s(8), c.inset, c.border);
    var hh = LZ.cardHeader(gr, fx, fy, fw, LZ.t('nav.statistics'));
    ST.paintHeader(gr, fx, fy, fw, hh);
    var top = fy + hh + 1, viewH = Math.max(0, fy + fh - 1 - top);
    ST.bodyTop = top;
    ST.viewH = viewH;
    var x = fx + s(10), w = fw - s(20) - s(8);
    gr.PushLayer(fx + 1, top, fw - 2, viewH);
    ST.hit.within(top, top + viewH);
    var y = top + s(10) - ST.scroll, start = y;
    ST.pageBottom = y + viewH - s(20);      // where the page ends when nothing is scrolled
    y += ST.banner(gr, x, y, w);
    if (ST.tab === 'overview') y += ST.paintOverview(gr, x, y, w);
    else if (ST.tab === 'year') y += ST.paintYear(gr, x, y, w);
    else if (ST.tab === 'health') y += ST.paintHealth(gr, x, y, w);
    else y += ST.paintLastfm(gr, x, y, w);
    ST.hit.within();
    gr.PopLayer();
    ST.contentH = y - start + s(20);
    var maxScroll = Math.max(0, ST.contentH - viewH);
    if (ST.scroll > maxScroll) {
        ST.scroll = maxScroll;
        ST.queueRepaint();
    }
    LZ.scrollbar(gr, fx + fw - s(10), top + s(6), viewH - s(12), viewH, ST.contentH, ST.scroll);
    if (ST.about) {
        // About lizard: a card in the middle of the page; a click beside it closes it
        var aw = Math.min(s(440), fw - s(24)), ah = Math.min(LZ.About.height(), fh - s(24));
        var ax = fx + Math.round((fw - aw) / 2), ay = fy + Math.round((fh - ah) / 2);
        ST.hit.add('about', 0, 0, ST.w, ST.h, { click: ST.closeAbout });
        LZ.rrect(gr, ax + s(2), ay + s(4), aw, ah, s(10), c.shadow, null);
        LZ.rrect(gr, ax, ay, aw, ah, s(8), c.inset, c.border);
        ST.hit.add('aboutcard', ax, ay, aw, ah, { click: function () {} });
        LZ.About.paint(gr, ST.hit, ax, ay, aw, ah, ST.closeAbout);
    }
};
function on_paint(gr) {
    ST.paint(gr);
    LZ.Kbd.ring(gr, ST.hit);        // the keyboard cursor, over everything
}

ST.about = false;
ST.openAbout = function () {
    ST.about = true;
    window.Repaint();
};
ST.closeAbout = function () {
    ST.about = false;
    window.Repaint();
};
LZ.About.host = ST.openAbout;
LZ.on('notify', function (name) {
    if (name === 'aboutOpen') {
        LZ.notify('aboutAck');
        ST.openAbout();
    }
    if (name === 'aboutClose' && ST.about) ST.closeAbout();
});
LZ.on('key', function (vkey) {
    if (ST.about && vkey === 27) ST.closeAbout();
});

// ---------------------------------------------------------------- input

function on_mouse_move(x, y) {
    ST.mx = x;
    ST.my = y;
    if (ST.hit.move(x, y)) window.Repaint();
}

function on_mouse_leave() {
    if (ST.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    ST.hit.click(x, y);
}

function on_mouse_wheel(step) {
    if (ST.about) return;           // About is over the page: the page stays where it is
    // over a long list: scroll the list; anywhere else: scroll the page
    for (var k in ST.lists) {
        var L = ST.lists[k];
        if (LZ.has(ST.lists, k) && L.live && L.max && ST.mx >= L.x && ST.mx < L.x + L.w && ST.my >= L.y && ST.my < L.y + L.h) {
            var to = LZ.clamp(L.off - step * 3, 0, L.max);
            // at the end of the list the wheel moves the page again
            if (to !== L.off) {
                L.off = to;
                window.Repaint();
                return;
            }
        }
    }
    ST.scroll = Math.max(0, ST.scroll - step * LZ.s(60));
    window.Repaint();
}

// The library changed while Statistics is open: scan again once it has settled.
ST.libTimer = 0;
ST.libChanged = function () {
    if (ST.libTimer) window.ClearTimeout(ST.libTimer);
    ST.libTimer = window.SetTimeout(function () {
        ST.libTimer = 0;
        SD.startScan();
    }, 8000);
};

function on_library_items_added() {
    ST.libChanged();
}

function on_library_items_removed() {
    ST.libChanged();
}

function on_mouse_rbtn_up(x, y) {
    var m = window.CreatePopupMenu();
    m.AppendMenuItem(SD.scan.running ? 1 : 0, 1, LZ.t('st.scanNow'));
    m.AppendMenuItem(SD.LFM.busy || !SD.LFM.configured() ? 1 : 0, 2, LZ.t('lastfm.syncNow'));
    m.AppendMenuItem(0, 3, LZ.t('st.reload'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 4, LZ.t('settings.title'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id === 1) SD.startScan();
    else if (id === 2) SD.LFM.start(false);
    else if (id === 3) {
        SD.loadLibrary();
        ST.handles = {};
        ST.lookups = [];
        SD.loadHistory();
    } else if (id === 4) LZ.settingsMenu(x, y);
    return true;
}

// ---------------------------------------------------------------- events

LZ.on('data', ST.queueRepaint);
LZ.on('art', ST.queueRepaint);
LZ.on('notify', function (name, info) {
    if (name === 'sizePing') LZ.reportSize('row');
    if (name === 'roomPing') LZ.reportRoom(ST.ROOM);
    if (name === 'library') {
        // the browser has counted the library again
        ST.counts = undefined;
        ST.queueRepaint();
    }
    if (name === 'play') {
        // the player bar logged a play or a skip: add that one line
        SD.addLocal(info);
        ST.queueRepaint();
    } else if (name === 'statsPing') {
        LZ.notify('statsHere');
    }
});

// ---------------------------------------------------------------- start

// This panel exists only in the statistics layout - tell the other panels.
LZ.inStats = true;
LZ.notify('statsHere');

SD.init(function () {
    if (SD.libraryIsStale()) SD.startScan();
    var L = SD.LFM;
    // by itself at most once an hour - and after a refusal by Last.fm only once a day
    if (L.configured() && !L.refusedLately() && (L.state.job || (LZ.cfg.lastfm.autoSync && utils.Now() - L.state.lastSync > 3600))) L.start(false);
    var B = SD.LB;
    if (B.configured() && !B.refusedLately() && (B.state.job || (LZ.cfg.listenbrainz.autoSync && utils.Now() - B.state.lastSync > 3600))) B.start(false);
});
