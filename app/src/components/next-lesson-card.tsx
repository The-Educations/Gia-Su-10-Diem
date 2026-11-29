import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CalendarDays, Video } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatClock, lessonPhase, minutesLeft, nextTickDelay, pickNextLesson, safeJoinUrl, type LessonPhase } from "@/lib/lesson-countdown";
import type { ClassSession } from "@/lib/types";
import { dayOf, endOf, timeOf } from "./session-actions";
import { Button } from "./ui/button";

// The next lesson on the overview. It keeps its own clock so that only this card redraws as time passes.
export function NextLessonCard({ rows, tutor, onEdge, empty }: {
  rows: ClassSession[];
  tutor: boolean;
  onEdge: () => void; // the lesson shown is about to start, or has ended: fetch the schedule again
  empty: ReactNode;
}) {
  const { t } = useI18n(), [now, setNow] = useState(() => Date.now());
  const next = pickNextLesson(rows, now);
  const start = next ? Date.parse(next.starts_at) : 0, end = next ? endOf(next) : 0;
  const phase: LessonPhase | undefined = next && lessonPhase(start, end, now);

  // Fresh data can arrive long after the last tick.
  useLayoutEffect(() => setNow(Date.now()), [rows]);
  useEffect(() => {
    const timer = setTimeout(() => setNow(Date.now()), phase ? nextTickDelay(phase, start, end, now) : 60_000);
    return () => clearTimeout(timer);
  }, [now, phase, start, end]);
  // Background tabs run timers late.
  useEffect(() => {
    const wake = () => { if (document.visibilityState === "visible") setNow(Date.now()); };
    document.addEventListener("visibilitychange", wake);
    return () => document.removeEventListener("visibilitychange", wake);
  }, []);

  const seen = useRef<{ id: number; phase: LessonPhase; end: number } | null>(null);
  useEffect(() => {
    const before = seen.current;
    seen.current = next && phase ? { id: next.id, phase, end } : null;
    if (!before) return;
    const over = before.end <= now;
    const opening = next?.id === before.id && (before.phase === "later" || before.phase === "soon") && (phase === "ready" || phase === "live");
    if (over || opening) onEdge();
  }, [now, next?.id, phase, end]);

  if (!next || !phase) return <>{empty}</>;

  const joinable = next.mode === "online" && (phase === "ready" || phase === "live");
  const url = safeJoinUrl(next.meeting_url);
  // Only the ticking digits get fixed-width figures: on the whole line they also widen Lora's spaces.
  const [beforeClock, afterClock] = t("Bắt đầu sau {time}", { time: "\u0000" }).split("\u0000");
  return (
    <div className="today-next" data-color={next.color} data-phase={phase}>
      <span><CalendarDays aria-hidden="true" />{t(tutor ? "Buổi dạy tiếp theo" : "Buổi học tiếp theo")}</span>
      <Link to={`/classes/${next.class_id}`} className="today-next-link">
        <strong>
          {phase === "later" && `${dayOf(next.starts_at)} · ${timeOf(next.starts_at)}`}
          {phase === "soon" && t("Bắt đầu sau {n} phút", { n: minutesLeft(start - now) })}
          {phase === "ready" && <>{beforeClock}<time dateTime={next.starts_at}>{formatClock(start - now)}</time>{afterClock}</>}
          {phase === "live" && <><span className="today-next-dot" aria-hidden="true" />{t("Đang diễn ra")}</>}
        </strong>
        <small>
          {phase === "later" ? next.title
            : phase === "live" ? `${next.title} · ${t("Còn {n} phút", { n: minutesLeft(end - now) })}`
            : `${timeOf(next.starts_at)} · ${next.title}`}
        </small>
      </Link>
      {joinable && url && (
        <Button asChild className="today-next-join">
          <a href={url} target="_blank" rel="noopener noreferrer"><Video data-icon="inline-start" />{t("Vào phòng học")}</a>
        </Button>
      )}
      {joinable && !url && <small className="today-next-hint">{t("Chưa có link phòng học")}</small>}
      {/* Announces the change of state only; the ticking number is never read out. */}
      <span className="sr-only" role="status">
        {phase === "ready" ? t("Buổi học sắp bắt đầu") : phase === "live" ? t("Buổi học đã bắt đầu") : ""}
      </span>
    </div>
  );
}
