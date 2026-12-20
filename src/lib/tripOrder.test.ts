import test from "node:test";
import assert from "node:assert/strict";
import { getNextTripNumber, sortDispatchesAsc } from "./tripOrder";

test("getNextTripNumber returns max trip_number + 1 even when earlier trips were deleted", () => {
  assert.equal(getNextTripNumber([]), 1);
  assert.equal(getNextTripNumber([{ trip_number: 1 }, { trip_number: 3 }]), 4);
  assert.equal(getNextTripNumber([{ trip_number: 5 }, { trip_number: 2 }]), 6);
});

test("sortDispatchesAsc keeps trips strictly ordered 1..5 even if stored reversed or shuffled", () => {
  const mixed = [
    { id: "d5", trip_number: 5, date: "2026-04-05" },
    { id: "d2", trip_number: 2, date: "2026-04-02" },
    { id: "d4", trip_number: 4, date: "2026-04-04" },
    { id: "d1", trip_number: 1, date: "2026-04-01" },
    { id: "d3", trip_number: 3, date: "2026-04-03" },
  ];
  const sorted = sortDispatchesAsc(mixed);
  assert.deepEqual(
    sorted.map((d) => d.trip_number),
    [1, 2, 3, 4, 5]
  );
  // Original array must not be mutated
  assert.deepEqual(
    mixed.map((d) => d.trip_number),
    [5, 2, 4, 1, 3]
  );
});
