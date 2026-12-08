import React, { useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  ArrowLeft,
  Calculator,
  Camera,
  Check,
  Download,
  Edit3,
  FileText,
  History,
  ImagePlus,
  Loader2,
  Plus,
  Printer,
  RefreshCw,
  Save,
  ScanText,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { prepareImageForOcr, runAiAccountsBillOcr } from '../shared/aiClient';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import { InAppCameraModal } from './InAppCameraModal';
import type {
  AccountsBill,
  AccountsBillDeduction,
  AccountsBillItem,
  AllocationDatabase,
} from '../types/allocation';
import {
  DEFAULT_DEDUCTIONS,
  accNum,
  applyAutoBillTaxVat,
  calcBillTotals,
  computeTr21Page2Chain,
  ensureAccountsData,
  formatEditableMoneyStr,
  formatInrBn,
  formatInrPlainBn,
  formatInrZeroBn,
  isSalaryBillRecord,
  moneyTakaPaisaCells,
  takaInWordsBn,
} from '../shared/accountsEngine';
import {
  bnToEnDigits,
  normalizeAccountsDateStr,
  toBnDigits,
  toHtmlDateInputValue,
  triggerDatePicker,
} from '../shared/bnUtils';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { triggerBlobDownload, triggerSafePrint } from '../shared/downloadUtils';

type ActionResult = { ok: boolean; billId?: string; message?: string; error?: string };

interface AccountsTr21BillViewProps {
  db: AllocationDatabase;
  fy: string;
  selectedSectorCode?: string | null;
  onSaveBill: (
    bill: Omit<AccountsBill, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => ActionResult;
  onDeleteBill: (billId: string) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}

interface EditableBillItemState {
  desc: string;
  amt: string;
  qty: string;
  unit: string;
  productName: string;
  memoNo: string;
  memoDate: string;
  vendorName: string;
  memoDesc: string;
  groupTag?: string;
}

interface EditableBillState {
  id?: string;
  fy: string;
  code: string;
  title: string;
  token: string;
  tokenDate: string;
  voucher: string;
  voucherDate: string;
  tin: string;
  bin: string;
  payee: string;
  reward: string;
  prev: string;
  extra: string;
  extraRef: string;
  reduce: string;
  reduceRef: string;
  purta: string;
  items: EditableBillItemState[];
  deds: Array<{ code: string; name: string; amt: string; manual: boolean }>;
  withdrawn?: boolean;
  withdrawDate?: string;
  withdrawMonth?: string;
  stampDeduction?: number;
  createdAt?: string;
}

function mergeUniqueCommaTokens(existing: string, additions: Array<string | undefined>): string {
  const out: string[] = [];
  const seen = new Set<string>();
  const pushTokens = (raw: string) => {
    for (const tok of String(raw || '')
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)) {
      const k = bnToEnDigits(tok).toLowerCase().replace(/\s+/g, ' ');
      if (!seen.has(k)) {
        seen.add(k);
        out.push(tok);
      }
    }
  };
  pushTokens(existing);
  for (const a of additions) {
    if (a) pushTokens(a);
  }
  return out.join(', ');
}

function makeBlankEditableItem(overrides?: Partial<EditableBillItemState>): EditableBillItemState {
  return {
    desc: '',
    amt: '',
    qty: '',
    unit: '',
    productName: '',
    memoNo: '',
    memoDate: '',
    vendorName: '',
    memoDesc: '',
    ...overrides,
  };
}

function buildMemoHeaderLine(params: {
  vendorName?: string;
  sectorTitle?: string;
  memoNo?: string;
  memoDate?: string;
}): string {
  const vendor = String(params.vendorName || '').trim();
  const sector = String(params.sectorTitle || '').trim() || 'দাপ্তরিক মালামাল';
  const memoNo = String(params.memoNo || '').trim();
  const memoDate = params.memoDate ? normalizeAccountsDateStr(params.memoDate) : '';
  const refParts: string[] = [];
  if (memoNo) refParts.push(`মেমো নং- ${toBnDigits(memoNo)}`);
  if (memoDate) refParts.push(`তাং- ${toBnDigits(memoDate)}`);
  const refSuffix = refParts.length > 0 ? ` (${refParts.join(', ')})` : '';
  if (vendor) {
    return `অত্র কার্যালয়ের দাপ্তরিক কাজের জন্য ${vendor} হতে ${sector} ক্রয় বাবদ${refSuffix}:`;
  }
  return `অত্র কার্যালয়ের দাপ্তরিক কাজের জন্য ${sector} ক্রয় বাবদ${refSuffix}:`;
}

function formatProductQtyCell(qtyStr: string, unitStr: string, productName: string): string {
  const q = accNum(qtyStr);
  const p = String(productName || '').trim();
  const u = String(unitStr || '').trim() || (q > 0 ? 'টি' : '');
  if (q > 0) {
    const qFmt = toBnDigits(Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100));
    return [qFmt, u, p].filter(Boolean).join(' ');
  }
  return p ? `১ টি ${p}` : '—';
}

function buildProductRowFormalDesc(
  it: EditableBillItemState,
  sectorTitle: string
): string {
  const header =
    it.memoDesc.trim() ||
    buildMemoHeaderLine({
      vendorName: it.vendorName,
      sectorTitle,
      memoNo: it.memoNo,
      memoDate: it.memoDate,
    });
  const pName = it.productName.trim();
  if (!pName) return it.desc.trim();
  const qtyText = formatProductQtyCell(it.qty, it.unit, pName);
  const amtNum = accNum(it.amt);
  const amtText = amtNum > 0 ? ` (${formatInrPlainBn(amtNum)} টাকা)` : '';
  return `${header.replace(/:$/, '')} — ${qtyText}${amtText}`;
}

interface MemoEditableGroup {
  groupKey: string;
  memoNo: string;
  memoDate: string;
  vendorName: string;
  memoDesc: string;
  entries: Array<{ index: number; item: EditableBillItemState }>;
  totalAmt: number;
}

function groupEditableItemsByMemo(
  items: EditableBillItemState[],
  fallbackSectorTitle: string
): MemoEditableGroup[] {
  const groups: MemoEditableGroup[] = [];
  const byKey = new Map<string, MemoEditableGroup>();

  items.forEach((item, index) => {
    const memoNorm = bnToEnDigits(item.memoNo || '').trim().toLowerCase();
    const vendorNorm = String(item.vendorName || '').trim().toLowerCase();
    const dateNorm = normalizeAccountsDateStr(item.memoDate || '');
    const key =
      memoNorm || vendorNorm || dateNorm
        ? `m::${memoNorm}::${vendorNorm}::${dateNorm}`
        : item.groupTag
          ? `tag::${item.groupTag}`
          : 'm::default';

    let grp = byKey.get(key);
    if (!grp) {
      grp = {
        groupKey: key,
        memoNo: item.memoNo.trim(),
        memoDate: dateNorm,
        vendorName: item.vendorName.trim(),
        memoDesc:
          item.memoDesc.trim() ||
          (item.productName.trim() || item.memoNo.trim() || item.vendorName.trim()
            ? buildMemoHeaderLine({
                vendorName: item.vendorName,
                sectorTitle: fallbackSectorTitle,
                memoNo: item.memoNo,
                memoDate: dateNorm,
              })
            : ''),
        entries: [],
        totalAmt: 0,
      };
      byKey.set(key, grp);
      groups.push(grp);
    }
    if (!grp.memoDesc && item.memoDesc.trim()) grp.memoDesc = item.memoDesc.trim();
    grp.entries.push({ index, item });
    grp.totalAmt += accNum(item.amt);
  });

  return groups;
}

function buildBlankBillState(
  fy: string,
  sectors: Array<{ code: string; name: string }>,
  preferredCode?: string | null,
  chain?: {
    autoExtra: number;
    autoExtraRef: string;
    autoReduce: number;
    autoReduceRef: string;
    prevBillTot: number;
  }
): EditableBillState {
  const cleanPref = preferredCode ? bnToEnDigits(preferredCode).trim() : '';
  const matched =
    (cleanPref ? sectors.find((s) => bnToEnDigits(s.code).trim() === cleanPref) : undefined) ||
    { code: cleanPref || '', name: '' };
  return {
    fy,
    code: matched.code,
    title: matched.name,
    token: '',
    tokenDate: '',
    voucher: '',
    voucherDate: '',
    tin: '',
    bin: '',
    payee: '',
    reward: '',
    prev: chain && chain.prevBillTot > 0 ? formatEditableMoneyStr(chain.prevBillTot) : '',
    extra: chain && chain.autoExtra > 0 ? formatEditableMoneyStr(chain.autoExtra) : '',
    extraRef: chain?.autoExtraRef || '',
    reduce: chain && chain.autoReduce > 0 ? formatEditableMoneyStr(chain.autoReduce) : '',
    reduceRef: chain?.autoReduceRef || '',
    purta: '',
    items: [makeBlankEditableItem()],
    deds: DEFAULT_DEDUCTIONS.map(([code, name]) => ({
      code,
      name,
      amt: '',
      manual: false,
    })),
    withdrawn: false,
  };
}

function toEditableBillState(b: AccountsBill): EditableBillState {
  const rawDeds = b.deds || [];
  const deds = DEFAULT_DEDUCTIONS.map(([defCode, defName], idx) => {
    const existing = rawDeds[idx];
    return {
      code: existing?.code ?? defCode,
      name: existing?.name ?? defName,
      amt: existing && accNum(existing.amt) > 0 ? formatEditableMoneyStr(existing.amt) : '',
      manual: Boolean(existing?.manual),
    };
  });
  const items: EditableBillItemState[] =
    (b.items || []).length > 0
      ? b.items.map((it) => {
          const q = accNum(it.qty);
          return {
            desc: it.desc || '',
            amt: accNum(it.amt) > 0 ? formatEditableMoneyStr(it.amt) : '',
            qty: q > 0 ? (Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100)) : '',
            unit: String(it.unit || ''),
            productName: String(it.productName || ''),
            memoNo: String(it.memoNo || ''),
            memoDate: it.memoDate ? normalizeAccountsDateStr(it.memoDate) : '',
            vendorName: String(it.vendorName || ''),
            memoDesc: String(it.memoDesc || ''),
          };
        })
      : [makeBlankEditableItem()];

  return {
    id: b.id,
    fy: b.fy,
    code: bnToEnDigits(b.code || '').trim(),
    title: b.title || '',
    token: b.token || '',
    tokenDate: normalizeAccountsDateStr(b.tokenDate),
    voucher: b.voucher || '',
    voucherDate: normalizeAccountsDateStr(b.voucherDate),
    tin: b.tin || '',
    bin: b.bin || '',
    payee: b.payee || '',
    reward: b.reward ? String(b.reward) : '',
    prev: b.prev ? formatEditableMoneyStr(b.prev) : '',
    extra: b.extra ? formatEditableMoneyStr(b.extra) : '',
    extraRef: b.extraRef || '',
    reduce: b.reduce ? formatEditableMoneyStr(b.reduce) : '',
    reduceRef: b.reduceRef || '',
    purta: b.purta ? formatEditableMoneyStr(b.purta) : '',
    items,
    deds,
    withdrawn: b.withdrawn,
    withdrawDate: normalizeAccountsDateStr(b.withdrawDate),
    withdrawMonth: b.withdrawMonth,
    stampDeduction: b.stampDeduction,
    createdAt: b.createdAt,
  };
}

