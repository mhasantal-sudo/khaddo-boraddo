import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import { triggerBlobDownload } from '../shared/downloadUtils';
import {
  ArrowLeft,
  ArrowRightLeft,
  BookOpen,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  ClipboardPlus,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  ImagePlus,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ScanText,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_BY_NAME,
  GRAIN_OPTIONS,
  type AllocationCategory,
  type AllocationDatabase,
  type ChallanRecord,
  type GrainType,
  type MillerEntry,
  type MillerRecipientRole,
  type OfficerProfileSettings,
  type RegisterId,
} from '../types/allocation';
import {
  bnToEnDigits,
  formatBnDate,
  formatBnInt,
  formatBnMoney,
  formatBnQty,
  formatEnQtyStr,
  getEffectiveDefaultFy,
  isDateInFiscalYear,
  listFiscalYearOptions,
  memosLikelyMatch,
  normMemoNo,
  parseNum,
  qtyToleranceByGrain,
  round2,
  round3,
  roundByGrain,
  roundKernel,
  toBnDigits,
  todayIsoDate,
} from '../shared/bnUtils';
import {
  PROJECT_CATEGORIES,
  computeEnrichedProjects,
  matchesProjectPin,
  type EnrichedPendingProject,
} from '../shared/projectHelpers';
import { matchDOsToSuballocations } from '../shared/allocReportEngine';
import {
  prepareImageForOcr,
  runAiAllocationOcr,
  runAiDcProjectOcr,
  type AllocationStageOcrType,
} from '../shared/aiClient';
import {
  compressLetterPageForArchive,
  resolveScannedLetterForRecord,
  saveScannedLetter,
  useScannedLettersIndex,
  type ScannedLetterPage,
  type ScannedLetterRecord,
  type ScannedLetterStage,
} from '../shared/scannedLetterStore';
import type { ActionResult } from '../store/useAllocationStore';
import {
  buildApprovedDuplicateKey,
  findMemoUsageInCategory,
  type AllocationMemoStage,
  type DuplicateMemoCheckResult,
} from '../shared/memoDuplicateGuard';
import { DOWorkspaceView } from './DOWorkspaceView';
import {
  DuplicateMemoAlertModal,
  DuplicateMemoInlineBanner,
} from './DuplicateMemoAlertModal';
import { ScannedLetterViewerModal } from './ScannedLetterViewerModal';
import { InAppCameraModal } from './InAppCameraModal';

export type EntryStageKey = 'ministry' | 'dc' | 'uno' | 'ucf';

interface CategoryEntryViewProps {
  db: AllocationDatabase;
  controlledFy?: string;
  onChangeFy?: (fy: string) => void;
  selectedCategory: AllocationCategory;
  lockedStage?: EntryStageKey | null;
  initialJump?: { memoNo: string; stage?: EntryStageKey } | null;
  onConsumeInitialJump?: () => void;
  onBack?: () => void;
  onSelectCategory: (cat: AllocationCategory) => void;
  getMinistryUsage: (cat: AllocationCategory, memo: string) => { total: number; used: number; remaining: number };
  getDCUsage: (cat: AllocationCategory, dcMemo: string) => { total: number; used: number; remaining: number };
  onAddMinistry: (input: {
    category: AllocationCategory;
    memoNo: string;
    memoDate: string;
    allocationQty: number;
    grain: GrainType;
    phase?: number;
    comment?: string;
    scannedLetterId?: string;
    allowDuplicateMemo?: boolean;
  }) => ActionResult;
  onUpdateMinistry?: (
    id: string,
    patch: {
      memoNo: string;
      memoDate: string;
      allocationQty: number;
      grain: GrainType;
      phase?: number;
      comment?: string;
      scannedLetterId?: string;
      allowDuplicateMemo?: boolean;
    }
  ) => ActionResult;
  onDeleteMinistry: (id: string) => void;
  onAddDC: (
    input: {
      category: AllocationCategory;
      ministryMemo: string;
      dcMemo: string;
      dcMemoDate: string;
      allocationQty: number;
      comment?: string;
      scannedLetterId?: string;
      allowDuplicateMemo?: boolean;
    },
    attachedProjects?: Array<{
      projectNo: string;
      projectName: string;
      presidentName: string;
      unionName: string;
      allocationQty: number;
      comment?: string;
    }>
  ) => ActionResult;
  onUpdateDC?: (
    id: string,
    patch: {
      ministryMemo: string;
      dcMemo: string;
      dcMemoDate: string;
      allocationQty: number;
      comment?: string;
      scannedLetterId?: string;
      allowDuplicateMemo?: boolean;
    }
  ) => ActionResult;
  onDeleteDC: (id: string) => void;
  onAddProjectsToDC: (
    category: AllocationCategory,
    dcMemo: string,
    entries: Array<{
      projectNo: string;
      projectName: string;
      presidentName: string;
      unionName: string;
      allocationQty: number;
      comment?: string;
    }>
  ) => ActionResult;
  onSaveDealerBatch: (payload: {
    category: AllocationCategory;
    sourceMemo: string;
    unoMemo: string;
    unoDate: string;
    comment?: string;
    scannedLetterId?: string;
    rows: Array<{
      dealerName: string;
      unionName: string;
      salesCenter: string;
      cardCount: number;
      unusedCards: number;
      openingStock?: number;
      allocationQty: number;
      totalAmount: number;
      taxAmount: number;
      comment?: string;
    }>;
  }) => ActionResult;
  onUpdateDealerSub?: (
    id: string,
    patch: {
      unoMemo: string;
      unoDate: string;
      dealerName: string;
      unionName: string;
      allocationQty: number;
      comment?: string;
      scannedLetterId?: string;
    }
  ) => ActionResult;
  onDeleteDealerSub: (id: string) => void;
  onSaveUNOBatch: (payload: {
    category: AllocationCategory;
    sourceMemo: string;
    unoMemo: string;
    unoDate: string;
    comment?: string;
    scannedLetterId?: string;
    rows: Array<{
      unionName: string;
      recipientName: string;
      projectNo?: string;
      projectName?: string;
      allocationQty: number;
      comment?: string;
    }>;
  }) => ActionResult;
  onUpdateUNOSub?: (
    id: string,
    patch: {
      unoMemo: string;
      unoDate: string;
      unionName: string;
      recipientName: string;
      allocationQty: number;
      comment?: string;
      scannedLetterId?: string;
    }
  ) => ActionResult;
  onDeleteUNOSub: (id: string) => void;
  onSaveDOBook?: (input: { bookNo: number; startPage: number; endPage: number }) => ActionResult;
  onUpdateDOBook?: (
    id: string,
    input: { bookNo: number; startPage: number; endPage: number }
  ) => ActionResult;
  onDeleteDOBook?: (id: string) => void;
  verifyChallan?: (
    category: AllocationCategory,
    dealerName: string,
    qty: number,
    opts?: {
      subId?: string;
      unoDate?: string;
      unoMemo?: string;
      ministryMemo?: string;
      issueDate?: string;
      excludeDoId?: string;
      excludeChallanIds?: Set<string>;
    }
  ) => {
    applicable: boolean;
    ok: boolean;
    message?: string;
    requiredAmount?: number;
    requiredTaxAmount?: number;
    mainChallan?: ChallanRecord;
    taxChallan?: ChallanRecord;
    errors?: string[];
  };
  onIssueDOBatch?: (
    items: Array<{
      category: AllocationCategory;
      unionName: string;
      recipientName: string;
      salesCenter?: string;
      allocationQty: number;
      ministryMemo: string;
      dcMemo: string;
      unoMemo: string;
      unoDate?: string;
      subId?: string;
      projectNo?: string;
      doNo: string;
      issueDate: string;
      lsdName?: string;
      comment?: string;
    }>
  ) => ActionResult;
  onUpdateDOIssue?: (
    id: string,
    patch: { doNo: string; issueDate: string; lsdName?: string; allocationQty: number; comment?: string }
  ) => ActionResult;
  onDeleteDOIssue?: (id: string) => void;
  onRelinkChallan?: (
    challanId: string,
    target: { dealerAllocationId?: string; doNo?: string; clearLink?: boolean }
  ) => ActionResult;
  onOpenRegister: (regId: RegisterId) => void;
  onOpenDOIssue: () => void;
  isProjectUnlocked?: boolean;
  onUnlockProjectEntry?: () => void;
  onLockProjectEntry?: () => void;
  onUpdateOfficer?: (patch: Partial<OfficerProfileSettings>) => void;
  onTransferProject?: (
    id: string,
    target: { category?: AllocationCategory; dcMemo: string }
  ) => ActionResult;
  onUpdateProject?: (
    id: string,
    patch: {
      projectNo: string;
      projectName: string;
      presidentName: string;
      unionName: string;
      allocationQty: number;
      comment?: string;
    }
  ) => ActionResult;
  onDeleteProject?: (id: string) => void;
  onOpenPendingProjectsWorkspace?: () => void;
}

type StepKey = 'ministry' | 'dc' | 'sub' | 'do';
type EntryMode = 'category' | 'office';
type OfficeTabKey = 'ministry' | 'dc' | 'uno' | 'ucf';

function getMillerRecipientName(m: MillerEntry, role?: MillerRecipientRole): string {
  const effectiveRole = role || m.recipientRole || 'mill';
  if (effectiveRole === 'miller') {
    return m.millerName || m.millName || m.ownerName || m.representativeName || 'মিলার';
  }
  if (effectiveRole === 'owner') {
    return m.ownerName || m.millerName || m.millName || m.representativeName || 'মিল মালিক';
  }
  if (effectiveRole === 'representative') {
    return m.representativeName || m.millerName || m.millName || m.ownerName || 'প্রতিনিধি';
  }
  return m.millName || m.millerName || m.ownerName || m.representativeName || 'মিল';
}

const CATEGORY_GROUPS = [
  'ডিলার খাত',
  'ইপি',
  'ত্রাণ',
  'কাবিখা',
  'ভিডাব্লিউভি',
] as const;

interface ProjectDraft {
  projectNo: string;
  projectName: string;
  presidentName: string;
  unionName: string;
  allocationQty: string;
  comment?: string;
}

interface NormalizedOmsDealer {
  key: string;
  dealerKind: 'ওএমএস' | 'খাদ্য বান্ধব';
  dealerName: string;
  areaType: 'ইউনিয়ন' | 'পৌরসভা';
  unionName: string;
  municipality: string;
  salesCenter: string;
  cardCount: number;
  tcbCardCount: number;
}

type SubTabKey = 'dealer' | 'chairman' | 'manual' | 'project' | 'allocated';

interface UnoManualRow {
  id: string;
  unionName: string;
  recipientName: string;
  projectNo: string;
  projectName: string;
  qty: string;
}

const STAGE_LABEL_MAP: Record<EntryStageKey, string> = {
  ministry: 'মন্ত্রণালয় বরাদ্দ এন্ট্রি',
  dc: 'জেলা প্রশাসক (ডিসি) বরাদ্দ এন্ট্রি',
  uno: 'ইউএনও উপবরাদ্দ এন্ট্রি',
  ucf: 'ইউসিএফ উপবরাদ্দ এন্ট্রি',
};

