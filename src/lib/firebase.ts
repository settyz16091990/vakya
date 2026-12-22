import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// CRITICAL: Explicit firestoreDatabaseId from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, 'asia-south1');

// Enable Firebase App Check when reCAPTCHA site key is configured (env var or config file)
const appCheckSiteKey =
  (typeof import.meta !== 'undefined' && (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_RECAPTCHA_SITE_KEY) ||
  (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey ||
  '';
if (typeof window !== 'undefined' && appCheckSiteKey) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  } catch {
    // App Check already initialized
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connectivity validation against an allowed read-only collection (industryPacks).
 */
export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'industryPacks', 'it_services_staffing'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Unable to connect to the workspace service. Please check your internet connection.');
      return false;
    }
    // Document may not exist yet; server roundtrip succeeded
    return true;
  }
}

/**
 * Strict Tenancy Cache Hygiene:
 * Clears localStorage (preserving only UI theme preference), sessionStorage,
 * and deletes app-level IndexedDB caches on login and logout so zero tenant data
 * or cache keys ever leak across user sessions.
 */
export async function clearAllClientDataAndCaches(preserveTheme = true): Promise<void> {
  if (typeof window === 'undefined') return;
  const savedTheme = preserveTheme ? window.localStorage.getItem('vakya_ui_theme') : null;
  try {
    window.localStorage.clear();
    if (savedTheme) {
      window.localStorage.setItem('vakya_ui_theme', savedTheme);
    }
  } catch {
    // Storage may be blocked in strict sandboxed frames
  }
  try {
    window.sessionStorage.clear();
  } catch {
    // Ignore
  }
  try {
    if (typeof indexedDB !== 'undefined' && typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      for (const dbInfo of dbs) {
        if (dbInfo.name && !dbInfo.name.startsWith('firebaseLocalStorageDb')) {
          indexedDB.deleteDatabase(dbInfo.name);
        }
      }
    }
  } catch {
    // Ignore IndexedDB enumeration errors in browsers that restrict it
  }
}
