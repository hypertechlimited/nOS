import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Clock,
  ExternalLink,
  Globe,
  Home,
  PackagePlus,
  Plus,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_BOOKMARKS,
  addBookmarkUnique,
  appendBrowserHistory,
  createBrowserTab,
  formatBookmarksMarkdown,
  formatBrowserHost,
  mayBlockIframeEmbedding,
  navigateTabState,
  resolveBrowserInput,
  type BrowserBookmark,
  type BrowserHistoryItem,
  type BrowserTab,
} from '../lib/browserUtils';
import { slugifyAppId } from '../lib/pwaManifestValidator';
import { evaluateUrlSafety } from '../lib/securityScanner';
import { vfsWriteText } from '../lib/vfs';
import { antivirusService } from '../services/antivirusService';
import { pwaStore } from '../services/pwaStore';
import type { AppRuntimeProps } from '../types/os';

const STORAGE_KEY = 'nos.browser.state.v1';

interface PersistedBrowserState {
  bookmarks: BrowserBookmark[];
  history: BrowserHistoryItem[];
}

function loadBrowserState(): PersistedBrowserState {
  if (typeof window === 'undefined') {
    return { bookmarks: DEFAULT_BOOKMARKS, history: [] };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { bookmarks: DEFAULT_BOOKMARKS, history: [] };
    const parsed = JSON.parse(raw) as Partial<PersistedBrowserState>;
    return {
      bookmarks: Array.isArray(parsed.bookmarks) && parsed.bookmarks.length > 0 ? parsed.bookmarks : DEFAULT_BOOKMARKS,
      history: Array.isArray(parsed.history) ? parsed.history : [],
    };
  } catch {
    return { bookmarks: DEFAULT_BOOKMARKS, history: [] };
  }
}

