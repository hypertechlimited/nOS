import type { McpToolSafety, NlCommandIntent } from '../types/os';

export const MCP_TOOL_SAFETY: Record<string, McpToolSafety> = {
  'vfs.list': 'read',
  'vfs.search': 'read',
  'vfs.read': 'read',
  'vfs.write': 'write',
  'hal.probe': 'read',
  'kernel.services': 'read',
  'clock.ad_to_bs': 'read',
  'clock.bs_to_ad': 'read',
  'clipboard.list': 'read',
  'clipboard.copy': 'write',
  'contacts.search': 'read',
  'contacts.add': 'write',
  'calendar.list_events': 'read',
  'calendar.add_event': 'write',
  'timer.start': 'write',
  'alarm.add': 'write',
  'security.scan': 'read',
  'security.check_url': 'read',
};

/**
 * Any unrecognized or external/remote tool defaults to write/mutating so confirmation is required.
 */
export function getToolSafety(toolName: string): McpToolSafety {
  return MCP_TOOL_SAFETY[toolName] ?? 'write';
}

export function isToolMutating(toolName: string): boolean {
  return getToolSafety(toolName) === 'write';
}

function slugifyFileName(title: string): string {
  const clean = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return clean || `note-${Date.now()}`;
}

export interface NlParseContext {
  workflows?: Array<{ id: string; name: string; mutating?: boolean }>;
  todayIso?: string;
}

