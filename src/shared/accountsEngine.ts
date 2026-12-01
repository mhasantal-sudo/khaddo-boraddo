import {
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_OFFICER_PROFILE,
  type AccountsBill,
  type AccountsBillDeduction,
  type AccountsBillItem,
  type AccountsDataBundle,
  type AccountsKhaEntry,
  type AccountsMexpMonth,
  type AccountsMexpRow,
  type AccountsNoteEntry,
  type AccountsOfficeSettings,
  type AccountsPayMasterEntry,
  type AccountsPayMasterItem,
  type AccountsProcurementRates,
  type AccountsReg1Row,
  type AccountsSalaryRow,
  type AccountsSector,
  type AccountsTaxRate,
  type LsdKhamar,
  type LsdReceiptSector,
  type OfficerProfileSettings,
} from '../types/allocation';
import { bnToEnDigits, normalizeAccountsDateStr, toBnDigits, toIsoDateStr } from './bnUtils';
import {
  findLsdSectorForKhamar,
  isProcurementLsdKhamar,
  normLsdCommodity,
} from './lsdEngine';

export const ACCOUNTS_MONTHS = [
  'জুলাই',
  'আগস্ট',
  'সেপ্টেম্বর',
  'অক্টোবর',
  'নভেম্বর',
  'ডিসেম্বর',
  'জানুয়ারি',
  'ফেব্রুয়ারি',
  'মার্চ',
  'এপ্রিল',
  'মে',
  'জুন',
] as const;

export const SAL_CODES: ReadonlyArray<readonly [string, string]> = [
  ['3111101', 'মোট বেতন (কর্মকর্তা)'],
  ['3111201', 'মূল বেতন (কর্মচারী)'],
  ['3111301', 'দায়িত্ব ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111302', 'যাতায়াত ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111306', 'শিক্ষা ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111309', 'পাহাড়ী ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111310', 'বাড়ী ভাড়া ভাতা'],
  ['3111311', 'চিকিৎসা ভাতা'],
  ['3111314', 'টিফিন ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111316', 'ধোলাই ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111325', 'উৎসব ভাতা'],
  ['3111328', 'শ্রান্তি ও বিনোদন ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111335', 'বাংলা নববর্ষ ভাতা'],
  ['3111343', 'হাওড়/দ্বীপ/চর ভাতা (প্রযোজ্য ক্ষেত্রে)'],
  ['3111344', 'খোরপোষ/জীবনধারণ'],
  ['3111352', 'বিশেষ সুবিধা ভাতা'],
];

export const SAL_CODE_SET = new Set(SAL_CODES.map(([c]) => c));

export interface MxlGroupDef {
  g: string;
  p: string;
  rows: ReadonlyArray<readonly [string, string, string?]>;
}

export const MXL_GROUPS: ReadonlyArray<MxlGroupDef> = [
  {
    g: '৩১-কর্মচারীদের প্রতিদান',
    p: '31',
    rows: [
      ['3111101', 'মূল বেতন (অফিসার)'],
      ['3111201', 'মূল বেতন (কর্মচারী)'],
      ['3111301', 'দায়িত্বভার ভাতা'],
      ['3111306', 'শিক্ষা ভাতা'],
      ['3111310', 'বাড়ী ভাড়া ভাতা'],
      ['3111311', 'চিকিৎসা ভাতা'],
      ['3111314', 'টিফিন ভাতা'],
      ['3111316', 'ধোলাই ভাতা'],
      ['3111325', 'উৎসব ভাতা'],
      ['3111328', 'শ্রান্তি ও বিনোদন ভাতা'],
      ['3111335', 'বাংলা নববর্ষ ভাতা'],
      ['3111352', 'বিশেষ সুবিধা ভাতা'],
    ],
  },
  {
    g: '৩২-পণ্য ও সেবার ব্যবহার',
    p: '32',
    rows: [
      ['3211134', 'শ্রমিক মজুরি (সরকারি কর্মচারী ব্যতীত)', '3211109'],
      ['3211113', 'বিদ্যুৎ'],
      ['3211117', 'টেলিফোন/ফ্যাক্স/ইন্টারনেট'],
      ['3211119', 'ডাক'],
      ['3211125', 'প্রচার ও বিজ্ঞাপন'],
      ['3211129', 'অফিস ভবন ভাড়া'],
      ['3244101', 'ভ্রমণ ব্যয়'],
      ['3244102', 'বদলী ব্যয়'],
      ['3255101', 'কম্পিউটার সামগ্রী'],
      ['3255102', 'মুদ্রণ ও বাঁধাই'],
      ['3255104', 'স্ট্যাম্প ও সিল'],
      ['3255105', 'অন্যান্য মনোহারী'],
      ['3256103', 'ব্যবহার্য দ্রব্যাদি'],
      ['3258102', 'আসবাবপত্র (মেরামত)'],
      ['3258103', 'কম্পিউটার (মেরামত)'],
    ],
  },
  {
    g: '৩৮-অন্যান্য ব্যয়',
    p: '38',
    rows: [['3821103', 'পৌর কর (ইউপি করসহ)']],
  },
  {
    g: '৪১-অ-আর্থিক সম্পদ',
    p: '41',
    rows: [
      ['4112310', 'অফিস সরঞ্জামাদি'],
      ['4112314', 'আসবাবপত্র (ক্রয়)'],
      ['4113302', 'ডাটাবেজ'],
    ],
  },
  {
    g: '৪১-অ-আর্থিক সম্পদ (বিশেষ কার্যক্রম)',
    p: 'sp',
    rows: [
      ['4124101', 'চাল ক্রয়'],
      ['3221108', 'ব্যাংক চার্জ'],
    ],
  },
];

export const SURRENDER_GROUP_LABELS: Record<string, string> = {
  '31': '',
  '32': 'পণ্য সেবার ব্যবহার',
  '38': 'অন্যান্য ব্যয়',
  '41': 'অ-আর্থিক সম্পদ',
};

export const DEFAULT_DEDUCTIONS: ReadonlyArray<readonly [string, string]> = [
  ['1111101', 'ব্যক্তি কর্তৃক দেয় আয়কর'],
  ['1141101', 'দেশজ পণ্য ও সেবার ওপর মূসক'],
  ['8113301', 'ঠিকাদারের নিরাপত্তা জমা'],
  ['', ''],
  ['', ''],
];

export const DEFAULT_ACCOUNTS_SECTORS: AccountsSector[] = (() => {
  const seen = new Set<string>();
  const out: AccountsSector[] = [];
  const push = (code: string, name: string) => {
    const clean = bnToEnDigits(code).trim();
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push({ code: clean, name });
  };
  SAL_CODES.forEach(([c, n]) => push(c, n));
  MXL_GROUPS.forEach((grp) => grp.rows.forEach(([c, n]) => push(c, n)));
  return out;
})();

export function currentAccountsFy(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  const start = m >= 6 ? y : y - 1;
  return `${start}-${start + 1}`;
}

export function createDefaultAccountsSettings(
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): AccountsOfficeSettings {
  const officeCombined = [officer.officeLine1, officer.officeLine2]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(', ');
  return {
    office: officeCombined || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়, উজিরপুর, বরিশাল',
    officeId: '',
    fy: currentAccountsFy(),
    signName: officer.officerName || 'উপজেলা খাদ্য নিয়ন্ত্রক',
    signDesig: officer.officerDesignation || 'উপজেলা খাদ্য নিয়ন্ত্রক',
    signPlace: officer.officerPlace || 'উজিরপুর, বরিশাল',
    rcptName: officer.recvName || 'জেলা খাদ্য নিয়ন্ত্রক',
    rcptDesig: [officer.recvDesig, officer.recvPlace].filter(Boolean).join(', ') || 'বরিশাল',
    procRatesDefault: { bd: 0, ad: 0, bc: 0, ac: 0 },
    procRatesByFy: {},
    billsCutoverV1: true,
  };
}

export function createDefaultAccountsData(
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): AccountsDataBundle {
  return {
    settings: createDefaultAccountsSettings(officer),
    sectors: DEFAULT_ACCOUNTS_SECTORS.map((s) => ({ ...s })),
    taxRates: {},
    reg1: [],
    bills: [],
    salary: [],
    payMaster: [],
    kha: [],
    mexp: [],
    notes: [],
  };
}

