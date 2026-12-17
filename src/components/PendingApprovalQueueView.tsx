import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Edit3,
  FileImage,
  FileText,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Square,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  RBAC_BRANCH_META,
  RBAC_PERMISSION_LIST,
  type CollabAuthUser,
  type PendingEntrySubmission,
  type RbacBranch,
} from '../types/collab';
import {
  adminLoginWithGoogleToken,
  adminLoginWithPasscode,
  deleteSubmission,
  reviewSubmissions,
  rowActionSubmission,
} from '../shared/collabClient';
import { formatBnDate, formatBnMoney, formatBnQty, toBnDigits } from '../shared/bnUtils';

interface PendingApprovalQueueViewProps {
  open: boolean;
  onClose: () => void;
  initialBranchFilter?: 'all' | RbacBranch;
  collabUser: CollabAuthUser | null;
  googleAccessToken: string | null;
  googleEmail?: string | null;
  submissions: PendingEntrySubmission[];
  loading: boolean;
  onRefresh: () => Promise<void>;
  onAdminUnlocked?: () => Promise<void> | void;
  /** Applies approved items into store.db + scannedLetterStore + Google Sheet sync */
  onApplyBatchToMainDb: (items: PendingEntrySubmission[]) => Promise<{
    ok: boolean;
    appliedIds: string[];
    failed: Array<{ id: string; title: string; error: string }>;
    message: string;
  }>;
}

const BRANCH_COLORS: Record<RbacBranch, string> = {
  upazila: 'bg-rose-100 text-rose-900 border-rose-200',
  lsd: 'bg-teal-100 text-teal-900 border-teal-200',
  accounts: 'bg-indigo-100 text-indigo-900 border-indigo-200',
};

