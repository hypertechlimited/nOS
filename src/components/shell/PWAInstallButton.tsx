import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
  label?: string;
  className?: string;
  onInstalled?: () => void;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  compact = false,
  label = 'Install App',
  className = '',
  onInstalled,
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleInstall = async () => {
    if (isInstallable) {
      const ok = await install();
      if (ok) onInstalled?.();
    } else {
      setShowGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstall()}
        className={`nos-btn nos-btn-primary ${compact ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'} ${className}`}
      >
        {isIOS && !isInstallable ? (
          <Share className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <Download className="h-3.5 w-3.5 shrink-0" />
        )}
        <span>{isIOS && !isInstallable ? 'Add to Home' : label}</span>
      </button>

      {showGuide && (
        <div
          className="nos-no-print fixed inset-0 z-[120] flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
          onClick={() => setShowGuide(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Install nOS Guide"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="nos-glass-strong w-full max-w-sm rounded-3xl p-6 text-left shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-base font-semibold">Install nOS on your device</h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="rounded-lg p-1 hover:bg-white/10"
                aria-label="Close install guide"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[var(--nos-muted)]">
              {isIOS ? (
                <>
                  1. Tap the <strong>Share</strong> button in Safari&apos;s toolbar.
                  <br />
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  <br />
                  3. Tap <strong>Add</strong> to launch nOS fullscreen like a native app.
                </>
              ) : (
                <>
                  Open your browser menu or click the install icon in the address bar to install nOS as a standalone desktop or mobile app.
                </>
              )}
            </p>
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="nos-btn nos-btn-primary mt-4 w-full text-xs"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