export function ensureAccountsData(
  accounts?: Partial<AccountsDataBundle> | null,
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): AccountsDataBundle {
  const base = createDefaultAccountsData(officer);
  if (!accounts) return base;

  const cutoverApplied = Boolean(accounts.settings?.billsCutoverV1);
  const rawBills: AccountsBill[] = Array.isArray(accounts.bills) ? accounts.bills : [];
  const rawMexp: AccountsMexpMonth[] = Array.isArray(accounts.mexp) ? accounts.mexp : [];

  // Map every bill ID already approved in Monthly Expenditure (`mexp`) to its month/date
  // so bills in mexp automatically reflect their respective withdrawal month.
  const mexpApprovedByBillKey = new Map<string, { month: string; date: string }>();
  for (const mEntry of rawMexp) {
    const cleanFy = bnToEnDigits(mEntry.fy || '').trim();
    const monthName = normalizeAccountsMonthName(mEntry.month) || String(mEntry.month || '').trim();
    if (!monthName) continue;
    const metaDate = String(mEntry.meta?.date || '').trim();
    for (const app of mEntry.approved || []) {
      const rawId = String(app?.id || '').trim();
      if (!rawId) continue;
      const baseId = rawId.split('::')[0].trim();
      if (baseId && !mexpApprovedByBillKey.has(`${cleanFy}::${baseId}`)) {
        mexpApprovedByBillKey.set(`${cleanFy}::${baseId}`, { month: monthName, date: metaDate });
      }
    }
  }

  // Import `sectors` early so salary breakdown inference can resolve names cleanly.
  const resolvedSectors: AccountsSector[] =
    Array.isArray(accounts.sectors) && accounts.sectors.length > 0
      ? accounts.sectors
      : base.sectors;
  const sectorNameLookup = new Map<string, string>();
  for (const [c, n] of SAL_CODES) sectorNameLookup.set(c, n);
  for (const s of resolvedSectors) {
    const clean = bnToEnDigits(s.code).trim();
    if (clean && !sectorNameLookup.has(clean)) sectorNameLookup.set(clean, s.name);
  }

  const normalizedBills: AccountsBill[] = rawBills.map((b) => {
    const normTokenDate = normalizeAccountsDateStr(b.tokenDate);
    const normVoucherDate = normalizeAccountsDateStr(b.voucherDate);
    const normWithdrawDate = normalizeAccountsDateStr(b.withdrawDate);

    // Reconstruct salary metadata whenever billKind/salaryBreakdown were stripped (e.g. legacy sheet sync)
    const salaryFlag = isSalaryBillRecord(b);
    const inferredBreakdown = salaryFlag ? resolveBillSalaryBreakdown(b, resolvedSectors) : [];
    const effectiveKind: AccountsBill['billKind'] = salaryFlag ? 'salary' : b.billKind;
    const effectiveBreakdown =
      salaryFlag && inferredBreakdown.length > 0 ? inferredBreakdown : b.salaryBreakdown;
    const inferredSubType: AccountsBill['salarySubType'] = salaryFlag
      ? b.salarySubType ||
        (() => {
          const t = String(b.title || '').normalize('NFC');
          if (t.includes('উৎসব')) return 'festival';
          if (t.includes('নববর্ষ')) return 'nababarsha';
          if (t.includes('বকেয়া') || t.includes('বকেয়া')) return 'arrear';
          return 'regular';
        })()
      : b.salarySubType;
    const inferredSalaryMonth = salaryFlag
      ? b.salaryMonth || normalizeAccountsMonthName(b.title) || undefined
      : b.salaryMonth;
    const cleanedBillCode =
      salaryFlag &&
      effectiveBreakdown &&
      effectiveBreakdown.length > 1 &&
      bnToEnDigits(b.code || '').trim() === '3111101'
        ? ''
        : salaryFlag && effectiveBreakdown && effectiveBreakdown.length === 1 && !b.code
          ? effectiveBreakdown[0].code
          : b.code;

    const cleanFy = bnToEnDigits(b.fy || '').trim();
    const match = mexpApprovedByBillKey.get(`${cleanFy}::${b.id}`);
    const hasWithdrawalEvidence =
      Boolean(String(b.token || '').trim()) || Boolean(normWithdrawDate);

    let finalWithdrawn = Boolean(b.withdrawn);
    let finalWithdrawDate = normWithdrawDate;
    let finalWithdrawMonth = b.withdrawMonth || '';

    if (cutoverApplied && b.withdrawn === false) {
      finalWithdrawn = false;
    } else {
      const shouldBeWithdrawn =
        Boolean(match) ||
        hasWithdrawalEvidence ||
        !cutoverApplied ||
        b.withdrawn === undefined ||
        b.withdrawn === true;
      if (shouldBeWithdrawn) {
        finalWithdrawn = true;
        finalWithdrawDate =
          normWithdrawDate ||
          normTokenDate ||
          normalizeAccountsDateStr(match?.date) ||
          normVoucherDate ||
          '';
        finalWithdrawMonth =
          normalizeAccountsMonthName(b.withdrawMonth) ||
          b.withdrawMonth ||
          match?.month ||
          detectAccountsMonthFromDate(finalWithdrawDate) ||
          normalizeAccountsMonthName(inferredSalaryMonth) ||
          '';
      }
    }

    const sameBreakdown =
      effectiveBreakdown === b.salaryBreakdown ||
      (Array.isArray(effectiveBreakdown) &&
        Array.isArray(b.salaryBreakdown) &&
        effectiveBreakdown.length === b.salaryBreakdown.length &&
        effectiveBreakdown.every(
          (x, idx) =>
            x.code === b.salaryBreakdown![idx]?.code &&
            Math.abs(accNum(x.amt) - accNum(b.salaryBreakdown![idx]?.amt)) < 0.001
        ));

    if (
      normTokenDate === (b.tokenDate || '') &&
      normVoucherDate === (b.voucherDate || '') &&
      finalWithdrawDate === (b.withdrawDate || '') &&
      finalWithdrawMonth === (b.withdrawMonth || '') &&
      finalWithdrawn === b.withdrawn &&
      effectiveKind === b.billKind &&
      inferredSubType === b.salarySubType &&
      inferredSalaryMonth === b.salaryMonth &&
      cleanedBillCode === b.code &&
      sameBreakdown
    ) {
      return b;
    }

    return {
      ...b,
      code: cleanedBillCode,
      tokenDate: normTokenDate,
      voucherDate: normVoucherDate,
      withdrawn: finalWithdrawn,
      withdrawDate: finalWithdrawDate,
      withdrawMonth: finalWithdrawMonth,
      ...(effectiveKind ? { billKind: effectiveKind } : {}),
      ...(inferredSubType ? { salarySubType: inferredSubType } : {}),
      ...(inferredSalaryMonth ? { salaryMonth: inferredSalaryMonth } : {}),
      ...(effectiveBreakdown && effectiveBreakdown.length > 0
        ? { salaryBreakdown: effectiveBreakdown }
        : {}),
    };
  });

  // If any multi-code salary bill still has only a single monolithic Reg-1 row under 3111101
  // equal to its entire bill gross, split it cleanly into per-sector Reg-1 rows.
  const multiSalaryBillMap = new Map<string, AccountsBill>();
  for (const nb of normalizedBills) {
    if (nb.billKind === 'salary' && Array.isArray(nb.salaryBreakdown) && nb.salaryBreakdown.length > 1) {
      multiSalaryBillMap.set(nb.id, nb);
    }
  }

  const rawReg1: AccountsReg1Row[] = Array.isArray(accounts.reg1) ? accounts.reg1 : [];
  const reg1ByBillId = new Map<string, AccountsReg1Row[]>();
  for (const r of rawReg1) {
    if (r.billId) {
      const arr = reg1ByBillId.get(r.billId) || [];
      arr.push(r);
      reg1ByBillId.set(r.billId, arr);
    }
  }
  const expandedRawReg1: AccountsReg1Row[] = [];
  const handledSplitBillIds = new Set<string>();
  for (const r of rawReg1) {
    const sbBill = r.billId ? multiSalaryBillMap.get(r.billId) : undefined;
    const siblings = r.billId ? reg1ByBillId.get(r.billId) : undefined;
    if (
      sbBill &&
      siblings &&
      siblings.length === 1 &&
      bnToEnDigits(r.code).trim() === '3111101' &&
      sbBill.salaryBreakdown &&
      sbBill.salaryBreakdown.length > 1
    ) {
      const totalGross = k2((sbBill.items || []).reduce((s, it) => s + accNum(it.amt), 0));
      const officerAmt = accNum(
        sbBill.salaryBreakdown.find((x) => bnToEnDigits(x.code).trim() === '3111101')?.amt
      );
      if (totalGross > 0 && Math.abs(accNum(r.billAmt) - totalGross) < 1 && totalGross > officerAmt + 1) {
        if (!handledSplitBillIds.has(sbBill.id)) {
          handledSplitBillIds.add(sbBill.id);
          sbBill.salaryBreakdown.forEach((sb, sIdx) => {
            const c = bnToEnDigits(sb.code).trim();
            const amt = k2(accNum(sb.amt));
            if (!c || amt <= 0) return;
            expandedRawReg1.push({
              ...r,
              id: sIdx === 0 ? r.id : `${r.id}-${c}`,
              code: c,
              billAmt: amt,
            });
          });
        }
        continue;
      }
    }
    expandedRawReg1.push(r);
  }

  const reg1Grouped = new Map<string, AccountsReg1Row[]>();
  for (const r of expandedRawReg1) {
    const normDate = normalizeAccountsDateStr(r.date);
    const normRow = normDate === (r.date || '') ? r : { ...r, date: normDate };
    const key = `${bnToEnDigits(r.fy).trim()}::${bnToEnDigits(r.code).trim()}`;
    const list = reg1Grouped.get(key);
    if (list) list.push(normRow);
    else reg1Grouped.set(key, [normRow]);
  }
  const normalizedReg1: AccountsReg1Row[] = [];
  reg1Grouped.forEach((groupRows) => {
    normalizedReg1.push(...sortReg1RowsFifo(groupRows));
  });

  const normalizedMexp: AccountsMexpMonth[] = rawMexp.map((mEntry) => {
    const rawMetaDate = mEntry.meta?.date;
    if (!rawMetaDate) return mEntry;
    const normMetaDate = normalizeAccountsDateStr(rawMetaDate);
    if (normMetaDate === rawMetaDate) return mEntry;
    return {
      ...mEntry,
      meta: {
        ...(mEntry.meta || {}),
        date: normMetaDate,
      },
    };
  });

  return {
    settings: {
      ...base.settings,
      ...(accounts.settings || {}),
      billsCutoverV1: true,
      procRatesDefault: {
        bd: 0,
        ad: 0,
        bc: 0,
        ac: 0,
        ...(accounts.settings?.procRatesDefault || {}),
      },
      procRatesByFy: {
        ...(accounts.settings?.procRatesByFy || {}),
      },
    },
    sectors:
      Array.isArray(accounts.sectors) && accounts.sectors.length > 0
        ? accounts.sectors
        : base.sectors,
    taxRates:
      accounts.taxRates && typeof accounts.taxRates === 'object'
        ? accounts.taxRates
        : {},
    reg1: normalizedReg1,
    bills: normalizedBills,
    salary: Array.isArray(accounts.salary) ? accounts.salary : [],
    payMaster: Array.isArray(accounts.payMaster) ? accounts.payMaster : [],
    kha: Array.isArray(accounts.kha) ? accounts.kha : [],
    mexp: normalizedMexp,
    notes: Array.isArray(accounts.notes) ? accounts.notes : [],
  };
}

