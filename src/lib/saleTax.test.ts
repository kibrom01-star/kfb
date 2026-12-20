import test from "node:test";
import assert from "node:assert/strict";
import {
  WHT_BEFORE_VAT_THRESHOLD,
  calculateSaleTaxBreakdown,
  getSaleVatAmount,
  getSaleWhtAmount,
  isBeforeVatWhtEligible,
} from "./format";

test("calculateSaleTaxBreakdown enforces 20,000 before-VAT threshold on 3% WHT deduction", () => {
  assert.equal(WHT_BEFORE_VAT_THRESHOLD, 20000);

  // Without VAT: no VAT and no 3% deduction even if withWht is passed and total >= 23,000
  assert.deepEqual(calculateSaleTaxBreakdown(57500, false, true), {
    grossTotal: 57500,
    beforeVat: 57500,
    vatAmount: 0,
    whtAmount: 0,
    netTotal: 57500,
  });

  // Below threshold: Gross = 11,500 -> Before VAT = 10,000 (< 20,000) -> 0 WHT even when withWht is true
  assert.equal(isBeforeVatWhtEligible(11500, true), false);
  assert.deepEqual(calculateSaleTaxBreakdown(11500, true, true), {
    grossTotal: 11500,
    beforeVat: 10000,
    vatAmount: 1500,
    whtAmount: 0,
    netTotal: 11500,
  });

  // Just below threshold: Gross = 22,999 -> Before VAT = 19,999.13 (< 20,000) -> 0 WHT
  assert.equal(isBeforeVatWhtEligible(22999, true), false);
  assert.deepEqual(calculateSaleTaxBreakdown(22999, true, true), {
    grossTotal: 22999,
    beforeVat: 19999.13,
    vatAmount: 2999.87,
    whtAmount: 0,
    netTotal: 22999,
  });

  // Exactly at threshold: Gross = 23,000 -> Before VAT = 20,000 -> 3% WHT = 600 -> Net Total = 22,400
  assert.equal(isBeforeVatWhtEligible(23000, true), true);
  assert.deepEqual(calculateSaleTaxBreakdown(23000, true, true), {
    grossTotal: 23000,
    beforeVat: 20000,
    vatAmount: 3000,
    whtAmount: 600,
    netTotal: 22400,
  });

  // With VAT only (withWht false) above threshold: no WHT deduction
  assert.deepEqual(calculateSaleTaxBreakdown(57500, true, false), {
    grossTotal: 57500,
    beforeVat: 50000,
    vatAmount: 7500,
    whtAmount: 0,
    netTotal: 57500,
  });

  // Realistic factory block invoice above threshold: 1,000 blocks * 57.50 ETB = 57,500 ETB
  // Before VAT = 50,000 -> VAT = 7,500 -> 3% WHT = 1,500 -> Net Total = 56,000
  assert.deepEqual(calculateSaleTaxBreakdown(57500, true, true), {
    grossTotal: 57500,
    beforeVat: 50000,
    vatAmount: 7500,
    whtAmount: 1500,
    netTotal: 56000,
  });
});

test("getSaleWhtAmount and getSaleVatAmount respect >= 20,000 before-VAT threshold", () => {
  assert.equal(
    getSaleWhtAmount({ total_price: 56000, with_vat: true, with_wht: true, wht_amount: 1500 }),
    1500
  );
  assert.equal(
    getSaleVatAmount({ total_price: 56000, with_vat: true, with_wht: true, wht_amount: 1500 }),
    7500
  );

  // Exact boundary net = 22,400 -> before VAT = 20,000 -> WHT = 600, VAT = 3,000
  assert.equal(getSaleWhtAmount({ total_price: 22400, with_vat: true, with_wht: true }), 600);
  assert.equal(getSaleVatAmount({ total_price: 22400, with_vat: true, with_wht: true }), 3000);

  // Below threshold record (even if stale flags exist): WHT is 0
  assert.equal(
    getSaleWhtAmount({ total_price: 11200, with_vat: true, with_wht: true, wht_amount: 300 }),
    0
  );
  assert.equal(getSaleWhtAmount({ total_price: 11200, with_vat: true, with_wht: true }), 0);

  // Disabled when VAT is not included
  assert.equal(
    getSaleWhtAmount({ total_price: 57500, with_vat: false, with_wht: true, wht_amount: 1500 }),
    0
  );
  assert.equal(getSaleVatAmount({ total_price: 57500, with_vat: false }), 0);

  // Part of a consolidated bulk VAT invoice (tax_batch_id): individual slice < 20,000 still keeps allocated WHT
  assert.equal(
    getSaleWhtAmount({
      total_price: 11200,
      with_vat: true,
      with_wht: true,
      wht_amount: 300,
      tax_batch_id: "vbatch-1",
    }),
    300
  );
  assert.equal(
    getSaleVatAmount({
      total_price: 11200,
      with_vat: true,
      with_wht: true,
      wht_amount: 300,
      tax_batch_id: "vbatch-1",
    }),
    1500
  );
});
