/**
 * Mely fuvarok jelennek meg a Sofőr appban.
 *
 * Átmenetileg CSAK a teszt foglalások (bookings.isTest) látszanak: az éles, diszpécser
 * által kiosztott fuvarok a sofőröknek nem jelennek meg, és nem is kezelhetők innen
 * (visszaigazolás, indítás, lezárás). A foglalások adataihoz nem nyúlunk, a diszpécserben
 * a kiosztás változatlan.
 *
 * Az éles fuvarok visszakapcsolásához ezt az objektumot kell üresre ({}) állítani.
 */
export const DRIVER_APP_TRIP_FILTER: { isTest?: true } = { isTest: true };
