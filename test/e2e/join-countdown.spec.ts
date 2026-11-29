import { test, expect, type Page } from "@playwright/test";

const LINK = "https://meet.google.com/abc-defg-hij", TITLE = "Countdown E2E", MIN = 60_000;
const VI = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđĐ]/;

async function login(page: Page, slug: string) {
  expect((await page.request.post("/api/auth/login", { data: { email: `${slug}@demo.giasu.test`, password: "BrowserStudy2026!" } })).ok()).toBe(true);
}
const setLink = async (page: Page, meeting_url: string) => {
  await login(page, "nam");
  expect((await page.request.patch(`/api/classes/${classId}`, { data: { meeting_url, title: TITLE } })).ok()).toBe(true);
};
// The browser clock is faked; the server keeps real time, so all setup happens before this.
async function openAt(page: Page, slug: string, offsetMs: number, path = "/app/workspace") {
  await login(page, slug);
  await page.clock.install({ time: new Date(start + offsetMs) });
  await page.goto(path);
}

let classId = 0, start = 0;
const errors: string[] = [];

test.describe.serial("countdown and join button", () => {
  test.beforeAll(async ({ browser }) => {
    const sc = await browser.newContext(), tc = await browser.newContext();
    const student = await sc.newPage(), tutor = await tc.newPage();
    await login(student, "profile-other"); await login(tutor, "nam");
    const dep = await (await student.request.post("/api/wallet/deposits", { data: { amount: 2000000 } })).json();
    expect((await student.request.post(`/api/wallet/deposits/${dep.id}/simulate`, { data: {} })).ok()).toBe(true);
    const nam = await (await tutor.request.get("/api/tutor/profile")).json();
    // An hour of the day other specs do not use, every day, so nothing on the shared database clashes with it.
    const startDate = new Date(Date.now() + 7 * 3600000 + 86400000).toISOString().slice(0, 10);
    const response = await student.request.post("/api/proposals", { data: { tutor_id: nam.user_id, subject_id: "vat-li", mode: "online", sessions: 3, minutes: 60, rate: 200000, schedule: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, hour: 8, minute: 0 })), start_date: startDate } });
    const offer = await response.json();
    expect(response.status(), JSON.stringify(offer)).toBe(201);
    const accepted = await tutor.request.patch(`/api/proposals/${offer.id}`, { data: { action: "accept" } });
    expect(accepted.status(), await accepted.text()).toBe(200);
    classId = (await accepted.json()).class_id;
    await setLink(tutor, LINK);
    const range = `from=${new Date().toISOString()}&to=${new Date(Date.now() + 4 * 86400000).toISOString()}`;
    const rows = await (await student.request.get(`/api/schedule?${range}`)).json() as { class_id: number; starts_at: string }[];
    start = Date.parse(rows.find((r) => r.class_id === classId)!.starts_at);
    await sc.close(); await tc.close();
  });
  test.beforeEach(({ page }) => { errors.length = 0; page.on("pageerror", (e) => errors.push(e.message)); });
  test.afterEach(() => { expect(errors).toEqual([]); });

  test("student: countdown and button, then in progress", async ({ page }) => {
    await openAt(page, "profile-other", -5 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText(TITLE);
    await expect(card).toContainText("Buổi học tiếp theo");
    await expect(card).toContainText(/Bắt đầu sau 0[45]:\d\d/);
    const join = card.getByRole("link", { name: "Vào phòng học" });
    await expect(join).toHaveAttribute("href", LINK);
    await expect(join).toHaveAttribute("target", "_blank");
    await expect(page.locator(".today-next a a")).toHaveCount(0);

    await page.clock.fastForward(6 * MIN);
    await expect(card).toContainText("Đang diễn ra");
    await expect(card).toContainText(/Còn \d+ phút/);
    await expect(join).toBeVisible();
  });

  test("tutor sees the same card", async ({ page }) => {
    await openAt(page, "nam", -5 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText(TITLE);
    await expect(card).toContainText("Buổi dạy tiếp theo");
    await expect(card.getByRole("link", { name: "Vào phòng học" })).toHaveAttribute("href", LINK);
  });

  test("no link yet: a note instead of the button", async ({ page }) => {
    await setLink(page, "");
    await openAt(page, "profile-other", -5 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText(TITLE);
    await expect(card).toContainText("Chưa có link phòng học");
    await expect(card.getByRole("link", { name: "Vào phòng học" })).toHaveCount(0);
  });

  test("the class page keeps the button after the lesson has started", async ({ page }) => {
    await setLink(page, LINK);
    await openAt(page, "profile-other", 5 * MIN, `/app/classes/${classId}`);
    // The first row is the lesson in progress; later lessons have their own buttons.
    await expect(page.locator(".session-row").first().getByRole("link", { name: "Vào phòng học" })).toHaveAttribute("href", LINK);
  });

  test("the card is English in English mode", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("giasu.lang", "en"));
    await openAt(page, "profile-other", -5 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText("Starts in");
    await expect(card.getByRole("link", { name: "Join lesson" })).toBeVisible();
    expect(await card.textContent()).not.toMatch(VI);
  });

  test("the card fetches again as the lesson opens, and moves on when it ends", async ({ page, browser }) => {
    const tc = await browser.newContext(), tutor = await tc.newPage();
    await setLink(tutor, "");
    await openAt(page, "profile-other", -12 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText(/Bắt đầu sau 1[12] phút/);
    // The tutor adds the link while the student's page is already open.
    await setLink(tutor, LINK);
    await page.clock.fastForward(3 * MIN);
    await expect(card.getByRole("link", { name: "Vào phòng học" })).toHaveAttribute("href", LINK);
    // Lessons last 60 minutes. Whatever comes next on the shared database is hours away.
    await page.clock.fastForward(75 * MIN);
    await expect(card).toHaveAttribute("data-phase", "later");
    await expect(card.getByRole("link", { name: "Vào phòng học" })).toHaveCount(0);
    await tc.close();
  });

  test("clicking the card still opens the class", async ({ page }) => {
    await openAt(page, "profile-other", -5 * MIN);
    const card = page.locator(".today-next");
    await expect(card).toContainText(TITLE);
    const box = (await card.boundingBox())!;
    await card.click({ position: { x: box.width - 24, y: 24 } });
    await expect(page).toHaveURL(new RegExp(`/app/classes/${classId}$`));
  });
});
