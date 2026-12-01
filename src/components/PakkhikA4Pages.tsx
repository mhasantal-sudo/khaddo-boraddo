import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LsdCommodity } from '../types/allocation';
import { formatBnDate, formatBnQty, toBnDigits } from '../shared/bnUtils';
import type { FrozenPakkhikPayload } from '../shared/officialArchiveUtils';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';

const MM_TO_PX = 96 / 25.4;

function clampMm(val: number | undefined, fallback: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(4, Math.min(35, n));
}

function pad2Bn(n: number): string {
  return toBnDigits(String(n).padStart(2, '0'));
}

type FlatCommodityRow =
  | {
      kind: 'sector-header';
      id: string;
      commodity: LsdCommodity;
      sectorLabel: string;
    }
  | {
      kind: 'item';
      id: string;
      commodity: LsdCommodity;
      sectorLabel: string;
      serial: number;
      godownNo: string;
      khamarNo: string;
      recordBags: number;
      recordQty: number;
      verifiedBags: number;
      verifiedQty: number;
      shortfallQty: number;
      comment: string;
    }
  | {
      kind: 'subtotal';
      id: string;
      commodity: LsdCommodity;
      sectorLabel: string;
      recordBags: number;
      recordQty: number;
      verifiedBags: number;
      verifiedQty: number;
      shortfallQty: number;
    }
  | {
      kind: 'commodity-total';
      id: string;
      commodity: LsdCommodity;
      recordBags: number;
      recordQty: number;
      verifiedBags: number;
      verifiedQty: number;
      shortfallQty: number;
    };

type PageBlock =
  | {
      kind: 'commodity-table';
      commodity: LsdCommodity;
      continued: boolean;
      continuedSectorLabel?: string;
      rows: FlatCommodityRow[];
    }
  | { kind: 'combined-table' }
  | { kind: 'bag-table' }
  | { kind: 'footer-sig' }
  | { kind: 'footer-copy' };

interface PaginatedPage {
  pageNumber: number;
  hasDocHeader: boolean;
  blocks: PageBlock[];
}

export interface PakkhikA4PagesProps {
  data: FrozenPakkhikPayload;
  zoomPct?: number;
  pagesContainerRef?: React.RefObject<HTMLDivElement | null>;
  onPageCountChange?: (count: number) => void;
}

