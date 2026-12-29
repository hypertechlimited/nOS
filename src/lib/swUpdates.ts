export interface SwUpdateState {
  updateReady: boolean;
  version: string | null;
}

type Listener = (state: SwUpdateState) => void;

const listeners = new Set<Listener>();
let waitingWorker: ServiceWorker | null = null;
let currentState: SwUpdateState = { updateReady: false, version: null };
let initialized = false;

function emit(patch: Partial<SwUpdateState>) {
  currentState = { ...currentState, ...patch };
  for (const fn of listeners) fn(currentState);
}

function queryWorkerVersion(worker: ServiceWorker | null) {
  if (!worker) return;
  try {
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => {
      if (event.data && typeof event.data.cacheName === 'string') {
        emit({ version: event.data.cacheName });
      }
    };
    worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
  } catch {
    // ignore postMessage errors in restricted contexts
  }
}

export function subscribeSwUpdates(listener: Listener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function applyWaitingSwUpdate(): void {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  } else {
    window.location.reload();
  }
}

export function initServiceWorkerUpdates(): void {
  if (initialized || typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  if (!import.meta.env.PROD) return;
  initialized = true;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/';
    const swUrl = `${base}sw.js`;
    navigator.serviceWorker
      .register(swUrl, { scope: base })
      .then((reg) => {
        if (reg.active) queryWorkerVersion(reg.active);
        if (reg.waiting && navigator.serviceWorker.controller) {
          waitingWorker = reg.waiting;
          emit({ updateReady: true });
        }

        reg.addEventListener('updatefound', () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              waitingWorker = installing;
              emit({ updateReady: true });
            }
          });
        });

        // Poll gently for updated deploys every 15 minutes while active
        setInterval(() => {
          reg.update().catch(() => {});
        }, 15 * 60 * 1000);
      })
      .catch(() => {});
  });
}
