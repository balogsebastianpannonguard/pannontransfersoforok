import { ObjectId } from "mongodb";
import { cookies } from "next/headers";
import { connectToDatabase } from "./mongodb";
import { DEVICE_COOKIE, DEVICE_LOCK_MESSAGE, isDeviceAllowed } from "./device-lock";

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

/**
 * Munkamenet (JWT) azonosító alapján: használhatja-e a fiók a Sofőr appot ERRŐL a készülékről.
 * null = igen. Hiba esetén tiltunk. A készüléket a kérés sütijéből olvassa (lib/device-lock.ts).
 */
export async function getDriverAppBlock(staffId: string): Promise<DriverAppBlock | null> {
  // A nem adatbázisból jövő fiókok (env admin) nem kapcsolhatók ki innen.
  if (!ObjectId.isValid(staffId)) return null;
  try {
    const { db } = await connectToDatabase();
    const user = await db
      .collection("staff_users")
      .findOne(
        { _id: new ObjectId(staffId) },
        { projection: { driverAppDisabled: 1, driverAppDeviceLock: 1, driverAppDevices: 1 } }
      );
    // Törölt fiók munkamenete sem használható tovább.
    if (!user) return "disabled";
    if (isDisabledStaffDoc(user)) return "disabled";
    const deviceCookie = (await cookies()).get(DEVICE_COOKIE)?.value;
    if (!isDeviceAllowed(user, deviceCookie)) return "device";
    return null;
  } catch (err) {
    console.error("Sofőr app hozzáférés-ellenőrzés hiba:", err);
    return "disabled";
  }
}

/** Igaz, ha a fiók (erről a készülékről) nem használhatja a Sofőr appot. */
export async function isDriverAppAccessDisabled(staffId: string): Promise<boolean> {
  return (await getDriverAppBlock(staffId)) !== null;
}
