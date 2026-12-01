import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import type {
  AccountsBill,
  AccountsDataBundle,
  ArchiveModuleKey,
  ArchiveSnapshotKind,
  GeneratedOfficialLetter,
  LsdSettings,
  OfficerProfileSettings,
  ReportTemplateConfig,
  SavedLetterTemplate,
  SavedOfficialArchiveDoc,
} from '../types/allocation';
import type {
  DocColumnGroup,
  DocColumnLeaf,
  DocKpiBox,
  DocRowData,
  DocTotalRow,
} from '../components/OfficialA4Document';
import type { PakkhikReportData } from './lsdEngine';
import {
  DEFAULT_DEDUCTIONS,
  accNum,
  calcBillTotals,
  computeTr21Page2Chain,
  k2,
} from './accountsEngine';
import { bnToEnDigits, toBnDigits } from './bnUtils';

export type SaveArchiveInput = Omit<
  SavedOfficialArchiveDoc,
  'id' | 'createdAt' | 'updatedAt' | 'editCount' | 'isLocked'
>;

export type SaveArchiveResult = {
  ok: boolean;
  archiveId?: string;
  alreadyArchived?: boolean;
  message?: string;
  error?: string;
};

export function cloneArchiveJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

export function triggerPrintCurrentPage(): void {
  const androidBridge = (
    window as unknown as {
      AndroidBlobBridge?: {
        printCurrentPage?: () => void;
      };
    }
  ).AndroidBlobBridge;
  if (androidBridge?.printCurrentPage) {
    try {
      androidBridge.printCurrentPage();
      return;
    } catch {
      // Fallback to browser print
    }
  }
  window.print();
}

export async function exportPdfFromElementList(
  pageNodes: HTMLElement[],
  opts: {
    fileName: string;
    orientation: 'portrait' | 'landscape';
    scale?: number;
    multiSliceSingleNode?: boolean;
  }
): Promise<void> {
  if (pageNodes.length === 0) return;

  if (document.fonts && document.fonts.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore font wait errors
    }
  }
  await new Promise((r) => setTimeout(r, 80));

  const isLandscape = opts.orientation === 'landscape';
  const pageW = isLandscape ? 297 : 210;
  const pageH = isLandscape ? 210 : 297;
  const pdf = new jsPDF({
    orientation: opts.orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  if (opts.multiSliceSingleNode && pageNodes.length === 1) {
    const targetNode = pageNodes[0];
    const natW = Math.max(targetNode.offsetWidth, targetNode.scrollWidth, isLandscape ? 1123 : 794);
    const cv = await html2canvas(targetNode, {
      scale: opts.scale ?? 2,
      useCORS: true,
      backgroundColor: '#ffffff',
      logging: false,
      width: natW,
      windowWidth: natW,
      scrollX: 0,
      scrollY: 0,
      onclone: (clonedDoc, clonedNode) => {
        clonedDoc.documentElement.style.margin = '0';
        clonedDoc.documentElement.style.padding = '0';
        clonedDoc.documentElement.style.width = `${natW}px`;
        clonedDoc.body.style.margin = '0';
        clonedDoc.body.style.padding = '0';
        clonedDoc.body.style.width = `${natW}px`;
        clonedDoc.body.style.background = '#ffffff';
        clonedNode.style.margin = '0';
        clonedNode.style.transform = 'none';
        clonedNode.style.border = 'none';
        clonedNode.style.boxShadow = 'none';
        clonedDoc.body.replaceChildren(clonedNode);
      },
    });
    const margin = 8;
    const usableW = pageW - margin * 2;
    const usableH = pageH - margin * 2;
    const imgH = (usableW * cv.height) / cv.width;
    const dataUrl = cv.toDataURL('image/jpeg', 0.95);
    if (imgH <= usableH) {
      pdf.addImage(dataUrl, 'JPEG', margin, margin, usableW, imgH, undefined, 'FAST');
    } else {
      let remaining = imgH;
      let offsetY = margin;
      let pageIdx = 0;
      while (remaining > 0) {
        if (pageIdx > 0) pdf.addPage('a4', opts.orientation);
        pdf.addImage(dataUrl, 'JPEG', margin, offsetY, usableW, imgH, undefined, 'FAST');
        remaining -= usableH;
        offsetY -= usableH;
        pageIdx++;
      }
    }
  } else {
    for (let i = 0; i < pageNodes.length; i++) {
      const node = pageNodes[i];
      const natW = Math.max(node.offsetWidth, isLandscape ? 1123 : 794);
      const canvas = await html2canvas(node, {
        scale: opts.scale ?? 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        width: natW,
        windowWidth: natW,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc, clonedNode) => {
          clonedDoc.documentElement.style.margin = '0';
          clonedDoc.documentElement.style.padding = '0';
          clonedDoc.documentElement.style.width = `${natW}px`;
          clonedDoc.body.style.margin = '0';
          clonedDoc.body.style.padding = '0';
          clonedDoc.body.style.width = `${natW}px`;
          clonedDoc.body.style.background = '#ffffff';
          clonedNode.style.margin = '0';
          clonedNode.style.transform = 'none';
          clonedNode.style.border = 'none';
          clonedNode.style.boxShadow = 'none';
          clonedDoc.body.replaceChildren(clonedNode);
        },
      });
      const imgData = canvas.toDataURL('image/jpeg', 0.95);
      if (i > 0) pdf.addPage('a4', opts.orientation);
      pdf.addImage(imgData, 'JPEG', 0, 0, pageW, pageH, undefined, 'FAST');
    }
  }

  const safeName = opts.fileName.endsWith('.pdf') ? opts.fileName : `${opts.fileName}.pdf`;
  const cleanName = safeName.replace(/[^\w\u0980-\u09FF\-_.]+/g, '_');

  const androidBridge = (
    window as unknown as {
      AndroidBlobBridge?: {
        saveBase64File?: (base64: string, fileName: string, mimeType: string) => void;
      };
    }
  ).AndroidBlobBridge;

  if (androidBridge?.saveBase64File) {
    try {
      const dataUri = pdf.output('datauristring');
      const base64 = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;
      androidBridge.saveBase64File(base64, cleanName, 'application/pdf');
      return;
    } catch {
      // fallback below
    }
  }

  pdf.save(cleanName);
}

