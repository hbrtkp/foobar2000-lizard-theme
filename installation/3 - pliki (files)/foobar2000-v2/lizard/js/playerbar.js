// lizard for foobar2000 - player bar panel
// Author: Hubert Kapuscinski. Copyright (c) 2026 Hubert Kapuscinski. All rights reserved.
// Track, transport controls, seekbar, output device and volume.
// This panel also writes the local play log (plays and skips) used by the
// statistics panel and starts the track change notification. The heart opens the
// add-to-playlist picker (drawn by the Now playing panel). Use only ONE player bar per layout so plays are logged once.

var PB = {
    hit: new LZ.Hit(),
    w: 0,
    h: 0,
    info: null,
    seek: { x: 0, y: 0, w: 0, h: 0, drag: false, pos: 0 },
    vol: { x: 0, y: 0, w: 0, h: 0, drag: false },
    timeRect: null,
    session: null,
    toastTimer: 0,
    flash: '',
    flashTimer: 0,
    pickTimer: 0,
    pickOpen: false,
    queueAdvance: false,
    logMonth: '',
    logText: ''
};

LZ.setHeight(LZ.s(110));

// While the search fills the window the player bar steps aside.
LZ.on('notify', function (name, info) {
    if (name === 'sizePing') LZ.reportSize('bar');
    if (name !== 'searchOpen') return;
    if (info === '1') LZ.setHeight(0, 1);
    else LZ.setHeight(LZ.s(110));
});

PB.refresh = function () {
    PB.info = LZ.trackInfo(fb.GetNowPlaying());
    window.Repaint();
};

// ---------------------------------------------------------------- volume mapping

// (the curve of the slider is shared with the keys: LZ.volToPos, LZ.posToVol in core.js)
PB.volToPos = LZ.volToPos;
PB.posToVol = LZ.posToVol;

// ---------------------------------------------------------------- play log

PB.logPath = function (month) {
    return LZ.dataDir + 'plays\\' + month + '.tsv';
};

PB.sessionPath = LZ.dataDir + 'session.json';
PB.SESSION_SHAPE = { key: 's', ts: 'n', listened: 'n', length: 'n', saved: 'n', paused: 'b' };

PB.trackKey = function (handle) {
    return LZ.tf('%path%|%subsong%').EvalWithMetadb(handle);
};

PB.newSession = function (handle) {
    var meta = LZ.tf('$if2(%artist%,?)\t%title%\t%album%\t$meta(genre,0)\t$if2(%album artist%,%artist%)').EvalWithMetadb(handle);
    return { handle: handle, key: PB.trackKey(handle), ts: utils.Now(), listened: 0, length: handle.Length, meta: meta, lastPos: 0 };
};

// ---------------------------------------------------------------- counting plays

// "Plays" is lizard's own number: a track counts as played when it was heard to its
// end. (foo_playcount adds a play after the first minute, so tracks that were only
// started would count as well.) The number lives in the playback statistics of
// JScript Panel 3 (%jsp3_playcount%), next to the date of the first and the last
// full play.
PB.heardAll = function (listened, lastPos, length) {
    if (!(length > 0)) return false;
    var slack = Math.max(3, length * 0.03);      // the last moments of a track, and the tick that may be missed at its end
    return listened >= length - slack && lastPos >= length - slack;
};

PB.countPlay = function (handle, firstTs) {
    if (!handle) return;
    var cur = parseInt(LZ.tf('$if2(%jsp3_playcount%,0)').EvalWithMetadb(handle), 10) || 0;
    handle.SetPlaycount(cur + 1);
    if (!LZ.trim(LZ.tf('[%jsp3_first_played%]').EvalWithMetadb(handle))) handle.SetFirstPlayed(firstTs || utils.Now());
    handle.SetLastPlayed(utils.Now());
    var hl = fb.CreateHandleList(handle);
    hl.RefreshStats();
    hl.Dispose();
    LZ.Side.played(handle);         // History: this track is the newest entry now
};

PB.stampOf = LZ.stampOf;

// Once: the numbers foo_playcount has collected so far become the starting point of
// lizard's counter, so nothing that was played before is lost - and so do its dates
// (first played, last played), which History is made of. Done on the side, a few
// thousand tracks at a time; if the panel is rebuilt in between it starts again
// (a track that already has its number or date is left alone). The ratings follow
// the same way: the stars are kept in the same record as the plays now.
PB.importPlays = function () {
    if (LZ.cfg.playsV >= 3 || !fb.IsLibraryEnabled()) return;
    if (fb.IsLibraryInitialised && !fb.IsLibraryInitialised()) {
        window.SetTimeout(PB.importPlays, 5000);
        return;
    }
    // what is still to be taken over: 1 the numbers, 2 the dates, 3 the ratings
    var counts = LZ.cfg.playsV < 1, dates = LZ.cfg.playsV < 2;
    var done = function () {
        LZ.cfg.playsV = 3;
        LZ.saveCfg();
        // a History list made before the dates were there: once more, from the library
        if (dates) LZ.Side.rebuild('history');
    };
    if (!fb.CheckComponent('foo_playcount')) {
        done();
        return;
    }
    var rest = fb.GetLibraryItems(), tf = LZ.tf('$if2(%play_count%,0)\t$if2(%jsp3_playcount%,0)\t[%last_played%]\t[%jsp3_last_played%]\t[%first_played%]\t[%jsp3_first_played%]\t[%rating%]\t[%jsp3_rating%]');
    var step = function () {
        var n = Math.min(4000, rest.Count);
        if (n > 0) {
            var part = rest.Take(n), vals = tf.EvalWithMetadbs(part).toArray(), changed = fb.CreateHandleList();
            for (var i = 0; i < vals.length; i++) {
                var v = vals[i].split('\t'), old = parseInt(v[0], 10) || 0, mine = parseInt(v[1], 10) || 0;
                // a date of JScript Panel's own (it begins with the year) is never replaced
                var last = dates && !/^\d/.test(v[3] || '') ? PB.stampOf(v[2]) : 0, first = dates && !/^\d/.test(v[5] || '') ? PB.stampOf(v[4]) : 0;
                var wantCount = counts && old > mine;
                // a rating is taken over where there is none yet
                var stars = !(parseInt(v[7], 10) > 0) ? Math.min(5, parseInt(v[6], 10) || 0) : 0;
                if (!wantCount && !last && !first && !stars) continue;
                var h = part.GetItem(i), did = false;
                // tracks with the same artist and title share one record: look again before writing
                var cur = LZ.tf('$if2(%jsp3_playcount%,0)\t[%jsp3_last_played%]\t[%jsp3_first_played%]\t[%jsp3_rating%]').EvalWithMetadb(h).split('\t');
                if (stars && !(parseInt(cur[3], 10) > 0)) {
                    h.SetRating(stars);
                    did = true;
                }
                if (wantCount && (parseInt(cur[0], 10) || 0) < old) {
                    h.SetPlaycount(old);
                    did = true;
                }
                if (last && !/^\d/.test(cur[1] || '')) {
                    h.SetLastPlayed(last);
                    did = true;
                }
                if (first && !/^\d/.test(cur[2] || '')) {
                    h.SetFirstPlayed(first);
                    did = true;
                }
                if (did) changed.AddItem(h);
                h.Dispose();
            }
            if (changed.Count) changed.RefreshStats();
            changed.Dispose();
            part.Dispose();
            var next = rest.Drop(n);
            rest.Dispose();
            rest = next;
        }
        if (rest.Count > 0) {
            PB.importTimer = window.SetTimeout(step, 40);
        } else {
            rest.Dispose();
            rest = null;
            PB.importTimer = 0;
            done();
        }
    };
    PB.importTimer = window.SetTimeout(step, 50);
};
PB.importTimer = 0;

// A new track replaced the previous one: that is the only moment a skip can be logged.
PB.startSession = function (handle) {
    PB.finishSession(true);
    if (handle) PB.session = PB.newSession(handle);
};

PB.finishSession = function (replaced) {
    var s = PB.session;
    PB.session = null;
    if (!s) return;
    var full = PB.heardAll(s.listened, s.lastPos || 0, s.length);
    if (full) PB.countPlay(s.handle, s.ts);
    PB.logSession(s, replaced, full);
};

// The log the statistics are made of goes by the same rule as the Plays counter: a play is a track
// heard to its end (full says so). A skip is logged when another track replaced this one before its
// half (or before four minutes), after at least 3 seconds of a track of half a minute or more;
// stopping, closing foobar2000 or switching the layout is never a skip. What lies in between - more
// than half, not the end - is neither, and is not written down.
// (Until 1.1.3 the log counted a play from the half of the track on; the lines written then stay as they are.)
PB.logSession = function (s, replaced, full) {
    var played = !!full;
    var skipped = !played && replaced && s.length >= 30 && s.listened >= 3 && s.listened < Math.min(s.length * 0.5, 240);
    if (!played && !skipped) return;
    var line = [s.ts, Math.round(s.listened), Math.round(s.length), played ? 0 : 1].join('\t') + '\t' +
        s.meta.split('\t').map(LZ.clean).join('\t');
    var d = new Date(s.ts * 1000);
    var month = d.getFullYear() + '-' + LZ.pad2(d.getMonth() + 1);
    if (month !== PB.logMonth) {
        utils.CreateFolder(LZ.dataDir + 'plays\\');
        PB.logMonth = month;
        PB.logText = LZ.readText(PB.logPath(month)).replace(/\r\n?/g, '\n');
        if (PB.logText && PB.logText.charAt(PB.logText.length - 1) !== '\n') PB.logText += '\n';
    }
    PB.logText += line + '\n';
    utils.WriteTextFile(PB.logPath(month), PB.logText);
    if (!played && s.handle) {
        // also keep a skip counter on the track so playlists can show %jsp3_skipcount%
        var cur = parseInt(LZ.tf('%jsp3_skipcount%').EvalWithMetadb(s.handle), 10) || 0;
        s.handle.SetSkipcount(cur + 1);
        var hl = fb.CreateHandleList(s.handle);
        hl.RefreshStats();
        hl.Dispose();
    }
    LZ.notify('play', line);
};

