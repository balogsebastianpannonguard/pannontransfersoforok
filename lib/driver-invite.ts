import { createHash } from "crypto";
import { MongoClient, ObjectId, type Db } from "mongodb";
import bcrypt from "bcryptjs";
import nodemailer from "nodemailer";
import { connectToDatabase } from "./mongodb";
import { budapestToday } from "./trip-visibility";
import { logEmail } from "./email-log";
import { contactBlockHtml } from "./email-contact-footer";

/**
 * Regisztráció meghívóval.
 *
 * A meghívót a Diszpécser Központ "Sofőr applikáció" oldalán küldi az admin
 * (pannontransferkozpontifoglalasrendszerdiszpecher: lib/driver-app-invites.ts); a levél
 * linkje ennek az appnak a /meghivo oldalára mutat. A regisztráció egy lépésben:
 *   1. létrehozza a sofőr Jelenléti ív fiókját (users, role: "user") a megadott jelszóval,
 *   2. létrehozza vagy a Jelenléti ívhez kapcsolja a diszpécser sofőrét (staff_users) –
 *      pontosan olyan alakban, ahogy a diszpécser Jelenléti ív szinkronja tenné.
 * A jelszó egyetlen helyen él (Jelenléti ív); a Sofőr app azt fogadja el (lib/jelenleti-auth.ts),
 * így a meghívott sofőr ugyanúgy működik, mint a korábbiak.
 */

const INVITES_COLLECTION = "driver_app_invites";
const ATTENDANCE_SOURCE = "jelenleti_iv";
const ATTENDANCE_BCRYPT_ROUNDS = 10; // a Jelenléti ív program ezt használja
const LOCK_MS = 60_000;
export const ATTENDANCE_URL = "https://pannontransferjelenletiiv.vercel.app";
/** A Jelenléti ív sofőr belépési oldala. */
export const ATTENDANCE_DRIVER_URL = `${ATTENDANCE_URL}/driver`;
export const INVITE_MIN_PASSWORD = 8;

export type InviteState = "valid" | "accepted" | "revoked" | "expired" | "unknown";

export interface InviteInfo {
  state: InviteState;
  email: string;
  name: string;
  phone: string;
  /** Beugrós sofőrnek szól a meghívó (nála a Jelenléti ív rész zárolva lesz az appban). */
  substitute: boolean;
}

/**
 * Beugrós sofőrként meghívott fiók: a Sofőr appban a Jelenléti ív rész lakat alatt van.
 * Csak a meghívóval érkezett sofőrökre vonatkozik (invitedAt) – a korábbi sofőröket nem érinti.
 * Ha a diszpécserben a sofőr típusát állandóra írják át, a lakat magától megszűnik.
 */
export function isAttendanceLockedDoc(staff: Record<string, unknown> | null | undefined): boolean {
  return !!staff && !!staff.invitedAt && staff.driverType === "substitute";
}

export interface DriverAppRestrictions {
  /** Lakat a Jelenléti ív részen (meghívóval érkezett beugrós). */
  attendanceLocked: boolean;
  /** Nincs szabadságkérelem (minden beugrós sofőr). */
  leaveRequestsHidden: boolean;
}

/** Mit nem használhat a fiók a Sofőr appban a sofőr típusa miatt. Hiba esetén nincs korlátozás. */
export async function getDriverAppRestrictions(staffId: string): Promise<DriverAppRestrictions> {
  const none = { attendanceLocked: false, leaveRequestsHidden: false };
  if (!ObjectId.isValid(staffId)) return none;
  try {
    const { db } = await connectToDatabase();
    const staff = await db
      .collection("staff_users")
      .findOne({ _id: new ObjectId(staffId) }, { projection: { invitedAt: 1, driverType: 1 } });
    return { attendanceLocked: isAttendanceLockedDoc(staff), leaveRequestsHidden: staff?.driverType === "substitute" };
  } catch (err) {
    console.error("Sofőr típus szerinti korlátozás ellenőrzés hiba:", err);
    return none;
  }
}

