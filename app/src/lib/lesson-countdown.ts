// Time rules for the next-lesson card. No runtime imports: node --test loads this file as is.
import type { ClassSession } from "./types";

export const JOIN_WINDOW_MS = 10 * 60_000;
export const SOON_WINDOW_MS = 60 * 60_000;

export type LessonPhase = "later" | "soon" | "ready" | "live" | "over";

// All times are milliseconds (Date.parse / Date.now).
export function lessonPhase(startMs: number, endMs: number, now: number): LessonPhase {
  if (now >= endMs) return "over";
  if (now >= startMs) return "live";
  if (startMs - now <= JOIN_WINDOW_MS) return "ready";
  return startMs - now <= SOON_WINDOW_MS ? "soon" : "later";
}

export function formatClock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(Math.floor(seconds / 60))}:${two(seconds % 60)}`;
}

export function minutesLeft(ms: number): number {
  return Math.max(1, Math.ceil(ms / 60_000));
}

// A meeting link becomes a button only when it is https.
export function safeJoinUrl(url: string | null | undefined): string | null {
  const text = (url || "").trim();
  try {
    return new URL(text).protocol === "https:" ? text : null;
  } catch {
    return null;
  }
}

const endMsOf = (s: ClassSession) => Date.parse(s.starts_at) + s.minutes * 60_000;

// A tutor gets one row per student, and a student who dropped out keeps a row whose outcome is not pending.
export function pickNextLesson(rows: ClassSession[], now: number): ClassSession | undefined {
  return rows
    .filter((s) => s.status === "scheduled" && endMsOf(s) > now && (s.outcome === "pending" || s.outcome === null))
    .filter((s, i, all) => all.findIndex((x) => x.id === s.id) === i)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id - b.id)[0];
}

// How long until the text on the card has to change.
export function nextTickDelay(phase: LessonPhase, startMs: number, endMs: number, now: number): number {
  const toStart = startMs - now, toEnd = endMs - now;
  const delay =
    phase === "ready" ? toStart % 1000 || 1000
    : phase === "soon" ? Math.min(toStart - JOIN_WINDOW_MS, toStart % 60_000 || 60_000)
    : phase === "live" ? Math.min(toEnd, toEnd % 60_000 || 60_000)
    : phase === "later" ? toStart - SOON_WINDOW_MS
    : 60_000;
  return Math.min(60_000, Math.max(50, delay));
}
