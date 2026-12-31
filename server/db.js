import { migrateGoogleCalendar } from "./google-calendar-schema.js";
import { migrateCommunity } from "./community-schema.js";
import { migrateNews } from "./news-schema.js";
import { migrateTrust } from "./trust-schema.js";
import { migrateNotifications } from "./notifications.js";
import { migrateCredentials } from "./credentials.js";
import { migrateWallet } from "./wallet.js";
import { migrateClasses } from "./classes.js";
import { migrateClassExtras } from "./class-extras.js";
import { migrateCommunityTopics } from "./community-topics.js";
import { migrateFamily } from "./family.js";
import { migrateStudentVerification } from "./student-verification.js";
import { migrateCalendarEvents } from "./calendar-events.js";
import {
  randomBytes,
  scrypt as scryptCallback,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { promisify } from "node:util";
const scrypt = promisify(scryptCallback);
export async function passwordHash(password) {
  const salt = randomBytes(16).toString("hex");
  const key = await scrypt(password, salt, 64);
  return `${salt}:${key.toString("hex")}`;
}
export async function passwordMatches(password, hash) {
  if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(hash || "")) return false;
  const [salt, stored] = hash.split(":");
  const key = await scrypt(password, salt, 64);
  return timingSafeEqual(key, Buffer.from(stored, "hex"));
}
export const tokenHash = (token) =>
  createHash("sha256").update(token).digest("hex");