export const INVITE_STATE_MESSAGE: Record<Exclude<InviteState, "valid">, string> = {
  accepted: "Ezzel a meghívóval már regisztráltál. Lépj be az e-mail címeddel és a jelszavaddal.",
  revoked: "Ezt a meghívót visszavonták. Kérj újat a diszpécserközponttól.",
  expired: "A meghívó lejárt. Kérj újat a diszpécserközponttól.",
  unknown: "Érvénytelen meghívó link. Ha újabb levelet is kaptál, annak a linkjét használd.",
};

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** A Jelenléti ív adatbázisa (külön Atlas cluster). null, ha nincs beállítva. */
async function getAttendanceDb(): Promise<Db | null> {
  const uri = process.env.JELENLETI_MONGODB_URI;
  if (!uri) return null;
  const g = global as typeof globalThis & { _jelenletiClientPromise?: Promise<MongoClient> };
  if (!g._jelenletiClientPromise) {
    g._jelenletiClientPromise = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect();
    g._jelenletiClientPromise.catch(() => {
      g._jelenletiClientPromise = undefined;
    });
  }
  const client = await g._jelenletiClientPromise;
  return client.db(process.env.JELENLETI_MONGODB_DB || "test");
}

/** A meghívó állapota a link alapján (a regisztrációs oldal megnyitásakor). */
export async function getInviteInfo(token: string): Promise<InviteInfo> {
  const empty: InviteInfo = { state: "unknown", email: "", name: "", phone: "", substitute: false };
  if (!/^[a-f0-9]{64}$/.test(token)) return empty;
  const { db } = await connectToDatabase();
  const invite = await db.collection(INVITES_COLLECTION).findOne({ tokenHash: hashToken(token) });
  if (!invite) return empty;
  const email = String(invite.email || "");
  if (invite.status === "accepted") return { ...empty, state: "accepted", email };
  if (invite.status !== "pending") return { ...empty, state: "revoked" };
  if (Number(invite.expiresAt) <= Date.now()) return { ...empty, state: "expired" };
  const staff = await db.collection("staff_users").findOne({ normalizedEmail: email }, { projection: { name: 1, phone: 1 } });
  return {
    state: "valid",
    email,
    name: String(invite.name || staff?.name || ""),
    phone: String(staff?.phone || ""),
    substitute: invite.driverType === "substitute",
  };
}

export interface AcceptInput {
  token: string;
  name: string;
  phone: string;
  password: string;
  confirmPassword: string;
}

export type AcceptResult =
  | { ok: true; staff: { id: string; email: string; name: string; role: string }; canLoginNow: boolean; attendanceLocked: boolean }
  | { ok: false; status: number; error: string };

/** "06 30 123 4567" → "+36 30 123 4567"; egyéb nemzetközi szám változatlan (szóközök rendezve). */
export function normalizePhone(raw: string): string | null {
  const cleaned = String(raw || "").replace(/[^\d+]/g, "");
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  let intl = "";
  if (cleaned.startsWith("+")) intl = digits;
  else if (digits.startsWith("00")) intl = digits.slice(2);
  else if (digits.startsWith("06")) intl = "36" + digits.slice(2);
  else if (digits.startsWith("36") && digits.length >= 10) intl = digits;
  else intl = "36" + digits;
  const hu = /^36(\d{2})(\d{3})(\d{3,4})$/.exec(intl);
  if (hu && ["20", "30", "31", "50", "70"].includes(hu[1])) return `+36 ${hu[1]} ${hu[2]} ${hu[3]}`;
  return `+${intl}`;
}

