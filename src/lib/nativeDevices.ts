import { privacyMonitor } from '../services/privacyMonitor';

export interface PairedDeviceSummary {
  id: string;
  name: string;
  kind: 'bluetooth' | 'usb' | 'hid' | 'serial';
  detail?: string;
}

export interface NetworkConnectionSnapshot {
  online: boolean;
  effectiveType: string | null;
  type: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean;
}

export interface NativeCapabilitiesMatrix {
  bluetooth: boolean;
  usb: boolean;
  hid: boolean;
  serial: boolean;
  print: boolean;
  notifications: boolean;
  notificationPermission: NotificationPermission | 'unsupported';
  clipboard: boolean;
  share: boolean;
  vibrate: boolean;
  badging: boolean;
  fullscreen: boolean;
  wakeLock: boolean;
  orientationLock: boolean;
  geolocation: boolean;
  mediaDevices: boolean;
  fileSystemAccess: boolean;
  opfs: boolean;
  persistentStorage: boolean;
  serviceWorker: boolean;
  launchQueue: boolean;
  windowControlsOverlay: boolean;
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  type?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
}

export function getNetworkSnapshot(): NetworkConnectionSnapshot {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { connection?: NavigatorConnectionLike })
    : null;
  const conn = nav?.connection;
  return {
    online: typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
    effectiveType: conn?.effectiveType ?? null,
    type: conn?.type ?? null,
    downlinkMbps: typeof conn?.downlink === 'number' ? conn.downlink : null,
    rttMs: typeof conn?.rtt === 'number' ? conn.rtt : null,
    saveData: Boolean(conn?.saveData),
  };
}

export function getNativeCapabilities(): NativeCapabilitiesMatrix {
  const hasNav = typeof navigator !== 'undefined';
  const hasWin = typeof window !== 'undefined';
  const nav = hasNav ? (navigator as unknown as Record<string, unknown>) : {};
  const win = hasWin ? (window as unknown as Record<string, unknown>) : {};
  const notifSupported = hasWin && 'Notification' in window;

  return {
    bluetooth: Boolean(nav.bluetooth),
    usb: Boolean(nav.usb),
    hid: Boolean(nav.hid),
    serial: Boolean(nav.serial),
    print: hasWin && typeof window.print === 'function',
    notifications: notifSupported,
    notificationPermission: notifSupported ? Notification.permission : 'unsupported',
    clipboard: Boolean(hasNav && navigator.clipboard && typeof navigator.clipboard.writeText === 'function'),
    share: Boolean(hasNav && typeof navigator.share === 'function'),
    vibrate: Boolean(hasNav && typeof navigator.vibrate === 'function'),
    badging: Boolean(typeof nav.setAppBadge === 'function'),
    fullscreen: Boolean(typeof document !== 'undefined' && document.fullscreenEnabled),
    wakeLock: Boolean(hasNav && 'wakeLock' in navigator),
    orientationLock: Boolean(
      hasWin && typeof (screen.orientation as ScreenOrientation & { lock?: unknown })?.lock === 'function'
    ),
    geolocation: Boolean(hasNav && 'geolocation' in navigator),
    mediaDevices: Boolean(hasNav && navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function'),
    fileSystemAccess: Boolean(typeof win.showDirectoryPicker === 'function'),
    opfs: Boolean(hasNav && typeof navigator.storage?.getDirectory === 'function'),
    persistentStorage: Boolean(hasNav && typeof navigator.storage?.persist === 'function'),
    serviceWorker: Boolean(hasNav && 'serviceWorker' in navigator),
    launchQueue: Boolean('launchQueue' in win),
    windowControlsOverlay: Boolean(
      hasWin && window.matchMedia?.('(display-mode: window-controls-overlay)').matches
    ),
  };
}

export async function requestBluetoothDevice(): Promise<PairedDeviceSummary> {
  if (privacyMonitor.isBlocked('bluetooth')) {
    privacyMonitor.recordBlockedAttempt('bluetooth', 'Devices', 'Bluetooth pairing blocked by Security policy');
    throw new Error('Bluetooth access is blocked in Security settings.');
  }
  const nav = navigator as unknown as {
    bluetooth?: { requestDevice: (opts: { acceptAllDevices: boolean }) => Promise<{ id: string; name?: string }> };
  };
  if (!nav.bluetooth?.requestDevice) {
    throw new Error('Web Bluetooth is not supported in this browser. Try Chromium on desktop/Android over HTTPS.');
  }
  const stop = privacyMonitor.startActivity('bluetooth', 'Devices', 'Scanning for Bluetooth devices');
  try {
    const device = await nav.bluetooth.requestDevice({ acceptAllDevices: true });
    privacyMonitor.recordPulse('bluetooth', 'Devices', `Paired ${device.name || 'device'}`, 3200);
    return {
      id: device.id || `bt-${Date.now()}`,
      name: device.name || 'Unnamed Bluetooth Device',
      kind: 'bluetooth',
    };
  } finally {
    stop();
  }
}

export async function requestUsbDevice(): Promise<PairedDeviceSummary> {
  const nav = navigator as unknown as {
    usb?: { requestDevice: (opts: { filters: unknown[] }) => Promise<{ productName?: string; manufacturerName?: string; serialNumber?: string; vendorId?: number; productId?: number }> };
  };
  if (!nav.usb?.requestDevice) {
    throw new Error('WebUSB is not supported in this browser.');
  }
  const device = await nav.usb.requestDevice({ filters: [] });
  return {
    id: device.serialNumber || `usb-${device.vendorId ?? 0}-${device.productId ?? 0}-${Date.now()}`,
    name: device.productName || 'USB Device',
    kind: 'usb',
    detail: device.manufacturerName || (device.vendorId ? `VID ${device.vendorId.toString(16)}` : undefined),
  };
}

export async function requestHidDevice(): Promise<PairedDeviceSummary[]> {
  const nav = navigator as unknown as {
    hid?: { requestDevice: (opts: { filters: unknown[] }) => Promise<Array<{ productName?: string; vendorId?: number; productId?: number }>> };
  };
  if (!nav.hid?.requestDevice) {
    throw new Error('WebHID is not supported in this browser.');
  }
  const devices = await nav.hid.requestDevice({ filters: [] });
  return devices.map((d, i) => ({
    id: `hid-${d.vendorId ?? 0}-${d.productId ?? 0}-${i}-${Date.now()}`,
    name: d.productName || 'HID Peripheral',
    kind: 'hid',
    detail: d.vendorId ? `VID ${d.vendorId.toString(16)}` : undefined,
  }));
}

export async function requestSerialPort(): Promise<PairedDeviceSummary> {
  const nav = navigator as unknown as {
    serial?: { requestPort: () => Promise<{ getInfo: () => { usbVendorId?: number; usbProductId?: number } }> };
  };
  if (!nav.serial?.requestPort) {
    throw new Error('Web Serial is not supported in this browser.');
  }
  const port = await nav.serial.requestPort();
  const info = port.getInfo?.() || {};
  return {
    id: `serial-${info.usbVendorId ?? 0}-${info.usbProductId ?? 0}-${Date.now()}`,
    name: info.usbVendorId ? `Serial Device (${info.usbVendorId.toString(16)}:${(info.usbProductId ?? 0).toString(16)})` : 'Serial Port',
    kind: 'serial',
  };
}

export async function listPairedHardware(): Promise<PairedDeviceSummary[]> {
  const out: PairedDeviceSummary[] = [];
  const nav = navigator as unknown as {
    usb?: { getDevices?: () => Promise<Array<{ productName?: string; manufacturerName?: string; serialNumber?: string; vendorId?: number; productId?: number }>> };
    hid?: { getDevices?: () => Promise<Array<{ productName?: string; vendorId?: number; productId?: number }>> };
    serial?: { getPorts?: () => Promise<Array<{ getInfo: () => { usbVendorId?: number; usbProductId?: number } }>> };
  };
  try {
    const usb = (await nav.usb?.getDevices?.()) || [];
    usb.forEach((d, idx) =>
      out.push({
        id: d.serialNumber || `usb-${idx}-${d.vendorId ?? 0}`,
        name: d.productName || 'USB Device',
        kind: 'usb',
        detail: d.manufacturerName,
      })
    );
  } catch {
    // permission or unsupported
  }
  try {
    const hid = (await nav.hid?.getDevices?.()) || [];
    hid.forEach((d, idx) =>
      out.push({
        id: `hid-${idx}-${d.vendorId ?? 0}`,
        name: d.productName || 'HID Device',
        kind: 'hid',
        detail: d.vendorId ? `VID ${d.vendorId.toString(16)}` : undefined,
      })
    );
  } catch {
    // permission or unsupported
  }
  try {
    const ports = (await nav.serial?.getPorts?.()) || [];
    ports.forEach((p, idx) => {
      const info = p.getInfo?.() || {};
      out.push({
        id: `serial-${idx}-${info.usbVendorId ?? 0}`,
        name: info.usbVendorId ? `Serial (${info.usbVendorId.toString(16)})` : `Serial Port ${idx + 1}`,
        kind: 'serial',
      });
    });
  } catch {
    // permission or unsupported
  }
  return out;
}

export async function requestSystemNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.requestPermission();
}

