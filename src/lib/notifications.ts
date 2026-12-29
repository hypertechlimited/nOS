import type { AppId, OsNotificationItem, ToastItem } from '../types/os';

const MAX_NOTIFICATIONS = 40;

export function appendOsNotification(
  list: OsNotificationItem[],
  entry: {
    appId: AppId;
    title: string;
    message: string;
    tone: ToastItem['tone'];
    createdAt?: number;
  },
  appFocused: boolean
): OsNotificationItem[] {
  const item: OsNotificationItem = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    appId: entry.appId,
    title: entry.title,
    message: entry.message,
    tone: entry.tone,
    createdAt: entry.createdAt ?? Date.now(),
    read: appFocused,
  };
  return [item, ...list].slice(0, MAX_NOTIFICATIONS);
}

export function markAppNotificationsRead(
  list: OsNotificationItem[],
  appId: AppId
): OsNotificationItem[] {
  let changed = false;
  const next = list.map((n) => {
    if (n.appId === appId && !n.read) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  return changed ? next : list;
}

export function markAllNotificationsRead(list: OsNotificationItem[]): OsNotificationItem[] {
  if (!list.some((n) => !n.read)) return list;
  return list.map((n) => (n.read ? n : { ...n, read: true }));
}

export function getUnreadCountByApp(
  list: OsNotificationItem[]
): Partial<Record<AppId, number>> {
  const counts: Partial<Record<AppId, number>> = {};
  for (const n of list) {
    if (!n.read) {
      counts[n.appId] = (counts[n.appId] || 0) + 1;
    }
  }
  return counts;
}

export function formatBadgeCount(count: number): string {
  if (count <= 0) return '';
  return count > 99 ? '99+' : String(count);
}
