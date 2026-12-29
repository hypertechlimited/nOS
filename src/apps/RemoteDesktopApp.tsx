import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Eye,
  Maximize2,
  Minimize2,
  MonitorSmartphone,
  MousePointerClick,
  ShieldAlert,
  Square,
  WifiOff,
  X,
} from 'lucide-react';
import { isStaticMode } from '../lib/staticMode';
import { remoteBridge, type RemoteBridgeState, type RemoteMode } from '../services/remoteBridge';
import { OsSegmented } from '../components/ui/ExpressiveControls';
import type { AppRuntimeProps } from '../types/os';

type RemoteTab = 'host' | 'guest';

export const RemoteDesktopApp: React.FC<AppRuntimeProps> = ({ settings, notify }) => {
  const [tab, setTab] = useState<RemoteTab>('host');
  const [remote, setRemote] = useState<RemoteBridgeState>(() => remoteBridge.getState());
  const [joinCode, setJoinCode] = useState('');
  const [requestedMode, setRequestedMode] = useState<RemoteMode>('view');
  const lastMoveSentRef = useRef(0);

  useEffect(() => {
    remoteBridge.ensureListening();
    return remoteBridge.subscribe(() => setRemote(remoteBridge.getState()));
  }, []);

  if (isStaticMode()) {
    return (
      <div className="flex h-full flex-col items-center justify-center p-6 text-center text-xs text-[var(--nos-muted)]">
        <WifiOff className="mb-2 h-7 w-7 opacity-60" />
        <p className="text-sm font-semibold text-[var(--nos-text)]">Remote Access requires the live server</p>
        <p className="mt-1 max-w-xs">
          Workspace mirroring and consent-gated remote pointer control are unavailable in static preview mode.
        </p>
      </div>
    );
  }

  const copyCode = async () => {
    if (!remote.code) return;
    try {
      await navigator.clipboard.writeText(remote.code);
      notify('Invite code copied.', 'success', 'remote');
    } catch {
      notify('Unable to copy code.', 'warning', 'remote');
    }
  };

  const handleMirrorPointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (remote.role !== 'guest' || remote.status !== 'active' || remote.mode !== 'control') return;
    const now = Date.now();
    if (now - lastMoveSentRef.current < 50) return;
    lastMoveSentRef.current = now;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    remoteBridge.sendInput({
      kind: 'move',
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    });
  };

  const handleMirrorClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (remote.role !== 'guest' || remote.status !== 'active' || remote.mode !== 'control') return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    remoteBridge.sendInput({
      kind: 'click',
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden text-xs">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] px-3 py-2.5">
        <OsSegmented<RemoteTab>
          size="sm"
          value={tab}
          reducedMotion={settings.reducedMotion}
          onChange={setTab}
          options={[
            { id: 'host', label: 'Share Workspace' },
            { id: 'guest', label: 'Connect to Peer' },
          ]}
        />
        {remote.status !== 'idle' && (
          <button type="button" onClick={() => remoteBridge.stop()} className="nos-btn nos-btn-danger px-2.5 py-1 text-[11px]">
            <Square className="h-3 w-3" /> Stop Session
          </button>
        )}
      </div>

      <div className="shrink-0 border-b border-[var(--nos-border)] bg-white/[0.02] px-3 py-1.5 text-[11px] text-[var(--nos-muted)]">
        Mirrors and controls the nOS virtual workspace only. Every session requires explicit host approval and can be ended immediately.
      </div>

      {remote.error && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-red-400/30 bg-red-500/10 px-3 py-2 text-[11px] text-red-200">
          <span>{remote.error}</span>
          <button type="button" onClick={() => remoteBridge.clearError()} aria-label="Dismiss error">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'host' && (
          <div className="mx-auto max-w-lg space-y-4">
            {remote.role !== 'host' || remote.status === 'idle' ? (
              <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-5 text-center">
                <MonitorSmartphone className="mx-auto h-7 w-7 text-[var(--nos-primary)]" />
                <h2 className="text-sm font-semibold">Share your nOS workspace</h2>
                <p className="text-[11px] text-[var(--nos-muted)]">
                  Generate a one-time 6-character invite code so another signed-in user can view or assist inside your nOS desktop.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const ok = remoteBridge.startHost();
                    if (!ok) notify('Connect to server before starting a share.', 'warning', 'remote');
                  }}
                  className="nos-btn nos-btn-primary mx-auto"
                >
                  Start Sharing Session
                </button>
              </div>
            ) : (
              <>
                <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--nos-muted)]">
                        Invite Code
                      </div>
                      <div className="mt-0.5 font-mono-tabular text-2xl font-bold tracking-[0.22em]">
                        {remote.code}
                      </div>
                      {remote.expiresAt && (
                        <div className="mt-1 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                          Expires {new Date(remote.expiresAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      )}
                    </div>
                    <button type="button" onClick={() => void copyCode()} className="nos-btn px-3 py-1.5 text-xs">
                      <Copy className="h-3.5 w-3.5" /> Copy Code
                    </button>
                  </div>
                </div>

                {remote.pendingRequest && (
                  <div className="space-y-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
                    <div className="flex items-start gap-2.5">
                      <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div>
                        <div className="text-xs font-semibold text-amber-100">
                          {remote.pendingRequest.guestDisplayName} (@{remote.pendingRequest.guestUsername}) requested access
                        </div>
                        <div className="mt-0.5 text-[11px] text-amber-200/80">
                          Requested mode: {remote.pendingRequest.requestedMode === 'control' ? 'Remote Control' : 'View Only'}
                        </div>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          remoteBridge.approveRequest(
                            remote.pendingRequest!.code,
                            remote.pendingRequest!.guestSocketId,
                            'view'
                          )
                        }
                        className="nos-btn px-2.5 py-1.5 text-[11px]"
                      >
                        <Eye className="h-3.5 w-3.5" /> Approve View Only
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          remoteBridge.approveRequest(
                            remote.pendingRequest!.code,
                            remote.pendingRequest!.guestSocketId,
                            'control'
                          )
                        }
                        className="nos-btn nos-btn-primary px-2.5 py-1.5 text-[11px]"
                      >
                        <MousePointerClick className="h-3.5 w-3.5" /> Approve Control
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          remoteBridge.denyRequest(
                            remote.pendingRequest!.code,
                            remote.pendingRequest!.guestSocketId
                          )
                        }
                        className="nos-btn nos-btn-danger px-2.5 py-1.5 text-[11px]"
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                )}

                {remote.status === 'active' && (
                  <div className="space-y-3 rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-emerald-100">
                          Sharing with {remote.peerDisplayName} (@{remote.peerUsername})
                        </div>
                        <div className="mt-0.5 text-[11px] text-emerald-200/80">
                          Current permission: {remote.mode === 'control' ? 'Remote Control' : 'View Only'}
                        </div>
                      </div>
                      <OsSegmented<RemoteMode>
                        size="sm"
                        value={remote.mode}
                        reducedMotion={settings.reducedMotion}
                        onChange={(m) => remoteBridge.setMode(m)}
                        options={[
                          { id: 'view', label: 'View Only' },
                          { id: 'control', label: 'Control' },
                        ]}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {tab === 'guest' && (
          <div className="space-y-4">
            {remote.role !== 'guest' || remote.status !== 'active' ? (
              <div className="mx-auto max-w-md space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-5">
                <h2 className="text-sm font-semibold">Connect to a shared workspace</h2>
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Enter 6-character code"
                  className="nos-input font-mono-tabular text-center text-base tracking-[0.2em]"
                />
                <OsSegmented<RemoteMode>
                  size="sm"
                  value={requestedMode}
                  reducedMotion={settings.reducedMotion}
                  onChange={setRequestedMode}
                  options={[
                    { id: 'view', label: 'View Only' },
                    { id: 'control', label: 'Request Control' },
                  ]}
                />
                <button
                  type="button"
                  disabled={joinCode.trim().length !== 6 || remote.status === 'requesting'}
                  onClick={() => remoteBridge.requestJoin(joinCode.trim(), requestedMode)}
                  className="nos-btn nos-btn-primary w-full justify-center"
                >
                  {remote.status === 'requesting'
                    ? `Waiting for ${remote.peerDisplayName || 'host'} approval…`
                    : 'Request Access'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[var(--nos-text)]">
                    Connected to {remote.peerDisplayName} ·{' '}
                    <span className={remote.mode === 'control' ? 'text-emerald-400' : 'text-amber-400'}>
                      {remote.mode === 'control' ? 'Control Enabled' : 'View Only'}
                    </span>
                  </span>
                  <span className="font-mono-tabular text-[var(--nos-muted)]">
                    {remote.mirror?.windows.length || 0} windows
                  </span>
                </div>

                <div
                  onMouseMove={handleMirrorPointerMove}
                  onClick={handleMirrorClick}
                  className="relative aspect-[16/9] w-full overflow-hidden rounded-2xl border border-[var(--nos-border-strong)] bg-slate-950/90"
                  style={{ cursor: remote.mode === 'control' ? 'crosshair' : 'default' }}
                >
                  {remote.mirror && remote.mirror.windows.length > 0 ? (
                    remote.mirror.windows
                      .slice()
                      .sort((a, b) => a.zIndex - b.zIndex)
                      .filter((w) => !w.minimized)
                      .map((win) => {
                        const wsW = Math.max(1, remote.mirror!.workspaceWidth);
                        const wsH = Math.max(1, remote.mirror!.workspaceHeight);
                        const left = win.maximized ? 0 : (win.x / wsW) * 100;
                        const top = win.maximized ? 0 : (win.y / wsH) * 100;
                        const width = win.maximized ? 100 : (win.width / wsW) * 100;
                        const height = win.maximized ? 100 : (win.height / wsH) * 100;
                        return (
                          <div
                            key={win.id}
                            style={{
                              left: `${left}%`,
                              top: `${top}%`,
                              width: `${width}%`,
                              height: `${height}%`,
                              zIndex: win.zIndex,
                            }}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (remote.mode === 'control') {
                                remoteBridge.sendInput({ kind: 'focus', windowId: win.id });
                              }
                            }}
                            className={`absolute flex flex-col overflow-hidden rounded-lg border bg-slate-900/85 shadow-sm ${
                              win.focused ? 'border-[var(--nos-primary)]' : 'border-white/20'
                            }`}
                          >
                            <div className="flex shrink-0 items-center justify-between gap-1 border-b border-white/10 bg-black/40 px-2 py-1">
                              <span className="truncate text-[10px] font-medium text-white">{win.title}</span>
                              {remote.mode === 'control' && (
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    aria-label="Minimize remote window"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      remoteBridge.sendInput({ kind: 'minimize', windowId: win.id });
                                    }}
                                    className="rounded p-0.5 text-slate-300 hover:bg-white/15"
                                  >
                                    <Minimize2 className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Maximize remote window"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      remoteBridge.sendInput({ kind: 'maximize', windowId: win.id });
                                    }}
                                    className="rounded p-0.5 text-slate-300 hover:bg-white/15"
                                  >
                                    <Maximize2 className="h-2.5 w-2.5" />
                                  </button>
                                  <button
                                    type="button"
                                    aria-label="Close remote window"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      remoteBridge.sendInput({ kind: 'close', windowId: win.id });
                                    }}
                                    className="rounded p-0.5 text-red-300 hover:bg-red-500/25"
                                  >
                                    <X className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              )}
                            </div>
                            <div className="flex flex-1 items-center justify-center p-2 text-[10px] text-slate-400">
                              <span className="font-mono-tabular">{win.appId}</span>
                            </div>
                          </div>
                        );
                      })
                  ) : (
                    <div className="flex h-full items-center justify-center text-[11px] text-slate-400">
                      Waiting for host workspace snapshot…
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default RemoteDesktopApp;