/* ============================================================================
 * FROZEN PAYLOAD INTERFACES (100% SELF-CONTAINED IMMUTABLE SNAPSHOTS)
 * ============================================================================ */

export interface FrozenOfficialA4Payload {
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  subjectResolved: string;
  introResolved?: string;
  conditionsResolved?: string;
  copyMemoResolved?: string;
  copyListResolved?: string;
  copyDateResolved?: string;
  hideTopMemoRow?: boolean;
  memoNo: string;
  memoDate: string;
  columns: DocColumnGroup[];
  leaves: DocColumnLeaf[];
  mergeDepth: number;
  showSerialCol?: boolean;
  serialColLabel?: string;
  serialPerRow?: boolean;
  colWidths?: string[];
  tableLayoutFixed?: boolean;
  footerLayout?: 'side_by_side' | 'sign_above_copy';
  rows: DocRowData[];
  totalRow?: DocTotalRow | null;
  secondarySection?: {
    title: string;
    columns: DocColumnLeaf[];
    rows: DocRowData[];
  } | null;
  kpiBoxes?: DocKpiBox[];
  bannerNote?: string;
  showRecipientBlock?: boolean;
  showIntroBlock?: boolean;
  showCopyBlock?: boolean;
  showOfficerSignatureBlock?: boolean;
  compactSinglePage?: boolean;
  tableTopHeading?: string;
  zeroAllocationTitle?: string;
  zeroAllocationCategories?: string[];
  summaryText?: string;
}

export interface FrozenAiLetterPayload {
  templateSnapshot: SavedLetterTemplate;
  draftSnapshot: GeneratedOfficialLetter;
  officer: OfficerProfileSettings;
}

export interface FrozenPakkhikPayload {
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  lsdSettings: LsdSettings;
  memoNo: string;
  reportDate: string;
  inspectionBookNo: string;
  reportData: PakkhikReportData;
}

export interface FrozenTr21Payload {
  fy: string;
  code: string;
  title: string;
  office: string;
  officeId: string;
  signName: string;
  signDesig: string;
  signPlace: string;
  token: string;
  tokenDate: string;
  voucher: string;
  voucherDate: string;
  tin: string;
  bin: string;
  payee: string;
  reward: string;
  prev: number;
  extra: number;
  extraRef: string;
  reduce: number;
  reduceRef: string;
  purta: number;
  prevBillNet: number;
  items: Array<{ desc: string; amt: number }>;
  deds: Array<{ code: string; name: string; amt: number }>;
  withdrawn: boolean;
  withdrawDate: string;
  withdrawMonth: string;
  grossTotal: number;
  dedTotal: number;
  payableTotal: number;
  netBudgetTotal: number;
  cumExpTotal: number;
}