// Production runs this on every server start, not once per release. A one-off data repair must not stay here
// after it has run: it would keep changing newer, valid data.
export function migrateDatabase(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL COLLATE NOCASE,
      password TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('student','tutor','admin')),
      status TEXT NOT NULL DEFAULT 'active', goal TEXT NOT NULL DEFAULT '', demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS subjects (id TEXT PRIMARY KEY, name TEXT NOT NULL, stage TEXT NOT NULL, description TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tutors (
      user_id INTEGER PRIMARY KEY REFERENCES users(id), headline TEXT NOT NULL DEFAULT '', bio TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT 'Trực tuyến', mode TEXT NOT NULL DEFAULT 'online', rate INTEGER NOT NULL DEFAULT 150000,
      experience INTEGER NOT NULL DEFAULT 0, education TEXT NOT NULL DEFAULT '', subjects TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'pending', moderation_note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS slots (id INTEGER PRIMARY KEY, tutor_id INTEGER NOT NULL REFERENCES tutors(user_id), starts_at TEXT NOT NULL, UNIQUE(tutor_id, starts_at));
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id), tutor_id INTEGER NOT NULL REFERENCES tutors(user_id),
      slot_id INTEGER NOT NULL REFERENCES slots(id), subject_id TEXT NOT NULL REFERENCES subjects(id),
      starts_at TEXT NOT NULL, rate INTEGER NOT NULL, mode TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending', lesson_note TEXT NOT NULL DEFAULT '', meeting_url TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE UNIQUE INDEX IF NOT EXISTS reserved_slot ON bookings(slot_id) WHERE status IN ('pending','accepted','completed');
    CREATE TABLE IF NOT EXISTS favorites (student_id INTEGER NOT NULL REFERENCES users(id), tutor_id INTEGER NOT NULL REFERENCES tutors(user_id), PRIMARY KEY(student_id,tutor_id));
    CREATE TABLE IF NOT EXISTS messages (id INTEGER PRIMARY KEY, booking_id INTEGER NOT NULL REFERENCES bookings(id), sender_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS reviews (booking_id INTEGER PRIMARY KEY REFERENCES bookings(id), rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS resources (
      id INTEGER PRIMARY KEY, title TEXT NOT NULL, subject_id TEXT NOT NULL REFERENCES subjects(id), category TEXT NOT NULL,
      level TEXT NOT NULL, year INTEGER NOT NULL,
      description TEXT NOT NULL, source_name TEXT NOT NULL, source_url TEXT NOT NULL DEFAULT '',
      published INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL REFERENCES users(id), action TEXT NOT NULL, target TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
  `);
  for (const table of ["subjects", "resources"]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "archived"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN archived INTEGER NOT NULL DEFAULT 0`);
  }
  // Existing accounts keep their workspace; only new signups enter setup.
  if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === "onboarding_step"))
    db.exec("ALTER TABLE users ADD COLUMN onboarding_step INTEGER NOT NULL DEFAULT 3");
  // Additive: audit rows carry a JSON detail so the log can be re-read, not just replayed.
  if (!db.prepare("PRAGMA table_info(audit)").all().some((c) => c.name === "detail"))
    db.exec("ALTER TABLE audit ADD COLUMN detail TEXT");
  // Additive migration: keep existing accounts and bookings intact.
  const tutorColumns = db
    .prepare("PRAGMA table_info(tutors)")
    .all()
    .map((c) => c.name);
  for (const name of ["levels", "goals", "education_history", "profile_sections"]) {
    if (!tutorColumns.includes(name))
      db.exec(
        `ALTER TABLE tutors ADD COLUMN ${name} TEXT NOT NULL DEFAULT '[]'`,
      );
  }
  for (const name of ["area_lat", "area_lng", "area_km"]) {
    if (!tutorColumns.includes(name)) db.exec(`ALTER TABLE tutors ADD COLUMN ${name} REAL`);
  }
  for (const [name, fallback] of Object.entries({
    teaching_style: "",
    lesson_plan: "",
    profile_theme: "paper",
  })) {
    if (!tutorColumns.includes(name))
      db.exec(
        `ALTER TABLE tutors ADD COLUMN ${name} TEXT NOT NULL DEFAULT '${fallback}'`,
      );
  }
  db.exec(`CREATE TABLE IF NOT EXISTS tutor_banners (
    id TEXT PRIMARY KEY, tutor_id INTEGER NOT NULL REFERENCES tutors(user_id),
    kind TEXT NOT NULL DEFAULT 'banner', data BLOB NOT NULL, mime TEXT NOT NULL,
    name TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tutor_id,kind));
    CREATE TABLE IF NOT EXISTS banner_chunks (
    upload_id TEXT NOT NULL REFERENCES tutor_banners(id) ON DELETE CASCADE, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(upload_id,part));`);
  db.exec(`CREATE TABLE IF NOT EXISTS tutor_uploads (
    id TEXT PRIMARY KEY, tutor_id INTEGER NOT NULL REFERENCES tutors(user_id),
    kind TEXT NOT NULL CHECK(kind IN ('photo','cv')), data BLOB NOT NULL, mime TEXT NOT NULL,
    name TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(tutor_id,kind));
    CREATE TABLE IF NOT EXISTS inquiries (id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id),
    tutor_id INTEGER NOT NULL REFERENCES tutors(user_id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(student_id,tutor_id));
    CREATE TABLE IF NOT EXISTS inquiry_messages (id INTEGER PRIMARY KEY, inquiry_id INTEGER NOT NULL REFERENCES inquiries(id),
    sender_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS tutor_gallery (id TEXT PRIMARY KEY, tutor_id INTEGER NOT NULL REFERENCES tutors(user_id), caption TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS gallery_tutor ON tutor_gallery(tutor_id);
    CREATE TABLE IF NOT EXISTS gallery_chunks (image_id TEXT NOT NULL REFERENCES tutor_gallery(id) ON DELETE CASCADE, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(image_id,part));
    CREATE TABLE IF NOT EXISTS gallery_likes (image_id TEXT NOT NULL REFERENCES tutor_gallery(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(image_id,student_id));
    CREATE TABLE IF NOT EXISTS gallery_comments (id INTEGER PRIMARY KEY, image_id TEXT NOT NULL REFERENCES tutor_gallery(id) ON DELETE CASCADE, student_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS comments_image ON gallery_comments(image_id,id);
    CREATE INDEX IF NOT EXISTS comments_author_time ON gallery_comments(student_id,created_at);
    CREATE TABLE IF NOT EXISTS demo_seeds (key TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS oauth_identities (provider TEXT NOT NULL, subject TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id), PRIMARY KEY(provider,subject), UNIQUE(provider,user_id));
    CREATE TABLE IF NOT EXISTS oauth_states (state TEXT PRIMARY KEY, browser_hash TEXT NOT NULL, verifier TEXT NOT NULL, nonce TEXT NOT NULL, role TEXT NOT NULL, next TEXT NOT NULL, link_user_id INTEGER REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS upload_chunks (upload_id TEXT NOT NULL REFERENCES tutor_uploads(id) ON DELETE CASCADE, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(upload_id,part));
`);
  if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === "learner_type"))
    db.exec("ALTER TABLE users ADD COLUMN learner_type TEXT NOT NULL DEFAULT 'student' CHECK(learner_type IN ('student','parent'))");
  db.exec(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL, body TEXT NOT NULL,
    published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)), author_id INTEGER NOT NULL REFERENCES users(id),
    published_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  migrateNews(db);
  if (!db.prepare("PRAGMA table_info(users)").all().some(c => c.name === "timezone")) db.exec("ALTER TABLE users ADD COLUMN timezone TEXT NOT NULL DEFAULT 'Asia/Ho_Chi_Minh'");
  const userColumns = db.prepare("PRAGMA table_info(users)").all();
  if (!userColumns.some(c => c.name === "email_verified_at")) db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
  if (!userColumns.some(c => c.name === "email_verification_required")) db.exec("ALTER TABLE users ADD COLUMN email_verification_required INTEGER NOT NULL DEFAULT 0");
  db.exec(`CREATE TABLE IF NOT EXISTS email_verifications (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, token_hash TEXT NOT NULL UNIQUE,
    expires INTEGER NOT NULL, sent_at INTEGER NOT NULL, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS pending_signups (
    email TEXT PRIMARY KEY, browser_hash TEXT NOT NULL UNIQUE, payload TEXT NOT NULL,
    code_hash TEXT NOT NULL, expires INTEGER NOT NULL, sent_at INTEGER NOT NULL,
    sends INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
  )`);
  db.exec(`CREATE TABLE IF NOT EXISTS weekly_requests (
    id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id), tutor_id INTEGER NOT NULL REFERENCES tutors(user_id),
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id), subject_id TEXT NOT NULL REFERENCES subjects(id),
    mode TEXT NOT NULL, blocks TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', rate INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ); CREATE UNIQUE INDEX IF NOT EXISTS active_weekly_request ON weekly_requests(student_id,tutor_id) WHERE status IN ('pending','accepted')`);
  db.exec(`CREATE TABLE IF NOT EXISTS offers (
    id INTEGER PRIMARY KEY, student_id INTEGER NOT NULL REFERENCES users(id), tutor_id INTEGER NOT NULL REFERENCES tutors(user_id),
    inquiry_id INTEGER NOT NULL REFERENCES inquiries(id), subject_id TEXT NOT NULL REFERENCES subjects(id),
    mode TEXT NOT NULL, blocks TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', rate INTEGER NOT NULL,
    start_date TEXT NOT NULL, end_date TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ); CREATE UNIQUE INDEX IF NOT EXISTS pending_offer ON offers(student_id,tutor_id) WHERE status='pending'`);
  if (!db.prepare("PRAGMA table_info(tutors)").all().some(c => c.name === "accepts_trial")) db.exec("ALTER TABLE tutors ADD COLUMN accepts_trial INTEGER NOT NULL DEFAULT 0");
  const offerColumns = db.prepare("PRAGMA table_info(offers)").all();
  if (!offerColumns.some(c => c.name === "kind")) db.exec("ALTER TABLE offers ADD COLUMN kind TEXT NOT NULL DEFAULT 'course'");
  if (!offerColumns.some(c => c.name === "weeks")) db.exec("ALTER TABLE offers ADD COLUMN weeks INTEGER");
  // Keep this marker after cancellation: an accepted trial cannot be requested again.
  if (!offerColumns.some(c => c.name === "accepted_at")) db.exec("ALTER TABLE offers ADD COLUMN accepted_at TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS accepted_trial ON offers(student_id,tutor_id) WHERE kind='trial' AND accepted_at IS NOT NULL");
  if (!db.prepare("PRAGMA table_info(bookings)").all().some(c => c.name === "offer_id")) db.exec("ALTER TABLE bookings ADD COLUMN offer_id INTEGER REFERENCES offers(id)");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS offer_session ON bookings(offer_id,starts_at) WHERE offer_id IS NOT NULL");
  // Server time at which the tutor pressed "start" for the lesson.
  if (!db.prepare("PRAGMA table_info(bookings)").all().some(c => c.name === "started_at")) db.exec("ALTER TABLE bookings ADD COLUMN started_at TEXT");
  const messageColumns = db.prepare("PRAGMA table_info(inquiry_messages)").all();
  if (!messageColumns.some(c => c.name === "context_kind")) db.exec("ALTER TABLE inquiry_messages ADD COLUMN context_kind TEXT CHECK(context_kind IN ('offer','lesson','weekly-request'))");
  if (!messageColumns.some(c => c.name === "context_id")) db.exec("ALTER TABLE inquiry_messages ADD COLUMN context_id INTEGER");
  db.exec(`CREATE TABLE IF NOT EXISTS chat_attachments (
    id TEXT PRIMARY KEY, thread_kind TEXT NOT NULL, thread_id INTEGER NOT NULL,
    owner_id INTEGER NOT NULL REFERENCES users(id), message_id INTEGER,
    kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ); CREATE INDEX IF NOT EXISTS chat_attachment_thread ON chat_attachments(thread_kind,thread_id,message_id);
  CREATE TABLE IF NOT EXISTS chat_attachment_chunks (
    attachment_id TEXT NOT NULL REFERENCES chat_attachments(id) ON DELETE CASCADE,
    part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(attachment_id,part)
  );`);
  if (!db.prepare("PRAGMA table_info(chat_attachments)").all().some(c => c.name === "name")) db.exec("ALTER TABLE chat_attachments ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  migrateCommunity(db);
  db.exec(`CREATE TABLE IF NOT EXISTS support_threads (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL UNIQUE REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ); CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY, thread_id INTEGER NOT NULL REFERENCES support_threads(id), sender_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  ); CREATE INDEX IF NOT EXISTS support_message_thread ON support_messages(thread_id,id)`);
  for (const table of ["messages", "inquiry_messages", "support_messages"]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "is_event"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN is_event INTEGER NOT NULL DEFAULT 0`);
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "event_href"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN event_href TEXT`);
  }
  for (const table of ["messages", "inquiry_messages"]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "flagged"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN flagged INTEGER NOT NULL DEFAULT 0`);
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "original_body"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN original_body TEXT`);
  }
  for (const col of ["reported INTEGER NOT NULL DEFAULT 0", "reported_reason TEXT NOT NULL DEFAULT ''", "reported_by INTEGER", "hidden INTEGER NOT NULL DEFAULT 0", "reply TEXT NOT NULL DEFAULT ''", "reply_at TEXT"]) {
    const name = col.split(" ")[0];
    if (!db.prepare("PRAGMA table_info(reviews)").all().some(c => c.name === name)) db.exec(`ALTER TABLE reviews ADD COLUMN ${col}`);
  }
  // Event cards can also point at proposals/classes: widen the context CHECK
  // (requires a rebuild in SQLite) and keep a plain link column for the rest.
  const inquirySql = one(db, "SELECT sql FROM sqlite_master WHERE type='table' AND name='inquiry_messages'")?.sql || "";
  if (!inquirySql.includes("'proposal'")) {
    db.exec(`CREATE TABLE inquiry_messages_next (
      id INTEGER PRIMARY KEY, inquiry_id INTEGER NOT NULL REFERENCES inquiries(id),
      sender_id INTEGER NOT NULL REFERENCES users(id), body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      context_kind TEXT CHECK(context_kind IN ('offer','lesson','weekly-request','proposal')), context_id INTEGER,
      is_event INTEGER NOT NULL DEFAULT 0, event_href TEXT,
      flagged INTEGER NOT NULL DEFAULT 0, original_body TEXT);
    INSERT INTO inquiry_messages_next(id,inquiry_id,sender_id,body,created_at,context_kind,context_id,is_event,event_href,flagged,original_body)
    SELECT id,inquiry_id,sender_id,body,created_at,context_kind,context_id,is_event,NULL,flagged,original_body FROM inquiry_messages;
    DROP TABLE inquiry_messages; ALTER TABLE inquiry_messages_next RENAME TO inquiry_messages;`);
  } else if (!db.prepare("PRAGMA table_info(inquiry_messages)").all().some(c => c.name === "event_href")) {
    db.exec("ALTER TABLE inquiry_messages ADD COLUMN event_href TEXT");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS chat_reads (
    thread_kind TEXT NOT NULL, thread_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
    last_read_id INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(thread_kind,thread_id,user_id)
  )`);
  // Lookups that ran as full scans: chat threads, per-user booking lists,
  // payment-code dedup, ledger refs and the audit page filters.
  db.exec(`CREATE INDEX IF NOT EXISTS inquiry_messages_thread ON inquiry_messages(inquiry_id,created_at);
    CREATE INDEX IF NOT EXISTS bookings_student ON bookings(student_id);
    CREATE INDEX IF NOT EXISTS bookings_tutor ON bookings(tutor_id);
    CREATE INDEX IF NOT EXISTS audit_actor ON audit(actor_id);
    CREATE INDEX IF NOT EXISTS audit_target ON audit(target);
    CREATE INDEX IF NOT EXISTS messages_thread ON messages(booking_id,created_at)`);
  for (const table of ["slots", "bookings"]) {
    if (!db.prepare(`PRAGMA table_info(${table})`).all().some(c => c.name === "duration_minutes"))
      db.exec(`ALTER TABLE ${table} ADD COLUMN duration_minutes INTEGER NOT NULL DEFAULT 60`);
  }
  const slotColumns = db.prepare("PRAGMA table_info(slots)").all();
  if (!slotColumns.some(c => c.name === "source")) db.exec("ALTER TABLE slots ADD COLUMN source TEXT NOT NULL DEFAULT 'manual'");
  if (!slotColumns.some(c => c.name === "available")) db.exec("ALTER TABLE slots ADD COLUMN available INTEGER NOT NULL DEFAULT 1");
  db.exec(`CREATE TABLE IF NOT EXISTS weekly_availability (
    tutor_id INTEGER PRIMARY KEY REFERENCES tutors(user_id), blocks TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 0
  )`);
  if (!db.prepare("PRAGMA table_info(weekly_availability)").all().some(c => c.name === "interval_minutes")) {
    db.exec("ALTER TABLE weekly_availability ADD COLUMN interval_minutes INTEGER NOT NULL DEFAULT 60");
    for (const row of db.prepare("SELECT * FROM weekly_availability").all()) {
      const blocks = JSON.parse(row.blocks).flatMap(b => [b, { ...b, hour: b.hour + 1 }]);
      db.prepare("UPDATE weekly_availability SET blocks=?,revision=revision+1 WHERE tutor_id=?").run(JSON.stringify(blocks), row.tutor_id);
    }
  }
  db.exec(`CREATE TABLE IF NOT EXISTS learner_availability (
    user_id INTEGER PRIMARY KEY REFERENCES users(id), blocks TEXT NOT NULL DEFAULT '[]', revision INTEGER NOT NULL DEFAULT 0
  )`);
  if (!db.prepare("PRAGMA table_info(tutor_theme_inventory)").all().length) {
    db.exec(`CREATE TABLE tutor_theme_inventory (
      tutor_id INTEGER NOT NULL REFERENCES tutors(user_id), theme_id TEXT NOT NULL,
      granted_by INTEGER NOT NULL REFERENCES users(id), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY(tutor_id,theme_id)
    )`);
    // Previous self-selected styles do not grant admin-controlled inventory items.
    db.exec("UPDATE tutors SET profile_theme='paper'");
  }
  if (!db.prepare("PRAGMA table_info(tutors)").all().some(c => c.name === "review_revision"))
    db.exec("ALTER TABLE tutors ADD COLUMN review_revision INTEGER NOT NULL DEFAULT 0");
  if (!db.prepare("PRAGMA table_info(tutors)").all().some(c => c.name === "published"))
    db.exec("ALTER TABLE tutors ADD COLUMN published TEXT");
  for (const table of ["users", "tutors"]) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all();
    for (const column of ["province_code", "ward_code", ...(table === "users" ? ["school"] : [])])
      if (!columns.some(c => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`);
  }
  migrateGoogleCalendar(db);
  migrateTrust(db);
  migrateNotifications(db);
  migrateCredentials(db);
  migrateWallet(db);
  migrateClasses(db);
  migrateClassExtras(db);
  migrateCommunityTopics(db);
  migrateFamily(db);
  migrateStudentVerification(db);
  migrateCalendarEvents(db);
  return db;
}