export const AccountsTr21BillView: React.FC<AccountsTr21BillViewProps> = ({
  db,
  fy,
  selectedSectorCode,
  onSaveBill,
  onDeleteBill,
  onNotify,
}) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const sectors = accounts.sectors;
  const settings = accounts.settings;
  const normFy = bnToEnDigits(fy).trim();
  const cleanPropCode = selectedSectorCode ? bnToEnDigits(selectedSectorCode).trim() : '';

  const billsInFy = useMemo(
    () =>
      accounts.bills.filter(
        (b) => bnToEnDigits(b.fy).trim() === normFy && !isSalaryBillRecord(b)
      ),
    [accounts.bills, normFy]
  );

  const sectorBills = useMemo(() => {
    if (!cleanPropCode) return billsInFy;
    return billsInFy.filter((b) => bnToEnDigits(b.code).trim() === cleanPropCode);
  }, [billsInFy, cleanPropCode]);

  const sectorNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of sectors) m.set(bnToEnDigits(s.code).trim(), s.name);
    return m;
  }, [sectors]);

  const [editing, setEditing] = useState<EditableBillState | null>(() => {
    if (!cleanPropCode) return null;
    const initialChain = computeTr21Page2Chain(
      accounts.bills,
      accounts.reg1,
      normFy,
      cleanPropCode
    );
    return buildBlankBillState(normFy, sectors, cleanPropCode, initialChain);
  });
  const [showOldBillsPanel, setShowOldBillsPanel] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const printHostRef = useRef<HTMLDivElement>(null);

  // AI Bill / Voucher OCR Scanner state
  const [billOcrOpen, setBillOcrOpen] = useState(false);
  const [billOcrPages, setBillOcrPages] = useState<
    Array<{ id: string; name: string; dataUrl: string; base64: string; mimeType: string }>
  >([]);
  const [billOcrPrecision, setBillOcrPrecision] = useState<'fast' | 'high'>('fast');
  const [billOcrAppendMode, setBillOcrAppendMode] = useState(true);
  const [billOcrAutoScan, setBillOcrAutoScan] = useState(true);
  const [billOcrPreparing, setBillOcrPreparing] = useState(false);
  const [billOcrRunning, setBillOcrRunning] = useState(false);
  const [billOcrError, setBillOcrError] = useState<string | null>(null);
  const [billOcrSummary, setBillOcrSummary] = useState<string | null>(null);
  const [inAppCamOpen, setInAppCamOpen] = useState(false);
  const billOcrFileInputRef = useRef<HTMLInputElement>(null);
  const billOcrCamInputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!cleanPropCode) return;
    setConfirmDeleteId(null);
    setShowOldBillsPanel(false);
    setBillOcrError(null);
    setBillOcrSummary(null);
    setEditing((prev) => {
      if (prev && bnToEnDigits(prev.code).trim() === cleanPropCode && bnToEnDigits(prev.fy).trim() === normFy) {
        return prev;
      }
      const nextChain = computeTr21Page2Chain(
        accounts.bills,
        accounts.reg1,
        normFy,
        cleanPropCode
      );
      return buildBlankBillState(normFy, sectors, cleanPropCode, nextChain);
    });
  }, [cleanPropCode, normFy, sectors, accounts.bills, accounts.reg1]);

  const openNewBill = (codeOverride?: string) => {
    const targetCode = bnToEnDigits(codeOverride || cleanPropCode || '').trim();
    const nextChain = targetCode
      ? computeTr21Page2Chain(accounts.bills, accounts.reg1, normFy, targetCode)
      : undefined;
    const base = buildBlankBillState(normFy, sectors, targetCode || undefined, nextChain);
    setConfirmDeleteId(null);
    setShowOldBillsPanel(false);
    setBillOcrPages([]);
    setBillOcrError(null);
    setBillOcrSummary(null);
    setEditing(base);
  };

  const openExistingBill = (b: AccountsBill) => {
    setConfirmDeleteId(null);
    setShowOldBillsPanel(false);
    setBillOcrError(null);
    setBillOcrSummary(null);
    setEditing(toEditableBillState(b));
  };

  const executeBillVoucherOcr = async (
    pagesToScan: Array<{ id: string; name: string; dataUrl: string; base64: string; mimeType: string }>,
    appendOverride?: boolean
  ) => {
    if (!editing) return;
    if (pagesToScan.length === 0) {
      setBillOcrError('স্ক্যান করার জন্য বিল বা ভাউচারের অন্তত একটি ছবি বা PDF যুক্ত করুন।');
      return;
    }
    const shouldAppend = appendOverride ?? billOcrAppendMode;
    setBillOcrOpen(true);
    setBillOcrError(null);
    setBillOcrSummary(null);
    setBillOcrRunning(true);
    try {
      const currentSectorName =
        sectorNameByCode.get(bnToEnDigits(editing.code).trim()) || editing.title || '';
      const res = await runAiAccountsBillOcr({
        images: pagesToScan.map((p) => ({ base64: p.base64, mimeType: p.mimeType })),
        sectorCode: editing.code,
        sectorName: currentSectorName,
        officeName: settings.office || db.officer.officeLine1 || db.officer.officerPlace || '',
        precision: billOcrPrecision,
      });

      const parsedItems = (res.items || [])
        .map((it) => {
          const rawQty = Number(it.qty);
          const q = Number.isFinite(rawQty) && rawQty > 0 ? Math.round(rawQty * 100) / 100 : 0;
          const itemMemoNo = String(it.memoNo || res.voucherNo || '').trim();
          const itemMemoDateRaw = String(it.memoDateText || res.voucherDateText || '').trim();
          const itemMemoDate = itemMemoDateRaw ? normalizeAccountsDateStr(itemMemoDateRaw) : '';
          const itemVendorName = String(it.vendorName || res.payeeName || '').trim();
          const itemProductName = String(it.productName || '').trim();
          const itemMemoDesc =
            String(it.memoDesc || '').trim() ||
            buildMemoHeaderLine({
              vendorName: itemVendorName,
              sectorTitle: currentSectorName || editing.title || res.billSubjectSummary,
              memoNo: itemMemoNo,
              memoDate: itemMemoDate,
            });
          const baseDesc = String(it.desc || '').trim();
          const resolvedUnit =
            typeof it.unit === 'string' && it.unit.trim()
              ? it.unit.trim()
              : q > 0 || itemProductName
                ? 'টি'
                : '';
          return {
            desc: baseDesc,
            amtNum: Math.round((Number(it.amt) || 0) * 100) / 100,
            qtyStr: q > 0 ? String(q) : itemProductName ? '1' : '',
            unit: resolvedUnit,
            productName: itemProductName,
            memoNo: itemMemoNo,
            memoDate: itemMemoDate,
            vendorName: itemVendorName,
            memoDesc: itemMemoDesc,
          };
        })
        .filter((it) => it.desc || it.productName || it.amtNum > 0);

      const fallbackAmt = Math.round((Number(res.totalBillAmount) || 0) * 100) / 100;
      const fallbackMemoNo = res.voucherNo?.trim() || '';
      const fallbackMemoDate = res.voucherDateText?.trim()
        ? normalizeAccountsDateStr(res.voucherDateText.trim())
        : '';
      const fallbackVendor = res.payeeName?.trim() || '';
      const finalItems: EditableBillItemState[] =
        parsedItems.length > 0
          ? parsedItems.map((it) => {
              const row: EditableBillItemState = {
                desc: it.desc,
                amt: it.amtNum > 0 ? String(it.amtNum) : '',
                qty: it.qtyStr,
                unit: it.unit,
                productName: it.productName,
                memoNo: it.memoNo,
                memoDate: it.memoDate,
                vendorName: it.vendorName,
                memoDesc: it.memoDesc,
              };
              if (!row.desc && row.productName) {
                row.desc = buildProductRowFormalDesc(row, currentSectorName || editing.title);
              } else if (!row.desc) {
                row.desc = res.billSubjectSummary || `${currentSectorName} বিল বাবদ`;
              }
              return row;
            })
          : fallbackAmt > 0
            ? [
                makeBlankEditableItem({
                  desc: res.billSubjectSummary || `${currentSectorName} বিল বাবদ`,
                  amt: String(fallbackAmt),
                  qty: '1',
                  unit: 'টি',
                  productName: res.billSubjectSummary || currentSectorName || 'দাপ্তরিক পণ্য',
                  memoNo: fallbackMemoNo,
                  memoDate: fallbackMemoDate,
                  vendorName: fallbackVendor,
                  memoDesc: buildMemoHeaderLine({
                    vendorName: fallbackVendor,
                    sectorTitle: currentSectorName,
                    memoNo: fallbackMemoNo,
                    memoDate: fallbackMemoDate,
                  }),
                }),
              ]
            : [];

      if (finalItems.length === 0) {
        const noDataMsg =
          'ভাউচার/বিলের ছবি থেকে টাকার পরিমাণ বা বিবরণ পড়া যায়নি। আরও পরিষ্কার ও সোজা ছবি তুলে আবার চেষ্টা করুন।';
        setBillOcrError(noDataMsg);
        onNotify?.(false, noDataMsg);
        return;
      }

      const scannedItemMemos = finalItems.map((it) => it.memoNo).filter(Boolean);
      const scannedItemVendors = finalItems.map((it) => it.vendorName).filter(Boolean);

      setEditing((prev) => {
        if (!prev) return prev;
        const existingMeaningfulItems = prev.items.filter(
          (it) => it.desc.trim().length > 0 || it.productName.trim().length > 0 || accNum(it.amt) > 0
        );
        const mergedItems =
          shouldAppend && existingMeaningfulItems.length > 0
            ? [...existingMeaningfulItems, ...finalItems]
            : finalItems;

        const mergedVoucher =
          shouldAppend && existingMeaningfulItems.length > 0
            ? mergeUniqueCommaTokens(prev.voucher, [res.voucherNo, ...scannedItemMemos])
            : mergeUniqueCommaTokens('', [res.voucherNo, ...scannedItemMemos]) || prev.voucher;

        const mergedPayee =
          shouldAppend && existingMeaningfulItems.length > 0
            ? mergeUniqueCommaTokens(prev.payee, [res.payeeName, ...scannedItemVendors])
            : mergeUniqueCommaTokens('', [res.payeeName, ...scannedItemVendors]) || prev.payee;

        const nextDraft: EditableBillState = {
          ...prev,
          title:
            prev.title.trim() ||
            sectorNameByCode.get(bnToEnDigits(prev.code).trim()) ||
            res.billSubjectSummary ||
            '',
          voucher: mergedVoucher,
          voucherDate:
            res.voucherDateText?.trim() && (!prev.voucherDate.trim() || !shouldAppend)
              ? normalizeAccountsDateStr(res.voucherDateText.trim())
              : prev.voucherDate,
          payee: mergedPayee,
          tin:
            res.tin?.trim() && (!prev.tin.trim() || !shouldAppend)
              ? res.tin.trim()
              : prev.tin,
          bin:
            res.bin?.trim() && (!prev.bin.trim() || !shouldAppend)
              ? res.bin.trim()
              : prev.bin,
          items: mergedItems,
        };
        return applyTaxForState(nextDraft, false);
      });

      const itemsSum = finalItems.reduce((s, it) => s + accNum(it.amt), 0);
      const displayTotal = itemsSum > 0 ? itemsSum : fallbackAmt;
      const memoCount = new Set(finalItems.map((it) => it.memoNo || it.vendorName || 'memo')).size;
      const summaryParts = [
        `AI স্ক্যান সম্পন্ন!`,
        `${toBnDigits(memoCount)}টি মেমো ও ${toBnDigits(finalItems.length)}টি পণ্য সারি ক্রয় ফরমে যুক্ত হয়েছে`,
        `মোট: ${formatInrZeroBn(displayTotal)}`,
        res.voucherNo ? `মেমো নং: ${toBnDigits(res.voucherNo)}` : '',
        res.payeeName ? `দোকান/প্রাপক: ${res.payeeName}` : '',
      ].filter(Boolean);
      const summaryMsg = `${summaryParts.join(' · ')} — নিচে যাচাই করে "সেভ করুন" চাপুন।`;
      setBillOcrSummary(summaryMsg);
      onNotify?.(
        true,
        `${toBnDigits(finalItems.length)}টি পণ্যসহ (${formatInrZeroBn(displayTotal)}) ক্রয় ফরম ও টি.আর. ফরম-২১ পূরণ হয়েছে।`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'বিল বা ভাউচার স্ক্যান করা যায়নি।';
      setBillOcrError(msg);
      onNotify?.(false, msg);
    } finally {
      setBillOcrRunning(false);
    }
  };

  const handleBillOcrFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setBillOcrOpen(true);
    setBillOcrError(null);
    setBillOcrSummary(null);
    setBillOcrPreparing(true);
    const files = Array.from(fileList).slice(0, 12);
    try {
      const prepared = await Promise.all(
        files.map(async (f, idx) => {
          const opt = await prepareImageForOcr(f, true);
          return {
            id: `bill-ocr-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: f.name || `ভাউচার-${idx + 1}`,
            dataUrl: opt.dataUrl,
            base64: opt.base64,
            mimeType: opt.mimeType,
          };
        })
      );
      const validPrepared = prepared.filter((p) => p.base64.trim().length > 0);
      if (validPrepared.length === 0) {
        setBillOcrError('আপলোড করা ফাইলটি পড়া যায়নি। অনুগ্রহ করে ছবি (JPG/PNG) বা PDF দিন।');
        return;
      }
      const hasExistingItems = Boolean(
        editing?.items.some(
          (it) =>
            it.desc.trim().length > 0 ||
            it.productName.trim().length > 0 ||
            accNum(it.amt) > 0
        )
      );
      const nextPages =
        billOcrAppendMode && hasExistingItems
          ? [...billOcrPages, ...validPrepared].slice(0, 15)
          : validPrepared.slice(0, 15);
      setBillOcrPages(nextPages);
      setBillOcrPreparing(false);
      if (billOcrAutoScan && !billOcrRunning) {
        // Scan ONLY newly added pages when appending to already-scanned memos so earlier memos never duplicate
        const pagesForThisRun = billOcrAppendMode && hasExistingItems ? validPrepared : nextPages;
        await executeBillVoucherOcr(pagesForThisRun, billOcrAppendMode && hasExistingItems);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ছবি লোড করা যায়নি।';
      setBillOcrError(msg);
      onNotify?.(false, msg);
    } finally {
      setBillOcrPreparing(false);
    }
  };

  const applyTaxForState = (state: EditableBillState, force = false): EditableBillState => {
    const numItems: AccountsBillItem[] = state.items.map((it) => ({
      desc: it.desc,
      amt: accNum(it.amt),
    }));
    const numDeds: AccountsBillDeduction[] = state.deds.map((d) => ({
      code: d.code,
      name: d.name,
      amt: accNum(d.amt),
      manual: d.manual,
    }));
    const rate = accounts.taxRates[state.code];
    const updated = applyAutoBillTaxVat(numItems, numDeds, rate, force);
    return {
      ...state,
      deds: updated.map((d) => ({
        code: d.code,
        name: d.name,
        amt: d.amt > 0 ? formatEditableMoneyStr(d.amt) : '',
        manual: Boolean(d.manual),
      })),
    };
  };

  const handleSectorChange = (newCode: string) => {
    if (!editing) return;
    const cleanCode = bnToEnDigits(newCode).trim();
    const oldName = sectorNameByCode.get(editing.code) || '';
    const nextName = sectorNameByCode.get(cleanCode) || '';
    const updatedTitle =
      !editing.title || editing.title === oldName ? nextName : editing.title;
    let nextState: EditableBillState = { ...editing, code: cleanCode, title: updatedTitle };
    if (!editing.id) {
      const c = computeTr21Page2Chain(accounts.bills, accounts.reg1, normFy, cleanCode);
      nextState = {
        ...nextState,
        prev: c.prevBillTot > 0 ? formatEditableMoneyStr(c.prevBillTot) : '',
        extra: c.autoExtra > 0 ? formatEditableMoneyStr(c.autoExtra) : '',
        extraRef: c.autoExtraRef,
        reduce: c.autoReduce > 0 ? formatEditableMoneyStr(c.autoReduce) : '',
        reduceRef: c.autoReduceRef,
      };
    }
    setEditing(applyTaxForState(nextState, false));
  };

  const handleItemChange = (
    idx: number,
    field:
      | 'desc'
      | 'amt'
      | 'qty'
      | 'unit'
      | 'productName'
      | 'memoNo'
      | 'memoDate'
      | 'vendorName'
      | 'memoDesc',
    value: string
  ) => {
    if (!editing) return;
    const nextItems = editing.items.map((it, i) => {
      if (i !== idx) return it;
      const updated = { ...it, [field]: value };
      if (
        field !== 'desc' &&
        updated.productName.trim().length > 0 &&
        (!it.desc.trim() ||
          it.desc === buildProductRowFormalDesc(it, editing.title))
      ) {
        updated.desc = buildProductRowFormalDesc(updated, editing.title);
      }
      return updated;
    });
    let next = { ...editing, items: nextItems };
    if (field === 'amt') {
      next = applyTaxForState(next, false);
    }
    setEditing(next);
  };

  const handleMemoGroupFieldChange = (
    indices: number[],
    field: 'memoNo' | 'memoDate' | 'vendorName' | 'memoDesc',
    value: string
  ) => {
    if (!editing) return;
    const idxSet = new Set(indices);
    const nextItems = editing.items.map((it, i) => {
      if (!idxSet.has(i)) return it;
      const updated: EditableBillItemState = { ...it, [field]: value };
      if (field !== 'memoDesc') {
        const autoWas = buildMemoHeaderLine({
          vendorName: it.vendorName,
          sectorTitle: editing.title,
          memoNo: it.memoNo,
          memoDate: it.memoDate,
        });
        if (!it.memoDesc.trim() || it.memoDesc.trim() === autoWas) {
          updated.memoDesc = buildMemoHeaderLine({
            vendorName: updated.vendorName,
            sectorTitle: editing.title,
            memoNo: updated.memoNo,
            memoDate: updated.memoDate,
          });
        }
      }
      if (updated.productName.trim().length > 0) {
        updated.desc = buildProductRowFormalDesc(updated, editing.title);
      }
      return updated;
    });

    let nextVoucher = editing.voucher;
    let nextPayee = editing.payee;
    if (field === 'memoNo') {
      const allMemos = nextItems.map((it) => it.memoNo.trim()).filter(Boolean);
      if (allMemos.length > 0) {
        nextVoucher = mergeUniqueCommaTokens('', allMemos);
      }
    }
    if (field === 'vendorName') {
      const allVendors = nextItems.map((it) => it.vendorName.trim()).filter(Boolean);
      if (allVendors.length > 0) {
        nextPayee = mergeUniqueCommaTokens('', allVendors);
      }
    }

    setEditing({
      ...editing,
      voucher: nextVoucher,
      payee: nextPayee,
      items: nextItems,
    });
  };

  const handleDedChange = (idx: number, field: 'code' | 'name' | 'amt', value: string) => {
    if (!editing) return;
    const nextDeds = editing.deds.map((d, i) => {
      if (i !== idx) return d;
      if (field === 'amt') return { ...d, amt: value, manual: true };
      return { ...d, [field]: value };
    });
    setEditing({ ...editing, deds: nextDeds });
  };

  const page2Chain = useMemo(() => {
    if (!editing) {
      return {
        prevBillNet: 0,
        autoExtra: 0,
        autoExtraRef: '',
        autoReduce: 0,
        autoReduceRef: '',
        prevBillTot: 0,
        billIndex: 0,
      };
    }
    return computeTr21Page2Chain(accounts.bills, accounts.reg1, normFy, editing.code, editing.id);
  }, [accounts.bills, accounts.reg1, normFy, editing]);

  const billTotals = useMemo(() => {
    if (!editing) return { g: 0, d: 0, p: 0, net: 0, tot: 0, left: 0 };
    return calcBillTotals(
      {
        items: editing.items.map((it) => ({ desc: it.desc, amt: accNum(it.amt) })),
        deds: editing.deds.map((d) => ({ code: d.code, name: d.name, amt: accNum(d.amt) })),
        prev: accNum(editing.prev),
        extra: accNum(editing.extra),
        reduce: accNum(editing.reduce),
        purta: accNum(editing.purta),
      },
      page2Chain.prevBillNet
    );
  }, [editing, page2Chain.prevBillNet]);

  const handleSyncPage2FromRegister = () => {
    if (!editing) return;
    setEditing({
      ...editing,
      prev: page2Chain.prevBillTot > 0 ? formatEditableMoneyStr(page2Chain.prevBillTot) : '',
      extra: page2Chain.autoExtra > 0 ? formatEditableMoneyStr(page2Chain.autoExtra) : '',
      extraRef: page2Chain.autoExtraRef,
      reduce: page2Chain.autoReduce > 0 ? formatEditableMoneyStr(page2Chain.autoReduce) : '',
      reduceRef: page2Chain.autoReduceRef,
    });
    onNotify?.(true, 'রেজিস্টার-১ ও পূর্বের বিল অনুযায়ী ২য় পাতার হিসাব হালনাগাদ হয়েছে।');
  };

  const handleSave = () => {
    if (!editing) return;
    if (!bnToEnDigits(editing.code).trim()) {
      onNotify?.(false, 'অনুগ্রহ করে প্রথমে অর্থনৈতিক খাত নির্বাচন করুন।');
      return;
    }
    const res = onSaveBill({
      id: editing.id,
      fy: normFy,
      code: editing.code,
      title: editing.title,
      token: editing.token,
      tokenDate: editing.tokenDate,
      voucher: editing.voucher,
      voucherDate: editing.voucherDate,
      tin: editing.tin,
      bin: editing.bin,
      payee: editing.payee,
      reward: editing.reward.trim(),
      prev: accNum(editing.prev),
      extra: accNum(editing.extra),
      extraRef: editing.extraRef,
      reduce: accNum(editing.reduce),
      reduceRef: editing.reduceRef,
      purta: accNum(editing.purta),
      items: editing.items.map((it) => {
        const q = accNum(it.qty);
        const cleanUnit = it.unit.trim();
        const cleanProductName = it.productName.trim();
        const cleanMemoNo = it.memoNo.trim();
        const cleanMemoDate = it.memoDate ? normalizeAccountsDateStr(it.memoDate) : '';
        const cleanVendorName = it.vendorName.trim();
        const cleanMemoDesc =
          it.memoDesc.trim() ||
          (cleanProductName
            ? buildMemoHeaderLine({
                vendorName: cleanVendorName,
                sectorTitle: editing.title,
                memoNo: cleanMemoNo,
                memoDate: cleanMemoDate,
              })
            : '');
        const resolvedDesc = cleanProductName
          ? buildProductRowFormalDesc(
              { ...it, memoDesc: cleanMemoDesc, memoDate: cleanMemoDate },
              editing.title
            )
          : it.desc;
        return {
          desc: resolvedDesc,
          amt: accNum(it.amt),
          ...(q > 0 ? { qty: Math.round(q * 100) / 100 } : {}),
          ...(cleanUnit ? { unit: cleanUnit } : {}),
          ...(cleanProductName ? { productName: cleanProductName } : {}),
          ...(cleanMemoNo ? { memoNo: cleanMemoNo } : {}),
          ...(cleanMemoDate ? { memoDate: cleanMemoDate } : {}),
          ...(cleanVendorName ? { vendorName: cleanVendorName } : {}),
          ...(cleanMemoDesc ? { memoDesc: cleanMemoDesc } : {}),
        };
      }),
      deds: editing.deds.map((d) => ({
        code: bnToEnDigits(d.code).trim(),
        name: d.name,
        amt: accNum(d.amt),
        manual: d.manual,
      })),
      withdrawn: editing.withdrawn,
      withdrawDate: editing.withdrawDate,
      withdrawMonth: editing.withdrawMonth,
      ...(editing.stampDeduction !== undefined ? { stampDeduction: editing.stampDeduction } : {}),
      createdAt: editing.createdAt,
    });
    if (res.ok && res.billId) {
      setEditing((prev) => (prev ? { ...prev, id: res.billId } : prev));
    }
    onNotify?.(res.ok, res.ok ? res.message || 'বিল সেভ হয়েছে।' : res.error || 'বিল সেভ হয়নি।');
  };

  const handleConfirmDelete = (billId: string) => {
    const res = onDeleteBill(billId);
    setConfirmDeleteId(null);
    if (res.ok) {
      if (editing?.id === billId) {
        const nextChain = computeTr21Page2Chain(
          accounts.bills.filter((b) => b.id !== billId),
          accounts.reg1.filter((r) => r.billId !== billId),
          normFy,
          cleanPropCode || editing.code
        );
        setEditing(
          cleanPropCode
            ? buildBlankBillState(normFy, sectors, cleanPropCode, nextChain)
            : null
        );
      }
    }
    onNotify?.(res.ok, res.ok ? res.message || 'বিল মুছে ফেলা হয়েছে।' : res.error || 'মুছা যায়নি।');
  };

  const handleDownloadPdf = async () => {
    const host = printHostRef.current;
    if (!host) return;
    const pages = Array.from(host.querySelectorAll<HTMLElement>('.official-a4-page'));
    if (!pages.length) return;
    setIsGeneratingPdf(true);
    try {
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
      for (let i = 0; i < pages.length; i++) {
        const cv = await html2canvas(pages[i], {
          scale: 2.2,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: 794,
          windowWidth: 794,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc, clonedNode) => {
            clonedDoc.documentElement.style.margin = '0';
            clonedDoc.documentElement.style.padding = '0';
            clonedDoc.documentElement.style.width = '794px';
            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.width = '794px';
            clonedDoc.body.style.background = '#ffffff';
            clonedNode.style.margin = '0';
            clonedNode.style.transform = 'none';
            clonedNode.style.boxShadow = 'none';
            clonedDoc.body.replaceChildren(clonedNode);
          },
        });
        if (i > 0) pdf.addPage();
        const imgHeight = Math.min(297, (210 * cv.height) / cv.width);
        pdf.addImage(cv.toDataURL('image/jpeg', 0.96), 'JPEG', 0, 0, 210, imgHeight);
      }
      const fname = `TR-Form-21_${editing?.voucher || 'Bill'}_${normFy}.pdf`.replace(/[^\w\-.]+/g, '_');
      triggerBlobDownload(pdf.output('blob'), fname);
      onNotify?.(true, 'টি.আর. ফরম ২১ পিডিএফ ডাউনলোড হয়েছে।');
    } catch (err) {
      onNotify?.(
        false,
        `পিডিএফ তৈরি হয়নি: ${err instanceof Error ? err.message : 'অজানা ত্রুটি'}`
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // List view when no bill is open
  if (!editing) {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900">
              বিল (টি.আর. ফরম ২১) — অর্থবছর {toBnDigits(normFy)}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => openNewBill()}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 text-xs font-bold text-white shadow-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>নতুন বিল</span>
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          {sectorBills.length === 0 ? (
            <div className="py-10 px-4 text-center text-xs text-slate-500 space-y-2">
              <FileText className="h-8 w-8 mx-auto text-slate-300" />
              <p>এই অর্থবছরে এখনো কোনো টি.আর. ফরম ২১ বিল তৈরি হয়নি।</p>
              <button
                type="button"
                onClick={() => openNewBill()}
                className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-[#E2136E] hover:bg-rose-100 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>নতুন বিল তৈরি করুন</span>
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <th className="py-2.5 px-3 text-left font-bold">ভাউচার / তারিখ</th>
                    <th className="py-2.5 px-3 text-left font-bold">অর্থনৈতিক খাত</th>
                    <th className="py-2.5 px-3 text-right font-bold">মোট (ক)</th>
                    <th className="py-2.5 px-3 text-right font-bold">প্রদেয়</th>
                    <th className="py-2.5 px-3 text-right font-bold">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {sectorBills.map((b) => {
                    const rowTotals = calcBillTotals(b, 0);
                    return (
                    <tr key={b.id} className="hover:bg-rose-50/30">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">
                          {b.voucher ? `ভাউচার: ${toBnDigits(b.voucher)}` : '(ভাউচার নং নেই)'}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {b.voucherDate
                            ? toBnDigits(normalizeAccountsDateStr(b.voucherDate))
                            : b.tokenDate
                              ? toBnDigits(normalizeAccountsDateStr(b.tokenDate))
                              : ''}
                          {b.payee ? ` · ${b.payee}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-[#E2136E]">{toBnDigits(b.code)}</div>
                        <div className="text-[11px] text-slate-600">
                          {sectorNameByCode.get(bnToEnDigits(b.code)) || b.title}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-semibold">
                        {formatInrZeroBn(rowTotals.g)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-emerald-700">
                        {formatInrZeroBn(rowTotals.p)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openExistingBill(b)}
                            className="rounded-lg border border-slate-200 bg-white hover:border-[#E2136E] hover:text-[#E2136E] px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                          >
                            খুলুন
                          </button>
                          {confirmDeleteId === b.id ? (
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(b.id)}
                              className="rounded-lg bg-rose-600 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                            >
                              নিশ্চিত মুছুন
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(b.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 p-1.5 cursor-pointer"
                              aria-label="মুছুন"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Editor + Live Printable TR Form 21
  const taxRate = accounts.taxRates[editing.code];
  const ocDigits = bnToEnDigits(settings.officeId || '').replace(/\D/g, '').slice(0, 7);
  const grossTkPs = moneyTakaPaisaCells(billTotals.g);
  const dedTkPs = moneyTakaPaisaCells(billTotals.d);
  const payTkPs = moneyTakaPaisaCells(billTotals.p);

  const allocRows: Array<{ label: string; v: number }> = [
    { label: '১। শেষ বিলের নিট মোট আনীত', v: page2Chain.prevBillNet },
    {
      label: `২। শেষ বিলের পরে নতুন বরাদ্দ (স্মারক নং ${editing.extraRef || '........'})`,
      v: accNum(editing.extra),
    },
    {
      label: `৩। শেষ বিলের পরে সমর্পণ / সারেন্ডার (স্মারক নং ${editing.reduceRef || '........'})`,
      v: accNum(editing.reduce),
    },
    { label: '৪। নিট মোট (১+২-৩)', v: billTotals.net },
  ];

  const expRows: Array<{ label: string; v: number }> = [
    { label: '১। শেষ বিলের মোট ব্যয় আনীত (+)', v: accNum(editing.prev) },
    { label: '২। বর্তমান বিলের জড়িত টাকা (+)', v: billTotals.g },
    { label: '৩। প্রযোজ্য ক্ষেত্রে (+)', v: accNum(editing.purta) },
    { label: '৪। মোট ব্যয় (১+২+৩)', v: billTotals.tot },
  ];

  const billsForCurrentCode = billsInFy
    .filter((b) => bnToEnDigits(b.code).trim() === bnToEnDigits(editing.code).trim())
    .slice()
    .reverse();

  return (
    <div className="space-y-4">
      {/* Saved bills selector + Dedicated Sector Old Bills Button + Editor Top Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2">
          {!cleanPropCode && (
            <button
              type="button"
              onClick={() => {
                setConfirmDeleteId(null);
                setEditing(null);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>সব বিল</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => openNewBill(editing.code)}
            className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-[#E2136E] cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>নতুন বিল</span>
          </button>
          <button
            type="button"
            onClick={() => setShowOldBillsPanel((v) => !v)}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              showOldBillsPanel
                ? 'border-[#E2136E] bg-[#E2136E] text-white'
                : 'border-indigo-200 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            <span>
              এই খাতের পুরনো বিল ({toBnDigits(billsForCurrentCode.length)}টি)
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setBillOcrOpen((v) => !v);
              setBillOcrError(null);
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
              billOcrOpen
                ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                : 'border-indigo-300 bg-indigo-50 text-indigo-900 hover:bg-indigo-100'
            }`}
          >
            <ScanText className="h-3.5 w-3.5" />
            <span>AI ভাউচার / বিল স্ক্যান</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSave}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer"
          >
            <Save className="h-4 w-4" />
            <span>সেভ করুন (রেজিস্টার-১ আপডেট সহ)</span>
          </button>
          <button
            type="button"
            onClick={() => triggerSafePrint()}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
          >
            <Printer className="h-4 w-4 text-[#E2136E]" />
            <span>প্রিন্ট / PDF</span>
          </button>
          <button
            type="button"
            disabled={isGeneratingPdf}
            onClick={() => void handleDownloadPdf()}
            className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer disabled:opacity-60"
          >
            <Download className="h-4 w-4" />
            <span>{isGeneratingPdf ? 'পিডিএফ তৈরি হচ্ছে...' : 'পিডিএফ ডাউনলোড'}</span>
          </button>
          {editing.id && (
            confirmDeleteId === editing.id ? (
              <button
                type="button"
                onClick={() => handleConfirmDelete(editing.id!)}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Check className="h-3.5 w-3.5" />
                <span>নিশ্চিত মুছুন</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteId(editing.id!)}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-700 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>মুছুন</span>
              </button>
            )
          )}
        </div>
      </div>

      {/* Dedicated Sector Old Bills Browser Panel */}
      {showOldBillsPanel && (
        <div className="no-print rounded-2xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <History className="h-4 w-4 text-indigo-700" />
                <span>
                  খাত {toBnDigits(editing.code)} ({sectorNameByCode.get(editing.code) || editing.title}) — সংরক্ষিত পুরনো বিল সমূহ
                </span>
              </h4>
              <p className="text-[11px] text-slate-600 mt-0.5">
                যেকোনো পুরনো বিলের পাশে “এডিট / খুলুন” চাপলে পুরো টি.আর. ফরম ২১ এডিট করার জন্য ওপেন হবে।
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowOldBillsPanel(false)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              বন্ধ করুন
            </button>
          </div>

          {billsForCurrentCode.length === 0 ? (
            <div className="rounded-xl border border-dashed border-indigo-200 bg-white py-6 px-4 text-center text-slate-500">
              এই খাতে ({toBnDigits(editing.code)}) এখনো কোনো পুরনো বিল সংরক্ষিত নেই।
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                    <th className="py-2 px-3 text-left font-bold">ভাউচার / তারিখ</th>
                    <th className="py-2 px-3 text-left font-bold">প্রাপক ও বিবরণ</th>
                    <th className="py-2 px-3 text-left font-bold">টোকেন ও উত্তোলন</th>
                    <th className="py-2 px-3 text-right font-bold">মোট (ক)</th>
                    <th className="py-2 px-3 text-right font-bold">প্রদেয়</th>
                    <th className="py-2 px-3 text-right font-bold">অ্যাকশন</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {billsForCurrentCode.map((b) => {
                    const rowT = calcBillTotals(b, 0);
                    const isOpened = editing.id === b.id;
                    return (
                      <tr key={b.id} className={isOpened ? 'bg-rose-50/50' : 'hover:bg-slate-50'}>
                        <td className="py-2 px-3">
                          <div className="font-bold text-slate-900">
                            {b.voucher ? `ভাউচার: ${toBnDigits(b.voucher)}` : '(ভাউচার নং নেই)'}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {b.voucherDate ? toBnDigits(normalizeAccountsDateStr(b.voucherDate)) : ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="font-semibold text-slate-800">{b.payee || '—'}</div>
                          <div className="text-[11px] text-slate-500 line-clamp-1">
                            {b.items?.[0]?.desc || ''}
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          {b.withdrawn ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                              উত্তোলিত · টোকেন {toBnDigits(b.token || '-')}
                              {b.withdrawMonth ? ` (${b.withdrawMonth})` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                              অ-উত্তোলিত
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-semibold">
                          {formatInrZeroBn(rowT.g)}
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-[#E2136E]">
                          {formatInrZeroBn(rowT.p)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openExistingBill(b)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-bold text-indigo-900 cursor-pointer"
                            >
                              <Edit3 className="h-3 w-3" />
                              <span>{isOpened ? 'চালু আছে' : 'এডিট / খুলুন'}</span>
                            </button>
                            {confirmDeleteId === b.id ? (
                              <button
                                type="button"
                                onClick={() => handleConfirmDelete(b.id)}
                                className="rounded-lg bg-rose-600 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                              >
                                নিশ্চিত মুছুন
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(b.id)}
                                aria-label="বিল মুছুন"
                                className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 p-1.5 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Form Inputs Card */}
      <div className="no-print rounded-2xl border border-rose-200/80 bg-rose-50/25 p-4 space-y-4 text-xs">
        {/* AI Bill / Voucher Scanner Strip + Expandable Panel */}
        <div
          onPaste={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0) {
              void handleBillOcrFilesSelected(files);
            }
          }}
          className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-3 space-y-2.5"
        >
          <input
            ref={billOcrFileInputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            onChange={(e) => {
              void handleBillOcrFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />
          <input
            ref={billOcrCamInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => {
              void handleBillOcrFilesSelected(e.target.files);
              e.target.value = '';
            }}
            className="hidden"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="font-bold text-indigo-950 flex flex-wrap items-center gap-1.5 text-xs">
                <Wand2 className="h-4 w-4 text-indigo-600 shrink-0" />
                <span>AI ভাউচার / বিল স্ক্যান করে টি.আর. ফরম পূরণ</span>
                <span className="inline-flex items-center rounded-md bg-white border border-indigo-200 px-2 py-0.5 text-[10.5px] font-bold text-[#E2136E]">
                  খাত: {toBnDigits(editing.code)} — {editing.title || sectorNameByCode.get(editing.code) || 'নির্বাচিত'}
                </span>
              </div>
              <p className="text-[10.5px] text-indigo-900/80 mt-0.5 leading-snug">
                পল্লী বিদ্যুৎ বিল, ক্রয় ভাউচার বা ক্যাশ মেমোর ছবি/PDF দিন — বিলের টাকা, বিস্তারিত বাংলা বিবরণ, ভাউচার নং, তারিখ ও প্রাপক স্বয়ংক্রিয়ভাবে টি.আর. ফরমে বসবে।
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={billOcrPreparing || billOcrRunning}
                onClick={() => billOcrFileInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-100/70 disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-bold text-indigo-900 cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
                <span>ছবি / PDF দিন</span>
              </button>
              <button
                type="button"
                disabled={billOcrPreparing || billOcrRunning}
                onClick={() => setInAppCamOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 px-2.5 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer"
              >
                <Camera className="h-3.5 w-3.5" />
                <span>ক্যামেরায় তুলুন</span>
              </button>
              <button
                type="button"
                onClick={() => setBillOcrOpen((v) => !v)}
                className="rounded-lg border border-indigo-200 bg-white hover:bg-slate-50 px-2 py-1.5 text-[10.5px] font-bold text-slate-700 cursor-pointer"
              >
                {billOcrOpen ? 'সংক্ষিপ্ত করুন' : 'অপশন'}
              </button>
            </div>
          </div>

          {(billOcrPreparing || billOcrRunning) && (
            <div className="flex items-center gap-2 rounded-lg border border-indigo-300 bg-white px-3 py-2 text-[11.5px] font-bold text-indigo-800">
              <Loader2 className="h-4 w-4 animate-spin text-indigo-600 shrink-0" />
              <span>
                {billOcrPreparing
                  ? 'ভাউচারের ছবি প্রস্তুত করা হচ্ছে...'
                  : 'AI দিয়ে বিল/ভাউচার পড়ে টি.আর. ফরম-২১ তৈরি করা হচ্ছে...'}
              </span>
            </div>
          )}

          {(billOcrOpen || billOcrPages.length > 0) && (
            <div className="space-y-2.5 pt-1 border-t border-indigo-200/70">
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billOcrAutoScan}
                    onChange={(e) => setBillOcrAutoScan(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>স্বয়ংক্রিয় স্ক্যান</span>
                </label>
                <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={billOcrAppendMode}
                    onChange={(e) => setBillOcrAppendMode(e.target.checked)}
                    className="accent-indigo-600"
                  />
                  <span>আগের ভাউচারগুলোর সাথে নতুন ভাউচার যোগ</span>
                </label>
                <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-[10px] font-bold">
                  <button
                    type="button"
                    onClick={() => setBillOcrPrecision('fast')}
                    className={`rounded px-2 py-0.5 cursor-pointer ${
                      billOcrPrecision === 'fast'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    দ্রুত
                  </button>
                  <button
                    type="button"
                    onClick={() => setBillOcrPrecision('high')}
                    className={`rounded px-2 py-0.5 cursor-pointer ${
                      billOcrPrecision === 'high'
                        ? 'bg-indigo-600 text-white'
                        : 'text-slate-600'
                    }`}
                  >
                    উচ্চ নির্ভুল
                  </button>
                </div>
              </div>

              {billOcrPages.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  {billOcrPages.map((pg, idx) => (
                    <div
                      key={pg.id}
                      className="rounded-lg border border-indigo-200 bg-white p-1 flex items-center gap-1.5 max-w-[155px]"
                    >
                      {pg.mimeType.startsWith('image/') ? (
                        <img
                          src={pg.dataUrl}
                          alt={pg.name}
                          className="h-9 w-9 rounded object-cover shrink-0"
                        />
                      ) : (
                        <span className="h-9 w-9 rounded bg-indigo-100 text-indigo-700 flex items-center justify-center text-[10px] font-bold shrink-0">
                          PDF
                        </span>
                      )}
                      <span className="text-[10px] font-semibold text-slate-700 truncate">
                        ভাউচার {toBnDigits(idx + 1)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setBillOcrPages((prev) => prev.filter((x) => x.id !== pg.id))
                        }
                        className="p-0.5 text-rose-500 hover:text-rose-700 cursor-pointer shrink-0"
                        title="বাদ দিন"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {billOcrPages.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    disabled={billOcrPreparing || billOcrRunning}
                    onClick={() => void executeBillVoucherOcr(billOcrPages, false)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer"
                  >
                    {billOcrRunning ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {billOcrRunning ? 'বিল পড়া হচ্ছে...' : 'সব ছবি থেকে পুনরায় ক্রয় ফরম পূরণ করুন'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBillOcrPages([]);
                      setBillOcrSummary(null);
                      setBillOcrError(null);
                    }}
                    className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                  >
                    ছবি মুছুন
                  </button>
                </div>
              )}
            </div>
          )}

          {billOcrError && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] font-semibold text-rose-800">
              <span>{billOcrError}</span>
              {billOcrPages.length > 0 && !billOcrRunning && (
                <button
                  type="button"
                  onClick={() => void executeBillVoucherOcr(billOcrPages, false)}
                  className="rounded-md bg-rose-600 hover:bg-rose-700 px-2.5 py-1 text-[10.5px] font-bold text-white cursor-pointer shrink-0"
                >
                  পুনরায় চেষ্টা করুন
                </button>
              )}
            </div>
          )}

          {billOcrSummary && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-[11px] font-bold text-emerald-950">
              <span>{billOcrSummary}</span>
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1 rounded-lg bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1 text-[11px] font-bold text-white shadow-xs cursor-pointer shrink-0"
              >
                <Save className="h-3.5 w-3.5" />
                <span>বিল সেভ করুন</span>
              </button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">অর্থনৈতিক খাত</label>
            <select
              value={editing.code}
              onChange={(e) => handleSectorChange(e.target.value)}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
            >
              <option value="">-- অর্থনৈতিক খাত নির্বাচন করুন --</option>
              {sectors.map((s) => (
                <option key={s.code} value={s.code}>
                  {toBnDigits(s.code)} — {s.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">টোকেন নং</label>
            <input
              type="text"
              value={editing.token}
              onChange={(e) => setEditing({ ...editing, token: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">টোকেন তারিখ</label>
            <input
              type="date"
              value={toHtmlDateInputValue(editing.tokenDate)}
              onClick={(e) => triggerDatePicker(e.currentTarget)}
              onChange={(e) => setEditing({ ...editing, tokenDate: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 cursor-pointer"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">ভাউচার নং</label>
            <input
              type="text"
              value={editing.voucher}
              onChange={(e) => setEditing({ ...editing, voucher: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">ভাউচার তারিখ</label>
            <input
              type="date"
              value={toHtmlDateInputValue(editing.voucherDate)}
              onClick={(e) => triggerDatePicker(e.currentTarget)}
              onChange={(e) => setEditing({ ...editing, voucherDate: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 cursor-pointer"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">টিআইএন নং</label>
            <input
              type="text"
              value={editing.tin}
              onChange={(e) => setEditing({ ...editing, tin: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">বিআইএন নং</label>
            <input
              type="text"
              value={editing.bin}
              onChange={(e) => setEditing({ ...editing, bin: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block font-bold text-slate-700 mb-1">
              যার নামে চেক ইস্যু (দফা ৭)
            </label>
            <input
              type="text"
              value={editing.payee}
              onChange={(e) => setEditing({ ...editing, payee: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">পারিতোষিক টাকা (দফা ৬ঘ)</label>
            <input
              type="text"
              inputMode="decimal"
              value={editing.reward}
              onChange={(e) => setEditing({ ...editing, reward: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">খাতের শিরোনাম</label>
            <input
              type="text"
              value={editing.title}
              onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
            />
          </div>
        </div>

        {/* Voucher/Memo-grouped Purchase & Product Rows (ক) */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-bold text-slate-900">
                ক্রয় ফর্ম — মেমো ও পণ্যভিত্তিক সারি (ক)
              </span>
              <p className="text-[10.5px] text-slate-500 mt-0.5">
                প্রতিটি মেমোর অধীনে প্রতিটি পণ্য আলাদা রো ও সেলে (পণ্যের নাম | পরিমাণ | টাকা) থাকবে — সেভ করলেই টি.আর. ফরম-২১ ও ক্রয় রেজিস্টারে বসে যাবে।
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                const tag = `grp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
                setEditing({
                  ...editing,
                  items: [
                    ...editing.items,
                    makeBlankEditableItem({ groupTag: tag }),
                  ],
                });
              }}
              className="rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 font-bold text-indigo-900 cursor-pointer"
            >
              + নতুন মেমো / ভাউচার যোগ
            </button>
          </div>

          <div className="space-y-3">
            {groupEditableItemsByMemo(
              editing.items,
              editing.title || sectorNameByCode.get(editing.code) || ''
            ).map((grp, gIdx, allGroups) => {
              const grpIndices = grp.entries.map((e) => e.index);
              return (
                <div
                  key={grp.groupKey}
                  className="rounded-xl border border-indigo-200/90 bg-slate-50/70 overflow-hidden"
                >
                  {/* Memo / Voucher Group Header */}
                  <div className="bg-indigo-50/90 border-b border-indigo-200/80 p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-indigo-600 text-white px-2 py-0.5 text-[10.5px] font-bold">
                          ভাউচার / মেমো-{toBnDigits(gIdx + 1)}
                        </span>
                        {grp.memoNo && (
                          <span className="text-xs font-bold text-slate-900">
                            নং: {toBnDigits(grp.memoNo)}
                          </span>
                        )}
                        {grp.vendorName && (
                          <span className="text-[11px] font-semibold text-indigo-900">
                            · {grp.vendorName}
                          </span>
                        )}
                        <span className="text-[10.5px] text-slate-600">
                          ({toBnDigits(grp.entries.length)}টি পণ্য)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#E2136E] tabular-nums">
                          মোট: {formatInrZeroBn(grp.totalAmt)}
                        </span>
                        {allGroups.length > 1 && (
                          <button
                            type="button"
                            onClick={() => {
                              const rmSet = new Set(grpIndices);
                              const remaining = editing.items.filter((_, idx) => !rmSet.has(idx));
                              const nextItems =
                                remaining.length > 0 ? remaining : [makeBlankEditableItem()];
                              setEditing(
                                applyTaxForState({ ...editing, items: nextItems }, false)
                              );
                            }}
                            className="rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2 py-0.5 text-[10.5px] font-bold text-rose-700 cursor-pointer"
                          >
                            মেমো বাদ দিন
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                          ভাউচার / মেমো নং
                        </label>
                        <input
                          type="text"
                          value={grp.memoNo}
                          onChange={(e) =>
                            handleMemoGroupFieldChange(grpIndices, 'memoNo', e.target.value)
                          }
                          placeholder="যেমন: ১৩৯৯"
                          className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                          মেমোর তারিখ
                        </label>
                        <input
                          type="date"
                          value={toHtmlDateInputValue(grp.memoDate)}
                          onClick={(e) => triggerDatePicker(e.currentTarget)}
                          onChange={(e) =>
                            handleMemoGroupFieldChange(grpIndices, 'memoDate', e.target.value)
                          }
                          className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-800 cursor-pointer"
                        />
                      </div>
                      <div className="sm:col-span-6">
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                          দোকান / প্রতিষ্ঠানের নাম
                        </label>
                        <input
                          type="text"
                          value={grp.vendorName}
                          onChange={(e) =>
                            handleMemoGroupFieldChange(grpIndices, 'vendorName', e.target.value)
                          }
                          placeholder="যেমন: গ্রীন টেকনোলজি / হাসান ট্রেডার্স"
                          className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold text-slate-900"
                        />
                      </div>
                      <div className="sm:col-span-12">
                        <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                          টি.আর. ফরম বিবরণী লাইন (দোকান ও খাতের বিবরণ)
                        </label>
                        <input
                          type="text"
                          value={grp.memoDesc}
                          onChange={(e) =>
                            handleMemoGroupFieldChange(grpIndices, 'memoDesc', e.target.value)
                          }
                          placeholder="যেমন: অত্র কার্যালয়ের দাপ্তরিক কাজের জন্য ... হতে ... ক্রয় বাবদ (মেমো নং- ..., তাং- ...):"
                          className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Product Rows & Cells Table inside this Memo */}
                  <div className="p-2.5 overflow-x-auto">
                    <table className="w-full border-collapse border border-slate-300 bg-white text-xs">
                      <thead>
                        <tr className="bg-slate-100 text-slate-700 text-[11px]">
                          <th className="border border-slate-300 px-2 py-1.5 text-center w-9">
                            ক্র.
                          </th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left min-w-[160px]">
                            পণ্যের নাম
                          </th>
                          <th className="border border-slate-300 px-2 py-1.5 text-left min-w-[180px]">
                            পরিমাণ (যেমন: ২ টি পেন হোল্ডার)
                          </th>
                          <th className="border border-slate-300 px-2 py-1.5 text-right min-w-[120px]">
                            টাকা (যেমন: ৩০০ টাকা)
                          </th>
                          <th className="border border-slate-300 px-1.5 py-1.5 text-center w-10">
                            বাদ
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {grp.entries.map(({ index: rowIdx, item }, subIdx) => {
                          const qtyPreview = formatProductQtyCell(
                            item.qty,
                            item.unit,
                            item.productName
                          );
                          const hasLegacyOnlyDesc =
                            !item.productName.trim() && item.desc.trim().length > 0;
                          return (
                            <tr key={rowIdx} className="align-top hover:bg-rose-50/20">
                              <td className="border border-slate-300 px-2 py-2 text-center font-bold text-slate-500 tabular-nums">
                                {toBnDigits(subIdx + 1)}
                              </td>
                              <td className="border border-slate-300 p-1.5 space-y-1">
                                <input
                                  type="text"
                                  value={item.productName}
                                  onChange={(e) =>
                                    handleItemChange(rowIdx, 'productName', e.target.value)
                                  }
                                  placeholder="যেমন: পেন হোল্ডার"
                                  className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-slate-900"
                                />
                                {hasLegacyOnlyDesc && (
                                  <textarea
                                    rows={2}
                                    value={item.desc}
                                    onChange={(e) =>
                                      handleItemChange(rowIdx, 'desc', e.target.value)
                                    }
                                    placeholder="পূর্বের বিবরণ..."
                                    className="w-full rounded-lg border border-amber-300 bg-amber-50/40 px-2 py-1 text-[11px] text-slate-700"
                                  />
                                )}
                              </td>
                              <td className="border border-slate-300 p-1.5 space-y-1">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.qty}
                                    onChange={(e) =>
                                      handleItemChange(rowIdx, 'qty', e.target.value)
                                    }
                                    placeholder="২"
                                    className="w-16 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-bold tabular-nums"
                                  />
                                  <input
                                    type="text"
                                    value={item.unit}
                                    onChange={(e) =>
                                      handleItemChange(rowIdx, 'unit', e.target.value)
                                    }
                                    placeholder="টি"
                                    className="w-16 min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-center text-xs font-semibold"
                                  />
                                </div>
                                {item.productName.trim() && (
                                  <div className="text-[10.5px] font-semibold text-indigo-800 px-0.5">
                                    {qtyPreview}
                                  </div>
                                )}
                              </td>
                              <td className="border border-slate-300 p-1.5">
                                <div className="flex items-center gap-1">
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={item.amt}
                                    onChange={(e) =>
                                      handleItemChange(rowIdx, 'amt', e.target.value)
                                    }
                                    placeholder="৩০০"
                                    className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                                  />
                                  <span className="text-[10.5px] font-semibold text-slate-600 shrink-0">
                                    টাকা
                                  </span>
                                </div>
                              </td>
                              <td className="border border-slate-300 p-1.5 text-center">
                                <button
                                  type="button"
                                  disabled={editing.items.length <= 1}
                                  onClick={() => {
                                    if (editing.items.length <= 1) return;
                                    const nextItems = editing.items.filter(
                                      (_, idx) => idx !== rowIdx
                                    );
                                    setEditing(
                                      applyTaxForState(
                                        { ...editing, items: nextItems },
                                        false
                                      )
                                    );
                                  }}
                                  className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 p-1.5 text-rose-700 cursor-pointer"
                                  title="পণ্য সারি বাদ দিন"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const lastInGroup = grp.entries[grp.entries.length - 1];
                          const insertAt = lastInGroup ? lastInGroup.index + 1 : editing.items.length;
                          const newRow = makeBlankEditableItem({
                            memoNo: grp.memoNo,
                            memoDate: grp.memoDate,
                            vendorName: grp.vendorName,
                            memoDesc: grp.memoDesc,
                            unit: 'টি',
                            groupTag: lastInGroup?.item.groupTag,
                          });
                          const nextItems = [
                            ...editing.items.slice(0, insertAt),
                            newRow,
                            ...editing.items.slice(insertAt),
                          ];
                          setEditing({ ...editing, items: nextItems });
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-indigo-600" />
                        <span>এই মেমোতে আরেকটি পণ্য যোগ</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Auto Tax/VAT Rate Bar & Deductions Table */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-slate-600">
              এই খাতের নির্ধারিত হার — আয়কর:{' '}
              <strong className="text-slate-900">
                {taxRate?.tax ? `${toBnDigits(taxRate.tax)}%` : 'সেট নেই'}
              </strong>
              , মূসক:{' '}
              <strong className="text-slate-900">
                {taxRate?.vat ? `${toBnDigits(taxRate.vat)}%` : 'সেট নেই'}
              </strong>{' '}
              (ভগ্নাংশে পরের পূর্ণ সংখ্যা)
            </div>
            <button
              type="button"
              onClick={() => setEditing(applyTaxForState(editing, true))}
              className="inline-flex items-center gap-1 rounded-lg border border-sky-300 bg-sky-50 hover:bg-sky-100 px-2.5 py-1 font-bold text-sky-900 cursor-pointer"
            >
              <Calculator className="h-3.5 w-3.5" />
              <span>মূসক ও আয়কর অটো হিসাব করুন</span>
            </button>
          </div>

          <div className="grid grid-cols-1 gap-1.5">
            {editing.deds.map((d, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                <div className="col-span-3">
                  <input
                    type="text"
                    value={d.code}
                    onChange={(e) => handleDedChange(idx, 'code', e.target.value)}
                    placeholder="কোড"
                    className="w-full min-h-[34px] rounded-lg border border-slate-300 px-2 py-1 text-center"
                  />
                </div>
                <div className="col-span-6">
                  <input
                    type="text"
                    value={d.name}
                    onChange={(e) => handleDedChange(idx, 'name', e.target.value)}
                    placeholder="কর্তন খাতের নাম"
                    className="w-full min-h-[34px] rounded-lg border border-slate-300 px-2 py-1"
                  />
                </div>
                <div className="col-span-3">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={d.amt}
                    onChange={(e) => handleDedChange(idx, 'amt', e.target.value)}
                    placeholder="টাকা"
                    className="w-full min-h-[34px] rounded-lg border border-slate-300 px-2 py-1 text-right font-bold tabular-nums"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Page 2 Sequential Formula Adjustments */}
        <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-800">
              ২য় পাতার হিসাব (শেষ বিলের নিট আনীত:{' '}
              <span className="text-[#E2136E] tabular-nums">
                {formatInrZeroBn(page2Chain.prevBillNet)}
              </span>
              )
            </div>
            <button
              type="button"
              onClick={handleSyncPage2FromRegister}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3 text-[#E2136E]" />
              <span>রেজিস্টার ও শেষ বিল থেকে পুনঃগণনা</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                শেষ বিলের মোট ব্যয় আনীত (ডান ১)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={editing.prev}
                onChange={(e) => setEditing({ ...editing, prev: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                শেষ বিলের পরে নতুন বরাদ্দ (বাম ২)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={editing.extra}
                onChange={(e) => setEditing({ ...editing, extra: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">নতুন বরাদ্দ স্মারক নং</label>
              <input
                type="text"
                value={editing.extraRef}
                onChange={(e) => setEditing({ ...editing, extraRef: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                শেষ বিলের পরে সারেন্ডার (বাম ৩)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={editing.reduce}
                onChange={(e) => setEditing({ ...editing, reduce: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">সারেন্ডার স্মারক নং</label>
              <input
                type="text"
                value={editing.reduceRef}
                onChange={(e) => setEditing({ ...editing, reduceRef: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">প্রযোজ্য ক্ষেত্রে (ডান ৩)</label>
              <input
                type="text"
                inputMode="decimal"
                value={editing.purta}
                onChange={(e) => setEditing({ ...editing, purta: e.target.value })}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 tabular-nums"
              />
            </div>
          </div>
        </div>

        {/* Live Totals Banner */}
        <div
          className={`rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 ${
            billTotals.left < 0
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
          }`}
        >
          <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            <span>
              মোট (ক): <strong>{formatInrZeroBn(billTotals.g)}</strong>
            </span>
            <span>
              কর্তন (খ): <strong>{formatInrZeroBn(billTotals.d)}</strong>
            </span>
            <span>
              প্রদেয়: <strong className="text-[#E2136E]">{formatInrZeroBn(billTotals.p)}</strong>
            </span>
            <span>
              {takaInWordsBn(billTotals.p)}
            </span>
          </div>
          <div className="font-bold flex items-center gap-1.5">
            {billTotals.left < 0 && <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />}
            <span>
              {billTotals.left < 0
                ? `সতর্কতা: বরাদ্দের চেয়ে ${formatInrPlainBn(Math.abs(billTotals.left))}/- বেশি!`
                : `খাতে অবশিষ্ট: ${formatInrZeroBn(billTotals.left)}`}
            </span>
          </div>
        </div>
      </div>

      {/* Printable Official 2-Page TR Form 21 */}
      <ReportZoomFrame
        naturalWidthPx={794}
        zoomPct={FIXED_REPORT_ZOOM_PCT}
        scrollClassName="official-print-scroll-wrap bg-slate-200/80 rounded-2xl p-2 sm:p-4 overflow-x-auto"
      >
        <div
          ref={printHostRef}
          className="official-print-pages-host flex flex-col items-center gap-5 min-w-[210mm]"
        >
          {/* PAGE 1 */}
          <div className="official-a4-page official-a4-page--portrait bg-white w-[210mm] min-h-[296.8mm] px-[10.5mm] py-[7mm] text-black flex flex-col text-[12px] leading-[1.45] shadow-md">
            {db.officer?.showLogosInReports !== false &&
            (db.officer?.leftLogoUrl || db.officer?.rightLogoUrl) ? (
              <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-1">
                <div className="text-center leading-tight">
                  <div className="text-[11px]">টি. আর. ফরম নং ২১ (এস, আর ১৮৩ দ্রষ্টব্য)</div>
                  <div className="text-[19px] font-semibold">
                    ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল
                  </div>
                </div>
              </OfficialDualLogoHeader>
            ) : (
              <div className="relative text-center min-h-[38px]">
                <div className="absolute left-0 top-0 text-left text-[11.5px] leading-[1.25]">
                  টি. আর. ফরম নং ২১
                  <br />
                  (এস, আর ১৮৩ দ্রষ্টব্য)
                </div>
                <div className="text-[19px] font-semibold px-[140px]">
                  ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল
                </div>
              </div>
            )}

            <div className="text-center mt-1">
              দপ্তর{' '}
              <span className="inline-block border-b border-dotted border-black px-2 min-w-[300px] text-center">
                {settings.office}
              </span>
            </div>

            <div className="flex justify-between items-center mt-2.5 whitespace-nowrap gap-2">
              <span className="inline-flex items-center">
                প্রাতিষ্ঠানিক/ অপারেশন কোড *{' '}
                <span className="inline-flex ml-1.5">
                  {Array.from({ length: 7 }, (_, i) => (
                    <span
                      key={i}
                      className="inline-block w-[22px] h-[22px] border border-black border-l-0 first:border-l text-center leading-[20px] font-bold"
                    >
                      {ocDigits[i] ? toBnDigits(ocDigits[i]) : ''}
                    </span>
                  ))}
                </span>
              </span>
              <span>
                টোকেন নং{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[100px] text-center">
                  {toBnDigits(editing.token)}
                </span>{' '}
                তারিখ{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[95px] text-center">
                  {toBnDigits(normalizeAccountsDateStr(editing.tokenDate))}
                </span>
              </span>
            </div>

            <div className="flex justify-between items-center mt-2 whitespace-nowrap gap-2">
              <span>
                ভাউচার নং{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[90px] text-center">
                  {toBnDigits(editing.voucher)}
                </span>
              </span>
              <span>
                তারিখ{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[85px] text-center">
                  {toBnDigits(normalizeAccountsDateStr(editing.voucherDate))}
                </span>
              </span>
              <span>
                টিআইএন নং{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[100px] text-center">
                  {toBnDigits(editing.tin)}
                </span>
              </span>
              <span>
                বিআইএন নং{' '}
                <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[90px] text-center">
                  {toBnDigits(editing.bin)}
                </span>
              </span>
            </div>

            {/* Main Bill Table */}
            <table className="w-full border-collapse border border-black mt-2 flex-1">
              <thead>
                <tr className="text-center font-semibold">
                  <th className="border border-black py-1 px-1.5 w-[21.3%]">অর্থনৈতিক কোড</th>
                  <th className="border border-black py-1 px-1.5 w-[45.5%]">বিবরণ</th>
                  <th className="border border-black py-1 px-1.5 w-[25.4%]">টাকার পরিমাণ</th>
                  <th className="border border-black py-1 px-1.5 w-[7.8%]">পয়সা</th>
                </tr>
              </thead>
              <tbody>
                <tr className="align-top">
                  <td className="border-r border-black px-1.5 py-1 text-center">
                    {toBnDigits(editing.code)}
                  </td>
                  <td className="border-r border-black px-1.5 py-1 font-bold">
                    {editing.title}
                  </td>
                  <td className="border-r border-black px-1.5 py-1" />
                  <td className="px-1.5 py-1" />
                </tr>
                {groupEditableItemsByMemo(
                  editing.items,
                  editing.title || sectorNameByCode.get(editing.code) || ''
                ).map((grp) => {
                  const hasStructuredProducts = grp.entries.some(
                    (e) => e.item.productName.trim().length > 0
                  );
                  if (!hasStructuredProducts) {
                    return grp.entries.map(({ index: rowIdx, item }) => {
                      const [tk, ps] = moneyTakaPaisaCells(accNum(item.amt));
                      return (
                        <tr key={rowIdx} className="align-top">
                          <td className="border-r border-black px-1.5 py-0.5" />
                          <td className="border-r border-black px-1.5 py-0.5 whitespace-pre-wrap">
                            {item.desc}
                          </td>
                          <td className="border-r border-black px-1.5 py-0.5 text-right tabular-nums">
                            {tk}
                          </td>
                          <td className="px-1.5 py-0.5 text-right tabular-nums">{ps}</td>
                        </tr>
                      );
                    });
                  }

                  const [memoTk, memoPs] = moneyTakaPaisaCells(grp.totalAmt);
                  const headerLine =
                    grp.memoDesc.trim() ||
                    buildMemoHeaderLine({
                      vendorName: grp.vendorName,
                      sectorTitle: editing.title || sectorNameByCode.get(editing.code) || '',
                      memoNo: grp.memoNo,
                      memoDate: grp.memoDate,
                    });
                  const printableEntries = grp.entries.filter(
                    (e) =>
                      e.item.productName.trim() ||
                      e.item.desc.trim() ||
                      accNum(e.item.amt) > 0
                  );

                  return (
                    <tr key={grp.groupKey} className="align-top">
                      <td className="border-r border-black px-1.5 py-1" />
                      <td className="border-r border-black px-1.5 py-1">
                        <div className="mb-1 text-[11px] leading-[1.35] font-medium">
                          {headerLine}
                        </div>
                        {printableEntries.length > 0 && (
                          <table className="w-full border-collapse border border-black text-[10.5px] mb-1">
                            <thead>
                              <tr className="bg-slate-100/80 font-bold">
                                <th className="border border-black px-1.5 py-0.5 text-left w-[38%]">
                                  পণ্যের নাম
                                </th>
                                <th className="border border-black px-1.5 py-0.5 text-left w-[38%]">
                                  পরিমাণ
                                </th>
                                <th className="border border-black px-1.5 py-0.5 text-right w-[24%]">
                                  টাকা
                                </th>
                              </tr>
                            </thead>
                            <tbody>
                              {printableEntries.map(({ index: rowIdx, item }) => {
                                const rowAmt = accNum(item.amt);
                                const pName = item.productName.trim() || item.desc.trim() || '—';
                                const qtyLabel = formatProductQtyCell(
                                  item.qty,
                                  item.unit,
                                  item.productName.trim() || pName
                                );
                                return (
                                  <tr key={rowIdx}>
                                    <td className="border border-black px-1.5 py-0.5 font-semibold">
                                      {pName}
                                    </td>
                                    <td className="border border-black px-1.5 py-0.5">
                                      {qtyLabel}
                                    </td>
                                    <td className="border border-black px-1.5 py-0.5 text-right tabular-nums">
                                      {rowAmt > 0 ? `${formatInrPlainBn(rowAmt)} টাকা` : '—'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        )}
                      </td>
                      <td className="border-r border-black px-1.5 py-1 text-right align-top tabular-nums font-semibold">
                        {memoTk}
                      </td>
                      <td className="px-1.5 py-1 text-right align-top tabular-nums font-semibold">
                        {memoPs}
                      </td>
                    </tr>
                  );
                })}
                {/* Spacer row so table fills nicely */}
                <tr className="h-[110px]">
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td className="border-r border-black" />
                  <td />
                </tr>

                <tr className="border-t border-black font-bold">
                  <td colSpan={2} className="border-r border-black px-2 py-1 text-right">
                    মোট টাকা (ক)
                  </td>
                  <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                    {grossTkPs[0]}
                  </td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{grossTkPs[1]}</td>
                </tr>

                <tr className="border-t border-black">
                  <td colSpan={4} className="px-2 py-1 font-bold">
                    কর্তন ও পরিশোধ
                  </td>
                </tr>

                {editing.deds.map((d, i) => {
                  const amt = accNum(d.amt);
                  const [tk, ps] = moneyTakaPaisaCells(amt);
                  return (
                    <tr key={i} className="border-t border-black">
                      <td className="border-r border-black p-0">
                        <div className="flex items-stretch min-h-[22px]">
                          <span className="w-[22%] border-r border-black flex items-center justify-center">
                            <span className="inline-block w-[12px] h-[12px] border border-black text-[10px] leading-[10px] text-center">
                              {amt > 0 ? '✓' : ''}
                            </span>
                          </span>
                          <span className="flex-1 text-center py-0.5 px-1">
                            {d.code ? toBnDigits(d.code) : ''}
                          </span>
                        </div>
                      </td>
                      <td className="border-r border-black px-1.5 py-0.5">{d.name}</td>
                      <td className="border-r border-black px-1.5 py-0.5 text-right tabular-nums">
                        {tk}
                      </td>
                      <td className="px-1.5 py-0.5 text-right tabular-nums">{ps}</td>
                    </tr>
                  );
                })}

                <tr className="border-t border-black font-bold">
                  <td colSpan={2} className="border-r border-black px-2 py-1 text-right">
                    কর্তন ও পরিশোধ বাবদ মোট আদায় (খ)
                  </td>
                  <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                    {dedTkPs[0]}
                  </td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{dedTkPs[1]}</td>
                </tr>

                <tr className="border-t border-black font-bold">
                  <td className="border-r border-black p-0">
                    <div className="flex items-stretch min-h-[22px]">
                      <span className="w-[22%] border-r border-black flex items-center justify-center">
                        <span className="inline-block w-[12px] h-[12px] border border-black text-[10px] leading-[10px] text-center">
                          {billTotals.p > 0 ? '✓' : ''}
                        </span>
                      </span>
                      <span className="flex-1 text-center py-0.5 px-1">
                        {toBnDigits('8172108')}
                      </span>
                    </div>
                  </td>
                  <td className="border-r border-black px-1.5 py-1">প্রদেয় বিল (ক-খ)</td>
                  <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                    {payTkPs[0]}
                  </td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{payTkPs[1]}</td>
                </tr>

                <tr className="border-t border-black">
                  <td colSpan={4} className="px-2 py-1">
                    <strong>টাকা (কথায়):</strong> {takaInWordsBn(billTotals.p)}
                  </td>
                </tr>
              </tbody>
            </table>

            {/* Page 1 Certificates */}
            <div className="mt-2 space-y-1 text-[11px] leading-[1.45] text-justify">
              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">১।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে, জনস্বার্থে এই ব্যয় অপরিহার্য ছিল। আমি আরও প্রত্যয়ন করছি যে,
                  আমার জানা ও বিশ্বাস মতে, এই বিলে উল্লেখিত প্রদত্ত অর্থ নিম্নবর্ণিত ক্ষেত্র ব্যতীত প্রকৃত
                  প্রাপককে প্রদান করা হয়েছে, তবে স্থায়ী অগ্রিমের টাকা অপেক্ষা দায় বেশি হওয়ায়, অবশিষ্ট
                  পাওনা এই বিলে দাবিকৃত টাকা প্রাপ্তির পর প্রদান করা হবে। আমি যথাসম্ভব সকল ভাউচার
                  গ্রহণ করেছি এবং সেগুলো এমনভাবে বাতিল করা হয়েছে যেন পুনরায় ব্যবহার করা না যায়।
                  ২৫ টাকার সকল ঊর্ধ্বের ভাউচারসমূহ এমনভাবে সংরক্ষণ করা হয়েছে, যেন প্রয়োজনমত ৩
                  বৎসরের মধ্যে এগুলো পেশ করা যায়। সকল পূর্ত কর্মের বিল এর সঙ্গে সংযুক্ত করা হলো।
                </div>
              </div>
              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">২।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে, যে সকল দ্রব্যের জন্য স্টোর অ্যাকাউন্টস সংরক্ষণ করা হয় সে সব
                  দ্রব্যাদি স্টক রেজিস্টারে অন্তর্ভুক্ত করা হয়েছে।
                </div>
              </div>
              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">৩।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে, যে সব দ্রব্যাদি ক্রয়ের বিল পেশ করা হয়েছে, সে সব দ্রব্যের পরিমাণ
                  সঠিক গুণগতমান ভাল, যে দরে ক্রয় করা হয়েছে, তা বাজার দরের অধিক নয়, এবং কার্যাদেশ বা
                  চালান (ইনভয়েস)-এর যথাস্থানে লিপিবদ্ধ করা হয়েছে, যাতে একই দ্রব্যের জন্য দ্বিতীয়বার
                  (ডুপ্লিকেট) অর্থ প্রদান এড়ানো যায়।
                </div>
              </div>
            </div>

            <div className="text-right text-[11px] mt-1">[অপর পৃষ্ঠা দ্রষ্টব্য]</div>

            <div className="mt-auto pt-1 text-[10px] leading-[1.35]">
              <div className="border-t border-black w-[36%] mb-1" />
              <em>
                * প্রতিষ্ঠানের ক্ষেত্রে ০৬ ডিজিট এবং বিশেষ কার্যক্রম/ প্রজেক্ট/ স্কিম -এর ক্ষেত্রে সাত (০৭)
                ডিজিটের কোড ব্যবহার করতে হবে।
              </em>
              <br />
              <em>
                <strong>বি: দ্র:-</strong> ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল দাখিলের ক্ষেত্রে একটি
                নির্দিষ্ট অর্থনৈতিক কোডে অর্থ দাবি করতে হবে।
              </em>
            </div>
          </div>

          {/* PAGE 2 */}
          <div className="official-a4-page official-a4-page--portrait bg-white w-[210mm] min-h-[296.8mm] px-[10.5mm] py-[7mm] text-black flex flex-col text-[12px] leading-[1.45] shadow-md">
            <div className="text-center text-[14px] mb-1">২</div>

            <div className="space-y-1.5 text-[11.5px] leading-[1.5]">
              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">৪।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে-
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(ক)</span>
                    <div>
                      এই বিলে দাবিকৃত প্রকৃত পরিবহণ ভাড়া দেওয়া হয়েছে এবং এটি অপরিহার্য ছিল এবং ভাড়ার
                      হার প্রচলিত যানবাহন ভাড়ার হারের মধ্যেই; এবং
                    </div>
                  </div>
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(খ)</span>
                    <div>
                      সংশ্লিষ্ট সরকারি কর্মচারী সাধারণ বিধিবলে এই ভ্রমণের জন্য ব্যয় প্রাপ্য হন না, এবং
                      এর অতিরিক্ত কোন বিশেষ পারিশ্রমিক, এই দায়িত্ব পালনের জন্য প্রাপ্য হবেন না।
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">৫।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে, যে সকল অধস্তন কর্মচারীর বেতন এই বিলে দাবি করা হয়েছে তারা ঐ
                  সময়ে প্রকৃতই সরকারি কাজে নিয়োজিত ছিলেন (এস, আর, ১৭১)।
                </div>
              </div>

              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">৬।</span>
                <div>
                  প্রত্যয়ন করা যাচ্ছে যে-
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(ক)</span>
                    <div>মনিহারি দ্রব্য বা স্ট্যাম্প বাবদ ২০ টাকার অধিক কোন ক্রয় স্থানীয়ভাবে হয়নি।</div>
                  </div>
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(খ)</span>
                    <div>ব্যক্তিগত কাজে ব্যবহৃত তাঁবু বহনের কোন ব্যয় এই বিলে অন্তর্ভুক্ত হয়নি।</div>
                  </div>
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(গ)</span>
                    <div>আবাসিক ভবনে ব্যবহৃত কোন বিদ্যুৎ বাবদ ব্যয় এই বিলে অন্তর্ভুক্ত হয়নি।</div>
                  </div>
                  <div className="flex gap-1.5 ml-3 mt-0.5">
                    <span className="w-6 shrink-0">(ঘ)</span>
                    <div>
                      এই বৎসরে প্রসেস প্রদত্ত পারিতোষিক টাকা{' '}
                      <span className="inline-block border-b border-dotted border-black px-2 min-w-[140px] text-center">
                        {editing.reward ? toBnDigits(editing.reward) : ''}
                      </span>{' '}
                      (যা গত ৩ বৎসরের জরিমানা বাবদ প্রাপ্ত গড় টাকার সামান্য অধিক হবে না)।
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex gap-1.5">
                <span className="w-5 shrink-0">৭।</span>
                <div>
                  যার নামে চেক ইস্যু করা হবে (প্রযোজ্য ক্ষেত্রে){' '}
                  <span className="inline-block border-b border-dotted border-black px-2 min-w-[330px] text-center font-bold">
                    {editing.payee}
                  </span>
                </div>
              </div>
            </div>

            {/* Signatory Grid */}
            <div className="grid grid-cols-2 gap-x-8 my-3 ml-3 text-[11.5px] leading-[24px]">
              <div>
                <div>* নিয়ন্ত্রণকারী/প্রতিস্বাক্ষরকারী কর্মকর্তার স্বাক্ষর</div>
                <div className="border-b border-dotted border-black h-4 w-[90%] mb-1" />
                <div>
                  নাম <span className="inline-block border-b border-dotted border-black w-[210px]" />
                </div>
                <div>
                  পদবী <span className="inline-block border-b border-dotted border-black w-[210px]" />
                </div>
                <div className="mt-2">সিল</div>
                <div>
                  স্থান <span className="inline-block border-b border-dotted border-black w-[210px]" />
                </div>
                <div>
                  তারিখ <span className="inline-block border-b border-dotted border-black w-[195px]" />
                </div>
              </div>

              <div>
                <div>
                  বুঝে পেয়েছি{' '}
                  <span className="inline-block border-b border-dotted border-black w-[220px]" />
                </div>
                <div>
                  আয়ন কর্মকর্তার স্বাক্ষর{' '}
                  <span className="inline-block border-b border-dotted border-black w-[170px]" />
                </div>
                <div>
                  নাম{' '}
                  <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                    {settings.signName}
                  </span>
                </div>
                <div>
                  পদবী{' '}
                  <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                    {settings.signDesig}
                  </span>
                </div>
                <div className="mt-2">সিল</div>
                <div>
                  স্থান{' '}
                  <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                    {settings.signPlace}
                  </span>
                </div>
                <div>
                  তারিখ <span className="inline-block border-b border-dotted border-black w-[200px]" />
                </div>
              </div>
            </div>

            {/* Allocation vs Expenditure Small Tables */}
            <div className="grid grid-cols-2 gap-6 mt-1 text-[11.5px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[58%]">
                      বরাদ্দের হিসাব
                    </th>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[28%]">
                      টাকা
                    </th>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[14%]">
                      পয়সা
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {allocRows.map((row, idx) => {
                    const [tk, ps] = moneyTakaPaisaCells(row.v);
                    return (
                      <tr key={idx}>
                        <td className="border border-black px-1.5 py-1">{row.label}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                          {tk}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                          {ps}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[58%]">
                      ব্যয়ের হিসাব
                    </th>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[28%]">
                      টাকা
                    </th>
                    <th className="border border-black px-1.5 py-1 text-center font-normal w-[14%]">
                      পয়সা
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {expRows.map((row, idx) => {
                    const [tk, ps] = moneyTakaPaisaCells(row.v);
                    return (
                      <tr key={idx}>
                        <td className="border border-black px-1.5 py-1">{row.label}</td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                          {tk}
                        </td>
                        <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                          {ps}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="border-t border-black my-3" />

            <div className="text-center text-[13.5px] font-semibold mb-1">
              হিসাবরক্ষণ অফিসে ব্যবহারের জন্য
            </div>

            <div className="whitespace-nowrap mb-1.5">
              প্রদানের জন্য পাস করা হল, টাকা{' '}
              <span className="inline-block border-b border-dotted border-black w-[210px]" /> কথায়{' '}
              <span className="inline-block border-b border-dotted border-black w-[260px]" />
            </div>

            <div className="grid grid-cols-3 gap-5 mt-2 text-[11.5px] leading-[22px]">
              <div>
                <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
                <div>অডিটর (স্বাক্ষর)</div>
                <div>
                  নাম <span className="inline-block border-b border-dotted border-black w-[140px]" />
                </div>
                <div>
                  তাং <span className="inline-block border-b border-dotted border-black w-[125px]" />
                </div>
                <div>সিল</div>
              </div>
              <div>
                <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
                <div>সুপার (স্বাক্ষর)</div>
                <div>
                  নাম <span className="inline-block border-b border-dotted border-black w-[140px]" />
                </div>
                <div>
                  তাং <span className="inline-block border-b border-dotted border-black w-[140px]" />
                </div>
                <div>সিল</div>
                <div className="mt-2">
                  চেক নং <span className="inline-block border-b border-dotted border-black w-[160px]" />
                </div>
              </div>
              <div>
                <div>নিরীক্ষা ও হিসাবরক্ষণ অফিসার (স্বাক্ষর)</div>
                <div>
                  নাম <span className="inline-block border-b border-dotted border-black w-[160px]" />
                </div>
                <div>
                  তাং <span className="inline-block border-b border-dotted border-black w-[160px]" />
                </div>
                <div>
                  সিল <span className="inline-block border-b border-dotted border-black w-[140px]" />
                </div>
                <div className="mt-2">
                  তারিখ <span className="inline-block border-b border-dotted border-black w-[140px]" />
                </div>
                <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
                <div>চেক প্রদানকারীর স্বাক্ষর</div>
                <div>
                  নাম <span className="inline-block border-b border-dotted border-black w-[180px]" />
                </div>
                <div>
                  তাং <span className="inline-block border-b border-dotted border-black w-[145px]" />
                </div>
                <div>সিল</div>
              </div>
            </div>

            <div className="mt-auto text-[10px] leading-[1.35]">
              <div className="border-t border-black w-[36%] mb-1" />
              * কেবলমাত্র প্রযোজ্য ক্ষেত্রে
              <br />
              বি: দ্র:- এটি স্পষ্টভাবে স্মরণ রাখতে হবে যে, বরাদ্দের অতিরিক্ত ব্যয়ের জন্য আয়ন কর্মকর্তা
              ব্যক্তিগতভাবে দায়ী থাকবেন। বরাদ্দের অতিরিক্ত ব্যয়ের বিপরীতে যদি তিনি অতিরিক্ত বরাদ্দ মঞ্জুর
              করতে না পারেন, তবে অতিরিক্ত ব্যয়িত অর্থ তাঁর ব্যক্তিগত ভাতাদি হতে আদায় করা হবে।
            </div>
          </div>
        </div>
      </ReportZoomFrame>

      <InAppCameraModal
        open={inAppCamOpen}
        title="বিল / ভাউচার ক্যামেরা স্ক্যান"
        subtitle="বিদ্যুৎ বিল বা ভাউচারের ছবি তুলুন — স্বয়ংক্রিয়ভাবে টি.আর. ফরম-২১ পূরণ হবে"
        maxPages={10}
        onClose={() => setInAppCamOpen(false)}
        onConfirmFiles={(files) => {
          void handleBillOcrFilesSelected(files);
        }}
        onFallbackNativeCamera={() => billOcrCamInputRef.current?.click()}
        onFallbackGallery={() => billOcrFileInputRef.current?.click()}
      />
    </div>
  );
};
