import React from 'react';
import type { AppId } from '../types/os';

interface AppIconBadgeProps {
  appId: AppId;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
  fluid?: boolean;
}

const BADGE_BG: Record<AppId, string> = {
  files: 'linear-gradient(145deg, #3b82f6 0%, #1d4ed8 100%)',
  terminal: 'linear-gradient(145deg, #10b981 0%, #047857 100%)',
  gpulab: 'linear-gradient(145deg, #8b5cf6 0%, #5b21b6 100%)',
  synth: 'linear-gradient(145deg, #f97316 0%, #c2410c 100%)',
  plugins: 'linear-gradient(145deg, #06b6d4 0%, #0e7490 100%)',
  taskmgr: 'linear-gradient(145deg, #14b8a6 0%, #0f766e 100%)',
  settings: 'linear-gradient(145deg, #64748b 0%, #334155 100%)',
  textpad: 'linear-gradient(145deg, #38bdf8 0%, #0369a1 100%)',
  calculator: 'linear-gradient(145deg, #2dd4bf 0%, #0f766e 100%)',
  draw: 'linear-gradient(145deg, #ec4899 0%, #be185d 100%)',
  preview: 'linear-gradient(145deg, #f59e0b 0%, #b45309 100%)',
  htmlviewer: 'linear-gradient(145deg, #22c55e 0%, #15803d 100%)',
  music: 'linear-gradient(145deg, #f43f5e 0%, #be123c 100%)',
  video: 'linear-gradient(145deg, #a855f7 0%, #6d28d9 100%)',
  calendar: 'linear-gradient(145deg, #ef4444 0%, #b91c1c 100%)',
  contacts: 'linear-gradient(145deg, #6366f1 0%, #4338ca 100%)',
  clock: 'linear-gradient(145deg, #0ea5e9 0%, #1d4ed8 100%)',
  maps: 'linear-gradient(145deg, #10b981 0%, #0f766e 100%)',
  appstore: 'linear-gradient(145deg, #3b82f6 0%, #4338ca 100%)',
  youtube: 'linear-gradient(145deg, #ff2b2b 0%, #b91c1c 100%)',
  gmail: 'linear-gradient(145deg, #3b82f6 0%, #0284c7 100%)',
  kernellogs: 'linear-gradient(145deg, #10b981 0%, #0f766e 100%)',
  messenger: 'linear-gradient(145deg, #3b82f6 0%, #2563eb 100%)',
  remote: 'linear-gradient(145deg, #f59e0b 0%, #d97706 100%)',
  devstudio: 'linear-gradient(145deg, #6366f1 0%, #4338ca 100%)',
  webapp: 'linear-gradient(145deg, #3b82f6 0%, #0ea5e9 100%)',
  browser: 'linear-gradient(145deg, #0ea5e9 0%, #2563eb 100%)',
  security: 'linear-gradient(145deg, #10b981 0%, #047857 100%)',
};

const SIZE_CLASSES: Record<NonNullable<AppIconBadgeProps['size']>, { box: string; radius: string; svg: string }> = {
  xs: { box: 'h-5 w-5', radius: 'rounded-[6px]', svg: 'h-3 w-3' },
  sm: { box: 'h-8 w-8', radius: 'rounded-[10px]', svg: 'h-4.5 w-4.5' },
  md: { box: 'h-10 w-10', radius: 'rounded-[12px]', svg: 'h-5 w-5' },
  lg: { box: 'h-12 w-12', radius: 'rounded-[14px]', svg: 'h-6 w-6' },
};

/**
 * Crisp minimal filled SVG glyphs inside uniform squircle badges.
 */