// The panel is recreated when the Columns UI layout changes (for example when
// Statistics is opened) and when foobar2000 closes. The running session is put
// aside and picked up again by the next player bar, so the track is counted once.
PB.saveSession = function () {
    var s = PB.session;
    PB.session = null;
    if (!s) return;
    LZ.writeJSON(PB.sessionPath, { key: s.key, ts: s.ts, listened: s.listened, length: s.length, meta: s.meta, saved: utils.Now(), paused: fb.IsPaused,
        lastPos: s.lastPos || 0 });
};

PB.restoreSession = function () {
    var saved = LZ.readShaped(PB.sessionPath, PB.SESSION_SHAPE, null);
    if (utils.IsFile(PB.sessionPath)) utils.RemovePath(PB.sessionPath);
    var np = fb.IsPlaying ? fb.GetNowPlaying() : null;
    if (saved && saved.key && np && PB.trackKey(np) === saved.key) {
        // same track is still playing: continue counting (plus the moment in between)
        var gap = utils.Now() - saved.saved;
        PB.session = PB.newSession(np);
        PB.session.ts = saved.ts;
        PB.session.listened = saved.listened + (!saved.paused && gap > 0 && gap <= 5 ? gap : 0);
        PB.session.lastPos = saved.lastPos || 0;
        return;
    }
    if (saved && saved.key) {
        // the track ended while no player bar was there (a change of layout): if it was heard out, it counts
        var extra = !saved.paused ? LZ.clamp(utils.Now() - saved.saved, 0, 5) : 0;
        var heard = PB.heardAll(saved.listened + extra, (saved.lastPos || 0) + extra, saved.length);
        if (heard) {
            var cut = saved.key.lastIndexOf('|');
            PB.countPlay(LZ.Queue.handle({ path: saved.key.substr(0, cut), id: saved.key }), saved.ts);
        }
        PB.logSession({ handle: null, ts: saved.ts, listened: saved.listened, length: saved.length, meta: saved.meta || '' }, false, heard);
    }
    if (np) PB.session = PB.newSession(np);
};

// ---------------------------------------------------------------- waveform seekbar

// A script panel can only see the audio that is playing right now, so the
// waveform cannot be read from the file in advance. Instead it is learned while
// you listen: five times a second the level of the current moment is noted,
// and the result is kept in data\waves\ so the next time the track shows its
// whole shape straight away. Parts that were never heard stay as a thin line.
PB.WN = 300;            // number of slices a track is divided into
PB.wave = null;
PB.waveTimer = 0;

PB.hash = LZ.hash;

PB.loadWave = function () {
    PB.saveWave();
    PB.wave = null;
    var ses = PB.session;
    if (!LZ.cfg.waveform || !ses || !(ses.length > 0)) return;
    var key = ses.key + '|' + Math.round(ses.length), h = PB.hash(key), i;
    // lo / mid: the share of bass and of the mids in each slice (-1: not known; the rest is highs)
    var w = { key: key, dir: LZ.dataDir + 'waves\\' + h.substr(0, 2) + '\\', peak: [], rms: [], cnt: [], lo: [], mid: [], bcnt: [], dirty: false, rev: 0 };
    w.file = w.dir + h + '.txt';
    for (i = 0; i < PB.WN; i++) {
        w.peak.push(-1);
        w.rms.push(0);
        w.cnt.push(0);
        w.lo.push(-1);
        w.mid.push(-1);
        w.bcnt.push(0);
    }
    var lines = LZ.readLines(w.file);
    if (lines[0] === key && lines[1] && lines[1].length >= PB.WN * 2) {
        for (i = 0; i < PB.WN; i++) {
            var a = parseInt(lines[1].charAt(i * 2), 36), b = parseInt(lines[1].charAt(i * 2 + 1), 36);
            if (isNaN(a) || isNaN(b)) continue;
            w.peak[i] = a / 35;
            w.rms[i] = b / 35;
            w.cnt[i] = 4;
        }
        // third line (since 1.25): the bands. Files from before have none and are drawn in one colour.
        if (lines[2] && lines[2].length >= PB.WN * 2) {
            for (i = 0; i < PB.WN; i++) {
                var lo = parseInt(lines[2].charAt(i * 2), 36), md = parseInt(lines[2].charAt(i * 2 + 1), 36);
                if (isNaN(lo) || isNaN(md) || w.peak[i] < 0) continue;
                w.lo[i] = lo / 35;
                w.mid[i] = md / 35;
                w.bcnt[i] = 4;
            }
        }
    }
    PB.wave = w;
};

PB.saveWave = function () {
    var w = PB.wave;
    if (!w || !w.dirty) return;
    var known = 0, out = '', bands = '', i;
    for (i = 0; i < PB.WN; i++) {
        if (w.peak[i] < 0) {
            out += '--';
        } else {
            known++;
            out += Math.round(LZ.clamp(w.peak[i], 0, 1) * 35).toString(36) + Math.round(LZ.clamp(w.rms[i], 0, 1) * 35).toString(36);
        }
        bands += w.lo[i] < 0 || w.peak[i] < 0 ? '--' : Math.round(LZ.clamp(w.lo[i], 0, 1) * 35).toString(36) + Math.round(LZ.clamp(w.mid[i], 0, 1) * 35).toString(36);
    }
    w.dirty = false;
    // a few seconds are enough: the panel is rebuilt on every layout switch and
    // must find again what was heard so far
    if (known < 3) return;
    utils.CreateFolder(LZ.dataDir + 'waves\\');
    utils.CreateFolder(w.dir);
    utils.WriteTextFile(w.file, w.key + '\n' + out + '\n' + bands);
};

// Low-pass at 250 Hz and high-pass at 4 kHz (Butterworth, second order) for a sample rate; worked out once per rate.
PB.filterCache = LZ.dict();
PB.bandFilters = function (sr) {
    if (PB.filterCache[sr]) return PB.filterCache[sr];
    var make = function (freq, high) {
        var w0 = 2 * Math.PI * Math.min(freq, sr * 0.45) / sr, cs = Math.cos(w0), al = Math.sin(w0) / (2 * 0.7071), a0 = 1 + al;
        var b = high ? [(1 + cs) / 2, -(1 + cs), (1 + cs) / 2] : [(1 - cs) / 2, 1 - cs, (1 - cs) / 2];
        return { b: [b[0] / a0, b[1] / a0, b[2] / a0], a: [-2 * cs / a0, (1 - al) / a0] };
    };
    var lo = make(250, false), hi = make(4000, true);
    return (PB.filterCache[sr] = { lb: lo.b, la: lo.a, hb: hi.b, ha: hi.a });
};

