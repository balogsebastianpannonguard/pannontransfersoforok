import { connectToDatabase } from "./mongodb";

/**
 * Sofőr app tevékenységnapló (driver_app_logs).
 *
 * Minden, amit egy sofőr a Sofőr appban csinál, ide kerül: belépés (sikeres/sikertelen),
 * fuvar visszaigazolása/indítása/lezárása, menetlevél mentése, fülváltás, kattintások,
 * az app megnyitása/háttérbe tétele. A Diszpécser Központ "Sofőr applikáció → Logok"
 * oldala (csak admin) jeleníti meg sofőrönként. Jelszót vagy begépelt szöveget nem naplózunk.
 */
export const ACTIVITY_COLLECTION = "driver_app_logs";

export type ActivityCategory =
  | "auth"
  | "trip"
  | "waybill"
  | "navigation"
  | "click"
  | "alarm"
  | "session";

export interface ActivityEntry {
  driverId?: string;
  driverEmail?: string;
  driverName?: string;
  category: ActivityCategory;
  /** Gépi azonosító, pl. "login.success", "trip.acknowledged", "ui.click". */
  action: string;
  /** Ember által olvasható, magyar leírás. */
  label: string;
  detail?: string;
  source: "server" | "client";
  at?: number;
  userAgent?: string;
}

let indexesReady: Promise<void> | null = null;

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Naplóbejegyzés(ek) mentése. Soha nem dob hibát – a naplózás nem akaszthatja meg az appot. */
export async function logDriverActivity(entries: ActivityEntry | ActivityEntry[]): Promise<void> {
  try {
    const list = (Array.isArray(entries) ? entries : [entries]).filter(Boolean);
    if (list.length === 0) return;
    const { db } = await connectToDatabase();
    const col = db.collection(ACTIVITY_COLLECTION);
    if (!indexesReady) {
      indexesReady = Promise.all([
        col.createIndex({ driverId: 1, at: -1 }),
        col.createIndex({ driverEmail: 1, at: -1 }),
        col.createIndex({ at: -1 }),
      ])
        .then(() => undefined)
        .catch(() => undefined);
    }
    const now = Date.now();
    await col.insertMany(
      list.map((e) => ({
        driverId: clip(e.driverId, 64),
        driverEmail: clip(e.driverEmail, 200).toLowerCase(),
        driverName: clip(e.driverName, 120),
        category: e.category,
        action: clip(e.action, 80),
        label: clip(e.label, 300),
        detail: clip(e.detail, 500),
        source: e.source,
        at: typeof e.at === "number" && Number.isFinite(e.at) ? e.at : now,
        receivedAt: now,
        userAgent: clip(e.userAgent, 300),
      }))
    );
  } catch (err) {
    console.error("Sofőr app napló hiba:", err);
  }
}

export function userAgentOf(req: { headers: { get(name: string): string | null } }): string {
  return req.headers.get("user-agent") || "";
}