function renderFilledGlyph(appId: AppId, cls: string) {
  switch (appId) {
    case 'files':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M3 6.5A2.5 2.5 0 0 1 5.5 4h3.9c.7 0 1.35.3 1.8.82l1.1 1.28c.2.25.5.4.82.4H18.5A2.5 2.5 0 0 1 21 9v8.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5v-11Z" />
        </svg>
      );
    case 'terminal':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5v-13Zm3.7 4.2a1 1 0 0 0-1.4 1.4l2.3 2.3-2.3 2.3a1 1 0 1 0 1.4 1.4l3-3a1 1 0 0 0 0-1.4l-3-3Zm4.8 6.8a1 1 0 1 0 0 2h4.2a1 1 0 1 0 0-2h-4.2Z" />
        </svg>
      );
    case 'gpulab':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M8.5 3a1 1 0 0 1 1 1v1h5V4a1 1 0 1 1 2 0v1h.5A2.5 2.5 0 0 1 19.5 7.5v.5h1a1 1 0 1 1 0 2h-1v4h1a1 1 0 1 1 0 2h-1v.5A2.5 2.5 0 0 1 17 19h-.5v1a1 1 0 1 1-2 0v-1h-5v1a1 1 0 1 1-2 0v-1H7A2.5 2.5 0 0 1 4.5 16.5V16h-1a1 1 0 1 1 0-2h1v-4h-1a1 1 0 1 1 0-2h1v-.5A2.5 2.5 0 0 1 7 5h.5V4a1 1 0 0 1 1-1Zm1 6A.5.5 0 0 0 9 9.5v5a.5.5 0 0 0 .5.5h5a.5.5 0 0 0 .5-.5v-5a.5.5 0 0 0-.5-.5h-5Z" />
        </svg>
      );
    case 'synth':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <rect x="4" y="10" width="3" height="9" rx="1.5" />
          <rect x="8.8" y="5" width="3" height="14" rx="1.5" />
          <rect x="13.6" y="8" width="3" height="11" rx="1.5" />
          <rect x="18.4" y="12" width="2.6" height="7" rx="1.3" />
        </svg>
      );
    case 'plugins':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M11 3.5a2 2 0 1 1 4 0V5h2.5A2.5 2.5 0 0 1 20 7.5V10h-1.5a2 2 0 1 0 0 4H20v2.5A2.5 2.5 0 0 1 17.5 19H15v-1.5a2 2 0 1 0-4 0V19H7.5A2.5 2.5 0 0 1 5 16.5V14h1.5a2 2 0 1 0 0-4H5V7.5A2.5 2.5 0 0 1 7.5 5H11V3.5Z" />
        </svg>
      );
    case 'taskmgr':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M5 4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2H5Zm2.2 8.75h2.15l1.45-3.4a1 1 0 0 1 1.88.1l1.25 4.1 1-1.8a1 1 0 0 1 .88-.52H16.8a1 1 0 1 1 0 2h-.41l-1.56 2.8a1 1 0 0 1-1.83-.2l-1.17-3.85-.82 1.93a1 1 0 0 1-.92.61H7.2a1 1 0 1 1 0-2Z" />
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M10.2 3.1a2 2 0 0 1 3.6 0l.35.9a1 1 0 0 0 1.25.58l.9-.3a2 2 0 0 1 2.55 2.55l-.3.9a1 1 0 0 0 .58 1.25l.9.35a2 2 0 0 1 0 3.6l-.9.35a1 1 0 0 0-.58 1.25l.3.9a2 2 0 0 1-2.55 2.55l-.9-.3a1 1 0 0 0-1.25.58l-.35.9a2 2 0 0 1-3.6 0l-.35-.9a1 1 0 0 0-1.25-.58l-.9.3a2 2 0 0 1-2.55-2.55l.3-.9a1 1 0 0 0-.58-1.25l-.9-.35a2 2 0 0 1 0-3.6l.9-.35a1 1 0 0 0 .58-1.25l-.3-.9a2 2 0 0 1 2.55-2.55l.9.3a1 1 0 0 0 1.25-.58l.35-.9ZM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z" />
        </svg>
      );
    case 'textpad':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M6.5 3A2.5 2.5 0 0 0 4 5.5v13A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V9.2a2.5 2.5 0 0 0-.73-1.77l-3.7-3.7A2.5 2.5 0 0 0 13.8 3H6.5Zm2.5 7.5a1 1 0 0 1 1-1h4a1 1 0 1 1 0 2h-4a1 1 0 0 1-1-1Zm0 4a1 1 0 0 1 1-1h5a1 1 0 1 1 0 2h-5a1 1 0 0 1-1-1Z" />
        </svg>
      );
    case 'calculator':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M6.5 3A2.5 2.5 0 0 0 4 5.5v13A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-13A2.5 2.5 0 0 0 17.5 3h-11ZM8 6.5h8a1 1 0 0 1 1 1V9a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V7.5a1 1 0 0 1 1-1ZM8.5 12.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm-7 3.5a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Zm3.5 0a1 1 0 1 1 0 2 1 1 0 0 1 0-2Z" />
        </svg>
      );
    case 'draw':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 3C7.03 3 3 6.8 3 11.5c0 2.6 1.5 4.3 3.7 4.3h1.4a1.5 1.5 0 0 1 1.4 2c-.25.7-.2 1.4.2 1.9.4.5 1.1.8 2.3.8 4.97 0 9-3.8 9-8.5C21 6.8 16.97 3 12 3Zm-4 8a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Zm3-2.6a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Zm4.2.4a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Zm2 3.8a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8Z" />
        </svg>
      );
    case 'preview':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M5.5 4A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 18.5 4h-13ZM9 8a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm10 9.5a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.4-.8l3.2-4.2a1 1 0 0 1 1.55-.05l2.25 2.65 2.75-3.45a1 1 0 0 1 1.6.05l2.45 3.8c.07.12.1.25.1.5Z" />
        </svg>
      );
    case 'htmlviewer':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M13.6 4.2a1 1 0 0 1 .76 1.2l-3.1 13.4a1 1 0 1 1-1.95-.45l3.1-13.4a1 1 0 0 1 1.19-.75ZM8.4 7.7a1 1 0 0 1 0 1.4L5.5 12l2.9 2.9a1 1 0 0 1-1.4 1.4l-3.6-3.6a1 1 0 0 1 0-1.4L7 7.7a1 1 0 0 1 1.4 0Zm7.2 0a1 1 0 0 1 1.4 0l3.6 3.6a1 1 0 0 1 0 1.4L17 16.3a1 1 0 1 1-1.4-1.4l2.9-2.9-2.9-2.9a1 1 0 0 1 0-1.4Z" />
        </svg>
      );
    case 'music':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M18.2 4.1a1 1 0 0 1 .8.98V16a3.5 3.5 0 1 1-2-3.16V8.65l-7 1.6V17.5a3.5 3.5 0 1 1-2-3.16V7.7a2 2 0 0 1 1.55-1.95l8.1-1.85a1 1 0 0 1 .55.2Z" />
        </svg>
      );
    case 'video':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M5.5 4A2.5 2.5 0 0 0 3 6.5v11A2.5 2.5 0 0 0 5.5 20h13a2.5 2.5 0 0 0 2.5-2.5v-11A2.5 2.5 0 0 0 18.5 4h-13Zm5.1 4.65 5.45 3.1a.85.85 0 0 1 0 1.48l-5.45 3.1A.85.85 0 0 1 9.35 15.6V9.4a.85.85 0 0 1 1.25-.75Z" />
        </svg>
      );
    case 'calendar':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M7 3a1 1 0 0 1 1 1v1h8V4a1 1 0 1 1 2 0v1h.5A2.5 2.5 0 0 1 21 7.5v11A2.5 2.5 0 0 1 18.5 21h-13A2.5 2.5 0 0 1 3 18.5v-11A2.5 2.5 0 0 1 5.5 5H6V4a1 1 0 0 1 1-1Zm-2 7v8.5a.5.5 0 0 0 .5.5h13a.5.5 0 0 0 .5-.5V10H5Zm3.5 2.5h3v3h-3v-3Z" />
        </svg>
      );
    case 'contacts':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 10c4.42 0 7.5 2.24 7.5 4.75A1.25 1.25 0 0 1 18.25 20H5.75a1.25 1.25 0 0 1-1.25-1.25C4.5 16.24 7.58 14 12 14Z" />
        </svg>
      );
    case 'clock':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm1 4.5a1 1 0 1 0-2 0v5.1c0 .3.13.58.35.77l3.2 2.7a1 1 0 1 0 1.3-1.52L13 11.63V7Z" />
        </svg>
      );
    case 'maps':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 2.5a7 7 0 0 0-7 7c0 4.95 5.66 10.67 6.32 11.31a.97.97 0 0 0 1.36 0C13.34 20.17 19 14.45 19 9.5a7 7 0 0 0-7-7Zm0 9.6a2.6 2.6 0 1 1 0-5.2 2.6 2.6 0 0 1 0 5.2Z" />
        </svg>
      );
    case 'appstore':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M8.5 6.5a3.5 3.5 0 0 1 7 0V8h2.2A2.3 2.3 0 0 1 20 10.3v7.4A2.3 2.3 0 0 1 17.7 20H6.3A2.3 2.3 0 0 1 4 17.7v-7.4A2.3 2.3 0 0 1 6.3 8h2.2V6.5Zm2 1.5h3V6.5a1.5 1.5 0 0 0-3 0V8Zm2.45 3.45 2.4 4.15a1 1 0 1 1-1.74 1L12 13.75l-1.61 2.85a1 1 0 1 1-1.74-1l2.4-4.15a1.1 1.1 0 0 1 1.9 0Z" />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M21.4 7.6a2.7 2.7 0 0 0-1.9-1.9C17.8 5.2 12 5.2 12 5.2s-5.8 0-7.5.5a2.7 2.7 0 0 0-1.9 1.9C2.1 9.3 2.1 12 2.1 12s0 2.7.5 4.4a2.7 2.7 0 0 0 1.9 1.9c1.7.5 7.5.5 7.5.5s5.8 0 7.5-.5a2.7 2.7 0 0 0 1.9-1.9c.5-1.7.5-4.4.5-4.4s0-2.7-.5-4.4ZM10 15V9l5.2 3L10 15Z" />
        </svg>
      );
    case 'gmail':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M4.5 5A2.5 2.5 0 0 0 2 7.5v9A2.5 2.5 0 0 0 4.5 19h15a2.5 2.5 0 0 0 2.5-2.5v-9A2.5 2.5 0 0 0 19.5 5h-15Zm1.1 2h12.8l-6.4 4.8L5.6 7ZM4 8.3l7.4 5.55a1 1 0 0 0 1.2 0L20 8.3v8.2a.5.5 0 0 1-.5.5h-15a.5.5 0 0 1-.5-.5V8.3Z" />
        </svg>
      );
    case 'kernellogs':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M6 3.5A2.5 2.5 0 0 0 3.5 6v12A2.5 2.5 0 0 0 6 20.5h12a2.5 2.5 0 0 0 2.5-2.5V6A2.5 2.5 0 0 0 18 3.5H6Zm2 4.25h8a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Zm0 4h8a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Zm0 4h5a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Z" />
        </svg>
      );
    case 'messenger':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 3C6.75 3 2.5 6.8 2.5 11.5c0 2.55 1.28 4.84 3.3 6.4V21l3.08-1.7c1 .28 2.04.42 3.12.42 5.25 0 9.5-3.8 9.5-8.5S17.25 3 12 3Zm-4 7.5h8a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Zm0 3.5h5a1 1 0 1 1 0 2H8a1 1 0 1 1 0-2Z" />
        </svg>
      );
    case 'remote':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H13v2h2.5a1 1 0 1 1 0 2h-7a1 1 0 1 1 0-2H11v-2H6.5A2.5 2.5 0 0 1 4 13.5v-8Zm6.25 2.25a.75.75 0 0 0-1.22.58v4.34a.75.75 0 0 0 1.22.58l3.15-2.17a.75.75 0 0 0 0-1.16l-3.15-2.17Z" />
        </svg>
      );
    case 'devstudio':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M8.7 16.3a1 1 0 0 1-1.4 0l-4-4a1 1 0 0 1 0-1.4l4-4a1 1 0 1 1 1.4 1.4L5.42 11.6l3.3 3.3a1 1 0 0 1 0 1.4Zm6.6 0a1 1 0 0 0 1.4 0l4-4a1 1 0 0 0 0-1.4l-4-4a1 1 0 1 0-1.4 1.4l3.3 3.3-3.3 3.3a1 1 0 0 0 0 1.4Zm-4.9 2.4a1 1 0 0 0 1.25-.67l2.5-8.5a1 1 0 0 0-1.92-.56l-2.5 8.5a1 1 0 0 0 .67 1.23Z" />
        </svg>
      );
    case 'webapp':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm6.9 8.5h-3.1a14 14 0 0 0-1.1-4.8 7.5 7.5 0 0 1 4.2 4.8ZM12 4.5c.9 1.1 1.8 3.5 2 6.5h-4c.2-3 1.1-5.4 2-6.5ZM9.3 6.2A14 14 0 0 0 8.2 11H5.1a7.5 7.5 0 0 1 4.2-4.8ZM5.1 13h3.1c.2 1.8.6 3.5 1.1 4.8A7.5 7.5 0 0 1 5.1 13Zm6.9 6.5c-.9-1.1-1.8-3.5-2-6.5h4c-.2 3-1.1 5.4-2 6.5Zm2.7-1.7a14 14 0 0 0 1.1-4.8h3.1a7.5 7.5 0 0 1-4.2 4.8Z" />
        </svg>
      );
    case 'browser':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm3.6 5.9-2.2 5.4a1 1 0 0 1-.54.54l-5.4 2.2a.45.45 0 0 1-.58-.58l2.2-5.4a1 1 0 0 1 .54-.54l5.4-2.2a.45.45 0 0 1 .58.58ZM12 10.9a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2Z" />
        </svg>
      );
    case 'security':
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={cls}>
          <path d="M12 2.5a1 1 0 0 1 .41.09l6.75 3a1 1 0 0 1 .59.91v5.1c0 4.65-3.05 8.58-7.43 9.85a1.1 1.1 0 0 1-.64 0C7.3 20.18 4.25 16.25 4.25 11.6V6.5a1 1 0 0 1 .59-.91l6.75-3A1 1 0 0 1 12 2.5Zm3.53 7.22a.85.85 0 0 0-1.2-1.2l-3.28 3.28-1.38-1.38a.85.85 0 1 0-1.2 1.2l1.98 1.98a.85.85 0 0 0 1.2 0l3.88-3.88Z" />
        </svg>
      );
  }
}

export const AppIconBadge: React.FC<AppIconBadgeProps> = ({ appId, size = 'md', className = '', fluid = false }) => {
  const dim = SIZE_CLASSES[size];
  const boxCls = fluid ? 'h-[80%] w-[80%] rounded-[28%]' : `${dim.box} ${dim.radius}`;
  const svgCls = fluid ? 'h-[56%] w-[56%]' : dim.svg;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center text-white shadow-sm ${boxCls} ${className}`}
      style={{ background: BADGE_BG[appId] }}
      aria-hidden="true"
    >
      {renderFilledGlyph(appId, svgCls)}
    </span>
  );
};

export default AppIconBadge;
