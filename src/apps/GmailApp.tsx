import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  Inbox,
  Mail,
  Plus,
  RotateCcw,
  Search,
  Send,
  Star,
  Trash2,
  Users,
} from 'lucide-react';
import { vfsReadJson, vfsWriteText } from '../lib/vfs';
import type { AppRuntimeProps } from '../types/os';
import type { ContactRecord } from './ContactsApp';

interface MailDraft {
  id: string;
  to: string;
  subject: string;
  body: string;
  updatedAt: number;
}

const DRAFTS_VFS_PATH = 'home:/.nos/mail-drafts.json';
const CONTACTS_VFS_PATH = 'home:/.nos/contacts.json';

function buildGmailComposeUrl(to: string, subject: string, body: string): string {
  const params = new URLSearchParams();
  params.set('view', 'cm');
  params.set('fs', '1');
  if (to.trim()) params.set('to', to.trim());
  if (subject.trim()) params.set('su', subject.trim());
  if (body.trim()) params.set('body', body);
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export const GmailApp: React.FC<AppRuntimeProps> = ({ args, openApp, notify, playSound }) => {
  const [drafts, setDrafts] = useState<MailDraft[]>([]);
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [to, setTo] = useState(args?.compose?.to || '');
  const [subject, setSubject] = useState(args?.compose?.subject || '');
  const [body, setBody] = useState(args?.compose?.body || '');
  const [gmailQuery, setGmailQuery] = useState('');

  useEffect(() => {
    if (args?.compose) {
      setActiveDraftId(null);
      if (args.compose.to !== undefined) setTo(args.compose.to);
      if (args.compose.subject !== undefined) setSubject(args.compose.subject);
      if (args.compose.body !== undefined) setBody(args.compose.body);
    }
  }, [args?.compose]);

  const loadMailData = useCallback(async () => {
    const [draftRes, contactsRes] = await Promise.all([
      vfsReadJson<MailDraft[]>(DRAFTS_VFS_PATH, [], (v): v is MailDraft[] => Array.isArray(v)),
      vfsReadJson<ContactRecord[]>(CONTACTS_VFS_PATH, [], (v): v is ContactRecord[] => Array.isArray(v)),
    ]);
    const errors = [draftRes.error, contactsRes.error].filter(Boolean);
    setLoadError(errors.length > 0 ? errors.join(' | ') : null);
    if (!draftRes.error) setDrafts(draftRes.data);
    if (!contactsRes.error) setContacts(contactsRes.data);
  }, []);

  useEffect(() => {
    void loadMailData();
  }, [loadMailData]);

  const persistDrafts = useCallback(
    async (next: MailDraft[]) => {
      setDrafts(next);
      try {
        await vfsWriteText(DRAFTS_VFS_PATH, JSON.stringify(next, null, 2));
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Failed to save draft.', 'error', 'gmail');
      }
    },
    [notify]
  );

  const handleSaveDraft = async () => {
    if (!to.trim() && !subject.trim() && !body.trim()) {
      notify('Write a recipient, subject, or message before saving a draft.', 'warning', 'gmail');
      return;
    }
    const now = Date.now();
    const id = activeDraftId || `draft-${now}`;
    const item: MailDraft = {
      id,
      to: to.trim(),
      subject: subject.trim() || '(No subject)',
      body,
      updatedAt: now,
    };
    const exists = drafts.some((d) => d.id === id);
    const next = exists ? drafts.map((d) => (d.id === id ? item : d)) : [item, ...drafts];
    await persistDrafts(next);
    setActiveDraftId(id);
    playSound('sync');
    notify('Saved draft to VFS.', 'success', 'gmail');
  };

  const contactSuggestions = useMemo(() => {
    const q = to.trim().toLowerCase();
    return contacts
      .filter((c) => Boolean(c.email))
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q))
      .slice(0, 5);
  }, [contacts, to]);

  const composeHref = buildGmailComposeUrl(to, subject, body);
  const searchHref = `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(gmailQuery.trim() || 'is:unread')}`;

  return (
    <div className="flex h-full w-full flex-col overflow-y-auto md:overflow-hidden text-xs md:flex-row">
      {/* Left Rail: Gmail Web Views + Local Drafts */}
      <aside className="flex w-full shrink-0 flex-col border-b border-[var(--nos-border)] bg-black/15 p-3 md:w-60 md:border-b-0 md:border-r space-y-4">
        {loadError && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[10px] text-amber-200">
            <span className="flex items-center gap-1 truncate">
              <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
              <span className="truncate">{loadError}</span>
            </span>
            <button type="button" onClick={() => void loadMailData()} className="nos-btn shrink-0 py-0.5 px-1.5 text-[10px]">
              <RotateCcw className="h-2.5 w-2.5" />
            </button>
          </div>
        )}
        <div className="space-y-1">
          <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
            Gmail Web Views
          </div>
          {[
            { label: 'Inbox', href: 'https://mail.google.com/mail/u/0/#inbox', icon: Inbox },
            { label: 'Starred', href: 'https://mail.google.com/mail/u/0/#starred', icon: Star },
            { label: 'Sent', href: 'https://mail.google.com/mail/u/0/#sent', icon: Send },
            { label: 'Gmail Drafts', href: 'https://mail.google.com/mail/u/0/#drafts', icon: FileText },
          ].map((link) => {
            const Icon = link.icon;
            return (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-xl border border-transparent px-2.5 py-2 hover:border-[var(--nos-border)] hover:bg-white/8"
              >
                <span className="flex items-center gap-2 font-medium">
                  <Icon className="h-3.5 w-3.5 text-[var(--nos-primary)]" />
                  {link.label}
                </span>
                <ExternalLink className="h-3 w-3 text-[var(--nos-muted)]" />
              </a>
            );
          })}
        </div>

        <div className="flex min-h-0 flex-1 flex-col border-t border-[var(--nos-border)] pt-3">
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--nos-muted)]">
              Local Drafts ({drafts.length})
            </span>
            <button
              type="button"
              onClick={() => {
                setActiveDraftId(null);
                setTo('');
                setSubject('');
                setBody('');
              }}
              className="rounded p-0.5 hover:bg-white/10"
              title="New blank draft"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto max-h-32 md:max-h-none">
            {drafts.length === 0 ? (
              <p className="px-1 py-2 text-[11px] text-[var(--nos-muted)]">No saved drafts yet.</p>
            ) : (
              drafts.map((d) => (
                <div
                  key={d.id}
                  onClick={() => {
                    setActiveDraftId(d.id);
                    setTo(d.to);
                    setSubject(d.subject);
                    setBody(d.body);
                  }}
                  className={`group flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 ${
                    activeDraftId === d.id
                      ? 'border-[var(--nos-primary)] bg-[var(--nos-primary)]/15'
                      : 'border-[var(--nos-border)] bg-white/[0.02] hover:bg-white/8'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium">{d.subject}</div>
                    <div className="truncate text-[10px] text-[var(--nos-muted)]">{d.to || 'No recipient'}</div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void persistDrafts(drafts.filter((x) => x.id !== d.id));
                      if (activeDraftId === d.id) setActiveDraftId(null);
                    }}
                    className="opacity-0 group-hover:opacity-100 text-[var(--nos-muted)] hover:text-red-300"
                    aria-label="Delete draft"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </aside>

      {/* Main Composer + Quick Search */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto overscroll-contain p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--nos-border)] bg-white/[0.03] px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] text-[var(--nos-muted)]">
            <Mail className="h-4 w-4 text-[var(--nos-primary)]" />
            <span>Draft privately in VFS, then open pre-filled in Gmail Web (frames blocked by Google X-Frame-Options).</span>
          </div>
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={gmailQuery}
              onChange={(e) => setGmailQuery(e.target.value)}
              placeholder="Search Gmail query…"
              className="nos-input w-40 py-1 text-[11px]"
            />
            <a href={searchHref} target="_blank" rel="noopener noreferrer" className="nos-btn py-1 px-2 text-[11px]">
              <Search className="h-3 w-3" /> Go
            </a>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Compose Message</h2>
            <button
              type="button"
              onClick={() => openApp('contacts')}
              className="nos-btn py-1 px-2 text-[11px]"
            >
              <Users className="h-3 w-3" /> Open Contacts
            </button>
          </div>

          <input
            type="text"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder="To: recipient@example.com"
            className="nos-input text-xs"
          />

          {contactSuggestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10px] text-[var(--nos-muted)]">Contacts:</span>
              {contactSuggestions.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setTo(c.email)}
                  className="rounded-lg border border-[var(--nos-border)] bg-white/[0.04] px-2 py-0.5 text-[10px] hover:bg-white/10"
                >
                  {c.name} ({c.email})
                </button>
              ))}
            </div>
          )}

          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Subject"
            className="nos-input text-xs"
          />

          <textarea
            rows={8}
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder="Write your email body…"
            className="nos-input resize-y text-xs leading-relaxed"
          />

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button type="button" onClick={() => void handleSaveDraft()} className="nos-btn text-xs">
              Save Local Draft
            </button>
            <a
              href={composeHref}
              target="_blank"
              rel="noopener noreferrer"
              className="nos-btn nos-btn-primary text-xs"
            >
              <Send className="h-3.5 w-3.5" /> Open in Gmail Compose
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};

export default GmailApp;
