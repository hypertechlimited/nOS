import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Accessibility,
  Bell,
  BellOff,
  Bluetooth,
  Cable,
  Camera,
  CheckCircle2,
  Eye,
  HardDrive,
  Keyboard,
  Maximize2,
  Mic,
  Minimize2,
  MousePointer2,
  Printer,
  RefreshCw,
  RotateCcw,
  Share2,
  Sun,
  Usb,
  Vibrate,
  Volume2,
  Wifi,
  WifiOff,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  checkPersistentStorage,
  enumerateMediaDevices,
  getNativeCapabilities,
  getNetworkSnapshot,
  listPairedHardware,
  requestBluetoothDevice,
  requestHidDevice,
  requestPersistentStorage,
  requestSerialPort,
  requestSystemNotificationPermission,
  requestUsbDevice,
  sendSystemNotification,
  toggleAppFullscreen,
  triggerHaptic,
  type NativeCapabilitiesMatrix,
  type NetworkConnectionSnapshot,
  type PairedDeviceSummary,
} from '../../lib/nativeDevices';
import { platformHal } from '../../services/hal';
import {
  DEFAULT_ACCESSIBILITY_SETTINGS,
  DEFAULT_KEYBOARD_SETTINGS,
  DEFAULT_MOUSE_SETTINGS,
  DEFAULT_PRINTER_SETTINGS,
  type AppId,
  type AccessibilitySettings,
  type KeyboardSettings,
  type MouseSettings,
  type PrinterSettings,
  type UserSettings,
  type WindowLaunchArgs,
} from '../../types/os';
import { OsSegmented, OsSlider, OsSwitch } from '../ui/ExpressiveControls';

interface SectionCommonProps {
  settings: UserSettings;
  updateSettings: (patch: Partial<UserSettings>) => Promise<void>;
  notify: (message: string, tone?: 'info' | 'success' | 'warning' | 'error', appId?: AppId) => void;
  openApp?: (appId: AppId, args?: WindowLaunchArgs) => void;
}

const KEYBOARD_LAYOUTS = [
  { id: 'en-US', label: 'English (US · QWERTY)' },
  { id: 'en-GB', label: 'English (UK)' },
  { id: 'ne-NP', label: 'Nepali (Preeti / Unicode)' },
  { id: 'de-DE', label: 'German (QWERTZ)' },
  { id: 'fr-FR', label: 'French (AZERTY)' },
  { id: 'es-ES', label: 'Spanish' },
  { id: 'ja-JP', label: 'Japanese (Romaji)' },
];

