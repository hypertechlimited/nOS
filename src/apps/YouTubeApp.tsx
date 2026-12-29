import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bookmark, ExternalLink, Play, Plus, RotateCcw, Trash2, Tv } from 'lucide-react';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';

interface SavedYouTubeItem {
  id: string;
  kind: 'video' | 'playlist';
  targetId: string;
  title: string;
  category: string;
  addedAt: number;
}

const YOUTUBE_VFS_PATH = 'home:/.nos/youtube.json';

const STARTER_ITEMS: SavedYouTubeItem[] = [
  {
    id: 'yt-lofi-focus',
    kind: 'video',
    targetId: 'jfKfPfyJRdk',
    title: 'Lofi Hip Hop Radio — Study & Focus',
    category: 'Focus',
    addedAt: 1700000000000,
  },
  {
    id: 'yt-nasa-earth',
    kind: 'video',
    targetId: 'xRPjKQtRXR8',
    title: 'ISS Live Views from Orbit',
    category: 'Ambient',
    addedAt: 1700000000001,
  },
];

function parseYouTubeTarget(input: string): { kind: 'video' | 'playlist'; targetId: string } | null {
  const raw = input.trim();
  if (!raw) return null;

  // Bare 11-char YouTube video ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) {
    return { kind: 'video', targetId: raw };
  }

  try {
    const url = new URL(raw.startsWith('http') ? raw : `https://${raw}`);
    const listId = url.searchParams.get('list');
    const vId = url.searchParams.get('v');
    if (vId && /^[a-zA-Z0-9_-]{11}$/.test(vId)) {
      return { kind: 'video', targetId: vId };
    }
    if (listId && /^[a-zA-Z0-9_-]{10,}$/.test(listId) && url.pathname.includes('playlist')) {
      return { kind: 'playlist', targetId: listId };
    }
    if (url.hostname === 'youtu.be') {
      const seg = url.pathname.replace(/^\//, '').split('/')[0];
      if (seg && /^[a-zA-Z0-9_-]{11}$/.test(seg)) {
        return { kind: 'video', targetId: seg };
      }
    }
    const shortsOrEmbed = url.pathname.match(/\/(?:shorts|embed|live)\/([a-zA-Z0-9_-]{11})/);
    if (shortsOrEmbed) {
      return { kind: 'video', targetId: shortsOrEmbed[1] };
    }
    if (listId && /^[a-zA-Z0-9_-]{10,}$/.test(listId)) {
      return { kind: 'playlist', targetId: listId };
    }
  } catch {
    return null;
  }
  return null;
}

