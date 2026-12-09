import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { driverAppBlockMessage, getDriverAppBlock } from "@/lib/driver-app-access";
import { DEVICE_COOKIE, deviceCookieOptions, parseDeviceCookie } from "@/lib/device-lock";
import { logDriverActivity } from "@/lib/activity-log";

export async function GET() {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get("driver_auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Nincs bejelentkezve" }, { status: 401 });
    }

    const secret = new TextEncoder().encode(process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025");
    const { payload } = await jwtVerify(token, secret);

    // Kikapcsolt hozzáférés: a meglévő munkamenet is megszűnik.
    const block = typeof payload.id === "string" ? await getDriverAppBlock(payload.id) : null;
    if (block && typeof payload.id === "string") {
      await logDriverActivity({
        driverId: payload.id,
        driverEmail: typeof payload.email === "string" ? payload.email : "",
        driverName: typeof payload.name === "string" ? payload.name : "",
        category: "auth",
        action: "session.revoked",
        label:
          block === "device"
            ? "Kiléptetve – a fiók készülékhez lett kötve, és ez nem a kijelölt készülék"
            : "Kiléptetve – a Sofőr app hozzáférése ki lett kapcsolva",
        source: "server",
      });
      const res = NextResponse.json({ error: driverAppBlockMessage(block) }, { status: 401 });
      res.cookies.delete("driver_auth_token");
      return res;
    }

    const res = NextResponse.json({ user: payload });
    // A párosított készülék sütijét megújítjuk, hogy a napi használat mellett soha ne járjon le.
    const deviceCookie = cookieStore.get(DEVICE_COOKIE)?.value;
    if (deviceCookie && parseDeviceCookie(deviceCookie)) {
      res.cookies.set(DEVICE_COOKIE, deviceCookie, deviceCookieOptions());
    }
    return res;
  } catch (error) {
    return NextResponse.json({ error: "Érvénytelen munkamenet" }, { status: 401 });
  }
}
