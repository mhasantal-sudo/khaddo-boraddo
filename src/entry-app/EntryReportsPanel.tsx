import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Coins,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  ShieldAlert,
  Warehouse,
} from 'lucide-react';
import {
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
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
  formatBnDate,
  formatBnInt,
  formatBnQty,
  getEffectiveDefaultFy,
  listFiscalYearOptions,
  toBnDigits,
  todayIsoDate,
} from '../shared/bnUtils';
import { computeEmptyBagBalances, computeKhamarBalances } from '../shared/lsdEngine';
import { ReportsView, type ReportSectionId } from '../components/ReportsView';
import { RegistersView } from '../components/RegistersView';
import { PakkhikReportView } from '../components/PakkhikReportView';
import { OfficialA4Document, type DocColumnGroup, type DocColumnLeaf, type DocRowData } from '../components/OfficialA4Document';
import {
  KhaScheduleView,
  MexpView,
  PayMasterView,
  Reg1View,
  Reg2View,
  ReimbursementReportView,
  SalaryScheduleView,
  SurrenderView,
} from '../components/AccountsReportsViews';
import { AccountsCashBookView } from '../components/AccountsCashBookView';
import { PurchaseRegisterView } from '../components/PurchaseRegisterView';
import {
  buildUnsignedEntryDatabase,
  enforceStrictUnsignedDb,
  hydrateEntryReportDatabaseFromSheet,
} from './entryDbBuilder';

interface EntryReportsPanelProps {
  user: CollabAuthUser;
  masterRef: SharedMasterReferenceBundle | null;
}

const SHEET_STORAGE_KEY = 'khaddo_entry_report_sheet_id';

const READ_ONLY_ERR = {
  ok: false,
  error: 'এন্ট্রি অ্যাপে রিপোর্ট ও রেজিস্টার কেবল দেখা ও স্বাক্ষর-ছাড়া প্রিন্ট করা যায়। মূল পরিবর্তন অ্যাডমিন প্যানেল থেকে করতে হবে।',
};

type AccountsReportTab =
  | 'reg1'
  | 'reg2'
  | 'purchase-reg'
  | 'cashbook'
  | 'mexp'
  | 'salary'
  | 'paymaster'
  | 'kha'
  | 'surrender'
  | 'reimburse';

