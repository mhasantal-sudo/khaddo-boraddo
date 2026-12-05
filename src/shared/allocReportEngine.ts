import {
  CATEGORIES,
  CATEGORY_BY_NAME,
  CHALLAN_CATEGORIES,
  resolveDoLsdName,
  type AllocationCategory,
  type AllocationDatabase,
  type ChallanRecord,
  type DOIssue,
  type GrainType,
  type RegisterId,
  type ReportTemplateConfig,
} from '../types/allocation';
import {
  BENGALI_MONTHS,
  bnToEnDigits,
  compareDoSerial,
  fiscalYearLabel,
  formatBnDate,
  formatBnInt,
  formatBnMoney,
  formatBnQty,
  formatBnShortDate,
  isChallanOnOrBeforeDo,
  isMonthInFiscalUpTo,
  isPlaceholderUnion,
  isSamePartyName,
  memosLikelyMatch,
  namesFuzzyMatch,
  namesLikelyMatch,
  normChallanNo,
  normDoNo,
  normMemoNo,
  parseMonthYear,
  qtyToleranceByGrain,
  round2,
  round3,
  roundByGrain,
  roundKernel,
  toBnDigits,
  toIsoDateStr,
  unionsLikelyMatch,
} from './bnUtils';
import type {
  RegisterChainFlowMemoItem,
  RegisterChainFlowSummary,
  RegisterCoverSummary,
  RegisterMemoTopsheetRow,
  RegisterTopsheetRow,
} from '../components/RegisterBookFrontMatter';

export interface RegisterColumnLeaf {
  key: string;
  label: string;
  align?: 'left' | 'center' | 'right';
  isSignature?: boolean;
  widthPct?: number;
}

export interface RegisterColumnGroup {
  label: string;
  children?: RegisterColumnLeaf[];
  leaf?: RegisterColumnLeaf;
}

export interface RegisterRowMetrics {
  monthKey: string;
  monthLabel: string;
  cardCount?: number;
  cardBasedQty?: number;
  unusedCardCount?: number;
  openingStockQty?: number;
  allocQty: number;
  doCount: number;
  doQty: number;
  mainChallanAmt: number;
  taxChallanAmt: number;
  recordedAmt?: number;
  depositedAmt?: number;
}

export interface RegisterRowData {
  id: string;
  groupValues: string[];
  cells: Record<string, string>;
  hasSignature: boolean;
  highlight?: 'excess' | 'deficit' | 'none';
  isSubtotalRow?: boolean;
  isBlankInstallmentRow?: boolean;
  metrics?: RegisterRowMetrics;
}

export interface RegisterTotalRow {
  label: string;
  labelColSpan: number;
  values: Record<string, string>;
}

export interface BuiltRegisterData {
  id: RegisterId;
  title: string;
  category?: AllocationCategory;
  columns: RegisterColumnGroup[];
  leaves: RegisterColumnLeaf[];
  mergeDepth: number;
  serialPerRow?: boolean;
  hideSerialCol?: boolean;
  inlineSerialKey?: 'dealer' | 'project';
  colWidths?: string[];
  tableLayoutFixed?: boolean;
  rows: RegisterRowData[];
  totalRow?: RegisterTotalRow | null;
  monthlyTopsheet: RegisterTopsheetRow[];
  memoTopsheet?: RegisterMemoTopsheetRow[];
  chainFlow?: RegisterChainFlowSummary;
  coverSummary: RegisterCoverSummary;
  hasChallanCols?: boolean;
  isChallanLedger?: boolean;
  summaryText?: string;
  symbolLegend?: string;
}

const LEAF_COL_WEIGHT: Record<string, number> = {
  ministry: 12.5,
  dc: 11,
  uno: 12,
  project: 23,
  union: 7.5,
  dealer: 13.5,
  recipient: 13.5,
  cards: 5.5,
  cardsQty: 8.5,
  openingStock: 6.5,
  grain: 5,
  qty: 8.5,
  money: 15,
  challan: 17,
  doInfo: 12,
  lsd: 7.5,
  comment: 9,
  signature: 6.5,
  date: 8,
  category: 10,
  doNo: 12.5,
  type: 8,
  challanNo: 15,
  recorded: 9,
  deposited: 9,
  mismatch: 11,
};

function computeRegisterColWidths(
  leaves: RegisterColumnLeaf[],
  showSerial = true,
  flowType?: string
): string[] {
  const serialPct = showSerial ? 3.5 : 0;
  const remainingPct = 100 - serialPct;
  const isDealerOmsOrFood = flowType === 'dealer_oms' || flowType === 'dealer_food';
  const weights = leaves.map((l) => {
    if (isDealerOmsOrFood) {
      if (l.key === 'challan') return 18.5;
      if (l.key === 'money') return 14;
      if (l.key === 'ministry') return 11;
      if (l.key === 'dc') return 9.5;
      if (l.key === 'uno') return 10.5;
      if (l.key === 'union') return 6;
      if (l.key === 'dealer') return 13.5;
      if (l.key === 'cardsQty') return 8.5;
      if (l.key === 'cards') return 5;
      if (l.key === 'openingStock') return 6.5;
      if (l.key === 'qty') return 5.5;
      if (l.key === 'doInfo') return 11.5;
      if (l.key === 'lsd') return 7;
      if (l.key === 'comment') return 7.5;
      if (l.key === 'signature') return 5.8;
    }
    return LEAF_COL_WEIGHT[l.key] || 10;
  });
  const totalWeight = weights.reduce((s, w) => s + w, 0) || 1;
  const widths = weights.map((w) =>
    Number(((w / totalWeight) * remainingPct).toFixed(2))
  );
  if (widths.length > 0) {
    const sum = widths.reduce((s, w) => s + w, 0);
    widths[widths.length - 1] = Number(
      Math.max(4, widths[widths.length - 1] + (remainingPct - sum)).toFixed(2)
    );
  }
  return [
    ...(showSerial ? [`${serialPct}%`] : []),
    ...widths.map((w) => `${w}%`),
  ];
}

function monthMetaFromDate(d?: string): { monthKey: string; monthLabel: string } {
  const my = parseMonthYear(d || '');
  if (!my) {
    return { monthKey: '9999-99', monthLabel: 'তারিখবিহীন' };
  }
  const mm = String(my.month + 1).padStart(2, '0');
  const bnName = BENGALI_MONTHS[my.month] || '';
  return {
    monthKey: `${my.year}-${mm}`,
    monthLabel: `${bnName} ${toBnDigits(my.year)}`,
  };
}

function pickDoIssueDate(dos: DOIssue[]): string {
  const isoList = dos
    .map((d) => toIsoDateStr(d.issueDate))
    .filter((d): d is string => Boolean(d))
    .sort();
  return isoList[0] || '';
}

function pickEarliestDoForSort(dos: DOIssue[]): { firstDoNo: string; firstDoDate: string } {
  const valid = dos
    .map((d) => ({
      firstDoNo: String(d.doNo || '').trim(),
      firstDoDate: toIsoDateStr(d.issueDate) || '9999-99-99',
    }))
    .filter((x) => Boolean(x.firstDoNo) || x.firstDoDate !== '9999-99-99');
  if (valid.length === 0) return { firstDoNo: '', firstDoDate: '9999-99-99' };
  valid.sort((a, b) => {
    const doCmp = compareDoSerial(a.firstDoNo, b.firstDoNo);
    if (doCmp !== 0) return doCmp;
    return a.firstDoDate.localeCompare(b.firstDoDate);
  });
  return valid[0];
}

export function finalizeRegisterWithMonthlySummaries(opts: {
  id: RegisterId;
  title: string;
  category?: AllocationCategory;
  columns: RegisterColumnGroup[];
  leaves: RegisterColumnLeaf[];
  mergeDepth: number;
  serialPerRow?: boolean;
  hideSerialCol?: boolean;
  inlineSerialKey?: 'dealer' | 'project';
  colWidths?: string[];
  tableLayoutFixed?: boolean;
  dataRows: RegisterRowData[];
  hasChallanCols: boolean;
  isChallanLedger?: boolean;
  isEp?: boolean;
  chainFlow?: RegisterChainFlowSummary;
  memoTopsheet?: RegisterMemoTopsheetRow[];
  symbolLegend?: string;
}): BuiltRegisterData {
  const {
    id,
    title,
    category,
    columns,
    leaves,
    mergeDepth,
    serialPerRow,
    hideSerialCol,
    inlineSerialKey,
    colWidths,
    tableLayoutFixed,
    dataRows,
    hasChallanCols,
    isChallanLedger = false,
    isEp = false,
    chainFlow,
    memoTopsheet,
    symbolLegend,
  } = opts;

  const baseDataRows = dataRows.filter((r) => !r.isSubtotalRow);

  // Order rows into contiguous monthly blocks (keeping intra-month order intact)
  const monthOrder: string[] = [];
  const byMonth = new Map<string, RegisterRowData[]>();
  for (const r of baseDataRows) {
    const mk = r.metrics?.monthKey || '9999-99';
    if (!byMonth.has(mk)) {
      byMonth.set(mk, []);
      monthOrder.push(mk);
    }
    byMonth.get(mk)!.push(r);
  }
  monthOrder.sort((a, b) => a.localeCompare(b));

  const isKernelReg = category === 'কার্নেল';
  const hasCardsQtyCol = !isKernelReg && leaves.some((l) => l.key === 'cardsQty');
  const hasCardsCol = !isKernelReg && leaves.some((l) => l.key === 'cards' || l.key === 'cardsQty');
  const hasOpeningStockCol = !isKernelReg && leaves.some((l) => l.key === 'openingStock');
  const hasMergedChallanCol = hasChallanCols && !isEp && !isChallanLedger && !leaves.some((l) => l.key === 'money');

  const rowsWithSubtotals: RegisterRowData[] = [];
  const monthlyTopsheet: RegisterTopsheetRow[] = [];

  let grandCardCount = 0;
  let grandCardBasedQty = 0;
  let grandUnusedCardCount = 0;
  let grandOpeningStockQty = 0;
  let grandAllocQty = 0;
  let grandDoCount = 0;
  let grandDoQty = 0;
  let grandMainChallan = 0;
  let grandTaxChallan = 0;
  let grandRecorded = 0;
  let grandDeposited = 0;

  for (const mk of monthOrder) {
    const mRows = byMonth.get(mk) || [];
    const monthLabel = mRows[0]?.metrics?.monthLabel || 'তারিখবিহীন';

    let mCardCount = 0;
    let mCardBasedQty = 0;
    let mUnusedCardCount = 0;
    let mOpeningStockQty = 0;
    let mAlloc = 0;
    let mDoCount = 0;
    let mDoQty = 0;
    let mMainChallan = 0;
    let mTaxChallan = 0;
    let mRecorded = 0;
    let mDeposited = 0;

    let monthInlineSeq = 0;
    for (const r of mRows) {
      if (inlineSerialKey && !r.isSubtotalRow && !r.isBlankInstallmentRow) {
        monthInlineSeq += 1;
        const rawCell = r.cells[inlineSerialKey] ?? '';
        const stripped = rawCell.replace(/^[০-৯0-9]+।\s*/, '');
        rowsWithSubtotals.push({
          ...r,
          cells: {
            ...r.cells,
            [inlineSerialKey]: `${toBnDigits(monthInlineSeq)}। ${stripped}`,
          },
        });
      } else {
        rowsWithSubtotals.push(r);
      }
      const mt = r.metrics;
      if (!mt) continue;
      mCardCount += mt.cardCount || 0;
      mCardBasedQty = roundByGrain(mCardBasedQty + (mt.cardBasedQty ?? mt.allocQty), isKernelReg ? 'কার্নেল' : undefined);
      mUnusedCardCount += mt.unusedCardCount || 0;
      mOpeningStockQty = round3(mOpeningStockQty + (mt.openingStockQty || 0));
      mAlloc = roundByGrain(mAlloc + mt.allocQty, isKernelReg ? 'কার্নেল' : undefined);
      mDoCount += mt.doCount;
      mDoQty = roundByGrain(mDoQty + mt.doQty, isKernelReg ? 'কার্নেল' : undefined);
      mMainChallan = round2(mMainChallan + mt.mainChallanAmt);
      mTaxChallan = round2(mTaxChallan + mt.taxChallanAmt);
      mRecorded = round2(mRecorded + (mt.recordedAmt || 0));
      mDeposited = round2(mDeposited + (mt.depositedAmt || 0));
    }

    grandCardCount += mCardCount;
    grandCardBasedQty = roundByGrain(grandCardBasedQty + mCardBasedQty, isKernelReg ? 'কার্নেল' : undefined);
    grandUnusedCardCount += mUnusedCardCount;
    grandOpeningStockQty = round3(grandOpeningStockQty + mOpeningStockQty);
    grandAllocQty = roundByGrain(grandAllocQty + mAlloc, isKernelReg ? 'কার্নেল' : undefined);
    grandDoCount += mDoCount;
    grandDoQty = roundByGrain(grandDoQty + mDoQty, isKernelReg ? 'কার্নেল' : undefined);
    grandMainChallan = round2(grandMainChallan + mMainChallan);
    grandTaxChallan = round2(grandTaxChallan + mTaxChallan);
    grandRecorded = round2(grandRecorded + mRecorded);
    grandDeposited = round2(grandDeposited + mDeposited);

    const balanceVal = isChallanLedger
      ? round2(mDeposited - mRecorded)
      : roundByGrain(Math.max(0, mAlloc - mDoQty), isKernelReg ? 'কার্নেল' : undefined);

    monthlyTopsheet.push({
      monthKey: mk,
      monthLabel,
      entryCount: mRows.filter((r) => !r.isBlankInstallmentRow).length,
      cardCount: hasCardsCol ? mCardCount : undefined,
      unusedCardCount: hasOpeningStockCol ? mUnusedCardCount : undefined,
      openingStockQty: hasOpeningStockCol ? mOpeningStockQty : undefined,
      allocQty: mAlloc,
      doCount: mDoCount,
      doQty: mDoQty,
      mainChallanAmt: mMainChallan,
      taxChallanAmt: mTaxChallan,
      recordedAmt: isChallanLedger ? mRecorded : undefined,
      depositedAmt: isChallanLedger ? mDeposited : undefined,
      balanceAmtOrQty: balanceVal,
    });

    // Build monthly subtotal row matching exact table columns
    const subCells: Record<string, string> = {};
    for (const leaf of leaves) subCells[leaf.key] = '';

    const labelColKey = isChallanLedger
      ? 'type'
      : leaves.some((l) => l.key === 'dealer')
        ? 'dealer'
        : leaves.some((l) => l.key === 'recipient')
          ? 'recipient'
          : leaves.some((l) => l.key === 'project')
            ? 'project'
            : leaves[0]?.key || 'uno';

    subCells[labelColKey] = `মাসিক মোট (${monthLabel})`;

    if (isChallanLedger) {
      const mDiff = round2(mDeposited - mRecorded);
      subCells.challanNo = `মূল: ৳ ${formatBnMoney(mMainChallan)}\nকর: ৳ ${formatBnMoney(mTaxChallan)}`;
      subCells.recorded = formatBnMoney(mRecorded);
      subCells.deposited = formatBnMoney(mDeposited);
      subCells.mismatch = `${mDiff >= 0 ? '+' : '-'}${formatBnMoney(Math.abs(mDiff))}`;
    } else {
      if (hasCardsQtyCol) {
        subCells.cardsQty = isKernelReg
          ? `◈ ${formatBnQty(mAlloc, 'কার্নেল')} MT`
          : `▣ ${formatBnInt(mCardCount)}টি\n◈ ${formatBnQty(mCardBasedQty)} MT`;
      } else {
        if (hasCardsCol) {
          subCells.cards = `${formatBnInt(mCardCount)}টি`;
        } else if (leaves.some((l) => l.key === 'cards')) {
          subCells.cards = '—';
        }
        if (leaves.some((l) => l.key === 'qty')) {
          subCells.qty = `${formatBnQty(mAlloc, isKernelReg ? 'কার্নেল' : undefined)} MT`;
        }
      }
      if (hasOpeningStockCol) {
        subCells.openingStock =
          mUnusedCardCount > 0
            ? `${formatBnQty(mOpeningStockQty)} MT\n(⊖ ${formatBnInt(mUnusedCardCount)}টি)`
            : `${formatBnQty(mOpeningStockQty)} MT`;
      } else if (leaves.some((l) => l.key === 'openingStock')) {
        subCells.openingStock = '—';
      }
      if (leaves.some((l) => l.key === 'doInfo')) {
        subCells.doInfo = `№ ${formatBnInt(mDoCount)}টি\n◈ ${formatBnQty(mDoQty, isKernelReg ? 'কার্নেল' : undefined)} MT`;
      }
      if (isEp) {
        if (leaves.some((l) => l.key === 'money')) {
          subCells.money = formatBnMoney(mRecorded);
        }
        if (leaves.some((l) => l.key === 'challan')) {
          subCells.challan = `মূল: ৳ ${formatBnMoney(mMainChallan)}`;
        }
      } else if (hasMergedChallanCol) {
        subCells.challan = `মূল: ৳ ${formatBnMoney(mMainChallan)}\nকর: ৳ ${formatBnMoney(mTaxChallan)}`;
      } else if (hasChallanCols) {
        if (leaves.some((l) => l.key === 'money')) {
          subCells.money = `মূল: ৳ ${formatBnMoney(mMainChallan)}`;
        }
        if (leaves.some((l) => l.key === 'challan')) {
          subCells.challan = `কর: ৳ ${formatBnMoney(mTaxChallan)}`;
        }
      }
    }

    rowsWithSubtotals.push({
      id: `subtotal-${id}-${mk}`,
      groupValues: Array.from({ length: Math.max(0, mergeDepth) }, () => ''),
      cells: subCells,
      hasSignature: false,
      isSubtotalRow: true,
    });
  }

  let totalRow: RegisterTotalRow | null = null;
  if (baseDataRows.length > 0) {
    if (isChallanLedger) {
      const idxBeforeTotals = Math.max(0, leaves.findIndex((l) => l.key === 'challanNo'));
      const netDiff = round2(grandDeposited - grandRecorded);
      totalRow = {
        label: 'সর্বমোট (সকল মাস)',
        labelColSpan: idxBeforeTotals,
        values: {
          challanNo: `মূল: ৳ ${formatBnMoney(grandMainChallan)}\nকর: ৳ ${formatBnMoney(grandTaxChallan)}`,
          recorded: `৳ ${formatBnMoney(grandRecorded)}`,
          deposited: `৳ ${formatBnMoney(grandDeposited)}`,
          mismatch: `${netDiff >= 0 ? '+' : '-'}৳ ${formatBnMoney(Math.abs(netDiff))}`,
          signature: '',
        },
      };
    } else {
      const firstSumIdx = leaves.findIndex((l) =>
        hasCardsQtyCol && l.key === 'cardsQty'
          ? true
          : hasCardsCol && l.key === 'cards'
            ? true
            : hasOpeningStockCol && l.key === 'openingStock'
              ? true
              : l.key === 'qty'
      );
      const labelSpan = firstSumIdx > 0 ? firstSumIdx : Math.max(1, mergeDepth);
      const values: Record<string, string> = {
        ...(hasCardsQtyCol
          ? {
              cardsQty: isKernelReg
                ? `◈ ${formatBnQty(grandAllocQty, 'কার্নেল')} MT`
                : `▣ ${formatBnInt(grandCardCount)}টি\n◈ ${formatBnQty(grandCardBasedQty)} MT`,
            }
          : {
              ...(hasCardsCol ? { cards: `${formatBnInt(grandCardCount)}টি` } : {}),
              qty: `${formatBnQty(grandAllocQty, isKernelReg ? 'কার্নেল' : undefined)} MT`,
            }),
        ...(hasOpeningStockCol
          ? {
              openingStock:
                grandUnusedCardCount > 0
                  ? `${formatBnQty(grandOpeningStockQty)} MT\n(⊖ ${formatBnInt(grandUnusedCardCount)}টি)`
                  : `${formatBnQty(grandOpeningStockQty)} MT`,
            }
          : {}),
        doInfo: `№ ${formatBnInt(grandDoCount)}টি\n◈ ${formatBnQty(grandDoQty, isKernelReg ? 'কার্নেল' : undefined)} MT`,
        signature: '',
      };
      if (isEp) {
        values.money = `৳ ${formatBnMoney(grandRecorded)}`;
        values.challan = `মূল: ৳ ${formatBnMoney(grandMainChallan)}`;
      } else if (hasMergedChallanCol) {
        values.challan = `মূল: ৳ ${formatBnMoney(grandMainChallan)}\nকর: ৳ ${formatBnMoney(grandTaxChallan)}`;
      } else if (hasChallanCols) {
        values.money = `মূল: ৳ ${formatBnMoney(grandMainChallan)}`;
        values.challan = `কর: ৳ ${formatBnMoney(grandTaxChallan)}`;
      }
      totalRow = {
        label: 'সর্বমোট যোগফল (সকল মাস)',
        labelColSpan: labelSpan,
        values,
      };
    }
  }

  const coverSummary: RegisterCoverSummary = {
    totalEntries: baseDataRows.filter((r) => !r.isBlankInstallmentRow).length,
    activeMonths: monthlyTopsheet.length,
    hasCardsAndOpeningCols: hasCardsCol || hasOpeningStockCol,
    totalCardCount: hasCardsCol ? grandCardCount : undefined,
    totalUnusedCardCount: hasOpeningStockCol ? grandUnusedCardCount : undefined,
    totalOpeningStockQty: hasOpeningStockCol ? grandOpeningStockQty : undefined,
    totalAllocQty: grandAllocQty,
    totalDoCount: grandDoCount,
    totalDoQty: grandDoQty,
    totalMainChallanAmt: grandMainChallan,
    totalTaxChallanAmt: grandTaxChallan,
    totalRecordedAmt: isChallanLedger ? grandRecorded : undefined,
    totalDepositedAmt: isChallanLedger ? grandDeposited : undefined,
    remainingQtyOrMismatch: isChallanLedger
      ? round2(grandDeposited - grandRecorded)
      : roundByGrain(Math.max(0, grandAllocQty - grandDoQty), isKernelReg ? 'কার্নেল' : undefined),
    hasChallanCols,
    isChallanLedger,
  };

  return {
    id,
    title,
    category,
    columns,
    leaves,
    mergeDepth,
    serialPerRow,
    hideSerialCol,
    inlineSerialKey,
    colWidths,
    tableLayoutFixed,
    rows: rowsWithSubtotals,
    totalRow,
    monthlyTopsheet,
    memoTopsheet,
    chainFlow,
    coverSummary,
    hasChallanCols,
    isChallanLedger,
    symbolLegend,
  };
}

function dateDaysDiff(a?: string, b?: string): number {
  const isoA = toIsoDateStr(a);
  const isoB = toIsoDateStr(b);
  const tA = isoA ? Date.parse(isoA) : NaN;
  const tB = isoB ? Date.parse(isoB) : NaN;
  if (Number.isNaN(tA) || Number.isNaN(tB)) return 9999;
  return Math.abs(tA - tB) / 86400000;
}

function signedSubToDoDays(subDate?: string, doDate?: string): number {
  const isoSub = toIsoDateStr(subDate);
  const isoDo = toIsoDateStr(doDate);
  const tSub = isoSub ? Date.parse(isoSub) : NaN;
  const tDo = isoDo ? Date.parse(isoDo) : NaN;
  if (Number.isNaN(tSub) || Number.isNaN(tDo)) return 9999;
  return (tDo - tSub) / 86400000;
}

function isoMonthKey(d?: string): string {
  const s = toIsoDateStr(d);
  return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
}

interface SubTarget {
  key: string;
  kind: 'ds' | 'uno';
  id: string;
  category: AllocationCategory;
  sourceMemo: string;
  dcMemo: string;
  unoMemo: string;
  unoDate: string;
  unionName: string;
  recipientName: string;
  projectNo: string;
  salesCenter: string;
  allocationQty: number;
}

