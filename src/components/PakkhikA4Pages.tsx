import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { LsdCommodity } from '../types/allocation';
import { formatBnDate, formatBnQty, toBnDigits } from '../shared/bnUtils';
import type { FrozenPakkhikPayload } from '../shared/officialArchiveUtils';
import { useUnsignedReport } from '../shared/unsignedReportContext';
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

export interface PakkhikA4PagesProps {
  data: FrozenPakkhikPayload;
  zoomPct?: number;
  pagesContainerRef?: React.RefObject<HTMLDivElement | null>;
  onPageCountChange?: (count: number) => void;
  unsignedMode?: boolean;
}

export const PakkhikA4Pages: React.FC<PakkhikA4PagesProps> = ({
  data,
  zoomPct = FIXED_REPORT_ZOOM_PCT,
  pagesContainerRef,
  onPageCountChange,
  unsignedMode,
}) => {
  const isUnsigned = useUnsignedReport(unsignedMode);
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

  const baseFontPt = Math.max(7, Math.min(15, Number(template.fontSizePt) || 10));
  const reportScale = Math.max(70, Math.min(150, officer.reportFontScale ?? 100)) / 100;
  const tableScale = Math.max(70, Math.min(150, officer.tableFontScale ?? 100)) / 100;
  const fontPt = Math.max(6, Math.min(18, Math.round(baseFontPt * reportScale * 10) / 10));
  const tableFontPt = Math.max(
    6,
    Math.min(18, Math.round(Math.max(6.5, baseFontPt - 0.5) * tableScale * 10) / 10)
  );
  const sigHeight = Math.max(20, Math.min(90, Number(template.signatureHeightPx) || 38));
  const sigSrc = isUnsigned ? '' : (officer.signatureImageUrl || '').trim();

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

  const rowsByCommodity = useMemo(() => {
    const map = new Map<LsdCommodity, FlatCommodityRow[]>();
    for (const sec of reportData.commoditySections) {
      const out: FlatCommodityRow[] = [];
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
      map.set(sec.commodity, out);
    }
    return map;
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

  const localPagesHostRef = useRef<HTMLDivElement>(null);
  const bodyBoxRef = useRef<HTMLDivElement>(null);
  const fitContentRef = useRef<HTMLDivElement>(null);

  const [balanceScale, setBalanceScale] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const fitAttemptRef = useRef(0);

  const setPagesHostRef = (node: HTMLDivElement | null) => {
    localPagesHostRef.current = node;
    if (pagesContainerRef) {
      (pagesContainerRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
    }
  };

  // Always strictly 1 A4 page
  useEffect(() => {
    onPageCountChange?.(1);
  }, [onPageCountChange]);

  // Reset balanced scale before recalculating when data/layout parameters change
  useLayoutEffect(() => {
    fitAttemptRef.current = 0;
    setBalanceScale(1);
    setFitScale(1);
  }, [
    reportData,
    hasCopyBlock,
    isUnsigned,
    pageHeightPx,
    pageWidthPx,
    padTopPx,
    padBottomPx,
    padLeftPx,
    padRightPx,
    fontPt,
    tableFontPt,
    sigHeight,
    memoNo,
    inspectionBookNo,
    template,
    fontReadyTick,
  ]);

  // Equal-balance whole-page shrinking: scale header, logos, text, tables, signatures & footer together to fit 1 A4 page
  useLayoutEffect(() => {
    const bodyEl = bodyBoxRef.current;
    const contentEl = fitContentRef.current;
    if (!bodyEl || !contentEl) return;

    const prevTransform = contentEl.style.transform;
    const prevWidth = contentEl.style.width;
    contentEl.style.transform = 'none';
    contentEl.style.width = '100%';

    const availH = Math.max(120, bodyEl.clientHeight - 4);
    const naturalH = contentEl.scrollHeight;

    contentEl.style.transform = prevTransform;
    contentEl.style.width = prevWidth;

    if (naturalH <= availH) {
      if (fitScale !== 1) setFitScale(1);
      return;
    }

    if (balanceScale > 0.54 && fitAttemptRef.current < 14) {
      fitAttemptRef.current += 1;
      const ratio = (availH - 3) / naturalH;
      const factor = Math.max(0.74, Math.min(0.96, Math.sqrt(ratio)));
      const nextBal = Math.max(0.54, Math.floor(balanceScale * factor * 1000) / 1000);
      if (nextBal < balanceScale - 0.002) {
        setBalanceScale(nextBal);
        return;
      }
    }

    const nextScale = Math.max(0.32, Math.min(1, Number(((availH - 2) / naturalH).toFixed(4))));
    if (Math.abs(nextScale - fitScale) > 0.002) {
      setFitScale(nextScale);
    }
  }, [
    balanceScale,
    fitScale,
    reportData,
    hasCopyBlock,
    isUnsigned,
    pageHeightPx,
    pageWidthPx,
    padTopPx,
    padBottomPx,
    padLeftPx,
    padRightPx,
    fontPt,
    tableFontPt,
    sigHeight,
    memoNo,
    inspectionBookNo,
    template,
    fontReadyTick,
  ]);

  const sp = (px: number) => `${Math.max(1, +(px * balanceScale).toFixed(1))}px`;
  const effFontPt = Math.max(5.2, +(fontPt * balanceScale).toFixed(2));
  const effTableFontPt = Math.max(5.0, +(tableFontPt * balanceScale).toFixed(2));
  const effHeaderGovPt = Math.max(6.8, +((fontPt + 4) * balanceScale).toFixed(2));
  const effHeaderOff1Pt = Math.max(6.2, +((fontPt + 2.5) * balanceScale).toFixed(2));
  const effHeaderOff2Pt = Math.max(5.6, +((fontPt + 0.5) * balanceScale).toFixed(2));
  const effFooterPt = Math.max(5.0, +(Math.max(7.2, fontPt - 1.5) * balanceScale).toFixed(2));
  const baseLogoPx = Number(officer?.logoSizePx ?? 54) || 54;
  const scaledLogoPx = Math.max(20, Math.round(baseLogoPx * balanceScale));
  const effSigHeight = Math.max(14, Math.round(sigHeight * balanceScale));
  const effSigWidth = Math.max(130, Math.round(240 * balanceScale));
  const effBodyLh = +(1.16 + 0.24 * balanceScale).toFixed(2);
  const pakkhikPadY = `${Math.max(1.2, +(3.8 * balanceScale).toFixed(2))}px`;
  const pakkhikPadX = `${Math.max(1.8, +(4.8 * balanceScale).toFixed(2))}px`;
  const pakkhikLh = `${(1.14 + 0.22 * balanceScale).toFixed(2)}`;

  const renderDocHeader = () => (
    <div className="text-slate-950 font-nikosh" style={{ marginBottom: sp(4) }}>
      <OfficialDualLogoHeader
        officer={officer}
        mode="report"
        customSizePx={scaledLogoPx}
        gapPx={Math.max(6, Math.round(12 * balanceScale))}
        className=""
      >
        <div className="text-center" style={{ lineHeight: effBodyLh }}>
          {template.govLine && (
            <div style={{ fontSize: `${effHeaderGovPt}pt` }} className="font-bold">
              {toBnDigits(template.govLine)}
            </div>
          )}
          {template.office1 && (
            <div style={{ fontSize: `${effHeaderOff1Pt}pt` }} className="font-bold">
              {toBnDigits(template.office1)}
            </div>
          )}
          {template.office2 && (
            <div style={{ fontSize: `${effHeaderOff2Pt}pt` }}>{toBnDigits(template.office2)}।</div>
          )}
          {template.office3 && (
            <div style={{ fontSize: `${effFontPt}pt` }}>{toBnDigits(template.office3)}</div>
          )}
        </div>
      </OfficialDualLogoHeader>

      <div
        style={{
          fontSize: `${effFontPt}pt`,
          marginTop: sp(6),
          paddingBottom: sp(4),
          marginBottom: sp(6),
        }}
        className="flex justify-between items-baseline border-b border-slate-300/70 font-semibold"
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

      <div
        style={{
          fontSize: `${effFontPt}pt`,
          lineHeight: effBodyLh,
          marginBottom: sp(6),
          display: 'flex',
          flexDirection: 'column',
          gap: sp(3),
        }}
        className="text-left"
      >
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
          style={{
            fontSize: `${effFontPt}pt`,
            lineHeight: effBodyLh,
            marginBottom: sp(6),
          }}
          className="text-justify whitespace-pre-line"
        >
          {toBnDigits(resolvedIntro)}
        </p>
      )}

      <div
        style={{
          fontSize: `${effFontPt}pt`,
          marginBottom: sp(5),
          gap: sp(12),
        }}
        className="flex justify-between items-baseline"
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

  const renderCommodityTableHeader = () => (
    <thead>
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

  const renderFlatRow = (row: FlatCommodityRow) => {
    if (row.kind === 'sector-header') {
      return (
        <tr key={row.id} className="bg-slate-50/70">
          <td colSpan={11} className="text-left font-bold px-2">
            খাতঃ {toBnDigits(row.sectorLabel)}
          </td>
        </tr>
      );
    }
    if (row.kind === 'item') {
      return (
        <tr key={row.id}>
          <td className="text-center tabular-nums whitespace-nowrap">{pad2Bn(row.serial)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.godownNo)}</td>
          <td className="text-center whitespace-pre-line leading-tight">
            {toBnDigits(row.khamarNo)}
          </td>
          <td className="text-center whitespace-nowrap">{row.commodity}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.recordBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.recordQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.verifiedBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.verifiedQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">-</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.shortfallQty)}</td>
          <td className="text-center">{toBnDigits(row.comment)}</td>
        </tr>
      );
    }
    if (row.kind === 'subtotal') {
      return (
        <tr key={row.id} className="bg-slate-50 font-bold">
          <td colSpan={4} className="text-right pr-2">
            উপ-মোট ({toBnDigits(row.sectorLabel)}) =
          </td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.recordBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.recordQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.verifiedBags)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.verifiedQty)}</td>
          <td className="text-center tabular-nums whitespace-nowrap">-</td>
          <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.shortfallQty)}</td>
          <td className="text-center" />
        </tr>
      );
    }
    return (
      <tr key={row.id} className="bg-slate-100 font-bold">
        <td colSpan={4} className="text-right pr-2">
          মোট ({row.commodity}) =
        </td>
        <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.recordBags)}</td>
        <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.recordQty)}</td>
        <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(row.verifiedBags)}</td>
        <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.verifiedQty)}</td>
        <td className="text-center tabular-nums whitespace-nowrap">-</td>
        <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(row.shortfallQty)}</td>
        <td className="text-center" />
      </tr>
    );
  };

  const renderCombinedTable = () => (
    <div style={{ marginTop: sp(8) }}>
      <div style={{ fontSize: `${effFontPt}pt`, marginBottom: sp(2) }} className="font-bold">
        (সকল শস্যের সমন্বিত যোগফল)
      </div>
      <table
        className="official-table"
        style={{ fontSize: `${effTableFontPt}pt`, tableLayout: 'fixed' }}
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
              <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(sec.totalRecordBags)}</td>
              <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(sec.totalRecordQty)}</td>
              <td className="text-center tabular-nums whitespace-nowrap">{toBnDigits(sec.totalVerifiedBags)}</td>
              <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(sec.totalVerifiedQty)}</td>
              <td className="text-center tabular-nums whitespace-nowrap">-</td>
              <td className="text-center tabular-nums whitespace-nowrap">{formatBnQty(sec.totalShortfallQty)}</td>
              <td className="text-center">-</td>
            </tr>
          ))}
          <tr className="bg-slate-100 font-bold">
            <td className="text-right pr-2">সকল শস্যের সমন্বিত সর্বমোট =</td>
            <td className="text-center tabular-nums whitespace-nowrap">
              {toBnDigits(reportData.grandTotals.recordBags)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap">
              {formatBnQty(reportData.grandTotals.recordQty)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap">
              {toBnDigits(reportData.grandTotals.verifiedBags)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap">
              {formatBnQty(reportData.grandTotals.verifiedQty)}
            </td>
            <td className="text-center tabular-nums whitespace-nowrap">-</td>
            <td className="text-center tabular-nums whitespace-nowrap">
              {formatBnQty(reportData.grandTotals.shortfallQty)}
            </td>
            <td className="text-center" />
          </tr>
        </tbody>
      </table>
    </div>
  );

  const renderBagSummaryTable = () => (
    <div style={{ marginTop: sp(9) }}>
      <div style={{ fontSize: `${effFontPt}pt`, marginBottom: sp(2) }} className="font-bold">
        (বস্তা)
      </div>
      <table
        className="official-table"
        style={{ fontSize: `${effTableFontPt}pt`, tableLayout: 'fixed' }}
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

  const renderSigBox = (linesText: string) => {
    if (isUnsigned) return null;
    return (
      <div data-sign-block="1" style={{ width: `${effSigWidth}px` }} className="text-center shrink-0">
        {template.showSignature && sigSrc && (
          <div
            className="flex justify-center items-end"
            style={{ minHeight: `${effSigHeight}px`, marginBottom: sp(2) }}
          >
            <img
              data-signature-image="1"
              src={sigSrc}
              alt="স্বাক্ষর"
              crossOrigin="anonymous"
              style={{
                maxHeight: `${effSigHeight}px`,
                maxWidth: `${Math.max(110, Math.round(220 * balanceScale))}px`,
                objectFit: 'contain',
              }}
            />
          </div>
        )}
        <div
          className="whitespace-pre-line font-semibold"
          style={{ lineHeight: effBodyLh }}
        >
          {toBnDigits(linesText)}
        </div>
      </div>
    );
  };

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

  const renderFooterSigBlock = () => {
    if (isUnsigned) return null;
    return (
      <div
        data-sign-block="1"
        style={{ fontSize: `${effFontPt}pt`, marginTop: sp(12) }}
        className="font-nikosh text-slate-950"
      >
        <div className="flex justify-end">{renderSigBox(mainSignText)}</div>
      </div>
    );
  };

  const renderFooterCopyBlock = () => {
    if (!hasCopyBlock) return null;
    return (
      <div
        style={{
          fontSize: `${effFontPt}pt`,
          marginTop: sp(10),
          paddingTop: sp(5),
          lineHeight: effBodyLh,
          display: 'flex',
          flexDirection: 'column',
          gap: sp(6),
        }}
        className="font-nikosh text-slate-950"
      >
        {template.showCopyMemo !== false && (
          <div
            style={{ paddingTop: sp(4) }}
            className="flex justify-between items-baseline border-t border-slate-300"
          >
            <div>{toBnDigits(copyMemoStr)}</div>
            <div>
              {template.dateLabel} {formatBnDate(reportData.reportDate)} {template.dateSuffix}
            </div>
          </div>
        )}

        <div>
          <div className="font-bold" style={{ marginBottom: sp(2) }}>
            {toBnDigits(template.copyTitle || 'অনুলিপিঃ')}
          </div>
          <ol
            className="list-none pl-1"
            style={{ display: 'flex', flexDirection: 'column', gap: sp(1.5) }}
          >
            {copyLines.map((line, i) => (
              <li key={i}>
                {toBnDigits(i + 1)}। {toBnDigits(resolveTokens(line))}
              </li>
            ))}
          </ol>
        </div>

        {!isUnsigned && template.showCopySignature !== false && (
          <div data-sign-block="1" className="flex justify-end" style={{ paddingTop: sp(4) }}>
            {renderSigBox(copySignText)}
          </div>
        )}
      </div>
    );
  };

  return (
    <ReportZoomFrame naturalWidthPx={pageWidthPx} zoomPct={zoomPct}>
      <div
        ref={setPagesHostRef}
        className="official-print-pages-host flex flex-col items-center gap-6"
        style={{ width: `${pageWidthPx}px` }}
      >
        <div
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
            ref={bodyBoxRef}
            data-pakkhik-body={1}
            className="min-h-0 flex-1 overflow-hidden pb-1"
          >
            <div
              ref={fitContentRef}
              data-pakkhik-content={1}
              className="pakkhik-balanced-sheet"
              style={{
                '--pakkhik-pad-y': pakkhikPadY,
                '--pakkhik-pad-x': pakkhikPadX,
                '--pakkhik-lh': pakkhikLh,
                ...(fitScale < 0.998
                  ? {
                      transform: `scale(${fitScale})`,
                      transformOrigin: 'top left',
                      width: `${(100 / fitScale).toFixed(4)}%`,
                    }
                  : { width: '100%' }),
              } as React.CSSProperties}
            >
              {renderDocHeader()}

              {reportData.commoditySections.length === 0 && (
                <div className="border border-dashed border-slate-300 rounded-lg py-10 text-center text-xs text-slate-500 my-3">
                  নির্বাচিত তারিখ ({formatBnDate(reportData.reportDate)}) অনুযায়ী কোনো এলএসডি মজুদ পাওয়া যায়নি।
                </div>
              )}

              {reportData.commoditySections.map((sec) => {
                const rows = rowsByCommodity.get(sec.commodity) || [];
                return (
                  <div
                    key={`blk-c-${sec.commodity}`}
                    style={{ marginBottom: sp(7) }}
                  >
                    <div
                      style={{ fontSize: `${effFontPt}pt`, marginBottom: sp(2) }}
                      className="font-bold"
                    >
                      ({sec.commodity})
                    </div>
                    <table
                      className="official-table"
                      style={{
                        fontSize: `${effTableFontPt}pt`,
                        tableLayout: 'fixed',
                      }}
                    >
                      {renderCommodityTableHeader()}
                      <tbody>{rows.map((r) => renderFlatRow(r))}</tbody>
                    </table>
                  </div>
                );
              })}

              {reportData.commoditySections.length > 0 && renderCombinedTable()}
              {reportData.bagSummaryRows.length > 0 && renderBagSummaryTable()}
              {renderFooterSigBlock()}
              {renderFooterCopyBlock()}
            </div>
          </div>

          <div
            style={{
              fontSize: `${effFooterPt}pt`,
              paddingTop: sp(4),
            }}
            className="border-t border-slate-200 flex justify-between items-center text-slate-500 shrink-0 bg-white"
          >
            <span>
              {toBnDigits(lsdSettings.lsdName)} · {toBnDigits(template.office2)}
            </span>
            <span className="font-semibold text-slate-700 tabular-nums">
              পৃষ্ঠা ১ / ১
            </span>
          </div>
        </div>
      </div>
    </ReportZoomFrame>
  );
};