export interface FrozenAccountsSheetTableRow {
  cells: string[];
  bold?: boolean;
  bgClass?: string;
  colAligns?: Array<'left' | 'center' | 'right'>;
}

export interface FrozenAccountsSheetHeaderCell {
  label: string;
  colSpan?: number;
  rowSpan?: number;
  align?: 'left' | 'center' | 'right';
}

export interface FrozenAccountsSheetPayload {
  sheetKey: 'cal' | 'bnk' | 'rep' | 'mexp' | 'surr' | 'kha' | 'sal';
  title: string;
  subtitle?: string;
  office: string;
  officeId: string;
  fy: string;
  fyCustom?: string;
  memoNo: string;
  memoDate: string;
  rcptName?: string;
  rcptDesig?: string;
  signName: string;
  signDesig: string;
  signPlace: string;
  bodyIntro?: string;
  summaryLines?: Array<{ label: string; value: string }>;
  headers: FrozenAccountsSheetHeaderCell[][];
  colNumbers?: string[];
  rows: FrozenAccountsSheetTableRow[];
  footerNote?: string;
}

/* ============================================================================
 * PAYLOAD BUILDERS (CLONE EVERYTHING SO LIVE DB MUTATIONS NEVER DRIFT ARCHIVES)
 * ============================================================================ */

export function buildOfficialA4ArchiveInput(params: {
  module?: ArchiveModuleKey;
  sectionKey: string;
  sectionLabel: string;
  title: string;
  memoNo: string;
  memoDate: string;
  periodLabel?: string;
  sourceEntityId?: string;
  payload: FrozenOfficialA4Payload;
}): SaveArchiveInput {
  return {
    module: params.module || 'upazila',
    sectionKey: params.sectionKey,
    sectionLabel: params.sectionLabel,
    title: params.title,
    memoNo: params.memoNo.trim(),
    memoDate: params.memoDate.trim(),
    periodLabel: params.periodLabel,
    snapshotKind: 'official_a4',
    orientation: params.payload.template.orientation || 'portrait',
    isFinalApproved: true,
    sourceEntityId: params.sourceEntityId || params.sectionKey,
    frozenPayload: cloneArchiveJson(params.payload),
  };
}

export function buildAiLetterArchiveInput(params: {
  template: SavedLetterTemplate;
  draft: GeneratedOfficialLetter;
  officer: OfficerProfileSettings;
}): SaveArchiveInput {
  return {
    module: 'upazila',
    sectionKey: 'ai-letter',
    sectionLabel: 'দাপ্তরিক পত্র (ইউসিএফ)',
    title: params.draft.subject || params.draft.title || params.template.docTitle || 'দাপ্তরিক পত্র',
    memoNo: (params.draft.memoNo || '').trim(),
    memoDate: (params.draft.dateIso || '').trim(),
    periodLabel: params.template.category || undefined,
    snapshotKind: 'ai_letter',
    orientation: params.draft.orientation || params.template.orientation || 'portrait',
    isFinalApproved: true,
    sourceEntityId: params.draft.id,
    frozenPayload: cloneArchiveJson<FrozenAiLetterPayload>({
      templateSnapshot: params.template,
      draftSnapshot: params.draft,
      officer: params.officer,
    }),
  };
}

export function buildPakkhikArchiveInput(params: {
  template: ReportTemplateConfig;
  officer: OfficerProfileSettings;
  lsdSettings: LsdSettings;
  memoNo: string;
  reportDate: string;
  inspectionBookNo: string;
  reportData: PakkhikReportData;
}): SaveArchiveInput {
  return {
    module: 'lsd',
    sectionKey: 'lsd-pakkhik',
    sectionLabel: 'পাক্ষিক প্রতিবেদন',
    title: `${params.reportData.pakkhikLabel} — ${params.lsdSettings.lsdName || 'এলএসডি'}`,
    memoNo: params.memoNo.trim(),
    memoDate: params.reportDate.trim(),
    periodLabel: params.reportData.pakkhikLabel,
    snapshotKind: 'pakkhik',
    orientation: params.template.orientation || 'portrait',
    isFinalApproved: true,
    sourceEntityId: `pakkhik:${params.reportDate}:${params.memoNo.trim()}`,
    frozenPayload: cloneArchiveJson<FrozenPakkhikPayload>({
      template: params.template,
      officer: params.officer,
      lsdSettings: params.lsdSettings,
      memoNo: params.memoNo.trim(),
      reportDate: params.reportDate.trim(),
      inspectionBookNo: params.inspectionBookNo.trim(),
      reportData: params.reportData,
    }),
  };
}

