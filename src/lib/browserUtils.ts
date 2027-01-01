export interface BrowserTab {
  id: string;
  url: string;
  title: string;
  history: string[];
  historyIndex: number;
  sandboxStrict: boolean;
}

export interface BrowserBookmark {
  id: string;
  title: string;
  url: string;
  addedAt: number;
}

export interface BrowserHistoryItem {
  id: string;
  title: string;
  url: string;
  visitedAt: number;
}

export type ResolvedBrowserTarget =
  | { kind: 'internal'; url: 'nos://start' | 'nos://bookmarks' | 'nos://history'; title: string }
  | { kind: 'external'; url: string; title: string; isSearch: boolean }
  | { kind: 'blocked'; reason: string };

const BLOCKED_SCHEMES = /^(javascript|data|vbscript|file|blob):/i;
const INTERNAL_PAGES = new Set(['nos://start', 'nos://bookmarks', 'nos://history']);

export const DEFAULT_BOOKMARKS: BrowserBookmark[] = [
  { id: 'bm-wiki', title: 'Wikipedia', url: 'https://en.wikipedia.org/wiki/Operating_system', addedAt: 1 },
  { id: 'bm-mdn', title: 'MDN Web Docs', url: 'https://developer.mozilla.org/en-US/', addedAt: 2 },
  { id: 'bm-osm', title: 'OpenStreetMap', url: 'https://www.openstreetmap.org/', addedAt: 3 },
  { id: 'bm-ddg', title: 'DuckDuckGo', url: 'https://duckduckgo.com/', addedAt: 4 },
  { id: 'bm-archive', title: 'Internet Archive', url: 'https://archive.org/', addedAt: 5 },
  { id: 'bm-w3c', title: 'W3C Specs', url: 'https://www.w3.org/TR/', addedAt: 6 },
];

export function resolveBrowserInput(raw: string): ResolvedBrowserTarget {
  const input = raw.trim();
  if (!input || input === 'nos://start' || input === 'about:blank' || input === 'home') {
    return { kind: 'internal', url: 'nos://start', title: 'Start Page' };
  }

  const lower = input.toLowerCase();
  if (INTERNAL_PAGES.has(lower)) {
    const title = lower === 'nos://bookmarks' ? 'Bookmarks' : lower === 'nos://history' ? 'History' : 'Start Page';
    return { kind: 'internal', url: lower as 'nos://start' | 'nos://bookmarks' | 'nos://history', title };
  }

  if (BLOCKED_SCHEMES.test(input)) {
    return { kind: 'blocked', reason: 'Unsafe URL scheme blocked by nOS Browser security policy.' };
  }

  // Direct http(s) URL
  if (/^https?:\/\//i.test(input)) {
    try {
      const parsed = new URL(input);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { kind: 'blocked', reason: 'Only http:// and https:// URLs are supported.' };
      }
      return {
        kind: 'external',
        url: parsed.toString(),
        title: parsed.hostname.replace(/^www\./, ''),
        isSearch: false,
      };
    } catch {
      return { kind: 'blocked', reason: 'Invalid URL syntax.' };
    }
  }

  // Looks like a bare domain (no spaces, contains a dot, valid host chars)
  const looksLikeDomain = !/\s/.test(input) && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/:?#].*)?$/i.test(input);
  if (looksLikeDomain) {
    try {
      const parsed = new URL(`https://${input}`);
      return {
        kind: 'external',
        url: parsed.toString(),
        title: parsed.hostname.replace(/^www\./, ''),
        isSearch: false,
      };
    } catch {
      // fall through to search
    }
  }

  // Treat as web search query
  const searchUrl = `https://duckduckgo.com/?q=${encodeURIComponent(input)}`;
  return {
    kind: 'external',
    url: searchUrl,
    title: `Search: ${input.slice(0, 24)}`,
    isSearch: true,
  };
}

export function formatBrowserHost(url: string): string {
  if (url.startsWith('nos://')) return url;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function createBrowserTab(url = 'nos://start', title = 'Start Page', id?: string): BrowserTab {
  return {
    id: id || `tab-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    url,
    title,
    history: [url],
    historyIndex: 0,
    sandboxStrict: false,
  };
}

export function navigateTabState(tab: BrowserTab, nextUrl: string, nextTitle: string): BrowserTab {
  if (tab.url === nextUrl) {
    return { ...tab, title: nextTitle };
  }
  const sliced = tab.history.slice(0, tab.historyIndex + 1);
  sliced.push(nextUrl);
  // Cap per-tab history at 40 entries for low memory usage
  const trimmed = sliced.length > 40 ? sliced.slice(sliced.length - 40) : sliced;
  return {
    ...tab,
    url: nextUrl,
    title: nextTitle,
    history: trimmed,
    historyIndex: trimmed.length - 1,
  };
}

export function addBookmarkUnique(
  bookmarks: BrowserBookmark[],
  item: { title: string; url: string }
): BrowserBookmark[] {
  const cleanUrl = item.url.trim();
  if (!cleanUrl || cleanUrl.startsWith('nos://')) return bookmarks;
  if (bookmarks.some((b) => b.url === cleanUrl)) return bookmarks;
  return [
    {
      id: `bm-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: item.title.trim() || formatBrowserHost(cleanUrl),
      url: cleanUrl,
      addedAt: Date.now(),
    },
    ...bookmarks,
  ];
}

export function appendBrowserHistory(
  history: BrowserHistoryItem[],
  item: { title: string; url: string },
  maxEntries = 100
): BrowserHistoryItem[] {
  if (item.url.startsWith('nos://')) return history;
  const deduped = history.filter((h) => !(h.url === item.url && Date.now() - h.visitedAt < 60_000));
  const next: BrowserHistoryItem[] = [
    {
      id: `h-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: item.title.trim() || formatBrowserHost(item.url),
      url: item.url,
      visitedAt: Date.now(),
    },
    ...deduped,
  ];
  return next.slice(0, maxEntries);
}

export function formatBookmarksMarkdown(bookmarks: BrowserBookmark[]): string {
  const lines = ['# nOS Browser Bookmarks', ''];
  for (const bm of bookmarks) {
    lines.push(`- [${bm.title}](${bm.url})`);
  }
  return lines.join('\n') + '\n';
}

/**
 * Known hosts that typically block iframe embedding via X-Frame-Options or CSP.
 * Used purely to display an honest hint offering direct tab open or PWA wrap.
 */
export function mayBlockIframeEmbedding(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return (
      host.includes('github.com') ||
      host.includes('google.com') ||
      host.includes('twitter.com') ||
      host.includes('x.com') ||
      host.includes('reddit.com') ||
      host.includes('facebook.com') ||
      host.includes('linkedin.com')
    );
  } catch {
    return false;
  }
}
