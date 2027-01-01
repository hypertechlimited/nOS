import React, { useEffect, useState } from 'react';
import {
  Bluetooth,
  Bot,
  Camera,
  Clipboard,
  Globe,
  MapPin,
  Mic,
  Monitor,
  ShieldCheck,
} from 'lucide-react';
import {
  PRIVACY_MODULE_MAP,
  privacyMonitor,
  type PrivacyModuleId,
  type PrivacySnapshot,
} from '../../services/privacyMonitor';
import type { AppId, WindowLaunchArgs } from '../../types/os';

interface PrivacyIndicatorsProps {
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs) => void;
}

const MODULE_ICONS: Record<PrivacyModuleId, React.ComponentType<{ className?: string }>> = {
  mic: Mic,
  camera: Camera,
  location: MapPin,
  screen: Monitor,
  bluetooth: Bluetooth,
  clipboard: Clipboard,
  agent: Bot,
  network: Globe,
};

const DISPLAY_ORDER: PrivacyModuleId[] = [
  'camera',
  'mic',
  'location',
  'agent',
  'screen',
  'bluetooth',
  'clipboard',
  'network',
];

export const PrivacyIndicators: React.FC<PrivacyIndicatorsProps> = ({ onOpenApp }) => {
  const [snap, setSnap] = useState<PrivacySnapshot>(() => privacyMonitor.getSnapshot());

  useEffect(() => {
    return privacyMonitor.subscribe(() => setSnap(privacyMonitor.getSnapshot()));
  }, []);

  const activeOrdered = DISPLAY_ORDER.filter((id) => snap.modules[id]?.active);
  const blockedCount = snap.blockedModules.length;

  return (
    <div className="flex shrink-0 items-center gap-0.5" aria-label="Privacy and hardware indicators">
      {activeOrdered.map((id) => {
        const meta = PRIVACY_MODULE_MAP[id];
        const status = snap.modules[id];
        const Icon = MODULE_ICONS[id];
        const sources = status.activeSources.length > 0 ? status.activeSources.join(', ') : 'Active';
        return (
          <button
            key={id}
            type="button"
            onClick={() => onOpenApp('security', { tab: 'sensors' })}
            title={`${meta.label} in use (${sources}) — click to manage in Security`}
            aria-label={`${meta.label} active: ${sources}. Open Security`}
            className="relative flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--nos-border-strong)] bg-[var(--nos-fill-hover)] px-1.5 text-[10.5px] font-semibold text-[var(--nos-text)] transition-colors hover:bg-[var(--nos-fill-active)]"
          >
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span
              className="nos-privacy-dot h-2 w-2 shrink-0 rounded-full"
              style={{
                backgroundColor: meta.dotColor,
                boxShadow: `0 0 8px ${meta.glowRgba}, 0 0 2px ${meta.dotColor}`,
              }}
              aria-hidden="true"
            />
            <span className="hidden xl:inline">{meta.shortLabel}</span>
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => onOpenApp('security', { tab: activeOrdered.length > 0 ? 'sensors' : 'guard' })}
        className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
        title={
          blockedCount > 0
            ? `Security & Privacy (${blockedCount} module${blockedCount === 1 ? '' : 's'} blocked)`
            : activeOrdered.length > 0
              ? `Security & Privacy (${activeOrdered.length} active)`
              : 'Security & Privacy'
        }
        aria-label="Open Security & Privacy"
      >
        <ShieldCheck className="h-3.5 w-3.5" />
        {(activeOrdered.length > 0 || blockedCount > 0) && (
          <span
            className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full ring-1 ring-[var(--nos-bg)]"
            style={{
              backgroundColor: activeOrdered.length > 0 ? '#10b981' : '#f59e0b',
              boxShadow:
                activeOrdered.length > 0
                  ? '0 0 6px rgba(16, 185, 129, 0.78)'
                  : '0 0 5px rgba(245, 158, 11, 0.65)',
            }}
            aria-hidden="true"
          />
        )}
      </button>
    </div>
  );
};

export default PrivacyIndicators;