export const all = (db, sql, ...args) => db.prepare(sql).all(...args);
export const one = (db, sql, ...args) => db.prepare(sql).get(...args);
export const run = (db, sql, ...args) => db.prepare(sql).run(...args);
export const publicUser = (u) =>
  u
    ? {
        id: u.id,
        name: u.name,
        email: u.email,
        timezone: u.timezone,
        display_name: u.display_name,
        profile_code: u.profile_code,
        community_locked: !!u.community_locked,
        community_lock_reason: u.community_lock_reason,
        email_verified: !!u.email_verified_at,
        email_verification_required: !!u.email_verification_required && !u.email_verified_at,
        role: u.role,
        learner_type: u.learner_type,
        goal: u.goal,
        school: u.school,
        province_code: u.province_code,
        ward_code: u.ward_code,
        demo: !!u.demo,
        onboarding_step: u.onboarding_step,
      }
    : null;

export function transaction(db, callback) {
  if (db.transactionSync) return db.transactionSync(callback);
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Shared steps that run on other people's requests take one record at a time. A record whose money does not
// add up is left exactly as it was and noted in `table` for the administrators, instead of failing the request.
// The note goes away by itself once the step works.
export function transactionOrNote(db, table, column, id, callback) {
  try {
    transaction(db, () => {
      callback();
      run(db, `DELETE FROM ${table} WHERE ${column}=?`, id);
    });
  } catch (e) {
    const error = String(e?.message || e).slice(0, 300);
    if (run(db, `INSERT INTO ${table}(${column},error) VALUES (?,?) ON CONFLICT(${column}) DO UPDATE SET error=excluded.error WHERE error!=excluded.error`, id, error).changes)
      console.error(`${table}: ${column} ${id}:`, error);
  }
}

