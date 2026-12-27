// lizard for foobar2000 - navigation panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// The panel can be collapsed to an icon rail; it sets its own width through
// window.MinWidth / MaxWidth, so do not lock its size in Columns UI.

var NAV = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    scroll: 0,
    navScroll: 0,           // how far the block above Insights is scrolled (a window too low for it)
    navMax: 0,
    wheelY: 0,
    listTop: 0,
    listH: 0,
    rowH: 0,
    stats: false,
    libCache: null,
    dropTarget: -1,
    edit: null          // { idx } while a playlist is being named in the list (-1 = new one)
};

// Queue: the list is drawn in the Now playing panel (Up next). Statistics has no
// such panel, so the main layout is opened first.
NAV.queueCount = 0;
NAV.loadQueue = function () {
    NAV.queueCount = LZ.Queue.read().items.length;
};

// Queue, History and Loved are lists of the panel on the right. The choice is kept in
// the settings, so it survives a change of layout (the statistics have no such panel).
// A click on Queue, History or Loved opens the panel on the right with that list. A
// second click on the same one folds the panel away again and goes to Now playing.
NAV.side = function (mode) {
    // (About lizard is shown by that panel: whoever asks for one of its lists, or for Now playing, has done with it)
    var overList = NAV.aboutOpen;
    LZ.notify('aboutClose');
    if (mode && LZ.cfg.side === mode && !LZ.cfg.npCollapsed && !NAV.npAuto && !NAV.stats) {
        // (About lay over that very list: the click brings the list back, it does not fold the panel)
        if (overList) {
            window.Repaint();
            return;
        }
        NAV.nowPlaying(true);
        return;
    }
    LZ.cfg.side = mode;
    LZ.cfg.place = mode ? 'side' : 'lib';       // the list that was just opened is where you are (shuffle goes by it)
    if (mode) LZ.cfg.npCollapsed = false;
    if (mode) LZ.notify('npShow');          // (also when the panel had folded itself for lack of room)
    LZ.saveCfg();
    // the statistics have no such panel: go to where there is one
    if (mode && NAV.stats) LZ.switchLayout(LZ.hasLibraryLayout() ? LZ.cfg.layoutLibrary : LZ.cfg.layoutMain);
    window.Repaint();
};
NAV.showQueue = function () { NAV.side('queue'); };

// Opens the playlist that is playing and scrolls to the playing track. Columns UI
// has a command for exactly this ("Activate now playing"); selecting the track
// by script is the fallback and may not scroll the list.
// The panel on the right goes with it, as with Queue, History and Loved: the click slides the panel out, a
// second click (already on Now playing, panel open) folds it away again. fold === true: fold it at once -
// the second click on Queue, History or Loved, which leads here.
NAV.nowPlaying = function (fold) {
    var over = NAV.aboutOpen;       // About lay over the panel: the click brings Now playing back
    LZ.notify('aboutClose');
    var ap = plman.ActivePlaylist, here = !LZ.cfg.side && !over && (NAV.lib ? LZ.cfg.lib.view === 'playing' : (!NAV.away && ap >= 0 && ap === plman.PlayingPlaylist));
    LZ.cfg.side = '';
    LZ.cfg.place = 'lib';
    // (a panel that folded itself for lack of room counts as folded: the click slides it out)
    LZ.cfg.npCollapsed = fold === true ? true : (here && !NAV.npAuto ? !LZ.cfg.npCollapsed : false);
    if (!LZ.cfg.npCollapsed) LZ.notify('npShow');
    // with the library browser installed, "Now playing" is the page of the playing album
    if (LZ.hasLibraryLayout()) {
        LZ.showLibrary('playing');
        window.Repaint();
        return;
    }
    LZ.saveCfg();
    var loc = plman.GetPlayingItemLocation(), pl = -1, item = -1;
    if (loc.IsValid) {
        pl = loc.PlaylistIndex;
        item = loc.PlaylistItemIndex;
    } else if (fb.IsPlaying) {
        // The playing track has no place in a playlist (it came from the queue, or
        // its playlist was refilled): look for it, the playing playlist first.
        var np = fb.GetNowPlaying(), order = [plman.PlayingPlaylist, plman.ActivePlaylist];
        for (var i = 0; i < plman.PlaylistCount; i++) order.push(i);
        for (var k = 0; np && k < order.length && pl < 0; k++) {
            var idx = order[k];
            if (idx < 0 || idx >= plman.PlaylistCount || (LZ.isInternal(idx) && !LZ.Play.isOwn(idx)) || plman.GetPlaylistItemCount(idx) > 50000) continue;
            var items = plman.GetPlaylistItems(idx), at = items.Find(np);
            items.Dispose();
            if (at >= 0) {
                pl = idx;
                item = at;
            }
        }
    }
    if (pl >= 0) {
        plman.ActivePlaylist = pl;
        plman.ClearPlaylistSelection(pl);
        plman.SetPlaylistSelectionSingle(pl, item, true);
        plman.SetPlaylistFocusItem(pl, item);
        // Columns UI scrolls to the playing track with this command
        var cmd = LZ.menuCommands(['/activate now playing'])['/activate now playing'];
        if (cmd && loc.IsValid) fb.RunMainMenuCommand(cmd.FullPath);
    } else if (plman.PlayingPlaylist >= 0 && plman.PlayingPlaylist < plman.PlaylistCount) {
        plman.ActivePlaylist = plman.PlayingPlaylist;
    }
    // from Statistics or the library browser: back to the playlist (this panel is rebuilt)
    if (NAV.away) LZ.switchLayout(LZ.cfg.layoutMain);
};

// A click on a playlist: it opens as cards in the library browser (LZ.showPlaylist).
NAV.openPlaylist = function (idx, listView) {
    LZ.showPlaylist(idx, listView);
    window.Repaint();
};