export function accNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const clean = bnToEnDigits(String(val ?? ''))
    .replace(/[,\s]|\/-/g, '')
    .trim();
  if (!clean) return 0;
  const v = parseFloat(clean);
  return Number.isFinite(v) ? v : 0;
}

export function k2(x: number): number {
  return Math.round(x * 100) / 100;
}

export function k3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

export function ceilTax(x: number): number {
  return Math.ceil(Math.round(x * 1e6) / 1e6);
}

/**
 * Exact Indian/Bangla comma grouping with `/-` suffix matching GAS `inr()`
 */
export function formatInrBn(n: number, zeroAsDash = false): string {
  const numVal = accNum(n);
  if (!numVal) return zeroAsDash ? '------' : '';
  const neg = numVal < 0;
  const rounded = Math.abs(Math.round(numVal * 100) / 100);
  const [i, f] = String(rounded).split('.');
  let last = i.slice(-3);
  const rest = i.slice(0, -3);
  if (rest) {
    last = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last;
  }
  return (neg ? '-' : '') + toBnDigits(last + (f ? '.' + f : '')) + '/-';
}

export function formatInrZeroBn(n: number): string {
  return formatInrBn(n) || '০/-';
}

export function formatInrPlainBn(n: number): string {
  const s = formatInrBn(n);
  return s ? s.replace(/\/-$/, '') : '-';
}

export function formatMtfBn(x: number): string {
  if (!x) return '------';
  return `${toBnDigits(x.toFixed(3))} মেঃটন`;
}

/**
 * Separate [taka, paisa] cells for TR Form 21
 */
export function moneyTakaPaisaCells(v: number): [string, string] {
  if (!v) return ['', ''];
  const neg = v < 0;
  const cents = Math.round(Math.abs(v) * 100);
  const t = Math.floor(cents / 100);
  const p = cents % 100;
  const tk = t ? formatInrBn(t) : '০/-';
  return [(neg ? '-' : '') + (p ? tk.replace('/-', '') : tk), p ? toBnDigits(String(p).padStart(2, '0')) : ''];
}

const WORDS_0_99 =
  'শূন্য,এক,দুই,তিন,চার,পাঁচ,ছয়,সাত,আট,নয়,দশ,এগার,বার,তের,চৌদ্দ,পনের,ষোল,সতের,আঠার,ঊনিশ,বিশ,একুশ,বাইশ,তেইশ,চব্বিশ,পঁচিশ,ছাব্বিশ,সাতাশ,আটাশ,ঊনত্রিশ,ত্রিশ,একত্রিশ,বত্রিশ,তেত্রিশ,চৌত্রিশ,পঁয়ত্রিশ,ছত্রিশ,সাঁইত্রিশ,আটত্রিশ,ঊনচল্লিশ,চল্লিশ,একচল্লিশ,বিয়াল্লিশ,তেতাল্লিশ,চুয়াল্লিশ,পঁয়তাল্লিশ,ছেচল্লিশ,সাতচল্লিশ,আটচল্লিশ,ঊনপঞ্চাশ,পঞ্চাশ,একান্ন,বায়ান্ন,তিপ্পান্ন,চুয়ান্ন,পঞ্চান্ন,ছাপ্পান্ন,সাতান্ন,আটান্ন,ঊনষাট,ষাট,একষট্টি,বাষট্টি,তেষট্টি,চৌষট্টি,পঁয়ষট্টি,ছেষট্টি,সাতষট্টি,আটষট্টি,ঊনসত্তর,সত্তর,একাত্তর,বাহাত্তর,তিয়াত্তর,চুয়াত্তর,পঁচাত্তর,ছিয়াত্তর,সাতাত্তর,আটাত্তর,ঊনআশি,আশি,একাশি,বিরাশি,তিরাশি,চুরাশি,পঁচাশি,ছিয়াশি,সাতাশি,আটাশি,ঊননব্বই,নব্বই,একানব্বই,বিরানব্বই,তিরানব্বই,চুরানব্বই,পঁচানব্বই,ছিয়ানব্বই,সাতানব্বই,আটানব্বই,নিরানব্বই'.split(
    ','
  );

export function takaInWordsBn(val: number): string {
  const v = Math.round(Math.abs(val) * 100) / 100;
  if (!v) return '';
  const n = Math.floor(v);
  const p = Math.round((v - n) * 100);
  const o: string[] = [];
  const parts: Array<[number, string]> = [
    [1e7, 'কোটি'],
    [1e5, 'লক্ষ'],
    [1e3, 'হাজার'],
  ];
  for (const [d, lbl] of parts) {
    const x = Math.floor((n % (d * 100 > 1e7 ? 1e9 : d * 100)) / d);
    if (x) o.push(`${WORDS_0_99[x]} ${lbl}`);
  }
  const h = Math.floor((n % 1000) / 100);
  const r = n % 100;
  if (h) o.push(`${WORDS_0_99[h]} শত`);
  if (r) o.push(WORDS_0_99[r]);
  return `${o.join(' ') || WORDS_0_99[0]} টাকা${p ? ` ${WORDS_0_99[p]} পয়সা` : ''} মাত্র।`;
}

export function fyPrev(fy: string): string {
  const [a, b] = bnToEnDigits(fy).split('-').map(Number);
  if (!a || !b) return fy;
  return `${a - 1}-${b - 1}`;
}

export function fyShort(fy: string): string {
  const [a, b] = bnToEnDigits(fy).split('-');
  if (!a || !b) return fy;
  return `${a}-${b.slice(2)}`;
}

export function mxYear(fy: string, month: string): string {
  const [a, b] = bnToEnDigits(fy).split('-');
  const idx = ACCOUNTS_MONTHS.indexOf(month as (typeof ACCOUNTS_MONTHS)[number]);
  return idx >= 0 && idx < 6 ? a || '' : b || a || '';
}

export function currentMxMonth(): string {
  return ACCOUNTS_MONTHS[(new Date().getMonth() + 6) % 12];
}

export function listAvailableFys(accounts: AccountsDataBundle): string[] {
  const set = new Set<string>();
  const cur = currentAccountsFy();
  const [cy1] = cur.split('-').map(Number);
  for (let y = cy1 - 2; y <= cy1 + 1; y++) {
    set.add(`${y}-${y + 1}`);
  }
  if (accounts.settings.fy) set.add(bnToEnDigits(accounts.settings.fy));
  accounts.reg1.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.bills.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.salary.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.payMaster.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.kha.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.mexp.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  accounts.notes.forEach((r) => r.fy && set.add(bnToEnDigits(r.fy)));
  return Array.from(set)
    .filter((f) => /^\d{4}-\d{4}$/.test(f))
    .sort();
}

