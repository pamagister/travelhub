/**
 * Mobile-only PWA install hint in two variants:
 *
 * - `home` (default): the slim, dismissible row under the home hero.
 *   The `×` dismisses it permanently on this device.
 * - `help`: the compact block at the end of the Start section help,
 *   with the same install action. The home dismissal flag does not
 *   hide this variant, so it stays re-findable after a dismiss.
 *
 * Both variants only render on mobile devices, outside an installed
 * (standalone) context, while online, and after the service worker
 * is ready — i.e. once the app shell is actually precached and the
 * offline promise can be kept for already-opened groups.
 */
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import {
  detectPwaPlatform,
  dismissPwaInstallHint,
  getPwaInstallSnapshot,
  isStandaloneDisplay,
  promptPwaInstall,
  subscribePwaInstall,
  type PwaPlatform,
} from '../pwaInstall';
import { Button } from './Button';
import { IconButton } from './IconButton';
import ShareIcon from './ShareIcon';

export type PwaInstallHintVariant = 'home' | 'help';

function detectPlatform(): PwaPlatform {
  if (typeof navigator === 'undefined') return { isIos: false, isMobile: false };
  const coarse = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(pointer: coarse)').matches
    : false;
  return detectPwaPlatform(
    navigator.userAgent ?? '',
    navigator.maxTouchPoints ?? 0,
    coarse,
    typeof window !== 'undefined' ? window.innerWidth <= 760 : false,
  );
}

function ManualInstructions({ isIos }: { isIos: boolean }) {
  if (isIos) {
    return (
      <div className="pwa-install-manual">
        <ol>
          <li>Tippe auf das Teilen-Symbol <ShareIcon />.</li>
          <li>Wähle „Zum Home-Bildschirm“.</li>
          <li>Bestätige mit „Hinzufügen“.</li>
        </ol>
        <p>Die installierte App startet mit leerem Stand — Gruppen einmal online öffnen, danach offline verfügbar.</p>
      </div>
    );
  }
  return (
    <div className="pwa-install-manual">
      <ol>
        <li>Öffne das Browsermenü (⋮).</li>
        <li>Wähle „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.</li>
      </ol>
    </div>
  );
}

export function PwaInstallHint({ variant = 'home' }: { variant?: PwaInstallHintVariant }) {
  const snapshot = useSyncExternalStore(subscribePwaInstall, getPwaInstallSnapshot, getPwaInstallSnapshot);
  const [platform] = useState(detectPlatform);
  const [standalone] = useState(isStandaloneDisplay);
  const [serviceWorkerReady, setServiceWorkerReady] = useState(false);
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [manualOpen, setManualOpen] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const manualId = useId();

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    let active = true;
    navigator.serviceWorker.ready.then(() => {
      if (active) setServiceWorkerReady(true);
    }).catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  const homeDismissed = variant === 'home' && snapshot.dismissed;
  if (!platform.isMobile || standalone || !serviceWorkerReady || !online || homeDismissed || accepted) {
    return null;
  }

  const handleInstall = async () => {
    if (snapshot.promptAvailable) {
      try {
        const outcome = await promptPwaInstall();
        if (outcome === 'accepted') {
          dismissPwaInstallHint();
          setAccepted(true);
        } else if (outcome === 'dismissed') {
          // Declining the system dialog is not a dismissal of the hint;
          // the consumed event falls back to the manual instructions.
          setManualOpen(true);
        }
      } catch {
        setManualOpen(true);
      }
      return;
    }
    setManualOpen((open) => !open);
  };

  if (variant === 'help') {
    return (
      <div className="pwa-install-help">
        <h3>📲 App installieren</h3>
        <ul>
          <li>Mit einem Icon auf dem Startbildschirm direkt öffnen.</li>
          <li>Danach auch ohne Netz für bereits geöffnete Gruppen nutzbar — eine Gruppe einmal online öffnen genügt.</li>
        </ul>
        {!platform.isIos && (
          <Button
            variant="primary"
            type="button"
            onClick={() => void handleInstall()}
            aria-expanded={snapshot.promptAvailable ? undefined : manualOpen}
            aria-controls={snapshot.promptAvailable ? undefined : manualId}
          >
            Installieren
          </Button>
        )}
        {platform.isIos && <ManualInstructions isIos />}
        {!platform.isIos && manualOpen && (
          <div id={manualId}>
            <ManualInstructions isIos={false} />
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="pwa-install-hint" aria-label="App installieren">
      <div className="pwa-install-hint-row">
        <div className="pwa-install-hint-copy">
          <strong>📲 App installieren</strong>
          <span>Icon auf dem Startbildschirm · danach offline für bereits geöffnete Gruppen</span>
        </div>
        <Button
          variant="primary"
          type="button"
          onClick={() => void handleInstall()}
          aria-expanded={snapshot.promptAvailable ? undefined : manualOpen}
          aria-controls={snapshot.promptAvailable ? undefined : manualId}
        >
          Installieren
        </Button>
        <IconButton variant="ghost" label="Installationshinweis ausblenden" onClick={dismissPwaInstallHint}>×</IconButton>
      </div>
      {!snapshot.promptAvailable && manualOpen && (
        <div id={manualId}>
          <ManualInstructions isIos={platform.isIos} />
        </div>
      )}
    </section>
  );
}

export default PwaInstallHint;
