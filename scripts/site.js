/* Inlined by build-page.js so the page also works without a web server. */
(function initCourseDiscovery() {
  const pills = [...document.querySelectorAll("[data-filter]")];
  const cards = [...document.querySelectorAll("#labs-container .lab")];
  const search = document.getElementById("course-search");
  let category = "all";
  const normalize = (value) =>
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d");
  function filterCourses() {
    const query = normalize(search.value.trim());
    let count = 0;
    cards.forEach((card) => {
      const matches =
        (category === "all" || card.dataset.category === category) &&
        normalize(card.textContent).includes(query);
      card.hidden = !matches;
      if (matches) {
        count++;
        card.dataset.revealed = "true";
      }
    });
    pills.forEach((pill) => {
      const selected = pill.dataset.filter === category;
      pill.classList.toggle("active", selected);
      pill.setAttribute("aria-pressed", String(selected));
    });
    document.getElementById("course-count").textContent =
      count + " chương trình";
    document.getElementById("course-empty").hidden = count !== 0;
  }
  pills.forEach((pill) =>
    pill.addEventListener("click", () => {
      category = pill.dataset.filter;
      filterCourses();
    }),
  );
  search.addEventListener("input", filterCourses);
  document.getElementById("reset-courses").addEventListener("click", () => {
    category = "all";
    search.value = "";
    filterCourses();
    search.focus();
  });
})();

(function initMobileMenu() {
  const toggle = document.querySelector(".mobile-menu-toggle");
  const menu = document.getElementById("mobile-nav");
  function closeMenu(restoreFocus = false) {
    toggle.setAttribute("aria-expanded", "false");
    toggle.querySelector(".sr-only").textContent = "Mở menu";
    menu.hidden = true;
    if (restoreFocus) toggle.focus();
  }
  toggle.addEventListener("click", () => {
    const open = toggle.getAttribute("aria-expanded") === "true";
    toggle.setAttribute("aria-expanded", String(!open));
    toggle.querySelector(".sr-only").textContent = open
      ? "Mở menu"
      : "Đóng menu";
    menu.hidden = open;
  });
  menu.querySelectorAll("a").forEach((link) =>
    link.addEventListener("click", () => {
      closeMenu();
      const href = link.getAttribute("href");
      const target = href?.startsWith("#")
        ? document.querySelector(href)
        : null;
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      }
    }),
  );
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) closeMenu(true);
  });
  matchMedia("(min-width: 881px)").addEventListener("change", (event) => {
    if (event.matches) closeMenu();
  });
})();

(function initLearningParallax() {
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = matchMedia("(max-width: 880px)");
  const journey = document.querySelector(".learning-journey");
  const steps = [...document.querySelectorAll(".journey-steps li")];
  const layers = [
    ...document.querySelectorAll("[data-parallax], [data-parallax-x]"),
  ];
  const header = document.querySelector(".nav");
  let frame = 0;
  function paint() {
    frame = 0;
    const still = motion.matches;
    header.classList.toggle("is-scrolled", scrollY > 20);
    header.classList.toggle("is-collapsed", scrollY > 8);
    const rect = journey.getBoundingClientRect();
    const progress =
      still || narrow.matches
        ? 0.5
        : Math.min(
            1,
            Math.max(
              0,
              (70 - rect.top) / Math.max(1, rect.height - innerHeight + 70),
            ),
          );
    journey.style.setProperty("--journey", progress);
    steps.forEach((step, index) =>
      step.classList.toggle(
        "is-current",
        still ||
          narrow.matches ||
          index === Math.min(2, Math.floor(progress * 3)),
      ),
    );
    layers.forEach((layer) => {
      const parent = layer.parentElement.getBoundingClientRect();
      const distance = Math.max(
        -innerHeight,
        Math.min(
          innerHeight,
          innerHeight * 0.5 - parent.top - parent.height * 0.5,
        ),
      );
      const horizontal = layer.hasAttribute("data-parallax-x");
      const speed = Number(
        horizontal ? layer.dataset.parallaxX : layer.dataset.parallax,
      );
      const travel = still ? 0 : distance * speed * (narrow.matches ? 0.35 : 1);
      layer.style.setProperty(
        horizontal ? "--parallax-x" : "--parallax-y",
        travel.toFixed(1) + "px",
      );
    });
  }
  function schedule() {
    if (!frame && !document.hidden) frame = requestAnimationFrame(paint);
  }
  addEventListener("scroll", schedule, { passive: true });
  addEventListener("resize", schedule, { passive: true });
  motion.addEventListener("change", schedule);
  narrow.addEventListener("change", schedule);
  document.addEventListener("visibilitychange", schedule);
  schedule();
})();

