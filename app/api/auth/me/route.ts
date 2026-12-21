import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { driverAppBlockMessage, getDriverAppAccess, recordDeviceDenied, recordDeviceUse } from "@/lib/driver-app-access";
import { DEVICE_COOKIE, deviceCookieOptions, parseDeviceCookie } from "@/lib/device-lock";
import { logDriverActivity } from "@/lib/activity-log";
import { getDriverAppRestrictions } from "@/lib/driver-invite";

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
    const access = typeof payload.id === "string" ? await getDriverAppAccess(payload.id) : null;
    const block = access?.block ?? null;
    if (block && typeof payload.id === "string") {
      if (block === "device") await recordDeviceDenied(payload.id);
      await logDriverActivity({
        driverId: payload.id,
        driverEmail: typeof payload.email === "string" ? payload.email : "",
        driverName: typeof payload.name === "string" ? payload.name : "",
        category: block === "device" ? "device" : "auth",
        action: block === "device" ? "device.session_denied" : "session.revoked",
        label:
          block === "device"
            ? "Kiléptetve – bejelentkezett munkamenet NEM a kijelölt készülékről (a fiók készülékhez van kötve)"
            : "Kiléptetve – a Sofőr app hozzáférése ki lett kapcsolva",
        source: "server",
      });
      const res = NextResponse.json({ error: driverAppBlockMessage(block) }, { status: 401 });
      res.cookies.delete("driver_auth_token");
      return res;
    }

    // Készülékzár: minden megnyitáskor feljegyezzük, hogy a párosított készülék azonosította magát.
    if (access?.deviceId && typeof payload.id === "string") {
      await recordDeviceUse(payload.id, access.deviceId, false);
      await logDriverActivity({
        driverId: payload.id,
        driverEmail: typeof payload.email === "string" ? payload.email : "",
        driverName: typeof payload.name === "string" ? payload.name : "",
        category: "device",
        action: "device.verified",
        label: "Megnyitotta az appot a párosított készülékről – készülékkulcs (süti) ellenőrizve és megújítva",
        source: "server",
      });
    }

    // Beugrós sofőrként meghívott fióknál a Jelenléti ív rész zárolva van az appban.
    // Beugrós sofőrnél szabadságkérelem sincs.
    const restrictions =
      typeof payload.id === "string" ? await getDriverAppRestrictions(payload.id) : { attendanceLocked: false, leaveRequestsHidden: false };
    const res = NextResponse.json({ user: payload, ...restrictions });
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
