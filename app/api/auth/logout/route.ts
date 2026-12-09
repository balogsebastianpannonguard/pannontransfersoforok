import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { logDriverActivity, userAgentOf } from "@/lib/activity-log";

/**
 * Kijelentkezés. A munkamenet-süti httpOnly, ezért a böngészőből (document.cookie) nem törölhető:
 * csak a szerver tudja megszüntetni. Itt naplózzuk is a kijelentkezést.
 */
export async function POST(request: NextRequest) {
  try {
    const token = (await cookies()).get("driver_auth_token")?.value;
    if (token) {
      const secret = new TextEncoder().encode(
        process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025"
      );
      const { payload } = await jwtVerify(token, secret);
      await logDriverActivity({
        driverId: typeof payload.id === "string" ? payload.id : "",
        driverEmail: typeof payload.email === "string" ? payload.email : "",
        driverName: typeof payload.name === "string" ? payload.name : "",
        category: "auth",
        action: "logout",
        label: "Kijelentkezett a Sofőr appból",
        source: "server",
        userAgent: userAgentOf(request),
      });
    }
  } catch {
    // Érvénytelen süti: akkor is töröljük.
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.delete("driver_auth_token");
  return res;
}
