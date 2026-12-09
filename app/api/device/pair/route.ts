import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { connectToDatabase } from "@/lib/mongodb";
import { logDriverActivity, userAgentOf } from "@/lib/activity-log";
import {
  DEVICE_COOKIE,
  deviceCookieOptions,
  newDeviceCredentials,
  normalizePairingCode,
  parseDeviceCookie,
  sha256,
} from "@/lib/device-lock";

/** Próbálkozások korlátozása IP-nként (kódtalálgatás ellen) – példányonként, memóriában. */
const attempts = new Map<string, { count: number; resetAt: number }>();
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 10 * 60 * 1000;

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/**
 * Készülék párosítása egy sofőr fiókjához a Diszpécser Központban (admin) kért,
 * egyszer használatos, 15 percig érvényes kóddal. Siker esetén a készülék böngészője
 * megkapja a titkos sütit, és a fiókon bekapcsol a készülékzár.
 */
export async function POST(request: NextRequest) {
  try {
    const ip = (request.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "ismeretlen";
    const now = Date.now();
    const entry = attempts.get(ip);
    if (entry && entry.resetAt > now && entry.count >= MAX_ATTEMPTS) {
      return NextResponse.json(
        { error: "Túl sok próbálkozás. Várj 10 percet, majd kérj új kódot." },
        { status: 429 }
      );
    }
    if (!entry || entry.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    else entry.count += 1;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const code = normalizePairingCode(body.code);
    if (code.length !== 8) {
      return NextResponse.json({ error: "A párosító kód 8 számjegyből áll." }, { status: 400 });
    }

    // Ha a készüléken már van kulcs (pl. másik sofőrhöz is párosítva volt), azt használjuk tovább.
    const existing = parseDeviceCookie((await cookies()).get(DEVICE_COOKIE)?.value);
    const creds = existing
      ? { id: existing.id, secret: existing.secret, cookie: `${existing.id}.${existing.secret}` }
      : newDeviceCredentials();

    const userAgent = userAgentOf(request);
    const device = {
      id: creds.id,
      tokenHash: sha256(creds.secret),
      model: clip(body.model, 80),
      platform: clip(body.platform, 60),
      screen: clip(body.screen, 20),
      userAgent: userAgent.slice(0, 300),
      pairedAt: now,
      lastSeenAt: now,
    };

    const { db } = await connectToDatabase();
    const codeHash = sha256(code);
    // Egy lépésben: a kód csak egyszer használható fel.
    const user = await db.collection("staff_users").findOneAndUpdate(
      { "driverAppPairing.codeHash": codeHash, "driverAppPairing.expiresAt": { $gt: now } },
      [
        {
          $set: {
            driverAppDeviceLock: true,
            driverAppDevices: {
              $concatArrays: [
                {
                  $filter: {
                    input: { $ifNull: ["$driverAppDevices", []] },
                    cond: { $ne: ["$$this.id", device.id] },
                  },
                },
                // $literal: a készülékről érkező szövegek soha ne értelmeződjenek mezőhivatkozásként.
                [{ $mergeObjects: [{ $literal: device }, { pairedBy: "$driverAppPairing.createdBy" }] }],
              ],
            },
            updatedAt: now,
          },
        },
        { $unset: "driverAppPairing" },
      ],
      { returnDocument: "after", projection: { name: 1, email: 1 } }
    );

    if (!user) {
      await logDriverActivity({
        category: "device",
        action: "device.pair_failed",
        label: "Sikertelen készülékpárosítási kísérlet – érvénytelen vagy lejárt kód",
        detail: [device.model, device.platform, device.screen].filter(Boolean).join(" · "),
        source: "server",
        userAgent,
      });
      return NextResponse.json(
        { error: "Érvénytelen vagy lejárt kód. Kérj újat a Diszpécser Központban." },
        { status: 404 }
      );
    }
    attempts.delete(ip);

    await logDriverActivity({
      driverId: user._id.toString(),
      driverEmail: String(user.email || ""),
      driverName: String(user.name || ""),
      category: "device",
      action: "device.paired",
      label: "Készülék párosítva a fiókhoz – mostantól csak erről a készülékről lehet belépni",
      deviceKeyId: creds.id,
      detail: [device.model, device.platform, device.screen].filter(Boolean).join(" · "),
      source: "server",
      userAgent,
    });

    const res = NextResponse.json({ ok: true, name: String(user.name || "") });
    res.cookies.set(DEVICE_COOKIE, creds.cookie, deviceCookieOptions());
    return res;
  } catch (err) {
    console.error("Készülék párosítás hiba:", err);
    return NextResponse.json({ error: "A párosítás nem sikerült. Próbáld újra." }, { status: 500 });
  }
}
