import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Lock, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import type { PublicUser } from '../types/os';
import { VectorWallpaper } from './VectorWallpaper';

interface AuthGateProps {
  needsSetup: boolean;
  allowRegistration: boolean;
  wallpaper: string;
  sessionNotice?: string | null;
  onAuthenticated: (user: PublicUser) => void;
}

function passwordScore(pw: string): number {
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
  return score;
}

export const AuthGate: React.FC<AuthGateProps> = ({
  needsSetup,
  allowRegistration,
  wallpaper,
  sessionNotice,
  onAuthenticated,
}) => {
  const [mode, setMode] = useState<'setup' | 'login' | 'register'>(needsSetup ? 'setup' : 'login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const userInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    userInputRef.current?.focus({ preventScroll: true });
  }, []);

  const score = useMemo(() => passwordScore(password), [password]);
  const strengthLabels = ['Too short', 'Fair', 'Good', 'Strong', 'Very strong'];
  const strengthColors = ['bg-red-400', 'bg-amber-400', 'bg-yellow-300', 'bg-emerald-400', 'bg-cyan-300'];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if ((mode === 'setup' || mode === 'register') && password !== confirm) {
      setError('Passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      const endpoint =
        mode === 'setup'
          ? '/api/auth/setup'
          : mode === 'register'
          ? '/api/auth/register'
          : '/api/auth/login';

      const payload =
        mode === 'login'
          ? { username, password }
          : { username, displayName: displayName || username, password };

      const data = await apiFetch<{ user: PublicUser }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      onAuthenticated(data.user);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfter) {
        setError(`${err.message} (Retry in ${err.retryAfter}s)`);
      } else {
        setError(err instanceof Error ? err.message : 'Authentication failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden p-4 bg-[#070b14]">
      <VectorWallpaper wallpaper={wallpaper} />
      <div className="nos-glass relative z-10 w-full max-w-md rounded-3xl p-7 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[var(--nos-primary)]/20 text-[var(--nos-primary)]">
            {mode === 'setup' ? <ShieldCheck className="h-6 w-6" /> : mode === 'register' ? <UserPlus className="h-6 w-6" /> : <Lock className="h-5 w-5" />}
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">
              {mode === 'setup'
                ? 'Initialize nOS 2.0'
                : mode === 'register'
                ? 'Create Account'
                : 'Sign in to nOS'}
            </h1>
            <p className="text-xs text-[var(--nos-muted)]">
              {mode === 'setup'
                ? 'Create the primary administrator account to lock this workspace.'
                : mode === 'register'
                ? 'Provision your isolated workspace and encrypted credentials.'
                : 'Salted bcrypt authentication · Persistent session store'}
            </p>
          </div>
        </div>

        {sessionNotice && (
          <div className="mb-4 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
            {sessionNotice}
          </div>
        )}

        <form onSubmit={submit} className="space-y-3.5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--nos-muted)]">Username</label>
            <input
              ref={userInputRef}
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder={mode === 'setup' ? 'admin' : 'username'}
              className="nos-input"
            />
          </div>

          {(mode === 'setup' || mode === 'register') && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--nos-muted)]">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Optional name"
                className="nos-input"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--nos-muted)]">Password</label>
            <input
              type="password"
              required
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === 'login' ? 'Enter password' : 'At least 8 characters'}
              className="nos-input"
            />
            {(mode === 'setup' || mode === 'register') && password.length > 0 && (
              <div className="mt-2">
                <div className="flex gap-1">
                  {[0, 1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className={`h-1 flex-1 rounded-full transition-colors ${
                        idx < score ? strengthColors[score] : 'bg-white/10'
                      }`}
                    />
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-[var(--nos-muted)]">
                  Strength: {strengthLabels[score]}
                </p>
              </div>
            )}
          </div>

          {(mode === 'setup' || mode === 'register') && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--nos-muted)]">Confirm Password</label>
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="Repeat password"
                className="nos-input"
              />
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-400/35 bg-red-500/15 px-3 py-2 text-xs text-red-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="nos-btn nos-btn-primary mt-2 w-full py-2.5 text-sm nos-touch-target"
          >
            {busy
              ? 'Verifying...'
              : mode === 'setup'
              ? 'Claim Admin & Launch'
              : mode === 'register'
              ? 'Create Account'
              : 'Sign In'}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {!needsSetup && allowRegistration && (
          <div className="mt-5 flex justify-center border-t border-[var(--nos-border)] pt-4">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setMode(mode === 'login' ? 'register' : 'login');
              }}
              className="text-xs font-medium text-[var(--nos-primary)] hover:underline"
            >
              {mode === 'login' ? 'Need a workspace? Create an account' : 'Already have an account? Sign in'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
