import { ObjectId } from "mongodb";
import { connectToDatabase } from "./mongodb";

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

/** Munkamenet (JWT) azonosító alapján: ki van-e kapcsolva a hozzáférés. Hiba esetén tiltunk. */
export async function isDriverAppAccessDisabled(staffId: string): Promise<boolean> {
  // A nem adatbázisból jövő fiókok (env admin / teszt) nem kapcsolhatók ki innen.
  if (!ObjectId.isValid(staffId)) return false;
  try {
    const { db } = await connectToDatabase();
    const user = await db
      .collection("staff_users")
      .findOne({ _id: new ObjectId(staffId) }, { projection: { driverAppDisabled: 1 } });
    // Törölt fiók munkamenete sem használható tovább.
    if (!user) return true;
    return isDisabledStaffDoc(user);
  } catch (err) {
    console.error("Sofőr app hozzáférés-ellenőrzés hiba:", err);
    return true;
  }
}
