import React from 'react';
import type { ThemeId } from '../types/os';

interface VectorWallpaperProps {
  wallpaper: string;
  theme?: ThemeId;
  className?: string;
}

/**
 * Renders the default abstract orbital rings & perspective grid
 * nOS vector art wallpaper (theme-reactive via CSS variables), or a photo backdrop.
 */
export const VectorWallpaper: React.FC<VectorWallpaperProps> = ({ wallpaper, theme = 'liquid', className = '' }) => {
  if (wallpaper !== 'vector:orbital') {
    return (
      <div
        className={`pointer-events-none absolute inset-0 z-0 ${className}`}
        style={{
          backgroundImage: `linear-gradient(180deg, rgba(6,10,18,0.22), rgba(6,10,18,0.44)), url(${wallpaper})`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
        }}
      />
    );
  }

  const isLight = theme === 'paper';

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-0 overflow-hidden ${className}`}
      style={{
        background: isLight
          ? 'radial-gradient(ellipse 85% 65% at 50% 38%, rgba(var(--nos-glow-rgb), 0.12), transparent 68%), linear-gradient(180deg, #f3f6fb 0%, #e4ebf5 58%, #dbe4f0 100%)'
          : 'radial-gradient(ellipse 85% 65% at 50% 38%, rgba(var(--nos-glow-rgb), 0.16), transparent 68%), radial-gradient(circle at 82% 18%, rgba(127, 140, 255, 0.11), transparent 46%), linear-gradient(180deg, #060a14 0%, #091020 56%, #050811 100%)',
      }}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 1920 1080"
        preserveAspectRatio="xMidYMid slice"
        className="h-full w-full"
      >
        <defs>
          <linearGradient id="nos-orb-a" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity={isLight ? '0.45' : '0.62'} />
            <stop offset="50%" stopColor={isLight ? '#4f46e5' : '#94a3ff'} stopOpacity="0.22" />
            <stop offset="100%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0.04" />
          </linearGradient>
          <linearGradient id="nos-orb-b" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor={isLight ? '#2563eb' : '#c4b5fd'} stopOpacity="0.38" />
            <stop offset="55%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.02" />
          </linearGradient>
          <radialGradient id="nos-core-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity={isLight ? '0.18' : '0.32'} />
            <stop offset="45%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0.07" />
            <stop offset="100%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="nos-grid-fade" x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0" />
            <stop offset="35%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity={isLight ? '0.16' : '0.18'} />
            <stop offset="100%" stopColor="rgb(var(--nos-glow-rgb))" stopOpacity="0.04" />
          </linearGradient>
          <pattern id="nos-fine-grid" width="80" height="80" patternUnits="userSpaceOnUse">
            <path
              d="M 80 0 L 0 0 0 80"
              fill="none"
              stroke={isLight ? 'rgba(15,23,42,0.04)' : 'rgba(255,255,255,0.032)'}
              strokeWidth="1"
            />
          </pattern>
        </defs>

        <rect width="1920" height="1080" fill="url(#nos-fine-grid)" />

        <g stroke="url(#nos-grid-fade)" strokeWidth="1">
          <line x1="0" y1="670" x2="1920" y2="670" strokeOpacity="0.28" />
          {[700, 738, 786, 848, 926, 1024].map((y) => (
            <line key={y} x1="0" y1={y} x2="1920" y2={y} />
          ))}
          {[-1100, -760, -480, -240, 0, 240, 480, 760, 1100].map((offset) => (
            <line key={offset} x1={960 + offset * 0.16} y1={670} x2={960 + offset * 1.45} y2={1080} />
          ))}
        </g>

        <circle cx="960" cy="460" r="340" fill="url(#nos-core-glow)" />

        <g fill="none" transform="translate(960 460)">
          <ellipse rx="610" ry="205" transform="rotate(-14)" stroke="url(#nos-orb-a)" strokeWidth="1.5" />
          <ellipse rx="510" ry="175" transform="rotate(18)" stroke="url(#nos-orb-b)" strokeWidth="1.2" strokeDasharray="10 14" />
          <ellipse rx="420" ry="420" stroke={isLight ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.06)'} strokeWidth="1" />
          <ellipse rx="320" ry="118" transform="rotate(-8)" stroke="url(#nos-orb-a)" strokeWidth="1.6" />
          <ellipse rx="235" ry="235" stroke="rgba(var(--nos-glow-rgb), 0.18)" strokeWidth="1" strokeDasharray="4 10" />
          <circle r="132" stroke={isLight ? 'rgba(15,23,42,0.12)' : 'rgba(255,255,255,0.12)'} strokeWidth="1" />

          <circle cx="485" cy="-120" r="5" fill="rgb(var(--nos-glow-rgb))" fillOpacity="0.9" />
          <circle cx="-410" cy="142" r="4" fill={isLight ? '#4f46e5' : '#c4b5fd'} fillOpacity="0.85" />
          <circle cx="238" cy="106" r="3.5" fill={isLight ? '#334155' : '#e2e8f0'} fillOpacity="0.8" />
          <circle cx="-215" cy="-98" r="3" fill="rgb(var(--nos-glow-rgb))" fillOpacity="0.7" />

          <g transform="translate(0 0)">
            <rect
              x="-52"
              y="-52"
              width="104"
              height="104"
              rx="28"
              fill={isLight ? 'rgba(255, 255, 255, 0.72)' : 'rgba(10, 16, 30, 0.56)'}
              stroke={isLight ? 'rgba(15, 23, 42, 0.16)' : 'rgba(255, 255, 255, 0.2)'}
              strokeWidth="1.5"
            />
            <path
              d="M -22 22 L -22 -22 L 22 22 L 22 -22"
              fill="none"
              stroke={isLight ? '#0f172a' : '#eef3fb'}
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="22" cy="-22" r="4" fill="rgb(var(--nos-glow-rgb))" />
          </g>
        </g>

        <g stroke={isLight ? 'rgba(15,23,42,0.15)' : 'rgba(255,255,255,0.14)'} strokeWidth="1.2" fill="none">
          <path d="M 56 96 L 56 76 L 76 76" />
          <path d="M 1864 96 L 1864 76 L 1844 76" />
          <path d="M 56 984 L 56 1004 L 76 1004" />
          <path d="M 1864 984 L 1864 1004 L 1844 1004" />
        </g>
      </svg>
    </div>
  );
};

export default VectorWallpaper;