PB.sampleWave = function () {
    var w = PB.wave;
    if (!w || !fb.IsPlaying || fb.IsPaused) return;
    var len = fb.PlaybackLength;
    if (!(len > 0)) return;
    var chunk = fb.GetAudioChunk(0.05);
    if (!chunk) return;
    var data = chunk.Data.toArray(), n = data.length;
    if (!n) return;
    // about 500 samples are plenty to judge the level of 50 ms of audio
    var step = Math.max(1, Math.floor(n / 500)), peak = 0, sum = 0, cnt = 0;
    for (var i = 0; i < n; i += step) {
        var v = data[i];
        if (v < 0) v = -v;
        if (v > peak) peak = v;
        sum += v * v;
        cnt++;
    }
    // square roots make quiet passages visible (kept between 0 and 1)
    var p = Math.sqrt(Math.min(1, peak)), r = Math.sqrt(Math.min(1, Math.sqrt(sum / cnt)));
    var b = LZ.clamp(Math.floor(fb.PlaybackTime / len * PB.WN), 0, PB.WN - 1);
    // Bands: the first channel goes through two filters (second order): what is below
    // about 250 Hz is bass, what is above about 4 kHz is highs, the rest are the mids.
    // The ear hears highs at far lower levels than bass, so the three are weighed
    // before their shares are taken (a typical recording comes out about a third each).
    var ch = Math.max(1, chunk.ChannelCount || 1), sr = chunk.SampleRate || 44100;
    var F = PB.bandFilters(sr), lb = F.lb, la = F.la, hb = F.hb, ha = F.ha;
    var x1 = 0, x2 = 0, l1 = 0, l2 = 0, h1 = 0, h2 = 0, eL = 0, eH = 0, eT = 0;
    for (i = 0; i < n; i += ch) {
        var x = data[i];
        var yl = lb[0] * x + lb[1] * x1 + lb[2] * x2 - la[0] * l1 - la[1] * l2;
        var yh = hb[0] * x + hb[1] * x1 + hb[2] * x2 - ha[0] * h1 - ha[1] * h2;
        x2 = x1;
        x1 = x;
        l2 = l1;
        l1 = yl;
        h2 = h1;
        h1 = yh;
        eL += yl * yl;
        eH += yh * yh;
        eT += x * x;
    }
    var vL = Math.sqrt(eL) * 0.7, vM = Math.sqrt(Math.max(0, eT - eL - eH)), vH = Math.sqrt(eH) * 2.2, vs = vL + vM + vH;
    if (vs > 1e-9) {
        var sL = vL / vs, sM = vM / vs;
        if (w.lo[b] < 0) {
            w.lo[b] = sL;
            w.mid[b] = sM;
            w.bcnt[b] = 1;
        } else {
            w.lo[b] = (w.lo[b] * w.bcnt[b] + sL) / (w.bcnt[b] + 1);
            w.mid[b] = (w.mid[b] * w.bcnt[b] + sM) / (w.bcnt[b] + 1);
            if (w.bcnt[b] < 50) w.bcnt[b]++;
        }
    }
    w.rev++;
    if (w.peak[b] < 0) {
        w.peak[b] = p;
        w.rms[b] = r;
        w.cnt[b] = 1;
    } else {
        if (p > w.peak[b]) w.peak[b] = p;
        w.rms[b] = (w.rms[b] * w.cnt[b] + r) / (w.cnt[b] + 1);
        if (w.cnt[b] < 50) w.cnt[b]++;
    }
    w.dirty = true;
    // Written down every few seconds, not only when the panel closes: the panel is
    // rebuilt on every layout switch and must find again what was heard so far.
    if (++PB.waveTicks >= 25) {
        PB.waveTicks = 0;
        PB.saveWave();
    }
};
PB.waveTicks = 0;

// The only timer of this panel; it runs just while music is playing.
PB.updateWaveTimer = function () {
    var want = !!(LZ.cfg.waveform && PB.wave && fb.IsPlaying && !fb.IsPaused);
    if (want && !PB.waveTimer) {
        PB.waveTimer = window.SetInterval(PB.sampleWave, 200);
    } else if (!want && PB.waveTimer) {
        window.ClearInterval(PB.waveTimer);
        PB.waveTimer = 0;
    }
};

// Drawn as a filled shape, like a waveform in an audio editor: a blue body
// (average level), a green band above it (peaks) and a smooth green outline.
// The part that has been played is in full colour, the rest is pale; parts never
// heard are a dotted base line. The loudest part of each track is scaled to the
// same height. Levels are smoothed over neighbouring slices and the outline is
// drawn as anti-aliased line segments, so the shape has no steps.
// The track as three bands on top of each other: bass at the bottom, the mids above
// it, the highs on top; together they are as high as the track is loud. The picture
// is drawn as vector shapes (smooth curves, soft gradients, clean edges) once and
// reused; it is made again when more of the track is known, at most every second or
// so. Left of the playhead the full colours are shown, right of it the pale ones.
PB.waveShape = function (w, h) {
    var s = LZ.s, wv = PB.wave, N = PB.WN, i, k;
    var kernel = [1, 3, 5, 6, 5, 3, 1], tot = [], lo = [], mid = [], top = 0;
    for (i = 0; i < N; i++) {
        if (wv.peak[i] < 0) {
            tot.push(-1);
            lo.push(0);
            mid.push(0);
            continue;
        }
        var sum = 0, sumP = 0, wsum = 0, sl = 0, sm = 0, bsum = 0;
        for (var d = -3; d <= 3; d++) {
            var j = i + d;
            if (j < 0 || j >= N || wv.peak[j] < 0) continue;
            var kw = kernel[d + 3];
            sum += wv.rms[j] * wv.rms[j] * kw;
            sumP += wv.peak[j] * wv.peak[j] * kw;
            wsum += kw;
            if (wv.lo[j] >= 0) {
                sl += wv.lo[j] * kw;
                sm += wv.mid[j] * kw;
                bsum += kw;
            }
        }
        var body = sum / wsum, crest = sumP / wsum;
        // loudness with a little of the peaks on top
        tot.push(body + 0.22 * LZ.clamp(crest - body, 0, 1));
        // a slice whose bands are not known (learned before 1.25) is all "mids": one colour
        lo.push(bsum ? sl / bsum : 0);
        mid.push(bsum ? sm / bsum : 1);
        if (tot[i] > top) top = tot[i];
    }
    var gain = top > 0 ? 1 / top : 1, step = s(3), cols = Math.max(2, Math.floor(w / step) + 1), pts = [];
    for (k = 0; k < cols; k++) {
        var pos = k * (N - 1) / (cols - 1), i0 = Math.min(N - 1, Math.floor(pos)), i1 = Math.min(N - 1, i0 + 1), t = pos - i0;
        var a = tot[i0], b2 = tot[i1];
        if (a < 0 && b2 < 0) {
            pts.push(null);
            continue;
        }
        if (a < 0) t = 1;
        else if (b2 < 0) t = 0;
        var lv = (a < 0 ? 0 : a) * (1 - t) + (b2 < 0 ? 0 : b2) * t;
        var hgt = LZ.clamp(Math.pow(lv * gain, 0.8) * 0.94, 0.07, 0.97) * h;
        var pl = lo[i0] * (1 - t) + lo[i1] * t, pm = mid[i0] * (1 - t) + mid[i1] * t;
        // bass and mids never vanish completely, so every band keeps a visible edge
        pl = LZ.clamp(pl, 0, 0.9);
        pm = LZ.clamp(pm, 0, 1 - pl);
        pts.push({ x: Math.min(w, k * step), top: h - hgt, mid: h - hgt * (pl + pm), low: h - hgt * pl });
    }
    return pts;
};

// A smooth curve through points (Catmull-Rom as cubic Beziers), as SVG path text.
PB.curve = function (pts, key, reverse) {
    var n = pts.length, out = '', f = function (v) { return Math.round(v * 10) / 10; };
    var at = function (i) { return pts[Math.max(0, Math.min(n - 1, i))]; };
    var order = [], i;
    for (i = 0; i < n; i++) order.push(reverse ? n - 1 - i : i);
    for (i = 0; i < n - 1; i++) {
        var p0 = at(order[Math.max(0, i - 1)]), p1 = at(order[i]), p2 = at(order[i + 1]), p3 = at(order[Math.min(n - 1, i + 2)]);
        var c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1[key] + (p2[key] - p0[key]) / 6;
        var c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2[key] - (p3[key] - p1[key]) / 6;
        out += 'C' + f(c1x) + ' ' + f(c1y) + ' ' + f(c2x) + ' ' + f(c2y) + ' ' + f(p2.x) + ' ' + f(p2[key]);
    }
    return out;
};

// The colours of the three bands in their full and their pale form.
PB.bandColours = function (pale) {
    var c = LZ.c, mixp = function (col, t) { return LZ.toHex(LZ.mix(c.panel, col, t)); };
    var hi = c.green, mid = c.blue, lo = LZ.mix(c.red, c.orange, 0.3);
    if (pale) return { hi: [mixp(hi, 0.30), mixp(hi, 0.20), mixp(hi, 0.42)], mid: [mixp(mid, 0.32), mixp(mid, 0.22), mixp(mid, 0.44)], lo: [mixp(lo, 0.34), mixp(lo, 0.24), mixp(lo, 0.46)] };
    return { hi: [mixp(hi, 0.92), mixp(hi, 0.62), LZ.toHex(hi)], mid: [mixp(mid, 0.96), mixp(mid, 0.70), LZ.toHex(mid)], lo: [mixp(lo, 0.98), mixp(lo, 0.74), LZ.toHex(lo)] };
};