// Starts a playlist at one of its tracks (an empty playlist has nothing to start).
NAV.playFrom = function (idx, item) {
    if (idx < 0 || idx >= plman.PlaylistCount) return;
    var n = plman.GetPlaylistItemCount(idx);
    if (n > 0) plman.ExecutePlaylistDefaultAction(idx, LZ.clamp(item, 0, n - 1));
};

NAV.canAdd = function (idx) {
    return idx >= 0 && !plman.IsAutoPlaylist(idx) && !(plman.GetPlaylistLockFilterMask(idx) & 1);
};

// Playlists shown in the sidebar: everything except the managed browse list.
NAV.userPlaylists = function () {
    var out = [], b = LZ.browseIndex();
    for (var i = 0; i < plman.PlaylistCount; i++) {
        if (i !== b && !LZ.isInternal(i)) out.push(i);        // lizard's own lists are not playlists to show
    }
    return out;
};

// Albums, Artists and Genres open the library browser; the other views are playlists.
// Every view of the Library section, and History and Loved, opens in the library
// browser, so they all look the same. Without the browser layout they fall back to
// a playlist (LZ.showLibrary does that).
NAV.openView = function (key) {
    LZ.showLibrary(key);
};

NAV.viewActive = function (key, browsing) {
    if (NAV.lib) return LZ.cfg.lib.view === key || (key === 'albums' && LZ.cfg.lib.view === 'album');
    return browsing && LZ.cfg.browseView === key;
};

// A new playlist is named right in the list (inline field). Autoplaylists
// (name + query) and the collapsed sidebar still use the Windows input box.
NAV.newPlaylist = function (auto) {
    if (!auto && !NAV.collapsed() && NAV.w >= LZ.s(120)) {
        NAV.edit = { idx: -1 };
        LZ.Input.start('', function (name) {
            NAV.edit = null;
            var ni = plman.CreatePlaylist(plman.PlaylistCount, name);
            NAV.openPlaylist(ni);
            NAV.ensureVisible(ni);
        }, function () {
            NAV.edit = null;
        });
        return;
    }
    var name = LZ.ask(LZ.t(auto ? 'pl.newAutoPrompt' : 'pl.newPrompt'), 'lizard', LZ.t('pl.defaultName'));
    if (!name || !LZ.trim(name)) return;
    name = LZ.trim(name);
    var idx;
    if (auto) {
        var q = LZ.ask(LZ.t('pl.queryPrompt'), 'lizard', '');
        if (!q || !LZ.trim(q)) return;
        idx = plman.CreateAutoPlaylist(plman.PlaylistCount, name, q);
        if (idx < 0) {
            utils.ShowPopupMessage(LZ.t('pl.badQuery'), 'lizard');
            return;
        }
    } else {
        idx = plman.CreatePlaylist(plman.PlaylistCount, name);
    }
    NAV.openPlaylist(idx);
    NAV.ensureVisible(idx);
};

NAV.rename = function (idx) {
    var name = plman.GetPlaylistName(idx);
    if (NAV.collapsed() || NAV.w < LZ.s(120)) {
        var nn = LZ.ask(LZ.t('pl.renamePrompt'), 'lizard', name);
        if (nn && LZ.trim(nn) && LZ.trim(nn) !== name) plman.RenamePlaylist(idx, LZ.trim(nn));
        return;
    }
    var guid = plman.GetGUID(idx);
    NAV.edit = { idx: idx };
    NAV.ensureVisible(idx);
    LZ.Input.start(name, function (text) {
        NAV.edit = null;
        var i = plman.FindByGUID(guid);
        if (i >= 0 && text !== name) plman.RenamePlaylist(i, text);
    }, function () {
        NAV.edit = null;
    });
};

