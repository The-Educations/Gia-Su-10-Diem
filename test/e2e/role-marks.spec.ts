import { test, expect, type Page, type Locator } from "@playwright/test";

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

// The mark must sit on the same line as the last line of the name, right after its last word,
// and that last word must keep the name's own font size and colour.
async function expectBeside(mark: Locator) {
  const r = await mark.evaluate((m) => {
    const box = m.closest("h1, strong, .community-author")!;
    const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (let n = walker.nextNode(); n; n = walker.nextNode())
      if (m.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING && n.textContent!.trim()) last = n as Text;
    const range = document.createRange();
    range.selectNodeContents(last!);
    const line = [...range.getClientRects()].at(-1)!, mr = m.getBoundingClientRect();
    const own = getComputedStyle(last!.parentElement!);
    const name = getComputedStyle(box.tagName === "A" ? box.querySelector("strong")! : box);
    return {
      dy: Math.abs((line.top + line.bottom) / 2 - (mr.top + mr.bottom) / 2),
      gap: mr.left - line.right,
      sameStyle: own.fontSize === name.fontSize && own.color === name.color && own.fontWeight === name.fontWeight,
    };
  });
  expect(r.dy, "mark on the name's last line").toBeLessThanOrEqual(4);
  expect(r.gap, "mark right after the last word").toBeGreaterThanOrEqual(2);
  expect(r.gap, "mark right after the last word").toBeLessThanOrEqual(12);
  expect(r.sameStyle, "last word keeps the name's style").toBe(true);
}
const LONG_STUDENT = { slug: "mark-long-student", name: "Trần Nguyễn Hoàng Bảo Ngọc Anh Thư Phương", display_name: "Trần Nguyễn Hoàng Bảo Ngọc Anh" };
const LONG_PARENT = { slug: "mark-long-parent", name: "Nguyễn Thị Thanh Hương Mẹ An", display_name: "Nguyễn Thị Thanh Hương Mẹ An" };
const rename = async (page: Page, who: typeof LONG_STUDENT) => expect((await page.request.post("/__test/user-name", { data: who })).ok()).toBe(true);

// Where the mark sits beside long names, at a phone, a tablet and a desktop width.
for (const width of [360, 1024, 1440]) {
  test.describe(`mark beside the name at ${width}px`, () => {
    test.beforeEach(async ({ page }) => { await page.setViewportSize({ width, height: 900 }); });

    test("the support conversation's header keeps the shield beside its name", async ({ page }) => {
      await rename(page, LONG_STUDENT);
      await login(page, LONG_STUDENT.slug);
      await page.goto("/app/messages?view=inbox");
      await page.getByRole("complementary", { name: "Cuộc trò chuyện" }).getByRole("button", { name: /Hỗ trợ Gia Sư 10 Điểm/ }).click();
      const heading = page.locator(".conversation-heading strong");
      await expect(heading.getByRole("img", { name: "Quản trị viên" })).toBeVisible();
      // The mark adds no text to the name.
      await expect(heading).toHaveText("Hỗ trợ Gia Sư 10 Điểm");
      await expectBeside(heading.locator(".role-mark"));
    });

    test("a long name keeps its mark beside it in the list and in the open conversation's header", async ({ browser }) => {
      const [sc, tc] = await Promise.all([browser.newContext({ viewport: { width, height: 900 } }), browser.newContext({ viewport: { width, height: 900 } })]);
      const student = await sc.newPage(), tutor = await tc.newPage();
      await rename(student, LONG_STUDENT);
      await login(student, LONG_STUDENT.slug); await login(tutor, "chau");
      const c = await me(tutor);
      const sent = await student.request.post("/api/inquiries", { data: { tutor_id: c.id, body: "Chào cô, em muốn hỏi lịch học tối thứ Ba." } });
      expect(sent.ok(), await sent.text()).toBe(true);
      await tutor.goto("/app/messages?view=inbox");
      const row = tutor.getByRole("complementary", { name: "Cuộc trò chuyện" }).getByRole("button", { name: /Trần Nguyễn Hoàng Bảo Ngọc Anh Thư Phương/ });
      await expectBeside(row.locator(".role-mark"));
      await row.click();
      const heading = tutor.locator(".conversation-heading strong");
      await expect(heading).toHaveText(LONG_STUDENT.name);
      await expectBeside(heading.locator(".role-mark"));
    });

    test("a member profile keeps the mark beside the last word of a long name", async ({ page }) => {
      await rename(page, LONG_STUDENT);
      const tag = `RP${Date.now().toString(36)}`;
      expect((await page.request.post("/__test/community-post", { data: { author: LONG_STUDENT.slug, title: `${tag} hồ sơ` } })).ok()).toBe(true);
      await login(page, "student");
      await page.goto(`/app/community?q=${tag}`);
      await page.locator("article.community-card", { hasText: `${tag} hồ sơ` }).locator(".community-author").click();
      await expect(page.locator(".member-title h1")).toContainText(LONG_STUDENT.display_name);
      await expectBeside(page.locator(".member-title h1 .role-mark"));
    });

    test("an author line keeps the mark and the role beside a long name", async ({ page }) => {
      await rename(page, LONG_STUDENT); await rename(page, LONG_PARENT);
      const tag = `RA${Date.now().toString(36)}`;
      expect((await page.request.post("/__test/community-post", { data: { author: LONG_STUDENT.slug, title: `${tag} học sinh` } })).ok()).toBe(true);
      const postId = (await (await page.request.post("/__test/community-post", { data: { author: LONG_PARENT.slug, title: `${tag} phụ huynh` } })).json()).id;
      await login(page, LONG_PARENT.slug);
      const commented = await page.request.post(`/api/community/posts/${postId}/comments`, { data: { body: "Bình luận thử để xem dòng tác giả." } });
      expect(commented.ok(), await commented.text()).toBe(true);
      const check = async (author: Locator, word: string) => {
        await expectBeside(author.locator(".role-mark"));
        await expect(author).toHaveAccessibleName(new RegExp(` - ${word}$`));
      };
      // The feed.
      await page.goto(`/app/community?q=${tag}`);
      await check(page.locator("article.community-card", { hasText: `${tag} học sinh` }).locator(".community-author"), "Học sinh");
      await check(page.locator("article.community-card", { hasText: `${tag} phụ huynh` }).locator(".community-author"), "Phụ huynh");
      // The post and its comment.
      await page.goto(`/app/community/${postId}`);
      for (const author of await page.locator(".community-author").all()) await check(author, "Phụ huynh");
      // The signed-in member's own public identity card.
      await login(page, LONG_STUDENT.slug);
      await page.goto("/app/community");
      await check(page.locator(".community-workspace-identity .community-author"), "Học sinh");
    });
  });
}
