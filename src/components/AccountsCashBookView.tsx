import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  BookOpen,
  Download,
  Edit3,
  Plus,
  Printer,
  Save,
  SlidersHorizontal,
  Stamp,
  Trash2,
  X,
} from 'lucide-react';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import { useUnsignedReport } from '../shared/unsignedReportContext';
import type {
  AccountsBill,
  AccountsCashBookEntry,
  AccountsPayMasterEntry,
  AccountsSalaryRow,
  AllocationDatabase,
} from '../types/allocation';
import {
  ACCOUNTS_MONTHS,
  SAL_CODES,
  SAL_CODE_SET,
  accNum,
  buildNotesPrefixMap,
  calcBillTotals,
  detectAccountsMonthFromDate,
  ensureAccountsData,
  formatInrZeroBn,
  isSalaryBillRecord,
  k2,
  mxYear,
  normalizeAccountsMonthName,
  resolveAccountsBillMonth,
  resolveBillSalaryBreakdown,
} from '../shared/accountsEngine';
import {
  bnToEnDigits,
  normalizeAccountsDateStr,
  toBnDigits,
  toHtmlDateInputValue,
  toIsoDateStr,
  triggerDatePicker,
  uid,
} from '../shared/bnUtils';
import { triggerBlobDownload, triggerSafePrint } from '../shared/downloadUtils';
import {
  buildPreOctSalaryRoster,
  buildSalaryEmployeeRoster,
  distributeSalaryCodesAcrossRoster,
  getEffectivePayMasterForFy,
  isOldBasicSalaryMonth as isOldBasicMonth,
  normBnSalaryText as normBnText,
  normalizeFyKey,
  parseOldBasicMapFromNotes,
  resolveAuthoritativeSalaryEntries,
  selectSalaryRosterForBill,
  splitExactByCents,
  stripBnSalaryHonorifics as stripBnHonorifics,
  type ResolvedSalaryOfficer,
  type SalaryCodeInputItem,
} from '../shared/salaryBillDistribution';

type ActionResult = { ok: boolean; message?: string; error?: string };

interface CashBookRowView {
  id: string;
  receiptGroupId?: string;
  receiptRowSpan?: number;
  hideReceiptCell?: boolean;
  source: 'bill' | 'manual';
  sortIso: string;
  tokenSortNum: number;
  voucherSortNum: number;
  empSortIdx: number;
  createdAtSort: string;
  seq: number;
  monthName?: string;
  date: string;
  particularsReceipt: string;
  particularsReceiptLines?: string[];
  col3: number;
  col4: number;
  col5: number;
  col6: number;
  particularsPayment: string;
  particularsPaymentLines?: string[];
  col8: number;
  col9: number;
  col10: number;
  col11: number;
  remark: string;
  stampAmt?: number;
  manualEntry?: AccountsCashBookEntry;
  billRef?: AccountsBill;
}

function parseLeadingNum(raw: string | undefined): number {
  const digits = bnToEnDigits(String(raw || '')).replace(/[^\d]/g, '');
  return digits ? Number(digits) : Number.MAX_SAFE_INTEGER;
}

