import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  Armchair,
  ArrowLeft,
  Banknote,
  BookOpen,
  Building2,
  Calculator,
  Car,
  CheckCircle2,
  ClipboardList,
  Coins,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  HeartPulse,
  Home,
  Landmark,
  Laptop,
  Layers,
  Mail,
  Megaphone,
  Package,
  PenTool,
  Printer,
  RefreshCw,
  Sparkles,
  Stamp,
  Users,
  Warehouse,
  Wheat,
  Wifi,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
  type AllocOrderFormFields,
  type AllocationDatabase,
  type OfficerProfileSettings,
  type RegisterId,
  type ReportTemplateId,
} from '../types/allocation';
import {
  RBAC_BRANCH_META,
  type CollabAuthUser,
  type RbacBranch,
  type SharedMasterReferenceBundle,
} from '../types/collab';
import { SOURCE_DATA_SPREADSHEET_ID } from '../types/grain';
import {
  bnToEnDigits,
  formatBnDate,
  formatBnInt,
  formatBnQty,
  getEffectiveDefaultFy,
  listFiscalYearOptions,
  toBnDigits,
  todayIsoDate,
} from '../shared/bnUtils';
import { computeEmptyBagBalances, computeKhamarBalances } from '../shared/lsdEngine';
import {
  computeReg2Totals,
  ensureAccountsData,
  formatInrZeroBn,
} from '../shared/accountsEngine';
import { buildTr21ArchiveInput, type FrozenTr21Payload } from '../shared/officialArchiveUtils';
import { triggerBlobDownload, triggerSafePrint } from '../shared/downloadUtils';
import { loadDurableEntryJson, saveDurableEntryJson } from '../shared/offlineDbStorage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { UnsignedReportContext } from '../shared/unsignedReportContext';
import { ReportsView, type ReportSectionId } from '../components/ReportsView';
import { RegistersView } from '../components/RegistersView';
import { PakkhikReportView } from '../components/PakkhikReportView';
import {
  OfficialA4Document,
  type DocColumnGroup,
  type DocColumnLeaf,
  type DocRowData,
} from '../components/OfficialA4Document';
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
} from '../components/AccountsReportsViews';
import { AccountsCashBookView } from '../components/AccountsCashBookView';
import { PurchaseRegisterView } from '../components/PurchaseRegisterView';
import { Tr21A4Pages } from '../components/Tr21A4Pages';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from '../components/ReportZoomFrame';
import {
  buildUnsignedEntryDatabase,
  enforceStrictUnsignedDb,
  hydrateEntryReportDatabaseFromSheet,
} from './entryDbBuilder';

interface EntryReportsPanelProps {
  user: CollabAuthUser;
  masterRef: SharedMasterReferenceBundle | null;
  localFallbackDb?: AllocationDatabase;
  forcedMode?: 'registers' | 'reports';
  hideHeaderBanner?: boolean;
}

const SHEET_STORAGE_KEY = 'khaddo_entry_report_sheet_id';

const READ_ONLY_ERR = {
  ok: false,
  error:
    'এন্ট্রি অ্যাপে রিপোর্ট ও রেজিস্টার কেবল দেখা ও স্বাক্ষর-ছাড়া প্রিন্ট করা যায়। মূল পরিবর্তন অ্যাডমিন প্যানেল থেকে করতে হবে।',
};

type AccountsRegisterTarget = 'reg2' | 'purchase-reg' | 'cashbook' | string | null;
type AccountsReportTarget =
  | 'sal'
  | 'paymaster'
  | 'kha'
  | 'cal'
  | 'bnk'
  | 'rep'
  | 'mexp'
  | 'surr'
  | 'cashbook'
  | 'tr21';

function toAccountsFyFormat(raw: string): string {
  const en = bnToEnDigits(raw).trim();
  const m4 = en.match(/^(\d{4})-(\d{4})$/);
  if (m4) return `${m4[1]}-${m4[2]}`;
  const m2 = en.match(/^(\d{4})-(\d{2})$/);
  if (m2) return `${m2[1]}-${m2[1].slice(0, 2)}${m2[2]}`;
  return en;
}

