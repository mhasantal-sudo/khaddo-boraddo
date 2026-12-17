import React, { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  Download,
  Edit3,
  FileText,
  Printer,
} from 'lucide-react';
import type {
  OfficerProfileSettings,
  ReportTemplateConfig,
} from '../types/allocation';
import { formatBnDate, toBnDigits } from '../shared/bnUtils';
import { useUnsignedReport } from '../shared/unsignedReportContext';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';

export interface DocColumnLeaf {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  isSignature?: boolean;
  widthPct?: number;
  wrapText?: boolean;
}

export interface DocColumnGroup {
  label: string;
  children?: DocColumnLeaf[];
  leaf?: DocColumnLeaf;
}

export interface DocRowData {
  id: string;
  groupValues?: string[];
  cells: Record<string, string>;
  hasSignature?: boolean;
  highlight?: 'excess' | 'deficit' | 'none';
  isSubtotalRow?: boolean;
  isBlankInstallmentRow?: boolean;
}

export interface DocTotalRow {
  label: string;
  labelColSpan: number;
  values: Record<string, string>;
}

export interface DocKpiBox {
  label: string;
  value: string;
  tone?: 'neutral' | 'emerald' | 'amber';
}

export interface OfficialA4DocumentHandle {
  exportPdf: () => Promise<void>;
  printDoc: () => void;
}

export interface OfficialA4DocumentProps {
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  subjectResolved?: string;
  introResolved?: string;
  conditionsResolved?: string;
  copyMemoResolved?: string;
  copyListResolved?: string;
  copyDateResolved?: string;
  hideTopMemoRow?: boolean;
  memoNo?: string;
  memoDate?: string;
  onSaveMemo?: (no: string, date: string) => void;
  columns: DocColumnGroup[];
  leaves: DocColumnLeaf[];
  mergeDepth?: number;
  showSerialCol?: boolean;
  serialColLabel?: string;
  serialPerRow?: boolean;
  rows: DocRowData[];
  totalRow?: DocTotalRow | null;
  secondarySection?: {
    title: string;
    columns: DocColumnLeaf[];
    rows: DocRowData[];
  } | null;
  kpiBoxes?: DocKpiBox[];
  bannerNote?: string;
  colWidths?: string[];
  tableLayoutFixed?: boolean;
  footerLayout?: 'side_by_side' | 'sign_above_copy';
  showRecipientBlock?: boolean;
  showIntroBlock?: boolean;
  showCopyBlock?: boolean;
  showOfficerSignatureBlock?: boolean;
  summaryText?: string;
  pdfFileName: string;
  onEditTemplate?: () => void;
  toolbarExtra?: React.ReactNode;
  hideDefaultToolbar?: boolean;
  compactSinglePage?: boolean;
  leadingPages?: React.ReactNode;
  leadingPageCount?: number;
  tableLegendNote?: string;
  tableTopHeading?: string;
  zeroAllocationTitle?: string;
  zeroAllocationCategories?: string[];
}

interface PageSlice {
  pageNumber: number;
  hasDocHeader: boolean;
  rowStart: number;
  rowEnd: number;
  showTotalRow: boolean;
  showSecondaryOnPage: boolean;
  showFooterMain: boolean;
  showFooterCopy: boolean;
}

declare global {
  interface Window {
    AndroidBlobBridge?: {
      printCurrentPage?: () => void;
      saveBase64File?: (base64: string, fileName: string, mimeType: string) => void;
    };
  }
}

const MM_TO_PX = 3.7795275591;

function clampMm(v: number, fallback = 10): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(2, Math.min(35, n));
}

function renderBoxedBn(text: string | undefined): React.ReactNode {
  if (!text) return null;
  const parts = text.split(/(\[\[[\s\S]*?\]\])/g);
  if (parts.length === 1) {
    return toBnDigits(text);
  }
  return parts.map((part, idx) => {
    if (part.startsWith('[[') && part.endsWith(']]')) {
      const inner = part.slice(2, -2);
      const display = inner.trim() ? toBnDigits(inner) : '\u00A0\u00A0\u00A0\u00A0\u00A0\u00A0';
      return (
        <span
          key={idx}
          className="inline-block border border-slate-900 px-1.5 py-[0.5px] min-w-[44px] text-center align-baseline mx-0.5 leading-snug bg-white"
        >
          {display}
        </span>
      );
    }
    return <React.Fragment key={idx}>{toBnDigits(part)}</React.Fragment>;
  });
}

function renderDocCellText(text: string | undefined): React.ReactNode {
  const bn = toBnDigits(text ?? '');
  if (!bn || !/\bMT\b/.test(bn)) return bn;
  const parts = bn.split(/(\bMT\b)/g);
  return parts.map((part, idx) =>
    part === 'MT' ? (
      <span
        key={idx}
        style={{ fontSize: '0.68em', fontWeight: 600, letterSpacing: '0.01em' }}
      >
        MT
      </span>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

function getGroupColSpans(columns: DocColumnGroup[]): {
  hasTwoHeaderRows: boolean;
  topCells: Array<{ label: string; colSpan: number; rowSpan: number }>;
  subCells: DocColumnLeaf[];
} {
  const hasTwo = columns.some((c) => c.children && c.children.length > 0);
  if (!hasTwo) {
    return {
      hasTwoHeaderRows: false,
      topCells: columns.map((c) => ({ label: c.leaf?.label || c.label, colSpan: 1, rowSpan: 1 })),
      subCells: [],
    };
  }
  const topCells: Array<{ label: string; colSpan: number; rowSpan: number }> = [];
  const subCells: DocColumnLeaf[] = [];
  for (const col of columns) {
    if (col.children && col.children.length > 0) {
      topCells.push({ label: col.label, colSpan: col.children.length, rowSpan: 1 });
      subCells.push(...col.children);
    } else {
      topCells.push({ label: col.leaf?.label || col.label, colSpan: 1, rowSpan: 2 });
    }
  }
  return { hasTwoHeaderRows: true, topCells, subCells };
}

function computeSliceRowSpans(
  rows: DocRowData[],
  start: number,
  end: number,
  mergeDepth: number
): number[][] {
  const sliceLen = end - start;
  const spans: number[][] = Array.from({ length: sliceLen }, () =>
    Array.from({ length: mergeDepth }, () => 1)
  );
  if (mergeDepth <= 0 || sliceLen === 0) return spans;

  for (let col = 0; col < mergeDepth; col++) {
    let i = 0;
    while (i < sliceLen) {
      if (rows[start + i]?.isSubtotalRow) {
        spans[i][col] = 1;
        i++;
        continue;
      }
      const val = rows[start + i]?.groupValues?.[col] ?? '';
      if (!val || val === '—') {
        spans[i][col] = 1;
        i++;
        continue;
      }
      let j = i + 1;
      while (j < sliceLen) {
        if (rows[start + j]?.isSubtotalRow) break;
        let sameAllParents = true;
        for (let p = 0; p <= col; p++) {
          const prevV = rows[start + i]?.groupValues?.[p] ?? '';
          const curV = rows[start + j]?.groupValues?.[p] ?? '';
          if (!prevV || prevV === '—' || !curV || curV === '—' || prevV !== curV) {
            sameAllParents = false;
            break;
          }
        }
        if (!sameAllParents) break;
        j++;
      }
      const spanLen = j - i;
      spans[i][col] = spanLen;
      for (let k = i + 1; k < j; k++) {
        spans[k][col] = 0;
      }
      i = j;
    }
  }
  return spans;
}

function computeGlobalSerials(
  rows: DocRowData[],
  mergeDepth: number,
  serialPerRow = false
): number[] {
  if (rows.length === 0) return [];
  const serials: number[] = [];
  let seq = 0;
  let lastDataIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i]?.isSubtotalRow) {
      serials.push(0);
      // Reset serial numbering per month so each month starts from ১ per dealer/row list
      seq = 0;
      lastDataIdx = -1;
      continue;
    }
    if (rows[i]?.isBlankInstallmentRow) {
      serials.push(0);
      continue;
    }
    if (serialPerRow || mergeDepth <= 0 || lastDataIdx === -1) {
      seq++;
    } else {
      let sameAll = true;
      for (let p = 0; p < mergeDepth; p++) {
        const prevV = rows[lastDataIdx]?.groupValues?.[p] ?? '';
        const curV = rows[i]?.groupValues?.[p] ?? '';
        if (!curV || curV === '—' || prevV !== curV) {
          sameAll = false;
          break;
        }
      }
      if (!sameAll) seq++;
    }
    serials.push(seq);
    lastDataIdx = i;
  }
  return serials;
}