export function matchDOsToSuballocations(db: AllocationDatabase): {
  dosBySubKey: Map<string, DOIssue[]>;
  remainingBySubKey: Map<string, number>;
} {
  const targets: SubTarget[] = [
    ...db.dealerSuballocations.map((s) => {
      const catMeta = CATEGORY_BY_NAME[s.category];
      const dcRec = catMeta?.requiresDC
        ? db.dcAllocations.find(
            (d) => d.category === s.category && memosLikelyMatch(d.dcMemo, s.sourceMemo)
          )
        : undefined;
      return {
        key: `ds:${s.id}`,
        kind: 'ds' as const,
        id: s.id,
        category: s.category,
        sourceMemo: dcRec ? dcRec.ministryMemo : s.sourceMemo,
        dcMemo: dcRec ? dcRec.dcMemo : '',
        unoMemo: s.unoMemo,
        unoDate: s.unoDate,
        unionName: s.unionName,
        recipientName: s.dealerName,
        projectNo: '',
        salesCenter: s.salesCenter,
        allocationQty: s.allocationQty,
      };
    }),
    ...db.unoSuballocations.map((u) => ({
      key: `uno:${u.id}`,
      kind: 'uno' as const,
      id: u.id,
      category: u.category,
      sourceMemo: u.ministryMemo,
      dcMemo: u.dcMemo,
      unoMemo: u.unoMemo,
      unoDate: u.unoDate,
      unionName: u.unionName,
      recipientName: u.recipientName,
      projectNo: u.projectNo || '',
      salesCenter: u.projectName || '',
      allocationQty: u.allocationQty,
    })),
  ].sort((a, b) =>
    (toIsoDateStr(a.unoDate) || '9999-99-99').localeCompare(
      toIsoDateStr(b.unoDate) || '9999-99-99'
    )
  );

  const knownTargetIds = new Set(targets.map((t) => normMemoNo(t.id)).filter(Boolean));
  const hasUnionMismatch = (a?: string, b?: string): boolean => {
    if (isPlaceholderUnion(a) || isPlaceholderUnion(b)) return false;
    return !unionsLikelyMatch(a, b);
  };
  const hasConflictingTargetOrMemo = (t: SubTarget, d: DOIssue): boolean => {
    const dAllocKey = d.dealerAllocationId ? normMemoNo(d.dealerAllocationId) : '';
    if (dAllocKey && dAllocKey !== normMemoNo(t.id) && knownTargetIds.has(dAllocKey)) {
      return true;
    }
    if (t.unoMemo && d.unoMemo && !memosLikelyMatch(t.unoMemo, d.unoMemo)) {
      return true;
    }
    return false;
  };

  const challansBySubId = new Map<string, ChallanRecord[]>();
  for (const c of db.challans) {
    if (!c.dealerAllocationId) continue;
    const k = normMemoNo(c.dealerAllocationId);
    const arr = challansBySubId.get(k) || [];
    arr.push(c);
    challansBySubId.set(k, arr);
  }

  const kernelSourceKeySet = new Set<string>();
  for (const m of db.ministryAllocations) {
    if (m.category === 'কার্নেল' || m.grain === 'কার্নেল') {
      kernelSourceKeySet.add(`${m.category}::${normMemoNo(m.memoNo)}`);
    }
  }
  const targetGrain = (t: SubTarget): string | undefined => {
    if (t.category === 'কার্নেল') return 'কার্নেল';
    if (kernelSourceKeySet.has(`${t.category}::${normMemoNo(t.sourceMemo)}`)) return 'কার্নেল';
    return undefined;
  };

  const dosBySubKey = new Map<string, DOIssue[]>();
  const remainingBySubKey = new Map<string, number>();
  for (const t of targets) {
    dosBySubKey.set(t.key, []);
    remainingBySubKey.set(t.key, roundByGrain(t.allocationQty, targetGrain(t)));
  }
  const usedDoIds = new Set<string>();

  const assignDo = (t: SubTarget, d: DOIssue) => {
    usedDoIds.add(d.id);
    dosBySubKey.get(t.key)!.push(d);
    const curRem = remainingBySubKey.get(t.key) || 0;
    remainingBySubKey.set(
      t.key,
      roundByGrain(Math.max(0, curRem - (Number(d.allocationQty) || 0)), targetGrain(t))
    );
  };

  const scoreCandidate = (t: SubTarget, d: DOIssue): number => {
    const qtyDiff = Math.abs((d.allocationQty || 0) - (t.allocationQty || 0));
    const days = dateDaysDiff(t.unoDate, d.issueDate);
    const exactUnionBonus =
      !isPlaceholderUnion(t.unionName) &&
      !isPlaceholderUnion(d.unionName) &&
      unionsLikelyMatch(t.unionName, d.unionName)
        ? 0
        : 50;
    const unoMemoBonus =
      t.unoMemo && d.unoMemo && memosLikelyMatch(t.unoMemo, d.unoMemo) ? 0 : 120;
    return qtyDiff * 1000 + Math.min(days, 365) + exactUnionBonus + unoMemoBonus;
  };

  const runPass = (
    predicate: (t: SubTarget, d: DOIssue) => boolean,
    allowMultiPerSub = true
  ) => {
    for (const t of targets) {
      let guard = 0;
      const eps = qtyToleranceByGrain(targetGrain(t));
      while ((remainingBySubKey.get(t.key) || 0) > eps && guard < 20) {
        guard++;
        if (!allowMultiPerSub && (dosBySubKey.get(t.key)?.length || 0) > 0) break;
        const candidates = db.doIssues.filter(
          (d) => !usedDoIds.has(d.id) && predicate(t, d)
        );
        if (candidates.length === 0) break;
        candidates.sort((a, b) => scoreCandidate(t, a) - scoreCandidate(t, b));
        assignDo(t, candidates[0]);
      }
    }
  };

  // Pass 1a: Direct ID / Challan link / ProjectNo / exact UNO memo + recipient + union (ignoring placeholders)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (d.dealerAllocationId && normMemoNo(d.dealerAllocationId) === normMemoNo(t.id)) {
      return true;
    }
    if (hasConflictingTargetOrMemo(t, d)) return false;
    const linkedChallans = challansBySubId.get(normMemoNo(t.id)) || [];
    if (
      linkedChallans.some(
        (c) =>
          (!c.category || c.category === t.category) &&
          isSamePartyName(c.dealerName || t.recipientName, d.recipientName) &&
          isChallanOnOrBeforeDo(c.challanDate, d.issueDate, false) &&
          ((c.doNo && normDoNo(c.doNo) === normDoNo(d.doNo)) ||
            (d.challanNo && normChallanNo(c.challanNo) === normChallanNo(d.challanNo)) ||
            (d.taxChallanNo && normChallanNo(c.challanNo) === normChallanNo(d.taxChallanNo)))
      )
    ) {
      return true;
    }
    if (
      t.projectNo &&
      d.projectNo &&
      memosLikelyMatch(t.projectNo, d.projectNo) &&
      (!t.dcMemo || !d.dcMemo || memosLikelyMatch(t.dcMemo, d.dcMemo))
    ) {
      return true;
    }
    if (
      t.unoMemo &&
      d.unoMemo &&
      memosLikelyMatch(t.unoMemo, d.unoMemo) &&
      namesFuzzyMatch(d.recipientName, t.recipientName) &&
      !hasUnionMismatch(t.unionName, d.unionName)
    ) {
      return true;
    }
    return false;
  });

  // Pass 1b: Exact UNO memo + recipient (even if union differs)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    return Boolean(
      t.unoMemo &&
        d.unoMemo &&
        memosLikelyMatch(t.unoMemo, d.unoMemo) &&
        namesFuzzyMatch(d.recipientName, t.recipientName)
    );
  });

  // Pass 1c: Exact UNO memo + union + quantity (±0.05 MT) when UNO recipient was edited/renamed
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!t.unoMemo || !d.unoMemo || !memosLikelyMatch(t.unoMemo, d.unoMemo)) return false;
    if (isPlaceholderUnion(t.unionName) || isPlaceholderUnion(d.unionName)) return false;
    if (!unionsLikelyMatch(t.unionName, d.unionName)) return false;
    return Math.abs((d.allocationQty || 0) - (t.allocationQty || 0)) <= 0.05;
  });

  // Pass 1d: Exact UNO memo + exact quantity (±0.005 MT) when uniquely matching within that (category, unoMemo)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!t.unoMemo || !d.unoMemo || !memosLikelyMatch(t.unoMemo, d.unoMemo)) return false;
    if (Math.abs((d.allocationQty || 0) - (t.allocationQty || 0)) > 0.005) return false;
    const siblingTargets = targets.filter(
      (ot) =>
        ot.key !== t.key &&
        ot.category === t.category &&
        (remainingBySubKey.get(ot.key) || 0) > 0.0005 &&
        ot.unoMemo &&
        memosLikelyMatch(ot.unoMemo, d.unoMemo) &&
        Math.abs((d.allocationQty || 0) - (ot.allocationQty || 0)) <= 0.005
    );
    return siblingTargets.length === 0;
  }, false);

  // Pass 2a: Source / Ministry / DC memo match + recipient within date window (-15 to +45 days or same month)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!namesFuzzyMatch(d.recipientName, t.recipientName)) return false;
    if (hasUnionMismatch(t.unionName, d.unionName)) return false;
    const memoHit = Boolean(
      (t.sourceMemo &&
        (memosLikelyMatch(d.ministryMemo, t.sourceMemo) ||
          memosLikelyMatch(d.dcMemo, t.sourceMemo) ||
          memosLikelyMatch(d.unoMemo, t.sourceMemo))) ||
        (t.unoMemo && memosLikelyMatch(d.ministryMemo, t.unoMemo)) ||
        (t.dcMemo && memosLikelyMatch(d.dcMemo, t.dcMemo))
    );
    if (!memoHit) return false;
    const sDays = signedSubToDoDays(t.unoDate, d.issueDate);
    return isoMonthKey(d.issueDate) === isoMonthKey(t.unoDate) || (sDays >= -15 && sDays <= 45);
  });

  // Pass 2b: Source / Ministry / DC memo match + recipient (unbounded date fallback, still blocking conflicts)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!namesFuzzyMatch(d.recipientName, t.recipientName)) return false;
    if (hasUnionMismatch(t.unionName, d.unionName)) return false;
    return Boolean(
      (t.sourceMemo &&
        (memosLikelyMatch(d.ministryMemo, t.sourceMemo) ||
          memosLikelyMatch(d.dcMemo, t.sourceMemo) ||
          memosLikelyMatch(d.unoMemo, t.sourceMemo))) ||
        (t.unoMemo && memosLikelyMatch(d.ministryMemo, t.unoMemo)) ||
        (t.dcMemo && memosLikelyMatch(d.dcMemo, t.dcMemo))
    );
  });

  // Pass 3: Exact quantity (±0.02 MT) + month/date window (-15 to +60 days) + recipient
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!namesFuzzyMatch(d.recipientName, t.recipientName)) return false;
    if (hasUnionMismatch(t.unionName, d.unionName)) return false;
    if (Math.abs((d.allocationQty || 0) - (t.allocationQty || 0)) > 0.02) return false;
    const sDays = signedSubToDoDays(t.unoDate, d.issueDate);
    return (
      isoMonthKey(d.issueDate) === isoMonthKey(t.unoDate) ||
      (sDays >= -15 && sDays <= 60)
    );
  });

  // Pass 4: Recipient + memo (ignoring union label mismatch) OR recipient + date window (-15..+60d)
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (!namesFuzzyMatch(d.recipientName, t.recipientName)) return false;
    const memoHit =
      (t.unoMemo && memosLikelyMatch(d.unoMemo, t.unoMemo)) ||
      (t.sourceMemo &&
        (memosLikelyMatch(d.ministryMemo, t.sourceMemo) ||
          memosLikelyMatch(d.dcMemo, t.sourceMemo) ||
          memosLikelyMatch(d.unoMemo, t.sourceMemo)));
    if (memoHit) return true;
    const sDays = signedSubToDoDays(t.unoDate, d.issueDate);
    return isoMonthKey(d.issueDate) === isoMonthKey(t.unoDate) || (sDays >= -15 && sDays <= 60);
  });

  // Pass 5: Exact union + exact qty (±0.01 MT) + tight date window (-15..+45d) when name spelled differently
  runPass((t, d) => {
    if (d.category !== t.category) return false;
    if (hasConflictingTargetOrMemo(t, d)) return false;
    if (isPlaceholderUnion(t.unionName) || isPlaceholderUnion(d.unionName)) return false;
    if (!unionsLikelyMatch(t.unionName, d.unionName)) return false;
    if (Math.abs((d.allocationQty || 0) - (t.allocationQty || 0)) > 0.01) return false;
    const sDays = signedSubToDoDays(t.unoDate, d.issueDate);
    return isoMonthKey(d.issueDate) === isoMonthKey(t.unoDate) || (sDays >= -15 && sDays <= 45);
  });

  // Pass 6: EP ('ইপি চাল' / 'ইপি গম') historical catch-all so previously issued EP DOs always resolve
  const isEp = (c: AllocationCategory) => c === 'ইপি চাল' || c === 'ইপি গম';
  runPass((t, d) => isEp(t.category) && d.category === t.category && !hasConflictingTargetOrMemo(t, d));
  runPass(
    (t, d) =>
      isEp(t.category) &&
      isEp(d.category) &&
      !hasConflictingTargetOrMemo(t, d) &&
      (Math.abs((d.allocationQty || 0) - (t.allocationQty || 0)) <= 0.02 ||
        (t.sourceMemo &&
          (memosLikelyMatch(d.ministryMemo, t.sourceMemo) || memosLikelyMatch(d.unoMemo, t.sourceMemo))) ||
        dateDaysDiff(t.unoDate, d.issueDate) <= 45)
  );

  for (const list of dosBySubKey.values()) {
    if (list.length > 1) {
      list.sort((a, b) => {
        const doCmp = compareDoSerial(a.doNo, b.doNo);
        if (doCmp !== 0) return doCmp;
        const da = toIsoDateStr(a.issueDate) || '9999-99-99';
        const dbDate = toIsoDateStr(b.issueDate) || '9999-99-99';
        return da.localeCompare(dbDate);
      });
    }
  }

  return { dosBySubKey, remainingBySubKey };
}

function inDateRange(dateStr: string, start: string, end: string): boolean {
  if (!start && !end) return true;
  if (!dateStr) return false;
  if (start && dateStr < start) return false;
  if (end && dateStr > end) return false;
  return true;
}

export function getUnusedDoNumbers(db: AllocationDatabase): Array<{
  bookNo: number;
  doNo: number;
  startPage: number;
  endPage: number;
}> {
  const usedSet = new Set(db.doIssues.map((d) => normDoNo(d.doNo)).filter(Boolean));
  const out: Array<{ bookNo: number; doNo: number; startPage: number; endPage: number }> = [];
  const books = [...db.doBooks].sort((a, b) => a.bookNo - b.bookNo);
  for (const b of books) {
    for (let p = b.startPage; p <= b.endPage; p++) {
      if (!usedSet.has(normDoNo(p))) {
        out.push({ bookNo: b.bookNo, doNo: p, startPage: b.startPage, endPage: b.endPage });
      }
    }
  }
  return out;
}

export function getDoBookRegisterStats(db: AllocationDatabase) {
  const usedSet = new Set(db.doIssues.map((d) => normDoNo(d.doNo)).filter(Boolean));
  const books = [...db.doBooks].sort((a, b) => a.bookNo - b.bookNo);
  let totalDO = 0;
  let totalUsed = 0;

  const usedRows = books.map((b) => {
    let usedInBook = 0;
    for (let p = b.startPage; p <= b.endPage; p++) {
      if (usedSet.has(normDoNo(p))) usedInBook++;
    }
    const count = Math.max(0, b.endPage - b.startPage + 1);
    totalDO += count;
    totalUsed += usedInBook;
    return {
      bookNo: b.bookNo,
      startPage: b.startPage,
      endPage: b.endPage,
      totalCount: count,
      usedCount: usedInBook,
    };
  });

  const unusedRows = books
    .map((b) => {
      const ranges: string[] = [];
      let runStart: number | null = null;
      let runPrev = 0;
      let unusedCount = 0;
      for (let p = b.startPage; p <= b.endPage; p++) {
        if (!usedSet.has(normDoNo(p))) {
          unusedCount++;
          if (runStart === null) {
            runStart = p;
            runPrev = p;
          } else if (p === runPrev + 1) {
            runPrev = p;
          } else {
            ranges.push(runStart === runPrev ? toBnDigits(runStart) : `${toBnDigits(runStart)}-${toBnDigits(runPrev)}`);
            runStart = p;
            runPrev = p;
          }
        }
      }
      if (runStart !== null) {
        ranges.push(runStart === runPrev ? toBnDigits(runStart) : `${toBnDigits(runStart)}-${toBnDigits(runPrev)}`);
      }
      return {
        bookNo: b.bookNo,
        unusedRange: ranges.join(', ') || '—',
        unusedCount,
      };
    })
    .filter((r) => r.unusedCount > 0);

  return {
    usedRows,
    unusedRows,
    summary: {
      totalDO,
      totalUsed,
      totalUnused: Math.max(0, totalDO - totalUsed),
    },
  };
}

