import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Bluetooth,
  Bot,
  Camera,
  CheckCircle2,
  Clipboard,
  FlaskConical,
  Globe,
  Lock,
  MapPin,
  Mic,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  ScanSearch,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Square,
  Trash2,
  Unlock,
} from 'lucide-react';
import { PrivacySecuritySection } from '../components/settings/PrivacySecuritySection';
import { ThreatTelemetryChart } from '../components/security/ThreatTelemetryChart';
import { OsSegmented, OsSwitch } from '../components/ui/ExpressiveControls';
import { OsSectionCard } from '../components/ui/SystemPrimitives';
import { formatBytes } from '../lib/api';
import {
  auditWrappedPackage,
  evaluateSecurityPosture,
  evaluateUrlSafety,
  type HeuristicSensitivity,
} from '../lib/securityScanner';
import { agentBroker } from '../services/agentBroker';
import {
  antivirusService,
  type AntivirusScanReport,
  type QuarantineRecord,
  type ThreatTelemetryEvent,
} from '../services/antivirusService';
import { platformHal } from '../services/hal';
import {
  PRIVACY_MODULES,
  PRIVACY_MODULE_MAP,
  privacyMonitor,
  type PrivacyModuleId,
  type PrivacySnapshot,
} from '../services/privacyMonitor';
import { pwaStore } from '../services/pwaStore';
import type { AgentBrokerState, AppRuntimeProps, WrappedPwaPackage } from '../types/os';

type SecurityTab = 'overview' | 'antivirus' | 'webshield' | 'sensors' | 'guard' | 'log';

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

function resolveSecurityTab(raw?: string): SecurityTab {
  if (raw === 'antivirus' || raw === 'scan' || raw === 'quarantine') return 'antivirus';
  if (raw === 'webshield' || raw === 'web') return 'webshield';
  if (raw === 'sensors' || raw === 'hardware') return 'sensors';
  if (raw === 'guard' || raw === 'privacy') return 'guard';
  if (raw === 'log' || raw === 'audit') return 'log';
  return 'overview';
}

