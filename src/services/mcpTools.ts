import { adPartsToBs, adToBs, bsToAd, formatBsDate, utcDateToIsoAdKey } from '../lib/bsDate';
import { getToolSafety } from '../lib/nlCommandParser';
import { evaluateUrlSafety } from '../lib/securityScanner';
import { vfsList, vfsReadJson, vfsReadText, vfsSearch, vfsWriteText } from '../lib/vfs';
import type { McpToolSpec } from '../types/os';
import { agentBroker } from './agentBroker';
import { antivirusService } from './antivirusService';
import { clipboardService } from './clipboardService';
import { platformHal } from './hal';
import { nativeKernel } from './kernel';
import { timerService } from './timerService';

export interface BuiltInConnectorMeta {
  id: 'mcp-vfs' | 'mcp-system' | 'mcp-workspace' | 'mcp-security';
  name: string;
  description: string;
}

export const BUILT_IN_CONNECTOR_META: BuiltInConnectorMeta[] = [
  {
    id: 'mcp-vfs',
    name: 'VFS Filesystem MCP',
    description: 'Inspect, search, read, and write confined workspace files across home:/, opfs:/, and local:/.',
  },
  {
    id: 'mcp-system',
    name: 'System, HAL & BS Clock MCP',
    description: 'Query live HAL hardware telemetry, native kernel daemons, and Bikram Sambat date conversions.',
  },
  {
    id: 'mcp-workspace',
    name: 'Daily Workspace MCP',
    description: 'Interact with Clipboard daemon, Contacts, Calendar agenda, and Focus/Alarm timers.',
  },
  {
    id: 'mcp-security',
    name: 'Hybrid Antivirus & Web Shield MCP',
    description: 'Run on-demand VFS threat scans and inspect URLs against phishing, Punycode, and rule lists.',
  },
];

