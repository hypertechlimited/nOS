import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Download,
  Mail,
  MapPin,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Star,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import { OsCheckbox } from '../components/ui/ExpressiveControls';
import { OsConfirmDialog, type OsConfirmConfig } from '../components/OsDialog';
import type { AppRuntimeProps } from '../types/os';

export interface ContactRecord {
  id: string;
  name: string;
  role?: string;
  company?: string;
  email: string;
  phone: string;
  address?: string;
  group: 'Work' | 'Personal' | 'Family' | 'Other';
  favorite: boolean;
  notes?: string;
  updatedAt: number;
}

const CONTACTS_VFS_PATH = 'home:/.nos/contacts.json';
const GROUPS: Array<'All' | 'Favorites' | ContactRecord['group']> = [
  'All',
  'Favorites',
  'Work',
  'Personal',
  'Family',
  'Other',
];

function parseVcfContacts(vcfText: string): ContactRecord[] {
  const blocks = vcfText.split(/BEGIN:VCARD/i).slice(1);
  const out: ContactRecord[] = [];
  for (const rawBlock of blocks) {
    const fnMatch = rawBlock.match(/^FN[^:]*:(.+)$/im);
    const emailMatch = rawBlock.match(/^EMAIL[^:]*:(.+)$/im);
    const telMatch = rawBlock.match(/^TEL[^:]*:(.+)$/im);
    const orgMatch = rawBlock.match(/^ORG[^:]*:(.+)$/im);
    const name = fnMatch?.[1]?.trim();
    if (!name) continue;
    out.push({
      id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      company: orgMatch?.[1]?.replace(/;/g, ' ').trim() || undefined,
      email: emailMatch?.[1]?.trim() || '',
      phone: telMatch?.[1]?.trim() || '',
      group: 'Personal',
      favorite: false,
      updatedAt: Date.now(),
    });
  }
  return out;
}

