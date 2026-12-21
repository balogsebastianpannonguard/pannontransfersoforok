/**
 * Mely fuvarok jelennek meg a Sofőr appban.
 *
 * 2026-12-18 óta az éles, diszpécser által kiküldött fuvarok is látszanak (és kezelhetők:
 * visszaigazolás, indítás, lezárás), a teszt foglalásokkal együtt.
 *
 * Ha újra csak a teszt foglalások kellenének: { isTest: true }
 * (és a diszpécserben lib/driver-app-overview.ts DRIVER_APP_ONLY_TEST_TRIPS = true).
 */
export const DRIVER_APP_TRIP_FILTER: { isTest?: true } = {};

/**
 * Tiszta lap a meghívóval érkezett sofőröknek: staff_users.driverAppTripsFrom ("ÉÉÉÉ-HH-NN").
 * A regisztráció napját kapja értékül, és az app csak az ettől a naptól induló fuvarokat mutatja –
 * a diszpécserben korábban rá kiosztott (az appban soha le nem zárt) régi utak nem jelennek meg.
 * A foglalásokhoz nem nyúlunk; a diszpécserben minden változatlan. A mező nélküli (korábbi)
 * sofőröknél nincs szűrés. Tükre: diszpécser lib/driver-app-overview.ts.
 */
export function tripsFromFilter(staff: Record<string, unknown> | null | undefined): { pickupDate?: { $gte: string } } {
  const from = staff?.driverAppTripsFrom;
  return typeof from === "string" && /^\d{4}-\d{2}-\d{2}$/.test(from) ? { pickupDate: { $gte: from } } : {};
}

/** A mai nap Budapest szerint, "ÉÉÉÉ-HH-NN". */
export function budapestToday(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(new Date());
}
