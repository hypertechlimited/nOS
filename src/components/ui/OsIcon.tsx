import React from 'react';
import type { LucideIcon, LucideProps } from 'lucide-react';

/**
 * Uniform nOS iconography contract:
 * - Single stroke weight (`1.75px`) across shell chrome and app toolbars.
 * - Snapped optical sizes: `sm` = 14px (inline), `md` = 18px (chrome/toolbar), `lg` = 22px (touch/drawer).
 */
export const NOS_ICON_STROKE_WIDTH = 1.75;

export const NOS_ICON_SIZES = {
  sm: 14,
  md: 18,
  lg: 22,
} as const;

export type OsIconSize = keyof typeof NOS_ICON_SIZES;

export interface OsIconProps extends Omit<LucideProps, 'size' | 'strokeWidth'> {
  icon: LucideIcon;
  size?: OsIconSize;
  strokeWidth?: number;
}

export const OsIcon: React.FC<OsIconProps> = ({
  icon: Icon,
  size = 'md',
  strokeWidth = NOS_ICON_STROKE_WIDTH,
  className = '',
  'aria-hidden': ariaHidden = true,
  ...rest
}) => (
  <Icon
    size={NOS_ICON_SIZES[size]}
    strokeWidth={strokeWidth}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden={ariaHidden}
    className={`shrink-0 ${className}`.trim()}
    {...rest}
  />
);

export default OsIcon;
