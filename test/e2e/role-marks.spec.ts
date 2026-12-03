import { test, expect, type Page } from "@playwright/test";

// Biểu tượng vai trò (hướng A): a round mark per role beside the name (tutor, student, parent) and the
// administrator's shield, in the community and in messages.
async function login(page: Page, slug: string) {
  expect((await page.request.post("/api/auth/login", { data: { email: `${slug}@demo.giasu.test`, password: "BrowserStudy2026!" } })).ok()).toBe(true);
}
const me = async (page: Page) => (await (await page.request.get("/api/auth/me")).json()).user as { id: number; name: string };

test("community: every author shows their role mark next to the name, and the role is still spelled out", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const slug = `RM${Date.now().toString(36)}`;
  const authors = [
    ["admin", "admin", "Quản trị viên"],
    ["chau", "tutor", "Gia sư"],
    ["profile-student", "student", "Học sinh"],
    ["community-parent", "parent", "Phụ huynh"],
  ] as const;
  for (const [author, role] of authors)
    expect((await page.request.post("/__test/community-post", { data: { author, title: `${slug} ${role}` } })).ok()).toBe(true);
  await login(page, "student");
  await page.goto(`/app/community?q=${slug}`);
  for (const [, role, word] of authors) {
    const card = page.locator("article.community-card", { hasText: `${slug} ${role}` });
    const author = card.locator(".community-author");
    await expect(author.locator(`.role-mark[data-role="${role}"]`)).toBeVisible();
    await expect(author).toContainText(word);
    // Screen readers still hear "Name - Role", as before the mark existed.
    await expect(author).toHaveAccessibleName(new RegExp(` - ${word}$`));
  }
  await page.locator("article.community-card", { hasText: `${slug} tutor` }).screenshot({ path: "test-results/role-marks-community.png" });
  expect(errors).toEqual([]);
});

test("messages: each conversation shows the other person's role mark, and support shows the shield", async ({ browser }) => {
  const [sc, pc, tc] = await Promise.all([browser.newContext(), browser.newContext(), browser.newContext()]);
  const student = await sc.newPage(), parent = await pc.newPage(), tutor = await tc.newPage();
  await login(student, "profile-student"); await login(parent, "community-parent"); await login(tutor, "chau");
  const [s, p, c] = await Promise.all([me(student), me(parent), me(tutor)]);
  for (const page of [student, parent]) {
    const sent = await page.request.post("/api/inquiries", { data: { tutor_id: c.id, body: "Chào cô, em muốn hỏi lịch học tối thứ Ba." } });
    expect(sent.ok(), await sent.text()).toBe(true);
  }
  const list = (page: Page) => page.getByRole("complementary", { name: "Cuộc trò chuyện" });

  await student.goto("/app/messages");
  const withTutor = list(student).getByRole("button", { name: new RegExp(c.name) });
  await expect(withTutor.getByRole("img", { name: "Gia sư" })).toBeVisible();
  await expect(list(student).getByRole("button", { name: /Hỗ trợ Gia Sư 10 Điểm/ }).getByRole("img", { name: "Quản trị viên" })).toBeVisible();
  // The open conversation's header carries the mark too.
  await withTutor.click();
  await expect(student.locator(".conversation-heading").getByRole("img", { name: "Gia sư" })).toBeVisible();

  await tutor.goto("/app/messages");
  await expect(list(tutor).getByRole("button", { name: new RegExp(s.name) }).getByRole("img", { name: "Học sinh" })).toBeVisible();
  await expect(list(tutor).getByRole("button", { name: new RegExp(p.name) }).getByRole("img", { name: "Phụ huynh" })).toBeVisible();
  await list(tutor).screenshot({ path: "test-results/role-marks-messages.png" });
});
