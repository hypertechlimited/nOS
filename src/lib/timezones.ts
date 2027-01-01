export type TimezoneGroupId =
  | 'all'
  | 'Africa'
  | 'America'
  | 'Antarctica'
  | 'Asia'
  | 'Atlantic'
  | 'Australia'
  | 'Europe'
  | 'Indian'
  | 'Pacific'
  | 'UTC';

export interface TimezoneEntry {
  id: string;
  group: Exclude<TimezoneGroupId, 'all'>;
  city: string;
  regionPath: string;
  offsetMinutes: number;
  offsetLabel: string;
  label: string;
  searchText: string;
}

export const TIMEZONE_GROUPS: Array<{ id: TimezoneGroupId; label: string }> = [
  { id: 'all', label: 'All Regions' },
  { id: 'Asia', label: 'Asia' },
  { id: 'Europe', label: 'Europe' },
  { id: 'America', label: 'Americas' },
  { id: 'Africa', label: 'Africa' },
  { id: 'Australia', label: 'Australia' },
  { id: 'Pacific', label: 'Pacific' },
  { id: 'Atlantic', label: 'Atlantic' },
  { id: 'Indian', label: 'Indian Ocean' },
  { id: 'Antarctica', label: 'Antarctica' },
  { id: 'UTC', label: 'UTC' },
];

const FALLBACK_IANA_TIMEZONES = [
  'UTC',
  'Africa/Abidjan', 'Africa/Accra', 'Africa/Addis_Ababa', 'Africa/Algiers', 'Africa/Cairo',
  'Africa/Casablanca', 'Africa/Dar_es_Salaam', 'Africa/Harare', 'Africa/Johannesburg',
  'Africa/Kampala', 'Africa/Khartoum', 'Africa/Kigali', 'Africa/Kinshasa', 'Africa/Lagos',
  'Africa/Lusaka', 'Africa/Maputo', 'Africa/Nairobi', 'Africa/Tunis', 'Africa/Windhoek',
  'America/Anchorage', 'America/Argentina/Buenos_Aires', 'America/Bogota', 'America/Caracas',
  'America/Chicago', 'America/Costa_Rica', 'America/Denver', 'America/Detroit', 'America/Edmonton',
  'America/Guatemala', 'America/Halifax', 'America/Havana', 'America/Jamaica', 'America/La_Paz',
  'America/Lima', 'America/Los_Angeles', 'America/Manaus', 'America/Mexico_City', 'America/Montevideo',
  'America/New_York', 'America/Panama', 'America/Phoenix', 'America/Port-au-Prince', 'America/Puerto_Rico',
  'America/Santiago', 'America/Santo_Domingo', 'America/Sao_Paulo', 'America/St_Johns',
  'America/Toronto', 'America/Vancouver', 'America/Winnipeg',
  'Antarctica/Casey', 'Antarctica/Davis', 'Antarctica/McMurdo', 'Antarctica/Palmer',
  'Antarctica/Rothera', 'Antarctica/Syowa',
  'Asia/Almaty', 'Asia/Amman', 'Asia/Baghdad', 'Asia/Baku', 'Asia/Bangkok', 'Asia/Beirut',
  'Asia/Bishkek', 'Asia/Brunei', 'Asia/Colombo', 'Asia/Damascus', 'Asia/Dhaka', 'Asia/Dubai',
  'Asia/Dushanbe', 'Asia/Gaza', 'Asia/Ho_Chi_Minh', 'Asia/Hong_Kong', 'Asia/Irkutsk', 'Asia/Jakarta',
  'Asia/Jerusalem', 'Asia/Kabul', 'Asia/Kamchatka', 'Asia/Karachi', 'Asia/Kathmandu',
  'Asia/Kolkata', 'Asia/Krasnoyarsk', 'Asia/Kuala_Lumpur', 'Asia/Kuwait', 'Asia/Macau',
  'Asia/Magadan', 'Asia/Manila', 'Asia/Muscat', 'Asia/Nicosia', 'Asia/Novosibirsk',
  'Asia/Omsk', 'Asia/Phnom_Penh', 'Asia/Pyongyang', 'Asia/Qatar', 'Asia/Riyadh', 'Asia/Samarkand',
  'Asia/Seoul', 'Asia/Shanghai', 'Asia/Singapore', 'Asia/Taipei', 'Asia/Tashkent', 'Asia/Tbilisi',
  'Asia/Tehran', 'Asia/Thimphu', 'Asia/Tokyo', 'Asia/Ulaanbaatar', 'Asia/Vientiane',
  'Asia/Vladivostok', 'Asia/Yangon', 'Asia/Yekaterinburg', 'Asia/Yerevan',
  'Atlantic/Azores', 'Atlantic/Bermuda', 'Atlantic/Canary', 'Atlantic/Cape_Verde',
  'Atlantic/Faroe', 'Atlantic/Madeira', 'Atlantic/Reykjavik',
  'Australia/Adelaide', 'Australia/Brisbane', 'Australia/Broken_Hill', 'Australia/Darwin',
  'Australia/Hobart', 'Australia/Melbourne', 'Australia/Perth', 'Australia/Sydney',
  'Europe/Amsterdam', 'Europe/Athens', 'Europe/Belgrade', 'Europe/Berlin', 'Europe/Brussels',
  'Europe/Bucharest', 'Europe/Budapest', 'Europe/Chisinau', 'Europe/Copenhagen', 'Europe/Dublin',
  'Europe/Helsinki', 'Europe/Istanbul', 'Europe/Kyiv', 'Europe/Lisbon', 'Europe/London',
  'Europe/Luxembourg', 'Europe/Madrid', 'Europe/Malta', 'Europe/Minsk', 'Europe/Monaco',
  'Europe/Moscow', 'Europe/Oslo', 'Europe/Paris', 'Europe/Prague', 'Europe/Riga', 'Europe/Rome',
  'Europe/Sofia', 'Europe/Stockholm', 'Europe/Tallinn', 'Europe/Tirane', 'Europe/Vienna',
  'Europe/Vilnius', 'Europe/Warsaw', 'Europe/Zurich',
  'Indian/Antananarivo', 'Indian/Chagos', 'Indian/Christmas', 'Indian/Cocos',
  'Indian/Comoro', 'Indian/Kerguelen', 'Indian/Mahe', 'Indian/Maldives', 'Indian/Mauritius',
  'Indian/Mayotte', 'Indian/Reunion',
  'Pacific/Apia', 'Pacific/Auckland', 'Pacific/Chatham', 'Pacific/Easter', 'Pacific/Efate',
  'Pacific/Fiji', 'Pacific/Galapagos', 'Pacific/Guam', 'Pacific/Honolulu', 'Pacific/Majuro',
  'Pacific/Midway', 'Pacific/Noumea', 'Pacific/Pago_Pago', 'Pacific/Palau', 'Pacific/Port_Moresby',
  'Pacific/Rarotonga', 'Pacific/Tahiti', 'Pacific/Tarawa', 'Pacific/Tongatapu',
];

