import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Pin, MessageCircle, ThumbsUp, Check } from "lucide-react";
import { toast } from "sonner";
import { api, useApp, dateTime, accountDestination } from "@/lib/api";
import type {
  CommunityAuthor,
  CommunityIdentity,
  CommunityPostData,
} from "@/lib/types";
import { Person, ErrorState, Submit } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n";
import { NameWithMark, ROLE_NAMES } from "@/components/role-mark";

export function memberImageUrl(author: Pick<CommunityAuthor, "profile_code" | "image_version">, kind: "avatar" | "cover") {
  const { t } = useI18n();
  return `/api/community/members/${author.profile_code}/${kind}?v=${encodeURIComponent(author.image_version)}`;
}
// Name, role mark, then the role in words. The mark is decorative here because the role is written beside
// it; the hidden " - " keeps the link's accessible name "Name - Role", as it was before the mark existed.
export function AuthorLabel({ author }: { author: CommunityAuthor }) {
  const { t } = useI18n();
  return <Link className="community-author text-link" to={`/community/members/${author.profile_code}`}>
    <Person name={author.name_part} src={author.has_avatar ? memberImageUrl(author, "avatar") : undefined} />
    <span className="community-author-text">
      <strong><NameWithMark name={author.name_part} role={author.tier} decorative /></strong>{" "}
      <span className="community-role"><span className="sr-only"> - </span>{t(ROLE_NAMES[author.tier])}</span>
    </span>
  </Link>;
}
export function PostBody({
  text,
  html,
}: {
  text: string;
  html?: string | null;
}) {
  return html ? (
    <div
      className="community-rich"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <div className="community-body">{text}</div>
  );
}
export function ReadMore({ text, html }: { text: string; html?: string }) {
  const ref = useRef<HTMLDivElement>(null),
    id = useId();
  const [expanded, setExpanded] = useState(false),
    [long, setLong] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () =>
      setLong(
        node.scrollHeight >
          parseFloat(getComputedStyle(node).lineHeight) * 6 + 1,
      );
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    node.addEventListener("load", measure, true);
    measure();
    return () => {
      observer.disconnect();
      node.removeEventListener("load", measure, true);
    };
  }, [text, html]);
  return (
    <div>
      <div
        id={id}
        ref={ref}
        className={`community-body${expanded ? "" : " community-clamped"}`}
      >
        <PostBody text={text} html={html} />
      </div>
      {long && (
        <Button
          variant="link"
          className="community-read-more"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "Thu gọn" : "Xem thêm"}
        </Button>
      )}
    </div>
  );
}
export const postStates: Record<string, string> = {
  pending: "Đang chờ duyệt",
  approved: "Đã đăng",
  rejected: "Bị từ chối",
  hidden: "Đã bị ẩn",
  deleted: "Đã xóa",
};
export function ReviewState({ post }: { post: CommunityPostData }) {
  return (
    <>
      {post.status && post.status !== "approved" && (
        <p className="community-review-state">
          <Badge variant="outline">{postStates[post.status]}</Badge>
          {post.review_note && <span>{post.review_note}</span>}
        </p>
      )}
      {post.revision_status && (
        <p className="community-review-state">
          <Badge variant="outline">
            {post.revision_status === "pending"
              ? "Bản sửa đang chờ duyệt"
              : "Bản sửa bị từ chối"}
          </Badge>
          {post.revision_note && <span>{post.revision_note}</span>}
        </p>
      )}
    </>
  );
}
export function PostCard({ post }: { post: CommunityPostData }) {
  const rules = post.kind === "rules";
  return (
    <article className={`community-card${rules ? " community-rules" : ""}`}>
      <div className="community-card-meta">
        {rules ? (
          <span className="community-pin">
            <Pin size={16} aria-hidden="true" />
            Ghim
          </span>
        ) : (
          <AuthorLabel author={post.author} />
        )}
        {post.published_at && !rules && (
          <time dateTime={post.published_at}>
            {dateTime(post.published_at)}
          </time>
        )}
      </div>
      <h2>
        {post.id ? (
          <Link to={`/community/${post.id}`}>{post.title}</Link>
        ) : (
          post.title
        )}
      </h2>
      <ReviewState post={post} />
      <ReadMore text={post.body} html={post.body_html} />
      {!rules && (
        <div className="community-card-footer">
          <Link to={`/community/${post.id}`}>
            <MessageCircle size={16} aria-hidden="true" />
            {post.comment_count} bình luận
          </Link>
          <span>
            <ThumbsUp size={16} aria-hidden="true" />
            {post.helpful_count} hữu ích
          </span>
          {post.solved && (
            <Badge variant="secondary">
              <Check aria-hidden="true" />
              Đã giải quyết
            </Badge>
          )}
        </div>
      )}
    </article>
  );
}
export function useCommunityGate() {
  const { t } = useI18n();
  const { user, setUser, refresh } = useApp(),
    loc = useLocation(),
    navigate = useNavigate();
  const [guest, setGuest] = useState(false),
    [naming, setNaming] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const pending = useRef<(() => void) | null>(null);
  const checkingIdentity = useRef(false);
  const run = async (
    action: () => void,
    needsName = false,
    allowLocked = false,
  ) => {
    if (!user) {
      setGuest(true);
      return;
    }
    if (user.email_verification_required) {
      navigate(accountDestination(user, loc.pathname + loc.search));
      return;
    }
    if (user.community_locked && !allowLocked) {
      toast.error(
        `Quyền đăng bài của bạn đang bị khóa: ${user.community_lock_reason}`,
      );
      return;
    }
    if (needsName && user.role !== "admin" && !user.display_name) {
      if (user.role === "tutor") {
        if (checkingIdentity.current) return;
        checkingIdentity.current = true;
        try {
          const identity = await api<CommunityIdentity>("/community/me");
          if (!identity.needs_name) {
            action();
            return;
          }
        } catch (e) {
          toast.error((e as Error).message);
          return;
        } finally {
          checkingIdentity.current = false;
        }
      }
      pending.current = action;
      setError("");
      setNaming(true);
      return;
    }
    action();
  };
  const dialog = (
    <>
      <Dialog open={guest} onOpenChange={setGuest}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Tham gia cộng đồng")}</DialogTitle>
            <DialogDescription>
              Đăng nhập hoặc tạo tài khoản để viết bài và bình luận.
            </DialogDescription>
          </DialogHeader>
          <Button asChild>
            <Link
              to={`/auth?next=${encodeURIComponent(loc.pathname + loc.search)}`}
            >
              Đăng nhập / Tạo tài khoản
            </Link>
          </Button>
        </DialogContent>
      </Dialog>
      <Dialog
        open={naming}
        onOpenChange={(open) => {
          if (!busy) setNaming(open);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Tên hiển thị của bạn")}</DialogTitle>
            <DialogDescription>
              Tên này sẽ xuất hiện công khai trong cộng đồng.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const name = String(
                new FormData(e.currentTarget).get("display_name"),
              );
              try {
                const d = await api<{ display_name: string }>(
                  "/community/me/display-name",
                  "PUT",
                  { display_name: name },
                );
                if (user) setUser({ ...user, display_name: d.display_name });
                refresh();
                setNaming(false);
                pending.current?.();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="community-name">{t("Tên hiển thị")}</FieldLabel>
                <Input
                  id="community-name"
                  name="display_name"
                  defaultValue={user?.name.trim().split(/\s+/).at(-1)}
                  minLength={2}
                  maxLength={30}
                  required
                />
              </Field>
              {error && <ErrorState error={error} />}
              <Submit busy={busy}>{t("Lưu tên và tiếp tục")}</Submit>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
  return { run, dialog };
}
