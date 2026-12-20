import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  BACKUP_EXTRA_STORAGE_KEYS,
  BACKUP_REMINDER_INTERVAL_DAYS,
  collectBackupExtras,
  getBackupReminderStatus,
  recordBackupCompleted,
  restoreBackupExtras,
  snoozeBackupReminder,
  type StorageLike,
} from "./backupExtras";
import { clearAllDrafts, FORM_DRAFTS_STORAGE_KEY } from "./draftStorage";

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const data = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key)! : null),
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

describe("backupExtras collect and restore", () => {
  it("bundles proformas, official letters, saved vendors, and price calculator quotes", () => {
    const store = createMemoryStorage({
      [BACKUP_EXTRA_STORAGE_KEYS.proformas]: JSON.stringify([{ id: "pf-1", proforma_no: "PF-0001" }]),
      [BACKUP_EXTRA_STORAGE_KEYS.officialLetters]: JSON.stringify([{ id: "lt-1", subject: "Notice" }]),
      [BACKUP_EXTRA_STORAGE_KEYS.savedPumiceVendors]: JSON.stringify([{ id: "pv-1", owner_name: "Tesfaye" }]),
      [BACKUP_EXTRA_STORAGE_KEYS.priceCalculatorHistory]: JSON.stringify([{ id: "pc-1", hcbCode: "15cm" }]),
      [BACKUP_EXTRA_STORAGE_KEYS.hcbValuationRates]: JSON.stringify({ "hcb-15": 35 }),
    });

    const bundle = collectBackupExtras(store);
    assert.equal(bundle.proformas?.length, 1);
    assert.equal(bundle.officialLetters?.length, 1);
    assert.equal(bundle.savedPumiceVendors?.length, 1);
    assert.equal(bundle.priceCalculatorHistory?.length, 1);
    assert.deepEqual(bundle.hcbValuationRates, { "hcb-15": 35 });

    const targetStore = createMemoryStorage();
    const restored = restoreBackupExtras({ extras: bundle }, { storage: targetStore, skipMirror: true });
    assert.equal(restored.proformas?.length, 1);
    assert.equal(restored.officialLetters?.length, 1);
    assert.equal(restored.savedPumiceVendors?.length, 1);
    assert.equal(restored.priceCalculatorHistory?.length, 1);
    assert.equal(
      JSON.parse(targetStore.getItem(BACKUP_EXTRA_STORAGE_KEYS.proformas) || "[]")[0].proforma_no,
      "PF-0001"
    );
    assert.equal(
      JSON.parse(targetStore.getItem(BACKUP_EXTRA_STORAGE_KEYS.savedPumiceVendors) || "[]")[0].owner_name,
      "Tesfaye"
    );
  });

  it("also restores top-level extra keys for compatibility", () => {
    const targetStore = createMemoryStorage();
    const restored = restoreBackupExtras(
      {
        proformas: [{ id: "pf-2" }],
        officialLetters: [{ id: "lt-2" }],
      },
      { storage: targetStore, skipMirror: true }
    );
    assert.equal(restored.proformas?.length, 1);
    assert.equal(restored.officialLetters?.length, 1);
  });
});

describe("backup reminder scheduling", () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const baseNow = Date.UTC(2026, 11, 7, 10, 0, 0);

  it("reminds when factory data exists and no backup has ever been recorded", () => {
    const store = createMemoryStorage();
    const emptyStatus = getBackupReminderStatus({ hasData: false, nowMs: baseNow, storage: store });
    assert.equal(emptyStatus.shouldRemind, false);

    const activeStatus = getBackupReminderStatus({ hasData: true, nowMs: baseNow, storage: store });
    assert.equal(activeStatus.shouldRemind, true);
    assert.equal(activeStatus.neverBackedUp, true);
  });

  it("stops reminding after a backup until 7+ days pass", () => {
    const store = createMemoryStorage();
    recordBackupCompleted(baseNow, store);

    const day3 = getBackupReminderStatus({
      hasData: true,
      nowMs: baseNow + 3 * dayMs,
      storage: store,
    });
    assert.equal(day3.shouldRemind, false);
    assert.equal(day3.daysSinceBackup, 3);

    const day7 = getBackupReminderStatus({
      hasData: true,
      nowMs: baseNow + BACKUP_REMINDER_INTERVAL_DAYS * dayMs,
      storage: store,
    });
    assert.equal(day7.shouldRemind, true);
    assert.equal(day7.daysSinceBackup, 7);
  });

  it("respects 24-hour snooze and clears snooze once backup completes", () => {
    const store = createMemoryStorage();
    snoozeBackupReminder(24, baseNow, store);

    const duringSnooze = getBackupReminderStatus({
      hasData: true,
      nowMs: baseNow + 6 * 60 * 60 * 1000,
      storage: store,
    });
    assert.equal(duringSnooze.shouldRemind, false);
    assert.equal(duringSnooze.isSnoozed, true);

    const afterSnooze = getBackupReminderStatus({
      hasData: true,
      nowMs: baseNow + 25 * 60 * 60 * 1000,
      storage: store,
    });
    assert.equal(afterSnooze.shouldRemind, true);

    recordBackupCompleted(baseNow + 25 * 60 * 60 * 1000, store);
    const afterBackup = getBackupReminderStatus({
      hasData: true,
      nowMs: baseNow + 26 * 60 * 60 * 1000,
      storage: store,
    });
    assert.equal(afterBackup.shouldRemind, false);
  });

  it("clears form drafts cleanly when clearAllDrafts is called", () => {
    const store = createMemoryStorage({
      [FORM_DRAFTS_STORAGE_KEY]: JSON.stringify({
        sale_form: { key: "sale_form", label: "Sale Invoice", route: "/sales", isOpen: true, updatedAt: 1, data: {} },
      }),
    });
    assert.ok(store.getItem(FORM_DRAFTS_STORAGE_KEY));
    clearAllDrafts(store);
    assert.equal(store.getItem(FORM_DRAFTS_STORAGE_KEY), null);
  });
});
