import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Building2,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  CloudUpload,
  Coins,
  Eye,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderKanban,
  Hammer,
  HeartHandshake,
  Home,
  Landmark,
  Layers,
  Lock,
  LogIn,
  Mic,
  Receipt,
  RefreshCw,
  ScanText,
  Search,
  Settings,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
  Wand2,
  Warehouse,
  Wheat,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_BY_NAME,
  REPORT_TEMPLATE_CATALOG,
  type AllocationCategory,
  type RegisterId,
  type ReportTemplateId,
} from './types/allocation';
import type {
  CollabAuthUser,
  PendingEntrySubmission,
  RbacBranch,
} from './types/collab';
import { getPendingDORecipients } from './shared/allocReportEngine';
import {
  countAllocationDatabaseRecords,
  hasPopulatedAccountsData,
} from './shared/allocSheetsSync';
import { type VoiceCommandResult } from './shared/aiClient';
import {
  bnToEnDigits,
  formatBnQty,
  getEffectiveDefaultFy,
  listFiscalYearOptions,
  qtyToleranceByGrain,
  round3,
  roundByGrain,
  roundKernel,
  toBnDigits,
} from './shared/bnUtils';
import { ensureAccountsData, listAvailableFys } from './shared/accountsEngine';
import {
  adminLoginWithGoogleToken,
  fetchCollabMe,
  fetchCollabStatus,
  fetchSubmissions,
  getCollabAuthUser,
  logoutCollabSession,
  publishMasterRef,
  subscribeCollabSession,
} from './shared/collabClient';
import { getGoogleAccessToken } from './shared/googleAuth';
import { computeEnrichedProjects } from './shared/projectHelpers';
import {
  buildSharedMasterReferenceBundle,
  useAllocationStore,
} from './store/useAllocationStore';
import { AccountsWorkspaceView, type AccountsTabKey } from './components/AccountsWorkspaceView';
import {
  AiLetterAndOcrView,
  type ExternalAiStudioTrigger,
} from './components/AiLetterAndOcrView';
import { AndroidAuthBridgeScreen } from './components/AndroidAuthBridgeScreen';
import { AllocationSettingsView, type SettingsTabKey } from './components/AllocationSettingsView';
import { CategoryEntryView, type EntryStageKey } from './components/CategoryEntryView';
import { DOWorkspaceView, type DOTabKey } from './components/DOWorkspaceView';
import { DashboardView } from './components/DashboardView';
import { EntryUserLoginModal } from './components/EntryUserLoginModal';
import { EntryPortalShell } from './entry-app/EntryPortalShell';
import { enforceStrictUnsignedDb } from './entry-app/entryDbBuilder';
import { LsdWorkspaceView, type LsdTabKey } from './components/LsdWorkspaceView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useOnlineStatus } from './hooks/useOnlineStatus';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PendingApprovalQueueView } from './components/PendingApprovalQueueView';
import { PendingProjectsWorkspace } from './components/PendingProjectsWorkspace';
import { RegistersView } from './components/RegistersView';
import { ReportsView, type ReportSectionId } from './components/ReportsView';
import { SheetWriteConfirmModal } from './components/SheetWriteConfirmModal';
import { VoiceCommandModal } from './components/VoiceCommandModal';

type AppModuleMode = 'upazila' | 'lsd' | 'accounts';
type MainSection = 'entry' | 'do' | 'registers' | 'reports' | 'ai' | 'settings';
type TopStageKey = EntryStageKey | 'do';

const MODULE_THEMES: Record<
  AppModuleMode,
  {
    pageBg: string;
    watermarkStroke: string;
    headerGradient: string;
    waveDarkFill: string;
    subtitleText: string;
    accentText: string;
    softHover: string;
    canvasBorder: string;
    canvasShadow: string;
    mobileActiveBg: string;
    navDivider: string;
    themeColorHex: string;
    branchLabel: string;
  }
> = {
  // ১ম শাখা (উপজেলা): উজ্জ্বল ও গভীর রোজ-ম্যাজেন্টা
  upazila: {
    pageBg: 'bg-[#FAF6F8]',
    watermarkStroke: '#D81B60',
    headerGradient: 'from-[#D81B60] via-[#C2185B] to-[#9E0B4B]',
    waveDarkFill: '#880840',
    subtitleText: 'text-rose-100',
    accentText: 'text-[#C2185B]',
    softHover: 'hover:bg-rose-50',
    canvasBorder: 'border-rose-100/80',
    canvasShadow: 'shadow-[0_-6px_24px_rgba(216,27,96,0.08)]',
    mobileActiveBg: 'bg-white',
    navDivider: 'border-white/15',
    themeColorHex: '#C2185B',
    branchLabel: 'উপজেলা শাখা',
  },
  // ২য় শাখা (এলএসডি): ১মটির চেয়ে একটু লাইট, আই-সুদিং টিল-সীগ্রিন
  lsd: {
    pageBg: 'bg-[#F4FAF8]',
    watermarkStroke: '#19897B',
    headerGradient: 'from-[#22A394] via-[#1A8D7F] to-[#14766A]',
    waveDarkFill: '#0F5C53',
    subtitleText: 'text-teal-50',
    accentText: 'text-[#14766A]',
    softHover: 'hover:bg-teal-50',
    canvasBorder: 'border-teal-100/90',
    canvasShadow: 'shadow-[0_-6px_24px_rgba(26,141,127,0.08)]',
    mobileActiveBg: 'bg-white',
    navDivider: 'border-white/20',
    themeColorHex: '#1A8D7F',
    branchLabel: 'এলএসডি শাখা',
  },
  // ৩য় শাখা (অর্থ): ২য়টির চেয়ে আরেকটু লাইট, আই-সুদিং কর্নফ্লাওয়ার-পেরিউইঙ্কল ব্লু
  accounts: {
    pageBg: 'bg-[#F5F8FE]',
    watermarkStroke: '#4C77D6',
    headerGradient: 'from-[#5D87E6] via-[#4C77D6] to-[#3E67C2]',
    waveDarkFill: '#2F52A3',
    subtitleText: 'text-blue-50',
    accentText: 'text-[#3E67C2]',
    softHover: 'hover:bg-blue-50',
    canvasBorder: 'border-blue-100/90',
    canvasShadow: 'shadow-[0_-6px_24px_rgba(76,119,214,0.08)]',
    mobileActiveBg: 'bg-white',
    navDivider: 'border-white/25',
    themeColorHex: '#4C77D6',
    branchLabel: 'অর্থ শাখা',
  },
};

const TOP_STAGE_TABS: Array<{
  key: TopStageKey;
  label: string;
  shortDesc: string;
}> = [
  { key: 'ministry', label: 'মন্ত্রণালয়', shortDesc: 'সকল খাতের মূল মন্ত্রণালয় বরাদ্দ' },
  { key: 'dc', label: 'ডিসি (জেলা প্রশাসক)', shortDesc: 'জেলা প্রশাসক চ্যানেলের বরাদ্দ ও প্রকল্প' },
  { key: 'uno', label: 'ইউএনও', shortDesc: 'উপজেলা নির্বাহী অফিসার উপবরাদ্দ' },
  { key: 'ucf', label: 'ইউসিএফ', shortDesc: 'ডিলার ও ইপি উপবরাদ্দ ও চালান' },
  { key: 'do', label: 'ডিও', shortDesc: 'খাতভিত্তিক ডিও বই ও ডিও ইস্যু' },
];

const CATEGORY_ICON_STYLE: Record<
  AllocationCategory,
  { icon: React.ComponentType<{ className?: string }>; bg: string; fg: string }
> = {
  'খাদ্য বান্ধব': { icon: Wheat, bg: 'bg-rose-50 border-rose-200', fg: 'text-[#E2136E]' },
  'ওএমএস সাধারণ': { icon: ShoppingBag, bg: 'bg-sky-50 border-sky-200', fg: 'text-sky-700' },
  'ওএমএস বিশেষ': { icon: ShoppingBag, bg: 'bg-indigo-50 border-indigo-200', fg: 'text-indigo-700' },
  'ওএমএস টিসিবি': { icon: ShoppingBag, bg: 'bg-violet-50 border-violet-200', fg: 'text-violet-700' },
  'ইপি চাল': { icon: Flame, bg: 'bg-amber-50 border-amber-200', fg: 'text-amber-700' },
  'ইপি গম': { icon: Flame, bg: 'bg-orange-50 border-orange-200', fg: 'text-orange-700' },
  'ভিজিএফ মৎস্য': { icon: HeartHandshake, bg: 'bg-teal-50 border-teal-200', fg: 'text-teal-700' },
  'ভিজিএফ ঈদ': { icon: HeartHandshake, bg: 'bg-rose-50 border-rose-200', fg: 'text-rose-700' },
  'জি আর': { icon: Users, bg: 'bg-pink-50 border-pink-200', fg: 'text-pink-700' },
  'কাবিখা সাধারণ চাল': { icon: Hammer, bg: 'bg-lime-50 border-lime-200', fg: 'text-lime-700' },
  'কাবিখা সাধারণ গম': { icon: Hammer, bg: 'bg-emerald-50 border-emerald-200', fg: 'text-emerald-700' },
  'কাবিখা বিশেষ চাল': { icon: Hammer, bg: 'bg-cyan-50 border-cyan-200', fg: 'text-cyan-700' },
  'কাবিখা বিশেষ গম': { icon: Hammer, bg: 'bg-slate-100 border-slate-300', fg: 'text-slate-700' },
  'ভিডাব্লিউভি': { icon: Sparkles, bg: 'bg-fuchsia-50 border-fuchsia-200', fg: 'text-fuchsia-700' },
  'কার্নেল': { icon: Wheat, bg: 'bg-emerald-50 border-emerald-200', fg: 'text-emerald-700' },
};

function getCategoriesForStage(stage: TopStageKey) {
  switch (stage) {
    case 'ministry':
      return CATEGORIES;
    case 'dc':
      return CATEGORIES.filter((c) => c.requiresDC);
    case 'uno':
      return CATEGORIES.filter(
        (c) => c.flowType === 'vwb' || c.flowType === 'relief' || c.flowType === 'kabikha'
      );
    case 'ucf':
      return CATEGORIES.filter(
        (c) => c.flowType === 'dealer_food' || c.flowType === 'dealer_oms' || c.flowType === 'ep'
      );
    case 'do':
      return CATEGORIES;
  }
}

function formatCompactBnMt(qty: number, catOrGrain?: string): string {
  const r = roundByGrain(qty, catOrGrain);
  return toBnDigits(String(r));
}

function normalizeHeaderFy(raw: string): string {
  const en = bnToEnDigits(raw).trim();
  const m4 = en.match(/^(\d{4})-(\d{4})$/);
  if (m4) return toBnDigits(`${m4[1]}-${m4[2].slice(-2)}`);
  const m2 = en.match(/^(\d{4})-(\d{2})$/);
  if (m2) return toBnDigits(`${m2[1]}-${m2[2]}`);
  return raw;
}

function formatShortFyLabel(fy: string): string {
  if (fy === 'ALL') return 'সকল';
  const en = bnToEnDigits(fy).trim();
  const m4 = en.match(/^(\d{4})-(\d{4})$/);
  if (m4) return toBnDigits(`${m4[1].slice(-2)}-${m4[2].slice(-2)}`);
  const m2 = en.match(/^(\d{4})-(\d{2})$/);
  if (m2) return toBnDigits(`${m2[1].slice(-2)}-${m2[2]}`);
  return toBnDigits(fy);
}

export default function App() {
  const androidBridgeState = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (params.get('android_auth') === '1' && params.get('state')) {
      return params.get('state');
    }
    return null;
  }, []);

  if (androidBridgeState) {
    return <AndroidAuthBridgeScreen sessionState={androidBridgeState} />;
  }

  return <MainApplication />;
}

const UI_NAV_STORAGE_KEY = 'khaddo_ui_nav_v1';

interface SavedUiNavState {
  appModule?: AppModuleMode;
  section?: MainSection;
  activeStage?: TopStageKey;
  lsdTab?: LsdTabKey;
  accountsTab?: AccountsTabKey;
  selectedEntryCat?: AllocationCategory | null;
  lockedEntryStage?: EntryStageKey | null;
  showPendingWorkspace?: boolean;
}

function loadSavedUiNavState(): SavedUiNavState {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(UI_NAV_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<SavedUiNavState>;
    const validModules: AppModuleMode[] = ['upazila', 'lsd', 'accounts'];
    const validSections: MainSection[] = ['entry', 'do', 'registers', 'reports', 'ai', 'settings'];
    const validStages: TopStageKey[] = ['ministry', 'dc', 'uno', 'ucf', 'do'];
    const validLsdTabs: LsdTabKey[] = ['stock', 'pakkhik', 'settings'];
    const validAccTabs: AccountsTabKey[] = [
      'allocations',
      'bills',
      'withdrawals',
      'registers',
      'schedules',
      'reports',
      'settings',
    ];
    const validEntryStages: EntryStageKey[] = ['ministry', 'dc', 'uno', 'ucf'];
    return {
      appModule: validModules.includes(parsed.appModule as AppModuleMode) ? parsed.appModule : undefined,
      section: validSections.includes(parsed.section as MainSection) ? parsed.section : undefined,
      activeStage: validStages.includes(parsed.activeStage as TopStageKey) ? parsed.activeStage : undefined,
      lsdTab: validLsdTabs.includes(parsed.lsdTab as LsdTabKey) ? parsed.lsdTab : undefined,
      accountsTab: validAccTabs.includes(parsed.accountsTab as AccountsTabKey)
        ? parsed.accountsTab
        : undefined,
      selectedEntryCat:
        parsed.selectedEntryCat && CATEGORY_BY_NAME[parsed.selectedEntryCat]
          ? parsed.selectedEntryCat
          : null,
      lockedEntryStage:
        parsed.lockedEntryStage && validEntryStages.includes(parsed.lockedEntryStage)
          ? parsed.lockedEntryStage
          : null,
      showPendingWorkspace: Boolean(parsed.showPendingWorkspace),
    };
  } catch {
    return {};
  }
}