/** A regisztráció elvégzése. Sikertelenség esetén a meghívó érvényes marad, újra lehet próbálni. */
export async function acceptInvite(input: AcceptInput): Promise<AcceptResult> {
  const name = String(input.name || "").replace(/\s+/g, " ").trim();
  const password = String(input.password || "");
  if (name.length < 3 || name.length > 60) {
    return { ok: false, status: 400, error: "Add meg a teljes nevedet (legfeljebb 60 karakter)." };
  }
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, status: 400, error: "Adj meg egy érvényes telefonszámot (pl. +36 30 123 4567)." };
  if (password.length < INVITE_MIN_PASSWORD) {
    return { ok: false, status: 400, error: `A jelszónak legalább ${INVITE_MIN_PASSWORD} karakter hosszúnak kell lennie.` };
  }
  if (password.length > 72) return { ok: false, status: 400, error: "A jelszó legfeljebb 72 karakter lehet." };
  if (password !== input.confirmPassword) return { ok: false, status: 400, error: "A két jelszó nem egyezik meg." };

  const info = await getInviteInfo(String(input.token || ""));
  if (info.state !== "valid") return { ok: false, status: 410, error: INVITE_STATE_MESSAGE[info.state] };

  const { db } = await connectToDatabase();
  const invites = db.collection(INVITES_COLLECTION);
  const now = Date.now();
  // Dupla kattintás / két fül ellen: a meghívót a feldolgozás idejére lefoglaljuk.
  const invite = await invites.findOneAndUpdate(
    {
      tokenHash: hashToken(input.token),
      status: "pending",
      expiresAt: { $gt: now },
      $or: [{ lockedUntil: { $exists: false } }, { lockedUntil: { $lte: now } }],
    },
    { $set: { lockedUntil: now + LOCK_MS } }
  );
  if (!invite) return { ok: false, status: 409, error: "A regisztráció már folyamatban van. Várj pár másodpercet, és próbáld újra." };
  const unlock = () => invites.updateOne({ _id: invite._id }, { $unset: { lockedUntil: "" } }).catch(() => undefined);

  try {
    const email = String(invite.email);
    const staffCol = db.collection("staff_users");
    const existingStaff = await staffCol.findOne({ normalizedEmail: email });
    if (existingStaff && existingStaff.role !== "driver") {
      await unlock();
      return { ok: false, status: 409, error: "Ez az e-mail cím nem sofőr fiókhoz tartozik. Kérj meghívót másik címre." };
    }

    const adb = await getAttendanceDb();
    if (!adb) {
      await unlock();
      return { ok: false, status: 503, error: "A Jelenléti ív most nem érhető el. Próbáld újra pár perc múlva." };
    }
    const users = adb.collection("users");
    const byEmail = { email: { $regex: `^${escapeRegex(email)}$`, $options: "i" } };
    let attendanceUser = await users.findOne(byEmail, { projection: { role: 1 } });
    if (attendanceUser && attendanceUser.role !== "user") {
      await unlock();
      return { ok: false, status: 409, error: "Ez az e-mail cím a Jelenléti ívben nem sofőr fiók. Kérj meghívót másik címre." };
    }

    // 1. Jelenléti ív fiók – a jelszó itt él, a Sofőr app is ezt fogadja el.
    const passwordHash = await bcrypt.hash(password, ATTENDANCE_BCRYPT_ROUNDS);
    const verified = { name, password: passwordHash, isVerified: true, isAdminApproved: true };
    const clearTokens = {
      verificationCode: "",
      verificationCodeExpires: "",
      verificationToken: "",
      verificationTokenExpires: "",
      resetPasswordToken: "",
      resetPasswordExpires: "",
    };
    let attendanceUserId: ObjectId;
    if (attendanceUser) {
      attendanceUserId = attendanceUser._id;
      await users.updateOne({ _id: attendanceUserId }, { $set: verified, $unset: clearTokens });
    } else {
      try {
        const res = await users.insertOne({ ...verified, email, role: "user", createdAt: new Date(), __v: 0 });
        attendanceUserId = res.insertedId;
      } catch (err) {
        // Időközben létrejött ugyanezzel a címmel (egyedi index) → azt használjuk, ha sofőr fiók.
        attendanceUser = await users.findOne(byEmail, { projection: { role: 1 } });
        if (!attendanceUser || attendanceUser.role !== "user") throw err;
        attendanceUserId = attendanceUser._id;
        await users.updateOne({ _id: attendanceUserId }, { $set: verified, $unset: clearTokens });
      }
    }
    const attendanceId = attendanceUserId.toString();

    // 2. Diszpécser sofőr (staff_users) – meglévőt összekapcsolunk, újat a szinkron alakjában hozunk létre.
    // A sofőr típusa (állandós / beugrós) a meghívóból jön – az admin ott választotta ki.
    const driverType = invite.driverType === "substitute" ? "substitute" : "permanent";
    // Tiszta lap: az appban csak a mai naptól induló fuvarok látszanak (lib/trip-visibility.ts).
    const link = { name, phone, driverType, driverAppTripsFrom: budapestToday(), driverAppTripsFromAt: now, source: ATTENDANCE_SOURCE, attendanceUserId: attendanceId, attendanceSyncedAt: now, invitedAt: now, updatedAt: now };
    const fresh = {
      email,
      normalizedEmail: email,
      role: "driver",
      driverStatus: "active",
      assignedVehicle: "",
      note: "",
      isActivated: false,
      requireTwoFactor: false,
      createdAt: now,
    };
    // A diszpécser szinkronja közben már létrehozhatta a sort (cím vagy Jelenléti ív azonosító alapján).
    const staffFilter = { role: "driver", $or: [{ normalizedEmail: email }, { attendanceUserId: attendanceId }] };
    let staff = await staffCol.findOneAndUpdate(staffFilter, { $set: link }, { returnDocument: "after" });
    if (!staff) {
      try {
        const res = await staffCol.insertOne({ ...fresh, ...link });
        staff = await staffCol.findOne({ _id: res.insertedId });
      } catch {
        staff = await staffCol.findOneAndUpdate(staffFilter, { $set: link }, { returnDocument: "after" });
      }
    }
    if (!staff) throw new Error("A sofőr fiók létrehozása nem sikerült (staff_users).");
    const staffId = staff._id.toString();

    // 3. A meghívó lezárása – a link többé nem használható.
    await invites.updateOne(
      { _id: invite._id },
      {
        $set: { status: "accepted", acceptedAt: Date.now(), acceptedName: name, staffUserId: staffId, attendanceUserId: attendanceId, updatedAt: Date.now() },
        // A lenyomat megmarad: a már felhasznált linkre így "már regisztráltál" a válasz.
        $unset: { lockedUntil: "" },
      }
    );

    // Megvárjuk (a szerver a válasz után leállhat), de a hibája nem buktatja el a regisztrációt.
    const attendanceLocked = driverType === "substitute";
    await sendWelcomeEmail(db, { email, name, attendanceLocked }).catch((err) => console.error("Meghívó – üdvözlő levél hiba:", err));

    const blocked = staff.driverAppDisabled === true || (typeof staff.status === "string" && staff.status !== "active");
    const deviceLocked = staff.driverAppDeviceLock === true;
    return {
      ok: true,
      staff: { id: staffId, email, name, role: "driver" },
      canLoginNow: !blocked && !deviceLocked,
      attendanceLocked,
    };
  } catch (err) {
    console.error("Meghívó elfogadás hiba:", err);
    await unlock();
    return { ok: false, status: 500, error: "A regisztráció most nem sikerült. Próbáld újra; ha ismét hibát kapsz, hívd a technikai segítséget." };
  }
}

