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
    const receiptId = `R-${now.toString(36).toUpperCase()}-${new ObjectId().toString().slice(-6).toUpperCase()}`;

      await new Promise(resolve => setTimeout(resolve, 3000));

      const updatedTrip = await db.collection("bookings").findOneAndUpdate(
      {
        _id: new ObjectId(id),
        assignedDriverId: driverId,
        driverAcknowledged: true,
        status: "in-progress",
        ...DRIVER_APP_TRIP_FILTER,
      },
      {
        $set: {
          status: "completed",
          completedAt: now,
          completedBy: driverId,
          trackLinkActive: false,
          receipt: {
            id: receiptId,
            issuedAt: now,
            issuedBy: driverName,
            driverEmail: driverEmail,
            status: "issued",
          },
          updatedAt: now,
        },
        $push: {
          auditTrail: {
            timestamp: now,
            action: "trip_completed",
            actor: driverEmail,
            details: `${driverName} lezárta a fuvart, az út teljesítve. Azonosító: ${receiptId}`,
          },
        },
      } as any,
      { returnDocument: "after" }
    );

    if (!updatedTrip) {
      return NextResponse.json(
        { error: "A fuvar nem talalhato, vagy nem allapota nem modosithato." },
        { status: 404 }
      );
    }

    const remainingAssignedTrips = await db.collection("bookings").countDocuments({
      assignedDriverId: driverId,
      driverNotified: true,
      status: "in-progress",
      _id: { $ne: new ObjectId(id) },
    });

    const driverStatusUpdate: {
      $set: Record<string, unknown>;
      $unset?: Record<string, string>;
    } = {
      $set: {
        lastTripCompletedAt: now,
        driverStatus: remainingAssignedTrips === 0 ? "active" : "on_route",
        updatedAt: now,
      },
    };
    if (remainingAssignedTrips === 0) {
      driverStatusUpdate.$set.driverAvailableAt = now;
    } else {
      driverStatusUpdate.$unset = { driverAvailableAt: "" };
    }

    await db.collection("staff_users").updateOne(
      { _id: new ObjectId(driverId), role: "driver" },
      driverStatusUpdate
    );

    if (updatedTrip.assignedVehicleId && ObjectId.isValid(updatedTrip.assignedVehicleId)) {
      const remainingVehicleTrips = await db.collection("bookings").countDocuments({
        assignedVehicleId: updatedTrip.assignedVehicleId,
        driverNotified: true,
        status: "in-progress",
        _id: { $ne: new ObjectId(id) },
      });

      if (remainingVehicleTrips === 0) {
        await db.collection("vehicles").updateOne(
          { _id: new ObjectId(updatedTrip.assignedVehicleId) },
          { $set: { status: "parked", updatedAt: now } }
        );
      }
    }

    // 2026-12-23 óta a fuvar lezárásakor az utas SEMMILYEN e-mailt nem kap (sem "Az utazása befejeződött",
    // sem NI visszajelzés-kérő): a sofőrök hetekkel később zártak le régi utakat, és a késve kiment levelek
    // megzavarták az utasokat. A levelek kódja megmaradt (lib/trip-completion.ts, notifyTripCompleted), de innen
    // szándékosan nem hívjuk – a lezárás csak a foglalás státuszát és a naplót írja.

    await logDriverActivity({ driverId, driverEmail, driverName, category: "trip", action: "trip.completed", label: "Lezárta a fuvart – az út teljesítve", detail: `#${String(updatedTrip.bookingCode || "")} · ${String(updatedTrip.pickupDate || "")} ${String(updatedTrip.pickupTime || "")} · ${String(updatedTrip.fromAddress || "")} → ${String(updatedTrip.toAddress || "")}`, source: "server" });

    return NextResponse.json({
      success: true,
      receipt: {
        id: receiptId,
        issuedAt: now,
        issuedBy: driverName,
      },
      trip: {
        ...updatedTrip,
        _id: updatedTrip._id.toString(),
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: "A fuvar lezárása sikertelen" },
      { status: 500 }
    );
  }
}