export const PakkhikA4Pages: React.FC<PakkhikA4PagesProps> = ({
  data,
  zoomPct = FIXED_REPORT_ZOOM_PCT,
  pagesContainerRef,
  onPageCountChange,
}) => {
  const { template, officer, lsdSettings, memoNo, inspectionBookNo, reportData } = data;

  const resolveTokens = (raw: string) =>
    (raw || '')
      .replace(/\{তারিখ\}/g, formatBnDate(reportData.reportDate))
      .replace(/\{পক্ষ\}/g, reportData.pakkhikLabel)
      .replace(/\{সময়কাল\}/g, reportData.periodLineText)
      .replace(/\{পরিদর্শন_বহি\}/g, toBnDigits(inspectionBookNo || '১'))
      .replace(/\{স্মারক\}/g, toBnDigits(memoNo || template.memoPrefix))
      .replace(/\{এলএসডি\}/g, lsdSettings.lsdName || 'শিকারপুর এলএসডি');

  const resolvedSubject = resolveTokens(template.subject);
  const resolvedSource = resolveTokens(
    template.conditionsText?.trim() || lsdSettings.referenceSourceLine
  );
  const resolvedIntro = resolveTokens(template.introText);

  const isLandscape = template.orientation === 'landscape';
  const pageWidthPx = isLandscape ? 1123 : 794;
  const pageHeightPx = isLandscape ? 794 : 1123;
  const padTopPx = Math.round(clampMm(template.marginTopMm, 10) * MM_TO_PX);
  const padRightPx = Math.round(clampMm(template.marginRightMm, 10) * MM_TO_PX);
  const padBottomPx = Math.round(clampMm(template.marginBottomMm, 10) * MM_TO_PX);
  const padLeftPx = Math.round(clampMm(template.marginLeftMm, 10) * MM_TO_PX);
  const contentWidthPx = pageWidthPx - padLeftPx - padRightPx;

  const baseFontPt = Math.max(7, Math.min(15, Number(template.fontSizePt) || 10));
  const reportScale = Math.max(70, Math.min(150, officer.reportFontScale ?? 100)) / 100;
  const tableScale = Math.max(70, Math.min(150, officer.tableFontScale ?? 100)) / 100;
  const fontPt = Math.max(6, Math.min(18, Math.round(baseFontPt * reportScale * 10) / 10));
  const tableFontPt = Math.max(
    6,
    Math.min(18, Math.round(Math.max(6.5, baseFontPt - 0.5) * tableScale * 10) / 10)
  );
  const sigHeight = Math.max(20, Math.min(90, Number(template.signatureHeightPx) || 38));
  const sigSrc = (officer.signatureImageUrl || '').trim();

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

  const flatCommodityRows = useMemo<FlatCommodityRow[]>(() => {
    const out: FlatCommodityRow[] = [];
    for (const sec of reportData.commoditySections) {
      for (const grp of sec.groups) {
        out.push({
          kind: 'sector-header',
          id: `sh-${sec.commodity}-${grp.sectorLabel}`,
          commodity: sec.commodity,
          sectorLabel: grp.sectorLabel,
        });
        for (const r of grp.rows) {
          out.push({
            kind: 'item',
            id: `it-${sec.commodity}-${grp.sectorLabel}-${r.serial}-${r.khamarNo}`,
            commodity: sec.commodity,
            sectorLabel: grp.sectorLabel,
            serial: r.serial,
            godownNo: r.godownNo,
            khamarNo: r.khamarNo,
            recordBags: r.recordBags,
            recordQty: r.recordQty,
            verifiedBags: r.verifiedBags,
            verifiedQty: r.verifiedQty,
            shortfallQty: r.shortfallQty,
            comment: r.comment,
          });
        }
        out.push({
          kind: 'subtotal',
          id: `st-${sec.commodity}-${grp.sectorLabel}`,
          commodity: sec.commodity,
          sectorLabel: grp.sectorLabel,
          recordBags: grp.subRecordBags,
          recordQty: grp.subRecordQty,
          verifiedBags: grp.subVerifiedBags,
          verifiedQty: grp.subVerifiedQty,
          shortfallQty: grp.subShortfallQty,
        });
      }
      out.push({
        kind: 'commodity-total',
        id: `ct-${sec.commodity}`,
        commodity: sec.commodity,
        recordBags: sec.totalRecordBags,
        recordQty: sec.totalRecordQty,
        verifiedBags: sec.totalVerifiedBags,
        verifiedQty: sec.totalVerifiedQty,
        shortfallQty: sec.totalShortfallQty,
      });
    }
    return out;
  }, [reportData]);

  const copyLines = useMemo(
    () =>
      (template.copyList || '')
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean),
    [template.copyList]
  );
  const hasCopyBlock = Boolean(template.showCopyBlock && copyLines.length > 0);

  const measureRootRef = useRef<HTMLDivElement>(null);
  const localPagesHostRef = useRef<HTMLDivElement>(null);
  const overflowFixCountRef = useRef<number>(0);

  const setPagesHostRef = (node: HTMLDivElement | null) => {
    localPagesHostRef.current = node;
    if (pagesContainerRef) {
      (pagesContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    }
  };

  const [pages, setPages] = useState<PaginatedPage[]>([
    {
      pageNumber: 1,
      hasDocHeader: true,
      blocks: [
        ...(reportData.commoditySections.length > 0
          ? [
              {
                kind: 'commodity-table' as const,
                commodity: reportData.commoditySections[0].commodity,
                continued: false,
                rows: flatCommodityRows,
              },
            ]
          : []),
        { kind: 'combined-table' },
        { kind: 'bag-table' },
        { kind: 'footer-sig' },
        ...(hasCopyBlock ? [{ kind: 'footer-copy' as const }] : []),
      ],
    },
  ]);

  useLayoutEffect(() => {
    const root = measureRootRef.current;
    if (!root) return;

    const outerH = (sel: string, fallback = 0) => {
      const el = root.querySelector(sel) as HTMLElement | null;
      if (!el) return fallback;
      const rect = el.getBoundingClientRect();
      const cs = window.getComputedStyle(el);
      const mt = parseFloat(cs.marginTop || '0') || 0;
      const mb = parseFloat(cs.marginBottom || '0') || 0;
      return Math.ceil(rect.height + mt + mb);
    };

    overflowFixCountRef.current = 0;

    const docHeaderH = outerH('[data-m="doc-header"]', 230);
    const contTableTitleH = outerH('[data-m="cont-table-title"]', 22);
    const theadH = outerH('[data-m="commodity-thead"]', 62) + contTableTitleH;
    const contLabelH = 26;
    const combinedH = outerH('[data-m="combined-table"]', 120) + 6;
    const bagH = outerH('[data-m="bag-table"]', 110) + 6;
    const footerSigH = outerH('[data-m="footer-sig"]', 90) + 4;
    const footerCopyH = hasCopyBlock ? outerH('[data-m="footer-copy"]', 150) + 4 : 0;
    const pageFooterH = outerH('[data-m="page-footer"]', 26) + 8;

    const totalAvailH = Math.max(200, pageHeightPx - padTopPx - padBottomPx - pageFooterH - 22);

    const rowHeights = new Map<string, number>();
    root.querySelectorAll('[data-m-row]').forEach((el) => {
      const key = el.getAttribute('data-m-row') || '';
      rowHeights.set(key, Math.ceil(el.getBoundingClientRect().height));
    });

    const builtPages: PaginatedPage[] = [];
    let curPageNum = 1;
    let curHasDocHeader = true;
    let curUsed = docHeaderH;
    let curBlocks: PageBlock[] = [];
    const curLimit = totalAvailH;

    const flushPage = () => {
      builtPages.push({
        pageNumber: curPageNum,
        hasDocHeader: curHasDocHeader,
        blocks: curBlocks,
      });
      curPageNum += 1;
      curHasDocHeader = false;
      curUsed = 0;
      curBlocks = [];
    };

    const commoditiesInOrder = reportData.commoditySections.map((s) => s.commodity);
    for (const commodity of commoditiesInOrder) {
      const cRows = flatCommodityRows.filter((r) => r.commodity === commodity);
      let idx = 0;
      let isCont = false;
      let activeSectorLabel = '';

      while (idx < cRows.length) {
        const headerNeed = theadH + (isCont ? contLabelH : 0);
        const firstRowH = rowHeights.get(cRows[idx].id) || 26;
        if (curUsed + headerNeed + firstRowH > curLimit && curUsed > 0) {
          flushPage();
          continue;
        }

        curUsed += headerNeed;
        const sliceRows: FlatCommodityRow[] = [];
        const startedContSector =
          isCont && cRows[idx].kind !== 'sector-header' ? activeSectorLabel : undefined;

        while (idx < cRows.length) {
          const row = cRows[idx];
          const rh = rowHeights.get(row.id) || 26;
          if (sliceRows.length > 0 && curUsed + rh > curLimit) {
            break;
          }
          if (row.kind === 'sector-header') {
            activeSectorLabel = row.sectorLabel;
          }
          sliceRows.push(row);
          curUsed += rh;
          idx += 1;
        }

        curBlocks.push({
          kind: 'commodity-table',
          commodity,
          continued: isCont,
          continuedSectorLabel: startedContSector,
          rows: sliceRows,
        });
        curUsed += 10;
        isCont = true;

        if (idx < cRows.length) {
          flushPage();
        }
      }
    }

    if (reportData.commoditySections.length > 0) {
      if (curUsed + combinedH > curLimit && curBlocks.length > 0) {
        flushPage();
      }
      curBlocks.push({ kind: 'combined-table' });
      curUsed += combinedH;
    }

    if (reportData.bagSummaryRows.length > 0) {
      if (curUsed + bagH > curLimit && curBlocks.length > 0) {
        flushPage();
      }
      curBlocks.push({ kind: 'bag-table' });
      curUsed += bagH;
    }

    if (curUsed + footerSigH > curLimit && curBlocks.length > 0) {
      flushPage();
    }
    curBlocks.push({ kind: 'footer-sig' });
    curUsed += footerSigH;

    if (hasCopyBlock) {
      if (curUsed + footerCopyH > curLimit && curBlocks.length > 0) {
        flushPage();
      }
      curBlocks.push({ kind: 'footer-copy' });
      curUsed += footerCopyH;
    }

    if (curBlocks.length > 0) {
      builtPages.push({
        pageNumber: curPageNum,
        hasDocHeader: curHasDocHeader,
        blocks: curBlocks,
      });
    }

    setPages(builtPages);
  }, [
    reportData,
    flatCommodityRows,
    hasCopyBlock,
    pageHeightPx,
    padTopPx,
    padBottomPx,
    contentWidthPx,
    fontPt,
    tableFontPt,
    sigHeight,
    memoNo,
    inspectionBookNo,
    template,
    fontReadyTick,
  ]);

  useLayoutEffect(() => {
    const host = localPagesHostRef.current;
    if (!host || pages.length === 0) return;
    if (overflowFixCountRef.current >= 24) return;

    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const page = pages[pIdx];
      const bodyEl = host.querySelector(`[data-pakkhik-body="${page.pageNumber}"]`) as HTMLElement | null;
      const contentEl = host.querySelector(`[data-pakkhik-content="${page.pageNumber}"]`) as HTMLElement | null;
      if (!bodyEl || !contentEl) continue;

      const bodyPadBottom = parseFloat(window.getComputedStyle(bodyEl).paddingBottom || '0') || 0;
      const maxAllowedH = bodyEl.clientHeight - bodyPadBottom - 6;
      if (maxAllowedH <= 40 || contentEl.offsetHeight <= maxAllowedH) continue;

      const nextPages = pages.map((p) => ({
        ...p,
        blocks: p.blocks.map((b) =>
          b.kind === 'commodity-table' ? { ...b, rows: [...b.rows] } : { ...b }
        ),
      }));

      const curBlocks = nextPages[pIdx].blocks;
      if (curBlocks.length > 1) {
        const movedBlock = curBlocks.pop()!;
        if (pIdx + 1 < nextPages.length) {
          nextPages[pIdx + 1].blocks.unshift(movedBlock);
        } else {
          nextPages.push({
            pageNumber: nextPages.length + 1,
            hasDocHeader: false,
            blocks: [movedBlock],
          });
        }
      } else if (
        curBlocks.length === 1 &&
        curBlocks[0].kind === 'commodity-table' &&
        curBlocks[0].rows.length > 1
      ) {
        const tblBlk = curBlocks[0];
        const movedRow = tblBlk.rows.pop()!;
        const nextFirst = pIdx + 1 < nextPages.length ? nextPages[pIdx + 1].blocks[0] : null;
        if (nextFirst && nextFirst.kind === 'commodity-table' && nextFirst.commodity === tblBlk.commodity) {
          nextFirst.rows.unshift(movedRow);
          if (movedRow.kind === 'sector-header') {
            nextFirst.continuedSectorLabel = undefined;
          }
        } else {
          const contSec =
            movedRow.kind === 'item' || movedRow.kind === 'subtotal'
              ? movedRow.sectorLabel
              : undefined;
          const newBlk: PageBlock = {
            kind: 'commodity-table',
            commodity: tblBlk.commodity,
            continued: true,
            continuedSectorLabel: contSec,
            rows: [movedRow],
          };
          if (pIdx + 1 < nextPages.length) {
            nextPages[pIdx + 1].blocks.unshift(newBlk);
          } else {
            nextPages.push({
              pageNumber: nextPages.length + 1,
              hasDocHeader: false,
              blocks: [newBlk],
            });
          }
        }
      } else {
        continue;
      }

      overflowFixCountRef.current += 1;
      setPages(nextPages.map((p, idx) => ({ ...p, pageNumber: idx + 1 })));
      return;
    }
  }, [pages]);

  useEffect(() => {
    onPageCountChange?.(pages.length);
  }, [pages.length, onPageCountChange]);

  const renderDocHeader = (isMeasure = false) => (
    <div {...(isMeasure ? { 'data-m': 'doc-header' } : {})} className="text-slate-950 font-nikosh">
      <OfficialDualLogoHeader officer={officer} mode="report" className="mb-2">
        <div className="text-center leading-snug">
          {template.govLine && (
            <div style={{ fontSize: `${fontPt + 4}pt` }} className="font-bold">
              {toBnDigits(template.govLine)}
            </div>
          )}
          {template.office1 && (
            <div style={{ fontSize: `${fontPt + 2.5}pt` }} className="font-bold">
              {toBnDigits(template.office1)}
            </div>
          )}
          {template.office2 && (
            <div style={{ fontSize: `${fontPt + 0.5}pt` }}>{toBnDigits(template.office2)}।</div>
          )}
          {template.office3 && (
            <div style={{ fontSize: `${fontPt}pt` }}>{toBnDigits(template.office3)}</div>
          )}
        </div>
      </OfficialDualLogoHeader>

      <div
        style={{ fontSize: `${fontPt}pt` }}
        className="flex justify-between items-baseline border-b border-slate-300/70 pb-1.5 mb-2 font-semibold"
      >
        <div>
          <span>{template.memoLabel}</span>
          <span>{toBnDigits(memoNo || template.memoPrefix)}</span>
        </div>
        <div>
          <span>{template.dateLabel} </span>
          <span>
            {formatBnDate(reportData.reportDate)} {template.dateSuffix}
          </span>
        </div>
      </div>

      <div style={{ fontSize: `${fontPt}pt` }} className="space-y-1 text-left leading-snug mb-2">
        {template.recipientLines.trim() && (
          <div>
            <span className="font-bold">প্রাপকঃ </span>
            <span className="whitespace-pre-line">{toBnDigits(template.recipientLines)}</span>
          </div>
        )}
        {resolvedSubject.trim() && (
          <div>
            <span className="font-bold">বিষয়ঃ </span>
            <span className="font-semibold">{toBnDigits(resolvedSubject)}</span>
          </div>
        )}
        {resolvedSource.trim() && (
          <div>
            <span className="font-bold">সূত্রঃ </span>
            <span>{toBnDigits(resolvedSource)}</span>
          </div>
        )}
      </div>

      {resolvedIntro.trim() && (
        <p
          style={{ fontSize: `${fontPt}pt` }}
          className="text-justify leading-relaxed mb-2 whitespace-pre-line"
        >
          {toBnDigits(resolvedIntro)}
        </p>
      )}

      <div
        style={{ fontSize: `${fontPt}pt` }}
        className="flex justify-between items-baseline gap-4 mb-1.5"
      >
        <div>
          <span className="font-bold">পাক্ষিকের সময়কালঃ </span>
          <span>{reportData.periodLineText}</span>
        </div>
        <div className="shrink-0">
          <span className="font-bold">হালনাগাদ মজুদঃ </span>
          <span>{reportData.asOfLineText}</span>
        </div>
      </div>
    </div>
  );

  const renderCommodityTableHeader = (isMeasure = false) => (
    <thead {...(isMeasure ? { 'data-m': 'commodity-thead' } : {})}>
      <tr>
        <th rowSpan={2} style={{ width: '4.5%' }}>ক্রঃ</th>
        <th rowSpan={2} style={{ width: '6%' }}>গোডাউন</th>
        <th rowSpan={2} style={{ width: '18%' }}>খামাল নং</th>
        <th rowSpan={2} style={{ width: '5.5%' }}>পণ্য</th>
        <th colSpan={2}>রেকর্ড সূত্রে মজুদ</th>
        <th colSpan={2}>যাচাই অন্তে প্রাপ্ত মজুদ</th>
        <th colSpan={2}>গরমিল</th>
        <th rowSpan={2} style={{ width: '12.5%' }}>মন্তব্য</th>
      </tr>
      <tr>
        <th style={{ width: '6.5%' }}>বস্তা</th>
        <th style={{ width: '12%' }}>পরিমাণ</th>
        <th style={{ width: '6.5%' }}>বস্তা</th>
        <th style={{ width: '12%' }}>পরিমাণ</th>
        <th style={{ width: '5.5%' }}>বস্তা</th>
        <th style={{ width: '11%' }}>পরিমাণ</th>
      </tr>
    </thead>
  );

  const renderFlatRow = (row: FlatCommodityRow, withMeasureAttr = false) => {
    const mAttr = withMeasureAttr ? { 'data-m-row': row.id } : {};
    if (row.kind === 'sector-header') {
      return (
        <tr key={row.id} {...mAttr} className="bg-slate-50/70">
          <td colSpan={11} className="text-left font-bold px-2">
            খাতঃ {toBnDigits(row.sectorLabel)}
          </td>
        </tr>
      );
    }
    if (row.kind === 'item') {
      return (
        <tr key={row.id} {...mAttr}>
          <td className="text-center tabular-nums whitespace-nowrap">{pad2Bn(row.serial)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.godownNo)}</td>
          <td className="text-center whitespace-pre-line leading-tight">
            {toBnDigits(row.khamarNo)}
          </td>
          <td className="text-center whitespace-nowrap">{row.commodity}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.recordBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.recordQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.verifiedBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.verifiedQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">-</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.shortfallQty)}</td>
          <td className="text-center">{toBnDigits(row.comment)}</td>
        </tr>
      );
    }
    if (row.kind === 'subtotal') {
      return (
        <tr key={row.id} {...mAttr} className="bg-slate-50 font-bold">
          <td colSpan={4} className="text-right pr-2">
            উপ-মোট ({toBnDigits(row.sectorLabel)}) =
          </td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.recordBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.recordQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.verifiedBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.verifiedQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">-</td>
          <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.shortfallQty)}</td>
          <td className="text-center" />
        </tr>
      );
    }
    return (
      <tr key={row.id} {...mAttr} className="bg-slate-100 font-bold">
        <td colSpan={4} className="text-right pr-2">
          মোট ({row.commodity}) =
        </td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.recordBags)}</td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.recordQty)}</td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(row.verifiedBags)}</td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.verifiedQty)}</td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">-</td>
        <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(row.shortfallQty)}</td>
        <td className="text-center" />
      </tr>
    );
  };

  const renderCombinedTable = (isMeasure = false) => (
    <div {...(isMeasure ? { 'data-m': 'combined-table' } : {})} className="mt-2.5">
      <div style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1">
        (সকল শস্যের সমন্বিত যোগফল)
      </div>
      <table
        className="official-table"
        style={{ fontSize: `${tableFontPt}pt`, tableLayout: 'fixed' }}
      >
        <thead>
          <tr>
            <th rowSpan={2} style={{ width: '23%' }}>শস্যের বিবরণ</th>
            <th colSpan={2}>রেকর্ড সূত্রে মজুদ</th>
            <th colSpan={2}>যাচাই অন্তে প্রাপ্ত মজুদ</th>
            <th colSpan={2}>গরমিল</th>
            <th rowSpan={2} style={{ width: '10%' }}>মন্তব্য</th>
          </tr>
          <tr>
            <th style={{ width: '8%' }}>বস্তা</th>
            <th style={{ width: '15%' }}>পরিমাণ (মে.টন)</th>
            <th style={{ width: '8%' }}>বস্তা</th>
            <th style={{ width: '15%' }}>পরিমাণ (মে.টন)</th>
            <th style={{ width: '7%' }}>বস্তা</th>
            <th style={{ width: '14%' }}>পরিমাণ (মে.টন)</th>
          </tr>
        </thead>
        <tbody>
          {reportData.commoditySections.map((sec) => (
            <tr key={`comb-${sec.commodity}`}>
              <td className="text-left font-semibold pl-2">মোট {sec.commodity}</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(sec.totalRecordBags)}</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(sec.totalRecordQty)}</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">{toBnDigits(sec.totalVerifiedBags)}</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(sec.totalVerifiedQty)}</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">-</td>
              <td className="text-center tabular-nums whitespace-nowrap px-1">{formatBnQty(sec.totalShortfallQty)}</td>
              <td className="text-center">-</td>
            </tr>
          ))}
          <tr className="bg-slate-100 font-bold">
            <td className="text-right pr-2">সকল শস্যের সমন্বিত সর্বমোট =</td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">
              {toBnDigits(reportData.grandTotals.recordBags)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">
              {formatBnQty(reportData.grandTotals.recordQty)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">
              {toBnDigits(reportData.grandTotals.verifiedBags)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">
              {formatBnQty(reportData.grandTotals.verifiedQty)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">-</td>
            <td className="text-center tabular-nums whitespace-nowrap px-1">
              {formatBnQty(reportData.grandTotals.shortfallQty)}
            </td>
            <td className="text-center" />
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderBagSummaryTable = (isMeasure = false) => (
    <div {...(isMeasure ? { 'data-m': 'bag-table' } : {})} className="mt-3">
      <div style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1">
        (বস্তা)
      </div>
      <table
        className="official-table"
        style={{ fontSize: `${tableFontPt}pt`, tableLayout: 'fixed' }}
      >
        <thead>
          <tr>
            <th style={{ width: '10%' }}>ক্রঃ নং</th>
            <th style={{ width: '16%' }}>গোডাউন নং</th>
            <th style={{ width: '32%' }}>বস্তার ধরন</th>
            <th style={{ width: '21%' }}>রেকর্ড বস্তা</th>
            <th style={{ width: '21%' }}>যাচাই অন্তে প্রাপ্ত বস্তা</th>
          </tr>
        </thead>
        <tbody>
          {reportData.bagSummaryRows.map((b) => (
            <tr key={`bag-${b.serial}-${b.godownNo}-${b.bagTypeLabel}`}>
              <td className="text-center tabular-nums">{pad2Bn(b.serial)}</td>
              <td className="text-center tabular-nums">{toBnDigits(b.godownNo)}</td>
              <td className="text-center">{b.bagTypeLabel}</td>
              <td className="text-center tabular-nums">{toBnDigits(b.recordBags)}</td>
              <td className="text-center tabular-nums">{toBnDigits(b.verifiedBags)}</td>
            </tr>
          ))}
          <tr className="bg-slate-100 font-bold">
            <td colSpan={3} className="text-right pr-3">
              মোট =
            </td>
            <td className="text-center tabular-nums">{toBnDigits(reportData.bagTotalRecord)}</td>
            <td className="text-center tabular-nums">{toBnDigits(reportData.bagTotalVerified)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderSigBox = (linesText: string) => (
    <div className="w-60 text-center shrink-0">
      {template.showSignature && sigSrc && (
        <div className="flex justify-center items-end mb-0.5" style={{ minHeight: `${sigHeight}px` }}>
          <img
            src={sigSrc}
            alt="স্বাক্ষর"
            crossOrigin="anonymous"
            style={{
              maxHeight: `${sigHeight}px`,
              maxWidth: '220px',
              objectFit: 'contain',
            }}
          />
        </div>
      )}
      <div className="whitespace-pre-line font-semibold leading-tight">
        {toBnDigits(linesText)}
      </div>
    </div>
  );

  const defaultOfficer = [
    officer.officerName,
    officer.officerDesignation,
    officer.officerPlace,
  ]
    .filter(Boolean)
    .join('\n');
  const mainSignText = template.signLines.trim() || defaultOfficer;
  const copySignText =
    template.copySignLines.trim() ||
    [officer.officerDesignation, officer.officerPlace].filter(Boolean).join('\n');

  const activeMemo = memoNo || template.memoPrefix;
  const copyMemoStr = (template.copyMemoText || '').trim()
    ? resolveTokens(template.copyMemoText)
    : `${template.memoLabel}${toBnDigits(activeMemo)}`;

  const renderFooterSigBlock = (isMeasure = false) => (
    <div
      {...(isMeasure ? { 'data-m': 'footer-sig' } : {})}
      style={{ fontSize: `${fontPt}pt` }}
      className="mt-4 font-nikosh text-slate-950"
    >
      <div className="flex justify-end">{renderSigBox(mainSignText)}</div>
    </div>
  );

  const renderFooterCopyBlock = (isMeasure = false) => {
    if (!hasCopyBlock) return null;
    return (
      <div
        {...(isMeasure ? { 'data-m': 'footer-copy' } : {})}
        style={{ fontSize: `${fontPt}pt` }}
        className="mt-3.5 space-y-2.5 pt-1.5 font-nikosh text-slate-950"
      >
        {template.showCopyMemo !== false && (
          <div className="flex justify-between items-baseline border-t border-slate-300 pt-1.5">
            <div>{toBnDigits(copyMemoStr)}</div>
            <div>
              {template.dateLabel} {formatBnDate(reportData.reportDate)} {template.dateSuffix}
            </div>
          </div>
        )}

        <div>
          <div className="font-bold mb-1">{toBnDigits(template.copyTitle || 'অনুলিপিঃ')}</div>
          <ol className="list-none space-y-0.5 pl-1">
            {copyLines.map((line, i) => (
              <li key={i}>
                {toBnDigits(i + 1)}। {toBnDigits(resolveTokens(line))}
              </li>
            ))}
          </ol>
        </div>

        {template.showCopySignature !== false && (
          <div className="flex justify-end pt-1.5">{renderSigBox(copySignText)}</div>
        )}
      </div>
    );
  };

  return (
    <>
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
        {renderDocHeader(true)}
        <div data-m="cont-table-title" style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1">
          (চাল) — পূর্বপৃষ্ঠার পর
        </div>
        <table
          className="official-table"
          style={{ width: `${contentWidthPx}px`, fontSize: `${tableFontPt}pt`, tableLayout: 'fixed' }}
        >
          {renderCommodityTableHeader(true)}
          <tbody>{flatCommodityRows.map((r) => renderFlatRow(r, true))}</tbody>
        </table>
        {renderCombinedTable(true)}
        {renderBagSummaryTable(true)}
        {renderFooterSigBlock(true)}
        {renderFooterCopyBlock(true)}
        <div
          data-m="page-footer"
          style={{ fontSize: `${Math.max(7.5, fontPt - 1.5)}pt` }}
          className="pt-1 border-t border-slate-200 flex justify-between items-center text-slate-500"
        >
          <span>{lsdSettings.lsdName}</span>
          <span>পৃষ্ঠা ১ / ১</span>
        </div>
      </div>

      {/* Visible A4 Pages */}
      <ReportZoomFrame naturalWidthPx={pageWidthPx} zoomPct={zoomPct}>
        <div
          ref={setPagesHostRef}
          className="official-print-pages-host flex flex-col items-center gap-6"
          style={{ width: `${pageWidthPx}px` }}
        >
          {pages.map((page) => (
            <div
              key={page.pageNumber}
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
                data-pakkhik-body={page.pageNumber}
                className="min-h-0 flex-1 overflow-hidden pb-2.5"
              >
                <div data-pakkhik-content={page.pageNumber}>
                  {page.hasDocHeader && renderDocHeader(false)}

                  {reportData.commoditySections.length === 0 && page.hasDocHeader && (
                    <div className="border border-dashed border-slate-300 rounded-lg py-10 text-center text-xs text-slate-500 my-3">
                      নির্বাচিত তারিখ ({formatBnDate(reportData.reportDate)}) অনুযায়ী কোনো এলএসডি মজুদ পাওয়া যায়নি।
                    </div>
                  )}

                  {page.blocks.map((blk, bIdx) => {
                    if (blk.kind === 'commodity-table') {
                      return (
                        <div key={`blk-c-${bIdx}`} className="mb-2">
                          <div style={{ fontSize: `${fontPt}pt` }} className="font-bold mb-1">
                            ({blk.commodity}){blk.continued ? ' — পূর্বপৃষ্ঠার পর' : ''}
                          </div>
                          <table
                            className="official-table"
                            style={{
                              fontSize: `${tableFontPt}pt`,
                              tableLayout: 'fixed',
                            }}
                          >
                            {renderCommodityTableHeader(false)}
                            <tbody>
                              {blk.continuedSectorLabel && (
                                <tr className="bg-slate-50/70">
                                  <td colSpan={11} className="text-left font-bold px-2">
                                    খাতঃ {toBnDigits(blk.continuedSectorLabel)} (পূর্বপৃষ্ঠার চলমান)
                                  </td>
                                </tr>
                              )}
                              {blk.rows.map((r) => renderFlatRow(r, false))}
                            </tbody>
                          </table>
                        </div>
                      );
                    }
                    if (blk.kind === 'combined-table' && reportData.commoditySections.length > 0) {
                      return <React.Fragment key={`blk-comb-${bIdx}`}>{renderCombinedTable(false)}</React.Fragment>;
                    }
                    if (blk.kind === 'bag-table' && reportData.bagSummaryRows.length > 0) {
                      return <React.Fragment key={`blk-bag-${bIdx}`}>{renderBagSummaryTable(false)}</React.Fragment>;
                    }
                    if (blk.kind === 'footer-sig') {
                      return <React.Fragment key={`blk-fsig-${bIdx}`}>{renderFooterSigBlock(false)}</React.Fragment>;
                    }
                    if (blk.kind === 'footer-copy') {
                      return <React.Fragment key={`blk-fcpy-${bIdx}`}>{renderFooterCopyBlock(false)}</React.Fragment>;
                    }
                    return null;
                  })}
                </div>
              </div>

              <div
                style={{ fontSize: `${Math.max(7.5, fontPt - 1.5)}pt` }}
                className="pt-1 border-t border-slate-200 flex justify-between items-center text-slate-500 shrink-0 bg-white"
              >
                <span>
                  {toBnDigits(lsdSettings.lsdName)} · {toBnDigits(template.office2)}
                </span>
                <span className="font-semibold text-slate-700 tabular-nums">
                  পৃষ্ঠা {toBnDigits(page.pageNumber)} / {toBnDigits(pages.length)}
                </span>
              </div>
            </div>
          ))}
        </div>
      </ReportZoomFrame>
    </>
  );
};
