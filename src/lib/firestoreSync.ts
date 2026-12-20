import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  type Unsubscribe,
} from "firebase/firestore";
import { db, auth, handleFirestoreError, OperationType, buildFirestoreErrorInfo } from "./firebase";

export type SliceId =
  | "config"
  | "operations"
  | "sales"
  | "materials"
  | "finance"
  | "documents"
  | "audit";

export const ALL_SLICE_IDS: SliceId[] = [
  "config",
  "operations",
  "sales",
  "materials",
  "finance",
  "documents",
  "audit",
];

const SLICE_KEYS: Record<SliceId, string[]> = {
  config: ["company", "machines", "hcbTypes", "labourRates", "hcbValuationRates"],
  operations: ["productions", "orders", "hcbTransactions"],
  sales: ["customers", "sales", "payments"],
  materials: ["materialPurchases", "pumicePurchases", "supplierPayments", "cementTransactions", "cementOtherUses", "pumiceTransactions"],
  finance: ["expenses", "labourPayments", "vatPurchases", "payrollTaxes", "taxSettlements", "manualVatSales", "internalTransfers"],
  documents: ["proformaInvoices", "officialLetters", "supplyAgreements"],
  audit: ["auditLogs"],
};

const MAX_SLICE_BYTES = 850_000;
const DEVICE_ID_STORAGE_KEY = "app_sync_device_id_v1";

export interface SyncStatusState {
  status: "disconnected" | "connecting" | "synced" | "syncing" | "offline" | "error";
  pendingWrites: boolean;
  fromCache: boolean;
  lastSyncedAt: string | null;
  errorMessage: string | null;
  workspaceId: string | null;
  isOwner: boolean;
}

export interface WorkspaceMemberRecord {
  uid: string;
  email: string;
  displayName: string;
  role: "owner" | "manager" | "cashier";
  addedBy: string;
}

export interface WorkspaceInviteRecord {
  id: string;
  email: string;
  role: "manager" | "cashier";
  invitedBy: string;
}

let runtimeTabDeviceId: string | null = null;

