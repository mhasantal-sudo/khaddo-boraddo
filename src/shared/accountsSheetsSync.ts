import {
  DEFAULT_OFFICER_PROFILE,
  type AccountsBill,
  type AccountsBillDeduction,
  type AccountsBillItem,
  type AccountsDataBundle,
  type AccountsKhaEntry,
  type AccountsMexpApprovedBill,
  type AccountsMexpMonth,
  type AccountsMexpRow,
  type AccountsNoteEntry,
  type AccountsOfficeSettings,
  type AccountsPayMasterEntry,
  type AccountsPayMasterItem,
  type AccountsProcurementRates,
  type AccountsReg1Row,
  type AccountsSalaryEmployeeEntry,
  type AccountsSalaryRow,
  type AccountsSector,
  type AccountsTaxRate,
  type OfficerProfileSettings,
} from '../types/allocation';
import {
  DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
  type DriveSpreadsheetFile,
} from '../types/grain';
import { bnToEnDigits, normalizeAccountsDateStr, toIsoDateStr, uid } from './bnUtils';
import {
  DEFAULT_ACCOUNTS_SECTORS,
  accNum,
  createDefaultAccountsData,
  ensureAccountsData,
  k2,
} from './accountsEngine';
import {
  extractSpreadsheetId,
  fetchPublicCsvWithFallback,
  getPublicSpreadsheetMetadata,
  getSpreadsheetMetadata,
  listUserSpreadsheets,
  type SpreadsheetMetadata,
} from './googleSheetsSync';
import { callGasAction } from './gasBridge';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const ACCOUNTS_APP_TABS = {
  accountsSettings: {
    name: 'Accounts_Settings',
    aliases: ['accounts_settings', 'accounts_setting', 'অর্থ_সেটিংস'],
    headers: ['key', 'value'],
  },
  accountsSectors: {
    name: 'Accounts_Sectors',
    aliases: ['accounts_sectors', 'accounts_sector', 'অর্থ_খাত'],
    headers: ['code', 'name'],
  },
  accountsTaxRates: {
    name: 'Accounts_TaxRates',
    aliases: ['accounts_taxrates', 'accounts_tax_rates', 'মূসক_আয়কর'],
    headers: ['code', 'tax', 'vat'],
  },
  accountsReg1: {
    name: 'Accounts_Reg1',
    aliases: ['accounts_reg1', 'রেজিস্টার_১'],
    headers: ['fy', 'code', 'date', 'allotNo', 'allot', 'billNo', 'billAmt', 'sig', 'billId', 'id'],
  },
  accountsBills: {
    name: 'Accounts_Bills',
    aliases: ['accounts_bills', 'accounts_bill', 'টিআর_২১_বিল'],
    headers: [
      'fy',
      'code',
      'title',
      'token',
      'tokenDate',
      'voucher',
      'voucherDate',
      'tin',
      'bin',
      'payee',
      'reward',
      'prev',
      'extra',
      'extraRef',
      'reduce',
      'reduceRef',
      'purta',
      'gross',
      'ded',
      'payable',
      'itemsJson',
      'dedsJson',
      'createdAt',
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
      'id',
    ],
  },
  accountsPayMaster: {
    name: 'Accounts_PayMaster',
    aliases: ['accounts_paymaster', 'বেতন_মাস্টার'],
    headers: ['fy', 'name', 'desig', 'office', 'officeId', 'nid', 'deduction', 'itemsJson', 'updatedAt', 'id'],
  },
  accountsSalary: {
    name: 'Accounts_Salary',
    aliases: ['accounts_salary', 'বেতন_ভাতা_ছক'],
    headers: ['fy', 'name', 'desig', 'monthly', 'annual', 'allowancesJson', 'remark', 'id'],
  },
  accountsKha: {
    name: 'Accounts_Kha',
    aliases: ['accounts_kha', 'চাহিদা_ছক_খ'],
    headers: ['fy', 'code', 'arrears', 'demand', 'remark', 'id'],
  },
  accountsMexp: {
    name: 'Accounts_Mexp',
    aliases: ['accounts_mexp', 'মাসিক_প্রকৃত_ব্যয়'],
    headers: ['fy', 'month', 'memo', 'date', 'rowsJson', 'approvedJson', 'id'],
  },
  accountsNotes: {
    name: 'Accounts_Notes',
    aliases: ['accounts_notes', 'accounts_note', 'অর্থ_নোটস'],
    headers: ['fy', 'key', 'value', 'id'],
  },
} as const;

export type AccountsRawTabKey = keyof typeof ACCOUNTS_APP_TABS;

// External legacy GAS sheet tab names
const LEGACY_GAS_TAB_MATCHERS: Record<AccountsRawTabKey, string[]> = {
  accountsSettings: ['accounts_settings', 'settings', 'সেটিংস'],
  accountsSectors: ['accounts_sectors', 'sectors', 'sector', 'খাত'],
  accountsTaxRates: ['accounts_taxrates', 'tax_rates', 'taxrates', 'tax', 'মূসক'],
  accountsReg1: ['accounts_reg1', 'reg1', 'register1', 'register_1', 'রেজিস্টার১', 'রেজিস্টার-১'],
  accountsBills: ['accounts_bills', 'bills', 'bill', 'বিল'],
  accountsPayMaster: ['accounts_paymaster', 'paymaster', 'pay_master', 'বেতনমাস্টার'],
  accountsSalary: ['accounts_salary', 'salary', 'বেতন'],
  accountsKha: ['accounts_kha', 'kha', 'ছকখ'],
  accountsMexp: ['accounts_mexp', 'mexp', 'monthly_exp', 'মাসিকব্যয়'],
  accountsNotes: ['accounts_notes', 'notes', 'reg2_notes', 'reg2notes', 'নোটস'],
};

function normCol(s: unknown): string {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .trim()
    .toLowerCase()
    .replace(/[\s_.\-/():]+/g, '');
}

