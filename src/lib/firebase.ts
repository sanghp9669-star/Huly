import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type UserCredential,
} from 'firebase/auth';
import staticFirebaseConfig from '../../firebase-applet-config.json';

export interface RuntimeFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket: string;
  messagingSenderId: string;
}

export interface AuthRuntimeConfig {
  googleOAuthEnabled: boolean;
  firebase: RuntimeFirebaseConfig;
}

let cachedRuntimeConfig: AuthRuntimeConfig | null = null;
let runtimeInitPromise: Promise<AuthRuntimeConfig> | null = null;
let activeApp: FirebaseApp | null = null;
let activeAuth: Auth | null = null;

function createProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export const googleAuthProvider = createProvider();

function ensureFirebaseAuth(cfg: RuntimeFirebaseConfig): Auth {
  if (activeAuth) return activeAuth;

  const effective = {
    apiKey: cfg.apiKey || staticFirebaseConfig.apiKey,
    authDomain: cfg.authDomain || staticFirebaseConfig.authDomain,
    projectId: cfg.projectId || staticFirebaseConfig.projectId,
    appId: cfg.appId || staticFirebaseConfig.appId,
    storageBucket: cfg.storageBucket || staticFirebaseConfig.storageBucket,
    messagingSenderId:
      cfg.messagingSenderId || staticFirebaseConfig.messagingSenderId,
  };

  if (getApps().length > 0) {
    const existing = getApp();
    if (
      existing.options.projectId === effective.projectId &&
      existing.options.apiKey === effective.apiKey
    ) {
      activeApp = existing;
    } else {
      const runtimeName = `strata-runtime-${effective.projectId}`;
      const existingNamed = getApps().find((a) => a.name === runtimeName);
      activeApp = existingNamed ?? initializeApp(effective, runtimeName);
    }
  } else {
    activeApp = initializeApp(effective);
  }

  activeAuth = getAuth(activeApp);
  return activeAuth;
}

export async function initAuthRuntime(): Promise<AuthRuntimeConfig> {
  if (cachedRuntimeConfig) return cachedRuntimeConfig;
  if (runtimeInitPromise) return runtimeInitPromise;

  runtimeInitPromise = (async () => {
    const fallback: AuthRuntimeConfig = {
      googleOAuthEnabled: false,
      firebase: {
        apiKey: staticFirebaseConfig.apiKey,
        authDomain: staticFirebaseConfig.authDomain,
        projectId: staticFirebaseConfig.projectId,
        appId: staticFirebaseConfig.appId,
        storageBucket: staticFirebaseConfig.storageBucket,
        messagingSenderId: staticFirebaseConfig.messagingSenderId,
      },
    };

    try {
      if (typeof fetch !== 'undefined') {
        const res = await fetch('/api/v1/auth/config');
        if (res.ok) {
          const data = (await res.json()) as Partial<AuthRuntimeConfig>;
          const merged: AuthRuntimeConfig = {
            googleOAuthEnabled: Boolean(data.googleOAuthEnabled),
            firebase: {
              apiKey: data.firebase?.apiKey || fallback.firebase.apiKey,
              authDomain:
                data.firebase?.authDomain || fallback.firebase.authDomain,
              projectId:
                data.firebase?.projectId || fallback.firebase.projectId,
              appId: data.firebase?.appId || fallback.firebase.appId,
              storageBucket:
                data.firebase?.storageBucket || fallback.firebase.storageBucket,
              messagingSenderId:
                data.firebase?.messagingSenderId ||
                fallback.firebase.messagingSenderId,
            },
          };
          cachedRuntimeConfig = merged;
          ensureFirebaseAuth(merged.firebase);
          return merged;
        }
      }
    } catch {
      // Fall back to bundled firebase-applet-config.json when server config is unavailable.
    }

    cachedRuntimeConfig = fallback;
    ensureFirebaseAuth(fallback.firebase);
    return fallback;
  })();

  return runtimeInitPromise;
}

export async function getFirebaseAuth(): Promise<Auth> {
  const cfg = await initAuthRuntime();
  return ensureFirebaseAuth(cfg.firebase);
}

export async function getActiveFirebaseIdToken(): Promise<string | null> {
  const authInstance = await getFirebaseAuth();
  await authInstance.authStateReady();
  const firebaseUser = authInstance.currentUser;
  if (!firebaseUser) return null;
  return firebaseUser.getIdToken();
}

export async function consumeFirebaseRedirectResult(): Promise<UserCredential | null> {
  try {
    const authInstance = await getFirebaseAuth();
    return await getRedirectResult(authInstance);
  } catch (err) {
    console.warn('Firebase redirect result check failed:', err);
    return null;
  }
}

export async function signInWithGoogle(): Promise<
  UserCredential | 'redirecting'
> {
  const authInstance = await getFirebaseAuth();
  try {
    return await signInWithPopup(authInstance, googleAuthProvider);
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';

    const canRedirect =
      typeof window !== 'undefined' && window.self === window.top;

    if (
      canRedirect &&
      (code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(authInstance, googleAuthProvider);
      return 'redirecting';
    }

    throw err;
  }
}

export async function logOutFirebase(): Promise<void> {
  if (!activeAuth && getApps().length === 0) return;
  const authInstance = await getFirebaseAuth();
  await signOut(authInstance);
}

export function formatGoogleAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  const host =
    typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/unauthorized-domain':
      return `Domain "${host}" is not authorized in Firebase Authentication. Add "${host}" to Firebase Console -> Authentication -> Settings -> Authorized domains, or configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server.`;
    case 'auth/popup-blocked':
      return 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Google sign-in window was closed before completing.';
    case 'auth/operation-not-allowed':
      return 'Google Sign-In provider is not enabled in Firebase Authentication.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Google Authentication. Please check your connection and try again.';
    default:
      return err instanceof Error
        ? err.message
        : 'Google sign-in was cancelled or failed.';
  }
}