export interface ComputedReg1Row extends AccountsReg1Row {
  ta: number;
  tb: number;
  rem: number;
}

export function sortReg1RowsFifo(rows: AccountsReg1Row[]): AccountsReg1Row[] {
  const isBlankRow = (r: AccountsReg1Row) =>
    !String(r.date || '').trim() &&
    !String(r.allotNo || '').trim() &&
    accNum(r.allot) === 0 &&
    !String(r.billNo || '').trim() &&
    accNum(r.billAmt) === 0 &&
    !String(r.sig || '').trim() &&
    !r.billId;

  const isPositiveAllotment = (r: AccountsReg1Row) =>
    accNum(r.allot) > 0 && accNum(r.billAmt) === 0 && !r.billId;

  return rows
    .map((r, idx) => {
      const blank = isBlankRow(r);
      const iso = toIsoDateStr(normalizeAccountsDateStr(r.date));
      const posAllot = isPositiveAllotment(r);
      const isExpenseOrBill = accNum(r.billAmt) > 0 || Boolean(r.billId);
      const isSurrender = accNum(r.allot) < 0;
      // Rank: 0 = undated opening positive allotment, 1 = dated entry (strictly chronological ascending), 2 = undated pending bill/surrender, 3 = blank
      const rank = blank ? 3 : iso ? 1 : posAllot ? 0 : 2;
      // On same date: allotments (+) credited first, then bills/expenditures, then surrenders (-)
      const typeOrder = posAllot ? 0 : isExpenseOrBill ? 1 : isSurrender ? 2 : 3;
      const refOrder = bnToEnDigits(String(r.billNo || r.allotNo || '')).trim();
      return { r, idx, rank, iso, typeOrder, refOrder };
    })
    .sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      if (a.rank === 1 && a.iso !== b.iso) return a.iso.localeCompare(b.iso);
      if (a.typeOrder !== b.typeOrder) return a.typeOrder - b.typeOrder;
      if (a.refOrder && b.refOrder && a.refOrder !== b.refOrder) {
        const numCmp = a.refOrder.localeCompare(b.refOrder, undefined, { numeric: true });
        if (numCmp !== 0) return numCmp;
      }
      return a.idx - b.idx;
    })
    .map((x) => x.r);
}

export function computeReg1Running(
  rows: AccountsReg1Row[],
  sortChronological = true
): ComputedReg1Row[] {
  const ordered = sortChronological ? sortReg1RowsFifo(rows) : rows;
  let ta = 0;
  let tb = 0;
  return ordered.map((r) => {
    ta = k2(ta + accNum(r.allot));
    tb = k2(tb + accNum(r.billAmt));
    return { ...r, ta, tb, rem: k2(ta - tb) };
  });
}

export function computeReg2Totals(
  reg1Rows: AccountsReg1Row[],
  fy: string
): Record<string, { a: number; b: number }> {
  const normFy = bnToEnDigits(fy).trim();
  const out: Record<string, { a: number; b: number }> = {};
  for (const r of reg1Rows) {
    if (bnToEnDigits(r.fy).trim() !== normFy) continue;
    const code = bnToEnDigits(r.code).trim();
    if (!code) continue;
    if (!out[code]) out[code] = { a: 0, b: 0 };
    out[code].a = k2(out[code].a + accNum(r.allot));
    out[code].b = k2(out[code].b + accNum(r.billAmt));
  }
  return out;
}

export function detectAccountsMonthFromDate(dateStr: string): string {
  const raw = bnToEnDigits(String(dateStr || '')).trim();
  if (!raw) return '';
  let monthNum = 0;
  const iso = toIsoDateStr(raw);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    monthNum = Number(iso.slice(5, 7));
  } else {
    const parts = raw.split(/[\/.\-\s]+/).filter(Boolean);
    if (parts.length >= 2) {
      if (parts[0].length === 4) {
        monthNum = Number(parts[1]);
      } else {
        monthNum = Number(parts[1]);
      }
    }
  }
  if (!monthNum || monthNum < 1 || monthNum > 12) return '';
  // ACCOUNTS_MONTHS starts at July (index 0 => month 7), ..., June (index 11 => month 6)
  return ACCOUNTS_MONTHS[(monthNum + 5) % 12] || '';
}

const MONTH_ALIASES: ReadonlyArray<readonly [string, string[]]> = [
  ['জুলাই', ['জুলাই', 'july']],
  ['আগস্ট', ['আগস্ট', 'আগষ্ট', 'august']],
  ['সেপ্টেম্বর', ['সেপ্টেম্বর', 'september']],
  ['অক্টোবর', ['অক্টোবর', 'october']],
  ['নভেম্বর', ['নভেম্বর', 'november']],
  ['ডিসেম্বর', ['ডিসেম্বর', 'december']],
  ['জানুয়ারি', ['জানুয়ারি', 'জানুয়ারি', 'জানুয়ারী', 'জানুয়ারী', 'january']],
  ['ফেব্রুয়ারি', ['ফেব্রুয়ারি', 'ফেব্রুয়ারি', 'ফেব্রুয়ারী', 'ফেব্রুয়ারী', 'february']],
  ['মার্চ', ['মার্চ', 'march']],
  ['এপ্রিল', ['এপ্রিল', 'april']],
  ['মে', ['মে', 'may']],
  ['জুন', ['জুন', 'june']],
];

export function normalizeAccountsMonthName(raw: string | undefined | null): string {
  const s = String(raw || '').normalize('NFC').trim();
  if (!s) return '';
  if ((ACCOUNTS_MONTHS as readonly string[]).includes(s)) return s;
  const lower = s.toLowerCase();
  for (const [canon, variants] of MONTH_ALIASES) {
    if (variants.some((v) => lower === v || lower.includes(v))) return canon;
  }
  return '';
}

export function resolveAccountsBillMonth(
  bill: Pick<AccountsBill, 'withdrawMonth' | 'salaryMonth' | 'withdrawDate' | 'tokenDate' | 'voucherDate' | 'title'>
): string {
  const wm = normalizeAccountsMonthName(bill.withdrawMonth);
  if (wm) return wm;
  const fromDate = detectAccountsMonthFromDate(
    bill.withdrawDate || bill.tokenDate || bill.voucherDate || ''
  );
  if (fromDate) return fromDate;
  const sm = normalizeAccountsMonthName(bill.salaryMonth);
  if (sm) return sm;
  return normalizeAccountsMonthName(bill.title);
}

export interface Tr21Page2ChainInfo {
  prevBillNet: number;
  autoExtra: number;
  autoExtraRef: string;
  autoReduce: number;
  autoReduceRef: string;
  prevBillTot: number;
  billIndex: number;
  prevBillId?: string;
}

/**
 * Computes sequential TR Form 21 Page 2 Left & Right table brought-forward values:
 * Left table:
 *   1. শেষ বিলের নিট মোট আনীত (prevBillNet)
 *   2. শেষ বিলের পরে ঐ খাতে নতুন বরাদ্দ ও স্মারক নং (autoExtra / extraRef)
 *   3. শেষ বিলের পরে ঐ খাতে সমর্পণ / সারেন্ডার ও স্মারক নং (autoReduce / reduceRef)
 *   4. নিট মোট = 1 + 2 - 3
 * Right table:
 *   1. শেষ বিলের মোট ব্যয় আনীত (prevBillTot)
 *   2. বর্তমান বিলের জড়িত টাকা (currentGross)
 *   3. প্রযোজ্য ক্ষেত্রে (purta)
 *   4. মোট ব্যয় = 1 + 2 + 3
 */
