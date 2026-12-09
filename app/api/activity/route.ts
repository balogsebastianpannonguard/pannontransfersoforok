import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { logDriverActivity, userAgentOf, type ActivityCategory } from "@/lib/activity-log";

const AUTH_SECRET = new TextEncoder().encode(
  process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025"
);

const CLIENT_CATEGORIES: ActivityCategory[] = ["navigation", "click", "alarm", "session", "waybill", "trip"];

/** A Sofőr app felületén történt események (kattintás, fülváltás stb.) naplózása. */
export async function POST(request: NextRequest) {
  try {
    const token = (await cookies()).get("driver_auth_token")?.value;
    if (!token) return NextResponse.json({ ok: false }, { status: 401 });
    const { payload } = await jwtVerify(token, AUTH_SECRET);
    const driverId = typeof payload.id === "string" ? payload.id : "";
    if (!driverId) return NextResponse.json({ ok: false }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as { events?: unknown };
    const events = Array.isArray(body.events) ? body.events.slice(0, 60) : [];
    const userAgent = userAgentOf(request);
    const now = Date.now();

    await logDriverActivity(
      events
        .filter((e): e is Record<string, unknown> => !!e && typeof e === "object")
        .map((e) => {
          const category = CLIENT_CATEGORIES.includes(e.category as ActivityCategory)
            ? (e.category as ActivityCategory)
            : "click";
          // Az ügyfél órája eltérhet: csak észszerű (legfeljebb 1 napos múltbeli) időbélyeget fogadunk el.
          const at = typeof e.at === "number" && e.at <= now + 60_000 && e.at > now - 86_400_000 ? e.at : now;
          return {
            driverId,
            driverEmail: typeof payload.email === "string" ? payload.email : "",
            driverName: typeof payload.name === "string" ? payload.name : "",
            category,
            action: typeof e.action === "string" ? e.action : "ui.click",
            label: typeof e.label === "string" ? e.label : "",
            detail: typeof e.detail === "string" ? e.detail : "",
            source: "client" as const,
            at,
            userAgent,
          };
        })
        .filter((e) => e.label.length > 0)
    );
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
