import React from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import type {
  OfficerProfileSettings,
  RegisterId,
  ReportTemplateConfig,
} from '../types/allocation';
import {
  formatBnDate,
  formatBnInt,
  formatBnMoney,
  formatBnQty,
  round2,
  round3,
  toBnDigits,
} from '../shared/bnUtils';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { useUnsignedReport } from '../shared/unsignedReportContext';

export interface RegisterTopsheetRow {
  monthKey: string;
  monthLabel: string;
  entryCount: number;
  cardCount?: number;
  unusedCardCount?: number;
  openingStockQty?: number;
  allocQty: number;
  doCount: number;
  doQty: number;
  mainChallanAmt: number;
  taxChallanAmt: number;
  recordedAmt?: number;
  depositedAmt?: number;
  balanceAmtOrQty: number;
}

export interface RegisterCoverSummary {
  totalEntries: number;
  activeMonths: number;
  totalCardCount?: number;
  totalUnusedCardCount?: number;
  totalOpeningStockQty?: number;
  hasCardsAndOpeningCols?: boolean;
  totalAllocQty: number;
  totalDoCount: number;
  totalDoQty: number;
  totalMainChallanAmt: number;
  totalTaxChallanAmt: number;
  totalRecordedAmt?: number;
  totalDepositedAmt?: number;
  remainingQtyOrMismatch: number;
  hasChallanCols: boolean;
  isChallanLedger?: boolean;
}

export interface RegisterChainFlowMemoItem {
  memoNo: string;
  date?: string;
  qty: number;
}

export interface RegisterChainFlowSummary {
  mode: 'allocation_chain' | 'challan_ledger' | 'kernel_ledger';
  requiresDC: boolean;
  ministryLabel: string;
  subLabel: string;
  ministry: {
    totalQty: number;
    memoCount: number;
    memos: RegisterChainFlowMemoItem[];
    remainingQty: number;
    dateRange?: string;
  };
  dc: {
    totalQty: number;
    memoCount: number;
    memos: RegisterChainFlowMemoItem[];
    remainingQty: number;
  };
  sub: {
    totalQty: number;
    entryCount: number;
    memoCount: number;
    monthBreakdown: string;
    remainingQty: number;
  };
  doIssue: {
    totalQty: number;
    doCount: number;
    remainingQty: number;
    completionPct: number;
  };
  stepsWithinLimit: {
    minToNext: boolean;
    dcToSub: boolean;
    subToDo: boolean;
  };
  isChainValid: boolean;
}

export interface RegisterMemoTopsheetRow {
  minMemoNo: string;
  minMemoDate?: string;
  minAllocQty: number;
  minRemainingQty: number;
  dcItems: Array<{ memoNo: string; memoDate?: string; qty: number }>;
  dcTotalQty: number;
  subMemosSummary: string;
  subEntryCount: number;
  subTotalQty: number;
  doCount: number;
  doTotalQty: number;
  remainingQty: number;
  exceedsLimit?: boolean;
}

const MM_TO_PX = 3.7795275591;

function clampMm(v: number, fallback = 10): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(2, Math.min(35, n));
}

interface TopsheetPagePlan {
  showMemoSection: boolean;
  showMemoFlowCards: boolean;
  memoSlice: RegisterMemoTopsheetRow[];
  memoStartIdx: number;
  showMemoTotal: boolean;
  showMonthSection: boolean;
  monthSlice: RegisterTopsheetRow[];
  monthStartIdx: number;
  showMonthTotal: boolean;
}

export function planRegisterTopsheetPages(
  memoTopsheet: RegisterMemoTopsheetRow[] | undefined,
  monthlyTopsheet: RegisterTopsheetRow[],
  orientation: 'portrait' | 'landscape' = 'landscape'
): TopsheetPagePlan[] {
  const memos = memoTopsheet || [];
  const months = monthlyTopsheet || [];
  if (memos.length === 0 && months.length === 0) return [];

  const isLandscape = orientation === 'landscape';
  const maxUnits = isLandscape ? 10.2 : 17.4;
  const pages: TopsheetPagePlan[] = [];

  const newEmptyPage = (): TopsheetPagePlan => ({
    showMemoSection: false,
    showMemoFlowCards: false,
    memoSlice: [],
    memoStartIdx: 0,
    showMemoTotal: false,
    showMonthSection: false,
    monthSlice: [],
    monthStartIdx: 0,
    showMonthTotal: false,
  });

  let cur = newEmptyPage();
  let used = 0;

  const flushPage = () => {
    if (cur.showMemoSection || cur.showMonthSection) {
      pages.push(cur);
    }
    cur = newEmptyPage();
    used = 0;
  };

  if (memos.length > 0) {
    const showFlow = memos.length <= 4;
    cur.showMemoSection = true;
    cur.showMemoFlowCards = showFlow;
    cur.memoStartIdx = 0;
    used += 1.9 + (showFlow ? (isLandscape ? 2.2 : 2.6) : 0);

    memos.forEach((row, idx) => {
      const rowCost = Math.max(1.15, Math.min(2.7, 0.9 + Math.max(1, row.dcItems.length) * 0.42));
      const isLastMemo = idx === memos.length - 1;
      const extraTotal = isLastMemo ? 1.15 : 0;
      if (cur.memoSlice.length > 0 && used + rowCost + extraTotal > maxUnits) {
        flushPage();
        cur.showMemoSection = true;
        cur.memoStartIdx = idx;
        used += 1.75;
      }
      cur.memoSlice.push(row);
      used += rowCost;
    });
    cur.showMemoTotal = true;
    used += 1.15;
  }

  if (months.length > 0) {
    const minNeededForMonthStart = 1.85 + 1.0 + (months.length === 1 ? 2.8 : 0);
    if (cur.showMemoSection && used + minNeededForMonthStart > maxUnits) {
      flushPage();
    }

    cur.showMonthSection = true;
    cur.monthStartIdx = 0;
    used += (cur.showMemoSection ? 0.55 : 0) + 1.75;

    months.forEach((row, idx) => {
      const isLastMonth = idx === months.length - 1;
      const tailCost = isLastMonth ? 2.75 : 0;
      const rowCost = 1.0;
      if (cur.monthSlice.length > 0 && used + rowCost + tailCost > maxUnits) {
        flushPage();
        cur.showMonthSection = true;
        cur.monthStartIdx = idx;
        used += 1.75;
      }
      cur.monthSlice.push(row);
      used += rowCost;
    });
    cur.showMonthTotal = true;
  }

  if (cur.showMemoSection || cur.showMonthSection) {
    pages.push(cur);
  }

  return pages;
}

export function getRegisterTopsheetPageCount(
  memoTopsheet: RegisterMemoTopsheetRow[] | undefined,
  monthlyTopsheet: RegisterTopsheetRow[],
  orientation: 'portrait' | 'landscape' = 'landscape'
): number {
  return planRegisterTopsheetPages(memoTopsheet, monthlyTopsheet, orientation).length;
}

export interface RegisterCoverPageProps {
  regId: RegisterId;
  registerTitle: string;
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  fiscalYearLabelText: string;
  periodLabelText: string;
  coverSummary: RegisterCoverSummary;
  topsheet: RegisterTopsheetRow[];
  chainFlow?: RegisterChainFlowSummary;
  memoTopsheet?: RegisterMemoTopsheetRow[];
  totalRegisterPages?: number;
}

