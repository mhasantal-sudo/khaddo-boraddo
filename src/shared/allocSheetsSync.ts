import {
  CATEGORY_BY_NAME,
  DEFAULT_LSD_NAMES,
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_LSD_SETTINGS,
  DEFAULT_OFFICER_PROFILE,
  createDefaultTemplatesMap,
  type AccountBudgetHead,
  type AccountTransaction,
  type AccountsDataBundle,
  type AllocationCategory,
  type AllocationDatabase,
  type CategoryRate,
  type ChairmanEntry,
  type ChallanRecord,
  type DCAllocation,
  type DOBook,
  type DOIssue,
  type DealerSuballocation,
  type FireServiceEntry,
  type FoodDealer,
  type GeneratedOfficialLetter,
  type GrainType,
  type LsdBagType,
  type LsdCommodity,
  type LsdDeliveryItem,
  type LsdDeliveryType,
  type LsdEmptyBagDirection,
  type LsdEmptyBagEntry,
  type LsdKhamar,
  type LsdKhamarAllocation,
  type LsdReceiptSector,
  type LsdSettings,
  type MillerEntry,
  type MillerRecipientRole,
  type MinistryAllocation,
  type OMSDealer,
  type ProjectEntry,
  type SavedLetterTemplate,
  type SavedOfficialArchiveDoc,
  type UNOSuballocation,
} from '../types/allocation';
import { createDefaultLetterTemplates } from './letterTemplates';
import { SOURCE_DATA_SPREADSHEET_ID, type DriveSpreadsheetFile } from '../types/grain';
import { bnToEnDigits, fiscalYearLabel, isChallanOnOrBeforeDo, isFireServiceLabel, isPlaceholderUnion, isSamePartyName, memosLikelyMatch, namesFuzzyMatch, namesLikelyMatch, normChallanNo, normDoNo, normMemoNo, normPersonName, parseMonthYear, parseNum, round2, round3, roundByGrain, roundKernel, toBnDigits, toIsoDateStr, uid, unionsLikelyMatch } from './bnUtils';
import { callGasAction } from './gasBridge';
import {
  GoogleAuthExpiredError,
  extractSpreadsheetId,
  fetchPublicCsvWithFallback,
  getPublicSpreadsheetMetadata,
  getSpreadsheetMetadata,
  listUserSpreadsheets,
  type SpreadsheetMetadata,
} from './googleSheetsSync';
import {
  ACCOUNTS_APP_TABS,
  buildAccountsRowsForTabs,
  parseAccountsFromRawTables,
  type AccountsRawTabKey,
} from './accountsSheetsSync';
import { accNum, ensureAccountsData, isSalaryBillRecord, resolveBillSalaryBreakdown } from './accountsEngine';
import { detectSalaryEntriesCorruption } from './salaryBillDistribution';
import { enrichGrPuja2026Database } from './grPuja2026Lookup';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const ALLOC_SHEET_TABS = {
  ministry: {
    name: 'Ministry_Allocation',
    aliases: [
      'ministry_allocation',
      'ministryallocation',
      'ministry_alloc',
      'ministry_entry',
      'ministry',
      'allocation',
      'ministry_allocations',
      'ministryallocations',
      'ministry_entries',
      'ministry_list',
      'allocations',
      'মন্ত্রণালয়_বরাদ্দ',
      'মন্ত্রণালয়_বরাদ্দ_এন্ট্রি',
      'মন্ত্রণালয়ের_বরাদ্দ',
      'মন্ত্রণালয়',
      'বরাদ্দ',
    ],
    headers: ['category', 'memoNo', 'memoDate', 'allocationQty', 'grain', 'phase', 'comment', 'createdAt', 'id'],
  },
  dc: {
    name: 'DC_Allocation',
    aliases: [
      'dc_allocation',
      'dcallocation',
      'dc_alloc',
      'dc_entry',
      'district_allocation',
      'dc',
      'dc_allocations',
      'dcallocations',
      'dc_entries',
      'district_allocations',
      'জেলা_প্রশাসক',
      'জেলা_প্রশাসক_বরাদ্দ',
      'ডিসি_বরাদ্দ',
      'ডিসি_বরাদ্দ_এন্ট্রি',
      'ডিসি',
    ],
    headers: ['category', 'ministryMemo', 'dcMemo', 'dcDate', 'allocationQty', 'createdAt', 'id', 'comment'],
  },
  dealerSub: {
    name: 'Dealer_Suballocation',
    aliases: [
      'dealer_suballocation',
      'dealersuballocation',
      'dealer_allocation',
      'dealer_entry',
      'suballocation',
      'sub_allocation',
      'dealer_sub',
      'ucf_suballocation',
      'ucf_allocation',
      'dealer_suballocations',
      'dealersuballocations',
      'dealer_allocations',
      'suballocations',
      'sub_allocations',
      'ucf_suballocations',
      'ucf_allocations',
      'ডিলার_উপবরাদ্দ',
      'ইউসিএফ_উপবরাদ্দ',
      'উপবরাদ্দ',
    ],
    headers: ['category', 'sourceMemo', 'unoMemo', 'date', 'dealerName', 'unionName', 'salesCenter', 'cardCount', 'unusedCards', 'allocationQty', 'totalAmount', 'taxAmount', 'createdAt', 'id', 'openingStock', 'comment'],
  },
  grProjects: {
    name: 'GR_Project',
    aliases: [
      'gr_project',
      'grproject',
      'gr_projects',
      'grprojects',
      'জিআর_প্রকল্প',
      'জি_আর_প্রকল্প',
      'জিআরপ্রকল্প',
      'জি_আর_প্রকল্প_তালিকা',
    ],
    headers: ['category', 'dcMemo', 'projectNo', 'projectName', 'presidentName', 'unionName', 'allocationQty', 'createdAt', 'id', 'comment'],
  },
  kabikhaProjects: {
    name: 'Kabikha_Project',
    aliases: [
      'kabikha_project',
      'kabikhaproject',
      'kabikha_projects',
      'kabikhaprojects',
      'কাবিখা_প্রকল্প',
      'কাবিখাপ্রকল্প',
      'কাবিখা_প্রকল্প_তালিকা',
    ],
    headers: ['category', 'dcMemo', 'projectNo', 'projectName', 'presidentName', 'unionName', 'allocationQty', 'createdAt', 'id', 'comment'],
  },
  unoSub: {
    name: 'UNO_Suballocation',
    aliases: [
      'uno_suballocation',
      'unosuballocation',
      'uno_allocation',
      'unoallocation',
      'uno_sub',
      'uno_entry',
      'upazila_suballocation',
      'upazila_allocation',
      'uno',
      'relief_suballocation',
      'uno_suballocations',
      'unosuballocations',
      'uno_allocations',
      'unoallocations',
      'uno_entries',
      'upazila_suballocations',
      'upazila_allocations',
      'relief_suballocations',
      'ইউএনও_উপবরাদ্দ',
      'ইউএনও_উপবরাদ্দ_এন্ট্রি',
      'ইউএনও_বরাদ্দ',
      'ত্রাণ_উপবরাদ্দ',
      'ত্রাণ_বরাদ্দ',
    ],
    headers: ['category', 'ministryMemo', 'dcMemo', 'unoMemo', 'unoDate', 'unionName', 'recipientName', 'projectNo', 'projectName', 'allocationQty', 'createdAt', 'id', 'comment'],
  },
  doBooks: {
    name: 'DO_Book',
    aliases: ['do_book', 'dobook', 'do_books', 'dobooks', 'ডিও_বই'],
    headers: ['bookNo', 'startPage', 'endPage', 'totalCount', 'createdAt', 'id'],
  },
  doIssue: {
    name: 'DO_Issue',
    aliases: ['do_issue', 'doissue', 'do_entry', 'do_list', 'do_register', 'do_issues', 'do_entries', 'ডিও_ইস্যু', 'ডিও_এন্ট্রি', 'ডিও'],
    headers: ['doNo', 'issueDate', 'lsdName', 'category', 'unionName', 'recipientName', 'salesCenter', 'allocationQty', 'ministryMemo', 'dcMemo', 'unoMemo', 'projectNo', 'dealerAllocationId', 'challanNo', 'challanDate', 'challanAmount', 'taxChallanNo', 'taxChallanDate', 'taxChallanAmount', 'requiredAmount', 'requiredTaxAmount', 'createdAt', 'id', 'comment'],
  },
  challans: {
    name: 'Challan',
    aliases: [
      'challan',
      'challan_entry',
      'challan_register',
      'treasury_challan',
      'challans',
      'treasury_challans',
      'চালান',
      'ট্রেজারি_চালান',
      'চালান_এন্ট্রি',
      'চালান_রেজিস্টার',
    ],
    headers: ['challanNo', 'challanDate', 'category', 'dealerName', 'challanType', 'bankName', 'doNo', 'recordedAmount', 'depositedAmount', 'note', 'createdAt', 'dealerAllocationId', 'doDate', 'allocationQty', 'id'],
  },
  foodDealers: {
    name: 'Food_Dealer',
    aliases: ['food_dealer', 'fooddealer', 'dealer_food', 'food_dealers', 'dealers_food', 'খাদ্য_বান্ধব_ডিলার', 'খাদ্যবান্ধব_ডিলার'],
    headers: ['id', 'dealerName', 'fatherName', 'nid', 'mobile', 'unionName', 'salesCenter', 'cardCount', 'totalQty', 'poNo', 'poDate', 'bankName', 'amount', 'supervisorName', 'supervisorDesignation', 'supervisorMobile', 'tcbCardCount'],
  },
  omsDealers: {
    name: 'OMS_Dealer',
    aliases: ['oms_dealer', 'omsdealer', 'dealer_oms', 'oms_dealers', 'dealers_oms', 'ওএমএস_ডিলার'],
    headers: ['id', 'dealerName', 'fatherName', 'nid', 'mobile', 'areaType', 'unionName', 'municipality', 'salesCenter', 'poNo', 'poDate', 'bankName', 'amount', 'supervisorName', 'supervisorDesignation', 'supervisorMobile', 'tcbCardCount', 'cardCount'],
  },
  chairmen: {
    name: 'Chairman',
    aliases: ['chairman', 'chairmen', 'চেয়ারম্যান', 'ইউপি_চেয়ারম্যান'],
    headers: ['id', 'unionName', 'chairmanName', 'mobile', 'supervisorName', 'supervisorMobile'],
  },
  fireServices: {
    name: 'Fire_Service',
    aliases: ['fire_service', 'fireservice', 'ep_office', 'fire_services', 'fireservices', 'ep_offices', 'ফায়ার_সার্ভিস'],
    headers: ['id', 'officeName', 'divisionName', 'riceRate', 'wheatRate'],
  },
  millers: {
    name: 'Miller',
    aliases: ['miller', 'millers', 'rice_mill', 'ricemill', 'mill', 'mills', 'মিলার', 'মিলার_তালিকা', 'মিল_তালিকা', 'রাইস_মিল'],
    headers: ['id', 'millerName', 'millName', 'ownerName', 'representativeName', 'recipientRole', 'mobile', 'unionName', 'address', 'licenseNo', 'note'],
  },
  rates: {
    name: 'Category_Rate',
    aliases: ['category_rate', 'rate', 'price_rate', 'category_rates', 'rates', 'price_rates', 'দর', 'একক_মূল্য'],
    headers: ['id', 'category', 'unitPrice', 'taxRate'],
  },
  lsdKhamars: {
    name: 'LSD_Khamar',
    aliases: ['lsd_khamar', 'lsdkhamar', 'lsd_khamars', 'lsdkhamars', 'খামাল_মজুদ', 'খামাল', 'এলএসডি_খামাল'],
    headers: [
      'commodity',
      'sectorId',
      'sectorName',
      'reportGroupLabel',
      'godownNo',
      'khamarNo',
      'khamalCode',
      'khamalSerial',
      'khamalCardNo',
      'receiptDate',
      'bagType',
      'initialBags',
      'initialQty',
      'shortfallQty',
      'shortfallDate',
      'shortfallNote',
      'comment',
      'createdAt',
      'id',
    ],
  },
  lsdDeliveries: {
    name: 'LSD_Delivery',
    aliases: ['lsd_delivery', 'lsddelivery', 'lsd_deliveries', 'lsddeliveries', 'খামাল_বিতরণ', 'এলএসডি_বিতরণ'],
    headers: [
      'deliveryType',
      'deliveryDate',
      'doId',
      'doNo',
      'vInvoiceNo',
      'destinationCenter',
      'millName',
      'category',
      'commodity',
      'recipientName',
      'totalRequestedQty',
      'khamalsSummary',
      'khamarAllocationsJson',
      'note',
      'createdAt',
      'id',
    ],
  },
  lsdEmptyBags: {
    name: 'LSD_EmptyBag',
    aliases: ['lsd_empty_bag', 'lsdemptybag', 'lsd_empty_bags', 'lsdemptybags', 'empty_bag', 'empty_bags', 'খালি_বস্তা', 'এলএসডি_খালি_বস্তা'],
    headers: [
      'godownNo',
      'bagType',
      'entryDate',
      'direction',
      'bags',
      'shortfallBags',
      'sourceOrNote',
      'createdAt',
      'id',
    ],
  },
  accountTransactions: {
    name: 'Accounts_Ledger',
    aliases: ['accounts_ledger', 'account_ledger', 'account_transactions', 'accounts', 'অর্থ_হিসাব', 'হিসাব_লেজার'],
    headers: ['date', 'type', 'head', 'economicCode', 'partyName', 'voucherOrChallanNo', 'amount', 'note', 'createdAt', 'id'],
  },
  accountBudgets: {
    name: 'Accounts_Budget',
    aliases: ['accounts_budget', 'account_budget', 'account_budgets', 'অর্থ_বাজেট', 'বাজেট'],
    headers: ['fiscalYear', 'headName', 'economicCode', 'allocatedBudget', 'id'],
  },
  accountsSettings: ACCOUNTS_APP_TABS.accountsSettings,
  accountsSectors: ACCOUNTS_APP_TABS.accountsSectors,
  accountsTaxRates: ACCOUNTS_APP_TABS.accountsTaxRates,
  accountsReg1: ACCOUNTS_APP_TABS.accountsReg1,
  accountsBills: ACCOUNTS_APP_TABS.accountsBills,
  accountsPayMaster: ACCOUNTS_APP_TABS.accountsPayMaster,
  accountsSalary: ACCOUNTS_APP_TABS.accountsSalary,
  accountsKha: ACCOUNTS_APP_TABS.accountsKha,
  accountsMexp: ACCOUNTS_APP_TABS.accountsMexp,
  accountsNotes: ACCOUNTS_APP_TABS.accountsNotes,
  settings: {
    name: 'Alloc_Settings',
    aliases: ['alloc_settings', 'alloc_setting', 'settings', 'report_settings', 'config', 'সেটিংস'],
    headers: ['key', 'value'],
  },
} as const;

type AllocationTabKey = keyof typeof ALLOC_SHEET_TABS;

function normKey(s: unknown): string {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function normColKey(s: unknown): string {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .trim()
    .toLowerCase()
    .replace(/[\s_.\-/():]+/g, '');
}

interface DateOrderPref {
  dashPreferMdy: boolean;
  slashPreferMdy: boolean;
  overallPreferMdy: boolean;
}

interface TableDateProfile {
  tablePref: DateOrderPref;
  colPrefByIdx: Map<number, DateOrderPref>;
  colPrefByNormHeader: Map<string, DateOrderPref>;
}

const DATE_COL_NORM_KEYS = new Set(
  [
    'date',
    'memodate',
    'orderdate',
    'entrydate',
    'dcdate',
    'dcmemodate',
    'unodate',
    'ucfdate',
    'subdate',
    'issuedate',
    'dodate',
    'challandate',
    'mainchallandate',
    'taxchallandate',
    'incometaxdate',
    'incometaxchallandate',
    'podate',
    'receiptdate',
    'deliverydate',
    'shortfalldate',
    'তারিখ',
    'স্মারকতারিখ',
    'স্মারকেরতারিখ',
    'ডিসিতারিখ',
    'ডিসিতারিক',
    'উপবরাদ্দতারিখ',
    'ইস্যুতারিখ',
    'ডিওতারিখ',
    'চালানেরতারিখ',
    'জমারতারিখ',
    'আয়করতারিখ',
    'আয়করচালানেরতারিখ',
    'পেঅর্ডারতারিখ',
    'প্রাপ্তিরতারিখ',
    'বিতরণেরতারিখ',
    'ঘাটতিতারিখ',
  ].map((k) => normColKey(k))
);

function isDateColumnHeader(header: unknown): boolean {
  const nh = normColKey(header);
  if (!nh) return false;
  if (nh === 'createdat' || nh === 'updatedat' || nh === 'timestamp' || nh === 'created') return false;
  return DATE_COL_NORM_KEYS.has(nh);
}

function isUsSpreadsheetLocale(locale?: string): boolean {
  const clean = String(locale || '').trim();
  return /^(?:en_US|en_AS|en_GU|en_MH|en_MP|en_PR|en_UM|en_VI|es_US)$/i.test(clean);
}

function toDateOrderPref(pref?: boolean | DateOrderPref): DateOrderPref {
  if (typeof pref === 'object' && pref !== null) return pref;
  const b = Boolean(pref);
  return { dashPreferMdy: b, slashPreferMdy: b, overallPreferMdy: b };
}

function detectDateOrderFromCells(
  cells: unknown[],
  fallback: boolean | DateOrderPref = false,
  inheritSeparatorFromOverall = false
): DateOrderPref {
  const base = toDateOrderPref(fallback);
  let dashMdy = 0;
  let dashDmy = 0;
  let slashMdy = 0;
  let slashDmy = 0;
  for (const cell of cells) {
    if (typeof cell !== 'string') continue;
    const s = bnToEnDigits(cell).trim();
    const m = s.match(/^(\d{1,2})([/-])(\d{1,2})\2(\d{4})(?:$|[^\d])/);
    if (!m) continue;
    const a = Number(m[1]);
    const sep = m[2];
    const b = Number(m[3]);
    if (b > 12 && a >= 1 && a <= 12) {
      if (sep === '-') dashMdy += 1;
      else slashMdy += 1;
    } else if (a > 12 && b >= 1 && b <= 12) {
      if (sep === '-') dashDmy += 1;
      else slashDmy += 1;
    }
  }
  const totalMdy = dashMdy + slashMdy;
  const totalDmy = dashDmy + slashDmy;
  const overallPreferMdy = totalMdy !== totalDmy ? totalMdy > totalDmy : base.overallPreferMdy;
  const dashPreferMdy =
    dashMdy !== dashDmy
      ? dashMdy > dashDmy
      : inheritSeparatorFromOverall && totalMdy !== totalDmy
        ? overallPreferMdy
        : base.dashPreferMdy;
  const slashPreferMdy =
    slashMdy !== slashDmy
      ? slashMdy > slashDmy
      : inheritSeparatorFromOverall && totalMdy !== totalDmy
        ? overallPreferMdy
        : base.slashPreferMdy;
  return { dashPreferMdy, slashPreferMdy, overallPreferMdy };
}

/**
 * Detect whether a sheet table predominantly uses US M/D/YYYY dates (e.g. 7/19/2026, 8/27/2026)
 * vs D/M/YYYY dates. Returns true if MDY markers appear strictly more than DMY markers.
 */
function detectPreferMdy(rows: unknown[][], defaultPreferMdy = false): boolean {
  const maxRows = Math.min(rows.length, 400);
  const cells: unknown[] = [];
  for (let i = 1; i < maxRows; i++) {
    const r = rows[i] || [];
    for (const cell of r) cells.push(cell);
  }
  return detectDateOrderFromCells(cells, defaultPreferMdy, true).overallPreferMdy;
}

function detectTableDateProfile(
  rows: unknown[][],
  fallback: boolean | DateOrderPref = false
): TableDateProfile {
  if (!rows || rows.length < 2) {
    return {
      tablePref: toDateOrderPref(fallback),
      colPrefByIdx: new Map(),
      colPrefByNormHeader: new Map(),
    };
  }
  const headerIdx = findHeaderRowIndex(rows);
  const maxRows = Math.min(rows.length, 500);
  const allCells: unknown[] = [];
  for (let i = headerIdx + 1; i < maxRows; i++) {
    const r = rows[i] || [];
    for (const c of r) allCells.push(c);
  }
  const tablePref = detectDateOrderFromCells(allCells, fallback, true);
  const colPrefByIdx = new Map<number, DateOrderPref>();
  const colPrefByNormHeader = new Map<string, DateOrderPref>();
  const rawHeaders = rows[headerIdx] || [];
  for (let cIdx = 0; cIdx < rawHeaders.length; cIdx++) {
    const colCells: unknown[] = [];
    for (let rIdx = headerIdx + 1; rIdx < maxRows; rIdx++) {
      const val = rows[rIdx]?.[cIdx];
      if (typeof val === 'string' && val.trim() !== '') colCells.push(val);
    }
    const colPref = colCells.length > 0 ? detectDateOrderFromCells(colCells, tablePref) : tablePref;
    colPrefByIdx.set(cIdx, colPref);
    const nk = normKey(rawHeaders[cIdx]);
    if (nk && !colPrefByNormHeader.has(nk)) {
      colPrefByNormHeader.set(nk, colPref);
    }
  }
  return { tablePref, colPrefByIdx, colPrefByNormHeader };
}

function resolveColDatePref(profile: TableDateProfile, candidateHeaders: string[]): DateOrderPref {
  for (const h of candidateHeaders) {
    const nk = normKey(h);
    const hit = nk ? profile.colPrefByNormHeader.get(nk) : undefined;
    if (hit) return hit;
  }
  return profile.tablePref;
}

function parseDateStr(val: unknown, preferMdy: boolean | DateOrderPref = false): string {
  if (val === null || val === undefined || val === '') return '';
  const decodeExcelSerial = (serial: number): string => {
    const wholeDays = Math.floor(serial + 1e-4);
    const ms = (wholeDays - 25569) * 86400 * 1000;
    const d = new Date(ms);
    if (!Number.isNaN(d.getTime())) {
      const y = d.getUTCFullYear();
      const m = String(d.getUTCMonth() + 1).padStart(2, '0');
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    }
    return '';
  };
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    const decoded = decodeExcelSerial(val);
    if (decoded) return decoded;
  }
  const s = bnToEnDigits(String(val)).trim();
  if (!s) return '';
  if (/^\d{5}(?:\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (Number.isFinite(serial) && serial > 20000 && serial < 80000) {
      const decoded = decodeExcelSerial(serial);
      if (decoded) return decoded;
    }
  }
  const mIso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:$|[^\d])/);
  if (mIso) {
    const mon = Number(mIso[2]);
    const day = Number(mIso[3]);
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${mIso[1]}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const slash = s.match(/^(\d{1,2})([/-])(\d{1,2})\2(\d{4})(?:$|[^\d])/);
  if (slash) {
    const pref = toDateOrderPref(preferMdy);
    const a = Number(slash[1]);
    const sep = slash[2];
    const b = Number(slash[3]);
    const y = slash[4];
    const useMdy = sep === '-' ? pref.dashPreferMdy : pref.slashPreferMdy;
    let mon: number;
    let day: number;
    if (a > 12) {
      day = a;
      mon = b;
    } else if (b > 12) {
      mon = a;
      day = b;
    } else if (useMdy) {
      mon = a;
      day = b;
    } else {
      day = a;
      mon = b;
    }
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return `${y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return s;
}

function normalizeCategoryName(raw: unknown, hintText?: string): AllocationCategory {
  const s = String(raw ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
  const compact = s.replace(/\s+/g, '').toLowerCase();
  const valid: AllocationCategory[] = [
    'খাদ্য বান্ধব',
    'ওএমএস সাধারণ',
    'ওএমএস বিশেষ',
    'ওএমএস টিসিবি',
    'ইপি চাল',
    'ইপি গম',
    'ভিজিএফ মৎস্য',
    'ভিজিএফ ঈদ',
    'জি আর',
    'কাবিখা সাধারণ চাল',
    'কাবিখা সাধারণ গম',
    'কাবিখা বিশেষ চাল',
    'কাবিখা বিশেষ গম',
    'ভিডাব্লিউভি',
    'কার্নেল',
  ];
  const hit = valid.find((v) => v === s || v.replace(/\s+/g, '') === compact);
  if (hit) return hit;

  const classify = (txt: string): AllocationCategory | null => {
    const n = txt.normalize('NFC').trim();
    if (!n) return null;
    const low = n.toLowerCase();
    const cmp = low.replace(/\s+/g, '');

    if (
      n === 'কার্নেল' ||
      cmp === 'kernel' ||
      ((n.includes('কার্নেল') || low.includes('kernel')) && !n.includes('খাদ্য') && !n.includes('ভিডাব্লিউ'))
    ) {
      return 'কার্নেল';
    }
    if ((n.includes('খাদ্য') && n.includes('বান্ধব')) || low.includes('food friendly') || cmp.includes('khadya')) {
      return 'খাদ্য বান্ধব';
    }
    if (n.includes('টিসিবি') || low.includes('tcb')) return 'ওএমএস টিসিবি';
    if (n.includes('বিশেষ') && (n.includes('ওএমএস') || low.includes('oms'))) return 'ওএমএস বিশেষ';
    if (n.includes('ওএমএস') || low.includes('oms')) return 'ওএমএস সাধারণ';
    if ((n.includes('ইপি') || n.includes('ফায়ার') || low.includes('fire') || cmp === 'ep' || low.includes('ep ') || low.includes('ep-')) && (n.includes('গম') || low.includes('wheat'))) {
      return 'ইপি গম';
    }
    if (n.includes('ইপি') || n.includes('ফায়ার') || low.includes('fire') || cmp === 'ep' || low.includes('ep ') || low.includes('ep-')) {
      return 'ইপি চাল';
    }
    if (n.includes('মৎস্য') || low.includes('fish')) return 'ভিজিএফ মৎস্য';
    if (n.includes('ঈদ') || low.includes('eid')) return 'ভিজিএফ ঈদ';
    if (cmp === 'জিআর' || (n.includes('জি') && n.includes('আর')) || cmp === 'gr' || /\bgr\b/i.test(n)) {
      return 'জি আর';
    }
    const isKabikha =
      n.includes('কাবিখা') ||
      n.includes('কাবিকা') ||
      low.includes('kabikha') ||
      low.includes('kabika');
    if (isKabikha && n.includes('বিশেষ') && (n.includes('গম') || low.includes('wheat'))) {
      return 'কাবিখা বিশেষ গম';
    }
    if (isKabikha && n.includes('বিশেষ')) return 'কাবিখা বিশেষ চাল';
    if (isKabikha && (n.includes('গম') || low.includes('wheat'))) return 'কাবিখা সাধারণ গম';
    if (isKabikha) return 'কাবিখা সাধারণ চাল';
    const noDots = low.replace(/[.\-_\s]+/g, '');
    if (
      n.includes('ভিডাব্লিউ') ||
      n.includes('ভিডব্লিউ') ||
      n.includes('ভিজিডি') ||
      n.includes('ভিজিডব্লিউ') ||
      n.includes('জিডব্লিউ') ||
      n.includes('জি ডব্লিউ') ||
      noDots.includes('vwb') ||
      noDots.includes('vgd') ||
      noDots.includes('vwd') ||
      noDots.includes('gwb')
    ) {
      return 'ভিডাব্লিউভি';
    }
    return null;
  };

  return classify(s) || (hintText ? classify(hintText) : null) || 'খাদ্য বান্ধব';
}

const CATEGORY_FIELD_KEYS = [
  'category',
  'khath',
  'khat',
  'খাত',
  'খাতেরনাম',
  'কর্মসূচি',
  'কর্মসূচিরনাম',
  'program',
  'scheme',
  'sector',
  'head',
  'type',
];

function makeUniqueId(rawId: string, prefix: string, index: number, seenIds: Set<string>): string {
  const base = rawId.trim() || `${prefix}-${index}`;
  if (!seenIds.has(base)) {
    seenIds.add(base);
    return base;
  }
  let suffix = 1;
  while (seenIds.has(`${base}-${suffix}`)) suffix++;
  const unique = `${base}-${suffix}`;
  seenIds.add(unique);
  return unique;
}

const HEADER_HINT_TOKENS = [
  'id', 'category', 'khath', 'khat', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'program', 'scheme', 'sector', 'head',
  'memo', 'স্মারক', 'date', 'তারিখ',
  'qty', 'quantity', 'allocationqty', 'পরিমাণ', 'dealer', 'ডিলার', 'union', 'ইউনিয়ন',
  'dono', 'ডিও', 'challan', 'চালান', 'bookno', 'বইনং', 'amount', 'টাকা',
  'recipient', 'প্রাপক', 'project', 'প্রকল্প', 'bank', 'ব্যাংক', 'chairman', 'চেয়ারম্যান',
];

function findHeaderRowIndex(rows: unknown[][]): number {
  const limit = Math.min(rows.length, 8);
  let bestIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < limit; i++) {
    const r = rows[i] || [];
    const nonEmpty = r.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmpty.length < 2) continue;
    let score = nonEmpty.length;
    for (const cell of nonEmpty) {
      const nk = normKey(cell);
      if (!nk) continue;
      if (HEADER_HINT_TOKENS.some((tok) => nk === tok || nk.includes(tok))) {
        score += 5;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function mapRowsByHeader(rows: unknown[][]): Array<Record<string, unknown>> {
  if (!rows || rows.length < 2) return [];
  const headerIdx = findHeaderRowIndex(rows);
  if (headerIdx >= rows.length - 1) return [];
  const rawHeaders = (rows[headerIdx] || []).map((h) => String(h ?? '').trim());
  const normHeaders = rawHeaders.map((h) => normKey(h));
  const out: Array<Record<string, unknown>> = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i] || [];
    const hasAny = r.some((c) => String(c ?? '').trim() !== '');
    if (!hasAny) continue;
    const obj: Record<string, unknown> = {};
    normHeaders.forEach((nh, idx) => {
      const val = r[idx];
      const strVal = val === null || val === undefined ? '' : String(val).trim();
      if (nh) {
        const listKey = `__list_${nh}`;
        if (!Array.isArray(obj[listKey])) obj[listKey] = [];
        if (strVal !== '') (obj[listKey] as string[]).push(strVal);
        if (obj[nh] === undefined || obj[nh] === null || String(obj[nh]).trim() === '') {
          obj[nh] = val;
        }
      }
      const rh = rawHeaders[idx];
      if (rh) {
        if (obj[rh] === undefined || obj[rh] === null || String(obj[rh]).trim() === '') {
          obj[rh] = val;
        }
      }
    });
    out.push(obj);
  }
  return out;
}

function pickField(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const nk = normKey(k);
    if (obj[nk] !== undefined && obj[nk] !== null && String(obj[nk]).trim() !== '') {
      return String(obj[nk]).trim();
    }
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      return String(obj[k]).trim();
    }
  }
  return '';
}

function pickNum(obj: Record<string, unknown>, keys: string[]): number {
  const s = pickField(obj, keys);
  return s ? parseNum(s) : 0;
}

const LEGACY_COMBINED_PROJECTS_TAB = {
  name: 'Project',
  aliases: ['project', 'projects', 'প্রকল্প', 'প্রকল্প_তালিকা'],
} as const;

type AllocationRawTabKey = keyof typeof ALLOC_SHEET_TABS | 'legacyProjects';

function isExactOnlyTabKey(key: AllocationRawTabKey): boolean {
  return (
    key === 'grProjects' ||
    key === 'kabikhaProjects' ||
    key === 'legacyProjects' ||
    key.startsWith('accounts')
  );
}

function isSummaryOrReportTabNorm(norm: string): boolean {
  return (
    norm.includes('dashboard') ||
    norm.includes('summary') ||
    norm.includes('সারসংক্ষেপ') ||
    norm.includes('ড্যাশবোর্ড') ||
    norm.includes('report') ||
    norm.includes('রিপোর্ট') ||
    norm.includes('instructions') ||
    norm.includes('নির্দেশনা')
  );
}

function isIncompatiblePartialTab(tabKey: string | undefined, normTitle: string): boolean {
  if (!tabKey) return false;
  if (isSummaryOrReportTabNorm(normTitle)) return true;
  if (tabKey === 'dealerSub') {
    return (
      normTitle.includes('fooddealer') ||
      normTitle.includes('omsdealer') ||
      normTitle.includes('খাদ্যবান্ধবডিলার') ||
      normTitle.includes('ওএমএসডিলার') ||
      normTitle.includes('uno') ||
      normTitle.includes('upazila') ||
      normTitle.includes('relief') ||
      normTitle.includes('ইউএনও') ||
      normTitle.includes('উপজেলা') ||
      normTitle.includes('ত্রাণ') ||
      normTitle.includes('ministry') ||
      normTitle.includes('dc') ||
      normTitle.includes('মন্ত্রণাল') ||
      normTitle.includes('ডিসি') ||
      normTitle.includes('dobook') ||
      normTitle.includes('doissue') ||
      normTitle.includes('challan') ||
      normTitle.includes('চালান') ||
      normTitle.includes('project') ||
      normTitle.includes('প্রকল্প')
    );
  }
  if (tabKey === 'foodDealers') return normTitle.includes('oms') || normTitle.includes('sub') || normTitle.includes('allocation');
  if (tabKey === 'omsDealers') return normTitle.includes('food') || normTitle.includes('খাদ্য') || normTitle.includes('sub') || normTitle.includes('allocation');
  if (tabKey === 'unoSub') {
    return (
      normTitle.includes('dealer') ||
      normTitle.includes('ucf') ||
      normTitle.includes('ডিলার') ||
      normTitle.includes('ইউসিএফ') ||
      normTitle.includes('dobook') ||
      normTitle.includes('doissue') ||
      normTitle.includes('ministry') ||
      normTitle.includes('dc') ||
      normTitle.includes('মন্ত্রণাল') ||
      normTitle.includes('ডিসি') ||
      normTitle.includes('challan') ||
      normTitle.includes('চালান') ||
      normTitle.includes('project') ||
      normTitle.includes('প্রকল্প')
    );
  }
  if (tabKey === 'doBooks') return normTitle.includes('issue') || normTitle.includes('ইস্যু') || normTitle.includes('ministry') || normTitle.includes('dc') || normTitle.includes('uno') || normTitle.includes('dealer') || normTitle.includes('challan');
  if (tabKey === 'doIssue') return normTitle.includes('book') || normTitle.includes('বই') || normTitle.includes('ministry') || normTitle.includes('dc') || normTitle.includes('uno') || normTitle.includes('dealer') || normTitle.includes('challan');
  if (tabKey === 'challans') return normTitle.includes('ministry') || normTitle.includes('dc') || normTitle.includes('uno') || normTitle.includes('dealer') || normTitle.includes('dobook') || normTitle.includes('doissue') || normTitle.includes('project');
  if (tabKey === 'ministry') {
    return (
      normTitle.includes('dc') ||
      normTitle.includes('uno') ||
      normTitle.includes('dealer') ||
      normTitle.includes('challan') ||
      normTitle.includes('dobook') ||
      normTitle.includes('doissue') ||
      normTitle.includes('project') ||
      normTitle.includes('প্রকল্প') ||
      normTitle.includes('ডিসি') ||
      normTitle.includes('ইউএনও') ||
      normTitle.includes('উপবরাদ্দ')
    );
  }
  if (tabKey === 'dc') {
    return (
      normTitle.includes('ministry') ||
      normTitle.includes('uno') ||
      normTitle.includes('dealer') ||
      normTitle.includes('challan') ||
      normTitle.includes('dobook') ||
      normTitle.includes('doissue') ||
      normTitle.includes('project') ||
      normTitle.includes('প্রকল্প') ||
      normTitle.includes('মন্ত্রণাল') ||
      normTitle.includes('ইউএনও') ||
      normTitle.includes('উপবরাদ্দ')
    );
  }
  if (tabKey === 'chairmen' || tabKey === 'fireServices' || tabKey === 'millers' || tabKey === 'rates' || tabKey === 'settings') {
    return (
      normTitle.includes('allocation') ||
      normTitle.includes('uno') ||
      normTitle.includes('dealer') ||
      normTitle.includes('dobook') ||
      normTitle.includes('doissue') ||
      normTitle.includes('challan') ||
      normTitle.includes('lsd') ||
      normTitle.includes('khamar') ||
      normTitle.includes('emptybag') ||
      normTitle.includes('account')
    );
  }
  if (tabKey === 'lsdKhamars') {
    return normTitle.includes('delivery') || normTitle.includes('বিতরণ') || normTitle.includes('emptybag') || normTitle.includes('খালিবস্তা') || normTitle.includes('setting');
  }
  if (tabKey === 'lsdDeliveries') {
    return normTitle.includes('khamar') || normTitle.includes('emptybag') || normTitle.includes('খালিবস্তা') || normTitle.includes('setting');
  }
  if (tabKey === 'lsdEmptyBags') {
    return normTitle.includes('khamar') || normTitle.includes('delivery') || normTitle.includes('বিতরণ') || normTitle.includes('setting');
  }
  if (tabKey === 'accountTransactions') {
    return normTitle.includes('budget') || normTitle.includes('বাজেট') || normTitle.includes('challan') || normTitle.includes('চালান') || normTitle.includes('lsd');
  }
  if (tabKey === 'accountBudgets') {
    return normTitle.includes('ledger') || normTitle.includes('transaction') || normTitle.includes('হিসাব') || normTitle.includes('challan') || normTitle.includes('চালান') || normTitle.includes('lsd');
  }
  return false;
}

function findMatchingSheetTitle(
  titles: string[],
  primary: string,
  aliases: readonly string[],
  allowPartial = true,
  tabKey?: string
): string | undefined {
  const normTitles = titles.map((t) => ({ raw: t, norm: normKey(t) }));
  const targets = [primary, ...aliases].map(normKey);
  for (const target of targets) {
    const exact = normTitles.find((t) => t.norm === target);
    if (exact) return exact.raw;
  }
  if (!allowPartial) return undefined;
  for (const target of targets) {
    if (target.length < 3) continue;
    const part = normTitles.find(
      (t) =>
        !isIncompatiblePartialTab(tabKey, t.norm) &&
        (t.norm.includes(target) || target.includes(t.norm))
    );
    if (part) return part.raw;
  }
  return undefined;
}

function findAllMatchingSheetTitlesForWrite(
  titles: string[],
  primary: string,
  aliases: readonly string[],
  allowPartial = true,
  tabKey?: string
): string[] {
  const normTitles = titles.map((t) => ({ raw: t, norm: normKey(t) }));
  const targets: string[] = [];
  for (const rawT of [primary, ...aliases]) {
    const nt = normKey(rawT);
    if (nt && !targets.includes(nt)) targets.push(nt);
  }
  const exactMatches: string[] = [];
  for (const target of targets) {
    for (const nt of normTitles) {
      if (nt.norm === target && !exactMatches.includes(nt.raw)) {
        exactMatches.push(nt.raw);
      }
    }
  }
  if (exactMatches.length > 0) return exactMatches;
  if (!allowPartial) return [];
  const partialMatches: string[] = [];
  for (const nt of normTitles) {
    if (isIncompatiblePartialTab(tabKey, nt.norm)) continue;
    const hit = targets.some((target) => target.length >= 3 && (nt.norm.includes(target) || target.includes(nt.norm)));
    if (hit && !partialMatches.includes(nt.raw)) {
      partialMatches.push(nt.raw);
    }
  }
  return partialMatches;
}

function isRedundantPluralDuplicate(primaryTitle: string, candidateTitle: string): boolean {
  const p = normKey(primaryTitle);
  const c = normKey(candidateTitle);
  if (!p || !c || p === c) return false;
  if (p === 'chairman' && c === 'chairmen') return true;
  if (!p.endsWith('s') && c === `${p}s`) return true;
  return false;
}

function resolveSheetWritePlan(
  titles: string[],
  primary: string,
  aliases: readonly string[],
  allowPartial = true,
  tabKey?: string
): { writeTitles: string[]; duplicatePluralTitles: string[] } {
  const matched = findAllMatchingSheetTitlesForWrite(titles, primary, aliases, allowPartial, tabKey);
  if (matched.length <= 1) {
    return { writeTitles: matched, duplicatePluralTitles: [] };
  }
  const canonicalPrimary = matched[0];
  const writeTitles: string[] = [canonicalPrimary];
  const duplicatePluralTitles: string[] = [];
  for (let i = 1; i < matched.length; i++) {
    const cand = matched[i];
    if (isRedundantPluralDuplicate(canonicalPrimary, cand)) {
      duplicatePluralTitles.push(cand);
    } else {
      writeTitles.push(cand);
    }
  }
  return { writeTitles, duplicatePluralTitles };
}

async function googleFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.headers || {}),
      },
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : '';
    if (!raw || /failed to fetch/i.test(raw)) {
      throw new Error(
        'Google Sheets-এর সাথে নেটওয়ার্ক সংযোগ ব্যর্থ হয়েছে (Failed to fetch) — ইন্টারনেট যাচাই করে পেজটি Reload দিন অথবা সেটিংসের ৪ নম্বর ঘরে Apps Script URL দিয়ে চেষ্টা করুন।'
      );
    }
    throw err;
  }
  if (res.status === 401) throw new GoogleAuthExpiredError();
  const txt = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = txt ? (JSON.parse(txt) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Google Sheets HTTP ${res.status}`);
  }
  if (!res.ok) {
    const e = json.error as { message?: string } | undefined;
    throw new Error(e?.message || `Google API ত্রুটি (HTTP ${res.status})`);
  }
  return json as T;
}

async function fetchPublicCsvSheet(
  spreadsheetId: string,
  gid?: string,
  sheetName?: string
): Promise<unknown[][]> {
  return fetchPublicCsvWithFallback(spreadsheetId, gid, sheetName);
}

export function buildAllocationDbFromRawTables(
  tables: Partial<Record<AllocationRawTabKey, unknown[][]>>,
  matchedTabs: Set<AllocationRawTabKey>,
  currentDb?: AllocationDatabase,
  localePreferMdy = false
): AllocationDatabase {
  const tablePreferMdy = Object.values(tables).some((t) => (t ? detectPreferMdy(t, localePreferMdy) : false));
  const workbookPreferMdy = localePreferMdy || tablePreferMdy;

  const profileOf = (key: AllocationRawTabKey): TableDateProfile => {
    const t = tables[key] || [];
    return detectTableDateProfile(t, workbookPreferMdy);
  };

  const ministryRows = mapRowsByHeader(tables.ministry || []);
  const dcRows = mapRowsByHeader(tables.dc || []);
  const dealerSubRows = mapRowsByHeader(tables.dealerSub || []);
  const grProjectRows = mapRowsByHeader(tables.grProjects || []);
  const kabikhaProjectRows = mapRowsByHeader(tables.kabikhaProjects || []);
  const legacyProjectRows = mapRowsByHeader(tables.legacyProjects || []);
  const unoSubRows = mapRowsByHeader(tables.unoSub || []);
  const doBookRows = mapRowsByHeader(tables.doBooks || []);
  const doIssueRows = mapRowsByHeader(tables.doIssue || []);
  const foodDealerRows = mapRowsByHeader(tables.foodDealers || []);
  const omsDealerRows = mapRowsByHeader(tables.omsDealers || []);
  const chairmanRows = mapRowsByHeader(tables.chairmen || []);
  const fireRows = mapRowsByHeader(tables.fireServices || []);
  const millerRows = mapRowsByHeader(tables.millers || []);
  const rateRows = mapRowsByHeader(tables.rates || []);
  const lsdKhamarRows = mapRowsByHeader(tables.lsdKhamars || []);
  const lsdDeliveryRows = mapRowsByHeader(tables.lsdDeliveries || []);
  const lsdEmptyBagRows = mapRowsByHeader(tables.lsdEmptyBags || []);
  const accountTxRows = mapRowsByHeader(tables.accountTransactions || []);
  const accountBudgetRows = mapRowsByHeader(tables.accountBudgets || []);

  const settingsMap: Record<string, string> = {};
  for (let i = 1; i < (tables.settings?.length || 0); i++) {
    const r = tables.settings?.[i] || [];
    const k = String(r[0] ?? '').trim();
    if (k) settingsMap[k] = String(r[1] ?? '');
  }

  const seenIds = new Set<string>();

  const minProfile = profileOf('ministry');
  const minMemoDateKeys = ['memodate', 'date', 'orderdate', 'entrydate', 'তারিখ', 'স্মারকতারিখ', 'স্মারকেরতারিখ', 'createdat'];
  const minMemoDatePref = resolveColDatePref(minProfile, minMemoDateKeys);
  const ministryAllocations: MinistryAllocation[] = ministryRows
    .map((o, i) => {
      const memoNo = pickField(o, ['memono', 'memo', 'ministrymemo', 'স্মারক', 'স্মারকনং']);
      const comment = pickField(o, ['comment', 'note', 'remarks', 'মন্তব্য']);
      const category = normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS), `${memoNo} ${comment}`);
      const catDefaultGrain = CATEGORY_BY_NAME[category]?.defaultGrain || 'চাল';
      const fixedGrain: GrainType | null =
        category === 'কার্নেল'
          ? 'কার্নেল'
          : category === 'ইপি গম' || category === 'কাবিখা সাধারণ গম' || category === 'কাবিখা বিশেষ গম'
            ? 'গম'
            : null;
      return {
        id: makeUniqueId(pickField(o, ['id']), 'min-s', i, seenIds),
        category,
        memoNo,
        memoDate: parseDateStr(pickField(o, ['memodate', 'date', 'তারিখ', 'স্মারকতারিখ', 'createdat']), minMemoDatePref),
        allocationQty: pickNum(o, ['allocationqty', 'qty', 'quantity', 'পরিমাণ', 'বরাদ্দ']),
        grain: fixedGrain || normalizeGrainType(pickField(o, ['grain', 'শস্য', 'পণ্য']), catDefaultGrain),
        phase: pickNum(o, ['phase', 'পর্যায়']) || undefined,
        comment,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.memoNo || x.allocationQty > 0);

  const dcProfile = profileOf('dc');
  const dcDatePref = resolveColDatePref(dcProfile, ['dcdate', 'dcmemodate', 'memodate', 'date', 'orderdate', 'তারিখ', 'স্মারকতারিখ', 'ডিসিতারিক', 'ডিসিতারিখ', 'createdat']);
  const dcAllocations: DCAllocation[] = dcRows
    .map((o, i) => {
      const ministryMemo = pickField(o, ['ministrymemo', 'sourcememo', 'মন্ত্রণালয়স্মারক']);
      const dcMemo = pickField(o, ['dcmemo', 'ডিসিস্মারক', 'স্মারক']);
      return {
        id: makeUniqueId(pickField(o, ['id']), 'dc-s', i, seenIds),
        category: normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS), `${ministryMemo} ${dcMemo}`),
        ministryMemo,
        dcMemo,
        dcMemoDate: parseDateStr(pickField(o, ['dcdate', 'dcmemodate', 'date', 'তারিখ', 'createdat']), dcDatePref),
        allocationQty: pickNum(o, ['allocationqty', 'qty', 'quantity', 'পরিমাণ', 'বরাদ্দ']),
        comment: pickField(o, ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.dcMemo || x.allocationQty > 0);

  const subProfile = profileOf('dealerSub');
  const subDatePref = resolveColDatePref(subProfile, ['date', 'unodate', 'ucfdate', 'subdate', 'memodate', 'তারিখ', 'উপবরাদ্দতারিখ', 'createdat']);
  const dealerSuballocations: DealerSuballocation[] = dealerSubRows
    .map((o, i) => {
      const dealerName = pickField(o, ['dealername', 'recipientname', 'dealer', 'ডিলার', 'ডিলারেরনাম', 'প্রাপক']);
      const sourceMemo = pickField(o, ['sourcememo', 'ministrymemo', 'dcmemo', 'স্মারক', 'উৎসস্মারক']);
      const grainHint = pickField(o, ['grain', 'product', 'item', 'শস্য', 'পণ্য']);
      return {
        id: makeUniqueId(pickField(o, ['id']), 'ds-s', i, seenIds),
        category: normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS), `${dealerName} ${sourceMemo} ${grainHint}`),
        sourceMemo,
        unoMemo: pickField(o, ['unomemo', 'ucfmemo', 'sourcememo', 'dcmemo', 'ইউসিএফস্মারক', 'উপবরাদ্দস্মারক']),
        unoDate: parseDateStr(pickField(o, ['unodate', 'date', 'তারিখ', 'createdat']), subDatePref),
        dealerName,
        unionName: pickField(o, ['unionname', 'municipality', 'area', 'union', 'ইউনিয়ন']),
        salesCenter: pickField(o, ['salescenter', 'center', 'বিক্রয়কেন্দ্র']),
        cardCount: pickNum(o, ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা']),
        unusedCards: pickNum(o, ['unusedcards', 'অবিক্রিতকার্ড']),
        openingStock: pickNum(o, ['openingstock', 'openingstockmt', 'প্রারম্ভিকমজুদ']) || undefined,
        allocationQty: pickNum(o, ['allocationqty', 'qty', 'quantity', 'পরিমাণ', 'উপবরাদ্দ']),
        totalAmount: pickNum(o, ['totalamount', 'amount', 'টাকা', 'মোটটাকা']),
        taxAmount: pickNum(o, ['taxamount', 'tax', 'আয়কর']),
        comment: pickField(o, ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.dealerName || x.allocationQty > 0);

  const parseProjectGroup = (
    rows: Array<Record<string, unknown>>,
    tabKind: 'gr' | 'kabikha' | 'any'
  ): ProjectEntry[] =>
    rows
      .map((o, i) => {
        const projectName = pickField(o, ['projectname', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম', 'নাম']);
        const rawCat = pickField(o, CATEGORY_FIELD_KEYS);
        const grainCell = pickField(o, ['grain', 'শস্য', 'পণ্য']);
        let resolvedCategory: AllocationCategory;
        if (tabKind === 'gr') {
          resolvedCategory = rawCat
            ? normalizeCategoryName(rawCat, `${projectName} জি আর`)
            : 'জি আর';
        } else if (tabKind === 'kabikha') {
          const catSource =
            rawCat && !rawCat.includes('কাবিখা') && !rawCat.toLowerCase().includes('kabikha') && !rawCat.includes('জি')
              ? `কাবিখা ${rawCat}`
              : rawCat;
          resolvedCategory = catSource
            ? normalizeCategoryName(catSource, `${projectName} ${grainCell} কাবিখা`)
            : grainCell.includes('গম')
              ? 'কাবিখা সাধারণ গম'
              : 'কাবিখা সাধারণ চাল';
        } else {
          resolvedCategory = normalizeCategoryName(rawCat, `${projectName} ${grainCell}`);
        }
        return {
          id: makeUniqueId(pickField(o, ['id']), tabKind === 'gr' ? 'prj-gr' : tabKind === 'kabikha' ? 'prj-kb' : 'prj-s', i, seenIds),
          category: resolvedCategory,
          dcMemo: pickField(o, ['dcmemo', 'ডিসিস্মারক']),
          projectNo: pickField(o, ['projectno', 'প্রকল্পনং', 'প্রনং', 'প্রকল্পনম্বর']),
          projectName,
          presidentName: pickField(o, [
            'presidentname',
            'president',
            'secretaryname',
            'secretary',
            'সভাপতি',
            'সম্পাদক',
            'প্রকল্পসভাপতি',
            'সভাপতিসম্পাদক',
          ]),
          unionName: pickField(o, ['unionname', 'ইউনিয়ন']),
          allocationQty: pickNum(o, ['allocationqty', 'qty', 'quantity', 'বরাদ্দ']),
          comment: pickField(o, ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ']) || undefined,
          createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
        };
      })
      .filter((x) => x.projectNo || x.projectName);

  const hasSplitProjectTabs =
    matchedTabs.has('grProjects') || matchedTabs.has('kabikhaProjects');
  const rawMergedProjects: ProjectEntry[] = [
    ...parseProjectGroup(grProjectRows, 'gr'),
    ...parseProjectGroup(kabikhaProjectRows, 'kabikha'),
    ...(hasSplitProjectTabs ? [] : parseProjectGroup(legacyProjectRows, 'any')),
  ];
  const seenProjectKeys = new Set<string>();
  const projects: ProjectEntry[] = [];
  for (const p of rawMergedProjects) {
    const key = `${normKey(p.category)}::${normKey(p.dcMemo)}::${normKey(p.projectNo)}::${normKey(p.projectName)}`;
    if (seenProjectKeys.has(key)) continue;
    seenProjectKeys.add(key);
    projects.push(p);
  }

  const unoProfile = profileOf('unoSub');
  const unoDatePref = resolveColDatePref(unoProfile, ['unodate', 'date', 'subdate', 'memodate', 'তারিখ', 'উপবরাদ্দতারিখ', 'createdat']);
  const unoSuballocations: UNOSuballocation[] = unoSubRows
    .map((o, i) => {
      const recipientName = pickField(o, [
        'recipientname',
        'chairmanname',
        'presidentname',
        'president',
        'secretaryname',
        'secretary',
        'প্রাপক',
        'সভাপতি',
        'সম্পাদক',
        'প্রকল্পসভাপতি',
        'সভাপতিসম্পাদক',
      ]);
      const projectName = pickField(o, ['projectname', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম']);
      return {
        id: makeUniqueId(pickField(o, ['id']), 'uno-s', i, seenIds),
        category: normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS), `${recipientName} ${projectName}`),
        ministryMemo: pickField(o, [
          'ministrymemo',
          'sourcememo',
          'মন্ত্রণালয়স্মারক',
          'উৎসস্মারক',
          'বরাদ্দস্মারক',
        ]),
        dcMemo: pickField(o, ['dcmemo', 'ডিসিস্মারক']),
        unoMemo: pickField(o, ['unomemo', 'ইউএনওস্মারক', 'স্মারক']),
        unoDate: parseDateStr(pickField(o, ['unodate', 'date', 'তারিখ', 'createdat']), unoDatePref),
        unionName: pickField(o, ['unionname', 'ইউনিয়ন']),
        recipientName,
        projectNo: pickField(o, ['projectno', 'প্রকল্পনং', 'প্রনং', 'প্রকল্পনম্বর']),
        projectName,
        allocationQty: pickNum(o, ['allocationqty', 'qty', 'quantity', 'পরিমাণ']),
        comment: pickField(o, ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.recipientName || x.allocationQty > 0);

  const doBooks: DOBook[] = doBookRows
    .map((o, i) => {
      const startPage = Math.round(pickNum(o, ['startpage', 'start', 'শুরুপাতা']));
      const endPage = Math.round(pickNum(o, ['endpage', 'end', 'শেষপাতা']));
      return {
        id: makeUniqueId(pickField(o, ['id']), 'book-s', i, seenIds),
        bookNo: Math.round(pickNum(o, ['bookno', 'book', 'বইনং'])),
        startPage,
        endPage,
        totalCount: Math.round(pickNum(o, ['totalcount', 'total', 'মোটডিও'])) || Math.max(0, endPage - startPage + 1),
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.bookNo > 0 && x.endPage >= x.startPage);

  const doProfile = profileOf('doIssue');
  const doIssueDatePref = resolveColDatePref(doProfile, ['issuedate', 'dodate', 'date', 'createdat', 'তারিখ', 'ইস্যুতারিখ']);
  const doChallanDatePref = resolveColDatePref(doProfile, ['challandate', 'mainchallandate', 'চালানেরতারিখ']);
  const doTaxDatePref = resolveColDatePref(doProfile, ['taxchallandate', 'incometaxdate', 'আয়করতারিখ']);
  const doIssues: DOIssue[] = doIssueRows
    .map((o, i) => {
      const recipientName = pickField(o, ['recipientname', 'dealername', 'dealer', 'প্রাপক', 'ডিলার', 'প্রতিষ্ঠান']);
      const ministryMemo = pickField(o, ['ministrymemo', 'sourcememo', 'মন্ত্রণালয়স্মারক', 'উৎসস্মারক', 'বরাদ্দস্মারক']);
      const grainHint = pickField(o, ['grain', 'product', 'item', 'শস্য', 'পণ্য']);
      const dealerAllocationId = pickField(o, ['dealerallocationid', 'suballocationid', 'allocationid']) || undefined;
      const category = normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS), `${recipientName} ${ministryMemo} ${grainHint}`);
      const parsedGrain = grainHint ? normalizeGrainType(grainHint, CATEGORY_BY_NAME[category]?.defaultGrain || 'চাল') : undefined;
      return {
        id: makeUniqueId(pickField(o, ['id']), 'doi-s', i, seenIds),
        doNo: pickField(o, ['dono', 'donumber', 'do', 'ডিওনং', 'ডিওনম্বর', 'ডিও']),
        issueDate: parseDateStr(pickField(o, ['issuedate', 'date', 'dodate', 'createdat', 'তারিখ', 'ইস্যুতারিখ']), doIssueDatePref),
        lsdName: pickField(o, ['lsdname', 'lsd', 'এলএসডি', 'এলএসডিরনাম', 'গুদাম', 'খাদ্যগুদাম']) || undefined,
        category,
        ...(parsedGrain ? { grain: parsedGrain } : {}),
        unionName: pickField(o, ['unionname', 'union', 'area', 'municipality', 'ইউনিয়ন', 'এলাকা']),
        recipientName,
        salesCenter: pickField(o, ['salescenter', 'center', 'বিক্রয়কেন্দ্র']),
        allocationQty: pickNum(o, ['quantity', 'allocationqty', 'qty', 'doqty', 'পরিমাণ', 'বরাদ্দ']),
        ministryMemo,
        dcMemo: pickField(o, ['dcmemo', 'ডিসিস্মারক']),
        unoMemo: pickField(o, ['unomemo', 'ucfmemo', 'suballocationmemo', 'memono', 'memo', 'ইউসিএফস্মারক', 'ইউএনওস্মারক', 'উপবরাদ্দস্মারক', 'স্মারক']),
        projectNo: pickField(o, ['projectno', 'প্রকল্পনং']),
        projectName: pickField(o, ['projectname', 'projname', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম']) || undefined,
        dealerAllocationId,
        challanNo: pickField(o, ['challanno', 'mainchallanno', 'মূলচালান', 'মূলচালাননং', 'চালাননং']),
        challanDate: parseDateStr(pickField(o, ['challandate', 'mainchallandate', 'চালানেরতারিখ']), doChallanDatePref),
        challanAmount: pickNum(o, ['challanamount', 'mainchallanamount', 'depositedamount', 'amount', 'totalamount', 'মূলচালানেরটাকা', 'জমাকৃতটাকা', 'মোটটাকা', 'টাকা']) || undefined,
        taxChallanNo: pickField(o, ['taxchallanno', 'incometaxchallanno', 'আয়করচালান', 'আয়করচালাননং']),
        taxChallanDate: parseDateStr(pickField(o, ['taxchallandate', 'incometaxdate', 'আয়করতারিখ']), doTaxDatePref),
        taxChallanAmount: pickNum(o, ['taxchallanamount', 'incometaxamount', 'taxamount', 'আয়করটাকা', 'আয়করেরপরিমাণ']) || undefined,
        requiredAmount: pickNum(o, ['requiredamount', 'recordedamount']) || undefined,
        requiredTaxAmount: pickNum(o, ['requiredtaxamount']) || undefined,
        comment: pickField(o, ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((x) => x.doNo);

  const challans = tables.challans ? parseChallanRowsFromTable(tables.challans, workbookPreferMdy) : [];

  const dedupByKey = <T>(items: T[], getKey: (item: T) => string): T[] => {
    const seen = new Set<string>();
    const out: T[] = [];
    for (const item of items) {
      const k = getKey(item);
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(item);
    }
    return out;
  };

  const foodProfile = profileOf('foodDealers');
  const foodPoDatePref = resolveColDatePref(foodProfile, ['podate', 'পেঅর্ডারতারিখ']);
  const foodDealers: FoodDealer[] = dedupByKey(
    foodDealerRows
      .map((o, i) => ({
        id: makeUniqueId(pickField(o, ['id']), 'fd-s', i, seenIds),
        dealerName: pickField(o, ['dealername', 'dealer', 'ডিলারেরনাম', 'ডিলার', 'নাম', 'name']),
        fatherName: pickField(o, ['fathername', 'পিতারনাম']),
        nid: pickField(o, ['nid', 'এনআইডি']),
        mobile: pickField(o, ['mobile', 'phone', 'মোবাইল']),
        unionName: pickField(o, ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন']),
        salesCenter: pickField(o, ['salescenter', 'center', 'বিক্রয়কেন্দ্র', 'কেন্দ্র']),
        cardCount: pickNum(o, ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা']),
        tcbCardCount: pickNum(o, ['tcbcardcount', 'tcbcards', 'টিসিবিকার্ড', 'টিসিপিকার্ড', 'টিসিবিকার্ডসংখ্যা']),
        totalQty: pickNum(o, ['totalqty', 'মোটপরিমাণ', 'পরিমাণ']) || Number((pickNum(o, ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা']) * 0.03).toFixed(3)),
        poNo: pickField(o, ['pono', 'পেঅর্ডারনং']),
        poDate: parseDateStr(pickField(o, ['podate', 'পেঅর্ডারতারিখ']), foodPoDatePref),
        bankName: pickField(o, ['bankname', 'ব্যাংক', 'ব্যাংকেরনাম']),
        amount: pickNum(o, ['amount', 'টাকারপরিমাণ']),
        supervisorName: pickField(o, ['supervisorname', 'তদারকিকর্মকর্তা']),
        supervisorDesignation: pickField(o, ['supervisordesignation', 'পদবী', 'পদবি']),
        supervisorMobile: pickField(o, ['supervisormobile']),
      }))
      .filter((x) => x.dealerName),
    (d) => `${normKey(d.dealerName)}::${normKey(d.unionName)}`
  );

  const omsProfile = profileOf('omsDealers');
  const omsPoDatePref = resolveColDatePref(omsProfile, ['podate', 'পেঅর্ডারতারিখ']);
  const omsDealers: OMSDealer[] = dedupByKey(
    omsDealerRows
      .map((o, i) => ({
        id: makeUniqueId(pickField(o, ['id']), 'od-s', i, seenIds),
        dealerName: pickField(o, ['dealername', 'dealer', 'ডিলারেরনাম', 'ডিলার', 'নাম', 'name']),
        fatherName: pickField(o, ['fathername', 'পিতারনাম']),
        nid: pickField(o, ['nid', 'এনআইডি']),
        mobile: pickField(o, ['mobile', 'phone', 'মোবাইল']),
        areaType: (pickField(o, ['areatype', 'এলাকারধরন']) === 'পৌরসভা' ? 'পৌরসভা' : 'ইউনিয়ন') as 'ইউনিয়ন' | 'পৌরসভা',
        unionName: pickField(o, ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন']),
        municipality: pickField(o, ['municipality', 'পৌরসভা']),
        salesCenter: pickField(o, ['salescenter', 'center', 'বিক্রয়কেন্দ্র', 'কেন্দ্র']),
        cardCount: pickNum(o, ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা', 'মূলকার্ড']) || undefined,
        tcbCardCount: pickNum(o, ['tcbcardcount', 'tcbcards', 'টিসিবিকার্ড', 'টিসিপিকার্ড', 'টিসিবিকার্ডসংখ্যা']),
        poNo: pickField(o, ['pono', 'পেঅর্ডারনং']),
        poDate: parseDateStr(pickField(o, ['podate']), omsPoDatePref),
        bankName: pickField(o, ['bankname', 'ব্যাংক', 'ব্যাংকেরনাম']),
        amount: pickNum(o, ['amount', 'টাকারপরিমাণ']),
        supervisorName: pickField(o, ['supervisorname', 'তদারকিকর্মকর্তা']),
        supervisorDesignation: pickField(o, ['supervisordesignation', 'পদবী', 'পদবি']),
        supervisorMobile: pickField(o, ['supervisormobile']),
      }))
      .filter((x) => x.dealerName),
    (d) => `${normKey(d.dealerName)}::${normKey(d.unionName || d.municipality)}`
  );

  const chairmen: ChairmanEntry[] = dedupByKey(
    chairmanRows
      .map((o, i) => ({
        id: makeUniqueId(pickField(o, ['id']), 'ch-s', i, seenIds),
        unionName: pickField(o, ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন', 'ইউনিয়ন/পৌরসভা', 'এলাকা']),
        chairmanName: pickField(o, ['chairmanname', 'chairman', 'চেয়ারম্যানেরনাম', 'চেয়ারম্যান', 'চেয়ারম্যান/প্রাপক', 'প্রাপক', 'নাম', 'name']),
        mobile: pickField(o, ['mobile', 'phone', 'মোবাইল']),
        supervisorName: pickField(o, ['supervisorname', 'তদারকিকর্মকর্তা']),
        supervisorMobile: pickField(o, ['supervisormobile']),
      }))
      .filter((x) => x.chairmanName),
    (c) => `${normKey(c.unionName)}::${normKey(c.chairmanName)}`
  );

  const fireServices: FireServiceEntry[] = dedupByKey(
    fireRows
      .map((o, i) => ({
        id: makeUniqueId(pickField(o, ['id']), 'fs-s', i, seenIds),
        officeName: pickField(o, ['officename', 'office', 'অফিস']),
        divisionName: pickField(o, ['divisionname', 'division', 'বিভাগীয়কার্যালয়']),
        riceRate: pickNum(o, ['ricerate']),
        wheatRate: pickNum(o, ['wheatrate']),
      }))
      .filter((x) => x.officeName),
    (f) => normKey(f.officeName)
  );

  const normalizeMillerRole = (raw: string): MillerRecipientRole => {
    const k = normKey(raw);
    if (k === 'miller' || k === 'মিলার' || k === 'মিলারেরনাম') return 'miller';
    if (k === 'owner' || k === 'মিলমালিক' || k === 'মালিক') return 'owner';
    if (k === 'representative' || k === 'প্রতিনিধি' || k === 'প্রতিনিধিরনাম') return 'representative';
    return 'mill';
  };

  const millers: MillerEntry[] = dedupByKey(
    millerRows
      .map((o, i) => ({
        id: makeUniqueId(pickField(o, ['id']), 'ml-s', i, seenIds),
        millerName: pickField(o, ['millername', 'miller', 'মিলারেরনাম', 'মিলার', 'নাম']),
        millName: pickField(o, ['millname', 'mill', 'ricemill', 'মিলেরনাম', 'প্রতিষ্ঠান', 'রাইসমিল']),
        ownerName: pickField(o, ['ownername', 'owner', 'মিলমালিক', 'মালিকেরনাম', 'মালিক']),
        representativeName: pickField(o, ['representativename', 'representative', 'rep', 'প্রতিনিধি', 'প্রতিনিধিরনাম']),
        recipientRole: normalizeMillerRole(pickField(o, ['recipientrole', 'role', 'প্রাপকধরন', 'ধরন'])),
        mobile: pickField(o, ['mobile', 'phone', 'মোবাইল']),
        unionName: pickField(o, ['unionname', 'union', 'ইউনিয়ন']),
        address: pickField(o, ['address', 'ঠিকানা', 'স্থান']),
        licenseNo: pickField(o, ['licenseno', 'license', 'লাইসেন্স']),
        note: pickField(o, ['note', 'মন্তব্য']),
      }))
      .filter((m) => m.millerName || m.millName || m.ownerName || m.representativeName),
    (m) => `${normKey(m.millName || m.millerName)}::${normKey(m.ownerName)}`
  );

  const rates: CategoryRate[] = dedupByKey(
    rateRows.map((o, i) => ({
      id: makeUniqueId(pickField(o, ['id']), 'rt-s', i, seenIds),
      category: normalizeCategoryName(pickField(o, CATEGORY_FIELD_KEYS)),
      unitPrice: pickNum(o, ['unitprice', 'price', 'rate', 'এককমূল্য', 'দর']),
      taxRate: pickNum(o, ['taxrate', 'tax', 'আয়কর']),
    })),
    (r) => r.category
  );

  const readChunkedSetting = (key: string): string => {
    const chunkKeys = Object.keys(settingsMap)
      .filter((k) => k.startsWith(`${key}__chunk_`))
      .sort((a, b) => {
        const na = Number(a.slice(key.length + 8)) || 0;
        const nb = Number(b.slice(key.length + 8)) || 0;
        return na - nb;
      });
    if (chunkKeys.length > 0) {
      return chunkKeys.map((ck) => settingsMap[ck] || '').join('');
    }
    const direct = settingsMap[key] || '';
    return direct.startsWith('__CHUNKED__:') ? '' : direct;
  };

  let officer = currentDb?.officer || { ...DEFAULT_OFFICER_PROFILE };
  const rawOfficerSetting = readChunkedSetting('officer');
  if (rawOfficerSetting) {
    try {
      officer = { ...officer, ...(JSON.parse(rawOfficerSetting) as Partial<typeof officer>) };
    } catch {
      // ignore invalid JSON
    }
  }
  if (!Array.isArray(officer.lsdNames) || officer.lsdNames.length === 0) {
    officer = { ...officer, lsdNames: [...DEFAULT_LSD_NAMES] };
  }
  let templates = currentDb?.templates || createDefaultTemplatesMap(officer);
  const rawTemplatesSetting = readChunkedSetting('templates');
  if (rawTemplatesSetting) {
    try {
      templates = { ...templates, ...(JSON.parse(rawTemplatesSetting) as typeof templates) };
    } catch {
      // ignore
    }
  }
  let reportMemos = currentDb?.reportMemos || {};
  const rawReportMemosSetting = readChunkedSetting('reportMemos');
  if (rawReportMemosSetting) {
    try {
      reportMemos = {
        ...reportMemos,
        ...(JSON.parse(rawReportMemosSetting) as Record<string, { no: string; date: string }>),
      };
    } catch {
      // ignore
    }
  }
  let allocOrderForms = currentDb?.allocOrderForms || {};
  const rawAllocOrderForms = readChunkedSetting('allocOrderForms');
  if (rawAllocOrderForms) {
    try {
      allocOrderForms = {
        ...allocOrderForms,
        ...(JSON.parse(rawAllocOrderForms) as AllocationDatabase['allocOrderForms']),
      };
    } catch {
      // ignore
    }
  }

  let lsdReceiptSectors: LsdReceiptSector[] =
    currentDb?.lsdReceiptSectors && currentDb.lsdReceiptSectors.length > 0
      ? currentDb.lsdReceiptSectors
      : [...DEFAULT_LSD_RECEIPT_SECTORS];
  const rawLsdSectors = readChunkedSetting('lsdReceiptSectors');
  if (rawLsdSectors) {
    try {
      const parsed = JSON.parse(rawLsdSectors) as LsdReceiptSector[];
      if (Array.isArray(parsed) && parsed.length > 0) lsdReceiptSectors = parsed;
    } catch {
      // ignore
    }
  }

  const normLsdCommodity = (raw: string): LsdCommodity => {
    if (raw.includes('ধান')) return 'ধান';
    if (raw.includes('গম')) return 'গম';
    return 'চাল';
  };
  const normLsdBagType = (raw: string): LsdBagType =>
    raw.includes('৩০') || raw.includes('30') ? '৩০ কেজি' : '৫০ কেজি';

  const khamarProfile = profileOf('lsdKhamars');
  const khamarReceiptDatePref = resolveColDatePref(khamarProfile, ['receiptdate', 'date', 'তারিখ', 'প্রাপ্তিরতারিখ']);
  const khamarShortfallDatePref = resolveColDatePref(khamarProfile, ['shortfalldate', 'ঘাটতিতারিখ']);
  const parsedLsdKhamarsFromTab: LsdKhamar[] = lsdKhamarRows
    .map((o, i) => {
      const serNum = pickNum(o, ['khamalserial', 'serial']);
      return {
        id: makeUniqueId(pickField(o, ['id']), 'khm-s', i, seenIds),
        commodity: normLsdCommodity(pickField(o, ['commodity', 'পণ্য'])),
        sectorId: pickField(o, ['sectorid']),
        sectorName: pickField(o, ['sectorname', 'খাত', 'প্রাপ্তিখাত']),
        reportGroupLabel: pickField(o, ['reportgrouplabel', 'রিপোর্টগ্রুপ']) || undefined,
        godownNo: pickField(o, ['godownno', 'গুদামনং', 'গোডাউন']),
        khamarNo: pickField(o, ['khamarno', 'খামালনং']),
        khamalCode: pickField(o, ['khamalcode', 'কোড']) || undefined,
        khamalSerial: serNum > 0 ? serNum : undefined,
        khamalCardNo: pickField(o, ['khamalcardno', 'কার্ডনং']) || undefined,
        receiptDate: parseDateStr(pickField(o, ['receiptdate', 'date', 'তারিখ', 'প্রাপ্তিরতারিখ']), khamarReceiptDatePref),
        bagType: normLsdBagType(pickField(o, ['bagtype', 'বস্তারধরন'])),
        initialBags: Math.round(pickNum(o, ['initialbags', 'bags', 'বস্তা'])),
        initialQty: pickNum(o, ['initialqty', 'qty', 'পরিমাণ']),
        shortfallQty: pickNum(o, ['shortfallqty', 'ঘাটতি']),
        shortfallDate: parseDateStr(pickField(o, ['shortfalldate', 'ঘাটতিতারিখ']), khamarShortfallDatePref) || undefined,
        shortfallNote: pickField(o, ['shortfallnote']) || undefined,
        comment: pickField(o, ['comment', 'মন্তব্য']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((k) => k.khamarNo || k.initialQty > 0);

  let lsdKhamars: LsdKhamar[] = currentDb?.lsdKhamars || [];
  if (matchedTabs.has('lsdKhamars')) {
    lsdKhamars = parsedLsdKhamarsFromTab;
  } else {
    const rawLsdKhamars = readChunkedSetting('lsdKhamars');
    if (rawLsdKhamars) {
      try {
        const parsed = JSON.parse(rawLsdKhamars) as LsdKhamar[];
        if (Array.isArray(parsed)) lsdKhamars = parsed;
      } catch {
        // ignore
      }
    }
  }

  const deliveryProfile = profileOf('lsdDeliveries');
  const deliveryDatePref = resolveColDatePref(deliveryProfile, ['deliverydate', 'date', 'তারিখ', 'বিতরণেরতারিখ']);
  const parsedLsdDeliveriesFromTab: LsdDeliveryItem[] = lsdDeliveryRows
    .map((o, i) => {
      const rawType = pickField(o, ['deliverytype', 'ধরন']);
      const deliveryType: LsdDeliveryType =
        rawType === 'v-invoice' || rawType === 'crushing' ? rawType : 'do';
      const rawAllocJson = pickField(o, ['khamarallocationsjson', 'khamarallocations']);
      let khamarAllocations: LsdKhamarAllocation[] = [];
      if (rawAllocJson) {
        try {
          const parsedAlloc = JSON.parse(rawAllocJson);
          if (Array.isArray(parsedAlloc)) khamarAllocations = parsedAlloc;
        } catch {
          // ignore malformed JSON
        }
      }
      const rawCat = pickField(o, ['category', 'খাত']);
      const category: LsdDeliveryItem['category'] =
        rawCat === 'অন্য কেন্দ্রে প্রেরণ' || rawCat === 'ধান ক্রাশিং'
          ? rawCat
          : normalizeCategoryName(rawCat);
      return {
        id: makeUniqueId(pickField(o, ['id']), 'dlv-s', i, seenIds),
        deliveryType,
        deliveryDate: parseDateStr(pickField(o, ['deliverydate', 'date', 'তারিখ', 'বিতরণেরতারিখ']), deliveryDatePref),
        doId: pickField(o, ['doid']),
        doNo: pickField(o, ['dono', 'ডিওনং']),
        vInvoiceNo: pickField(o, ['vinvoiceno', 'ভিনইনভয়েসনং']) || undefined,
        destinationCenter: pickField(o, ['destinationcenter', 'প্রেরণকৃতকেন্দ্র']) || undefined,
        millName: pickField(o, ['millname', 'মিলেরনাম']) || undefined,
        category,
        commodity: normLsdCommodity(pickField(o, ['commodity', 'পণ্য'])),
        recipientName: pickField(o, ['recipientname', 'প্রাপক']),
        totalRequestedQty: pickNum(o, ['totalrequestedqty', 'qty', 'পরিমাণ']),
        khamarAllocations,
        note: pickField(o, ['note', 'মন্তব্য']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((d) => d.doNo || d.vInvoiceNo || d.millName || d.totalRequestedQty > 0);

  let lsdDeliveries: LsdDeliveryItem[] = currentDb?.lsdDeliveries || [];
  if (matchedTabs.has('lsdDeliveries')) {
    lsdDeliveries = parsedLsdDeliveriesFromTab;
  } else {
    const rawLsdDeliveries = readChunkedSetting('lsdDeliveries');
    if (rawLsdDeliveries) {
      try {
        const parsed = JSON.parse(rawLsdDeliveries) as LsdDeliveryItem[];
        if (Array.isArray(parsed)) lsdDeliveries = parsed;
      } catch {
        // ignore
      }
    }
  }

  const emptyBagProfile = profileOf('lsdEmptyBags');
  const emptyBagDatePref = resolveColDatePref(emptyBagProfile, ['entrydate', 'date', 'তারিখ']);
  const parsedLsdEmptyBagsFromTab: LsdEmptyBagEntry[] = lsdEmptyBagRows
    .map((o, i) => {
      const rawDir = pickField(o, ['direction', 'ধরন']);
      const direction: LsdEmptyBagDirection = rawDir === 'বিতরণ' ? 'বিতরণ' : 'প্রাপ্তি';
      return {
        id: makeUniqueId(pickField(o, ['id']), 'ebg-s', i, seenIds),
        godownNo: pickField(o, ['godownno', 'গুদামনং', 'গোডাউন']) || '০১',
        bagType: normLsdBagType(pickField(o, ['bagtype', 'বস্তারধরন'])),
        entryDate: parseDateStr(pickField(o, ['entrydate', 'date', 'তারিখ']), emptyBagDatePref),
        direction,
        bags: Math.round(pickNum(o, ['bags', 'বস্তা'])),
        shortfallBags: Math.round(pickNum(o, ['shortfallbags', 'ঘাটতিবস্তা'])) || undefined,
        sourceOrNote: pickField(o, ['sourceornote', 'note', 'মন্তব্য']) || undefined,
        createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
      };
    })
    .filter((e) => e.bags > 0 || (e.shortfallBags ?? 0) > 0);

  let lsdEmptyBags: LsdEmptyBagEntry[] = currentDb?.lsdEmptyBags || [];
  if (matchedTabs.has('lsdEmptyBags')) {
    lsdEmptyBags = parsedLsdEmptyBagsFromTab;
  } else {
    const rawLsdEmptyBags = readChunkedSetting('lsdEmptyBags');
    if (rawLsdEmptyBags) {
      try {
        const parsed = JSON.parse(rawLsdEmptyBags) as LsdEmptyBagEntry[];
        if (Array.isArray(parsed)) lsdEmptyBags = parsed;
      } catch {
        // ignore
      }
    }
  }

  let lsdSettings: LsdSettings = {
    ...DEFAULT_LSD_SETTINGS,
    ...(currentDb?.lsdSettings || {}),
  };
  const rawLsdSettings = readChunkedSetting('lsdSettings');
  if (rawLsdSettings) {
    try {
      lsdSettings = { ...lsdSettings, ...(JSON.parse(rawLsdSettings) as Partial<LsdSettings>) };
    } catch {
      // ignore
    }
  }

  const accTxProfile = profileOf('accountTransactions');
  const accTxDatePref = resolveColDatePref(accTxProfile, ['date', 'তারিখ']);
  const parsedAccountTxFromTab: AccountTransaction[] = accountTxRows
    .map((o, i) => ({
      id: makeUniqueId(pickField(o, ['id']), 'acctx-s', i, seenIds),
      date: parseDateStr(pickField(o, ['date', 'তারিখ']), accTxDatePref),
      type: (pickField(o, ['type', 'ধরন']) === 'আয়' ? 'আয়' : 'ব্যয়') as 'আয়' | 'ব্যয়',
      head: pickField(o, ['head', 'খাত']),
      economicCode: pickField(o, ['economiccode', 'কোড']) || undefined,
      partyName: pickField(o, ['partyname', 'প্রাপক']) || undefined,
      voucherOrChallanNo: pickField(o, ['voucherorchallanno', 'ভাউচারনং']) || undefined,
      amount: pickNum(o, ['amount', 'টাকা']),
      note: pickField(o, ['note', 'মন্তব্য']) || undefined,
      createdAt: pickField(o, ['createdat']) || new Date().toISOString(),
    }))
    .filter((t) => t.head || t.amount > 0);

  let accountTransactions: AccountTransaction[] = currentDb?.accountTransactions || [];
  if (matchedTabs.has('accountTransactions')) {
    accountTransactions = parsedAccountTxFromTab;
  } else {
    const rawAccountTx = readChunkedSetting('accountTransactions');
    if (rawAccountTx) {
      try {
        const parsed = JSON.parse(rawAccountTx) as AccountTransaction[];
        if (Array.isArray(parsed)) accountTransactions = parsed;
      } catch {
        // ignore
      }
    }
  }

  const parsedAccountBudgetsFromTab: AccountBudgetHead[] = accountBudgetRows
    .map((o, i) => ({
      id: makeUniqueId(pickField(o, ['id']), 'accbdg-s', i, seenIds),
      fiscalYear: pickField(o, ['fiscalyear', 'অর্থবছর']),
      headName: pickField(o, ['headname', 'খাত']),
      economicCode: pickField(o, ['economiccode', 'কোড']),
      allocatedBudget: pickNum(o, ['allocatedbudget', 'budget', 'বাজেট']),
    }))
    .filter((b) => b.headName || b.allocatedBudget > 0);

  let accountBudgets: AccountBudgetHead[] = currentDb?.accountBudgets || [];
  if (matchedTabs.has('accountBudgets')) {
    accountBudgets = parsedAccountBudgetsFromTab;
  } else {
    const rawAccountBudgets = readChunkedSetting('accountBudgets');
    if (rawAccountBudgets) {
      try {
        const parsed = JSON.parse(rawAccountBudgets) as AccountBudgetHead[];
        if (Array.isArray(parsed)) accountBudgets = parsed;
      } catch {
        // ignore
      }
    }
  }

  const accountsTabKeys: AccountsRawTabKey[] = [
    'accountsSettings',
    'accountsSectors',
    'accountsTaxRates',
    'accountsReg1',
    'accountsBills',
    'accountsPayMaster',
    'accountsSalary',
    'accountsKha',
    'accountsMexp',
    'accountsNotes',
  ];
  const matchedAccountsTabs = new Set<AccountsRawTabKey>();
  const accountsRawTables: Partial<Record<AccountsRawTabKey, unknown[][]>> = {};
  for (const ak of accountsTabKeys) {
    if (matchedTabs.has(ak)) {
      matchedAccountsTabs.add(ak);
      accountsRawTables[ak] = tables[ak] || [];
    }
  }
  let accounts = ensureAccountsData(currentDb?.accounts, officer);
  let chunkedAccountsBackup: AllocationDatabase['accounts'] | undefined;
  const rawAccounts = readChunkedSetting('accounts');
  if (rawAccounts) {
    try {
      chunkedAccountsBackup = ensureAccountsData(JSON.parse(rawAccounts), officer);
    } catch {
      // ignore
    }
  }
  if (matchedAccountsTabs.size > 0) {
    accounts = parseAccountsFromRawTables(
      accountsRawTables,
      matchedAccountsTabs,
      accounts,
      officer
    ).bundle;
    if (chunkedAccountsBackup) {
      let nextBills = accounts.bills;
      if (Array.isArray(chunkedAccountsBackup.bills) && chunkedAccountsBackup.bills.length > 0) {
        const backupBillById = new Map(chunkedAccountsBackup.bills.map((b) => [b.id, b]));
        nextBills = accounts.bills.map((b) => {
          const bk = backupBillById.get(b.id);
          if (!bk) return b;
          const lockedCarry = !b.entriesLocked && bk.entriesLocked ? { entriesLocked: true } : {};
          if (!isSalaryBillRecord(b)) {
            return Object.keys(lockedCarry).length > 0 ? { ...b, ...lockedCarry } : b;
          }
          const bEntries = b.salaryEmployeeEntries || [];
          const bkEntries = bk.salaryEmployeeEntries || [];
          const bHasCorruption =
            bEntries.length > 0 &&
            (() => {
              const c = detectSalaryEntriesCorruption({
                bill: b,
                entries: bEntries,
                matchedPmDeds: bEntries.map(() => ({ matched: false, ded: 0 })),
                resolvedBreakdown: resolveBillSalaryBreakdown(b, accounts.sectors),
              });
              return c.dedCorrupted || c.grossCorrupted;
            })();
          const bkHasCorruption =
            bkEntries.length > 0 &&
            (() => {
              const c = detectSalaryEntriesCorruption({
                bill: bk,
                entries: bkEntries,
                matchedPmDeds: bkEntries.map(() => ({ matched: false, ded: 0 })),
                resolvedBreakdown: resolveBillSalaryBreakdown(bk, accounts.sectors),
              });
              return c.dedCorrupted || c.grossCorrupted;
            })();
          const shouldTakeBackupEntries =
            bkEntries.length > 0 &&
            !bkHasCorruption &&
            (bEntries.length === 0 || (bHasCorruption && !b.entriesLocked));
          return {
            ...b,
            ...lockedCarry,
            ...(!b.salaryBreakdown?.length && bk.salaryBreakdown?.length
              ? { salaryBreakdown: bk.salaryBreakdown }
              : {}),
            ...(!b.salaryEmployeeNames?.length && bk.salaryEmployeeNames?.length
              ? { salaryEmployeeNames: bk.salaryEmployeeNames }
              : {}),
            ...(b.stampDeduction === undefined && bk.stampDeduction !== undefined
              ? { stampDeduction: bk.stampDeduction }
              : {}),
            ...(shouldTakeBackupEntries
              ? {
                  salaryEmployeeEntries: bkEntries,
                  salaryEmployeeNames: bk.salaryEmployeeNames || bkEntries.map((e) => e.name),
                  deds: bk.deds?.length ? bk.deds : b.deds,
                }
              : {}),
          };
        });
      }

      let nextPayMaster = accounts.payMaster;
      if (Array.isArray(chunkedAccountsBackup.payMaster) && chunkedAccountsBackup.payMaster.length > 0) {
        const pmNormKey = (p: AccountsDataBundle['payMaster'][number]) =>
          `${bnToEnDigits(p.fy || '').trim()}::${String(p.name || '').trim().toLowerCase()}`;
        if (accounts.payMaster.length === 0) {
          nextPayMaster = chunkedAccountsBackup.payMaster;
        } else {
          const bkById = new Map(chunkedAccountsBackup.payMaster.map((p) => [p.id, p]));
          const bkByName = new Map(chunkedAccountsBackup.payMaster.map((p) => [pmNormKey(p), p]));
          const matchedBkIds = new Set<string>();
          nextPayMaster = accounts.payMaster.map((p) => {
            const bk = bkById.get(p.id) || bkByName.get(pmNormKey(p));
            if (!bk) return p;
            matchedBkIds.add(bk.id);
            const bkUpdated = String(bk.updatedAt || '');
            const pUpdated = String(p.updatedAt || '');
            const bkNewer =
              Boolean(bkUpdated) && (!pUpdated || bkUpdated > pUpdated);
            const chosen = bkNewer ? bk : p;
            const other = bkNewer ? p : bk;
            const chosenDed = accNum(chosen.deduction);
            const otherDed = accNum(other.deduction);
            return {
              ...chosen,
              ...(chosenDed <= 0 && otherDed > 0 ? { deduction: otherDed } : {}),
              ...(!chosen.updatedAt && other.updatedAt ? { updatedAt: other.updatedAt } : {}),
              ...(!chosen.createdAt && other.createdAt ? { createdAt: other.createdAt } : {}),
            };
          });
          const latestTabUpdated = accounts.payMaster.reduce(
            (mx, p) => (p.updatedAt && p.updatedAt > mx ? p.updatedAt : mx),
            ''
          );
          const tabKeys = new Set(accounts.payMaster.map(pmNormKey));
          for (const bk of chunkedAccountsBackup.payMaster) {
            if (matchedBkIds.has(bk.id) || tabKeys.has(pmNormKey(bk))) continue;
            if (bk.updatedAt && (!latestTabUpdated || bk.updatedAt > latestTabUpdated)) {
              nextPayMaster.push(bk);
            }
          }
        }
      }

      accounts = {
        ...accounts,
        bills: nextBills,
        payMaster: nextPayMaster,
      };
    }
  } else if (chunkedAccountsBackup) {
    accounts = chunkedAccountsBackup;
  }

  const isRealAllocationSheet = matchedTabs.size >= 2;
  const resolveTab = <T>(key: keyof typeof ALLOC_SHEET_TABS, parsed: T[], fallback: T[], keepFallbackWhenMissing = false): T[] => {
    if (matchedTabs.has(key)) return parsed;
    if (isRealAllocationSheet && !keepFallbackWhenMissing) return [];
    return parsed.length > 0 ? parsed : fallback;
  };

  const anyProjectTabMatched =
    matchedTabs.has('grProjects') ||
    matchedTabs.has('kabikhaProjects') ||
    matchedTabs.has('legacyProjects');

  let letterTemplates: SavedLetterTemplate[] =
    Array.isArray(currentDb?.letterTemplates) && currentDb.letterTemplates.length > 0
      ? currentDb.letterTemplates
      : createDefaultLetterTemplates(officer);
  const rawLetterTemplates = readChunkedSetting('letterTemplates');
  if (rawLetterTemplates) {
    try {
      const parsed = JSON.parse(rawLetterTemplates) as SavedLetterTemplate[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        letterTemplates = parsed;
      }
    } catch {
      // ignore
    }
  }

  let savedLetters: GeneratedOfficialLetter[] = Array.isArray(currentDb?.savedLetters)
    ? currentDb.savedLetters
    : [];
  const rawSavedLetters = readChunkedSetting('savedLetters');
  if (rawSavedLetters) {
    try {
      const parsed = JSON.parse(rawSavedLetters) as GeneratedOfficialLetter[];
      if (Array.isArray(parsed)) {
        savedLetters = parsed;
      }
    } catch {
      // ignore
    }
  }

  let officialArchives: SavedOfficialArchiveDoc[] = Array.isArray(currentDb?.officialArchives)
    ? currentDb.officialArchives
    : [];
  const rawOfficialArchives = readChunkedSetting('officialArchives');
  if (rawOfficialArchives) {
    try {
      const parsed = JSON.parse(rawOfficialArchives) as SavedOfficialArchiveDoc[];
      if (Array.isArray(parsed)) {
        officialArchives = parsed;
      }
    } catch {
      // ignore
    }
  }

  const built: AllocationDatabase = {
    ministryAllocations: resolveTab('ministry', ministryAllocations, currentDb?.ministryAllocations || []),
    dcAllocations: resolveTab('dc', dcAllocations, currentDb?.dcAllocations || []),
    dealerSuballocations: resolveTab('dealerSub', dealerSuballocations, currentDb?.dealerSuballocations || []),
    projects: anyProjectTabMatched
      ? projects
      : isRealAllocationSheet
        ? []
        : projects.length > 0
          ? projects
          : currentDb?.projects || [],
    unoSuballocations: resolveTab('unoSub', unoSuballocations, currentDb?.unoSuballocations || []),
    doBooks: resolveTab('doBooks', doBooks, currentDb?.doBooks || []),
    doIssues: resolveTab('doIssue', doIssues, currentDb?.doIssues || []),
    challans: resolveTab('challans', challans, currentDb?.challans || [], true),
    foodDealers: resolveTab('foodDealers', foodDealers, currentDb?.foodDealers || [], true),
    omsDealers: resolveTab('omsDealers', omsDealers, currentDb?.omsDealers || [], true),
    chairmen: resolveTab('chairmen', chairmen, currentDb?.chairmen || [], true),
    fireServices: resolveTab('fireServices', fireServices, currentDb?.fireServices || [], true),
    millers: resolveTab('millers', millers, currentDb?.millers || [], true),
    rates: resolveTab('rates', rates, currentDb?.rates || [], true),
    officer,
    templates,
    reportMemos,
    allocOrderForms,
    lsdReceiptSectors,
    lsdKhamars,
    lsdDeliveries,
    lsdEmptyBags,
    lsdSettings,
    accounts,
    accountTransactions,
    accountBudgets,
    letterTemplates,
    savedLetters,
    officialArchives,
  };

  return reconcileChallansAndDOs(built);
}

/**
 * Links external Challan rows (including dealerAllocationId) with DealerSuballocations
 * and enriches DOIssues that lack embedded challan metadata.
 */
export function reconcileChallansAndDOs(db: AllocationDatabase): AllocationDatabase {
  const rateMap = new Map(db.rates.map((r) => [r.category, r]));

  const getEffectiveUnitPrice = (cat: AllocationCategory): number => {
    const r = rateMap.get(cat);
    if (r && r.unitPrice > 0) return r.unitPrice;
    return cat === 'খাদ্য বান্ধব' ? 13000 : 0;
  };

  const getEffectiveTaxRate = (cat: AllocationCategory): number => {
    const r = rateMap.get(cat);
    if (r && r.taxRate > 0) return r.taxRate;
    return cat === 'খাদ্য বান্ধব' ? 200 : 0;
  };

  const monthKey = (iso?: string): string => {
    const s = toIsoDateStr(iso);
    return s ? s.slice(0, 7) : '';
  };

  const minGrainByKey = new Map<string, GrainType>();
  for (const m of db.ministryAllocations) {
    minGrainByKey.set(`${m.category}::${m.memoNo.trim()}`, m.grain);
    const nm = normMemoNo(m.memoNo);
    if (nm) minGrainByKey.set(`${m.category}::${nm}`, m.grain);
  }
  const dcMinMemoByKey = new Map<string, string>();
  for (const dc of db.dcAllocations) {
    dcMinMemoByKey.set(`${dc.category}::${dc.dcMemo.trim()}`, dc.ministryMemo);
    const nm = normMemoNo(dc.dcMemo);
    if (nm) dcMinMemoByKey.set(`${dc.category}::${nm}`, dc.ministryMemo);
  }
  const isKernelMemo = (category: AllocationCategory, sourceMemo?: string): boolean => {
    const raw = (sourceMemo || '').trim();
    if (!raw) return false;
    const catMeta = CATEGORY_BY_NAME[category];
    const resolvedMin = catMeta?.requiresDC
      ? dcMinMemoByKey.get(`${category}::${raw}`) ||
        dcMinMemoByKey.get(`${category}::${normMemoNo(raw)}`) ||
        raw
      : raw;
    const grain =
      minGrainByKey.get(`${category}::${resolvedMin}`) ||
      minGrainByKey.get(`${category}::${normMemoNo(resolvedMin)}`);
    return grain === 'কার্নেল';
  };

  const enrichedSubs: DealerSuballocation[] = db.dealerSuballocations.map((s) => {
    if (isKernelMemo(s.category, s.sourceMemo)) {
      if (s.totalAmount === 0 && s.taxAmount === 0) return s;
      return { ...s, totalAmount: 0, taxAmount: 0 };
    }
    const unitPrice = getEffectiveUnitPrice(s.category);
    const taxRate = getEffectiveTaxRate(s.category);
    const totalAmount = s.totalAmount > 0 ? s.totalAmount : round2(s.allocationQty * unitPrice);
    const taxAmount = s.taxAmount > 0 ? s.taxAmount : round2(s.allocationQty * taxRate);
    if (totalAmount === s.totalAmount && taxAmount === s.taxAmount) return s;
    return { ...s, totalAmount, taxAmount };
  });

  const subById = new Map<string, { category: AllocationCategory; dealerName: string; sourceMemo: string; totalAmount: number; taxAmount: number; allocationQty: number }>();
  for (const s of enrichedSubs) {
    if (s.id) subById.set(s.id.trim(), s);
  }
  const unoById = new Map<string, { category: AllocationCategory; dealerName: string }>();
  for (const u of db.unoSuballocations) {
    if (u.id) unoById.set(u.id.trim(), { category: u.category, dealerName: u.recipientName });
  }

  const uniqueChallans = deduplicateChallanRecords(db.challans);

  // Pair split Main & -TAX challan records sharing the same base sourceRowId / CHL-* ID
  const pairMetaByBaseId = new Map<
    string,
    { dealerName?: string; dealerAllocationId?: string; allocationQty?: number; challanDate?: string }
  >();
  const getChallanBasePairId = (c: ChallanRecord): string => {
    const raw = (c.sourceRowId || (!c.id.startsWith('ch-ext-') && !c.id.startsWith('ch-rec-') && !c.id.startsWith('ch-paste-') ? c.id : '')).trim();
    return raw ? raw.replace(/-(TAX|MAIN)$/i, '').trim() : '';
  };
  for (const c of uniqueChallans) {
    const baseId = getChallanBasePairId(c);
    if (!baseId) continue;
    const cur = pairMetaByBaseId.get(baseId) || {};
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
    pairMetaByBaseId.set(baseId, cur);
  }

  // Resolve consistent same-category & same-dealer suballocation metadata (NEVER clear a saved dealerAllocationId)
  const preNormalizedChallans: ChallanRecord[] = uniqueChallans.map((rawC) => {
    const baseId = getChallanBasePairId(rawC);
    const pairMeta = baseId ? pairMetaByBaseId.get(baseId) : undefined;
    const c: ChallanRecord = pairMeta
      ? {
          ...rawC,
          sourceRowId: baseId,
          dealerName:
            rawC.dealerName && rawC.dealerName !== '—'
              ? rawC.dealerName
              : pairMeta.dealerName || rawC.dealerName,
          dealerAllocationId: rawC.dealerAllocationId || pairMeta.dealerAllocationId,
          allocationQty:
            rawC.allocationQty && rawC.allocationQty > 0
              ? rawC.allocationQty
              : pairMeta.allocationQty,
          challanDate: rawC.challanDate || pairMeta.challanDate || '',
        }
      : rawC;

    const subKey = c.dealerAllocationId ? c.dealerAllocationId.trim() : '';
    const rawSub = subKey ? subById.get(subKey) || unoById.get(subKey) : undefined;
    const validSub =
      rawSub &&
      (!c.category || rawSub.category === c.category) &&
      (!c.dealerName || c.dealerName === '—' || isSamePartyName(c.dealerName, rawSub.dealerName))
        ? rawSub
        : undefined;
    const resolvedCat = c.category || validSub?.category || c.category;
    const resolvedDealer =
      c.dealerName && c.dealerName !== '—'
        ? c.dealerName
        : validSub?.dealerName || c.dealerName || '';
    const resolvedSubId = c.dealerAllocationId ? c.dealerAllocationId.trim() : undefined;
    if (
      resolvedCat !== rawC.category ||
      resolvedDealer !== rawC.dealerName ||
      resolvedSubId !== rawC.dealerAllocationId ||
      c.sourceRowId !== rawC.sourceRowId ||
      c.allocationQty !== rawC.allocationQty ||
      c.challanDate !== rawC.challanDate
    ) {
      return {
        ...c,
        category: resolvedCat,
        dealerName: resolvedDealer,
        dealerAllocationId: resolvedSubId,
      };
    }
    return rawC;
  });

  const isKernelDo = (d: DOIssue): boolean => {
    if (isKernelMemo(d.category, d.ministryMemo)) return true;
    const linkedSub = d.dealerAllocationId ? subById.get(d.dealerAllocationId.trim()) : undefined;
    if (linkedSub && isKernelMemo(linkedSub.category, linkedSub.sourceMemo)) return true;
    return false;
  };

  // Sort DOs chronologically (earliest issueDate, then numeric doNo, then createdAt)
  const sortedDos = [...db.doIssues].sort((a, b) => {
    const da = toIsoDateStr(a.issueDate) || '9999-99-99';
    const dbDate = toIsoDateStr(b.issueDate) || '9999-99-99';
    if (da !== dbDate) return da.localeCompare(dbDate);
    const noCmp = bnToEnDigits(a.doNo || '').localeCompare(bnToEnDigits(b.doNo || ''), undefined, {
      numeric: true,
    });
    if (noCmp !== 0) return noCmp;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });

  const usedChallanIds = new Set<string>();
  const usedChallanNoType = new Set<string>();
  const pinnedInlineNoType = new Set<string>();
  const matchedDoByChallanId = new Map<string, DOIssue>();
  const matchedMainByDoId = new Map<string, ChallanRecord>();
  const matchedMainSourceRowByDoId = new Map<string, string>();
  const matchedTaxByDoId = new Map<string, ChallanRecord>();
  const pinnedMainDoIds = new Set<string>();
  const pinnedTaxDoIds = new Set<string>();
  const doNoExistsSet = new Set(db.doIssues.map((d) => normDoNo(d.doNo)).filter(Boolean));

  const getChallanRowBaseId = (c: ChallanRecord): string =>
    c.sourceRowId || (!c.id.startsWith('ch-ext-') && !c.id.startsWith('ch-rec-') ? c.id : '');

  const isPartyCompatible = (c: ChallanRecord, d: DOIssue): boolean => {
    if (c.category !== d.category) return false;
    if (!d.recipientName) return false;
    if (!c.dealerName || c.dealerName === '—') {
      return Boolean(
        d.dealerAllocationId &&
          c.dealerAllocationId &&
          normMemoNo(c.dealerAllocationId) === normMemoNo(d.dealerAllocationId)
      );
    }
    return isSamePartyName(c.dealerName, d.recipientName);
  };

  const lockMatch = (type: 'মূল চালান' | 'আয়কর চালান', d: DOIssue, c: ChallanRecord) => {
    usedChallanIds.add(c.id);
    const k = normChallanNo(c.challanNo);
    if (k) usedChallanNoType.add(`${k}::${type}`);
    matchedDoByChallanId.set(c.id, d);
    if (type === 'মূল চালান') {
      matchedMainByDoId.set(d.id, c);
      pinnedMainDoIds.add(d.id);
      const srid = getChallanRowBaseId(c);
      if (srid) matchedMainSourceRowByDoId.set(d.id, srid);
    } else {
      matchedTaxByDoId.set(d.id, c);
      pinnedTaxDoIds.add(d.id);
    }
  };

  // Pass 0A: LOCK already-saved explicit DO -> Challan bindings FIRST so editing/deleting
  // any other DO, challan, or allocation NEVER reassigns or steals a saved DO's challan.
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedDos) {
      if (isKernelDo(d)) continue;
      const targetDoChallanNo = type === 'মূল চালান' ? d.challanNo : d.taxChallanNo;
      const targetNoNorm = normChallanNo(targetDoChallanNo);
      if (!targetNoNorm) continue;

      const dIso = toIsoDateStr(d.issueDate);
      const pinned = preNormalizedChallans.find((c) => {
        if (c.challanType !== type) return false;
        if (usedChallanIds.has(c.id)) return false;
        const cNoNorm = normChallanNo(c.challanNo);
        if (!cNoNorm || cNoNorm !== targetNoNorm) return false;
        if (usedChallanNoType.has(`${cNoNorm}::${type}`)) return false;
        if (!isPartyCompatible(c, d)) return false;
        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso && cIso > dIso) return false;
        return true;
      });

      if (pinned) {
        lockMatch(type, d, pinned);
      } else {
        // Inline-only saved challan (or challan temporarily absent from challans list):
        // still preserve the DO's pinned slot so Pass 1 does not overwrite it with another challan.
        const savedDate = type === 'মূল চালান' ? d.challanDate : d.taxChallanDate;
        if (isChallanOnOrBeforeDo(savedDate, d.issueDate, false)) {
          pinnedInlineNoType.add(`${targetNoNorm}::${type}`);
          if (type === 'মূল চালান') pinnedMainDoIds.add(d.id);
          else pinnedTaxDoIds.add(d.id);
        }
      }
    }
  }

  // Pass 0B: Honor explicit c.doNo written on Challan records for DOs that do not yet have a pinned challan
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedDos) {
      if (isKernelDo(d)) continue;
      if (type === 'মূল চালান' && pinnedMainDoIds.has(d.id)) continue;
      if (type === 'আয়কর চালান' && pinnedTaxDoIds.has(d.id)) continue;
      const dDoNorm = normDoNo(d.doNo);
      if (!dDoNorm) continue;
      const dIso = toIsoDateStr(d.issueDate);

      const byExplicitDo = preNormalizedChallans.find((c) => {
        if (c.challanType !== type) return false;
        if (usedChallanIds.has(c.id)) return false;
        const chKey = normChallanNo(c.challanNo);
        if (chKey && (usedChallanNoType.has(`${chKey}::${type}`) || pinnedInlineNoType.has(`${chKey}::${type}`))) return false;
        if (!c.doNo || normDoNo(c.doNo) !== dDoNorm) return false;
        if (!isPartyCompatible(c, d)) return false;
        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso && cIso > dIso) return false;
        return true;
      });
      if (byExplicitDo) {
        lockMatch(type, d, byExplicitDo);
      }
    }
  }

  // Pass 1: Heuristic 1-to-1 chronological matching ONLY for unlinked DOs with NO pinned challan:
  // 1) Same category (never cross-category)
  // 2) Same dealer / institution / person (never cross-dealer)
  // 3) Challan date <= DO issue date
  // 4) Never steal a challan pinned to or explicitly referencing another active DO
  for (const type of ['মূল চালান', 'আয়কর চালান'] as const) {
    for (const d of sortedDos) {
      if (isKernelDo(d)) continue;
      if (type === 'মূল চালান' && pinnedMainDoIds.has(d.id)) continue;
      if (type === 'আয়কর চালান' && pinnedTaxDoIds.has(d.id)) continue;
      const dIso = toIsoDateStr(d.issueDate);
      const dDoNorm = normDoNo(d.doNo);
      const dSubNorm = normMemoNo(d.dealerAllocationId);
      const pairedMainSourceRow = type === 'আয়কর চালান' ? matchedMainSourceRowByDoId.get(d.id) : undefined;

      const candidates = preNormalizedChallans.filter((c) => {
        if (c.challanType !== type) return false;
        if (usedChallanIds.has(c.id)) return false;
        const chKey = normChallanNo(c.challanNo);
        if (chKey && (usedChallanNoType.has(`${chKey}::${type}`) || pinnedInlineNoType.has(`${chKey}::${type}`))) return false;

        // Do not claim a challan explicitly tagged to a DIFFERENT DO
        const cDoNorm = normDoNo(c.doNo);
        if (cDoNorm && (!dDoNorm || cDoNorm !== dDoNorm)) {
          return false;
        }

        // Strict Allocation Lock:
        // A challan linked to a specific allocation (c.dealerAllocationId) is LOCKED there
        // and MUST NEVER match any DO without the exact same dealerAllocationId.
        const cSubNorm = normMemoNo(c.dealerAllocationId);
        if (cSubNorm) {
          if (!dSubNorm || cSubNorm !== dSubNorm) return false;
        }

        // Rule: Same category & same dealer strictly
        if (!c.dealerName || c.dealerName === '—' || !d.recipientName) return false;
        if (c.category !== d.category) return false;
        if (!isSamePartyName(c.dealerName, d.recipientName)) return false;

        // Rule: Challan date must be on or before DO issue date
        const cIso = toIsoDateStr(c.challanDate);
        if (cIso && dIso) {
          if (cIso > dIso) return false;
        } else if (!cIso && dIso) {
          // Undated challan only eligible if explicitly linked to this DO/sub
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
        if (pairedMainSourceRow) {
          const aSameRow = a.sourceRowId && a.sourceRowId === pairedMainSourceRow ? 0 : 1;
          const bSameRow = b.sourceRowId && b.sourceRowId === pairedMainSourceRow ? 0 : 1;
          if (aSameRow !== bSameRow) return aSameRow - bSameRow;
        }

        const aExplicit =
          (d.dealerAllocationId &&
            a.dealerAllocationId &&
            normMemoNo(a.dealerAllocationId) === normMemoNo(d.dealerAllocationId))
            ? 0
            : 1;
        const bExplicit =
          (d.dealerAllocationId &&
            b.dealerAllocationId &&
            normMemoNo(b.dealerAllocationId) === normMemoNo(d.dealerAllocationId))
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

        const noCmp = bnToEnDigits(a.challanNo || '').localeCompare(
          bnToEnDigits(b.challanNo || ''),
          undefined,
          { numeric: true }
        );
        if (noCmp !== 0) return noCmp;
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });

      lockMatch(type, d, candidates[0]);
    }
  }

  const allChallanNoSetByType = {
    main: new Set(
      preNormalizedChallans
        .filter((c) => c.challanType === 'মূল চালান' && c.challanNo)
        .map((c) => normChallanNo(c.challanNo))
        .filter(Boolean)
    ),
    tax: new Set(
      preNormalizedChallans
        .filter((c) => c.challanType === 'আয়কর চালান' && c.challanNo)
        .map((c) => normChallanNo(c.challanNo))
        .filter(Boolean)
    ),
  };

  const enrichedChallans: ChallanRecord[] = preNormalizedChallans.map((c) => {
    const linkedSub = c.dealerAllocationId ? subById.get(c.dealerAllocationId.trim()) : undefined;
    const validLinkedSub =
      linkedSub &&
      linkedSub.category === c.category &&
      (!c.dealerName || isSamePartyName(c.dealerName, linkedSub.dealerName))
        ? linkedSub
        : undefined;
    const matchingDo = matchedDoByChallanId.get(c.id);

    let resolvedDoNo: string | undefined;
    let resolvedDoDate: string | undefined;
    if (matchingDo) {
      resolvedDoNo = matchingDo.doNo;
      resolvedDoDate = matchingDo.issueDate;
    } else if (c.doNo) {
      // If DO exists in db.doIssues and didn't match c (wrong dealer/category/date or already used), clear stale DO link
      if (doNoExistsSet.has(normDoNo(c.doNo))) {
        resolvedDoNo = undefined;
        resolvedDoDate = undefined;
      } else if (c.doDate && c.challanDate && !isChallanOnOrBeforeDo(c.challanDate, c.doDate, false)) {
        resolvedDoNo = undefined;
        resolvedDoDate = undefined;
      } else {
        resolvedDoNo = c.doNo;
        resolvedDoDate = c.doDate;
      }
    }

    if (c.recordedAmount > 0) {
      if (resolvedDoNo !== c.doNo || resolvedDoDate !== c.doDate) {
        return { ...c, doNo: resolvedDoNo, doDate: resolvedDoDate };
      }
      return c;
    }

    let rec = 0;
    if (validLinkedSub && !isKernelMemo(validLinkedSub.category, validLinkedSub.sourceMemo)) {
      rec =
        c.challanType === 'আয়কর চালান'
          ? validLinkedSub.taxAmount ||
            round2((validLinkedSub.allocationQty || c.allocationQty || 0) * getEffectiveTaxRate(c.category))
          : validLinkedSub.totalAmount ||
            round2((validLinkedSub.allocationQty || c.allocationQty || 0) * getEffectiveUnitPrice(c.category));
    } else if (matchingDo) {
      const matchedSub = enrichedSubs.find(
        (s) =>
          s.category === matchingDo.category &&
          !isKernelMemo(s.category, s.sourceMemo) &&
          normMemoNo(s.unoMemo) === normMemoNo(matchingDo.unoMemo) &&
          isSamePartyName(s.dealerName, matchingDo.recipientName)
      );
      rec =
        c.challanType === 'আয়কর চালান'
          ? matchingDo.requiredTaxAmount ||
            matchedSub?.taxAmount ||
            round2(
              (matchedSub?.allocationQty || c.allocationQty || matchingDo.allocationQty || 0) *
                getEffectiveTaxRate(c.category)
            )
          : matchingDo.requiredAmount ||
            matchedSub?.totalAmount ||
            round2(
              (matchedSub?.allocationQty || c.allocationQty || matchingDo.allocationQty || 0) *
                getEffectiveUnitPrice(c.category)
            );
    } else {
      // Same category + same dealer suballocations ONLY (never cross-category / cross-dealer)
      const refDate = c.challanDate || '';
      const refMonth = monthKey(refDate);
      const sameCatDealerSubs = c.dealerName
        ? enrichedSubs.filter(
            (s) =>
              s.category === c.category &&
              !isKernelMemo(s.category, s.sourceMemo) &&
              isSamePartyName(s.dealerName, c.dealerName)
          )
        : [];
      const monthSub =
        (refMonth ? sameCatDealerSubs.find((s) => monthKey(s.unoDate) === refMonth) : undefined) ||
        (c.allocationQty && c.allocationQty > 0
          ? sameCatDealerSubs.find((s) => Math.abs((s.allocationQty || 0) - c.allocationQty!) < 0.02)
          : undefined) ||
        (c.depositedAmount > 0 && sameCatDealerSubs.length > 1
          ? sameCatDealerSubs.find(
              (s) =>
                (c.challanType === 'মূল চালান' &&
                  s.totalAmount > 0 &&
                  Math.abs(s.totalAmount - c.depositedAmount) <= Math.max(500, s.totalAmount * 0.05)) ||
                (c.challanType === 'আয়কর চালান' &&
                  s.taxAmount > 0 &&
                  Math.abs(s.taxAmount - c.depositedAmount) <= Math.max(50, s.taxAmount * 0.1))
            )
          : undefined);
      const chosenSub = monthSub || (sameCatDealerSubs.length === 1 && !(c.allocationQty && c.allocationQty > 0) ? sameCatDealerSubs[0] : undefined);
      if (chosenSub) {
        rec =
          c.challanType === 'আয়কর চালান'
            ? chosenSub.taxAmount ||
              round2((chosenSub.allocationQty || c.allocationQty || 0) * getEffectiveTaxRate(c.category))
            : chosenSub.totalAmount ||
              round2((chosenSub.allocationQty || c.allocationQty || 0) * getEffectiveUnitPrice(c.category));
      } else if (c.allocationQty && c.allocationQty > 0) {
        rec =
          c.challanType === 'আয়কর চালান'
            ? round2(c.allocationQty * getEffectiveTaxRate(c.category))
            : round2(c.allocationQty * getEffectiveUnitPrice(c.category));
      }
    }

    if (rec > 0 || resolvedDoNo !== c.doNo || resolvedDoDate !== c.doDate) {
      return {
        ...c,
        doNo: resolvedDoNo,
        doDate: resolvedDoDate,
        recordedAmount: rec > 0 ? round2(rec) : c.recordedAmount,
      };
    }
    return c;
  });

  // Track inline-only challans so even legacy DO rows without ChallanRecord cannot reuse a challan
  const usedInlineMainNos = new Set<string>(usedChallanNoType);
  const enrichedDoMap = new Map<string, DOIssue>();

  for (const d of sortedDos) {
    if (isKernelDo(d)) {
      enrichedDoMap.set(d.id, {
        ...d,
        challanNo: undefined,
        challanDate: undefined,
        challanAmount: undefined,
        taxChallanNo: undefined,
        taxChallanDate: undefined,
        taxChallanAmount: undefined,
        requiredAmount: 0,
        requiredTaxAmount: 0,
      });
      continue;
    }

    const mainMatch = matchedMainByDoId.get(d.id);
    const taxMatch = matchedTaxByDoId.get(d.id);

    let nextMainNo = mainMatch?.challanNo;
    let nextMainDate = mainMatch?.challanDate;
    let nextMainAmt = mainMatch?.depositedAmount;
    if (!mainMatch && d.challanNo) {
      const mKey = normChallanNo(d.challanNo);
      const existsInChallans = mKey && allChallanNoSetByType.main.has(mKey);
      const dateOk = isChallanOnOrBeforeDo(d.challanDate, d.issueDate, false);
      if (!existsInChallans && dateOk && (!mKey || !usedInlineMainNos.has(`${mKey}::মূল চালান`))) {
        nextMainNo = d.challanNo;
        nextMainDate = d.challanDate;
        nextMainAmt = d.challanAmount;
        if (mKey) usedInlineMainNos.add(`${mKey}::মূল চালান`);
      }
    }

    let nextTaxNo = taxMatch?.challanNo;
    let nextTaxDate = taxMatch?.challanDate;
    let nextTaxAmt = taxMatch?.depositedAmount;
    if (!taxMatch && d.taxChallanNo) {
      const tKey = normChallanNo(d.taxChallanNo);
      const existsInChallans = tKey && allChallanNoSetByType.tax.has(tKey);
      const dateOk = isChallanOnOrBeforeDo(d.taxChallanDate, d.issueDate, false);
      if (!existsInChallans && dateOk && (!tKey || !usedInlineMainNos.has(`${tKey}::আয়কর চালান`))) {
        nextTaxNo = d.taxChallanNo;
        nextTaxDate = d.taxChallanDate;
        nextTaxAmt = d.taxChallanAmount;
        if (tKey) usedInlineMainNos.add(`${tKey}::আয়কর চালান`);
      }
    }

    const resolvedReqMain =
      (d.requiredAmount && d.requiredAmount > 0 ? d.requiredAmount : undefined) ??
      (mainMatch?.recordedAmount && mainMatch.recordedAmount > 0 ? mainMatch.recordedAmount : undefined) ??
      (d.allocationQty > 0 ? round2(d.allocationQty * getEffectiveUnitPrice(d.category)) || undefined : undefined);

    const resolvedReqTax =
      (d.requiredTaxAmount && d.requiredTaxAmount > 0 ? d.requiredTaxAmount : undefined) ??
      (taxMatch?.recordedAmount && taxMatch.recordedAmount > 0 ? taxMatch.recordedAmount : undefined) ??
      (d.allocationQty > 0 ? round2(d.allocationQty * getEffectiveTaxRate(d.category)) || undefined : undefined);

    enrichedDoMap.set(d.id, {
      ...d,
      challanNo: nextMainNo,
      challanDate: nextMainDate,
      challanAmount: nextMainNo || (mainMatch && mainMatch.depositedAmount > 0) ? nextMainAmt : undefined,
      taxChallanNo: nextTaxNo,
      taxChallanDate: nextTaxDate,
      taxChallanAmount: nextTaxNo || (taxMatch && taxMatch.depositedAmount > 0) ? nextTaxAmt : undefined,
      requiredAmount: resolvedReqMain,
      requiredTaxAmount: resolvedReqTax,
    });
  }

  const enrichedDos: DOIssue[] = db.doIssues.map((d) => enrichedDoMap.get(d.id) || d);

  const vwbMinistryMemos = db.ministryAllocations.filter((m) => m.category === 'ভিডাব্লিউভি');
  const enrichedUnoSubs: UNOSuballocation[] = db.unoSuballocations.map((u) => {
    if (u.category !== 'ভিডাব্লিউভি' || u.ministryMemo.trim()) return u;
    const fromDc = u.dcMemo.trim()
      ? vwbMinistryMemos.find((m) => memosLikelyMatch(m.memoNo, u.dcMemo))
      : undefined;
    if (fromDc) {
      return { ...u, ministryMemo: fromDc.memoNo };
    }
    if (vwbMinistryMemos.length === 1) {
      return { ...u, ministryMemo: vwbMinistryMemos[0].memoNo };
    }
    return u;
  });

  // Sync UNO Suballocation recipient/union/memo edits into already-issued UNO-based DOs
  // (only for !requiresChallan categories like ভিডাব্লিউভি / ভিজিএফ মৎস্য; never alter Upazila dealer DOs)
  const unoSubByNormId = new Map<string, UNOSuballocation>();
  for (const u of enrichedUnoSubs) {
    if (u.id && !CATEGORY_BY_NAME[u.category]?.requiresChallan) {
      unoSubByNormId.set(normMemoNo(u.id), u);
    }
  }
  const syncedDosFromUno = enrichedDos.map((d) => {
    if (CATEGORY_BY_NAME[d.category]?.requiresChallan) return d;
    let matchedUno: UNOSuballocation | undefined;
    if (d.dealerAllocationId) {
      const byId = unoSubByNormId.get(normMemoNo(d.dealerAllocationId));
      if (
        byId &&
        byId.category === d.category &&
        (!d.unoMemo || !byId.unoMemo || memosLikelyMatch(d.unoMemo, byId.unoMemo))
      ) {
        matchedUno = byId;
      }
    }
    if (!matchedUno && d.unoMemo) {
      const sameMemoQty = enrichedUnoSubs.filter(
        (u) =>
          u.category === d.category &&
          !CATEGORY_BY_NAME[u.category]?.requiresChallan &&
          u.unoMemo &&
          memosLikelyMatch(u.unoMemo, d.unoMemo) &&
          Math.abs((u.allocationQty || 0) - (d.allocationQty || 0)) <= 0.05 &&
          ((!isPlaceholderUnion(u.unionName) &&
            !isPlaceholderUnion(d.unionName) &&
            unionsLikelyMatch(u.unionName, d.unionName)) ||
            namesFuzzyMatch(u.recipientName, d.recipientName))
      );
      if (sameMemoQty.length === 1) {
        matchedUno = sameMemoQty[0];
      }
    }
    if (!matchedUno) return d;
    const nextRecipient = matchedUno.recipientName.trim() || d.recipientName;
    const nextUnion = !isPlaceholderUnion(matchedUno.unionName)
      ? matchedUno.unionName.trim()
      : d.unionName;
    const nextUnoMemo = matchedUno.unoMemo.trim() || d.unoMemo;
    const nextAllocId = d.dealerAllocationId || matchedUno.id;
    const nextProjectNo = matchedUno.projectNo?.trim() || d.projectNo;
    const nextProjectName = matchedUno.projectName?.trim() || d.projectName;
    if (
      nextRecipient === d.recipientName &&
      nextUnion === d.unionName &&
      nextUnoMemo === d.unoMemo &&
      nextAllocId === d.dealerAllocationId &&
      nextProjectNo === d.projectNo &&
      nextProjectName === d.projectName
    ) {
      return d;
    }
    return {
      ...d,
      dealerAllocationId: nextAllocId,
      recipientName: nextRecipient,
      unionName: nextUnion,
      unoMemo: nextUnoMemo,
      ...(nextProjectNo ? { projectNo: nextProjectNo } : {}),
      ...(nextProjectName ? { projectName: nextProjectName } : {}),
    };
  });

  const updatedDoRecipientById = new Map<string, string>();
  const updatedDoRecipientByNo = new Map<string, string>();
  for (const d of syncedDosFromUno) {
    updatedDoRecipientById.set(d.id, d.recipientName);
    const nk = normDoNo(d.doNo);
    if (nk) updatedDoRecipientByNo.set(`${d.category}::${nk}`, d.recipientName);
  }
  const syncedLsdDeliveries = (db.lsdDeliveries || []).map((del) => {
    if (del.deliveryType && del.deliveryType !== 'do') return del;
    const nextName =
      (del.doId ? updatedDoRecipientById.get(del.doId) : undefined) ||
      (del.doNo && del.category
        ? updatedDoRecipientByNo.get(`${del.category}::${normDoNo(del.doNo)}`)
        : undefined);
    if (nextName && nextName !== del.recipientName) {
      return { ...del, recipientName: nextName };
    }
    return del;
  });

  const reconciledDb: AllocationDatabase = {
    ...db,
    unoSuballocations: enrichedUnoSubs,
    dealerSuballocations: enrichedSubs,
    challans: enrichedChallans,
    doIssues: syncedDosFromUno,
    lsdDeliveries: syncedLsdDeliveries,
  };
  return enrichGrPuja2026Database(reconciledDb).db;
}

export async function fetchAllocationFromPublicSheet(
  rawSpreadsheetId: string,
  currentDb?: AllocationDatabase
): Promise<{ db: AllocationDatabase; title: string; tabsFound: string[]; matchedTabNames: string[] }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) throw new Error('Google Sheet ID বা লিংক দিন।');

  const { meta, gidMap } = await getPublicSpreadsheetMetadata(spreadsheetId);
  const rawTables: Partial<Record<AllocationRawTabKey, unknown[][]>> = {};
  const matchedTabs = new Set<AllocationRawTabKey>();
  const matchedTabNames: string[] = [];

  const entries: Array<[AllocationRawTabKey, { name: string; aliases: readonly string[] }]> = [
    ...(Object.entries(ALLOC_SHEET_TABS) as Array<
      [keyof typeof ALLOC_SHEET_TABS, (typeof ALLOC_SHEET_TABS)[keyof typeof ALLOC_SHEET_TABS]]
    >),
    ['legacyProjects', LEGACY_COMBINED_PROJECTS_TAB],
  ];

  let cursor = 0;
  const concurrency = 3;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
      while (cursor < entries.length) {
        const idx = cursor++;
        const [key, def] = entries[idx];
        const candidates = findAllMatchingSheetTitlesForWrite(
          meta.sheetTitles,
          def.name,
          def.aliases,
          !isExactOnlyTabKey(key),
          key
        );
        if (candidates.length === 0 && meta.sheetTitles.length === 0 && key !== 'legacyProjects') {
          const rows = await fetchPublicCsvSheet(spreadsheetId, undefined, def.name);
          if (rows.length > 0) {
            matchedTabs.add(key);
            matchedTabNames.push(def.name);
            rawTables[key] = rows;
          }
          continue;
        }
        if (candidates.length === 0) continue;

        const primaryName = candidates[0];
        let chosenName = primaryName;
        let chosenRows = await fetchPublicCsvSheet(spreadsheetId, gidMap[primaryName], primaryName);
        if (chosenRows.length <= 1 && candidates.length > 1) {
          for (const altName of candidates.slice(1)) {
            const altRows = await fetchPublicCsvSheet(spreadsheetId, gidMap[altName], altName);
            if (altRows.length > 1) {
              chosenName = altName;
              chosenRows = altRows;
              break;
            }
          }
        }
        matchedTabs.add(key);
        matchedTabNames.push(chosenName);
        rawTables[key] = chosenRows;
      }
    })
  );

  if (matchedTabs.size === 0 && meta.sheetTitles.length > 0) {
    throw new Error(
      `"${meta.title}" শিটে বরাদ্দ/ডিও-এর কাঙ্ক্ষিত ট্যাব পাওয়া যায়নি (পাওয়া ট্যাব: ${meta.sheetTitles.slice(0, 6).join(', ')}).`
    );
  }

  return {
    db: buildAllocationDbFromRawTables(
      rawTables,
      matchedTabs,
      currentDb,
      isUsSpreadsheetLocale(meta.locale)
    ),
    title: meta.title,
    tabsFound: meta.sheetTitles,
    matchedTabNames,
  };
}

export function hasPopulatedAccountsData(
  accounts: AllocationDatabase['accounts'] | undefined | null
): boolean {
  if (!accounts) return false;
  return (
    (accounts.reg1 || []).length > 0 ||
    (accounts.bills || []).length > 0 ||
    (accounts.payMaster || []).length > 0 ||
    (accounts.salary || []).length > 0 ||
    (accounts.kha || []).length > 0 ||
    (accounts.mexp || []).length > 0 ||
    (accounts.notes || []).length > 0
  );
}

export function mergeAllocationDatabasesPreserveLocal(
  localDb: AllocationDatabase,
  remoteDb: AllocationDatabase,
  opts?: { deletedChallanKeys?: Set<string>; preferLocal?: boolean }
): { merged: AllocationDatabase; preservedCount: number } {
  let preservedCount = 0;
  const preferLocal = Boolean(opts?.preferLocal);

  const mergeByKey = <T>(
    remoteArr: T[] | undefined,
    localArr: T[] | undefined,
    getKeys: (item: T) => string[]
  ): T[] => {
    const safeRemote = Array.isArray(remoteArr) ? remoteArr : [];
    const safeLocal = Array.isArray(localArr) ? localArr : [];
    if (safeLocal.length === 0) return safeRemote;
    if (preferLocal) {
      const seen = new Set<string>();
      for (const l of safeLocal) {
        for (const k of getKeys(l)) {
          if (k) seen.add(k);
        }
      }
      const remoteOnly: T[] = [];
      for (const r of safeRemote) {
        const keys = getKeys(r).filter(Boolean);
        const alreadyPresent = keys.some((k) => seen.has(k));
        if (!alreadyPresent) {
          remoteOnly.push(r);
          for (const k of keys) seen.add(k);
        }
      }
      if (JSON.stringify(safeLocal) !== JSON.stringify(safeRemote)) {
        preservedCount += 1;
      }
      return remoteOnly.length > 0 ? [...safeLocal, ...remoteOnly] : safeLocal;
    }
    const seen = new Set<string>();
    for (const r of safeRemote) {
      for (const k of getKeys(r)) {
        if (k) seen.add(k);
      }
    }
    const extra: T[] = [];
    for (const l of safeLocal) {
      const keys = getKeys(l).filter(Boolean);
      const alreadyPresent = keys.some((k) => seen.has(k));
      if (!alreadyPresent) {
        extra.push(l);
        preservedCount += 1;
        for (const k of keys) seen.add(k);
      }
    }
    return extra.length > 0 ? [...safeRemote, ...extra] : safeRemote;
  };

  const ministryAllocations = mergeByKey(
    remoteDb.ministryAllocations,
    localDb.ministryAllocations,
    (m) => [m.id, `${m.category}::${normMemoNo(m.memoNo)}`]
  );
  const dcAllocations = mergeByKey(
    remoteDb.dcAllocations,
    localDb.dcAllocations,
    (d) => [d.id, `${d.category}::${normMemoNo(d.dcMemo)}`]
  );
  const dealerSuballocations = mergeByKey(
    remoteDb.dealerSuballocations,
    localDb.dealerSuballocations,
    (s) => [s.id]
  );
  const projects = mergeByKey(
    remoteDb.projects,
    localDb.projects,
    (p) => [p.id, `${p.category}::${normMemoNo(p.dcMemo)}::${p.projectNo}`]
  );
  const unoSuballocations = mergeByKey(
    remoteDb.unoSuballocations,
    localDb.unoSuballocations,
    (u) => [u.id]
  );
  const doBooks = mergeByKey(
    remoteDb.doBooks,
    localDb.doBooks,
    (b) => [b.id, `${b.bookNo}::${b.startPage}::${b.endPage}`]
  );
  const doIssues = mergeByKey(
    remoteDb.doIssues,
    localDb.doIssues,
    (d) => [d.id, d.doNo ? `${normDoNo(d.doNo)}::${d.category}` : '']
  );

  // Challans: preserve unsynced local entries unless explicitly deleted locally
  const remoteChallans = Array.isArray(remoteDb.challans) ? remoteDb.challans : [];
  const localChallans = Array.isArray(localDb.challans) ? localDb.challans : [];
  let challans: ChallanRecord[];
  if (preferLocal && localChallans.length > 0) {
    const localChallanKeys = new Set<string>();
    for (const c of localChallans) {
      const n = normChallanNo(c.challanNo);
      if (n) localChallanKeys.add(`${n}::${c.challanType}`);
      if (c.id) localChallanKeys.add(`id::${c.id}`);
    }
    const extraRemoteChallans = remoteChallans.filter((c) => {
      const n = normChallanNo(c.challanNo);
      const k = n ? `${n}::${c.challanType}` : `id::${c.id}`;
      if (opts?.deletedChallanKeys?.has(k)) return false;
      if (localChallanKeys.has(k) || (c.id && localChallanKeys.has(`id::${c.id}`))) {
        return false;
      }
      return true;
    });
    if (JSON.stringify(localChallans) !== JSON.stringify(remoteChallans)) {
      preservedCount += 1;
    }
    challans =
      extraRemoteChallans.length > 0
        ? sortChallansCleanly(deduplicateChallanRecords([...localChallans, ...extraRemoteChallans]))
        : localChallans;
  } else {
    const remoteChallanKeys = new Set<string>();
    for (const c of remoteChallans) {
      const n = normChallanNo(c.challanNo);
      if (n) remoteChallanKeys.add(`${n}::${c.challanType}`);
      if (c.id) remoteChallanKeys.add(`id::${c.id}`);
    }
    const extraChallans = localChallans.filter((c) => {
      const n = normChallanNo(c.challanNo);
      const k = n ? `${n}::${c.challanType}` : `id::${c.id}`;
      if (opts?.deletedChallanKeys?.has(k)) return false;
      if (remoteChallanKeys.has(k) || (c.id && remoteChallanKeys.has(`id::${c.id}`))) {
        return false;
      }
      preservedCount += 1;
      return true;
    });
    challans =
      extraChallans.length > 0
        ? sortChallansCleanly(deduplicateChallanRecords([...remoteChallans, ...extraChallans]))
        : remoteChallans;
  }

  const foodDealers = mergeByKey(remoteDb.foodDealers, localDb.foodDealers, (d) => [
    d.id,
    `${normPersonName(d.dealerName)}::${normPersonName(d.unionName)}`,
  ]);
  const omsDealers = mergeByKey(remoteDb.omsDealers, localDb.omsDealers, (d) => [
    d.id,
    `${normPersonName(d.dealerName)}::${normPersonName(d.salesCenter || d.unionName)}`,
  ]);
  const chairmen = mergeByKey(remoteDb.chairmen, localDb.chairmen, (c) => [
    c.id,
    `${normPersonName(c.unionName)}::${normPersonName(c.chairmanName)}`,
  ]);
  const fireServices = mergeByKey(remoteDb.fireServices, localDb.fireServices, (f) => [
    f.id,
    normPersonName(f.officeName),
  ]);
  const millers = mergeByKey(remoteDb.millers || [], localDb.millers || [], (m) => [
    m.id,
    `${normPersonName(m.millerName)}::${normPersonName(m.millName)}`,
  ]);
  const rates = mergeByKey(remoteDb.rates, localDb.rates, (r) => [r.id, r.category]);

  const lsdReceiptSectors = mergeByKey(
    remoteDb.lsdReceiptSectors || [],
    localDb.lsdReceiptSectors || [],
    (s) => [s.id, `${s.commodity}::${s.name.trim()}`]
  );
  const lsdKhamars = mergeByKey(remoteDb.lsdKhamars || [], localDb.lsdKhamars || [], (k) => [
    k.id,
    k.khamarNo ? `${k.commodity}::${k.godownNo}::${k.khamarNo}::${k.receiptDate}` : '',
  ]);
  const lsdDeliveries = mergeByKey(
    remoteDb.lsdDeliveries || [],
    localDb.lsdDeliveries || [],
    (d) => [
      d.id,
      `${d.deliveryType || 'do'}::${d.deliveryDate}::${d.doId || d.vInvoiceNo || d.millName || d.doNo}::${roundKernel(d.totalRequestedQty)}::${d.createdAt}`,
    ]
  );
  const lsdEmptyBags = mergeByKey(
    remoteDb.lsdEmptyBags || [],
    localDb.lsdEmptyBags || [],
    (e) => [e.id]
  );

  const accountTransactions = mergeByKey(
    remoteDb.accountTransactions || [],
    localDb.accountTransactions || [],
    (t) => [t.id]
  );
  const accountBudgets = mergeByKey(
    remoteDb.accountBudgets || [],
    localDb.accountBudgets || [],
    (b) => [b.id, `${b.fiscalYear}::${b.economicCode}`]
  );

  let accounts = remoteDb.accounts;
  if (!hasPopulatedAccountsData(remoteDb.accounts) && hasPopulatedAccountsData(localDb.accounts)) {
    accounts = localDb.accounts;
    preservedCount += 1;
  } else if (preferLocal && localDb.accounts && remoteDb.accounts) {
    const la = localDb.accounts;
    const ra = remoteDb.accounts;
    const mergedReg1 = mergeByKey(ra.reg1, la.reg1, (r) => [r.id]);
    const mergedBills = mergeByKey(ra.bills, la.bills, (b) => [b.id]);
    const pmKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${p.id}`;
    const pmNameKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${String(p.name || '').trim().toLowerCase()}`;
    const raPmByKey = new Map(ra.payMaster.map((p) => [pmKey(p), p]));
    const raPmByName = new Map(ra.payMaster.map((p) => [pmNameKey(p), p]));
    const seenPmKeys = new Set<string>();
    const mergedPayMaster: AccountsDataBundle['payMaster'] = [];
    for (const lp of la.payMaster) {
      const rp = raPmByKey.get(pmKey(lp)) || raPmByName.get(pmNameKey(lp));
      seenPmKeys.add(pmKey(lp));
      seenPmKeys.add(pmNameKey(lp));
      if (!rp) {
        mergedPayMaster.push(lp);
        continue;
      }
      const lUpd = String(lp.updatedAt || '');
      const rUpd = String(rp.updatedAt || '');
      const takeRemote = Boolean(rUpd && lUpd && rUpd > lUpd);
      const chosen = takeRemote ? rp : lp;
      const other = takeRemote ? lp : rp;
      const chosenDed = accNum(chosen.deduction);
      const otherDed = accNum(other.deduction);
      mergedPayMaster.push({
        ...chosen,
        ...(chosenDed <= 0 && otherDed > 0 ? { deduction: otherDed } : {}),
        ...(!chosen.updatedAt && other.updatedAt ? { updatedAt: other.updatedAt } : {}),
        ...(!chosen.createdAt && other.createdAt ? { createdAt: other.createdAt } : {}),
      });
    }
    for (const rp of ra.payMaster) {
      if (seenPmKeys.has(pmKey(rp)) || seenPmKeys.has(pmNameKey(rp))) continue;
      mergedPayMaster.push(rp);
    }
    const mergedSalary = mergeByKey(ra.salary, la.salary, (s) => [s.id]);
    const mergedKha = mergeByKey(ra.kha, la.kha, (k) => [k.id, `${k.fy}::${k.code}`]);
    const mergedMexp = mergeByKey(ra.mexp, la.mexp, (m) => [m.id, `${m.fy}::${m.month}`]);
    const mergedNotes = mergeByKey(ra.notes, la.notes, (n) => [n.id, `${n.fy}::${n.key}`]);
    const mergedSectors = mergeByKey(ra.sectors, la.sectors, (s) => [s.code]);
    const mergedTaxRates = { ...(ra.taxRates || {}), ...(la.taxRates || {}) };
    const mergedProcByFy = {
      ...(ra.settings?.procRatesByFy || {}),
      ...(la.settings?.procRatesByFy || {}),
    };
    accounts = {
      settings: {
        ...(ra.settings || {}),
        ...(la.settings || {}),
        procRatesByFy: mergedProcByFy,
      },
      sectors: mergedSectors,
      taxRates: mergedTaxRates,
      reg1: mergedReg1,
      bills: mergedBills,
      payMaster: mergedPayMaster,
      salary: mergedSalary,
      kha: mergedKha,
      mexp: mergedMexp,
      notes: mergedNotes,
    };
    if (JSON.stringify(la) !== JSON.stringify(ra)) {
      preservedCount += 1;
    }
  } else if (preferLocal && localDb.accounts && !remoteDb.accounts) {
    accounts = localDb.accounts;
    preservedCount += 1;
  } else if (remoteDb.accounts && localDb.accounts) {
    const localBillById = new Map((localDb.accounts.bills || []).map((b) => [b.id, b]));
    const remoteBillIds = new Set((remoteDb.accounts.bills || []).map((b) => b.id));
    let billPreserved = false;
    const mergedBills = (remoteDb.accounts.bills || []).map((rb) => {
      const lb = localBillById.get(rb.id);
      if (!lb) return rb;
      const lockedCarry = !rb.entriesLocked && lb.entriesLocked ? { entriesLocked: true } : {};
      if (!isSalaryBillRecord(rb)) {
        if (Object.keys(lockedCarry).length > 0) {
          billPreserved = true;
          return { ...rb, ...lockedCarry };
        }
        return rb;
      }
      const rEntries = rb.salaryEmployeeEntries || [];
      const lEntries = lb.salaryEmployeeEntries || [];
      if (lEntries.length === 0) {
        return Object.keys(lockedCarry).length > 0 ? { ...rb, ...lockedCarry } : rb;
      }
      const rGross = (rb.items || []).reduce((s, it) => s + accNum(it.amt), 0);
      const lGross = (lb.items || []).reduce((s, it) => s + accNum(it.amt), 0);
      if (Math.abs(rGross - lGross) > 1) return rb;
      const rCorrupt =
        rEntries.length > 0 &&
        (() => {
          const c = detectSalaryEntriesCorruption({
            bill: rb,
            entries: rEntries,
            matchedPmDeds: rEntries.map(() => ({ matched: false, ded: 0 })),
            resolvedBreakdown: resolveBillSalaryBreakdown(rb, remoteDb.accounts?.sectors),
          });
          return c.dedCorrupted || c.grossCorrupted;
        })();
      const lCorrupt = (() => {
        const c = detectSalaryEntriesCorruption({
          bill: lb,
          entries: lEntries,
          matchedPmDeds: lEntries.map(() => ({ matched: false, ded: 0 })),
          resolvedBreakdown: resolveBillSalaryBreakdown(lb, localDb.accounts?.sectors),
        });
        return c.dedCorrupted || c.grossCorrupted;
      })();
      if (!lCorrupt && (rEntries.length === 0 || (rCorrupt && !rb.entriesLocked))) {
        billPreserved = true;
        return {
          ...rb,
          ...lockedCarry,
          salaryEmployeeEntries: lEntries,
          salaryEmployeeNames: lb.salaryEmployeeNames || lEntries.map((e) => e.name),
          deds: lb.deds?.length ? lb.deds : rb.deds,
          ...(rb.stampDeduction === undefined && lb.stampDeduction !== undefined
            ? { stampDeduction: lb.stampDeduction }
            : {}),
        };
      }
      if (Object.keys(lockedCarry).length > 0) {
        billPreserved = true;
        return { ...rb, ...lockedCarry };
      }
      return rb;
    });
    const extraLocalBills = (localDb.accounts.bills || []).filter((lb) => !remoteBillIds.has(lb.id));
    if (extraLocalBills.length > 0) billPreserved = true;

    const pmKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${p.id}`;
    const pmNameKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${String(p.name || '').trim().toLowerCase()}`;
    const localPmByKey = new Map((localDb.accounts.payMaster || []).map((p) => [pmKey(p), p]));
    const localPmByName = new Map((localDb.accounts.payMaster || []).map((p) => [pmNameKey(p), p]));
    const matchedLocalPmIds = new Set<string>();
    let pmPreserved = false;
    const mergedPayMaster = (remoteDb.accounts.payMaster || []).map((rp) => {
      const lp = localPmByKey.get(pmKey(rp)) || localPmByName.get(pmNameKey(rp));
      if (!lp) return rp;
      matchedLocalPmIds.add(lp.id);
      const lUpd = String(lp.updatedAt || '');
      const rUpd = String(rp.updatedAt || '');
      if (lUpd && (!rUpd || lUpd > rUpd)) {
        pmPreserved = true;
        const lDed = accNum(lp.deduction);
        const rDed = accNum(rp.deduction);
        return {
          ...lp,
          ...(lDed <= 0 && rDed > 0 ? { deduction: rDed } : {}),
        };
      }
      if (accNum(rp.deduction) <= 0 && accNum(lp.deduction) > 0) {
        pmPreserved = true;
        return { ...rp, deduction: lp.deduction };
      }
      return rp;
    });
    const maxRemotePmUpdated = (remoteDb.accounts.payMaster || []).reduce(
      (mx, rp) => (rp.updatedAt && rp.updatedAt > mx ? rp.updatedAt : mx),
      ''
    );
    const extraLocalPm = (localDb.accounts.payMaster || []).filter((lp) => {
      if (matchedLocalPmIds.has(lp.id)) return false;
      if ((remoteDb.accounts?.payMaster || []).length === 0) return true;
      return Boolean(lp.updatedAt && (!maxRemotePmUpdated || lp.updatedAt > maxRemotePmUpdated));
    });
    if (extraLocalPm.length > 0) {
      pmPreserved = true;
    }

    if (billPreserved || pmPreserved) {
      accounts = {
        ...remoteDb.accounts,
        bills: [...mergedBills, ...extraLocalBills],
        payMaster: [...mergedPayMaster, ...extraLocalPm],
      };
      preservedCount += 1;
    }
  }

  const savedLetters = mergeByKey(
    remoteDb.savedLetters || [],
    localDb.savedLetters || [],
    (l) => [l.id]
  );
  const officialArchives = mergeByKey(
    remoteDb.officialArchives || [],
    localDb.officialArchives || [],
    (a) => [a.id]
  );

  const merged = reconcileChallansAndDOs({
    ...(preferLocal ? localDb : remoteDb),
    ministryAllocations,
    dcAllocations,
    dealerSuballocations,
    projects,
    unoSuballocations,
    doBooks,
    doIssues,
    challans,
    foodDealers,
    omsDealers,
    chairmen,
    fireServices,
    millers,
    rates,
    lsdReceiptSectors:
      lsdReceiptSectors.length > 0
        ? lsdReceiptSectors
        : preferLocal
          ? localDb.lsdReceiptSectors
          : remoteDb.lsdReceiptSectors,
    lsdKhamars,
    lsdDeliveries,
    lsdEmptyBags,
    accounts,
    accountTransactions,
    accountBudgets,
    savedLetters,
    officialArchives,
  });

  return { merged, preservedCount };
}

function fnv1aHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function stableRecordSig(item: unknown): string {
  if (!item || typeof item !== 'object') return fnv1aHash(String(item ?? ''));
  const obj = item as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => k !== 'createdAt' && k !== 'id')
    .sort();
  const norm: Record<string, unknown> = {};
  for (const k of keys) {
    const v = obj[k];
    if (v === undefined || v === null || v === '') continue;
    norm[k] = v;
  }
  return fnv1aHash(JSON.stringify(norm));
}

export function buildSyncBaselineMap(db: AllocationDatabase): Record<string, string> {
  const map: Record<string, string> = {};
  const addList = <T>(
    prefix: string,
    arr: T[] | undefined,
    getPrimaryKey: (item: T, idx: number) => string
  ) => {
    if (!Array.isArray(arr)) return;
    arr.forEach((item, idx) => {
      const k = getPrimaryKey(item, idx);
      if (k) map[`${prefix}:${k}`] = stableRecordSig(item);
    });
  };

  addList('min', db.ministryAllocations, (m) => m.id || `${m.category}::${normMemoNo(m.memoNo)}`);
  addList('dc', db.dcAllocations, (d) => d.id || `${d.category}::${normMemoNo(d.dcMemo)}`);
  addList('dsub', db.dealerSuballocations, (s, i) => s.id || `i${i}`);
  addList('prj', db.projects, (p) => p.id || `${p.category}::${normMemoNo(p.dcMemo)}::${p.projectNo}`);
  addList('usub', db.unoSuballocations, (u, i) => u.id || `i${i}`);
  addList('dob', db.doBooks, (b) => b.id || `${b.bookNo}::${b.startPage}::${b.endPage}`);
  addList('doi', db.doIssues, (d) => d.id || (d.doNo ? `${normDoNo(d.doNo)}::${d.category}` : ''));
  addList('chl', db.challans, (c) => {
    const n = normChallanNo(c.challanNo);
    return n ? `${n}::${c.challanType}` : c.id;
  });
  addList('fd', db.foodDealers, (d) => d.id || `${normPersonName(d.dealerName)}::${normPersonName(d.unionName)}`);
  addList('od', db.omsDealers, (d) => d.id || `${normPersonName(d.dealerName)}::${normPersonName(d.salesCenter || d.unionName)}`);
  addList('chm', db.chairmen, (c) => c.id || `${normPersonName(c.unionName)}::${normPersonName(c.chairmanName)}`);
  addList('fs', db.fireServices, (f) => f.id || normPersonName(f.officeName));
  addList('ml', db.millers, (m) => m.id || `${normPersonName(m.millerName)}::${normPersonName(m.millName)}`);
  addList('rt', db.rates, (r) => r.category || r.id);
  addList('lsdS', db.lsdReceiptSectors, (s) => s.id || `${s.commodity}::${s.name.trim()}`);
  addList('lsdK', db.lsdKhamars, (k) => k.id || `${k.commodity}::${k.godownNo}::${k.khamarNo}::${k.receiptDate}`);
  addList('lsdD', db.lsdDeliveries, (d, i) => d.id || `i${i}`);
  addList('lsdE', db.lsdEmptyBags, (e, i) => e.id || `i${i}`);
  addList('accTx', db.accountTransactions, (t, i) => t.id || `i${i}`);
  addList('accBg', db.accountBudgets, (b) => b.id || `${b.fiscalYear}::${b.economicCode}`);
  addList('sl', db.savedLetters, (l, i) => l.id || `i${i}`);
  addList('oa', db.officialArchives, (a, i) => a.id || `i${i}`);

  if (db.accounts) {
    addList('aReg1', db.accounts.reg1, (r, i) => r.id || `i${i}`);
    addList('aBill', db.accounts.bills, (b, i) => b.id || `i${i}`);
    addList('aPm', db.accounts.payMaster, (p) => `${bnToEnDigits(p.fy || '').trim()}::${p.id || String(p.name || '').trim().toLowerCase()}`);
    addList('aSal', db.accounts.salary, (s, i) => s.id || `i${i}`);
    addList('aKha', db.accounts.kha, (k) => k.id || `${k.fy}::${k.code}`);
    addList('aMexp', db.accounts.mexp, (m) => m.id || `${m.fy}::${m.month}`);
    addList('aNotes', db.accounts.notes, (n) => n.id || `${n.fy}::${n.key}`);
    addList('aSec', db.accounts.sectors, (s) => s.code);
  }

  return map;
}

type SyncCollectionDescriptor = {
  prefix: string;
  getArr: (db: AllocationDatabase) => unknown[];
  getKeys: (item: unknown) => string[];
};

const SYNC_TOMBSTONE_DESCRIPTORS: SyncCollectionDescriptor[] = [
  {
    prefix: 'min',
    getArr: (db) => db.ministryAllocations || [],
    getKeys: (x) => {
      const m = x as AllocationDatabase['ministryAllocations'][number];
      return [m.id, m.memoNo ? `${m.category}::${normMemoNo(m.memoNo)}` : ''];
    },
  },
  {
    prefix: 'dc',
    getArr: (db) => db.dcAllocations || [],
    getKeys: (x) => {
      const d = x as AllocationDatabase['dcAllocations'][number];
      return [d.id, d.dcMemo ? `${d.category}::${normMemoNo(d.dcMemo)}` : ''];
    },
  },
  {
    prefix: 'dsub',
    getArr: (db) => db.dealerSuballocations || [],
    getKeys: (x) => [(x as AllocationDatabase['dealerSuballocations'][number]).id],
  },
  {
    prefix: 'prj',
    getArr: (db) => db.projects || [],
    getKeys: (x) => {
      const p = x as AllocationDatabase['projects'][number];
      return [p.id, p.dcMemo && p.projectNo ? `${p.category}::${normMemoNo(p.dcMemo)}::${p.projectNo}` : ''];
    },
  },
  {
    prefix: 'usub',
    getArr: (db) => db.unoSuballocations || [],
    getKeys: (x) => [(x as AllocationDatabase['unoSuballocations'][number]).id],
  },
  {
    prefix: 'dob',
    getArr: (db) => db.doBooks || [],
    getKeys: (x) => {
      const b = x as AllocationDatabase['doBooks'][number];
      return [b.id, `${b.bookNo}::${b.startPage}::${b.endPage}`];
    },
  },
  {
    prefix: 'doi',
    getArr: (db) => db.doIssues || [],
    getKeys: (x) => {
      const d = x as AllocationDatabase['doIssues'][number];
      return [d.id, d.doNo ? `${normDoNo(d.doNo)}::${d.category}` : ''];
    },
  },
  {
    prefix: 'chl',
    getArr: (db) => db.challans || [],
    getKeys: (x) => {
      const c = x as ChallanRecord;
      const n = normChallanNo(c.challanNo);
      return [c.id, n ? `${n}::${c.challanType}` : ''];
    },
  },
  {
    prefix: 'fd',
    getArr: (db) => db.foodDealers || [],
    getKeys: (x) => {
      const d = x as AllocationDatabase['foodDealers'][number];
      return [d.id, `${normPersonName(d.dealerName)}::${normPersonName(d.unionName)}`];
    },
  },
  {
    prefix: 'od',
    getArr: (db) => db.omsDealers || [],
    getKeys: (x) => {
      const d = x as AllocationDatabase['omsDealers'][number];
      return [d.id, `${normPersonName(d.dealerName)}::${normPersonName(d.salesCenter || d.unionName)}`];
    },
  },
  {
    prefix: 'chm',
    getArr: (db) => db.chairmen || [],
    getKeys: (x) => {
      const c = x as AllocationDatabase['chairmen'][number];
      return [c.id, `${normPersonName(c.unionName)}::${normPersonName(c.chairmanName)}`];
    },
  },
  {
    prefix: 'fs',
    getArr: (db) => db.fireServices || [],
    getKeys: (x) => {
      const f = x as AllocationDatabase['fireServices'][number];
      return [f.id, normPersonName(f.officeName)];
    },
  },
  {
    prefix: 'ml',
    getArr: (db) => db.millers || [],
    getKeys: (x) => {
      const m = x as AllocationDatabase['millers'][number];
      return [m.id, `${normPersonName(m.millerName)}::${normPersonName(m.millName)}`];
    },
  },
  {
    prefix: 'rt',
    getArr: (db) => db.rates || [],
    getKeys: (x) => {
      const r = x as AllocationDatabase['rates'][number];
      return [r.category, r.id];
    },
  },
  {
    prefix: 'lsdS',
    getArr: (db) => db.lsdReceiptSectors || [],
    getKeys: (x) => {
      const s = x as NonNullable<AllocationDatabase['lsdReceiptSectors']>[number];
      return [s.id, `${s.commodity}::${s.name.trim()}`];
    },
  },
  {
    prefix: 'lsdK',
    getArr: (db) => db.lsdKhamars || [],
    getKeys: (x) => {
      const k = x as NonNullable<AllocationDatabase['lsdKhamars']>[number];
      return [k.id, k.khamarNo ? `${k.commodity}::${k.godownNo}::${k.khamarNo}::${k.receiptDate}` : ''];
    },
  },
  {
    prefix: 'lsdD',
    getArr: (db) => db.lsdDeliveries || [],
    getKeys: (x) => {
      const d = x as NonNullable<AllocationDatabase['lsdDeliveries']>[number];
      return [
        d.id,
        `${d.deliveryType || 'do'}::${d.deliveryDate}::${d.doId || d.vInvoiceNo || d.millName || d.doNo}::${roundKernel(d.totalRequestedQty)}::${d.createdAt}`,
      ];
    },
  },
  {
    prefix: 'lsdE',
    getArr: (db) => db.lsdEmptyBags || [],
    getKeys: (x) => [(x as NonNullable<AllocationDatabase['lsdEmptyBags']>[number]).id],
  },
  {
    prefix: 'accTx',
    getArr: (db) => db.accountTransactions || [],
    getKeys: (x) => [(x as NonNullable<AllocationDatabase['accountTransactions']>[number]).id],
  },
  {
    prefix: 'accBg',
    getArr: (db) => db.accountBudgets || [],
    getKeys: (x) => {
      const b = x as NonNullable<AllocationDatabase['accountBudgets']>[number];
      return [b.id, `${b.fiscalYear}::${b.economicCode}`];
    },
  },
  {
    prefix: 'sl',
    getArr: (db) => db.savedLetters || [],
    getKeys: (x) => [(x as NonNullable<AllocationDatabase['savedLetters']>[number]).id],
  },
  {
    prefix: 'oa',
    getArr: (db) => db.officialArchives || [],
    getKeys: (x) => [(x as NonNullable<AllocationDatabase['officialArchives']>[number]).id],
  },
  {
    prefix: 'aSec',
    getArr: (db) => db.accounts?.sectors || [],
    getKeys: (x) => [(x as AccountsDataBundle['sectors'][number]).code],
  },
  {
    prefix: 'aReg1',
    getArr: (db) => db.accounts?.reg1 || [],
    getKeys: (x) => [(x as AccountsDataBundle['reg1'][number]).id],
  },
  {
    prefix: 'aBill',
    getArr: (db) => db.accounts?.bills || [],
    getKeys: (x) => [(x as AccountsDataBundle['bills'][number]).id],
  },
  {
    prefix: 'aPm',
    getArr: (db) => db.accounts?.payMaster || [],
    getKeys: (x) => {
      const p = x as AccountsDataBundle['payMaster'][number];
      return [
        `${bnToEnDigits(p.fy || '').trim()}::${p.id}`,
        `${bnToEnDigits(p.fy || '').trim()}::${String(p.name || '').trim().toLowerCase()}`,
      ];
    },
  },
  {
    prefix: 'aSal',
    getArr: (db) => db.accounts?.salary || [],
    getKeys: (x) => [(x as AccountsDataBundle['salary'][number]).id],
  },
  {
    prefix: 'aKha',
    getArr: (db) => db.accounts?.kha || [],
    getKeys: (x) => {
      const k = x as AccountsDataBundle['kha'][number];
      return [k.id, `${k.fy}::${k.code}`];
    },
  },
  {
    prefix: 'aMexp',
    getArr: (db) => db.accounts?.mexp || [],
    getKeys: (x) => {
      const m = x as AccountsDataBundle['mexp'][number];
      return [m.id, `${m.fy}::${m.month}`];
    },
  },
  {
    prefix: 'aNotes',
    getArr: (db) => db.accounts?.notes || [],
    getKeys: (x) => {
      const n = x as AccountsDataBundle['notes'][number];
      return [n.id, `${n.fy}::${n.key}`];
    },
  },
];

export function syncDeletedTombstonesDelta(
  prevDb: AllocationDatabase,
  nextDb: AllocationDatabase,
  deletedSyncKeys: Set<string>,
  deletedChallanKeys: Set<string>
): boolean {
  let changed = false;

  for (const desc of SYNC_TOMBSTONE_DESCRIPTORS) {
    const prevArr = desc.getArr(prevDb);
    const nextArr = desc.getArr(nextDb);
    if (prevArr === nextArr) continue;

    const nextKeySet = new Set<string>();
    const nextChallanKeySet = new Set<string>();
    for (let i = 0; i < nextArr.length; i++) {
      const item = nextArr[i];
      for (const k of desc.getKeys(item)) {
        if (k) {
          const full = `${desc.prefix}:${k}`;
          nextKeySet.add(full);
          if (deletedSyncKeys.delete(full)) changed = true;
        }
      }
      if (desc.prefix === 'chl') {
        const c = item as ChallanRecord;
        const n = normChallanNo(c.challanNo);
        const ck = n ? `${n}::${c.challanType}` : `id::${c.id}`;
        nextChallanKeySet.add(ck);
        if (deletedChallanKeys.delete(ck)) changed = true;
      }
    }

    for (let i = 0; i < prevArr.length; i++) {
      const item = prevArr[i];
      const pKeys = desc
        .getKeys(item)
        .filter(Boolean)
        .map((k) => `${desc.prefix}:${k}`);
      if (pKeys.length > 0 && !pKeys.some((pk) => nextKeySet.has(pk))) {
        for (const pk of pKeys) {
          if (!deletedSyncKeys.has(pk)) {
            deletedSyncKeys.add(pk);
            changed = true;
          }
        }
        if (desc.prefix === 'chl') {
          const c = item as ChallanRecord;
          const n = normChallanNo(c.challanNo);
          const ck = n ? `${n}::${c.challanType}` : `id::${c.id}`;
          if (!nextChallanKeySet.has(ck) && !deletedChallanKeys.has(ck)) {
            deletedChallanKeys.add(ck);
            changed = true;
          }
        }
      }
    }
  }

  return changed;
}

export function mergeAllocationDatabasesThreeWay(
  localDb: AllocationDatabase,
  remoteDb: AllocationDatabase,
  baselineMap: Record<string, string> | null,
  opts?: {
    deletedChallanKeys?: Set<string>;
    deletedSyncKeys?: Set<string>;
    respectLocalDeletions?: boolean;
    preferRemoteOnBothModified?: boolean;
  }
): {
  merged: AllocationDatabase;
  needsPushBack: boolean;
  importedFromRemoteCount: number;
} {
  let needsPushBack = false;
  let importedFromRemoteCount = 0;
  const respectLocalDeletions = Boolean(opts?.respectLocalDeletions);
  const preferRemoteOnBoth = Boolean(opts?.preferRemoteOnBothModified);
  const deletedSyncKeys = opts?.deletedSyncKeys;

  const mergeCollection = <T>(
    prefix: string,
    localArr: T[] | undefined,
    remoteArr: T[] | undefined,
    getKeys: (item: T) => string[],
    getBaselineKey: (item: T, idx: number) => string
  ): T[] => {
    const safeLocal = Array.isArray(localArr) ? localArr : [];
    const safeRemote = Array.isArray(remoteArr) ? remoteArr : [];

    if (safeLocal.length === 0 && safeRemote.length === 0) return [];

    const remoteByAnyKey = new Map<string, { item: T; idx: number }>();
    safeRemote.forEach((r, idx) => {
      for (const k of getKeys(r)) {
        if (k && !remoteByAnyKey.has(k)) {
          remoteByAnyKey.set(k, { item: r, idx });
        }
      }
    });

    const matchedRemoteIndices = new Set<number>();
    const out: T[] = [];

    for (let li = 0; li < safeLocal.length; li++) {
      const l = safeLocal[li];
      const lKeys = getKeys(l).filter(Boolean);
      let matchedRemote: { item: T; idx: number } | undefined;
      for (const k of lKeys) {
        const hit = remoteByAnyKey.get(k);
        if (hit && !matchedRemoteIndices.has(hit.idx)) {
          matchedRemote = hit;
          break;
        }
      }

      if (!matchedRemote) {
        // Only in local
        out.push(l);
        needsPushBack = true;
        continue;
      }

      matchedRemoteIndices.add(matchedRemote.idx);
      const r = matchedRemote.item;
      const lSig = stableRecordSig(l);
      const rSig = stableRecordSig(r);
      if (lSig === rSig) {
        out.push(r);
        continue;
      }

      const bKey = `${prefix}:${getBaselineKey(l, li)}`;
      const rBKey = `${prefix}:${getBaselineKey(r, matchedRemote.idx)}`;
      const baseSig = baselineMap ? baselineMap[bKey] ?? baselineMap[rBKey] : undefined;

      if (baseSig !== undefined) {
        const localChanged = lSig !== baseSig;
        const remoteChanged = rSig !== baseSig;
        if (remoteChanged && !localChanged) {
          // Edited directly in Google Sheet! Preserve Sheet edit.
          out.push(r);
          importedFromRemoteCount += 1;
        } else if (localChanged && !remoteChanged) {
          // Edited in App only. Keep App edit & mark push.
          out.push(l);
          needsPushBack = true;
        } else if (preferRemoteOnBoth) {
          out.push(r);
          importedFromRemoteCount += 1;
        } else {
          out.push(l);
          needsPushBack = true;
        }
      } else {
        // No baseline yet for this row
        if (preferRemoteOnBoth) {
          out.push(r);
          importedFromRemoteCount += 1;
        } else {
          out.push(l);
          needsPushBack = true;
        }
      }
    }

    // Items present ONLY in remote (Google Sheet)
    for (let ri = 0; ri < safeRemote.length; ri++) {
      if (matchedRemoteIndices.has(ri)) continue;
      const r = safeRemote[ri];
      const rBKey = `${prefix}:${getBaselineKey(r, ri)}`;
      const existedAtBaseline = Boolean(baselineMap && baselineMap[rBKey] !== undefined);

      if (prefix === 'chl') {
        const c = r as unknown as ChallanRecord;
        const n = normChallanNo(c.challanNo);
        const ck = n ? `${n}::${c.challanType}` : `id::${c.id}`;
        if (opts?.deletedChallanKeys?.has(ck)) {
          needsPushBack = true;
          continue;
        }
      }

      const rKeys = getKeys(r).filter(Boolean);
      const hasExplicitTombstone = Boolean(
        deletedSyncKeys && rKeys.some((k) => deletedSyncKeys.has(`${prefix}:${k}`))
      );

      if (hasExplicitTombstone || (respectLocalDeletions && existedAtBaseline)) {
        // Existed at last sync or was explicitly deleted offline/locally -> preserve local deletion
        needsPushBack = true;
        continue;
      }

      // Direct entry in Google Sheet (not seen at baseline, or not deleting) -> ALWAYS preserve!
      out.push(r);
      importedFromRemoteCount += 1;
    }

    return out;
  };

  const ministryAllocations = mergeCollection(
    'min',
    localDb.ministryAllocations,
    remoteDb.ministryAllocations,
    (m) => [m.id, `${m.category}::${normMemoNo(m.memoNo)}`],
    (m) => m.id || `${m.category}::${normMemoNo(m.memoNo)}`
  );
  const dcAllocations = mergeCollection(
    'dc',
    localDb.dcAllocations,
    remoteDb.dcAllocations,
    (d) => [d.id, `${d.category}::${normMemoNo(d.dcMemo)}`],
    (d) => d.id || `${d.category}::${normMemoNo(d.dcMemo)}`
  );
  const dealerSuballocations = mergeCollection(
    'dsub',
    localDb.dealerSuballocations,
    remoteDb.dealerSuballocations,
    (s) => [s.id],
    (s, i) => s.id || `i${i}`
  );
  const projects = mergeCollection(
    'prj',
    localDb.projects,
    remoteDb.projects,
    (p) => [p.id, `${p.category}::${normMemoNo(p.dcMemo)}::${p.projectNo}`],
    (p) => p.id || `${p.category}::${normMemoNo(p.dcMemo)}::${p.projectNo}`
  );
  const unoSuballocations = mergeCollection(
    'usub',
    localDb.unoSuballocations,
    remoteDb.unoSuballocations,
    (u) => [u.id],
    (u, i) => u.id || `i${i}`
  );
  const doBooks = mergeCollection(
    'dob',
    localDb.doBooks,
    remoteDb.doBooks,
    (b) => [b.id, `${b.bookNo}::${b.startPage}::${b.endPage}`],
    (b) => b.id || `${b.bookNo}::${b.startPage}::${b.endPage}`
  );
  const doIssues = mergeCollection(
    'doi',
    localDb.doIssues,
    remoteDb.doIssues,
    (d) => [d.id, d.doNo ? `${normDoNo(d.doNo)}::${d.category}` : ''],
    (d) => d.id || (d.doNo ? `${normDoNo(d.doNo)}::${d.category}` : '')
  );
  const challansRaw = mergeCollection(
    'chl',
    localDb.challans,
    remoteDb.challans,
    (c) => {
      const n = normChallanNo(c.challanNo);
      return [c.id, n ? `${n}::${c.challanType}` : ''];
    },
    (c) => {
      const n = normChallanNo(c.challanNo);
      return n ? `${n}::${c.challanType}` : c.id;
    }
  );
  const challans = sortChallansCleanly(deduplicateChallanRecords(challansRaw));

  const foodDealers = mergeCollection(
    'fd',
    localDb.foodDealers,
    remoteDb.foodDealers,
    (d) => [d.id, `${normPersonName(d.dealerName)}::${normPersonName(d.unionName)}`],
    (d) => d.id || `${normPersonName(d.dealerName)}::${normPersonName(d.unionName)}`
  );
  const omsDealers = mergeCollection(
    'od',
    localDb.omsDealers,
    remoteDb.omsDealers,
    (d) => [d.id, `${normPersonName(d.dealerName)}::${normPersonName(d.salesCenter || d.unionName)}`],
    (d) => d.id || `${normPersonName(d.dealerName)}::${normPersonName(d.salesCenter || d.unionName)}`
  );
  const chairmen = mergeCollection(
    'chm',
    localDb.chairmen,
    remoteDb.chairmen,
    (c) => [c.id, `${normPersonName(c.unionName)}::${normPersonName(c.chairmanName)}`],
    (c) => c.id || `${normPersonName(c.unionName)}::${normPersonName(c.chairmanName)}`
  );
  const fireServices = mergeCollection(
    'fs',
    localDb.fireServices,
    remoteDb.fireServices,
    (f) => [f.id, normPersonName(f.officeName)],
    (f) => f.id || normPersonName(f.officeName)
  );
  const millers = mergeCollection(
    'ml',
    localDb.millers,
    remoteDb.millers,
    (m) => [m.id, `${normPersonName(m.millerName)}::${normPersonName(m.millName)}`],
    (m) => m.id || `${normPersonName(m.millerName)}::${normPersonName(m.millName)}`
  );
  const rates = mergeCollection(
    'rt',
    localDb.rates,
    remoteDb.rates,
    (r) => [r.category, r.id],
    (r) => r.category || r.id
  );
  const lsdReceiptSectors = mergeCollection(
    'lsdS',
    localDb.lsdReceiptSectors,
    remoteDb.lsdReceiptSectors,
    (s) => [s.id, `${s.commodity}::${s.name.trim()}`],
    (s) => s.id || `${s.commodity}::${s.name.trim()}`
  );
  const lsdKhamars = mergeCollection(
    'lsdK',
    localDb.lsdKhamars,
    remoteDb.lsdKhamars,
    (k) => [k.id, k.khamarNo ? `${k.commodity}::${k.godownNo}::${k.khamarNo}::${k.receiptDate}` : ''],
    (k) => k.id || `${k.commodity}::${k.godownNo}::${k.khamarNo}::${k.receiptDate}`
  );
  const lsdDeliveries = mergeCollection(
    'lsdD',
    localDb.lsdDeliveries,
    remoteDb.lsdDeliveries,
    (d) => [
      d.id,
      `${d.deliveryType || 'do'}::${d.deliveryDate}::${d.doId || d.vInvoiceNo || d.millName || d.doNo}::${roundKernel(d.totalRequestedQty)}::${d.createdAt}`,
    ],
    (d, i) => d.id || `i${i}`
  );
  const lsdEmptyBags = mergeCollection(
    'lsdE',
    localDb.lsdEmptyBags,
    remoteDb.lsdEmptyBags,
    (e) => [e.id],
    (e, i) => e.id || `i${i}`
  );
  const accountTransactions = mergeCollection(
    'accTx',
    localDb.accountTransactions,
    remoteDb.accountTransactions,
    (t) => [t.id],
    (t, i) => t.id || `i${i}`
  );
  const accountBudgets = mergeCollection(
    'accBg',
    localDb.accountBudgets,
    remoteDb.accountBudgets,
    (b) => [b.id, `${b.fiscalYear}::${b.economicCode}`],
    (b) => b.id || `${b.fiscalYear}::${b.economicCode}`
  );
  const savedLetters = mergeCollection(
    'sl',
    localDb.savedLetters,
    remoteDb.savedLetters,
    (l) => [l.id],
    (l, i) => l.id || `i${i}`
  );
  const officialArchives = mergeCollection(
    'oa',
    localDb.officialArchives,
    remoteDb.officialArchives,
    (a) => [a.id],
    (a, i) => a.id || `i${i}`
  );

  let accounts = remoteDb.accounts;
  if (!hasPopulatedAccountsData(remoteDb.accounts) && hasPopulatedAccountsData(localDb.accounts)) {
    accounts = localDb.accounts;
    needsPushBack = true;
  } else if (localDb.accounts && remoteDb.accounts) {
    const la = localDb.accounts;
    const ra = remoteDb.accounts;
    const pmKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${p.id}`;
    const pmNameKey = (p: AccountsDataBundle['payMaster'][number]) =>
      `${bnToEnDigits(p.fy || '').trim()}::${String(p.name || '').trim().toLowerCase()}`;
    accounts = {
      settings: {
        ...(ra.settings || {}),
        ...(la.settings || {}),
        procRatesByFy: {
          ...(ra.settings?.procRatesByFy || {}),
          ...(la.settings?.procRatesByFy || {}),
        },
      },
      sectors: mergeCollection('aSec', la.sectors, ra.sectors, (s) => [s.code], (s) => s.code),
      taxRates: { ...(ra.taxRates || {}), ...(la.taxRates || {}) },
      reg1: mergeCollection('aReg1', la.reg1, ra.reg1, (r) => [r.id], (r, i) => r.id || `i${i}`),
      bills: mergeCollection('aBill', la.bills, ra.bills, (b) => [b.id], (b, i) => b.id || `i${i}`),
      payMaster: mergeCollection(
        'aPm',
        la.payMaster,
        ra.payMaster,
        (p) => [pmKey(p), pmNameKey(p)],
        (p) => `${bnToEnDigits(p.fy || '').trim()}::${p.id || String(p.name || '').trim().toLowerCase()}`
      ),
      salary: mergeCollection('aSal', la.salary, ra.salary, (s) => [s.id], (s, i) => s.id || `i${i}`),
      kha: mergeCollection('aKha', la.kha, ra.kha, (k) => [k.id, `${k.fy}::${k.code}`], (k) => k.id || `${k.fy}::${k.code}`),
      mexp: mergeCollection('aMexp', la.mexp, ra.mexp, (m) => [m.id, `${m.fy}::${m.month}`], (m) => m.id || `${m.fy}::${m.month}`),
      notes: mergeCollection('aNotes', la.notes, ra.notes, (n) => [n.id, `${n.fy}::${n.key}`], (n) => n.id || `${n.fy}::${n.key}`),
    };
  } else if (localDb.accounts && !remoteDb.accounts) {
    accounts = localDb.accounts;
    needsPushBack = true;
  }

  const merged = reconcileChallansAndDOs({
    ...remoteDb,
    ...localDb,
    ministryAllocations,
    dcAllocations,
    dealerSuballocations,
    projects,
    unoSuballocations,
    doBooks,
    doIssues,
    challans,
    foodDealers,
    omsDealers,
    chairmen,
    fireServices,
    millers,
    rates,
    lsdReceiptSectors:
      lsdReceiptSectors.length > 0 ? lsdReceiptSectors : localDb.lsdReceiptSectors || remoteDb.lsdReceiptSectors,
    lsdKhamars,
    lsdDeliveries,
    lsdEmptyBags,
    accounts,
    accountTransactions,
    accountBudgets,
    savedLetters,
    officialArchives,
  });

  return { merged, needsPushBack, importedFromRemoteCount };
}

export function countAllocationDatabaseRecords(db: AllocationDatabase | undefined | null): number {
  if (!db) return 0;
  return (
    (db.ministryAllocations || []).length +
    (db.dcAllocations || []).length +
    (db.dealerSuballocations || []).length +
    (db.projects || []).length +
    (db.unoSuballocations || []).length +
    (db.doBooks || []).length +
    (db.doIssues || []).length +
    (db.challans || []).length +
    (db.foodDealers || []).length +
    (db.omsDealers || []).length +
    (db.chairmen || []).length +
    (db.fireServices || []).length +
    (db.millers || []).length +
    (db.rates || []).length +
    (db.lsdKhamars || []).length +
    (db.lsdDeliveries || []).length +
    (db.lsdEmptyBags || []).length +
    (db.accounts?.reg1 || []).length +
    (db.accounts?.bills || []).length +
    (db.accounts?.payMaster || []).length +
    (db.accounts?.salary || []).length +
    (db.accounts?.kha || []).length +
    (db.accounts?.mexp || []).length +
    (db.accounts?.notes || []).length +
    (db.accountTransactions || []).length +
    (db.accountBudgets || []).length +
    (db.officialArchives || []).length
  );
}

export async function fetchAllocationFromAppsScript(
  rawAppsScriptUrl: string,
  rawSpreadsheetId: string,
  currentDb?: AllocationDatabase
): Promise<{
  db: AllocationDatabase;
  title: string;
  spreadsheetId: string;
  tabsFound: string[];
  matchedTabNames: string[];
}> {
  const cleanUrl = rawAppsScriptUrl.trim();
  if (!cleanUrl || (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://'))) {
    throw new Error('সঠিক Apps Script Web App URL (https://script.google.com/...) দিন।');
  }
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const res = await callGasAction<{
    title?: string;
    spreadsheetId?: string;
    spreadsheetLocale?: string;
    sheetTitles?: string[];
    tables?: Record<string, unknown[][]>;
  }>(cleanUrl, 'readAllTabs', { spreadsheetId });

  if (!res.ok || !res.data?.tables) {
    throw new Error(
      res.error ||
        'Apps Script থেকে শিট পড়া যায়নি। Code.gs-এ নতুন আপডেট করা কোড বসিয়ে Version: New version দিয়ে Deploy করুন।'
    );
  }

  const tablesMap = res.data.tables || {};
  const sheetTitles = Array.isArray(res.data.sheetTitles)
    ? res.data.sheetTitles
    : Object.keys(tablesMap);
  const sheetTitle = String(res.data.title || 'Google Sheet');
  const resolvedSpreadsheetId = String(res.data.spreadsheetId || spreadsheetId || '');
  const localePreferMdy = isUsSpreadsheetLocale(res.data.spreadsheetLocale);

  const entries: Array<[AllocationRawTabKey, { name: string; aliases: readonly string[] }]> = [
    ...(Object.entries(ALLOC_SHEET_TABS) as Array<
      [keyof typeof ALLOC_SHEET_TABS, (typeof ALLOC_SHEET_TABS)[keyof typeof ALLOC_SHEET_TABS]]
    >),
    ['legacyProjects', LEGACY_COMBINED_PROJECTS_TAB],
  ];

  const rawTables: Partial<Record<AllocationRawTabKey, unknown[][]>> = {};
  const matchedTabs = new Set<AllocationRawTabKey>();
  const matchedTabNames: string[] = [];

  for (const [key, def] of entries) {
    const candidates = findAllMatchingSheetTitlesForWrite(
      sheetTitles,
      def.name,
      def.aliases,
      !isExactOnlyTabKey(key),
      key
    );
    if (candidates.length === 0) continue;

    let chosenName = candidates[0];
    let chosenRows = Array.isArray(tablesMap[chosenName]) ? tablesMap[chosenName] : [];
    if (chosenRows.length <= 1 && candidates.length > 1) {
      for (const altName of candidates.slice(1)) {
        const altRows = Array.isArray(tablesMap[altName]) ? tablesMap[altName] : [];
        if (altRows.length > 1) {
          chosenName = altName;
          chosenRows = altRows;
          break;
        }
      }
    }
    matchedTabs.add(key);
    matchedTabNames.push(chosenName);
    rawTables[key] = chosenRows;
  }

  if (matchedTabs.size === 0 && sheetTitles.length > 0) {
    throw new Error(
      `"${sheetTitle}" শিটে বরাদ্দ/ডিও-এর কাঙ্ক্ষিত ট্যাব পাওয়া যায়নি (পাওয়া ট্যাব: ${sheetTitles.slice(0, 6).join(', ')}).`
    );
  }

  return {
    db: buildAllocationDbFromRawTables(rawTables, matchedTabs, currentDb, localePreferMdy),
    title: sheetTitle,
    spreadsheetId: resolvedSpreadsheetId,
    tabsFound: sheetTitles,
    matchedTabNames,
  };
}

function stableChallanHash(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeDeterministicChallanId(
  prefix: string,
  challanType: ChallanRecord['challanType'],
  challanNo: string,
  challanDate: string,
  dealerName: string,
  category: string,
  rowIndex: number,
  seenIds: Set<string>
): string {
  const nNo = normChallanNo(challanNo);
  const seed = nNo
    ? `${challanType}|${nNo}`
    : `${challanType}|${toIsoDateStr(challanDate)}|${normPersonName(dealerName)}|${category}|${rowIndex}`;
  let candidate = `${prefix}-${stableChallanHash(seed)}`;
  if (!seenIds.has(candidate)) {
    seenIds.add(candidate);
    return candidate;
  }
  let suffix = 1;
  while (seenIds.has(`${candidate}-${suffix}`)) suffix++;
  candidate = `${candidate}-${suffix}`;
  seenIds.add(candidate);
  return candidate;
}

export function deduplicateChallanRecords(challans: ChallanRecord[]): ChallanRecord[] {
  const dedupMap = new Map<string, ChallanRecord>();
  const exactRowSeen = new Map<string, string>();

  const shouldPreferNew = (existing: ChallanRecord, candidate: ChallanRecord): boolean => {
    if ((candidate.depositedAmount > 0) !== (existing.depositedAmount > 0)) {
      return candidate.depositedAmount > 0;
    }
    const existingIso = toIsoDateStr(existing.challanDate) || '9999-99-99';
    const newIso = toIsoDateStr(candidate.challanDate) || '9999-99-99';
    if (newIso !== existingIso) return newIso < existingIso;
    if ((candidate.recordedAmount > 0) !== (existing.recordedAmount > 0)) {
      return candidate.recordedAmount > 0;
    }
    if (Boolean(candidate.allocationQty) !== Boolean(existing.allocationQty)) {
      return Boolean(candidate.allocationQty);
    }
    if (Boolean(candidate.dealerAllocationId) !== Boolean(existing.dealerAllocationId)) {
      return Boolean(candidate.dealerAllocationId);
    }
    if (Boolean(candidate.sourceRowId) !== Boolean(existing.sourceRowId)) {
      return Boolean(candidate.sourceRowId);
    }
    if (candidate.depositedAmount !== existing.depositedAmount) {
      return candidate.depositedAmount > existing.depositedAmount;
    }
    const candNo = String(candidate.challanNo || '').trim();
    const exNo = String(existing.challanNo || '').trim();
    if (candNo.length !== exNo.length) {
      return candNo.length > exNo.length;
    }
    return false;
  };

  const mergeMeta = (winner: ChallanRecord, loser: ChallanRecord): ChallanRecord => {
    const winnerNo = String(winner.challanNo || '').trim();
    const loserNo = String(loser.challanNo || '').trim();
    const preservedNo =
      loserNo.length > winnerNo.length && normChallanNo(loserNo) === normChallanNo(winnerNo)
        ? loserNo
        : winner.challanNo;
    return {
      ...winner,
      sourceRowId: winner.sourceRowId || loser.sourceRowId,
      challanNo: preservedNo,
      challanDate: winner.challanDate || loser.challanDate,
      dealerName: winner.dealerName && winner.dealerName !== '—' ? winner.dealerName : loser.dealerName,
      bankName: winner.bankName || loser.bankName,
      doNo: winner.doNo || loser.doNo,
      doDate: winner.doDate || loser.doDate,
      dealerAllocationId: winner.dealerAllocationId || loser.dealerAllocationId,
      allocationQty: winner.allocationQty || loser.allocationQty,
      recordedAmount: winner.recordedAmount > 0 ? winner.recordedAmount : loser.recordedAmount,
      depositedAmount: winner.depositedAmount > 0 ? winner.depositedAmount : loser.depositedAmount,
      note: winner.note || loser.note,
    };
  };

  for (const c of challans) {
    const nNo = normChallanNo(c.challanNo);
    let dedupKey = nNo ? `${nNo}::${c.challanType}` : `id::${c.id}`;

    if (nNo && c.depositedAmount > 0) {
      const exactKey = `${nNo}::${toIsoDateStr(c.challanDate)}::${round2(c.depositedAmount)}::${normPersonName(c.dealerName)}::${c.category}`;
      const priorKey = exactRowSeen.get(exactKey);
      if (priorKey && priorKey !== dedupKey) {
        dedupKey = priorKey;
      } else {
        exactRowSeen.set(exactKey, dedupKey);
      }
    }

    const existing = dedupMap.get(dedupKey);
    if (!existing) {
      dedupMap.set(dedupKey, c);
    } else if (shouldPreferNew(existing, c)) {
      dedupMap.set(dedupKey, mergeMeta(c, existing));
    } else {
      dedupMap.set(dedupKey, mergeMeta(existing, c));
    }
  }

  return Array.from(dedupMap.values());
}

export function sortChallansCleanly(challans: ChallanRecord[]): ChallanRecord[] {
  return [...challans].sort((a, b) => {
    const da = toIsoDateStr(a.challanDate) || '9999-99-99';
    const dbDate = toIsoDateStr(b.challanDate) || '9999-99-99';
    if (da !== dbDate) return da.localeCompare(dbDate);
    if (a.category !== b.category) return a.category.localeCompare(b.category, 'bn');
    const na = bnToEnDigits(a.challanNo || '');
    const nb = bnToEnDigits(b.challanNo || '');
    const noCmp = na.localeCompare(nb, undefined, { numeric: true });
    if (noCmp !== 0) return noCmp;
    if (a.challanType !== b.challanType) {
      return a.challanType === 'মূল চালান' ? -1 : 1;
    }
    return (a.dealerName || '').localeCompare(b.dealerName || '', 'bn');
  });
}

export function recoverMissingChallansFromDOs(db: AllocationDatabase): {
  db: AllocationDatabase;
  recoveredCount: number;
  duplicatesRemoved: number;
} {
  const beforeLen = db.challans.length;
  const deduped = deduplicateChallanRecords(db.challans);
  const duplicatesRemoved = Math.max(0, beforeLen - deduped.length);

  const existingKeys = new Set<string>();
  for (const c of deduped) {
    const nNo = normChallanNo(c.challanNo);
    if (nNo) existingKeys.add(`${nNo}::${c.challanType}`);
  }

  const rateMap = new Map(db.rates.map((r) => [r.category, r]));
  const recovered: ChallanRecord[] = [];
  const seenIds = new Set(deduped.map((c) => c.id));

  db.doIssues.forEach((d, idx) => {
    const rateRec = rateMap.get(d.category);
    const unitPrice = rateRec?.unitPrice || (d.category === 'খাদ্য বান্ধব' ? 13000 : 0);
    const taxRate = rateRec?.taxRate || (d.category === 'খাদ্য বান্ধব' ? 200 : 0);

    const mainNo = String(d.challanNo || '').trim();
    const mainNorm = normChallanNo(mainNo);
    if (mainNorm && !existingKeys.has(`${mainNorm}::মূল চালান`)) {
      existingKeys.add(`${mainNorm}::মূল চালান`);
      const cDate = d.challanDate || d.issueDate || '';
      const recAmt =
        d.requiredAmount && d.requiredAmount > 0
          ? d.requiredAmount
          : round2((d.allocationQty || 0) * unitPrice);
      const depAmt = d.challanAmount && d.challanAmount > 0 ? d.challanAmount : recAmt;
      recovered.push({
        id: makeDeterministicChallanId(
          'ch-rec-m',
          'মূল চালান',
          mainNo,
          cDate,
          d.recipientName,
          d.category,
          idx,
          seenIds
        ),
        challanNo: mainNo,
        challanDate: cDate,
        category: d.category,
        dealerName: d.recipientName,
        dealerAllocationId: d.dealerAllocationId,
        challanType: 'মূল চালান',
        bankName: '',
        doNo: d.doNo,
        doDate: d.issueDate,
        allocationQty: d.allocationQty > 0 ? roundByGrain(d.allocationQty, d.category) : undefined,
        recordedAmount: round2(recAmt),
        depositedAmount: round2(depAmt),
        note: 'ডিও রেকর্ড থেকে পুনরুদ্ধার',
        createdAt: d.createdAt || (cDate ? `${cDate}T00:00:00.000Z` : '2025-01-01T00:00:00.000Z'),
      });
    }

    const taxNo = String(d.taxChallanNo || '').trim();
    const taxNorm = normChallanNo(taxNo);
    if (taxNorm && !existingKeys.has(`${taxNorm}::আয়কর চালান`)) {
      existingKeys.add(`${taxNorm}::আয়কর চালান`);
      const tDate = d.taxChallanDate || d.challanDate || d.issueDate || '';
      const recTax =
        d.requiredTaxAmount && d.requiredTaxAmount > 0
          ? d.requiredTaxAmount
          : round2((d.allocationQty || 0) * taxRate);
      const depTax = d.taxChallanAmount && d.taxChallanAmount > 0 ? d.taxChallanAmount : recTax;
      recovered.push({
        id: makeDeterministicChallanId(
          'ch-rec-t',
          'আয়কর চালান',
          taxNo,
          tDate,
          d.recipientName,
          d.category,
          idx,
          seenIds
        ),
        challanNo: taxNo,
        challanDate: tDate,
        category: d.category,
        dealerName: d.recipientName,
        dealerAllocationId: d.dealerAllocationId,
        challanType: 'আয়কর চালান',
        bankName: '',
        doNo: d.doNo,
        doDate: d.issueDate,
        allocationQty: d.allocationQty > 0 ? roundByGrain(d.allocationQty, d.category) : undefined,
        recordedAmount: round2(recTax),
        depositedAmount: round2(depTax),
        note: 'ডিও রেকর্ড থেকে পুনরুদ্ধার',
        createdAt: d.createdAt || (tDate ? `${tDate}T00:00:00.000Z` : '2025-01-01T00:00:00.000Z'),
      });
    }
  });

  const merged = sortChallansCleanly(deduplicateChallanRecords([...deduped, ...recovered]));
  const nextDb = reconcileChallansAndDOs({
    ...db,
    challans: merged,
  });

  return {
    db: nextDb,
    recoveredCount: recovered.length,
    duplicatesRemoved,
  };
}

function splitDelimitedLine(line: string, preferTab: boolean): string[] {
  if (preferTab) {
    return line.split('\t').map((c) => c.trim());
  }
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function parsePastedChallanTableText(rawText: string): ChallanRecord[] {
  const clean = String(rawText || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = clean
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const preferTab = lines.some((l) => l.includes('\t'));
  const grid = lines.map((l) => splitDelimitedLine(l, preferTab));

  const firstRowTokens = (grid[0] || []).map((cell) => normColKey(cell));
  const challanHeaderHintTokens = [
    'challanno', 'mainchallanno', 'taxchallanno', 'challandate', 'dealername', 'dealer',
    'category', 'challantype', 'depositedamount', 'recordedamount', 'dono', 'bankname',
    'চালাননং', 'চালাননম্বর', 'চালানেরতারিখ', 'ডিলারেরনাম', 'ডিলার', 'খাত', 'জমাকৃতটাকা', 'ব্যাংক',
  ];
  const looksLikeHeader = firstRowTokens.some((tok) =>
    challanHeaderHintTokens.some((h) => tok === h || tok.includes(h))
  );

  if (looksLikeHeader) {
    return parseChallanRowsFromTable(grid);
  }

  // No header pasted (e.g., raw rows copied from Google Sheet Version History):
  // Default Challan tab column order: challanNo, challanDate, category, dealerName, challanType, bankName, doNo, recordedAmount, depositedAmount, note, createdAt, dealerAllocationId, doDate, allocationQty, id
  const defaultHeaders = [...ALLOC_SHEET_TABS.challans.headers];
  const withDefaultHeaders = parseChallanRowsFromTable([defaultHeaders, ...grid]);
  if (withDefaultHeaders.length > 0 && withDefaultHeaders.some((c) => c.challanNo || c.depositedAmount > 0)) {
    return withDefaultHeaders;
  }

  // Fallback smart inference per row when pasted columns are in a custom order
  const inferred: ChallanRecord[] = [];
  const seenIds = new Set<string>();
  grid.forEach((cells, idx) => {
    const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
    if (nonEmpty.length === 0) return;
    let dateVal = '';
    let categoryVal: AllocationCategory | '' = '';
    let typeVal: ChallanRecord['challanType'] = 'মূল চালান';
    const numericCells: number[] = [];
    const textCandidates: string[] = [];

    for (const cell of nonEmpty) {
      const parsedDate = parseDateStr(cell);
      if (!dateVal && /^\d{4}-\d{2}-\d{2}$/.test(parsedDate)) {
        dateVal = parsedDate;
        continue;
      }
      if (cell.includes('আয়কর') || cell.toLowerCase().includes('tax')) {
        typeVal = 'আয়কর চালান';
        continue;
      }
      if (cell.includes('মূল চালান')) {
        typeVal = 'মূল চালান';
        continue;
      }
      const catGuess = normalizeCategoryName(cell);
      if (!categoryVal && (cell.includes('খাদ্য') || cell.includes('ওএমএস') || cell.includes('ইপি') || cell.includes('ভিজিএফ') || cell.includes('কাবিখা') || cell.includes('জি আর') || cell.includes('ভিডাব্লিউ'))) {
        categoryVal = catGuess;
        continue;
      }
      const cleanedNum = Number(bnToEnDigits(cell).replace(/[,৳\s]/g, ''));
      if (/^[\d০-৯.,]+$/.test(cell.replace(/[,৳\s]/g, '')) && Number.isFinite(cleanedNum)) {
        numericCells.push(cleanedNum);
      } else {
        textCandidates.push(cell);
      }
    }

    const challanNo =
      textCandidates.find((t) => /[\d০-৯]/.test(t) && t.length <= 24) ||
      (numericCells.length > 0 && Number.isInteger(numericCells[0]) && numericCells[0] > 0 && numericCells[0] < 100000000 && numericCells.length > 1
        ? String(numericCells.shift()!)
        : '');
    const dealerName = textCandidates.find((t) => t !== challanNo) || '';
    const amountNums = numericCells.filter((n) => n >= 100);
    const depositedAmount = amountNums.length > 0 ? round2(amountNums[amountNums.length - 1]) : 0;
    const recordedAmount = amountNums.length > 1 ? round2(amountNums[0]) : depositedAmount;

    if (!normChallanNo(challanNo) && depositedAmount <= 0) return;

    inferred.push({
      id: makeDeterministicChallanId(
        'ch-paste',
        typeVal,
        challanNo,
        dateVal,
        dealerName,
        categoryVal || 'খাদ্য বান্ধব',
        idx,
        seenIds
      ),
      challanNo,
      challanDate: dateVal,
      category: categoryVal || 'খাদ্য বান্ধব',
      dealerName,
      challanType: typeVal,
      bankName: '',
      doNo: '',
      recordedAmount,
      depositedAmount,
      note: 'পেস্ট থেকে পুনরুদ্ধার',
      createdAt: dateVal ? `${dateVal}T00:00:00.000Z` : '2025-01-01T00:00:00.000Z',
    });
  });

  return deduplicateChallanRecords(inferred);
}

export function parseChallanRowsFromTable(
  rows: unknown[][],
  workbookPreferMdy: boolean | DateOrderPref = false
): ChallanRecord[] {
  const challanRows = mapRowsByHeader(rows);
  const challanProfile = detectTableDateProfile(rows, workbookPreferMdy);
  const doDatePref = resolveColDatePref(challanProfile, ['DO_Date', 'doDate', 'ডিও তারিখ']);
  const fallbackDatePref = resolveColDatePref(challanProfile, ['date', 'Date', 'entryDate', 'timestamp', 'তারিখ']);
  const mainDatePref = resolveColDatePref(challanProfile, ['Challan_Date', 'challanDate', 'mainChallanDate', 'চালানের তারিখ', 'জমার তারিখ']);
  const taxDatePref = resolveColDatePref(challanProfile, [
    'Tax_Challan_Date', 'taxChallanDate', 'IncomeTaxDate', 'incomeTaxDate', 'income_tax_date',
    'আয়কর তারিখ', 'আয়কর তারিখ', 'আয়কর চালানের তারিখ', 'আয়কর চালানের তারিখ',
  ]);
  const out: ChallanRecord[] = [];
  const seenIds = new Set<string>();
  const normBnNfc = (v: string) =>
    bnToEnDigits(v).normalize('NFC').replace(/\u09AF\u09BC/g, '\u09DF');

  challanRows.forEach((r, i) => {
    const note = pickField(r, ['Note', 'note', 'remarks', 'comment', 'মন্তব্য']).normalize('NFC');
    const rawDealerName = pickField(r, [
      'Dealer_Name', 'dealerName', 'dealer', 'Dealer',
      'Recipient_Name', 'recipientName', 'recipient', 'partyName', 'party', 'name',
      'ডিলার', 'ডিলারের নাম', 'প্রাপক', 'প্রাপকের নাম', 'প্রতিষ্ঠান', 'নাম',
    ]).normalize('NFC');
    const commentPartyMatch = note.match(/প্রদানকারী\s*[:ঃ]\s*([^|\n]+)/);
    const fireStationMatch =
      !rawDealerName && !commentPartyMatch && isFireServiceLabel(note)
        ? note.match(/^([^|\n]+?\b(?:fire\s*(?:service|station)|ফায়ার\s*সার্ভিস|ফায়ার\s*সার্ভিস)(?:\s*(?:ও|and)?\s*(?:সিভিল\s*ডিফেন্স|civil\s*defen[cs]e))?)/i)
        : null;
    const dealerName =
      rawDealerName ||
      (commentPartyMatch ? commentPartyMatch[1].trim() : '') ||
      (fireStationMatch ? fireStationMatch[1].trim() : '');
    const dealerAllocationId = pickField(r, [
      'dealerAllocationId', 'dealer_allocation_id', 'suballocationId', 'allocationId',
    ]);
    const deptValues = Array.isArray(r.__list_department)
      ? (r.__list_department as string[]).map((d) => normBnNfc(d).toLowerCase())
      : [normBnNfc(pickField(r, ['department', 'dept', 'দপ্তর'])).toLowerCase()].filter(Boolean);
    const deptJoined = deptValues.join(' | ');

    const baseCategory = normalizeCategoryName(
      pickField(r, CATEGORY_FIELD_KEYS),
      `${dealerName} ${note}`
    );
    const bankName = pickField(r, ['Bank_Name', 'bankName', 'bank', 'Bank', 'branch', 'ব্যাংক', 'ব্যাংকের নাম', 'ব্যাংক ও শাখা']);
    const doNo = pickField(r, ['DO_No', 'doNo', 'doNumber', 'ডিও নং', 'ডিও নম্বর', 'ডিও']);
    const doDate = parseDateStr(
      pickField(r, ['DO_Date', 'doDate', 'ডিও তারিখ']),
      doDatePref
    ) || undefined;

    const mainNo = pickField(r, [
      'Challan_No', 'challanNo', 'Challan Number', 'ChallanNumber', 'Challan',
      'Main_Challan_No', 'mainChallanNo', 'trxId', 'voucherNo',
      'চালান নং', 'চালান নম্বর', 'চালান', 'মূল চালান নং', 'মূল চালান', 'ট্রেজারি চালান নং',
    ]);
    const taxNoExplicit = pickField(r, [
      'Tax_Challan_No', 'taxChallanNo', 'IncomeTaxChallanNo', 'incomeTaxChallanNo',
      'আয়কর চালান নং', 'আয়কর চালান নং', 'আয়কর চালান', 'আয়কর চালান', 'ভ্যাট/আয়কর চালান', 'ট্যাক্স চালান',
    ]);

    const fallbackDate = parseDateStr(
      pickField(r, ['date', 'Date', 'entryDate', 'timestamp', 'তারিখ']),
      fallbackDatePref
    );
    const mainDate =
      parseDateStr(
        pickField(r, ['Challan_Date', 'challanDate', 'mainChallanDate', 'চালানের তারিখ', 'জমার তারিখ']),
        mainDatePref
      ) || fallbackDate;
    const taxDate =
      parseDateStr(
        pickField(r, [
          'Tax_Challan_Date', 'taxChallanDate', 'IncomeTaxDate', 'incomeTaxDate', 'income_tax_date',
          'আয়কর তারিখ', 'আয়কর তারিখ', 'আয়কর চালানের তারিখ', 'আয়কর চালানের তারিখ',
        ]),
        taxDatePref
      ) || mainDate;

    const rawCreatedAt = pickField(r, ['Created_At', 'createdAt', 'timestamp']);
    const stableCreatedAt = rawCreatedAt || (mainDate ? `${mainDate}T00:00:00.000Z` : '2025-01-01T00:00:00.000Z');

    const rawType = pickField(r, ['Challan_Type', 'challanType', 'type', 'Type', 'kind', 'ধরন', 'চালানের ধরন']);
    const rate = pickNum(r, ['rate', 'unitPrice', 'দর']);
    let qty = pickNum(r, ['quantity', 'qty', 'allocationQty', 'পরিমাণ']);
    if (qty <= 0 && note) {
      const noteBnEn = normBnNfc(note);
      const mtMatch = noteBnEn.match(/(\d+(?:\.\d+)?)\s*(?:MT\b|Metric\s*Ton|মে\.?\s*টন|মেট্রিক\s*টন)/i);
      if (mtMatch) qty = parseNum(mtMatch[1]);
    }

    const recMainRaw = pickNum(r, [
      'Recorded_Amount', 'recordedAmount', 'requiredAmount', 'payableAmount', 'targetAmount',
      'রেকর্ড অনুযায়ী টাকা', 'রেকর্ড অনুযায়ী টাকা', 'রেকর্ড টাকা', 'রেকর্ড', 'ধার্যকৃত টাকা', 'প্রদেয় টাকা', 'প্রদেয় টাকা',
    ]);
    // Only trust rate * qty when rate is a genuine per-MT rate (500..80000); ignore per-KG (e.g. 13) or mistyped total amounts in rate column
    const recMain =
      recMainRaw > 0
        ? recMainRaw
        : rate >= 500 && rate <= 80000 && qty > 0
          ? round2(rate * qty)
          : 0;

    const depMain = pickNum(r, [
      'Deposited_Amount', 'depositedAmount', 'paidAmount', 'depositAmount', 'challanAmount',
      'amount', 'Amount', 'totalAmount', 'মূল চালান টাকা', 'জমাকৃত টাকা', 'জমার পরিমাণ', 'জমা', 'মোট টাকা', 'টাকা',
    ]);

    const recTax = pickNum(r, [
      'Required_Tax_Amount', 'requiredTaxAmount', 'recordedTaxAmount', 'রেকর্ড আয়কর', 'রেকর্ড আয়কর',
    ]);
    const depTax = pickNum(r, [
      'Tax_Challan_Amount', 'taxChallanAmount', 'IncomeTaxAmount', 'incomeTaxAmount', 'income_tax_amount',
      'taxAmount', 'depositedTaxAmount', 'আয়কর টাকা', 'আয়কর টাকা', 'আয়করের পরিমাণ', 'আয়করের পরিমাণ',
    ]);

    const parsedQty = qty > 0 ? roundByGrain(qty, baseCategory) : undefined;
    const rawRowId = pickField(r, ['ID', 'id']);
    const baseRowId = rawRowId ? rawRowId.replace(/-(TAX|MAIN)$/i, '').trim() : '';

    // Case A: Row has BOTH explicit main + tax challan columns -> parse cleanly into paired records referencing same base sourceRowId
    if ((taxNoExplicit || depTax > 0) && (mainNo || depMain > 0)) {
      if (mainNo || dealerName || dealerAllocationId) {
        const mId = rawRowId
          ? makeUniqueId(rawRowId, 'ch-ext-m', i, seenIds)
          : makeDeterministicChallanId('ch-ext-m', 'মূল চালান', mainNo, mainDate, dealerName, baseCategory, i, seenIds);
        out.push({
          id: mId,
          sourceRowId: baseRowId || undefined,
          challanNo: mainNo,
          challanDate: mainDate,
          category: baseCategory,
          dealerName,
          dealerAllocationId: dealerAllocationId || undefined,
          challanType: 'মূল চালান',
          bankName,
          doNo,
          doDate,
          allocationQty: parsedQty,
          recordedAmount: recMain,
          depositedAmount: depMain,
          note,
          createdAt: stableCreatedAt,
        });
      }
      const sameAsMainNo =
        Boolean(mainNo) && Boolean(taxNoExplicit) && normChallanNo(taxNoExplicit) === normChallanNo(mainNo);
      if (taxNoExplicit && (!sameAsMainNo || depTax > 0)) {
        const tId = baseRowId
          ? makeUniqueId(`${baseRowId}-TAX`, 'ch-ext-t', i, seenIds)
          : makeDeterministicChallanId(
              'ch-ext-t',
              'আয়কর চালান',
              taxNoExplicit,
              taxDate,
              dealerName,
              baseCategory,
              i,
              seenIds
            );
        out.push({
          id: tId,
          sourceRowId: baseRowId || undefined,
          challanNo: taxNoExplicit,
          challanDate: taxDate,
          category: baseCategory,
          dealerName,
          dealerAllocationId: dealerAllocationId || undefined,
          challanType: 'আয়কর চালান',
          bankName,
          doNo,
          doDate,
          allocationQty: parsedQty,
          recordedAmount: recTax,
          depositedAmount: depTax,
          note,
          createdAt: stableCreatedAt,
        });
      }
      return;
    }

    // Case B: Single challan per row (e.g. July split Main vs -TAX rows, EP rows, or app-exported Challan rows)
    const finalNo = mainNo || taxNoExplicit;
    if (!finalNo && !dealerName && !dealerAllocationId) return;
    if (!finalNo && depMain <= 0 && depTax <= 0 && recMain <= 0 && recTax <= 0) return;
    if (!finalNo && /^(মোট|সর্বমোট|total|grand\s*total)$/i.test(dealerName.trim())) return;

    const rawTypeNfc = normBnNfc(rawType).toLowerCase();
    const isExplicitTaxTypeCol =
      rawTypeNfc.includes('আয়কর') ||
      rawTypeNfc.includes('tax') ||
      rawTypeNfc.includes('vat') ||
      rawTypeNfc.includes('ভ্যাট');
    const deptHasTaxZone = deptJoined.includes('কর অঞ্চল') || deptJoined.includes('tax');
    const isTax =
      isExplicitTaxTypeCol ||
      /-tax$/i.test(rawRowId.trim()) ||
      (!Boolean(mainNo) && !(depMain > 0) && (Boolean(taxNoExplicit) || depTax > 0 || deptHasTaxZone));

    const cType: ChallanRecord['challanType'] = isTax ? 'আয়কর চালান' : 'মূল চালান';
    const cDate = isTax ? taxDate : mainDate;
    const cId = rawRowId
      ? makeUniqueId(rawRowId, 'ch-ext', i, seenIds)
      : makeDeterministicChallanId('ch-ext', cType, finalNo, cDate, dealerName, baseCategory, i, seenIds);

    out.push({
      id: cId,
      sourceRowId: baseRowId || undefined,
      challanNo: finalNo,
      challanDate: cDate,
      category: baseCategory,
      dealerName,
      dealerAllocationId: dealerAllocationId || undefined,
      challanType: cType,
      bankName,
      doNo,
      doDate,
      allocationQty: parsedQty,
      // Never use main rate*qty (recMain) as recordedAmount for an income tax challan
      recordedAmount: isTax ? recTax : recMain,
      depositedAmount: isTax ? depTax || depMain : depMain,
      note,
      createdAt: stableCreatedAt,
    });
  });

  // Inherit dealerName, dealerAllocationId, allocationQty, and challanDate between split Main & -TAX rows sharing baseRowId (e.g. CHL-xxx & CHL-xxx-TAX)
  const pairInfoByBase = new Map<
    string,
    { dealerName?: string; dealerAllocationId?: string; allocationQty?: number; challanDate?: string }
  >();
  for (const rec of out) {
    const base = (rec.sourceRowId || '').trim();
    if (!base) continue;
    const info = pairInfoByBase.get(base) || {};
    if ((!info.dealerName || info.dealerName === '—') && rec.dealerName && rec.dealerName !== '—') {
      info.dealerName = rec.dealerName;
    }
    if (!info.dealerAllocationId && rec.dealerAllocationId) {
      info.dealerAllocationId = rec.dealerAllocationId;
    }
    if ((!info.allocationQty || info.allocationQty <= 0) && rec.allocationQty && rec.allocationQty > 0) {
      info.allocationQty = rec.allocationQty;
    }
    if (!info.challanDate && rec.challanDate) {
      info.challanDate = rec.challanDate;
    }
    pairInfoByBase.set(base, info);
  }
  const pairedOut = out.map((rec) => {
    const base = (rec.sourceRowId || '').trim();
    const info = base ? pairInfoByBase.get(base) : undefined;
    if (!info) return rec;
    return {
      ...rec,
      dealerName:
        rec.dealerName && rec.dealerName !== '—' ? rec.dealerName : info.dealerName || rec.dealerName,
      dealerAllocationId: rec.dealerAllocationId || info.dealerAllocationId,
      allocationQty:
        rec.allocationQty && rec.allocationQty > 0 ? rec.allocationQty : info.allocationQty,
      challanDate: rec.challanDate || info.challanDate || '',
    };
  });

  return deduplicateChallanRecords(pairedOut);
}

export async function fetchExternalChallansFromSheet(
  rawSpreadsheetId: string,
  accessToken?: string | null,
  fallbackAppsScriptUrl?: string | null
): Promise<{ challans: ChallanRecord[]; title: string; tabUsed?: string }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) throw new Error('চালান Google Sheet ID বা লিংক দিন।');

  const tryReadChallansViaGas = async (): Promise<{
    challans: ChallanRecord[];
    title: string;
    tabUsed?: string;
  } | null> => {
    const gasUrl = String(fallbackAppsScriptUrl || '').trim();
    if (!gasUrl) return null;
    try {
      const res = await callGasAction<{
        title?: string;
        spreadsheetLocale?: string;
        sheetTitles?: string[];
        tables?: Record<string, unknown[][]>;
      }>(gasUrl, 'readAllTabs', { spreadsheetId });
      if (!res.ok || !res.data?.tables) return null;
      const tablesMap = res.data.tables || {};
      const sheetTitles = Array.isArray(res.data.sheetTitles)
        ? res.data.sheetTitles
        : Object.keys(tablesMap);
      const title = String(res.data.title || spreadsheetId);
      const localeMdy = isUsSpreadsheetLocale(res.data.spreadsheetLocale);
      const primaryMatch = findMatchingSheetTitle(
        sheetTitles,
        ALLOC_SHEET_TABS.challans.name,
        ALLOC_SHEET_TABS.challans.aliases
      );
      const candidates = primaryMatch
        ? [primaryMatch, ...sheetTitles.filter((t) => t !== primaryMatch)]
        : sheetTitles;
      for (const tab of candidates.slice(0, 6)) {
        const rows = Array.isArray(tablesMap[tab]) ? tablesMap[tab] : [];
        const parsed = parseChallanRowsFromTable(rows, localeMdy);
        if (parsed.length > 0) {
          return { challans: parsed, title, tabUsed: tab };
        }
      }
      return { challans: [], title };
    } catch {
      return null;
    }
  };

  if (accessToken) {
    try {
      const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
      const primaryMatch = findMatchingSheetTitle(
        meta.sheetTitles,
        ALLOC_SHEET_TABS.challans.name,
        ALLOC_SHEET_TABS.challans.aliases
      );
      const candidates = primaryMatch
        ? [primaryMatch, ...meta.sheetTitles.filter((t) => t !== primaryMatch)]
        : meta.sheetTitles;

      for (const tab of candidates.slice(0, 6)) {
        const escaped = tab.replace(/'/g, "''");
        const resp = await googleFetch<{ valueRanges?: Array<{ values?: unknown[][] }> }>(
          `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?ranges=${encodeURIComponent(`'${escaped}'!A1:ZZ`)}&majorDimension=ROWS&valueRenderOption=UNFORMATTED_VALUE`,
          accessToken
        );
        const parsed = parseChallanRowsFromTable(
          resp.valueRanges?.[0]?.values || [],
          isUsSpreadsheetLocale(meta.locale)
        );
        if (parsed.length > 0) {
          return { challans: parsed, title: meta.title, tabUsed: tab };
        }
      }
      return { challans: [], title: meta.title };
    } catch (oauthErr) {
      const viaGas = await tryReadChallansViaGas();
      if (viaGas) return viaGas;
      throw oauthErr;
    }
  }

  try {
    const { meta, gidMap } = await getPublicSpreadsheetMetadata(spreadsheetId);
    const primaryMatch = findMatchingSheetTitle(
      meta.sheetTitles,
      ALLOC_SHEET_TABS.challans.name,
      ALLOC_SHEET_TABS.challans.aliases
    );
    const candidates =
      meta.sheetTitles.length > 0
        ? primaryMatch
          ? [primaryMatch, ...meta.sheetTitles.filter((t) => t !== primaryMatch)]
          : meta.sheetTitles
        : [ALLOC_SHEET_TABS.challans.name, 'Challan', 'Sheet1', 'Form Responses 1'];

    for (const tab of candidates.slice(0, 6)) {
      const rows = await fetchPublicCsvSheet(spreadsheetId, gidMap[tab], tab);
      const parsed = parseChallanRowsFromTable(rows, isUsSpreadsheetLocale(meta.locale));
      if (parsed.length > 0) {
        return { challans: parsed, title: meta.title, tabUsed: tab };
      }
    }
    return { challans: [], title: meta.title };
  } catch (pubErr) {
    const viaGas = await tryReadChallansViaGas();
    if (viaGas) return viaGas;
    throw pubErr;
  }
}

export async function fetchExternalChallansFromAppsScript(
  rawUrl: string
): Promise<{ challans: ChallanRecord[]; sourceUrl: string }> {
  const url = rawUrl.trim();
  if (!url) throw new Error('চালান ওয়েব অ্যাপ URL দিন।');

  const isNativeOrLocal =
    typeof window !== 'undefined' &&
    window.location.protocol === 'file:';

  let json: unknown = null;
  if (!isNativeOrLocal) {
    const resp = await fetch('/api/gas-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, action: 'getAppData' }),
    });
    const body = (await resp.json()) as { ok?: boolean; data?: unknown; error?: string };
    if (!body?.ok) {
      throw new Error(body?.error || 'চালান Apps Script থেকে ডেটা পাওয়া যায়নি।');
    }
    json = body.data;
  } else {
    const u = new URL(url);
    u.searchParams.set('api', '1');
    u.searchParams.set('action', 'getAppData');
    const resp = await fetch(u.toString());
    json = await resp.json();
  }

  const root = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const rawList = Array.isArray(json)
    ? json
    : Array.isArray(root.challans)
      ? root.challans
      : Array.isArray(root.data)
        ? root.data
        : Array.isArray(root.rows)
          ? root.rows
          : [];

  if (rawList.length === 0) {
    return { challans: [], sourceUrl: url };
  }

  let table: unknown[][];
  if (Array.isArray(rawList[0])) {
    table = rawList as unknown[][];
  } else {
    const firstObj = rawList[0] as Record<string, unknown>;
    const headers = Object.keys(firstObj);
    table = [
      headers,
      ...rawList.map((item) => {
        const obj = (item || {}) as Record<string, unknown>;
        return headers.map((h) => obj[h] ?? '');
      }),
    ];
  }

  return {
    challans: parseChallanRowsFromTable(table),
    sourceUrl: url,
  };
}

export async function fetchAllocationFromOAuthSheet(
  accessToken: string,
  rawSpreadsheetId: string,
  currentDb?: AllocationDatabase
): Promise<{ db: AllocationDatabase; title: string; tabsFound: string[]; matchedTabNames: string[] }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) throw new Error('Google Sheet ID বা লিংক দিন।');

  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const entries: Array<[AllocationRawTabKey, { name: string; aliases: readonly string[] }]> = [
    ...(Object.entries(ALLOC_SHEET_TABS) as Array<
      [keyof typeof ALLOC_SHEET_TABS, (typeof ALLOC_SHEET_TABS)[keyof typeof ALLOC_SHEET_TABS]]
    >),
    ['legacyProjects', LEGACY_COMBINED_PROJECTS_TAB],
  ];

  const matchedCandidatesMap = new Map<AllocationRawTabKey, string[]>();
  const matchedTabs = new Set<AllocationRawTabKey>();
  const matchedTabNames: string[] = [];
  const ranges: string[] = [];
  const rangeRefs: Array<{ key: AllocationRawTabKey; title: string }> = [];
  for (const [key, def] of entries) {
    const candidates = findAllMatchingSheetTitlesForWrite(
      meta.sheetTitles,
      def.name,
      def.aliases,
      !isExactOnlyTabKey(key),
      key
    );
    if (candidates.length > 0) {
      matchedCandidatesMap.set(key, candidates);
      matchedTabs.add(key);
      matchedTabNames.push(candidates[0]);
      for (const cand of candidates.slice(0, 2)) {
        const escaped = cand.replace(/'/g, "''");
        ranges.push(`'${escaped}'!A1:ZZ`);
        rangeRefs.push({ key, title: cand });
      }
    }
  }

  if (matchedTabs.size === 0 && meta.sheetTitles.length > 0) {
    throw new Error(
      `"${meta.title}" শিটে বরাদ্দ/ডিও-এর কাঙ্ক্ষিত ট্যাব পাওয়া যায়নি (পাওয়া ট্যাব: ${meta.sheetTitles.slice(0, 6).join(', ')}).`
    );
  }

  const rawTables: Partial<Record<AllocationRawTabKey, unknown[][]>> = {};
  if (ranges.length > 0) {
    const params = new URLSearchParams();
    ranges.forEach((r) => params.append('ranges', r));
    params.set('majorDimension', 'ROWS');
    params.set('valueRenderOption', 'UNFORMATTED_VALUE');
    const resp = await googleFetch<{ valueRanges?: Array<{ values?: unknown[][] }> }>(
      `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
      accessToken
    );
    const byKey = new Map<AllocationRawTabKey, Array<{ title: string; values: unknown[][] }>>();
    (resp.valueRanges || []).forEach((vr, idx) => {
      const ref = rangeRefs[idx];
      if (!ref) return;
      const list = byKey.get(ref.key) || [];
      list.push({ title: ref.title, values: vr.values || [] });
      byKey.set(ref.key, list);
    });
    for (const [key, list] of byKey.entries()) {
      const primaryEntry = list[0];
      if (!primaryEntry) continue;
      if (primaryEntry.values.length <= 1 && list.length > 1 && list[1].values.length > 1) {
        rawTables[key] = list[1].values;
        const idx = matchedTabNames.indexOf(primaryEntry.title);
        if (idx >= 0) matchedTabNames[idx] = list[1].title;
      } else {
        rawTables[key] = primaryEntry.values;
      }
    }
  }

  return {
    db: buildAllocationDbFromRawTables(
      rawTables,
      matchedTabs,
      currentDb,
      isUsSpreadsheetLocale(meta.locale)
    ),
    title: meta.title,
    tabsFound: meta.sheetTitles,
    matchedTabNames,
  };
}

export async function createNewMainAllocationSpreadsheet(
  accessToken: string,
  title = 'খাদ্যশস্য বরাদ্দ, এলএসডি ও অর্থ হিসাব (মূল শিট)'
): Promise<{ spreadsheetId: string; title: string }> {
  const resp = await googleFetch<{
    spreadsheetId?: string;
    properties?: { title?: string };
  }>(`${SHEETS_API_BASE}`, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: title.trim() || 'খাদ্যশস্য বরাদ্দ, এলএসডি ও অর্থ হিসাব',
        locale: 'en_US',
        timeZone: 'Asia/Dhaka',
      },
      sheets: [
        { properties: { title: ALLOC_SHEET_TABS.ministry.name } },
        { properties: { title: ALLOC_SHEET_TABS.lsdKhamars.name } },
        { properties: { title: ALLOC_SHEET_TABS.lsdDeliveries.name } },
      ],
    }),
  });
  const spreadsheetId = extractSpreadsheetId(resp.spreadsheetId || '');
  if (!spreadsheetId) {
    throw new Error('নতুন Google Sheet তৈরি করা যায়নি।');
  }
  return {
    spreadsheetId,
    title: resp.properties?.title || title,
  };
}

export async function autoDetectAllocationSpreadsheets(accessToken: string): Promise<{
  files: DriveSpreadsheetFile[];
  main?: { file: DriveSpreadsheetFile; meta: SpreadsheetMetadata };
  challan?: { file: DriveSpreadsheetFile; meta: SpreadsheetMetadata };
}> {
  const files = await listUserSpreadsheets(accessToken);
  let main: { file: DriveSpreadsheetFile; meta: SpreadsheetMetadata } | undefined;
  let challan: { file: DriveSpreadsheetFile; meta: SpreadsheetMetadata } | undefined;

  for (let i = 0; i < files.length; i += 5) {
    const chunk = files.slice(i, i + 5);
    const metas = await Promise.all(
      chunk.map(async (file) => {
        try {
          const meta = await getSpreadsheetMetadata(accessToken, file.id);
          return { file, meta };
        } catch {
          return null;
        }
      })
    );
    for (const item of metas) {
      if (!item) continue;
      const titles = item.meta.sheetTitles;
      const hasMin = Boolean(findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.ministry.name, ALLOC_SHEET_TABS.ministry.aliases));
      const hasSub = Boolean(findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.dealerSub.name, ALLOC_SHEET_TABS.dealerSub.aliases));
      const hasDo = Boolean(findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.doIssue.name, ALLOC_SHEET_TABS.doIssue.aliases));
      const hasLsd = Boolean(
        findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.lsdKhamars.name, ALLOC_SHEET_TABS.lsdKhamars.aliases) ||
          findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.lsdDeliveries.name, ALLOC_SHEET_TABS.lsdDeliveries.aliases)
      );
      const hasSettings = Boolean(
        findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.settings.name, ALLOC_SHEET_TABS.settings.aliases)
      );
      const hasAccounts = Boolean(
        findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.accountsReg1.name, ALLOC_SHEET_TABS.accountsReg1.aliases) ||
          findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.accountsBills.name, ALLOC_SHEET_TABS.accountsBills.aliases)
      );
      const hasChallan = Boolean(findMatchingSheetTitle(titles, ALLOC_SHEET_TABS.challans.name, ALLOC_SHEET_TABS.challans.aliases));
      const looksChallanOnly = hasChallan && !hasMin && !hasSub && !hasDo && !hasLsd;
      const isExternalSourceSheet = item.file.id === SOURCE_DATA_SPREADSHEET_ID;

      if (!main && !isExternalSourceSheet && (hasMin || hasSub || hasDo || hasLsd || hasAccounts || (hasSettings && hasChallan))) {
        main = item;
      }
      if (!challan && !isExternalSourceSheet && (looksChallanOnly || (hasChallan && item.file.id !== main?.file.id))) {
        challan = item;
      }
    }
    if (main && challan) break;
  }

  return { files, main, challan };
}

const OLD_APP_ID_FIRST_HEADERS: Partial<Record<AllocationTabKey, string[]>> = {
  ministry: ['id', 'category', 'memoNo', 'memoDate', 'allocationQty', 'grain', 'phase', 'comment', 'createdAt'],
  dc: ['id', 'category', 'ministryMemo', 'dcMemo', 'dcDate', 'allocationQty', 'createdAt'],
  dealerSub: ['id', 'category', 'sourceMemo', 'unoMemo', 'date', 'dealerName', 'unionName', 'salesCenter', 'cardCount', 'unusedCards', 'allocationQty', 'totalAmount', 'taxAmount', 'createdAt'],
  grProjects: ['id', 'category', 'dcMemo', 'projectNo', 'projectName', 'presidentName', 'unionName', 'allocationQty', 'createdAt'],
  kabikhaProjects: ['id', 'category', 'dcMemo', 'projectNo', 'projectName', 'presidentName', 'unionName', 'allocationQty', 'createdAt'],
  unoSub: ['id', 'category', 'ministryMemo', 'dcMemo', 'unoMemo', 'unoDate', 'unionName', 'recipientName', 'projectNo', 'projectName', 'allocationQty', 'createdAt'],
  doBooks: ['id', 'bookNo', 'startPage', 'endPage', 'totalCount', 'createdAt'],
  challans: ['id', 'challanNo', 'challanDate', 'category', 'dealerName', 'challanType', 'bankName', 'doNo', 'recordedAmount', 'depositedAmount', 'note', 'createdAt', 'dealerAllocationId', 'doDate', 'allocationQty'],
};

const TAB_COLUMN_ALIASES: Record<AllocationTabKey, Record<string, string[]>> = {
  ministry: {
    id: ['id', 'rowid', 'recordid', 'ministryid', 'allocid', 'uid'],
    category: ['category', 'khath', 'khat', 'khatname', 'categoryname', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'কর্মসূচিরনাম', 'program', 'scheme', 'sector', 'head', 'type'],
    memoNo: ['memono', 'memo', 'ministrymemo', 'orderno', 'স্মারক', 'স্মারকনং', 'মন্ত্রণালয়স্মারক', 'আদেশনং'],
    memoDate: ['memodate', 'date', 'orderdate', 'entrydate', 'তারিখ', 'স্মারকতারিখ', 'স্মারকেরতারিখ'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'amountmt', 'mt', 'পরিমাণ', 'পরিমাণমেটন', 'বরাদ্দ', 'বরাদ্দেরপরিমাণ', 'বরাদ্দপরিমাণ'],
    grain: ['grain', 'commodity', 'item', 'product', 'foodgrain', 'শস্য', 'পণ্য', 'খাদ্যশস্য'],
    phase: ['phase', 'step', 'round', 'কিস্তি', 'পর্যায়', 'দফা'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  dc: {
    id: ['id', 'rowid', 'recordid', 'dcid', 'uid'],
    category: ['category', 'khath', 'khat', 'khatname', 'categoryname', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'কর্মসূচিরনাম', 'program', 'scheme', 'sector', 'head', 'type'],
    ministryMemo: ['ministrymemo', 'sourcememo', 'parentmemo', 'minmemo', 'মন্ত্রণালয়স্মারক', 'মন্ত্রণালয়েরস্মারক', 'উৎসস্মারক'],
    dcMemo: ['dcmemo', 'memono', 'memo', 'ডিসিস্মারক', 'জেলাপ্রশাসকস্মারক', 'স্মারক', 'স্মারকনং'],
    dcDate: ['dcdate', 'dcmemodate', 'memodate', 'date', 'orderdate', 'তারিখ', 'স্মারকতারিখ', 'ডিসিতারিক', 'ডিসিতারিখ'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'amountmt', 'mt', 'পরিমাণ', 'পরিমাণমেটন', 'বরাদ্দ', 'বরাদ্দপরিমাণ', 'বরাদ্দেরপরিমাণ'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  dealerSub: {
    id: ['id', 'rowid', 'recordid', 'subid', 'dealerallocationid', 'uid'],
    category: ['category', 'khath', 'khat', 'khatname', 'categoryname', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'program', 'scheme', 'sector', 'head', 'type'],
    sourceMemo: ['sourcememo', 'ministrymemo', 'dcmemo', 'parentmemo', 'উৎসস্মারক', 'মন্ত্রণালয়স্মারক', 'ডিসিস্মারক'],
    unoMemo: ['unomemo', 'ucfmemo', 'submemo', 'memono', 'memo', 'ইউসিএফস্মারক', 'উপবরাদ্দস্মারক', 'স্মারক'],
    date: ['date', 'unodate', 'ucfdate', 'subdate', 'memodate', 'তারিখ', 'উপবরাদ্দতারিখ'],
    dealerName: ['dealername', 'dealer', 'recipientname', 'recipient', 'officename', 'ডিলার', 'ডিলারেরনাম', 'প্রাপক'],
    unionName: ['unionname', 'union', 'municipality', 'area', 'ইউনিয়ন', 'এলাকা'],
    salesCenter: ['salescenter', 'center', 'distributioncenter', 'বিক্রয়কেন্দ্র', 'কেন্দ্র'],
    cardCount: ['cardcount', 'cards', 'totalcards', 'কার্ড', 'কার্ডসংখ্যা'],
    unusedCards: ['unusedcards', 'unsoldcards', 'অবিক্রিতকার্ড'],
    openingStock: ['openingstock', 'openingstockmt', 'প্রারম্ভিকমজুদ'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'subqty', 'mt', 'পরিমাণ', 'পরিমাণমেটন', 'উপবরাদ্দ', 'বরাদ্দ'],
    totalAmount: ['totalamount', 'amount', 'price', 'টাকা', 'মোটটাকা'],
    taxAmount: ['taxamount', 'tax', 'incometax', 'আয়কর'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  grProjects: {
    id: ['id', 'rowid', 'recordid', 'projectid', 'uid'],
    category: ['category', 'khath', 'khat', 'খাত', 'কর্মসূচি', 'program', 'scheme', 'type'],
    dcMemo: ['dcmemo', 'memono', 'memo', 'ডিসিস্মারক', 'স্মারক'],
    projectNo: ['projectno', 'projno', 'pno', 'প্রকল্পনং', 'প্রনং', 'প্রকল্পনম্বর'],
    projectName: ['projectname', 'projname', 'name', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম'],
    presidentName: ['presidentname', 'president', 'secretaryname', 'secretary', 'সভাপতি', 'সভাপতিরনাম', 'সম্পাদক', 'সভাপতিসম্পাদক'],
    unionName: ['unionname', 'union', 'ইউনিয়ন'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'mt', 'পরিমাণ', 'বরাদ্দ'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  kabikhaProjects: {
    id: ['id', 'rowid', 'recordid', 'projectid', 'uid'],
    category: ['category', 'khath', 'khat', 'খাত', 'কর্মসূচি', 'program', 'scheme', 'type'],
    dcMemo: ['dcmemo', 'memono', 'memo', 'ডিসিস্মারক', 'স্মারক'],
    projectNo: ['projectno', 'projno', 'pno', 'প্রকল্পনং', 'প্রনং', 'প্রকল্পনম্বর'],
    projectName: ['projectname', 'projname', 'name', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম'],
    presidentName: ['presidentname', 'president', 'secretaryname', 'secretary', 'সভাপতি', 'সভাপতিরনাম', 'সম্পাদক', 'সভাপতিসম্পাদক'],
    unionName: ['unionname', 'union', 'ইউনিয়ন'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'mt', 'পরিমাণ', 'বরাদ্দ'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  unoSub: {
    id: ['id', 'rowid', 'recordid', 'unoid', 'subid', 'uid'],
    category: ['category', 'khath', 'khat', 'khatname', 'categoryname', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'program', 'scheme', 'sector', 'head', 'type'],
    ministryMemo: ['ministrymemo', 'sourcememo', 'minmemo', 'মন্ত্রণালয়স্মারক', 'উৎসস্মারক', 'বরাদ্দস্মারক'],
    dcMemo: ['dcmemo', 'ডিসিস্মারক', 'জেলাপ্রশাসকস্মারক'],
    unoMemo: ['unomemo', 'submemo', 'memono', 'memo', 'ইউএনওস্মারক', 'উপবরাদ্দস্মারক', 'স্মারক', 'স্মারকনং'],
    unoDate: ['unodate', 'date', 'subdate', 'memodate', 'তারিখ', 'উপবরাদ্দতারিখ'],
    unionName: ['unionname', 'union', 'area', 'ইউনিয়ন'],
    recipientName: ['recipientname', 'recipient', 'chairmanname', 'chairman', 'presidentname', 'president', 'প্রাপক', 'চেয়ারম্যান', 'সভাপতি'],
    projectNo: ['projectno', 'projno', 'প্রকল্পনং', 'প্রনং', 'প্রকল্পনম্বর'],
    projectName: ['projectname', 'projname', 'প্রকল্পেরনাম', 'প্রকল্পনাম', 'প্রনাম'],
    allocationQty: ['allocationqty', 'qty', 'quantity', 'subqty', 'mt', 'পরিমাণ', 'পরিমাণমেটন', 'উপবরাদ্দ', 'বরাদ্দ'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  doBooks: {
    id: ['id', 'rowid', 'bookid', 'uid'],
    bookNo: ['bookno', 'book', 'বইনং'],
    startPage: ['startpage', 'start', 'শুরুপাতা'],
    endPage: ['endpage', 'end', 'শেষপাতা'],
    totalCount: ['totalcount', 'total', 'মোটডিও'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
  },
  doIssue: {
    doNo: ['dono', 'donumber', 'do', 'ডিওনং', 'ডিওনম্বর', 'ডিও'],
    issueDate: ['issuedate', 'dodate', 'date', 'তারিখ', 'ইস্যুতারিখ'],
    lsdName: ['lsdname', 'lsd', 'এলএসডি', 'এলএসডিরনাম', 'গুদাম', 'খাদ্যগুদাম'],
    category: ['category', 'khath', 'khat', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'program', 'scheme', 'sector', 'head', 'type'],
    unionName: ['unionname', 'union', 'area', 'municipality', 'ইউনিয়ন', 'এলাকা'],
    recipientName: ['recipientname', 'dealername', 'dealer', 'প্রাপক', 'ডিলার', 'প্রতিষ্ঠান'],
    salesCenter: ['salescenter', 'center', 'বিক্রয়কেন্দ্র'],
    allocationQty: ['allocationqty', 'quantity', 'qty', 'doqty', 'mt', 'পরিমাণ', 'পরিমাণমেটন', 'বরাদ্দ'],
    ministryMemo: ['ministrymemo', 'sourcememo', 'মন্ত্রণালয়স্মারক', 'উৎসস্মারক'],
    dcMemo: ['dcmemo', 'ডিসিস্মারক'],
    unoMemo: ['unomemo', 'ucfmemo', 'suballocationmemo', 'memono', 'memo', 'ইউসিএফস্মারক', 'ইউএনওস্মারক', 'উপবরাদ্দস্মারক'],
    projectNo: ['projectno', 'প্রকল্পনং'],
    dealerAllocationId: ['dealerallocationid', 'suballocationid', 'allocationid'],
    challanNo: ['challanno', 'mainchallanno', 'মূলচালান', 'মূলচালাননং', 'চালাননং'],
    challanDate: ['challandate', 'mainchallandate', 'চালানেরতারিখ'],
    challanAmount: ['challanamount', 'mainchallanamount', 'depositedamount', 'মোটটাকা', 'জমাকৃতটাকা'],
    taxChallanNo: ['taxchallanno', 'incometaxchallanno', 'আয়করচালান', 'আয়করচালাননং'],
    taxChallanDate: ['taxchallandate', 'incometaxdate', 'আয়করতারিখ'],
    taxChallanAmount: ['taxchallanamount', 'incometaxamount', 'taxamount', 'আয়করটাকা'],
    requiredAmount: ['requiredamount', 'recordedamount'],
    requiredTaxAmount: ['requiredtaxamount'],
    comment: ['comment', 'note', 'notes', 'remarks', 'remark', 'description', 'মন্তব্য', 'বিবরণ'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
    id: ['id', 'rowid', 'doid', 'uid'],
  },
  challans: {
    id: ['id', 'rowid', 'challanid', 'uid'],
    challanNo: [
      'challanno', 'challannumber', 'challan', 'mainchallanno', 'trxid', 'voucherno',
      'চালাননং', 'চালাননম্বর', 'চালান', 'মূলচালাননং', 'মূলচালান', 'ট্রেজারিচালাননং',
    ],
    challanDate: [
      'challandate', 'mainchallandate', 'date', 'entrydate',
      'তারিখ', 'চালানেরতারিখ', 'জমারতারিখ',
    ],
    category: ['category', 'khath', 'khat', 'খাত', 'খাতেরনাম', 'কর্মসূচি', 'কর্মসূচিরনাম', 'program', 'scheme', 'sector', 'head'],
    dealerName: [
      'dealername', 'dealer', 'recipientname', 'recipient', 'partyname', 'party', 'name',
      'ডিলার', 'ডিলারেরনাম', 'প্রাপক', 'প্রাপকেরনাম', 'প্রতিষ্ঠান', 'নাম',
    ],
    challanType: ['challantype', 'type', 'kind', 'ধরন', 'চালানেরধরন'],
    bankName: ['bankname', 'bank', 'branch', 'ব্যাংক', 'ব্যাংকেরনাম', 'ব্যাংকওশাখা'],
    doNo: ['dono', 'donumber', 'do', 'ডিওনং', 'ডিওনম্বর', 'ডিও'],
    recordedAmount: [
      'recordedamount', 'requiredamount', 'payableamount', 'targetamount',
      'রেকর্ডঅনুযায়ীটাকা', 'রেকর্ডটাকা', 'রেকর্ড', 'ধার্যকৃতটাকা', 'প্রদেয়টাকা',
    ],
    depositedAmount: [
      'depositedamount', 'paidamount', 'depositamount', 'challanamount', 'amount', 'totalamount',
      'মূলচালানটাকা', 'জমাকৃতটাকা', 'জমারপরিমাণ', 'জমা', 'মোটটাকা', 'টাকা',
    ],
    note: ['note', 'remarks', 'comment', 'মন্তব্য'],
    createdAt: ['createdat', 'timestamp', 'updatedat', 'created'],
    dealerAllocationId: ['dealerallocationid', 'suballocationid', 'allocationid'],
    doDate: ['dodate', 'ডিওতারিখ'],
    allocationQty: ['allocationqty', 'quantity', 'qty', 'পরিমাণ'],
  },
  foodDealers: {
    id: ['id', 'rowid', 'uid'],
    dealerName: ['dealername', 'dealer', 'ডিলারেরনাম', 'ডিলার', 'নাম'],
    fatherName: ['fathername', 'পিতারনাম'],
    nid: ['nid', 'এনআইডি'],
    mobile: ['mobile', 'phone', 'মোবাইল'],
    unionName: ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন'],
    salesCenter: ['salescenter', 'center', 'বিক্রয়কেন্দ্র'],
    cardCount: ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা'],
    totalQty: ['totalqty', 'পরিমাণ', 'মোটপরিমাণ'],
    poNo: ['pono', 'পেঅর্ডারনং'],
    poDate: ['podate', 'পেঅর্ডারতারিখ'],
    bankName: ['bankname', 'bank', 'ব্যাংক'],
    amount: ['amount', 'টাকারপরিমাণ'],
    supervisorName: ['supervisorname', 'তদারকিকর্মকর্তা'],
    supervisorDesignation: ['supervisordesignation', 'পদবি', 'পদবী'],
    supervisorMobile: ['supervisormobile'],
    tcbCardCount: ['tcbcardcount', 'tcbcards', 'টিসিবিকার্ড', 'টিসিপিকার্ড', 'টিসিবিকার্ডসংখ্যা'],
  },
  omsDealers: {
    id: ['id', 'rowid', 'uid'],
    dealerName: ['dealername', 'dealer', 'ডিলারেরনাম', 'ডিলার', 'নাম'],
    fatherName: ['fathername', 'পিতারনাম'],
    nid: ['nid', 'এনআইডি'],
    mobile: ['mobile', 'phone', 'মোবাইল'],
    areaType: ['areatype', 'এলাকারধরন'],
    unionName: ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন'],
    municipality: ['municipality', 'পৌরসভা'],
    salesCenter: ['salescenter', 'center', 'বিক্রয়কেন্দ্র'],
    poNo: ['pono', 'পেঅর্ডারনং'],
    poDate: ['podate', 'পেঅর্ডারতারিখ'],
    bankName: ['bankname', 'bank', 'ব্যাংক'],
    amount: ['amount', 'টাকারপরিমাণ'],
    supervisorName: ['supervisorname', 'তদারকিকর্মকর্তা'],
    supervisorDesignation: ['supervisordesignation', 'পদবি', 'পদবী'],
    supervisorMobile: ['supervisormobile'],
    cardCount: ['cardcount', 'cards', 'কার্ড', 'কার্ডসংখ্যা', 'মূলকার্ড'],
    tcbCardCount: ['tcbcardcount', 'tcbcards', 'টিসিবিকার্ড', 'টিসিপিকার্ড', 'টিসিবিকার্ডসংখ্যা'],
  },
  chairmen: {
    id: ['id', 'rowid', 'uid'],
    unionName: ['unionname', 'union', 'ইউনিয়নেরনাম', 'ইউনিয়ন'],
    chairmanName: ['chairmanname', 'chairman', 'চেয়ারম্যানেরনাম', 'চেয়ারম্যান', 'প্রাপক', 'নাম'],
    mobile: ['mobile', 'phone', 'মোবাইল'],
    supervisorName: ['supervisorname', 'তদারকিকর্মকর্তা'],
    supervisorMobile: ['supervisormobile'],
  },
  fireServices: {
    id: ['id', 'rowid', 'uid'],
    officeName: ['officename', 'office', 'অফিস'],
    divisionName: ['divisionname', 'division', 'বিভাগীয়কার্যালয়'],
    riceRate: ['ricerate'],
    wheatRate: ['wheatrate'],
  },
  millers: {
    id: ['id', 'rowid', 'uid'],
    millerName: ['millername', 'miller', 'মিলারেরনাম', 'মিলার', 'নাম'],
    millName: ['millname', 'mill', 'ricemill', 'মিলেরনাম', 'প্রতিষ্ঠান', 'রাইসমিল'],
    ownerName: ['ownername', 'owner', 'মিলমালিক', 'মালিকেরনাম', 'মালিক'],
    representativeName: ['representativename', 'representative', 'rep', 'প্রতিনিধি', 'প্রতিনিধিরনাম'],
    recipientRole: ['recipientrole', 'role', 'প্রাপকধরন', 'ধরন'],
    mobile: ['mobile', 'phone', 'মোবাইল'],
    unionName: ['unionname', 'union', 'ইউনিয়ন'],
    address: ['address', 'ঠিকানা', 'স্থান'],
    licenseNo: ['licenseno', 'license', 'লাইসেন্স'],
    note: ['note', 'মন্তব্য'],
  },
  rates: {
    id: ['id', 'rowid', 'uid'],
    category: ['category', 'khath', 'খাত'],
    unitPrice: ['unitprice', 'price', 'rate', 'এককমূল্য', 'দর'],
    taxRate: ['taxrate', 'tax', 'আয়কর'],
  },
  lsdKhamars: {
    id: ['id', 'rowid', 'uid'],
    commodity: ['commodity', 'পণ্য'],
    sectorId: ['sectorid'],
    sectorName: ['sectorname', 'খাত', 'প্রাপ্তিখাত'],
    reportGroupLabel: ['reportgrouplabel', 'রিপোর্টগ্রুপ'],
    godownNo: ['godownno', 'গুদামনং', 'গোডাউন'],
    khamarNo: ['khamarno', 'খামালনং'],
    khamalCode: ['khamalcode', 'কোড'],
    khamalSerial: ['khamalserial', 'serial'],
    khamalCardNo: ['khamalcardno', 'কার্ডনং'],
    receiptDate: ['receiptdate', 'date', 'তারিখ', 'প্রাপ্তিরতারিখ'],
    bagType: ['bagtype', 'বস্তারধরন'],
    initialBags: ['initialbags', 'bags', 'বস্তা'],
    initialQty: ['initialqty', 'qty', 'পরিমাণ'],
    shortfallQty: ['shortfallqty', 'ঘাটতি'],
    shortfallDate: ['shortfalldate', 'ঘাটতিতারিখ'],
    shortfallNote: ['shortfallnote'],
    comment: ['comment', 'মন্তব্য'],
    createdAt: ['createdat', 'timestamp'],
  },
  lsdDeliveries: {
    id: ['id', 'rowid', 'uid'],
    deliveryType: ['deliverytype', 'ধরন'],
    deliveryDate: ['deliverydate', 'date', 'তারিখ', 'বিতরণেরতারিখ'],
    doId: ['doid'],
    doNo: ['dono', 'ডিওনং'],
    vInvoiceNo: ['vinvoiceno', 'ভিনইনভয়েসনং'],
    destinationCenter: ['destinationcenter', 'প্রেরণকৃতকেন্দ্র'],
    millName: ['millname', 'মিলেরনাম'],
    category: ['category', 'খাত'],
    commodity: ['commodity', 'পণ্য'],
    recipientName: ['recipientname', 'প্রাপক'],
    totalRequestedQty: ['totalrequestedqty', 'qty', 'পরিমাণ'],
    khamalsSummary: ['khamalssummary', 'খামালবিবরণ'],
    khamarAllocationsJson: ['khamarallocationsjson', 'khamarallocations'],
    note: ['note', 'মন্তব্য'],
    createdAt: ['createdat', 'timestamp'],
  },
  lsdEmptyBags: {
    id: ['id', 'rowid', 'uid'],
    godownNo: ['godownno', 'গুদামনং', 'গোডাউন'],
    bagType: ['bagtype', 'বস্তারধরন'],
    entryDate: ['entrydate', 'date', 'তারিখ'],
    direction: ['direction', 'ধরন'],
    bags: ['bags', 'বস্তা'],
    shortfallBags: ['shortfallbags', 'ঘাটতিবস্তা'],
    sourceOrNote: ['sourceornote', 'note', 'মন্তব্য'],
    createdAt: ['createdat', 'timestamp'],
  },
  accountTransactions: {
    id: ['id', 'rowid', 'uid'],
    date: ['date', 'তারিখ'],
    type: ['type', 'ধরন'],
    head: ['head', 'খাত'],
    economicCode: ['economiccode', 'কোড'],
    partyName: ['partyname', 'প্রাপক'],
    voucherOrChallanNo: ['voucherorchallanno', 'ভাউচারনং'],
    amount: ['amount', 'টাকা'],
    note: ['note', 'মন্তব্য'],
    createdAt: ['createdat', 'timestamp'],
  },
  accountBudgets: {
    id: ['id', 'rowid', 'uid'],
    fiscalYear: ['fiscalyear', 'অর্থবছর'],
    headName: ['headname', 'খাত'],
    economicCode: ['economiccode', 'কোড'],
    allocatedBudget: ['allocatedbudget', 'budget', 'বাজেট'],
  },
  accountsSettings: { key: ['key'], value: ['value'] },
  accountsSectors: { code: ['code'], name: ['name'] },
  accountsTaxRates: { code: ['code'], tax: ['tax'], vat: ['vat'] },
  accountsReg1: {
    fy: ['fy'],
    code: ['code'],
    date: ['date'],
    allotNo: ['allotno'],
    allot: ['allot'],
    billNo: ['billno'],
    billAmt: ['billamt'],
    sig: ['sig'],
    billId: ['billid'],
    id: ['id'],
  },
  accountsBills: {
    fy: ['fy'],
    code: ['code'],
    title: ['title'],
    token: ['token'],
    tokenDate: ['tokendate'],
    voucher: ['voucher'],
    voucherDate: ['voucherdate'],
    tin: ['tin'],
    bin: ['bin'],
    payee: ['payee'],
    reward: ['reward'],
    prev: ['prev'],
    extra: ['extra'],
    extraRef: ['extraref'],
    reduce: ['reduce'],
    reduceRef: ['reduceref'],
    purta: ['purta'],
    gross: ['gross'],
    ded: ['ded'],
    payable: ['payable'],
    itemsJson: ['itemsjson'],
    dedsJson: ['dedsjson'],
    createdAt: ['createdat'],
    withdrawn: ['withdrawn', 'উত্তোলিত'],
    withdrawDate: ['withdrawdate', 'উত্তোলনতারিখ'],
    withdrawMonth: ['withdrawmonth', 'উত্তোলনেরমাস'],
    stampDeduction: ['stampdeduction', 'stamp', 'স্ট্যাম্পকর্তন', 'স্ট্যাম্প'],
    billKind: ['billkind'],
    salarySubType: ['salarysubtype', 'ভাতারধরন'],
    salaryBreakdownJson: ['salarybreakdownjson'],
    salaryEmployeeNames: ['salaryemployeenames'],
    salaryMonth: ['salarymonth', 'বেতনেরমাস'],
    salaryEmployeeEntriesJson: ['salaryemployeeentriesjson', 'salaryemployeeentries'],
    entriesLocked: ['entrieslocked', 'locked'],
    id: ['id'],
  },
  accountsPayMaster: {
    fy: ['fy'],
    name: ['name'],
    desig: ['desig'],
    office: ['office'],
    officeId: ['officeid'],
    nid: ['nid'],
    deduction: ['deduction', 'totaldeduction', 'মোটকর্তন', 'কর্তন'],
    itemsJson: ['itemsjson'],
    updatedAt: ['updatedat', 'lastupdated'],
    id: ['id'],
  },
  accountsSalary: {
    fy: ['fy'],
    name: ['name'],
    desig: ['desig'],
    monthly: ['monthly'],
    annual: ['annual'],
    allowancesJson: ['allowancesjson'],
    remark: ['remark'],
    id: ['id'],
  },
  accountsKha: {
    fy: ['fy'],
    code: ['code'],
    arrears: ['arrears'],
    demand: ['demand'],
    remark: ['remark'],
    id: ['id'],
  },
  accountsMexp: {
    fy: ['fy'],
    month: ['month'],
    memo: ['memo'],
    date: ['date'],
    rowsJson: ['rowsjson'],
    approvedJson: ['approvedjson'],
    id: ['id'],
  },
  accountsNotes: {
    fy: ['fy'],
    key: ['key'],
    value: ['value'],
    id: ['id'],
  },
  settings: {
    key: ['key'],
    value: ['value'],
  },
};

export interface BuiltSheetTabPayload {
  key: AllocationTabKey;
  name: string;
  aliases: readonly string[];
  exactOnly: boolean;
  dateFieldKey?: string;
  columnAliases: Record<string, string[]>;
  grainValues?: string[];
  rows: Array<Array<string | number>>;
  combinedColumnAliases?: Record<string, string[]>;
  combinedRows?: Array<Array<string | number>>;
}

const COMBINED_CHALLAN_HEADERS = [
  'challanNo',
  'challanDate',
  'category',
  'dealerName',
  'bankName',
  'doNo',
  'recordedAmount',
  'depositedAmount',
  'taxChallanNo',
  'taxChallanDate',
  'taxChallanAmount',
  'requiredTaxAmount',
  'rate',
  'note',
  'createdAt',
  'dealerAllocationId',
  'doDate',
  'allocationQty',
  'id',
] as const;

const COMBINED_CHALLAN_COLUMN_ALIASES: Record<string, string[]> = {
  ...TAB_COLUMN_ALIASES.challans,
  taxChallanNo: [
    'taxchallanno', 'incometaxchallanno', 'taxchallannumber', 'incometaxchallannumber',
    'আয়করচালাননং', 'আয়করচালান', 'ভ্যাটআয়করচালান', 'ট্যাক্সচালান',
  ],
  taxChallanDate: [
    'taxchallandate', 'incometaxdate', 'incometaxchallandate',
    'আয়করতারিখ', 'আয়করচালানেরতারিখ',
  ],
  taxChallanAmount: [
    'taxchallanamount', 'incometaxamount', 'taxamount', 'depositedtaxamount',
    'আয়করটাকা', 'আয়করেরপরিমাণ',
  ],
  requiredTaxAmount: ['requiredtaxamount', 'recordedtaxamount', 'রেকর্ডআয়কর'],
  rate: ['rate', 'unitprice', 'দর'],
};

const COMBINED_CHALLAN_DETECT_TOKENS = new Set([
  'taxchallanno', 'incometaxchallanno', 'taxchallannumber', 'incometaxchallannumber',
  'আয়করচালাননং', 'আয়করচালান', 'ভ্যাটআয়করচালান', 'ট্যাক্সচালান',
  'taxchallandate', 'incometaxdate', 'incometaxchallandate', 'আয়করতারিখ', 'আয়করচালানেরতারিখ',
  'taxchallanamount', 'incometaxamount', 'taxamount', 'depositedtaxamount', 'আয়করটাকা', 'আয়করেরপরিমাণ',
  'requiredtaxamount', 'recordedtaxamount', 'রেকর্ডআয়কর',
]);

function combineChallansForCombinedSheet(
  challans: ChallanRecord[],
  rates: CategoryRate[]
): Array<Array<string | number>> {
  const sorted = sortChallansCleanly(deduplicateChallanRecords(challans));
  const mains = sorted.filter((c) => c.challanType === 'মূল চালান');
  const taxes = sorted.filter((c) => c.challanType === 'আয়কর চালান');
  const rateByCat = new Map(rates.map((r) => [r.category, r.unitPrice]));

  const pairedTaxByMainIdx = new Map<number, ChallanRecord>();
  const usedMainIndices = new Set<number>();
  const usedTaxIndices = new Set<number>();

  const claimPair = (tIdx: number, mIdx: number) => {
    usedTaxIndices.add(tIdx);
    usedMainIndices.add(mIdx);
    pairedTaxByMainIdx.set(mIdx, taxes[tIdx]);
  };

  const compatibleParty = (m: ChallanRecord, t: ChallanRecord): boolean => {
    if (m.category !== t.category) return false;
    if (!m.dealerName || !t.dealerName) return true;
    return isSamePartyName(m.dealerName, t.dealerName);
  };

  // Pass 1: Match by explicit sourceRowId (exact combined Google Sheet row ID e.g. CHL-...)
  taxes.forEach((t, tIdx) => {
    if (usedTaxIndices.has(tIdx) || !t.sourceRowId) return;
    const mIdx = mains.findIndex(
      (m, idx) =>
        !usedMainIndices.has(idx) &&
        compatibleParty(m, t) &&
        (m.id === t.sourceRowId || m.sourceRowId === t.sourceRowId)
    );
    if (mIdx >= 0) claimPair(tIdx, mIdx);
  });

  // Pass 2: Match by explicit dealerAllocationId
  taxes.forEach((t, tIdx) => {
    if (usedTaxIndices.has(tIdx) || !t.dealerAllocationId) return;
    const tSub = normMemoNo(t.dealerAllocationId);
    const mIdx = mains.findIndex(
      (m, idx) =>
        !usedMainIndices.has(idx) &&
        compatibleParty(m, t) &&
        Boolean(m.dealerAllocationId) &&
        normMemoNo(m.dealerAllocationId) === tSub
    );
    if (mIdx >= 0) claimPair(tIdx, mIdx);
  });

  // Pass 3: Match by explicit linked doNo
  taxes.forEach((t, tIdx) => {
    if (usedTaxIndices.has(tIdx) || !t.doNo) return;
    const tDo = normMemoNo(t.doNo);
    const mIdx = mains.findIndex(
      (m, idx) =>
        !usedMainIndices.has(idx) &&
        compatibleParty(m, t) &&
        Boolean(m.doNo) &&
        normMemoNo(m.doNo) === tDo
    );
    if (mIdx >= 0) claimPair(tIdx, mIdx);
  });

  // Pass 4: Match by same category + same dealer + same date (and qty proximity)
  taxes.forEach((t, tIdx) => {
    if (usedTaxIndices.has(tIdx)) return;
    const tIso = toIsoDateStr(t.challanDate);
    if (!tIso || !t.dealerName) return;
    let bestIdx = -1;
    let bestDiff = Number.MAX_VALUE;
    mains.forEach((m, idx) => {
      if (usedMainIndices.has(idx) || !compatibleParty(m, t)) return;
      if (t.doNo && m.doNo && normMemoNo(t.doNo) !== normMemoNo(m.doNo)) return;
      if (toIsoDateStr(m.challanDate) !== tIso) return;
      const qDiff =
        t.allocationQty && m.allocationQty ? Math.abs(t.allocationQty - m.allocationQty) : 0;
      if (qDiff < bestDiff) {
        bestDiff = qDiff;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) claimPair(tIdx, bestIdx);
  });

  // Pass 5: Nearest unpaired main challan for same dealer & category within 31 days without doNo conflict
  taxes.forEach((t, tIdx) => {
    if (usedTaxIndices.has(tIdx) || !t.dealerName) return;
    const tIso = toIsoDateStr(t.challanDate);
    const tTime = tIso ? Date.parse(tIso) : NaN;
    let bestIdx = -1;
    let bestDays = 32;
    mains.forEach((m, idx) => {
      if (usedMainIndices.has(idx) || !compatibleParty(m, t)) return;
      if (t.doNo && m.doNo && normMemoNo(t.doNo) !== normMemoNo(m.doNo)) return;
      const mIso = toIsoDateStr(m.challanDate);
      const mTime = mIso ? Date.parse(mIso) : NaN;
      const daysDiff =
        Number.isFinite(tTime) && Number.isFinite(mTime)
          ? Math.abs(tTime - mTime) / 86400000
          : t.allocationQty && m.allocationQty && Math.abs(t.allocationQty - m.allocationQty) < 0.02
            ? 0
            : 999;
      if (daysDiff < bestDays) {
        bestDays = daysDiff;
        bestIdx = idx;
      }
    });
    if (bestIdx >= 0) claimPair(tIdx, bestIdx);
  });

  const makeRow = (m: ChallanRecord | null, t: ChallanRecord | null): Array<string | number> => {
    const primary = m || t!;
    const cat = primary.category;
    const qtyVal = m?.allocationQty ?? t?.allocationQty ?? '';
    const unitRate = rateByCat.get(cat) || (cat === 'খাদ্য বান্ধব' ? 13000 : 0);
    const computedRate =
      typeof qtyVal === 'number' && qtyVal > 0 && m && m.recordedAmount > 0
        ? round2(m.recordedAmount / qtyVal)
        : unitRate || '';
    const rowId = m?.sourceRowId || m?.id || t?.sourceRowId || t?.id || '';
    return [
      m?.challanNo ?? '',
      toCleanIsoDate(m?.challanDate ?? ''),
      cat,
      primary.dealerName,
      m?.bankName || t?.bankName || '',
      m?.doNo || t?.doNo || '',
      m?.recordedAmount ?? '',
      m?.depositedAmount ?? '',
      t?.challanNo ?? '',
      toCleanIsoDate(t?.challanDate ?? ''),
      t?.depositedAmount ?? '',
      t?.recordedAmount ?? '',
      computedRate,
      m?.note || t?.note || '',
      primary.createdAt,
      m?.dealerAllocationId || t?.dealerAllocationId || '',
      toCleanIsoDate(m?.doDate || t?.doDate || ''),
      qtyVal,
      rowId,
    ];
  };

  const outRows: Array<Array<string | number>> = [];
  mains.forEach((m, idx) => {
    outRows.push(makeRow(m, pairedTaxByMainIdx.get(idx) || null));
  });
  taxes.forEach((t, tIdx) => {
    if (!usedTaxIndices.has(tIdx)) {
      outRows.push(makeRow(null, t));
    }
  });

  return [[...COMBINED_CHALLAN_HEADERS], ...outRows];
}

function toCleanIsoDate(val: unknown, preferMdy: boolean | DateOrderPref = false): string {
  if (val === null || val === undefined || val === '') return '';
  const parsed = parseDateStr(val, preferMdy);
  if (/^\d{4}-\d{2}-\d{2}$/.test(parsed)) return parsed;
  const s = String(val).trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : parsed || s;
}

function normalizeGrainType(raw: unknown, fallback: GrainType = 'চাল'): GrainType {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  const low = s.toLowerCase();
  if (s.includes('কার্নেল') || low.includes('kernel') || low.includes('frk') || s.includes('ফর্টিফাইড')) {
    return 'কার্নেল';
  }
  if (s.includes('গম') || low.includes('wheat')) return 'গম';
  if (s.includes('আটা') || low.includes('atta') || low.includes('flour')) return 'আটা';
  if (s.includes('চাল') || low.includes('rice')) return 'চাল';
  return fallback;
}

function resolveGrainForCategory(
  cat: AllocationCategory,
  ministryAllocs: MinistryAllocation[],
  minMemo?: string
): string {
  if (minMemo) {
    const nt = normMemoNo(minMemo);
    const hit = ministryAllocs.find(
      (m) => m.category === cat && (m.memoNo === minMemo || (nt && normMemoNo(m.memoNo) === nt))
    );
    if (hit?.grain) return hit.grain;
  }
  const low = cat.toLowerCase();
  if (cat.includes('কার্নেল') || low.includes('kernel')) return 'কার্নেল';
  if (cat.includes('গম') || low.includes('wheat')) return 'গম';
  if (cat.includes('আটা') || low.includes('atta')) return 'আটা';
  return 'চাল';
}

function computeFiscalYearFormatted(dateStr: string, sampleStyle = ''): string {
  const my = parseMonthYear(dateStr);
  const now = new Date();
  const yr = my ? my.year : now.getFullYear();
  const mo0 = my ? my.month : now.getMonth();
  const fullBn = fiscalYearLabel(yr, mo0);
  const fullEn = bnToEnDigits(fullBn);
  const m = fullEn.match(/^(\d{4})-(\d{4})$/);
  if (!m) return fullEn;
  const startYr = m[1];
  const endYr = m[2];
  if (/[০-৯]/.test(sampleStyle)) {
    return /^\d{4}-\d{2}$/.test(bnToEnDigits(sampleStyle.trim()))
      ? toBnDigits(`${startYr}-${endYr.slice(2)}`)
      : fullBn;
  }
  if (/^\d{4}-\d{2}$/.test(sampleStyle.trim())) {
    return `${startYr}-${endYr.slice(2)}`;
  }
  return fullEn;
}

export function projectPayloadRowsForExistingSheet(
  payload: BuiltSheetTabPayload,
  existingGrid: unknown[][],
  localePreferMdy = false
): { startRow: number; rows: Array<Array<string | number>> } {
  if (
    payload.key === 'settings' ||
    payload.key === 'accountsSettings' ||
    !existingGrid ||
    existingGrid.length === 0
  ) {
    return { startRow: 1, rows: payload.rows };
  }

  const incomingHeaders = (payload.rows[0] || []).map((h) => String(h));
  const aliasToIncomingIdx = new Map<string, number>();
  incomingHeaders.forEach((h, idx) => {
    const nh = normColKey(h);
    if (nh && !aliasToIncomingIdx.has(nh)) aliasToIncomingIdx.set(nh, idx);
    const aliases = payload.columnAliases[h] || payload.columnAliases[nh] || [];
    for (const a of aliases) {
      const na = normColKey(a);
      if (na && !aliasToIncomingIdx.has(na)) aliasToIncomingIdx.set(na, idx);
    }
  });

  // Detect header row index within top 8 rows
  const scanLimit = Math.min(existingGrid.length, 8);
  let headerRowIdx = 0;
  let bestScore = -1;
  for (let i = 0; i < scanLimit; i++) {
    const r = existingGrid[i] || [];
    const nonEmpty = r.filter((c) => String(c ?? '').trim() !== '');
    if (nonEmpty.length < 2) continue;
    let score = nonEmpty.length;
    for (const cell of nonEmpty) {
      const nk = normColKey(cell);
      if (!nk) continue;
      if (aliasToIncomingIdx.has(nk)) score += 6;
      else if (HEADER_HINT_TOKENS.some((tok) => nk === tok || nk.includes(tok))) score += 5;
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  if (bestScore < 6) {
    return { startRow: 1, rows: payload.rows };
  }

  const rawHeaderRow = [...(existingGrid[headerRowIdx] || [])];
  while (rawHeaderRow.length > 0 && String(rawHeaderRow[rawHeaderRow.length - 1] ?? '').trim() === '') {
    rawHeaderRow.pop();
  }
  if (rawHeaderRow.length < 2) {
    return { startRow: 1, rows: payload.rows };
  }

  const existingHeaders = rawHeaderRow.map((h) => String(h ?? '').trim());
  const useCombinedChallan =
    payload.key === 'challans' &&
    Boolean(payload.combinedRows && payload.combinedColumnAliases) &&
    existingHeaders.some((h) => COMBINED_CHALLAN_DETECT_TOKENS.has(normColKey(h)));

  const activeRows = useCombinedChallan && payload.combinedRows ? payload.combinedRows : payload.rows;
  const activeHeaders = (activeRows[0] || []).map((h) => String(h));
  const activeAliasesMap =
    useCombinedChallan && payload.combinedColumnAliases
      ? payload.combinedColumnAliases
      : payload.columnAliases;

  const activeAliasToIncomingIdx = new Map<string, number>();
  activeHeaders.forEach((h, idx) => {
    const nh = normColKey(h);
    if (nh && !activeAliasToIncomingIdx.has(nh)) activeAliasToIncomingIdx.set(nh, idx);
    const aliases = activeAliasesMap[h] || activeAliasesMap[nh] || [];
    for (const a of aliases) {
      const na = normColKey(a);
      if (na && !activeAliasToIncomingIdx.has(na)) activeAliasToIncomingIdx.set(na, idx);
    }
  });

  const oldDefault = OLD_APP_ID_FIRST_HEADERS[payload.key];
  if (
    !useCombinedChallan &&
    oldDefault &&
    existingHeaders.length === oldDefault.length &&
    existingHeaders.every((h, idx) => normColKey(h) === normColKey(oldDefault[idx]))
  ) {
    // Upgrade legacy app-generated id-first header layout to id-last (matching DO_Issue)
    return { startRow: headerRowIdx + 1, rows: activeRows };
  }

  const idIncomingIdx = activeHeaders.findIndex((h) => normColKey(h) === 'id');
  const challanTypeIncomingIdx =
    payload.key === 'challans' && !useCombinedChallan
      ? activeHeaders.findIndex((h) => normColKey(h) === 'challantype')
      : -1;
  const dateIncomingIdx = payload.dateFieldKey
    ? activeHeaders.findIndex((h) => normColKey(h) === normColKey(payload.dateFieldKey))
    : -1;
  const mainChallanNoIncomingIdx =
    payload.key === 'challans'
      ? activeHeaders.findIndex((h) => normColKey(h) === 'challanno')
      : -1;
  const taxChallanNoIncomingIdx =
    payload.key === 'challans' && useCombinedChallan
      ? activeHeaders.findIndex((h) => normColKey(h) === 'taxchallanno')
      : -1;

  const hasIdCol = existingHeaders.some(
    (h) => activeAliasToIncomingIdx.get(normColKey(h)) === idIncomingIdx
  );
  const hasChallanTypeCol =
    challanTypeIncomingIdx >= 0 &&
    existingHeaders.some((h) => activeAliasToIncomingIdx.get(normColKey(h)) === challanTypeIncomingIdx);
  const needsChallanTypeCol =
    payload.key === 'challans' &&
    !useCombinedChallan &&
    challanTypeIncomingIdx >= 0 &&
    !hasChallanTypeCol &&
    activeRows.slice(1).some((r) => String(r[challanTypeIncomingIdx] ?? '').includes('আয়কর'));
  const targetHeaders = [...existingHeaders];
  if (!hasIdCol && idIncomingIdx >= 0) targetHeaders.push('id');
  if (needsChallanTypeCol) targetHeaders.push('challanType');
  if (payload.key === 'accountsBills') {
    for (const extraBillCol of [
      'withdrawn',
      'withdrawDate',
      'withdrawMonth',
      'stampDeduction',
      'billKind',
      'salarySubType',
      'salaryBreakdownJson',
      'salaryEmployeeNames',
      'salaryMonth',
      'salaryEmployeeEntriesJson',
      'entriesLocked',
    ]) {
      const extraIdx = activeHeaders.findIndex((h) => normColKey(h) === normColKey(extraBillCol));
      const alreadyInTarget = targetHeaders.some(
        (h) => activeAliasToIncomingIdx.get(normColKey(h)) === extraIdx
      );
      if (extraIdx >= 0 && !alreadyInTarget) {
        targetHeaders.push(extraBillCol);
      }
    }
  }
  if (payload.key === 'accountsPayMaster') {
    for (const extraPmCol of ['deduction', 'updatedAt']) {
      const extraIdx = activeHeaders.findIndex((h) => normColKey(h) === normColKey(extraPmCol));
      const alreadyInTarget = targetHeaders.some(
        (h) => activeAliasToIncomingIdx.get(normColKey(h)) === extraIdx
      );
      if (extraIdx >= 0 && !alreadyInTarget) {
        targetHeaders.push(extraPmCol);
      }
    }
  }

  // Gather existing data rows for preserving custom unknown columns, FY style, and status/constant defaults
  const oldRowsById = new Map<string, unknown[]>();
  const oldRowsByChallanNo = new Map<string, unknown[]>();
  const existingIdCol = existingHeaders.findIndex(
    (h) => activeAliasToIncomingIdx.get(normColKey(h)) === idIncomingIdx
  );
  const existingChallanNoCol =
    payload.key === 'challans' && mainChallanNoIncomingIdx >= 0
      ? existingHeaders.findIndex(
          (h) => activeAliasToIncomingIdx.get(normColKey(h)) === mainChallanNoIncomingIdx
        )
      : -1;
  const existingTaxNoCol =
    payload.key === 'challans' && taxChallanNoIncomingIdx >= 0
      ? existingHeaders.findIndex(
          (h) => activeAliasToIncomingIdx.get(normColKey(h)) === taxChallanNoIncomingIdx
        )
      : -1;

  let fySampleStyle = '';
  const colModeMap = new Map<number, string>();
  const fyColTokens = ['fiscalyear', 'fy', 'session', 'অর্থবছর'];
  const slColTokens = ['sl', 'slno', 'serial', 'serialno', 'ক্রমিক', 'ক্রম'];
  const grainColTokens = ['grain', 'commodity', 'item', 'foodgrain', 'শস্য', 'পণ্য', 'খাদ্যশস্য'];
  const modeAllowedTokens = ['status', 'state', 'অবস্থা', 'upazila', 'উপজেলা', 'district', 'জেলা', 'office', 'division', 'fiscalyear', 'fy', 'অর্থবছর'];
  const preserveIfBlankTokens = new Set(['note', 'remarks', 'comment', 'মন্তব্য', 'createdat', 'rate', 'unitprice', 'দর', 'dealerallocationid', 'suballocationid', 'allocationid']);

  const oldDataRows = existingGrid.slice(headerRowIdx + 1);
  for (const r of oldDataRows) {
    if (existingIdCol >= 0) {
      const idVal = String(r[existingIdCol] ?? '').trim();
      if (idVal) oldRowsById.set(idVal, r);
    }
    if (existingChallanNoCol >= 0) {
      const chVal = normChallanNo(String(r[existingChallanNoCol] ?? ''));
      if (chVal && !oldRowsByChallanNo.has(`M::${chVal}`)) oldRowsByChallanNo.set(`M::${chVal}`, r);
    }
    if (existingTaxNoCol >= 0) {
      const txVal = normChallanNo(String(r[existingTaxNoCol] ?? ''));
      if (txVal && !oldRowsByChallanNo.has(`T::${txVal}`)) oldRowsByChallanNo.set(`T::${txVal}`, r);
    }
  }

  existingHeaders.forEach((h, cIdx) => {
    const nh = normColKey(h);
    if (fyColTokens.includes(nh) && !fySampleStyle) {
      for (const r of oldDataRows) {
        const v = String(r[cIdx] ?? '').trim();
        if (v) {
          fySampleStyle = v;
          break;
        }
      }
    }
    if (modeAllowedTokens.some((tok) => nh === tok || nh.includes(tok))) {
      const counts = new Map<string, number>();
      for (const r of oldDataRows) {
        const v = String(r[cIdx] ?? '').trim();
        if (!v) continue;
        counts.set(v, (counts.get(v) || 0) + 1);
      }
      let bestVal = '';
      let bestCount = 0;
      for (const [val, cnt] of counts.entries()) {
        if (cnt > bestCount) {
          bestCount = cnt;
          bestVal = val;
        }
      }
      if (bestVal) colModeMap.set(cIdx, bestVal);
    }
  });

  const splitTaxColTokens = new Set([
    'taxchallanno', 'incometaxchallanno', 'আয়করচালাননং', 'আয়করচালান', 'ভ্যাটআয়করচালান', 'ট্যাক্সচালান',
    'taxchallandate', 'incometaxdate', 'আয়করতারিখ', 'আয়করচালানেরতারিখ',
    'taxchallanamount', 'incometaxamount', 'taxamount', 'depositedtaxamount', 'আয়করটাকা', 'আয়করেরপরিমাণ',
    'requiredtaxamount', 'recordedtaxamount', 'রেকর্ডআয়কর',
  ]);

  const existingDateProfile = detectTableDateProfile(existingGrid, localePreferMdy);

  const projectedRows: Array<Array<string | number>> = [targetHeaders];
  for (let rIdx = 1; rIdx < activeRows.length; rIdx++) {
    const srcRow = activeRows[rIdx];
    const rowId = idIncomingIdx >= 0 ? String(srcRow[idIncomingIdx] ?? '').trim() : '';
    const mNoKey =
      mainChallanNoIncomingIdx >= 0 ? normChallanNo(String(srcRow[mainChallanNoIncomingIdx] ?? '')) : '';
    const tNoKey =
      taxChallanNoIncomingIdx >= 0 ? normChallanNo(String(srcRow[taxChallanNoIncomingIdx] ?? '')) : '';
    const oldRow =
      (rowId ? oldRowsById.get(rowId) : undefined) ||
      (mNoKey ? oldRowsByChallanNo.get(`M::${mNoKey}`) : undefined) ||
      (tNoKey ? oldRowsByChallanNo.get(`T::${tNoKey}`) : undefined);
    const rowDateStr = dateIncomingIdx >= 0 ? String(srcRow[dateIncomingIdx] ?? '') : '';

    const outRow: Array<string | number> = targetHeaders.map((th, colIdx) => {
      const nh = normColKey(th);
      const isDateCol = isDateColumnHeader(th);
      const colDatePref = existingDateProfile.colPrefByIdx.get(colIdx) || existingDateProfile.tablePref;
      const srcIdx = activeAliasToIncomingIdx.get(nh);
      if (srcIdx !== undefined) {
        const val = srcRow[srcIdx] ?? '';
        if (
          srcIdx === idIncomingIdx &&
          oldRow &&
          existingIdCol >= 0 &&
          String(oldRow[existingIdCol] ?? '').trim() &&
          (String(val).startsWith('ch-ext-') || String(val).startsWith('ch-rec-'))
        ) {
          return String(oldRow[existingIdCol]).trim();
        }
        if (
          String(val).trim() === '' &&
          preserveIfBlankTokens.has(nh) &&
          oldRow &&
          colIdx < existingHeaders.length &&
          String(oldRow[colIdx] ?? '').trim() !== ''
        ) {
          if (isDateCol) return toCleanIsoDate(oldRow[colIdx], colDatePref);
          return typeof oldRow[colIdx] === 'number' ? (oldRow[colIdx] as number) : String(oldRow[colIdx]);
        }
        if (isDateCol && String(val).trim() !== '') {
          return toCleanIsoDate(val, colDatePref);
        }
        return val;
      }
      if (slColTokens.includes(nh)) {
        return rIdx;
      }
      if (fyColTokens.includes(nh)) {
        const oldFy = oldRow && colIdx < existingHeaders.length ? String(oldRow[colIdx] ?? '').trim() : '';
        return oldFy || computeFiscalYearFormatted(rowDateStr, fySampleStyle);
      }
      if (grainColTokens.includes(nh) && payload.grainValues?.[rIdx - 1]) {
        return payload.grainValues[rIdx - 1];
      }
      // Never copy old embedded Tax_Challan_* values onto split challan rows (prevents roundtrip duplication)
      if (payload.key === 'challans' && !useCombinedChallan && splitTaxColTokens.has(nh)) {
        return '';
      }
      if (oldRow && colIdx < existingHeaders.length) {
        const oldVal = oldRow[colIdx];
        if (oldVal !== undefined && oldVal !== null && String(oldVal).trim() !== '') {
          if (isDateCol) return toCleanIsoDate(oldVal, colDatePref);
          return typeof oldVal === 'number' ? oldVal : String(oldVal);
        }
      }
      return colModeMap.get(colIdx) ?? '';
    });
    projectedRows.push(outRow);
  }

  return { startRow: headerRowIdx + 1, rows: projectedRows };
}

const ALLOC_MAIN_APPS_SCRIPT_BODY = `function normTabName_(s) {
  return String(s || '').normalize('NFC').replace(/\\u09AF\\u09BC/g, '\\u09DF').trim().toLowerCase().replace(/[\\s_-]+/g, '');
}

function normColKey_(s) {
  return String(s || '').normalize('NFC').replace(/\\u09AF\\u09BC/g, '\\u09DF').trim().toLowerCase().replace(/[\\s_.\\-/():]+/g, '');
}

function isSummaryOrReportTab_(norm) {
  return norm.indexOf('dashboard') >= 0 || norm.indexOf('summary') >= 0 ||
    norm.indexOf('সারসংক্ষেপ') >= 0 || norm.indexOf('ড্যাশবোর্ড') >= 0 ||
    norm.indexOf('report') >= 0 || norm.indexOf('রিপোর্ট') >= 0 ||
    norm.indexOf('instructions') >= 0 || norm.indexOf('নির্দেশনা') >= 0;
}

function isIncompatiblePartialTab_(tabKey, normTitle) {
  if (!tabKey) return false;
  if (isSummaryOrReportTab_(normTitle)) return true;
  if (tabKey === 'dealerSub') {
    return normTitle.indexOf('fooddealer') >= 0 || normTitle.indexOf('omsdealer') >= 0 ||
      normTitle.indexOf('খাদ্যবান্ধবডিলার') >= 0 || normTitle.indexOf('ওএমএসডিলার') >= 0 ||
      normTitle.indexOf('uno') >= 0 || normTitle.indexOf('upazila') >= 0 || normTitle.indexOf('relief') >= 0 ||
      normTitle.indexOf('ইউএনও') >= 0 || normTitle.indexOf('উপজেলা') >= 0 || normTitle.indexOf('ত্রাণ') >= 0 ||
      normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('dc') >= 0 ||
      normTitle.indexOf('মন্ত্রণাল') >= 0 || normTitle.indexOf('ডিসি') >= 0 ||
      normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 ||
      normTitle.indexOf('challan') >= 0 || normTitle.indexOf('চালান') >= 0 ||
      normTitle.indexOf('project') >= 0 || normTitle.indexOf('প্রকল্প') >= 0;
  }
  if (tabKey === 'foodDealers') return normTitle.indexOf('oms') >= 0 || normTitle.indexOf('sub') >= 0 || normTitle.indexOf('allocation') >= 0;
  if (tabKey === 'omsDealers') return normTitle.indexOf('food') >= 0 || normTitle.indexOf('খাদ্য') >= 0 || normTitle.indexOf('sub') >= 0 || normTitle.indexOf('allocation') >= 0;
  if (tabKey === 'unoSub') {
    return normTitle.indexOf('dealer') >= 0 || normTitle.indexOf('ucf') >= 0 ||
      normTitle.indexOf('ডিলার') >= 0 || normTitle.indexOf('ইউসিএফ') >= 0 ||
      normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 ||
      normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('dc') >= 0 ||
      normTitle.indexOf('মন্ত্রণাল') >= 0 || normTitle.indexOf('ডিসি') >= 0 ||
      normTitle.indexOf('challan') >= 0 || normTitle.indexOf('চালান') >= 0 ||
      normTitle.indexOf('project') >= 0 || normTitle.indexOf('প্রকল্প') >= 0;
  }
  if (tabKey === 'doBooks') return normTitle.indexOf('issue') >= 0 || normTitle.indexOf('ইস্যু') >= 0 || normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('dc') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 || normTitle.indexOf('challan') >= 0;
  if (tabKey === 'doIssue') return normTitle.indexOf('book') >= 0 || normTitle.indexOf('বই') >= 0 || normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('dc') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 || normTitle.indexOf('challan') >= 0;
  if (tabKey === 'challans') return normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('dc') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 || normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 || normTitle.indexOf('project') >= 0;
  if (tabKey === 'ministry') {
    return normTitle.indexOf('dc') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 ||
      normTitle.indexOf('challan') >= 0 || normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 ||
      normTitle.indexOf('project') >= 0 || normTitle.indexOf('প্রকল্প') >= 0 ||
      normTitle.indexOf('ডিসি') >= 0 || normTitle.indexOf('ইউএনও') >= 0 || normTitle.indexOf('উপবরাদ্দ') >= 0;
  }
  if (tabKey === 'dc') {
    return normTitle.indexOf('ministry') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 ||
      normTitle.indexOf('challan') >= 0 || normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 ||
      normTitle.indexOf('project') >= 0 || normTitle.indexOf('প্রকল্প') >= 0 ||
      normTitle.indexOf('মন্ত্রণাল') >= 0 || normTitle.indexOf('ইউএনও') >= 0 || normTitle.indexOf('উপবরাদ্দ') >= 0;
  }
  if (tabKey === 'chairmen' || tabKey === 'fireServices' || tabKey === 'millers' || tabKey === 'rates' || tabKey === 'settings') {
    return normTitle.indexOf('allocation') >= 0 || normTitle.indexOf('uno') >= 0 || normTitle.indexOf('dealer') >= 0 || normTitle.indexOf('dobook') >= 0 || normTitle.indexOf('doissue') >= 0 || normTitle.indexOf('challan') >= 0 || normTitle.indexOf('lsd') >= 0 || normTitle.indexOf('khamar') >= 0 || normTitle.indexOf('emptybag') >= 0 || normTitle.indexOf('account') >= 0;
  }
  if (tabKey === 'lsdKhamars') {
    return normTitle.indexOf('delivery') >= 0 || normTitle.indexOf('বিতরণ') >= 0 || normTitle.indexOf('emptybag') >= 0 || normTitle.indexOf('খালিবস্তা') >= 0 || normTitle.indexOf('setting') >= 0;
  }
  if (tabKey === 'lsdDeliveries') {
    return normTitle.indexOf('khamar') >= 0 || normTitle.indexOf('emptybag') >= 0 || normTitle.indexOf('খালিবস্তা') >= 0 || normTitle.indexOf('setting') >= 0;
  }
  if (tabKey === 'lsdEmptyBags') {
    return normTitle.indexOf('khamar') >= 0 || normTitle.indexOf('delivery') >= 0 || normTitle.indexOf('বিতরণ') >= 0 || normTitle.indexOf('setting') >= 0;
  }
  if (tabKey === 'accountTransactions') {
    return normTitle.indexOf('budget') >= 0 || normTitle.indexOf('বাজেট') >= 0 || normTitle.indexOf('challan') >= 0 || normTitle.indexOf('চালান') >= 0 || normTitle.indexOf('lsd') >= 0;
  }
  if (tabKey === 'accountBudgets') {
    return normTitle.indexOf('ledger') >= 0 || normTitle.indexOf('transaction') >= 0 || normTitle.indexOf('হিসাব') >= 0 || normTitle.indexOf('challan') >= 0 || normTitle.indexOf('চালান') >= 0 || normTitle.indexOf('lsd') >= 0;
  }
  return false;
}

function findMatchingSheets_(ss, t, readOnly) {
  var sheets = ss.getSheets();
  var targets = [];
  var rawTargets = [t.name].concat(Array.isArray(t.aliases) ? t.aliases : []);
  for (var i = 0; i < rawTargets.length; i++) {
    var na = normTabName_(rawTargets[i]);
    if (na && targets.indexOf(na) === -1) targets.push(na);
  }
  var exact = [];
  for (var k = 0; k < targets.length; k++) {
    var tg = targets[k];
    for (var s = 0; s < sheets.length; s++) {
      if (normTabName_(sheets[s].getName()) === tg && exact.indexOf(sheets[s]) === -1) {
        exact.push(sheets[s]);
      }
    }
  }
  if (exact.length > 0) return exact;
  if (!t.exactOnly) {
    var partial = [];
    for (var s2 = 0; s2 < sheets.length; s2++) {
      var nt = normTabName_(sheets[s2].getName());
      if (!nt || isIncompatiblePartialTab_(t.key, nt)) continue;
      for (var k2 = 0; k2 < targets.length; k2++) {
        var tg2 = targets[k2];
        if (tg2.length >= 3 && (nt.indexOf(tg2) >= 0 || tg2.indexOf(nt) >= 0)) {
          partial.push(sheets[s2]);
          break;
        }
      }
    }
    if (partial.length > 0) return partial;
  }
  if (readOnly) return [];
  return [ss.insertSheet(t.name)];
}

function isRedundantPluralDup_(primaryName, candName) {
  var p = normTabName_(primaryName);
  var c = normTabName_(candName);
  if (!p || !c || p === c) return false;
  if (p === 'chairman' && c === 'chairmen') return true;
  if (p.slice(-1) !== 's' && c === p + 's') return true;
  return false;
}

function cellToVal_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM-dd');
  }
  return v === null || v === undefined ? '' : v;
}

function isDateHeaderKey_(h) {
  var nk = normColKey_(h);
  if (!nk || nk === 'createdat' || nk === 'updatedat' || nk === 'timestamp' || nk === 'created') return false;
  var dateKeys = [
    'date','memodate','orderdate','entrydate','dcdate','dcmemodate','unodate','ucfdate','subdate',
    'issuedate','dodate','challandate','mainchallandate','taxchallandate','incometaxdate','incometaxchallandate','podate',
    'তারিখ','স্মারকতারিখ','স্মারকেরতারিখ','ডিসিতারিখ','ডিসিতারিক','উপবরাদ্দতারিখ',
    'ইস্যুতারিখ','ডিওতারিখ','চালানেরতারিখ','জমারতারিখ','আয়করতারিখ','আয়করচালানেরতারিখ','পেঅর্ডারতারিখ'
  ];
  return dateKeys.indexOf(nk) >= 0;
}

function normalizeSheetDateVal_(v, preferMdy) {
  if (v === null || v === undefined || v === '') return '';
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone() || 'Asia/Dhaka', 'yyyy-MM-dd');
  }
  var s = String(v).replace(/[০-৯]/g, function(d) {
    return String('০১২৩৪৫৬৭৮৯'.indexOf(d));
  }).trim();
  if (!s) return '';
  var mIso = s.match(/^(\\d{4})[-/](\\d{1,2})[-/](\\d{1,2})(?:$|[^\\d])/);
  if (mIso) {
    var im = Number(mIso[2]);
    var id = Number(mIso[3]);
    if (im >= 1 && im <= 12 && id >= 1 && id <= 31) {
      return mIso[1] + '-' + (im < 10 ? '0' + im : im) + '-' + (id < 10 ? '0' + id : id);
    }
  }
  var mSlash = s.match(/^(\\d{1,2})([/-])(\\d{1,2})\\2(\\d{4})(?:$|[^\\d])/);
  if (mSlash) {
    var a = Number(mSlash[1]);
    var b = Number(mSlash[3]);
    var yr = mSlash[4];
    var mon;
    var day;
    if (a > 12) { day = a; mon = b; }
    else if (b > 12) { mon = a; day = b; }
    else if (preferMdy) { mon = a; day = b; }
    else { day = a; mon = b; }
    if (mon >= 1 && mon <= 12 && day >= 1 && day <= 31) {
      return yr + '-' + (mon < 10 ? '0' + mon : mon) + '-' + (day < 10 ? '0' + day : day);
    }
  }
  return s;
}

function computeFiscalYear_(dateVal, sampleStyle) {
  var s = String(dateVal || '').trim();
  var m = s.match(/^(\\d{4})-(\\d{2})/);
  var now = new Date();
  var yr = m ? Number(m[1]) : now.getFullYear();
  var mo0 = m ? Number(m[2]) - 1 : now.getMonth();
  var sy = mo0 >= 6 ? yr : yr - 1;
  var ey = sy + 1;
  var useShort = /^\\d{4}-\\d{2}$/.test(String(sampleStyle || '').replace(/[০-৯]/g, function(d) { return String('০১২৩৪৫৬৭৮৯'.indexOf(d)); }).trim());
  var res = useShort ? (sy + '-' + String(ey).slice(2)) : (sy + '-' + ey);
  if (/[০-৯]/.test(String(sampleStyle || ''))) {
    return res.replace(/[0-9]/g, function(d) { return '০১২৩৪৫৬৭৮৯'[Number(d)]; });
  }
  return res;
}

var OLD_ID_FIRST_MAP_ = {
  ministry: ['id','category','memono','memodate','allocationqty','grain','phase','comment','createdat'],
  dc: ['id','category','ministrymemo','dcmemo','dcdate','allocationqty','createdat'],
  dealerSub: ['id','category','sourcememo','unomemo','date','dealername','unionname','salescenter','cardcount','unusedcards','allocationqty','totalamount','taxamount','createdat'],
  grProjects: ['id','category','dcmemo','projectno','projectname','presidentname','unionname','allocationqty','createdat'],
  kabikhaProjects: ['id','category','dcmemo','projectno','projectname','presidentname','unionname','allocationqty','createdat'],
  unoSub: ['id','category','ministrymemo','dcmemo','unomemo','unodate','unionname','recipientname','projectno','projectname','allocationqty','createdat'],
  doBooks: ['id','bookno','startpage','endpage','totalcount','createdat'],
  challans: ['id','challanno','challandate','category','dealername','challantype','bankname','dono','recordedamount','depositedamount','note','createdat','dealerallocationid','dodate','allocationqty']
};

function projectRowsForSheet_(sheet, t, isUsLocale) {
  var rows = t.rows;
  if (
    t.key === 'settings' ||
    t.name === 'Alloc_Settings' ||
    t.key === 'accountsSettings' ||
    t.name === 'Accounts_Settings'
  ) {
    return { startRow: 1, rows: rows };
  }
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 1 || lastCol < 1) {
    return { startRow: 1, rows: rows };
  }
  var existingGrid = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var incomingHeaders = rows[0].map(function(h) { return String(h); });
  var aliasMap = {};
  var ca = t.columnAliases || {};
  for (var j = 0; j < incomingHeaders.length; j++) {
    var hName = incomingHeaders[j];
    var nh = normColKey_(hName);
    if (nh && aliasMap[nh] === undefined) aliasMap[nh] = j;
    var list = ca[hName] || ca[nh] || [];
    for (var a = 0; a < list.length; a++) {
      var na = normColKey_(list[a]);
      if (na && aliasMap[na] === undefined) aliasMap[na] = j;
    }
  }
  var hintTokens = ['id','category','khath','khat','খাত','memo','স্মারক','date','তারিখ','qty','quantity','পরিমাণ','dealer','ডিলার','union','ইউনিয়ন','dono','ডিও','project','প্রকল্প','fy','fiscalyear','অর্থবছর','sl','ক্রমিক','status','অবস্থা'];
  var scanLimit = Math.min(existingGrid.length, 8);
  var headerIdx = 0;
  var bestScore = -1;
  for (var r = 0; r < scanLimit; r++) {
    var row = existingGrid[r] || [];
    var nonEmpty = [];
    for (var c = 0; c < row.length; c++) {
      var sv = String(row[c] === null || row[c] === undefined ? '' : row[c]).trim();
      if (sv !== '') nonEmpty.push(sv);
    }
    if (nonEmpty.length < 2) continue;
    var score = nonEmpty.length;
    for (var n = 0; n < nonEmpty.length; n++) {
      var nk = normColKey_(nonEmpty[n]);
      if (!nk) continue;
      if (aliasMap[nk] !== undefined) score += 6;
      else {
        for (var ht = 0; ht < hintTokens.length; ht++) {
          if (nk === hintTokens[ht] || nk.indexOf(hintTokens[ht]) >= 0) { score += 5; break; }
        }
      }
    }
    if (score > bestScore) { bestScore = score; headerIdx = r; }
  }
  if (bestScore < 6) {
    return { startRow: 1, rows: rows };
  }
  var rawHdr = existingGrid[headerIdx].slice();
  while (rawHdr.length > 0 && String(rawHdr[rawHdr.length - 1] === null || rawHdr[rawHdr.length - 1] === undefined ? '' : rawHdr[rawHdr.length - 1]).trim() === '') {
    rawHdr.pop();
  }
  if (rawHdr.length < 2) {
    return { startRow: 1, rows: rows };
  }
  var existingHeaders = rawHdr.map(function(h) { return String(h === null || h === undefined ? '' : h).trim(); });
  var splitTaxTokens = ['taxchallanno','incometaxchallanno','taxchallannumber','incometaxchallannumber','আয়করচালাননং','আয়করচালান','ভ্যাটআয়করচালান','ট্যাক্সচালান','taxchallandate','incometaxdate','incometaxchallandate','আয়করতারিখ','আয়করচালানেরতারিখ','taxchallanamount','incometaxamount','taxamount','depositedtaxamount','আয়করটাকা','আয়করেরপরিমাণ','requiredtaxamount','recordedtaxamount','রেকর্ডআয়কর'];
  var useCombinedChallan = false;
  if (t.key === 'challans' && Array.isArray(t.combinedRows) && t.combinedColumnAliases) {
    for (var chkEh = 0; chkEh < existingHeaders.length; chkEh++) {
      if (splitTaxTokens.indexOf(normColKey_(existingHeaders[chkEh])) >= 0) {
        useCombinedChallan = true;
        break;
      }
    }
  }
  if (useCombinedChallan) {
    rows = t.combinedRows;
    incomingHeaders = rows[0].map(function(h) { return String(h); });
    aliasMap = {};
    var combCa = t.combinedColumnAliases || {};
    for (var cj = 0; cj < incomingHeaders.length; cj++) {
      var chName = incomingHeaders[cj];
      var cnh = normColKey_(chName);
      if (cnh && aliasMap[cnh] === undefined) aliasMap[cnh] = cj;
      var cList = combCa[chName] || combCa[cnh] || [];
      for (var caIdx = 0; caIdx < cList.length; caIdx++) {
        var cna = normColKey_(cList[caIdx]);
        if (cna && aliasMap[cna] === undefined) aliasMap[cna] = cj;
      }
    }
  }

  var oldDef = OLD_ID_FIRST_MAP_[t.key];
  if (!useCombinedChallan && oldDef && existingHeaders.length === oldDef.length) {
    var allOld = true;
    for (var oi = 0; oi < oldDef.length; oi++) {
      if (normColKey_(existingHeaders[oi]) !== oldDef[oi]) { allOld = false; break; }
    }
    if (allOld) return { startRow: headerIdx + 1, rows: rows };
  }
  var idInIdx = -1;
  var challanTypeInIdx = -1;
  var dateInIdx = -1;
  var mainNoInIdx = -1;
  var taxNoInIdx = -1;
  var dkNorm = t.dateFieldKey ? normColKey_(t.dateFieldKey) : '';
  for (var ii = 0; ii < incomingHeaders.length; ii++) {
    var ink = normColKey_(incomingHeaders[ii]);
    if (ink === 'id') idInIdx = ii;
    if (t.key === 'challans' && !useCombinedChallan && ink === 'challantype') challanTypeInIdx = ii;
    if (t.key === 'challans' && ink === 'challanno') mainNoInIdx = ii;
    if (t.key === 'challans' && useCombinedChallan && ink === 'taxchallanno') taxNoInIdx = ii;
    if (dkNorm && ink === dkNorm) dateInIdx = ii;
  }
  var hasId = false;
  var hasChallanType = false;
  var existingIdCol = -1;
  var existingNoCol = -1;
  var existingTaxNoCol = -1;
  for (var eh = 0; eh < existingHeaders.length; eh++) {
    var mappedIdx = aliasMap[normColKey_(existingHeaders[eh])];
    if (mappedIdx === idInIdx && idInIdx >= 0) {
      hasId = true;
      existingIdCol = eh;
    }
    if (mappedIdx === mainNoInIdx && mainNoInIdx >= 0 && existingNoCol < 0) {
      existingNoCol = eh;
    }
    if (mappedIdx === taxNoInIdx && taxNoInIdx >= 0 && existingTaxNoCol < 0) {
      existingTaxNoCol = eh;
    }
    if (mappedIdx === challanTypeInIdx && challanTypeInIdx >= 0) {
      hasChallanType = true;
    }
  }
  var needsChallanType = false;
  if (t.key === 'challans' && !useCombinedChallan && challanTypeInIdx >= 0 && !hasChallanType) {
    for (var ctr = 1; ctr < rows.length; ctr++) {
      if (String(rows[ctr][challanTypeInIdx] || '').indexOf('আয়কর') >= 0) {
        needsChallanType = true;
        break;
      }
    }
  }
  var targetHeaders = existingHeaders.slice();
  if (!hasId && idInIdx >= 0) targetHeaders.push('id');
  if (needsChallanType) targetHeaders.push('challanType');
  if (t.key === 'accountsBills') {
    var extraBillCols = ['withdrawn','withdrawDate','withdrawMonth','stampDeduction','billKind','salarySubType','salaryBreakdownJson','salaryEmployeeNames','salaryMonth','salaryEmployeeEntriesJson','entriesLocked'];
    for (var eb = 0; eb < extraBillCols.length; eb++) {
      var ebName = extraBillCols[eb];
      var ebNorm = normColKey_(ebName);
      var ebInIdx = -1;
      for (var ii2 = 0; ii2 < incomingHeaders.length; ii2++) {
        if (normColKey_(incomingHeaders[ii2]) === ebNorm) { ebInIdx = ii2; break; }
      }
      if (ebInIdx >= 0) {
        var foundEb = false;
        for (var eh2 = 0; eh2 < targetHeaders.length; eh2++) {
          if (aliasMap[normColKey_(targetHeaders[eh2])] === ebInIdx) { foundEb = true; break; }
        }
        if (!foundEb) targetHeaders.push(ebName);
      }
    }
  }
  if (t.key === 'accountsPayMaster') {
    var extraPmCols = ['deduction','updatedAt'];
    for (var ep = 0; ep < extraPmCols.length; ep++) {
      var epName = extraPmCols[ep];
      var epNorm = normColKey_(epName);
      var epInIdx = -1;
      for (var ii3 = 0; ii3 < incomingHeaders.length; ii3++) {
        if (normColKey_(incomingHeaders[ii3]) === epNorm) { epInIdx = ii3; break; }
      }
      if (epInIdx >= 0) {
        var foundEp = false;
        for (var eh3 = 0; eh3 < targetHeaders.length; eh3++) {
          if (aliasMap[normColKey_(targetHeaders[eh3])] === epInIdx) { foundEp = true; break; }
        }
        if (!foundEp) targetHeaders.push(epName);
      }
    }
  }
  var oldRowsById = {};
  var oldRowsByNo = {};
  var normNoForMatch_ = function(v) {
    return String(v === null || v === undefined ? '' : v).replace(/[০-৯]/g, function(d) {
      return String('০১২৩৪৫৬৭৮৯'.indexOf(d));
    }).trim().replace(/^'+/, '').replace(/[\s]+/g, '').toLowerCase().replace(/^0+(?=\d)/, '');
  };
  var oldDataRows = existingGrid.slice(headerIdx + 1);
  for (var od = 0; od < oldDataRows.length; od++) {
    if (existingIdCol >= 0) {
      var idKey = String(oldDataRows[od][existingIdCol] || '').trim();
      if (idKey) oldRowsById[idKey] = oldDataRows[od];
    }
    if (existingNoCol >= 0) {
      var mk = normNoForMatch_(cellToVal_(oldDataRows[od][existingNoCol]));
      if (mk && !oldRowsByNo['M::' + mk]) oldRowsByNo['M::' + mk] = oldDataRows[od];
    }
    if (existingTaxNoCol >= 0) {
      var tk = normNoForMatch_(cellToVal_(oldDataRows[od][existingTaxNoCol]));
      if (tk && !oldRowsByNo['T::' + tk]) oldRowsByNo['T::' + tk] = oldDataRows[od];
    }
  }
  var fyTokens = ['fiscalyear','fy','session','অর্থবছর'];
  var slTokens = ['sl','slno','serial','serialno','ক্রমিক','ক্রম'];
  var grainTokens = ['grain','commodity','item','foodgrain','শস্য','পণ্য','খাদ্যশস্য'];
  var modeTokens = ['status','state','অবস্থা','upazila','উপজেলা','district','জেলা','office','division','fiscalyear','fy','অর্থবছর'];
  var preserveBlankTokens = ['note','remarks','comment','মন্তব্য','createdat','rate','unitprice','দর','dealerallocationid','suballocationid','allocationid'];
  var fySample = '';
  var colModes = {};
  for (var ci = 0; ci < existingHeaders.length; ci++) {
    var ch = normColKey_(existingHeaders[ci]);
    if (fyTokens.indexOf(ch) >= 0 && !fySample) {
      for (var fr = 0; fr < oldDataRows.length; fr++) {
        var fv = String(oldDataRows[fr][ci] || '').trim();
        if (fv) { fySample = fv; break; }
      }
    }
    var allowMode = false;
    for (var mt = 0; mt < modeTokens.length; mt++) {
      if (ch === modeTokens[mt] || ch.indexOf(modeTokens[mt]) >= 0) { allowMode = true; break; }
    }
    if (allowMode) {
      var counts = {};
      var bestV = '';
      var bestC = 0;
      for (var mr = 0; mr < oldDataRows.length; mr++) {
        var mv = String(cellToVal_(oldDataRows[mr][ci])).trim();
        if (!mv) continue;
        counts[mv] = (counts[mv] || 0) + 1;
        if (counts[mv] > bestC) { bestC = counts[mv]; bestV = mv; }
      }
      if (bestV) colModes[ci] = bestV;
    }
  }
  var out = [targetHeaders];
  var gVals = Array.isArray(t.grainValues) ? t.grainValues : [];
  for (var ri = 1; ri < rows.length; ri++) {
    var srcRow = rows[ri];
    var rid = idInIdx >= 0 ? String(srcRow[idInIdx] || '').trim() : '';
    var rMainNo = mainNoInIdx >= 0 ? normNoForMatch_(srcRow[mainNoInIdx]) : '';
    var rTaxNo = taxNoInIdx >= 0 ? normNoForMatch_(srcRow[taxNoInIdx]) : '';
    var oldRow = (rid && oldRowsById[rid]) || (rMainNo && oldRowsByNo['M::' + rMainNo]) || (rTaxNo && oldRowsByNo['T::' + rTaxNo]) || null;
    var rDate = dateInIdx >= 0 ? String(srcRow[dateInIdx] || '') : '';
    var line = [];
    for (var tj = 0; tj < targetHeaders.length; tj++) {
      var thRaw = targetHeaders[tj];
      var thn = normColKey_(thRaw);
      var isDateCol = isDateHeaderKey_(thRaw);
      var sIdx = aliasMap[thn];
      if (sIdx !== undefined) {
        var cellVal = srcRow[sIdx] === undefined || srcRow[sIdx] === null ? '' : srcRow[sIdx];
        if (sIdx === idInIdx && oldRow && existingIdCol >= 0 && String(oldRow[existingIdCol] || '').trim() !== '' && (String(cellVal).indexOf('ch-ext-') === 0 || String(cellVal).indexOf('ch-rec-') === 0)) {
          line.push(String(oldRow[existingIdCol]).trim());
        } else if (String(cellVal).trim() === '' && preserveBlankTokens.indexOf(thn) >= 0 && oldRow && tj < existingHeaders.length && String(cellToVal_(oldRow[tj])).trim() !== '') {
          line.push(isDateCol ? normalizeSheetDateVal_(oldRow[tj], isUsLocale) : cellToVal_(oldRow[tj]));
        } else {
          line.push(isDateCol ? normalizeSheetDateVal_(cellVal, isUsLocale) : cellVal);
        }
      } else if (slTokens.indexOf(thn) >= 0) {
        line.push(ri);
      } else if (fyTokens.indexOf(thn) >= 0) {
        var oldFy = oldRow && tj < existingHeaders.length ? String(cellToVal_(oldRow[tj])).trim() : '';
        line.push(oldFy || computeFiscalYear_(rDate, fySample));
      } else if (grainTokens.indexOf(thn) >= 0 && gVals[ri - 1]) {
        line.push(gVals[ri - 1]);
      } else if (t.key === 'challans' && !useCombinedChallan && splitTaxTokens.indexOf(thn) >= 0) {
        line.push('');
      } else if (oldRow && tj < existingHeaders.length && String(cellToVal_(oldRow[tj])).trim() !== '') {
        line.push(isDateCol ? normalizeSheetDateVal_(oldRow[tj], isUsLocale) : cellToVal_(oldRow[tj]));
      } else {
        line.push(colModes[tj] !== undefined ? colModes[tj] : '');
      }
    }
    out.push(line);
  }
  return { startRow: headerIdx + 1, rows: out };
}

function openTargetSpreadsheet_(payload) {
  var ss = null;
  var targetSheetId = String((payload && payload.spreadsheetId) || ALLOC_DEFAULT_SPREADSHEET_ID_ || '').trim();
  var openErr = '';
  if (targetSheetId) {
    try {
      ss = SpreadsheetApp.openById(targetSheetId);
    } catch (eOpen) {
      openErr = eOpen && eOpen.message ? eOpen.message : String(eOpen);
    }
  }
  if (!ss) {
    try {
      ss = SpreadsheetApp.getActiveSpreadsheet();
    } catch (_) {}
  }
  return { ss: ss, openErr: openErr };
}

function readAllTabsFromApp_(payload) {
  var opened = openTargetSpreadsheet_(payload);
  if (!opened.ss) {
    return {
      ok: false,
      error: opened.openErr
        ? ('Google Sheet খোলা যায়নি (' + opened.openErr + ')')
        : 'Spreadsheet পাওয়া যায়নি। অ্যাপের ১ নম্বর ঘরে Google Sheet ID দিন।'
    };
  }
  var ss = opened.ss;
  var sheets = ss.getSheets();
  var tables = {};
  var sheetTitles = [];
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i];
    var name = sh.getName();
    sheetTitles.push(name);
    var lastRow = sh.getLastRow();
    var lastCol = sh.getLastColumn();
    if (lastRow < 1 || lastCol < 1) {
      tables[name] = [];
      continue;
    }
    var vals = sh.getRange(1, 1, lastRow, lastCol).getValues();
    tables[name] = vals.map(function(row) {
      return row.map(function(cell) { return cellToVal_(cell); });
    });
  }
  return {
    ok: true,
    title: ss.getName(),
    spreadsheetId: ss.getId(),
    spreadsheetLocale: ss.getSpreadsheetLocale(),
    sheetTitles: sheetTitles,
    tables: tables
  };
}

function syncAllTabsFromApp_(payload) {
  var opened = openTargetSpreadsheet_(payload);
  var ss = opened.ss;
  if (!ss) {
    return {
      ok: false,
      error: opened.openErr
        ? ('Google Sheet খোলা যায়নি (' + opened.openErr + ')')
        : 'Spreadsheet পাওয়া যায়নি। অ্যাপের ১ নম্বর ঘরে Google Sheet ID দিন।'
    };
  }
  var isUsLocale = /^(?:en_US|en_AS|en_GU|en_MH|en_MP|en_PR|en_UM|en_VI|es_US)$/i.test(String(ss.getSpreadsheetLocale() || ''));
  var tabs = Array.isArray(payload && payload.tabs) ? payload.tabs : [];
  var incomingCoreRows = 0;
  for (var cIdx = 0; cIdx < tabs.length; cIdx++) {
    var ct = tabs[cIdx];
    if (!ct || !ct.name || !Array.isArray(ct.rows)) continue;
    if (ct.key === 'settings' || ct.name === 'Alloc_Settings') continue;
    if (ct.rows.length > 1) incomingCoreRows += (ct.rows.length - 1);
  }
  var allowEmpty = Boolean(payload && payload.allowEmptyOverwrite);
  if (incomingCoreRows === 0 && !allowEmpty) {
    for (var chkIdx = 0; chkIdx < tabs.length; chkIdx++) {
      var chkTab = tabs[chkIdx];
      if (!chkTab || !chkTab.name || chkTab.key === 'settings' || chkTab.name === 'Alloc_Settings') continue;
      var existingMatches = findMatchingSheets_(ss, chkTab, true);
      for (var em = 0; em < existingMatches.length; em++) {
        if (existingMatches[em].getLastRow() > 1) {
          return {
            ok: false,
            error: 'অ্যাপে কোনো ডেটা না থাকায় Google Sheet-এর বিদ্যমান ডেটা সুরক্ষার জন্য ওভাররাইট বাতিল করা হয়েছে। আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» চাপুন।'
          };
        }
      }
    }
  }
  var updated = 0;
  var duplicatesToDelete = [];
  for (var i = 0; i < tabs.length; i++) {
    var t = tabs[i];
    if (!t || !t.name || !Array.isArray(t.rows) || t.rows.length === 0) continue;
    var matchedSheets = findMatchingSheets_(ss, t, false);
    var primarySheet = matchedSheets[0];
    var writeSheets = [primarySheet];
    var tHasDataRows = t.rows.length > 1;
    for (var ms = 1; ms < matchedSheets.length; ms++) {
      var candSheet = matchedSheets[ms];
      if (isRedundantPluralDup_(primarySheet.getName(), candSheet.getName())) {
        if (tHasDataRows || candSheet.getLastRow() <= 1) {
          if (duplicatesToDelete.indexOf(candSheet) === -1) {
            duplicatesToDelete.push(candSheet);
          }
        }
      } else {
        writeSheets.push(candSheet);
      }
    }
    for (var s = 0; s < writeSheets.length; s++) {
      var sheet = writeSheets[s];
      if (t.key === 'challans' && !(payload && payload.allowChallanShrink)) {
        var existingRowsCount = sheet.getLastRow();
        var existingColsCount = sheet.getLastColumn();
        if (existingRowsCount > 1 && existingColsCount >= 1) {
          var delKeys = {};
          var rawDel = (payload && Array.isArray(payload.deletedChallanKeys)) ? payload.deletedChallanKeys : [];
          for (var dk = 0; dk < rawDel.length; dk++) {
            delKeys[String(rawDel[dk] || '')] = true;
          }
          var normChNo_ = function(v) {
            var sVal = String(v === null || v === undefined ? '' : v).replace(/[০-৯]/g, function(d) {
              return String('০১২৩৪৫৬৭৮৯'.indexOf(d));
            }).replace(/[\u200B-\u200D\uFEFF]/g, '').trim().replace(/^'+/, '').replace(/[–—]/g, '-').replace(/\s+/g, '').toLowerCase();
            if (!sVal || /^[-_.]+$/.test(sVal) || sVal === 'n/a' || sVal === 'na' || sVal === 'none' || sVal === 'nil' || sVal === 'null' || sVal === 'নেই') return '';
            sVal = sVal.replace(/^(\d+)\.0+$/, '$1').replace(/^0+(?=\d)/, '');
            return /^0+$/.test(sVal) ? '' : sVal;
          };
          var exGrid = sheet.getRange(1, 1, existingRowsCount, existingColsCount).getValues();
          var exHdr = (exGrid[0] || []).map(function(h) { return normColKey_(h); });
          var exNoCol = -1;
          var exTypeCol = -1;
          var exTaxCol = -1;
          for (var ehc = 0; ehc < exHdr.length; ehc++) {
            if (exNoCol < 0 && ['challanno','mainchallanno','challan','চালাননং','চালাননম্বর','মূলচালান'].indexOf(exHdr[ehc]) >= 0) exNoCol = ehc;
            if (exTypeCol < 0 && ['challantype','type','ধরন','চালানেরধরন'].indexOf(exHdr[ehc]) >= 0) exTypeCol = ehc;
            if (exTaxCol < 0 && ['taxchallanno','incometaxchallanno','আয়করচালাননং','আয়করচালান','ভ্যাটআয়করচালান','ট্যাক্সচালান'].indexOf(exHdr[ehc]) >= 0) exTaxCol = ehc;
          }
          if (exNoCol >= 0 || exTaxCol >= 0) {
            var inHdr = (t.rows[0] || []).map(function(h) { return normColKey_(h); });
            var inNoCol = inHdr.indexOf('challanno');
            var inTypeCol = inHdr.indexOf('challantype');
            var incomingKeySet = {};
            for (var ir = 1; ir < t.rows.length; ir++) {
              var inNo = inNoCol >= 0 ? normChNo_(t.rows[ir][inNoCol]) : '';
              var inTp = inTypeCol >= 0 ? String(t.rows[ir][inTypeCol] || 'মূল চালান').trim() : 'মূল চালান';
              if (inNo) incomingKeySet[inNo + '::' + inTp] = true;
            }
            var missingInIncoming = 0;
            for (var er = 1; er < exGrid.length; er++) {
              var exNo = exNoCol >= 0 ? normChNo_(cellToVal_(exGrid[er][exNoCol])) : '';
              var exTpRaw = exTypeCol >= 0 ? String(cellToVal_(exGrid[er][exTypeCol]) || '') : '';
              var exTp = (exTpRaw.indexOf('আয়কর') >= 0 || exTpRaw.toLowerCase().indexOf('tax') >= 0) ? 'আয়কর চালান' : 'মূল চালান';
              if (exNo && !incomingKeySet[exNo + '::' + exTp] && !delKeys[exNo + '::' + exTp]) {
                missingInIncoming++;
              }
              if (exTaxCol >= 0) {
                var exTaxNo = normChNo_(cellToVal_(exGrid[er][exTaxCol]));
                if (exTaxNo && !incomingKeySet[exTaxNo + '::আয়কর চালান'] && !delKeys[exTaxNo + '::আয়কর চালান']) {
                  missingInIncoming++;
                }
              }
            }
            if (missingInIncoming > 0) {
              return {
                ok: false,
                error: 'সুরক্ষা ব্লক: Google Sheet-এ আরও ' + missingInIncoming + 'টি চালান রয়েছে যা আপনার বর্তমান অ্যাপ তালিকায় নেই। আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» বা রিকভারি ব্যবহার করুন।'
              };
            }
          }
        }
      }
      var projected = projectRowsForSheet_(sheet, t, isUsLocale);
      var rows = projected.rows;
      var maxCols = 1;
      for (var r = 0; r < rows.length; r++) {
        if (Array.isArray(rows[r]) && rows[r].length > maxCols) {
          maxCols = rows[r].length;
        }
      }
      var padded = rows.map(function(row) {
        var arr = Array.isArray(row) ? row.slice() : [];
        while (arr.length < maxCols) arr.push('');
        return arr;
      });
      var startRow = projected.startRow || 1;
      var prevLastRow = sheet.getLastRow();
      var prevLastCol = Math.max(sheet.getLastColumn(), maxCols);
      if (startRow === 1) {
        sheet.clearContents();
      } else if (prevLastRow >= startRow) {
        sheet.getRange(startRow, 1, prevLastRow - startRow + 1, prevLastCol).clearContent();
      }
      sheet.getRange(startRow, 1, padded.length, maxCols).setValues(padded);
      if (padded.length > 1) {
        var hdrRow = padded[0] || [];
        for (var dc = 0; dc < hdrRow.length; dc++) {
          if (isDateHeaderKey_(hdrRow[dc])) {
            sheet.getRange(startRow + 1, dc + 1, padded.length - 1, 1).setNumberFormat('yyyy-mm-dd');
          }
        }
      }
      updated++;
    }
  }
  var duplicatesRemoved = 0;
  for (var d = 0; d < duplicatesToDelete.length; d++) {
    try {
      if (ss.getSheets().length > 1) {
        ss.deleteSheet(duplicatesToDelete[d]);
        duplicatesRemoved++;
      }
    } catch (_) {}
  }
  SpreadsheetApp.flush();
  return { ok: true, tabsUpdated: updated, duplicatesRemoved: duplicatesRemoved };
}

function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var action = body.action || '';
    var payload = body.payload || body;
    if (action === 'readAllTabs') {
      return allocJsonOut_(readAllTabsFromApp_(payload));
    }
    if (action !== 'syncAllTabs') {
      return allocJsonOut_({ ok: false, error: 'Unknown action: ' + action });
    }
    return allocJsonOut_(syncAllTabsFromApp_(payload));
  } catch (err) {
    return allocJsonOut_({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function allocJsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

export function buildMainAppsScriptCode(
  rawDefaultSpreadsheetId = '',
  includeDoGet = true
): string {
  const cleanId = extractSpreadsheetId(rawDefaultSpreadsheetId).replace(/['"\\]/g, '');
  const header = `var ALLOC_DEFAULT_SPREADSHEET_ID_ = '${cleanId}';\n\n`;
  const doGetBlock = includeDoGet
    ? `\n\nfunction doGet() {\n  return allocJsonOut_({\n    ok: true,\n    status: 'ready',\n    spreadsheetId: ALLOC_DEFAULT_SPREADSHEET_ID_ || '(from payload)',\n    message: 'Khaddo Boraddo Sync Web App Active'\n  });\n}`
    : '';
  return `${header}${ALLOC_MAIN_APPS_SCRIPT_BODY}${doGetBlock}`;
}

export const ALLOC_MAIN_APPS_SCRIPT_CODE = buildMainAppsScriptCode('', false);

function chunkSettingEntries(key: string, jsonStr: string): Array<[string, string]> {
  const CHUNK_SIZE = 40000;
  if (jsonStr.length <= CHUNK_SIZE) {
    return [[key, jsonStr]];
  }
  const chunks: string[] = [];
  for (let i = 0; i < jsonStr.length; i += CHUNK_SIZE) {
    chunks.push(jsonStr.slice(i, i + CHUNK_SIZE));
  }
  return [
    [key, `__CHUNKED__:${chunks.length}`],
    ...chunks.map((chunk, idx): [string, string] => [`${key}__chunk_${idx}`, chunk]),
  ];
}

function sanitizeSheetPayloadCell(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0;
  }
  if (typeof val === 'boolean') {
    return val ? 'TRUE' : 'FALSE';
  }
  let s = String(val).replace(/\0/g, '');
  if (s.length > 49500) {
    s = s.slice(0, 49500);
  }
  if (
    /^[=+@]/.test(s) ||
    (s.startsWith('-') && !/^-\d+(?:\.\d+)?$/.test(s))
  ) {
    s = `'${s}`;
  }
  return s;
}

function sanitizeSheetPayloadRows(rows: Array<Array<string | number>>): Array<Array<string | number>> {
  return rows.map((row) => row.map((cell) => sanitizeSheetPayloadCell(cell)));
}

export function buildAllocationSheetPayloads(
  db: AllocationDatabase,
  opts?: { skipChallansTab?: boolean }
): BuiltSheetTabPayload[] {
  const grProjectsList = db.projects.filter((r) => r.category === 'জি আর');
  const kabikhaProjectsList = db.projects.filter((r) => r.category !== 'জি আর');
  const ensuredAccounts = ensureAccountsData(db.accounts, db.officer);
  const accountsRows = buildAccountsRowsForTabs(ensuredAccounts);

  const allTabs: BuiltSheetTabPayload[] = [
    {
      key: 'ministry',
      name: ALLOC_SHEET_TABS.ministry.name,
      aliases: ALLOC_SHEET_TABS.ministry.aliases,
      exactOnly: false,
      dateFieldKey: 'memoDate',
      columnAliases: TAB_COLUMN_ALIASES.ministry,
      grainValues: db.ministryAllocations.map((r) => r.grain || resolveGrainForCategory(r.category, db.ministryAllocations)),
      rows: [
        [...ALLOC_SHEET_TABS.ministry.headers],
        ...db.ministryAllocations.map((r) => [
          r.category,
          r.memoNo,
          toCleanIsoDate(r.memoDate),
          r.allocationQty,
          r.grain,
          r.phase ?? '',
          r.comment ?? '',
          r.createdAt,
          r.id,
        ]),
      ],
    },
    {
      key: 'dc',
      name: ALLOC_SHEET_TABS.dc.name,
      aliases: ALLOC_SHEET_TABS.dc.aliases,
      exactOnly: false,
      dateFieldKey: 'dcDate',
      columnAliases: TAB_COLUMN_ALIASES.dc,
      grainValues: db.dcAllocations.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations, r.ministryMemo)),
      rows: [
        [...ALLOC_SHEET_TABS.dc.headers],
        ...db.dcAllocations.map((r) => [
          r.category,
          r.ministryMemo,
          r.dcMemo,
          toCleanIsoDate(r.dcMemoDate),
          r.allocationQty,
          r.createdAt,
          r.id,
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'dealerSub',
      name: ALLOC_SHEET_TABS.dealerSub.name,
      aliases: ALLOC_SHEET_TABS.dealerSub.aliases,
      exactOnly: false,
      dateFieldKey: 'date',
      columnAliases: TAB_COLUMN_ALIASES.dealerSub,
      grainValues: db.dealerSuballocations.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations, r.sourceMemo)),
      rows: [
        [...ALLOC_SHEET_TABS.dealerSub.headers],
        ...db.dealerSuballocations.map((r) => [
          r.category,
          r.sourceMemo,
          r.unoMemo,
          toCleanIsoDate(r.unoDate),
          r.dealerName,
          r.unionName,
          r.salesCenter,
          r.cardCount,
          r.unusedCards,
          r.allocationQty,
          r.totalAmount,
          r.taxAmount,
          r.createdAt,
          r.id,
          r.openingStock ?? '',
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'grProjects',
      name: ALLOC_SHEET_TABS.grProjects.name,
      aliases: ALLOC_SHEET_TABS.grProjects.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.grProjects,
      grainValues: grProjectsList.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations)),
      rows: [
        [...ALLOC_SHEET_TABS.grProjects.headers],
        ...grProjectsList.map((r) => [
          r.category,
          r.dcMemo,
          r.projectNo,
          r.projectName,
          r.presidentName,
          r.unionName,
          r.allocationQty,
          r.createdAt,
          r.id,
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'kabikhaProjects',
      name: ALLOC_SHEET_TABS.kabikhaProjects.name,
      aliases: ALLOC_SHEET_TABS.kabikhaProjects.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.kabikhaProjects,
      grainValues: kabikhaProjectsList.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations)),
      rows: [
        [...ALLOC_SHEET_TABS.kabikhaProjects.headers],
        ...kabikhaProjectsList.map((r) => [
          r.category,
          r.dcMemo,
          r.projectNo,
          r.projectName,
          r.presidentName,
          r.unionName,
          r.allocationQty,
          r.createdAt,
          r.id,
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'unoSub',
      name: ALLOC_SHEET_TABS.unoSub.name,
      aliases: ALLOC_SHEET_TABS.unoSub.aliases,
      exactOnly: false,
      dateFieldKey: 'unoDate',
      columnAliases: TAB_COLUMN_ALIASES.unoSub,
      grainValues: db.unoSuballocations.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations, r.ministryMemo)),
      rows: [
        [...ALLOC_SHEET_TABS.unoSub.headers],
        ...db.unoSuballocations.map((r) => [
          r.category,
          r.ministryMemo,
          r.dcMemo,
          r.unoMemo,
          toCleanIsoDate(r.unoDate),
          r.unionName,
          r.recipientName,
          r.projectNo ?? '',
          r.projectName ?? '',
          r.allocationQty,
          r.createdAt,
          r.id,
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'doBooks',
      name: ALLOC_SHEET_TABS.doBooks.name,
      aliases: ALLOC_SHEET_TABS.doBooks.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.doBooks,
      rows: [
        [...ALLOC_SHEET_TABS.doBooks.headers],
        ...db.doBooks.map((r) => [
          r.bookNo,
          r.startPage,
          r.endPage,
          r.totalCount,
          r.createdAt,
          r.id,
        ]),
      ],
    },
    {
      key: 'doIssue',
      name: ALLOC_SHEET_TABS.doIssue.name,
      aliases: ALLOC_SHEET_TABS.doIssue.aliases,
      exactOnly: false,
      dateFieldKey: 'issueDate',
      columnAliases: TAB_COLUMN_ALIASES.doIssue,
      grainValues: db.doIssues.map((r) => resolveGrainForCategory(r.category, db.ministryAllocations, r.ministryMemo)),
      rows: [
        [...ALLOC_SHEET_TABS.doIssue.headers],
        ...db.doIssues.map((r) => [
          r.doNo,
          toCleanIsoDate(r.issueDate),
          r.lsdName ?? '',
          r.category,
          r.unionName,
          r.recipientName,
          r.salesCenter ?? '',
          r.allocationQty,
          r.ministryMemo,
          r.dcMemo,
          r.unoMemo,
          r.projectNo ?? '',
          r.dealerAllocationId ?? '',
          r.challanNo ?? '',
          toCleanIsoDate(r.challanDate ?? ''),
          r.challanAmount ?? '',
          r.taxChallanNo ?? '',
          toCleanIsoDate(r.taxChallanDate ?? ''),
          r.taxChallanAmount ?? '',
          r.requiredAmount ?? '',
          r.requiredTaxAmount ?? '',
          r.createdAt,
          r.id,
          r.comment ?? '',
        ]),
      ],
    },
    {
      key: 'challans',
      name: ALLOC_SHEET_TABS.challans.name,
      aliases: ALLOC_SHEET_TABS.challans.aliases,
      exactOnly: false,
      dateFieldKey: 'challanDate',
      columnAliases: TAB_COLUMN_ALIASES.challans,
      combinedColumnAliases: COMBINED_CHALLAN_COLUMN_ALIASES,
      combinedRows: combineChallansForCombinedSheet(db.challans, db.rates),
      rows: [
        [...ALLOC_SHEET_TABS.challans.headers],
        ...sortChallansCleanly(deduplicateChallanRecords(db.challans)).map((r) => [
          r.challanNo,
          toCleanIsoDate(r.challanDate),
          r.category,
          r.dealerName,
          r.challanType,
          r.bankName,
          r.doNo ?? '',
          r.recordedAmount,
          r.depositedAmount,
          r.note ?? '',
          r.createdAt,
          r.dealerAllocationId ?? '',
          toCleanIsoDate(r.doDate ?? ''),
          r.allocationQty ?? '',
          r.sourceRowId || r.id,
        ]),
      ],
    },
    {
      key: 'foodDealers',
      name: ALLOC_SHEET_TABS.foodDealers.name,
      aliases: ALLOC_SHEET_TABS.foodDealers.aliases,
      exactOnly: false,
      dateFieldKey: 'poDate',
      columnAliases: TAB_COLUMN_ALIASES.foodDealers,
      rows: [
        [...ALLOC_SHEET_TABS.foodDealers.headers],
        ...db.foodDealers.map((r) => [
          r.id,
          r.dealerName,
          r.fatherName,
          r.nid,
          r.mobile,
          r.unionName,
          r.salesCenter,
          r.cardCount,
          r.totalQty,
          r.poNo,
          toCleanIsoDate(r.poDate),
          r.bankName,
          r.amount,
          r.supervisorName,
          r.supervisorDesignation,
          r.supervisorMobile,
          r.tcbCardCount ?? 0,
        ]),
      ],
    },
    {
      key: 'omsDealers',
      name: ALLOC_SHEET_TABS.omsDealers.name,
      aliases: ALLOC_SHEET_TABS.omsDealers.aliases,
      exactOnly: false,
      dateFieldKey: 'poDate',
      columnAliases: TAB_COLUMN_ALIASES.omsDealers,
      rows: [
        [...ALLOC_SHEET_TABS.omsDealers.headers],
        ...db.omsDealers.map((r) => [
          r.id,
          r.dealerName,
          r.fatherName,
          r.nid,
          r.mobile,
          r.areaType,
          r.unionName,
          r.municipality,
          r.salesCenter,
          r.poNo,
          toCleanIsoDate(r.poDate),
          r.bankName,
          r.amount,
          r.supervisorName,
          r.supervisorDesignation,
          r.supervisorMobile,
          r.tcbCardCount ?? 0,
          r.cardCount ?? 0,
        ]),
      ],
    },
    {
      key: 'chairmen',
      name: ALLOC_SHEET_TABS.chairmen.name,
      aliases: ALLOC_SHEET_TABS.chairmen.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.chairmen,
      rows: [
        [...ALLOC_SHEET_TABS.chairmen.headers],
        ...db.chairmen.map((r) => [
          r.id,
          r.unionName,
          r.chairmanName,
          r.mobile,
          r.supervisorName,
          r.supervisorMobile,
        ]),
      ],
    },
    {
      key: 'fireServices',
      name: ALLOC_SHEET_TABS.fireServices.name,
      aliases: ALLOC_SHEET_TABS.fireServices.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.fireServices,
      rows: [
        [...ALLOC_SHEET_TABS.fireServices.headers],
        ...db.fireServices.map((r) => [
          r.id,
          r.officeName,
          r.divisionName,
          r.riceRate,
          r.wheatRate,
        ]),
      ],
    },
    {
      key: 'millers',
      name: ALLOC_SHEET_TABS.millers.name,
      aliases: ALLOC_SHEET_TABS.millers.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.millers,
      rows: [
        [...ALLOC_SHEET_TABS.millers.headers],
        ...(db.millers || []).map((r) => [
          r.id,
          r.millerName,
          r.millName,
          r.ownerName,
          r.representativeName,
          r.recipientRole || 'mill',
          r.mobile,
          r.unionName,
          r.address,
          r.licenseNo || '',
          r.note || '',
        ]),
      ],
    },
    {
      key: 'rates',
      name: ALLOC_SHEET_TABS.rates.name,
      aliases: ALLOC_SHEET_TABS.rates.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.rates,
      rows: [
        [...ALLOC_SHEET_TABS.rates.headers],
        ...db.rates.map((r) => [r.id, r.category, r.unitPrice, r.taxRate]),
      ],
    },
    {
      key: 'lsdKhamars',
      name: ALLOC_SHEET_TABS.lsdKhamars.name,
      aliases: ALLOC_SHEET_TABS.lsdKhamars.aliases,
      exactOnly: false,
      dateFieldKey: 'receiptDate',
      columnAliases: TAB_COLUMN_ALIASES.lsdKhamars,
      rows: [
        [...ALLOC_SHEET_TABS.lsdKhamars.headers],
        ...(db.lsdKhamars || []).map((k) => [
          k.commodity,
          k.sectorId,
          k.sectorName,
          k.reportGroupLabel ?? '',
          k.godownNo,
          k.khamarNo,
          k.khamalCode ?? '',
          k.khamalSerial ?? '',
          k.khamalCardNo ?? '',
          toCleanIsoDate(k.receiptDate),
          k.bagType,
          k.initialBags,
          k.initialQty,
          k.shortfallQty,
          toCleanIsoDate(k.shortfallDate ?? ''),
          k.shortfallNote ?? '',
          k.comment ?? '',
          k.createdAt,
          k.id,
        ]),
      ],
    },
    {
      key: 'lsdDeliveries',
      name: ALLOC_SHEET_TABS.lsdDeliveries.name,
      aliases: ALLOC_SHEET_TABS.lsdDeliveries.aliases,
      exactOnly: false,
      dateFieldKey: 'deliveryDate',
      columnAliases: TAB_COLUMN_ALIASES.lsdDeliveries,
      rows: [
        [...ALLOC_SHEET_TABS.lsdDeliveries.headers],
        ...(db.lsdDeliveries || []).map((d) => [
          d.deliveryType || 'do',
          toCleanIsoDate(d.deliveryDate),
          d.doId,
          d.doNo,
          d.vInvoiceNo ?? '',
          d.destinationCenter ?? '',
          d.millName ?? '',
          d.category,
          d.commodity,
          d.recipientName,
          d.totalRequestedQty,
          (d.khamarAllocations || [])
            .map((a) => `${a.khamarNo} (${a.godownNo}: ${a.bags}ব/${a.qty}মে.টন)`)
            .join('; '),
          JSON.stringify(d.khamarAllocations || []),
          d.note ?? '',
          d.createdAt,
          d.id,
        ]),
      ],
    },
    {
      key: 'lsdEmptyBags',
      name: ALLOC_SHEET_TABS.lsdEmptyBags.name,
      aliases: ALLOC_SHEET_TABS.lsdEmptyBags.aliases,
      exactOnly: false,
      dateFieldKey: 'entryDate',
      columnAliases: TAB_COLUMN_ALIASES.lsdEmptyBags,
      rows: [
        [...ALLOC_SHEET_TABS.lsdEmptyBags.headers],
        ...(db.lsdEmptyBags || []).map((e) => [
          e.godownNo,
          e.bagType,
          toCleanIsoDate(e.entryDate),
          e.direction,
          e.bags,
          e.shortfallBags ?? 0,
          e.sourceOrNote ?? '',
          e.createdAt,
          e.id,
        ]),
      ],
    },
    {
      key: 'accountTransactions',
      name: ALLOC_SHEET_TABS.accountTransactions.name,
      aliases: ALLOC_SHEET_TABS.accountTransactions.aliases,
      exactOnly: false,
      dateFieldKey: 'date',
      columnAliases: TAB_COLUMN_ALIASES.accountTransactions,
      rows: [
        [...ALLOC_SHEET_TABS.accountTransactions.headers],
        ...(db.accountTransactions || []).map((t) => [
          toCleanIsoDate(t.date),
          t.type,
          t.head,
          t.economicCode ?? '',
          t.partyName ?? '',
          t.voucherOrChallanNo ?? '',
          t.amount,
          t.note ?? '',
          t.createdAt,
          t.id,
        ]),
      ],
    },
    {
      key: 'accountBudgets',
      name: ALLOC_SHEET_TABS.accountBudgets.name,
      aliases: ALLOC_SHEET_TABS.accountBudgets.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.accountBudgets,
      rows: [
        [...ALLOC_SHEET_TABS.accountBudgets.headers],
        ...(db.accountBudgets || []).map((b) => [
          b.fiscalYear,
          b.headName,
          b.economicCode,
          b.allocatedBudget,
          b.id,
        ]),
      ],
    },
    {
      key: 'accountsSettings',
      name: ALLOC_SHEET_TABS.accountsSettings.name,
      aliases: ALLOC_SHEET_TABS.accountsSettings.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsSettings,
      rows: accountsRows.settingsRows,
    },
    {
      key: 'accountsSectors',
      name: ALLOC_SHEET_TABS.accountsSectors.name,
      aliases: ALLOC_SHEET_TABS.accountsSectors.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsSectors,
      rows: accountsRows.sectorsRows,
    },
    {
      key: 'accountsTaxRates',
      name: ALLOC_SHEET_TABS.accountsTaxRates.name,
      aliases: ALLOC_SHEET_TABS.accountsTaxRates.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsTaxRates,
      rows: accountsRows.taxRatesRows,
    },
    {
      key: 'accountsReg1',
      name: ALLOC_SHEET_TABS.accountsReg1.name,
      aliases: ALLOC_SHEET_TABS.accountsReg1.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsReg1,
      rows: accountsRows.reg1Rows,
    },
    {
      key: 'accountsBills',
      name: ALLOC_SHEET_TABS.accountsBills.name,
      aliases: ALLOC_SHEET_TABS.accountsBills.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsBills,
      rows: accountsRows.billsRows,
    },
    {
      key: 'accountsPayMaster',
      name: ALLOC_SHEET_TABS.accountsPayMaster.name,
      aliases: ALLOC_SHEET_TABS.accountsPayMaster.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsPayMaster,
      rows: accountsRows.payMasterRows,
    },
    {
      key: 'accountsSalary',
      name: ALLOC_SHEET_TABS.accountsSalary.name,
      aliases: ALLOC_SHEET_TABS.accountsSalary.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsSalary,
      rows: accountsRows.salaryRows,
    },
    {
      key: 'accountsKha',
      name: ALLOC_SHEET_TABS.accountsKha.name,
      aliases: ALLOC_SHEET_TABS.accountsKha.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsKha,
      rows: accountsRows.khaRows,
    },
    {
      key: 'accountsMexp',
      name: ALLOC_SHEET_TABS.accountsMexp.name,
      aliases: ALLOC_SHEET_TABS.accountsMexp.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsMexp,
      rows: accountsRows.mexpRows,
    },
    {
      key: 'accountsNotes',
      name: ALLOC_SHEET_TABS.accountsNotes.name,
      aliases: ALLOC_SHEET_TABS.accountsNotes.aliases,
      exactOnly: true,
      columnAliases: TAB_COLUMN_ALIASES.accountsNotes,
      rows: accountsRows.notesRows,
    },
    {
      key: 'settings',
      name: ALLOC_SHEET_TABS.settings.name,
      aliases: ALLOC_SHEET_TABS.settings.aliases,
      exactOnly: false,
      columnAliases: TAB_COLUMN_ALIASES.settings,
      rows: [
        [...ALLOC_SHEET_TABS.settings.headers],
        ...chunkSettingEntries('officer', JSON.stringify(db.officer)),
        ...chunkSettingEntries('templates', JSON.stringify(db.templates)),
        ...chunkSettingEntries('reportMemos', JSON.stringify(db.reportMemos || {})),
        ...chunkSettingEntries('allocOrderForms', JSON.stringify(db.allocOrderForms || {})),
        ...chunkSettingEntries('lsdReceiptSectors', JSON.stringify(db.lsdReceiptSectors || DEFAULT_LSD_RECEIPT_SECTORS)),
        ...chunkSettingEntries('lsdKhamars', JSON.stringify(db.lsdKhamars || [])),
        ...chunkSettingEntries('lsdDeliveries', JSON.stringify(db.lsdDeliveries || [])),
        ...chunkSettingEntries('lsdEmptyBags', JSON.stringify(db.lsdEmptyBags || [])),
        ...chunkSettingEntries('lsdSettings', JSON.stringify(db.lsdSettings || DEFAULT_LSD_SETTINGS)),
        ...chunkSettingEntries('accounts', JSON.stringify(ensuredAccounts)),
        ...chunkSettingEntries('accountTransactions', JSON.stringify(db.accountTransactions || [])),
        ...chunkSettingEntries('accountBudgets', JSON.stringify(db.accountBudgets || [])),
        ...chunkSettingEntries('letterTemplates', JSON.stringify(db.letterTemplates || [])),
        ...chunkSettingEntries('savedLetters', JSON.stringify(db.savedLetters || [])),
        ...chunkSettingEntries('officialArchives', JSON.stringify(db.officialArchives || [])),
      ],
    },
  ];
  const selected = opts?.skipChallansTab
    ? allTabs.filter((t) => t.name !== ALLOC_SHEET_TABS.challans.name)
    : allTabs;
  return selected.map((t) => ({
    ...t,
    rows: sanitizeSheetPayloadRows(t.rows),
    ...(t.combinedRows ? { combinedRows: sanitizeSheetPayloadRows(t.combinedRows) } : {}),
  }));
}

export async function writeAllocationDatabaseToOAuthSheet(
  accessToken: string,
  rawSpreadsheetId: string,
  db: AllocationDatabase,
  opts?: {
    skipChallansTab?: boolean;
    allowEmptyOverwrite?: boolean;
    deletedChallanKeys?: string[];
    allowChallanShrink?: boolean;
  }
): Promise<{ ok: boolean; tabsUpdated: number }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) throw new Error('Google Sheet ID নির্বাচন করুন।');

  const meta = await getSpreadsheetMetadata(accessToken, spreadsheetId);
  const payloads = buildAllocationSheetPayloads(db, opts);

  const missingTabs: string[] = [];
  const duplicateTabsToDelete = new Set<string>();
  const writeTargets: Array<{
    payload: BuiltSheetTabPayload;
    targetName: string;
    matchedExisting: boolean;
  }> = [];

  for (const p of payloads) {
    const plan = resolveSheetWritePlan(
      meta.sheetTitles,
      p.name,
      p.aliases,
      !p.exactOnly,
      p.key
    );
    if (plan.writeTitles.length === 0) {
      missingTabs.push(p.name);
      writeTargets.push({ payload: p, targetName: p.name, matchedExisting: false });
    } else {
      for (const mName of plan.writeTitles) {
        writeTargets.push({ payload: p, targetName: mName, matchedExisting: true });
      }
      if (p.rows.length > 1) {
        for (const dupName of plan.duplicatePluralTitles) {
          duplicateTabsToDelete.add(dupName);
        }
      }
    }
  }

  // Read existing sheet headers/rows in a single batchGet before clearing so existing schemas & extra columns are preserved
  const existingTargetNames = writeTargets.filter((t) => t.matchedExisting).map((t) => t.targetName);
  const existingGridMap = new Map<string, unknown[][]>();
  if (existingTargetNames.length > 0) {
    const params = new URLSearchParams();
    existingTargetNames.forEach((name) => {
      params.append('ranges', `'${name.replace(/'/g, "''")}'!A1:ZZ`);
    });
    params.set('majorDimension', 'ROWS');
    params.set('valueRenderOption', 'UNFORMATTED_VALUE');
    try {
      const existingResp = await googleFetch<{ valueRanges?: Array<{ values?: unknown[][] }> }>(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${params.toString()}`,
        accessToken
      );
      (existingResp.valueRanges || []).forEach((vr, idx) => {
        const name = existingTargetNames[idx];
        if (name) existingGridMap.set(name, vr.values || []);
      });
    } catch {
      // If inspecting existing grids fails unexpectedly, proceed safely with default payloads
    }
  }

  const incomingCoreRows = payloads.reduce((sum, p) => {
    if (p.key === 'settings' || p.name === ALLOC_SHEET_TABS.settings.name) return sum;
    return sum + Math.max(0, p.rows.length - 1);
  }, 0);
  if (incomingCoreRows === 0 && !opts?.allowEmptyOverwrite) {
    const sheetHasExistingData = writeTargets.some((t) => {
      if (!t.matchedExisting || t.payload.key === 'settings') return false;
      const grid = existingGridMap.get(t.targetName);
      return Boolean(grid && grid.length > 1);
    });
    if (sheetHasExistingData) {
      throw new Error(
        'অ্যাপে কোনো ডেটা না থাকায় Google Sheet-এর বিদ্যমান ডেটা সুরক্ষার জন্য ওভাররাইট বাতিল করা হয়েছে। আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» চাপুন।'
      );
    }
  }

  const localePreferMdy = isUsSpreadsheetLocale(meta.locale);

  // Unique-challan shrink protection: never silently delete unique challans present on the Google Sheet
  if (!opts?.allowChallanShrink && !opts?.skipChallansTab) {
    const challanTarget = writeTargets.find(
      (t) => t.matchedExisting && t.payload.key === 'challans'
    );
    if (challanTarget) {
      const existingGrid = existingGridMap.get(challanTarget.targetName) || [];
      if (existingGrid.length > 1) {
        const existingUnique = parseChallanRowsFromTable(existingGrid, localePreferMdy);
        const incomingUnique = deduplicateChallanRecords(db.challans);
        const incomingKeys = new Set(
          incomingUnique
            .map((c) => {
              const n = normChallanNo(c.challanNo);
              return n ? `${n}::${c.challanType}` : '';
            })
            .filter(Boolean)
        );
        const deletedKeys = new Set(opts?.deletedChallanKeys || []);
        const missingFromIncoming = existingUnique.filter((c) => {
          const n = normChallanNo(c.challanNo);
          if (!n) return false;
          const k = `${n}::${c.challanType}`;
          return !incomingKeys.has(k) && !deletedKeys.has(k);
        });
        if (missingFromIncoming.length > 0) {
          throw new Error(
            `সুরক্ষা ব্লক: Google Sheet-এ আরও ${toBnDigits(missingFromIncoming.length)}টি চালান (${missingFromIncoming.slice(0, 4).map((c) => c.challanNo).join(', ')}) রয়েছে যা অ্যাপে নেই। এগুলো হারানো ঠেকাতে শিটে ওভাররাইট স্থগিত করা হলো—আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» বা রিকভারি ব্যবহার করুন।`
          );
        }
      }
    }
  }

  const resolvedSheetIdMap: Record<string, number> = { ...meta.sheetIdMap };
  if (missingTabs.length > 0) {
    const addResp = await googleFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missingTabs.map((title) => ({ addSheet: { properties: { title } } })),
      }),
    });
    for (const rep of addResp.replies || []) {
      const props = rep.addSheet?.properties;
      if (props?.title && typeof props.sheetId === 'number') {
        resolvedSheetIdMap[props.title] = props.sheetId;
      }
    }
  }

  const projectedWrites = writeTargets.map((t) => {
    const existingGrid = t.matchedExisting ? existingGridMap.get(t.targetName) || [] : [];
    const projected = projectPayloadRowsForExistingSheet(t.payload, existingGrid, localePreferMdy);
    return {
      targetName: t.targetName,
      startRow: projected.startRow,
      rows: projected.rows,
    };
  });

  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: projectedWrites.map((p) => {
          const esc = p.targetName.replace(/'/g, "''");
          return p.startRow > 1 ? `'${esc}'!A${p.startRow}:ZZ` : `'${esc}'!A:ZZ`;
        }),
      }),
    }
  );

  await googleFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: projectedWrites.map((p) => ({
          range: `'${p.targetName.replace(/'/g, "''")}'!A${p.startRow}`,
          values: p.rows,
        })),
      }),
    }
  );

  // Enforce uniform YYYY-MM-DD DATE numberFormat on every date column so Google Sheets never displays MM-DD-YYYY
  const dateFormatRequests: Array<Record<string, unknown>> = [];
  for (const p of projectedWrites) {
    if (p.rows.length <= 1) continue;
    const sheetId = resolvedSheetIdMap[p.targetName];
    if (typeof sheetId !== 'number') continue;
    const headers = p.rows[0] || [];
    headers.forEach((h, colIdx) => {
      if (!isDateColumnHeader(h)) return;
      dateFormatRequests.push({
        repeatCell: {
          range: {
            sheetId,
            startRowIndex: p.startRow,
            endRowIndex: p.startRow + p.rows.length - 1,
            startColumnIndex: colIdx,
            endColumnIndex: colIdx + 1,
          },
          cell: {
            userEnteredFormat: {
              numberFormat: {
                type: 'DATE',
                pattern: 'yyyy-mm-dd',
              },
            },
          },
          fields: 'userEnteredFormat.numberFormat',
        },
      });
    });
  }

  // Clean up redundant plural (...s) duplicate tabs after primary singular tabs are safely written
  const totalSheetsAfterAdd = meta.sheetTitles.length + missingTabs.length;
  const deleteIds: number[] = [];
  for (const dupTitle of duplicateTabsToDelete) {
    const sid = resolvedSheetIdMap[dupTitle];
    if (typeof sid === 'number' && totalSheetsAfterAdd - deleteIds.length > 1) {
      deleteIds.push(sid);
    }
  }
  const postRequests = [
    ...dateFormatRequests,
    ...deleteIds.map((sheetId) => ({ deleteSheet: { sheetId } })),
  ];
  if (postRequests.length > 0) {
    try {
      await googleFetch(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
        method: 'POST',
        body: JSON.stringify({
          requests: postRequests,
        }),
      });
    } catch {
      // Non-fatal if date cell formatting or deleting duplicate sheet fails
    }
  }

  return { ok: true, tabsUpdated: projectedWrites.length };
}

export async function writeAllocationDatabaseToAppsScript(
  rawAppsScriptUrl: string,
  rawSpreadsheetId: string,
  db: AllocationDatabase,
  opts?: {
    skipChallansTab?: boolean;
    allowEmptyOverwrite?: boolean;
    deletedChallanKeys?: string[];
    allowChallanShrink?: boolean;
  }
): Promise<{ ok: boolean; tabsUpdated: number }> {
  const cleanUrl = rawAppsScriptUrl.trim();
  if (!cleanUrl || (!cleanUrl.startsWith('https://') && !cleanUrl.startsWith('http://'))) {
    throw new Error('সঠিক Apps Script Web App URL (https://script.google.com/...) দিন।');
  }
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  const payloads = buildAllocationSheetPayloads(db, opts);
  const res = await callGasAction<{ tabsUpdated?: number }>(cleanUrl, 'syncAllTabs', {
    spreadsheetId,
    tabs: payloads,
    allowEmptyOverwrite: Boolean(opts?.allowEmptyOverwrite),
    deletedChallanKeys: opts?.deletedChallanKeys || [],
    allowChallanShrink: Boolean(opts?.allowChallanShrink),
  });
  if (!res.ok) {
    throw new Error(res.error || 'Apps Script-এর মাধ্যমে Google Sheet-এ সেভ করা যায়নি।');
  }
  return {
    ok: true,
    tabsUpdated: Number(res.data?.tabsUpdated || payloads.length),
  };
}

export { uid };
