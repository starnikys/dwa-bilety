// Narzędzia wspólne: słowniki (gatunki, platformy, regiony), pamięć lokalna, helper do DOM.
(function () {
  "use strict";
  var App = (window.App = window.App || {});

  // ---------- Słowniki ----------
  App.GENRES = [
    [28, "Akcja"], [12, "Przygodowy"], [16, "Animacja"], [35, "Komedia"],
    [80, "Kryminał"], [99, "Dokumentalny"], [18, "Dramat"], [10751, "Familijny"],
    [14, "Fantasy"], [36, "Historyczny"], [27, "Horror"], [10402, "Muzyczny"],
    [9648, "Tajemnica"], [10749, "Romans"], [878, "Sci-Fi"], [53, "Thriller"],
    [10752, "Wojenny"], [37, "Western"]
  ];
  App.genreName = function (id) {
    for (var i = 0; i < App.GENRES.length; i++) if (App.GENRES[i][0] === Number(id)) return App.GENRES[i][1];
    return null;
  };

  // ids = awaryjne identyfikatory TMDB; match = rozpoznawanie po nazwie z listy dla regionu
  App.PLATFORMS = [
    { key: "netflix", name: "Netflix",     color: "#e50914", ids: [8, 1796],  match: /^netflix(?!.*kids)/i },
    { key: "prime",   name: "Prime Video", color: "#1fb6ff", ids: [119, 9],   match: /^amazon prime video/i },
    { key: "disney",  name: "Disney+",     color: "#3b5bff", ids: [337],      match: /^disney(\s?plus|\+)/i },
    { key: "hbo",     name: "HBO Max",     color: "#9b5cff", ids: [1899, 384], match: /^(hbo max|max|hbo)$/i },
    { key: "sky",     name: "SkyShowtime", color: "#ffd23d", ids: [1773],     match: /^skyshowtime/i }
  ];
  App.platformByKey = function (key) {
    for (var i = 0; i < App.PLATFORMS.length; i++) if (App.PLATFORMS[i].key === key) return App.PLATFORMS[i];
    return null;
  };

  App.REGION_CODES = [
    "PL", "DE", "GB", "US", "CZ", "SK", "HU", "RO", "BG", "HR", "SI", "RS", "AT", "CH",
    "FR", "ES", "IT", "PT", "NL", "BE", "LU", "SE", "NO", "DK", "FI", "IE", "GR", "LT",
    "LV", "EE", "UA", "TR", "CA", "AU", "NZ"
  ];
  App.regionName = function (code) {
    try {
      var n = new Intl.DisplayNames(["pl"], { type: "region" }).of(code);
      if (n && n !== code) return n;
    } catch (e) { /* stara przeglądarka */ }
    return code;
  };
  App.guessRegion = function () {
    var lang = (navigator.language || "pl-PL").toUpperCase();
    var m = lang.match(/-([A-Z]{2})$/);
    if (m && App.REGION_CODES.indexOf(m[1]) !== -1) return m[1];
    return "PL";
  };

  // ---------- Pamięć lokalna (z zapasem w RAM, gdy przeglądarka blokuje storage) ----------
  var mem = {};
  App.store = {
    get: function (k, d) {
      if (Object.prototype.hasOwnProperty.call(mem, k)) return mem[k];
      try {
        var v = window.localStorage.getItem("db2." + k);
        if (v !== null) { mem[k] = JSON.parse(v); return mem[k]; }
      } catch (e) { /* ignoruj */ }
      return d;
    },
    set: function (k, v) {
      mem[k] = v;
      try { window.localStorage.setItem("db2." + k, JSON.stringify(v)); } catch (e) { /* ignoruj */ }
    },
    del: function (k) {
      delete mem[k];
      try { window.localStorage.removeItem("db2." + k); } catch (e) { /* ignoruj */ }
    }
  };

  // ---------- Małe funkcje ----------
  App.arr = function (x) {
    if (Array.isArray(x)) return x.filter(function (v) { return v !== null && v !== undefined; });
    if (x && typeof x === "object") return Object.keys(x).map(function (k) { return x[k]; });
    return [];
  };
  App.uid = function () {
    try { if (window.crypto && crypto.randomUUID) return crypto.randomUUID().replace(/-/g, "").slice(0, 20); } catch (e) { /* dalej */ }
    var s = "";
    while (s.length < 20) s += Math.random().toString(36).slice(2);
    return s.slice(0, 20);
  };
  // Ocena filmu do pokazania (null, gdy karta jest w starym formacie, w którym pole r było pozycją w talii)
  App.rating = function (c) {
    return c && c.k !== undefined && Number(c.r) > 0 ? Number(c.r) : null;
  };
  App.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  App.debounce = function (fn, ms) {
    var t = null;
    return function () {
      var a = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, a); }, ms);
    };
  };
  App.mkErr = function (code, message) {
    var e = new Error(message);
    e.code = code;
    return e;
  };
  App.sameSet = function (a, b) {
    var x = App.arr(a).map(String).sort().join(",");
    var y = App.arr(b).map(String).sort().join(",");
    return x === y;
  };

  // ---------- DOM: h("div", {class:"x", onclick:fn}, "tekst", [dzieci]) ----------
  App.h = function (tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === "class") el.className = v;
        else if (k.slice(0, 2) === "on" && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "style") el.setAttribute("style", v);
        else if (k === "value") el.value = v;
        else if (k === "checked" || k === "disabled" || k === "selected") { if (v) el.setAttribute(k, ""); }
        else if (v === true) el.setAttribute(k, "");
        else el.setAttribute(k, String(v));
      });
    }
    function add(c) {
      if (c === null || c === undefined || c === false) return;
      if (Array.isArray(c)) { c.forEach(add); return; }
      el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    }
    for (var i = 2; i < arguments.length; i++) add(arguments[i]);
    return el;
  };
  App.clear = function (el) { while (el.firstChild) el.removeChild(el.firstChild); };
})();
