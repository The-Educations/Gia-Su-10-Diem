import test from "node:test";
import assert from "node:assert/strict";
import { JOIN_WINDOW_MS, SOON_WINDOW_MS, formatClock, lessonPhase, minutesLeft, nextTickDelay, pickNextLesson, safeJoinUrl } from "../app/src/lib/lesson-countdown.ts";

const MIN = 60_000, NOW = Date.parse("2026-12-01T12:00:00.000Z");

test("lessonPhase đổi đúng ở từng mốc", () => {
  const start = NOW, end = start + 90 * MIN;
  assert.equal(JOIN_WINDOW_MS, 10 * MIN);
  assert.equal(SOON_WINDOW_MS, 60 * MIN);
  assert.equal(lessonPhase(start, end, start - 60 * MIN - 1), "later");
  assert.equal(lessonPhase(start, end, start - 60 * MIN), "soon");
  assert.equal(lessonPhase(start, end, start - 10 * MIN - 1), "soon");
  assert.equal(lessonPhase(start, end, start - 10 * MIN), "ready");
  assert.equal(lessonPhase(start, end, start - 1), "ready");
  assert.equal(lessonPhase(start, end, start), "live");
  assert.equal(lessonPhase(start, end, end - 1), "live");
  assert.equal(lessonPhase(start, end, end), "over");
});

test("formatClock trả mm:ss, làm tròn lên giây, không âm", () => {
  assert.equal(formatClock(600_000), "10:00");
  assert.equal(formatClock(572_000), "09:32");
  assert.equal(formatClock(1), "00:01");
  assert.equal(formatClock(0), "00:00");
  assert.equal(formatClock(-5), "00:00");
});

test("minutesLeft làm tròn lên phút, nhỏ nhất là 1", () => {
  assert.equal(minutesLeft(3_600_000), 60);
  assert.equal(minutesLeft(60_001), 2);
  assert.equal(minutesLeft(60_000), 1);
  assert.equal(minutesLeft(1), 1);
});

test("safeJoinUrl chỉ cho link https", () => {
  assert.equal(safeJoinUrl("https://meet.google.com/abc-defg-hij"), "https://meet.google.com/abc-defg-hij");
  assert.equal(safeJoinUrl("  https://zoom.us/j/1 "), "https://zoom.us/j/1");
  for (const bad of ["", null, undefined, "http://x.y", "javascript:alert(1)", "data:text/html,hi", "không phải link"])
    assert.equal(safeJoinUrl(bad), null, String(bad));
});

const lesson = (id, offsetMin, extra = {}) => ({ id, starts_at: new Date(NOW + offsetMin * MIN).toISOString(), minutes: 60, status: "scheduled", outcome: "pending", ...extra });

test("pickNextLesson bỏ buổi hủy, buổi đã xong và phần đã hủy của học sinh", () => {
  assert.equal(pickNextLesson([], NOW), undefined);
  assert.equal(pickNextLesson([lesson(1, 30, { status: "cancelled" })], NOW), undefined);
  assert.equal(pickNextLesson([lesson(1, -61)], NOW), undefined);
  assert.equal(pickNextLesson([lesson(1, -30)], NOW).id, 1, "buổi đang diễn ra vẫn được giữ");
  assert.equal(pickNextLesson([lesson(1, 30, { outcome: "refunded" }), lesson(2, 90)], NOW).id, 2);
  assert.equal(pickNextLesson([lesson(3, 30, { outcome: null })], NOW).id, 3);
});

test("pickNextLesson: lớp nhóm nhiều dòng một buổi, chọn sớm nhất rồi tới id nhỏ", () => {
  const group = [lesson(5, 30, { outcome: "refunded", student_id: 1 }), lesson(5, 30, { student_id: 2 }), lesson(5, 30, { student_id: 3 })];
  const picked = pickNextLesson(group, NOW);
  assert.equal(picked.id, 5);
  assert.equal(picked.student_id, 2, "giữ dòng còn pending đầu tiên");
  assert.equal(pickNextLesson([lesson(7, 90), lesson(8, 30)], NOW).id, 8);
  assert.equal(pickNextLesson([lesson(9, 30), lesson(4, 30)], NOW).id, 4);
});

test("nextTickDelay hẹn đúng lúc chữ trên thẻ cần đổi", () => {
  const start = NOW, end = start + 90 * MIN;
  const delay = (now) => nextTickDelay(lessonPhase(start, end, now), start, end, now);
  assert.equal(delay(start - 572_300), 300, "ready: tới giây tròn kế tiếp");
  assert.equal(delay(start - 572_000), 1000);
  assert.equal(delay(start - 61 * MIN), 60_000, "later: tới lúc vào soon");
  assert.equal(delay(start - 10 * MIN - 2000), 2000, "soon: tới lúc vào ready");
  assert.equal(delay(start - 35 * MIN - 5000), 5000, "soon: tới phút tròn kế tiếp");
  assert.equal(delay(end - 42 * MIN - 7000), 7000, "live: tới phút tròn kế tiếp");
  assert.equal(delay(end - 20), 50, "kẹp dưới 50ms");
  assert.equal(delay(end), 60_000);
  assert.equal(delay(start - 5 * 3_600_000), 60_000, "kẹp trên 60s");
});
