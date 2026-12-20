import test from "node:test";
import assert from "node:assert/strict";
import {
  getCustomerInvoicePrefix,
  getNextCustomerInvoiceNumber,
  getNextFsNumber,
  getSequentialInvoiceBatch,
  toGdnDocumentNumber,
  formatDateWithDay,
  formatShortDateWithDay,
} from "./format";

test("getCustomerInvoicePrefix uses exception prefixes like SAN and defaults non-exceptions to GDN", () => {
  assert.equal(getCustomerInvoicePrefix("San Construction"), "SAN");
  assert.equal(getCustomerInvoicePrefix("Sante Block Trading"), "SAN");
  assert.equal(getCustomerInvoicePrefix("Midroc Construction"), "GDN");
  assert.equal(getCustomerInvoicePrefix("A.B.C Trading"), "GDN");
  assert.equal(getCustomerInvoicePrefix("Samuel T."), "GDN");
  assert.equal(getCustomerInvoicePrefix(""), "GDN");

  // Explicit customer exception overrides
  assert.equal(
    getCustomerInvoicePrefix("Midroc Construction", [{ name: "Midroc Construction", invoice_prefix: "mid" }]),
    "MID"
  );
  assert.equal(
    getCustomerInvoicePrefix("San Construction", { name: "San Construction", invoice_prefix: "GDN" }),
    "GDN"
  );
  assert.equal(
    getCustomerInvoicePrefix("Abebe Construction", { name: "Abebe Construction", invoice_prefix: "ABE" }),
    "ABE"
  );
});

test("getNextCustomerInvoiceNumber increments exception prefixes separately from normal GDN series", () => {
  assert.equal(getNextCustomerInvoiceNumber(["GDN-001", "GDN-002"], "San Construction"), "SAN-001");
  assert.equal(
    getNextCustomerInvoiceNumber(["GDN-001", "SAN-001", "SAN- 002"], "San Construction"),
    "SAN-003"
  );
  assert.equal(
    getNextCustomerInvoiceNumber(["SAN-001", "SAN-002"], "Midroc Construction"),
    "GDN-001"
  );
  assert.equal(
    getNextCustomerInvoiceNumber(["GDN-001", "GDN-009", "SAN-003"], "Midroc Construction"),
    "GDN-010"
  );
  assert.equal(
    getNextCustomerInvoiceNumber(["GDN-001", "VIP-004"], "VIP Client", 3, {
      name: "VIP Client",
      invoice_prefix: "VIP",
    }),
    "VIP-005"
  );
});

test("getSequentialInvoiceBatch generates 1, 2, 3, or 4 consecutive document numbers and preserves blank templates", () => {
  assert.deepEqual(getSequentialInvoiceBatch("SAN-001", 1), ["SAN-001"]);
  assert.deepEqual(getSequentialInvoiceBatch("SAN-001", 2), ["SAN-001", "SAN-002"]);
  assert.deepEqual(getSequentialInvoiceBatch("SAN-001", 3), ["SAN-001", "SAN-002", "SAN-003"]);
  assert.deepEqual(getSequentialInvoiceBatch("SAN-001", 4), [
    "SAN-001",
    "SAN-002",
    "SAN-003",
    "SAN-004",
  ]);
  assert.deepEqual(getSequentialInvoiceBatch("GDN-009", 3), ["GDN-009", "GDN-010", "GDN-011"]);
  assert.deepEqual(getSequentialInvoiceBatch("", 3), ["", "", ""]);
});

test("toGdnDocumentNumber converts legacy INV-xxx delivery codes to GDN-xxx while preserving SAN-001 and M-INV-001", () => {
  assert.equal(toGdnDocumentNumber("INV-001"), "GDN-001");
  assert.equal(toGdnDocumentNumber("INV-2026-014"), "GDN-2026-014");
  assert.equal(toGdnDocumentNumber("DEL-INV"), "GDN");
  assert.equal(toGdnDocumentNumber("INV"), "GDN");
  assert.equal(toGdnDocumentNumber("SAN-001"), "SAN-001");
  assert.equal(toGdnDocumentNumber("M-INV-001"), "M-INV-001");
  assert.equal(toGdnDocumentNumber("GDN-005"), "GDN-005");
  assert.equal(toGdnDocumentNumber(""), "");
});

test("formatShortDateWithDay abbreviates Ethiopian month and omits year while preserving weekday", () => {
  // 2026-12-12 is Tahsas 3, 2019 E.C. (Saturday)
  assert.equal(formatDateWithDay("2026-12-12"), "Tahsas 3, 2019 E.C., Sat");
  assert.equal(formatShortDateWithDay("2026-12-12"), "Tah 3, Sat");
  assert.equal(formatShortDateWithDay(""), "-");
});

test("getNextFsNumber uses uniform FS-000001 format across direct sales, order dispatches, and manual VAT sales", () => {
  assert.equal(getNextFsNumber([], [], []), "FS-000001");
  assert.equal(
    getNextFsNumber([{ fs_no: "FS 000000" }], [], []),
    "FS-000001"
  );
  assert.equal(
    getNextFsNumber(
      [{ fs_no: "FS-000001" }],
      [{ fs_no: "", dispatches: [{ fs_no: "FS 000004" }] }],
      [{ fs_no: "FS-000005", invoice_no: "M-INV-001" }]
    ),
    "FS-000006"
  );
});