export const MCP_TOOL_SPECS: McpToolSpec[] = [
  {
    name: 'vfs.list',
    connectorId: 'mcp-vfs',
    safety: getToolSafety('vfs.list'),
    description: 'List directory entries under a VFS path.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    defaultArgs: { path: 'home:/Documents' },
    run: async (args) => {
      const entries = await vfsList(String(args.path || 'home:/'));
      return { count: entries.length, entries };
    },
  },
  {
    name: 'vfs.search',
    connectorId: 'mcp-vfs',
    safety: getToolSafety('vfs.search'),
    description: 'Recursive filename search inside home:/.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number' } },
      required: ['query'],
    },
    defaultArgs: { query: 'Welcome', limit: 15 },
    run: async (args) => {
      const matches = await vfsSearch('home:/', String(args.query || ''), Number(args.limit || 20));
      return { count: matches.length, matches };
    },
  },
  {
    name: 'vfs.read',
    connectorId: 'mcp-vfs',
    safety: getToolSafety('vfs.read'),
    description: 'Read UTF-8 text from a workspace file.',
    inputSchema: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
    defaultArgs: { path: 'home:/Documents/Welcome.md' },
    run: async (args) => {
      const target = String(args.path || '');
      const text = await vfsReadText(target);
      return { path: target, bytes: text.length, content: text };
    },
  },
  {
    name: 'vfs.write',
    connectorId: 'mcp-vfs',
    safety: getToolSafety('vfs.write'),
    description: 'Write UTF-8 text safely to a VFS file.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string' }, content: { type: 'string' } },
      required: ['path', 'content'],
    },
    defaultArgs: { path: 'home:/Documents/mcp-output.txt', content: 'Created via nOS MCP Connector\n' },
    run: async (args) => {
      const target = String(args.path || '');
      const content = String(args.content ?? '');
      await vfsWriteText(target, content);
      return { ok: true, path: target, bytes: content.length };
    },
  },
  {
    name: 'hal.probe',
    connectorId: 'mcp-system',
    safety: getToolSafety('hal.probe'),
    description: 'Inspect current host HAL capabilities (CPU, memory, WebGPU, COI, storage, Wake Lock).',
    inputSchema: { type: 'object', properties: {} },
    defaultArgs: {},
    run: async () => platformHal.probeCapabilities(),
  },
  {
    name: 'kernel.services',
    connectorId: 'mcp-system',
    safety: getToolSafety('kernel.services'),
    description: 'List all native user-space daemons registered with nativeKernel.',
    inputSchema: { type: 'object', properties: {} },
    defaultArgs: {},
    run: async () => nativeKernel.getServices(),
  },
  {
    name: 'clock.ad_to_bs',
    connectorId: 'mcp-system',
    safety: getToolSafety('clock.ad_to_bs'),
    description: 'Convert an AD YYYY-MM-DD date to Bikram Sambat (BS).',
    inputSchema: { type: 'object', properties: { date: { type: 'string' } } },
    defaultArgs: { date: new Date().toISOString().slice(0, 10) },
    run: async (args) => {
      const iso = String(args.date || '').trim();
      const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const bs = match
        ? adPartsToBs(Number(match[1]), Number(match[2]), Number(match[3]))
        : adToBs(new Date());
      return { input: iso || 'today', bs, formatted: formatBsDate(bs) };
    },
  },
  {
    name: 'clock.bs_to_ad',
    connectorId: 'mcp-system',
    safety: getToolSafety('clock.bs_to_ad'),
    description: 'Convert a Bikram Sambat (BS) year/month/day to Gregorian AD.',
    inputSchema: {
      type: 'object',
      properties: { year: { type: 'number' }, month: { type: 'number' }, day: { type: 'number' } },
      required: ['year', 'month', 'day'],
    },
    defaultArgs: { year: 2083, month: 1, day: 1 },
    run: async (args) => {
      const ad = bsToAd(Number(args.year), Number(args.month), Number(args.day));
      return ad
        ? { adIso: utcDateToIsoAdKey(ad), weekday: ad.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) }
        : { error: 'BS date outside supported 2000-2095 range' };
    },
  },
  {
    name: 'clipboard.list',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('clipboard.list'),
    description: 'Read recent clipboard daemon history entries.',
    inputSchema: { type: 'object', properties: {} },
    defaultArgs: {},
    run: async () => clipboardService.getEntries(),
  },
  {
    name: 'clipboard.copy',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('clipboard.copy'),
    description: 'Push text to the nOS clipboard daemon and host clipboard.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    defaultArgs: { text: 'Copied from nOS MCP Connector' },
    run: async (args) => {
      const text = String(args.text || '');
      await clipboardService.copyText(text, 'MCP Tool');
      return { ok: true, length: text.length };
    },
  },
  {
    name: 'contacts.search',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('contacts.search'),
    description: 'Search saved contacts stored in home:/.nos/contacts.json.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
    defaultArgs: { query: '' },
    run: async (args) => {
      const res = await vfsReadJson<Array<Record<string, unknown>>>(
        'home:/.nos/contacts.json',
        [],
        (v): v is Array<Record<string, unknown>> => Array.isArray(v)
      );
      if (res.error) throw new Error(res.error);
      const q = String(args.query || '').toLowerCase().trim();
      const items = res.data.filter(
        (c) =>
          !q ||
          String(c.name || '').toLowerCase().includes(q) ||
          String(c.email || '').toLowerCase().includes(q) ||
          String(c.phone || '').toLowerCase().includes(q)
      );
      return { count: items.length, contacts: items };
    },
  },
  {
    name: 'contacts.add',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('contacts.add'),
    description: 'Save a new contact record into home:/.nos/contacts.json.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string' },
        email: { type: 'string' },
        phone: { type: 'string' },
        group: { type: 'string' },
      },
      required: ['name'],
    },
    defaultArgs: { name: 'New Contact', email: 'hello@example.com', phone: '', group: 'Personal' },
    run: async (args) => {
      const name = String(args.name || '').trim();
      if (!name) throw new Error('Contact name is required.');
      const res = await vfsReadJson<Array<Record<string, unknown>>>(
        'home:/.nos/contacts.json',
        [],
        (v): v is Array<Record<string, unknown>> => Array.isArray(v)
      );
      if (res.error) throw new Error(res.error);
      const item = {
        id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        name: name.slice(0, 80),
        email: String(args.email || '').trim(),
        phone: String(args.phone || '').trim(),
        group: ['Work', 'Personal', 'Family', 'Other'].includes(String(args.group)) ? String(args.group) : 'Personal',
        favorite: false,
        updatedAt: Date.now(),
      };
      const next = [item, ...res.data];
      await vfsWriteText('home:/.nos/contacts.json', JSON.stringify(next, null, 2));
      return { ok: true, contact: item, total: next.length };
    },
  },
  {
    name: 'calendar.list_events',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('calendar.list_events'),
    description: 'Read upcoming or date-matched calendar events from home:/.nos/calendar.json.',
    inputSchema: { type: 'object', properties: { date: { type: 'string' } } },
    defaultArgs: { date: '' },
    run: async (args) => {
      const res = await vfsReadJson<Array<Record<string, unknown>>>(
        'home:/.nos/calendar.json',
        [],
        (v): v is Array<Record<string, unknown>> => Array.isArray(v)
      );
      if (res.error) throw new Error(res.error);
      const dateFilter = String(args.date || '').trim();
      const events = res.data.filter((e) => !dateFilter || e.date === dateFilter);
      return { count: events.length, events };
    },
  },
  {
    name: 'calendar.add_event',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('calendar.add_event'),
    description: 'Schedule a calendar event into home:/.nos/calendar.json.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        time: { type: 'string' },
        title: { type: 'string' },
        notes: { type: 'string' },
      },
      required: ['date', 'title'],
    },
    defaultArgs: { date: new Date().toISOString().slice(0, 10), time: '09:30', title: 'Workspace Sync' },
    run: async (args) => {
      const date = String(args.date || new Date().toISOString().slice(0, 10)).trim();
      const title = String(args.title || '').trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Date must be YYYY-MM-DD.');
      if (!title) throw new Error('Event title is required.');
      const res = await vfsReadJson<Array<Record<string, unknown>>>(
        'home:/.nos/calendar.json',
        [],
        (v): v is Array<Record<string, unknown>> => Array.isArray(v)
      );
      if (res.error) throw new Error(res.error);
      const item = {
        id: `evt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        date,
        time: args.time ? String(args.time).trim() : undefined,
        title: title.slice(0, 80),
        notes: args.notes ? String(args.notes).trim().slice(0, 240) : undefined,
      };
      const next = [...res.data, item];
      await vfsWriteText('home:/.nos/calendar.json', JSON.stringify(next, null, 2));
      return { ok: true, event: item, total: next.length };
    },
  },
  {
    name: 'timer.start',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('timer.start'),
    description: 'Start a system focus countdown timer in timerd.',
    inputSchema: {
      type: 'object',
      properties: { minutes: { type: 'number' }, label: { type: 'string' } },
      required: ['minutes'],
    },
    defaultArgs: { minutes: 15, label: 'MCP Focus Sprint' },
    run: async (args) => {
      const mins = Math.max(1, Math.min(180, Number(args.minutes || 15)));
      const label = String(args.label || `${mins}m Focus`);
      timerService.setCountdownPreset(mins, label);
      timerService.startCountdown();
      return { ok: true, minutes: mins, label };
    },
  },
  {
    name: 'alarm.add',
    connectorId: 'mcp-workspace',
    safety: getToolSafety('alarm.add'),
    description: 'Register a daily HH:MM alarm chime in timerd.',
    inputSchema: {
      type: 'object',
      properties: { time: { type: 'string' }, label: { type: 'string' } },
      required: ['time'],
    },
    defaultArgs: { time: '09:00', label: 'Daily Standup' },
    run: async (args) => {
      const time = String(args.time || '').trim();
      if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Alarm time must be HH:MM (24-hour format).');
      const label = String(args.label || `Alarm ${time}`).trim();
      timerService.addAlarm(time, label);
      return { ok: true, time, label };
    },
  },
  {
    name: 'security.scan',
    connectorId: 'mcp-security',
    safety: getToolSafety('security.scan'),
    description: 'Run a quick or deep Antivirus scan across VFS user files.',
    inputSchema: {
      type: 'object',
      properties: { mode: { type: 'string', enum: ['quick', 'deep'] } },
    },
    defaultArgs: { mode: 'quick' },
    run: async (args) => {
      const mode = String(args.mode || '').toLowerCase() === 'deep' ? 'deep' : 'quick';
      const report = await antivirusService.runVfsScan(mode);
      return {
        mode: report.mode,
        filesScanned: report.filesScanned,
        flaggedFiles: report.flaggedFiles,
        threatsFound: report.threatsFound,
        durationMs: report.durationMs,
        flagged: report.items.slice(0, 8).map((i) => ({
          path: i.path,
          riskLevel: i.riskLevel,
          reasons: i.findings.map((f) => f.title),
        })),
      };
    },
  },
  {
    name: 'security.check_url',
    connectorId: 'mcp-security',
    safety: getToolSafety('security.check_url'),
    description: 'Inspect a URL against Hybrid Web Shield phishing, Punycode, scheme, and domain rules.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string' } },
      required: ['url'],
    },
    defaultArgs: { url: 'https://developer.mozilla.org' },
    run: async (args) => {
      const url = String(args.url || '').trim();
      return evaluateUrlSafety(url, antivirusService.getConfig());
    },
  },
];

export function getMcpToolSpec(name: string): McpToolSpec | undefined {
  return MCP_TOOL_SPECS.find((t) => t.name === name);
}

export async function executeMcpTool(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
  const spec = getMcpToolSpec(name);
  if (!spec) {
    throw new Error(`Unknown native MCP tool "${name}".`);
  }
  const scope = spec.safety === 'read' ? 'read' : 'write';
  const targetPath = typeof args.path === 'string' ? args.path : undefined;
  const check = agentBroker.evaluateToolAccess({
    toolName: spec.name,
    scope,
    targetPath,
    actor: 'MCP Tool',
    source: 'mcp',
  });
  if (!check.allowed) {
    throw new Error(check.reason || `Access denied for tool "${name}".`);
  }
  const result = await spec.run(args);
  return agentBroker.redactIfEnabled(spec.name, result);
}