export const CategoryEntryView: React.FC<CategoryEntryViewProps> = ({
  db,
  controlledFy,
  onChangeFy,
  selectedCategory,
  lockedStage = null,
  initialJump = null,
  onConsumeInitialJump,
  onBack,
  onSelectCategory,
  getMinistryUsage,
  getDCUsage,
  onAddMinistry,
  onUpdateMinistry,
  onDeleteMinistry,
  onAddDC,
  onUpdateDC,
  onDeleteDC,
  onAddProjectsToDC,
  onSaveDealerBatch,
  onUpdateDealerSub,
  onDeleteDealerSub,
  onSaveUNOBatch,
  onUpdateUNOSub,
  onDeleteUNOSub,
  onSaveDOBook,
  onUpdateDOBook,
  onDeleteDOBook,
  verifyChallan,
  onIssueDOBatch,
  onUpdateDOIssue,
  onDeleteDOIssue,
  onRelinkChallan,
  onOpenRegister,
  onOpenDOIssue,
  isProjectUnlocked,
  onUnlockProjectEntry,
  onLockProjectEntry,
  onUpdateOfficer,
  onTransferProject,
  onUpdateProject,
  onDeleteProject,
  onOpenPendingProjectsWorkspace,
}) => {
  const meta = CATEGORY_BY_NAME[selectedCategory];
  const [entryMode, setEntryMode] = useState<EntryMode>('category');
  const [showCatGrid, setShowCatGrid] = useState(false);
  const [officeTab, setOfficeTab] = useState<OfficeTabKey>('ministry');
  const [showLoadedMinistryInDC, setShowLoadedMinistryInDC] = useState(true);
  const fyOptions = useMemo(() => listFiscalYearOptions(db), [db]);
  const defaultFy = useMemo(() => getEffectiveDefaultFy(db.officer), [db.officer]);
  const [selectedFy, setSelectedFy] = useState<string>(() => controlledFy || getEffectiveDefaultFy(db.officer));
  useEffect(() => {
    setSelectedFy(controlledFy || defaultFy);
  }, [controlledFy, defaultFy]);
  const [activeStep, setActiveStep] = useState<StepKey>(() => {
    if (lockedStage === 'dc') return meta.requiresDC ? 'dc' : 'sub';
    if (lockedStage === 'uno' || lockedStage === 'ucf') return 'sub';
    return 'ministry';
  });
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Ultra-lightweight scanned original letters index & minimalist per-stage scan state
  const { version: scannedLettersVersion } = useScannedLettersIndex();
  const [viewingLetter, setViewingLetter] = useState<ScannedLetterRecord | null>(null);
  const [pendingScans, setPendingScans] = useState<
    Partial<Record<'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf', ScannedLetterPage[]>>
  >({});
  const [stageScanBusy, setStageScanBusy] = useState<
    'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf' | null
  >(null);
  const stageScanInputRefs = useRef<
    Partial<Record<'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf', HTMLInputElement | null>>
  >({});
  const stageCamInputRefs = useRef<
    Partial<Record<'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf', HTMLInputElement | null>>
  >({});
  const [inAppCameraSlot, setInAppCameraSlot] = useState<
    | {
        kind: 'stage';
        slot: 'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf';
        ocrStage: AllocationStageOcrType;
        targetCat: AllocationCategory;
      }
    | { kind: 'dcOcr' }
    | null
  >(null);

  // Office-level ("দপ্তরভিত্তিক") Ministry Entry state
  const [editingOfficeMinId, setEditingOfficeMinId] = useState<string | null>(null);
  const [offMinCat, setOffMinCat] = useState<AllocationCategory>(selectedCategory);
  const [offMinMemo, setOffMinMemo] = useState('');
  const [offMinDate, setOffMinDate] = useState(todayIsoDate());
  const [offMinQty, setOffMinQty] = useState('');
  const [offMinGrain, setOffMinGrain] = useState<GrainType>(meta.defaultGrain || 'চাল');
  const [offMinPhase, setOffMinPhase] = useState('1');
  const [offMinComment, setOffMinComment] = useState('');

  const pendingJumpRef = useRef<{
    step: StepKey;
    dcMinMemo?: string;
    inspectedMinMemo?: string;
    subSourceMemo?: string;
    inspectedSubSourceMemo?: string;
    editDcRecord?: {
      id: string;
      ministryMemo: string;
      dcMemo: string;
      dcMemoDate: string;
      allocationQty: number;
      comment?: string;
    };
    editSubRow?: {
      id: string;
      kind: 'dealer' | 'uno';
      unoMemo: string;
      unoDate: string;
      recipient: string;
      unionName: string;
      qty: string;
      comment?: string;
    };
  } | null>(null);

  // Horizontal swipe pager refs for seamless left/right step navigation
  const entryPagerRef = useRef<HTMLDivElement>(null);
  const entryStepBtnRefs = useRef<Partial<Record<StepKey, HTMLButtonElement | null>>>({});
  const entryDragRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const entryProgrammaticScrollRef = useRef(false);
  const entryProgrammaticTimerRef = useRef<number | null>(null);
  const [isDraggingEntryPager, setIsDraggingEntryPager] = useState(false);

  // Step 1: Ministry state
  const [editingMinId, setEditingMinId] = useState<string | null>(null);
  const [minMemo, setMinMemo] = useState('');
  const [minDate, setMinDate] = useState(todayIsoDate());
  const [minQty, setMinQty] = useState('');
  const [minGrain, setMinGrain] = useState<GrainType>(meta.defaultGrain || 'চাল');
  const [minPhase, setMinPhase] = useState('1');
  const [minComment, setMinComment] = useState('');

  // Step 2: DC state
  const [editingDcId, setEditingDcId] = useState<string | null>(null);
  const [dcMinMemo, setDcMinMemo] = useState('');
  const [inspectedMinMemo, setInspectedMinMemo] = useState('');
  const [dcMemo, setDcMemo] = useState('');
  const [dcDate, setDcDate] = useState(todayIsoDate());
  const [dcQty, setDcQty] = useState('');
  const [dcComment, setDcComment] = useState('');
  const [projectDrafts, setProjectDrafts] = useState<ProjectDraft[]>([]);
  const [csvText, setCsvText] = useState('');
  const [uploadedExcelName, setUploadedExcelName] = useState('');
  const excelInputRef = useRef<HTMLInputElement>(null);
  const [extraProjectDcMemo, setExtraProjectDcMemo] = useState('');

  // AI DC Project Letter OCR state (for কাবিখা ও জি আর)
  const [dcOcrOpen, setDcOcrOpen] = useState(false);
  const [dcOcrPages, setDcOcrPages] = useState<
    Array<{ id: string; name: string; dataUrl: string; base64: string; mimeType: string }>
  >([]);
  const [dcOcrPrecision, setDcOcrPrecision] = useState<'fast' | 'high'>('fast');
  const [dcOcrAppendMode, setDcOcrAppendMode] = useState(false);
  const [dcOcrAutoScan, setDcOcrAutoScan] = useState(true);
  const [dcOcrPreparing, setDcOcrPreparing] = useState(false);
  const [dcOcrRunning, setDcOcrRunning] = useState(false);
  const [dcOcrError, setDcOcrError] = useState<string | null>(null);
  const [dcOcrSummary, setDcOcrSummary] = useState<string | null>(null);
  const dcOcrFileInputRef = useRef<HTMLInputElement>(null);
  const dcOcrCamInputRef = useRef<HTMLInputElement>(null);

  // Step 3: Suballocation state
  const isDealerOrEpFlow =
    meta.flowType === 'dealer_food' || meta.flowType === 'dealer_oms' || meta.flowType === 'ep';
  const [subSourceMemo, setSubSourceMemo] = useState('');
  const [inspectedSubSourceMemo, setInspectedSubSourceMemo] = useState('');
  const [subUnoMemo, setSubUnoMemo] = useState('');
  const [subUnoDate, setSubUnoDate] = useState(todayIsoDate());
  const [subComment, setSubComment] = useState('');
  const [allocatedFilterCurrentMemo, setAllocatedFilterCurrentMemo] = useState(true);
  const [omsAreaFilter, setOmsAreaFilter] = useState<'ALL' | 'ইউনিয়ন' | 'পৌরসভা'>('ALL');
  const [omsDealerTypeFilter, setOmsDealerTypeFilter] = useState<'ALL' | 'ওএমএস' | 'খাদ্য বান্ধব'>('ALL');
  const [activeSubTab, setActiveSubTab] = useState<SubTabKey>(() => {
    if (isDealerOrEpFlow) return 'dealer';
    return meta.supportsProjects ? 'project' : 'chairman';
  });

  // Duplicate memo warning modal & pre-approved AI-scan bypass keys
  const [dupPrompt, setDupPrompt] = useState<{
    sourceKind: 'manual' | 'ai';
    match: DuplicateMemoCheckResult;
    onConfirm: () => void;
    onCancel?: () => void;
  } | null>(null);
  const [approvedDupKeys, setApprovedDupKeys] = useState<Record<string, boolean>>({});
  const markApprovedDup = useCallback(
    (stage: AllocationMemoStage, cat: AllocationCategory, memo: string) => {
      const k = buildApprovedDuplicateKey(stage, cat, memo);
      setApprovedDupKeys((prev) => ({ ...prev, [k]: true }));
    },
    []
  );
  const isApprovedDup = useCallback(
    (stage: AllocationMemoStage, cat: AllocationCategory, memo: string) =>
      Boolean(approvedDupKeys[buildApprovedDuplicateKey(stage, cat, memo)]),
    [approvedDupKeys]
  );

  const officeMinDupMatch = useMemo(
    () =>
      findMemoUsageInCategory(db, {
        category: offMinCat,
        memoNo: offMinMemo,
        stage: 'ministry',
        excludeId: editingOfficeMinId || undefined,
      }),
    [db, offMinCat, offMinMemo, editingOfficeMinId]
  );
  const minDupMatch = useMemo(
    () =>
      findMemoUsageInCategory(db, {
        category: selectedCategory,
        memoNo: minMemo,
        stage: 'ministry',
        excludeId: editingMinId || undefined,
      }),
    [db, selectedCategory, minMemo, editingMinId]
  );
  const dcDupMatch = useMemo(
    () =>
      findMemoUsageInCategory(db, {
        category: selectedCategory,
        memoNo: dcMemo,
        stage: 'dc',
        excludeId: editingDcId || undefined,
      }),
    [db, selectedCategory, dcMemo, editingDcId]
  );
  const subUnoDupMatch = useMemo(
    () =>
      findMemoUsageInCategory(db, {
        category: selectedCategory,
        memoNo: subUnoMemo,
        stage: isDealerOrEpFlow ? 'ucf' : 'uno',
        ignoreSourceMemoMatch: subSourceMemo,
      }),
    [db, selectedCategory, subUnoMemo, isDealerOrEpFlow, subSourceMemo]
  );

  // Pending project selection, transfer & lock state (for GR & Kabikha UNO project-only entry)
  const [localProjectUnlocked, setLocalProjectUnlocked] = useState(false);
  const [projectPinInput, setProjectPinInput] = useState('');
  const [expandedPendingProjId, setExpandedPendingProjId] = useState<string | null>(null);
  const [transferringProjId, setTransferringProjId] = useState<string | null>(null);
  const [transferTargetCat, setTransferTargetCat] = useState<AllocationCategory>(selectedCategory);
  const [transferTargetDcMemo, setTransferTargetDcMemo] = useState('');
  const [editingStep2Proj, setEditingStep2Proj] = useState<{
    id: string;
    projectNo: string;
    projectName: string;
    presidentName: string;
    unionName: string;
    allocationQty: string;
    comment: string;
  } | null>(null);
  const [editingPendingProj, setEditingPendingProj] = useState<{
    id: string;
    projectNo: string;
    projectName: string;
    presidentName: string;
    unionName: string;
    allocationQty: string;
    comment: string;
  } | null>(null);
  const [projSwipeOffsets, setProjSwipeOffsets] = useState<Record<string, number>>({});
  const projSwipeStartRef = useRef<{ id: string; startX: number; startY: number } | null>(null);
  const [activeDealerCell, setActiveDealerCell] = useState<{
    rowId: string;
    field: 'cards' | 'unused' | 'qty' | 'opening';
  } | null>(null);

  const hasProjectPassword = Boolean((db.officer.lockPin || '').trim());
  const effectiveProjectUnlocked =
    !hasProjectPassword || (isProjectUnlocked ?? localProjectUnlocked);

  // Horizontal swipe pager refs for Step 3 sub-pages
  const subPagerRef = useRef<HTMLDivElement>(null);
  const subTabBtnRefs = useRef<Partial<Record<SubTabKey, HTMLButtonElement | null>>>({});
  const subDragRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const subProgrammaticScrollRef = useRef(false);
  const subProgrammaticTimerRef = useRef<number | null>(null);
  const [isDraggingSubPager, setIsDraggingSubPager] = useState(false);

  const getUnionOptions = useCallback(
    (current?: string) => {
      const trimmed = (current || '').trim();
      if (trimmed && !db.officer.unions.includes(trimmed)) {
        return [trimmed, ...db.officer.unions];
      }
      return db.officer.unions;
    },
    [db.officer.unions]
  );
  const [unoManualRows, setUnoManualRows] = useState<UnoManualRow[]>(() => [
    {
      id: `um-${Date.now()}`,
      unionName: db.officer.unions[0] || '',
      recipientName: '',
      projectNo: '',
      projectName: '',
      qty: '',
    },
  ]);
  const [editingSubRow, setEditingSubRow] = useState<{
    id: string;
    kind: 'dealer' | 'uno';
    unoMemo: string;
    unoDate: string;
    recipient: string;
    unionName: string;
    qty: string;
    comment?: string;
  } | null>(null);

  const syncedMasterCardsRef = useRef<Record<string, number>>({});
  const [dealerBatchState, setDealerBatchState] = useState<
    Record<
      string,
      { selected: boolean; cards: number; unused: number; qty: string; openingStockMt?: string }
    >
  >({});
  const [millerRoles, setMillerRoles] = useState<Record<string, MillerRecipientRole>>({});
  const [unoBatchQty, setUnoBatchQty] = useState<
    Record<string, { selected: boolean; qty: string; presidentName?: string; comment?: string }>
  >({});

  // Records strictly scoped to selectedCategory & selectedFy
  const catMinistryList = useMemo(
    () =>
      db.ministryAllocations.filter(
        (m) =>
          m.category === selectedCategory &&
          (selectedFy === 'ALL' || isDateInFiscalYear(m.memoDate, selectedFy, db.officer))
      ),
    [db.ministryAllocations, selectedCategory, selectedFy, db.officer]
  );

  const catDCList = useMemo(
    () =>
      db.dcAllocations.filter(
        (d) =>
          d.category === selectedCategory &&
          (selectedFy === 'ALL' || isDateInFiscalYear(d.dcMemoDate, selectedFy, db.officer))
      ),
    [db.dcAllocations, selectedCategory, selectedFy, db.officer]
  );

  const getCatOrMinKernel = useCallback(
    (cat: AllocationCategory, minMemo?: string): 'কার্নেল' | undefined => {
      if (cat === 'কার্নেল') return 'কার্নেল';
      if (
        minMemo &&
        db.ministryAllocations.some(
          (m) =>
            m.category === cat &&
            m.grain === 'কার্নেল' &&
            memosLikelyMatch(m.memoNo, minMemo)
        )
      ) {
        return 'কার্নেল';
      }
      return undefined;
    },
    [db.ministryAllocations]
  );

  const availableMinistryMemos = useMemo(
    () =>
      catMinistryList.filter(
        (m) =>
          getMinistryUsage(selectedCategory, m.memoNo).remaining >
          qtyToleranceByGrain(
            m.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined
          )
      ),
    [catMinistryList, getMinistryUsage, selectedCategory]
  );

  const availableDCMemos = useMemo(
    () =>
      catDCList.filter(
        (d) =>
          getDCUsage(selectedCategory, d.dcMemo).remaining >
          qtyToleranceByGrain(getCatOrMinKernel(selectedCategory, d.ministryMemo))
      ),
    [catDCList, getDCUsage, selectedCategory, getCatOrMinKernel]
  );

  const catRate = useMemo(
    () => db.rates.find((r) => r.category === selectedCategory) || { unitPrice: 0, taxRate: 0 },
    [db.rates, selectedCategory]
  );

  const isOfficeMinKernel = offMinCat === 'কার্নেল' || offMinGrain === 'কার্নেল';
  const isMinStepKernel = selectedCategory === 'কার্নেল' || minGrain === 'কার্নেল';
  const isDcKernel = useMemo(
    () =>
      selectedCategory === 'কার্নেল' ||
      Boolean(getCatOrMinKernel(selectedCategory, dcMinMemo)),
    [selectedCategory, dcMinMemo, getCatOrMinKernel]
  );

  const subSourceGrain = useMemo<GrainType>(() => {
    const raw = subSourceMemo.trim();
    if (!raw) return meta.defaultGrain || 'চাল';
    const dcRec = meta.requiresDC
      ? catDCList.find((d) => d.dcMemo === raw || normMemoNo(d.dcMemo) === normMemoNo(raw))
      : undefined;
    const minMemo = dcRec ? dcRec.ministryMemo : raw;
    const minRec = catMinistryList.find(
      (m) => m.memoNo === minMemo || normMemoNo(m.memoNo) === normMemoNo(minMemo)
    );
    return minRec?.grain || meta.defaultGrain || 'চাল';
  }, [subSourceMemo, meta, catDCList, catMinistryList]);
  const isSubKernel = selectedCategory === 'কার্নেল' || subSourceGrain === 'কার্নেল';
  const dcStageLabel = selectedCategory === 'কার্নেল' ? 'জেলা খাদ্য নিয়ন্ত্রক' : 'ডিসি';

  const hasEmbeddedDo = Boolean(
    onSaveDOBook &&
      onDeleteDOBook &&
      verifyChallan &&
      onIssueDOBatch &&
      onDeleteDOIssue
  );

  const stepDefs = useMemo(
    () => [
      {
        key: 'ministry' as StepKey,
        label: `১. ${meta.flowType === 'ep' ? 'বিভাগীয় / মন্ত্রণালয়' : 'মন্ত্রণালয়'} (${formatBnInt(catMinistryList.length)})`,
      },
      ...(meta.requiresDC
        ? [
            {
              key: 'dc' as StepKey,
              label: `২. ${dcStageLabel}${meta.supportsProjects ? ' ও প্রকল্প' : ''} (${formatBnInt(catDCList.length)})`,
            },
          ]
        : []),
      {
        key: 'sub' as StepKey,
        label: `${meta.requiresDC ? '৩.' : '২.'} ${meta.flowType.startsWith('dealer') || meta.flowType === 'ep' ? 'ইউসিএফ' : 'ইউএনও'}`,
      },
      ...(hasEmbeddedDo
        ? [
            {
              key: 'do' as StepKey,
              label: `${meta.requiresDC ? '৪.' : '৩.'} ডিও ইস্যু`,
            },
          ]
        : []),
    ],
    [meta, catMinistryList.length, catDCList.length, hasEmbeddedDo]
  );

  const scrollToStep = useCallback(
    (step: StepKey, instant = false) => {
      setActiveStep(step);
      const container = entryPagerRef.current;
      if (!container) return;
      const idx = stepDefs.findIndex((s) => s.key === step);
      if (idx < 0) return;
      if (entryProgrammaticTimerRef.current !== null) {
        window.clearTimeout(entryProgrammaticTimerRef.current);
      }
      entryProgrammaticScrollRef.current = true;
      container.scrollTo({
        left: idx * container.clientWidth,
        behavior: instant ? 'auto' : 'smooth',
      });
      entryProgrammaticTimerRef.current = window.setTimeout(() => {
        entryProgrammaticScrollRef.current = false;
      }, 420);
      entryStepBtnRefs.current[step]?.scrollIntoView({
        behavior: instant ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    },
    [stepDefs]
  );

  const handleEntryPagerScroll = () => {
    const container = entryPagerRef.current;
    if (!container || entryProgrammaticScrollRef.current) return;
    const w = container.clientWidth;
    if (w <= 0) return;
    const idx = Math.round(container.scrollLeft / w);
    const matched = stepDefs[idx];
    if (matched && matched.key !== activeStep) {
      setActiveStep(matched.key);
      entryStepBtnRefs.current[matched.key]?.scrollIntoView({
        behavior: 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
  };

  const finishEntryPagerDrag = () => {
    if (!entryDragRef.current.active) return;
    entryDragRef.current.active = false;
    setIsDraggingEntryPager(false);
    const container = entryPagerRef.current;
    if (container && container.clientWidth > 0) {
      const idx = Math.round(container.scrollLeft / container.clientWidth);
      const matched = stepDefs[idx];
      if (matched) scrollToStep(matched.key);
    }
    window.setTimeout(() => {
      entryDragRef.current.moved = false;
    }, 50);
  };

  // Sync defaults & lockedStage cleanly when category or lockedStage changes
  useEffect(() => {
    setMinGrain(meta.defaultGrain || 'চাল');
    setFeedback(null);
    setProjectDrafts([]);
    setCsvText('');
    setUploadedExcelName('');
    setAllocatedFilterCurrentMemo(true);
    setOmsDealerTypeFilter('ALL');
    setOmsAreaFilter('ALL');

    const firstAvailMin = availableMinistryMemos[0]?.memoNo || '';
    const firstAvailDc = availableDCMemos[0]?.dcMemo || '';
    const defaultSubMemo = meta.requiresDC
      ? firstAvailDc || catDCList[0]?.dcMemo || ''
      : firstAvailMin || catMinistryList[0]?.memoNo || '';
    const defaultSubTab: SubTabKey = isDealerOrEpFlow
      ? 'dealer'
      : meta.supportsProjects
        ? 'project'
        : 'chairman';
    setActiveSubTab(defaultSubTab);
    setExpandedPendingProjId(null);
    setTransferringProjId(null);
    setEditingStep2Proj(null);
    setEditingPendingProj(null);
    if (meta.supportsProjects) {
      setTransferTargetCat(selectedCategory);
    }

    const jump = pendingJumpRef.current;
    pendingJumpRef.current = null;

    if (jump) {
      setActiveStep(jump.step);
      if (jump.dcMinMemo !== undefined) setDcMinMemo(jump.dcMinMemo);
      if (jump.inspectedMinMemo !== undefined) setInspectedMinMemo(jump.inspectedMinMemo);
      if (jump.subSourceMemo !== undefined) setSubSourceMemo(jump.subSourceMemo);
      if (jump.inspectedSubSourceMemo !== undefined) {
        setInspectedSubSourceMemo(jump.inspectedSubSourceMemo);
      }
      if (jump.editDcRecord) {
        setEditingDcId(jump.editDcRecord.id);
        setDcMinMemo(jump.editDcRecord.ministryMemo);
        setDcMemo(jump.editDcRecord.dcMemo);
        setDcDate(jump.editDcRecord.dcMemoDate);
        setDcQty(String(jump.editDcRecord.allocationQty));
        setDcComment(jump.editDcRecord.comment || '');
      } else {
        setEditingDcId(null);
        setDcComment('');
      }
      if (jump.editSubRow) {
        setEditingSubRow(jump.editSubRow);
        setAllocatedFilterCurrentMemo(false);
        setActiveSubTab('allocated');
      } else {
        setEditingSubRow(null);
      }
      window.requestAnimationFrame(() => {
        scrollToStep(jump.step, true);
        if (jump.editSubRow) {
          scrollToSubTab('allocated', true);
        }
      });
      return;
    }

    setEditingMinId(null);
    setEditingDcId(null);
    setEditingSubRow(null);

    const nextStep: StepKey =
      lockedStage === 'dc'
        ? meta.requiresDC
          ? 'dc'
          : 'sub'
        : lockedStage === 'uno' || lockedStage === 'ucf'
          ? 'sub'
          : 'ministry';
    setActiveStep(nextStep);
    setEntryMode('category');
    window.requestAnimationFrame(() => scrollToStep(nextStep, true));

    setDcMinMemo(initialJump?.memoNo && meta.requiresDC ? initialJump.memoNo : firstAvailMin);
    setInspectedMinMemo(
      (initialJump?.memoNo && meta.requiresDC ? initialJump.memoNo : firstAvailMin) ||
        catMinistryList[0]?.memoNo ||
        ''
    );
    setExtraProjectDcMemo(firstAvailDc || catDCList[0]?.dcMemo || '');
    const jumpedSub = initialJump?.memoNo && !meta.requiresDC ? initialJump.memoNo : defaultSubMemo;
    setSubSourceMemo(jumpedSub);
    setInspectedSubSourceMemo(jumpedSub);
  }, [selectedCategory, lockedStage]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!initialJump?.memoNo) return;
    if (meta.requiresDC) {
      setDcMinMemo(initialJump.memoNo);
      setInspectedMinMemo(initialJump.memoNo);
    } else {
      setSubSourceMemo(initialJump.memoNo);
      setInspectedSubSourceMemo(initialJump.memoNo);
    }
    onConsumeInitialJump?.();
  }, [initialJump, meta.requiresDC, onConsumeInitialJump]);

  // Auto-select first available source memo if it loads asynchronously after mount
  useEffect(() => {
    if (subSourceMemo) return;
    const firstAvail = meta.requiresDC
      ? availableDCMemos[0]?.dcMemo || catDCList[0]?.dcMemo || ''
      : availableMinistryMemos[0]?.memoNo || catMinistryList[0]?.memoNo || '';
    if (firstAvail) {
      setSubSourceMemo(firstAvail);
      setInspectedSubSourceMemo(firstAvail);
    }
  }, [
    subSourceMemo,
    meta.requiresDC,
    availableDCMemos,
    availableMinistryMemos,
    catDCList,
    catMinistryList,
  ]);

  // Keep horizontal step pager locked onto activeStep across initial layout & resize
  useLayoutEffect(() => {
    const container = entryPagerRef.current;
    if (!container) return;
    const syncPos = () => {
      const idx = stepDefs.findIndex((s) => s.key === activeStep);
      if (idx >= 0 && container.clientWidth > 0) {
        const targetLeft = idx * container.clientWidth;
        if (Math.abs(container.scrollLeft - targetLeft) > 4) {
          entryProgrammaticScrollRef.current = true;
          container.scrollTo({ left: targetLeft, behavior: 'auto' });
          window.setTimeout(() => {
            entryProgrammaticScrollRef.current = false;
          }, 80);
        }
      }
    };
    syncPos();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncPos);
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeStep, stepDefs, entryMode]);

  const allOmsCategoryDealers = useMemo<NormalizedOmsDealer[]>(() => {
    const omsRows: NormalizedOmsDealer[] = db.omsDealers.map((d) => ({
      key: `oms:${d.id}`,
      dealerKind: 'ওএমএস',
      dealerName: d.dealerName,
      areaType: d.areaType,
      unionName: d.unionName,
      municipality: d.municipality,
      salesCenter: d.salesCenter,
      cardCount: Math.max(0, d.cardCount || 0),
      tcbCardCount: Math.max(0, d.tcbCardCount || 0),
    }));

    // ওএমএস সাধারণ ও ওএমএস বিশেষ -> শুধু ওএমএস ডিলার
    // ওএমএস টিসিবি -> ওএমএস + খাদ্য বান্ধব সকল ডিলার
    if (selectedCategory === 'ওএমএস টিসিবি') {
      const foodRows: NormalizedOmsDealer[] = db.foodDealers.map((d) => ({
        key: `food:${d.id}`,
        dealerKind: 'খাদ্য বান্ধব',
        dealerName: d.dealerName,
        areaType: 'ইউনিয়ন',
        unionName: d.unionName,
        municipality: '',
        salesCenter: d.salesCenter,
        cardCount: Math.max(0, d.cardCount || 0),
        tcbCardCount: Math.max(0, d.tcbCardCount || 0),
      }));
      return [...omsRows, ...foodRows];
    }

    return omsRows;
  }, [db.omsDealers, db.foodDealers, selectedCategory]);

  const filteredOmsDealers = useMemo(() => {
    return allOmsCategoryDealers.filter((d) => {
      if (omsAreaFilter !== 'ALL' && d.areaType !== omsAreaFilter) return false;
      if (omsDealerTypeFilter !== 'ALL' && d.dealerKind !== omsDealerTypeFilter) return false;
      return true;
    });
  }, [allOmsCategoryDealers, omsAreaFilter, omsDealerTypeFilter]);

  const dcProjectsForSelected = useMemo(
    () => db.projects.filter((p) => p.category === selectedCategory && p.dcMemo === subSourceMemo),
    [db.projects, selectedCategory, subSourceMemo]
  );

  const catSavedProjects = useMemo(
    () => db.projects.filter((p) => p.category === selectedCategory),
    [db.projects, selectedCategory]
  );

  const enrichedPendingProjects = useMemo(() => {
    if (!meta.supportsProjects || !subSourceMemo) return [];
    return computeEnrichedProjects(db, {
      category: selectedCategory,
      dcMemo: subSourceMemo,
      pendingOnly: true,
    });
  }, [db, meta.supportsProjects, selectedCategory, subSourceMemo]);

  useEffect(() => {
    setExpandedPendingProjId(null);
    setTransferringProjId(null);
  }, [subSourceMemo]);

  // Reset batch selections cleanly only when category changes
  useEffect(() => {
    syncedMasterCardsRef.current = {};
    setDealerBatchState({});
    setUnoBatchQty({});
  }, [selectedCategory]);

  // Populate/preserve batch rows cleanly when master lists or projects load
  useEffect(() => {
    if (isDealerOrEpFlow && isSubKernel) {
      setDealerBatchState((prev) => {
        const next: Record<
          string,
          { selected: boolean; cards: number; unused: number; qty: string; openingStockMt?: string }
        > = {};
        for (const m of db.millers) {
          next[m.id] = prev[m.id] || { selected: false, cards: 0, unused: 0, qty: '0.000' };
        }
        return next;
      });
      setMillerRoles((prev) => {
        const next: Record<string, MillerRecipientRole> = { ...prev };
        for (const m of db.millers) {
          if (!next[m.id]) {
            next[m.id] = m.recipientRole || 'mill';
          }
        }
        return next;
      });
    } else if (meta.flowType === 'dealer_food') {
      setDealerBatchState((prev) => {
        const next: Record<
          string,
          { selected: boolean; cards: number; unused: number; qty: string; openingStockMt?: string }
        > = {};
        for (const d of db.foodDealers) {
          const masterKey = `food:${d.id}`;
          const prevEntry = prev[d.id];
          const masterChanged = syncedMasterCardsRef.current[masterKey] !== d.cardCount;
          if (prevEntry && !masterChanged) {
            next[d.id] = prevEntry;
          } else {
            const unused = prevEntry?.unused ?? 0;
            const q =
              d.cardCount > 0
                ? round3(Math.max(0, d.cardCount - unused) * 0.03)
                : d.totalQty > 0
                  ? round3(d.totalQty)
                  : 0;
            next[d.id] = {
              selected: q > 0 || d.cardCount > 0,
              cards: d.cardCount,
              unused,
              qty: q.toFixed(3),
            };
            syncedMasterCardsRef.current[masterKey] = d.cardCount;
          }
        }
        return next;
      });
    } else if (meta.flowType === 'dealer_oms') {
      const isTcbCat = selectedCategory === 'ওএমএস টিসিবি';
      setDealerBatchState((prev) => {
        const next: Record<
          string,
          { selected: boolean; cards: number; unused: number; qty: string; openingStockMt?: string }
        > = {};
        for (const d of allOmsCategoryDealers) {
          if (isTcbCat) {
            const tcbKey = `tcb:${d.key}`;
            const prevEntry = prev[d.key];
            const tcbChanged = syncedMasterCardsRef.current[tcbKey] !== d.tcbCardCount;
            if (prevEntry && !tcbChanged) {
              next[d.key] = prevEntry;
            } else {
              const unused = prevEntry?.unused ?? 0;
              const q = round3(Math.max(0, d.tcbCardCount - unused) * 0.005);
              next[d.key] = {
                selected: d.tcbCardCount > 0 || q > 0,
                cards: d.tcbCardCount,
                unused,
                openingStockMt: unused > 0 ? round3(unused * 0.005).toFixed(3) : '',
                qty: q.toFixed(3),
              };
              syncedMasterCardsRef.current[tcbKey] = d.tcbCardCount;
            }
          } else {
            const omsKey = `oms:${d.key}`;
            const prevEntry = prev[d.key];
            const cardChanged = syncedMasterCardsRef.current[omsKey] !== d.cardCount;
            if (prevEntry && !cardChanged) {
              next[d.key] = prevEntry;
            } else {
              const unused = prevEntry?.unused ?? 0;
              next[d.key] = {
                selected: prevEntry?.selected ?? d.cardCount > 0,
                cards: d.cardCount,
                unused,
                qty: prevEntry?.qty || '1.000',
                openingStockMt:
                  prevEntry?.openingStockMt !== undefined && prevEntry.openingStockMt !== ''
                    ? prevEntry.openingStockMt
                    : unused > 0
                      ? round3(unused * 0.005).toFixed(3)
                      : '',
              };
              syncedMasterCardsRef.current[omsKey] = d.cardCount;
            }
          }
        }
        return next;
      });
    } else if (meta.flowType === 'ep') {
      setDealerBatchState((prev) => {
        const next: Record<string, { selected: boolean; cards: number; unused: number; qty: string }> = {};
        for (const f of db.fireServices) {
          next[f.id] = prev[f.id] || { selected: true, cards: 0, unused: 0, qty: '1.000' };
        }
        return next;
      });
    } else {
      setUnoBatchQty((prev) => {
        const nextUno: Record<string, { selected: boolean; qty: string; presidentName?: string }> = {};
        for (const ep of enrichedPendingProjects) {
          const p = ep.project;
          nextUno[p.id] = prev[p.id] || {
            selected: false,
            qty: ep.pendingQty.toFixed(3),
            presidentName: p.presidentName || '',
          };
        }
        for (const p of dcProjectsForSelected) {
          if (!nextUno[p.id]) {
            nextUno[p.id] = prev[p.id] || {
              selected: false,
              qty: p.allocationQty.toFixed(3),
              presidentName: p.presidentName || '',
            };
          }
        }
        for (const ch of db.chairmen) {
          nextUno[ch.id] = prev[ch.id] || { selected: false, qty: '' };
        }
        return nextUno;
      });
    }
  }, [
    selectedCategory,
    meta.flowType,
    isDealerOrEpFlow,
    isSubKernel,
    subSourceMemo,
    db.millers,
    db.foodDealers,
    allOmsCategoryDealers,
    db.fireServices,
    db.chairmen,
    dcProjectsForSelected,
    enrichedPendingProjects,
  ]);

  const showResult = (res: ActionResult) => {
    setFeedback({
      ok: res.ok,
      text: res.ok ? res.message || 'সংরক্ষিত হয়েছে।' : res.error || 'সংরক্ষণ করা যায়নি।',
    });
  };

  const makeLetterId = () => `ltr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const persistSlotLetter = (
    slot: 'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf',
    stage: ScannedLetterStage,
    category: string,
    memoNo: string,
    memoDate: string,
    letterId: string | undefined
  ) => {
    const pages = pendingScans[slot];
    if (!letterId || !pages?.length) return;
    void saveScannedLetter({
      id: letterId,
      stage,
      category,
      memoNo,
      memoDate,
      pages,
    });
    setPendingScans((prev) => {
      const next = { ...prev };
      delete next[slot];
      return next;
    });
  };

  const scoreNameMatch = (query: string, candidate: string): number => {
    const clean = (s: string) =>
      bnToEnDigits(s || '')
        .toLowerCase()
        .replace(/[.,/#!$%^&*;:{}=\-_`~()'"।|]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    const q = clean(query);
    const c = clean(candidate);
    if (!q || !c) return 0;
    if (q === c) return 100;
    if (c.includes(q) || q.includes(c)) return 65;
    const qTokens = q.split(' ').filter((t) => t.length >= 2);
    const cTokens = new Set(c.split(' ').filter((t) => t.length >= 2));
    let score = 0;
    for (const t of qTokens) {
      if (cTokens.has(t) || c.includes(t)) score += 18;
    }
    return score;
  };

  const renderLetterLink = (
    stage: ScannedLetterStage,
    category: string,
    memoNo: string,
    scannedLetterId?: string
  ) => {
    void scannedLettersVersion;
    const letter = resolveScannedLetterForRecord({
      scannedLetterId,
      stage,
      category,
      memoNo,
    });
    if (!letter) return null;
    return (
      <button
        type="button"
        data-no-pager-drag="true"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          setViewingLetter(letter);
        }}
        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50/90 hover:bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 cursor-pointer shrink-0"
        title="স্ক্যানকৃত মূল পত্র দেখুন"
      >
        <FileText className="h-3 w-3" />
        <span>পত্র দেখুন</span>
      </button>
    );
  };

  const handleQuickStageScan = async (
    slot: 'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf',
    ocrStage: AllocationStageOcrType,
    targetCat: AllocationCategory,
    fileList: FileList | File[] | null
  ) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).slice(0, 6);
    setStageScanBusy(slot);
    try {
      const processed = await Promise.all(
        files.map(async (f) => {
          const [ocrPrep, archived] = await Promise.all([
            prepareImageForOcr(f, true),
            compressLetterPageForArchive(f),
          ]);
          return { ocrPrep, archived };
        })
      );

      const ocrImages = processed
        .map((x) => ({ base64: x.ocrPrep.base64, mimeType: x.ocrPrep.mimeType }))
        .filter((x) => x.base64.trim().length > 0);
      const archivedPages = processed
        .map((x) => x.archived)
        .filter((x) => x.dataUrl.trim().length > 0);

      if (ocrImages.length === 0) {
        setFeedback({ ok: false, text: 'ফাইল পড়া যায়নি।' });
        return;
      }

      if (archivedPages.length > 0) {
        setPendingScans((prev) => ({ ...prev, [slot]: archivedPages }));
      }

      let recipientsList: Array<{ name: string; unionName?: string; salesCenter?: string }> = [];
      if (ocrStage === 'ucf') {
        if (isSubKernel) {
          recipientsList = db.millers.map((m) => ({
            name: getMillerRecipientName(m, millerRoles[m.id] || m.recipientRole || 'mill'),
            unionName: m.unionName || m.address,
            salesCenter: m.millName,
          }));
        } else if (meta.flowType === 'dealer_food') {
          recipientsList = db.foodDealers.map((d) => ({
            name: d.dealerName,
            unionName: d.unionName,
            salesCenter: d.salesCenter,
          }));
        } else if (meta.flowType === 'dealer_oms') {
          recipientsList = filteredOmsDealers.map((d) => ({
            name: d.dealerName,
            unionName: d.areaType === 'পৌরসভা' ? d.municipality : d.unionName,
            salesCenter: d.salesCenter,
          }));
        } else if (meta.flowType === 'ep') {
          recipientsList = db.fireServices.map((f) => ({
            name: f.officeName,
            unionName: f.divisionName,
          }));
        }
      } else if (ocrStage === 'uno') {
        if (meta.supportsProjects) {
          recipientsList = enrichedPendingProjects.map((ep) => ({
            name: `${ep.project.projectNo} ${ep.project.presidentName || ep.project.projectName}`,
            unionName: ep.project.unionName,
          }));
        } else {
          recipientsList = db.chairmen.map((ch) => ({
            name: ch.chairmanName,
            unionName: ch.unionName,
          }));
        }
      }

      const ocrRes = await runAiAllocationOcr({
        images: ocrImages,
        stage: ocrStage,
        category: targetCat,
        officePlaceHint: db.officer.officerPlace || '',
        availableCategories: CATEGORIES.map((c) => c.category),
        unionsList: db.officer.unions || [],
        recipientsList,
        precision: 'fast',
      });

      const validIso = /^\d{4}-\d{2}-\d{2}$/.test((ocrRes.memoDateIso || '').trim())
        ? ocrRes.memoDateIso.trim()
        : '';

      const matchedOfficeCat =
        slot === 'officeMin' && ocrRes.categoryHint
          ? CATEGORIES.find(
              (c) =>
                c.category === ocrRes.categoryHint ||
                scoreNameMatch(ocrRes.categoryHint, c.category) >= 60
            )?.category
          : undefined;

      const applyScanToForm = () => {
        if (slot === 'officeMin') {
          if (matchedOfficeCat && !editingOfficeMinId) {
            setOffMinCat(matchedOfficeCat);
            setOffMinGrain(CATEGORY_BY_NAME[matchedOfficeCat]?.defaultGrain || 'চাল');
          }
          if (ocrRes.memoNo) setOffMinMemo(ocrRes.memoNo.trim());
          if (validIso) setOffMinDate(validIso);
          const effOffKernel =
            ocrRes.grain === 'কার্নেল' || (matchedOfficeCat || offMinCat) === 'কার্নেল'
              ? 'কার্নেল'
              : undefined;
          if (ocrRes.allocationQtyMt > 0) {
            setOffMinQty(formatEnQtyStr(ocrRes.allocationQtyMt, effOffKernel));
          }
          if (GRAIN_OPTIONS.includes(ocrRes.grain as GrainType)) {
            setOffMinGrain(ocrRes.grain as GrainType);
          }
          if (ocrRes.phase >= 1 && ocrRes.phase <= 4) {
            setOffMinPhase(String(Math.round(ocrRes.phase)));
          }
          if (ocrRes.comment) setOffMinComment(ocrRes.comment.trim());
        } else if (slot === 'ministry') {
          if (ocrRes.memoNo) setMinMemo(ocrRes.memoNo.trim());
          if (validIso) setMinDate(validIso);
          const effMinKernel =
            ocrRes.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined;
          if (ocrRes.allocationQtyMt > 0) {
            setMinQty(formatEnQtyStr(ocrRes.allocationQtyMt, effMinKernel));
          }
          if (GRAIN_OPTIONS.includes(ocrRes.grain as GrainType)) {
            setMinGrain(ocrRes.grain as GrainType);
          }
          if (ocrRes.phase >= 1 && ocrRes.phase <= 4) {
            setMinPhase(String(Math.round(ocrRes.phase)));
          }
          if (ocrRes.comment) setMinComment(ocrRes.comment.trim());
        } else if (slot === 'dc') {
          let dcGrainHint: 'কার্নেল' | undefined =
            ocrRes.grain === 'কার্নেল' || isDcKernel ? 'কার্নেল' : undefined;
          if (ocrRes.sourceMemoHint) {
            const pool = editingDcId ? catMinistryList : availableMinistryMemos;
            const matchedMin = pool.find(
              (m) =>
                memosLikelyMatch(m.memoNo, ocrRes.sourceMemoHint) ||
                normMemoNo(ocrRes.sourceMemoHint).includes(normMemoNo(m.memoNo))
            );
            if (matchedMin) {
              setDcMinMemo(matchedMin.memoNo);
              setInspectedMinMemo(matchedMin.memoNo);
              if (matchedMin.grain === 'কার্নেল' || selectedCategory === 'কার্নেল') {
                dcGrainHint = 'কার্নেল';
              }
            }
          }
          if (ocrRes.memoNo) setDcMemo(ocrRes.memoNo.trim());
          if (validIso) setDcDate(validIso);
          let nextQty = roundByGrain(Number(ocrRes.allocationQtyMt) || 0, dcGrainHint);
          const looksLikeProjectText = (s: string) =>
            /(রাস্তা|সড়ক|মাটি|সংস্কার|মেরামত|কালভার্ট|ব্রিজ|সেতু|মসজিদ|মাদ্রাসা|স্কুল|বিদ্যালয়|মন্দির|গির্জা|ঈদগাহ|কবরস্থান|শ্মশান|নির্মাণ|উন্নয়ন|প্রকল্প|খাল|পুকুর|হাট|বাজার|আশ্রয়ণ|মাঠ|হল|ঘর|সোলার|নলকূপ|ড্রেন)/i.test(
              s || ''
            );
          if (meta.supportsProjects && !editingDcId && (ocrRes.allocations || []).length > 0) {
            const parsedProjects: ProjectDraft[] = ocrRes.allocations.map((a, idx) => {
              let projName = (a.projectName || '').trim();
              let presName = (a.recipientName || '').trim();
              if (!projName) {
                if (looksLikeProjectText(presName)) {
                  projName = presName;
                  presName = '';
                } else if (ocrRes.allocations.length === 1 && looksLikeProjectText(ocrRes.comment || '')) {
                  projName = (ocrRes.comment || '').trim();
                }
              }
              return {
                projectNo: (a.projectNo || '').trim() || toBnDigits(String(idx + 1)),
                projectName: projName,
                presidentName: presName,
                unionName: matchKnownUnionName(a.unionName || '', projName),
                allocationQty:
                  a.allocationQtyMt > 0 ? formatEnQtyStr(a.allocationQtyMt, dcGrainHint) : '',
              };
            });
            setProjectDrafts(parsedProjects);
            const projSum = roundByGrain(
              parsedProjects.reduce((s, p) => s + parseNum(p.allocationQty), 0),
              dcGrainHint
            );
            if (nextQty <= 0 && projSum > 0) nextQty = projSum;
          } else if (
            meta.supportsProjects &&
            !editingDcId &&
            (ocrRes.comment || '').trim() &&
            looksLikeProjectText(ocrRes.comment || '') &&
            nextQty > 0
          ) {
            setProjectDrafts([
              {
                projectNo: '১',
                projectName: (ocrRes.comment || '').trim(),
                presidentName: '',
                unionName: matchKnownUnionName('', ocrRes.comment || ''),
                allocationQty: formatEnQtyStr(nextQty, dcGrainHint),
              },
            ]);
          }
          if (nextQty > 0) setDcQty(formatEnQtyStr(nextQty, dcGrainHint));
        } else if (slot === 'ucf') {
          if (ocrRes.sourceMemoHint) {
            const pool = meta.requiresDC ? catDCList : catMinistryList;
            const matchedSrc = pool.find((x) => {
              const memo = 'dcMemo' in x ? x.dcMemo : x.memoNo;
              return (
                memosLikelyMatch(memo, ocrRes.sourceMemoHint) ||
                normMemoNo(ocrRes.sourceMemoHint).includes(normMemoNo(memo))
              );
            });
            if (matchedSrc) {
              const memo = 'dcMemo' in matchedSrc ? matchedSrc.dcMemo : matchedSrc.memoNo;
              setSubSourceMemo(memo);
              setInspectedSubSourceMemo(memo);
            }
          }
          if (ocrRes.memoNo) setSubUnoMemo(ocrRes.memoNo.trim());
          if (validIso) setSubUnoDate(validIso);

          const extractedRows = ocrRes.allocations || [];
          if (extractedRows.length > 0) {
            if (isSubKernel) {
              setDealerBatchState((prev) => {
                const next = { ...prev };
                for (const row of extractedRows) {
                  let bestId = '';
                  let bestScore = 0;
                  for (const m of db.millers) {
                    const name = getMillerRecipientName(m, millerRoles[m.id] || m.recipientRole || 'mill');
                    const sc = Math.max(
                      scoreNameMatch(row.recipientName, name),
                      scoreNameMatch(row.recipientName, m.millName || '')
                    );
                    if (sc > bestScore) {
                      bestScore = sc;
                      bestId = m.id;
                    }
                  }
                  if (bestId && bestScore >= 25 && row.allocationQtyMt > 0) {
                    next[bestId] = {
                      ...(next[bestId] || { cards: 0, unused: 0 }),
                      selected: true,
                      qty: formatEnQtyStr(row.allocationQtyMt, 'কার্নেল'),
                    };
                  }
                }
                return next;
              });
            } else if (meta.flowType === 'dealer_food') {
              setDealerBatchState((prev) => {
                const next = { ...prev };
                for (const row of extractedRows) {
                  let bestId = '';
                  let bestScore = 0;
                  for (const d of db.foodDealers) {
                    const sc =
                      scoreNameMatch(row.recipientName, d.dealerName) +
                      (scoreNameMatch(row.unionName, d.unionName) >= 40 ? 20 : 0);
                    if (sc > bestScore) {
                      bestScore = sc;
                      bestId = d.id;
                    }
                  }
                  if (bestId && bestScore >= 25) {
                    const cur = next[bestId] || { selected: false, cards: 0, unused: 0, qty: '0.000' };
                    const cards = row.cardCount > 0 ? Math.round(row.cardCount) : cur.cards;
                    const kHint = isSubKernel ? 'কার্নেল' : undefined;
                    const qtyVal =
                      row.allocationQtyMt > 0
                        ? roundByGrain(row.allocationQtyMt, kHint)
                        : cards > 0
                          ? round3(Math.max(0, cards - cur.unused) * 0.03)
                          : parseNum(cur.qty);
                    next[bestId] = {
                      ...cur,
                      selected: qtyVal > 0 || cards > 0,
                      cards,
                      qty: formatEnQtyStr(qtyVal, kHint),
                    };
                  }
                }
                return next;
              });
            } else if (meta.flowType === 'dealer_oms') {
              setDealerBatchState((prev) => {
                const next = { ...prev };
                for (const row of extractedRows) {
                  let bestKey = '';
                  let bestScore = 0;
                  for (const d of filteredOmsDealers) {
                    const area = d.areaType === 'পৌরসভা' ? d.municipality : d.unionName;
                    const sc =
                      scoreNameMatch(row.recipientName, d.dealerName) +
                      scoreNameMatch(row.salesCenter, d.salesCenter) * 0.4 +
                      (scoreNameMatch(row.unionName, area) >= 40 ? 15 : 0);
                    if (sc > bestScore) {
                      bestScore = sc;
                      bestKey = d.key;
                    }
                  }
                  if (bestKey && bestScore >= 25) {
                    const cur = next[bestKey] || { selected: false, cards: 0, unused: 0, qty: '0.000' };
                    const cards = row.cardCount > 0 ? Math.round(row.cardCount) : cur.cards;
                    const kHint = isSubKernel ? 'কার্নেল' : undefined;
                    const qtyVal =
                      row.allocationQtyMt > 0 ? roundByGrain(row.allocationQtyMt, kHint) : parseNum(cur.qty);
                    next[bestKey] = {
                      ...cur,
                      selected: qtyVal > 0,
                      cards,
                      qty: formatEnQtyStr(qtyVal, kHint),
                    };
                  }
                }
                return next;
              });
            } else if (meta.flowType === 'ep') {
              setDealerBatchState((prev) => {
                const next = { ...prev };
                for (const row of extractedRows) {
                  let bestId = '';
                  let bestScore = 0;
                  for (const f of db.fireServices) {
                    const sc = scoreNameMatch(row.recipientName, f.officeName);
                    if (sc > bestScore) {
                      bestScore = sc;
                      bestId = f.id;
                    }
                  }
                  if (bestId && bestScore >= 25 && row.allocationQtyMt > 0) {
                    next[bestId] = {
                      ...(next[bestId] || { cards: 0, unused: 0 }),
                      selected: true,
                      qty: formatEnQtyStr(row.allocationQtyMt, isSubKernel ? 'কার্নেল' : undefined),
                    };
                  }
                }
                return next;
              });
            }
          }
        } else if (slot === 'uno') {
          if (ocrRes.sourceMemoHint) {
            const pool = meta.requiresDC ? catDCList : catMinistryList;
            const matchedSrc = pool.find((x) => {
              const memo = 'dcMemo' in x ? x.dcMemo : x.memoNo;
              return (
                memosLikelyMatch(memo, ocrRes.sourceMemoHint) ||
                normMemoNo(ocrRes.sourceMemoHint).includes(normMemoNo(memo))
              );
            });
            if (matchedSrc) {
              const memo = 'dcMemo' in matchedSrc ? matchedSrc.dcMemo : matchedSrc.memoNo;
              setSubSourceMemo(memo);
              setInspectedSubSourceMemo(memo);
            }
          }
          if (ocrRes.memoNo) setSubUnoMemo(ocrRes.memoNo.trim());
          if (validIso) setSubUnoDate(validIso);

          const extractedRows = ocrRes.allocations || [];
          if (extractedRows.length > 0) {
            if (meta.supportsProjects) {
              const kHint = isSubKernel ? 'কার্নেল' : undefined;
              const looksLikeProjectText = (s: string) =>
                /(রাস্তা|সড়ক|মাটি|সংস্কার|মেরামত|কালভার্ট|ব্রিজ|সেতু|মসজিদ|মাদ্রাসা|স্কুল|বিদ্যালয়|মন্দির|গির্জা|ঈদগাহ|কবরস্থান|শ্মশান|নির্মাণ|উন্নয়ন|প্রকল্প|খাল|পুকুর|হাট|বাজার|আশ্রয়ণ|মাঠ|হল|ঘর|সোলার|নলকূপ|ড্রেন)/i.test(
                  s || ''
                );
              const normalizedRows = extractedRows.map((row, idx) => {
                let pName = (row.projectName || '').trim();
                let rName = (row.recipientName || '').trim();
                if (!pName) {
                  if (looksLikeProjectText(rName)) {
                    pName = rName;
                    rName = '';
                  } else if (extractedRows.length === 1 && looksLikeProjectText(ocrRes.comment || '')) {
                    pName = (ocrRes.comment || '').trim();
                  }
                }
                return {
                  ...row,
                  projectName: pName,
                  recipientName: rName,
                  projectNo: (row.projectNo || '').trim() || (pName ? toBnDigits(String(idx + 1)) : ''),
                };
              });

              // Candidate pending projects: prefer active source memo, else scan across all DC projects in category
              const searchPendingPool =
                enrichedPendingProjects.length > 0
                  ? enrichedPendingProjects.map((ep) => ({
                      project: ep.project,
                      pendingQty: ep.pendingQty,
                    }))
                  : db.projects
                      .filter((p) => p.category === selectedCategory)
                      .map((p) => ({ project: p, pendingQty: p.allocationQty }));

              const matchedUpdates: Record<
                string,
                { selected: boolean; qty: string; presidentName?: string }
              > = {};
              let matchedCount = 0;
              let autoMatchedDcMemo = '';

              for (const row of normalizedRows) {
                let bestId = '';
                let bestDcMemo = '';
                let bestScore = 0;
                let bestPendingQty = 0;
                let bestPres = '';
                for (const ep of searchPendingPool) {
                  const p = ep.project;
                  const noMatch =
                    row.projectNo &&
                    normMemoNo(bnToEnDigits(row.projectNo)) === normMemoNo(bnToEnDigits(p.projectNo))
                      ? 80
                      : 0;
                  const sc =
                    noMatch +
                    scoreNameMatch(row.projectName, p.projectName) +
                    scoreNameMatch(row.recipientName, p.presidentName) * 0.6 +
                    (scoreNameMatch(row.unionName, p.unionName) >= 40 ? 20 : 0);
                  if (sc > bestScore) {
                    bestScore = sc;
                    bestId = p.id;
                    bestDcMemo = p.dcMemo;
                    bestPendingQty = ep.pendingQty;
                    bestPres = p.presidentName || '';
                  }
                }
                if (bestId && bestScore >= 25) {
                  matchedCount += 1;
                  if (!autoMatchedDcMemo && bestDcMemo) autoMatchedDcMemo = bestDcMemo;
                  const qtyVal =
                    row.allocationQtyMt > 0 ? roundByGrain(row.allocationQtyMt, kHint) : bestPendingQty;
                  matchedUpdates[bestId] = {
                    selected: true,
                    qty: formatEnQtyStr(qtyVal, kHint),
                    presidentName: row.recipientName.trim() || bestPres || '',
                  };
                }
              }

              if (matchedCount > 0) {
                if (!subSourceMemo && autoMatchedDcMemo) {
                  setSubSourceMemo(autoMatchedDcMemo);
                  setInspectedSubSourceMemo(autoMatchedDcMemo);
                }
                setUnoBatchQty((prev) => ({ ...prev, ...matchedUpdates }));
                scrollToSubTab('project');
              } else {
                setUnoManualRows(
                  normalizedRows.map((row, idx) => ({
                    id: `um-${Date.now()}-${idx}`,
                    unionName: matchKnownUnionName(
                      row.unionName || '',
                      `${row.projectName} ${row.recipientName}`
                    ),
                    recipientName: row.recipientName || row.projectName,
                    projectNo: row.projectNo,
                    projectName: row.projectName,
                    qty: row.allocationQtyMt > 0 ? formatEnQtyStr(row.allocationQtyMt, kHint) : '',
                  }))
                );
                scrollToSubTab('manual');
              }
            } else if (activeSubTab === 'manual') {
              const kHint = isSubKernel ? 'কার্নেল' : undefined;
              setUnoManualRows(
                extractedRows.map((row, idx) => ({
                  id: `um-${Date.now()}-${idx}`,
                  unionName: matchKnownUnionName(row.unionName || '', row.recipientName || ''),
                  recipientName: (row.recipientName || '').trim(),
                  projectNo: (row.projectNo || '').trim(),
                  projectName: (row.projectName || '').trim(),
                  qty: row.allocationQtyMt > 0 ? formatEnQtyStr(row.allocationQtyMt, kHint) : '',
                }))
              );
            } else {
              let matchedChairmenCount = 0;
              const kHint = isSubKernel ? 'কার্নেল' : undefined;
              const updates: Record<string, { selected: boolean; qty: string }> = {};
              for (const row of extractedRows) {
                let bestId = '';
                let bestScore = 0;
                for (const ch of db.chairmen) {
                  const sc = Math.max(
                    scoreNameMatch(row.unionName, ch.unionName),
                    scoreNameMatch(row.recipientName, ch.chairmanName)
                  );
                  if (sc > bestScore) {
                    bestScore = sc;
                    bestId = ch.id;
                  }
                }
                if (bestId && bestScore >= 35 && row.allocationQtyMt > 0) {
                  matchedChairmenCount += 1;
                  updates[bestId] = {
                    selected: true,
                    qty: formatEnQtyStr(row.allocationQtyMt, kHint),
                  };
                }
              }
              if (matchedChairmenCount > 0) {
                setUnoBatchQty((prev) => ({ ...prev, ...updates }));
              } else {
                setUnoManualRows(
                  extractedRows.map((row, idx) => ({
                    id: `um-${Date.now()}-${idx}`,
                    unionName: matchKnownUnionName(row.unionName || '', row.recipientName || ''),
                    recipientName: (row.recipientName || '').trim(),
                    projectNo: (row.projectNo || '').trim(),
                    projectName: (row.projectName || '').trim(),
                    qty: row.allocationQtyMt > 0 ? formatEnQtyStr(row.allocationQtyMt, kHint) : '',
                  }))
                );
                scrollToSubTab('manual');
              }
            }
          }
        }

        setFeedback({
          ok: true,
          text: 'পত্রের তথ্য বসানো হয়েছে। যাচাই করে সংরক্ষণ করুন।',
        });
      };

      const effectiveCat = slot === 'officeMin' ? matchedOfficeCat || offMinCat : targetCat;
      const scannedMemo = (ocrRes.memoNo || '').trim();
      const stageForDup: AllocationMemoStage = slot === 'officeMin' ? 'ministry' : slot;
      const excludeForDup =
        slot === 'officeMin'
          ? editingOfficeMinId || undefined
          : slot === 'ministry'
            ? editingMinId || undefined
            : slot === 'dc'
              ? editingDcId || undefined
              : undefined;
      const scanDupMatch = scannedMemo
        ? findMemoUsageInCategory(db, {
            category: effectiveCat,
            memoNo: scannedMemo,
            stage: stageForDup,
            excludeId: excludeForDup,
          })
        : null;

      if (scanDupMatch) {
        setDupPrompt({
          sourceKind: 'ai',
          match: scanDupMatch,
          onConfirm: () => {
            markApprovedDup(stageForDup, effectiveCat, scannedMemo);
            setDupPrompt(null);
            applyScanToForm();
          },
          onCancel: () => {
            setDupPrompt(null);
            setPendingScans((prev) => ({ ...prev, [slot]: undefined }));
            setFeedback({
              ok: false,
              text: `স্মারক নং "${toBnDigits(scannedMemo)}" ইতিপূর্বে «${effectiveCat}» খাতে ব্যবহার করা হয়েছে — এন্ট্রি বাতিল করা হয়েছে।`,
            });
          },
        });
        return;
      }

      applyScanToForm();
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'পত্র স্ক্যান করা যায়নি।',
      });
    } finally {
      setStageScanBusy(null);
    }
  };

  const renderCompactScanButton = (
    slot: 'officeMin' | 'ministry' | 'dc' | 'uno' | 'ucf',
    ocrStage: AllocationStageOcrType,
    targetCat: AllocationCategory
  ) => {
    const busy = stageScanBusy === slot;
    const attached = pendingScans[slot];
    const totalKb = attached
      ? Math.max(1, Math.round(attached.reduce((s, p) => s + (p.bytes || 0), 0) / 1024))
      : 0;
    return (
      <div className="inline-flex items-center gap-1.5 shrink-0">
        <input
          ref={(el) => {
            stageScanInputRefs.current[slot] = el;
          }}
          type="file"
          accept="image/*,application/pdf"
          multiple
          onChange={(e) => {
            void handleQuickStageScan(slot, ocrStage, targetCat, e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        <input
          ref={(el) => {
            stageCamInputRefs.current[slot] = el;
          }}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={(e) => {
            void handleQuickStageScan(slot, ocrStage, targetCat, e.target.files);
            e.target.value = '';
          }}
          className="hidden"
        />
        {attached && attached.length > 0 && (
          <span
            data-no-pager-drag="true"
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-1.5 py-1 text-[10px] font-bold text-indigo-800"
          >
            <button
              type="button"
              data-no-pager-drag="true"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setViewingLetter({
                  id: `preview-${slot}`,
                  stage: ocrStage,
                  category: targetCat,
                  memoNo:
                    slot === 'officeMin'
                      ? offMinMemo || 'প্রিভিউ'
                      : slot === 'ministry'
                        ? minMemo || 'প্রিভিউ'
                        : slot === 'dc'
                          ? dcMemo || 'প্রিভিউ'
                          : subUnoMemo || 'প্রিভিউ',
                  memoDate:
                    slot === 'officeMin'
                      ? offMinDate
                      : slot === 'ministry'
                        ? minDate
                        : slot === 'dc'
                          ? dcDate
                          : subUnoDate,
                  pages: attached,
                  totalBytes: attached.reduce((s, p) => s + (p.bytes || 0), 0),
                  createdAt: new Date().toISOString(),
                });
              }}
              className="inline-flex items-center gap-0.5 hover:underline cursor-pointer"
              title="স্ক্যানকৃত পত্র দেখুন"
            >
              <FileText className="h-3 w-3" />
              <span>{toBnDigits(totalKb)} KB</span>
            </button>
            <button
              type="button"
              data-no-pager-drag="true"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setPendingScans((prev) => {
                  const next = { ...prev };
                  delete next[slot];
                  return next;
                });
              }}
              aria-label="সংযুক্ত পত্র বাদ দিন"
              className="text-indigo-500 hover:text-rose-600 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        )}
        <button
          type="button"
          data-no-pager-drag="true"
          disabled={stageScanBusy !== null}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setInAppCameraSlot({ kind: 'stage', slot, ocrStage, targetCat });
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-50 px-2 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer shrink-0"
          title="ক্যামেরা চালু করে সরাসরি পত্র স্ক্যান করুন"
        >
          <Camera className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">ক্যামেরা</span>
        </button>
        <button
          type="button"
          data-no-pager-drag="true"
          disabled={stageScanBusy !== null}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            stageScanInputRefs.current[slot]?.click();
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-indigo-800 cursor-pointer shrink-0"
          title="ছবি বা PDF ফাইল দিয়ে পত্র স্ক্যান করুন"
        >
          {busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ScanText className="h-3.5 w-3.5" />
          )}
          <span>{busy ? 'স্ক্যান হচ্ছে...' : 'ছবি / PDF'}</span>
        </button>
      </div>
    );
  };

  const resetMinistryForm = () => {
    setEditingMinId(null);
    setMinMemo('');
    setMinDate(todayIsoDate());
    setMinQty('');
    setMinGrain(meta.defaultGrain || 'চাল');
    setMinPhase('1');
    setMinComment('');
  };

  const executeSaveMinistry = (allowDuplicateMemo = false) => {
    const attachedLetterId = pendingScans.ministry?.length ? makeLetterId() : undefined;
    if (editingMinId && onUpdateMinistry) {
      const res = onUpdateMinistry(editingMinId, {
        memoNo: minMemo,
        memoDate: minDate,
        allocationQty: parseNum(minQty),
        grain: minGrain,
        phase: meta.hasPhase ? parseNum(minPhase) || 1 : undefined,
        comment: minComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('ministry', 'ministry', selectedCategory, minMemo, minDate, attachedLetterId);
        resetMinistryForm();
      }
      return;
    }

    const res = onAddMinistry({
      category: selectedCategory,
      memoNo: minMemo,
      memoDate: minDate,
      allocationQty: parseNum(minQty),
      grain: minGrain,
      phase: meta.hasPhase ? parseNum(minPhase) || 1 : undefined,
      comment: minComment.trim() || undefined,
      ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
      ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
    });
    showResult(res);
    if (res.ok) {
      persistSlotLetter('ministry', 'ministry', selectedCategory, minMemo, minDate, attachedLetterId);
      const savedMemo = minMemo.trim();
      setDcMinMemo(savedMemo);
      setInspectedMinMemo(savedMemo);
      if (!meta.requiresDC) {
        setSubSourceMemo(savedMemo);
        setInspectedSubSourceMemo(savedMemo);
      }
      setMinMemo('');
      setMinQty('');
      setMinComment('');
    }
  };

  const handleSaveMinistry = (e: React.FormEvent) => {
    e.preventDefault();
    const memoTrim = minMemo.trim();
    const qtyVal = parseNum(minQty);
    if (memoTrim && qtyVal > 0 && minDupMatch) {
      if (isApprovedDup('ministry', selectedCategory, memoTrim)) {
        executeSaveMinistry(true);
        return;
      }
      setDupPrompt({
        sourceKind: 'manual',
        match: minDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          executeSaveMinistry(true);
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    executeSaveMinistry(false);
  };

  const handleDownloadProjectTemplate = () => {
    const wb = XLSX.utils.book_new();
    const wsProjects = XLSX.utils.aoa_to_sheet([
      ['প্রকল্প নং', 'প্রকল্পের নাম', 'সভাপতির নাম', 'ইউনিয়ন', 'বরাদ্দ (মে.টন)'],
    ]);
    wsProjects['!cols'] = [
      { wch: 15 },
      { wch: 36 },
      { wch: 24 },
      { wch: 20 },
      { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(wb, wsProjects, 'Projects');

    const wsInfo = XLSX.utils.aoa_to_sheet([
      ['কলাম', 'বিবরণ', 'উদাহরণ'],
      ['প্রকল্প নং', 'প্রকল্পের ক্রমিক বা কোড নম্বর', '১'],
      ['প্রকল্পের নাম', 'প্রকল্পের পূর্ণ বিবরণ', 'কবিরাজবাড়ি রাস্তা সংস্কার'],
      ['সভাপতির নাম', 'প্রকল্প সভাপতি / সেক্রেটারির নাম', 'মোঃ আব্দুর রহিম'],
      ['ইউনিয়ন', 'ইউনিয়নের নাম', db.officer.unions[0] || 'সদর'],
      ['বরাদ্দ (মে.টন)', 'বরাদ্দের পরিমাণ (সংখ্যা, ইংরেজি বা বাংলা অঙ্ক)', '৫.০০০'],
    ]);
    wsInfo['!cols'] = [{ wch: 18 }, { wch: 36 }, { wch: 26 }];
    XLSX.utils.book_append_sheet(wb, wsInfo, 'Instructions');

    const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const excelBlob = new Blob([wbOut], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerBlobDownload(excelBlob, `${selectedCategory}-প্রকল্প-টেম্পলেট.xlsx`);
    setFeedback({ ok: true, text: 'প্রকল্প এক্সেল টেম্পলেট ডাউনলোড হয়েছে।' });
  };

  const handleUploadProjectExcel = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const targetSheetName =
        wb.SheetNames.find((n) => n.toLowerCase() === 'projects') || wb.SheetNames[0];
      if (!targetSheetName) {
        setFeedback({ ok: false, text: 'এক্সেল ফাইলে কোনো শিট পাওয়া যায়নি।' });
        return;
      }
      const ws = wb.Sheets[targetSheetName];
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      if (matrix.length === 0) {
        setFeedback({ ok: false, text: 'এক্সেল ফাইলটি ফাঁকা রয়েছে।' });
        return;
      }

      const firstRow = (matrix[0] || []).map((c) => String(c ?? '').trim());
      const hasHeader = firstRow.some((cell) => {
        const l = cell.toLowerCase();
        return (
          l.includes('প্রকল্প') ||
          l.includes('project') ||
          l.includes('সভাপতি') ||
          l.includes('ইউনিয়ন') ||
          l.includes('বরাদ্দ') ||
          l.includes('qty')
        );
      });

      const findCol = (patterns: string[], fallbackIdx: number) => {
        if (!hasHeader) return fallbackIdx;
        const found = firstRow.findIndex((h) => {
          const l = h.toLowerCase();
          return patterns.some((p) => l.includes(p));
        });
        return found >= 0 ? found : fallbackIdx;
      };

      const colNo = findCol(['প্রকল্প নং', 'project no', 'no', 'নং'], 0);
      const colName = findCol(['প্রকল্পের নাম', 'project name', 'নাম', 'name'], 1);
      const colPres = findCol(['সভাপতি', 'সেক্রেটারি', 'president', 'secretary'], 2);
      const colUnion = findCol(['ইউনিয়ন', 'union'], 3);
      const colQty = findCol(['বরাদ্দ', 'পরিমাণ', 'qty', 'quantity', 'mt', 'টন'], 4);

      const dataRows = hasHeader ? matrix.slice(1) : matrix;
      const parsed: ProjectDraft[] = [];
      const seenNos = new Set(projectDrafts.map((p) => bnToEnDigits(p.projectNo).trim().toLowerCase()).filter(Boolean));

      for (const r of dataRows) {
        if (!Array.isArray(r) || r.every((c) => String(c ?? '').trim() === '')) continue;
        const rawNo = String(r[colNo] ?? '').trim();
        const rawName = String(r[colName] ?? '').trim();
        const rawPres = String(r[colPres] ?? '').trim();
        const rawUnion = String(r[colUnion] ?? '').trim();
        const rawQty = parseNum(String(r[colQty] ?? '0'));

        if (!rawNo && !rawName) continue;
        const projectNo = rawNo || `প্রকল্প-${projectDrafts.length + parsed.length + 1}`;
        const normKey = bnToEnDigits(projectNo).trim().toLowerCase();
        if (normKey && seenNos.has(normKey)) continue;
        if (normKey) seenNos.add(normKey);

        parsed.push({
          projectNo,
          projectName: rawName,
          presidentName: rawPres,
          unionName: rawUnion || db.officer.unions[0] || '',
          allocationQty: rawQty > 0 ? round3(rawQty).toFixed(3) : '',
        });
      }

      if (parsed.length === 0) {
        setFeedback({
          ok: false,
          text: 'এক্সেল থেকে কোনো বৈধ প্রকল্প সারি পাওয়া যায়নি। অনুগ্রহ করে টেম্পলেট কলাম যাচাই করুন।',
        });
        return;
      }

      const nextList = [...projectDrafts, ...parsed];
      setProjectDrafts(nextList);
      setUploadedExcelName(file.name);

      const sumQty = round3(nextList.reduce((s, p) => s + parseNum(p.allocationQty), 0));
      if (!editingDcId && sumQty > 0) {
        setDcQty(sumQty.toFixed(3));
      }
      setFeedback({
        ok: true,
        text: `${file.name} থেকে ${toBnDigits(parsed.length)}টি প্রকল্প লোড হয়েছে (মোট ${formatBnQty(sumQty)} মে.টন)।`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: `এক্সেল পড়তে সমস্যা হয়েছে: ${err instanceof Error ? err.message : 'ফাইল যাচাই করুন'}`,
      });
    }
  };

  const projectDraftTotalQty = useMemo(
    () => round3(projectDrafts.reduce((s, p) => s + parseNum(p.allocationQty), 0)),
    [projectDrafts]
  );

  const handleParseCsvProjects = () => {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const parsed: ProjectDraft[] = [];
    for (const line of lines) {
      const parts = line.split(/[,\t|]+/).map((p) => p.trim());
      if (parts.length >= 2) {
        parsed.push({
          projectNo: parts[0] || `প্রকল্প-${parsed.length + 1}`,
          projectName: parts[1] || '',
          presidentName: parts[2] || '',
          unionName: parts[3] || db.officer.unions[0] || '',
          allocationQty: String(parseNum(parts[4] || '0') || ''),
        });
      }
    }
    if (parsed.length === 0) {
      setFeedback({ ok: false, text: 'সঠিক ফরম্যাটে প্রকল্প লাইন দিন: প্রকল্প নং, প্রকল্পের নাম, সভাপতি, ইউনিয়ন, পরিমাণ' });
      return;
    }
    const nextList = [...projectDrafts, ...parsed];
    setProjectDrafts(nextList);
    setCsvText('');
    const sumQty = round3(nextList.reduce((s, p) => s + parseNum(p.allocationQty), 0));
    if (!editingDcId && (!dcQty || Number(dcQty) <= 0) && sumQty > 0) {
      setDcQty(sumQty.toFixed(3));
    }
    setFeedback({ ok: true, text: `${toBnDigits(parsed.length)}টি প্রকল্প যুক্ত হয়েছে।` });
  };

  const matchKnownUnionName = useCallback(
    (rawUnion: string, fallbackText = ''): string => {
      const known = db.officer.unions || [];
      const clean = String(rawUnion || '').trim();
      const searchSpace = `${clean} ${fallbackText}`.toLowerCase();
      if (clean) {
        const exact = known.find((u) => u.trim().toLowerCase() === clean.toLowerCase());
        if (exact) return exact;
      }
      for (const u of known) {
        const core = u
          .replace(/ইউনিয়ন|ইউনিয়ন|পৌরসভা/g, '')
          .trim()
          .toLowerCase();
        if (core && searchSpace.includes(core)) {
          return u;
        }
      }
      return clean || known[0] || '';
    },
    [db.officer.unions]
  );

  const executeDcProjectOcr = async (
    pagesToScan: Array<{ id: string; name: string; dataUrl: string; base64: string; mimeType: string }>
  ) => {
    if (pagesToScan.length === 0) {
      setDcOcrError('ডিসি বরাদ্দপত্রের অন্তত একটি ছবি বা PDF যুক্ত করুন।');
      return;
    }
    setDcOcrError(null);
    setDcOcrSummary(null);
    setDcOcrRunning(true);
    try {
      const res = await runAiDcProjectOcr({
        images: pagesToScan.map((p) => ({ base64: p.base64, mimeType: p.mimeType })),
        category: selectedCategory,
        unionsList: db.officer.unions || [],
        precision: dcOcrPrecision,
      });

      const looksLikeProj = (s: string) =>
        /(রাস্তা|সড়ক|মাটি|সংস্কার|মেরামত|কালভার্ট|ব্রিজ|সেতু|মসজিদ|মাদ্রাসা|স্কুল|বিদ্যালয়|মন্দির|গির্জা|ঈদগাহ|কবরস্থান|শ্মশান|নির্মাণ|উন্নয়ন|প্রকল্প|খাল|পুকুর|হাট|বাজার|আশ্রয়ণ|মাঠ|হল|ঘর|সোলার|নলকূপ|ড্রেন)/i.test(
          s || ''
        );
      const scannedProjects: ProjectDraft[] = (res.projects || [])
        .map((p, idx) => {
          let projName = (p.projectName || '').trim();
          let presName = (p.presidentName || '').trim();
          if (!projName && looksLikeProj(presName)) {
            projName = presName;
            presName = '';
          }
          const qtyVal = round3(Number(p.allocationQtyMt) || 0);
          return {
            projectNo: (p.projectNo || '').trim() || toBnDigits(String(idx + 1)),
            projectName: projName,
            presidentName: presName,
            unionName: matchKnownUnionName(p.unionName || '', projName),
            allocationQty: qtyVal > 0 ? qtyVal.toFixed(3) : '',
          };
        })
        .filter((p) => p.projectName || p.presidentName || parseNum(p.allocationQty) > 0);

      if (scannedProjects.length === 0) {
        const noProjMsg =
          'পত্র থেকে কোনো প্রকল্পের তালিকা পাওয়া যায়নি। দয়া করে আরও পরিষ্কার ও সোজা ছবি তুলে আবার চেষ্টা করুন।';
        setDcOcrError(noProjMsg);
        setFeedback({ ok: false, text: noProjMsg });
        return;
      }

      const applyDcOcrResult = () => {
        const nextList = dcOcrAppendMode
          ? [...projectDrafts, ...scannedProjects]
          : scannedProjects;
        setProjectDrafts(nextList);

        if (res.dcMemo && (!dcMemo.trim() || !dcOcrAppendMode)) {
          setDcMemo(res.dcMemo.trim());
        }
        if (res.dcMemoDateIso && /^\d{4}-\d{2}-\d{2}$/.test(res.dcMemoDateIso.trim())) {
          setDcDate(res.dcMemoDateIso.trim());
        }
        if (!dcMinMemo && res.ministryMemoHint) {
          const hint = res.ministryMemoHint.trim();
          const pool = editingDcId ? catMinistryList : availableMinistryMemos;
          const matchedMin = pool.find(
            (m) =>
              memosLikelyMatch(m.memoNo, hint) ||
              normMemoNo(hint).includes(normMemoNo(m.memoNo))
          );
          if (matchedMin) {
            setDcMinMemo(matchedMin.memoNo);
            setInspectedMinMemo(matchedMin.memoNo);
          }
        }

        const sumQty = round3(nextList.reduce((s, p) => s + parseNum(p.allocationQty), 0));
        const finalDcQty = sumQty > 0 ? sumQty : round3(Number(res.totalAllocationMt) || 0);
        if (finalDcQty > 0) {
          setDcQty(finalDcQty.toFixed(3));
        }

        setDcOcrSummary(
          `AI স্ক্যান সম্পন্ন! ${toBnDigits(scannedProjects.length)}টি প্রকল্প (${formatBnQty(sumQty)} মে.টন)${
            res.dcMemo ? ` · ডিসি স্মারক: ${toBnDigits(res.dcMemo)}` : ''
          } লোড হয়েছে। নিচে যাচাই করে "${dcStageLabel} বরাদ্দ সংরক্ষণ করুন" চাপুন।`
        );
        setFeedback({
          ok: true,
          text: `AI পত্র স্ক্যান থেকে ${toBnDigits(scannedProjects.length)}টি প্রকল্প (${formatBnQty(sumQty)} মে.টন) যুক্ত হয়েছে।`,
        });
      };

      const scannedDcMemo = (res.dcMemo || '').trim();
      const dcScanDupMatch = scannedDcMemo
        ? findMemoUsageInCategory(db, {
            category: selectedCategory,
            memoNo: scannedDcMemo,
            stage: 'dc',
            excludeId: editingDcId || undefined,
          })
        : null;

      if (dcScanDupMatch) {
        setDupPrompt({
          sourceKind: 'ai',
          match: dcScanDupMatch,
          onConfirm: () => {
            markApprovedDup('dc', selectedCategory, scannedDcMemo);
            setDupPrompt(null);
            applyDcOcrResult();
          },
          onCancel: () => {
            setDupPrompt(null);
            setDcOcrSummary(null);
            setFeedback({
              ok: false,
              text: `ডিসি স্মারক "${toBnDigits(scannedDcMemo)}" ইতিপূর্বে «${selectedCategory}» খাতে ব্যবহার করা হয়েছে — এন্ট্রি বাতিল করা হয়েছে।`,
            });
          },
        });
        return;
      }

      applyDcOcrResult();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ডিসি পত্র স্ক্যান করা যায়নি।';
      setDcOcrError(msg);
      setFeedback({ ok: false, text: msg });
    } finally {
      setDcOcrRunning(false);
    }
  };

  const handleDcOcrFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setDcOcrError(null);
    setDcOcrSummary(null);
    setDcOcrPreparing(true);
    const files = Array.from(fileList).slice(0, 8);
    try {
      const prepared = await Promise.all(
        files.map(async (f, idx) => {
          const [opt, archived] = await Promise.all([
            prepareImageForOcr(f, true),
            compressLetterPageForArchive(f),
          ]);
          return {
            id: `dc-ocr-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
            name: f.name || `পাতা-${idx + 1}`,
            dataUrl: opt.dataUrl,
            base64: opt.base64,
            mimeType: opt.mimeType,
            archived,
          };
        })
      );
      const validPrepared = prepared.filter((p) => p.base64.trim().length > 0);
      if (validPrepared.length === 0) {
        setDcOcrError('আপলোড করা ফাইলটি পড়া যায়নি। অনুগ্রহ করে ছবি (JPG/PNG) বা PDF দিন।');
        return;
      }
      const archivedPages = validPrepared
        .map((p) => p.archived)
        .filter((a) => a.dataUrl.trim().length > 0);
      if (archivedPages.length > 0) {
        setPendingScans((prev) => ({
          ...prev,
          dc: [...(prev.dc || []), ...archivedPages].slice(0, 8),
        }));
      }
      const nextPages = [...dcOcrPages, ...validPrepared].slice(0, 8);
      setDcOcrPages(nextPages);
      setDcOcrPreparing(false);
      if (dcOcrAutoScan && !dcOcrRunning) {
        await executeDcProjectOcr(nextPages);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ছবি লোড করা যায়নি।';
      setDcOcrError(msg);
      setFeedback({ ok: false, text: msg });
    } finally {
      setDcOcrPreparing(false);
    }
  };

  const handleRunDcProjectOcr = async () => {
    await executeDcProjectOcr(dcOcrPages);
  };

  const resetDCForm = () => {
    setEditingDcId(null);
    setDcMemo('');
    setDcDate(todayIsoDate());
    setDcQty('');
    setDcComment('');
    setProjectDrafts([]);
    setUploadedExcelName('');
    setDcOcrSummary(null);
    setDcOcrError(null);
  };

  const executeSaveDC = (allowDuplicateMemo = false) => {
    const attachedLetterId = pendingScans.dc?.length ? makeLetterId() : undefined;
    if (editingDcId && onUpdateDC) {
      const res = onUpdateDC(editingDcId, {
        ministryMemo: dcMinMemo,
        dcMemo,
        dcMemoDate: dcDate,
        allocationQty: parseNum(dcQty),
        comment: dcComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('dc', 'dc', selectedCategory, dcMemo, dcDate, attachedLetterId);
        resetDCForm();
      }
      return;
    }

    const attached = projectDrafts
      .filter((p) => p.projectNo.trim() || p.projectName.trim())
      .map((p) => ({
        projectNo: p.projectNo.trim(),
        projectName: p.projectName.trim(),
        presidentName: p.presidentName.trim(),
        unionName: p.unionName.trim(),
        allocationQty: parseNum(p.allocationQty),
        comment: p.comment?.trim() || undefined,
      }));

    const res = onAddDC(
      {
        category: selectedCategory,
        ministryMemo: dcMinMemo,
        dcMemo,
        dcMemoDate: dcDate,
        allocationQty: parseNum(dcQty),
        comment: dcComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
      },
      attached
    );
    showResult(res);
    if (res.ok) {
      persistSlotLetter('dc', 'dc', selectedCategory, dcMemo, dcDate, attachedLetterId);
      const savedDc = dcMemo.trim();
      setSubSourceMemo(savedDc);
      setInspectedSubSourceMemo(savedDc);
      setExtraProjectDcMemo(savedDc);
      setDcMemo('');
      setDcQty('');
      setDcComment('');
      setProjectDrafts([]);
      const remainAfter = getMinistryUsage(selectedCategory, dcMinMemo).remaining - parseNum(dcQty);
      if (remainAfter <= qtyToleranceByGrain(isDcKernel ? 'কার্নেল' : undefined)) {
        setInspectedMinMemo(dcMinMemo);
        setDcMinMemo('');
      }
    }
  };

  const handleSaveDC = (e: React.FormEvent) => {
    e.preventDefault();
    const dcTrim = dcMemo.trim();
    const qtyVal = parseNum(dcQty);
    if (dcMinMemo.trim() && dcTrim && dcDate && qtyVal > 0 && dcDupMatch) {
      if (isApprovedDup('dc', selectedCategory, dcTrim)) {
        executeSaveDC(true);
        return;
      }
      setDupPrompt({
        sourceKind: 'manual',
        match: dcDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          executeSaveDC(true);
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    executeSaveDC(false);
  };

  const chairmanRequestTotal = useMemo(
    () =>
      roundByGrain(
        db.chairmen.reduce((sum, ch) => {
          const st = unoBatchQty[ch.id];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0),
        isSubKernel ? 'কার্নেল' : undefined
      ),
    [db.chairmen, unoBatchQty, isSubKernel]
  );

  const manualRequestTotal = useMemo(
    () =>
      roundByGrain(
        unoManualRows.reduce((sum, r) => sum + Math.max(0, parseNum(r.qty)), 0),
        isSubKernel ? 'কার্নেল' : undefined
      ),
    [unoManualRows, isSubKernel]
  );

  const projectRequestTotal = useMemo(
    () =>
      roundByGrain(
        enrichedPendingProjects.reduce((sum, ep) => {
          const st = unoBatchQty[ep.project.id];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0),
        isSubKernel ? 'কার্নেল' : undefined
      ),
    [enrichedPendingProjects, unoBatchQty, isSubKernel]
  );

  const dealerRequestTotal = useMemo(() => {
    const kHint = isSubKernel ? 'কার্নেল' : undefined;
    if (isDealerOrEpFlow && isSubKernel) {
      return roundKernel(
        db.millers.reduce((sum, m) => {
          const st = dealerBatchState[m.id];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0)
      );
    }
    if (meta.flowType === 'dealer_food') {
      return roundByGrain(
        db.foodDealers.reduce((sum, d) => {
          const st = dealerBatchState[d.id];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0),
        kHint
      );
    }
    if (meta.flowType === 'dealer_oms') {
      return roundByGrain(
        filteredOmsDealers.reduce((sum, d) => {
          const st = dealerBatchState[d.key];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0),
        kHint
      );
    }
    if (meta.flowType === 'ep') {
      return roundByGrain(
        db.fireServices.reduce((sum, f) => {
          const st = dealerBatchState[f.id];
          if (!st?.selected) return sum;
          return sum + parseNum(st.qty);
        }, 0),
        kHint
      );
    }
    return 0;
  }, [
    isDealerOrEpFlow,
    isSubKernel,
    meta.flowType,
    db.millers,
    db.foodDealers,
    filteredOmsDealers,
    db.fireServices,
    dealerBatchState,
  ]);

  const upstreamForSub = useMemo(() => {
    if (!subSourceMemo) return { total: 0, used: 0, remaining: 0 };
    return meta.requiresDC
      ? getDCUsage(selectedCategory, subSourceMemo)
      : getMinistryUsage(selectedCategory, subSourceMemo);
  }, [meta.requiresDC, selectedCategory, subSourceMemo, getDCUsage, getMinistryUsage]);

  const selectedDcSourceRecord = useMemo(
    () =>
      meta.requiresDC && subSourceMemo
        ? catDCList.find((d) => normMemoNo(d.dcMemo) === normMemoNo(subSourceMemo)) || null
        : null,
    [meta.requiresDC, subSourceMemo, catDCList]
  );

  const selectedMinSourceRecord = useMemo(() => {
    const targetMemo = meta.requiresDC
      ? selectedDcSourceRecord?.ministryMemo || ''
      : subSourceMemo;
    if (!targetMemo) return null;
    return catMinistryList.find((m) => normMemoNo(m.memoNo) === normMemoNo(targetMemo)) || null;
  }, [meta.requiresDC, selectedDcSourceRecord, subSourceMemo, catMinistryList]);

  const activeFilterMinMemo = dcMinMemo || inspectedMinMemo;
  const filteredDCList = useMemo(() => {
    return catDCList;
  }, [catDCList]);

  const activeSubFilterMemo = subSourceMemo || inspectedSubSourceMemo;
  const catDealerSubs = useMemo(() => {
    return db.dealerSuballocations.filter(
      (s) =>
        s.category === selectedCategory &&
        (selectedFy === 'ALL' || isDateInFiscalYear(s.unoDate, selectedFy, db.officer))
    );
  }, [db.dealerSuballocations, selectedCategory, selectedFy, db.officer]);

  const catUnoSubs = useMemo(() => {
    return db.unoSuballocations.filter(
      (u) =>
        u.category === selectedCategory &&
        (selectedFy === 'ALL' || isDateInFiscalYear(u.unoDate, selectedFy, db.officer))
    );
  }, [db.unoSuballocations, selectedCategory, selectedFy, db.officer]);

  const filteredSubDealerSubs = useMemo(() => {
    return catDealerSubs.filter(
      (s) =>
        !allocatedFilterCurrentMemo ||
        !activeSubFilterMemo ||
        normMemoNo(s.sourceMemo) === normMemoNo(activeSubFilterMemo) ||
        memosLikelyMatch(s.sourceMemo, activeSubFilterMemo)
    );
  }, [catDealerSubs, allocatedFilterCurrentMemo, activeSubFilterMemo]);

  const filteredSubUnoSubs = useMemo(() => {
    return catUnoSubs.filter((u) => {
      if (!allocatedFilterCurrentMemo || !activeSubFilterMemo) return true;
      const srcMemo = meta.requiresDC ? u.dcMemo : u.ministryMemo;
      return (
        normMemoNo(srcMemo) === normMemoNo(activeSubFilterMemo) ||
        memosLikelyMatch(srcMemo, activeSubFilterMemo)
      );
    });
  }, [catUnoSubs, allocatedFilterCurrentMemo, activeSubFilterMemo, meta.requiresDC]);

  const { remainingBySubKey } = useMemo(() => matchDOsToSuballocations(db), [db]);

  const subTabDefs = useMemo(() => {
    if (isDealerOrEpFlow) {
      const dealerCount = isSubKernel
        ? db.millers.length
        : meta.flowType === 'dealer_food'
          ? db.foodDealers.length
          : meta.flowType === 'dealer_oms'
            ? filteredOmsDealers.length
            : db.fireServices.length;
      return [
        {
          key: 'dealer' as SubTabKey,
          label: isSubKernel
            ? 'মিলার (কার্নেল) তালিকা'
            : meta.flowType === 'ep'
              ? 'ডিলার / প্রতিষ্ঠান তালিকা'
              : 'ডিলার তালিকা',
          count: dealerCount,
        },
        {
          key: 'allocated' as SubTabKey,
          label: 'বরাদ্দকৃত তালিকা',
          count: filteredSubDealerSubs.length,
        },
      ];
    }

    if (meta.supportsProjects) {
      return [
        {
          key: 'project' as SubTabKey,
          label: 'পেন্ডিং প্রকল্প',
          count: enrichedPendingProjects.length,
        },
        {
          key: 'allocated' as SubTabKey,
          label: 'বরাদ্দকৃত তালিকা',
          count: filteredSubUnoSubs.length,
        },
      ];
    }

    return [
      {
        key: 'chairman' as SubTabKey,
        label: 'চেয়ারম্যান তালিকা',
        count: db.chairmen.length,
      },
      {
        key: 'manual' as SubTabKey,
        label: 'অন্যান্য আলাদা এন্ট্রি',
        count: unoManualRows.length,
      },
      {
        key: 'allocated' as SubTabKey,
        label: 'বরাদ্দকৃত তালিকা',
        count: filteredSubUnoSubs.length,
      },
    ];
  }, [
    isDealerOrEpFlow,
    isSubKernel,
    meta.flowType,
    meta.supportsProjects,
    db.millers.length,
    db.foodDealers.length,
    filteredOmsDealers.length,
    db.fireServices.length,
    filteredSubDealerSubs.length,
    db.chairmen.length,
    unoManualRows.length,
    enrichedPendingProjects.length,
    filteredSubUnoSubs.length,
  ]);

  const scrollToSubTab = useCallback(
    (tab: SubTabKey, instant = false) => {
      setActiveSubTab(tab);
      const container = subPagerRef.current;
      if (!container) return;
      const idx = subTabDefs.findIndex((t) => t.key === tab);
      if (idx < 0) return;
      if (subProgrammaticTimerRef.current !== null) {
        window.clearTimeout(subProgrammaticTimerRef.current);
      }
      subProgrammaticScrollRef.current = true;
      container.scrollTo({
        left: idx * container.clientWidth,
        behavior: instant ? 'auto' : 'smooth',
      });
      subProgrammaticTimerRef.current = window.setTimeout(() => {
        subProgrammaticScrollRef.current = false;
      }, 420);
      subTabBtnRefs.current[tab]?.scrollIntoView({
        behavior: instant ? 'auto' : 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    },
    [subTabDefs]
  );

  const handleSubPagerScroll = () => {
    const container = subPagerRef.current;
    if (!container || subProgrammaticScrollRef.current) return;
    const w = container.clientWidth;
    if (w <= 0) return;
    const idx = Math.round(container.scrollLeft / w);
    const matched = subTabDefs[idx];
    if (matched && matched.key !== activeSubTab) {
      setActiveSubTab(matched.key);
      subTabBtnRefs.current[matched.key]?.scrollIntoView({
        behavior: 'smooth',
        inline: 'nearest',
        block: 'nearest',
      });
    }
  };

  const finishSubPagerDrag = () => {
    if (!subDragRef.current.active) return;
    subDragRef.current.active = false;
    setIsDraggingSubPager(false);
    const container = subPagerRef.current;
    if (container && container.clientWidth > 0) {
      const idx = Math.round(container.scrollLeft / container.clientWidth);
      const matched = subTabDefs[idx];
      if (matched) scrollToSubTab(matched.key);
    }
    window.setTimeout(() => {
      subDragRef.current.moved = false;
    }, 50);
  };

  useLayoutEffect(() => {
    const container = subPagerRef.current;
    if (!container || activeStep !== 'sub') return;
    const syncSubPos = () => {
      const idx = subTabDefs.findIndex((t) => t.key === activeSubTab);
      if (idx >= 0 && container.clientWidth > 0) {
        const targetLeft = idx * container.clientWidth;
        if (Math.abs(container.scrollLeft - targetLeft) > 4) {
          subProgrammaticScrollRef.current = true;
          container.scrollTo({ left: targetLeft, behavior: 'auto' });
          window.setTimeout(() => {
            subProgrammaticScrollRef.current = false;
          }, 80);
        }
      }
    };
    syncSubPos();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncSubPos);
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeSubTab, subTabDefs, activeStep, entryMode]);

  const handleEqualDivideDealers = () => {
    const kHint = isSubKernel ? 'কার্নেল' : undefined;
    if (upstreamForSub.remaining <= qtyToleranceByGrain(kHint)) return;
    if (isSubKernel) {
      const selectedIds = db.millers.filter((m) => dealerBatchState[m.id]?.selected).map((m) => m.id);
      const targets = selectedIds.length > 0 ? selectedIds : db.millers.map((m) => m.id);
      if (targets.length === 0) return;
      const each = roundKernel(upstreamForSub.remaining / targets.length);
      const targetSet = new Set(targets);
      setDealerBatchState((prev) => {
        const next = { ...prev };
        for (const m of db.millers) {
          if (targetSet.has(m.id)) {
            next[m.id] = {
              ...(next[m.id] || { cards: 0, unused: 0 }),
              selected: true,
              qty: formatEnQtyStr(each, 'কার্নেল'),
            };
          }
        }
        return next;
      });
      return;
    }
    if (meta.flowType === 'dealer_oms') {
      const selectedKeys = filteredOmsDealers
        .filter((d) => dealerBatchState[d.key]?.selected)
        .map((d) => d.key);
      const targets = selectedKeys.length > 0 ? selectedKeys : filteredOmsDealers.map((d) => d.key);
      if (targets.length === 0) return;
      const each = round3(upstreamForSub.remaining / targets.length);
      const targetSet = new Set(targets);
      setDealerBatchState((prev) => {
        const next = { ...prev };
        for (const d of filteredOmsDealers) {
          if (targetSet.has(d.key)) {
            next[d.key] = { ...(next[d.key] || { cards: 0, unused: 0 }), selected: true, qty: each.toFixed(3) };
          }
        }
        return next;
      });
    } else if (meta.flowType === 'ep') {
      const selectedIds = db.fireServices.filter((f) => dealerBatchState[f.id]?.selected).map((f) => f.id);
      const targets = selectedIds.length > 0 ? selectedIds : db.fireServices.map((f) => f.id);
      if (targets.length === 0) return;
      const each = round3(upstreamForSub.remaining / targets.length);
      const targetSet = new Set(targets);
      setDealerBatchState((prev) => {
        const next = { ...prev };
        for (const f of db.fireServices) {
          if (targetSet.has(f.id)) {
            next[f.id] = { ...(next[f.id] || { cards: 0, unused: 0 }), selected: true, qty: each.toFixed(3) };
          }
        }
        return next;
      });
    }
  };

  const handleEqualDivideChairmen = () => {
    const kHint = isSubKernel ? 'কার্নেল' : undefined;
    if (upstreamForSub.remaining <= qtyToleranceByGrain(kHint) || db.chairmen.length === 0) return;
    const selectedIds = db.chairmen.filter((ch) => unoBatchQty[ch.id]?.selected).map((ch) => ch.id);
    const targets = selectedIds.length > 0 ? selectedIds : db.chairmen.map((ch) => ch.id);
    const each = roundByGrain(upstreamForSub.remaining / targets.length, kHint);
    const targetSet = new Set(targets);
    setUnoBatchQty((prev) => {
      const next = { ...prev };
      for (const ch of db.chairmen) {
        if (targetSet.has(ch.id)) {
          next[ch.id] = {
            ...(next[ch.id] || {}),
            selected: true,
            qty: formatEnQtyStr(each, kHint),
          };
        }
      }
      return next;
    });
  };

  const advanceSubSourceIfExhausted = (savedQty: number) => {
    if (upstreamForSub.remaining - savedQty <= qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined)) {
      const nextAvail = meta.requiresDC
        ? availableDCMemos.find((d) => normMemoNo(d.dcMemo) !== normMemoNo(subSourceMemo))?.dcMemo
        : availableMinistryMemos.find((m) => normMemoNo(m.memoNo) !== normMemoNo(subSourceMemo))?.memoNo;
      if (nextAvail) {
        setInspectedSubSourceMemo(nextAvail);
        setSubSourceMemo(nextAvail);
      } else {
        setInspectedSubSourceMemo(subSourceMemo);
      }
    }
  };

  const handleSaveDealerOrEpBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const runDealerSave = () => {
      const attachedLetterId = pendingScans.ucf?.length ? makeLetterId() : undefined;
      const effectiveMemo = subUnoMemo.trim() || subSourceMemo;
      if (isSubKernel) {
        const rows = db.millers
          .filter((m) => dealerBatchState[m.id]?.selected && parseNum(dealerBatchState[m.id].qty) > 0)
          .map((m) => {
            const qty = parseNum(dealerBatchState[m.id].qty);
            const role = millerRoles[m.id] || m.recipientRole || 'mill';
            return {
              dealerName: getMillerRecipientName(m, role),
              unionName: m.unionName || m.address || 'মিলার',
              salesCenter: m.millName
                ? m.address
                  ? `${m.millName} (${m.address})`
                  : m.millName
                : m.address || '',
              cardCount: 0,
              unusedCards: 0,
              allocationQty: qty,
              totalAmount: 0,
              taxAmount: 0,
            };
          });
        const res = onSaveDealerBatch({
          category: selectedCategory,
          sourceMemo: subSourceMemo,
          unoMemo: subUnoMemo,
          unoDate: subUnoDate,
          comment: subComment.trim() || undefined,
          ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
          rows,
        });
        showResult(res);
        if (res.ok) {
          persistSlotLetter('ucf', 'ucf', selectedCategory, effectiveMemo, subUnoDate, attachedLetterId);
          setSubComment('');
          advanceSubSourceIfExhausted(dealerRequestTotal);
        }
        return;
      }
      if (meta.flowType === 'dealer_food') {
        const rows = db.foodDealers
          .filter((d) => dealerBatchState[d.id]?.selected && parseNum(dealerBatchState[d.id].qty) > 0)
          .map((d) => {
            const st = dealerBatchState[d.id];
            const qty = parseNum(st.qty);
            const openMt = st.unused > 0 ? round3(st.unused * 0.03) : 0;
            return {
              dealerName: d.dealerName,
              unionName: d.unionName,
              salesCenter: d.salesCenter,
              cardCount: st.cards,
              unusedCards: st.unused,
              openingStock: openMt,
              allocationQty: qty,
              totalAmount: isSubKernel ? 0 : round2(qty * catRate.unitPrice),
              taxAmount: isSubKernel ? 0 : round2(qty * catRate.taxRate),
            };
          });
        const res = onSaveDealerBatch({
          category: selectedCategory,
          sourceMemo: subSourceMemo,
          unoMemo: subUnoMemo,
          unoDate: subUnoDate,
          comment: subComment.trim() || undefined,
          ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
          rows,
        });
        showResult(res);
        if (res.ok) {
          persistSlotLetter('ucf', 'ucf', selectedCategory, effectiveMemo, subUnoDate, attachedLetterId);
          setSubComment('');
          advanceSubSourceIfExhausted(dealerRequestTotal);
        }
        return;
      }

      if (meta.flowType === 'dealer_oms') {
        const rows = filteredOmsDealers
          .filter((d) => dealerBatchState[d.key]?.selected && parseNum(dealerBatchState[d.key].qty) > 0)
          .map((d) => {
            const st = dealerBatchState[d.key];
            const qty = parseNum(st.qty);
            const openMt =
              st.openingStockMt !== undefined && st.openingStockMt !== ''
                ? Math.max(0, round3(parseNum(st.openingStockMt)))
                : st.unused > 0
                  ? round3(st.unused * 0.005)
                  : 0;
            return {
              dealerName: d.dealerName,
              unionName: d.areaType === 'পৌরসভা' ? d.municipality : d.unionName,
              salesCenter: d.salesCenter,
              cardCount: Math.max(0, st.cards),
              unusedCards: Math.max(0, st.unused),
              openingStock: openMt,
              allocationQty: qty,
              totalAmount: isSubKernel ? 0 : round2(qty * catRate.unitPrice),
              taxAmount: isSubKernel ? 0 : round2(qty * catRate.taxRate),
            };
          });
        const res = onSaveDealerBatch({
          category: selectedCategory,
          sourceMemo: subSourceMemo,
          unoMemo: subUnoMemo,
          unoDate: subUnoDate,
          comment: subComment.trim() || undefined,
          ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
          rows,
        });
        showResult(res);
        if (res.ok) {
          persistSlotLetter('ucf', 'ucf', selectedCategory, effectiveMemo, subUnoDate, attachedLetterId);
          setSubComment('');
          advanceSubSourceIfExhausted(dealerRequestTotal);
        }
        return;
      }

      if (meta.flowType === 'ep') {
        const rows = db.fireServices
          .filter((f) => dealerBatchState[f.id]?.selected && parseNum(dealerBatchState[f.id].qty) > 0)
          .map((f) => {
            const qty = parseNum(dealerBatchState[f.id].qty);
            const rate =
              selectedCategory === 'ইপি গম'
                ? f.wheatRate || catRate.unitPrice
                : f.riceRate || catRate.unitPrice;
            return {
              dealerName: f.officeName,
              unionName: f.divisionName || 'ফায়ার সার্ভিস',
              salesCenter: f.divisionName || '',
              cardCount: 0,
              unusedCards: 0,
              allocationQty: qty,
              totalAmount: isSubKernel ? 0 : round2(qty * rate),
              taxAmount: isSubKernel ? 0 : round2(qty * catRate.taxRate),
            };
          });
        const res = onSaveDealerBatch({
          category: selectedCategory,
          sourceMemo: subSourceMemo,
          unoMemo: subUnoMemo,
          unoDate: subUnoDate,
          comment: subComment.trim() || undefined,
          ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
          rows,
        });
        showResult(res);
        if (res.ok) {
          persistSlotLetter('ucf', 'ucf', selectedCategory, effectiveMemo, subUnoDate, attachedLetterId);
          setSubComment('');
          advanceSubSourceIfExhausted(dealerRequestTotal);
        }
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    if (
      uMemoTrim &&
      subSourceMemo.trim() &&
      dealerRequestTotal > 0 &&
      subUnoDupMatch &&
      !isApprovedDup('ucf', selectedCategory, uMemoTrim)
    ) {
      setDupPrompt({
        sourceKind: 'manual',
        match: subUnoDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          runDealerSave();
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    runDealerSave();
  };

  const handleSaveSingleChairman = (ch: AllocationDatabase['chairmen'][number]) => {
    const qty = parseNum(unoBatchQty[ch.id]?.qty || '');
    if (qty <= 0) {
      setFeedback({ ok: false, text: `${ch.chairmanName} এর বরাদ্দের পরিমাণ (মে.টন) লিখুন।` });
      return;
    }
    const runSave = () => {
      const attachedLetterId = pendingScans.uno?.length ? makeLetterId() : undefined;
      const res = onSaveUNOBatch({
        category: selectedCategory,
        sourceMemo: subSourceMemo,
        unoMemo: subUnoMemo,
        unoDate: subUnoDate,
        comment: subComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        rows: [
          {
            unionName: ch.unionName,
            recipientName: ch.chairmanName,
            allocationQty: qty,
          },
        ],
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('uno', 'uno', selectedCategory, subUnoMemo, subUnoDate, attachedLetterId);
        setUnoBatchQty((prev) => ({
          ...prev,
          [ch.id]: { selected: false, qty: '' },
        }));
        advanceSubSourceIfExhausted(qty);
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    if (
      uMemoTrim &&
      subSourceMemo.trim() &&
      subUnoDupMatch &&
      !isApprovedDup('uno', selectedCategory, uMemoTrim)
    ) {
      setDupPrompt({
        sourceKind: 'manual',
        match: subUnoDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          runSave();
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    runSave();
  };

  const handleSaveChairmanBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const checkedWithQty = db.chairmen.filter(
      (ch) => unoBatchQty[ch.id]?.selected && parseNum(unoBatchQty[ch.id].qty) > 0
    );
    const rows = checkedWithQty.map((ch) => ({
      unionName: ch.unionName,
      recipientName: ch.chairmanName,
      allocationQty: parseNum(unoBatchQty[ch.id].qty),
    }));
    const runSave = () => {
      const attachedLetterId = pendingScans.uno?.length ? makeLetterId() : undefined;
      const res = onSaveUNOBatch({
        category: selectedCategory,
        sourceMemo: subSourceMemo,
        unoMemo: subUnoMemo,
        unoDate: subUnoDate,
        comment: subComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        rows,
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('uno', 'uno', selectedCategory, subUnoMemo, subUnoDate, attachedLetterId);
        const savedTotal = round3(rows.reduce((s, r) => s + r.allocationQty, 0));
        setSubComment('');
        setUnoBatchQty((prev) => {
          const next = { ...prev };
          for (const ch of checkedWithQty) {
            next[ch.id] = { selected: false, qty: '' };
          }
          return next;
        });
        advanceSubSourceIfExhausted(savedTotal);
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    if (
      rows.length > 0 &&
      uMemoTrim &&
      subSourceMemo.trim() &&
      subUnoDupMatch &&
      !isApprovedDup('uno', selectedCategory, uMemoTrim)
    ) {
      setDupPrompt({
        sourceKind: 'manual',
        match: subUnoDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          runSave();
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    runSave();
  };

  const handleSaveManualBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const validManual = unoManualRows.filter((r) => r.recipientName.trim() && parseNum(r.qty) > 0);
    if (validManual.length === 0) {
      setFeedback({
        ok: false,
        text: 'প্রতিটি বাক্সে প্রাপকের নাম এবং ০-এর বেশি পরিমাণ দিন।',
      });
      return;
    }
    const runSave = () => {
      const attachedLetterId = pendingScans.uno?.length ? makeLetterId() : undefined;
      const rows = validManual.map((r) => ({
        unionName: r.unionName.trim() || db.officer.unions[0] || '',
        recipientName: r.recipientName.trim(),
        projectNo: r.projectNo.trim() || undefined,
        projectName: r.projectName.trim() || undefined,
        allocationQty: parseNum(r.qty),
      }));
      const res = onSaveUNOBatch({
        category: selectedCategory,
        sourceMemo: subSourceMemo,
        unoMemo: subUnoMemo,
        unoDate: subUnoDate,
        comment: subComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        rows,
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('uno', 'uno', selectedCategory, subUnoMemo, subUnoDate, attachedLetterId);
        const savedTotal = round3(rows.reduce((s, r) => s + r.allocationQty, 0));
        setSubComment('');
        setUnoManualRows([
          {
            id: `um-${Date.now()}`,
            unionName: db.officer.unions[0] || '',
            recipientName: '',
            projectNo: '',
            projectName: '',
            qty: '',
          },
        ]);
        advanceSubSourceIfExhausted(savedTotal);
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    if (
      uMemoTrim &&
      subSourceMemo.trim() &&
      subUnoDupMatch &&
      !isApprovedDup('uno', selectedCategory, uMemoTrim)
    ) {
      setDupPrompt({
        sourceKind: 'manual',
        match: subUnoDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          runSave();
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    runSave();
  };

  const handleSaveSinglePendingProject = (ep: EnrichedPendingProject) => {
    if (!effectiveProjectUnlocked) {
      setFeedback({ ok: false, text: 'সেভ করতে প্রথমে পাসওয়ার্ড দিয়ে আনলক করুন।' });
      return;
    }
    const p = ep.project;
    const st = unoBatchQty[p.id];
    const qty = parseNum(st?.qty || ep.pendingQty.toFixed(3));
    const assignedPresident = (st?.presidentName ?? p.presidentName ?? '').trim();
    const rowComment = (st?.comment ?? subComment).trim() || undefined;
    if (qty <= 0) {
      setFeedback({ ok: false, text: 'বরাদ্দের পরিমাণ ০-এর বেশি হতে হবে।' });
      return;
    }
    const runSave = () => {
      const attachedLetterId = pendingScans.uno?.length ? makeLetterId() : undefined;
      const res = onSaveUNOBatch({
        category: p.category,
        sourceMemo: p.dcMemo,
        unoMemo: subUnoMemo,
        unoDate: subUnoDate,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        rows: [
          {
            unionName: p.unionName,
            recipientName: assignedPresident || p.projectName,
            projectNo: p.projectNo,
            projectName: p.projectName,
            allocationQty: qty,
            comment: rowComment,
          },
        ],
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('uno', 'uno', p.category, subUnoMemo, subUnoDate, attachedLetterId);
        setExpandedPendingProjId(null);
        setUnoBatchQty((prev) => ({
          ...prev,
          [p.id]: { selected: false, qty: '', presidentName: assignedPresident, comment: '' },
        }));
        if (p.category === selectedCategory && normMemoNo(p.dcMemo) === normMemoNo(subSourceMemo)) {
          advanceSubSourceIfExhausted(qty);
        }
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    const projDup = uMemoTrim
      ? findMemoUsageInCategory(db, {
          category: p.category,
          memoNo: uMemoTrim,
          stage: 'uno',
          ignoreSourceMemoMatch: p.dcMemo,
        })
      : null;
    if (projDup && !isApprovedDup('uno', p.category, uMemoTrim)) {
      setDupPrompt({
        sourceKind: 'manual',
        match: projDup,
        onConfirm: () => {
          setDupPrompt(null);
          runSave();
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    runSave();
  };

  const handleSaveProjectBatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveProjectUnlocked) {
      setFeedback({ ok: false, text: 'সেভ করতে প্রথমে পাসওয়ার্ড দিয়ে আনলক করুন।' });
      return;
    }
    const selectedItems = enrichedPendingProjects.filter(
      (ep) => unoBatchQty[ep.project.id]?.selected && parseNum(unoBatchQty[ep.project.id].qty) > 0
    );
    if (selectedItems.length === 0) {
      setFeedback({ ok: false, text: 'সেভ করতে কমপক্ষে ১টি প্রকল্প নির্বাচন করুন।' });
      return;
    }
    const runSave = () => {
      const attachedLetterId = pendingScans.uno?.length ? makeLetterId() : undefined;
      // Group by category + dcMemo when in all-year mode
      const groups = new Map<string, EnrichedPendingProject[]>();
      for (const ep of selectedItems) {
        const key = `${ep.project.category}::${ep.project.dcMemo}`;
        const arr = groups.get(key) || [];
        arr.push(ep);
        groups.set(key, arr);
      }
      let savedTotal = 0;
      let lastRes: ActionResult = { ok: true, message: 'সংরক্ষিত হয়েছে।' };
      let firstSavedCategory: AllocationCategory = selectedCategory;
      for (const groupItems of groups.values()) {
        const first = groupItems[0].project;
        firstSavedCategory = first.category;
        const rows = groupItems.map((ep) => {
          const p = ep.project;
          const st = unoBatchQty[p.id];
          const assignedPresident = (st?.presidentName ?? p.presidentName ?? '').trim();
          const rowComment = (st?.comment ?? subComment).trim() || undefined;
          return {
            unionName: p.unionName,
            recipientName: assignedPresident || p.projectName,
            projectNo: p.projectNo,
            projectName: p.projectName,
            allocationQty: parseNum(st.qty),
            comment: rowComment,
          };
        });
        const res = onSaveUNOBatch({
          category: first.category,
          sourceMemo: first.dcMemo,
          unoMemo: subUnoMemo,
          unoDate: subUnoDate,
          comment: subComment.trim() || undefined,
          ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
          rows,
        });
        lastRes = res;
        if (!res.ok) break;
        savedTotal = roundByGrain(
          savedTotal + rows.reduce((s, r) => s + r.allocationQty, 0),
          isSubKernel ? 'কার্নেল' : undefined
        );
      }
      showResult(lastRes);
      if (lastRes.ok) {
        persistSlotLetter('uno', 'uno', firstSavedCategory, subUnoMemo, subUnoDate, attachedLetterId);
        setSubComment('');
        setExpandedPendingProjId(null);
        advanceSubSourceIfExhausted(savedTotal);
      }
    };

    const uMemoTrim = subUnoMemo.trim();
    if (uMemoTrim) {
      const checkedCats = new Set<AllocationCategory>();
      for (const ep of selectedItems) {
        if (checkedCats.has(ep.project.category)) continue;
        checkedCats.add(ep.project.category);
        if (isApprovedDup('uno', ep.project.category, uMemoTrim)) continue;
        const match = findMemoUsageInCategory(db, {
          category: ep.project.category,
          memoNo: uMemoTrim,
          stage: 'uno',
          ignoreSourceMemoMatch: ep.project.dcMemo,
        });
        if (match) {
          setDupPrompt({
            sourceKind: 'manual',
            match,
            onConfirm: () => {
              setDupPrompt(null);
              runSave();
            },
            onCancel: () => {
              setDupPrompt(null);
              setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
            },
          });
          return;
        }
      }
    }
    runSave();
  };

  const dealerAlreadyAllocatedOnMemo = useMemo(() => {
    const map = new Map<string, number>();
    if (!subSourceMemo) return map;
    const nk = normMemoNo(subSourceMemo);
    const kHint = isSubKernel ? 'কার্নেল' : undefined;
    for (const s of catDealerSubs) {
      if (normMemoNo(s.sourceMemo) !== nk) continue;
      const dKey = s.dealerName.trim().toLowerCase();
      map.set(dKey, roundByGrain((map.get(dKey) || 0) + s.allocationQty, kHint));
    }
    return map;
  }, [catDealerSubs, subSourceMemo, isSubKernel]);

  const unoAlreadyAllocatedOnMemo = useMemo(() => {
    const map = new Map<string, number>();
    if (!subSourceMemo) return map;
    const nk = normMemoNo(subSourceMemo);
    const kHint = isSubKernel ? 'কার্নেল' : undefined;
    for (const u of catUnoSubs) {
      const srcMemo = meta.requiresDC ? u.dcMemo : u.ministryMemo;
      if (normMemoNo(srcMemo) !== nk) continue;
      const rKey = `${u.unionName.trim().toLowerCase()}::${u.recipientName.trim().toLowerCase()}`;
      map.set(rKey, roundByGrain((map.get(rKey) || 0) + u.allocationQty, kHint));
    }
    return map;
  }, [catUnoSubs, subSourceMemo, meta.requiresDC, isSubKernel]);

  const jumpToCategoryStep = (
    targetCat: AllocationCategory,
    step: StepKey,
    memo?: string
  ) => {
    const targetMeta = CATEGORY_BY_NAME[targetCat];
    setEntryMode('category');
    if (targetCat === selectedCategory) {
      setActiveStep(step);
      window.requestAnimationFrame(() => scrollToStep(step));
      if (step === 'dc' && memo) {
        setDcMinMemo(memo);
        setInspectedMinMemo(memo);
      }
      if (step === 'sub' && memo) {
        setSubSourceMemo(memo);
        setInspectedSubSourceMemo(memo);
      }
      return;
    }
    pendingJumpRef.current = {
      step,
      dcMinMemo: step === 'dc' ? memo : undefined,
      inspectedMinMemo: step === 'dc' ? memo : undefined,
      subSourceMemo: step === 'sub' ? memo : undefined,
      inspectedSubSourceMemo:
        step === 'sub' ? memo : targetMeta.requiresDC ? undefined : memo,
    };
    onSelectCategory(targetCat);
  };

  const jumpToCategoryEdit = (
    targetCat: AllocationCategory,
    step: StepKey,
    opts: {
      subSourceMemo?: string;
      editDcRecord?: {
        id: string;
        ministryMemo: string;
        dcMemo: string;
        dcMemoDate: string;
        allocationQty: number;
        comment?: string;
      };
      editSubRow?: {
        id: string;
        kind: 'dealer' | 'uno';
        unoMemo: string;
        unoDate: string;
        recipient: string;
        unionName: string;
        qty: string;
        comment?: string;
      };
    }
  ) => {
    setEntryMode('category');
    if (targetCat === selectedCategory) {
      setActiveStep(step);
      if (opts.editDcRecord) {
        setEditingDcId(opts.editDcRecord.id);
        setDcMinMemo(opts.editDcRecord.ministryMemo);
        setDcMemo(opts.editDcRecord.dcMemo);
        setDcDate(opts.editDcRecord.dcMemoDate);
        setDcQty(String(opts.editDcRecord.allocationQty));
        setDcComment(opts.editDcRecord.comment || '');
      }
      if (opts.editSubRow) {
        if (opts.subSourceMemo) {
          setSubSourceMemo(opts.subSourceMemo);
          setInspectedSubSourceMemo(opts.subSourceMemo);
        }
        setAllocatedFilterCurrentMemo(false);
        setEditingSubRow(opts.editSubRow);
        setActiveSubTab('allocated');
      }
      window.requestAnimationFrame(() => {
        scrollToStep(step);
        if (opts.editSubRow) {
          scrollToSubTab('allocated', true);
        }
      });
      return;
    }
    pendingJumpRef.current = {
      step,
      dcMinMemo: opts.editDcRecord?.ministryMemo,
      inspectedMinMemo: opts.editDcRecord?.ministryMemo,
      subSourceMemo: opts.subSourceMemo,
      inspectedSubSourceMemo: opts.subSourceMemo,
      editDcRecord: opts.editDcRecord,
      editSubRow: opts.editSubRow,
    };
    onSelectCategory(targetCat);
  };

  const resetOfficeMinForm = () => {
    setEditingOfficeMinId(null);
    setOffMinMemo('');
    setOffMinDate(todayIsoDate());
    setOffMinQty('');
    setOffMinGrain(CATEGORY_BY_NAME[offMinCat]?.defaultGrain || 'চাল');
    setOffMinPhase('1');
    setOffMinComment('');
  };

  const executeSaveOfficeMinistry = (allowDuplicateMemo = false) => {
    const cMeta = CATEGORY_BY_NAME[offMinCat];
    const attachedLetterId = pendingScans.officeMin?.length ? makeLetterId() : undefined;
    if (editingOfficeMinId && onUpdateMinistry) {
      const res = onUpdateMinistry(editingOfficeMinId, {
        memoNo: offMinMemo,
        memoDate: offMinDate,
        allocationQty: parseNum(offMinQty),
        grain: offMinGrain,
        phase: cMeta.hasPhase ? parseNum(offMinPhase) || 1 : undefined,
        comment: offMinComment.trim() || undefined,
        ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
        ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
      });
      showResult(res);
      if (res.ok) {
        persistSlotLetter('officeMin', 'ministry', offMinCat, offMinMemo, offMinDate, attachedLetterId);
        resetOfficeMinForm();
      }
      return;
    }

    const res = onAddMinistry({
      category: offMinCat,
      memoNo: offMinMemo,
      memoDate: offMinDate,
      allocationQty: parseNum(offMinQty),
      grain: offMinGrain,
      phase: cMeta.hasPhase ? parseNum(offMinPhase) || 1 : undefined,
      comment: offMinComment.trim() || undefined,
      ...(attachedLetterId ? { scannedLetterId: attachedLetterId } : {}),
      ...(allowDuplicateMemo ? { allowDuplicateMemo: true } : {}),
    });
    showResult(res);
    if (res.ok) {
      persistSlotLetter('officeMin', 'ministry', offMinCat, offMinMemo, offMinDate, attachedLetterId);
      setOffMinMemo('');
      setOffMinQty('');
      setOffMinComment('');
    }
  };

  const handleSaveOfficeMinistry = (e: React.FormEvent) => {
    e.preventDefault();
    const memoTrim = offMinMemo.trim();
    const qtyVal = parseNum(offMinQty);
    if (memoTrim && qtyVal > 0 && officeMinDupMatch) {
      if (isApprovedDup('ministry', offMinCat, memoTrim)) {
        executeSaveOfficeMinistry(true);
        return;
      }
      setDupPrompt({
        sourceKind: 'manual',
        match: officeMinDupMatch,
        onConfirm: () => {
          setDupPrompt(null);
          executeSaveOfficeMinistry(true);
        },
        onCancel: () => {
          setDupPrompt(null);
          setFeedback({ ok: false, text: 'পুনরায় এন্ট্রি বাতিল করা হয়েছে।' });
        },
      });
      return;
    }
    executeSaveOfficeMinistry(false);
  };

  const allMinistryWithUsage = useMemo(
    () =>
      db.ministryAllocations
        .filter((m) => selectedFy === 'ALL' || isDateInFiscalYear(m.memoDate, selectedFy, db.officer))
        .map((m) => ({
          item: m,
          meta: CATEGORY_BY_NAME[m.category],
          usage: getMinistryUsage(m.category, m.memoNo),
        })),
    [db.ministryAllocations, getMinistryUsage, selectedFy, db.officer]
  );

  const pendingDCMinistrySources = useMemo(
    () =>
      allMinistryWithUsage.filter(
        (x) =>
          x.meta?.requiresDC &&
          x.usage.remaining >
            qtyToleranceByGrain(
              x.item.grain === 'কার্নেল' || x.item.category === 'কার্নেল' ? 'কার্নেল' : undefined
            )
      ),
    [allMinistryWithUsage]
  );

  const allDCWithUsage = useMemo(
    () =>
      db.dcAllocations
        .filter((d) => selectedFy === 'ALL' || isDateInFiscalYear(d.dcMemoDate, selectedFy, db.officer))
        .map((d) => ({
          item: d,
          meta: CATEGORY_BY_NAME[d.category],
          usage: getDCUsage(d.category, d.dcMemo),
        })),
    [db.dcAllocations, getDCUsage, selectedFy, db.officer]
  );

  const officeUnoSources = useMemo(() => {
    const out: Array<{
      key: string;
      category: AllocationCategory;
      memoNo: string;
      date: string;
      sourceLabel: string;
      total: number;
      remaining: number;
      grainHint?: 'কার্নেল';
    }> = [];
    for (const d of allDCWithUsage) {
      const gHint = getCatOrMinKernel(d.item.category, d.item.ministryMemo);
      if (
        d.meta &&
        d.meta.requiresDC &&
        (d.meta.flowType === 'relief' || d.meta.flowType === 'kabikha') &&
        d.usage.remaining > qtyToleranceByGrain(gHint)
      ) {
        out.push({
          key: `dc-${d.item.id}`,
          category: d.item.category,
          memoNo: d.item.dcMemo,
          date: d.item.dcMemoDate,
          sourceLabel: `ডিসি স্মারক (মন্ত্রণালয়: ${toBnDigits(d.item.ministryMemo)})`,
          total: d.usage.total,
          remaining: d.usage.remaining,
          grainHint: gHint,
        });
      }
    }
    for (const m of allMinistryWithUsage) {
      const gHint = m.item.grain === 'কার্নেল' || m.item.category === 'কার্নেল' ? 'কার্নেল' : undefined;
      if (
        m.meta &&
        !m.meta.requiresDC &&
        (m.meta.flowType === 'relief' ||
          m.meta.flowType === 'kabikha' ||
          m.meta.flowType === 'vwb') &&
        m.usage.remaining > qtyToleranceByGrain(gHint)
      ) {
        out.push({
          key: `min-${m.item.id}`,
          category: m.item.category,
          memoNo: m.item.memoNo,
          date: m.item.memoDate,
          sourceLabel: 'মন্ত্রণালয় বরাদ্দ',
          total: m.usage.total,
          remaining: m.usage.remaining,
          grainHint: gHint,
        });
      }
    }
    return out;
  }, [allDCWithUsage, allMinistryWithUsage, getCatOrMinKernel]);

  const officeUcfSources = useMemo(() => {
    const out: Array<{
      key: string;
      category: AllocationCategory;
      memoNo: string;
      date: string;
      sourceLabel: string;
      total: number;
      remaining: number;
      grainHint?: 'কার্নেল';
    }> = [];
    for (const d of allDCWithUsage) {
      const gHint = getCatOrMinKernel(d.item.category, d.item.ministryMemo);
      if (
        d.meta &&
        (d.meta.flowType === 'dealer_food' ||
          d.meta.flowType === 'dealer_oms' ||
          d.meta.flowType === 'ep') &&
        d.usage.remaining > qtyToleranceByGrain(gHint)
      ) {
        out.push({
          key: `dc-${d.item.id}`,
          category: d.item.category,
          memoNo: d.item.dcMemo,
          date: d.item.dcMemoDate,
          sourceLabel: `ডিসি স্মারক (মন্ত্রণালয়: ${toBnDigits(d.item.ministryMemo)})`,
          total: d.usage.total,
          remaining: d.usage.remaining,
          grainHint: gHint,
        });
      }
    }
    for (const m of allMinistryWithUsage) {
      const gHint = m.item.grain === 'কার্নেল' || m.item.category === 'কার্নেল' ? 'কার্নেল' : undefined;
      if (
        m.meta &&
        !m.meta.requiresDC &&
        (m.meta.flowType === 'dealer_food' ||
          m.meta.flowType === 'dealer_oms' ||
          m.meta.flowType === 'ep') &&
        m.usage.remaining > qtyToleranceByGrain(gHint)
      ) {
        out.push({
          key: `min-${m.item.id}`,
          category: m.item.category,
          memoNo: m.item.memoNo,
          date: m.item.memoDate,
          sourceLabel: m.meta.flowType === 'ep' ? 'বিভাগীয় / মন্ত্রণালয় বরাদ্দ' : 'মন্ত্রণালয় বরাদ্দ',
          total: m.usage.total,
          remaining: m.usage.remaining,
          grainHint: gHint,
        });
      }
    }
    return out;
  }, [allDCWithUsage, allMinistryWithUsage, getCatOrMinKernel]);

  return (
    <div className="space-y-3.5 font-nikosh">
      {/* Minimalist Single-Line Top Header */}
      <div className="rounded-2xl border border-slate-200 bg-white px-3 py-2 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-nowrap">
          <div className="flex items-center gap-2 min-w-0">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                title="ফিরে যান"
                aria-label="ফিরে যান"
                className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[#E2136E] cursor-pointer shrink-0"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h2 className="text-base sm:text-lg font-bold text-slate-900 break-words">
              {selectedCategory}
            </h2>
            {lockedStage && entryMode === 'category' && (
              <span className="hidden sm:inline-block rounded-md bg-rose-50 border border-rose-200 px-2.5 py-0.5 text-xs font-bold text-[#E2136E] shrink-0">
                {STAGE_LABEL_MAP[lockedStage].replace(' এন্ট্রি', '')}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <select
              value={selectedFy}
              onChange={(e) => {
                setSelectedFy(e.target.value);
                onChangeFy?.(e.target.value);
              }}
              title="অর্থবছর অনুযায়ী রেকর্ড পৃথক করুন"
              aria-label="অর্থবছর নির্বাচন"
              className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <option value="ALL">সকল অর্থবছর</option>
              {fyOptions.map((fy) => (
                <option key={fy} value={fy}>
                  {fy}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                if (entryMode === 'office') setEntryMode('category');
                setShowCatGrid((v) => !v);
              }}
              title="খাত পরিবর্তন"
              className="h-10 inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 px-3 text-xs sm:text-sm font-bold text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Layers className="h-4 w-4 text-[#E2136E]" />
              <span className="hidden sm:inline">খাত</span>
              {showCatGrid ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCatGrid(false);
                setEntryMode((m) => (m === 'category' ? 'office' : 'category'));
              }}
              title={entryMode === 'office' ? 'খাতভিত্তিক এন্ট্রি' : 'দপ্তরভিত্তিক সারসংক্ষেপ'}
              className={`h-10 inline-flex items-center gap-1 rounded-xl border px-3 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 cursor-pointer ${
                entryMode === 'office'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span className="hidden sm:inline">দপ্তর</span>
            </button>

            <button
              type="button"
              onClick={() => onOpenRegister(meta.regId)}
              title="রেজিস্টার দেখুন"
              className="h-10 inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 sm:px-3.5 text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              <BookOpen className="h-4 w-4" />
              <span>রেজিস্টার</span>
            </button>
          </div>
        </div>

        {showCatGrid && (
          <div className="pt-2.5 border-t border-slate-100">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-2">
              {CATEGORY_GROUPS.map((grp) => (
                <div
                  key={grp}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 space-y-1.5"
                >
                  <div className="text-xs font-bold text-slate-500 px-1">{grp}</div>
                  <div className="flex flex-col gap-1">
                    {CATEGORIES.filter((c) => c.groupLabel === grp).map((c) => {
                      const active = c.category === selectedCategory;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setEntryMode('category');
                            onSelectCategory(c.category);
                            setShowCatGrid(false);
                          }}
                          className={`text-left rounded-md px-3 py-2 text-xs sm:text-sm font-bold border transition-colors cursor-pointer flex items-center justify-between gap-1 ${
                            active
                              ? 'bg-[#E2136E] text-white border-[#E2136E]'
                              : 'bg-white text-slate-800 border-slate-200 hover:bg-rose-50/60'
                          }`}
                        >
                          <span className="break-words">{c.category}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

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

      {/* ==================== OFFICE-BASED ENTRY MODE ==================== */}
      {entryMode === 'office' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                {
                  key: 'ministry',
                  label: `মন্ত্রণালয়ের বরাদ্দ (${formatBnInt(db.ministryAllocations.length)})`,
                },
                {
                  key: 'dc',
                  label: `ডিসি বরাদ্দ (${formatBnInt(db.dcAllocations.length)})`,
                },
                {
                  key: 'uno',
                  label: `ইউএনও বরাদ্দ (${formatBnInt(officeUnoSources.length)} উৎস)`,
                },
                {
                  key: 'ucf',
                  label: `ইউসিএফ বরাদ্দ (${formatBnInt(officeUcfSources.length)} উৎস)`,
                },
              ] as const
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setOfficeTab(t.key)}
                className={`min-h-[42px] rounded-xl px-4 py-2 text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer ${
                  officeTab === t.key
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {officeTab === 'ministry' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <form
                onSubmit={handleSaveOfficeMinistry}
                className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900">
                  <div className="flex items-center gap-2">
                    <FilePlus2 className="h-4 w-4 text-[#E2136E]" />
                    <span>
                      {editingOfficeMinId
                        ? 'মন্ত্রণালয়ের বরাদ্দ সংশোধন করুন'
                        : 'মন্ত্রণালয়ের নতুন বরাদ্দ এন্ট্রি (যেকোনো খাত)'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderCompactScanButton('officeMin', 'ministry', offMinCat)}
                    {editingOfficeMinId && (
                      <button
                        type="button"
                        onClick={resetOfficeMinForm}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>বাতিল</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">খাত নির্বাচন করুন *</label>
                    <select
                      value={offMinCat}
                      disabled={Boolean(editingOfficeMinId)}
                      onChange={(e) => {
                        const cat = e.target.value as AllocationCategory;
                        setOffMinCat(cat);
                        setOffMinGrain(CATEGORY_BY_NAME[cat]?.defaultGrain || 'চাল');
                      }}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white font-bold disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:border-[#E2136E]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.category}>
                          {c.category} ({c.groupLabel})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">স্মারক নম্বর *</label>
                    <input
                      type="text"
                      required
                      value={offMinMemo}
                      onChange={(e) => setOffMinMemo(e.target.value)}
                      placeholder="যেমন: ৩২০ বা ১৩.০১.০০০০.০০১.০১"
                      className={`w-full rounded-lg border px-3 py-2 focus:outline-none ${
                        officeMinDupMatch
                          ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                          : 'border-slate-300 focus:border-[#E2136E]'
                      }`}
                    />
                    <DuplicateMemoInlineBanner
                      match={officeMinDupMatch}
                      approved={isApprovedDup('ministry', offMinCat, offMinMemo)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">স্মারকের তারিখ *</label>
                      <input
                        type="date"
                        required
                        value={offMinDate}
                        onChange={(e) => setOffMinDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">পরিমাণ (মে.টন) *</label>
                      <input
                        type="number"
                        step={isOfficeMinKernel ? '0.000001' : '0.001'}
                        required
                        value={offMinQty}
                        onChange={(e) => setOffMinQty(e.target.value)}
                        placeholder="০.০০০"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">পণ্যের ক্যাটাগরি</label>
                      <select
                        value={offMinGrain}
                        onChange={(e) => setOffMinGrain(e.target.value as GrainType)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                      >
                        {GRAIN_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    {CATEGORY_BY_NAME[offMinCat]?.hasPhase && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">পর্যায়</label>
                        <select
                          value={offMinPhase}
                          onChange={(e) => setOffMinPhase(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                        >
                          <option value="1">১ম পর্যায়</option>
                          <option value="2">২য় পর্যায়</option>
                          <option value="3">৩য় পর্যায়</option>
                          <option value="4">৪র্থ পর্যায়</option>
                        </select>
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">মন্তব্য (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={offMinComment}
                      onChange={(e) => setOffMinComment(e.target.value)}
                      placeholder="মাস বা বিবরণ"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="flex-1 min-h-[44px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] text-white text-xs font-bold cursor-pointer"
                  >
                    {editingOfficeMinId ? 'মন্ত্রণালয় বরাদ্দ হালনাগাদ করুন' : 'মন্ত্রণালয় বরাদ্দ সংরক্ষণ করুন'}
                  </button>
                  {editingOfficeMinId && (
                    <button
                      type="button"
                      onClick={resetOfficeMinForm}
                      className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  )}
                </div>
              </form>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
                  সকল খাতের সংরক্ষিত মন্ত্রণালয় বরাদ্দ ({formatBnInt(allMinistryWithUsage.length)}টি)
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold sticky top-0">
                        <th className="py-2 px-3 text-left">খাত ও স্মারক</th>
                        <th className="py-2 px-3 text-center">শস্য</th>
                        <th className="py-2 px-3 text-right">মোট</th>
                        <th className="py-2 px-3 text-right">অবশিষ্ট</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {allMinistryWithUsage.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-slate-500">
                            এখনো কোনো মন্ত্রণালয় বরাদ্দ নেই।
                          </td>
                        </tr>
                      ) : (
                        allMinistryWithUsage.map(({ item: m, meta: mMeta, usage }) => {
                          const mKernel = m.grain === 'কার্নেল' || m.category === 'কার্নেল' ? 'কার্নেল' : undefined;
                          const hasRem = usage.remaining > qtyToleranceByGrain(mKernel);
                          return (
                            <tr
                              key={m.id}
                              className={editingOfficeMinId === m.id ? 'bg-rose-50/60' : 'hover:bg-slate-50'}
                            >
                              <td className="py-2 px-3">
                                <div className="font-bold text-[#E2136E]">{m.category}</div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900">{toBnDigits(m.memoNo)}</span>
                                  {renderLetterLink('ministry', m.category, m.memoNo, m.scannedLetterId)}
                                </div>
                                <div className="text-[11px] text-slate-500">{formatBnDate(m.memoDate)}</div>
                              </td>
                              <td className="py-2 px-3 text-center">
                                {m.grain === 'কার্নেল' ? (
                                  <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                                    {m.grain}
                                  </span>
                                ) : (
                                  m.grain
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold">{formatBnQty(usage.total, mKernel)}</td>
                              <td className={`py-2 px-3 text-right font-bold ${hasRem ? 'text-[#E2136E]' : 'text-slate-400'}`}>
                                {hasRem ? formatBnQty(usage.remaining, mKernel) : '০.০০০'}
                              </td>
                              <td className="py-2 px-3 text-center whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {hasRem && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        jumpToCategoryStep(
                                          m.category,
                                          mMeta?.requiresDC ? 'dc' : 'sub',
                                          m.memoNo
                                        )
                                      }
                                      className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                    >
                                      {mMeta?.requiresDC ? 'ডিসি বরাদ্দ' : 'উপবরাদ্দ'}
                                    </button>
                                  )}
                                  {onUpdateMinistry && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingOfficeMinId(m.id);
                                        setOffMinCat(m.category);
                                        setOffMinMemo(m.memoNo);
                                        setOffMinDate(m.memoDate);
                                        setOffMinQty(String(m.allocationQty));
                                        setOffMinGrain(m.grain);
                                        setOffMinPhase(String(m.phase || 1));
                                        setOffMinComment(m.comment || '');
                                      }}
                                      className="p-1 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                      title="এডিট করুন"
                                      aria-label="এডিট করুন"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (editingOfficeMinId === m.id) resetOfficeMinForm();
                                      onDeleteMinistry(m.id);
                                    }}
                                    className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                    title="মুছুন"
                                    aria-label="মুছুন"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {officeTab === 'dc' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs">
                <span className="font-bold text-slate-800">
                  ডিসি বরাদ্দ প্যানেল — অবশিষ্ট মন্ত্রণালয় বরাদ্দ ও এন্ট্রিকৃত ডিসি বরাদ্দ
                </span>
                <button
                  type="button"
                  onClick={() => setShowLoadedMinistryInDC((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 px-3 py-1.5 font-bold text-[#E2136E] cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>
                    {showLoadedMinistryInDC
                      ? `মন্ত্রণালয় বরাদ্দ লুকান (${formatBnInt(pendingDCMinistrySources.length)})`
                      : `মন্ত্রণালয় বরাদ্দ লোড করুন (${formatBnInt(pendingDCMinistrySources.length)})`}
                  </span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {showLoadedMinistryInDC && (
                  <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                      বাকি থাকা মন্ত্রণালয় স্মারকসমূহ ({formatBnInt(pendingDCMinistrySources.length)}টি)
                    </div>
                    <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                      <table className="w-full text-xs border-collapse tabular-nums">
                        <thead>
                          <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                            <th className="py-2 px-3 text-left">খাত ও স্মারক</th>
                            <th className="py-2 px-3 text-right">মোট</th>
                            <th className="py-2 px-3 text-right">অবশিষ্ট</th>
                            <th className="py-2 px-3 text-center">কাজ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {pendingDCMinistrySources.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-8 text-center text-slate-500">
                                ডিসি বরাদ্দের জন্য অবশিষ্ট কোনো মন্ত্রণালয় স্মারক নেই।
                              </td>
                            </tr>
                          ) : (
                            pendingDCMinistrySources.map(({ item: m, usage }) => {
                              const mKernel = m.grain === 'কার্নেল' || m.category === 'কার্নেল' ? 'কার্নেল' : undefined;
                              return (
                                <tr key={m.id} className="hover:bg-slate-50">
                                  <td className="py-2 px-3">
                                    <div className="font-bold text-slate-900">{m.category}</div>
                                    <div className="text-[11px] text-slate-600">
                                      স্মারক: {toBnDigits(m.memoNo)} · {formatBnDate(m.memoDate)}
                                    </div>
                                  </td>
                                  <td className="py-2 px-3 text-right">{formatBnQty(usage.total, mKernel)}</td>
                                  <td className="py-2 px-3 text-right font-bold text-[#E2136E]">
                                    {formatBnQty(usage.remaining, mKernel)} মে.টন
                                  </td>
                                  <td className="py-2 px-3 text-center whitespace-nowrap">
                                    <button
                                      type="button"
                                      onClick={() => jumpToCategoryStep(m.category, 'dc', m.memoNo)}
                                      className="rounded bg-[#E2136E] hover:bg-[#B80D58] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                                    >
                                      ডিসি বরাদ্দ দিন
                                    </button>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div
                  className={`${
                    showLoadedMinistryInDC ? 'lg:col-span-6' : 'lg:col-span-12'
                  } rounded-2xl border border-slate-200 bg-white overflow-hidden`}
                >
                  <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                    এন্ট্রিকৃত ডিসি বরাদ্দসমূহ ({formatBnInt(allDCWithUsage.length)}টি)
                  </div>
                  <div className="overflow-x-auto max-h-[520px] overflow-y-auto">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead>
                        <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                          <th className="py-2 px-3 text-left">খাত ও ডিসি স্মারক</th>
                          <th className="py-2 px-3 text-right">মোট</th>
                          <th className="py-2 px-3 text-right">অবশিষ্ট</th>
                          <th className="py-2 px-3 text-center">কাজ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {allDCWithUsage.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="py-8 text-center text-slate-500">
                              এখনো কোনো ডিসি বরাদ্দ নেই।
                            </td>
                          </tr>
                        ) : (
                          allDCWithUsage.map(({ item: d, usage }) => {
                            const dKernel = getCatOrMinKernel(d.category, d.ministryMemo);
                            const hasRem = usage.remaining > qtyToleranceByGrain(dKernel);
                            return (
                              <tr key={d.id} className="hover:bg-slate-50">
                                <td className="py-2 px-3">
                                  <div className="font-bold text-slate-900">{d.category}</div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
                                    <span>
                                      ডিসি: {toBnDigits(d.dcMemo)} ({formatBnDate(d.dcMemoDate)})
                                    </span>
                                    {renderLetterLink('dc', d.category, d.dcMemo, d.scannedLetterId)}
                                  </div>
                                  <div className="text-[11px] text-slate-500">
                                    মন্ত্রণালয়: {toBnDigits(d.ministryMemo)}
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right">{formatBnQty(usage.total, dKernel)}</td>
                                <td className={`py-2 px-3 text-right font-bold ${hasRem ? 'text-[#E2136E]' : 'text-slate-400'}`}>
                                  {hasRem ? `${formatBnQty(usage.remaining, dKernel)} মে.টন` : '০.০০০'}
                                </td>
                                <td className="py-2 px-3 text-center whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1">
                                    {hasRem && (
                                      <button
                                        type="button"
                                        onClick={() => jumpToCategoryStep(d.category, 'sub', d.dcMemo)}
                                        className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                      >
                                        উপবরাদ্দ দিন
                                      </button>
                                    )}
                                    {onUpdateDC && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          jumpToCategoryEdit(d.category, 'dc', {
                                            editDcRecord: {
                                              id: d.id,
                                              ministryMemo: d.ministryMemo,
                                              dcMemo: d.dcMemo,
                                              dcMemoDate: d.dcMemoDate,
                                              allocationQty: d.allocationQty,
                                            },
                                          })
                                        }
                                        className="p-1 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                        title="এডিট করুন"
                                        aria-label="এডিট করুন"
                                      >
                                        <Pencil className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => onDeleteDC(d.id)}
                                      className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                      title="মুছুন"
                                      aria-label="মুছুন"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          )}

          {officeTab === 'uno' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                  বাকি থাকা ইউএনও উপবরাদ্দ উৎসসমূহ ({formatBnInt(officeUnoSources.length)}টি)
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-2 px-3 text-left">খাত ও উৎস স্মারক</th>
                        <th className="py-2 px-3 text-right">বাকি পরিমাণ</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {officeUnoSources.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 text-center text-slate-500">
                            ইউএনও উপবরাদ্দের জন্য বাকি কোনো বরাদ্দ নেই।
                          </td>
                        </tr>
                      ) : (
                        officeUnoSources.map((src) => (
                          <tr key={src.key} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-bold text-slate-900">{src.category}</div>
                              <div className="text-[11px] text-slate-700">
                                স্মারক: {toBnDigits(src.memoNo)} ({formatBnDate(src.date)})
                              </div>
                              <div className="text-[11px] text-slate-500">{src.sourceLabel}</div>
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-[#E2136E]">
                              {formatBnQty(src.remaining, src.grainHint)} মে.টন
                            </td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => jumpToCategoryStep(src.category, 'sub', src.memoNo)}
                                className="rounded bg-[#E2136E] hover:bg-[#B80D58] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                উপবরাদ্দ দিন
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                  এন্ট্রিকৃত ইউএনও উপবরাদ্দসমূহ ({formatBnInt(db.unoSuballocations.length)}টি)
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-2 px-3 text-left">খাত ও স্মারক</th>
                        <th className="py-2 px-3 text-left">প্রাপক / ইউনিয়ন</th>
                        <th className="py-2 px-3 text-right">পরিমাণ</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {db.unoSuballocations.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            এখনো কোনো ইউএনও উপবরাদ্দ নেই।
                          </td>
                        </tr>
                      ) : (
                        db.unoSuballocations.map((u) => (
                          <tr key={u.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-bold text-[#E2136E]">{u.category}</div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
                                <span>
                                  {toBnDigits(u.unoMemo)} ({formatBnDate(u.unoDate)})
                                </span>
                                {renderLetterLink('uno', u.category, u.unoMemo, u.scannedLetterId)}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900">{u.recipientName}</div>
                              <div className="text-[11px] text-slate-500">
                                {u.unionName}
                                {u.projectNo ? ` · প্রকল্প ${toBnDigits(u.projectNo)}` : ''}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-bold">{formatBnQty(u.allocationQty, getCatOrMinKernel(u.category, u.ministryMemo))}</td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {onUpdateUNOSub && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const srcMemo = CATEGORY_BY_NAME[u.category]?.requiresDC
                                        ? u.dcMemo
                                        : u.ministryMemo;
                                      jumpToCategoryEdit(u.category, 'sub', {
                                        subSourceMemo: srcMemo,
                                        editSubRow: {
                                          id: u.id,
                                          kind: 'uno',
                                          unoMemo: u.unoMemo,
                                          unoDate: u.unoDate,
                                          recipient: u.recipientName,
                                          unionName: u.unionName,
                                          qty: String(u.allocationQty),
                                        },
                                      });
                                    }}
                                    className="p-1 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                    title="এডিট করুন"
                                    aria-label="এডিট করুন"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeleteUNOSub(u.id)}
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                  title="মুছুন"
                                  aria-label="মুছুন"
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
            </div>
          )}

          {officeTab === 'ucf' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                  বাকি থাকা ইউসিএফ বরাদ্দ উৎসসমূহ ({formatBnInt(officeUcfSources.length)}টি)
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-2 px-3 text-left">খাত ও উৎস স্মারক</th>
                        <th className="py-2 px-3 text-right">বাকি পরিমাণ</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {officeUcfSources.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="py-8 text-center text-slate-500">
                            ইউসিএফ উপবরাদ্দের জন্য বাকি কোনো বরাদ্দ নেই।
                          </td>
                        </tr>
                      ) : (
                        officeUcfSources.map((src) => (
                          <tr key={src.key} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-bold text-slate-900">{src.category}</div>
                              <div className="text-[11px] text-slate-700">
                                স্মারক: {toBnDigits(src.memoNo)} ({formatBnDate(src.date)})
                              </div>
                              <div className="text-[11px] text-slate-500">{src.sourceLabel}</div>
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-[#E2136E]">
                              {formatBnQty(src.remaining, src.grainHint)} মে.টন
                            </td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => jumpToCategoryStep(src.category, 'sub', src.memoNo)}
                                className="rounded bg-[#E2136E] hover:bg-[#B80D58] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                উপবরাদ্দ দিন
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="lg:col-span-6 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                  এন্ট্রিকৃত ইউসিএফ উপবরাদ্দসমূহ ({formatBnInt(db.dealerSuballocations.length)}টি)
                </div>
                <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50/70 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-2 px-3 text-left">খাত ও স্মারক</th>
                        <th className="py-2 px-3 text-left">ডিলার / প্রতিষ্ঠান</th>
                        <th className="py-2 px-3 text-right">পরিমাণ</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {db.dealerSuballocations.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-8 text-center text-slate-500">
                            এখনো কোনো ইউসিএফ উপবরাদ্দ নেই।
                          </td>
                        </tr>
                      ) : (
                        db.dealerSuballocations.map((s) => (
                          <tr key={s.id} className="hover:bg-slate-50">
                            <td className="py-2 px-3">
                              <div className="font-bold text-[#E2136E]">{s.category}</div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-700">
                                <span>
                                  {toBnDigits(s.unoMemo)} ({formatBnDate(s.unoDate)})
                                </span>
                                {renderLetterLink('ucf', s.category, s.unoMemo, s.scannedLetterId)}
                              </div>
                            </td>
                            <td className="py-2 px-3">
                              <div className="font-semibold text-slate-900">{s.dealerName}</div>
                              <div className="text-[11px] text-slate-500">{s.unionName}</div>
                            </td>
                            <td className="py-2 px-3 text-right font-bold">
                              {formatBnQty(
                                s.allocationQty,
                                getCatOrMinKernel(
                                  s.category,
                                  CATEGORY_BY_NAME[s.category]?.requiresDC
                                    ? db.dcAllocations.find(
                                        (d) =>
                                          d.category === s.category &&
                                          memosLikelyMatch(d.dcMemo, s.sourceMemo)
                                      )?.ministryMemo
                                    : s.sourceMemo
                                )
                              )}
                            </td>
                            <td className="py-2 px-3 text-center whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {onUpdateDealerSub && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      jumpToCategoryEdit(s.category, 'sub', {
                                        subSourceMemo: s.sourceMemo,
                                        editSubRow: {
                                          id: s.id,
                                          kind: 'dealer',
                                          unoMemo: s.unoMemo,
                                          unoDate: s.unoDate,
                                          recipient: s.dealerName,
                                          unionName: s.unionName,
                                          qty: String(s.allocationQty),
                                        },
                                      })
                                    }
                                    className="p-1 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                    title="এডিট করুন"
                                    aria-label="এডিট করুন"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onDeleteDealerSub(s.id)}
                                  className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                  title="মুছুন"
                                  aria-label="মুছুন"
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
            </div>
          )}
        </div>
      )}

      {/* ==================== CATEGORY-BASED ENTRY MODE ==================== */}
      {entryMode === 'category' && (
        <div className="space-y-3.5">
          {/* Scrollable Step Tabs Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-0.5 flex-1">
              {stepDefs.map((s) => {
                const isAct = activeStep === s.key;
                return (
                  <button
                    key={s.key}
                    ref={(el) => {
                      entryStepBtnRefs.current[s.key] = el;
                    }}
                    type="button"
                    onClick={() => scrollToStep(s.key)}
                    className={`min-h-[38px] shrink-0 whitespace-nowrap rounded-full px-3.5 py-1.5 text-xs font-bold border transition-all cursor-pointer ${
                      isAct
                        ? 'bg-[#E2136E] text-white border-[#E2136E] shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50/60'
                    }`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
            {!hasEmbeddedDo && (
              <button
                type="button"
                onClick={onOpenDOIssue}
                className="min-h-[38px] shrink-0 rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                ডিও →
              </button>
            )}
          </div>

          {/* Horizontally Swipeable Multi-Step Pager */}
          <div
            ref={entryPagerRef}
            onScroll={handleEntryPagerScroll}
            onMouseDown={(e) => {
              if (e.button !== 0 || !entryPagerRef.current) return;
              const target = e.target as HTMLElement | null;
              if (
                target?.closest(
                  'input, select, textarea, button, a, label, table, [data-no-pager-drag]'
                )
              ) {
                return;
              }
              entryDragRef.current = {
                active: true,
                startX: e.clientX,
                startScrollLeft: entryPagerRef.current.scrollLeft,
                moved: false,
              };
              setIsDraggingEntryPager(true);
            }}
            onMouseMove={(e) => {
              if (!entryDragRef.current.active || !entryPagerRef.current) return;
              const dx = e.clientX - entryDragRef.current.startX;
              if (Math.abs(dx) > 6) {
                entryDragRef.current.moved = true;
              }
              if (entryDragRef.current.moved) {
                entryPagerRef.current.scrollLeft = entryDragRef.current.startScrollLeft - dx;
              }
            }}
            onMouseUp={finishEntryPagerDrag}
            onMouseLeave={finishEntryPagerDrag}
            onClickCapture={(e) => {
              if (entryDragRef.current.moved) {
                const target = e.target as HTMLElement | null;
                entryDragRef.current.moved = false;
                if (target?.closest('[data-no-pager-drag="true"], button, a')) {
                  return;
                }
                e.preventDefault();
                e.stopPropagation();
              }
            }}
            className={`no-scrollbar flex items-start overflow-x-auto ${
              isDraggingEntryPager
                ? 'snap-none cursor-grabbing select-none'
                : 'snap-x snap-mandatory'
            }`}
          >
            {/* STEP 1: MINISTRY ALLOCATION */}
            <div
              className={`w-full shrink-0 snap-center snap-always ${
                activeStep === 'ministry' ? '' : 'max-h-[68vh] overflow-hidden opacity-90'
              }`}
            >
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <form
                onSubmit={handleSaveMinistry}
                className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900">
                  <span className="flex items-center gap-2">
                    <FilePlus2 className="h-4 w-4 text-[#E2136E]" />
                    <span>
                      {editingMinId ? 'মন্ত্রণালয় বরাদ্দ সম্পাদনা (এডিট)' : 'নতুন মন্ত্রণালয় বরাদ্দ এন্ট্রি'}
                    </span>
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {renderCompactScanButton('ministry', 'ministry', selectedCategory)}
                    {editingMinId && (
                      <button
                        type="button"
                        onClick={resetMinistryForm}
                        className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                      >
                        বাতিল
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">স্মারক নম্বর *</label>
                    <input
                      type="text"
                      required
                      value={minMemo}
                      onChange={(e) => setMinMemo(e.target.value)}
                      placeholder="যেমন: ৩২০ বা ১৩.০১.০০০০.০০১.০১"
                      className={`w-full rounded-lg border px-3 py-2 focus:outline-none ${
                        minDupMatch
                          ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                          : 'border-slate-300 focus:border-[#E2136E]'
                      }`}
                    />
                    <DuplicateMemoInlineBanner
                      match={minDupMatch}
                      approved={isApprovedDup('ministry', selectedCategory, minMemo)}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">স্মারকের তারিখ *</label>
                      <input
                        type="date"
                        required
                        value={minDate}
                        onChange={(e) => setMinDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">পরিমাণ (মে.টন) *</label>
                      <input
                        type="number"
                        step={isMinStepKernel ? '0.000001' : '0.001'}
                        required
                        value={minQty}
                        onChange={(e) => setMinQty(e.target.value)}
                        placeholder="০.০০০"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">পণ্যের ক্যাটাগরি</label>
                      <select
                        value={minGrain}
                        onChange={(e) => setMinGrain(e.target.value as GrainType)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white focus:outline-none focus:border-[#E2136E]"
                      >
                        {GRAIN_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                    {meta.hasPhase && (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">পর্যায়</label>
                        <select
                          value={minPhase}
                          onChange={(e) => setMinPhase(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white focus:outline-none focus:border-[#E2136E]"
                        >
                          <option value="1">১ম পর্যায়</option>
                          <option value="2">২য় পর্যায়</option>
                          <option value="3">৩য় পর্যায়</option>
                          <option value="4">৪র্থ পর্যায়</option>
                        </select>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">মন্তব্য (ঐচ্ছিক)</label>
                    <input
                      type="text"
                      value={minComment}
                      onChange={(e) => setMinComment(e.target.value)}
                      placeholder="মাস বা বিবরণ"
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] text-white text-xs font-bold cursor-pointer"
                >
                  {editingMinId ? 'মন্ত্রণালয় বরাদ্দ হালনাগাদ করুন' : 'মন্ত্রণালয় বরাদ্দ সংরক্ষণ করুন'}
                </button>
              </form>

              <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
                  {selectedCategory} — সংরক্ষিত মন্ত্রণালয় বরাদ্দ ({formatBnInt(catMinistryList.length)}টি)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                        <th className="py-2 px-3 text-left">স্মারক ও তারিখ</th>
                        <th className="py-2 px-3 text-center">শস্য</th>
                        <th className="py-2 px-3 text-right">মোট বরাদ্দ</th>
                        <th className="py-2 px-3 text-right">ব্যবহৃত</th>
                        <th className="py-2 px-3 text-right">অবশিষ্ট</th>
                        <th className="py-2 px-3 text-center">কাজ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {catMinistryList.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-8 text-center text-slate-500">
                            এই খাতে এখনো কোনো মন্ত্রণালয় বরাদ্দ এন্ট্রি করা হয়নি।
                          </td>
                        </tr>
                      ) : (
                        catMinistryList.map((m) => {
                          const usage = getMinistryUsage(selectedCategory, m.memoNo);
                          const mKernel = m.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined;
                          const hasRem = usage.remaining > qtyToleranceByGrain(mKernel);
                          return (
                            <tr
                              key={m.id}
                              className={editingMinId === m.id ? 'bg-rose-50/60' : 'hover:bg-slate-50'}
                            >
                              <td className="py-2 px-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-slate-900">{toBnDigits(m.memoNo)}</span>
                                  {renderLetterLink('ministry', selectedCategory, m.memoNo, m.scannedLetterId)}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {formatBnDate(m.memoDate)}
                                  {m.phase ? ` · পর্যায়-${toBnDigits(m.phase)}` : ''}
                                  {m.comment ? ` · ${m.comment}` : ''}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-center">
                                {m.grain === 'কার্নেল' ? (
                                  <span className="inline-flex items-center rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
                                    {m.grain}
                                  </span>
                                ) : (
                                  m.grain
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold">{formatBnQty(usage.total, mKernel)}</td>
                              <td className="py-2 px-3 text-right text-slate-600">{formatBnQty(usage.used, mKernel)}</td>
                              <td
                                className={`py-2 px-3 text-right font-bold ${
                                  hasRem ? 'text-[#E2136E]' : 'text-slate-400'
                                }`}
                              >
                                {hasRem ? formatBnQty(usage.remaining, mKernel) : '০.০০০ (শেষ)'}
                              </td>
                              <td className="py-2 px-3 text-center whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  {!lockedStage && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (meta.requiresDC) {
                                          setInspectedMinMemo(m.memoNo);
                                          if (hasRem) setDcMinMemo(m.memoNo);
                                          scrollToStep('dc');
                                        } else {
                                          setInspectedSubSourceMemo(m.memoNo);
                                          if (hasRem) setSubSourceMemo(m.memoNo);
                                          scrollToStep('sub');
                                        }
                                      }}
                                      className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                    >
                                      {hasRem ? 'পরবর্তী ধাপ' : 'তালিকা দেখুন'}
                                    </button>
                                  )}
                                  {onUpdateMinistry && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMinId(m.id);
                                        setMinMemo(m.memoNo);
                                        setMinDate(m.memoDate);
                                        setMinQty(String(m.allocationQty));
                                        setMinGrain(m.grain);
                                        setMinPhase(String(m.phase || 1));
                                        setMinComment(m.comment || '');
                                      }}
                                      className="p-1.5 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                      title="এডিট করুন"
                                      aria-label="এডিট করুন"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (editingMinId === m.id) resetMinistryForm();
                                      onDeleteMinistry(m.id);
                                    }}
                                    className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                    title="মুছে ফেলুন"
                                    aria-label="মুছে ফেলুন"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              </div>
            </div>

            {/* STEP 2: DC ALLOCATION (+ OPTIONAL PROJECTS) */}
            {meta.requiresDC && (
              <div
                className={`w-full shrink-0 snap-center snap-always ${
                  activeStep === 'dc' ? '' : 'max-h-[68vh] overflow-hidden opacity-90'
                }`}
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <form
                  onSubmit={handleSaveDC}
                  className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-900">
                    <span>
                      {editingDcId
                        ? `${dcStageLabel} বরাদ্দ সম্পাদনা (এডিট)`
                        : `নতুন ${dcStageLabel} বরাদ্দ`}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {renderCompactScanButton('dc', 'dc', selectedCategory)}
                      {editingDcId && (
                        <button
                          type="button"
                          onClick={resetDCForm}
                          className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          বাতিল
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="space-y-2.5 text-xs">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        মন্ত্রণালয় স্মারক নির্বাচন *
                      </label>
                      <select
                        required
                        value={dcMinMemo}
                        onChange={(e) => {
                          setDcMinMemo(e.target.value);
                          if (e.target.value) setInspectedMinMemo(e.target.value);
                        }}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white focus:outline-none focus:border-[#E2136E]"
                      >
                        <option value="">
                          {(editingDcId ? catMinistryList : availableMinistryMemos).length === 0
                            ? '-- অবশিষ্ট কোনো মন্ত্রণালয় স্মারক নেই --'
                            : '-- স্মারক বাছাই করুন --'}
                        </option>
                        {(editingDcId ? catMinistryList : availableMinistryMemos).map((m) => {
                          const u = getMinistryUsage(selectedCategory, m.memoNo);
                          return (
                            <option key={m.id} value={m.memoNo}>
                              {toBnDigits(m.memoNo)} [{m.grain}] (অবশিষ্ট: {formatBnQty(u.remaining, m.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined)} মে.টন)
                            </option>
                          );
                        })}
                      </select>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-700 mb-1">
                        {selectedCategory === 'কার্নেল'
                          ? 'জেলা খাদ্য নিয়ন্ত্রকের স্মারক নং *'
                          : 'ডিসি অফিসের স্মারক নং *'}
                      </label>
                      <input
                        type="text"
                        required
                        value={dcMemo}
                        onChange={(e) => setDcMemo(e.target.value)}
                        placeholder="যেমন: ৩১.১০.০৬০০.৫০"
                        className={`w-full rounded-lg border px-3 py-2 focus:outline-none ${
                          dcDupMatch
                            ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                            : 'border-slate-300 focus:border-[#E2136E]'
                        }`}
                      />
                      <DuplicateMemoInlineBanner
                        match={dcDupMatch}
                        approved={isApprovedDup('dc', selectedCategory, dcMemo)}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          {dcStageLabel} তারিখ *
                        </label>
                        <input
                          type="date"
                          required
                          value={dcDate}
                          onChange={(e) => setDcDate(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">পরিমাণ (মে.টন) *</label>
                        <input
                          type="number"
                          step={isDcKernel ? '0.000001' : '0.001'}
                          required
                          value={dcQty}
                          onChange={(e) => setDcQty(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                        />
                      </div>
                    </div>

                    {!editingDcId && meta.supportsProjects && (
                      <div className="border-t border-slate-200 pt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-800 flex items-center gap-1.5">
                            <FolderKanban className="h-3.5 w-3.5 text-[#E2136E]" />
                            প্রকল্প তালিকা ({toBnDigits(projectDrafts.length)}টি
                            {projectDraftTotalQty > 0
                              ? ` · ${formatBnQty(projectDraftTotalQty)} মে.টন`
                              : ''}
                            )
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setDcOcrOpen((v) => !v);
                                setDcOcrError(null);
                              }}
                              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                                dcOcrOpen
                                  ? 'border-indigo-600 bg-indigo-600 text-white shadow-xs'
                                  : 'border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-800'
                              }`}
                            >
                              <ScanText className="h-3.5 w-3.5" />
                              <span>AI পত্র স্ক্যান</span>
                            </button>

                            <button
                              type="button"
                              onClick={handleDownloadProjectTemplate}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                            >
                              <Download className="h-3 w-3 text-[#E2136E]" />
                              <span>টেম্পলেট (.xlsx)</span>
                            </button>

                            <input
                              ref={excelInputRef}
                              type="file"
                              accept=".xlsx,.xls,.csv"
                              onChange={(e) => void handleUploadProjectExcel(e)}
                              className="hidden"
                            />
                            <button
                              type="button"
                              onClick={() => excelInputRef.current?.click()}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800 cursor-pointer"
                            >
                              <FileSpreadsheet className="h-3 w-3" />
                              <span>এক্সেল আপলোড</span>
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setProjectDrafts((prev) => [
                                  ...prev,
                                  {
                                    projectNo: `প্রকল্প-${prev.length + 1}`,
                                    projectName: '',
                                    presidentName: '',
                                    unionName: db.officer.unions[0] || '',
                                    allocationQty: '',
                                  },
                                ])
                              }
                              className="rounded-lg border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                            >
                              + প্রকল্প
                            </button>
                          </div>
                        </div>

                        {dcOcrOpen && (
                          <div
                            onPaste={(e) => {
                              const files = e.clipboardData?.files;
                              if (files && files.length > 0) {
                                void handleDcOcrFilesSelected(files);
                              }
                            }}
                            className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <div className="font-bold text-indigo-950 flex items-center gap-1.5 text-xs">
                                  <Wand2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                                  <span>AI ডিসি প্রকল্প পত্র স্ক্যানার ({selectedCategory})</span>
                                </div>
                                <p className="text-[10.5px] text-indigo-800/85 mt-0.5 leading-snug">
                                  ডিসি বরাদ্দপত্রের ছবি/PDF আপলোড বা ক্যামেরা দিয়ে তুলুন — স্মারক নং, তারিখ ও সকল প্রকল্প (নং, নাম, সভাপতি, ইউনিয়ন ও বরাদ্দ) স্বয়ংক্রিয়ভাবে এন্ট্রি হবে।
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => setDcOcrOpen(false)}
                                className="p-1 text-indigo-500 hover:text-indigo-800 cursor-pointer"
                                aria-label="বন্ধ করুন"
                              >
                                <X className="h-4 w-4" />
                              </button>
                            </div>

                            <input
                              ref={dcOcrFileInputRef}
                              type="file"
                              accept="image/*,application/pdf"
                              multiple
                              onChange={(e) => {
                                void handleDcOcrFilesSelected(e.target.files);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />
                            <input
                              ref={dcOcrCamInputRef}
                              type="file"
                              accept="image/*"
                              capture="environment"
                              onChange={(e) => {
                                void handleDcOcrFilesSelected(e.target.files);
                                e.target.value = '';
                              }}
                              className="hidden"
                            />

                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => dcOcrFileInputRef.current?.click()}
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-300 bg-white hover:bg-indigo-100/70 px-2.5 py-1.5 text-[11px] font-bold text-indigo-900 cursor-pointer"
                              >
                                <ImagePlus className="h-3.5 w-3.5 text-indigo-600" />
                                <span>ছবি / PDF দিন ({toBnDigits(dcOcrPages.length)} পাতা)</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setInAppCameraSlot({ kind: 'dcOcr' })}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 cursor-pointer"
                              >
                                <Camera className="h-3.5 w-3.5 text-emerald-700" />
                                <span>ক্যামেরা</span>
                              </button>
                              <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={dcOcrAppendMode}
                                  onChange={(e) => setDcOcrAppendMode(e.target.checked)}
                                  className="accent-indigo-600"
                                />
                                <span>আগের তালিকায় যোগ</span>
                              </label>
                              <label className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2 py-1 text-[10.5px] font-semibold text-slate-700 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={dcOcrAutoScan}
                                  onChange={(e) => setDcOcrAutoScan(e.target.checked)}
                                  className="accent-indigo-600"
                                />
                                <span>স্বয়ংক্রিয় স্ক্যান</span>
                              </label>
                              <div className="inline-flex rounded-lg border border-indigo-200 bg-white p-0.5 text-[10px] font-bold">
                                <button
                                  type="button"
                                  onClick={() => setDcOcrPrecision('fast')}
                                  className={`rounded px-2 py-0.5 cursor-pointer ${
                                    dcOcrPrecision === 'fast'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  দ্রুত
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDcOcrPrecision('high')}
                                  className={`rounded px-2 py-0.5 cursor-pointer ${
                                    dcOcrPrecision === 'high'
                                      ? 'bg-indigo-600 text-white'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  উচ্চ নির্ভুল
                                </button>
                              </div>
                            </div>

                            {dcOcrPages.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                {dcOcrPages.map((pg, idx) => (
                                  <div
                                    key={pg.id}
                                    className="relative group rounded-lg border border-indigo-200 bg-white p-1 flex items-center gap-1.5 max-w-[145px]"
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
                                      পাতা {toBnDigits(idx + 1)}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setDcOcrPages((prev) => prev.filter((x) => x.id !== pg.id))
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

                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <button
                                type="button"
                                disabled={dcOcrPreparing || dcOcrRunning || dcOcrPages.length === 0}
                                onClick={() => void handleRunDcProjectOcr()}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 px-3 py-1.5 text-[11px] font-bold text-white shadow-xs cursor-pointer"
                              >
                                {dcOcrPreparing || dcOcrRunning ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {dcOcrPreparing
                                    ? 'ছবি প্রস্তুত হচ্ছে...'
                                    : dcOcrRunning
                                      ? 'AI দিয়ে প্রকল্প পড়া হচ্ছে...'
                                      : 'AI দিয়ে সব প্রকল্প পড়ুন'}
                                </span>
                              </button>
                              {dcOcrPages.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDcOcrPages([]);
                                    setDcOcrSummary(null);
                                    setDcOcrError(null);
                                  }}
                                  className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                                >
                                  সব পাতা মুছুন
                                </button>
                              )}
                            </div>

                            {dcOcrError && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-2 text-[11px] font-semibold text-rose-800">
                                <span>{dcOcrError}</span>
                                {dcOcrPages.length > 0 && !dcOcrRunning && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRunDcProjectOcr()}
                                    className="rounded-md bg-rose-600 hover:bg-rose-700 px-2.5 py-1 text-[10.5px] font-bold text-white cursor-pointer shrink-0"
                                  >
                                    পুনরায় চেষ্টা করুন
                                  </button>
                                )}
                              </div>
                            )}
                            {dcOcrSummary && (
                              <div className="rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900">
                                {dcOcrSummary}
                              </div>
                            )}
                          </div>
                        )}

                        {(uploadedExcelName || projectDraftTotalQty > 0) && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1.5 text-[11px]">
                            <span className="font-semibold text-emerald-900 truncate">
                              {uploadedExcelName ? `ফাইল: ${uploadedExcelName}` : `প্রকল্প যোগফল: ${formatBnQty(projectDraftTotalQty)} মে.টন`}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {projectDraftTotalQty > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setDcQty(projectDraftTotalQty.toFixed(3))}
                                  className="rounded bg-white border border-emerald-300 px-2 py-0.5 font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                                >
                                  মোট ({formatBnQty(projectDraftTotalQty)}) ডিসি ঘরে বসান
                                </button>
                              )}
                              {projectDrafts.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setProjectDrafts([]);
                                    setUploadedExcelName('');
                                    setDcOcrSummary(null);
                                  }}
                                  className="text-rose-600 font-bold hover:underline cursor-pointer"
                                >
                                  মুছুন
                                </button>
                              )}
                            </div>
                          </div>
                        )}

                        {projectDrafts.length > 0 && (
                          <div className="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
                            {projectDrafts.map((p, idx) => (
                              <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                                <div className="grid grid-cols-3 gap-1.5">
                                  <input
                                    type="text"
                                    value={p.projectNo}
                                    onChange={(e) =>
                                      setProjectDrafts((prev) =>
                                        prev.map((x, i) => (i === idx ? { ...x, projectNo: e.target.value } : x))
                                      )
                                    }
                                    placeholder={`প্রকল্প নং (#${toBnDigits(idx + 1)})`}
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <select
                                    value={p.unionName}
                                    onChange={(e) =>
                                      setProjectDrafts((prev) =>
                                        prev.map((x, i) => (i === idx ? { ...x, unionName: e.target.value } : x))
                                      )
                                    }
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  >
                                    <option value="">-- ইউনিয়ন --</option>
                                    {getUnionOptions(p.unionName).map((u) => (
                                      <option key={u} value={u}>
                                        {u}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="number"
                                    step="0.001"
                                    value={p.allocationQty}
                                    onChange={(e) =>
                                      setProjectDrafts((prev) =>
                                        prev.map((x, i) => (i === idx ? { ...x, allocationQty: e.target.value } : x))
                                      )
                                    }
                                    placeholder="বরাদ্দ (মে.টন)"
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  <input
                                    type="text"
                                    value={p.projectName}
                                    onChange={(e) =>
                                      setProjectDrafts((prev) =>
                                        prev.map((x, i) => (i === idx ? { ...x, projectName: e.target.value } : x))
                                      )
                                    }
                                    placeholder="প্রকল্পের নাম"
                                    className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <div className="flex gap-1">
                                    <input
                                      type="text"
                                      value={p.presidentName}
                                      onChange={(e) =>
                                        setProjectDrafts((prev) =>
                                          prev.map((x, i) => (i === idx ? { ...x, presidentName: e.target.value } : x))
                                        )
                                      }
                                      placeholder="প্রকল্প সভাপতির নাম"
                                      className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setProjectDrafts((prev) => prev.filter((_, i) => i !== idx))
                                      }
                                      className="text-rose-600 px-1 cursor-pointer"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="block text-[11px] font-semibold text-slate-600">
                            অথবা CSV/টেক্সট পেস্ট করুন (প্রকল্প নং, নাম, সভাপতি, ইউনিয়ন, পরিমাণ):
                          </label>
                          <textarea
                            rows={2}
                            value={csvText}
                            onChange={(e) => setCsvText(e.target.value)}
                            placeholder="P-101, রাস্তা মেরামত, আঃ রহিম, সাতলা, 5.000"
                            className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[11px]"
                          />
                          {csvText.trim() && (
                            <button
                              type="button"
                              onClick={handleParseCsvProjects}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                            >
                              <Upload className="h-3 w-3" />
                              <span>তালিকায় যোগ করুন</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="submit"
                    disabled={!dcMinMemo}
                    className="w-full min-h-[44px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                  >
                    {editingDcId
                      ? `${dcStageLabel} বরাদ্দ হালনাগাদ করুন`
                      : `${dcStageLabel} বরাদ্দ সংরক্ষণ করুন`}
                  </button>
                </form>

                <div className="lg:col-span-7 space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 text-xs font-bold text-slate-900">
                      {selectedCategory} — সংরক্ষিত {dcStageLabel} বরাদ্দসমূহ ({formatBnInt(filteredDCList.length)}টি)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse tabular-nums">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                            <th className="py-2 px-3 text-left">{dcStageLabel} স্মারক ও তারিখ</th>
                            <th className="py-2 px-3 text-left">মন্ত্রণালয় স্মারক</th>
                            <th className="py-2 px-3 text-right">মোট</th>
                            <th className="py-2 px-3 text-right">ব্যবহৃত</th>
                            <th className="py-2 px-3 text-right">অবশিষ্ট</th>
                            <th className="py-2 px-3 text-center">কাজ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredDCList.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-500">
                                {selectedCategory} খাতে এখনো কোনো {dcStageLabel} বরাদ্দ এন্ট্রি করা হয়নি।
                              </td>
                            </tr>
                          ) : (
                            filteredDCList.map((d) => {
                              const u = getDCUsage(selectedCategory, d.dcMemo);
                              const dKernel = getCatOrMinKernel(selectedCategory, d.ministryMemo);
                              const hasRem = u.remaining > qtyToleranceByGrain(dKernel);
                              return (
                                <tr
                                  key={d.id}
                                  className={editingDcId === d.id ? 'bg-rose-50/60' : 'hover:bg-slate-50'}
                                >
                                  <td className="py-2 px-3">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-bold text-slate-900">{toBnDigits(d.dcMemo)}</span>
                                      {renderLetterLink('dc', selectedCategory, d.dcMemo, d.scannedLetterId)}
                                    </div>
                                    <div className="text-[11px] text-slate-500">{formatBnDate(d.dcMemoDate)}</div>
                                  </td>
                                  <td className="py-2 px-3 text-slate-600">{toBnDigits(d.ministryMemo)}</td>
                                  <td className="py-2 px-3 text-right font-semibold">{formatBnQty(u.total, dKernel)}</td>
                                  <td className="py-2 px-3 text-right">{formatBnQty(u.used, dKernel)}</td>
                                  <td
                                    className={`py-2 px-3 text-right font-bold ${
                                      hasRem ? 'text-[#E2136E]' : 'text-slate-400'
                                    }`}
                                  >
                                    {hasRem ? formatBnQty(u.remaining, dKernel) : '০.০০০ (শেষ)'}
                                  </td>
                                  <td className="py-2 px-3 text-center whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1">
                                      {!lockedStage && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setInspectedSubSourceMemo(d.dcMemo);
                                            if (hasRem) setSubSourceMemo(d.dcMemo);
                                            scrollToStep('sub');
                                          }}
                                          className="rounded border border-rose-300 bg-rose-50 px-2 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                        >
                                          {hasRem ? 'উপবরাদ্দ' : 'তালিকা দেখুন'}
                                        </button>
                                      )}
                                      {onUpdateDC && (
                                        <button
                                          type="button"
                                          onClick={() => {
                                            setEditingDcId(d.id);
                                            setDcMinMemo(d.ministryMemo);
                                            setDcMemo(d.dcMemo);
                                            setDcDate(d.dcMemoDate);
                                            setDcQty(String(d.allocationQty));
                                          }}
                                          className="p-1.5 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                          title="এডিট করুন"
                                          aria-label="এডিট করুন"
                                        >
                                          <Pencil className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (editingDcId === d.id) resetDCForm();
                                          onDeleteDC(d.id);
                                        }}
                                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                        title="মুছে ফেলুন"
                                        aria-label="মুছে ফেলুন"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {meta.supportsProjects && filteredDCList.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          বিদ্যমান ডিসি স্মারকে অতিরিক্ত প্রকল্প যুক্ত করুন
                        </span>
                        <select
                          value={extraProjectDcMemo}
                          onChange={(e) => setExtraProjectDcMemo(e.target.value)}
                          className="rounded-lg border border-slate-300 px-2.5 py-1 bg-white text-xs"
                        >
                          {filteredDCList.map((d) => (
                            <option key={d.id} value={d.dcMemo}>
                              ডিসি স্মারক: {toBnDigits(d.dcMemo)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!projectDrafts.length || !extraProjectDcMemo}
                          onClick={() => {
                            const cleaned = projectDrafts
                              .filter((p) => p.projectNo.trim())
                              .map((p) => ({
                                projectNo: p.projectNo.trim(),
                                projectName: p.projectName.trim(),
                                presidentName: p.presidentName.trim(),
                                unionName: p.unionName.trim(),
                                allocationQty: parseNum(p.allocationQty),
                                comment: p.comment?.trim() || undefined,
                              }));
                            const res = onAddProjectsToDC(selectedCategory, extraProjectDcMemo, cleaned);
                            showResult(res);
                            if (res.ok) setProjectDrafts([]);
                          }}
                          className="rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          বামের প্রকল্পসমূহ নির্বাচিত ডিসি স্মারকে যুক্ত করুন
                        </button>
                      </div>
                    </div>
                  )}

                  {meta.supportsProjects && catSavedProjects.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-xs font-bold text-slate-900">
                        ইউএনও-তে প্রেরিত ডিসি প্রকল্পসমূহ ({formatBnInt(catSavedProjects.length)}টি)
                      </div>
                      <div className="overflow-x-auto max-h-64 overflow-y-auto">
                        <table className="w-full text-xs border-collapse tabular-nums">
                          <thead>
                            <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                              <th className="py-1.5 px-3 text-left">প্রকল্প ও ইউনিয়ন</th>
                              <th className="py-1.5 px-3 text-left">ডিসি স্মারক</th>
                              <th className="py-1.5 px-3 text-right">পরিমাণ</th>
                              {(onUpdateProject || onDeleteProject) && (
                                <th className="py-1.5 px-2 text-center">কাজ</th>
                              )}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {catSavedProjects.map((p) => {
                              const isEd = editingStep2Proj?.id === p.id;
                              return (
                                <tr key={p.id} className={isEd ? 'bg-rose-50/50' : ''}>
                                  <td className="py-1.5 px-3">
                                    {isEd ? (
                                      <div className="space-y-1">
                                        <div className="grid grid-cols-3 gap-1">
                                          <input
                                            type="text"
                                            value={editingStep2Proj.projectNo}
                                            onChange={(e) =>
                                              setEditingStep2Proj((prev) =>
                                                prev ? { ...prev, projectNo: e.target.value } : prev
                                              )
                                            }
                                            placeholder="প্রকল্প নং"
                                            className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                          />
                                          <input
                                            type="text"
                                            value={editingStep2Proj.projectName}
                                            onChange={(e) =>
                                              setEditingStep2Proj((prev) =>
                                                prev ? { ...prev, projectName: e.target.value } : prev
                                              )
                                            }
                                            placeholder="প্রকল্পের নাম"
                                            className="col-span-2 rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                          />
                                        </div>
                                          <div className="grid grid-cols-2 gap-1">
                                            <select
                                              value={editingStep2Proj.unionName}
                                              onChange={(e) =>
                                                setEditingStep2Proj((prev) =>
                                                  prev ? { ...prev, unionName: e.target.value } : prev
                                                )
                                              }
                                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                            >
                                              <option value="">-- ইউনিয়ন --</option>
                                              {getUnionOptions(editingStep2Proj.unionName).map((u) => (
                                                <option key={u} value={u}>
                                                  {u}
                                                </option>
                                              ))}
                                            </select>
                                            <input
                                              type="text"
                                              value={editingStep2Proj.presidentName}
                                              onChange={(e) =>
                                                setEditingStep2Proj((prev) =>
                                                  prev ? { ...prev, presidentName: e.target.value } : prev
                                                )
                                              }
                                              placeholder="সভাপতি / সম্পাদক"
                                              className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                            />
                                          </div>
                                          <input
                                            type="text"
                                            value={editingStep2Proj.comment}
                                            onChange={(e) =>
                                              setEditingStep2Proj((prev) =>
                                                prev ? { ...prev, comment: e.target.value } : prev
                                              )
                                            }
                                            placeholder="মন্তব্য (ঐচ্ছিক)"
                                            className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-[11px]"
                                          />
                                        </div>
                                      ) : (
                                        <>
                                          <div className="font-bold text-slate-900">
                                            {toBnDigits(p.projectNo)} — {p.projectName}
                                          </div>
                                          <div className="text-[11px] text-slate-500">
                                            {p.unionName}
                                            {p.presidentName ? ` · সভাপতি: ${p.presidentName}` : ''}
                                            {p.comment ? ` · মন্তব্য: ${p.comment}` : ''}
                                          </div>
                                        </>
                                      )}
                                    </td>
                                    <td className="py-1.5 px-3 text-slate-600">{toBnDigits(p.dcMemo)}</td>
                                    <td className="py-1.5 px-3 text-right font-bold">
                                      {isEd ? (
                                        <input
                                          type="number"
                                          step="0.001"
                                          value={editingStep2Proj.allocationQty}
                                          onChange={(e) =>
                                            setEditingStep2Proj((prev) =>
                                              prev ? { ...prev, allocationQty: e.target.value } : prev
                                            )
                                          }
                                          className="w-20 rounded border border-slate-300 bg-white px-2 py-1 text-right text-[11px] font-bold"
                                        />
                                      ) : (
                                        formatBnQty(p.allocationQty)
                                      )}
                                    </td>
                                    {(onUpdateProject || onDeleteProject) && (
                                      <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                        {isEd ? (
                                          <div className="inline-flex items-center gap-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!onUpdateProject) return;
                                                const res = onUpdateProject(p.id, {
                                                  projectNo: editingStep2Proj.projectNo,
                                                  projectName: editingStep2Proj.projectName,
                                                  presidentName: editingStep2Proj.presidentName,
                                                  unionName: editingStep2Proj.unionName,
                                                  allocationQty: parseNum(editingStep2Proj.allocationQty),
                                                  comment: editingStep2Proj.comment.trim() || undefined,
                                                });
                                                showResult(res);
                                                if (res.ok) setEditingStep2Proj(null);
                                              }}
                                              className="p-1.5 text-white bg-[#E2136E] hover:bg-[#B80D58] rounded cursor-pointer"
                                              title="সংরক্ষণ"
                                            >
                                              <Check className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingStep2Proj(null)}
                                              className="p-1.5 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                              title="বাতিল"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="inline-flex items-center gap-1">
                                            {onUpdateProject && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setEditingStep2Proj({
                                                    id: p.id,
                                                    projectNo: p.projectNo,
                                                    projectName: p.projectName,
                                                    presidentName: p.presidentName,
                                                    unionName: p.unionName,
                                                    allocationQty: String(p.allocationQty),
                                                    comment: p.comment || '',
                                                  })
                                                }
                                                className="p-1.5 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                                title="প্রকল্প এডিট করুন"
                                              >
                                                <Pencil className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          {onDeleteProject && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (editingStep2Proj?.id === p.id) setEditingStep2Proj(null);
                                                onDeleteProject(p.id);
                                              }}
                                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                              title="প্রকল্প মুছুন"
                                            >
                                              <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                          )}
                                        </div>
                                      )}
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
                </div>
              </div>
              </div>
              </div>
            )}

            {/* STEP 3: UNO / UCF SUBALLOCATION */}
            <div
              className={`w-full shrink-0 snap-center snap-always ${
                activeStep === 'sub' ? '' : 'max-h-[68vh] overflow-hidden opacity-90'
              }`}
            >
              {(() => {
                const renderAllocatedListCard = () => (
                  <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-bold text-slate-900 bg-slate-50/70">
                      <span>
                        {selectedCategory} — বরাদ্দকৃত তালিকা (
                        {formatBnInt(
                          isDealerOrEpFlow ? filteredSubDealerSubs.length : filteredSubUnoSubs.length
                        )}
                        টি)
                      </span>
                      {activeSubFilterMemo && (
                        <button
                          type="button"
                          onClick={() => setAllocatedFilterCurrentMemo((v) => !v)}
                          className={`min-h-[38px] rounded-lg border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                            allocatedFilterCurrentMemo
                              ? 'border-[#E2136E] bg-rose-50 text-[#E2136E]'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          {allocatedFilterCurrentMemo ? 'সকল স্মারক দেখান' : 'শুধু নির্বাচিত স্মারক'}
                        </button>
                      )}
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs sm:text-sm border-collapse tabular-nums">
                        <thead>
                          <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                            <th className="py-2.5 px-3 text-left">স্মারক ও তারিখ</th>
                            <th className="py-2.5 px-3 text-left min-w-[200px]">ইউনিয়ন / প্রাপক</th>
                            <th className="py-2.5 px-3 text-right">বরাদ্দ (মে.টন)</th>
                            <th className="py-2.5 px-3 text-right">অবশিষ্ট (ডিও বাকি)</th>
                            <th className="py-2.5 px-3 text-center">কাজ</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {isDealerOrEpFlow ? (
                            (() => {
                              const visibleDealerSubs = filteredSubDealerSubs;
                              if (visibleDealerSubs.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={5} className="py-6 text-center text-slate-500">
                                      {selectedCategory} খাতে এখনো কোনো বরাদ্দকৃত তালিকা নেই।
                                    </td>
                                  </tr>
                                );
                              }
                              return visibleDealerSubs.map((s) => {
                                const isEditing =
                                  editingSubRow?.id === s.id && editingSubRow.kind === 'dealer';
                                const remDo = remainingBySubKey.get(`ds:${s.id}`) ?? s.allocationQty;
                                const sKernel =
                                  getCatOrMinKernel(
                                    s.category,
                                    CATEGORY_BY_NAME[s.category]?.requiresDC
                                      ? db.dcAllocations.find(
                                          (d) =>
                                            d.category === s.category &&
                                            memosLikelyMatch(d.dcMemo, s.sourceMemo)
                                        )?.ministryMemo
                                      : s.sourceMemo
                                  ) || (isSubKernel ? 'কার্নেল' : undefined);
                                return (
                                  <tr key={s.id} className={isEditing ? 'bg-rose-50/50' : ''}>
                                    <td className="py-2 px-2.5">
                                      {isEditing ? (
                                        <div className="space-y-1">
                                          <input
                                            type="text"
                                            value={editingSubRow.unoMemo}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, unoMemo: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                            placeholder="স্মারক নং"
                                          />
                                          <input
                                            type="date"
                                            value={editingSubRow.unoDate}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, unoDate: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                          />
                                        </div>
                                      ) : (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span>
                                            <span className="font-bold text-slate-900">
                                              {toBnDigits(s.unoMemo)}
                                            </span>{' '}
                                            <span className="text-slate-500">
                                              ({formatBnDate(s.unoDate)})
                                            </span>
                                          </span>
                                          {renderLetterLink('ucf', s.category, s.unoMemo, s.scannedLetterId)}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2.5">
                                      {isEditing ? (
                                        <div className="space-y-1">
                                          <input
                                            type="text"
                                            value={editingSubRow.recipient}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, recipient: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                            placeholder="ডিলার/প্রাপক"
                                          />
                                            <select
                                              value={editingSubRow.unionName}
                                              onChange={(e) =>
                                                setEditingSubRow((prev) =>
                                                  prev ? { ...prev, unionName: e.target.value } : prev
                                                )
                                              }
                                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                            >
                                              <option value="">-- ইউনিয়ন --</option>
                                              {getUnionOptions(editingSubRow.unionName).map((un) => (
                                                <option key={un} value={un}>
                                                  {un}
                                                </option>
                                              ))}
                                            </select>
                                            <input
                                              type="text"
                                              value={editingSubRow.comment || ''}
                                              onChange={(e) =>
                                                setEditingSubRow((prev) =>
                                                  prev ? { ...prev, comment: e.target.value } : prev
                                                )
                                              }
                                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                              placeholder="মন্তব্য (ঐচ্ছিক)"
                                            />
                                          </div>
                                        ) : (
                                          <div>
                                            <div>
                                              <span className="font-semibold">{s.dealerName}</span> ·{' '}
                                              {s.unionName}
                                            </div>
                                            {s.comment && (
                                              <div className="text-[11px] text-slate-500">
                                                মন্তব্য: {s.comment}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-2.5 text-right font-bold">
                                        {isEditing ? (
                                          <input
                                            type="number"
                                            step={sKernel ? '0.000001' : '0.001'}
                                            value={editingSubRow.qty}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, qty: e.target.value } : prev
                                              )
                                            }
                                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-bold"
                                          />
                                        ) : (
                                          formatBnQty(s.allocationQty, sKernel)
                                        )}
                                      </td>
                                      <td
                                        className={`py-2 px-2.5 text-right font-bold ${
                                          remDo > qtyToleranceByGrain(sKernel) ? 'text-[#E2136E]' : 'text-emerald-700'
                                        }`}
                                      >
                                        {formatBnQty(remDo, sKernel)}
                                      </td>
                                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                        {isEditing ? (
                                          <div className="inline-flex items-center gap-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!onUpdateDealerSub) return;
                                                const res = onUpdateDealerSub(s.id, {
                                                  unoMemo: editingSubRow.unoMemo,
                                                  unoDate: editingSubRow.unoDate,
                                                  dealerName: editingSubRow.recipient,
                                                  unionName: editingSubRow.unionName,
                                                  allocationQty: parseNum(editingSubRow.qty),
                                                  comment: editingSubRow.comment?.trim() || undefined,
                                                });
                                                showResult(res);
                                                if (res.ok) setEditingSubRow(null);
                                              }}
                                              className="p-2 text-white bg-[#E2136E] hover:bg-[#B80D58] rounded cursor-pointer"
                                              title="সংরক্ষণ"
                                            >
                                              <Check className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingSubRow(null)}
                                              className="p-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                              title="বাতিল"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="inline-flex items-center gap-1">
                                            {onUpdateDealerSub && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setEditingSubRow({
                                                    id: s.id,
                                                    kind: 'dealer',
                                                    unoMemo: s.unoMemo,
                                                    unoDate: s.unoDate,
                                                    recipient: s.dealerName,
                                                    unionName: s.unionName,
                                                    qty: String(s.allocationQty),
                                                    comment: s.comment || '',
                                                  })
                                                }
                                                className="p-2 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                                title="এডিট করুন"
                                              >
                                                <Pencil className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          <button
                                            type="button"
                                            onClick={() => onDeleteDealerSub(s.id)}
                                            className="p-2 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                            title="মুছুন"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              });
                            })()
                          ) : (
                            (() => {
                              const visibleUnoSubs = filteredSubUnoSubs;
                              if (visibleUnoSubs.length === 0) {
                                return (
                                  <tr>
                                    <td colSpan={5} className="py-6 text-center text-slate-500">
                                      {allocatedFilterCurrentMemo && activeSubFilterMemo
                                        ? `নির্বাচিত স্মারকে (${toBnDigits(activeSubFilterMemo)}) এখনো কোনো বরাদ্দকৃত তালিকা নেই।`
                                        : `${selectedCategory} খাতে এখনো কোনো বরাদ্দকৃত তালিকা নেই।`}
                                    </td>
                                  </tr>
                                );
                              }
                              return visibleUnoSubs.map((u) => {
                                const isEditing =
                                  editingSubRow?.id === u.id && editingSubRow.kind === 'uno';
                                const remDo = remainingBySubKey.get(`uno:${u.id}`) ?? u.allocationQty;
                                const uKernel = getCatOrMinKernel(u.category, u.ministryMemo) || (isSubKernel ? 'কার্নেল' : undefined);
                                return (
                                  <tr key={u.id} className={isEditing ? 'bg-rose-50/50' : ''}>
                                    <td className="py-2 px-2.5">
                                      {isEditing ? (
                                        <div className="space-y-1">
                                          <input
                                            type="text"
                                            value={editingSubRow.unoMemo}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, unoMemo: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                          />
                                          <input
                                            type="date"
                                            value={editingSubRow.unoDate}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, unoDate: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                          />
                                        </div>
                                      ) : (
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span>
                                            <span className="font-bold text-slate-900">
                                              {toBnDigits(u.unoMemo)}
                                            </span>{' '}
                                            <span className="text-slate-500">
                                              ({formatBnDate(u.unoDate)})
                                            </span>
                                          </span>
                                          {renderLetterLink('uno', u.category, u.unoMemo, u.scannedLetterId)}
                                        </div>
                                      )}
                                    </td>
                                    <td className="py-2 px-2.5">
                                      {isEditing ? (
                                        <div className="space-y-1">
                                          <input
                                            type="text"
                                            value={editingSubRow.recipient}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, recipient: e.target.value } : prev
                                              )
                                            }
                                            className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                          />
                                            <select
                                              value={editingSubRow.unionName}
                                              onChange={(e) =>
                                                setEditingSubRow((prev) =>
                                                  prev ? { ...prev, unionName: e.target.value } : prev
                                                )
                                              }
                                              className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                                            >
                                              <option value="">-- ইউনিয়ন --</option>
                                              {getUnionOptions(editingSubRow.unionName).map((un) => (
                                                <option key={un} value={un}>
                                                  {un}
                                                </option>
                                              ))}
                                            </select>
                                            <input
                                              type="text"
                                              value={editingSubRow.comment || ''}
                                              onChange={(e) =>
                                                setEditingSubRow((prev) =>
                                                  prev ? { ...prev, comment: e.target.value } : prev
                                                )
                                              }
                                              className="w-full rounded border border-slate-300 px-2 py-1 text-xs"
                                              placeholder="মন্তব্য (ঐচ্ছিক)"
                                            />
                                          </div>
                                        ) : (
                                          <div>
                                            {u.projectName && (
                                              <div className="font-bold text-slate-900">
                                                {u.projectName}
                                              </div>
                                            )}
                                            <div>
                                              <span className="font-semibold">{u.recipientName}</span> ·{' '}
                                              {u.unionName}
                                              {u.projectNo ? ` (প্র: নং- ${toBnDigits(u.projectNo)})` : ''}
                                            </div>
                                            {u.comment && (
                                              <div className="text-[11px] text-slate-500">
                                                মন্তব্য: {u.comment}
                                              </div>
                                            )}
                                          </div>
                                        )}
                                      </td>
                                      <td className="py-2 px-2.5 text-right font-bold">
                                        {isEditing ? (
                                          <input
                                            type="number"
                                            step={uKernel ? '0.000001' : '0.001'}
                                            value={editingSubRow.qty}
                                            onChange={(e) =>
                                              setEditingSubRow((prev) =>
                                                prev ? { ...prev, qty: e.target.value } : prev
                                              )
                                            }
                                            className="w-24 rounded border border-slate-300 px-2 py-1 text-right font-bold"
                                          />
                                        ) : (
                                          formatBnQty(u.allocationQty, uKernel)
                                        )}
                                      </td>
                                      <td
                                        className={`py-2 px-2.5 text-right font-bold ${
                                          remDo > qtyToleranceByGrain(uKernel) ? 'text-[#E2136E]' : 'text-emerald-700'
                                        }`}
                                      >
                                        {formatBnQty(remDo, uKernel)}
                                      </td>
                                      <td className="py-2 px-2.5 text-center whitespace-nowrap">
                                        {isEditing ? (
                                          <div className="inline-flex items-center gap-1">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                if (!onUpdateUNOSub) return;
                                                const res = onUpdateUNOSub(u.id, {
                                                  unoMemo: editingSubRow.unoMemo,
                                                  unoDate: editingSubRow.unoDate,
                                                  recipientName: editingSubRow.recipient,
                                                  unionName: editingSubRow.unionName,
                                                  allocationQty: parseNum(editingSubRow.qty),
                                                  comment: editingSubRow.comment?.trim() || undefined,
                                                });
                                                showResult(res);
                                                if (res.ok) setEditingSubRow(null);
                                              }}
                                              className="p-2 text-white bg-[#E2136E] hover:bg-[#B80D58] rounded cursor-pointer"
                                              title="সংরক্ষণ"
                                            >
                                              <Check className="h-3.5 w-3.5" />
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setEditingSubRow(null)}
                                              className="p-2 text-slate-600 bg-slate-100 hover:bg-slate-200 rounded cursor-pointer"
                                              title="বাতিল"
                                            >
                                              <X className="h-3.5 w-3.5" />
                                            </button>
                                          </div>
                                        ) : (
                                          <div className="inline-flex items-center gap-1">
                                            {onUpdateUNOSub && (
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setEditingSubRow({
                                                    id: u.id,
                                                    kind: 'uno',
                                                    unoMemo: u.unoMemo,
                                                    unoDate: u.unoDate,
                                                    recipient: u.recipientName,
                                                    unionName: u.unionName,
                                                    qty: String(u.allocationQty),
                                                    comment: u.comment || '',
                                                  })
                                                }
                                                className="p-2 text-[#E2136E] hover:bg-rose-50 rounded cursor-pointer"
                                                title="এডিট করুন"
                                              >
                                                <Pencil className="h-3.5 w-3.5" />
                                              </button>
                                            )}
                                          <button
                                            type="button"
                                            onClick={() => onDeleteUNOSub(u.id)}
                                            className="p-2 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                                            title="মুছুন"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              });
                            })()
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );

                return (
                  <div className="space-y-3">
                    {/* Top Source / Ministry Memo Bar: মন্ত্রণালয়ের স্মারক, মোট বরাদ্দ, বর্তমান অবশিষ্ট */}
                    <div className="rounded-2xl border border-rose-200/80 bg-rose-50/40 p-3 space-y-2">
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-center text-xs">
                        <div className="md:col-span-6">
                          <label className="block text-xs sm:text-sm font-bold text-slate-800 mb-1">
                            {meta.requiresDC
                              ? selectedCategory === 'কার্নেল'
                                ? 'জেলা খাদ্য নিয়ন্ত্রক / মন্ত্রণালয় উৎস স্মারক *'
                                : 'জেলা প্রশাসক (ডিসি) / মন্ত্রণালয় উৎস স্মারক *'
                              : 'মন্ত্রণালয়ের স্মারক *'}
                          </label>
                          <select
                            value={subSourceMemo}
                            onChange={(e) => {
                              const val = e.target.value;
                              setSubSourceMemo(val);
                              setInspectedSubSourceMemo(val);
                              setExpandedPendingProjId(null);
                              setTransferringProjId(null);
                            }}
                            className="w-full min-h-[46px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#E2136E]"
                          >
                            <option value="">
                              {(meta.requiresDC ? catDCList.length : catMinistryList.length) === 0
                                ? '-- কোনো বরাদ্দ স্মারক এন্ট্রি করা হয়নি --'
                                : `-- ${dcStageLabel} স্মারক নির্বাচন করুন --`}
                            </option>
                            {meta.requiresDC
                              ? catDCList.map((d) => {
                                  const u = getDCUsage(selectedCategory, d.dcMemo);
                                  const minRec = catMinistryList.find((m) =>
                                    memosLikelyMatch(m.memoNo, d.ministryMemo)
                                  );
                                  const pendingCnt = meta.supportsProjects
                                    ? computeEnrichedProjects(db, {
                                        category: selectedCategory,
                                        dcMemo: d.dcMemo,
                                        pendingOnly: true,
                                      }).length
                                    : 0;
                                  return (
                                    <option key={d.id} value={d.dcMemo}>
                                      মন্ত্রণালয়: {toBnDigits(d.ministryMemo)}
                                      {minRec?.grain ? ` [${minRec.grain}]` : ''} · {dcStageLabel}: {toBnDigits(d.dcMemo)} (অবশিষ্ট: {formatBnQty(u.remaining, minRec?.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined)} মে.টন
                                      {meta.supportsProjects ? ` · ${toBnDigits(pendingCnt)}টি পেন্ডিং` : ''})
                                    </option>
                                  );
                                })
                              : catMinistryList.map((m) => {
                                  const u = getMinistryUsage(selectedCategory, m.memoNo);
                                  return (
                                    <option key={m.id} value={m.memoNo}>
                                      স্মারক: {toBnDigits(m.memoNo)} · [{m.grain}] · {formatBnDate(m.memoDate)} (অবশিষ্ট: {formatBnQty(u.remaining, m.grain === 'কার্নেল' || selectedCategory === 'কার্নেল' ? 'কার্নেল' : undefined)} মে.টন)
                                    </option>
                                  );
                                })}
                          </select>
                        </div>

                        <div className="md:col-span-6 grid grid-cols-2 gap-2 tabular-nums">
                          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2">
                            <div className="text-[11px] font-bold text-slate-500">মোট বরাদ্দ</div>
                            <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                              {formatBnQty(upstreamForSub.total, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                            </div>
                          </div>
                          <div className="rounded-xl border border-rose-200 bg-white px-3 py-2">
                            <div className="text-[11px] font-bold text-slate-500">বর্তমান অবশিষ্ট</div>
                            <div
                              className={`text-sm font-extrabold mt-0.5 ${
                                upstreamForSub.remaining > qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined)
                                  ? 'text-[#E2136E]'
                                  : 'text-slate-400'
                              }`}
                            >
                              {formatBnQty(upstreamForSub.remaining, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                            </div>
                          </div>
                        </div>
                      </div>

                      {subSourceMemo && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
                          {meta.requiresDC && selectedDcSourceRecord ? (
                            <>
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <span>
                                  মন্ত্রণালয়ের স্মারক:{' '}
                                  <strong className="text-slate-900">
                                    {toBnDigits(selectedDcSourceRecord.ministryMemo)}
                                  </strong>
                                  {selectedMinSourceRecord?.memoDate
                                    ? ` (${formatBnDate(selectedMinSourceRecord.memoDate)})`
                                    : ''}
                                </span>
                                {renderLetterLink(
                                  'ministry',
                                  selectedCategory,
                                  selectedDcSourceRecord.ministryMemo,
                                  selectedMinSourceRecord?.scannedLetterId
                                )}
                              </span>
                              <span className="text-slate-300">|</span>
                              <span className="inline-flex flex-wrap items-center gap-1.5">
                                <span>
                                  {dcStageLabel} স্মারক:{' '}
                                  <strong className="text-slate-900">
                                    {toBnDigits(selectedDcSourceRecord.dcMemo)}
                                  </strong>
                                  {selectedDcSourceRecord.dcMemoDate
                                    ? ` (${formatBnDate(selectedDcSourceRecord.dcMemoDate)})`
                                    : ''}
                                </span>
                                {renderLetterLink(
                                  'dc',
                                  selectedCategory,
                                  selectedDcSourceRecord.dcMemo,
                                  selectedDcSourceRecord.scannedLetterId
                                )}
                              </span>
                            </>
                          ) : selectedMinSourceRecord ? (
                            <span className="inline-flex flex-wrap items-center gap-1.5">
                              <span>
                                মন্ত্রণালয়ের স্মারক:{' '}
                                <strong className="text-slate-900">
                                  {toBnDigits(selectedMinSourceRecord.memoNo)}
                                </strong>{' '}
                                ({formatBnDate(selectedMinSourceRecord.memoDate)}) · শস্য:{' '}
                                {selectedMinSourceRecord.grain}
                              </span>
                              {renderLetterLink(
                                'ministry',
                                selectedCategory,
                                selectedMinSourceRecord.memoNo,
                                selectedMinSourceRecord.scannedLetterId
                              )}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* Single-Line Sub-Tab Navigation Strip (এক লাইনে) */}
                    <div className="rounded-2xl border border-slate-200 bg-white px-2.5 py-2">
                      <div
                        role="tablist"
                        aria-label="উপবরাদ্দ ট্যাবসমূহ"
                        className="no-scrollbar flex items-center gap-1.5 overflow-x-auto flex-nowrap"
                      >
                        {subTabDefs.map((tab) => {
                          const isAct = activeSubTab === tab.key;
                          const Icon =
                            tab.key === 'chairman' || tab.key === 'dealer'
                              ? Users
                              : tab.key === 'manual'
                                ? ClipboardPlus
                                : tab.key === 'project'
                                  ? FolderKanban
                                  : ClipboardCheck;
                          return (
                            <button
                              key={tab.key}
                              ref={(el) => {
                                subTabBtnRefs.current[tab.key] = el;
                              }}
                              type="button"
                              role="tab"
                              aria-selected={isAct}
                              onClick={() => scrollToSubTab(tab.key)}
                              className={`min-h-[44px] shrink-0 whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl px-3.5 sm:px-4 py-2 text-xs sm:text-sm font-bold border transition-colors cursor-pointer ${
                                isAct
                                  ? tab.key === 'allocated'
                                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                                    : 'bg-[#E2136E] text-white border-[#E2136E] shadow-xs'
                                  : 'bg-rose-50/50 text-slate-700 border-slate-200 hover:bg-rose-50'
                              }`}
                            >
                              <Icon className="h-4 w-4 shrink-0" />
                              <span>{tab.label}</span>
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[11px] leading-none tabular-nums ${
                                  isAct
                                    ? 'bg-white/20 text-white'
                                    : 'bg-white text-slate-700 border border-slate-200'
                                }`}
                              >
                                {toBnDigits(tab.count)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Horizontally Swipeable Sub-Pages Container */}
                    <div
                      ref={subPagerRef}
                      data-no-pager-drag="true"
                      onScroll={handleSubPagerScroll}
                      onTouchStart={(e) => e.stopPropagation()}
                      onTouchMove={(e) => e.stopPropagation()}
                      onTouchEnd={(e) => e.stopPropagation()}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        if (e.button !== 0 || !subPagerRef.current) return;
                        const target = e.target as HTMLElement | null;
                        if (
                          target?.closest(
                            'input, select, textarea, button, a, label, table, [data-no-pager-drag]'
                          )
                        ) {
                          return;
                        }
                        subDragRef.current = {
                          active: true,
                          startX: e.clientX,
                          startScrollLeft: subPagerRef.current.scrollLeft,
                          moved: false,
                        };
                        setIsDraggingSubPager(true);
                      }}
                      onMouseMove={(e) => {
                        if (!subDragRef.current.active || !subPagerRef.current) return;
                        const dx = e.clientX - subDragRef.current.startX;
                        if (Math.abs(dx) > 6) {
                          subDragRef.current.moved = true;
                        }
                        if (subDragRef.current.moved) {
                          subPagerRef.current.scrollLeft =
                            subDragRef.current.startScrollLeft - dx;
                        }
                      }}
                      onMouseUp={finishSubPagerDrag}
                      onMouseLeave={finishSubPagerDrag}
                      onClickCapture={(e) => {
                        if (subDragRef.current.moved) {
                          const target = e.target as HTMLElement | null;
                          subDragRef.current.moved = false;
                          if (target?.closest('[data-no-pager-drag="true"], button, a')) {
                            return;
                          }
                          e.preventDefault();
                          e.stopPropagation();
                        }
                      }}
                      className={`no-scrollbar flex items-start overflow-x-auto ${
                        isDraggingSubPager
                          ? 'snap-none cursor-grabbing select-none'
                          : 'snap-x snap-mandatory'
                      }`}
                    >
                      {/* DEALER / EP SLIDE (for UCF categories) */}
                      {isDealerOrEpFlow && (
                        <div
                          className={`w-full shrink-0 snap-center snap-always ${
                            activeSubTab === 'dealer' ? '' : 'max-h-[60vh] overflow-hidden opacity-90'
                          }`}
                        >
                          <form
                            onSubmit={handleSaveDealerOrEpBatch}
                            className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
                              <span>ইউসিএফ উপবরাদ্দ এন্ট্রি</span>
                              {renderCompactScanButton('ucf', 'ucf', selectedCategory)}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  ইউসিএফ উপবরাদ্দ স্মারক নং *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={subUnoMemo}
                                  onChange={(e) => setSubUnoMemo(e.target.value)}
                                  placeholder="যেমন: ১৩.০১.০৬৯৪..."
                                  className={`w-full min-h-[42px] rounded-xl border px-3 py-2 focus:outline-none ${
                                    subUnoDupMatch
                                      ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                                      : 'border-slate-300 focus:border-[#E2136E]'
                                  }`}
                                />
                                <DuplicateMemoInlineBanner
                                  match={subUnoDupMatch}
                                  approved={isApprovedDup('ucf', selectedCategory, subUnoMemo)}
                                />
                              </div>
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  উপবরাদ্দ তারিখ *
                                </label>
                                <input
                                  type="date"
                                  required
                                  value={subUnoDate}
                                  onChange={(e) => setSubUnoDate(e.target.value)}
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-700 mb-1">
                                  মন্তব্য (ঐচ্ছিক — রেজিস্টারে দেখাবে)
                                </label>
                                <input
                                  type="text"
                                  value={subComment}
                                  onChange={(e) => setSubComment(e.target.value)}
                                  placeholder="মন্তব্য লিখুন..."
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                              <span>
                                বর্তমান ব্যাচে চাহিদা:{' '}
                                <strong
                                  className={`tabular-nums ${
                                    dealerRequestTotal >
                                    upstreamForSub.remaining +
                                      qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined)
                                      ? 'text-rose-700'
                                      : 'text-slate-900'
                                  }`}
                                >
                                  {formatBnQty(dealerRequestTotal, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                                </strong>
                              </span>

                              <div className="flex flex-wrap items-center gap-2">
                                {!isSubKernel && meta.flowType === 'dealer_oms' && (
                                  <>
                                    <div className="flex items-center gap-1">
                                      <span className="font-bold text-slate-600">এলাকা:</span>
                                      {(['ALL', 'ইউনিয়ন', 'পৌরসভা'] as const).map((area) => (
                                        <button
                                          key={area}
                                          type="button"
                                          onClick={() => setOmsAreaFilter(area)}
                                          className={`rounded px-2 py-1 text-[11px] font-bold border cursor-pointer ${
                                            omsAreaFilter === area
                                              ? 'bg-[#E2136E] text-white border-[#E2136E]'
                                              : 'bg-white text-slate-700 border-slate-300'
                                          }`}
                                        >
                                          {area === 'ALL' ? 'সকল' : area}
                                        </button>
                                      ))}
                                    </div>
                                    {selectedCategory === 'ওএমএস টিসিবি' && (
                                      <div className="flex items-center gap-1">
                                        <span className="font-bold text-slate-600">ডিলার:</span>
                                        {(['ALL', 'ওএমএস', 'খাদ্য বান্ধব'] as const).map((kind) => (
                                          <button
                                            key={kind}
                                            type="button"
                                            onClick={() => setOmsDealerTypeFilter(kind)}
                                            className={`rounded px-2 py-1 text-[11px] font-bold border cursor-pointer ${
                                              omsDealerTypeFilter === kind
                                                ? 'bg-slate-900 text-white border-slate-900'
                                                : 'bg-white text-slate-700 border-slate-300'
                                            }`}
                                          >
                                            {kind === 'ALL' ? 'সকল' : kind}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </>
                                )}
                                {(isSubKernel || meta.flowType === 'dealer_oms' || meta.flowType === 'ep') &&
                                  upstreamForSub.remaining >
                                    qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined) && (
                                    <button
                                      type="button"
                                      onClick={handleEqualDivideDealers}
                                      className="rounded border border-rose-300 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                    >
                                      অবশিষ্ট সমান ভাগ করুন
                                    </button>
                                  )}
                              </div>
                            </div>

                            <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                              {/* Mobile/Tablet Touch Card List with Auto-Expanding Active Cell */}
                              <div className="lg:hidden">
                                {isSubKernel && (
                                  <>
                                    <div className="bg-emerald-50/70 border-b border-emerald-200 px-3 py-2.5 flex items-center justify-between text-xs font-bold text-emerald-950">
                                      <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={
                                            db.millers.length > 0 &&
                                            db.millers.every((m) => dealerBatchState[m.id]?.selected)
                                          }
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setDealerBatchState((prev) => {
                                              const next = { ...prev };
                                              for (const m of db.millers) {
                                                const cur = next[m.id] || {
                                                  selected: checked,
                                                  cards: 0,
                                                  unused: 0,
                                                  qty: '0.000',
                                                };
                                                next[m.id] = { ...cur, selected: checked };
                                              }
                                              return next;
                                            });
                                          }}
                                          className="h-4 w-4 accent-[#E2136E]"
                                        />
                                        <span>সব মিলার নির্বাচন ({formatBnInt(db.millers.length)} জন)</span>
                                      </label>
                                    </div>
                                    {db.millers.length === 0 ? (
                                      <div className="py-6 text-center text-xs text-slate-500 px-3">
                                        কোনো মিলার পাওয়া যায়নি। সেটিংস → মাস্টার ডাটা → মিলার (কার্নেল) থেকে মিলার যোগ করুন।
                                      </div>
                                    ) : (
                                      <div className="divide-y divide-slate-200">
                                        {db.millers.map((m) => {
                                          const st = dealerBatchState[m.id] || {
                                            selected: false,
                                            cards: 0,
                                            unused: 0,
                                            qty: '0.000',
                                          };
                                          const activeRole = millerRoles[m.id] || m.recipientRole || 'mill';
                                          const resolvedName = getMillerRecipientName(m, activeRole);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              resolvedName.trim().toLowerCase()
                                            ) || 0;
                                          const rowActive =
                                            activeDealerCell?.rowId === m.id &&
                                            activeDealerCell?.field === 'qty';

                                          return (
                                            <div
                                              key={m.id}
                                              className={`p-3 space-y-2.5 text-xs tabular-nums transition-colors ${
                                                rowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/60'
                                              }`}
                                            >
                                              <div className="flex items-start justify-between gap-2">
                                                <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                                                  <input
                                                    type="checkbox"
                                                    checked={st.selected}
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [m.id]: { ...st, selected: e.target.checked },
                                                      }))
                                                    }
                                                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#E2136E]"
                                                  />
                                                  <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 text-sm break-words">
                                                      {resolvedName}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 break-words">
                                                      {m.millName ? `মিল: ${m.millName}` : ''}
                                                      {m.unionName ? ` · ${m.unionName}` : ''}
                                                      {m.address ? ` (${m.address})` : ''}
                                                    </div>
                                                    {prevAlloc > 0 && (
                                                      <div className="text-[10.5px] font-semibold text-emerald-700">
                                                        এই স্মারকে পূর্বে বরাদ্দ: {formatBnQty(prevAlloc, 'কার্নেল')} মে.টন
                                                      </div>
                                                    )}
                                                  </div>
                                                </label>
                                                <div className="text-right shrink-0 text-[11px] font-bold text-emerald-800">
                                                  ০.০০ (কার্নেল)
                                                </div>
                                              </div>

                                              <div>
                                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                                  ডিও প্রাপকের নাম (মিল / মিলার / মালিক / প্রতিনিধি)
                                                </label>
                                                <select
                                                  value={activeRole}
                                                  onChange={(e) =>
                                                    setMillerRoles((prev) => ({
                                                      ...prev,
                                                      [m.id]: e.target.value as MillerRecipientRole,
                                                    }))
                                                  }
                                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold"
                                                >
                                                  <option value="mill">মিলের নাম: {m.millName || m.millerName}</option>
                                                  <option value="miller">মিলারের নাম: {m.millerName || m.millName}</option>
                                                  {m.ownerName && <option value="owner">মিল মালিক: {m.ownerName}</option>}
                                                  {m.representativeName && (
                                                    <option value="representative">প্রতিনিধি: {m.representativeName}</option>
                                                  )}
                                                </select>
                                              </div>

                                              <div>
                                                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                                  কার্নেল বরাদ্দ (মে.টন)
                                                </label>
                                                <input
                                                  type="number"
                                                  step="0.000001"
                                                  value={st.qty}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: m.id, field: 'qty' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === m.id ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [m.id]: {
                                                        ...st,
                                                        selected: true,
                                                        qty: e.target.value,
                                                      },
                                                    }))
                                                  }
                                                  className={`w-full rounded-lg text-right transition-all duration-150 focus:outline-none ${
                                                    rowActive
                                                      ? 'min-h-[54px] px-3.5 py-2.5 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm text-[#E2136E]'
                                                      : 'min-h-[46px] px-3 py-2 text-base font-bold border border-slate-300 bg-white text-slate-900'
                                                  }`}
                                                />
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </>
                                )}
                                {!isSubKernel && meta.flowType === 'dealer_food' && (
                                  <>
                                    <div className="bg-slate-50 border-b border-slate-200 px-3 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700">
                                      <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={
                                            db.foodDealers.length > 0 &&
                                            db.foodDealers.every(
                                              (d) => dealerBatchState[d.id]?.selected
                                            )
                                          }
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setDealerBatchState((prev) => {
                                              const next = { ...prev };
                                              for (const d of db.foodDealers) {
                                                const cur = next[d.id] || {
                                                  selected: checked,
                                                  cards: d.cardCount,
                                                  unused: 0,
                                                  qty: round3(d.cardCount * 0.03).toFixed(3),
                                                };
                                                next[d.id] = { ...cur, selected: checked };
                                              }
                                              return next;
                                            });
                                          }}
                                          className="h-4 w-4 accent-[#E2136E]"
                                        />
                                        <span>সব ডিলার নির্বাচন ({formatBnInt(db.foodDealers.length)} জন)</span>
                                      </label>
                                    </div>
                                    {db.foodDealers.length === 0 ? (
                                      <div className="py-6 text-center text-xs text-slate-500 px-3">
                                        কোনো খাদ্য বান্ধব ডিলার পাওয়া যায়নি। সেটিংস থেকে ডিলার তালিকা যোগ করুন।
                                      </div>
                                    ) : (
                                      <div className="divide-y divide-slate-200">
                                        {db.foodDealers.map((d) => {
                                          const st = dealerBatchState[d.id] || {
                                            selected: true,
                                            cards: d.cardCount,
                                            unused: 0,
                                            qty: (d.cardCount * 0.03).toFixed(3),
                                          };
                                          const q = parseNum(st.qty);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              d.dealerName.trim().toLowerCase()
                                            ) || 0;
                                          const rowActive = activeDealerCell?.rowId === d.id;
                                          const cardsActive =
                                            rowActive && activeDealerCell?.field === 'cards';
                                          const unusedActive =
                                            rowActive && activeDealerCell?.field === 'unused';
                                          const qtyActive =
                                            rowActive && activeDealerCell?.field === 'qty';

                                          return (
                                            <div
                                              key={d.id}
                                              className={`p-3 space-y-2.5 text-xs tabular-nums transition-colors ${
                                                rowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/70 opacity-65'
                                              }`}
                                            >
                                              <div className="flex items-start justify-between gap-2">
                                                <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                                                  <input
                                                    type="checkbox"
                                                    checked={st.selected}
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.id]: { ...st, selected: e.target.checked },
                                                      }))
                                                    }
                                                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#E2136E]"
                                                  />
                                                  <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 text-sm break-words">
                                                      {d.dealerName}
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 break-words">
                                                      {d.unionName} · {d.salesCenter}
                                                      {prevAlloc > 0
                                                        ? ` · পূর্বে বরাদ্দ: ${formatBnQty(prevAlloc)} মে.টন`
                                                        : ''}
                                                    </div>
                                                  </div>
                                                </label>
                                                <div className="text-right shrink-0 text-[11px] leading-snug">
                                                  <div className="font-bold text-slate-800">
                                                    মোট: {isSubKernel ? '০.০০' : formatBnMoney(q * catRate.unitPrice)} ৳
                                                  </div>
                                                  <div className="text-slate-600">
                                                    আয়কর: {isSubKernel ? '০.০০' : formatBnMoney(q * catRate.taxRate)} ৳
                                                  </div>
                                                </div>
                                              </div>

                                              <div className="grid grid-cols-2 gap-2.5">
                                                <div className={cardsActive ? 'col-span-2' : ''}>
                                                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                                    কার্ড সংখ্যা
                                                  </label>
                                                  <input
                                                    type="number"
                                                    value={st.cards}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.id, field: 'cards' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.id && cur.field === 'cards'
                                                          ? null
                                                          : cur
                                                      )
                                                    }
                                                    onChange={(e) => {
                                                      const c = Math.max(
                                                        0,
                                                        Number(e.target.value) || 0
                                                      );
                                                      const nextQty = round3(
                                                        Math.max(0, c - st.unused) * 0.03
                                                      );
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.id]: {
                                                          ...st,
                                                          cards: c,
                                                          qty: nextQty.toFixed(3),
                                                        },
                                                      }));
                                                    }}
                                                    className={`w-full rounded-lg text-center transition-all duration-150 focus:outline-none ${
                                                      cardsActive
                                                        ? 'min-h-[54px] px-3 py-2.5 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm'
                                                        : 'min-h-[46px] px-3 py-2 text-base font-bold border border-slate-300 bg-white'
                                                    }`}
                                                  />
                                                </div>

                                                <div className={unusedActive ? 'col-span-2' : ''}>
                                                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                                    অবিক্রিত / অবশিষ্ট
                                                  </label>
                                                  <input
                                                    type="number"
                                                    value={st.unused}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.id, field: 'unused' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.id && cur.field === 'unused'
                                                          ? null
                                                          : cur
                                                      )
                                                    }
                                                    onChange={(e) => {
                                                      const u = Math.max(
                                                        0,
                                                        Number(e.target.value) || 0
                                                      );
                                                      const nextQty = round3(
                                                        Math.max(0, st.cards - u) * 0.03
                                                      );
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.id]: {
                                                          ...st,
                                                          unused: u,
                                                          qty: nextQty.toFixed(3),
                                                        },
                                                      }));
                                                    }}
                                                    className={`w-full rounded-lg text-center text-amber-800 transition-all duration-150 focus:outline-none ${
                                                      unusedActive
                                                        ? 'min-h-[54px] px-3 py-2.5 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm'
                                                        : 'min-h-[46px] px-3 py-2 text-base font-bold border border-slate-300 bg-white'
                                                    }`}
                                                  />
                                                </div>

                                                <div className="col-span-2">
                                                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                                    পরিমাণ (মে.টন)
                                                  </label>
                                                  <input
                                                    type="number"
                                                    step="0.001"
                                                    value={st.qty}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.id, field: 'qty' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.id && cur.field === 'qty'
                                                          ? null
                                                          : cur
                                                      )
                                                    }
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.id]: { ...st, qty: e.target.value },
                                                      }))
                                                    }
                                                    className={`w-full rounded-lg text-right transition-all duration-150 focus:outline-none ${
                                                      qtyActive
                                                        ? 'min-h-[54px] px-3.5 py-2.5 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm text-[#E2136E]'
                                                        : 'min-h-[46px] px-3 py-2 text-base font-bold border border-slate-300 bg-white text-slate-900'
                                                    }`}
                                                  />
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </>
                                )}

                                {!isSubKernel && meta.flowType === 'dealer_oms' && (
                                  <>
                                    <div className="bg-slate-50 border-b border-slate-200 px-3 py-2.5 flex items-center justify-between text-xs font-bold text-slate-700">
                                      <label className="inline-flex items-center gap-2 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={
                                            filteredOmsDealers.length > 0 &&
                                            filteredOmsDealers.every(
                                              (d) => dealerBatchState[d.key]?.selected
                                            )
                                          }
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setDealerBatchState((prev) => {
                                              const next = { ...prev };
                                              for (const d of filteredOmsDealers) {
                                                const cur = next[d.key] || {
                                                  selected: checked,
                                                  cards: 0,
                                                  unused: 0,
                                                  qty: '1.000',
                                                };
                                                next[d.key] = { ...cur, selected: checked };
                                              }
                                              return next;
                                            });
                                          }}
                                          className="h-4 w-4 accent-[#E2136E]"
                                        />
                                        <span>সব ডিলার নির্বাচন ({formatBnInt(filteredOmsDealers.length)} জন)</span>
                                      </label>
                                    </div>
                                    {filteredOmsDealers.length === 0 ? (
                                      <div className="py-6 text-center text-xs text-slate-500 px-3">
                                        কোনো ডিলার পাওয়া যায়নি। সেটিংস থেকে ডিলার তালিকা যোগ করুন।
                                      </div>
                                    ) : (
                                      <div className="divide-y divide-slate-200">
                                        {filteredOmsDealers.map((d) => {
                                          const isTcbCat = selectedCategory === 'ওএমএস টিসিবি';
                                          const defaultCards = isTcbCat ? d.tcbCardCount : d.cardCount;
                                          const st = dealerBatchState[d.key] || {
                                            selected: false,
                                            cards: defaultCards,
                                            unused: 0,
                                            qty: isTcbCat
                                              ? round3(d.tcbCardCount * 0.005).toFixed(3)
                                              : '1.000',
                                            openingStockMt: '',
                                          };
                                          const q = parseNum(st.qty);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              d.dealerName.trim().toLowerCase()
                                            ) || 0;
                                          const rowActive =
                                            activeDealerCell?.rowId === d.key &&
                                            activeDealerCell?.field === 'qty';

                                          return (
                                            <div
                                              key={d.key}
                                              className={`p-3 space-y-2 text-xs tabular-nums transition-colors ${
                                                rowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/50'
                                              }`}
                                            >
                                              <div className="flex items-start justify-between gap-2">
                                                <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                                                  <input
                                                    type="checkbox"
                                                    checked={st.selected}
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.key]: { ...st, selected: e.target.checked },
                                                      }))
                                                    }
                                                    className="mt-0.5 h-5 w-5 shrink-0 accent-[#E2136E]"
                                                  />
                                                  <div className="min-w-0">
                                                    <div className="font-bold text-slate-900 text-sm break-words">
                                                      {d.dealerName}{' '}
                                                      <span className="font-normal text-xs text-slate-500">
                                                        ({d.salesCenter})
                                                      </span>
                                                    </div>
                                                    <div className="text-[11px] text-slate-500 break-words">
                                                      {d.areaType} —{' '}
                                                      {d.areaType === 'পৌরসভা'
                                                        ? d.municipality
                                                        : d.unionName}
                                                      {selectedCategory === 'ওএমএস টিসিবি' && (
                                                        <span
                                                          className={`ml-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                                            d.dealerKind === 'খাদ্য বান্ধব'
                                                              ? 'bg-rose-50 text-[#E2136E] border border-rose-200'
                                                              : 'bg-sky-50 text-sky-700 border border-sky-200'
                                                          }`}
                                                        >
                                                          {d.dealerKind}
                                                        </span>
                                                      )}
                                                    </div>
                                                    {prevAlloc > 0 && (
                                                      <div className="text-[10.5px] font-semibold text-emerald-700">
                                                        এই স্মারকে পূর্বে বরাদ্দ: {formatBnQty(prevAlloc)} মে.টন
                                                      </div>
                                                    )}
                                                  </div>
                                                </label>
                                                <div className="text-right shrink-0 text-[11px] leading-snug">
                                                  <div className="font-bold text-slate-800">
                                                    মোট: {isSubKernel ? '০.০০' : formatBnMoney(q * catRate.unitPrice)} ৳
                                                  </div>
                                                  {catRate.taxRate > 0 && (
                                                    <div className="text-slate-600">
                                                      আয়কর: {isSubKernel ? '০.০০' : formatBnMoney(q * catRate.taxRate)} ৳
                                                    </div>
                                                  )}
                                                </div>
                                              </div>

                                              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                                <div>
                                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                                    {selectedCategory === 'ওএমএস টিসিবি' ? 'টিসিবি কার্ড' : 'মূল কার্ড সংখ্যা'}
                                                  </label>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    value={st.cards}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.key, field: 'cards' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.key ? null : cur
                                                      )
                                                    }
                                                    onChange={(e) => {
                                                      const cards = Math.max(0, parseNum(e.target.value));
                                                      const effQty =
                                                        selectedCategory === 'ওএমএস টিসিবি'
                                                          ? round3(Math.max(0, cards - st.unused) * 0.005).toFixed(3)
                                                          : st.qty;
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.key]: {
                                                          ...st,
                                                          selected: cards > 0 ? true : st.selected,
                                                          cards,
                                                          qty: effQty,
                                                        },
                                                      }));
                                                    }}
                                                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-slate-900"
                                                  />
                                                </div>
                                                <div>
                                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                                    অবশিষ্ট কার্ড (বিক্রয় শেষে)
                                                  </label>
                                                  <input
                                                    type="number"
                                                    min={0}
                                                    value={st.unused}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.key, field: 'unused' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.key ? null : cur
                                                      )
                                                    }
                                                    onChange={(e) => {
                                                      const unused = Math.max(0, parseNum(e.target.value));
                                                      const autoOpen =
                                                        unused > 0 ? round3(unused * 0.005).toFixed(3) : '0.000';
                                                      const effQty =
                                                        selectedCategory === 'ওএমএস টিসিবি'
                                                          ? round3(Math.max(0, st.cards - unused) * 0.005).toFixed(3)
                                                          : st.qty;
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.key]: {
                                                          ...st,
                                                          unused,
                                                          openingStockMt: autoOpen,
                                                          qty: effQty,
                                                        },
                                                      }));
                                                    }}
                                                    className="w-full min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-amber-800"
                                                  />
                                                </div>
                                                <div>
                                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                                    প্রারম্ভিক মজুদ (মে.টন)
                                                  </label>
                                                  <input
                                                    type="number"
                                                    step="0.001"
                                                    min="0"
                                                    value={
                                                      st.openingStockMt !== undefined && st.openingStockMt !== ''
                                                        ? st.openingStockMt
                                                        : st.unused > 0
                                                          ? round3(st.unused * 0.005).toFixed(3)
                                                          : ''
                                                    }
                                                    placeholder="০.০০০"
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.key, field: 'opening' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.key ? null : cur
                                                      )
                                                    }
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.key]: {
                                                          ...st,
                                                          openingStockMt: e.target.value,
                                                        },
                                                      }))
                                                    }
                                                    className="w-full min-h-[44px] px-2.5 py-1.5 text-sm font-bold rounded-lg border border-slate-300 bg-white text-right text-slate-900"
                                                  />
                                                </div>
                                                <div>
                                                  <label className="block text-[10.5px] font-bold text-slate-600 mb-1">
                                                    বরাদ্দ (মে.টন)
                                                  </label>
                                                  <input
                                                    type="number"
                                                    step="0.001"
                                                    value={st.qty}
                                                    onFocus={() =>
                                                      setActiveDealerCell({ rowId: d.key, field: 'qty' })
                                                    }
                                                    onBlur={() =>
                                                      setActiveDealerCell((cur) =>
                                                        cur?.rowId === d.key ? null : cur
                                                      )
                                                    }
                                                    onChange={(e) =>
                                                      setDealerBatchState((prev) => ({
                                                        ...prev,
                                                        [d.key]: {
                                                          ...st,
                                                          selected: true,
                                                          qty: e.target.value,
                                                        },
                                                      }))
                                                    }
                                                    className={`w-full rounded-lg text-right transition-all duration-150 focus:outline-none ${
                                                      rowActive
                                                        ? 'min-h-[54px] px-3 py-2 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm text-[#E2136E]'
                                                        : 'min-h-[44px] px-2.5 py-1.5 text-sm font-bold border border-slate-300 bg-white text-slate-900'
                                                    }`}
                                                  />
                                                </div>
                                              </div>
                                            </div>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </>
                                )}

                                {!isSubKernel && meta.flowType === 'ep' && (
                                  <div className="divide-y divide-slate-200">
                                    {db.fireServices.map((f) => {
                                      const st = dealerBatchState[f.id] || {
                                        selected: true,
                                        cards: 0,
                                        unused: 0,
                                        qty: '1.000',
                                      };
                                      const rate =
                                        selectedCategory === 'ইপি গম'
                                          ? f.wheatRate || catRate.unitPrice
                                          : f.riceRate || catRate.unitPrice;
                                      const rowActive =
                                        activeDealerCell?.rowId === f.id &&
                                        activeDealerCell?.field === 'qty';

                                      return (
                                        <div
                                          key={f.id}
                                          className={`p-3 space-y-2 text-xs tabular-nums transition-colors ${
                                            rowActive ? 'bg-rose-50/40' : 'bg-white'
                                          }`}
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <label className="flex items-start gap-2.5 min-w-0 cursor-pointer">
                                              <input
                                                type="checkbox"
                                                checked={st.selected}
                                                onChange={(e) =>
                                                  setDealerBatchState((prev) => ({
                                                    ...prev,
                                                    [f.id]: { ...st, selected: e.target.checked },
                                                  }))
                                                }
                                                className="mt-0.5 h-5 w-5 shrink-0 accent-[#E2136E]"
                                              />
                                              <div className="min-w-0">
                                                <div className="font-bold text-slate-900 text-sm break-words">
                                                  {f.officeName}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                  {f.divisionName} · দর: {formatBnMoney(rate)} ৳
                                                </div>
                                              </div>
                                            </label>
                                            <div className="text-right font-bold text-slate-800 shrink-0">
                                              {isSubKernel
                                                ? '০.০০ (কার্নেল)'
                                                : `${formatBnMoney(parseNum(st.qty) * rate)} ৳`}
                                            </div>
                                          </div>

                                          <div>
                                            <label className="block text-[11px] font-bold text-slate-600 mb-1">
                                              পরিমাণ (মে.টন)
                                            </label>
                                            <input
                                              type="number"
                                              step="0.001"
                                              value={st.qty}
                                              onFocus={() =>
                                                setActiveDealerCell({ rowId: f.id, field: 'qty' })
                                              }
                                              onBlur={() =>
                                                setActiveDealerCell((cur) =>
                                                  cur?.rowId === f.id ? null : cur
                                                )
                                              }
                                              onChange={(e) =>
                                                setDealerBatchState((prev) => ({
                                                  ...prev,
                                                  [f.id]: {
                                                    ...st,
                                                    selected: true,
                                                    qty: e.target.value,
                                                  },
                                                }))
                                              }
                                              className={`w-full rounded-lg text-right transition-all duration-150 focus:outline-none ${
                                                rowActive
                                                  ? 'min-h-[54px] px-3.5 py-2.5 text-lg font-extrabold border-2 border-[#E2136E] bg-white ring-4 ring-[#E2136E]/15 shadow-sm text-[#E2136E]'
                                                  : 'min-h-[46px] px-3 py-2 text-base font-bold border border-slate-300 bg-white text-slate-900'
                                              }`}
                                            />
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {/* Desktop Wide Table with Auto-Enlarging Cells on Focus */}
                              <div className="hidden lg:block overflow-x-auto">
                                {isSubKernel && (
                                  <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                      <tr className="bg-emerald-50 border-b border-emerald-200 text-emerald-950 font-bold">
                                        <th className="py-2.5 px-2.5 text-center w-14">
                                          <label className="inline-flex items-center gap-1 cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={
                                                db.millers.length > 0 &&
                                                db.millers.every((m) => dealerBatchState[m.id]?.selected)
                                              }
                                              onChange={(e) => {
                                                const checked = e.target.checked;
                                                setDealerBatchState((prev) => {
                                                  const next = { ...prev };
                                                  for (const m of db.millers) {
                                                    const cur = next[m.id] || {
                                                      selected: checked,
                                                      cards: 0,
                                                      unused: 0,
                                                      qty: '0.000',
                                                    };
                                                    next[m.id] = { ...cur, selected: checked };
                                                  }
                                                  return next;
                                                });
                                              }}
                                            />
                                            <span>সব</span>
                                          </label>
                                        </th>
                                        <th className="py-2.5 px-2.5 text-left">মিল ও ঠিকানা</th>
                                        <th className="py-2.5 px-2.5 text-left">ডিও প্রাপকের নাম নির্বাচন</th>
                                        <th className="py-2.5 px-2.5 text-right min-w-[150px] w-44">পরিমাণ (মে.টন)</th>
                                        <th className="py-2.5 px-2.5 text-right">মোট টাকা</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {db.millers.length === 0 ? (
                                        <tr>
                                          <td colSpan={5} className="py-6 text-center text-slate-500">
                                            কোনো মিলার পাওয়া যায়নি। সেটিংস → মাস্টার ডাটা → মিলার (কার্নেল) থেকে মিলার যোগ করুন।
                                          </td>
                                        </tr>
                                      ) : (
                                        db.millers.map((m) => {
                                          const st = dealerBatchState[m.id] || {
                                            selected: false,
                                            cards: 0,
                                            unused: 0,
                                            qty: '0.000',
                                          };
                                          const activeRole = millerRoles[m.id] || m.recipientRole || 'mill';
                                          const resolvedName = getMillerRecipientName(m, activeRole);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              resolvedName.trim().toLowerCase()
                                            ) || 0;
                                          const isRowActive = activeDealerCell?.rowId === m.id;
                                          return (
                                            <tr
                                              key={m.id}
                                              className={
                                                isRowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/60'
                                              }
                                            >
                                              <td className="py-2 px-2.5 text-center">
                                                <input
                                                  type="checkbox"
                                                  checked={st.selected}
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [m.id]: { ...st, selected: e.target.checked },
                                                    }))
                                                  }
                                                />
                                              </td>
                                              <td className="py-2 px-2.5">
                                                <div className="font-bold text-slate-900">
                                                  {m.millName || m.millerName}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                  {m.unionName || '—'}
                                                  {m.address ? ` · ${m.address}` : ''}
                                                  {m.mobile ? ` · ${toBnDigits(m.mobile)}` : ''}
                                                </div>
                                                {prevAlloc > 0 && (
                                                  <div className="text-[10.5px] font-semibold text-emerald-700">
                                                    এই স্মারকে পূর্বে বরাদ্দ: {formatBnQty(prevAlloc, 'কার্নেল')} মে.টন
                                                  </div>
                                                )}
                                              </td>
                                              <td className="py-2 px-2.5">
                                                <select
                                                  value={activeRole}
                                                  onChange={(e) =>
                                                    setMillerRoles((prev) => ({
                                                      ...prev,
                                                      [m.id]: e.target.value as MillerRecipientRole,
                                                    }))
                                                  }
                                                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-900"
                                                >
                                                  <option value="mill">মিলের নাম: {m.millName || m.millerName}</option>
                                                  <option value="miller">মিলারের নাম: {m.millerName || m.millName}</option>
                                                  {m.ownerName && <option value="owner">মিল মালিক: {m.ownerName}</option>}
                                                  {m.representativeName && (
                                                    <option value="representative">প্রতিনিধি: {m.representativeName}</option>
                                                  )}
                                                </select>
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  step="0.000001"
                                                  value={st.qty}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: m.id, field: 'qty' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === m.id ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [m.id]: {
                                                        ...st,
                                                        selected: true,
                                                        qty: e.target.value,
                                                      },
                                                    }))
                                                  }
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[152px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                                />
                                              </td>
                                              <td className="py-2 px-2.5 text-right font-semibold text-emerald-800">
                                                ০.০০ (কার্নেল)
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                )}
                                {!isSubKernel && meta.flowType === 'dealer_food' && (
                                  <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                                        <th className="py-2.5 px-2.5 text-center w-14">
                                          <label className="inline-flex items-center gap-1 cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={
                                                db.foodDealers.length > 0 &&
                                                db.foodDealers.every(
                                                  (d) => dealerBatchState[d.id]?.selected
                                                )
                                              }
                                              onChange={(e) => {
                                                const checked = e.target.checked;
                                                setDealerBatchState((prev) => {
                                                  const next = { ...prev };
                                                  for (const d of db.foodDealers) {
                                                    const cur = next[d.id] || {
                                                      selected: checked,
                                                      cards: d.cardCount,
                                                      unused: 0,
                                                      qty: round3(d.cardCount * 0.03).toFixed(3),
                                                    };
                                                    next[d.id] = { ...cur, selected: checked };
                                                  }
                                                  return next;
                                                });
                                              }}
                                            />
                                            <span>সব</span>
                                          </label>
                                        </th>
                                        <th className="py-2.5 px-2.5 text-left">ইউনিয়ন</th>
                                        <th className="py-2.5 px-2.5 text-left">ডিলার ও বিক্রয় কেন্দ্র</th>
                                        <th className="py-2.5 px-2.5 text-center min-w-[120px] w-32">কার্ড সংখ্যা</th>
                                        <th className="py-2.5 px-2.5 text-center min-w-[120px] w-32">অবিক্রিত / অবশিষ্ট</th>
                                        <th className="py-2.5 px-2.5 text-right min-w-[140px] w-36">পরিমাণ (মে.টন)</th>
                                        <th className="py-2.5 px-2.5 text-right">মোট টাকা</th>
                                        <th className="py-2.5 px-2.5 text-right">আয়কর</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {db.foodDealers.length === 0 ? (
                                        <tr>
                                          <td colSpan={8} className="py-6 text-center text-slate-500">
                                            কোনো খাদ্য বান্ধব ডিলার পাওয়া যায়নি। সেটিংস থেকে ডিলার তালিকা যোগ করুন।
                                          </td>
                                        </tr>
                                      ) : (
                                        db.foodDealers.map((d) => {
                                          const st = dealerBatchState[d.id] || {
                                            selected: true,
                                            cards: d.cardCount,
                                            unused: 0,
                                            qty: (d.cardCount * 0.03).toFixed(3),
                                          };
                                          const q = parseNum(st.qty);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              d.dealerName.trim().toLowerCase()
                                            ) || 0;
                                          const isRowActive = activeDealerCell?.rowId === d.id;
                                          return (
                                            <tr
                                              key={d.id}
                                              className={
                                                isRowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/70 opacity-60'
                                              }
                                            >
                                              <td className="py-2 px-2.5 text-center">
                                                <input
                                                  type="checkbox"
                                                  checked={st.selected}
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.id]: { ...st, selected: e.target.checked },
                                                    }))
                                                  }
                                                />
                                              </td>
                                              <td className="py-2 px-2.5">{d.unionName}</td>
                                              <td className="py-2 px-2.5">
                                                <div className="font-bold text-slate-900">
                                                  {d.dealerName}
                                                </div>
                                                <div className="text-[11px] text-slate-500">
                                                  {d.salesCenter}
                                                  {prevAlloc > 0
                                                    ? ` · পূর্বে বরাদ্দ: ${formatBnQty(prevAlloc)} মে.টন`
                                                    : ''}
                                                </div>
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  value={st.cards}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.id, field: 'cards' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.id && cur.field === 'cards'
                                                        ? null
                                                        : cur
                                                    )
                                                  }
                                                  onChange={(e) => {
                                                    const c = Math.max(
                                                      0,
                                                      Number(e.target.value) || 0
                                                    );
                                                    const nextQty = round3(
                                                      Math.max(0, c - st.unused) * 0.03
                                                    );
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.id]: {
                                                        ...st,
                                                        cards: c,
                                                        qty: nextQty.toFixed(3),
                                                      },
                                                    }));
                                                  }}
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[148px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                                />
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  value={st.unused}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.id, field: 'unused' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.id && cur.field === 'unused'
                                                        ? null
                                                        : cur
                                                    )
                                                  }
                                                  onChange={(e) => {
                                                    const u = Math.max(
                                                      0,
                                                      Number(e.target.value) || 0
                                                    );
                                                    const nextQty = round3(
                                                      Math.max(0, st.cards - u) * 0.03
                                                    );
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.id]: {
                                                        ...st,
                                                        unused: u,
                                                        qty: nextQty.toFixed(3),
                                                      },
                                                    }));
                                                  }}
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center text-sm font-bold text-amber-800 transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[148px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                                />
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  step="0.001"
                                                  value={st.qty}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.id, field: 'qty' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.id && cur.field === 'qty'
                                                        ? null
                                                        : cur
                                                    )
                                                  }
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.id]: { ...st, qty: e.target.value },
                                                    }))
                                                  }
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[152px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                                />
                                              </td>
                                              <td className="py-2 px-2.5 text-right">
                                                {isSubKernel ? '০.০০ (কার্নেল)' : formatBnMoney(q * catRate.unitPrice)}
                                              </td>
                                              <td className="py-2 px-2.5 text-right">
                                                {isSubKernel ? '০.০০ (কার্নেল)' : formatBnMoney(q * catRate.taxRate)}
                                              </td>
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                )}

                                {!isSubKernel && meta.flowType === 'dealer_oms' && (
                                  <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                                        <th className="py-2.5 px-2.5 text-center w-14">
                                          <label className="inline-flex items-center gap-1 cursor-pointer">
                                            <input
                                              type="checkbox"
                                              checked={
                                                filteredOmsDealers.length > 0 &&
                                                filteredOmsDealers.every(
                                                  (d) => dealerBatchState[d.key]?.selected
                                                )
                                              }
                                              onChange={(e) => {
                                                const checked = e.target.checked;
                                                setDealerBatchState((prev) => {
                                                  const next = { ...prev };
                                                  for (const d of filteredOmsDealers) {
                                                    const cur = next[d.key] || {
                                                      selected: checked,
                                                      cards: selectedCategory === 'ওএমএস টিসিবি' ? d.tcbCardCount : d.cardCount,
                                                      unused: 0,
                                                      qty:
                                                        selectedCategory === 'ওএমএস টিসিবি'
                                                          ? round3(d.tcbCardCount * 0.005).toFixed(3)
                                                          : '1.000',
                                                      openingStockMt: '',
                                                    };
                                                    next[d.key] = { ...cur, selected: checked };
                                                  }
                                                  return next;
                                                });
                                              }}
                                            />
                                            <span>সব</span>
                                          </label>
                                        </th>
                                        <th className="py-2.5 px-2.5 text-left">এলাকা ও ইউনিয়ন/পৌরসভা</th>
                                        <th className="py-2.5 px-2.5 text-left">ডিলারের নাম ও কেন্দ্র</th>
                                        <th className="py-2.5 px-2.5 text-center min-w-[96px] w-24">
                                          {selectedCategory === 'ওএমএস টিসিবি' ? 'টিসিবি কার্ড' : 'কার্ড সংখ্যা'}
                                        </th>
                                        <th className="py-2.5 px-2.5 text-center min-w-[96px] w-24">
                                          অবশিষ্ট কার্ড
                                        </th>
                                        <th className="py-2.5 px-2.5 text-right min-w-[115px] w-32">
                                          প্রারম্ভিক মজুদ (মে.টন)
                                        </th>
                                        <th className="py-2.5 px-2.5 text-right min-w-[130px] w-36">বরাদ্দ (মে.টন)</th>
                                        <th className="py-2.5 px-2.5 text-right">মোট টাকা</th>
                                        {catRate.taxRate > 0 && (
                                          <th className="py-2.5 px-2.5 text-right">আয়কর</th>
                                        )}
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {filteredOmsDealers.length === 0 ? (
                                        <tr>
                                          <td
                                            colSpan={8 + (catRate.taxRate > 0 ? 1 : 0)}
                                            className="py-6 text-center text-slate-500"
                                          >
                                            কোনো ডিলার পাওয়া যায়নি। সেটিংস থেকে ডিলার তালিকা যোগ করুন।
                                          </td>
                                        </tr>
                                      ) : (
                                        filteredOmsDealers.map((d) => {
                                          const isTcbCat = selectedCategory === 'ওএমএস টিসিবি';
                                          const st = dealerBatchState[d.key] || {
                                            selected: false,
                                            cards: isTcbCat ? d.tcbCardCount : d.cardCount,
                                            unused: 0,
                                            qty: isTcbCat
                                              ? round3(d.tcbCardCount * 0.005).toFixed(3)
                                              : '1.000',
                                            openingStockMt: '',
                                          };
                                          const q = parseNum(st.qty);
                                          const prevAlloc =
                                            dealerAlreadyAllocatedOnMemo.get(
                                              d.dealerName.trim().toLowerCase()
                                            ) || 0;
                                          const isRowActive = activeDealerCell?.rowId === d.key;
                                          return (
                                            <tr
                                              key={d.key}
                                              className={
                                                isRowActive
                                                  ? 'bg-rose-50/40'
                                                  : st.selected
                                                    ? 'bg-white'
                                                    : 'bg-slate-50/50'
                                              }
                                            >
                                              <td className="py-2 px-2.5 text-center">
                                                <input
                                                  type="checkbox"
                                                  checked={st.selected}
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.key]: { ...st, selected: e.target.checked },
                                                    }))
                                                  }
                                                />
                                              </td>
                                              <td className="py-2 px-2.5">
                                                <div>
                                                  {d.areaType} —{' '}
                                                  {d.areaType === 'পৌরসভা'
                                                    ? d.municipality
                                                    : d.unionName}
                                                </div>
                                                {isTcbCat && (
                                                  <span
                                                    className={`inline-block mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                                      d.dealerKind === 'খাদ্য বান্ধব'
                                                        ? 'bg-rose-50 text-[#E2136E] border border-rose-200'
                                                        : 'bg-sky-50 text-sky-700 border border-sky-200'
                                                    }`}
                                                  >
                                                    {d.dealerKind}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2 px-2.5 font-bold text-slate-900">
                                                <div>
                                                  {d.dealerName}{' '}
                                                  <span className="font-normal text-slate-500">
                                                    ({d.salesCenter})
                                                  </span>
                                                </div>
                                                {prevAlloc > 0 && (
                                                  <div className="text-[10.5px] font-semibold text-emerald-700">
                                                    এই স্মারকে পূর্বে বরাদ্দ:{' '}
                                                    {formatBnQty(prevAlloc)} মে.টন
                                                  </div>
                                                )}
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  min={0}
                                                  value={st.cards}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.key, field: 'cards' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.key ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) => {
                                                    const cards = Math.max(0, parseNum(e.target.value));
                                                    const effQty = isTcbCat
                                                      ? round3(Math.max(0, cards - st.unused) * 0.005).toFixed(3)
                                                      : st.qty;
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.key]: {
                                                        ...st,
                                                        selected: cards > 0 ? true : st.selected,
                                                        cards,
                                                        qty: effQty,
                                                      },
                                                    }));
                                                  }}
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-sm font-bold"
                                                />
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  min={0}
                                                  value={st.unused}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.key, field: 'unused' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.key ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) => {
                                                    const unused = Math.max(0, parseNum(e.target.value));
                                                    const autoOpen =
                                                      unused > 0 ? round3(unused * 0.005).toFixed(3) : '0.000';
                                                    const effQty = isTcbCat
                                                      ? round3(Math.max(0, st.cards - unused) * 0.005).toFixed(3)
                                                      : st.qty;
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.key]: {
                                                        ...st,
                                                        unused,
                                                        openingStockMt: autoOpen,
                                                        qty: effQty,
                                                      },
                                                    }));
                                                  }}
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-center text-sm font-bold text-amber-800"
                                                />
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  step="0.001"
                                                  min="0"
                                                  value={
                                                    st.openingStockMt !== undefined && st.openingStockMt !== ''
                                                      ? st.openingStockMt
                                                      : st.unused > 0
                                                        ? round3(st.unused * 0.005).toFixed(3)
                                                        : ''
                                                  }
                                                  placeholder="০.০০০"
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.key, field: 'opening' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.key ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.key]: {
                                                        ...st,
                                                        openingStockMt: e.target.value,
                                                      },
                                                    }))
                                                  }
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-sm font-bold"
                                                />
                                              </td>
                                              <td className="py-2 px-2">
                                                <input
                                                  type="number"
                                                  step="0.001"
                                                  value={st.qty}
                                                  onFocus={() =>
                                                    setActiveDealerCell({ rowId: d.key, field: 'qty' })
                                                  }
                                                  onBlur={() =>
                                                    setActiveDealerCell((cur) =>
                                                      cur?.rowId === d.key ? null : cur
                                                    )
                                                  }
                                                  onChange={(e) =>
                                                    setDealerBatchState((prev) => ({
                                                      ...prev,
                                                      [d.key]: {
                                                        ...st,
                                                        selected: true,
                                                        qty: e.target.value,
                                                      },
                                                    }))
                                                  }
                                                  className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[152px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                                />
                                              </td>
                                              <td className="py-2 px-2.5 text-right">
                                                {isSubKernel ? '০.০০ (কার্নেল)' : formatBnMoney(q * catRate.unitPrice)}
                                              </td>
                                              {catRate.taxRate > 0 && (
                                                <td className="py-2 px-2.5 text-right">
                                                  {isSubKernel ? '০.০০ (কার্নেল)' : formatBnMoney(q * catRate.taxRate)}
                                                </td>
                                              )}
                                            </tr>
                                          );
                                        })
                                      )}
                                    </tbody>
                                  </table>
                                )}

                                {!isSubKernel && meta.flowType === 'ep' && (
                                  <table className="w-full text-xs border-collapse tabular-nums">
                                    <thead>
                                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-700 font-bold">
                                        <th className="py-2.5 px-2.5 text-center w-10">বাছাই</th>
                                        <th className="py-2.5 px-2.5 text-left">প্রতিষ্ঠান (ফায়ার সার্ভিস)</th>
                                        <th className="py-2.5 px-2.5 text-left">বিভাগ</th>
                                        <th className="py-2.5 px-2.5 text-right">দর (প্রতি মে.টন)</th>
                                        <th className="py-2.5 px-2.5 text-right min-w-[140px] w-40">পরিমাণ (মে.টন)</th>
                                        <th className="py-2.5 px-2.5 text-right">মোট টাকা</th>
                                      </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100">
                                      {db.fireServices.map((f) => {
                                        const st = dealerBatchState[f.id] || {
                                          selected: true,
                                          cards: 0,
                                          unused: 0,
                                          qty: '1.000',
                                        };
                                        const rate =
                                          selectedCategory === 'ইপি গম'
                                            ? f.wheatRate || catRate.unitPrice
                                            : f.riceRate || catRate.unitPrice;
                                        const isRowActive = activeDealerCell?.rowId === f.id;
                                        return (
                                          <tr key={f.id} className={isRowActive ? 'bg-rose-50/40' : ''}>
                                            <td className="py-2 px-2.5 text-center">
                                              <input
                                                type="checkbox"
                                                checked={st.selected}
                                                onChange={(e) =>
                                                  setDealerBatchState((prev) => ({
                                                    ...prev,
                                                    [f.id]: { ...st, selected: e.target.checked },
                                                  }))
                                                }
                                              />
                                            </td>
                                            <td className="py-2 px-2.5 font-bold text-slate-900">
                                              {f.officeName}
                                            </td>
                                            <td className="py-2 px-2.5 text-slate-600">
                                              {f.divisionName}
                                            </td>
                                            <td className="py-2 px-2.5 text-right">
                                              {formatBnMoney(rate)}
                                            </td>
                                            <td className="py-2 px-2">
                                              <input
                                                type="number"
                                                step="0.001"
                                                value={st.qty}
                                                onFocus={() =>
                                                  setActiveDealerCell({ rowId: f.id, field: 'qty' })
                                                }
                                                onBlur={() =>
                                                  setActiveDealerCell((cur) =>
                                                    cur?.rowId === f.id ? null : cur
                                                  )
                                                }
                                                onChange={(e) =>
                                                  setDealerBatchState((prev) => ({
                                                    ...prev,
                                                    [f.id]: {
                                                      ...st,
                                                      selected: true,
                                                      qty: e.target.value,
                                                    },
                                                  }))
                                                }
                                                className="w-full min-h-[42px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-sm font-bold transition-all duration-150 focus:outline-none focus:scale-[1.08] focus:relative focus:z-20 focus:min-w-[152px] focus:border-2 focus:border-[#E2136E] focus:bg-white focus:text-base focus:font-extrabold focus:shadow-lg focus:ring-4 focus:ring-[#E2136E]/20"
                                              />
                                            </td>
                                            <td className="py-2 px-2.5 text-right font-semibold">
                                              {isSubKernel ? '০.০০ (কার্নেল)' : formatBnMoney(parseNum(st.qty) * rate)}
                                            </td>
                                          </tr>
                                        );
                                      })}
                                    </tbody>
                                  </table>
                                )}
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center justify-end gap-3">
                              {!subSourceMemo && (
                                <span className="text-[11px] font-bold text-amber-700">
                                  সংরক্ষণ করতে উপরে উৎস স্মারক নির্বাচন করুন
                                </span>
                              )}
                              <button
                                type="submit"
                                disabled={!subSourceMemo}
                                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-40 px-5 py-2 text-xs font-bold text-white cursor-pointer"
                              >
                                <ClipboardPlus className="h-4 w-4" />
                                <span>সকল নির্বাচিত উপবরাদ্দ সংরক্ষণ করুন</span>
                              </button>
                            </div>
                          </form>
                        </div>
                      )}

                      {/* SLIDE 1 (UNO non-project only): CHAIRMAN LIST (VGF / VWB) */}
                      {!isDealerOrEpFlow && !meta.supportsProjects && (
                        <div
                          className={`w-full shrink-0 snap-center snap-always space-y-4 ${
                            activeSubTab === 'chairman'
                              ? ''
                              : 'max-h-[60vh] overflow-hidden opacity-90'
                          }`}
                        >
                          <form
                            onSubmit={handleSaveChairmanBatch}
                            className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
                              <span>ইউএনও উপবরাদ্দ এন্ট্রি</span>
                              {renderCompactScanButton('uno', 'uno', selectedCategory)}
                            </div>
                            {/* UNO Memo & Date right at top of Chairman Form */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  ইউএনও উপবরাদ্দ স্মারক নং *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={subUnoMemo}
                                  onChange={(e) => setSubUnoMemo(e.target.value)}
                                  placeholder="যেমন: ০৫.১০.০৬৯৪..."
                                  className={`w-full min-h-[42px] rounded-xl border px-3 py-2 focus:outline-none ${
                                    subUnoDupMatch
                                      ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                                      : 'border-slate-300 focus:border-[#E2136E]'
                                  }`}
                                />
                                <DuplicateMemoInlineBanner
                                  match={subUnoDupMatch}
                                  approved={isApprovedDup('uno', selectedCategory, subUnoMemo)}
                                />
                              </div>
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  উপবরাদ্দ তারিখ *
                                </label>
                                <input
                                  type="date"
                                  required
                                  value={subUnoDate}
                                  onChange={(e) => setSubUnoDate(e.target.value)}
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-700 mb-1">
                                  মন্তব্য (ঐচ্ছিক — রেজিস্টারে দেখাবে)
                                </label>
                                <input
                                  type="text"
                                  value={subComment}
                                  onChange={(e) => setSubComment(e.target.value)}
                                  placeholder="মন্তব্য লিখুন..."
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                            </div>

                            {/* Chairman Batch Summary + Equal Divide */}
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                              <div className="flex flex-wrap items-center gap-2.5">
                                <span className="font-bold text-slate-700">
                                  সকল চেয়ারম্যান ({toBnDigits(db.chairmen.length)} জন)
                                </span>
                                <span className="text-slate-300">|</span>
                                <span>
                                  নির্বাচিত চাহিদা:{' '}
                                  <strong
                                    className={`tabular-nums ${
                                      chairmanRequestTotal >
                                      upstreamForSub.remaining +
                                        qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined)
                                        ? 'text-rose-700'
                                        : 'text-slate-900'
                                    }`}
                                  >
                                    {formatBnQty(chairmanRequestTotal, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                                  </strong>
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={
                                      db.chairmen.length > 0 &&
                                      db.chairmen.every((ch) => unoBatchQty[ch.id]?.selected)
                                    }
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      setUnoBatchQty((prev) => {
                                        const next = { ...prev };
                                        for (const ch of db.chairmen) {
                                          const cur = next[ch.id] || { selected: checked, qty: '' };
                                          next[ch.id] = { ...cur, selected: checked };
                                        }
                                        return next;
                                      });
                                    }}
                                  />
                                  <span>সব বাছাই</span>
                                </label>
                                {upstreamForSub.remaining >
                                  qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined) &&
                                  db.chairmen.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={handleEqualDivideChairmen}
                                    className="rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                                  >
                                    সমান ভাগ করুন
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Auto-Loaded Chairman Rows (Single-Row Save + Batch Check) */}
                            {db.chairmen.length === 0 ? (
                              <div className="rounded-xl border border-dashed border-slate-300 py-8 px-4 text-center text-xs text-slate-500">
                                সেটিংস → চেয়ারম্যান তালিকা থেকে চেয়ারম্যান যোগ করা হয়নি।
                              </div>
                            ) : (
                              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                                {db.chairmen.map((ch) => {
                                  const st = unoBatchQty[ch.id] || { selected: false, qty: '' };
                                  const rowKey = `${ch.unionName.trim().toLowerCase()}::${ch.chairmanName.trim().toLowerCase()}`;
                                  const prevAlloc = unoAlreadyAllocatedOnMemo.get(rowKey) || 0;
                                  const hasQty = parseNum(st.qty) > 0;
                                  return (
                                    <div
                                      key={ch.id}
                                      className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 sm:px-3 transition-colors ${
                                        st.selected ? 'bg-white' : 'bg-slate-50/50'
                                      }`}
                                    >
                                      <label className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={st.selected}
                                          onChange={(e) =>
                                            setUnoBatchQty((prev) => ({
                                              ...prev,
                                              [ch.id]: { ...st, selected: e.target.checked },
                                            }))
                                          }
                                          className="mt-1 sm:mt-0 h-4 w-4 accent-[#E2136E] shrink-0"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <div className="text-sm font-bold text-slate-900 leading-snug break-words">
                                            {ch.unionName} — {ch.chairmanName}
                                          </div>
                                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                                            {ch.mobile && <span>{toBnDigits(ch.mobile)}</span>}
                                            {prevAlloc > 0 && (
                                              <span className="font-bold text-emerald-700">
                                                · পূর্বে বরাদ্দ: {formatBnQty(prevAlloc, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                                              </span>
                                            )}
                                          </div>
                                        </div>
                                      </label>

                                      <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                                        <input
                                          type="number"
                                          step={isSubKernel ? '0.000001' : '0.001'}
                                          value={st.qty}
                                          placeholder="০.০০০ মে.টন"
                                          onChange={(e) =>
                                            setUnoBatchQty((prev) => ({
                                              ...prev,
                                              [ch.id]: {
                                                ...st,
                                                selected: parseNum(e.target.value) > 0,
                                                qty: e.target.value,
                                              },
                                            }))
                                          }
                                          className="w-32 sm:w-36 min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-right text-sm font-bold tabular-nums focus:outline-none focus:border-[#E2136E]"
                                        />
                                        <button
                                          type="button"
                                          onClick={() => handleSaveSingleChairman(ch)}
                                          className={`min-h-[44px] inline-flex items-center justify-center gap-1 rounded-lg px-3.5 py-2 text-xs sm:text-sm font-bold border transition-colors cursor-pointer shrink-0 ${
                                            hasQty
                                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                                              : 'bg-white hover:bg-slate-50 text-slate-700 border-slate-300'
                                          }`}
                                          title="এই চেয়ারম্যানের বরাদ্দ সেভ করুন"
                                        >
                                          <Check className="h-4 w-4" />
                                          <span>সেভ</span>
                                        </button>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              {!subSourceMemo ? (
                                <span className="text-[11px] font-bold text-amber-700">
                                  সংরক্ষণ করতে উপরে উৎস স্মারক নির্বাচন করুন
                                </span>
                              ) : (
                                <span className="text-[11px] text-slate-500">
                                  প্রতিটি সারির «সেভ» বাটনে ১টি করে অথবা নিচের বাটনে সবগুলো একসাথে সেভ করুন
                                </span>
                              )}
                              <button
                                type="submit"
                                disabled={!subSourceMemo}
                                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-40 px-5 py-2 text-xs font-bold text-white cursor-pointer"
                              >
                                <ClipboardPlus className="h-4 w-4" />
                                <span>সবগুলো একসাথে সেভ করুন</span>
                              </button>
                            </div>
                          </form>

                          {/* Auto-visible Allocated List below Chairman List */}
                          {renderAllocatedListCard()}
                        </div>
                      )}

                      {/* SLIDE 2 (UNO non-project, or fallback when UNO project letter scanned with projectName): অন্যান্য / স্ক্যানকৃত প্রকল্প এন্ট্রি */}
                      {!isDealerOrEpFlow &&
                        (!meta.supportsProjects ||
                          unoManualRows.some((r) => Boolean(r.projectName.trim()))) && (
                        <div
                          className={`w-full shrink-0 snap-center snap-always space-y-4 ${
                            activeSubTab === 'manual'
                              ? ''
                              : 'max-h-[60vh] overflow-hidden opacity-90'
                          }`}
                        >
                          <form
                            onSubmit={handleSaveManualBatch}
                            className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
                              <span>ইউএনও উপবরাদ্দ এন্ট্রি</span>
                              {renderCompactScanButton('uno', 'uno', selectedCategory)}
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  ইউএনও উপবরাদ্দ স্মারক নং *
                                </label>
                                <input
                                  type="text"
                                  required
                                  value={subUnoMemo}
                                  onChange={(e) => setSubUnoMemo(e.target.value)}
                                  placeholder="যেমন: ০৫.১০.০৬৯৪..."
                                  className={`w-full min-h-[42px] rounded-xl border px-3 py-2 focus:outline-none ${
                                    subUnoDupMatch
                                      ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                                      : 'border-slate-300 focus:border-[#E2136E]'
                                  }`}
                                />
                                <DuplicateMemoInlineBanner
                                  match={subUnoDupMatch}
                                  approved={isApprovedDup('uno', selectedCategory, subUnoMemo)}
                                />
                              </div>
                              <div>
                                <label className="block font-bold text-slate-700 mb-1">
                                  উপবরাদ্দ তারিখ *
                                </label>
                                <input
                                  type="date"
                                  required
                                  value={subUnoDate}
                                  onChange={(e) => setSubUnoDate(e.target.value)}
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                              <div className="sm:col-span-2">
                                <label className="block font-bold text-slate-700 mb-1">
                                  মন্তব্য (ঐচ্ছিক — রেজিস্টারে দেখাবে)
                                </label>
                                <input
                                  type="text"
                                  value={subComment}
                                  onChange={(e) => setSubComment(e.target.value)}
                                  placeholder="মন্তব্য লিখুন..."
                                  className="w-full min-h-[42px] rounded-xl border border-slate-300 px-3 py-2 focus:outline-none focus:border-[#E2136E]"
                                />
                              </div>
                            </div>

                            <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                              <span className="font-bold text-slate-700">
                                আলাদা এন্ট্রি বক্স ({toBnDigits(unoManualRows.length)}টি)
                              </span>
                              <span>
                                মোট পরিমাণ:{' '}
                                <strong
                                  className={`tabular-nums ${
                                    manualRequestTotal >
                                    upstreamForSub.remaining +
                                      qtyToleranceByGrain(isSubKernel ? 'কার্নেল' : undefined)
                                      ? 'text-rose-700'
                                      : 'text-[#E2136E]'
                                  }`}
                                >
                                  {formatBnQty(manualRequestTotal, isSubKernel ? 'কার্নেল' : undefined)} মে.টন
                                </strong>
                              </span>
                            </div>

                            {/* 2-Line Mobile-Friendly Entry Boxes (No table scrolling) */}
                            <div className="space-y-2.5">
                              {unoManualRows.map((row) => (
                                <div
                                  key={row.id}
                                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                                >
                                  {/* Line 1: Union Dropdown (+ optional Project No) + Qty + Delete */}
                                  <div className="flex items-center gap-1.5">
                                    <select
                                      value={row.unionName}
                                      onChange={(e) =>
                                        setUnoManualRows((prev) =>
                                          prev.map((x) =>
                                            x.id === row.id
                                              ? { ...x, unionName: e.target.value }
                                              : x
                                          )
                                        )
                                      }
                                      aria-label="ইউনিয়ন নির্বাচন করুন"
                                      className="flex-1 min-w-0 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#E2136E]"
                                    >
                                      <option value="">-- ইউনিয়ন বাছাই করুন --</option>
                                      {getUnionOptions(row.unionName).map((u) => (
                                        <option key={u} value={u}>
                                          {u}
                                        </option>
                                      ))}
                                    </select>

                                    {meta.supportsProjects && (
                                      <input
                                        type="text"
                                        value={row.projectNo}
                                        onChange={(e) =>
                                          setUnoManualRows((prev) =>
                                            prev.map((x) =>
                                              x.id === row.id
                                                ? { ...x, projectNo: e.target.value }
                                                : x
                                            )
                                          )
                                        }
                                        placeholder="প্রকল্প নং"
                                        className="w-20 sm:w-24 shrink-0 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs focus:outline-none focus:border-[#E2136E]"
                                      />
                                    )}

                                    <input
                                      type="number"
                                      step={isSubKernel ? '0.000001' : '0.001'}
                                      value={row.qty}
                                      placeholder="পরিমাণ"
                                      onChange={(e) =>
                                        setUnoManualRows((prev) =>
                                          prev.map((x) =>
                                            x.id === row.id ? { ...x, qty: e.target.value } : x
                                          )
                                        )
                                      }
                                      className="w-24 sm:w-28 shrink-0 min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-right text-xs font-bold tabular-nums focus:outline-none focus:border-[#E2136E]"
                                    />

                                    <button
                                      type="button"
                                      disabled={unoManualRows.length <= 1}
                                      onClick={() =>
                                        setUnoManualRows((prev) =>
                                          prev.filter((x) => x.id !== row.id)
                                        )
                                      }
                                      className="min-h-[40px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 disabled:opacity-30 cursor-pointer shrink-0"
                                      title="বাক্স মুছুন"
                                      aria-label="বাক্স মুছুন"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  {/* Line 2: Project Name (when project category / populated) + Recipient Name */}
                                  {(meta.supportsProjects || row.projectName.trim().length > 0) && (
                                    <input
                                      type="text"
                                      value={row.projectName}
                                      onChange={(e) =>
                                        setUnoManualRows((prev) =>
                                          prev.map((x) =>
                                            x.id === row.id
                                              ? { ...x, projectName: e.target.value }
                                              : x
                                          )
                                        )
                                      }
                                      placeholder="প্রকল্পের নাম / কাজের বিবরণ *"
                                      className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#E2136E]"
                                    />
                                  )}
                                  <input
                                    type="text"
                                    value={row.recipientName}
                                    onChange={(e) =>
                                      setUnoManualRows((prev) =>
                                        prev.map((x) =>
                                          x.id === row.id
                                            ? { ...x, recipientName: e.target.value }
                                            : x
                                        )
                                      )
                                    }
                                    placeholder={
                                      meta.supportsProjects
                                        ? 'সভাপতি / বাস্তবায়নকারীর নাম *'
                                        : 'প্রাপক / মসজিদ / এতিমখানা / প্রতিষ্ঠানের নাম *'
                                    }
                                    className="w-full min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-900 focus:outline-none focus:border-[#E2136E]"
                                  />
                                </div>
                              ))}
                            </div>

                            {/* Bottom Actions: + আরও যোগ করুন + Save */}
                            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setUnoManualRows((prev) => [
                                    ...prev,
                                    {
                                      id: `um-${Date.now()}-${prev.length}`,
                                      unionName: db.officer.unions[0] || '',
                                      recipientName: '',
                                      projectNo: '',
                                      projectName: '',
                                      qty: '',
                                    },
                                  ])
                                }
                                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50/70 hover:bg-rose-100 px-3.5 py-2 text-xs font-bold text-[#E2136E] cursor-pointer"
                              >
                                <Plus className="h-4 w-4" />
                                <span>আরও যোগ করুন</span>
                              </button>

                              <button
                                type="submit"
                                disabled={!subSourceMemo}
                                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-40 px-5 py-2 text-xs font-bold text-white cursor-pointer"
                              >
                                <ClipboardPlus className="h-4 w-4" />
                                <span>সকল এন্ট্রি সেভ করুন</span>
                              </button>
                            </div>
                          </form>

                          {/* Auto-visible Allocated List below Manual Entry */}
                          {renderAllocatedListCard()}
                        </div>
                      )}

                      {/* SLIDE (GR & Kabikha ONLY): পেন্ডিং প্রকল্প (শুধুমাত্র প্রকল্প থেকে ইউএনও এন্ট্রি) */}
                      {!isDealerOrEpFlow && meta.supportsProjects && (
                        <div
                          className={`w-full shrink-0 snap-center snap-always space-y-4 ${
                            activeSubTab === 'project'
                              ? ''
                              : 'max-h-[60vh] overflow-hidden opacity-90'
                          }`}
                        >
                          <form
                            onSubmit={handleSaveProjectBatch}
                            className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3.5"
                          >
                            {/* Lock Gate when Password is Set in Settings & Locked */}
                            {!effectiveProjectUnlocked ? (
                              <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4 space-y-2.5 text-xs sm:text-sm">
                                <div className="flex items-center gap-2 font-bold text-slate-900">
                                  <Lock className="h-4 w-4 text-[#E2136E]" />
                                  <span>পেন্ডিং প্রকল্প এন্ট্রি ও সেভ সুরক্ষিত — পাসওয়ার্ড দিন</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="password"
                                    value={projectPinInput}
                                    onChange={(e) => setProjectPinInput(e.target.value)}
                                    placeholder="পাসওয়ার্ড লিখুন..."
                                    className="flex-1 min-w-[180px] min-h-[44px] rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-bold"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      if (matchesProjectPin(db.officer.lockPin, projectPinInput)) {
                                        if (onUnlockProjectEntry) onUnlockProjectEntry();
                                        else setLocalProjectUnlocked(true);
                                        setProjectPinInput('');
                                        setFeedback({ ok: true, text: 'পাসওয়ার্ড আনলক সফল হয়েছে।' });
                                      } else {
                                        setFeedback({ ok: false, text: 'পাসওয়ার্ড সঠিক নয়।' });
                                      }
                                    }}
                                    className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white cursor-pointer"
                                  >
                                    <Unlock className="h-4 w-4" />
                                    <span>আনলক</span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800">
                                  <span>প্রকল্পভিত্তিক ইউএনও বরাদ্দ</span>
                                  {renderCompactScanButton('uno', 'uno', selectedCategory)}
                                </div>
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm">
                                  <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                      ইউএনও উপবরাদ্দ স্মারক নং *
                                    </label>
                                    <input
                                      type="text"
                                      required
                                      value={subUnoMemo}
                                      onChange={(e) => setSubUnoMemo(e.target.value)}
                                      placeholder="যেমন: ০৫.১০.০৬৯৪..."
                                      className={`w-full min-h-[46px] rounded-xl border px-3.5 py-2 text-sm focus:outline-none ${
                                        subUnoDupMatch
                                          ? 'border-rose-500 bg-rose-50/40 text-rose-800 focus:border-rose-600'
                                          : 'border-slate-300 focus:border-[#E2136E]'
                                      }`}
                                    />
                                    <DuplicateMemoInlineBanner
                                      match={subUnoDupMatch}
                                      approved={isApprovedDup('uno', selectedCategory, subUnoMemo)}
                                    />
                                  </div>
                                  <div>
                                    <label className="block font-bold text-slate-700 mb-1">
                                      উপবরাদ্দ তারিখ *
                                    </label>
                                    <input
                                      type="date"
                                      required
                                      value={subUnoDate}
                                      onChange={(e) => setSubUnoDate(e.target.value)}
                                      className="w-full min-h-[46px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-[#E2136E]"
                                    />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className="block font-bold text-slate-700 mb-1">
                                      মন্তব্য (ঐচ্ছিক — রেজিস্টারে দেখাবে)
                                    </label>
                                    <input
                                      type="text"
                                      value={subComment}
                                      onChange={(e) => setSubComment(e.target.value)}
                                      placeholder="মন্তব্য লিখুন..."
                                      className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:outline-none focus:border-[#E2136E]"
                                    />
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs sm:text-sm">
                                  <span className="font-bold text-slate-800">
                                    {subSourceMemo
                                      ? `নির্বাচিত ডিসি স্মারকের পেন্ডিং প্রকল্প (${toBnDigits(enrichedPendingProjects.length)}টি)`
                                      : 'উপরে থেকে ডিসি স্মারক নির্বাচন করুন'}
                                  </span>
                                  <div className="flex items-center gap-3">
                                    {enrichedPendingProjects.length > 0 && (
                                      <label className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                                        <input
                                          type="checkbox"
                                          checked={
                                            enrichedPendingProjects.length > 0 &&
                                            enrichedPendingProjects.every(
                                              (ep) => unoBatchQty[ep.project.id]?.selected
                                            )
                                          }
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setUnoBatchQty((prev) => {
                                              const next = { ...prev };
                                              for (const ep of enrichedPendingProjects) {
                                                const cur = next[ep.project.id] || {
                                                  selected: checked,
                                                  qty: ep.pendingQty.toFixed(3),
                                                  presidentName: ep.project.presidentName || '',
                                                };
                                                next[ep.project.id] = { ...cur, selected: checked };
                                              }
                                              return next;
                                            });
                                          }}
                                          className="h-4 w-4 accent-[#E2136E]"
                                        />
                                        <span>সব বাছাই</span>
                                      </label>
                                    )}
                                    <span>
                                      নির্বাচিত:{' '}
                                      <strong className="tabular-nums text-[#E2136E]">
                                        {formatBnQty(projectRequestTotal)} মে.টন
                                      </strong>
                                    </span>
                                  </div>
                                </div>

                                {!subSourceMemo ? (
                                  <div className="rounded-xl border border-dashed border-slate-300 py-8 px-4 text-center text-xs sm:text-sm text-slate-500">
                                    উপরে «জেলা প্রশাসক (ডিসি) / মন্ত্রণালয় উৎস স্মারক» থেকে স্মারক নির্বাচন করলে ওই স্মারকের পেন্ডিং প্রকল্পগুলো এখানে স্বয়ংক্রিয়ভাবে দেখাবে।
                                  </div>
                                ) : enrichedPendingProjects.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-slate-300 py-8 px-4 text-center space-y-2.5 text-xs sm:text-sm text-slate-500">
                                    <p>
                                      নির্বাচিত ডিসি স্মারকে ({toBnDigits(subSourceMemo)}) কোনো পেন্ডিং প্রকল্প বাকি নেই। জি আর ও কাবিখা খাতে শুধুমাত্র ডিসি ধাপের প্রকল্প থেকেই ইউএনও এন্ট্রি দেওয়া যাবে।
                                    </p>
                                    {!lockedStage && (
                                      <button
                                        type="button"
                                        onClick={() => scrollToStep('dc')}
                                        className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 font-bold text-[#E2136E] cursor-pointer"
                                      >
                                        <span>ডিসি ধাপে প্রকল্প যোগ করুন</span>
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div className="space-y-2.5">
                                    {enrichedPendingProjects.map((ep) => {
                                      const p = ep.project;
                                      const st = unoBatchQty[p.id] || {
                                        selected: false,
                                        qty: ep.pendingQty.toFixed(3),
                                        presidentName: p.presidentName || '',
                                      };
                                      const isExpanded = expandedPendingProjId === p.id;
                                      const isTransferring = transferringProjId === p.id;
                                      const swipeOffset = projSwipeOffsets[p.id] || 0;
                                      const targetDcOptions = db.dcAllocations.filter(
                                        (d) =>
                                          d.category === transferTargetCat &&
                                          (transferTargetCat !== p.category ||
                                            normMemoNo(d.dcMemo) !== normMemoNo(p.dcMemo))
                                      );

                                      return (
                                        <div
                                          key={p.id}
                                          className="relative overflow-hidden rounded-xl border border-slate-200 bg-white"
                                        >
                                          <div
                                            aria-hidden="true"
                                            className="absolute inset-y-0 right-0 w-32 bg-amber-500 text-white flex flex-col items-center justify-center gap-1 text-xs font-bold"
                                          >
                                            <ArrowRightLeft className="h-4 w-4" />
                                            <span>স্থানান্তর</span>
                                          </div>

                                          <div
                                            style={{ transform: `translateX(${swipeOffset}px)` }}
                                            onTouchStart={(e) => {
                                              if (e.touches.length !== 1) return;
                                              projSwipeStartRef.current = {
                                                id: p.id,
                                                startX: e.touches[0].clientX,
                                                startY: e.touches[0].clientY,
                                              };
                                            }}
                                            onTouchMove={(e) => {
                                              const sw = projSwipeStartRef.current;
                                              if (!sw || sw.id !== p.id || e.touches.length !== 1) return;
                                              const dx = e.touches[0].clientX - sw.startX;
                                              const dy = e.touches[0].clientY - sw.startY;
                                              if (Math.abs(dx) > Math.abs(dy) && dx < -12) {
                                                e.stopPropagation();
                                                setProjSwipeOffsets((prev) => ({
                                                  ...prev,
                                                  [p.id]: Math.max(-120, dx),
                                                }));
                                              }
                                            }}
                                            onTouchEnd={() => {
                                              const cur = projSwipeOffsets[p.id] || 0;
                                              projSwipeStartRef.current = null;
                                              if (cur <= -60 && onTransferProject) {
                                                setTransferringProjId(p.id);
                                                setExpandedPendingProjId(null);
                                                setTransferTargetCat(p.category);
                                                const firstDc =
                                                  db.dcAllocations.find(
                                                    (d) =>
                                                      d.category === p.category &&
                                                      normMemoNo(d.dcMemo) !== normMemoNo(p.dcMemo)
                                                  )?.dcMemo || '';
                                                setTransferTargetDcMemo(firstDc);
                                              }
                                              setProjSwipeOffsets((prev) => ({ ...prev, [p.id]: 0 }));
                                            }}
                                            className="relative z-10 bg-white p-3.5 sm:p-4 space-y-2.5 transition-transform duration-150"
                                          >
                                            <div className="flex items-start justify-between gap-2.5">
                                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                                <input
                                                  type="checkbox"
                                                  checked={st.selected}
                                                  onChange={(e) =>
                                                    setUnoBatchQty((prev) => ({
                                                      ...prev,
                                                      [p.id]: { ...st, selected: e.target.checked },
                                                    }))
                                                  }
                                                  className="mt-1 h-4.5 w-4.5 accent-[#E2136E] shrink-0"
                                                />
                                                <button
                                                  type="button"
                                                  onClick={() => {
                                                    setTransferringProjId(null);
                                                    setExpandedPendingProjId((prev) =>
                                                      prev === p.id ? null : p.id
                                                    );
                                                  }}
                                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                                >
                                                  <div className="flex flex-wrap items-center gap-x-2 text-xs font-bold text-[#E2136E]">
                                                    <span>{p.category}</span>
                                                    <span className="text-slate-300">·</span>
                                                    <span>প্রকল্প {toBnDigits(p.projectNo)}</span>
                                                    <span className="text-slate-300">·</span>
                                                    <span className="text-slate-700">{p.unionName}</span>
                                                  </div>
                                                  <div className="text-sm sm:text-base font-bold text-slate-900 mt-1 leading-snug break-words">
                                                    {p.projectName || `প্রকল্প ${toBnDigits(p.projectNo)}`}
                                                  </div>
                                                  <div className="text-xs text-slate-600 mt-0.5 tabular-nums break-words">
                                                    ডিসি স্মারক: {toBnDigits(p.dcMemo)} · {ep.fiscalYear}
                                                    {p.presidentName ? ` · সভাপতি: ${p.presidentName}` : ''}
                                                  </div>
                                                </button>
                                              </div>

                                              <div className="flex flex-col items-end gap-1.5 shrink-0 tabular-nums">
                                                <span className="text-sm sm:text-base font-extrabold text-[#E2136E]">
                                                  {formatBnQty(ep.pendingQty)} মে.টন
                                                </span>
                                                <div className="flex items-center gap-1.5">
                                                  {effectiveProjectUnlocked && onUpdateProject && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setExpandedPendingProjId(null);
                                                        setTransferringProjId(null);
                                                        setEditingPendingProj((prev) =>
                                                          prev?.id === p.id
                                                            ? null
                                                            : {
                                                                id: p.id,
                                                                projectNo: p.projectNo,
                                                                projectName: p.projectName,
                                                                presidentName: p.presidentName,
                                                                unionName: p.unionName,
                                                                allocationQty: String(p.allocationQty),
                                                                comment: p.comment || '',
                                                              }
                                                        );
                                                      }}
                                                      className={`min-h-[40px] inline-flex items-center rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                                                        editingPendingProj?.id === p.id
                                                          ? 'bg-slate-900 border-slate-900 text-white'
                                                          : 'border-rose-200 bg-rose-50 text-[#E2136E]'
                                                      }`}
                                                      title="প্রকল্প এডিট"
                                                    >
                                                      <Pencil className="h-3.5 w-3.5" />
                                                    </button>
                                                  )}
                                                  {effectiveProjectUnlocked && onDeleteProject && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        if (editingPendingProj?.id === p.id) {
                                                          setEditingPendingProj(null);
                                                        }
                                                        if (expandedPendingProjId === p.id) {
                                                          setExpandedPendingProjId(null);
                                                        }
                                                        if (transferringProjId === p.id) {
                                                          setTransferringProjId(null);
                                                        }
                                                        onDeleteProject(p.id);
                                                      }}
                                                      className="min-h-[40px] inline-flex items-center rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-600 cursor-pointer"
                                                      title="প্রকল্প মুছুন"
                                                    >
                                                      <Trash2 className="h-3.5 w-3.5" />
                                                    </button>
                                                  )}
                                                  {onTransferProject && (
                                                    <button
                                                      type="button"
                                                      onClick={() => {
                                                        setExpandedPendingProjId(null);
                                                        setEditingPendingProj(null);
                                                        setTransferringProjId((prev) =>
                                                          prev === p.id ? null : p.id
                                                        );
                                                        setTransferTargetCat(p.category);
                                                        const firstDc =
                                                          db.dcAllocations.find(
                                                            (d) =>
                                                              d.category === p.category &&
                                                              normMemoNo(d.dcMemo) !== normMemoNo(p.dcMemo)
                                                          )?.dcMemo || '';
                                                        setTransferTargetDcMemo(firstDc);
                                                      }}
                                                      className="min-h-[40px] inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-900 cursor-pointer"
                                                      title="অন্য স্মারকে/খাতে স্থানান্তর"
                                                    >
                                                      <ArrowRightLeft className="h-3.5 w-3.5" />
                                                    </button>
                                                  )}
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      setTransferringProjId(null);
                                                      setEditingPendingProj(null);
                                                      setExpandedPendingProjId((prev) =>
                                                        prev === p.id ? null : p.id
                                                      );
                                                    }}
                                                    className={`min-h-[40px] rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer ${
                                                      isExpanded
                                                        ? 'bg-slate-900 text-white'
                                                        : 'bg-rose-50 text-[#E2136E] border border-rose-200'
                                                    }`}
                                                  >
                                                    {isExpanded ? 'বন্ধ' : 'এন্ট্রি'}
                                                  </button>
                                                </div>
                                              </div>
                                            </div>

                                            {isExpanded && (
                                              <div className="pt-2 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs">
                                                <div className="sm:col-span-6">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    সভাপতি / সম্পাদক (প্রাপক)
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={st.presidentName ?? p.presidentName ?? ''}
                                                    onChange={(e) =>
                                                      setUnoBatchQty((prev) => ({
                                                        ...prev,
                                                        [p.id]: { ...st, presidentName: e.target.value },
                                                      }))
                                                    }
                                                    placeholder="সভাপতি / সম্পাদকের নাম"
                                                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                                                  />
                                                </div>
                                                <div className="sm:col-span-3">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    পরিমাণ (মে.টন)
                                                  </label>
                                                  <input
                                                    type="number"
                                                    step="0.001"
                                                    value={st.qty}
                                                    onChange={(e) =>
                                                      setUnoBatchQty((prev) => ({
                                                        ...prev,
                                                        [p.id]: {
                                                          ...st,
                                                          selected: parseNum(e.target.value) > 0,
                                                          qty: e.target.value,
                                                        },
                                                      }))
                                                    }
                                                    className="w-full min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-right font-bold tabular-nums"
                                                  />
                                                </div>
                                                <div className="sm:col-span-3">
                                                  <button
                                                    type="button"
                                                    onClick={() => handleSaveSinglePendingProject(ep)}
                                                    className="w-full min-h-[40px] inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 cursor-pointer"
                                                  >
                                                    <Check className="h-3.5 w-3.5" />
                                                    <span>সেভ</span>
                                                  </button>
                                                </div>
                                              </div>
                                            )}

                                            {isTransferring && onTransferProject && (
                                              <div className="pt-2 border-t border-amber-200 bg-amber-50/70 rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs">
                                                <div className="sm:col-span-4">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    লক্ষ্য খাত
                                                  </label>
                                                  <select
                                                    value={transferTargetCat}
                                                    onChange={(e) => {
                                                      const nc = e.target.value as AllocationCategory;
                                                      setTransferTargetCat(nc);
                                                      const fm =
                                                        db.dcAllocations.find(
                                                          (d) =>
                                                            d.category === nc &&
                                                            (nc !== p.category ||
                                                              normMemoNo(d.dcMemo) !== normMemoNo(p.dcMemo))
                                                        )?.dcMemo || '';
                                                      setTransferTargetDcMemo(fm);
                                                    }}
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 py-1"
                                                  >
                                                    {PROJECT_CATEGORIES.map((c) => (
                                                      <option key={c} value={c}>
                                                        {c}
                                                      </option>
                                                    ))}
                                                  </select>
                                                </div>
                                                <div className="sm:col-span-5">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    লক্ষ্য ডিসি স্মারক
                                                  </label>
                                                  <select
                                                    value={transferTargetDcMemo}
                                                    onChange={(e) => setTransferTargetDcMemo(e.target.value)}
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 py-1"
                                                  >
                                                    <option value="">-- ডিসি স্মারক --</option>
                                                    {targetDcOptions.map((d) => (
                                                      <option key={d.id} value={d.dcMemo}>
                                                        {toBnDigits(d.dcMemo)} ({formatBnDate(d.dcMemoDate)})
                                                      </option>
                                                    ))}
                                                  </select>
                                                </div>
                                                  <div className="sm:col-span-3 flex gap-1">
                                                    <button
                                                      type="button"
                                                      disabled={!transferTargetDcMemo}
                                                      onClick={() => {
                                                        const res = onTransferProject(p.id, {
                                                          category: transferTargetCat,
                                                          dcMemo: transferTargetDcMemo,
                                                        });
                                                        showResult(res);
                                                        if (res.ok) setTransferringProjId(null);
                                                      }}
                                                      className="flex-1 min-h-[38px] rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-40 text-white font-bold px-2 cursor-pointer"
                                                    >
                                                      স্থানান্তর
                                                    </button>
                                                    <button
                                                      type="button"
                                                      onClick={() => setTransferringProjId(null)}
                                                      className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 text-slate-700 cursor-pointer"
                                                    >
                                                      <X className="h-3.5 w-3.5" />
                                                    </button>
                                                  </div>
                                                </div>
                                              )}

                                            {editingPendingProj?.id === p.id && onUpdateProject && (
                                              <div className="pt-2 border-t border-rose-200 bg-rose-50/50 rounded-lg p-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end text-xs">
                                                <div className="sm:col-span-2">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    প্রকল্প নং *
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={editingPendingProj.projectNo}
                                                    onChange={(e) =>
                                                      setEditingPendingProj((prev) =>
                                                        prev ? { ...prev, projectNo: e.target.value } : prev
                                                      )
                                                    }
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                                                  />
                                                </div>
                                                <div className="sm:col-span-4">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    প্রকল্পের নাম *
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={editingPendingProj.projectName}
                                                    onChange={(e) =>
                                                      setEditingPendingProj((prev) =>
                                                        prev ? { ...prev, projectName: e.target.value } : prev
                                                      )
                                                    }
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                                                  />
                                                </div>
                                                <div className="sm:col-span-2">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    ইউনিয়ন *
                                                  </label>
                                                  <select
                                                    value={editingPendingProj.unionName}
                                                    onChange={(e) =>
                                                      setEditingPendingProj((prev) =>
                                                        prev ? { ...prev, unionName: e.target.value } : prev
                                                      )
                                                    }
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 py-1"
                                                  >
                                                    <option value="">-- ইউনিয়ন --</option>
                                                    {getUnionOptions(editingPendingProj.unionName).map((u) => (
                                                      <option key={u} value={u}>
                                                        {u}
                                                      </option>
                                                    ))}
                                                  </select>
                                                </div>
                                                <div className="sm:col-span-2">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    সভাপতি
                                                  </label>
                                                  <input
                                                    type="text"
                                                    value={editingPendingProj.presidentName}
                                                    onChange={(e) =>
                                                      setEditingPendingProj((prev) =>
                                                        prev
                                                          ? { ...prev, presidentName: e.target.value }
                                                          : prev
                                                      )
                                                    }
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1"
                                                  />
                                                </div>
                                                <div className="sm:col-span-2">
                                                  <label className="block font-bold text-slate-700 mb-1">
                                                    মোট মে.টন *
                                                  </label>
                                                  <input
                                                    type="number"
                                                    step="0.001"
                                                    value={editingPendingProj.allocationQty}
                                                    onChange={(e) =>
                                                      setEditingPendingProj((prev) =>
                                                        prev
                                                          ? { ...prev, allocationQty: e.target.value }
                                                          : prev
                                                      )
                                                    }
                                                    className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                                                  />
                                                </div>
                                                <div className="sm:col-span-12 flex justify-end gap-1.5">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      const res = onUpdateProject(p.id, {
                                                        projectNo: editingPendingProj.projectNo,
                                                        projectName: editingPendingProj.projectName,
                                                        presidentName: editingPendingProj.presidentName,
                                                        unionName: editingPendingProj.unionName,
                                                        allocationQty: parseNum(
                                                          editingPendingProj.allocationQty
                                                        ),
                                                      });
                                                      showResult(res);
                                                      if (res.ok) setEditingPendingProj(null);
                                                    }}
                                                    className="min-h-[38px] inline-flex items-center gap-1 rounded-lg bg-[#E2136E] hover:bg-[#B80D58] text-white font-bold px-3.5 cursor-pointer"
                                                  >
                                                    <Check className="h-3.5 w-3.5" />
                                                    <span>সংরক্ষণ</span>
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setEditingPendingProj(null)}
                                                    className="min-h-[38px] rounded-lg border border-slate-300 bg-white px-3 font-bold text-slate-700 cursor-pointer"
                                                  >
                                                    বাতিল
                                                  </button>
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}

                                {enrichedPendingProjects.length > 0 && (
                                  <div className="flex justify-end pt-1">
                                    <button
                                      type="submit"
                                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 text-xs font-bold text-white cursor-pointer"
                                    >
                                      <ClipboardPlus className="h-4 w-4" />
                                      <span>নির্বাচিত প্রকল্পসমূহ সেভ করুন</span>
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </form>

                          {renderAllocatedListCard()}
                        </div>
                      )}

                      {/* FINAL SLIDE: ALLOCATED LIST (বরাদ্দকৃত তালিকা) */}
                      <div
                        className={`w-full shrink-0 snap-center snap-always ${
                          activeSubTab === 'allocated'
                            ? ''
                            : 'max-h-[60vh] overflow-hidden opacity-90'
                        }`}
                      >
                        {renderAllocatedListCard()}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* STEP 4: EMBEDDED CATEGORY DO ISSUE */}
            {hasEmbeddedDo && (
              <div
                className={`w-full shrink-0 snap-center snap-always ${
                  activeStep === 'do' ? '' : 'max-h-[68vh] overflow-hidden opacity-90'
                }`}
              >
                <DOWorkspaceView
                  db={db}
                  activeTab="do-issue"
                  onChangeTab={() => undefined}
                  initialCategory={selectedCategory}
                  lockedCategory={selectedCategory}
                  embedded={true}
                  onSaveDOBook={onSaveDOBook!}
                  onUpdateDOBook={onUpdateDOBook}
                  onDeleteDOBook={onDeleteDOBook!}
                  verifyChallan={verifyChallan!}
                  onIssueDOBatch={onIssueDOBatch!}
                  onUpdateDOIssue={onUpdateDOIssue}
                  onDeleteDOIssue={onDeleteDOIssue!}
                  onRelinkChallan={onRelinkChallan}
                />
              </div>
            )}
          </div>
        </div>
      )}

      <ScannedLetterViewerModal
        letter={viewingLetter}
        onClose={() => setViewingLetter(null)}
      />

      <DuplicateMemoAlertModal
        open={Boolean(dupPrompt)}
        sourceKind={dupPrompt?.sourceKind || 'manual'}
        match={dupPrompt?.match || null}
        onConfirm={() => dupPrompt?.onConfirm()}
        onCancel={() => {
          if (dupPrompt?.onCancel) {
            dupPrompt.onCancel();
          } else {
            setDupPrompt(null);
          }
        }}
      />
      <InAppCameraModal
        open={Boolean(inAppCameraSlot)}
        title={
          inAppCameraSlot?.kind === 'dcOcr'
            ? `ডিসি প্রকল্প পত্র ক্যামেরা স্ক্যান (${selectedCategory})`
            : 'বরাদ্দপত্র ক্যামেরা স্ক্যান'
        }
        subtitle="পত্রের পাতা ক্যামেরায় ধরে ছবি তুলুন — স্বয়ংক্রিয়ভাবে তথ্য ফরমে বসবে"
        maxPages={6}
        onClose={() => setInAppCameraSlot(null)}
        onConfirmFiles={(capturedFiles) => {
          const target = inAppCameraSlot;
          setInAppCameraSlot(null);
          if (!target) return;
          if (target.kind === 'dcOcr') {
            void handleDcOcrFilesSelected(capturedFiles);
          } else {
            void handleQuickStageScan(
              target.slot,
              target.ocrStage,
              target.targetCat,
              capturedFiles
            );
          }
        }}
        onFallbackNativeCamera={() => {
          if (!inAppCameraSlot) return;
          if (inAppCameraSlot.kind === 'dcOcr') {
            dcOcrCamInputRef.current?.click();
          } else {
            stageCamInputRefs.current[inAppCameraSlot.slot]?.click();
          }
        }}
        onFallbackGallery={() => {
          if (!inAppCameraSlot) return;
          if (inAppCameraSlot.kind === 'dcOcr') {
            dcOcrFileInputRef.current?.click();
          } else {
            stageScanInputRefs.current[inAppCameraSlot.slot]?.click();
          }
        }}
      />
    </div>
  );
};