NAV.playlistMenu = function (idx, x, y) {
    var m = window.CreatePopupMenu();
    var locked = plman.IsPlaylistLocked(idx);
    m.AppendMenuItem(0, 1, LZ.t('pl.play'));
    // the list of the playlist layout, with its columns (the cards are what a click opens)
    if (LZ.hasLibraryLayout()) m.AppendMenuItem(0, 9, LZ.t('pl.listView'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(locked ? 1 : 0, 2, LZ.t('pl.rename'));
    m.AppendMenuItem(0, 3, LZ.t('pl.duplicate'));
    if (plman.IsAutoPlaylist(idx)) m.AppendMenuItem(0, 4, LZ.t('pl.editAuto'));
    m.AppendMenuItem(0, 5, LZ.t('pl.delete'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 6, LZ.t('pl.new'));
    m.AppendMenuItem(0, 7, LZ.t('pl.newAuto'));
    m.AppendMenuItem(0, 8, LZ.t('pl.sortByName'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    var name = plman.GetPlaylistName(idx);
    switch (id) {
    case 1:
        plman.ActivePlaylist = idx;
        NAV.playFrom(idx, plman.GetPlaylistFocusItemIndex(idx));
        break;
    case 2:
        NAV.rename(idx);
        break;
    case 3:
        plman.DuplicatePlaylist(idx, name + ' (2)');
        break;
    case 4:
        plman.ShowAutoPlaylistUI(idx);
        break;
    case 5:
        if (utils.MessageBox(LZ.t('pl.deleteConfirm', name), 'lizard', 4 + 32) === 6) plman.RemovePlaylist(idx);
        break;
    case 9:
        NAV.openPlaylist(idx, true);
        break;
    case 6:
        NAV.newPlaylist(false);
        break;
    case 7:
        NAV.newPlaylist(true);
        break;
    case 8:
        plman.SortPlaylistsByName(1);
        break;
    }
};

NAV.ensureVisible = function (idx) {
    var list = NAV.userPlaylists(), pos = list.indexOf(idx);
    if (pos < 0 || !NAV.rowH) return;
    var y = pos * NAV.rowH;
    if (y < NAV.scroll) NAV.scroll = y;
    else if (y + NAV.rowH > NAV.scroll + NAV.listH) NAV.scroll = y + NAV.rowH - NAV.listH;
    window.Repaint();
};

// Numbers for the badges. Each says how many entries the view next to it lists (Albums: the tracks as well):
//   Albums    the tracks of the library (asked of foobar2000 a moment after the start) and the albums - an
//             album is what lies in one folder under one album title
//   Artists   the artists of those albums (the album artist; else the artist all tracks share; else Various)
//   Labels    the record labels of those albums (LABEL, else PUBLISHER; albums without one belong to none)
//   Genres    the genres of those albums (the first genre of the first track; "no genre" is one of them)
//   Releases  the release types that have at least one album
//   Recently added  the albums with a track that came into the library in the last four weeks
// They come from the library browser (libcounts.json), which counts whenever it has read the library; the
// number of tracks may also come from the last statistics scan when the browser was never on screen. When the library changes, the browser counts
// again and says so; until then - and in a layout without the browser - the numbers
// of before stay next to the live number of tracks: a few tracks more or less do not
// make them wrong enough to hide. Only when the library has become a different one
// (more than 2 % of its tracks, and more than 50) just the track count is shown.
NAV.near = function (a, b) {
    return Math.abs(a - b) <= Math.max(50, Math.max(a, b) * 0.02);
};
NAV.loadLibCache = function () {
    var lc = LZ.readJSON(LZ.dataDir + 'library.json', null), cnt = LZ.readJSON(LZ.dataDir + 'libcounts.json', null);
    if (cnt && (!lc || cnt.ts > lc.ts)) {
        lc = lc || {};
        lc.tracks = cnt.tracks;
    }
    // Albums, artists and genres are counted the way the browser shows them (an album is
    // a folder, an artist is the artist of an album) - also when the statistics scan, which
    // counts by tags, is the newer one: the badge says how many the view next to it lists.
    if (cnt && lc && NAV.near(cnt.tracks, lc.tracks)) {
        lc.albums = cnt.albums;
        lc.artists = cnt.artists;
        lc.genreCount = cnt.genreCount;
        lc.labels = cnt.labels;
        lc.types = cnt.types;
    }
    // (the statistics count the tracks of the last four weeks, at the time of their last scan: not what the
    // view lists - only the number of the browser is shown)
    if (lc) lc.recent = cnt && NAV.near(cnt.tracks, lc.tracks) ? cnt.recent || 0 : 0;
    // Counting the library means fetching every track, so it is not done while the
    // panel starts: the saved numbers are shown at once and checked a moment later.
    var live = -1;
    if (NAV.started && fb.IsLibraryEnabled()) {
        var all = fb.GetLibraryItems();
        live = all.Count;
        all.Dispose();
    }
    if (lc && live >= 0 && lc.tracks !== live) {
        if (lc.albums !== undefined && NAV.near(lc.tracks, live)) lc.tracks = live;
        else lc = { tracks: live, stale: true, recent: 0 };
    } else if (!lc && live >= 0) {
        lc = { tracks: live, stale: true, recent: 0 };
    }
    NAV.libCache = lc;
};

// The library changed: count again once things have settled.
NAV.libTimer = 0;
NAV.libChanged = function () {
    if (NAV.libTimer) window.ClearTimeout(NAV.libTimer);
    NAV.libTimer = window.SetTimeout(function () {
        NAV.libTimer = 0;
        NAV.loadLibCache();
        window.Repaint();
    }, 4000);
};

function on_library_items_added() {
    NAV.libChanged();
}

function on_library_items_removed() {
    NAV.libChanged();
}

// ---------------------------------------------------------------- painting

NAV.section = function (gr, label, x, y, w) {
    LZ.text(gr, label.toUpperCase(), LZ.F.label, LZ.c.muted, x + LZ.s(10), y + LZ.s(4), w, LZ.s(28), 0);
    return LZ.s(34);
};

NAV.item = function (gr, key, icon, label, x, y, w, active, badges, onClick) {
    var c = LZ.c, s = LZ.s, h = s(38), hover = NAV.hit.hover === key;
    if (active) LZ.rrect(gr, x, y, w, h, s(7), c.greenBg, c.greenBd);
    else if (hover) LZ.rrect(gr, x, y, w, h, s(7), c.hover, null);
    var col = active ? c.greenTx : (hover ? c.text : c.muted);
    LZ.icon(gr, LZ.I[icon], 12, col, x + s(8), y, s(26), h);
    var bx = x + w - s(10);
    if (badges) {
        for (var i = badges.length - 1; i >= 0; i--) {
            var bw = LZ.chipWidth(badges[i][0], LZ.F.monoS);
            bx -= bw;
            LZ.chip(gr, badges[i][0], bx, y + (h - s(18)) / 2, badges[i][1], LZ.F.monoS, true);
            bx -= s(5);
        }
    }
    LZ.text(gr, label, LZ.F.nav, col, x + s(42), y, bx - x - s(46), h, 0);
    NAV.hit.add(key, x, y, w, h, { click: onClick });
    return h + s(2);
};

// ---------------------------------------------------------------- collapsing

// The rail of icons: chosen in the settings, or taken for now because the middle of the window has too
// little room (LZ.reportRoom). The panel on the right goes first; the sidebar follows only when the middle
// is still too narrow a moment later. autoOff: the user opened the sidebar all the same.
NAV.auto = false;
NAV.autoOff = false;
NAV.npAuto = false;         // the panel on the right has folded itself for lack of room
NAV.roomTimer = 0;
NAV.lastRoom = [0, 0];
NAV.collapsed = function () {
    return LZ.cfg.navCollapsed || NAV.auto;
};
NAV.applyWidth = function () {
    LZ.setWidth(NAV.collapsed() ? LZ.s(LZ.RAIL_W) : LZ.s(LZ.cfg.navWidth));
};
NAV.brake = new LZ.Brake();
NAV.npThere = false;        // a panel on the right exists in this layout (it says so)
NAV.npState = '0';          // '1' it folded itself, 'x' the user keeps it open, '0' open and ready to fold
NAV.setAuto = function (yes) {
    NAV.auto = yes;
    LZ.notify('navAuto', yes ? '1' : '');
    NAV.applyWidth();
    window.Repaint();
};
NAV.room = function (room, need) {
    var gain = LZ.cfg.navWidth - LZ.RAIL_W;
    NAV.lastRoom = [room, need];
    if (room >= need + gain) NAV.autoOff = false;
    if (LZ.cfg.navCollapsed) {
        if (NAV.auto) NAV.setAuto(false);
        return;
    }
    if (NAV.auto && room >= need + gain) {
        if (NAV.brake.ok()) NAV.setAuto(false);
        return;
    }
    if (NAV.auto || room >= need || NAV.autoOff || NAV.roomTimer) return;
    var tries = 0;
    var later = function () {
        NAV.roomTimer = 0;
        if (NAV.auto || LZ.cfg.navCollapsed || NAV.autoOff || NAV.lastRoom[0] >= NAV.lastRoom[1]) return;
        // the panel on the right has not had its turn yet: once more, then without it
        if (NAV.npThere && NAV.npState === '0' && !LZ.cfg.npCollapsed && tries++ < 2) {
            NAV.roomTimer = window.SetTimeout(later, 400);
            return;
        }
        if (NAV.brake.ok()) NAV.setAuto(true);
    };
    NAV.roomTimer = window.SetTimeout(later, 400);
};

NAV.toggle = function () {
    if (NAV.auto) {
        // the rail was taken for lack of room: the arrow opens the sidebar all the same
        NAV.autoOff = true;
        NAV.setAuto(false);
        return;
    }
    LZ.cfg.navCollapsed = !LZ.cfg.navCollapsed;
    LZ.saveCfg();
    NAV.applyWidth();
    window.Repaint();
};

NAV.playlistsMenu = function (x, y) {
    var m = window.CreatePopupMenu(), list = NAV.userPlaylists();
    for (var i = 0; i < list.length; i++) {
        var idx = list[i];
        m.AppendMenuItem((i > 0 && i % 35 === 0 ? 0x20 : 0) | (idx === plman.ActivePlaylist ? 8 : 0), idx + 1,
            plman.GetPlaylistName(idx) + '  (' + LZ.num(plman.GetPlaylistItemCount(idx)) + ')');
    }
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 100000, LZ.t('pl.new'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id === 100000) NAV.newPlaylist(false);
    else if (id > 0 && id <= plman.PlaylistCount) NAV.openPlaylist(id - 1);
};

NAV.railItem = function (gr, key, icon, tip, x, y, w, active, onClick) {
    var c = LZ.c, s = LZ.s, h = NAV.railH || s(36), hover = NAV.hit.hover === key;
    if (active) LZ.rrect(gr, x, y, w, h, s(7), c.greenBg, c.greenBd);
    else if (hover) LZ.rrect(gr, x, y, w, h, s(7), c.hover, null);
    LZ.icon(gr, LZ.I[icon], 12, active ? c.greenTx : (hover ? c.strong : c.muted), x, y, w, h);
    NAV.hit.add(key, x, y, w, h, { click: onClick, tip: tip });
    return h + (NAV.railH ? NAV.railGap : s(4));
};

NAV.paintRail = function (gr) {
    var c = LZ.c, s = LZ.s, w = NAV.w, h = NAV.h, pad = s(6);
    LZ.rrect(gr, pad, pad, w - pad * 2, h - pad * 2, s(8), c.panel, c.border);
    var rh = LZ.railHeader(gr, pad, pad, w - pad * 2);
    var x = pad + s(4), iw = w - pad * 2 - s(8), y = pad + rh + s(6);
    y += NAV.railItem(gr, 'toggle', 'expand', LZ.t('tip.expand'), x, y, iw, false, NAV.toggle) + s(4);
    // Statistics stays at the bottom. The fourteen icons between it and the arrow need about 570 points:
    // more than a low window has, or a usual one at a larger scale of Windows. Then they move closer
    // together, and when that is not enough the wheel moves them (nothing may lie over anything else).
    var by = h - pad - s(8) - s(36), room = by - s(6) - y, count = 14, lines = 2 * s(6);
    NAV.railH = s(36);
    NAV.railGap = s(4);
    if (count * (NAV.railH + NAV.railGap) + lines > room) {
        NAV.railGap = s(2);
        NAV.railH = Math.max(s(24), Math.min(s(36), Math.floor((room - lines) / count) - NAV.railGap));
    }
    NAV.railMax = Math.max(0, count * (NAV.railH + NAV.railGap) + lines - room);
    NAV.railScroll = LZ.clamp(NAV.railScroll || 0, 0, NAV.railMax);
    var railTop = y, layered = NAV.railMax > 0;
    if (room < NAV.railH) {         // no room for a single icon: the arrow alone (and Statistics, if it fits)
        NAV.railH = 0;
        NAV.railMax = 0;
        if (by >= railTop) NAV.railItem(gr, 'stats', 'chart', LZ.t('nav.statistics'), x, by, iw, NAV.stats, function () { if (!NAV.stats) LZ.switchLayout(LZ.cfg.layoutStats); });
        return;
    }
    if (layered) {
        gr.PushLayer(0, railTop, w, room);
        NAV.hit.within(railTop, railTop + room);
        y -= NAV.railScroll;
    }
    var ap = plman.ActivePlaylist, bIdx = LZ.browseIndex();
    var browsing = !NAV.away && ap >= 0 && ap === bIdx, playing = plman.PlayingPlaylist;
    y += NAV.railItem(gr, 'np', 'home', LZ.t('nav.nowPlaying'), x, y, iw, !LZ.cfg.side && (NAV.lib ? LZ.cfg.lib.view === 'playing' : (!NAV.away && ap >= 0 && ap === playing && !browsing)), function () { NAV.nowPlaying(); });
    y += NAV.railItem(gr, 'queue', 'queue', LZ.t('nav.queue') + (NAV.queueCount ? ' (' + NAV.queueCount + ')' : ''), x, y, iw, LZ.cfg.side === 'queue', NAV.showQueue);
    y += NAV.railItem(gr, 'history', 'history', LZ.t('nav.history'), x, y, iw, LZ.cfg.side === 'history', function () { NAV.side('history'); });
    y += NAV.railItem(gr, 'loved', 'heart', LZ.t('nav.loved'), x, y, iw, LZ.cfg.side === 'loved', function () { NAV.side('loved'); });
    gr.DrawLine(x + s(8), y + 0.5, x + iw - s(8), y + 0.5, 1, c.borderSoft);
    y += s(6);
    var views = ['albums', 'artists', 'labels', 'genres', 'releases', 'folders', 'recent', 'top'];
    for (var v = 0; v < views.length; v++) {
        y += NAV.railItem(gr, views[v], LZ.VIEWS[views[v]].icon, LZ.t('nav.' + views[v]), x, y, iw, NAV.viewActive(views[v], browsing),
            (function (k) { return function () { NAV.openView(k); }; })(views[v]));
    }
    gr.DrawLine(x + s(8), y + 0.5, x + iw - s(8), y + 0.5, 1, c.borderSoft);
    y += s(6);
    var inList = !NAV.away && ap >= 0 && ap !== bIdx;
    y += NAV.railItem(gr, 'pls', 'list', LZ.t('nav.playlists') + (inList ? ': ' + plman.GetPlaylistName(ap) : ''), x, y, iw, inList, function (mx, my) { NAV.playlistsMenu(mx, my); });
    NAV.railItem(gr, 'add', 'add', LZ.t('pl.new'), x, y, iw, false, function () { NAV.newPlaylist(false); });
    if (layered) {
        NAV.hit.within();
        gr.PopLayer();
    }
    NAV.railH = 0;
    if (by < railTop) return;       // a panel this low has room for the arrow alone
    NAV.railItem(gr, 'stats', 'chart', LZ.t('nav.statistics'), x, by, iw, NAV.stats, function () {
        if (!NAV.stats) LZ.switchLayout(LZ.cfg.layoutStats);
    });
};

function on_size() {
    NAV.w = window.Width;
    NAV.h = window.Height;
    LZ.reportSize('row');
}

NAV.paint = function (gr) {
    var c = LZ.c, s = LZ.s, w = NAV.w, h = NAV.h;
    NAV.hit.reset();
    gr.Clear(c.bg);
    if (NAV.collapsed() || w < s(120)) {
        NAV.paintRail(gr);
        return;
    }
    // the same build as the middle panel: a grey frame with a header, and a white card in it
    var pad = s(6), ox = pad, oy = pad, ow = w - pad * 2, oh = h - pad * 2;
    LZ.rrect(gr, ox, oy, ow, oh, s(8), c.inset, c.border);
    var hh = LZ.cardHeader(gr, ox, oy, ow, 'foobar2000');
    var fx = ox + ow - s(38), fhov = NAV.hit.hover === 'toggle';
    if (fhov) LZ.rrect(gr, fx, oy + s(5), s(30), hh - s(10), s(7), c.hover, null);
    LZ.icon(gr, LZ.I.collapse, 11, fhov ? c.strong : c.muted, fx, oy, s(30), hh);
    NAV.hit.add('toggle', fx, oy, s(30), hh, { click: NAV.toggle, tip: LZ.t('tip.collapse') });
    var ix = ox + s(8), iy = oy + hh + s(8), icw = ow - s(16), ich = oh - hh - s(16);
    LZ.rrect(gr, ix, iy, icw, ich, s(8), c.panel, c.border);
    var x = ix + s(6), iw = icw - s(12), y = iy + s(6);
    // Insights keep their place at the bottom. Everything above them is one block; in a window too low to
    // hold it the block scrolls (mouse wheel) instead of running into Insights.
    var bottomH = s(34) + s(40) + s(4);
    var by = iy + ich - s(6) - bottomH;
    var blockTop = y, hits0 = NAV.hit.items.length;
    gr.PushLayer(ix + 1, iy + 1, icw - 2, Math.max(1, by - s(3) - iy - 1));
    NAV.hit.within(iy + 1, Math.max(iy + 2, by - s(3)));
    y -= NAV.navScroll;
    var ap = plman.ActivePlaylist, bIdx = LZ.browseIndex();
    var browsing = !NAV.away && ap >= 0 && ap === bIdx;
    var playing = plman.PlayingPlaylist;

    y += NAV.section(gr, LZ.t('nav.listen'), x, y, iw);
    y += NAV.item(gr, 'np', 'home', LZ.t('nav.nowPlaying'), x, y, iw, !LZ.cfg.side && (NAV.lib ? LZ.cfg.lib.view === 'playing' : (!NAV.away && ap >= 0 && ap === playing && !browsing)), null, function () { NAV.nowPlaying(); });
    y += NAV.item(gr, 'queue', 'queue', LZ.t('nav.queue'), x, y, iw, LZ.cfg.side === 'queue', NAV.queueCount ? [[LZ.num(NAV.queueCount), 'g']] : null, NAV.showQueue);
    y += NAV.item(gr, 'history', 'history', LZ.t('nav.history'), x, y, iw, LZ.cfg.side === 'history', null, function () { NAV.side('history'); });
    y += NAV.item(gr, 'loved', 'heart', LZ.t('nav.loved'), x, y, iw, LZ.cfg.side === 'loved', null, function () { NAV.side('loved'); });

    y += s(4);
    y += NAV.section(gr, LZ.t('nav.library'), x, y, iw);
    var lc = NAV.libCache;
    var views = ['albums', 'artists', 'labels', 'genres', 'releases', 'folders', 'recent', 'top'];
    for (var v = 0; v < views.length; v++) {
        var key = views[v], badges = null;
        if (lc) {
            // (a badge is shown for a number only. Until the library browser has counted - a new installation
            // that was opened in the statistics layout first - the numbers are those of the statistics scan,
            // which has a list where the browser has the number of release types: that showed "NaN")
            var isNum = function (v) { return typeof v === 'number' && isFinite(v); };
            if (key === 'albums' && isNum(lc.tracks)) badges = lc.stale || !isNum(lc.albums) ? [[LZ.num(lc.tracks), 'y']] : [[LZ.num(lc.tracks), 'y'], [LZ.num(lc.albums), 'g']];
            else if (key === 'artists' && !lc.stale && isNum(lc.artists)) badges = [[LZ.num(lc.artists), 'n']];
            else if (key === 'genres' && !lc.stale && isNum(lc.genreCount)) badges = [[LZ.num(lc.genreCount), 'n']];
            else if (key === 'labels' && !lc.stale && isNum(lc.labels)) badges = [[LZ.num(lc.labels), 'n']];
            else if (key === 'releases' && !lc.stale && isNum(lc.types)) badges = [[LZ.num(lc.types), 'n']];
            else if (key === 'recent' && isNum(lc.recent) && lc.recent > 0) badges = [[LZ.num(lc.recent), 'g']];
        }
        y += NAV.item(gr, key, LZ.VIEWS[key].icon, LZ.t('nav.' + key), x, y, iw,
            NAV.viewActive(key, browsing), badges, (function (k) { return function () { NAV.openView(k); }; })(key));
    }

    // bottom block: Insights
    // playlists list (scrollable)
    y += s(4);
    y += NAV.section(gr, LZ.t('nav.playlists'), x, y, iw);
    NAV.rowH = s(34);
    // "New playlist" is always the first row and does not scroll with the list
    if (NAV.edit && NAV.edit.idx === -1 && LZ.Input.on) {
        LZ.Input.draw(gr, x + s(2), y + s(2), iw - s(4), NAV.rowH - s(4));
    } else {
        var addHover = NAV.hit.hover === 'add';
        if (addHover) LZ.rrect(gr, x, y + 1, iw, NAV.rowH - 2, s(7), c.hover, null);
        LZ.icon(gr, LZ.I.add, 11, addHover ? c.green : c.muted, x + s(8), y, s(26), NAV.rowH);
        LZ.text(gr, LZ.t('pl.new'), LZ.F.body, addHover ? c.text : c.muted, x + s(42), y, iw - s(46), NAV.rowH, 0);
        NAV.hit.add('add', x, y, iw, NAV.rowH, { click: function () { NAV.newPlaylist(false); } });
    }
    y += NAV.rowH;
    NAV.listTop = y;
    var list = NAV.userPlaylists();
    // (the list of playlists keeps room for three of them; what then does not fit makes the block scroll)
    var minList = Math.min(list.length, 3) * NAV.rowH;
    NAV.navMax = Math.max(0, Math.ceil((y + NAV.navScroll - blockTop) + minList + s(4) - (by - blockTop)));
    if (NAV.navScroll > NAV.navMax) {
        NAV.navScroll = NAV.navMax;
        window.Repaint();
    }
    NAV.listH = Math.max(minList, by - y - s(4));
    var total = list.length * NAV.rowH;
    NAV.scroll = LZ.clamp(NAV.scroll, 0, Math.max(0, total - NAV.listH));
    gr.PushLayer(x, NAV.listTop, iw, NAV.listH);
    NAV.hit.within(NAV.listTop, NAV.listTop + NAV.listH);
    var first = Math.floor(NAV.scroll / NAV.rowH);
    var last = Math.min(list.length - 1, first + Math.ceil(NAV.listH / NAV.rowH) + 1);
    for (var r = first; r <= last; r++) {
        var ry = NAV.listTop + r * NAV.rowH - NAV.scroll;
        var idx = list[r], id = 'pl' + idx;
        if (NAV.edit && NAV.edit.idx === idx && LZ.Input.on) {
            LZ.Input.draw(gr, x + s(2), ry + s(2), iw - s(4), NAV.rowH - s(4));
            continue;
        }
        var dragging = NAV.drag && NAV.drag.on;
        // the playlist that is on screen: as cards in the library browser, or as the list of the playlist layout
        var active = NAV.lib ? (LZ.cfg.lib.view === 'plist' && plman.GetGUID(idx) === LZ.cfg.lib.playlist) : (!NAV.away && idx === ap), hover = !dragging && NAV.hit.hover === id, drop = NAV.dropTarget === idx;
        if (dragging && NAV.drag.idx === idx) LZ.rrect(gr, x, ry + 1, iw, NAV.rowH - 2, s(7), c.blueBg, c.blueBd);
        else if (active) LZ.rrect(gr, x, ry + 1, iw, NAV.rowH - 2, s(7), c.greenBg, c.greenBd);
        else if (drop) LZ.rrect(gr, x, ry + 1, iw, NAV.rowH - 2, s(7), c.blueBg, c.blueBd);
        else if (hover) LZ.rrect(gr, x, ry + 1, iw, NAV.rowH - 2, s(7), c.hover, null);
        var col = active ? c.greenTx : (hover ? c.text : c.muted);
        LZ.icon(gr, plman.IsAutoPlaylist(idx) ? LZ.I.star : LZ.I.list, 11, col, x + s(8), ry, s(26), NAV.rowH);
        var cnt = LZ.num(plman.GetPlaylistItemCount(idx));
        var cw = Math.ceil(LZ.width(cnt, LZ.F.monoS)) + s(6);
        // when the list scrolls, the numbers move clear of the scrollbar
        var rightX = x + iw - s(8) - cw - (total > NAV.listH ? s(10) : 0);
        if (idx === playing) {
            // static equaliser mark - no animation, no timers
            var ex = rightX - s(14), eb = ry + NAV.rowH / 2 + s(5);
            gr.FillRectangle(ex, eb - s(6), s(2), s(6), c.green);
            gr.FillRectangle(ex + s(4), eb - s(11), s(2), s(11), c.green);
            gr.FillRectangle(ex + s(8), eb - s(8), s(2), s(8), c.green);
            rightX -= s(18);
        }
        LZ.text(gr, cnt, LZ.F.monoS, c.muted, x + iw - s(8) - cw, ry, cw, NAV.rowH, 1);
        LZ.text(gr, plman.GetPlaylistName(idx), LZ.F.body, col, x + s(42), ry, rightX - x - s(46), NAV.rowH, 0);
        // only the visible part of a row reacts to the mouse
        var hitTop = Math.max(ry, NAV.listTop), hitBottom = Math.min(ry + NAV.rowH, NAV.listTop + NAV.listH);
        if (hitBottom > hitTop) NAV.hit.add(id, x, hitTop, iw, hitBottom - hitTop, {
            click: (function (i) { return function () { NAV.openPlaylist(i); }; })(idx),
            right: (function (i) { return function (mx, my) { NAV.playlistMenu(i, mx, my); }; })(idx),
            dbl: (function (i) { return function () { NAV.playFrom(i, 0); }; })(idx),
            playlist: idx
        });
    }
    if (NAV.drag && NAV.drag.on && NAV.drag.to >= 0) {
        // where the dragged playlist will land
        var ly = LZ.clamp(NAV.listTop + NAV.drag.to * NAV.rowH - NAV.scroll, NAV.listTop + 1, NAV.listTop + NAV.listH - 1);
        gr.FillRectangle(x + s(4), ly - s(1), iw - s(8), s(2), c.green);
        LZ.dot(gr, x + s(4), ly, s(3.5), c.green);
    }
    NAV.hit.within();
    gr.PopLayer();
    LZ.scrollbar(gr, x + iw - s(6), NAV.listTop, NAV.listH, NAV.listH, total, NAV.scroll);

    NAV.hit.within();
    gr.PopLayer();
    // what was scrolled out of sight cannot be clicked
    for (var q = NAV.hit.items.length - 1; q >= hits0; q--) {
        var hi = NAV.hit.items[q], ht = Math.max(hi.y, iy), hb = Math.min(hi.y + hi.h, by - s(3));
        if (hb - ht < 2) NAV.hit.items.splice(q, 1);
        else {
            hi.y = ht;
            hi.h = hb - ht;
        }
    }
    if (NAV.navMax > 0) LZ.scrollbar(gr, ix + icw - s(5), iy + s(4), by - iy - s(10), by - iy, by - iy + NAV.navMax, NAV.navScroll);

    // Insights
    y = by;
    gr.DrawLine(x, y - s(2) + 0.5, x + iw, y - s(2) + 0.5, 1, c.borderSoft);
    y += NAV.section(gr, LZ.t('nav.insights'), x, y, iw);
    y += NAV.item(gr, 'stats', 'chart', LZ.t('nav.statistics'), x, y, iw, NAV.stats, null, function () {
        if (!NAV.stats) LZ.switchLayout(LZ.cfg.layoutStats);
    });
};
function on_paint(gr) {
    NAV.paint(gr);
    LZ.Kbd.ring(gr, NAV.hit);        // the keyboard cursor, over everything
}

// ---------------------------------------------------------------- mouse

// Playlists are put in your own order by dragging them up or down in the list.
NAV.drag = null;      // { idx, y0, on, to } - to: the place in the list the playlist would take
NAV.dragMove = function (y) {
    var d = NAV.drag, n = NAV.userPlaylists().length;
    if (!d.on && Math.abs(y - d.y0) > LZ.s(5)) {
        d.on = true;
        LZ.tip('');
    }
    if (!d.on || !NAV.rowH) return;
    // near the edges the list moves along
    if (y < NAV.listTop + NAV.rowH / 2) NAV.scroll -= NAV.rowH / 2;
    else if (y > NAV.listTop + NAV.listH - NAV.rowH / 2) NAV.scroll += NAV.rowH / 2;
    NAV.scroll = LZ.clamp(NAV.scroll, 0, Math.max(0, n * NAV.rowH - NAV.listH));
    d.to = LZ.clamp(Math.round((y - NAV.listTop + NAV.scroll) / NAV.rowH), 0, n);
    window.Repaint();
};

NAV.dragDrop = function () {
    var d = NAV.drag;
    NAV.drag = null;
    window.Repaint();
    if (!d || !d.on || d.to < 0) return;
    var list = NAV.userPlaylists(), n = list.length, at = list.indexOf(d.idx);
    if (at < 0 || d.to === at || d.to === at + 1) return;        // dropped where it was
    // the list leaves out lizard's own playlists, so the place is worked out in real playlist numbers
    var target = d.to < n ? list[d.to] : list[n - 1] + 1;
    var to = d.idx < target ? target - 1 : target;
    if (to !== d.idx && to >= 0 && to < plman.PlaylistCount) plman.MovePlaylist(d.idx, to);
};

function on_mouse_lbtn_down(x, y) {
    NAV.drag = null;
    if (LZ.Input.on || NAV.collapsed()) return;
    var r = NAV.hit.find(x, y);
    if (r && r.playlist !== undefined) NAV.drag = { idx: r.playlist, y0: y, on: false, to: -1 };
}

function on_mouse_move(x, y) {
    NAV.wheelY = y;
    if (NAV.drag) {
        NAV.dragMove(y);
        if (NAV.drag.on) return;
    }
    if (NAV.hit.move(x, y)) window.Repaint();
}

function on_mouse_leave() {
    if (NAV.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    if (NAV.drag && NAV.drag.on) {
        NAV.dragDrop();
        return;
    }
    NAV.drag = null;
    NAV.hit.click(x, y);
}

function on_mouse_lbtn_dblclk(x, y) {
    NAV.hit.click(x, y, 'dbl');
}

function on_mouse_rbtn_up(x, y) {
    var r = NAV.hit.find(x, y);
    if (r && r.right) {
        r.right(x, y);
    } else {
        var m = window.CreatePopupMenu();
        m.AppendMenuItem(0, 1, LZ.t('pl.new'));
        m.AppendMenuItem(0, 2, LZ.t('pl.newAuto'));
        m.AppendMenuItem(0, 3, LZ.t('pl.sortByName'));
        m.AppendMenuSeparator();
        m.AppendMenuItem(0, 4, LZ.t('settings.title'));
        var id = m.TrackPopupMenu(x, y);
        m.Dispose();
        if (id === 1) NAV.newPlaylist(false);
        else if (id === 2) NAV.newPlaylist(true);
        else if (id === 3) plman.SortPlaylistsByName(1);
        else if (id === 4) LZ.settingsMenu(x, y);
    }
    return true;
}

function on_mouse_wheel(step) {
    // the list of playlists scrolls under the pointer; in a low window the wheel moves the whole sidebar
    // when the pointer is elsewhere, or when the list has nothing to scroll
    if (NAV.collapsed() || NAV.w < LZ.s(120)) {
        // the icons of the collapsed sidebar, when the panel is too low for all of them
        if (NAV.railMax > 0) {
            NAV.railScroll = LZ.clamp((NAV.railScroll || 0) - step * LZ.s(40), 0, NAV.railMax);
            window.Repaint();
        }
        return;
    }
    var listMax = Math.max(0, NAV.userPlaylists().length * NAV.rowH - NAV.listH);
    var overList = NAV.wheelY >= NAV.listTop && NAV.wheelY <= NAV.listTop + NAV.listH;
    if (NAV.navMax > 0 && !NAV.collapsed() && !(overList && listMax > 0)) NAV.navScroll = LZ.clamp(NAV.navScroll - step * NAV.rowH * 2, 0, NAV.navMax);
    else NAV.scroll -= step * NAV.rowH * 3;
    window.Repaint();
}

// Dropping tracks on a playlist in the sidebar adds them to that playlist.
NAV.dropIndex = function (x, y) {
    if (y < NAV.listTop || y > NAV.listTop + NAV.listH) return -1;
    var r = NAV.hit.find(x, y);
    return r && r.playlist !== undefined && NAV.canAdd(r.playlist) ? r.playlist : -1;
};

function on_drag_over(action, x, y) {
    var idx = NAV.dropIndex(x, y);
    action.Effect = idx >= 0 ? 1 : 0;
    if (idx !== NAV.dropTarget) {
        NAV.dropTarget = idx;
        window.Repaint();
    }
}

function on_drag_leave() {
    NAV.dropTarget = -1;
    window.Repaint();
}

function on_drag_drop(action, x, y) {
    var idx = NAV.dropIndex(x, y);
    NAV.dropTarget = -1;
    if (idx < 0) {
        action.Effect = 0;
    } else {
        action.Playlist = idx;
        action.Base = plman.GetPlaylistItemCount(idx);
        action.ToSelect = false;
        action.Effect = 1;
    }
    window.Repaint();
}

// ---------------------------------------------------------------- foobar2000 callbacks

function on_playlists_changed() {
    window.Repaint();
}

function on_playlist_switch() {
    window.Repaint();
}

function on_playlist_items_added() {
    window.Repaint();
}

function on_playlist_items_removed() {
    window.Repaint();
}

function on_playback_new_track() {
    // a library view kept only because it was playing can go once playback left it
    LZ.dropKeptView();
    window.Repaint();
}

function on_playback_stop(reason) {
    if (reason !== 2) window.Repaint();
}

LZ.on('queue', function () {
    NAV.loadQueue();
    window.Repaint();
});

NAV.aboutOpen = false;        // About lizard is shown by the panel on the right
LZ.on('notify', function (name, info) {
    if (name === 'aboutState') NAV.aboutOpen = !!info;
    if (name === 'npAuto') {
        NAV.npThere = true;
        NAV.npState = String(info);
        NAV.npAuto = info === '1';
    }
    if (name === 'roomPing' && NAV.auto) LZ.notify('navAuto', '1');
    if (name === 'room') {
        var rm = String(info).split('|');
        if (+rm[0] > 0) NAV.room(+rm[0], +rm[1] || 360);
    }
    if (name === 'sizePing') LZ.reportSize('row');
    if (name === 'queue') {
        NAV.loadQueue();
        window.Repaint();
    }
    if (name === 'library') {
        NAV.loadLibCache();
        window.Repaint();
    }
});

NAV.whereAmI = function () {
    NAV.stats = LZ.isStatsLayout();
    NAV.lib = LZ.isLibraryLayout();
    NAV.away = NAV.stats || NAV.lib;   // no playlist on screen
};

LZ.on('config', function () {
    NAV.whereAmI();
    NAV.applyWidth();
});

// A new start of foobar2000 in a layout without the library browser (the playlist, Statistics): "Now playing"
// is opened as a click on it would (in the layout of the browser the browser does it itself, at once).
if (LZ.cfg.startView !== 'last' && LZ.freshStart()) {
    window.SetTimeout(function () {
        if (LZ.hasLibraryLayout() && !LZ.isLibraryLayout() && !LZ.inLibrary) NAV.nowPlaying(true);
    }, 1500);
}
NAV.loadLibCache();
NAV.started = true;
window.SetTimeout(function () {
    var before = JSON.stringify(NAV.libCache || null);
    NAV.loadLibCache();
    if (JSON.stringify(NAV.libCache || null) !== before) window.Repaint();
}, 2500);
NAV.loadQueue();
NAV.whereAmI();
NAV.applyWidth();
LZ.notify('roomPing');
LZ.dropKeptView();