(function initReveals() {
  const elements = document.querySelectorAll("[data-reveal]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (!("IntersectionObserver" in window) || motion.matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      // Blocks that arrive together appear one after another; a block arriving alone does not wait.
      let order = 0;
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const target = entry.target;
        target.style.transitionDelay = `${Math.min(order++, 5) * 80}ms`;
        target.addEventListener("transitionend", () => (target.style.transitionDelay = ""), { once: true });
        target.dataset.revealed = "true";
        observer.unobserve(target);
      });
    },
    { threshold: 0.08 },
  );
  document.documentElement.classList.add("reveal-ready");
  elements.forEach((el) => observer.observe(el));
  motion.addEventListener("change", () => {
    if (motion.matches) {
      elements.forEach((el) => {
        el.dataset.revealed = "true";
      });
      observer.disconnect();
    }
  });
})();

// Real tutors under the introduction. Fewer than three, or any failure, keeps the strip hidden.
(function initMentors() {
  const strip = document.querySelector("[data-mentors]");
  if (!strip || !/^https?:$/.test(location.protocol)) return;
  // Demo accounts only show on a developer's machine.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const get = (url) => fetch(url).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  Promise.all([get("/api/tutors"), get("/api/subjects")]).then(([tutors, subjects]) => {
    // Without subject names the cards would show raw ids: keep the strip hidden instead.
    if (!Array.isArray(tutors) || !Array.isArray(subjects) || !subjects.length) return;
    const names = new Map(subjects.map((s) => [s.id, s.name]));
    const picked = tutors
      .filter((t) => t?.photo_url && (local || !t.demo))
      .sort(
        (a, b) =>
          (b.verified?.length || 0) - (a.verified?.length || 0) ||
          (b.trust?.sort_score || 0) - (a.trust?.sort_score || 0),
      )
      .slice(0, 4);
    if (picked.length < 3) return;
    const el = (tag, cls, text) => {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text) node.textContent = text;
      return node;
    };
    const list = strip.querySelector(".mentor-list");
    picked.forEach((t, i) => {
      const li = el("li");
      li.style.setProperty("--i", i);
      const card = el("a", "mentor-card");
      card.href = `/app/tutors/${encodeURIComponent(t.user_id)}`;
      const frame = el("div", "mentor-photo-wrap");
      const img = el("img", "mentor-photo");
      img.alt = "";
      img.width = img.height = 76;
      img.decoding = "async";
      const shown = () => img.setAttribute("data-loaded", "");
      img.addEventListener("load", shown, { once: true });
      img.addEventListener("error", shown, { once: true });
      img.src = t.photo_url;
      frame.append(img);
      const body = el("div");
      const subjectNames = (t.subjects || []).slice(0, 2).map((id) => names.get(id) || id);
      body.append(
        el("h3", "", t.name),
        el("p", "mentor-headline", t.headline || ""),
        el("p", "mentor-meta", [subjectNames.join(", "), t.education].filter(Boolean).join(" · ")),
      );
      if (t.verified?.length) body.append(el("span", "mentor-badge", "✓ Đã xác minh hồ sơ"));
      card.append(frame, body);
      li.append(card);
      list.append(li);
    });
    strip.hidden = false;
    if (!("IntersectionObserver" in window)) return strip.classList.add("is-in");
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        strip.classList.add("is-in");
        io.disconnect();
      },
      { threshold: 0.15 },
    );
    io.observe(strip);
  }).catch(() => {}); // Unexpected data keeps the strip hidden; the rest of the page is unaffected.
})();

