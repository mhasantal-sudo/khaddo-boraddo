import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CheckSquare,
  Clock,
  FileImage,
  FileText,
  KeyRound,
  RefreshCw,
  RotateCcw,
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

  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNote, setReturnNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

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
      setReturnNote('');
      setConfirmDeleteId(null);
    }
  }, [open, initialBranchFilter]);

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
    setReturnNote('');
    setConfirmDeleteId(null);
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

  const handleReturnItem = async (item: PendingEntrySubmission) => {
    const cleanNote = returnNote.trim();
    if (!cleanNote) {
      setFeedback({ type: 'err', text: 'সংশোধনের কারণ বা নির্দেশনা লিখুন।' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await reviewSubmissions({
        ids: [item.id],
        action: 'return',
        reviewNote: cleanNote,
      });
      setReturnOpen(false);
      setReturnNote('');
      setSelectedIds((prev) => prev.filter((id) => id !== item.id));
      await onRefresh();
      setFeedback({
        type: 'ok',
        text: `এন্ট্রিটি সংশোধনের নির্দেশনাসহ ${item.submittedByName}-এর কাছে ফেরত পাঠানো হয়েছে।`,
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

  const selectedPendingItems = pendingInFiltered.filter((s) => selectedIds.includes(s.id));

  const renderPayloadDetailRows = (sub: PendingEntrySubmission) => {
    const p = sub.payload || {};
    const kindMeta = RBAC_PERMISSION_LIST.find((k) => k.key === sub.entryKind);
    const branchMeta = RBAC_BRANCH_META.find((b) => b.key === sub.branch);
    const rows = Array.isArray(p.rows) ? (p.rows as Array<Record<string, unknown>>) : null;
    const accItems = Array.isArray(p.items)
      ? (p.items as Array<{ desc?: string; amt?: number; qty?: number; unit?: string }>)
      : null;

    const pairs: Array<[string, string]> = [
      ['শাখা ও ধরন', `${branchMeta?.label || sub.branch} · ${kindMeta?.label || sub.entryKind}`],
      ...(sub.category ? [['খাত', sub.category] as [string, string]] : []),
      ...(sub.fy ? [['অর্থবছর', toBnDigits(sub.fy)] as [string, string]] : []),
      ...(sub.memoNo ? [['স্মারক / নম্বর', toBnDigits(sub.memoNo)] as [string, string]] : []),
      ...(sub.entryDate ? [['তারিখ', formatBnDate(sub.entryDate)] as [string, string]] : []),
      ...(p.sourceMemo
        ? [['উৎস স্মারক', toBnDigits(String(p.sourceMemo))] as [string, string]]
        : []),
      ...(p.ministryMemo && sub.entryKind !== 'ministry'
        ? [['মন্ত্রণালয় স্মারক', toBnDigits(String(p.ministryMemo))] as [string, string]]
        : []),
      ...(p.grain ? [['খাদ্যশস্য', String(p.grain)] as [string, string]] : []),
      ...(p.allocationQty
        ? [['মোট পরিমাণ', `${formatBnQty(Number(p.allocationQty), sub.category)} মে.টন`] as [string, string]]
        : []),
      ...(p.challanType
        ? [['চালানের ধরন', String(p.challanType)] as [string, string]]
        : []),
      ...(p.dealerName
        ? [['ডিলার / জমাদানকারী', String(p.dealerName)] as [string, string]]
        : []),
      ...(p.bankName ? [['ব্যাংক', String(p.bankName)] as [string, string]] : []),
      ...(p.depositedAmount
        ? [['জমাকৃত টাকা', `${formatBnMoney(Number(p.depositedAmount))} টাকা`] as [string, string]]
        : []),
      ...(p.doNo ? [['ডিও / ইনভয়েস নং', toBnDigits(String(p.doNo))] as [string, string]] : []),
      ...(p.lsdName ? [['এলএসডি', String(p.lsdName)] as [string, string]] : []),
      ...(p.recipientName
        ? [['প্রাপক', String(p.recipientName)] as [string, string]]
        : []),
      ...(p.commodity ? [['পণ্য', String(p.commodity)] as [string, string]] : []),
      ...(p.godownNo ? [['গোডাউন নং', toBnDigits(String(p.godownNo))] as [string, string]] : []),
      ...(p.khamarNo ? [['খামাল নং', toBnDigits(String(p.khamarNo))] as [string, string]] : []),
      ...(p.initialBags
        ? [['বস্তার সংখ্যা', `${toBnDigits(Number(p.initialBags))} বস্তা (${String(p.bagType || '')})`] as [string, string]]
        : []),
      ...(p.initialQty
        ? [['পরিমাণ', `${formatBnQty(Number(p.initialQty))} মে.টন`] as [string, string]]
        : []),
      ...(p.totalRequestedQty
        ? [['বিতরণ পরিমাণ', `${formatBnQty(Number(p.totalRequestedQty))} মে.টন`] as [string, string]]
        : []),
      ...(p.bags ? [['খালি বস্তা', `${toBnDigits(Number(p.bags))} টি (${String(p.direction || '')})`] as [string, string]] : []),
      ...(p.shortfallQty
        ? [['গুদাম ঘাটতি', `${formatBnQty(Number(p.shortfallQty))} মে.টন`] as [string, string]]
        : []),
      ...(p.code ? [['অর্থনৈতিক কোড', toBnDigits(String(p.code))] as [string, string]] : []),
      ...(p.allot
        ? [['বরাদ্দের টাকা', `${formatBnMoney(Number(p.allot))} টাকা`] as [string, string]]
        : []),
      ...(p.voucher ? [['ভাউচার নং', toBnDigits(String(p.voucher))] as [string, string]] : []),
      ...(p.payee ? [['প্রাপক / প্রতিষ্ঠান', String(p.payee)] as [string, string]] : []),
      ...(p.totalAmount
        ? [['মোট বিল', `${formatBnMoney(Number(p.totalAmount))} টাকা`] as [string, string]]
        : []),
      ...(p.vat ? [['মূসক (VAT)', `${formatBnMoney(Number(p.vat))} টাকা`] as [string, string]] : []),
      ...(p.tax ? [['আয়কর (Tax)', `${formatBnMoney(Number(p.tax))} টাকা`] as [string, string]] : []),
      ...(p.employeeName
        ? [['কর্মচারী/কর্মকর্তা', `${String(p.employeeName)} (${String(p.salaryMonth || 'মাসিক')})`] as [string, string]]
        : []),
      ...(p.grossAmount
        ? [['মোট বেতন', `${formatBnMoney(Number(p.grossAmount))} টাকা`] as [string, string]]
        : []),
      ...(p.comment || p.note || p.shortfallNote || p.sourceOrNote
        ? [
            [
              'মন্তব্য / নোট',
              String(p.comment || p.note || p.shortfallNote || p.sourceOrNote),
            ] as [string, string],
          ]
        : []),
    ];

    return (
      <div className="space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {pairs.map(([k, v], i) => (
            <div key={i} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
              <div className="text-[10.5px] font-bold text-slate-500">{k}</div>
              <div className="text-xs font-extrabold text-slate-900 mt-0.5 break-words">{v}</div>
            </div>
          ))}
        </div>

        {rows && rows.length > 0 && (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700">
              প্রাপক / প্রকল্প তালিকা ({toBnDigits(rows.length)}টি)
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-slate-100">
              {rows.map((r, idx) => (
                <div
                  key={idx}
                  className="px-3 py-2 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">
                      {toBnDigits(idx + 1)}.{' '}
                      {String(r.recipientName || r.dealerName || r.projectName || r.unionName || 'প্রাপক')}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {[r.unionName, r.salesCenter, r.projectNo ? `প্রকল্প #${r.projectNo}` : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <div className="font-extrabold text-[#E2136E] shrink-0 tabular-nums">
                    {formatBnQty(Number(r.allocationQty || 0), sub.category)} মে.টন
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {accItems && accItems.length > 0 && (
          <div className="rounded-xl border border-slate-200 overflow-hidden">
            <div className="bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700">
              বিলের খাতওয়ারি বিবরণ ({toBnDigits(accItems.length)}টি)
            </div>
            <div className="max-h-40 overflow-y-auto divide-y divide-slate-100">
              {accItems.map((it, idx) => (
                <div
                  key={idx}
                  className="px-3 py-1.5 text-xs flex items-center justify-between gap-2"
                >
                  <span className="font-semibold text-slate-800">
                    {it.desc || 'বিবরণ'}
                    {it.qty && Number(it.qty) > 0 ? (
                      <span className="ml-1.5 text-[11px] font-bold text-indigo-700">
                        ({toBnDigits(it.qty)} {it.unit || 'টি'})
                      </span>
                    ) : null}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums shrink-0">
                    {formatBnMoney(Number(it.amt || 0))} টাকা
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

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
                ইউজারদের পাঠানো সব এন্ট্রি ও স্ক্যান করা কপি যাচাই করে একসাথে বা পৃথকভাবে অনুমোদন করুন অথবা সংশোধনের জন্য ফেরত দিন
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
            {/* Filters + Batch Action Bar */}
            <div className="px-4 sm:px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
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

            {/* Batch Select & Approve Strip (only on Pending tab) */}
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
                    সব নির্বাচন করুন ({toBnDigits(selectedPendingItems.length)} /{' '}
                    {toBnDigits(pendingInFiltered.length)})
                  </span>
                </button>

                <button
                  type="button"
                  disabled={busy || selectedPendingItems.length === 0}
                  onClick={() => void handleApproveItems(selectedPendingItems)}
                  className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-1.5 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {busy
                      ? 'প্রক্রিয়াধীন...'
                      : `ব্যাচ অনুমোদন করুন (${toBnDigits(selectedPendingItems.length)}টি)`}
                  </span>
                </button>
              </div>
            )}

            {feedback && (
              <div
                className={`mx-4 sm:mx-6 mt-3 rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 shrink-0 ${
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

            {/* Main Split View: Left List + Right Side-by-Side Detail & Scanned Photo */}
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
              {/* Left List */}
              <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 overflow-y-auto p-3 space-y-2 max-h-[34vh] lg:max-h-none bg-slate-50/40">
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
                    return (
                      <div
                        key={item.id}
                        onClick={() => setActiveId(item.id)}
                        className={`rounded-2xl border p-3 cursor-pointer transition-all ${
                          isActive
                            ? 'border-[#E2136E] bg-rose-50/50 shadow-xs'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-start gap-2.5">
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
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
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
                              {item.editRevision > 1 && (
                                <span className="rounded-full bg-indigo-100 text-indigo-800 px-2 py-0.5 text-[10px] font-bold">
                                  সংশোধিত ({toBnDigits(item.editRevision)})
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

              {/* Right Side-by-Side Detail + Scanned Photo/PDF */}
              <div className="lg:col-span-7 overflow-y-auto p-4 sm:p-5 space-y-4">
                {!activeItem ? (
                  <div className="py-16 text-center text-xs text-slate-500">
                    বিস্তারিত দেখতে বাম পাশের তালিকা থেকে একটি এন্ট্রি নির্বাচন করুন।
                  </div>
                ) : (
                  <>
                    {/* Top Summary & Submitter */}
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-wrap items-start justify-between gap-3">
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

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-2">
                      {activeItem.status === 'pending' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveItems([activeItem])}
                            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-extrabold shadow-xs cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-4 w-4" />
                            <span>অনুমোদন ও শিটে যুক্ত করুন</span>
                          </button>

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setReturnOpen((v) => !v)}
                            className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950 px-3.5 py-2 text-xs font-extrabold cursor-pointer"
                          >
                            <RotateCcw className="h-4 w-4" />
                            <span>সংশোধনের জন্য ফেরত দিন</span>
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
                          className="min-h-[42px] ml-auto inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-700 px-3 py-2 text-xs font-bold cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>মুছুন</span>
                        </button>
                      )}
                    </div>

                    {returnOpen && activeItem.status === 'pending' && (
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
                            onClick={() => void handleReturnItem(activeItem)}
                            className="rounded-xl bg-amber-600 hover:bg-amber-700 text-white px-4 py-1.5 text-xs font-extrabold cursor-pointer disabled:opacity-50"
                          >
                            ফেরত পাঠান
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Structured Data Breakdown */}
                    {renderPayloadDetailRows(activeItem)}

                    {/* Scanned Photo / PDF Side-by-Side Viewer */}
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
                              className="w-full h-[420px] rounded-xl border border-slate-300 bg-white"
                            />
                          ) : currentPage ? (
                            <div className="overflow-auto max-h-[460px] rounded-xl border border-slate-200 bg-slate-900/5 p-2 flex justify-center">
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