const ICU_ALIAS_TO_MODERN: Record<string, string> = {
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Rangoon': 'Asia/Yangon',
  'Europe/Kiev': 'Europe/Kyiv',
};

function getSupportedTimezoneIds(): string[] {
  try {
    const supportedValuesOf = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] })
      .supportedValuesOf;
    if (typeof supportedValuesOf === 'function') {
      const list = supportedValuesOf('timeZone');
      if (Array.isArray(list) && list.length > 0) {
        const set = new Set<string>(['UTC']);
        for (const id of list) {
          set.add(ICU_ALIAS_TO_MODERN[id] || id);
        }
        for (const id of FALLBACK_IANA_TIMEZONES) {
          set.add(id);
        }
        return Array.from(set);
      }
    }
  } catch {
    // Fallback below
  }
  return FALLBACK_IANA_TIMEZONES;
}

function parseOffsetLabel(rawOffset: string): { offsetMinutes: number; offsetLabel: string } {
  if (!rawOffset || rawOffset === 'GMT' || rawOffset === 'UTC') {
    return { offsetMinutes: 0, offsetLabel: 'UTC+00:00' };
  }
  const match = rawOffset.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/i);
  if (!match) {
    return { offsetMinutes: 0, offsetLabel: 'UTC+00:00' };
  }
  const sign = match[1] === '-' ? -1 : 1;
  const hrs = Number(match[2] || 0);
  const mins = Number(match[3] || 0);
  const offsetMinutes = sign * (hrs * 60 + mins);
  const offsetLabel = `UTC${sign < 0 ? '-' : '+'}${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  return { offsetMinutes, offsetLabel };
}

export function getTimezoneOffsetInfo(
  timeZone: string,
  now: Date = new Date()
): { offsetMinutes: number; offsetLabel: string } {
  if (!timeZone || timeZone === 'local') {
    const mins = -now.getTimezoneOffset();
    const sign = mins < 0 ? '-' : '+';
    const abs = Math.abs(mins);
    const hh = String(Math.floor(abs / 60)).padStart(2, '0');
    const mm = String(abs % 60).padStart(2, '0');
    return { offsetMinutes: mins, offsetLabel: `UTC${sign}${hh}:${mm}` };
  }
  if (timeZone === 'UTC' || timeZone === 'Etc/UTC' || timeZone === 'Etc/GMT') {
    return { offsetMinutes: 0, offsetLabel: 'UTC+00:00' };
  }
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'longOffset',
    });
    const tzPart = fmt.formatToParts(now).find((p) => p.type === 'timeZoneName')?.value || '';
    return parseOffsetLabel(tzPart);
  } catch {
    return { offsetMinutes: 0, offsetLabel: 'UTC+00:00' };
  }
}

export function resolveTimezoneGroup(tz: string): Exclude<TimezoneGroupId, 'all'> {
  if (tz === 'UTC' || tz.startsWith('Etc/')) return 'UTC';
  const head = tz.split('/')[0];
  switch (head) {
    case 'Africa':
    case 'America':
    case 'Antarctica':
    case 'Asia':
    case 'Atlantic':
    case 'Australia':
    case 'Europe':
    case 'Indian':
    case 'Pacific':
      return head;
    default:
      return 'UTC';
  }
}

export function formatZoneCity(tz: string): string {
  if (tz === 'local') return 'System Local';
  if (tz === 'UTC') return 'UTC (Coordinated Universal Time)';
  const parts = tz.split('/');
  const city = parts[parts.length - 1] || tz;
  return city.replace(/_/g, ' ');
}

export function getAllTimezones(now: Date = new Date()): TimezoneEntry[] {
  const ids = getSupportedTimezoneIds();
  const entries: TimezoneEntry[] = ids.map((id) => {
    const group = resolveTimezoneGroup(id);
    const city = formatZoneCity(id);
    const parts = id.split('/');
    const regionPath =
      id === 'UTC'
        ? 'Universal'
        : parts.length > 2
          ? `${parts[0]} / ${parts[1].replace(/_/g, ' ')}`
          : parts[0];
    const { offsetMinutes, offsetLabel } = getTimezoneOffsetInfo(id, now);
    const label =
      id === 'UTC'
        ? `UTC · Coordinated Universal (${offsetLabel})`
        : `${group} · ${city} (${offsetLabel})`;
    return {
      id,
      group,
      city,
      regionPath,
      offsetMinutes,
      offsetLabel,
      label,
      searchText: `${id} ${city} ${group} ${regionPath} ${offsetLabel}`.toLowerCase(),
    };
  });

  return entries.sort((a, b) => {
    if (a.id === 'UTC') return -1;
    if (b.id === 'UTC') return 1;
    return a.offsetMinutes - b.offsetMinutes || a.city.localeCompare(b.city);
  });
}

export function filterTimezones(
  entries: TimezoneEntry[],
  group: TimezoneGroupId,
  query: string
): TimezoneEntry[] {
  const q = query.trim().toLowerCase();
  return entries.filter((entry) => {
    if (group !== 'all' && entry.group !== group) return false;
    if (!q) return true;
    return entry.searchText.includes(q);
  });
}

export function formatRelativeTimezoneDiff(
  targetTz: string,
  referenceTz: string = 'local',
  now: Date = new Date()
): string {
  const target = getTimezoneOffsetInfo(targetTz, now);
  const ref = getTimezoneOffsetInfo(referenceTz, now);
  const diffMin = target.offsetMinutes - ref.offsetMinutes;
  if (diffMin === 0) return 'Same time';
  const sign = diffMin > 0 ? '+' : '-';
  const abs = Math.abs(diffMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h ${m}m`;
}
