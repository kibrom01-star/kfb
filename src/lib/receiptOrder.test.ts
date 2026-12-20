import test from "node:test";
import assert from "node:assert/strict";
import { getNextReceiptCode, getNextLabourVoucherCode, sortPaymentsAsc } from "./receiptOrder";

test("getNextReceiptCode starts from REC-001 and increments sequentially", () => {
  assert.equal(getNextReceiptCode([]), "REC-001");
  assert.equal(getNextReceiptCode([{ reference_number: "REC-001" }]), "REC-002");
  assert.equal(
    getNextReceiptCode([{ reference_number: "REC-001" }, { reference_number: "REC-003" }]),
    "REC-004"
  );
});

test("getNextReceiptCode ignores legacy random 4-digit REC-XXXX codes and starts from REC-001", () => {
  const legacyRandom = [
    { reference_number: "REC-7482" },
    { reference_number: "CUST-PAY-4912" },
    { reference_number: "INV-001-PAY1" },
  ];
  assert.equal(getNextReceiptCode(legacyRandom), "REC-001");
  assert.equal(
    getNextReceiptCode([...legacyRandom, { reference_number: "REC-001" }]),
    "REC-002"
  );
});

test("sortPaymentsAsc sorts receipts strictly in ascending REC-001..REC-005 order", () => {
  const shuffled = [
    { id: "p5", reference_number: "REC-005", date: "2026-12-05" },
    { id: "p2", reference_number: "REC-002", date: "2026-12-02" },
    { id: "p1", reference_number: "REC-001", date: "2026-12-01" },
    { id: "p4", reference_number: "REC-004", date: "2026-12-04" },
    { id: "p3", reference_number: "REC-003", date: "2026-12-03" },
  ];
  const sorted = sortPaymentsAsc(shuffled);
  assert.deepEqual(
    sorted.map((p) => p.reference_number),
    ["REC-001", "REC-002", "REC-003", "REC-004", "REC-005"]
  );
});

test("getNextLabourVoucherCode starts at LP-0001, increments sequentially, and skips legacy 6-digit timestamp codes", () => {
  assert.equal(getNextLabourVoucherCode([]), "LP-0001");
  assert.equal(getNextLabourVoucherCode([{ voucher_no: "LP-0001" }]), "LP-0002");
  assert.equal(
    getNextLabourVoucherCode([{ voucher_no: "LP-0001" }, { voucher_no: "LP-0009" }]),
    "LP-0010"
  );
  const legacyTimestamp = [{ voucher_no: "LP-482910" }, { voucher_no: "LP-910234" }];
  assert.equal(getNextLabourVoucherCode(legacyTimestamp), "LP-0001");
  assert.equal(
    getNextLabourVoucherCode([...legacyTimestamp, { voucher_no: "LP-0001" }]),
    "LP-0002"
  );
});
