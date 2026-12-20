import test from "node:test";
import assert from "node:assert/strict";
import { startOfWeek, endOfWeek, getSundayToSaturdayWeek, isoDate } from "./format";

test("startOfWeek and endOfWeek run strictly Sunday to Saturday", () => {
  // Wednesday Nov 25, 2026 -> Sunday Nov 22, 2026 to Saturday Nov 28, 2026
  const wed = new Date("2026-11-25T12:00:00");
  assert.equal(isoDate(startOfWeek(wed)), "2026-11-22");
  assert.equal(isoDate(endOfWeek(wed)), "2026-11-28");

  // Sunday Nov 29, 2026 stays on Nov 29 -> ends Saturday Dec 5, 2026
  const sun = new Date("2026-11-29T12:00:00");
  assert.equal(isoDate(startOfWeek(sun)), "2026-11-29");
  assert.equal(isoDate(endOfWeek(sun)), "2026-12-05");

  // Saturday Nov 28, 2026 -> Sunday Nov 22, 2026 to Saturday Nov 28, 2026
  const sat = new Date("2026-11-28T12:00:00");
  assert.equal(isoDate(startOfWeek(sat)), "2026-11-22");
  assert.equal(isoDate(endOfWeek(sat)), "2026-11-28");
});

test("getSundayToSaturdayWeek returns sundayISO and saturdayISO", () => {
  const res = getSundayToSaturdayWeek("2026-11-29");
  assert.equal(res.sundayISO, "2026-11-29");
  assert.equal(res.saturdayISO, "2026-12-05");
  assert.equal(res.sunday.getDay(), 0);
  assert.equal(res.saturday.getDay(), 6);
});
