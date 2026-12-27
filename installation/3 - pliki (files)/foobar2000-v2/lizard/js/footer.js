// lizard for foobar2000 - playlist footer panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Closes the playlist "card" at the bottom (rounded corners and border, like the
// other lizard panels) and shows what the hidden status bar used to show: how
// many tracks the playlist has, how long it is, and the same for the selection.
// Numbers are refreshed a moment after the last change, never on a timer.

var FT = {
    w: 0,
    h: 0,
    count: 0,
    seconds: 0,
    selCount: 0,
    selSeconds: 0,
    timer: 0
};

window.MinHeight = window.MaxHeight = LZ.s(34);

FT.length = function (sec) {
    sec = Math.round(sec);
    if (sec >= 86400) return LZ.t('foot.days', Math.floor(sec / 86400), Math.floor((sec % 86400) / 3600));
    return LZ.dur(sec);
};

FT.update = function () {
    FT.timer = 0;
    var ap = plman.ActivePlaylist;
    FT.count = FT.seconds = FT.selCount = FT.selSeconds = 0;
    if (ap >= 0 && ap < plman.PlaylistCount) {
        var items = plman.GetPlaylistItems(ap);
        FT.count = items.Count;
        FT.seconds = FT.count ? items.CalcTotalDuration() : 0;
        items.Dispose();
        var sel = plman.GetPlaylistSelectedItems(ap);
        FT.selCount = sel.Count;
        FT.selSeconds = FT.selCount > 1 ? sel.CalcTotalDuration() : 0;
        sel.Dispose();
    }
    window.Repaint();
};

// Many changes arrive in bursts (a library scan refreshing an autoplaylist,
// dragging a selection): wait until they stop.
FT.later = function () {
    if (FT.timer) window.ClearTimeout(FT.timer);
    FT.timer = window.SetTimeout(FT.update, 350);
};

function on_size() {
    FT.w = window.Width;
    FT.h = window.Height;
}

function on_paint(gr) {
    var c = LZ.c, s = LZ.s, w = FT.w, h = FT.h, gap = s(6), ch = h - gap;
    gr.Clear(c.bg);
    // bottom of the playlist card: rounded corners and border, top edge open
    gr.PushLayer(0, 0, w, ch);
    LZ.rrect(gr, 0, -s(12), w, ch + s(12), s(8), c.header, c.border);
    gr.PopLayer();
    gr.DrawLine(1, 0.5, w - 1, 0.5, 1, c.border);
    var x = s(16), tw = w - s(32);
    if (!FT.count) {
        LZ.text(gr, LZ.t('foot.empty'), LZ.F.small, c.muted, x, 0, tw, ch, 0);
        return;
    }
    var left = LZ.t('foot.tracks', LZ.num(FT.count)) + '   \u00B7   ' + LZ.t('foot.time', FT.length(FT.seconds));
    // the selection on the right takes what it needs (up to half); the playlist on the left gets the rest
    var right = FT.selCount > 1 ? LZ.t('foot.selected', LZ.num(FT.selCount)) + '   \u00B7   ' + FT.length(FT.selSeconds) : '';
    var rw = right ? Math.min(Math.ceil(LZ.width(right, LZ.F.small)) + s(4), Math.floor(tw / 2)) : 0, lw = tw - rw - (rw ? s(12) : 0);
    if (lw > 0) LZ.text(gr, left, LZ.F.small, c.muted, x, 0, lw, ch, 0);
    if (rw > s(30)) LZ.text(gr, right, LZ.F.small, c.greenTx, x + tw - rw, 0, rw, ch, 1);
}

function on_mouse_rbtn_up(x, y) {
    LZ.settingsMenu(x, y);
    return true;
}

function on_playlist_switch() {
    FT.later();
}

function on_playlists_changed() {
    FT.later();
}

function on_playlist_items_added(playlistIndex) {
    if (playlistIndex === plman.ActivePlaylist) FT.later();
}

function on_playlist_items_removed(playlistIndex) {
    if (playlistIndex === plman.ActivePlaylist) FT.later();
}

function on_playlist_items_selection_change() {
    FT.later();
}

FT.update();