export const EntryReportsPanel: React.FC<EntryReportsPanelProps> = ({ user, masterRef }) => {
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

  const [sheetHydratedDb, setSheetHydratedDb] = useState<AllocationDatabase | null>(null);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [sheetStatus, setSheetStatus] = useState<{ ok: boolean; text: string } | null>(null);

  // Local non-persistent overrides for memo numbers, dates & portrait/landscape orientation while printing
  const [memoOverrides, setMemoOverrides] = useState<Record<string, { no: string; date: string }>>({});
  const [orientationOverrides, setOrientationOverrides] = useState<
    Partial<Record<ReportTemplateId, 'portrait' | 'landscape'>>
  >({});

  const baseUnsignedDb = useMemo(
    () =>
      buildUnsignedEntryDatabase({
        masterRef,
        sheetDb: sheetHydratedDb,
      }),
    [masterRef, sheetHydratedDb]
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
    });
  }, [baseUnsignedDb, orientationOverrides, memoOverrides]);

  const fyOptions = useMemo(() => listFiscalYearOptions(reportDb), [reportDb]);
  const [selectedFy, setSelectedFy] = useState<string>(() => getEffectiveDefaultFy(reportDb.officer));
  useEffect(() => {
    const eff = getEffectiveDefaultFy(reportDb.officer);
    if (eff && !selectedFy) setSelectedFy(eff);
  }, [reportDb.officer, selectedFy]);

  // Sub-views per branch
  const [upazilaSubTab, setUpazilaSubTab] = useState<'registers' | 'reports'>('registers');
  const [activeRegisterId, setActiveRegisterId] = useState<RegisterId>('reg-food');
  const [registerOpenTrigger, setRegisterOpenTrigger] = useState<number>(0);
  const [activeReportId, setActiveReportId] = useState<ReportSectionId>('monthly-dist');

  const [lsdSubTab, setLsdSubTab] = useState<'pakkhik' | 'khamal-register'>('pakkhik');
  const [lsdRegOrientation, setLsdRegOrientation] = useState<'portrait' | 'landscape'>('landscape');

  const [accountsSubTab, setAccountsSubTab] = useState<AccountsReportTab>('reg1');

  const handleSyncFromSheet = async (silent = false) => {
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

  // Auto-hydrate report data once when opening the Reports tab so Challans/LSD/Accounts are ready immediately
  useEffect(() => {
    if (!sheetHydratedDb && !syncingSheet) {
      void handleSyncFromSheet(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSaveReportMemo = (key: string, no: string, date: string) => {
    setMemoOverrides((prev) => ({
      ...prev,
      [key]: { no, date },
    }));
  };

  const handleChangeOrientation = (tplId: ReportTemplateId, orientation: 'portrait' | 'landscape') => {
    setOrientationOverrides((prev) => ({
      ...prev,
      [tplId]: orientation,
    }));
  };

  const handleUnsignedTemplateNotice = () => {
    setSheetStatus({
      ok: false,
      text: 'এন্ট্রি অ্যাপে টেমপ্লেট এডিট বা ডিজিটাল স্বাক্ষর যুক্ত করা অনুমোদিত নয়; এখান থেকে সব রিপোর্ট ও রেজিস্টার স্বাক্ষর-ছাড়া প্রিন্ট হবে।',
    });
  };

  const handleUpdateOfficerReadOnly = (patch: Partial<OfficerProfileSettings>) => {
    // Allow non-signature cosmetic layout adjustments if ever invoked, never signatureImageUrl
    void patch;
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

  return (
    <div data-unsigned-mode="1" className="max-w-7xl mx-auto px-3 sm:px-5 py-4 space-y-4">
      {/* Strict Unsigned Notice + Sheet Hydration Controls */}
      <div className="no-print rounded-2xl border border-amber-300 bg-amber-50/90 p-3.5 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0">
              <Printer className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold text-amber-950">
                  রিপোর্ট ও রেজিস্টার প্রিন্ট (স্বাক্ষর ছাড়া)
                </h2>
                <span className="rounded-md bg-rose-600 text-white px-2 py-0.5 text-[10px] font-extrabold">
                  ডিজিটাল স্বাক্ষর বন্ধ
                </span>
              </div>
              <p className="text-xs text-amber-900 mt-0.5">
                এখান থেকে আপনার অনুমোদিত শাখার সকল রিপোর্ট ও রেজিস্টার দেখতে, PDF ডাউনলোড করতে এবং প্রিন্ট করতে পারবেন। এন্ট্রি অ্যাপে কোনো কর্মকর্তার ডিজিটাল স্বাক্ষর প্রিন্ট হবে না।
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              className="min-h-[38px] rounded-xl border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-extrabold text-slate-900"
              aria-label="অর্থবছর নির্বাচন"
            >
              {fyOptions.map((fy) => (
                <option key={fy} value={fy}>
                  অর্থবছর: {toBnDigits(fy)}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Sheet Sync Row */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-amber-200/80">
          <div className="flex-1 min-w-0">
            <label className="sr-only" htmlFor="entry-sheet-id">
              Google Sheet ID বা লিংক
            </label>
            <input
              id="entry-sheet-id"
              type="text"
              value={sheetInput}
              onChange={(e) => setSheetInput(e.target.value)}
              placeholder="রিপোর্ট ও রেজিস্টারের লাইভ ডেটার জন্য Google Sheet ID বা লিংক..."
              className="w-full min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs text-slate-800"
            />
          </div>
          <button
            type="button"
            disabled={syncingSheet}
            onClick={() => void handleSyncFromSheet(false)}
            className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 px-3.5 py-1.5 text-xs font-extrabold text-white cursor-pointer shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncingSheet ? 'animate-spin' : ''}`} />
            <span>{syncingSheet ? 'তথ্য আনা হচ্ছে...' : 'Google Sheet থেকে লাইভ তথ্য আনুন'}</span>
          </button>
        </div>

        {sheetStatus && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs font-bold flex items-start gap-2 ${
              sheetStatus.ok
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-rose-300 bg-rose-50 text-rose-900'
            }`}
          >
            {sheetStatus.ok ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{sheetStatus.text}</span>
          </div>
        )}
      </div>

      {/* Permitted Branch Selector */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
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
                className={`min-h-[42px] inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs sm:text-sm font-extrabold cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{b.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {user.allowedCategories && user.allowedCategories.length > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-[11px] font-bold text-emerald-900">
              <span>অনুমোদিত খাত: {user.allowedCategories.join(', ')}</span>
            </div>
          )}
          <div className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-slate-200 px-3 py-1.5 text-[11px] font-bold text-slate-600">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            <span>স্বাক্ষর-বিহীন কপি প্রিন্ট মোড</span>
          </div>
        </div>
      </div>

      {/* BRANCH 1: UPAZILA */}
      {branch === 'upazila' && (
        <div className="space-y-4">
          <div className="no-print inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setUpazilaSubTab('registers')}
              className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                upazilaSubTab === 'registers'
                  ? 'bg-[#E2136E] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span>রেজিস্টারসমূহ (১৫+টি)</span>
            </button>
            <button
              type="button"
              onClick={() => setUpazilaSubTab('reports')}
              className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                upazilaSubTab === 'reports'
                  ? 'bg-[#E2136E] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FileText className="h-4 w-4" />
              <span>মাসিক ও বরাদ্দ রিপোর্ট</span>
            </button>
          </div>

          {upazilaSubTab === 'registers' ? (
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
            <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
              <button
                type="button"
                onClick={() => setLsdSubTab('pakkhik')}
                className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                  lsdSubTab === 'pakkhik'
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
                className={`rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                  lsdSubTab === 'khamal-register'
                    ? 'bg-[#E2136E] text-white'
                    : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                <BookOpen className="h-4 w-4" />
                <span>খামাল ও খালি বস্তা রেজিস্টার</span>
              </button>
            </div>

            {lsdSubTab === 'khamal-register' && (
              <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setLsdRegOrientation('landscape')}
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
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
                  className={`rounded-lg px-3 py-1.5 font-bold cursor-pointer ${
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

          {lsdSubTab === 'pakkhik' ? (
            <PakkhikReportView
              db={reportDb}
              onSaveReportMemo={handleSaveReportMemo}
              onEditTemplate={handleUnsignedTemplateNotice}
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

      {/* BRANCH 3: ACCOUNTS */}
      {branch === 'accounts' && (
        <div className="space-y-4">
          <div className="no-print flex flex-wrap gap-1.5 rounded-2xl bg-white border border-slate-200 p-2 shadow-xs">
            {(
              [
                { key: 'reg1', label: 'রেজিস্টার-১' },
                { key: 'reg2', label: 'রেজিস্টার-২ (মোট)' },
                { key: 'purchase-reg', label: 'ক্রয় রেজিস্টার' },
                { key: 'cashbook', label: 'ক্যাশ বহি' },
                { key: 'mexp', label: 'মাসিক প্রকৃত ব্যয় (MEXP)' },
                { key: 'salary', label: 'বেতন-ভাতা ছক' },
                { key: 'paymaster', label: 'বেতন মাস্টার' },
                { key: 'kha', label: 'চাহিদা ছক (খ)' },
                { key: 'surrender', label: 'সমর্পণ প্রতিবেদন' },
                { key: 'reimburse', label: 'রিইম্বার্সমেন্ট' },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setAccountsSubTab(t.key)}
                className={`rounded-xl px-3 py-2 text-xs font-extrabold border cursor-pointer ${
                  accountsSubTab === t.key
                    ? 'bg-[#E2136E] text-white border-[#E2136E]'
                    : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {accountsSubTab === 'reg1' && (
            <Reg1View
              db={reportDb}
              fy={selectedFy}
              onSaveReg1Rows={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'reg2' && (
            <Reg2View
              db={reportDb}
              fy={selectedFy}
              onSaveNotesPrefix={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'purchase-reg' && (
            <PurchaseRegisterView
              db={reportDb}
              fy={selectedFy}
              allowContentEdit={false}
              unsignedMode
              onSaveNotesPrefix={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'cashbook' && (
            <AccountsCashBookView
              db={reportDb}
              fy={selectedFy}
              onSaveNotesPrefix={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'mexp' && (
            <MexpView
              db={reportDb}
              fy={selectedFy}
              allowContentEdit={false}
              onSaveMexpMonth={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'salary' && (
            <SalaryScheduleView
              db={reportDb}
              fy={selectedFy}
              onSaveSalaryRows={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'paymaster' && (
            <PayMasterView
              db={reportDb}
              fy={selectedFy}
              onSavePayMasterEntry={() => READ_ONLY_ERR}
              onDeletePayMasterEntry={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'kha' && (
            <KhaScheduleView
              db={reportDb}
              fy={selectedFy}
              onSaveKhaEntries={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'surrender' && (
            <SurrenderView
              db={reportDb}
              fy={selectedFy}
              allowContentEdit={false}
              onSaveNotesPrefix={() => READ_ONLY_ERR}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}

          {accountsSubTab === 'reimburse' && (
            <ReimbursementReportView
              db={reportDb}
              fy={selectedFy}
              allowContentEdit={false}
              onSaveNotesPrefix={() => READ_ONLY_ERR}
              onChangeFy={setSelectedFy}
              onNotify={(ok, text) => setSheetStatus({ ok, text })}
            />
          )}
        </div>
      )}
    </div>
  );
};