/* ------------------------------------------------------------------ */
/*  Üdvözlő levél: hol és mivel lehet belépni                           */
/* ------------------------------------------------------------------ */

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const NAVY = "#0B1A2A";
const GOLD = "#C9A962";

function appUrl(): string {
  return (process.env.DRIVER_APP_URL || "https://pannontransfersoforok.vercel.app").replace(/\/$/, "");
}

export function buildWelcomeEmail(params: { name: string; email: string; attendanceLocked?: boolean }): { subject: string; html: string } {
  const both = !params.attendanceLocked;
  const place = (title: string, what: string, url: string, cta: string) =>
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:14px;"><tr><td style="border:1px solid #E2E8F0;border-radius:12px;padding:18px 18px 18px 18px;">
<div style="font-family:${FONT};font-size:16px;line-height:22px;font-weight:800;color:#0F172A;">${title}</div>
<div style="font-family:${FONT};font-size:13.5px;line-height:20px;color:#475569;padding-top:3px;">${what}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:12px;"><tr><td align="center" bgcolor="${NAVY}" style="background-color:${NAVY};border-radius:10px;">
<a href="${url}" style="display:inline-block;padding:11px 22px;font-family:${FONT};font-size:14px;line-height:18px;font-weight:700;color:#FFFFFF;text-decoration:none;">${cta}</a>
</td></tr></table>
<div style="font-family:${FONT};font-size:12px;line-height:18px;color:#94A3B8;padding-top:8px;">${url.replace(/^https:\/\//, "")}</div>
</td></tr></table>`;

  const html = `<!DOCTYPE html><html lang="hu"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#EEF2F7;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" bgcolor="#EEF2F7" style="background-color:#EEF2F7;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:600px;">
<tr><td bgcolor="${NAVY}" style="background-color:${NAVY};border-radius:16px 16px 0 0;padding:30px 32px 28px 32px;">
<div style="font-family:${FONT};font-size:11px;line-height:16px;font-weight:700;letter-spacing:3.5px;text-transform:uppercase;color:${GOLD};">Pannon Transfer</div>
<div style="font-family:${FONT};font-size:25px;line-height:32px;font-weight:800;color:#FFFFFF;padding-top:10px;">Sikeres regisztráció</div>
<div style="font-family:${FONT};font-size:14px;line-height:21px;color:#CBD5E1;padding-top:6px;">${both ? "A fiókod elkészült – a Sofőr app és a Jelenléti ív is használható." : "A fiókod elkészült – a Sofőr app mostantól használható."}</div>
</td></tr>
<tr><td bgcolor="#FFFFFF" style="background-color:#FFFFFF;border:1px solid #E2E8F0;border-top:0;border-radius:0 0 16px 16px;padding:30px 32px 30px 32px;">
<div style="font-family:${FONT};font-size:17px;line-height:25px;font-weight:700;color:#0F172A;">Kedves ${esc(params.name)}!</div>
<div style="font-family:${FONT};font-size:14.5px;line-height:23px;color:#334155;padding-top:10px;">Köszönjük a regisztrációt. ${both ? "Mindkét helyen <strong>ugyanazzal az e-mail címmel és jelszóval</strong> lépsz be" : "A Sofőr appba <strong>az alábbi e-mail címmel és a megadott jelszavaddal</strong> lépsz be"} – érdemes ezt a levelet megtartani.</div>

<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:18px;"><tr><td bgcolor="#F8FAFC" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;padding:14px 16px;">
<div style="font-family:${FONT};font-size:10px;line-height:14px;font-weight:700;letter-spacing:1.6px;text-transform:uppercase;color:#94A3B8;">Belépési e-mail cím</div>
<div style="font-family:${FONT};font-size:15px;line-height:22px;font-weight:700;color:#0F172A;padding-top:3px;">${esc(params.email)}</div>
<div style="font-family:${FONT};font-size:12.5px;line-height:19px;color:#64748B;padding-top:6px;">Pontosan így, kisbetűkkel írd be. A jelszó az, amit a regisztrációnál megadtál – biztonsági okból nem küldjük el.</div>
</td></tr></table>

${place("Sofőr applikáció", "A neked kiosztott fuvarok: visszaigazolás, indítás, lezárás, menetlevél.", appUrl(), "Sofőr app megnyitása")}
${both ? place("Jelenléti ív", "A napi munkaidőd rögzítése – a sofőr belépési oldalon.", ATTENDANCE_DRIVER_URL, "Jelenléti ív megnyitása") : ""}

<div style="font-family:${FONT};font-size:12.5px;line-height:19px;color:#64748B;padding-top:18px;">Tipp: telefonon a böngésző menüjében a „Hozzáadás a kezdőképernyőhöz” ponttal ikonként is kiteheted${both ? " mindkettőt" : " az appot"}.</div>

<div style="height:26px;line-height:26px;font-size:26px;">&nbsp;</div>
${contactBlockHtml({ lang: "hu", accent: NAVY, topBorder: true, font: FONT })}
</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  return { subject: both ? "Sikeres regisztráció – Pannon Transfer Sofőr app és Jelenléti ív" : "Sikeres regisztráció – Pannon Transfer Sofőr app", html };
}

async function sendWelcomeEmail(db: Db, params: { email: string; name: string; attendanceLocked: boolean }): Promise<void> {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) return;
  const mail = buildWelcomeEmail(params);
  const from = `"Pannon Transfer" <${process.env.EMAIL_USER}>`;
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.office365.com",
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
  const base = { app: "soforok", to: params.email, from, subject: mail.subject, kind: "driver-app-welcome", html: mail.html };
  try {
    const info = await transporter.sendMail({ from, to: params.email, subject: mail.subject, html: mail.html });
    logEmail(db, { ...base, status: "sent", messageId: info.messageId });
  } catch (error) {
    logEmail(db, { ...base, status: "failed", error: error instanceof Error ? error.message : String(error) });
    throw error;
  }
}
