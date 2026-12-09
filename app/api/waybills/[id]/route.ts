import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { jwtVerify } from "jose";
import { connectToDatabase } from "@/lib/mongodb";
import { isDriverAppAccessDisabled } from "@/lib/driver-app-access";

const AUTH_SECRET = new TextEncoder().encode(
  process.env.AUTH_COOKIE_VALUE || "default_driver_secret_key_2025"
);

const WAYBILL_COLLECTION = "driver_waybills";

interface DriverSession {
  id: string;
  email: string;
  name: string;
  role: string;
}

async function getDriverSession(): Promise<DriverSession | null> {
  const token = (await cookies()).get("driver_auth_token")?.value;

  if (!token) {
    return null;
  }

  const { payload } = await jwtVerify(token, AUTH_SECRET);
  const id = typeof payload.id === "string" ? payload.id : "";
  const email = typeof payload.email === "string" ? payload.email : "";
  const name = typeof payload.name === "string" ? payload.name : email;
  const role = typeof payload.role === "string" ? payload.role : "";

  if (!id || (role !== "driver" && role !== "admin")) {
    return null;
  }
  if (await isDriverAppAccessDisabled(id)) {
    return null;
  }

  return { id, email, name, role };
}

export async function PATCH(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await getDriverSession();

    if (!session) {
      return NextResponse.json({ error: "Nincs bejelentkezve" }, { status: 401 });
    }

    const { id } = await params;

    if (!ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Érvénytelen menetlevél azonosító" }, { status: 400 });
    }

    const { db } = await connectToDatabase();
    const existingWaybill = await db.collection(WAYBILL_COLLECTION).findOne({
      _id: new ObjectId(id),
      driverId: session.id,
    });

    if (!existingWaybill) {
      return NextResponse.json({ error: "A menetlevél nem található" }, { status: 404 });
    }

    // A mentett menetlevél lezárt: utólag nem módosítható, csak megtekinthető.
    return NextResponse.json(
      { error: "A lezárt menetlevél már nem módosítható." },
      { status: 403 }
    );
  } catch {
    return NextResponse.json(
      { error: "A menetlevél módosítása nem sikerült" },
      { status: 500 }
    );
  }
}
