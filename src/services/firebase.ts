/**
 * Firebase app initialization (Phase 3, P3-W01; docs/foundation_plan.md §4).
 *
 * Configuration is read from `VITE_FIREBASE_*` environment variables, with
 * the maintainer's public web-app config (`.env.example`, originally from
 * `temp/firebase-config.md`) as documented fallback defaults so the public
 * GitHub Pages instance works without a local `.env`. These identifiers
 * are public config, not secrets; self-hosters override them via `.env`.
 *
 * The Realtime Database URL is part of that config and must point at the
 * actual instance (`…-default-rtdb.europe-west1.firebasedatabase.app`).
 * Without it the SDK derives the US default host, which answers 404
 * "Database lives in a different region" and leaves writes unsettled —
 * the root cause of the "Gruppe erstellen friert ein" bug (#7).
 *
 * Important: Firebase Analytics must never be enabled here — there is
 * no measurement-id handling and no analytics initialization anywhere
 * in the app (see §4 / D12). Initialization is lazy (on first getter
 * call) so
 * importing this module — e.g. in tests rendering the home screen — does
 * not open any network connection.
 */

import { getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  initializeAppCheck,
  ReCaptchaV3Provider,
  type AppCheck,
} from 'firebase/app-check';
import * as firebaseDatabase from 'firebase/database';
import { getDatabase, type Database } from 'firebase/database';

/** Public web config of the maintainer instance (fallback defaults). */
export const FALLBACK_FIREBASE_CONFIG = {
  apiKey: 'AIzaSyD0L6dxgIIUzVxcJZESKgjA1iZHuC8jjwg',
  authDomain: 'travelhub-webapp.firebaseapp.com',
  databaseURL:
    'https://travelhub-webapp-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'travelhub-webapp',
  storageBucket: 'travelhub-webapp.firebasestorage.app',
  messagingSenderId: '903201062492',
  appId: '1:903201062492:web:16e9bc6376954a680cb099',
} as const;

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  databaseURL: string;
  projectId: string;
  storageBucket: string;
  messagingSenderId: string;
  appId: string;
}

type EnvLike = Record<string, string | undefined>;

function pick(env: EnvLike, key: string, fallback: string): string {
  const value = env[key]?.trim();
  return value ? value : fallback;
}

/**
 * Resolve the effective Firebase web config from environment values,
 * falling back to the public defaults per field. Pure and testable:
 * takes the env record explicitly instead of reading globals.
 */
export function resolveFirebaseConfig(env: EnvLike): FirebaseWebConfig {
  return {
    apiKey: pick(env, 'VITE_FIREBASE_API_KEY', FALLBACK_FIREBASE_CONFIG.apiKey),
    authDomain: pick(
      env,
      'VITE_FIREBASE_AUTH_DOMAIN',
      FALLBACK_FIREBASE_CONFIG.authDomain,
    ),
    databaseURL: pick(
      env,
      'VITE_FIREBASE_DATABASE_URL',
      FALLBACK_FIREBASE_CONFIG.databaseURL,
    ),
    projectId: pick(
      env,
      'VITE_FIREBASE_PROJECT_ID',
      FALLBACK_FIREBASE_CONFIG.projectId,
    ),
    storageBucket: pick(
      env,
      'VITE_FIREBASE_STORAGE_BUCKET',
      FALLBACK_FIREBASE_CONFIG.storageBucket,
    ),
    messagingSenderId: pick(
      env,
      'VITE_FIREBASE_MESSAGING_SENDER_ID',
      FALLBACK_FIREBASE_CONFIG.messagingSenderId,
    ),
    appId: pick(env, 'VITE_FIREBASE_APP_ID', FALLBACK_FIREBASE_CONFIG.appId),
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedDatabase: Database | null = null;
let persistenceAttempted = false;
let cachedAppCheck: AppCheck | null = null;
let appCheckAttempted = false;

/**
 * Resolve the optional reCAPTCHA v3 site key for App Check (#8). The site
 * key is a public identifier (like the web API key), not a secret; empty
 * or unset means App Check stays disabled and the app behaves exactly as
 * before. Turning enforcement on is an operator step in the Firebase
 * console (see README, "Missbrauchsschutz").
 */
export function resolveRecaptchaSiteKey(env: EnvLike): string | null {
  const value = env.VITE_RECAPTCHA_SITE_KEY?.trim();
  return value ? value : null;
}

/**
 * Initialize Firebase App Check at most once, and only when a site key is
 * configured. Never throws: any failure degrades to "no App Check" so a
 * broken provider can never brick the app (enforcement on the server side
 * remains the operator's explicit console decision).
 */
export function initializeAppCheckOnce(
  app: FirebaseApp,
  siteKey: string | null,
): AppCheck | null {
  if (appCheckAttempted) {
    return cachedAppCheck;
  }
  appCheckAttempted = true;
  if (!siteKey) {
    return null;
  }
  try {
    cachedAppCheck = initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });
    return cachedAppCheck;
  } catch {
    cachedAppCheck = null;
    return null;
  }
}