PB.waveSvg = function (w, h, pts, pale) {
    var col = PB.bandColours(pale), runs = [], run = null, k, body = '', f = function (v) { return Math.round(v * 10) / 10; };
    for (k = 0; k < pts.length; k++) {
        if (pts[k]) {
            if (!run) runs.push(run = []);
            run.push(pts[k]);
        } else {
            run = null;
        }
    }
    var defs = '', names = ['hi', 'mid', 'lo'];
    for (k = 0; k < 3; k++) {
        defs += '<linearGradient id="g' + names[k] + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + col[names[k]][0] + '"/><stop offset="1" stop-color="' + col[names[k]][1] + '"/></linearGradient>';
    }
    var lw = Math.max(1, LZ.s(1.3));
    for (var r = 0; r < runs.length; r++) {
        var p = runs[r], n = p.length;
        if (n < 2) continue;
        var first = p[0], last = p[n - 1];
        // each band is the area between its own upper edge and the edge of the band below
        var edges = [['top', 'mid', 'hi'], ['mid', 'low', 'mid'], ['low', null, 'lo']];
        for (k = 0; k < 3; k++) {
            var up = edges[k][0], down = edges[k][1], name = edges[k][2];
            var d = 'M' + f(first.x) + ' ' + f(first[up]) + PB.curve(p, up, false);
            if (down) d += 'L' + f(last.x) + ' ' + f(last[down]) + PB.curve(p, down, true);
            else d += 'L' + f(last.x) + ' ' + h + 'L' + f(first.x) + ' ' + h;
            body += '<path d="' + d + 'Z" fill="url(#g' + name + ')"/>';
        }
        // clean edges: a fine line along the top of every band
        for (k = 0; k < 3; k++) {
            body += '<path d="M' + f(first.x) + ' ' + f(first[edges[k][0]]) + PB.curve(p, edges[k][0], false) + '" fill="none" stroke="' + col[edges[k][2]][2] +
                '" stroke-width="' + lw + '" stroke-linejoin="round" stroke-linecap="round"/>';
        }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + ' ' + h + '"><defs>' + defs + '</defs>' + body + '</svg>';
};

PB.waveImg = null;      // { key, on, off, pts, at }
PB.dropWaveImg = function () {
    if (!PB.waveImg) return;
    if (PB.waveImg.on) PB.waveImg.on.Dispose();
    if (PB.waveImg.off) PB.waveImg.off.Dispose();
    PB.waveImg = null;
};

PB.paintWave = function (gr, x, y, w, h, frac) {
    var c = LZ.c, s = LZ.s, wv = PB.wave, k;
    w = Math.round(w);
    h = Math.round(h);
    var px = x + Math.round(w * LZ.clamp(frac, 0, 1)), base = y + h;
    var key = wv.key + '|' + w + '|' + h + '|' + LZ.toHex(c.panel) + LZ.toHex(c.green), now = new Date().getTime();
    var img = PB.waveImg;
    // made again when the track, the size or the colours change, or when more has been heard (not more often than every 1.2 s)
    if (!img || img.key !== key || (img.rev !== wv.rev && now - img.at > 1200)) {
        var pts = PB.waveShape(w, h), on = null, off = null;
        if (LZ.svgOK) {
            try {
                on = utils.LoadSVG(PB.waveSvg(w, h, pts, false)) || null;
                off = utils.LoadSVG(PB.waveSvg(w, h, pts, true)) || null;
            } catch (e) { LZ.oops(e, 'playerbar#1'); }
        }
        PB.dropWaveImg();
        img = PB.waveImg = { key: key, rev: wv.rev, at: now, pts: pts, on: on, off: off };
    }
    var pts2 = img.pts, step = s(3), cut = LZ.clamp(px - x, 0, w);
    // not heard yet: dotted base line
    for (k = 0; k < pts2.length - 1; k++) {
        if (pts2[k] && pts2[k + 1]) continue;
        if (k % 2 === 0) gr.FillRectangle(x + k * step, base - s(1), step, s(1), x + k * step <= px ? c.greenBd : c.faint);
    }
    if (img.on && img.off) {
        var sx = img.on.Width / w, sy = img.on.Height / h;
        if (cut > 0) gr.DrawImage(img.on, x, y, cut, h, 0, 0, cut * sx, h * sy);
        if (cut < w) gr.DrawImage(img.off, x + cut, y, w - cut, h, cut * sx, 0, (w - cut) * sx, h * sy);
    } else {
        // no vector drawing available: the same bands from plain columns
        var colOn = [LZ.mix(c.red, c.orange, 0.3), c.blue, c.green], colOff = [LZ.mix(c.panel, colOn[0], 0.3), LZ.mix(c.panel, c.blue, 0.3), LZ.mix(c.panel, c.green, 0.3)];
        for (k = 0; k < pts2.length - 1; k++) {
            var p = pts2[k], q = pts2[k + 1];
            if (!p || !q) continue;
            var cx = x + p.x, x2 = Math.min(x + w, x + q.x), cols = cx + (x2 - cx) / 2 <= px ? colOn : colOff;
            var t0 = y + (p.top + q.top) / 2, m0 = y + (p.mid + q.mid) / 2, l0 = y + (p.low + q.low) / 2;
            gr.FillRectangle(cx, l0, x2 - cx, base - l0, cols[0]);
            gr.FillRectangle(cx, m0, x2 - cx, l0 - m0, cols[1]);
            gr.FillRectangle(cx, t0, x2 - cx, m0 - t0, cols[2]);
        }
    }
    // playhead
    gr.FillRectangle(px - s(1), y - s(1), s(2), h + s(1), c.strong);
    LZ.dot(gr, px, y - s(1), s(3.5), c.strong);
};

// ---------------------------------------------------------------- playback queue bookkeeping

// A script cannot read foobar2000's queue. It is only told that the queue changed, and how
// (origin: 0 added by the user, 1 removed by the user, 2 a queued track started). lizard's own
// list of what is queued (LZ.Queue) follows from these hints:
//   * what lizard itself does it writes down at once, with a mark in the file ("own"); hints
//     that come while the mark is fresh are its own doing and are not read;
//   * "added" and "removed" otherwise mean that foobar2000's own menu was used on the selected
//     tracks. But foobar2000 says the same when it starts a track somebody chose: by default it
//     then empties its queue, and it may pass the chosen track through the queue. Read as the
//     doing of a menu, such a start put every selected track on the list. So hints are collected
//     for a moment (PB.qHint) and looked at together (PB.qSettle): with a playback command among
//     them nothing was queued, and a removal means the queue was emptied;
//   * queued tracks always play first. A track that begins by itself while the list holds
//     something, without the hint "a queued track started", proves that foobar2000's queue is
//     empty: the list is emptied as well. Whatever went wrong before, it is right again then.
PB.qHints = null;
PB.qHint = function () {
    if (!PB.qHints) PB.qHints = { adds: [], removes: [], removed: false, manual: false, advanced: false, started: false, timer: 0 };
    if (PB.qHints.timer) window.ClearTimeout(PB.qHints.timer);
    PB.qHints.timer = window.SetTimeout(PB.qSettle, 600);
    return PB.qHints;
};
PB.qSettle = function () {
    var h = PB.qHints, q = LZ.Queue.read(), n = q.items.length, i, changed = false;
    PB.qHints = null;
    if (!h) return;
    var own = utils.Now() - (q.own || 0) <= 4;
    // a track somebody chose was started (a playback command; or a track went on the queue and began at once)
    var chosen = h.manual || (h.advanced && h.adds.length > 0);
    if (chosen) {
        if (h.removed && n) {
            q.items = [];
            changed = true;
        }
    } else {
        if (h.removes.length) {
            var gone = {};
            for (i = 0; i < h.removes.length; i++) gone[h.removes[i].id] = true;
            q.items = q.items.filter(function (e) { return !gone[e.id]; });
        }
        if (h.adds.length) q.items = q.items.concat(h.adds);
        changed = q.items.length !== n || h.adds.length > 0;
    }
    // the queue moved on, but the track that began is not on the list: its first entry is the one that left
    if (PB.queueAdvance) {
        if (!chosen && q.items.length) {
            q.items.shift();
            changed = true;
        }
        PB.queueAdvance = false;
    }
    // a track began by itself and not from the queue: there is no queue (not asked while one track is repeated)
    if (h.started && !h.manual && !h.advanced && !h.removed && !h.adds.length && !own && q.items.length && plman.PlaybackOrder !== 2) {
        q.items = [];
        changed = true;
    }
    if (changed) LZ.Queue.write(q);
};
// A playback command (cmd: 1 play, 2 next, 3 previous, 4 a chosen track, 5 random, 6 resume). "Next" takes
// what is queued like a track that ends does, so it is no "somebody chose a track".
function on_playback_starting(cmd) {
    if (cmd !== 2) PB.qHint().manual = true;
}
function on_playback_queue_changed(origin) {
    PB.Sleep.soon();
    var q = LZ.Queue.read(), h;
    if (origin === 2) {
        PB.qHint().advanced = true;
        PB.queueAdvance = true;
        PB.queueTook();
        return;
    }
    if (utils.Now() - (q.own || 0) <= 4) return;   // lizard did it and has it written down already
    // foobar2000's own menu, or foobar2000 itself: what is selected is noted, the rest is decided in a moment
    var sel = fb.GetSelection(1), found = LZ.Queue.entries(sel);
    sel.Dispose();
    h = PB.qHint();
    if (origin === 0) {
        h.adds = h.adds.concat(found);
    } else {
        h.removes = h.removes.concat(found);
        h.removed = true;
    }
}

// The track that just started came from the queue: take it off the list.
PB.queueTook = function () {
    var np = fb.IsPlaying ? fb.GetNowPlaying() : null;
    if (!np) return;
    var id = LZ.tf(LZ.Queue.ID).EvalWithMetadb(np), q = LZ.Queue.read();
    for (var i = 0; i < q.items.length; i++) {
        if (q.items[i].id === id) {
            q.items.splice(i, 1);
            LZ.Queue.write(q);
            PB.queueAdvance = false;
            return;
        }
    }
};

// ---------------------------------------------------------------- actions

PB.toggleLoved = function () {
    if (!PB.info) return;
    LZ.Pick.toggleLoved(PB.info.handle);
    PB.refresh();
};

// Orders 3-6 are random / shuffle (tracks, albums, folders).
// Shuffle belongs to where you are (LZ.place), and stays there:
//   Now playing / an album page   the album
//   Albums, Folders, Artists ...  what the library browser shows
//   History, Loved                the tracks of that list
//   Queue                         what is queued, in a random order
//   a playlist on screen          that playlist
// It never puts anything into the queue. The mixed tracks become the playing list,
// so Up next shows what follows.
PB.shuffleOn = function () {
    return !!LZ.cfg.shuffle || plman.PlaybackOrder >= 3;
};

PB.toggleShuffle = function () {
    if (plman.PlaybackOrder >= 3) {
        // foobar2000's own shuffle was on: lizard's replaces it
        plman.PlaybackOrder = 0;
        LZ.cfg.shuffle = false;
    }
    LZ.cfg.shuffle = !LZ.cfg.shuffle;
    var np = fb.IsPlaying ? fb.GetNowPlaying() : null;
    if (!LZ.cfg.shuffle) {
        var was = LZ.cfg.shuffleScope;
        LZ.cfg.shuffleScope = '';
        LZ.cfg.shuffleLabel = '';
        LZ.Queue.unmix();                     // a mixed queue goes back to the order it was queued in
        if (was === 'history' || was === 'loved') {
            LZ.cfg.shuffleFrom = '';
            LZ.Play.orderSide(was);
        } else if (was !== 'queue' && !LZ.Play.unshuffle()) {
            // back to the playlist the mix came from; a mix from the library gets the album of the
            // playing track back in order (by the browser when it is on screen: it has the albums at hand)
            if (LZ.isLibraryLayout()) LZ.notify('unshuffleLibrary');
            else LZ.Play.orderAlbum();
        }
    } else {
        var place = LZ.place();
        LZ.cfg.shuffleScope = place;
        LZ.cfg.shuffleLabel = '';
        if (place === 'queue') {
            LZ.cfg.shuffleLabel = LZ.t('nav.queue');
            LZ.Queue.mix();
        } else if (place === 'history' || place === 'loved') {
            LZ.cfg.shuffleLabel = LZ.t('nav.' + place);
            if (np) LZ.Play.shuffleSide(place, np);
        } else if (place === 'lib') {
            LZ.notify('shuffleLibrary');      // the library browser knows what it shows
        } else {
            var src = fb.IsPlaying && plman.PlayingPlaylist >= 0 ? plman.PlayingPlaylist : plman.ActivePlaylist, ap = plman.ActivePlaylist;
            if (LZ.Play.isOwn(src)) {
                // lizard's own list is playing (an album from the library, an earlier mix)
                if (LZ.cfg.shuffleFrom && plman.FindByGUID(LZ.cfg.shuffleFrom) >= 0) {
                    src = plman.FindByGUID(LZ.cfg.shuffleFrom);         // mix again what it was made from
                } else if (!LZ.isStatsLayout() && ap >= 0 && !LZ.Play.isOwn(ap) && plman.GetPlaylistName(ap).charAt(0) !== '\u25C6' && plman.GetPlaylistItemCount(ap) > 0) {
                    src = ap;                                           // the playlist that is on screen
                }
            }
            if (np && LZ.Play.isOwn(src)) {
                // nothing else to go by: what is playing is mixed (the track that plays stays)
                var pool = plman.GetPlaylistItems(src);
                LZ.Play.shuffle(pool, np, plman.GetPlaylistName(src).replace(/^\u25C6\s*/, '').replace(LZ.t('play.shuffle') + ' \u00B7 ', ''), '', 'lib');
                pool.Dispose();
            } else if (np) {
                LZ.Play.shufflePlaylist(src, np);
            }
        }
        // says for a moment what is being mixed
        if (LZ.cfg.shuffleLabel) PB.say(LZ.t('play.shuffle') + '  \u00B7  ' + LZ.cfg.shuffleLabel);
    }
    LZ.saveCfg();
    window.Repaint();
};

// "Shuffle" - and, while it is on, what is being mixed.
PB.shuffleTip = function () {
    return LZ.t('tip.shuffle') + (LZ.cfg.shuffle && LZ.cfg.shuffleLabel ? '  \u00B7  ' + LZ.cfg.shuffleLabel : '');
};

PB.cycleRepeat = function () {
    var o = plman.PlaybackOrder;
    plman.PlaybackOrder = o === 1 ? 2 : (o === 2 ? 0 : 1);
};

// The list of output devices is drawn by the Now playing panel, in the look of the
// theme (a panel cannot draw outside itself, and the player bar is too low for a
// list). Where that panel is not on screen (the statistics) the Windows menu is used.
PB.outTimer = 0;
PB.outOpen = false;
PB.output = function (x, y) {
    if (PB.outTimer) window.ClearTimeout(PB.outTimer);
    PB.outTimer = window.SetTimeout(function () {
        PB.outTimer = 0;
        PB.outputMenu(x, y);
    }, 250);
    LZ.notify('outOpen');
};

PB.outputMenu = function (x, y) {
    var list = JSON.parse(fb.GetOutputDevices());
    var m = window.CreatePopupMenu(), active = 0;
    for (var i = 0; i < list.length; i++) {
        m.AppendMenuItem(0, i + 1, list[i].name);
        if (list[i].active) active = i + 1;
    }
    if (active) m.CheckMenuRadioItem(1, list.length, active);
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    if (id > 0 && id <= list.length) fb.SetOutputDevice(list[id - 1].output_id, list[id - 1].device_id);
};

PB.activeDevice = function () {
    var list = JSON.parse(fb.GetOutputDevices());
    for (var i = 0; i < list.length; i++) {
        if (list[i].active) return list[i].name;
    }
    return '';
};
PB.device = PB.activeDevice();


// ---------------------------------------------------------------- heart: add to playlist

// Short confirmation shown in place of the artist name.
PB.say = function (text) {
    PB.flash = text;
    if (PB.flashTimer) window.ClearTimeout(PB.flashTimer);
    PB.flashTimer = window.SetTimeout(function () {
        PB.flash = '';
        PB.flashTimer = 0;
        window.Repaint();
    }, 2500);
    window.Repaint();
};

// Windows menu - used only when the Now playing panel (with the lizard-styled
// picker) is not in the current layout.
PB.heartMenu = function (x, y) {
    if (!PB.info) return;
    var hd = PB.info.handle, list = LZ.Pick.targets(hd), recent = LZ.Pick.recent(list), i;
    var m = window.CreatePopupMenu();
    var label = function (t) { return t.name + '  (' + LZ.num(t.count) + ')'; };
    m.AppendMenuItem(PB.info.loved ? 8 : 0, 1, LZ.t('heart.loved'));
    m.AppendMenuSeparator();
    if (recent.length) {
        m.AppendMenuItem(1, 3, LZ.t('heart.recent'));
        for (i = 0; i < recent.length; i++) m.AppendMenuItem(recent[i].has ? 8 : 0, 500 + i, label(recent[i]));
        m.AppendMenuSeparator();
    }
    m.AppendMenuItem(1, 4, list.length ? LZ.t('heart.all') : LZ.t('heart.none'));
    for (i = 0; i < list.length; i++) {
        var brk = i > 0 && i % 30 === 0 ? 0x20 : 0;
        m.AppendMenuItem(brk | (list[i].has ? 8 : 0), 1000 + i, label(list[i]));
    }
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 2, LZ.t('heart.new'));
    var id = m.TrackPopupMenu(x, y);
    m.Dispose();
    var t = null, msg = '';
    if (id === 1) PB.toggleLoved();
    else if (id === 2) msg = LZ.Pick.newPlaylist(hd, PB.info.artist);
    else if (id >= 500 && id < 500 + recent.length) t = recent[id - 500];
    else if (id >= 1000 && id < 1000 + list.length) t = list[id - 1000];
    if (t) msg = LZ.Pick.toggle(t, hd);
    if (msg) PB.say(msg);
};