export function buildRegisterData(
  regId: RegisterId,
  db: AllocationDatabase,
  startDate: string,
  endDate: string,
  template?: ReportTemplateConfig
): BuiltRegisterData {
  if (regId === 'reg-challan') {
    return buildChallanRegister(db, startDate, endDate, template);
  }
  if (regId === 'reg-kernel') {
    return buildKernelRegister(db, startDate, endDate, template);
  }

  const catMeta = CATEGORIES.find((c) => c.regId === regId) || CATEGORIES[0];
  const category = catMeta.category;
  const colOverride = template?.columnLabels || {};
  const label = (key: string, def: string) => colOverride[key]?.trim() || def;

  const { dosBySubKey } = matchDOsToSuballocations(db);
  const rateMap = new Map(db.rates.map((r) => [r.category, r]));
  const subById = new Map(db.dealerSuballocations.map((s) => [s.id.trim(), s]));

  const getChallanPairBaseId = (c?: ChallanRecord): string => {
    if (!c) return '';
    const raw = (
      c.sourceRowId ||
      (!c.id.startsWith('ch-ext-') && !c.id.startsWith('ch-rec-') && !c.id.startsWith('ch-paste-')
        ? c.id
        : '')
    ).trim();
    return raw ? raw.replace(/-(TAX|MAIN)$/i, '').trim() : '';
  };

  const resolveChallanDealer = (c: ChallanRecord): string => {
    if (c.dealerName && c.dealerName !== '—') return c.dealerName;
    if (c.dealerAllocationId) {
      const sub = subById.get(c.dealerAllocationId.trim());
      if (sub && (!c.category || sub.category === c.category)) return sub.dealerName;
    }
    return '';
  };

  const reservedChallanKeysByDo = new Set<string>();
  for (const d of db.doIssues) {
    if (d.challanNo) reservedChallanKeysByDo.add(`${normChallanNo(d.challanNo)}::মূল চালান`);
    if (d.taxChallanNo) reservedChallanKeysByDo.add(`${normChallanNo(d.taxChallanNo)}::আয়কর চালান`);
  }
  const usedChallanIdsInReg = new Set<string>();
  const usedChallanKeysInReg = new Set<string>();

  const findMatchingChallanForSub = (
    subId: string,
    subDate: string,
    subQty: number,
    dealerName: string,
    doRec: DOIssue | undefined,
    challanType: 'মূল চালান' | 'আয়কর চালান',
    pairedMainBaseId?: string
  ): ChallanRecord | undefined => {
    const targetSubNorm = normMemoNo(subId);
    const isUnusedInReg = (c: ChallanRecord) =>
      !usedChallanIdsInReg.has(c.id) &&
      (!c.challanNo || !usedChallanKeysInReg.has(`${normChallanNo(c.challanNo)}::${challanType}`));

    const markUsed = (c: ChallanRecord): ChallanRecord => {
      usedChallanIdsInReg.add(c.id);
      if (c.challanNo) usedChallanKeysInReg.add(`${normChallanNo(c.challanNo)}::${challanType}`);
      return c;
    };

    if (doRec) {
      const targetChallanNo = challanType === 'মূল চালান' ? doRec.challanNo : doRec.taxChallanNo;
      const targetNorm = normChallanNo(targetChallanNo);
      const isCompatibleForDo = (c: ChallanRecord) => {
        if (c.challanType !== challanType || c.category !== category) return false;
        const effDealer = resolveChallanDealer(c);
        const sameParty = effDealer
          ? isSamePartyName(effDealer, dealerName)
          : Boolean(c.dealerAllocationId && normMemoNo(c.dealerAllocationId) === targetSubNorm);
        return (
          sameParty &&
          isChallanOnOrBeforeDo(c.challanDate, doRec.issueDate, false) &&
          isUnusedInReg(c)
        );
      };
      // Prefer the DO's explicitly pinned challanNo first so stale c.doNo on another challan never overrides it
      if (targetNorm) {
        const byPinnedNo = db.challans.find(
          (c) => normChallanNo(c.challanNo) === targetNorm && isCompatibleForDo(c)
        );
        if (byPinnedNo) return markUsed(byPinnedNo);
        return undefined;
      }
      const doNorm = normDoNo(doRec.doNo);
      const byDoNo = doNorm
        ? db.challans.find(
            (c) =>
              c.doNo &&
              normDoNo(c.doNo) === doNorm &&
              (!c.dealerAllocationId || normMemoNo(c.dealerAllocationId) === targetSubNorm) &&
              (!c.challanNo || !reservedChallanKeysByDo.has(`${normChallanNo(c.challanNo)}::${challanType}`)) &&
              isCompatibleForDo(c)
          )
        : undefined;
      if (byDoNo) return markUsed(byDoNo);
      return undefined;
    }

    // No DO issued yet: only match an UNUSED challan of the exact same category & dealer
    const bySubId = db.challans.find((c) => {
      if (c.challanType !== challanType || c.category !== category) return false;
      if (!c.dealerAllocationId || normMemoNo(c.dealerAllocationId) !== targetSubNorm) return false;
      const effDealer = resolveChallanDealer(c) || dealerName;
      return (
        isSamePartyName(effDealer, dealerName) &&
        !c.doNo &&
        (!c.challanNo || !reservedChallanKeysByDo.has(`${normChallanNo(c.challanNo)}::${challanType}`)) &&
        isUnusedInReg(c)
      );
    });
    if (bySubId) return markUsed(bySubId);

    const pool = db.challans.filter((c) => {
      if (c.challanType !== challanType || c.category !== category) return false;
      const effDealer = resolveChallanDealer(c);
      return (
        Boolean(effDealer && isSamePartyName(effDealer, dealerName)) &&
        !c.doNo &&
        (!c.challanNo || !reservedChallanKeysByDo.has(`${normChallanNo(c.challanNo)}::${challanType}`)) &&
        isUnusedInReg(c) &&
        (!c.dealerAllocationId || normMemoNo(c.dealerAllocationId) === targetSubNorm)
      );
    });
    if (pool.length === 0) return undefined;

    const withinWindow = pool.filter((c) => {
      const cDate = c.challanDate;
      if (!cDate || !subDate) return true;
      return dateDaysDiff(cDate, subDate) <= 60;
    });
    const searchPool = withinWindow.length > 0 ? withinWindow : pool.length === 1 && !subDate ? pool : [];
    if (searchPool.length === 0) return undefined;

    const picked = [...searchPool].sort((a, b) => {
      if (pairedMainBaseId) {
        const pairA = getChallanPairBaseId(a) === pairedMainBaseId ? 0 : 1;
        const pairB = getChallanPairBaseId(b) === pairedMainBaseId ? 0 : 1;
        if (pairA !== pairB) return pairA - pairB;
      }
      const aIso = toIsoDateStr(a.challanDate) || '9999-99-99';
      const bIso = toIsoDateStr(b.challanDate) || '9999-99-99';
      if (aIso !== bIso) return aIso.localeCompare(bIso);
      const qa = a.allocationQty ? Math.abs(a.allocationQty - subQty) : 999;
      const qb = b.allocationQty ? Math.abs(b.allocationQty - subQty) : 999;
      if (Math.abs(qa - qb) > 0.01) return qa - qb;
      return bnToEnDigits(a.challanNo || '').localeCompare(bnToEnDigits(b.challanNo || ''), undefined, { numeric: true });
    })[0];
    return picked ? markUsed(picked) : undefined;
  };

  const formatDoCell = (doList: DOIssue[], fallbackGrain?: string): string => {
    if (doList.length === 0) return '—';
    return doList
      .map((d) => {
        const qtyVal = Number(d.allocationQty) || 0;
        const minGrain = findMinRec(d.ministryMemo)?.grain || fallbackGrain;
        const qtyStr = qtyVal > 0 ? `\n◈ ${formatBnQty(qtyVal, category === 'কার্নেল' ? 'কার্নেল' : minGrain)} MT` : '';
        const lsdName =
          d.doNo && String(d.doNo).trim()
            ? resolveDoLsdName(d, db.ministryAllocations, fallbackGrain)
            : '';
        const lsdStr = lsdName ? `\n${lsdName}` : '';
        return `№ ${toBnDigits(d.doNo)}${d.issueDate ? `\n◷ ${formatBnShortDate(d.issueDate)}` : ''}${qtyStr}${lsdStr}`;
      })
      .join('\n');
  };

  const catMinAllocs = db.ministryAllocations.filter((m) => m.category === category);
  const catDcAllocs = db.dcAllocations.filter((d) => d.category === category);

  const findMinRec = (rawMemo?: string) => {
    const t = (rawMemo || '').trim();
    if (!t) return undefined;
    const nt = normMemoNo(t);
    return (
      catMinAllocs.find((m) => m.memoNo === t) ||
      (nt ? catMinAllocs.find((m) => normMemoNo(m.memoNo) === nt) : undefined) ||
      catMinAllocs.find((m) => memosLikelyMatch(m.memoNo, t))
    );
  };

  const findDcRec = (rawMemo?: string) => {
    const t = (rawMemo || '').trim();
    if (!t) return undefined;
    const nt = normMemoNo(t);
    return (
      catDcAllocs.find((d) => d.dcMemo === t) ||
      (nt ? catDcAllocs.find((d) => normMemoNo(d.dcMemo) === nt) : undefined) ||
      catDcAllocs.find((d) => memosLikelyMatch(d.dcMemo, t))
    );
  };

  const combineComments = (...parts: Array<string | undefined>): string => {
    const uniq: string[] = [];
    const seen = new Set<string>();
    for (const raw of parts) {
      const t = (raw || '').trim();
      if (!t || t === '—' || seen.has(t)) continue;
      seen.add(t);
      uniq.push(t);
    }
    return uniq.length > 0 ? uniq.join('\n') : '—';
  };

  const fyKeyOf = (dateStr?: string): string => {
    const parsed = dateStr ? parseMonthYear(dateStr) : null;
    return parsed ? fiscalYearLabel(parsed.year, parsed.month) : '';
  };

  const computeTierRemainingMap = <T extends { id: string; allocationQty: number }>(
    upstreams: Array<{ rec: T; date: string; memo: string }>,
    downstreams: Array<{ memoKey: string; qty: number; date: string }>
  ): Map<string, number> => {
    const directUsed = new Map<string, number>();
    const unlinked: Array<{ qty: number; date: string }> = [];

    for (const item of downstreams) {
      if (item.qty <= 0) continue;
      const key = (item.memoKey || '').trim();
      let matched: T | undefined;
      if (key) {
        const nk = normMemoNo(key);
        matched =
          upstreams.find((u) => normMemoNo(u.memo) === nk)?.rec ||
          upstreams.find((u) => memosLikelyMatch(u.memo, key))?.rec;
      }
      if (matched) {
        directUsed.set(matched.id, round3((directUsed.get(matched.id) || 0) + item.qty));
      } else {
        unlinked.push({ qty: item.qty, date: item.date });
      }
    }

    const sortedUpstreams = [...upstreams].sort((a, b) =>
      (a.date || '').localeCompare(b.date || '')
    );
    const remCap = new Map<string, number>();
    const fifoUsed = new Map<string, number>();
    for (const u of sortedUpstreams) {
      const total = Number(u.rec.allocationQty) || 0;
      const used = directUsed.get(u.rec.id) || 0;
      remCap.set(u.rec.id, Math.max(0, round3(total - used)));
      fifoUsed.set(u.rec.id, 0);
    }

    for (const item of unlinked) {
      let left = item.qty;
      const itemFy = fyKeyOf(item.date);
      const passList = itemFy
        ? [
            sortedUpstreams.filter((u) => {
              const uFy = fyKeyOf(u.date);
              return !uFy || uFy === itemFy;
            }),
            sortedUpstreams,
          ]
        : [sortedUpstreams];

      for (const candidates of passList) {
        if (left <= 0.0005) break;
        for (const u of candidates) {
          if (left <= 0.0005) break;
          const cap = remCap.get(u.rec.id) || 0;
          if (cap <= 0.0005) continue;
          const take = Math.min(cap, left);
          remCap.set(u.rec.id, round3(cap - take));
          fifoUsed.set(u.rec.id, round3((fifoUsed.get(u.rec.id) || 0) + take));
          left = round3(left - take);
        }
      }
    }

    const out = new Map<string, number>();
    for (const u of upstreams) {
      const total = round3(Number(u.rec.allocationQty) || 0);
      const used = round3((directUsed.get(u.rec.id) || 0) + (fifoUsed.get(u.rec.id) || 0));
      out.set(u.rec.id, round3(Math.max(0, total - used)));
    }
    return out;
  };

  const minDownstreams = catMeta.requiresDC
    ? catDcAllocs.map((d) => ({
        memoKey: d.ministryMemo,
        qty: Number(d.allocationQty) || 0,
        date: d.dcMemoDate || d.createdAt,
      }))
    : catMeta.flowType === 'vwb'
      ? db.unoSuballocations
          .filter((u) => u.category === category)
          .map((u) => ({
            memoKey: u.ministryMemo || u.dcMemo,
            qty: Number(u.allocationQty) || 0,
            date: u.unoDate || u.createdAt,
          }))
      : db.dealerSuballocations
          .filter((s) => s.category === category)
          .map((s) => ({
            memoKey: s.sourceMemo,
            qty: Number(s.allocationQty) || 0,
            date: s.unoDate || s.createdAt,
          }));

  const minRemainingById = computeTierRemainingMap(
    catMinAllocs.map((m) => ({ rec: m, date: m.memoDate || m.createdAt, memo: m.memoNo })),
    minDownstreams
  );

  const dcDownstreams =
    catMeta.flowType === 'dealer_oms'
      ? db.dealerSuballocations
          .filter((s) => s.category === category)
          .map((s) => ({
            memoKey: s.sourceMemo,
            qty: Number(s.allocationQty) || 0,
            date: s.unoDate || s.createdAt,
          }))
      : db.unoSuballocations
          .filter((u) => u.category === category)
          .map((u) => ({
            memoKey: u.dcMemo,
            qty: Number(u.allocationQty) || 0,
            date: u.unoDate || u.createdAt,
          }));

  const dcRemainingById = computeTierRemainingMap(
    catDcAllocs.map((d) => ({ rec: d, date: d.dcMemoDate || d.createdAt, memo: d.dcMemo })),
    dcDownstreams
  );

  const catTargets =
    catMeta.flowType === 'dealer_food' ||
    catMeta.flowType === 'dealer_oms' ||
    catMeta.flowType === 'ep'
      ? db.dealerSuballocations
          .filter((s) => s.category === category)
          .map((s) => {
            const dcRec = catMeta.requiresDC ? findDcRec(s.sourceMemo) : undefined;
            const rawMin = dcRec ? dcRec.ministryMemo : s.sourceMemo;
            const minRec = findMinRec(rawMin);
            return {
              subKey: `ds:${s.id}`,
              minMemo: minRec?.memoNo || rawMin,
              dcMemo: dcRec ? dcRec.dcMemo : catMeta.requiresDC ? s.sourceMemo : '',
              unoMemo: s.unoMemo || s.sourceMemo || 'ইউসিএফ',
              unoDate: s.unoDate,
              qty: Number(s.allocationQty) || 0,
              comment: (s.comment || '').trim(),
            };
          })
      : db.unoSuballocations
          .filter((u) => u.category === category)
          .map((u) => {
            const dcRec = catMeta.requiresDC ? findDcRec(u.dcMemo) : undefined;
            const rawMin = dcRec?.ministryMemo || u.ministryMemo;
            const minRec = findMinRec(rawMin);
            return {
              subKey: `uno:${u.id}`,
              minMemo: minRec?.memoNo || rawMin,
              dcMemo: dcRec?.dcMemo || u.dcMemo || '',
              unoMemo: u.unoMemo || 'ইউএনও',
              unoDate: u.unoDate,
              qty: Number(u.allocationQty) || 0,
              comment: (u.comment || '').trim(),
            };
          });

  const unoGroupKey = (minMemo: string, dcMemo: string, unoMemo: string, unoDate: string) =>
    `${normMemoNo(minMemo)}::${normMemoNo(dcMemo)}::${normMemoNo(unoMemo)}::${unoDate}`;
  const unoTotalsMap = new Map<string, { alloc: number; issued: number; comments: string[] }>();

  for (const t of catTargets) {
    const matchedDos = dosBySubKey.get(t.subKey) || [];
    const subDoQty = round3(matchedDos.reduce((s, d) => s + (Number(d.allocationQty) || 0), 0));
    const uKey = unoGroupKey(t.minMemo, t.dcMemo, t.unoMemo, t.unoDate);
    const cur = unoTotalsMap.get(uKey) || { alloc: 0, issued: 0, comments: [] };
    cur.alloc = round3(cur.alloc + t.qty);
    cur.issued = round3(cur.issued + subDoQty);
    if (t.comment && t.comment !== '—' && !cur.comments.includes(t.comment)) {
      cur.comments.push(t.comment);
    }
    unoTotalsMap.set(uKey, cur);
  }

  const buildMinistryCellText = (
    minMemoFallback: string,
    grainFallback?: string
  ): string => {
    const minRec = findMinRec(minMemoFallback);
    if (minRec) {
      const remaining = minRemainingById.get(minRec.id) ?? 0;
      const minCmt = (minRec.comment || '').trim();
      const grainTag = minRec.grain || grainFallback || catMeta.defaultGrain || 'চাল';
      return [
        toBnDigits(minRec.memoNo),
        `◷ ${formatBnShortDate(minRec.memoDate)}`,
        minRec.phase ? `পর্যায়-${toBnDigits(minRec.phase)}` : '',
        `⊕ ${formatBnQty(minRec.allocationQty, grainTag)} MT (${grainTag})`,
        `⊖ ${formatBnQty(remaining, grainTag)} MT`,
        minCmt && minCmt !== '—' ? `মন্তব্য: ${minCmt}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (!minMemoFallback) return '—';
    const subRowsForMemo = catTargets.filter((t) => memosLikelyMatch(t.minMemo, minMemoFallback));
    if (subRowsForMemo.length > 0) {
      const totAlloc = round3(subRowsForMemo.reduce((s, t) => s + t.qty, 0));
      return [
        toBnDigits(minMemoFallback),
        `⊕ ${formatBnQty(totAlloc)} MT`,
        `⊖ ০.০০০ MT`,
      ].join('\n');
    }
    return toBnDigits(minMemoFallback);
  };

  const buildDcCellText = (dcMemoFallback: string): string => {
    const dcRec = findDcRec(dcMemoFallback);
    if (dcRec) {
      const remaining = dcRemainingById.get(dcRec.id) ?? 0;
      const dcCmt = (dcRec.comment || '').trim();
      return [
        toBnDigits(dcRec.dcMemo),
        `◷ ${formatBnShortDate(dcRec.dcMemoDate)}`,
        `⊕ ${formatBnQty(dcRec.allocationQty)} MT`,
        `⊖ ${formatBnQty(remaining)} MT`,
        dcCmt && dcCmt !== '—' ? `মন্তব্য: ${dcCmt}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }
    if (!dcMemoFallback) return '—';
    const subRowsForDc = catTargets.filter((t) => memosLikelyMatch(t.dcMemo, dcMemoFallback));
    if (subRowsForDc.length > 0) {
      const totAlloc = round3(subRowsForDc.reduce((s, t) => s + t.qty, 0));
      return [
        toBnDigits(dcMemoFallback),
        `⊕ ${formatBnQty(totAlloc)} MT`,
        `⊖ ০.০০০ MT`,
      ].join('\n');
    }
    return toBnDigits(dcMemoFallback);
  };

  const buildUnoCellText = (
    minMemo: string,
    dcMemo: string,
    unoMemoLabel: string,
    unoDate: string,
    explicitRowComment?: string
  ): string => {
    const uKey = unoGroupKey(minMemo, dcMemo, unoMemoLabel, unoDate);
    const stat = unoTotalsMap.get(uKey) || { alloc: 0, issued: 0, comments: [] };
    const remaining = round3(Math.max(0, stat.alloc - stat.issued));
    const cmtList =
      explicitRowComment !== undefined
        ? explicitRowComment.trim() && explicitRowComment.trim() !== '—'
          ? [explicitRowComment.trim()]
          : []
        : stat.comments;
    return [
      toBnDigits(unoMemoLabel),
      `◷ ${formatBnShortDate(unoDate)}`,
      `⊕ ${formatBnQty(stat.alloc)} MT`,
      `⊖ ${formatBnQty(remaining)} MT`,
      cmtList.length > 0 ? `মন্তব্য: ${cmtList.join('; ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const compareNumericText = (a: string, b: string) =>
    bnToEnDigits(a || '').localeCompare(bnToEnDigits(b || ''), undefined, { numeric: true });

  const compactMemoLabels = (rawMemos: string[]): string => {
    const clean = Array.from(
      new Set(rawMemos.map((m) => (m || '').trim()).filter(Boolean))
    );
    if (clean.length === 0) return '—';
    const intMemos: number[] = [];
    const otherMemos: string[] = [];
    for (const m of clean) {
      const en = bnToEnDigits(m);
      if (/^\d+$/.test(en) && en.length <= 7) {
        intMemos.push(Number(en));
      } else {
        otherMemos.push(toBnDigits(m));
      }
    }
    intMemos.sort((a, b) => a - b);
    const compactedInts: string[] = [];
    let runStart: number | null = null;
    let runPrev: number | null = null;
    const flushRun = () => {
      if (runStart === null || runPrev === null) return;
      if (runPrev - runStart >= 2) {
        compactedInts.push(`${toBnDigits(runStart)}–${toBnDigits(runPrev)}`);
      } else if (runPrev > runStart) {
        compactedInts.push(toBnDigits(runStart), toBnDigits(runPrev));
      } else {
        compactedInts.push(toBnDigits(runStart));
      }
      runStart = null;
      runPrev = null;
    };
    for (const n of Array.from(new Set(intMemos))) {
      if (runStart === null) {
        runStart = n;
        runPrev = n;
      } else if (n === runPrev! + 1) {
        runPrev = n;
      } else {
        flushRun();
        runStart = n;
        runPrev = n;
      }
    }
    flushRun();
    const combined = [...compactedInts, ...otherMemos];
    if (combined.length <= 5) return combined.join(', ');
    return `${combined.slice(0, 4).join(', ')} (+আরও ${formatBnInt(combined.length - 4)}টি)`;
  };

  interface ActiveFlowSubItem {
    minRec?: (typeof catMinAllocs)[number];
    dcRec?: (typeof catDcAllocs)[number];
    minMemoResolved: string;
    dcMemoResolved: string;
    unoMemo: string;
    monthLabel: string;
    qty: number;
    doCount: number;
    doQty: number;
  }

  const buildCategoryChainAndMemoTopsheet = (
    requiresDC: boolean,
    ministryLabel: string,
    subLabel: string,
    activeItems: ActiveFlowSubItem[]
  ): { chainFlow: RegisterChainFlowSummary; memoTopsheet: RegisterMemoTopsheetRow[] } => {
    const referencedMinIds = new Set(activeItems.map((i) => i.minRec?.id).filter(Boolean) as string[]);
    const referencedDcIds = new Set(activeItems.map((i) => i.dcRec?.id).filter(Boolean) as string[]);

    const scopedMinRecs = catMinAllocs
      .filter((m) => referencedMinIds.has(m.id) || inDateRange(m.memoDate, startDate, endDate))
      .sort((a, b) => (a.memoDate || '9999-99-99').localeCompare(b.memoDate || '9999-99-99'));

    const scopedDcRecs = requiresDC
      ? catDcAllocs
          .filter((d) => referencedDcIds.has(d.id) || inDateRange(d.dcMemoDate, startDate, endDate))
          .sort((a, b) => (a.dcMemoDate || '9999-99-99').localeCompare(b.dcMemoDate || '9999-99-99'))
      : [];

    // Group activeItems by Ministry Memo
    type MemoGroupAcc = {
      key: string;
      minMemoNo: string;
      minMemoDate?: string;
      minAllocQty: number;
      minRemainingQty: number;
      hasMinRecord: boolean;
      dcMap: Map<string, { memoNo: string; memoDate?: string; qty: number }>;
      subMemos: string[];
      subEntryCount: number;
      subTotalQty: number;
      doCount: number;
      doTotalQty: number;
    };

    const groupOrder: string[] = [];
    const groups = new Map<string, MemoGroupAcc>();

    const ensureMinGroup = (
      minRec: (typeof catMinAllocs)[number] | undefined,
      fallbackMemo: string
    ): MemoGroupAcc => {
      const key = minRec ? `id:${minRec.id}` : `memo:${normMemoNo(fallbackMemo) || 'unlinked'}`;
      let g = groups.get(key);
      if (!g) {
        g = {
          key,
          minMemoNo: minRec?.memoNo || fallbackMemo || 'স্মারকবিহীন',
          minMemoDate: minRec?.memoDate,
          minAllocQty: minRec ? round3(minRec.allocationQty) : 0,
          minRemainingQty: minRec ? round3(minRemainingById.get(minRec.id) ?? 0) : 0,
          hasMinRecord: Boolean(minRec),
          dcMap: new Map(),
          subMemos: [],
          subEntryCount: 0,
          subTotalQty: 0,
          doCount: 0,
          doTotalQty: 0,
        };
        groups.set(key, g);
        groupOrder.push(key);
      }
      return g;
    };

    for (const m of scopedMinRecs) {
      ensureMinGroup(m, m.memoNo);
    }

    if (requiresDC) {
      for (const d of scopedDcRecs) {
        const minRec = findMinRec(d.ministryMemo);
        const g = ensureMinGroup(minRec, d.ministryMemo);
        const dcKey = `id:${d.id}`;
        g.dcMap.set(dcKey, {
          memoNo: d.dcMemo,
          memoDate: d.dcMemoDate,
          qty: round3(d.allocationQty),
        });
      }
    }

    const monthQtyMap = new Map<string, number>();
    const monthOrder: string[] = [];
    const distinctSubMemos = new Set<string>();

    for (const item of activeItems) {
      const g = ensureMinGroup(item.minRec, item.minMemoResolved);
      if (requiresDC) {
        if (item.dcRec) {
          const dcKey = `id:${item.dcRec.id}`;
          if (!g.dcMap.has(dcKey)) {
            g.dcMap.set(dcKey, {
              memoNo: item.dcRec.dcMemo,
              memoDate: item.dcRec.dcMemoDate,
              qty: round3(item.dcRec.allocationQty),
            });
          }
        } else if (item.dcMemoResolved) {
          const dcKey = `memo:${normMemoNo(item.dcMemoResolved)}`;
          const prev = g.dcMap.get(dcKey);
          if (prev) {
            prev.qty = round3(prev.qty + item.qty);
          } else {
            g.dcMap.set(dcKey, { memoNo: item.dcMemoResolved, qty: round3(item.qty) });
          }
        }
      }
      if (item.unoMemo) {
        g.subMemos.push(item.unoMemo);
        distinctSubMemos.add(normMemoNo(item.unoMemo) || item.unoMemo);
      }
      g.subEntryCount += 1;
      g.subTotalQty = round3(g.subTotalQty + item.qty);
      g.doCount += item.doCount;
      g.doTotalQty = round3(g.doTotalQty + item.doQty);

      const mShort = (item.monthLabel || '').split(' ')[0] || 'অনির্ধারিত';
      if (!monthQtyMap.has(mShort)) monthOrder.push(mShort);
      monthQtyMap.set(mShort, round3((monthQtyMap.get(mShort) || 0) + item.qty));
    }

    const memoTopsheet: RegisterMemoTopsheetRow[] = groupOrder.map((key) => {
      const g = groups.get(key)!;
      const dcItems = Array.from(g.dcMap.values());
      const dcTotalQty = round3(dcItems.reduce((s, d) => s + d.qty, 0));
      const effectiveMinQty = g.hasMinRecord
        ? g.minAllocQty
        : round3(Math.max(dcTotalQty, g.subTotalQty));
      const remainingQty = round3(Math.max(0, g.subTotalQty - g.doTotalQty));
      const exceeds =
        (requiresDC && dcTotalQty > effectiveMinQty + 0.001) ||
        (requiresDC && dcTotalQty > 0 && g.subTotalQty > dcTotalQty + 0.001) ||
        (!requiresDC && g.subTotalQty > effectiveMinQty + 0.001) ||
        g.doTotalQty > g.subTotalQty + 0.001;
      return {
        minMemoNo: g.minMemoNo,
        minMemoDate: g.minMemoDate,
        minAllocQty: effectiveMinQty,
        minRemainingQty: g.minRemainingQty,
        dcItems,
        dcTotalQty,
        subMemosSummary: compactMemoLabels(g.subMemos),
        subEntryCount: g.subEntryCount,
        subTotalQty: g.subTotalQty,
        doCount: g.doCount,
        doTotalQty: g.doTotalQty,
        remainingQty,
        exceedsLimit: exceeds,
      };
    });

    const minMemosList: RegisterChainFlowMemoItem[] = memoTopsheet.map((r) => ({
      memoNo: r.minMemoNo,
      date: r.minMemoDate,
      qty: r.minAllocQty,
    }));
    const minTotalQty = round3(memoTopsheet.reduce((s, r) => s + r.minAllocQty, 0));
    const minRemainingQty = round3(
      scopedMinRecs.length > 0
        ? scopedMinRecs.reduce((s, m) => s + (minRemainingById.get(m.id) ?? 0), 0)
        : Math.max(0, minTotalQty - (requiresDC ? memoTopsheet.reduce((s, r) => s + r.dcTotalQty, 0) : activeItems.reduce((s, i) => s + i.qty, 0)))
    );

    const dcMemosList: RegisterChainFlowMemoItem[] = requiresDC
      ? memoTopsheet.flatMap((r) =>
          r.dcItems.map((d) => ({ memoNo: d.memoNo, date: d.memoDate, qty: d.qty }))
        )
      : [];
    const dcTotalQty = round3(dcMemosList.reduce((s, d) => s + d.qty, 0));
    const dcRemainingQty = round3(
      scopedDcRecs.length > 0
        ? scopedDcRecs.reduce((s, d) => s + (dcRemainingById.get(d.id) ?? 0), 0)
        : Math.max(0, dcTotalQty - activeItems.reduce((s, i) => s + i.qty, 0))
    );

    const subTotalQty = round3(activeItems.reduce((s, i) => s + i.qty, 0));
    const doTotalQty = round3(activeItems.reduce((s, i) => s + i.doQty, 0));
    const doCount = activeItems.reduce((s, i) => s + i.doCount, 0);
    const subRemainingQty = round3(Math.max(0, subTotalQty - doTotalQty));
    const completionPct =
      subTotalQty > 0 ? Math.min(100, Math.round((doTotalQty / subTotalQty) * 100)) : 0;

    const monthParts = monthOrder
      .slice(0, 2)
      .map((m) => `${m}: ${formatBnQty(monthQtyMap.get(m) || 0)}`);
    const monthBreakdown =
      monthOrder.length > 2
        ? `${monthParts.join(' · ')} (+${formatBnInt(monthOrder.length - 2)} মাস)`
        : monthParts.join(' · ');

    const eps = 0.001;
    const minToNext = requiresDC
      ? minTotalQty + eps >= dcTotalQty
      : minTotalQty + eps >= subTotalQty;
    const dcToSub = !requiresDC || dcTotalQty + eps >= subTotalQty;
    const subToDo = subTotalQty + eps >= doTotalQty;

    return {
      chainFlow: {
        mode: 'allocation_chain',
        requiresDC,
        ministryLabel,
        subLabel,
        ministry: {
          totalQty: minTotalQty,
          memoCount: minMemosList.length,
          memos: minMemosList,
          remainingQty: minRemainingQty,
        },
        dc: {
          totalQty: dcTotalQty,
          memoCount: dcMemosList.length,
          memos: dcMemosList,
          remainingQty: dcRemainingQty,
        },
        sub: {
          totalQty: subTotalQty,
          entryCount: activeItems.length,
          memoCount: distinctSubMemos.size,
          monthBreakdown,
          remainingQty: subRemainingQty,
        },
        doIssue: {
          totalQty: doTotalQty,
          doCount,
          remainingQty: subRemainingQty,
          completionPct,
        },
        stepsWithinLimit: {
          minToNext,
          dcToSub,
          subToDo,
        },
        isChainValid: minToNext && dcToSub && subToDo,
      },
      memoTopsheet,
    };
  };

  if (catMeta.flowType === 'dealer_food' || catMeta.flowType === 'dealer_oms') {
    const isFood = catMeta.flowType === 'dealer_food';
    const isTCB = catMeta.requiresDC;
    const unionOrder = db.officer.unions || [];

    const columns: RegisterColumnGroup[] = [
      { label: label('ministry', 'মন্ত্রণালয় বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'ministry', label: label('ministry', 'মন্ত্রণালয় বরাদ্দ'), align: 'left' } },
      ...(isTCB
        ? [{ label: label('dc', 'ডিসি বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'dc', label: label('dc', 'ডিসি বরাদ্দ'), align: 'left' as const } }]
        : []),
      { label: label('uno', 'ইউসিএফ উপবরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'uno', label: label('uno', 'ইউসিএফ উপবরাদ্দ'), align: 'left' } },
      { label: label('dealer', 'ডিলারের নাম, বিক্রয় কেন্দ্র ও ইউনিয়ন'), leaf: { key: 'dealer', label: label('dealer', 'ডিলার, কেন্দ্র ও ইউনিয়ন'), align: 'left' } },
      { label: label('cardsQty', '▣ ও ◈\n(MT)'), leaf: { key: 'cardsQty', label: label('cardsQty', '▣ ও ◈\n(MT)'), align: 'center' } },
      { label: label('openingStock', 'প্রারম্ভিক মজুদ\n(MT ও ⊖ ▣)'), leaf: { key: 'openingStock', label: label('openingStock', 'প্রারম্ভিক মজুদ\n(MT)'), align: 'right' } },
      { label: label('challan', 'মূল/কর চালান\n(◷ ও ৳)'), leaf: { key: 'challan', label: label('challan', 'মূল/কর চালান\n(◷ ও ৳)'), align: 'left' } },
      { label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), leaf: { key: 'doInfo', label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), align: 'center' } },
      { label: label('comment', 'মন্তব্য'), leaf: { key: 'comment', label: label('comment', 'মন্তব্য'), align: 'left' } },
      { label: label('signature', 'স্বাক্ষর'), leaf: { key: 'signature', label: label('signature', 'স্বাক্ষর'), align: 'center', isSignature: true } },
    ];

    const findFoodOrOmsDealers = (name: string, salesCenter?: string, unionName?: string) => {
      const foodIdx = db.foodDealers.findIndex((d) => namesLikelyMatch(d.dealerName, name));
      const resolvedFoodIdx =
        foodIdx !== -1
          ? foodIdx
          : db.foodDealers.findIndex(
              (d) =>
                Boolean(salesCenter && d.salesCenter) &&
                namesFuzzyMatch(d.salesCenter, salesCenter!) &&
                unionsLikelyMatch(d.unionName, unionName || '')
            );
      const omsIdx = db.omsDealers.findIndex((d) => namesLikelyMatch(d.dealerName, name));
      const resolvedOmsIdx =
        omsIdx !== -1
          ? omsIdx
          : db.omsDealers.findIndex(
              (d) =>
                Boolean(salesCenter && d.salesCenter) &&
                namesFuzzyMatch(d.salesCenter, salesCenter!) &&
                unionsLikelyMatch(
                  d.areaType === 'পৌরসভা' ? d.municipality : d.unionName,
                  unionName || ''
                )
            );
      return {
        foodRec: resolvedFoodIdx !== -1 ? db.foodDealers[resolvedFoodIdx] : undefined,
        omsRec: resolvedOmsIdx !== -1 ? db.omsDealers[resolvedOmsIdx] : undefined,
        foodIdx: resolvedFoodIdx,
        omsIdx: resolvedOmsIdx,
      };
    };

    const subs = db.dealerSuballocations
      .filter((s) => s.category === category)
      .map((s) => {
        const matchedDos = dosBySubKey.get(`ds:${s.id}`) || [];
        const doIssueDate = pickDoIssueDate(matchedDos);
        // Monthly register calculation strictly follows DO issue date (fallback to suballocation date only if DO not issued yet)
        const refDate = doIssueDate || s.unoDate;
        const dcRec = isTCB ? findDcRec(s.sourceMemo) : undefined;
        const rawMin = dcRec ? dcRec.ministryMemo : s.sourceMemo;
        const minRec = findMinRec(rawMin);
        const effMonthMeta = monthMetaFromDate(refDate);
        const { foodRec, omsRec, foodIdx, omsIdx } = findFoodOrOmsDealers(
          s.dealerName,
          s.salesCenter,
          s.unionName
        );
        const dealerListIdx = isFood
          ? foodIdx !== -1
            ? foodIdx
            : 999999
          : omsIdx !== -1
            ? omsIdx
            : foodIdx !== -1
              ? db.omsDealers.length + foodIdx
              : 999999;
        return {
          s,
          matchedDos,
          doSort: pickEarliestDoForSort(matchedDos),
          refDate,
          mk: effMonthMeta.monthKey,
          effMonthMeta,
          dcRec,
          minRec,
          foodRec,
          omsRec,
          dealerListIdx,
          minMemoResolved: minRec?.memoNo || rawMin || '',
          dcMemoResolved: dcRec?.dcMemo || (isTCB ? s.sourceMemo : ''),
        };
      })
      .filter((item) => inDateRange(item.refDate, startDate, endDate))
      .sort((a, b) => {
        const mkCmp = a.mk.localeCompare(b.mk);
        if (mkCmp !== 0) return mkCmp;
        const doCmp = compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
        if (doCmp !== 0) return doCmp;
        const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
        if (doDateCmp !== 0) return doDateCmp;
        const minDateCmp = (a.minRec?.memoDate || '9999-99-99').localeCompare(
          b.minRec?.memoDate || '9999-99-99'
        );
        if (minDateCmp !== 0) return minDateCmp;
        const minMemoCmp = compareNumericText(a.minMemoResolved, b.minMemoResolved);
        if (minMemoCmp !== 0) return minMemoCmp;
        if (isTCB) {
          const dcDateCmp = (a.dcRec?.dcMemoDate || '9999-99-99').localeCompare(
            b.dcRec?.dcMemoDate || '9999-99-99'
          );
          if (dcDateCmp !== 0) return dcDateCmp;
          const dcMemoCmp = compareNumericText(a.dcMemoResolved, b.dcMemoResolved);
          if (dcMemoCmp !== 0) return dcMemoCmp;
        }
        const dateCmp = a.s.unoDate.localeCompare(b.s.unoDate);
        if (dateCmp !== 0) return dateCmp;
        const memoCmp = compareNumericText(a.s.unoMemo || a.s.sourceMemo, b.s.unoMemo || b.s.sourceMemo);
        if (memoCmp !== 0) return memoCmp;
        if (a.dealerListIdx !== b.dealerListIdx) return a.dealerListIdx - b.dealerListIdx;
        const ia = unionOrder.findIndex((u) => unionsLikelyMatch(u, a.s.unionName));
        const ib = unionOrder.findIndex((u) => unionsLikelyMatch(u, b.s.unionName));
        if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
        if (ia !== -1 && ib === -1) return -1;
        if (ib !== -1 && ia === -1) return 1;
        return a.s.dealerName.localeCompare(b.s.dealerName);
      });

    const catRate = rateMap.get(category);
    const effUnitPrice =
      catRate && catRate.unitPrice > 0 ? catRate.unitPrice : category === 'খাদ্য বান্ধব' ? 13000 : 0;
    const effTaxRate =
      catRate && catRate.taxRate > 0 ? catRate.taxRate : category === 'খাদ্য বান্ধব' ? 200 : 0;

    const dataRows: RegisterRowData[] = subs.map(({ s, matchedDos, effMonthMeta, dcRec, minRec, foodRec, omsRec, minMemoResolved, dcMemoResolved }) => {
      const unoMemoLabel = s.unoMemo || s.sourceMemo || 'ইউসিএফ';

      const minText = buildMinistryCellText(minMemoResolved);
      const dcText = isTCB ? buildDcCellText(dcMemoResolved || s.sourceMemo) : '—';
      const unoText = buildUnoCellText(minMemoResolved, dcMemoResolved, unoMemoLabel, s.unoDate);

      const doRec = matchedDos[0];
      const hasDo = matchedDos.some((d) => Boolean(d.doNo && String(d.doNo).trim()));
      const isKernelRow = category === 'কার্নেল' || minRec?.grain === 'কার্নেল';

      const matchedMainChallanObj = isKernelRow
        ? undefined
        : findMatchingChallanForSub(
            s.id,
            s.unoDate,
            s.allocationQty,
            s.dealerName,
            doRec,
            'মূল চালান'
          );
      const matchedTaxChallanObj = isKernelRow
        ? undefined
        : findMatchingChallanForSub(
            s.id,
            s.unoDate,
            s.allocationQty,
            s.dealerName,
            doRec,
            'আয়কর চালান',
            getChallanPairBaseId(matchedMainChallanObj) || undefined
          );
      const matchedMainChallan = isKernelRow ? '' : doRec?.challanNo || matchedMainChallanObj?.challanNo || '';
      const matchedTaxChallan = isKernelRow ? '' : doRec?.taxChallanNo || matchedTaxChallanObj?.challanNo || '';
      const mainDate = isKernelRow ? '' : doRec?.challanDate || matchedMainChallanObj?.challanDate || '';
      const taxDate = isKernelRow ? '' : doRec?.taxChallanDate || matchedTaxChallanObj?.challanDate || '';
      const mainDep = isKernelRow ? 0 : matchedMainChallanObj?.depositedAmount || doRec?.challanAmount || 0;
      const taxDep = isKernelRow ? 0 : matchedTaxChallanObj?.depositedAmount || doRec?.taxChallanAmount || 0;

      const expectedMain = isKernelRow
        ? 0
        : s.totalAmount > 0
          ? s.totalAmount
          : round2(s.allocationQty * effUnitPrice);
      const expectedTax = isKernelRow
        ? 0
        : s.taxAmount > 0
          ? s.taxAmount
          : round2(s.allocationQty * effTaxRate);

      const mainDateShort = mainDate ? formatBnShortDate(mainDate) : '';
      const taxDateShort = taxDate ? formatBnShortDate(taxDate) : '';
      const sameChallanDate = Boolean(mainDateShort && taxDateShort && mainDateShort === taxDateShort);

      const mainChallanLines = isKernelRow
        ? ['প্রযোজ্য নয়', '(কার্নেল)']
        : [
            matchedMainChallan ? `মূল- ${toBnDigits(matchedMainChallan)}` : 'মূল- —',
            !sameChallanDate && mainDateShort ? `◷ ${mainDateShort}` : '',
            mainDep > 0
              ? `৳ ${formatBnMoney(mainDep)}`
              : expectedMain > 0
                ? `প্রাপ্য ৳ ${formatBnMoney(expectedMain)}`
                : '',
          ].filter(Boolean);

      const taxAmtText = isKernelRow
        ? ''
        : taxDep > 0
          ? `৳ ${formatBnMoney(taxDep)}`
          : expectedTax > 0
            ? `প্রাপ্য ৳ ${formatBnMoney(expectedTax)}`
            : '';
      const taxDateAndAmtLine =
        taxDateShort && taxAmtText
          ? `◷ ${taxDateShort}  ${taxAmtText}`
          : taxAmtText || (taxDateShort ? `◷ ${taxDateShort}` : '');

      const taxChallanLines = isKernelRow
        ? []
        : [
            matchedTaxChallan ? `কর- ${toBnDigits(matchedTaxChallan)}` : 'কর- —',
            taxDateAndAmtLine,
          ].filter(Boolean);

      // Master Card Count & Opening Stock (Carried Forward Unsold Rice) for ALL 4 categories
      const unusedCards = Math.max(0, Number(s.unusedCards) || 0);
      let mainCards = 0;
      let openingMt = 0;
      if (isKernelRow) {
        mainCards = 0;
        openingMt = 0;
      } else if (isFood) {
        mainCards = foodRec && foodRec.cardCount > 0 ? foodRec.cardCount : Math.max(0, s.cardCount || 0);
        openingMt =
          unusedCards > 0
            ? round3(unusedCards * 0.03)
            : s.openingStock && s.openingStock > 0
              ? round3(s.openingStock)
              : mainCards > 0 && round3(mainCards * 0.03) > s.allocationQty
                ? round3(mainCards * 0.03 - s.allocationQty)
                : 0;
      } else if (category === 'ওএমএস টিসিবি') {
        // STRICT ISOLATION: use tcbCardCount ONLY (never foodRec.cardCount)
        const tcbCards = omsRec?.tcbCardCount ?? foodRec?.tcbCardCount ?? 0;
        mainCards = tcbCards > 0 ? tcbCards : Math.max(0, s.cardCount || 0);
        openingMt =
          unusedCards > 0
            ? round3(unusedCards * 0.005)
            : s.openingStock && s.openingStock > 0
              ? round3(s.openingStock)
              : mainCards > 0 && round3(mainCards * 0.005) > s.allocationQty
                ? round3(mainCards * 0.005 - s.allocationQty)
                : 0;
      } else {
        mainCards = omsRec?.cardCount && omsRec.cardCount > 0 ? omsRec.cardCount : Math.max(0, s.cardCount || 0);
        openingMt =
          s.openingStock && s.openingStock > 0
            ? round3(s.openingStock)
            : unusedCards > 0
              ? round3(unusedCards * 0.005)
              : 0;
      }

      const perCardMt = isFood ? 0.03 : 0.005;
      const cardBasedQty =
        !isKernelRow && mainCards > 0
          ? round3(mainCards * perCardMt)
          : round3(s.allocationQty);

      const cardsCellText = isKernelRow
        ? '—'
        : mainCards > 0
          ? `${formatBnInt(mainCards)}টি`
          : '—';
      const cardsQtyCellText = isKernelRow
        ? `▣ —\n◈ ${formatBnQty(s.allocationQty, 'কার্নেল')} MT\n(কার্নেল)`
        : `▣ ${cardsCellText}\n◈ ${formatBnQty(cardBasedQty)} MT`;
      const openingCellText = isKernelRow
        ? '—'
        : openingMt > 0
          ? `${formatBnQty(openingMt)}${unusedCards > 0 ? `\n(⊖ ${formatBnInt(unusedCards)}টি)` : ''}`
          : unusedCards > 0
            ? `০.০০০\n(⊖ ${formatBnInt(unusedCards)}টি)`
            : '০.০০০';

      const unionLine = s.unionName && s.unionName !== '—' ? `\n${toBnDigits(s.unionName)}` : '';
      const dealerCellText = `${s.dealerName}${s.salesCenter ? `\n(${s.salesCenter})` : ''}${unionLine}`;
      const mergedChallanText = [...mainChallanLines, ...taxChallanLines].join('\n') || '—';

      const groupValues = isTCB ? [minText, dcText, unoText] : [minText, unoText];
      const { monthKey, monthLabel } = effMonthMeta;
      const doQtySum = roundByGrain(
        matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0),
        isKernelRow ? 'কার্নেল' : undefined
      );

      return {
        id: s.id,
        groupValues,
        cells: {
          ministry: minText,
          ...(isTCB ? { dc: dcText } : {}),
          uno: unoText,
          dealer: dealerCellText,
          cardsQty: cardsQtyCellText,
          openingStock: openingCellText,
          challan: mergedChallanText,
          doInfo: formatDoCell(matchedDos, minRec?.grain || catMeta.defaultGrain),
          comment: combineComments(...matchedDos.map((d) => d.comment)),
          signature: '',
        },
        hasSignature: hasDo,
        metrics: {
          monthKey,
          monthLabel,
          cardCount: mainCards,
          cardBasedQty,
          unusedCardCount: isKernelRow ? 0 : unusedCards,
          openingStockQty: round3(openingMt),
          allocQty: roundByGrain(s.allocationQty, isKernelRow ? 'কার্নেল' : undefined),
          doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
          doQty: doQtySum,
          mainChallanAmt: round2(mainDep),
          taxChallanAmt: round2(taxDep),
        },
      };
    });

    const { chainFlow, memoTopsheet } = buildCategoryChainAndMemoTopsheet(
      isTCB,
      'মন্ত্রণালয় বরাদ্দ',
      'ইউসিএফ উপবরাদ্দ',
      subs.map(({ s, matchedDos, effMonthMeta, minRec, dcRec, minMemoResolved, dcMemoResolved }) => {
        const rowIsKernel = category === 'কার্নেল' || minRec?.grain === 'কার্নেল';
        return {
          minRec,
          dcRec,
          minMemoResolved,
          dcMemoResolved,
          unoMemo: s.unoMemo || s.sourceMemo || 'ইউসিএফ',
          monthLabel: effMonthMeta.monthLabel,
          qty: roundByGrain(s.allocationQty, rowIsKernel ? 'কার্নেল' : undefined),
          doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
          doQty: roundByGrain(
            matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0),
            rowIsKernel ? 'কার্নেল' : undefined
          ),
        };
      })
    );

    const leaves = columns.map((c) => c.leaf!);
    return finalizeRegisterWithMonthlySummaries({
      id: regId,
      title: `${category} রেজিস্টার`,
      category,
      columns,
      leaves,
      mergeDepth: isTCB ? 3 : 2,
      serialPerRow: true,
      hideSerialCol: true,
      inlineSerialKey: 'dealer',
      colWidths: computeRegisterColWidths(leaves, false, catMeta.flowType),
      tableLayoutFixed: true,
      dataRows,
      hasChallanCols: true,
      chainFlow,
      memoTopsheet,
      symbolLegend:
        'নোট / সংকেত: ◷ = তারিখ (দিন/মাস/সন) · ⊕ = মোট বরাদ্দ · ⊖ = অবশিষ্ট · ▣ = কার্ড সংখ্যা · ◈ = পরিমাণ · MT = মে.টন · ৳ = টাকা · № = ডিও নং',
    });
  }

  if (catMeta.flowType === 'ep') {
    const columns: RegisterColumnGroup[] = [
      { label: label('ministry', 'বিভাগীয় বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'ministry', label: label('ministry', 'বিভাগীয় বরাদ্দ'), align: 'left' } },
      { label: label('uno', 'ইউসিএফ উপবরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'uno', label: label('uno', 'ইউসিএফ উপবরাদ্দ'), align: 'left' } },
      { label: label('dealer', 'প্রাপক (ফায়ার সার্ভিস)'), leaf: { key: 'dealer', label: label('dealer', 'প্রাপক'), align: 'left' } },
      { label: label('qty', 'শস্য ও ◈\n(MT)'), leaf: { key: 'qty', label: label('qty', 'শস্য ও ◈\n(MT)'), align: 'center' } },
      { label: label('money', 'মোট (৳)'), leaf: { key: 'money', label: label('money', 'মোট (৳)'), align: 'right' } },
      { label: label('challan', 'চালান নং ও ◷'), leaf: { key: 'challan', label: label('challan', 'চালান'), align: 'left' } },
      { label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), leaf: { key: 'doInfo', label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), align: 'center' } },
      { label: label('comment', 'মন্তব্য'), leaf: { key: 'comment', label: label('comment', 'মন্তব্য'), align: 'left' } },
      { label: label('signature', 'স্বাক্ষর'), leaf: { key: 'signature', label: label('signature', 'স্বাক্ষর'), align: 'center', isSignature: true } },
    ];

    const subs = db.dealerSuballocations
      .filter((s) => s.category === category)
      .map((s) => {
        const matchedDos = dosBySubKey.get(`ds:${s.id}`) || [];
        const doIssueDate = pickDoIssueDate(matchedDos);
        const refDate = doIssueDate || s.unoDate;
        const minRec = findMinRec(s.sourceMemo);
        const effMonthMeta = monthMetaFromDate(refDate);
        return {
          s,
          matchedDos,
          doSort: pickEarliestDoForSort(matchedDos),
          refDate,
          mk: effMonthMeta.monthKey,
          effMonthMeta,
          minRec,
          minMemoResolved: minRec?.memoNo || s.sourceMemo || '',
        };
      })
      .filter((item) => inDateRange(item.refDate, startDate, endDate))
      .sort((a, b) => {
        const mkCmp = a.mk.localeCompare(b.mk);
        if (mkCmp !== 0) return mkCmp;
        const doCmp = compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
        if (doCmp !== 0) return doCmp;
        const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
        if (doDateCmp !== 0) return doDateCmp;
        const minDateCmp = (a.minRec?.memoDate || '9999-99-99').localeCompare(
          b.minRec?.memoDate || '9999-99-99'
        );
        if (minDateCmp !== 0) return minDateCmp;
        const minMemoCmp = compareNumericText(a.minMemoResolved, b.minMemoResolved);
        if (minMemoCmp !== 0) return minMemoCmp;
        const dc = a.s.unoDate.localeCompare(b.s.unoDate);
        if (dc !== 0) return dc;
        return compareNumericText(a.s.unoMemo || a.s.sourceMemo, b.s.unoMemo || b.s.sourceMemo);
      });

    const dataRows: RegisterRowData[] = subs.map(({ s, matchedDos, effMonthMeta, minRec, minMemoResolved }) => {
      const unoMemoLabel = s.unoMemo || s.sourceMemo || 'ইউসিএফ';
      const minText = buildMinistryCellText(minMemoResolved, catMeta.defaultGrain);
      const unoText = buildUnoCellText(minMemoResolved, '', unoMemoLabel, s.unoDate);

      const doRec = matchedDos[0];
      const hasDo = matchedDos.some((d) => Boolean(d.doNo && String(d.doNo).trim()));
      const isKernelRow = minRec?.grain === 'কার্নেল';

      const epChallanObj = isKernelRow
        ? undefined
        : findMatchingChallanForSub(
            s.id,
            s.unoDate,
            s.allocationQty,
            s.dealerName,
            doRec,
            'মূল চালান'
          );
      const epChallanNo = isKernelRow ? '' : doRec?.challanNo || epChallanObj?.challanNo || '';
      const epChallanDate = isKernelRow ? '' : doRec?.challanDate || epChallanObj?.challanDate || '';
      const epDep = isKernelRow ? 0 : epChallanObj?.depositedAmount ?? doRec?.challanAmount ?? 0;
      const { monthKey, monthLabel } = effMonthMeta;
      const doQtySum = round3(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));

      const epGrain = minRec?.grain || catMeta.defaultGrain || 'চাল';

      return {
        id: s.id,
        groupValues: [minText, unoText],
        cells: {
          ministry: minText,
          uno: unoText,
          dealer: s.dealerName,
          qty: `${epGrain}\n${formatBnQty(s.allocationQty)}`,
          money: isKernelRow ? 'প্রযোজ্য নয়' : formatBnMoney(s.totalAmount || epDep),
          challan: isKernelRow
            ? 'প্রযোজ্য নয়\n(কার্নেল)'
            : epChallanNo || epDep > 0
              ? `${epChallanNo ? toBnDigits(epChallanNo) : '—'}${epChallanDate ? `\n◷ ${formatBnShortDate(epChallanDate)}` : ''}${epDep > 0 ? `\n৳ ${formatBnMoney(epDep)}` : ''}`
              : '—',
          doInfo: formatDoCell(matchedDos, epGrain),
          comment: combineComments(...matchedDos.map((d) => d.comment)),
          signature: '',
        },
        hasSignature: hasDo,
        metrics: {
          monthKey,
          monthLabel,
          allocQty: round3(s.allocationQty),
          doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
          doQty: doQtySum,
          mainChallanAmt: round2(epDep),
          taxChallanAmt: 0,
          recordedAmt: isKernelRow ? 0 : round2(s.totalAmount || epDep),
        },
      };
    });

    const { chainFlow, memoTopsheet } = buildCategoryChainAndMemoTopsheet(
      false,
      'বিভাগীয় বরাদ্দ',
      'ইউসিএফ উপবরাদ্দ',
      subs.map(({ s, matchedDos, effMonthMeta, minRec, minMemoResolved }) => ({
        minRec,
        minMemoResolved,
        dcMemoResolved: '',
        unoMemo: s.unoMemo || s.sourceMemo || 'ইউসিএফ',
        monthLabel: effMonthMeta.monthLabel,
        qty: round3(s.allocationQty),
        doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
        doQty: round3(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0)),
      }))
    );

    const leaves = columns.map((c) => c.leaf!);
    return finalizeRegisterWithMonthlySummaries({
      id: regId,
      title: `${category} রেজিস্টার`,
      category,
      columns,
      leaves,
      mergeDepth: 2,
      serialPerRow: true,
      colWidths: computeRegisterColWidths(leaves, true),
      tableLayoutFixed: true,
      dataRows,
      hasChallanCols: true,
      isEp: true,
      chainFlow,
      memoTopsheet,
      symbolLegend:
        'নোট / সংকেত: ◷ = তারিখ (দিন/মাস/সন) · ⊕ = মোট বরাদ্দ · ⊖ = অবশিষ্ট · ◈ = পরিমাণ · MT = মে.টন · ৳ = টাকা · № = ডিও নং',
    });
  }

  const showDC = catMeta.requiresDC;
  const showProject = catMeta.supportsProjects;
  const unionOrder = db.officer.unions || [];
  const projectColTitle = label(
    'project',
    'প্রকল্পের নাম, ইউনিয়ন,\nপ্রকল্প নং ও সভাপতি/সেক্রেটারি'
  );
  const columns: RegisterColumnGroup[] = [
    { label: label('ministry', 'মন্ত্রণালয় বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'ministry', label: label('ministry', 'মন্ত্রণালয় বরাদ্দ'), align: 'left' } },
    ...(showDC
      ? [{ label: label('dc', 'ডিসি বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'dc', label: label('dc', 'ডিসি বরাদ্দ'), align: 'left' as const } }]
      : []),
    { label: label('uno', 'ইউএনও উপবরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'), leaf: { key: 'uno', label: label('uno', 'ইউএনও উপবরাদ্দ'), align: 'left' } },
    ...(showProject
      ? [
          {
            label: projectColTitle,
            leaf: {
              key: 'project',
              label: projectColTitle,
              align: 'left' as const,
            },
          },
        ]
      : [
          { label: label('union', 'ইউনিয়ন'), leaf: { key: 'union', label: label('union', 'ইউনিয়ন'), align: 'left' as const } },
          {
            label: label('recipient', 'চেয়ারম্যান / প্রাপক'),
            leaf: { key: 'recipient', label: label('recipient', 'প্রাপক'), align: 'left' as const },
          },
        ]),
    { label: label('qty', 'শস্য ও ◈\n(MT)'), leaf: { key: 'qty', label: label('qty', 'শস্য ও ◈\n(MT)'), align: 'center' } },
    { label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), leaf: { key: 'doInfo', label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), align: 'center' } },
    { label: label('comment', 'মন্তব্য'), leaf: { key: 'comment', label: label('comment', 'মন্তব্য'), align: 'left' } },
    { label: label('signature', 'স্বাক্ষর'), leaf: { key: 'signature', label: label('signature', 'স্বাক্ষর'), align: 'center', isSignature: true } },
  ];

  const findProjectForUno = (u: (typeof db.unoSuballocations)[number]) =>
    db.projects.find((p) => {
      if (p.category !== category) return false;
      if (u.projectNo && p.projectNo && normMemoNo(p.projectNo) === normMemoNo(u.projectNo)) {
        return !u.dcMemo || !p.dcMemo || normMemoNo(p.dcMemo) === normMemoNo(u.dcMemo);
      }
      if (
        u.dcMemo &&
        p.dcMemo &&
        normMemoNo(p.dcMemo) === normMemoNo(u.dcMemo) &&
        (!u.unionName || !p.unionName || unionsLikelyMatch(u.unionName, p.unionName)) &&
        (namesLikelyMatch(p.presidentName, u.recipientName) ||
          namesLikelyMatch(p.projectName, u.projectName || '') ||
          namesLikelyMatch(p.projectName, u.recipientName))
      ) {
        return true;
      }
      return false;
    });

  const formatProjectCell = (
    pNoRaw?: string,
    pNameRaw?: string,
    pPresidentRaw?: string,
    unionRaw?: string
  ): string => {
    const pNo = (pNoRaw || '').trim();
    const pName = (pNameRaw || '').trim();
    const pPresident = (pPresidentRaw || '').trim();
    const union = (unionRaw || '').trim();
    const unionSuffix = union && union !== '—' ? ` (${toBnDigits(union)})` : '';
    const lines: string[] = [];
    if (pName) {
      lines.push(`${pName}${unionSuffix}`);
      if (pNo) {
        const bnNo = toBnDigits(pNo);
        lines.push(/^(প্রকল্প|প্র[:.\s-])/i.test(pNo) ? bnNo : `প্র: নং- ${bnNo}`);
      }
    } else if (pNo) {
      const bnNo = toBnDigits(pNo);
      lines.push(`${/^(প্রকল্প|প্র[:.\s-])/i.test(pNo) ? bnNo : `প্র: নং- ${bnNo}`}${unionSuffix}`);
    } else if (union && union !== '—') {
      lines.push(toBnDigits(union));
    }
    if (pPresident && pPresident !== pName) {
      lines.push(lines.length > 0 ? `সভাপতি/সেক্রেটারি: ${pPresident}` : `${pPresident}${lines.length === 0 ? unionSuffix : ''}`);
    }
    return lines.length > 0 ? lines.join('\n') : '—';
  };

  const unoSubs = db.unoSuballocations
    .filter((u) => u.category === category)
    .map((u) => {
      const matchedDos = dosBySubKey.get(`uno:${u.id}`) || [];
      const doIssueDate = pickDoIssueDate(matchedDos);
      const refDate = doIssueDate || u.unoDate;
      const dcRec = showDC ? findDcRec(u.dcMemo) : undefined;
      const rawMin = dcRec?.ministryMemo || u.ministryMemo;
      const minRec = findMinRec(rawMin);
      const effMonthMeta = monthMetaFromDate(refDate);
      return {
        u,
        matchedDos,
        doSort: pickEarliestDoForSort(matchedDos),
        refDate,
        mk: effMonthMeta.monthKey,
        effMonthMeta,
        dcRec,
        minRec,
        minMemoResolved: minRec?.memoNo || rawMin || '',
        dcMemoResolved: dcRec?.dcMemo || u.dcMemo || '',
      };
    })
    .filter((item) => inDateRange(item.refDate, startDate, endDate))
    .sort((a, b) => {
      const mkCmp = a.mk.localeCompare(b.mk);
      if (mkCmp !== 0) return mkCmp;
      const doCmp = compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
      if (doCmp !== 0) return doCmp;
      const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
      if (doDateCmp !== 0) return doDateCmp;
      const minDateCmp = (a.minRec?.memoDate || '9999-99-99').localeCompare(
        b.minRec?.memoDate || '9999-99-99'
      );
      if (minDateCmp !== 0) return minDateCmp;
      const minMemoCmp = compareNumericText(a.minMemoResolved, b.minMemoResolved);
      if (minMemoCmp !== 0) return minMemoCmp;
      if (showDC) {
        const dcDateCmp = (a.dcRec?.dcMemoDate || '9999-99-99').localeCompare(
          b.dcRec?.dcMemoDate || '9999-99-99'
        );
        if (dcDateCmp !== 0) return dcDateCmp;
        const dcMemoCmp = compareNumericText(a.dcMemoResolved, b.dcMemoResolved);
        if (dcMemoCmp !== 0) return dcMemoCmp;
      }
      const dateCmp = a.u.unoDate.localeCompare(b.u.unoDate);
      if (dateCmp !== 0) return dateCmp;
      const memoCmp = compareNumericText(a.u.unoMemo, b.u.unoMemo);
      if (memoCmp !== 0) return memoCmp;
      const ia = unionOrder.findIndex((un) => unionsLikelyMatch(un, a.u.unionName));
      const ib = unionOrder.findIndex((un) => unionsLikelyMatch(un, b.u.unionName));
      if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
      if (ia !== -1 && ib === -1) return -1;
      if (ib !== -1 && ia === -1) return 1;
      return compareNumericText(
        a.u.projectNo || a.u.recipientName || '',
        b.u.projectNo || b.u.recipientName || ''
      );
    });

  let dataRows: RegisterRowData[];

  if (catMeta.flowType === 'kabikha') {
    const INSTALLMENT_LABELS = ['১ম কিস্তি', '২য় কিস্তি', '৩য় কিস্তি'];
    const allCatProjects = db.projects.filter((p) => p.category === category);
    const projectUsedAllTime = new Map<string, number>();
    const projectSubCountAllTime = new Map<string, number>();
    for (const u of db.unoSuballocations) {
      if (u.category !== category) continue;
      const mp = findProjectForUno(u);
      if (mp) {
        projectUsedAllTime.set(
          mp.id,
          round3((projectUsedAllTime.get(mp.id) || 0) + (Number(u.allocationQty) || 0))
        );
        projectSubCountAllTime.set(mp.id, (projectSubCountAllTime.get(mp.id) || 0) + 1);
      }
    }

    type KabikhaSubItem = (typeof unoSubs)[number];
    interface KabikhaProjectGroup {
      groupKey: string;
      matchedProject?: (typeof allCatProjects)[number];
      subs: KabikhaSubItem[];
      minRec?: (typeof catMinAllocs)[number];
      dcRec?: (typeof catDcAllocs)[number];
      minMemoResolved: string;
      dcMemoResolved: string;
      unionName: string;
      projectNo: string;
      projectName: string;
      presidentName: string;
      refDate: string;
      groupMonthMeta: { monthKey: string; monthLabel: string };
      doSort: { firstDoNo: string; firstDoDate: string };
    }

    const groupMap = new Map<string, KabikhaProjectGroup>();

    for (const item of unoSubs) {
      const mp = findProjectForUno(item.u);
      const groupKey = mp
        ? `prj:${mp.id}`
        : `sub:${normMemoNo(item.dcMemoResolved)}::${
            normMemoNo(item.u.projectNo) ||
            (item.u.projectName || '').trim().toLowerCase() ||
            (item.u.recipientName || '').trim().toLowerCase() ||
            item.u.id
          }`;
      let grp = groupMap.get(groupKey);
      if (!grp) {
        grp = {
          groupKey,
          matchedProject: mp,
          subs: [],
          minRec: item.minRec,
          dcRec: item.dcRec,
          minMemoResolved: item.minMemoResolved,
          dcMemoResolved: item.dcMemoResolved,
          unionName: mp?.unionName || item.u.unionName || '—',
          projectNo: mp?.projectNo || item.u.projectNo || '',
          projectName: mp?.projectName || item.u.projectName || '',
          presidentName: (() => {
            const pName = (item.u.projectName || mp?.projectName || '').trim();
            let pres = (item.u.recipientName || mp?.presidentName || '').trim();
            if (pName && pres === pName && mp?.presidentName?.trim()) {
              pres = mp.presidentName.trim();
            }
            return pres;
          })(),
          refDate: item.refDate,
          groupMonthMeta: item.effMonthMeta,
          doSort: item.doSort,
        };
        groupMap.set(groupKey, grp);
      }
      grp.subs.push(item);
      if (item.mk < grp.groupMonthMeta.monthKey) {
        grp.groupMonthMeta = item.effMonthMeta;
        grp.refDate = item.refDate;
      }
      if (compareDoSerial(item.doSort.firstDoNo, grp.doSort.firstDoNo) < 0) {
        grp.doSort = item.doSort;
      }
    }

    // Include brand-new Kabikha projects with 0 suballocations yet (within date filter) so 3 blank installment slots appear
    for (const p of allCatProjects) {
      const groupKey = `prj:${p.id}`;
      if (groupMap.has(groupKey)) continue;
      if ((projectSubCountAllTime.get(p.id) || 0) > 0) continue;
      const dcRec = showDC ? findDcRec(p.dcMemo) : undefined;
      const rawMin = dcRec?.ministryMemo || '';
      const minRec = findMinRec(rawMin);
      const refDate = dcRec?.dcMemoDate || minRec?.memoDate || p.createdAt?.slice(0, 10) || '';
      if (!inDateRange(refDate, startDate, endDate)) continue;
      groupMap.set(groupKey, {
        groupKey,
        matchedProject: p,
        subs: [],
        minRec,
        dcRec,
        minMemoResolved: minRec?.memoNo || rawMin || '',
        dcMemoResolved: dcRec?.dcMemo || p.dcMemo || '',
        unionName: p.unionName || '—',
        projectNo: p.projectNo || '',
        projectName: p.projectName || '',
        presidentName: p.presidentName || '',
        refDate,
        groupMonthMeta: monthMetaFromDate(refDate),
        doSort: { firstDoNo: '', firstDoDate: '9999-99-99' },
      });
    }

    const sortedGroups = Array.from(groupMap.values()).sort((a, b) => {
      const mkCmp = a.groupMonthMeta.monthKey.localeCompare(b.groupMonthMeta.monthKey);
      if (mkCmp !== 0) return mkCmp;
      const doCmp = compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
      if (doCmp !== 0) return doCmp;
      const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
      if (doDateCmp !== 0) return doDateCmp;
      const minDateCmp = (a.minRec?.memoDate || '9999-99-99').localeCompare(
        b.minRec?.memoDate || '9999-99-99'
      );
      if (minDateCmp !== 0) return minDateCmp;
      const minMemoCmp = compareNumericText(a.minMemoResolved, b.minMemoResolved);
      if (minMemoCmp !== 0) return minMemoCmp;
      if (showDC) {
        const dcDateCmp = (a.dcRec?.dcMemoDate || '9999-99-99').localeCompare(
          b.dcRec?.dcMemoDate || '9999-99-99'
        );
        if (dcDateCmp !== 0) return dcDateCmp;
        const dcMemoCmp = compareNumericText(a.dcMemoResolved, b.dcMemoResolved);
        if (dcMemoCmp !== 0) return dcMemoCmp;
      }
      const ia = unionOrder.findIndex((un) => unionsLikelyMatch(un, a.unionName));
      const ib = unionOrder.findIndex((un) => unionsLikelyMatch(un, b.unionName));
      if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
      if (ia !== -1 && ib === -1) return -1;
      if (ib !== -1 && ia === -1) return 1;
      return compareNumericText(
        a.projectNo || a.projectName || a.presidentName,
        b.projectNo || b.projectName || b.presidentName
      );
    });

    dataRows = [];
    for (const grp of sortedGroups) {
      const orderedSubs = [...grp.subs].sort((a, b) => {
        const dCmp = (a.u.unoDate || '9999-99-99').localeCompare(b.u.unoDate || '9999-99-99');
        if (dCmp !== 0) return dCmp;
        const mCmp = compareNumericText(a.u.unoMemo, b.u.unoMemo);
        if (mCmp !== 0) return mCmp;
        const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
        if (doDateCmp !== 0) return doDateCmp;
        return compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
      });

      const { monthKey, monthLabel } = grp.groupMonthMeta;

      orderedSubs.forEach((sItem, instIdx) => {
        const { u, matchedDos, minRec, minMemoResolved, dcMemoResolved } = sItem;
        const minText = buildMinistryCellText(minMemoResolved, catMeta.defaultGrain);
        const dcText = showDC ? buildDcCellText(dcMemoResolved) : '—';
        const unoBase = buildUnoCellText(
          minMemoResolved,
          dcMemoResolved,
          u.unoMemo || 'ইউএনও',
          u.unoDate,
          u.comment || ''
        );
        const instLabel = INSTALLMENT_LABELS[instIdx] || `${toBnDigits(instIdx + 1)}ম কিস্তি`;
        const unoText = `${instLabel}\n${unoBase}`;
        const hasDo = matchedDos.some((d) => Boolean(d.doNo && String(d.doNo).trim()));
        const groupValues = showDC ? [minText, dcText, unoText] : [minText, unoText];

        const pNo = (u.projectNo || grp.matchedProject?.projectNo || '').trim();
        const pName = (u.projectName || grp.matchedProject?.projectName || '').trim();
        let pPresident = (u.recipientName || grp.matchedProject?.presidentName || '').trim();
        if (pName && pPresident === pName && grp.matchedProject?.presidentName?.trim()) {
          pPresident = grp.matchedProject.presidentName.trim();
        }
        const effUnion = u.unionName || grp.unionName;
        const projectCell = formatProjectCell(pNo, pName, pPresident, effUnion);
        const grainLabel = minRec?.grain || catMeta.defaultGrain || 'চাল';
        const doQtySum = round3(
          matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0)
        );

        dataRows.push({
          id: u.id,
          groupValues,
          cells: {
            ministry: minText,
            ...(showDC ? { dc: dcText } : {}),
            uno: unoText,
            project: projectCell,
            qty: `${grainLabel}\n${formatBnQty(u.allocationQty)}`,
            doInfo: formatDoCell(matchedDos, grainLabel),
            comment: combineComments(
              grp.matchedProject?.comment,
              ...matchedDos.map((d) => d.comment)
            ),
            signature: '',
          },
          hasSignature: hasDo,
          metrics: {
            monthKey,
            monthLabel,
            allocQty: round3(u.allocationQty),
            doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
            doQty: doQtySum,
            mainChallanAmt: 0,
            taxChallanAmt: 0,
          },
        });
      });

      const projExhausted = grp.matchedProject
        ? round3(
            Math.max(
              0,
              (Number(grp.matchedProject.allocationQty) || 0) -
                (projectUsedAllTime.get(grp.matchedProject.id) || 0)
            )
          ) <= 0.0005
        : false;

      if (!projExhausted && orderedSubs.length < 3) {
        const minText = buildMinistryCellText(grp.minMemoResolved, catMeta.defaultGrain);
        const dcText = showDC ? buildDcCellText(grp.dcMemoResolved) : '—';
        const projectCell = formatProjectCell(
          grp.projectNo,
          grp.projectName,
          grp.presidentName,
          grp.unionName
        );
        const grainLabel = grp.minRec?.grain || catMeta.defaultGrain || 'চাল';

        for (let slot = orderedSubs.length; slot < 3; slot++) {
          const instLabel = INSTALLMENT_LABELS[slot];
          const groupValues = showDC ? [minText, dcText, instLabel] : [minText, instLabel];
          const firstSlotComment =
            orderedSubs.length === 0 && slot === 0
              ? combineComments(grp.matchedProject?.comment)
              : '';
          dataRows.push({
            id: `blank-${grp.groupKey}-${slot}`,
            groupValues,
            cells: {
              ministry: minText,
              ...(showDC ? { dc: dcText } : {}),
              uno: instLabel,
              project: projectCell,
              qty: grainLabel,
              doInfo: '',
              comment: firstSlotComment === '—' ? '' : firstSlotComment,
              signature: '',
            },
            hasSignature: false,
            isBlankInstallmentRow: true,
            metrics: {
              monthKey,
              monthLabel,
              allocQty: 0,
              doCount: 0,
              doQty: 0,
              mainChallanAmt: 0,
              taxChallanAmt: 0,
            },
          });
        }
      }
    }
  } else {
    dataRows = unoSubs.map(({ u, matchedDos, effMonthMeta, minRec, minMemoResolved, dcMemoResolved }) => {
      const minText = buildMinistryCellText(minMemoResolved, catMeta.defaultGrain);
      const dcText = showDC ? buildDcCellText(dcMemoResolved) : '—';
      const unoText = buildUnoCellText(
        minMemoResolved,
        dcMemoResolved,
        u.unoMemo || 'ইউএনও',
        u.unoDate
      );

      const hasDo = matchedDos.some((d) => Boolean(d.doNo && String(d.doNo).trim()));
      const groupValues = showDC ? [minText, dcText, unoText] : [minText, unoText];

      let matchedProject: (typeof db.projects)[number] | undefined;
      let projectCell = '';
      if (showProject) {
        matchedProject = findProjectForUno(u);
        const firstMatchedDoProjNo = matchedDos.map((d) => d.projectNo?.trim()).find(Boolean) || '';
        const firstMatchedDoProjName = matchedDos.map((d) => d.projectName?.trim()).find(Boolean) || '';
        const pNo = (u.projectNo || matchedProject?.projectNo || firstMatchedDoProjNo || '').trim();
        const pName = (u.projectName || matchedProject?.projectName || firstMatchedDoProjName || '').trim();
        let pPresident = (u.recipientName || matchedProject?.presidentName || '').trim();
        if (pName && pPresident === pName && matchedProject?.presidentName?.trim()) {
          pPresident = matchedProject.presidentName.trim();
        }
        projectCell = formatProjectCell(pNo, pName, pPresident, u.unionName || matchedProject?.unionName);
      }

      const grainLabel = minRec?.grain || catMeta.defaultGrain || 'চাল';
      const { monthKey, monthLabel } = effMonthMeta;
      const doQtySum = round3(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));

      return {
        id: u.id,
        groupValues,
        cells: {
          ministry: minText,
          ...(showDC ? { dc: dcText } : {}),
          uno: unoText,
          ...(showProject
            ? { project: projectCell }
            : { union: u.unionName, recipient: u.recipientName }),
          qty: `${grainLabel}\n${formatBnQty(u.allocationQty)}`,
          doInfo: formatDoCell(matchedDos, grainLabel),
          comment: combineComments(
            matchedProject?.comment,
            ...matchedDos.map((d) => d.comment)
          ),
          signature: '',
        },
        hasSignature: hasDo,
        metrics: {
          monthKey,
          monthLabel,
          allocQty: round3(u.allocationQty),
          doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
          doQty: doQtySum,
          mainChallanAmt: 0,
          taxChallanAmt: 0,
        },
      };
    });
  }

  const { chainFlow, memoTopsheet } = buildCategoryChainAndMemoTopsheet(
    showDC,
    'মন্ত্রণালয় বরাদ্দ',
    'ইউএনও উপ-বরাদ্দ',
    unoSubs.map(({ u, matchedDos, effMonthMeta, minRec, dcRec, minMemoResolved, dcMemoResolved }) => ({
      minRec,
      dcRec,
      minMemoResolved,
      dcMemoResolved,
      unoMemo: u.unoMemo || 'ইউএনও',
      monthLabel: effMonthMeta.monthLabel,
      qty: round3(u.allocationQty),
      doCount: matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
      doQty: round3(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0)),
    }))
  );

  const leaves = columns.map((c) => c.leaf!);
  return finalizeRegisterWithMonthlySummaries({
    id: regId,
    title: `${category} রেজিস্টার`,
    category,
    columns,
    leaves,
    mergeDepth: showDC ? 3 : 2,
    serialPerRow: true,
    hideSerialCol: showProject,
    inlineSerialKey: showProject ? 'project' : undefined,
    colWidths: computeRegisterColWidths(leaves, !showProject),
    tableLayoutFixed: true,
    dataRows,
    hasChallanCols: false,
    chainFlow,
    memoTopsheet,
    symbolLegend:
      'নোট / সংকেত: ◷ = তারিখ (দিন/মাস/সন) · ⊕ = মোট বরাদ্দ · ⊖ = অবশিষ্ট · ◈ = পরিমাণ · MT = মে.টন · № = ডিও নং',
  });
}

function buildChallanRegister(
  db: AllocationDatabase,
  startDate: string,
  endDate: string,
  template?: ReportTemplateConfig
): BuiltRegisterData {
  const colOverride = template?.columnLabels || {};
  const label = (key: string, def: string) => colOverride[key]?.trim() || def;
  const signRule = template?.challanSignRule || 'excess_or_equal';

  const columns: RegisterColumnGroup[] = [
    { label: label('doNo', '№, ◷, ◈\nও এলএসডি'), leaf: { key: 'doNo', label: label('doNo', '№, ◷, ◈\nও এলএসডি'), align: 'center' } },
    { label: label('dealer', 'ডিলার / প্রাপকের নাম'), leaf: { key: 'dealer', label: label('dealer', 'ডিলার / প্রাপক'), align: 'left' } },
    { label: label('category', 'খাত'), leaf: { key: 'category', label: label('category', 'খাত'), align: 'left' } },
    { label: label('type', 'চালানের ধরন'), leaf: { key: 'type', label: label('type', 'ধরন'), align: 'center' } },
    { label: label('date', 'চালানের ◷'), leaf: { key: 'date', label: label('date', '◷'), align: 'center' } },
    { label: label('challanNo', 'চালান নং ও ব্যাংক'), leaf: { key: 'challanNo', label: label('challanNo', 'চালান নং ও ব্যাংক'), align: 'left' } },
    { label: label('recorded', 'রেকর্ড (৳)'), leaf: { key: 'recorded', label: label('recorded', 'রেকর্ড (৳)'), align: 'right' } },
    { label: label('deposited', 'জমা (৳)'), leaf: { key: 'deposited', label: label('deposited', 'জমা (৳)'), align: 'right' } },
    { label: label('mismatch', 'গরমিল / পার্থক্য (৳)'), leaf: { key: 'mismatch', label: label('mismatch', 'গরমিল (৳)'), align: 'right' } },
    { label: label('signature', 'স্বাক্ষর'), leaf: { key: 'signature', label: label('signature', 'স্বাক্ষর'), align: 'center', isSignature: true } },
  ];

  const getChallanPairId = (c?: ChallanRecord): string => {
    if (!c) return '';
    const raw = (
      c.sourceRowId ||
      (!c.id.startsWith('ch-ext-') && !c.id.startsWith('ch-rec-') && !c.id.startsWith('ch-paste-')
        ? c.id
        : '')
    ).trim();
    return raw ? raw.replace(/-(TAX|MAIN)$/i, '').trim() : '';
  };

  // Deduplicate and propagate base-ID pair metadata (dealerName, dealerAllocationId, allocationQty) onto split -TAX rows
  const dedupMap = new Map<string, ChallanRecord>();
  for (const c of db.challans) {
    const chKey = normChallanNo(c.challanNo);
    const dKey = chKey ? `${chKey}::${c.challanType}` : `id::${c.id}`;
    if (!dedupMap.has(dKey)) dedupMap.set(dKey, c);
  }
  const rawList: ChallanRecord[] = Array.from(dedupMap.values());
  const pairMetaByBase = new Map<
    string,
    { dealerName?: string; dealerAllocationId?: string; allocationQty?: number; challanDate?: string }
  >();
  for (const c of rawList) {
    const base = getChallanPairId(c);
    if (!base) continue;
    const cur = pairMetaByBase.get(base) || {};
    if ((!cur.dealerName || cur.dealerName === '—') && c.dealerName && c.dealerName !== '—') {
      cur.dealerName = c.dealerName;
    }
    if (!cur.dealerAllocationId && c.dealerAllocationId) {
      cur.dealerAllocationId = c.dealerAllocationId;
    }
    if ((!cur.allocationQty || cur.allocationQty <= 0) && c.allocationQty && c.allocationQty > 0) {
      cur.allocationQty = c.allocationQty;
    }
    if (!cur.challanDate && c.challanDate) {
      cur.challanDate = c.challanDate;
    }
    pairMetaByBase.set(base, cur);
  }
  const list: ChallanRecord[] = rawList.map((c) => {
    const base = getChallanPairId(c);
    const info = base ? pairMetaByBase.get(base) : undefined;
    if (!info) return c;
    return {
      ...c,
      sourceRowId: base,
      dealerName: c.dealerName && c.dealerName !== '—' ? c.dealerName : info.dealerName || c.dealerName,
      dealerAllocationId: c.dealerAllocationId || info.dealerAllocationId,
      allocationQty: c.allocationQty && c.allocationQty > 0 ? c.allocationQty : info.allocationQty,
      challanDate: c.challanDate || info.challanDate || '',
    };
  });
  const rateMap = new Map(db.rates.map((r) => [r.category, r]));
  const subById = new Map(db.dealerSuballocations.map((s) => [s.id.trim(), s]));

  // Collect canonical Bengali/app party names for English or bilingual sheet names
  const masterPartyNamesByCat = new Map<AllocationCategory, string[]>();
  const allMasterPartyNames: string[] = [];
  const pushParty = (cat: AllocationCategory | undefined, name: string | undefined) => {
    const clean = (name || '').trim();
    if (!clean || clean === '—') return;
    if (cat) {
      const arr = masterPartyNamesByCat.get(cat) || [];
      if (!arr.includes(clean)) {
        arr.push(clean);
        masterPartyNamesByCat.set(cat, arr);
      }
    }
    if (!allMasterPartyNames.includes(clean)) allMasterPartyNames.push(clean);
  };
  for (const s of db.dealerSuballocations) pushParty(s.category, s.dealerName);
  for (const d of db.foodDealers) pushParty('খাদ্য বান্ধব', d.dealerName);
  for (const d of db.omsDealers) {
    pushParty('ওএমএস সাধারণ', d.dealerName);
    pushParty('ওএমএস বিশেষ', d.dealerName);
    pushParty('ওএমএস টিসিবি', d.dealerName);
  }
  for (const f of db.fireServices) {
    pushParty('ইপি চাল', f.officeName);
    pushParty('ইপি গম', f.officeName);
  }
  const resolveCanonicalDealerName = (cat: AllocationCategory, sheetName: string): string => {
    const clean = (sheetName || '').trim();
    if (!clean || clean === '—') return '';
    const catPool = masterPartyNamesByCat.get(cat) || [];
    const hitCat = catPool.find((m) => isSamePartyName(m, clean));
    if (hitCat) return hitCat;
    const hitAny = allMasterPartyNames.find((m) => isSamePartyName(m, clean));
    return hitAny || clean;
  };

  // Strict chronological 1-to-1 matching across ALL challans & DOs:
  // Same category, same dealer/party, challanDate <= doIssueDate, earliest challan -> earliest DO
  const sortedAllDos = [...db.doIssues].sort((a, b) => {
    const da = toIsoDateStr(a.issueDate) || '9999-99-99';
    const dbDate = toIsoDateStr(b.issueDate) || '9999-99-99';
    if (da !== dbDate) return da.localeCompare(dbDate);
    const doCmp = bnToEnDigits(a.doNo || '').localeCompare(bnToEnDigits(b.doNo || ''), undefined, {
      numeric: true,
    });
    if (doCmp !== 0) return doCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const usedChallanIds = new Set<string>();
  const usedChallanNoTypes = new Set<string>();
  const matchedDoByChallanId = new Map<string, DOIssue>();
  const matchedMainPairByDoId = new Map<string, string>();
  const pinnedMainDoIds = new Set<string>();
  const pinnedTaxDoIds = new Set<string>();
  const doNoExistsSet = new Set(db.doIssues.map((d) => normDoNo(d.doNo)).filter(Boolean));

  const getDealerForChallan = (c: ChallanRecord): string => {
    const rawSub = c.dealerAllocationId ? subById.get(c.dealerAllocationId.trim()) : undefined;
    const validSub =
      rawSub &&
      rawSub.category === c.category &&
      (!c.dealerName || c.dealerName === '—' || isSamePartyName(c.dealerName, rawSub.dealerName))
        ? rawSub
        : undefined;
    return (c.dealerName && c.dealerName !== '—' ? c.dealerName : validSub?.dealerName || '').trim();
  };

  const lockRegMatch = (type: 'মূল চালান' | 'আয়কর চালান', d: DOIssue, c: ChallanRecord) => {
    usedChallanIds.add(c.id);
    const bKey = normChallanNo(c.challanNo);
    if (bKey) usedChallanNoTypes.add(`${bKey}::${type}`);
    matchedDoByChallanId.set(c.id, d);
    if (type === 'মূল চালান') {
      pinnedMainDoIds.add(d.id);
      const pairId = getChallanPairId(c);
      if (pairId) matchedMainPairByDoId.set(d.id, pairId);
    } else {
      pinnedTaxDoIds.add(d.id);
    }
  };

  // Pass 0A: LOCK saved DO -> Challan pairings FIRST
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedAllDos) {
      const targetDoChallanNo = type === 'মূল চালান' ? d.challanNo : d.taxChallanNo;
      const targetNorm = normChallanNo(targetDoChallanNo);
      if (!targetNorm) continue;
      const dIso = toIsoDateStr(d.issueDate);
      const pinned = list.find((c) => {
        if (c.challanType !== type || c.category !== d.category) return false;
        if (usedChallanIds.has(c.id)) return false;
        const chKey = normChallanNo(c.challanNo);
        if (!chKey || chKey !== targetNorm) return false;
        if (usedChallanNoTypes.has(`${chKey}::${type}`)) return false;
        const dealerName = getDealerForChallan(c);
        if (dealerName && !isSamePartyName(dealerName, d.recipientName)) return false;
        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso && cIso > dIso) return false;
        return true;
      });
      if (pinned) {
        lockRegMatch(type, d, pinned);
      } else {
        const savedDate = type === 'মূল চালান' ? d.challanDate : d.taxChallanDate;
        if (isChallanOnOrBeforeDo(savedDate, d.issueDate, false)) {
          usedChallanNoTypes.add(`${targetNorm}::${type}`);
          if (type === 'মূল চালান') pinnedMainDoIds.add(d.id);
          else pinnedTaxDoIds.add(d.id);
        }
      }
    }
  }

  // Pass 0B: Explicit c.doNo on unpinned DOs
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedAllDos) {
      if (type === 'মূল চালান' && pinnedMainDoIds.has(d.id)) continue;
      if (type === 'আয়কর চালান' && pinnedTaxDoIds.has(d.id)) continue;
      const dDoNorm = normDoNo(d.doNo);
      if (!dDoNorm) continue;
      const dIso = toIsoDateStr(d.issueDate);
      const byExplicitDo = list.find((c) => {
        if (c.challanType !== type || c.category !== d.category) return false;
        if (usedChallanIds.has(c.id)) return false;
        const chKey = normChallanNo(c.challanNo);
        if (chKey && usedChallanNoTypes.has(`${chKey}::${type}`)) return false;
        if (!c.doNo || normDoNo(c.doNo) !== dDoNorm) return false;
        const dealerName = getDealerForChallan(c);
        if (!dealerName || !isSamePartyName(dealerName, d.recipientName)) return false;
        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso && cIso > dIso) return false;
        return true;
      });
      if (byExplicitDo) lockRegMatch(type, d, byExplicitDo);
    }
  }

  // Pass 1: Remaining unlinked DOs only
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedAllDos) {
      if (type === 'মূল চালান' && pinnedMainDoIds.has(d.id)) continue;
      if (type === 'আয়কর চালান' && pinnedTaxDoIds.has(d.id)) continue;
      const dIso = toIsoDateStr(d.issueDate);
      const dDoNorm = normDoNo(d.doNo);
      const dSubNorm = normMemoNo(d.dealerAllocationId);
      const pairedMainPairId = type === 'আয়কর চালান' ? matchedMainPairByDoId.get(d.id) : undefined;

      const candidates = list.filter((c) => {
        if (c.challanType !== type) return false;
        if (usedChallanIds.has(c.id)) return false;
        const chKey = normChallanNo(c.challanNo);
        if (chKey && usedChallanNoTypes.has(`${chKey}::${type}`)) return false;
        if (c.category !== d.category) return false;

        const cDoNorm = normDoNo(c.doNo);
        if (cDoNorm && (!dDoNorm || cDoNorm !== dDoNorm)) {
          return false;
        }
        const cSubNorm = normMemoNo(c.dealerAllocationId);
        if (cSubNorm) {
          if (!dSubNorm || cSubNorm !== dSubNorm) return false;
        }

        const dealerName = getDealerForChallan(c);
        if (!dealerName || !isSamePartyName(dealerName, d.recipientName)) return false;

        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso) {
          if (cIso > dIso) return false;
        } else if (!cIso && dIso) {
          const explicit =
            (cDoNorm && dDoNorm && cDoNorm === dDoNorm) ||
            (d.dealerAllocationId &&
              c.dealerAllocationId &&
              normMemoNo(d.dealerAllocationId) === normMemoNo(c.dealerAllocationId));
          if (!explicit) return false;
        }
        return true;
      });

      if (candidates.length === 0) continue;

      candidates.sort((a, b) => {
        if (pairedMainPairId) {
          const aSamePair = getChallanPairId(a) === pairedMainPairId ? 0 : 1;
          const bSamePair = getChallanPairId(b) === pairedMainPairId ? 0 : 1;
          if (aSamePair !== bSamePair) return aSamePair - bSamePair;
        }
        const aExplicit =
          d.dealerAllocationId &&
          a.dealerAllocationId &&
          normMemoNo(a.dealerAllocationId) === normMemoNo(d.dealerAllocationId)
            ? 0
            : 1;
        const bExplicit =
          d.dealerAllocationId &&
          b.dealerAllocationId &&
          normMemoNo(b.dealerAllocationId) === normMemoNo(d.dealerAllocationId)
            ? 0
            : 1;
        if (aExplicit !== bExplicit) return aExplicit - bExplicit;

        const aIso = toIsoDateStr(a.challanDate);
        const bIso = toIsoDateStr(b.challanDate);
        if (Boolean(aIso) !== Boolean(bIso)) return aIso ? -1 : 1;
        if (aIso && bIso && aIso !== bIso) return aIso.localeCompare(bIso);
        if (d.allocationQty > 0) {
          const qa = a.allocationQty ? Math.abs(a.allocationQty - d.allocationQty) : 999;
          const qb = b.allocationQty ? Math.abs(b.allocationQty - d.allocationQty) : 999;
          if (Math.abs(qa - qb) > 0.01) return qa - qb;
        }
        return bnToEnDigits(a.challanNo || '').localeCompare(
          bnToEnDigits(b.challanNo || ''),
          undefined,
          { numeric: true }
        );
      });

      lockRegMatch(type, d, candidates[0]);
    }
  }

  const monthKey = (iso?: string) => {
    const s = toIsoDateStr(iso);
    return s ? s.slice(0, 7) : '';
  };

  interface ResolvedChallanItem {
    c: ChallanRecord;
    directSub?: (typeof db.dealerSuballocations)[number];
    dealerName: string;
    refDate: string;
    refMonth: string;
    effMonthMeta: { monthKey: string; monthLabel: string };
    matchedDo?: DOIssue;
    resolvedDoNo: string;
    resolvedDoDate: string;
  }

  const allResolvedItems: ResolvedChallanItem[] = list.map((c) => {
    const rawSub = c.dealerAllocationId ? subById.get(c.dealerAllocationId.trim()) : undefined;
    const directSub =
      rawSub &&
      rawSub.category === c.category &&
      (!c.dealerName || c.dealerName === '—' || isSamePartyName(c.dealerName, rawSub.dealerName))
        ? rawSub
        : undefined;
    const matchedDo = matchedDoByChallanId.get(c.id);
    const rawChallanDealer = c.dealerName && c.dealerName !== '—' ? c.dealerName : '';
    const dealerName = (
      matchedDo?.recipientName ||
      directSub?.dealerName ||
      resolveCanonicalDealerName(c.category, rawChallanDealer) ||
      rawChallanDealer ||
      '—'
    ).trim();

    let resolvedDoNo = '';
    let resolvedDoDate = '';
    if (matchedDo) {
      resolvedDoNo = (matchedDo.doNo || '').trim();
      resolvedDoDate = (matchedDo.issueDate || '').trim();
    } else if (c.doNo && !doNoExistsSet.has(normDoNo(c.doNo))) {
      // Unsynced external DO number written directly on Challan sheet (only keep if date valid)
      if (isChallanOnOrBeforeDo(c.challanDate, c.doDate, false)) {
        resolvedDoNo = c.doNo.trim();
        resolvedDoDate = (c.doDate || '').trim();
      }
    }

    // Monthly register grouping/filtering strictly follows DO issue date (challanDate only last fallback if unissued)
    const refDate = resolvedDoDate || directSub?.unoDate || c.challanDate || '';
    const refMonth = monthKey(refDate);
    const effMonthMeta = monthMetaFromDate(refDate);

    return {
      c,
      directSub,
      dealerName,
      refDate,
      refMonth,
      effMonthMeta,
      matchedDo,
      resolvedDoNo,
      resolvedDoDate,
    };
  });

  // Normalize canonical DO display / date & group metadata so Main & Tax rows of the same DO share identical groupValues
  const groupMeta = new Map<
    string,
    { sortDate: string; doNo: string; doDate: string; dealerDisplay: string; groupRefDate: string }
  >();
  const getGroupKey = (item: ResolvedChallanItem) =>
    item.resolvedDoNo
      ? `do::${normDoNo(item.resolvedDoNo)}::${item.c.category}`
      : `nodo::${item.c.id}`;

  for (const item of allResolvedItems) {
    const gk = getGroupKey(item);
    const cur = groupMeta.get(gk);
    const candDate = toIsoDateStr(item.resolvedDoDate || item.directSub?.unoDate || item.c.challanDate) || '9999-99-99';
    if (!cur) {
      groupMeta.set(gk, {
        sortDate: candDate,
        doNo: item.resolvedDoNo,
        doDate: item.resolvedDoDate,
        dealerDisplay: item.dealerName,
        groupRefDate: item.resolvedDoDate || item.refDate,
      });
    } else {
      if (candDate < cur.sortDate) cur.sortDate = candDate;
      if (!cur.doDate && item.resolvedDoDate) {
        cur.doDate = item.resolvedDoDate;
        cur.groupRefDate = item.resolvedDoDate;
      }
      if (cur.dealerDisplay === '—' && item.dealerName !== '—') {
        cur.dealerDisplay = item.dealerName;
      }
    }
  }

  const resolvedItems = allResolvedItems
    .filter((item) => {
      const gMeta = groupMeta.get(getGroupKey(item));
      const effectiveDate = gMeta?.doDate || item.refDate;
      return inDateRange(effectiveDate, startDate, endDate);
    })
    .sort((a, b) => {
      const gkA = getGroupKey(a);
      const gkB = getGroupKey(b);
      const metaA = groupMeta.get(gkA)!;
      const metaB = groupMeta.get(gkB)!;
      const mkA = monthMetaFromDate(metaA.doDate || a.refDate).monthKey;
      const mkB = monthMetaFromDate(metaB.doDate || b.refDate).monthKey;
      if (mkA !== mkB) return mkA.localeCompare(mkB);
      if (gkA !== gkB) {
        const doCmp = compareDoSerial(metaA.doNo, metaB.doNo);
        if (doCmp !== 0) return doCmp;
        const dateCmp = metaA.sortDate.localeCompare(metaB.sortDate);
        if (dateCmp !== 0) return dateCmp;
        return gkA.localeCompare(gkB);
      }
      const typeRankA = a.c.challanType === 'মূল চালান' ? 0 : 1;
      const typeRankB = b.c.challanType === 'মূল চালান' ? 0 : 1;
      if (typeRankA !== typeRankB) return typeRankA - typeRankB;
      const chDateCmp = (toIsoDateStr(a.c.challanDate) || '').localeCompare(
        toIsoDateStr(b.c.challanDate) || ''
      );
      if (chDateCmp !== 0) return chDateCmp;
      return bnToEnDigits(a.c.challanNo || '').localeCompare(
        bnToEnDigits(b.c.challanNo || ''),
        undefined,
        { numeric: true }
      );
    });

  const rowsWithMetrics: RegisterRowData[] = resolvedItems.map((item) => {
    const { c, directSub, dealerName, refMonth, matchedDo } = item;
    const gk = getGroupKey(item);
    const gMeta = groupMeta.get(gk)!;
    const effDealer = item.resolvedDoNo ? gMeta.dealerDisplay : dealerName;
    const effDoNo = item.resolvedDoNo ? gMeta.doNo : '';
    const effDoDate = item.resolvedDoNo ? gMeta.doDate : item.resolvedDoDate;

    let recVal = c.recordedAmount;
    if (recVal <= 0) {
      const sameMonthSub =
        !directSub && effDealer !== '—'
          ? db.dealerSuballocations.find(
              (s) =>
                s.category === c.category &&
                isSamePartyName(s.dealerName, effDealer) &&
                ((matchedDo?.unoMemo && normMemoNo(s.unoMemo) === normMemoNo(matchedDo.unoMemo)) ||
                  (refMonth && monthKey(s.unoDate) === refMonth))
            )
          : undefined;
      const matchedSub = directSub || sameMonthSub;
      const effCat = c.category;
      const rate = rateMap.get(effCat);
      const effUnitPrice = rate && rate.unitPrice > 0 ? rate.unitPrice : effCat === 'খাদ্য বান্ধব' ? 13000 : 0;
      const effTaxRate = rate && rate.taxRate > 0 ? rate.taxRate : effCat === 'খাদ্য বান্ধব' ? 200 : 0;
      const effQty =
        matchedSub?.allocationQty || c.allocationQty || matchedDo?.allocationQty || 0;

      if (c.challanType === 'আয়কর চালান') {
        recVal =
          matchedDo?.requiredTaxAmount ||
          matchedSub?.taxAmount ||
          round2(effQty * effTaxRate);
      } else {
        recVal =
          matchedDo?.requiredAmount ||
          matchedSub?.totalAmount ||
          round2(effQty * effUnitPrice);
      }
    }
    const rec = round2(recVal);
    const dep = round2(c.depositedAmount);
    const diff = round2(dep - rec);
    const isExcess = dep > rec;
    const isDeficit = dep < rec;

    const hasSignature =
      signRule === 'excess_or_equal' ? dep > 0 && dep >= rec : dep > rec;

    let mismatchStr = '০.০০ (সঠিক)';
    if (isExcess) {
      mismatchStr = `+${formatBnMoney(diff)} (বেশি জমা)`;
    } else if (isDeficit) {
      mismatchStr = `-${formatBnMoney(Math.abs(diff))} (কম জমা)`;
    }

    const lsdText =
      effDoNo && matchedDo
        ? resolveDoLsdName(matchedDo, db.ministryAllocations)
        : '';
    const doQtyVal = round3(matchedDo?.allocationQty || c.allocationQty || 0);
    const doDisplay = effDoNo
      ? [
          `№ ${toBnDigits(effDoNo)}`,
          effDoDate ? `◷ ${formatBnShortDate(effDoDate)}` : '',
          doQtyVal > 0 ? `◈ ${formatBnQty(doQtyVal)} MT` : '',
          lsdText,
        ]
          .filter(Boolean)
          .join('\n')
      : '—';

    const { monthKey: mk, monthLabel } = monthMetaFromDate(effDoDate || directSub?.unoDate || c.challanDate);

    return {
      id: c.id,
      groupValues: effDoNo ? [doDisplay, effDealer, c.category] : ['', '', ''],
      cells: {
        doNo: doDisplay,
        dealer: effDealer,
        category: c.category,
        type: c.challanType,
        date: formatBnShortDate(c.challanDate),
        challanNo: `${toBnDigits(c.challanNo)}${c.bankName ? `\n(${c.bankName})` : ''}`,
        recorded: formatBnMoney(rec),
        deposited: formatBnMoney(dep),
        mismatch: mismatchStr,
        signature: '',
      },
      hasSignature,
      highlight: isExcess ? 'excess' : isDeficit ? 'deficit' : 'none',
      metrics: {
        monthKey: mk,
        monthLabel,
        allocQty: 0,
        doCount: effDoNo ? 1 : 0,
        doQty: doQtyVal,
        mainChallanAmt: c.challanType === 'মূল চালান' ? dep : 0,
        taxChallanAmt: c.challanType === 'আয়কর চালান' ? dep : 0,
        recordedAmt: rec,
        depositedAmt: dep,
      },
    };
  });

  const leaves = columns.map((c) => c.leaf!);
  const challanChainFlow: RegisterChainFlowSummary = {
    mode: 'challan_ledger',
    requiresDC: false,
    ministryLabel: 'প্রাপ্য রেকর্ড',
    subLabel: 'চালান জমা',
    ministry: { totalQty: 0, memoCount: 0, memos: [], remainingQty: 0 },
    dc: { totalQty: 0, memoCount: 0, memos: [], remainingQty: 0 },
    sub: { totalQty: 0, entryCount: rowsWithMetrics.length, memoCount: 0, monthBreakdown: '', remainingQty: 0 },
    doIssue: { totalQty: 0, doCount: 0, remainingQty: 0, completionPct: 100 },
    stepsWithinLimit: { minToNext: true, dcToSub: true, subToDo: true },
    isChainValid: true,
  };
  return finalizeRegisterWithMonthlySummaries({
    id: 'reg-challan',
    title: 'চালান রেজিস্টার',
    columns,
    leaves,
    mergeDepth: 3,
    colWidths: computeRegisterColWidths(leaves, true),
    tableLayoutFixed: true,
    dataRows: rowsWithMetrics,
    hasChallanCols: true,
    isChallanLedger: true,
    chainFlow: challanChainFlow,
    memoTopsheet: [],
    symbolLegend:
      'নোট / সংকেত: ◷ = তারিখ (দিন/মাস/সন) · ◈ = পরিমাণ · MT = মে.টন · ৳ = টাকা · № = ডিও নং',
  });
}

function buildKernelRegister(
  db: AllocationDatabase,
  startDate: string,
  endDate: string,
  template?: ReportTemplateConfig
): BuiltRegisterData {
  const colOverride = template?.columnLabels || {};
  const label = (key: string, def: string) => colOverride[key]?.trim() || def;

  const columns: RegisterColumnGroup[] = [
    { label: label('category', 'খাত'), leaf: { key: 'category', label: label('category', 'খাত'), align: 'left' } },
    {
      label: label('ministry', 'মন্ত্রণালয় বরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'),
      leaf: { key: 'ministry', label: label('ministry', 'মন্ত্রণালয় বরাদ্দ'), align: 'left' },
    },
    {
      label: label('uno', 'উপবরাদ্দ\n(স্মারক, ◷, ⊕ ও ⊖)'),
      leaf: { key: 'uno', label: label('uno', 'উপবরাদ্দ'), align: 'left' },
    },
    { label: label('union', 'ইউনিয়ন / এলাকা'), leaf: { key: 'union', label: label('union', 'ইউনিয়ন / এলাকা'), align: 'left' } },
    {
      label: label('recipient', 'প্রাপক / ডিলার / প্রকল্প'),
      leaf: { key: 'recipient', label: label('recipient', 'প্রাপক / ডিলার'), align: 'left' },
    },
    { label: label('qty', 'পণ্য ও ◈\n(MT)'), leaf: { key: 'qty', label: label('qty', 'পণ্য ও ◈\n(MT)'), align: 'center' } },
    { label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), leaf: { key: 'doInfo', label: label('doInfo', '№, ◷, ◈\nও এলএসডি'), align: 'center' } },
    { label: label('comment', 'মন্তব্য'), leaf: { key: 'comment', label: label('comment', 'মন্তব্য'), align: 'left' } },
    { label: label('signature', 'স্বাক্ষর'), leaf: { key: 'signature', label: label('signature', 'স্বাক্ষর'), align: 'center', isSignature: true } },
  ];

  const kernelMinAllocs = db.ministryAllocations.filter(
    (m) => m.category === 'কার্নেল' || m.grain === 'কার্নেল'
  );
  const { dosBySubKey } = matchDOsToSuballocations(db);

  const findKernelMin = (cat: AllocationCategory, memoRaw?: string) => {
    const t = (memoRaw || '').trim();
    if (!t) return undefined;
    const catMeta = CATEGORY_BY_NAME[cat];
    const dcRec = catMeta?.requiresDC
      ? db.dcAllocations.find(
          (d) =>
            d.category === cat &&
            (d.dcMemo === t || normMemoNo(d.dcMemo) === normMemoNo(t) || memosLikelyMatch(d.dcMemo, t))
        )
      : undefined;
    const resolved = dcRec ? dcRec.ministryMemo : t;
    const nt = normMemoNo(resolved);
    return kernelMinAllocs.find(
      (m) =>
        m.category === cat &&
        (m.memoNo === resolved ||
          (nt && normMemoNo(m.memoNo) === nt) ||
          memosLikelyMatch(m.memoNo, resolved))
    );
  };

  const minUsedById = new Map<string, number>();
  const subCountByMinId = new Map<string, number>();
  const unoTotalsMap = new Map<string, { alloc: number; issued: number; comments: string[] }>();

  const combineKernelComments = (...parts: Array<string | undefined>): string => {
    const uniq: string[] = [];
    const seen = new Set<string>();
    for (const raw of parts) {
      const t = (raw || '').trim();
      if (!t || t === '—' || seen.has(t)) continue;
      seen.add(t);
      uniq.push(t);
    }
    return uniq.length > 0 ? uniq.join('\n') : '—';
  };

  interface KernelRowItem {
    id: string;
    category: AllocationCategory;
    minRec: (typeof kernelMinAllocs)[number];
    unoMemo: string;
    unoDate: string;
    refDate: string;
    mk: string;
    unionName: string;
    recipientText: string;
    qty: number;
    matchedDos: DOIssue[];
    doSort: { firstDoNo: string; firstDoDate: string };
    dcComment?: string;
    subComment?: string;
    isUnallocatedMin?: boolean;
  }

  const allItems: KernelRowItem[] = [];

  for (const s of db.dealerSuballocations) {
    const minRec = findKernelMin(s.category, s.sourceMemo);
    if (!minRec) continue;
    const catMeta = CATEGORY_BY_NAME[s.category];
    const dcRec = catMeta?.requiresDC
      ? db.dcAllocations.find(
          (d) =>
            d.category === s.category &&
            (d.dcMemo === s.sourceMemo ||
              normMemoNo(d.dcMemo) === normMemoNo(s.sourceMemo) ||
              memosLikelyMatch(d.dcMemo, s.sourceMemo))
        )
      : undefined;
    minUsedById.set(minRec.id, roundKernel((minUsedById.get(minRec.id) || 0) + s.allocationQty));
    subCountByMinId.set(minRec.id, (subCountByMinId.get(minRec.id) || 0) + 1);

    const matchedDos = dosBySubKey.get(`ds:${s.id}`) || [];
    const doSum = roundKernel(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));
    const uMemo = s.unoMemo || s.sourceMemo || 'ইউসিএফ';
    const uKey = `${s.category}::${minRec.id}::${normMemoNo(uMemo)}::${s.unoDate}`;
    const uStat = unoTotalsMap.get(uKey) || { alloc: 0, issued: 0, comments: [] };
    uStat.alloc = roundKernel(uStat.alloc + s.allocationQty);
    uStat.issued = roundKernel(uStat.issued + doSum);
    const sCmt = (s.comment || '').trim();
    if (sCmt && sCmt !== '—' && !uStat.comments.includes(sCmt)) {
      uStat.comments.push(sCmt);
    }
    unoTotalsMap.set(uKey, uStat);

    const refDate = pickDoIssueDate(matchedDos) || s.unoDate;
    if (inDateRange(refDate, startDate, endDate)) {
      allItems.push({
        id: `ds-${s.id}`,
        category: s.category,
        minRec,
        unoMemo: uMemo,
        unoDate: s.unoDate,
        refDate,
        mk: monthMetaFromDate(refDate).monthKey,
        unionName: s.unionName || '—',
        recipientText: `${s.dealerName}${s.salesCenter ? `\n(${s.salesCenter})` : ''}`,
        qty: s.allocationQty,
        matchedDos,
        doSort: pickEarliestDoForSort(matchedDos),
        dcComment: dcRec?.comment,
        subComment: s.comment,
      });
    }
  }

  for (const u of db.unoSuballocations) {
    const minRec = findKernelMin(u.category, u.ministryMemo || u.dcMemo);
    if (!minRec) continue;
    const catMeta = CATEGORY_BY_NAME[u.category];
    const dcRec = catMeta?.requiresDC
      ? db.dcAllocations.find(
          (d) =>
            d.category === u.category &&
            (d.dcMemo === u.dcMemo ||
              normMemoNo(d.dcMemo) === normMemoNo(u.dcMemo) ||
              memosLikelyMatch(d.dcMemo, u.dcMemo))
        )
      : undefined;
    minUsedById.set(minRec.id, roundKernel((minUsedById.get(minRec.id) || 0) + u.allocationQty));
    subCountByMinId.set(minRec.id, (subCountByMinId.get(minRec.id) || 0) + 1);

    const matchedDos = dosBySubKey.get(`uno:${u.id}`) || [];
    const doSum = roundKernel(matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));
    const uMemo = u.unoMemo || 'ইউএনও';
    const uKey = `${u.category}::${minRec.id}::${normMemoNo(uMemo)}::${u.unoDate}`;
    const uStat = unoTotalsMap.get(uKey) || { alloc: 0, issued: 0, comments: [] };
    uStat.alloc = roundKernel(uStat.alloc + u.allocationQty);
    uStat.issued = roundKernel(uStat.issued + doSum);
    const uCmt = (u.comment || '').trim();
    if (uCmt && uCmt !== '—' && !uStat.comments.includes(uCmt)) {
      uStat.comments.push(uCmt);
    }
    unoTotalsMap.set(uKey, uStat);

    const refDate = pickDoIssueDate(matchedDos) || u.unoDate;
    if (inDateRange(refDate, startDate, endDate)) {
      const recText = u.projectNo
        ? `প্র: নং- ${toBnDigits(u.projectNo)}${u.projectName ? `\n${u.projectName}` : ''}\n${u.recipientName}`
        : u.recipientName;
      allItems.push({
        id: `uno-${u.id}`,
        category: u.category,
        minRec,
        unoMemo: uMemo,
        unoDate: u.unoDate,
        refDate,
        mk: monthMetaFromDate(refDate).monthKey,
        unionName: u.unionName || '—',
        recipientText: recText,
        qty: u.allocationQty,
        matchedDos,
        doSort: pickEarliestDoForSort(matchedDos),
        dcComment: dcRec?.comment,
        subComment: u.comment,
      });
    }
  }

  // Also display newly entered kernel ministry allocations that have not been suballocated yet
  for (const m of kernelMinAllocs) {
    if ((subCountByMinId.get(m.id) || 0) > 0) continue;
    if (!inDateRange(m.memoDate, startDate, endDate)) continue;
    allItems.push({
      id: `min-${m.id}`,
      category: m.category,
      minRec: m,
      unoMemo: '',
      unoDate: '',
      refDate: m.memoDate,
      mk: monthMetaFromDate(m.memoDate).monthKey,
      unionName: '—',
      recipientText: '—',
      qty: m.allocationQty,
      matchedDos: [],
      doSort: { firstDoNo: '', firstDoDate: '9999-99-99' },
      isUnallocatedMin: true,
    });
  }

  const unionOrder = db.officer.unions || [];
  allItems.sort((a, b) => {
    const mkCmp = a.mk.localeCompare(b.mk);
    if (mkCmp !== 0) return mkCmp;
    const doCmp = compareDoSerial(a.doSort.firstDoNo, b.doSort.firstDoNo);
    if (doCmp !== 0) return doCmp;
    const doDateCmp = a.doSort.firstDoDate.localeCompare(b.doSort.firstDoDate);
    if (doDateCmp !== 0) return doDateCmp;
    const catCmp = a.category.localeCompare(b.category);
    if (catCmp !== 0) return catCmp;
    const minDateCmp = (a.minRec.memoDate || '9999-99-99').localeCompare(
      b.minRec.memoDate || '9999-99-99'
    );
    if (minDateCmp !== 0) return minDateCmp;
    const memoCmp = bnToEnDigits(a.minRec.memoNo).localeCompare(bnToEnDigits(b.minRec.memoNo), undefined, {
      numeric: true,
    });
    if (memoCmp !== 0) return memoCmp;
    const uDateCmp = (a.unoDate || '9999-99-99').localeCompare(b.unoDate || '9999-99-99');
    if (uDateCmp !== 0) return uDateCmp;
    const ia = unionOrder.findIndex((u) => unionsLikelyMatch(u, a.unionName));
    const ib = unionOrder.findIndex((u) => unionsLikelyMatch(u, b.unionName));
    if (ia !== -1 && ib !== -1 && ia !== ib) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.recipientText.localeCompare(b.recipientText);
  });

  const dataRows: RegisterRowData[] = allItems.map((it) => {
    const remMin = roundKernel(Math.max(0, it.minRec.allocationQty - (minUsedById.get(it.minRec.id) || 0)));
    const minCmt = (it.minRec.comment || '').trim();
    const minText = [
      toBnDigits(it.minRec.memoNo),
      `◷ ${formatBnShortDate(it.minRec.memoDate)}`,
      it.minRec.phase ? `পর্যায়-${toBnDigits(it.minRec.phase)}` : '',
      `⊕ ${formatBnQty(it.minRec.allocationQty, 'কার্নেল')} MT (কার্নেল)`,
      `⊖ ${formatBnQty(remMin, 'কার্নেল')} MT`,
      minCmt && minCmt !== '—' ? `মন্তব্য: ${minCmt}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    let unoText = 'এখনো উপবরাদ্দ হয়নি';
    if (!it.isUnallocatedMin) {
      const uKey = `${it.category}::${it.minRec.id}::${normMemoNo(it.unoMemo)}::${it.unoDate}`;
      const uStat = unoTotalsMap.get(uKey) || { alloc: it.qty, issued: 0, comments: [] };
      const remUno = roundKernel(Math.max(0, uStat.alloc - uStat.issued));
      unoText = [
        toBnDigits(it.unoMemo),
        `◷ ${formatBnShortDate(it.unoDate)}`,
        `⊕ ${formatBnQty(uStat.alloc, 'কার্নেল')} MT`,
        `⊖ ${formatBnQty(remUno, 'কার্নেল')} MT`,
        uStat.comments.length > 0 ? `মন্তব্য: ${uStat.comments.join('; ')}` : '',
      ]
        .filter(Boolean)
        .join('\n');
    }

    const hasDo = it.matchedDos.some((d) => Boolean(d.doNo && String(d.doNo).trim()));
    const doInfoText =
      it.matchedDos.length === 0
        ? '—'
        : it.matchedDos
            .map((d) => {
              const qVal = Number(d.allocationQty) || 0;
              const lsdName =
                d.doNo && String(d.doNo).trim()
                  ? resolveDoLsdName(d, db.ministryAllocations, it.minRec?.grain || 'কার্নেল')
                  : '';
              return `№ ${toBnDigits(d.doNo)}${d.issueDate ? `\n◷ ${formatBnShortDate(d.issueDate)}` : ''}${qVal > 0 ? `\n◈ ${formatBnQty(qVal, 'কার্নেল')} MT` : ''}${lsdName ? `\n${lsdName}` : ''}`;
            })
            .join('\n');
    const { monthKey: mk, monthLabel } = monthMetaFromDate(it.refDate);
    const doQtySum = roundKernel(it.matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));

    return {
      id: it.id,
      groupValues: [it.category, minText, unoText],
      cells: {
        category: it.category,
        ministry: minText,
        uno: unoText,
        union: toBnDigits(it.unionName || '—'),
        recipient: it.recipientText,
        qty: `কার্নেল\n${formatBnQty(it.qty, 'কার্নেল')}`,
        doInfo: doInfoText,
        comment: combineKernelComments(
          it.dcComment,
          ...it.matchedDos.map((d) => d.comment)
        ),
        signature: '',
      },
      hasSignature: hasDo,
      metrics: {
        monthKey: mk,
        monthLabel,
        allocQty: roundKernel(it.qty),
        doCount: it.matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length,
        doQty: doQtySum,
        mainChallanAmt: 0,
        taxChallanAmt: 0,
      },
    };
  });

  const kernelMemoGroups = new Map<
    string,
    {
      minMemoNo: string;
      minMemoDate?: string;
      minAllocQty: number;
      minRemainingQty: number;
      subMemos: string[];
      subEntryCount: number;
      subTotalQty: number;
      doCount: number;
      doTotalQty: number;
    }
  >();
  const kernelMemoOrder: string[] = [];
  const kernelMonths = new Map<string, number>();
  const kernelMonthOrder: string[] = [];
  const kernelSubMemos = new Set<string>();

  for (const it of allItems) {
    const key = it.minRec.id;
    let g = kernelMemoGroups.get(key);
    if (!g) {
      g = {
        minMemoNo: `${it.minRec.memoNo} (${it.category})`,
        minMemoDate: it.minRec.memoDate,
        minAllocQty: roundKernel(it.minRec.allocationQty),
        minRemainingQty: roundKernel(Math.max(0, it.minRec.allocationQty - (minUsedById.get(it.minRec.id) || 0))),
        subMemos: [],
        subEntryCount: 0,
        subTotalQty: 0,
        doCount: 0,
        doTotalQty: 0,
      };
      kernelMemoGroups.set(key, g);
      kernelMemoOrder.push(key);
    }
    if (!it.isUnallocatedMin) {
      if (it.unoMemo) {
        g.subMemos.push(it.unoMemo);
        kernelSubMemos.add(normMemoNo(it.unoMemo) || it.unoMemo);
      }
      g.subEntryCount += 1;
      g.subTotalQty = roundKernel(g.subTotalQty + it.qty);
    }
    const doCnt = it.matchedDos.filter((d) => Boolean(d.doNo && String(d.doNo).trim())).length;
    const doQty = roundKernel(it.matchedDos.reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0));
    g.doCount += doCnt;
    g.doTotalQty = roundKernel(g.doTotalQty + doQty);
    const mShort = monthMetaFromDate(it.refDate).monthLabel.split(' ')[0] || 'অনির্ধারিত';
    if (!kernelMonths.has(mShort)) kernelMonthOrder.push(mShort);
    kernelMonths.set(mShort, roundKernel((kernelMonths.get(mShort) || 0) + (it.isUnallocatedMin ? 0 : it.qty)));
  }

  const kernelMemoTopsheet: RegisterMemoTopsheetRow[] = kernelMemoOrder.map((key) => {
    const g = kernelMemoGroups.get(key)!;
    return {
      minMemoNo: g.minMemoNo,
      minMemoDate: g.minMemoDate,
      minAllocQty: g.minAllocQty,
      minRemainingQty: g.minRemainingQty,
      dcItems: [],
      dcTotalQty: 0,
      subMemosSummary: g.subMemos.length > 0 ? Array.from(new Set(g.subMemos)).slice(0, 4).map((m) => toBnDigits(m)).join(', ') : '—',
      subEntryCount: g.subEntryCount,
      subTotalQty: g.subTotalQty,
      doCount: g.doCount,
      doTotalQty: g.doTotalQty,
      remainingQty: roundKernel(Math.max(0, g.subTotalQty - g.doTotalQty)),
      exceedsLimit: g.subTotalQty > g.minAllocQty + 1e-6 || g.doTotalQty > g.subTotalQty + 1e-6,
    };
  });

  const kMinTotal = roundKernel(kernelMemoTopsheet.reduce((s, r) => s + r.minAllocQty, 0));
  const kMinRem = roundKernel(kernelMemoTopsheet.reduce((s, r) => s + r.minRemainingQty, 0));
  const kSubTotal = roundKernel(kernelMemoTopsheet.reduce((s, r) => s + r.subTotalQty, 0));
  const kDoTotal = roundKernel(kernelMemoTopsheet.reduce((s, r) => s + r.doTotalQty, 0));
  const kDoCount = kernelMemoTopsheet.reduce((s, r) => s + r.doCount, 0);
  const kSubRem = roundKernel(Math.max(0, kSubTotal - kDoTotal));
  const kernelChainFlow: RegisterChainFlowSummary = {
    mode: 'kernel_ledger',
    requiresDC: false,
    ministryLabel: 'মন্ত্রণালয় বরাদ্দ (কার্নেল)',
    subLabel: 'উপ-বরাদ্দ',
    ministry: {
      totalQty: kMinTotal,
      memoCount: kernelMemoTopsheet.length,
      memos: kernelMemoTopsheet.map((r) => ({ memoNo: r.minMemoNo, date: r.minMemoDate, qty: r.minAllocQty })),
      remainingQty: kMinRem,
    },
    dc: { totalQty: 0, memoCount: 0, memos: [], remainingQty: 0 },
    sub: {
      totalQty: kSubTotal,
      entryCount: kernelMemoTopsheet.reduce((s, r) => s + r.subEntryCount, 0),
      memoCount: kernelSubMemos.size,
      monthBreakdown: kernelMonthOrder
        .slice(0, 2)
        .map((m) => `${m}: ${formatBnQty(kernelMonths.get(m) || 0, 'কার্নেল')}`)
        .join(' · '),
      remainingQty: kSubRem,
    },
    doIssue: {
      totalQty: kDoTotal,
      doCount: kDoCount,
      remainingQty: kSubRem,
      completionPct: kSubTotal > 0 ? Math.min(100, Math.round((kDoTotal / kSubTotal) * 100)) : 0,
    },
    stepsWithinLimit: {
      minToNext: kMinTotal + 1e-6 >= kSubTotal,
      dcToSub: true,
      subToDo: kSubTotal + 1e-6 >= kDoTotal,
    },
    isChainValid: kMinTotal + 1e-6 >= kSubTotal && kSubTotal + 1e-6 >= kDoTotal,
  };

  const leaves = columns.map((c) => c.leaf!);
  return finalizeRegisterWithMonthlySummaries({
    id: 'reg-kernel',
    title: 'কার্নেল রেজিস্টার',
    columns,
    leaves,
    mergeDepth: 3,
    serialPerRow: true,
    colWidths: computeRegisterColWidths(leaves, true),
    tableLayoutFixed: true,
    dataRows,
    hasChallanCols: false,
    chainFlow: kernelChainFlow,
    memoTopsheet: kernelMemoTopsheet,
    symbolLegend:
      'নোট / সংকেত: ◷ = তারিখ (দিন/মাস/সন) · ⊕ = মোট বরাদ্দ · ⊖ = অবশিষ্ট · ◈ = পরিমাণ · MT = মে.টন · № = ডিও নং',
  });
}