export function computeTr21Page2Chain(
  bills: AccountsBill[],
  reg1Rows: AccountsReg1Row[],
  fy: string,
  code: string,
  targetBillId?: string
): Tr21Page2ChainInfo {
  const normFy = bnToEnDigits(fy).trim();
  const normCode = bnToEnDigits(code).trim();

  const sectorReg1 = sortReg1RowsFifo(
    reg1Rows.filter(
      (r) =>
        bnToEnDigits(r.fy).trim() === normFy &&
        bnToEnDigits(r.code).trim() === normCode
    )
  );
  const regIndexByBillId = new Map<string, number>();
  sectorReg1.forEach((r, idx) => {
    if (r.billId && !regIndexByBillId.has(r.billId)) {
      regIndexByBillId.set(r.billId, idx);
    }
  });

  const sectorBills = bills
    .map((b, arrIdx) => ({ b, arrIdx }))
    .filter(
      ({ b }) =>
        bnToEnDigits(b.fy).trim() === normFy &&
        bnToEnDigits(b.code).trim() === normCode &&
        !isSalaryBillRecord(b)
    )
    .sort((x, y) => {
      const rx = regIndexByBillId.get(x.b.id);
      const ry = regIndexByBillId.get(y.b.id);
      if (rx !== undefined && ry !== undefined) return rx - ry;
      if (rx !== undefined) return -1;
      if (ry !== undefined) return 1;
      const dx = toIsoDateStr(x.b.withdrawDate || x.b.tokenDate || x.b.voucherDate);
      const dy = toIsoDateStr(y.b.withdrawDate || y.b.tokenDate || y.b.voucherDate);
      if (dx && dy && dx !== dy) return dx.localeCompare(dy);
      if (dx && !dy) return -1;
      if (!dx && dy) return 1;
      const cx = String(x.b.createdAt || '');
      const cy = String(y.b.createdAt || '');
      if (cx && cy && cx !== cy) return cx < cy ? -1 : 1;
      return x.arrIdx - y.arrIdx;
    });

  const scanRegWindow = (fromExclusive: number, toInclusive: number) => {
    let extra = 0;
    const extraRefs: string[] = [];
    let reduce = 0;
    const reduceRefs: string[] = [];
    const upper = Math.min(toInclusive, sectorReg1.length - 1);
    for (let i = Math.max(0, fromExclusive + 1); i <= upper; i++) {
      const r = sectorReg1[i];
      if (!r || r.billId) continue;
      const amt = accNum(r.allot);
      const ref = String(r.allotNo || '').trim();
      if (amt > 0) {
        extra = k2(extra + amt);
        if (ref) extraRefs.push(ref);
      } else if (amt < 0) {
        reduce = k2(reduce + Math.abs(amt));
        if (ref) reduceRefs.push(ref);
      }
    }
    return {
      extra,
      extraRef: extraRefs.join(', '),
      reduce,
      reduceRef: reduceRefs.join(', '),
    };
  };

  let cumNet = 0;
  let cumTot = 0;
  let lastRegPos = -1;
  let prevBillId: string | undefined;

  for (let idx = 0; idx < sectorBills.length; idx++) {
    const b = sectorBills[idx].b;
    const linkedPos = regIndexByBillId.get(b.id);
    const windowEnd = linkedPos !== undefined ? linkedPos : sectorReg1.length - 1;
    const win = scanRegWindow(lastRegPos, windowEnd);

    if (targetBillId && b.id === targetBillId) {
      return {
        prevBillNet: cumNet,
        autoExtra: win.extra,
        autoExtraRef: win.extraRef,
        autoReduce: win.reduce,
        autoReduceRef: win.reduceRef,
        prevBillTot: cumTot,
        billIndex: idx,
        prevBillId,
      };
    }

    const effExtra =
      accNum(b.extra) > 0 || String(b.extraRef || '').trim() !== ''
        ? accNum(b.extra)
        : win.extra;
    const effReduce =
      accNum(b.reduce) > 0 || String(b.reduceRef || '').trim() !== ''
        ? accNum(b.reduce)
        : win.reduce;
    const effPrevTot = accNum(b.prev) > 0 ? accNum(b.prev) : cumTot;
    const gross = k2((b.items || []).reduce((t, it) => t + accNum(it.amt), 0));

    cumNet = k2(cumNet + effExtra - effReduce);
    cumTot = k2(effPrevTot + gross + accNum(b.purta));
    if (linkedPos !== undefined) {
      lastRegPos = Math.max(lastRegPos, linkedPos);
    }
    prevBillId = b.id;
  }

  // New (unsaved) bill after all existing bills in this (fy, code)
  const trailing = scanRegWindow(lastRegPos, sectorReg1.length - 1);
  return {
    prevBillNet: cumNet,
    autoExtra: trailing.extra,
    autoExtraRef: trailing.extraRef,
    autoReduce: trailing.reduce,
    autoReduceRef: trailing.reduceRef,
    prevBillTot: cumTot,
    billIndex: sectorBills.length,
    prevBillId,
  };
}

export function getBillCtxRemaining(
  reg1Rows: AccountsReg1Row[],
  fy: string,
  code: string,
  excludeBillId?: string
): number {
  const normFy = bnToEnDigits(fy).trim();
  const normCode = bnToEnDigits(code).trim();
  let ta = 0;
  let tb = 0;
  for (const r of reg1Rows) {
    if (bnToEnDigits(r.fy).trim() !== normFy) continue;
    if (bnToEnDigits(r.code).trim() !== normCode) continue;
    ta += accNum(r.allot);
    if (excludeBillId && r.billId && r.billId === excludeBillId) continue;
    tb += accNum(r.billAmt);
  }
  return k2(ta - tb);
}

export function calcBillTotals(
  bill: Pick<AccountsBill, 'items' | 'deds' | 'prev' | 'extra' | 'reduce' | 'purta'>,
  prevBillNet: number
): { g: number; d: number; p: number; net: number; tot: number; left: number } {
  const g = k2((bill.items || []).reduce((t, i) => t + accNum(i.amt), 0));
  const d = k2((bill.deds || []).reduce((t, x) => t + accNum(x.amt), 0));
  const p = k2(g - d);
  const net = k2(prevBillNet + accNum(bill.extra) - accNum(bill.reduce));
  const tot = k2(accNum(bill.prev) + g + accNum(bill.purta));
  return { g, d, p, net, tot, left: k2(net - tot) };
}

export function applyAutoBillTaxVat(
  items: AccountsBillItem[],
  deds: AccountsBillDeduction[],
  rate?: AccountsTaxRate,
  force = false
): AccountsBillDeduction[] {
  const g = items.reduce((t, i) => t + accNum(i.amt), 0);
  const next = deds.map((d) => ({ ...d }));
  const pairs: Array<[number, 'tax' | 'vat']> = [
    [0, 'tax'],
    [1, 'vat'],
  ];
  for (const [idx, key] of pairs) {
    const d = next[idx];
    if (!d || (d.manual && !force)) continue;
    const pct = Number(rate?.[key]) || 0;
    d.amt = pct > 0 && g > 0 ? ceilTax((g * pct) / 100) : 0;
    d.manual = false;
  }
  return next;
}

export function buildNotesPrefixMap(
  notes: AccountsNoteEntry[],
  fy: string,
  prefix: string
): Record<string, string> {
  const normFy = bnToEnDigits(fy).trim();
  const out: Record<string, string> = {};
  for (const n of notes) {
    if (bnToEnDigits(n.fy).trim() !== normFy) continue;
    if (n.key.startsWith(prefix)) {
      out[n.key.slice(prefix.length)] = n.value;
    }
  }
  return out;
}

export function getProcurementRatesForFy(
  settings: AccountsOfficeSettings,
  fy: string
): AccountsProcurementRates {
  const normFy = bnToEnDigits(fy).trim();
  const byFy = settings.procRatesByFy?.[normFy];
  const def = settings.procRatesDefault || { bd: 0, ad: 0, bc: 0, ac: 0 };
  return {
    bd: (byFy?.bd && byFy.bd > 0 ? byFy.bd : def.bd) || 0,
    ad: (byFy?.ad && byFy.ad > 0 ? byFy.ad : def.ad) || 0,
    bc: (byFy?.bc && byFy.bc > 0 ? byFy.bc : def.bc) || 0,
    ac: (byFy?.ac && byFy.ac > 0 ? byFy.ac : def.ac) || 0,
  };
}

export interface LsdProcurementSummaryForFy {
  boroDhanMt: number;
  amonDhanMt: number;
  boroChalMt: number;
  amonChalMt: number;
  usedKhamars: LsdKhamar[];
}

export interface LsdOtherFyProcurementSummary {
  fy: string;
  boroDhanMt: number;
  amonDhanMt: number;
  boroChalMt: number;
  amonChalMt: number;
  count: number;
}

function monthEndIsoForFy(fy: string, monthName: string): { startIso: string; endIso: string } {
  const [y1s, y2s] = bnToEnDigits(fy).split('-');
  const y1 = Number(y1s) || new Date().getFullYear();
  const y2 = Number(y2s) || y1 + 1;
  const startIso = `${y1}-07-01`;
  const idx = ACCOUNTS_MONTHS.indexOf(monthName as (typeof ACCOUNTS_MONTHS)[number]);
  const mIdx = idx >= 0 ? idx : 11;
  const calYear = mIdx < 6 ? y1 : y2;
  const calMonth = mIdx < 6 ? 7 + mIdx : mIdx - 5; // 1..12
  const lastDay = new Date(Date.UTC(calYear, calMonth, 0)).getUTCDate();
  const endIso = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { startIso, endIso };
}