function serializeToVcf(contacts: ContactRecord[]): string {
  return contacts
    .map((c) =>
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${c.name}`,
        c.company ? `ORG:${c.company}` : '',
        c.role ? `TITLE:${c.role}` : '',
        c.email ? `EMAIL;TYPE=INTERNET:${c.email}` : '',
        c.phone ? `TEL;TYPE=CELL:${c.phone}` : '',
        c.address ? `ADR;TYPE=HOME:;;${c.address};;;;` : '',
        c.notes ? `NOTE:${c.notes.replace(/\n/g, '\\n')}` : '',
        'END:VCARD',
      ]
        .filter(Boolean)
        .join('\r\n')
    )
    .join('\r\n');
}

export const ContactsApp: React.FC<AppRuntimeProps> = ({ openApp, notify, playSound }) => {
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [groupFilter, setGroupFilter] = useState<(typeof GROUPS)[number]>('All');
  const [editing, setEditing] = useState<ContactRecord | null>(null);
  const [confirmConfig, setConfirmConfig] = useState<OsConfirmConfig | null>(null);
  const vcfInputRef = useRef<HTMLInputElement | null>(null);

  const loadContacts = useCallback(async () => {
    const res = await vfsReadJson<ContactRecord[]>(
      CONTACTS_VFS_PATH,
      [],
      (v): v is ContactRecord[] => Array.isArray(v)
    );
    if (res.error) {
      setLoadError(res.error);
      return;
    }
    setLoadError(null);
    setContacts(res.data);
    if (res.data[0]) {
      setSelectedId((prev) => prev || res.data[0].id);
    }
  }, []);

  useEffect(() => {
    void loadContacts();
  }, [loadContacts]);

  const persist = useCallback(
    async (next: ContactRecord[]) => {
      setContacts(next);
      try {
        await vfsWriteText(CONTACTS_VFS_PATH, JSON.stringify(next, null, 2));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save contacts.', 'error', 'contacts');
      }
    },
    [notify]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return contacts
      .filter((c) => {
        if (groupFilter === 'Favorites' && !c.favorite) return false;
        if (groupFilter !== 'All' && groupFilter !== 'Favorites' && c.group !== groupFilter) return false;
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.email.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.company || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
        return a.name.localeCompare(b.name);
      });
  }, [contacts, query, groupFilter]);

  const selected = contacts.find((c) => c.id === selectedId) || null;

  const startNewContact = () => {
    setEditing({
      id: `ct-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name: '',
      role: '',
      company: '',
      email: '',
      phone: '',
      address: '',
      group: 'Personal',
      favorite: false,
      notes: '',
      updatedAt: Date.now(),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const cleanName = editing.name.trim();
    if (!cleanName) {
      notify('Contact name is required.', 'warning', 'contacts');
      return;
    }
    const clean: ContactRecord = {
      ...editing,
      name: cleanName,
      email: editing.email.trim(),
      phone: editing.phone.trim(),
      role: editing.role?.trim() || undefined,
      company: editing.company?.trim() || undefined,
      address: editing.address?.trim() || undefined,
      notes: editing.notes?.trim() || undefined,
      updatedAt: Date.now(),
    };
    const exists = contacts.some((c) => c.id === clean.id);
    const next = exists ? contacts.map((c) => (c.id === clean.id ? clean : c)) : [clean, ...contacts];
    await persist(next);
    setSelectedId(clean.id);
    setEditing(null);
    playSound('sync');
    notify(`Saved ${clean.name}.`, 'success', 'contacts');
  };

  const handleDelete = (id: string) => {
    const target = contacts.find((c) => c.id === id);
    setConfirmConfig({
      title: `Delete "${target?.name || 'contact'}"?`,
      description: 'This contact will be permanently removed from your directory. This cannot be undone.',
      confirmLabel: 'Delete Contact',
      danger: true,
      onConfirm: async () => {
        const next = contacts.filter((c) => c.id !== id);
        await persist(next);
        if (selectedId === id) setSelectedId(next[0]?.id || null);
        if (editing?.id === id) setEditing(null);
        playSound('trash');
        notify(`Deleted "${target?.name || 'contact'}".`, 'info', 'contacts');
      },
    });
  };

  const handleExportVcf = () => {
    const payload = serializeToVcf(contacts);
    const blob = new Blob([payload], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nos-contacts.vcf';
    a.click();
    URL.revokeObjectURL(url);
    notify(`Exported ${contacts.length} contact(s) to .vcf.`, 'success', 'contacts');
  };

  const handleImportVcf = async (file: File) => {
    const text = await file.text();
    const imported = parseVcfContacts(text);
    if (imported.length === 0) {
      notify('No vCard entries detected in file.', 'warning', 'contacts');
      return;
    }
    await persist([...imported, ...contacts]);
    setSelectedId(imported[0].id);
    notify(`Imported ${imported.length} contact(s).`, 'success', 'contacts');
  };

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto md:overflow-hidden text-xs md:flex-row">
      <input
        ref={vcfInputRef}
        type="file"
        accept=".vcf,text/vcard"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleImportVcf(f);
          e.target.value = '';
        }}
      />

      {/* Left Directory List */}
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--nos-border)] bg-black/15 md:w-64 md:border-b-0 md:border-r">
        {loadError && (
          <div className="flex items-center justify-between gap-2 border-b border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
            <span className="flex items-center gap-1 truncate">
              <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
              <span className="truncate">{loadError}</span>
            </span>
            <button
              type="button"
              onClick={() => void loadContacts()}
              className="nos-btn shrink-0 py-0.5 px-1.5 text-[10px]"
            >
              <RotateCcw className="h-2.5 w-2.5" /> Retry
            </button>
          </div>
        )}
        <div className="flex items-center gap-1.5 border-b border-[var(--nos-border)] p-2.5">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--nos-muted)]" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search contacts…"
              className="nos-input py-1.5 pl-8 text-xs"
            />
          </div>
          <button type="button" onClick={startNewContact} className="nos-btn nos-btn-primary p-1.5" title="Add Contact">
            <Plus className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-[var(--nos-border)] px-2.5 py-1.5">
          {GROUPS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGroupFilter(g)}
              className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-semibold transition-colors ${
                groupFilter === g
                  ? 'bg-[var(--nos-primary)]/25 text-[var(--nos-text)]'
                  : 'text-[var(--nos-muted)] hover:bg-white/8'
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5 space-y-0.5 max-h-44 md:max-h-none">
          {filtered.length === 0 ? (
            <p className="px-2 py-6 text-center text-[11px] text-[var(--nos-muted)]">
              {contacts.length === 0 ? 'No contacts yet. Click + to add one.' : 'No matches found.'}
            </p>
          ) : (
            filtered.map((c) => {
              const active = c.id === selected?.id && !editing;
              const initials = c.name
                .split(/\s+/)
                .slice(0, 2)
                .map((p) => p[0]?.toUpperCase())
                .join('');
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(c.id);
                    setEditing(null);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${
                    active ? 'bg-[var(--nos-primary)]/18 text-[var(--nos-text)]' : 'hover:bg-white/8'
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--nos-primary)]/25 text-[10px] font-bold">
                    {initials || '?'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1 truncate font-medium">
                      <span className="truncate">{c.name}</span>
                      {c.favorite && <Star className="h-3 w-3 shrink-0 fill-amber-400 text-amber-400" />}
                    </div>
                    <div className="truncate text-[10px] text-[var(--nos-muted)]">
                      {c.email || c.phone || c.group}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--nos-border)] px-2.5 py-1.5 text-[10px]">
          <button type="button" onClick={() => vcfInputRef.current?.click()} className="nos-btn py-1 px-2 text-[10px]">
            <Upload className="h-3 w-3" /> Import .vcf
          </button>
          <button
            type="button"
            onClick={handleExportVcf}
            disabled={contacts.length === 0}
            className="nos-btn py-1 px-2 text-[10px]"
          >
            <Download className="h-3 w-3" /> Export .vcf
          </button>
        </div>
      </aside>

      {/* Right Detail / Editor */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4">
        {editing ? (
          <form onSubmit={handleSaveEdit} className="space-y-3 max-w-md">
            <h2 className="text-sm font-semibold">
              {contacts.some((c) => c.id === editing.id) ? 'Edit Contact' : 'New Contact'}
            </h2>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] text-[var(--nos-muted)]">Full Name *</span>
                <input
                  type="text"
                  required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--nos-muted)]">Email</span>
                <input
                  type="email"
                  value={editing.email}
                  onChange={(e) => setEditing({ ...editing, email: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--nos-muted)]">Phone</span>
                <input
                  type="tel"
                  value={editing.phone}
                  onChange={(e) => setEditing({ ...editing, phone: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--nos-muted)]">Company</span>
                <input
                  type="text"
                  value={editing.company || ''}
                  onChange={(e) => setEditing({ ...editing, company: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--nos-muted)]">Role / Title</span>
                <input
                  type="text"
                  value={editing.role || ''}
                  onChange={(e) => setEditing({ ...editing, role: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--nos-muted)]">Group</span>
                <select
                  value={editing.group}
                  onChange={(e) => setEditing({ ...editing, group: e.target.value as ContactRecord['group'] })}
                  className="nos-input text-xs"
                >
                  <option value="Work">Work</option>
                  <option value="Personal">Personal</option>
                  <option value="Family">Family</option>
                  <option value="Other">Other</option>
                </select>
              </label>
              <div className="pt-5">
                <OsCheckbox
                  checked={editing.favorite}
                  onChange={(next) => setEditing({ ...editing, favorite: next })}
                  label="Favorite"
                />
              </div>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] text-[var(--nos-muted)]">Address</span>
                <input
                  type="text"
                  value={editing.address || ''}
                  onChange={(e) => setEditing({ ...editing, address: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11px] text-[var(--nos-muted)]">Notes</span>
                <textarea
                  rows={3}
                  value={editing.notes || ''}
                  onChange={(e) => setEditing({ ...editing, notes: e.target.value })}
                  className="nos-input text-xs"
                />
              </label>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button type="submit" className="nos-btn nos-btn-primary text-xs">
                Save Contact
              </button>
              <button type="button" onClick={() => setEditing(null)} className="nos-btn text-xs">
                Cancel
              </button>
            </div>
          </form>
        ) : selected ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--nos-border)] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold">{selected.name}</h2>
                  <button
                    type="button"
                    onClick={() =>
                      void persist(
                        contacts.map((c) => (c.id === selected.id ? { ...c, favorite: !c.favorite } : c))
                      )
                    }
                    className="rounded p-1 hover:bg-white/10"
                    title="Toggle Favorite"
                  >
                    <Star
                      className={`h-4 w-4 ${selected.favorite ? 'fill-amber-400 text-amber-400' : 'text-[var(--nos-muted)]'}`}
                    />
                  </button>
                </div>
                {(selected.role || selected.company) && (
                  <p className="mt-0.5 text-xs text-[var(--nos-muted)]">
                    {[selected.role, selected.company].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {selected.email && (
                  <button
                    type="button"
                    onClick={() => openApp('gmail', { compose: { to: selected.email } })}
                    className="nos-btn nos-btn-primary py-1.5 px-2.5 text-xs"
                  >
                    <Mail className="h-3.5 w-3.5" /> Email
                  </button>
                )}
                <button type="button" onClick={() => setEditing(selected)} className="nos-btn py-1.5 px-2.5 text-xs">
                  Edit
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(selected.id)}
                  className="nos-btn nos-btn-danger min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 justify-center py-1.5 px-2.5 sm:px-2 text-xs"
                  title="Delete contact"
                  aria-label="Delete contact"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {selected.email && (
                <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
                    <Mail className="h-3 w-3" /> Email
                  </div>
                  <div className="mt-1 font-mono-tabular break-all font-medium">{selected.email}</div>
                </div>
              )}
              {selected.phone && (
                <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
                    <Phone className="h-3 w-3" /> Phone
                  </div>
                  <div className="mt-1 font-mono-tabular font-medium">{selected.phone}</div>
                </div>
              )}
              {selected.company && (
                <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
                    <Building2 className="h-3 w-3" /> Organization
                  </div>
                  <div className="mt-1 font-medium">{selected.company}</div>
                </div>
              )}
              {selected.address && (
                <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                  <div className="flex items-center gap-1.5 text-[10px] text-[var(--nos-muted)]">
                    <MapPin className="h-3 w-3" /> Address
                  </div>
                  <div className="mt-1 font-medium">{selected.address}</div>
                </div>
              )}
            </div>

            {selected.notes && (
              <div className="rounded-xl border border-[var(--nos-border)] bg-white/[0.03] p-3">
                <div className="text-[10px] text-[var(--nos-muted)]">Notes</div>
                <p className="mt-1 whitespace-pre-wrap leading-relaxed">{selected.notes}</p>
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
            <UserPlus className="h-9 w-9 text-[var(--nos-muted)] opacity-50" />
            <div>
              <div className="text-sm font-semibold">Contacts Directory</div>
              <p className="mt-0.5 text-[11px] text-[var(--nos-muted)]">
                Store people, import .vcf cards, and jump straight into Gmail Compose.
              </p>
            </div>
            <button type="button" onClick={startNewContact} className="nos-btn nos-btn-primary text-xs">
              <Plus className="h-3.5 w-3.5" /> Add First Contact
            </button>
          </div>
        )}
      </div>
      <OsConfirmDialog config={confirmConfig} onClose={() => setConfirmConfig(null)} />
    </div>
  );
};

export default ContactsApp;