export const OfficialA4Document = React.forwardRef<OfficialA4DocumentHandle, OfficialA4DocumentProps>(
  (
    {
      template,
      officer,
      subjectResolved,
      introResolved,
      conditionsResolved,
      copyMemoResolved,
      copyListResolved,
      copyDateResolved,
      hideTopMemoRow,
      memoNo,
      memoDate,
      onSaveMemo,
      columns,
      leaves,
      mergeDepth = 0,
      showSerialCol = true,
      serialColLabel = 'ক্রমিক',
      serialPerRow = false,
      rows,
      totalRow = null,
      secondarySection = null,
      kpiBoxes,
      bannerNote,
      colWidths,
      tableLayoutFixed = false,
      footerLayout = 'side_by_side',
      showRecipientBlock = false,
      showIntroBlock = false,
      showCopyBlock = false,
      showOfficerSignatureBlock = true,
      summaryText,
      pdfFileName,
      onEditTemplate,
      toolbarExtra,
      hideDefaultToolbar = false,
      compactSinglePage = false,
      leadingPages,
      leadingPageCount = 0,
      tableLegendNote,
      tableTopHeading,
      zeroAllocationTitle,
      zeroAllocationCategories,
    },
    ref
  ) => {
    const isUnsigned = useUnsignedReport();
    const isLandscape = template.orientation === 'landscape';
    const pageWidthPx = isLandscape ? 1123 : 794;
    const pageHeightPx = isLandscape ? 794 : 1123;

    const padTopPx = Math.round(clampMm(template.marginTopMm, 10) * MM_TO_PX);
    const padRightPx = Math.round(clampMm(template.marginRightMm, 10) * MM_TO_PX);
    const padBottomPx = Math.round(clampMm(template.marginBottomMm, 10) * MM_TO_PX);
    const padLeftPx = Math.round(clampMm(template.marginLeftMm, 10) * MM_TO_PX);
    const contentWidthPx = pageWidthPx - padLeftPx - padRightPx;
    const fallbackMaxBodyHeightPx = pageHeightPx - padTopPx - padBottomPx - 36;

    const hiddenSet = useMemo(() => new Set(template.hiddenColumns || []), [template.hiddenColumns]);

    const visibleLeaves = useMemo(
      () => leaves.filter((l) => !hiddenSet.has(l.key)),
      [leaves, hiddenSet]
    );

    const visibleColumns = useMemo(() => {
      const out: DocColumnGroup[] = [];
      for (const c of columns) {
        if (c.children && c.children.length > 0) {
          const kept = c.children.filter((ch) => !hiddenSet.has(ch.key));
          if (kept.length > 0) {
            out.push({ ...c, children: kept });
          }
        } else if (c.leaf) {
          if (!hiddenSet.has(c.leaf.key)) {
            out.push(c);
          }
        }
      }
      return out;
    }, [columns, hiddenSet]);

    const effectiveMergeDepth = useMemo(() => {
      let depth = 0;
      for (let i = 0; i < mergeDepth; i++) {
        const leaf = leaves[i];
        if (leaf && !hiddenSet.has(leaf.key)) depth++;
        else break;
      }
      return depth;
    }, [mergeDepth, leaves, hiddenSet]);

    const headerStruct = useMemo(() => getGroupColSpans(visibleColumns), [visibleColumns]);
    const globalSerials = useMemo(
      () => computeGlobalSerials(rows, effectiveMergeDepth, serialPerRow),
      [rows, effectiveMergeDepth, serialPerRow]
    );

    const resolvedColWidths = useMemo(() => {
      if (!colWidths || colWidths.length === 0) return null;
      const expectedLen = (showSerialCol ? 1 : 0) + leaves.length;
      if (colWidths.length !== expectedLen) return null;
      if (visibleLeaves.length === leaves.length) return colWidths;
      const filtered: string[] = [];
      if (showSerialCol) filtered.push(colWidths[0]);
      leaves.forEach((l, idx) => {
        if (!hiddenSet.has(l.key)) {
          filtered.push(colWidths[(showSerialCol ? 1 : 0) + idx]);
        }
      });
      return filtered;
    }, [colWidths, showSerialCol, leaves, visibleLeaves, hiddenSet]);

    const effectiveColWidths = useMemo(() => {
      if (
        compactSinglePage &&
        !isLandscape &&
        showSerialCol &&
        visibleLeaves.length === 13 &&
        resolvedColWidths &&
        resolvedColWidths.length === 14 &&
        resolvedColWidths[1] === '14.8%'
      ) {
        return [
          '3.4%',
          '10.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
          '7.2%',
        ];
      }
      return resolvedColWidths;
    }, [compactSinglePage, showSerialCol, visibleLeaves.length, resolvedColWidths]);

    const effectiveTableLayoutFixed = Boolean(
      (tableLayoutFixed || compactSinglePage) && effectiveColWidths
    );

    const shouldWrapLeaf = (leaf: DocColumnLeaf, leafIdx: number): boolean => {
      if (leaf.wrapText) return true;
      if (!compactSinglePage) {
        if (!isLandscape && visibleLeaves.length >= 8) {
          if (leaf.align === 'right' || leaf.key === 'serial' || leaf.key === 'cards') {
            return false;
          }
        }
        return true;
      }
      if (leaf.key === 'cat') return true;
      if (leafIdx === 0 && leaf.align === 'left' && visibleLeaves.length >= 10) return true;
      return false;
    };

    const filteredLabelColSpan = useMemo(() => {
      if (!totalRow) return 0;
      return leaves
        .slice(0, totalRow.labelColSpan)
        .filter((l) => !hiddenSet.has(l.key)).length;
    }, [totalRow, leaves, hiddenSet]);

    const [memoNoDraft, setMemoNoDraft] = useState(memoNo ?? `${template.memoPrefix}`);
    const [memoDateDraft, setMemoDateDraft] = useState(memoDate ?? new Date().toISOString().slice(0, 10));

    useEffect(() => {
      if (memoNo !== undefined) setMemoNoDraft(memoNo);
    }, [memoNo]);

    useEffect(() => {
      if (memoDate !== undefined) setMemoDateDraft(memoDate);
    }, [memoDate]);

    const [fontReadyTick, setFontReadyTick] = useState(0);
    useEffect(() => {
      let cancelled = false;
      const waitFonts = async () => {
        try {
          if (document.fonts) {
            await document.fonts.load("14px 'Nikosh'").catch(() => undefined);
            await document.fonts.ready;
          }
        } finally {
          if (!cancelled) setFontReadyTick((t) => t + 1);
        }
      };
      void waitFonts();
      return () => {
        cancelled = true;
      };
    }, []);

    const [isExportingPdf, setIsExportingPdf] = useState(false);
    const [pdfStatus, setPdfStatus] = useState<string | null>(null);

    const measureRootRef = useRef<HTMLDivElement>(null);
    const pagesContainerRef = useRef<HTMLDivElement>(null);
    const overflowFixCountRef = useRef<number>(0);
    const [pages, setPages] = useState<PageSlice[]>([
      {
        pageNumber: 1,
        hasDocHeader: true,
        rowStart: 0,
        rowEnd: rows.length,
        showTotalRow: Boolean(totalRow),
        showSecondaryOnPage: Boolean(secondarySection),
        showFooterMain: true,
        showFooterCopy: Boolean(showCopyBlock ?? template.showCopyBlock),
      },
    ]);

    const baseFontPt = Math.max(6, Math.min(16, Number(template.fontSizePt) || 9.5));
    const reportScale = Math.max(70, Math.min(150, officer.reportFontScale ?? 100)) / 100;
    const tableScale = Math.max(70, Math.min(150, officer.tableFontScale ?? 100)) / 100;
    const reqFontPt = Math.max(6, Math.min(18, Math.round(baseFontPt * reportScale * 10) / 10));
    const reqTableFontPt = Math.max(
      6,
      Math.min(18, Math.round(Math.max(6.5, baseFontPt - 0.5) * tableScale * 10) / 10)
    );

    const sigSrc = isUnsigned ? '' : officer.signatureImageUrl || '/default-signature.png';
    const fallbackSigHeight =
      template.kind === 'register'
        ? (officer.registerSignatureHeightPx ?? 26)
        : (officer.reportSignatureHeightPx ?? 38);
    const sigHeight = Math.max(
      10,
      Math.min(120, Number(template.signatureHeightPx) || fallbackSigHeight)
    );

    const [balancedScale, setBalancedScale] = useState(1);
    const fitAttemptRef = useRef(0);
    const zeroAllocKey = (zeroAllocationCategories || []).join(',');
    const fitResetKey = compactSinglePage
      ? `${isLandscape ? 'L' : 'P'}|${reqFontPt}|${reqTableFontPt}|${rows.length}|${visibleLeaves.length}|${padTopPx}|${padBottomPx}|${padLeftPx}|${padRightPx}|${sigHeight}|${showRecipientBlock}|${showIntroBlock}|${showCopyBlock}|${Boolean(totalRow)}|${fontReadyTick}|${subjectResolved || ''}|${introResolved || ''}|${conditionsResolved || ''}|${tableTopHeading || ''}|${zeroAllocKey}`
      : 'off';
    const lastAppliedResetKeyRef = useRef<string>(fitResetKey);

    const activeScale = compactSinglePage ? balancedScale : 1;
    const defPadY = isLandscape ? 3.5 : 3.0;
    const defPadX = isLandscape ? 4.5 : 2.5;
    const compactPadY = Math.max(1.1, Math.round(defPadY * activeScale * 100) / 100);
    const compactPadX = Math.max(0.8, Math.round(defPadX * activeScale * 100) / 100);
    const compactLh = +(1.14 + 0.22 * activeScale).toFixed(2);
    const effLogoPx = compactSinglePage
      ? Math.max(20, Math.round((Number(officer.logoSizePx) || (template.kind === 'register' ? 44 : 54)) * activeScale))
      : undefined;
    const effSigHeight = compactSinglePage
      ? Math.max(14, Math.round(sigHeight * activeScale))
      : sigHeight;
    const effSigWidth = compactSinglePage ? Math.max(130, Math.round(256 * activeScale)) : 256;
    const bsp = (px: number) => `${Math.max(1, +(px * activeScale).toFixed(1))}px`;
    const effBodyLh = compactSinglePage ? +(1.16 + 0.22 * activeScale).toFixed(2) : undefined;

    const fontPt = Math.max(5.0, Math.round(reqFontPt * activeScale * 10) / 10);
    const tableFontPt = Math.max(5.0, Math.round(reqTableFontPt * activeScale * 10) / 10);
    const effectiveTableFontPt = compactSinglePage ? tableFontPt : Math.max(6.5, tableFontPt);
    const effectiveTheadTopFontPt = compactSinglePage
      ? Math.max(
          5.0,
          Math.round(Math.max(reqFontPt - 0.5, reqTableFontPt - 0.2) * activeScale * 10) / 10
        )
      : Math.max(6.5, fontPt - 0.5);
    const effectiveTheadSubFontPt = compactSinglePage
      ? Math.max(4.8, Math.round((reqTableFontPt - 0.8) * activeScale * 10) / 10)
      : Math.max(6, fontPt - 1);

    const uniqueMergedCells = useMemo(() => {
      if (effectiveMergeDepth <= 0 || rows.length === 0) return [] as Array<{ colIdx: number; text: string }>;
      const seen = new Set<string>();
      const out: Array<{ colIdx: number; text: string }> = [];
      for (const r of rows) {
        if (r.isSubtotalRow) continue;
        for (let colIdx = 0; colIdx < effectiveMergeDepth; colIdx++) {
          const leafKey = visibleLeaves[colIdx]?.key || '';
          const text = toBnDigits(r.cells[leafKey] ?? '—');
          const id = `${colIdx}::${text}`;
          if (!seen.has(id)) {
            seen.add(id);
            out.push({ colIdx, text });
          }
        }
      }
      return out;
    }, [rows, effectiveMergeDepth, visibleLeaves]);

    useLayoutEffect(() => {
      const root = measureRootRef.current;
      if (!root) return;

      const docHeaderEl = root.querySelector('[data-measure="doc-header"]') as HTMLElement | null;
      const contHeaderEl = root.querySelector('[data-measure="cont-header"]') as HTMLElement | null;
      const pageFooterEl = root.querySelector('[data-measure="page-footer"]') as HTMLElement | null;
      const theadEl = root.querySelector('[data-measure="thead"]') as HTMLElement | null;
      const totalEl = root.querySelector('[data-measure="total-row"]') as HTMLElement | null;
      const legendEl = root.querySelector('[data-measure="table-legend"]') as HTMLElement | null;
      const zeroAllocEl = root.querySelector('[data-measure="zero-alloc"]') as HTMLElement | null;
      const secondaryEl = root.querySelector('[data-measure="secondary"]') as HTMLElement | null;
      const footerMainEl = root.querySelector('[data-measure="footer-main"]') as HTMLElement | null;
      const footerCopyEl = root.querySelector('[data-measure="footer-copy"]') as HTMLElement | null;
      const rowEls = Array.from(root.querySelectorAll('[data-measure-row]')) as HTMLElement[];
      const mergedEls = Array.from(root.querySelectorAll('[data-measure-merged]')) as HTMLElement[];

      const outerHeight = (el: HTMLElement | null, fallback = 0): number => {
        if (!el) return fallback;
        const rect = el.getBoundingClientRect();
        const cs = window.getComputedStyle(el);
        const mt = parseFloat(cs.marginTop || '0') || 0;
        const mb = parseFloat(cs.marginBottom || '0') || 0;
        return Math.ceil(rect.height + mt + mb);
      };

      overflowFixCountRef.current = 0;

      const docHeaderH = outerHeight(docHeaderEl, 0);
      const contHeaderH = outerHeight(contHeaderEl, 28);
      const pageFooterH = outerHeight(pageFooterEl, 26);
      const effectiveMaxBodyH = Math.max(
        180,
        pageHeightPx - padTopPx - padBottomPx - pageFooterH - 44
      );
      const theadH = theadEl ? Math.ceil(theadEl.getBoundingClientRect().height) + 2 : 36;
      const totalH = totalEl ? Math.ceil(totalEl.getBoundingClientRect().height) + 2 : 0;
      const legendH = tableLegendNote ? outerHeight(legendEl, 18) : 0;
      const zeroAllocH = outerHeight(zeroAllocEl, 0);
      const secondaryH = zeroAllocH + outerHeight(secondaryEl, 0);
      const footerMainH = outerHeight(footerMainEl, 0);
      const footerCopyH = outerHeight(footerCopyEl, 0);
      const isCopyEnabled = showCopyBlock ?? template.showCopyBlock;
      const hasCopyArea = Boolean(
        isCopyEnabled && (copyListResolved ?? template.copyList ?? '').trim().length > 0
      );

      const leafRowHeights = rows.map((_, i) => {
        const el = rowEls[i];
        if (!el) return 24;
        return Math.ceil(el.getBoundingClientRect().height) + 1;
      });

      const mergedHeightMap = new Map<string, number>();
      for (const el of mergedEls) {
        const key = el.getAttribute('data-measure-merged');
        if (key) {
          mergedHeightMap.set(key, Math.ceil(el.getBoundingClientRect().height));
        }
      }

      const computeSliceBodyHeight = (start: number, endInclusive: number): number => {
        const len = endInclusive - start + 1;
        if (len <= 0) return 0;
        const h = leafRowHeights.slice(start, endInclusive + 1);
        if (effectiveMergeDepth > 0) {
          for (let col = effectiveMergeDepth - 1; col >= 0; col--) {
            let i = 0;
            while (i < len) {
              if (rows[start + i]?.isSubtotalRow) {
                i++;
                continue;
              }
              const val = rows[start + i]?.groupValues?.[col] ?? '';
              if (!val || val === '—') {
                i++;
                continue;
              }
              let j = i + 1;
              while (j < len) {
                if (rows[start + j]?.isSubtotalRow) break;
                let sameAllParents = true;
                for (let p = 0; p <= col; p++) {
                  const prevV = rows[start + i]?.groupValues?.[p] ?? '';
                  const curV = rows[start + j]?.groupValues?.[p] ?? '';
                  if (!prevV || prevV === '—' || !curV || curV === '—' || prevV !== curV) {
                    sameAllParents = false;
                    break;
                  }
                }
                if (!sameAllParents) break;
                j++;
              }
              const leafKey = visibleLeaves[col]?.key || '';
              const text = toBnDigits(rows[start + i]?.cells[leafKey] ?? '—');
              const needH = mergedHeightMap.get(`${col}::${text}`) || 0;
              let curSum = 0;
              for (let k = i; k < j; k++) curSum += h[k];
              if (needH > curSum) {
                const extraPerRow = (needH - curSum) / (j - i);
                for (let k = i; k < j; k++) h[k] += extraPerRow;
              }
              i = j;
            }
          }
        }
        let sum = 0;
        for (let i = 0; i < h.length; i++) sum += h[i];
        return Math.ceil(sum);
      };

      const computedPages: PageSlice[] = [];
      const hasExtras = Boolean(secondarySection || (kpiBoxes && kpiBoxes.length > 0) || bannerNote);

      const pushTrailingPages = (
        startPageNum: number,
        remTotal: boolean,
        remSecondary: boolean,
        remFooterMain: boolean,
        remFooterCopy: boolean
      ) => {
        let curP = startPageNum;
        let needT = remTotal;
        let needS = remSecondary;
        let needM = remFooterMain;
        let needC = remFooterCopy;
        const contBudget = Math.max(140, effectiveMaxBodyH - contHeaderH);

        while (needT || needS || needM || needC) {
          let u = 0;
          let putT = false;
          let putS = false;
          let putM = false;
          let putC = false;

          if (needT) {
            putT = true;
            u += theadH + totalH + (totalRow ? legendH : 0);
            needT = false;
          }
          if (needS) {
            if (!putT || u + secondaryH <= contBudget) {
              putS = true;
              u += secondaryH;
              needS = false;
            }
          }
          if (needM && !needS && !needT) {
            if ((!putS && !putT) || u + footerMainH <= contBudget) {
              putM = true;
              u += footerMainH;
              needM = false;
            }
          }
          if (needC && !needM && !needS && !needT) {
            if ((!putM && !putS && !putT) || u + footerCopyH <= contBudget) {
              putC = true;
              u += footerCopyH;
              needC = false;
            }
          }

          computedPages.push({
            pageNumber: curP,
            hasDocHeader: false,
            rowStart: rows.length,
            rowEnd: rows.length,
            showTotalRow: putT,
            showSecondaryOnPage: putS,
            showFooterMain: putM,
            showFooterCopy: putC,
          });
          curP++;
        }
      };

      if (compactSinglePage && rows.length <= 45) {
        computedPages.push({
          pageNumber: 1,
          hasDocHeader: true,
          rowStart: 0,
          rowEnd: rows.length,
          showTotalRow: Boolean(totalRow),
          showSecondaryOnPage: hasExtras,
          showFooterMain: true,
          showFooterCopy: hasCopyArea,
        });
        setPages(computedPages);
        return;
      }

      if (rows.length === 0) {
        const baseUsed = docHeaderH + theadH + 40 + totalH + (totalRow ? legendH : 0);
        const fitSecondary = !hasExtras || baseUsed + secondaryH <= effectiveMaxBodyH;
        const usedAfterS = baseUsed + (fitSecondary ? secondaryH : 0);
        const fitMain = fitSecondary && usedAfterS + footerMainH <= effectiveMaxBodyH;
        const usedAfterM = usedAfterS + (fitMain ? footerMainH : 0);
        const fitCopy = !hasCopyArea || (fitMain && usedAfterM + footerCopyH <= effectiveMaxBodyH);

        computedPages.push({
          pageNumber: 1,
          hasDocHeader: true,
          rowStart: 0,
          rowEnd: 0,
          showTotalRow: Boolean(totalRow),
          showSecondaryOnPage: hasExtras && fitSecondary,
          showFooterMain: fitMain,
          showFooterCopy: hasCopyArea && fitCopy,
        });

        pushTrailingPages(
          2,
          false,
          hasExtras && !fitSecondary,
          !fitMain,
          hasCopyArea && !fitCopy
        );

        setPages(computedPages);
        return;
      }

      let idx = 0;
      let pageNum = 1;

      while (idx < rows.length) {
        const hasDocHeader = pageNum === 1;
        const topUsed = hasDocHeader ? docHeaderH : contHeaderH;
        const budget = Math.max(140, effectiveMaxBodyH - topUsed - theadH - legendH);

        let used = 0;
        const start = idx;
        let end = idx;

        while (end < rows.length) {
          const nextH = computeSliceBodyHeight(start, end);
          if (nextH > budget && end > start) {
            break;
          }
          used = nextH;
          end++;
        }

        const isLastRowsPage = end >= rows.length;
        if (!isLastRowsPage) {
          computedPages.push({
            pageNumber: pageNum,
            hasDocHeader,
            rowStart: start,
            rowEnd: end,
            showTotalRow: false,
            showSecondaryOnPage: false,
            showFooterMain: false,
            showFooterCopy: false,
          });
          pageNum++;
          idx = end;
          continue;
        }

        const fitTotal = !totalRow || used + totalH <= budget;
        const usedAfterTotal = used + (fitTotal ? totalH : 0);
        const fitSecondary = !hasExtras || (fitTotal && usedAfterTotal + secondaryH <= budget);
        const usedAfterSecondary = usedAfterTotal + (fitSecondary ? secondaryH : 0);
        const fitFooterMain =
          fitTotal && fitSecondary && usedAfterSecondary + footerMainH <= budget;
        const usedAfterFooterMain = usedAfterSecondary + (fitFooterMain ? footerMainH : 0);
        const fitFooterCopy =
          !hasCopyArea ||
          (fitFooterMain && usedAfterFooterMain + footerCopyH <= budget);

        computedPages.push({
          pageNumber: pageNum,
          hasDocHeader,
          rowStart: start,
          rowEnd: end,
          showTotalRow: Boolean(totalRow) && fitTotal,
          showSecondaryOnPage: hasExtras && fitSecondary,
          showFooterMain: fitFooterMain,
          showFooterCopy: hasCopyArea && fitFooterCopy,
        });

        pushTrailingPages(
          pageNum + 1,
          Boolean(totalRow) && !fitTotal,
          hasExtras && !fitSecondary,
          !fitFooterMain,
          hasCopyArea && !fitFooterCopy
        );

        idx = end;
      }

      setPages(computedPages);
    }, [
      rows,
      totalRow,
      secondarySection,
      kpiBoxes,
      bannerNote,
      visibleLeaves,
      uniqueMergedCells,
      effectiveMergeDepth,
      template,
      fallbackMaxBodyHeightPx,
      pageHeightPx,
      padTopPx,
      padBottomPx,
      contentWidthPx,
      fontPt,
      tableFontPt,
      sigHeight,
      compactSinglePage,
      fontReadyTick,
      showRecipientBlock,
      showIntroBlock,
      showCopyBlock,
      showOfficerSignatureBlock,
      subjectResolved,
      introResolved,
      conditionsResolved,
      copyMemoResolved,
      copyListResolved,
      copyDateResolved,
      hideTopMemoRow,
      resolvedColWidths,
      tableLayoutFixed,
      footerLayout,
      tableLegendNote,
      tableTopHeading,
      zeroAllocationTitle,
      zeroAllocationCategories,
    ]);

    useLayoutEffect(() => {
      if (compactSinglePage && rows.length <= 45) return;
      const container = pagesContainerRef.current;
      if (!container || pages.length === 0) return;
      if (overflowFixCountRef.current >= 28) return;

      for (let pIdx = 0; pIdx < pages.length; pIdx++) {
        const slice = pages[pIdx];
        const bodyEl = container.querySelector(
          `[data-page-body="${slice.pageNumber}"]`
        ) as HTMLElement | null;
        const contentEl = container.querySelector(
          `[data-page-content="${slice.pageNumber}"]`
        ) as HTMLElement | null;
        if (!bodyEl || !contentEl) continue;

        const bodyPadBottom = parseFloat(window.getComputedStyle(bodyEl).paddingBottom || '0') || 0;
        const maxAllowedH = bodyEl.clientHeight - bodyPadBottom - 8;
        if (maxAllowedH <= 40 || contentEl.offsetHeight <= maxAllowedH) continue;

        const tableEl = contentEl.querySelector('table') as HTMLElement | null;
        const tableBottom = tableEl ? tableEl.offsetTop + tableEl.offsetHeight : 0;
        const rowCount = slice.rowEnd - slice.rowStart;

        const nextPages = pages.map((p) => ({ ...p }));

        if (
          rowCount > 1 &&
          (tableBottom > maxAllowedH ||
            (!slice.showTotalRow &&
              !slice.showSecondaryOnPage &&
              !slice.showFooterMain &&
              !slice.showFooterCopy))
        ) {
          const movedRowStart = slice.rowEnd - 1;
          nextPages[pIdx] = {
            ...slice,
            rowEnd: movedRowStart,
            showTotalRow: false,
            showSecondaryOnPage: false,
            showFooterMain: false,
            showFooterCopy: false,
          };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1] = {
              ...nextPages[pIdx + 1],
              rowStart: movedRowStart,
              showTotalRow: nextPages[pIdx + 1].showTotalRow || slice.showTotalRow,
              showSecondaryOnPage:
                nextPages[pIdx + 1].showSecondaryOnPage || slice.showSecondaryOnPage,
              showFooterMain: nextPages[pIdx + 1].showFooterMain || slice.showFooterMain,
              showFooterCopy: nextPages[pIdx + 1].showFooterCopy || slice.showFooterCopy,
            };
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              rowStart: movedRowStart,
              rowEnd: slice.rowEnd,
              showTotalRow: slice.showTotalRow,
              showSecondaryOnPage: slice.showSecondaryOnPage,
              showFooterMain: slice.showFooterMain,
              showFooterCopy: slice.showFooterCopy,
            });
          }
        } else if (
          slice.showFooterCopy &&
          (slice.showFooterMain || slice.showSecondaryOnPage || slice.showTotalRow || rowCount > 0)
        ) {
          nextPages[pIdx] = { ...slice, showFooterCopy: false };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1] = { ...nextPages[pIdx + 1], showFooterCopy: true };
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              rowStart: slice.rowEnd,
              rowEnd: slice.rowEnd,
              showTotalRow: false,
              showSecondaryOnPage: false,
              showFooterMain: false,
              showFooterCopy: true,
            });
          }
        } else if (
          slice.showFooterMain &&
          (slice.showTotalRow || slice.showSecondaryOnPage || rowCount > 0)
        ) {
          nextPages[pIdx] = {
            ...slice,
            showFooterMain: false,
            showFooterCopy: false,
          };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1] = {
              ...nextPages[pIdx + 1],
              showFooterMain: true,
              showFooterCopy: nextPages[pIdx + 1].showFooterCopy || slice.showFooterCopy,
            };
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              rowStart: slice.rowEnd,
              rowEnd: slice.rowEnd,
              showTotalRow: false,
              showSecondaryOnPage: false,
              showFooterMain: true,
              showFooterCopy: slice.showFooterCopy,
            });
          }
        } else if (slice.showSecondaryOnPage && (slice.showTotalRow || rowCount > 0)) {
          nextPages[pIdx] = {
            ...slice,
            showSecondaryOnPage: false,
            showFooterMain: false,
            showFooterCopy: false,
          };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1] = {
              ...nextPages[pIdx + 1],
              showSecondaryOnPage: true,
              showFooterMain: nextPages[pIdx + 1].showFooterMain || slice.showFooterMain,
              showFooterCopy: nextPages[pIdx + 1].showFooterCopy || slice.showFooterCopy,
            };
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              rowStart: slice.rowEnd,
              rowEnd: slice.rowEnd,
              showTotalRow: false,
              showSecondaryOnPage: true,
              showFooterMain: slice.showFooterMain,
              showFooterCopy: slice.showFooterCopy,
            });
          }
        } else if (slice.showTotalRow && rowCount > 0) {
          nextPages[pIdx] = {
            ...slice,
            showTotalRow: false,
            showSecondaryOnPage: false,
            showFooterMain: false,
            showFooterCopy: false,
          };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1] = {
              ...nextPages[pIdx + 1],
              showTotalRow: true,
              showSecondaryOnPage:
                nextPages[pIdx + 1].showSecondaryOnPage || slice.showSecondaryOnPage,
              showFooterMain: nextPages[pIdx + 1].showFooterMain || slice.showFooterMain,
              showFooterCopy: nextPages[pIdx + 1].showFooterCopy || slice.showFooterCopy,
            };
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              rowStart: slice.rowEnd,
              rowEnd: slice.rowEnd,
              showTotalRow: true,
              showSecondaryOnPage: slice.showSecondaryOnPage,
              showFooterMain: slice.showFooterMain,
              showFooterCopy: slice.showFooterCopy,
            });
          }
        } else {
          continue;
        }

        const renumbered = nextPages.map((p, idx) => ({ ...p, pageNumber: idx + 1 }));
        overflowFixCountRef.current += 1;
        setPages(renumbered);
        return;
      }
    }, [pages, compactSinglePage, rows.length]);

    useLayoutEffect(() => {
      if (!compactSinglePage || rows.length > 45) {
        if (balancedScale !== 1) setBalancedScale(1);
        lastAppliedResetKeyRef.current = fitResetKey;
        fitAttemptRef.current = 0;
        return;
      }

      if (lastAppliedResetKeyRef.current !== fitResetKey) {
        lastAppliedResetKeyRef.current = fitResetKey;
        fitAttemptRef.current = 0;
        if (balancedScale !== 1) {
          setBalancedScale(1);
          return;
        }
      }

      if (fitAttemptRef.current >= 24) return;

      const container = pagesContainerRef.current;
      if (!container) return;
      const bodyEl = container.querySelector('[data-page-body="1"]') as HTMLElement | null;
      const contentEl = container.querySelector('[data-page-content="1"]') as HTMLElement | null;
      if (!bodyEl || !contentEl) return;

      const tableEl = contentEl.querySelector('table') as HTMLElement | null;
      let horizOverflow = tableEl ? Math.max(0, tableEl.scrollWidth - bodyEl.clientWidth) : 0;
      if (tableEl) {
        const cells = Array.from(tableEl.querySelectorAll('th, td')) as HTMLElement[];
        for (const cell of cells) {
          if (window.getComputedStyle(cell).whiteSpace === 'nowrap') {
            const ov = cell.scrollWidth - cell.clientWidth;
            if (ov > horizOverflow) horizOverflow = ov;
          }
        }
      }

      const availH = bodyEl.clientHeight - 8;
      let naturalH = 0;
      const children = Array.from(contentEl.children) as HTMLElement[];
      for (const ch of children) {
        const rect = ch.getBoundingClientRect();
        const cs = window.getComputedStyle(ch);
        const mt = parseFloat(cs.marginTop || '0') || 0;
        const mb = parseFloat(cs.marginBottom || '0') || 0;
        naturalH += rect.height + mt + mb;
      }
      const vertOverflow = Math.ceil(naturalH - availH);

      if ((horizOverflow > 1 || vertOverflow > 1) && balancedScale > 0.48) {
        fitAttemptRef.current += 1;
        const vFactor =
          vertOverflow > 1
            ? Math.max(0.76, Math.min(0.97, Math.sqrt(Math.max(80, availH - 2) / Math.max(1, naturalH))))
            : 1;
        const hFactor = horizOverflow > 20 ? 0.94 : horizOverflow > 1 ? 0.97 : 1;
        const stepFactor = Math.min(vFactor, hFactor);
        const nextScale = Math.max(0.48, Math.floor(balancedScale * stepFactor * 1000) / 1000);
        if (nextScale < balancedScale - 0.002) {
          setBalancedScale(nextScale);
        }
      }
    }, [
      compactSinglePage,
      isLandscape,
      fitResetKey,
      balancedScale,
      pages,
      rows.length,
    ]);

    const handlePrint = () => {
      if (typeof window !== 'undefined' && window.AndroidBlobBridge?.printCurrentPage) {
        window.AndroidBlobBridge.printCurrentPage();
        return;
      }
      if (typeof document !== 'undefined') {
        let styleEl = document.getElementById('official-print-page-size') as HTMLStyleElement | null;
        if (!styleEl) {
          styleEl = document.createElement('style');
          styleEl.id = 'official-print-page-size';
          document.head.appendChild(styleEl);
        }
        styleEl.textContent = `@media print { @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 0; } }`;
      }
      window.print();
    };

    const handleDownloadPdf = async () => {
      const container = pagesContainerRef.current;
      if (!container) return;
      setIsExportingPdf(true);
      setPdfStatus('নিকোশ ফন্টে পিডিএফ তৈরি হচ্ছে...');

      try {
        if (document.fonts) {
          await document.fonts.load("14px 'Nikosh'").catch(() => undefined);
          await document.fonts.load("14px 'Noto Serif Bengali'").catch(() => undefined);
          await document.fonts.ready;
        }

        const pageNodes = Array.from(
          container.querySelectorAll('.official-a4-page')
        ) as HTMLElement[];

        if (!pageNodes.length) throw new Error('প্রিন্টযোগ্য কোনো পাতা পাওয়া যায়নি।');

        const doc = new jsPDF({
          orientation: isLandscape ? 'landscape' : 'portrait',
          unit: 'mm',
          format: 'a4',
        });
        const pdfW = isLandscape ? 297 : 210;
        const pdfH = isLandscape ? 210 : 297;

        for (let i = 0; i < pageNodes.length; i++) {
          const node = pageNodes[i];
          const canvas = await html2canvas(node, {
            scale: 2,
            useCORS: true,
            allowTaint: false,
            backgroundColor: '#ffffff',
            logging: false,
            width: pageWidthPx,
            height: pageHeightPx,
            windowWidth: pageWidthPx,
            windowHeight: pageHeightPx,
            x: 0,
            y: 0,
            scrollX: 0,
            scrollY: 0,
            onclone: (clonedDoc, clonedNode) => {
              clonedDoc.documentElement.style.margin = '0';
              clonedDoc.documentElement.style.padding = '0';
              clonedDoc.documentElement.style.width = `${pageWidthPx}px`;
              clonedDoc.documentElement.style.height = `${pageHeightPx}px`;
              clonedDoc.documentElement.style.overflow = 'hidden';

              clonedDoc.body.style.margin = '0';
              clonedDoc.body.style.padding = '0';
              clonedDoc.body.style.width = `${pageWidthPx}px`;
              clonedDoc.body.style.height = `${pageHeightPx}px`;
              clonedDoc.body.style.background = '#ffffff';
              clonedDoc.body.style.overflow = 'hidden';

              clonedNode.style.margin = '0';
              clonedNode.style.transform = 'none';
              clonedNode.style.width = `${pageWidthPx}px`;
              clonedNode.style.height = `${pageHeightPx}px`;
              clonedNode.style.border = 'none';
              clonedNode.style.boxShadow = 'none';
              clonedNode.style.boxSizing = 'border-box';

              const fixStyle = clonedDoc.createElement('style');
              fixStyle.textContent = `
                .official-table th,
                .official-table td {
                  overflow-wrap: break-word !important;
                  word-break: normal !important;
                  letter-spacing: 0 !important;
                  line-height: 1.38 !important;
                }
                .official-table--compact {
                  width: 100% !important;
                  max-width: 100% !important;
                  box-sizing: border-box !important;
                }
                .official-table--compact th,
                .official-table--compact td {
                  padding: var(--compact-pad-y, 3.5px) var(--compact-pad-x, 4px) !important;
                  line-height: var(--compact-lh, 1.32) !important;
                  box-sizing: border-box !important;
                }
              `;
              clonedDoc.head.appendChild(fixStyle);
              clonedDoc.body.replaceChildren(clonedNode);
            },
          });
          const imgData = canvas.toDataURL('image/png', 1.0);
          if (i > 0) doc.addPage('a4', isLandscape ? 'landscape' : 'portrait');
          doc.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
        }

        if (window.AndroidBlobBridge?.saveBase64File) {
          const dataUri = doc.output('datauristring');
          const base64 = dataUri.split(',')[1] || '';
          window.AndroidBlobBridge.saveBase64File(base64, pdfFileName, 'application/pdf');
        } else {
          doc.save(pdfFileName);
        }
        setPdfStatus('পিডিএফ ডাউনলোড সম্পন্ন হয়েছে!');
        window.setTimeout(() => setPdfStatus(null), 3200);
      } catch (err) {
        setPdfStatus(
          err instanceof Error ? `পিডিএফ ত্রুটি: ${err.message}` : 'পিডিএফ তৈরি করা যায়নি।'
        );
      } finally {
        setIsExportingPdf(false);
      }
    };

    useImperativeHandle(
      ref,
      () => ({
        exportPdf: handleDownloadPdf,
        printDoc: handlePrint,
      })
    );

    const renderHeaderBlock = () => (
      <div data-measure="doc-header" style={{ display: 'flow-root' }} className="text-slate-950 font-nikosh">
        <OfficialDualLogoHeader
          officer={officer}
          mode={template.kind}
          customSizePx={effLogoPx}
          gapPx={compactSinglePage ? Math.max(6, Math.round(12 * activeScale)) : 12}
          className=""
        >
          <div
            className="text-center"
            style={{
              marginBottom: bsp(5),
              lineHeight: effBodyLh ?? 1.38,
            }}
          >
            {template.govLine && (
              <div style={{ fontSize: `${+(fontPt + 0.5 * activeScale).toFixed(2)}pt` }} className="font-bold">
                {toBnDigits(template.govLine)}
              </div>
            )}
            {template.office1 && (
              <div style={{ fontSize: `${+(fontPt + 2 * activeScale).toFixed(2)}pt` }} className="font-bold">
                {toBnDigits(template.office1)}
              </div>
            )}
            {template.office2 && (
              <div style={{ fontSize: `${+(fontPt + 0.5 * activeScale).toFixed(2)}pt` }} className="font-semibold">
                {toBnDigits(template.office2)}
              </div>
            )}
            {template.office3 && (
              <div style={{ fontSize: `${fontPt}pt` }}>{toBnDigits(template.office3)}</div>
            )}
            {template.reportTitle && (
              <div
                style={{
                  fontSize: `${+(fontPt + 1.5 * activeScale).toFixed(2)}pt`,
                  marginTop: bsp(4),
                }}
                className="font-bold inline-block border-b border-slate-800 px-3 pb-0.5"
              >
                {toBnDigits(template.reportTitle)}
              </div>
            )}
          </div>
        </OfficialDualLogoHeader>

        {!(hideTopMemoRow ?? template.hideTopMemoRow) && (showRecipientBlock || memoNo !== undefined) && (
          <div
            style={{
              fontSize: `${fontPt}pt`,
              paddingBottom: bsp(3),
              marginBottom: bsp(6),
            }}
            className="flex justify-between items-baseline border-b border-slate-300"
          >
            <div>
              <span className="font-semibold">{template.memoLabel}</span>
              <span>{toBnDigits(memoNoDraft || template.memoPrefix)}</span>
            </div>
            <div>
              <span className="font-semibold">{template.dateLabel} </span>
              <span>{formatBnDate(memoDateDraft)} {template.dateSuffix}</span>
            </div>
          </div>
        )}

        {(subjectResolved || template.subject) && (
          <div
            style={{
              fontSize: `${fontPt}pt`,
              marginBottom: bsp(5),
              lineHeight: effBodyLh ?? 1.38,
            }}
          >
            <span className="font-bold">বিষয়ঃ </span>
            <span>{renderBoxedBn(subjectResolved || template.subject)}</span>
          </div>
        )}

        {showIntroBlock && (introResolved || template.introText) && (
          <div
            style={{
              fontSize: `${fontPt}pt`,
              marginBottom: bsp(6),
              lineHeight: effBodyLh ?? 1.38,
            }}
            className="text-justify whitespace-pre-line"
          >
            {renderBoxedBn(introResolved || template.introText)}
          </div>
        )}

        {tableTopHeading && (
          <div
            style={{
              fontSize: `${+(fontPt + 0.5 * activeScale).toFixed(2)}pt`,
              marginBottom: bsp(5),
            }}
            className="text-center font-bold whitespace-nowrap text-slate-950 font-nikosh"
          >
            {toBnDigits(tableTopHeading)}
          </div>
        )}
      </div>
    );

    const renderThead = (isMeasure = false) => (
      <thead {...(isMeasure ? { 'data-measure': 'thead' } : {})}>
        <tr>
          {showSerialCol && (
            <th
              rowSpan={headerStruct.hasTwoHeaderRows ? 2 : 1}
              style={{
                fontSize: `${effectiveTheadTopFontPt}pt`,
                whiteSpace: compactSinglePage ? 'nowrap' : 'pre-line',
                ...(effectiveColWidths ? {} : { width: '36px' }),
              }}
            >
              {serialColLabel}
            </th>
          )}
          {headerStruct.topCells.map((tc, i) => (
            <th
              key={`top-${i}`}
              colSpan={tc.colSpan}
              rowSpan={tc.rowSpan}
              style={{
                fontSize: `${effectiveTheadTopFontPt}pt`,
                whiteSpace: 'pre-line',
              }}
            >
              {renderDocCellText(tc.label)}
            </th>
          ))}
        </tr>
        {headerStruct.hasTwoHeaderRows && (
          <tr>
            {headerStruct.subCells.map((sc, i) => (
              <th
                key={`sub-${sc.key}-${i}`}
                style={{
                  fontSize: `${effectiveTheadSubFontPt}pt`,
                  whiteSpace: compactSinglePage ? 'nowrap' : 'pre-line',
                }}
              >
                {renderDocCellText(sc.label)}
              </th>
            ))}
          </tr>
        )}
      </thead>
    );

    const renderSigBoxElement = (linesText: string) => {
      if (isUnsigned) return null;
      const defaultOfficerSignText = [
        officer.officerName,
        officer.officerDesignation,
        officer.officerPlace,
      ]
        .filter(Boolean)
        .join('\n');

      return (
        <div style={{ width: `${effSigWidth}px` }} className="text-center shrink-0">
          {template.showSignature && sigSrc && (
            <div
              className="flex justify-center items-end"
              style={{ minHeight: `${effSigHeight}px`, marginBottom: bsp(2) }}
            >
              <img
                src={sigSrc}
                alt="স্বাক্ষর"
                crossOrigin="anonymous"
                style={{
                  maxHeight: `${effSigHeight}px`,
                  maxWidth: `${Math.max(115, Math.min(280, Math.round(effSigHeight * 4.4)))}px`,
                  objectFit: 'contain',
                }}
              />
            </div>
          )}
          <div
            className="border-t border-slate-700 font-semibold whitespace-pre-line"
            style={{
              paddingTop: bsp(3),
              lineHeight: effBodyLh ?? 1.28,
            }}
          >
            {toBnDigits(linesText || defaultOfficerSignText)}
          </div>
        </div>
      );
    };

    const renderFooterMainBlock = (isMeasure = false) => {
      const showSigArea = !isUnsigned && showOfficerSignatureBlock;
      const isCopyEnabled = showCopyBlock ?? template.showCopyBlock;
      const effectiveCopyList = (copyListResolved ?? template.copyList ?? '').trim();
      const showCopyArea = Boolean(isCopyEnabled && effectiveCopyList.length > 0);
      const showRecipientArea = Boolean(showRecipientBlock && template.recipientLines.trim());
      const resolvedConditions = (conditionsResolved ?? template.conditionsText ?? '').trim();
      const hasFooterNote = Boolean(template.footerNote?.trim());
      const includeNoteHere = !showCopyArea && hasFooterNote;

      if (!showSigArea && !showRecipientArea && !resolvedConditions && !includeNoteHere) {
        return isMeasure ? <div data-measure="footer-main" /> : null;
      }

      const sigBox = showSigArea ? renderSigBoxElement(template.signLines) : null;
      const recipientBox = showRecipientArea ? (
        <div
          className="text-left whitespace-pre-line max-w-[55%]"
          style={{ lineHeight: effBodyLh ?? 1.38 }}
        >
          <div className="font-semibold">প্রাপক,</div>
          <div className="pl-4">{toBnDigits(template.recipientLines)}</div>
        </div>
      ) : null;
      const sigAndRecipientRow = (recipientBox || sigBox) && (
        <div
          style={{ gap: bsp(18) }}
          className={`flex items-end ${
            recipientBox && sigBox
              ? 'justify-between'
              : sigBox
                ? 'justify-end'
                : 'justify-start'
          }`}
        >
          {recipientBox}
          {sigBox}
        </div>
      );

      return (
        <div
          {...(isMeasure ? { 'data-measure': 'footer-main' } : {})}
          style={{
            fontSize: `${fontPt}pt`,
            marginTop: bsp(12),
            paddingTop: bsp(4),
          }}
          className="font-nikosh text-slate-950"
        >
          {resolvedConditions && (
            <div
              style={{
                marginBottom: bsp(8),
                lineHeight: effBodyLh ?? 1.38,
              }}
              className="text-left whitespace-pre-line"
            >
              {renderBoxedBn(resolvedConditions)}
            </div>
          )}

          {sigAndRecipientRow}

          {includeNoteHere && (
            <div
              style={{
                fontSize: `${Math.max(4.8, +(fontPt - 0.5 * activeScale).toFixed(2))}pt`,
                marginTop: bsp(7),
                paddingTop: bsp(3),
              }}
              className="border-t border-slate-300 text-center text-slate-700"
            >
              {toBnDigits(template.footerNote)}
            </div>
          )}
        </div>
      );
    };

    const renderFooterCopyBlock = (isMeasure = false) => {
      const isCopyEnabled = showCopyBlock ?? template.showCopyBlock;
      const effectiveCopyList = (copyListResolved ?? template.copyList ?? '').trim();
      const showCopyArea = Boolean(isCopyEnabled && effectiveCopyList.length > 0);
      const hasFooterNote = Boolean(template.footerNote?.trim());

      if (!showCopyArea) {
        return isMeasure ? <div data-measure="footer-copy" /> : null;
      }

      const copySigBox =
        !isUnsigned && template.showCopySignature !== false
          ? renderSigBoxElement(template.copySignLines || template.signLines)
          : null;

      const activeMemoNo = memoNoDraft || template.memoPrefix;
      const formattedCopyDate = `${formatBnDate(memoDateDraft)} ${template.dateSuffix}`.trim();
      const customCopyMemo = (copyMemoResolved ?? template.copyMemoText ?? '').trim();
      const resolvedCustomCopyMemo = customCopyMemo
        ? customCopyMemo
            .replace(/\{স্মারক\}/g, activeMemoNo)
            .replace(/\{তারিখ\}/g, formattedCopyDate)
        : '';

      return (
        <div
          {...(isMeasure ? { 'data-measure': 'footer-copy' } : {})}
          style={{
            fontSize: `${fontPt}pt`,
            marginTop: bsp(10),
          }}
          className="font-nikosh text-slate-950"
        >
          <div
            className="text-left"
            style={{
              lineHeight: effBodyLh ?? 1.38,
              display: 'flex',
              flexDirection: 'column',
              gap: bsp(5),
            }}
          >
            {template.showCopyMemo !== false && (
              <div
                style={{ paddingTop: bsp(5), paddingBottom: bsp(2) }}
                className="flex justify-between items-baseline border-t border-slate-300"
              >
                <div>
                  {customCopyMemo ? (
                    <span className="font-semibold">{renderBoxedBn(resolvedCustomCopyMemo)}</span>
                  ) : (
                    <>
                      <span className="font-semibold">{template.memoLabel}</span>
                      <span>{toBnDigits(activeMemoNo)}</span>
                    </>
                  )}
                </div>
                <div>
                  <span className="font-semibold">{template.dateLabel} </span>
                  <span>{copyDateResolved ? renderBoxedBn(copyDateResolved) : formattedCopyDate}</span>
                </div>
              </div>
            )}

            <div>
              <div className="font-bold underline" style={{ marginBottom: bsp(2) }}>
                {toBnDigits(template.copyTitle)}
              </div>
              <ol
                className="list-none pl-1"
                style={{ display: 'flex', flexDirection: 'column', gap: bsp(1.5) }}
              >
                {effectiveCopyList
                  .split('\n')
                  .map((l) => l.trim())
                  .filter(Boolean)
                  .map((line, i) => (
                    <li key={i}>
                      {toBnDigits(i + 1)}। {renderBoxedBn(line)}
                    </li>
                  ))}
              </ol>
            </div>

            {copySigBox && (
              <div className="flex justify-end" style={{ paddingTop: bsp(5) }}>
                {copySigBox}
              </div>
            )}
          </div>

          {hasFooterNote && (
            <div
              style={{
                fontSize: `${Math.max(4.8, +(fontPt - 0.5 * activeScale).toFixed(2))}pt`,
                marginTop: bsp(7),
                paddingTop: bsp(3),
              }}
              className="border-t border-slate-300 text-center text-slate-700"
            >
              {toBnDigits(template.footerNote)}
            </div>
          )}
        </div>
      );
    };

    const renderZeroAllocationBlock = (isMeasure = false) => {
      if (!zeroAllocationCategories || zeroAllocationCategories.length === 0) return null;
      return (
        <div
          {...(isMeasure ? { 'data-measure': 'zero-alloc' } : {})}
          style={{ fontSize: `${fontPt}pt` }}
          className="mt-2.5 text-left leading-snug text-slate-950 font-nikosh"
        >
          <div className="font-bold underline mb-0.5">
            {toBnDigits(zeroAllocationTitle || 'বরাদ্দ শূন্য')}
          </div>
          <div>
            {zeroAllocationCategories
              .map((name, idx) => `${toBnDigits(idx + 1)}। ${toBnDigits(name)}`)
              .join(',  ')}
          </div>
        </div>
      );
    };

    const renderExtrasSection = (isMeasure = false) => {
      const hasSecondary = Boolean(secondarySection);
      const hasKpis = Boolean(kpiBoxes && kpiBoxes.length > 0);
      const hasBanner = Boolean(bannerNote);
      if (!hasSecondary && !hasKpis && !hasBanner) return null;

      return (
        <div {...(isMeasure ? { 'data-measure': 'secondary' } : {})} className="mt-3 space-y-3">
          {hasBanner && (
            <div
              style={{ fontSize: `${fontPt}pt` }}
              className="border border-slate-400 bg-slate-50 px-3 py-1.5 font-bold text-slate-900 rounded"
            >
              {toBnDigits(bannerNote)}
            </div>
          )}

          {secondarySection && (
            <div>
              <div style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1 text-slate-900">
                {toBnDigits(secondarySection.title)}
              </div>
              <table className="official-table" style={{ fontSize: `${Math.max(6.5, tableFontPt)}pt` }}>
                <thead>
                  <tr>
                    <th style={{ width: '36px' }}>ক্রমিক</th>
                    {secondarySection.columns.map((c) => (
                      <th key={c.key}>{toBnDigits(c.label)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {secondarySection.rows.map((r, rIdx) => (
                    <tr key={r.id}>
                      <td className="text-center">{toBnDigits(rIdx + 1)}</td>
                      {secondarySection.columns.map((c) => (
                        <td
                          key={c.key}
                          className={
                            c.align === 'right'
                              ? 'text-right'
                              : c.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }
                          style={{ whiteSpace: 'pre-line' }}
                        >
                          {toBnDigits(r.cells[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {hasKpis && kpiBoxes && (
            <div>
              <div style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1.5 text-slate-900">
                ৩। যোগফল সারসংক্ষেপ
              </div>
              <div
                className="grid gap-2.5"
                style={{ gridTemplateColumns: `repeat(${Math.min(4, kpiBoxes.length)}, minmax(0, 1fr))` }}
              >
                {kpiBoxes.map((b, i) => (
                  <div
                    key={i}
                    className={`border rounded px-3 py-2 text-center ${
                      b.tone === 'emerald'
                        ? 'border-emerald-700 bg-emerald-50/50 text-emerald-950'
                        : b.tone === 'amber'
                          ? 'border-amber-700 bg-amber-50/50 text-amber-950'
                          : 'border-slate-800 bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div style={{ fontSize: `${Math.max(6, fontPt - 1)}pt` }} className="font-bold">
                      {toBnDigits(b.label)}
                    </div>
                    <div style={{ fontSize: `${fontPt + 2}pt` }} className="font-bold tabular-nums mt-0.5">
                      {toBnDigits(b.value)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      );
    };

    const renderColgroup = () => {
      if (!effectiveColWidths) return null;
      return (
        <colgroup>
          {effectiveColWidths.map((w, idx) => (
            <col key={idx} style={{ width: w }} />
          ))}
        </colgroup>
      );
    };

    const renderTableSlice = (slice: PageSlice) => {
      const sliceRows = rows.slice(slice.rowStart, slice.rowEnd);
      const spans = computeSliceRowSpans(rows, slice.rowStart, slice.rowEnd, effectiveMergeDepth);
      const showBodyTable = sliceRows.length > 0 || slice.showTotalRow;

      if (!showBodyTable) return null;

      return (
        <table
          className={`official-table${compactSinglePage ? ' official-table--compact' : ''}`}
          style={{
            width: '100%',
            fontSize: `${effectiveTableFontPt}pt`,
            ...(effectiveTableLayoutFixed ? { tableLayout: 'fixed' } : {}),
            ...(compactSinglePage
              ? ({
                  '--compact-pad-y': `${compactPadY}px`,
                  '--compact-pad-x': `${compactPadX}px`,
                  '--compact-lh': `${compactLh}`,
                } as React.CSSProperties)
              : {}),
          }}
        >
          {renderColgroup()}
          {renderThead(false)}
          <tbody>
            {sliceRows.map((row, localIdx) => {
              const globalIdx = slice.rowStart + localIdx;
              const isSub = Boolean(row.isSubtotalRow);
              const isBlank = Boolean(row.isBlankInstallmentRow);
              const serialNum =
                isSub || isBlank ? 0 : (globalSerials[globalIdx] ?? globalIdx + 1);
              const serialSpan = isSub
                ? 1
                : serialPerRow
                  ? 1
                  : effectiveMergeDepth > 0
                    ? (spans[localIdx]?.[effectiveMergeDepth - 1] ?? 1)
                    : 1;
              const bgClass = isSub
                ? 'bg-amber-50/85 font-bold text-slate-950'
                : row.highlight === 'excess'
                  ? 'bg-emerald-50/60'
                  : row.highlight === 'deficit'
                    ? 'bg-rose-50/60'
                    : '';

              return (
                <tr
                  key={row.id}
                  className={bgClass}
                  style={isBlank ? { height: '54px' } : undefined}
                >
                  {showSerialCol && serialSpan > 0 && (
                    <td
                      rowSpan={serialSpan > 1 ? serialSpan : undefined}
                      className="text-center font-semibold"
                    >
                      {isSub ? '—' : isBlank || serialNum <= 0 ? '' : toBnDigits(serialNum)}
                    </td>
                  )}
                  {visibleLeaves.map((leaf, leafIdx) => {
                    if (leafIdx < effectiveMergeDepth) {
                      const span = isSub ? 1 : (spans[localIdx]?.[leafIdx] ?? 1);
                      if (span === 0) return null;
                      return (
                        <td
                          key={leaf.key}
                          rowSpan={span > 1 ? span : undefined}
                          className={
                            leaf.align === 'right'
                              ? 'text-right'
                              : leaf.align === 'center'
                                ? 'text-center'
                                : 'text-left'
                          }
                          style={{
                            whiteSpace: 'pre-line',
                            ...(isBlank ? { verticalAlign: 'top' } : {}),
                          }}
                        >
                          {renderDocCellText(row.cells[leaf.key] ?? (isSub || isBlank ? '' : '—'))}
                        </td>
                      );
                    }

                    if (leaf.isSignature) {
                      return (
                        <td
                          key={leaf.key}
                          className="text-center align-middle"
                          style={{
                            minWidth: `${Math.max(isLandscape ? 76 : 56, Math.round(sigHeight * 2.8))}px`,
                            ...(isBlank ? { height: '54px' } : {}),
                          }}
                        >
                          {!isSub && !isBlank && row.hasSignature && template.showSignature && sigSrc ? (
                            <div className="flex justify-center items-center py-0.5">
                              <img
                                src={sigSrc}
                                alt="স্বাক্ষর"
                                crossOrigin="anonymous"
                                style={{
                                  maxHeight: `${sigHeight}px`,
                                  maxWidth: `${Math.max(76, Math.round(sigHeight * 3.1))}px`,
                                  objectFit: 'contain',
                                }}
                              />
                            </div>
                          ) : (
                            <span className="text-slate-300 select-none"> </span>
                          )}
                        </td>
                      );
                    }

                    const wrapCell = shouldWrapLeaf(leaf, leafIdx);
                    return (
                      <td
                        key={leaf.key}
                        className={
                          leaf.align === 'right'
                            ? 'text-right'
                            : leaf.align === 'center'
                              ? 'text-center'
                              : 'text-left'
                        }
                        style={{
                          whiteSpace: wrapCell ? 'pre-line' : 'nowrap',
                          overflowWrap: wrapCell ? 'break-word' : 'normal',
                          wordBreak: 'normal',
                          ...(isBlank ? { height: '54px', verticalAlign: 'top' } : {}),
                        }}
                      >
                        {renderDocCellText(row.cells[leaf.key] ?? (isSub || isBlank ? '' : '—'))}
                      </td>
                    );
                  })}
                </tr>
              );
            })}

            {slice.showTotalRow && totalRow && (
              <tr className="bg-slate-100 font-bold">
                {((showSerialCol ? 1 : 0) + filteredLabelColSpan) > 0 && (
                  <td
                    colSpan={(showSerialCol ? 1 : 0) + Math.max(0, filteredLabelColSpan)}
                    className="text-right"
                  >
                    {toBnDigits(totalRow.label)}
                  </td>
                )}
                {visibleLeaves
                  .slice(Math.max(0, filteredLabelColSpan))
                  .map((leaf) => (
                    <td
                      key={`tot-${leaf.key}`}
                      className={
                        leaf.align === 'right'
                          ? 'text-right'
                          : leaf.align === 'center'
                            ? 'text-center'
                            : 'text-left'
                      }
                      style={{
                        whiteSpace:
                          compactSinglePage ||
                          (!isLandscape &&
                            visibleLeaves.length >= 8 &&
                            (leaf.align === 'right' || leaf.key === 'cards' || leaf.key === 'serial'))
                            ? 'nowrap'
                            : 'pre-line',
                      }}
                    >
                      {renderDocCellText(totalRow.values[leaf.key] ?? '')}
                    </td>
                  ))}
              </tr>
            )}
          </tbody>
        </table>
      );
    };

    const dataRowCount = useMemo(
      () => rows.filter((r) => !r.isSubtotalRow && !r.isBlankInstallmentRow).length,
      [rows]
    );
    const totalVisiblePageCount = pages.length + Math.max(0, leadingPageCount);

    return (
      <div className="space-y-3">
        {!hideDefaultToolbar && (
          <div className="no-print rounded-xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                  <FileText className="h-4 w-4 text-[#E2136E]" />
                  {toBnDigits(template.reportTitle)}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-slate-600">
                  {isLandscape ? 'A4 আড়াআড়ি (Landscape)' : 'A4 লম্বালম্বি (Portrait)'}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold text-slate-600">
                  মোট {toBnDigits(dataRowCount)} সারি · {toBnDigits(totalVisiblePageCount)} পাতা
                </span>
                {summaryText && (
                  <>
                    <span className="text-slate-400">·</span>
                    <span className="font-bold text-[#E2136E]">{toBnDigits(summaryText)}</span>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {onEditTemplate && (
                  <button
                    type="button"
                    onClick={onEditTemplate}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                    <span>টেমপ্লেট এডিট</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={handlePrint}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5 text-slate-700" />
                  <span>প্রিন্ট</span>
                </button>

                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() => void handleDownloadPdf()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-lg bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-60 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{isExportingPdf ? 'তৈরি হচ্ছে...' : 'PDF ডাউনলোড (নিকোশ)'}</span>
                </button>
              </div>
            </div>

            {(onSaveMemo || toolbarExtra) && (
              <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-slate-100">
                {onSaveMemo && (
                  <>
                    <div className="min-w-[200px] flex-1 max-w-xs">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        স্মারক নম্বর (স্বয়ংক্রিয় সেভ)
                      </label>
                      <input
                        type="text"
                        value={memoNoDraft}
                        onChange={(e) => {
                          setMemoNoDraft(e.target.value);
                          onSaveMemo(e.target.value, memoDateDraft);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                    <div className="w-40">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        তারিখ
                      </label>
                      <input
                        type="date"
                        value={memoDateDraft}
                        onChange={(e) => {
                          setMemoDateDraft(e.target.value);
                          onSaveMemo(memoNoDraft, e.target.value);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                  </>
                )}
                {toolbarExtra}
              </div>
            )}
          </div>
        )}

        {pdfStatus && (
          <div className="no-print text-xs font-bold text-[#E2136E] bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2">
            {pdfStatus}
          </div>
        )}

        {/* Offscreen Measurement Container */}
        <div
          ref={measureRootRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-99999px',
            top: 0,
            width: `${contentWidthPx}px`,
            visibility: 'hidden',
            pointerEvents: 'none',
          }}
          className="font-nikosh"
        >
          {renderHeaderBlock()}
          <div
            data-measure="cont-header"
            style={{ fontSize: `${Math.max(6, fontPt - 1)}pt` }}
            className="flex justify-between items-center border-b border-slate-300 pb-1 mb-2 text-slate-600"
          >
            <span className="font-bold text-slate-900">
              {toBnDigits(template.reportTitle)} (চলমান পাতা)
            </span>
            <span>{toBnDigits(template.office1)}</span>
          </div>
          <table
            className={`official-table${compactSinglePage ? ' official-table--compact' : ''}`}
            style={{
              width: `${compactSinglePage ? Math.max(100, contentWidthPx - 1) : contentWidthPx}px`,
              fontSize: `${effectiveTableFontPt}pt`,
              ...(effectiveTableLayoutFixed ? { tableLayout: 'fixed' } : {}),
              ...(compactSinglePage
                ? ({
                    '--compact-pad-y': `${compactPadY}px`,
                    '--compact-pad-x': `${compactPadX}px`,
                    '--compact-lh': `${compactLh}`,
                  } as React.CSSProperties)
                : {}),
            }}
          >
            {renderColgroup()}
            {renderThead(true)}
            <tbody>
              {rows.map((row, idx) => {
                const isBlank = Boolean(row.isBlankInstallmentRow);
                const mSerial = globalSerials[idx] ?? idx + 1;
                return (
                  <tr
                    key={`m-${row.id}`}
                    data-measure-row={idx}
                    className={row.isSubtotalRow ? 'font-bold' : ''}
                    style={isBlank ? { height: '54px' } : undefined}
                  >
                    {showSerialCol && (
                      <td>
                        {row.isSubtotalRow
                          ? '—'
                          : isBlank || mSerial <= 0
                            ? ''
                            : toBnDigits(mSerial)}
                      </td>
                    )}
                    {visibleLeaves.map((leaf, leafIdx) => {
                      const wrapCell = shouldWrapLeaf(leaf, leafIdx);
                      return (
                        <td
                          key={leaf.key}
                          style={{
                            whiteSpace:
                              leafIdx >= effectiveMergeDepth &&
                              !leaf.isSignature &&
                              !wrapCell
                                ? 'nowrap'
                                : 'pre-line',
                            overflowWrap: wrapCell ? 'break-word' : 'normal',
                            wordBreak: 'normal',
                            ...(isBlank ? { height: '54px', verticalAlign: 'top' } : {}),
                            ...(leaf.isSignature
                              ? {
                                  minWidth: `${Math.max(isLandscape ? 76 : 56, Math.round(sigHeight * 2.8))}px`,
                                }
                              : {}),
                          }}
                        >
                          {leafIdx < effectiveMergeDepth && !row.isSubtotalRow ? (
                            ' '
                          ) : leaf.isSignature ? (
                            !row.isSubtotalRow && !isBlank && row.hasSignature && template.showSignature && sigSrc ? (
                              <div style={{ height: `${sigHeight + 4}px` }} />
                            ) : (
                              ' '
                            )
                          ) : (
                            renderDocCellText(row.cells[leaf.key] ?? (row.isSubtotalRow || isBlank ? '' : '—'))
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {totalRow && (
                <tr data-measure="total-row">
                  {((showSerialCol ? 1 : 0) + filteredLabelColSpan) > 0 && (
                    <td colSpan={(showSerialCol ? 1 : 0) + Math.max(0, filteredLabelColSpan)}>
                      {totalRow.label}
                    </td>
                  )}
                  {visibleLeaves.slice(Math.max(0, filteredLabelColSpan)).map((leaf) => (
                    <td
                      key={leaf.key}
                      style={{
                        whiteSpace:
                          compactSinglePage ||
                          (!isLandscape &&
                            visibleLeaves.length >= 8 &&
                            (leaf.align === 'right' || leaf.key === 'cards' || leaf.key === 'serial'))
                            ? 'nowrap'
                            : 'pre-line',
                      }}
                    >
                      {renderDocCellText(totalRow.values[leaf.key] ?? '')}
                    </td>
                  ))}
                </tr>
              )}
            </tbody>
          </table>
          {uniqueMergedCells.length > 0 && (
            <table
              className={`official-table${compactSinglePage ? ' official-table--compact' : ''}`}
              style={{
                width: `${contentWidthPx}px`,
                fontSize: `${Math.max(6.5, tableFontPt)}pt`,
                ...(tableLayoutFixed && resolvedColWidths ? { tableLayout: 'fixed' } : {}),
              }}
            >
              {renderColgroup()}
              <tbody>
                {uniqueMergedCells.map((item, mIdx) => (
                  <tr key={`mm-${mIdx}`}>
                    {showSerialCol && <td> </td>}
                    {visibleLeaves.map((leaf, leafIdx) => (
                      <td
                        key={leaf.key}
                        style={{ whiteSpace: 'pre-line' }}
                        {...(leafIdx === item.colIdx
                          ? { 'data-measure-merged': `${item.colIdx}::${item.text}` }
                          : {})}
                      >
                        {leafIdx === item.colIdx ? renderDocCellText(item.text) : ' '}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tableLegendNote && (
            <div
              data-measure="table-legend"
              style={{ fontSize: `${Math.max(6, effectiveTableFontPt - 0.5)}pt` }}
              className="mt-1 pt-1 border-t border-slate-300 text-slate-700 leading-tight font-semibold"
            >
              {toBnDigits(tableLegendNote)}
            </div>
          )}
          {renderZeroAllocationBlock(true)}
          {renderExtrasSection(true)}
          {renderFooterMainBlock(true)}
          {renderFooterCopyBlock(true)}
          <div
            data-measure="page-footer"
            style={{ fontSize: `${Math.max(6, fontPt - 1.5)}pt` }}
            className="pt-1.5 border-t border-slate-200 flex justify-between items-center text-slate-500 shrink-0"
          >
            <span>{toBnDigits(template.office1)}, {toBnDigits(template.office2)}</span>
            <span className="font-semibold text-slate-700">পৃষ্ঠা ১ / ১</span>
          </div>
        </div>

        {/* Rendered Visible Paginated A4 Sheets */}
        <ReportZoomFrame naturalWidthPx={pageWidthPx} zoomPct={FIXED_REPORT_ZOOM_PCT}>
          <div
            ref={pagesContainerRef}
            className="official-print-pages-host flex flex-col items-center gap-6"
            style={{ width: `${pageWidthPx}px` }}
          >
            {leadingPages}
            {pages.map((slice) => (
              <div
                key={slice.pageNumber}
                className={`official-a4-page ${
                  isLandscape ? 'official-a4-page--landscape' : 'official-a4-page--portrait'
                } bg-white border border-slate-300 shadow-sm font-nikosh flex flex-col justify-between shrink-0`}
                style={{
                  width: `${pageWidthPx}px`,
                  height: `${pageHeightPx}px`,
                  paddingTop: `${padTopPx}px`,
                  paddingRight: `${padRightPx}px`,
                  paddingBottom: `${padBottomPx}px`,
                  paddingLeft: `${padLeftPx}px`,
                  boxSizing: 'border-box',
                }}
              >
                <div
                  data-page-body={slice.pageNumber}
                  className={`min-h-0 flex-1 overflow-hidden ${compactSinglePage ? 'pb-2' : 'pb-3'}`}
                >
                  <div
                    data-page-content={slice.pageNumber}
                    style={compactSinglePage ? { paddingRight: '1px', boxSizing: 'border-box' } : undefined}
                  >
                    {slice.hasDocHeader ? (
                      renderHeaderBlock()
                    ) : (
                      <div
                        style={{ fontSize: `${Math.max(6, fontPt - 1)}pt` }}
                        className="flex justify-between items-center border-b border-slate-300 pb-1 mb-2 text-slate-600"
                      >
                        <span className="font-bold text-slate-900">
                          {toBnDigits(template.reportTitle)} (চলমান পাতা)
                        </span>
                        <span>{toBnDigits(template.office1)}</span>
                      </div>
                    )}

                    {rows.length === 0 && !totalRow && (!zeroAllocationCategories || zeroAllocationCategories.length === 0) ? (
                      <div className="border border-dashed border-slate-300 rounded-lg py-10 text-center text-xs text-slate-500">
                        নির্বাচিত শর্ত অনুযায়ী এই রেজিস্টার/রিপোর্টে কোনো তথ্য পাওয়া যায়নি।
                      </div>
                    ) : (
                      <>
                        {renderTableSlice(slice)}
                        {tableLegendNote && (slice.rowEnd > slice.rowStart || slice.showTotalRow) && (
                          <div
                            style={{ fontSize: `${Math.max(6, effectiveTableFontPt - 0.5)}pt` }}
                            className="mt-1 pt-1 border-t border-slate-300 text-slate-700 leading-tight font-semibold"
                          >
                            {toBnDigits(tableLegendNote)}
                          </div>
                        )}
                      </>
                    )}

                    {(slice.showTotalRow || slice.showFooterMain || (rows.length === 0 && slice.hasDocHeader)) &&
                      renderZeroAllocationBlock(false)}
                    {slice.showSecondaryOnPage && renderExtrasSection(false)}
                    {slice.showFooterMain && renderFooterMainBlock(false)}
                    {slice.showFooterCopy && renderFooterCopyBlock(false)}
                  </div>
                </div>

                <div
                  style={{
                    fontSize: `${Math.max(4.8, +((fontPt - 1.5 * activeScale)).toFixed(2))}pt`,
                    paddingTop: bsp(5),
                  }}
                  className="border-t border-slate-200 flex justify-between items-center text-slate-500 shrink-0 bg-white"
                >
                  <span>{toBnDigits(template.office1)}, {toBnDigits(template.office2)}</span>
                  <span className="font-semibold text-slate-700">
                    পৃষ্ঠা {toBnDigits(slice.pageNumber)} / {toBnDigits(pages.length)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </ReportZoomFrame>
      </div>
    );
  }
);

OfficialA4Document.displayName = 'OfficialA4Document';