// The heart asks the Now playing panel to show the lizard picker. If no panel
// answers within a moment, the Windows menu is used instead.
PB.heart = function (x, y) {
    if (!PB.info) return;
    if (PB.pickTimer) window.ClearTimeout(PB.pickTimer);
    PB.pickTimer = window.SetTimeout(function () {
        PB.pickTimer = 0;
        PB.heartMenu(x, y);
    }, 250);
    LZ.notify('pickOpen');
};

LZ.on('notify', function (name, info) {
    if (name === 'pickAck' && PB.pickTimer) {
        window.ClearTimeout(PB.pickTimer);
        PB.pickTimer = 0;
    } else if (name === 'outAck' && PB.outTimer) {
        window.ClearTimeout(PB.outTimer);
        PB.outTimer = 0;
    } else if (name === 'outState') {
        PB.outOpen = !!info;
        window.Repaint();
    } else if (name === 'cmd') {
        // keyboard shortcuts pressed in any lizard panel
        if (info === 'shuffle') PB.toggleShuffle();
        else if (info === 'love') PB.toggleLoved();
        else if (String(info).indexOf('sleep:') === 0) PB.Sleep.cmd(String(info).substr(6));
    } else if (name === 'pickState') {
        PB.pickOpen = !!info;
        window.Repaint();
    } else if (name === 'say') {
        PB.say(String(info));
        PB.refresh();
    }
});

// ---------------------------------------------------------------- painting

function on_size() {
    PB.w = window.Width;
    PB.h = window.Height;
    LZ.reportSize('bar');
}

