import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import { connectToDatabase } from "./mongodb";
import { DEVICE_COOKIE, DEVICE_LOCK_MESSAGE, isDeviceLockOn, matchingDeviceId } from "./device-lock";

/**
 * Sofőr app hozzáférés ki/bekapcsolása sofőrönként.
 *
 * A Diszpécser Központ "Sofőr applikáció" oldalán (csak admin) állítható:
 * staff_users.driverAppDisabled === true → a sofőr semmilyen módon nem használhatja
 * a Sofőr appot (saját jelszó, Jelenléti ív jelszó, egyedi belépési link, meglévő
 * munkamenet). Ez független a Jelenléti ívtől – oda ettől még be tud lépni.
 */
export const DRIVER_APP_DISABLED_MESSAGE =
  "A Sofőr app hozzáférésed ki van kapcsolva. Kérjük, keresd az informatikust: Balog Sebastian Máté, +36 30 665 4135.";

export function isDisabledStaffDoc(user: Record<string, unknown> | null | undefined): boolean {
  return user?.driverAppDisabled === true;
}

/** Miért nem használhatja a fiók a Sofőr appot: kikapcsolt hozzáférés vagy nem párosított készülék. */
export type DriverAppBlock = "disabled" | "device";

export function driverAppBlockMessage(block: DriverAppBlock): string {
  return block === "device" ? DEVICE_LOCK_MESSAGE : DRIVER_APP_DISABLED_MESSAGE;
}

export interface DriverAppAccess {
  /** null = használhatja. */
  block: DriverAppBlock | null;
  /** Be van-e kapcsolva a készülékzár a fiókon. */
  deviceLock: boolean;
  /** A kérést küldő párosított készülék azonosítója (csak bekapcsolt zárnál, ha egyezik). */
  deviceId: string | null;
}

/** Más készülékről jövő, elutasított kísérlet feljegyzése a fiókon (számláló + utolsó időpont). */
export async function recordDeviceDenied(staffId: string): Promise<void> {
  if (!ObjectId.isValid(staffId)) return;
  try {
    const { db } = await connectToDatabase();
    await db
      .collection("staff_users")
      .updateOne(
        { _id: new ObjectId(staffId) },
        { $inc: { driverAppDeviceDeniedCount: 1 }, $set: { driverAppDeviceDeniedLastAt: Date.now() } }
      );
  } catch (err) {
    console.error("Készülékzár számláló hiba:", err);
  }
}

/** A párosított készülék használatának feljegyzése (utolsó használat; belépésnél számláló is). */
export async function recordDeviceUse(staffId: string, deviceId: string, login: boolean): Promise<void> {
  if (!ObjectId.isValid(staffId)) return;
  try {
    const { db } = await connectToDatabase();
    const now = Date.now();
    await db.collection("staff_users").updateOne(
      { _id: new ObjectId(staffId), "driverAppDevices.id": deviceId },
      login
        ? { $set: { "driverAppDevices.$.lastSeenAt": now, "driverAppDevices.$.lastLoginAt": now }, $inc: { "driverAppDevices.$.loginCount": 1 } }
        : { $set: { "driverAppDevices.$.lastSeenAt": now }, $inc: { "driverAppDevices.$.openCount": 1 } }
    );
  } catch (err) {
    console.error("Készülékhasználat feljegyzés hiba:", err);
  }
}

/**
 * Munkamenet (JWT) azonosító alapján: használhatja-e a fiók a Sofőr appot ERRŐL a készülékről.
 * Hiba esetén tiltunk. A készüléket a kérés sütijéből olvassa (lib/device-lock.ts).
 */
export async function getDriverAppAccess(staffId: string): Promise<DriverAppAccess> {
  // A nem adatbázisból jövő fiókok (env admin) nem kapcsolhatók ki innen.
  if (!ObjectId.isValid(staffId)) return { block: null, deviceLock: false, deviceId: null };
  try {
    const { db } = await connectToDatabase();
    const user = await db
      .collection("staff_users")
      .findOne(
        { _id: new ObjectId(staffId) },
        { projection: { driverAppDisabled: 1, driverAppDeviceLock: 1, driverAppDevices: 1 } }
      );
    // Törölt fiók munkamenete sem használható tovább.
    if (!user) return { block: "disabled", deviceLock: false, deviceId: null };
    const deviceLock = isDeviceLockOn(user);
    if (isDisabledStaffDoc(user)) return { block: "disabled", deviceLock, deviceId: null };
    const deviceCookie = (await cookies()).get(DEVICE_COOKIE)?.value;
    const deviceId = deviceLock ? matchingDeviceId(user, deviceCookie) : null;
    if (deviceLock && !deviceId) return { block: "device", deviceLock, deviceId: null };
    return { block: null, deviceLock, deviceId };
  } catch (err) {
    console.error("Sofőr app hozzáférés-ellenőrzés hiba:", err);
    return { block: "disabled", deviceLock: false, deviceId: null };
  }
}

/** null = a fiók (erről a készülékről) használhatja a Sofőr appot. */
export async function getDriverAppBlock(staffId: string): Promise<DriverAppBlock | null> {
  return (await getDriverAppAccess(staffId)).block;
}

/** Igaz, ha a fiók (erről a készülékről) nem használhatja a Sofőr appot. */
export async function isDriverAppAccessDisabled(staffId: string): Promise<boolean> {
  return (await getDriverAppBlock(staffId)) !== null;
}