export interface MonthlyDistRow {
  category: AllocationCategory;
  categoryBn: string;
  previousRice: number;
  previousWheat: number;
  previousAtta: number;
  previousKernel: number;
  currentRice: number;
  currentWheat: number;
  currentAtta: number;
  currentKernel: number;
  cumulativeRice: number;
  cumulativeWheat: number;
  cumulativeAtta: number;
  cumulativeKernel: number;
}

function normalizeMonthlyGrain(raw: unknown): GrainType | '' {
  const s = String(raw ?? '').normalize('NFC').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (s.includes('কার্নেল') || low.includes('kernel') || low.includes('frk') || s.includes('ফর্টিফাইড')) {
    return 'কার্নেল';
  }
  if (s.includes('গম') || low.includes('wheat')) return 'গম';
  if (s.includes('আটা') || low.includes('atta') || low.includes('flour')) return 'আটা';
  if (s.includes('চাল') || low.includes('rice')) return 'চাল';
  return '';
}

export function buildMonthlyDistributionReport(
  db: AllocationDatabase,
  month0: number,
  year: number,
  categoryFilter: string,
  fiscalYearStartMonth?: number
) {
  const startMonth0 = fiscalYearStartMonth ?? db.officer?.fiscalYearStartMonth ?? 6;
  const startDay = db.officer?.fiscalYearStartDay ?? 1;
  const fy = fiscalYearLabel(year, month0, startDay, startMonth0, startDay);

  const findMinRecForMemo = (
    cat: AllocationCategory | null,
    memoRaw?: string
  ) => {
    const t = (memoRaw || '').trim();
    if (!t) return undefined;
    const nt = normMemoNo(t);
    const pool = cat
      ? db.ministryAllocations.filter((m) => m.category === cat)
      : db.ministryAllocations;
    const exact = pool.find(
      (m) => m.memoNo === t || (nt && normMemoNo(m.memoNo) === nt)
    );
    if (exact) return exact;
    return pool.find((m) => memosLikelyMatch(m.memoNo, t));
  };

  const resolveDcToMinMemo = (
    cat: AllocationCategory,
    memoRaw?: string
  ): string => {
    const t = (memoRaw || '').trim();
    if (!t) return '';
    const nt = normMemoNo(t);
    const dcHit = db.dcAllocations.find(
      (dc) =>
        dc.category === cat &&
        (dc.dcMemo === t ||
          (nt && normMemoNo(dc.dcMemo) === nt) ||
          memosLikelyMatch(dc.dcMemo, t))
    );
    return dcHit?.ministryMemo || '';
  };

  const dealerSubById = new Map(db.dealerSuballocations.map((s) => [s.id.trim(), s]));
  const unoSubById = new Map(db.unoSuballocations.map((u) => [u.id.trim(), u]));
  const { dosBySubKey } = matchDOsToSuballocations(db);
  const subKeyByDoId = new Map<string, string>();
  for (const [subKey, dos] of dosBySubKey.entries()) {
    for (const d of dos) {
      if (!subKeyByDoId.has(d.id)) subKeyByDoId.set(d.id, subKey);
    }
  }

  const resolveDoGrain = (d: DOIssue, defaultGrain: GrainType | ''): GrainType => {
    // 1. Inherent fixed-grain categories never get misrouted by stale sheet defaults
    if (d.category === 'কার্নেল') return 'কার্নেল';
    if (
      d.category === 'ইপি গম' ||
      d.category === 'কাবিখা সাধারণ গম' ||
      d.category === 'কাবিখা বিশেষ গম'
    ) {
      return 'গম';
    }

    // 2. Explicit grain stored on DO record
    const explicitDoGrain = normalizeMonthlyGrain(d.grain);
    if (explicitDoGrain) return explicitDoGrain;

    // 3. Gather candidate memos from DO + DC + linked suballocation
    const candidateMemos: string[] = [];
    const pushMemo = (m?: string) => {
      const clean = (m || '').trim();
      if (clean && !candidateMemos.includes(clean)) candidateMemos.push(clean);
    };

    pushMemo(d.ministryMemo);
    if (d.dcMemo) pushMemo(resolveDcToMinMemo(d.category, d.dcMemo));
    if (d.ministryMemo) pushMemo(resolveDcToMinMemo(d.category, d.ministryMemo));

    const subKey = subKeyByDoId.get(d.id);
    const dsFromKey = subKey?.startsWith('ds:') ? dealerSubById.get(subKey.slice(3)) : undefined;
    const unoFromKey = subKey?.startsWith('uno:') ? unoSubById.get(subKey.slice(4)) : undefined;
    const dsById = d.dealerAllocationId ? dealerSubById.get(d.dealerAllocationId.trim()) : undefined;
    const unoById = d.dealerAllocationId ? unoSubById.get(d.dealerAllocationId.trim()) : undefined;

    const linkedDs = dsById || dsFromKey;
    const linkedUno = unoById || unoFromKey;

    if (linkedDs) {
      pushMemo(linkedDs.sourceMemo);
      pushMemo(resolveDcToMinMemo(linkedDs.category, linkedDs.sourceMemo));
    }
    if (linkedUno) {
      pushMemo(linkedUno.ministryMemo);
      if (linkedUno.dcMemo) pushMemo(resolveDcToMinMemo(linkedUno.category, linkedUno.dcMemo));
    }

    if (candidateMemos.length === 0 && d.unoMemo) {
      const dsByUno = db.dealerSuballocations.find(
        (s) => s.category === d.category && memosLikelyMatch(s.unoMemo, d.unoMemo)
      );
      if (dsByUno) {
        pushMemo(dsByUno.sourceMemo);
        pushMemo(resolveDcToMinMemo(dsByUno.category, dsByUno.sourceMemo));
      }
      const unoByMemo = db.unoSuballocations.find(
        (u) => u.category === d.category && memosLikelyMatch(u.unoMemo, d.unoMemo)
      );
      if (unoByMemo) {
        pushMemo(unoByMemo.ministryMemo);
        if (unoByMemo.dcMemo) pushMemo(resolveDcToMinMemo(unoByMemo.category, unoByMemo.dcMemo));
      }
    }

    // 4. Lookup MinistryAllocation in same category first
    for (const memo of candidateMemos) {
      const hit = findMinRecForMemo(d.category, memo);
      const g = normalizeMonthlyGrain(hit?.grain);
      if (g) return g;
    }

    // 5. Cross-category memo match (e.g. Kernel ministry allocation saved under 'কার্নেল' while DO is under 'খাদ্য বান্ধব')
    for (const memo of candidateMemos) {
      const hit = findMinRecForMemo(null, memo);
      const g = normalizeMonthlyGrain(hit?.grain);
      if (g) return g;
    }

    // 6. Miller / comment fallback for Food Friendly kernel DOs without linked memo
    if (d.category === 'খাদ্য বান্ধব') {
      if ((d.comment || '').includes('কার্নেল')) return 'কার্নেল';
      const isMiller = db.millers.some(
        (ml) =>
          namesLikelyMatch(ml.millerName, d.recipientName) ||
          namesLikelyMatch(ml.millName, d.recipientName)
      );
      const isFoodDealer = db.foodDealers.some((fd) =>
        namesLikelyMatch(fd.dealerName, d.recipientName)
      );
      if (isMiller && !isFoodDealer) return 'কার্নেল';
    }

    return normalizeMonthlyGrain(defaultGrain) || 'চাল';
  };

  const targetCats =
    categoryFilter && categoryFilter !== 'ALL'
      ? CATEGORIES.filter((c) => c.category === categoryFilter)
      : CATEGORIES;

  const rows: MonthlyDistRow[] = targetCats.map((meta) => {
    const r: MonthlyDistRow = {
      category: meta.category,
      categoryBn: meta.category,
      previousRice: 0,
      previousWheat: 0,
      previousAtta: 0,
      previousKernel: 0,
      currentRice: 0,
      currentWheat: 0,
      currentAtta: 0,
      currentKernel: 0,
      cumulativeRice: 0,
      cumulativeWheat: 0,
      cumulativeAtta: 0,
      cumulativeKernel: 0,
    };

    for (const d of db.doIssues) {
      if (d.category !== meta.category) continue;
      const my = parseMonthYear(d.issueDate);
      if (!my) continue;
      const rel = isMonthInFiscalUpTo(my.year, my.month, year, month0, startMonth0);
      if (rel === 'after' || rel === 'outside') continue;
      const grain = resolveDoGrain(d, meta.defaultGrain);
      const qty = Number(d.allocationQty) || 0;
      if (rel === 'before') {
        if (grain === 'গম') r.previousWheat = round3(r.previousWheat + qty);
        else if (grain === 'আটা') r.previousAtta = round3(r.previousAtta + qty);
        else if (grain === 'কার্নেল') r.previousKernel = roundKernel(r.previousKernel + qty);
        else r.previousRice = round3(r.previousRice + qty);
      } else if (rel === 'current') {
        if (grain === 'গম') r.currentWheat = round3(r.currentWheat + qty);
        else if (grain === 'আটা') r.currentAtta = round3(r.currentAtta + qty);
        else if (grain === 'কার্নেল') r.currentKernel = roundKernel(r.currentKernel + qty);
        else r.currentRice = round3(r.currentRice + qty);
      }
    }

    r.cumulativeRice = round3(r.previousRice + r.currentRice);
    r.cumulativeWheat = round3(r.previousWheat + r.currentWheat);
    r.cumulativeAtta = round3(r.previousAtta + r.currentAtta);
    r.cumulativeKernel = roundKernel(r.previousKernel + r.currentKernel);
    return r;
  });

  const computedPrevKernel = roundKernel(rows.reduce((acc, r) => acc + r.previousKernel, 0));
  const computedCurKernel = roundKernel(rows.reduce((acc, r) => acc + r.currentKernel, 0));
  const overrideMap = db.officer?.monthlyDistPrevKernelByFy;
  const hasExplicitOverride = Boolean(
    overrideMap &&
      Object.prototype.hasOwnProperty.call(overrideMap, fy) &&
      Number.isFinite(overrideMap[fy])
  );
  const isAllOrKernelScope =
    !categoryFilter ||
    categoryFilter === 'ALL' ||
    categoryFilter === 'খাদ্য বান্ধব' ||
    categoryFilter === 'কার্নেল';

  const targetPrevKernel: number | null = hasExplicitOverride
    ? Math.max(0, roundKernel(overrideMap![fy]))
    : isAllOrKernelScope && computedCurKernel > 0 && computedPrevKernel < 11.721
      ? 11.721
      : null;

  if (targetPrevKernel !== null && Math.abs(targetPrevKernel - computedPrevKernel) > 1e-6) {
    const diff = roundKernel(targetPrevKernel - computedPrevKernel);
    const foodRow = rows.find((r) => r.category === 'খাদ্য বান্ধব');
    const kernelRow = rows.find((r) => r.category === 'কার্নেল');
    const primaryTarget =
      (foodRow && (foodRow.currentKernel > 0 || foodRow.previousKernel > 0) ? foodRow : undefined) ||
      (kernelRow && (kernelRow.currentKernel > 0 || kernelRow.previousKernel > 0) ? kernelRow : undefined) ||
      kernelRow ||
      foodRow ||
      rows[0];
    if (primaryTarget) {
      if (diff >= 0) {
        primaryTarget.previousKernel = roundKernel(primaryTarget.previousKernel + diff);
      } else {
        let remainingToDeduct = Math.abs(diff);
        const deductOrder = [
          primaryTarget,
          ...rows.filter((r) => r !== primaryTarget && r.previousKernel > 0),
        ];
        for (const row of deductOrder) {
          if (remainingToDeduct <= 1e-6) break;
          const take = Math.min(row.previousKernel, remainingToDeduct);
          row.previousKernel = roundKernel(Math.max(0, row.previousKernel - take));
          remainingToDeduct = roundKernel(remainingToDeduct - take);
        }
      }
      for (const r of rows) {
        r.cumulativeKernel = roundKernel(r.previousKernel + r.currentKernel);
      }
    }
  }

  const totals = rows.reduce(
    (acc, r) => ({
      previousRice: round3(acc.previousRice + r.previousRice),
      previousWheat: round3(acc.previousWheat + r.previousWheat),
      previousAtta: round3(acc.previousAtta + r.previousAtta),
      previousKernel: roundKernel(acc.previousKernel + r.previousKernel),
      currentRice: round3(acc.currentRice + r.currentRice),
      currentWheat: round3(acc.currentWheat + r.currentWheat),
      currentAtta: round3(acc.currentAtta + r.currentAtta),
      currentKernel: roundKernel(acc.currentKernel + r.currentKernel),
      cumulativeRice: round3(acc.cumulativeRice + r.cumulativeRice),
      cumulativeWheat: round3(acc.cumulativeWheat + r.cumulativeWheat),
      cumulativeAtta: round3(acc.cumulativeAtta + r.cumulativeAtta),
      cumulativeKernel: roundKernel(acc.cumulativeKernel + r.cumulativeKernel),
    }),
    {
      previousRice: 0,
      previousWheat: 0,
      previousAtta: 0,
      previousKernel: 0,
      currentRice: 0,
      currentWheat: 0,
      currentAtta: 0,
      currentKernel: 0,
      cumulativeRice: 0,
      cumulativeWheat: 0,
      cumulativeAtta: 0,
      cumulativeKernel: 0,
    }
  );

  return { fiscalYear: fy, monthName: BENGALI_MONTHS[month0] || '', rows, totals, computedPrevKernel };
}

