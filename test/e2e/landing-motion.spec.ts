import { expect, test, type Page } from "@playwright/test";

// Landing motion, direction B (docs/trang-gioi-thieu-chuyen-dong.md).

const box = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((e) => {
    const r = e.getBoundingClientRect();
    return { left: r.left, right: r.right, width: r.width };
  });

test("header controls never overlap on phones and tablets", async ({ page }) => {
  for (const width of [320, 360, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const brand = await box(page, ".nav .brand");
    const lang = await box(page, ".nav .lang-switch");
    const menu = await box(page, ".mobile-menu-toggle");
    expect(brand.right, `brand vs language at ${width}px`).toBeLessThanOrEqual(lang.left);
    expect(lang.right, `language vs menu at ${width}px`).toBeLessThanOrEqual(menu.left);
    // The centred EDU mark shows from 480px up; it must sit clear of the language switch.
    // The EDU letters are several .te-keep groups: measure them together.
    const edu = await page.evaluate(() => {
      if (getComputedStyle(document.querySelector(".te-brand")!).display === "none") return null;
      const rects = [...document.querySelectorAll(".te-keep")].map((e) => e.getBoundingClientRect());
      return { left: Math.min(...rects.map((r) => r.left)), right: Math.max(...rects.map((r) => r.right)) };
    });
    if (edu) expect(edu.right <= lang.left || edu.left >= lang.right, `EDU vs language at ${width}px`).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

// Playwright's toBeVisible() ignores opacity, transform and clip-path, so read the settled styles.
const settledHero = (page: Page) =>
  page.evaluate(() => {
    const css = (selector: string) => getComputedStyle(document.querySelector(selector)!);
    return {
      line: css(".hero-line > span").transform,
      pen: css(".hero-line-pen > em").clipPath,
      lead: css(".hero .lead").opacity,
      button: css(".hero .button").opacity,
      book: css(".hero-book").opacity,
      ring: css(".teacher-ring path").strokeDashoffset,
    };
  });
const finished = { line: "none", pen: "none", lead: "1", button: "1", book: "1", ring: "0px" };

test("hero plays its sequence on load and settles fully drawn", async ({ page }) => {
  await page.goto("/");
  // Which keyframes each piece runs, independent of how far they got while the page loaded.
  const names = await page.evaluate(() =>
    [".hero-line > span", ".hero-line-pen > em", ".hero .lead", ".hero-book", ".teacher-mark", ".teacher-ring path"].map(
      (s) => getComputedStyle(document.querySelector(s)!).animationName,
    ),
  );
  expect(names).toEqual(["hero-rise", "hero-write", "hero-lift", "hero-place", "mark-stamp", "ring-draw"]);
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== "running"));
  expect(await settledHero(page)).toEqual(finished);
});

test("reduced motion shows the finished hero with no animation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const running = await page.evaluate(() =>
    document.getAnimations().filter((a) => (a.effect as KeyframeEffect)?.target?.closest?.(".hero")).length,
  );
  expect(running).toBe(0);
  expect(await settledHero(page)).toEqual(finished);
});

test("hero text is readable without JavaScript", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(test.info().project.use.baseURL + "/");
  await page.waitForTimeout(2300); // let the CSS sequence finish
  expect(await settledHero(page)).toEqual(finished);
  await expect(page.locator("[data-mentors]")).toBeHidden();
  await context.close();
});

test("on a phone, switching language keeps keyboard focus on the switch", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto("/");
  await page.locator(".lang-switch [data-lang='en']").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator(".lang-switch [data-lang='vi']")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".lang-switch [data-lang='en']")).toBeFocused();
});

const tutor = (id: number, extra: Record<string, unknown> = {}) => ({
  user_id: id,
  name: `Gia sư ${id}`,
  headline: `Lời giới thiệu ${id}`,
  subjects: ["toan", "ngu-van", "tieng-anh"],
  education: `Trường ${id}`,
  photo_url: "/assets/icon-v2.svg",
  verified: [],
  trust: { sort_score: id },
  demo: 0,
  ...extra,
});

test("tutor strip stays hidden with fewer than three tutors", async ({ page }) => {
  await page.route("**/api/tutors", (route) =>
    route.fulfill({ json: [tutor(1), tutor(2), tutor(3, { photo_url: null })] }),
  );
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-mentors]")).toBeHidden();
  await expect(page.locator(".mentor-list li")).toHaveCount(0);
});

test("tutor strip stays hidden when the subject list fails", async ({ page }) => {
  await page.route("**/api/tutors", (route) => route.fulfill({ json: [tutor(1), tutor(2), tutor(3), tutor(4)] }));
  await page.route("**/api/subjects", (route) => route.fulfill({ status: 500, json: { error: "down" } }));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await expect(page.locator("[data-mentors]")).toBeHidden();
});

test("a malformed tutor row never surfaces as a page error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.route("**/api/tutors", (route) => route.fulfill({ json: [null, tutor(1), tutor(2), tutor(3)] }));
  await page.goto("/");
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
  // The broken row is skipped; the three valid tutors still show.
  await expect(page.locator(".mentor-card")).toHaveCount(3);
});

test("tutor strip shows four real tutors, verified first, linking to their profiles", async ({ page }) => {
  await page.route("**/api/tutors", (route) =>
    route.fulfill({
      json: [
        tutor(1),
        tutor(2, { verified: [{ id: 1 }] }),
        tutor(3),
        tutor(4),
        tutor(5),
        tutor(6, { photo_url: "" }),
        tutor(7, { headline: "<img src=x onerror=alert(1)>" }),
      ],
    }),
  );
  await page.goto("/");
  const strip = page.locator("[data-mentors]");
  await strip.scrollIntoViewIfNeeded();
  await expect(strip).toBeVisible();
  const cards = page.locator(".mentor-card");
  await expect(cards).toHaveCount(4);
  // Verified first, then by trust score; the tutor without a photo is skipped.
  await expect(cards.nth(0)).toHaveAttribute("href", "/app/tutors/2");
  await expect(cards.nth(0)).toContainText("✓ Đã xác minh hồ sơ");
  await expect(cards.nth(1)).toHaveAttribute("href", "/app/tutors/7");
  await expect(cards.nth(1)).not.toContainText("Đã xác minh");
  // API text is shown as text, never parsed as HTML.
  await expect(cards.nth(1).locator(".mentor-headline")).toHaveText("<img src=x onerror=alert(1)>");
  await expect(cards.nth(1).locator("img")).toHaveCount(1);
  await expect(cards.nth(2)).toContainText("Toán, Ngữ văn · Trường 5");
  await expect(strip).toHaveClass(/is-in/);
});
