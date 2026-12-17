import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardList,
  Eye,
  FileCheck2,
  FilePlus2,
  FileText,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  CATEGORIES,
  CATEGORY_BY_NAME,
  CHALLAN_CATEGORIES,
  GRAIN_OPTIONS,
  type AllocationCategory,
  type AllocationDatabase,
  type GrainType,
  type LsdBagType,
  type LsdCommodity,
  type LsdEmptyBagDirection,
} from '../types/allocation';
import {
  RBAC_BRANCH_META,
  RBAC_PERMISSION_LIST,
  type CollabAuthUser,
  type PendingEntrySubmission,
  type RbacBranch,
  type RbacEntryKind,
  type ScannedAttachmentPage,
  type SharedMasterReferenceBundle,
  type UniversalSmartScanResult,
} from '../types/collab';
import {
  deleteSubmission,
  fetchCollabMe,
  fetchCollabStatus,
  fetchMasterRef,
  fetchSubmissions,
  getCollabAuthToken,
  resubmitEntry,
  submitPendingEntry,
} from '../shared/collabClient';
import {
  findMemoUsageInCategory,
  type DuplicateMemoCheckResult,
} from '../shared/memoDuplicateGuard';
import { loadDurableEntryJson, saveDurableEntryJson } from '../shared/offlineDbStorage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { compressLetterPageForArchive } from '../shared/scannedLetterStore';
import {
  bnToEnDigits,
  formatBnDate,
  formatBnMoney,
  formatBnQty,
  parseNum,
  toBnDigits,
  todayIsoDate,
} from '../shared/bnUtils';
import { ensureAccountsData } from '../shared/accountsEngine';
import { DuplicateMemoAlertModal, DuplicateMemoInlineBanner } from './DuplicateMemoAlertModal';
import { SmartQrScannerModal } from './SmartQrScannerModal';
import { InAppCameraModal } from './InAppCameraModal';

interface EntryUserWorkspaceProps {
  user: CollabAuthUser;
  localFallbackDb: AllocationDatabase;
  onLogout: () => void;
  embeddedShell?: boolean;
  controlledTab?: 'new' | 'history';
  onTabChange?: (tab: 'new' | 'history') => void;
  onCountsChange?: (counts: { pending: number; returned: number }) => void;
}

interface SubRowDraft {
  id: string;
  unionName: string;
  recipientName: string;
  salesCenter: string;
  projectNo: string;
  projectName: string;
  cardCount: string;
  qtyMt: string;
}

interface BillItemDraft {
  id: string;
  desc: string;
  amt: string;
  qty: string;
  unit: string;
}

interface OfflineQueuedSubmission {
  localId: string;
  mode: 'create' | 'resubmit';
  targetSubmissionId?: string;
  queuedAt: string;
  syncError?: string;
  data: {
    branch: RbacBranch;
    entryKind: RbacEntryKind;
    category?: AllocationCategory;
    fy: string;
    memoNo: string;
    entryDate: string;
    summaryTitle: string;
    summaryQtyOrAmt: string;
    payload: Record<string, unknown>;
    scannedPages: ScannedAttachmentPage[];
  };
}

function isLikelyOfflineNetworkError(err: unknown): boolean {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  const msg = err instanceof Error ? err.message : String(err || '');
  return /network|failed to fetch|timeout|সার্ভারে সংযোগ|বেশি সময় নিচ্ছে|চালু হচ্ছে|কুকি-চেক|502|503|504/i.test(
    msg
  );
}

