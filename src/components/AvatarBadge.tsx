import React from 'react';
import type { AvatarPresetId, UserAvatar } from '../types/os';

interface AvatarBadgeProps {
  displayName: string;
  avatar?: UserAvatar;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP = {
  xs: 'h-5 w-5 text-[9px]',
  sm: 'h-7 w-7 text-[11px]',
  md: 'h-10 w-10 text-sm',
  lg: 'h-14 w-14 text-lg',
};

export const AVATAR_GRADIENTS: Array<{ id: string; label: string; bg: string }> = [
  { id: 'cobalt', label: 'Cobalt', bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)' },
  { id: 'emerald', label: 'Emerald', bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)' },
  { id: 'violet', label: 'Violet', bg: 'linear-gradient(135deg, #8b5cf6 0%, #5b21b6 100%)' },
  { id: 'sunset', label: 'Amber', bg: 'linear-gradient(135deg, #f97316 0%, #be123c 100%)' },
  { id: 'teal', label: 'Marine', bg: 'linear-gradient(135deg, #06b6d4 0%, #0f766e 100%)' },
  { id: 'slate', label: 'Graphite', bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)' },
];

export const AVATAR_PRESETS: Array<{ id: AvatarPresetId; label: string; bg: string }> = [
  { id: 'orbit', label: 'Orbit', bg: 'linear-gradient(135deg, #2563eb 0%, #0f172a 100%)' },
  { id: 'prism', label: 'Prism', bg: 'linear-gradient(135deg, #7c3aed 0%, #2563eb 100%)' },
  { id: 'aurora', label: 'Aurora', bg: 'linear-gradient(135deg, #059669 0%, #0284c7 100%)' },
  { id: 'lotus', label: 'Lotus', bg: 'linear-gradient(135deg, #e11d48 0%, #9333ea 100%)' },
  { id: 'bot', label: 'Kernel', bg: 'linear-gradient(135deg, #0ea5e9 0%, #1e293b 100%)' },
  { id: 'wave', label: 'Wave', bg: 'linear-gradient(135deg, #ea580c 0%, #7c2d12 100%)' },
];

function renderPresetSvg(id: string) {
  switch (id) {
    case 'prism':
      return (
        <svg viewBox="0 0 24 24" className="h-[64%] w-[64%] text-white" fill="none" stroke="currentColor" strokeWidth="1.9">
          <polygon points="12 3 21 19 3 19" fill="currentColor" fillOpacity="0.22" strokeLinejoin="round" />
          <line x1="12" y1="3" x2="12" y2="19" />
        </svg>
      );
    case 'aurora':
      return (
        <svg viewBox="0 0 24 24" className="h-[64%] w-[64%] text-white" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 16c3-6 5-8 8-4s5 2 8-4" strokeLinecap="round" />
          <path d="M4 11c2.5-4 4.5-5 7-2.5" strokeLinecap="round" opacity="0.6" />
        </svg>
      );
    case 'lotus':
      return (
        <svg viewBox="0 0 24 24" className="h-[64%] w-[64%] text-white" fill="currentColor">
          <path d="M12 4c2.4 3 3.2 5.7 2.2 8.2-.6 1.5-1.5 2.4-2.2 2.8-.7-.4-1.6-1.3-2.2-2.8C8.8 9.7 9.6 7 12 4Zm-6 5c2.2.8 3.6 2.3 4.2 4.4.4 1.3.2 2.4 0 3.1-1.6-.2-3-.9-4-2.2C5.2 12.9 5.1 11 6 9Zm12 0c.9 2 .8 3.9-.2 5.3-1 1.3-2.4 2-4 2.2-.2-.7-.4-1.8 0-3.1.6-2.1 2-3.6 4.2-4.4Z" />
        </svg>
      );
    case 'bot':
      return (
        <svg viewBox="0 0 24 24" className="h-[62%] w-[62%] text-white" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="5" y="7" width="14" height="11" rx="4" fill="currentColor" fillOpacity="0.18" />
          <circle cx="9.5" cy="12.5" r="1.2" fill="currentColor" />
          <circle cx="14.5" cy="12.5" r="1.2" fill="currentColor" />
          <path d="M12 4v3" strokeLinecap="round" />
        </svg>
      );
    case 'wave':
      return (
        <svg viewBox="0 0 24 24" className="h-[62%] w-[62%] text-white" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="7" opacity="0.35" />
          <path d="M5 13c2-3 4 3 6 0s4-3 8 0" strokeLinecap="round" />
        </svg>
      );
    case 'orbit':
    default:
      return (
        <svg viewBox="0 0 24 24" className="h-[64%] w-[64%] text-white" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="3" fill="currentColor" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(-24 12 12)" />
          <ellipse cx="12" cy="12" rx="9" ry="3.8" transform="rotate(34 12 12)" opacity="0.6" />
        </svg>
      );
  }
}

export const AvatarBadge: React.FC<AvatarBadgeProps> = ({
  displayName,
  avatar,
  size = 'sm',
  className = '',
}) => {
  const sizeCls = SIZE_MAP[size];
  const safeName = (displayName || 'U').trim();
  const initials = safeName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('');

  if (avatar?.kind === 'custom' && avatar.value) {
    return (
      <img
        src={avatar.value}
        alt={displayName}
        className={`inline-block shrink-0 rounded-full object-cover ring-1 ring-white/25 ${sizeCls} ${className}`}
      />
    );
  }

  if (avatar?.kind === 'preset') {
    const preset = AVATAR_PRESETS.find((p) => p.id === avatar.value) || AVATAR_PRESETS[0];
    return (
      <span
        className={`inline-flex shrink-0 items-center justify-center rounded-full text-white ring-1 ring-white/20 ${sizeCls} ${className}`}
        style={{ background: preset.bg }}
        aria-hidden="true"
      >
        {renderPresetSvg(preset.id)}
      </span>
    );
  }

  const grad = AVATAR_GRADIENTS.find((g) => g.id === avatar?.value) || AVATAR_GRADIENTS[0];
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white ring-1 ring-white/20 ${sizeCls} ${className}`}
      style={{ background: grad.bg }}
      aria-hidden="true"
    >
      {initials || 'U'}
    </span>
  );
};

export default AvatarBadge;
