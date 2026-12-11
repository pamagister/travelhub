import { describe, expect, it } from 'vitest';

import {
  FALLBACK_FIREBASE_CONFIG,
  resolveFirebaseConfig,
} from './firebase';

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

  it('never carries analytics config (no measurementId, §4/D12)', () => {
    const config = resolveFirebaseConfig({
      VITE_FIREBASE_MEASUREMENT_ID: 'G-SHOULD-BE-IGNORED',
    } as Record<string, string | undefined>);
    expect(Object.keys(config)).not.toContain('measurementId');
    expect(JSON.stringify(config)).not.toContain('G-SHOULD-BE-IGNORED');
  });
});