export function buildTr21ArchiveInput(params: {
  bill: AccountsBill;
  accounts: AccountsDataBundle;
  fy?: string;
  isFinalApproved?: boolean;
  overrideWithdrawDate?: string;
  overrideWithdrawMonth?: string;
  overrideToken?: string;
  overrideTokenDate?: string;
}): SaveArchiveInput {
  const { bill, accounts } = params;
  const normFy = bnToEnDigits(params.fy || bill.fy).trim();
  const normCode = bnToEnDigits(bill.code || '').trim();
  const chain = computeTr21Page2Chain(accounts.bills, accounts.reg1, normFy, normCode, bill.id);
  const items = (bill.items || []).map((it) => ({
    desc: it.desc || '',
    amt: accNum(it.amt),
  }));
  const deds = DEFAULT_DEDUCTIONS.map(([defCode, defName], idx) => {
    const existing = bill.deds?.[idx];
    return {
      code: existing?.code ?? defCode,
      name: existing?.name ?? defName,
      amt: accNum(existing?.amt),
    };
  });

  const extraVal =
    accNum(bill.extra) > 0 || (bill.extraRef || '').trim() !== ''
      ? accNum(bill.extra)
      : chain.autoExtra;
  const extraRefVal =
    accNum(bill.extra) > 0 || (bill.extraRef || '').trim() !== ''
      ? bill.extraRef || ''
      : chain.autoExtraRef;
  const reduceVal =
    accNum(bill.reduce) > 0 || (bill.reduceRef || '').trim() !== ''
      ? accNum(bill.reduce)
      : chain.autoReduce;
  const reduceRefVal =
    accNum(bill.reduce) > 0 || (bill.reduceRef || '').trim() !== ''
      ? bill.reduceRef || ''
      : chain.autoReduceRef;
  const prevVal = accNum(bill.prev) > 0 ? accNum(bill.prev) : chain.prevBillTot;

  const totals = calcBillTotals(
    {
      items,
      deds,
      prev: prevVal,
      extra: extraVal,
      reduce: reduceVal,
      purta: accNum(bill.purta),
    },
    chain.prevBillNet
  );

  const effToken = (params.overrideToken ?? bill.token ?? '').trim();
  const effTokenDate = (params.overrideTokenDate ?? bill.tokenDate ?? '').trim();
  const effWithdrawDate = (
    params.overrideWithdrawDate ??
    bill.withdrawDate ??
    effTokenDate ??
    bill.voucherDate ??
    ''
  ).trim();
  const effWithdrawMonth = (params.overrideWithdrawMonth ?? bill.withdrawMonth ?? '').trim();
  const isWithdrawn = Boolean(params.isFinalApproved ?? bill.withdrawn);

  const primaryMemo =
    effToken
      ? `টোকেন-${toBnDigits(effToken)}`
      : (bill.voucher || '').trim()
        ? `ভাউচার-${toBnDigits(bill.voucher.trim())}`
        : `বিল-${toBnDigits(normCode)}`;
  const primaryDate = effWithdrawDate || effTokenDate || bill.voucherDate || '';

  const payload: FrozenTr21Payload = {
    fy: normFy,
    code: normCode,
    title: bill.title || normCode,
    office: accounts.settings.office,
    officeId: accounts.settings.officeId,
    signName: accounts.settings.signName,
    signDesig: accounts.settings.signDesig,
    signPlace: accounts.settings.signPlace,
    token: effToken,
    tokenDate: effTokenDate,
    voucher: bill.voucher || '',
    voucherDate: bill.voucherDate || '',
    tin: bill.tin || '',
    bin: bill.bin || '',
    payee: bill.payee || '',
    reward: bill.reward || '',
    prev: k2(prevVal),
    extra: k2(extraVal),
    extraRef: extraRefVal,
    reduce: k2(reduceVal),
    reduceRef: reduceRefVal,
    purta: k2(accNum(bill.purta)),
    prevBillNet: k2(chain.prevBillNet),
    items,
    deds,
    withdrawn: isWithdrawn,
    withdrawDate: effWithdrawDate,
    withdrawMonth: effWithdrawMonth,
    grossTotal: totals.g,
    dedTotal: totals.d,
    payableTotal: totals.p,
    netBudgetTotal: totals.net,
    cumExpTotal: totals.tot,
  };

  return {
    module: 'accounts',
    sectionKey: 'accounts-tr21',
    sectionLabel: isWithdrawn ? 'উত্তোলিত বিল (টি.আর. ২১)' : 'টি.আর. ২১ বিল',
    title: `${toBnDigits(normCode)} — ${bill.title || bill.payee || 'ব্যয়ের বিল'}${bill.payee ? ` (${bill.payee})` : ''}`,
    memoNo: primaryMemo,
    memoDate: primaryDate,
    fy: normFy,
    periodLabel: effWithdrawMonth || undefined,
    snapshotKind: 'tr21',
    orientation: 'portrait',
    isFinalApproved: isWithdrawn,
    sourceEntityId: bill.id,
    frozenPayload: cloneArchiveJson(payload),
  };
}

