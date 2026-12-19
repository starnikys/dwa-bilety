// Wspólne elementy interfejsu: ikony oraz edytory profilu (używane w kreatorze i w Ustawieniach).
(function () {
  "use strict";
  var App = (window.App = window.App || {});
  var h = App.h;

  var ICONS = {
    heart: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.6-9.3C1 8.5 2.6 5 6 5c2.1 0 3.4 1.1 4.2 2.3L12 9.8l1.8-2.5C14.6 6.1 15.9 5 18 5c3.4 0 5 3.5 3.6 6.7C19.5 16.4 12 21 12 21z"/></svg>',
    x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    swipe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="3"/><path d="M9 8h6M9 12h3"/></svg>',
    match: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z"/><path d="M14 6v12" stroke-dasharray="2 2.5"/></svg>',
    gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/></svg>',
    film: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>',
    logo: '<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="2" y="7" width="28" height="18" rx="4" fill="#ffc23d"/><circle cx="2" cy="16" r="3.2" fill="#0e1220"/><circle cx="30" cy="16" r="3.2" fill="#0e1220"/><path d="M20 8v16" stroke="#0e1220" stroke-width="1.6" stroke-dasharray="2 2.4"/><path d="M11.2 19.6s-3.6-2.2-3.6-4.6c0-1.3 1-2.2 2.1-2.2.7 0 1.2.4 1.5.9.3-.5.8-.9 1.5-.9 1.1 0 2.1.9 2.1 2.2 0 2.4-3.6 4.6-3.6 4.6z" fill="#0e1220"/></svg>'
  };
  App.icon = function (name) {
    var s = document.createElement("span");
    s.style.display = "inline-flex";
    s.innerHTML = ICONS[name] || "";
    return s;
  };

  App.toast = function (text) {
    var old = document.querySelector(".toast");
    if (old) old.remove();
    var t = h("div", { class: "toast", role: "status" }, text);
    document.body.appendChild(t);
    setTimeout(function () { if (t.parentNode) t.remove(); }, 2600);
  };

  function posterEl(path, cls) {
    var url = App.img(path, "w92");
    if (!url) return h("div", { class: "noimg" });
    var img = h("img", { src: url, alt: "", loading: "lazy" });
    img.addEventListener("error", function () { img.replaceWith(h("div", { class: "noimg" })); });
    return img;
  }
  App.posterEl = posterEl;

  // ---------- Imię i region ----------
  App.parts = {};

  App.parts.nameRegion = function (draft, onRegion) {
    var name = h("input", { type: "text", id: "f-name", value: draft.name || "", maxlength: "24", placeholder: "np. Kasia", autocomplete: "given-name" });
    name.addEventListener("input", function () { draft.name = name.value.trim(); });
    var sel = h("select", { id: "f-region" });
    App.REGION_CODES.map(function (c) { return [c, App.regionName(c)]; })
      .sort(function (a, b) { return a[1].localeCompare(b[1], "pl"); })
      .forEach(function (r) {
        var o = h("option", { value: r[0] }, r[1]);
        if (r[0] === draft.region) o.selected = true;
        sel.appendChild(o);
      });
    sel.value = draft.region;
    sel.addEventListener("change", function () { draft.region = sel.value; if (onRegion) onRegion(); });
    return h("div", { class: "stack" },
      h("div", { class: "field" }, h("label", { for: "f-name" }, "Jak masz na imię?"), name),
      h("div", { class: "field" }, h("label", { for: "f-region" }, "Region (kraj)"), sel,
        h("p", { class: "small muted" }, "Każdy kraj ma inny katalog filmów w serwisach, dlatego pytamy, gdzie oglądasz.")));
  };

  // ---------- Platformy ----------
  App.parts.platforms = function (draft) {
    var wrap = h("div", { class: "chips" });
    var info = h("p", { class: "small muted" });
    var avail = null, token = 0;

    function render() {
      App.clear(wrap);
      App.PLATFORMS.forEach(function (p) {
        var ok = !avail || !!avail[p.key];
        var on = ok && draft.platforms.indexOf(p.key) !== -1;
        wrap.appendChild(h("button", {
          type: "button", class: "chip", "aria-pressed": on ? "true" : "false", disabled: !ok,
          onclick: function () {
            var i = draft.platforms.indexOf(p.key);
            if (i === -1) draft.platforms.push(p.key); else draft.platforms.splice(i, 1);
            render();
          }
        }, h("span", { class: "dot", style: "background:" + p.color }), p.name, ok ? null : h("span", { class: "note" }, "brak w regionie")));
      });
    }
    function load() {
      var my = ++token;
      info.textContent = "Sprawdzam, co jest dostępne w regionie…";
      App.tmdb.resolvePlatforms(draft.region).then(function (r) {
        if (my !== token) return;
        avail = r.known ? r.map : null;
        if (avail) draft.platforms = draft.platforms.filter(function (k) { return avail[k]; });
        info.textContent = "";
        render();
      }, function () {
        if (my !== token) return;
        avail = null; info.textContent = ""; render();
      });
    }
    render(); load();
    var el = h("div", { class: "stack" },
      h("p", { class: "muted" }, "Zaznacz serwisy, z których korzystasz. Pokażemy tylko filmy dostępne w nich w abonamencie."),
      wrap, info);
    return { el: el, reload: load };
  };

  // ---------- Gatunki (minimum 3, bez górnego limitu) i opcja "Zaskocz mnie" ----------
  App.parts.genres = function (draft) {
    var wrap = h("div", { class: "chips" });
    var counter = h("p", { class: "small muted" });
    var surprise = h("button", {
      type: "button", class: "chip surprise", "aria-pressed": draft.surprise ? "true" : "false",
      onclick: function () { draft.surprise = !draft.surprise; render(); }
    }, "Zaskocz mnie");
    function render() {
      App.clear(wrap);
      App.GENRES.forEach(function (g) {
        var on = draft.genres.indexOf(g[0]) !== -1;
        wrap.appendChild(h("button", {
          type: "button", class: "chip", "aria-pressed": on ? "true" : "false",
          onclick: function () {
            var i = draft.genres.indexOf(g[0]);
            if (i === -1) draft.genres.push(g[0]); else draft.genres.splice(i, 1);
            render();
          }
        }, g[1]));
      });
      var n = draft.genres.length;
      counter.textContent = n < 3 ? "Wybrano " + n + ", potrzeba co najmniej 3" : "Wybrano " + n + ". Możesz dodać więcej.";
      surprise.setAttribute("aria-pressed", draft.surprise ? "true" : "false");
    }
    render();
    return h("div", { class: "stack" },
      h("p", { class: "muted" }, "Wybierz co najmniej trzy gatunki, które lubisz. Im więcej, tym większy wybór."),
      wrap, counter,
      h("div", { class: "surprise-box" }, surprise,
        h("p", { class: "small muted" }, "Co czwarta propozycja będzie filmem spoza wybranych gatunków. Oznaczymy ją plakietką „Zaskoczenie”.")));
  };

  // ---------- Ulubione filmy (minimum 3, do 20) ----------
  var MAX_FAVS = 20;
  App.parts.favorites = function (draft) {
    var input = h("input", { type: "search", id: "f-search", placeholder: "Wpisz tytuł filmu…", autocomplete: "off", "aria-label": "Szukaj filmu" });
    var results = h("div", { class: "results" });
    var picked = h("div", { class: "picked" });
    var msg = h("p", { class: "small muted" });
    var seq = 0;

    function renderPicked() {
      App.clear(picked);
      draft.favs.forEach(function (f, i) {
        picked.appendChild(h("div", { class: "pick" },
          posterEl(f.poster),
          h("div", { class: "grow" }, h("strong", {}, f.title), f.year ? h("div", { class: "small muted" }, f.year) : null),
          h("button", {
            type: "button", class: "x-btn", "aria-label": "Usuń " + f.title,
            onclick: function () { draft.favs.splice(i, 1); renderPicked(); }
          }, "×")));
      });
      var n = draft.favs.length;
      input.disabled = n >= MAX_FAVS;
      input.placeholder = n >= MAX_FAVS ? "Masz już " + MAX_FAVS + " filmów" : "Wpisz tytuł filmu…";
      msg.textContent = n < 3 ? "Wybrano " + n + ", potrzeba co najmniej 3"
        : n >= MAX_FAVS ? "Wybrano " + n + ", to maksimum. Usuń któryś, żeby dodać inny."
        : "Wybrano " + n + ". Możesz dodać więcej (do " + MAX_FAVS + ").";
    }

    var run = App.debounce(function () {
      var q = input.value.trim();
      var my = ++seq;
      App.clear(results);
      if (q.length < 2) return;
      results.appendChild(h("p", { class: "small muted" }, "Szukam…"));
      App.tmdb.search(q).then(function (list) {
        if (my !== seq) return;
        App.clear(results);
        if (!list.length) { results.appendChild(h("p", { class: "small muted" }, "Nic nie znaleziono. Spróbuj innego tytułu.")); return; }
        list.forEach(function (m) {
          var already = draft.favs.some(function (f) { return f.id === m.id; });
          results.appendChild(h("button", {
            type: "button", class: "result", disabled: already,
            onclick: function () {
              if (draft.favs.length >= MAX_FAVS || already) return;
              draft.favs.push(m);
              input.value = ""; App.clear(results); renderPicked();
            }
          }, posterEl(m.poster),
            h("div", { class: "grow" }, h("strong", {}, m.title), m.year ? h("div", { class: "small muted" }, m.year) : null),
            already ? h("span", { class: "small muted" }, "dodany") : null));
        });
      }, function (e) {
        if (my !== seq) return;
        App.clear(results);
        results.appendChild(h("p", { class: "error" }, e.message || "Nie udało się wyszukać."));
      });
    }, 350);
    input.addEventListener("input", run);

    renderPicked();
    return h("div", { class: "stack" },
      h("p", { class: "muted" }, "Podaj co najmniej trzy filmy, które uwielbiasz. Im więcej, tym lepiej dobierzemy propozycje."),
      input, results, picked, msg);
  };

  // ---------- Walidacja profilu ----------
  App.validateProfile = function (d) {
    if (!d.name || d.name.length < 1) return "Wpisz swoje imię.";
    if (!d.platforms.length) return "Zaznacz co najmniej jedną platformę.";
    if (d.genres.length < 3) return "Wybierz co najmniej trzy gatunki.";
    if (d.favs.length < 3) return "Wybierz co najmniej trzy ulubione filmy.";
    return null;
  };
})();
