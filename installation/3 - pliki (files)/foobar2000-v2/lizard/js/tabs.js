// lizard for foobar2000 - playlist tabs panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// A strip of tabs above the playlist, drawn in the lizard style. It replaces the
// Columns UI "Playlist tabs" container, which cannot be styled. With hundreds of
// playlists a tab per playlist would be useless, so the strip shows the
// playlists opened most recently (the sidebar still lists them all). The strip
// also draws the rounded top of the "card" the playlist sits in.

var TABS = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    list: [],          // playlist GUIDs, in the order the tabs are shown
    max: 12,
    path: LZ.dataDir + 'tabs.json',
    dropTarget: -1,
    edit: ''           // 'new' or the GUID of the playlist being renamed
};

window.MinHeight = window.MaxHeight = LZ.s(42);

TABS.load = function () {
    var saved = LZ.readJSON(TABS.path, null);
    TABS.list = saved && saved.tabs instanceof Array ? saved.tabs : [];
};

// Kept in its own small file: opening a playlist must not make every panel
// reload its settings.
TABS.save = function () {
    LZ.writeJSON(TABS.path, { tabs: TABS.list });
};

// Drops tabs of playlists that no longer exist and makes sure the active
// playlist has a tab. Returns true when the list changed.
TABS.sync = function () {
    var before = TABS.list.join('|'), keep = [], i;
    for (i = 0; i < TABS.list.length; i++) {
        if (plman.FindByGUID(TABS.list[i]) >= 0 && keep.indexOf(TABS.list[i]) < 0) keep.push(TABS.list[i]);
    }
    var ap = plman.ActivePlaylist;
    if (ap >= 0 && ap < plman.PlaylistCount) {
        var g = plman.GetGUID(ap);
        if (keep.indexOf(g) < 0) keep.push(g);
        // too many: forget the oldest tab that is not the active one
        while (keep.length > TABS.max) {
            for (i = 0; i < keep.length; i++) {
                if (keep[i] !== g) {
                    keep.splice(i, 1);
                    break;
                }
            }
        }
    }
    TABS.list = keep;
    if (keep.join('|') !== before) {
        TABS.save();
        return true;
    }
    return false;
};

TABS.close = function (guid) {
    var i = TABS.list.indexOf(guid);
    if (i < 0) return;
    var active = plman.ActivePlaylist >= 0 ? plman.GetGUID(plman.ActivePlaylist) : '';
    TABS.list.splice(i, 1);
    if (guid === active && TABS.list.length) {
        // closing the open tab moves to its neighbour
        var next = plman.FindByGUID(TABS.list[Math.min(i, TABS.list.length - 1)]);
        if (next >= 0) plman.ActivePlaylist = next;
    }
    TABS.sync();
    TABS.save();
    window.Repaint();
};

// The name of a new playlist is typed in a field that appears in the strip.
TABS.newPlaylist = function () {
    TABS.edit = 'new';
    LZ.Input.start('', function (name) {
        TABS.edit = '';
        plman.ActivePlaylist = plman.CreatePlaylist(plman.PlaylistCount, name);
    }, function () {
        TABS.edit = '';
    });
};

TABS.rename = function (guid) {
    var idx = plman.FindByGUID(guid);
    if (idx < 0) return;
    var name = plman.GetPlaylistName(idx);
    TABS.edit = guid;
    LZ.Input.start(name, function (text) {
        TABS.edit = '';
        var i = plman.FindByGUID(guid);
        if (i >= 0 && text !== name) plman.RenamePlaylist(i, text);
    }, function () {
        TABS.edit = '';
    });
};