export function buildAccountsSheetArchiveInput(params: {
  sectionKey: string;
  sectionLabel: string;
  title: string;
  memoNo: string;
  memoDate: string;
  fy: string;
  periodLabel?: string;
  orientation: 'portrait' | 'landscape';
  sourceEntityId?: string;
  payload: FrozenAccountsSheetPayload;
}): SaveArchiveInput {
  return {
    module: 'accounts',
    sectionKey: params.sectionKey,
    sectionLabel: params.sectionLabel,
    title: params.title,
    memoNo: params.memoNo.trim(),
    memoDate: params.memoDate.trim(),
    fy: params.fy,
    periodLabel: params.periodLabel,
    snapshotKind: 'accounts_sheet',
    orientation: params.orientation,
    isFinalApproved: true,
    sourceEntityId: params.sourceEntityId || `${params.sectionKey}:${params.fy}`,
    frozenPayload: cloneArchiveJson(params.payload),
  };
}

export const ARCHIVE_SECTION_FILTERS: Record<
  ArchiveModuleKey,
  Array<{ key: string; label: string }>
> = {
  upazila: [
    { key: 'all', label: 'সকল' },
    { key: 'ai-letter', label: 'দাপ্তরিক পত্র' },
    { key: 'alloc-food', label: 'খাদ্য বান্ধব বরাদ্দাদেশ' },
    { key: 'alloc-oms-tcb', label: 'ওএমএস (টিসিবি)' },
    { key: 'alloc-oms-spc', label: 'ওএমএস (বিশেষ)' },
    { key: 'alloc-oms-gen', label: 'ওএমএস (সাধারণ)' },
    { key: 'monthly-dist', label: 'মাসিক বিতরণ' },
    { key: 'alloc-summary', label: 'বরাদ্দ ও স্থিতি' },
    { key: 'monthly-cash', label: 'নগদ বিক্রয়' },
    { key: 'monthly-ep', label: 'ইপি রেশন' },
    { key: 'do-reg-book', label: 'ডিও বই' },
    { key: 'do-reg-issue', label: 'ডিও ইস্যু' },
    { key: 'dlr-rep-food', label: 'ডিলার রিপোর্ট' },
  ],
  lsd: [
    { key: 'all', label: 'সকল' },
    { key: 'lsd-pakkhik', label: 'পাক্ষিক প্রতিবেদন' },
  ],
  accounts: [
    { key: 'all', label: 'সকল' },
    { key: 'accounts-tr21', label: 'টি.আর. ২১ বিল' },
    { key: 'accounts-cal', label: 'চাল ক্রয় চাহিদা' },
    { key: 'accounts-bnk', label: 'ব্যাংক চার্জ চাহিদা' },
    { key: 'accounts-rep', label: 'পুনর্ভরণ' },
    { key: 'accounts-mexp', label: 'মাসিক প্রকৃত ব্যয়' },
    { key: 'accounts-surr', label: 'সমর্পণ (ছক-ক)' },
    { key: 'accounts-kha', label: 'খ-তফসিল' },
    { key: 'accounts-sal', label: 'বেতন ছক-ক' },
  ],
};

export function getArchiveKindBadgeLabel(kind: ArchiveSnapshotKind): string {
  switch (kind) {
    case 'official_a4':
      return 'বরাদ্দাদেশ / রিপোর্ট';
    case 'ai_letter':
      return 'দাপ্তরিক পত্র';
    case 'pakkhik':
      return 'পাক্ষিক প্রতিবেদন';
    case 'tr21':
      return 'টি.আর. ২১ বিল';
    case 'accounts_sheet':
      return 'অর্থ বিবরণী / চাহিদা';
    default:
      return 'নথি';
  }
}
