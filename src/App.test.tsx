import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const authControl = vi.hoisted(() => ({
  promise: null as Promise<{ uid: string }> | null,
  resolve: null as ((user: { uid: string }) => void) | null,
  calls: 0,
}));

vi.mock('./services/auth', () => ({
  ensureAnonymousUser: () => {
    authControl.calls += 1;
    authControl.promise ??= new Promise<{ uid: string }>((resolve) => {
      authControl.resolve = resolve;
    });
    return authControl.promise;
  },
  restoreAccount: vi.fn(async () => ({ uid: 'restored-uid' })),
  requestPasswordReset: vi.fn(async () => undefined),
}));

import App from './App';

describe('App landing page', () => {
  it('renders the TravelHub landing page and its primary actions', () => {
    render(<App />);
    expect(screen.getAllByText('TravelHub').length).toBeGreaterThan(0);
    expect(
      screen.getByRole('heading', { name: /Weniger organisieren\. Mehr erleben\./ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Meine Gruppen auf diesem Gerät' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Neue Gruppe erstellen/ }),
    ).toBeInTheDocument();
  });

  it('applies the in-flight sign-in result even if the auth effect re-runs', async () => {
    authControl.promise = null;
    authControl.resolve = null;
    authControl.calls = 0;
    render(<App />);
    expect(screen.getAllByText('Geräte-ID wird vorbereitet …').length).toBeGreaterThan(0);

    // Connectivity flip while sign-in is pending: the effect cleans
    // up and re-runs. The shared in-flight promise must still land —
    // previously its result was dropped and the auth gate hung.
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await act(async () => {
      authControl.resolve?.({ uid: 'test-uid-123' });
    });

    expect(await screen.findByText('test-uid-123')).toBeInTheDocument();
    expect(authControl.calls).toBe(1);
  });
});