// x is the centre of the button. Icons are drawn with a thin line, as in the design;
// the play button is a wider green box.
PB.btn = function (gr, id, glyph, x, y, size, on, primary, action, tip) {
    var c = LZ.c, s = LZ.s, hov = PB.hit.hover === id, w = primary ? s(60) : size;
    var bx = Math.round(x - w / 2);
    if (primary) {
        LZ.rrect(gr, bx, y, w, size, s(10), hov ? LZ.mix(c.greenBg, c.green, 0.18) : c.greenBg, c.greenBd);
        LZ.icon(gr, glyph, 14, c.green, bx, y, w, size);
    } else {
        if (hov) LZ.rrect(gr, bx, y, w, size, s(8), c.hover, null);
        LZ.icon(gr, glyph, 13, on ? c.green : (hov ? c.strong : c.muted), bx, y, w, size);
    }
    PB.hit.add(id, bx, y, w, size, { click: action, tip: tip });
};

PB.paint = function (gr) {
    var c = LZ.c, s = LZ.s, w = PB.w, h = PB.h, info = PB.info;
    PB.hit.reset();
    gr.Clear(c.bg);
    var pad = s(6), x0 = pad, y0 = pad, cw = w - pad * 2, ch = h - pad * 2;
    LZ.card(gr, x0, y0, cw, ch);

    var leftW = Math.min(s(300), Math.round(cw * 0.26));
    var rightW = Math.min(s(400), Math.round(cw * 0.3));
    var midX = x0 + leftW + s(16), midW = cw - leftW - rightW - s(32);

    // ---- left: track
    var cov = s(64), lx = x0 + s(14), ly = y0 + (ch - cov) / 2;
    if (info) {
        var img = LZ.Art.get(info.handle, 64);
        if (img === undefined) LZ.noArt(gr, lx, ly, cov, cov);
        else LZ.cover(gr, img, lx, ly, cov, cov);
        var tx = lx + cov + s(12), tw = leftW - cov - s(56);
        var ty = info.genre ? ly - s(2) : ly + s(8);
        LZ.text(gr, info.title, LZ.F.strong, c.strong, tx, ty, tw, s(19), 0);
        if (PB.flash) LZ.text(gr, PB.flash, LZ.F.small, c.greenTx, tx, ty + s(19), tw + s(30), s(17), 0);
        else LZ.text(gr, info.artist, LZ.F.small, c.muted, tx, ty + s(19), tw, s(17), 0);
        if (info.genre) {
            var gw = Math.min(tw, Math.ceil(LZ.width(info.genre, LZ.F.monoS)) + s(26));
            var gy = ty + s(39);
            LZ.rrect(gr, tx, gy, gw, s(18), s(5), c.purpleBg, c.purpleBd);
            LZ.icon(gr, LZ.I.tag, 8, c.purple, tx + s(3), gy, s(16), s(18));
            LZ.text(gr, info.genre, LZ.F.monoS, c.purple, tx + s(18), gy, gw - s(22), s(18), 0);
        }
        var hx = x0 + leftW - s(30);
        var hy = y0 + (ch - s(28)) / 2;
        // the heart is gold: an outline, filled once the track is loved
        var gold = c.yellow, hovH = PB.hit.hover === 'love';
        if (PB.pickOpen) LZ.rrect(gr, hx, hy, s(28), s(28), s(7), LZ.mix(c.panel, gold, 0.16), LZ.mix(c.panel, gold, 0.6));
        else if (hovH) LZ.rrect(gr, hx, hy, s(28), s(28), s(7), c.hover, null);
        LZ.icon(gr, info.loved ? LZ.I.heartFill : LZ.I.heart, 14, gold, hx, hy, s(28), s(28), true);
        PB.hit.add('love', hx, hy, s(28), s(28), { click: function (mx, my) { PB.heart(mx, my); }, tip: LZ.t(PB.pickOpen ? 'tip.heartClose' : 'tip.heart') });
    } else {
        LZ.noArt(gr, lx, ly, cov, cov);
        LZ.text(gr, LZ.t('pb.stopped'), LZ.F.body, c.muted, lx + cov + s(12), y0, leftW - cov - s(24), ch, 0);
    }

    // ---- middle: controls + seekbar
    // the same air above the controls as below the waveform; buttons 68 px apart, as in the design
    var bs = s(38), order = plman.PlaybackOrder;
    // buttons and progress bar sit in the middle of the card; with the waveform the row below is taller
    var waveOn = !!(LZ.cfg.waveform && PB.wave && fb.PlaybackLength > 0);
    var cy = y0 + (waveOn ? s(10) : Math.round((ch - bs - s(12) - s(20)) / 2)), centre = Math.round(midX + midW / 2);
    // (a narrow window - half a screen at a large scale of Windows - leaves the middle less than the five
    // buttons take: they move closer together, and below that Shuffle and Repeat are left out; both are in
    // the menu of the playing track and on its page)
    // (Play is 60 wide and the others 38: 52 between the middles is as close as they can stand, 68 is the design)
    var span = midW - bs, few = span < s(184), tf = few ? 0 : LZ.clamp((span - s(184)) / s(68), 0, 1);
    var near = Math.round(s(52) + s(16) * tf), far = Math.round(s(92) + s(34) * tf);
    if (!few) PB.btn(gr, 'shuffle', LZ.I.shuffle, centre - far, cy, bs, PB.shuffleOn(), false, PB.toggleShuffle, PB.shuffleTip());
    PB.btn(gr, 'prev', LZ.I.prev, centre - near, cy, bs, false, false, function () { fb.Prev(); }, LZ.t('tip.prev'));
    PB.btn(gr, 'play', fb.IsPlaying && !fb.IsPaused ? LZ.I.pause : LZ.I.play, centre, cy, bs, false, true,
        function () { fb.PlayOrPause(); }, LZ.t('tip.play'));
    PB.btn(gr, 'next', LZ.I.next, centre + near, cy, bs, false, false, function () { fb.Next(); }, LZ.t('tip.next'));
    if (!few) PB.btn(gr, 'repeat', order === 2 ? LZ.I.repeatOne : LZ.I.repeat, centre + far, cy, bs, order === 1 || order === 2, false,
        PB.cycleRepeat, LZ.t(order === 2 ? 'tip.repeatTrack' : 'tip.repeat'));

    var len = fb.PlaybackLength, pos = PB.seek.drag ? PB.seek.pos * len : fb.PlaybackTime;
    var wavy = !!(LZ.cfg.waveform && PB.wave && len > 0);
    // with the waveform the row under the buttons is taller
    var rowH = wavy ? s(34) : s(20), sy = wavy ? y0 + ch - rowH - s(10) : cy + bs + s(12), tW = s(46);
    PB.timeRect = [midX, sy - s(5), midW, rowH + s(6)];
    LZ.text(gr, fb.IsPlaying ? LZ.dur(pos) : '0:00', LZ.F.mono, c.green, midX, sy, tW, rowH, 1);
    LZ.text(gr, len > 0 ? LZ.dur(len) : (fb.IsPlaying ? LZ.t('pb.live') : '0:00'), LZ.F.mono, c.muted, midX + midW - tW, sy, tW, rowH, 0);
    var bx = midX + tW + s(10), bw = midW - (tW + s(10)) * 2, bh = s(4), by = sy + (rowH - bh) / 2;
    PB.seek.x = bx;
    PB.seek.y = sy;
    PB.seek.w = bw;
    PB.seek.h = rowH;
    if (wavy) {
        PB.paintWave(gr, bx, sy + s(2), bw, rowH - s(4), pos / len);
        PB.hit.add('seek', bx, sy, bw, rowH, { drag: true });
    } else {
        LZ.rrect(gr, bx, by, bw, bh, bh / 2, c.track, null);
        if (len > 0) {
            var fw = Math.round(bw * LZ.clamp(pos / len, 0, 1));
            if (fw > 0) LZ.rrect(gr, bx, by, fw, bh, bh / 2, c.green, null);
            // the knob is always there; it grows a little under the mouse
            var kr2 = PB.hit.hover === 'seek' || PB.seek.drag ? s(6.5) : s(5.5);
            LZ.dot(gr, bx + fw, by + bh / 2, kr2, c.panel);
            gr.DrawEllipse(bx + fw, by + bh / 2, kr2, kr2, s(2), c.green);
            PB.hit.add('seek', bx, sy, bw, rowH, { drag: true });
        }
    }

    // ---- right: output device as an icon button (its name is in the tooltip and the menu), then the volume
    var rx = x0 + cw - s(16), ry = y0 + (ch - s(34)) / 2, kr = s(6);
    // (the volume takes what the right third has, down to a short slider: it may not reach under the buttons of the middle)
    var vw = LZ.clamp(x0 + cw - (midX + midW) - s(16) - s(46) - s(8), s(40), s(120));
    rx -= vw;
    PB.vol.x = rx;
    PB.vol.y = ry;
    PB.vol.w = vw;
    PB.vol.h = s(34);
    var vp = PB.volToPos(fb.Volume), vy = ry + s(15);
    // the knob travels inside the track, so at zero it stays clear of the icon
    var kx = rx + kr + (vw - kr * 2) * vp;
    LZ.rrect(gr, rx, vy, vw, s(4), s(2), c.track, null);
    if (vp > 0) LZ.rrect(gr, rx, vy, Math.max(s(4), kx - rx), s(4), s(2), c.green, null);
    LZ.dot(gr, kx, vy + s(2), kr - s(1), c.panel);
    gr.DrawEllipse(kx, vy + s(2), kr - s(1), kr - s(1), s(2), c.green);
    PB.hit.add('vol', rx, ry, vw, s(34), { drag: true, tip: LZ.dec(fb.Volume, 1) + ' dB' });
    rx -= s(34) + s(12);
    PB.btn(gr, 'mute', fb.Volume <= -100 ? LZ.I.mute : LZ.I.volume, rx + s(17), ry, s(34), false, false, function () { fb.VolumeMute(); }, LZ.t('tip.mute'));
    rx -= s(34) + s(10);
    if (rx > midX + midW) {
        var ohov = PB.hit.hover === 'out';
        LZ.rrect(gr, rx, ry, s(34), s(34), s(8), PB.outOpen ? c.greenBg : (ohov ? c.hover : c.panel), PB.outOpen ? c.greenBd : c.border);
        LZ.icon(gr, LZ.I.speaker, 12, c.green, rx, ry, s(34), s(34));
        PB.hit.add('out', rx, ry, s(34), s(34), { click: function (mx, my) { PB.output(mx, my); },
            tip: LZ.t('tip.output') + (PB.device ? ': ' + PB.device : '') });
    }
    // the sleep timer, while it runs: what is left, and a click to change it
    if (PB.Sleep.on()) {
        var st = PB.Sleep.label(), sw = Math.ceil(LZ.width(st, LZ.F.small)) + s(38);
        rx -= sw + s(10);
        if (rx > midX + midW) {
            var shov = PB.hit.hover === 'sleep';
            LZ.rrect(gr, rx, ry, sw, s(34), s(8), shov ? c.hover : c.greenBg, c.greenBd);       // the shape of the buttons beside it
            LZ.icon(gr, LZ.I.moon, 10, c.greenTx, rx + s(6), ry, s(22), s(34));
            LZ.text(gr, st, LZ.F.small, c.greenTx, rx + s(28), ry, sw - s(34), s(34), 0);
            PB.hit.add('sleep', rx, ry, sw, s(34), { click: function (mx, my) { PB.Sleep.menu(mx, my); }, tip: LZ.t('sleep.tip', st) });
        }
    }
};
function on_paint(gr) {
    PB.paint(gr);
    LZ.Kbd.ring(gr, PB.hit);        // the keyboard cursor, over everything
}