function normTab(s: unknown): string {
  return String(s ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

function tryJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') {
    return (raw as T) ?? fallback;
  }
  const s = raw.trim();
  if (!s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

function mapSimpleRows(grid: unknown[][]): Array<Record<string, unknown>> {
  if (!grid || grid.length < 2) return [];
  const rawHeaders = (grid[0] || []).map((h) => String(h ?? '').trim());
  const normHeaders = rawHeaders.map((h) => normCol(h));
  const out: Array<Record<string, unknown>> = [];
  for (let i = 1; i < grid.length; i++) {
    const r = grid[i] || [];
    if (!r.some((c) => String(c ?? '').trim() !== '')) continue;
    const obj: Record<string, unknown> = { __rawRow: r };
    normHeaders.forEach((nh, idx) => {
      const val = r[idx];
      if (nh && obj[nh] === undefined) obj[nh] = val;
      const rh = rawHeaders[idx];
      if (rh && obj[rh] === undefined) obj[rh] = val;
    });
    out.push(obj);
  }
  return out;
}

function pickStr(o: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const nk = normCol(k);
    const val = o[nk] ?? o[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return '';
}

function normalizeFy(raw: unknown, fallbackFy: string): string {
  const clean = bnToEnDigits(String(raw ?? '')).trim();
  if (/^\d{4}-\d{4}$/.test(clean)) return clean;
  return fallbackFy;
}

function normalizeCode(raw: unknown): string {
  return bnToEnDigits(String(raw ?? '')).replace(/\.0+$/, '').trim();
}

function formatDateKeepText(raw: unknown): string {
  if (raw === null || raw === undefined || raw === '') return '';
  if (typeof raw === 'number' && raw > 20000 && raw < 80000) {
    return toIsoDateStr(String(raw));
  }
  return normalizeAccountsDateStr(String(raw));
}

function sanitizeAccountsCell(val: unknown): string | number {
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

function sanitizeAccountsGrid(rows: Array<Array<unknown>>): Array<Array<string | number>> {
  return rows.map((row) => row.map((cell) => sanitizeAccountsCell(cell)));
}

export function buildAccountsRowsForTabs(accounts: AccountsDataBundle): {
  settingsRows: Array<Array<string | number>>;
  sectorsRows: Array<Array<string | number>>;
  taxRatesRows: Array<Array<string | number>>;
  reg1Rows: Array<Array<string | number>>;
  billsRows: Array<Array<string | number>>;
  payMasterRows: Array<Array<string | number>>;
  salaryRows: Array<Array<string | number>>;
  khaRows: Array<Array<string | number>>;
  mexpRows: Array<Array<string | number>>;
  notesRows: Array<Array<string | number>>;
} {
  const s = accounts.settings;
  const settingsPairs: Array<[string, string]> = [
    ['office', s.office || ''],
    ['officeId', s.officeId || ''],
    ['fy', s.fy || ''],
    ['signName', s.signName || ''],
    ['signDesig', s.signDesig || ''],
    ['signPlace', s.signPlace || ''],
    ['rcptName', s.rcptName || ''],
    ['rcptDesig', s.rcptDesig || ''],
    ['rate_bd', String(s.procRatesDefault?.bd || 0)],
    ['rate_ad', String(s.procRatesDefault?.ad || 0)],
    ['rate_bc', String(s.procRatesDefault?.bc || 0)],
    ['rate_ac', String(s.procRatesDefault?.ac || 0)],
    ['procRatesByFyJson', JSON.stringify(s.procRatesByFy || {})],
    ['importedSourceSheetId', s.importedSourceSheetId || ''],
    ['importedSourceSheetTitle', s.importedSourceSheetTitle || ''],
    ['lastImportedAt', s.lastImportedAt || ''],
    ['billsCutoverV1', 'TRUE'],
  ];

  const settingsRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsSettings.headers],
    ...settingsPairs,
  ];

  const sectorsRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsSectors.headers],
    ...accounts.sectors.map((sec) => [sec.code, sec.name]),
  ];

  const taxRatesRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsTaxRates.headers],
    ...Object.entries(accounts.taxRates || {})
      .filter(([, r]) => r && (r.tax !== undefined || r.vat !== undefined))
      .map(([code, r]) => [code, r.tax ?? '', r.vat ?? '']),
  ];

  const reg1Rows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsReg1.headers],
    ...accounts.reg1.map((r) => [
      r.fy,
      r.code,
      normalizeAccountsDateStr(r.date),
      r.allotNo,
      k2(accNum(r.allot)),
      r.billNo,
      k2(accNum(r.billAmt)),
      r.sig,
      r.billId ?? '',
      r.id,
    ]),
  ];

  const billsRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsBills.headers],
    ...accounts.bills.map((b) => {
      const gross = k2((b.items || []).reduce((sum, it) => sum + accNum(it.amt), 0));
      const ded = k2((b.deds || []).reduce((sum, d) => sum + accNum(d.amt), 0));
      return [
        b.fy,
        b.code,
        b.title,
        b.token,
        normalizeAccountsDateStr(b.tokenDate),
        b.voucher,
        normalizeAccountsDateStr(b.voucherDate),
        b.tin,
        b.bin,
        b.payee,
        b.reward,
        k2(accNum(b.prev)),
        k2(accNum(b.extra)),
        b.extraRef,
        k2(accNum(b.reduce)),
        b.reduceRef,
        k2(accNum(b.purta)),
        gross,
        ded,
        k2(gross - ded),
        JSON.stringify(b.items || []),
        JSON.stringify(b.deds || []),
        b.createdAt || '',
        b.withdrawn === false ? 'FALSE' : 'TRUE',
        normalizeAccountsDateStr(b.withdrawDate),
        b.withdrawMonth || '',
        b.stampDeduction !== undefined ? k2(accNum(b.stampDeduction)) : '',
        b.billKind || '',
        b.salarySubType || '',
        b.salaryBreakdown ? JSON.stringify(b.salaryBreakdown) : '',
        b.salaryEmployeeNames ? JSON.stringify(b.salaryEmployeeNames) : '',
        b.salaryMonth || '',
        b.salaryEmployeeEntries ? JSON.stringify(b.salaryEmployeeEntries) : '',
        b.entriesLocked ? 'TRUE' : '',
        b.id,
      ];
    }),
  ];

  const payMasterRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsPayMaster.headers],
    ...accounts.payMaster.map((p) => [
      p.fy,
      p.name,
      p.desig,
      p.office,
      p.officeId,
      p.nid,
      k2(accNum(p.deduction ?? 0)),
      JSON.stringify(p.items || []),
      p.updatedAt || '',
      p.id,
    ]),
  ];

  const salaryRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsSalary.headers],
    ...accounts.salary.map((r) => [
      r.fy,
      r.name,
      r.desig,
      k2(accNum(r.monthly)),
      k2(accNum(r.annual)),
      JSON.stringify((r.c || []).map((v) => k2(accNum(v)))),
      r.remark,
      r.id,
    ]),
  ];

  const khaRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsKha.headers],
    ...accounts.kha.map((k) => [
      k.fy,
      k.code,
      k2(accNum(k.arrears)),
      k2(accNum(k.demand)),
      k.remark,
      k.id,
    ]),
  ];

  const mexpRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsMexp.headers],
    ...accounts.mexp.map((m) => [
      m.fy,
      m.month,
      m.meta?.memo || '',
      normalizeAccountsDateStr(m.meta?.date || ''),
      JSON.stringify(m.rows || []),
      JSON.stringify(m.approved || []),
      m.id,
    ]),
  ];

  const notesRows: Array<Array<string | number>> = [
    [...ACCOUNTS_APP_TABS.accountsNotes.headers],
    ...accounts.notes.map((n) => [n.fy, n.key, n.value, n.id]),
  ];

  return {
    settingsRows: sanitizeAccountsGrid(settingsRows),
    sectorsRows: sanitizeAccountsGrid(sectorsRows),
    taxRatesRows: sanitizeAccountsGrid(taxRatesRows),
    reg1Rows: sanitizeAccountsGrid(reg1Rows),
    billsRows: sanitizeAccountsGrid(billsRows),
    payMasterRows: sanitizeAccountsGrid(payMasterRows),
    salaryRows: sanitizeAccountsGrid(salaryRows),
    khaRows: sanitizeAccountsGrid(khaRows),
    mexpRows: sanitizeAccountsGrid(mexpRows),
    notesRows: sanitizeAccountsGrid(notesRows),
  };
}