function isExcludedFromProcurementReport(k: LsdKhamar, sectors: LsdReceiptSector[]): boolean {
  return !isProcurementLsdKhamar(k, sectors);
}

export function detectSeasonFromKhamar(
  k: LsdKhamar,
  sectors: LsdReceiptSector[] = DEFAULT_LSD_RECEIPT_SECTORS,
  isoDate?: string
): 'boro' | 'aman' {
  const sec = findLsdSectorForKhamar(k, sectors);
  const txt = `${k.sectorName || ''} ${k.reportGroupLabel || ''} ${k.khamalCode || ''} ${k.khamarNo || ''} ${k.comment || ''} ${sec?.name || ''} ${sec?.reportGroupLabel || ''} ${sec?.khamalCode || ''}`
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .toLowerCase();
  if (
    txt.includes('বোরো') ||
    txt.includes('boro') ||
    txt.includes('/বো') ||
    txt.includes('বো/')
  ) {
    return 'boro';
  }
  if (
    txt.includes('আমন') ||
    txt.includes('aman') ||
    txt.includes('/আ') ||
    txt.includes('আ/')
  ) {
    return 'aman';
  }
  // Fallback: infer Bangladesh procurement season from receipt month (Nov-Mar => Aman, Apr-Oct => Boro)
  const iso = isoDate || toIsoDateStr(k.receiptDate) || toIsoDateStr((k.createdAt || '').slice(0, 10));
  const monthNum = Number((iso || '').slice(5, 7)) || 0;
  if (monthNum >= 11 || (monthNum >= 1 && monthNum <= 3)) {
    return 'aman';
  }
  return 'boro';
}

/**
 * Pulls ONLY farmer/internal paddy & rice procurement khamals (বোরো/আমন ধান ও চাল সংগ্রহ)
 * within [fyStart .. upToMonth end] from LSD Khamars using total receipt qty (initialQty).
 * Strictly excludes ভি ইনভয়েস, ফলিত, বদলি, and গম.
 */
export function getLsdProcurementByFyAndMonth(
  khamars: LsdKhamar[],
  sectors: LsdReceiptSector[] = DEFAULT_LSD_RECEIPT_SECTORS,
  fy: string,
  upToMonth = 'জুন'
): LsdProcurementSummaryForFy {
  const effSectors = sectors && sectors.length > 0 ? sectors : DEFAULT_LSD_RECEIPT_SECTORS;
  const { startIso, endIso } = monthEndIsoForFy(fy, upToMonth);
  let boroDhanMt = 0;
  let amonDhanMt = 0;
  let boroChalMt = 0;
  let amonChalMt = 0;
  const usedKhamars: LsdKhamar[] = [];

  for (const k of khamars) {
    if (isExcludedFromProcurementReport(k, effSectors)) continue;
    const iso = toIsoDateStr(k.receiptDate) || toIsoDateStr((k.createdAt || '').slice(0, 10));
    if (!iso || iso < startIso || iso > endIso) continue;
    const qty = Number(k.initialQty) || 0;
    if (qty <= 0) continue;

    const comm = normLsdCommodity(k.commodity);
    const season = detectSeasonFromKhamar(k, effSectors, iso);
    usedKhamars.push(k);
    if (comm === 'ধান') {
      if (season === 'boro') boroDhanMt = k3(boroDhanMt + qty);
      else amonDhanMt = k3(amonDhanMt + qty);
    } else if (comm === 'চাল') {
      if (season === 'boro') boroChalMt = k3(boroChalMt + qty);
      else amonChalMt = k3(amonChalMt + qty);
    }
  }

  return {
    boroDhanMt,
    amonDhanMt,
    boroChalMt,
    amonChalMt,
    usedKhamars,
  };
}

export function listLsdProcurementByOtherFys(
  khamars: LsdKhamar[],
  sectors: LsdReceiptSector[] = DEFAULT_LSD_RECEIPT_SECTORS,
  currentFy: string
): LsdOtherFyProcurementSummary[] {
  const effSectors = sectors && sectors.length > 0 ? sectors : DEFAULT_LSD_RECEIPT_SECTORS;
  const cleanCurrent = bnToEnDigits(currentFy).trim();
  const map = new Map<string, LsdOtherFyProcurementSummary>();

  for (const k of khamars) {
    if (isExcludedFromProcurementReport(k, effSectors)) continue;
    const iso = toIsoDateStr(k.receiptDate) || toIsoDateStr((k.createdAt || '').slice(0, 10));
    if (!iso) continue;
    const qty = Number(k.initialQty) || 0;
    if (qty <= 0) continue;
    const yr = Number(iso.slice(0, 4));
    const mon = Number(iso.slice(5, 7));
    if (!yr || !mon) continue;
    const fyStart = mon >= 7 ? yr : yr - 1;
    const fyKey = `${fyStart}-${fyStart + 1}`;
    if (fyKey === cleanCurrent) continue;

    const entry = map.get(fyKey) || {
      fy: fyKey,
      boroDhanMt: 0,
      amonDhanMt: 0,
      boroChalMt: 0,
      amonChalMt: 0,
      count: 0,
    };
    const comm = normLsdCommodity(k.commodity);
    const season = detectSeasonFromKhamar(k, effSectors, iso);
    entry.count += 1;
    if (comm === 'ধান') {
      if (season === 'boro') entry.boroDhanMt = k3(entry.boroDhanMt + qty);
      else entry.amonDhanMt = k3(entry.amonDhanMt + qty);
    } else if (comm === 'চাল') {
      if (season === 'boro') entry.boroChalMt = k3(entry.boroChalMt + qty);
      else entry.amonChalMt = k3(entry.amonChalMt + qty);
    }
    map.set(fyKey, entry);
  }

  return Array.from(map.values()).sort((a, b) => b.fy.localeCompare(a.fy));
}

export interface ReimbursementCalculation {
  c3: number;
  c4: number;
  c5: number;
  c6: number;
  c7: number;
  c8: number;
  c9: number;
  c10: number;
  c11: number;
  c12: number;
  c13: number;
  c14: number;
  c15: number;
  bk: { a: number; b: number };
}

export function computeReimbursementValues(params: {
  arDhan: number;
  arChal: number;
  q: { bd: number; ad: number; bc: number; ac: number };
  r: AccountsProcurementRates;
  reg2Totals: Record<string, { a: number; b: number }>;
}): ReimbursementCalculation {
  const { arDhan, arChal, q, r, reg2Totals } = params;
  const c3 = accNum(arDhan);
  const c4 = accNum(arChal);
  const c5 = k2(c3 + c4);
  const c6 = k3(accNum(q.bd) + accNum(q.ad));
  const c7 = k3(accNum(q.bc) + accNum(q.ac));
  const c8 = k2(accNum(q.bd) * accNum(r.bd) + accNum(q.ad) * accNum(r.ad));
  const c9 = k2(accNum(q.bc) * accNum(r.bc) + accNum(q.ac) * accNum(r.ac));
  const c10 = k2(c8 + c9);
  const c11 = k2(c5 + c10);
  const rg = reg2Totals['4124101'] || { a: 0, b: 0 };
  const bk = reg2Totals['3221108'] || { a: 0, b: 0 };
  return {
    c3,
    c4,
    c5,
    c6,
    c7,
    c8,
    c9,
    c10,
    c11,
    c12: rg.a,
    c13: rg.b,
    c14: k2(rg.a - rg.b),
    c15: k2(c11 - rg.b),
    bk,
  };
}

export function computeDemandSchedule(
  kind: 'cal' | 'bnk',
  rep: ReimbursementCalculation,
  demNotes: Record<string, string>
): Record<number, number> {
  if (kind === 'cal') {
    const c8 = accNum(demNotes.cal_paidArr);
    return {
      4: rep.c10,
      5: rep.c5,
      6: rep.c11,
      7: rep.c12,
      8: c8,
      9: k2(rep.c13 - c8),
      10: rep.c13,
      11: rep.c14,
      12: k2(rep.c11 - rep.c12),
    };
  }
  const c5 = Math.max(0, Math.ceil(rep.c10 / 100 - 1e-9));
  const c6 = accNum(demNotes.bnk_arrears);
  const c7 = k2(c5 + c6);
  const c9 = accNum(demNotes.bnk_paidArr);
  const c11 = rep.bk.b;
  return {
    4: rep.c10,
    5: c5,
    6: c6,
    7: c7,
    8: rep.bk.a,
    9: c9,
    10: k2(c11 - c9),
    11: c11,
    12: k2(rep.bk.a - rep.bk.b),
    13: k2(c7 - rep.bk.a),
  };
}

