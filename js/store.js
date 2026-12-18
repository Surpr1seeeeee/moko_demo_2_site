/* MOKO — стан застосунку: акаунт, обране, чернетка брифу, надіслані брифи.
 *
 * Два режими, обираються автоматично:
 *  • server — сайт відкрито через server.py: акаунти й дані в SQLite, сесія в HttpOnly-cookie;
 *  • local  — сайт відкрито як файл або зі статичного хостингу: усе зберігається в localStorage,
 *             паролі хешуються PBKDF2 (WebCrypto). Це демо, а не захищене сховище.
 * Гості теж можуть додавати кейси в обране й мати чернетку — після входу дані переносяться в акаунт.
 */
(function () {
  "use strict";

  const NS = "moko:v1:";
  const PBKDF2_ITERATIONS = 600000;
  const LOCAL_SESSION_DAYS = 30;
  const events = new EventTarget();
  const emit = (type, detail) => events.dispatchEvent(new CustomEvent(type, { detail }));

  /* ---------- безпечна робота зі сховищем (приватний режим, переповнення) ---------- */
  function probe(kind) {
    try {
      const s = window[kind];
      s.setItem(NS + "probe", "1");
      s.removeItem(NS + "probe");
      return s;
    } catch {
      return null;
    }
  }
  const LS = probe("localStorage");
  const SS = probe("sessionStorage");
  const memory = new Map();

  function read(key, area = LS) {
    try {
      const raw = area ? area.getItem(NS + key) : memory.get(key);
      return raw == null ? null : JSON.parse(raw);
    } catch {
      return null;
    }
  }
  function write(key, value, area = LS) {
    const raw = JSON.stringify(value);
    try {
      if (area) area.setItem(NS + key, raw);
      else memory.set(key, raw);
    } catch (err) {
      console.warn("MOKO: не вдалося зберегти дані", err);
    }
  }
  function remove(key, area = LS) {
    try {
      if (area) area.removeItem(NS + key);
      else memory.delete(key);
    } catch {
      /* ignore */
    }
  }

  class AuthError extends Error {
    constructor(message, field) {
      super(message);
      this.field = field || null;
    }
  }

  const uid = () =>
    window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const nowISO = () => new Date().toISOString();
  const normEmail = (e) => String(e || "").trim().toLowerCase();
  const publicUser = (u) =>
    u && { id: u.id, name: u.name, email: u.email, company: u.company || "", createdAt: u.createdAt };

  /* ---------- стан ---------- */
  const app = { mode: "local", smtp: false, user: null };
  let data = emptyState();

  function emptyState() {
    return { favorites: [], draft: null, briefs: [] };
  }
  function sanitizeState(s) {
    s = s || {};
    return {
      favorites: Array.isArray(s.favorites) ? s.favorites.filter((x) => typeof x === "string") : [],
      draft: s.draft && typeof s.draft === "object" ? s.draft : null,
      briefs: Array.isArray(s.briefs) ? s.briefs : [],
    };
  }
  const stateKey = () => (app.user ? "state:" + app.user.id : "state:guest");
  const loadLocal = (key) => sanitizeState(read(key));
  function persist() {
    write(stateKey(), data);
  }

  /* ---------- сервер ---------- */
  async function detectServer() {
    if (!/^https?:$/.test(location.protocol)) return false;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const r = await fetch("api/health", { cache: "no-store", signal: ctrl.signal, credentials: "same-origin" });
      if (!r.ok) return false;
      const j = await r.json();
      if (j && j.ok === true && j.app === "moko") {
        app.smtp = !!j.smtp;
        return true;
      }
    } catch {
      /* статичний хостинг або сервер вимкнено */
    } finally {
      clearTimeout(timer);
    }
    return false;
  }

  async function api(path, { method = "GET", body } = {}) {
    let res;
    try {
      res = await fetch("api/" + path, {
        method,
        credentials: "same-origin",
        cache: "no-store",
        headers: body !== undefined ? { "Content-Type": "application/json" } : {},
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new AuthError("Немає зв’язку із сервером. Перевірте, чи запущено server.py, і спробуйте ще раз.");
    }
    let payload = null;
    try {
      payload = await res.json();
    } catch {
      /* порожня відповідь */
    }
    if (!res.ok) {
      const fallback =
        res.status === 429
          ? "Забагато спроб. Зачекайте хвилину й спробуйте знову."
          : res.status >= 500
            ? "Сервер тимчасово не відповідає. Спробуйте трохи пізніше."
            : "Не вдалося виконати дію. Спробуйте ще раз.";
      const err = new AuthError((payload && payload.error) || fallback, payload && payload.field);
      err.status = res.status;
      throw err;
    }
    return payload || {};
  }

  /* ---------- локальні акаунти (демо) ---------- */
  const b64 = (bytes) => btoa(String.fromCharCode(...bytes));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  async function pbkdf2(password, salt, iterations) {
    if (!(window.crypto && crypto.subtle)) {
      throw new AuthError(
        "Демо-акаунти потребують захищеного з’єднання: відкрийте сайт через server.py, localhost або HTTPS.",
      );
    }
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, [
      "deriveBits",
    ]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
    return new Uint8Array(bits);
  }
  function sameBytes(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }
  const localUsers = () => read("users") || {};

  function saveLocalSession(user, remember) {
    const session = { uid: user.id, exp: Date.now() + (remember ? LOCAL_SESSION_DAYS * 864e5 : 12 * 36e5) };
    remove("session", LS);
    remove("session", SS);
    write("session", session, remember ? LS : SS);
  }
  function restoreLocalSession() {
    const session = read("session", SS) || read("session", LS);
    if (!session || !session.uid || session.exp < Date.now()) return null;
    const user = Object.values(localUsers()).find((u) => u.id === session.uid);
    return user ? publicUser(user) : null;
  }

  /* ---------- перенесення гостьових даних в акаунт ---------- */
  function mergeGuestInto(target) {
    const guest = loadLocal("state:guest");
    const favorites = [...new Set([...target.favorites, ...guest.favorites])];
    let draft = target.draft;
    if (guest.draft && (!draft || String(guest.draft.updatedAt || "") > String(draft.updatedAt || ""))) {
      draft = guest.draft;
    }
    remove("state:guest");
    return { ...target, favorites, draft };
  }

  async function adoptUser(user, { merge }) {
    app.user = user;
    write("user-cache", { ...user, mode: app.mode });
    if (app.mode === "server") {
      let server = emptyState();
      try {
        server = sanitizeState(await api("state"));
      } catch {
        /* покажемо, що є */
      }
      data = merge ? mergeGuestInto(server) : server;
      if (merge) syncServer({ favorites: data.favorites, draft: data.draft });
      persist(); // локальний кеш для швидкого старту
    } else {
      data = loadLocal(stateKey());
      if (merge) data = mergeGuestInto(data);
      persist();
    }
    emit("auth", app.user);
    emit("favorites", data.favorites.slice());
    emit("draft", data.draft);
  }

  function dropUser() {
    app.user = null;
    remove("user-cache");
    data = loadLocal("state:guest");
    emit("auth", null);
    emit("favorites", data.favorites.slice());
    emit("draft", data.draft);
  }

  let syncTimer = null;
  let pendingSync = {};
  function syncServer(patch, delay = 0) {
    if (app.mode !== "server" || !app.user) return;
    Object.assign(pendingSync, patch);
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      const body = pendingSync;
      pendingSync = {};
      api("state", { method: "PUT", body }).catch((err) => emit("sync-error", err));
    }, delay);
  }

  /* ---------- ініціалізація ---------- */
  const cached = read("user-cache");
  if (cached && cached.id) app.user = publicUser(cached); // миттєвий аватар до перевірки сесії
  data = loadLocal(stateKey());

  const ready = (async () => {
    const onServer = await detectServer();
    app.mode = onServer ? "server" : "local";
    let user = null;
    if (onServer) {
      try {
        user = (await api("me")).user || null;
      } catch {
        user = null;
      }
    } else {
      user = restoreLocalSession();
    }
    if (user) await adoptUser(user, { merge: false });
    else if (app.user) dropUser();
    else {
      data = loadLocal("state:guest");
      emit("favorites", data.favorites.slice());
    }
    emit("ready", { mode: app.mode, user: app.user });
    return app;
  })();

  /* синхронізація між вкладками (локальний режим і гостьові дані) */
  window.addEventListener("storage", (e) => {
    if (!e.key || !e.key.startsWith(NS)) return;
    const key = e.key.slice(NS.length);
    if (key === "session" && app.mode === "local") {
      const user = restoreLocalSession();
      if (user && (!app.user || app.user.id !== user.id)) adoptUser(user, { merge: false });
      else if (!user && app.user) dropUser();
    } else if (key === stateKey()) {
      data = loadLocal(key);
      emit("favorites", data.favorites.slice());
      emit("draft", data.draft);
    }
  });

  /* ---------- публічне API ---------- */
  async function register({ name, email, company, password, remember }) {
    await ready;
    name = String(name || "").trim();
    company = String(company || "").trim();
    email = normEmail(email);
    if (app.mode === "server") {
      const { user } = await api("register", { method: "POST", body: { name, email, company, password, remember: !!remember } });
      await adoptUser(user, { merge: true });
      return app.user;
    }
    const users = localUsers();
    if (users[email]) throw new AuthError("Акаунт із цим email уже існує. Увійдіть або відновіть пароль.", "email");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
    const user = { id: uid(), name, email, company, createdAt: nowISO(), salt: b64(salt), hash: b64(hash), iter: PBKDF2_ITERATIONS };
    users[email] = user;
    write("users", users);
    saveLocalSession(user, remember);
    await adoptUser(publicUser(user), { merge: true });
    return app.user;
  }

  async function login({ email, password, remember }) {
    await ready;
    email = normEmail(email);
    if (app.mode === "server") {
      const { user } = await api("login", { method: "POST", body: { email, password, remember: !!remember } });
      await adoptUser(user, { merge: true });
      return app.user;
    }
    const user = localUsers()[email];
    // однакове повідомлення для «немає акаунта» і «невірний пароль», щоб не розкривати, хто зареєстрований
    const fail = () => new AuthError("Невірний email або пароль. Перевірте розкладку та Caps Lock.", "password");
    if (!user) {
      await pbkdf2(password, crypto.getRandomValues(new Uint8Array(16)), PBKDF2_ITERATIONS); // вирівнюємо час відповіді
      throw fail();
    }
    const hash = await pbkdf2(password, unb64(user.salt), user.iter || PBKDF2_ITERATIONS);
    if (!sameBytes(hash, unb64(user.hash))) throw fail();
    saveLocalSession(user, remember);
    await adoptUser(publicUser(user), { merge: true });
    return app.user;
  }

  async function logout() {
    await ready;
    if (app.mode === "server") {
      try {
        await api("logout", { method: "POST", body: {} });
      } catch {
        /* локально все одно виходимо */
      }
      // дані акаунта живуть на сервері — локальну копію прибираємо, щоб її не побачив наступний користувач
      if (app.user) remove("state:" + app.user.id);
    } else {
      remove("session", LS);
      remove("session", SS);
    }
    dropUser();
  }

  async function updateProfile({ name, company }) {
    await ready;
    if (!app.user) throw new AuthError("Спершу увійдіть в акаунт.");
    name = String(name || "").trim();
    company = String(company || "").trim();
    if (app.mode === "server") {
      const { user } = await api("me", { method: "PATCH", body: { name, company } });
      app.user = user;
    } else {
      const users = localUsers();
      const u = users[normEmail(app.user.email)];
      if (!u) throw new AuthError("Акаунт не знайдено. Увійдіть знову.");
      Object.assign(u, { name, company });
      write("users", users);
      app.user = publicUser(u);
    }
    write("user-cache", { ...app.user, mode: app.mode });
    emit("auth", app.user);
    return app.user;
  }

  async function changePassword({ current, next }) {
    await ready;
    if (!app.user) throw new AuthError("Спершу увійдіть в акаунт.");
    if (app.mode === "server") {
      await api("password", { method: "POST", body: { current, next } });
      return;
    }
    const users = localUsers();
    const u = users[normEmail(app.user.email)];
    const hash = await pbkdf2(current, unb64(u.salt), u.iter || PBKDF2_ITERATIONS);
    if (!sameBytes(hash, unb64(u.hash))) throw new AuthError("Поточний пароль введено неправильно.", "current");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    u.salt = b64(salt);
    u.hash = b64(await pbkdf2(next, salt, PBKDF2_ITERATIONS));
    u.iter = PBKDF2_ITERATIONS;
    write("users", users);
  }

  /* обране */
  const isFavorite = (slug) => data.favorites.includes(slug);
  function toggleFavorite(slug, force) {
    const on = force === undefined ? !isFavorite(slug) : !!force;
    data.favorites = on ? [...new Set([...data.favorites, slug])] : data.favorites.filter((s) => s !== slug);
    persist();
    syncServer({ favorites: data.favorites });
    emit("favorites", data.favorites.slice());
    return on;
  }

  /* чернетка брифу */
  const getDraft = () => (data.draft ? { ...data.draft } : null);
  function saveDraft(draft) {
    data.draft = { ...draft, updatedAt: nowISO() };
    persist();
    syncServer({ draft: data.draft }, 800);
    emit("draft", data.draft);
    return data.draft;
  }
  function clearDraft() {
    data.draft = null;
    persist();
    syncServer({ draft: null });
    emit("draft", null);
  }

  /* надіслані брифи */
  async function listBriefs() {
    await ready;
    if (!app.user) return [];
    if (app.mode === "server") return (await api("briefs")).briefs || [];
    return data.briefs.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }
  async function submitBrief(fields) {
    await ready;
    if (!app.user) throw new AuthError("Увійдіть, щоб надіслати бриф.");
    let brief;
    if (app.mode === "server") {
      brief = (await api("briefs", { method: "POST", body: fields })).brief;
    } else {
      brief = { ...fields, id: uid(), createdAt: nowISO(), status: "demo" };
      data.briefs = [brief, ...data.briefs];
      persist();
    }
    clearDraft();
    emit("briefs", brief);
    return brief;
  }
  async function deleteBrief(id) {
    await ready;
    if (app.mode === "server") await api("briefs/" + encodeURIComponent(id), { method: "DELETE" });
    else {
      data.briefs = data.briefs.filter((b) => b.id !== id);
      persist();
    }
    emit("briefs", null);
  }

  window.MOKO = window.MOKO || {};
  window.MOKO.store = {
    ready,
    AuthError,
    on(type, fn) {
      const h = (e) => fn(e.detail);
      events.addEventListener(type, h);
      return () => events.removeEventListener(type, h);
    },
    get mode() {
      return app.mode;
    },
    get smtp() {
      return app.smtp;
    },
    get user() {
      return app.user;
    },
    register,
    login,
    logout,
    updateProfile,
    changePassword,
    favorites: () => data.favorites.slice(),
    isFavorite,
    toggleFavorite,
    getDraft,
    saveDraft,
    clearDraft,
    listBriefs,
    submitBrief,
    deleteBrief,
  };
})();
