import type { ReactNode } from "react";
import { useI18n } from "@/lib/i18n";

// The role marks (design direction A): one round seal per role beside a person's name, and the
// administrator's shield, the only mark that is not round so it can never be mistaken for the others.
// Tutor: pen nib on đỏ son (the brand red). Student: notebook on mực tím. Parent: house on vàng đất.
// Colours live in styles.css (--role-*). To swap in a mascot later, change this one file.
export type RoleId = "tutor" | "student" | "parent" | "admin";
export const ROLE_NAMES: Record<RoleId, string> = { tutor: "Gia sư", student: "Học sinh", parent: "Phụ huynh", admin: "Quản trị viên" };

const GLYPHS: Record<Exclude<RoleId, "admin">, ReactNode> = {
  tutor: (<><path d="M12 3.5 17 10.5 12 20.5 7 10.5Z" /><path d="M12 12v4" /><circle cx="12" cy="10.2" r="1.3" /></>),
  student: (<><rect x="6.5" y="4.5" width="11" height="15" rx="1.6" /><path d="M9.6 4.5v15M12.4 9.2h2.6M12.4 12.2h2.6" /></>),
  parent: (<><path d="M4.6 11.6 12 5.2l7.4 6.4" /><path d="M7 10.2V19h10v-8.8" /><path d="M10.6 19v-3.8h2.8V19" /></>),
};
const SHIELD = "M12 2.8l7.2 2.9v5.5c0 4.3-3 7.9-7.2 9.6-4.2-1.7-7.2-5.3-7.2-9.6V5.7Z";
const CHECK = "M8.7 12.1l2.3 2.3 4.4-4.7";

// `decorative`: the role is already written next to the mark, so screen readers skip it and it has no tooltip.
// Otherwise the mark is an image named after the role (aria-label), with the role as its hover tooltip.
// The mark adds no text of its own: a name next to it still reads exactly as the name.
export function RoleMark({ role, size = 16, decorative = false }: { role: RoleId; size?: number; decorative?: boolean }) {
  const { t } = useI18n(), label = t(ROLE_NAMES[role]);
  const a11y = decorative ? { "aria-hidden": true as const } : { role: "img", "aria-label": label };
  const mark = (
    <svg className="role-mark" data-role={role} width={size} height={size} viewBox="0 0 24 24" focusable="false" {...a11y}>
      {role === "admin" ? (
        <>
          <path d={SHIELD} fill="var(--role-mark)" />
          <path d={CHECK} fill="none" stroke="var(--role-on)" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : (
        <>
          <circle cx="12" cy="12" r="12" fill="var(--role-mark)" />
          <g transform="translate(3.6 3.6) scale(.7)" fill="none" stroke="var(--role-on)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">{GLYPHS[role]}</g>
        </>
      )}
    </svg>
  );
  // An SVG <title> would put the role into the text of whatever holds the mark, so the tooltip is a title attribute.
  return decorative ? mark : <span className="role-mark-tip" title={label}>{mark}</span>;
}

// A name with its role mark glued to the name's last word, so the mark never sits on a line of its own.
// `children` (a pin, for instance) stay glued too. A last word longer than 15 characters may itself have to
// wrap, so then nothing is glued and the mark simply follows it. Adds no text: the name still reads as the name.
export function NameWithMark({ name, role, size, decorative, children }: { name: string; role?: RoleId | null; size?: number; decorative?: boolean; children?: ReactNode }) {
  const mark = role ? <RoleMark role={role} size={size} decorative={decorative} /> : null;
  if (!mark && !children) return <>{name}</>;
  const cut = name.lastIndexOf(" "), last = name.slice(cut + 1);
  if (last.length > 15) return <>{name}{mark}{children}</>;
  return <>{name.slice(0, cut + 1)}<span className="name-tail">{last}{mark}{children}</span></>;
}