function monthEndIsoForFy(fyKey: string, monthName: string): string {
  const idx = ACCOUNTS_MONTHS.indexOf(monthName as (typeof ACCOUNTS_MONTHS)[number]);
  if (idx < 0) return '';
  const yr = Number(mxYear(fyKey, monthName));
  if (!Number.isFinite(yr) || yr < 1900) return '';
  const calMonth = idx < 6 ? idx + 7 : idx - 5; // July(0)->7 .. Dec(5)->12, Jan(6)->1 .. Jun(11)->6
  const lastDay = new Date(yr, calMonth, 0).getDate();
  return `${yr}-${String(calMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

function extractEmbeddedDateFromText(raw: string | undefined | null): string {
  const s = bnToEnDigits(String(raw || '')).trim();
  if (!s) return '';
  const mPref = s.match(
    /(?:তারিখ|তাং|date)[:.\-\s]*(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))/i
  );
  if (mPref?.[1]) {
    const iso = toIsoDateStr(mPref[1]);
    if (iso) return iso;
  }
  const mAny = s.match(/(\d{4}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}[./-]\d{1,2}[./-](?:\d{4}|\d{2}))/);
  if (mAny?.[1]) {
    const iso = toIsoDateStr(mAny[1]);
    if (iso) return iso;
  }
  return '';
}

function extractVoucherCoreToken(raw: string | undefined | null): string {
  let s = bnToEnDigits(
    String(raw || '')
      .normalize('NFC')
      .replace(/\u09AF\u09BC/g, 'য়')
      .replace(/\u09AC\u09BC/g, 'ব')
  ).trim();
  if (!s) return '';
  s = s.replace(/(?:[,;\s]+)(?:তারিখ|তাং|date)(?=[\s\-.:]|$)[\s\S]*$/i, '');
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s
      .replace(
        /(?:^|[\s,./\-:])(?:বিল\s*[/\-]?\s*ভাউচার|ভাউচার|বিল|টোকেন|স্মারক|নং|voucher|bill|no\.?)(?=[\s\-.:/]|$)/gi,
        ' '
      )
      .trim();
  }
  s = s.replace(/^[\s\-.:/]+|[\s\-.:]+$/g, '').replace(/\s+/g, '').toLowerCase();
  if (!s || s === '-') return '';
  return s;
}

function isArrearText(raw: string | undefined | null): boolean {
  const t = normBnText(raw);
  if (!t) return false;
  return /বকেয়া|বকেয়া|arrear|পূর্ববর্তী অর্থবছরের|গত বছরের/.test(t);
}

function isProcurementOrCommissionText(raw: string | undefined | null): boolean {
  const t = normBnText(raw);
  if (!t) return false;
  return (
    /(ধান|চাল|খাদ্যশস্য).*(ক্রয়|ক্রয়|সংগ্রহ)/.test(t) ||
    /ধান[\s\-]*চাল[\s\-]*(ক্রয়|ক্রয়)/.test(t) ||
    /ক্রয়ের[\s\-]*কমিশন|ক্রয়ের[\s\-]*কমিশন|কমিশন[\s\-]*প্রদান|ব্যাংক[\s\-]*চার্জ/.test(t) ||
    /চাল[\s\-]*(ক্রয়|ক্রয়)|ধান[\s\-]*(ক্রয়|ক্রয়)/.test(t)
  );
}

const PRIORITY_OLD_BASIC_NAMES = ['মেহেদী হাসান', 'নজরুল ইসলাম', 'নীরা হালদার'];

function isPriorityOldBasicName(name: string): boolean {
  const n = stripBnHonorifics(name);
  return PRIORITY_OLD_BASIC_NAMES.some((p) => {
    const np = stripBnHonorifics(p);
    return n === np || n.includes(np) || np.includes(n);
  });
}

function buildOfficerCombinedCashBookRows(params: {
  idPrefix: string;
  sortIso: string;
  tokenSortNum: number;
  voucherSortNum: number;
  createdAtSort: string;
  baseSeq: number;
  monthName: string;
  salPeriodMonth?: string;
  displayDate: string;
  officers: ResolvedSalaryOfficer[];
  hasBasicPay?: boolean;
  periodNote?: string;
  tokenText?: string;
  voucherText?: string;
  extraNote?: string;
  billRef?: AccountsBill;
}): CashBookRowView[] {
  const {
    idPrefix,
    sortIso,
    tokenSortNum,
    voucherSortNum,
    createdAtSort,
    baseSeq,
    monthName,
    salPeriodMonth,
    displayDate,
    officers,
    hasBasicPay = true,
    periodNote,
    tokenText,
    voucherText,
    extraNote,
    billRef,
  } = params;

  const effBasisMonth = salPeriodMonth || monthName;
  const basisTag = hasBasicPay
    ? isOldBasicMonth(effBasisMonth)
      ? 'পুরানো বেসিক (জুন–সেপ্টেম্বর)'
      : 'হালনাগাদ বেসিক (অক্টোবর+)'
    : '';

  const rows: CashBookRowView[] = [];
  officers.forEach((emp, empIdx) => {
    if (emp.gross <= 0 && emp.net <= 0) return;

    const label = `${emp.name}${emp.desig ? ` (${emp.desig})` : ''}`;
    const rcptParts: string[] = [
      `ট্রেজারী হইতে ${label} এর বেতন-ভাতাদি উত্তোলন`,
    ];
    if (tokenText) rcptParts.push(tokenText);
    if (voucherText) rcptParts.push(voucherText);

    const receiptLines: string[] = [];
    const paymentLines: string[] = [];
    const positiveItems = (emp.items || []).filter((it) => accNum(it.amt) > 0);
    if (positiveItems.length > 0) {
      const codeSummary = positiveItems
        .map((it) => {
          const codeStr = toBnDigits(bnToEnDigits(it.code || '').trim());
          return codeStr ? `${codeStr} (${it.name})` : it.name;
        })
        .join(', ');
      receiptLines.push(`খাত: ${codeSummary}`);
    }
    if (emp.ded > 0 || emp.stamp > 0) {
      const totalLess = k2(emp.ded + emp.stamp);
      receiptLines.push(
        `মোট বেতন: ${formatInrZeroBn(emp.gross)} · মোট কর্তন: -${formatInrZeroBn(totalLess)}`
      );
    }
    receiptLines.push(`নীট উত্তোলন: ${formatInrZeroBn(emp.net)}`);
    if (extraNote) receiptLines.push(`বিবরণ: ${extraNote}`);

    if (emp.ded > 0 || emp.stamp > 0) {
      const totalLess = k2(emp.ded + emp.stamp);
      paymentLines.push(
        `মোট: ${formatInrZeroBn(emp.gross)} · কর্তন: -${formatInrZeroBn(totalLess)}`
      );
    }
    paymentLines.push(`নীট পরিশোধ (${emp.name}): ${formatInrZeroBn(emp.net)}`);

    const remarkParts: string[] = [];
    if (periodNote) remarkParts.push(periodNote);
    else if (monthName) remarkParts.push(`${monthName} মাস`);
    if (basisTag) remarkParts.push(basisTag);
    if (emp.ded > 0) {
      remarkParts.push(
        `মোট কর্তন ${formatInrZeroBn(emp.ded)}${emp.dedNote ? ` (${emp.dedNote})` : ''}`
      );
    }
    if (emp.stamp > 0) remarkParts.push(`স্ট্যাম্প কর্তন ${formatInrZeroBn(emp.stamp)}`);
    if (extraNote) remarkParts.push(extraNote);

    rows.push({
      id: `${idPrefix}-emp-${empIdx}-${emp.empId || normBnText(emp.name)}`,
      source: 'bill',
      sortIso,
      tokenSortNum,
      voucherSortNum,
      empSortIdx: empIdx,
      createdAtSort,
      seq: baseSeq + empIdx,
      monthName: monthName || undefined,
      date: displayDate || '—',
      particularsReceipt: rcptParts.join(' · '),
      particularsReceiptLines: receiptLines,
      col3: 0,
      col4: 0,
      col5: emp.net,
      col6: emp.net,
      particularsPayment: `${label} — বেতন-ভাতাদি পরিশোধ`,
      particularsPaymentLines: paymentLines,
      col8: 0,
      col9: 0,
      col10: emp.net,
      col11: emp.net,
      remark: remarkParts.join(' | '),
      stampAmt: emp.stamp,
      billRef,
    });
  });

  return rows;
}

function fmtCellAmt(v: number): string {
  const n = k2(accNum(v));
  if (Math.abs(n) < 0.005) return '';
  return toBnDigits(
    n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function fmtSummaryAmt(v: number): string {
  const n = k2(accNum(v));
  return toBnDigits(
    n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

export const AccountsCashBookView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, onSaveNotesPrefix, onNotify }) => {
  const accounts = useMemo(
    () => ensureAccountsData(db.accounts, db.officer),
    [db.accounts, db.officer]
  );
  const normFy = bnToEnDigits(fy).trim();
  const fyKey = normalizeFyKey(normFy);

  const sectorNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of accounts.sectors) {
      m.set(bnToEnDigits(s.code).trim(), s.name);
    }
    return m;
  }, [accounts.sectors]);

  const savedCbNotes = useMemo(
    () => buildNotesPrefixMap(accounts.notes, normFy, 'cb:'),
    [accounts.notes, normFy]
  );

  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');
  const [openingInput, setOpeningInput] = useState<string>('');
  const [pageNoInput, setPageNoInput] = useState<string>('০১');
  const [showManualForm, setShowManualForm] = useState(false);
  const [showOldBasicPanel, setShowOldBasicPanel] = useState(false);
  const [editingManualId, setEditingManualId] = useState<string | null>(null);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const [mDate, setMDate] = useState('');
  const [mRcptDesc, setMRcptDesc] = useState('');
  const [mCol3, setMCol3] = useState('');
  const [mCol4, setMCol4] = useState('');
  const [mCol5, setMCol5] = useState('');
  const [mPayDesc, setMPayDesc] = useState('');
  const [mCol8, setMCol8] = useState('');
  const [mCol9, setMCol9] = useState('');
  const [mCol10, setMCol10] = useState('');
  const [mRemark, setMRemark] = useState('');

  const sheetRef = useRef<HTMLDivElement>(null);

  const manualEntries = useMemo<AccountsCashBookEntry[]>(() => {
    const raw = savedCbNotes.entries;
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as AccountsCashBookEntry[]) : [];
    } catch {
      return [];
    }
  }, [savedCbNotes.entries]);

  const oldBasicMap = useMemo<Record<string, number>>(
    () => parseOldBasicMapFromNotes(accounts.notes, normFy),
    [accounts.notes, normFy]
  );

  const noteScopeKey = selectedMonth === 'ALL' ? 'all' : selectedMonth;

  const effectivePayMaster = useMemo(
    () => getEffectivePayMasterForFy(accounts, fyKey),
    [accounts, fyKey]
  );

  const fySalary = useMemo(() => {
    const direct = accounts.salary.filter((s) => normalizeFyKey(s.fy) === fyKey);
    return direct.length > 0 ? direct : accounts.salary;
  }, [accounts.salary, fyKey]);

  const octPlusRoster = useMemo(
    () => buildSalaryEmployeeRoster(effectivePayMaster, fySalary),
    [effectivePayMaster, fySalary]
  );

  const preOctRoster = useMemo(
    () => buildPreOctSalaryRoster(effectivePayMaster, fySalary, oldBasicMap),
    [effectivePayMaster, fySalary, oldBasicMap]
  );

  const [oldBasicDraft, setOldBasicDraft] = useState<Record<string, string>>({});

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const emp of preOctRoster) {
      const key = normBnText(emp.name);
      const val =
        emp.codeWeights.get('3111101') ||
        emp.codeWeights.get('3111201') ||
        emp.basicWeight ||
        0;
      next[key] = val > 0 ? String(val) : '';
    }
    setOldBasicDraft(next);
  }, [preOctRoster]);

  const julyMexpBasicTotal = useMemo(() => {
    const julyEntry = accounts.mexp.find(
      (m) =>
        normalizeFyKey(m.fy) === fyKey &&
        (normalizeAccountsMonthName(m.month) || String(m.month || '').trim()) === 'জুলাই'
    );
    if (!julyEntry) return 0;
    return k2(
      (julyEntry.rows || []).reduce((sum, r) => {
        const c = bnToEnDigits(r.code || '').trim();
        if (c === '3111101' || c === '3111201') {
          return sum + accNum(r.cur);
        }
        return sum;
      }, 0)
    );
  }, [accounts.mexp, fyKey]);

  const handleSaveOldBasics = () => {
    const nextMap: Record<string, number> = {};
    for (const [k, raw] of Object.entries(oldBasicDraft)) {
      const n = k2(accNum(raw));
      if (n > 0) nextMap[k] = n;
    }
    const res = onSaveNotesPrefix(normFy, 'cb:', {
      ...savedCbNotes,
      oldBasicMap: JSON.stringify(nextMap),
    });
    if (res.ok) setShowOldBasicPanel(false);
    onNotify?.(
      res.ok,
      res.ok
        ? 'জুন–সেপ্টেম্বর পুরানো বেসিক সেভ হয়েছে এবং ক্যাশ বই হালনাগাদ হয়েছে।'
        : res.error || 'সেভ হয়নি।'
    );
  };

  const pendingNonProcCount = useMemo(() => {
    return accounts.bills.filter((b) => {
      if (normalizeFyKey(b.fy) !== fyKey || b.withdrawn) return false;
      const c = bnToEnDigits(b.code || '').trim();
      const txt = [
        c,
        sectorNameByCode.get(c) || '',
        b.title,
        b.payee,
        ...(b.items || []).map((i) => i.desc),
      ].join(' ');
      if (
        (c === '4124101' || c === '3221108' || isProcurementOrCommissionText(txt)) &&
        !isArrearText(txt)
      ) {
        return false;
      }
      return calcBillTotals(b, 0).g > 0;
    }).length;
  }, [accounts.bills, fyKey, sectorNameByCode]);

  // 3-tier Cash Book auto row builder:
  // Tier 1: Withdrawn bills (accounts.bills) — e.g. latest submitted October salary cashed on 01/11
  // Tier 2: Unlinked Reg-1 rows (accounts.reg1 where !r.billId)
  // Tier 3: Uncovered Monthly Expenditure rows (accounts.mexp for জুলাই, আগস্ট, সেপ্টেম্বর, etc.)
  // - Distributes EACH salary economic code individually from MEXP data (not scaling by current basic)
  // - Supersedes previous month's MEXP salary when an early-next-month (e.g. 01/11) salary bill is cashed so each bill appears ONLY ONCE
  // - Excludes 4124101 / 3221108 / paddy-rice procurement & commission EXCEPT any arrear (বকেয়া) portion
  const allFyAutoRows = useMemo<CashBookRowView[]>(() => {
    const out: CashBookRowView[] = [];
    const coveredByMonthCode = new Map<string, number>();
    const coveredSalaryMonths = new Set<string>();
    const coveredVouchers = new Set<string>();
    const coveredVoucherTokensByCode = new Map<string, Set<string>>();
    const reg1CreditByMonthCode = new Map<string, number>();
    const reg1CreditByCode = new Map<string, number>();

    const mexpMetaDateByMonth = new Map<string, string>();
    for (const mEntry of accounts.mexp) {
      if (normalizeFyKey(mEntry.fy) !== fyKey) continue;
      const mName =
        normalizeAccountsMonthName(mEntry.month) || String(mEntry.month || '').trim();
      const mDateStr = String(mEntry.meta?.date || '').trim();
      if (mName && mDateStr && !mexpMetaDateByMonth.has(mName)) {
        mexpMetaDateByMonth.set(mName, mDateStr);
      }
    }

    const addCoverage = (
      month: string,
      code: string,
      amt: number,
      addToReg1Credit = false,
      ...refs: Array<string | undefined>
    ) => {
      const c = bnToEnDigits(code || '').trim();
      const a = k2(accNum(amt));
      if (c && a > 0) {
        const key = `${month}::${c}`;
        coveredByMonthCode.set(key, k2((coveredByMonthCode.get(key) || 0) + a));
        if (addToReg1Credit) {
          reg1CreditByMonthCode.set(key, k2((reg1CreditByMonthCode.get(key) || 0) + a));
          reg1CreditByCode.set(c, k2((reg1CreditByCode.get(c) || 0) + a));
        }
      }
      for (const r of refs) {
        const nr = normBnText(r);
        if (nr) coveredVouchers.add(nr);
        const core = extractVoucherCoreToken(r);
        if (core) {
          coveredVouchers.add(core);
          if (c) {
            const set = coveredVoucherTokensByCode.get(c) || new Set<string>();
            set.add(core);
            coveredVoucherTokensByCode.set(c, set);
          }
        }
      }
    };

    const linkedReg1ByBillId = new Map<string, string[]>();
    for (const r of accounts.reg1) {
      if (normalizeFyKey(r.fy) === fyKey && r.billId && r.billNo) {
        const arr = linkedReg1ByBillId.get(r.billId) || [];
        arr.push(r.billNo);
        linkedReg1ByBillId.set(r.billId, arr);
      }
    }

    // ── Tier 1: Withdrawn Bills ─────────────────────────────────────────────────
    const withdrawnBills = accounts.bills.filter(
      (b) => normalizeFyKey(b.fy) === fyKey && Boolean(b.withdrawn)
    );

    // Pre-scan explicit regular salary months in Tier 1 so we know if an early-next-month bill (e.g. 01/11) covers previous month (অক্টোবর)
    const explicitTier1SalMonths = new Set<string>();
    for (const b of withdrawnBills) {
      if (!isSalaryBillRecord(b)) continue;
      if (b.salarySubType && b.salarySubType !== 'regular') continue;
      const mFromSal =
        normalizeAccountsMonthName(b.salaryMonth) || normalizeAccountsMonthName(b.title);
      if (mFromSal) explicitTier1SalMonths.add(mFromSal);
    }

    withdrawnBills.forEach((b, idx) => {
      const totals = calcBillTotals(b, 0);
      const cleanCode = bnToEnDigits(b.code || '').trim();
      const secName = sectorNameByCode.get(cleanCode) || b.title || '';
      const isSalBill = isSalaryBillRecord(b);
      const resolvedSalBreakdown = isSalBill
        ? resolveBillSalaryBreakdown(b, accounts.sectors)
        : [];
      const rowMonth =
        resolveAccountsBillMonth(b) ||
        detectAccountsMonthFromDate(b.withdrawDate || b.tokenDate || b.voucherDate || '') ||
        '';
      const fallbackMexpDate = rowMonth ? mexpMetaDateByMonth.get(rowMonth) || '' : '';
      const explicitDate = (
        b.withdrawDate ||
        b.tokenDate ||
        b.voucherDate ||
        fallbackMexpDate
      ).trim();
      const displayDate =
        explicitDate ||
        (rowMonth ? `${rowMonth} (${toBnDigits(mxYear(fyKey, rowMonth))})` : '—');
      const sortIso =
        toIsoDateStr(b.withdrawDate) ||
        toIsoDateStr(b.tokenDate) ||
        toIsoDateStr(b.voucherDate) ||
        toIsoDateStr(fallbackMexpDate) ||
        (rowMonth ? monthEndIsoForFy(fyKey, rowMonth) : '') ||
        b.createdAt?.slice(0, 10) ||
        `9999-b-${String(idx).padStart(4, '0')}`;

      const linkedBillNos = linkedReg1ByBillId.get(b.id) || [];
      if (isSalBill && resolvedSalBreakdown.length > 0) {
        for (const sb of resolvedSalBreakdown) {
          addCoverage(
            rowMonth,
            sb.code,
            accNum(sb.amt),
            true,
            b.voucher,
            b.token,
            ...linkedBillNos
          );
        }
      } else {
        addCoverage(rowMonth, cleanCode, totals.g, true, b.voucher, b.token, ...linkedBillNos);
      }

      const tokenText = b.token
        ? `টোকেন নং-${toBnDigits(b.token)}${b.tokenDate ? ` তাং-${toBnDigits(b.tokenDate)}` : ''}`
        : '';
      const voucherText = b.voucher ? `ভাউচার-${toBnDigits(b.voucher)}` : '';
      const tokenSortNum = parseLeadingNum(b.token);
      const voucherSortNum = parseLeadingNum(b.voucher);
      const createdAtSort = String(b.createdAt || '');

      if (isSalBill) {
        const codeItems: SalaryCodeInputItem[] = resolvedSalBreakdown
          .filter((sb) => accNum(sb.amt) > 0)
          .map((sb) => ({
            code: bnToEnDigits(sb.code || '').trim(),
            name: sb.name || sectorNameByCode.get(bnToEnDigits(sb.code || '').trim()) || sb.code,
            amt: k2(accNum(sb.amt)),
          }));
        if (codeItems.length === 0 && cleanCode && totals.g > 0) {
          codeItems.push({ code: cleanCode, name: secName || cleanCode, amt: totals.g });
        }
        const codesSet = new Set(codeItems.map((ci) => ci.code));
        const hasBasicPay =
          codesSet.has('3111101') ||
          codesSet.has('3111201') ||
          (b.salaryEmployeeEntries || []).some((emp) =>
            (emp.items || []).some((it) => {
              const c = bnToEnDigits(it.code || '').trim();
              return c === '3111101' || c === '3111201';
            })
          );
        const isRegularSalaryBill = !b.salarySubType || b.salarySubType === 'regular';

        if (rowMonth && isRegularSalaryBill) coveredSalaryMonths.add(rowMonth);
        const explicitSalMonth =
          normalizeAccountsMonthName(b.salaryMonth) || normalizeAccountsMonthName(b.title);
        if (explicitSalMonth && isRegularSalaryBill) {
          coveredSalaryMonths.add(explicitSalMonth);
          if (explicitSalMonth !== rowMonth) {
            for (const ci of codeItems) {
              addCoverage(explicitSalMonth, ci.code, ci.amt, false);
            }
          }
        }

        // If a monthly regular basic salary bill was cashed in the first 10 days of a month (e.g. 01/11),
        // it represents the preceding month's salary (e.g. অক্টোবর) so do not duplicate that month from MEXP!
        let supersededPrevMonth = '';
        const cashIso = toIsoDateStr(b.withdrawDate || b.tokenDate || b.voucherDate);
        if (isRegularSalaryBill && hasBasicPay && /^\d{4}-\d{2}-\d{2}$/.test(cashIso)) {
          const dayNum = Number(cashIso.slice(8, 10));
          const rowIdx = ACCOUNTS_MONTHS.indexOf(rowMonth as (typeof ACCOUNTS_MONTHS)[number]);
          if (dayNum >= 1 && dayNum <= 10 && rowIdx > 0) {
            const prevM = ACCOUNTS_MONTHS[rowIdx - 1];
            const prevCoveredByOwnTier1 =
              explicitTier1SalMonths.has(prevM) && explicitSalMonth !== prevM;
            if (!prevCoveredByOwnTier1) {
              supersededPrevMonth = prevM;
              coveredSalaryMonths.add(prevM);
              for (const ci of codeItems) {
                addCoverage(prevM, ci.code, ci.amt, false);
              }
            }
          }
        }

        const resolvedAuth = resolveAuthoritativeSalaryEntries({
          bill: b,
          accounts,
          fallbackFy: fyKey,
        });
        const effectiveSalMonth =
          resolvedAuth.effectiveSalMonth ||
          explicitSalMonth ||
          supersededPrevMonth ||
          rowMonth;
        const subTypeLabel =
          b.salarySubType === 'festival'
            ? 'উৎসব ভাতা'
            : b.salarySubType === 'nababarsha'
              ? 'বাংলা নববর্ষ ভাতা'
              : b.salarySubType === 'arrear'
                ? 'বকেয়া বেতন-ভাতাদি'
                : '';

        const effectiveSalPeriodNote = subTypeLabel
          ? `${subTypeLabel}${explicitSalMonth ? ` (${explicitSalMonth})` : ''}`
          : explicitSalMonth && explicitSalMonth !== rowMonth
            ? `${explicitSalMonth} মাসের বেতন (${rowMonth} মাসে উত্তোলিত)`
            : supersededPrevMonth && supersededPrevMonth !== rowMonth
              ? `${supersededPrevMonth} মাসের বেতন (${displayDate} তারিখে উত্তোলিত)`
              : undefined;

        const officers: ResolvedSalaryOfficer[] = resolvedAuth.entries.map((e) => ({
          empId: e.empId,
          name: e.name,
          desig: e.desig,
          gross: e.gross,
          ded: e.ded,
          stamp: e.stamp,
          net: e.net,
          dedNote: e.dedNote,
          items: e.items,
        }));

        const rows = buildOfficerCombinedCashBookRows({
          idPrefix: `bill-${b.id}`,
          sortIso,
          tokenSortNum,
          voucherSortNum,
          createdAtSort,
          baseSeq: idx * 100,
          monthName: rowMonth,
          salPeriodMonth: effectiveSalMonth,
          displayDate,
          officers,
          hasBasicPay: isRegularSalaryBill && hasBasicPay,
          periodNote: effectiveSalPeriodNote,
          tokenText,
          voucherText,
          billRef: b,
        });
        out.push(...rows);
        return;
      }

      // Non-salary bill: filter procurement/commission at item granularity, ALWAYS keeping বকেয়া (arrears)
      const validItems = (b.items || []).filter(
        (it) => String(it.desc || '').trim() || accNum(it.amt) > 0
      );
      const billHeaderText = [cleanCode, secName, b.title, b.payee].join(' ');
      const headerIsProcOrComm =
        cleanCode === '4124101' ||
        cleanCode === '3221108' ||
        isProcurementOrCommissionText(billHeaderText);
      const headerIsArrear = isArrearText(billHeaderText);

      let keptItems = validItems;
      let hasExcludedItems = false;

      if (validItems.length === 0) {
        if (headerIsProcOrComm && !headerIsArrear) return;
      } else {
        keptItems = validItems.filter((it) => {
          const itemText = String(it.desc || '');
          if (isArrearText(itemText)) return true;
          if (isProcurementOrCommissionText(itemText)) return false;
          if (headerIsProcOrComm && !headerIsArrear) return false;
          return true;
        });
        hasExcludedItems = keptItems.length < validItems.length;
        if (keptItems.length === 0) return;
      }

      const rawStamp = b.stampDeduction !== undefined ? accNum(b.stampDeduction) : 0;
      let effGross = totals.g;
      let effDed = totals.d;
      let effStamp = rawStamp;
      let isPartialArrear = false;

      if (hasExcludedItems && validItems.length > 0) {
        const keptSum = k2(keptItems.reduce((s, it) => s + accNum(it.amt), 0));
        if (keptSum <= 0) return;
        const ratio = totals.g > 0 ? Math.min(1, keptSum / totals.g) : 1;
        effGross = keptSum;
        effDed = k2(totals.d * ratio);
        effStamp = k2(rawStamp * ratio);
        isPartialArrear = true;
      }

      const effPayable = Math.max(0, k2(effGross - effDed));
      effStamp = Math.min(effPayable, effStamp);
      const net = Math.max(0, k2(effPayable - effStamp));
      if (net <= 0 && effGross <= 0) return;

      // Separate VAT (1141101), Income Tax (1111101), and Other deductions
      const rawVat = k2(
        (b.deds || [])
          .filter(
            (d) =>
              bnToEnDigits(d.code || '').trim() === '1141101' ||
              /ভ্যাট|মূসক|vat/i.test(String(d.name || ''))
          )
          .reduce((s, d) => s + accNum(d.amt), 0)
      );
      const rawTax = k2(
        (b.deds || [])
          .filter(
            (d) =>
              bnToEnDigits(d.code || '').trim() === '1111101' ||
              /আয়কর|আয়কর|tax/i.test(String(d.name || ''))
          )
          .reduce((s, d) => s + accNum(d.amt), 0)
      );
      const dedRatio = hasExcludedItems && totals.g > 0 ? Math.min(1, effGross / totals.g) : 1;
      const effVat = Math.min(effDed, k2(rawVat * dedRatio));
      const effTax = Math.min(Math.max(0, k2(effDed - effVat)), k2(rawTax * dedRatio));
      const effOtherDed = Math.max(0, k2(effDed - effVat - effTax));

      const positiveProducts = keptItems
        .filter((it) => accNum(it.amt) > 0)
        .map((it, pIdx) => ({
          label:
            it.desc?.trim() ||
            `${secName || `খাত-${toBnDigits(cleanCode)}`} (পণ্য-${toBnDigits(pIdx + 1)})`,
          amt: k2(accNum(it.amt)),
        }));
      if (positiveProducts.length === 0 && effGross > 0) {
        positiveProducts.push({
          label: secName || b.title || `খাত-${toBnDigits(cleanCode)}`,
          amt: effGross,
        });
      }

      const prodWeights = splitExactByCents(
        effGross,
        positiveProducts.map((p) => p.amt)
      );
      const vatShares = splitExactByCents(effVat, prodWeights);
      const taxShares = splitExactByCents(effTax, prodWeights);
      const otherDedShares = splitExactByCents(effOtherDed, prodWeights);
      const stampShares = splitExactByCents(effStamp, prodWeights);

      let netShares = prodWeights.map((gAmt, i) =>
        k2(gAmt - vatShares[i] - taxShares[i] - otherDedShares[i] - stampShares[i])
      );
      const sumNetShares = k2(netShares.reduce((s, v) => s + v, 0));
      if (netShares.some((v) => v < 0) || Math.abs(sumNetShares - net) > 0.005) {
        netShares = splitExactByCents(net, prodWeights);
      }

      const receiptParts: string[] = [
        `ট্রেজারী হইতে খাত নং-${toBnDigits(cleanCode)} (${secName}) বাবদ উত্তোলন`,
      ];
      if (tokenText) receiptParts.push(tokenText);
      if (voucherText) receiptParts.push(voucherText);

      const receiptLines: string[] = [];
      if (positiveProducts.length > 1) {
        for (let i = 0; i < positiveProducts.length; i++) {
          receiptLines.push(
            `• ${positiveProducts[i].label}: ${formatInrZeroBn(netShares[i])}`
          );
        }
      } else if (positiveProducts.length === 1) {
        receiptLines.push(`• ${positiveProducts[0].label}`);
      }
      receiptLines.push(`নীট উত্তোলন: ${formatInrZeroBn(net)}`);

      const remarkParts: string[] = [];
      if (rowMonth) remarkParts.push(`${rowMonth} মাস`);
      if (isPartialArrear) remarkParts.push('বকেয়া অংশ অন্তর্ভুক্ত');
      if (effVat > 0) remarkParts.push(`ভ্যাট ${formatInrZeroBn(effVat)}`);
      if (effTax > 0) remarkParts.push(`আয়কর ${formatInrZeroBn(effTax)}`);
      if (effOtherDed > 0) remarkParts.push(`অন্যান্য কর্তন ${formatInrZeroBn(effOtherDed)}`);
      if (effStamp > 0) remarkParts.push(`স্ট্যাম্প ${formatInrZeroBn(effStamp)}`);
      if (positiveProducts.length > 1) {
        remarkParts.push(`${toBnDigits(positiveProducts.length)}টি পণ্যভিত্তিক পরিশোধ`);
      }

      const groupCount = positiveProducts.length;
      positiveProducts.forEach((prod, pIdx) => {
        const isFirst = pIdx === 0;
        const pNet = netShares[pIdx];
        const paymentLines: string[] = [`নীট পরিশোধ: ${formatInrZeroBn(pNet)}`];

        out.push({
          id: `bill-${b.id}-p${pIdx}`,
          receiptGroupId: `bill-${b.id}`,
          receiptRowSpan: isFirst && groupCount > 1 ? groupCount : undefined,
          hideReceiptCell: !isFirst,
          source: 'bill',
          sortIso,
          tokenSortNum,
          voucherSortNum,
          empSortIdx: pIdx,
          createdAtSort,
          seq: idx * 100 + pIdx,
          monthName: rowMonth || undefined,
          date: displayDate,
          particularsReceipt: isFirst ? receiptParts.join(' · ') : '',
          particularsReceiptLines: isFirst ? receiptLines : undefined,
          col3: 0,
          col4: 0,
          col5: isFirst ? net : 0,
          col6: isFirst ? net : 0,
          particularsPayment:
            groupCount > 1
              ? `${toBnDigits(pIdx + 1)}. ${prod.label} — খাত-${toBnDigits(cleanCode)} (${secName})${b.payee ? ` · প্রাপক: ${b.payee}` : ''}`
              : `${prod.label} — খাত-${toBnDigits(cleanCode)} (${secName}) পরিশোধ${b.payee ? ` · প্রাপক: ${b.payee}` : ''}`,
          particularsPaymentLines: paymentLines,
          col8: 0,
          col9: 0,
          col10: pNet,
          col11: pNet,
          remark: isFirst ? remarkParts.join(' | ') : '',
          stampAmt: isFirst ? effStamp : 0,
          billRef: b,
        });
      });
    });

    // ── Tier 2: Unlinked Reg-1 Rows (!r.billId) — Combined Salary Per Officer & Individual Non-Salary ──
    const reg1CoveredSalMonths = new Set<string>();
    const reg1SalaryGroups = new Map<
      string,
      {
        rMonth: string;
        sortIso: string;
        displayDate: string;
        voucherSortNum: number;
        baseSeq: number;
        billNo: string;
        allotNos: string[];
        codeItems: SalaryCodeInputItem[];
      }
    >();

    accounts.reg1.forEach((r, rIdx) => {
      if (normalizeFyKey(r.fy) !== fyKey) return;
      if (r.billId) return;
      const rAmt = k2(accNum(r.billAmt));
      if (rAmt <= 0) return;

      const rCode = bnToEnDigits(r.code || '').trim();
      const secName = sectorNameByCode.get(rCode) || `খাত-${toBnDigits(rCode)}`;
      const embeddedIso = extractEmbeddedDateFromText(r.billNo);
      const effDateStr = (r.date || '').trim() || embeddedIso;
      const rMonth =
        detectAccountsMonthFromDate(r.date) ||
        detectAccountsMonthFromDate(embeddedIso) ||
        '';
      const rBillNoNorm = normBnText(r.billNo);
      const rCoreToken = extractVoucherCoreToken(r.billNo);

      const codeVoucherSet = coveredVoucherTokensByCode.get(rCode);
      const voucherMatched =
        (rBillNoNorm && coveredVouchers.has(rBillNoNorm)) ||
        (rCoreToken &&
          (coveredVouchers.has(rCoreToken) || Boolean(codeVoucherSet?.has(rCoreToken))));

      const consumeReg1Credits = (usedAmt: number) => {
        const take = Math.max(0, k2(usedAmt));
        if (take <= 0) return;
        const cKey = `${rMonth}::${rCode}`;
        const curM = reg1CreditByMonthCode.get(cKey) || 0;
        if (curM > 0) {
          reg1CreditByMonthCode.set(cKey, Math.max(0, k2(curM - take)));
        }
        const curC = reg1CreditByCode.get(rCode) || 0;
        if (curC > 0) {
          reg1CreditByCode.set(rCode, Math.max(0, k2(curC - take)));
        }
      };

      if (voucherMatched) {
        consumeReg1Credits(rAmt);
        return;
      }

      const creditKey = `${rMonth}::${rCode}`;
      const availMonthCredit = reg1CreditByMonthCode.get(creditKey) || 0;
      const availCodeCredit = !rMonth ? reg1CreditByCode.get(rCode) || 0 : 0;
      const availCredit = rMonth ? availMonthCredit : availCodeCredit;
      let effAmt = rAmt;
      if (availCredit >= rAmt - 0.5) {
        consumeReg1Credits(rAmt);
        return;
      } else if (availCredit > 0.5) {
        effAmt = k2(rAmt - availCredit);
        consumeReg1Credits(availCredit);
      }

      // Record coverage before procurement filtering so Tier 3 does not re-emit excluded procurement rows
      addCoverage(rMonth, rCode, effAmt, false, r.billNo);

      const txt = [rCode, secName, r.billNo, r.allotNo].join(' ');
      const isProc =
        rCode === '4124101' || rCode === '3221108' || isProcurementOrCommissionText(txt);
      if (isProc && !isArrearText(txt)) return;

      const sortIso =
        toIsoDateStr(effDateStr) ||
        (rMonth ? monthEndIsoForFy(fyKey, rMonth) : '') ||
        `9999-r-${String(rIdx).padStart(4, '0')}`;
      const displayDate =
        effDateStr ||
        (rMonth ? `${rMonth} (${toBnDigits(mxYear(fyKey, rMonth))})` : '—');

      if (SAL_CODE_SET.has(rCode)) {
        const rowIsArrear = isArrearText(txt);
        if (rMonth && coveredSalaryMonths.has(rMonth) && !rowIsArrear) return;
        if (rMonth && !rowIsArrear) reg1CoveredSalMonths.add(rMonth);

        if (rowIsArrear) {
          const activeRoster = isOldBasicMonth(rMonth) ? preOctRoster : octPlusRoster;
          const isBasic = rCode === '3111101' || rCode === '3111201';
          const officers = distributeSalaryCodesAcrossRoster({
            roster: selectSalaryRosterForBill({ gross: effAmt, code: rCode, roster: activeRoster }),
            codeItems: [{ code: rCode, name: secName, amt: effAmt }],
            totalGrossOverride: effAmt,
            ded: 0,
            rawStamp: 0,
            useRosterDedWhenZero: false,
          });
          out.push(
            ...buildOfficerCombinedCashBookRows({
              idPrefix: `reg1-arr-${r.id}`,
              sortIso,
              tokenSortNum: Number.MAX_SAFE_INTEGER,
              voucherSortNum: parseLeadingNum(r.billNo),
              createdAtSort: '',
              baseSeq: 2000 + rIdx * 20,
              monthName: rMonth,
              salPeriodMonth: rMonth,
              displayDate,
              officers,
              hasBasicPay: isBasic,
              voucherText: r.billNo ? `বিল-${toBnDigits(r.billNo)}` : undefined,
              extraNote: r.allotNo ? `বরাদ্দ স্মারক: ${r.allotNo}` : undefined,
            })
          );
          return;
        }

        const gKey = `${rMonth}::${sortIso}::${rBillNoNorm || '_'}`;
        const existingGroup = reg1SalaryGroups.get(gKey);
        if (existingGroup) {
          existingGroup.codeItems.push({ code: rCode, name: secName, amt: effAmt });
          if (r.allotNo && !existingGroup.allotNos.includes(r.allotNo)) {
            existingGroup.allotNos.push(r.allotNo);
          }
        } else {
          reg1SalaryGroups.set(gKey, {
            rMonth,
            sortIso,
            displayDate,
            voucherSortNum: parseLeadingNum(r.billNo),
            baseSeq: 2000 + rIdx * 20,
            billNo: r.billNo || '',
            allotNos: r.allotNo ? [r.allotNo] : [],
            codeItems: [{ code: rCode, name: secName, amt: effAmt }],
          });
        }
        return;
      }

      const rcptParts = [
        `ট্রেজারী হইতে খাত নং-${toBnDigits(rCode)} (${secName}) বাবদ উত্তোলন`,
      ];
      if (r.billNo) rcptParts.push(`বিল/ভাউচার-${toBnDigits(r.billNo)}`);

      out.push({
        id: `reg1-${r.id}`,
        source: 'bill',
        sortIso,
        tokenSortNum: Number.MAX_SAFE_INTEGER,
        voucherSortNum: parseLeadingNum(r.billNo),
        empSortIdx: 0,
        createdAtSort: '',
        seq: 2000 + rIdx * 20,
        monthName: rMonth || undefined,
        date: displayDate,
        particularsReceipt: rcptParts.join(' · '),
        particularsReceiptLines: [
          ...(r.allotNo ? [`বরাদ্দ স্মারক: ${r.allotNo}`] : []),
          `নীট উত্তোলন: ${formatInrZeroBn(effAmt)}`,
        ],
        col3: 0,
        col4: 0,
        col5: effAmt,
        col6: effAmt,
        particularsPayment: `খাত-${toBnDigits(rCode)} (${secName}) পরিশোধ`,
        particularsPaymentLines: [`নীট পরিশোধ: ${formatInrZeroBn(effAmt)}`],
        col8: 0,
        col9: 0,
        col10: effAmt,
        col11: effAmt,
        remark: [rMonth ? `${rMonth} মাস` : '', 'রেজিস্টার-১ থেকে'].filter(Boolean).join(' | '),
        stampAmt: 0,
      });
    });

    reg1SalaryGroups.forEach((grp, gIdx) => {
      const activeRoster = isOldBasicMonth(grp.rMonth) ? preOctRoster : octPlusRoster;
      const hasBasicPay = grp.codeItems.some(
        (ci) => ci.code === '3111101' || ci.code === '3111201'
      );
      const totalGrpGross = k2(grp.codeItems.reduce((s, ci) => s + ci.amt, 0));
      const selectedRoster = selectSalaryRosterForBill({
        gross: totalGrpGross,
        code: grp.codeItems[0]?.code || '',
        roster: activeRoster,
      });
      const officers = distributeSalaryCodesAcrossRoster({
        roster: selectedRoster,
        codeItems: grp.codeItems,
        totalGrossOverride: totalGrpGross,
        ded: 0,
        rawStamp: 0,
        useRosterDedWhenZero: hasBasicPay,
      });
      out.push(
        ...buildOfficerCombinedCashBookRows({
          idPrefix: `reg1-grp-${gIdx}`,
          sortIso: grp.sortIso,
          tokenSortNum: Number.MAX_SAFE_INTEGER,
          voucherSortNum: grp.voucherSortNum,
          createdAtSort: '',
          baseSeq: grp.baseSeq,
          monthName: grp.rMonth,
          salPeriodMonth: grp.rMonth,
          displayDate: grp.displayDate,
          officers,
          hasBasicPay,
          voucherText: grp.billNo ? `বিল-${toBnDigits(grp.billNo)}` : undefined,
          extraNote:
            grp.allotNos.length > 0 ? `বরাদ্দ স্মারক: ${grp.allotNos.join(', ')}` : undefined,
        })
      );
    });

    reg1CoveredSalMonths.forEach((m) => coveredSalaryMonths.add(m));

    // ── Tier 3: Uncovered Monthly Expenditure (accounts.mexp) — Combined Salary Per Officer & Individual Non-Salary ──
    const sortedMexp = accounts.mexp
      .filter((m) => normalizeFyKey(m.fy) === fyKey)
      .slice()
      .sort((a, b) => {
        const ma = normalizeAccountsMonthName(a.month) || a.month;
        const mb = normalizeAccountsMonthName(b.month) || b.month;
        return (
          ACCOUNTS_MONTHS.indexOf(ma as (typeof ACCOUNTS_MONTHS)[number]) -
          ACCOUNTS_MONTHS.indexOf(mb as (typeof ACCOUNTS_MONTHS)[number])
        );
      });

    sortedMexp.forEach((mEntry, mIdx) => {
      const mName =
        normalizeAccountsMonthName(mEntry.month) || String(mEntry.month || '').trim();
      if (!mName) return;
      const metaDate = String(mEntry.meta?.date || '').trim();
      const sortIso =
        toIsoDateStr(metaDate) ||
        monthEndIsoForFy(fyKey, mName) ||
        `9999-x-${String(mIdx).padStart(4, '0')}`;
      const displayDate =
        metaDate || `${mName} (${toBnDigits(mxYear(fyKey, mName))})`;
      const monthSalarySuperseded = coveredSalaryMonths.has(mName);
      const activeRoster = isOldBasicMonth(mName) ? preOctRoster : octPlusRoster;
      const mexpSalaryCodeItems: SalaryCodeInputItem[] = [];
      const mexpSalaryNotes: string[] = [];

      (mEntry.rows || []).forEach((row, rIdx) => {
        const rCode = bnToEnDigits(row.code || '').trim();
        const curAmt = k2(accNum(row.cur));
        if (!rCode || curAmt <= 0) return;

        const secName = row.name || sectorNameByCode.get(rCode) || `খাত-${toBnDigits(rCode)}`;
        const txt = [rCode, secName, row.note].join(' ');
        const rowIsArrear = isArrearText(txt);
        const isProc =
          rCode === '4124101' || rCode === '3221108' || isProcurementOrCommissionText(txt);
        if (isProc && !rowIsArrear) return;

        const covered = coveredByMonthCode.get(`${mName}::${rCode}`) || 0;
        const uncovered = k2(curAmt - covered);
        if (uncovered <= 0.5) return;

        if (SAL_CODE_SET.has(rCode)) {
          if (monthSalarySuperseded && !rowIsArrear) return;

          if (rowIsArrear) {
            const isBasic = rCode === '3111101' || rCode === '3111201';
            const officers = distributeSalaryCodesAcrossRoster({
              roster: selectSalaryRosterForBill({ gross: uncovered, code: rCode, roster: activeRoster }),
              codeItems: [{ code: rCode, name: secName, amt: uncovered }],
              totalGrossOverride: uncovered,
              ded: 0,
              rawStamp: 0,
              useRosterDedWhenZero: false,
            });
            out.push(
              ...buildOfficerCombinedCashBookRows({
                idPrefix: `mexp-arr-${mName}-${rIdx}`,
                sortIso,
                tokenSortNum: Number.MAX_SAFE_INTEGER,
                voucherSortNum: Number.MAX_SAFE_INTEGER,
                createdAtSort: '',
                baseSeq: 5000 + mIdx * 200 + rIdx * 20,
                monthName: mName,
                salPeriodMonth: mName,
                displayDate,
                officers,
                hasBasicPay: isBasic,
                voucherText: mEntry.meta?.memo
                  ? `স্মারক-${toBnDigits(mEntry.meta.memo)}`
                  : undefined,
                extraNote: row.note || '',
              })
            );
            return;
          }

          mexpSalaryCodeItems.push({ code: rCode, name: secName, amt: uncovered });
          if (row.note && row.note.trim()) mexpSalaryNotes.push(row.note.trim());
          return;
        }

        const rcptParts = [
          `ট্রেজারী হইতে খাত নং-${toBnDigits(rCode)} (${secName}) বাবদ উত্তোলন`,
        ];
        if (mEntry.meta?.memo) rcptParts.push(`স্মারক-${toBnDigits(mEntry.meta.memo)}`);

        out.push({
          id: `mexp-${mName}-${rCode}-${rIdx}`,
          source: 'bill',
          sortIso,
          tokenSortNum: Number.MAX_SAFE_INTEGER,
          voucherSortNum: Number.MAX_SAFE_INTEGER,
          empSortIdx: 0,
          createdAtSort: '',
          seq: 5000 + mIdx * 200 + 100 + rIdx,
          monthName: mName,
          date: displayDate,
          particularsReceipt: rcptParts.join(' · '),
          particularsReceiptLines: [
            ...(row.note ? [`বিবরণ: ${row.note}`] : []),
            `নীট উত্তোলন: ${formatInrZeroBn(uncovered)}`,
          ],
          col3: 0,
          col4: 0,
          col5: uncovered,
          col6: uncovered,
          particularsPayment: `খাত-${toBnDigits(rCode)} (${secName}) পরিশোধ`,
          particularsPaymentLines: [`নীট পরিশোধ: ${formatInrZeroBn(uncovered)}`],
          col8: 0,
          col9: 0,
          col10: uncovered,
          col11: uncovered,
          remark: [`${mName} মাস`, row.note || ''].filter(Boolean).join(' | '),
          stampAmt: 0,
        });
      });

      if (mexpSalaryCodeItems.length > 0) {
        const hasBasicPay = mexpSalaryCodeItems.some(
          (ci) => ci.code === '3111101' || ci.code === '3111201'
        );
        const totalMexpSalGross = k2(
          mexpSalaryCodeItems.reduce((s, ci) => s + accNum(ci.amt), 0)
        );
        const officers = distributeSalaryCodesAcrossRoster({
          roster: activeRoster,
          codeItems: mexpSalaryCodeItems,
          totalGrossOverride: totalMexpSalGross,
          ded: 0,
          rawStamp: 0,
          useRosterDedWhenZero: hasBasicPay,
        });
        out.push(
          ...buildOfficerCombinedCashBookRows({
            idPrefix: `mexp-sal-${mName}`,
            sortIso,
            tokenSortNum: Number.MAX_SAFE_INTEGER,
            voucherSortNum: Number.MAX_SAFE_INTEGER,
            createdAtSort: '',
            baseSeq: 5000 + mIdx * 200,
            monthName: mName,
            salPeriodMonth: mName,
            displayDate,
            officers,
            hasBasicPay,
            voucherText: mEntry.meta?.memo
              ? `স্মারক-${toBnDigits(mEntry.meta.memo)}`
              : undefined,
            extraNote: Array.from(new Set(mexpSalaryNotes)).join('; '),
          })
        );
      }
    });

    return out;
  }, [
    accounts.bills,
    accounts.mexp,
    accounts.reg1,
    fyKey,
    sectorNameByCode,
    preOctRoster,
    octPlusRoster,
  ]);

  const allFyManualRows = useMemo<CashBookRowView[]>(() => {
    return manualEntries.map((m, idx) => {
      const c3 = k2(accNum(m.col3Treasury));
      const c4 = k2(accNum(m.col4PermAdv));
      const c5 = k2(accNum(m.col5Other));
      const c6 = k2(c3 + c4 + c5);
      const c8 = k2(accNum(m.col8Treasury));
      const c9 = k2(accNum(m.col9PermAdv));
      const c10 = k2(accNum(m.col10Other));
      const c11 = k2(c8 + c9 + c10);
      return {
        id: `manual-${m.id}`,
        source: 'manual',
        sortIso: toIsoDateStr(m.date) || `9999-m-${String(idx).padStart(4, '0')}`,
        tokenSortNum: Number.MAX_SAFE_INTEGER,
        voucherSortNum: Number.MAX_SAFE_INTEGER,
        empSortIdx: 0,
        createdAtSort: '',
        seq: 10000 + idx,
        monthName: detectAccountsMonthFromDate(m.date) || undefined,
        date: m.date || '—',
        particularsReceipt: m.particularsReceipt || '',
        col3: c3,
        col4: c4,
        col5: c5,
        col6: c6,
        particularsPayment: m.particularsPayment || '',
        col8: c8,
        col9: c9,
        col10: c10,
        col11: c11,
        remark: m.remark || '',
        manualEntry: m,
      };
    });
  }, [manualEntries]);

  const mergedAllRows = useMemo(() => {
    return [...allFyAutoRows, ...allFyManualRows].sort((a, b) => {
      if (a.sortIso !== b.sortIso) return a.sortIso.localeCompare(b.sortIso);
      if (a.tokenSortNum !== b.tokenSortNum) return a.tokenSortNum - b.tokenSortNum;
      if (a.voucherSortNum !== b.voucherSortNum) return a.voucherSortNum - b.voucherSortNum;
      if (a.createdAtSort !== b.createdAtSort) return a.createdAtSort.localeCompare(b.createdAtSort);
      if (a.receiptGroupId && b.receiptGroupId && a.receiptGroupId !== b.receiptGroupId) {
        return a.receiptGroupId.localeCompare(b.receiptGroupId);
      }
      if (a.empSortIdx !== b.empSortIdx) return a.empSortIdx - b.empSortIdx;
      return a.seq - b.seq;
    });
  }, [allFyAutoRows, allFyManualRows]);

  // Compute carry-forward opening balance for any selected month
  const autoCarryOpening = useMemo(() => {
    const baseFyOpening = accNum(savedCbNotes['opening:all']);
    if (selectedMonth === 'ALL') return baseFyOpening;
    const explicitKey = `opening:${selectedMonth}`;
    if (savedCbNotes[explicitKey] !== undefined && savedCbNotes[explicitKey] !== '') {
      return accNum(savedCbNotes[explicitKey]);
    }
    const targetMonthIdx = ACCOUNTS_MONTHS.indexOf(
      selectedMonth as (typeof ACCOUNTS_MONTHS)[number]
    );
    if (targetMonthIdx <= 0) return baseFyOpening;
    let running = baseFyOpening;
    for (const r of mergedAllRows) {
      const m =
        r.monthName ||
        (r.billRef ? resolveAccountsBillMonth(r.billRef) : '') ||
        detectAccountsMonthFromDate(r.date) ||
        '';
      const mIdx = ACCOUNTS_MONTHS.indexOf(m as (typeof ACCOUNTS_MONTHS)[number]);
      if (mIdx >= 0 && mIdx < targetMonthIdx) {
        running = k2(running + r.col6 - r.col11);
      }
    }
    return running;
  }, [mergedAllRows, savedCbNotes, selectedMonth]);

  useEffect(() => {
    const savedOpen = savedCbNotes[`opening:${noteScopeKey}`];
    if (savedOpen !== undefined && savedOpen !== '') {
      setOpeningInput(savedOpen);
    } else if (selectedMonth === 'ALL') {
      setOpeningInput('0');
    } else {
      setOpeningInput(String(autoCarryOpening));
    }
    setPageNoInput(savedCbNotes[`page:${noteScopeKey}`] || '০১');
  }, [normFy, noteScopeKey, savedCbNotes, autoCarryOpening, selectedMonth]);

  const visibleRows = useMemo(() => {
    if (selectedMonth === 'ALL') return mergedAllRows;
    return mergedAllRows.filter((r) => {
      const m =
        r.monthName ||
        (r.billRef ? resolveAccountsBillMonth(r.billRef) : '') ||
        detectAccountsMonthFromDate(r.date) ||
        '';
      return m === selectedMonth;
    });
  }, [mergedAllRows, selectedMonth]);

  const totals = useMemo(() => {
    let sum3 = 0;
    let sum4 = 0;
    let sum5 = 0;
    let sum6 = 0;
    let sum8 = 0;
    let sum9 = 0;
    let sum10 = 0;
    let sum11 = 0;
    let sumStamp = 0;
    for (const r of visibleRows) {
      sum3 = k2(sum3 + r.col3);
      sum4 = k2(sum4 + r.col4);
      sum5 = k2(sum5 + r.col5);
      sum6 = k2(sum6 + r.col6);
      sum8 = k2(sum8 + r.col8);
      sum9 = k2(sum9 + r.col9);
      sum10 = k2(sum10 + r.col10);
      sum11 = k2(sum11 + r.col11);
      sumStamp = k2(sumStamp + (r.stampAmt || 0));
    }
    const opening = k2(accNum(openingInput));
    const grandReceipt = k2(sum6 + opening);
    const closing = k2(grandReceipt - sum11);
    const grandPayment = k2(sum11 + closing);
    return {
      sum3,
      sum4,
      sum5,
      sum6,
      sum8,
      sum9,
      sum10,
      sum11,
      sumStamp,
      opening,
      grandReceipt,
      closing,
      grandPayment,
    };
  }, [visibleRows, openingInput]);

  const handleSaveSettingsNote = () => {
    const nextNotes: Record<string, string> = {
      ...savedCbNotes,
      [`opening:${noteScopeKey}`]: String(k2(accNum(openingInput))),
      [`page:${noteScopeKey}`]: pageNoInput.trim() || '০১',
    };
    const res = onSaveNotesPrefix(normFy, 'cb:', nextNotes);
    onNotify?.(
      res.ok,
      res.ok ? 'ক্যাশ বইয়ের প্রারম্ভিক জের ও পৃষ্ঠা নং সেভ হয়েছে।' : res.error || 'ত্রুটি'
    );
  };

  const resetManualForm = () => {
    setEditingManualId(null);
    setMDate('');
    setMRcptDesc('');
    setMCol3('');
    setMCol4('');
    setMCol5('');
    setMPayDesc('');
    setMCol8('');
    setMCol9('');
    setMCol10('');
    setMRemark('');
    setShowManualForm(false);
  };

  const handleEditManualEntry = (entry: AccountsCashBookEntry) => {
    setEditingManualId(entry.id);
    setMDate(normalizeAccountsDateStr(entry.date));
    setMRcptDesc(entry.particularsReceipt || '');
    setMCol3(entry.col3Treasury ? String(entry.col3Treasury) : '');
    setMCol4(entry.col4PermAdv ? String(entry.col4PermAdv) : '');
    setMCol5(entry.col5Other ? String(entry.col5Other) : '');
    setMPayDesc(entry.particularsPayment || '');
    setMCol8(entry.col8Treasury ? String(entry.col8Treasury) : '');
    setMCol9(entry.col9PermAdv ? String(entry.col9PermAdv) : '');
    setMCol10(entry.col10Other ? String(entry.col10Other) : '');
    setMRemark(entry.remark || '');
    setShowManualForm(true);
  };

  const handleSaveManualEntry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mDate.trim()) {
      onNotify?.(false, 'তারিখ লিখুন।');
      return;
    }
    const c3 = k2(Math.max(0, accNum(mCol3)));
    const c4 = k2(Math.max(0, accNum(mCol4)));
    const c5 = k2(Math.max(0, accNum(mCol5)));
    const c8 = k2(Math.max(0, accNum(mCol8)));
    const c9 = k2(Math.max(0, accNum(mCol9)));
    const c10 = k2(Math.max(0, accNum(mCol10)));
    if (c3 + c4 + c5 + c8 + c9 + c10 <= 0) {
      onNotify?.(false, 'কমপক্ষে একটি টাকার ঘরে পরিমাণ লিখুন।');
      return;
    }
    const entry: AccountsCashBookEntry = {
      id: editingManualId || uid('cb'),
      fy: normFy,
      date: normalizeAccountsDateStr(mDate),
      particularsReceipt: mRcptDesc.trim(),
      col3Treasury: c3,
      col4PermAdv: c4,
      col5Other: c5,
      particularsPayment: mPayDesc.trim(),
      col8Treasury: c8,
      col9PermAdv: c9,
      col10Other: c10,
      remark: mRemark.trim(),
    };
    const nextList = editingManualId
      ? manualEntries.map((item) => (item.id === editingManualId ? entry : item))
      : [...manualEntries, entry];
    const res = onSaveNotesPrefix(normFy, 'cb:', {
      ...savedCbNotes,
      entries: JSON.stringify(nextList),
    });
    if (res.ok) resetManualForm();
    onNotify?.(
      res.ok,
      res.ok ? 'ক্যাশ বইয়ের এন্ট্রি সেভ হয়েছে।' : res.error || 'সেভ হয়নি।'
    );
  };

  const handleDeleteManualEntry = (id: string) => {
    const nextList = manualEntries.filter((item) => item.id !== id);
    const res = onSaveNotesPrefix(normFy, 'cb:', {
      ...savedCbNotes,
      entries: JSON.stringify(nextList),
    });
    if (res.ok) setConfirmDelId(null);
    onNotify?.(res.ok, res.ok ? 'এন্ট্রি মুছে ফেলা হয়েছে।' : res.error || 'মোছা যায়নি।');
  };

  const handleDownloadPdf = async () => {
    const el = sheetRef.current;
    if (!el) return;
    setIsGeneratingPdf(true);
    const sandboxAttr = 'data-cashbook-pdf-sandbox';
    let sandbox: HTMLDivElement | null = null;
    let sharedStyleEl: HTMLStyleElement | null = null;
    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;

      const targetW = 1123;
      const pageW = 297;
      const pageH = 210;
      const margin = 5;
      const usableW = pageW - margin * 2;
      const usableH = pageH - margin * 2;
      const pageBoxH = Math.round((targetW * usableH) / usableW);
      const padX = 20;
      const padY = 16;
      const footerStripH = 24;
      const bodyMaxH = pageBoxH - padY * 2 - footerStripH - 14;

      const reportScale = Math.max(70, Math.min(150, db.officer.reportFontScale ?? 100)) / 100;
      const tableScale = Math.max(70, Math.min(150, db.officer.tableFontScale ?? 100)) / 100;
      const tablePx = Math.round(9.5 * tableScale * 10) / 10;

      const buildCbCss = (scope: string) => `
        ${scope} .no-pdf, ${scope} .no-print { display: none !important; }
        ${scope} table.official-table {
          width: 100% !important;
          max-width: 100% !important;
          border-collapse: collapse !important;
        }
        ${scope} table.official-table th,
        ${scope} table.official-table td {
          padding: 3px 3.5px !important;
          font-size: ${tablePx}px !important;
          line-height: 1.25 !important;
          overflow-wrap: break-word !important;
        }
      `;

      sandbox = document.createElement('div');
      sandbox.setAttribute(sandboxAttr, '1');
      sandbox.style.cssText = `
        position: fixed;
        left: -99999px;
        top: 0;
        width: ${targetW}px;
        background: #ffffff;
        z-index: -1;
        pointer-events: none;
        visibility: visible;
      `;
      sandbox.style.setProperty('--report-font-scale', String(reportScale));
      sandbox.style.setProperty('--table-font-scale', String(tableScale));

      sharedStyleEl = document.createElement('style');
      sharedStyleEl.textContent = buildCbCss(`[${sandboxAttr}="1"]`);
      document.head.appendChild(sharedStyleEl);
      document.body.appendChild(sandbox);

      const measureClone = el.cloneNode(true) as HTMLElement;
      measureClone.style.width = `${targetW}px`;
      measureClone.style.minWidth = `${targetW}px`;
      measureClone.style.maxWidth = `${targetW}px`;
      measureClone.style.border = 'none';
      measureClone.style.borderRadius = '0';
      measureClone.style.boxShadow = 'none';
      measureClone.style.margin = '0';
      measureClone.style.overflow = 'visible';
      measureClone.style.background = '#ffffff';
      measureClone.style.padding = `${padY}px ${padX}px`;
      sandbox.appendChild(measureClone);

      const headerEl = measureClone.querySelector('[data-cb-role="header"]') as HTMLElement | null;
      const srcTable = measureClone.querySelector('table.official-table') as HTMLTableElement | null;
      const summaryEl = measureClone.querySelector('[data-cb-role="summary"]') as HTMLElement | null;
      const signEl = measureClone.querySelector('[data-cb-role="sign"]') as HTMLElement | null;

      if (!srcTable) {
        throw new Error('ক্যাশ বই টেবিল পাওয়া যায়নি।');
      }

      const outerHeight = (node: HTMLElement | null, extra = 0): number => {
        if (!node) return 0;
        const cs = window.getComputedStyle(node);
        const mt = parseFloat(cs.marginTop || '0') || 0;
        const mb = parseFloat(cs.marginBottom || '0') || 0;
        return Math.ceil(node.getBoundingClientRect().height + mt + mb + extra);
      };

      const headerH = outerHeight(headerEl, 6);
      const summaryH = outerHeight(summaryEl, 10);
      const signH = outerHeight(signEl, 12);

      const createContBar = () => {
        const bar = document.createElement('div');
        bar.style.cssText =
          'border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 6px; display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; color: #1e293b;';
        const left = document.createElement('span');
        left.textContent = `${shortOfficeLabel} অফিসের ক্যাশ বহি · অর্থবছরঃ ${toBnDigits(normFy)}${selectedMonth !== 'ALL' ? ` (${selectedMonth})` : ''}`;
        const right = document.createElement('span');
        right.textContent = 'বাংলাদেশ ফরম নং - ৩৭৬ (চলমান পাতা)';
        right.style.fontWeight = '600';
        right.style.color = '#64748b';
        bar.appendChild(left);
        bar.appendChild(right);
        return bar;
      };

      const tmpCont = createContBar();
      sandbox.appendChild(tmpCont);
      const contHeaderH = outerHeight(tmpCont, 6);
      tmpCont.remove();

      const srcThead = srcTable.querySelector('thead');
      const srcTbody = srcTable.querySelector('tbody');
      const theadH = srcThead ? Math.ceil(srcThead.getBoundingClientRect().height) : 0;

      // Measure exact widths of the 12 columns from row index 2 ('১'..'১২') in thead
      const theadRows = srcThead ? Array.from(srcThead.querySelectorAll('tr')) : [];
      const colIndexRow = theadRows[theadRows.length - 1];
      const colWidths = colIndexRow
        ? Array.from(colIndexRow.children).map((c) => Math.round(c.getBoundingClientRect().width * 10) / 10)
        : [];

      const allBodyTrs = srcTbody
        ? (Array.from(srcTbody.children).filter((ch) => ch.tagName === 'TR') as HTMLTableRowElement[])
        : [];
      const totalsTr = allBodyTrs.find((tr) => tr.getAttribute('data-cb-row') === 'totals') || null;
      const dataTrs = allBodyTrs.filter((tr) => tr !== totalsTr);
      const totalsTrH = totalsTr ? Math.ceil(totalsTr.getBoundingClientRect().height) : 0;

      // Group dataTrs by receiptRowSpan so anchor + continuation rows never lose receipt/remark cells
      type RowGroup = { rows: HTMLTableRowElement[]; heights: number[]; totalH: number };
      const groups: RowGroup[] = [];
      for (const tr of dataTrs) {
        const h = Math.ceil(tr.getBoundingClientRect().height);
        const isContRow = tr.getAttribute('data-cb-cont') === '1';
        if (isContRow && groups.length > 0) {
          const lastGrp = groups[groups.length - 1];
          lastGrp.rows.push(tr);
          lastGrp.heights.push(h);
          lastGrp.totalH += h;
        } else {
          groups.push({ rows: [tr], heights: [h], totalH: h });
        }
      }

      // Build sliced row batches; split tall receiptRowSpan groups safely if needed
      interface TableSliceRow {
        tr: HTMLTableRowElement;
        isClonedContAnchor?: boolean;
        anchorSourceTr?: HTMLTableRowElement;
        forcedRowSpan?: number;
      }
      interface PagePlan {
        isFirst: boolean;
        sliceRows: TableSliceRow[];
        includeTotalsRow: boolean;
        includeSummary: boolean;
        includeSign: boolean;
        usedH: number;
      }

      // Expand groups into atomic units or cleanly split oversized groups across page height
      const expandGroupForCapacity = (
        grp: RowGroup,
        availFirstH: number,
        freshPageMaxRowsH: number
      ): TableSliceRow[][] => {
        if (grp.rows.length <= 1 || grp.totalH <= freshPageMaxRowsH) {
          return [
            grp.rows.map((tr, i) => ({
              tr,
              anchorSourceTr: i === 0 ? grp.rows[0] : undefined,
              forcedRowSpan: i === 0 ? grp.rows.length : undefined,
            })),
          ];
        }
        // Oversized multi-row receipt group -> split cleanly across sub-rows, cloning receipt & remark cells
        const chunks: TableSliceRow[][] = [];
        let idx = 0;
        let cap = availFirstH > 60 ? availFirstH : freshPageMaxRowsH;
        while (idx < grp.rows.length) {
          const chunkRows: TableSliceRow[] = [];
          let sumH = 0;
          const startIdx = idx;
          while (idx < grp.rows.length && (chunkRows.length === 0 || sumH + grp.heights[idx] <= cap)) {
            sumH += grp.heights[idx];
            idx++;
          }
          const spanLen = idx - startIdx;
          for (let j = startIdx; j < idx; j++) {
            chunkRows.push({
              tr: grp.rows[j],
              isClonedContAnchor: j === startIdx && startIdx > 0,
              anchorSourceTr: j === startIdx ? grp.rows[0] : undefined,
              forcedRowSpan: j === startIdx ? spanLen : undefined,
            });
          }
          chunks.push(chunkRows);
          cap = freshPageMaxRowsH;
        }
        return chunks;
      };

      const plans: PagePlan[] = [
        {
          isFirst: true,
          sliceRows: [],
          includeTotalsRow: false,
          includeSummary: false,
          includeSign: false,
          usedH: headerH + theadH + 8,
        },
      ];
      const curPlan = () => plans[plans.length - 1];
      const openNewPlan = (withTable = true) => {
        plans.push({
          isFirst: false,
          sliceRows: [],
          includeTotalsRow: false,
          includeSummary: false,
          includeSign: false,
          usedH: contHeaderH + (withTable ? theadH : 0) + 8,
        });
      };

      const freshRowsMaxH = Math.max(120, bodyMaxH - contHeaderH - theadH - 12);

      for (const grp of groups) {
        const p = curPlan();
        const availOnCur = bodyMaxH - p.usedH;
        if (grp.totalH <= freshRowsMaxH) {
          if (p.sliceRows.length > 0 && p.usedH + grp.totalH > bodyMaxH) {
            openNewPlan(true);
          }
          const target = curPlan();
          grp.rows.forEach((tr, i) => {
            target.sliceRows.push({
              tr,
              anchorSourceTr: i === 0 ? grp.rows[0] : undefined,
              forcedRowSpan: i === 0 ? grp.rows.length : undefined,
            });
          });
          target.usedH += grp.totalH;
        } else {
          if (p.sliceRows.length > 0 && availOnCur < Math.min(100, grp.heights[0] + 20)) {
            openNewPlan(true);
          }
          const activeP = curPlan();
          const chunks = expandGroupForCapacity(grp, Math.max(80, bodyMaxH - activeP.usedH), freshRowsMaxH);
          chunks.forEach((ch, cIdx) => {
            if (cIdx > 0) openNewPlan(true);
            const t = curPlan();
            const chH = ch.reduce((s, sr) => s + Math.ceil(sr.tr.getBoundingClientRect().height), 0);
            t.sliceRows.push(...ch);
            t.usedH += chH;
          });
        }
      }

      // Place Totals TR + Summary + Sign cleanly without touching the footer
      const last = curPlan();
      const postBlockH = summaryH + signH;
      if (totalsTr) {
        if (last.usedH + totalsTrH <= bodyMaxH) {
          last.includeTotalsRow = true;
          last.usedH += totalsTrH;
        } else {
          openNewPlan(true);
          curPlan().includeTotalsRow = true;
          curPlan().usedH += totalsTrH;
        }
      }

      const tailPlan = curPlan();
      if (tailPlan.usedH + postBlockH <= bodyMaxH) {
        tailPlan.includeSummary = Boolean(summaryEl);
        tailPlan.includeSign = Boolean(signEl);
        tailPlan.usedH += postBlockH;
      } else if (tailPlan.usedH + summaryH <= bodyMaxH) {
        tailPlan.includeSummary = Boolean(summaryEl);
        tailPlan.usedH += summaryH;
        if (signEl) {
          openNewPlan(false);
          curPlan().includeSign = true;
          curPlan().usedH += signH;
        }
      } else {
        openNewPlan(false);
        curPlan().includeSummary = Boolean(summaryEl);
        curPlan().includeSign = Boolean(signEl);
        curPlan().usedH += postBlockH;
      }

      const materializeTableSlice = (
        sliceRows: TableSliceRow[],
        includeTotalsRow: boolean
      ): HTMLTableElement => {
        const tbl = srcTable.cloneNode(false) as HTMLTableElement;
        tbl.style.width = '100%';
        tbl.style.maxWidth = '100%';
        if (colWidths.length === 12) {
          tbl.style.tableLayout = 'fixed';
          const cg = document.createElement('colgroup');
          for (const w of colWidths) {
            const col = document.createElement('col');
            col.style.width = `${w}px`;
            cg.appendChild(col);
          }
          tbl.appendChild(cg);
        }
        if (srcThead) {
          tbl.appendChild(srcThead.cloneNode(true));
        }
        const tb = document.createElement('tbody');
        if (srcTbody) tb.className = srcTbody.className;

        for (const sr of sliceRows) {
          if (sr.isClonedContAnchor && sr.anchorSourceTr) {
            // Continuation row of a split receiptRowSpan group: reconstruct 12-cell row cleanly
            const newTr = sr.tr.cloneNode(true) as HTMLTableRowElement;
            const anchorCells = Array.from(sr.anchorSourceTr.children) as HTMLTableCellElement[];
            // Anchor has 12 cells: 0..5 receipt, 6..10 payment, 11 remark
            const remarkClone = anchorCells[11]?.cloneNode(true) as HTMLTableCellElement | undefined;
            if (remarkClone) {
              if (sr.forcedRowSpan && sr.forcedRowSpan > 1) {
                remarkClone.setAttribute('rowspan', String(sr.forcedRowSpan));
              } else {
                remarkClone.removeAttribute('rowspan');
              }
              newTr.appendChild(remarkClone);
            }
            for (let ci = 5; ci >= 0; ci--) {
              const rc = anchorCells[ci]?.cloneNode(true) as HTMLTableCellElement | undefined;
              if (!rc) continue;
              if (sr.forcedRowSpan && sr.forcedRowSpan > 1) {
                rc.setAttribute('rowspan', String(sr.forcedRowSpan));
              } else {
                rc.removeAttribute('rowspan');
              }
              if (ci === 1) {
                const badge = document.createElement('div');
                badge.textContent = '(পূর্ব পৃষ্ঠার চলমান)';
                badge.style.cssText = 'font-size: 8.5px; color: #64748b; font-weight: 600;';
                rc.appendChild(badge);
              }
              newTr.insertBefore(rc, newTr.firstChild);
            }
            tb.appendChild(newTr);
          } else {
            const clonedTr = sr.tr.cloneNode(true) as HTMLTableRowElement;
            if (sr.forcedRowSpan !== undefined && clonedTr.children.length >= 12) {
              const cells = Array.from(clonedTr.children) as HTMLTableCellElement[];
              for (const ci of [0, 1, 2, 3, 4, 5, 11]) {
                if (!cells[ci]) continue;
                if (sr.forcedRowSpan > 1) cells[ci].setAttribute('rowspan', String(sr.forcedRowSpan));
                else cells[ci].removeAttribute('rowspan');
              }
            }
            tb.appendChild(clonedTr);
          }
        }

        if (includeTotalsRow && totalsTr) {
          tb.appendChild(totalsTr.cloneNode(true));
        }
        tbl.appendChild(tb);
        return tbl;
      };

      const buildPageBox = (plan: PagePlan, pageNum: number, totalPages: number) => {
        const box = document.createElement('div');
        box.className = 'official-report-sheet';
        box.setAttribute(sandboxAttr, '1');
        box.style.cssText = `
          width: ${targetW}px;
          height: ${pageBoxH}px;
          padding: ${padY}px ${padX}px;
          background: #ffffff;
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          overflow: hidden;
          box-sizing: border-box;
        `;
        box.style.setProperty('--report-font-scale', String(reportScale));
        box.style.setProperty('--table-font-scale', String(tableScale));

        const mainWrap = document.createElement('div');
        mainWrap.style.cssText = 'flex: 1 1 auto; overflow: hidden; min-height: 0; padding-bottom: 6px;';

        if (plan.isFirst && headerEl) {
          mainWrap.appendChild(headerEl.cloneNode(true));
        } else if (!plan.isFirst) {
          mainWrap.appendChild(createContBar());
        }

        if (plan.sliceRows.length > 0 || plan.includeTotalsRow) {
          mainWrap.appendChild(materializeTableSlice(plan.sliceRows, plan.includeTotalsRow));
        }
        if (plan.includeSummary && summaryEl) {
          const sClone = summaryEl.cloneNode(true) as HTMLElement;
          sClone.style.marginTop = '10px';
          mainWrap.appendChild(sClone);
        }
        if (plan.includeSign && signEl) {
          const sigClone = signEl.cloneNode(true) as HTMLElement;
          sigClone.style.marginTop = '18px';
          mainWrap.appendChild(sigClone);
        }
        box.appendChild(mainWrap);

        const footer = document.createElement('div');
        footer.style.cssText = `
          flex: 0 0 auto;
          height: ${footerStripH}px;
          border-top: 1px solid #cbd5e1;
          padding-top: 4px;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 10px;
          color: #475569;
        `;
        const fLeft = document.createElement('span');
        fLeft.textContent = `অফিসার ক্যাশ বই (বাংলাদেশ ফরম নং-৩৭৬) · অর্থবছরঃ ${toBnDigits(normFy)}${selectedMonth !== 'ALL' ? ` · ${selectedMonth}` : ''}`;
        const fRight = document.createElement('span');
        fRight.textContent = `পৃষ্ঠা ${toBnDigits(pageNum)} / ${toBnDigits(totalPages)}`;
        fRight.style.fontWeight = '700';
        footer.appendChild(fLeft);
        footer.appendChild(fRight);
        box.appendChild(footer);

        return { box, mainWrap };
      };

      // Verify rendered DOM fit in sandbox; if any page's mainWrap overflows, push tail blocks cleanly
      let guardIter = 0;
      while (guardIter < 8) {
        guardIter++;
        let hadOverflow = false;
        for (let pi = 0; pi < plans.length; pi++) {
          const { box, mainWrap } = buildPageBox(plans[pi], pi + 1, plans.length);
          sandbox.appendChild(box);
          const overflowed = mainWrap.scrollHeight > mainWrap.clientHeight + 1;
          box.remove();
          if (!overflowed) continue;

          hadOverflow = true;
          const p = plans[pi];
          if (p.includeSign && (p.includeSummary || p.includeTotalsRow || p.sliceRows.length > 0)) {
            p.includeSign = false;
            const nextP: PagePlan = {
              isFirst: false,
              sliceRows: [],
              includeTotalsRow: false,
              includeSummary: false,
              includeSign: true,
              usedH: contHeaderH + signH,
            };
            plans.splice(pi + 1, 0, nextP);
            break;
          }
          if (p.includeSummary && (p.includeTotalsRow || p.sliceRows.length > 0)) {
            p.includeSummary = false;
            const moveSign = p.includeSign;
            p.includeSign = false;
            plans.splice(pi + 1, 0, {
              isFirst: false,
              sliceRows: [],
              includeTotalsRow: false,
              includeSummary: true,
              includeSign: moveSign,
              usedH: contHeaderH + summaryH + (moveSign ? signH : 0),
            });
            break;
          }
          if (p.includeTotalsRow && p.sliceRows.length > 0) {
            p.includeTotalsRow = false;
            const moveSummary = p.includeSummary;
            const moveSign = p.includeSign;
            p.includeSummary = false;
            p.includeSign = false;
            plans.splice(pi + 1, 0, {
              isFirst: false,
              sliceRows: [],
              includeTotalsRow: true,
              includeSummary: moveSummary,
              includeSign: moveSign,
              usedH: contHeaderH + theadH + totalsTrH,
            });
            break;
          }
          if (p.sliceRows.length > 1) {
            // Move last row (or whole continuation sub-group starting at its anchor) onto next page
            let splitAt = p.sliceRows.length - 1;
            while (
              splitAt > 0 &&
              p.sliceRows[splitAt].tr.getAttribute('data-cb-cont') === '1' &&
              !p.sliceRows[splitAt].isClonedContAnchor
            ) {
              splitAt--;
            }
            if (splitAt === 0) splitAt = p.sliceRows.length - 1;

            // Find preceding anchor for forcedRowSpan / anchorSourceTr propagation
            let prevAnchorIdx = splitAt - 1;
            while (prevAnchorIdx > 0 && !p.sliceRows[prevAnchorIdx].anchorSourceTr) {
              prevAnchorIdx--;
            }
            const sharedAnchor = p.sliceRows[prevAnchorIdx]?.anchorSourceTr;

            const movedRows = p.sliceRows.splice(splitAt);
            if (movedRows[0] && movedRows[0].tr.getAttribute('data-cb-cont') === '1') {
              // Update previous anchor's rowSpan on current page
              if (p.sliceRows[prevAnchorIdx]) {
                p.sliceRows[prevAnchorIdx] = {
                  ...p.sliceRows[prevAnchorIdx],
                  forcedRowSpan: splitAt - prevAnchorIdx,
                };
              }
              let contLen = 1;
              while (
                contLen < movedRows.length &&
                movedRows[contLen].tr.getAttribute('data-cb-cont') === '1' &&
                !movedRows[contLen].isClonedContAnchor
              ) {
                contLen++;
              }
              movedRows[0] = {
                ...movedRows[0],
                isClonedContAnchor: true,
                anchorSourceTr: movedRows[0].anchorSourceTr || sharedAnchor,
                forcedRowSpan: contLen,
              };
            }
            const nextTarget = plans[pi + 1];
            if (nextTarget && !nextTarget.isFirst) {
              nextTarget.sliceRows.unshift(...movedRows);
            } else {
              plans.splice(pi + 1, 0, {
                isFirst: false,
                sliceRows: movedRows,
                includeTotalsRow: p.includeTotalsRow,
                includeSummary: p.includeSummary,
                includeSign: p.includeSign,
                usedH: contHeaderH + theadH,
              });
              p.includeTotalsRow = false;
              p.includeSummary = false;
              p.includeSign = false;
            }
            break;
          }
        }
        if (!hadOverflow) break;
      }

      const pdf = new jsPDF({
        unit: 'mm',
        format: 'a4',
        orientation: 'landscape',
        compress: true,
      });

      const totalPages = plans.length;
      for (let pIdx = 0; pIdx < totalPages; pIdx++) {
        const { box } = buildPageBox(plans[pIdx], pIdx + 1, totalPages);
        sandbox.appendChild(box);
        const pageCv = await html2canvas(box, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: targetW,
          height: pageBoxH,
          windowWidth: targetW,
          windowHeight: pageBoxH,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc, clonedPage) => {
            clonedDoc.documentElement.style.setProperty('--report-font-scale', String(reportScale));
            clonedDoc.documentElement.style.setProperty('--table-font-scale', String(tableScale));
            clonedDoc.documentElement.style.width = `${targetW}px`;
            clonedDoc.documentElement.style.height = `${pageBoxH}px`;
            clonedDoc.documentElement.style.margin = '0';
            clonedDoc.documentElement.style.padding = '0';
            clonedDoc.documentElement.style.overflow = 'hidden';

            clonedDoc.body.style.width = `${targetW}px`;
            clonedDoc.body.style.height = `${pageBoxH}px`;
            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.overflow = 'hidden';
            clonedDoc.body.style.background = '#ffffff';

            clonedPage.style.position = 'static';
            clonedPage.style.left = '0';
            clonedPage.style.top = '0';
            clonedDoc.body.replaceChildren(clonedPage);

            const st = clonedDoc.createElement('style');
            st.textContent = buildCbCss(`[${sandboxAttr}="1"]`);
            clonedDoc.head.appendChild(st);
          },
        });
        box.remove();
        if (pIdx > 0) pdf.addPage();
        pdf.addImage(pageCv.toDataURL('image/jpeg', 0.96), 'JPEG', margin, margin, usableW, usableH);
      }

      const cleanName = `CashBook_376_${selectedMonth}_${normFy}.pdf`.replace(/[^\w\-.]+/g, '_');
      triggerBlobDownload(pdf.output('blob'), cleanName);
      onNotify?.(true, 'ক্যাশ বই পিডিএফ ডাউনলোড হয়েছে।');
    } catch (err) {
      onNotify?.(
        false,
        `পিডিএফ তৈরি হয়নি: ${err instanceof Error ? err.message : 'ত্রুটি'}`
      );
    } finally {
      if (sandbox && sandbox.parentNode) sandbox.parentNode.removeChild(sandbox);
      if (sharedStyleEl && sharedStyleEl.parentNode) sharedStyleEl.parentNode.removeChild(sharedStyleEl);
      setIsGeneratingPdf(false);
    }
  };

  const shortOfficeLabel = useMemo(() => {
    const raw = (accounts.settings.office || '').trim();
    if (!raw) return 'উপজেলা খাদ্য নিয়ন্ত্রকের';
    return raw.endsWith('র') || raw.endsWith('য়') ? raw : raw;
  }, [accounts.settings.office]);

  return (
    <div className="space-y-3">
      {/* Control Toolbar */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-3.5 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 font-bold text-slate-900">
              <BookOpen className="h-4 w-4 text-[#E2136E]" />
              <span>অফিসার ক্যাশ বই (ফরম নং-৩৭৬)</span>
            </div>

            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 font-bold text-[#E2136E]"
            >
              <option value="ALL">সকল মাস ({toBnDigits(normFy)})</option>
              {ACCOUNTS_MONTHS.map((m) => (
                <option key={m} value={m}>
                  {m} মাস
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOldBasicPanel((v) => !v)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 font-bold text-indigo-900 cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>পুরানো বেসিক (জুন–সেপ্টেম্বর)</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (showManualForm) resetManualForm();
                else setShowManualForm(true);
              }}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-[#E2136E] bg-rose-50 hover:bg-rose-100 px-3 py-1.5 font-bold text-[#E2136E] cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{showManualForm ? 'ফরম বন্ধ করুন' : 'ম্যানুয়াল এন্ট্রি (জমা/অগ্রিম)'}</span>
            </button>

            <button
              type="button"
              onClick={() => triggerSafePrint()}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 font-bold text-slate-800 cursor-pointer whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              disabled={isGeneratingPdf}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 font-bold text-emerald-900 cursor-pointer whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isGeneratingPdf ? 'তৈরি হচ্ছে...' : 'পিডিএফ (A4)'}</span>
            </button>
          </div>
        </div>

        {/* Opening Balance & Page No */}
        <div className="flex flex-wrap items-end justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                প্রারম্ভিক মোট (টাকা)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={openingInput}
                onChange={(e) => setOpeningInput(e.target.value)}
                placeholder="০"
                className="w-32 min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1">
                পৃষ্ঠা নং
              </label>
              <input
                type="text"
                value={pageNoInput}
                onChange={(e) => setPageNoInput(e.target.value)}
                className="w-20 min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-center font-bold"
              />
            </div>

            <button
              type="button"
              onClick={handleSaveSettingsNote}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 font-bold text-white cursor-pointer whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" />
              <span>জের ও পৃষ্ঠা সেভ</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-slate-600 tabular-nums">
            <span>
              মোট এন্ট্রি: <strong className="text-slate-900">{toBnDigits(visibleRows.length)}</strong>
            </span>
            <span className="inline-flex items-center gap-1 text-amber-800">
              <Stamp className="h-3.5 w-3.5" />
              <span>
                মোট স্ট্যাম্প কর্তন: <strong>{formatInrZeroBn(totals.sumStamp)}</strong>
              </span>
            </span>
            <span>
              সমাপ্তি জের:{' '}
              <strong className="text-emerald-800">{formatInrZeroBn(totals.closing)}</strong>
            </span>
          </div>
        </div>
        {pendingNonProcCount > 0 && (
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-1.5 text-[11px] font-medium text-amber-900">
            অপেক্ষমাণ (অনুত্তোলিত) বিল: <strong>{toBnDigits(pendingNonProcCount)}টি</strong> — &ldquo;বিল উত্তোলন&rdquo; সেকশন থেকে উত্তোলনের তারিখ দিয়ে অনুমোদন করলে ক্যাশ বুকে যুক্ত হবে।
          </div>
        )}
      </div>

      {/* Period-Specific Old Basic Configurator (Jun-Sep vs Oct+) */}
      {showOldBasicPanel && (
        <div className="no-print rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-indigo-200/70">
            <div>
              <div className="font-bold text-indigo-950">
                পুরানো বেসিক সেটআপ (জুন, জুলাই, আগস্ট, সেপ্টেম্বর) বনাম অক্টোবর+ সর্বশেষ বেসিক
              </div>
              <div className="text-[11px] text-indigo-800 mt-0.5">
                জুন–সেপ্টেম্বর মাসের প্রতিটি অর্থনৈতিক খাতের এন্ট্রি জুলাই বিপি বিবরণীর পুরানো বেসিক অনুযায়ী এবং অক্টোবর থেকে পে-মাস্টারের সর্বশেষ বেসিক অনুযায়ী আলাদাভাবে হিসাব হবে।
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowOldBasicPanel(false)}
              className="p-1 rounded-lg border border-slate-300 bg-white text-slate-600 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {octPlusRoster.length === 0 ? (
            <div className="text-slate-600 py-2">
              এই অর্থবছরের পে-মাস্টার বা বেতন বিবরণীতে কোনো কর্মকর্তা/কর্মচারী পাওয়া যায়নি।
            </div>
          ) : (
            <>
              <div className="overflow-x-auto rounded-xl border border-indigo-200 bg-white">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="bg-indigo-50 text-indigo-950 border-b border-indigo-200">
                      <th className="text-left px-2.5 py-2">নাম ও পদবি</th>
                      <th className="text-right px-2.5 py-2">অক্টোবর+ বেসিক (পে-মাস্টার)</th>
                      <th className="text-right px-2.5 py-2">জুন–সেপ্টেম্বর পুরানো বেসিক (টাকা)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {[...octPlusRoster]
                      .sort((a, b) => {
                        const pa = isPriorityOldBasicName(a.name) ? 0 : 1;
                        const pb = isPriorityOldBasicName(b.name) ? 0 : 1;
                        return pa - pb;
                      })
                      .map((emp) => {
                        const normKey = normBnText(emp.name);
                        const octBasic =
                          emp.codeWeights.get('3111101') ||
                          emp.codeWeights.get('3111201') ||
                          emp.basicWeight ||
                          0;
                        const priority = isPriorityOldBasicName(emp.name);
                        return (
                          <tr key={emp.empId || emp.name} className={priority ? 'bg-amber-50/50' : ''}>
                            <td className="px-2.5 py-1.5 font-semibold text-slate-900">
                              {emp.name}
                              {emp.desig ? (
                                <span className="text-slate-500 font-normal"> ({emp.desig})</span>
                              ) : null}
                            </td>
                            <td className="px-2.5 py-1.5 text-right text-slate-700">
                              {formatInrZeroBn(octBasic)}
                            </td>
                            <td className="px-2.5 py-1.5 text-right">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={oldBasicDraft[normKey] ?? ''}
                                onChange={(e) =>
                                  setOldBasicDraft((prev) => ({
                                    ...prev,
                                    [normKey]: e.target.value,
                                  }))
                                }
                                placeholder={octBasic > 0 ? String(octBasic) : '০'}
                                className="w-32 min-h-[32px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                              />
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                <div className="text-slate-700 tabular-nums">
                  {julyMexpBasicTotal > 0 && (
                    <>
                      <span>
                        জুলাই প্রকৃত ব্যয় (৩১১১১০১+৩১১১২০১):{' '}
                        <strong className="text-indigo-950">{formatInrZeroBn(julyMexpBasicTotal)}</strong>
                      </span>
                      <span className="mx-2 text-slate-400">·</span>
                    </>
                  )}
                  <span>
                    নির্ধারিত পুরানো বেসিক যোগফল:{' '}
                    <strong className="text-emerald-800">
                      {formatInrZeroBn(
                        Object.values(oldBasicDraft).reduce((s, v) => k2(s + accNum(v)), 0)
                      )}
                    </strong>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleSaveOldBasics}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-indigo-700 hover:bg-indigo-800 px-3.5 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>পুরানো বেসিক সেভ করুন</span>
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Manual Entry Drawer/Form */}
      {showManualForm && (
        <form
          onSubmit={handleSaveManualEntry}
          className="no-print rounded-2xl border-2 border-[#E2136E]/30 bg-rose-50/30 p-4 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-rose-200/70">
            <span className="font-bold text-[#E2136E]">
              {editingManualId
                ? 'ক্যাশ বইয়ের ম্যানুয়াল এন্ট্রি এডিট করুন'
                : 'নতুন ম্যানুয়াল ক্যাশ বই এন্ট্রি (ট্রেজারী জমা / স্থায়ী অগ্রিম / ক্যাশ হাতে)'}
            </span>
            <button
              type="button"
              onClick={resetManualForm}
              className="p-1 rounded-lg border border-slate-300 bg-white text-slate-600 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div>
              <label className="block font-bold text-slate-700 mb-1">১. তারিখ *</label>
              <input
                type="date"
                value={toHtmlDateInputValue(mDate)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setMDate(e.target.value)}
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 cursor-pointer"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-bold text-slate-700 mb-1">২. প্রাপ্তির বিবরণ</label>
              <input
                type="text"
                value={mRcptDesc}
                onChange={(e) => setMRcptDesc(e.target.value)}
                placeholder="যেমন: স্থায়ী অগ্রিম বা চালান আদায়..."
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">১২. মন্তব্য</label>
              <input
                type="text"
                value={mRemark}
                onChange={(e) => setMRemark(e.target.value)}
                placeholder="বিস্তারিত মন্তব্য"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ৩. ট্রেজারী জমাযোগ্য (প্রাপ্তি)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol3}
                onChange={(e) => setMCol3(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ৪. ক্ষতিপূরণকৃত স্থায়ী অগ্রিম (প্রাপ্তি)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol4}
                onChange={(e) => setMCol4(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ৫. অন্যান্য পাওনা/ট্রেজারী (প্রাপ্তি)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol5}
                onChange={(e) => setMCol5(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">৭. খরচের বিবরণ</label>
              <input
                type="text"
                value={mPayDesc}
                onChange={(e) => setMPayDesc(e.target.value)}
                placeholder="যেমন: চালান নং... মাধ্যমে ট্রেজারীতে প্রেরণ"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ৮. ট্রেজারীতে প্রেরিত টাকা (পরিশোধ)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol8}
                onChange={(e) => setMCol8(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ৯. স্থায়ী অগ্রিম (পরিশোধ)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol9}
                onChange={(e) => setMCol9(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ১০. অন্যান্যকে প্রদত্ত (পরিশোধ)
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={mCol10}
                onChange={(e) => setMCol10(e.target.value)}
                placeholder="০"
                className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-right font-bold tabular-nums"
              />
            </div>

            <div className="flex items-end justify-end gap-2">
              <button
                type="button"
                onClick={resetManualForm}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সেভ করুন</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Printable Official Bangladesh Form No. 376 */}
      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 overflow-x-auto text-xs text-slate-900"
        >
        <div data-cb-role="header">
          <div className="text-right text-[11px] font-semibold text-slate-800 mb-1">
            বাংলাদেশ ফরম নং - ৩৭৬
          </div>

          <div className="text-center leading-snug mb-2">
            <div className="text-xs sm:text-sm font-semibold">
              {shortOfficeLabel} অফিসের
            </div>
            <div className="text-lg sm:text-xl font-extrabold tracking-wide mt-0.5">
              ক্যাশ বহি
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-700 mt-1">
              <span>
                অর্থবছরঃ {toBnDigits(normFy)}
                {selectedMonth !== 'ALL' ? ` (${selectedMonth} মাস)` : ''}
              </span>
              <span>পৃষ্ঠা নং- {toBnDigits(pageNoInput || '০১')}</span>
            </div>
          </div>
        </div>

        <table className="official-table official-table--compact text-[10.5px] leading-snug">
          <thead>
            <tr>
              <th rowSpan={2} className="w-[72px]">
                তারিখ
              </th>
              <th rowSpan={2} className="min-w-[140px]">
                প্রাপ্তির বিবরণ
              </th>
              <th colSpan={4}>প্রাপ্তি</th>
              <th colSpan={5}>পরিশোধ</th>
              <th rowSpan={2} className="min-w-[105px]">
                মন্তব্য (সমাপ্তি জের ইত্যাদির বিস্তারিত বিবরণ)
              </th>
            </tr>
            <tr>
              <th className="w-[74px]">ট্রেজারী জমা করার যোগ্য টাকা</th>
              <th className="w-[74px]">ট্রেজারী হইতে ক্ষতিপূরণকৃত স্থায়ী অগ্রিম</th>
              <th className="w-[84px]">
                অন্যান্য পাওনা টাকা ট্রেজারী হইতে অথবা অন্য সূত্র হইতে গৃহীত
              </th>
              <th className="w-[76px]">মোট</th>
              <th className="min-w-[140px]">খরচের বিবরণ</th>
              <th className="w-[74px]">ট্রেজারীতে প্রেরিত টাকা</th>
              <th className="w-[68px]">স্থায়ী অগ্রিম</th>
              <th className="w-[84px]">
                ট্রেজারী অথবা অন্য উপায়ে প্রাপ্ত টাকা হইতে অন্যান্যকে প্রদত্ত
              </th>
              <th className="w-[76px]">মোট</th>
            </tr>
            <tr className="text-[10px] text-center bg-slate-50 font-bold">
              {['১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯', '১০', '১১', '১২'].map((n) => (
                <td key={n}>{n}</td>
              ))}
            </tr>
          </thead>

          <tbody className="tabular-nums">
            {visibleRows.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-8 text-center text-slate-500">
                  {toBnDigits(normFy)} অর্থবছরে{' '}
                  {selectedMonth !== 'ALL' ? `${selectedMonth} মাসে ` : ''}কোনো উত্তোলিত বিল বা
                  ক্যাশ বই এন্ট্রি পাওয়া যায়নি।
                </td>
              </tr>
            ) : (
              visibleRows.map((r) => (
                <tr
                  key={r.id}
                  data-cb-anchor={r.hideReceiptCell ? undefined : '1'}
                  data-cb-cont={r.hideReceiptCell ? '1' : undefined}
                >
                  {!r.hideReceiptCell && (
                    <>
                      <td
                        rowSpan={r.receiptRowSpan}
                        className="text-center whitespace-nowrap align-top"
                      >
                        {toBnDigits(normalizeAccountsDateStr(r.date))}
                      </td>
                      <td rowSpan={r.receiptRowSpan} className="text-left align-top">
                        <div className="font-semibold">{r.particularsReceipt}</div>
                        {r.particularsReceiptLines && r.particularsReceiptLines.length > 0 && (
                          <div className="mt-0.5 space-y-0.5 text-[0.9em] text-slate-700 leading-snug">
                            {r.particularsReceiptLines.map((line, lIdx) => (
                              <div key={lIdx}>{line}</div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td rowSpan={r.receiptRowSpan} className="text-right align-top">
                        {fmtCellAmt(r.col3)}
                      </td>
                      <td rowSpan={r.receiptRowSpan} className="text-right align-top">
                        {fmtCellAmt(r.col4)}
                      </td>
                      <td rowSpan={r.receiptRowSpan} className="text-right align-top">
                        {fmtCellAmt(r.col5)}
                      </td>
                      <td rowSpan={r.receiptRowSpan} className="text-right font-bold align-top">
                        {fmtCellAmt(r.col6)}
                      </td>
                    </>
                  )}
                  <td className="text-left align-top">
                    <div className="font-semibold">{r.particularsPayment}</div>
                    {r.particularsPaymentLines && r.particularsPaymentLines.length > 0 && (
                      <div className="mt-0.5 space-y-0.5 text-[0.9em] text-slate-700 leading-snug">
                        {r.particularsPaymentLines.map((line, lIdx) => (
                          <div key={lIdx}>{line}</div>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="text-right align-top">{fmtCellAmt(r.col8)}</td>
                  <td className="text-right align-top">{fmtCellAmt(r.col9)}</td>
                  <td className="text-right align-top">{fmtCellAmt(r.col10)}</td>
                  <td className="text-right font-bold align-top">{fmtCellAmt(r.col11)}</td>
                  {!r.hideReceiptCell && (
                    <td rowSpan={r.receiptRowSpan} className="text-left text-[10px] align-top">
                      <div>{r.remark}</div>
                      {r.source === 'manual' && r.manualEntry && (
                        <div className="no-print no-pdf mt-1 flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditManualEntry(r.manualEntry!)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[9.5px] font-bold text-slate-700 cursor-pointer inline-flex items-center gap-0.5"
                          >
                            <Edit3 className="h-2.5 w-2.5" />
                            <span>এডিট</span>
                          </button>
                          {confirmDelId === r.manualEntry.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteManualEntry(r.manualEntry!.id)}
                                className="rounded bg-rose-700 px-1.5 py-0.5 text-[9.5px] font-bold text-white cursor-pointer"
                              >
                                নিশ্চিত
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDelId(null)}
                                className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[9.5px] font-bold cursor-pointer"
                              >
                                না
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelId(r.manualEntry!.id)}
                              className="rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[9.5px] font-bold text-rose-700 cursor-pointer inline-flex items-center gap-0.5"
                            >
                              <Trash2 className="h-2.5 w-2.5" />
                              <span>মুছুন</span>
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  )}
                </tr>
              ))
            )}

            {/* Column Totals Row */}
            <tr data-cb-row="totals" className="bg-slate-50 font-bold">
              <td colSpan={2} className="text-right">
                মোট প্রাপ্তি =
              </td>
              <td className="text-right">{fmtCellAmt(totals.sum3)}</td>
              <td className="text-right">{fmtCellAmt(totals.sum4)}</td>
              <td className="text-right">{fmtCellAmt(totals.sum5)}</td>
              <td className="text-right">{fmtSummaryAmt(totals.sum6)}</td>
              <td className="text-right">মোট পরিশোধ =</td>
              <td className="text-right">{fmtCellAmt(totals.sum8)}</td>
              <td className="text-right">{fmtCellAmt(totals.sum9)}</td>
              <td className="text-right">{fmtCellAmt(totals.sum10)}</td>
              <td className="text-right">{fmtSummaryAmt(totals.sum11)}</td>
              <td />
            </tr>
          </tbody>
        </table>

        {/* Exact Left & Right 3-Row Footer Summaries matching Bangladesh Form 376 */}
        <div
          data-cb-role="summary"
          className="grid grid-cols-2 gap-6 mt-3 pt-2 text-[11px] font-bold tabular-nums border-t border-slate-300"
        >
          <div className="space-y-1 max-w-xs">
            <div className="flex items-center justify-between border-b border-dotted border-slate-400 pb-0.5">
              <span>মোট প্রাপ্ত টাকা =</span>
              <span>{fmtSummaryAmt(totals.sum6)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-dotted border-slate-400 pb-0.5">
              <span>প্রারম্ভিক মোট =</span>
              <span>{fmtSummaryAmt(totals.opening)}</span>
            </div>
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-0.5 text-slate-950">
              <span>সর্বমোট =</span>
              <span>{fmtSummaryAmt(totals.grandReceipt)}</span>
            </div>
          </div>

          <div className="space-y-1 max-w-xs ml-auto w-full">
            <div className="flex items-center justify-between border-b border-dotted border-slate-400 pb-0.5">
              <span>মোট পরিশোধ =</span>
              <span>{fmtSummaryAmt(totals.sum11)}</span>
            </div>
            <div className="flex items-center justify-between border-b border-dotted border-slate-400 pb-0.5">
              <span>সমাপ্তি জের =</span>
              <span>{fmtSummaryAmt(totals.closing)}</span>
            </div>
            <div className="flex items-center justify-between border-b-2 border-slate-800 pb-0.5 text-slate-950">
              <span>সর্বমোট =</span>
              <span>{fmtSummaryAmt(totals.grandPayment)}</span>
            </div>
          </div>
        </div>

        {/* Bottom Officer Signature */}
        {!useUnsignedReport() && (
          <div data-cb-role="sign" className="flex flex-wrap items-end justify-end gap-4 mt-8 pt-2 text-[11px]">
            <div className="text-center leading-relaxed min-w-[160px]">
              <div className="font-bold">ভারপ্রাপ্ত অফিসার</div>
              {accounts.settings.signName && (
                <div className="font-semibold text-slate-800 mt-0.5">
                  {accounts.settings.signName}
                </div>
              )}
              <div className="text-[10.5px] text-slate-700">
                {accounts.settings.signDesig}
                {accounts.settings.signPlace ? `, ${accounts.settings.signPlace}` : ''}
              </div>
            </div>
          </div>
        )}
        </div>
      </ReportZoomFrame>
    </div>
  );
};
