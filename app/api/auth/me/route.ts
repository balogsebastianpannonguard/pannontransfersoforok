import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import { cookies } from "next/headers";
import { DRIVER_APP_DISABLED_MESSAGE, isDriverAppAccessDisabled } from "@/lib/driver-app-access";

export async function GET() {
  try {
    const token = (await cookies()).get("driver_auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Nincs bejelentkezve" }, { status: 401 });
    }

    const secret = new TextEncoder().encode(process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025");
    const { payload } = await jwtVerify(token, secret);

    // Kikapcsolt hozzáférés: a meglévő munkamenet is megszűnik.
    if (typeof payload.id === "string" && (await isDriverAppAccessDisabled(payload.id))) {
      const res = NextResponse.json({ error: DRIVER_APP_DISABLED_MESSAGE }, { status: 401 });
      res.cookies.delete("driver_auth_token");
      return res;
    }

    return NextResponse.json({ user: payload });
  } catch (error) {
    return NextResponse.json({ error: "Érvénytelen munkamenet" }, { status: 401 });
  }
}
