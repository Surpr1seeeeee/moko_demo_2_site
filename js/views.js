/* MOKO — шаблони сторінок. Кожна функція повертає HTML-рядок; інтерактивність додає app.js.
 * Увесь текст із даних проходить через esc(), тож користувацькі значення (ім’я, бриф) безпечні.
 */
(function () {
  "use strict";
  const D = window.MOKO.data;

  const esc = (s) =>
    String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const href = (page, query = "") => "index.html" + (page ? "?page=" + page : "") + query;

  const caseBySlug = new Map(D.CASES.map((c) => [c.slug, c]));
  const serviceBySlug = new Map(D.SERVICES.map((s, i) => [s.slug, { ...s, index: i }]));
  const BRIEF_SERVICES = [...D.SERVICES.map((s) => s.tag), "Потрібна порада"];

  /* ---------- іконки ---------- */
  const icon = {
    bookmark:
      '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.75h11c.55 0 1 .45 1 1V20.5l-6.5-4.25L5.5 20.5V4.75c0-.55.45-1 1-1z"/></svg>',
    user: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8.5" r="4"/><path d="M4.5 20.25c.9-3.6 3.9-5.5 7.5-5.5s6.6 1.9 7.5 5.5"/></svg>',
    search:
      '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg>',
    eye: '<svg class="i i-eye" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/></svg>',
    eyeOff:
      '<svg class="i i-eye-off" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 5.6c.45-.07.92-.1 1.4-.1 6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.7M6.4 6.9C3.9 8.6 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.45 4.2-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
    close: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    logout:
      '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4.5h4.5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H14M10 8l-4 4 4 4M6 12h10"/></svg>',
    file: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4M9 12h6M9 15.5h6"/></svg>',
    gear: '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M21.2 12h-2.4M5.2 12H2.8M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7M18.5 18.5l-1.7-1.7M7.2 7.2 5.5 5.5"/></svg>',
    google:
      '<svg class="i i-brand" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.6 12.23c0-.68-.06-1.36-.18-2.02H12v3.83h5.39a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.9-1.75 2.98-4.33 2.98-7.33z"/><path fill="#34A853" d="M12 22c2.7 0 4.97-.9 6.62-2.43l-3.23-2.5c-.9.6-2.04.96-3.39.96-2.6 0-4.8-1.76-5.59-4.12H3.08v2.58A10 10 0 0 0 12 22z"/><path fill="#FBBC05" d="M6.41 13.9a6 6 0 0 1 0-3.8V7.52H3.08a10 10 0 0 0 0 8.96z"/><path fill="#EA4335" d="M12 5.98c1.47 0 2.79.5 3.83 1.5l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.92 5.52l3.33 2.58C7.2 7.74 9.4 5.98 12 5.98z"/></svg>',
    github:
      '<svg class="i i-brand" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.9-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.9 1.52 2.34 1.08 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.94 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.6 9.6 0 0 1 5 0c1.91-1.3 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.84-2.34 4.69-4.57 4.93.36.31.68.92.68 1.85v2.75c0 .27.18.58.69.48A10 10 0 0 0 12 2z"/></svg>',
  };

  /* Пласка усмішка: фолбек для 3D, фавікон-стиль, бренд у вікні входу. */
  function smileSvg(id, cls = "") {
    const g = "smile-g-" + id;
    return `<svg class="${cls}" viewBox="0 0 240 200" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${g}" x1="0" y1="0" x2="1" y2="0.35">
          <stop offset="0" stop-color="#a780ff"/><stop offset=".48" stop-color="#f6f5ff"/><stop offset="1" stop-color="#b9a4ff"/>
        </linearGradient>
      </defs>
      <rect x="72" y="38" width="26" height="50" rx="13" fill="url(#${g})"/>
      <rect x="142" y="38" width="26" height="50" rx="13" fill="url(#${g})"/>
      <path d="M44 112c18 40 46 58 76 58s58-18 76-58" fill="none" stroke="url(#${g})" stroke-width="30" stroke-linecap="round"/>
    </svg>`;
  }

  /* Пласка версія 3D-«квітки» для першого екрана: показується до завантаження Three.js і без WebGL. */
  const BLOOM_PATH = (() => {
    const pts = [];
    for (let i = 0; i < 240; i++) {
      const a = (i / 240) * Math.PI * 2;
      const c = Math.cos(5 * a);
      const r = 86 * (1 + 0.15 * (Math.pow(Math.sqrt(c * c + 0.01), 0.6) - 0.55));
      pts.push(`${(120 + r * Math.cos(a)).toFixed(1)} ${(120 - r * Math.sin(a)).toFixed(1)}`);
    }
    return "M" + pts.join("L") + "Z";
  })();
  function bloomSvg(cls = "") {
    return `<svg class="${cls}" viewBox="0 0 240 240" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="bloom-g" cx="38%" cy="30%" r="78%">
          <stop offset="0" stop-color="#9aa1ff"/><stop offset=".45" stop-color="#6670ff"/><stop offset="1" stop-color="#2f37c9"/>
        </radialGradient>
      </defs>
      <path d="${BLOOM_PATH}" fill="url(#bloom-g)"/>
      <ellipse cx="102" cy="100" rx="7" ry="15" fill="#0b0c16" transform="rotate(-4 102 100)"/>
      <ellipse cx="139" cy="103" rx="7" ry="15" fill="#0b0c16" transform="rotate(-3 139 103)"/>
      <path d="M84 123c10 21 23 29 37 29s25-6 35-25" fill="none" stroke="#0b0c16" stroke-width="8" stroke-linecap="round"/>
    </svg>`;
  }

  /* ---------- примітиви ---------- */
  function img(path, alt, { cls = "", eager = false, priority = false } = {}) {
    const size = D.IMAGE_SIZES[path];
    return `<img src="assets/img/${esc(path)}" alt="${esc(alt)}"${size ? ` width="${size[0]}" height="${size[1]}"` : ""}${
      eager ? "" : ' loading="lazy"'
    } decoding="async"${priority ? ' fetchpriority="high"' : ""}${cls ? ` class="${cls}"` : ""}>`;
  }

  function caseMedia(c, { cover, eager } = {}) {
    const src = "cases/" + (cover || c.hero.src);
    if (c.hero.poster && !cover) {
      return `<div class="poster${c.hero.dark ? " poster--dark" : ""}">${img(src, c.name, { eager })}<span aria-hidden="true">${esc(
        c.hero.poster,
      )}</span></div>`;
    }
    return img(src, c.name, { eager, priority: eager });
  }

  function favButton(c, { big = false } = {}) {
    return `<button class="fav${big ? " fav--big" : ""}" type="button" data-fav="${esc(c.slug)}" aria-pressed="false"
      aria-label="Додати «${esc(c.name)}» в обране" title="В обране">${icon.bookmark}${
        big ? '<span class="fav__text">В обране</span>' : ""
      }</button>`;
  }

  function caseCard(c, { cover = c.cover, eager = false } = {}) {
    return `<article class="case-card reveal" data-slug="${esc(c.slug)}" data-tags="${esc(c.tags.join(" "))}">
      <a class="case-card__link" href="${href(c.slug)}">
        <div class="cover">${caseMedia(c, { cover, eager })}</div>
        <h3>${esc(c.name)} <span class="arrow" aria-hidden="true">↗</span></h3>
        <p class="case-card__sub">${esc(c.tagline)}</p>
      </a>
      ${favButton(c)}
    </article>`;
  }

  const serviceTile = (s) =>
    `<a class="tile tile--link reveal" href="${href(s.slug)}"><strong>${esc(s.name)} <span aria-hidden="true">↗</span></strong><span>${esc(
      s.question,
    )}</span></a>`;

  const processTiles = () =>
    `<div class="tiles">${D.PROCESS.map(
      (p) => `<div class="tile reveal"><b>${esc(p.n)}</b><strong>${esc(p.title)}</strong><span>${esc(p.text)}</span></div>`,
    ).join("")}</div>`;

  const faqList = (items) =>
    `<div class="faq">${items
      .map((f) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`)
      .join("")}</div>`;

  const clients = () =>
    `<aside class="clients container" aria-label="Клієнти MOKO">${D.CLIENTS.map((c) => img("clients/" + c.logo, c.name)).join(
      "",
    )}</aside>`;

  const invite = () => `<aside class="invite container" aria-label="Запрошення до співпраці">
      <h2>Маєте ідею?</h2>
      <a class="pill pill--accent" href="${href("brief")}">Заповнити бриф <b aria-hidden="true">↗</b></a>
    </aside>`;

  const sectionHead = (title, link, linkText, tag = "h2") =>
    `<div class="row"><${tag}>${esc(title)}<em>.</em></${tag}>${
      link ? `<a class="row__link" href="${link}">${esc(linkText)}</a>` : ""
    }</div>`;

  /* ---------- сторінки ---------- */
  function home() {
    return `
    <section class="hero" aria-labelledby="hero-title">
      <div class="container hero__inner">
        <div class="hero__copy">
          <p class="label">Київ, Україна</p>
          <h1 id="hero-title"><span>MAKE YOUR</span> <span>BRAND</span> <span>POWERFUL<em>.</em></span></h1>
          <p class="hero__lead">Ми — креативна digital-агенція MOKO. Створюємо стратегії, кампанії та відео для брендів в Україні й за кордоном.</p>
          <div class="actions">
            <a class="pill pill--light pill--lg" href="${href("cases")}">Наші кейси <b aria-hidden="true">↓</b></a>
            <a class="link-arrow" href="${href("services")}">Що ми робимо <b aria-hidden="true">↘</b></a>
          </div>
        </div>
        <div class="smile-stage" data-smile tabindex="0" role="button"
          aria-label="3D-квітка MOKO з усмішкою. Натисніть, і вона підстрибне.">
          ${bloomSvg("smile-fallback")}
          <i class="star" aria-hidden="true"></i><i class="star" aria-hidden="true"></i>
        </div>
      </div>
    </section>
    ${clients()}
    <section class="section container">
      ${sectionHead("Вибрані кейси", href("cases"), "Усі кейси →")}
      <div class="grid cards">${D.HOME_CASES.map((s) => caseCard(caseBySlug.get(s))).join("")}</div>
    </section>
    <section class="section container">
      ${sectionHead("Послуги", href("services"), "Усі напрями →")}
      <div class="tiles">${D.SERVICES.map(serviceTile).join("")}</div>
    </section>
    <section class="section container">
      ${sectionHead("Команда", href("about"), "Про агенцію →")}
      <div class="faces">${D.TEAM.map((m) => img("team/" + m.photo, `${m.name}, ${m.role}`, { cls: "reveal" })).join("")}</div>
    </section>
    <section class="section container">
      <h2>Як працюємо<em>.</em></h2>
      ${processTiles()}
    </section>
    <section class="section container">
      ${sectionHead("Часті запитання", href("faq"), "Усі відповіді →")}
      ${faqList(D.FAQ.slice(0, 3))}
    </section>
    ${invite()}`;
  }

  function cases() {
    const chips = [
      `<button class="chip" type="button" data-filter="" aria-pressed="true">Усі</button>`,
      ...D.SERVICES.map(
        (s) => `<button class="chip" type="button" data-filter="${s.slug}" aria-pressed="false">${esc(s.tag)}</button>`,
      ),
      `<button class="chip chip--fav" type="button" data-filter="__fav" aria-pressed="false">${icon.bookmark}Обране <span class="chip__count" data-fav-count></span></button>`,
    ].join("");
    return `
    <section class="section container catalog" id="cases">
      <h1>Кейси<em>.</em></h1>
      <div class="catalog__tools">
        <label class="search">
          <span class="visually-hidden">Пошук кейсів</span>${icon.search}
          <input id="search" type="search" placeholder="Знайти бренд або проєкт" autocomplete="off" enterkeyhint="search">
        </label>
        <div class="chips filters" role="group" aria-label="Фільтр за напрямом">${chips}</div>
      </div>
      <h2 class="visually-hidden">Список проєктів</h2>
      <p id="count" class="catalog__count" aria-live="polite">Проєктів — ${D.CASES.length}</p>
      <div class="grid cards" id="cards">${D.CASES.map((c, i) => caseCard(c, { eager: i < 2 })).join("")}</div>
      <div class="empty" id="empty" hidden>
        <p>Нічого не знайшли. Змініть запит або виберіть «Усі».</p>
        <button class="chip" type="button" data-reset>Показати всі кейси</button>
      </div>
    </section>
    ${invite()}`;
  }

  function casePage(c) {
    const next = caseBySlug.get(c.next) || D.CASES[(D.CASES.indexOf(c) + 1) % D.CASES.length];
    const chips = c.tags
      .map((t) => serviceBySlug.get(t))
      .map((s) => `<a class="chip" href="${href(s.slug)}">${esc(s.tag)} <span aria-hidden="true">↗</span></a>`)
      .join("");
    const scene = c.scene ? img("cases/" + c.scene.src, c.scene.decorative ? "" : c.name + " — матеріали проєкту", { cls: "scene" }) : "";
    return `
    <article class="story container">
      <a class="back" href="${href("cases")}">← Усі кейси</a>
      <div class="story__head">
        <h1>${esc(c.name)}<em>.</em></h1>
        ${favButton(c, { big: true })}
      </div>
      <div class="grid story__intro">
        <div class="story__media">${caseMedia(c, { eager: true })}</div>
        <div>
          <h2 class="h3">${esc(c.tagline)}</h2>
          <p>${esc(c.task)}</p>
          <div class="chips">${chips}</div>
        </div>
      </div>
      <div class="results">${c.results.map((r) => `<strong class="reveal">${esc(r)}</strong>`).join("")}</div>
      <div class="grid${scene ? "" : " grid--single"}">
        <div>
          <h2 class="h3">Як це працювало</h2>
          ${c.how.map((p) => `<p>${esc(p)}</p>`).join("")}
        </div>
        ${scene}
      </div>
      <a class="next" href="${href(next.slug)}">Наступний кейс · ${esc(next.name)} →</a>
    </article>
    ${invite()}`;
  }

  function services() {
    return `
    <section class="section container">
      <h1>Що ми робимо<em>.</em></h1>
      <div class="tiles">${D.SERVICES.map(serviceTile).join("")}</div>
    </section>
    <section class="section container">
      <h2>Як працюємо<em>.</em></h2>
      ${processTiles()}
    </section>
    <section class="section container">
      ${sectionHead("Часті запитання", href("faq"), "Усі відповіді →")}
      ${faqList(D.FAQ.slice(0, 4))}
    </section>
    ${invite()}`;
  }

  function servicePage(s) {
    const feat = caseBySlug.get(s.featured.case);
    return `
    <article class="story container">
      <a class="back" href="${href("services")}">← Усі послуги</a>
      <h1>${esc(s.name)}<em>.</em></h1>
      <div class="grid story__intro">
        <div>
          <h2 class="h3">${esc(s.question)}</h2>
          ${s.intro.map((p) => `<p>${esc(p)}</p>`).join("")}
          <a class="chip" href="${href("brief", "&service=" + s.index)}">Заповнити бриф <span aria-hidden="true">↗</span></a>
        </div>
        ${caseCard(feat, { cover: s.featured.cover, eager: true })}
      </div>
    </article>
    <section class="section container grid">
      <div>
        <h2 class="h3">Що входить у роботу</h2>
        <ol class="steps-list">${s.includes.map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
      </div>
      <div>
        <h2 class="h3">Що підготувати для старту</h2>
        ${s.prep.map((p) => `<p>${esc(p)}</p>`).join("")}
        <a class="request" href="${href("contact", "&service=" + s.index)}">Обговорити з командою →</a>
      </div>
    </section>
    <section class="section container">
      <h2 class="h3">Інші послуги</h2>
      <div class="tiles">${s.related.map((r) => serviceTile(serviceBySlug.get(r))).join("")}</div>
    </section>
    ${invite()}`;
  }

  function about() {
    return `
    <section class="section container grid about" id="about">
      <h1>Про MOKO<em>.</em></h1>
      <div>
        <p class="label label--dark">60+ фахівців</p>
        <p>Для кожного бренду збираємо окрему команду. За напрям роботи відповідають стратег, креативна директорка та шеф-дизайнер.</p>
        <p>Серед наших клієнтів — Галичина, Нова пошта, Uklon, DHL, METRO та Crédit Agricole.</p>
        <a class="row__link" href="#team">Познайомитися з командою ↓</a>
      </div>
    </section>
    <section class="section container" id="team">
      <h2>Команда<em>.</em></h2>
      <div class="people">${D.TEAM.map(
        (m) =>
          `<figure class="person reveal">${img("team/" + m.photo, "")}<figcaption><strong>${esc(m.name)}</strong><small>${esc(
            m.role,
          )}</small></figcaption></figure>`,
      ).join("")}</div>
    </section>
    <section class="section container">
      <h2>Як працюємо<em>.</em></h2>
      ${processTiles()}
    </section>
    ${clients()}
    ${invite()}`;
  }

  function faq() {
    return `
    <section class="section container">
      <h1>Часті запитання<em>.</em></h1>
      ${faqList(D.FAQ)}
    </section>
    ${invite()}`;
  }

  const choiceGroup = (legend, values, name) =>
    `<fieldset class="choice"><legend>${esc(legend)}</legend>${values
      .map(
        (v) =>
          `<label><input type="checkbox" name="${name}" value="${esc(v)}"><span>${esc(v)}</span></label>`,
      )
      .join("")}</fieldset>`;

  function field({ id, label, type = "text", required = false, max, placeholder = "", autocomplete = "", textarea = false, hint = "" }) {
    const attrs = `id="${id}" name="${id.replace(/^[a-z]+-/, "")}"${required ? " required" : ""}${
      max ? ` maxlength="${max}"` : ""
    }${placeholder ? ` placeholder="${esc(placeholder)}"` : ""}${autocomplete ? ` autocomplete="${autocomplete}"` : ""} aria-describedby="${id}-err${
      hint ? ` ${id}-hint` : ""
    }"`;
    return `<div class="field">
      <label for="${id}">${esc(label)}${required ? "" : ' <span class="field__opt">за бажанням</span>'}</label>
      ${textarea ? `<textarea ${attrs}></textarea>` : `<input type="${type}" ${attrs}>`}
      ${hint ? `<p class="field__hint" id="${id}-hint">${esc(hint)}</p>` : ""}
      <p class="field__error" id="${id}-err"></p>
    </div>`;
  }

  function contact() {
    return `
    <section id="contact" class="contact">
      <div class="container grid contact__inner">
        <div>
          <h1>Попрацюємо<em>?</em></h1>
          <a class="contact__mail" href="mailto:info@moko.digital">info@moko.digital ↗</a>
          <p><a href="${href("brief")}">Детальний бриф →</a></p>
        </div>
        <form class="contact-form" novalidate>
          ${choiceGroup("Що вас цікавить?", D.SERVICES.map((s) => s.tag), "topics")}
          ${field({ id: "c-name", label: "Ваше ім’я", required: true, max: 100, autocomplete: "name" })}
          ${field({ id: "c-email", label: "Email", type: "email", required: true, max: 160, autocomplete: "email" })}
          ${field({ id: "c-message", label: "Розкажіть про проєкт", required: true, max: 1400, textarea: true })}
          <button class="pill pill--light" type="submit">Надіслати заявку <b aria-hidden="true">↗</b></button>
          <output class="form-status" aria-live="polite">Демо-режим · Листи не надсилаються.</output>
        </form>
      </div>
    </section>`;
  }

  function brief() {
    return `
    <section class="builder container">
      <div class="builder__intro">
        <h1>Бриф<em>.</em></h1>
        <p>Складіть опис проєкту, щоб обговорити його з командою. Чернетка зберігається автоматично — можна повернутися будь-коли.</p>
        <ol class="stepper" aria-label="Кроки брифу">
          <li data-step="0">Про бренд</li><li data-step="1">Завдання</li><li data-step="2">Перевірка</li>
        </ol>
        <progress max="3" value="1" aria-label="Прогрес заповнення брифу"></progress>
        <p id="step" aria-live="polite">Крок 1 з 3</p>
        <p class="draft-status" id="draft-status" hidden></p>
      </div>
      <form id="wizard" class="wizard" novalidate>
        <div class="wizard__panel" data-panel="0">
          <h2 class="h3" tabindex="-1">Про ваш бренд</h2>
          ${field({ id: "b-brand", label: "Назва бренду", required: true, max: 80, placeholder: "Компанія або продукт", autocomplete: "organization" })}
          ${field({ id: "b-aud", label: "Кому ви хочете розповісти про нього?", max: 180, placeholder: "Ваша аудиторія" })}
        </div>
        <div class="wizard__panel" data-panel="1" hidden>
          <h2 class="h3" tabindex="-1">Завдання</h2>
          ${choiceGroup("Напрями роботи", BRIEF_SERVICES, "services")}
          ${field({ id: "b-goal", label: "Якого результату очікуєте?", required: true, max: 680, textarea: true })}
          ${field({ id: "b-terms", label: "Терміни та бюджет", max: 130 })}
        </div>
        <div class="wizard__panel" data-panel="2" hidden>
          <h2 class="h3" tabindex="-1">Ваш бриф</h2>
          <dl class="summary" id="summary"></dl>
          <p class="wizard__note" id="wizard-note"></p>
        </div>
        <div class="wizard__done" hidden></div>
        <div class="controls">
          <button class="btn-ghost" type="button" id="prev" hidden>← Назад</button>
          <button class="btn-ghost" type="button" id="download" hidden>Зберегти TXT ↓</button>
          <button class="pill pill--accent" type="submit" id="forward">Далі →</button>
        </div>
      </form>
    </section>`;
  }

  /* ---------- кабінет ---------- */
  const initials = (name) =>
    String(name || "?")
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();

  function accountLocked() {
    return `
    <section class="section container account-locked">
      <div class="account-locked__card">
        ${smileSvg("lock", "account-locked__smile")}
        <h1>Особистий кабінет<em>.</em></h1>
        <p>Увійдіть, щоб бачити збережені чернетки, надіслані брифи й обрані кейси на будь-якому пристрої.</p>
        <div class="actions">
          <button class="pill pill--accent" type="button" data-auth="login">Увійти</button>
          <button class="btn-ghost" type="button" data-auth="register">Створити акаунт</button>
        </div>
      </div>
    </section>`;
  }

  function accountMeta(user) {
    const since = user.createdAt
      ? new Intl.DateTimeFormat("uk-UA", { day: "numeric", month: "long", year: "numeric" }).format(new Date(user.createdAt))
      : "";
    return [user.email, user.company, since && "з нами з " + since].filter(Boolean).join(" · ");
  }

  function account(user, mode) {
    return `
    <section class="account container">
      <header class="account__head">
        <span class="avatar avatar--xl" aria-hidden="true">${esc(initials(user.name))}</span>
        <div>
          <p class="label label--dark">Особистий кабінет</p>
          <h1>Привіт, ${esc(user.name.split(/\s+/)[0])}<em>.</em></h1>
          <p class="account__meta">${esc(accountMeta(user))}</p>
          <p class="badge${mode === "server" ? " badge--ok" : ""}">${
            mode === "server" ? "Дані зберігаються на сервері MOKO" : "Демо-режим · дані зберігаються в цьому браузері"
          }</p>
        </div>
      </header>
      <nav class="account__nav" aria-label="Розділи кабінету">
        <a href="#briefs">${icon.file}Брифи</a><a href="#favorites">${icon.bookmark}Обране</a><a href="#settings">${icon.gear}Налаштування</a>
      </nav>
      <section class="account__block" id="briefs" aria-labelledby="briefs-title">
        <div class="row"><h2 id="briefs-title" class="h2-sm">Чернетки та брифи</h2><a class="pill pill--accent pill--sm" href="${href(
          "brief",
        )}">Новий бриф <b aria-hidden="true">↗</b></a></div>
        <div id="draft-slot"></div>
        <div id="briefs-slot" aria-live="polite"><p class="muted">Завантажуємо брифи…</p></div>
      </section>
      <section class="account__block" id="favorites" aria-labelledby="fav-title">
        <div class="row"><h2 id="fav-title" class="h2-sm">Обрані кейси</h2><a class="row__link" href="${href("cases")}">До каталогу →</a></div>
        <div id="favorites-slot"></div>
      </section>
      <section class="account__block" id="settings" aria-labelledby="settings-title">
        <h2 id="settings-title" class="h2-sm">Налаштування профілю</h2>
        <div class="settings">
          <form class="panel" id="profile-form" novalidate>
            <h3>Профіль</h3>
            ${field({ id: "p-name", label: "Ім’я", required: true, max: 60, autocomplete: "name" })}
            ${field({ id: "p-company", label: "Бренд або компанія", max: 80, autocomplete: "organization" })}
            <div class="field"><label for="p-email">Email</label><input id="p-email" type="email" value="${esc(
              user.email,
            )}" disabled aria-describedby="p-email-hint"><p class="field__hint" id="p-email-hint">Email змінити не можна — це ваш логін.</p></div>
            <button class="pill pill--accent pill--sm" type="submit">Зберегти зміни</button>
            <p class="form-status" role="status"></p>
          </form>
          <form class="panel" id="password-form" novalidate>
            <h3>Пароль</h3>
            ${passwordField({ id: "pw-current", label: "Поточний пароль", autocomplete: "current-password" })}
            ${passwordField({ id: "pw-next", label: "Новий пароль", autocomplete: "new-password", meter: true })}
            <button class="pill pill--accent pill--sm" type="submit">Змінити пароль</button>
            <p class="form-status" role="status"></p>
          </form>
          <div class="panel panel--plain">
            <h3>Сесія</h3>
            <p class="muted">Вийдіть, якщо користуєтеся чужим пристроєм.</p>
            <button class="btn-ghost btn-danger" type="button" data-logout>${icon.logout}Вийти з акаунта</button>
          </div>
        </div>
      </section>
    </section>`;
  }

  function passwordField({ id, label, autocomplete, meter = false }) {
    return `<div class="field field--password">
      <label for="${id}">${esc(label)}</label>
      <div class="field__control">
        <input id="${id}" name="${id}" type="password" required autocomplete="${autocomplete}" maxlength="128"
          aria-describedby="${id}-err${meter ? ` ${id}-meter` : ""}" spellcheck="false" autocapitalize="off">
        <button class="eye" type="button" aria-controls="${id}" aria-pressed="false" aria-label="Показати пароль">${icon.eye}${icon.eyeOff}</button>
      </div>
      ${
        meter
          ? `<div class="meter" id="${id}-meter" data-score="0"><div class="meter__bar" aria-hidden="true"><i></i><i></i><i></i><i></i></div><p class="meter__text" aria-live="polite">Мінімум 8 символів: літери й цифри.</p></div>`
          : ""
      }
      <p class="field__error" id="${id}-err"></p>
    </div>`;
  }

  /* «Здивована» усмішка для 404: очі стежать за курсором, клік — підморгує. */
  function surprisedFace() {
    return `<button class="nf-face" type="button" data-nf-face aria-label="Підморгнути">
      <svg viewBox="0 0 200 200" aria-hidden="true" focusable="false">
        <defs>
          <radialGradient id="nf-g" cx="35%" cy="30%" r="80%">
            <stop offset="0" stop-color="#7d84f0"/><stop offset=".55" stop-color="#535aca"/><stop offset="1" stop-color="#252a83"/>
          </radialGradient>
          <linearGradient id="nf-w" x1="0" y1="0" x2="1" y2=".4"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#d9d4ff"/></linearGradient>
        </defs>
        <circle cx="100" cy="100" r="94" fill="url(#nf-g)"/>
        <ellipse cx="72" cy="58" rx="26" ry="10" fill="#fff" opacity=".18"/>
        <g class="nf-face__eyes">
          <rect class="nf-face__eye nf-face__eye--l" x="58" y="56" width="20" height="40" rx="10" fill="url(#nf-w)"/>
          <rect class="nf-face__eye nf-face__eye--r" x="122" y="56" width="20" height="40" rx="10" fill="url(#nf-w)"/>
        </g>
        <ellipse class="nf-face__o" cx="100" cy="138" rx="17" ry="21" fill="url(#nf-w)"/>
        <path class="nf-face__smile" d="M66 126c9 20 21 29 34 29s25-9 34-29" fill="none" stroke="url(#nf-w)" stroke-width="15" stroke-linecap="round"/>
      </svg>
    </button>`;
  }

  function notFound(page) {
    const asked = page ? `<p class="nf__path">Запитана адреса: <code>?page=${esc(page)}</code></p>` : "";
    return `
    <section class="nf container" aria-labelledby="nf-title">
      <div class="nf__grid">
        <div class="nf__copy">
          <p class="label label--dark">Помилка 404</p>
          <h1 id="nf-title" class="nf__code"><span class="visually-hidden">404 — сторінку не знайдено</span><span aria-hidden="true">4</span>${surprisedFace()}<span aria-hidden="true">4</span></h1>
          <h2 class="nf__title">Схоже, ця сторінка пішла у відпустку<em>.</em></h2>
          <p class="nf__lead">Не знайшли таку сторінку, зате знайдемо ідею для бренду. Спробуйте пошук або оберіть, куди рушити далі.</p>
          ${asked}
          <div class="actions nf__actions">
            <a class="pill pill--accent" href="index.html">На головну <b aria-hidden="true">→</b></a>
            <a class="btn-ghost" href="${href("cases")}">Дивитись кейси</a>
            <a class="btn-ghost" href="${href("brief")}">Заповнити бриф</a>
          </div>
        </div>
        <div class="nf__search-box">
          <form class="nf__search" role="search" novalidate>
            <label class="search">
              <span class="visually-hidden">Пошук по сайту</span>${icon.search}
              <input id="nf-q" type="search" placeholder="Бренд, послуга або розділ" autocomplete="off" enterkeyhint="search" aria-controls="nf-results">
            </label>
          </form>
          <p class="nf__hint" id="nf-status" aria-live="polite">Популярне зараз:</p>
          <ul class="nf__results" id="nf-results"></ul>
        </div>
      </div>
    </section>`;
  }

  /* індекс для швидкого пошуку (404 та інші сторінки) */
  const SEARCH_INDEX = [
    ...D.CASES.map((c) => ({ href: href(c.slug), title: c.name, sub: c.tagline, type: "Кейс", text: [c.name, c.tagline, c.task, ...c.tags.map((t) => serviceBySlug.get(t).tag)].join(" ") })),
    ...D.SERVICES.map((s) => ({ href: href(s.slug), title: s.name, sub: s.question, type: "Послуга", text: [s.name, s.tag, s.question, ...s.intro].join(" ") })),
    { href: href("about"), title: "Агенція", sub: "Команда та підхід MOKO", type: "Розділ", text: "агенція команда про нас moko" },
    { href: href("faq"), title: "Часті запитання", sub: "Вартість, терміни, бриф", type: "Розділ", text: "faq питання вартість терміни" },
    { href: href("contact"), title: "Контакти", sub: "info@moko.digital", type: "Розділ", text: "контакти пошта зв’язок заявка" },
    { href: href("brief"), title: "Бриф", sub: "Опишіть проєкт за 3 кроки", type: "Розділ", text: "бриф заявка проєкт" },
  ];
  const norm = (t) => String(t).toLowerCase().replace(/[’'`ʼ]/g, "").replace(/\s+/g, " ").trim();
  function search(query, limit = 6) {
    const q = norm(query);
    if (!q) return [];
    const words = q.split(" ");
    return SEARCH_INDEX.map((item) => {
      const title = norm(item.title), text = norm(item.text);
      if (!words.every((w) => text.includes(w) || title.includes(w))) return null;
      const score = (title.startsWith(q) ? 3 : 0) + (title.includes(q) ? 2 : 0) + (item.type === "Кейс" ? 0.5 : 0);
      return { item, score };
    })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((r) => r.item);
  }
  const searchResult = (r) =>
    `<li><a class="nf__result" href="${r.href}"><span class="nf__type">${esc(r.type)}</span><strong>${esc(r.title)}</strong><small>${esc(
      r.sub,
    )}</small></a></li>`;

  /* ---------- маршрутизація ---------- */
  const DESC = "MOKO — креативна digital-агенція з Києва: стратегії, SMM, дизайн, відео, інфлюенс- і performance-маркетинг.";
  const PAGES = {
    "": { key: "home", nav: "", title: "Digital Agency — MOKO", description: DESC, render: home },
    cases: { key: "cases", nav: "cases", title: "Кейси — MOKO", description: "38 кейсів MOKO: кампанії, айдентика, відео й SMM для Галичини, Нової пошти, Uklon, Сільпо та інших брендів.", render: cases },
    services: { key: "services", nav: "services", title: "Послуги — MOKO", description: "Стратегія, SMM, дизайн, відео, інфлюенс-маркетинг і реклама — що робить MOKO і як ми працюємо.", render: services },
    about: { key: "about", nav: "about", title: "Агенція — MOKO", description: "60+ фахівців, окрема команда для кожного бренду. Знайомтеся з командою MOKO.", render: about },
    faq: { key: "faq", nav: "", title: "Часті запитання — MOKO", description: "Як почати, скільки коштує і скільки триває проєкт з MOKO — відповіді на часті запитання.", render: faq },
    contact: { key: "contact", nav: "contact", title: "Контакти — MOKO", description: "Напишіть MOKO: info@moko.digital або коротка заявка на сайті.", render: contact },
    brief: { key: "brief", nav: "", title: "Бриф — MOKO", description: "Опишіть проєкт за 3 кроки: бренд, завдання, перевірка. Чернетка зберігається автоматично.", render: brief },
    account: { key: "account", nav: "account", title: "Особистий кабінет — MOKO", description: "Чернетки, надіслані брифи та обрані кейси MOKO.", render: null, noindex: true },
  };
  PAGES.home = PAGES.index = PAGES[""];

  const clip = (t, n = 160) => (t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t);

  function resolve(params, { unknownPath = false } = {}) {
    const page = (params.get("page") || "").toLowerCase();
    const notFoundRoute = {
      key: "404",
      page,
      nav: "",
      title: "404 — сторінку не знайдено · MOKO",
      description: "Такої сторінки на сайті MOKO немає. Спробуйте пошук або перейдіть до кейсів.",
      noindex: true,
      render: () => notFound(page),
    };
    if (unknownPath) return notFoundRoute;
    if (PAGES[page]) return { ...PAGES[page], page };
    if (caseBySlug.has(page)) {
      const c = caseBySlug.get(page);
      return { key: "case", page, nav: "cases", type: "article", title: c.name + " — кейс MOKO", description: clip(`${c.tagline}. ${c.task}`), render: () => casePage(c), data: c };
    }
    if (serviceBySlug.has(page)) {
      const s = serviceBySlug.get(page);
      return { key: "service", page, nav: "services", title: s.name + " — MOKO", description: clip(`${s.question} ${s.intro[0] || ""}`), render: () => servicePage(s), data: s };
    }
    return notFoundRoute;
  }

  window.MOKO.views = {
    esc,
    href,
    icon,
    smileSvg,
    initials,
    caseCard,
    passwordField,
    field,
    resolve,
    account,
    accountMeta,
    accountLocked,
    caseBySlug,
    serviceBySlug,
    BRIEF_SERVICES,
    search,
    searchResult,
    SEARCH_INDEX,
  };
})();
