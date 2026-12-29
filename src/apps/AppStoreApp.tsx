import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { APP_REGISTRY } from '../lib/apps';
import { STORE_APPLETS, type StoreAppletManifest, type StoreCategory } from '../lib/storeCatalog';
import { vfsMoveToTrash, vfsReadJson, vfsWriteText } from '../lib/vfs';
import { AppIconBadge } from '../components/AppIconBadge';
import { ExpressiveCard, OsSwitch, ShapeIcon } from '../components/ui/ExpressiveControls';
import type { AppId, AppRuntimeProps } from '../types/os';

interface InstalledAppletRecord {
  id: string;
  slug: string;
  name: string;
  vfsPath: string;
  version: string;
  installedAt: string;
}

const STORE_VFS_PATH = 'home:/.nos/appstore.json';

export const AppStoreApp: React.FC<AppRuntimeProps> = ({
  settings,
  updateSettings,
  openApp,
  notify,
  playSound,
}) => {
  const [tab, setTab] = useState<'applets' | 'native' | 'installed'>('applets');
  const [category, setCategory] = useState<'All' | StoreCategory>('All');
  const [query, setQuery] = useState('');
  const [installed, setInstalled] = useState<InstalledAppletRecord[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadInstalled = useCallback(async () => {
    const res = await vfsReadJson<InstalledAppletRecord[]>(
      STORE_VFS_PATH,
      [],
      (v): v is InstalledAppletRecord[] => Array.isArray(v)
    );
    setInstalled(res.data);
    setLoadError(
      res.error ? `Could not parse store index (${res.error}).` : null
    );
  }, []);

  useEffect(() => {
    void loadInstalled();
  }, [loadInstalled]);

  const installedIds = useMemo(() => new Set(installed.map((i) => i.id)), [installed]);

  const filteredApplets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return STORE_APPLETS.filter((a) => {
      if (category !== 'All' && a.category !== category) return false;
      if (!q) return true;
      return a.name.toLowerCase().includes(q) || a.tagline.toLowerCase().includes(q);
    });
  }, [category, query]);

  const filteredNativeApps = useMemo(() => {
    const q = query.trim().toLowerCase();
    return APP_REGISTRY.filter(
      (a) => !q || a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q)
    );
  }, [query]);

  const handleInstallApplet = async (manifest: StoreAppletManifest) => {
    setBusyId(manifest.id);
    try {
      const vfsPath = `home:/Applications/${manifest.slug}.html`;
      await vfsWriteText(vfsPath, manifest.htmlContent);
      const record: InstalledAppletRecord = {
        id: manifest.id,
        slug: manifest.slug,
        name: manifest.name,
        vfsPath,
        version: manifest.version,
        installedAt: new Date().toISOString(),
      };
      const next = [record, ...installed.filter((r) => r.id !== manifest.id)];
      await vfsWriteText(STORE_VFS_PATH, JSON.stringify(next, null, 2));
      setInstalled(next);
      playSound('sync');
      notify(`Installed "${manifest.name}" to ${vfsPath}.`, 'success', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Installation failed.', 'error', 'appstore');
    } finally {
      setBusyId(null);
    }
  };

  const handleUninstallApplet = async (record: InstalledAppletRecord) => {
    setBusyId(record.id);
    try {
      try {
        await vfsMoveToTrash(record.vfsPath);
      } catch {
        // file may already have been deleted manually
      }
      const next = installed.filter((r) => r.id !== record.id);
      await vfsWriteText(STORE_VFS_PATH, JSON.stringify(next, null, 2));
      setInstalled(next);
      playSound('trash');
      notify(`Uninstalled "${record.name}" (moved to Trash).`, 'info', 'appstore');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Uninstall failed.', 'error', 'appstore');
    } finally {
      setBusyId(null);
    }
  };

  const toggleDockPin = (appId: AppId) => {
    const pinned = settings.pinnedApps.includes(appId);
    const nextPins = pinned
      ? settings.pinnedApps.filter((id) => id !== appId)
      : [...settings.pinnedApps, appId];
    void updateSettings({ pinnedApps: nextPins });
    playSound('click');
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs">
      {loadError && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/12 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
            {loadError}
          </span>
          <button type="button" onClick={() => void loadInstalled()} className="nos-btn py-0.5 px-2 text-[10px]">
            Retry
          </button>
        </div>
      )}

      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nos-border)] bg-black/20 px-3.5 py-2.5">
        <div className="flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              ['applets', 'Web Applets', Sparkles],
              ['native', 'Native Apps', Layers],
              ['installed', `Installed (${installed.length})`, CheckCircle2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`nos-btn shrink-0 whitespace-nowrap py-1 px-2.5 text-[11px] ${
                tab === id ? 'nos-btn-primary' : ''
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[160px] flex-1 sm:max-w-[210px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search store…"
            className="nos-input w-full py-1 pl-8 pr-2.5 text-xs"
          />
        </div>
      </div>

      {/* Category Filter Strip for Applets */}
      {tab === 'applets' && (
        <div className="flex shrink-0 items-center gap-1.5 border-b border-[var(--nos-border)] bg-black/10 px-3.5 py-2 overflow-x-auto">
          {(['All', 'Utilities', 'Developer', 'Productivity'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`nos-btn shrink-0 whitespace-nowrap py-0.5 px-2.5 text-[11px] ${
                category === cat ? 'nos-btn-primary' : ''
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      )}

      {/* Main Store Grid */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        {tab === 'applets' && (
          <div className="grid gap-3 sm:grid-cols-2">
            {filteredApplets.map((item) => {
              const isInst = installedIds.has(item.id);
              const rec = installed.find((r) => r.id === item.id);
              const busy = busyId === item.id;
              return (
                <ExpressiveCard
                  key={item.id}
                  reducedMotion={settings.reducedMotion}
                  className="flex flex-col justify-between p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[#06101f] shadow-md"
                      style={{ background: item.accent }}
                    >
                      <ShapeIcon shapeId={item.shapeId} className="h-5 w-5" strokeWidth={2.1} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-semibold text-[var(--nos-text)]">{item.name}</div>
                      <div className="mt-0.5 line-clamp-2 text-[11px] text-[var(--nos-muted)]">{item.tagline}</div>
                      <div className="mt-1.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                        {item.category} · v{item.version} · {item.sizeLabel}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-2.5">
                    {isInst && rec ? (
                      <>
                        <button
                          type="button"
                          onClick={() => openApp('htmlviewer', { path: rec.vfsPath })}
                          className="nos-btn nos-btn-primary flex-1 py-1 text-[11px] whitespace-nowrap"
                        >
                          <ExternalLink className="h-3.5 w-3.5" /> Open Applet
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUninstallApplet(rec)}
                          className="nos-btn py-1 px-2.5 text-[11px] text-red-300"
                          title="Uninstall applet"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleInstallApplet(item)}
                        className="nos-btn nos-btn-primary w-full py-1.5 text-[11px] whitespace-nowrap"
                      >
                        <Download className="h-3.5 w-3.5" /> {busy ? 'Installing…' : 'Install to Applications'}
                      </button>
                    )}
                  </div>
                </ExpressiveCard>
              );
            })}
          </div>
        )}

        {tab === 'native' && (
          <div className="grid gap-2.5 sm:grid-cols-2">
            {filteredNativeApps.map((app) => {
              const pinned = settings.pinnedApps.includes(app.id);
              return (
                <div
                  key={app.id}
                  className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-3.5 py-2.5"
                >
                  <button
                    type="button"
                    onClick={() => openApp(app.id)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <AppIconBadge appId={app.id} size="sm" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--nos-text)]">{app.name}</div>
                      <div className="truncate text-[10px] text-[var(--nos-muted)]">{app.category}</div>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[10px] text-[var(--nos-muted)]">Dock</span>
                    <OsSwitch
                      size="sm"
                      checked={pinned}
                      reducedMotion={settings.reducedMotion}
                      ariaLabel={`Pin ${app.name} to Dock`}
                      onChange={() => toggleDockPin(app.id)}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'installed' && (
          <div className="space-y-2.5">
            {installed.length === 0 ? (
              <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.02] p-8 text-center">
                <p className="text-xs font-medium text-[var(--nos-text)]">No HTML5 applets installed yet</p>
                <p className="mt-1 text-[11px] text-[var(--nos-muted)]">
                  Install any applet from the Web Applets tab — they live as real standalone HTML files in home:/Applications/.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('applets')}
                  className="nos-btn nos-btn-primary mt-3 px-4 py-1.5 text-xs"
                >
                  Browse Web Applets
                </button>
              </div>
            ) : (
              installed.map((rec) => (
                <div
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold text-[var(--nos-text)]">{rec.name}</div>
                    <div className="font-mono-tabular truncate text-[10px] text-[var(--nos-muted)]">
                      {rec.vfsPath} · v{rec.version}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openApp('htmlviewer', { path: rec.vfsPath })}
                      className="nos-btn nos-btn-primary py-1 px-2.5 text-[11px] whitespace-nowrap"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Launch
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUninstallApplet(rec)}
                      className="nos-btn py-1 px-2 text-[11px] text-red-300"
                      title="Move to Trash"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default AppStoreApp;