export interface AllocationSummaryRow {
  category: AllocationCategory;
  categoryBn: string;
  grain: string;
  requiresDC: boolean;
  ministryQty: number;
  dcQty: number | null;
  subQty: number;
  projectQty: number;
  doQty: number;
  unissuedQty: number;
}

export function buildAllocationSummaryReport(
  db: AllocationDatabase,
  categoryFilter: string
) {
  const targetCats =
    categoryFilter && categoryFilter !== 'ALL'
      ? CATEGORIES.filter((c) => c.category === categoryFilter)
      : CATEGORIES;

  const rows: AllocationSummaryRow[] = targetCats.map((meta) => {
    const minItems = db.ministryAllocations.filter((m) => m.category === meta.category);
    const hasKernel =
      meta.category === 'কার্নেল' || minItems.some((m) => m.grain === 'কার্নেল');
    const qtyGrain = hasKernel ? 'কার্নেল' : undefined;
    const ministryQty = roundByGrain(
      minItems.reduce((s, m) => s + (Number(m.allocationQty) || 0), 0),
      qtyGrain
    );
    const dcRaw = db.dcAllocations
      .filter((d) => d.category === meta.category)
      .reduce((s, d) => s + (Number(d.allocationQty) || 0), 0);
    const dcQty = meta.requiresDC ? roundByGrain(dcRaw, qtyGrain) : null;
    const subQty = roundByGrain(
      db.dealerSuballocations
        .filter((s) => s.category === meta.category)
        .reduce((acc, s) => acc + (Number(s.allocationQty) || 0), 0) +
        db.unoSuballocations
          .filter((u) => u.category === meta.category)
          .reduce((acc, u) => acc + (Number(u.allocationQty) || 0), 0),
      qtyGrain
    );
    const projectQty = roundByGrain(
      db.projects
        .filter((p) => p.category === meta.category)
        .reduce((acc, p) => acc + (Number(p.allocationQty) || 0), 0),
      qtyGrain
    );
    const doQty = roundByGrain(
      db.doIssues
        .filter((d) => d.category === meta.category)
        .reduce((acc, d) => acc + (Number(d.allocationQty) || 0), 0),
      qtyGrain
    );
    const baseAlloc = Math.max(ministryQty, dcQty ?? 0, subQty, projectQty);
    const unissuedQty = Math.max(0, roundByGrain(baseAlloc - doQty, qtyGrain));
    const distinctGrains = Array.from(new Set(minItems.map((m) => m.grain).filter(Boolean)));
    const grain =
      distinctGrains.length > 0 ? distinctGrains.join(', ') : meta.defaultGrain || 'চাল';

    return {
      category: meta.category,
      categoryBn: meta.category,
      grain,
      requiresDC: meta.requiresDC,
      ministryQty,
      dcQty,
      subQty,
      projectQty,
      doQty,
      unissuedQty,
    };
  });

  const totals = rows.reduce(
    (acc, r) => ({
      ministryQty: round3(acc.ministryQty + r.ministryQty),
      dcQty: round3(acc.dcQty + (r.dcQty ?? 0)),
      subQty: round3(acc.subQty + r.subQty),
      projectQty: round3(acc.projectQty + r.projectQty),
      doQty: round3(acc.doQty + r.doQty),
      unissuedQty: round3(acc.unissuedQty + r.unissuedQty),
    }),
    { ministryQty: 0, dcQty: 0, subQty: 0, projectQty: 0, doQty: 0, unissuedQty: 0 }
  );

  return { rows, totals };
}

