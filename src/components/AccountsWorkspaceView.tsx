import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Armchair,
  ArrowLeft,
  ArrowRight,
  BadgePercent,
  Banknote,
  BookOpen,
  Building2,
  Calculator,
  Car,
  Check,
  ClipboardList,
  Clock,
  CloudDownload,
  CloudUpload,
  Coins,
  Database,
  Edit3,
  FileSpreadsheet,
  FileText,
  FolderSearch,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Layers,
  Mail,
  Megaphone,
  Package,
  PenTool,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldAlert,
  Sparkles,
  Stamp,
  Trash2,
  Users,
  Wallet,
  Wheat,
  Wifi,
  Wrench,
  X,
  Zap,
  CheckCircle2,
} from 'lucide-react';
import type {
  AccountsBill,
  AccountsKhaEntry,
  AccountsMexpMonth,
  AccountsOfficeSettings,
  AccountsPayMasterEntry,
  AccountsProcurementRates,
  AccountsReg1Row,
  AccountsSalaryEmployeeEntry,
  AccountsSalaryRow,
  AccountsTaxRate,
  AllocationDatabase,
  OfficerProfileSettings,
} from '../types/allocation';
import type { DiscoveredAccountsSpreadsheet } from '../shared/accountsSheetsSync';
import { SOURCE_DATA_SPREADSHEET_ID } from '../types/grain';
import type { GoogleAuthUser } from '../shared/googleAuth';
import {
  ACCOUNTS_MONTHS,
  SAL_CODES,
  accNum,
  calcBillTotals,
  computeBudgetGroupTotals,
  computeReg2Totals,
  currentMxMonth,
  ensureAccountsData,
  formatEditableMoneyStr,
  formatInrZeroBn,
  getProcurementRatesForFy,
  k2,
  listAvailableFys,
  normalizeAccountsMonthName,
  resolveAccountsBillMonth,
  isSalaryBillRecord,
  resolveBillSalaryBreakdown,
} from '../shared/accountsEngine';
import {
  bnToEnDigits,
  getEffectiveDefaultFy,
  listFiscalYearOptions,
  normalizeAccountsDateStr,
  toBnDigits,
  toHtmlDateInputValue,
  triggerDatePicker,
} from '../shared/bnUtils';
import {
  buildPreOctSalaryRoster,
  buildSalaryEmployeeRoster,
  distributeSalaryCodesAcrossRoster,
  isOldBasicSalaryMonth,
  parseOldBasicMapFromNotes,
  resolveAuthoritativeSalaryEntries,
  sameSalaryPersonName,
} from '../shared/salaryBillDistribution';
import { AccountsTr21BillView } from './AccountsTr21BillView';
import { AccountsBillWithdrawalView } from './AccountsBillWithdrawalView';
import { AccountsCashBookView } from './AccountsCashBookView';
import {
  KhaScheduleView,
  MexpView,
  PayMasterView,
  ProcurementDemandView,
  Reg1View,
  Reg2View,
  ReimbursementReportView,
  SalaryScheduleView,
  SurrenderView,
} from './AccountsReportsViews';
import { PurchaseRegisterView } from './PurchaseRegisterView';

export type AccountsTabKey =
  | 'allocations'
  | 'bills'
  | 'withdrawals'
  | 'registers'
  | 'schedules'
  | 'reports'
  | 'settings';

type ActionResult = { ok: boolean; message?: string; error?: string };

type ScheduleKey = 'sal' | 'paymaster' | 'kha' | 'cal' | 'bnk';
type ReportKey = 'rep' | 'mexp' | 'surr' | 'cashbook';
type SettingsSubKey =
  | 'settings-office'
  | 'settings-reports'
  | 'settings-tax'
  | 'settings-sectors'
  | 'settings-import';

interface AccountsWorkspaceViewProps {
  db: AllocationDatabase;
  controlledFy?: string;
  onChangeFy?: (fy: string) => void;
  activeTab?: AccountsTabKey;
  onChangeTab?: (tab: AccountsTabKey) => void;
  googleUser?: GoogleAuthUser | null;
  hasGoogleToken?: boolean;
  isSyncingSheets?: boolean;
  onGoogleSignIn?: () => Promise<ActionResult>;
  onPushToSheet?: () => Promise<ActionResult>;
  onUpdateOfficer?: (patch: Partial<OfficerProfileSettings>) => void;
  onUpdateSettings: (patch: Partial<AccountsOfficeSettings>) => ActionResult;
  onSaveProcRatesForFy: (fy: string, rates: AccountsProcurementRates) => ActionResult;
  onAddSector: (code: string, name: string) => ActionResult;
  onDeleteSector: (code: string) => ActionResult;
  onSaveTaxRates: (taxRates: Record<string, AccountsTaxRate>) => ActionResult;
  onSaveReg1Rows: (fy: string, code: string, rows: AccountsReg1Row[]) => ActionResult;
  onSaveBill: (
    bill: Omit<AccountsBill, 'id' | 'createdAt'> & { id?: string; createdAt?: string }
  ) => ActionResult & { billId?: string };
  onDeleteBill: (billId: string) => ActionResult;
  onSaveSalaryRows: (fy: string, rows: AccountsSalaryRow[]) => ActionResult;
  onSavePayMasterEntry: (
    entry: Omit<AccountsPayMasterEntry, 'id' | 'createdAt'> & { id?: string }
  ) => ActionResult;
  onDeletePayMasterEntry: (id: string) => ActionResult;
  onSaveKhaEntries: (fy: string, entries: AccountsKhaEntry[]) => ActionResult;
  onSaveMexpMonth: (monthEntry: AccountsMexpMonth) => ActionResult;
  onSaveNotesPrefix: (
    fy: string,
    prefix: string,
    values: Record<string, string>
  ) => ActionResult;
  onScanDriveSheets: () => Promise<{
    ok: boolean;
    candidates?: DiscoveredAccountsSpreadsheet[];
    error?: string;
  }>;
  onImportOldSheet: (rawIdOrUrl: string) => Promise<ActionResult>;
  pendingCollabCount?: number;
  onOpenCollabPending?: () => void;
}

interface SectorGraphicMeta {
  icon: React.ComponentType<{ className?: string }>;
  tone: string;
}