export const RegisterCoverPage: React.FC<RegisterCoverPageProps> = ({
  regId,
  registerTitle,
  template,
  officer,
  fiscalYearLabelText,
  periodLabelText,
  coverSummary,
  topsheet,
  chainFlow,
}) => {
  const isLandscape = template.orientation === 'landscape';
  const pageWidthPx = isLandscape ? 1123 : 794;
  const pageHeightPx = isLandscape ? 794 : 1123;
  const padTopPx = Math.round(clampMm(template.marginTopMm, 10) * MM_TO_PX);
  const padRightPx = Math.round(clampMm(template.marginRightMm, 10) * MM_TO_PX);
  const padBottomPx = Math.round(clampMm(template.marginBottomMm, 10) * MM_TO_PX);
  const padLeftPx = Math.round(clampMm(template.marginLeftMm, 10) * MM_TO_PX);

  const logoSize = Math.max(50, Math.min(88, Number(officer.logoSizePx || 58)));
  const maxBarVal = Math.max(
    1,
    ...topsheet.map((t) =>
      coverSummary.isChallanLedger
        ? Math.max(t.recordedAmt || 0, t.depositedAmt || 0)
        : Math.max(t.allocQty, t.doQty)
    )
  );
  const isUnsigned = useUnsignedReport();
  const visibleBars = topsheet.slice(0, 12);
  const todayIso = new Date().toISOString().slice(0, 10);
  const sigSrc = isUnsigned ? '' : officer.signatureImageUrl || '';
  const fontPt = Math.max(8, Math.min(11.5, Number(template.fontSizePt) || 9.5));

  const completionPct =
    chainFlow?.mode === 'allocation_chain' || chainFlow?.mode === 'kernel_ledger'
      ? chainFlow.doIssue.completionPct
      : coverSummary.totalAllocQty > 0
        ? Math.min(100, Math.round((coverSummary.totalDoQty / coverSummary.totalAllocQty) * 100))
        : 0;

  const isAllocFlow = Boolean(
    chainFlow && (chainFlow.mode === 'allocation_chain' || chainFlow.mode === 'kernel_ledger')
  );

  return (
    <div
      className={`official-a4-page ${
        isLandscape ? 'official-a4-page--landscape' : 'official-a4-page--portrait'
      } bg-white border border-slate-300 shadow-sm font-nikosh flex flex-col justify-between shrink-0 relative`}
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
      {/* Bound Ledger Outer Double Frame */}
      <div className="flex-1 min-h-0 flex flex-col justify-between border-[1.75px] border-slate-900 p-[3px] bg-white">
        <div
          className="flex-1 min-h-0 flex flex-col justify-between border border-emerald-900/40 relative overflow-hidden"
          style={{
            padding: isLandscape ? '10px 16px 8px 22px' : '14px 18px 12px 24px',
            backgroundColor: '#fdfcf8',
          }}
        >
          {/* Binding Spine Stitch Rail */}
          <div
            aria-hidden="true"
            className="absolute top-0 bottom-0 left-[7px] w-[4px] border-r border-l border-emerald-900/50 bg-emerald-50/70"
          />

          {/* Top Institutional Header with Dual Logos */}
          <div>
            <OfficialDualLogoHeader
              officer={officer}
              mode="register"
              customSizePx={logoSize}
              className="pb-1.5"
            >
              <div className="text-center leading-snug text-slate-950">
                {template.govLine && (
                  <div style={{ fontSize: `${fontPt + 0.5}pt` }} className="font-bold tracking-wide text-emerald-950">
                    {toBnDigits(template.govLine)}
                  </div>
                )}
                {template.office1 && (
                  <div style={{ fontSize: `${fontPt + 2.5}pt` }} className="font-bold mt-0.5 text-slate-950">
                    {toBnDigits(template.office1)}
                  </div>
                )}
                {template.office2 && (
                  <div style={{ fontSize: `${fontPt + 0.5}pt` }} className="font-semibold text-slate-800">
                    {toBnDigits(template.office2)}
                  </div>
                )}
                {template.office3 && (
                  <div style={{ fontSize: `${fontPt - 0.5}pt` }} className="text-slate-600">
                    {toBnDigits(template.office3)}
                  </div>
                )}
              </div>
            </OfficialDualLogoHeader>

            {/* Colorful Institutional Emerald Banner Plaque */}
            <div
              className={`border border-emerald-950 bg-[#0d5438] text-white text-center border-b-[3px] border-b-amber-400 ${
                isLandscape ? 'px-4 py-2 mt-1' : 'px-5 py-3 mt-1.5'
              }`}
            >
              <div className="text-[8pt] font-bold tracking-widest text-amber-200 uppercase">
                বাংলাদেশ খাদ্য বিভাগ · দাপ্তরিক স্থায়ী রেজিস্টার ভলিউম
              </div>
              <h1
                className="font-bold text-white mt-0.5 leading-tight"
                style={{ fontSize: isLandscape ? '17.5pt' : '20.5pt' }}
              >
                {toBnDigits(registerTitle)}
              </h1>
              <div className="mt-1.5 inline-flex flex-wrap items-center justify-center gap-x-3 gap-y-0.5 border-t border-emerald-700/80 pt-1 px-4 text-[9pt] font-semibold text-emerald-50">
                <span>অর্থবছর: {toBnDigits(fiscalYearLabelText)}</span>
                <span className="text-amber-300">·</span>
                <span>সংরক্ষিত সময়কাল: {toBnDigits(periodLabelText)}</span>
                <span className="text-amber-300">·</span>
                <span className="tabular-nums">কোড: {regId.toUpperCase()}</span>
              </div>
            </div>
          </div>

          {/* Core Content: KPI Grid + Step-by-Step Allocation Flow + Verification + Compact Bar Chart */}
          <div className="flex-1 min-h-0 flex flex-col justify-evenly gap-1.5 my-1">
            {/* Architectural KPI Grid */}
            <div
              className={`grid gap-1.5 ${
                isLandscape
                  ? coverSummary.hasChallanCols
                    ? 'grid-cols-6'
                    : 'grid-cols-5'
                  : 'grid-cols-3'
              }`}
            >
              <div className="border border-slate-300 border-t-[3px] border-t-slate-700 bg-white px-2 py-1.5 text-center">
                <div className="text-[7.5pt] font-bold text-slate-600">মোট এন্ট্রি / সারি</div>
                <div className="text-[11.5pt] font-bold text-slate-950 tabular-nums leading-tight mt-0.5">
                  {formatBnInt(coverSummary.totalEntries)}টি
                </div>
                <div className="text-[7pt] text-slate-600">
                  সক্রিয় মাস: {formatBnInt(coverSummary.activeMonths)}টি
                </div>
              </div>

              {!coverSummary.isChallanLedger ? (
                <>
                  <div className="border border-emerald-200 border-t-[3px] border-t-emerald-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-emerald-900">
                      {isAllocFlow && chainFlow && chainFlow.ministry.totalQty > 0
                        ? `${chainFlow.ministryLabel} / উপ-বরাদ্দ`
                        : 'মোট উপ-বরাদ্দ'}
                    </div>
                    <div className="text-[11.5pt] font-bold text-emerald-950 tabular-nums leading-tight mt-0.5">
                      {formatBnQty(coverSummary.totalAllocQty)}
                    </div>
                    <div className="text-[7pt] text-slate-600">
                      {isAllocFlow && chainFlow && chainFlow.ministry.totalQty > 0
                        ? `মন্ত্রণালয়: ${formatBnQty(chainFlow.ministry.totalQty)} মে.টন`
                        : 'মেট্রিক টন'}
                    </div>
                  </div>

                  <div className="border border-teal-200 border-t-[3px] border-t-teal-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-teal-900">মোট ইস্যুকৃত ডিও</div>
                    <div className="text-[11.5pt] font-bold text-teal-950 tabular-nums leading-tight mt-0.5">
                      {formatBnQty(coverSummary.totalDoQty)}
                    </div>
                    <div className="text-[7pt] text-slate-600">
                      ডিও সংখ্যা: {formatBnInt(coverSummary.totalDoCount)}টি
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="border border-blue-200 border-t-[3px] border-t-blue-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-blue-900">রেকর্ডকৃত টাকা</div>
                    <div className="text-[11pt] font-bold text-slate-950 tabular-nums leading-tight mt-0.5">
                      {formatBnMoney(coverSummary.totalRecordedAmt || 0)} ৳
                    </div>
                    <div className="text-[7pt] text-slate-600">প্রাপ্য মোট</div>
                  </div>

                  <div className="border border-emerald-200 border-t-[3px] border-t-emerald-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-emerald-900">জমাকৃত টাকা</div>
                    <div className="text-[11pt] font-bold text-emerald-950 tabular-nums leading-tight mt-0.5">
                      {formatBnMoney(coverSummary.totalDepositedAmt || 0)} ৳
                    </div>
                    <div className="text-[7pt] text-slate-600">মোট জমা</div>
                  </div>
                </>
              )}

              {coverSummary.hasChallanCols ? (
                <>
                  <div className="border border-indigo-200 border-t-[3px] border-t-indigo-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-indigo-900">মূল চালান যোগফল</div>
                    <div className="text-[10.5pt] font-bold text-slate-950 tabular-nums leading-tight mt-0.5">
                      {formatBnMoney(coverSummary.totalMainChallanAmt)} ৳
                    </div>
                    <div className="text-[7pt] text-slate-600">টাকা</div>
                  </div>

                  <div className="border border-amber-200 border-t-[3px] border-t-amber-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-amber-900">আয়কর চালান যোগফল</div>
                    <div className="text-[10.5pt] font-bold text-slate-950 tabular-nums leading-tight mt-0.5">
                      {formatBnMoney(coverSummary.totalTaxChallanAmt)} ৳
                    </div>
                    <div className="text-[7pt] text-slate-600">টাকা</div>
                  </div>
                </>
              ) : (
                <>
                  <div className="border border-blue-200 border-t-[3px] border-t-blue-600 bg-white px-2 py-1.5 text-center">
                    <div className="text-[7.5pt] font-bold text-blue-900">ডিও নিষ্পত্তি হার</div>
                    <div className="text-[11.5pt] font-bold text-blue-950 tabular-nums leading-tight mt-0.5">
                      {toBnDigits(completionPct)}%
                    </div>
                    <div className="text-[7pt] text-slate-600">বিতরণ অগ্রগতি</div>
                  </div>

                  {!isLandscape && (
                    <div className="border border-amber-200 border-t-[3px] border-t-amber-600 bg-white px-2 py-1.5 text-center">
                      <div className="text-[7.5pt] font-bold text-amber-900">নথি সংরক্ষণ</div>
                      <div className="text-[10pt] font-bold text-slate-950 tabular-nums leading-tight mt-1">
                        {regId.toUpperCase()}
                      </div>
                      <div className="text-[7pt] text-slate-600">স্থায়ী খাত</div>
                    </div>
                  )}
                </>
              )}

              <div className="border border-slate-300 border-t-[3px] border-t-rose-600 bg-white px-2 py-1.5 text-center">
                <div className="text-[7.5pt] font-bold text-slate-700">
                  {coverSummary.isChallanLedger ? 'নীট পার্থক্য' : 'অবশিষ্ট (ডিও বাকি)'}
                </div>
                <div className="text-[11pt] font-bold text-slate-950 tabular-nums leading-tight mt-0.5">
                  {coverSummary.isChallanLedger
                    ? `${coverSummary.remainingQtyOrMismatch >= 0 ? '+' : '-'}${formatBnMoney(
                        Math.abs(coverSummary.remainingQtyOrMismatch)
                      )} ৳`
                    : formatBnQty(coverSummary.remainingQtyOrMismatch)}
                </div>
                <div className="text-[7pt] text-slate-600">
                  {coverSummary.isChallanLedger ? 'জমা বনাম প্রাপ্য' : 'মেট্রিক টন'}
                </div>
              </div>
            </div>

            {coverSummary.hasCardsAndOpeningCols && (
              <div className="grid grid-cols-2 gap-1.5">
                <div className="border border-sky-200 border-t-[2.5px] border-t-sky-600 bg-white px-2.5 py-1 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[7.5pt] font-bold text-sky-900">মোট কার্ড সংখ্যা (যোগফল)</div>
                    {(coverSummary.totalUnusedCardCount || 0) > 0 && (
                      <div className="text-[7pt] text-slate-600">
                        বিক্রয় শেষে অবশিষ্ট কার্ড: {formatBnInt(coverSummary.totalUnusedCardCount || 0)}টি
                      </div>
                    )}
                  </div>
                  <div className="text-[11pt] font-bold text-slate-950 tabular-nums">
                    {formatBnInt(coverSummary.totalCardCount || 0)}টি
                  </div>
                </div>
                <div className="border border-emerald-200 border-t-[2.5px] border-t-emerald-600 bg-white px-2.5 py-1 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[7.5pt] font-bold text-emerald-900">মোট প্রারম্ভিক মজুদ (যোগফল)</div>
                    <div className="text-[7pt] text-slate-600">পূর্ববর্তী মাসের অবশিষ্ট চালের পরিমাণ</div>
                  </div>
                  <div className="text-[11pt] font-bold text-slate-950 tabular-nums">
                    {formatBnQty(coverSummary.totalOpeningStockQty || 0)} মে.টন
                  </div>
                </div>
              </div>
            )}

            {/* ═══ STEP-BY-STEP ALLOCATION & MEMO FLOW PIPELINE ═══ */}
            {chainFlow && (
              <div className="border border-slate-300 bg-white px-3 py-2">
                <div className="flex items-center justify-between border-b border-slate-200 pb-1 mb-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center bg-emerald-900 text-white text-[7.5pt] font-bold px-1.5 py-0.5 tabular-nums">
                      ০১
                    </span>
                    <span className="text-[9pt] font-bold text-slate-950">
                      {chainFlow.mode === 'challan_ledger'
                        ? 'ধাপভিত্তিক চালান জমা ও আর্থিক সমন্বয় প্রবাহ'
                        : 'ধাপভিত্তিক বরাদ্দ ও স্মারক অনুসরণ প্রবাহ (ঊর্ধ্বতন থেকে চূড়ান্ত ডিও)'}
                    </span>
                  </div>
                  <span className="text-[7.5pt] font-semibold text-slate-600">
                    {chainFlow.mode === 'challan_ledger'
                      ? 'প্রাপ্য → চালান জমা → সমন্বয়'
                      : chainFlow.requiresDC
                        ? `${chainFlow.ministryLabel} → ডিসি → ${chainFlow.subLabel} → চূড়ান্ত ডিও`
                        : `${chainFlow.ministryLabel} → ${chainFlow.subLabel} → চূড়ান্ত ডিও`}
                  </span>
                </div>

                {isAllocFlow ? (
                  <>
                    <div className="flex items-stretch gap-1">
                      {/* Step 1: Ministry / Divisional */}
                      <div className="flex-1 min-w-0 border border-emerald-300 border-t-[3px] border-t-emerald-600 bg-emerald-50/45 p-1.5 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[8pt] font-bold text-emerald-950">
                              <span className="inline-flex h-4 w-4 items-center justify-center bg-emerald-700 text-white text-[7.5pt] font-bold shrink-0">
                                ১
                              </span>
                              <span className="truncate">{chainFlow.ministryLabel}</span>
                            </span>
                            <span className="text-[7pt] font-semibold text-emerald-800 shrink-0 tabular-nums">
                              {formatBnInt(chainFlow.ministry.memoCount)}টি স্মারক
                            </span>
                          </div>
                          <div className="text-[12pt] font-bold text-emerald-950 tabular-nums mt-1 leading-tight">
                            {formatBnQty(chainFlow.ministry.totalQty)}{' '}
                            <span className="text-[7.5pt] font-semibold text-emerald-800">মে.টন</span>
                          </div>
                          {chainFlow.ministry.memos.length > 0 && (
                            <div className="mt-1 space-y-0.5 border-t border-emerald-200/80 pt-1 text-[7pt] text-slate-700 leading-tight">
                              {chainFlow.ministry.memos.slice(0, isLandscape ? 2 : 3).map((m, i) => (
                                <div key={`${m.memoNo}-${i}`} className="flex justify-between gap-1 truncate">
                                  <span className="truncate">স্মারক {toBnDigits(m.memoNo)}</span>
                                  <span className="font-bold tabular-nums shrink-0">{formatBnQty(m.qty)}</span>
                                </div>
                              ))}
                              {chainFlow.ministry.memos.length > (isLandscape ? 2 : 3) && (
                                <div className="text-[6.5pt] text-emerald-800 font-semibold">
                                  + আরও {formatBnInt(chainFlow.ministry.memos.length - (isLandscape ? 2 : 3))}টি স্মারক
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="mt-1.5 pt-1 border-t border-emerald-200 flex items-center justify-between text-[7pt] font-bold text-emerald-900">
                          <span>অবশিষ্ট:</span>
                          <span className="tabular-nums">{formatBnQty(chainFlow.ministry.remainingQty)} মে.টন</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-center shrink-0 px-0.5 text-emerald-700">
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>

                      {/* Step 2: DC Allocation (if requiresDC) */}
                      {chainFlow.requiresDC && (
                        <>
                          <div className="flex-1 min-w-0 border border-amber-300 border-t-[3px] border-t-amber-600 bg-amber-50/45 p-1.5 flex flex-col justify-between">
                            <div>
                              <div className="flex items-center justify-between gap-1">
                                <span className="inline-flex items-center gap-1 text-[8pt] font-bold text-amber-950">
                                  <span className="inline-flex h-4 w-4 items-center justify-center bg-amber-600 text-white text-[7.5pt] font-bold shrink-0">
                                    ২
                                  </span>
                                  <span className="truncate">ডিসি বরাদ্দ</span>
                                </span>
                                <span className="text-[7pt] font-semibold text-amber-900 shrink-0 tabular-nums">
                                  {formatBnInt(chainFlow.dc.memoCount)}টি স্মারক
                                </span>
                              </div>
                              <div className="text-[12pt] font-bold text-amber-950 tabular-nums mt-1 leading-tight">
                                {formatBnQty(chainFlow.dc.totalQty)}{' '}
                                <span className="text-[7.5pt] font-semibold text-amber-900">মে.টন</span>
                              </div>
                              {chainFlow.dc.memos.length > 0 && (
                                <div className="mt-1 space-y-0.5 border-t border-amber-200/80 pt-1 text-[7pt] text-slate-700 leading-tight">
                                  {chainFlow.dc.memos.slice(0, isLandscape ? 2 : 3).map((m, i) => (
                                    <div key={`${m.memoNo}-${i}`} className="flex justify-between gap-1 truncate">
                                      <span className="truncate">স্মারক {toBnDigits(m.memoNo)}</span>
                                      <span className="font-bold tabular-nums shrink-0">{formatBnQty(m.qty)}</span>
                                    </div>
                                  ))}
                                  {chainFlow.dc.memos.length > (isLandscape ? 2 : 3) && (
                                    <div className="text-[6.5pt] text-amber-900 font-semibold">
                                      + আরও {formatBnInt(chainFlow.dc.memos.length - (isLandscape ? 2 : 3))}টি স্মারক
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                            <div className="mt-1.5 pt-1 border-t border-amber-200 flex items-center justify-between text-[7pt] font-bold text-amber-950">
                              <span>অবশিষ্ট:</span>
                              <span className="tabular-nums">{formatBnQty(chainFlow.dc.remainingQty)} মে.টন</span>
                            </div>
                          </div>

                          <div className="flex items-center justify-center shrink-0 px-0.5 text-amber-700">
                            <ArrowRight className="h-3.5 w-3.5" />
                          </div>
                        </>
                      )}

                      {/* Step 3: UNO / UCF Sub-allocation */}
                      <div className="flex-1 min-w-0 border border-blue-300 border-t-[3px] border-t-blue-600 bg-blue-50/45 p-1.5 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[8pt] font-bold text-blue-950">
                              <span className="inline-flex h-4 w-4 items-center justify-center bg-blue-700 text-white text-[7.5pt] font-bold shrink-0">
                                {chainFlow.requiresDC ? '৩' : '২'}
                              </span>
                              <span className="truncate">{chainFlow.subLabel}</span>
                            </span>
                            <span className="text-[7pt] font-semibold text-blue-900 shrink-0 tabular-nums">
                              {formatBnInt(chainFlow.sub.entryCount)}টি সারি
                            </span>
                          </div>
                          <div className="text-[12pt] font-bold text-blue-950 tabular-nums mt-1 leading-tight">
                            {formatBnQty(chainFlow.sub.totalQty)}{' '}
                            <span className="text-[7.5pt] font-semibold text-blue-900">মে.টন</span>
                          </div>
                          <div className="mt-1 border-t border-blue-200/80 pt-1 text-[7pt] text-slate-700 leading-tight space-y-0.5">
                            <div>উপ-বরাদ্দ স্মারক: {formatBnInt(chainFlow.sub.memoCount)}টি</div>
                            {chainFlow.sub.monthBreakdown && (
                              <div className="truncate font-semibold text-blue-950">
                                {toBnDigits(chainFlow.sub.monthBreakdown)}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="mt-1.5 pt-1 border-t border-blue-200 flex items-center justify-between text-[7pt] font-bold text-blue-950">
                          <span>ডিও বাকি:</span>
                          <span className="tabular-nums">{formatBnQty(chainFlow.sub.remainingQty)} মে.টন</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-center shrink-0 px-0.5 text-blue-700">
                        <ArrowRight className="h-3.5 w-3.5" />
                      </div>

                      {/* Step 4: Final DO Issue */}
                      <div className="flex-1 min-w-0 border border-teal-300 border-t-[3px] border-t-teal-600 bg-teal-50/50 p-1.5 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center justify-between gap-1">
                            <span className="inline-flex items-center gap-1 text-[8pt] font-bold text-teal-950">
                              <span className="inline-flex h-4 w-4 items-center justify-center bg-teal-700 text-white text-[7.5pt] font-bold shrink-0">
                                {chainFlow.requiresDC ? '৪' : '৩'}
                              </span>
                              <span className="truncate">চূড়ান্ত ডিও ইস্যু</span>
                            </span>
                            <span className="text-[7pt] font-semibold text-teal-900 shrink-0 tabular-nums">
                              {formatBnInt(chainFlow.doIssue.doCount)}টি ডিও
                            </span>
                          </div>
                          <div className="text-[12pt] font-bold text-teal-950 tabular-nums mt-1 leading-tight">
                            {formatBnQty(chainFlow.doIssue.totalQty)}{' '}
                            <span className="text-[7.5pt] font-semibold text-teal-900">মে.টন</span>
                          </div>
                          <div className="mt-1.5 border-t border-teal-200/80 pt-1">
                            <div className="flex items-center justify-between text-[7pt] font-bold text-teal-950 mb-0.5">
                              <span>বিতরণ অগ্রগতি</span>
                              <span className="tabular-nums">{toBnDigits(chainFlow.doIssue.completionPct)}%</span>
                            </div>
                            <div className="w-full h-1.5 bg-teal-200/80 overflow-hidden">
                              <div
                                className="h-full bg-teal-700"
                                style={{ width: `${Math.max(0, Math.min(100, chainFlow.doIssue.completionPct))}%` }}
                              />
                            </div>
                          </div>
                        </div>
                        <div className="mt-1.5 pt-1 border-t border-teal-200 flex items-center justify-between text-[7pt] font-bold text-teal-950">
                          <span>অবশিষ্ট বাকি:</span>
                          <span className="tabular-nums">{formatBnQty(chainFlow.doIssue.remainingQty)} মে.টন</span>
                        </div>
                      </div>
                    </div>

                    {/* Boundary Non-Exceedance Verification Bar */}
                    <div
                      className={`mt-1.5 px-2.5 py-1 border flex flex-wrap items-center justify-between gap-2 text-[7.5pt] ${
                        chainFlow.isChainValid
                          ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
                          : 'bg-amber-50 border-amber-400 text-amber-950'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-bold">
                        {chainFlow.isChainValid ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                        )}
                        <span>
                          {chainFlow.isChainValid
                            ? 'সীমা যাচাই সফল: কোনো ধাপই তার পূর্ববর্তী ধাপের অনুমোদিত বরাদ্দ অতিক্রম করেনি।'
                            : 'সীমা সতর্কতা: কোনো একটি ধাপে পূর্ববর্তী ধাপের চেয়ে অতিরিক্ত পরিমাণ এন্ট্রি রয়েছে — টপশিট যাচাই করুন।'}
                        </span>
                      </div>
                      <div className="font-bold tabular-nums text-[7.5pt]">
                        {chainFlow.requiresDC
                          ? `মন্ত্রণালয় (${formatBnQty(chainFlow.ministry.totalQty)}) ${
                              chainFlow.stepsWithinLimit.minToNext ? '≥' : '<'
                            } ডিসি (${formatBnQty(chainFlow.dc.totalQty)}) ${
                              chainFlow.stepsWithinLimit.dcToSub ? '≥' : '<'
                            } উপ-বরাদ্দ (${formatBnQty(chainFlow.sub.totalQty)}) ${
                              chainFlow.stepsWithinLimit.subToDo ? '≥' : '<'
                            } ডিও (${formatBnQty(chainFlow.doIssue.totalQty)})`
                          : `${chainFlow.ministryLabel} (${formatBnQty(chainFlow.ministry.totalQty)}) ${
                              chainFlow.stepsWithinLimit.minToNext ? '≥' : '<'
                            } ${chainFlow.subLabel} (${formatBnQty(chainFlow.sub.totalQty)}) ${
                              chainFlow.stepsWithinLimit.subToDo ? '≥' : '<'
                            } ডিও (${formatBnQty(chainFlow.doIssue.totalQty)})`}
                      </div>
                    </div>
                  </>
                ) : (
                  /* Challan Ledger 3-Step Flow */
                  <div className="flex items-stretch gap-1.5">
                    <div className="flex-1 border border-blue-300 border-t-[3px] border-t-blue-600 bg-blue-50/45 p-2">
                      <div className="text-[8pt] font-bold text-blue-950">১. প্রাপ্য ও রেকর্ডকৃত অর্থ</div>
                      <div className="text-[12pt] font-bold text-slate-950 tabular-nums mt-0.5">
                        {formatBnMoney(coverSummary.totalRecordedAmt || 0)} ৳
                      </div>
                      <div className="text-[7pt] text-slate-600">ডিও ও চালান অনুযায়ী নির্ধারিত</div>
                    </div>
                    <div className="flex items-center text-blue-700 shrink-0">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 border border-emerald-300 border-t-[3px] border-t-emerald-600 bg-emerald-50/45 p-2">
                      <div className="text-[8pt] font-bold text-emerald-950">২. ব্যাংকে জমাকৃত অর্থ</div>
                      <div className="text-[12pt] font-bold text-emerald-950 tabular-nums mt-0.5">
                        {formatBnMoney(coverSummary.totalDepositedAmt || 0)} ৳
                      </div>
                      <div className="text-[7pt] text-slate-600">
                        মূল: {formatBnMoney(coverSummary.totalMainChallanAmt)} ৳ · আয়কর:{' '}
                        {formatBnMoney(coverSummary.totalTaxChallanAmt)} ৳
                      </div>
                    </div>
                    <div className="flex items-center text-emerald-700 shrink-0">
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                    <div className="flex-1 border border-teal-300 border-t-[3px] border-t-teal-600 bg-teal-50/45 p-2">
                      <div className="text-[8pt] font-bold text-teal-950">৩. সমন্বয় ও নীট অবস্থা</div>
                      <div className="text-[12pt] font-bold text-slate-950 tabular-nums mt-0.5">
                        {coverSummary.remainingQtyOrMismatch >= 0 ? '+' : '-'}
                        {formatBnMoney(Math.abs(coverSummary.remainingQtyOrMismatch))} ৳
                      </div>
                      <div className="text-[7pt] text-slate-600">
                        {coverSummary.remainingQtyOrMismatch >= 0 ? 'সঠিক / অতিরিক্ত জমা' : 'ঘাটতি / কম জমা'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Compact Monthly Distribution Bar Matrix */}
            {visibleBars.length > 0 && (
              <div className="border border-slate-300 bg-white px-3 py-1.5">
                <div className="flex items-center justify-between border-b border-slate-200 pb-0.5 mb-1">
                  <span className="text-[8pt] font-bold text-slate-900">
                    ০২ · মাসভিত্তিক {coverSummary.isChallanLedger ? 'চালান জমার' : 'উপ-বরাদ্দ ও ডিও বিতরণের'} তুলনামূলক চিত্র
                  </span>
                  <span className="text-[7pt] text-slate-600 flex items-center gap-3">
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block w-2.5 h-2.5 bg-blue-500" />
                      {coverSummary.isChallanLedger ? 'রেকর্ডকৃত' : 'উপ-বরাদ্দ'}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block w-2.5 h-2.5 bg-emerald-700" />
                      {coverSummary.isChallanLedger ? 'জমাকৃত' : 'মোট ডিও'}
                    </span>
                  </span>
                </div>

                <div
                  className="grid gap-1"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, visibleBars.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {visibleBars.map((t) => {
                    const primary = coverSummary.isChallanLedger ? t.recordedAmt || 0 : t.allocQty;
                    const secondary = coverSummary.isChallanLedger ? t.depositedAmt || 0 : t.doQty;
                    const maxH = isLandscape ? 28 : 42;
                    const h1 = Math.max(3, Math.round((primary / maxBarVal) * maxH));
                    const h2 = Math.max(3, Math.round((secondary / maxBarVal) * maxH));
                    return (
                      <div key={t.monthKey} className="flex flex-col items-center">
                        <div
                          className="w-full flex items-end justify-center gap-0.5 border-b border-slate-400 pb-0.5"
                          style={{ height: `${maxH + 4}px` }}
                        >
                          <div className="w-2 bg-blue-400" style={{ height: `${h1}px` }} />
                          <div className="w-2 bg-emerald-700" style={{ height: `${h2}px` }} />
                        </div>
                        <div className="text-[6.8pt] font-bold text-slate-800 text-center mt-0.5 leading-tight truncate w-full">
                          {toBnDigits(t.monthLabel.split(' ')[0])}
                        </div>
                        <div className="text-[6.5pt] text-slate-600 tabular-nums leading-tight">
                          {coverSummary.isChallanLedger
                            ? `${formatBnInt(Math.round(secondary / 1000))}হাজ.`
                            : formatBnQty(secondary)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Book Custodian & Signature Metadata */}
          <div className="border-t border-emerald-900/40 pt-2">
            <div className="flex items-end justify-between gap-4">
              <div className="text-[8.2pt] leading-snug text-slate-800 space-y-0.5">
                <div>
                  <span className="font-bold text-slate-950">সংরক্ষণকারী দপ্তর: </span>
                  <span>
                    {toBnDigits(officer.officeLine1)}
                    {officer.officeLine2 ? `, ${toBnDigits(officer.officeLine2)}` : ''}
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-950">ভলিউম সূচি: </span>
                  <span>
                    ১. প্রচ্ছদ ও প্রবাহ চিত্র · ২. স্মারকভিত্তিক ও মাসভিত্তিক টপশিট · ৩. বিস্তারিত রেজিস্টার
                  </span>
                </div>
                <div>
                  <span className="font-bold text-slate-950">প্রস্তুত ও মুদ্রণের তারিখ: </span>
                  <span className="tabular-nums">{formatBnDate(todayIso)}</span>
                </div>
              </div>

              {!isUnsigned && (
                <div className="w-56 text-center shrink-0">
                  {sigSrc && (
                    <div className="flex justify-center items-end mb-0.5" style={{ minHeight: '28px' }}>
                      <img
                        src={sigSrc}
                        alt="দায়িত্বপ্রাপ্ত কর্মকর্তার স্বাক্ষর"
                        crossOrigin="anonymous"
                        style={{ maxHeight: '28px', maxWidth: '160px', objectFit: 'contain' }}
                      />
                    </div>
                  )}
                  <div className="border-t border-slate-800 pt-0.5 text-[8.5pt] font-bold text-slate-950 leading-tight">
                    <div>{toBnDigits(officer.officerName || 'উপজেলা খাদ্য নিয়ন্ত্রক')}</div>
                    <div className="font-semibold text-slate-800">
                      {toBnDigits(officer.officerDesignation || '')}
                    </div>
                    {officer.officerPlace && (
                      <div className="font-normal text-[7.5pt] text-slate-700">
                        {toBnDigits(officer.officerPlace)}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Subtle Bottom Spine Footer */}
      <div className="pt-1 flex justify-between items-center text-[7.2pt] text-slate-500">
        <span>
          {toBnDigits(officer.officeLine1)} · {toBnDigits(registerTitle)}
        </span>
        <span className="font-bold text-emerald-900">পাতা ১ · প্রচ্ছদ ও বরাদ্দ প্রবাহ</span>
      </div>
    </div>
  );
};

export interface RegisterTopsheetPagesProps {
  registerTitle: string;
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  fiscalYearLabelText: string;
  periodLabelText: string;
  topsheet: RegisterTopsheetRow[];
  coverSummary: RegisterCoverSummary;
  memoTopsheet?: RegisterMemoTopsheetRow[];
  chainFlow?: RegisterChainFlowSummary;
}

export const RegisterTopsheetPages: React.FC<RegisterTopsheetPagesProps> = ({
  registerTitle,
  template,
  officer,
  fiscalYearLabelText,
  periodLabelText,
  topsheet,
  coverSummary,
  memoTopsheet = [],
  chainFlow,
}) => {
  const isLandscape = template.orientation === 'landscape';
  const orientation = isLandscape ? 'landscape' : 'portrait';
  const pagePlans = planRegisterTopsheetPages(memoTopsheet, topsheet, orientation);
  if (pagePlans.length === 0) return null;

  const pageWidthPx = isLandscape ? 1123 : 794;
  const pageHeightPx = isLandscape ? 794 : 1123;
  const padTopPx = Math.round(clampMm(template.marginTopMm, 10) * MM_TO_PX);
  const padRightPx = Math.round(clampMm(template.marginRightMm, 10) * MM_TO_PX);
  const padBottomPx = Math.round(clampMm(template.marginBottomMm, 10) * MM_TO_PX);
  const padLeftPx = Math.round(clampMm(template.marginLeftMm, 10) * MM_TO_PX);
  const fontPt = Math.max(8, Math.min(10.5, Number(template.fontSizePt) || 9.2));

  const requiresDC = Boolean(chainFlow?.requiresDC);
  const showMemoTableDC = requiresDC || memoTopsheet.some((m) => m.dcItems.length > 0);
  const minLabel = chainFlow?.ministryLabel || 'মন্ত্রণালয় বরাদ্দ';
  const subLabel = chainFlow?.subLabel || 'ইউএনও / ইউসিএফ উপ-বরাদ্দ';

  const memoTotals = memoTopsheet.reduce(
    (acc, r) => ({
      minAllocQty: round3(acc.minAllocQty + r.minAllocQty),
      dcTotalQty: round3(acc.dcTotalQty + r.dcTotalQty),
      subEntryCount: acc.subEntryCount + r.subEntryCount,
      subTotalQty: round3(acc.subTotalQty + r.subTotalQty),
      doCount: acc.doCount + r.doCount,
      doTotalQty: round3(acc.doTotalQty + r.doTotalQty),
      remainingQty: round3(acc.remainingQty + r.remainingQty),
    }),
    {
      minAllocQty: 0,
      dcTotalQty: 0,
      subEntryCount: 0,
      subTotalQty: 0,
      doCount: 0,
      doTotalQty: 0,
      remainingQty: 0,
    }
  );

  const monthGrandTotals = topsheet.reduce(
    (acc, r) => ({
      entryCount: acc.entryCount + r.entryCount,
      cardCount: acc.cardCount + (r.cardCount || 0),
      unusedCardCount: acc.unusedCardCount + (r.unusedCardCount || 0),
      openingStockQty: round3(acc.openingStockQty + (r.openingStockQty || 0)),
      allocQty: round3(acc.allocQty + r.allocQty),
      doCount: acc.doCount + r.doCount,
      doQty: round3(acc.doQty + r.doQty),
      mainChallanAmt: round2(acc.mainChallanAmt + r.mainChallanAmt),
      taxChallanAmt: round2(acc.taxChallanAmt + r.taxChallanAmt),
      recordedAmt: round2(acc.recordedAmt + (r.recordedAmt || 0)),
      depositedAmt: round2(acc.depositedAmt + (r.depositedAmt || 0)),
      balanceAmtOrQty: coverSummary.isChallanLedger
        ? round2(acc.balanceAmtOrQty + r.balanceAmtOrQty)
        : round3(acc.balanceAmtOrQty + r.balanceAmtOrQty),
    }),
    {
      entryCount: 0,
      cardCount: 0,
      unusedCardCount: 0,
      openingStockQty: 0,
      allocQty: 0,
      doCount: 0,
      doQty: 0,
      mainChallanAmt: 0,
      taxChallanAmt: 0,
      recordedAmt: 0,
      depositedAmt: 0,
      balanceAmtOrQty: 0,
    }
  );

  const isUnsignedTopsheet = useUnsignedReport();
  const sigSrc = isUnsignedTopsheet ? '' : officer.signatureImageUrl || '';
  const compactFontPt = Math.max(7.6, fontPt - 0.8);

  return (
    <>
      {pagePlans.map((plan, pageIdx) => {
        const isLastPage = pageIdx === pagePlans.length - 1;
        return (
          <div
            key={`topsheet-page-${pageIdx}`}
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
            <div className="min-h-0 flex-1 overflow-hidden pb-3">
              <OfficialDualLogoHeader officer={officer} mode="register" className="mb-1.5">
                <div className="text-center leading-snug text-slate-950">
                  {template.govLine && (
                    <div style={{ fontSize: `${fontPt}pt` }} className="font-bold text-emerald-950">
                      {toBnDigits(template.govLine)}
                    </div>
                  )}
                  {template.office1 && (
                    <div style={{ fontSize: `${fontPt + 1.5}pt` }} className="font-bold">
                      {toBnDigits(template.office1)}
                    </div>
                  )}
                  <div className="mt-1 bg-[#0d5438] text-white px-3 py-1 border-b-2 border-amber-400 inline-block">
                    <span style={{ fontSize: `${fontPt + 0.8}pt` }} className="font-bold">
                      সমন্বিত সারসংক্ষেপ টপশিট — {toBnDigits(registerTitle)}
                    </span>
                  </div>
                  <div style={{ fontSize: `${Math.max(7.5, fontPt - 1)}pt` }} className="mt-0.5 text-slate-700 font-semibold">
                    অর্থবছর: {toBnDigits(fiscalYearLabelText)} · সময়কাল: {toBnDigits(periodLabelText)}
                  </div>
                </div>
              </OfficialDualLogoHeader>

              {/* ═══ টপশিট-১: স্মারকভিত্তিক বরাদ্দ সমন্বয় ═══ */}
              {plan.showMemoSection && (
                <div className="mt-1.5">
                  <div className="flex items-center justify-between border-b border-emerald-800 pb-0.5 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="bg-emerald-800 text-white text-[7.5pt] font-bold px-1.5 py-0.5">
                        টপশিট-১
                      </span>
                      <span className="text-[9.5pt] font-bold text-slate-950">
                        স্মারকভিত্তিক বরাদ্দ সমন্বয় চিত্র ও সারসংক্ষেপ
                      </span>
                    </div>
                    <span className="text-[7.5pt] font-semibold text-slate-600 tabular-nums">
                      মোট স্মারক: {formatBnInt(memoTopsheet.length)}টি
                    </span>
                  </div>

                  {/* Visual Memo-Linkage Mini Flow Cards (shown cleanly when <= 4 ministry memos) */}
                  {plan.showMemoFlowCards && memoTopsheet.length > 0 && (
                    <div className="space-y-1 mb-2">
                      {memoTopsheet.map((m, idx) => (
                        <div
                          key={`flow-${m.minMemoNo}-${idx}`}
                          className="border border-slate-300 bg-slate-50/70 px-2 py-1 flex items-center gap-1 text-[7.5pt]"
                        >
                          <div className="flex-1 min-w-0 border border-emerald-300 bg-emerald-50/80 px-1.5 py-0.5">
                            <div className="font-bold text-emerald-950 truncate">
                              স্মারক {toBnDigits(m.minMemoNo)}
                            </div>
                            <div className="text-emerald-900 font-bold tabular-nums">
                              {formatBnQty(m.minAllocQty)} মে.টন
                            </div>
                          </div>

                          {showMemoTableDC && (
                            <>
                              <ArrowRight className="h-3 w-3 text-emerald-700 shrink-0" />
                              <div className="flex-1 min-w-0 border border-amber-300 bg-amber-50/80 px-1.5 py-0.5">
                                <div className="font-bold text-amber-950 truncate">
                                  ডিসি: {m.dcItems.length > 0 ? m.dcItems.map((d) => toBnDigits(d.memoNo)).join(', ') : '—'}
                                </div>
                                <div className="text-amber-900 font-bold tabular-nums">
                                  {formatBnQty(m.dcTotalQty)} মে.টন
                                </div>
                              </div>
                            </>
                          )}

                          <ArrowRight className="h-3 w-3 text-amber-700 shrink-0" />
                          <div className="flex-1 min-w-0 border border-blue-300 bg-blue-50/80 px-1.5 py-0.5">
                            <div className="font-bold text-blue-950 truncate">
                              উপ-বরাদ্দ: {toBnDigits(m.subMemosSummary || '—')}
                            </div>
                            <div className="text-blue-900 font-bold tabular-nums">
                              {formatBnQty(m.subTotalQty)} মে.টন ({formatBnInt(m.subEntryCount)}টি)
                            </div>
                          </div>

                          <ArrowRight className="h-3 w-3 text-blue-700 shrink-0" />
                          <div className="flex-1 min-w-0 border border-teal-300 bg-teal-50/80 px-1.5 py-0.5">
                            <div className="font-bold text-teal-950 truncate">
                              ডিও ইস্যু ({formatBnInt(m.doCount)}টি)
                            </div>
                            <div className="text-teal-900 font-bold tabular-nums">
                              {formatBnQty(m.doTotalQty)} মে.টন · বাকি: {formatBnQty(m.remainingQty)}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Memo Reconciliation Table */}
                  <table className="official-table" style={{ fontSize: `${compactFontPt}pt` }}>
                    <thead>
                      <tr>
                        <th style={{ width: '34px' }}>ক্রম</th>
                        <th>{minLabel} (স্মারক ও পরিমাণ)</th>
                        {showMemoTableDC && <th>জেলা প্রশাসক (ডিসি) স্মারক ও বরাদ্দ</th>}
                        <th>{subLabel} (স্মারক ও পরিমাণ)</th>
                        <th>ইস্যুকৃত ডিও</th>
                        <th>ডিও বাকি / অবশিষ্ট</th>
                      </tr>
                    </thead>
                    <tbody>
                      {plan.memoSlice.map((row, idx) => (
                        <tr key={`memo-row-${row.minMemoNo}-${idx}`}>
                          <td className="text-center font-semibold">
                            {toBnDigits(plan.memoStartIdx + idx + 1)}
                          </td>
                          <td className="text-left">
                            <div className="font-bold text-emerald-950">
                              {toBnDigits(row.minMemoNo)}
                            </div>
                            <div className="text-[7.2pt] text-slate-700 tabular-nums">
                              {row.minMemoDate ? `তাং- ${formatBnDate(row.minMemoDate)} · ` : ''}
                              বরাদ্দ: <span className="font-bold">{formatBnQty(row.minAllocQty)}</span> মে.টন
                            </div>
                            {row.minRemainingQty > 0.0005 && (
                              <div className="text-[7pt] text-emerald-800 tabular-nums">
                                অবশিষ্ট: {formatBnQty(row.minRemainingQty)} মে.টন
                              </div>
                            )}
                          </td>
                          {showMemoTableDC && (
                            <td className="text-left">
                              {row.dcItems.length > 0 ? (
                                <div className="space-y-0.5">
                                  {row.dcItems.map((dc, dIdx) => (
                                    <div key={`${dc.memoNo}-${dIdx}`} className="tabular-nums leading-tight">
                                      <span className="font-bold text-amber-950">{toBnDigits(dc.memoNo)}</span>
                                      {dc.memoDate ? ` (${formatBnDate(dc.memoDate)})` : ''} —{' '}
                                      <span className="font-semibold">{formatBnQty(dc.qty)}</span> মে.টন
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-500">—</span>
                              )}
                            </td>
                          )}
                          <td className="text-left">
                            <div className="font-bold text-blue-950 leading-tight">
                              {toBnDigits(row.subMemosSummary || '—')}
                            </div>
                            <div className="text-[7.2pt] text-slate-700 tabular-nums">
                              {formatBnInt(row.subEntryCount)}টি এন্ট্রি · মোট:{' '}
                              <span className="font-bold">{formatBnQty(row.subTotalQty)}</span> মে.টন
                            </div>
                          </td>
                          <td className="text-center tabular-nums">
                            <div className="font-bold text-teal-950">{formatBnQty(row.doTotalQty)} মে.টন</div>
                            <div className="text-[7pt] text-slate-600">{formatBnInt(row.doCount)}টি ডিও</div>
                          </td>
                          <td className="text-right tabular-nums font-bold text-slate-900">
                            {formatBnQty(row.remainingQty)} মে.টন
                          </td>
                        </tr>
                      ))}

                      {plan.showMemoTotal && (
                        <tr className="bg-emerald-50/90 font-bold text-slate-950">
                          <td colSpan={2} className="text-right">
                            সর্বমোট (স্মারকভিত্তিক): {formatBnQty(memoTotals.minAllocQty)} মে.টন
                          </td>
                          {showMemoTableDC && (
                            <td className="text-left tabular-nums">
                              ডিসি মোট: {formatBnQty(memoTotals.dcTotalQty)} মে.টন
                            </td>
                          )}
                          <td className="text-left tabular-nums">
                            উপ-বরাদ্দ: {formatBnQty(memoTotals.subTotalQty)} মে.টন ({formatBnInt(memoTotals.subEntryCount)}টি)
                          </td>
                          <td className="text-center tabular-nums">
                            {formatBnQty(memoTotals.doTotalQty)} মে.টন ({formatBnInt(memoTotals.doCount)}টি)
                          </td>
                          <td className="text-right tabular-nums">
                            {formatBnQty(memoTotals.remainingQty)} মে.টন
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* ═══ টপশিট-২: মাসভিত্তিক সারসংক্ষেপ ছক ═══ */}
              {plan.showMonthSection && (
                <div className={plan.showMemoSection ? 'mt-3' : 'mt-1.5'}>
                  <div className="flex items-center justify-between border-b border-blue-800 pb-0.5 mb-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="bg-blue-800 text-white text-[7.5pt] font-bold px-1.5 py-0.5">
                        {memoTopsheet.length > 0 ? 'টপশিট-২' : 'টপশিট'}
                      </span>
                      <span className="text-[9.5pt] font-bold text-slate-950">
                        মাসভিত্তিক সারসংক্ষেপ ছক (ডিও ইস্যু তারিখ অনুযায়ী)
                      </span>
                    </div>
                    <span className="text-[7.5pt] font-semibold text-slate-600 tabular-nums">
                      সক্রিয় মাস: {formatBnInt(topsheet.length)}টি
                    </span>
                  </div>

                  <table className="official-table" style={{ fontSize: `${compactFontPt}pt` }}>
                    <thead>
                      <tr>
                        <th style={{ width: '34px' }}>ক্রম</th>
                        <th>মাস ও বছর</th>
                        <th>এন্ট্রি</th>
                        {!coverSummary.isChallanLedger ? (
                          <>
                            {coverSummary.hasCardsAndOpeningCols && (
                              <>
                                <th>কার্ড সংখ্যা</th>
                                <th>প্রারম্ভিক মজুদ (মে.টন)</th>
                              </>
                            )}
                            <th>উপ-বরাদ্দ (মে.টন)</th>
                            <th>ডিও সংখ্যা</th>
                            <th>মোট ডিও (মে.টন)</th>
                            {coverSummary.hasChallanCols && (
                              <>
                                <th>মূল চালান (৳)</th>
                                <th>আয়কর চালান (৳)</th>
                              </>
                            )}
                            <th>ডিও বাকি (মে.টন)</th>
                          </>
                        ) : (
                          <>
                            <th>রেকর্ড অনুযায়ী (৳)</th>
                            <th>মোট জমাকৃত (৳)</th>
                            <th>মূল চালান জমা (৳)</th>
                            <th>আয়কর চালান জমা (৳)</th>
                            <th>পার্থক্য / গরমিল (৳)</th>
                          </>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {plan.monthSlice.map((row, idx) => (
                        <tr key={row.monthKey}>
                          <td className="text-center font-semibold">
                            {toBnDigits(plan.monthStartIdx + idx + 1)}
                          </td>
                          <td className="text-left font-bold text-slate-900">
                            {toBnDigits(row.monthLabel)}
                          </td>
                          <td className="text-center tabular-nums">
                            {formatBnInt(row.entryCount)}টি
                          </td>
                          {!coverSummary.isChallanLedger ? (
                            <>
                              {coverSummary.hasCardsAndOpeningCols && (
                                <>
                                  <td className="text-center tabular-nums">
                                    {formatBnInt(row.cardCount || 0)}টি
                                  </td>
                                  <td className="text-right tabular-nums">
                                    {formatBnQty(row.openingStockQty || 0)}
                                  </td>
                                </>
                              )}
                              <td className="text-right tabular-nums">{formatBnQty(row.allocQty)}</td>
                              <td className="text-center tabular-nums">{formatBnInt(row.doCount)}টি</td>
                              <td className="text-right font-bold tabular-nums">
                                {formatBnQty(row.doQty)}
                              </td>
                              {coverSummary.hasChallanCols && (
                                <>
                                  <td className="text-right tabular-nums">
                                    {formatBnMoney(row.mainChallanAmt)}
                                  </td>
                                  <td className="text-right tabular-nums">
                                    {formatBnMoney(row.taxChallanAmt)}
                                  </td>
                                </>
                              )}
                              <td className="text-right tabular-nums">
                                {formatBnQty(row.balanceAmtOrQty)}
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(row.recordedAmt || 0)}
                              </td>
                              <td className="text-right font-bold tabular-nums">
                                {formatBnMoney(row.depositedAmt || 0)}
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(row.mainChallanAmt)}
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(row.taxChallanAmt)}
                              </td>
                              <td className="text-right tabular-nums">
                                {row.balanceAmtOrQty >= 0 ? '+' : '-'}
                                {formatBnMoney(Math.abs(row.balanceAmtOrQty))}
                              </td>
                            </>
                          )}
                        </tr>
                      ))}

                      {plan.showMonthTotal && (
                        <tr className="bg-blue-50/90 font-bold text-slate-950">
                          <td colSpan={2} className="text-right">
                            সর্বমোট (সকল মাস)
                          </td>
                          <td className="text-center tabular-nums">
                            {formatBnInt(monthGrandTotals.entryCount)}টি
                          </td>
                          {!coverSummary.isChallanLedger ? (
                            <>
                              {coverSummary.hasCardsAndOpeningCols && (
                                <>
                                  <td className="text-center tabular-nums">
                                    {formatBnInt(monthGrandTotals.cardCount)}টি
                                  </td>
                                  <td className="text-right tabular-nums">
                                    {formatBnQty(monthGrandTotals.openingStockQty)} মে.টন
                                  </td>
                                </>
                              )}
                              <td className="text-right tabular-nums">
                                {formatBnQty(monthGrandTotals.allocQty)} মে.টন
                              </td>
                              <td className="text-center tabular-nums">
                                {formatBnInt(monthGrandTotals.doCount)}টি
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnQty(monthGrandTotals.doQty)} মে.টন
                              </td>
                              {coverSummary.hasChallanCols && (
                                <>
                                  <td className="text-right tabular-nums">
                                    {formatBnMoney(monthGrandTotals.mainChallanAmt)} ৳
                                  </td>
                                  <td className="text-right tabular-nums">
                                    {formatBnMoney(monthGrandTotals.taxChallanAmt)} ৳
                                  </td>
                                </>
                              )}
                              <td className="text-right tabular-nums">
                                {formatBnQty(monthGrandTotals.balanceAmtOrQty)} মে.টন
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(monthGrandTotals.recordedAmt)} ৳
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(monthGrandTotals.depositedAmt)} ৳
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(monthGrandTotals.mainChallanAmt)} ৳
                              </td>
                              <td className="text-right tabular-nums">
                                {formatBnMoney(monthGrandTotals.taxChallanAmt)} ৳
                              </td>
                              <td className="text-right tabular-nums">
                                {monthGrandTotals.balanceAmtOrQty >= 0 ? '+' : '-'}
                                {formatBnMoney(Math.abs(monthGrandTotals.balanceAmtOrQty))} ৳
                              </td>
                            </>
                          )}
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {isLastPage && (
                <div className="mt-3 flex justify-between items-end px-1 text-[8.5pt]">
                  <div className="text-slate-700 leading-snug max-w-[62%]">
                    <div className="font-bold text-slate-900">সমন্বয় ও টপশিট নোট:</div>
                    <div>
                      উপরিউক্ত স্মারকভিত্তিক ও মাসভিত্তিক সারসংক্ষেপের প্রতিটি বিস্তারিত এন্ট্রি, স্মারক ও ডিও বিবরণী পরবর্তী রেজিস্টার পাতাসমূহে সংরক্ষিত রয়েছে।
                    </div>
                  </div>
                  {!isUnsignedTopsheet && (
                    <div className="w-52 text-center shrink-0">
                      {sigSrc && (
                        <div className="flex justify-center items-end mb-0.5" style={{ minHeight: '24px' }}>
                          <img
                            src={sigSrc}
                            alt="স্বাক্ষর"
                            crossOrigin="anonymous"
                            style={{ maxHeight: '24px', maxWidth: '140px', objectFit: 'contain' }}
                          />
                        </div>
                      )}
                      <div className="border-t border-slate-700 pt-0.5 font-bold leading-tight text-slate-900">
                        <div>{toBnDigits(officer.officerName || 'উপজেলা খাদ্য নিয়ন্ত্রক')}</div>
                        <div className="font-semibold text-[8pt]">
                          {toBnDigits(officer.officerDesignation || '')}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div
              style={{ fontSize: `${Math.max(7.2, fontPt - 1.5)}pt` }}
              className="pt-1 border-t border-slate-200 flex justify-between items-center text-slate-500 shrink-0 bg-white"
            >
              <span>
                {toBnDigits(template.office1)}, {toBnDigits(template.office2)}
              </span>
              <span className="font-semibold text-emerald-900 tabular-nums">
                টপশিট পাতা {toBnDigits(pageIdx + 1)} / {toBnDigits(pagePlans.length)}
              </span>
            </div>
          </div>
        );
      })}
    </>
  );
};