export const DisplaySettingsSection: React.FC<SectionCommonProps> = ({
  settings,
  updateSettings,
  notify,
}) => {
  const [isFullscreen, setIsFullscreen] = useState(
    () => typeof document !== 'undefined' && Boolean(document.fullscreenElement)
  );
  const [wakeActive, setWakeActive] = useState(() => platformHal.power.isWakeLockActive());
  const [screenInfo, setScreenInfo] = useState(() => ({
    width: typeof window !== 'undefined' ? window.screen.width : 0,
    height: typeof window !== 'undefined' ? window.screen.height : 0,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
    orientation:
      typeof screen !== 'undefined' && screen.orientation?.type
        ? screen.orientation.type
        : 'standard',
  }));

  useEffect(() => {
    const sync = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      setScreenInfo({
        width: window.screen.width,
        height: window.screen.height,
        dpr: window.devicePixelRatio || 1,
        orientation: screen.orientation?.type || 'standard',
      });
    };
    window.addEventListener('fullscreenchange', sync);
    window.addEventListener('resize', sync);
    window.addEventListener('orientationchange', sync);
    const unsub = platformHal.subscribe(() => setWakeActive(platformHal.power.isWakeLockActive()));
    return () => {
      window.removeEventListener('fullscreenchange', sync);
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      unsub();
    };
  }, []);

  const brightness = settings.brightness ?? 100;
  const nightLight = Boolean(settings.nightLight);
  const nightStrength = settings.nightLightStrength ?? 45;
  const uiScale = settings.uiScale ?? 100;
  const wakeSupported = platformHal.power.isWakeLockSupported();

  const handleToggleFullscreen = async () => {
    try {
      const next = await toggleAppFullscreen();
      setIsFullscreen(next);
    } catch {
      notify('Fullscreen mode is blocked or unavailable in this browser context.', 'warning', 'settings');
    }
  };

  const handleToggleWake = async () => {
    if (!wakeSupported) {
      notify('Screen Wake Lock is not supported in this browser.', 'info', 'settings');
      return;
    }
    const next = await platformHal.power.setWakeLock(!wakeActive);
    setWakeActive(next);
    notify(next ? 'Screen will stay awake.' : 'Wake Lock released.', 'info', 'settings');
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Display &amp; Brightness</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Adjust screen dimming, Night Light warmth, interface scaling, and fullscreen presentation.
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            void updateSettings({
              brightness: 100,
              nightLight: false,
              nightLightStrength: 45,
              uiScale: 100,
            })
          }
          className="nos-btn px-2.5 py-1.5 text-[11px]"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset Display
        </button>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
          <div className="text-[11px] text-[var(--nos-muted)]">Resolution</div>
          <div className="mt-0.5 font-mono-tabular font-semibold">
            {screenInfo.width} × {screenInfo.height}
          </div>
        </div>
        <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
          <div className="text-[11px] text-[var(--nos-muted)]">Pixel Ratio</div>
          <div className="mt-0.5 font-mono-tabular font-semibold">{screenInfo.dpr.toFixed(2)}×</div>
        </div>
        <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
          <div className="text-[11px] text-[var(--nos-muted)]">Orientation</div>
          <div className="mt-0.5 font-mono-tabular font-semibold capitalize">
            {screenInfo.orientation.replace(/-/g, ' ')}
          </div>
        </div>
      </div>

      <div className="space-y-4 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 font-semibold">
              <Sun className="h-4 w-4 text-[var(--nos-primary)]" /> Screen Brightness
            </span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{brightness}%</span>
          </div>
          <OsSlider
            min={40}
            max={100}
            step={2}
            value={brightness}
            ariaLabel="Screen Brightness"
            onChange={(val) => void updateSettings({ brightness: val })}
          />
        </div>

        <div className="border-t border-[var(--nos-border)] pt-3 space-y-3">
          <OsSwitch
            checked={nightLight}
            reducedMotion={settings.reducedMotion}
            label="Night Light (Warm Eye-Care Filter)"
            description="Applies a non-destructive amber tint overlay to reduce blue light at night"
            onChange={(next) => void updateSettings({ nightLight: next })}
          />
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-[11px] font-medium text-[var(--nos-muted)]">
                <Eye className="h-3.5 w-3.5 text-amber-400" /> Warmth Strength
              </span>
              <span className="font-mono-tabular text-[var(--nos-muted)]">{nightStrength}%</span>
            </div>
            <OsSlider
              min={10}
              max={100}
              step={5}
              value={nightStrength}
              ariaLabel="Night Light warmth strength"
              onChange={(val) => void updateSettings({ nightLightStrength: val, nightLight: true })}
            />
          </div>
        </div>

        <div className="border-t border-[var(--nos-border)] pt-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Interface Scale</span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{uiScale}%</span>
          </div>
          <OsSegmented<string>
            value={String(uiScale)}
            reducedMotion={settings.reducedMotion}
            onChange={(val) => void updateSettings({ uiScale: Number(val) })}
            options={[
              { id: '90', label: '90%' },
              { id: '100', label: '100%' },
              { id: '110', label: '110%' },
              { id: '125', label: '125%' },
            ]}
          />
        </div>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => void handleToggleFullscreen()}
          className="flex items-center justify-between rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] px-4 py-3 text-left transition-colors hover:bg-white/[0.07]"
        >
          <span className="flex items-center gap-2.5">
            {isFullscreen ? (
              <Minimize2 className="h-4 w-4 text-[var(--nos-primary)]" />
            ) : (
              <Maximize2 className="h-4 w-4 text-[var(--nos-primary)]" />
            )}
            <span>
              <span className="block font-semibold">{isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}</span>
              <span className="text-[11px] text-[var(--nos-muted)]">Native distraction-free viewport</span>
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => void handleToggleWake()}
          className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-left transition-colors ${
            wakeActive
              ? 'border-emerald-400/50 bg-emerald-500/15'
              : 'border-[var(--nos-border)] bg-white/[0.03] hover:bg-white/[0.07]'
          }`}
        >
          <span className="flex items-center gap-2.5">
            <Zap className={`h-4 w-4 ${wakeActive ? 'text-emerald-400' : 'text-[var(--nos-primary)]'}`} />
            <span>
              <span className="block font-semibold">{wakeActive ? 'Keeping Screen Awake' : 'Keep Screen Awake'}</span>
              <span className="text-[11px] text-[var(--nos-muted)]">
                {wakeSupported ? 'Screen Wake Lock API' : 'Unavailable in this browser'}
              </span>
            </span>
          </span>
        </button>
      </div>
    </div>
  );
};

export const WirelessSettingsSection: React.FC<SectionCommonProps> = ({ notify }) => {
  const [net, setNet] = useState<NetworkConnectionSnapshot>(() => getNetworkSnapshot());
  const [caps, setCaps] = useState<NativeCapabilitiesMatrix>(() => getNativeCapabilities());
  const [paired, setPaired] = useState<PairedDeviceSummary[]>([]);
  const [sessionBt, setSessionBt] = useState<PairedDeviceSummary[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const refreshHardware = useCallback(async () => {
    setNet(getNetworkSnapshot());
    setCaps(getNativeCapabilities());
    const list = await listPairedHardware();
    setPaired(list);
  }, []);

  useEffect(() => {
    void refreshHardware();
    const syncNet = () => setNet(getNetworkSnapshot());
    window.addEventListener('online', syncNet);
    window.addEventListener('offline', syncNet);
    return () => {
      window.removeEventListener('online', syncNet);
      window.removeEventListener('offline', syncNet);
    };
  }, [refreshHardware]);

  const handlePairBluetooth = async () => {
    setBusy('bt');
    try {
      const dev = await requestBluetoothDevice();
      setSessionBt((prev) => [dev, ...prev.filter((d) => d.id !== dev.id)]);
      notify(`Paired Bluetooth device: ${dev.name}`, 'success', 'settings');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bluetooth pairing cancelled or unavailable.';
      if (!/cancel|aborted/i.test(msg)) notify(msg, 'warning', 'settings');
    } finally {
      setBusy(null);
    }
  };

  const handlePairUsb = async () => {
    setBusy('usb');
    try {
      const dev = await requestUsbDevice();
      notify(`Authorized USB device: ${dev.name}`, 'success', 'settings');
      await refreshHardware();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'USB authorization cancelled or unavailable.';
      if (!/cancel|aborted/i.test(msg)) notify(msg, 'warning', 'settings');
    } finally {
      setBusy(null);
    }
  };

  const handlePairHid = async () => {
    setBusy('hid');
    try {
      const list = await requestHidDevice();
      if (list.length > 0) {
        notify(`Authorized ${list.length} HID device(s).`, 'success', 'settings');
        await refreshHardware();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'HID authorization cancelled or unavailable.';
      if (!/cancel|aborted/i.test(msg)) notify(msg, 'warning', 'settings');
    } finally {
      setBusy(null);
    }
  };

  const handlePairSerial = async () => {
    setBusy('serial');
    try {
      const dev = await requestSerialPort();
      notify(`Authorized serial port: ${dev.name}`, 'success', 'settings');
      await refreshHardware();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Serial port authorization cancelled or unavailable.';
      if (!/cancel|aborted/i.test(msg)) notify(msg, 'warning', 'settings');
    } finally {
      setBusy(null);
    }
  };

  const allDevices = [...sessionBt, ...paired];

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Wireless &amp; Connected Devices</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Live network status and direct browser pairing for Bluetooth, USB, HID, and Serial hardware.
          </p>
        </div>
        <button type="button" onClick={() => void refreshHardware()} className="nos-btn px-2.5 py-1.5 text-[11px]">
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2 text-sm font-semibold">
            {net.online ? (
              <Wifi className="h-4 w-4 text-emerald-400" />
            ) : (
              <WifiOff className="h-4 w-4 text-amber-400" />
            )}
            Network Interface
          </span>
          <span
            className={`font-mono-tabular text-[11px] font-semibold ${
              net.online ? 'text-emerald-400' : 'text-amber-400'
            }`}
          >
            {net.online ? 'Connected' : 'Offline Mode'}
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Link Type</div>
            <div className="mt-0.5 font-mono-tabular font-medium uppercase">
              {net.type || net.effectiveType || (net.online ? 'Standard' : 'None')}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Downlink</div>
            <div className="mt-0.5 font-mono-tabular font-medium">
              {net.downlinkMbps !== null ? `${net.downlinkMbps} Mbps` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Latency (RTT)</div>
            <div className="mt-0.5 font-mono-tabular font-medium">
              {net.rttMs !== null ? `${net.rttMs} ms` : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2">
            <div className="text-[10px] text-[var(--nos-muted)]">Data Saver</div>
            <div className="mt-0.5 font-mono-tabular font-medium">{net.saveData ? 'Active' : 'Off'}</div>
          </div>
        </div>
        <p className="text-[11px] text-[var(--nos-muted)]">
          Browser security sandboxes OS Wi-Fi scanning; live SSID management is handled by your host system settings.
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-3">
        <div className="text-sm font-semibold">Pair Native Hardware</div>
        <div className="grid gap-2 sm:grid-cols-2">
          <button
            type="button"
            disabled={!caps.bluetooth || busy === 'bt'}
            onClick={() => void handlePairBluetooth()}
            className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-black/15 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              <Bluetooth className="h-4 w-4 text-[var(--nos-primary)]" />
              <span>
                <span className="block font-semibold">Web Bluetooth</span>
                <span className="text-[10px] text-[var(--nos-muted)]">
                  {caps.bluetooth ? 'Pair nearby BLE device' : 'Not supported in this browser'}
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={!caps.usb || busy === 'usb'}
            onClick={() => void handlePairUsb()}
            className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-black/15 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              <Usb className="h-4 w-4 text-[var(--nos-primary)]" />
              <span>
                <span className="block font-semibold">WebUSB</span>
                <span className="text-[10px] text-[var(--nos-muted)]">
                  {caps.usb ? 'Authorize USB peripheral' : 'Not supported in this browser'}
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={!caps.hid || busy === 'hid'}
            onClick={() => void handlePairHid()}
            className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-black/15 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              <MousePointer2 className="h-4 w-4 text-[var(--nos-primary)]" />
              <span>
                <span className="block font-semibold">WebHID</span>
                <span className="text-[10px] text-[var(--nos-muted)]">
                  {caps.hid ? 'Connect controller, pad, or reader' : 'Not supported in this browser'}
                </span>
              </span>
            </span>
          </button>

          <button
            type="button"
            disabled={!caps.serial || busy === 'serial'}
            onClick={() => void handlePairSerial()}
            className="flex items-center justify-between rounded-xl border border-[var(--nos-border)] bg-black/15 px-3.5 py-2.5 text-left transition-colors hover:bg-white/[0.07] disabled:opacity-50"
          >
            <span className="flex items-center gap-2.5">
              <Cable className="h-4 w-4 text-[var(--nos-primary)]" />
              <span>
                <span className="block font-semibold">Web Serial</span>
                <span className="text-[10px] text-[var(--nos-muted)]">
                  {caps.serial ? 'Connect serial / POS / MCU port' : 'Not supported in this browser'}
                </span>
              </span>
            </span>
          </button>
        </div>

        <div className="pt-1">
          <div className="mb-1.5 text-[11px] font-medium text-[var(--nos-muted)]">
            Authorized Devices ({allDevices.length})
          </div>
          {allDevices.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--nos-border)] px-3 py-3 text-[11px] text-[var(--nos-muted)]">
              No hardware authorized yet. Use the buttons above to grant permission via your browser&apos;s native picker.
            </div>
          ) : (
            <div className="divide-y divide-[var(--nos-border)] rounded-xl border border-[var(--nos-border)]">
              {allDevices.map((d) => (
                <div key={d.id} className="flex items-center justify-between px-3 py-2">
                  <div>
                    <div className="font-medium">{d.name}</div>
                    {d.detail && <div className="text-[10px] text-[var(--nos-muted)]">{d.detail}</div>}
                  </div>
                  <span className="font-mono-tabular text-[10px] uppercase text-[var(--nos-primary)]">{d.kind}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const MouseSettingsSection: React.FC<SectionCommonProps> = ({
  settings,
  updateSettings,
  notify,
}) => {
  const mouse: MouseSettings = { ...DEFAULT_MOUSE_SETTINGS, ...settings.mouse };
  const [dblStatus, setDblStatus] = useState<'idle' | 'ok' | 'slow'>('idle');
  const lastClickRef = useRef<number>(0);

  const patchMouse = (patch: Partial<MouseSettings>) =>
    void updateSettings({ mouse: { ...mouse, ...patch } });

  const handleTestClick = () => {
    const now = performance.now();
    const diff = now - lastClickRef.current;
    lastClickRef.current = now;
    if (diff > 0 && diff <= mouse.doubleClickMs) {
      setDblStatus('ok');
      if (mouse.hapticFeedback) triggerHaptic(14);
      window.setTimeout(() => setDblStatus('idle'), 1100);
    } else if (diff > 0 && diff < 900) {
      setDblStatus('slow');
      window.setTimeout(() => setDblStatus('idle'), 900);
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Mouse, Trackpad &amp; Haptics</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Customize pointer appearance, scroll behavior, double-click cadence, and touch vibration feedback.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void updateSettings({ mouse: DEFAULT_MOUSE_SETTINGS })}
          className="nos-btn px-2.5 py-1.5 text-[11px]"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Defaults
        </button>
      </div>

      <div className="space-y-4 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="space-y-2">
          <div className="font-semibold">Pointer Size</div>
          <OsSegmented<'normal' | 'large'>
            value={mouse.pointerSize}
            reducedMotion={settings.reducedMotion}
            onChange={(val) => patchMouse({ pointerSize: val })}
            options={[
              { id: 'normal', label: 'Standard' },
              { id: 'large', label: 'Large High-Visibility' },
            ]}
          />
        </div>

        <div className="space-y-2">
          <div className="font-semibold">Primary Button</div>
          <OsSegmented<'left' | 'right'>
            value={mouse.primaryButton}
            reducedMotion={settings.reducedMotion}
            onChange={(val) => patchMouse({ primaryButton: val })}
            options={[
              { id: 'left', label: 'Left (Standard)' },
              { id: 'right', label: 'Right (Left-Handed)' },
            ]}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Pointer Speed Preference</span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{mouse.pointerSpeed.toFixed(1)}×</span>
          </div>
          <OsSlider
            min={0.5}
            max={2}
            step={0.1}
            value={mouse.pointerSpeed}
            ariaLabel="Pointer speed"
            onChange={(val) => patchMouse({ pointerSpeed: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Double-Click Interval</span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{mouse.doubleClickMs} ms</span>
          </div>
          <OsSlider
            min={200}
            max={650}
            step={20}
            value={mouse.doubleClickMs}
            ariaLabel="Double-click interval"
            onChange={(val) => patchMouse({ doubleClickMs: val })}
          />
          <button
            type="button"
            onClick={handleTestClick}
            className={`mt-1.5 w-full rounded-xl border px-3 py-2.5 text-center font-medium transition-colors ${
              dblStatus === 'ok'
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : dblStatus === 'slow'
                ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                : 'border-[var(--nos-border)] bg-black/15 text-[var(--nos-muted)] hover:bg-white/[0.06] hover:text-[var(--nos-text)]'
            }`}
          >
            {dblStatus === 'ok'
              ? 'Double-click detected!'
              : dblStatus === 'slow'
              ? 'Slightly too slow — try again or raise interval'
              : 'Click here twice quickly to test your double-click speed'}
          </button>
        </div>

        <div className="border-t border-[var(--nos-border)] pt-3 space-y-2.5">
          <OsSwitch
            checked={mouse.naturalScroll}
            reducedMotion={settings.reducedMotion}
            label="Natural Scroll Direction"
            description="Trackpad-style content scrolling preference for nOS views"
            onChange={(next) => patchMouse({ naturalScroll: next })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <OsSwitch
                checked={mouse.hapticFeedback}
                reducedMotion={settings.reducedMotion}
                label="Haptic Feedback"
                description="Subtle vibration pulse on quick toggles where supported"
                onChange={(next) => patchMouse({ hapticFeedback: next })}
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const ok = triggerHaptic([16, 40, 22]);
                notify(
                  ok ? 'Triggered haptic pulse.' : 'Vibration API is unavailable on this device.',
                  ok ? 'info' : 'warning',
                  'settings'
                );
              }}
              className="nos-btn px-2.5 py-1.5 text-[11px]"
            >
              <Vibrate className="h-3.5 w-3.5" /> Test
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const KeyboardSettingsSection: React.FC<SectionCommonProps> = ({
  settings,
  updateSettings,
}) => {
  const keyboard: KeyboardSettings = { ...DEFAULT_KEYBOARD_SETTINGS, ...settings.keyboard };
  const [lastKey, setLastKey] = useState<{ key: string; code: string; mods: string } | null>(null);

  const patchKeyboard = (patch: Partial<KeyboardSettings>) =>
    void updateSettings({ keyboard: { ...keyboard, ...patch } });

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Keyboard &amp; Input</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Configure preferred layout, repeat pacing, focus indicators, and inspect live key events.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void updateSettings({ keyboard: DEFAULT_KEYBOARD_SETTINGS })}
          className="nos-btn px-2.5 py-1.5 text-[11px]"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Defaults
        </button>
      </div>

      <div className="space-y-4 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="space-y-1.5">
          <label htmlFor="nos-kb-layout" className="block font-semibold">
            Input Layout Preference
          </label>
          <select
            id="nos-kb-layout"
            value={keyboard.layout}
            onChange={(e) => patchKeyboard({ layout: e.target.value })}
            className="nos-input"
          >
            {KEYBOARD_LAYOUTS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Repeat Delay</span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{keyboard.repeatDelayMs} ms</span>
          </div>
          <OsSlider
            min={150}
            max={700}
            step={25}
            value={keyboard.repeatDelayMs}
            ariaLabel="Keyboard repeat delay"
            onChange={(val) => patchKeyboard({ repeatDelayMs: val })}
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-semibold">Repeat Rate</span>
            <span className="font-mono-tabular text-[var(--nos-muted)]">{keyboard.repeatRate} chars/s</span>
          </div>
          <OsSlider
            min={10}
            max={60}
            step={5}
            value={keyboard.repeatRate}
            ariaLabel="Keyboard repeat rate"
            onChange={(val) => patchKeyboard({ repeatRate: val })}
          />
        </div>

        <div className="border-t border-[var(--nos-border)] pt-3 space-y-2.5">
          <OsSwitch
            checked={keyboard.focusOutline}
            reducedMotion={settings.reducedMotion}
            label="Visible Keyboard Focus Rings"
            description="Show clear outline rings when navigating controls with Tab"
            onChange={(next) => patchKeyboard({ focusOutline: next })}
          />
          <OsSwitch
            checked={keyboard.shortcutHints}
            reducedMotion={settings.reducedMotion}
            label="Show Shortcut Hints"
            description="Display hotkey labels inside menus and command palette"
            onChange={(next) => patchKeyboard({ shortcutHints: next })}
          />
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold">
            <Keyboard className="h-4 w-4 text-[var(--nos-primary)]" /> Live Key Event Tester
          </span>
          <span className="font-mono-tabular text-[10px] text-[var(--nos-muted)]">Press Ctrl/⌘ + / for all shortcuts</span>
        </div>
        <input
          type="text"
          readOnly
          placeholder="Focus here and press any key or shortcut…"
          onKeyDown={(e) => {
            e.preventDefault();
            const mods = [
              e.ctrlKey ? 'Ctrl' : '',
              e.metaKey ? 'Meta' : '',
              e.altKey ? 'Alt' : '',
              e.shiftKey ? 'Shift' : '',
            ]
              .filter(Boolean)
              .join(' + ');
            setLastKey({ key: e.key === ' ' ? 'Space' : e.key, code: e.code, mods });
          }}
          className="nos-input font-mono-tabular"
        />
        {lastKey && (
          <div className="flex flex-wrap gap-3 font-mono-tabular text-[11px] text-[var(--nos-muted)]">
            <span>
              Key: <strong className="text-[var(--nos-text)]">{lastKey.key}</strong>
            </span>
            <span>
              Code: <strong className="text-[var(--nos-text)]">{lastKey.code}</strong>
            </span>
            <span>
              Modifiers: <strong className="text-[var(--nos-text)]">{lastKey.mods || 'None'}</strong>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export const PrinterSettingsSection: React.FC<SectionCommonProps> = ({
  settings,
  updateSettings,
  notify,
}) => {
  const printer: PrinterSettings = { ...DEFAULT_PRINTER_SETTINGS, ...settings.printer };
  const [mediaCounts, setMediaCounts] = useState<{
    audioInputs: number;
    audioOutputs: number;
    videoInputs: number;
  } | null>(null);

  const refreshMedia = useCallback(async () => {
    setMediaCounts(await enumerateMediaDevices());
  }, []);

  useEffect(() => {
    void refreshMedia();
  }, [refreshMedia]);

  const patchPrinter = (patch: Partial<PrinterSettings>) =>
    void updateSettings({ printer: { ...printer, ...patch } });

  const handleConnectPrinter = async (kind: 'usb' | 'serial') => {
    try {
      const dev = kind === 'usb' ? await requestUsbDevice() : await requestSerialPort();
      notify(`Connected ${kind.toUpperCase()} device: ${dev.name}`, 'success', 'settings');
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Could not connect ${kind.toUpperCase()} device.`;
      if (!/cancel|aborted/i.test(msg)) notify(msg, 'warning', 'settings');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">Printers, Audio &amp; Peripherals</h2>
          <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
            Configure print layout defaults, trigger native system printing, and connect USB/Serial printers or media devices.
          </p>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="nos-btn nos-btn-primary px-3 py-1.5 text-[11px]"
        >
          <Printer className="h-3.5 w-3.5" /> Print Active Window
        </button>
      </div>

      <div className="space-y-4 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="space-y-2">
          <div className="font-semibold">Paper Size</div>
          <OsSegmented<'A4' | 'Letter' | 'Legal'>
            value={printer.paperSize}
            reducedMotion={settings.reducedMotion}
            onChange={(val) => patchPrinter({ paperSize: val })}
            options={[
              { id: 'A4', label: 'A4' },
              { id: 'Letter', label: 'US Letter' },
              { id: 'Legal', label: 'Legal' },
            ]}
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <div className="font-semibold">Orientation</div>
            <OsSegmented<'portrait' | 'landscape'>
              value={printer.orientation}
              reducedMotion={settings.reducedMotion}
              onChange={(val) => patchPrinter({ orientation: val })}
              options={[
                { id: 'portrait', label: 'Portrait' },
                { id: 'landscape', label: 'Landscape' },
              ]}
            />
          </div>
          <div className="space-y-2">
            <div className="font-semibold">Color Output</div>
            <OsSegmented<'color' | 'grayscale'>
              value={printer.colorMode}
              reducedMotion={settings.reducedMotion}
              onChange={(val) => patchPrinter({ colorMode: val })}
              options={[
                { id: 'color', label: 'Color' },
                { id: 'grayscale', label: 'Grayscale' },
              ]}
            />
          </div>
        </div>

        <OsSwitch
          checked={printer.includeBackground}
          reducedMotion={settings.reducedMotion}
          label="Include Background Graphics"
          description="Request background colors/shading when supported by the system print dialog"
          onChange={(next) => patchPrinter({ includeBackground: next })}
        />

        <div className="flex flex-wrap gap-2 border-t border-[var(--nos-border)] pt-3">
          <button
            type="button"
            onClick={() => void handleConnectPrinter('usb')}
            className="nos-btn text-[11px]"
          >
            <Usb className="h-3.5 w-3.5" /> Pair USB / Thermal Printer
          </button>
          <button
            type="button"
            onClick={() => void handleConnectPrinter('serial')}
            className="nos-btn text-[11px]"
          >
            <Cable className="h-3.5 w-3.5" /> Pair Serial Receipt Printer
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Detected Media Devices</span>
          <button type="button" onClick={() => void refreshMedia()} className="nos-btn px-2 py-1 text-[11px]">
            <RefreshCw className="h-3 w-3" /> Rescan
          </button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2.5">
            <Mic className="h-4 w-4 text-[var(--nos-primary)]" />
            <div>
              <div className="text-[10px] text-[var(--nos-muted)]">Microphones</div>
              <div className="font-mono-tabular font-semibold">{mediaCounts?.audioInputs ?? '—'}</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2.5">
            <Volume2 className="h-4 w-4 text-[var(--nos-primary)]" />
            <div>
              <div className="text-[10px] text-[var(--nos-muted)]">Audio Outputs</div>
              <div className="font-mono-tabular font-semibold">{mediaCounts?.audioOutputs ?? '—'}</div>
            </div>
          </div>
          <div className="flex items-center gap-2.5 rounded-xl border border-[var(--nos-border)] bg-black/15 px-3 py-2.5">
            <Camera className="h-4 w-4 text-[var(--nos-primary)]" />
            <div>
              <div className="text-[10px] text-[var(--nos-muted)]">Cameras</div>
              <div className="font-mono-tabular font-semibold">{mediaCounts?.videoInputs ?? '—'}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const AccessibilitySettingsSection: React.FC<SectionCommonProps> = ({
  settings,
  updateSettings,
  notify,
}) => {
  const a11y: AccessibilitySettings = { ...DEFAULT_ACCESSIBILITY_SETTINGS, ...settings.accessibility };
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const [persisted, setPersisted] = useState<boolean | null>(null);

  useEffect(() => {
    checkPersistentStorage().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  const patchA11y = (patch: Partial<AccessibilitySettings>) =>
    void updateSettings({ accessibility: { ...a11y, ...patch } });

  const handleRequestNotif = async () => {
    const res = await requestSystemNotificationPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      sendSystemNotification('nOS Notifications Enabled', 'You will now receive native alerts.');
      notify('Native notifications enabled.', 'success', 'settings');
    } else if (res === 'denied') {
      notify('Notifications are blocked in browser site settings.', 'warning', 'settings');
    } else if (res === 'unsupported') {
      notify('Browser notifications are not supported in this context.', 'info', 'settings');
    }
  };

  const handleShareTest = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: 'nOS', text: 'Adaptive Liquid AI Web OS', url: window.location.origin });
      } catch {
        // user cancelled share sheet
      }
    } else {
      notify('Web Share API is unavailable on this browser.', 'info', 'settings');
    }
  };

  return (
    <div className="space-y-4 text-xs">
      <div>
        <h2 className="text-base font-semibold">Accessibility, Alerts &amp; Storage</h2>
        <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
          Improve readability, control Do Not Disturb, manage native browser notifications, and protect offline storage.
        </p>
      </div>

      <div className="space-y-2.5 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="mb-1 flex items-center gap-2 font-semibold">
          <Accessibility className="h-4 w-4 text-[var(--nos-primary)]" /> Visual &amp; Motion
        </div>
        <OsSwitch
          checked={a11y.highContrast}
          reducedMotion={settings.reducedMotion}
          label="High Contrast Borders"
          description="Strengthen window edges, panels, and input outlines"
          onChange={(next) => patchA11y({ highContrast: next })}
        />
        <OsSwitch
          checked={a11y.largeText}
          reducedMotion={settings.reducedMotion}
          label="Larger Text"
          description="Increase base interface font size for easier reading"
          onChange={(next) => patchA11y({ largeText: next })}
        />
        <OsSwitch
          checked={a11y.boldText}
          reducedMotion={settings.reducedMotion}
          label="Bold UI Labels"
          description="Slightly boost font weight across labels and controls"
          onChange={(next) => patchA11y({ boldText: next })}
        />
        <OsSwitch
          checked={settings.reducedMotion}
          reducedMotion={settings.reducedMotion}
          label="Reduce Motion"
          description="Disable spring overshoot and decorative glass shimmer"
          onChange={(next) => void updateSettings({ reducedMotion: next })}
        />
      </div>

      <div className="space-y-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center gap-2 font-semibold">
          {settings.doNotDisturb ? (
            <BellOff className="h-4 w-4 text-violet-400" />
          ) : (
            <Bell className="h-4 w-4 text-[var(--nos-primary)]" />
          )}
          Notifications &amp; Focus
        </div>
        <OsSwitch
          checked={Boolean(settings.doNotDisturb)}
          reducedMotion={settings.reducedMotion}
          label="Do Not Disturb"
          description="Silence popup toasts and notification chimes (events still log quietly)"
          onChange={(next) => void updateSettings({ doNotDisturb: next })}
        />
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--nos-border)] pt-3">
          <div>
            <div className="font-medium">Native Browser Alerts</div>
            <div className="text-[11px] text-[var(--nos-muted)]">
              Permission: <span className="font-mono-tabular capitalize">{notifPerm}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void handleRequestNotif()} className="nos-btn text-[11px]">
              <Bell className="h-3.5 w-3.5" /> {notifPerm === 'granted' ? 'Send Test' : 'Enable Alerts'}
            </button>
            <button type="button" onClick={() => void handleShareTest()} className="nos-btn text-[11px]">
              <Share2 className="h-3.5 w-3.5" /> Share App
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4">
        <div className="flex items-center gap-2.5">
          <HardDrive className="h-4 w-4 text-[var(--nos-primary)]" />
          <div>
            <div className="font-semibold">Persistent Offline Storage</div>
            <div className="text-[11px] text-[var(--nos-muted)]">
              {persisted === true
                ? 'Protected — browser will not automatically evict your local files.'
                : persisted === false
                ? 'Best-effort storage. Request persistence to protect cached files.'
                : 'Checking storage persistence status…'}
            </div>
          </div>
        </div>
        {persisted !== true && (
          <button
            type="button"
            onClick={async () => {
              const ok = await requestPersistentStorage();
              setPersisted(ok);
              notify(
                ok ? 'Persistent storage granted!' : 'Browser denied or does not require explicit persistence.',
                ok ? 'success' : 'info',
                'settings'
              );
            }}
            className="nos-btn nos-btn-primary text-[11px]"
          >
            Request Persistence
          </button>
        )}
      </div>
    </div>
  );
};