// ---------------------------------------------------------------- sleep timer

// Playback stops by itself: after a number of minutes, or when the album that plays
// is over. Kept in the settings (sleepAt: the moment to stop, sleepAlbum), so it
// survives a change of layout; a timer left over from another day is dropped.
//   minutes  a look at the clock every few seconds; when the moment has come: Stop.
//   album    at the start of every track the one that follows is looked at - the head
//            of the queue, else the next row of the playing list. When it belongs to
//            another album (or nothing follows), foobar2000's own "stop after current"
//            is switched on, so the album ends without a note of the next one.
PB.Sleep = {
    CHOICES: [15, 30, 45, 60, 90, 120],
    timer: 0,
    shown: '',
    setSac: false,
    on: function () {
        return LZ.cfg.sleepAt > 0 || !!LZ.cfg.sleepAlbum;
    },
    minutesLeft: function () {
        return Math.max(1, Math.ceil((LZ.cfg.sleepAt - utils.Now()) / 60));
    },
    label: function () {
        if (LZ.cfg.sleepAlbum) return LZ.t('sleep.chipAlbum');
        return LZ.cfg.sleepAt > 0 ? LZ.t('sleep.chipMin', this.minutesLeft()) : '';
    },
    minutes: function (n) {
        n = Math.round(n);
        if (!(n > 0)) return;
        this.release();
        LZ.cfg.sleepAt = utils.Now() + Math.min(n, 24 * 60) * 60;
        LZ.cfg.sleepAlbum = false;
        LZ.saveCfg();
        this.arm();
        PB.say(LZ.t('sleep.setMin', Math.min(n, 24 * 60)));
    },
    album: function () {
        LZ.cfg.sleepAt = 0;
        LZ.cfg.sleepAlbum = true;
        LZ.saveCfg();
        this.arm();
        this.lookAhead();
        PB.say(LZ.t('sleep.setAlbum'));
    },
    // "stop after current" goes back to off when it was this timer that switched it on
    release: function () {
        if (this.setSac && fb.StopAfterCurrent) fb.StopAfterCurrent = false;
        this.setSac = false;
    },
    off: function (text) {
        var was = this.on();
        this.release();
        LZ.cfg.sleepAt = 0;
        LZ.cfg.sleepAlbum = false;
        if (was) LZ.saveCfg();
        this.arm();
        if (was && text) PB.say(text);
        window.Repaint();
    },
    arm: function () {
        var self = this;
        if (this.timer) window.ClearInterval(this.timer);
        this.timer = 0;
        this.shown = this.label();
        if (LZ.cfg.sleepAt > 0) this.timer = window.SetInterval(function () { self.tick(); }, 5000);
    },
    tick: function () {
        if (!(LZ.cfg.sleepAt > 0)) {
            this.arm();
            return;
        }
        if (utils.Now() >= LZ.cfg.sleepAt) {
            this.fire();
            return;
        }
        // the minutes on the bar count down
        var now = this.label();
        if (now !== this.shown) {
            this.shown = now;
            window.Repaint();
        }
    },
    fire: function () {
        this.off('');
        if (fb.IsPlaying) fb.Stop();
        PB.say(LZ.t('sleep.done'));
    },
    // The album key of the track that plays after this one: '' when nothing follows,
    // undefined when it cannot be told (a random order of foobar2000's own).
    nextAlbum: function () {
        var q = LZ.Queue.read();
        if (q.items && q.items.length) return q.items[0].art || '';
        var order = plman.PlaybackOrder;
        if (order === 2) return '';             // the same track again and again: this one is the last
        if (order > 2) return undefined;
        var loc = plman.GetPlayingItemLocation();
        if (!loc.IsValid) return undefined;
        var n = plman.GetPlaylistItemCount(loc.PlaylistIndex), at = loc.PlaylistItemIndex + 1;
        if (at >= n) {
            if (order !== 1 || n < 1) return '';
            at = 0;                             // repeat: the list starts again
        }
        var items = plman.GetPlaylistItems(loc.PlaylistIndex), h = items.GetItem(at);
        var key = LZ.albumId(h);
        h.Dispose();
        items.Dispose();
        return key;
    },
    // what follows may have changed (a new track, the queue, the list): looked at once things have settled
    soonTimer: 0,
    soon: function () {
        if (!LZ.cfg.sleepAlbum || this.soonTimer) return;
        var self = this;
        this.soonTimer = window.SetTimeout(function () {
            self.soonTimer = 0;
            self.lookAhead();
        }, 400);
    },
    lookAhead: function () {
        if (!LZ.cfg.sleepAlbum || !fb.IsPlaying) return;
        var np = fb.GetNowPlaying();
        if (!np) return;
        var next = this.nextAlbum();
        if (next === undefined) return;
        var last = next !== LZ.albumId(np);
        if (last && !fb.StopAfterCurrent) {
            fb.StopAfterCurrent = true;
            this.setSac = true;
        } else if (!last && this.setSac) {
            this.release();                     // something of the same album was put behind it after all
        }
    },
    // Playback ended (not for the next track to begin): the timer has done its work, or is not needed any more.
    stopped: function () {
        if (!this.on()) return;
        var album = !!LZ.cfg.sleepAlbum && this.setSac;
        this.off('');           // also puts "stop after current" back, should foobar2000 have kept it
        if (album) PB.say(LZ.t('sleep.done'));
    },
    init: function () {
        // left over from an earlier day, or foobar2000 was closed meanwhile
        if (LZ.cfg.sleepAt > 0 && utils.Now() >= LZ.cfg.sleepAt + 15) {
            LZ.cfg.sleepAt = 0;
            LZ.saveCfg();
        }
        if (LZ.cfg.sleepAlbum && !fb.IsPlaying) {
            LZ.cfg.sleepAlbum = false;
            LZ.saveCfg();
        }
        // "stop after current" that is on while the album timer runs was set by it (before a change of layout)
        if (LZ.cfg.sleepAlbum && fb.StopAfterCurrent) this.setSac = true;
        this.arm();
        this.lookAhead();
    },
    // items of a menu (ids from "base"); choose() does what was picked
    fill: function (m, base) {
        var on = this.on();
        m.AppendMenuItem(on ? 0 : 1, base, LZ.t('sleep.turnOff') + (on ? '  (' + this.label() + ')' : ''));
        m.AppendMenuSeparator();
        for (var i = 0; i < this.CHOICES.length; i++) m.AppendMenuItem(0, base + 1 + i, LZ.t('sleep.min', this.CHOICES[i]));
        m.AppendMenuItem(0, base + 20, LZ.t('sleep.custom'));
        m.AppendMenuSeparator();
        m.AppendMenuItem((fb.IsPlaying ? 0 : 1) | (LZ.cfg.sleepAlbum ? 8 : 0), base + 21, LZ.t('sleep.album'));
    },
    choose: function (id, base) {
        var k = id - base;
        if (k === 0) this.off(LZ.t('sleep.off'));
        else if (k >= 1 && k <= this.CHOICES.length) this.minutes(this.CHOICES[k - 1]);
        else if (k === 20) {
            var v = LZ.ask(LZ.t('sleep.customPrompt'), LZ.t('sleep.title'), '20');
            if (v !== null) {
                if (LZ.minutesOf(v)) this.minutes(LZ.minutesOf(v));
                else PB.say(LZ.t('sleep.bad'));
            }
        } else if (k === 21) {
            if (LZ.cfg.sleepAlbum) this.off(LZ.t('sleep.off'));
            else this.album();
        } else {
            return false;
        }
        return true;
    },
    // asked for from the settings menu of any panel: 'off', 'album' or a number of minutes
    cmd: function (arg) {
        if (arg === 'off') this.off(LZ.t('sleep.off'));
        else if (arg === 'album') {
            if (LZ.cfg.sleepAlbum) this.off(LZ.t('sleep.off'));
            else if (fb.IsPlaying) this.album();
        } else if (parseInt(arg, 10) > 0) this.minutes(parseInt(arg, 10));
    },
    menu: function (x, y) {
        var m = window.CreatePopupMenu();
        this.fill(m, 100);
        var id = m.TrackPopupMenu(x, y);
        m.Dispose();
        if (id) this.choose(id, 100);
    }
};