export function extractSalaryBreakdownFromItems(
  items?: AccountsBillItem[],
  sectors?: AccountsSector[]
): AccountsPayMasterItem[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  const nameMap = new Map<string, string>();
  for (const [c, n] of SAL_CODES) nameMap.set(c, n);
  for (const s of sectors || []) {
    const clean = bnToEnDigits(s.code).trim();
    if (clean && !nameMap.has(clean)) nameMap.set(clean, s.name);
  }
  const byCode = new Map<string, AccountsPayMasterItem>();
  for (const it of items) {
    const desc = String(it?.desc || '').trim();
    const amt = k2(accNum(it?.amt));
    if (!desc || amt <= 0) continue;
    const m = desc.match(/^\s*([0-9০-৯]{7})\s*(?:[—\-–:()]|\s|$)/);
    if (!m) continue;
    const code = bnToEnDigits(m[1]).trim();
    if (!code) continue;
    const tailName = desc
      .slice(m[0].length)
      .replace(/^[\s—\-–:]+/, '')
      .trim();
    const name = nameMap.get(code) || tailName || code;
    const prev = byCode.get(code);
    byCode.set(code, {
      code,
      name: prev?.name || name,
      amt: k2((prev?.amt || 0) + amt),
    });
  }
  return Array.from(byCode.values()).filter((x) => x.amt > 0);
}

export function isSalaryBillRecord(b: Partial<AccountsBill> | null | undefined): boolean {
  if (!b) return false;
  if (b.billKind === 'salary') return true;
  if (Array.isArray(b.salaryBreakdown) && b.salaryBreakdown.some((x) => accNum(x?.amt) > 0)) {
    return true;
  }
  if (
    b.salarySubType ||
    b.salaryMonth ||
    (Array.isArray(b.salaryEmployeeEntries) && b.salaryEmployeeEntries.length > 0)
  ) {
    return true;
  }
  const parsed = extractSalaryBreakdownFromItems(b.items);
  if (parsed.length === 0) return false;
  const hasAnySalCode = parsed.some((x) => SAL_CODE_SET.has(x.code));
  if (!hasAnySalCode) return false;
  if (parsed.length >= 2) return true;
  const titleNorm = String(b.title || '').normalize('NFC');
  return (
    titleNorm.includes('বেতন') ||
    titleNorm.includes('উৎসব ভাতা') ||
    titleNorm.includes('নববর্ষ ভাতা') ||
    titleNorm.includes('বকেয়া') ||
    titleNorm.includes('বকেয়া')
  );
}

export function resolveBillSalaryBreakdown(
  bill: Pick<
    AccountsBill,
    'code' | 'title' | 'items' | 'salaryBreakdown' | 'salarySubType' | 'billKind'
  >,
  sectors?: AccountsSector[]
): AccountsPayMasterItem[] {
  const nameMap = new Map<string, string>();
  for (const [c, n] of SAL_CODES) nameMap.set(c, n);
  for (const s of sectors || []) {
    const clean = bnToEnDigits(s.code).trim();
    if (clean && !nameMap.has(clean)) nameMap.set(clean, s.name);
  }
  if (Array.isArray(bill.salaryBreakdown) && bill.salaryBreakdown.length > 0) {
    const positive = bill.salaryBreakdown
      .map((sb) => {
        const clean = bnToEnDigits(sb.code || '').trim();
        return {
          code: clean,
          name: sb.name || nameMap.get(clean) || clean,
          amt: k2(accNum(sb.amt)),
        };
      })
      .filter((x) => x.code && x.amt > 0);
    if (positive.length > 0) return positive;
  }
  const fromItems = extractSalaryBreakdownFromItems(bill.items, sectors);
  if (fromItems.length > 0) return fromItems;
  const gross = k2((bill.items || []).reduce((t, it) => t + accNum(it.amt), 0));
  if (gross > 0) {
    if (bill.salarySubType === 'festival') {
      return [{ code: '3111325', name: nameMap.get('3111325') || 'উৎসব ভাতা', amt: gross }];
    }
    if (bill.salarySubType === 'nababarsha') {
      return [{ code: '3111335', name: nameMap.get('3111335') || 'বাংলা নববর্ষ ভাতা', amt: gross }];
    }
    const cleanCode = bnToEnDigits(bill.code || '').trim();
    if (cleanCode) {
      return [{ code: cleanCode, name: nameMap.get(cleanCode) || bill.title || cleanCode, amt: gross }];
    }
  }
  return [];
}

export function extractBillCodeAmounts(
  bill: AccountsBill,
  sectors?: AccountsSector[]
): Array<{ code: string; name: string; amt: number }> {
  if (isSalaryBillRecord(bill)) {
    const resolved = resolveBillSalaryBreakdown(bill, sectors);
    if (resolved.length > 0) return resolved;
  }
  const itemSplit = extractSalaryBreakdownFromItems(bill.items, sectors);
  if (itemSplit.length > 1) return itemSplit;
  const code = bnToEnDigits(bill.code || '').trim();
  const gross = k2((bill.items || []).reduce((t, it) => t + accNum(it.amt), 0));
  if (code && gross > 0) {
    return [{ code, name: bill.title || '', amt: gross }];
  }
  return [];
}

