// Ekrany aplikacji: kreator konta, parowanie telefonów, swipe, dopasowania, ustawienia.
(function () {
  "use strict";
  var App = (window.App = window.App || {});
  var h = App.h, arr = App.arr;
  var root = document.getElementById("app");
  var ui = { tab: "swipe", queue: [], matchOpen: false, sheet: null };
  var view = { screen: null };
  var sw = { sig: null, busy: false, topEl: null, topCard: null };

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function configOk() {
    var c = window.APP_CONFIG || {};
    return !!c.TMDB_API_KEY && !/WKLEJ/i.test(c.TMDB_API_KEY) && /^https?:\/\//.test(String(c.FIREBASE_DB_URL || ""));
  }
  function platformNames(keys) {
    return arr(keys).map(function (k) { var p = App.platformByKey(k); return p ? p.name : null; }).filter(Boolean);
  }
  function logo() { return h("div", { class: "logo" }, App.icon("logo"), "Dwa bilety"); }

  // ---------- Profil lokalny ----------
  function profileComplete(p) { return !!(p && p.uid && !App.validateProfile(p)); }
  function saveProfileLocal(p) { App.profile = p; App.store.set("profile", p); }

  // ---------- Udostępnianie ----------
  function inviteUrl(code) { return location.origin + location.pathname + "#join=" + code; }
  function copyText(text) {
    function fallback() {
      var ta = h("textarea", { style: "position:fixed;opacity:0;top:0" }, text);
      document.body.appendChild(ta); ta.select();
      var ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      ta.remove();
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }
  function shareInvite(code) {
    var url = inviteUrl(code);
    var text = "Wybierzmy razem film! Kod pokoju: " + code;
    if (navigator.share) {
      return navigator.share({ title: "Dwa bilety", text: text, url: url }).catch(function (e) {
        if (e && e.name === "AbortError") return;
        return copyText(text + " " + url).then(function (ok) { App.toast(ok ? "Skopiowano link" : "Kod: " + code); });
      });
    }
    return copyText(text + " " + url).then(function (ok) { App.toast(ok ? "Skopiowano link do schowka" : "Kod pokoju: " + code); });
  }

  // =====================================================================
  //  Ekran konfiguracji (brak kluczy)
  // =====================================================================
  function renderSetup() {
    view.screen = "setup"; App.clear(root);
    root.appendChild(h("div", { class: "screen top-pad" }, h("div", { class: "scroll stack" },
      logo(),
      h("h1", {}, "Jeszcze jeden krok"),
      h("p", { class: "muted" }, "Aplikacja potrzebuje dwóch darmowych kluczy: do bazy filmów (TMDB) i do połączenia telefonów (Firebase)."),
      h("div", { class: "notice warn" }, "Otwórz plik config.js, wklej klucze i wgraj plik jeszcze raz. Krok po kroku opisuje to plik README.md.")
    )));
  }

  // =====================================================================
  //  Kreator konta
  // =====================================================================
  function renderWizard() {
    view.screen = "wizard";
    var draft = App.store.get("draft", null) || { name: "", region: App.guessRegion(), platforms: [], genres: [], favs: [], surprise: false };
    draft.platforms = arr(draft.platforms); draft.genres = arr(draft.genres); draft.favs = arr(draft.favs);
    var step = 0;
    var TITLES = ["Zacznijmy", "Twoje platformy", "Ulubione gatunki", "Ulubione filmy"];

    function problem() {
      if (step === 0 && !draft.name) return "Wpisz swoje imię.";
      if (step === 1 && !draft.platforms.length) return "Zaznacz co najmniej jedną platformę.";
      if (step === 2 && draft.genres.length < 3) return "Wybierz co najmniej trzy gatunki.";
      if (step === 3 && draft.favs.length < 3) return "Wybierz co najmniej trzy filmy.";
      return null;
    }

    function show() {
      App.clear(root);
      var err = h("p", { class: "error", role: "alert" });
      var content;
      if (step === 0) content = App.parts.nameRegion(draft, null);
      else if (step === 1) content = App.parts.platforms(draft).el;
      else if (step === 2) content = App.parts.genres(draft);
      else content = App.parts.favorites(draft);

      var back = h("button", { type: "button", class: "btn ghost", onclick: function () { step--; show(); } }, "Wstecz");
      var next = h("button", { type: "button", class: "btn primary grow", onclick: function () {
        var p = problem();
        if (p) { err.textContent = p; return; }
        App.store.set("draft", draft);
        if (step < 3) { step++; show(); return; }
        var old = App.store.get("profile", null);
        saveProfileLocal({ uid: (old && old.uid) || App.uid(), name: draft.name, region: draft.region,
          platforms: draft.platforms.slice(), genres: draft.genres.slice(), surprise: !!draft.surprise, favs: clone(draft.favs) });
        App.store.del("draft");
        enterAfterProfile();
      } }, step < 3 ? "Dalej" : "Gotowe");

      root.appendChild(h("div", { class: "screen top-pad" },
        h("div", { class: "row", style: "justify-content:space-between;margin-bottom:14px" }, logo(), h("span", { class: "small muted" }, "Krok " + (step + 1) + " z 4")),
        h("div", { class: "wizard-head" }, [0, 1, 2, 3].map(function (i) { return h("i", { class: i <= step ? "on" : "" }); })),
        h("div", { class: "scroll stack" }, h("h1", {}, TITLES[step]), content, err),
        h("div", { class: "wizard-foot" }, step > 0 ? back : null, next)));
    }
    show();
  }

  // =====================================================================
  //  Wejście po utworzeniu profilu / parowanie
  // =====================================================================
  function enterAfterProfile() {
    var code = App.store.get("room", null);
    var pending = App.store.get("pendingJoin", null);
    if (code) { App.store.del("pendingJoin"); App.room.start(code); renderMain(); return; }
    if (pending) { renderPair({ joining: pending }); doJoin(pending); return; }
    renderPair();
  }

  function doJoin(code) {
    App.room.join(code).then(function () {
      App.store.del("pendingJoin"); ui.tab = "swipe"; renderMain();
    }, function (e) {
      App.store.del("pendingJoin");
      renderPair({ error: e.message || "Nie udało się dołączyć." });
    });
  }

  function renderPair(opts) {
    opts = opts || {};
    view.screen = "pair"; App.clear(root);
    var err = h("p", { class: "error", role: "alert" }, opts.error || "");
    var busy = !!opts.joining;
    var input = h("input", { type: "text", id: "f-code", class: "code-input", placeholder: "KOD", maxlength: "8", autocomplete: "off", autocapitalize: "characters", spellcheck: "false", "aria-label": "Kod pokoju" });
    var joinBtn = h("button", { type: "button", class: "btn primary", disabled: busy }, "Dołącz");
    var createBtn = h("button", { type: "button", class: "btn primary block", disabled: busy }, "Utwórz pokój");

    function lock(v) { busy = v; joinBtn.disabled = v; createBtn.disabled = v; }

    createBtn.addEventListener("click", function () {
      if (busy) return;
      lock(true); err.textContent = "";
      App.room.create().then(function (code) { renderCreated(code); }, function (e) { lock(false); err.textContent = e.message; });
    });
    function tryJoin() {
      if (busy) return;
      var code = App.normalizeCode(input.value);
      if (code.length !== 6) { err.textContent = "Kod ma 6 znaków, np. K7MQ2X."; return; }
      lock(true); err.textContent = "";
      App.room.join(code).then(function () { ui.tab = "swipe"; renderMain(); }, function (e) { lock(false); err.textContent = e.message; });
    }
    joinBtn.addEventListener("click", tryJoin);
    input.addEventListener("keydown", function (e) { if (e.key === "Enter") { e.preventDefault(); tryJoin(); } });

    root.appendChild(h("div", { class: "screen top-pad" }, h("div", { class: "scroll stack" },
      logo(),
      h("h1", {}, "Połączcie telefony"),
      h("p", { class: "muted" }, "Jedno z was tworzy pokój i wysyła kod, drugie go wpisuje. Potem każde przesuwa swoje propozycje, a my pokażemy te, które spodobały się wam obojgu."),
      opts.joining ? h("div", { class: "notice" }, "Dołączam do pokoju " + opts.joining + "…") : null,
      h("div", { class: "section" }, h("h2", {}, "Tworzę pokój"), h("p", { class: "muted small" }, "Dostaniesz kod i link do wysłania."), createBtn),
      h("div", { class: "section" }, h("h2", {}, "Mam kod"), input, joinBtn),
      err,
      h("button", { type: "button", class: "btn ghost small", onclick: function () { renderProfileOnly(); } }, "Zmień swój profil")
    )));
  }

  // Edycja profilu, gdy nie ma jeszcze pokoju
  function renderProfileOnly() {
    view.screen = "profile"; App.clear(root);
    var holder = h("div", { class: "screen" });
    root.appendChild(holder);
    buildSettings(holder, true);
  }

  function renderCreated(code) {
    view.screen = "created"; App.clear(root);
    root.appendChild(h("div", { class: "screen top-pad" }, h("div", { class: "scroll stack" },
      logo(),
      h("h1", {}, "Pokój gotowy"),
      h("p", { class: "muted" }, "Wyślij ten kod albo link drugiej osobie. Możesz już zacząć swipować, a dopasowania pojawią się, gdy ona dołączy."),
      h("div", { class: "big-code", "aria-label": "Kod pokoju " + code.split("").join(" ") }, code),
      h("button", { type: "button", class: "btn primary block", onclick: function () { shareInvite(code); } }, "Wyślij zaproszenie"),
      h("button", { type: "button", class: "btn block", onclick: function () { ui.tab = "swipe"; renderMain(); } }, "Zaczynam swipować")
    )));
  }

  // =====================================================================
  //  Główny ekran z zakładkami
  // =====================================================================
  function renderMain() {
    view.screen = "main"; App.clear(root);
    sw.sig = null; sw.busy = false; view.matchSig = null;
    view.pill = h("button", { type: "button", class: "pill wait", onclick: openInvite }, h("i", { class: "dot" }), h("span", {}, "Łączę…"));
    view.top = h("div", { class: "topbar" }, logo(), view.pill);
    view.body = h("div", { class: "screen" });
    view.tabs = {};
    var bar = h("nav", { class: "tabbar", "aria-label": "Zakładki" });
    [["swipe", "Swipe", "swipe"], ["matches", "Dopasowania", "match"], ["settings", "Ustawienia", "gear"]].forEach(function (t) {
      var badge = h("span", { class: "badge", hidden: true });
      var b = h("button", { type: "button", class: "tab", onclick: function () { setTab(t[0]); } }, App.icon(t[2]), t[1], t[0] === "matches" ? badge : null);
      view.tabs[t[0]] = { btn: b, badge: badge };
      bar.appendChild(b);
    });
    root.appendChild(view.top); root.appendChild(view.body); root.appendChild(bar);
    setTab(ui.tab);
    updateHeader();
  }

  function setTab(t) {
    ui.tab = t;
    Object.keys(view.tabs).forEach(function (k) {
      if (k === t) view.tabs[k].btn.setAttribute("aria-current", "page"); else view.tabs[k].btn.removeAttribute("aria-current");
    });
    sw.stage = null; view.matchSig = null;
    if (t === "swipe") renderSwipeShell();
    else if (t === "matches") renderMatches();
    else buildSettings(view.body, false);
    updateBadge();
  }

  function updateHeader() {
    if (!view.pill) return;
    var d = App.derive(), R = App.room;
    var cls = "pill", text;
    if (!R.online) { cls += " off"; text = "Brak połączenia"; }
    else if (!d) { cls += " wait"; text = "Łączę…"; }
    else if (d.partner) { text = "Razem z: " + d.partner.name; }
    else { cls += " wait"; text = "Kod pokoju: " + R.code; }
    view.pill.className = cls;
    view.pill.lastChild.textContent = text;
  }

  function updateBadge() {
    var d = App.derive();
    var n = d ? d.matches.length : 0;
    var b = view.tabs && view.tabs.matches && view.tabs.matches.badge;
    if (!b) return;
    b.textContent = String(n); b.hidden = n === 0;
  }

  function onRoomChange() {
    var gone = App.room.consumeGone();
    if (gone) {
      closeSheet();
      renderPair({ error: gone === "kicked" ? "Nie ma Cię już w tym pokoju." : "Ten pokój już nie istnieje." });
      return;
    }
    if (view.screen !== "main") return;
    updateHeader(); checkMatches(); updateBadge();
    if (ui.tab === "swipe") updateSwipe();
    else if (ui.tab === "matches") renderMatches();
  }

  // =====================================================================
  //  Swipe
  // =====================================================================
  function renderSwipeShell() {
    App.clear(view.body);
    sw.sig = null; sw.busy = false;
    sw.note = h("div", { class: "small muted", style: "min-height:1.4em" });
    sw.stage = h("div", { class: "stage" });
    sw.likeBtn = h("button", { type: "button", class: "round like", "aria-label": "Chcę obejrzeć", onclick: function () { buttonSwipe(true); } }, App.icon("heart"));
    sw.nopeBtn = h("button", { type: "button", class: "round nope", "aria-label": "Nie chcę", onclick: function () { buttonSwipe(false); } }, App.icon("x"));
    sw.infoBtn = h("button", { type: "button", class: "round info", "aria-label": "Szczegóły filmu", onclick: function () { if (sw.topCard) openDetails(sw.topCard); } }, App.icon("info"));
    sw.actions = h("div", { class: "actions" }, sw.nopeBtn, sw.infoBtn, sw.likeBtn);
    view.body.appendChild(sw.note); view.body.appendChild(sw.stage); view.body.appendChild(sw.actions);
    updateSwipe();
  }

  function panel(children) { return h("div", { class: "empty" }, children); }

  function updateSwipe() {
    if (!sw.stage) return;
    var d = App.derive(), R = App.room;
    var sig, build;
    if (!d) {
      sig = "load0"; build = function () { return panel([h("div", { class: "spinner" }), h("p", { class: "muted" }, "Łączę z pokojem…")]); };
    } else if (d.visible.length) {
      sig = "stack:" + d.visible[0].id + ":" + (d.visible[1] ? d.visible[1].id : "");
      build = function () { return buildStack(d.visible); };
    } else if (R.genError) {
      sig = "err:" + R.genError;
      build = function () {
        return panel([h("p", { class: "error" }, R.genError), h("button", { type: "button", class: "btn primary", onclick: function () { R.retryDeck(); } }, "Spróbuj ponownie")]);
      };
    } else if (!d.platformKeys.length) {
      sig = "noplat";
      build = function () { return panel([h("p", {}, "Nie wybrano żadnej platformy."), h("button", { type: "button", class: "btn primary", onclick: function () { setTab("settings"); } }, "Otwórz ustawienia")]); };
    } else if (d.meta.exhausted) {
      sig = "done";
      build = function () {
        return panel([h("h2", {}, "To już wszystko"), h("p", { class: "muted" }, "Przejrzeliście wszystkie propozycje dla tych ustawień. Zmieńcie platformy lub gatunki, a znajdziemy kolejne."),
          h("button", { type: "button", class: "btn primary", onclick: function () { setTab("settings"); } }, "Zmień ustawienia")]);
      };
    } else {
      sig = "load1";
      build = function () { return panel([h("div", { class: "spinner" }), h("p", { class: "muted" }, "Szukam filmów dla was…")]); };
    }

    // linia informacyjna
    var note = "";
    if (d) {
      note = (d.partner ? "Platformy was obojga: " : "Szukamy w: ") + (platformNames(d.platformKeys).join(", ") || "brak") + " · " + App.regionName(d.region);
    }
    sw.note.textContent = note;

    if (sig !== sw.sig) {
      sw.sig = sig; sw.topEl = null; sw.topCard = null;
      App.clear(sw.stage);
      var el = build();
      if (el) sw.stage.appendChild(el);
      if (sig.indexOf("stack:") === 0) {
        d.visible.slice(2, 5).forEach(function (c) { if (c.p) { var im = new Image(); im.src = App.img(c.p, "w500"); } });
      }
    }
    var active = sig.indexOf("stack:") === 0;
    sw.likeBtn.disabled = !active; sw.nopeBtn.disabled = !active; sw.infoBtn.disabled = !active;
    sw.actions.style.visibility = active ? "visible" : "hidden";
  }

  function cardEl(c, under) {
    var poster;
    if (c.p) {
      poster = h("img", { class: "poster", src: App.img(c.p, "w500"), alt: "Plakat filmu " + c.t, draggable: "false" });
      poster.addEventListener("error", function () { poster.replaceWith(h("div", { class: "noposter" }, App.icon("film"))); });
    } else poster = h("div", { class: "noposter" }, App.icon("film"));
    var tags = platformNames(c.v).map(function (n) {
      var p = App.PLATFORMS.filter(function (x) { return x.name === n; })[0];
      return h("span", { class: "tag" }, h("i", { class: "dot", style: "background:" + p.color }), n);
    });
    return h("div", { class: "card" + (under ? " under" : "") },
      poster,
      h("div", { class: "shade" },
        h("div", { class: "title" }, c.t),
        h("div", { class: "meta" }, c.y ? h("span", {}, c.y) : null, App.rating(c) ? h("span", { class: "stars" }, "★ " + App.rating(c).toFixed(1)) : null,
          arr(c.g).slice(0, 2).map(function (g) { return h("span", {}, App.genreName(g)); })),
        c.o ? h("p", { class: "plot" }, c.o) : null,
        h("div", { class: "tags" }, tags)),
      c.s ? h("div", { class: "badge-surprise" }, "Zaskoczenie") : null,
      under ? null : h("div", { class: "stamp like" }, "CHCĘ"),
      under ? null : h("div", { class: "stamp nope" }, "NIE"));
  }

  function buildStack(list) {
    var wrap = h("div", { style: "position:absolute;inset:0" });
    if (list[1]) wrap.appendChild(cardEl(list[1], true));
    var top = cardEl(list[0], false);
    wrap.appendChild(top);
    sw.topEl = top; sw.topCard = list[0];
    attachDrag(top, list[0]);
    return wrap;
  }

  function fling(el, card, likeIt) {
    if (sw.busy) return;
    sw.busy = true;
    var w = window.innerWidth || 400;
    var st = el.querySelector(likeIt ? ".stamp.like" : ".stamp.nope");
    if (st) st.style.opacity = "1";
    el.style.transition = "transform .26s ease-in, opacity .26s";
    el.style.transform = "translate(" + (likeIt ? w * 1.2 : -w * 1.2) + "px,-40px) rotate(" + (likeIt ? 24 : -24) + "deg)";
    setTimeout(function () {
      sw.busy = false;
      App.room.swipe(card.id, likeIt);
    }, 270);
  }

  function buttonSwipe(likeIt) {
    if (sw.busy || !sw.topEl || !sw.topCard) return;
    fling(sw.topEl, sw.topCard, likeIt);
  }

  function attachDrag(el, card) {
    var sx = 0, sy = 0, dx = 0, dy = 0, drag = false, moved = false, pid = null;
    var likeSt = el.querySelector(".stamp.like"), nopeSt = el.querySelector(".stamp.nope");
    function springBack() {
      el.style.transition = "transform .22s ease"; el.style.transform = "";
      likeSt.style.opacity = "0"; nopeSt.style.opacity = "0";
    }
    el.addEventListener("pointerdown", function (e) {
      if (sw.busy || (e.pointerType === "mouse" && e.button !== 0)) return;
      drag = true; moved = false; pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = 0; dy = 0;
      try { el.setPointerCapture(pid); } catch (err) { /* ignoruj */ }
      el.style.transition = "none";
    });
    el.addEventListener("pointermove", function (e) {
      if (!drag || e.pointerId !== pid) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      el.style.transform = "translate(" + dx + "px," + dy * 0.25 + "px) rotate(" + dx / 20 + "deg)";
      var a = Math.min(1, Math.abs(dx) / 110);
      likeSt.style.opacity = dx > 0 ? String(a) : "0";
      nopeSt.style.opacity = dx < 0 ? String(a) : "0";
    });
    el.addEventListener("pointerup", function (e) {
      if (!drag || e.pointerId !== pid) return;
      drag = false;
      try { el.releasePointerCapture(pid); } catch (err) { /* ignoruj */ }
      if (!moved) { springBack(); openDetails(card); return; }
      if (Math.abs(dx) > 110) fling(el, card, dx > 0); else springBack();
    });
    el.addEventListener("pointercancel", function () {
      if (!drag) return;
      drag = false; springBack();
    });
  }

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") { closeSheet(); return; }
    if (view.screen !== "main" || ui.tab !== "swipe" || ui.sheet || ui.matchOpen) return;
    var tag = (e.target && e.target.tagName) || "";
    if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
    if (e.key === "ArrowRight") buttonSwipe(true);
    else if (e.key === "ArrowLeft") buttonSwipe(false);
  });

  // =====================================================================
  //  Dopasowania
  // =====================================================================
  function checkMatches() {
    var d = App.derive(), code = App.room.code;
    if (!d || !code) return;
    var seen = App.store.get("seen." + code, []);
    var fresh = d.matches.filter(function (c) { return seen.indexOf(c.id) === -1; });
    if (!fresh.length) return;
    fresh.forEach(function (c) { seen.push(c.id); ui.queue.push(c); });
    App.store.set("seen." + code, seen);
    showNextMatch();
  }

  function showNextMatch() {
    if (ui.matchOpen || !ui.queue.length) return;
    var c = ui.queue.shift();
    ui.matchOpen = true;
    var names = platformNames(c.v);
    var ov;
    function close() { ov.remove(); ui.matchOpen = false; showNextMatch(); }
    ov = h("div", { class: "overlay mid", role: "dialog", "aria-modal": "true", "aria-label": "Macie dopasowanie" },
      h("div", { class: "ticket" },
        h("div", { class: "top" },
          h("div", { class: "kicker" }, "Dwa bilety · dopasowanie"),
          h("h2", {}, "Macie to!"),
          c.p ? h("img", { src: App.img(c.p, "w342"), alt: "Plakat filmu " + c.t }) : null),
        h("div", { class: "perf" }),
        h("div", { class: "bottom" },
          h("div", { class: "film" }, c.t + (c.y ? " (" + c.y + ")" : "")),
          names.length ? h("div", { class: "small" }, "Obejrzycie w: " + names.join(", ")) : null,
          h("button", { type: "button", class: "btn dark", onclick: close }, "Dalej swipujemy"),
          h("button", { type: "button", class: "btn line", onclick: function () { close(); openDetails(c); } }, "Szczegóły"))));
    document.body.appendChild(ov);
    try { if (navigator.vibrate) navigator.vibrate([120, 60, 120]); } catch (e) { /* ignoruj */ }
  }

  function renderMatches() {
    var d = App.derive();
    var list = d ? d.matches : [];
    var sig = list.map(function (c) { return c.id; }).join(",") + "|" + (d && d.partner ? "p" : "n");
    if (sig === view.matchSig && view.body.firstChild) return;
    view.matchSig = sig;
    App.clear(view.body);
    var inner;
    if (!list.length) {
      inner = panel([h("h2", {}, "Jeszcze nic wspólnego"),
        h("p", { class: "muted" }, d && d.partner
          ? "Gdy oboje przesuniecie ten sam film w prawo, pojawi się tutaj."
          : "Gdy druga osoba dołączy i oboje przesuniecie ten sam film w prawo, pojawi się tutaj.")]);
    } else {
      inner = h("div", { class: "scroll" }, h("div", { class: "match-list" }, list.map(function (c) {
        return h("button", { type: "button", class: "match-item", onclick: function () { openDetails(c); } },
          App.posterEl(c.p),
          h("div", { class: "grow" }, h("strong", {}, c.t), h("div", { class: "small muted" }, [c.y, platformNames(c.v).join(", ")].filter(Boolean).join(" · "))));
      })));
    }
    view.body.appendChild(inner);
  }

  // =====================================================================
  //  Szczegóły filmu i zaproszenie (arkusz od dołu)
  // =====================================================================
  function openSheet(content) {
    closeSheet();
    var ov = h("div", { class: "overlay", role: "dialog", "aria-modal": "true" });
    ov.addEventListener("click", function (e) { if (e.target === ov) closeSheet(); });
    ov.appendChild(h("div", { class: "sheet" }, content));
    document.body.appendChild(ov);
    ui.sheet = ov;
  }
  function closeSheet() { if (ui.sheet) { ui.sheet.remove(); ui.sheet = null; } }

  function openDetails(c) {
    var names = platformNames(c.v);
    openSheet(h("div", { class: "stack" },
      h("div", { class: "head" },
        c.p ? h("img", { src: App.img(c.p, "w342"), alt: "" }) : null,
        h("div", { class: "grow" }, h("h2", {}, c.t),
          h("p", { class: "muted", style: "margin-top:6px" }, [c.y, App.rating(c) ? "★ " + App.rating(c).toFixed(1) : null, c.s ? "Zaskoczenie" : null].filter(Boolean).join(" · ")),
          h("p", { class: "small muted", style: "margin-top:6px" }, arr(c.g).map(App.genreName).filter(Boolean).join(", ")))),
      names.length ? h("div", { class: "tags" }, platformNames(c.v).map(function (n) {
        var p = App.PLATFORMS.filter(function (x) { return x.name === n; })[0];
        return h("span", { class: "tag" }, h("i", { class: "dot", style: "background:" + p.color }), n);
      })) : null,
      h("p", {}, c.o || "Brak opisu."),
      h("button", { type: "button", class: "btn block", onclick: closeSheet }, "Zamknij")));
  }

  function openInvite() {
    var code = App.room.code;
    if (!code) return;
    var d = App.derive();
    openSheet(h("div", { class: "stack" },
      h("h2", {}, d && d.partner ? "Pokój z: " + d.partner.name : "Czekasz na partnera"),
      h("p", { class: "muted" }, d && d.partner ? "Kod pokoju:" : "Wyślij kod albo link drugiej osobie:"),
      h("div", { class: "big-code" }, code),
      h("button", { type: "button", class: "btn primary block", onclick: function () { shareInvite(code); } }, "Wyślij zaproszenie"),
      h("button", { type: "button", class: "btn block", onclick: closeSheet }, "Zamknij")));
  }

  // =====================================================================
  //  Ustawienia (platformy, region, gatunki, filmy, pokój)
  // =====================================================================
  function buildSettings(container, noRoom) {
    App.clear(container);
    var draft = clone(App.profile);
    draft.platforms = arr(draft.platforms); draft.genres = arr(draft.genres).map(Number); draft.favs = arr(draft.favs);
    draft.surprise = !!draft.surprise;
    var err = h("p", { class: "error", role: "alert" });
    var platforms = App.parts.platforms(draft);
    var nr = App.parts.nameRegion(draft, function () { platforms.reload(); });
    var saveBtn = h("button", { type: "button", class: "btn primary block" }, "Zapisz zmiany");

    saveBtn.addEventListener("click", function () {
      var p = App.validateProfile(draft);
      if (p) { err.textContent = p; return; }
      err.textContent = ""; saveBtn.disabled = true;
      var next = Object.assign({}, App.profile, clone(draft), { uid: App.profile.uid });
      saveProfileLocal(next);
      var job = noRoom || !App.room.code ? Promise.resolve() : App.room.saveProfile(next);
      job.then(function () {
        App.toast("Zapisano");
        if (noRoom) renderPair();
      }, function (e) { App.toast(e.message || "Nie udało się zapisać"); }).then(function () { saveBtn.disabled = false; });
    });

    var sections = [
      h("div", { class: "section" }, h("h2", {}, "O Tobie"), nr),
      h("div", { class: "section" }, h("h2", {}, "Platformy"), platforms.el),
      h("div", { class: "section" }, h("h2", {}, "Gatunki"), App.parts.genres(draft)),
      h("div", { class: "section" }, h("h2", {}, "Ulubione filmy"), App.parts.favorites(draft))
    ];
    if (!noRoom) sections.push(roomSection());
    sections.push(aboutSection());

    container.appendChild(h("div", { class: "scroll stack", style: "padding-top:" + (noRoom ? "calc(var(--safe-t) + 16px)" : "4px") },
      noRoom ? h("h1", {}, "Twój profil") : null,
      sections, err, h("div", { class: "sticky-save" }, saveBtn),
      noRoom ? h("button", { type: "button", class: "btn ghost block", onclick: function () { renderPair(); } }, "Wróć") : null));
  }

  function roomSection() {
    var code = App.room.code, d = App.derive();
    var leave = h("button", { type: "button", class: "btn danger block" }, "Opuść pokój");
    var armed = false;
    leave.addEventListener("click", function () {
      if (!armed) { armed = true; leave.textContent = "Na pewno? Dotknij jeszcze raz"; setTimeout(function () { armed = false; leave.textContent = "Opuść pokój"; }, 4000); return; }
      leave.disabled = true;
      App.room.leave().then(function () { ui.tab = "swipe"; renderPair(); }, function (e) { leave.disabled = false; App.toast(e.message); });
    });
    return h("div", { class: "section" }, h("h2", {}, "Pokój"),
      h("p", { class: "muted" }, d && d.partner ? "Swipujesz razem z: " + d.partner.name : "Czekasz na partnera"),
      h("div", { class: "big-code", style: "font-size:1.8rem" }, code || "—"),
      h("button", { type: "button", class: "btn block", onclick: function () { if (code) shareInvite(code); } }, "Wyślij zaproszenie"),
      leave);
  }

  function aboutSection() {
    var reset = h("button", { type: "button", class: "btn danger block" }, "Usuń moje dane z tego telefonu");
    var armed = false;
    reset.addEventListener("click", function () {
      if (!armed) { armed = true; reset.textContent = "Na pewno? Dotknij jeszcze raz"; setTimeout(function () { armed = false; reset.textContent = "Usuń moje dane z tego telefonu"; }, 4000); return; }
      reset.disabled = true;
      var job = App.room.code ? App.room.leave().catch(function () { /* i tak czyścimy */ }) : Promise.resolve();
      job.then(function () {
        App.room.stop();
        ["profile", "room", "pendingJoin", "draft"].forEach(function (k) { App.store.del(k); });
        App.profile = null; ui.tab = "swipe";
        renderWizard();
      });
    });
    return h("div", { class: "section" }, h("h2", {}, "O aplikacji"),
      h("p", { class: "small muted" }, "Dane o filmach: TMDB. Informacje o dostępności w serwisach: JustWatch. Aplikacja korzysta z API TMDB, ale nie jest przez TMDB ani JustWatch wspierana ani certyfikowana."),
      h("p", { class: "small muted" }, "Twoje imię, wybrane gatunki, filmy i przesunięcia są zapisane w pokoju, dopóki z niego nie wyjdziesz."),
      reset);
  }

  // =====================================================================
  //  Start
  // =====================================================================
  function registerSW() {
    if (!("serviceWorker" in navigator)) return;
    if (!(location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) return;
    navigator.serviceWorker.register("sw.js").catch(function () { /* ignoruj */ });
  }

  function boot() {
    if (!configOk()) { renderSetup(); return; }
    registerSW();
    var m = location.hash.match(/join=([A-Za-z0-9]+)/i);
    if (m) {
      App.store.set("pendingJoin", App.normalizeCode(m[1]));
      try { history.replaceState(null, "", location.pathname + location.search); } catch (e) { /* ignoruj */ }
    }
    var p = App.store.get("profile", null);
    if (p && p.uid) App.profile = p;
    App.room.onChange(onRoomChange);
    if (!profileComplete(App.profile)) { renderWizard(); return; }
    enterAfterProfile();
  }

  boot();
})();