TABS.menu = function (guid, x, y) {
    var idx = plman.FindByGUID(guid);
    if (idx < 0) return;
    var m = window.CreatePopupMenu();
    m.AppendMenuItem(TABS.list.length > 1 ? 0 : 1, 1, LZ.t('tabs.close'));        // (the open playlist always has its tab)
    m.AppendMenuItem(TABS.list.length > 1 ? 0 : 1, 2, LZ.t('tabs.closeOthers'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(plman.IsPlaylistLocked(idx) ? 1 : 0, 3, LZ.t('pl.rename'));
    m.AppendMenuItem(0, 4, LZ.t('pl.new'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id === 1) {
        TABS.close(guid);
    } else if (id === 2) {
        TABS.list = [guid];
        plman.ActivePlaylist = idx;
        TABS.sync();
        TABS.save();
        window.Repaint();
    } else if (id === 3) {
        TABS.rename(guid);
    } else if (id === 4) {
        TABS.newPlaylist();
    }
};

TABS.ROOM = 300;            // points the playlist under the strip needs to be of use
function on_size() {
    TABS.w = window.Width;
    TABS.h = window.Height;
    LZ.reportRoom(TABS.ROOM);
}
LZ.on('notify', function (name) {
    if (name === 'roomPing') LZ.reportRoom(TABS.ROOM);
});

TABS.paint = function (gr) {
    var c = LZ.c, s = LZ.s, w = TABS.w, h = TABS.h;
    TABS.hit.reset();
    gr.Clear(c.bg);
    // header of the playlist card: rounded top with a border, like the other cards;
    // the playlist below and the footer panel continue it
    var top = s(6);
    gr.PushLayer(0, top, w, h - top);
    LZ.rrect(gr, 0, top, w, h + s(12), s(8), c.header, c.border);
    gr.PopLayer();
    gr.DrawLine(0, h - 0.5, w, h - 0.5, 1, c.border);
    LZ.dot(gr, s(18), top + (h - top) / 2, s(3.5), c.green);

    var ap = plman.ActivePlaylist, playing = fb.IsPlaying ? plman.PlayingPlaylist : -1;
    var x = s(32), th = s(28), ty = top + Math.round((h - top - th) / 2);
    var addW = s(30), maxX = w - addW - s(12);
    var naming = TABS.edit === 'new' && LZ.Input.on, fieldW = s(190);
    if (naming) maxX -= fieldW;
    var n = TABS.list.length;
    // tabs share the width; names are trimmed when there are many
    var tw = n ? Math.max(s(70), Math.min(s(190), Math.floor((maxX - x) / n) - s(4))) : 0;
    for (var i = 0; i < n; i++) {
        if (x + tw > maxX) break;
        var guid = TABS.list[i], idx = plman.FindByGUID(guid);
        if (idx < 0) continue;
        if (TABS.edit === guid && LZ.Input.on) {
            LZ.Input.draw(gr, x, ty, tw, th);
            x += tw + s(4);
            continue;
        }
        var id = 'tab' + i, on = idx === ap, hov = TABS.hit.hover === id, drop = TABS.dropTarget === idx;
        var raw = plman.GetPlaylistName(idx);
        var view = /^[\u25C6\u25B6]\s*/.test(raw), name = raw.replace(/^[\u25C6\u25B6]\s*/, '');
        if (on) LZ.rrect(gr, x, ty, tw, th, s(7), c.panel, c.border);
        else if (drop) LZ.rrect(gr, x, ty, tw, th, s(7), c.blueBg, c.blueBd);
        else if (hov) LZ.rrect(gr, x, ty, tw, th, s(7), c.hover, null);
        var col = on ? c.strong : (hov ? c.text : c.muted);
        var tx = x + s(10), textW = tw - s(20);
        if (idx === playing) {
            // static equaliser mark on the playlist that is playing
            var eb = ty + th / 2 + s(5);
            gr.FillRectangle(tx, eb - s(6), s(2), s(6), c.green);
            gr.FillRectangle(tx + s(4), eb - s(11), s(2), s(11), c.green);
            gr.FillRectangle(tx + s(8), eb - s(8), s(2), s(8), c.green);
            tx += s(16);
            textW -= s(16);
        } else if (view) {
            LZ.icon(gr, LZ.I.album, 9, on ? c.green : c.muted, tx - s(3), ty, s(16), th);
            tx += s(16);
            textW -= s(16);
        }
        LZ.text(gr, name, on ? LZ.F.strong : LZ.F.nav, col, tx, ty, textW, th, 0);
        TABS.hit.add(id, x, ty, tw, th, {
            click: (function (k) { return function () { plman.ActivePlaylist = k; }; })(idx),
            right: (function (g) { return function (mx, my) { TABS.menu(g, mx, my); }; })(guid),
            middle: (function (g) { return function () { TABS.close(g); }; })(guid),
            dbl: (function (g) { return function () { TABS.rename(g); }; })(guid),
            tip: raw + '  (' + LZ.num(plman.GetPlaylistItemCount(idx)) + ')',
            playlist: idx
        });
        x += tw + s(4);
    }
    if (naming) {
        LZ.Input.draw(gr, x + s(2), ty, fieldW - s(8), th);
        return;
    }
    // new playlist
    var ax = Math.min(x + s(2), w - addW - s(8)), ah = TABS.hit.hover === 'add';
    if (ah) LZ.rrect(gr, ax, ty, addW, th, s(7), c.hover, null);
    LZ.icon(gr, LZ.I.add, 10, ah ? c.strong : c.muted, ax, ty, addW, th);
    TABS.hit.add('add', ax, ty, addW, th, { click: TABS.newPlaylist, tip: LZ.t('pl.new') });
};
function on_paint(gr) {
    TABS.paint(gr);
    LZ.Kbd.ring(gr, TABS.hit);        // the keyboard cursor, over everything
}

// ---------------------------------------------------------------- mouse

function on_mouse_move(x, y) {
    if (TABS.hit.move(x, y)) window.Repaint();
}

function on_mouse_leave() {
    if (TABS.hit.leave()) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    TABS.hit.click(x, y);
}

function on_mouse_lbtn_dblclk(x, y) {
    TABS.hit.click(x, y, 'dbl');
}

function on_mouse_mbtn_up(x, y) {
    TABS.hit.click(x, y, 'middle');
}

function on_mouse_rbtn_up(x, y) {
    if (!TABS.hit.click(x, y, 'right')) {
        var m = window.CreatePopupMenu();
        m.AppendMenuItem(0, 1, LZ.t('pl.new'));
        m.AppendMenuSeparator();
        m.AppendMenuItem(0, 2, LZ.t('settings.title'));
        var id = m.TrackPopupMenu(x, y);
        m.Dispose();
        if (id === 1) TABS.newPlaylist();
        else if (id === 2) LZ.settingsMenu(x, y);
    }
    return true;
}

// Dropping tracks on a tab adds them to that playlist.
TABS.dropIndex = function (x, y) {
    var r = TABS.hit.find(x, y);
    if (!r || r.playlist === undefined) return -1;
    var idx = r.playlist;
    return !plman.IsAutoPlaylist(idx) && !(plman.GetPlaylistLockFilterMask(idx) & 1) ? idx : -1;
};

function on_drag_over(action, x, y) {
    var idx = TABS.dropIndex(x, y);
    action.Effect = idx >= 0 ? 1 : 0;
    if (idx !== TABS.dropTarget) {
        TABS.dropTarget = idx;
        window.Repaint();
    }
}

function on_drag_leave() {
    TABS.dropTarget = -1;
    window.Repaint();
}

function on_drag_drop(action, x, y) {
    var idx = TABS.dropIndex(x, y);
    TABS.dropTarget = -1;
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

function on_playlist_switch() {
    TABS.sync();
    window.Repaint();
}

function on_playlists_changed() {
    TABS.sync();
    window.Repaint();
}

function on_playback_new_track() {
    window.Repaint();
}

function on_playback_stop(reason) {
    if (reason !== 2) window.Repaint();
}

TABS.load();
TABS.sync();