export function computeMexpState(
  mexpList: AccountsMexpMonth[],
  fy: string,
  month: string,
  sectors: AccountsSector[],
  bills: AccountsBill[] = []
): {
  currentEntry: AccountsMexpMonth;
  rows: AccountsMexpRow[];
  cumPrev: Record<string, number>;
  usedIds: Record<string, string>;
  missMonths: string[];
  autoLinkedBillIds: string[];
} {
  const normFy = bnToEnDigits(fy).trim();
  const targetMonth = normalizeAccountsMonthName(month) || month;
  const targetIdx = ACCOUNTS_MONTHS.indexOf(targetMonth as (typeof ACCOUNTS_MONTHS)[number]);
  const fyMonths = mexpList.filter((m) => bnToEnDigits(m.fy).trim() === normFy);
  const fyBills = bills.filter((b) => bnToEnDigits(b.fy).trim() === normFy);
  const fyBillIds = new Set(fyBills.map((b) => b.id));

  // Subtract any saved bill-linked `approved` entries belonging to bills in `fyBills`
  // so moved/edited/reverted bills never leave stale amounts in old months,
  // then add back strictly withdrawn bills (`Boolean(bill.withdrawn)`) in their exact withdrawal month.
  const staleSubtractByMonth = new Map<string, Map<string, number>>();
  const usedIds: Record<string, string> = {};

  for (const mEntry of fyMonths) {
    const mName = normalizeAccountsMonthName(mEntry.month) || mEntry.month;
    let subMap = staleSubtractByMonth.get(mName);
    if (!subMap) {
      subMap = new Map<string, number>();
      staleSubtractByMonth.set(mName, subMap);
    }
    for (const a of mEntry.approved || []) {
      const rawId = String(a?.id || '').trim();
      if (!rawId) continue;
      const baseId = rawId.split('::')[0].trim();
      if (baseId && fyBillIds.has(baseId)) {
        const c = bnToEnDigits(a.code || '').trim();
        const amt = k2(accNum(a.amt));
        if (c && amt > 0) {
          subMap.set(c, k2((subMap.get(c) || 0) + amt));
        }
      } else if (baseId && mName !== targetMonth) {
        usedIds[baseId] = mName;
        usedIds[rawId] = mName;
      }
    }
  }

  const liveAdditionsByMonth = new Map<string, Map<string, { name: string; amt: number }>>();
  const liveBillIdsByMonth = new Map<string, string[]>();
  const liveApprovedEntriesByMonth = new Map<string, Array<{ id: string; code: string; amt: number }>>();

  for (const bill of fyBills) {
    if (!bill.withdrawn) continue;
    const resolvedM = resolveAccountsBillMonth(bill);
    if (!resolvedM) continue;

    const codeEntries = extractBillCodeAmounts(bill, sectors);
    if (codeEntries.length === 0) continue;

    if (resolvedM !== targetMonth) {
      usedIds[bill.id] = resolvedM;
    }

    let codeMap = liveAdditionsByMonth.get(resolvedM);
    if (!codeMap) {
      codeMap = new Map<string, { name: string; amt: number }>();
      liveAdditionsByMonth.set(resolvedM, codeMap);
    }
    const idList = liveBillIdsByMonth.get(resolvedM) || [];
    idList.push(bill.id);
    liveBillIdsByMonth.set(resolvedM, idList);

    const appList = liveApprovedEntriesByMonth.get(resolvedM) || [];
    for (const ce of codeEntries) {
      const prev = codeMap.get(ce.code);
      codeMap.set(ce.code, {
        name: prev?.name || ce.name,
        amt: k2((prev?.amt || 0) + ce.amt),
      });
      appList.push({
        id: isSalaryBillRecord(bill) || codeEntries.length > 1 ? `${bill.id}::${ce.code}` : bill.id,
        code: ce.code,
        amt: ce.amt,
      });
    }
    liveApprovedEntriesByMonth.set(resolvedM, appList);
  }

  const savedSet = new Set<string>();
  const cumPrev: Record<string, number> = {};
  let currentEntry: AccountsMexpMonth | undefined;

  for (const mEntry of fyMonths) {
    const mName = normalizeAccountsMonthName(mEntry.month) || mEntry.month;
    const idx = ACCOUNTS_MONTHS.indexOf(mName as (typeof ACCOUNTS_MONTHS)[number]);
    const subMap = staleSubtractByMonth.get(mName);
    const liveMap = liveAdditionsByMonth.get(mName);

    const effectiveMonthMap = new Map<string, number>();
    let hasNote = false;
    for (const r of mEntry.rows || []) {
      const code = bnToEnDigits(r.code).trim();
      if (!code) continue;
      if (String(r.note || '').trim() !== '') hasNote = true;
      const sub = subMap?.get(code) || 0;
      const baseCur = Math.max(0, k2(accNum(r.cur) - sub));
      if (baseCur > 0) effectiveMonthMap.set(code, k2((effectiveMonthMap.get(code) || 0) + baseCur));
    }
    if (liveMap) {
      liveMap.forEach((v, code) => {
        if (v.amt > 0) {
          effectiveMonthMap.set(code, k2((effectiveMonthMap.get(code) || 0) + v.amt));
        }
      });
    }

    const hasPositiveCur = Array.from(effectiveMonthMap.values()).some((v) => v > 0);
    const hasNonBillApproved = (mEntry.approved || []).some((a) => {
      const baseId = String(a?.id || '').split('::')[0].trim();
      return baseId && !fyBillIds.has(baseId);
    });
    const hasData =
      hasPositiveCur ||
      hasNote ||
      hasNonBillApproved ||
      Boolean(mEntry.meta?.memo || mEntry.meta?.date);
    if (hasData) savedSet.add(mName);

    if (mName === targetMonth) {
      currentEntry = mEntry;
    } else if (idx >= 0 && targetIdx >= 0 && idx < targetIdx) {
      effectiveMonthMap.forEach((amt, code) => {
        if (amt > 0) cumPrev[code] = k2((cumPrev[code] || 0) + amt);
      });
    }
  }

  // Add withdrawn bills for months that don't yet have a saved MEXP document
  const existingMonthNames = new Set(
    fyMonths.map((mEntry) => normalizeAccountsMonthName(mEntry.month) || mEntry.month)
  );
  liveAdditionsByMonth.forEach((codeMap, mName) => {
    if (existingMonthNames.has(mName)) return;
    if (codeMap.size > 0) savedSet.add(mName);
    if (mName === targetMonth) return;
    const idx = ACCOUNTS_MONTHS.indexOf(mName as (typeof ACCOUNTS_MONTHS)[number]);
    if (idx >= 0 && targetIdx >= 0 && idx < targetIdx) {
      codeMap.forEach((v, code) => {
        cumPrev[code] = k2((cumPrev[code] || 0) + v.amt);
      });
    }
  });

  const missMonths =
    targetIdx > 0
      ? ACCOUNTS_MONTHS.slice(0, targetIdx).filter((mName) => !savedSet.has(mName))
      : [];

  const savedRows = currentEntry?.rows || [];
  const byCode = new Map<string, AccountsMexpRow>();
  for (const r of savedRows) {
    byCode.set(bnToEnDigits(r.code).trim(), r);
  }
  const targetSubMap = staleSubtractByMonth.get(targetMonth);
  const currentLiveMap = liveAdditionsByMonth.get(targetMonth);
  const knownCodes = new Set(sectors.map((s) => bnToEnDigits(s.code).trim()));
  const seenCodes = new Set<string>();

  const calcNetCur = (code: string, savedVal: number) => {
    const sub = targetSubMap?.get(code) || 0;
    const liveAdd = currentLiveMap?.get(code)?.amt || 0;
    return k2(Math.max(0, k2(savedVal - sub)) + liveAdd);
  };

  const mergedRows: AccountsMexpRow[] = sectors.map((s) => {
    const code = bnToEnDigits(s.code).trim();
    seenCodes.add(code);
    const hit = byCode.get(code);
    return {
      code,
      name: s.name,
      cur: calcNetCur(code, hit ? accNum(hit.cur) : 0),
      note: hit?.note || '',
    };
  });
  for (const r of savedRows) {
    const code = bnToEnDigits(r.code).trim();
    if (!knownCodes.has(code) && !seenCodes.has(code)) {
      seenCodes.add(code);
      mergedRows.push({
        code,
        name: r.name || 'অন্যান্য খাত',
        cur: calcNetCur(code, accNum(r.cur)),
        note: r.note || '',
      });
    }
  }
  if (currentLiveMap) {
    currentLiveMap.forEach((v, code) => {
      if (!seenCodes.has(code)) {
        seenCodes.add(code);
        mergedRows.push({
          code,
          name: v.name || 'অন্যান্য খাত',
          cur: v.amt,
          note: '',
        });
      }
    });
  }

  const syncedNonBillApproved = (currentEntry?.approved || []).filter((a) => {
    const baseId = String(a?.id || '').split('::')[0].trim();
    return baseId && !fyBillIds.has(baseId);
  });
  const syncedApproved = [
    ...syncedNonBillApproved,
    ...(liveApprovedEntriesByMonth.get(targetMonth) || []),
  ];

  return {
    currentEntry: currentEntry
      ? {
          ...currentEntry,
          rows: mergedRows,
          approved: syncedApproved,
        }
      : {
          id: `${normFy}::${targetMonth}`,
          fy: normFy,
          month: targetMonth,
          meta: {},
          rows: mergedRows,
          approved: syncedApproved,
        },
    rows: mergedRows,
    cumPrev,
    usedIds,
    missMonths,
    autoLinkedBillIds: liveBillIdsByMonth.get(targetMonth) || [],
  };
}

export function khaSectorList(sectors: AccountsSector[]): AccountsSector[] {
  const filtered = sectors.filter(
    (s) => !SAL_CODE_SET.has(s.code) && s.code !== '4124101' && s.code !== '3221108'
  );
  if (!filtered.some((s) => s.code === '3211109')) {
    filtered.push({ code: '3211109', name: 'সাকুল্য বেতন(শ্রমিক মজুরী)' });
  }
  return [...filtered].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

export function blankSalaryRow(fy: string, id: string): AccountsSalaryRow {
  return {
    id,
    fy,
    name: '',
    desig: '',
    monthly: 0,
    annual: 0,
    c: Array(16).fill(0),
    remark: '',
  };
}

export function salaryRowTotal(r: AccountsSalaryRow): number {
  return k2(accNum(r.annual) + (r.c || []).reduce((t, x) => t + accNum(x), 0));
}

export function buildKhaMap(khaList: AccountsKhaEntry[], fy: string): Record<string, AccountsKhaEntry> {
  const normFy = bnToEnDigits(fy).trim();
  const out: Record<string, AccountsKhaEntry> = {};
  for (const k of khaList) {
    if (bnToEnDigits(k.fy).trim() !== normFy) continue;
    const code = bnToEnDigits(k.code).trim();
    if (code) out[code] = k;
  }
  return out;
}

export type AccountsBudgetGroup = 'salary' | 'ancillary' | 'reimbursement';

export function classifyAccountsSectorGroup(code: string): AccountsBudgetGroup {
  const c = bnToEnDigits(code).trim();
  if (c === '4124101' || c === '3221108') return 'reimbursement';
  if (SAL_CODE_SET.has(c) || c.startsWith('31')) return 'salary';
  return 'ancillary';
}

export interface BudgetGroupSummary {
  allot: number;
  spent: number;
  rem: number;
}

export function computeBudgetGroupTotals(
  sectors: AccountsSector[],
  reg2Totals: Record<string, { a: number; b: number }>
): Record<AccountsBudgetGroup, BudgetGroupSummary> {
  const out: Record<AccountsBudgetGroup, BudgetGroupSummary> = {
    salary: { allot: 0, spent: 0, rem: 0 },
    ancillary: { allot: 0, spent: 0, rem: 0 },
    reimbursement: { allot: 0, spent: 0, rem: 0 },
  };
  const seen = new Set<string>();
  const addCode = (rawCode: string) => {
    const c = bnToEnDigits(rawCode).trim();
    if (!c || seen.has(c)) return;
    seen.add(c);
    const t = reg2Totals[c];
    if (!t) return;
    const grp = classifyAccountsSectorGroup(c);
    out[grp].allot = k2(out[grp].allot + accNum(t.a));
    out[grp].spent = k2(out[grp].spent + accNum(t.b));
    out[grp].rem = k2(out[grp].allot - out[grp].spent);
  };
  for (const s of sectors) addCode(s.code);
  for (const code of Object.keys(reg2Totals)) addCode(code);
  return out;
}
