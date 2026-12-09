import { NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/mongodb";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { verifyJelenletiPassword } from "@/lib/jelenleti-auth";
import { DRIVER_APP_DISABLED_MESSAGE, isDisabledStaffDoc, recordDeviceDenied, recordDeviceUse } from "@/lib/driver-app-access";
import { logDriverActivity, userAgentOf } from "@/lib/activity-log";
import { cookies } from "next/headers";
import {
  DEVICE_COOKIE,
  DEVICE_LOCK_MESSAGE,
  deviceCookieOptions,
  isDeviceAllowed,
  isDeviceLockOn,
  matchingDeviceId,
} from "@/lib/device-lock";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { email, password } = body;

    if (!email || !password) {
      return NextResponse.json({ error: "E-mail és jelszó kötelező!" }, { status: 400 });
    }

    // 1. Check for global superadmin (from env)
    if (email === process.env.ADMIN_EMAIL && password === process.env.ADMIN_PASSWORD) {
      return await createSession({
        id: "superadmin",
        email: process.env.ADMIN_EMAIL || "admin",
        name: "Pannon Transfer Vezérigazgató",
        role: "admin",
      });
    }

    // 2. Check for general dispatcher override (from env)
    if (email === process.env.DISPATCHER_EMAIL && password === process.env.DISPATCHER_PASSWORD) {
      return await createSession({
        id: "env-dispatcher",
        email: process.env.DISPATCHER_EMAIL || "dispatcher",
        name: process.env.DISPATCHER_NAME || "Diszpécser",
        role: "dispatcher",
      });
    }

    // 3. Check MongoDB `staff_users` collection for drivers
    const { db } = await connectToDatabase();
    const user = await db.collection("staff_users").findOne({ email: email.toLowerCase() });

    const ua = userAgentOf(req);
    if (!user) {
      await logDriverActivity({
        driverEmail: String(email),
        category: "auth",
        action: "login.unknown_email",
        label: "Sikertelen belépési kísérlet – ismeretlen e-mail cím",
        detail: String(email),
        source: "server",
        userAgent: ua,
      });
      return NextResponse.json({ error: "Helytelen e-mail cím vagy jelszó!" }, { status: 401 });
    }
    const who = { driverId: user._id.toString(), driverEmail: String(user.email || email), driverName: String(user.name || "") };

    // Sofőr appba csak sofőr és admin tudjon belépni (opcionális, de jó)
    if (user.role !== "driver" && user.role !== "admin") {
      await logDriverActivity({ ...who, category: "auth", action: "login.role_denied", label: "Belépési kísérlet elutasítva – nem sofőr vagy admin fiók", source: "server", userAgent: ua });
      return NextResponse.json({ error: "Nincs jogosultsága a Sofőr Modulhoz!" }, { status: 403 });
    }

    // Admin által kikapcsolt Sofőr app hozzáférés: semmilyen jelszóval nem léphet be.
    if (isDisabledStaffDoc(user)) {
      await logDriverActivity({ ...who, category: "auth", action: "login.disabled", label: "Belépési kísérlet elutasítva – a Sofőr app hozzáférés ki van kapcsolva", source: "server", userAgent: ua });
      return NextResponse.json({ error: DRIVER_APP_DISABLED_MESSAGE }, { status: 403 });
    }

    const activeHere = user.status === "active" || !!user.isActivated;
    // Kifejezetten felfüggesztett / inaktív státusz: semmilyen jelszóval nem léphet be.
    const explicitlyBlocked = typeof user.status === "string" && user.status !== "active";

    // 3a. Saját (Sofőr app) jelszó
    const hashToCompare = user.passwordHash || user.hashedPassword;
    let isValidPassword = false;
    let viaAttendance = false;
    if (hashToCompare && activeHere) {
      isValidPassword = await bcrypt.compare(password, hashToCompare);
    }

    // 3b. Jelenléti ív jelszó: aki ott be tud lépni, itt is beléphet
    //     (akkor is, ha a Sofőr appban még nem állított be jelszót / nem aktivált).
    if (!isValidPassword && !explicitlyBlocked) {
      isValidPassword = await verifyJelenletiPassword(email, password);
      viaAttendance = isValidPassword;
    }

    if (!isValidPassword) {
      // Csak a ténylegesen letiltott fiók kapjon "nem aktív" üzenetet; a még nem aktivált,
      // de a Jelenléti ív jelszavával belépni jogosult sofőr rossz jelszónál a szokásos hibát kapja.
      await logDriverActivity({
        ...who,
        category: "auth",
        action: explicitlyBlocked ? "login.blocked" : "login.wrong_password",
        label: explicitlyBlocked
          ? "Belépési kísérlet elutasítva – a fiók nem aktív vagy felfüggesztett"
          : "Sikertelen belépés – hibás jelszó",
        source: "server",
        userAgent: ua,
      });
      if (explicitlyBlocked) {
        return NextResponse.json({ error: "A fiók nem aktív vagy felfüggesztett!" }, { status: 403 });
      }
      return NextResponse.json({ error: "Helytelen e-mail cím vagy jelszó!" }, { status: 401 });
    }

    // Készülékzár: jó jelszóval is csak a párosított készülékről lehet belépni.
    const deviceCookie = (await cookies()).get(DEVICE_COOKIE)?.value;
    if (!isDeviceAllowed(user, deviceCookie)) {
      await logDriverActivity({
        ...who,
        category: "device",
        action: "login.device_denied",
        label: "Belépési kísérlet elutasítva – NEM a kijelölt készülékről próbálkozott (jó jelszóval)",
        detail: deviceCookie ? "A készüléken volt készülékkulcs, de nem ehhez a fiókhoz tartozik" : "A készüléken nincs készülékkulcs (süti)",
        source: "server",
        userAgent: ua,
      });
      await recordDeviceDenied(user._id.toString());
      return NextResponse.json({ error: DEVICE_LOCK_MESSAGE }, { status: 403 });
    }
    const lockedDeviceId = isDeviceLockOn(user) ? matchingDeviceId(user, deviceCookie) : null;

    await logDriverActivity({
      ...who,
      category: "auth",
      action: "login.success",
      label: viaAttendance ? "Belépett a Sofőr appba (Jelenléti ív jelszóval)" : "Belépett a Sofőr appba (saját jelszóval)",
      detail: lockedDeviceId ? "A párosított készülékről – készülékkulcs (süti) ellenőrizve" : undefined,
      source: "server",
      userAgent: ua,
    });

    // Update last login
    await db.collection("staff_users").updateOne(
      { _id: user._id },
      { $set: { lastLoginAt: new Date() } }
    );

    if (lockedDeviceId) await recordDeviceUse(user._id.toString(), lockedDeviceId, true);

    const sessionResponse = await createSession({
      id: user._id.toString(),
      email: user.email,
      name: user.name,
      role: user.role,
    });
    // A készülék sütijét minden belépéskor megújítjuk, hogy ne járjon le.
    if (lockedDeviceId && deviceCookie) {
      sessionResponse.cookies.set(DEVICE_COOKIE, deviceCookie, deviceCookieOptions());
    }
    return sessionResponse;
  } catch (error: any) {
    console.error("Login hiba:", error);
    return NextResponse.json({ error: "Belső szerverhiba történt." }, { status: 500 });
  }
}

async function createSession(payload: { id: string; email: string; name: string; role: string }) {
  const secret = new TextEncoder().encode(process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025");
  const token = await new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("30d")
    .sign(secret);

  const response = NextResponse.json({
    success: true,
    user: payload,
  });

  response.cookies.set("driver_auth_token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60, // 30 nap
  });

  return response;
}