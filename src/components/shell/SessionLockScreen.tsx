import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, Unlock } from 'lucide-react';
import type { PublicUser, UserSettings } from '../../types/os';
import { AvatarBadge } from '../AvatarBadge';
import { agentBroker } from '../../services/agentBroker';

interface SessionLockScreenProps {
  locked: boolean;
  user: PublicUser;
  settings: UserSettings;
  onUnlock: () => void;
}

export const SessionLockScreen: React.FC<SessionLockScreenProps> = ({
  locked,
  user,
  settings,
  onUnlock,
}) => {
  const [now, setNow] = useState(() => new Date());
  const [brokerState, setBrokerState] = useState(() => agentBroker.getState());

  useEffect(() => {
    if (!locked) return;
    setNow(new Date());
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    const unsub = agentBroker.subscribe(() => setBrokerState(agentBroker.getState()));
    return () => {
      window.clearInterval(t);
      unsub();
    };
  }, [locked]);

  useEffect(() => {
    if (!locked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onUnlock();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [locked, onUnlock]);

  if (!locked) return null;

  const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Session locked"
      className="fixed inset-0 z-[1300] flex flex-col items-center justify-center bg-black/72 p-6 text-center backdrop-blur-2xl"
    >
      <div className="nos-panel-enter flex w-full max-w-sm flex-col items-center gap-5">
        <div>
          <div className="font-mono-tabular text-5xl font-semibold tracking-tight text-white">
            {timeStr}
          </div>
          <div className="mt-1 text-xs text-white/70">{dateStr}</div>
        </div>

        <div className="nos-glass-strong flex w-full flex-col items-center gap-3 rounded-3xl border border-[var(--nos-border-strong)] p-6 shadow-2xl">
          <AvatarBadge displayName={user.displayName} avatar={settings.avatar} size="md" />
          <div>
            <div className="text-sm font-semibold text-[var(--nos-text)]">{user.displayName}</div>
            <div className="mt-0.5 flex items-center justify-center gap-1 text-[11px] text-[var(--nos-muted)]">
              <Lock className="h-3 w-3 text-[var(--nos-primary)]" />
              <span>Session locked · Windows hidden</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] text-[var(--nos-text-success)]">
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>
              {brokerState.activeSession
                ? 'Active agent session paused safely'
                : 'All agent tool calls suspended'}
            </span>
          </div>

          <button
            type="button"
            onClick={onUnlock}
            className="nos-btn nos-btn-primary mt-1 w-full justify-center py-2.5 text-xs"
          >
            <Unlock className="h-3.5 w-3.5" />
            Unlock Workspace
          </button>
          <p className="text-[10px] text-[var(--nos-muted)]">Press Enter or Space to resume</p>
        </div>
      </div>
    </div>
  );
};
