// Komunikacja z TMDB: wyszukiwanie, lista platform dla regionu, propozycje filmów.
(function () {
  "use strict";
  var App = (window.App = window.App || {});
  var IMG = "https://image.tmdb.org/t/p/";

  App.img = function (path, size) {
    return path ? (window.APP_CONFIG.TMDB_IMG || IMG) + (size || "w500") + path : null;
  };

  function cfg() { return window.APP_CONFIG || {}; }

  function call(path, params, tries) {
    tries = tries === undefined ? 3 : tries;
    var key = String(cfg().TMDB_API_KEY || "").trim();
    var base = String(cfg().TMDB_BASE || "https://api.themoviedb.org/3").replace(/\/+$/, "");
    var url = new URL(base + path);
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
    });
    var headers = {};
    if (key.length > 40) headers.Authorization = "Bearer " + key;
    else url.searchParams.set("api_key", key);

    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 12000);
    return fetch(url.toString(), { headers: headers, signal: ctrl.signal })
      .then(function (res) {
        clearTimeout(timer);
        if (res.status === 401) throw App.mkErr("TMDB_KEY", "Klucz TMDB jest nieprawidłowy. Sprawdź plik config.js.");
        if (res.status === 404) return null;
        if (res.status === 429 || res.status >= 500) {
          if (tries <= 0) throw App.mkErr("TMDB_BUSY", "Serwer filmów jest chwilowo przeciążony. Spróbuj za chwilę.");
          var wait = (Number(res.headers.get("Retry-After")) || 1) * 1000;
          return App.sleep(Math.min(wait, 4000)).then(function () { return call(path, params, tries - 1); });
        }
        if (!res.ok) throw App.mkErr("TMDB_HTTP", "Błąd serwera filmów (" + res.status + ").");
        return res.json();
      }, function (err) {
        clearTimeout(timer);
        if (err && err.code) throw err;
        if (tries <= 0) throw App.mkErr("NETWORK", "Brak połączenia z internetem.");
        return App.sleep(600).then(function () { return call(path, params, tries - 1); });
      });
  }

  function year(m) { return String(m.release_date || "").slice(0, 4); }

  // ---------- Platformy dostępne w regionie ----------
  var provCache = {};
  function regionProviders(region) {
    if (provCache[region]) return Promise.resolve(provCache[region]);
    var stored = App.store.get("prov." + region, null);
    if (stored && Date.now() - stored.at < 7 * 86400000 && stored.list && stored.list.length) {
      provCache[region] = stored.list;
      return Promise.resolve(stored.list);
    }
    return call("/watch/providers/movie", { watch_region: region, language: "pl-PL" }).then(function (r) {
      var list = ((r && r.results) || []).map(function (p) { return { id: p.provider_id, name: p.provider_name }; });
      if (list.length) {
        provCache[region] = list;
        App.store.set("prov." + region, { at: Date.now(), list: list });
      }
      return list;
    }).catch(function () { return stored && stored.list ? stored.list : null; });
  }

  // Zwraca { klucz: [id_tmdb,...] } tylko dla platform dostępnych w regionie.
  // Gdy nie da się pobrać listy, zwraca wszystkie platformy z awaryjnymi identyfikatorami.
  function resolvePlatforms(region) {
    return regionProviders(region).then(function (list) {
      var out = {};
      if (!list || !list.length) {
        App.PLATFORMS.forEach(function (p) { out[p.key] = p.ids.slice(); });
        return { map: out, known: false };
      }
      App.PLATFORMS.forEach(function (p) {
        var ids = list.filter(function (x) { return p.match.test(x.name); }).map(function (x) { return x.id; });
        if (!ids.length) ids = p.ids.filter(function (id) { return list.some(function (x) { return x.id === id; }); });
        if (ids.length) out[p.key] = ids;
      });
      return { map: out, known: true };
    });
  }

  // ---------- Wyszukiwanie ulubionych filmów ----------
  function search(q) {
    return call("/search/movie", { query: q, language: "pl-PL", include_adult: "false", page: 1 }).then(function (r) {
      return ((r && r.results) || []).slice(0, 8).map(function (m) {
        return { id: m.id, title: m.title || m.original_title || "Bez tytułu", year: year(m), poster: m.poster_path || null, g: m.genre_ids || [] };
      });
    });
  }

  function discover(o) {
    return call("/discover/movie", {
      language: "pl-PL", include_adult: "false", include_video: "false",
      sort_by: "popularity.desc", "vote_count.gte": "150",
      watch_region: o.region, with_watch_providers: o.ids.join("|"),
      with_watch_monetization_types: "flatrate",
      with_genres: o.genres.join("|"), page: o.page
    }).then(function (r) { return (r && r.results) || []; });
  }

  function recommendations(id, page) {
    return call("/movie/" + id + "/recommendations", { language: "pl-PL", page: page }).then(function (r) { return (r && r.results) || []; });
  }

  function movieProviders(id, region) {
    return call("/movie/" + id + "/watch/providers", {}).then(function (r) {
      var reg = r && r.results && r.results[region];
      return ((reg && reg.flatrate) || []).map(function (p) { return p.provider_id; });
    });
  }

  function pool(items, n, fn) {
    var out = new Array(items.length), next = 0;
    function worker() {
      if (next >= items.length) return Promise.resolve();
      var i = next++;
      return Promise.resolve().then(function () { return fn(items[i]); })
        .then(function (v) { out[i] = v; }, function () { out[i] = null; })
        .then(worker);
    }
    var ws = [];
    for (var k = 0; k < Math.min(n, items.length); k++) ws.push(worker());
    return Promise.all(ws).then(function () { return out; });
  }

  function clip(s, n) {
    s = String(s || "");
    if (s.length <= n) return s;
    var cut = s.slice(0, n), sp = cut.lastIndexOf(" ");
    return (sp > n * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:–-]+$/, "") + "…";
  }

  function slimCard(m, pvKeys) {
    return {
      id: m.id, t: m.title || m.original_title || "Bez tytułu", y: year(m), p: m.poster_path,
      r: Math.round((m.vote_average || 0) * 10) / 10,
      o: clip(m.overview, 360), g: (m.genre_ids || []).slice(0, 4), v: pvKeys
    };
  }

  // ctx: { region, platformIds:{klucz:[id]}, genreWeights:{gatunek:waga}, favIds:[], exclude:Set, page }
  // Zwraca { cards:[...posortowane], page, exhausted }
  function buildBatch(ctx) {
    var keys = Object.keys(ctx.platformIds);
    var genres = Object.keys(ctx.genreWeights).map(Number);
    var favSet = {};
    ctx.favIds.forEach(function (id) { favSet[id] = true; });
    var found = {};      // id -> { m, pv:{klucz:true}, rec:n }
    var page = ctx.page, tried = 0, lastRoundHadResults = true;

    var selected = (ctx.selectedGenres || []).map(Number);
    var complement = App.GENRES.map(function (g) { return g[0]; }).filter(function (g) { return selected.indexOf(g) === -1; });
    var doSurprise = !!ctx.surprise && complement.length > 0 && selected.length > 0;

    function entry(m) { return found[m.id] || (found[m.id] = { m: m, pv: {}, rec: 0, norm: false, sup: false }); }
    function hasSelectedGenre(m) {
      return (m.genre_ids || []).some(function (g) { return selected.indexOf(g) !== -1; });
    }
    // przy wielu ulubionych filmach pytamy o rekomendacje tylko dla części (co partię inna część)
    function favSample(p) {
      var f = ctx.favIds, n = f.length;
      if (n <= 8) return f;
      var out = [], start = ((p - 1) * 8) % n;
      for (var i = 0; i < 8; i++) out.push(f[(start + i) % n]);
      return out;
    }
    function freshCount() {
      return Object.keys(found).filter(function (id) {
        var e = found[id];
        return e.m.poster_path && !ctx.exclude.has(Number(id)) && !favSet[id] && Object.keys(e.pv).length;
      }).length;
    }

    function surpriseFresh() {
      return Object.keys(found).filter(function (id) {
        var e = found[id];
        return e.sup && !e.norm && !e.rec && e.m.poster_path && !ctx.exclude.has(Number(id)) && !favSet[id] && Object.keys(e.pv).length;
      }).length;
    }

    function addRecs(p) {
      var recCount = {}, recMovies = {};
      return pool(favSample(p), 4, function (fid) { return recommendations(fid, p); }).then(function (lists) {
        lists.forEach(function (list) {
          (list || []).slice(0, 12).forEach(function (m) {
            if (favSet[m.id]) return;
            recCount[m.id] = (recCount[m.id] || 0) + 1;
            recMovies[m.id] = m;
          });
        });
        var toCheck = [];
        Object.keys(recMovies).forEach(function (id) {
          if (found[id]) { found[id].rec = Math.max(found[id].rec, recCount[id]); return; }
          if (ctx.exclude.has(Number(id)) || !recMovies[id].poster_path) return;
          toCheck.push(recMovies[id]);
        });
        return pool(toCheck.slice(0, 30), 6, function (m) { return movieProviders(m.id, ctx.region); }).then(function (res) {
          toCheck.slice(0, 30).forEach(function (m, i) {
            var provIds = res[i] || [];
            var e = null;
            keys.forEach(function (k) {
              if (ctx.platformIds[k].some(function (id) { return provIds.indexOf(id) !== -1; })) {
                e = e || entry(m);
                e.pv[k] = true;
                e.rec = Math.max(e.rec, recCount[m.id]);
              }
            });
          });
        });
      });
    }

    function round() {
      page++; tried++;
      var calls = [];
      keys.forEach(function (k) {
        calls.push(discover({ region: ctx.region, ids: ctx.platformIds[k], genres: genres, page: page })
          .then(function (list) { return { k: k, list: list, surprise: false }; }));
        if (doSurprise) {
          calls.push(discover({ region: ctx.region, ids: ctx.platformIds[k], genres: complement, page: page })
            .then(function (list) { return { k: k, list: list, surprise: true }; }));
        }
      });
      return Promise.all(calls).then(function (res) {
        lastRoundHadResults = false;
        res.forEach(function (x) {
          if (x.list.length) lastRoundHadResults = true;
          x.list.forEach(function (m) {
            if (x.surprise) {
              if (hasSelectedGenre(m)) return;      // zaskoczenie ma być spoza wybranych gatunków
              var s = entry(m);
              s.pv[x.k] = true;
              if (!s.norm) s.sup = true;
            } else {
              var n = entry(m);
              n.pv[x.k] = true; n.norm = true; n.sup = false;
            }
          });
        });
        if (page <= 2 && ctx.favIds.length) return addRecs(page);
      }).then(function () {
        // szukamy dalej, dopóki nie ma dość filmów, a przy "Zaskocz mnie" także dość zaskoczeń
        var needMore = freshCount() < 14 || (doSurprise && surpriseFresh() < 4);
        if (tried < 4 && lastRoundHadResults && needMore) return round();
      });
    }

    return round().then(function () {
      var normals = [], surprises = [];
      Object.keys(found).map(function (id) { return found[id]; }).filter(function (e) {
        return e.m.poster_path && !ctx.exclude.has(e.m.id) && !favSet[e.m.id] && Object.keys(e.pv).length;
      }).forEach(function (e) {
        var isSurprise = e.sup && !e.norm && !e.rec;
        var score = 0;
        if (!isSurprise) {
          (e.m.genre_ids || []).forEach(function (g) { score += ctx.genreWeights[g] || 0; });
          score += e.rec ? 6 + 2 * e.rec : 0;
        }
        score += Math.min(3, (e.m.popularity || 0) / 100) + (e.m.vote_average || 0) / 5;
        var c = slimCard(e.m, Object.keys(e.pv));
        c.score = score;
        if (isSurprise) { c.s = true; surprises.push(c); } else normals.push(c);
      });
      function byScore(a, b) { return b.score - a.score; }
      normals.sort(byScore); surprises.sort(byScore);

      // co czwarta karta to zaskoczenie (jeśli jest z czego wybrać)
      var cards = [], ni = 0, si = 0, i = 0;
      while (ni < normals.length || si < surprises.length) {
        var wantSurprise = (i + 1) % 4 === 0;
        if (wantSurprise && si < surprises.length) cards.push(surprises[si++]);
        else if (ni < normals.length) cards.push(normals[ni++]);
        else cards.push(surprises[si++]);
        i++;
      }
      cards.forEach(function (c) { delete c.score; });
      return { cards: cards, page: page, exhausted: !lastRoundHadResults };
    });
  }

  App.tmdb = { search: search, resolvePlatforms: resolvePlatforms, buildBatch: buildBatch, call: call };
})();