// ---------------------------------------------------------------- mouse

PB.seekTo = function (x) {
    PB.seek.pos = LZ.clamp((x - PB.seek.x) / PB.seek.w, 0, 1);
    window.Repaint();
};

PB.volTo = function (x) {
    var kr = LZ.s(6);
    fb.Volume = PB.posToVol(LZ.clamp((x - PB.vol.x - kr) / (PB.vol.w - kr * 2), 0, 1));
};

function on_mouse_lbtn_down(x, y) {
    var r = PB.hit.find(x, y);
    if (!r) return;
    if (r.id === 'seek' && fb.PlaybackLength > 0) {
        PB.seek.drag = true;
        PB.seekTo(x);
    } else if (r.id === 'vol') {
        PB.vol.drag = true;
        PB.volTo(x);
    }
}

function on_mouse_move(x, y) {
    PB.lastX = x;
    PB.lastY = y;
    if (PB.seek.drag) {
        PB.seekTo(x);
        return;
    }
    if (PB.vol.drag) {
        PB.volTo(x);
        return;
    }
    if (PB.hit.move(x, y)) window.Repaint();
}

function on_mouse_lbtn_up(x, y) {
    if (PB.seek.drag) {
        PB.seek.drag = false;
        fb.PlaybackTime = PB.seek.pos * fb.PlaybackLength;
        window.Repaint();
        return;
    }
    if (PB.vol.drag) {
        PB.vol.drag = false;
        return;
    }
    PB.hit.click(x, y);
}

function on_mouse_leave() {
    if (PB.hit.leave()) window.Repaint();
}

function on_mouse_wheel(step) {
    var r = PB.hit.find(PB.lastX || 0, PB.lastY || 0);
    if (r && r.id === 'seek' && fb.PlaybackLength > 0) fb.PlaybackTime = LZ.clamp(fb.PlaybackTime + step * 5, 0, fb.PlaybackLength);
    else LZ.volumeStep(step);
}

function on_mouse_rbtn_up(x, y) {
    var m = window.CreatePopupMenu(), sl = window.CreatePopupMenu();
    m.AppendMenuItem(fb.StopAfterCurrent ? 8 : 0, 1, LZ.t('pb.stopAfter'));
    m.AppendMenuItem(0, 2, LZ.t('pb.stop'));
    PB.Sleep.fill(sl, 100);
    sl.AppendTo(m, PB.Sleep.on() ? 8 : 0, LZ.t('sleep.title'));
    m.AppendMenuSeparator();
    m.AppendMenuItem(0, 3, LZ.t('settings.title'));
    var id = m.TrackPopupMenu(x, y);
    sl.Dispose();
    m.Dispose();
    if (id === 1) {
        fb.StopAfterCurrent = !fb.StopAfterCurrent;
        PB.Sleep.setSac = false;        // the choice is the user's own now
    } else if (id === 2) fb.Stop();
    else if (id === 3) LZ.settingsMenu(x, y);
    else if (id >= 100) PB.Sleep.choose(id, 100);
    return true;
}

// ---------------------------------------------------------------- foobar2000 callbacks

function on_playback_new_track(handle) {
    PB.Sleep.soon();
    // (the queue: what this start means for the list is decided in a moment, with the other hints)
    PB.qHint().started = true;
    // the queue moved on before the new track was known: its entry leaves the list now
    if (PB.queueAdvance) PB.queueTook();
    // the list under the playing track was swapped (shuffle on / off): same track, same place
    var resumeAt = LZ.Play.resumed(handle, true);
    if (resumeAt >= 0 && PB.session && PB.session.key === PB.trackKey(handle)) {
        if (!PB.wave || PB.wave.key.indexOf(PB.session.key) !== 0) PB.loadWave();
        PB.updateWaveTimer();
        PB.refresh();
        // in the middle of the track: carry on there, with no new notification
        if (resumeAt > 1) {
            fb.PlaybackTime = resumeAt;
            return;
        }
        handle = null;      // a track that had only just begun: nothing more to set up
    }
    // Shuffle is on and something was started in an ordinary playlist: that playlist is mixed,
    // with this track first.
    if (LZ.cfg.shuffle && plman.PlaybackOrder < 3 && plman.PlayingPlaylist >= 0 && !LZ.Play.isOwn(plman.PlayingPlaylist) &&
        plman.GetGUID(plman.PlayingPlaylist) !== LZ.cfg.libSourceGuid) {
        PB.startSession(handle);
        LZ.Play.shufflePlaylist(plman.PlayingPlaylist, handle);
        return;
    }
    if (handle) {
        PB.startSession(handle);
        PB.loadWave();
        PB.updateWaveTimer();
        PB.refresh();
    }
    // Notify only when the track is still playing after a moment, so skipping
    // quickly through a playlist does not start a burst of notifications.
    if (PB.toastTimer) window.ClearTimeout(PB.toastTimer);
    PB.toastTimer = window.SetTimeout(function () {
        PB.toastTimer = 0;
        var np = fb.GetNowPlaying();
        if (np && handle && np.Compare(handle)) LZ.Toast.show(np, false);
    }, 1200);
}

// reason: 0 user, 1 end of file, 2 starting another track, 3 foobar2000 is closing
function on_playback_stop(reason) {
    if (reason === 2) return;
    PB.Sleep.stopped();
    PB.saveWave();
    PB.wave = null;
    PB.updateWaveTimer();
    if (reason === 3) PB.saveSession();
    else PB.finishSession(false);
    PB.refresh();
}

function on_playback_time() {
    if (PB.session && !fb.IsPaused) {
        PB.session.listened += 1;
        PB.session.lastPos = fb.PlaybackTime;
    }
    if (PB.timeRect && !PB.seek.drag) window.RepaintRect(PB.timeRect[0], PB.timeRect[1], PB.timeRect[2], PB.timeRect[3]);
}

function on_playback_seek() {
    window.Repaint();
}

function on_playback_pause() {
    PB.saveWave();
    PB.updateWaveTimer();
    window.Repaint();
}

function on_playback_order_changed() {
    PB.Sleep.soon();
    window.Repaint();
}

// the list that plays changed: what follows the playing track may be another album now
function on_playlist_items_added(playlistIndex) {
    if (playlistIndex === plman.PlayingPlaylist) PB.Sleep.soon();
}

function on_playlist_items_removed(playlistIndex) {
    if (playlistIndex === plman.PlayingPlaylist) PB.Sleep.soon();
}

function on_playlist_items_reordered(playlistIndex) {
    if (playlistIndex === plman.PlayingPlaylist) PB.Sleep.soon();
}

function on_volume_change() {
    window.Repaint();
}

function on_output_device_changed() {
    PB.device = PB.activeDevice();
    window.Repaint();
}

function on_metadb_changed(handle_list) {
    if (PB.info && handle_list.Find(PB.info.handle) >= 0) PB.refresh();
}

LZ.on('unload', function () {
    if (PB.importTimer) window.ClearTimeout(PB.importTimer);
    PB.dropWaveImg();
    PB.saveWave();
    PB.saveSession();
});

// the waveform can be switched on and off in the settings
LZ.on('config', function () {
    if (!!LZ.cfg.waveform === !!PB.wave) return;
    if (LZ.cfg.waveform) {
        PB.loadWave();
    } else {
        PB.saveWave();
        PB.wave = null;
    }
    PB.updateWaveTimer();
});

// a fresh start of foobar2000 (not a change of layout): Loved is compared with the library once, on the side
(function () {
    var sw = LZ.readJSON(LZ.dataDir + 'switch.json', null);
    if (!(sw && utils.Now() - sw.ts <= 10)) window.SetTimeout(function () { LZ.Side.refresh(); }, 45000);
    // a comparison that was due when the layout changed is done now
    else if (LZ.cfg.lovedStale) window.SetTimeout(function () { LZ.Side.refresh(); }, 3000);
})();
LZ.Queue.startup();
PB.Sleep.init();
window.SetTimeout(PB.importPlays, 8000);
PB.restoreSession();
PB.loadWave();
PB.updateWaveTimer();
PB.refresh();