const makeRowId = () => `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

export const EntryUserWorkspace: React.FC<EntryUserWorkspaceProps> = ({
  user,
  localFallbackDb,
  onLogout,
  embeddedShell = false,
  controlledTab,
  onTabChange,
  onCountsChange,
}) => {
  const isOnline = useOnlineStatus();
  const [internalTab, setInternalTab] = useState<'new' | 'history'>('new');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = useCallback(
    (next: 'new' | 'history') => {
      setInternalTab(next);
      onTabChange?.(next);
    },
    [onTabChange]
  );
  const [entryMode, setEntryMode] = useState<'smart' | 'manual'>('smart');
  const [scannerOpen, setScannerOpen] = useState(false);

  const [masterRef, setMasterRef] = useState<SharedMasterReferenceBundle | null>(null);
  const [submissions, setSubmissions] = useState<PendingEntrySubmission[]>([]);
  const [offlineOutbox, setOfflineOutbox] = useState<OfflineQueuedSubmission[]>([]);
  const [flushingOutbox, setFlushingOutbox] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [editingSubmission, setEditingSubmission] = useState<PendingEntrySubmission | null>(null);
  const [historyFilter, setHistoryFilter] = useState<'all' | 'pending' | 'returned' | 'approved'>('all');
  const [previewSubmission, setPreviewSubmission] = useState<PendingEntrySubmission | null>(null);
  const outboxRef = useRef<OfflineQueuedSubmission[]>([]);
  const flushingOutboxRef = useRef(false);
  outboxRef.current = offlineOutbox;

  // Selected branch & kind within user's RBAC scope
  const [branch, setBranch] = useState<RbacBranch>(user.branches[0] || 'upazila');
  useEffect(() => {
    const validBranches: RbacBranch[] =
      user.branches && user.branches.length > 0 ? user.branches : ['upazila'];
    if (!validBranches.includes(branch)) {
      setBranch(validBranches[0]);
    }
  }, [user.branches, branch]);

  const allowedKindsForBranch = useMemo(
    () => RBAC_PERMISSION_LIST.filter((p) => p.branch === branch && user.permissions.includes(p.key)),
    [branch, user.permissions]
  );
  const [entryKind, setEntryKind] = useState<RbacEntryKind>(
    allowedKindsForBranch[0]?.key || user.permissions[0] || 'ministry'
  );

  useEffect(() => {
    if (allowedKindsForBranch.length > 0 && !allowedKindsForBranch.some((k) => k.key === entryKind)) {
      setEntryKind(allowedKindsForBranch[0].key);
    }
  }, [allowedKindsForBranch, entryKind]);

  const allowedCategories = useMemo(() => {
    const all = CATEGORIES.map((c) => c.category);
    if (user.allowedCategories && user.allowedCategories.length > 0) {
      return all.filter((c) => user.allowedCategories!.includes(c));
    }
    return all;
  }, [user.allowedCategories]);

  // Shared attachment pages
  const [scannedPages, setScannedPages] = useState<ScannedAttachmentPage[]>([]);
  const [manualCamOpen, setManualCamOpen] = useState(false);
  const attachFileRef = useRef<HTMLInputElement | null>(null);
  const attachCamRef = useRef<HTMLInputElement | null>(null);

  // Common / Upazila fields
  const [category, setCategory] = useState<AllocationCategory>(allowedCategories[0] || 'খাদ্য বান্ধব');
  useEffect(() => {
    if (allowedCategories.length > 0 && !allowedCategories.includes(category)) {
      setCategory(allowedCategories[0]);
    }
  }, [allowedCategories, category]);
  const [fy, setFy] = useState<string>('2026-27');
  const [memoNo, setMemoNo] = useState('');
  const [entryDate, setEntryDate] = useState(todayIsoDate());
  const [sourceMemo, setSourceMemo] = useState('');
  const [grain, setGrain] = useState<GrainType>('চাল');
  const [phase, setPhase] = useState('0');
  const [qtyMt, setQtyMt] = useState('');
  const [comment, setComment] = useState('');
  const [subRows, setSubRows] = useState<SubRowDraft[]>([
    {
      id: makeRowId(),
      unionName: '',
      recipientName: '',
      salesCenter: '',
      projectNo: '',
      projectName: '',
      cardCount: '',
      qtyMt: '',
    },
  ]);

  // Challan fields
  const [challanType, setChallanType] = useState<'মূল চালান' | 'আয়কর চালান'>('মূল চালান');
  const [dealerName, setDealerName] = useState('');
  const [bankName, setBankName] = useState('সোনালী ব্যাংক');
  const [challanAmount, setChallanAmount] = useState('');

  // DO Issue fields
  const [doNo, setDoNo] = useState('');
  const [doLsds, setDoLsds] = useState('');
  const [doUnion, setDoUnion] = useState('');
  const [doRecipient, setDoRecipient] = useState('');
  const [doSalesCenter, setDoSalesCenter] = useState('');
  const [doChallanNo, setDoChallanNo] = useState('');
  const [doChallanAmount, setDoChallanAmount] = useState('');

  // LSD fields
  const [lsdCommodity, setLsdCommodity] = useState<LsdCommodity>('চাল');
  const [lsdSectorId, setLsdSectorId] = useState('');
  const [lsdGodown, setLsdGodown] = useState('০১');
  const [lsdKhamarNo, setLsdKhamarNo] = useState('');
  const [lsdBagType, setLsdBagType] = useState<LsdBagType>('৫০ কেজি');
  const [lsdBags, setLsdBags] = useState('');
  const [lsdDeliveryType, setLsdDeliveryType] = useState<'do' | 'v-invoice' | 'crushing'>('do');
  const [lsdDoOrInvNo, setLsdDoOrInvNo] = useState('');
  const [lsdTargetKhamarId, setLsdTargetKhamarId] = useState('');
  const [lsdEmptyDirection, setLsdEmptyDirection] = useState<LsdEmptyBagDirection>('প্রাপ্তি');

  // Accounts fields
  const [accSectorCode, setAccSectorCode] = useState('');
  const [accVoucherNo, setAccVoucherNo] = useState('');
  const [accPayee, setAccPayee] = useState('');
  const [accTin, setAccTin] = useState('');
  const [accBin, setAccBin] = useState('');
  const [accBillTitle, setAccBillTitle] = useState('');
  const [accAmount, setAccAmount] = useState('');
  const [accVat, setAccVat] = useState('0');
  const [accTax, setAccTax] = useState('0');
  const [accItems, setAccItems] = useState<BillItemDraft[]>([
    { id: makeRowId(), desc: '', amt: '', qty: '', unit: '' },
  ]);
  const [accSalaryEmpName, setAccSalaryEmpName] = useState('');
  const [accSalaryMonth, setAccSalaryMonth] = useState('');

  // Duplicate memo guard modal
  const [dupModalMatch, setDupModalMatch] = useState<DuplicateMemoCheckResult | null>(null);
  const [dupConfirmedKey, setDupConfirmedKey] = useState<string>('');

  const lastRevisionRef = useRef<string>('');

  const persistOutbox = useCallback(
    (next: OfflineQueuedSubmission[]) => {
      outboxRef.current = next;
      setOfflineOutbox(next);
      void saveDurableEntryJson(`outbox_${user.id}`, next);
    },
    [user.id]
  );

  // Instant hydration from phone storage (IndexedDB + native Android filesDir)
  useEffect(() => {
    let active = true;
    void (async () => {
      const [cachedMaster, cachedSubs, cachedOutbox] = await Promise.all([
        loadDurableEntryJson<SharedMasterReferenceBundle>('master_ref_v1'),
        loadDurableEntryJson<PendingEntrySubmission[]>(`submissions_${user.id}`),
        loadDurableEntryJson<OfflineQueuedSubmission[]>(`outbox_${user.id}`),
      ]);
      if (!active) return;
      if (cachedMaster && typeof cachedMaster === 'object') {
        setMasterRef((prev) => prev || cachedMaster);
      }
      if (Array.isArray(cachedSubs)) {
        setSubmissions((prev) => (prev.length > 0 ? prev : cachedSubs));
      }
      if (Array.isArray(cachedOutbox)) {
        outboxRef.current = cachedOutbox;
        setOfflineOutbox(cachedOutbox);
      }
    })();
    return () => {
      active = false;
    };
  }, [user.id]);

  const loadWorkspaceData = useCallback(
    async (silent = false) => {
      if (!getCollabAuthToken() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        return;
      }
      if (!silent) setLoadingList(true);
      try {
        const [, mRef, subs] = await Promise.all([
          fetchCollabMe(),
          fetchMasterRef(),
          fetchSubmissions(),
        ]);
        if (mRef) {
          setMasterRef(mRef);
          void saveDurableEntryJson('master_ref_v1', mRef);
          if (mRef.defaultFiscalYear) setFy(mRef.defaultFiscalYear);
          if (mRef.lsdNames?.[0]) {
            setDoLsds((prev) => prev || mRef.lsdNames[0]);
          }
          if (mRef.lsdReceiptSectors?.[0]) {
            setLsdSectorId((prev) => prev || mRef.lsdReceiptSectors[0].id);
          }
          if (mRef.accountsSectors?.[0]) {
            setAccSectorCode((prev) => prev || mRef.accountsSectors[0].code);
          }
        }
        setSubmissions(subs);
        void saveDurableEntryJson(`submissions_${user.id}`, subs);
      } catch {
        // ignore transient offline read; cached phone records stay active
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [user.id]
  );

  const flushOfflineOutbox = useCallback(
    async (silent = false) => {
      if (flushingOutboxRef.current) return;
      if (outboxRef.current.length === 0) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (!getCollabAuthToken()) return;

      flushingOutboxRef.current = true;
      setFlushingOutbox(true);
      let remaining = [...outboxRef.current];
      let sentCount = 0;

      try {
        while (remaining.length > 0) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) break;
          if (!getCollabAuthToken()) break;
          const item = remaining[0];
          try {
            if (item.mode === 'resubmit' && item.targetSubmissionId) {
              await resubmitEntry(item.targetSubmissionId, item.data);
            } else {
              await submitPendingEntry(item.data);
            }
            remaining = remaining.slice(1);
            sentCount += 1;
            persistOutbox(remaining);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'সিঙ্ক ব্যর্থ হয়েছে।';
            remaining[0] = { ...item, syncError: msg };
            persistOutbox(remaining);
            if (!silent) {
              setFeedback({
                type: 'err',
                text: `অফলাইন এন্ট্রি পাঠাতে সমস্যা হয়েছে: ${msg}`,
              });
            }
            break;
          }
        }
        if (sentCount > 0) {
          await loadWorkspaceData(true);
          setFeedback({
            type: 'ok',
            text: `নেট সংযোগের পর ফোনের অফলাইন কিউ থেকে ${toBnDigits(sentCount)}টি এন্ট্রি সরাসরি অ্যাডমিনের কাছে জমা হয়েছে।`,
          });
        }
      } finally {
        flushingOutboxRef.current = false;
        setFlushingOutbox(false);
      }
    },
    [loadWorkspaceData, persistOutbox]
  );

  useEffect(() => {
    if (isOnline && getCollabAuthToken()) {
      void loadWorkspaceData(false);
      void flushOfflineOutbox(true);
    }
  }, [isOnline, loadWorkspaceData, flushOfflineOutbox]);

  useEffect(() => {
    let active = true;
    const pollForUpdates = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (outboxRef.current.length > 0 && getCollabAuthToken()) {
        await flushOfflineOutbox(true);
      }
      if (!getCollabAuthToken()) return;
      try {
        const st = await fetchCollabStatus();
        if (!active) return;
        const rev = st.revision || `${st.pendingCount}:${st.returnedCount}:${st.masterRefUpdatedAt || ''}`;
        if (lastRevisionRef.current && rev !== lastRevisionRef.current) {
          lastRevisionRef.current = rev;
          await loadWorkspaceData(true);
        } else if (!lastRevisionRef.current) {
          lastRevisionRef.current = rev;
        }
      } catch {
        // ignore transient offline checks
      }
    };

    const onWake = () => {
      if (document.visibilityState === 'visible') {
        void pollForUpdates();
      }
    };
    window.addEventListener('focus', onWake);
    window.addEventListener('online', onWake);
    document.addEventListener('visibilitychange', onWake);
    const intervalId = window.setInterval(() => {
      void pollForUpdates();
    }, 5000);

    return () => {
      active = false;
      window.removeEventListener('focus', onWake);
      window.removeEventListener('online', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(intervalId);
    };
  }, [loadWorkspaceData, flushOfflineOutbox]);

  const fallbackAccounts = useMemo(
    () => ensureAccountsData(localFallbackDb.accounts, localFallbackDb.officer),
    [localFallbackDb.accounts, localFallbackDb.officer]
  );

  const effectiveMaster = useMemo(() => {
    return {
      officeLine1: masterRef?.officeLine1 || localFallbackDb.officer.officeLine1,
      officePlace: masterRef?.officePlace || localFallbackDb.officer.officerPlace,
      unions: masterRef?.unions || localFallbackDb.officer.unions,
      lsdNames: masterRef?.lsdNames || localFallbackDb.officer.lsdNames || ['শিকারপুর এলএসডি'],
      defaultGodowns: masterRef?.defaultGodowns || localFallbackDb.lsdSettings?.defaultGodowns || ['০১', '০২'],
      ministryAllocations: masterRef?.ministryAllocations || localFallbackDb.ministryAllocations,
      dcAllocations: masterRef?.dcAllocations || localFallbackDb.dcAllocations,
      projects: masterRef?.projects || localFallbackDb.projects,
      unoSuballocations: masterRef?.unoSuballocations || localFallbackDb.unoSuballocations,
      dealerSuballocations: masterRef?.dealerSuballocations || localFallbackDb.dealerSuballocations,
      foodDealers: masterRef?.foodDealers || localFallbackDb.foodDealers,
      omsDealers: masterRef?.omsDealers || localFallbackDb.omsDealers,
      chairmen: masterRef?.chairmen || localFallbackDb.chairmen,
      fireServices: masterRef?.fireServices || localFallbackDb.fireServices,
      millers: masterRef?.millers || localFallbackDb.millers,
      lsdReceiptSectors: masterRef?.lsdReceiptSectors || localFallbackDb.lsdReceiptSectors || [],
      lsdKhamars: masterRef?.lsdKhamars || localFallbackDb.lsdKhamars || [],
      accountsSectors: masterRef?.accountsSectors || fallbackAccounts.sectors,
      accountsPayMaster: masterRef?.accountsPayMaster || fallbackAccounts.payMaster,
    };
  }, [masterRef, localFallbackDb, fallbackAccounts]);

  // Build synthetic AllocationDatabase for duplicate memo checking
  const syntheticDupDb = useMemo((): AllocationDatabase => {
    return {
      ...localFallbackDb,
      ministryAllocations: effectiveMaster.ministryAllocations as AllocationDatabase['ministryAllocations'],
      dcAllocations: effectiveMaster.dcAllocations as AllocationDatabase['dcAllocations'],
      projects: effectiveMaster.projects as AllocationDatabase['projects'],
      unoSuballocations: effectiveMaster.unoSuballocations as AllocationDatabase['unoSuballocations'],
      dealerSuballocations: effectiveMaster.dealerSuballocations as AllocationDatabase['dealerSuballocations'],
    };
  }, [effectiveMaster, localFallbackDb]);

  const inlineDupMatch = useMemo(() => {
    if (branch !== 'upazila') return null;
    if (!['ministry', 'dc', 'uno', 'ucf'].includes(entryKind)) return null;
    if (!memoNo.trim()) return null;
    return findMemoUsageInCategory(syntheticDupDb, {
      category,
      memoNo,
      stage: entryKind as 'ministry' | 'dc' | 'uno' | 'ucf',
      ignoreSourceMemoMatch: sourceMemo,
    });
  }, [branch, category, entryKind, memoNo, sourceMemo, syntheticDupDb]);

  const returnedCount = useMemo(
    () => submissions.filter((s) => s.status === 'returned').length,
    [submissions]
  );
  const pendingCount = useMemo(
    () => submissions.filter((s) => s.status === 'pending').length + offlineOutbox.length,
    [submissions, offlineOutbox.length]
  );

  useEffect(() => {
    onCountsChange?.({ pending: pendingCount, returned: returnedCount });
  }, [pendingCount, returnedCount, onCountsChange]);

  const resetFormFields = () => {
    setEditingSubmission(null);
    setScannedPages([]);
    setMemoNo('');
    setEntryDate(todayIsoDate());
    setSourceMemo('');
    setQtyMt('');
    setPhase('0');
    setComment('');
    setSubRows([
      {
        id: makeRowId(),
        unionName: '',
        recipientName: '',
        salesCenter: '',
        projectNo: '',
        projectName: '',
        cardCount: '',
        qtyMt: '',
      },
    ]);
    setChallanAmount('');
    setDealerName('');
    setDoNo('');
    setDoUnion('');
    setDoRecipient('');
    setDoSalesCenter('');
    setDoChallanNo('');
    setDoChallanAmount('');
    setLsdKhamarNo('');
    setLsdBags('');
    setLsdDoOrInvNo('');
    setAccVoucherNo('');
    setAccPayee('');
    setAccTin('');
    setAccBin('');
    setAccBillTitle('');
    setAccAmount('');
    setAccVat('0');
    setAccTax('0');
    setAccItems([{ id: makeRowId(), desc: '', amt: '', qty: '', unit: '' }]);
    setAccSalaryEmpName('');
    setAccSalaryMonth('');
    setDupConfirmedKey('');
  };

  const applySmartScanResult = (
    res: UniversalSmartScanResult,
    attachedPages: ScannedAttachmentPage[]
  ) => {
    setActiveTab('new');
    setEditingSubmission(null);
    setBranch(res.branch);
    setScannedPages(attachedPages);

    const matchedCat =
      allowedCategories.find((c) => c === res.categoryHint) ||
      allowedCategories.find((c) => res.categoryHint?.includes(c)) ||
      allowedCategories[0] ||
      'খাদ্য বান্ধব';
    setCategory(matchedCat);

    const looksLikeProjectText = (s: string) =>
      /(রাস্তা|সড়ক|মাটি|সংস্কার|মেরামত|কালভার্ট|ব্রিজ|সেতু|মসজিদ|মাদ্রাসা|স্কুল|বিদ্যালয়|মন্দির|গির্জা|ঈদগাহ|কবরস্থান|শ্মশান|নির্মাণ|উন্নয়ন|প্রকল্প|খাল|পুকুর|হাট|বাজার|আশ্রয়ণ|মাঠ|হল|ঘর|সোলার|নলকূপ|ড্রেন)/i.test(
        s || ''
      );

    const isProjCat = Boolean(CATEGORY_BY_NAME[matchedCat]?.supportsProjects);
    const hasScannedProjects =
      Array.isArray(res.allocations) &&
      res.allocations.some(
        (a) =>
          (a.projectName || '').trim() ||
          (a.projectNo || '').trim() ||
          looksLikeProjectText(a.recipientName || '')
      );

    let effectiveKind: RbacEntryKind = res.entryKind;
    if (res.branch === 'upazila' && (isProjCat || hasScannedProjects)) {
      if (res.entryKind === 'ucf') {
        effectiveKind = 'uno';
      } else if (res.entryKind === 'ministry' && hasScannedProjects && res.sourceMemoHint) {
        effectiveKind = 'dc';
      }
    }
    setEntryKind(effectiveKind);

    if (res.memoNo) setMemoNo(res.memoNo);
    if (res.memoDateIso) setEntryDate(res.memoDateIso);
    if (res.sourceMemoHint) setSourceMemo(res.sourceMemoHint);
    if (res.grain && GRAIN_OPTIONS.includes(res.grain as GrainType)) {
      setGrain(res.grain as GrainType);
    } else if (CATEGORY_BY_NAME[matchedCat]?.defaultGrain) {
      setGrain(CATEGORY_BY_NAME[matchedCat].defaultGrain as GrainType);
    }
    if (res.phase) setPhase(String(res.phase));
    if (res.allocationQtyMt > 0) setQtyMt(String(res.allocationQtyMt));
    if (res.comment) setComment(res.comment);

    if (Array.isArray(res.allocations) && res.allocations.length > 0) {
      setSubRows(
        res.allocations.map((a, idx) => {
          let projName = (a.projectName || '').trim();
          let recName = (a.recipientName || '').trim();
          if (!projName && (isProjCat || effectiveKind === 'dc' || effectiveKind === 'uno')) {
            if (looksLikeProjectText(recName)) {
              projName = recName;
              recName = '';
            } else if (res.allocations.length === 1 && looksLikeProjectText(res.comment || '')) {
              projName = (res.comment || '').trim();
            }
          }
          return {
            id: makeRowId(),
            unionName: a.unionName || '',
            recipientName: recName,
            salesCenter: a.salesCenter || '',
            projectNo: (a.projectNo || '').trim() || (projName ? toBnDigits(String(idx + 1)) : ''),
            projectName: projName,
            cardCount: a.cardCount ? String(a.cardCount) : '',
            qtyMt: a.allocationQtyMt ? String(a.allocationQtyMt) : '',
          };
        })
      );
    } else if (
      (effectiveKind === 'dc' || effectiveKind === 'uno') &&
      (res.comment || '').trim() &&
      res.allocationQtyMt > 0
    ) {
      setSubRows([
        {
          id: makeRowId(),
          unionName: '',
          recipientName: '',
          salesCenter: '',
          projectNo: '১',
          projectName: res.comment.trim(),
          cardCount: '',
          qtyMt: String(res.allocationQtyMt),
        },
      ]);
    }

    if (res.challan) {
      if (res.challan.challanNo) setMemoNo(res.challan.challanNo);
      if (res.challan.challanDateIso) setEntryDate(res.challan.challanDateIso);
      if (res.challan.challanType) setChallanType(res.challan.challanType);
      if (res.challan.depositorName) setDealerName(res.challan.depositorName);
      if (res.challan.bankName) setBankName(res.challan.bankName);
      if (res.challan.amountTaka > 0) setChallanAmount(String(res.challan.amountTaka));
    }

    if (res.accountsBill) {
      const b = res.accountsBill;
      if (b.voucherNo) setAccVoucherNo(b.voucherNo);
      if (b.payeeName) setAccPayee(b.payeeName);
      if (b.tin) setAccTin(b.tin);
      if (b.bin) setAccBin(b.bin);
      if (b.billTitle) setAccBillTitle(b.billTitle);
      if (b.totalBillAmount > 0) setAccAmount(String(b.totalBillAmount));
      if (b.vatAmount > 0) setAccVat(String(b.vatAmount));
      if (b.taxAmount > 0) setAccTax(String(b.taxAmount));
      const matchedSec = effectiveMaster.accountsSectors.find(
        (s) => s.code === b.sectorCodeHint || b.sectorCodeHint?.includes(s.code)
      );
      if (matchedSec) setAccSectorCode(matchedSec.code);
      if (Array.isArray(b.items) && b.items.length > 0) {
        setAccItems(
          b.items.map((it) => ({
            id: makeRowId(),
            desc: it.desc || '',
            amt: it.amt ? String(it.amt) : '',
            qty: it.qty && it.qty > 0 ? String(it.qty) : '',
            unit: it.unit || '',
          }))
        );
      }
    }

    if (res.accountsAllot) {
      const a = res.accountsAllot;
      if (a.allotNo) setMemoNo(a.allotNo);
      if (a.allotAmount > 0) setAccAmount(String(a.allotAmount));
      const matchedSec = effectiveMaster.accountsSectors.find(
        (s) => s.code === a.sectorCodeHint || a.sectorCodeHint?.includes(s.code)
      );
      if (matchedSec) setAccSectorCode(matchedSec.code);
    }

    if (res.lsdKhamar) {
      const k = res.lsdKhamar;
      if (k.commodity) setLsdCommodity(k.commodity);
      if (k.godownNo) setLsdGodown(k.godownNo);
      if (k.khamarNo) setLsdKhamarNo(k.khamarNo);
      if (k.bagType) setLsdBagType(k.bagType);
      if (k.bags > 0) setLsdBags(String(k.bags));
      if (k.qtyMt > 0) setQtyMt(String(k.qtyMt));
      if (k.receiptDateIso) setEntryDate(k.receiptDateIso);
      const matchedSec = effectiveMaster.lsdReceiptSectors.find(
        (s) => s.name.includes(k.sectorHint) || k.sectorHint?.includes(s.name)
      );
      if (matchedSec) setLsdSectorId(matchedSec.id);
    }

    setFeedback({
      type: 'ok',
      text: `AI স্ক্যানের তথ্য ফর্মে বসানো হয়েছে (${RBAC_PERMISSION_LIST.find((p) => p.key === res.entryKind)?.label || res.entryKind})। যাচাই করে অ্যাডমিনের অনুমোদনের জন্য পাঠান।`,
    });
  };

  const loadReturnedSubmissionForEdit = (sub: PendingEntrySubmission) => {
    setEditingSubmission(sub);
    setActiveTab('new');
    setBranch(sub.branch);
    setEntryKind(sub.entryKind);
    if (sub.category) setCategory(sub.category);
    if (sub.fy) setFy(sub.fy);
    setMemoNo(sub.memoNo || '');
    setEntryDate(sub.entryDate || todayIsoDate());
    setScannedPages(sub.scannedPages || []);
    const p = sub.payload || {};

    if (typeof p.sourceMemo === 'string') setSourceMemo(p.sourceMemo);
    if (typeof p.grain === 'string') setGrain(p.grain as GrainType);
    if (p.phase !== undefined) setPhase(String(p.phase));
    if (p.allocationQty !== undefined) setQtyMt(String(p.allocationQty));
    if (typeof p.comment === 'string') setComment(p.comment);

    if (Array.isArray(p.rows)) {
      setSubRows(
        (p.rows as Array<Record<string, unknown>>).map((r) => ({
          id: makeRowId(),
          unionName: String(r.unionName || ''),
          recipientName: String(r.recipientName || r.dealerName || ''),
          salesCenter: String(r.salesCenter || ''),
          projectNo: String(r.projectNo || ''),
          projectName: String(r.projectName || ''),
          cardCount: r.cardCount ? String(r.cardCount) : '',
          qtyMt: r.allocationQty ? String(r.allocationQty) : '',
        }))
      );
    }

    if (sub.entryKind === 'challan') {
      setChallanType((p.challanType as 'মূল চালান' | 'আয়কর চালান') || 'মূল চালান');
      setDealerName(String(p.dealerName || ''));
      setBankName(String(p.bankName || 'সোনালী ব্যাংক'));
      setChallanAmount(String(p.depositedAmount || p.recordedAmount || ''));
    } else if (sub.entryKind === 'do') {
      setDoNo(String(p.doNo || ''));
      setDoLsds(String(p.lsdName || ''));
      setDoUnion(String(p.unionName || ''));
      setDoRecipient(String(p.recipientName || ''));
      setDoSalesCenter(String(p.salesCenter || ''));
      setDoChallanNo(String(p.challanNo || ''));
      setDoChallanAmount(String(p.challanAmount || ''));
    } else if (sub.entryKind === 'lsd_khamar') {
      setLsdCommodity((p.commodity as LsdCommodity) || 'চাল');
      setLsdSectorId(String(p.sectorId || ''));
      setLsdGodown(String(p.godownNo || '০১'));
      setLsdKhamarNo(String(p.khamarNo || ''));
      setLsdBagType((p.bagType as LsdBagType) || '৫০ কেজি');
      setLsdBags(String(p.initialBags || ''));
      setQtyMt(String(p.initialQty || ''));
    } else if (sub.entryKind === 'lsd_delivery') {
      setLsdDeliveryType((p.deliveryType as 'do' | 'v-invoice' | 'crushing') || 'do');
      setLsdCommodity((p.commodity as LsdCommodity) || 'চাল');
      setLsdDoOrInvNo(String(p.doNo || p.vInvoiceNo || ''));
      setDoRecipient(String(p.recipientName || ''));
      setLsdTargetKhamarId(String(p.khamarId || ''));
      setQtyMt(String(p.totalRequestedQty || ''));
    } else if (sub.entryKind === 'lsd_empty_bag') {
      setLsdGodown(String(p.godownNo || '০১'));
      setLsdBagType((p.bagType as LsdBagType) || '৫০ কেজি');
      setLsdEmptyDirection((p.direction as LsdEmptyBagDirection) || 'প্রাপ্তি');
      setLsdBags(String(p.bags || ''));
      setComment(String(p.sourceOrNote || ''));
    } else if (sub.entryKind === 'lsd_shortfall') {
      setLsdTargetKhamarId(String(p.khamarId || ''));
      setQtyMt(String(p.shortfallQty || ''));
      setComment(String(p.shortfallNote || ''));
    } else if (sub.entryKind === 'acc_allot') {
      setAccSectorCode(String(p.code || ''));
      setMemoNo(String(p.allotNo || sub.memoNo || ''));
      setAccAmount(String(p.allot || ''));
    } else if (sub.entryKind === 'acc_bill') {
      setAccSectorCode(String(p.code || ''));
      setAccVoucherNo(String(p.voucher || ''));
      setAccPayee(String(p.payee || ''));
      setAccTin(String(p.tin || ''));
      setAccBin(String(p.bin || ''));
      setAccBillTitle(String(p.title || ''));
      setAccVat(String(p.vat || '0'));
      setAccTax(String(p.tax || '0'));
      if (Array.isArray(p.items)) {
        setAccItems(
          (p.items as Array<{ desc?: string; amt?: number; qty?: number; unit?: string }>).map((it) => ({
            id: makeRowId(),
            desc: it.desc || '',
            amt: it.amt ? String(it.amt) : '',
            qty: it.qty && Number(it.qty) > 0 ? String(it.qty) : '',
            unit: typeof it.unit === 'string' ? it.unit : '',
          }))
        );
      }
    } else if (sub.entryKind === 'acc_salary') {
      setAccSectorCode(String(p.code || ''));
      setAccSalaryEmpName(String(p.employeeName || ''));
      setAccSalaryMonth(String(p.salaryMonth || ''));
      setAccAmount(String(p.grossAmount || ''));
      setComment(String(p.note || ''));
    }
    setFeedback({
      type: 'ok',
      text: 'ফেরত পাঠানো এন্ট্রিটি সম্পাদনার জন্য খোলা হয়েছে। সংশোধন করে পুনরায় অ্যাডমিনের কাছে পাঠান।',
    });
  };

  const handleAttachManualFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    try {
      const list = Array.from(files).slice(0, 6 - scannedPages.length);
      const next: ScannedAttachmentPage[] = [];
      for (const f of list) {
        next.push(await compressLetterPageForArchive(f));
      }
      setScannedPages((prev) => [...prev, ...next].slice(0, 6));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ফাইল যুক্ত করা যায়নি।',
      });
    }
  };

  const buildSubmissionData = (): {
    ok: boolean;
    error?: string;
    summaryTitle: string;
    summaryQtyOrAmt: string;
    memoNoClean: string;
    payload: Record<string, unknown>;
    includeCategory: boolean;
  } => {
    const cleanMemo = memoNo.trim();
    const totalSubQty = subRows.reduce((s, r) => s + parseNum(r.qtyMt), 0);
    const mainQty = parseNum(qtyMt) || totalSubQty;

    if (entryKind === 'ministry') {
      if (!cleanMemo || !(mainQty > 0)) {
        return {
          ok: false,
          error: 'মন্ত্রণালয়ের স্মারক নম্বর ও বরাদ্দের পরিমাণ (মে.টন) দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: true,
        };
      }
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: cleanMemo,
        summaryTitle: `মন্ত্রণালয় বরাদ্দ · ${category} (স্মারক: ${toBnDigits(cleanMemo)})`,
        summaryQtyOrAmt: `${formatBnQty(mainQty, category)} মে.টন (${grain})`,
        payload: {
          category,
          memoNo: cleanMemo,
          memoDate: entryDate,
          allocationQty: mainQty,
          grain,
          phase: parseNum(phase) || 0,
          comment: comment.trim(),
        },
      };
    }

    if (entryKind === 'dc') {
      const validRows = subRows.filter(
        (r) => parseNum(r.qtyMt) > 0 && (r.projectName || r.projectNo || r.recipientName)
      );
      if (!cleanMemo || !(mainQty > 0)) {
        return {
          ok: false,
          error: 'ডিসি স্মারক নম্বর ও বরাদ্দের পরিমাণ দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: true,
        };
      }
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: cleanMemo,
        summaryTitle: `ডিসি বরাদ্দ · ${category} (ডিসি স্মারক: ${toBnDigits(cleanMemo)})`,
        summaryQtyOrAmt: `${formatBnQty(mainQty, category)} মে.টন${validRows.length > 0 ? ` · ${toBnDigits(validRows.length)} প্রকল্প` : ''}`,
        payload: {
          category,
          ministryMemo: sourceMemo.trim(),
          dcMemo: cleanMemo,
          dcMemoDate: entryDate,
          allocationQty: mainQty,
          comment: comment.trim(),
          rows: validRows.map((r) => ({
            projectNo: r.projectNo.trim(),
            projectName: r.projectName.trim(),
            presidentName: r.recipientName.trim(),
            unionName: r.unionName.trim(),
            allocationQty: parseNum(r.qtyMt),
          })),
        },
      };
    }

    if (entryKind === 'uno') {
      const validRows = subRows.filter(
        (r) => parseNum(r.qtyMt) > 0 && (r.recipientName || r.unionName || r.projectName || r.projectNo)
      );
      if (!cleanMemo || validRows.length === 0) {
        return {
          ok: false,
          error: 'ইউএনও স্মারক নম্বর এবং অন্তত একজন প্রাপক/ইউনিয়নের সারি যোগ করুন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: true,
        };
      }
      const sumQty = validRows.reduce((s, r) => s + parseNum(r.qtyMt), 0);
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: cleanMemo,
        summaryTitle: `ইউএনও উপবরাদ্দ · ${category} (${toBnDigits(validRows.length)} জন প্রাপক)`,
        summaryQtyOrAmt: `${formatBnQty(sumQty, category)} মে.টন`,
        payload: {
          category,
          sourceMemo: sourceMemo.trim(),
          unoMemo: cleanMemo,
          unoDate: entryDate,
          comment: comment.trim(),
          rows: validRows.map((r) => ({
            unionName: r.unionName.trim(),
            recipientName: r.recipientName.trim(),
            projectNo: r.projectNo.trim(),
            projectName: r.projectName.trim(),
            allocationQty: parseNum(r.qtyMt),
          })),
        },
      };
    }

    if (entryKind === 'ucf') {
      const validRows = subRows.filter((r) => parseNum(r.qtyMt) > 0 && r.recipientName.trim());
      if (validRows.length === 0) {
        return {
          ok: false,
          error: 'কমপক্ষে একজন ডিলার/প্রাপক ও পরিমাণ যোগ করুন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: true,
        };
      }
      const sumQty = validRows.reduce((s, r) => s + parseNum(r.qtyMt), 0);
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: cleanMemo || sourceMemo.trim(),
        summaryTitle: `ইউসিএফ উপবরাদ্দ · ${category} (${toBnDigits(validRows.length)} জন)`,
        summaryQtyOrAmt: `${formatBnQty(sumQty, category)} মে.টন`,
        payload: {
          category,
          sourceMemo: sourceMemo.trim(),
          unoMemo: cleanMemo || sourceMemo.trim(),
          unoDate: entryDate,
          comment: comment.trim(),
          rows: validRows.map((r) => ({
            dealerName: r.recipientName.trim(),
            unionName: r.unionName.trim(),
            salesCenter: r.salesCenter.trim(),
            cardCount: parseNum(r.cardCount) || 0,
            allocationQty: parseNum(r.qtyMt),
          })),
        },
      };
    }

    if (entryKind === 'challan') {
      const amt = parseNum(challanAmount);
      if (!cleanMemo || !dealerName.trim() || !(amt > 0)) {
        return {
          ok: false,
          error: 'চালান নম্বর, ডিলার/প্রতিষ্ঠানের নাম এবং জমা টাকা দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: true,
        };
      }
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: cleanMemo,
        summaryTitle: `${challanType} · ${dealerName.trim()} (${category})`,
        summaryQtyOrAmt: `${formatBnMoney(amt)} টাকা`,
        payload: {
          category,
          challanNo: cleanMemo,
          challanDate: entryDate,
          challanType,
          dealerName: dealerName.trim(),
          bankName: bankName.trim() || 'সোনালী ব্যাংক',
          recordedAmount: amt,
          depositedAmount: amt,
          allocationQty: parseNum(qtyMt) || 0,
          note: comment.trim(),
        },
      };
    }

    if (entryKind === 'do') {
      const q = parseNum(qtyMt);
      if (!doNo.trim() || !doRecipient.trim() || !(q > 0)) {
        return {
          ok: false,
          error: 'ডিও নম্বর, প্রাপকের নাম ও পরিমাণ (মে.টন) দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: doNo.trim(),
          payload: {},
          includeCategory: true,
        };
      }
      return {
        ok: true,
        includeCategory: true,
        memoNoClean: doNo.trim(),
        summaryTitle: `ডিও ইস্যু নং ${toBnDigits(doNo.trim())} · ${doRecipient.trim()} (${category})`,
        summaryQtyOrAmt: `${formatBnQty(q, category)} মে.টন`,
        payload: {
          doNo: doNo.trim(),
          issueDate: entryDate,
          lsdName: doLsds || effectiveMaster.lsdNames[0] || 'শিকারপুর এলএসডি',
          category,
          grain,
          unionName: doUnion.trim(),
          recipientName: doRecipient.trim(),
          salesCenter: doSalesCenter.trim(),
          allocationQty: q,
          ministryMemo: sourceMemo.trim(),
          unoMemo: cleanMemo,
          challanNo: doChallanNo.trim(),
          challanAmount: parseNum(doChallanAmount) || 0,
          comment: comment.trim(),
        },
      };
    }

    if (entryKind === 'lsd_khamar') {
      const bags = parseNum(lsdBags);
      const q = parseNum(qtyMt);
      if (!lsdKhamarNo.trim() || !(q > 0)) {
        return {
          ok: false,
          error: 'খামাল নম্বর ও শস্যের পরিমাণ (মে.টন) দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: lsdKhamarNo.trim(),
          payload: {},
          includeCategory: false,
        };
      }
      const sec = effectiveMaster.lsdReceiptSectors.find((s) => s.id === lsdSectorId);
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: lsdKhamarNo.trim(),
        summaryTitle: `এলএসডি খামাল নং ${toBnDigits(lsdKhamarNo.trim())} (${lsdCommodity} · গোডাউন ${lsdGodown})`,
        summaryQtyOrAmt: `${toBnDigits(bags)} বস্তা · ${formatBnQty(q)} মে.টন`,
        payload: {
          commodity: lsdCommodity,
          sectorId: sec?.id || lsdSectorId,
          sectorName: sec?.name || 'ভি ইনভয়েস',
          godownNo: lsdGodown,
          khamarNo: lsdKhamarNo.trim(),
          receiptDate: entryDate,
          bagType: lsdBagType,
          initialBags: bags,
          initialQty: q,
          comment: comment.trim(),
        },
      };
    }

    if (entryKind === 'lsd_delivery') {
      const q = parseNum(qtyMt);
      if (!lsdDoOrInvNo.trim() || !(q > 0) || !lsdTargetKhamarId) {
        return {
          ok: false,
          error: 'ডিও/ভি-ইনভয়েস নং, খামাল নির্বাচন ও বিতরণের পরিমাণ দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: lsdDoOrInvNo.trim(),
          payload: {},
          includeCategory: false,
        };
      }
      const kh = effectiveMaster.lsdKhamars.find((k) => k.id === lsdTargetKhamarId);
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: lsdDoOrInvNo.trim(),
        summaryTitle: `এলএসডি বিতরণ · ${lsdDeliveryType === 'do' ? 'ডিও' : lsdDeliveryType === 'v-invoice' ? 'ভি ইনভয়েস' : 'ক্রাশিং'} নং ${toBnDigits(lsdDoOrInvNo.trim())}`,
        summaryQtyOrAmt: `${formatBnQty(q)} মে.টন (${kh ? `খামাল ${toBnDigits(kh.khamarNo)}` : lsdCommodity})`,
        payload: {
          deliveryType: lsdDeliveryType,
          deliveryDate: entryDate,
          doNo: lsdDoOrInvNo.trim(),
          vInvoiceNo: lsdDeliveryType === 'v-invoice' ? lsdDoOrInvNo.trim() : '',
          category: lsdDeliveryType === 'do' ? category : lsdDeliveryType === 'v-invoice' ? 'অন্য কেন্দ্রে প্রেরণ' : 'ধান ক্রাশিং',
          commodity: lsdCommodity,
          recipientName: doRecipient.trim() || 'প্রাপক',
          totalRequestedQty: q,
          khamarId: lsdTargetKhamarId,
          khamarNo: kh?.khamarNo || '',
          godownNo: kh?.godownNo || lsdGodown,
          note: comment.trim(),
        },
      };
    }

    if (entryKind === 'lsd_empty_bag') {
      const bags = parseNum(lsdBags);
      if (!(bags > 0)) {
        return {
          ok: false,
          error: 'খালি বস্তার সংখ্যা দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: '',
          payload: {},
          includeCategory: false,
        };
      }
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: '',
        summaryTitle: `খালি বস্তা ${lsdEmptyDirection} (${lsdBagType} · গোডাউন ${lsdGodown})`,
        summaryQtyOrAmt: `${toBnDigits(bags)} টি বস্তা`,
        payload: {
          godownNo: lsdGodown,
          bagType: lsdBagType,
          entryDate,
          direction: lsdEmptyDirection,
          bags,
          sourceOrNote: comment.trim(),
        },
      };
    }

    if (entryKind === 'lsd_shortfall') {
      const q = parseNum(qtyMt);
      if (!lsdTargetKhamarId || !(q > 0)) {
        return {
          ok: false,
          error: 'খামাল নির্বাচন ও ঘাটতির পরিমাণ (মে.টন) দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: '',
          payload: {},
          includeCategory: false,
        };
      }
      const kh = effectiveMaster.lsdKhamars.find((k) => k.id === lsdTargetKhamarId);
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: kh?.khamarNo || '',
        summaryTitle: `গুদাম ঘাটতি সমন্বয় · খামাল ${toBnDigits(kh?.khamarNo || '')}`,
        summaryQtyOrAmt: `${formatBnQty(q)} মে.টন`,
        payload: {
          khamarId: lsdTargetKhamarId,
          shortfallQty: q,
          shortfallDate: entryDate,
          shortfallNote: comment.trim() || 'গুদাম ঘাটতি',
        },
      };
    }

    if (entryKind === 'acc_allot') {
      const amt = parseNum(accAmount);
      if (!accSectorCode || !cleanMemo || !(amt > 0)) {
        return {
          ok: false,
          error: 'অর্থনৈতিক কোড, মঞ্জুরি/বরাদ্দ নং ও টাকার পরিমাণ দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: cleanMemo,
          payload: {},
          includeCategory: false,
        };
      }
      const sec = effectiveMaster.accountsSectors.find((s) => s.code === accSectorCode);
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: cleanMemo,
        summaryTitle: `অর্থবরাদ্দ প্রাপ্তি · ${accSectorCode} (${sec?.name || ''})`,
        summaryQtyOrAmt: `${formatBnMoney(amt)} টাকা`,
        payload: {
          fy,
          code: accSectorCode,
          date: formatBnDate(entryDate),
          allotNo: cleanMemo,
          allot: amt,
          note: comment.trim(),
        },
      };
    }

    if (entryKind === 'acc_bill') {
      const validItems = accItems
        .map((it) => {
          const qtyVal = parseNum(it.qty);
          const cleanUnit = it.unit.trim();
          return {
            desc: it.desc.trim(),
            amt: parseNum(it.amt),
            ...(qtyVal > 0 ? { qty: Math.round(qtyVal * 100) / 100 } : {}),
            ...(cleanUnit ? { unit: cleanUnit } : {}),
          };
        })
        .filter((it) => it.desc && it.amt > 0);
      const total = validItems.reduce((s, it) => s + it.amt, 0) || parseNum(accAmount);
      if (!accSectorCode || !(total > 0)) {
        return {
          ok: false,
          error: 'অর্থনৈতিক কোড ও বিলের টাকার বিবরণ দিন।',
          summaryTitle: '',
          summaryQtyOrAmt: '',
          memoNoClean: accVoucherNo.trim(),
          payload: {},
          includeCategory: false,
        };
      }
      return {
        ok: true,
        includeCategory: false,
        memoNoClean: accVoucherNo.trim(),
        summaryTitle: `টি.আর.-২১ বিল (${accSectorCode}) · ${accPayee.trim() || accBillTitle.trim() || 'ভাউচার'}`,
        summaryQtyOrAmt: `${formatBnMoney(total)} টাকা`,
        payload: {
          fy,
          code: accSectorCode,
          title: accBillTitle.trim() || 'দাপ্তরিক ব্যয় বিল',
          voucher: accVoucherNo.trim(),
          voucherDate: formatBnDate(entryDate),
          payee: accPayee.trim(),
          tin: accTin.trim(),
          bin: accBin.trim(),
          vat: parseNum(accVat) || 0,
          tax: parseNum(accTax) || 0,
          items: validItems.length > 0 ? validItems : [{ desc: accBillTitle.trim() || 'বিল বাবদ', amt: total }],
          totalAmount: total,
        },
      };
    }

    // acc_salary
    const salAmt = parseNum(accAmount);
    if (!accSalaryEmpName.trim() || !(salAmt > 0)) {
      return {
        ok: false,
        error: 'কর্মচারীর নাম ও বেতন বিলের পরিমাণ দিন।',
        summaryTitle: '',
        summaryQtyOrAmt: '',
        memoNoClean: cleanMemo,
        payload: {},
        includeCategory: false,
      };
    }
    return {
      ok: true,
      includeCategory: false,
      memoNoClean: cleanMemo,
      summaryTitle: `বেতন বিল/মাস্টার · ${accSalaryEmpName.trim()} (${accSalaryMonth.trim() || 'মাসিক'})`,
      summaryQtyOrAmt: `${formatBnMoney(salAmt)} টাকা`,
      payload: {
        fy,
        code: accSectorCode || '3111101',
        employeeName: accSalaryEmpName.trim(),
        salaryMonth: accSalaryMonth.trim(),
        grossAmount: salAmt,
        entryDate: formatBnDate(entryDate),
        note: comment.trim(),
      },
    };
  };

  const executeSubmitToPending = async () => {
    const built = buildSubmissionData();
    if (!built.ok) {
      setFeedback({ type: 'err', text: built.error || 'তথ্য অসম্পূর্ণ।' });
      return;
    }

    const submissionData: OfflineQueuedSubmission['data'] = {
      branch,
      entryKind,
      ...(built.includeCategory ? { category } : {}),
      fy,
      memoNo: built.memoNoClean,
      entryDate,
      summaryTitle: built.summaryTitle,
      summaryQtyOrAmt: built.summaryQtyOrAmt,
      payload: built.payload,
      scannedPages,
    };

    const enqueueLocally = (reasonText: string) => {
      const queued: OfflineQueuedSubmission = {
        localId: `off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        mode: editingSubmission ? 'resubmit' : 'create',
        ...(editingSubmission ? { targetSubmissionId: editingSubmission.id } : {}),
        queuedAt: new Date().toISOString(),
        data: submissionData,
      };
      persistOutbox([queued, ...outboxRef.current]);
      resetFormFields();
      setFeedback({
        type: 'ok',
        text: reasonText,
      });
    };

    if (!isOnline || !getCollabAuthToken()) {
      enqueueLocally(
        'অফলাইন মোডে এন্ট্রিটি ফোনের স্টোরেজে সংরক্ষিত হয়েছে — নেট সংযোগ ও সেশন চালু হলেই স্বয়ংক্রিয়ভাবে অ্যাডমিনের কাছে জমা হবে।'
      );
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      if (editingSubmission) {
        await resubmitEntry(editingSubmission.id, submissionData);
        setFeedback({
          type: 'ok',
          text: 'সংশোধিত এন্ট্রিটি পুনরায় অ্যাডমিনের অনুমোদনের জন্য পাঠানো হয়েছে।',
        });
      } else {
        await submitPendingEntry(submissionData);
        setFeedback({
          type: 'ok',
          text: 'এন্ট্রি সফলভাবে অ্যাডমিনের পেন্ডিং অনুমোদনের তালিকায় জমা হয়েছে। অ্যাডমিন অনুমোদন করলে এটি মূল শিটে যুক্ত হবে।',
        });
      }
      resetFormFields();
      await loadWorkspaceData();
    } catch (err) {
      if (isLikelyOfflineNetworkError(err)) {
        enqueueLocally(
          'সার্ভার সংযোগ না পাওয়ায় এন্ট্রিটি ফোনের অফলাইন কিউ-তে সেভ রাখা হয়েছে — নেট ফিরলেই অটো জমা হবে।'
        );
      } else {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'এন্ট্রি জমা দেওয়া যায়নি।',
        });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inlineDupMatch && inlineDupMatch.usages.length > 0) {
      const key = `${entryKind}::${category}::${inlineDupMatch.normalizedKey}`;
      if (dupConfirmedKey !== key) {
        setDupModalMatch(inlineDupMatch);
        return;
      }
    }
    await executeSubmitToPending();
  };

  const filteredHistory = useMemo(() => {
    if (historyFilter === 'all') return submissions;
    return submissions.filter((s) => s.status === historyFilter);
  }, [submissions, historyFilter]);

  return (
    <div
      className={
        embeddedShell ? 'text-slate-900 pb-24' : 'min-h-screen bg-slate-100 text-slate-900'
      }
    >
      {/* Entry User Top Bar (hidden when inside EntryPortalShell) */}
      {!embeddedShell && (
        <header className="sticky top-0 z-30 bg-gradient-to-r from-[#0D6E4E] to-[#074E38] text-white border-b border-emerald-900/40 shadow-sm">
          <div className="max-w-5xl mx-auto px-3 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2.5">
            <div>
              <span className="text-sm sm:text-base font-extrabold text-white block">
                {effectiveMaster.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়'}
              </span>
              <div className="text-[11px] text-emerald-100 mt-0.5">
                অপারেটর: <strong className="text-white">{user.name}</strong>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadWorkspaceData()}
                className="min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`h-4 w-4 ${loadingList ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="min-h-[44px] rounded-xl bg-rose-600/90 hover:bg-rose-600 px-3 py-1.5 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>লগআউট</span>
              </button>
            </div>
          </div>
        </header>
      )}

      <main className="max-w-5xl mx-auto px-3 sm:px-5 py-3 sm:py-4 space-y-3.5">
        {/* Clean Single Primary Document Scan Action */}
        {activeTab === 'new' && (
          <button
            type="button"
            onClick={() => {
              setEntryMode('smart');
              setScannerOpen(true);
            }}
            className="w-full min-h-[50px] rounded-2xl bg-[#0D6E4E] hover:bg-[#074E38] active:scale-[0.99] text-white font-extrabold text-sm shadow-sm inline-flex items-center justify-center gap-2.5 cursor-pointer transition"
          >
            <Camera className="h-5 w-5" />
            <span>ডকুমেন্ট স্ক্যান করুন</span>
          </button>
        )}

        {/* Returned-for-Correction Alert Banner */}
        {returnedCount > 0 && (
          <button
            type="button"
            onClick={() => {
              setActiveTab('history');
              setHistoryFilter('returned');
            }}
            className="w-full min-h-[48px] text-left rounded-2xl border-2 border-rose-400 bg-rose-50 hover:bg-rose-100/80 px-4 py-2.5 flex items-center justify-between gap-3 cursor-pointer"
          >
            <div className="flex items-center gap-2.5 text-rose-900">
              <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
              <div>
                <div className="text-xs sm:text-sm font-extrabold">
                  সংশোধনের জন্য {toBnDigits(returnedCount)}টি এন্ট্রি ফেরত এসেছে
                </div>
              </div>
            </div>
            <span className="rounded-lg bg-rose-600 text-white px-3 py-1.5 text-xs font-extrabold shrink-0">
              দেখুন
            </span>
          </button>
        )}

        {/* Inner Tabs only shown when standalone / uncontrolled */}
        {!controlledTab && (
          <div className="inline-flex rounded-xl bg-white border border-slate-200 p-1 shadow-xs">
            <button
              type="button"
              onClick={() => setActiveTab('new')}
              className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'new'
                  ? 'bg-[#0D6E4E] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <FilePlus2 className="h-4 w-4" />
              <span>{editingSubmission ? 'সংশোধন' : 'নতুন এন্ট্রি'}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('history')}
              className={`min-h-[44px] rounded-lg px-4 py-2 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-[#0D6E4E] text-white'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              <ClipboardList className="h-4 w-4" />
              <span>
                তালিকা ({toBnDigits(pendingCount)}
                {returnedCount > 0 ? ` · ${toBnDigits(returnedCount)} ফেরত` : ''})
              </span>
            </button>
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-xl border px-4 py-3 text-xs sm:text-sm font-bold flex items-start gap-2 ${
              feedback.type === 'ok'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border-rose-300 bg-rose-50 text-rose-900'
            }`}
          >
            {feedback.type === 'ok' ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {activeTab === 'new' ? (
          <form
            onSubmit={handleFormSubmit}
            className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4"
          >
            {editingSubmission && (
              <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <div className="font-extrabold text-amber-950">
                    সংশোধনাধীন এন্ট্রি (রিভিশন #{toBnDigits(editingSubmission.editRevision)}): {editingSubmission.summaryTitle}
                  </div>
                  {editingSubmission.reviewNote && (
                    <div className="text-rose-800 font-bold mt-0.5">
                      অ্যাডমিনের মন্তব্য: “{editingSubmission.reviewNote}”
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={resetFormFields}
                  className="rounded-lg border border-amber-400 bg-white px-3 py-1 font-bold text-amber-900 cursor-pointer"
                >
                  নতুন এন্ট্রিতে ফিরুন
                </button>
              </div>
            )}

            {/* Branch + Entry Kind Scope Selector */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pb-3 border-b border-slate-200">
              <div>
                <div className="text-[11px] font-extrabold text-slate-600 mb-1.5">শাখা নির্বাচন</div>
                <div className="flex flex-wrap gap-1.5">
                  {RBAC_BRANCH_META.filter((b) => user.branches.includes(b.key)).map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => setBranch(b.key)}
                      className={`rounded-xl border px-3 py-2 text-xs font-extrabold cursor-pointer ${
                        branch === b.key
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="text-[11px] font-extrabold text-slate-600 mb-1.5">
                  এন্ট্রির ধরন / ফিল্ড (আপনার অনুমোদিত)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {allowedKindsForBranch.map((k) => (
                    <button
                      key={k.key}
                      type="button"
                      onClick={() => setEntryKind(k.key)}
                      className={`rounded-xl border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                        entryKind === k.key
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {k.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* UPAZILA ALLOCATION FORMS */}
            {branch === 'upazila' && ['ministry', 'dc', 'uno', 'ucf'].includes(entryKind) && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">খাত *</label>
                    <select
                      value={category}
                      onChange={(e) => {
                        const c = e.target.value as AllocationCategory;
                        setCategory(c);
                        const def = CATEGORY_BY_NAME[c]?.defaultGrain;
                        if (def) setGrain(def as GrainType);
                      }}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      {allowedCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      {entryKind === 'ministry'
                        ? 'মন্ত্রণালয় স্মারক নং *'
                        : entryKind === 'dc'
                          ? 'ডিসি স্মারক নং *'
                          : entryKind === 'uno'
                            ? 'ইউএনও স্মারক নং *'
                            : 'ইউসিএফ/উপবরাদ্দ স্মারক নং'}
                    </label>
                    <input
                      type="text"
                      value={memoNo}
                      onChange={(e) => setMemoNo(e.target.value)}
                      placeholder="স্মারক নম্বর লিখুন"
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ *</label>
                    <input
                      type="date"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>

                  {entryKind === 'ministry' ? (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">শস্যের ধরন</label>
                      <select
                        value={grain}
                        onChange={(e) => setGrain(e.target.value as GrainType)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      >
                        {GRAIN_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        উৎস স্মারক (মন্ত্রণালয় / ডিসি)
                      </label>
                      <input
                        type="text"
                        list="collab-source-memos"
                        value={sourceMemo}
                        onChange={(e) => setSourceMemo(e.target.value)}
                        placeholder="তালিকা থেকে বাছাই বা লিখুন"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      />
                      <datalist id="collab-source-memos">
                        {effectiveMaster.ministryAllocations
                          .filter((m) => m.category === category)
                          .map((m) => (
                            <option key={m.id} value={m.memoNo}>
                              মন্ত্রণালয়: {m.memoNo} ({formatBnQty(m.allocationQty)} মে.টন)
                            </option>
                          ))}
                        {effectiveMaster.dcAllocations
                          .filter((d) => d.category === category)
                          .map((d) => (
                            <option key={d.id} value={d.dcMemo}>
                              ডিসি: {d.dcMemo} ({formatBnQty(d.allocationQty)} মে.টন)
                            </option>
                          ))}
                      </datalist>
                    </div>
                  )}
                </div>

                <DuplicateMemoInlineBanner
                  match={inlineDupMatch}
                  approved={
                    Boolean(inlineDupMatch) &&
                    dupConfirmedKey === `${entryKind}::${category}::${inlineDupMatch?.normalizedKey}`
                  }
                />

                {(entryKind === 'ministry' || entryKind === 'dc') && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        মোট বরাদ্দের পরিমাণ (মে.টন) *
                      </label>
                      <input
                        type="text"
                        value={qtyMt}
                        onChange={(e) => setQtyMt(bnToEnDigits(e.target.value))}
                        placeholder="যেমন: 12.500"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      />
                    </div>
                    {entryKind === 'ministry' && (
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          পর্যায় (যদি থাকে)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={phase}
                          onChange={(e) => setPhase(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">মন্তব্য</label>
                      <input
                        type="text"
                        value={comment}
                        onChange={(e) => setComment(e.target.value)}
                        placeholder="মাস / সূত্র / মন্তব্য"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                      />
                    </div>
                  </div>
                )}

                {/* Suballocation / Project rows for DC / UNO / UCF */}
                {entryKind !== 'ministry' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-slate-800">
                        {entryKind === 'dc'
                          ? 'ডিসি প্রকল্প তালিকা (ঐচ্ছিক)'
                          : entryKind === 'uno'
                            ? 'ইউনিয়ন / চেয়ারম্যান / প্রকল্পভিত্তিক প্রাপক তালিকা *'
                            : 'ডিলার / ইপি / মিলার উপবরাদ্দ সারি *'}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setSubRows((prev) => [
                            ...prev,
                            {
                              id: makeRowId(),
                              unionName: '',
                              recipientName: '',
                              salesCenter: '',
                              projectNo: '',
                              projectName: '',
                              cardCount: '',
                              qtyMt: '',
                            },
                          ])
                        }
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-1 text-xs font-bold text-indigo-800 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>সারি যোগ করুন</span>
                      </button>
                    </div>

                    <datalist id="collab-unions-list">
                      {effectiveMaster.unions.map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                    <datalist id="collab-recipients-list">
                      {effectiveMaster.foodDealers.map((d) => (
                        <option key={d.id} value={d.dealerName}>
                          {d.unionName} — {d.salesCenter}
                        </option>
                      ))}
                      {effectiveMaster.omsDealers.map((d) => (
                        <option key={d.id} value={d.dealerName}>
                          {d.unionName || d.municipality}
                        </option>
                      ))}
                      {effectiveMaster.chairmen.map((c) => (
                        <option key={c.id} value={c.chairmanName}>
                          {c.unionName}
                        </option>
                      ))}
                      {effectiveMaster.millers.map((m) => (
                        <option key={m.id} value={m.millName || m.millerName} />
                      ))}
                    </datalist>

                    <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                      {subRows.map((row, idx) => (
                        <div
                          key={row.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                            <div className="sm:col-span-3">
                              <input
                                type="text"
                                list="collab-unions-list"
                                value={row.unionName}
                                onChange={(e) =>
                                  setSubRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, unionName: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder={`ইউনিয়ন (${toBnDigits(idx + 1)})`}
                                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>
                            <div className={entryKind === 'ucf' ? 'sm:col-span-3' : 'sm:col-span-5'}>
                              <input
                                type="text"
                                list="collab-recipients-list"
                                value={row.recipientName}
                                onChange={(e) =>
                                  setSubRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id ? { ...x, recipientName: e.target.value } : x
                                    )
                                  )
                                }
                                placeholder={
                                  entryKind === 'dc'
                                    ? 'সভাপতির নাম'
                                    : entryKind === 'ucf'
                                      ? 'ডিলার/মিলারের নাম *'
                                      : 'চেয়ারম্যান/প্রাপক/সভাপতি *'
                                }
                                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                              />
                            </div>
                            {entryKind === 'ucf' && (
                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={row.salesCenter}
                                  onChange={(e) =>
                                    setSubRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id ? { ...x, salesCenter: e.target.value } : x
                                      )
                                    )
                                  }
                                  placeholder="বিক্রয় কেন্দ্র / বাজার"
                                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </div>
                            )}
                            <div className={entryKind === 'ucf' ? 'sm:col-span-2' : 'sm:col-span-3'}>
                              <input
                                type="text"
                                value={row.qtyMt}
                                onChange={(e) =>
                                  setSubRows((prev) =>
                                    prev.map((x) =>
                                      x.id === row.id
                                        ? { ...x, qtyMt: bnToEnDigits(e.target.value) }
                                        : x
                                    )
                                  )
                                }
                                placeholder="পরিমাণ (মে.টন) *"
                                className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
                              />
                            </div>
                            <div className="sm:col-span-1 flex justify-end">
                              {subRows.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setSubRows((prev) => prev.filter((x) => x.id !== row.id))
                                  }
                                  className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                  title="সারি মুছুন"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {(entryKind === 'dc' ||
                            entryKind === 'uno' ||
                            Boolean(CATEGORY_BY_NAME[category]?.supportsProjects)) && (
                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                              <div className="sm:col-span-3">
                                <input
                                  type="text"
                                  value={row.projectNo}
                                  onChange={(e) =>
                                    setSubRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id ? { ...x, projectNo: e.target.value } : x
                                      )
                                    )
                                  }
                                  placeholder="প্রকল্প নং"
                                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                                />
                              </div>
                              <div className="sm:col-span-9">
                                <input
                                  type="text"
                                  value={row.projectName}
                                  onChange={(e) =>
                                    setSubRows((prev) =>
                                      prev.map((x) =>
                                        x.id === row.id ? { ...x, projectName: e.target.value } : x
                                      )
                                    )
                                  }
                                  placeholder="প্রকল্পের নাম / কাজের বিবরণ"
                                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* CHALLAN FORM */}
            {branch === 'upazila' && entryKind === 'challan' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">খাত *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AllocationCategory)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    {CHALLAN_CATEGORIES.filter((c) => allowedCategories.includes(c)).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">চালানের ধরন</label>
                  <select
                    value={challanType}
                    onChange={(e) => setChallanType(e.target.value as 'মূল চালান' | 'আয়কর চালান')}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="মূল চালান">মূল চালান</option>
                    <option value="আয়কর চালান">আয়কর চালান</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">চালান নম্বর *</label>
                  <input
                    type="text"
                    value={memoNo}
                    onChange={(e) => setMemoNo(e.target.value)}
                    placeholder="চালান নং"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ *</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ডিলার / জমাদানকারী *</label>
                  <input
                    type="text"
                    list="collab-recipients-list"
                    value={dealerName}
                    onChange={(e) => setDealerName(e.target.value)}
                    placeholder="ডিলারের নাম"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">জমাকৃত টাকা *</label>
                  <input
                    type="text"
                    value={challanAmount}
                    onChange={(e) => setChallanAmount(bnToEnDigits(e.target.value))}
                    placeholder="টাকার পরিমাণ"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>
            )}

            {/* DO ISSUE FORM */}
            {branch === 'upazila' && entryKind === 'do' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">খাত *</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as AllocationCategory)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    {allowedCategories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ডিও নম্বর *</label>
                  <input
                    type="text"
                    value={doNo}
                    onChange={(e) => setDoNo(e.target.value)}
                    placeholder="যেমন: 000125"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ইস্যু তারিখ *</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">এলএসডি গুদাম</label>
                  <select
                    value={doLsds || effectiveMaster.lsdNames[0] || ''}
                    onChange={(e) => setDoLsds(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    {effectiveMaster.lsdNames.map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ইউনিয়ন</label>
                  <input
                    type="text"
                    list="collab-unions-list"
                    value={doUnion}
                    onChange={(e) => setDoUnion(e.target.value)}
                    placeholder="ইউনিয়ন"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">প্রাপকের নাম *</label>
                  <input
                    type="text"
                    list="collab-recipients-list"
                    value={doRecipient}
                    onChange={(e) => setDoRecipient(e.target.value)}
                    placeholder="ডিলার / প্রাপক"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">পরিমাণ (মে.টন) *</label>
                  <input
                    type="text"
                    value={qtyMt}
                    onChange={(e) => setQtyMt(bnToEnDigits(e.target.value))}
                    placeholder="যেমন: 3.500"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">চালান নং (যদি থাকে)</label>
                  <input
                    type="text"
                    value={doChallanNo}
                    onChange={(e) => setDoChallanNo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মন্তব্য</label>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            {/* LSD FORMS */}
            {branch === 'lsd' && entryKind === 'lsd_khamar' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">পণ্য</label>
                  <select
                    value={lsdCommodity}
                    onChange={(e) => setLsdCommodity(e.target.value as LsdCommodity)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="চাল">চাল</option>
                    <option value="ধান">ধান</option>
                    <option value="গম">গম</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">প্রাপ্তি খাত</label>
                  <select
                    value={lsdSectorId}
                    onChange={(e) => setLsdSectorId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    {effectiveMaster.lsdReceiptSectors.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.commodity} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">গোডাউন নং</label>
                  <input
                    type="text"
                    value={lsdGodown}
                    onChange={(e) => setLsdGodown(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">খামাল নম্বর *</label>
                  <input
                    type="text"
                    value={lsdKhamarNo}
                    onChange={(e) => setLsdKhamarNo(e.target.value)}
                    placeholder="যেমন: ০১"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বস্তার সংখ্যা</label>
                  <input
                    type="text"
                    value={lsdBags}
                    onChange={(e) => setLsdBags(bnToEnDigits(e.target.value))}
                    placeholder="বস্তা"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">পরিমাণ (মে.টন) *</label>
                  <input
                    type="text"
                    value={qtyMt}
                    onChange={(e) => setQtyMt(bnToEnDigits(e.target.value))}
                    placeholder="মে.টন"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">প্রাপ্তির তারিখ</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বস্তার ধরন</label>
                  <select
                    value={lsdBagType}
                    onChange={(e) => setLsdBagType(e.target.value as LsdBagType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="৫০ কেজি">৫০ কেজি</option>
                    <option value="৩০ কেজি">৩০ কেজি</option>
                  </select>
                </div>
              </div>
            )}

            {branch === 'lsd' && (entryKind === 'lsd_delivery' || entryKind === 'lsd_shortfall') && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">খামাল নির্বাচন *</label>
                  <select
                    value={lsdTargetKhamarId}
                    onChange={(e) => setLsdTargetKhamarId(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="">-- খামাল বাছাই করুন --</option>
                    {effectiveMaster.lsdKhamars.map((k) => (
                      <option key={k.id} value={k.id}>
                        গোডাউন {k.godownNo} · খামাল {k.khamarNo} ({k.commodity} — {k.sectorName})
                      </option>
                    ))}
                  </select>
                </div>
                {entryKind === 'lsd_delivery' && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">বিতরণের ধরন</label>
                      <select
                        value={lsdDeliveryType}
                        onChange={(e) =>
                          setLsdDeliveryType(e.target.value as 'do' | 'v-invoice' | 'crushing')
                        }
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      >
                        <option value="do">ডিও বিতরণ</option>
                        <option value="v-invoice">ভি ইনভয়েস প্রেরণ</option>
                        <option value="crushing">ধান ক্রাশিং</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">ডিও / ভি ইনভয়েস নং *</label>
                      <input
                        type="text"
                        value={lsdDoOrInvNo}
                        onChange={(e) => setLsdDoOrInvNo(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">প্রাপক</label>
                      <input
                        type="text"
                        value={doRecipient}
                        onChange={(e) => setDoRecipient(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {entryKind === 'lsd_shortfall' ? 'ঘাটতির পরিমাণ (মে.টন) *' : 'বিতরণের পরিমাণ (মে.টন) *'}
                  </label>
                  <input
                    type="text"
                    value={qtyMt}
                    onChange={(e) => setQtyMt(bnToEnDigits(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মন্তব্য</label>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            {branch === 'lsd' && entryKind === 'lsd_empty_bag' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">দিক (প্রাপ্তি/বিতরণ)</label>
                  <select
                    value={lsdEmptyDirection}
                    onChange={(e) => setLsdEmptyDirection(e.target.value as LsdEmptyBagDirection)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="প্রাপ্তি">প্রাপ্তি</option>
                    <option value="বিতরণ">বিতরণ</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বস্তার ধরন</label>
                  <select
                    value={lsdBagType}
                    onChange={(e) => setLsdBagType(e.target.value as LsdBagType)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    <option value="৫০ কেজি">৫০ কেজি</option>
                    <option value="৩০ কেজি">৩০ কেজি</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বস্তার সংখ্যা *</label>
                  <input
                    type="text"
                    value={lsdBags}
                    onChange={(e) => setLsdBags(bnToEnDigits(e.target.value))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">গোডাউন নং</label>
                  <input
                    type="text"
                    value={lsdGodown}
                    onChange={(e) => setLsdGodown(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">সূত্র / বিবরণ</label>
                  <input
                    type="text"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            {/* ACCOUNTS FORMS */}
            {branch === 'accounts' && entryKind === 'acc_allot' && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">অর্থনৈতিক কোড *</label>
                  <select
                    value={accSectorCode}
                    onChange={(e) => setAccSectorCode(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  >
                    {effectiveMaster.accountsSectors.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.code} — {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মঞ্জুরি / স্মারক নং *</label>
                  <input
                    type="text"
                    value={memoNo}
                    onChange={(e) => setMemoNo(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ</label>
                  <input
                    type="date"
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বরাদ্দের টাকা *</label>
                  <input
                    type="text"
                    value={accAmount}
                    onChange={(e) => setAccAmount(bnToEnDigits(e.target.value))}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>
            )}

            {branch === 'accounts' && entryKind === 'acc_bill' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">অর্থনৈতিক কোড *</label>
                    <select
                      value={accSectorCode}
                      onChange={(e) => setAccSectorCode(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                    >
                      {effectiveMaster.accountsSectors.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">প্রাপক / প্রতিষ্ঠান</label>
                    <input
                      type="text"
                      value={accPayee}
                      onChange={(e) => setAccPayee(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">ভাউচার নং</label>
                    <input
                      type="text"
                      value={accVoucherNo}
                      onChange={(e) => setAccVoucherNo(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">তারিখ</label>
                    <input
                      type="date"
                      value={entryDate}
                      onChange={(e) => setEntryDate(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">ভ্যাট (টাকা)</label>
                    <input
                      type="text"
                      value={accVat}
                      onChange={(e) => setAccVat(bnToEnDigits(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">আয়কর (টাকা)</label>
                    <input
                      type="text"
                      value={accTax}
                      onChange={(e) => setAccTax(bnToEnDigits(e.target.value))}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>দাবীর বিবরণ, পরিমাণ ও টাকার পরিমাণ *</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAccItems((prev) => [...prev, { id: makeRowId(), desc: '', amt: '', qty: '', unit: '' }])
                      }
                      className="text-indigo-700 hover:underline cursor-pointer"
                    >
                      + সারি যোগ করুন
                    </button>
                  </div>
                  {accItems.map((it) => (
                    <div key={it.id} className="grid grid-cols-12 gap-1.5 items-center">
                      <input
                        type="text"
                        value={it.desc}
                        onChange={(e) =>
                          setAccItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, desc: e.target.value } : x))
                          )
                        }
                        placeholder="পণ্যের নাম / বিবরণ"
                        className="col-span-5 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={it.qty}
                        onChange={(e) =>
                          setAccItems((prev) =>
                            prev.map((x) =>
                              x.id === it.id ? { ...x, qty: bnToEnDigits(e.target.value) } : x
                            )
                          )
                        }
                        placeholder="পরিমাণ"
                        className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-center font-bold tabular-nums"
                      />
                      <input
                        type="text"
                        value={it.unit}
                        onChange={(e) =>
                          setAccItems((prev) =>
                            prev.map((x) => (x.id === it.id ? { ...x, unit: e.target.value } : x))
                          )
                        }
                        placeholder="একক"
                        className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-center"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={it.amt}
                        onChange={(e) =>
                          setAccItems((prev) =>
                            prev.map((x) =>
                              x.id === it.id ? { ...x, amt: bnToEnDigits(e.target.value) } : x
                            )
                          )
                        }
                        placeholder="টাকা"
                        className="col-span-2 rounded-lg border border-slate-300 px-2 py-1.5 text-xs text-right font-bold tabular-nums"
                      />
                      {accItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setAccItems((prev) => prev.filter((x) => x.id !== it.id))}
                          className="col-span-1 text-rose-600 flex justify-center cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {branch === 'accounts' && entryKind === 'acc_salary' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">কর্মচারীর নাম *</label>
                  <input
                    type="text"
                    value={accSalaryEmpName}
                    onChange={(e) => setAccSalaryEmpName(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">বেতনের মাস</label>
                  <input
                    type="text"
                    value={accSalaryMonth}
                    onChange={(e) => setAccSalaryMonth(e.target.value)}
                    placeholder="যেমন: অক্টোবর/২০২৬"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">মোট টাকা *</label>
                  <input
                    type="text"
                    value={accAmount}
                    onChange={(e) => setAccAmount(bnToEnDigits(e.target.value))}
                    placeholder="0.00"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-bold"
                  />
                </div>
              </div>
            )}

            {/* Attached Document Pages Preview / Upload */}
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  সংযুক্ত স্ক্যান কপি / প্রমাণপত্র ({toBnDigits(scannedPages.length)}টি — অ্যাডমিন এই ছবি দেখে অনুমোদন করবেন)
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setManualCamOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-400 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-800 cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>ক্যামেরা</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => attachFileRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>ছবি / PDF যুক্ত করুন</span>
                  </button>
                </div>
                <input
                  ref={attachFileRef}
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    void handleAttachManualFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
                <input
                  ref={attachCamRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={(e) => {
                    void handleAttachManualFiles(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {scannedPages.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {scannedPages.map((pg, idx) => (
                    <div
                      key={`${pg.bytes}-${idx}`}
                      className="relative h-16 w-16 rounded-lg border border-slate-300 bg-white overflow-hidden"
                    >
                      {pg.mimeType.includes('pdf') ? (
                        <div className="h-full w-full flex flex-col items-center justify-center text-[10px] font-bold text-rose-700">
                          <FileText className="h-5 w-5" />
                          <span>PDF</span>
                        </div>
                      ) : (
                        <img
                          src={pg.dataUrl}
                          alt={`সংযুক্ত ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setScannedPages((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center cursor-pointer"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 px-5 py-2.5 text-sm font-extrabold text-white shadow-sm cursor-pointer"
              >
                <Send className="h-4 w-4" />
                <span>
                  {submitting
                    ? 'জমা হচ্ছে...'
                    : editingSubmission
                      ? 'সংশোধিত এন্ট্রি পুনরায় পাঠান'
                      : 'অ্যাডমিন অনুমোদনের জন্য জমা দিন'}
                </span>
              </button>
            </div>
          </form>
        ) : (
          /* MY SUBMISSIONS & RETURNED LIST + OFFLINE QUEUE */
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
            {offlineOutbox.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-amber-950">
                    ফোনের অফলাইন কিউ-তে অপেক্ষমাণ এন্ট্রি ({toBnDigits(offlineOutbox.length)}টি — নেট পেলে অটো যাবে)
                  </div>
                  <button
                    type="button"
                    disabled={flushingOutbox || !isOnline || !getCollabAuthToken()}
                    onClick={() => void flushOfflineOutbox(false)}
                    className="min-h-[36px] rounded-lg bg-[#0D6E4E] hover:bg-[#074E38] disabled:opacity-60 px-3 py-1 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${flushingOutbox ? 'animate-spin' : ''}`} />
                    <span>{flushingOutbox ? 'পাঠানো হচ্ছে...' : 'এখনই পাঠান'}</span>
                  </button>
                </div>
                <div className="divide-y divide-amber-200/80">
                  {offlineOutbox.map((item) => (
                    <div
                      key={item.localId}
                      className="py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-amber-200 text-amber-950 px-1.5 py-0.5 text-[10px] font-extrabold">
                            অফলাইনে সংরক্ষিত
                          </span>
                          <span className="text-xs font-extrabold text-slate-900">
                            {item.data.summaryTitle}
                          </span>
                          <span className="text-xs font-bold text-indigo-800">
                            {item.data.summaryQtyOrAmt}
                          </span>
                        </div>
                        {item.syncError && (
                          <div className="text-[11px] font-bold text-rose-700">
                            ত্রুটি: {item.syncError}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          persistOutbox(offlineOutbox.filter((x) => x.localId !== item.localId));
                        }}
                        className="rounded-lg border border-rose-200 bg-white p-1.5 text-rose-700 hover:bg-rose-50 cursor-pointer"
                        title="অফলাইন কিউ থেকে মুছুন"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: 'all', label: `সব (${toBnDigits(submissions.length)})` },
                  { key: 'pending', label: `পেন্ডিং (${toBnDigits(submissions.filter((s) => s.status === 'pending').length)})` },
                  { key: 'returned', label: `সংশোধনের জন্য ফেরত (${toBnDigits(returnedCount)})` },
                  {
                    key: 'approved',
                    label: `অনুমোদিত (${toBnDigits(submissions.filter((s) => s.status === 'approved').length)})`,
                  },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setHistoryFilter(f.key as typeof historyFilter)}
                    className={`rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer ${
                      historyFilter === f.key
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredHistory.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                এই তালিকায় এখনো কোনো এন্ট্রি নেই।
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {filteredHistory.map((sub) => (
                  <div key={sub.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                            sub.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800'
                              : sub.status === 'returned'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {sub.status === 'approved'
                            ? 'অনুমোদিত'
                            : sub.status === 'returned'
                              ? 'সংশোধনের জন্য ফেরত'
                              : 'অ্যাডমিন অনুমোদনের অপেক্ষায়'}
                        </span>
                        <span className="text-xs font-extrabold text-slate-900">
                          {sub.summaryTitle}
                        </span>
                        <span className="text-xs font-bold text-indigo-700">
                          {sub.summaryQtyOrAmt}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        শাখা: {RBAC_BRANCH_META.find((b) => b.key === sub.branch)?.label} · রিভিশন #
                        {toBnDigits(sub.editRevision)} · স্ক্যান পাতা: {toBnDigits(sub.scannedPages?.length || 0)}টি
                      </div>
                      {sub.status === 'returned' && sub.reviewNote && (
                        <div className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs font-bold text-rose-800">
                          অ্যাডমিনের ফেরত নোট: “{sub.reviewNote}”
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPreviewSubmission(sub)}
                        className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        <span>দেখুন</span>
                      </button>
                      {sub.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => loadReturnedSubmissionForEdit(sub)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer ${
                            sub.status === 'returned'
                              ? 'bg-rose-600 hover:bg-rose-700 text-white'
                              : 'border border-indigo-300 bg-indigo-50 text-indigo-800'
                          }`}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>
                            {sub.status === 'returned' ? 'সংশোধন ও পুনরায় জমা দিন' : 'সম্পাদনা'}
                          </span>
                        </button>
                      )}
                      {sub.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (!isOnline || !getCollabAuthToken()) {
                              setFeedback({
                                type: 'err',
                                text: 'মূল সার্ভারের এন্ট্রি মুছতে ইন্টারনেট সংযোগ ও লগইন প্রয়োজন।',
                              });
                              return;
                            }
                            try {
                              await deleteSubmission(sub.id);
                              await loadWorkspaceData();
                            } catch (err) {
                              setFeedback({
                                type: 'err',
                                text: err instanceof Error ? err.message : 'এন্ট্রি মোছা যায়নি।',
                              });
                            }
                          }}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 cursor-pointer"
                          title="মুছুন"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Preview Modal */}
      {previewSubmission && (
        <div
          className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/70 p-3"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="bg-slate-900 text-white px-4 py-3 flex items-center justify-between">
              <div className="text-sm font-extrabold flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-emerald-400" />
                <span>{previewSubmission.summaryTitle}</span>
              </div>
              <button
                type="button"
                onClick={() => setPreviewSubmission(null)}
                className="text-xs font-bold text-slate-300 hover:text-white cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-3 text-xs">
              <div className="font-bold text-indigo-800">{previewSubmission.summaryQtyOrAmt}</div>
              {previewSubmission.scannedPages.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {previewSubmission.scannedPages.map((pg, i) =>
                    pg.mimeType.includes('pdf') ? (
                      <a
                        key={i}
                        href={pg.dataUrl}
                        download={`scan-${i + 1}.pdf`}
                        className="rounded-xl border border-slate-300 bg-slate-50 p-4 text-center font-bold text-indigo-700"
                      >
                        PDF পাতা {toBnDigits(i + 1)} ডাউনলোড করুন
                      </a>
                    ) : (
                      <img
                        key={i}
                        src={pg.dataUrl}
                        alt={`পাতা ${i + 1}`}
                        className="w-full rounded-xl border border-slate-200"
                      />
                    )
                  )}
                </div>
              )}
              <pre className="rounded-xl bg-slate-100 p-3 overflow-x-auto text-[11px]">
                {JSON.stringify(previewSubmission.payload, null, 2)}
              </pre>
            </div>
          </div>
        </div>
      )}

      <SmartQrScannerModal
        open={scannerOpen}
        allowedBranches={user.branches}
        allowedPermissions={user.permissions}
        allowedCategories={user.allowedCategories}
        masterRef={masterRef}
        onClose={() => setScannerOpen(false)}
        onApplyScan={applySmartScanResult}
      />

      <DuplicateMemoAlertModal
        open={Boolean(dupModalMatch)}
        sourceKind={entryMode === 'smart' ? 'ai' : 'manual'}
        match={dupModalMatch}
        onCancel={() => setDupModalMatch(null)}
        onConfirm={() => {
          if (dupModalMatch) {
            setDupConfirmedKey(
              `${entryKind}::${category}::${dupModalMatch.normalizedKey}`
            );
          }
          setDupModalMatch(null);
          void executeSubmitToPending();
        }}
      />
      <InAppCameraModal
        open={manualCamOpen}
        title="প্রমাণপত্র ক্যামেরা সংযুক্তি"
        subtitle="স্মারকপত্র, চালান বা ভাউচারের ছবি তুলে সরাসরি যুক্ত করুন"
        maxPages={Math.max(1, 6 - scannedPages.length)}
        onClose={() => setManualCamOpen(false)}
        onConfirmFiles={(files) => {
          void handleAttachManualFiles(files);
        }}
        onFallbackNativeCamera={() => attachCamRef.current?.click()}
        onFallbackGallery={() => attachFileRef.current?.click()}
      />
    </div>
  );
};