function MainApplication() {
  const isOnline = useOnlineStatus();
  const store = useAllocationStore();
  const initialUiNav = useMemo(() => loadSavedUiNavState(), []);

  const [appModule, setAppModule] = useState<AppModuleMode>(initialUiNav.appModule || 'upazila');
  const [section, setSection] = useState<MainSection>(initialUiNav.section || 'entry');
  const [activeStage, setActiveStage] = useState<TopStageKey>(initialUiNav.activeStage || 'ministry');
  const [lsdTab, setLsdTab] = useState<LsdTabKey>(initialUiNav.lsdTab || 'stock');
  const [accountsTab, setAccountsTab] = useState<AccountsTabKey>(
    initialUiNav.accountsTab || 'allocations'
  );

  const defaultFy = useMemo(
    () => getEffectiveDefaultFy(store.db.officer),
    [store.db.officer]
  );
  const [selectedFy, setSelectedFy] = useState<string>(() =>
    getEffectiveDefaultFy(store.db.officer)
  );
  useEffect(() => {
    setSelectedFy(defaultFy);
  }, [defaultFy]);

  const headerFyOptions = useMemo(() => {
    const set = new Set<string>(listFiscalYearOptions(store.db));
    const acc = ensureAccountsData(store.db.accounts, store.db.officer);
    for (const fy of listAvailableFys(acc)) {
      set.add(normalizeHeaderFy(fy));
    }
    set.add(defaultFy);
    return Array.from(set).sort((a, b) => bnToEnDigits(a).localeCompare(bnToEnDigits(b)));
  }, [store.db, defaultFy]);

  // Entry view & Pending Projects workspace
  const [selectedEntryCat, setSelectedEntryCat] = useState<AllocationCategory | null>(
    initialUiNav.selectedEntryCat ?? null
  );
  const [lockedEntryStage, setLockedEntryStage] = useState<EntryStageKey | null>(
    initialUiNav.lockedEntryStage ?? null
  );
  const [entryJumpMemo, setEntryJumpMemo] = useState<{ memoNo: string; stage?: EntryStageKey } | null>(null);
  const [showPendingWorkspace, setShowPendingWorkspace] = useState(
    Boolean(initialUiNav.showPendingWorkspace)
  );
  const [isProjectUnlocked, setIsProjectUnlocked] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const payload: SavedUiNavState = {
        appModule,
        section,
        activeStage,
        lsdTab,
        accountsTab,
        selectedEntryCat,
        lockedEntryStage,
        showPendingWorkspace,
      };
      window.sessionStorage.setItem(UI_NAV_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota/privacy restrictions
    }
  }, [
    appModule,
    section,
    activeStage,
    lsdTab,
    accountsTab,
    selectedEntryCat,
    lockedEntryStage,
    showPendingWorkspace,
  ]);

  // DO workspace state
  const [doTab, setDoTab] = useState<DOTabKey>('do-issue');
  const [doInitialCategory, setDoInitialCategory] = useState<AllocationCategory | 'ALL'>('ALL');
  const [doLockedCategory, setDoLockedCategory] = useState<AllocationCategory | null>(null);

  // Registers & Reports state
  const [activeRegisterId, setActiveRegisterId] = useState<RegisterId>('reg-food');
  const [registerOpenTrigger, setRegisterOpenTrigger] = useState(0);
  const [activeReportId, setActiveReportId] = useState<ReportSectionId>('monthly-dist');

  // Settings state
  const [settingsTab, setSettingsTab] = useState<SettingsTabKey>('sheets');
  const [selectedTemplateId, setSelectedTemplateId] = useState<ReportTemplateId>('alloc-food');
  const [templateEditReturnTo, setTemplateEditReturnTo] = useState<'reports' | 'registers' | null>(
    null
  );

  // Header UI state
  const [balanceExpanded, setBalanceExpanded] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [externalAiTrigger, setExternalAiTrigger] = useState<ExternalAiStudioTrigger | null>(
    null
  );
  const [moduleMenuOpen, setModuleMenuOpen] = useState(false);
  const moduleDropdownRef = useRef<HTMLDivElement>(null);
  const headerSwipeRef = useRef<{ x: number; y: number; active: boolean } | null>(null);

  // Multi-user RBAC & Approval Queue state
  const [collabUser, setCollabUser] = useState<CollabAuthUser | null>(() => getCollabAuthUser());
  const [collabSubmissions, setCollabSubmissions] = useState<PendingEntrySubmission[]>([]);
  const [collabLoading, setCollabLoading] = useState(false);
  const [serverPendingCount, setServerPendingCount] = useState(0);
  const [entryLoginOpen, setEntryLoginOpen] = useState(false);
  const [pendingQueueOpen, setPendingQueueOpen] = useState(false);
  const [pendingQueueBranch, setPendingQueueBranch] = useState<'all' | RbacBranch>('all');
  const lastCollabRevisionRef = useRef<string>('');
  const prevPendingTotalRef = useRef<number | null>(null);
  const autoUnlockAttemptedTokenRef = useRef<string | null>(null);

  const refreshCollabSubmissions = useCallback(async (silent = false) => {
    if (!getCollabAuthUser()) {
      setCollabSubmissions([]);
      return;
    }
    if (!silent) setCollabLoading(true);
    try {
      const list = await fetchSubmissions();
      setCollabSubmissions(list);
    } catch {
      // ignore if unauthenticated or offline
    } finally {
      if (!silent) setCollabLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsub = subscribeCollabSession((user) => {
      setCollabUser(user);
    });
    void fetchCollabMe()
      .then((u) => {
        if (u) setCollabUser(u);
      })
      .catch(() => {
        // ignore unauthenticated initial state
      });
    return () => unsub();
  }, []);

  // Automatically unlock Admin collab session using active Google Sign-In token
  useEffect(() => {
    if (collabUser) return;
    if (!store.hasGoogleToken) {
      autoUnlockAttemptedTokenRef.current = null;
      return;
    }
    const gToken = getGoogleAccessToken();
    if (!gToken || autoUnlockAttemptedTokenRef.current === gToken) return;
    autoUnlockAttemptedTokenRef.current = gToken;
    void adminLoginWithGoogleToken(gToken)
      .then((user) => {
        setCollabUser(user);
      })
      .catch(() => {
        // Admin may use passcode or separate account; keep silent
      });
  }, [collabUser, store.hasGoogleToken]);

  useEffect(() => {
    if (collabUser?.role === 'admin') {
      void refreshCollabSubmissions();
    } else {
      setCollabSubmissions([]);
    }
  }, [collabUser]);

  // Real-time background sync (every 5s + window focus/visibility) so Entry User submissions appear immediately
  useEffect(() => {
    let active = true;
    const checkStatusAndSync = async () => {
      if (!active) return;
      try {
        const st = await fetchCollabStatus();
        if (!active) return;
        setServerPendingCount(st.pendingCount || 0);
        const rev = st.revision || `${st.pendingCount}:${st.entryUserCount}`;
        const revChanged = rev !== lastCollabRevisionRef.current;
        if (revChanged) {
          lastCollabRevisionRef.current = rev;
        }
        const curUser = getCollabAuthUser();
        if (curUser?.role === 'admin' && (revChanged || pendingQueueOpen)) {
          await refreshCollabSubmissions(true);
        }
      } catch {
        // ignore transient offline checks
      }
    };

    void checkStatusAndSync();
    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void checkStatusAndSync();
      }
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkStatusAndSync();
      }
    }, 5000);

    return () => {
      active = false;
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(intervalId);
    };
  }, [collabUser?.id, collabUser?.role, pendingQueueOpen]);

  useEffect(() => {
    if (collabUser?.role !== 'admin') return;
    const timer = window.setTimeout(() => {
      void publishMasterRef(buildSharedMasterReferenceBundle(store.db)).catch(() => {
        // ignore transient offline master-ref publish errors
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [collabUser, store.db]);

  const collabPendingCounts = useMemo(() => {
    let total = 0;
    let upazila = 0;
    let lsd = 0;
    let accounts = 0;
    for (const s of collabSubmissions) {
      if (s.status !== 'pending') continue;
      total += 1;
      if (s.branch === 'upazila') upazila += 1;
      else if (s.branch === 'lsd') lsd += 1;
      else if (s.branch === 'accounts') accounts += 1;
    }
    const visibleTotal = collabUser?.role === 'admin' ? total : Math.max(total, serverPendingCount);
    return { total: visibleTotal, upazila, lsd, accounts };
  }, [collabSubmissions, collabUser?.role, serverPendingCount]);

  // Announce newly arrived Entry User submissions in Main App header toast
  useEffect(() => {
    const cur = collabPendingCounts.total;
    if (prevPendingTotalRef.current === null) {
      prevPendingTotalRef.current = cur;
      return;
    }
    if (cur > prevPendingTotalRef.current) {
      setSyncNotice(`নতুন এন্ট্রি জমা পড়েছে — মোট ${toBnDigits(cur)}টি অনুমোদনের অপেক্ষায় আছে।`);
    }
    prevPendingTotalRef.current = cur;
  }, [collabPendingCounts.total]);

  useEffect(() => {
    if (!moduleMenuOpen) return;
    const onOutside = (ev: MouseEvent | TouchEvent) => {
      if (
        moduleDropdownRef.current &&
        !moduleDropdownRef.current.contains(ev.target as Node)
      ) {
        setModuleMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('touchstart', onOutside);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('touchstart', onOutside);
    };
  }, [moduleMenuOpen]);

  const shiftModuleBySwipe = (direction: 'next' | 'prev') => {
    const order: AppModuleMode[] = ['upazila', 'lsd', 'accounts'];
    const labels: Record<AppModuleMode, string> = {
      upazila: 'উপজেলা শাখা',
      lsd: 'এলএসডি শাখা',
      accounts: 'অর্থ শাখা',
    };
    const idx = order.indexOf(appModule);
    const nextIdx =
      direction === 'next' ? (idx + 1) % order.length : (idx - 1 + order.length) % order.length;
    const nextMod = order[nextIdx];
    startTransition(() => {
      setAppModule(nextMod);
      setSearchOpen(false);
      setModuleMenuOpen(false);
    });
    setSyncNotice(`${labels[nextMod]} খোলা হয়েছে`);
    window.setTimeout(() => setSyncNotice(null), 1800);
  };

  // Bidirectional sync between Top Stage Tabs and Swipeable Submenu Pager
  const submenuPagerRef = useRef<HTMLDivElement>(null);
  const stageTabRefs = useRef<Partial<Record<TopStageKey, HTMLButtonElement | null>>>({});
  const isProgrammaticPagerScrollRef = useRef(false);
  const pagerDragRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const [isDraggingPager, setIsDraggingPager] = useState(false);

  const stageCategories = useMemo(() => getCategoriesForStage(activeStage), [activeStage]);
  const isHomeGridVisible = section === 'entry' && !selectedEntryCat && !showPendingWorkspace;

  useEffect(() => {
    const scale = Math.max(85, Math.min(135, store.db.officer.uiFontScale ?? 108));
    const px = Math.round(((16 * scale) / 100) * 10) / 10;
    const reportScale = Math.max(70, Math.min(150, store.db.officer.reportFontScale ?? 100)) / 100;
    const tableScale = Math.max(70, Math.min(150, store.db.officer.tableFontScale ?? 100)) / 100;
    document.documentElement.style.fontSize = `${px}px`;
    document.documentElement.style.setProperty('--report-font-scale', String(reportScale));
    document.documentElement.style.setProperty('--table-font-scale', String(tableScale));
    return () => {
      document.documentElement.style.fontSize = '';
      document.documentElement.style.removeProperty('--report-font-scale');
      document.documentElement.style.removeProperty('--table-font-scale');
    };
  }, [
    store.db.officer.uiFontScale,
    store.db.officer.reportFontScale,
    store.db.officer.tableFontScale,
  ]);

  useEffect(() => {
    const tabBtn = stageTabRefs.current[activeStage];
    if (tabBtn) {
      tabBtn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [activeStage]);

  useEffect(() => {
    if (!isHomeGridVisible) return;
    const pager = submenuPagerRef.current;
    if (!pager) return;
    const idx = TOP_STAGE_TABS.findIndex((t) => t.key === activeStage);
    if (idx >= 0) {
      isProgrammaticPagerScrollRef.current = true;
      pager.scrollTo({ left: idx * pager.clientWidth, behavior: 'auto' });
      const timer = window.setTimeout(() => {
        isProgrammaticPagerScrollRef.current = false;
      }, 90);
      return () => window.clearTimeout(timer);
    }
  }, [isHomeGridVisible]);

  const handleSelectStageTab = (stageKey: TopStageKey) => {
    setActiveStage(stageKey);
    const pager = submenuPagerRef.current;
    if (!pager) return;
    const idx = TOP_STAGE_TABS.findIndex((t) => t.key === stageKey);
    if (idx >= 0) {
      isProgrammaticPagerScrollRef.current = true;
      pager.scrollTo({ left: idx * pager.clientWidth, behavior: 'smooth' });
      window.setTimeout(() => {
        isProgrammaticPagerScrollRef.current = false;
      }, 450);
    }
  };

  const handleSubmenuPagerScroll = () => {
    if (isProgrammaticPagerScrollRef.current) return;
    const pager = submenuPagerRef.current;
    if (!pager || pager.clientWidth <= 0) return;
    const idx = Math.max(
      0,
      Math.min(TOP_STAGE_TABS.length - 1, Math.round(pager.scrollLeft / pager.clientWidth))
    );
    const nextStage = TOP_STAGE_TABS[idx]?.key;
    if (nextStage && nextStage !== activeStage) {
      setActiveStage(nextStage);
    }
  };

  const finishPagerMouseDrag = () => {
    if (!pagerDragRef.current.active) return;
    const wasMoved = pagerDragRef.current.moved;
    pagerDragRef.current.active = false;
    setIsDraggingPager(false);
    if (wasMoved) {
      const pager = submenuPagerRef.current;
      if (pager && pager.clientWidth > 0) {
        const idx = Math.max(
          0,
          Math.min(TOP_STAGE_TABS.length - 1, Math.round(pager.scrollLeft / pager.clientWidth))
        );
        const nextStage = TOP_STAGE_TABS[idx]?.key;
        if (nextStage) setActiveStage(nextStage);
        isProgrammaticPagerScrollRef.current = true;
        pager.scrollTo({ left: idx * pager.clientWidth, behavior: 'smooth' });
        window.setTimeout(() => {
          isProgrammaticPagerScrollRef.current = false;
        }, 320);
      }
      window.setTimeout(() => {
        pagerDragRef.current.moved = false;
      }, 50);
    }
  };


  const pendingSummary = useMemo(() => {
    const byStage: Record<TopStageKey, Partial<Record<AllocationCategory, number>>> = {
      ministry: {},
      dc: {},
      uno: {},
      ucf: {},
      do: {},
    };
    const completedByStage: Record<TopStageKey, Partial<Record<AllocationCategory, boolean>>> = {
      ministry: {},
      dc: {},
      uno: {},
      ucf: {},
      do: {},
    };

    const kernelCats = new Set<AllocationCategory>(['কার্নেল']);
    for (const m of store.db.ministryAllocations) {
      if (m.grain === 'কার্নেল') kernelCats.add(m.category);
    }
    const catGrainHint = (cat: AllocationCategory): string | undefined =>
      kernelCats.has(cat) ? 'কার্নেল' : undefined;
    const anyKernelExist = kernelCats.size > 0 && (
      store.db.ministryAllocations.some((m) => m.category === 'কার্নেল' || m.grain === 'কার্নেল') ||
      store.db.doIssues.some((d) => d.category === 'কার্নেল')
    );

    // 1. From Ministry allocations -> pending in DC, UNO (VWB), or UCF (Food/OMS-Gen/OMS-Spc/EP)
    for (const m of store.db.ministryAllocations) {
      const meta = CATEGORY_BY_NAME[m.category];
      if (!meta) continue;
      const usage = store.getMinistryUsage(m.category, m.memoNo);
      const rem = Math.max(0, usage.remaining);
      const gHint = m.category === 'কার্নেল' || m.grain === 'কার্নেল' ? 'কার্নেল' : catGrainHint(m.category);
      if (meta.requiresDC) {
        byStage.dc[m.category] = roundByGrain((byStage.dc[m.category] || 0) + rem, gHint);
      } else if (meta.flowType === 'vwb') {
        byStage.uno[m.category] = roundByGrain((byStage.uno[m.category] || 0) + rem, gHint);
      } else {
        byStage.ucf[m.category] = roundByGrain((byStage.ucf[m.category] || 0) + rem, gHint);
      }
    }

    // 2. From DC allocations -> pending in UNO (Relief/Kabikha) or UCF (OMS TCB / Kernel)
    for (const d of store.db.dcAllocations) {
      const meta = CATEGORY_BY_NAME[d.category];
      if (!meta) continue;
      const usage = store.getDCUsage(d.category, d.dcMemo);
      const rem = Math.max(0, usage.remaining);
      const gHint = catGrainHint(d.category);
      if (meta.flowType === 'dealer_oms' || meta.flowType === 'dealer_food' || meta.flowType === 'ep') {
        byStage.ucf[d.category] = roundByGrain((byStage.ucf[d.category] || 0) + rem, gHint);
      } else if (meta.flowType === 'relief' || meta.flowType === 'kabikha') {
        byStage.uno[d.category] = roundByGrain((byStage.uno[d.category] || 0) + rem, gHint);
      }
    }

    // 3. From UNO/UCF suballocations minus DO issues -> pending in DO
    const pendingDOList = getPendingDORecipients(store.db);
    for (const item of pendingDOList) {
      byStage.do[item.category] = roundByGrain(
        (byStage.do[item.category] || 0) + item.remaining,
        catGrainHint(item.category)
      );
    }

    // 3b. Reconcile stage pending against category-level upstream vs downstream totals
    const catTotals: Partial<
      Record<AllocationCategory, { min: number; dc: number; uno: number; dealer: number }>
    > = {};
    const ensureCat = (c: AllocationCategory) =>
      (catTotals[c] ||= { min: 0, dc: 0, uno: 0, dealer: 0 });
    for (const m of store.db.ministryAllocations) ensureCat(m.category).min += Number(m.allocationQty) || 0;
    for (const d of store.db.dcAllocations) ensureCat(d.category).dc += Number(d.allocationQty) || 0;
    for (const u of store.db.unoSuballocations) ensureCat(u.category).uno += Number(u.allocationQty) || 0;
    for (const s of store.db.dealerSuballocations) ensureCat(s.category).dealer += Number(s.allocationQty) || 0;

    for (const cat of CATEGORIES) {
      const c = cat.category;
      const t = catTotals[c];
      if (!t) continue;
      const gHint = catGrainHint(c);
      if (cat.requiresDC) {
        byStage.dc[c] = Math.min(byStage.dc[c] || 0, Math.max(0, roundByGrain(t.min - t.dc, gHint)));
      }
      if (cat.flowType === 'vwb') {
        byStage.uno[c] = Math.min(byStage.uno[c] || 0, Math.max(0, roundByGrain(t.min - t.uno, gHint)));
      } else if (cat.flowType === 'relief' || cat.flowType === 'kabikha') {
        byStage.uno[c] = Math.min(byStage.uno[c] || 0, Math.max(0, roundByGrain(t.dc - t.uno, gHint)));
      } else {
        const upstream = cat.requiresDC ? t.dc : t.min;
        byStage.ucf[c] = Math.min(byStage.ucf[c] || 0, Math.max(0, roundByGrain(upstream - t.dealer, gHint)));
      }
    }

    // 4. Mark completed categories per stage (has entries and 0 pending left)
    for (const cat of CATEGORIES) {
      const c = cat.category;
      const tol = qtyToleranceByGrain(catGrainHint(c));
      if (
        cat.requiresDC &&
        store.db.dcAllocations.some((d) => d.category === c) &&
        (byStage.dc[c] || 0) <= tol
      ) {
        completedByStage.dc[c] = true;
      }
      if (
        (cat.flowType === 'vwb' || cat.flowType === 'relief' || cat.flowType === 'kabikha') &&
        store.db.unoSuballocations.some((u) => u.category === c) &&
        (byStage.uno[c] || 0) <= tol
      ) {
        completedByStage.uno[c] = true;
      }
      if (
        (cat.flowType === 'dealer_food' || cat.flowType === 'dealer_oms' || cat.flowType === 'ep') &&
        store.db.dealerSuballocations.some((s) => s.category === c) &&
        (byStage.ucf[c] || 0) <= tol
      ) {
        completedByStage.ucf[c] = true;
      }
      if (
        store.db.doIssues.some((d) => d.category === c) &&
        (byStage.do[c] || 0) <= tol
      ) {
        completedByStage.do[c] = true;
      }
    }

    const roundStageTotal = (obj: Partial<Record<AllocationCategory, number>>) =>
      (anyKernelExist ? roundKernel : round3)(Object.values(obj).reduce((s, v) => s + (v || 0), 0));

    const stageTotals: Record<TopStageKey, number> = {
      ministry: 0,
      dc: roundStageTotal(byStage.dc),
      uno: roundStageTotal(byStage.uno),
      ucf: roundStageTotal(byStage.ucf),
      do: roundStageTotal(byStage.do),
    };

    return { byStage, completedByStage, stageTotals, kernelCats, anyKernelExist };
  }, [store.db, store.getMinistryUsage, store.getDCUsage]);

  const pendingProjectList = useMemo(
    () => computeEnrichedProjects(store.db, { pendingOnly: true }),
    [store.db]
  );
  const totalPendingProjectsQty = useMemo(
    () => round3(pendingProjectList.reduce((s, item) => s + item.pendingQty, 0)),
    [pendingProjectList]
  );

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const cats = CATEGORIES.filter(
      (c) => !q || c.category.toLowerCase().includes(q) || c.groupLabel.toLowerCase().includes(q)
    );
    const regs = REPORT_TEMPLATE_CATALOG.filter(
      (t) => t.kind === 'register' && (!q || t.label.toLowerCase().includes(q))
    );
    const reps = REPORT_TEMPLATE_CATALOG.filter(
      (t) => t.kind === 'report' && (!q || t.label.toLowerCase().includes(q))
    );
    return { cats, regs, reps };
  }, [searchQuery]);

  const handleOpenPendingWorkspace = () => {
    startTransition(() => {
      setSelectedEntryCat(null);
      setLockedEntryStage(null);
      setEntryJumpMemo(null);
      setShowPendingWorkspace(true);
      setSection('entry');
    });
  };

  const handleOpenCategoryFromDashboard = (cat: AllocationCategory) => {
    startTransition(() => {
      setShowPendingWorkspace(false);
      setEntryJumpMemo(null);
      setLockedEntryStage(null);
      setSelectedEntryCat(cat);
      setSection('entry');
    });
  };

  const handleQuickRefresh = async () => {
    if (!isOnline) {
      setSyncNotice('অফলাইন মোডে আছেন — সব তথ্য ফোনে সেভ রয়েছে, নেট পেলেই স্বয়ংক্রিয়ভাবে শিটে সিঙ্ক হবে।');
      window.setTimeout(() => setSyncNotice(null), 3500);
      return;
    }
    const hadPendingBefore = store.hasPendingSheetSync;
    // Always pull & merge Google Sheet first so direct entries/edits in the Sheet are NEVER wiped out
    const pullRes = await store.syncFromGoogleSheet();
    if (!pullRes.ok) {
      if (hadPendingBefore) {
        const pushRes =
          store.sheetSyncState === 'needs_auth'
            ? await store.handleGoogleSignIn()
            : store.sheetSyncState === 'needs_write_confirm'
              ? await store.requestPushToGoogleSheet()
              : await store.pushToGoogleSheet();
        setSyncNotice(pushRes.ok ? pushRes.message || 'শিটে সেভ হয়েছে।' : pushRes.error || 'সেভ হয়নি।');
      } else {
        setSyncNotice(pullRes.error || 'সিঙ্ক হয়নি।');
      }
      window.setTimeout(() => setSyncNotice(null), 3500);
      return;
    }
    if (hadPendingBefore || store.hasPendingSheetSync) {
      const pushRes =
        store.sheetSyncState === 'needs_auth'
          ? await store.handleGoogleSignIn()
          : store.sheetSyncState === 'needs_write_confirm'
            ? await store.requestPushToGoogleSheet()
            : await store.pushToGoogleSheet(undefined, undefined, undefined, { skipPrePull: true });
      setSyncNotice(
        pushRes.ok
          ? 'শিটের সরাসরি এন্ট্রিসহ উভয়মুখী সিঙ্ক সম্পন্ন হয়েছে।'
          : pushRes.error || pullRes.message || 'সিঙ্ক সম্পন্ন হয়েছে।'
      );
      window.setTimeout(() => setSyncNotice(null), 3500);
      return;
    }
    setSyncNotice(pullRes.message || 'সিঙ্ক সম্পন্ন হয়েছে।');
    window.setTimeout(() => setSyncNotice(null), 3200);
  };

  const handleSwitchSection = (target: MainSection) => {
    startTransition(() => {
      setTemplateEditReturnTo(null);
      setShowPendingWorkspace(false);
      setEntryJumpMemo(null);
      setSection(target);
      if (target === 'entry') {
        setSelectedEntryCat(null);
        setLockedEntryStage(null);
      } else if (target === 'do') {
        setDoInitialCategory('ALL');
        setDoLockedCategory(null);
      }
    });
  };

  const appContextSummary = useMemo(() => {
    const db = store.db;
    const anyKernelDo = db.doIssues.some((d) => d.category === 'কার্নেল');
    const totalDoQty = (anyKernelDo ? roundKernel : round3)(
      db.doIssues.reduce((s, d) => s + (Number(d.allocationQty) || 0), 0)
    );
    return [
      `দপ্তর: ${db.officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়'}, ${db.officer.officerPlace || 'উজিরপুর, বরিশাল'}`,
      `কর্মকর্তা: ${db.officer.officerName || ''} (${db.officer.officerDesignation || 'উপজেলা খাদ্য নিয়ন্ত্রক'})`,
      `মন্ত্রণালয় বরাদ্দ: ${toBnDigits(db.ministryAllocations.length)}টি, ডিসি বরাদ্দ: ${toBnDigits(db.dcAllocations.length)}টি`,
      `মোট ডিও ইস্যু: ${toBnDigits(db.doIssues.length)}টি (${formatBnQty(totalDoQty)} মে.টন), পেন্ডিং ডিও: ${formatBnQty(pendingSummary.stageTotals.do)} মে.টন`,
      `চালান রেকর্ড: ${toBnDigits(db.challans.length)}টি, ডিলার: ${toBnDigits(db.foodDealers.length + db.omsDealers.length)} জন`,
      `এলএসডি (${db.lsdSettings?.lsdName || 'এলএসডি'}): খামার ${toBnDigits((db.lsdKhamars || []).length)}টি, ডেলিভারি ${toBnDigits((db.lsdDeliveries || []).length)}টি`,
      `সেভ করা পত্রের টেমপ্লেট: ${toBnDigits((db.letterTemplates || []).length)}টি`,
    ].join('\n');
  }, [store.db, pendingSummary.stageTotals.do]);

  const openAiStudio = (
    tab: 'writer' | 'templates' | 'ocr' = 'writer',
    opts?: Omit<ExternalAiStudioTrigger, 'tab' | 'nonce'>
  ) => {
    setTemplateEditReturnTo(null);
    setShowPendingWorkspace(false);
    setEntryJumpMemo(null);
    setAppModule('upazila');
    setSection('ai');
    setExternalAiTrigger({
      tab,
      ...opts,
      nonce: Date.now(),
    });
  };

  const handleExecuteVoiceCommand = (cmd: VoiceCommandResult): string | void => {
    const norm = (s?: string) => String(s || '').trim().toLowerCase();

    switch (cmd.intent) {
      case 'NAVIGATE_MODULE': {
        const m = norm(cmd.targetModule);
        if (m === 'lsd') {
          setAppModule('lsd');
          return 'এলএসডি মডিউল খোলা হয়েছে।';
        }
        if (m === 'accounts') {
          setAppModule('accounts');
          return 'অর্থ ও হিসাব মডিউল খোলা হয়েছে।';
        }
        setAppModule('upazila');
        return 'উপজেলা মডিউল খোলা হয়েছে।';
      }

      case 'NAVIGATE_SECTION': {
        const sec = norm(cmd.targetSection) as MainSection;
        if (sec === 'ai') {
          openAiStudio('writer');
          return 'AI পত্র ও OCR স্টুডিও খোলা হয়েছে।';
        }
        if (['entry', 'do', 'registers', 'reports', 'settings'].includes(sec)) {
          setAppModule('upazila');
          handleSwitchSection(sec);
          return cmd.replyBn || 'নির্বাচিত সেকশন খোলা হয়েছে।';
        }
        return;
      }

      case 'OPEN_CATEGORY': {
        const q = norm(cmd.categoryName);
        const match =
          CATEGORIES.find((c) => norm(c.category) === q) ||
          CATEGORIES.find((c) => norm(c.category).includes(q) || q.includes(norm(c.category)));
        if (!match) {
          return 'কাঙ্ক্ষিত খাত খুঁজে পাওয়া যায়নি; বরাদ্দ এন্ট্রি তালিকা দেখুন।';
        }
        setAppModule('upazila');
        setShowPendingWorkspace(false);
        setEntryJumpMemo(null);
        const stg = norm(cmd.targetStage);
        if (stg === 'do') {
          setDoInitialCategory(match.category);
          setDoLockedCategory(match.category);
          setDoTab('do-issue');
          setSection('do');
          return `${match.category} খাতের ডিও ইস্যু খোলা হয়েছে।`;
        }
        setLockedEntryStage(
          stg === 'ministry' || stg === 'dc' || stg === 'uno' || stg === 'ucf'
            ? (stg as EntryStageKey)
            : null
        );
        setSelectedEntryCat(match.category);
        setSection('entry');
        return `${match.category} খাত খোলা হয়েছে।`;
      }

      case 'OPEN_REGISTER': {
        const regs = REPORT_TEMPLATE_CATALOG.filter((r) => r.kind === 'register');
        const q = norm(cmd.registerId);
        const found =
          regs.find((r) => r.id.toLowerCase() === q) ||
          regs.find((r) => norm(r.label).includes(q) || q.includes(norm(r.label)));
        if (found) {
          setAppModule('upazila');
          setActiveRegisterId(found.id as RegisterId);
          setRegisterOpenTrigger((n) => n + 1);
          setSection('registers');
          return `${found.label} খোলা হয়েছে।`;
        }
        setAppModule('upazila');
        setSection('registers');
        return 'রেজিস্টার সেকশন খোলা হয়েছে।';
      }

      case 'OPEN_REPORT': {
        const reps = REPORT_TEMPLATE_CATALOG.filter((r) => r.kind === 'report');
        const q = norm(cmd.reportId);
        const found =
          reps.find((r) => r.id.toLowerCase() === q) ||
          reps.find((r) => norm(r.label).includes(q) || q.includes(norm(r.label)));
        if (found) {
          setAppModule('upazila');
          setActiveReportId(found.id as ReportSectionId);
          setSection('reports');
          return `${found.label} রিপোর্ট খোলা হয়েছে।`;
        }
        setAppModule('upazila');
        setSection('reports');
        return 'রিপোর্ট সেকশন খোলা হয়েছে।';
      }

      case 'OPEN_LSD_TAB': {
        const t = norm(cmd.lsdTab);
        setAppModule('lsd');
        if (t === 'pakkhik' || t === 'settings' || t === 'stock') {
          setLsdTab(t as LsdTabKey);
        } else {
          setLsdTab('stock');
        }
        return cmd.replyBn || 'এলএসডি সেকশন খোলা হয়েছে।';
      }

      case 'OPEN_ACCOUNTS_TAB': {
        const t = norm(cmd.accountsTab);
        const valid: AccountsTabKey[] = [
          'allocations',
          'bills',
          'withdrawals',
          'registers',
          'schedules',
          'reports',
          'settings',
        ];
        setAppModule('accounts');
        setAccountsTab(valid.includes(t as AccountsTabKey) ? (t as AccountsTabKey) : 'allocations');
        return cmd.replyBn || 'অর্থ শাখা খোলা হয়েছে।';
      }

      case 'OPEN_AI_TOOL': {
        const t = norm(cmd.aiTool);
        if (t === 'templates') {
          openAiStudio('templates');
          return 'পত্রের টেমপ্লেট সেভ ও এডিটর খোলা হয়েছে।';
        }
        if (t.startsWith('ocr')) {
          const ocrMode = t.includes('challan')
            ? 'challan'
            : t.includes('letter')
              ? 'letter'
              : t.includes('table')
                ? 'table'
                : 'auto';
          openAiStudio('ocr', { ocrMode });
          return 'হাই-অ্যাকুরেসি OCR স্ক্যানার খোলা হয়েছে।';
        }
        openAiStudio('writer');
        return 'AI পত্র লেখার স্টুডিও খোলা হয়েছে।';
      }

      case 'DRAFT_LETTER': {
        openAiStudio('writer', {
          templateNameHint: cmd.templateNameHint,
          letterPrompt: cmd.letterPrompt || cmd.transcript,
          autoGenerate: true,
        });
        return 'আপনার নির্দেশনা অনুযায়ী AI পত্র ড্রাফট তৈরি হচ্ছে...';
      }

      case 'CREATE_TEMPLATE': {
        openAiStudio('templates');
        return 'নতুন পত্রের টেমপ্লেট তৈরি ও সেভ প্যানেল খোলা হয়েছে।';
      }

      case 'SEARCH_QUERY': {
        setAppModule('upazila');
        setSearchQuery(cmd.searchQuery || '');
        setSearchOpen(true);
        return 'খোঁজার প্যানেল খোলা হয়েছে।';
      }

      case 'SYNC_SHEET': {
        if (norm(cmd.syncAction) === 'pull') {
          void store.syncFromGoogleSheet();
          return 'গুগল শিট থেকে ডেটা সিঙ্ক শুরু হয়েছে...';
        }
        void handleQuickRefresh();
        return 'গুগল শিটের সাথে সিঙ্ক/সেভ শুরু হয়েছে...';
      }

      case 'ANSWER_ONLY':
      default:
        return cmd.replyBn;
    }
  };

  const handleEditTemplate = (
    tplId: ReportTemplateId,
    returnTo: 'reports' | 'registers' | null = null
  ) => {
    setSelectedTemplateId(tplId);
    setTemplateEditReturnTo(returnTo);
    setSettingsTab('templates');
    setSection('settings');
  };

  const handleChangeOrientation = (tplId: ReportTemplateId, orientation: 'portrait' | 'landscape') => {
    store.updateReportTemplate(tplId, { orientation });
  };

  const navItems: Array<{
    key: MainSection;
    label: string;
    mobileLabel?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'entry', label: 'বরাদ্দ এন্ট্রি', mobileLabel: 'বরাদ্দ', icon: Home },
    { key: 'do', label: 'ডিও', icon: ClipboardCheck },
    { key: 'registers', label: 'রেজিস্টার', icon: BookOpen },
    { key: 'reports', label: 'রিপোর্ট', icon: FileText },
    { key: 'ai', label: 'AI ও পত্র', mobileLabel: 'AI পত্র', icon: Wand2 },
    { key: 'settings', label: 'সেটিংস', icon: Settings },
  ];

  const lsdNavItems: Array<{
    key: LsdTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'stock', label: 'মজুদ ও বিতরণ', icon: Warehouse },
    { key: 'pakkhik', label: 'পাক্ষিক প্রতিবেদন', icon: FileText },
    { key: 'settings', label: 'এলএসডি সেটিংস', icon: Settings },
  ];

  const accountsNavItems: Array<{
    key: AccountsTabKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { key: 'allocations', label: 'প্রাপ্ত বরাদ্দ', icon: Wallet },
    { key: 'bills', label: 'বিল', icon: Receipt },
    { key: 'withdrawals', label: 'বিল উত্তোলন', icon: CheckCircle2 },
    { key: 'registers', label: 'রেজিস্টার', icon: BookOpen },
    { key: 'schedules', label: 'ছক ও চাহিদা', icon: FileSpreadsheet },
    { key: 'reports', label: 'রিপোর্ট ও সংগ্রহ', icon: Wheat },
  ];

  const officerTitle =
    store.googleUser?.displayName || store.db.officer.officerPlace || 'উজিরপুর, বরিশাল';
  const moduleTheme = MODULE_THEMES[appModule];

  useEffect(() => {
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', moduleTheme.themeColorHex);
    }
  }, [moduleTheme.themeColorHex]);

  const embeddedEntryMasterRef = useMemo(
    () => (collabUser?.role === 'entry_user' ? buildSharedMasterReferenceBundle(store.db) : null),
    [collabUser?.role, store.db]
  );
  const embeddedEntrySafeDb = useMemo(
    () => (collabUser?.role === 'entry_user' ? enforceStrictUnsignedDb(store.db) : undefined),
    [collabUser?.role, store.db]
  );

  if (collabUser?.role === 'entry_user') {
    return (
      <>
        <EntryPortalShell
          user={collabUser}
          masterRef={embeddedEntryMasterRef}
          localFallbackDb={embeddedEntrySafeDb}
          onLogout={() => {
            void logoutCollabSession();
          }}
        />
        <OfflineIndicator />
      </>
    );
  }

  return (
    <div
      className={`relative min-h-screen flex flex-col ${moduleTheme.pageBg} text-slate-900 pb-20 lg:pb-0 transition-colors duration-300`}
    >
      {/* Subtle food-grain / paddy-stalk watermark pattern across page canvas */}
      <svg
        aria-hidden="true"
        className="no-print pointer-events-none fixed inset-0 z-0 h-full w-full opacity-[0.04]"
      >
        <defs>
          <pattern id="grain-motif-pattern" width="120" height="120" patternUnits="userSpaceOnUse">
            <g
              fill="none"
              stroke={moduleTheme.watermarkStroke}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {/* Wheat / Paddy stalk */}
              <path d="M28 92 C32 68, 42 46, 56 26" />
              <ellipse cx="47" cy="36" rx="3.2" ry="6.2" transform="rotate(-28 47 36)" />
              <ellipse cx="53" cy="45" rx="3.2" ry="6.2" transform="rotate(24 53 45)" />
              <ellipse cx="39" cy="49" rx="3.2" ry="6.2" transform="rotate(-28 39 49)" />
              <ellipse cx="45" cy="58" rx="3.2" ry="6.2" transform="rotate(24 45 58)" />
              <ellipse cx="33" cy="63" rx="3.2" ry="6.2" transform="rotate(-28 33 63)" />
              <ellipse cx="39" cy="72" rx="3.2" ry="6.2" transform="rotate(24 39 72)" />
              {/* Scattered rice grains */}
              <ellipse cx="92" cy="34" rx="2.4" ry="5.5" transform="rotate(35 92 34)" />
              <ellipse cx="98" cy="42" rx="2.2" ry="5" transform="rotate(-20 98 42)" />
              <ellipse cx="86" cy="86" rx="2.5" ry="5.5" transform="rotate(48 86 86)" />
              <ellipse cx="96" cy="92" rx="2.3" ry="5" transform="rotate(-15 96 92)" />
            </g>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#grain-motif-pattern)" />
      </svg>

      {/* Curved Branch-Themed Narrow Header (Slide Left/Right or Dropdown to Switch Branch) */}
      <header
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (!t) return;
          headerSwipeRef.current = { x: t.clientX, y: t.clientY, active: true };
        }}
        onTouchEnd={(e) => {
          const start = headerSwipeRef.current;
          headerSwipeRef.current = null;
          const t = e.changedTouches[0];
          if (!start?.active || !t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.35) {
            shiftModuleBySwipe(dx < 0 ? 'next' : 'prev');
          }
        }}
        onPointerDown={(e) => {
          if (e.pointerType !== 'mouse' || e.button !== 0) return;
          headerSwipeRef.current = { x: e.clientX, y: e.clientY, active: true };
        }}
        onPointerUp={(e) => {
          if (e.pointerType !== 'mouse') return;
          const start = headerSwipeRef.current;
          headerSwipeRef.current = null;
          if (!start?.active) return;
          const dx = e.clientX - start.x;
          const dy = e.clientY - start.y;
          if (Math.abs(dx) > 75 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            shiftModuleBySwipe(dx < 0 ? 'next' : 'prev');
          }
        }}
        className={`no-print sticky top-0 z-40 bg-gradient-to-br ${moduleTheme.headerGradient} text-white pt-1.5 pb-2 px-3 sm:px-5 shadow-md transition-colors duration-300 select-none`}
      >
        {/* Decorative rural crop fields layer (overflow-hidden kept inside so dropdown never clips) */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <svg
            viewBox="0 0 1440 130"
            preserveAspectRatio="none"
            className="pointer-events-none absolute bottom-0 left-0 right-0 h-5 w-full opacity-75"
          >
            <path
              fill="#ffffff"
              fillOpacity="0.18"
              d="M0,96L96,80C192,64,384,32,576,42.7C768,53,960,107,1152,106.7C1344,107,1400,69,1440,53.3L1440,130L0,130Z"
            />
            <path
              fill={moduleTheme.waveDarkFill}
              fillOpacity="0.28"
              d="M0,114L144,96C288,78,576,46,864,58C1152,70,1344,102,1440,114L1440,130L0,130Z"
            />
            <g fill="#ffffff" fillOpacity="0.18">
              <path d="M180 105 L202 88 L224 105 L224 122 L180 122 Z" />
              <path d="M1195 104 L1215 90 L1235 104 L1235 120 L1195 120 Z" />
            </g>
            <g stroke="#ffffff" strokeOpacity="0.22" strokeWidth="1.6" fill="none" strokeLinecap="round">
              <path d="M90 124 C95 106, 102 92, 110 78" />
              <path d="M104 92 L96 86 M101 100 L110 95 M97 109 L89 103" />
              <path d="M1320 124 C1325 106, 1332 92, 1340 78" />
              <path d="M1334 92 L1326 86 M1331 100 L1340 95 M1327 109 L1319 103" />
            </g>
          </svg>
        </div>

        <div className="relative z-10 max-w-6xl mx-auto">
          <div className="flex items-center justify-between gap-2">
            {/* Avatar + Name + (Upazila-only Balance Toggle Pill) */}
            <div className="flex items-center gap-2 min-w-0">
              {appModule === 'upazila' && store.googleUser?.photoURL ? (
                <img
                  src={store.googleUser.photoURL}
                  alt={officerTitle}
                  referrerPolicy="no-referrer"
                  className="h-8 w-8 sm:h-9 sm:w-9 rounded-full object-cover ring-2 ring-white/60 shrink-0 bg-white/10"
                />
              ) : appModule === 'lsd' ? (
                <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-white/15 ring-2 ring-white/50 flex items-center justify-center shrink-0">
                  <Warehouse className="h-4.5 w-4.5 text-white" />
                </div>
              ) : appModule === 'accounts' ? (
                <div className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl bg-white/15 ring-2 ring-white/50 flex items-center justify-center shrink-0">
                  <Coins className="h-4.5 w-4.5 text-white" />
                </div>
              ) : (
                <img
                  src="/icon.svg"
                  alt="খাদ্যশস্য বরাদ্দ ও বিতরণ"
                  className="h-8 w-8 sm:h-9 sm:w-9 rounded-xl object-cover ring-2 ring-white/70 shrink-0 shadow-sm bg-[#0D6E4E]"
                />
              )}

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs sm:text-sm font-bold leading-tight truncate max-w-[185px] sm:max-w-none">
                    {appModule === 'lsd'
                      ? store.db.lsdSettings?.lsdName || 'শিকারপুর এলএসডি'
                      : appModule === 'accounts'
                        ? 'হিসাব ও অর্থ শাখা'
                        : officerTitle}
                  </p>

                  {/* Upazila-only Compact Inline Eye Pill */}
                  {appModule === 'upazila' &&
                    (!balanceExpanded ? (
                      <button
                        type="button"
                        onClick={() => setBalanceExpanded(true)}
                        className="inline-flex items-center gap-1 rounded-full bg-white text-[#E2136E] pl-1 pr-2.5 py-0.5 text-[11px] font-bold shadow-xs hover:bg-rose-50 transition-colors cursor-pointer min-h-[24px]"
                      >
                        <span className="h-4 w-4 rounded-full bg-[#E2136E] text-white flex items-center justify-center shrink-0">
                          <Eye className="h-2.5 w-2.5" />
                        </span>
                        <span>দেখুন</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-1 rounded-full bg-white text-[#E2136E] pl-1 pr-1 py-0.5 text-[11px] font-bold shadow-xs min-h-[24px]">
                        <button
                          type="button"
                          onClick={() => {
                            setDoInitialCategory('ALL');
                            setDoLockedCategory(null);
                            setDoTab('do-issue');
                            setSection('do');
                          }}
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-bold cursor-pointer whitespace-nowrap tabular-nums ${
                            pendingSummary.stageTotals.do > 0.0005
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-900'
                              : 'bg-rose-50 hover:bg-rose-100 text-[#E2136E]'
                          }`}
                        >
                          <Clock className="h-3 w-3 shrink-0 text-amber-600" />
                          <span>ডিও: {formatBnQty(pendingSummary.stageTotals.do)} মে.টন</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBalanceExpanded(false)}
                          aria-label="লুকান"
                          className="h-4 w-4 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    ))}
                </div>
                <p className={`text-[10px] sm:text-[11px] ${moduleTheme.subtitleText} leading-tight truncate`}>
                  {appModule === 'lsd'
                    ? 'খাদ্য গুদামের মজুদ, বিতরণ ও পাক্ষিক প্রতিবেদন'
                    : store.db.officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়'}
                </p>
                <div
                  className="mt-0.5 flex items-center gap-1"
                  onTouchStart={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="relative inline-flex items-center gap-1 rounded-full bg-black/20 hover:bg-black/30 border border-white/25 px-2 py-0.5 text-[10px] sm:text-[10.5px] font-bold text-white cursor-pointer transition-colors">
                    <span className="opacity-90 pointer-events-none">অর্থবছর:</span>
                    <span className="pointer-events-none tabular-nums">
                      {formatShortFyLabel(selectedFy)}
                    </span>
                    <ChevronDown className="h-2.5 w-2.5 opacity-90 pointer-events-none" />
                    <select
                      aria-label="অর্থবছর পরিবর্তন করুন"
                      value={selectedFy}
                      onChange={(e) => setSelectedFy(e.target.value)}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer text-slate-900"
                    >
                      {appModule !== 'accounts' && (
                        <option value="ALL">সকল অর্থবছর</option>
                      )}
                      {headerFyOptions.map((fy) => (
                        <option key={`hdr-fy-${fy}`} value={fy}>
                          {fy}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Compact Actions: Voice, AI Letter, Search, Sync & Single Hidden-Branch Dropdown */}
            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              <div className="hidden sm:block">
                <PWAInstallButton />
              </div>
              <button
                type="button"
                onClick={() => setVoiceModalOpen(true)}
                aria-label="ভয়েস কমান্ড"
                title="বাংলা ও বাংলিশ ভয়েস কমান্ড"
                className={`h-7 sm:h-8 px-2 rounded-full bg-white ${moduleTheme.accentText} inline-flex items-center gap-1 shadow-xs ${moduleTheme.softHover} cursor-pointer transition-colors font-bold text-[11px]`}
              >
                <Mic className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">ভয়েস</span>
              </button>
              <button
                type="button"
                onClick={() => openAiStudio('writer')}
                aria-label="AI পত্র ও OCR"
                title="AI পত্র, টেমপ্লেট ও OCR"
                className={`h-7 sm:h-8 px-2 rounded-full ${
                  appModule === 'upazila' && section === 'ai'
                    ? 'bg-amber-300 text-slate-900'
                    : `bg-white ${moduleTheme.accentText} ${moduleTheme.softHover}`
                } inline-flex items-center gap-1 shadow-xs cursor-pointer transition-colors font-bold text-[11px]`}
              >
                <Wand2 className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">AI পত্র</span>
              </button>
              {appModule === 'upazila' && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setSearchOpen(true);
                  }}
                  aria-label="খুঁজুন"
                  title="দ্রুত খুঁজুন"
                  className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-white ${moduleTheme.accentText} flex items-center justify-center shadow-xs ${moduleTheme.softHover} cursor-pointer transition-colors`}
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void handleQuickRefresh()}
                aria-label="সিঙ্ক করুন"
                title="গুগল শিট রিফ্রেশ"
                className={`h-7 w-7 sm:h-8 sm:w-8 rounded-full bg-white ${moduleTheme.accentText} flex items-center justify-center shadow-xs ${moduleTheme.softHover} cursor-pointer transition-colors`}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${store.isSyncingSheets ? 'animate-spin' : ''}`} />
              </button>

              <button
                type="button"
                onClick={() => {
                  setPendingQueueBranch('all');
                  setPendingQueueOpen(true);
                  void refreshCollabSubmissions();
                }}
                aria-label="পেন্ডিং অনুমোদন"
                title="এন্ট্রি ইউজারের জমা দেওয়া পেন্ডিং এন্ট্রি অনুমোদন"
                className={`relative h-7 sm:h-8 px-2 rounded-full ${
                  collabPendingCounts.total > 0
                    ? 'bg-amber-300 text-slate-950 hover:bg-amber-200'
                    : `bg-white ${moduleTheme.accentText} ${moduleTheme.softHover}`
                } inline-flex items-center gap-1 shadow-xs cursor-pointer transition-colors font-bold text-[11px]`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden md:inline">অনুমোদন</span>
                {collabPendingCounts.total > 0 && (
                  <span className="rounded-full bg-rose-600 text-white px-1.5 py-0.5 text-[9.5px] font-extrabold leading-none tabular-nums">
                    {toBnDigits(collabPendingCounts.total)}
                  </span>
                )}
              </button>

              {/* Single Branch Dropdown Button (No Branch Icon/Name Shown Until Touched) */}
              <div ref={moduleDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => setModuleMenuOpen((o) => !o)}
                  aria-expanded={moduleMenuOpen}
                  aria-haspopup="listbox"
                  aria-label="শাখা পরিবর্তন করুন"
                  title="শাখা নির্বাচন (অথবা হেডার বামে/ডানে স্লাইড করুন)"
                  className="h-7 sm:h-8 px-2 rounded-full bg-black/25 hover:bg-black/35 border border-white/25 text-white inline-flex items-center gap-1 text-[11px] font-bold shadow-xs cursor-pointer transition-colors"
                >
                  <span>শাখা</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      moduleMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {moduleMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="শাখাসমূহ"
                    className="absolute right-0 top-full mt-1.5 w-52 rounded-2xl bg-white text-slate-800 shadow-xl border border-slate-200 p-1.5 z-50"
                  >
                    {(
                      [
                        { key: 'upazila', label: 'উপজেলা' },
                        { key: 'lsd', label: 'এলএসডি' },
                        { key: 'accounts', label: 'অর্থ' },
                      ] as const
                    ).map((m) => {
                      const active = appModule === m.key;
                      const btnTheme = MODULE_THEMES[m.key];
                      return (
                        <button
                          key={m.key}
                          type="button"
                          role="option"
                          aria-selected={active}
                          onClick={() => {
                            startTransition(() => {
                              setAppModule(m.key);
                              setSearchOpen(false);
                              setModuleMenuOpen(false);
                            });
                          }}
                          className={`w-full min-h-[38px] flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                            active
                              ? `${btnTheme.mobileActiveBg} ${btnTheme.accentText}`
                              : 'text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <span>{m.label}</span>
                          {active && <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                    <div className="my-1 border-t border-slate-100" />
                    <button
                      type="button"
                      onClick={() => {
                        setModuleMenuOpen(false);
                        setPendingQueueBranch('all');
                        setPendingQueueOpen(true);
                        void refreshCollabSubmissions();
                      }}
                      className="w-full min-h-[36px] flex items-center justify-between rounded-xl px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-50 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <UserCheck className="h-3.5 w-3.5" />
                        <span>পেন্ডিং অনুমোদন</span>
                      </span>
                      {collabPendingCounts.total > 0 && (
                        <span className="rounded-full bg-amber-500 text-white px-1.5 py-0.5 text-[10px] font-bold">
                          {toBnDigits(collabPendingCounts.total)}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModuleMenuOpen(false);
                        setAppModule('upazila');
                        setSettingsTab('admin');
                        setSection('settings');
                      }}
                      className="w-full min-h-[36px] flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#E2136E]" />
                      <span>অ্যাডমিন / ইউজার অ্যাক্সেস</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setModuleMenuOpen(false);
                        setEntryLoginOpen(true);
                      }}
                      className="w-full min-h-[36px] flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-50 cursor-pointer"
                    >
                      <LogIn className="h-3.5 w-3.5" />
                      <span>এন্ট্রি ইউজার লগইন</span>
                    </button>
                    <div className="mt-1 pt-1 border-t border-slate-100 px-2 py-0.5 text-[10px] text-slate-400 text-center">
                      হেডার স্লাইড করেও বদলানো যায়
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Mobile PWA Install Pill + Live Sheet Sync Status & Optional Sync Toast */}
          <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5">
            <div className="sm:hidden">
              <PWAInstallButton />
            </div>

            {(store.sheetSyncState !== 'unlinked' ||
              countAllocationDatabaseRecords(store.db) > 0) && (
              <div className="flex items-center gap-1.5">
                {!isOnline ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 border border-white/25 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                    <CheckCircle2 className="h-3 w-3 text-emerald-200" />
                    <span>
                      {store.hasPendingSheetSync
                        ? 'অফলাইন · ফোনে সেভ আছে (নেট পেলে সিঙ্ক হবে)'
                        : 'অফলাইন · ফোনে সংরক্ষিত'}
                    </span>
                  </span>
                ) : store.sheetSyncState === 'syncing' ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    <span>শিটে সেভ হচ্ছে...</span>
                  </span>
                ) : store.sheetSyncState === 'unlinked' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppModule('upazila');
                      setSettingsTab('sheets');
                      setSection('settings');
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-300 hover:bg-amber-200 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-900 shadow-xs cursor-pointer"
                  >
                    <CloudUpload className="h-3 w-3" />
                    <span>Google Sheet সংযুক্ত করুন</span>
                  </button>
                ) : store.sheetSyncState === 'needs_auth' ? (
                  <button
                    type="button"
                    onClick={() => void handleQuickRefresh()}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-300 hover:bg-amber-200 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-900 shadow-xs cursor-pointer"
                  >
                    <CloudUpload className="h-3 w-3" />
                    <span>নতুন এন্ট্রি শিটে পাঠান (সাইন-ইন)</span>
                  </button>
                ) : store.sheetSyncState === 'needs_write_confirm' ||
                  store.sheetSyncState === 'pending_push' ? (
                  <button
                    type="button"
                    onClick={() => void handleQuickRefresh()}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-300 hover:bg-amber-200 px-2.5 py-0.5 text-[10.5px] font-bold text-slate-900 shadow-xs cursor-pointer"
                  >
                    <CloudUpload className="h-3 w-3" />
                    <span>অপেক্ষমাণ এন্ট্রি শিটে সেভ করুন</span>
                  </button>
                ) : store.sheetSyncState === 'error' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setAppModule('upazila');
                      setSettingsTab('sheets');
                      setSection('settings');
                    }}
                    className="inline-flex items-center gap-1 rounded-full bg-white/90 hover:bg-white px-2.5 py-0.5 text-[10.5px] font-bold text-rose-800 cursor-pointer"
                  >
                    <span>শিট সিঙ্ক ত্রুটি · দেখুন</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/20 border border-emerald-200/35 px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                    <CheckCircle2 className="h-3 w-3 text-emerald-200" />
                    <span>Google Sheet সিঙ্কড</span>
                  </span>
                )}
              </div>
            )}

            {syncNotice && (
              <div className="ml-auto rounded-full bg-white/20 backdrop-blur-sm px-2.5 py-0.5 text-[10.5px] font-bold text-white">
                {syncNotice}
              </div>
            )}
          </div>

          {/* Desktop Horizontal Navigation Bar (Strictly Isolated Per Active Module) */}
          {appModule === 'upazila' && (
            <nav
              aria-label="মূল মেনু"
              className={`hidden lg:flex items-center gap-1.5 mt-1.5 pt-1.5 border-t ${moduleTheme.navDivider}`}
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.key;
                const doPending = item.key === 'do' ? pendingSummary.stageTotals.do : 0;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSwitchSection(item.key)}
                    className={`min-h-[30px] inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold transition-all cursor-pointer ${
                      active
                        ? `bg-white ${moduleTheme.accentText} shadow-sm`
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                    {doPending > 0.0005 && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-300 text-slate-900 px-1.5 py-0.5 text-[9.5px] font-bold leading-none tabular-nums">
                        {formatCompactBnMt(doPending)} মে.টন
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          )}
          {appModule === 'lsd' && (
            <nav
              aria-label="এলএসডি মেনু"
              className={`hidden lg:flex items-center gap-1.5 mt-1.5 pt-1.5 border-t ${moduleTheme.navDivider}`}
            >
              {lsdNavItems.map((item) => {
                const Icon = item.icon;
                const active = lsdTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => startTransition(() => setLsdTab(item.key))}
                    className={`min-h-[30px] inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold transition-all cursor-pointer ${
                      active
                        ? `bg-white ${moduleTheme.accentText} shadow-sm`
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
          {appModule === 'accounts' && (
            <nav
              aria-label="অর্থ মেনু"
              className={`hidden lg:flex items-center gap-1.5 mt-1.5 pt-1.5 border-t ${moduleTheme.navDivider}`}
            >
              {[
                ...accountsNavItems,
                { key: 'settings' as const, label: 'সেটিংস', icon: Settings },
              ].map((item) => {
                const Icon = item.icon;
                const active = accountsTab === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => startTransition(() => setAccountsTab(item.key))}
                    className={`min-h-[30px] inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-bold transition-all cursor-pointer ${
                      active
                        ? `bg-white ${moduleTheme.accentText} shadow-sm`
                        : 'bg-white/15 text-white hover:bg-white/25'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          )}
        </div>
      </header>

      {/* Main White Curved Canvas */}
      <main className="app-print-shell relative z-10 mt-2 sm:mt-2.5 flex-1 w-full max-w-6xl mx-auto px-0 sm:px-4">
        <div
          className={`app-print-canvas bg-white rounded-t-2xl sm:rounded-3xl ${moduleTheme.canvasShadow} border ${moduleTheme.canvasBorder} min-h-[calc(100vh-110px)] p-4 sm:p-6 transition-colors duration-300`}
        >
          {isOnline &&
            (store.sheetSyncState === 'needs_write_confirm' ||
              store.sheetSyncState === 'needs_auth' ||
              store.sheetSyncState === 'error' ||
              (store.sheetSyncState === 'unlinked' &&
                countAllocationDatabaseRecords(store.db) > 0)) &&
            (appModule !== 'upazila' || section !== 'settings') && (
              <div
                className={`no-print mb-4 rounded-2xl border px-3.5 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
                  store.sheetSyncState === 'error'
                    ? 'border-rose-300 bg-rose-50 text-rose-950'
                    : 'border-amber-300 bg-amber-50 text-amber-950'
                }`}
              >
                <div className="font-bold leading-snug">
                  {store.sheetSyncState === 'unlinked'
                    ? 'আপনার মূল Google Sheet এখনো সংযুক্ত নয় — ডান পাশের বাটনে ক্লিক করে শিট সংযুক্ত করুন যাতে সব এন্ট্রি সরাসরি শিটে সেভ হয়।'
                    : store.sheetSyncState === 'needs_write_confirm'
                      ? 'আপনার নতুন এন্ট্রি এখনো Google Sheet-এ যায়নি — প্রথমবার ডান পাশের বাটনে ক্লিক করে সেভ নিশ্চিত করুন (এরপর থেকে সব এন্ট্রি স্বয়ংক্রিয়ভাবে লাইভ সেভ হবে)।'
                      : store.sheetSyncState === 'needs_auth'
                        ? 'আপনার নতুন এন্ট্রি Google Sheet-এ পাঠাতে Google সাইন-ইন করুন।'
                        : store.sheetsConfig.lastSyncMessage ||
                          'Google Sheet-এ সেভ করা যায়নি।'}
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {store.sheetSyncState === 'unlinked' ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAppModule('upazila');
                        setSettingsTab('sheets');
                        setSection('settings');
                      }}
                      className="rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      Google Sheet সেটিংস খুলুন
                    </button>
                  ) : store.sheetSyncState === 'needs_auth' ? (
                    <>
                      <button
                        type="button"
                        disabled={store.isGoogleSigningIn}
                        onClick={() => void store.handleGoogleSignIn()}
                        className="rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                      >
                        সাইন-ইন ও শিটে পাঠান
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAppModule('upazila');
                          setSettingsTab('sheets');
                          setSection('settings');
                        }}
                        className="rounded-xl border border-amber-400 bg-white hover:bg-amber-100 px-3 py-1.5 text-[11px] font-bold text-amber-950 cursor-pointer"
                      >
                        সেটিংস (৪ নং ঘর)
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={store.isSyncingSheets}
                        onClick={() =>
                          void (store.sheetSyncState === 'needs_write_confirm'
                            ? store.requestPushToGoogleSheet()
                            : store.pushToGoogleSheet())
                        }
                        className={`rounded-xl px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer ${
                          store.sheetSyncState === 'error'
                            ? 'bg-rose-700 hover:bg-rose-800'
                            : 'bg-amber-600 hover:bg-amber-700'
                        }`}
                      >
                        {store.sheetSyncState === 'error'
                          ? 'আবার শিটে পাঠান'
                          : 'এখনই Google Sheet-এ সেভ করুন'}
                      </button>
                      {store.sheetSyncState === 'error' && (
                        <button
                          type="button"
                          onClick={() => {
                            setAppModule('upazila');
                            setSettingsTab('sheets');
                            setSection('settings');
                          }}
                          className="rounded-xl border border-rose-300 bg-white hover:bg-rose-100 px-3 py-1.5 text-[11px] font-bold text-rose-900 cursor-pointer"
                        >
                          সেটিংস দেখুন
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            )}

          {/* MODULE: এলএসডি (Isolated Standalone LSD Workspace) */}
          {appModule === 'lsd' && (
            <LsdWorkspaceView
              db={store.db}
              activeTab={lsdTab}
              onChangeTab={setLsdTab}
              controlledFy={selectedFy}
              sheetSyncState={store.sheetSyncState}
              isSyncingSheets={store.isSyncingSheets}
              isGoogleSigningIn={store.isGoogleSigningIn}
              hasGoogleToken={store.hasGoogleToken}
              spreadsheetName={store.sheetsConfig.spreadsheetName}
              hasPendingSheetSync={store.hasPendingSheetSync}
              lastSyncMessage={store.sheetsConfig.lastSyncMessage}
              onGoogleSignIn={store.handleGoogleSignIn}
              onSaveToSheet={() =>
                store.sheetSyncState === 'needs_write_confirm'
                  ? store.requestPushToGoogleSheet()
                  : store.pushToGoogleSheet()
              }
              onSyncFromSheet={() => store.syncFromGoogleSheet()}
              onOpenSheetSettings={() => {
                setAppModule('upazila');
                setSettingsTab('sheets');
                setSection('settings');
              }}
              onSaveReceiptSector={store.saveLsdReceiptSector}
              onDeleteReceiptSector={store.deleteLsdReceiptSector}
              onSaveKhamarsBatch={store.saveLsdKhamarsBatch}
              onUpdateKhamar={store.updateLsdKhamar}
              onDeleteKhamar={store.deleteLsdKhamar}
              onAdjustShortfall={store.adjustLsdKhamarShortfall}
              onRecordDelivery={store.recordLsdDelivery}
              onRecordKhamalDirectDelivery={store.recordLsdKhamalDirectDelivery}
              onRecordVInvoiceTransfer={store.recordLsdVInvoiceTransfer}
              onRecordPaddyCrushing={store.recordLsdPaddyCrushing}
              onUpdateDelivery={store.updateLsdDelivery}
              onRevertDeliveryToPending={store.revertLsdDeliveryToPending}
              onDeleteDelivery={store.deleteLsdDelivery}
              onSaveEmptyBagsBatch={store.saveLsdEmptyBagsBatch}
              onUpdateEmptyBag={store.updateLsdEmptyBag}
              onDeleteEmptyBag={store.deleteLsdEmptyBag}
              onUpdateLsdSettings={store.updateLsdSettings}
              onSaveReportMemo={store.saveReportMemo}
              onUpdateTemplate={store.updateReportTemplate}
              onResetTemplate={store.resetReportTemplate}
              onUpdateOfficer={store.updateOfficerProfile}
              onSaveArchive={store.saveOfficialArchive}
              onUpdateArchiveIntentional={store.updateOfficialArchiveIntentional}
              onDeleteArchive={store.deleteOfficialArchive}
              pendingCollabCount={collabPendingCounts.lsd}
              onOpenCollabPending={() => {
                setPendingQueueBranch('lsd');
                setPendingQueueOpen(true);
                void refreshCollabSubmissions();
              }}
            />
          )}

          {/* MODULE: অর্থ (Isolated Standalone Accounts Workspace) */}
          {appModule === 'accounts' && (
            <AccountsWorkspaceView
              db={store.db}
              activeTab={accountsTab}
              onChangeTab={setAccountsTab}
              controlledFy={selectedFy === 'ALL' ? defaultFy : selectedFy}
              onChangeFy={setSelectedFy}
              googleUser={store.googleUser}
              hasGoogleToken={store.hasGoogleToken}
              isSyncingSheets={store.isSyncingSheets}
              onGoogleSignIn={store.handleGoogleSignIn}
              onPushToSheet={store.requestPushToGoogleSheet}
              onUpdateOfficer={store.updateOfficerProfile}
              onUpdateSettings={store.updateAccountsSettings}
              onSaveProcRatesForFy={store.saveAccountsProcRatesForFy}
              onAddSector={store.addAccountsSector}
              onDeleteSector={store.deleteAccountsSector}
              onSaveTaxRates={store.saveAccountsTaxRates}
              onSaveReg1Rows={store.saveAccountsReg1Rows}
              onSaveBill={store.saveAccountsBill}
              onDeleteBill={store.deleteAccountsBill}
              onSaveSalaryRows={store.saveAccountsSalaryRows}
              onSavePayMasterEntry={store.saveAccountsPayMasterEntry}
              onDeletePayMasterEntry={store.deleteAccountsPayMasterEntry}
              onSaveKhaEntries={store.saveAccountsKhaEntries}
              onSaveMexpMonth={store.saveAccountsMexpMonth}
              onSaveNotesPrefix={store.saveAccountsNotesPrefix}
              onScanDriveSheets={store.scanOldAccountsDriveSheets}
              onImportOldSheet={store.importOldAccountsSpreadsheet}
              pendingCollabCount={collabPendingCounts.accounts}
              onOpenCollabPending={() => {
                setPendingQueueBranch('accounts');
                setPendingQueueOpen(true);
                void refreshCollabSubmissions();
              }}
            />
          )}

          {/* MODULE: উপজেলা — SECTION 1: বরাদ্দ এন্ট্রি */}
          {appModule === 'upazila' && section === 'entry' && (
            <>
              {showPendingWorkspace ? (
                <PendingProjectsWorkspace
                  db={store.db}
                  controlledFy={selectedFy}
                  isUnlocked={isProjectUnlocked}
                  onUnlock={() => setIsProjectUnlocked(true)}
                  onLock={() => setIsProjectUnlocked(false)}
                  onUpdateOfficer={store.updateOfficerProfile}
                  getDCUsage={store.getDCUsage}
                  onSaveUNOBatch={store.saveUNOSuballocationBatch}
                  onUpdateUNOSub={store.updateUNOSuballocation}
                  onDeleteUNOSub={store.deleteUNOSuballocation}
                  onTransferProject={store.transferProject}
                  onUpdateProject={store.updateProject}
                  onDeleteProject={store.deleteProject}
                  onOpenUnoOtherCategory={(cat) => {
                    setShowPendingWorkspace(false);
                    setLockedEntryStage('uno');
                    setSelectedEntryCat(cat);
                  }}
                  onOpenDCStage={(cat) => {
                    setShowPendingWorkspace(false);
                    setLockedEntryStage('dc');
                    setSelectedEntryCat(cat);
                  }}
                  onBack={() => setShowPendingWorkspace(false)}
                />
              ) : selectedEntryCat ? (
                <CategoryEntryView
                  db={store.db}
                  controlledFy={selectedFy}
                  onChangeFy={setSelectedFy}
                  selectedCategory={selectedEntryCat}
                  lockedStage={lockedEntryStage}
                  initialJump={entryJumpMemo}
                  onConsumeInitialJump={() => setEntryJumpMemo(null)}
                  onBack={() => {
                    setSelectedEntryCat(null);
                    setLockedEntryStage(null);
                    setEntryJumpMemo(null);
                  }}
                  onSelectCategory={(cat) => setSelectedEntryCat(cat)}
                  getMinistryUsage={store.getMinistryUsage}
                  getDCUsage={store.getDCUsage}
                  onAddMinistry={store.addMinistryAllocation}
                  onUpdateMinistry={store.updateMinistryAllocation}
                  onDeleteMinistry={store.deleteMinistryAllocation}
                  onAddDC={store.addDCAllocation}
                  onUpdateDC={store.updateDCAllocation}
                  onDeleteDC={store.deleteDCAllocation}
                  onAddProjectsToDC={store.addProjectsToDC}
                  onSaveDealerBatch={store.saveDealerSuballocationBatch}
                  onUpdateDealerSub={store.updateDealerSuballocation}
                  onDeleteDealerSub={store.deleteDealerSuballocation}
                  onSaveUNOBatch={store.saveUNOSuballocationBatch}
                  onUpdateUNOSub={store.updateUNOSuballocation}
                  onDeleteUNOSub={store.deleteUNOSuballocation}
                  onSaveDOBook={store.saveDOBook}
                  onUpdateDOBook={store.updateDOBook}
                  onDeleteDOBook={store.deleteDOBook}
                  verifyChallan={store.verifyChallanForRecipient}
                  onIssueDOBatch={store.issueDOBatch}
                  onUpdateDOIssue={store.updateDOIssue}
                  onDeleteDOIssue={store.deleteDOIssue}
                  onRelinkChallan={store.relinkChallan}
                  onOpenRegister={(regId) => {
                    setActiveRegisterId(regId);
                    setRegisterOpenTrigger((n) => n + 1);
                    setSection('registers');
                  }}
                  onOpenDOIssue={() => {
                    setDoInitialCategory(selectedEntryCat);
                    setDoLockedCategory(null);
                    setDoTab('do-issue');
                    setSection('do');
                  }}
                  isProjectUnlocked={isProjectUnlocked}
                  onUnlockProjectEntry={() => setIsProjectUnlocked(true)}
                  onLockProjectEntry={() => setIsProjectUnlocked(false)}
                  onUpdateOfficer={store.updateOfficerProfile}
                  onTransferProject={store.transferProject}
                  onUpdateProject={store.updateProject}
                  onDeleteProject={store.deleteProject}
                  onOpenPendingProjectsWorkspace={handleOpenPendingWorkspace}
                />
              ) : (
                <div className="space-y-5">
                  {/* Top Horizontally Scrollable Stage Strip + Pending Projects Button */}
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-bold text-slate-500">
                        বরাদ্দ ধাপ নির্বাচন করুন (বামে/ডানে স্ক্রল করুন)
                      </span>
                      <span className="text-[11px] font-bold text-[#E2136E] tabular-nums">
                        {toBnDigits(stageCategories.length)}টি খাত
                      </span>
                    </div>

                    <div
                      role="tablist"
                      aria-label="বরাদ্দ ধাপসমূহ"
                      className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1.5 pt-1"
                    >
                      {TOP_STAGE_TABS.map((tab) => {
                        const isActive = activeStage === tab.key;
                        const stagePending = pendingSummary.stageTotals[tab.key] || 0;
                        const stageKernelHint = pendingSummary.anyKernelExist ? 'কার্নেল' : undefined;
                        const stageTol = qtyToleranceByGrain(stageKernelHint);
                        return (
                          <button
                            key={tab.key}
                            ref={(el) => {
                              stageTabRefs.current[tab.key] = el;
                            }}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            onClick={() => handleSelectStageTab(tab.key)}
                            className={`min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold border transition-all cursor-pointer ${
                              isActive
                                ? 'bg-[#E2136E] text-white border-[#E2136E] shadow-sm'
                                : 'bg-rose-50/70 text-[#C81060] border-rose-200/80 hover:bg-rose-100/70'
                            }`}
                          >
                            <span>{tab.label}</span>
                            {stagePending > stageTol && (
                              <span
                                title={`${formatBnQty(stagePending, stageKernelHint)} মে.টন পেন্ডিং`}
                                className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums ${
                                  isActive
                                    ? 'bg-amber-300 text-slate-900'
                                    : 'bg-amber-100 text-amber-900 border border-amber-300'
                                }`}
                              >
                                <Clock className="h-2.5 w-2.5 shrink-0" />
                                <span>{formatCompactBnMt(stagePending, stageKernelHint)} মে.টন</span>
                              </span>
                            )}
                          </button>
                        );
                      })}

                      {/* Direct Top Menu Bar Button for Pending Projects */}
                      <button
                        type="button"
                        onClick={handleOpenPendingWorkspace}
                        className="min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs sm:text-sm font-bold border border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 shadow-xs transition-all cursor-pointer"
                      >
                        <FolderKanban className="h-4 w-4 text-amber-700 shrink-0" />
                        <span>পেন্ডিং প্রকল্প</span>
                        {Boolean((store.db.officer.lockPin || '').trim()) && !isProjectUnlocked && (
                          <Lock className="h-3 w-3 text-[#E2136E] shrink-0" />
                        )}
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-500 text-white px-1.5 py-0.5 text-[10px] font-bold leading-none tabular-nums">
                          {toBnDigits(pendingProjectList.length)}টি
                        </span>
                      </button>
                    </div>

                    <p className="mt-1.5 text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                      <span>{TOP_STAGE_TABS.find((t) => t.key === activeStage)?.shortDesc}</span>
                      {(pendingSummary.stageTotals[activeStage] || 0) > qtyToleranceByGrain(pendingSummary.anyKernelExist ? 'কার্নেল' : undefined) && (
                        <span className="inline-flex items-center gap-1 font-bold text-amber-700">
                          · মোট পেন্ডিং: {formatCompactBnMt(pendingSummary.stageTotals[activeStage], pendingSummary.anyKernelExist ? 'কার্নেল' : undefined)} মে.টন
                        </span>
                      )}
                    </p>
                  </div>

                  {/* Horizontally Swipeable 5-Stage Submenu Carousel (scroll left/right switches top stage menu one by one) */}
                  <div>
                    <div
                      ref={submenuPagerRef}
                      onScroll={handleSubmenuPagerScroll}
                      onMouseDown={(e) => {
                        if (e.button !== 0 || !submenuPagerRef.current) return;
                        pagerDragRef.current = {
                          active: true,
                          startX: e.clientX,
                          startScrollLeft: submenuPagerRef.current.scrollLeft,
                          moved: false,
                        };
                        setIsDraggingPager(true);
                      }}
                      onMouseMove={(e) => {
                        if (!pagerDragRef.current.active || !submenuPagerRef.current) return;
                        const dx = e.clientX - pagerDragRef.current.startX;
                        if (Math.abs(dx) > 6) {
                          pagerDragRef.current.moved = true;
                        }
                        if (pagerDragRef.current.moved) {
                          submenuPagerRef.current.scrollLeft =
                            pagerDragRef.current.startScrollLeft - dx;
                        }
                      }}
                      onMouseUp={finishPagerMouseDrag}
                      onMouseLeave={finishPagerMouseDrag}
                      onClickCapture={(e) => {
                        if (pagerDragRef.current.moved) {
                          e.preventDefault();
                          e.stopPropagation();
                          pagerDragRef.current.moved = false;
                        }
                      }}
                      className={`no-scrollbar flex items-start overflow-x-auto select-none ${
                        isDraggingPager
                          ? 'snap-none cursor-grabbing'
                          : 'snap-x snap-mandatory cursor-grab sm:cursor-default'
                      }`}
                    >
                      {TOP_STAGE_TABS.map((stageTab) => {
                        const cats = getCategoriesForStage(stageTab.key);
                        return (
                          <div
                            key={stageTab.key}
                            className="w-full shrink-0 snap-center snap-always"
                          >
                            <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2.5">
                              {cats.map((catMeta) => {
                                const style = CATEGORY_ICON_STYLE[catMeta.category];
                                const Icon = style.icon;
                                const catPending =
                                  pendingSummary.byStage[stageTab.key]?.[catMeta.category] || 0;
                                const isCompleted = Boolean(
                                  pendingSummary.completedByStage[stageTab.key]?.[catMeta.category]
                                );
                                const catKernelHint = pendingSummary.kernelCats.has(catMeta.category)
                                  ? 'কার্নেল'
                                  : undefined;
                                const catTol = qtyToleranceByGrain(catKernelHint);
                                return (
                                  <button
                                    key={`${stageTab.key}-${catMeta.id}`}
                                    type="button"
                                    onClick={() => {
                                      startTransition(() => {
                                        setActiveStage(stageTab.key);
                                        if (stageTab.key === 'do') {
                                          setDoInitialCategory(catMeta.category);
                                          setDoLockedCategory(catMeta.category);
                                          setDoTab('do-issue');
                                          setSection('do');
                                        } else {
                                          setLockedEntryStage(stageTab.key);
                                          setSelectedEntryCat(catMeta.category);
                                          setSection('entry');
                                        }
                                      });
                                    }}
                                    className="group flex flex-col items-center text-center gap-1.5 p-1.5 pt-3 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[100px]"
                                  >
                                    <div className="relative inline-flex items-center justify-center">
                                      <span
                                        className={`h-16 w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${style.bg} ${
                                          catPending > catTol
                                            ? 'ring-2 ring-amber-400/75 ring-offset-1'
                                            : ''
                                        }`}
                                      >
                                        <Icon className={`h-7 w-7 ${style.fg}`} />
                                      </span>

                                      {catPending > catTol ? (
                                        <span
                                          title={`${formatBnQty(catPending, catKernelHint)} মে.টন পেন্ডিং`}
                                          className="absolute -top-2.5 left-1/2 -translate-x-1/2 inline-flex items-center gap-0.5 rounded-full bg-amber-500 text-white border border-white shadow-sm px-2 py-0.5 text-[10px] font-bold leading-none whitespace-nowrap tabular-nums z-10"
                                        >
                                          <Clock className="h-2.5 w-2.5 shrink-0" />
                                          <span>{formatCompactBnMt(catPending, catKernelHint)} মে.টন</span>
                                        </span>
                                      ) : isCompleted ? (
                                        <span
                                          title="সম্পন্ন"
                                          className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-emerald-600 text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10"
                                        >
                                          <CheckCircle2 className="h-3 w-3" />
                                        </span>
                                      ) : null}
                                    </div>
                                    <span className="text-xs sm:text-sm font-bold text-slate-800 leading-snug break-words">
                                      {catMeta.category}
                                    </span>
                                    {catPending > catTol && (
                                      <span className="text-[10.5px] font-bold text-amber-700 leading-none -mt-0.5">
                                        পেন্ডিং
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Stage Pager Indicator Dots */}
                    <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden="true">
                      {TOP_STAGE_TABS.map((stageTab) => {
                        const isCur = stageTab.key === activeStage;
                        return (
                          <button
                            key={`dot-${stageTab.key}`}
                            type="button"
                            tabIndex={-1}
                            onClick={() => handleSelectStageTab(stageTab.key)}
                            className={`h-1.5 rounded-full transition-all cursor-pointer ${
                              isCur ? 'w-5 bg-[#E2136E]' : 'w-1.5 bg-rose-200 hover:bg-rose-300'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {(!hasPopulatedAccountsData(store.db.accounts) ||
                    (store.db.ministryAllocations.length === 0 &&
                      store.db.doIssues.length === 0)) && (
                      <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs sm:text-sm font-bold text-emerald-950">
                            উৎস শিট (আর্থিক হিসাব রেকর্ড) থেকে সকল ডেটা এনে অ্যাপ পূরণ করুন
                          </div>
                          <p className="text-[11px] text-emerald-900/85 mt-0.5">
                            এক ক্লিকেই উৎস শিট থেকে অর্থ হিসাব ও অন্যান্য সংযুক্ত ডেটা এনে মূল অ্যাপের শিটে সেভ করুন।
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={store.isSyncingSheets || store.isGoogleSigningIn}
                            onClick={async () => {
                              const r = await store.importAllFromSourceSheet();
                              setSyncNotice(
                                r.ok
                                  ? r.message || 'উৎস শিট থেকে ডেটা পূরণ হয়েছে।'
                                  : r.error || 'ডেটা আনা যায়নি।'
                              );
                              window.setTimeout(() => setSyncNotice(null), 8000);
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${
                                store.isSyncingSheets || store.isGoogleSigningIn
                                  ? 'animate-spin'
                                  : ''
                              }`}
                            />
                            <span>উৎস শিট থেকে ডেটা পূরণ করুন</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSettingsTab('sheets');
                              setSection('settings');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-950 cursor-pointer"
                          >
                            <span>শিট সেটিংস</span>
                          </button>
                        </div>
                      </div>
                    )}

                  {/* Quick Features Strip */}
                  <div>
                    <h2 className="text-sm font-bold text-slate-800 mb-3">কুইক ফিচারসমূহ</h2>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                      <button
                        type="button"
                        onClick={handleOpenPendingWorkspace}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-amber-300 bg-amber-50/80 p-3 text-left hover:border-amber-400 hover:bg-amber-100/70 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0">
                          <FolderKanban className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 leading-snug">
                            পেন্ডিং প্রকল্প লোড
                          </span>
                          <span className="block text-[10.5px] font-bold text-amber-800 tabular-nums mt-0.5">
                            {toBnDigits(pendingProjectList.length)}টি · {formatCompactBnMt(totalPendingProjectsQty)} মে.টন
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveReportId('alloc-food');
                          setSection('reports');
                        }}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left hover:border-rose-300 hover:bg-rose-50/50 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-rose-100 text-[#E2136E] flex items-center justify-center shrink-0">
                          <FileSpreadsheet className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          খাদ্য বান্ধব বরাদ্দাদেশ
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setDoInitialCategory('ALL');
                          setDoLockedCategory(null);
                          setDoTab('do-book');
                          setSection('do');
                        }}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left hover:border-emerald-300 hover:bg-emerald-50/50 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                          <BookOpen className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          ডিও বই এন্ট্রি
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setActiveRegisterId('reg-challan');
                          setRegisterOpenTrigger((n) => n + 1);
                          setSection('registers');
                        }}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left hover:border-emerald-300 hover:bg-emerald-50/50 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                          <Receipt className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          চালান যাচাই রেজিস্টার
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setSettingsTab('sheets');
                          setSection('settings');
                        }}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 text-left hover:border-emerald-300 hover:bg-emerald-50/50 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center shrink-0">
                          <Building2 className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          গুগল শিট সিঙ্ক
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openAiStudio('writer')}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-rose-200 bg-rose-50/70 p-3 text-left hover:border-rose-300 hover:bg-rose-100/60 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-[#E2136E] text-white flex items-center justify-center shrink-0">
                          <Wand2 className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 leading-snug">
                            AI পত্র তৈরি
                          </span>
                          <span className="block text-[10.5px] font-bold text-[#B80D58] mt-0.5">
                            {toBnDigits((store.db.letterTemplates || []).length)}টি টেমপ্লেট
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openAiStudio('templates')}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 text-left hover:border-indigo-300 hover:bg-indigo-100/60 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-indigo-600 text-white flex items-center justify-center shrink-0">
                          <FileText className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          পত্রের টেমপ্লেট সেভ
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => openAiStudio('ocr', { ocrMode: 'auto' })}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-teal-200 bg-teal-50/70 p-3 text-left hover:border-teal-300 hover:bg-teal-100/60 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0">
                          <ScanText className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          চালান ও নথি OCR
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setVoiceModalOpen(true)}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-fuchsia-200 bg-fuchsia-50/70 p-3 text-left hover:border-fuchsia-300 hover:bg-fuchsia-100/60 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-fuchsia-600 text-white flex items-center justify-center shrink-0">
                          <Mic className="h-5 w-5" />
                        </span>
                        <span className="text-xs font-bold text-slate-800 leading-snug">
                          ভয়েস কমান্ড
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPendingQueueBranch('upazila');
                          setPendingQueueOpen(true);
                          void refreshCollabSubmissions();
                        }}
                        className={`min-h-[68px] flex items-center gap-2.5 rounded-2xl border p-3 text-left transition-colors cursor-pointer ${
                          collabPendingCounts.total > 0
                            ? 'border-amber-300 bg-amber-50 hover:bg-amber-100/80'
                            : 'border-slate-200 bg-slate-50/70 hover:border-rose-300 hover:bg-rose-50/50'
                        }`}
                      >
                        <span
                          className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 ${
                            collabPendingCounts.total > 0
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-700 text-white'
                          }`}
                        >
                          <ShieldCheck className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 leading-snug">
                            পেন্ডিং অনুমোদন
                          </span>
                          <span className="block text-[10.5px] font-bold text-amber-800 tabular-nums mt-0.5">
                            {collabPendingCounts.total > 0
                              ? `${toBnDigits(collabPendingCounts.total)}টি অপেক্ষমাণ`
                              : 'এন্ট্রি রিভিউ'}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setEntryLoginOpen(true)}
                        className="min-h-[68px] flex items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-3 text-left hover:border-emerald-300 hover:bg-emerald-100/60 transition-colors cursor-pointer"
                      >
                        <span className="h-10 w-10 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                          <LogIn className="h-5 w-5" />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-xs font-bold text-slate-900 leading-snug">
                            ইউজার লগইন
                          </span>
                          <span className="block text-[10.5px] font-semibold text-emerald-800 mt-0.5">
                            এন্ট্রি অপারেটর
                          </span>
                        </span>
                      </button>
                    </div>
                  </div>

                  {/* Auto-visible Graphical Dashboard below Home */}
                  <div id="home-dashboard" className="pt-4 border-t border-slate-200/80">
                    <DashboardView
                      db={store.db}
                      onSelectCategory={handleOpenCategoryFromDashboard}
                      onGoToDo={() => {
                        setDoInitialCategory('ALL');
                        setDoLockedCategory(null);
                        setDoTab('do-issue');
                        setSection('do');
                      }}
                      onGoToReports={() => setSection('reports')}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {/* SECTION 2: ডিও */}
          {appModule === 'upazila' && section === 'do' && (
            <DOWorkspaceView
              db={store.db}
              activeTab={doTab}
              onChangeTab={setDoTab}
              controlledFy={selectedFy}
              onChangeFy={setSelectedFy}
              initialCategory={doInitialCategory}
              lockedCategory={doLockedCategory}
              onBack={() => handleSwitchSection('entry')}
              onSaveDOBook={store.saveDOBook}
              onUpdateDOBook={store.updateDOBook}
              onDeleteDOBook={store.deleteDOBook}
              verifyChallan={store.verifyChallanForRecipient}
              onIssueDOBatch={store.issueDOBatch}
              onUpdateDOIssue={store.updateDOIssue}
              onDeleteDOIssue={store.deleteDOIssue}
              onRelinkChallan={store.relinkChallan}
            />
          )}

          {/* SECTION 3: রেজিস্টার */}
          {appModule === 'upazila' && section === 'registers' && (
            <RegistersView
              db={store.db}
              controlledFy={selectedFy}
              onChangeFy={setSelectedFy}
              activeRegisterId={activeRegisterId}
              openTrigger={registerOpenTrigger}
              onSelectRegister={setActiveRegisterId}
              onEditTemplate={(tplId) => handleEditTemplate(tplId, 'registers')}
              onChangeOrientation={handleChangeOrientation}
            />
          )}

          {/* SECTION 4: রিপোর্ট */}
          {appModule === 'upazila' && section === 'reports' && (
            <ReportsView
              db={store.db}
              controlledFy={selectedFy}
              onChangeFy={setSelectedFy}
              activeReportId={activeReportId}
              onSelectReport={setActiveReportId}
              onSaveReportMemo={store.saveReportMemo}
              onSaveAllocOrderForm={store.saveAllocOrderForm}
              onUpdateOfficer={store.updateOfficerProfile}
              onEditTemplate={(tplId) => handleEditTemplate(tplId, 'reports')}
              onChangeOrientation={handleChangeOrientation}
              onSaveArchive={store.saveOfficialArchive}
              onUpdateArchiveIntentional={store.updateOfficialArchiveIntentional}
              onDeleteArchive={store.deleteOfficialArchive}
            />
          )}

          {/* SECTION 4.5: AI পত্র, টেমপ্লেট ও OCR স্টুডিও */}
          {appModule === 'upazila' && section === 'ai' && (
            <AiLetterAndOcrView
              db={store.db}
              appContextSummary={appContextSummary}
              externalTrigger={externalAiTrigger}
              onSaveLetterTemplate={store.saveLetterTemplate}
              onDeleteLetterTemplate={store.deleteLetterTemplate}
              onResetDefaultLetterTemplates={store.resetDefaultLetterTemplates}
              onSaveGeneratedLetter={store.saveGeneratedLetter}
              onDeleteGeneratedLetter={store.deleteGeneratedLetter}
              onSaveChallan={store.saveChallan}
            />
          )}

          {/* SECTION 5: সেটিংস */}
          {appModule === 'upazila' && section === 'settings' && (
            <AllocationSettingsView
              db={store.db}
              sheetsConfig={store.sheetsConfig}
              activeTab={settingsTab}
              selectedTemplateId={selectedTemplateId}
              focusedTemplateOnly={templateEditReturnTo !== null}
              onBackFromFocusedTemplate={() => {
                const dest = templateEditReturnTo || 'reports';
                setTemplateEditReturnTo(null);
                setSection(dest);
              }}
              onChangeTab={setSettingsTab}
              onSelectTemplateId={setSelectedTemplateId}
              googleUser={store.googleUser}
              hasGoogleToken={store.hasGoogleToken}
              isGoogleSigningIn={store.isGoogleSigningIn}
              googleAuthError={store.googleAuthError}
              isSyncingSheets={store.isSyncingSheets}
              hasPendingSheetSync={store.hasPendingSheetSync}
              sheetSyncState={store.sheetSyncState}
              driveFiles={store.driveFiles}
              onGoogleSignIn={store.handleGoogleSignIn}
              onGoogleSignOut={store.handleGoogleSignOut}
              onCancelGoogleSignIn={store.cancelGoogleSignIn}
              onAutoDetectDrive={store.autoDetectAndSyncDriveSheets}
              onCreateMainSheet={store.createAndLinkMainSheet}
              onImportFromSourceSheet={store.importAllFromSourceSheet}
              onSyncFromSheet={(id, chId, chGas, mainGas) =>
                store.syncFromGoogleSheet(id, chId, chGas, undefined, mainGas)
              }
              onPushToSheet={store.requestPushToGoogleSheet}
              onUpdateSheetsConfig={(patch) =>
                store.setSheetsConfig((prev) => ({ ...prev, ...patch }))
              }
              onUpdateOfficer={store.updateOfficerProfile}
              onUpdateTemplate={store.updateReportTemplate}
              onResetTemplate={store.resetReportTemplate}
              onSaveFoodDealer={store.saveFoodDealer}
              onDeleteFoodDealer={store.deleteFoodDealer}
              onSaveOMSDealer={store.saveOMSDealer}
              onDeleteOMSDealer={store.deleteOMSDealer}
              onUpdateDealerTcbCards={store.updateDealerTcbCards}
              onSaveChairman={store.saveChairman}
              onDeleteChairman={store.deleteChairman}
              onSaveFireService={store.saveFireService}
              onDeleteFireService={store.deleteFireService}
              onSaveMiller={store.saveMiller}
              onDeleteMiller={store.deleteMiller}
              onSaveRate={store.saveRate}
              onExportBackup={store.exportBackupJson}
              onImportBackup={store.importBackupJson}
              snapshots={store.snapshots}
              onRecoverAndCleanChallans={store.recoverAndCleanChallans}
              onRecoverChallansFromSnapshot={store.recoverChallansFromSnapshot}
              onRestoreFullSnapshot={store.restoreFullSnapshot}
              onClearLocalData={store.clearAllLocalData}
              collabUser={collabUser}
              onAdminSessionChanged={() => {
                void refreshCollabSubmissions();
                if (getCollabAuthUser()?.role === 'admin') {
                  void publishMasterRef(buildSharedMasterReferenceBundle(store.db)).catch(() => {
                    // ignore
                  });
                }
              }}
            />
          )}
        </div>
      </main>

      {/* Desktop Branch-Themed Footer (Matches Active Branch Header Color) */}
      <footer
        className={`no-print hidden lg:block mt-5 bg-gradient-to-r ${moduleTheme.headerGradient} text-white border-t ${moduleTheme.navDivider} transition-colors duration-300`}
      >
        <div className="max-w-6xl mx-auto px-5 py-2.5 flex items-center justify-between gap-3 text-xs font-semibold">
          <span className="truncate">
            উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয় · {store.db.officer.officerPlace || 'উজিরপুর, বরিশাল'}
          </span>
          <span className="rounded-full bg-white/15 px-3 py-0.5 text-[11px] font-bold">
            {moduleTheme.branchLabel}
          </span>
        </div>
      </footer>

      {/* Mobile Fixed Bottom Navigation Bar (Matches Active Branch Header Color) */}
      <nav
        aria-label="মোবাইল ন্যাভিগেশন"
        className={`no-print lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-gradient-to-r ${moduleTheme.headerGradient} text-white border-t ${moduleTheme.navDivider} px-1 py-1.5 shadow-[0_-6px_20px_rgba(0,0,0,0.16)] transition-colors duration-300`}
      >
        {appModule === 'upazila' && (
          <div className="grid grid-cols-6 gap-0.5 max-w-lg mx-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              const doPending = item.key === 'do' ? pendingSummary.stageTotals.do : 0;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleSwitchSection(item.key)}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 transition-colors cursor-pointer ${
                    active
                      ? `${moduleTheme.accentText} ${moduleTheme.mobileActiveBg} shadow-sm`
                      : 'text-white/85 hover:text-white hover:bg-white/15'
                  }`}
                >
                  <div className="relative inline-flex items-center justify-center">
                    <Icon
                      className={`h-4 w-4 sm:h-5 sm:w-5 ${
                        active ? moduleTheme.accentText : 'text-white/90'
                      }`}
                    />
                    {doPending > qtyToleranceByGrain(pendingSummary.anyKernelExist ? 'কার্নেল' : undefined) && (
                      <span
                        title={`${formatBnQty(doPending, pendingSummary.anyKernelExist ? 'কার্নেল' : undefined)} মে.টন ডিও পেন্ডিং`}
                        className="absolute -top-1.5 -right-3 rounded-full bg-amber-400 text-slate-950 border border-white px-1 py-0.5 text-[8px] font-bold leading-none tabular-nums"
                      >
                        {formatCompactBnMt(doPending, pendingSummary.anyKernelExist ? 'কার্নেল' : undefined)}
                      </span>
                    )}
                  </div>
                  <span className="text-[9px] sm:text-[10px] font-bold leading-none whitespace-nowrap">
                    {item.mobileLabel || item.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {appModule === 'lsd' && (
          <div className="grid grid-cols-3 gap-1 max-w-md mx-auto">
            {lsdNavItems.map((item) => {
              const Icon = item.icon;
              const active = lsdTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => startTransition(() => setLsdTab(item.key))}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1 transition-colors cursor-pointer ${
                    active
                      ? `${moduleTheme.accentText} ${moduleTheme.mobileActiveBg} shadow-sm`
                      : 'text-white/85 hover:text-white hover:bg-white/15'
                  }`}
                >
                  <Icon
                    className={`h-5 w-5 ${active ? moduleTheme.accentText : 'text-white/90'}`}
                  />
                  <span className="text-[10.5px] font-bold leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        {appModule === 'accounts' && (
          <div className="grid grid-cols-6 gap-0.5 max-w-lg mx-auto">
            {accountsNavItems.map((item) => {
              const Icon = item.icon;
              const active = accountsTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => startTransition(() => setAccountsTab(item.key))}
                  className={`relative min-h-[48px] flex flex-col items-center justify-center gap-0.5 rounded-xl px-0.5 py-1 transition-colors cursor-pointer ${
                    active
                      ? `${moduleTheme.accentText} ${moduleTheme.mobileActiveBg} shadow-sm`
                      : 'text-white/85 hover:text-white hover:bg-white/15'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 sm:h-5 sm:w-5 ${
                      active ? moduleTheme.accentText : 'text-white/90'
                    }`}
                  />
                  <span className="text-[9px] sm:text-[10px] font-bold leading-none whitespace-nowrap">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </nav>

      {/* Quick Jump Search Modal (Upazila ONLY) */}
      {appModule === 'upazila' && searchOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="খাত, রেজিস্টার ও রিপোর্ট খুঁজুন"
          className="no-print fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-start justify-center p-4 pt-12"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 p-3.5 border-b border-slate-200 bg-rose-50/60">
              <Search className="h-4 w-4 text-[#E2136E] shrink-0" />
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="খাতের নাম, রেজিস্টার বা রিপোর্ট লিখুন..."
                className="w-full bg-transparent text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="বন্ধ করুন"
                className="h-8 w-8 rounded-full bg-white text-slate-600 flex items-center justify-center hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-3.5 space-y-4">
              {searchResults.cats.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold text-slate-500 mb-2 flex items-center gap-1">
                    <Layers className="h-3.5 w-3.5 text-[#E2136E]" />
                    খাতভিত্তিক বরাদ্দ ({toBnDigits(searchResults.cats.length)})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {searchResults.cats.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setShowPendingWorkspace(false);
                          setLockedEntryStage(null);
                          setSelectedEntryCat(c.category);
                          setSection('entry');
                          setSearchOpen(false);
                        }}
                        className="min-h-[36px] rounded-full border border-rose-200 bg-rose-50/70 px-3 py-1 text-xs font-bold text-[#E2136E] hover:bg-rose-100 cursor-pointer"
                      >
                        {c.category}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.regs.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold text-slate-500 mb-2 flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5 text-sky-700" />
                    রেজিস্টারসমূহ ({toBnDigits(searchResults.regs.length)})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {searchResults.regs.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setActiveRegisterId(r.id as RegisterId);
                          setRegisterOpenTrigger((n) => n + 1);
                          setSection('registers');
                          setSearchOpen(false);
                        }}
                        className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-bold text-slate-800 hover:border-sky-300 hover:bg-sky-50 cursor-pointer"
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.reps.length > 0 && (
                <div>
                  <p className="text-[11px] font-bold text-slate-500 mb-2 flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5 text-violet-700" />
                    রিপোর্টসমূহ ({toBnDigits(searchResults.reps.length)})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {searchResults.reps.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => {
                          setActiveReportId(r.id as ReportSectionId);
                          setSection('reports');
                          setSearchOpen(false);
                        }}
                        className="min-h-[40px] rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-bold text-slate-800 hover:border-violet-300 hover:bg-violet-50 cursor-pointer"
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {searchResults.cats.length === 0 &&
                searchResults.regs.length === 0 &&
                searchResults.reps.length === 0 && (
                  <p className="py-6 text-center text-xs text-slate-500">
                    কোনো মিল পাওয়া যায়নি।
                  </p>
                )}
            </div>
          </div>
        </div>
      )}

      <VoiceCommandModal
        open={voiceModalOpen}
        onClose={() => setVoiceModalOpen(false)}
        availableCategories={CATEGORIES.map((c) => c.category)}
        availableRegisters={REPORT_TEMPLATE_CATALOG.filter((t) => t.kind === 'register').map(
          (t) => ({ id: t.id, label: t.label })
        )}
        availableReports={REPORT_TEMPLATE_CATALOG.filter((t) => t.kind === 'report').map((t) => ({
          id: t.id,
          label: t.label,
        }))}
        savedTemplateNames={(store.db.letterTemplates || []).map((t) => t.name)}
        appContextSummary={appContextSummary}
        onExecuteCommand={handleExecuteVoiceCommand}
      />

      <SheetWriteConfirmModal
        request={store.pendingWriteConfirmRequest}
        isBusy={store.isSyncingSheets}
        onConfirm={() => void store.confirmPendingSheetWrite()}
        onCancel={store.cancelPendingSheetWrite}
      />

      <EntryUserLoginModal
        open={entryLoginOpen}
        onClose={() => setEntryLoginOpen(false)}
        onSuccess={(user) => {
          setCollabUser(user);
        }}
      />

      <PendingApprovalQueueView
        open={pendingQueueOpen}
        onClose={() => setPendingQueueOpen(false)}
        initialBranchFilter={pendingQueueBranch}
        collabUser={collabUser}
        googleAccessToken={getGoogleAccessToken()}
        googleEmail={store.googleUser?.email || null}
        submissions={collabSubmissions}
        loading={collabLoading}
        onRefresh={refreshCollabSubmissions}
        onAdminUnlocked={() => {
          void refreshCollabSubmissions();
          void publishMasterRef(buildSharedMasterReferenceBundle(store.db)).catch(() => {
            // ignore
          });
        }}
        onApplyBatchToMainDb={store.applyApprovedSubmissionsBatch}
      />

      <OfflineIndicator />
    </div>
  );
}
