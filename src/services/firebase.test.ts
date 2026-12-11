import { describe, expect, it } from 'vitest';

import {
  FALLBACK_FIREBASE_CONFIG,
  initializeAppCheckOnce,
  initializeOfflinePersistence,
  resolveFirebaseConfig,
  resolveRecaptchaSiteKey,
} from './firebase';
import type { Database } from 'firebase/database';
import type { FirebaseApp } from 'firebase/app';

describe('resolveFirebaseConfig', () => {
  it('falls back to the public defaults when env is empty', () => {
    expect(resolveFirebaseConfig({})).toEqual(FALLBACK_FIREBASE_CONFIG);
    expect(
      resolveFirebaseConfig({
        VITE_FIREBASE_API_KEY: '   ',
        VITE_FIREBASE_PROJECT_ID: '',
      }),
    ).toEqual(FALLBACK_FIREBASE_CONFIG);
  });

  it('lets env values override the defaults per field', () => {
    const config = resolveFirebaseConfig({
      VITE_FIREBASE_API_KEY: 'custom-key',
      VITE_FIREBASE_PROJECT_ID: 'custom-project',
    });
    expect(config.apiKey).toBe('custom-key');
    expect(config.projectId).toBe('custom-project');
    expect(config.appId).toBe(FALLBACK_FIREBASE_CONFIG.appId);
  });

  it('pins the regional databaseURL so the SDK cannot derive the wrong-region host (#7)', () => {
    expect(FALLBACK_FIREBASE_CONFIG.databaseURL).toBe(
      'https://travelhub-webapp-default-rtdb.europe-west1.firebasedatabase.app',
    );
    expect(resolveFirebaseConfig({}).databaseURL).toBe(
      FALLBACK_FIREBASE_CONFIG.databaseURL,
    );
    expect(
      resolveFirebaseConfig({
        VITE_FIREBASE_DATABASE_URL:
          'https://custom-projekt-default-rtdb.europe-west1.firebasedatabase.app',
      }).databaseURL,
    ).toBe(
      'https://custom-projekt-default-rtdb.europe-west1.firebasedatabase.app',
    );
    // Blank env (e.g. an unset CI variable) must not blank the fallback.
    expect(
      resolveFirebaseConfig({ VITE_FIREBASE_DATABASE_URL: '  ' }).databaseURL,
    ).toBe(FALLBACK_FIREBASE_CONFIG.databaseURL);
  });

  it('offline persistence guard never throws and runs at most once', () => {
    // jsdom has no indexedDB; the modular SDK (firebase 12) exports no
    // persistence API, so the guard is a silent no-op returning false —
    // including on the second call (P6-W01).
    const fakeDatabase = {} as Database;
    expect(() => initializeOfflinePersistence(fakeDatabase)).not.toThrow();
    expect(initializeOfflinePersistence(fakeDatabase)).toBe(false);
    expect(() => initializeOfflinePersistence(fakeDatabase)).not.toThrow();
  });

  it('keeps App Check inert without a site key (#8)', () => {
    expect(resolveRecaptchaSiteKey({})).toBeNull();
    expect(resolveRecaptchaSiteKey({ VITE_RECAPTCHA_SITE_KEY: '  ' })).toBeNull();
    expect(
      resolveRecaptchaSiteKey({ VITE_RECAPTCHA_SITE_KEY: ' site-key ' }),
    ).toBe('site-key');
    const fakeApp = {} as FirebaseApp;
    expect(() => initializeAppCheckOnce(fakeApp, null)).not.toThrow();
    expect(initializeAppCheckOnce(fakeApp, null)).toBeNull();
    // At-most-once: a later call (even with a key) returns the cached null.
    expect(initializeAppCheckOnce(fakeApp, 'site-key')).toBeNull();
  });

  it('never carries analytics config (no measurementId, §4/D12)', () => {
    const config = resolveFirebaseConfig({
      VITE_FIREBASE_MEASUREMENT_ID: 'G-SHOULD-BE-IGNORED',
    } as Record<string, string | undefined>);
    expect(Object.keys(config)).not.toContain('measurementId');
    expect(JSON.stringify(config)).not.toContain('G-SHOULD-BE-IGNORED');
  });
});
