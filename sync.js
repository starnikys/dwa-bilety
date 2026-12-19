// Pokój dla dwojga: komunikacja z Firebase Realtime Database (REST), odpytywanie co 2,5 s,
// kolejka zapisów, wspólna talia filmów i wykrywanie dopasowań.
//
// Struktura w bazie:
//   rooms/KOD/meta     { hostUid, page, exhausted, filterEpoch, deckV, lock }
//   rooms/KOD/members  { uid: { name, region, platforms[], genres[], favs[] } }
//   rooms/KOD/swipes   { uid: { idFilmu: 1 | 0 } }
//   rooms/KOD/rev      znacznik czasu ostatniej zmiany (tani sygnał "coś się zmieniło")
//   decks/KOD          { idFilmu: { r, e, t, y, p, o, g, v } }
(function () {
  "use strict";
  var App = (window.App = window.App || {});
  var arr = App.arr;

  var R = (App.room = {
    code: null, state: null, deck: {}, deckLoaded: false, deckV: null,
    rev: undefined, local: {}, outbox: [], flushing: false, busy: false,
    gen: false, genError: null, backoffUntil: 0, lockSeen: { token: null, at: 0 },
    timer: null, online: true, listeners: [], gone: null
  });

  // ---------- Firebase REST ----------
  function dbUrl() { return String((window.APP_CONFIG || {}).FIREBASE_DB_URL || "").trim().replace(/\/+$/, ""); }

  function fb(method, path, body) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 12000);
    var opts = { method: method, signal: ctrl.signal, cache: "no-store" };
    if (body !== undefined) opts.body = JSON.stringify(body);
    return fetch(dbUrl() + "/" + path + ".json", opts).then(function (res) {
      clearTimeout(timer);
      if (res.status === 401 || res.status === 403) throw App.mkErr("RULES", "Baza odrzuciła zapytanie. Sprawdź reguły Firebase (krok 3 w README).");
      if (!res.ok) throw App.mkErr("HTTP", "Błąd bazy danych (" + res.status + ").");
      return res.json();
    }, function () {
      clearTimeout(timer);
      throw App.mkErr("NETWORK", "Brak połączenia z internetem.");
    });
  }
  App.fb = fb;

  function emit() { R.listeners.forEach(function (fn) { try { fn(); } catch (e) { console.error(e); } }); }
  App.room.onChange = function (fn) { R.listeners.push(fn); };

  // ---------- Profil ----------
  function profileForServer(p) {
    return {
      name: p.name, region: p.region,
      platforms: arr(p.platforms), genres: arr(p.genres).map(Number), surprise: !!p.surprise,
      favs: arr(p.favs).map(function (f) { return { id: f.id, title: f.title, year: f.year || "", g: arr(f.g) }; })
    };
  }
  function tasteChanged(a, b) {
    if (!a || !b) return true;
    return a.region !== b.region || !!a.surprise !== !!b.surprise || !App.sameSet(a.platforms, b.platforms) || !App.sameSet(a.genres, b.genres) ||
      !App.sameSet(arr(a.favs).map(function (f) { return f.id; }), arr(b.favs).map(function (f) { return f.id; }));
  }
  function me() { return App.profile && App.profile.uid; }

  // ---------- Kolejka zapisów (kolejność zachowana, ponawianie po błędzie) ----------
  function enqueue(method, path, body) {
    R.outbox.push({ method: method, path: path, body: body });
    flush().catch(function () { /* ponowimy w kolejnym cyklu */ });
  }

  function flush() {
    if (R.flushing || !R.code) return Promise.resolve();
    R.flushing = true;
    var wrote = false;
    function next() {
      if (!R.outbox.length) return Promise.resolve();
      var op = R.outbox[0];
      return fb(op.method, op.path, op.body).then(function () {
        R.outbox.shift(); wrote = true; setOnline(true);
        return next();
      });
    }
    return next().then(function () {
      if (wrote) return fb("PUT", "rooms/" + R.code + "/rev", { ".sv": "timestamp" });
    }).then(function () {
      R.flushing = false;
    }, function (e) {
      R.flushing = false;
      setOnline(e.code !== "NETWORK");
      throw e;
    });
  }

  function setOnline(v) {
    if (R.online !== v) { R.online = v; emit(); }
  }

  // ---------- Tworzenie / dołączanie / opuszczanie pokoju ----------
  var ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  function genCode() {
    var s = "";
    for (var i = 0; i < 6; i++) s += ALPHABET.charAt(Math.floor(Math.random() * ALPHABET.length));
    return s;
  }
  App.normalizeCode = function (raw) {
    return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  };

  function createRoom() {
    var p = App.profile;
    function attempt(n) {
      if (n > 6) return Promise.reject(App.mkErr("HTTP", "Nie udało się utworzyć pokoju. Spróbuj ponownie."));
      var code = genCode();
      return fb("GET", "rooms/" + code + "/rev").then(function (rev) {
        if (rev !== null) return attempt(n + 1);
        var members = {};
        members[p.uid] = profileForServer(p);
        return fb("PUT", "rooms/" + code, {
          meta: { hostUid: p.uid, page: 0, exhausted: false, filterEpoch: Date.now(), deckV: "0" },
          members: members, rev: { ".sv": "timestamp" }
        }).then(function () { return code; });
      });
    }
    return attempt(0).then(function (code) { activate(code); return code; });
  }

  function joinRoom(code) {
    var p = App.profile;
    code = App.normalizeCode(code);
    if (code.length !== 6) return Promise.reject(App.mkErr("BAD_CODE", "Kod ma 6 znaków, np. K7MQ2X."));
    return fb("GET", "rooms/" + code).then(function (room) {
      if (!room || !room.members) throw App.mkErr("NO_ROOM", "Nie ma pokoju o takim kodzie. Sprawdź, czy kod jest dobrze przepisany.");
      var uids = Object.keys(room.members);
      var already = uids.indexOf(p.uid) !== -1;
      if (!already && uids.length >= 2) throw App.mkErr("FULL", "W tym pokoju są już dwie osoby.");
      return fb("PUT", "rooms/" + code + "/members/" + p.uid, profileForServer(p)).then(function () {
        if (already) return null;
        return fb("PATCH", "rooms/" + code + "/meta", { filterEpoch: Date.now(), page: 0, exhausted: false });
      }).then(function () {
        return fb("PUT", "rooms/" + code + "/rev", { ".sv": "timestamp" });
      });
    }).then(function () { activate(code); return code; });
  }

  function activate(code) {
    stop();
    R.code = code; R.state = null; R.deck = {}; R.deckLoaded = false; R.deckV = null;
    R.rev = undefined; R.local = {}; R.outbox = []; R.gen = false; R.genError = null;
    R.backoffUntil = 0; R.gone = null; R.online = true;
    App.store.set("room", code);
    start();
  }

  function start() {
    stop();
    tick();
    R.timer = setInterval(tick, 2500);
  }
  function stop() {
    if (R.timer) clearInterval(R.timer);
    R.timer = null;
  }
  App.room.stop = stop;
  App.room.start = function (code) { if (code !== R.code || !R.timer) { if (code !== R.code) activate(code); else start(); } };

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && R.code) tick();
  });

  function clearLocal() {
    stop();
    R.code = null; R.state = null; R.deck = {}; R.deckLoaded = false; R.outbox = [];
    App.store.del("room");
  }

  function leaveRoom() {
    var code = R.code, uid = me();
    if (!code) return Promise.resolve();
    return fb("GET", "rooms/" + code + "/members").then(function (members) {
      var others = Object.keys(members || {}).filter(function (u) { return u !== uid; });
      if (!others.length) {
        return Promise.all([fb("DELETE", "rooms/" + code), fb("DELETE", "decks/" + code)]);
      }
      return fb("DELETE", "rooms/" + code + "/members/" + uid)
        .then(function () { return fb("DELETE", "rooms/" + code + "/swipes/" + uid); })
        .then(function () {
          return fb("PATCH", "rooms/" + code + "/meta", { hostUid: others[0], filterEpoch: Date.now(), page: 0, exhausted: false });
        })
        .then(function () { return fb("PUT", "rooms/" + code + "/rev", { ".sv": "timestamp" }); });
    }).catch(function (e) {
      if (e.code === "NETWORK" || e.code === "RULES") throw e;
    }).then(function () { clearLocal(); emit(); });
  }

  // ---------- Odpytywanie ----------
  function tick() {
    if (!R.code || R.busy) return;
    R.busy = true;
    var code = R.code;
    flush().catch(function () { /* błąd obsłuży poniższy GET */ }).then(function () {
      return fb("GET", "rooms/" + code + "/rev");
    }).then(function (rev) {
      if (code !== R.code) return;
      setOnline(true);
      if (rev !== null && rev === R.rev && R.state) return null;
      return fb("GET", "rooms/" + code).then(function (room) {
        if (code !== R.code) return null;
        if (!room || !room.members) { R.gone = "room"; clearLocal(); emit(); return null; }
        if (!room.members[me()]) { R.gone = "kicked"; clearLocal(); emit(); return null; }
        R.rev = rev; R.state = room;
        return loadDeckIfNeeded(code).then(function () { emit(); ensureDeck(); });
      });
    }).catch(function (e) {
      if (code !== R.code) return;
      setOnline(e.code !== "NETWORK");
      R.lastError = e;
      emit();
    }).then(function () { R.busy = false; ensureDeck(); });
  }
  App.room.tick = tick;

  function loadDeckIfNeeded(code) {
    var v = R.state && R.state.meta ? R.state.meta.deckV : null;
    if (R.deckLoaded && v === R.deckV) return Promise.resolve();
    return fb("GET", "decks/" + code).then(function (deck) {
      if (code !== R.code) return;
      R.deck = deck || {}; R.deckV = v; R.deckLoaded = true;
    });
  }

  // ---------- Dane wyliczone ze stanu pokoju ----------
  App.derive = function () {
    var s = R.state;
    if (!s || !s.members) return null;
    var uid = me();
    var meta = s.meta || {};
    var members = s.members;
    var uids = Object.keys(members).sort();
    var partnerUid = uids.filter(function (u) { return u !== uid; })[0] || null;
    var list = uids.map(function (u) { return members[u]; });

    // platformy: SUMA list obojga (jedno ma Netflix, drugie Prime, to szukamy w obu)
    var all = {};
    list.forEach(function (m) { arr(m.platforms).forEach(function (k) { all[k] = true; }); });
    var keys = App.PLATFORMS.map(function (p) { return p.key; }).filter(function (k) { return all[k]; });

    var host = members[meta.hostUid] || list[0];
    var genreWeights = {}, favIds = [], selectedGenres = [], surprise = false;
    list.forEach(function (m) {
      if (m.surprise) surprise = true;
      arr(m.genres).forEach(function (g) {
        genreWeights[g] = (genreWeights[g] || 0) + 3;
        if (selectedGenres.indexOf(Number(g)) === -1) selectedGenres.push(Number(g));
      });
      arr(m.favs).forEach(function (f) {
        favIds.push(f.id);
        arr(f.g).forEach(function (g) { genreWeights[g] = (genreWeights[g] || 0) + 1; });
      });
    });

    var swipes = s.swipes || {};
    var mine = {}, theirs = {};
    var k;
    for (k in (swipes[uid] || {})) mine[k] = swipes[uid][k];
    for (k in R.local) mine[k] = R.local[k];
    if (partnerUid) for (k in (swipes[partnerUid] || {})) theirs[k] = swipes[partnerUid][k];

    var epoch = meta.filterEpoch;
    var visible = Object.keys(R.deck).filter(function (id) {
      var c = R.deck[id];
      // k = pozycja w talii (karty ze starego formatu, bez k, pomijamy i generujemy od nowa)
      return c && c.e === epoch && c.k !== undefined && mine[id] === undefined;
    }).map(function (id) { var c = R.deck[id]; c.id = Number(id); return c; })
      .sort(function (a, b) { return a.k - b.k; });

    var matches = Object.keys(mine).filter(function (id) {
      return mine[id] === 1 && theirs[id] === 1 && R.deck[id];
    }).map(function (id) { var c = R.deck[id]; c.id = Number(id); return c; });

    return {
      meta: meta, me: members[uid], partner: partnerUid ? members[partnerUid] : null,
      partnerUid: partnerUid, region: (host && host.region) || "PL", platformKeys: keys,
      genreWeights: genreWeights, selectedGenres: selectedGenres, surprise: surprise, favIds: favIds, visible: visible, matches: matches, mine: mine, theirs: theirs
    };
  };

  // ---------- Akcje użytkownika ----------
  App.room.swipe = function (id, like) {
    var v = like ? 1 : 0;
    R.local[id] = v;
    enqueue("PUT", "rooms/" + R.code + "/swipes/" + me() + "/" + id, v);
    emit();
    setTimeout(ensureDeck, 0);
  };

  App.room.saveProfile = function (draft) {
    var next = profileForServer(draft);
    var prev = R.state && R.state.members ? R.state.members[me()] : null;
    var changed = tasteChanged(prev, next);
    R.outbox.push({ method: "PUT", path: "rooms/" + R.code + "/members/" + me(), body: next });
    if (changed) R.outbox.push({ method: "PATCH", path: "rooms/" + R.code + "/meta", body: { filterEpoch: Date.now(), page: 0, exhausted: false } });
    R.backoffUntil = 0; R.genError = null;
    return flush().then(function () { tick(); });
  };

  App.room.retryDeck = function () { R.backoffUntil = 0; R.genError = null; emit(); ensureDeck(); };

  App.room.create = createRoom;
  App.room.join = joinRoom;
  App.room.leave = leaveRoom;
  App.room.consumeGone = function () { var g = R.gone; R.gone = null; return g; };

  // ---------- Uzupełnianie talii ----------
  function ensureDeck() {
    if (R.gen || !R.state || !R.deckLoaded || !R.code) return;
    if (Date.now() < R.backoffUntil) return;
    var d = App.derive();
    if (!d || d.meta.exhausted || d.visible.length >= 8 || !d.platformKeys.length) return;

    var lock = d.meta.lock;
    if (lock && lock.token) {
      if (lock.token !== R.lockSeen.token) { R.lockSeen = { token: lock.token, at: Date.now() }; return; }
      if (lock.uid !== me() && Date.now() - R.lockSeen.at < 25000) return;
    }

    var code = R.code, uid = me(), token = uid + "-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6);
    R.gen = true; R.genError = null; emit();

    function release() { return fb("PUT", "rooms/" + code + "/meta/lock", null).catch(function () { /* ignoruj */ }); }

    fb("PUT", "rooms/" + code + "/meta/lock", { uid: uid, token: token }).then(function () {
      return fb("GET", "rooms/" + code + "/meta/lock");
    }).then(function (check) {
      if (!check || check.token !== token) return null;            // ktoś nas ubiegł
      return fb("GET", "rooms/" + code + "/meta").then(function (meta) {
        if (!meta) return null;
        var swipes = (R.state && R.state.swipes) || {};
        var ids = {};
        Object.keys(R.deck).forEach(function (id) {
          if (R.deck[id] && R.deck[id].e === meta.filterEpoch && R.deck[id].k !== undefined) ids[id] = true;
        });
        var uids = Object.keys(R.state.members);
        if (uids.length === 2) {
          Object.keys(swipes[uids[0]] || {}).forEach(function (id) { if ((swipes[uids[1]] || {})[id] !== undefined) ids[id] = true; });
        }
        var exclude = new Set(Object.keys(ids).map(Number));

        return App.tmdb.resolvePlatforms(d.region).then(function (pl) {
          var platformIds = {};
          d.platformKeys.forEach(function (k) { if (pl.map[k]) platformIds[k] = pl.map[k]; });
          if (!Object.keys(platformIds).length) return { cards: [], page: meta.page || 0, exhausted: true };
          return App.tmdb.buildBatch({
            region: d.region, platformIds: platformIds, genreWeights: d.genreWeights,
            selectedGenres: d.selectedGenres, surprise: d.surprise,
            favIds: d.favIds, exclude: exclude, page: meta.page || 0
          });
        }).then(function (res) {
          var base = (meta.page || 0) * 1000;
          var patch = {};
          res.cards.forEach(function (c, i) {
            // k = pozycja w talii, r = ocena filmu (to były dwa różne pola pod jedną nazwą, stąd błąd z gwiazdkami)
            patch[c.id] = { k: base + i, r: c.r, s: c.s ? 1 : 0, e: meta.filterEpoch, t: c.t, y: c.y, p: c.p, o: c.o, g: c.g, v: c.v };
          });
          var wrote = Object.keys(patch).length ? fb("PATCH", "decks/" + code, patch) : Promise.resolve();
          return wrote.then(function () {
            return fb("GET", "rooms/" + code + "/meta/filterEpoch");
          }).then(function (epochNow) {
            var upd = { deckV: token, lock: null };
            if (epochNow === meta.filterEpoch) { upd.page = res.page; upd.exhausted = res.exhausted; }
            return fb("PATCH", "rooms/" + code + "/meta", upd);
          }).then(function () { return fb("PUT", "rooms/" + code + "/rev", { ".sv": "timestamp" }); });
        });
      });
    }).then(function () {
      R.gen = false; setOnline(true); emit(); tick();
    }, function (e) {
      R.gen = false;
      R.genError = e.message || "Nie udało się pobrać filmów.";
      R.backoffUntil = Date.now() + 15000;
      return release().then(function () { emit(); });
    });
  }
  App.room.ensureDeck = ensureDeck;
})();
