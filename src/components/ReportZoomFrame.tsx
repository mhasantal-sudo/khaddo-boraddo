import React, { useLayoutEffect, useRef, useState } from 'react';

export const FIXED_REPORT_ZOOM_PCT = 39;
export const FIXED_REPORT_ZOOM_SCALE = FIXED_REPORT_ZOOM_PCT / 100;

interface ReportZoomFrameProps {
  /** Unscaled natural width in px (e.g., 794 for A4 portrait, 1123 for A4 landscape) */
  naturalWidthPx: number;
  /** Fixed zoom percentage (default 39%) */
  zoomPct?: number;
  /** When true (e.g. inline table editing mode), disables zoom scaling for comfortable input editing */
  disabled?: boolean;
  /** Optional className for outer scroll wrapper */
  scrollClassName?: string;
  children: React.ReactNode;
}

export const ReportZoomFrame: React.FC<ReportZoomFrameProps> = ({
  naturalWidthPx,
  zoomPct = FIXED_REPORT_ZOOM_PCT,
  disabled = false,
  scrollClassName = 'official-print-scroll-wrap overflow-x-auto pb-2',
  children,
}) => {
  const innerRef = useRef<HTMLDivElement>(null);
  const [naturalHeight, setNaturalHeight] = useState<number>(0);

  useLayoutEffect(() => {
    if (disabled) {
      setNaturalHeight(0);
      return;
    }
    const el = innerRef.current;
    if (!el) return;

    const updateHeight = () => {
      const next = Math.max(el.offsetHeight, el.scrollHeight);
      setNaturalHeight((prev) => (Math.abs(prev - next) >= 1 ? next : prev));
    };

    updateHeight();

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateHeight());
      ro.observe(el);
    }

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => updateHeight())
        : null;
    mo?.observe(el, { childList: true, subtree: true, characterData: true, attributes: true });

    const rafId = window.requestAnimationFrame(updateHeight);

    return () => {
      ro?.disconnect();
      mo?.disconnect();
      window.cancelAnimationFrame(rafId);
    };
  }, [disabled, naturalWidthPx, zoomPct, children]);

  if (disabled) {
    return <div className={scrollClassName}>{children}</div>;
  }

  const scale = zoomPct / 100;
  const scaledWidthPx = Math.round(naturalWidthPx * scale);
  const scaledHeightPx = naturalHeight > 0 ? Math.ceil(naturalHeight * scale) : undefined;

  return (
    <div className={scrollClassName}>
      <div
        className="report-zoom-outer relative mx-auto"
        style={{
          width: `${scaledWidthPx}px`,
          height: scaledHeightPx !== undefined ? `${scaledHeightPx}px` : undefined,
        }}
      >
        <div
          ref={innerRef}
          className="report-zoom-inner"
          style={{
            position: scaledHeightPx !== undefined ? 'absolute' : 'relative',
            top: 0,
            left: 0,
            width: `${naturalWidthPx}px`,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
};
