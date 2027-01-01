import { privacyMonitor } from '../services/privacyMonitor';

/**
 * Runs a state mutation inside the native View Transitions API when available
 * and motion is permitted, falling back cleanly to immediate execution.
 */
export function runViewTransition(action: () => void, reducedMotion = false): void {
  if (
    reducedMotion ||
    typeof document === 'undefined' ||
    (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  ) {
    action();
    return;
  }
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(action);
      return;
    } catch {
      // fall through
    }
  }
  action();
}

export async function copyToClipboard(text: string, source = 'nOS'): Promise<boolean> {
  if (privacyMonitor.isBlocked('clipboard')) {
    privacyMonitor.recordBlockedAttempt('clipboard', source, 'Clipboard copy blocked by Security policy');
    return false;
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      privacyMonitor.recordPulse('clipboard', source, `Copied ${text.length} chars`, 2200);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    if (ok) {
      privacyMonitor.recordPulse('clipboard', source, `Copied ${text.length} chars`, 2200);
    }
    return ok;
  } catch {
    return false;
  }
}
