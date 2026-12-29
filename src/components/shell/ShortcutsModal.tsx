import React from 'react';
import { X } from 'lucide-react';

interface ShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl / Cmd + K', 'Open Spotlight (Apps, Files, Math, Timer)'],
  ['Ctrl / Cmd + Shift + V', 'Open Clipboard History'],
  ['Alt + Tab', 'Cycle open windows (MRU switcher)'],
  ['Alt + Shift + M', 'Open Task Manager & HAL'],
  ['Alt + Shift + N', 'Open new window for active app'],
  ['Alt + Left / Right', 'Snap active window left / right'],
  ['Alt + Up', 'Maximize / restore active window'],
  ['Alt + Shift + T', 'Tile all visible windows in a grid'],
  ['Alt + Shift + R', 'Reset all window bounds inside workspace'],
  ['Alt + W', 'Close active window'],
  ['Ctrl / Cmd + F', 'Find with match highlighting (Textpad)'],
  ['Ctrl / Cmd + S', 'Save document (Textpad)'],
  ['Ctrl / Cmd + P', 'Print active document cleanly'],
];

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="nos-no-print fixed inset-0 z-[95] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="nos-glass-strong nos-panel-enter flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-3xl p-5 sm:p-6 text-xs"
      >
        <div className="mb-4 flex shrink-0 items-center justify-between">
          <h3 className="text-base font-semibold">Keyboard Shortcuts</h3>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/10" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-1">
          {SHORTCUTS.map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between gap-3 border-b border-[var(--nos-border)] pb-1.5">
              <span className="text-[var(--nos-muted)]">{desc}</span>
              <kbd className="font-mono-tabular shrink-0 text-[11px] font-semibold text-[var(--nos-text)]">{key}</kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