/** Generates a unique device+tab ID so even two open tabs on the same browser sync in real time. */
export function getOrCreateDeviceId(): string {
  if (runtimeTabDeviceId) return runtimeTabDeviceId;
  if (typeof window === "undefined") return "server";
  const tabSuffix = Math.random().toString(36).slice(2, 8);
  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    const base =
      existing && /^[a-zA-Z0-9_-]{1,40}$/.test(existing)
        ? existing
        : `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    if (!existing || existing !== base) {
      localStorage.setItem(DEVICE_ID_STORAGE_KEY, base);
    }
    runtimeTabDeviceId = `${base}_${tabSuffix}`.slice(0, 64);
    return runtimeTabDeviceId;
  } catch {
    runtimeTabDeviceId = `dev_${Date.now().toString(36)}_${tabSuffix}`.slice(0, 64);
    return runtimeTabDeviceId;
  }
}

export function toInviteId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, "_at_")
    .replace(/\./g, "_dot_")
    .replace(/\+/g, "_plus_")
    .replace(/[^a-zA-Z0-9_-]/g, "_");
}

/** Recursively removes undefined values and normalizes for Firestore native maps */
function sanitizeForFirestore(value: unknown): unknown {
  if (value === undefined) return null;
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item));
  }
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out;
  }
  return null;
}

export function splitDataIntoSlices(data: Record<string, unknown>): Record<SliceId, Record<string, unknown>> {
  const result = {} as Record<SliceId, Record<string, unknown>>;
  for (const sliceId of ALL_SLICE_IDS) {
    const sliceObj: Record<string, unknown> = {};
    for (const key of SLICE_KEYS[sliceId]) {
      if (key in data && data[key] !== undefined) {
        sliceObj[key] = sanitizeForFirestore(data[key]);
      }
    }
    result[sliceId] = sliceObj;
  }
  return result;
}

export function hashSlicePayload(payload: Record<string, unknown>): string {
  return JSON.stringify(payload);
}

export function hasMeaningfulFactoryData(data: Record<string, unknown>): boolean {
  const arrayKeys = [
    "productions",
    "sales",
    "orders",
    "payments",
    "customers",
    "materialPurchases",
    "pumicePurchases",
    "expenses",
    "labourPayments",
    "proformaInvoices",
    "officialLetters",
    "supplyAgreements",
  ];
  return arrayKeys.some((key) => Array.isArray(data[key]) && (data[key] as unknown[]).length > 0);
}

export async function ensureUserWorkspace(params: {
  uid: string;
  email: string;
  displayName: string;
  companyName?: string;
}): Promise<{ workspaceId: string; isOwner: boolean }> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const safeName = (params.displayName || normalizedEmail.split("@")[0] || "Staff").slice(0, 120);
  const safeCompany = (params.companyName || "Manufacturing Plant").slice(0, 120);

  const userRef = doc(db, "users", params.uid);
  let activeWorkspaceId = params.uid;

  try {
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const existingData = userSnap.data() as { activeWorkspaceId?: string };
      if (existingData.activeWorkspaceId && /^[a-zA-Z0-9_-]{1,128}$/.test(existingData.activeWorkspaceId)) {
        activeWorkspaceId = existingData.activeWorkspaceId;
      }
    } else {
      await setDoc(userRef, {
        uid: params.uid,
        email: normalizedEmail,
        displayName: safeName,
        activeWorkspaceId: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    // When offline on first load, fallback to own uid workspace seamlessly
    console.warn("Could not read/create user profile right now:", buildFirestoreErrorInfo(err, OperationType.GET, `users/${params.uid}`));
  }

  // Ensure workspace & owner membership exist if using personal/owned workspace
  if (activeWorkspaceId === params.uid) {
    const wsRef = doc(db, "workspaces", params.uid);
    try {
      const wsSnap = await getDoc(wsRef);
      if (!wsSnap.exists()) {
        await setDoc(wsRef, {
          id: params.uid,
          name: safeCompany,
          ownerUid: params.uid,
          schemaVersion: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      const memberRef = doc(db, "workspaces", params.uid, "members", params.uid);
      const memberSnap = await getDoc(memberRef);
      if (!memberSnap.exists()) {
        await setDoc(memberRef, {
          uid: params.uid,
          email: normalizedEmail,
          displayName: safeName,
          role: "owner",
          addedBy: params.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn("Could not verify workspace root:", buildFirestoreErrorInfo(err, OperationType.WRITE, `workspaces/${params.uid}`));
    }
    return { workspaceId: params.uid, isOwner: true };
  }

  // Verify membership in shared workspace; fallback to personal workspace if revoked
  try {
    const wsSnap = await getDoc(doc(db, "workspaces", activeWorkspaceId));
    if (wsSnap.exists()) {
      const ownerUid = (wsSnap.data() as { ownerUid?: string }).ownerUid;
      return { workspaceId: activeWorkspaceId, isOwner: ownerUid === params.uid };
    }
  } catch {
    // Access revoked or offline — if offline, keep cached workspaceId
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return { workspaceId: activeWorkspaceId, isOwner: false };
    }
  }

  // Reset back to own workspace if shared workspace no longer exists/accessible
  try {
    await updateDoc(userRef, {
      activeWorkspaceId: params.uid,
      updatedAt: serverTimestamp(),
    });
  } catch {}
  return { workspaceId: params.uid, isOwner: true };
}

export async function joinSharedWorkspaceByOwnerId(params: {
  workspaceOwnerId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<{ ok: boolean; error?: string }> {
  const targetId = params.workspaceOwnerId.trim();
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetId)) {
    return { ok: false, error: "Invalid Workspace ID format." };
  }
  const normalizedEmail = params.email.trim().toLowerCase();
  const safeName = (params.displayName || normalizedEmail.split("@")[0] || "Staff").slice(0, 120);

  if (targetId === params.uid) {
    try {
      await updateDoc(doc(db, "users", params.uid), {
        activeWorkspaceId: params.uid,
        updatedAt: serverTimestamp(),
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Failed to switch workspace." };
    }
  }

  const inviteId = toInviteId(normalizedEmail);
  const inviteRef = doc(db, "workspaces", targetId, "invites", inviteId);
  try {
    const inviteSnap = await getDoc(inviteRef);
    if (!inviteSnap.exists()) {
      return {
        ok: false,
        error: "No invitation found for your Google email in that workspace. Ask the owner to invite your email first.",
      };
    }
    const inviteData = inviteSnap.data() as { role?: "manager" | "cashier" };
    const role = inviteData.role === "cashier" ? "cashier" : "manager";

    const memberRef = doc(db, "workspaces", targetId, "members", params.uid);
    const memberSnap = await getDoc(memberRef);
    if (!memberSnap.exists()) {
      await setDoc(memberRef, {
        uid: params.uid,
        email: normalizedEmail,
        displayName: safeName,
        role,
        addedBy: params.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await updateDoc(doc(db, "users", params.uid), {
      activeWorkspaceId: targetId,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    console.error("Failed to join workspace:", buildFirestoreErrorInfo(err, OperationType.WRITE, `workspaces/${targetId}/members/${params.uid}`));
    return {
      ok: false,
      error: "Could not join that workspace. Confirm the Workspace ID and that the owner invited your exact Google email.",
    };
  }
}

export async function inviteStaffEmail(params: {
  workspaceId: string;
  email: string;
  role: "manager" | "cashier";
  invitedBy: string;
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  const inviteId = toInviteId(cleanEmail);
  const path = `workspaces/${params.workspaceId}/invites/${inviteId}`;
  const ref = doc(db, "workspaces", params.workspaceId, "invites", inviteId);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        role: params.role,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        email: cleanEmail,
        role: params.role,
        invitedBy: params.invitedBy,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function revokeInvite(workspaceId: string, inviteId: string): Promise<void> {
  const path = `workspaces/${workspaceId}/invites/${inviteId}`;
  try {
    await deleteDoc(doc(db, "workspaces", workspaceId, "invites", inviteId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function removeWorkspaceMember(workspaceId: string, memberUid: string): Promise<void> {
  const path = `workspaces/${workspaceId}/members/${memberUid}`;
  try {
    await deleteDoc(doc(db, "workspaces", workspaceId, "members", memberUid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listWorkspaceTeam(workspaceId: string): Promise<{
  members: WorkspaceMemberRecord[];
  invites: WorkspaceInviteRecord[];
}> {
  const membersSnap = await getDocs(collection(db, "workspaces", workspaceId, "members"));
  const invitesSnap = await getDocs(collection(db, "workspaces", workspaceId, "invites"));
  return {
    members: membersSnap.docs.map((d) => d.data() as WorkspaceMemberRecord),
    invites: invitesSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WorkspaceInviteRecord, "id">) })),
  };
}

export async function writeWorkspaceSlice(params: {
  workspaceId: string;
  sliceId: SliceId;
  payload: Record<string, unknown>;
  knownRevision: number;
  deviceId: string;
}): Promise<{ newRevision: number; skipped?: boolean; oversized?: boolean }> {
  const user = auth.currentUser;
  if (!user || !user.email) return { newRevision: params.knownRevision, skipped: true };

  const serializedBytes = new Blob([JSON.stringify(params.payload)]).size;
  if (serializedBytes > MAX_SLICE_BYTES) {
    console.warn(`Sync slice "${params.sliceId}" (${serializedBytes} bytes) exceeds safe Firestore limit.`);
    return { newRevision: params.knownRevision, oversized: true };
  }

  const ref = doc(db, "workspaces", params.workspaceId, "slices", params.sliceId);
  const path = `workspaces/${params.workspaceId}/slices/${params.sliceId}`;
  const isFirstCreate = params.knownRevision <= 0;
  const nextRevision = isFirstCreate ? 1 : params.knownRevision + 1;

  try {
    if (isFirstCreate) {
      await setDoc(ref, {
        sliceId: params.sliceId,
        payload: params.payload,
        revision: 1,
        updatedBy: user.uid,
        updatedByEmail: user.email.toLowerCase(),
        deviceId: params.deviceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return { newRevision: 1 };
    }

    await updateDoc(ref, {
      payload: params.payload,
      revision: nextRevision,
      updatedBy: user.uid,
      updatedByEmail: user.email.toLowerCase(),
      deviceId: params.deviceId,
      updatedAt: serverTimestamp(),
    });
    return { newRevision: nextRevision };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // Recover seamlessly if doc doesn't exist yet or another device bumped revision concurrently
    const shouldRecover =
      message.includes("No document to update") ||
      message.includes("permission-denied") ||
      message.includes("Missing or insufficient permissions") ||
      message.includes("PERMISSION_DENIED") ||
      message.includes("already exists") ||
      message.includes("ALREADY_EXISTS");

    if (shouldRecover && (typeof navigator === "undefined" || navigator.onLine)) {
      try {
        const latestSnap = await getDoc(ref);
        if (!latestSnap.exists()) {
          await setDoc(ref, {
            sliceId: params.sliceId,
            payload: params.payload,
            revision: 1,
            updatedBy: user.uid,
            updatedByEmail: user.email.toLowerCase(),
            deviceId: params.deviceId,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          return { newRevision: 1 };
        }
        const serverRev = Number((latestSnap.data() as { revision?: unknown })?.revision) || 1;
        const bumpedRevision = Math.max(serverRev + 1, nextRevision);
        await updateDoc(ref, {
          payload: params.payload,
          revision: bumpedRevision,
          updatedBy: user.uid,
          updatedByEmail: user.email.toLowerCase(),
          deviceId: params.deviceId,
          updatedAt: serverTimestamp(),
        });
        return { newRevision: bumpedRevision };
      } catch (retryErr) {
        handleFirestoreError(retryErr, OperationType.UPDATE, path);
      }
    }
    handleFirestoreError(err, isFirstCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export function subscribeWorkspaceSlices(params: {
  workspaceId: string;
  onSnapshotData: (info: {
    mergedPayload: Record<string, unknown>;
    slicePayloads: Partial<Record<SliceId, Record<string, unknown>>>;
    sliceDevices: Partial<Record<SliceId, string>>;
    revisions: Partial<Record<SliceId, number>>;
    sliceHashes: Partial<Record<SliceId, string>>;
    hasAnyDocs: boolean;
    pendingWrites: boolean;
    fromCache: boolean;
    onlyLocalDeviceEcho: boolean;
  }) => void;
  onError: (err: unknown) => void;
  localDeviceId: string;
}): Unsubscribe {
  const colRef = collection(db, "workspaces", params.workspaceId, "slices");
  return onSnapshot(
    colRef,
    { includeMetadataChanges: true },
    (snapshot) => {
      const mergedPayload: Record<string, unknown> = {};
      const slicePayloads: Partial<Record<SliceId, Record<string, unknown>>> = {};
      const sliceDevices: Partial<Record<SliceId, string>> = {};
      const revisions: Partial<Record<SliceId, number>> = {};
      const sliceHashes: Partial<Record<SliceId, string>> = {};
      let allFromLocalDevice = true;

      for (const snapDoc of snapshot.docs) {
        const data = snapDoc.data() as {
          sliceId?: SliceId;
          payload?: Record<string, unknown>;
          revision?: number;
          deviceId?: string;
        };
        const sliceId = snapDoc.id as SliceId;
        if (!ALL_SLICE_IDS.includes(sliceId) || !data.payload || typeof data.payload !== "object") {
          continue;
        }
        revisions[sliceId] = typeof data.revision === "number" ? data.revision : 1;
        sliceHashes[sliceId] = hashSlicePayload(data.payload);
        slicePayloads[sliceId] = data.payload;
        sliceDevices[sliceId] = typeof data.deviceId === "string" ? data.deviceId : "";
        if (data.deviceId !== params.localDeviceId) {
          allFromLocalDevice = false;
        }
        Object.assign(mergedPayload, data.payload);
      }

      params.onSnapshotData({
        mergedPayload,
        slicePayloads,
        sliceDevices,
        revisions,
        sliceHashes,
        hasAnyDocs: snapshot.docs.length > 0,
        pendingWrites: snapshot.metadata.hasPendingWrites,
        fromCache: snapshot.metadata.fromCache,
        onlyLocalDeviceEcho: snapshot.docs.length > 0 && allFromLocalDevice,
      });
    },
    (error) => {
      console.error(
        "Firestore slice listener error:",
        buildFirestoreErrorInfo(error, OperationType.LIST, `workspaces/${params.workspaceId}/slices`)
      );
      params.onError(error);
    }
  );
}
