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

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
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
    return ok;
  } catch {
    return false;
  }
}