function getSectorGraphic(
  code: string,
  name: string
): { icon: React.ComponentType<{ className?: string }>; tone: string } {
  const c = bnToEnDigits(code).trim();
  const n = name || '';
  if (c === '4124101') return { icon: Wheat, tone: 'bg-amber-50 text-amber-700 border-amber-200' };
  if (c === '3221108') return { icon: Landmark, tone: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
  if (c === '3111101' || c === '3111201')
    return { icon: Banknote, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' };
  if (c === '3111310') return { icon: Home, tone: 'bg-sky-50 text-sky-700 border-sky-200' };
  if (c === '3111311')
    return { icon: HeartPulse, tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (c === '3111325' || c === '3111335' || c === '3111328')
    return { icon: Sparkles, tone: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200' };
  if (c === '3111306')
    return { icon: BookOpen, tone: 'bg-violet-50 text-violet-700 border-violet-200' };
  if (c.startsWith('31'))
    return { icon: Users, tone: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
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
  if (c.startsWith('41'))
    return { icon: Package, tone: 'bg-teal-50 text-teal-700 border-teal-200' };
  return { icon: Coins, tone: 'bg-rose-50 text-[#E2136E] border-rose-200' };
}

export const EntryReportsPanel: React.FC<EntryReportsPanelProps> = ({
  user,
  masterRef,
  localFallbackDb,
  forcedMode,
  hideHeaderBanner = false,
}) => {
  const allowedBranches = useMemo<RbacBranch[]>(
    () => (user.branches && user.branches.length > 0 ? user.branches : ['upazila']),
    [user.branches]
  );

  const [branch, setBranch] = useState<RbacBranch>(() => allowedBranches[0] || 'upazila');
  useEffect(() => {
    if (!allowedBranches.includes(branch)) {
      setBranch(allowedBranches[0] || 'upazila');
    }
  }, [allowedBranches, branch]);

  const [sheetInput, setSheetInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem(SHEET_STORAGE_KEY) || SOURCE_DATA_SPREADSHEET_ID;
    } catch {
      return SOURCE_DATA_SPREADSHEET_ID;
    }
  });
  const [showSheetBox, setShowSheetBox] = useState(false);

  const isOnline = useOnlineStatus();
  const [sheetHydratedDb, setSheetHydratedDb] = useState<AllocationDatabase | null>(null);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [sheetStatus, setSheetStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [cacheLoaded, setCacheLoaded] = useState(false);

  const [memoOverrides, setMemoOverrides] = useState<Record<string, { no: string; date: string }>>(
    {}
  );
  const [allocOrderFormOverrides, setAllocOrderFormOverrides] = useState<
    Record<string, AllocOrderFormFields>
  >({});
  const [orientationOverrides, setOrientationOverrides] = useState<
    Partial<Record<ReportTemplateId, 'portrait' | 'landscape'>>
  >({});

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [cachedDb, cachedMemos, cachedOrderForms, cachedOri] = await Promise.all([
          loadDurableEntryJson<AllocationDatabase>('reports_hydrated_db_v1'),
          loadDurableEntryJson<Record<string, { no: string; date: string }>>(
            'reports_memo_overrides_v1'
          ),
          loadDurableEntryJson<Record<string, AllocOrderFormFields>>(
            'reports_alloc_form_overrides_v1'
          ),
          loadDurableEntryJson<Partial<Record<ReportTemplateId, 'portrait' | 'landscape'>>>(
            'reports_orientation_overrides_v1'
          ),
        ]);
        if (!active) return;
        if (cachedDb && typeof cachedDb === 'object') {
          setSheetHydratedDb((prev) => prev || enforceStrictUnsignedDb(cachedDb));
        }
        if (cachedMemos && typeof cachedMemos === 'object') {
          setMemoOverrides((prev) => (Object.keys(prev).length > 0 ? prev : cachedMemos));
        }
        if (cachedOrderForms && typeof cachedOrderForms === 'object') {
          setAllocOrderFormOverrides((prev) =>
            Object.keys(prev).length > 0 ? prev : cachedOrderForms
          );
        }
        if (cachedOri && typeof cachedOri === 'object') {
          setOrientationOverrides((prev) => (Object.keys(prev).length > 0 ? prev : cachedOri));
        }
      } finally {
        if (active) setCacheLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const safeLocalFallback = useMemo(
    () => (localFallbackDb ? enforceStrictUnsignedDb(localFallbackDb) : null),
    [localFallbackDb]
  );

  const baseUnsignedDb = useMemo(
    () =>
      buildUnsignedEntryDatabase({
        masterRef,
        sheetDb: sheetHydratedDb || safeLocalFallback,
      }),
    [masterRef, sheetHydratedDb, safeLocalFallback]
  );

  const reportDb = useMemo<AllocationDatabase>(() => {
    const templates = { ...baseUnsignedDb.templates };
    (Object.keys(orientationOverrides) as ReportTemplateId[]).forEach((tplId) => {
      const ori = orientationOverrides[tplId];
      if (ori && templates[tplId]) {
        templates[tplId] = {
          ...templates[tplId],
          orientation: ori,
          showSignature: false,
          showCopySignature: false,
        };
      }
    });
    return enforceStrictUnsignedDb({
      ...baseUnsignedDb,
      templates,
      reportMemos: {
        ...(baseUnsignedDb.reportMemos || {}),
        ...memoOverrides,
      },
      allocOrderForms: {
        ...(baseUnsignedDb.allocOrderForms || {}),
        ...allocOrderFormOverrides,
      },
    });
  }, [baseUnsignedDb, orientationOverrides, memoOverrides, allocOrderFormOverrides]);

  const fyOptions = useMemo(() => listFiscalYearOptions(reportDb), [reportDb]);
  const [selectedFy, setSelectedFy] = useState<string>(() =>
    getEffectiveDefaultFy(reportDb.officer)
  );
  useEffect(() => {
    const eff = getEffectiveDefaultFy(reportDb.officer);
    if (eff && !selectedFy) setSelectedFy(eff);
  }, [reportDb.officer, selectedFy]);

  const accountsFy = useMemo(() => {
    const raw =
      selectedFy && selectedFy !== 'ALL'
        ? selectedFy
        : getEffectiveDefaultFy(reportDb.officer);
    const converted = toAccountsFyFormat(raw);
    return /^\d{4}-\d{4}$/.test(converted)
      ? converted
      : reportDb.accounts?.settings?.fy || '2025-2026';
  }, [selectedFy, reportDb.officer, reportDb.accounts?.settings?.fy]);

  // Sub-views per branch
  const [upazilaSubTab, setUpazilaSubTab] = useState<'registers' | 'reports'>(
    forcedMode || 'registers'
  );
  useEffect(() => {
    if (forcedMode) setUpazilaSubTab(forcedMode);
  }, [forcedMode]);

  const [activeRegisterId, setActiveRegisterId] = useState<RegisterId>('reg-food');
  const [registerOpenTrigger, setRegisterOpenTrigger] = useState<number>(0);
  const [activeReportId, setActiveReportId] = useState<ReportSectionId>('monthly-dist');

  const [lsdSubTab, setLsdSubTab] = useState<'pakkhik' | 'khamal-register'>(() =>
    forcedMode === 'registers' ? 'khamal-register' : 'pakkhik'
  );
  useEffect(() => {
    if (forcedMode === 'registers') setLsdSubTab('khamal-register');
    else if (forcedMode === 'reports') setLsdSubTab('pakkhik');
  }, [forcedMode]);

  const [lsdRegOrientation, setLsdRegOrientation] = useState<'portrait' | 'landscape'>('landscape');

  const [accountsRegTarget, setAccountsRegTarget] = useState<AccountsRegisterTarget>(null);
  const [accountsReportTarget, setAccountsReportTarget] = useState<AccountsReportTarget>('sal');
  const [selectedTr21BillId, setSelectedTr21BillId] = useState<string>('');
  const [tr21Downloading, setTr21Downloading] = useState(false);
  const tr21HostRef = useRef<HTMLDivElement | null>(null);

  const accountsData = useMemo(
    () => ensureAccountsData(reportDb.accounts, reportDb.officer),
    [reportDb.accounts, reportDb.officer]
  );
  const reg2Totals = useMemo(
    () => computeReg2Totals(accountsData.reg1, accountsFy),
    [accountsData.reg1, accountsFy]
  );
  const tr21Bills = useMemo(
    () =>
      (accountsData.bills || []).filter(
        (b) => !accountsFy || bnToEnDigits(b.fy).trim() === bnToEnDigits(accountsFy).trim()
      ),
    [accountsData.bills, accountsFy]
  );

  useEffect(() => {
    if (tr21Bills.length > 0 && !tr21Bills.some((b) => b.id === selectedTr21BillId)) {
      setSelectedTr21BillId(tr21Bills[0].id);
    }
  }, [tr21Bills, selectedTr21BillId]);

  const activeTr21Payload = useMemo<FrozenTr21Payload | null>(() => {
    const targetBill = tr21Bills.find((b) => b.id === selectedTr21BillId) || tr21Bills[0];
    if (!targetBill) return null;
    const arch = buildTr21ArchiveInput({
      bill: targetBill,
      accounts: accountsData,
      fy: accountsFy,
    });
    return arch.frozenPayload as FrozenTr21Payload;
  }, [tr21Bills, selectedTr21BillId, accountsData, accountsFy]);

  const handleSyncFromSheet = async (silent = false) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      if (!silent) {
        setSheetStatus({
          ok: true,
          text: 'বর্তমানে অফলাইনে আছেন — ফোনের স্টোরেজ থেকে সংরক্ষিত রিপোর্ট ও রেজিস্টার দেখানো হচ্ছে।',
        });
      }
      return;
    }
    setSyncingSheet(true);
    if (!silent) setSheetStatus(null);
    try {
      const trimmed = sheetInput.trim() || SOURCE_DATA_SPREADSHEET_ID;
      try {
        window.localStorage.setItem(SHEET_STORAGE_KEY, trimmed);
      } catch {
        // ignore
      }
      const res = await hydrateEntryReportDatabaseFromSheet({
        currentDb: baseUnsignedDb,
        masterRef,
        rawSpreadsheetIdOrUrl: trimmed,
      });
      setSheetHydratedDb(res.db);
      void saveDurableEntryJson('reports_hydrated_db_v1', res.db);
      setSheetStatus({
        ok: true,
        text: `Google Sheet (“${res.title}”) থেকে তথ্য হালনাগাদ হয়েছে: ${res.countsSummary}`,
      });
    } catch (err) {
      if (!silent) {
        setSheetStatus({
          ok: false,
          text: err instanceof Error ? err.message : 'Google Sheet থেকে তথ্য আনা যায়নি।',
        });
      }
    } finally {
      setSyncingSheet(false);
    }
  };

  // Auto-hydrate in background once cache is checked and device is online
  useEffect(() => {
    if (!cacheLoaded) return;
    if (isOnline && !localFallbackDb && !sheetHydratedDb && !syncingSheet) {
      void handleSyncFromSheet(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheLoaded, isOnline]);

  const handleSaveReportMemo = (key: string, no: string, date: string) => {
    setMemoOverrides((prev) => {
      const next = { ...prev, [key]: { no, date } };
      void saveDurableEntryJson('reports_memo_overrides_v1', next);
      return next;
    });
  };

  const handleSaveAllocOrderForm = (key: string, form: AllocOrderFormFields) => {
    setAllocOrderFormOverrides((prev) => {
      const next = { ...prev, [key]: form };
      void saveDurableEntryJson('reports_alloc_form_overrides_v1', next);
      return next;
    });
  };

  const handleChangeOrientation = (
    tplId: ReportTemplateId,
    orientation: 'portrait' | 'landscape'
  ) => {
    setOrientationOverrides((prev) => {
      const next = { ...prev, [tplId]: orientation };
      void saveDurableEntryJson('reports_orientation_overrides_v1', next);
      return next;
    });
  };

  const handleUnsignedTemplateNotice = () => {
    setSheetStatus({
      ok: false,
      text: 'এন্ট্রি অ্যাপে টেমপ্লেট পরিবর্তন বা ডিজিটাল স্বাক্ষর যুক্ত করা অনুমোদিত নয়।',
    });
  };

  const handleUpdateOfficerReadOnly = (_patch: Partial<OfficerProfileSettings>) => {
    // Strictly read-only inside Entry App
  };

  // LSD Khamal Stock & Receipt/Delivery A4 Register builder (unsigned)
  const khamarBalances = useMemo(
    () => computeKhamarBalances(reportDb.lsdKhamars || [], reportDb.lsdDeliveries || []),
    [reportDb.lsdKhamars, reportDb.lsdDeliveries]
  );
  const emptyBagBalances = useMemo(
    () => computeEmptyBagBalances(reportDb.lsdEmptyBags || []),
    [reportDb.lsdEmptyBags]
  );

  const lsdRegisterDoc = useMemo(() => {
    const baseTpl =
      reportDb.templates['lsd-pakkhik'] ||
      createDefaultTemplate(
        REPORT_TEMPLATE_CATALOG.find((x) => x.id === 'lsd-pakkhik') || REPORT_TEMPLATE_CATALOG[0],
        reportDb.officer
      );

    const template = {
      ...baseTpl,
      orientation: lsdRegOrientation,
      reportTitle: 'এলএসডি খামালভিত্তিক মজুদ, প্রাপ্তি ও বিতরণ রেজিস্টার',
      subject: `${reportDb.lsdSettings?.lsdName || 'শিকারপুর এলএসডি'}-এর খামালভিত্তিক শস্যের মজুদ ও বিতরণ রেজিস্টার`,
      introText: '',
      conditionsText: '',
      showSignature: false,
      showCopyBlock: false,
      showCopySignature: false,
      hideTopMemoRow: false,
    };

    const leaves: DocColumnLeaf[] = [
      { key: 'khamarNo', label: 'খামাল নং', align: 'center', widthPct: 12 },
      { key: 'godown', label: 'গোডাউন', align: 'center', widthPct: 8 },
      { key: 'commodity', label: 'পণ্য ও খাত', align: 'left', widthPct: 14, wrapText: true },
      { key: 'receiptDate', label: 'প্রাপ্তির তারিখ', align: 'center', widthPct: 10 },
      { key: 'initialQty', label: 'প্রারম্ভিক মজুদ (মে.টন ও বস্তা)', align: 'right', widthPct: 14 },
      { key: 'deliveredQty', label: 'মোট বিতরণ (মে.টন ও বস্তা)', align: 'right', widthPct: 14 },
      { key: 'shortfallQty', label: 'ঘাটতি (মে.টন)', align: 'right', widthPct: 10 },
      { key: 'remainingQty', label: 'বর্তমান অবশিষ্ট (মে.টন ও বস্তা)', align: 'right', widthPct: 14 },
    ];
    const columns: DocColumnGroup[] = leaves.map((leaf) => ({ label: leaf.label, leaf }));

    let sumInit = 0;
    let sumInitBags = 0;
    let sumDel = 0;
    let sumDelBags = 0;
    let sumShort = 0;
    let sumRem = 0;
    let sumRemBags = 0;

    const rows: DocRowData[] = khamarBalances.map((b) => {
      sumInit += b.khamar.initialQty;
      sumInitBags += b.khamar.initialBags;
      sumDel += b.deliveredQty;
      sumDelBags += b.deliveredBags;
      sumShort += b.shortfallQty;
      sumRem += b.verifiedQty;
      sumRemBags += b.verifiedBags;

      return {
        id: b.khamar.id,
        cells: {
          khamarNo: toBnDigits(b.khamar.khamarNo),
          godown: toBnDigits(b.khamar.godownNo || '১'),
          commodity: `${b.khamar.commodity}${b.khamar.sectorName ? ` (${b.khamar.sectorName})` : ''}`,
          receiptDate: b.khamar.receiptDate ? formatBnDate(b.khamar.receiptDate) : '—',
          initialQty: `${formatBnQty(b.khamar.initialQty)} মে.টন\n(${formatBnInt(b.khamar.initialBags)} বস্তা)`,
          deliveredQty: `${formatBnQty(b.deliveredQty)} মে.টন\n(${formatBnInt(b.deliveredBags)} বস্তা)`,
          shortfallQty: b.shortfallQty > 0 ? formatBnQty(b.shortfallQty) : '—',
          remainingQty: `${formatBnQty(b.verifiedQty)} মে.টন\n(${formatBnInt(b.verifiedBags)} বস্তা)`,
        },
      };
    });

    const totalRow = {
      label: 'সর্বমোট =',
      labelColSpan: 4,
      values: {
        initialQty: `${formatBnQty(sumInit)} মে.টন (${formatBnInt(sumInitBags)} ব.)`,
        deliveredQty: `${formatBnQty(sumDel)} মে.টন (${formatBnInt(sumDelBags)} ব.)`,
        shortfallQty: formatBnQty(sumShort),
        remainingQty: `${formatBnQty(sumRem)} মে.টন (${formatBnInt(sumRemBags)} ব.)`,
      },
    };

    const secondaryColumns: DocColumnLeaf[] = [
      { key: 'godown', label: 'গোডাউন', align: 'center' },
      { key: 'bagType', label: 'খালি বস্তার ধরন', align: 'left' },
      { key: 'received', label: 'মোট প্রাপ্তি (টি)', align: 'right' },
      { key: 'issued', label: 'মোট বিলি/বিক্রয় (টি)', align: 'right' },
      { key: 'balance', label: 'মজুদ স্থিতি (টি)', align: 'right' },
    ];
    const secondaryRows: DocRowData[] = emptyBagBalances.map((eb) => ({
      id: `${eb.godownNo}-${eb.bagType}`,
      cells: {
        godown: toBnDigits(eb.godownNo),
        bagType: eb.bagTypeLabel,
        received: formatBnInt(eb.receiptBags),
        issued: formatBnInt(eb.issuedBags),
        balance: formatBnInt(eb.verifiedBags),
      },
    }));

    return {
      template,
      columns,
      leaves,
      rows,
      totalRow,
      secondarySection:
        secondaryRows.length > 0
          ? {
              title: 'খালি বস্তার মজুদ সারসংক্ষেপ',
              columns: secondaryColumns,
              rows: secondaryRows,
            }
          : null,
    };
  }, [reportDb, lsdRegOrientation, khamarBalances, emptyBagBalances]);

  const lsdMemo = reportDb.reportMemos?.['lsd-khamal-reg'] || {
    no: '',
    date: todayIsoDate(),
  };

  const handleDownloadTr21Pdf = async () => {
    const host = tr21HostRef.current;
    if (!host) return;
    const pages = Array.from(host.querySelectorAll('.official-a4-page')) as HTMLElement[];
    if (pages.length === 0) return;
    setTr21Downloading(true);
    try {
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      for (let i = 0; i < pages.length; i++) {
        const canvas = await html2canvas(pages[i], {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        if (i > 0) pdf.addPage('a4', 'portrait');
        const imgData = canvas.toDataURL('image/jpeg', 0.94);
        pdf.addImage(imgData, 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }
      const blob = pdf.output('blob');
      triggerBlobDownload(
        blob,
        `TR21_Bill_${bnToEnDigits(activeTr21Payload?.code || 'bill')}_${todayIsoDate()}.pdf`
      );
    } catch {
      setSheetStatus({ ok: false, text: 'টি.আর. ২১ PDF তৈরি করা যায়নি।' });
    } finally {
      setTr21Downloading(false);
    }
  };

  const effectiveUpazilaMode = forcedMode || upazilaSubTab;
  const effectiveLsdMode =
    forcedMode === 'registers'
      ? 'khamal-register'
      : forcedMode === 'reports'
        ? 'pakkhik'
        : lsdSubTab;
  const effectiveAccountsMode = forcedMode || 'reports';

  return (
    <UnsignedReportContext.Provider value={true}>
      <div
        data-unsigned-mode="1"
        className="max-w-7xl mx-auto px-3 sm:px-5 py-3 sm:py-4 pb-24 space-y-3"
      >
        {/* Slim Control Toolbar (Branch Selector, FY, Live Sheet Sync) */}
        <div className="no-print rounded-2xl border border-slate-200 bg-white p-2.5 sm:p-3 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Permitted Branch Selector */}
            <div className="flex flex-wrap items-center gap-1.5">
              {RBAC_BRANCH_META.filter((b) => allowedBranches.includes(b.key)).map((b) => {
                const active = branch === b.key;
                const Icon =
                  b.key === 'upazila'
                    ? FileSpreadsheet
                    : b.key === 'lsd'
                      ? Warehouse
                      : Coins;
                return (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => setBranch(b.key)}
                    className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#0D6E4E] text-white border-[#0D6E4E] shadow-xs'
                        : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{b.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!hideHeaderBanner && (
                <span className="rounded-lg bg-slate-100 border border-slate-200 px-2.5 py-1.5 text-[11px] font-bold text-slate-600">
                  স্বাক্ষর-বিহীন কপি
                </span>
              )}

              <select
                value={selectedFy}
                onChange={(e) => setSelectedFy(e.target.value)}
                className="min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-extrabold text-slate-900"
                aria-label="অর্থবছর নির্বাচন"
              >
                {fyOptions.map((fy) => (
                  <option key={fy} value={fy}>
                    অর্থবছর: {toBnDigits(fy)}
                  </option>
                ))}
              </select>

              <button
                type="button"
                disabled={syncingSheet}
                onClick={() => {
                  if (!showSheetBox && !localFallbackDb) {
                    void handleSyncFromSheet(false);
                  } else {
                    setShowSheetBox((v) => !v);
                  }
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-extrabold text-slate-700 cursor-pointer"
                title="Google Sheet থেকে লাইভ তথ্য আনুন"
              >
                <RefreshCw className={`h-4 w-4 text-[#0D6E4E] ${syncingSheet ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">সিঙ্ক</span>
              </button>
            </div>
          </div>

          {showSheetBox && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-slate-100">
              <input
                type="text"
                value={sheetInput}
                onChange={(e) => setSheetInput(e.target.value)}
                placeholder="Google Sheet ID বা লিংক..."
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800"
              />
              <button
                type="button"
                disabled={syncingSheet}
                onClick={() => void handleSyncFromSheet(false)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#0D6E4E] hover:bg-[#074E38] disabled:opacity-60 px-4 py-2 text-xs font-extrabold text-white cursor-pointer shrink-0"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingSheet ? 'animate-spin' : ''}`} />
                <span>{syncingSheet ? 'তথ্য আনা হচ্ছে...' : 'লাইভ সিঙ্ক করুন'}</span>
              </button>
            </div>
          )}

          {sheetStatus && (
            <div
              className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-start justify-between gap-2 ${
                sheetStatus.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}
            >
              <div className="flex items-start gap-2">
                {sheetStatus.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                )}
                <span>{sheetStatus.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setSheetStatus(null)}
                className="text-[11px] font-extrabold opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                বন্ধ
              </button>
            </div>
          )}
        </div>

        {/* BRANCH 1: UPAZILA */}
        {branch === 'upazila' && (
          <div className="space-y-4">
            {!forcedMode && (
              <div className="no-print inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
                <button
                  type="button"
                  onClick={() => setUpazilaSubTab('registers')}
                  className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    effectiveUpazilaMode === 'registers'
                      ? 'bg-[#E2136E] text-white'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <BookOpen className="h-4 w-4" />
                  <span>রেজিস্টারসমূহ</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUpazilaSubTab('reports')}
                  className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    effectiveUpazilaMode === 'reports'
                      ? 'bg-[#E2136E] text-white'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <FileText className="h-4 w-4" />
                  <span>রিপোর্টসমূহ</span>
                </button>
              </div>
            )}

            {effectiveUpazilaMode === 'registers' ? (
              <RegistersView
                db={reportDb}
                controlledFy={selectedFy}
                onChangeFy={setSelectedFy}
                activeRegisterId={activeRegisterId}
                openTrigger={registerOpenTrigger}
                onSelectRegister={(id) => {
                  setActiveRegisterId(id);
                  setRegisterOpenTrigger((t) => t + 1);
                }}
                onEditTemplate={handleUnsignedTemplateNotice}
                onChangeOrientation={handleChangeOrientation}
              />
            ) : (
              <ReportsView
                db={reportDb}
                controlledFy={selectedFy}
                onChangeFy={setSelectedFy}
                activeReportId={activeReportId}
                onSelectReport={setActiveReportId}
                onSaveReportMemo={handleSaveReportMemo}
                onSaveAllocOrderForm={handleSaveAllocOrderForm}
                onUpdateOfficer={handleUpdateOfficerReadOnly}
                onEditTemplate={handleUnsignedTemplateNotice}
                onChangeOrientation={handleChangeOrientation}
              />
            )}
          </div>
        )}

        {/* BRANCH 2: LSD */}
        {branch === 'lsd' && (
          <div className="space-y-4">
            <div className="no-print flex flex-wrap items-center justify-between gap-2">
              {!forcedMode ? (
                <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setLsdSubTab('pakkhik')}
                    className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                      effectiveLsdMode === 'pakkhik'
                        ? 'bg-[#E2136E] text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                    <span>পাক্ষিক মজুদ যাচাই প্রতিবেদন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setLsdSubTab('khamal-register')}
                    className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                      effectiveLsdMode === 'khamal-register'
                        ? 'bg-[#E2136E] text-white'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <BookOpen className="h-4 w-4" />
                    <span>খামাল ও খালি বস্তা রেজিস্টার</span>
                  </button>
                </div>
              ) : (
                <div className="text-xs sm:text-sm font-extrabold text-slate-800">
                  {effectiveLsdMode === 'khamal-register'
                    ? 'এলএসডি খামাল ও খালি বস্তা রেজিস্টার'
                    : 'এলএসডি পাক্ষিক মজুদ যাচাই প্রতিবেদন'}
                </div>
              )}

              {effectiveLsdMode === 'khamal-register' && (
                <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setLsdRegOrientation('landscape')}
                    className={`min-h-[40px] rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      lsdRegOrientation === 'landscape'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700'
                    }`}
                  >
                    Landscape
                  </button>
                  <button
                    type="button"
                    onClick={() => setLsdRegOrientation('portrait')}
                    className={`min-h-[40px] rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
                      lsdRegOrientation === 'portrait'
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700'
                    }`}
                  >
                    Portrait
                  </button>
                </div>
              )}
            </div>

            {effectiveLsdMode === 'pakkhik' ? (
              <PakkhikReportView
                db={reportDb}
                onSaveReportMemo={handleSaveReportMemo}
                onEditTemplate={handleUnsignedTemplateNotice}
                hideEditControls
                unsignedMode
              />
            ) : (
              <OfficialA4Document
                template={lsdRegisterDoc.template}
                officer={reportDb.officer}
                memoNo={lsdMemo.no}
                memoDate={lsdMemo.date}
                onSaveMemo={(no, date) => handleSaveReportMemo('lsd-khamal-reg', no, date)}
                columns={lsdRegisterDoc.columns}
                leaves={lsdRegisterDoc.leaves}
                showSerialCol
                rows={lsdRegisterDoc.rows}
                totalRow={lsdRegisterDoc.totalRow}
                secondarySection={lsdRegisterDoc.secondarySection}
                showRecipientBlock={false}
                showIntroBlock={false}
                showCopyBlock={false}
                showOfficerSignatureBlock={false}
                pdfFileName={`LSD_Khamal_Register_${todayIsoDate()}.pdf`}
                onEditTemplate={handleUnsignedTemplateNotice}
              />
            )}
          </div>
        )}

        {/* BRANCH 3: ACCOUNTS (Identical Circular Icon Grid Pattern as Main App) */}
        {branch === 'accounts' && (
          <div className="space-y-4">
            {effectiveAccountsMode === 'registers' ? (
              accountsRegTarget ? (
                <div className="space-y-3">
                  <div className="no-print flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setAccountsRegTarget(null)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4" />
                      <span>সব রেজিস্টার আইকনে ফিরুন</span>
                    </button>
                  </div>
                  {accountsRegTarget === 'reg2' ? (
                    <Reg2View
                      db={reportDb}
                      fy={accountsFy}
                      onSaveNotesPrefix={() => READ_ONLY_ERR}
                      onNotify={(ok, text) => setSheetStatus({ ok, text })}
                    />
                  ) : accountsRegTarget === 'cashbook' ? (
                    <AccountsCashBookView
                      db={reportDb}
                      fy={accountsFy}
                      onSaveNotesPrefix={() => READ_ONLY_ERR}
                      onNotify={(ok, text) => setSheetStatus({ ok, text })}
                    />
                  ) : accountsRegTarget === 'purchase-reg' ? (
                    <PurchaseRegisterView
                      db={reportDb}
                      fy={accountsFy}
                      allowContentEdit={false}
                      unsignedMode
                      onSaveNotesPrefix={() => READ_ONLY_ERR}
                      onNotify={(ok, text) => setSheetStatus({ ok, text })}
                    />
                  ) : (
                    <Reg1View
                      db={reportDb}
                      fy={accountsFy}
                      initialCode={accountsRegTarget}
                      onSaveReg1Rows={() => READ_ONLY_ERR}
                      onNotify={(ok, text) => setSheetStatus({ ok, text })}
                    />
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5 rounded-2xl bg-white border border-slate-200 p-3 sm:p-4 shadow-xs">
                  <button
                    type="button"
                    onClick={() => setAccountsRegTarget('reg2')}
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
                    onClick={() => setAccountsRegTarget('purchase-reg')}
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
                    onClick={() => setAccountsRegTarget('cashbook')}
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

                  {[...accountsData.sectors]
                    .map((s, origIdx) => {
                      const cleanCode = bnToEnDigits(s.code).trim();
                      const t = reg2Totals[cleanCode] || { a: 0, b: 0 };
                      const hasRows = accountsData.reg1.some(
                        (r) =>
                          bnToEnDigits(r.fy).trim() === bnToEnDigits(accountsFy).trim() &&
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
                          onClick={() => setAccountsRegTarget(cleanCode)}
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
              )
            ) : (
              <div className="space-y-4">
                <div className="no-print grid grid-cols-3 sm:grid-cols-5 gap-y-3 gap-x-2 rounded-2xl bg-white border border-slate-200 p-3 shadow-xs">
                  {(
                    [
                      {
                        key: 'sal',
                        label: 'ছক-ক (বেতন-ভাতা)',
                        icon: Users,
                        tone: 'bg-rose-50 text-[#E2136E] border-rose-200',
                      },
                      {
                        key: 'paymaster',
                        label: 'বেতন মাস্টার',
                        icon: ClipboardList,
                        tone: 'bg-indigo-50 text-indigo-700 border-indigo-200',
                      },
                      {
                        key: 'kha',
                        label: 'ছক-খ (বেতন ব্যতীত)',
                        icon: FileSpreadsheet,
                        tone: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                      },
                      {
                        key: 'cal',
                        label: 'চাল ক্রয় চাহিদা',
                        icon: Wheat,
                        tone: 'bg-amber-50 text-amber-700 border-amber-200',
                      },
                      {
                        key: 'bnk',
                        label: 'ব্যাংক চার্জ চাহিদা',
                        icon: Landmark,
                        tone: 'bg-cyan-50 text-cyan-700 border-cyan-200',
                      },
                      {
                        key: 'rep',
                        label: 'পুনর্ভরণ',
                        icon: Wheat,
                        tone: 'bg-amber-50 text-amber-700 border-amber-200',
                      },
                      {
                        key: 'mexp',
                        label: 'মাসিক প্রকৃত ব্যয়',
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
                        label: 'ক্যাশ বই (৩৭৬)',
                        icon: BookOpen,
                        tone: 'bg-sky-50 text-sky-700 border-sky-200',
                      },
                      {
                        key: 'tr21',
                        label: 'টি.আর. ২১ বিল',
                        icon: Printer,
                        tone: 'bg-purple-50 text-purple-700 border-purple-200',
                      },
                    ] as const
                  ).map((item) => {
                    const SIcon = item.icon;
                    const active = accountsReportTarget === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setAccountsReportTarget(item.key)}
                        className="group flex flex-col items-center text-center gap-1.5 p-1.5 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[96px]"
                      >
                        <span
                          className={`h-12 w-12 sm:h-14 sm:w-14 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                            active
                              ? 'bg-[#E2136E] text-white border-[#E2136E] ring-2 ring-[#E2136E] ring-offset-2'
                              : item.tone
                          }`}
                        >
                          <SIcon className="h-5 w-5 sm:h-6 sm:w-6" />
                        </span>
                        <span className="text-[11px] sm:text-xs font-bold text-slate-900 leading-snug">
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {accountsReportTarget === 'sal' && (
                  <SalaryScheduleView
                    db={reportDb}
                    fy={accountsFy}
                    onSaveSalaryRows={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'paymaster' && (
                  <PayMasterView
                    db={reportDb}
                    fy={accountsFy}
                    onSavePayMasterEntry={() => READ_ONLY_ERR}
                    onDeletePayMasterEntry={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'kha' && (
                  <KhaScheduleView
                    db={reportDb}
                    fy={accountsFy}
                    onSaveKhaEntries={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'cal' && (
                  <ProcurementDemandView
                    kind="cal"
                    db={reportDb}
                    fy={accountsFy}
                    onSaveNotesPrefix={() => READ_ONLY_ERR}
                    onChangeFy={setSelectedFy}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'bnk' && (
                  <ProcurementDemandView
                    kind="bnk"
                    db={reportDb}
                    fy={accountsFy}
                    onSaveNotesPrefix={() => READ_ONLY_ERR}
                    onChangeFy={setSelectedFy}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'rep' && (
                  <ReimbursementReportView
                    db={reportDb}
                    fy={accountsFy}
                    allowContentEdit={false}
                    onSaveNotesPrefix={() => READ_ONLY_ERR}
                    onChangeFy={setSelectedFy}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'mexp' && (
                  <MexpView
                    db={reportDb}
                    fy={accountsFy}
                    allowContentEdit={false}
                    onSaveMexpMonth={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'surr' && (
                  <SurrenderView
                    db={reportDb}
                    fy={accountsFy}
                    allowContentEdit={false}
                    onSaveNotesPrefix={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'cashbook' && (
                  <AccountsCashBookView
                    db={reportDb}
                    fy={accountsFy}
                    onSaveNotesPrefix={() => READ_ONLY_ERR}
                    onNotify={(ok, text) => setSheetStatus({ ok, text })}
                  />
                )}
                {accountsReportTarget === 'tr21' && (
                  <div className="space-y-3">
                    <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
                      <select
                        value={selectedTr21BillId}
                        onChange={(e) => setSelectedTr21BillId(e.target.value)}
                        className="min-h-[44px] flex-1 min-w-[220px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-900"
                        aria-label="টি.আর. ২১ বিল নির্বাচন"
                      >
                        {tr21Bills.length === 0 ? (
                          <option value="">এই অর্থবছরে কোনো বিল পাওয়া যায়নি</option>
                        ) : (
                          tr21Bills.map((b) => (
                            <option key={b.id} value={b.id}>
                              {toBnDigits(b.code)} — {b.title || b.payee || 'ব্যয়ের বিল'} (
                              {b.token ? `টোকেন ${toBnDigits(b.token)}` : b.voucher || b.fy})
                            </option>
                          ))
                        )}
                      </select>

                      {activeTr21Payload && (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleDownloadTr21Pdf()}
                            disabled={tr21Downloading}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
                          >
                            <Download className="h-4 w-4" />
                            <span>{tr21Downloading ? 'PDF হচ্ছে...' : 'PDF ডাউনলোড'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => triggerSafePrint()}
                            className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#c5105e] px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
                          >
                            <Printer className="h-4 w-4" />
                            <span>প্রিন্ট</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {activeTr21Payload ? (
                      <ReportZoomFrame
                        naturalWidthPx={794}
                        zoomPct={FIXED_REPORT_ZOOM_PCT}
                        scrollClassName="official-print-scroll-wrap bg-slate-200/80 rounded-2xl p-2 sm:p-4 overflow-x-auto"
                      >
                        <Tr21A4Pages
                          data={activeTr21Payload}
                          officer={reportDb.officer}
                          hostRef={tr21HostRef}
                        />
                      </ReportZoomFrame>
                    ) : (
                      <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs font-bold text-slate-500">
                        প্রদর্শনের জন্য কোনো টি.আর. ২১ বিল পাওয়া যায়নি।
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </UnsignedReportContext.Provider>
  );
};