export interface AccountsParseCounts {
  sectors: number;
  taxRates: number;
  reg1: number;
  bills: number;
  payMaster: number;
  salary: number;
  kha: number;
  mexpMonths: number;
  notes: number;
}

export function parseAccountsFromRawTables(
  tables: Partial<Record<AccountsRawTabKey, unknown[][]>>,
  matchedTabs: Set<AccountsRawTabKey>,
  currentAccounts?: AccountsDataBundle,
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): { bundle: AccountsDataBundle; counts: AccountsParseCounts } {
  const base = ensureAccountsData(currentAccounts, officer);

  // 1. Settings
  let settings: AccountsOfficeSettings = { ...base.settings };
  if (matchedTabs.has('accountsSettings')) {
    const grid = tables.accountsSettings || [];
    const kv: Record<string, string> = {};
    for (let i = 0; i < grid.length; i++) {
      const row = grid[i] || [];
      const k = String(row[0] ?? '').trim();
      const v = String(row[1] ?? '').trim();
      if (!k) continue;
      if (i === 0 && ['key', 'নাম', 'setting', 'parameter'].includes(normCol(k))) continue;
      kv[k] = v;
    }
    const defaultRates: AccountsProcurementRates = {
      bd: accNum(kv.rate_bd) || settings.procRatesDefault?.bd || 0,
      ad: accNum(kv.rate_ad) || settings.procRatesDefault?.ad || 0,
      bc: accNum(kv.rate_bc) || settings.procRatesDefault?.bc || 0,
      ac: accNum(kv.rate_ac) || settings.procRatesDefault?.ac || 0,
    };
    let procRatesByFy: Record<string, AccountsProcurementRates> = {
      ...(settings.procRatesByFy || {}),
    };
    if (kv.procRatesByFyJson) {
      const parsedMap = tryJsonParse<Record<string, AccountsProcurementRates>>(
        kv.procRatesByFyJson,
        {}
      );
      if (parsedMap && typeof parsedMap === 'object') {
        procRatesByFy = { ...procRatesByFy, ...parsedMap };
      }
    }
    const activeFy = normalizeFy(kv.fy, settings.fy);
    // Also seed activeFy entry in procRatesByFy if flat GAS rates exist and activeFy has no override
    if (
      (defaultRates.bd || defaultRates.ad || defaultRates.bc || defaultRates.ac) &&
      !procRatesByFy[activeFy]
    ) {
      procRatesByFy[activeFy] = { ...defaultRates };
    }
    settings = {
      ...settings,
      office: kv.office || settings.office,
      officeId: kv.officeId ? bnToEnDigits(kv.officeId) : settings.officeId,
      fy: activeFy,
      signName: kv.signName || settings.signName,
      signDesig: kv.signDesig || settings.signDesig,
      signPlace: kv.signPlace || settings.signPlace,
      rcptName: kv.rcptName || settings.rcptName,
      rcptDesig: kv.rcptDesig || settings.rcptDesig,
      procRatesDefault: defaultRates,
      procRatesByFy,
      importedSourceSheetId: kv.importedSourceSheetId || settings.importedSourceSheetId,
      importedSourceSheetTitle: kv.importedSourceSheetTitle || settings.importedSourceSheetTitle,
      lastImportedAt: kv.lastImportedAt || settings.lastImportedAt,
      billsCutoverV1: true,
    };
  }
  settings.billsCutoverV1 = true;
  const fallbackFy = settings.fy;

  // 2. Sectors
  let sectors: AccountsSector[] = [...base.sectors];
  if (matchedTabs.has('accountsSectors')) {
    const grid = tables.accountsSectors || [];
    const parsed: AccountsSector[] = [];
    const seen = new Set<string>();
    const first = grid[0] || [];
    const startIdx =
      first.length >= 2 &&
      ['code', 'কোড', 'অর্থনৈতিককোড', 'economiccode'].includes(normCol(first[0]))
        ? 1
        : 0;
    const headerMapped = startIdx === 1 ? mapSimpleRows(grid) : [];
    if (headerMapped.length > 0) {
      for (const o of headerMapped) {
        const code = normalizeCode(pickStr(o, ['code', 'কোড', 'অর্থনৈতিককোড', 'economiccode']));
        const name = pickStr(o, ['name', 'খাত', 'খাতেরনাম', 'title', 'বিবরণ']);
        if (code && !seen.has(code)) {
          seen.add(code);
          parsed.push({ code, name: name || code });
        }
      }
    } else {
      for (let i = startIdx; i < grid.length; i++) {
        const r = grid[i] || [];
        const code = normalizeCode(r[0]);
        const name = String(r[1] ?? '').trim();
        if (code && !seen.has(code)) {
          seen.add(code);
          parsed.push({ code, name: name || code });
        }
      }
    }
    if (parsed.length > 0) {
      // Ensure defaults aren't accidentally dropped if legacy had partial list
      for (const def of DEFAULT_ACCOUNTS_SECTORS) {
        if (!seen.has(def.code)) {
          seen.add(def.code);
          parsed.push({ ...def });
        }
      }
      sectors = parsed;
    }
  }

  // 3. Tax Rates
  let taxRates: Record<string, AccountsTaxRate> = { ...base.taxRates };
  if (matchedTabs.has('accountsTaxRates')) {
    const rows = mapSimpleRows(tables.accountsTaxRates || []);
    const map: Record<string, AccountsTaxRate> = {};
    for (const o of rows) {
      const code = normalizeCode(pickStr(o, ['code', 'কোড', 'অর্থনৈতিককোড']));
      if (!code) continue;
      const taxStr = pickStr(o, ['tax', 'আয়কর', 'incometax']);
      const vatStr = pickStr(o, ['vat', 'মূসক']);
      const entry: AccountsTaxRate = {};
      if (taxStr !== '') entry.tax = accNum(taxStr);
      if (vatStr !== '') entry.vat = accNum(vatStr);
      if (entry.tax !== undefined || entry.vat !== undefined) {
        map[code] = entry;
      }
    }
    taxRates = map;
  }

  // 4. Reg1
  let reg1: AccountsReg1Row[] = [...base.reg1];
  if (matchedTabs.has('accountsReg1')) {
    const rows = mapSimpleRows(tables.accountsReg1 || []);
    reg1 = rows
      .map((o, i): AccountsReg1Row => ({
        id: pickStr(o, ['id', 'rowid']) || `reg1-${i}-${uid('')}`,
        fy: normalizeFy(pickStr(o, ['fy', 'fiscalyear', 'অর্থবছর']), fallbackFy),
        code: normalizeCode(pickStr(o, ['code', 'কোড', 'অর্থনৈতিককোড'])),
        date: formatDateKeepText(pickStr(o, ['date', 'তারিখ', 'বরাদ্দপ্রাপ্তিরতারিখ'])),
        allotNo: pickStr(o, ['allotno', 'বরাদ্দপত্রনংওতারিখ', 'বরাদ্দনং', 'memono']),
        allot: k2(accNum(pickStr(o, ['allot', 'allotamt', 'প্রাপ্তবরাদ্দ', 'প্রাপ্তবরাদ্দটাকা']))),
        billNo: pickStr(o, ['billno', 'বিলনংওতারিখ', 'বিলনং', 'voucherno']),
        billAmt: k2(accNum(pickStr(o, ['billamt', 'বিলেরটাকা', 'বিলেটাকারপরিমাণ', 'amount']))),
        sig: pickStr(o, ['sig', 'স্বাক্ষর']),
        billId: pickStr(o, ['billid']) || undefined,
      }))
      .filter((r) => r.code && (r.date || r.allotNo || r.allot || r.billNo || r.billAmt || r.sig));
  }

  // 5. Bills
  let bills: AccountsBill[] = [...base.bills];
  if (matchedTabs.has('accountsBills')) {
    const rows = mapSimpleRows(tables.accountsBills || []);
    bills = rows
      .map((o, i): AccountsBill => {
        const jsonPayload = tryJsonParse<Partial<AccountsBill>>(
          pickStr(o, ['json', 'data', 'payload']),
          {}
        );
        const rawItems = tryJsonParse<AccountsBillItem[]>(
          pickStr(o, ['itemsjson', 'items']) || jsonPayload.items || [],
          []
        );
        const rawDeds = tryJsonParse<AccountsBillDeduction[]>(
          pickStr(o, ['dedsjson', 'deds', 'deductions']) || jsonPayload.deds || [],
          []
        );
        const items = Array.isArray(rawItems)
          ? rawItems.map((it) => {
              const rawQty = Number((it as { qty?: unknown }).qty);
              const qty = Number.isFinite(rawQty) && rawQty > 0 ? k2(rawQty) : undefined;
              const unit = typeof (it as { unit?: unknown }).unit === 'string' ? String((it as { unit?: unknown }).unit).trim() : '';
              const productName = typeof it.productName === 'string' ? it.productName.trim() : '';
              const memoNo = typeof it.memoNo === 'string' ? it.memoNo.trim() : '';
              const memoDate = it.memoDate ? normalizeAccountsDateStr(it.memoDate) : '';
              const vendorName = typeof it.vendorName === 'string' ? it.vendorName.trim() : '';
              const memoDesc = typeof it.memoDesc === 'string' ? it.memoDesc.trim() : '';
              return {
                desc: String(it.desc || ''),
                amt: k2(accNum(it.amt)),
                ...(qty !== undefined ? { qty } : {}),
                ...(unit ? { unit } : {}),
                ...(productName ? { productName } : {}),
                ...(memoNo ? { memoNo } : {}),
                ...(memoDate ? { memoDate } : {}),
                ...(vendorName ? { vendorName } : {}),
                ...(memoDesc ? { memoDesc } : {}),
              };
            })
          : [];
        const deds = Array.isArray(rawDeds)
          ? rawDeds.map((d) => ({
              code: normalizeCode(d.code),
              name: String(d.name || ''),
              amt: k2(accNum(d.amt)),
              manual: Boolean(d.manual),
            }))
          : [];
        const rawBreakdown = tryJsonParse<AccountsPayMasterItem[]>(
          pickStr(o, ['salarybreakdownjson', 'salarybreakdown']) || jsonPayload.salaryBreakdown || [],
          []
        );
        const salaryBreakdown = Array.isArray(rawBreakdown) && rawBreakdown.length > 0
          ? rawBreakdown.map((sb) => ({
              code: normalizeCode(sb.code),
              name: String(sb.name || ''),
              amt: k2(accNum(sb.amt)),
            }))
          : undefined;
        const rawEmpNames = tryJsonParse<string[]>(
          pickStr(o, ['salaryemployeenames']) || jsonPayload.salaryEmployeeNames || [],
          []
        );
        const salaryEmployeeNames = Array.isArray(rawEmpNames) && rawEmpNames.length > 0
          ? rawEmpNames.map((n) => String(n || '').trim()).filter(Boolean)
          : undefined;
        const rawEmpEntries = tryJsonParse<AccountsSalaryEmployeeEntry[]>(
          pickStr(o, ['salaryemployeeentriesjson', 'salaryemployeeentries']) ||
            (jsonPayload as Partial<AccountsBill>).salaryEmployeeEntries ||
            [],
          []
        );
        const salaryEmployeeEntries =
          Array.isArray(rawEmpEntries) && rawEmpEntries.length > 0
            ? rawEmpEntries
                .map((emp) => ({
                  ...(emp.empId ? { empId: String(emp.empId) } : {}),
                  name: String(emp.name || '').trim(),
                  ...(emp.desig ? { desig: String(emp.desig).trim() } : {}),
                  gross: Math.max(0, k2(accNum(emp.gross))),
                  ded: Math.max(0, k2(accNum(emp.ded))),
                  stamp: Math.max(0, k2(accNum(emp.stamp))),
                  net: Math.max(0, k2(accNum(emp.net))),
                  ...(emp.dedNote ? { dedNote: String(emp.dedNote).trim() } : {}),
                  ...(Array.isArray(emp.items) && emp.items.length > 0
                    ? {
                        items: emp.items.map((it) => ({
                          code: normalizeCode(it.code),
                          name: String(it.name || ''),
                          amt: k2(accNum(it.amt)),
                        })),
                      }
                    : {}),
                }))
                .filter((emp) => emp.name)
            : undefined;
        const parsedSalaryMonth =
          pickStr(o, ['salarymonth', 'বেতনেরমাস']) ||
          String((jsonPayload as Partial<AccountsBill>).salaryMonth || '');
        const rawKind = (pickStr(o, ['billkind']) || jsonPayload.billKind || '').toLowerCase();
        const billKind: AccountsBill['billKind'] = rawKind === 'salary' ? 'salary' : undefined;
        const rawSubType = (
          pickStr(o, ['salarysubtype', 'ভাতারধরন']) ||
          (jsonPayload as Partial<AccountsBill>).salarySubType ||
          ''
        ).toLowerCase();
        const salarySubType: AccountsBill['salarySubType'] =
          rawSubType === 'festival' ||
          rawSubType === 'nababarsha' ||
          rawSubType === 'arrear' ||
          rawSubType === 'regular'
            ? rawSubType
            : undefined;
        const rawWithdrawn = pickStr(o, ['withdrawn', 'উত্তোলিত']).toLowerCase();
        const explicitPending = ['false', '0', 'no', 'না', 'অ-উত্তোলিত', 'pending'].includes(
          rawWithdrawn
        );
        const explicitWithdrawn = ['true', '1', 'yes', 'হ্যাঁ', 'উত্তোলিত'].includes(rawWithdrawn);
        const isWithdrawn = explicitPending
          ? false
          : explicitWithdrawn || jsonPayload.withdrawn !== false;
        const rawLocked = pickStr(o, ['entrieslocked', 'locked']).toLowerCase();
        const isLocked =
          ['true', '1', 'yes', 'হ্যাঁ'].includes(rawLocked) ||
          jsonPayload.entriesLocked === true;
        const parsedTokenDate =
          formatDateKeepText(pickStr(o, ['tokendate']) || jsonPayload.tokenDate) || '';
        const parsedVoucherDate =
          formatDateKeepText(pickStr(o, ['voucherdate']) || jsonPayload.voucherDate) || '';
        const parsedWithdrawDate =
          formatDateKeepText(
            pickStr(o, ['withdrawdate', 'উত্তোলনতারিখ']) || jsonPayload.withdrawDate
          ) || (isWithdrawn ? parsedTokenDate || parsedVoucherDate : '');
        const rawStamp = pickStr(o, ['stampdeduction', 'stamp', 'স্ট্যাম্পকর্তন', 'স্ট্যাম্প']);
        const parsedStamp =
          rawStamp !== ''
            ? Math.max(0, k2(accNum(rawStamp)))
            : jsonPayload.stampDeduction !== undefined
              ? Math.max(0, k2(accNum(jsonPayload.stampDeduction)))
              : undefined;
        return {
          id: pickStr(o, ['id']) || String(jsonPayload.id || `bill-${i}-${uid('')}`),
          fy: normalizeFy(pickStr(o, ['fy', 'fiscalyear']) || jsonPayload.fy, fallbackFy),
          code: normalizeCode(pickStr(o, ['code', 'কোড']) || jsonPayload.code),
          title: pickStr(o, ['title', 'শিরোনাম']) || String(jsonPayload.title || ''),
          token: pickStr(o, ['token', 'টোকেননং']) || String(jsonPayload.token || ''),
          tokenDate: parsedTokenDate,
          voucher: pickStr(o, ['voucher', 'ভাউচারনং']) || String(jsonPayload.voucher || ''),
          voucherDate: parsedVoucherDate,
          tin: pickStr(o, ['tin']) || String(jsonPayload.tin || ''),
          bin: pickStr(o, ['bin']) || String(jsonPayload.bin || ''),
          payee: pickStr(o, ['payee']) || String(jsonPayload.payee || ''),
          reward: pickStr(o, ['reward']) || String(jsonPayload.reward || ''),
          prev: k2(accNum(pickStr(o, ['prev']) || jsonPayload.prev)),
          extra: k2(accNum(pickStr(o, ['extra']) || jsonPayload.extra)),
          extraRef: pickStr(o, ['extraref']) || String(jsonPayload.extraRef || ''),
          reduce: k2(accNum(pickStr(o, ['reduce']) || jsonPayload.reduce)),
          reduceRef: pickStr(o, ['reduceref']) || String(jsonPayload.reduceRef || ''),
          purta: k2(accNum(pickStr(o, ['purta']) || jsonPayload.purta)),
          items: items.length > 0 ? items : [{ desc: '', amt: 0 }],
          deds,
          ...(billKind ? { billKind } : {}),
          ...(salarySubType ? { salarySubType } : {}),
          ...(parsedSalaryMonth ? { salaryMonth: parsedSalaryMonth } : {}),
          ...(salaryBreakdown ? { salaryBreakdown } : {}),
          ...(salaryEmployeeNames ? { salaryEmployeeNames } : {}),
          ...(salaryEmployeeEntries ? { salaryEmployeeEntries } : {}),
          withdrawn: isWithdrawn,
          withdrawDate: parsedWithdrawDate,
          withdrawMonth:
            pickStr(o, ['withdrawmonth', 'উত্তোলনেরমাস']) ||
            String(jsonPayload.withdrawMonth || ''),
          ...(parsedStamp !== undefined ? { stampDeduction: parsedStamp } : {}),
          ...(isLocked ? { entriesLocked: true } : {}),
          createdAt: pickStr(o, ['createdat']) || jsonPayload.createdAt || new Date().toISOString(),
        };
      })
      .filter((b) => b.code || b.title || b.voucher || b.items.some((x) => x.amt > 0));
  }

  // 6. PayMaster (supports both single-person rows AND legacy { fy, rows: "[...]" } array rows)
  let payMaster: AccountsPayMasterEntry[] = [...base.payMaster];
  if (matchedTabs.has('accountsPayMaster')) {
    const rows = mapSimpleRows(tables.accountsPayMaster || []);
    const expanded: AccountsPayMasterEntry[] = [];
    rows.forEach((o, i) => {
      const rowFy = normalizeFy(pickStr(o, ['fy', 'fiscalyear']), fallbackFy);
      const batchArr = tryJsonParse<unknown>(pickStr(o, ['rowsjson', 'rows', 'entries', 'list']), null);
      if (Array.isArray(batchArr)) {
        batchArr.forEach((rawItem, idx) => {
          if (!rawItem || typeof rawItem !== 'object') return;
          const itemObj = rawItem as Partial<AccountsPayMasterEntry>;
          const entryItems = Array.isArray(itemObj.items)
            ? itemObj.items.map((x) => ({
                code: normalizeCode(x?.code),
                name: String(x?.name || ''),
                amt: k2(accNum(x?.amt)),
              }))
            : [];
          const entryName = String(itemObj.name || '').trim();
          if (!entryName && entryItems.length === 0) return;
          const batchDed = Math.max(0, k2(accNum(itemObj.deduction)));
          expanded.push({
            id: String(itemObj.id || '').trim() || `pm-${rowFy}-${i}-${idx}`,
            fy: normalizeFy(itemObj.fy, rowFy),
            name: entryName,
            desig: String(itemObj.desig || '').trim(),
            office: String(itemObj.office || '').trim(),
            officeId: bnToEnDigits(String(itemObj.officeId || '')).trim(),
            nid: String(itemObj.nid || '').trim(),
            ...(batchDed > 0 ? { deduction: batchDed } : {}),
            items: entryItems,
            ...(itemObj.createdAt ? { createdAt: String(itemObj.createdAt) } : {}),
            ...(itemObj.updatedAt ? { updatedAt: String(itemObj.updatedAt) } : {}),
          });
        });
        return;
      }

      const jsonPayload = tryJsonParse<Partial<AccountsPayMasterEntry>>(
        pickStr(o, ['json', 'data']),
        {}
      );
      const rawItems = tryJsonParse<AccountsPayMasterItem[]>(
        pickStr(o, ['itemsjson', 'items']) || jsonPayload.items || [],
        []
      );
      const entryName = pickStr(o, ['name', 'নাম']) || String(jsonPayload.name || '');
      const items = Array.isArray(rawItems)
        ? rawItems.map((x) => ({
            code: normalizeCode(x.code),
            name: String(x.name || ''),
            amt: k2(accNum(x.amt)),
          }))
        : [];
      const rowDed = Math.max(
        0,
        k2(accNum(pickStr(o, ['deduction', 'totaldeduction', 'মোটকর্তন', 'কর্তন']) || jsonPayload.deduction))
      );
      const rowUpdatedAt =
        pickStr(o, ['updatedat', 'lastupdated']) ||
        String(jsonPayload.updatedAt || '');
      if (entryName || items.length > 0) {
        expanded.push({
          id: pickStr(o, ['id']) || `pm-${i}-${uid('')}`,
          fy: normalizeFy(jsonPayload.fy, rowFy),
          name: entryName,
          desig: pickStr(o, ['desig', 'পদবী']) || String(jsonPayload.desig || ''),
          office: pickStr(o, ['office', 'দপ্তর']) || String(jsonPayload.office || ''),
          officeId: pickStr(o, ['officeid']) || String(jsonPayload.officeId || ''),
          nid: pickStr(o, ['nid']) || String(jsonPayload.nid || ''),
          ...(rowDed > 0 ? { deduction: rowDed } : {}),
          items,
          ...(jsonPayload.createdAt ? { createdAt: String(jsonPayload.createdAt) } : {}),
          ...(rowUpdatedAt ? { updatedAt: rowUpdatedAt } : {}),
        });
      }
    });
    payMaster = expanded;
  }

  // 7. Salary
  let salary: AccountsSalaryRow[] = [...base.salary];
  if (matchedTabs.has('accountsSalary')) {
    const rows = mapSimpleRows(tables.accountsSalary || []);
    salary = rows
      .map((o, i): AccountsSalaryRow => {
        const jsonPayload = tryJsonParse<Partial<AccountsSalaryRow>>(
          pickStr(o, ['json', 'data']),
          {}
        );
        let cArr = tryJsonParse<unknown[]>(
          pickStr(o, ['allowancesjson', 'cjson', 'c']) || jsonPayload.c || [],
          []
        );
        if (!Array.isArray(cArr) || cArr.length === 0) {
          cArr = Array.from({ length: 16 }, (_, idx) => pickStr(o, [`c${idx}`]));
        }
        const normalizedC = Array.from({ length: 16 }, (_, idx) => k2(accNum(cArr[idx])));
        return {
          id: pickStr(o, ['id']) || `sal-${i}-${uid('')}`,
          fy: normalizeFy(pickStr(o, ['fy', 'fiscalyear']) || jsonPayload.fy, fallbackFy),
          name: pickStr(o, ['name', 'নাম']) || String(jsonPayload.name || ''),
          desig: pickStr(o, ['desig', 'পদবী']) || String(jsonPayload.desig || ''),
          monthly: k2(accNum(pickStr(o, ['monthly']) || jsonPayload.monthly)),
          annual: k2(accNum(pickStr(o, ['annual']) || jsonPayload.annual)),
          c: normalizedC,
          remark: pickStr(o, ['remark', 'মন্তব্য']) || String(jsonPayload.remark || ''),
        };
      })
      .filter((r) => r.name || r.desig || r.monthly > 0 || r.annual > 0 || r.c.some((v) => v > 0));
  }

  // 8. Kha
  let kha: AccountsKhaEntry[] = [...base.kha];
  if (matchedTabs.has('accountsKha')) {
    const rows = mapSimpleRows(tables.accountsKha || []);
    kha = rows
      .map((o, i): AccountsKhaEntry => ({
        id: pickStr(o, ['id']) || `kha-${i}-${uid('')}`,
        fy: normalizeFy(pickStr(o, ['fy', 'fiscalyear']), fallbackFy),
        code: normalizeCode(pickStr(o, ['code', 'কোড'])),
        arrears: k2(accNum(pickStr(o, ['arrears', 'বকেয়া']))),
        demand: k2(accNum(pickStr(o, ['demand', 'চাহিদা']))),
        remark: pickStr(o, ['remark', 'মন্তব্য']),
      }))
      .filter((k) => k.code && (k.arrears || k.demand || k.remark));
  }

  // 9. Mexp (supports both JSON-per-month format AND flat row-per-sector format!)
  let mexp: AccountsMexpMonth[] = [...base.mexp];
  if (matchedTabs.has('accountsMexp')) {
    const rows = mapSimpleRows(tables.accountsMexp || []);
    const byId = new Map<string, AccountsMexpMonth>();
    for (const o of rows) {
      const fy = normalizeFy(pickStr(o, ['fy', 'fiscalyear']), fallbackFy);
      const month = pickStr(o, ['month', 'মাস']);
      if (!month) continue;
      const id = `${fy}::${month}`;
      const existing = byId.get(id) || {
        id,
        fy,
        month,
        meta: {},
        rows: [],
        approved: [],
      };
      const metaRaw = tryJsonParse<{ memo?: string; date?: string }>(
        pickStr(o, ['metajson', 'meta']),
        {}
      );
      const memo = pickStr(o, ['memo', 'স্মারক']) || metaRaw.memo;
      const date = formatDateKeepText(pickStr(o, ['date', 'তারিখ']) || metaRaw.date);
      if (memo || date) {
        existing.meta = {
          memo: memo || existing.meta.memo || '',
          date: date || existing.meta.date || '',
        };
      }
      const rowsJson = tryJsonParse<AccountsMexpRow[]>(
        pickStr(o, ['rowsjson', 'rows']),
        []
      );
      if (Array.isArray(rowsJson) && rowsJson.length > 0) {
        existing.rows = rowsJson.map((r) => ({
          code: normalizeCode(r.code),
          name: String(r.name || ''),
          cur: k2(accNum(r.cur)),
          note: String(r.note || ''),
          ...(r.manualV2 === true
            ? { manualV2: true, manualDelta: k2(accNum(r.manualDelta)) }
            : {}),
        }));
      } else {
        const code = normalizeCode(pickStr(o, ['code', 'কোড']));
        if (code) {
          existing.rows.push({
            code,
            name: pickStr(o, ['name', 'খাত']) || code,
            cur: k2(accNum(pickStr(o, ['cur', 'amt', 'amount', 'টাকা']))),
            note: pickStr(o, ['note', 'remark', 'মন্তব্য']),
          });
        }
      }
      const appJson = tryJsonParse<AccountsMexpApprovedBill[]>(
        pickStr(o, ['approvedjson', 'approved']),
        []
      );
      if (Array.isArray(appJson) && appJson.length > 0) {
        existing.approved = appJson.map((a) => ({
          id: String(a.id),
          code: normalizeCode(a.code),
          amt: k2(accNum(a.amt)),
        }));
      }
      byId.set(id, existing);
    }
    mexp = Array.from(byId.values());
  }

  // 10. Notes (supports both ['fy','key','value'|'text'] AND Reg2_Notes ['fy','code','remark','sig'])
  let notes: AccountsNoteEntry[] = [...base.notes];
  if (matchedTabs.has('accountsNotes')) {
    const rows = mapSimpleRows(tables.accountsNotes || []);
    const parsedNotes: AccountsNoteEntry[] = [];
    for (let i = 0; i < rows.length; i++) {
      const o = rows[i];
      const fy = normalizeFy(pickStr(o, ['fy', 'fiscalyear']), fallbackFy);
      const rawKey = pickStr(o, ['key', 'নোটকী']);
      const rawVal = pickStr(o, ['value', 'val', 'text', 'মান']);
      if (rawKey) {
        parsedNotes.push({
          id: pickStr(o, ['id']) || `${fy}::${rawKey}`,
          fy,
          key: rawKey,
          value: rawVal,
        });
        continue;
      }
      // Reg2_Notes compatibility: (fy, code, remark, sig)
      const code = normalizeCode(pickStr(o, ['code', 'কোড']));
      const remark = pickStr(o, ['remark', 'মন্তব্য']);
      const sig = pickStr(o, ['sig', 'স্বাক্ষর']);
      if (code) {
        if (remark) {
          parsedNotes.push({ id: `${fy}::reg2:${code}:remark`, fy, key: `reg2:${code}:remark`, value: remark });
        }
        if (sig) {
          parsedNotes.push({ id: `${fy}::reg2:${code}:sig`, fy, key: `reg2:${code}:sig`, value: sig });
        }
      }
    }
    notes = parsedNotes;
  }

  const bundle: AccountsDataBundle = {
    settings,
    sectors,
    taxRates,
    reg1,
    bills,
    salary,
    payMaster,
    kha,
    mexp,
    notes,
  };

  return {
    bundle,
    counts: {
      sectors: sectors.length,
      taxRates: Object.keys(taxRates).length,
      reg1: reg1.length,
      bills: bills.length,
      payMaster: payMaster.length,
      salary: salary.length,
      kha: kha.length,
      mexpMonths: mexp.length,
      notes: notes.length,
    },
  };
}

