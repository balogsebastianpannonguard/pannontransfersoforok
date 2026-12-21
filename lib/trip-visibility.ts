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
 * Tiszta lap a meghívóval érkezett sofőröknek és a beugrósoknak:
 * staff_users.driverAppTripsFrom ("ÉÉÉÉ-HH-NN") + driverAppTripsFromAt (a pontos pillanat, ms).
 * A regisztráció napját kapja értékül. Az app azt a fuvart mutatja, amely ettől a naptól indul,
 * VAGY amelyet a diszpécser a tiszta lap pillanata óta küldött ki a sofőrnek (bookings.driverNotifiedAt) – így
 * egy korábbi dátumú, de most kiküldött (pl. teszt) út is megjelenik. A diszpécserben korábban rá
 * kiosztott (az appban soha le nem zárt) régi utak nem jelennek meg.
 * A foglalásokhoz nem nyúlunk; a diszpécserben minden változatlan. A mező nélküli (korábbi)
 * sofőröknél nincs szűrés. Tükre: diszpécser lib/driver-app-overview.ts.
 */
export function tripsFromFilter(
  staff: Record<string, unknown> | null | undefined
): { $or?: [{ pickupDate: { $gte: string } }, { driverNotifiedAt: { $gte: number } }] } {
  const from = staff?.driverAppTripsFrom;
  if (typeof from !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return {};
  // A tiszta lap pontos pillanata (driverAppTripsFromAt, ms): ami ez ELŐTT ment ki – akár aznap
  // reggel –, az nem látszik. Ha nincs megadva: a nap kezdete Budapest szerint.
  const at = Number(staff?.driverAppTripsFromAt);
  const sentSince = Number.isFinite(at) && at > 0 ? at : Date.parse(`${from}T00:00:00Z`) - 2 * 3_600_000;
  return { $or: [{ pickupDate: { $gte: from } }, { driverNotifiedAt: { $gte: sentSince } }] };
}

/** A mai nap Budapest szerint, "ÉÉÉÉ-HH-NN". */
export function budapestToday(): string {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(new Date());
}
