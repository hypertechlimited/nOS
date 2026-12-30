/**
 * Global lightweight Now Playing pub/sub controller shared by
 * Music Player, Video Player, TopBar, and ControlCenter.
 */

export type NowPlayingSource = 'music' | 'video';

export interface NowPlayingSnapshot {
  active: boolean;
  source: NowPlayingSource;
  title: string;
  path: string;
  playing: boolean;
  currentTime: number;
  duration: number;
}

export interface NowPlayingHandlers {
  togglePlay?: () => void;
  prev?: () => void;
  next?: () => void;
  seek?: (sec: number) => void;
}

const IDLE_SNAPSHOT: NowPlayingSnapshot = {
  active: false,
  source: 'music',
  title: '',
  path: '',
  playing: false,
  currentTime: 0,
  duration: 0,
};

class NowPlayingService {
  private snapshot: NowPlayingSnapshot = { ...IDLE_SNAPSHOT };
  private handlers: NowPlayingHandlers = {};
  private owner: NowPlayingSource | null = null;
  private listeners = new Set<() => void>();

  private emit(): void {
    this.listeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // isolate subscriber errors
      }
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): NowPlayingSnapshot {
    return this.snapshot;
  }

  publish(source: NowPlayingSource, next: Omit<NowPlayingSnapshot, 'active' | 'source'>, handlers: NowPlayingHandlers): void {
    // Do not let an idle background player overwrite an actively playing foreground player
    if (this.owner && this.owner !== source && this.snapshot.playing && !next.playing) {
      return;
    }
    this.owner = source;
    this.handlers = handlers;
    this.snapshot = {
      active: Boolean(next.path || next.title),
      source,
      title: next.title,
      path: next.path,
      playing: next.playing,
      currentTime: Number.isFinite(next.currentTime) ? next.currentTime : 0,
      duration: Number.isFinite(next.duration) ? next.duration : 0,
    };
    this.emit();
  }

  clear(source: NowPlayingSource): void {
    if (this.owner !== source) return;
    this.owner = null;
    this.handlers = {};
    this.snapshot = { ...IDLE_SNAPSHOT };
    this.emit();
  }

  togglePlay(): void {
    this.handlers.togglePlay?.();
  }

  prev(): void {
    this.handlers.prev?.();
  }

  next(): void {
    this.handlers.next?.();
  }

  seek(sec: number): void {
    if (!Number.isFinite(sec)) return;
    this.handlers.seek?.(Math.max(0, sec));
  }
}

export const nowPlayingService = new NowPlayingService();