export interface DiscoveredAccountsSpreadsheet {
  file: DriveSpreadsheetFile;
  meta: SpreadsheetMetadata;
  matchedTabs: string[];
  score: number;
}

export async function discoverAccountsSpreadsheets(
  accessToken: string
): Promise<DiscoveredAccountsSpreadsheet[]> {
  const files = await listUserSpreadsheets(accessToken);
  const sample = files.slice(0, 20);
  const results: DiscoveredAccountsSpreadsheet[] = [];

  for (let i = 0; i < sample.length; i += 5) {
    const chunk = sample.slice(i, i + 5);
    const metas = await Promise.all(
      chunk.map((f) =>
        getSpreadsheetMetadata(accessToken, f.id).catch(() => null)
      )
    );
    for (let j = 0; j < chunk.length; j++) {
      const file = chunk[j];
      const meta = metas[j];
      if (!meta) continue;
      const normTitles = meta.sheetTitles.map((t) => ({ raw: t, norm: normTab(t) }));
      const matchedTabs: string[] = [];
      for (const candidates of Object.values(LEGACY_GAS_TAB_MATCHERS)) {
        const hit = normTitles.find((t) => candidates.some((c) => t.norm === normTab(c)));
        if (hit && !matchedTabs.includes(hit.raw)) matchedTabs.push(hit.raw);
      }
      results.push({
        file,
        meta,
        matchedTabs,
        score: matchedTabs.length,
      });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

async function fetchPublicCsvRaw(spreadsheetId: string, gid?: string, sheetName?: string): Promise<unknown[][]> {
  return fetchPublicCsvWithFallback(spreadsheetId, gid, sheetName);
}

function parseExtraNotesGrid(
  grid: unknown[][],
  fallbackFy: string
): AccountsNoteEntry[] {
  const rows = mapSimpleRows(grid);
  const out: AccountsNoteEntry[] = [];
  for (let i = 0; i < rows.length; i++) {
    const o = rows[i];
    const fy = normalizeFy(pickStr(o, ['fy', 'fiscalyear']), fallbackFy);
    const rawKey = pickStr(o, ['key', 'নোটকী']);
    const rawVal = pickStr(o, ['value', 'val', 'text', 'মান']);
    if (rawKey) {
      out.push({
        id: pickStr(o, ['id']) || `${fy}::${rawKey}`,
        fy,
        key: rawKey,
        value: rawVal,
      });
      continue;
    }
    const code = normalizeCode(pickStr(o, ['code', 'কোড']));
    const remark = pickStr(o, ['remark', 'মন্তব্য']);
    const sig = pickStr(o, ['sig', 'স্বাক্ষর']);
    if (code) {
      if (remark) {
        out.push({
          id: `${fy}::reg2:${code}:remark`,
          fy,
          key: `reg2:${code}:remark`,
          value: remark,
        });
      }
      if (sig) {
        out.push({
          id: `${fy}::reg2:${code}:sig`,
          fy,
          key: `reg2:${code}:sig`,
          value: sig,
        });
      }
    }
  }
  return out;
}

export async function importAccountsFromExternalGoogleSheet(params: {
  rawSpreadsheetIdOrUrl: string;
  accessToken?: string | null;
  appsScriptUrl?: string | null;
  currentAccounts?: AccountsDataBundle;
  officer?: OfficerProfileSettings;
}): Promise<{
  accounts: AccountsDataBundle;
  title: string;
  spreadsheetId: string;
  matchedTabNames: string[];
  counts: AccountsParseCounts;
}> {
  const spreadsheetId = extractSpreadsheetId(params.rawSpreadsheetIdOrUrl);
  if (!spreadsheetId) {
    throw new Error('Google Sheet ID বা লিংক প্রদান করুন।');
  }

  const rawTables: Partial<Record<AccountsRawTabKey, unknown[][]>> = {};
  const extraNotesGrids: unknown[][][] = [];
  const matchedTabs = new Set<AccountsRawTabKey>();
  const matchedTabNames: string[] = [];
  let title = spreadsheetId;

  const matchSheetTab = (
    sheetTitles: string[],
    key: AccountsRawTabKey
  ): string[] => {
    const candidates = LEGACY_GAS_TAB_MATCHERS[key];
    const hits: string[] = [];
    for (const cand of candidates) {
      const nc = normTab(cand);
      for (const st of sheetTitles) {
        if (normTab(st) === nc && !hits.includes(st)) {
          hits.push(st);
        }
      }
    }
    return hits;
  };

  const populateViaGas = async (gasUrl: string): Promise<boolean> => {
    const res = await callGasAction<{
      title?: string;
      spreadsheetId?: string;
      sheetTitles?: string[];
      tables?: Record<string, unknown[][]>;
    }>(gasUrl, 'readAllTabs', { spreadsheetId });
    if (!res.ok || !res.data?.tables) {
      return false;
    }
    title = String(res.data.title || title);
    const tablesMap = res.data.tables || {};
    const sheetTitles = Array.isArray(res.data.sheetTitles)
      ? res.data.sheetTitles
      : Object.keys(tablesMap);
    (Object.keys(ACCOUNTS_APP_TABS) as AccountsRawTabKey[]).forEach((key) => {
      const hits = matchSheetTab(sheetTitles, key);
      if (hits.length === 0) return;
      matchedTabs.add(key);
      if (key === 'accountsNotes') {
        hits.forEach((h, idx) => {
          if (!matchedTabNames.includes(h)) matchedTabNames.push(h);
          const rows = Array.isArray(tablesMap[h]) ? tablesMap[h] : [];
          if (idx === 0) rawTables[key] = rows;
          else extraNotesGrids.push(rows);
        });
      } else {
        const hit = hits[0];
        if (!matchedTabNames.includes(hit)) matchedTabNames.push(hit);
        rawTables[key] = Array.isArray(tablesMap[hit]) ? tablesMap[hit] : [];
      }
    });
    if (matchedTabNames.length === 0 && sheetTitles.length > 0) {
      throw new Error(
        `"${title}" শিটে অর্থ শাখার পরিচিত ট্যাব (যেমন: Reg1, Bills, Settings, Sectors, Mexp) পাওয়া যায়নি। পাওয়া ট্যাব: ${sheetTitles.slice(0, 8).join(', ')}`
      );
    }
    return matchedTabNames.length > 0;
  };

  const fallbackGasUrls = Array.from(
    new Set(
      [params.appsScriptUrl, DEFAULT_ALLOCATION_APPS_SCRIPT_URL]
        .map((u) => String(u || '').trim())
        .filter(Boolean)
    )
  );

  const tryPopulateViaAnyGas = async (): Promise<boolean> => {
    for (const gasUrl of fallbackGasUrls) {
      const ok = await populateViaGas(gasUrl);
      if (ok) return true;
    }
    return false;
  };

  if (params.accessToken) {
    try {
      const meta = await getSpreadsheetMetadata(params.accessToken, spreadsheetId);
      title = meta.title;
      const rangeRefs: Array<{ key: AccountsRawTabKey; title: string; isExtraNote?: boolean }> = [];
      const searchParams = new URLSearchParams();
      (Object.keys(ACCOUNTS_APP_TABS) as AccountsRawTabKey[]).forEach((key) => {
        const hits = matchSheetTab(meta.sheetTitles, key);
        if (hits.length === 0) return;
        matchedTabs.add(key);
        if (key === 'accountsNotes') {
          hits.forEach((hit, idx) => {
            if (!matchedTabNames.includes(hit)) matchedTabNames.push(hit);
            rangeRefs.push({ key, title: hit, isExtraNote: idx > 0 });
            searchParams.append('ranges', `'${hit.replace(/'/g, "''")}'!A1:ZZ`);
          });
        } else {
          const hit = hits[0];
          if (!matchedTabNames.includes(hit)) matchedTabNames.push(hit);
          rangeRefs.push({ key, title: hit });
          searchParams.append('ranges', `'${hit.replace(/'/g, "''")}'!A1:ZZ`);
        }
      });

      if (rangeRefs.length === 0) {
        throw new Error(
          `"${meta.title}" শিটে অর্থ শাখার পরিচিত ট্যাব (যেমন: Reg1, Bills, Settings, Sectors, Mexp) পাওয়া যায়নি। পাওয়া ট্যাব: ${meta.sheetTitles.slice(0, 8).join(', ')}`
        );
      }

      searchParams.set('majorDimension', 'ROWS');
      searchParams.set('valueRenderOption', 'UNFORMATTED_VALUE');
      const res = await fetch(
        `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${searchParams.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${params.accessToken}`,
            Accept: 'application/json',
          },
        }
      );
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(`Google Sheet পড়া যায়নি (HTTP ${res.status}): ${txt.slice(0, 140)}`);
      }
      const json = (await res.json()) as { valueRanges?: Array<{ values?: unknown[][] }> };
      (json.valueRanges || []).forEach((vr, idx) => {
        const ref = rangeRefs[idx];
        if (!ref) return;
        if (ref.isExtraNote) {
          extraNotesGrids.push(vr.values || []);
        } else {
          rawTables[ref.key] = vr.values || [];
        }
      });
    } catch (oauthErr) {
      const okViaGas = await tryPopulateViaAnyGas();
      if (!okViaGas) throw oauthErr;
    }
  } else {
    try {
      const { meta, gidMap } = await getPublicSpreadsheetMetadata(spreadsheetId);
      title = meta.title;
      const jobs: Array<() => Promise<void>> = [];
      (Object.keys(ACCOUNTS_APP_TABS) as AccountsRawTabKey[]).forEach((key) => {
        const hits =
          meta.sheetTitles.length > 0
            ? matchSheetTab(meta.sheetTitles, key)
            : [ACCOUNTS_APP_TABS[key].name];
        if (hits.length === 0) return;
        if (key === 'accountsNotes') {
          hits.forEach((hit, idx) => {
            jobs.push(async () => {
              const rows = await fetchPublicCsvRaw(spreadsheetId, gidMap[hit], hit);
              if (rows.length > 0 || meta.sheetTitles.length > 0) {
                matchedTabs.add(key);
                if (!matchedTabNames.includes(hit)) matchedTabNames.push(hit);
                if (idx === 0) rawTables[key] = rows;
                else extraNotesGrids.push(rows);
              }
            });
          });
        } else {
          const hit = hits[0];
          jobs.push(async () => {
            const rows = await fetchPublicCsvRaw(spreadsheetId, gidMap[hit], hit);
            if (rows.length > 0 || meta.sheetTitles.length > 0) {
              matchedTabs.add(key);
              if (!matchedTabNames.includes(hit)) matchedTabNames.push(hit);
              rawTables[key] = rows;
            }
          });
        }
      });
      if (jobs.length === 0) {
        throw new Error(
          `"${meta.title}" শিটে অর্থ শাখার পরিচিত ট্যাব পাওয়া যায়নি (পাওয়া ট্যাব: ${meta.sheetTitles.slice(0, 8).join(', ')}).`
        );
      }
      let cursor = 0;
      await Promise.all(
        Array.from({ length: Math.min(3, jobs.length) }, async () => {
          while (cursor < jobs.length) {
            const j = jobs[cursor++];
            await j();
          }
        })
      );
      if (matchedTabNames.length === 0) {
        throw new Error(
          `"${meta.title}" শিটে অর্থ শাখার পরিচিত ট্যাব পাওয়া যায়নি।`
        );
      }
    } catch (pubErr) {
      const okViaGas = await tryPopulateViaAnyGas();
      if (!okViaGas) throw pubErr;
    }
  }

  const { bundle, counts } = parseAccountsFromRawTables(
    rawTables,
    matchedTabs,
    params.currentAccounts,
    params.officer
  );

  if (extraNotesGrids.length > 0) {
    const noteMap = new Map<string, AccountsNoteEntry>();
    for (const n of bundle.notes) {
      noteMap.set(n.id, n);
    }
    for (const grid of extraNotesGrids) {
      for (const n of parseExtraNotesGrid(grid, bundle.settings.fy)) {
        noteMap.set(n.id, n);
      }
    }
    bundle.notes = Array.from(noteMap.values());
    counts.notes = bundle.notes.length;
  }

  bundle.settings = {
    ...bundle.settings,
    importedSourceSheetId: spreadsheetId,
    importedSourceSheetTitle: title,
    lastImportedAt: new Date().toISOString(),
  };

  return {
    accounts: bundle,
    title,
    spreadsheetId,
    matchedTabNames,
    counts,
  };
}
