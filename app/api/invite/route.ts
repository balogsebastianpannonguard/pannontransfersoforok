import { NextResponse } from "next/server";
import { SignJWT } from "jose";
import { acceptInvite, getInviteInfo, INVITE_STATE_MESSAGE } from "@/lib/driver-invite";
import { logDriverActivity, userAgentOf } from "@/lib/activity-log";

export const dynamic = "force-dynamic";

/** A meghívó ellenőrzése a regisztrációs oldal megnyitásakor: /api/invite?token=... */
export async function GET(req: Request) {
  try {
    const token = new URL(req.url).searchParams.get("token") || "";
    const info = await getInviteInfo(token);
    if (info.state !== "valid") {
      return NextResponse.json({ valid: false, state: info.state, message: INVITE_STATE_MESSAGE[info.state] });
    }
    return NextResponse.json({ valid: true, email: info.email, name: info.name, phone: info.phone, substitute: info.substitute });
  } catch (error) {
    console.error("Meghívó ellenőrzés hiba:", error);
    return NextResponse.json({ valid: false, state: "error", message: "A meghívót most nem sikerült ellenőrizni. Próbáld újra." }, { status: 500 });
  }
}

/** Regisztráció a meghívóval; siker esetén a sofőr azonnal be is lép a Sofőr appba. */
export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const result = await acceptInvite({
      token: str(body.token),
      name: str(body.name),
      phone: str(body.phone),
      password: str(body.password),
      confirmPassword: str(body.confirmPassword),
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

    const { staff, canLoginNow, attendanceLocked } = result;
    await logDriverActivity({
      driverId: staff.id,
      driverEmail: staff.email,
      driverName: staff.name,
      category: "auth",
      action: "invite.accepted",
      label: attendanceLocked
        ? "Regisztrált a meghívóval beugrós sofőrként – a Jelenléti ív rész zárolva"
        : "Regisztrált a meghívóval – Sofőr app és Jelenléti ív fiók elkészült",
      detail: canLoginNow ? "A regisztráció után azonnal belépett" : "Belépés nélkül (a fiók ki van kapcsolva vagy készülékhez kötött)",
      source: "server",
      userAgent: userAgentOf(req),
    });

    const response = NextResponse.json({ success: true, loggedIn: canLoginNow, attendanceLocked, email: staff.email, name: staff.name });
    if (canLoginNow) {
      // Ugyanaz a munkamenet, mint a jelszavas belépésnél (app/api/auth/login/route.ts).
      const secret = new TextEncoder().encode(process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025");
      const jwt = await new SignJWT({ ...staff })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuedAt()
        .setExpirationTime("30d")
        .sign(secret);
      response.cookies.set("driver_auth_token", jwt, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "lax",
        path: "/",
        maxAge: 30 * 24 * 60 * 60,
      });
    }
    return response;
  } catch (error) {
    console.error("Meghívó regisztráció hiba:", error);
    return NextResponse.json({ error: "Belső szerverhiba történt. Próbáld újra." }, { status: 500 });
  }
}
