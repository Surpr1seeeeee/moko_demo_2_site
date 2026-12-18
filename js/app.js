/* MOKO — маршрутизатор і поведінка сторінок.
 * Сторінки адресуються як раніше: index.html?page=cases, ?page=uklon тощо.
 * Переходи всередині сайту відбуваються без перезавантаження (History API + View Transitions),
 * а якщо браузер не дозволяє pushState (наприклад, деякі браузери для file://) — звичайною навігацією.
 */
(function () {
  "use strict";
  const { views, store, auth, forms, hero3d } = window.MOKO;
  const { esc, href } = views;
  const toast = window.MOKO.toast;

  const main = document.getElementById("main");
  const header = document.querySelector(".site-header");
  const nav = document.getElementById("site-nav");
  const menuBtn = document.getElementById("menu");
  const reduceMQ = matchMedia("(prefers-reduced-motion: reduce)");

  let cleanups = [];
  let currentRoute = null;
  const onCleanup = (fn) => cleanups.push(fn);

  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  /* ---------- рендер ---------- */
  function render(url, { focus = false, scroll = "top", animate = false, quiet = false } = {}) {
    const route = views.resolve(url.searchParams, { unknownPath: !/(^|\/)(index\.html)?$/.test(url.pathname) });
    const swap = () => {
      cleanups.forEach((fn) => {
        try {
          fn();
        } catch (err) {
          console.error(err);
        }
      });
      cleanups = [];
      currentRoute = route;
      renderedSearch = url.search;
      setMeta(route, url);
      document.body.dataset.page = route.key;
      main.innerHTML = route.key === "account" ? accountHTML() : route.render();
      nav.querySelectorAll("a[data-nav]").forEach((a) => {
        if (a.dataset.nav === route.nav) a.setAttribute("aria-current", "page");
        else a.removeAttribute("aria-current");
      });
      mount(route, url, { quiet });
      syncFavButtons();
      reveal();
      if (scroll === "top") window.scrollTo(0, 0);
      else if (typeof scroll === "number") window.scrollTo(0, scroll);
      if (url.hash) {
        const target = document.getElementById(decodeURIComponent(url.hash.slice(1)));
        if (target) target.scrollIntoView({ block: "start" });
      }
      if (focus) {
        const h1 = main.querySelector("h1");
        if (h1) {
          h1.setAttribute("tabindex", "-1");
          h1.focus({ preventScroll: true });
        }
      }
    };
    if (animate && document.startViewTransition && !reduceMQ.matches) {
      document.startViewTransition(swap);
    } else {
      swap();
      if (animate && !reduceMQ.matches) {
        main.animate(
          [
            { opacity: 0, transform: "translateY(12px)" },
            { opacity: 1, transform: "none" },
          ],
          { duration: 360, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
      }
    }
  }

  /* ---------- title, description, Open Graph, robots ---------- */
  function metaTag(attr, key) {
    let el = document.head.querySelector(`meta[${attr}="${key}"]`);
    if (!el) {
      el = document.createElement("meta");
      el.setAttribute(attr, key);
      document.head.append(el);
    }
    return el;
  }
  function setMeta(route, url) {
    document.title = route.title;
    metaTag("name", "description").content = route.description;
    metaTag("property", "og:title").content = route.title;
    metaTag("property", "og:description").content = route.description;
    metaTag("property", "og:type").content = route.type || "website";
    if (/^https?:$/.test(url.protocol)) metaTag("property", "og:url").content = url.href.split("#")[0];
    const robots = document.head.querySelector('meta[name="robots"]');
    if (route.noindex) metaTag("name", "robots").content = "noindex";
    else if (robots) robots.remove();
  }

  const samePage = (u) =>
    u.origin === location.origin && u.pathname.replace(/index\.html$/, "") === location.pathname.replace(/index\.html$/, "");

  function navigate(target, { replace = false } = {}) {
    const url = new URL(target, location.href);
    const sameView = url.search === location.search;
    try {
      history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, "");
      if (replace) history.replaceState({ scrollY: 0 }, "", url.href);
      else history.pushState({ scrollY: 0 }, "", url.href);
    } catch {
      location.href = url.href; // file:// у деяких браузерах — повне перезавантаження
      return;
    }
    if (sameView && url.hash) {
      const el = document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (el) el.scrollIntoView({ behavior: reduceMQ.matches ? "auto" : "smooth", block: "start" });
      return;
    }
    render(url, { focus: true, animate: true });
  }

  document.addEventListener("click", (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a[href]");
    if (!a || a.target || a.hasAttribute("download")) return;
    const raw = a.getAttribute("href");
    if (raw.startsWith("#")) return; // якорі на тій самій сторінці — нативно
    const url = new URL(a.href, location.href);
    if (!samePage(url)) return;
    e.preventDefault();
    closeMenu();
    navigate(url.href);
  });

  let renderedSearch = null;
  window.addEventListener("popstate", (e) => {
    const url = new URL(location.href);
    if (url.search === renderedSearch) {
      // змінився лише якір (#team) — сторінку не перемальовуємо
      const el = url.hash && document.getElementById(decodeURIComponent(url.hash.slice(1)));
      if (el) el.scrollIntoView({ block: "start" });
      else if (!url.hash) window.scrollTo(0, 0);
      return;
    }
    render(url, {
      focus: true,
      animate: true,
      scroll: e.state && typeof e.state.scrollY === "number" ? e.state.scrollY : "top",
    });
  });

  /* ---------- шапка ---------- */
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      header.classList.toggle("is-scrolled", window.scrollY > 12);
      ticking = false;
    });
  };
  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  function closeMenu() {
    if (!nav.classList.contains("open")) return;
    nav.classList.remove("open");
    menuBtn.setAttribute("aria-expanded", "false");
    menuBtn.setAttribute("aria-label", "Відкрити меню");
  }
  menuBtn.addEventListener("click", () => {
    const open = nav.classList.toggle("open");
    menuBtn.setAttribute("aria-expanded", String(open));
    menuBtn.setAttribute("aria-label", open ? "Закрити меню" : "Відкрити меню");
    if (open) nav.querySelector("a, button").focus();
  });
  nav.addEventListener("click", (e) => {
    if (e.target.closest("a, button")) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && nav.classList.contains("open")) {
      closeMenu();
      menuBtn.focus();
    }
  });
  matchMedia("(min-width: 761px)").addEventListener("change", closeMenu);

  /* ---------- поява елементів ---------- */
  let revealObserver = null;
  function reveal() {
    const items = main.querySelectorAll(".reveal");
    if (reduceMQ.matches || !("IntersectionObserver" in window)) {
      items.forEach((el) => el.classList.add("is-in"));
      return;
    }
    revealObserver && revealObserver.disconnect();
    revealObserver = new IntersectionObserver(
      (entries) => {
        let delay = 0;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          revealObserver.unobserve(entry.target);
          entry.target.style.transitionDelay = delay + "ms";
          entry.target.classList.add("is-in");
          delay += 60;
        }
      },
      { rootMargin: "0px 0px -6% 0px" },
    );
    items.forEach((el) => revealObserver.observe(el));
  }

  /* ---------- обране ---------- */
  function syncFavButtons(root = document) {
    root.querySelectorAll("[data-fav]").forEach((btn) => {
      const on = store.isFavorite(btn.dataset.fav);
      btn.setAttribute("aria-pressed", String(on));
      const name = views.caseBySlug.get(btn.dataset.fav)?.name || "";
      btn.setAttribute("aria-label", on ? `Прибрати «${name}» з обраного` : `Додати «${name}» в обране`);
      btn.title = on ? "В обраному" : "В обране";
      const text = btn.querySelector(".fav__text");
      if (text) text.textContent = on ? "В обраному" : "В обране";
    });
    document.querySelectorAll("[data-fav-count]").forEach((el) => {
      const n = store.favorites().length;
      el.textContent = n ? String(n) : "";
    });
  }
  let favHintShown = false;
  document.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-fav]");
    if (!btn) return;
    e.preventDefault();
    const on = store.toggleFavorite(btn.dataset.fav);
    btn.classList.remove("is-pop");
    void btn.offsetWidth;
    if (on) btn.classList.add("is-pop");
    if (on && !store.user && !favHintShown) {
      favHintShown = true;
      toast("Збережено в обране. Увійдіть, щоб бачити його на всіх пристроях.");
    } else toast(on ? "Додано в обране" : "Прибрано з обраного");
  });
  store.on("favorites", () => syncFavButtons());

  /* ---------- монтування сторінок ---------- */
  function mount(route, url, opts) {
    const fn = {
      home: mountHome,
      cases: mountCatalog,
      brief: mountBrief,
      contact: mountContact,
      account: mountAccount,
      404: mountNotFound,
    }[route.key];
    if (fn) fn(url, opts);
  }

  function mountHome() {
    const stage = main.querySelector("[data-smile]");
    if (stage) {
      const h = hero3d.mount(stage);
      onCleanup(() => h.destroy());
    }
  }

  /* каталог */
  function mountCatalog() {
    const search = main.querySelector("#search");
    const chips = [...main.querySelectorAll(".filters [data-filter]")];
    const cards = [...main.querySelectorAll("#cards .case-card")];
    const count = main.querySelector("#count");
    const empty = main.querySelector("#empty");
    const norm = (s) => s.toLowerCase().replace(/[^a-zа-яіїєґ0-9]/gu, "");
    const haystack = new Map(
      cards.map((card) => {
        const c = views.caseBySlug.get(card.dataset.slug);
        const tags = c.tags.map((t) => views.serviceBySlug.get(t).tag).join(" ");
        return [card, norm(c.name + c.tagline + tags)];
      }),
    );
    let filter = "";
    function update() {
      const q = norm(search.value);
      let n = 0;
      cards.forEach((card) => {
        const okTag =
          !filter ||
          (filter === "__fav" ? store.isFavorite(card.dataset.slug) : card.dataset.tags.split(" ").includes(filter));
        card.hidden = !(okTag && haystack.get(card).includes(q));
        if (!card.hidden) n++;
      });
      count.textContent = n
        ? "Проєктів — " + n
        : filter === "__fav" && !q
          ? "В обраному поки порожньо."
          : "Нічого не знайшли.";
      empty.hidden = n > 0;
      empty.querySelector("p").textContent =
        filter === "__fav" && !q
          ? "Натисніть на закладку на картці кейсу, щоб зберегти його тут."
          : "Нічого не знайшли. Змініть запит або виберіть «Усі».";
    }
    chips.forEach((chip) =>
      chip.addEventListener("click", () => {
        filter = chip.dataset.filter;
        chips.forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
        if (!filter) search.value = "";
        update();
      }),
    );
    main.querySelector("[data-reset]").addEventListener("click", () => chips[0].click());
    search.addEventListener("input", update);
    onCleanup(store.on("favorites", () => filter === "__fav" && update()));
    update();
  }

  /* ---------- бриф ---------- */
  const SERVICE_PARAM = (url) => {
    const s = url.searchParams.get("service");
    return s !== null && /^[0-5]$/.test(s) ? Number(s) : null;
  };

  function briefText(d) {
    const v = (x) => (x && String(x).trim()) || "Уточнимо разом";
    return [
      "Бренд — " + v(d.brand),
      "Аудиторія — " + v(d.aud),
      "Напрями — " + ((d.services && d.services.length && d.services.join(", ")) || "Потрібна порада"),
      "Мета — " + v(d.goal),
      "Терміни та бюджет — " + v(d.terms),
    ].join("\n\n");
  }
  function downloadText(text, name) {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  function mountBrief(url) {
    const form = main.querySelector("#wizard");
    const panels = [...form.querySelectorAll(".wizard__panel")];
    const done = form.querySelector(".wizard__done");
    const back = form.querySelector("#prev");
    const forward = form.querySelector("#forward");
    const download = form.querySelector("#download");
    const progress = main.querySelector("progress");
    const stepText = main.querySelector("#step");
    const status = main.querySelector("#draft-status");
    const stepper = [...main.querySelectorAll(".stepper li")];
    const f = {
      brand: form.querySelector("#b-brand"),
      aud: form.querySelector("#b-aud"),
      goal: form.querySelector("#b-goal"),
      terms: form.querySelector("#b-terms"),
    };
    const boxes = [...form.querySelectorAll('input[name="services"]')];
    const checks = [
      [[f.brand, (v) => (!v.trim() ? "Вкажіть назву бренду, компанії або продукту." : null)]],
      [[f.goal, (v) => (!v.trim() ? "Опишіть, якого результату ви очікуєте — хоча б одним реченням." : null)]],
    ];
    checks.flat().forEach(([i, c]) => forms.watch(i, c));
    let step = 0;

    const collect = () => ({
      brand: f.brand.value.trim(),
      aud: f.aud.value.trim(),
      goal: f.goal.value.trim(),
      terms: f.terms.value.trim(),
      services: boxes.filter((b) => b.checked).map((b) => b.value),
      step,
    });
    const isEmpty = (d) => !d.brand && !d.aud && !d.goal && !d.terms && !d.services.length;
    const time = (iso) => new Intl.DateTimeFormat("uk-UA", { hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

    function showStatus(draft, restored) {
      if (!draft) {
        status.hidden = true;
        return;
      }
      status.hidden = false;
      status.innerHTML = `${restored ? "Чернетку відновлено" : "Чернетку збережено"} · ${esc(time(draft.updatedAt))}${
        store.user ? "" : " · у цьому браузері"
      } <button class="link-btn" type="button" data-clear>Очистити</button>`;
      status.querySelector("[data-clear]").addEventListener("click", () => {
        store.clearDraft();
        form.reset();
        step = 0;
        render();
        showStatus(null);
        toast("Чернетку видалено");
        f.brand.focus();
      });
    }

    let saveTimer = 0;
    function scheduleSave() {
      clearTimeout(saveTimer);
      saveTimer = setTimeout(() => {
        const d = collect();
        if (isEmpty(d)) return;
        showStatus(store.saveDraft(d), false);
      }, 450);
    }
    form.addEventListener("input", scheduleSave);
    form.addEventListener("change", scheduleSave);
    onCleanup(() => {
      // зберегти незбережене при переході на іншу сторінку
      if (saveTimer) {
        clearTimeout(saveTimer);
        const d = collect();
        if (!isEmpty(d) && done.hidden && !suppressDraftSave) store.saveDraft(d);
      }
    });

    // відновлення чернетки
    const draft = store.getDraft();
    if (draft) {
      f.brand.value = draft.brand || "";
      f.aud.value = draft.aud || "";
      f.goal.value = draft.goal || "";
      f.terms.value = draft.terms || "";
      boxes.forEach((b) => (b.checked = (draft.services || []).includes(b.value)));
      step = Math.min(Math.max(0, draft.step | 0), 2);
      if (step >= 1 && !draft.brand) step = 0;
      if (step === 2 && !draft.goal) step = 1;
      showStatus(draft, true);
    }
    const pre = SERVICE_PARAM(url);
    if (pre !== null && boxes[pre]) boxes[pre].checked = true;

    function summary() {
      const d = collect();
      const rows = [
        ["Бренд", d.brand, 0],
        ["Аудиторія", d.aud, 0],
        ["Напрями", d.services.join(", ") || "Потрібна порада", 1],
        ["Мета", d.goal, 1],
        ["Терміни та бюджет", d.terms, 1],
      ];
      main.querySelector("#summary").innerHTML = rows
        .map(
          ([k, val, s]) =>
            `<div><dt>${esc(k)} <button class="link-btn" type="button" data-goto="${s}" aria-label="Змінити: ${esc(k)}">Змінити</button></dt><dd>${esc(
              val || "Уточнимо разом",
            )}</dd></div>`,
        )
        .join("");
      main.querySelector("#wizard-note").textContent = store.user
        ? store.mode === "server"
          ? `Бриф з’явиться в кабінеті${store.smtp ? " і надійде на пошту агенції" : ""}. Також можна зберегти його файлом.`
          : "Демо-режим: бриф збережеться в кабінеті в цьому браузері, агенції лист не надсилається."
        : "Щоб надіслати бриф і бачити його в кабінеті, увійдіть в акаунт. Зберегти TXT можна і без входу.";
    }
    main.querySelector("#summary").addEventListener("click", (e) => {
      const b = e.target.closest("[data-goto]");
      if (!b) return;
      step = Number(b.dataset.goto);
      render(true);
    });

    function render(focus) {
      panels.forEach((p, i) => (p.hidden = i !== step));
      done.hidden = true;
      back.hidden = step === 0;
      download.hidden = step !== 2;
      forward.innerHTML = step === 2 ? "Надіслати бриф <b aria-hidden=\"true\">↗</b>" : step === 1 ? "Переглянути →" : "Далі →";
      progress.value = step + 1;
      stepText.textContent = "Крок " + (step + 1) + " з 3";
      stepper.forEach((li, i) => {
        li.classList.toggle("is-done", i < step);
        if (i === step) li.setAttribute("aria-current", "step");
        else li.removeAttribute("aria-current");
      });
      if (step === 2) summary();
      if (focus) panels[step].querySelector("h2").focus();
    }

    back.addEventListener("click", () => {
      step--;
      render(true);
      scheduleSave();
    });
    download.addEventListener("click", () => {
      downloadText(briefText(collect()), "MOKO-brief.txt");
      toast("Файл MOKO-brief.txt збережено на пристрої");
    });

    async function submit() {
      forward.disabled = true;
      forward.classList.add("is-busy");
      try {
        const d = collect();
        delete d.step;
        const brief = await store.submitBrief(d);
        form.reset();
        step = 0;
        panels.forEach((p) => (p.hidden = true));
        [back, download].forEach((b) => (b.hidden = true));
        forward.hidden = true;
        showStatus(null);
        done.hidden = false;
        const sent = brief.status === "emailed";
        done.innerHTML = `<h2 class="h3" tabindex="-1">${sent ? "Бриф надіслано" : "Бриф збережено"}<em>.</em></h2>
          <p>${
            sent
              ? "Команда MOKO отримала ваш бриф і відповість протягом робочого дня."
              : store.mode === "server"
                ? "Бриф збережено у вашому кабінеті. Лист агенції не надіслано: на сервері не налаштовано SMTP."
                : "Демо-режим: бриф збережено у вашому кабінеті в цьому браузері. Агенції лист не надсилається."
          }</p>
          <div class="actions"><a class="pill pill--accent" href="index.html?page=account#briefs">До кабінету <b aria-hidden="true">↗</b></a>
          <button class="btn-ghost" type="button" data-again>Новий бриф</button></div>`;
        done.querySelector("h2").focus();
        done.querySelector("[data-again]").addEventListener("click", () => {
          done.hidden = true;
          forward.hidden = false;
          render(true);
        });
        progress.value = 3;
        stepText.textContent = "Готово";
        stepper.forEach((li) => li.classList.add("is-done"));
      } catch (err) {
        toast(err.message, "error");
      } finally {
        forward.disabled = false;
        forward.classList.remove("is-busy");
      }
    }

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (step < 2) {
        if (!forms.validateAll(checks[step])) return;
        step++;
        render(true);
        scheduleSave();
        return;
      }
      if (!store.user) {
        auth.open("login", {
          reason: "Увійдіть або створіть акаунт — бриф збережеться в кабінеті, а чернетка нікуди не зникне.",
          onSuccess: () => document.body.contains(form) && submit(),
        });
        return;
      }
      submit();
    });

    render(false);
    onCleanup(store.on("auth", () => step === 2 && summary()));
  }

  /* ---------- контакти ---------- */
  function mountContact(url) {
    const form = main.querySelector(".contact-form");
    const status = form.querySelector("output");
    const name = form.querySelector("#c-name"), email = form.querySelector("#c-email"), message = form.querySelector("#c-message");
    const pre = SERVICE_PARAM(url);
    const boxes = [...form.querySelectorAll('input[name="topics"]')];
    if (pre !== null && boxes[pre]) boxes[pre].checked = true;
    if (store.user) {
      name.value = store.user.name;
      email.value = store.user.email;
    }
    const checks = [
      [name, (v) => (!v.trim() ? "Вкажіть, як до вас звертатися." : null)],
      [email, forms.rules.email],
      [message, (v) => (!v.trim() ? "Додайте кілька слів про проєкт." : null)],
    ];
    checks.forEach(([i, c]) => forms.watch(i, c));
    store.ready.then(() => {
      if (store.mode === "server" && store.smtp && document.body.contains(form))
        status.textContent = "Заявка надійде на пошту агенції.";
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (!forms.validateAll(checks)) {
        status.textContent = "Перевірте позначені поля.";
        return;
      }
      const topics = boxes.filter((b) => b.checked).map((b) => b.value).join(", ");
      const data = {
        name: name.value.trim(),
        email: email.value.trim(),
        message: (topics ? topics + "\n" : "") + message.value.trim(),
      };
      if (!(store.mode === "server" && store.smtp)) {
        status.textContent = "Демо · Заявку перевірено. Лист не надіслано. Для відповіді вказано " + data.email;
        return;
      }
      const btn = form.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        const r = await fetch("lead", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        });
        const payload = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(payload.error);
        form.reset();
        status.textContent = "Дякуємо! Заявку надіслано.";
        toast("Заявку надіслано", "ok");
      } catch (err) {
        status.textContent = err.message || "Не вдалося надіслати заявку. Напишіть на info@moko.digital.";
      } finally {
        btn.disabled = false;
      }
    });
  }

  /* ---------- 404 ---------- */
  function mountNotFound() {
    const face = main.querySelector("[data-nf-face]");
    const eyes = face.querySelector(".nf-face__eyes");
    const input = main.querySelector("#nf-q");
    const list = main.querySelector("#nf-results");
    const status = main.querySelector("#nf-status");
    const popular = ["gokarpaty", "uklon", "silpo"].map((s) => views.SEARCH_INDEX.find((r) => r.href.endsWith("=" + s))).filter(Boolean);

    // очі стежать за курсором (без анімацій, якщо користувач просить менше руху — лише миттєвий зсув)
    let raf = 0, tx = 0, ty = 0;
    const onMove = (e) => {
      const r = face.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 260);
      tx = (dx / d) * 9 * k;
      ty = (dy / d) * 7 * k;
      if (!raf) raf = requestAnimationFrame(() => {
        eyes.style.transform = `translate(${tx}px, ${ty}px)`;
        raf = 0;
      });
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    onCleanup(() => {
      window.removeEventListener("pointermove", onMove);
      cancelAnimationFrame(raf);
    });
    let winkTimer = 0;
    face.addEventListener("click", () => {
      face.classList.add("is-wink");
      clearTimeout(winkTimer);
      winkTimer = setTimeout(() => face.classList.remove("is-wink"), 1400);
    });
    onCleanup(() => clearTimeout(winkTimer));

    function show(items, query) {
      list.innerHTML = items.map(views.searchResult).join("");
      status.textContent = !query
        ? "Популярне зараз:"
        : items.length
          ? `Знайдено: ${items.length}`
          : "Нічого не знайшли — спробуйте інше слово або перегляньте всі кейси.";
    }
    input.addEventListener("input", () => {
      const q = input.value.trim();
      show(q ? views.search(q) : popular, q);
    });
    input.form.addEventListener("submit", (e) => {
      e.preventDefault();
      const first = list.querySelector("a");
      if (first) first.click();
    });
    show(popular, "");
  }

  /* ---------- кабінет ---------- */
  const accountHTML = () => (store.user ? views.account(store.user, store.mode) : views.accountLocked());
  const fmtDate = (iso) =>
    new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

  function mountAccount(url, { quiet } = {}) {
    if (!store.user) {
      if (quiet) return; // щойно вийшли самі — не нав’язуємо форму входу
      // сесія ще перевіряється — дочекаймося, щоб не показувати форму входу даремно
      store.ready.then(() => {
        if (currentRoute && currentRoute.key === "account" && !store.user && !document.querySelector("#auth-dialog[open]")) {
          auth.open("login", { reason: "Увійдіть, щоб відкрити особистий кабінет." });
        }
      });
      return;
    }
    renderDraft();
    renderFavorites();
    renderBriefs();
    onCleanup(store.on("draft", renderDraft));
    onCleanup(store.on("favorites", renderFavorites));
    onCleanup(store.on("briefs", renderBriefs));

    // профіль
    const pf = main.querySelector("#profile-form");
    const pName = pf.querySelector("#p-name"), pCompany = pf.querySelector("#p-company");
    pName.value = store.user.name;
    pCompany.value = store.user.company || "";
    const pChecks = [
      [pName, forms.rules.name],
      [pCompany, forms.rules.company],
    ];
    pChecks.forEach(([i, c]) => forms.watch(i, c));
    pf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = pf.querySelector(".form-status");
      st.textContent = "";
      if (!forms.validateAll(pChecks)) return;
      const btn = pf.querySelector("[type=submit]");
      forms.setBusy(btn, true);
      try {
        await store.updateProfile({ name: pName.value, company: pCompany.value });
        st.textContent = "Зміни збережено.";
      } catch (err) {
        st.textContent = err.message;
      } finally {
        forms.setBusy(btn, false);
      }
    });

    // пароль
    const wf = main.querySelector("#password-form");
    forms.bindPassword(wf);
    const cur = wf.querySelector("#pw-current"), next = wf.querySelector("#pw-next");
    const ctx = () => [store.user.name, store.user.email.split("@")[0], store.user.company];
    forms.bindMeter(next, ctx);
    const wChecks = [
      [cur, forms.rules.loginPassword],
      [next, (v) => forms.rules.newPassword(v, ctx()) || (v && v === cur.value ? "Новий пароль має відрізнятися від поточного." : null)],
    ];
    wChecks.forEach(([i, c]) => forms.watch(i, c));
    wf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const st = wf.querySelector(".form-status");
      st.textContent = "";
      if (!forms.validateAll(wChecks)) return;
      const btn = wf.querySelector("[type=submit]");
      forms.setBusy(btn, true);
      try {
        await store.changePassword({ current: cur.value, next: next.value });
        wf.reset();
        wf.querySelector(".meter").dataset.score = 0;
        st.textContent = "Пароль змінено.";
      } catch (err) {
        if (err.field === "current") forms.setError(cur, err.message);
        else st.textContent = err.message;
      } finally {
        forms.setBusy(btn, false);
      }
    });
  }

  function renderDraft() {
    const slot = main.querySelector("#draft-slot");
    if (!slot) return;
    const d = store.getDraft();
    if (!d) {
      slot.innerHTML = "";
      return;
    }
    const filled = [d.brand, d.goal].filter(Boolean).length + (d.services && d.services.length ? 1 : 0);
    slot.innerHTML = `<article class="draft-card">
      <div>
        <p class="label label--dark">Чернетка · крок ${(d.step | 0) + 1} з 3</p>
        <h3>${esc(d.brand || "Бриф без назви")}</h3>
        <p class="muted">Оновлено ${esc(fmtDate(d.updatedAt))} · заповнено ${filled} з 3 ключових полів</p>
      </div>
      <div class="draft-card__actions">
        <a class="pill pill--accent pill--sm" href="${href("brief")}">Продовжити <b aria-hidden="true">↗</b></a>
        <button class="btn-ghost btn-sm" type="button" data-drop-draft>Видалити</button>
      </div>
    </article>`;
    slot.querySelector("[data-drop-draft]").addEventListener("click", () => {
      store.clearDraft();
      toast("Чернетку видалено");
    });
  }

  function renderFavorites() {
    const slot = main.querySelector("#favorites-slot");
    if (!slot) return;
    const list = store.favorites().map((s) => views.caseBySlug.get(s)).filter(Boolean);
    slot.innerHTML = list.length
      ? `<div class="grid cards cards--compact">${list.map((c) => views.caseCard(c)).join("")}</div>`
      : `<div class="empty-state"><p>Тут з’являться кейси, які ви збережете закладкою.</p><a class="chip" href="${href(
          "cases",
        )}">Обрати кейси ↗</a></div>`;
    slot.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-in"));
    syncFavButtons(slot);
  }

  let briefsToken = 0;
  async function renderBriefs() {
    const slot = main.querySelector("#briefs-slot");
    if (!slot) return;
    const token = ++briefsToken;
    let list = [];
    try {
      list = await store.listBriefs();
    } catch (err) {
      if (token === briefsToken) slot.innerHTML = `<p class="muted">${esc(err.message)}</p>`;
      return;
    }
    if (token !== briefsToken || !document.body.contains(slot)) return;
    const label = { demo: "Демо · збережено локально", saved: "Збережено в кабінеті", emailed: "Надіслано агенції" };
    slot.innerHTML = list.length
      ? `<ul class="brief-list">${list
          .map(
            (b) => `<li><details class="brief-item">
              <summary><span class="brief-item__title">${esc(b.brand || "Бриф")}</span>
              <span class="brief-item__meta">${esc(fmtDate(b.createdAt))} · <span class="badge badge--sm${
                b.status === "emailed" ? " badge--ok" : ""
              }">${esc(label[b.status] || "Збережено")}</span></span></summary>
              <pre>${esc(briefText(b))}</pre>
              <div class="brief-item__actions">
                <button class="btn-ghost btn-sm" type="button" data-dl="${esc(b.id)}">Завантажити TXT ↓</button>
                <button class="btn-ghost btn-sm btn-danger" type="button" data-del="${esc(b.id)}">Видалити</button>
              </div></details></li>`,
          )
          .join("")}</ul>`
      : `<div class="empty-state"><p>Надісланих брифів ще немає. Заповніть бриф — він з’явиться тут.</p></div>`;
    slot.querySelectorAll("[data-dl]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const b = list.find((x) => x.id === btn.dataset.dl);
        downloadText(briefText(b), "MOKO-brief-" + (b.createdAt || "").slice(0, 10) + ".txt");
      }),
    );
    slot.querySelectorAll("[data-del]").forEach((btn) =>
      btn.addEventListener("click", async () => {
        const b = list.find((x) => x.id === btn.dataset.del);
        // підтвердження без системного confirm(): друге натискання протягом 4 с
        if (btn.dataset.armed !== "1") {
          btn.dataset.armed = "1";
          btn.textContent = "Точно видалити?";
          btn.classList.add("is-armed");
          clearTimeout(btn._t);
          btn._t = setTimeout(() => {
            btn.dataset.armed = "";
            btn.textContent = "Видалити";
            btn.classList.remove("is-armed");
          }, 4000);
          return;
        }
        clearTimeout(btn._t);
        try {
          await store.deleteBrief(b.id);
          toast("Бриф видалено");
        } catch (err) {
          toast(err.message, "error");
        }
      }),
    );
  }

  /* Перерендер сторінок, що залежать від акаунта, — лише коли змінився сам користувач.
     Бриф і контакти перемальовуємо при виході/зміні користувача, щоб дані одного акаунта
     не потрапили до іншого (незбережене з форми в цьому разі не зберігаємо). */
  let lastUserId = store.user ? store.user.id : null;
  let manualLogout = false;
  let suppressDraftSave = false;
  document.addEventListener("click", (e) => e.target.closest("[data-logout]") && (manualLogout = true), true);
  store.on("auth", (user) => {
    const id = user ? user.id : null;
    const prev = lastUserId;
    lastUserId = id;
    if (!currentRoute) return;
    const key = currentRoute.key;
    if (id !== prev && (key === "account" || ((key === "brief" || key === "contact") && prev))) {
      suppressDraftSave = true;
      render(new URL(location.href), { scroll: "keep", quiet: manualLogout });
      suppressDraftSave = false;
      manualLogout = false;
    } else if (key === "account" && user) {
      const h1 = main.querySelector(".account__head h1");
      if (h1) h1.innerHTML = `Привіт, ${esc(user.name.split(/\s+/)[0])}<em>.</em>`;
      const meta = main.querySelector(".account__meta");
      if (meta) meta.textContent = views.accountMeta(user);
    }
    manualLogout = false;
  });
  store.on("sync-error", () => toast("Не вдалося синхронізувати дані з сервером. Зміни збережено локально.", "error"));

  /* ---------- старт ---------- */
  render(new URL(location.href), { scroll: location.hash ? "keep" : "top" });
  document.documentElement.classList.add("js-ready");
})();