function getSectorGraphic(code: string, name: string): SectorGraphicMeta {
  const c = bnToEnDigits(code).trim();
  const n = name || '';
  if (c === '4124101') return { icon: Wheat, tone: 'bg-amber-50 text-amber-700 border-amber-200' };
  if (c === '3221108') return { icon: Landmark, tone: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
  if (c === '3111101' || c === '3111201')
    return { icon: Banknote, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' };
  if (c === '3111310') return { icon: Home, tone: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (c === '3111311') return { icon: HeartPulse, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (c === '3111325' || c === '3111335' || c === '3111328')
    return { icon: Sparkles, tone: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' };
  if (c === '3111306') return { icon: BookOpen, tone: 'bg-violet-50 text-violet-700 border-violet-200' };
  if (c.startsWith('31')) return { icon: Users, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  if (c === '3211113' || n.includes('বিদ্যুৎ'))
    return { icon: Zap, tone: 'bg-amber-50 text-amber-700 border-amber-200' };
  if (c === '3211117' || n.includes('টেলিফোন') || n.includes('ইন্টারনেট'))
    return { icon: Wifi, tone: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (c === '3211119' || n.includes('ডাক'))
    return { icon: Mail, tone: 'bg-teal-50 text-teal-700 border-teal-200' };
  if (c === '3211125' || n.includes('প্রচার'))
    return { icon: Megaphone, tone: 'bg-orange-50 text-orange-700 border-orange-200' };
  if (c === '3211129' || n.includes('ভবন ভাড়া'))
    return { icon: Building2, tone: 'bg-slate-100 text-slate-700 border-slate-300' };
  if (c === '3244101' || c === '3244102' || n.includes('ভ্রমণ') || n.includes('বদলী'))
    return { icon: Car, tone: 'bg-lime-50 text-lime-700 border-lime-200' };
  if (c === '3255101' || c === '3258103' || n.includes('কম্পিউটার'))
    return { icon: Laptop, tone: 'bg-violet-50 text-violet-700 border-violet-200' };
  if (c === '3255102' || n.includes('মুদ্রণ'))
    return { icon: Printer, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  if (c === '3255104' || n.includes('স্ট্যাম্প'))
    return { icon: Stamp, tone: 'bg-rose-50 text-rose-700 border-rose-200' };
  if (c === '3255105' || n.includes('মনোহারী'))
    return { icon: PenTool, tone: 'bg-pink-50 text-pink-700 border-pink-200' };
  if (c === '3258102' || n.includes('মেরামত'))
    return { icon: Wrench, tone: 'bg-amber-50 text-amber-800 border-amber-200' };
  if (c === '4112314' || n.includes('আসবাব'))
    return { icon: Armchair, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (c === '4113302' || n.includes('ডাটাবেজ'))
    return { icon: Database, tone: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
  if (c.startsWith('41')) return { icon: Package, tone: 'bg-teal-50 text-teal-700 border-teal-200' };
  return { icon: Coins, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' };
}

export const AccountsWorkspaceView: React.FC<AccountsWorkspaceViewProps> = ({
  db,
  controlledFy,
  onChangeFy,
  activeTab,
  onChangeTab,
  googleUser,
  hasGoogleToken,
  isSyncingSheets,
  onGoogleSignIn,
  onPushToSheet,
  onUpdateOfficer,
  onUpdateSettings,
  onSaveProcRatesForFy,
  onAddSector,
  onDeleteSector,
  onSaveTaxRates,
  onSaveReg1Rows,
  onSaveBill,
  onDeleteBill,
  onSaveSalaryRows,
  onSavePayMasterEntry,
  onDeletePayMasterEntry,
  onSaveKhaEntries,
  onSaveMexpMonth,
  onSaveNotesPrefix,
  onScanDriveSheets,
  onImportOldSheet,
  pendingCollabCount = 0,
  onOpenCollabPending,
}) => {
  const accounts = useMemo(
    () => ensureAccountsData(db.accounts, db.officer),
    [db.accounts, db.officer]
  );

  const [internalTab, setInternalTab] = useState<AccountsTabKey>('allocations');
  const tab = activeTab ?? internalTab;
  const setTab = onChangeTab ?? setInternalTab;

  const toAccountsFyFormat = (raw: string): string => {
    const en = bnToEnDigits(raw).trim();
    const m4 = en.match(/^(\d{4})-(\d{4})$/);
    if (m4) return `${m4[1]}-${m4[2]}`;
    const m2 = en.match(/^(\d{4})-(\d{2})$/);
    if (m2) return `${m2[1]}-${m2[1].slice(0, 2)}${m2[2]}`;
    return en;
  };

  const globalDefaultAccountsFy = useMemo(() => {
    if (controlledFy && controlledFy !== 'ALL') {
      const convertedCtrl = toAccountsFyFormat(controlledFy);
      if (/^\d{4}-\d{4}$/.test(convertedCtrl)) return convertedCtrl;
    }
    if (db.officer?.defaultFiscalYear && db.officer.defaultFiscalYear !== 'AUTO') {
      const converted = toAccountsFyFormat(db.officer.defaultFiscalYear);
      if (/^\d{4}-\d{4}$/.test(converted)) return converted;
    }
    const autoConverted = toAccountsFyFormat(getEffectiveDefaultFy(db.officer));
    return /^\d{4}-\d{4}$/.test(autoConverted) ? autoConverted : accounts.settings.fy;
  }, [controlledFy, db.officer, accounts.settings.fy]);

  const [selectedFy, setSelectedFy] = useState<string>(() => globalDefaultAccountsFy || accounts.settings.fy);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Per-tab local navigation states
  const [allocSearch, setAllocSearch] = useState('');
  const [showAllAllocSectors, setShowAllAllocSectors] = useState(false);
  const [allocEntryCode, setAllocEntryCode] = useState<string | null>(null);

  const [selectedBillCode, setSelectedBillCode] = useState<string | null>(null);
  const [billViewMode, setBillViewMode] = useState<'tr21' | 'salary'>('tr21');
  const [salarySubType, setSalarySubType] = useState<'regular' | 'festival' | 'nababarsha' | 'arrear'>('regular');
  const [salarySelectedEmpIds, setSalarySelectedEmpIds] = useState<Record<string, boolean>>({});
  const [salaryMonth, setSalaryMonth] = useState<string>(() => currentMxMonth());
  const [salaryVoucherNo, setSalaryVoucherNo] = useState('');
  const [salaryVoucherDate, setSalaryVoucherDate] = useState('');
  const [salaryBillTitle, setSalaryBillTitle] = useState(() => `${currentMxMonth()} মাসের বেতন-ভাতাদি বিল`);
  const [salaryPayeeNote, setSalaryPayeeNote] = useState('');
  const [editingSalaryBillId, setEditingSalaryBillId] = useState<string | undefined>(undefined);
  const [editingSavedEmpMap, setEditingSavedEmpMap] = useState<
    Record<string, AccountsSalaryEmployeeEntry>
  >({});
  const [editingSavedCodeSum, setEditingSavedCodeSum] = useState<number | null>(null);
  const [confirmSalaryDelId, setConfirmSalaryDelId] = useState<string | null>(null);
  const [salaryManualAmts, setSalaryManualAmts] = useState<Record<string, string>>({});
  const [specialEmpAmts, setSpecialEmpAmts] = useState<Record<string, string>>({});
  const [arrearEmpBasic, setArrearEmpBasic] = useState<Record<string, string>>({});
  const [arrearEmpHouseRent, setArrearEmpHouseRent] = useState<Record<string, string>>({});
  const [salaryEmpDeds, setSalaryEmpDeds] = useState<Record<string, string>>({});
  const [salaryEmpDedNotes, setSalaryEmpDedNotes] = useState<Record<string, string>>({});
  const [salaryEmpStamps, setSalaryEmpStamps] = useState<Record<string, string>>({});

  const [activeRegisterTarget, setActiveRegisterTarget] = useState<'reg2' | 'cashbook' | 'purchase-reg' | string | null>(null);
  const [activeSchedule, setActiveSchedule] = useState<ScheduleKey | null>(null);
  const [activeReport, setActiveReport] = useState<ReportKey | null>(null);

  const [settingsSub, setSettingsSub] = useState<SettingsSubKey>('settings-office');
  const [settingsReportKey, setSettingsReportKey] = useState<ReportKey>('rep');

  const notify = (ok: boolean, text: string) => {
    setFeedback({ ok, text });
    window.setTimeout(() => setFeedback(null), 5000);
  };

  const handleActionResult = (res: ActionResult) => {
    notify(res.ok, res.ok ? res.message || 'সম্পন্ন!' : res.error || 'ব্যর্থ হয়েছে।');
  };

  useEffect(() => {
    if (globalDefaultAccountsFy) {
      setSelectedFy(globalDefaultAccountsFy);
    } else if (accounts.settings.fy && !selectedFy) {
      setSelectedFy(accounts.settings.fy);
    }
  }, [globalDefaultAccountsFy, accounts.settings.fy]);

  // Reset detail selection cleanly when top tab changes so clicking menus shows icon grids as expected
  useEffect(() => {
    if (tab !== 'allocations') setAllocEntryCode(null);
    if (tab !== 'bills') {
      setBillViewMode('tr21');
      setSelectedBillCode(null);
    }
    if (tab !== 'registers') setActiveRegisterTarget(null);
    if (tab !== 'schedules') setActiveSchedule(null);
    if (tab !== 'reports') setActiveReport(null);
  }, [tab]);

  const availableFys = useMemo(() => {
    const base = new Set(listAvailableFys(accounts));
    for (const fy of listFiscalYearOptions(db)) {
      const conv = toAccountsFyFormat(fy);
      if (/^\d{4}-\d{4}$/.test(conv)) base.add(conv);
    }
    return Array.from(base).sort();
  }, [accounts, db]);
  const normFy = bnToEnDigits(selectedFy || accounts.settings.fy).trim();

  const fyPayMaster = useMemo(
    () => accounts.payMaster.filter((p) => bnToEnDigits(p.fy).trim() === normFy),
    [accounts.payMaster, normFy]
  );

  const fySalaryBills = useMemo(
    () =>
      accounts.bills
        .filter((b) => bnToEnDigits(b.fy).trim() === normFy && isSalaryBillRecord(b))
        .slice()
        .reverse(),
    [accounts.bills, normFy]
  );

  const getPayMasterBasicAndHr = (emp: AccountsPayMasterEntry) => {
    const items = emp.items || [];
    const officerBasic = k2(
      items
        .filter((it) => bnToEnDigits(it.code || '').trim() === '3111101')
        .reduce((s, it) => s + accNum(it.amt), 0)
    );
    const staffBasic = k2(
      items
        .filter((it) => bnToEnDigits(it.code || '').trim() === '3111201')
        .reduce((s, it) => s + accNum(it.amt), 0)
    );
    const basic = officerBasic > 0 ? officerBasic : staffBasic;
    const basicCode: '3111101' | '3111201' = officerBasic > 0 ? '3111101' : '3111201';
    const houseRent = k2(
      items
        .filter((it) => bnToEnDigits(it.code || '').trim() === '3111310')
        .reduce((s, it) => s + accNum(it.amt), 0)
    );
    const hrRatio = basic > 0 && houseRent > 0 ? houseRent / basic : 0;
    return { basic, basicCode, houseRent, hrRatio };
  };

  const defaultTitleForSalarySubType = (
    subType: 'regular' | 'festival' | 'nababarsha' | 'arrear',
    monthStr: string
  ) => {
    if (subType === 'festival') return `${monthStr} মাসের উৎসব ভাতা বিল`;
    if (subType === 'nababarsha') return `${monthStr} মাসের বাংলা নববর্ষ ভাতা বিল`;
    if (subType === 'arrear') return `${monthStr} মাসের বকেয়া বেতন-ভাতাদি বিল`;
    return `${monthStr} মাসের বেতন-ভাতাদি বিল`;
  };

  const openSalaryBillPanel = (
    subType: 'regular' | 'festival' | 'nababarsha' | 'arrear' = 'regular'
  ) => {
    const defMonth = currentMxMonth();
    const allChecked: Record<string, boolean> = {};
    const initDeds: Record<string, string> = {};
    const initSpecial: Record<string, string> = {};
    const initArrBasic: Record<string, string> = {};
    const initArrHr: Record<string, string> = {};
    for (const p of fyPayMaster) {
      allChecked[p.id] = true;
      const { basic, houseRent } = getPayMasterBasicAndHr(p);
      if (subType === 'regular' && accNum(p.deduction) > 0) {
        initDeds[p.id] = String(k2(accNum(p.deduction)));
      }
      if (subType === 'festival') {
        initSpecial[p.id] = basic > 0 ? String(basic) : '0';
      } else if (subType === 'nababarsha') {
        initSpecial[p.id] = basic > 0 ? String(k2(basic * 0.2)) : '0';
      } else if (subType === 'arrear') {
        initArrBasic[p.id] = basic > 0 ? String(basic) : '';
        initArrHr[p.id] = houseRent > 0 ? String(houseRent) : '';
      }
    }
    setSalarySubType(subType);
    setSalarySelectedEmpIds(allChecked);
    setSalaryManualAmts({});
    setSpecialEmpAmts(initSpecial);
    setArrearEmpBasic(initArrBasic);
    setArrearEmpHouseRent(initArrHr);
    setSalaryEmpDeds(initDeds);
    setSalaryEmpDedNotes({});
    setSalaryEmpStamps({});
    setSalaryMonth(defMonth);
    setEditingSalaryBillId(undefined);
    setEditingSavedEmpMap({});
    setEditingSavedCodeSum(null);
    setSalaryVoucherNo('');
    setSalaryVoucherDate('');
    setSalaryBillTitle(defaultTitleForSalarySubType(subType, defMonth));
    setSalaryPayeeNote(
      fyPayMaster.length > 0 ? fyPayMaster.map((p) => p.name).join(', ') : ''
    );
    setBillViewMode('salary');
  };

  const prevSalaryFyRef = useRef(normFy);
  useEffect(() => {
    if (prevSalaryFyRef.current === normFy) return;
    prevSalaryFyRef.current = normFy;
    if (billViewMode === 'salary' && !editingSalaryBillId) {
      const nextChecked: Record<string, boolean> = {};
      const nextDeds: Record<string, string> = {};
      for (const p of fyPayMaster) {
        nextChecked[p.id] = true;
        if (salarySubType === 'regular' && accNum(p.deduction) > 0) {
          nextDeds[p.id] = formatEditableMoneyStr(p.deduction);
        }
      }
      setSalarySelectedEmpIds(nextChecked);
      setSalaryEmpDeds(nextDeds);
    }
  }, [normFy, billViewMode, editingSalaryBillId, fyPayMaster, salarySubType]);

  const editSalaryBill = (sb: AccountsBill) => {
    const subType: 'regular' | 'festival' | 'nababarsha' | 'arrear' =
      sb.salarySubType === 'festival' ||
      sb.salarySubType === 'nababarsha' ||
      sb.salarySubType === 'arrear'
        ? sb.salarySubType
        : 'regular';

    const resolvedAuth = resolveAuthoritativeSalaryEntries({
      bill: sb,
      accounts,
      fallbackFy: normFy,
    });
    const entryList =
      resolvedAuth.entries.length > 0 ? resolvedAuth.entries : sb.salaryEmployeeEntries || [];
    const hintNames = sb.salaryEmployeeNames || [];

    const matchedIds: Record<string, boolean> = {};
    for (const p of fyPayMaster) {
      if (
        (entryList.length === 0 && hintNames.length === 0) ||
        entryList.some(
          (e) => (e.empId && e.empId === p.id) || sameSalaryPersonName(e.name, p.name)
        ) ||
        hintNames.some((n) => sameSalaryPersonName(n, p.name))
      ) {
        matchedIds[p.id] = true;
      }
    }
    if (Object.keys(matchedIds).length === 0) {
      for (const p of fyPayMaster) matchedIds[p.id] = true;
    }

    const manualMap: Record<string, string> = {};
    let codeBreakdownSum = 0;
    for (const row of resolveBillSalaryBreakdown(sb, accounts.sectors)) {
      const clean = bnToEnDigits(row.code || '').trim();
      if (clean) {
        manualMap[clean] = formatEditableMoneyStr(row.amt);
        codeBreakdownSum = k2(codeBreakdownSum + accNum(row.amt));
      }
    }

    const dedMap: Record<string, string> = {};
    const dedNoteMap: Record<string, string> = {};
    const stampMap: Record<string, string> = {};
    const specMap: Record<string, string> = {};
    const arrBasicMap: Record<string, string> = {};
    const arrHrMap: Record<string, string> = {};
    const savedEmpByPmId: Record<string, AccountsSalaryEmployeeEntry> = {};

    for (const pm of fyPayMaster) {
      const { basic, houseRent } = getPayMasterBasicAndHr(pm);
      if (subType === 'festival') specMap[pm.id] = formatEditableMoneyStr(basic);
      else if (subType === 'nababarsha') specMap[pm.id] = formatEditableMoneyStr(k2(basic * 0.2));
      else if (subType === 'arrear') {
        arrBasicMap[pm.id] = formatEditableMoneyStr(basic);
        arrHrMap[pm.id] = formatEditableMoneyStr(houseRent);
      }
    }

    if (entryList.length > 0) {
      entryList.forEach((empEntry) => {
        const pm =
          fyPayMaster.find((p) => empEntry.empId && p.id === empEntry.empId) ||
          fyPayMaster.find((p) => sameSalaryPersonName(p.name, empEntry.name));
        if (pm) {
          savedEmpByPmId[pm.id] = empEntry;
          const effDed = Math.max(0, k2(accNum(empEntry.ded)));
          if (effDed > 0) dedMap[pm.id] = formatEditableMoneyStr(effDed);
          if (empEntry.dedNote) dedNoteMap[pm.id] = empEntry.dedNote;
          stampMap[pm.id] =
            empEntry.stamp !== undefined && accNum(empEntry.stamp) > 0
              ? formatEditableMoneyStr(empEntry.stamp)
              : '0';
          if (subType === 'festival' || subType === 'nababarsha') {
            specMap[pm.id] = formatEditableMoneyStr(empEntry.gross);
          } else if (subType === 'arrear') {
            const bItem = (empEntry.items || []).find((it) => {
              const c = bnToEnDigits(it.code || '').trim();
              return c === '3111101' || c === '3111201';
            });
            const hrItem = (empEntry.items || []).find(
              (it) => bnToEnDigits(it.code || '').trim() === '3111310'
            );
            const { hrRatio } = getPayMasterBasicAndHr(pm);
            if (bItem) {
              arrBasicMap[pm.id] = formatEditableMoneyStr(bItem.amt);
              arrHrMap[pm.id] = hrItem
                ? formatEditableMoneyStr(hrItem.amt)
                : formatEditableMoneyStr(k2(accNum(bItem.amt) * hrRatio));
            } else {
              const gVal = k2(accNum(empEntry.gross));
              const calcB = hrRatio > 0 ? k2(gVal / (1 + hrRatio)) : gVal;
              arrBasicMap[pm.id] = formatEditableMoneyStr(calcB);
              arrHrMap[pm.id] = hrItem
                ? formatEditableMoneyStr(hrItem.amt)
                : formatEditableMoneyStr(k2(gVal - calcB));
            }
          }
        }
      });
    } else if (subType === 'regular') {
      for (const pm of fyPayMaster) {
        if (accNum(pm.deduction) > 0) {
          dedMap[pm.id] = formatEditableMoneyStr(pm.deduction);
        }
      }
    }
    const resolvedM = resolveAccountsBillMonth(sb) || currentMxMonth();
    setSalarySubType(subType);
    setSalarySelectedEmpIds(matchedIds);
    setSalaryManualAmts(manualMap);
    setEditingSavedEmpMap(savedEmpByPmId);
    setEditingSavedCodeSum(codeBreakdownSum > 0 ? codeBreakdownSum : null);
    setSpecialEmpAmts(specMap);
    setArrearEmpBasic(arrBasicMap);
    setArrearEmpHouseRent(arrHrMap);
    setSalaryEmpDeds(dedMap);
    setSalaryEmpDedNotes(dedNoteMap);
    setSalaryEmpStamps(stampMap);
    setSalaryMonth(resolvedM);
    setEditingSalaryBillId(sb.id);
    setSalaryVoucherNo(sb.voucher || '');
    setSalaryVoucherDate(normalizeAccountsDateStr(sb.voucherDate));
    setSalaryBillTitle(sb.title || '');
    setSalaryPayeeNote(sb.payee || '');
    setBillViewMode('salary');
  };

  const computedSalaryBreakdown = useMemo(() => {
    const chosen = fyPayMaster.filter((p) => salarySelectedEmpIds[p.id]);

    if (salarySubType === 'festival' || salarySubType === 'nababarsha') {
      const targetCode = salarySubType === 'festival' ? '3111325' : '3111335';
      const targetName =
        SAL_CODES.find(([c]) => c === targetCode)?.[1] ||
        accounts.sectors.find((s) => bnToEnDigits(s.code).trim() === targetCode)?.name ||
        (salarySubType === 'festival' ? 'উৎসব ভাতা' : 'বাংলা নববর্ষ ভাতা');

      const employeeEntries: AccountsSalaryEmployeeEntry[] = chosen.map((emp) => {
        const { basic } = getPayMasterBasicAndHr(emp);
        const defaultAmt = salarySubType === 'festival' ? basic : k2(basic * 0.2);
        const rawVal = specialEmpAmts[emp.id];
        const empGross = Math.max(
          0,
          k2(rawVal !== undefined ? accNum(rawVal) : defaultAmt)
        );
        const ded = Math.max(0, k2(accNum(salaryEmpDeds[emp.id] ?? '')));
        const stamp =
          salaryEmpStamps[emp.id] !== undefined
            ? Math.max(0, k2(accNum(salaryEmpStamps[emp.id])))
            : ded > 0
              ? 0
              : empGross >= 400
                ? 10
                : 0;
        const net = Math.max(0, k2(empGross - ded - stamp));
        return {
          empId: emp.id,
          name: emp.name,
          desig: emp.desig,
          gross: empGross,
          ded,
          stamp,
          net,
          dedNote: (salaryEmpDedNotes[emp.id] || '').trim() || undefined,
          items: empGross > 0 ? [{ code: targetCode, name: targetName, amt: empGross }] : [],
        };
      });

      const totalAmt = k2(employeeEntries.reduce((s, e) => s + e.gross, 0));
      const totalDed = k2(employeeEntries.reduce((s, e) => s + e.ded, 0));
      const totalStamp = k2(employeeEntries.reduce((s, e) => s + e.stamp, 0));
      const totalNet = Math.max(0, k2(totalAmt - totalDed - totalStamp));
      const list = totalAmt > 0 ? [{ code: targetCode, name: targetName, amt: totalAmt }] : [];

      return {
        chosen,
        list,
        totalAmt,
        employeeEntries,
        totalDed,
        totalStamp,
        totalNet,
      };
    }

    if (salarySubType === 'arrear') {
      const totalsMap = new Map<string, { code: string; name: string; amt: number }>();
      const addCode = (code: string, amt: number) => {
        if (amt <= 0) return;
        const label =
          SAL_CODES.find(([c]) => c === code)?.[1] ||
          accounts.sectors.find((s) => bnToEnDigits(s.code).trim() === code)?.name ||
          code;
        const prev = totalsMap.get(code) || { code, name: label, amt: 0 };
        totalsMap.set(code, { ...prev, amt: k2(prev.amt + amt) });
      };

      const employeeEntries: AccountsSalaryEmployeeEntry[] = chosen.map((emp) => {
        const { basic, basicCode, houseRent } = getPayMasterBasicAndHr(emp);
        const arrB = Math.max(
          0,
          k2(arrearEmpBasic[emp.id] !== undefined ? accNum(arrearEmpBasic[emp.id]) : basic)
        );
        const arrHr = Math.max(
          0,
          k2(
            arrearEmpHouseRent[emp.id] !== undefined
              ? accNum(arrearEmpHouseRent[emp.id])
              : houseRent
          )
        );
        const empItems: AccountsPayMasterEntry['items'] = [];
        if (arrB > 0) {
          const bLabel =
            SAL_CODES.find(([c]) => c === basicCode)?.[1] ||
            (basicCode === '3111101' ? 'মূল বেতন (কর্মকর্তা)' : 'মূল বেতন (কর্মচারী)');
          empItems.push({ code: basicCode, name: bLabel, amt: arrB });
          addCode(basicCode, arrB);
        }
        if (arrHr > 0) {
          const hrLabel = SAL_CODES.find(([c]) => c === '3111310')?.[1] || 'বাড়ী ভাড়া ভাতা';
          empItems.push({ code: '3111310', name: hrLabel, amt: arrHr });
          addCode('3111310', arrHr);
        }
        const empGross = k2(arrB + arrHr);
        const ded = Math.max(0, k2(accNum(salaryEmpDeds[emp.id] ?? '')));
        const stamp =
          salaryEmpStamps[emp.id] !== undefined
            ? Math.max(0, k2(accNum(salaryEmpStamps[emp.id])))
            : ded > 0
              ? 0
              : empGross >= 400
                ? 10
                : 0;
        const net = Math.max(0, k2(empGross - ded - stamp));
        return {
          empId: emp.id,
          name: emp.name,
          desig: emp.desig,
          gross: empGross,
          ded,
          stamp,
          net,
          dedNote: (salaryEmpDedNotes[emp.id] || '').trim() || undefined,
          items: empItems,
        };
      });

      const list = Array.from(totalsMap.values()).filter((x) => x.amt > 0);
      const totalAmt = k2(employeeEntries.reduce((s, e) => s + e.gross, 0));
      const totalDed = k2(employeeEntries.reduce((s, e) => s + e.ded, 0));
      const totalStamp = k2(employeeEntries.reduce((s, e) => s + e.stamp, 0));
      const totalNet = Math.max(0, k2(totalAmt - totalDed - totalStamp));

      return {
        chosen,
        list,
        totalAmt,
        employeeEntries,
        totalDed,
        totalStamp,
        totalNet,
      };
    }

    const totals = new Map<string, { code: string; name: string; amt: number }>();
    for (const [c, n] of SAL_CODES) {
      totals.set(c, { code: c, name: n, amt: 0 });
    }
    for (const emp of chosen) {
      for (const it of emp.items || []) {
        const code = bnToEnDigits(it.code || '').trim();
        const val = accNum(it.amt);
        if (!code || val <= 0) continue;
        const prev = totals.get(code) || { code, name: it.name || code, amt: 0 };
        totals.set(code, { ...prev, amt: k2(prev.amt + val) });
      }
    }
    const isEditingSavedRegular =
      Boolean(editingSalaryBillId) && Object.keys(editingSavedEmpMap).length > 0;
    const list: Array<{ code: string; name: string; amt: number }> = [];
    for (const entry of totals.values()) {
      const override = salaryManualAmts[entry.code];
      const finalAmt =
        override !== undefined
          ? accNum(override)
          : isEditingSavedRegular
            ? 0
            : entry.amt;
      if (finalAmt > 0) {
        list.push({ ...entry, amt: k2(finalAmt) });
      }
    }
    for (const [code, raw] of Object.entries(salaryManualAmts)) {
      const clean = bnToEnDigits(code).trim();
      if (!totals.has(clean) && accNum(raw) > 0) {
        const sName =
          accounts.sectors.find((s) => bnToEnDigits(s.code).trim() === clean)?.name || clean;
        list.push({ code: clean, name: sName, amt: k2(accNum(raw)) });
      }
    }

    const totalAmt = k2(list.reduce((s, r) => s + r.amt, 0));
    const useExactSavedEmps =
      isEditingSavedRegular &&
      chosen.length > 0 &&
      chosen.every((emp) => Boolean(editingSavedEmpMap[emp.id])) &&
      editingSavedCodeSum !== null &&
      Math.abs(totalAmt - editingSavedCodeSum) <= 0.009;

    let distributedOfficers: Array<{
      empId?: string;
      gross: number;
      items?: AccountsPayMasterEntry['items'];
    }> = [];
    if (!useExactSavedEmps && chosen.length > 0) {
      const fySalaryRows = accounts.salary.filter(
        (s) => bnToEnDigits(s.fy).trim() === normFy
      );
      const oldBasicMap = parseOldBasicMapFromNotes(accounts.notes, normFy);
      const activeRoster = isOldBasicSalaryMonth(salaryMonth)
        ? buildPreOctSalaryRoster(chosen, fySalaryRows, oldBasicMap)
        : buildSalaryEmployeeRoster(chosen, []);
      distributedOfficers = distributeSalaryCodesAcrossRoster({
        roster: activeRoster,
        codeItems: list,
        totalGrossOverride: totalAmt,
        ded: 0,
        useRosterDedWhenZero: false,
      });
    }

    const employeeEntries: AccountsSalaryEmployeeEntry[] = chosen.map((emp, idx) => {
      const savedEntry = editingSavedEmpMap[emp.id];
      const distMatch =
        distributedOfficers.find((d) => d.empId && d.empId === emp.id) ||
        distributedOfficers[idx];
      const empGross =
        useExactSavedEmps && savedEntry
          ? k2(accNum(savedEntry.gross))
          : distMatch
            ? k2(distMatch.gross)
            : k2((emp.items || []).reduce((s, it) => s + accNum(it.amt), 0));
      const empItems =
        useExactSavedEmps && savedEntry?.items && savedEntry.items.length > 0
          ? savedEntry.items
          : distMatch?.items && distMatch.items.length > 0
            ? distMatch.items
            : (emp.items || []).filter((it) => accNum(it.amt) > 0);

      const ded = Math.max(0, k2(accNum(salaryEmpDeds[emp.id] ?? '')));
      const stamp =
        salaryEmpStamps[emp.id] !== undefined
          ? Math.max(0, k2(accNum(salaryEmpStamps[emp.id])))
          : 0;
      const net = Math.max(0, k2(empGross - ded - stamp));
      return {
        empId: emp.id,
        name: emp.name,
        desig: emp.desig,
        gross: empGross,
        ded,
        stamp,
        net,
        dedNote: (salaryEmpDedNotes[emp.id] || '').trim() || undefined,
        items: empItems,
      };
    });

    const totalDed = k2(employeeEntries.reduce((s, e) => s + e.ded, 0));
    const totalStamp = k2(employeeEntries.reduce((s, e) => s + e.stamp, 0));
    const totalNet = Math.max(0, k2(totalAmt - totalDed - totalStamp));

    return {
      chosen,
      list,
      totalAmt,
      employeeEntries,
      totalDed,
      totalStamp,
      totalNet,
    };
  }, [
    fyPayMaster,
    salarySubType,
    salarySelectedEmpIds,
    salaryManualAmts,
    specialEmpAmts,
    arrearEmpBasic,
    arrearEmpHouseRent,
    salaryEmpDeds,
    salaryEmpDedNotes,
    salaryEmpStamps,
    salaryMonth,
    normFy,
    editingSalaryBillId,
    editingSavedEmpMap,
    editingSavedCodeSum,
    accounts.sectors,
    accounts.salary,
    accounts.notes,
  ]);

  const handleSubmitSalaryBill = (e: React.FormEvent) => {
    e.preventDefault();
    if (computedSalaryBreakdown.list.length === 0 || computedSalaryBreakdown.totalAmt <= 0) {
      notify(false, 'বেতন মাস্টার থেকে কমপক্ষে একজন কর্মকর্তা/কর্মচারী নির্বাচন করুন (যার টাকার পরিমাণ ০-এর বেশি)।');
      return;
    }
    const cleanSalMonth = normalizeAccountsMonthName(salaryMonth) || currentMxMonth();
    const primaryCode =
      computedSalaryBreakdown.list.length === 1 ? computedSalaryBreakdown.list[0].code : '';
    const empNames = computedSalaryBreakdown.chosen.map((c) => c.name);
    const titleStr =
      salaryBillTitle.trim() || defaultTitleForSalarySubType(salarySubType, cleanSalMonth);
    const payeeStr =
      salaryPayeeNote.trim() ||
      (empNames.length > 0
        ? `${empNames.slice(0, 3).join(', ')}${empNames.length > 3 ? ` ও আরও ${toBnDigits(empNames.length - 3)} জন` : ''}`
        : 'কর্মকর্তা ও কর্মচারীবৃন্দ');
    const existingBill = editingSalaryBillId
      ? accounts.bills.find((b) => b.id === editingSalaryBillId)
      : undefined;

    const dedsPayload =
      computedSalaryBreakdown.totalDed > 0
        ? [
            {
              code: '',
              name: 'বেতন বিল হতে কর্মকর্তা/কর্মচারীভিত্তিক কর্তন (ডিডাক্ট)',
              amt: computedSalaryBreakdown.totalDed,
              manual: true,
            },
          ]
        : [];

    const res = onSaveBill({
      id: editingSalaryBillId,
      fy: normFy,
      code: primaryCode,
      title: titleStr,
      token: existingBill?.token || '',
      tokenDate: existingBill?.tokenDate || '',
      voucher: salaryVoucherNo.trim(),
      voucherDate: salaryVoucherDate.trim(),
      tin: '',
      bin: '',
      payee: payeeStr,
      reward: '',
      prev: 0,
      extra: 0,
      extraRef: '',
      reduce: 0,
      reduceRef: '',
      purta: 0,
      items: computedSalaryBreakdown.list.map((sb) => ({
        desc: `${toBnDigits(sb.code)} — ${sb.name}`,
        amt: sb.amt,
      })),
      deds: dedsPayload,
      billKind: 'salary',
      salarySubType,
      salaryMonth: cleanSalMonth,
      salaryBreakdown: computedSalaryBreakdown.list,
      salaryEmployeeNames: empNames,
      salaryEmployeeEntries: computedSalaryBreakdown.employeeEntries,
      entriesLocked: computedSalaryBreakdown.employeeEntries.length > 0,
      withdrawn: existingBill?.withdrawn || false,
      withdrawDate: existingBill?.withdrawDate || '',
      withdrawMonth: existingBill?.withdrawn
        ? existingBill.withdrawMonth || cleanSalMonth
        : '',
      stampDeduction: computedSalaryBreakdown.totalStamp,
      createdAt: existingBill?.createdAt,
    });
    if (res.ok) {
      setEditingSalaryBillId(undefined);
      setEditingSavedEmpMap({});
      setEditingSavedCodeSum(null);
    }
    handleActionResult(res);
  };

  const reg2Totals = useMemo(
    () => computeReg2Totals(accounts.reg1, normFy),
    [accounts.reg1, normFy]
  );

  const groupTotals = useMemo(
    () => computeBudgetGroupTotals(accounts.sectors, reg2Totals),
    [accounts.sectors, reg2Totals]
  );

  const allocatedSectors = useMemo(() => {
    return accounts.sectors.filter((s) => {
      const t = reg2Totals[bnToEnDigits(s.code).trim()];
      return t && t.a > 0;
    });
  }, [accounts.sectors, reg2Totals]);

  const filteredAllocatedSectors = useMemo(() => {
    const q = allocSearch.trim().toLowerCase();
    if (!q) return allocatedSectors;
    const qEn = bnToEnDigits(q);
    return allocatedSectors.filter(
      (s) =>
        s.code.toLowerCase().includes(qEn) ||
        toBnDigits(s.code).includes(q) ||
        s.name.toLowerCase().includes(q)
    );
  }, [allocatedSectors, allocSearch]);

  const filteredAllSectors = useMemo(() => {
    const q = allocSearch.trim().toLowerCase();
    if (!q) return accounts.sectors;
    const qEn = bnToEnDigits(q);
    return accounts.sectors.filter(
      (s) =>
        s.code.toLowerCase().includes(qEn) ||
        toBnDigits(s.code).includes(q) ||
        s.name.toLowerCase().includes(q)
    );
  }, [accounts.sectors, allocSearch]);

  // Keep selectedBillCode unselected (null) by default on entry; clear only if no longer allocated
  useEffect(() => {
    if (tab !== 'bills') return;
    if (allocatedSectors.length === 0) {
      if (selectedBillCode !== null) setSelectedBillCode(null);
      return;
    }
    if (selectedBillCode) {
      const stillValid = allocatedSectors.some(
        (s) => bnToEnDigits(s.code).trim() === bnToEnDigits(selectedBillCode).trim()
      );
      if (!stillValid) {
        setSelectedBillCode(null);
      }
    }
  }, [tab, allocatedSectors, selectedBillCode]);

  const navigateToSettings = (sub: SettingsSubKey = 'settings-office') => {
    setSettingsSub(sub);
    setTab('settings');
  };

  // Settings Sub-state
  const [settingsDraft, setSettingsDraft] = useState<AccountsOfficeSettings>(accounts.settings);
  const [ratesFy, setRatesFy] = useState(normFy);
  const [ratesDraft, setRatesDraft] = useState<AccountsProcurementRates>(() =>
    getProcurementRatesForFy(accounts.settings, normFy)
  );
  useEffect(() => {
    setSettingsDraft(accounts.settings);
  }, [accounts.settings]);
  useEffect(() => {
    setRatesFy(normFy);
  }, [normFy]);
  useEffect(() => {
    setRatesDraft(getProcurementRatesForFy(accounts.settings, ratesFy));
  }, [accounts.settings, ratesFy]);

  // Tax & VAT Master State
  const [bulkTax, setBulkTax] = useState('');
  const [bulkVat, setBulkVat] = useState('');
  const [taxDraft, setTaxDraft] = useState<Record<string, { tax: string; vat: string }>>({});
  useEffect(() => {
    const m: Record<string, { tax: string; vat: string }> = {};
    for (const s of accounts.sectors) {
      const r = accounts.taxRates[s.code];
      m[s.code] = {
        tax: r?.tax !== undefined && r.tax !== 0 ? String(r.tax) : r?.tax === 0 ? '0' : '',
        vat: r?.vat !== undefined && r.vat !== 0 ? String(r.vat) : r?.vat === 0 ? '0' : '',
      };
    }
    setTaxDraft(m);
  }, [accounts.sectors, accounts.taxRates]);

  // Add Sector State
  const [newSecCode, setNewSecCode] = useState('');
  const [newSecName, setNewSecName] = useState('');

  // Old Sheet Migration State
  const [driveCandidates, setDriveCandidates] = useState<DiscoveredAccountsSpreadsheet[] | null>(
    null
  );
  const [isScanningDrive, setIsScanningDrive] = useState(false);
  const [manualSheetUrl, setManualSheetUrl] = useState(SOURCE_DATA_SPREADSHEET_ID);
  const [isImportingSheet, setIsImportingSheet] = useState(false);

  const handleSaveOfficeSettings = () => {
    const res = onUpdateSettings({
      office: settingsDraft.office,
      officeId: settingsDraft.officeId,
      fy: settingsDraft.fy,
      signName: settingsDraft.signName,
      signDesig: settingsDraft.signDesig,
      signPlace: settingsDraft.signPlace,
      rcptName: settingsDraft.rcptName,
      rcptDesig: settingsDraft.rcptDesig,
    });
    if (res.ok && settingsDraft.fy) {
      setSelectedFy(bnToEnDigits(settingsDraft.fy).trim());
    }
    handleActionResult(res);
  };

  const handleSaveRates = () => {
    handleActionResult(onSaveProcRatesForFy(ratesFy, ratesDraft));
  };

  const handleBulkFillTax = () => {
    setTaxDraft((prev) => {
      const next: Record<string, { tax: string; vat: string }> = {};
      for (const s of accounts.sectors) {
        const cur = prev[s.code] || { tax: '', vat: '' };
        next[s.code] = {
          tax: bulkTax.trim() !== '' ? bulkTax.trim() : cur.tax,
          vat: bulkVat.trim() !== '' ? bulkVat.trim() : cur.vat,
        };
      }
      return next;
    });
  };

  const handleSaveTaxRates = () => {
    const out: Record<string, AccountsTaxRate> = {};
    for (const s of accounts.sectors) {
      const entry = taxDraft[s.code];
      if (!entry) continue;
      const tRaw = bnToEnDigits(entry.tax).trim();
      const vRaw = bnToEnDigits(entry.vat).trim();
      if (tRaw === '' && vRaw === '') continue;
      const tNum = tRaw === '' ? undefined : parseFloat(tRaw);
      const vNum = vRaw === '' ? undefined : parseFloat(vRaw);
      if (
        (tNum !== undefined && (Number.isNaN(tNum) || tNum < 0 || tNum > 100)) ||
        (vNum !== undefined && (Number.isNaN(vNum) || vNum < 0 || vNum > 100))
      ) {
        notify(false, `খাত ${toBnDigits(s.code)}-এর হার ০ থেকে ১০০-এর মধ্যে সংখ্যায় দিন।`);
        return;
      }
      out[s.code] = {
        ...(tNum !== undefined ? { tax: tNum } : {}),
        ...(vNum !== undefined ? { vat: vNum } : {}),
      };
    }
    handleActionResult(onSaveTaxRates(out));
  };

  const handleScanDrive = async () => {
    setIsScanningDrive(true);
    try {
      const res = await onScanDriveSheets();
      if (res.ok && res.candidates) {
        setDriveCandidates(res.candidates);
        if (res.candidates.length === 0) {
          notify(
            false,
            'আপনার Google Drive-এ অর্থ/হিসাব শিরোনামের কোনো শিট পাওয়া যায়নি। নিচে পুরোনো শিটের লিংক পেস্ট করুন।'
          );
        }
      } else {
        notify(false, res.error || 'গুগল ড্রাইভ স্ক্যান করা যায়নি।');
      }
    } finally {
      setIsScanningDrive(false);
    }
  };

  const handleImportSheet = async (idOrUrl: string) => {
    if (!idOrUrl.trim()) {
      notify(false, 'পুরোনো Google Sheet-এর লিংক বা ID দিন।');
      return;
    }
    setIsImportingSheet(true);
    try {
      const res = await onImportOldSheet(idOrUrl);
      handleActionResult(res);
    } finally {
      setIsImportingSheet(false);
    }
  };

  return (
    <div className="space-y-3.5">
      {/* Compact Accounts Header Bar + Settings & Global FY Selector */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200">
        <div className="flex items-center gap-2 min-w-0">
          <Coins className="h-5 w-5 text-[#E2136E] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-slate-900 leading-tight truncate">
              হিসাব ও অর্থ শাখা
            </h2>
            <p className="text-[11px] text-slate-500 truncate">
              {accounts.settings.office}
              {accounts.settings.officeId
                ? ` · কোড: ${toBnDigits(accounts.settings.officeId)}`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigateToSettings('settings-office')}
            className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-bold cursor-pointer transition-colors ${
              tab === 'settings'
                ? 'border-[#E2136E] bg-[#E2136E] text-white'
                : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 hover:text-[#E2136E]'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>সেটিংস</span>
          </button>

          <div className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-xs">
            <span className="font-bold text-slate-700">অর্থবছর:</span>
            <select
              value={normFy}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedFy(val);
                if (onChangeFy) {
                  const m = bnToEnDigits(val).match(/^(\d{4})-(\d{4})$/);
                  if (m) onChangeFy(toBnDigits(`${m[1]}-${m[2].slice(-2)}`));
                }
              }}
              className="bg-transparent font-bold text-[#E2136E] outline-none cursor-pointer"
            >
              {availableFys.map((f) => (
                <option key={f} value={f}>
                  {toBnDigits(f)}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {onOpenCollabPending && (
        <div
          className={`no-print rounded-2xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 ${
            pendingCollabCount > 0
              ? 'border-amber-300 bg-amber-50 text-amber-950'
              : 'border-indigo-200 bg-indigo-50/60 text-indigo-950'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold">
            <Clock className={`h-4 w-4 shrink-0 ${pendingCollabCount > 0 ? 'text-amber-700' : 'text-indigo-700'}`} />
            <span>
              {pendingCollabCount > 0
                ? `অর্থ শাখায় ${toBnDigits(pendingCollabCount)}টি ইউজার এন্ট্রি অ্যাডমিনের অনুমোদনের অপেক্ষায় আছে`
                : 'অর্থ শাখার ইউজার এন্ট্রি অনুমোদন তালিকা'}
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenCollabPending}
            className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-extrabold text-white cursor-pointer shadow-xs ${
              pendingCollabCount > 0
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-indigo-700 hover:bg-indigo-800'
            }`}
          >
            {pendingCollabCount > 0
              ? `পেন্ডিং অনুমোদন (${toBnDigits(pendingCollabCount)}টি)`
              : 'পেন্ডিং অনুমোদন দেখুন'}
          </button>
        </div>
      )}

      {/* Single-Line Category Budget Strip Inside Pad: বেতন ভাতাদি / আনুষঙ্গিক / পুনর্ভরণ */}
      <div className="no-print rounded-xl border border-slate-200 bg-slate-50/75 px-3 py-2 overflow-x-auto">
        <div className="flex items-center justify-between gap-4 whitespace-nowrap text-[11px] sm:text-xs tabular-nums min-w-max">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-800">বেতন ভাতাদি:</span>
            <span className="text-slate-600">
              বরাদ্দ <strong className="text-slate-900">{formatInrZeroBn(groupTotals.salary.allot)}</strong>
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-600">
              অবশিষ্ট{' '}
              <strong
                className={
                  groupTotals.salary.rem < 0 ? 'text-rose-700' : 'text-emerald-700'
                }
              >
                {formatInrZeroBn(groupTotals.salary.rem)}
              </strong>
            </span>
          </div>

          <span className="text-slate-300" aria-hidden="true">|</span>

          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-800">আনুষঙ্গিক:</span>
            <span className="text-slate-600">
              বরাদ্দ <strong className="text-slate-900">{formatInrZeroBn(groupTotals.ancillary.allot)}</strong>
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-600">
              অবশিষ্ট{' '}
              <strong
                className={
                  groupTotals.ancillary.rem < 0 ? 'text-rose-700' : 'text-emerald-700'
                }
              >
                {formatInrZeroBn(groupTotals.ancillary.rem)}
              </strong>
            </span>
          </div>

          <span className="text-slate-300" aria-hidden="true">|</span>

          <div className="flex items-center gap-1.5">
            <span className="font-bold text-slate-800">পুনর্ভরণ:</span>
            <span className="text-slate-600">
              বরাদ্দ <strong className="text-slate-900">{formatInrZeroBn(groupTotals.reimbursement.allot)}</strong>
            </span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-600">
              অবশিষ্ট{' '}
              <strong
                className={
                  groupTotals.reimbursement.rem < 0 ? 'text-rose-700' : 'text-emerald-700'
                }
              >
                {formatInrZeroBn(groupTotals.reimbursement.rem)}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Live Feedback Toast Banner */}
      {feedback && (
        <div
          className={`no-print rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.ok
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* ====================================================================
          MENU 1: প্রাপ্ত বরাদ্দ (`allocations`)
         ==================================================================== */}
      {tab === 'allocations' && (
        <div className="space-y-4">
          {allocEntryCode ? (
            <div className="space-y-3">
              <div className="no-print flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setAllocEntryCode(null)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>খাত আইকন তালিকায় ফিরুন</span>
                </button>
              </div>
              <Reg1View
                db={db}
                fy={normFy}
                initialCode={allocEntryCode}
                hideCodeSelector
                quickAllocationMode
                onSaveReg1Rows={onSaveReg1Rows}
                onNotify={notify}
              />
            </div>
          ) : (
            <div className="space-y-4">
              {/* Search & Show All Sectors Toggle */}
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <div className="relative flex-1 min-w-[220px] max-w-md">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={allocSearch}
                    onChange={(e) => setAllocSearch(e.target.value)}
                    placeholder="খাত কোড বা নাম দিয়ে খুঁজুন..."
                    className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white pl-9 pr-8 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-[#E2136E]"
                  />
                  {allocSearch && (
                    <button
                      type="button"
                      onClick={() => setAllocSearch('')}
                      aria-label="খোঁজা মুছুন"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAllAllocSectors((v) => !v)}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold cursor-pointer transition-colors ${
                    showAllAllocSectors
                      ? 'border-[#E2136E] bg-[#E2136E] text-white'
                      : 'border-slate-300 bg-white text-slate-800 hover:border-rose-300 hover:text-[#E2136E]'
                  }`}
                >
                  <Layers className="h-4 w-4" />
                  <span>{showAllAllocSectors ? 'সকল খাত লুকান' : 'সকল খাত দেখুন'}</span>
                </button>
              </div>

              {/* Allocated Sectors Graphical Circular Icon Grid (Upazila style) */}
              {filteredAllocatedSectors.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 py-8 px-4 text-center text-xs text-slate-500">
                  {allocSearch
                    ? 'অনুসন্ধান অনুযায়ী কোনো বরাদ্দপ্রাপ্ত খাত পাওয়া যায়নি।'
                    : `${toBnDigits(normFy)} অর্থবছরে এখনো কোনো খাতে বরাদ্দ এন্ট্রি নেই। “সকল খাত দেখুন” থেকে খাত বেছে বরাদ্দ দিন।`}
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5">
                  {filteredAllocatedSectors.map((s) => {
                    const cleanCode = bnToEnDigits(s.code).trim();
                    const t = reg2Totals[cleanCode] || { a: 0, b: 0 };
                    const rem = k2(t.a - t.b);
                    const graphic = getSectorGraphic(cleanCode, s.name);
                    const SIcon = graphic.icon;
                    return (
                      <button
                        key={cleanCode}
                        type="button"
                        onClick={() => setAllocEntryCode(cleanCode)}
                        className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[112px]"
                      >
                        <div className="relative inline-flex items-center justify-center">
                          <span
                            className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${graphic.tone}`}
                          >
                            <SIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                          </span>
                        </div>
                        <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          {s.name}
                        </span>
                        <span className="text-[10.5px] font-bold text-[#E2136E] tabular-nums leading-none">
                          {toBnDigits(cleanCode)}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-600 tabular-nums leading-tight">
                          বরাদ্দ {formatInrZeroBn(t.a)} ·{' '}
                          <span className={rem < 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                            বাকি {formatInrZeroBn(rem)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* All Sectors Circular Icon Grid */}
              {(showAllAllocSectors || Boolean(allocSearch.trim())) && (
                <div className="pt-3 border-t border-slate-200 space-y-3">
                  <div className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-[#E2136E]" />
                    <span>সকল অর্থনৈতিক খাত ({toBnDigits(filteredAllSectors.length)}টি)</span>
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5">
                    {filteredAllSectors.map((s) => {
                      const cleanCode = bnToEnDigits(s.code).trim();
                      const t = reg2Totals[cleanCode] || { a: 0, b: 0 };
                      const rem = k2(t.a - t.b);
                      const graphic = getSectorGraphic(cleanCode, s.name);
                      const SIcon = graphic.icon;
                      return (
                        <button
                          key={cleanCode}
                          type="button"
                          onClick={() => setAllocEntryCode(cleanCode)}
                          className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[104px]"
                        >
                          <span
                            className={`h-14 w-14 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${graphic.tone}`}
                          >
                            <SIcon className="h-6 w-6" />
                          </span>
                          <span className="text-[11.5px] font-bold text-slate-900 leading-snug line-clamp-2">
                            {s.name}
                          </span>
                          <span className="text-[10.5px] font-bold text-[#E2136E] tabular-nums leading-none">
                            {toBnDigits(cleanCode)}
                          </span>
                          {t.a > 0 && (
                            <span className="text-[10px] font-semibold text-slate-600 tabular-nums leading-tight">
                              বরাদ্দ {formatInrZeroBn(t.a)} · বাকি {formatInrZeroBn(rem)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          MENU 2: বিল (`bills`) — বেতন বিল / উৎসব ভাতা / নববর্ষ ভাতা / বকেয়া বেতন + টিআর-২১
         ==================================================================== */}
      {tab === 'bills' && (
        <div className="space-y-4">
          {/* Top Action Strip with dedicated Salary / Festival / Nababarsha / Arrear buttons */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (billViewMode === 'salary' && salarySubType === 'regular') {
                    setBillViewMode('tr21');
                  } else {
                    openSalaryBillPanel('regular');
                  }
                }}
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer ${
                  billViewMode === 'salary' && salarySubType === 'regular'
                    ? 'border-[#E2136E] bg-[#E2136E] text-white'
                    : 'border-rose-300 bg-rose-50/70 text-[#E2136E] hover:bg-rose-100'
                }`}
              >
                <Users className="h-4 w-4 shrink-0" />
                <span>বেতন বিল</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (billViewMode === 'salary' && salarySubType === 'festival') {
                    setBillViewMode('tr21');
                  } else {
                    openSalaryBillPanel('festival');
                  }
                }}
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer ${
                  billViewMode === 'salary' && salarySubType === 'festival'
                    ? 'border-[#E2136E] bg-[#E2136E] text-white'
                    : 'border-fuchsia-300 bg-fuchsia-50/70 text-fuchsia-800 hover:bg-fuchsia-100'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>উৎসব ভাতা</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (billViewMode === 'salary' && salarySubType === 'nababarsha') {
                    setBillViewMode('tr21');
                  } else {
                    openSalaryBillPanel('nababarsha');
                  }
                }}
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer ${
                  billViewMode === 'salary' && salarySubType === 'nababarsha'
                    ? 'border-[#E2136E] bg-[#E2136E] text-white'
                    : 'border-amber-300 bg-amber-50/70 text-amber-800 hover:bg-amber-100'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <span>নববর্ষ ভাতা</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (billViewMode === 'salary' && salarySubType === 'arrear') {
                    setBillViewMode('tr21');
                  } else {
                    openSalaryBillPanel('arrear');
                  }
                }}
                className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-bold shadow-xs transition-all cursor-pointer ${
                  billViewMode === 'salary' && salarySubType === 'arrear'
                    ? 'border-[#E2136E] bg-[#E2136E] text-white'
                    : 'border-sky-300 bg-sky-50/70 text-sky-800 hover:bg-sky-100'
                }`}
              >
                <Banknote className="h-4 w-4 shrink-0" />
                <span>বকেয়া বেতন</span>
              </button>

              {billViewMode === 'salary' && (
                <button
                  type="button"
                  onClick={() => setBillViewMode('tr21')}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>টি.আর. ফরম ২১ খাতসমূহ</span>
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setTab('withdrawals')}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-800 cursor-pointer"
            >
              <span>বিল উত্তোলনে যান</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Salary / Allowance / Arrear Bill View */}
          {billViewMode === 'salary' ? (
            <div className="space-y-4">
              <form
                onSubmit={handleSubmitSalaryBill}
                className="rounded-2xl border border-rose-200 bg-rose-50/30 p-4 space-y-4 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-rose-200/80">
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
                      {salarySubType === 'festival' ? (
                        <Sparkles className="h-4 w-4 text-[#E2136E]" />
                      ) : salarySubType === 'nababarsha' ? (
                        <Sparkles className="h-4 w-4 text-amber-600" />
                      ) : salarySubType === 'arrear' ? (
                        <Banknote className="h-4 w-4 text-sky-700" />
                      ) : (
                        <Users className="h-4 w-4 text-[#E2136E]" />
                      )}
                      <span>
                        {editingSalaryBillId
                          ? 'বিল এডিট করুন'
                          : salarySubType === 'festival'
                            ? 'উৎসব ভাতা বিল (কোড: ৩১১১৩২৫) — মূল বেতন অনুযায়ী'
                            : salarySubType === 'nababarsha'
                              ? 'বাংলা নববর্ষ ভাতা বিল (কোড: ৩১১১৩৩৫) — মূল বেতনের ২০%'
                              : salarySubType === 'arrear'
                                ? 'বকেয়া বেতন-ভাতাদি বিল — বকেয়া মূল বেতন ও বাড়ি ভাড়া'
                                : 'বেতন মাস্টার থেকে বেতন বিল জমা'}
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      {salarySubType === 'festival'
                        ? 'বেতন মাস্টারে সংরক্ষিত মূল বেতন ডিফল্ট উৎসব ভাতা হিসেবে এসেছে — প্রয়োজনে প্রতিটি কর্মচারীর পরিমাণ এডিট করে সাবমিট করুন।'
                        : salarySubType === 'nababarsha'
                          ? 'বেতন মাস্টারে সংরক্ষিত মূল বেতনের ২০% স্বয়ংক্রিয়ভাবে নববর্ষ ভাতা হিসেবে এসেছে — প্রয়োজনে এডিট করে সাবমিট করুন।'
                          : salarySubType === 'arrear'
                            ? 'বকেয়া মূল বেতন লিখলে বা এডিট করলে বেতন মাস্টারের আনুপাতিক হার অনুযায়ী স্বয়ংক্রিয়ভাবে বকেয়া বাড়ি ভাড়া হিসাব হবে (প্রয়োজনে এডিট করা যাবে)।'
                            : 'বেতন মাস্টার থেকে কর্মকর্তা/কর্মচারীদের তথ্য নির্বাচন করে বেতন বিল জমা দিন — যা «বিল উত্তোলন» অপশনে দেখাবে এবং উত্তোলনের পর সংশ্লিষ্ট মাসের মাসিক প্রকৃত ব্যয় বিবরণীতে চলে যাবে।'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('schedules');
                      setActiveSchedule('paymaster');
                    }}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 text-xs font-bold text-indigo-900 cursor-pointer"
                  >
                    <ClipboardList className="h-3.5 w-3.5" />
                    <span>বেতন মাস্টার দেখুন/সম্পাদনা</span>
                  </button>
                </div>

                {fyPayMaster.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 bg-white py-8 px-4 text-center space-y-2">
                    <Users className="h-8 w-8 mx-auto text-slate-300" />
                    <p className="font-bold text-slate-700">
                      {toBnDigits(normFy)} অর্থবছরের «বেতন মাস্টার»-এ এখনো কোনো কর্মকর্তা/কর্মচারীর তথ্য সংরক্ষিত নেই।
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('schedules');
                        setActiveSchedule('paymaster');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white cursor-pointer"
                    >
                      <Plus className="h-4 w-4" />
                      <span>বেতন মাস্টারে তথ্য যোগ করুন</span>
                    </button>
                  </div>
                ) : (
                  <>
                    {/* Employee Checklist from PayMaster */}
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">
                          কর্মকর্তা / কর্মচারী নির্বাচন ({toBnDigits(computedSalaryBreakdown.chosen.length)} /{' '}
                          {toBnDigits(fyPayMaster.length)} জন)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const allSelected =
                              fyPayMaster.length > 0 &&
                              fyPayMaster.every((p) => salarySelectedEmpIds[p.id]);
                            const next: Record<string, boolean> = {};
                            if (!allSelected) {
                              for (const p of fyPayMaster) next[p.id] = true;
                            }
                            setSalarySelectedEmpIds(next);
                          }}
                          className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          {fyPayMaster.every((p) => salarySelectedEmpIds[p.id])
                            ? 'সব বাতিল করুন'
                            : 'সবাই নির্বাচন করুন'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                        {fyPayMaster.map((emp) => {
                          const checked = Boolean(salarySelectedEmpIds[emp.id]);
                          const { basic, houseRent } = getPayMasterBasicAndHr(emp);
                          const empTotal =
                            salarySubType === 'festival'
                              ? k2(
                                  specialEmpAmts[emp.id] !== undefined
                                    ? accNum(specialEmpAmts[emp.id])
                                    : basic
                                )
                              : salarySubType === 'nababarsha'
                                ? k2(
                                    specialEmpAmts[emp.id] !== undefined
                                      ? accNum(specialEmpAmts[emp.id])
                                      : basic * 0.2
                                  )
                                : salarySubType === 'arrear'
                                  ? k2(
                                      (arrearEmpBasic[emp.id] !== undefined
                                        ? accNum(arrearEmpBasic[emp.id])
                                        : basic) +
                                        (arrearEmpHouseRent[emp.id] !== undefined
                                          ? accNum(arrearEmpHouseRent[emp.id])
                                          : houseRent)
                                    )
                                  : k2((emp.items || []).reduce((s, it) => s + accNum(it.amt), 0));
                          const empPmDed =
                            salarySubType === 'regular'
                              ? Math.max(0, k2(accNum(emp.deduction)))
                              : 0;
                          const empPmNet = Math.max(0, k2(empTotal - empPmDed));
                          return (
                            <label
                              key={emp.id}
                              className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 cursor-pointer transition-colors ${
                                checked
                                  ? 'border-[#E2136E] bg-white ring-1 ring-[#E2136E]/40'
                                  : 'border-slate-200 bg-white/70 hover:bg-white'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setSalarySelectedEmpIds((prev) => ({
                                      ...prev,
                                      [emp.id]: !prev[emp.id],
                                    }))
                                  }
                                  className="h-4 w-4 rounded border-slate-300 text-[#E2136E] focus:ring-[#E2136E]"
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900 truncate">
                                    {emp.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    {emp.desig || emp.office}
                                    {salarySubType !== 'regular' && basic > 0
                                      ? ` · মূল বেতন: ${formatInrZeroBn(basic)}`
                                      : ''}
                                  </div>
                                </div>
                              </div>
                              <div className="text-right tabular-nums shrink-0">
                                <div className="font-bold text-[#E2136E]">
                                  {formatInrZeroBn(empTotal)}
                                </div>
                                {empPmDed > 0 && (
                                  <div className="text-[10px] font-semibold text-slate-600">
                                    কর্তন: {formatInrZeroBn(empPmDed)} · নিট: {formatInrZeroBn(empPmNet)}
                                  </div>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    {/* Editable Employee-wise Amounts for Festival / Nababarsha / Arrear */}
                    {salarySubType !== 'regular' && computedSalaryBreakdown.chosen.length > 0 && (
                      <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {salarySubType === 'festival'
                              ? 'কর্মকর্তা/কর্মচারীভিত্তিক উৎসব ভাতার পরিমাণ (মূল বেতন ডিফল্ট · এডিটযোগ্য)'
                              : salarySubType === 'nababarsha'
                                ? 'কর্মকর্তা/কর্মচারীভিত্তিক নববর্ষ ভাতা (মূল বেতনের ২০% ডিফল্ট · এডিটযোগ্য)'
                                : 'কর্মকর্তা/কর্মচারীভিত্তিক বকেয়া মূল বেতন ও বকেয়া বাড়ি ভাড়া (স্বয়ংক্রিয়/এডিটযোগ্য)'}
                          </span>
                          <span className="text-sm font-bold text-[#E2136E] tabular-nums">
                            সর্বমোট: {formatInrZeroBn(computedSalaryBreakdown.totalAmt)}
                          </span>
                        </div>

                        <div className="overflow-x-auto">
                          <table className="w-full text-[11.5px] border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                                <th className="py-1.5 px-2 text-left">কর্মকর্তা / কর্মচারীর নাম</th>
                                <th className="py-1.5 px-2 text-right">মাস্টার মূল বেতন</th>
                                {salarySubType === 'arrear' ? (
                                  <>
                                    <th className="py-1.5 px-2 text-right">মাস্টার বাড়ি ভাড়া</th>
                                    <th className="py-1.5 px-2 text-right">বকেয়া মূল বেতন (৳)</th>
                                    <th className="py-1.5 px-2 text-right">বকেয়া বাড়ি ভাড়া (৳)</th>
                                    <th className="py-1.5 px-2 text-right">মোট বকেয়া</th>
                                  </>
                                ) : (
                                  <th className="py-1.5 px-2 text-right">
                                    {salarySubType === 'festival'
                                      ? 'উৎসব ভাতা (৩১১১৩২৫) (৳)'
                                      : 'নববর্ষ ভাতা ২০% (৩১১১৩৩৫) (৳)'}
                                  </th>
                                )}
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {computedSalaryBreakdown.chosen.map((emp) => {
                                const { basic, houseRent, hrRatio } = getPayMasterBasicAndHr(emp);
                                const hrPctText =
                                  hrRatio > 0 ? ` (${toBnDigits(Math.round(hrRatio * 100))}%)` : '';
                                const specDefault =
                                  salarySubType === 'festival' ? basic : k2(basic * 0.2);
                                const arrBVal =
                                  arrearEmpBasic[emp.id] !== undefined
                                    ? arrearEmpBasic[emp.id]
                                    : String(basic);
                                const arrHrVal =
                                  arrearEmpHouseRent[emp.id] !== undefined
                                    ? arrearEmpHouseRent[emp.id]
                                    : String(houseRent);
                                const rowArrearTotal = k2(accNum(arrBVal) + accNum(arrHrVal));
                                return (
                                  <tr key={emp.id}>
                                    <td className="py-1.5 px-2">
                                      <div className="font-bold text-slate-900">{emp.name}</div>
                                      {emp.desig && (
                                        <div className="text-[10.5px] text-slate-500">{emp.desig}</div>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-semibold text-slate-700">
                                      {formatInrZeroBn(basic)}
                                    </td>
                                    {salarySubType === 'arrear' ? (
                                      <>
                                        <td className="py-1.5 px-2 text-right text-slate-600">
                                          {formatInrZeroBn(houseRent)}
                                          <span className="text-[10px] text-slate-500">{hrPctText}</span>
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={arrBVal}
                                            onChange={(e) => {
                                              const val = e.target.value;
                                              const numB = Math.max(0, accNum(val));
                                              const calcHr = k2(numB * hrRatio);
                                              setArrearEmpBasic((prev) => ({ ...prev, [emp.id]: val }));
                                              setArrearEmpHouseRent((prev) => ({
                                                ...prev,
                                                [emp.id]: val.trim() === '' ? '' : String(calcHr),
                                              }));
                                            }}
                                            placeholder={String(basic)}
                                            className="w-28 rounded-lg border border-sky-300 bg-sky-50/30 px-2 py-1 text-right font-bold text-slate-900"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2 text-right">
                                          <input
                                            type="text"
                                            inputMode="decimal"
                                            value={arrHrVal}
                                            onChange={(e) =>
                                              setArrearEmpHouseRent((prev) => ({
                                                ...prev,
                                                [emp.id]: e.target.value,
                                              }))
                                            }
                                            placeholder={String(houseRent)}
                                            className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold text-slate-900"
                                          />
                                        </td>
                                        <td className="py-1.5 px-2 text-right font-extrabold text-[#E2136E]">
                                          {formatInrZeroBn(rowArrearTotal)}
                                        </td>
                                      </>
                                    ) : (
                                      <td className="py-1.5 px-2 text-right">
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={
                                            specialEmpAmts[emp.id] !== undefined
                                              ? specialEmpAmts[emp.id]
                                              : String(specDefault)
                                          }
                                          onChange={(e) =>
                                            setSpecialEmpAmts((prev) => ({
                                              ...prev,
                                              [emp.id]: e.target.value,
                                            }))
                                          }
                                          className="w-32 rounded-lg border border-[#E2136E]/50 bg-rose-50/30 px-2 py-1 text-right font-bold text-slate-900"
                                        />
                                      </td>
                                    )}
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Sector-wise breakdown from chosen staff (Regular Salary editable by code, or read-only summary for others) */}
                    {computedSalaryBreakdown.list.length > 0 && salarySubType === 'regular' && (
                      <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            অর্থনৈতিক কোডভিত্তিক বেতন-ভাতাদির হিসাব ({toBnDigits(computedSalaryBreakdown.list.length)}টি খাত)
                          </span>
                          <span className="text-sm font-bold text-[#E2136E] tabular-nums">
                            সর্বমোট: {formatInrZeroBn(computedSalaryBreakdown.totalAmt)}
                          </span>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {computedSalaryBreakdown.list.map((sb) => (
                            <div
                              key={sb.code}
                              className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold text-[#E2136E] tabular-nums">
                                  {toBnDigits(sb.code)}
                                </div>
                                <div className="text-xs font-bold text-slate-800 truncate">
                                  {sb.name}
                                </div>
                              </div>
                              <input
                                type="text"
                                inputMode="decimal"
                                value={
                                  salaryManualAmts[sb.code] !== undefined
                                    ? salaryManualAmts[sb.code]
                                    : String(sb.amt)
                                }
                                onChange={(e) =>
                                  setSalaryManualAmts((prev) => ({
                                    ...prev,
                                    [sb.code]: e.target.value,
                                  }))
                                }
                                className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {computedSalaryBreakdown.list.length > 0 && salarySubType !== 'regular' && (
                      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">অর্থনৈতিক খাতভিত্তিক যোগফল:</span>
                        <div className="flex flex-wrap items-center gap-2 tabular-nums">
                          {computedSalaryBreakdown.list.map((sb) => (
                            <span
                              key={sb.code}
                              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800"
                            >
                              {toBnDigits(sb.code)} ({sb.name}):{' '}
                              <span className="text-[#E2136E]">{formatInrZeroBn(sb.amt)}</span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Per-Employee Net Salary, Deductions & 10 Taka Stamp */}
                    {computedSalaryBreakdown.employeeEntries.length > 0 && (
                      <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            কর্মকর্তা/কর্মচারী নামভিত্তিক নিট উত্তোলন (কর্তন ও প্রতি জনে ১০৳ স্ট্যাম্প সমন্বয়)
                          </span>
                          <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                            মোট নিট উত্তোলন: {formatInrZeroBn(computedSalaryBreakdown.totalNet)}
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-[11.5px] border-collapse">
                            <thead>
                              <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                                <th className="py-1.5 px-2 text-left">কর্মকর্তা / কর্মচারীর নাম</th>
                                <th className="py-1.5 px-2 text-right">মোট টাকা</th>
                                <th className="py-1.5 px-2 text-right">ডিডাক্ট/কর্তন (৳)</th>
                                <th className="py-1.5 px-2 text-left">কর্তনের বিবরণ</th>
                                <th className="py-1.5 px-2 text-right">স্ট্যাম্প (৳)</th>
                                <th className="py-1.5 px-2 text-right">নিট উত্তোলন</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 tabular-nums">
                              {computedSalaryBreakdown.employeeEntries.map((emp) => {
                                const key = emp.empId || emp.name;
                                return (
                                  <tr key={key}>
                                    <td className="py-1.5 px-2">
                                      <div className="font-bold text-slate-900">{emp.name}</div>
                                      {emp.desig && (
                                        <div className="text-[10.5px] text-slate-500">{emp.desig}</div>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-semibold">
                                      {formatInrZeroBn(emp.gross)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={salaryEmpDeds[key] ?? ''}
                                        onChange={(e) =>
                                          setSalaryEmpDeds((prev) => ({
                                            ...prev,
                                            [key]: e.target.value,
                                          }))
                                        }
                                        placeholder="০"
                                        className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2">
                                      <input
                                        type="text"
                                        value={salaryEmpDedNotes[key] ?? ''}
                                        onChange={(e) =>
                                          setSalaryEmpDedNotes((prev) => ({
                                            ...prev,
                                            [key]: e.target.value,
                                          }))
                                        }
                                        placeholder="যেমন: জিপিএফ/আয়কর"
                                        className="w-28 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2 text-right">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={
                                          salaryEmpStamps[key] !== undefined
                                            ? salaryEmpStamps[key]
                                            : salarySubType === 'regular' ||
                                                accNum(salaryEmpDeds[key] ?? '') > 0
                                              ? '0'
                                              : emp.gross >= 400
                                                ? '10'
                                                : '0'
                                        }
                                        onChange={(e) =>
                                          setSalaryEmpStamps((prev) => ({
                                            ...prev,
                                            [key]: e.target.value,
                                          }))
                                        }
                                        className="w-16 rounded-lg border border-amber-300 bg-amber-50/40 px-2 py-1 text-right font-bold text-amber-900"
                                      />
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-extrabold text-emerald-800">
                                      {formatInrZeroBn(emp.net)}
                                    </td>
                                  </tr>
                                );
                              })}
                              <tr className="bg-slate-50 font-bold">
                                <td className="py-1.5 px-2 text-right">সর্বমোট =</td>
                                <td className="py-1.5 px-2 text-right">
                                  {formatInrZeroBn(computedSalaryBreakdown.totalAmt)}
                                </td>
                                <td className="py-1.5 px-2 text-right text-rose-700">
                                  {formatInrZeroBn(computedSalaryBreakdown.totalDed)}
                                </td>
                                <td />
                                <td className="py-1.5 px-2 text-right text-amber-900">
                                  {formatInrZeroBn(computedSalaryBreakdown.totalStamp)}
                                </td>
                                <td className="py-1.5 px-2 text-right text-emerald-800">
                                  {formatInrZeroBn(computedSalaryBreakdown.totalNet)}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}

                    {/* Salary Bill Metadata & Submit */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          সংশ্লিষ্ট মাস *
                        </label>
                        <select
                          value={salaryMonth}
                          onChange={(e) => {
                            const nextM = e.target.value;
                            setSalaryMonth(nextM);
                            if (
                              !salaryBillTitle.trim() ||
                              salaryBillTitle.includes('মাসের ')
                            ) {
                              setSalaryBillTitle(defaultTitleForSalarySubType(salarySubType, nextM));
                            }
                          }}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold text-[#E2136E]"
                        >
                          {ACCOUNTS_MONTHS.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block font-bold text-slate-700 mb-1">
                          বিলের বিবরণ *
                        </label>
                        <input
                          type="text"
                          value={salaryBillTitle}
                          onChange={(e) => setSalaryBillTitle(e.target.value)}
                          placeholder="যেমন: নভেম্বর মাসের বেতন-ভাতাদি / উৎসব ভাতা বিল"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          বিল / ভাউচার নং (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={salaryVoucherNo}
                          onChange={(e) => setSalaryVoucherNo(e.target.value)}
                          placeholder="আইবাস++/ভাউচার নং"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          দাখিলের তারিখ (ঐচ্ছিক)
                        </label>
                        <input
                          type="date"
                          value={toHtmlDateInputValue(salaryVoucherDate)}
                          onClick={(e) => triggerDatePicker(e.currentTarget)}
                          onChange={(e) => setSalaryVoucherDate(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 cursor-pointer"
                        />
                      </div>
                      <div className="sm:col-span-2 lg:col-span-5">
                        <label className="block font-bold text-slate-700 mb-1">
                          প্রাপক / মন্তব্য
                        </label>
                        <input
                          type="text"
                          value={salaryPayeeNote}
                          onChange={(e) => setSalaryPayeeNote(e.target.value)}
                          placeholder="কর্মকর্তা/কর্মচারী বৃন্দের নাম..."
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] font-semibold text-slate-600 tabular-nums">
                        নির্বাচিত {toBnDigits(computedSalaryBreakdown.chosen.length)} জন · মোট{' '}
                        <strong className="text-[#E2136E]">
                          {formatInrZeroBn(computedSalaryBreakdown.totalAmt)}
                        </strong>
                        {computedSalaryBreakdown.totalDed > 0
                          ? ` − কর্তন ${formatInrZeroBn(computedSalaryBreakdown.totalDed)}`
                          : ''}
                        {' '}− স্ট্যাম্প {formatInrZeroBn(computedSalaryBreakdown.totalStamp)} = নিট{' '}
                        <strong className="text-emerald-800">
                          {formatInrZeroBn(computedSalaryBreakdown.totalNet)}
                        </strong>
                      </span>
                      <div className="flex items-center gap-2">
                        {editingSalaryBillId && (
                          <button
                            type="button"
                            onClick={() => openSalaryBillPanel(salarySubType)}
                            className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 font-bold text-slate-700 cursor-pointer"
                          >
                            নতুন বিল
                          </button>
                        )}
                        <button
                          type="submit"
                          className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 font-bold text-white shadow-xs cursor-pointer"
                        >
                          <Save className="h-4 w-4" />
                          <span>
                            {editingSalaryBillId
                              ? 'বিল আপডেট করুন'
                              : salarySubType === 'festival'
                                ? 'উৎসব ভাতা বিল জমা নিন'
                                : salarySubType === 'nababarsha'
                                  ? 'নববর্ষ ভাতা বিল জমা নিন'
                                  : salarySubType === 'arrear'
                                    ? 'বকেয়া বেতন বিল জমা নিন'
                                    : 'বেতন বিল জমা নিন (বিল উত্তোলনে পাঠান)'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </form>

              {/* Saved Salary / Allowance / Arrear Bills List */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-900">
                    জমাকৃত বেতন ও ভাতাদি বিল ({toBnDigits(fySalaryBills.length)}টি)
                  </h4>
                </div>
                {fySalaryBills.length === 0 ? (
                  <p className="text-slate-500 py-4 text-center">
                    এই অর্থবছরে এখনো কোনো বেতন বা ভাতাদি বিল জমা নেওয়া হয়নি।
                  </p>
                ) : (
                  <div className="space-y-2">
                    {fySalaryBills.map((sb) => {
                      const sbTotal = calcBillTotals(sb, 0).g;
                      const subTypeBadge =
                        sb.salarySubType === 'festival'
                          ? 'উৎসব ভাতা'
                          : sb.salarySubType === 'nababarsha'
                            ? 'নববর্ষ ভাতা'
                            : sb.salarySubType === 'arrear'
                              ? 'বকেয়া বেতন'
                              : '';
                      return (
                        <div
                          key={sb.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 flex flex-wrap items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 flex flex-wrap items-center gap-2">
                              <span>{sb.title || 'বেতন-ভাতাদি বিল'}</span>
                              {subTypeBadge && (
                                <span className="inline-flex items-center rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10.5px] font-bold text-indigo-800">
                                  {subTypeBadge}
                                </span>
                              )}
                              {sb.withdrawn ? (
                                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                                  উত্তোলিত · টোকেন {toBnDigits(sb.token || '-')}
                                  {sb.withdrawMonth ? ` (${sb.withdrawMonth})` : ''}
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                                  অ-উত্তোলিত (বিল উত্তোলনে অপেক্ষমাণ)
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                              {sb.voucher ? `ভাউচার: ${toBnDigits(sb.voucher)} · ` : ''}
                              {sb.voucherDate
                                ? `${toBnDigits(normalizeAccountsDateStr(sb.voucherDate))} · `
                                : ''}
                              মোট: <strong className="text-[#E2136E]">{formatInrZeroBn(sbTotal)}</strong>
                              {sb.payee ? ` · ${sb.payee}` : ''}
                            </div>
                            {(() => {
                              const bd = resolveBillSalaryBreakdown(sb, accounts.sectors);
                              if (bd.length === 0) return null;
                              return (
                                <div className="text-[10.5px] text-slate-600 mt-1 flex flex-wrap gap-1.5 tabular-nums">
                                  {bd.map((row) => (
                                    <span
                                      key={row.code}
                                      className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5"
                                    >
                                      {toBnDigits(row.code)} ({row.name}):{' '}
                                      <strong className="text-slate-800">{formatInrZeroBn(row.amt)}</strong>
                                    </span>
                                  ))}
                                </div>
                              );
                            })()}
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!sb.withdrawn && (
                              <button
                                type="button"
                                onClick={() => setTab('withdrawals')}
                                className="rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
                              >
                                উত্তোলন এন্ট্রি
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => editSalaryBill(sb)}
                              className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 p-1.5 text-slate-700 cursor-pointer"
                              title="এডিট"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>
                            {confirmSalaryDelId === sb.id ? (
                              <div className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-1.5 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleActionResult(onDeleteBill(sb.id));
                                    setConfirmSalaryDelId(null);
                                  }}
                                  className="rounded bg-rose-700 px-2 py-0.5 text-[10.5px] font-bold text-white cursor-pointer whitespace-nowrap"
                                >
                                  নিশ্চিত মুছুন
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmSalaryDelId(null)}
                                  className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700 cursor-pointer"
                                >
                                  না
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmSalaryDelId(sb.id)}
                                className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1.5 text-rose-700 cursor-pointer"
                                title="মুছুন"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Allocated Sectors Circular Icon Selector (Upazila style) */}
              {allocatedSectors.length === 0 ? (
                <div className="no-print rounded-2xl border border-dashed border-slate-300 py-8 px-4 text-center text-xs text-slate-500">
                  {toBnDigits(normFy)} অর্থবছরে এখনো কোনো খাতে প্রাপ্ত বরাদ্দ নেই। আগে “প্রাপ্ত বরাদ্দ” থেকে বরাদ্দ এন্ট্রি দিন, অথবা উপরের «বেতন বিল» বাটন ব্যবহার করুন।
                </div>
              ) : (
                <div className="no-print grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5">
                  {allocatedSectors.map((s) => {
                    const cleanCode = bnToEnDigits(s.code).trim();
                    const t = reg2Totals[cleanCode] || { a: 0, b: 0 };
                    const rem = k2(t.a - t.b);
                    const active =
                      selectedBillCode &&
                      bnToEnDigits(selectedBillCode).trim() === cleanCode;
                    const graphic = getSectorGraphic(cleanCode, s.name);
                    const SIcon = graphic.icon;
                    return (
                      <button
                        key={cleanCode}
                        type="button"
                        onClick={() => {
                          setBillViewMode('tr21');
                          setSelectedBillCode(cleanCode);
                        }}
                        className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[112px]"
                      >
                        <div className="relative inline-flex items-center justify-center">
                          <span
                            className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${graphic.tone} ${
                              active ? 'ring-2 ring-[#E2136E] ring-offset-2' : ''
                            }`}
                          >
                            <SIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                          </span>
                          {active && (
                            <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-[#E2136E] text-white border-2 border-white shadow-xs inline-flex items-center justify-center">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          {s.name}
                        </span>
                        <span className="text-[10.5px] font-bold text-[#E2136E] tabular-nums leading-none">
                          {toBnDigits(cleanCode)}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-600 tabular-nums leading-tight">
                          বরাদ্দ {formatInrZeroBn(t.a)} ·{' '}
                          <span className={rem < 0 ? 'text-rose-700 font-bold' : 'text-emerald-700 font-bold'}>
                            বাকি {formatInrZeroBn(rem)}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Fields on top -> Live TR-21 Form right below */}
              {selectedBillCode ? (
                <AccountsTr21BillView
                  db={db}
                  fy={normFy}
                  selectedSectorCode={selectedBillCode}
                  onSaveBill={onSaveBill}
                  onDeleteBill={onDeleteBill}
                  onNotify={notify}
                />
              ) : allocatedSectors.length > 0 ? (
                <div className="no-print rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 py-6 px-4 text-center text-xs text-slate-600">
                  বিল এন্ট্রি করার জন্য উপরের যেকোনো একটি অর্থনৈতিক খাত নির্বাচন করুন, অথবা বেতন/ভাতাদি বিলের জন্য উপরের <strong>“বেতন বিল” / “উৎসব ভাতা” / “নববর্ষ ভাতা” / “বকেয়া বেতন”</strong> বাটনে ক্লিক করুন।
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      {/* ====================================================================
          MENU 2B: বিল উত্তোলন (`withdrawals`) — সর্বশেষ বিল ও উত্তোলিত বিল
         ==================================================================== */}
      {tab === 'withdrawals' && (
        <AccountsBillWithdrawalView
          db={db}
          fy={normFy}
          onSaveBill={onSaveBill}
          onDeleteBill={onDeleteBill}
          onNotify={notify}
        />
      )}

      {/* ====================================================================
          MENU 3: রেজিস্টার (`registers`) — গোলাকার আইকন গ্রিড
         ==================================================================== */}
      {tab === 'registers' && (
        <div className="space-y-4">
          {activeRegisterTarget ? (
            <div className="space-y-3">
              <div className="no-print flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setActiveRegisterTarget(null)}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>সব রেজিস্টার আইকনে ফিরুন</span>
                </button>
              </div>
              {activeRegisterTarget === 'reg2' ? (
                <Reg2View
                  db={db}
                  fy={normFy}
                  onSaveNotesPrefix={onSaveNotesPrefix}
                  onNotify={notify}
                />
              ) : activeRegisterTarget === 'cashbook' ? (
                <AccountsCashBookView
                  db={db}
                  fy={normFy}
                  onSaveNotesPrefix={onSaveNotesPrefix}
                  onNotify={notify}
                />
              ) : activeRegisterTarget === 'purchase-reg' ? (
                <PurchaseRegisterView
                  db={db}
                  fy={normFy}
                  onSaveNotesPrefix={onSaveNotesPrefix}
                  onNotify={notify}
                />
              ) : (
                <Reg1View
                  db={db}
                  fy={normFy}
                  initialCode={activeRegisterTarget}
                  onSaveReg1Rows={onSaveReg1Rows}
                  onNotify={notify}
                />
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5">
                <button
                  type="button"
                  onClick={() => setActiveRegisterTarget('reg2')}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[110px]"
                >
                  <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border border-[#E2136E] bg-[#E2136E] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                    <Layers className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-bold text-slate-900 leading-snug">
                    রেজিস্টার-২
                  </span>
                  <span className="text-[10.5px] font-semibold text-slate-600 leading-tight">
                    সকল খাতের সারসংক্ষেপ
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveRegisterTarget('purchase-reg')}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-blue-50/60 transition-colors cursor-pointer min-h-[110px]"
                >
                  <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border border-[#1e3a8a] bg-[#1e3a8a] text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                    <ClipboardList className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-bold text-slate-900 leading-snug">
                    ক্রয় রেজিস্টার
                  </span>
                  <span className="text-[10.5px] font-semibold text-slate-600 leading-tight">
                    খাতভিত্তিক পণ্য ও মেমো
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveRegisterTarget('cashbook')}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[110px]"
                >
                  <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border border-emerald-700 bg-emerald-700 text-white flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                    <BookOpen className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-bold text-slate-900 leading-snug">
                    ক্যাশ বহি (৩৭৬)
                  </span>
                  <span className="text-[10.5px] font-semibold text-slate-600 leading-tight">
                    অফিসার ক্যাশ বই
                  </span>
                </button>

                {[...accounts.sectors]
                  .map((s, origIdx) => {
                    const cleanCode = bnToEnDigits(s.code).trim();
                    const t = reg2Totals[cleanCode] || { a: 0, b: 0 };
                    const hasRows = accounts.reg1.some(
                      (r) =>
                        bnToEnDigits(r.fy).trim() === normFy &&
                        bnToEnDigits(r.code).trim() === cleanCode
                    );
                    const priority = t.a > 0 ? 0 : t.b > 0 || hasRows ? 1 : 2;
                    return { s, cleanCode, t, priority, origIdx };
                  })
                  .sort((x, y) =>
                    x.priority !== y.priority ? x.priority - y.priority : x.origIdx - y.origIdx
                  )
                  .map(({ s, cleanCode, t }) => {
                    const graphic = getSectorGraphic(cleanCode, s.name);
                    const SIcon = graphic.icon;
                    return (
                      <button
                        key={cleanCode}
                        type="button"
                        onClick={() => setActiveRegisterTarget(cleanCode)}
                        className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[110px]"
                      >
                        <span
                          className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${graphic.tone}`}
                        >
                          <SIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                        </span>
                        <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          {s.name}
                        </span>
                        <span className="text-[10.5px] font-bold text-[#E2136E] tabular-nums leading-none">
                          রেজি-১ · {toBnDigits(cleanCode)}
                        </span>
                        {t.a > 0 && (
                          <span className="text-[10px] font-semibold text-slate-600 tabular-nums leading-tight">
                            বরাদ্দ: {formatInrZeroBn(t.a)}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          MENU 4: ছক ও চাহিদা (`schedules`) — গোলাকার আইকন
         ==================================================================== */}
      {tab === 'schedules' && (
        <div className="space-y-4">
          <div className="no-print grid grid-cols-3 sm:grid-cols-5 gap-y-3 gap-x-2.5 max-w-4xl">
            {(
              [
                { key: 'sal', label: 'ছক-ক (বেতন-ভাতা)', icon: Users, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' },
                { key: 'paymaster', label: 'বেতন মাস্টার', icon: ClipboardList, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
                { key: 'kha', label: 'ছক-খ (বেতন ব্যতীত)', icon: FileSpreadsheet, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                { key: 'cal', label: 'চাল ক্রয় চাহিদা (৪১২৪১০১)', icon: Wheat, tone: 'bg-amber-50 text-amber-700 border-amber-200' },
                { key: 'bnk', label: 'ব্যাংক চার্জ চাহিদা (৩২২১১০৮)', icon: Landmark, tone: 'bg-cyan-50 text-cyan-700 border-cyan-200' },
              ] as const
            ).map((s) => {
              const SIcon = s.icon;
              const active = activeSchedule === s.key;
              return (
                <button
                  key={s.key}
                  type="button"
                  onClick={() => setActiveSchedule(s.key)}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[100px]"
                >
                  <div className="relative inline-flex items-center justify-center">
                    <span
                      className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                        active
                          ? 'bg-[#E2136E] text-white border-[#E2136E] ring-2 ring-[#E2136E] ring-offset-2'
                          : s.tone
                      }`}
                    >
                      <SIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                    </span>
                  </div>
                  <span className="text-xs font-bold text-slate-900 leading-snug">
                    {s.label}
                  </span>
                </button>
              );
            })}
          </div>

          {activeSchedule === 'sal' && (
            <SalaryScheduleView
              db={db}
              fy={normFy}
              onSaveSalaryRows={onSaveSalaryRows}
              onNotify={notify}
            />
          )}
          {activeSchedule === 'paymaster' && (
            <PayMasterView
              db={db}
              fy={normFy}
              onSavePayMasterEntry={onSavePayMasterEntry}
              onDeletePayMasterEntry={onDeletePayMasterEntry}
              onNotify={notify}
            />
          )}
          {activeSchedule === 'kha' && (
            <KhaScheduleView
              db={db}
              fy={normFy}
              onSaveKhaEntries={onSaveKhaEntries}
              onNotify={notify}
            />
          )}
          {activeSchedule === 'cal' && (
            <ProcurementDemandView
              kind="cal"
              db={db}
              fy={normFy}
              onSaveNotesPrefix={onSaveNotesPrefix}
              onChangeFy={setSelectedFy}
              onNotify={notify}
            />
          )}
          {activeSchedule === 'bnk' && (
            <ProcurementDemandView
              kind="bnk"
              db={db}
              fy={normFy}
              onSaveNotesPrefix={onSaveNotesPrefix}
              onChangeFy={setSelectedFy}
              onNotify={notify}
            />
          )}
        </div>
      )}

      {/* ====================================================================
          MENU 5: রিপোর্ট ও সংগ্রহ (`reports`) — গোলাকার আইকন
         ==================================================================== */}
      {tab === 'reports' && (
        <div className="space-y-4">
          <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-y-3 gap-x-2.5 max-w-2xl">
            {(
              [
                {
                  key: 'rep',
                  label: 'পুনর্ভরণ',
                  icon: Wheat,
                  tone: 'bg-amber-50 text-amber-700 border-amber-200',
                },
                {
                  key: 'mexp',
                  label: 'মাসিক প্রকৃত ব্যয়ের হিসাব',
                  icon: FileText,
                  tone: 'bg-rose-50 text-[#E2136E] border-rose-200',
                },
                {
                  key: 'surr',
                  label: 'সমর্পণ',
                  icon: Calculator,
                  tone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                },
                {
                  key: 'cashbook',
                  label: 'অফিসার ক্যাশ বই (৩৭৬)',
                  icon: BookOpen,
                  tone: 'bg-sky-50 text-sky-700 border-sky-200',
                },
              ] as const
            ).map((r) => {
              const RIcon = r.icon;
              const active = activeReport === r.key;
              return (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => setActiveReport(r.key)}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[100px]"
                >
                  <span
                    className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                      active
                        ? 'bg-[#E2136E] text-white border-[#E2136E] ring-2 ring-[#E2136E] ring-offset-2'
                        : r.tone
                    }`}
                  >
                    <RIcon className="h-6 w-6 sm:h-7 sm:w-7" />
                  </span>
                  <span className="text-xs font-bold text-slate-900 leading-snug">
                    {r.label}
                  </span>
                </button>
              );
            })}
          </div>

          {activeReport === 'rep' && (
            <ReimbursementReportView
              db={db}
              fy={normFy}
              allowContentEdit={false}
              onSaveNotesPrefix={onSaveNotesPrefix}
              onSaveProcRatesForFy={onSaveProcRatesForFy}
              onChangeFy={setSelectedFy}
              onNotify={notify}
            />
          )}
          {activeReport === 'mexp' && (
            <MexpView
              db={db}
              fy={normFy}
              allowContentEdit={false}
              onSaveMexpMonth={onSaveMexpMonth}
              onNotify={notify}
            />
          )}
          {activeReport === 'surr' && (
            <SurrenderView
              db={db}
              fy={normFy}
              allowContentEdit={false}
              onSaveNotesPrefix={onSaveNotesPrefix}
              onNotify={notify}
            />
          )}
          {activeReport === 'cashbook' && (
            <AccountsCashBookView
              db={db}
              fy={normFy}
              onSaveNotesPrefix={onSaveNotesPrefix}
              onNotify={notify}
            />
          )}
        </div>
      )}

      {/* ====================================================================
          MENU 6: অর্থ সেটিংস (`settings`) — গোলাকার আইকন
         ==================================================================== */}
      {tab === 'settings' && (
        <div className="space-y-4">
          <div className="no-print grid grid-cols-3 sm:grid-cols-5 gap-y-3 gap-x-2 max-w-4xl">
            {(
              [
                { key: 'settings-office', label: 'অফিস ও সংগ্রহ দর', icon: Building2, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' },
                { key: 'settings-reports', label: 'রিপোর্ট এডিট', icon: BookOpen, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
                { key: 'settings-tax', label: 'মূসক ও আয়কর হার', icon: BadgePercent, tone: 'bg-amber-50 text-amber-700 border-amber-200' },
                { key: 'settings-sectors', label: 'অর্থনৈতিক খাত', icon: Layers, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                { key: 'settings-import', label: 'শিট ইমপোর্ট ও সিঙ্ক', icon: CloudDownload, tone: 'bg-sky-50 text-sky-700 border-sky-200' },
              ] as const
            ).map((st) => {
              const StIcon = st.icon;
              const active = settingsSub === st.key;
              return (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setSettingsSub(st.key)}
                  className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[92px]"
                >
                  <span
                    className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                      active
                        ? 'bg-[#E2136E] text-white border-[#E2136E] ring-2 ring-[#E2136E] ring-offset-2'
                        : st.tone
                    }`}
                  >
                    <StIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                  </span>
                  <span className="text-[11.5px] font-bold text-slate-900 leading-snug">
                    {st.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 6A. Office Info & FY Procurement Prices */}
          {settingsSub === 'settings-office' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
                <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                  <Settings className="h-4 w-4 text-[#E2136E]" />
                  <span>অফিসের তথ্য ও স্বাক্ষরকারী</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">অফিসের নাম</label>
                    <input
                      type="text"
                      value={settingsDraft.office}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, office: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      অফিস আইডি নং (৭ ডিজিট)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.officeId}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, officeId: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      চলতি অর্থবছর (যেমন 2026-2027)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.fy}
                      onChange={(e) => setSettingsDraft({ ...settingsDraft, fy: e.target.value })}
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">স্বাক্ষরকারীর নাম</label>
                    <input
                      type="text"
                      value={settingsDraft.signName}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, signName: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পদবী</label>
                    <input
                      type="text"
                      value={settingsDraft.signDesig}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, signDesig: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">
                      স্থান (যেমন: উজিরপুর, বরিশাল)
                    </label>
                    <input
                      type="text"
                      value={settingsDraft.signPlace}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, signPlace: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">প্রাপকের নাম</label>
                    <input
                      type="text"
                      value={settingsDraft.rcptName}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, rcptName: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">প্রাপকের পদবী ও ঠিকানা</label>
                    <input
                      type="text"
                      value={settingsDraft.rcptDesig}
                      onChange={(e) =>
                        setSettingsDraft({ ...settingsDraft, rcptDesig: e.target.value })
                      }
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveOfficeSettings}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    <span>অফিস তথ্য সেভ করুন</span>
                  </button>
                </div>
              </div>

              {onUpdateOfficer && (
                <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-4 space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-slate-900">
                    রিপোর্ট ও টেবিলের ফন্ট সাইজ (ছোট / বড় করুন)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-xl border border-indigo-200 bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">রিপোর্টের ফন্ট সাইজ</span>
                        <span className="font-extrabold text-indigo-700 tabular-nums">
                          {toBnDigits(db.officer.reportFontScale ?? 100)}%
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[80, 90, 100, 110, 125].map((val) => {
                          const active = (db.officer.reportFontScale ?? 100) === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => onUpdateOfficer({ reportFontScale: val })}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                                active
                                  ? 'bg-indigo-600 text-white border-indigo-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-indigo-50'
                              }`}
                            >
                              {toBnDigits(val)}%
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="range"
                        min={70}
                        max={145}
                        step={2}
                        value={db.officer.reportFontScale ?? 100}
                        onChange={(e) =>
                          onUpdateOfficer({ reportFontScale: Number(e.target.value) })
                        }
                        className="w-full accent-indigo-600 cursor-pointer"
                      />
                    </div>

                    <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800">টেবিলের ফন্ট সাইজ</span>
                        <span className="font-extrabold text-emerald-700 tabular-nums">
                          {toBnDigits(db.officer.tableFontScale ?? 100)}%
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[80, 90, 100, 110, 125].map((val) => {
                          const active = (db.officer.tableFontScale ?? 100) === val;
                          return (
                            <button
                              key={val}
                              type="button"
                              onClick={() => onUpdateOfficer({ tableFontScale: val })}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                                active
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-emerald-50'
                              }`}
                            >
                              {toBnDigits(val)}%
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="range"
                        min={70}
                        max={145}
                        step={2}
                        value={db.officer.tableFontScale ?? 100}
                        onChange={(e) =>
                          onUpdateOfficer({ tableFontScale: Number(e.target.value) })
                        }
                        className="w-full accent-emerald-600 cursor-pointer"
                      />
                    </div>

                    <div className="sm:col-span-2 rounded-xl border border-rose-200 bg-white p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">
                          মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী — ফন্ট সাইজ (টেবিল ও বাইরের সব লেখা)
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateOfficer({
                                mexpFontSize: Math.max(8, Number((db.officer.mexpFontSize ?? 12) - 0.5)),
                              })
                            }
                            className="h-7 w-7 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-slate-800 cursor-pointer"
                            aria-label="ফন্ট সাইজ কমান"
                          >
                            −
                          </button>
                          <span className="min-w-[36px] text-center font-extrabold text-[#E2136E] tabular-nums">
                            {toBnDigits(db.officer.mexpFontSize ?? 12)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateOfficer({
                                mexpFontSize: Math.min(20, Number((db.officer.mexpFontSize ?? 12) + 0.5)),
                              })
                            }
                            className="h-7 w-7 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 font-bold text-slate-800 cursor-pointer"
                            aria-label="ফন্ট সাইজ বাড়ান"
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {[9, 10, 11, 12, 13, 14, 16, 18].map((sz) => {
                          const active = (db.officer.mexpFontSize ?? 12) === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() => onUpdateOfficer({ mexpFontSize: sz })}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                                active
                                  ? 'bg-[#E2136E] text-white border-[#E2136E]'
                                  : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'
                              }`}
                            >
                              {toBnDigits(sz)}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="range"
                        min={8}
                        max={20}
                        step={0.5}
                        value={db.officer.mexpFontSize ?? 12}
                        onChange={(e) =>
                          onUpdateOfficer({ mexpFontSize: Number(e.target.value) })
                        }
                        className="w-full accent-[#E2136E] cursor-pointer"
                        aria-label="মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী ফন্ট সাইজ স্লাইডার"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Procurement Prices Per Fiscal Year (Strict Settings Only) */}
              <div className="rounded-2xl border border-amber-200 bg-amber-50/30 p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Wheat className="h-4 w-4 text-amber-700" />
                      <span>ধান ও চালের সংগ্রহের দর (প্রতি মে.টন)</span>
                    </h3>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-white px-2.5 py-1">
                    <span className="font-bold">অর্থবছর:</span>
                    <select
                      value={ratesFy}
                      onChange={(e) => setRatesFy(e.target.value)}
                      className="font-bold text-[#E2136E] bg-transparent outline-none"
                    >
                      {availableFys.map((f) => (
                        <option key={f} value={f}>
                          {toBnDigits(f)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {(
                    [
                      ['bd', 'বোরো ধান সংগ্রহ দর (৳/মে.টন)'],
                      ['ad', 'আমন ধান সংগ্রহ দর (৳/মে.টন)'],
                      ['bc', 'বোরো চাল সংগ্রহ দর (৳/মে.টন)'],
                      ['ac', 'আমন চাল সংগ্রহ দর (৳/মে.টন)'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <div key={k}>
                      <label className="block font-bold text-slate-700 mb-1">{lbl}</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ratesDraft[k] ? String(ratesDraft[k]) : ''}
                        onChange={(e) =>
                          setRatesDraft({ ...ratesDraft, [k]: accNum(e.target.value) })
                        }
                        placeholder="যেমন: 34000"
                        className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-right font-bold tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleSaveRates}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-amber-700 hover:bg-amber-800 px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    <Save className="h-4 w-4" />
                    <span>{toBnDigits(ratesFy)} অর্থবছরের দর সেভ করুন</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 6B. Full Report Content Editor (Strict Settings Only) */}
          {settingsSub === 'settings-reports' && (
            <div className="space-y-4">
              <div className="no-print flex flex-wrap gap-2">
                {(
                  [
                    { key: 'rep', label: 'পুনর্ভরণ রিপোর্ট এডিট', icon: Wheat },
                    { key: 'mexp', label: 'মাসিক প্রকৃত ব্যয় এডিট', icon: FileText },
                    { key: 'surr', label: 'সমর্পণ মন্তব্য এডিট', icon: Calculator },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = settingsReportKey === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setSettingsReportKey(item.key)}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                        active
                          ? 'border-[#E2136E] bg-rose-50 text-[#E2136E]'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {settingsReportKey === 'rep' && (
                <ReimbursementReportView
                  db={db}
                  fy={normFy}
                  allowContentEdit
                  onSaveNotesPrefix={onSaveNotesPrefix}
                  onSaveProcRatesForFy={onSaveProcRatesForFy}
                  onChangeFy={setSelectedFy}
                  onNotify={notify}
                />
              )}
              {settingsReportKey === 'mexp' && (
                <MexpView
                  db={db}
                  fy={normFy}
                  allowContentEdit
                  onSaveMexpMonth={onSaveMexpMonth}
                  onNotify={notify}
                />
              )}
              {settingsReportKey === 'surr' && (
                <SurrenderView
                  db={db}
                  fy={normFy}
                  allowContentEdit
                  onSaveNotesPrefix={onSaveNotesPrefix}
                  onNotify={notify}
                />
              )}
            </div>
          )}

          {/* 6C. VAT & Tax Master Settings */}
          {settingsSub === 'settings-tax' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <div>
                <h3 className="text-sm font-bold text-slate-900">মূসক ও আয়কর (মাস্টার সেটিংস)</h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-rose-200 bg-rose-50/30 p-3">
                <label className="font-bold text-slate-700">
                  সব খাতে একসাথে — আয়কর %
                  <input
                    type="text"
                    inputMode="decimal"
                    value={bulkTax}
                    onChange={(e) => setBulkTax(e.target.value)}
                    className="ml-1.5 w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-bold"
                  />
                </label>
                <label className="font-bold text-slate-700">
                  মূসক %
                  <input
                    type="text"
                    inputMode="decimal"
                    value={bulkVat}
                    onChange={(e) => setBulkVat(e.target.value)}
                    className="ml-1.5 w-20 rounded-lg border border-slate-300 bg-white px-2 py-1 text-center font-bold"
                  />
                </label>
                <button
                  type="button"
                  onClick={handleBulkFillTax}
                  className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 font-bold text-slate-700 cursor-pointer"
                >
                  সব খাতে বসান
                </button>
                <div className="ml-auto">
                  <button
                    type="button"
                    onClick={handleSaveTaxRates}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>সব হার সেভ করুন</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="py-2 px-3 text-left font-bold">অর্থনৈতিক কোড</th>
                      <th className="py-2 px-3 text-left font-bold">খাতের নাম</th>
                      <th className="py-2 px-3 text-center font-bold">আয়কর (%) ১১১১১০১</th>
                      <th className="py-2 px-3 text-center font-bold">মূসক (%) ১১৪১১০১</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {accounts.sectors.map((s) => {
                      const entry = taxDraft[s.code] || { tax: '', vat: '' };
                      return (
                        <tr key={s.code}>
                          <td className="py-1.5 px-3 font-bold">{toBnDigits(s.code)}</td>
                          <td className="py-1.5 px-3">{s.name}</td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={entry.tax}
                              onChange={(e) =>
                                setTaxDraft((prev) => ({
                                  ...prev,
                                  [s.code]: { ...entry, tax: e.target.value },
                                }))
                              }
                              className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold"
                            />
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={entry.vat}
                              onChange={(e) =>
                                setTaxDraft((prev) => ({
                                  ...prev,
                                  [s.code]: { ...entry, vat: e.target.value },
                                }))
                              }
                              className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-center font-bold"
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6D. Economic Sectors Master */}
          {settingsSub === 'settings-sectors' && (
            <div className="space-y-4 text-xs">
              <div className="rounded-2xl border border-rose-200 bg-rose-50/25 p-4 space-y-3">
                <h3 className="text-sm font-bold text-slate-900">নতুন অর্থনৈতিক খাত যোগ করুন</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">অর্থনৈতিক কোড</label>
                    <input
                      type="text"
                      value={newSecCode}
                      onChange={(e) => setNewSecCode(e.target.value)}
                      placeholder="যেমন: 3258101"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">খাতের নাম</label>
                    <input
                      type="text"
                      value={newSecName}
                      onChange={(e) => setNewSecName(e.target.value)}
                      placeholder="যেমন: মেরামত ও সংরক্ষণ"
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const res = onAddSector(newSecCode, newSecName);
                      if (res.ok) {
                        setNewSecCode('');
                        setNewSecName('');
                      }
                      handleActionResult(res);
                    }}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>খাত যোগ করুন</span>
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                <div className="font-bold text-slate-900">
                  মোট অর্থনৈতিক খাত: {toBnDigits(accounts.sectors.length)}টি
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                        <th className="py-2 px-3 text-left font-bold">কোড</th>
                        <th className="py-2 px-3 text-left font-bold">খাতের নাম</th>
                        <th className="py-2 px-3 text-right font-bold">মুছুন</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {accounts.sectors.map((s) => (
                        <tr key={s.code}>
                          <td className="py-2 px-3 font-bold text-[#E2136E]">
                            {toBnDigits(s.code)}
                          </td>
                          <td className="py-2 px-3">{s.name}</td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => handleActionResult(onDeleteSector(s.code))}
                              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* 6E. Old Google Sheet Migration & Main Sheet Separate Tabs */}
          {settingsSub === 'settings-import' && (
            <div className="space-y-4 text-xs">
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <CloudDownload className="h-4 w-4 text-[#E2136E]" />
                      <span>পুরোনো হিসাব ও অর্থ Google Sheet থেকে ডেটা ইমপোর্ট</span>
                    </h3>
                  </div>
                  {googleUser?.email && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-900">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{googleUser.email}</span>
                    </span>
                  )}
                </div>

                {!hasGoogleToken && onGoogleSignIn && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-amber-950 font-semibold flex items-center gap-1.5">
                      <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
                      <span>
                        প্রাইভেট/শেয়ারকৃত Google Sheet অটো-স্ক্যান করতে প্রথমে Google সাইন-ইন করুন।
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => void onGoogleSignIn()}
                      className="rounded-xl bg-[#E2136E] hover:bg-[#B80D58] text-white px-3.5 py-1.5 font-bold cursor-pointer"
                    >
                      Google সাইন-ইন
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isScanningDrive}
                    onClick={() => void handleScanDrive()}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-sky-300 bg-sky-50 hover:bg-sky-100 px-4 py-2 font-bold text-sky-950 cursor-pointer disabled:opacity-60"
                  >
                    <FolderSearch className="h-4 w-4" />
                    <span>
                      {isScanningDrive
                        ? 'Google Drive খোঁজা হচ্ছে...'
                        : 'ড্রাইভ থেকে পুরোনো অর্থ শিট খুঁজুন'}
                    </span>
                  </button>
                </div>

                {driveCandidates && driveCandidates.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <div className="font-bold text-slate-700">
                      Google Drive-এ পাওয়া শিট ({toBnDigits(driveCandidates.length)}টি):
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {driveCandidates.map((cand) => (
                        <div
                          key={cand.file.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{cand.file.name}</div>
                            <div className="text-[10.5px] text-slate-500">
                              ID: {cand.file.id.slice(0, 18)}...
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={isImportingSheet}
                            onClick={() => void handleImportSheet(cand.file.id)}
                            className="shrink-0 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 font-bold text-white cursor-pointer disabled:opacity-60"
                          >
                            {isImportingSheet ? 'আনা হচ্ছে...' : 'ইমপোর্ট করুন'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <label className="block font-bold text-slate-700">
                    পুরোনো Google Sheet-এর লিংক বা Spreadsheet ID:
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="text"
                      value={manualSheetUrl}
                      onChange={(e) => setManualSheetUrl(e.target.value)}
                      placeholder="https://docs.google.com/spreadsheets/d/..."
                      className="flex-1 min-w-[220px] min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                    <button
                      type="button"
                      disabled={isImportingSheet}
                      onClick={() => void handleImportSheet(manualSheetUrl)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 font-bold text-white cursor-pointer disabled:opacity-60"
                    >
                      <CloudDownload className="h-4 w-4" />
                      <span>{isImportingSheet ? 'ইমপোর্ট হচ্ছে...' : 'ডেটা আনুন'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Push to Main App Google Sheet Separate Tabs */}
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-emerald-950 flex items-center gap-1.5">
                      <CloudUpload className="h-4 w-4 text-emerald-700" />
                      <span>মূল Google Sheet-এ অর্থ শাখার ১০টি আলাদা ট্যাবে সংরক্ষণ</span>
                    </h4>
                    <p className="text-[11px] text-emerald-900/80 mt-0.5 tabular-nums">
                      রেজিস্টার-১ ({toBnDigits(accounts.reg1.length)}), বিল (
                      {toBnDigits(accounts.bills.length)}), বেতন ছক ({toBnDigits(accounts.salary.length)}), বেতন মাস্টার (
                      {toBnDigits(accounts.payMaster.length)}), ছক-খ ({toBnDigits(accounts.kha.length)}), মাসিক ব্যয় (
                      {toBnDigits(accounts.mexp.length)} মাস)।
                    </p>
                  </div>
                  {onPushToSheet && (
                    <button
                      type="button"
                      disabled={isSyncingSheets}
                      onClick={() => void onPushToSheet().then(handleActionResult)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 font-bold text-white cursor-pointer disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${isSyncingSheets ? 'animate-spin' : ''}`}
                      />
                      <span>এখনই মূল Google Sheet-এ সেভ করুন</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