export const BrowserApp: React.FC<AppRuntimeProps> = ({
  args,
  openApp,
  notify,
  playSound,
  onTitleChange,
}) => {
  const [persisted, setPersisted] = useState<PersistedBrowserState>(() => loadBrowserState());
  const [tabs, setTabs] = useState<BrowserTab[]>(() => {
    if (args?.searchQuery) {
      const resolved = resolveBrowserInput(args.searchQuery);
      if (resolved.kind === 'external' || resolved.kind === 'internal') {
        return [createBrowserTab(resolved.url, resolved.title)];
      }
    }
    return [createBrowserTab('nos://start', 'Start Page')];
  });
  const [activeTabId, setActiveTabId] = useState<string>(() => tabs[0].id);
  const [addressDraft, setAddressDraft] = useState<string>(() =>
    tabs[0].url === 'nos://start' ? '' : tabs[0].url
  );
  const [reloadNonce, setReloadNonce] = useState(0);
  const [filterQuery, setFilterQuery] = useState('');
  const [avConfig, setAvConfig] = useState(() => antivirusService.getConfig());
  const [bypassedKeys, setBypassedKeys] = useState<string[]>([]);

  useEffect(() => {
    return antivirusService.subscribe(() => setAvConfig(antivirusService.getConfig()));
  }, []);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [tabs, activeTabId]
  );

  const safetyReport = useMemo(
    () => evaluateUrlSafety(activeTab.url, avConfig),
    [activeTab.url, avConfig]
  );
  const activeBypassKey = `${activeTab.id}::${activeTab.url}`;
  const isCautionBypassed = bypassedKeys.includes(activeBypassKey);
  const showShieldInterstitial =
    safetyReport.verdict === 'blocked' ||
    (safetyReport.verdict === 'caution' && !isCautionBypassed);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // ignore quota errors
    }
  }, [persisted]);

  useEffect(() => {
    setAddressDraft(activeTab.url === 'nos://start' ? '' : activeTab.url);
    onTitleChange?.(
      activeTab.title && activeTab.title !== 'Start Page'
        ? `Browser — ${activeTab.title}`
        : 'Browser'
    );
  }, [activeTab.id, activeTab.url, activeTab.title, onTitleChange]);

  const isBookmarked = useMemo(
    () => persisted.bookmarks.some((b) => b.url === activeTab.url),
    [persisted.bookmarks, activeTab.url]
  );

  const canBack = activeTab.historyIndex > 0;
  const canForward = activeTab.historyIndex < activeTab.history.length - 1;

  const navigateActiveTab = (rawInput: string) => {
    const resolved = resolveBrowserInput(rawInput);
    if (resolved.kind === 'blocked') {
      notify(resolved.reason, 'warning', 'browser');
      return;
    }
    setTabs((prev) =>
      prev.map((t) =>
        t.id === activeTab.id ? navigateTabState(t, resolved.url, resolved.title) : t
      )
    );
    if (resolved.kind === 'external') {
      setPersisted((prev) => ({
        ...prev,
        history: appendBrowserHistory(prev.history, { title: resolved.title, url: resolved.url }),
      }));
    }
    playSound('click');
  };

  const handleBack = () => {
    if (!canBack) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const idx = Math.max(0, t.historyIndex - 1);
        const url = t.history[idx];
        return { ...t, url, historyIndex: idx, title: url.startsWith('nos://') ? 'Start Page' : formatBrowserHost(url) };
      })
    );
  };

  const handleForward = () => {
    if (!canForward) return;
    setTabs((prev) =>
      prev.map((t) => {
        if (t.id !== activeTab.id) return t;
        const idx = Math.min(t.history.length - 1, t.historyIndex + 1);
        const url = t.history[idx];
        return { ...t, url, historyIndex: idx, title: url.startsWith('nos://') ? 'Start Page' : formatBrowserHost(url) };
      })
    );
  };

  const addTab = (url = 'nos://start', title = 'Start Page') => {
    const next = createBrowserTab(url, title);
    setTabs((prev) => [...prev, next]);
    setActiveTabId(next.id);
    playSound('open');
  };

  const closeTab = (id: string) => {
    if (tabs.length === 1) {
      const fresh = createBrowserTab('nos://start', 'Start Page');
      setTabs([fresh]);
      setActiveTabId(fresh.id);
      return;
    }
    const idx = tabs.findIndex((t) => t.id === id);
    const remaining = tabs.filter((t) => t.id !== id);
    setTabs(remaining);
    if (activeTabId === id) {
      const fallback = remaining[Math.max(0, idx - 1)] || remaining[0];
      setActiveTabId(fallback.id);
    }
    playSound('close');
  };

  const toggleBookmark = () => {
    if (activeTab.url.startsWith('nos://')) return;
    if (isBookmarked) {
      setPersisted((prev) => ({
        ...prev,
        bookmarks: prev.bookmarks.filter((b) => b.url !== activeTab.url),
      }));
      notify('Removed bookmark.', 'info', 'browser');
    } else {
      setPersisted((prev) => ({
        ...prev,
        bookmarks: addBookmarkUnique(prev.bookmarks, {
          title: activeTab.title || formatBrowserHost(activeTab.url),
          url: activeTab.url,
        }),
      }));
      notify(`Bookmarked "${activeTab.title}".`, 'success', 'browser');
    }
  };

  const handleWrapAsApp = () => {
    if (!activeTab.url.startsWith('http')) {
      notify('Navigate to an https:// site first to install it as a nOS app.', 'info', 'browser');
      return;
    }
    const host = formatBrowserHost(activeTab.url);
    const name = host.split('.')[0].replace(/^\w/, (c) => c.toUpperCase()) || 'Web App';
    const pkgId = `web-${slugifyAppId(host)}`;
    pwaStore.install({
      id: pkgId,
      name,
      shortName: name.slice(0, 12),
      description: `Wrapped web workstation app for ${host}`,
      version: '1.0.0',
      accent: '#3b82f6',
      mode: 'url',
      url: activeTab.url,
      capabilities: ['storage', 'notify'],
      installedAt: Date.now(),
      updatedAt: Date.now(),
    });
    playSound('sync');
    notify(`Installed "${name}" as a standalone nOS Desktop app.`, 'success', 'browser');
    openApp('webapp', { webappPkgId: pkgId });
  };

  const handleExportBookmarksToVfs = async () => {
    try {
      const md = formatBookmarksMarkdown(persisted.bookmarks);
      const path = 'home:/Documents/Bookmarks.md';
      await vfsWriteText(path, md);
      playSound('sync');
      notify(`Saved ${persisted.bookmarks.length} bookmarks to ${path}.`, 'success', 'browser');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to export bookmarks.', 'error', 'browser');
    }
  };

  const filteredBookmarks = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return persisted.bookmarks;
    return persisted.bookmarks.filter(
      (b) => b.title.toLowerCase().includes(q) || b.url.toLowerCase().includes(q)
    );
  }, [persisted.bookmarks, filterQuery]);

  const filteredHistory = useMemo(() => {
    const q = filterQuery.trim().toLowerCase();
    if (!q) return persisted.history;
    return persisted.history.filter(
      (h) => h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q)
    );
  }, [persisted.history, filterQuery]);

  const isInternal = activeTab.url.startsWith('nos://');
  const mayBlock = !isInternal && mayBlockIframeEmbedding(activeTab.url);

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs text-[var(--nos-text)]">
      {/* Multi-Tab Strip */}
      <div
        style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
        className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-2 pt-1.5"
        role="tablist"
        aria-label="Browser tabs"
      >
        {tabs.map((tab) => {
          const active = tab.id === activeTab.id;
          return (
            <div
              key={tab.id}
              className={`group flex min-w-[110px] max-w-[190px] shrink-0 items-center gap-1.5 rounded-t-xl border border-b-0 px-2.5 py-1.5 text-[11px] transition-colors ${
                active
                  ? 'border-[var(--nos-border-strong)] bg-[var(--nos-surface-soft)] font-medium text-[var(--nos-text)]'
                  : 'border-transparent text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)]'
              }`}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTabId(tab.id)}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                <Globe className="h-3 w-3 shrink-0 opacity-75" />
                <span className="truncate">{tab.title}</span>
              </button>
              <button
                type="button"
                onClick={() => closeTab(tab.id)}
                aria-label={`Close tab ${tab.title}`}
                className="rounded p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
        <button
          type="button"
          onClick={() => addTab()}
          aria-label="Open new browser tab"
          className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Navigation & Omnibox Toolbar */}
      <div
        style={{ background: 'var(--nos-surface-soft)', borderColor: 'var(--nos-border)' }}
        className="flex shrink-0 flex-wrap items-center gap-1.5 border-b px-2.5 py-2"
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!canBack}
            onClick={handleBack}
            aria-label="Go back"
            className="nos-btn p-1.5 disabled:opacity-35"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canForward}
            onClick={handleForward}
            aria-label="Go forward"
            className="nos-btn p-1.5 disabled:opacity-35"
          >
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            aria-label="Reload page"
            className="nos-btn p-1.5"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => navigateActiveTab('nos://start')}
            aria-label="Home start page"
            className="nos-btn p-1.5"
          >
            <Home className="h-3.5 w-3.5" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            navigateActiveTab(addressDraft);
          }}
          className="relative flex min-w-[160px] flex-1 items-center"
        >
          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--nos-muted)]" />
          <input
            type="text"
            aria-label="Address or search bar"
            value={addressDraft}
            onChange={(e) => setAddressDraft(e.target.value)}
            placeholder="Search or enter URL…"
            className="nos-input w-full py-1.5 pl-8 pr-8 text-xs font-mono-tabular"
          />
          {!isInternal && (
            <button
              type="button"
              onClick={toggleBookmark}
              aria-label={isBookmarked ? 'Remove bookmark' : 'Add bookmark'}
              className={`absolute right-2 rounded p-0.5 ${
                isBookmarked ? 'text-amber-400' : 'text-[var(--nos-muted)] hover:text-[var(--nos-text)]'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" fill={isBookmarked ? 'currentColor' : 'none'} />
            </button>
          )}
        </form>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => openApp('security', { tab: 'webshield' })}
            className="nos-btn p-1.5"
            title={
              isInternal
                ? 'Internal nOS Surface (Protected)'
                : safetyReport.verdict === 'blocked'
                  ? `Web Shield Blocked: ${safetyReport.reasons[0] || 'Unsafe URL'}`
                  : safetyReport.verdict === 'caution'
                    ? `Web Shield Caution: ${safetyReport.reasons[0] || 'Verify link'}`
                    : avConfig.webShieldEnabled
                      ? `Web Shield Verified (${safetyReport.host})`
                      : 'Web Shield Paused'
            }
            aria-label="Inspect URL in Security Web Shield"
          >
            {safetyReport.verdict === 'blocked' ? (
              <ShieldAlert className="h-3.5 w-3.5 text-[var(--nos-text-danger)]" />
            ) : safetyReport.verdict === 'caution' ? (
              <ShieldAlert className="h-3.5 w-3.5 text-[var(--nos-text-warning)]" />
            ) : (
              <ShieldCheck
                className={`h-3.5 w-3.5 ${
                  avConfig.webShieldEnabled ? 'text-[var(--nos-text-success)]' : 'text-[var(--nos-muted)]'
                }`}
              />
            )}
          </button>
          {!isInternal && (
            <>
              <button
                type="button"
                onClick={handleWrapAsApp}
                className="nos-btn nos-btn-primary whitespace-nowrap py-1 px-2 text-[11px]"
                title="Install current site as a standalone nOS Desktop App"
              >
                <PackagePlus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Wrap App</span>
              </button>
              <a
                href={activeTab.url}
                target="_blank"
                rel="noopener noreferrer"
                className="nos-btn p-1.5"
                title="Open in host browser tab"
                aria-label="Open in host browser tab"
              >
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </>
          )}
          <button
            type="button"
            onClick={() => navigateActiveTab('nos://bookmarks')}
            aria-label="Open Bookmarks"
            className={`nos-btn p-1.5 ${activeTab.url === 'nos://bookmarks' ? 'nos-btn-primary' : ''}`}
          >
            <Bookmark className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => navigateActiveTab('nos://history')}
            aria-label="Open History"
            className={`nos-btn p-1.5 ${activeTab.url === 'nos://history' ? 'nos-btn-primary' : ''}`}
          >
            <Clock className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Bookmarks Bar */}
      <div
        style={{ borderColor: 'var(--nos-border)' }}
        className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b bg-black/5 px-2.5 py-1.5 text-[11px] dark:bg-black/15"
      >
        {persisted.bookmarks.slice(0, 8).map((bm) => (
          <button
            key={bm.id}
            type="button"
            onClick={() => navigateActiveTab(bm.url)}
            className="shrink-0 whitespace-nowrap rounded-lg px-2 py-0.5 text-[var(--nos-muted)] transition-colors hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]"
          >
            {bm.title}
          </button>
        ))}
      </div>

      {/* Main Content Surface */}
      <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {activeTab.url === 'nos://start' && (
          <div className="mx-auto max-w-2xl space-y-6 p-5 sm:p-8">
            <div className="text-center space-y-2">
              <h2 className="text-xl font-semibold tracking-tight text-[var(--nos-text)]">
                nOS Workstation Browser
              </h2>
              <p className="text-xs text-[var(--nos-muted)]">
                Multi-tab browsing, bookmarks synced to Files, and one-click Web-to-App packaging.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  navigateActiveTab(addressDraft);
                }}
                className="mx-auto mt-3 flex max-w-lg items-center gap-2"
              >
                <input
                  type="text"
                  value={addressDraft}
                  onChange={(e) => setAddressDraft(e.target.value)}
                  placeholder="Search the web or enter https://example.com"
                  className="nos-input flex-1 py-2 px-3 text-xs"
                />
                <button type="submit" className="nos-btn nos-btn-primary whitespace-nowrap py-2 px-4 text-xs">
                  Go
                </button>
              </form>
            </div>

            <div>
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold text-[var(--nos-text)]">Quick Sites</h3>
                <button
                  type="button"
                  onClick={() => void handleExportBookmarksToVfs()}
                  className="nos-btn py-1 px-2 text-[11px]"
                >
                  <Save className="h-3 w-3" /> Export to Documents
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                {persisted.bookmarks.map((bm) => (
                  <button
                    key={bm.id}
                    type="button"
                    onClick={() => navigateActiveTab(bm.url)}
                    style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                    className="flex items-center gap-2.5 rounded-xl border p-3 text-left transition-colors hover:bg-[var(--nos-fill-hover)]"
                  >
                    <Globe className="h-4 w-4 shrink-0 text-[var(--nos-primary)]" />
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-[var(--nos-text)]">{bm.title}</div>
                      <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                        {formatBrowserHost(bm.url)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-[11px] text-[var(--nos-muted)]">
              <button type="button" onClick={() => openApp('appstore')} className="nos-btn py-1 px-2.5 text-[11px]">
                Open App Store
              </button>
              <button type="button" onClick={() => openApp('devstudio')} className="nos-btn py-1 px-2.5 text-[11px]">
                Open Dev Studio
              </button>
              <button type="button" onClick={() => navigateActiveTab('nos://history')} className="nos-btn py-1 px-2.5 text-[11px]">
                View History ({persisted.history.length})
              </button>
            </div>
          </div>
        )}

        {activeTab.url === 'nos://bookmarks' && (
          <div className="mx-auto max-w-2xl space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Bookmarks ({persisted.bookmarks.length})</h2>
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter bookmarks…"
                  className="nos-input w-44 py-1 text-xs"
                />
                <button type="button" onClick={() => void handleExportBookmarksToVfs()} className="nos-btn py-1 px-2.5 text-[11px]">
                  <Save className="h-3 w-3" /> Save .md
                </button>
              </div>
            </div>
            <div className="divide-y divide-[var(--nos-border)] rounded-2xl border border-[var(--nos-border)]">
              {filteredBookmarks.map((bm) => (
                <div key={bm.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                  <button
                    type="button"
                    onClick={() => navigateActiveTab(bm.url)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-[var(--nos-text)]">{bm.title}</div>
                    <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">{bm.url}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setPersisted((prev) => ({
                        ...prev,
                        bookmarks: prev.bookmarks.filter((item) => item.id !== bm.id),
                      }))
                    }
                    aria-label={`Delete bookmark ${bm.title}`}
                    className="nos-btn p-1.5 text-[var(--nos-text-danger)]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab.url === 'nos://history' && (
          <div className="mx-auto max-w-2xl space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Browsing History ({persisted.history.length})</h2>
              <div className="flex items-center gap-2">
                <input
                  type="search"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder="Filter history…"
                  className="nos-input w-44 py-1 text-xs"
                />
                {persisted.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPersisted((prev) => ({ ...prev, history: [] }))}
                    className="nos-btn py-1 px-2.5 text-[11px] text-[var(--nos-text-danger)]"
                  >
                    Clear All
                  </button>
                )}
              </div>
            </div>
            {filteredHistory.length === 0 ? (
              <div
                style={{ background: 'var(--nos-fill)', borderColor: 'var(--nos-border)' }}
                className="rounded-2xl border p-8 text-center text-[var(--nos-muted)]"
              >
                No history entries yet. Visit any URL from the address bar or Quick Sites.
              </div>
            ) : (
              <div className="divide-y divide-[var(--nos-border)] rounded-2xl border border-[var(--nos-border)]">
                {filteredHistory.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateActiveTab(item.url)}
                    className="flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--nos-fill-hover)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-[var(--nos-text)]">{item.title}</div>
                      <div className="truncate font-mono-tabular text-[10px] text-[var(--nos-muted)]">{item.url}</div>
                    </div>
                    <span className="shrink-0 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {new Date(item.visitedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {!isInternal && (
          <div className="flex h-full flex-col">
            {showShieldInterstitial ? (
              <div className="flex flex-1 items-center justify-center p-6">
                <div className="nos-glass-strong max-w-md space-y-3 rounded-2xl border border-[var(--nos-border-strong)] p-5">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                        safetyReport.verdict === 'blocked'
                          ? 'border-red-500/45 bg-red-500/15 text-[var(--nos-text-danger)]'
                          : 'border-amber-500/45 bg-amber-500/15 text-[var(--nos-text-warning)]'
                      }`}
                    >
                      <ShieldAlert className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[var(--nos-text)]">
                        {safetyReport.verdict === 'blocked'
                          ? 'Internet Web Shield Blocked This Destination'
                          : 'Internet Web Shield Caution'}
                      </h3>
                      <p className="font-mono-tabular truncate text-[10.5px] text-[var(--nos-muted)]">
                        {safetyReport.host || activeTab.url}
                      </p>
                    </div>
                  </div>

                  <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--nos-text)]">
                    {safetyReport.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => navigateActiveTab('nos://start')}
                      className="nos-btn nos-btn-primary py-1.5 px-3 text-[11px]"
                    >
                      Go Back Safe
                    </button>
                    {safetyReport.upgradeHttpsUrl && (
                      <button
                        type="button"
                        onClick={() => navigateActiveTab(safetyReport.upgradeHttpsUrl!)}
                        className="nos-btn py-1.5 px-3 text-[11px]"
                      >
                        Upgrade to HTTPS
                      </button>
                    )}
                    {safetyReport.verdict === 'caution' && (
                      <button
                        type="button"
                        onClick={() => setBypassedKeys((prev) => [...prev, activeBypassKey])}
                        className="nos-btn py-1.5 px-3 text-[11px]"
                      >
                        Proceed Once
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openApp('security', { tab: 'webshield' })}
                      className="nos-btn py-1.5 px-3 text-[11px]"
                    >
                      Web Shield Settings
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <>
                {mayBlock && (
                  <div
                    style={{ borderColor: 'var(--nos-border)' }}
                    className="flex flex-wrap items-center justify-between gap-2 border-b bg-amber-500/10 px-3 py-1.5 text-[11px] text-[var(--nos-text-warning)]"
                  >
                    <span className="flex items-center gap-1.5">
                      <Shield className="h-3.5 w-3.5 shrink-0" />
                      This site may block embedded frames in web browsers. Use the button to open directly or wrap as a desktop app.
                    </span>
                    <a
                      href={activeTab.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="nos-btn py-0.5 px-2 text-[11px]"
                    >
                      Open Externally
                    </a>
                  </div>
                )}
                <iframe
                  key={`${activeTab.id}-${activeTab.url}-${reloadNonce}`}
                  title={activeTab.title}
                  src={activeTab.url}
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
                  referrerPolicy="no-referrer"
                  className="min-h-0 flex-1 w-full border-0 bg-white"
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default BrowserApp;