(function initSubjectOptions() {
  if (!/^https?:$/.test(location.protocol)) return;
  const select = document.getElementById("form-subject");
  fetch("/api/subjects")
    .then(response => response.ok ? response.json() : [])
    .then(subjects => {
      select.replaceChildren(new Option("Tất cả môn học", ""), ...subjects.map(subject => new Option(subject.name, subject.id)));
    })
    .catch(() => {}); // The all-subjects search remains usable if the catalog is unavailable.
})();

// Language: the same choice as the app (localStorage "giasu.lang").
(() => {
  const EN = window.__EN || {}, originals = new Map();
  const VI = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;
  const apply = (lang) => {
    document.documentElement.lang = lang;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.parentElement?.closest("[translate='no'], script, style")) continue;
      if (!originals.has(n)) originals.set(n, n.nodeValue);
      const vi = originals.get(n), key = vi.trim();
      const count = key.match(/^(\d+) chương trình$/);
      const en = EN[key] || (count ? `${count[1]} programmes` : "");
      const next = lang === "en" && VI.test(key) && en ? vi.replace(key, en) : vi;
      // Writing an unchanged value would wake the observer again.
      if (n.nodeValue !== next) n.nodeValue = next;
    }
    for (const el of document.querySelectorAll("[aria-label], [placeholder]"))
      for (const attr of ["aria-label", "placeholder"]) {
        if (!el.hasAttribute(attr) || el.closest("[translate='no']")) continue;
        const key = `data-vi-${attr}`;
        if (!el.hasAttribute(key)) el.setAttribute(key, el.getAttribute(attr));
        const vi = el.getAttribute(key);
        const next = lang === "en" && EN[vi] ? EN[vi] : vi;
        if (el.getAttribute(attr) !== next) el.setAttribute(attr, next);
      }
    for (const b of document.querySelectorAll(".lang-switch button")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
  };
  let lang = "vi";
  try { lang = localStorage.getItem("giasu.lang") === "en" ? "en" : "vi"; } catch {}
  const buttons = [...document.querySelectorAll(".lang-switch button")];
  // On phones only the other language's button shows, so the pressed one hides: keep focus on the switch.
  const keepFocus = (pressed) => {
    if (document.activeElement === pressed && !pressed.getClientRects().length)
      buttons.find((other) => other !== pressed)?.focus();
  };
  for (const b of buttons)
    b.addEventListener("click", () => {
      if (b.dataset.lang === lang) return;
      lang = b.dataset.lang;
      try { localStorage.setItem("giasu.lang", lang); } catch {}
      // Fade the page out, swap the text mid-transition, fade back in.
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
        apply(lang);
        observer.takeRecords();
        keepFocus(b);
        return;
      }
      document.documentElement.classList.add("lang-fading");
      setTimeout(() => {
        apply(lang);
        observer.takeRecords();
        keepFocus(b);
        requestAnimationFrame(() => requestAnimationFrame(() => document.documentElement.classList.remove("lang-fading")));
      }, 150);
    });
  // Subject lists and counters change after load; translate them as they appear.
  const observer = new MutationObserver((records) => {
    // Content the page itself changed has a new Vietnamese original.
    for (const r of records) for (const n of r.addedNodes) if (n.nodeType === 3) originals.delete(n);
    for (const r of records) if (r.type === "characterData") originals.delete(r.target);
    if (lang !== "en") return;
    apply(lang);
    // Our own writes are not page changes: forgetting their originals would make English the "original".
    observer.takeRecords();
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  apply(lang);
  observer.takeRecords();
})();