/**
 * Attempt IndexedDB offline persistence exactly once (P6-W01, D10).
 *
 * Evidence for the installed SDK (firebase 12.19.0 /
 * @firebase/database 1.1.5, `dist/public.d.ts`): the modular SDK does
 * NOT export `enableIndexedDbPersistence` or
 * `enableMultiTabIndexedDbPersistence` (those existed only in the
 * compat SDK); it exports `goOffline`/`goOnline` only. Therefore this
 * guard is deliberately a silent no-op today: RTDB queues writes while
 * disconnected and flushes them on reconnect, the service-worker-cached
 * app shell plus the bundled catalog seed keep the app usable offline,
 * and the last synced group state stays readable for the lifetime of
 * the session. If a future SDK reintroduces a persistence API, this is
 * the single place to wire it up (before any other database use).
 *
 * The guard never throws: it is browser-only (`indexedDB` check),
 * runs at most once, and swallows multi-tab/availability failures so
 * the app degrades silently to memory-only behaviour (also in jsdom
 * tests, where `indexedDB` is absent). Returns `true` only when a
 * real persistence API was actually invoked.
 */
export function initializeOfflinePersistence(database: Database): boolean {
  if (persistenceAttempted) {
    return false;
  }
  persistenceAttempted = true;
  if (typeof indexedDB === 'undefined') {
    return false;
  }
  try {
    const moduleRecord = firebaseDatabase as unknown as Record<
      string,
      unknown
    >;
    const enable =
      moduleRecord.enableIndexedDbPersistence ??
      moduleRecord.enableMultiTabIndexedDbPersistence;
    if (typeof enable !== 'function') {
      // Not available in the installed modular SDK (see doc comment).
      return false;
    }
    const result = (enable as (db: Database) => unknown)(database);
    if (
      result !== null &&
      typeof result === 'object' &&
      'catch' in (result as Record<string, unknown>) &&
      typeof (result as { catch: unknown }).catch === 'function'
    ) {
      void (result as Promise<unknown>).catch(() => undefined);
    }
    return true;
  } catch {
    return false;
  }
}

/** Lazily initialize (once) and return the default Firebase app. */
export function getFirebaseApp(): FirebaseApp {
  if (cachedApp) {
    return cachedApp;
  }
  // Reuse an already-initialized default app if one exists.
  cachedApp =
    getApps()[0] ?? initializeApp(resolveFirebaseConfig(import.meta.env));
  // App Check (optional, #8): inert unless VITE_RECAPTCHA_SITE_KEY is set.
  initializeAppCheckOnce(
    cachedApp,
    resolveRecaptchaSiteKey(import.meta.env),
  );
  return cachedApp;
}

/** Lazily initialize (once) and return the Realtime Database handle. */
export function getFirebaseDatabase(): Database {
  if (!cachedDatabase) {
    // Pass the configured URL explicitly: for a reused default app (or a
    // config without `databaseURL`) the SDK would otherwise derive the
    // wrong-region host and writes would never settle (#7).
    const databaseURL = resolveFirebaseConfig(import.meta.env).databaseURL;
    cachedDatabase = getDatabase(getFirebaseApp(), databaseURL);
    // Exactly once, before any other database use (P6-W01/D10). With
    // the installed modular SDK this is a documented no-op (see
    // `initializeOfflinePersistence`); it must never break startup.
    initializeOfflinePersistence(cachedDatabase);
  }
  return cachedDatabase;
}