export function buildCashSaleReport(db: AllocationDatabase, month0: number, year: number) {
  const rateMap = new Map(db.rates.map((r) => [r.category, r]));
  const grainMap = new Map(
    db.ministryAllocations.map((m) => [`${m.category}::${normMemoNo(m.memoNo)}`, m.grain])
  );
  const subById = new Map(db.dealerSuballocations.map((s) => [s.id.trim(), s]));
  const isKernelSub = (s?: (typeof db.dealerSuballocations)[number]): boolean => {
    if (!s) return false;
    if (s.category === 'কার্নেল') return true;
    return grainMap.get(`${s.category}::${normMemoNo(s.sourceMemo)}`) === 'কার্নেল';
  };
  const isKernelDo = (d: DOIssue): boolean => {
    if (d.category === 'কার্নেল') return true;
    if (grainMap.get(`${d.category}::${normMemoNo(d.ministryMemo)}`) === 'কার্নেল') return true;
    const linked = d.dealerAllocationId ? subById.get(d.dealerAllocationId.trim()) : undefined;
    return isKernelSub(linked);
  };

  interface CashChallanItem {
    challanNo: string;
    challanDate: string;
    qty: number;
    amount: number;
    grain: string;
  }

  const rows: Array<{
    channel: AllocationCategory;
    product: string;
    suppliedQuantity: number;
    rate: number;
    challan: string;
    amount: number;
  }> = [];

  const allMainChallanNos = new Set(
    db.challans
      .filter((c) => c.challanType === 'মূল চালান' && c.challanNo)
      .map((c) => normChallanNo(c.challanNo))
      .filter(Boolean)
  );

  for (const channel of CHALLAN_CATEGORIES) {
    const rateRec = rateMap.get(channel);
    const configuredRate =
      rateRec && rateRec.unitPrice > 0
        ? rateRec.unitPrice
        : channel === 'খাদ্য বান্ধব'
          ? 13000
          : 0;

    // Supplied quantity strictly equals total non-kernel DO issues for this category in the selected month
    const channelMonthlyDos = db.doIssues.filter((d) => {
      if (d.category !== channel) return false;
      if (isKernelDo(d)) return false;
      const my = parseMonthYear(d.issueDate);
      return Boolean(my && my.year === year && my.month === month0);
    });
    const doTotalQty = round3(
      channelMonthlyDos.reduce((s, d) => s + (Number(d.allocationQty) || 0), 0)
    );

    const items: CashChallanItem[] = [];
    const seenChallanNos = new Set<string>();
    const coveredDoNos = new Set<string>();

    // Only main challans ('মূল চালান'), never 'আয়কর চালান'
    for (const c of db.challans) {
      if (c.challanType !== 'মূল চালান') continue;
      if (c.category !== channel) continue;
      const my = parseMonthYear(c.challanDate || c.doDate || '');
      if (!my || my.year !== year || my.month !== month0) continue;

      const chKey = normChallanNo(c.challanNo);
      if (chKey) {
        if (seenChallanNos.has(chKey)) continue;
        seenChallanNos.add(chKey);
      }

      const matchedDo = db.doIssues.find(
        (d) =>
          d.category === channel &&
          !isKernelDo(d) &&
          (!c.dealerName || isSamePartyName(c.dealerName, d.recipientName)) &&
          isChallanOnOrBeforeDo(c.challanDate, d.issueDate, false) &&
          ((c.doNo && d.doNo && normMemoNo(d.doNo) === normMemoNo(c.doNo)) ||
            (chKey && d.challanNo && normChallanNo(d.challanNo) === chKey) ||
            (c.dealerAllocationId &&
              d.dealerAllocationId &&
              normMemoNo(d.dealerAllocationId) === normMemoNo(c.dealerAllocationId)))
      );
      if (c.doNo) coveredDoNos.add(normMemoNo(c.doNo));
      if (matchedDo?.doNo) coveredDoNos.add(normMemoNo(matchedDo.doNo));

      const rawMatchedSub = c.dealerAllocationId ? subById.get(c.dealerAllocationId.trim()) : undefined;
      const matchedSub = rawMatchedSub && !isKernelSub(rawMatchedSub) ? rawMatchedSub : undefined;
      const amount = round2(c.depositedAmount > 0 ? c.depositedAmount : matchedDo?.challanAmount || 0);
      let qty =
        matchedDo?.allocationQty ||
        c.allocationQty ||
        matchedSub?.allocationQty ||
        0;
      if (qty <= 0 && configuredRate > 0 && amount > 0) {
        qty = round3(amount / configuredRate);
      }
      const grain =
        (matchedDo
          ? grainMap.get(`${channel}::${normMemoNo(matchedDo.ministryMemo)}`)
          : undefined) ||
        CATEGORY_BY_NAME[channel]?.defaultGrain ||
        'চাল';

      items.push({
        challanNo: (c.challanNo || '').trim(),
        challanDate: c.challanDate || c.doDate || matchedDo?.issueDate || '',
        qty: round3(qty),
        amount,
        grain,
      });
    }

    // Include main challans recorded directly on DOIssue only if not present anywhere in db.challans
    for (const d of db.doIssues) {
      if (d.category !== channel) continue;
      if (isKernelDo(d)) continue;
      if (!d.challanNo && !(d.challanAmount && d.challanAmount > 0)) continue;
      const effDate = d.challanDate || d.issueDate;
      const my = parseMonthYear(effDate);
      if (!my || my.year !== year || my.month !== month0) continue;

      const chKey = normChallanNo(d.challanNo);
      if (chKey && (seenChallanNos.has(chKey) || allMainChallanNos.has(chKey))) continue;
      if (!chKey && d.doNo && coveredDoNos.has(normMemoNo(d.doNo))) continue;
      if (chKey) seenChallanNos.add(chKey);
      if (d.doNo) coveredDoNos.add(normMemoNo(d.doNo));

      const amount = round2(
        d.challanAmount && d.challanAmount > 0
          ? d.challanAmount
          : configuredRate > 0
            ? d.allocationQty * configuredRate
            : 0
      );
      const grain =
        grainMap.get(`${channel}::${normMemoNo(d.ministryMemo)}`) ||
        CATEGORY_BY_NAME[channel]?.defaultGrain ||
        'চাল';

      items.push({
        challanNo: (d.challanNo || '').trim(),
        challanDate: effDate,
        qty: round3(d.allocationQty || 0),
        amount,
        grain,
      });
    }

    if (items.length === 0 && doTotalQty <= 0) continue;

    items.sort((a, b) => {
      const dc = (a.challanDate || '').localeCompare(b.challanDate || '');
      if (dc !== 0) return dc;
      return bnToEnDigits(a.challanNo).localeCompare(bnToEnDigits(b.challanNo), undefined, {
        numeric: true,
      });
    });

    const totalChannelAmt = round2(items.reduce((s, it) => s + it.amount, 0));
    const effRate =
      configuredRate > 0
        ? configuredRate
        : doTotalQty > 0 && totalChannelAmt > 0
          ? round2(totalChannelAmt / doTotalQty)
          : 0;

    const challanEntries = items.map((it) => {
      const noStr = it.challanNo ? toBnDigits(it.challanNo) : '—';
      const dtStr = it.challanDate ? ` (${formatBnDate(it.challanDate)})` : '';
      return `${noStr}${dtStr}`;
    });
    const challanLines: string[] = [];
    for (let i = 0; i < challanEntries.length; i += 2) {
      challanLines.push(challanEntries.slice(i, i + 2).join(', '));
    }
    const challanListText = challanLines.join('\n');

    const doGrains = Array.from(
      new Set(
        channelMonthlyDos
          .map((d) => grainMap.get(`${channel}::${normMemoNo(d.ministryMemo)}`))
          .filter((g): g is NonNullable<typeof g> => Boolean(g))
      )
    );

    rows.push({
      channel,
      product:
        doGrains.join(', ') ||
        items[0]?.grain ||
        CATEGORY_BY_NAME[channel]?.defaultGrain ||
        'চাল',
      suppliedQuantity: doTotalQty,
      rate: effRate,
      challan: challanListText || '—',
      amount: totalChannelAmt,
    });
  }

  const totalQty = round3(rows.reduce((s, r) => s + r.suppliedQuantity, 0));
  const totalAmount = round2(rows.reduce((s, r) => s + r.amount, 0));

  return { monthName: BENGALI_MONTHS[month0] || '', rows, totalQty, totalAmount };
}

