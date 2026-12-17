import React from 'react';
import type { OfficerProfileSettings } from '../types/allocation';

export interface OfficialDualLogoHeaderProps {
  officer?: Partial<OfficerProfileSettings> | null;
  mode?: 'register' | 'report';
  customSizePx?: number;
  className?: string;
  gapPx?: number;
  children: React.ReactNode;
}

export function shouldShowDualLogos(
  officer?: Partial<OfficerProfileSettings> | null,
  mode: 'register' | 'report' = 'report'
): boolean {
  if (!officer) return false;
  if (mode === 'register') {
    return officer.showLogosInRegisters !== false;
  }
  return officer.showLogosInReports !== false;
}

export const OfficialDualLogoHeader: React.FC<OfficialDualLogoHeaderProps> = ({
  officer,
  mode = 'report',
  customSizePx,
  className = '',
  gapPx = 12,
  children,
}) => {
  const allowed = shouldShowDualLogos(officer, mode);
  const leftUrl = allowed ? (officer?.leftLogoUrl || '').trim() : '';
  const rightUrl = allowed ? (officer?.rightLogoUrl || '').trim() : '';

  if (!leftUrl && !rightUrl) {
    return <div className={className}>{children}</div>;
  }

  const minLogoPx = customSizePx !== undefined ? 18 : 28;
  const sizePx = Math.max(
    minLogoPx,
    Math.min(110, Number(customSizePx ?? officer?.logoSizePx ?? 54) || 54)
  );

  return (
    <div
      className={`flex items-center justify-between w-full ${className}`}
      style={{ gap: `${gapPx}px` }}
    >
      <div
        className="shrink-0 flex items-center justify-start"
        style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
      >
        {leftUrl ? (
          <img
            src={leftUrl}
            alt="বাম লোগো"
            crossOrigin="anonymous"
            style={{
              maxWidth: `${sizePx}px`,
              maxHeight: `${sizePx}px`,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }}
          />
        ) : null}
      </div>

      <div className="flex-1 min-w-0">{children}</div>

      <div
        className="shrink-0 flex items-center justify-end"
        style={{ width: `${sizePx}px`, height: `${sizePx}px` }}
      >
        {rightUrl ? (
          <img
            src={rightUrl}
            alt="ডান লোগো"
            crossOrigin="anonymous"
            style={{
              maxWidth: `${sizePx}px`,
              maxHeight: `${sizePx}px`,
              width: '100%',
              height: '100%',
              objectFit: 'contain',
            }}
          />
        ) : null}
      </div>
    </div>
  );
};
