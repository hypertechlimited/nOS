import React from 'react';
import {
  Activity,
  BookOpen,
  Clipboard,
  Columns2,
  Compass,
  Copy,
  CopyPlus,
  FilePlus2,
  FolderOpen,
  FolderPlus,
  HelpCircle,
  Info,
  Keyboard,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Moon,
  Printer,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { getThemeMeta, getThemeToggleTarget, isLightTheme } from '../../lib/themes';
import { clipboardService } from '../../services/clipboardService';
import type {
  AppId,
  GlassMode,
  SnapPreviewZone,
  SnapZone,
  UserSettings,
  WindowLaunchArgs,
  WindowState,
} from '../../types/os';

export type MacMenuId = 'file' | 'edit' | 'view' | 'window' | 'help' | null;

interface MenuItemSpec {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  danger?: boolean;
  dividerBefore?: boolean;
  previewZone?: SnapPreviewZone;
  action: () => void;
}

interface MacMenuBarProps {
  activeMenu: MacMenuId;
  focusedWindow: WindowState | null;
  settings: UserSettings;
  onSelectMenu: (menu: MacMenuId) => void;
  onOpenApp: (appId: AppId, args?: WindowLaunchArgs, opts?: { forceNewWindow?: boolean }) => void;
  onOpenPalette: () => void;
  onOpenClipboard: () => void;
  onOpenShortcuts: () => void;
  onNewDesktopFile: () => void;
  onNewDesktopFolder: () => void;
  onTileWindows: () => void;
  onResetAllBounds: () => void;
  onSnapWindow: (id: string, side: SnapZone) => void;
  onPreviewSnapZone?: (zone: SnapPreviewZone) => void;
  onMinimizeWindow: (id: string) => void;
  onToggleMaximize: (id: string) => void;
  onCloseWindow: (id: string) => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  onOpenAbout: () => void;
  onNotify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
}

const GLASS_ORDER: GlassMode[] = ['clear', 'balanced', 'solid'];

export const MacMenuBar: React.FC<MacMenuBarProps> = ({
  activeMenu,
  focusedWindow,
  settings,
  onSelectMenu,
  onOpenApp,
  onOpenPalette,
  onOpenClipboard,
  onOpenShortcuts,
  onNewDesktopFile,
  onNewDesktopFolder,
  onTileWindows,
  onResetAllBounds,
  onSnapWindow,
  onPreviewSnapZone,
  onMinimizeWindow,
  onToggleMaximize,
  onCloseWindow,
  onUpdateSettings,
  onOpenAbout,
  onNotify,
}) => {
  const close = () => {
    onPreviewSnapZone?.(null);
    onSelectMenu(null);
  };
  const hasWin = Boolean(focusedWindow && !focusedWindow.minimized);
  const isLight = isLightTheme(settings.theme);
  const toggleTarget = getThemeToggleTarget(settings.theme);
  const toggleTargetMeta = getThemeMeta(toggleTarget);

  React.useEffect(() => {
    if (activeMenu !== 'window') {
      onPreviewSnapZone?.(null);
    }
    return () => {
      onPreviewSnapZone?.(null);
    };
  }, [activeMenu, onPreviewSnapZone]);

  const cycleGlass = () => {
    const idx = GLASS_ORDER.indexOf(settings.glassMode);
    const next = GLASS_ORDER[(idx + 1) % GLASS_ORDER.length];
    void onUpdateSettings({ glassMode: next });
    onNotify(`Glass depth set to ${next}.`, 'info');
  };

  const toggleFullscreen = () => {
    if (typeof document === 'undefined') return;
    if (document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  };

  const menus: Array<{ id: Exclude<MacMenuId, null>; label: string; items: MenuItemSpec[] }> = [
    {
      id: 'file',
      label: 'File',
      items: [
        {
          id: 'new-note',
          label: 'New Note',
          shortcut: '⌘N',
          icon: FilePlus2,
          action: () => onOpenApp('textpad', undefined, { forceNewWindow: true }),
        },
        {
          id: 'new-desktop-file',
          label: 'New Desktop File…',
          icon: FilePlus2,
          action: onNewDesktopFile,
        },
        {
          id: 'new-desktop-folder',
          label: 'New Desktop Folder…',
          icon: FolderPlus,
          action: onNewDesktopFolder,
        },
        {
          id: 'open-files',
          label: 'Open Files',
          icon: FolderOpen,
          dividerBefore: true,
          action: () => onOpenApp('files'),
        },
        {
          id: 'open-maps',
          label: 'Open Maps (OSM 3D)',
          icon: Compass,
          action: () => onOpenApp('maps'),
        },
        {
          id: 'print',
          label: 'Print Active View…',
          shortcut: '⌘P',
          icon: Printer,
          dividerBefore: true,
          action: () => {
            if (typeof window !== 'undefined' && typeof window.print === 'function') {
              window.print();
            }
          },
        },
        {
          id: 'close-win',
          label: hasWin ? `Close "${focusedWindow!.title}"` : 'Close Window',
          shortcut: '⌥W',
          icon: X,
          disabled: !hasWin,
          danger: hasWin,
          dividerBefore: true,
          action: () => {
            if (focusedWindow) onCloseWindow(focusedWindow.id);
          },
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          id: 'copy-title',
          label: 'Copy Active Window Title',
          icon: Copy,
          disabled: !hasWin,
          action: () => {
            if (!focusedWindow) return;
            void clipboardService.copyText(focusedWindow.title, 'Menu Bar');
            onNotify(`Copied "${focusedWindow.title}".`, 'success');
          },
        },
        {
          id: 'clipboard-history',
          label: 'Clipboard History…',
          shortcut: '⌘⇧V',
          icon: Clipboard,
          action: onOpenClipboard,
        },
        {
          id: 'spotlight',
          label: 'Find with Spotlight…',
          shortcut: '⌘K',
          icon: Search,
          dividerBefore: true,
          action: onOpenPalette,
        },
        {
          id: 'preferences',
          label: 'Settings…',
          shortcut: '⌘,',
          icon: Settings,
          dividerBefore: true,
          action: () => onOpenApp('settings'),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          id: 'toggle-theme',
          label: `Switch to ${toggleTargetMeta.name}`,
          icon: isLight ? Moon : Sun,
          action: () => {
            void onUpdateSettings({ theme: toggleTarget });
          },
        },
        {
          id: 'cycle-glass',
          label: `Glass Depth (${settings.glassMode})`,
          icon: Layers,
          action: cycleGlass,
        },
        {
          id: 'fluid-light',
          label: settings.fluidLighting ? 'Disable Fluid Lighting' : 'Enable Fluid Lighting',
          icon: Sparkles,
          action: () => {
            void onUpdateSettings({ fluidLighting: !settings.fluidLighting });
          },
        },
        {
          id: 'reduced-motion',
          label: settings.reducedMotion ? 'Enable Full Motion' : 'Reduce Motion',
          icon: Sparkles,
          action: () => {
            void onUpdateSettings({ reducedMotion: !settings.reducedMotion });
          },
        },
        {
          id: 'fullscreen',
          label: 'Toggle Full Screen',
          shortcut: 'F11',
          icon: Maximize2,
          dividerBefore: true,
          action: toggleFullscreen,
        },
      ],
    },
    {
      id: 'window',
      label: 'Window',
      items: [
        {
          id: 'new-instance',
          label: 'New Window Instance',
          shortcut: '⌥⇧N',
          icon: CopyPlus,
          disabled: !hasWin,
          action: () => {
            if (focusedWindow) {
              onOpenApp(focusedWindow.appId, undefined, { forceNewWindow: true });
            }
          },
        },
        {
          id: 'minimize',
          label: 'Minimize',
          icon: Minimize2,
          disabled: !hasWin,
          dividerBefore: true,
          action: () => {
            if (focusedWindow) onMinimizeWindow(focusedWindow.id);
          },
        },
        {
          id: 'maximize',
          label: focusedWindow?.maximized ? 'Restore Size' : 'Zoom / Maximize',
          shortcut: '⌥↑',
          icon: Maximize2,
          disabled: !hasWin,
          previewZone: focusedWindow?.maximized ? null : 'maximize',
          action: () => {
            if (focusedWindow) onToggleMaximize(focusedWindow.id);
          },
        },
        {
          id: 'snap-left',
          label: 'Tile Window Left',
          shortcut: '⌥←',
          icon: Columns2,
          disabled: !hasWin,
          dividerBefore: true,
          previewZone: 'left',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'left');
          },
        },
        {
          id: 'snap-right',
          label: 'Tile Window Right',
          shortcut: '⌥→',
          icon: Columns2,
          disabled: !hasWin,
          previewZone: 'right',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'right');
          },
        },
        {
          id: 'snap-top-left',
          label: 'Quarter Top Left',
          shortcut: '⌥1',
          icon: LayoutGrid,
          disabled: !hasWin,
          previewZone: 'top-left',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'top-left');
          },
        },
        {
          id: 'snap-top-right',
          label: 'Quarter Top Right',
          shortcut: '⌥2',
          icon: LayoutGrid,
          disabled: !hasWin,
          previewZone: 'top-right',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'top-right');
          },
        },
        {
          id: 'snap-bottom-left',
          label: 'Quarter Bottom Left',
          shortcut: '⌥3',
          icon: LayoutGrid,
          disabled: !hasWin,
          previewZone: 'bottom-left',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'bottom-left');
          },
        },
        {
          id: 'snap-bottom-right',
          label: 'Quarter Bottom Right',
          shortcut: '⌥4',
          icon: LayoutGrid,
          disabled: !hasWin,
          previewZone: 'bottom-right',
          action: () => {
            if (focusedWindow) onSnapWindow(focusedWindow.id, 'bottom-right');
          },
        },
        {
          id: 'tile-all',
          label: 'Tile All Visible Windows',
          shortcut: '⌥⇧T',
          icon: LayoutGrid,
          dividerBefore: true,
          action: onTileWindows,
        },
        {
          id: 'reset-bounds',
          label: 'Reset All Window Bounds',
          shortcut: '⌥⇧R',
          icon: RotateCcw,
          action: onResetAllBounds,
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          id: 'spotlight-help',
          label: 'Search Commands (Spotlight)',
          shortcut: '⌘K',
          icon: Search,
          action: onOpenPalette,
        },
        {
          id: 'shortcuts',
          label: 'Keyboard Shortcuts',
          shortcut: '⌘/',
          icon: Keyboard,
          dividerBefore: true,
          action: onOpenShortcuts,
        },
        {
          id: 'taskmgr',
          label: 'Task Manager & HAL',
          shortcut: '⌥⇧M',
          icon: Activity,
          action: () => onOpenApp('taskmgr'),
        },
        {
          id: 'guide',
          label: 'Open App Store & Applets',
          icon: BookOpen,
          action: () => onOpenApp('appstore'),
        },
        {
          id: 'docs',
          label: 'Plugins & Workflows',
          icon: HelpCircle,
          action: () => onOpenApp('plugins'),
        },
        {
          id: 'about',
          label: 'About nOS',
          icon: Info,
          dividerBefore: true,
          action: onOpenAbout,
        },
      ],
    },
  ];

  return (
    <nav
      aria-label="Application Menu Bar"
      className="hidden md:flex items-center gap-0.5"
      onClick={(e) => e.stopPropagation()}
    >
      {menus.map((menu) => {
        const isOpen = activeMenu === menu.id;
        return (
          <div key={menu.id} className="relative">
            <button
              type="button"
              aria-expanded={isOpen}
              aria-haspopup="menu"
              onClick={() => onSelectMenu(isOpen ? null : menu.id)}
              onMouseEnter={() => {
                if (activeMenu && activeMenu !== menu.id) {
                  onSelectMenu(menu.id);
                }
              }}
              className={`flex h-7 items-center whitespace-nowrap rounded-lg px-2 text-[11px] font-medium transition-colors duration-150 ${
                isOpen
                  ? 'bg-[var(--nos-fill-active)] text-[var(--nos-text)]'
                  : 'text-[var(--nos-muted)] hover:bg-[var(--nos-fill-hover)] hover:text-[var(--nos-text)]'
              }`}
            >
              {menu.label}
            </button>

            {isOpen && (
              <div
                role="menu"
                aria-label={`${menu.label} menu`}
                onMouseLeave={() => onPreviewSnapZone?.(null)}
                className="nos-glass-strong nos-menu-enter absolute left-0 top-8 z-[80] max-h-[calc(100vh-56px)] min-w-[228px] overflow-y-auto overscroll-contain rounded-xl p-1.5 text-[11px] shadow-2xl"
              >
                {menu.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <React.Fragment key={item.id}>
                      {item.dividerBefore && <div className="my-1 h-px bg-[var(--nos-border)]" />}
                      <button
                        type="button"
                        role="menuitem"
                        disabled={item.disabled}
                        onMouseEnter={() => {
                          if (!item.disabled && item.previewZone !== undefined) {
                            onPreviewSnapZone?.(item.previewZone);
                          } else {
                            onPreviewSnapZone?.(null);
                          }
                        }}
                        onFocus={() => {
                          if (!item.disabled && item.previewZone !== undefined) {
                            onPreviewSnapZone?.(item.previewZone);
                          }
                        }}
                        onBlur={() => {
                          if (item.previewZone) onPreviewSnapZone?.(null);
                        }}
                        onClick={() => {
                          close();
                          item.action();
                        }}
                        className={`flex w-full items-center justify-between gap-4 rounded-lg px-2.5 py-1.5 text-left transition-colors duration-100 disabled:cursor-not-allowed disabled:opacity-40 ${
                          item.danger
                            ? 'text-[var(--nos-text-danger)] hover:bg-red-500/15'
                            : 'text-[var(--nos-text)] hover:bg-[var(--nos-primary)]/20'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          {Icon && <Icon className="h-3.5 w-3.5 shrink-0 opacity-80" />}
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.shortcut && (
                          <span className="font-mono-tabular shrink-0 text-[10px] text-[var(--nos-muted)]">
                            {item.shortcut}
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
};
