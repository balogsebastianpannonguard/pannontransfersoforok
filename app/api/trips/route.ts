import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { connectToDatabase } from "@/lib/mongodb";
import { ObjectId } from "mongodb";
import { DRIVER_APP_TRIP_FILTER, tripsFromFilter } from "@/lib/trip-visibility";
import { DRIVER_APP_DISABLED_MESSAGE, isDriverAppAccessDisabled } from "@/lib/driver-app-access";

const AUTH_SECRET = new TextEncoder().encode(
  process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025"
);

export async function GET() {
  try {
    const token = (await cookies()).get("driver_auth_token")?.value;

    if (!token) {
      return NextResponse.json({ error: "Nincs bejelentkezve" }, { status: 401 });
    }

    const { payload } = await jwtVerify(token, AUTH_SECRET);
    const driverId = typeof payload.id === "string" ? payload.id : "";
    const role = typeof payload.role === "string" ? payload.role : "";

    if (!driverId || (role !== "driver" && role !== "admin")) {
      return NextResponse.json({ error: "Nincs jogosultságod" }, { status: 403 });
    }
    if (await isDriverAppAccessDisabled(driverId)) {
      return NextResponse.json({ error: DRIVER_APP_DISABLED_MESSAGE }, { status: 401 });
    }

    const { db } = await connectToDatabase();
    // Meghívóval érkezett sofőr: csak a regisztrációja napjától induló fuvarok (tiszta lap).
    const staff = ObjectId.isValid(driverId)
      ? await db.collection("staff_users").findOne({ _id: new ObjectId(driverId) }, { projection: { driverAppTripsFrom: 1, driverAppTripsFromAt: 1 } })
      : null;
    const trips = await db
      .collection("bookings")
      .find({
        assignedDriverId: driverId,
        driverNotified: true,
        ...DRIVER_APP_TRIP_FILTER,
        ...tripsFromFilter(staff),
        // "modified" = a diszpécser kiküldte a sofőrnek, de az utas még nincs véglegesítve
        status: { $in: ["confirmed", "modified", "in-progress", "completed"] },
      })
      .sort({ pickupDate: 1, pickupTime: 1, createdAt: -1 })
      .toArray();

    return NextResponse.json({
      trips: trips.map((trip: any) => ({
        ...trip,
        _id: trip._id.toString(),
      })),
    });
  } catch (error) {
    return NextResponse.json({ error: "Nem sikerult betolteni a fuvarokat" }, { status: 500 });
  }
}