export function sendSystemNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }
  try {
    new Notification(title, { body, icon: '/pwa/icon-192.png' });
    return true;
  } catch {
    return false;
  }
}

export function triggerHaptic(pattern: number | number[] = 18): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

export async function toggleAppFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (document.fullscreenElement) {
    await document.exitFullscreen().catch(() => {});
    return false;
  }
  if (document.documentElement.requestFullscreen) {
    await document.documentElement.requestFullscreen();
    return true;
  }
  return false;
}

export function setNativeAppBadge(count: number): void {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> })
    : null;
  if (!nav) return;
  try {
    if (count > 0 && typeof nav.setAppBadge === 'function') {
      void nav.setAppBadge(count).catch(() => {});
    } else if (count <= 0 && typeof nav.clearAppBadge === 'function') {
      void nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // ignore unsupported contexts
  }
}

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.persist !== 'function') return false;
  try {
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

export async function checkPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.storage?.persisted !== 'function') return false;
  try {
    return await navigator.storage.persisted();
  } catch {
    return false;
  }
}

export async function enumerateMediaDevices(): Promise<{ audioInputs: number; audioOutputs: number; videoInputs: number }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { audioInputs: 0, audioOutputs: 0, videoInputs: 0 };
  }
  try {
    const list = await navigator.mediaDevices.enumerateDevices();
    return {
      audioInputs: list.filter((d) => d.kind === 'audioinput').length,
      audioOutputs: list.filter((d) => d.kind === 'audiooutput').length,
      videoInputs: list.filter((d) => d.kind === 'videoinput').length,
    };
  } catch {
    return { audioInputs: 0, audioOutputs: 0, videoInputs: 0 };
  }
}
