import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FolderGit2,
  History,
  ImagePlus,
  Pencil,
  PenTool,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  DEFAULT_LSD_NAMES,
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
  type AllocationCategory,
  type AllocationDatabase,
  type AllocationDbSnapshot,
  type AllocationSheetsConfig,
  type ChairmanEntry,
  type FireServiceEntry,
  type FoodDealer,
  type MillerEntry,
  type MillerRecipientRole,
  type OMSDealer,
  type OfficerProfileSettings,
  type RegisterId,
  type ReportTemplateConfig,
  type ReportTemplateId,
} from '../types/allocation';
import {
  DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
  SOURCE_DATA_SPREADSHEET_ID,
  type DriveSpreadsheetFile,
} from '../types/grain';
import { buildRegisterData } from '../shared/allocReportEngine';
import { DEFAULT_ANDROID_CONFIG } from '../shared/androidConfig';
import {
  GOOGLE_AUTH_PROJECT_ID,
  LIVE_PWA_APP_URL,
  getApiBaseOrigin,
  getGoogleAccessToken,
  hasOpenExternalBrowserBridge,
  isAndroidWebViewOrigin,
  isInEmbeddedIframe,
  normalizeAiServerOverrideUrl,
  openExternalBrowserIfAndroid,
} from '../shared/googleAuth';
import { ALLOC_SHEET_TABS, buildMainAppsScriptCode } from '../shared/allocSheetsSync';
import { triggerBlobDownload } from '../shared/downloadUtils';
import {
  callAndroidNativeHttp,
  getAndroidNativeBridgeVersion,
  hasAndroidNativeHttpBridge,
} from '../shared/gasBridge';
import { extractSpreadsheetId } from '../shared/googleSheetsSync';
import {
  BENGALI_MONTHS,
  bnToEnDigits,
  describeFiscalYearRulePeriod,
  formatBnInt,
  formatBnMoney,
  formatBnQty,
  getEffectiveDefaultFy,
  listFiscalYearOptions,
  parseNum,
  toBnDigits,
} from '../shared/bnUtils';
import type { ActionResult, SheetSyncUiState } from '../store/useAllocationStore';
import type { GitHubPushResult } from '../shared/githubPush';
import type { CollabAuthUser } from '../types/collab';
import {
  buildSourceZipClientFallback,
  pushSourceToGitHubClientFallback,
} from '../shared/sourceBundleClient';
import { AdminAccessPanel } from './AdminAccessPanel';
import { GoogleSignInButton } from './GoogleSignInButton';
import { SourceCodeCopyModal } from './SourceCodeCopyModal';
import { ENTRY_ANDROID_CONFIG } from '../entry-app/entryAndroidConfig';
import { EntryApkExportModal } from '../entry-app/EntryApkExportModal';

export type SettingsTabKey = 'sheets' | 'templates' | 'officer' | 'master' | 'admin' | 'android';

interface AllocationSettingsViewProps {
  db: AllocationDatabase;
  sheetsConfig: AllocationSheetsConfig;
  activeTab: SettingsTabKey;
  selectedTemplateId: ReportTemplateId;
  focusedTemplateOnly?: boolean;
  onBackFromFocusedTemplate?: () => void;
  onChangeTab: (tab: SettingsTabKey) => void;
  onSelectTemplateId: (id: ReportTemplateId) => void;
  googleUser: User | null;
  hasGoogleToken: boolean;
  isGoogleSigningIn: boolean;
  googleAuthError: string | null;
  isSyncingSheets: boolean;
  hasPendingSheetSync?: boolean;
  sheetSyncState?: SheetSyncUiState;
  driveFiles?: DriveSpreadsheetFile[];
  onGoogleSignIn: () => Promise<ActionResult>;
  onGoogleSignOut: () => Promise<void>;
  onCancelGoogleSignIn?: () => void;
  onAutoDetectDrive?: () => Promise<ActionResult>;
  onCreateMainSheet?: (title?: string) => Promise<ActionResult>;
  onImportFromSourceSheet?: (sourceIdOrUrl?: string) => Promise<ActionResult>;
  onSyncFromSheet: (
    idOrUrl?: string,
    challanIdOrUrl?: string,
    challanGasUrl?: string,
    mainGasUrl?: string
  ) => Promise<ActionResult>;
  onPushToSheet: (overrideGasUrl?: string, overrideSheetId?: string) => Promise<ActionResult>;
  onUpdateSheetsConfig: (patch: Partial<AllocationSheetsConfig>) => void;
  onUpdateOfficer: (patch: Partial<OfficerProfileSettings>) => void;
  onUpdateTemplate: (id: ReportTemplateId, patch: Partial<ReportTemplateConfig>) => void;
  onResetTemplate: (id: ReportTemplateId) => void;
  onSaveFoodDealer: (d: Omit<FoodDealer, 'id'>, existingId?: string) => void;
  onDeleteFoodDealer: (id: string) => void;
  onSaveOMSDealer: (d: Omit<OMSDealer, 'id'>, existingId?: string) => void;
  onDeleteOMSDealer: (id: string) => void;
  onUpdateDealerTcbCards?: (
    updates: Array<{ kind: 'food' | 'oms'; id: string; tcbCardCount: number }>
  ) => void;
  onSaveChairman: (c: Omit<ChairmanEntry, 'id'>, existingId?: string) => void;
  onDeleteChairman: (id: string) => void;
  onSaveFireService: (f: Omit<FireServiceEntry, 'id'>, existingId?: string) => void;
  onDeleteFireService: (id: string) => void;
  onSaveMiller: (m: Omit<MillerEntry, 'id'>, existingId?: string) => void;
  onDeleteMiller: (id: string) => void;
  onSaveRate: (cat: AllocationCategory, unitPrice: number, taxRate: number) => void;
  onExportBackup: () => void;
  onImportBackup: (jsonText: string) => ActionResult;
  snapshots?: AllocationDbSnapshot[];
  onRecoverAndCleanChallans?: (pastedTableText?: string) => ActionResult;
  onRecoverChallansFromSnapshot?: (snapshotId: string) => ActionResult;
  onRestoreFullSnapshot?: (snapshotId: string) => ActionResult;
  onClearLocalData: () => void;
  collabUser?: CollabAuthUser | null;
  onAdminSessionChanged?: () => void;
}

const SHEET_TABS_REFERENCE = Object.values(ALLOC_SHEET_TABS).map((t) => t.name);