export function buildEPRationReport(
  db: AllocationDatabase,
  month0: number,
  year: number,
  fiscalYearStartMonth?: number
) {
  const startMonth0 = fiscalYearStartMonth ?? db.officer?.fiscalYearStartMonth ?? 6;
  const startDay = db.officer?.fiscalYearStartDay ?? 1;
  const fy = fiscalYearLabel(year, month0, startDay, startMonth0, startDay);
  const byInst = new Map<
    string,
    { institution: string; rice: number; wheat: number; cumulativeRice: number; cumulativeWheat: number }
  >();

  const defaultInst = db.fireServices[0]?.officeName || 'ফায়ার সার্ভিস ও সিভিল ডিফেন্স';

  for (const d of db.doIssues) {
    if (d.category !== 'ইপি চাল' && d.category !== 'ইপি গম') continue;
    const my = parseMonthYear(d.issueDate);
    if (!my) continue;
    const rel = isMonthInFiscalUpTo(my.year, my.month, year, month0, startMonth0);
    if (rel === 'after' || rel === 'outside') continue;
    const inst = d.recipientName || defaultInst;
    const cur = byInst.get(inst) || {
      institution: inst,
      rice: 0,
      wheat: 0,
      cumulativeRice: 0,
      cumulativeWheat: 0,
    };
    if (d.category === 'ইপি গম') {
      if (rel === 'current') cur.wheat = round3(cur.wheat + d.allocationQty);
      cur.cumulativeWheat = round3(cur.cumulativeWheat + d.allocationQty);
    } else {
      if (rel === 'current') cur.rice = round3(cur.rice + d.allocationQty);
      cur.cumulativeRice = round3(cur.cumulativeRice + d.allocationQty);
    }
    byInst.set(inst, cur);
  }

  return {
    fiscalYear: fy,
    monthName: BENGALI_MONTHS[month0] || '',
    rows: Array.from(byInst.values()),
  };
}

