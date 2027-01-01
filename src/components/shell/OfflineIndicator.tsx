import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export const OfflineIndicator: React.FC = () => {
  const [online, setOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        background: 'var(--nos-overlay-bg)',
        borderColor: 'var(--nos-warning)',
        color: 'var(--nos-text-warning)',
      }}
      className="pointer-events-none fixed left-1/2 top-12 z-[95] flex -translate-x-1/2 items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] font-medium shadow-md backdrop-blur-xl"
    >
      <WifiOff className="h-3.5 w-3.5" />
      <span>Offline mode — local apps &amp; cached assets remain available</span>
    </div>
  );
};
