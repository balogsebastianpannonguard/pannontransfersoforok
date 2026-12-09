import { createHash, randomBytes, timingSafeEqual } from "crypto";

/**
 * Készülékhez kötés (Sofőr app).
 *
 * Ha egy sofőrnél a Diszpécser Központban (Sofőr applikáció oldal, csak admin) be van
 * kapcsolva a készülékzár (staff_users.driverAppDeviceLock === true), a fiók csak olyan
 * készülékről használható, amelyet előtte egy egyszer használatos párosító kóddal
 * regisztráltak. A párosításkor a készülék böngészője egy titkos, JavaScriptből nem
 * olvasható sütit kap (DEVICE_COOKIE); az adatbázisban csak a lenyomata (hash) tárolódik:
 * staff_users.driverAppDevices = [{ id, tokenHash, model, userAgent, pairedAt, lastSeenAt }].
 *
 * Böngészőből a készülék sorozatszáma / IMEI-je nem olvasható ki, ezért ez a megbízható mód.
 * Ha a tableten törlik a böngésző adatait, újra kell párosítani.
 */
export const DEVICE_COOKIE = "driver_device_key";

export const DEVICE_LOCK_MESSAGE =
  "Ezzel a fiókkal csak a kijelölt készülékről lehet belépni. Kérjük, keresd az informatikust: Balog Sebastian Máté, +36 30 665 4135.";

/** A böngészők legfeljebb ~400 napig tartanak meg sütit; minden használatkor megújítjuk. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

export function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function deviceCookieOptions() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  };
}

/** Süti formátum: "<készülék azonosító>.<titok>". */
export function parseDeviceCookie(value: string | undefined | null): { id: string; secret: string } | null {
  if (!value) return null;
  const m = /^([a-f0-9]{16})\.([a-f0-9]{64})$/.exec(value);
  return m ? { id: m[1], secret: m[2] } : null;
}

export function newDeviceCredentials(): { id: string; secret: string; cookie: string } {
  const id = randomBytes(8).toString("hex");
  const secret = randomBytes(32).toString("hex");
  return { id, secret, cookie: `${id}.${secret}` };
}

function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
  } catch {
    return false;
  }
}

export function isDeviceLockOn(user: Record<string, unknown> | null | undefined): boolean {
  return user?.driverAppDeviceLock === true;
}

/** A sütihez tartozó regisztrált készülék azonosítója, vagy null. */
export function matchingDeviceId(
  user: Record<string, unknown> | null | undefined,
  cookieValue: string | undefined | null
): string | null {
  const parsed = parseDeviceCookie(cookieValue);
  if (!parsed) return null;
  const devices = Array.isArray(user?.driverAppDevices) ? (user.driverAppDevices as Record<string, unknown>[]) : [];
  const hash = sha256(parsed.secret);
  const found = devices.find(
    (d) => d && d.id === parsed.id && typeof d.tokenHash === "string" && safeEqualHex(d.tokenHash, hash)
  );
  return found ? parsed.id : null;
}

/** Engedélyezett-e erről a készülékről a fiók: zár nélkül mindig, zárral csak párosított készülékről. */
export function isDeviceAllowed(
  user: Record<string, unknown> | null | undefined,
  cookieValue: string | undefined | null
): boolean {
  if (!isDeviceLockOn(user)) return true;
  return matchingDeviceId(user, cookieValue) !== null;
}

export function normalizePairingCode(input: unknown): string {
  return typeof input === "string" ? input.replace(/\D/g, "") : "";
}
