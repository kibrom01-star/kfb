import { initializeApp, getApps, getApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function createFirestoreWithOfflineCache(): Firestore {
  const dbId = firebaseConfig.firestoreDatabaseId;
  if (typeof window !== "undefined") {
    let localCache: ReturnType<typeof persistentLocalCache> | ReturnType<typeof memoryLocalCache>;
    try {
      localCache = persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      });
    } catch {
      localCache = memoryLocalCache();
    }
    try {
      return initializeFirestore(
        app,
        {
          localCache,
          ignoreUndefinedProperties: true,
          experimentalAutoDetectLongPolling: true,
        },
        dbId
      );
    } catch {
      // Already initialized (e.g., hot reload)
      return getFirestore(app, dbId);
    }
  }
  return getFirestore(app, dbId);
}

export const db = createFirestoreWithOfflineCache();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return false;
  }
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      try {
        await getDocFromServer(doc(db, "test", "connection"));
        return true;
      } catch (retryError) {
        if (retryError instanceof Error && retryError.message.includes("the client is offline")) {
          console.error("Please check your Firebase configuration.");
          return false;
        }
        return true;
      }
    }
    // Permission denied or missing document still confirms reachability to Firestore server
    return true;
  }
}

if (typeof window !== "undefined") {
  void testConnection();
}