const DraftNumberInput: React.FC<{
  value: number;
  min: number;
  max: number;
  step?: string | number;
  fallback: number;
  allowDecimal?: boolean;
  onCommit: (nextVal: number) => void;
  className?: string;
}> = ({
  value,
  min,
  max,
  step = 1,
  fallback,
  allowDecimal = false,
  onCommit,
  className = '',
}) => {
  const [draft, setDraft] = useState(String(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const parseDraft = (raw: string): number | null => {
    const cleaned = bnToEnDigits(raw).replace(/,/g, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '.') return null;
    const n = Number(cleaned);
    if (!Number.isFinite(n)) return null;
    return allowDecimal ? Math.round(n * 100) / 100 : Math.round(n);
  };

  return (
    <input
      type="number"
      step={step}
      min={min}
      max={max}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const parsed = parseDraft(raw);
        if (parsed !== null && parsed >= min && parsed <= max) {
          onCommit(parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = parseDraft(draft);
        const finalVal =
          parsed === null ? fallback : Math.max(min, Math.min(max, parsed));
        onCommit(finalVal);
        setDraft(String(finalVal));
      }}
      className={className}
    />
  );
};

const REPORT_DEFAULT_COLUMNS: Record<string, Array<{ key: string; label: string }>> = {
  'monthly-dist': [
    { key: 'cat', label: 'খাতের নাম' },
    { key: 'pr', label: 'পূর্ববর্তী (চাল)' },
    { key: 'pw', label: 'পূর্ববর্তী (গম)' },
    { key: 'pa', label: 'পূর্ববর্তী (আটা)' },
    { key: 'pk', label: 'পূর্ববর্তী (কার্নেল)' },
    { key: 'cr', label: 'বর্তমান মাস (চাল)' },
    { key: 'cw', label: 'বর্তমান মাস (গম)' },
    { key: 'ca', label: 'বর্তমান মাস (আটা)' },
    { key: 'ck', label: 'বর্তমান মাস (কার্নেল)' },
    { key: 'tr', label: 'মোট (চাল)' },
    { key: 'tw', label: 'মোট (গম)' },
    { key: 'ta', label: 'মোট (আটা)' },
    { key: 'tk', label: 'মোট (কার্নেল)' },
  ],
  'alloc-summary': [
    { key: 'cat', label: 'খাতের নাম' },
    { key: 'grain', label: 'শস্য' },
    { key: 'ministry', label: 'মন্ত্রণালয় বরাদ্দ' },
    { key: 'dc', label: 'ডিসি বরাদ্দ' },
    { key: 'sub', label: 'উপবরাদ্দ' },
    { key: 'doQty', label: 'ডিও ইস্যু (বিতরণ)' },
    { key: 'remaining', label: 'অবশিষ্ট / বাকি' },
  ],
  'monthly-cash': [
    { key: 'monthName', label: 'মাসের নাম' },
    { key: 'channel', label: 'চ্যানেলের নাম' },
    { key: 'product', label: 'পণ্য' },
    { key: 'qty', label: 'সরবরাহকৃত পরিমাণ' },
    { key: 'rate', label: 'দর' },
    { key: 'challan', label: 'চালান নং / তারিখ' },
    { key: 'amount', label: 'জমাকৃত টাকার পরিমাণ' },
  ],
  'monthly-ep': [
    { key: 'inst', label: 'বিশেষ জরুরী গ্রাহক (ইপি)' },
    { key: 'cr', label: 'চলতি (চাল)' },
    { key: 'cw', label: 'চলতি (গম)' },
    { key: 'tr', label: 'মোট (চাল)' },
    { key: 'tw', label: 'মোট (গম)' },
  ],
  'alloc-food': [
    { key: 'union', label: 'ইউনিয়ন' },
    { key: 'serial', label: 'ক্রমিক' },
    { key: 'center', label: 'বিক্রয় কেন্দ্র' },
    { key: 'dealer', label: 'ডিলারের নাম' },
    { key: 'cards', label: 'কার্ড' },
    { key: 'totalRice', label: 'চালের পরিমাণ (মে.টন)' },
    { key: 'openingStock', label: 'প্রারম্ভিক মজুদ (মে.টন)' },
    { key: 'qtyWithoutKernel', label: 'চলতি মাসের বরাদ্দের পরিমাণ (মে.টন)' },
    { key: 'qty', label: 'চলতি মাসের বরাদ্দের পরিমাণ (কার্নেল ছাড়া)' },
    { key: 'kernelQty', label: 'বরাদ্দকৃত কার্নেলের পরিমাণ (মে.টন)' },
    { key: 'qtyWithKernel', label: 'কার্নেলসহ মোট বরাদ্দের পরিমাণ (মে.টন)' },
    { key: 'amount', label: 'টাকা' },
    { key: 'tax', label: 'আয়কর' },
  ],
  'alloc-oms-tcb': [
    { key: 'serial', label: 'ক্রমিক নং' },
    { key: 'union', label: 'ইউনিয়ন / পৌরসভার নাম' },
    { key: 'dealer', label: 'মনোনীত খাদ্যবান্ধব / ওএমএস ডিলারের নাম' },
    { key: 'cards', label: 'এক্টিভেটেড কার্ড সংখ্যা' },
    { key: 'rice5kg', label: '৫ কেজি হারে চালের পরিমাণ (মে. টন)' },
    { key: 'openingStock', label: 'প্রারম্ভিক মজুদ (মে. টন)' },
    { key: 'qty', label: 'চলতি মাসের বরাদ্দের পরিমাণ (মে. টন)' },
    { key: 'amount', label: 'চালের মোট মূল্য (টাকা)' },
    { key: 'tax', label: 'আয়কর (টাকা)' },
    { key: 'comment', label: 'মন্তব্য' },
  ],
  'alloc-oms-spc': [
    { key: 'union', label: 'ইউনিয়ন / পৌরসভা' },
    { key: 'serial', label: 'ক্রমিক' },
    { key: 'center', label: 'বিক্রয় কেন্দ্র' },
    { key: 'dealer', label: 'ডিলারের নাম' },
    { key: 'totalRice', label: 'চালের পরিমাণ (মে.টন)' },
    { key: 'openingStock', label: 'প্রারম্ভিক মজুদ (মে.টন)' },
    { key: 'qty', label: 'বরাদ্দের পরিমাণ (মে.টন)' },
    { key: 'amount', label: 'টাকা' },
    { key: 'tax', label: 'আয়কর' },
  ],
  'alloc-oms-gen': [
    { key: 'union', label: 'ইউনিয়ন / পৌরসভা' },
    { key: 'serial', label: 'ক্রমিক' },
    { key: 'center', label: 'বিক্রয় কেন্দ্র' },
    { key: 'dealer', label: 'ডিলারের নাম' },
    { key: 'totalRice', label: 'চালের পরিমাণ (মে.টন)' },
    { key: 'openingStock', label: 'প্রারম্ভিক মজুদ (মে.টন)' },
    { key: 'qty', label: 'বরাদ্দের পরিমাণ (মে.টন)' },
    { key: 'amount', label: 'টাকা' },
    { key: 'tax', label: 'আয়কর' },
  ],
  'do-reg-book': [
    { key: 'bookNo', label: 'বই নং' },
    { key: 'startPage', label: 'শুরু পাতা' },
    { key: 'endPage', label: 'শেষ পাতা' },
    { key: 'total', label: 'মোট ডিও' },
    { key: 'used', label: 'ব্যবহৃত ডিও' },
  ],
  'do-reg-issue': [
    { key: 'doNo', label: 'ডিও নং' },
    { key: 'issueDate', label: 'ইস্যু তারিখ' },
    { key: 'lsd', label: 'এলএসডি' },
    { key: 'category', label: 'খাত' },
    { key: 'union', label: 'ইউনিয়ন' },
    { key: 'recipient', label: 'প্রাপক / ডিলার' },
    { key: 'salesCenter', label: 'বিক্রয় কেন্দ্র' },
    { key: 'unoMemo', label: 'উপবরাদ্দ স্মারক' },
    { key: 'qty', label: 'পরিমাণ (মে.টন)' },
    { key: 'challan', label: 'চালান নং ও টাকা' },
    { key: 'signature', label: 'স্বাক্ষর' },
  ],
  'do-reg-unused': [
    { key: 'bookNo', label: 'বই নং' },
    { key: 'doNo', label: 'ডিও নং' },
    { key: 'startPage', label: 'শুরু পাতা' },
    { key: 'endPage', label: 'শেষ পাতা' },
  ],
  'dlr-rep-food': [
    { key: 'unionName', label: 'ইউনিয়ন' },
    { key: 'dealerName', label: 'ডিলারের নাম' },
    { key: 'fatherName', label: 'পিতার নাম' },
    { key: 'nid', label: 'এনআইডি' },
    { key: 'mobile', label: 'মোবাইল' },
    { key: 'salesCenter', label: 'বিক্রয় কেন্দ্র' },
    { key: 'cardCount', label: 'কার্ড সংখ্যা' },
    { key: 'totalQty', label: 'চাল (মে.টন)' },
    { key: 'poNo', label: 'পে-অর্ডার নং' },
    { key: 'bankName', label: 'ব্যাংকের নাম' },
    { key: 'supervisorName', label: 'তদারকি কর্মকর্তা' },
  ],
  'dlr-rep-oms': [
    { key: 'areaType', label: 'এলাকার ধরন' },
    { key: 'unionName', label: 'ইউনিয়ন' },
    { key: 'municipality', label: 'পৌরসভা' },
    { key: 'dealerName', label: 'ডিলারের নাম' },
    { key: 'fatherName', label: 'পিতার নাম' },
    { key: 'nid', label: 'এনআইডি' },
    { key: 'mobile', label: 'মোবাইল' },
    { key: 'salesCenter', label: 'বিক্রয় কেন্দ্র' },
    { key: 'poNo', label: 'পে-অর্ডার নং' },
    { key: 'bankName', label: 'ব্যাংকের নাম' },
    { key: 'amount', label: 'জামানত টাকা' },
    { key: 'supervisorName', label: 'তদারকি কর্মকর্তা' },
  ],
};

export const AllocationSettingsView: React.FC<AllocationSettingsViewProps> = ({
  db,
  sheetsConfig,
  activeTab,
  selectedTemplateId,
  focusedTemplateOnly = false,
  onBackFromFocusedTemplate,
  onChangeTab,
  onSelectTemplateId,
  googleUser,
  hasGoogleToken,
  isGoogleSigningIn,
  googleAuthError,
  isSyncingSheets,
  hasPendingSheetSync = false,
  sheetSyncState = 'unlinked',
  driveFiles = [],
  onGoogleSignIn,
  onGoogleSignOut,
  onCancelGoogleSignIn,
  onAutoDetectDrive,
  onCreateMainSheet,
  onImportFromSourceSheet,
  onSyncFromSheet,
  onPushToSheet,
  onUpdateSheetsConfig,
  onUpdateOfficer,
  onUpdateTemplate,
  onResetTemplate,
  onSaveFoodDealer,
  onDeleteFoodDealer,
  onSaveOMSDealer,
  onDeleteOMSDealer,
  onUpdateDealerTcbCards,
  onSaveChairman,
  onDeleteChairman,
  onSaveFireService,
  onDeleteFireService,
  onSaveMiller,
  onDeleteMiller,
  onSaveRate,
  onExportBackup,
  onImportBackup,
  snapshots = [],
  onRecoverAndCleanChallans,
  onRecoverChallansFromSnapshot,
  onRestoreFullSnapshot,
  onClearLocalData,
  collabUser = null,
  onAdminSessionChanged,
}) => {
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);
  const [recoveryPasteText, setRecoveryPasteText] = useState('');
  const [sheetInput, setSheetInput] = useState(sheetsConfig.spreadsheetId || '');
  const [sourceSheetInput, setSourceSheetInput] = useState(
    sheetsConfig.sourceSpreadsheetId || SOURCE_DATA_SPREADSHEET_ID
  );
  const [challanSheetInput, setChallanSheetInput] = useState(
    sheetsConfig.challanSpreadsheetId || ''
  );
  const [challanUrlInput, setChallanUrlInput] = useState(
    sheetsConfig.challanAppsScriptUrl || ''
  );
  const [mainGasUrlInput, setMainGasUrlInput] = useState(sheetsConfig.appsScriptUrl || '');
  const [showMainGasCode, setShowMainGasCode] = useState(false);
  const [copiedMainGasCode, setCopiedMainGasCode] = useState(false);
  const [gasCodeMode, setGasCodeMode] = useState<'append' | 'standalone'>('append');
  const activeMainGasCode = useMemo(
    () => buildMainAppsScriptCode(sheetInput, gasCodeMode === 'standalone'),
    [sheetInput, gasCodeMode]
  );
  const backupFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setSheetInput(sheetsConfig.spreadsheetId || '');
    setSourceSheetInput(sheetsConfig.sourceSpreadsheetId || SOURCE_DATA_SPREADSHEET_ID);
    setChallanSheetInput(sheetsConfig.challanSpreadsheetId || '');
    setChallanUrlInput(sheetsConfig.challanAppsScriptUrl || '');
    setMainGasUrlInput(sheetsConfig.appsScriptUrl || '');
  }, [
    sheetsConfig.spreadsheetId,
    sheetsConfig.sourceSpreadsheetId,
    sheetsConfig.challanSpreadsheetId,
    sheetsConfig.challanAppsScriptUrl,
    sheetsConfig.appsScriptUrl,
  ]);

  // Dual Logo & Fiscal Year Settings State
  const leftLogoInputRef = useRef<HTMLInputElement>(null);
  const rightLogoInputRef = useRef<HTMLInputElement>(null);
  const [logoTransparentBg, setLogoTransparentBg] = useState(true);
  const [newCustomFy, setNewCustomFy] = useState('');
  const [newLsdInput, setNewLsdInput] = useState('');

  // Signature Editor State
  const sigFileInputRef = useRef<HTMLInputElement>(null);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const [showSigDrawPad, setShowSigDrawPad] = useState(false);
  const [sigTransparentBg, setSigTransparentBg] = useState(true);
  const [sigIsDrawing, setSigIsDrawing] = useState(false);

  // Master sub-tab & quick add forms
  const [masterTab, setMasterTab] = useState<
    'food' | 'oms' | 'tcb' | 'chairmen' | 'fire' | 'millers' | 'rates'
  >('food');
  const [tcbDrafts, setTcbDrafts] = useState<Record<string, string>>({});
  const [editingFoodId, setEditingFoodId] = useState<string | null>(null);
  const [editingOmsId, setEditingOmsId] = useState<string | null>(null);
  const [editingChairmanId, setEditingChairmanId] = useState<string | null>(null);
  const [editingFireId, setEditingFireId] = useState<string | null>(null);
  const [editingMillerId, setEditingMillerId] = useState<string | null>(null);
  const [templateTargetField, setTemplateTargetField] = useState<
    'subject' | 'introText' | 'conditionsText' | 'copyMemoText' | 'copyList' | 'signLines' | 'copySignLines'
  >('introText');
  const [newFood, setNewFood] = useState({
    dealerName: '',
    fatherName: '',
    nid: '',
    mobile: '',
    unionName: db.officer.unions[0] || '',
    salesCenter: '',
    cardCount: '300',
    bankName: 'সোনালী ব্যাংক পিএলসি',
    poNo: '',
    supervisorName: '',
  });
  const [newOms, setNewOms] = useState({
    dealerName: '',
    mobile: '',
    areaType: 'পৌরসভা' as 'ইউনিয়ন' | 'পৌরসভা',
    unionName: '',
    municipality: 'উজিরপুর পৌরসভা',
    salesCenter: '',
    cardCount: '0',
    bankName: 'সোনালী ব্যাংক পিএলসি',
  });
  const [newChairman, setNewChairman] = useState({
    unionName: db.officer.unions[0] || '',
    chairmanName: '',
    mobile: '',
    supervisorName: '',
    supervisorMobile: '',
  });
  const [newFire, setNewFire] = useState({
    officeName: '',
    divisionName: 'বরিশাল',
    riceRate: '2000',
    wheatRate: '1800',
  });
  const [newMiller, setNewMiller] = useState<{
    millerName: string;
    millName: string;
    ownerName: string;
    representativeName: string;
    recipientRole: MillerRecipientRole;
    mobile: string;
    unionName: string;
    address: string;
    licenseNo: string;
  }>({
    millerName: '',
    millName: '',
    ownerName: '',
    representativeName: '',
    recipientRole: 'mill',
    mobile: '',
    unionName: db.officer.unions[0] || '',
    address: '',
    licenseNo: '',
  });
  const [rateEdits, setRateEdits] = useState<Record<string, { unitPrice: string; taxRate: string }>>({});

  // Android APK Builder state
  const [apkAppName, setApkAppName] = useState(DEFAULT_ANDROID_CONFIG.appName);
  const [apkPackage, setApkPackage] = useState(DEFAULT_ANDROID_CONFIG.packageName);
  const [apkDownloading, setApkDownloading] = useState(false);
  const [sourceZipDownloading, setSourceZipDownloading] = useState(false);
  const [showSourceModal, setShowSourceModal] = useState(false);
  const [sourceModalScope, setSourceModalScope] = useState<'web' | 'android' | 'entry-android'>('web');
  const [showEntryApkExportModal, setShowEntryApkExportModal] = useState(false);
  const [zipDownloadStatus, setZipDownloadStatus] = useState<{
    ok: boolean;
    text: string;
    directUrl?: string;
    fileName?: string;
  } | null>(null);
  const [apkServerUrlInput, setApkServerUrlInput] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const raw = window.localStorage.getItem('khaddo_ai_server_url') || '';
      if (!raw.trim()) return '';
      const norm = normalizeAiServerOverrideUrl(raw);
      if (norm.normalizedFromAiStudio) {
        window.localStorage.removeItem('khaddo_ai_server_url');
        return '';
      }
      return norm.valid ? norm.url : '';
    } catch {
      return '';
    }
  });
  const [apkServerTestBusy, setApkServerTestBusy] = useState(false);
  const [apkServerTestMsg, setApkServerTestMsg] = useState<{ ok: boolean; text: string } | null>(
    null
  );

  // 1-Click GitHub Auto Push state (token kept strictly in memory only)
  const [ghRepoInput, setGhRepoInput] = useState('khaddo-boraddo');
  const [ghBranchInput, setGhBranchInput] = useState('main');
  const [ghTokenInput, setGhTokenInput] = useState('');
  const [ghShowToken, setGhShowToken] = useState(false);
  const [ghScope, setGhScope] = useState<'full' | 'web'>('full');
  const [ghAutoCreate, setGhAutoCreate] = useState(true);
  const [ghPrivateRepo, setGhPrivateRepo] = useState(false);
  const [ghCommitMessage, setGhCommitMessage] = useState(
    'Update Khaddo Boraddo web & Android source code'
  );
  const [ghPushing, setGhPushing] = useState(false);
  const [ghProgressText, setGhProgressText] = useState<string | null>(null);
  const [ghPushResult, setGhPushResult] = useState<GitHubPushResult | null>(null);
  const [ghPushError, setGhPushError] = useState<string | null>(null);

  const activeTemplate =
    db.templates[selectedTemplateId] ||
    createDefaultTemplate(
      REPORT_TEMPLATE_CATALOG.find((x) => x.id === selectedTemplateId) ||
        REPORT_TEMPLATE_CATALOG[0],
      db.officer
    );

  const availableColumnsForTemplate = useMemo(() => {
    const item = REPORT_TEMPLATE_CATALOG.find((x) => x.id === selectedTemplateId);
    if (!item) return [];
    if (item.kind === 'register') {
      const built = buildRegisterData(selectedTemplateId as RegisterId, db, '', '');
      return built.leaves.map((l) => ({ key: l.key, label: l.label }));
    }
    return REPORT_DEFAULT_COLUMNS[selectedTemplateId] || [];
  }, [selectedTemplateId, db]);

  const showRes = (res: ActionResult) => {
    const text = res.ok
      ? res.warning
        ? `${res.message || 'সম্পন্ন হয়েছে।'} (${res.warning})`
        : res.message || 'সম্পন্ন হয়েছে।'
      : res.error || 'ব্যর্থ হয়েছে।';
    setFeedback({
      ok: res.ok,
      text,
    });
  };

  // Signature white background cleaner & cropper
  const trimAndExportSignature = (
    sourceCanvas: HTMLCanvasElement,
    removeWhiteBg: boolean
  ): string | null => {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    if (!w || !h) return null;
    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const ctx = work.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(sourceCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        let a = data[idx + 3];
        if (removeWhiteBg && a > 0) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum > 225 && sat < 36) a = 0;
          else if (lum > 180 && sat < 45) a = Math.round(a * Math.max(0, Math.min(1, (225 - lum) / 45)));
          if (a > 12) {
            data[idx] = Math.max(0, Math.round(r * 0.72));
            data[idx + 1] = Math.max(0, Math.round(g * 0.72));
            data[idx + 2] = Math.max(0, Math.round(b * 0.75));
          }
          data[idx + 3] = a;
        }
        if (a > 16) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    if (maxX < minX || maxY < minY) return null;

    const pad = 10;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);
    const maxW = 640;
    const scale = sw > maxW ? maxW / sw : 1;

    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(sw * scale));
    out.height = Math.max(1, Math.round(sh * scale));
    const oCtx = out.getContext('2d');
    if (!oCtx) return null;
    oCtx.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  };

  const handleSigUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > 960 ? 960 / img.width : 1;
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const png = trimAndExportSignature(c, sigTransparentBg);
        if (!png) {
          setFeedback({ ok: false, text: 'ছবিতে স্পষ্ট স্বাক্ষর পাওয়া যায়নি।' });
          return;
        }
        onUpdateOfficer({ signatureImageUrl: png });
        setFeedback({ ok: true, text: 'নতুন স্বাক্ষর সেট করা হয়েছে। সকল রিপোর্ট ও রেজিস্টারে স্বয়ংক্রিয়ভাবে বসবে।' });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  // Official Logo cleaner & exporter (preserves original logo colors)
  const trimAndExportLogo = (
    sourceCanvas: HTMLCanvasElement,
    removeWhiteBg: boolean
  ): string | null => {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    if (!w || !h) return null;
    const work = document.createElement('canvas');
    work.width = w;
    work.height = h;
    const ctx = work.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(sourceCanvas, 0, 0);
    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        let a = data[idx + 3];
        if (removeWhiteBg && a > 0) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const sat = Math.max(r, g, b) - Math.min(r, g, b);
          if (lum > 236 && sat < 28) a = 0;
          else if (lum > 205 && sat < 35) a = Math.round(a * Math.max(0, Math.min(1, (236 - lum) / 31)));
          data[idx + 3] = a;
        }
        if (a > 12) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
    if (maxX < minX || maxY < minY) return null;

    const pad = 6;
    const sx = Math.max(0, minX - pad);
    const sy = Math.max(0, minY - pad);
    const sw = Math.min(w - sx, maxX - minX + 1 + pad * 2);
    const sh = Math.min(h - sy, maxY - minY + 1 + pad * 2);
    const maxDim = 420;
    const scale = Math.max(sw, sh) > maxDim ? maxDim / Math.max(sw, sh) : 1;

    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(sw * scale));
    out.height = Math.max(1, Math.round(sh * scale));
    const oCtx = out.getContext('2d');
    if (!oCtx) return null;
    oCtx.drawImage(work, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out.toDataURL('image/png');
  };

  const handleLogoUpload = (
    side: 'left' | 'right',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 768;
        const scale = Math.max(img.width, img.height) > maxSide ? maxSide / Math.max(img.width, img.height) : 1;
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const png = trimAndExportLogo(c, logoTransparentBg);
        if (!png) {
          setFeedback({ ok: false, text: 'লোগো ছবিতে স্পষ্ট কোনো চিত্র পাওয়া যায়নি।' });
          return;
        }
        if (side === 'left') {
          onUpdateOfficer({ leftLogoUrl: png });
        } else {
          onUpdateOfficer({ rightLogoUrl: png });
        }
        setFeedback({
          ok: true,
          text: `${side === 'left' ? 'বাম' : 'ডান'} লোগো সংরক্ষিত হয়েছে — সকল শাখার রেজিস্টার ও রিপোর্টে দেখা যাবে।`,
        });
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = sigCanvasRef.current!;
    const rect = c.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * c.width) / rect.width,
      y: ((e.clientY - rect.top) * c.height) / rect.height,
    };
  };

  const handleBackupImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const text = await file.text();
    showRes(onImportBackup(text));
  };

  const apiBaseOrigin = getApiBaseOrigin();

  const handleDownloadAndroidZip = async () => {
    setApkDownloading(true);
    setFeedback(null);
    setZipDownloadStatus(null);
    try {
      const payload = {
        ...DEFAULT_ANDROID_CONFIG,
        appName: apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName,
        packageName: apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName,
        targetUrl: DEFAULT_ANDROID_CONFIG.targetUrl,
        bundleOfflineAssets: true,
        webSeed: { db, sheetsConfig },
      };
      const res = await fetch(`${apiBaseOrigin}/api/build-android-project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        let errMsg = 'Android APK প্রজেক্ট তৈরি করা যায়নি।';
        try {
          const data = (await res.json()) as { error?: string };
          if (data?.error) errMsg = data.error;
        } catch {
          // Ignore non-JSON error body
        }
        throw new Error(errMsg);
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        throw new Error('স্ট্যাটিক হোস্টিংয়ে APK বিল্ড API চালু নেই — নিচের «সোর্স কোড (.zip)» বা «সব সোর্স কোড কপি করুন» ব্যবহার করুন।');
      }
      const blob = await res.blob();
      if (blob.size === 0) throw new Error('ফাইলটি খালি পাওয়া গেছে।');
      const fileName = 'khaddo-boraddo-android-apk.zip';
      triggerBlobDownload(blob, fileName);
      const fallbackUrl = URL.createObjectURL(blob);
      window.setTimeout(() => URL.revokeObjectURL(fallbackUrl), 120000);
      const okMsg = 'সম্পূর্ণ Android APK ও GitHub Actions প্রজেক্ট ZIP ডাউনলোড শুরু হয়েছে!';
      setZipDownloadStatus({ ok: true, text: okMsg, directUrl: fallbackUrl, fileName });
      setFeedback({ ok: true, text: okMsg });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'ডাউনলোড ব্যর্থ।';
      setZipDownloadStatus({ ok: false, text: errMsg });
      setFeedback({ ok: false, text: errMsg });
    } finally {
      setApkDownloading(false);
    }
  };

  const handleDownloadSourceZip = async (scope: 'full' | 'web' = 'full') => {
    setSourceZipDownloading(true);
    setFeedback(null);
    setZipDownloadStatus(null);
    const qs = new URLSearchParams({
      scope,
      appName: apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName,
      packageName: apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName,
    }).toString();
    const directServerUrl = `${apiBaseOrigin}/api/download-source-zip?${qs}`;
    const fileName =
      scope === 'web' ? 'khaddo-boraddo-web-source.zip' : 'khaddo-boraddo-source-code.zip';
    try {
      let blob: Blob | null = null;
      let usedClientFallback = false;
      try {
        const res = await fetch(directServerUrl, { cache: 'no-store' });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
          const candidate = await res.blob();
          if (candidate.size > 0) blob = candidate;
        }
      } catch {
        // Fall through to client-side snapshot ZIP builder
      }

      if (!blob) {
        usedClientFallback = true;
        blob = await buildSourceZipClientFallback(
          scope,
          apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName,
          apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName
        );
      }

      if (!blob || blob.size === 0) throw new Error('ফাইলটি খালি পাওয়া গেছে।');
      triggerBlobDownload(blob, fileName);
      const blobUrl = URL.createObjectURL(blob);
      window.setTimeout(() => URL.revokeObjectURL(blobUrl), 120000);

      const okMsg =
        scope === 'web'
          ? 'ওয়েব অ্যাপের সম্পূর্ণ সোর্স কোড ZIP ডাউনলোড শুরু হয়েছে!'
          : 'সম্পূর্ণ ওয়েব + অ্যান্ড্রয়েড সোর্স কোড ZIP ডাউনলোড শুরু হয়েছে!';
      setZipDownloadStatus({
        ok: true,
        text: okMsg,
        directUrl: usedClientFallback ? blobUrl : directServerUrl,
        fileName,
      });
      setFeedback({ ok: true, text: okMsg });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'সোর্স কোড ZIP ডাউনলোড ব্যর্থ।';
      setZipDownloadStatus({ ok: false, text: errMsg, directUrl: directServerUrl, fileName });
      setFeedback({ ok: false, text: errMsg });
    } finally {
      setSourceZipDownloading(false);
    }
  };

  const handlePushToGitHub = async () => {
    const repo = ghRepoInput.trim();
    const token = ghTokenInput.trim();
    if (!repo) {
      setGhPushError('GitHub রিপোজিটরির নাম বা লিংক দিন (যেমন: khaddo-boraddo অথবা username/khaddo-boraddo)।');
      return;
    }
    if (!token) {
      setGhPushError('GitHub Personal Access Token (PAT) দিন।');
      return;
    }

    setGhPushing(true);
    setGhPushError(null);
    setGhPushResult(null);
    setGhProgressText('সোর্স কোড প্রস্তুত করে GitHub-এ পাঠানো হচ্ছে...');
    setFeedback(null);

    try {
      let result: GitHubPushResult | null = null;
      let shouldFallbackToClient = false;

      try {
        const res = await fetch(`${apiBaseOrigin}/api/push-to-github`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token,
            repository: repo,
            branch: ghBranchInput.trim() || 'main',
            scope: ghScope,
            commitMessage:
              ghCommitMessage.trim() || 'Update Khaddo Boraddo web & Android source code',
            autoCreateRepo: ghAutoCreate,
            isPrivateRepo: ghPrivateRepo,
            appName: apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName,
            packageName: apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName,
            targetUrl: DEFAULT_ANDROID_CONFIG.targetUrl,
            bundleOfflineAssets: true,
          }),
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || ct.includes('text/html')) {
          shouldFallbackToClient = true;
        } else {
          const data = (await res.json()) as Partial<GitHubPushResult> & { error?: string };
          if (!res.ok || !data.ok) {
            throw new Error(data.error || 'GitHub-এ কোড পুশ করা যায়নি।');
          }
          result = data as GitHubPushResult;
        }
      } catch (err) {
        if (err instanceof TypeError) {
          shouldFallbackToClient = true;
        } else if (!shouldFallbackToClient) {
          throw err;
        }
      }

      if (shouldFallbackToClient || !result) {
        result = await pushSourceToGitHubClientFallback({
          token,
          repository: repo,
          branch: ghBranchInput.trim() || 'main',
          scope: ghScope,
          commitMessage:
            ghCommitMessage.trim() || 'Update Khaddo Boraddo web & Android source code',
          autoCreateRepo: ghAutoCreate,
          isPrivateRepo: ghPrivateRepo,
          appName: apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName,
          packageName: apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName,
          onProgress: (phase, done, total) => {
            setGhProgressText(total > 1 && done > 0 ? `${phase} (${done}/${total})` : phase);
          },
        });
      }

      setGhPushResult(result);
      const okMsg = `সফল! ${toBnDigits(result.filesUploaded)}টি ফাইল GitHub-এ (${result.owner}/${result.repo}) পুশ হয়েছে।`;
      setFeedback({ ok: true, text: okMsg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'GitHub-এ কোড পুশ করা যায়নি।';
      setGhPushError(msg);
      setFeedback({ ok: false, text: msg });
    } finally {
      setGhPushing(false);
      setGhProgressText(null);
    }
  };

  return (
    <div className="space-y-4 font-nikosh">
      {/* Settings Navigation Tabs (hidden when editing a single open Report/Register) */}
      {!focusedTemplateOnly && (
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'sheets', label: 'Google Sheet ও ব্যাকআপ', icon: FileSpreadsheet },
              { key: 'templates', label: `রিপোর্ট ও রেজিস্টার টেমপ্লেট (${formatBnInt(REPORT_TEMPLATE_CATALOG.length)}টি)`, icon: Sliders },
              { key: 'officer', label: 'কর্মকর্তা ও স্বাক্ষর', icon: PenTool },
              { key: 'master', label: 'মাস্টার তালিকা ও দর', icon: Users },
              { key: 'admin', label: 'অ্যাডমিন অপশন / ইউজার', icon: ShieldCheck },
              { key: 'android', label: 'সোর্স কোড ও APK', icon: FolderGit2 },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => onChangeTab(t.key)}
                className={`min-h-[44px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold border cursor-pointer ${
                  active
                    ? 'bg-[#E2136E] text-white border-[#E2136E]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50/50'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-bold flex items-center gap-2 ${
            feedback.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* TAB 1: GOOGLE SHEET SYNC & BACKUP */}
      {activeTab === 'sheets' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Google Sheet ID কপি-পেস্ট ও সরাসরি সিঙ্ক
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  আপনার Google Sheet খুলে লিংক বা Sheet ID এখানে পেস্ট করুন। পাবলিক («Anyone with the link») শিটে কোনো লগইন ছাড়াই সিঙ্ক হবে; আর প্রাইভেট শিটে পড়া ও লেখার (Writeback) জন্য Google Sign-In ব্যবহার করুন।
                </p>
              </div>
              {(!isAndroidWebViewOrigin() || hasOpenExternalBrowserBridge() || hasGoogleToken) && (
                <GoogleSignInButton
                  user={googleUser}
                  hasToken={hasGoogleToken}
                  isSigningIn={isGoogleSigningIn}
                  onSignIn={async () => {
                    const r = await onGoogleSignIn();
                    showRes(r);
                    return r;
                  }}
                  onSignOut={() => void onGoogleSignOut()}
                  onCancelSignIn={onCancelGoogleSignIn}
                  label="গুগল দিয়ে লগইন করুন"
                />
              )}
            </div>

            {googleAuthError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                <div className="font-bold">{googleAuthError}</div>
                <div className="text-[11px] mt-0.5">
                  Google Cloud ({GOOGLE_AUTH_PROJECT_ID || 'Project'}) → OAuth Consent Screen → Test users-এ ব্যবহারকারীর জিমেইল যুক্ত করুন।
                </div>
                {isInEmbeddedIframe() && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 mt-1 font-bold underline"
                  >
                    <ExternalLink className="h-3 w-3" /> নতুন ট্যাবে খুলে লগইন করুন
                  </a>
                )}
              </div>
            )}

            {onImportFromSourceSheet && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="text-xs sm:text-sm font-bold text-emerald-950">
                      উৎস শিট থেকে সকল ডেটা এনে পূরণ (Source Data Sheet)
                    </div>
                    <p className="text-[11px] text-emerald-900/85 mt-0.5 leading-relaxed">
                      এই শিটের সকল বরাদ্দ, উপবরাদ্দ, ডিও, চালান, এলএসডি ও অর্থ তথ্য সরাসরি অ্যাপে পূরণ হবে এবং এখানকার সব নতুন/সংগৃহীত ডেটা আপনার মূল অ্যাপ ও মূল Google Sheet-এ সেভ হবে।
                    </p>
                  </div>
                  {sheetsConfig.sourceSpreadsheetName && (
                    <span className="rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-[11px] font-bold text-emerald-900">
                      {sheetsConfig.sourceSpreadsheetName}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={sourceSheetInput}
                    onChange={(e) => setSourceSheetInput(e.target.value)}
                    placeholder={SOURCE_DATA_SPREADSHEET_ID}
                    className="flex-1 min-w-[220px] rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={async () => {
                      const parsedSrc =
                        extractSpreadsheetId(sourceSheetInput) || SOURCE_DATA_SPREADSHEET_ID;
                      onUpdateSheetsConfig({ sourceSpreadsheetId: parsedSrc });
                      const r = await onImportFromSourceSheet(parsedSrc);
                      showRes(r);
                    }}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                    <span>উৎস শিট থেকে সকল ডেটা পূরণ করুন</span>
                  </button>
                </div>
              </div>
            )}

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const parsed = extractSpreadsheetId(sheetInput);
                const parsedChallan = extractSpreadsheetId(challanSheetInput);
                const parsedChallanUrl = challanUrlInput.trim();
                const parsedMainGasUrl = mainGasUrlInput.trim();
                onUpdateSheetsConfig({
                  spreadsheetId: parsed,
                  challanSpreadsheetId: parsedChallan,
                  challanAppsScriptUrl: parsedChallanUrl,
                  appsScriptUrl: parsedMainGasUrl,
                  enabled: Boolean(
                    parsed || parsedChallan || parsedChallanUrl || parsedMainGasUrl
                  ),
                });
                const r = await onSyncFromSheet(
                  parsed,
                  parsedChallan,
                  parsedChallanUrl,
                  parsedMainGasUrl
                );
                showRes(r);
              }}
              className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4"
            >
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  ১. মূল বরাদ্দ Google Sheet লিংক অথবা Sheet ID:
                </label>
                <input
                  type="text"
                  value={sheetInput}
                  onChange={(e) => setSheetInput(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/1ABC.../edit অথবা সরাসরি 1ABC... আইডি দিন"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                {sheetsConfig.spreadsheetName && (
                  <div className="text-[11px] font-semibold text-[#E2136E] mt-1">
                    সংযুক্ত মূল শিট: {sheetsConfig.spreadsheetName}
                  </div>
                )}
              </div>

              {driveFiles.length > 0 && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Google Drive-এ প্রাপ্ত শিট থেকে বাছাই করুন:
                  </label>
                  <select
                    value={extractSpreadsheetId(sheetInput)}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (!val) return;
                      setSheetInput(val);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <option value="">-- Drive শিট নির্বাচন করুন --</option>
                    {driveFiles.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  ২. চালান গুগল শিট লিংক অথবা Sheet ID (অন্য শিট থেকে চালানের তথ্য আনতে):
                </label>
                <input
                  type="text"
                  value={challanSheetInput}
                  onChange={(e) => setChallanSheetInput(e.target.value)}
                  placeholder="চালান শিটের লিংক বা ID দিন (ঐচ্ছিক)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
                <div className="text-[11px] text-slate-500 mt-1">
                  বর্তমান চালান সংখ্যা: {formatBnInt(db.challans.length)}টি
                  {sheetsConfig.challanSpreadsheetName ? ` · উৎস: ${sheetsConfig.challanSpreadsheetName}` : ''}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  ৩. চালান Apps Script Web App URL (ঐচ্ছিক — চালান শিট ID না থাকলে):
                </label>
                <input
                  type="url"
                  value={challanUrlInput}
                  onChange={(e) => setChallanUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="rounded-lg border border-rose-200 bg-rose-50/50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-xs font-bold text-slate-900">
                    ৪. মূল শিট Save/Push Apps Script Web App URL (গুগল লগইন ছাড়াই স্বয়ংক্রিয়ভাবে শিটে সেভ করতে):
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!mainGasUrlInput.trim() && (
                      <button
                        type="button"
                        onClick={() => setMainGasUrlInput(DEFAULT_ALLOCATION_APPS_SCRIPT_URL)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
                      >
                        <span>মূল অ্যাপের লিংক বসান</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowMainGasCode((v) => !v)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-white hover:bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                    >
                      <FileCode2 className="h-3.5 w-3.5" />
                      <span>{showMainGasCode ? 'কোড লুকান' : 'Apps Script কোড দেখুন ও কপি করুন'}</span>
                    </button>
                  </div>
                </div>
                <input
                  type="url"
                  value={mainGasUrlInput}
                  onChange={(e) => setMainGasUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGasCodeMode('append')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold border cursor-pointer transition-colors ${
                      gasCodeMode === 'append'
                        ? 'bg-[#E2136E] text-white border-[#E2136E]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    বিদ্যমান Code.gs-এর শেষে (আগের প্রজেক্ট)
                  </button>
                  <button
                    type="button"
                    onClick={() => setGasCodeMode('standalone')}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold border cursor-pointer transition-colors ${
                      gasCodeMode === 'standalone'
                        ? 'bg-[#E2136E] text-white border-[#E2136E]'
                        : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                    }`}
                  >
                    নতুন আলাদা প্রজেক্ট
                  </button>
                </div>

                {gasCodeMode === 'append' ? (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950 space-y-1 leading-relaxed">
                    <div className="font-bold">
                      আগের প্রজেক্টেই আপডেট করার নিয়ম (কোনো নতুন প্রজেক্ট লাগবে না, আগের doGet অক্ষত থাকবে):
                    </div>
                    <ol className="list-decimal list-inside space-y-0.5">
                      <li>
                        এখন থেকে সব ডেটা আপনার ওয়েব অ্যাপের মূল ট্যাবে (<span className="font-mono">Ministry_Allocation, DC_Allocation, UNO_Suballocation, Dealer_Suballocation, GR_Project, Kabikha_Project, DO_Book, DO_Issue, Challan</span> — শেষে বাড়তি <span className="font-mono">s</span> ছাড়া) যাবে এবং আগে তৈরি হওয়া ডুপ্লিকেট <span className="font-mono">...s</span> ট্যাবগুলো সেভের সময় স্বয়ংক্রিয়ভাবে পরিষ্কার হবে।
                      </li>
                      <li>
                        আপনার Google Sheet থেকে <span className="font-semibold">Extensions → Apps Script</span> খুলুন। আপনার মূল ওয়েব অ্যাপের উপরের <span className="font-mono">doGet</span> ও নিজস্ব ফাংশনগুলো একদমই মুছবেন না।
                      </li>
                      <li>
                        আগে যদি এই অ্যাপ থেকে পুরনো <span className="font-mono">syncAllTabsFromApp_</span> বা <span className="font-mono">doPost(e)</span> কোড নিচে বসিয়ে থাকেন, তবে শুধু সেই পুরনো সিঙ্ক ও <span className="font-mono">doPost</span> অংশটুকু মুছে নিচের নতুন কোডটি শেষে পেস্ট করে <span className="font-semibold">Save</span> করুন।
                      </li>
                      <li>
                        উপরে ডানে <span className="font-semibold">Deploy → Manage deployments → Edit (পেন্সিল আইকন) → Version: New version → Deploy</span> চাপুন — এরপর অ্যাপে ফিরে <span className="font-semibold">প্রথমে «লিংক সেভ ও শিট থেকে ডেটা আনুন»</span> চাপুন (প্রাইভেট শিটেও এখন Apps Script দিয়ে ডেটা আসবে; খালি অ্যাপ থেকে Push সুরক্ষার জন্য ব্লক করা আছে)।
                      </li>
                    </ol>
                  </div>
                ) : (
                  <div className="rounded-lg border border-slate-200 bg-white/90 px-3 py-2 text-[11px] text-slate-800 space-y-1 leading-relaxed">
                    <div className="font-bold">
                      আলাদা Apps Script প্রজেক্টে চালানোর নিয়ম (আগের Web App-এর Code.gs একদম ছুঁতে হবে না):
                    </div>
                    <ol className="list-decimal list-inside space-y-0.5">
                      <li>
                        উপরে <span className="font-semibold">১ নং বক্সে</span> আপনার Google Sheet লিংক/ID দিন (কোডের{' '}
                        <span className="font-mono">ALLOC_DEFAULT_SPREADSHEET_ID_</span>-তে অটো বসবে
                        {extractSpreadsheetId(sheetInput)
                          ? ` — বর্তমান ID: ${extractSpreadsheetId(sheetInput)}`
                          : ' — এখনো বক্স ১ খালি'}
                        )।
                      </li>
                      <li>
                        <a
                          href="https://script.google.com/home/start"
                          target="_blank"
                          rel="noreferrer"
                          className="font-bold underline text-[#E2136E]"
                        >
                          script.google.com
                        </a>{' '}
                        ওপেন করে <span className="font-semibold">New Project</span> তৈরি করুন → নিচের কোডটি কপি করে পুরোটা পেস্ট করে Save করুন।
                      </li>
                      <li>
                        <span className="font-semibold">Deploy → New deployment → Web app</span> বেছে{' '}
                        <span className="font-semibold">Execute as: Me</span> এবং{' '}
                        <span className="font-semibold">Who has access: Anyone</span> দিয়ে Deploy করুন (প্রথমবার Google Sheet অনুমতি চাইলে{' '}
                        <span className="font-semibold">Advanced → Go to ... → Allow</span> দিন)।
                      </li>
                      <li>
                        পাওয়া <span className="font-mono">/exec</span> লিংকটি উপরের ৪ নং বক্সে পেস্ট করে নিচে{' '}
                        <span className="font-semibold">অ্যাপের সকল ডেটা Google Sheet-এ সেভ (Push)</span> চাপুন।
                      </li>
                    </ol>
                  </div>
                )}

                {showMainGasCode && (
                  <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-800">
                        {gasCodeMode === 'standalone'
                          ? 'Standalone Apps Script কোড (আলাদা প্রজেক্টের জন্য — doGet + doPost সহ):'
                          : 'Apps Script Writeback কোড (বিদ্যমান Code.gs-এর শেষে — doGet ছাড়া):'}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(activeMainGasCode);
                            setCopiedMainGasCode(true);
                            setTimeout(() => setCopiedMainGasCode(false), 2500);
                          } catch {
                            showRes({ ok: false, error: 'ক্লিপবোর্ডে কপি করা যায়নি; ম্যানুয়ালি সিলেক্ট করে কপি করুন।' });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#E2136E] hover:bg-[#B80D58] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{copiedMainGasCode ? 'কপি হয়েছে!' : 'কোড কপি করুন'}</span>
                      </button>
                    </div>
                    <pre className="max-h-48 overflow-auto rounded-lg bg-slate-900 p-2.5 text-[10px] text-slate-100 font-mono whitespace-pre-wrap break-all">
                      {activeMainGasCode}
                    </pre>
                  </div>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={sheetsConfig.autoSync !== false}
                  onChange={(e) => onUpdateSheetsConfig({ autoSync: e.target.checked })}
                  className="h-4 w-4 rounded border-slate-300 accent-[#E2136E]"
                />
                <span>অ্যাপে নতুন এন্ট্রি সেভ করলে স্বয়ংক্রিয়ভাবে Google Sheet-এ সেভ হবে</span>
              </label>

              {(hasPendingSheetSync ||
                sheetSyncState === 'needs_auth' ||
                sheetSyncState === 'needs_write_confirm') && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold">
                    {sheetSyncState === 'needs_auth'
                      ? 'অ্যাপে নতুন এন্ট্রি আছে — Google Sheet-এ পাঠাতে Google Sign-In করুন অথবা Apps Script URL দিন।'
                      : sheetSyncState === 'needs_write_confirm'
                        ? 'স্বয়ংক্রিয়ভাবে শিটে সেভ চালু করতে প্রথমবার ডান পাশের বাটনে ক্লিক করে অনুমতি নিশ্চিত করুন।'
                        : 'অপেক্ষমাণ এন্ট্রি Google Sheet-এ সেভ হচ্ছে বা পাঠানোর জন্য প্রস্তুত।'}
                  </span>
                  {sheetSyncState === 'needs_auth' ? (
                    <button
                      type="button"
                      disabled={isGoogleSigningIn || isSyncingSheets}
                      onClick={async () => {
                        const r = await onGoogleSignIn();
                        showRes(r);
                      }}
                      className="rounded-lg bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      সাইন-ইন ও শিটে পাঠান
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSyncingSheets}
                      onClick={async () => {
                        const parsedMainId = extractSpreadsheetId(sheetInput);
                        const trimmedGasUrl = mainGasUrlInput.trim();
                        const r = await onPushToSheet(trimmedGasUrl, parsedMainId);
                        showRes(r);
                      }}
                      className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      এখনই শিটে সেভ নিশ্চিত করুন
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="submit"
                  disabled={isSyncingSheets}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                  <span>{isSyncingSheets ? 'সিঙ্ক হচ্ছে...' : 'লিংক সেভ ও শিট থেকে ডেটা আনুন'}</span>
                </button>

                {hasGoogleToken && onAutoDetectDrive && (
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={async () => {
                      const r = await onAutoDetectDrive();
                      showRes(r);
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-[#E2136E] cursor-pointer"
                  >
                    <Search className="h-3.5 w-3.5" />
                    <span>Google Drive থেকে শিট খুঁজুন</span>
                  </button>
                )}

                {hasGoogleToken && onCreateMainSheet && (
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={async () => {
                      const r = await onCreateMainSheet();
                      showRes(r);
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-emerald-900 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>নতুন মূল Google Sheet তৈরি করুন</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    isSyncingSheets ||
                    (!hasGoogleToken && !mainGasUrlInput.trim() && !sheetsConfig.appsScriptUrl) ||
                    (!sheetInput.trim() && !mainGasUrlInput.trim() && !sheetsConfig.appsScriptUrl)
                  }
                  onClick={async () => {
                    const parsedMainId = extractSpreadsheetId(sheetInput);
                    const trimmedGasUrl = mainGasUrlInput.trim();
                    onUpdateSheetsConfig({
                      spreadsheetId: parsedMainId || sheetsConfig.spreadsheetId,
                      appsScriptUrl: trimmedGasUrl,
                      enabled: Boolean(parsedMainId || trimmedGasUrl || sheetsConfig.enabled),
                    });
                    const r = await onPushToSheet(trimmedGasUrl, parsedMainId);
                    showRes(r);
                  }}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 px-4 py-2 text-xs font-bold text-slate-900 cursor-pointer"
                >
                  <CloudUpload className="h-3.5 w-3.5 text-[#E2136E]" />
                  <span>অ্যাপের সকল ডেটা Google Sheet-এ সেভ (Push)</span>
                </button>
              </div>

              {sheetsConfig.lastSyncMessage && (
                <div
                  className={`text-xs font-semibold rounded-lg border px-3 py-2 ${
                    sheetsConfig.lastSyncStatus === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  অবস্থা: {sheetsConfig.lastSyncMessage}
                </div>
              )}
            </form>

            {/* Synced Records Live Summary */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {[
                { label: 'মন্ত্রণালয় বরাদ্দ', val: db.ministryAllocations.length },
                { label: 'ডিসি বরাদ্দ', val: db.dcAllocations.length },
                { label: 'প্রকল্প (জিআর/কাবিখা)', val: db.projects.length },
                { label: 'ডিলার ও ইউএনও উপবরাদ্দ', val: db.dealerSuballocations.length + db.unoSuballocations.length },
                { label: 'ডিও ইস্যু', val: db.doIssues.length },
                { label: 'ট্রেজারি চালান', val: db.challans.length },
                { label: 'খাদ্য বান্ধব ডিলার', val: db.foodDealers.length },
                { label: 'ওএমএস ডিলার', val: db.omsDealers.length },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-center"
                >
                  <div className="text-[11px] text-slate-600">{stat.label}</div>
                  <div className="text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                    {formatBnInt(stat.val)}টি
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-2">
              <div className="font-bold text-slate-900">
                Google Sheet-এর প্রত্যাশিত ট্যাব নামসমূহ ({toBnDigits(SHEET_TABS_REFERENCE.length)}টি):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SHEET_TABS_REFERENCE.map((tab) => (
                  <code
                    key={tab}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-800"
                  >
                    {tab}
                  </code>
                ))}
              </div>
            </div>
          </div>

          {/* Challan Recovery, Duplicate Cleanup & Snapshot History */}
          {onRecoverAndCleanChallans && (
            <div className="rounded-2xl border border-emerald-200 bg-white p-4 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    <span>হারানো চালান উদ্ধার, ডুপ্লিকেট পরিষ্কার ও শিট পুনঃসাজানো</span>
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    শিটের নিচে ডুপ্লিকেট হয়ে যুক্ত হওয়া সারি স্বয়ংক্রিয়ভাবে মুছে তারিখ ও ক্রম অনুযায়ী সাজানো হবে, এবং ডিও রেকর্ড বা Google Sheet Version History থেকে হারিয়ে যাওয়া চালান ফেরত আনা যাবে।
                  </p>
                </div>
                {extractSpreadsheetId(sheetInput || sheetsConfig.spreadsheetId) && (
                  <a
                    href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(
                      extractSpreadsheetId(sheetInput || sheetsConfig.spreadsheetId)
                    )}/edit`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Google Sheet খুলুন (Version History)</span>
                  </a>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800 space-y-1 leading-relaxed">
                <div className="font-bold text-slate-900">
                  Google Sheet থেকে ডিলিট হওয়া ৪টি চালান ফেরত পাওয়ার দ্রুত নিয়ম:
                </div>
                <ol className="list-decimal list-inside space-y-0.5">
                  <li>
                    উপরের বাটনে ক্লিক করে আপনার Google Sheet খুলুন এবং মেনু থেকে{' '}
                    <span className="font-semibold">File → Version history → See version history</span>{' '}
                    (বা <span className="font-mono">Ctrl+Alt+Shift+H</span>) চাপুন।
                  </li>
                  <li>
                    ডান পাশের তালিকা থেকে মোছার আগের সময়ের ভার্সন সিলেক্ট করে ওই ৪টি চালানের সারি কপি (<span className="font-mono">Ctrl+C</span>) করে নিচের বক্সে পেস্ট করুন। (ডিও ইস্যুতে চালান নম্বর থাকলে পেস্ট ছাড়াই নিচের বাটনে উদ্ধার হবে।)
                  </li>
                </ol>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-bold text-slate-800">
                  Google Sheet / Version History থেকে কপি করা চালানের সারি এখানে পেস্ট করুন (ঐচ্ছিক):
                </label>
                <textarea
                  rows={4}
                  value={recoveryPasteText}
                  onChange={(e) => setRecoveryPasteText(e.target.value)}
                  placeholder="উদাহরণ: Google Sheet-এর Challan ট্যাব থেকে হারিয়ে যাওয়া ৪টি রো সিলেক্ট করে Ctrl+C দিয়ে এখানে Ctrl+V করুন..."
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isSyncingSheets}
                    onClick={() => {
                      const res = onRecoverAndCleanChallans(recoveryPasteText);
                      showRes(res);
                      if (res.ok) setRecoveryPasteText('');
                    }}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>উদ্ধার করুন, ডুপ্লিকেট মুছুন ও শিট সাজান</span>
                  </button>

                  <button
                    type="button"
                    disabled={
                      isSyncingSheets ||
                      (!hasGoogleToken && !mainGasUrlInput.trim() && !sheetsConfig.appsScriptUrl) ||
                      (!sheetInput.trim() && !mainGasUrlInput.trim() && !sheetsConfig.appsScriptUrl)
                    }
                    onClick={async () => {
                      const recRes = onRecoverAndCleanChallans(recoveryPasteText);
                      if (!recRes.ok) {
                        showRes(recRes);
                        return;
                      }
                      setRecoveryPasteText('');
                      const parsedMainId = extractSpreadsheetId(sheetInput);
                      const trimmedGasUrl = mainGasUrlInput.trim();
                      const pushRes = await onPushToSheet(trimmedGasUrl, parsedMainId);
                      showRes(
                        pushRes.ok
                          ? { ok: true, message: `${recRes.message} Google Sheet-এও সাজানো তালিকা সেভ হয়েছে!` }
                          : pushRes
                      );
                    }}
                    className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-40 px-4 py-2 text-xs font-bold text-emerald-950 cursor-pointer"
                  >
                    <CloudUpload className="h-3.5 w-3.5" />
                    <span>উদ্ধার ও সাজিয়ে সরাসরি Google Sheet-এ সেভ (Push)</span>
                  </button>
                </div>
              </div>

              {snapshots.length > 0 && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <History className="h-3.5 w-3.5 text-[#E2136E]" />
                    <span>অটো-স্ন্যাপশট ইতিহাস (প্রতি সিঙ্ক/সেভ/ডিলিটের আগে স্বয়ংক্রিয় ব্যাকআপ):</span>
                  </div>
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {snapshots.map((snap) => (
                      <div
                        key={snap.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50/80 px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-bold text-slate-900">{snap.reason}</div>
                          <div className="text-[11px] text-slate-600">
                            {new Date(snap.createdAt).toLocaleString('bn-BD')} · চালান:{' '}
                            {formatBnInt(snap.challanCount)}টি · ডিও: {formatBnInt(snap.doCount)}টি
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {onRecoverChallansFromSnapshot && (
                            <button
                              type="button"
                              onClick={() => showRes(onRecoverChallansFromSnapshot(snap.id))}
                              className="rounded-lg border border-emerald-300 bg-white hover:bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-900 cursor-pointer"
                            >
                              হারানো চালান ফেরত আনুন
                            </button>
                          )}
                          {onRestoreFullSnapshot && (
                            <button
                              type="button"
                              onClick={() => showRes(onRestoreFullSnapshot(snap.id))}
                              className="rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                            >
                              সম্পূর্ণ রিস্টোর
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Local JSON Backup & Restore */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="text-sm font-bold text-slate-900">লোকাল ব্যাকআপ ও রিস্টোর (JSON)</div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onExportBackup}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>JSON ব্যাকআপ ডাউনলোড</span>
              </button>

              <button
                type="button"
                onClick={() => backupFileRef.current?.click()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>JSON ব্যাকআপ রিস্টোর</span>
              </button>
              <input
                ref={backupFileRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleBackupImport(e)}
              />

              {!confirmClearLocal ? (
                <button
                  type="button"
                  onClick={() => setConfirmClearLocal(true)}
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-bold text-rose-900 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>লোকাল ক্যাশ মুছুন (খালি ডেটাবেস)</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs">
                  <span className="font-bold text-rose-900">সব লোকাল ডেটা মুছতে নিশ্চিত?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearLocalData();
                      setConfirmClearLocal(false);
                      setFeedback({ ok: true, text: 'লোকাল ক্যাশ ও নমুনা ডেটা সম্পূর্ণ মুছে ফেলা হয়েছে।' });
                    }}
                    className="rounded bg-rose-700 hover:bg-rose-800 px-2.5 py-1 text-white font-bold cursor-pointer"
                  >
                    হ্যাঁ, মুছুন
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(false)}
                    className="rounded border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-slate-700 font-bold cursor-pointer"
                  >
                    বাতিল
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* App Source Code Download for Easy Updates */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div>
              <div className="text-sm font-bold text-slate-900">
                অ্যাপের সোর্স কোড ডাউনলোড (পরবর্তীতে সহজে আপডেটের জন্য)
              </div>
              <p className="text-xs text-slate-600 mt-0.5">
                অ্যাপটির সম্পূর্ণ কোড (.zip বা ফাইল আকারে) নামিয়ে রাখুন যাতে যেকোনো সময় এডিট, GitHub আপলোড বা নতুন ভার্সন আপডেট করতে পারেন।
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={sourceZipDownloading}
                onClick={() => void handleDownloadSourceZip('full')}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-50 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{sourceZipDownloading ? 'তৈরি হচ্ছে...' : 'সম্পূর্ণ সোর্স কোড (.zip)'}</span>
              </button>

              <button
                type="button"
                disabled={sourceZipDownloading}
                onClick={() => void handleDownloadSourceZip('web')}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-emerald-950 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5 text-emerald-700" />
                <span>শুধু ওয়েব সোর্স (.zip)</span>
              </button>

              <button
                type="button"
                onClick={() => setShowSourceModal(true)}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <FileCode2 className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>ফাইল দেখুন ও কপি করুন</span>
              </button>

              <button
                type="button"
                onClick={() => onChangeTab('android')}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <FolderGit2 className="h-3.5 w-3.5 text-slate-700" />
                <span>সোর্স ও APK বিস্তারিত</span>
              </button>
            </div>
            {zipDownloadStatus && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                  zipDownloadStatus.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                <span>{zipDownloadStatus.text}</span>
                {zipDownloadStatus.directUrl && (
                  <a
                    href={zipDownloadStatus.directUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    download={zipDownloadStatus.fileName || 'khaddo-boraddo-source-code.zip'}
                    className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 px-2.5 py-1 text-[11px] font-extrabold text-[#E2136E] hover:bg-rose-50"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>নতুন ট্যাবে ডাউনলোড খুলুন</span>
                  </a>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PER-REPORT / PER-REGISTER TEMPLATE EDITOR */}
      {(activeTab === 'templates' || focusedTemplateOnly) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {!focusedTemplateOnly && (
            <div className="lg:col-span-4 rounded-2xl border border-slate-200 bg-white p-3 space-y-2 max-h-[780px] overflow-y-auto">
              <div className="text-xs font-bold text-slate-900 px-1 pb-1 border-b border-slate-100">
                রিপোর্ট বা রেজিস্টার বাছাই করুন ({toBnDigits(REPORT_TEMPLATE_CATALOG.length)}টি)
              </div>
              {REPORT_TEMPLATE_CATALOG.map((item) => {
                const active = item.id === selectedTemplateId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTemplateId(item.id)}
                    className={`w-full text-left rounded-xl px-3 py-2 text-xs font-bold border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-[#E2136E] text-white border-[#E2136E]'
                        : 'bg-slate-50/70 text-slate-800 border-slate-200 hover:bg-rose-50/50'
                    }`}
                  >
                    <span className="truncate">{item.label}</span>
                    <span className={`text-[10px] shrink-0 ${active ? 'text-rose-100' : 'text-slate-500'}`}>
                      {item.kind === 'register' ? 'রেজিস্টার' : 'রিপোর্ট'}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div
            className={`${
              focusedTemplateOnly ? 'lg:col-span-12' : 'lg:col-span-8'
            } rounded-2xl border border-slate-200 bg-white p-4 space-y-4`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div className="flex items-center gap-2.5">
                {focusedTemplateOnly && onBackFromFocusedTemplate && (
                  <button
                    type="button"
                    onClick={onBackFromFocusedTemplate}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 text-[#E2136E]" />
                    <span>ফিরে যান</span>
                  </button>
                )}
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    টেমপ্লেট সম্পাদনা: {activeTemplate.label}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    প্রতিটি পরিবর্তন সাথে সাথে সংরক্ষিত হয় এবং পিডিএফ/প্রিন্টে কার্যকর হয়। {`{মাস}`} ও {`{বছর}`} ব্যবহার করা যাবে।
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  onResetTemplate(selectedTemplateId);
                  setFeedback({ ok: true, text: `${activeTemplate.label} ডিফল্ট টেমপ্লেটে রিসেট হয়েছে।` });
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>ডিফল্ট রিসেট</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">সরকারি শিরোনাম</label>
                <input
                  type="text"
                  value={activeTemplate.govLine}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { govLine: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">অফিস লাইন ১</label>
                <input
                  type="text"
                  value={activeTemplate.office1}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { office1: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">অফিস লাইন ২</label>
                <input
                  type="text"
                  value={activeTemplate.office2}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { office2: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">অফিস লাইন ৩ (স্থান)</label>
                <input
                  type="text"
                  value={activeTemplate.office3 ?? ''}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { office3: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">রিপোর্ট শিরোনাম (যেমন: অফিস আদেশ / মাসিক বিতরণ)</label>
                <input
                  type="text"
                  value={activeTemplate.reportTitle}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { reportTitle: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-bold"
                />
              </div>
            </div>

            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-2.5 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-800">
                  চিঠির স্বয়ংক্রিয় তথ্য ও বক্স যোগ করুন (ক্লিক করলে নির্ধারিত ঘরে বসবে):
                </span>
                <select
                  value={templateTargetField}
                  onChange={(e) => setTemplateTargetField(e.target.value as typeof templateTargetField)}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800"
                >
                  <option value="introText">সূচনা বক্তব্য (Intro Text)</option>
                  <option value="conditionsText">শর্তাবলি / নির্দেশনা</option>
                  <option value="subject">বিষয় (Subject)</option>
                  <option value="copyMemoText">অনুলিপির স্মারক</option>
                  <option value="copyList">অনুলিপি তালিকা</option>
                  <option value="signLines">স্বাক্ষর ব্লক</option>
                  <option value="copySignLines">অনুলিপির স্বাক্ষর ব্লক</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  '{মাস}',
                  '{বছর}',
                  '{তারিখ}',
                  '{পক্ষ}',
                  '{সময়কাল}',
                  '{পরিদর্শন_বহি}',
                  '{স্মারক}',
                  '{এলএসডি}',
                  '{মন্ত্রণালয়_তারিখ}',
                  '{মন্ত্রণালয়_স্মারক}',
                  '{ডিসি_তারিখ}',
                  '{ডিসি_স্মারক}',
                  '{ডিএফসি_মাস}',
                  '{ডিএফসি_তারিখ}',
                  '{ডিএফসি_স্মারক}',
                  '{মাস_বক্স}',
                  '{শেষ_তারিখ}',
                  '{স্মারক_শেষ}',
                  '{তারিখ_বক্স}',
                  '{বঙ্গাব্দ}',
                  '{মিল_মালিক}',
                ].map((token) => (
                  <button
                    key={token}
                    type="button"
                    onClick={() => {
                      const cur = String(activeTemplate[templateTargetField] ?? '');
                      onUpdateTemplate(selectedTemplateId, {
                        [templateTargetField]: cur ? `${cur}${cur.endsWith(' ') || cur.endsWith('\n') ? '' : ' '}${token}` : token,
                      });
                    }}
                    className="rounded-lg border border-rose-300 bg-white hover:bg-rose-50 px-2 py-0.5 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                  >
                    + {token}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">বিষয় (Subject)</label>
                <input
                  type="text"
                  value={activeTemplate.subject}
                  onFocus={() => setTemplateTargetField('subject')}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { subject: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">স্মারক উপসর্গ</label>
                <input
                  type="text"
                  value={activeTemplate.memoPrefix}
                  onChange={(e) => onUpdateTemplate(selectedTemplateId, { memoPrefix: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">সূচনা বক্তব্য (Intro Text)</label>
                <textarea
                  rows={4}
                  value={activeTemplate.introText}
                  onFocus={() => setTemplateTargetField('introText')}
                  onChange={(e) =>
                    onUpdateTemplate(selectedTemplateId, { introText: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  {selectedTemplateId === 'lsd-pakkhik'
                    ? 'সূত্র লাইন (পাক্ষিক প্রতিবেদনে "সূত্রঃ" হিসেবে বসবে)'
                    : 'শর্তাবলি / ছকের নিচের নির্দেশনা (স্বাক্ষরের উপরে বসবে)'}
                </label>
                <textarea
                  rows={4}
                  value={activeTemplate.conditionsText ?? ''}
                  onFocus={() => setTemplateTargetField('conditionsText')}
                  onChange={(e) =>
                    onUpdateTemplate(selectedTemplateId, { conditionsText: e.target.value })
                  }
                  placeholder={
                    selectedTemplateId === 'lsd-pakkhik'
                      ? 'মহোদয়ের দপ্তরের ১০/৬/২০২১খ্রিঃ তারিখের ১১৭০ (১০) নং স্মারক।'
                      : 'শর্তাবলি: (ঐচ্ছিক, প্রতিটি শর্ত নতুন লাইনে লিখুন)'
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">প্রাপক (প্রতি লাইন আলাদা)</label>
                <textarea
                  rows={3}
                  value={activeTemplate.recipientLines}
                  onChange={(e) =>
                    onUpdateTemplate(selectedTemplateId, { recipientLines: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">মূল ছকের নিচের স্বাক্ষর ব্লক</label>
                <textarea
                  rows={3}
                  value={activeTemplate.signLines}
                  onFocus={() => setTemplateTargetField('signLines')}
                  onChange={(e) =>
                    onUpdateTemplate(selectedTemplateId, { signLines: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            {/* Copy (অনুলিপি) & Memo Layout Controls */}
            <div className="rounded-xl border border-rose-200 bg-rose-50/40 p-3 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-slate-900">অনুলিপি ও স্মারক বিন্যাস</div>
                <div className="text-[11px] text-slate-600">
                  ক্রম: মূল ছকের নিচে শর্তাবলি ও স্বাক্ষর → অনুলিপির উপরে স্মারক → অনুলিপি তালিকা → নিচে কর্মকর্তা, পদবি ও স্থান
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(activeTemplate.hideTopMemoRow)}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { hideTopMemoRow: e.target.checked })
                    }
                  />
                  <span>শীর্ষের স্মারক সারি লুকান (অফিস আদেশ/বরাদ্দাদেশের জন্য)</span>
                </label>

                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(activeTemplate.showCopyBlock)}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { showCopyBlock: e.target.checked })
                    }
                  />
                  <span>অনুলিপি প্রদর্শন চালু (টিক দিলে রিপোর্টে অনুলিপি আসবে)</span>
                </label>

                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTemplate.showCopyMemo !== false}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { showCopyMemo: e.target.checked })
                    }
                  />
                  <span>অনুলিপির উপরে স্মারক ও তারিখ দেখান</span>
                </label>

                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTemplate.showCopySignature !== false}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { showCopySignature: e.target.checked })
                    }
                  />
                  <span>অনুলিপির নিচে কর্মকর্তা, পদবি ও স্থানের নাম দেখান</span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    অনুলিপির উপরে স্মারক (এডিটযোগ্য — {'{স্মারক}'} লিখলে মূল স্মারক বসবে)
                  </label>
                  <input
                    type="text"
                    value={activeTemplate.copyMemoText ?? ''}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { copyMemoText: e.target.value })
                    }
                    placeholder="স্মারক নংঃ {স্মারক}"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">অনুলিপি শিরোনাম</label>
                  <input
                    type="text"
                    value={activeTemplate.copyTitle}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { copyTitle: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">অনুলিপি তালিকা (প্রতি লাইন আলাদা)</label>
                  <textarea
                    rows={4}
                    value={activeTemplate.copyList}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { copyList: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    অনুলিপির নিচের স্বাক্ষর ব্লক (কর্মকর্তা, পদবি ও স্থানের নাম)
                  </label>
                  <textarea
                    rows={4}
                    value={activeTemplate.copySignLines ?? activeTemplate.signLines}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { copySignLines: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5"
                  />
                </div>
              </div>
            </div>

            {/* Paper, Margins, Font & Signature Controls */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-3 text-xs">
              <div className="font-bold text-slate-900">পৃষ্ঠা বিন্যাস, মার্জিন (মিমি) ও স্বাক্ষর নিয়ম</div>
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                <div className="col-span-2 sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">পৃষ্ঠা দিক (Orientation)</label>
                  <select
                    value={activeTemplate.orientation}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, {
                        orientation: e.target.value as 'landscape' | 'portrait',
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  >
                    <option value="landscape">আড়াআড়ি (A4 Landscape)</option>
                    <option value="portrait">লম্বালম্বি (A4 Portrait)</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">উপর (মিমি)</label>
                  <DraftNumberInput
                    value={activeTemplate.marginTopMm}
                    min={2}
                    max={35}
                    fallback={10}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { marginTopMm: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">নিচ (মিমি)</label>
                  <DraftNumberInput
                    value={activeTemplate.marginBottomMm}
                    min={2}
                    max={35}
                    fallback={10}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { marginBottomMm: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">বাম (মিমি)</label>
                  <DraftNumberInput
                    value={activeTemplate.marginLeftMm}
                    min={2}
                    max={35}
                    fallback={10}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { marginLeftMm: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ডান (মিমি)</label>
                  <DraftNumberInput
                    value={activeTemplate.marginRightMm}
                    min={2}
                    max={35}
                    fallback={10}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { marginRightMm: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center pt-1">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ফন্ট সাইজ (pt)</label>
                  <DraftNumberInput
                    value={activeTemplate.fontSizePt}
                    min={6}
                    max={16}
                    step="0.5"
                    allowDecimal
                    fallback={9.5}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { fontSizePt: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    স্বাক্ষর উচ্চতা (px) — {activeTemplate.kind === 'register' ? 'রেজিস্টার' : 'রিপোর্ট'}
                  </label>
                  <DraftNumberInput
                    value={activeTemplate.signatureHeightPx}
                    min={10}
                    max={120}
                    step={1}
                    fallback={activeTemplate.kind === 'register' ? 26 : 38}
                    onCommit={(val) =>
                      onUpdateTemplate(selectedTemplateId, { signatureHeightPx: val })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                </div>
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 pt-4 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeTemplate.showSignature}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, { showSignature: e.target.checked })
                    }
                  />
                  <span>স্বাক্ষর প্রদর্শন চালু</span>
                </label>
              </div>

              {selectedTemplateId === 'reg-challan' && (
                <div className="pt-2 border-t border-slate-200">
                  <label className="block font-bold text-slate-800 mb-1">
                    চালান রেজিস্টার স্বাক্ষর নীতি:
                  </label>
                  <select
                    value={activeTemplate.challanSignRule}
                    onChange={(e) =>
                      onUpdateTemplate(selectedTemplateId, {
                        challanSignRule: e.target.value as 'excess_only' | 'excess_or_equal',
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-bold"
                  >
                    <option value="excess_or_equal">
                      জমাকৃত টাকা &gt;= রেকর্ড হলেই স্বাক্ষর বসবে; কম জমা গরমিল হলে খালি থাকবে (ডিফল্ট)
                    </option>
                    <option value="excess_only">
                      শুধু জমাকৃত টাকা &gt; রেকর্ড হলে স্বাক্ষর বসবে; সমান বা কম হলে স্বাক্ষর খালি থাকবে
                    </option>
                  </select>
                </div>
              )}
            </div>

            {/* Column Customization */}
            {availableColumnsForTemplate.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-3 space-y-2 text-xs">
                <div className="font-bold text-slate-900">কলামের নাম পরিবর্তন ও দৃশ্যমানতা</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {availableColumnsForTemplate.map((col) => {
                    const isHidden = activeTemplate.hiddenColumns.includes(col.key);
                    return (
                      <div key={col.key} className="flex items-center gap-2 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200">
                        <input
                          type="checkbox"
                          checked={!isHidden}
                          onChange={(e) => {
                            const nextHidden = e.target.checked
                              ? activeTemplate.hiddenColumns.filter((k) => k !== col.key)
                              : [...activeTemplate.hiddenColumns, col.key];
                            onUpdateTemplate(selectedTemplateId, { hiddenColumns: nextHidden });
                          }}
                          title="দেখান / লুকান"
                        />
                        <input
                          type="text"
                          value={activeTemplate.columnLabels[col.key] ?? col.label}
                          onChange={(e) =>
                            onUpdateTemplate(selectedTemplateId, {
                              columnLabels: {
                                ...activeTemplate.columnLabels,
                                [col.key]: e.target.value,
                              },
                            })
                          }
                          className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: OFFICER PROFILE & DIGITAL SIGNATURE */}
      {activeTab === 'officer' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-900">কর্মকর্তা ও অফিস প্রোফাইল</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">সরকারি লাইন</label>
                <input
                  type="text"
                  value={db.officer.govLine}
                  onChange={(e) => onUpdateOfficer({ govLine: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">অফিস লাইন ১</label>
                <input
                  type="text"
                  value={db.officer.officeLine1}
                  onChange={(e) => onUpdateOfficer({ officeLine1: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">অফিস লাইন ২ (উপজেলা/জেলা)</label>
                <input
                  type="text"
                  value={db.officer.officeLine2}
                  onChange={(e) => onUpdateOfficer({ officeLine2: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">কর্মকর্তার নাম</label>
                <input
                  type="text"
                  value={db.officer.officerName}
                  onChange={(e) => onUpdateOfficer({ officerName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">পদবি</label>
                <input
                  type="text"
                  value={db.officer.officerDesignation}
                  onChange={(e) => onUpdateOfficer({ officerDesignation: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">কর্মস্থল</label>
                <input
                  type="text"
                  value={db.officer.officerPlace}
                  onChange={(e) => onUpdateOfficer({ officerPlace: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">
                  প্রকল্প ও ইউএনও এন্ট্রি পাসওয়ার্ড / পিন (খালি রাখলে লক থাকবে না)
                </label>
                <input
                  type="text"
                  value={db.officer.lockPin || ''}
                  onChange={(e) => onUpdateOfficer({ lockPin: e.target.value })}
                  placeholder="যেমন: ১২৩৪ বা পছন্দমতো পাসওয়ার্ড লিখুন"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold"
                />
              </div>

              <div className="sm:col-span-2 rounded-xl border border-rose-200/80 bg-rose-50/40 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="font-bold text-slate-800">
                    অ্যাপের লেখা ও বাটনের সাইজ (ছোট / বড় করুন)
                  </label>
                  <span className="rounded-lg bg-white border border-rose-200 px-2.5 py-0.5 font-extrabold text-[#E2136E] tabular-nums">
                    {toBnDigits(db.officer.uiFontScale ?? 108)}%
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { label: 'ছোট', val: 92 },
                    { label: 'স্বাভাবিক', val: 100 },
                    { label: 'বড়', val: 108 },
                    { label: 'আরও বড়', val: 118 },
                    { label: 'অতি বড়', val: 128 },
                  ].map((opt) => {
                    const active = (db.officer.uiFontScale ?? 108) === opt.val;
                    return (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => onUpdateOfficer({ uiFontScale: opt.val })}
                        className={`min-h-[38px] rounded-xl px-3 py-1.5 font-bold border cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#E2136E] text-white border-[#E2136E]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-rose-50'
                        }`}
                      >
                        {opt.label} ({toBnDigits(opt.val)}%)
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={85}
                  max={135}
                  step={1}
                  value={db.officer.uiFontScale ?? 108}
                  onChange={(e) => onUpdateOfficer({ uiFontScale: Number(e.target.value) })}
                  className="w-full accent-[#E2136E] cursor-pointer"
                  aria-label="অ্যাপের সাইজ স্লাইডার"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/35 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-bold text-slate-800">
                      রিপোর্টের ফন্ট সাইজ
                    </label>
                    <span className="rounded-lg bg-white border border-indigo-200 px-2 py-0.5 font-extrabold text-indigo-700 tabular-nums">
                      {toBnDigits(db.officer.reportFontScale ?? 100)}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    onChange={(e) => onUpdateOfficer({ reportFontScale: Number(e.target.value) })}
                    className="w-full accent-indigo-600 cursor-pointer"
                    aria-label="রিপোর্টের ফন্ট সাইজ স্লাইডার"
                  />
                </div>

                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/35 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-bold text-slate-800">
                      টেবিলের ফন্ট সাইজ
                    </label>
                    <span className="rounded-lg bg-white border border-emerald-200 px-2 py-0.5 font-extrabold text-emerald-700 tabular-nums">
                      {toBnDigits(db.officer.tableFontScale ?? 100)}%
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    onChange={(e) => onUpdateOfficer({ tableFontScale: Number(e.target.value) })}
                    className="w-full accent-emerald-600 cursor-pointer"
                    aria-label="টেবিলের ফন্ট সাইজ স্লাইডার"
                  />
                </div>

                <div className="sm:col-span-2 rounded-xl border border-rose-200/80 bg-rose-50/35 p-3 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-bold text-slate-800">
                      মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী — ফন্ট সাইজ (টেবিল ও বাইরের সব লেখা)
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOfficer({
                            mexpFontSize: Math.max(8, Number((db.officer.mexpFontSize ?? 12) - 0.5)),
                          })
                        }
                        className="h-7 w-7 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 font-bold text-slate-800 cursor-pointer"
                        aria-label="ফন্ট সাইজ কমান"
                      >
                        −
                      </button>
                      <span className="min-w-[36px] text-center rounded-lg bg-white border border-rose-200 px-2 py-0.5 font-extrabold text-[#E2136E] tabular-nums">
                        {toBnDigits(db.officer.mexpFontSize ?? 12)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOfficer({
                            mexpFontSize: Math.min(20, Number((db.officer.mexpFontSize ?? 12) + 0.5)),
                          })
                        }
                        className="h-7 w-7 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 font-bold text-slate-800 cursor-pointer"
                        aria-label="ফন্ট সাইজ বাড়ান"
                      >
                        +
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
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
                    onChange={(e) => onUpdateOfficer({ mexpFontSize: Number(e.target.value) })}
                    className="w-full accent-[#E2136E] cursor-pointer"
                    aria-label="মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী ফন্ট সাইজ স্লাইডার"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                ইউনিয়নের ক্রমানুসার (কমা দিয়ে লিখুন — খাদ্য বান্ধব বরাদ্দাদেশে এই ক্রমে সাজানো হয়)
              </label>
              <textarea
                rows={2}
                value={db.officer.unions.join(', ')}
                onChange={(e) =>
                  onUpdateOfficer({
                    unions: e.target.value
                      .split(',')
                      .map((u) => u.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2"
              />
            </div>

            {/* LSD List Settings (ডিও ইস্যু ও রেজিস্টারের জন্য) */}
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 space-y-2.5">
              <div>
                <div className="text-xs font-extrabold text-slate-900">
                  এলএসডি (খাদ্য গুদাম) তালিকা সেটিংস
                </div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  ডিও ইস্যুর সময় ডিও তারিখের পাশে ড্রপডাউনে এই এলএসডিগুলোর নাম দেখাবে (ডিফল্ট: চালের জন্য শিকারপুর এলএসডি, গমের জন্য বরিশাল সদর এলএসডি)।
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(db.officer.lsdNames && db.officer.lsdNames.length > 0
                  ? db.officer.lsdNames
                  : DEFAULT_LSD_NAMES
                ).map((lsd) => {
                  const currentList =
                    db.officer.lsdNames && db.officer.lsdNames.length > 0
                      ? db.officer.lsdNames
                      : DEFAULT_LSD_NAMES;
                  return (
                    <span
                      key={lsd}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-2.5 py-1 text-xs font-bold text-emerald-900"
                    >
                      <span>{lsd}</span>
                      {currentList.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateOfficer({
                              lsdNames: currentList.filter((x) => x !== lsd),
                            })
                          }
                          className="text-rose-500 hover:text-rose-700 cursor-pointer"
                          title="মুছুন"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newLsdInput}
                  onChange={(e) => setNewLsdInput(e.target.value)}
                  placeholder="নতুন এলএসডির নাম লিখুন (যেমন: বরিশাল সদর এলএসডি)"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = newLsdInput.trim();
                    if (!clean) return;
                    const currentList =
                      db.officer.lsdNames && db.officer.lsdNames.length > 0
                        ? db.officer.lsdNames
                        : [...DEFAULT_LSD_NAMES];
                    if (!currentList.includes(clean)) {
                      onUpdateOfficer({ lsdNames: [...currentList, clean] });
                    }
                    setNewLsdInput('');
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>এলএসডি যুক্ত করুন</span>
                </button>
              </div>
            </div>

            {/* Fiscal Year Rules & Default FY Config */}
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/40 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold text-slate-900">
                    অর্থবছরের সময়কাল ও ডিফল্ট অর্থবছর সেটিংস
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    সকল রেজিস্টার, রিপোর্ট ও ৩ শাখার হিসাব-নিকাশ নির্বাচিত অর্থবছর অনুযায়ী আলাদা থাকবে।
                  </div>
                </div>
                <span className="rounded-lg bg-white border border-indigo-200 px-2.5 py-1 text-[11px] font-bold text-indigo-800">
                  সময়কাল: {describeFiscalYearRulePeriod(db.officer)}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">শুরুর মাস</label>
                  <select
                    value={db.officer.fiscalYearStartMonth ?? 6}
                    onChange={(e) =>
                      onUpdateOfficer({ fiscalYearStartMonth: Number(e.target.value) })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                  >
                    {BENGALI_MONTHS.map((mName, mIdx) => (
                      <option key={mName} value={mIdx}>
                        {mName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">শুরুর দিন (তারিখ)</label>
                  <input
                    type="number"
                    min={1}
                    max={28}
                    value={db.officer.fiscalYearStartDay ?? 1}
                    onChange={(e) =>
                      onUpdateOfficer({
                        fiscalYearStartDay: Math.max(1, Math.min(28, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">ডিফল্ট অর্থবছর</label>
                  <select
                    value={db.officer.defaultFiscalYear || 'AUTO'}
                    onChange={(e) =>
                      onUpdateOfficer({ defaultFiscalYear: e.target.value })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                  >
                    <option value="AUTO">
                      স্বয়ংক্রিয় (চলতি: {getEffectiveDefaultFy({ ...db.officer, defaultFiscalYear: 'AUTO' })})
                    </option>
                    {listFiscalYearOptions(db).map((fy) => (
                      <option key={fy} value={fy}>
                        {fy}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <input
                  type="text"
                  value={newCustomFy}
                  onChange={(e) => setNewCustomFy(e.target.value)}
                  placeholder="নতুন অর্থবছর যুক্ত করুন (যেমন: ২০২৭-২৮)"
                  className="flex-1 min-w-[200px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = toBnDigits(newCustomFy.trim());
                    if (!clean) return;
                    const existing = Array.isArray(db.officer.customFiscalYears)
                      ? db.officer.customFiscalYears
                      : [];
                    if (!existing.includes(clean)) {
                      onUpdateOfficer({ customFiscalYears: [...existing, clean] });
                    }
                    setNewCustomFy('');
                    setFeedback({ ok: true, text: `অর্থবছর «${clean}» তালিকাভুক্ত হয়েছে।` });
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 font-bold cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> যুক্ত করুন
                </button>
              </div>

              {(db.officer.customFiscalYears || []).length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {(db.officer.customFiscalYears || []).map((fy) => (
                    <span
                      key={fy}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-800"
                    >
                      <span>{fy}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateOfficer({
                            customFiscalYears: (db.officer.customFiscalYears || []).filter(
                              (x) => x !== fy
                            ),
                            defaultFiscalYear:
                              db.officer.defaultFiscalYear === fy
                                ? 'AUTO'
                                : db.officer.defaultFiscalYear,
                          })
                        }
                        className="text-rose-600 hover:text-rose-800 cursor-pointer"
                        title="মুছুন"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4 text-xs">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <h3 className="text-sm font-bold text-slate-900">ডিজিটাল স্বাক্ষর সেটিংস</h3>
            <p className="text-[11px] text-slate-600">
              এখানে সংরক্ষিত স্বাক্ষর প্রতিটি রিপোর্টে কর্মকর্তার নামের উপরে এবং রেজিস্টার/ডিও/চালান নীতি অনুযায়ী সেলের ভিতরে বসবে।
            </p>

            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 flex flex-col items-center justify-center min-h-[110px]">
              {db.officer.signatureImageUrl ? (
                <img
                  src={db.officer.signatureImageUrl}
                  alt="কর্মকর্তার স্বাক্ষর"
                  style={{
                    maxHeight: `${Math.max(18, Math.min(90, db.officer.reportSignatureHeightPx ?? 38))}px`,
                    objectFit: 'contain',
                  }}
                />
              ) : (
                <span className="text-slate-400">কোনো স্বাক্ষর সেট করা নেই</span>
              )}
              <div className="mt-2 pt-1.5 border-t border-slate-300 text-center font-bold text-slate-800">
                {db.officer.officerName}
              </div>
            </div>

            {/* Separate Signature Size Controls for Registers & Reports */}
            <div className="rounded-xl border border-rose-200/80 bg-rose-50/40 p-3 space-y-3">
              <div className="font-bold text-slate-900">
                রেজিস্টার ও রিপোর্টের জন্য আলাদা স্বাক্ষরের সাইজ
              </div>

              {/* 1. Register Signature Size */}
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">রেজিস্টারের স্বাক্ষর সাইজ</span>
                  <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-extrabold text-[#E2136E] tabular-nums">
                    {toBnDigits(db.officer.registerSignatureHeightPx ?? 26)} px
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: 'ছোট', px: 18 },
                    { label: 'স্বাভাবিক', px: 26 },
                    { label: 'বড়', px: 36 },
                    { label: 'অতি বড়', px: 48 },
                  ].map((opt) => {
                    const cur = db.officer.registerSignatureHeightPx ?? 26;
                    const active = cur === opt.px;
                    return (
                      <button
                        key={`reg-sig-${opt.px}`}
                        type="button"
                        onClick={() => {
                          onUpdateOfficer({ registerSignatureHeightPx: opt.px });
                          for (const tpl of REPORT_TEMPLATE_CATALOG) {
                            if (tpl.kind === 'register') {
                              onUpdateTemplate(tpl.id, { signatureHeightPx: opt.px });
                            }
                          }
                        }}
                        className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                          active
                            ? 'bg-[#E2136E] text-white border-[#E2136E]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-rose-50'
                        }`}
                      >
                        {opt.label} ({toBnDigits(opt.px)})
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={14}
                  max={60}
                  step={1}
                  value={db.officer.registerSignatureHeightPx ?? 26}
                  onChange={(e) => {
                    const px = Number(e.target.value);
                    onUpdateOfficer({ registerSignatureHeightPx: px });
                    for (const tpl of REPORT_TEMPLATE_CATALOG) {
                      if (tpl.kind === 'register') {
                        onUpdateTemplate(tpl.id, { signatureHeightPx: px });
                      }
                    }
                  }}
                  className="w-full accent-[#E2136E] cursor-pointer"
                  aria-label="রেজিস্টারের স্বাক্ষর সাইজ"
                />
              </div>

              {/* 2. Report Signature Size */}
              <div className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">রিপোর্টের স্বাক্ষর সাইজ</span>
                  <span className="rounded-md bg-rose-50 border border-rose-200 px-2 py-0.5 font-extrabold text-[#E2136E] tabular-nums">
                    {toBnDigits(db.officer.reportSignatureHeightPx ?? 38)} px
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: 'ছোট', px: 26 },
                    { label: 'স্বাভাবিক', px: 38 },
                    { label: 'বড়', px: 52 },
                    { label: 'অতি বড়', px: 68 },
                  ].map((opt) => {
                    const cur = db.officer.reportSignatureHeightPx ?? 38;
                    const active = cur === opt.px;
                    return (
                      <button
                        key={`rep-sig-${opt.px}`}
                        type="button"
                        onClick={() => {
                          onUpdateOfficer({ reportSignatureHeightPx: opt.px });
                          for (const tpl of REPORT_TEMPLATE_CATALOG) {
                            if (tpl.kind === 'report') {
                              onUpdateTemplate(tpl.id, { signatureHeightPx: opt.px });
                            }
                          }
                        }}
                        className={`min-h-[34px] rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                          active
                            ? 'bg-[#E2136E] text-white border-[#E2136E]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-rose-50'
                        }`}
                      >
                        {opt.label} ({toBnDigits(opt.px)})
                      </button>
                    );
                  })}
                </div>
                <input
                  type="range"
                  min={18}
                  max={85}
                  step={1}
                  value={db.officer.reportSignatureHeightPx ?? 38}
                  onChange={(e) => {
                    const px = Number(e.target.value);
                    onUpdateOfficer({ reportSignatureHeightPx: px });
                    for (const tpl of REPORT_TEMPLATE_CATALOG) {
                      if (tpl.kind === 'report') {
                        onUpdateTemplate(tpl.id, { signatureHeightPx: px });
                      }
                    }
                  }}
                  className="w-full accent-[#E2136E] cursor-pointer"
                  aria-label="রিপোর্টের স্বাক্ষর সাইজ"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sigTransparentBg}
                onChange={(e) => setSigTransparentBg(e.target.checked)}
              />
              <span>আপলোডকৃত স্বাক্ষরের সাদা ব্যাকগ্রাউন্ড স্বয়ংক্রিয়ভাবে স্বচ্ছ (Transparent) করুন</span>
            </label>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => sigFileInputRef.current?.click()}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 font-bold text-white cursor-pointer"
              >
                <ImagePlus className="h-3.5 w-3.5" />
                <span>স্বাক্ষর ছবি আপলোড</span>
              </button>
              <input
                ref={sigFileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleSigUpload}
              />

              <button
                type="button"
                onClick={() => setShowSigDrawPad((v) => !v)}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
              >
                <PenTool className="h-3.5 w-3.5" />
                <span>হাতে স্বাক্ষর আঁকুন</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onUpdateOfficer({ signatureImageUrl: '/default-signature.png' });
                  setFeedback({ ok: true, text: 'ডিফল্ট সংযুক্ত স্বাক্ষর পুনরায় সেট করা হয়েছে।' });
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 font-bold text-slate-800 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>ডিফল্ট স্বাক্ষর</span>
              </button>
            </div>

            {showSigDrawPad && (
              <div className="space-y-2 pt-2 border-t border-slate-200">
                <canvas
                  ref={sigCanvasRef}
                  width={420}
                  height={150}
                  onPointerDown={(e) => {
                    const c = sigCanvasRef.current!;
                    const ctx = c.getContext('2d')!;
                    c.setPointerCapture(e.pointerId);
                    const p = getPt(e);
                    ctx.strokeStyle = '#0f172a';
                    ctx.lineWidth = 2.8;
                    ctx.lineCap = 'round';
                    ctx.beginPath();
                    ctx.moveTo(p.x, p.y);
                    ctx.lineTo(p.x + 0.01, p.y + 0.01);
                    ctx.stroke();
                    setSigIsDrawing(true);
                  }}
                  onPointerMove={(e) => {
                    if (!sigIsDrawing) return;
                    const c = sigCanvasRef.current!;
                    const ctx = c.getContext('2d')!;
                    const p = getPt(e);
                    ctx.lineTo(p.x, p.y);
                    ctx.stroke();
                  }}
                  onPointerUp={() => setSigIsDrawing(false)}
                  className="w-full h-36 border border-slate-300 rounded-lg bg-white touch-none cursor-crosshair"
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const c = sigCanvasRef.current!;
                      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
                    }}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 font-bold text-slate-700 cursor-pointer"
                  >
                    মুছুন
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const png = trimAndExportSignature(sigCanvasRef.current!, false);
                      if (!png) return;
                      onUpdateOfficer({ signatureImageUrl: png });
                      setShowSigDrawPad(false);
                      setFeedback({ ok: true, text: 'অঙ্কিত স্বাক্ষর সংরক্ষিত হয়েছে।' });
                    }}
                    className="rounded-lg bg-[#E2136E] hover:bg-[#B80D58] text-white px-4 py-1.5 font-bold cursor-pointer"
                  >
                    স্বাক্ষর সেভ করুন
                  </button>
                </div>
              </div>
            )}
            </div>

            {/* Dual Logos Panel */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900">
                  অফিসিয়াল ডুয়াল লোগো (বাম ও ডান)
                </h3>
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700">
                  সকল শাখা, রেজিস্টার ও রিপোর্ট
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                এখানে আপলোডকৃত বাম ও ডান লোগো সকল খাতের রেজিস্টার (কাভার পেজসহ), বরাদ্দাদেশ, পাক্ষিক প্রতিবেদন, হিসাব শাখা ও টিআর-২১ বিলের শীর্ষে বসবে।
              </p>

              {/* Live Dual Header Preview */}
              <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 flex items-center justify-between gap-2 min-h-[76px]">
                <div className="w-16 flex items-center justify-start">
                  {db.officer.leftLogoUrl ? (
                    <img
                      src={db.officer.leftLogoUrl}
                      alt="বাম লোগো"
                      style={{
                        height: `${Math.min(54, Math.max(26, db.officer.logoSizePx ?? 52))}px`,
                        width: 'auto',
                        objectFit: 'contain',
                      }}
                    />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center">বাম লোগো নেই</span>
                  )}
                </div>
                <div className="flex-1 text-center leading-tight">
                  <div className="text-[10px] text-slate-600">{db.officer.govLine}</div>
                  <div className="text-[11px] font-bold text-slate-900">{db.officer.officeLine1}</div>
                  <div className="text-[10px] text-slate-700">{db.officer.officeLine2}</div>
                </div>
                <div className="w-16 flex items-center justify-end">
                  {db.officer.rightLogoUrl ? (
                    <img
                      src={db.officer.rightLogoUrl}
                      alt="ডান লোগো"
                      style={{
                        height: `${Math.min(54, Math.max(26, db.officer.logoSizePx ?? 52))}px`,
                        width: 'auto',
                        objectFit: 'contain',
                      }}
                    />
                  ) : (
                    <span className="text-[10px] text-slate-400 text-center">ডান লোগো নেই</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.officer.showLogosInRegisters !== false}
                    onChange={(e) => onUpdateOfficer({ showLogosInRegisters: e.target.checked })}
                  />
                  <span>রেজিস্টারে দেখান</span>
                </label>
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={db.officer.showLogosInReports !== false}
                    onChange={(e) => onUpdateOfficer({ showLogosInReports: e.target.checked })}
                  />
                  <span>রিপোর্ট ও বিলে দেখান</span>
                </label>
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">লোগোর উচ্চতা / সাইজ</span>
                  <span className="rounded-md bg-white border border-slate-300 px-2 py-0.5 font-extrabold text-slate-900 tabular-nums">
                    {toBnDigits(db.officer.logoSizePx ?? 52)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={28}
                  max={96}
                  step={2}
                  value={db.officer.logoSizePx ?? 52}
                  onChange={(e) => onUpdateOfficer({ logoSizePx: Number(e.target.value) })}
                  className="w-full accent-slate-900 cursor-pointer"
                  aria-label="লোগোর সাইজ"
                />
              </div>

              <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={logoTransparentBg}
                  onChange={(e) => setLogoTransparentBg(e.target.checked)}
                />
                <span>আপলোডকৃত লোগোর সাদা ব্যাকগ্রাউন্ড স্বচ্ছ করুন</span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => leftLogoInputRef.current?.click()}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>বাম লোগো</span>
                  </button>
                  {db.officer.leftLogoUrl && (
                    <button
                      type="button"
                      onClick={() => onUpdateOfficer({ leftLogoUrl: '' })}
                      className="min-h-[38px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 text-rose-700 cursor-pointer"
                      title="বাম লোগো মুছুন"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <input
                    ref={leftLogoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleLogoUpload('left', e)}
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => rightLogoInputRef.current?.click()}
                    className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-1.5 font-bold text-white cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>ডান লোগো</span>
                  </button>
                  {db.officer.rightLogoUrl && (
                    <button
                      type="button"
                      onClick={() => onUpdateOfficer({ rightLogoUrl: '' })}
                      className="min-h-[38px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 text-rose-700 cursor-pointer"
                      title="ডান লোগো মুছুন"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <input
                    ref={rightLogoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleLogoUpload('right', e)}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: MASTER DATA & RATES */}
      {activeTab === 'master' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: 'food', label: `খাদ্য বান্ধব ডিলার (${formatBnInt(db.foodDealers.length)})` },
                { key: 'oms', label: `ওএমএস ডিলার (${formatBnInt(db.omsDealers.length)})` },
                {
                  key: 'tcb',
                  label: `টিসিবি কার্ড (ওএমএস টিসিবি) (${formatBnInt(
                    db.omsDealers.length + db.foodDealers.length
                  )})`,
                },
                { key: 'chairmen', label: `চেয়ারম্যান (${formatBnInt(db.chairmen.length)})` },
                { key: 'fire', label: `ফায়ার সার্ভিস (${formatBnInt(db.fireServices.length)})` },
                { key: 'millers', label: `মিলার (কার্নেল) (${formatBnInt(db.millers.length)})` },
                { key: 'rates', label: `খাতভিত্তিক দর ও আয়কর (${formatBnInt(db.rates.length)})` },
              ] as const
            ).map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => setMasterTab(m.key)}
                className={`min-h-[40px] rounded-xl px-3 py-1.5 text-xs font-bold border cursor-pointer ${
                  masterTab === m.key
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {masterTab === 'food' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const existing = editingFoodId
                    ? db.foodDealers.find((x) => x.id === editingFoodId)
                    : undefined;
                  onSaveFoodDealer(
                    {
                      ...newFood,
                      cardCount: parseNum(newFood.cardCount),
                      tcbCardCount: existing?.tcbCardCount,
                      totalQty: existing?.totalQty || 0,
                      poDate: existing?.poDate || '',
                      amount: existing?.amount || 0,
                      supervisorDesignation: existing?.supervisorDesignation || '',
                      supervisorMobile: existing?.supervisorMobile || '',
                    },
                    editingFoodId || undefined
                  );
                  setEditingFoodId(null);
                  setNewFood((p) => ({ ...p, dealerName: '', salesCenter: '', mobile: '' }));
                }}
                className="grid grid-cols-2 sm:grid-cols-6 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
              >
                <input
                  required
                  value={newFood.dealerName}
                  onChange={(e) => setNewFood((p) => ({ ...p, dealerName: e.target.value }))}
                  placeholder="ডিলারের নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <select
                  required
                  value={newFood.unionName}
                  onChange={(e) => setNewFood((p) => ({ ...p, unionName: e.target.value }))}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="">-- ইউনিয়ন বাছাই করুন --</option>
                  {Array.from(
                    new Set([...db.officer.unions, ...(newFood.unionName ? [newFood.unionName] : [])])
                  ).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <input
                  value={newFood.salesCenter}
                  onChange={(e) => setNewFood((p) => ({ ...p, salesCenter: e.target.value }))}
                  placeholder="বিক্রয় কেন্দ্র"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newFood.mobile}
                  onChange={(e) => setNewFood((p) => ({ ...p, mobile: e.target.value }))}
                  placeholder="মোবাইল"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="number"
                  value={newFood.cardCount}
                  onChange={(e) => setNewFood((p) => ({ ...p, cardCount: e.target.value }))}
                  placeholder="কার্ড সংখ্যা"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3 py-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> {editingFoodId ? 'আপডেট' : 'যোগ করুন'}
                  </button>
                  {editingFoodId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFoodId(null);
                        setNewFood((p) => ({ ...p, dealerName: '', salesCenter: '', mobile: '' }));
                      }}
                      className="rounded border border-slate-300 bg-white px-2 text-slate-600 cursor-pointer"
                      title="বাতিল"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-left">ইউনিয়ন</th>
                      <th className="py-2 px-3 text-left">ডিলারের নাম ও কেন্দ্র</th>
                      <th className="py-2 px-3 text-center">মোবাইল</th>
                      <th className="py-2 px-3 text-center">কার্ড</th>
                      <th className="py-2 px-3 text-right">চাল (মে.টন)</th>
                      <th className="py-2 px-3 text-center">কাজ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.foodDealers.map((d) => (
                      <tr key={d.id} className={editingFoodId === d.id ? 'bg-rose-50/50' : ''}>
                        <td className="py-2 px-3">{d.unionName}</td>
                        <td className="py-2 px-3 font-bold">
                          {d.dealerName}{' '}
                          <span className="font-normal text-slate-500">({d.salesCenter})</span>
                        </td>
                        <td className="py-2 px-3 text-center">{toBnDigits(d.mobile)}</td>
                        <td className="py-2 px-3 text-center">{formatBnInt(d.cardCount)}</td>
                        <td className="py-2 px-3 text-right font-bold">{formatBnQty(d.totalQty)}</td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFoodId(d.id);
                                setNewFood({
                                  dealerName: d.dealerName,
                                  fatherName: d.fatherName,
                                  nid: d.nid,
                                  mobile: d.mobile,
                                  unionName: d.unionName,
                                  salesCenter: d.salesCenter,
                                  cardCount: String(d.cardCount),
                                  bankName: d.bankName || 'সোনালী ব্যাংক পিএলসি',
                                  poNo: d.poNo || '',
                                  supervisorName: d.supervisorName || '',
                                });
                              }}
                              className="text-[#E2136E] hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="এডিট করুন"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingFoodId === d.id) setEditingFoodId(null);
                                onDeleteFoodDealer(d.id);
                              }}
                              className="text-rose-600 hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="মুছুন"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {masterTab === 'oms' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const existing = editingOmsId
                    ? db.omsDealers.find((x) => x.id === editingOmsId)
                    : undefined;
                  onSaveOMSDealer(
                    {
                      ...newOms,
                      cardCount: Math.max(0, Math.round(parseNum(newOms.cardCount))),
                      tcbCardCount: existing?.tcbCardCount,
                      fatherName: existing?.fatherName || '',
                      nid: existing?.nid || '',
                      poNo: existing?.poNo || '',
                      poDate: existing?.poDate || '',
                      amount: existing?.amount || 0,
                      supervisorName: existing?.supervisorName || '',
                      supervisorDesignation: existing?.supervisorDesignation || '',
                      supervisorMobile: existing?.supervisorMobile || '',
                    },
                    editingOmsId || undefined
                  );
                  setEditingOmsId(null);
                  setNewOms((p) => ({ ...p, dealerName: '', salesCenter: '', mobile: '', cardCount: '0' }));
                }}
                className="grid grid-cols-2 sm:grid-cols-7 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
              >
                <input
                  required
                  value={newOms.dealerName}
                  onChange={(e) => setNewOms((p) => ({ ...p, dealerName: e.target.value }))}
                  placeholder="ডিলারের নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <select
                  value={newOms.areaType}
                  onChange={(e) => {
                    const nextType = e.target.value as 'ইউনিয়ন' | 'পৌরসভা';
                    setNewOms((p) => ({
                      ...p,
                      areaType: nextType,
                      unionName:
                        nextType === 'ইউনিয়ন'
                          ? p.unionName || db.officer.unions[0] || ''
                          : p.unionName,
                    }));
                  }}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="পৌরসভা">পৌরসভা</option>
                  <option value="ইউনিয়ন">ইউনিয়ন</option>
                </select>
                {newOms.areaType === 'ইউনিয়ন' ? (
                  <select
                    value={newOms.unionName}
                    onChange={(e) => setNewOms((p) => ({ ...p, unionName: e.target.value }))}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  >
                    <option value="">-- ইউনিয়ন বাছাই করুন --</option>
                    {Array.from(
                      new Set([...db.officer.unions, ...(newOms.unionName ? [newOms.unionName] : [])])
                    ).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    value={newOms.municipality}
                    onChange={(e) => setNewOms((p) => ({ ...p, municipality: e.target.value }))}
                    placeholder="পৌরসভার নাম"
                    className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                  />
                )}
                <input
                  value={newOms.salesCenter}
                  onChange={(e) => setNewOms((p) => ({ ...p, salesCenter: e.target.value }))}
                  placeholder="বিক্রয় কেন্দ্র"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newOms.mobile}
                  onChange={(e) => setNewOms((p) => ({ ...p, mobile: e.target.value }))}
                  placeholder="মোবাইল"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="number"
                  min={0}
                  value={newOms.cardCount}
                  onChange={(e) => setNewOms((p) => ({ ...p, cardCount: e.target.value }))}
                  placeholder="কার্ড সংখ্যা"
                  title="মূল কার্ড সংখ্যা"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3 py-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> {editingOmsId ? 'আপডেট' : 'যোগ করুন'}
                  </button>
                  {editingOmsId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOmsId(null);
                        setNewOms((p) => ({ ...p, dealerName: '', salesCenter: '', mobile: '', cardCount: '0' }));
                      }}
                      className="rounded border border-slate-300 bg-white px-2 text-slate-600 cursor-pointer"
                      title="বাতিল"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-left">এলাকা</th>
                      <th className="py-2 px-3 text-left">ডিলারের নাম</th>
                      <th className="py-2 px-3 text-left">বিক্রয় কেন্দ্র</th>
                      <th className="py-2 px-3 text-center">মূল কার্ড</th>
                      <th className="py-2 px-3 text-center">মোবাইল</th>
                      <th className="py-2 px-3 text-center">কাজ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.omsDealers.map((d) => (
                      <tr key={d.id} className={editingOmsId === d.id ? 'bg-rose-50/50' : ''}>
                        <td className="py-2 px-3">
                          {d.areaType} ({d.areaType === 'পৌরসভা' ? d.municipality : d.unionName})
                        </td>
                        <td className="py-2 px-3 font-bold">{d.dealerName}</td>
                        <td className="py-2 px-3">{d.salesCenter}</td>
                        <td className="py-2 px-3 text-center font-semibold">{formatBnInt(d.cardCount || 0)}</td>
                        <td className="py-2 px-3 text-center">{toBnDigits(d.mobile)}</td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOmsId(d.id);
                                setNewOms({
                                  dealerName: d.dealerName,
                                  mobile: d.mobile,
                                  areaType: d.areaType,
                                  unionName: d.unionName,
                                  municipality: d.municipality,
                                  salesCenter: d.salesCenter,
                                  cardCount: String(d.cardCount || 0),
                                  bankName: d.bankName || 'সোনালী ব্যাংক পিএলসি',
                                });
                              }}
                              className="text-[#E2136E] hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="এডিট করুন"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingOmsId === d.id) setEditingOmsId(null);
                                onDeleteOMSDealer(d.id);
                              }}
                              className="text-rose-600 hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="মুছুন"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {masterTab === 'tcb' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-violet-50/70 border border-violet-200 rounded-xl p-3">
                <div>
                  <div className="font-bold text-slate-900">
                    ওএমএস (টিসিবি) কার্ড সংখ্যা সেট করুন — প্রতি কার্ডে ৫ কেজি (০.০০৫ মে.টন) হারে হিসাব
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    এই কার্ড সংখ্যা কেবলমাত্র «ওএমএস টিসিবি» খাতের জন্য প্রযোজ্য; খাদ্য বান্ধব ডিলারের ৩০ কেজি কার্ড সংখ্যার ওপর কোনো প্রভাব ফেলবে না।
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!onUpdateDealerTcbCards) return;
                    const updates: Array<{ kind: 'food' | 'oms'; id: string; tcbCardCount: number }> = [
                      ...db.omsDealers.map((d) => {
                        const raw = tcbDrafts[`oms:${d.id}`];
                        const val =
                          raw !== undefined ? Math.max(0, Math.round(parseNum(raw))) : Math.max(0, d.tcbCardCount || 0);
                        return { kind: 'oms' as const, id: d.id, tcbCardCount: val };
                      }),
                      ...db.foodDealers.map((d) => {
                        const raw = tcbDrafts[`food:${d.id}`];
                        const val =
                          raw !== undefined ? Math.max(0, Math.round(parseNum(raw))) : Math.max(0, d.tcbCardCount || 0);
                        return { kind: 'food' as const, id: d.id, tcbCardCount: val };
                      }),
                    ];
                    onUpdateDealerTcbCards(updates);
                    setFeedback({ ok: true, text: 'টিসিবি কার্ড সংখ্যা সফলভাবে সংরক্ষিত হয়েছে।' });
                  }}
                  className="min-h-[38px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-4 py-1.5 cursor-pointer"
                >
                  টিসিবি কার্ড সংরক্ষণ করুন
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-left">ধরন</th>
                      <th className="py-2 px-3 text-left">ইউনিয়ন / পৌরসভা</th>
                      <th className="py-2 px-3 text-left">ডিলারের নাম ও বিক্রয় কেন্দ্র</th>
                      <th className="py-2 px-3 text-center w-36">টিসিবি কার্ড সংখ্যা</th>
                      <th className="py-2 px-3 text-right">৫ কেজি হারে চাল (মে.টন)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {[
                      ...db.omsDealers.map((d) => ({
                        key: `oms:${d.id}`,
                        kindLabel: 'ওএমএস',
                        area: d.areaType === 'পৌরসভা' ? d.municipality : d.unionName,
                        dealerName: d.dealerName,
                        salesCenter: d.salesCenter,
                        savedCards: Math.max(0, d.tcbCardCount || 0),
                      })),
                      ...db.foodDealers.map((d) => ({
                        key: `food:${d.id}`,
                        kindLabel: 'খাদ্য বান্ধব',
                        area: d.unionName,
                        dealerName: d.dealerName,
                        salesCenter: d.salesCenter,
                        savedCards: Math.max(0, d.tcbCardCount || 0),
                      })),
                    ].map((row) => {
                      const raw = tcbDrafts[row.key];
                      const cardsVal =
                        raw !== undefined
                          ? Math.max(0, Math.round(parseNum(raw)))
                          : row.savedCards;
                      const riceMt = Math.round(cardsVal * 0.005 * 1000) / 1000;
                      return (
                        <tr key={row.key}>
                          <td className="py-2 px-3">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                row.kindLabel === 'খাদ্য বান্ধব'
                                  ? 'bg-rose-50 text-[#E2136E] border border-rose-200'
                                  : 'bg-sky-50 text-sky-700 border border-sky-200'
                              }`}
                            >
                              {row.kindLabel}
                            </span>
                          </td>
                          <td className="py-2 px-3">{row.area || '—'}</td>
                          <td className="py-2 px-3 font-bold">
                            {row.dealerName}{' '}
                            {row.salesCenter && (
                              <span className="font-normal text-slate-500">({row.salesCenter})</span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-center">
                            <input
                              type="number"
                              min="0"
                              value={raw !== undefined ? raw : String(row.savedCards)}
                              onChange={(e) =>
                                setTcbDrafts((prev) => ({
                                  ...prev,
                                  [row.key]: e.target.value,
                                }))
                              }
                              className="w-28 rounded border border-slate-300 bg-white px-2.5 py-1 text-center font-bold"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-slate-900">
                            {formatBnQty(riceMt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {masterTab === 'chairmen' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveChairman(newChairman, editingChairmanId || undefined);
                  setEditingChairmanId(null);
                  setNewChairman((p) => ({ ...p, chairmanName: '', mobile: '', supervisorName: '' }));
                }}
                className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
              >
                <select
                  required
                  value={newChairman.unionName}
                  onChange={(e) => setNewChairman((p) => ({ ...p, unionName: e.target.value }))}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="">-- ইউনিয়ন বাছাই করুন --</option>
                  {Array.from(
                    new Set([
                      ...db.officer.unions,
                      ...(newChairman.unionName ? [newChairman.unionName] : []),
                    ])
                  ).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <input
                  required
                  value={newChairman.chairmanName}
                  onChange={(e) => setNewChairman((p) => ({ ...p, chairmanName: e.target.value }))}
                  placeholder="চেয়ারম্যানের নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newChairman.mobile}
                  onChange={(e) => setNewChairman((p) => ({ ...p, mobile: e.target.value }))}
                  placeholder="মোবাইল"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newChairman.supervisorName}
                  onChange={(e) => setNewChairman((p) => ({ ...p, supervisorName: e.target.value }))}
                  placeholder="তদারকি কর্মকর্তা"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3 py-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> {editingChairmanId ? 'আপডেট' : 'যোগ করুন'}
                  </button>
                  {editingChairmanId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingChairmanId(null);
                        setNewChairman((p) => ({ ...p, chairmanName: '', mobile: '', supervisorName: '' }));
                      }}
                      className="rounded border border-slate-300 bg-white px-2 text-slate-600 cursor-pointer"
                      title="বাতিল"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-left">ইউনিয়ন</th>
                      <th className="py-2 px-3 text-left">চেয়ারম্যান / প্রাপক</th>
                      <th className="py-2 px-3 text-center">মোবাইল</th>
                      <th className="py-2 px-3 text-left">তদারকি কর্মকর্তা</th>
                      <th className="py-2 px-3 text-center">কাজ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.chairmen.map((c) => (
                      <tr key={c.id} className={editingChairmanId === c.id ? 'bg-rose-50/50' : ''}>
                        <td className="py-2 px-3">{c.unionName}</td>
                        <td className="py-2 px-3 font-bold">{c.chairmanName}</td>
                        <td className="py-2 px-3 text-center">{toBnDigits(c.mobile)}</td>
                        <td className="py-2 px-3">{c.supervisorName}</td>
                        <td className="py-2 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingChairmanId(c.id);
                                setNewChairman({
                                  unionName: c.unionName,
                                  chairmanName: c.chairmanName,
                                  mobile: c.mobile,
                                  supervisorName: c.supervisorName,
                                  supervisorMobile: c.supervisorMobile,
                                });
                              }}
                              className="text-[#E2136E] hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="এডিট করুন"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (editingChairmanId === c.id) setEditingChairmanId(null);
                                onDeleteChairman(c.id);
                              }}
                              className="text-rose-600 hover:bg-rose-50 rounded p-1 cursor-pointer"
                              title="মুছুন"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {masterTab === 'fire' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  onSaveFireService(
                    {
                      officeName: newFire.officeName,
                      divisionName: newFire.divisionName,
                      riceRate: parseNum(newFire.riceRate),
                      wheatRate: parseNum(newFire.wheatRate),
                    },
                    editingFireId || undefined
                  );
                  setEditingFireId(null);
                  setNewFire((p) => ({ ...p, officeName: '' }));
                }}
                className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
              >
                <input
                  required
                  value={newFire.officeName}
                  onChange={(e) => setNewFire((p) => ({ ...p, officeName: e.target.value }))}
                  placeholder="ফায়ার সার্ভিস স্টেশন নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newFire.divisionName}
                  onChange={(e) => setNewFire((p) => ({ ...p, divisionName: e.target.value }))}
                  placeholder="বিভাগ"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="number"
                  value={newFire.riceRate}
                  onChange={(e) => setNewFire((p) => ({ ...p, riceRate: e.target.value }))}
                  placeholder="চাল দর"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  type="number"
                  value={newFire.wheatRate}
                  onChange={(e) => setNewFire((p) => ({ ...p, wheatRate: e.target.value }))}
                  placeholder="গম দর"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3 py-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> {editingFireId ? 'আপডেট' : 'যোগ করুন'}
                  </button>
                  {editingFireId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFireId(null);
                        setNewFire((p) => ({ ...p, officeName: '' }));
                      }}
                      className="rounded border border-slate-300 bg-white px-2 text-slate-600 cursor-pointer"
                      title="বাতিল"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              <table className="w-full border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                    <th className="py-2 px-3 text-left">প্রতিষ্ঠান</th>
                    <th className="py-2 px-3 text-left">বিভাগ</th>
                    <th className="py-2 px-3 text-right">চাল দর (৳/মে.টন)</th>
                    <th className="py-2 px-3 text-right">গম দর (৳/মে.টন)</th>
                    <th className="py-2 px-3 text-center">কাজ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {db.fireServices.map((f) => (
                    <tr key={f.id} className={editingFireId === f.id ? 'bg-rose-50/50' : ''}>
                      <td className="py-2 px-3 font-bold">{f.officeName}</td>
                      <td className="py-2 px-3">{f.divisionName}</td>
                      <td className="py-2 px-3 text-right">{formatBnMoney(f.riceRate)}</td>
                      <td className="py-2 px-3 text-right">{formatBnMoney(f.wheatRate)}</td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingFireId(f.id);
                              setNewFire({
                                officeName: f.officeName,
                                divisionName: f.divisionName,
                                riceRate: String(f.riceRate),
                                wheatRate: String(f.wheatRate),
                              });
                            }}
                            className="text-[#E2136E] hover:bg-rose-50 rounded p-1 cursor-pointer"
                            title="এডিট করুন"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (editingFireId === f.id) setEditingFireId(null);
                              onDeleteFireService(f.id);
                            }}
                            className="text-rose-600 hover:bg-rose-50 rounded p-1 cursor-pointer"
                            title="মুছুন"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {masterTab === 'millers' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 px-3 py-2 text-[11px] text-emerald-950 font-semibold">
                কার্নেল বরাদ্দের উপবরাদ্দ ও ডিও ইস্যুর সময় নিচের তালিকা থেকে মিলার / মিল / মালিক / প্রতিনিধি প্রদর্শিত হবে। কোনো টাকা বা চালানের প্রয়োজন হবে না।
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newMiller.millerName.trim() && !newMiller.millName.trim()) {
                    setFeedback({ ok: false, text: 'মিলার বা মিলের নাম লিখুন।' });
                    return;
                  }
                  onSaveMiller(
                    {
                      millerName: newMiller.millerName.trim() || newMiller.millName.trim(),
                      millName: newMiller.millName.trim() || newMiller.millerName.trim(),
                      ownerName: newMiller.ownerName.trim(),
                      representativeName: newMiller.representativeName.trim(),
                      recipientRole: newMiller.recipientRole,
                      mobile: newMiller.mobile.trim(),
                      unionName: newMiller.unionName.trim(),
                      address: newMiller.address.trim(),
                      licenseNo: newMiller.licenseNo.trim(),
                    },
                    editingMillerId || undefined
                  );
                  setFeedback({
                    ok: true,
                    text: editingMillerId ? 'মিলার তথ্য আপডেট হয়েছে।' : 'নতুন মিলার তালিকাভুক্ত হয়েছে।',
                  });
                  setEditingMillerId(null);
                  setNewMiller((p) => ({
                    ...p,
                    millerName: '',
                    millName: '',
                    ownerName: '',
                    representativeName: '',
                    mobile: '',
                    address: '',
                    licenseNo: '',
                  }));
                }}
                className="grid grid-cols-2 sm:grid-cols-5 gap-2 bg-slate-50 p-3 rounded-xl border border-slate-200"
              >
                <input
                  value={newMiller.millName}
                  onChange={(e) => setNewMiller((p) => ({ ...p, millName: e.target.value }))}
                  placeholder="মিলের নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newMiller.millerName}
                  onChange={(e) => setNewMiller((p) => ({ ...p, millerName: e.target.value }))}
                  placeholder="মিলারের নাম *"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newMiller.ownerName}
                  onChange={(e) => setNewMiller((p) => ({ ...p, ownerName: e.target.value }))}
                  placeholder="মিল মালিকের নাম"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newMiller.representativeName}
                  onChange={(e) => setNewMiller((p) => ({ ...p, representativeName: e.target.value }))}
                  placeholder="প্রতিনিধির নাম"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <select
                  value={newMiller.recipientRole}
                  onChange={(e) =>
                    setNewMiller((p) => ({ ...p, recipientRole: e.target.value as MillerRecipientRole }))
                  }
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                  title="ডিও তে যে নাম ডিফল্ট হিসেবে দেখাবে"
                >
                  <option value="mill">ডিও নাম: মিলের নাম</option>
                  <option value="miller">ডিও নাম: মিলারের নাম</option>
                  <option value="owner">ডিও নাম: মিল মালিক</option>
                  <option value="representative">ডিও নাম: প্রতিনিধি</option>
                </select>
                <input
                  value={newMiller.mobile}
                  onChange={(e) => setNewMiller((p) => ({ ...p, mobile: e.target.value }))}
                  placeholder="মোবাইল"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <select
                  value={newMiller.unionName}
                  onChange={(e) => setNewMiller((p) => ({ ...p, unionName: e.target.value }))}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="">-- ইউনিয়ন / এলাকা --</option>
                  {Array.from(
                    new Set([...db.officer.unions, ...(newMiller.unionName ? [newMiller.unionName] : [])])
                  ).map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
                <input
                  value={newMiller.address}
                  onChange={(e) => setNewMiller((p) => ({ ...p, address: e.target.value }))}
                  placeholder="ঠিকানা"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <input
                  value={newMiller.licenseNo}
                  onChange={(e) => setNewMiller((p) => ({ ...p, licenseNo: e.target.value }))}
                  placeholder="লাইসেন্স / রেজিঃ নং"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1.5"
                />
                <div className="flex gap-1">
                  <button
                    type="submit"
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3 py-1.5 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" /> {editingMillerId ? 'আপডেট' : 'যোগ করুন'}
                  </button>
                  {editingMillerId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMillerId(null);
                        setNewMiller((p) => ({
                          ...p,
                          millerName: '',
                          millName: '',
                          ownerName: '',
                          representativeName: '',
                          mobile: '',
                          address: '',
                          licenseNo: '',
                        }));
                      }}
                      className="rounded border border-slate-300 bg-white px-2 text-slate-600 cursor-pointer"
                      title="বাতিল"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse tabular-nums">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                      <th className="py-2 px-3 text-left">মিল ও মিলার</th>
                      <th className="py-2 px-3 text-left">মালিক / প্রতিনিধি</th>
                      <th className="py-2 px-3 text-center">ডিফল্ট প্রাপক</th>
                      <th className="py-2 px-3 text-left">এলাকা ও ঠিকানা</th>
                      <th className="py-2 px-3 text-center">মোবাইল</th>
                      <th className="py-2 px-3 text-center">কাজ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {db.millers.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-6 text-center text-slate-500">
                          কোনো মিলার যুক্ত করা হয়নি। উপরের ফরম থেকে মিলার ও মিলের নাম যোগ করুন।
                        </td>
                      </tr>
                    ) : (
                      db.millers.map((m) => (
                        <tr key={m.id} className={editingMillerId === m.id ? 'bg-rose-50/50' : ''}>
                          <td className="py-2 px-3">
                            <div className="font-bold text-slate-900">{m.millName || m.millerName}</div>
                            {m.millerName && m.millerName !== m.millName && (
                              <div className="text-[11px] text-slate-500">মিলার: {m.millerName}</div>
                            )}
                            {m.licenseNo && (
                              <div className="text-[10.5px] text-slate-500">লাইসেন্স: {toBnDigits(m.licenseNo)}</div>
                            )}
                          </td>
                          <td className="py-2 px-3 text-[11px]">
                            {m.ownerName && <div>মালিক: {m.ownerName}</div>}
                            {m.representativeName && <div>প্রতিনিধি: {m.representativeName}</div>}
                            {!m.ownerName && !m.representativeName && <span className="text-slate-400">—</span>}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <span className="inline-block rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-900">
                              {m.recipientRole === 'miller'
                                ? 'মিলারের নাম'
                                : m.recipientRole === 'owner'
                                  ? 'মিল মালিক'
                                  : m.recipientRole === 'representative'
                                    ? 'প্রতিনিধি'
                                    : 'মিলের নাম'}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <div>{m.unionName || '—'}</div>
                            {m.address && <div className="text-[11px] text-slate-500">{m.address}</div>}
                          </td>
                          <td className="py-2 px-3 text-center">{m.mobile ? toBnDigits(m.mobile) : '—'}</td>
                          <td className="py-2 px-3 text-center whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingMillerId(m.id);
                                  setNewMiller({
                                    millerName: m.millerName,
                                    millName: m.millName,
                                    ownerName: m.ownerName || '',
                                    representativeName: m.representativeName || '',
                                    recipientRole: m.recipientRole || 'mill',
                                    mobile: m.mobile || '',
                                    unionName: m.unionName || '',
                                    address: m.address || '',
                                    licenseNo: m.licenseNo || '',
                                  });
                                }}
                                className="text-[#E2136E] hover:bg-rose-50 rounded p-1 cursor-pointer"
                                title="এডিট করুন"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (editingMillerId === m.id) setEditingMillerId(null);
                                  onDeleteMiller(m.id);
                                }}
                                className="text-rose-600 hover:bg-rose-50 rounded p-1 cursor-pointer"
                                title="মুছুন"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {masterTab === 'rates' && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
              <div className="font-bold text-slate-900">খাতভিত্তিক একক মূল্য (৳/মে.টন) ও আয়কর (৳/মে.টন)</div>
              <table className="w-full border-collapse tabular-nums">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 font-bold text-slate-700">
                    <th className="py-2 px-3 text-left">খাতের নাম</th>
                    <th className="py-2 px-3 text-right">একক মূল্য (৳/মে.টন)</th>
                    <th className="py-2 px-3 text-right">আয়কর (৳/মে.টন)</th>
                    <th className="py-2 px-3 text-center">সংরক্ষণ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {CATEGORIES.filter((c) => c.requiresChallan).map((meta) => {
                    const existing = db.rates.find((r) => r.category === meta.category);
                    const draft = rateEdits[meta.category] || {
                      unitPrice: String(existing?.unitPrice ?? 0),
                      taxRate: String(existing?.taxRate ?? 0),
                    };
                    return (
                      <tr key={meta.id}>
                        <td className="py-2 px-3 font-bold">{meta.category}</td>
                        <td className="py-1.5 px-3 text-right">
                          <input
                            type="number"
                            value={draft.unitPrice}
                            onChange={(e) =>
                              setRateEdits((p) => ({
                                ...p,
                                [meta.category]: { ...draft, unitPrice: e.target.value },
                              }))
                            }
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-bold"
                          />
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          <input
                            type="number"
                            value={draft.taxRate}
                            onChange={(e) =>
                              setRateEdits((p) => ({
                                ...p,
                                [meta.category]: { ...draft, taxRate: e.target.value },
                              }))
                            }
                            className="w-28 rounded border border-slate-300 px-2 py-1 text-right font-bold"
                          />
                        </td>
                        <td className="py-1.5 px-3 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              onSaveRate(
                                meta.category,
                                parseNum(draft.unitPrice),
                                parseNum(draft.taxRate)
                              );
                              setFeedback({ ok: true, text: `${meta.category} দর আপডেট হয়েছে।` });
                            }}
                            className="rounded bg-[#E2136E] hover:bg-[#B80D58] text-white px-3 py-1 text-[11px] font-bold cursor-pointer"
                          >
                            সেভ
                          </button>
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

      {/* TAB 5: ANDROID APK & SOURCE */}
      {activeTab === 'android' && (() => {
        const inIframe = isInEmbeddedIframe();
        const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
        const serverBase = apiBaseOrigin || currentOrigin;
        const directSourceZipUrl = `${apiBaseOrigin}/api/download-source-zip?scope=full`;
        const directWebZipUrl = `${apiBaseOrigin}/api/download-source-zip?scope=web`;
        const fullSourceZipUrl = `${serverBase}/api/download-source-zip?scope=full`;
        const directAndroidZipUrl = `${apiBaseOrigin}/api/build-android-project?appName=${encodeURIComponent(
          apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName
        )}&packageName=${encodeURIComponent(
          apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName
        )}&targetUrl=${encodeURIComponent(DEFAULT_ANDROID_CONFIG.targetUrl)}`;
        const fullAndroidZipUrl = `${serverBase}/api/build-android-project?appName=${encodeURIComponent(
          apkAppName.trim() || DEFAULT_ANDROID_CONFIG.appName
        )}&packageName=${encodeURIComponent(
          apkPackage.trim() || DEFAULT_ANDROID_CONFIG.packageName
        )}&targetUrl=${encodeURIComponent(DEFAULT_ANDROID_CONFIG.targetUrl)}`;

        const copyDirectLink = async (urlToCopy: string, label: string) => {
          try {
            if (navigator.clipboard && window.isSecureContext) {
              await navigator.clipboard.writeText(urlToCopy);
            } else {
              const ta = document.createElement('textarea');
              ta.value = urlToCopy;
              ta.style.position = 'fixed';
              ta.style.left = '-9999px';
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
            }
            setZipDownloadStatus({
              ok: true,
              text: `${label} কপি হয়েছে! এখন Chrome-এর নতুন ট্যাবের Address Bar-এ Paste করে Enter চাপলেই ডাউনলোড হয়ে Files-এ সেভ হবে।`,
              directUrl: urlToCopy,
              fileName: 'khaddo-boraddo-source-code.zip',
            });
          } catch {
            setZipDownloadStatus({
              ok: false,
              text: `লিংক কপি করা যায়নি। নিচের লিংকটি ব্যবহার করুন: ${urlToCopy}`,
              directUrl: urlToCopy,
              fileName: 'khaddo-boraddo-source-code.zip',
            });
          }
        };

        return (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 text-xs">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              সম্পূর্ণ অ্যাপ সোর্স কোড ও অ্যান্ড্রয়েড APK
            </h3>
            <p className="text-slate-600 mt-0.5">
              সহজে অ্যাপ আপডেট করার জন্য সম্পূর্ণ সোর্স কোড (.zip), শুধু ওয়েব সোর্স (.zip) অথবা GitHub Actions-সহ Android APK প্রজেক্ট ডাউনলোড করতে পারেন। আপনার সংযুক্ত Google Sheet ID, টেমপ্লেট ও স্বাক্ষর স্বয়ংক্রিয়ভাবে APK-এর ভিতরে যুক্ত হবে।
            </p>
          </div>

          {inIframe && typeof window !== 'undefined' && (
            <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-3.5 text-rose-950 space-y-2">
              <div className="font-extrabold text-xs sm:text-sm">
                ⚠️ আপনি AI Studio প্রিভিউ ফ্রেমের ভিতর থেকে ব্যবহার করছেন — এখানে Chrome ডাউনলোড ফাইল ব্লক করে দিতে পারে!
              </div>
              <p className="text-[11px] leading-relaxed text-rose-900">
                ডাউনলোড করতে নিচের <strong>«Chrome-এ নতুন ট্যাবে অ্যাপ খুলুন»</strong> বাটনে ট্যাপ করে মূল ব্রাউজারে অ্যাপটি খুলুন, অথবা ডাউনলোড লিংক কপি করে Chrome-এর নতুন ট্যাবে Paste করুন।
              </p>
              <div className="flex flex-wrap gap-2">
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>Chrome-এ নতুন ট্যাবে অ্যাপ খুলুন</span>
                </a>
                <button
                  type="button"
                  onClick={() => void copyDirectLink(fullSourceZipUrl, 'সোর্স কোড ZIP লিংক')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-950 cursor-pointer"
                >
                  <span>সোর্স ZIP লিংক কপি</span>
                </button>
                <button
                  type="button"
                  onClick={() => void copyDirectLink(fullAndroidZipUrl, 'APK প্রজেক্ট ZIP লিংক')}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-rose-950 cursor-pointer"
                >
                  <span>APK ZIP লিংক কপি</span>
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">অ্যান্ড্রয়েড অ্যাপের নাম</label>
              <input
                type="text"
                value={apkAppName}
                onChange={(e) => setApkAppName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Package ID</label>
              <input
                type="text"
                value={apkPackage}
                onChange={(e) => setApkPackage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              disabled={sourceZipDownloading}
              onClick={() => void handleDownloadSourceZip('full')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-4 py-2 font-bold text-white cursor-pointer"
            >
              <Download className="h-4 w-4" />
              <span>{sourceZipDownloading ? 'তৈরি হচ্ছে...' : 'সম্পূর্ণ সোর্স কোড (.zip)'}</span>
            </button>

            <button
              type="button"
              disabled={sourceZipDownloading}
              onClick={() => void handleDownloadSourceZip('web')}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-4 py-2 font-bold text-emerald-950 cursor-pointer"
            >
              <Download className="h-4 w-4 text-emerald-700" />
              <span>শুধু ওয়েব সোর্স (.zip)</span>
            </button>

            {inIframe ? (
              <a
                href={directAndroidZipUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() =>
                  setZipDownloadStatus({
                    ok: true,
                    text: 'নতুন ট্যাবে Android APK ZIP ডাউনলোড খোলা হয়েছে। Chrome-এ ফাইল না এলে উপরের «Chrome-এ নতুন ট্যাবে অ্যাপ খুলুন» বা «APK ZIP লিংক কপি» ব্যবহার করুন।',
                    directUrl: directAndroidZipUrl,
                    fileName: 'khaddo-boraddo-android-apk.zip',
                  })
                }
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white"
              >
                <BookOpen className="h-4 w-4" />
                <span>অ্যান্ড্রয়েড APK প্রজেক্ট (.zip)</span>
              </a>
            ) : (
              <button
                type="button"
                disabled={apkDownloading}
                onClick={() => void handleDownloadAndroidZip()}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-50 px-4 py-2 font-bold text-white cursor-pointer"
              >
                <BookOpen className="h-4 w-4" />
                <span>{apkDownloading ? 'প্রজেক্ট তৈরি হচ্ছে...' : 'অ্যান্ড্রয়েড APK প্রজেক্ট (.zip)'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setSourceModalScope('web');
                setShowSourceModal(true);
              }}
              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 font-bold text-white cursor-pointer"
            >
              <FileCode2 className="h-4 w-4 text-rose-400" />
              <span>সব ফাইল দেখুন ও কপি করুন</span>
            </button>

            {inIframe && (
              <>
                <a
                  href={directSourceZipUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 font-bold text-slate-900"
                >
                  <ExternalLink className="h-4 w-4 text-[#E2136E]" />
                  <span>নতুন ট্যাবে সম্পূর্ণ ZIP</span>
                </a>
                <a
                  href={directWebZipUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 font-bold text-slate-900"
                >
                  <ExternalLink className="h-4 w-4 text-emerald-700" />
                  <span>নতুন ট্যাবে ওয়েব ZIP</span>
                </a>
              </>
            )}

            {isAndroidWebViewOrigin() && hasOpenExternalBrowserBridge() && (
              <button
                type="button"
                onClick={() =>
                  openExternalBrowserIfAndroid(`${LIVE_PWA_APP_URL}/api/download-source-zip`)
                }
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 px-4 py-2 font-bold text-slate-900 cursor-pointer"
              >
                <Download className="h-4 w-4 text-[#E2136E]" />
                <span>Chrome দিয়ে ডাউনলোড</span>
              </button>
            )}
          </div>

          {zipDownloadStatus && (
            <div
              className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                zipDownloadStatus.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              <span>{zipDownloadStatus.text}</span>
              {zipDownloadStatus.directUrl && (
                <a
                  href={zipDownloadStatus.directUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 px-2.5 py-1 text-[11px] font-extrabold text-[#E2136E] hover:bg-rose-50"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  <span>নতুন ট্যাবে ডাউনলোড খুলুন</span>
                </a>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="font-extrabold text-emerald-950 text-xs sm:text-sm">
                  APK থেকে AI স্ক্যান ও এন্ট্রি-ইউজার সার্ভার সংযোগ
                </div>
                <p className="text-[11px] text-slate-700 mt-0.5 leading-relaxed">
                  মূল অ্যাপে <strong>Share App («Anyone with link»)</strong> চালু থাকলে নিচের ঘর <strong>খালি রাখলেই</strong> ডিফল্ট পাবলিক সার্ভার ({LIVE_PWA_APP_URL}) স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে। (এখানে <code className="font-mono">aistudio.google.com/apps/...</code> পেস্ট করলেও স্বয়ংক্রিয়ভাবে সঠিক সার্ভার লিংকে রূপান্তর হবে।)
                </p>
              </div>
              {isAndroidWebViewOrigin() && (
                <span
                  className={`rounded-lg border px-2 py-1 text-[10.5px] font-extrabold shrink-0 ${
                    getAndroidNativeBridgeVersion() >= 2
                      ? 'border-emerald-300 bg-white text-emerald-900'
                      : 'border-amber-300 bg-amber-50 text-amber-900'
                  }`}
                >
                  {getAndroidNativeBridgeVersion() >= 2
                    ? `APK ব্রিজ: v${getAndroidNativeBridgeVersion()} (হালনাগাদ)`
                    : 'APK ব্রিজ: v1 (নতুন APK ইনস্টল প্রয়োজন)'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                value={apkServerUrlInput}
                onChange={(e) => setApkServerUrlInput(e.target.value)}
                placeholder={LIVE_PWA_APP_URL}
                className="flex-1 min-w-[220px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono"
              />
              <button
                type="button"
                onClick={() => {
                  const norm = normalizeAiServerOverrideUrl(apkServerUrlInput);
                  try {
                    if (!norm.valid) {
                      setApkServerTestMsg({
                        ok: false,
                        text: 'অবৈধ URL — অবশ্যই https:// দিয়ে শুরু হতে হবে।',
                      });
                      return;
                    }
                    if (!norm.url || norm.normalizedFromAiStudio) {
                      window.localStorage.removeItem('khaddo_ai_server_url');
                      setApkServerUrlInput('');
                      setApkServerTestMsg({
                        ok: true,
                        text: norm.normalizedFromAiStudio
                          ? 'AI Studio ওয়েব লিংকটির বদলে সঠিক পাবলিক সার্ভার (ডিফল্ট) স্বয়ংক্রিয়ভাবে সেট করা হয়েছে।'
                          : 'ডিফল্ট Shared App সার্ভার পুনর্বহাল হয়েছে।',
                      });
                    } else {
                      window.localStorage.setItem('khaddo_ai_server_url', norm.url);
                      setApkServerUrlInput(norm.url);
                      setApkServerTestMsg({
                        ok: true,
                        text: 'APK সার্ভার লিংক সংরক্ষণ করা হয়েছে।',
                      });
                    }
                  } catch {
                    setApkServerTestMsg({ ok: false, text: 'সেভ করা যায়নি।' });
                  }
                }}
                className="min-h-[38px] rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                সেভ করুন
              </button>
              <button
                type="button"
                onClick={() => {
                  try {
                    window.localStorage.removeItem('khaddo_ai_server_url');
                  } catch {
                    // ignore
                  }
                  setApkServerUrlInput('');
                  setApkServerTestMsg({
                    ok: true,
                    text: 'ডিফল্ট পাবলিক সার্ভার রিসেট হয়েছে। এখন সংযোগ পরীক্ষা করুন।',
                  });
                }}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                ডিফল্ট
              </button>
              <button
                type="button"
                disabled={apkServerTestBusy}
                onClick={() => {
                  void (async () => {
                    setApkServerTestBusy(true);
                    setApkServerTestMsg(null);
                    const norm = normalizeAiServerOverrideUrl(apkServerUrlInput);
                    if (norm.normalizedFromAiStudio) {
                      try {
                        window.localStorage.removeItem('khaddo_ai_server_url');
                      } catch {
                        // ignore
                      }
                      setApkServerUrlInput('');
                    }
                    const base =
                      (norm.valid && norm.url ? norm.url : '') ||
                      getApiBaseOrigin() ||
                      LIVE_PWA_APP_URL;
                    const probeUrl = `${base}/api/collab/status`;
                    try {
                      let status = 0;
                      let text = '';
                      let nativeErr = '';
                      const bridgeVer = isAndroidWebViewOrigin()
                        ? getAndroidNativeBridgeVersion()
                        : 0;
                      if (isAndroidWebViewOrigin() && hasAndroidNativeHttpBridge()) {
                        const nr = await callAndroidNativeHttp('GET', probeUrl);
                        status = nr.status;
                        text = nr.text;
                        nativeErr = nr.error || '';
                      } else {
                        try {
                          const r = await fetch(probeUrl, { cache: 'no-store' });
                          status = r.status;
                          text = await r.text();
                        } catch {
                          // ignore
                        }
                      }
                      if (text.trim().startsWith('<')) {
                        setApkServerTestMsg({
                          ok: false,
                          text:
                            bridgeVer > 0 && bridgeVer < 2
                              ? 'আপনার ফোনে পুরনো APK (Bridge v1) ইনস্টল আছে। AI Studio প্রিভিউ অ্যাপ থেকে GitHub-এ কোড পুশ করে নতুন APK (v2) ইনস্টল করুন।'
                              : 'সার্ভার থেকে Sign-in/Cookie-check পেজ এসেছে — AI Studio Share App ("Anyone with link") চালু রাখুন।',
                        });
                      } else if (status >= 200 && status < 300) {
                        const parsed = JSON.parse(text) as { ok?: boolean };
                        setApkServerTestMsg(
                          parsed.ok
                            ? { ok: true, text: 'সার্ভার সংযোগ সফল! এই APK থেকে AI স্ক্যান ও লগইন সচল আছে।' }
                            : { ok: false, text: 'সার্ভার সাড়া দিয়েছে কিন্তু API সক্রিয় নয়।' }
                        );
                      } else if (status === 401 && bridgeVer > 0 && bridgeVer < 2) {
                        setApkServerTestMsg({
                          ok: false,
                          text: 'ফোনের APK-টি পুরনো ভার্সনের (Bridge v1)। AI Studio-তে মূল অ্যাপের সেটিংস > সোর্স কোড ও APK থেকে GitHub-এ কোড পুশ করে নতুন APK (v2) ইনস্টল করুন।',
                        });
                      } else {
                        let parsedError = '';
                        try {
                          const maybeJson = JSON.parse(text) as { error?: string };
                          if (maybeJson?.error) parsedError = maybeJson.error;
                        } catch {
                          // ignore
                        }
                        setApkServerTestMsg({
                          ok: false,
                          text:
                            parsedError ||
                            nativeErr ||
                            `সার্ভার সংযোগ ব্যর্থ (${status || 'Network'})।`,
                        });
                      }
                    } catch {
                      setApkServerTestMsg({
                        ok: false,
                        text: 'সার্ভারে পৌঁছানো যায়নি। ইন্টারনেট বা লিংক যাচাই করুন।',
                      });
                    } finally {
                      setApkServerTestBusy(false);
                    }
                  })();
                }}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-emerald-400 bg-white hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-950 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${apkServerTestBusy ? 'animate-spin' : ''}`} />
                <span>সংযোগ পরীক্ষা</span>
              </button>
            </div>
            {apkServerTestMsg && (
              <div
                className={`rounded-lg border px-3 py-1.5 text-[11px] font-bold ${
                  apkServerTestMsg.ok
                    ? 'border-emerald-300 bg-white text-emerald-900'
                    : 'border-rose-300 bg-rose-50 text-rose-900'
                }`}
              >
                {apkServerTestMsg.text}
              </div>
            )}
          </div>

          <div className="rounded-2xl border-2 border-indigo-200 bg-indigo-50/40 p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <FolderGit2 className="h-4 w-4 text-indigo-700" />
                  <span>১-ক্লিকে সরাসরি GitHub-এ কোড পুশ করুন (ZIP / Unzip ছাড়াই)</span>
                </h4>
                <p className="text-[11px] text-slate-700 mt-0.5">
                  ফোন বা কম্পিউটার থেকে Unzip না করেই সরাসরি GitHub রিপোজিটরিতে সম্পূর্ণ সোর্স কোড ও{' '}
                  <code className="font-mono font-bold">.github/workflows/build-apk.yml</code> আপলোড করুন।
                </p>
              </div>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=Khaddo+Boraddo+App+Sync"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-[11px] font-bold text-white shrink-0"
              >
                <ExternalLink className="h-3.5 w-3.5 text-amber-300" />
                <span>১ ক্লিকে GitHub Token তৈরি করুন</span>
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  GitHub রিপোজিটরি নাম বা লিংক
                </label>
                <input
                  type="text"
                  value={ghRepoInput}
                  onChange={(e) => setGhRepoInput(e.target.value)}
                  placeholder="khaddo-boraddo অথবা username/khaddo-boraddo"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-800 mb-1">Branch</label>
                <input
                  type="text"
                  value={ghBranchInput}
                  onChange={(e) => setGhBranchInput(e.target.value)}
                  placeholder="main"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  GitHub Personal Access Token (PAT)
                </label>
                <div className="relative">
                  <input
                    type={ghShowToken ? 'text' : 'password'}
                    value={ghTokenInput}
                    onChange={(e) => setGhTokenInput(e.target.value)}
                    placeholder="ghp_xxxxxxxxxxxxxxxxxxxx"
                    autoComplete="off"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-3 pr-10 py-2 font-mono text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setGhShowToken((v) => !v)}
                    className="absolute inset-y-0 right-0 px-2.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                    title={ghShowToken ? 'টোকেন লুকান' : 'টোকেন দেখুন'}
                  >
                    {ghShowToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-[10px] text-slate-500 mt-1">
                  টোকেনটি কোথাও সেভ করা হয় না — শুধু এই মুহূর্তে GitHub-এ ফাইল পুশ করতে ব্যবহৃত হয়।
                </p>
              </div>

              <div>
                <label className="block font-bold text-slate-800 mb-1">কমিট বার্তা (Commit Message)</label>
                <input
                  type="text"
                  value={ghCommitMessage}
                  onChange={(e) => setGhCommitMessage(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-slate-800">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="ghScope"
                  checked={ghScope === 'full'}
                  onChange={() => setGhScope('full')}
                  className="accent-indigo-700"
                />
                <span>সম্পূর্ণ কোড + Android APK ওয়ার্কফ্লো (সুপারিশকৃত)</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="radio"
                  name="ghScope"
                  checked={ghScope === 'web'}
                  onChange={() => setGhScope('web')}
                  className="accent-indigo-700"
                />
                <span>শুধু ওয়েব সোর্স কোড</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold text-slate-700">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ghAutoCreate}
                  onChange={(e) => setGhAutoCreate(e.target.checked)}
                  className="rounded accent-indigo-700"
                />
                <span>রিপোজিটরি না থাকলে স্বয়ংক্রিয়ভাবে তৈরি করো</span>
              </label>
              {ghAutoCreate && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ghPrivateRepo}
                    onChange={(e) => setGhPrivateRepo(e.target.checked)}
                    className="rounded accent-indigo-700"
                  />
                  <span>Private রিপোজিটরি (Public রাখলে GitHub Actions APK বিল্ড ফ্রি)</span>
                </label>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={ghPushing}
                onClick={() => void handlePushToGitHub()}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 px-5 py-2.5 text-xs font-extrabold text-white cursor-pointer shadow-sm"
              >
                {ghPushing ? (
                  <RefreshCw className="h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="h-4 w-4" />
                )}
                <span>{ghPushing ? 'GitHub-এ পুশ হচ্ছে...' : 'GitHub-এ কোড পুশ করুন'}</span>
              </button>

              {ghProgressText && (
                <span className="text-[11px] font-bold text-indigo-800">{ghProgressText}</span>
              )}
            </div>

            {ghPushError && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-900">
                {ghPushError}
              </div>
            )}

            {ghPushResult && (
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3.5 text-xs text-emerald-950 space-y-2">
                <div className="font-extrabold flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                  <span>
                    {ghPushResult.createdRepo
                      ? `নতুন রিপোজিটরি (${ghPushResult.owner}/${ghPushResult.repo}) তৈরি করে `
                      : ''}
                    সফলভাবে {toBnDigits(ghPushResult.filesUploaded)}টি ফাইল GitHub-এ পুশ করা হয়েছে!
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={ghPushResult.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-emerald-300 px-3 py-1.5 text-[11px] font-extrabold text-emerald-900 hover:bg-emerald-100"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>GitHub রিপোজিটরি দেখুন</span>
                  </a>
                  <a
                    href={ghPushResult.actionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#E2136E] px-3 py-1.5 text-[11px] font-extrabold text-white hover:bg-[#B80D58]"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Actions ট্যাবে APK বিল্ড দেখুন</span>
                  </a>
                  <a
                    href={ghPushResult.commitUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-slate-300 px-3 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <span className="font-mono">{ghPushResult.commitSha.slice(0, 7)}</span>
                    <span>কমিট দেখুন</span>
                  </a>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-indigo-200/80 bg-white/80 p-3 text-[11px] text-slate-700 space-y-1">
              <div className="font-extrabold text-indigo-950">কীভাবে ব্যবহার করবেন (৪টি সহজ ধাপ):</div>
              <ol className="list-decimal list-inside space-y-0.5 leading-relaxed">
                <li>
                  উপরের <strong>«১ ক্লিকে GitHub Token তৈরি করুন»</strong> বাটনে ট্যাপ করুন → GitHub-এ{' '}
                  <code className="font-mono font-bold">repo</code> ও{' '}
                  <code className="font-mono font-bold">workflow</code> আগে থেকেই টিক দেওয়া থাকবে → নিচে{' '}
                  <strong>Generate token</strong> চেপে টোকেন কপি করুন।
                </li>
                <li>
                  টোকেনটি উপরের <strong>PAT</strong> ঘরে পেস্ট করুন এবং রিপোজিটরির নাম দিন (যেমন:{' '}
                  <code className="font-mono font-bold">khaddo-boraddo</code> বা আপনার আগের{' '}
                  <code className="font-mono font-bold">username/repo</code>)।
                </li>
                <li>
                  <strong>«GitHub-এ কোড পুশ করুন»</strong> চাপুন — কোনো ZIP/Unzip ছাড়াই সব কোড, খাদ্যশস্য আইকন ও{' '}
                  <code className="font-mono font-bold">.github</code> ফোল্ডার উঠে যাবে (আগে ভুল করে আপলোড করা{' '}
                  <code className="font-mono font-bold">.zip</code> থাকলে সেটিও পরিষ্কার হবে)।
                </li>
                <li>
                  এরপর <strong>«Actions ট্যাবে APK বিল্ড দেখুন»</strong> খুললে ২–৩ মিনিটেই নতুন{' '}
                  <code className="font-mono font-bold">app-debug.apk</code> ডাউনলোড করতে পারবেন।
                </li>
              </ol>
            </div>
          </div>

          {/* DEDICATED ENTRY USER APP CODE, APK & GITHUB PUSH SECTION */}
          <div className="rounded-2xl border-2 border-emerald-400 bg-gradient-to-br from-emerald-50 via-white to-teal-50 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-emerald-700 text-white flex items-center justify-center shrink-0">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-sm sm:text-base font-extrabold text-emerald-950">
                      স্বতন্ত্র এন্ট্রি ইউজার অ্যাপ — আলাদা কোড, APK ও GitHub পুশ
                    </h4>
                    <span className="rounded-md bg-emerald-700 text-white px-2 py-0.5 text-[10px] font-mono font-bold">
                      {ENTRY_ANDROID_CONFIG.packageName}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-700 mt-1 leading-relaxed">
                    ৩ শাখার (উপজেলা, এলএসডি ও অর্থ) এন্ট্রি অপারেটরদের জন্য সম্পূর্ণ আলাদা APK ও GitHub রিপোজিটরি (<code className="font-mono font-bold">khaddo-boraddo-entry</code>)। আপনার ফোনে আগে থেকে ইনস্টল করা মূল অ্যাপ থেকে যে যে অ্যাক্সেস দেওয়া হবে, তা এই এন্ট্রি অ্যাপে স্বয়ংক্রিয়ভাবে চালু ও প্রদর্শিত হবে।
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setShowEntryApkExportModal(true)}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs sm:text-sm font-extrabold text-white cursor-pointer shadow-sm"
              >
                <Upload className="h-4 w-4" />
                <span>GitHub-এ এন্ট্রি অ্যাপ পুশ ও APK বানান</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSourceModalScope('entry-android');
                  setShowSourceModal(true);
                }}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <FileCode2 className="h-4 w-4 text-emerald-400" />
                <span>এন্ট্রি ইউজারের আলাদা কোড দেখুন ও কপি</span>
              </button>

              <a
                href={`${apiBaseOrigin}/api/entry-app/build-android-project?appName=${encodeURIComponent(
                  ENTRY_ANDROID_CONFIG.appName
                )}&packageName=${encodeURIComponent(ENTRY_ANDROID_CONFIG.packageName)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-400 bg-white hover:bg-emerald-50 px-3.5 py-2 text-xs font-extrabold text-emerald-950"
              >
                <Download className="h-4 w-4 text-emerald-700" />
                <span>এন্ট্রি APK প্রজেক্ট (.zip)</span>
              </a>

              <a
                href={`${apiBaseOrigin}/api/entry-app/download-source-zip?scope=full`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-slate-800"
              >
                <Download className="h-4 w-4" />
                <span>এন্ট্রি সোর্স (.zip)</span>
              </a>

              <a
                href={`${serverBase}/entry.html`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-3.5 py-2 text-xs font-bold text-indigo-950"
              >
                <ExternalLink className="h-4 w-4 text-indigo-700" />
                <span>এন্ট্রি অ্যাপ ওয়েব খুলুন (/entry.html)</span>
              </a>
            </div>
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-slate-800 space-y-1.5">
            <div className="font-extrabold text-amber-950">
              GitHub-এ বিল্ড এরর (✗) এড়িয়ে সঠিকভাবে APK বানানোর নিয়ম:
            </div>
            <ol className="list-decimal list-inside space-y-1 text-[11px] leading-relaxed text-slate-700">
              <li>
                আগের রিপোজিটরিতে পুরনো <code className="font-mono font-bold">.github/workflows/build-apk.yml</code> অথবা পুরনো <code className="font-mono font-bold">package.json</code> / <code className="font-mono font-bold">capacitor.config.json</code> থাকলে সরাসরি <code className="font-mono font-bold">.zip</code> আপলোড করলে GitHub পুরনো ওয়ার্কফ্লো ও ফাইল বদলায় না—ফলে বিল্ড ১৬–২০ সেকেন্ডেই ব্যর্থ হয়।
              </li>
              <li>
                <strong>সবচেয়ে সহজ সমাধান (১-ক্লিকে পুশ):</strong> উপরের <strong>«১-ক্লিকে সরাসরি GitHub-এ কোড পুশ করুন»</strong> সেকশনে আপনার রিপোজিটরির নাম (<code className="font-mono font-bold">username/repo</code>) ও <code className="font-mono font-bold">repo + workflow</code> পারমিশনসহ Token দিয়ে পুশ করুন। এতে সব পুরনো ফাইল পরিষ্কার হয়ে নতুন ওয়ার্কফ্লোসহ APK বিল্ড শুরু হবে।
              </li>
              <li>
                <strong>অথবা ম্যানুয়াল ZIP পদ্ধতি:</strong> ডাউনলোড করা <strong>«সম্পূর্ণ সোর্স কোড (.zip)»</strong> বা <strong>«অ্যান্ড্রয়েড APK প্রজেক্ট (.zip)»</strong> ফোনে/পিসিতে <strong>Unzip / Extract</strong> করুন, রিপোজিটরির পুরনো <code className="font-mono font-bold">package.json</code>, <code className="font-mono font-bold">capacitor.config.json</code>, <code className="font-mono font-bold">www</code> ও পুরনো <code className="font-mono font-bold">.zip</code> ডিলিট করুন এবং Unzip করা ফোল্ডারের সব ফাইল (<code className="font-mono font-bold">src</code>, <code className="font-mono font-bold">public</code>, <code className="font-mono font-bold">android</code>, <code className="font-mono font-bold">.github</code>, <code className="font-mono font-bold">package.json</code>) আপলোড করুন।
              </li>
              <li>
                সবশেষে GitHub-এর <strong>Actions</strong> ট্যাবে <strong>Build Android APK</strong> সম্পন্ন হলে <strong>Artifacts</strong> থেকে নতুন <code className="font-mono font-bold">app-debug.apk</code> ডাউনলোড করে ইনস্টল করুন।
              </li>
            </ol>
          </div>
        </div>
        );
      })()}

      {activeTab === 'admin' && (
        <AdminAccessPanel
          db={db}
          collabUser={collabUser}
          googleAccessToken={getGoogleAccessToken()}
          googleEmail={googleUser?.email || null}
          onAdminSessionChanged={onAdminSessionChanged}
        />
      )}

      <SourceCodeCopyModal
        isOpen={showSourceModal}
        onClose={() => setShowSourceModal(false)}
        apkAppName={apkAppName}
        apkPackageName={apkPackage}
        initialScope={sourceModalScope}
      />

      <EntryApkExportModal
        open={showEntryApkExportModal}
        onClose={() => setShowEntryApkExportModal(false)}
        onOpenCodeViewer={() => {
          setSourceModalScope('entry-android');
          setShowSourceModal(true);
        }}
      />
    </div>
  );
};