export function parseNlCommand(rawInput: string, context: NlParseContext = {}): NlCommandIntent | null {
  const input = rawInput.trim();
  if (input.length < 2) return null;
  const lower = input.toLowerCase();
  const todayIso = context.todayIso || new Date().toISOString().slice(0, 10);

  // 1. Run named workflow
  const wfMatch = input.match(/^(?:run\s+workflow|workflow|automate)\s+(.+)$/i);
  if (wfMatch && context.workflows?.length) {
    const q = wfMatch[1].trim().toLowerCase();
    const matched =
      context.workflows.find((w) => w.id.toLowerCase() === q || w.name.toLowerCase() === q) ||
      context.workflows.find((w) => w.name.toLowerCase().includes(q));
    if (matched) {
      const mutating = Boolean(matched.mutating);
      return {
        id: `nl-wf-${matched.id}`,
        kind: 'workflow',
        title: `Run Workflow: ${matched.name}`,
        summary: mutating
          ? 'Executes saved workflow steps (mutating steps require approval)'
          : 'Auto-runs read-only workflow rules in workflowd',
        workflowId: matched.id,
        safety: mutating ? 'write' : 'read',
        mutating,
      };
    }
  }

  // 2. BS / AD Date conversions
  if (/^(?:bs\s*today|today\s*bs|nepali\s*date(?:\s+today)?|bikram\s*sambat(?:\s+today)?)$/i.test(lower)) {
    return {
      id: 'nl-bs-today',
      kind: 'tool',
      title: 'Convert Today AD -> Bikram Sambat (BS)',
      summary: `Query Bikram Sambat calendar date for ${todayIso}`,
      toolName: 'clock.ad_to_bs',
      args: { date: todayIso },
      safety: 'read',
      mutating: false,
    };
  }

  const adToBsMatch =
    input.match(/^(?:ad\s*(?:to|->)\s*bs|convert(?:\s+ad)?|bs\s+of)\s+(\d{4}-\d{2}-\d{2})(?:\s+to\s+bs)?$/i) ||
    input.match(/^(\d{4}-\d{2}-\d{2})\s+(?:to|in)\s+bs$/i);
  if (adToBsMatch) {
    return {
      id: 'nl-ad-to-bs',
      kind: 'tool',
      title: `Convert ${adToBsMatch[1]} AD -> BS`,
      summary: `Compute Bikram Sambat date for ${adToBsMatch[1]}`,
      toolName: 'clock.ad_to_bs',
      args: { date: adToBsMatch[1] },
      safety: 'read',
      mutating: false,
    };
  }

  const bsToAdMatch = input.match(/^(?:bs\s*(?:to|->)\s*ad|bs)\s+(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/i);
  if (bsToAdMatch) {
    const year = Number(bsToAdMatch[1]);
    const month = Number(bsToAdMatch[2]);
    const day = Number(bsToAdMatch[3]);
    return {
      id: 'nl-bs-to-ad',
      kind: 'tool',
      title: `Convert ${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')} BS -> AD`,
      summary: 'Compute Gregorian AD date from Bikram Sambat',
      toolName: 'clock.bs_to_ad',
      args: { year, month, day },
      safety: 'read',
      mutating: false,
    };
  }

  // 3. Hardware & Kernel inspection
  if (/^(?:hal|hal\s+probe|hardware|hardware\s+info|system\s+probe|sysinfo)$/i.test(lower)) {
    return {
      id: 'nl-hal-probe',
      kind: 'tool',
      title: 'Probe Hardware Abstraction Layer (hald)',
      summary: 'Inspect CPU cores, memory, WebGPU, COI, wake lock & storage quota',
      toolName: 'hal.probe',
      args: {},
      safety: 'read',
      mutating: false,
    };
  }

  if (/^(?:services|kernel\s+services|daemons|ps|system\s+services)$/i.test(lower)) {
    return {
      id: 'nl-kernel-services',
      kind: 'tool',
      title: 'List Native Kernel Services',
      summary: 'Inspect status of hald, vfsd, authd, windowd, timerd, and workflowd',
      toolName: 'kernel.services',
      args: {},
      safety: 'read',
      mutating: false,
    };
  }

  // 4. VFS Search, List, Read, New Note
  const vfsSearchMatch = input.match(/^(?:search\s+files?|find\s+files?|grep\s+files?)\s+(?:for\s+)?(.+)$/i);
  if (vfsSearchMatch) {
    const query = vfsSearchMatch[1].trim();
    return {
      id: 'nl-vfs-search',
      kind: 'tool',
      title: `Search Files for "${query}"`,
      summary: 'Recursive filename search inside home:/',
      toolName: 'vfs.search',
      args: { query, limit: 20 },
      safety: 'read',
      mutating: false,
    };
  }

  const vfsListMatch = input.match(/^(?:list(?:\s+files(?:\s+in)?)?|ls|dir)\s+((?:home|opfs|local):\/\S*)$/i);
  if (vfsListMatch) {
    return {
      id: 'nl-vfs-list',
      kind: 'tool',
      title: `List ${vfsListMatch[1]}`,
      summary: `Read directory entries in ${vfsListMatch[1]}`,
      toolName: 'vfs.list',
      args: { path: vfsListMatch[1] },
      safety: 'read',
      mutating: false,
    };
  }

  const vfsReadMatch = input.match(/^(?:read|cat|show\s+file|inspect\s+file)\s+((?:home|opfs|local):\/\S+)$/i);
  if (vfsReadMatch) {
    return {
      id: 'nl-vfs-read',
      kind: 'tool',
      title: `Read ${vfsReadMatch[1]}`,
      summary: `Read UTF-8 content from ${vfsReadMatch[1]}`,
      toolName: 'vfs.read',
      args: { path: vfsReadMatch[1] },
      safety: 'read',
      mutating: false,
    };
  }

  const newNoteMatch = input.match(/^(?:new|create|write)\s+note\s+(.+?)(?:\s*(?:::|:|\|)\s*([\s\S]+))?$/i);
  if (newNoteMatch) {
    const title = newNoteMatch[1].trim();
    const body = (newNoteMatch[2] || '').trim();
    const targetPath = `home:/Documents/${slugifyFileName(title)}.md`;
    const content = `# ${title}\n\n${body ? `${body}\n` : ''}`;
    return {
      id: 'nl-new-note',
      kind: 'tool',
      title: `Create Note "${title}"`,
      summary: `Writes Markdown file to ${targetPath}`,
      toolName: 'vfs.write',
      args: { path: targetPath, content },
      safety: 'write',
      mutating: true,
    };
  }

  // 5. Calendar Agenda & Scheduling
  if (/^(?:events|agenda|my\s+events|calendar\s+events|today\s+agenda|schedule\s+list)$/i.test(lower)) {
    return {
      id: 'nl-calendar-list-all',
      kind: 'tool',
      title: 'List Calendar Events',
      summary: 'Read saved events from home:/.nos/calendar.json',
      toolName: 'calendar.list_events',
      args: { date: '' },
      safety: 'read',
      mutating: false,
    };
  }

  const eventsOnMatch = input.match(/^(?:events|agenda)\s+(?:on|for)\s+(today|\d{4}-\d{2}-\d{2})$/i);
  if (eventsOnMatch) {
    const dateVal = eventsOnMatch[1].toLowerCase() === 'today' ? todayIso : eventsOnMatch[1];
    return {
      id: 'nl-calendar-list-day',
      kind: 'tool',
      title: `Agenda for ${dateVal}`,
      summary: `List scheduled events on ${dateVal}`,
      toolName: 'calendar.list_events',
      args: { date: dateVal },
      safety: 'read',
      mutating: false,
    };
  }

  const schedMatch = input.match(
    /^(?:schedule|add\s+event|book\s+event)\s+(?:on\s+)?(today|\d{4}-\d{2}-\d{2})(?:\s+(?:at\s+)?(\d{1,2}:\d{2}))?\s+(.+)$/i
  );
  if (schedMatch) {
    const dateVal = schedMatch[1].toLowerCase() === 'today' ? todayIso : schedMatch[1];
    const timeVal = schedMatch[2]
      ? schedMatch[2].padStart(5, '0')
      : undefined;
    const title = schedMatch[3].trim();
    return {
      id: 'nl-calendar-add',
      kind: 'tool',
      title: `Schedule "${title}" on ${dateVal}${timeVal ? ` @ ${timeVal}` : ''}`,
      summary: 'Appends event to home:/.nos/calendar.json',
      toolName: 'calendar.add_event',
      args: { date: dateVal, ...(timeVal ? { time: timeVal } : {}), title },
      safety: 'write',
      mutating: true,
    };
  }

  // 6. Contacts Search & Add
  const contactSearchMatch = input.match(/^(?:contacts?|find\s+contact|lookup\s+contact|search\s+contacts?)(?:\s+(?:for\s+)?(.+))?$/i);
  if (contactSearchMatch) {
    const q = (contactSearchMatch[1] || '').trim();
    return {
      id: 'nl-contacts-search',
      kind: 'tool',
      title: q ? `Find Contacts matching "${q}"` : 'List All Contacts',
      summary: 'Read contacts directory in home:/.nos/contacts.json',
      toolName: 'contacts.search',
      args: { query: q },
      safety: 'read',
      mutating: false,
    };
  }

  const contactAddMatch = input.match(/^(?:add|create|new)\s+contact\s+(.+)$/i);
  if (contactAddMatch) {
    const rest = contactAddMatch[1].trim();
    const parts = rest.includes('|')
      ? rest.split('|').map((p) => p.trim())
      : [rest];
    let name = parts[0] || '';
    let email = parts[1] || '';
    const phone = parts[2] || '';
    if (!rest.includes('|')) {
      const emailFound = rest.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      if (emailFound) {
        email = emailFound[0];
        name = rest.replace(emailFound[0], '').trim();
      }
    }
    if (name) {
      return {
        id: 'nl-contacts-add',
        kind: 'tool',
        title: `Add Contact "${name}"`,
        summary: `Writes contact entry to home:/.nos/contacts.json`,
        toolName: 'contacts.add',
        args: { name, email, phone },
        safety: 'write',
        mutating: true,
      };
    }
  }

  // 7. Timer & Alarm
  const timerMatch = input.match(/^(?:start\s+)?(?:timer|focus|countdown)\s+(\d{1,3})\s*(?:m|min|mins|minutes?)?(?:\s+(.+))?$/i);
  if (timerMatch) {
    const minutes = Math.max(1, Math.min(180, Number(timerMatch[1])));
    const label = (timerMatch[2] || `${minutes}m Focus`).trim();
    return {
      id: 'nl-timer-start',
      kind: 'tool',
      title: `Start ${minutes}m Timer ("${label}")`,
      summary: 'Starts system countdown in timerd daemon',
      toolName: 'timer.start',
      args: { minutes, label },
      safety: 'write',
      mutating: true,
    };
  }

  const alarmMatch = input.match(/^(?:set\s+|add\s+)?alarm\s+(?:at\s+)?(\d{1,2}:\d{2})(?:\s+(.+))?$/i);
  if (alarmMatch) {
    const time = alarmMatch[1].padStart(5, '0');
    const label = (alarmMatch[2] || `Alarm ${time}`).trim();
    return {
      id: 'nl-alarm-add',
      kind: 'tool',
      title: `Set Daily Alarm @ ${time}`,
      summary: `Registers "${label}" alarm in timerd`,
      toolName: 'alarm.add',
      args: { time, label },
      safety: 'write',
      mutating: true,
    };
  }

  // 8. Clipboard
  if (/^(?:clipboard|clipboard\s+history|clips)$/i.test(lower)) {
    return {
      id: 'nl-clipboard-list',
      kind: 'tool',
      title: 'Inspect Clipboard History',
      summary: 'Read recent clipboard daemon entries',
      toolName: 'clipboard.list',
      args: {},
      safety: 'read',
      mutating: false,
    };
  }

  const copyMatch = input.match(/^copy\s+(.+)$/i);
  if (copyMatch) {
    const text = copyMatch[1];
    return {
      id: 'nl-clipboard-copy',
      kind: 'tool',
      title: 'Copy Text to Clipboard',
      summary: `Push ${text.length} chars to clipboardd & host clipboard`,
      toolName: 'clipboard.copy',
      args: { text },
      safety: 'write',
      mutating: true,
    };
  }

  // 9. Hybrid Antivirus & Web Shield
  if (/^(?:av\s+scan|scan(?:\s+files|\s+system|\s+quick|\s+deep)?|antivirus(?:\s+scan)?(?:\s+quick|\s+deep)?)$/i.test(lower)) {
    const mode = /\bdeep\b/i.test(lower) ? 'deep' : 'quick';
    return {
      id: `nl-security-scan-${mode}`,
      kind: 'tool',
      title: mode === 'deep' ? 'Run Deep Antivirus Scan' : 'Run Quick Antivirus Scan',
      summary:
        mode === 'deep'
          ? 'Inspect all files inside home:/ for signatures & heuristics'
          : 'Inspect Desktop, Documents, Downloads & Notes',
      toolName: 'security.scan',
      args: { mode },
      safety: 'read',
      mutating: false,
    };
  }

  const shieldMatch = input.match(/^(?:shield|check\s+url|scan\s+url|url\s+safety)\s+(\S+)$/i);
  if (shieldMatch) {
    const url = shieldMatch[1].trim();
    return {
      id: 'nl-security-check-url',
      kind: 'tool',
      title: `Web Shield Inspect: ${url}`,
      summary: 'Evaluate phishing, Punycode, scheme & blocklist rules',
      toolName: 'security.check_url',
      args: { url },
      safety: 'read',
      mutating: false,
    };
  }

  return null;
}
