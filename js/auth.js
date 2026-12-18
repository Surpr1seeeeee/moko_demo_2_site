/* MOKO — вхід, реєстрація, меню акаунта в шапці та спільна валідація форм. */
(function () {
  "use strict";
  const { store, views } = window.MOKO;
  const { esc, icon, initials, passwordField, field, smileSvg } = views;

  /* ---------- валідація ---------- */
  const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[^\s@.]{2,}$/;
  const LETTER = /[A-Za-zА-Яа-яІіЇїЄєҐґ]/;
  const COMMON = [
    "password", "password1", "qwerty123", "12345678", "123456789", "1234567890", "11111111", "qwertyui",
    "iloveyou", "admin123", "йцукенгш", "пароль123", "moko1234", "abcd1234", "00000000",
  ];

  const rules = {
    email(v) {
      v = v.trim();
      if (!v) return "Вкажіть email.";
      if (v.length > 160 || !EMAIL_RE.test(v)) return "Перевірте email — він має виглядати як name@company.com.";
    },
    loginPassword(v) {
      if (!v) return "Введіть пароль.";
    },
    name(v) {
      v = v.trim();
      if (!v) return "Вкажіть, як до вас звертатися.";
      if (v.length < 2) return "Ім’я має містити щонайменше 2 символи.";
      if (v.length > 60) return "Ім’я задовге — до 60 символів.";
    },
    company(v) {
      if (v.trim().length > 80) return "Назва задовга — до 80 символів.";
    },
    newPassword(v, ctx = []) {
      if (!v) return "Придумайте пароль.";
      if (v.length < 8) return "Пароль має містити щонайменше 8 символів.";
      if (v.length > 128) return "Пароль задовгий — до 128 символів.";
      if (!LETTER.test(v) || !/\d/.test(v)) return "Додайте до пароля і літери, і цифри.";
      if (strength(v, ctx).score < 2) return "Пароль надто простий: уникайте очевидних комбінацій та свого імені.";
    },
    consent(checked) {
      if (!checked) return "Без згоди на обробку даних ми не зможемо створити акаунт.";
    },
  };

  function strength(pw, ctx = []) {
    if (!pw) return { score: 0, label: "", hint: "Мінімум 8 символів: літери й цифри." };
    const lower = pw.toLowerCase();
    const classes = [/[a-zа-яіїєґ]/, /[A-ZА-ЯІЇЄҐ]/, /\d/, /[^0-9A-Za-zА-Яа-яІіЇїЄєҐґ]/].filter((r) => r.test(pw)).length;
    let score = 0;
    if (pw.length >= 8) score++;
    if (pw.length >= 12) score++;
    if (classes >= 3) score++;
    if (classes === 4 || pw.length >= 16) score++;
    if (pw.length < 8) score = Math.min(score, 1);
    const weak =
      COMMON.includes(lower) ||
      /^(.)\1+$/.test(pw) ||
      /(0123|1234|2345|3456|4567|5678|6789|qwer|asdf|zxcv|йцук|фіва)/i.test(pw) ||
      ctx.some((w) => w && w.length >= 3 && lower.includes(w.toLowerCase()));
    if (weak) score = Math.min(score, 1);
    const labels = ["Дуже слабкий", "Слабкий", "Середній", "Добрий", "Надійний"];
    let hint = "";
    if (weak) hint = "Схоже на поширену комбінацію або ваші дані.";
    else if (pw.length < 12) hint = "Довший пароль (12+ символів) — найпростіший спосіб посилити захист.";
    else if (classes < 3) hint = "Додайте велику літеру або спецсимвол.";
    else hint = "Чудово, такий пароль важко підібрати.";
    if (score === 0) score = pw.length ? 1 : 0;
    return { score, label: labels[score], hint };
  }

  function setError(input, message) {
    const err = document.getElementById(input.id + "-err");
    const fieldEl = input.closest(".field, .check");
    if (message) {
      input.setAttribute("aria-invalid", "true");
      if (err) err.textContent = message;
      fieldEl && fieldEl.classList.add("is-invalid");
    } else {
      input.removeAttribute("aria-invalid");
      if (err) err.textContent = "";
      fieldEl && fieldEl.classList.remove("is-invalid");
    }
    return !message;
  }

  /* Валідація при втраті фокусу, а після першої помилки — під час введення. */
  function watch(input, check) {
    const run = () => setError(input, check(input.type === "checkbox" ? input.checked : input.value));
    input.addEventListener("blur", () => {
      if (input.value || input.dataset.touched) run();
      input.dataset.touched = "1";
    });
    input.addEventListener(input.type === "checkbox" ? "change" : "input", () => {
      if (input.getAttribute("aria-invalid") === "true") run();
    });
    return run;
  }

  function validateAll(checks) {
    let first = null;
    for (const [input, check] of checks) {
      const ok = setError(input, check(input.type === "checkbox" ? input.checked : input.value));
      if (!ok && !first) first = input;
    }
    if (first) first.focus();
    return !first;
  }

  function bindPassword(root) {
    root.querySelectorAll(".eye").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = document.getElementById(btn.getAttribute("aria-controls"));
        const show = input.type === "password";
        input.type = show ? "text" : "password";
        btn.setAttribute("aria-pressed", String(show));
        btn.setAttribute("aria-label", show ? "Сховати пароль" : "Показати пароль");
        input.focus({ preventScroll: true });
      });
    });
  }

  function bindMeter(input, ctxFn = () => []) {
    const meter = document.getElementById(input.id + "-meter");
    if (!meter) return;
    const text = meter.querySelector(".meter__text");
    const update = () => {
      const s = strength(input.value, ctxFn());
      meter.dataset.score = input.value ? s.score : 0;
      text.textContent = input.value ? `${s.label} пароль. ${s.hint}` : s.hint;
    };
    input.addEventListener("input", update);
    update();
  }

  const setBusy = (btn, busy) => {
    btn.disabled = busy;
    btn.classList.toggle("is-busy", busy);
    btn.setAttribute("aria-busy", String(busy));
  };

  /* ---------- тости ---------- */
  function toast(message, type = "info") {
    const region = document.getElementById("toasts");
    const el = document.createElement("div");
    el.className = "toast toast--" + type;
    el.textContent = message;
    region.append(el);
    setTimeout(() => {
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 320);
    }, 3800);
  }

  /* ---------- діалог входу ---------- */
  let dialog, pending = null, lastFocus = null;

  function buildDialog() {
    dialog = document.createElement("dialog");
    dialog.className = "auth";
    dialog.id = "auth-dialog";
    dialog.setAttribute("aria-labelledby", "auth-title");
    dialog.innerHTML = `
    <div class="auth__panel">
      <button class="auth__close icon-btn" type="button" aria-label="Закрити">${icon.close}</button>
      <div class="auth__brand">${smileSvg("auth", "auth__smile")}<span>MOKO ID</span></div>
      <h2 class="auth__title" id="auth-title">З поверненням!</h2>
      <p class="auth__reason" id="auth-reason" hidden></p>
      <div class="auth__tabs" role="tablist" aria-label="Вхід або реєстрація">
        <button class="auth__tab" role="tab" type="button" id="tab-login" aria-controls="panel-login" aria-selected="true">Вхід</button>
        <button class="auth__tab" role="tab" type="button" id="tab-register" aria-controls="panel-register" aria-selected="false" tabindex="-1">Реєстрація</button>
      </div>

      <div class="auth__panel-body" role="tabpanel" id="panel-login" aria-labelledby="tab-login">
        <form id="login-form" novalidate>
          ${field({ id: "l-email", label: "Email", type: "email", required: true, max: 160, autocomplete: "username", placeholder: "name@company.com" })}
          ${passwordField({ id: "l-password", label: "Пароль", autocomplete: "current-password" })}
          <div class="auth__row">
            <label class="check"><input type="checkbox" id="l-remember" checked><span class="check__box" aria-hidden="true"></span>Запам’ятати мене</label>
            <button class="link-btn" type="button" data-forgot>Забули пароль?</button>
          </div>
          <p class="form-alert" role="alert"></p>
          <button class="pill pill--accent pill--block" type="submit"><span class="btn-label">Увійти</span></button>
        </form>
        <form id="reset-form" novalidate hidden>
          <p class="auth__text">Вкажіть email акаунта — ми надішлемо посилання для створення нового пароля.</p>
          ${field({ id: "r-email", label: "Email", type: "email", required: true, max: 160, autocomplete: "email" })}
          <p class="form-alert form-alert--ok" role="status"></p>
          <button class="pill pill--accent pill--block" type="submit"><span class="btn-label">Надіслати посилання</span></button>
          <button class="link-btn auth__back" type="button" data-back>← Повернутися до входу</button>
        </form>
      </div>

      <div class="auth__panel-body" role="tabpanel" id="panel-register" aria-labelledby="tab-register" hidden>
        <form id="register-form" novalidate>
          ${field({ id: "g-name", label: "Ім’я", required: true, max: 60, autocomplete: "name", placeholder: "Як до вас звертатися" })}
          ${field({ id: "g-email", label: "Email", type: "email", required: true, max: 160, autocomplete: "email", placeholder: "name@company.com" })}
          ${field({ id: "g-company", label: "Бренд або компанія", max: 80, autocomplete: "organization" })}
          ${passwordField({ id: "g-password", label: "Пароль", autocomplete: "new-password", meter: true })}
          <div class="check-field">
            <label class="check"><input type="checkbox" id="g-consent" aria-describedby="g-consent-err"><span class="check__box" aria-hidden="true"></span>
              <span>Погоджуюся на обробку персональних даних для роботи акаунта та зв’язку щодо проєктів</span></label>
            <p class="field__error" id="g-consent-err"></p>
          </div>
          <p class="form-alert" role="alert"></p>
          <button class="pill pill--accent pill--block" type="submit"><span class="btn-label">Створити акаунт</span></button>
        </form>
      </div>

      <div class="auth__divider"><span>або</span></div>
      <div class="auth__social">
        <button class="social-btn" type="button" data-oauth="Google">${icon.google}Google</button>
        <button class="social-btn" type="button" data-oauth="GitHub">${icon.github}GitHub</button>
      </div>
      <p class="auth__note" id="auth-note"></p>
    </div>`;
    document.body.append(dialog);

    const $ = (s) => dialog.querySelector(s);
    const tabs = [$("#tab-login"), $("#tab-register")];
    tabs.forEach((tab, i) => {
      tab.addEventListener("click", () => selectTab(i === 0 ? "login" : "register", true));
      tab.addEventListener("keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
        e.preventDefault();
        const next = e.key === "Home" ? 0 : e.key === "End" ? 1 : 1 - i;
        selectTab(next === 0 ? "login" : "register", true);
      });
    });
    $(".auth__close").addEventListener("click", () => close());
    // focus-trap: Tab і Shift+Tab ходять по колу лише всередині вікна
    dialog.addEventListener("keydown", (e) => {
      if (e.key !== "Tab") return;
      const items = [...dialog.querySelectorAll("button, [href], input, select, textarea, [tabindex]")].filter(
        (el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length,
      );
      if (!items.length) return;
      const first = items[0], last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) close(); // клік по фону
    });
    bindPassword(dialog);

    /* вхід */
    const lf = $("#login-form");
    const lEmail = $("#l-email"), lPass = $("#l-password");
    const loginChecks = [
      [lEmail, rules.email],
      [lPass, rules.loginPassword],
    ];
    loginChecks.forEach(([i, c]) => watch(i, c));
    lf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const alert = lf.querySelector(".form-alert");
      alert.textContent = "";
      if (!validateAll(loginChecks)) return;
      const btn = lf.querySelector("[type=submit]");
      setBusy(btn, true);
      try {
        await store.login({ email: lEmail.value, password: lPass.value, remember: $("#l-remember").checked });
        success(`Вітаємо, ${store.user.name.split(/\s+/)[0]}!`);
      } catch (err) {
        alert.textContent = err.message;
        if (err.field === "password") {
          lPass.setAttribute("aria-invalid", "true");
          lPass.select();
        }
      } finally {
        setBusy(btn, false);
      }
    });

    /* відновлення пароля (демо) */
    const rf = $("#reset-form");
    const rEmail = $("#r-email");
    watch(rEmail, rules.email);
    $("[data-forgot]").addEventListener("click", () => {
      lf.hidden = true;
      rf.hidden = false;
      rEmail.value = lEmail.value;
      $("#auth-title").textContent = "Відновлення пароля";
      rEmail.focus();
    });
    $("[data-back]").addEventListener("click", () => showLogin(true));
    rf.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!validateAll([[rEmail, rules.email]])) return;
      rf.querySelector(".form-alert").textContent = `Якщо акаунт ${rEmail.value.trim()} існує, ми надішлемо на нього посилання. Демо-режим: лист не надсилається — зверніться до info@moko.digital.`;
    });

    /* реєстрація */
    const gf = $("#register-form");
    const gName = $("#g-name"), gEmail = $("#g-email"), gCompany = $("#g-company"), gPass = $("#g-password"), gConsent = $("#g-consent");
    const ctx = () => [gName.value.trim(), gEmail.value.split("@")[0], gCompany.value.trim()];
    const regChecks = [
      [gName, rules.name],
      [gEmail, rules.email],
      [gCompany, rules.company],
      [gPass, (v) => rules.newPassword(v, ctx())],
      [gConsent, rules.consent],
    ];
    regChecks.forEach(([i, c]) => watch(i, c));
    bindMeter(gPass, ctx);
    gf.addEventListener("submit", async (e) => {
      e.preventDefault();
      const alert = gf.querySelector(".form-alert");
      alert.textContent = "";
      if (!validateAll(regChecks)) return;
      const btn = gf.querySelector("[type=submit]");
      setBusy(btn, true);
      try {
        await store.register({
          name: gName.value,
          email: gEmail.value,
          company: gCompany.value,
          password: gPass.value,
          remember: true,
        });
        success(`Акаунт створено. Ласкаво просимо, ${store.user.name.split(/\s+/)[0]}!`);
      } catch (err) {
        const target = { email: gEmail, name: gName, password: gPass, company: gCompany }[err.field];
        if (target) {
          setError(target, err.message);
          target.focus();
        } else alert.textContent = err.message;
      } finally {
        setBusy(btn, false);
      }
    });

    /* соцмережі — заглушки */
    dialog.querySelectorAll("[data-oauth]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const provider = btn.dataset.oauth;
        btn.classList.add("is-busy");
        btn.disabled = true;
        setTimeout(() => {
          btn.classList.remove("is-busy");
          btn.disabled = false;
          $("#auth-note").textContent = `Вхід через ${provider} — демо-заглушка: тут відкриється вікно ${provider} після підключення OAuth. Поки що скористайтеся email і паролем.`;
        }, 650);
      }),
    );
  }

  function updateModeNote() {
    const note = dialog.querySelector("#auth-note");
    note.textContent =
      store.mode === "server"
        ? "Пароль зберігається лише у вигляді хешу PBKDF2 на сервері MOKO."
        : "Демо-режим: акаунт живе в цьому браузері (localStorage), пароль зберігається як хеш PBKDF2.";
  }

  function showLogin(focus) {
    dialog.querySelector("#login-form").hidden = false;
    dialog.querySelector("#reset-form").hidden = true;
    dialog.querySelector("#auth-title").textContent = "З поверненням!";
    if (focus) dialog.querySelector("#l-email").focus();
  }

  function selectTab(name, focusTab) {
    const login = name === "login";
    const [t1, t2] = [dialog.querySelector("#tab-login"), dialog.querySelector("#tab-register")];
    t1.setAttribute("aria-selected", String(login));
    t2.setAttribute("aria-selected", String(!login));
    t1.tabIndex = login ? 0 : -1;
    t2.tabIndex = login ? -1 : 0;
    dialog.querySelector("#panel-login").hidden = !login;
    dialog.querySelector("#panel-register").hidden = login;
    dialog.querySelector(".auth__tabs").dataset.active = name;
    if (login) showLogin(false);
    else dialog.querySelector("#auth-title").textContent = "Створіть акаунт";
    if (focusTab) (login ? t1 : t2).focus();
  }

  function open(tab = "login", { reason = "", onSuccess = null } = {}) {
    if (!dialog) buildDialog();
    pending = onSuccess;
    lastFocus = document.activeElement;
    dialog.querySelectorAll(".form-alert").forEach((a) => (a.textContent = ""));
    const r = dialog.querySelector("#auth-reason");
    r.textContent = reason;
    r.hidden = !reason;
    updateModeNote();
    selectTab(tab, false);
    if (!dialog.open) {
      dialog.classList.remove("is-closing");
      dialog.showModal();
      document.documentElement.classList.add("has-modal");
    }
    requestAnimationFrame(() => dialog.querySelector(tab === "login" ? "#l-email" : "#g-name").focus());
  }

  function close({ restoreFocus = true } = {}) {
    if (!dialog || !dialog.open) return;
    const finish = () => {
      dialog.classList.remove("is-closing");
      dialog.close();
      document.documentElement.classList.remove("has-modal");
      if (restoreFocus && lastFocus && document.contains(lastFocus)) lastFocus.focus({ preventScroll: true });
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return finish();
    dialog.classList.add("is-closing");
    setTimeout(finish, 220);
  }

  function success(message) {
    const cb = pending;
    pending = null;
    dialog.querySelectorAll("form").forEach((f) => f.reset());
    dialog.querySelectorAll("[aria-invalid]").forEach((i) => setError(i, ""));
    dialog.querySelectorAll(".meter").forEach((m) => (m.dataset.score = 0));
    close({ restoreFocus: !cb });
    toast(message, "ok");
    if (cb) setTimeout(cb, 60);
  }

  /* ---------- шапка: кнопка «Увійти» / аватар з меню ---------- */
  const slot = document.getElementById("account-slot");
  const navExtra = document.getElementById("nav-account");

  function renderHeader() {
    const u = store.user;
    if (!u) {
      slot.innerHTML = `<button class="btn-login" type="button" data-auth="login">${icon.user}<span>Увійти</span></button>`;
      navExtra.innerHTML = `<button class="nav-link" type="button" data-auth="login">Увійти</button><button class="nav-link" type="button" data-auth="register">Реєстрація</button>`;
      return;
    }
    const first = u.name.split(/\s+/)[0];
    slot.innerHTML = `
      <div class="account-menu">
        <button class="avatar-btn" type="button" id="account-trigger" aria-haspopup="menu" aria-expanded="false" aria-controls="account-dropdown">
          <span class="avatar" aria-hidden="true">${esc(initials(u.name))}</span><span class="avatar-btn__name">${esc(first)}</span>
          <span class="visually-hidden">Меню акаунта ${esc(u.name)}</span><svg class="i caret" viewBox="0 0 24 24" aria-hidden="true"><path d="m7 10 5 5 5-5"/></svg>
        </button>
        <div class="dropdown" id="account-dropdown" role="menu" aria-labelledby="account-trigger" hidden>
          <div class="dropdown__head"><strong>${esc(u.name)}</strong><span>${esc(u.email)}</span></div>
          <a role="menuitem" href="index.html?page=account">${icon.user}Особистий кабінет</a>
          <a role="menuitem" href="index.html?page=account#briefs">${icon.file}Мої брифи</a>
          <a role="menuitem" href="index.html?page=account#favorites">${icon.bookmark}Обрані кейси</a>
          <a role="menuitem" href="index.html?page=account#settings">${icon.gear}Налаштування</a>
          <button role="menuitem" type="button" data-logout>${icon.logout}Вийти</button>
        </div>
      </div>`;
    navExtra.innerHTML = `<a class="nav-link" href="index.html?page=account">Особистий кабінет</a><button class="nav-link" type="button" data-logout>Вийти</button>`;
    bindMenu();
  }

  function bindMenu() {
    const trigger = slot.querySelector("#account-trigger");
    const menu = slot.querySelector("#account-dropdown");
    const items = () => [...menu.querySelectorAll("[role=menuitem]")];
    const setOpen = (open, focusFirst) => {
      menu.hidden = !open;
      trigger.setAttribute("aria-expanded", String(open));
      if (open && focusFirst) items()[0].focus();
    };
    trigger.addEventListener("click", () => setOpen(menu.hidden, false));
    trigger.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true, true);
      }
    });
    menu.addEventListener("keydown", (e) => {
      const list = items();
      const i = list.indexOf(document.activeElement);
      if (e.key === "ArrowDown") list[(i + 1) % list.length].focus();
      else if (e.key === "ArrowUp") list[(i - 1 + list.length) % list.length].focus();
      else if (e.key === "Home") list[0].focus();
      else if (e.key === "End") list[list.length - 1].focus();
      else if (e.key === "Escape") {
        setOpen(false);
        trigger.focus();
      } else if (e.key === "Tab") setOpen(false);
      else return;
      e.preventDefault();
    });
    menu.addEventListener("click", (e) => {
      if (e.target.closest("[role=menuitem]")) setOpen(false);
    });
  }

  /* клік поза меню закриває його (один слухач на весь документ) */
  document.addEventListener(
    "pointerdown",
    (e) => {
      const menu = slot.querySelector("#account-dropdown");
      if (menu && !menu.hidden && !e.target.closest(".account-menu")) {
        menu.hidden = true;
        slot.querySelector("#account-trigger").setAttribute("aria-expanded", "false");
      }
    },
    { capture: true },
  );

  async function logout() {
    await store.logout();
    toast("Ви вийшли з акаунта.");
  }

  /* делегування: будь-яка кнопка з data-auth / data-logout */
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-auth]");
    if (a) {
      e.preventDefault();
      open(a.dataset.auth);
      return;
    }
    const l = e.target.closest("[data-logout]");
    if (l) {
      e.preventDefault();
      logout();
    }
  });

  store.on("auth", renderHeader);
  renderHeader();

  window.MOKO.auth = { open, close, toast };
  window.MOKO.forms = { rules, strength, setError, watch, validateAll, bindPassword, bindMeter, setBusy };
  window.MOKO.toast = toast;
})();
