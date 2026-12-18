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
