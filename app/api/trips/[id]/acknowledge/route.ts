import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { connectToDatabase } from "@/lib/mongodb";
import { DRIVER_APP_TRIP_FILTER } from "@/lib/trip-visibility";
import { DRIVER_APP_DISABLED_MESSAGE, isDriverAppAccessDisabled } from "@/lib/driver-app-access";
import { logDriverActivity } from "@/lib/activity-log";

const AUTH_SECRET = new TextEncoder().encode(
  process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025"
);

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const token = (await cookies()).get("driver_auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Nincs bejelentkezve" }, { status: 401 });
    }

    const { payload } = await jwtVerify(token, AUTH_SECRET);
    const driverId = typeof payload.id === "string" ? payload.id : "";
    const driverEmail = typeof payload.email === "string" ? payload.email : "driver";
    const driverName =
      typeof payload.name === "string" && payload.name.trim().length > 0
        ? payload.name
        : driverEmail;
    const role = typeof payload.role === "string" ? payload.role : "";

    if (!driverId || (role !== "driver" && role !== "admin")) {
      return NextResponse.json({ error: "Nincs jogosultságod" }, { status: 403 });
    }
    if (await isDriverAppAccessDisabled(driverId)) {
      return NextResponse.json({ error: DRIVER_APP_DISABLED_MESSAGE }, { status: 401 });
    }

    const { id } = await params;
    const { db } = await connectToDatabase();
    const now = Date.now();

    const updatedTrip = await db.collection("bookings").findOneAndUpdate(
      {
        _id: new ObjectId(id),
        assignedDriverId: driverId,
        driverNotified: true,
        ...DRIVER_APP_TRIP_FILTER,
      },
      {
        $set: {
          driverAcknowledged: true,
          updatedAt: now,
        },
        $push: {
          auditTrail: {
            timestamp: now,
            action: "driver_acknowledged",
            actor: driverEmail,
            details: `${driverName} visszaigazolta, hogy latta a fuvart.`,
          },
        },
      } as any,
      { returnDocument: "after" }
    );

    if (!updatedTrip) {
      return NextResponse.json({ error: "A fuvar nem talalhato" }, { status: 404 });
    }

    await logDriverActivity({ driverId, driverEmail, driverName, category: "trip", action: "trip.acknowledged", label: "Visszaigazolta a fuvart", detail: `#${String(updatedTrip.bookingCode || "")} · ${String(updatedTrip.pickupDate || "")} ${String(updatedTrip.pickupTime || "")} · ${String(updatedTrip.fromAddress || "")} → ${String(updatedTrip.toAddress || "")}`, source: "server" });

    return NextResponse.json({
      success: true,
      trip: {
        ...updatedTrip,
        _id: updatedTrip._id.toString(),
      },
    });
  } catch (error) {
    return NextResponse.json({ error: "A visszaigazolas sikertelen" }, { status: 500 });
  }
}
