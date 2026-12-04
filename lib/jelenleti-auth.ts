import { MongoClient } from "mongodb";
import bcrypt from "bcryptjs";

// A Jelenléti ív program felhasználói (külön Atlas cluster, `users` gyűjtemény).
// Aki ott be tud lépni, az a Sofőr appba is beléphet ugyanazzal a jelszóval,
// ha az e-mail címe szerepel a `staff_users` között.

let clientPromise: Promise<MongoClient> | null = null;

function getClient(): Promise<MongoClient> | null {
  const uri = process.env.JELENLETI_MONGODB_URI;
  if (!uri) return null;
  if (!clientPromise) {
    const g = global as typeof globalThis & { _jelenletiClientPromise?: Promise<MongoClient> };
    if (!g._jelenletiClientPromise) {
      g._jelenletiClientPromise = new MongoClient(uri, { serverSelectionTimeoutMS: 8000 }).connect();
      g._jelenletiClientPromise.catch(() => {
        g._jelenletiClientPromise = undefined;
        clientPromise = null;
      });
    }
    clientPromise = g._jelenletiClientPromise;
  }
  return clientPromise;
}

function escapeRegex(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** true, ha az e-mail + jelszó páros érvényes a Jelenléti ív programban. Hiba esetén false. */
export async function verifyJelenletiPassword(email: string, password: string): Promise<boolean> {
  try {
    const p = getClient();
    if (!p) return false;
    const client = await p;
    const db = client.db(process.env.JELENLETI_MONGODB_DB || "test");
    const user = await db
      .collection("users")
      .findOne(
        { email: { $regex: `^${escapeRegex(email.trim())}$`, $options: "i" } },
        { projection: { password: 1, isVerified: 1, isAdminApproved: 1 } }
      );
    if (!user || typeof user.password !== "string" || !user.password) return false;
    if (user.isAdminApproved === false) return false;
    return await bcrypt.compare(password, user.password);
  } catch (err) {
    console.error("Jelenléti ív jelszó-ellenőrzés hiba:", err);
    return false;
  }
}