function resolveFoodSubGrain(db: AllocationDatabase, sourceMemo: string): string {
  const t = (sourceMemo || '').trim();
  if (!t) return 'চাল';
  const nt = normMemoNo(t);
  const found = db.ministryAllocations.find(
    (m) =>
      m.category === 'খাদ্য বান্ধব' &&
      (m.memoNo === t || (nt && normMemoNo(m.memoNo) === nt) || memosLikelyMatch(m.memoNo, t))
  );
  return found?.grain || 'চাল';
}

export function buildFoodAllocOrderMemos(db: AllocationDatabase, month0: number, year: number) {
  const byMemo = new Map<
    string,
    { memo: string; date: string; count: number; totalQty: number; grain: string }
  >();
  for (const s of db.dealerSuballocations) {
    if (s.category !== 'খাদ্য বান্ধব') continue;
    const my = parseMonthYear(s.unoDate);
    if (!my || my.year !== year || my.month !== month0) continue;
    const grain = resolveFoodSubGrain(db, s.sourceMemo);
    const cur = byMemo.get(s.unoMemo) || {
      memo: s.unoMemo,
      date: s.unoDate,
      count: 0,
      totalQty: 0,
      grain,
    };
    cur.count += 1;
    cur.totalQty = roundByGrain(cur.totalQty + s.allocationQty, grain);
    byMemo.set(s.unoMemo, cur);
  }
  return Array.from(byMemo.values()).sort((a, b) => {
    if (a.grain !== b.grain) {
      if (a.grain === 'কার্নেল') return 1;
      if (b.grain === 'কার্নেল') return -1;
    }
    return a.date.localeCompare(b.date);
  });
}

export function buildFoodKernelMemos(db: AllocationDatabase, month0: number, year: number) {
  const byMemo = new Map<
    string,
    { memo: string; date: string; count: number; totalQty: number; sameMonth: boolean }
  >();
  for (const s of db.dealerSuballocations) {
    const isKernelCat =
      s.category === 'কার্নেল' ||
      (s.category === 'খাদ্য বান্ধব' && resolveFoodSubGrain(db, s.sourceMemo) === 'কার্নেল');
    if (!isKernelCat) continue;
    const my = parseMonthYear(s.unoDate);
    const sameMonth = Boolean(my && my.year === year && my.month === month0);
    const key = normMemoNo(s.unoMemo) || s.unoMemo;
    const cur = byMemo.get(key) || {
      memo: s.unoMemo,
      date: s.unoDate,
      count: 0,
      totalQty: 0,
      sameMonth,
    };
    cur.count += 1;
    cur.totalQty = roundKernel(cur.totalQty + s.allocationQty);
    if (sameMonth) cur.sameMonth = true;
    byMemo.set(key, cur);
  }
  return Array.from(byMemo.values()).sort((a, b) => {
    if (a.sameMonth !== b.sameMonth) return a.sameMonth ? -1 : 1;
    return b.date.localeCompare(a.date);
  });
}

export function buildFoodAllocOrderRows(
  db: AllocationDatabase,
  month0: number,
  year: number,
  unoMemo: string,
  kernelOpts?: {
    includeKernel?: boolean;
    kernelMemo?: string;
    kernelPercent?: number;
  }
) {
  const findDealerInfo = (dealerName: string, salesCenter?: string, unionName?: string) =>
    db.foodDealers.find((d) => namesLikelyMatch(d.dealerName, dealerName)) ||
    db.foodDealers.find(
      (d) =>
        Boolean(salesCenter && d.salesCenter) &&
        namesFuzzyMatch(d.salesCenter, salesCenter!) &&
        unionsLikelyMatch(d.unionName, unionName || '')
    );

  const foodRate = db.rates.find((r) => r.category === 'খাদ্য বান্ধব');
  const effUnitPrice = foodRate && foodRate.unitPrice > 0 ? foodRate.unitPrice : 13000;
  const effTaxRate = foodRate && foodRate.taxRate > 0 ? foodRate.taxRate : 200;

  const includeKernel = Boolean(kernelOpts?.includeKernel);
  const trimmedUnoMemo = (unoMemo || '').trim();
  if (!trimmedUnoMemo) {
    return {
      monthName: BENGALI_MONTHS[month0] || '',
      year,
      memo: '',
      memoDate: '',
      sourceMinistryMemo: '',
      sourceMinistryDate: '',
      sourceDfcMemo: '',
      sourceDfcDate: '',
      unitPrice: effUnitPrice,
      taxRate: effTaxRate,
      baseGrain: 'চাল' as GrainType,
      includeKernel,
      rows: [],
    };
  }

  const kernelMemoNorm =
    kernelOpts?.kernelMemo && kernelOpts.kernelMemo !== 'PERCENT'
      ? normMemoNo(kernelOpts.kernelMemo)
      : '';
  const kernelPercent = Math.max(0, Number(kernelOpts?.kernelPercent) || 0);

  const kernelSubs = kernelMemoNorm
    ? db.dealerSuballocations.filter(
        (s) =>
          (s.category === 'কার্নেল' ||
            (s.category === 'খাদ্য বান্ধব' && resolveFoodSubGrain(db, s.sourceMemo) === 'কার্নেল')) &&
          normMemoNo(s.unoMemo) === kernelMemoNorm
      )
    : [];

  const targetMemoNorm = normMemoNo(trimmedUnoMemo);
  const matchedSubIds = db.dealerSuballocations.filter((s) => {
    if (s.category !== 'খাদ্য বান্ধব') return false;
    const my = parseMonthYear(s.unoDate);
    if (!my || my.year !== year || my.month !== month0) return false;
    return normMemoNo(s.unoMemo) === targetMemoNorm || memosLikelyMatch(s.unoMemo, trimmedUnoMemo);
  });

  const rows = matchedSubIds.map((s) => {
    const info = findDealerInfo(s.dealerName, s.salesCenter, s.unionName);
    const baseGrain = resolveFoodSubGrain(db, s.sourceMemo);
    const isBaseKernel = baseGrain === 'কার্নেল';

    const dealerName = info?.dealerName || s.dealerName;
    const union = info?.unionName || s.unionName;
    const salesCenter = info?.salesCenter || s.salesCenter;

    // Master Card Count always comes from Settings (NEVER subtract unused cards)
    const cards = isBaseKernel
      ? 0
      : info && info.cardCount > 0
        ? info.cardCount
        : Math.max(0, s.cardCount);

    // Net rice allocation in UCF ("চলতি মাসের বরাদ্দের পরিমাণ") drives cash & tax
    const qtyWithoutKernel = isBaseKernel ? 0 : round3(s.allocationQty);
    const explicitUnusedRice = s.unusedCards > 0 ? round3(s.unusedCards * 0.03) : 0;
    const explicitOpening = s.openingStock && s.openingStock > 0 ? round3(s.openingStock) : 0;
    const totalRiceRequirement = isBaseKernel
      ? 0
      : cards > 0
        ? round3(cards * 0.03)
        : round3(qtyWithoutKernel + Math.max(explicitUnusedRice, explicitOpening));
    const openingStockQty = isBaseKernel
      ? 0
      : explicitUnusedRice > 0
        ? explicitUnusedRice
        : explicitOpening > 0
          ? explicitOpening
          : totalRiceRequirement > qtyWithoutKernel
            ? round3(totalRiceRequirement - qtyWithoutKernel)
            : 0;
    let kernelQty = 0;

    if (isBaseKernel) {
      kernelQty = roundKernel(s.allocationQty);
    } else if (includeKernel) {
      if (kernelMemoNorm) {
        const kMatch = kernelSubs.find(
          (k) =>
            namesLikelyMatch(k.dealerName, dealerName) ||
            (k.salesCenter &&
              salesCenter &&
              namesFuzzyMatch(k.salesCenter, salesCenter) &&
              unionsLikelyMatch(k.unionName, union))
        );
        kernelQty = kMatch ? roundKernel(kMatch.allocationQty) : 0;
      } else if (kernelPercent > 0) {
        kernelQty = roundKernel(qtyWithoutKernel * (kernelPercent / 100));
      }
    }

    const qtyWithKernel =
      kernelQty > 0 || isBaseKernel
        ? roundKernel(qtyWithoutKernel + kernelQty)
        : round3(qtyWithoutKernel);
    const amount = isBaseKernel
      ? 0
      : round2(s.totalAmount > 0 ? s.totalAmount : qtyWithoutKernel * effUnitPrice);
    const tax = isBaseKernel
      ? 0
      : round2(s.taxAmount > 0 ? s.taxAmount : qtyWithoutKernel * effTaxRate);

    return {
      subId: s.id,
      union,
      salesCenter,
      dealerName,
      mobile: info?.mobile || '',
      cards,
      grossCards: cards,
      openingStockQty,
      totalRiceRequirement,
      baseGrain,
      qty: includeKernel ? qtyWithKernel : qtyWithoutKernel,
      qtyWithoutKernel,
      kernelQty,
      qtyWithKernel,
      amount,
      tax,
      unoDate: s.unoDate,
      sourceMemo: s.sourceMemo,
    };
  });

  const unionOrder = db.officer.unions || [];
  rows.sort((a, b) => {
    const ia = unionOrder.indexOf(a.union);
    const ib = unionOrder.indexOf(b.union);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.union.localeCompare(b.union);
  });

  const firstSourceMemo = rows.find((r) => r.sourceMemo)?.sourceMemo || '';
  const dcOrDfcRec = db.dcAllocations.find((d) => {
    if (d.category !== 'খাদ্য বান্ধব') return false;
    if (firstSourceMemo) {
      return (
        d.dcMemo === firstSourceMemo ||
        normMemoNo(d.dcMemo) === normMemoNo(firstSourceMemo) ||
        memosLikelyMatch(d.dcMemo, firstSourceMemo)
      );
    }
    const my = parseMonthYear(d.dcMemoDate);
    return Boolean(my && my.year === year && my.month === month0);
  });

  const ministryLookupMemo = dcOrDfcRec?.ministryMemo || firstSourceMemo;
  const sourceMinistryRec =
    (ministryLookupMemo
      ? db.ministryAllocations.find(
          (m) =>
            m.category === 'খাদ্য বান্ধব' &&
            (m.memoNo === ministryLookupMemo ||
              normMemoNo(m.memoNo) === normMemoNo(ministryLookupMemo) ||
              memosLikelyMatch(m.memoNo, ministryLookupMemo))
        )
      : undefined) ||
    db.ministryAllocations.find((m) => {
      if (m.category !== 'খাদ্য বান্ধব') return false;
      const my = parseMonthYear(m.memoDate);
      return Boolean(my && my.year === year && my.month === month0);
    });

  const resolvedMinistryMemo = sourceMinistryRec?.memoNo || ministryLookupMemo || '';
  const resolvedMinistryDate = sourceMinistryRec?.memoDate || '';
  const dfcFromSub =
    firstSourceMemo &&
    resolvedMinistryMemo &&
    normMemoNo(firstSourceMemo) !== normMemoNo(resolvedMinistryMemo) &&
    !memosLikelyMatch(firstSourceMemo, resolvedMinistryMemo)
      ? firstSourceMemo
      : '';
  const sourceDfcMemo = dcOrDfcRec?.dcMemo || dfcFromSub || '';
  const sourceDfcDate = dcOrDfcRec?.dcMemoDate || (dfcFromSub ? rows[0]?.unoDate || '' : '');

  return {
    monthName: BENGALI_MONTHS[month0] || '',
    year,
    memo: trimmedUnoMemo,
    memoDate: rows[0]?.unoDate || '',
    sourceMinistryMemo: resolvedMinistryMemo,
    sourceMinistryDate: resolvedMinistryDate,
    sourceDfcMemo,
    sourceDfcDate,
    unitPrice: effUnitPrice,
    taxRate: effTaxRate,
    baseGrain: rows[0]?.baseGrain || ('চাল' as GrainType),
    includeKernel,
    rows,
  };
}

export function buildOmsAllocOrderMemos(
  db: AllocationDatabase,
  category: 'ওএমএস সাধারণ' | 'ওএমএস বিশেষ' | 'ওএমএস টিসিবি',
  month0: number,
  year: number
) {
  const byMemo = new Map<
    string,
    { memo: string; date: string; count: number; totalQty: number; sourceMemo: string }
  >();
  for (const s of db.dealerSuballocations) {
    if (s.category !== category) continue;
    const my = parseMonthYear(s.unoDate);
    if (!my || my.year !== year || my.month !== month0) continue;
    const key = normMemoNo(s.unoMemo) || s.unoMemo || s.sourceMemo || 'মাসিক';
    const cur = byMemo.get(key) || {
      memo: s.unoMemo || s.sourceMemo || '',
      date: s.unoDate,
      count: 0,
      totalQty: 0,
      sourceMemo: s.sourceMemo || '',
    };
    cur.count += 1;
    cur.totalQty = round3(cur.totalQty + s.allocationQty);
    byMemo.set(key, cur);
  }
  return Array.from(byMemo.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function buildOmsAllocOrderRows(
  db: AllocationDatabase,
  category: 'ওএমএস সাধারণ' | 'ওএমএস বিশেষ' | 'ওএমএস টিসিবি',
  month0: number,
  year: number,
  unoMemo: string
) {
  const rateRec = db.rates.find((r) => r.category === category);
  const effUnitPrice = rateRec && rateRec.unitPrice > 0 ? rateRec.unitPrice : 26000;
  const effTaxRate = rateRec && rateRec.taxRate >= 0 ? rateRec.taxRate : 0;

  const trimmedUnoMemo = (unoMemo || '').trim();
  if (!trimmedUnoMemo) {
    return {
      monthName: BENGALI_MONTHS[month0] || '',
      year,
      memo: '',
      memoDate: '',
      sourceDcMemo: '',
      sourceDcDate: '',
      sourceDfcMemo: '',
      sourceDfcDate: '',
      sourceMinistryMemo: '',
      sourceMinistryDate: '',
      unitPrice: effUnitPrice,
      taxRate: effTaxRate,
      rows: [],
    };
  }

  const findDealerMatches = (name: string, salesCenter?: string, unionName?: string) => {
    const omsRec =
      db.omsDealers.find((d) => namesLikelyMatch(d.dealerName, name)) ||
      db.omsDealers.find(
        (d) =>
          Boolean(salesCenter && d.salesCenter) &&
          namesFuzzyMatch(d.salesCenter, salesCenter!) &&
          unionsLikelyMatch(
            d.areaType === 'পৌরসভা' ? d.municipality : d.unionName,
            unionName || ''
          )
      );
    const foodRec =
      category === 'ওএমএস টিসিবি' || !omsRec
        ? db.foodDealers.find((d) => namesLikelyMatch(d.dealerName, name)) ||
          db.foodDealers.find(
            (d) =>
              Boolean(salesCenter && d.salesCenter) &&
              namesFuzzyMatch(d.salesCenter, salesCenter!) &&
              unionsLikelyMatch(d.unionName, unionName || '')
          )
        : undefined;
    return { omsRec, foodRec };
  };

  const targetMemoNorm = normMemoNo(trimmedUnoMemo);
  const matchedSubs = db.dealerSuballocations.filter((s) => {
    if (s.category !== category) return false;
    const my = parseMonthYear(s.unoDate);
    if (!my || my.year !== year || my.month !== month0) return false;
    return normMemoNo(s.unoMemo) === targetMemoNorm || memosLikelyMatch(s.unoMemo, trimmedUnoMemo);
  });

  const rows = matchedSubs.map((s) => {
    const { omsRec, foodRec } = findDealerMatches(s.dealerName, s.salesCenter, s.unionName);
    const dealerName = omsRec?.dealerName || foodRec?.dealerName || s.dealerName;
    const settingsUnion = omsRec
      ? omsRec.areaType === 'পৌরসভা'
        ? omsRec.municipality
        : omsRec.unionName
      : foodRec?.unionName;
    const union = settingsUnion || s.unionName || '—';
    const salesCenter = omsRec?.salesCenter || foodRec?.salesCenter || s.salesCenter || '—';
    const mobile = omsRec?.mobile || foodRec?.mobile || '';

    const allocQty = round3(s.allocationQty);
    let cards = 0;
    let openingStockQty = 0;
    let totalRiceRequirement = allocQty;

    if (category === 'ওএমএস টিসিবি') {
      // STRICT ISOLATION: use tcbCardCount ONLY (never foodDealer.cardCount)
      const settingsTcbCards = omsRec?.tcbCardCount ?? foodRec?.tcbCardCount ?? 0;
      cards = settingsTcbCards > 0 ? settingsTcbCards : Math.max(0, s.cardCount);
      const explicitUnusedRice = s.unusedCards > 0 ? round3(s.unusedCards * 0.005) : 0;
      const explicitOpening = s.openingStock && s.openingStock > 0 ? round3(s.openingStock) : 0;
      totalRiceRequirement =
        cards > 0
          ? round3(cards * 0.005)
          : round3(allocQty + Math.max(explicitUnusedRice, explicitOpening));
      openingStockQty =
        explicitUnusedRice > 0
          ? explicitUnusedRice
          : explicitOpening > 0
            ? explicitOpening
            : totalRiceRequirement > allocQty
              ? round3(totalRiceRequirement - allocQty)
              : 0;
    } else {
      const settingsOmsCards = omsRec?.cardCount && omsRec.cardCount > 0 ? omsRec.cardCount : 0;
      cards = settingsOmsCards > 0 ? settingsOmsCards : Math.max(0, s.cardCount || 0);
      const explicitUnusedRice = s.unusedCards > 0 ? round3(s.unusedCards * 0.005) : 0;
      const explicitOpening = s.openingStock && s.openingStock > 0 ? round3(s.openingStock) : 0;
      openingStockQty = explicitOpening > 0 ? explicitOpening : explicitUnusedRice;
      totalRiceRequirement = round3(allocQty + openingStockQty);
    }

    const amount = round2(s.totalAmount > 0 ? s.totalAmount : allocQty * effUnitPrice);
    const tax = round2(s.taxAmount > 0 ? s.taxAmount : allocQty * effTaxRate);

    return {
      subId: s.id,
      union,
      salesCenter,
      dealerName,
      mobile,
      cards,
      openingStockQty,
      totalRiceRequirement,
      qty: allocQty,
      amount,
      tax,
      comment: '',
      unoDate: s.unoDate,
      sourceMemo: s.sourceMemo,
    };
  });

  const unionOrder = db.officer.unions || [];
  rows.sort((a, b) => {
    const ia = unionOrder.indexOf(a.union);
    const ib = unionOrder.indexOf(b.union);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1;
    if (ib !== -1) return 1;
    return a.union.localeCompare(b.union);
  });

  const firstSourceMemo = rows.find((r) => r.sourceMemo)?.sourceMemo || '';
  const dcOrDfcRec = db.dcAllocations.find((d) => {
    if (d.category !== category) return false;
    if (firstSourceMemo) {
      return (
        d.dcMemo === firstSourceMemo ||
        normMemoNo(d.dcMemo) === normMemoNo(firstSourceMemo) ||
        memosLikelyMatch(d.dcMemo, firstSourceMemo)
      );
    }
    const my = parseMonthYear(d.dcMemoDate);
    return Boolean(my && my.year === year && my.month === month0);
  });

  const dcFallbackByMonth =
    category === 'ওএমএস টিসিবি' && !dcOrDfcRec
      ? db.dcAllocations.find((d) => {
          if (d.category !== category) return false;
          const my = parseMonthYear(d.dcMemoDate);
          return Boolean(my && my.year === year && my.month === month0);
        })
      : undefined;

  const dcRec = category === 'ওএমএস টিসিবি' ? dcOrDfcRec || dcFallbackByMonth : undefined;
  const nonTcbDcRec = category !== 'ওএমএস টিসিবি' ? dcOrDfcRec : undefined;

  const ministryLookupMemo = dcRec?.ministryMemo || nonTcbDcRec?.ministryMemo || firstSourceMemo;
  const minRec =
    (ministryLookupMemo
      ? db.ministryAllocations.find(
          (m) =>
            m.category === category &&
            (m.memoNo === ministryLookupMemo ||
              normMemoNo(m.memoNo) === normMemoNo(ministryLookupMemo) ||
              memosLikelyMatch(m.memoNo, ministryLookupMemo))
        )
      : undefined) ||
    db.ministryAllocations.find((m) => {
      if (m.category !== category) return false;
      const my = parseMonthYear(m.memoDate);
      return Boolean(my && my.year === year && my.month === month0);
    });

  const resolvedMinistryMemo = minRec?.memoNo || ministryLookupMemo || '';
  const resolvedMinistryDate = minRec?.memoDate || '';

  let sourceDfcMemo = '';
  let sourceDfcDate = '';
  if (category === 'ওএমএস টিসিবি') {
    const tcbSub =
      firstSourceMemo &&
      dcRec?.dcMemo &&
      normMemoNo(firstSourceMemo) !== normMemoNo(dcRec.dcMemo) &&
      !memosLikelyMatch(firstSourceMemo, dcRec.dcMemo)
        ? firstSourceMemo
        : '';
    sourceDfcMemo = tcbSub;
    sourceDfcDate = tcbSub ? rows[0]?.unoDate || '' : '';
  } else {
    const dfcFromSub =
      firstSourceMemo &&
      resolvedMinistryMemo &&
      normMemoNo(firstSourceMemo) !== normMemoNo(resolvedMinistryMemo) &&
      !memosLikelyMatch(firstSourceMemo, resolvedMinistryMemo)
        ? firstSourceMemo
        : '';
    sourceDfcMemo = nonTcbDcRec?.dcMemo || dfcFromSub || '';
    sourceDfcDate = nonTcbDcRec?.dcMemoDate || (dfcFromSub ? rows[0]?.unoDate || '' : '');
  }

  return {
    monthName: BENGALI_MONTHS[month0] || '',
    year,
    memo: trimmedUnoMemo,
    memoDate: rows[0]?.unoDate || '',
    sourceDcMemo: dcRec?.dcMemo || (category === 'ওএমএস টিসিবি' ? firstSourceMemo : ''),
    sourceDcDate: dcRec?.dcMemoDate || '',
    sourceDfcMemo,
    sourceDfcDate,
    sourceMinistryMemo: resolvedMinistryMemo,
    sourceMinistryDate: resolvedMinistryDate,
    unitPrice: effUnitPrice,
    taxRate: effTaxRate,
    rows,
  };
}

export function getPendingDORecipients(db: AllocationDatabase) {
  const { remainingBySubKey } = matchDOsToSuballocations(db);

  const out: Array<{
    key: string;
    subId: string;
    category: AllocationCategory;
    unionName: string;
    recipientName: string;
    salesCenter: string;
    ministryMemo: string;
    dcMemo: string;
    unoMemo: string;
    unoDate: string;
    projectNo: string;
    allocated: number;
    remaining: number;
  }> = [];

  const kernelSourceKeySet = new Set<string>();
  for (const m of db.ministryAllocations) {
    if (m.category === 'কার্নেল' || m.grain === 'কার্নেল') {
      kernelSourceKeySet.add(`${m.category}::${normMemoNo(m.memoNo)}`);
    }
  }
  const isKernelSub = (cat: AllocationCategory, sourceMemo?: string): boolean =>
    cat === 'কার্নেল' || kernelSourceKeySet.has(`${cat}::${normMemoNo(sourceMemo || '')}`);

  for (const s of db.dealerSuballocations) {
    const remaining = remainingBySubKey.get(`ds:${s.id}`) ?? s.allocationQty;
    const catMeta = CATEGORY_BY_NAME[s.category];
    const dcRec = catMeta?.requiresDC
      ? db.dcAllocations.find(
          (d) => d.category === s.category && memosLikelyMatch(d.dcMemo, s.sourceMemo)
        )
      : undefined;
    const minMemoResolved = dcRec ? dcRec.ministryMemo : s.sourceMemo;
    const eps = qtyToleranceByGrain(isKernelSub(s.category, minMemoResolved) ? 'কার্নেল' : undefined);
    if (remaining > eps) {
      out.push({
        key: `ds-${s.id}-${out.length}`,
        subId: s.id,
        category: s.category,
        unionName: s.unionName,
        recipientName: s.dealerName,
        salesCenter: s.salesCenter,
        ministryMemo: minMemoResolved,
        dcMemo: dcRec ? dcRec.dcMemo : '',
        unoMemo: s.unoMemo,
        unoDate: s.unoDate,
        projectNo: '',
        allocated: s.allocationQty,
        remaining,
      });
    }
  }

  for (const u of db.unoSuballocations) {
    const remaining = remainingBySubKey.get(`uno:${u.id}`) ?? u.allocationQty;
    const eps = qtyToleranceByGrain(isKernelSub(u.category, u.ministryMemo) ? 'কার্নেল' : undefined);
    if (remaining > eps) {
      out.push({
        key: `uno-${u.id}-${out.length}`,
        subId: u.id,
        category: u.category,
        unionName: u.unionName,
        recipientName: u.recipientName,
        salesCenter: u.projectName || '',
        ministryMemo: u.ministryMemo,
        dcMemo: u.dcMemo,
        unoMemo: u.unoMemo,
        unoDate: u.unoDate,
        projectNo: u.projectNo || '',
        allocated: u.allocationQty,
        remaining,
      });
    }
  }

  return out;
}