export const NativeCapabilitiesGrid: React.FC = () => {
  const caps = getNativeCapabilities();
  const items: Array<{ label: string; ok: boolean; note?: string }> = [
    { label: 'Service Worker (Offline PWA)', ok: caps.serviceWorker },
    { label: 'Web Bluetooth', ok: caps.bluetooth },
    { label: 'WebUSB', ok: caps.usb },
    { label: 'WebHID', ok: caps.hid },
    { label: 'Web Serial', ok: caps.serial },
    { label: 'Native Print Dialog', ok: caps.print },
    { label: 'Notifications API', ok: caps.notifications, note: caps.notificationPermission },
    { label: 'Async Clipboard', ok: caps.clipboard },
    { label: 'Web Share Sheet', ok: caps.share },
    { label: 'Haptic Vibration', ok: caps.vibrate },
    { label: 'App Badging', ok: caps.badging },
    { label: 'Fullscreen API', ok: caps.fullscreen },
    { label: 'Screen Wake Lock', ok: caps.wakeLock },
    { label: 'Orientation Lock', ok: caps.orientationLock },
    { label: 'Geolocation', ok: caps.geolocation },
    { label: 'Media Devices', ok: caps.mediaDevices },
    { label: 'File System Access', ok: caps.fileSystemAccess },
    { label: 'OPFS Local Disk', ok: caps.opfs },
    { label: 'Persistent Storage', ok: caps.persistentStorage },
    { label: 'PWA File Launch Queue', ok: caps.launchQueue },
    { label: 'Window Controls Overlay', ok: caps.windowControlsOverlay },
  ];

  return (
    <div className="rounded-2xl border border-[var(--nos-border)] bg-white/[0.03] p-4 space-y-2.5">
      <h3 className="text-sm font-semibold">Native Browser Capabilities</h3>
      <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((item) => (
          <div
            key={item.label}
            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-black/15 px-2.5 py-2"
          >
            <span className="truncate text-[11px]">{item.label}</span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 text-[10px] font-medium ${
                item.ok ? 'text-emerald-400' : 'text-[var(--nos-muted)]'
              }`}
            >
              {item.ok ? (
                <CheckCircle2 className="h-3.5 w-3.5" />
              ) : (
                <XCircle className="h-3.5 w-3.5 opacity-60" />
              )}
              {item.note && item.ok ? item.note : item.ok ? 'Ready' : 'N/A'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
};