const STATUS_BADGE: Record<PendingEntrySubmission['status'], { label: string; cls: string }> = {
  pending: { label: 'পেন্ডিং', cls: 'bg-amber-100 text-amber-900 border-amber-300' },
  returned: { label: 'সংশোধনের জন্য ফেরত', cls: 'bg-rose-100 text-rose-900 border-rose-300' },
  approved: { label: 'অনুমোদিত', cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' },
};

function summarizeRowsLabel(
  entryKind: PendingEntrySubmission['entryKind'],
  rows: Array<Record<string, unknown>>,
  fallback: string
): string {
  if (rows.length === 0) return fallback;
  if (entryKind === 'acc_bill') {
    const total = rows.reduce((s, r) => s + (Number(r.amt) || 0), 0);
    return `${toBnDigits(rows.length)}টি আইটেম · ${formatBnMoney(total)} টাকা`;
  }
  const totalMt = rows.reduce((s, r) => s + (Number(r.allocationQty) || 0), 0);
  return `${toBnDigits(rows.length)}টি রো · ${formatBnQty(totalMt)} মে.টন`;
}

export const PendingApprovalQueueView: React.FC<PendingApprovalQueueViewProps> = ({
  open,
  onClose,
  initialBranchFilter = 'all',
  collabUser,
  googleAccessToken,
  googleEmail,
  submissions,
  loading,
  onRefresh,
  onAdminUnlocked,
  onApplyBatchToMainDb,
}) => {
  const [branchFilter, setBranchFilter] = useState<'all' | RbacBranch>(initialBranchFilter);
  const [statusFilter, setStatusFilter] = useState<'pending' | 'returned' | 'approved'>('pending');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [zoomScale, setZoomScale] = useState(1);

  // Batch submission return prompt (left list)
  const [returnOpen, setReturnOpen] = useState(false);
  const [batchReturnMode, setBatchReturnMode] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Row-level state inside activeItem
  const [selectedRowIndices, setSelectedRowIndices] = useState<number[]>([]);
  const [editingRowIdx, setEditingRowIdx] = useState<number | null>(null);
  const [rowDraft, setRowDraft] = useState<Record<string, unknown>>({});
  const [editingSingle, setEditingSingle] = useState(false);
  const [singleDraft, setSingleDraft] = useState<{
    memoNo: string;
    entryDate: string;
    category: string;
    qtyOrAmt: string;
    partyName: string;
    secondaryInfo: string;
    comment: string;
  } | null>(null);

  // Row-level return note modal/inline state
  const [rowReturnTarget, setRowReturnTarget] = useState<number[] | null>(null);
  const [rowReturnNote, setRowReturnNote] = useState('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Admin quick unlock state
  const [passcodeInput, setPasscodeInput] = useState('');
  const [unlockBusy, setUnlockBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setBranchFilter(initialBranchFilter);
      setStatusFilter('pending');
      setSelectedIds([]);
      setFeedback(null);
      setReturnOpen(false);
      setBatchReturnMode(false);
      setReturnNote('');
      setConfirmDeleteId(null);
      setSelectedRowIndices([]);
      setEditingRowIdx(null);
      setEditingSingle(false);
      setRowReturnTarget(null);
      setRowReturnNote('');
    }
  }, [open, initialBranchFilter]);

  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!open || collabUser?.role !== 'admin') return;
    void onRefreshRef.current();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void onRefreshRef.current();
      }
    }, 8000);
    return () => window.clearInterval(id);
  }, [open, collabUser?.role]);

  const counts = useMemo(() => {
    const byBranchPending: Record<RbacBranch, number> = { upazila: 0, lsd: 0, accounts: 0 };
    let pending = 0;
    let returned = 0;
    let approved = 0;
    for (const s of submissions) {
      if (s.status === 'pending') {
        pending += 1;
        if (byBranchPending[s.branch] !== undefined) byBranchPending[s.branch] += 1;
      } else if (s.status === 'returned') {
        returned += 1;
      } else if (s.status === 'approved') {
        approved += 1;
      }
    }
    return { pending, returned, approved, byBranchPending };
  }, [submissions]);

  const filteredList = useMemo(() => {
    return submissions.filter((s) => {
      if (branchFilter !== 'all' && s.branch !== branchFilter) return false;
      if (s.status !== statusFilter) return false;
      return true;
    });
  }, [submissions, branchFilter, statusFilter]);

  useEffect(() => {
    if (filteredList.length === 0) {
      setActiveId(null);
      return;
    }
    if (!activeId || !filteredList.some((s) => s.id === activeId)) {
      setActiveId(filteredList[0].id);
      setActivePageIdx(0);
      setZoomScale(1);
    }
  }, [filteredList, activeId]);

  const activeItem = useMemo(
    () => filteredList.find((s) => s.id === activeId) || null,
    [filteredList, activeId]
  );

  useEffect(() => {
    setActivePageIdx(0);
    setZoomScale(1);
    setReturnOpen(false);
    setBatchReturnMode(false);
    setReturnNote('');
    setConfirmDeleteId(null);
    setSelectedRowIndices([]);
    setEditingRowIdx(null);
    setRowDraft({});
    setEditingSingle(false);
    setSingleDraft(null);
    setRowReturnTarget(null);
    setRowReturnNote('');
  }, [activeId]);

  if (!open) return null;

  const isAdmin = collabUser?.role === 'admin';

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const pendingInFiltered = filteredList.filter((s) => s.status === 'pending');
  const allFilteredPendingSelected =
    pendingInFiltered.length > 0 && pendingInFiltered.every((s) => selectedIds.includes(s.id));

  const toggleSelectAllPending = () => {
    if (allFilteredPendingSelected) {
      const drop = new Set(pendingInFiltered.map((s) => s.id));
      setSelectedIds((prev) => prev.filter((id) => !drop.has(id)));
    } else {
      const next = new Set(selectedIds);
      for (const s of pendingInFiltered) next.add(s.id);
      setSelectedIds(Array.from(next));
    }
  };

  const handleGoogleAdminUnlock = async () => {
    if (!googleAccessToken) return;
    setUnlockBusy(true);
    setFeedback(null);
    try {
      await adminLoginWithGoogleToken(googleAccessToken);
      if (onAdminUnlocked) await onAdminUnlocked();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'অ্যাডমিন আনলক ব্যর্থ হয়েছে।',
      });
    } finally {
      setUnlockBusy(false);
    }
  };

  const handlePasscodeAdminUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcodeInput.trim()) return;
    setUnlockBusy(true);
    setFeedback(null);
    try {
      await adminLoginWithPasscode(passcodeInput.trim(), googleEmail || undefined);
      setPasscodeInput('');
      if (onAdminUnlocked) await onAdminUnlocked();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'অ্যাডমিন পাসকোড সঠিক নয়।',
      });
    } finally {
      setUnlockBusy(false);
    }
  };

  const handleApproveItems = async (items: PendingEntrySubmission[]) => {
    if (items.length === 0) return;
    setBusy(true);
    setFeedback(null);
    try {
      const applyRes = await onApplyBatchToMainDb(items);
      if (applyRes.appliedIds.length > 0) {
        await reviewSubmissions({
          ids: applyRes.appliedIds,
          action: 'approve',
        });
      }
      setSelectedIds((prev) => prev.filter((id) => !applyRes.appliedIds.includes(id)));
      await onRefresh();

      if (applyRes.failed.length > 0) {
        const failMsg = applyRes.failed.map((f) => `• ${f.title}: ${f.error}`).join(' ');
        setFeedback({
          type: applyRes.appliedIds.length > 0 ? 'ok' : 'err',
          text:
            applyRes.appliedIds.length > 0
              ? `${toBnDigits(applyRes.appliedIds.length)}টি অনুমোদিত হয়েছে; তবে ${toBnDigits(applyRes.failed.length)}টি ব্যর্থ: ${failMsg}`
              : `অনুমোদন ব্যর্থ: ${failMsg}`,
        });
      } else {
        setFeedback({
          type: 'ok',
          text:
            applyRes.message ||
            `${toBnDigits(applyRes.appliedIds.length)}টি এন্ট্রি অনুমোদিত হয়ে মূল রেজিস্টার ও শিটে যুক্ত হয়েছে।`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'অনুমোদন সম্পন্ন করা যায়নি।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleReturnItems = async (items: PendingEntrySubmission[], note: string) => {
    const cleanNote = note.trim();
    if (items.length === 0) return;
    if (!cleanNote) {
      setFeedback({ type: 'err', text: 'সংশোধনের কারণ বা নির্দেশনা লিখুন।' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const ids = items.map((s) => s.id);
      await reviewSubmissions({
        ids,
        action: 'return',
        reviewNote: cleanNote,
      });
      setReturnOpen(false);
      setBatchReturnMode(false);
      setReturnNote('');
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `${toBnDigits(ids.length)}টি এন্ট্রি সংশোধনের নির্দেশনাসহ ফেরত পাঠানো হয়েছে।`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ফেরত পাঠানো যায়নি।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteItem = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      await deleteSubmission(id);
      setConfirmDeleteId(null);
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await onRefresh();
      setFeedback({ type: 'ok', text: 'এন্ট্রিটি তালিকা থেকে মুছে ফেলা হয়েছে।' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'মুছে ফেলা যায়নি।',
      });
    } finally {
      setBusy(false);
    }
  };

  // Multi-row extraction helper
  const getMultiRowMeta = (sub: PendingEntrySubmission) => {
    const p = sub.payload || {};
    if (Array.isArray(p.rows)) {
      return {
        arrayKey: 'rows' as const,
        rows: p.rows as Array<Record<string, unknown>>,
      };
    }
    if (sub.entryKind === 'acc_bill' && Array.isArray(p.items)) {
      return {
        arrayKey: 'items' as const,
        rows: p.items as Array<Record<string, unknown>>,
      };
    }
    return null;
  };

  const startEditRow = (idx: number, row: Record<string, unknown>) => {
    setEditingRowIdx(idx);
    setRowDraft({ ...row });
  };

  const handleSaveRowEdit = async (sub: PendingEntrySubmission) => {
    if (editingRowIdx === null) return;
    const meta = getMultiRowMeta(sub);
    if (!meta) return;
    setBusy(true);
    setFeedback(null);
    try {
      const nextArr = meta.rows.map((r, i) => (i === editingRowIdx ? { ...r, ...rowDraft } : r));
      const nextPayload = { ...sub.payload, [meta.arrayKey]: nextArr };
      await rowActionSubmission(sub.id, {
        action: 'save_edit',
        payload: nextPayload,
        summaryQtyOrAmt: summarizeRowsLabel(sub.entryKind, nextArr, sub.summaryQtyOrAmt),
      });
      setEditingRowIdx(null);
      setRowDraft({});
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `রো নং ${toBnDigits(editingRowIdx + 1)} সম্পাদনা করে সংরক্ষণ করা হয়েছে।`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'রো সম্পাদনা সংরক্ষণ ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleApproveSelectedRows = async (
    sub: PendingEntrySubmission,
    indices: number[],
    editedRowIdx?: number,
    editedRowValues?: Record<string, unknown>
  ) => {
    const meta = getMultiRowMeta(sub);
    if (!meta || indices.length === 0) return;

    setBusy(true);
    setFeedback(null);
    try {
      const idxSet = new Set(indices);
      const updatedRows = meta.rows.map((r, i) =>
        editedRowIdx === i && editedRowValues ? { ...r, ...editedRowValues } : r
      );
      const selectedRows = updatedRows.filter((_, i) => idxSet.has(i));
      if (selectedRows.length === 0) return;

      const selectedTotalMt = selectedRows.reduce(
        (s, r) => s + (Number(r.allocationQty) || 0),
        0
      );
      const partialSubmission: PendingEntrySubmission = {
        ...sub,
        summaryTitle:
          selectedRows.length < updatedRows.length
            ? `${sub.summaryTitle} (${toBnDigits(selectedRows.length)}টি রো)`
            : sub.summaryTitle,
        summaryQtyOrAmt: summarizeRowsLabel(sub.entryKind, selectedRows, sub.summaryQtyOrAmt),
        payload: {
          ...sub.payload,
          ...(sub.entryKind === 'dc' && !sub.payload?.allocationQty
            ? { allocationQty: selectedTotalMt }
            : {}),
          [meta.arrayKey]: selectedRows,
        },
      };

      const applyRes = await onApplyBatchToMainDb([partialSubmission]);
      if (applyRes.appliedIds.length === 0) {
        const failMsg = applyRes.failed.map((f) => f.error).join(' ') || 'মূল রেজিস্টারে সেভ ব্যর্থ।';
        setFeedback({ type: 'err', text: failMsg });
        return;
      }

      const fullPayloadAfterEdit = { ...sub.payload, [meta.arrayKey]: updatedRows };
      await rowActionSubmission(sub.id, {
        action: 'approve_rows',
        rowIndices: indices,
        payload: fullPayloadAfterEdit,
      });

      setSelectedRowIndices((prev) => prev.filter((i) => !idxSet.has(i)));
      if (editedRowIdx !== undefined) {
        setEditingRowIdx(null);
        setRowDraft({});
      }
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `${toBnDigits(selectedRows.length)}টি রো অনুমোদন হয়ে মূল রেজিস্টার ও শিটে যুক্ত হয়েছে।`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'নির্বাচিত রো সেভ করা যায়নি।',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmRowReturn = async (sub: PendingEntrySubmission) => {
    const cleanNote = rowReturnNote.trim();
    if (!rowReturnTarget || rowReturnTarget.length === 0) return;
    if (!cleanNote) {
      setFeedback({ type: 'err', text: 'ফেরত পাঠানোর কারণ লিখুন।' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await rowActionSubmission(sub.id, {
        action: 'return_rows',
        rowIndices: rowReturnTarget,
        reviewNote: cleanNote,
      });
      setSelectedRowIndices((prev) => prev.filter((i) => !rowReturnTarget.includes(i)));
      setRowReturnTarget(null);
      setRowReturnNote('');
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `${toBnDigits(rowReturnTarget.length)}টি রো সংশোধনের জন্য ইউজারের কাছে ফেরত পাঠানো হয়েছে।`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'রো ফেরত পাঠানো যায়নি।',
      });
    } finally {
      setBusy(false);
    }
  };

  const startSingleEdit = (sub: PendingEntrySubmission) => {
    const p = sub.payload || {};
    const qtyOrAmt =
      sub.entryKind === 'challan'
        ? String(p.depositedAmount ?? p.recordedAmount ?? '')
        : sub.entryKind === 'acc_allot'
          ? String(p.allot ?? '')
          : sub.entryKind === 'acc_salary'
            ? String(p.grossAmount ?? '')
            : sub.entryKind === 'lsd_empty_bag'
              ? String(p.bags ?? '')
              : sub.entryKind === 'lsd_khamar'
                ? String(p.initialQty ?? '')
                : sub.entryKind === 'lsd_delivery'
                  ? String(p.totalRequestedQty ?? '')
                  : sub.entryKind === 'lsd_shortfall'
                    ? String(p.shortfallQty ?? '')
                    : String(p.allocationQty ?? '');
    const partyName = String(
      p.dealerName || p.recipientName || p.employeeName || p.payee || p.khamarNo || ''
    );
    const secondaryInfo = String(
      p.ministryMemo || p.sourceMemo || p.bankName || p.lsdName || p.code || p.godownNo || ''
    );
    setEditingSingle(true);
    setSingleDraft({
      memoNo: String(
        sub.memoNo || p.memoNo || p.challanNo || p.doNo || p.allotNo || p.khamarNo || ''
      ),
      entryDate: String(sub.entryDate || ''),
      category: String(sub.category || p.category || ''),
      qtyOrAmt,
      partyName,
      secondaryInfo,
      comment: String(p.comment || p.note || p.shortfallNote || p.sourceOrNote || ''),
    });
  };

  const saveSingleEdit = async (sub: PendingEntrySubmission, andApprove = false) => {
    if (!singleDraft) return;
    setBusy(true);
    setFeedback(null);
    try {
      const p: Record<string, unknown> = { ...(sub.payload || {}) };
      const numVal = Number(singleDraft.qtyOrAmt) || 0;
      const cleanMemo = singleDraft.memoNo.trim();
      const cleanDate = singleDraft.entryDate.trim();
      const cleanCat = singleDraft.category.trim();

      if (cleanCat) p.category = cleanCat;
      if (sub.entryKind === 'ministry') {
        p.memoNo = cleanMemo;
        p.memoDate = cleanDate;
        p.allocationQty = numVal;
      } else if (sub.entryKind === 'challan') {
        p.challanNo = cleanMemo;
        p.challanDate = cleanDate;
        p.dealerName = singleDraft.partyName.trim();
        p.bankName = singleDraft.secondaryInfo.trim() || p.bankName;
        p.depositedAmount = numVal;
        p.recordedAmount = numVal;
        p.note = singleDraft.comment.trim();
      } else if (sub.entryKind === 'do') {
        p.doNo = cleanMemo;
        p.issueDate = cleanDate;
        p.recipientName = singleDraft.partyName.trim();
        p.lsdName = singleDraft.secondaryInfo.trim() || p.lsdName;
        p.allocationQty = numVal;
      } else if (sub.entryKind === 'lsd_khamar') {
        p.khamarNo = cleanMemo || singleDraft.partyName.trim();
        p.receiptDate = cleanDate;
        p.initialQty = numVal;
        p.godownNo = singleDraft.secondaryInfo.trim() || p.godownNo;
      } else if (sub.entryKind === 'lsd_delivery') {
        p.doNo = cleanMemo;
        p.deliveryDate = cleanDate;
        p.recipientName = singleDraft.partyName.trim();
        p.totalRequestedQty = numVal;
        p.note = singleDraft.comment.trim();
      } else if (sub.entryKind === 'lsd_empty_bag') {
        p.entryDate = cleanDate;
        p.godownNo = singleDraft.secondaryInfo.trim() || p.godownNo;
        p.bags = Math.round(numVal);
        p.sourceOrNote = singleDraft.comment.trim();
      } else if (sub.entryKind === 'lsd_shortfall') {
        p.shortfallDate = cleanDate;
        p.shortfallQty = numVal;
        p.shortfallNote = singleDraft.comment.trim();
      } else if (sub.entryKind === 'acc_allot') {
        p.allotNo = cleanMemo;
        p.code = singleDraft.secondaryInfo.trim() || p.code;
        p.allot = numVal;
      } else if (sub.entryKind === 'acc_salary') {
        p.employeeName = singleDraft.partyName.trim();
        p.code = singleDraft.secondaryInfo.trim() || p.code;
        p.grossAmount = numVal;
      }
      if (singleDraft.comment.trim() && !p.note && !p.shortfallNote && !p.sourceOrNote) {
        p.comment = singleDraft.comment.trim();
      }

      const qtyLabel =
        sub.entryKind === 'challan' || sub.entryKind === 'acc_allot' || sub.entryKind === 'acc_salary'
          ? `${formatBnMoney(numVal)} টাকা`
          : sub.entryKind === 'lsd_empty_bag'
            ? `${toBnDigits(Math.round(numVal))} বস্তা`
            : `${formatBnQty(numVal)} মে.টন`;

      const editedSub: PendingEntrySubmission = {
        ...sub,
        ...(cleanCat ? { category: cleanCat as PendingEntrySubmission['category'] } : {}),
        memoNo: cleanMemo,
        entryDate: cleanDate,
        summaryQtyOrAmt: qtyLabel,
        payload: p,
      };

      await rowActionSubmission(sub.id, {
        action: 'save_edit',
        ...(cleanCat ? { category: cleanCat as PendingEntrySubmission['category'] } : {}),
        memoNo: cleanMemo,
        entryDate: cleanDate,
        summaryQtyOrAmt: qtyLabel,
        payload: p,
      });

      setEditingSingle(false);
      setSingleDraft(null);

      if (andApprove) {
        const applyRes = await onApplyBatchToMainDb([editedSub]);
        if (applyRes.appliedIds.length > 0) {
          await reviewSubmissions({ ids: [sub.id], action: 'approve' });
          setSelectedIds((prev) => prev.filter((id) => id !== sub.id));
          await onRefresh();
          setFeedback({ type: 'ok', text: 'সম্পাদিত তথ্য মূল রেজিস্টার ও শিটে সেভ হয়েছে।' });
          return;
        }
        setFeedback({
          type: 'err',
          text: applyRes.failed[0]?.error || 'মূল রেজিস্টারে সেভ ব্যর্থ হয়েছে।',
        });
        await onRefresh();
        return;
      }

      await onRefresh();
      setFeedback({ type: 'ok', text: 'তথ্য সম্পাদনা করে সংরক্ষণ করা হয়েছে।' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'সম্পাদনা ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusy(false);
    }
  };

  const renderSheetRowTable = (sub: PendingEntrySubmission) => {
    const p = sub.payload || {};
    const kindMeta = RBAC_PERMISSION_LIST.find((k) => k.key === sub.entryKind);
    const branchMeta = RBAC_BRANCH_META.find((b) => b.key === sub.branch);
    const multiMeta = getMultiRowMeta(sub);
    const isPendingSub = sub.status === 'pending';

    // Top metadata summary chips
    const headerFields: Array<[string, string]> = [
      ['শাখা ও ধরন', `${branchMeta?.label || sub.branch} · ${kindMeta?.label || sub.entryKind}`],
      ...(sub.category ? [['খাত', sub.category] as [string, string]] : []),
      ...(sub.memoNo ? [['নিজ স্মারক / নং', toBnDigits(sub.memoNo)] as [string, string]] : []),
      ...(sub.entryDate ? [['তারিখ', formatBnDate(sub.entryDate)] as [string, string]] : []),
      ...(p.sourceMemo || p.ministryMemo
        ? [['উৎস স্মারক', toBnDigits(String(p.sourceMemo || p.ministryMemo))] as [string, string]]
        : []),
      ...(p.grain ? [['খাদ্যশস্য', String(p.grain)] as [string, string]] : []),
    ];

    if (multiMeta && multiMeta.rows.length > 0) {
      const rows = multiMeta.rows;
      const isBill = sub.entryKind === 'acc_bill';
      const isUcf = sub.entryKind === 'ucf';
      const isProjectStage = sub.entryKind === 'dc' || sub.entryKind === 'uno';
      const allChecked =
        rows.length > 0 && rows.every((_, idx) => selectedRowIndices.includes(idx));

      const toggleRow = (idx: number) => {
        setSelectedRowIndices((prev) =>
          prev.includes(idx) ? prev.filter((x) => x !== idx) : [...prev, idx]
        );
      };

      const toggleAllRows = () => {
        if (allChecked) {
          setSelectedRowIndices([]);
        } else {
          setSelectedRowIndices(rows.map((_, idx) => idx));
        }
      };

      return (
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {headerFields.map(([k, v], i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
                <div className="text-[10px] font-bold text-slate-500">{k}</div>
                <div className="text-xs font-extrabold text-slate-900 mt-0.5 break-words">{v}</div>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            <div className="px-3 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {isPendingSub && (
                  <button
                    type="button"
                    onClick={toggleAllRows}
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold text-slate-800 cursor-pointer"
                  >
                    {allChecked ? (
                      <CheckSquare className="h-4 w-4 text-[#E2136E]" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-500" />
                    )}
                    <span>
                      সব রো মার্ক করুন ({toBnDigits(selectedRowIndices.length)}/{toBnDigits(rows.length)})
                    </span>
                  </button>
                )}
                {!isPendingSub && (
                  <span className="text-xs font-extrabold text-slate-800">
                    শিট ডেটা তালিকা ({toBnDigits(rows.length)}টি রো)
                  </span>
                )}
              </div>

              {isPendingSub && selectedRowIndices.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveSelectedRows(sub, selectedRowIndices)}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>মার্ক করা রো একসাথে সেভ ({toBnDigits(selectedRowIndices.length)}টি)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setRowReturnTarget([...selectedRowIndices]);
                      setRowReturnNote('');
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 px-3 py-1 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>মার্ক করা রো একসাথে ফেরত</span>
                  </button>
                </div>
              )}
            </div>

            {rowReturnTarget && rowReturnTarget.length > 0 && (
              <div className="p-3 bg-amber-50 border-b border-amber-200 space-y-2">
                <div className="text-xs font-extrabold text-amber-950">
                  নির্বাচিত {toBnDigits(rowReturnTarget.length)}টি রো ইউজারের কাছে ফেরত পাঠানোর কারণ লিখুন:
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={rowReturnNote}
                    onChange={(e) => setRowReturnNote(e.target.value)}
                    placeholder="যেমন: প্রকল্পের নাম/পরিমাণ ভুল আছে, সংশোধন করে পুনরায় পাঠান..."
                    className="flex-1 min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold outline-none focus:border-amber-600"
                  />
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busy || !rowReturnNote.trim()}
                      onClick={() => void handleConfirmRowReturn(sub)}
                      className="min-h-[38px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-3.5 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      ফেরত পাঠান
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRowReturnTarget(null);
                        setRowReturnNote('');
                      }}
                      className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-700">
                  <tr>
                    {isPendingSub && (
                      <th className="px-2 py-2 w-8 text-center">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          onChange={toggleAllRows}
                          aria-label="সব রো নির্বাচন"
                          className="h-4 w-4 accent-[#E2136E] cursor-pointer"
                        />
                      </th>
                    )}
                    <th className="px-2 py-2 w-10 text-center">ক্রঃ</th>
                    {isBill ? (
                      <>
                        <th className="px-2 py-2">বিবরণ / খাত</th>
                        <th className="px-2 py-2 w-24 text-center">পরিমাণ</th>
                        <th className="px-2 py-2 w-28 text-right">টাকা</th>
                      </>
                    ) : (
                      <>
                        <th className="px-2 py-2 min-w-[100px]">ইউনিয়ন</th>
                        {isProjectStage && (
                          <>
                            <th className="px-2 py-2 w-20">প্রকল্প নং</th>
                            <th className="px-2 py-2 min-w-[160px]">প্রকল্পের নাম / কাজ</th>
                          </>
                        )}
                        <th className="px-2 py-2 min-w-[130px]">
                          {isUcf ? 'ডিলার / প্রাপক' : 'সভাপতি / প্রাপক'}
                        </th>
                        {isUcf && (
                          <>
                            <th className="px-2 py-2 min-w-[100px]">বিক্রয় কেন্দ্র</th>
                            <th className="px-2 py-2 w-16 text-center">কার্ড</th>
                          </>
                        )}
                        <th className="px-2 py-2 w-28 text-right">পরিমাণ (মে.টন)</th>
                      </>
                    )}
                    {isPendingSub && (
                      <th className="px-2 py-2 w-44 text-center">প্রতি রো অ্যাকশন</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r, idx) => {
                    const isChecked = selectedRowIndices.includes(idx);
                    const isEditing = editingRowIdx === idx;
                    return (
                      <tr
                        key={idx}
                        className={`${
                          isEditing
                            ? 'bg-amber-50/70'
                            : isChecked
                              ? 'bg-rose-50/50'
                              : 'hover:bg-slate-50/80'
                        }`}
                      >
                        {isPendingSub && (
                          <td className="px-2 py-2 text-center align-top">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleRow(idx)}
                              aria-label={`রো ${idx + 1} নির্বাচন`}
                              className="h-4 w-4 accent-[#E2136E] cursor-pointer mt-0.5"
                            />
                          </td>
                        )}
                        <td className="px-2 py-2 text-center font-bold text-slate-600 tabular-nums align-top">
                          {toBnDigits(idx + 1)}
                        </td>

                        {isBill ? (
                          isEditing ? (
                            <>
                              <td className="px-2 py-1.5">
                                <input
                                  type="text"
                                  value={String(rowDraft.desc ?? '')}
                                  onChange={(e) => setRowDraft((d) => ({ ...d, desc: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={String(rowDraft.qty ?? '')}
                                  onChange={(e) => setRowDraft((d) => ({ ...d, qty: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-center"
                                />
                              </td>
                              <td className="px-2 py-1.5">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={String(rowDraft.amt ?? '')}
                                  onChange={(e) => setRowDraft((d) => ({ ...d, amt: e.target.value }))}
                                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs text-right"
                                />
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="px-2 py-2 font-semibold text-slate-900">
                                {String(r.desc || 'বিবরণ')}
                              </td>
                              <td className="px-2 py-2 text-center tabular-nums text-slate-700">
                                {r.qty ? `${toBnDigits(Number(r.qty))} ${String(r.unit || 'টি')}` : '-'}
                              </td>
                              <td className="px-2 py-2 text-right font-extrabold text-[#E2136E] tabular-nums">
                                {formatBnMoney(Number(r.amt || 0))} ৳
                              </td>
                            </>
                          )
                        ) : isEditing ? (
                          <>
                            <td className="px-1.5 py-1.5 align-top">
                              <input
                                type="text"
                                value={String(rowDraft.unionName ?? '')}
                                onChange={(e) =>
                                  setRowDraft((d) => ({ ...d, unionName: e.target.value }))
                                }
                                placeholder="ইউনিয়ন"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                              />
                            </td>
                            {isProjectStage && (
                              <>
                                <td className="px-1.5 py-1.5 align-top">
                                  <input
                                    type="text"
                                    value={String(rowDraft.projectNo ?? '')}
                                    onChange={(e) =>
                                      setRowDraft((d) => ({ ...d, projectNo: e.target.value }))
                                    }
                                    placeholder="নং"
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </td>
                                <td className="px-1.5 py-1.5 align-top">
                                  <input
                                    type="text"
                                    value={String(rowDraft.projectName ?? '')}
                                    onChange={(e) =>
                                      setRowDraft((d) => ({ ...d, projectName: e.target.value }))
                                    }
                                    placeholder="প্রকল্পের নাম"
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </td>
                              </>
                            )}
                            <td className="px-1.5 py-1.5 align-top">
                              <input
                                type="text"
                                value={String(
                                  rowDraft.recipientName ??
                                    rowDraft.dealerName ??
                                    rowDraft.presidentName ??
                                    ''
                                )}
                                onChange={(e) =>
                                  setRowDraft((d) => ({
                                    ...d,
                                    recipientName: e.target.value,
                                    ...(isUcf ? { dealerName: e.target.value } : {}),
                                    ...(sub.entryKind === 'dc'
                                      ? { presidentName: e.target.value }
                                      : {}),
                                  }))
                                }
                                placeholder="প্রাপক"
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                              />
                            </td>
                            {isUcf && (
                              <>
                                <td className="px-1.5 py-1.5 align-top">
                                  <input
                                    type="text"
                                    value={String(rowDraft.salesCenter ?? '')}
                                    onChange={(e) =>
                                      setRowDraft((d) => ({ ...d, salesCenter: e.target.value }))
                                    }
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                  />
                                </td>
                                <td className="px-1.5 py-1.5 align-top">
                                  <input
                                    type="number"
                                    value={String(rowDraft.cardCount ?? '')}
                                    onChange={(e) =>
                                      setRowDraft((d) => ({ ...d, cardCount: e.target.value }))
                                    }
                                    className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-center"
                                  />
                                </td>
                              </>
                            )}
                            <td className="px-1.5 py-1.5 align-top">
                              <input
                                type="number"
                                step="0.001"
                                value={String(rowDraft.allocationQty ?? '')}
                                onChange={(e) =>
                                  setRowDraft((d) => ({ ...d, allocationQty: e.target.value }))
                                }
                                className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-right font-bold"
                              />
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-2 py-2 text-slate-800 font-semibold align-top">
                              {String(r.unionName || '-')}
                            </td>
                            {isProjectStage && (
                              <>
                                <td className="px-2 py-2 text-slate-700 font-bold tabular-nums align-top">
                                  {toBnDigits(String(r.projectNo || '-'))}
                                </td>
                                <td className="px-2 py-2 text-slate-900 font-semibold align-top">
                                  {String(r.projectName || '-')}
                                </td>
                              </>
                            )}
                            <td className="px-2 py-2 text-slate-900 font-bold align-top">
                              {String(
                                r.recipientName || r.dealerName || r.presidentName || '-'
                              )}
                            </td>
                            {isUcf && (
                              <>
                                <td className="px-2 py-2 text-slate-600 align-top">
                                  {String(r.salesCenter || '-')}
                                </td>
                                <td className="px-2 py-2 text-center tabular-nums align-top">
                                  {r.cardCount ? toBnDigits(Number(r.cardCount)) : '-'}
                                </td>
                              </>
                            )}
                            <td className="px-2 py-2 text-right font-extrabold text-[#E2136E] tabular-nums align-top whitespace-nowrap">
                              {formatBnQty(Number(r.allocationQty || 0), sub.category)}
                            </td>
                          </>
                        )}

                        {isPendingSub && (
                          <td className="px-2 py-1.5 text-center align-top whitespace-nowrap">
                            {isEditing ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleSaveRowEdit(sub)}
                                  title="সম্পাদনা সেভ"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2 py-1 text-[11px] font-bold cursor-pointer"
                                >
                                  <Save className="h-3 w-3" />
                                  <span>সেভ</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void handleApproveSelectedRows(sub, [idx], idx, rowDraft)
                                  }
                                  title="সম্পাদনাসহ অনুমোদন"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-1 text-[11px] font-bold cursor-pointer"
                                >
                                  <Check className="h-3 w-3" />
                                  <span>অনুমোদন</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingRowIdx(null);
                                    setRowDraft({});
                                  }}
                                  className="min-h-[30px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                                >
                                  বাতিল
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => startEditRow(idx, r)}
                                  title="এই রো এডিট করুন"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 px-2 py-1 text-[11px] font-bold cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  <span>এডিট</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleApproveSelectedRows(sub, [idx])}
                                  title="এই রো সেভ ও শিটে যুক্ত করুন"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-2 py-1 text-[11px] font-extrabold cursor-pointer disabled:opacity-50"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  <span>সেভ</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    setRowReturnTarget([idx]);
                                    setRowReturnNote('');
                                  }}
                                  title="এই রো ফেরত দিন"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 px-2 py-1 text-[11px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>ফেরত</span>
                                </button>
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
        </div>
      );
    }

    // Single-row Sheet-equivalent table + inline editor
    const primaryParty = String(
      p.dealerName || p.recipientName || p.employeeName || p.payee || p.khamarNo || '-'
    );
    const secondaryCol = String(
      p.ministryMemo || p.sourceMemo || p.bankName || p.lsdName || p.code || p.godownNo || '-'
    );
    const qtyOrAmtDisplay =
      p.depositedAmount || p.allot || p.grossAmount
        ? `${formatBnMoney(Number(p.depositedAmount || p.allot || p.grossAmount || 0))} টাকা`
        : p.bags
          ? `${toBnDigits(Number(p.bags))} বস্তা (${String(p.direction || '')})`
          : `${formatBnQty(
              Number(p.allocationQty || p.initialQty || p.totalRequestedQty || p.shortfallQty || 0),
              sub.category
            )} মে.টন`;

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {headerFields.map(([k, v], i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <div className="text-[10px] font-bold text-slate-500">{k}</div>
              <div className="text-xs font-extrabold text-slate-900 mt-0.5 break-words">{v}</div>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
          <div className="bg-slate-100 px-3 py-2 text-xs font-extrabold text-slate-800 flex items-center justify-between">
            <span>শিটে যা সেভ হবে (১টি এন্ট্রি রো)</span>
            {isPendingSub && !editingSingle && (
              <button
                type="button"
                onClick={() => startSingleEdit(sub)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
              >
                <Edit3 className="h-3 w-3" />
                <span>এডিট</span>
              </button>
            )}
          </div>

          {editingSingle && singleDraft ? (
            <div className="p-3 space-y-2.5 bg-amber-50/40">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    স্মারক / চালান / ডিও / খামাল নং
                  </label>
                  <input
                    type="text"
                    value={singleDraft.memoNo}
                    onChange={(e) => setSingleDraft((d) => (d ? { ...d, memoNo: e.target.value } : d))}
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">তারিখ</label>
                  <input
                    type="date"
                    value={singleDraft.entryDate}
                    onChange={(e) =>
                      setSingleDraft((d) => (d ? { ...d, entryDate: e.target.value } : d))
                    }
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    খাত / বিবরণ
                  </label>
                  <input
                    type="text"
                    value={singleDraft.category}
                    onChange={(e) =>
                      setSingleDraft((d) => (d ? { ...d, category: e.target.value } : d))
                    }
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    প্রাপক / ডিলার / খামাল
                  </label>
                  <input
                    type="text"
                    value={singleDraft.partyName}
                    onChange={(e) =>
                      setSingleDraft((d) => (d ? { ...d, partyName: e.target.value } : d))
                    }
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    উৎস / ব্যাংক / গোডাউন / কোড
                  </label>
                  <input
                    type="text"
                    value={singleDraft.secondaryInfo}
                    onChange={(e) =>
                      setSingleDraft((d) => (d ? { ...d, secondaryInfo: e.target.value } : d))
                    }
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                    পরিমাণ (মে.টন / টাকা / বস্তা)
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={singleDraft.qtyOrAmt}
                    onChange={(e) =>
                      setSingleDraft((d) => (d ? { ...d, qtyOrAmt: e.target.value } : d))
                    }
                    className="w-full min-h-[36px] rounded-xl border border-slate-300 bg-white px-2.5 text-xs font-extrabold"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingSingle(false);
                    setSingleDraft(null);
                  }}
                  className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveSingleEdit(sub, false)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 text-xs font-extrabold cursor-pointer"
                >
                  <Save className="h-3.5 w-3.5" />
                  <span>এডিট সেভ করুন</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void saveSingleEdit(sub, true)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 text-xs font-extrabold cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>সেভ ও শিটে অনুমোদন</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-extrabold text-slate-700">
                  <tr>
                    <th className="px-3 py-2">স্মারক / নং</th>
                    <th className="px-3 py-2">তারিখ</th>
                    <th className="px-3 py-2">প্রাপক / ডিলার / খামাল</th>
                    <th className="px-3 py-2">ব্যাংক / উৎস / কোড</th>
                    <th className="px-3 py-2 text-right">পরিমাণ / টাকা</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="px-3 py-2.5 font-bold text-slate-900">
                      {toBnDigits(sub.memoNo || '-')}
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {sub.entryDate ? formatBnDate(sub.entryDate) : '-'}
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-900">{primaryParty}</td>
                    <td className="px-3 py-2.5 text-slate-700">{secondaryCol}</td>
                    <td className="px-3 py-2.5 text-right font-extrabold text-[#E2136E] tabular-nums">
                      {qtyOrAmtDisplay}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  };

  const selectedPendingItems = pendingInFiltered.filter((s) => selectedIds.includes(s.id));
  const activePages = activeItem?.scannedPages || [];
  const currentPage = activePages[activePageIdx] || activePages[0] || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="পেন্ডিং এন্ট্রি অনুমোদন"
      className="no-print fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 text-white px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <span className="h-10 w-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center shrink-0 shadow-xs">
              <Clock className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-extrabold leading-tight flex items-center gap-2">
                <span>পেন্ডিং এন্ট্রি অনুমোদন কেন্দ্র</span>
                {counts.pending > 0 && (
                  <span className="rounded-full bg-amber-400 text-slate-950 px-2 py-0.5 text-[11px] font-extrabold tabular-nums">
                    {toBnDigits(counts.pending)}টি অপেক্ষমাণ
                  </span>
                )}
              </h2>
              <p className="text-[11px] text-slate-300 mt-0.5">
                স্ক্যানড ছবি ও শিটের প্রতি রো আলাদাভাবে যাচাই, এডিট, অনুমোদন বা ফেরত দিন
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                disabled={loading || busy}
                onClick={() => void onRefresh()}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-white/15 hover:bg-white/25 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>রিফ্রেশ</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="h-9 w-9 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {!isAdmin ? (
          <div className="p-6 sm:p-10 max-w-lg mx-auto w-full space-y-5 overflow-y-auto">
            <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 flex items-start gap-3">
              <ShieldCheck className="h-6 w-6 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  অ্যাডমিন অনুমোদন সেশন আনলক করুন
                </h3>
                <p className="text-xs text-slate-700 mt-1 leading-relaxed">
                  এন্ট্রি ইউজারদের পাঠানো পেন্ডিং তথ্য দেখতে এবং মূল শিটে অনুমোদন করতে আপনার অ্যাডমিন সেশন আনলক করা প্রয়োজন।
                </p>
              </div>
            </div>

            {feedback && (
              <div
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                  feedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {googleAccessToken && (
              <button
                type="button"
                disabled={unlockBusy}
                onClick={() => void handleGoogleAdminUnlock()}
                className="w-full min-h-[46px] inline-flex items-center justify-center gap-2 rounded-2xl bg-[#E2136E] hover:bg-[#C2185B] text-white text-sm font-extrabold shadow-sm cursor-pointer disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {unlockBusy
                    ? 'যাচাই হচ্ছে...'
                    : `Google অ্যাকাউন্ট (${googleEmail || 'Admin'}) দিয়ে আনলক করুন`}
                </span>
              </button>
            )}

            <form
              onSubmit={(e) => void handlePasscodeAdminUnlock(e)}
              className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3"
            >
              <label className="block text-xs font-bold text-slate-700">
                অথবা অ্যাডমিন পাসকোড দিয়ে আনলক করুন
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    value={passcodeInput}
                    onChange={(e) => setPasscodeInput(e.target.value)}
                    placeholder="অ্যাডমিন পাসকোড লিখুন..."
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-sm font-semibold text-slate-900 outline-none focus:border-[#E2136E]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={unlockBusy || !passcodeInput.trim()}
                  className="min-h-[42px] rounded-xl bg-slate-900 hover:bg-slate-800 px-4 text-xs font-extrabold text-white cursor-pointer disabled:opacity-50"
                >
                  আনলক
                </button>
              </div>
            </form>
          </div>
        ) : (
          <>
            {/* Filters */}
            <div className="px-4 sm:px-6 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'all', label: `সব শাখা (${toBnDigits(counts.pending)})` },
                    { key: 'upazila', label: `উপজেলা (${toBnDigits(counts.byBranchPending.upazila)})` },
                    { key: 'lsd', label: `এলএসডি (${toBnDigits(counts.byBranchPending.lsd)})` },
                    { key: 'accounts', label: `অর্থ (${toBnDigits(counts.byBranchPending.accounts)})` },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    onClick={() => {
                      setBranchFilter(b.key);
                      setSelectedIds([]);
                    }}
                    className={`min-h-[34px] rounded-full px-3 py-1 text-xs font-bold border cursor-pointer transition-colors ${
                      branchFilter === b.key
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: 'pending', label: `পেন্ডিং (${toBnDigits(counts.pending)})` },
                    { key: 'returned', label: `ফেরত (${toBnDigits(counts.returned)})` },
                    { key: 'approved', label: `অনুমোদিত (${toBnDigits(counts.approved)})` },
                  ] as const
                ).map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st.key);
                      setSelectedIds([]);
                    }}
                    className={`min-h-[34px] rounded-xl px-3 py-1 text-xs font-bold border cursor-pointer ${
                      statusFilter === st.key
                        ? 'bg-[#E2136E] text-white border-[#E2136E]'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-rose-50'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Batch Select, Bulk Approve & Bulk Return Strip (only on Pending tab) */}
            {statusFilter === 'pending' && pendingInFiltered.length > 0 && (
              <div className="px-4 sm:px-6 py-2 bg-amber-50/80 border-b border-amber-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={toggleSelectAllPending}
                  className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer"
                >
                  {allFilteredPendingSelected ? (
                    <CheckSquare className="h-4 w-4 text-[#E2136E]" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-500" />
                  )}
                  <span>
                    সব এন্ট্রি নির্বাচন করুন ({toBnDigits(selectedPendingItems.length)} /{' '}
                    {toBnDigits(pendingInFiltered.length)})
                  </span>
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy || selectedPendingItems.length === 0}
                    onClick={() => void handleApproveItems(selectedPendingItems)}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-40"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    <span>একসাথে সেভ ({toBnDigits(selectedPendingItems.length)}টি)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedPendingItems.length === 0}
                    onClick={() => {
                      setBatchReturnMode(true);
                      setReturnOpen(true);
                      setReturnNote('');
                    }}
                    className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 px-3.5 py-1 text-xs font-extrabold cursor-pointer disabled:opacity-40"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>একসাথে ফেরত ({toBnDigits(selectedPendingItems.length)}টি)</span>
                  </button>
                </div>
              </div>
            )}

            {returnOpen && batchReturnMode && selectedPendingItems.length > 0 && (
              <div className="mx-4 sm:mx-6 mt-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3 space-y-2 shrink-0">
                <div className="text-xs font-extrabold text-amber-950">
                  নির্বাচিত {toBnDigits(selectedPendingItems.length)}টি পেন্ডিং এন্ট্রি একসাথে ফেরত পাঠানোর কারণ লিখুন:
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={returnNote}
                    onChange={(e) => setReturnNote(e.target.value)}
                    placeholder="সংশোধনের নির্দেশনা লিখুন..."
                    className="flex-1 min-h-[38px] rounded-xl border border-amber-300 bg-white px-3 text-xs outline-none focus:border-amber-600"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !returnNote.trim()}
                      onClick={() => void handleReturnItems(selectedPendingItems, returnNote)}
                      className="min-h-[38px] rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                    >
                      একসাথে ফেরত পাঠান
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReturnOpen(false);
                        setBatchReturnMode(false);
                      }}
                      className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      বাতিল
                    </button>
                  </div>
                </div>
              </div>
            )}

            {feedback && (
              <div
                className={`mx-4 sm:mx-6 mt-2.5 rounded-xl border px-3.5 py-2 text-xs font-bold flex items-center justify-between gap-2 shrink-0 ${
                  feedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-rose-200 bg-rose-50 text-rose-900'
                }`}
              >
                <span>{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Main Split View: Left Queue + Right Detailed Row Table & Scanned Image */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* Left List */}
              <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto p-3 space-y-2 max-h-[30vh] lg:max-h-none bg-slate-50/40">
                {filteredList.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-500">
                    এই ফিল্টারে কোনো এন্ট্রি পাওয়া যায়নি।
                  </div>
                ) : (
                  filteredList.map((item) => {
                    const isActive = item.id === activeId;
                    const isChecked = selectedIds.includes(item.id);
                    const bMeta = RBAC_BRANCH_META.find((b) => b.key === item.branch);
                    const sMeta = STATUS_BADGE[item.status];
                    const itemRows = getMultiRowMeta(item);
                    return (
                      <div
                        key={item.id}
                        onClick={() => setActiveId(item.id)}
                        className={`rounded-2xl border p-2.5 cursor-pointer transition-all ${
                          isActive
                            ? 'border-[#E2136E] bg-rose-50/50 shadow-xs'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {item.status === 'pending' && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(item.id);
                              }}
                              className="mt-0.5 shrink-0 cursor-pointer"
                              aria-label="নির্বাচন করুন"
                            >
                              {isChecked ? (
                                <CheckSquare className="h-4 w-4 text-[#E2136E]" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400" />
                              )}
                            </button>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1 mb-1">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${BRANCH_COLORS[item.branch]}`}
                              >
                                {bMeta?.label || item.branch}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${sMeta.cls}`}
                              >
                                {sMeta.label}
                              </span>
                              {itemRows && itemRows.rows.length > 0 && (
                                <span className="rounded-full bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                                  {toBnDigits(itemRows.rows.length)}টি রো
                                </span>
                              )}
                              {item.scannedPages.length > 0 && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[10px] font-bold">
                                  <FileImage className="h-3 w-3" />
                                  {toBnDigits(item.scannedPages.length)}
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-extrabold text-slate-900 leading-snug">
                              {item.summaryTitle}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                              <span className="font-bold text-[#E2136E]">
                                {item.summaryQtyOrAmt}
                              </span>
                              <span className="text-slate-500">
                                {item.submittedByName} · {formatBnDate(item.submittedAt.slice(0, 10))}
                              </span>
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Right Side-by-Side Detail + Sheet Row Table + Scanned Photo */}
              <div className="lg:col-span-8 overflow-y-auto p-3.5 sm:p-5 space-y-4">
                {!activeItem ? (
                  <div className="py-16 text-center text-xs text-slate-500">
                    বিস্তারিত দেখতে বাম পাশের তালিকা থেকে একটি এন্ট্রি নির্বাচন করুন।
                  </div>
                ) : (
                  <>
                    {/* Top Summary & Actions */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                          {activeItem.summaryTitle}
                        </h3>
                        <div className="text-xs font-bold text-[#E2136E] mt-0.5">
                          {activeItem.summaryQtyOrAmt}
                        </div>
                        <div className="text-[11px] text-slate-600 mt-1">
                          প্রেরক: <strong>{activeItem.submittedByName}</strong> ({activeItem.submittedByEmail})
                          {' · '}জমা: {formatBnDate(activeItem.submittedAt.slice(0, 10))}
                        </div>
                      </div>
                      <span
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${STATUS_BADGE[activeItem.status].cls}`}
                      >
                        {STATUS_BADGE[activeItem.status].label}
                      </span>
                    </div>

                    {activeItem.reviewNote && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>অ্যাডমিনের নোট:</strong> {activeItem.reviewNote}
                        </div>
                      </div>
                    )}

                    {/* Full Submission Action Bar */}
                    <div className="flex flex-wrap items-center gap-2">
                      {activeItem.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveItems([activeItem])}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>সম্পূর্ণটি অনুমোদন ও শিটে যুক্ত করুন</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setBatchReturnMode(false);
                              setReturnOpen((v) => !v);
                              setReturnNote('');
                            }}
                            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 px-3.5 py-1.5 text-xs font-extrabold cursor-pointer"
                          >
                            <RotateCcw className="h-4 w-4" />
                            <span>সম্পূর্ণটি ফেরত দিন</span>
                          </button>
                        </>
                      )}

                      {confirmDeleteId === activeItem.id ? (
                        <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1.5 text-xs">
                          <span className="font-bold text-rose-900">নিশ্চিত?</span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteItem(activeItem.id)}
                            className="rounded-lg bg-rose-600 text-white px-2.5 py-1 font-bold cursor-pointer"
                          >
                            হ্যাঁ, মুছুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-lg bg-white border border-slate-200 px-2 py-1 font-bold text-slate-700 cursor-pointer"
                          >
                            না
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setConfirmDeleteId(activeItem.id)}
                          className="min-h-[40px] ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-700 px-3 py-1.5 text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>মুছুন</span>
                        </button>
                      )}
                    </div>

                    {returnOpen && !batchReturnMode && activeItem.status === 'pending' && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50/80 p-3.5 space-y-2.5">
                        <label className="block text-xs font-extrabold text-amber-950">
                          কী সংশোধন করতে হবে তা লিখে ইউজারের কাছে ফেরত পাঠান:
                        </label>
                        <textarea
                          rows={2}
                          value={returnNote}
                          onChange={(e) => setReturnNote(e.target.value)}
                          placeholder="যেমন: স্মারক নম্বর/পরিমাণ মূল চিঠির সাথে মিলছে না, সংশোধন করে পুনরায় পাঠান..."
                          className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-amber-600"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setReturnOpen(false)}
                            className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                          >
                            বাতিল
                          </button>
                          <button
                            type="button"
                            disabled={busy || !returnNote.trim()}
                            onClick={() => void handleReturnItems([activeItem], returnNote)}
                            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                          >
                            ফেরত পাঠান
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Sheet-equivalent Individual Rows Table (Edit / Save / Return per row + Bulk) */}
                    {renderSheetRowTable(activeItem)}

                    {/* Scanned Photo / PDF Viewer */}
                    <div className="rounded-2xl border border-slate-200 overflow-hidden bg-slate-50">
                      <div className="px-3.5 py-2.5 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
                          <FileText className="h-4 w-4 text-[#E2136E]" />
                          <span>
                            সংযুক্ত মূল স্ক্যানড ছবি / PDF ({toBnDigits(activePages.length)}টি)
                          </span>
                        </div>
                        {activePages.length > 0 && currentPage && !currentPage.mimeType.includes('pdf') && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setZoomScale((z) => Math.max(0.6, +(z - 0.25).toFixed(2)))}
                              className="h-7 w-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center text-slate-700 cursor-pointer"
                              title="ছোট করুন"
                            >
                              <ZoomOut className="h-3.5 w-3.5" />
                            </button>
                            <span className="text-[11px] font-bold text-slate-700 min-w-[44px] text-center">
                              {toBnDigits(Math.round(zoomScale * 100))}%
                            </span>
                            <button
                              type="button"
                              onClick={() => setZoomScale((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                              className="h-7 w-7 rounded-lg bg-white border border-slate-300 flex items-center justify-center text-slate-700 cursor-pointer"
                              title="বড় করুন"
                            >
                              <ZoomIn className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {activePages.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-500">
                          এই এন্ট্রির সাথে কোনো ছবি বা PDF সংযুক্ত নেই (ম্যানুয়াল এন্ট্রি)।
                        </div>
                      ) : (
                        <div className="p-3 space-y-2.5">
                          {activePages.length > 1 && (
                            <div className="flex flex-wrap gap-1.5">
                              {activePages.map((_, idx) => (
                                <button
                                  key={idx}
                                  type="button"
                                  onClick={() => setActivePageIdx(idx)}
                                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                                    idx === activePageIdx
                                      ? 'bg-[#E2136E] text-white border-[#E2136E]'
                                      : 'bg-white text-slate-700 border-slate-300'
                                  }`}
                                >
                                  পৃষ্ঠা {toBnDigits(idx + 1)}
                                </button>
                              ))}
                            </div>
                          )}

                          {currentPage && currentPage.mimeType.includes('pdf') ? (
                            <iframe
                              src={currentPage.dataUrl}
                              title="সংযুক্ত PDF"
                              className="w-full h-[400px] rounded-xl border border-slate-300 bg-white"
                            />
                          ) : currentPage ? (
                            <div className="overflow-auto max-h-[440px] rounded-xl border border-slate-200 bg-slate-900/5 p-2 flex justify-center">
                              <img
                                src={currentPage.dataUrl}
                                alt="সংযুক্ত স্ক্যান কপি"
                                style={{
                                  transform: `scale(${zoomScale})`,
                                  transformOrigin: 'top center',
                                }}
                                className="max-w-full rounded-lg shadow-sm transition-transform"
                              />
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