function formatTimeAgo(ts: number | null): string {
  if (!ts) return 'Never';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 5) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export const SecurityApp: React.FC<AppRuntimeProps> = ({
  args,
  settings,
  updateSettings,
  openApp,
  notify,
  playSound,
  onTitleChange,
}) => {
  const [tab, setTab] = useState<SecurityTab>(() => resolveSecurityTab(args?.tab));
  const [snap, setSnap] = useState<PrivacySnapshot>(() => privacyMonitor.getSnapshot());
  const [broker, setBroker] = useState<AgentBrokerState>(() => agentBroker.getState());
  const [avConfig, setAvConfig] = useState(() => antivirusService.getConfig());
  const [scanHistory, setScanHistory] = useState<AntivirusScanReport[]>(() =>
    antivirusService.getScanHistory()
  );
  const [telemetryEvents, setTelemetryEvents] = useState<ThreatTelemetryEvent[]>(() =>
    antivirusService.getThreatTelemetry()
  );
  const [quarantineItems, setQuarantineItems] = useState<QuarantineRecord[]>([]);
  const [wrappedApps, setWrappedApps] = useState<WrappedPwaPackage[]>(() => pwaStore.list());
  const [moduleFilter, setModuleFilter] = useState<PrivacyModuleId | 'all'>('all');
  const [scanningMode, setScanningMode] = useState<'quick' | 'deep' | null>(null);
  const [urlCheckInput, setUrlCheckInput] = useState('https://example.com');
  const [blockHostInput, setBlockHostInput] = useState('');
  const [allowHostInput, setAllowHostInput] = useState('');

  const refreshQuarantine = useCallback(async () => {
    try {
      const list = await antivirusService.listQuarantinedItems();
      setQuarantineItems(list);
    } catch {
      setQuarantineItems([]);
    }
  }, []);

  useEffect(() => {
    onTitleChange?.('Hybrid Security Guard');
  }, [onTitleChange]);

  useEffect(() => {
    void refreshQuarantine();
    const unsubPriv = privacyMonitor.subscribe(() => setSnap(privacyMonitor.getSnapshot()));
    const unsubAgent = agentBroker.subscribe(() => setBroker(agentBroker.getState()));
    const unsubAv = antivirusService.subscribe(() => {
      setAvConfig(antivirusService.getConfig());
      setScanHistory([...antivirusService.getScanHistory()]);
      setTelemetryEvents([...antivirusService.getThreatTelemetry()]);
      void refreshQuarantine();
    });
    const unsubPwa = pwaStore.subscribe(() => setWrappedApps(pwaStore.list()));
    return () => {
      unsubPriv();
      unsubAgent();
      unsubAv();
      unsubPwa();
    };
  }, [refreshQuarantine]);

  useEffect(() => {
    if (args?.tab) {
      setTab(resolveSecurityTab(args.tab));
    }
  }, [args?.tab]);

  const filteredEvents = useMemo(() => {
    if (moduleFilter === 'all') return snap.events;
    return snap.events.filter((e) => e.module === moduleFilter);
  }, [moduleFilter, snap.events]);

  const latestScan = scanHistory[0] || null;
  const activeCount = snap.activeModules.length;
  const blockedCount = snap.blockedModules.length;
  const safeModeOn = settings.agentSecurity?.readOnlySafeMode !== false;

  const postureItems = useMemo(
    () =>
      evaluateSecurityPosture({
        webShieldEnabled: avConfig.webShieldEnabled,
        fileShieldEnabled: avConfig.fileShieldEnabled,
        agentSafeMode: safeModeOn,
        redactSecrets: settings.agentSecurity?.redactSecrets !== false,
        quarantineCount: quarantineItems.length,
        lastScanAt: latestScan?.finishedAt ?? null,
        lastScanThreats: latestScan?.threatsFound ?? 0,
      }),
    [
      avConfig.fileShieldEnabled,
      avConfig.webShieldEnabled,
      latestScan?.finishedAt,
      latestScan?.threatsFound,
      quarantineItems.length,
      safeModeOn,
      settings.agentSecurity?.redactSecrets,
    ]
  );

  const inspectedUrlReport = useMemo(
    () => evaluateUrlSafety(urlCheckInput, avConfig),
    [urlCheckInput, avConfig]
  );

  const appAudits = useMemo(
    () =>
      wrappedApps.map((pkg) =>
        auditWrappedPackage({
          id: pkg.id,
          name: pkg.name,
          mode: pkg.mode,
          url: pkg.url,
          html: pkg.html,
          capabilities: pkg.capabilities,
        })
      ),
    [wrappedApps]
  );

  const handleRunScan = async (mode: 'quick' | 'deep') => {
    setScanningMode(mode);
    try {
      const report = await antivirusService.runVfsScan(mode);
      setScanHistory([...antivirusService.getScanHistory()]);
      playSound(report.flaggedFiles > 0 ? 'error' : 'sync');
      notify(
        report.flaggedFiles > 0
          ? `${mode === 'deep' ? 'Deep' : 'Quick'} scan flagged ${report.flaggedFiles} file(s).`
          : `${mode === 'deep' ? 'Deep' : 'Quick'} scan clean (${report.filesScanned} file(s) checked).`,
        report.flaggedFiles > 0 ? 'warning' : 'success',
        'security'
      );
      setTab('antivirus');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Workspace scan failed.', 'error', 'security');
    } finally {
      setScanningMode(null);
    }
  };

  const handleCreateEicarSample = async () => {
    try {
      const filePath = await antivirusService.createEicarTestFile();
      notify(`Created standard EICAR test sample at ${filePath}. Running quick scan…`, 'info', 'security');
      await handleRunScan('quick');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not create EICAR sample.', 'error', 'security');
    }
  };

  const handleQuarantineFile = async (filePath: string, findings: AntivirusScanReport['items'][number]['findings']) => {
    try {
      const rec = await antivirusService.quarantineVfsFile(filePath, findings);
      await refreshQuarantine();
      playSound('trash');
      notify(`Isolated "${rec.name}" into Quarantine Vault.`, 'success', 'security');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Quarantine failed.', 'error', 'security');
    }
  };

  const handleRestoreQuarantine = async (id: string) => {
    try {
      const restored = await antivirusService.restoreQuarantinedItem(id);
      await refreshQuarantine();
      playSound('sync');
      notify(`Restored quarantined file to ${restored}.`, 'success', 'security');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Restore failed.', 'error', 'security');
    }
  };

  const handlePurgeQuarantine = async (id: string) => {
    try {
      await antivirusService.deleteQuarantinedItem(id);
      await refreshQuarantine();
      playSound('trash');
      notify('Permanently deleted quarantined artifact.', 'info', 'security');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed.', 'error', 'security');
    }
  };

  const handleToggleModule = (id: PrivacyModuleId, allowed: boolean) => {
    const nextBlocked = !allowed;
    privacyMonitor.setBlocked(id, nextBlocked);
    if (nextBlocked) {
      antivirusService.recordTelemetryEvent({
        source: 'privacy-sensors',
        severity: 'medium',
        label: `${PRIVACY_MODULE_MAP[id].label} sensor access blocked`,
        count: 1,
      });
    }
    if (nextBlocked && id === 'screen' && platformHal.power.isWakeLockActive()) {
      void platformHal.power.setWakeLock(false).catch(() => {});
    }
    if (nextBlocked && id === 'agent' && (broker.status === 'active' || broker.status === 'paused')) {
      agentBroker.stopSession('Stopped when Agent access was blocked in Security');
    }
    notify(
      nextBlocked
        ? `${PRIVACY_MODULE_MAP[id].label} access blocked.`
        : `${PRIVACY_MODULE_MAP[id].label} access allowed.`,
      nextBlocked ? 'warning' : 'success',
      'security'
    );
  };

  const handleLogHeuristicProbe = () => {
    const highRiskCount = appAudits.filter((a) => a.riskLevel === 'high').length;
    antivirusService.recordTelemetryEvent({
      source: highRiskCount > 0 ? 'app-audit' : 'web-shield',
      severity: highRiskCount > 0 ? 'high' : 'low',
      label:
        highRiskCount > 0
          ? `Audited ${highRiskCount} elevated capability package(s)`
          : 'Routine Web Shield & heuristic verification check',
      count: 1,
    });
    notify('Recorded security check telemetry.', 'info', 'security');
  };

  const handleAddRule = (list: 'blocklist' | 'allowlist') => {
    const raw = list === 'blocklist' ? blockHostInput : allowHostInput;
    const ok = antivirusService.addDomainRule(list, raw);
    if (!ok) {
      notify('Enter a valid domain host such as tracker.example.com', 'warning', 'security');
      return;
    }
    if (list === 'blocklist') setBlockHostInput('');
    else setAllowHostInput('');
    notify(`Added host to Web Shield ${list}.`, 'success', 'security');
  };

  const postureWarnings = postureItems.filter((p) => p.status !== 'ok').length;

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--nos-bg)] text-[var(--nos-text)]">
      {/* Header Posture Summary */}
      <div className="shrink-0 border-b border-[var(--nos-border)] bg-[var(--nos-fill)] px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                broker.sessionLocked
                  ? 'border-[var(--nos-primary)]/45 bg-[var(--nos-primary)]/18 text-[var(--nos-primary)]'
                  : (latestScan?.flaggedFiles ?? 0) > 0
                    ? 'border-red-500/45 bg-red-500/15 text-[var(--nos-text-danger)]'
                    : postureWarnings > 0
                      ? 'border-amber-500/45 bg-amber-500/15 text-[var(--nos-text-warning)]'
                      : 'border-emerald-500/40 bg-emerald-500/15 text-[var(--nos-text-success)]'
              }`}
            >
              {broker.sessionLocked ? (
                <Lock className="h-4.5 w-4.5" />
              ) : (latestScan?.flaggedFiles ?? 0) > 0 ? (
                <ShieldAlert className="h-4.5 w-4.5" />
              ) : (
                <ShieldCheck className="h-4.5 w-4.5" />
              )}
            </span>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">
                {broker.sessionLocked
                  ? 'Session Locked — Agents & Automated Tools Paused'
                  : (latestScan?.flaggedFiles ?? 0) > 0
                    ? `${latestScan.flaggedFiles} Flagged File(s) Require Review`
                    : avConfig.webShieldEnabled && avConfig.fileShieldEnabled
                      ? 'Hybrid Internet Antivirus & Privacy Guard Active'
                      : 'Shield Protection Partially Paused'}
              </div>
              <div className="font-mono-tabular text-[11px] text-[var(--nos-muted)]">
                Web Shield {avConfig.webShieldEnabled ? 'On' : 'Off'}
                {' · '}
                File Shield {avConfig.fileShieldEnabled ? 'On' : 'Off'}
                {' · '}
                Vault {quarantineItems.length}
                {' · '}
                {activeCount} Sensor(s) Active / {blockedCount} Blocked
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={scanningMode !== null}
              onClick={() => void handleRunScan('quick')}
              className="nos-btn nos-btn-primary py-1.5 px-2.5 text-[11px]"
            >
              <ScanSearch className={`h-3.5 w-3.5 ${scanningMode === 'quick' ? 'animate-spin' : ''}`} />
              {scanningMode === 'quick' ? 'Scanning…' : 'Quick Scan'}
            </button>
            {(broker.status === 'active' || broker.status === 'paused') && (
              <button
                type="button"
                onClick={() => {
                  agentBroker.stopSession('Stopped from Security Guard');
                  notify('Stopped active agent session.', 'warning', 'security');
                }}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 text-[11px] font-semibold text-[var(--nos-text-danger)] transition hover:bg-red-500/25"
              >
                <Square className="h-3 w-3 fill-current" />
                Stop Agent
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (broker.sessionLocked) {
                  agentBroker.unlockSession();
                  notify('Session unlocked.', 'success', 'security');
                } else {
                  agentBroker.lockSession('Locked from Security Guard');
                  notify('Session locked. Agent control paused.', 'warning', 'security');
                }
              }}
              className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--nos-border-strong)] bg-[var(--nos-fill)] px-2.5 text-[11px] font-semibold text-[var(--nos-text)] transition hover:bg-[var(--nos-fill-hover)]"
            >
              {broker.sessionLocked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
              {broker.sessionLocked ? 'Unlock' : 'Lock'}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mt-3 flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Security sections">
          {(
            [
              { id: 'overview', label: 'Posture Overview', icon: ShieldCheck },
              {
                id: 'antivirus',
                label: `Antivirus & Vault (${quarantineItems.length})`,
                icon: ScanSearch,
              },
              { id: 'webshield', label: 'Internet Web Shield', icon: Globe },
              { id: 'sensors', label: 'Hardware Sensors', icon: Shield },
              { id: 'guard', label: 'Agent & Data Guard', icon: Lock },
              { id: 'log', label: `Audit Log (${snap.events.length})`, icon: Activity },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const selected = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition ${
                  selected
                    ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                    : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'overview' && (
          <div className="space-y-4">
            {/* Concrete Factual Metrics */}
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3.5 py-2.5">
                <div className="text-[10.5px] font-medium text-[var(--nos-muted)]">Last Workspace Scan</div>
                <div className="font-mono-tabular mt-1 text-sm font-semibold text-[var(--nos-text)]">
                  {latestScan ? `${latestScan.filesScanned} file(s)` : 'Not Run'}
                </div>
                <div className="text-[10px] text-[var(--nos-muted)]">
                  {latestScan ? `${formatTimeAgo(latestScan.finishedAt)} · ${latestScan.durationMs}ms` : 'Run Quick Scan to verify'}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3.5 py-2.5">
                <div className="text-[10.5px] font-medium text-[var(--nos-muted)]">Quarantine Vault</div>
                <div className="font-mono-tabular mt-1 text-sm font-semibold text-[var(--nos-text)]">
                  {quarantineItems.length} Isolated
                </div>
                <div className="text-[10px] text-[var(--nos-muted)]">
                  Stored safely in home:/.nos/antivirus
                </div>
              </div>

              <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3.5 py-2.5">
                <div className="text-[10.5px] font-medium text-[var(--nos-muted)]">Web Shield Filter Rules</div>
                <div className="font-mono-tabular mt-1 text-sm font-semibold text-[var(--nos-text)]">
                  {avConfig.blocklist.length} Blocked · {avConfig.allowlist.length} Trusted
                </div>
                <div className="text-[10px] text-[var(--nos-muted)]">
                  Inspects Browser &amp; PWA destinations
                </div>
              </div>

              <div className="rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3.5 py-2.5">
                <div className="text-[10.5px] font-medium text-[var(--nos-muted)]">Installed Web Apps Audited</div>
                <div className="font-mono-tabular mt-1 text-sm font-semibold text-[var(--nos-text)]">
                  {appAudits.length} Package(s)
                </div>
                <div className="text-[10px] text-[var(--nos-muted)]">
                  {appAudits.filter((a) => a.riskLevel === 'high').length} high-risk capability profile
                </div>
              </div>
            </div>

            {/* Interactive D3 Threat Frequency & Malware Source Distribution Chart */}
            <ThreatTelemetryChart
              events={telemetryEvents}
              onSimulateSample={handleLogHeuristicProbe}
            />

            {/* Actionable Security Posture Checklist */}
            <OsSectionCard
              title="Security Posture Checklist"
              subtitle="Live verification of Web Shield, Workspace Antivirus, Agent Safe Mode, and Quarantine Isolation."
            >
              <div className="space-y-2">
                {postureItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      {item.status === 'ok' ? (
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nos-text-success)]" />
                      ) : item.status === 'warn' ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nos-text-warning)]" />
                      ) : (
                        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nos-text-danger)]" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[var(--nos-text)]">{item.label}</div>
                        <div className="mt-0.5 text-[11px] leading-snug text-[var(--nos-muted)]">
                          {item.detail}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab(item.actionTab)}
                      className="nos-btn shrink-0 py-1 px-2.5 text-[11px]"
                    >
                      {item.actionLabel}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </OsSectionCard>

            {/* Installed Wrapped App Capability Audit */}
            <OsSectionCard
              title="Installed Web App Capability Audit"
              subtitle="Audits wrapped PWAs and local HTML applets for elevated kernel permissions and URL/script safety."
              headerAction={
                <button
                  type="button"
                  onClick={() => openApp('browser')}
                  className="nos-btn py-1 px-2 text-[11px]"
                >
                  Open Browser
                </button>
              }
            >
              {appAudits.length === 0 ? (
                <p className="text-[11px] text-[var(--nos-muted)]">
                  No wrapped web applications currently installed. Use Browser or App Store to install sandboxed apps.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {appAudits.map((audit) => (
                    <div
                      key={audit.appId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--nos-text)]">{audit.appName}</div>
                        <div className="text-[10.5px] text-[var(--nos-muted)]">
                          {audit.notes.length > 0
                            ? audit.notes[0]
                            : audit.highRiskCapabilities.length > 0
                              ? `Elevated capabilities: ${audit.highRiskCapabilities.join(', ')}`
                              : 'Standard sandbox permissions'}
                        </div>
                      </div>
                      <span
                        className={`font-mono-tabular shrink-0 text-[10px] font-semibold uppercase ${
                          audit.riskLevel === 'high'
                            ? 'text-[var(--nos-text-danger)]'
                            : audit.riskLevel === 'medium'
                              ? 'text-[var(--nos-text-warning)]'
                              : 'text-[var(--nos-text-success)]'
                        }`}
                      >
                        {audit.riskLevel} risk
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </OsSectionCard>
          </div>
        )}

        {tab === 'antivirus' && (
          <div className="space-y-4">
            {/* Engine Controls */}
            <OsSectionCard
              title="Antivirus & Real-Time Content Engine"
              subtitle="Heuristic & signature scanner checking VFS scripts, keys, EICAR test signatures, obfuscation, and double extensions."
              headerAction={
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={scanningMode !== null}
                    onClick={() => void handleRunScan('quick')}
                    className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px]"
                  >
                    <ScanSearch className="h-3.5 w-3.5" />
                    Quick Scan
                  </button>
                  <button
                    type="button"
                    disabled={scanningMode !== null}
                    onClick={() => void handleRunScan('deep')}
                    className="nos-btn py-1 px-2.5 text-[11px]"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${scanningMode === 'deep' ? 'animate-spin' : ''}`} />
                    Deep Scan
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateEicarSample()}
                    className="nos-btn py-1 px-2.5 text-[11px]"
                    title="Creates harmless standard EICAR test signature inside home:/Documents/ and runs Quick Scan"
                  >
                    <FlaskConical className="h-3.5 w-3.5" />
                    Test EICAR Sample
                  </button>
                </div>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <OsSwitch
                  checked={avConfig.fileShieldEnabled}
                  reducedMotion={settings.reducedMotion}
                  label="Real-Time File & Editor Guard"
                  description="Warn on suspicious signatures in Textpad & Files scans"
                  onChange={(next) => {
                    antivirusService.updateConfig({ fileShieldEnabled: next });
                    notify(next ? 'File Shield enabled.' : 'File Shield paused.', 'info', 'security');
                  }}
                />
                <div className="space-y-1.5 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[var(--nos-text)]">Heuristic Sensitivity</span>
                    <span className="font-mono-tabular uppercase text-[var(--nos-muted)]">
                      {avConfig.heuristicSensitivity}
                    </span>
                  </div>
                  <OsSegmented<HeuristicSensitivity>
                    size="sm"
                    value={avConfig.heuristicSensitivity}
                    reducedMotion={settings.reducedMotion}
                    onChange={(level) => antivirusService.updateConfig({ heuristicSensitivity: level })}
                    options={[
                      { id: 'standard', label: 'Standard' },
                      { id: 'strict', label: 'Strict Heuristics' },
                    ]}
                  />
                </div>
              </div>
            </OsSectionCard>

            {/* Latest Scan Findings */}
            <OsSectionCard
              title="Latest Scan Report"
              subtitle={
                latestScan
                  ? `Mode: ${latestScan.mode.toUpperCase()} · ${latestScan.filesScanned} file(s) inspected in ${latestScan.durationMs}ms · ${formatTimeAgo(latestScan.finishedAt)}`
                  : 'No workspace scans completed in this session yet.'
              }
            >
              {!latestScan ? (
                <p className="text-[11px] text-[var(--nos-muted)]">
                  Click Quick Scan to inspect Desktop, Documents, Downloads, and Notes, or Deep Scan to inspect the full VFS tree.
                </p>
              ) : latestScan.items.length === 0 ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-[11px] text-[var(--nos-text-success)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>All {latestScan.filesScanned} inspected file(s) passed cleanly with zero threats found.</span>
                </div>
              ) : (
                <div className="space-y-2">
                  {latestScan.items.map((item) => (
                    <div
                      key={item.path}
                      className="rounded-xl border border-red-500/35 bg-red-500/[0.06] p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-[var(--nos-text)]">{item.name}</span>
                            <span className="font-mono-tabular text-[10px] font-semibold uppercase text-[var(--nos-text-danger)]">
                              {item.riskLevel}
                            </span>
                          </div>
                          <div className="font-mono-tabular mt-0.5 truncate text-[10px] text-[var(--nos-muted)]">
                            {item.path} · {formatBytes(item.size)} · SHA-256 {item.sha256.slice(0, 16)}…
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleQuarantineFile(item.path, item.findings)}
                          className="nos-btn nos-btn-danger py-1 px-2.5 text-[11px]"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Quarantine
                        </button>
                      </div>
                      <ul className="mt-2 space-y-1 border-t border-[var(--nos-border)] pt-2 text-[11px]">
                        {item.findings.map((f) => (
                          <li key={f.id} className="text-[var(--nos-text)]">
                            <span className="font-mono-tabular mr-1.5 text-[10px] text-[var(--nos-text-danger)]">
                              [{f.ruleId}]
                            </span>
                            <span className="font-semibold">{f.title}</span> —{' '}
                            <span className="text-[var(--nos-muted)]">{f.detail}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </OsSectionCard>

            {/* Quarantine Vault */}
            <OsSectionCard
              title={`Quarantine Vault (${quarantineItems.length})`}
              subtitle="Isolated artifacts encoded away from active directories. Restore trusted false-positives or permanently purge threats."
            >
              {quarantineItems.length === 0 ? (
                <p className="text-[11px] text-[var(--nos-muted)]">
                  Quarantine Vault is currently empty.
                </p>
              ) : (
                <div className="space-y-2">
                  {quarantineItems.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[var(--nos-text)]">{rec.name}</span>
                          <span className="font-mono-tabular text-[10px] uppercase text-[var(--nos-text-warning)]">
                            {rec.riskLevel}
                          </span>
                        </div>
                        <div className="font-mono-tabular mt-0.5 truncate text-[10px] text-[var(--nos-muted)]">
                          Origin: {rec.originalPath} · {formatBytes(rec.size)} · SHA-256 {rec.sha256.slice(0, 14)}…
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleRestoreQuarantine(rec.id)}
                          className="nos-btn py-1 px-2 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" /> Restore
                        </button>
                        <button
                          type="button"
                          onClick={() => void handlePurgeQuarantine(rec.id)}
                          className="nos-btn nos-btn-danger py-1 px-2 text-[11px]"
                        >
                          <Trash2 className="h-3 w-3" /> Purge
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </OsSectionCard>
          </div>
        )}

        {tab === 'webshield' && (
          <div className="space-y-4">
            <OsSectionCard
              title="Internet Web Shield"
              subtitle="Protects Browser and wrapped Web Apps against Punycode phishing, embedded credential URLs, dangerous scripts, and unencrypted HTTP links."
            >
              <OsSwitch
                checked={avConfig.webShieldEnabled}
                reducedMotion={settings.reducedMotion}
                label="Enable Real-Time URL Protection"
                description="Inspect all external navigation inside nOS Browser before frame load"
                onChange={(next) => {
                  antivirusService.updateConfig({ webShieldEnabled: next });
                  notify(next ? 'Internet Web Shield enabled.' : 'Web Shield paused.', 'info', 'security');
                }}
              />
            </OsSectionCard>

            {/* Live URL Safety Inspector */}
            <OsSectionCard
              title="Live URL Safety Inspector"
              subtitle="Test any destination URL or link against active Web Shield rules and phishing heuristics."
            >
              <input
                type="text"
                value={urlCheckInput}
                onChange={(e) => setUrlCheckInput(e.target.value)}
                placeholder="https://example.com or http://..."
                className="nos-input font-mono-tabular w-full text-xs"
              />
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                  inspectedUrlReport.verdict === 'blocked'
                    ? 'border-red-500/40 bg-red-500/10'
                    : inspectedUrlReport.verdict === 'caution'
                      ? 'border-amber-500/40 bg-amber-500/10'
                      : 'border-emerald-500/35 bg-emerald-500/10'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold uppercase tracking-wide text-[11px]">
                    Verdict: {inspectedUrlReport.verdict}
                  </span>
                  <span className="font-mono-tabular text-[10.5px] text-[var(--nos-muted)]">
                    Host: {inspectedUrlReport.host || 'N/A'} · Scheme: {inspectedUrlReport.scheme}
                  </span>
                </div>
                {inspectedUrlReport.reasons.length === 0 ? (
                  <p className="mt-1 text-[11px] text-[var(--nos-text-success)]">
                    Destination passed heuristic checks with no suspicious indicators.
                  </p>
                ) : (
                  <ul className="mt-1.5 list-disc space-y-0.5 pl-4 text-[11px]">
                    {inspectedUrlReport.reasons.map((reason, idx) => (
                      <li key={idx}>{reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            </OsSectionCard>

            {/* Domain Blocklist & Allowlist */}
            <div className="grid gap-4 sm:grid-cols-2">
              <OsSectionCard
                title={`Domain Blocklist (${avConfig.blocklist.length})`}
                subtitle="Always block navigation to matching domains."
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddRule('blocklist');
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={blockHostInput}
                    onChange={(e) => setBlockHostInput(e.target.value)}
                    placeholder="phish-site.com"
                    className="nos-input font-mono-tabular flex-1 py-1.5 text-xs"
                  />
                  <button type="submit" className="nos-btn nos-btn-danger py-1.5 px-2.5 text-[11px]">
                    <Plus className="h-3.5 w-3.5" /> Block
                  </button>
                </form>
                <div className="space-y-1">
                  {avConfig.blocklist.length === 0 ? (
                    <p className="text-[11px] text-[var(--nos-muted)]">No custom blocked domains.</p>
                  ) : (
                    avConfig.blocklist.map((host) => (
                      <div
                        key={host}
                        className="flex items-center justify-between rounded-lg border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-mono-tabular truncate">{host}</span>
                        <button
                          type="button"
                          onClick={() => antivirusService.removeDomainRule('blocklist', host)}
                          className="text-[var(--nos-muted)] hover:text-[var(--nos-text-danger)]"
                          aria-label={`Remove ${host}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </OsSectionCard>

              <OsSectionCard
                title={`Trusted Allowlist (${avConfig.allowlist.length})`}
                subtitle="Bypass heuristic cautions for explicitly trusted domains."
              >
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleAddRule('allowlist');
                  }}
                  className="flex gap-1.5"
                >
                  <input
                    type="text"
                    value={allowHostInput}
                    onChange={(e) => setAllowHostInput(e.target.value)}
                    placeholder="internal.example.org"
                    className="nos-input font-mono-tabular flex-1 py-1.5 text-xs"
                  />
                  <button type="submit" className="nos-btn nos-btn-primary py-1.5 px-2.5 text-[11px]">
                    <Plus className="h-3.5 w-3.5" /> Trust
                  </button>
                </form>
                <div className="space-y-1">
                  {avConfig.allowlist.length === 0 ? (
                    <p className="text-[11px] text-[var(--nos-muted)]">No custom allowlisted domains.</p>
                  ) : (
                    avConfig.allowlist.map((host) => (
                      <div
                        key={host}
                        className="flex items-center justify-between rounded-lg border border-[var(--nos-border)] bg-[var(--nos-input-bg)] px-2.5 py-1.5 text-[11px]"
                      >
                        <span className="font-mono-tabular truncate">{host}</span>
                        <button
                          type="button"
                          onClick={() => antivirusService.removeDomainRule('allowlist', host)}
                          className="text-[var(--nos-muted)] hover:text-[var(--nos-text-danger)]"
                          aria-label={`Remove ${host}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </OsSectionCard>
            </div>
          </div>
        )}

        {tab === 'sensors' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--nos-muted)]">
              <span>
                Hardware &amp; sensor kill switches across nOS apps. Active sensors light up in the Top Bar.
              </span>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {PRIVACY_MODULES.map((meta) => {
                const status = snap.modules[meta.id];
                const Icon = MODULE_ICONS[meta.id];
                return (
                  <div
                    key={meta.id}
                    className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-3 transition ${
                      status.blocked
                        ? 'border-red-500/35 bg-red-500/[0.06]'
                        : status.active
                          ? 'border-[var(--nos-border-strong)] bg-[var(--nos-fill-hover)]'
                          : 'border-[var(--nos-border)] bg-[var(--nos-fill)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="relative mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--nos-border)] bg-[var(--nos-surface-soft)] text-[var(--nos-text)]">
                          <Icon className="h-4 w-4" />
                          {status.active && !status.blocked && (
                            <span
                              className="nos-privacy-dot absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--nos-bg)]"
                              style={{
                                backgroundColor: meta.dotColor,
                                boxShadow: `0 0 8px ${meta.glowRgba}`,
                              }}
                              aria-hidden="true"
                            />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold">{meta.label}</div>
                          <p className="mt-0.5 text-[11px] leading-snug text-[var(--nos-muted)]">
                            {meta.description}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-2">
                      <div className="min-w-0 text-[10.5px]">
                        {status.blocked ? (
                          <span className="inline-flex items-center gap-1 font-semibold text-[var(--nos-text-danger)]">
                            <ShieldOff className="h-3 w-3 shrink-0" />
                            Blocked
                          </span>
                        ) : status.active ? (
                          <span className="truncate font-semibold text-[var(--nos-text-success)]">
                            In use · {status.activeSources.join(', ') || 'Active'}
                          </span>
                        ) : (
                          <span className="text-[var(--nos-muted)]">
                            Idle · Last: {formatTimeAgo(status.lastUsedAt)}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {meta.id === 'screen' && status.active && (
                          <button
                            type="button"
                            onClick={() => void platformHal.power.setWakeLock(false).catch(() => {})}
                            className="rounded-md border border-[var(--nos-border)] bg-[var(--nos-fill)] px-1.5 py-0.5 text-[10px] font-medium hover:bg-[var(--nos-fill-hover)]"
                          >
                            Release
                          </button>
                        )}
                        <OsSwitch
                          checked={!status.blocked}
                          reducedMotion={settings.reducedMotion}
                          label={status.blocked ? 'Blocked' : 'Allowed'}
                          onChange={(allowed) => handleToggleModule(meta.id, allowed)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {tab === 'guard' && (
          <PrivacySecuritySection
            settings={settings}
            updateSettings={updateSettings}
            notify={notify}
          />
        )}

        {tab === 'log' && (
          <div className="space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setModuleFilter('all')}
                  className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                    moduleFilter === 'all'
                      ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                      : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)]'
                  }`}
                >
                  All
                </button>
                {PRIVACY_MODULES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setModuleFilter(m.id)}
                    className={`rounded-lg px-2 py-1 text-[11px] font-medium transition ${
                      moduleFilter === m.id
                        ? 'bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]'
                        : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)]'
                    }`}
                  >
                    {m.shortLabel}
                  </button>
                ))}
              </div>
              {snap.events.length > 0 && (
                <button
                  type="button"
                  onClick={() => privacyMonitor.clearHistory()}
                  className="flex items-center gap-1 rounded-lg border border-[var(--nos-border)] px-2 py-1 text-[11px] text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear Log
                </button>
              )}
            </div>

            {filteredEvents.length === 0 ? (
              <div className="rounded-2xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-4 py-8 text-center text-[11px] text-[var(--nos-muted)]">
                No hardware or privacy events recorded yet for this filter.
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredEvents.map((ev) => {
                  const meta = PRIVACY_MODULE_MAP[ev.module];
                  const Icon = MODULE_ICONS[ev.module];
                  const actionColor =
                    ev.action === 'blocked'
                      ? 'text-[var(--nos-text-danger)]'
                      : ev.action === 'started' || ev.action === 'pulse'
                        ? 'text-[var(--nos-text-success)]'
                        : ev.action === 'policy'
                          ? 'text-[var(--nos-text-warning)]'
                          : 'text-[var(--nos-muted)]';
                  return (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-[var(--nos-border)] bg-[var(--nos-fill)] px-3 py-2"
                    >
                      <div className="flex min-w-0 items-start gap-2">
                        <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--nos-muted)]" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold">{meta.label}</span>
                            <span className={`font-mono-tabular text-[10px] uppercase ${actionColor}`}>
                              {ev.action}
                            </span>
                            <span className="text-[11px] text-[var(--nos-muted)]">· {ev.source}</span>
                          </div>
                          {ev.detail && (
                            <p className="mt-0.5 truncate text-[11px] text-[var(--nos-muted)]">{ev.detail}</p>
                          )}
                        </div>
                      </div>
                      <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                        {new Date(ev.ts).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SecurityApp;