export const YouTubeApp: React.FC<AppRuntimeProps> = ({ notify }) => {
  const [library, setLibrary] = useState<SavedYouTubeItem[]>(STARTER_ITEMS);
  const [activeItem, setActiveItem] = useState<SavedYouTubeItem>(STARTER_ITEMS[0]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [titleInput, setTitleInput] = useState('');

  const loadLibrary = useCallback(async () => {
    const res = await vfsReadJson<SavedYouTubeItem[]>(
      YOUTUBE_VFS_PATH,
      STARTER_ITEMS,
      (v): v is SavedYouTubeItem[] => Array.isArray(v)
    );
    if (res.error) {
      setLoadError(res.error);
      return;
    }
    setLoadError(null);
    if (!res.notFound && res.data.length > 0) {
      setLibrary(res.data);
      setActiveItem(res.data[0]);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  const persistLibrary = useCallback(
    async (next: SavedYouTubeItem[]) => {
      setLibrary(next);
      try {
        await vfsWriteText(YOUTUBE_VFS_PATH, JSON.stringify(next, null, 2));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not save library.', 'error', 'youtube');
      }
    },
    [notify]
  );

  const handleLoadUrl = async (e: React.FormEvent, saveToList: boolean) => {
    e.preventDefault();
    const parsed = parseYouTubeTarget(urlInput);
    if (!parsed) {
      notify('Enter a valid YouTube URL (watch?v=, youtu.be/, shorts/, playlist?list=) or 11-char ID.', 'warning', 'youtube');
      return;
    }
    const item: SavedYouTubeItem = {
      id: `yt-${Date.now()}`,
      kind: parsed.kind,
      targetId: parsed.targetId,
      title: titleInput.trim() || `YouTube ${parsed.kind === 'playlist' ? 'Playlist' : 'Video'} (${parsed.targetId})`,
      category: 'Saved',
      addedAt: Date.now(),
    };
    setActiveItem(item);
    if (saveToList) {
      await persistLibrary([item, ...library]);
      setUrlInput('');
      setTitleInput('');
      notify(`Saved "${item.title}" to Watchlist.`, 'success', 'youtube');
    }
  };

  const embedUrl =
    activeItem.kind === 'playlist'
      ? `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(activeItem.targetId)}&rel=0`
      : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(activeItem.targetId)}?rel=0`;

  const externalWatchUrl =
    activeItem.kind === 'playlist'
      ? `https://www.youtube.com/playlist?list=${encodeURIComponent(activeItem.targetId)}`
      : `https://www.youtube.com/watch?v=${encodeURIComponent(activeItem.targetId)}`;

  return (
    <div className="flex h-full w-full flex-col overflow-hidden text-xs">
      {/* Top URL Bar */}
      <form
        onSubmit={(e) => void handleLoadUrl(e, false)}
        className="flex flex-wrap items-center gap-1.5 border-b border-[var(--nos-border)] bg-black/20 px-3 py-2"
      >
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Paste YouTube link or video/playlist ID…"
          className="nos-input flex-1 min-w-[180px] py-1.5 text-xs"
        />
        <input
          type="text"
          value={titleInput}
          onChange={(e) => setTitleInput(e.target.value)}
          placeholder="Label (optional)"
          className="nos-input w-32 py-1.5 text-xs hidden sm:block"
        />
        <button type="submit" className="nos-btn nos-btn-primary py-1.5 px-2.5 text-xs">
          <Play className="h-3.5 w-3.5" /> Play
        </button>
        <button
          type="button"
          onClick={(e) => void handleLoadUrl(e, true)}
          className="nos-btn py-1.5 px-2.5 text-xs"
          title="Play & save to watchlist"
        >
          <Plus className="h-3.5 w-3.5" /> Save
        </button>
        <a
          href={externalWatchUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="nos-btn py-1.5 px-2.5 text-xs"
          title="Open directly on YouTube"
        >
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
      </form>
      {loadError && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-200">
          <span className="flex items-center gap-1.5 truncate">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate">{loadError}</span>
          </span>
          <button type="button" onClick={() => void loadLibrary()} className="nos-btn shrink-0 py-0.5 px-2 text-[10px]">
            <RotateCcw className="h-3 w-3" /> Retry
          </button>
        </div>
      )}

      {/* Main Theater + Saved Watchlist */}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain md:flex-row md:overflow-hidden">
        <div className="flex aspect-video min-h-[200px] shrink-0 flex-col bg-black md:aspect-auto md:min-h-0 md:flex-1">
          <iframe
            key={embedUrl}
            src={embedUrl}
            title={activeItem.title}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="h-full w-full border-0"
          />
        </div>

        <aside className="flex w-full shrink-0 flex-col border-t border-[var(--nos-border)] bg-black/20 p-2.5 md:w-60 md:min-h-0 md:border-t-0 md:border-l">
          <div className="mb-2 flex shrink-0 items-center justify-between px-1">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              <Bookmark className="h-3 w-3 text-[var(--nos-primary)]" /> Watchlist ({library.length})
            </span>
            <a
              href="https://www.youtube.com"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 text-[10px] text-[var(--nos-primary)] hover:underline"
            >
              <Tv className="h-3 w-3" /> Web
            </a>
          </div>

          <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain">
            {library.map((item) => {
              const active = item.targetId === activeItem.targetId;
              return (
                <div
                  key={item.id}
                  onClick={() => setActiveItem(item)}
                  className={`group flex cursor-pointer items-start justify-between gap-2 rounded-xl border p-2 transition-colors ${
                    active
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/16'
                      : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/8'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="line-clamp-2 font-medium leading-snug">{item.title}</div>
                    <div className="mt-0.5 font-mono-tabular text-[10px] text-[var(--nos-muted)]">
                      {item.category} · {item.kind}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = library.filter((x) => x.id !== item.id);
                      void persistLibrary(next);
                    }}
                    className="rounded p-1 text-[var(--nos-muted)] opacity-75 sm:opacity-0 sm:group-hover:opacity-100 hover:text-red-300"
                    title="Remove from watchlist"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      </div>
    </div>
  );
};

export default YouTubeApp;
