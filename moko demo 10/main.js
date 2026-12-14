const page = new URLSearchParams(location.search).get('page');
const view = document.getElementById('view-' + page);
if (view instanceof HTMLTemplateElement) {
  document.title = view.dataset.title;
  document.body.className = page;
  document.querySelector('main').replaceChildren(view.content.cloneNode(true));
  for (const link of document.querySelectorAll('nav a')) {
    if (new URL(link.href).searchParams.get('page') === view.dataset.nav)
      link.setAttribute('aria-current','page');
  }
}
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && nav.classList.contains("open")) {
    menu.click();
    menu.focus();
  }
});

const nav = document.querySelector("nav"),
  menu = document.querySelector("#menu");
menu.onclick = () =>
  menu.setAttribute("aria-expanded", nav.classList.toggle("open"));
nav.onclick = () => {
  nav.classList.remove("open");
  menu.setAttribute("aria-expanded", "false");
};
const selected = new URLSearchParams(location.search).get("service");
if (selected !== null && /^[0-5]$/.test(selected)) {
  const choice = document.querySelectorAll("fieldset input")[Number(selected)];
  if (choice) choice.checked = true;
}
const motion = matchMedia("(prefers-reduced-motion: no-preference)");
if (motion.matches) {
  const art = document.querySelector(".art");
  if (art && matchMedia("(pointer:fine)").matches) {
    const hero = document.querySelector(".hero");
    hero.onpointermove = (e) => {
      const box = hero.getBoundingClientRect();
      art.style.translate =
        ((e.clientX - box.left) / box.width - 0.5) * 26 +
        "px " +
        ((e.clientY - box.top) / box.height - 0.5) * 22 +
        "px";
    };
    hero.onpointerleave = () => (art.style.translate = "");
  }
  const reveal = new IntersectionObserver((entries) => {
    let delay = 0;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      reveal.unobserve(entry.target);
      if (motion.matches)
        entry.target.animate(
          [
            { opacity: 0, translate: "0 24px" },
            { opacity: 1, translate: "0 0" },
          ],
          {
            duration: 500,
            delay: delay,
            fill: "backwards",
            easing: "ease-out",
          },
        );
      delay += 65;
    }
  });
  document
    .querySelectorAll("#cards a,.people>div,.results strong,.invite")
    .forEach((el) => reveal.observe(el));
}

if (document.querySelector("form")) {
  const form = document.querySelector("form"),
    statusText = form.querySelector("output");
  let live = false;
  if (location.port === "8765" && ["localhost", "127.0.0.1"].includes(location.hostname))
    fetch("./mode")
      .then((r) => r.json())
      .then((m) => {
        if (m.live) {
          live = true;
          statusText.textContent = "Заявка надійде на пошту агенції.";
        }
      })
      .catch(() => {});
  form.onsubmit = async (e) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    if (!data.message.trim()) {
      statusText.textContent = "Додайте опис проєкту.";
      return;
    }
    const choices = Array.from(
      form.querySelectorAll(":checked"),
      (x) => x.value,
    ).join(", ");
    if (choices) data.message = choices + "\n" + data.message;
    if (!live) {
      statusText.textContent =
        "Демо · Заявку перевірено. Лист не надіслано. Для відповіді вказано " +
        data.email;
      return;
    }
    const btn = form.querySelector("button");
    btn.disabled = true;
    try {
      let r = await fetch("./lead", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!r.ok) throw Error();
      form.reset();
      statusText.textContent = "Дякуємо! Заявку надіслано.";
    } catch {
      statusText.textContent =
        "Не вдалося надіслати заявку. Напишіть на info@moko.digital.";
    } finally {
      btn.disabled = false;
    }
  };
}
const search = document.querySelector("#search");
if (search) {
  const filters = document.querySelectorAll(".filters button"),
    cards = document.querySelectorAll("#cards a");
  const norm = (s) => s.toLowerCase().replace(/[^a-zа-яіїєґ0-9]/gu, "");
  let category = "";
  function update() {
    const text = norm(search.value);
    let count = 0;
    cards.forEach((card) => {
      card.hidden =
        (!!category && !card.dataset.tags.split(" ").includes(category)) ||
        !norm(card.textContent + card.dataset.tags).includes(text);
      if (!card.hidden) count++;
    });
    document.querySelector("#count").textContent = count
      ? "Проєктів — " + count
      : "Нічого не знайшли. Змініть запит або виберіть «Усі».";
  }
  filters.forEach(
    (item, i) =>
      (item.onclick = () => {
        filters.forEach((btn) =>
          btn.setAttribute("aria-pressed", String(btn === item)),
        );
        category = i ? item.textContent : "";
        if (!i) search.value = "";
        update();
      }),
  );
  search.oninput = update;
  update();
}

const wizard = document.querySelector("#wizard");
if (wizard) {
  const panels = [...wizard.children].slice(0, 3),
    back = document.querySelector("#prev"),
    forward = document.querySelector("#forward");
  let step = 0;
  function render() {
    panels.forEach((p, i) => (p.hidden = i !== step));
    back.hidden = step === 0;
    forward.textContent = ["Далі →", "Переглянути →", "Зберегти TXT ↓"][step];
    document.querySelector("progress").value = step + 1;
    document.querySelector("#step").textContent = "Крок " + (step + 1) + " з 3";
    if (step === 2) {
      const value = (id) =>
        document.getElementById(id).value.trim() || "Уточнимо разом";
      const services =
        Array.from(wizard.querySelectorAll(":checked"), (el) => el.value).join(
          ", ",
        ) || "Потрібна порада";
      wizard.querySelector("pre").textContent = [
        "Бренд — " + value("brand"),
        "Аудиторія — " + value("aud"),
        "Напрями — " + services,
        "Мета — " + value("goal"),
        "Терміни та бюджет — " + value("terms"),
      ].join("\n\n");
    }
  }
  render();
  back.onclick = () => {
    step--;
    render();
    panels[step].querySelector("h3").focus();
  };
  forward.onclick = () => {
    if (step === 2) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(
        new Blob([wizard.querySelector("pre").textContent], {
          type: "text/plain;charset=utf-8",
        }),
      );
      link.download = "MOKO-brief.txt";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      return;
    }
    const input = panels[step].querySelector("[required]");
    input.value = input.value.trim();
    if (!input.reportValidity()) return;
    step++;
    render();
    panels[step].querySelector("h3").focus();
  };
}
