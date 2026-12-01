import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Lock,
  Printer,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type {
  AllocationDatabase,
  ArchiveModuleKey,
  SavedOfficialArchiveDoc,
} from '../types/allocation';
import { accNum, calcBillTotals, k2 } from '../shared/accountsEngine';
import { formatBnDate, toBnDigits } from '../shared/bnUtils';
import {
  ARCHIVE_SECTION_FILTERS,
  cloneArchiveJson,
  exportPdfFromElementList,
  getArchiveKindBadgeLabel,
  triggerPrintCurrentPage,
  type FrozenAccountsSheetPayload,
  type FrozenAiLetterPayload,
  type FrozenOfficialA4Payload,
  type FrozenPakkhikPayload,
  type FrozenTr21Payload,
} from '../shared/officialArchiveUtils';
import {
  OfficialA4Document,
  type OfficialA4DocumentHandle,
} from './OfficialA4Document';
import { PakkhikA4Pages } from './PakkhikA4Pages';
import { Tr21A4Pages } from './Tr21A4Pages';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';

type ActionResult = { ok: boolean; message?: string; error?: string };

export interface OfficialArchiveViewProps {
  module: ArchiveModuleKey;
  db: AllocationDatabase;
  fyFilter?: string;
  initialSelectedId?: string | null;
  onUpdateArchiveIntentional: (
    id: string,
    patch: Partial<
      Pick<
        SavedOfficialArchiveDoc,
        'title' | 'memoNo' | 'memoDate' | 'periodLabel' | 'orientation' | 'frozenPayload'
      >
    >
  ) => ActionResult;
  onDeleteArchive: (id: string) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}

const MODULE_TITLES: Record<ArchiveModuleKey, string> = {
  upazila: 'উপজেলা শাখার পূর্ববর্তী পত্র (স্থায়ী আর্কাইভ)',
  lsd: 'এলএসডি / গুদাম শাখার পূর্ববর্তী পত্র (স্থায়ী আর্কাইভ)',
  accounts: 'হিসাব ও অর্থ শাখার পূর্ববর্তী পত্র (স্থায়ী আর্কাইভ)',
};

export const OfficialArchiveView: React.FC<OfficialArchiveViewProps> = ({
  module,
  db,
  fyFilter,
  initialSelectedId,
  onUpdateArchiveIntentional,
  onDeleteArchive,
  onNotify,
}) => {
  const allArchives = db.officialArchives || [];
  const moduleDocs = useMemo(
    () =>
      allArchives
        .filter((d) => d.module === module)
        .filter((d) => (!fyFilter || !d.fy ? true : d.fy === fyFilter))
        .slice()
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')),
    [allArchives, module, fyFilter]
  );

  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [isEditingUnlocked, setIsEditingUnlocked] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [pendingAutoPdfId, setPendingAutoPdfId] = useState<string | null>(null);

  // Edit drafts tailored cleanly per snapshot kind
  const [editTitle, setEditTitle] = useState('');
  const [editMemoNo, setEditMemoNo] = useState('');
  const [editMemoDate, setEditMemoDate] = useState('');
  const [editPeriodLabel, setEditPeriodLabel] = useState('');
  const [editA4, setEditA4] = useState<FrozenOfficialA4Payload | null>(null);
  const [editLetter, setEditLetter] = useState<FrozenAiLetterPayload | null>(null);
  const [editPakkhik, setEditPakkhik] = useState<FrozenPakkhikPayload | null>(null);
  const [editTr21, setEditTr21] = useState<FrozenTr21Payload | null>(null);
  const [editAccSheet, setEditAccSheet] = useState<FrozenAccountsSheetPayload | null>(null);

  const a4Ref = useRef<OfficialA4DocumentHandle>(null);
  const customHostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialSelectedId) {
      setSelectedId(initialSelectedId);
      setIsEditingUnlocked(false);
    }
  }, [initialSelectedId]);

  // Reset filter when switching module
  useEffect(() => {
    setSectionFilter('all');
    setSearchQuery('');
    setSelectedId(null);
    setIsEditingUnlocked(false);
    setShowUnlockModal(false);
  }, [module]);

  useEffect(() => {
    if (selectedId && typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [selectedId]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return moduleDocs.filter((d) => {
      if (sectionFilter !== 'all' && d.sectionKey !== sectionFilter) return false;
      if (!q) return true;
      return (
        (d.title || '').toLowerCase().includes(q) ||
        (d.memoNo || '').toLowerCase().includes(q) ||
        (d.memoDate || '').toLowerCase().includes(q) ||
        (d.sectionLabel || '').toLowerCase().includes(q) ||
        (d.periodLabel || '').toLowerCase().includes(q)
      );
    });
  }, [moduleDocs, sectionFilter, searchQuery]);

  const activeDoc = useMemo(
    () => moduleDocs.find((d) => d.id === selectedId) || null,
    [moduleDocs, selectedId]
  );

  const runPdfDownloadForDoc = async (doc: SavedOfficialArchiveDoc) => {
    setIsExporting(true);
    try {
      const safeFile = `${doc.sectionKey}_${doc.memoNo || 'Doc'}_${doc.memoDate || ''}.pdf`;
      if (doc.snapshotKind === 'official_a4') {
        if (a4Ref.current) {
          await a4Ref.current.exportPdf();
          onNotify?.(true, 'আর্কাইভকৃত পত্রের পিডিএফ ডাউনলোড হয়েছে।');
        }
        return;
      }

      const host = customHostRef.current;
      if (!host) return;
      const a4Pages = Array.from(host.querySelectorAll<HTMLElement>('.official-a4-page'));
      if (doc.snapshotKind === 'accounts_sheet') {
        const target = a4Pages[0] || host;
        await exportPdfFromElementList([target], {
          fileName: safeFile,
          orientation: doc.orientation,
          multiSliceSingleNode: true,
        });
      } else {
        const nodes = a4Pages.length > 0 ? a4Pages : [host];
        await exportPdfFromElementList(nodes, {
          fileName: safeFile,
          orientation: doc.orientation,
        });
      }
      onNotify?.(true, 'আর্কাইভকৃত পত্রের পিডিএফ ডাউনলোড হয়েছে।');
    } catch (err) {
      onNotify?.(
        false,
        `পিডিএফ ডাউনলোড ব্যর্থ: ${err instanceof Error ? err.message : 'অজানা ত্রুটি'}`
      );
    } finally {
      setIsExporting(false);
    }
  };

  useEffect(() => {
    if (!pendingAutoPdfId || !activeDoc || activeDoc.id !== pendingAutoPdfId || isEditingUnlocked) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runPdfDownloadForDoc(activeDoc).finally(() => {
        setPendingAutoPdfId(null);
      });
    }, 220);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoPdfId, activeDoc, isEditingUnlocked]);

  const openIntentionalEdit = (doc: SavedOfficialArchiveDoc) => {
    setShowUnlockModal(false);
    setEditTitle(doc.title || '');
    setEditMemoNo(doc.memoNo || '');
    setEditMemoDate(doc.memoDate || '');
    setEditPeriodLabel(doc.periodLabel || '');
    setEditA4(null);
    setEditLetter(null);
    setEditPakkhik(null);
    setEditTr21(null);
    setEditAccSheet(null);

    if (doc.snapshotKind === 'official_a4') {
      setEditA4(cloneArchiveJson(doc.frozenPayload as FrozenOfficialA4Payload));
    } else if (doc.snapshotKind === 'ai_letter') {
      setEditLetter(cloneArchiveJson(doc.frozenPayload as FrozenAiLetterPayload));
    } else if (doc.snapshotKind === 'pakkhik') {
      setEditPakkhik(cloneArchiveJson(doc.frozenPayload as FrozenPakkhikPayload));
    } else if (doc.snapshotKind === 'tr21') {
      setEditTr21(cloneArchiveJson(doc.frozenPayload as FrozenTr21Payload));
    } else if (doc.snapshotKind === 'accounts_sheet') {
      setEditAccSheet(cloneArchiveJson(doc.frozenPayload as FrozenAccountsSheetPayload));
    }
    setIsEditingUnlocked(true);
  };

  const handleSaveIntentionalEdit = async () => {
    if (!activeDoc) return;
    if (!editMemoNo.trim()) {
      onNotify?.(false, 'স্মারক / টোকেন নম্বর খালি রাখা যাবে না।');
      return;
    }

    let nextFrozen: unknown = activeDoc.frozenPayload;
    if (activeDoc.snapshotKind === 'official_a4' && editA4) {
      nextFrozen = {
        ...editA4,
        memoNo: editMemoNo.trim(),
        memoDate: editMemoDate.trim(),
      };
    } else if (activeDoc.snapshotKind === 'ai_letter' && editLetter) {
      nextFrozen = {
        ...editLetter,
        draftSnapshot: {
          ...editLetter.draftSnapshot,
          memoNo: editMemoNo.trim(),
          dateIso: editMemoDate.trim(),
          updatedAt: new Date().toISOString(),
        },
      };
    } else if (activeDoc.snapshotKind === 'pakkhik' && editPakkhik) {
      nextFrozen = {
        ...editPakkhik,
        memoNo: editMemoNo.trim(),
        reportDate: editMemoDate.trim(),
        reportData: {
          ...editPakkhik.reportData,
          reportDate: editMemoDate.trim() || editPakkhik.reportData.reportDate,
        },
      };
    } else if (activeDoc.snapshotKind === 'tr21' && editTr21) {
      const tots = calcBillTotals(
        {
          items: editTr21.items,
          deds: editTr21.deds.map((d) => ({ ...d })),
          prev: accNum(editTr21.prev),
          extra: accNum(editTr21.extra),
          reduce: accNum(editTr21.reduce),
          purta: accNum(editTr21.purta),
        },
        accNum(editTr21.prevBillNet)
      );
      nextFrozen = {
        ...editTr21,
        grossTotal: tots.g,
        dedTotal: tots.d,
        payableTotal: tots.p,
        netBudgetTotal: tots.net,
        cumExpTotal: tots.tot,
      };
    } else if (activeDoc.snapshotKind === 'accounts_sheet' && editAccSheet) {
      nextFrozen = {
        ...editAccSheet,
        memoNo: editMemoNo.trim(),
        memoDate: editMemoDate.trim(),
      };
    }

    const res = onUpdateArchiveIntentional(activeDoc.id, {
      title: editTitle.trim() || activeDoc.title,
      memoNo: editMemoNo.trim(),
      memoDate: editMemoDate.trim(),
      periodLabel: editPeriodLabel.trim() || undefined,
      frozenPayload: cloneArchiveJson(nextFrozen),
    });

    if (res.ok) {
      setIsEditingUnlocked(false);
      onNotify?.(true, 'সংশোধন সেভ ও লক হয়েছে — নতুন পিডিএফ ডাউনলোড হচ্ছে...');
      setPendingAutoPdfId(activeDoc.id);
    } else {
      onNotify?.(false, res.error || 'সংশোধন সেভ হয়নি।');
    }
  };

  /* ==========================================================================
   * DETAIL VIEW: FROZEN READER OR INTENTIONAL UNLOCKED EDITOR
   * ========================================================================== */
  if (activeDoc) {
    return (
      <div className="space-y-4">
        {/* Top Immortality / Action Toolbar */}
        <div className="no-print rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 flex flex-wrap items-center justify-between gap-2.5 shadow-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                setIsEditingUnlocked(false);
                setShowUnlockModal(false);
                setSelectedId(null);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4 text-[#E2136E]" />
              <span>পূর্ববর্তী পত্রে ফিরুন</span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-1 font-bold text-emerald-800">
                <Lock className="h-3.5 w-3.5" />
                <span>{isEditingUnlocked ? 'ইচ্ছাকৃত এডিট আনলকড' : 'স্থায়ী ও অপরিবর্তনীয় (লকড)'}</span>
              </span>
              {activeDoc.editCount > 0 && (
                <span className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[11px] font-bold text-amber-900">
                  সংশোধিত {toBnDigits(activeDoc.editCount)} বার
                </span>
              )}
              <span className="text-slate-600 font-semibold">
                স্মারক: <strong className="text-slate-900">{toBnDigits(activeDoc.memoNo)}</strong>
                {activeDoc.memoDate ? ` · ${formatBnDate(activeDoc.memoDate)}` : ''}
              </span>
            </div>
          </div>

          {!isEditingUnlocked && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (activeDoc.snapshotKind === 'official_a4' && a4Ref.current) {
                    a4Ref.current.printDoc();
                  } else {
                    triggerPrintCurrentPage();
                  }
                }}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-slate-700" />
                <span>প্রিন্ট</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => void runPdfDownloadForDoc(activeDoc)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-60 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>{isExporting ? 'তৈরি হচ্ছে...' : 'PDF ডাউনলোড'}</span>
              </button>

              <button
                type="button"
                onClick={() => setShowUnlockModal(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>ইচ্ছাকৃত এডিট করুন</span>
              </button>
            </div>
          )}
        </div>

        {/* INTENTIONAL EDIT CONFIRMATION MODAL (No window.confirm!) */}
        {showUnlockModal && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="unlock-archive-title"
            className="no-print fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
            onClick={() => setShowUnlockModal(false)}
          >
            <div
              className="w-full max-w-md rounded-2xl bg-white border border-amber-200 shadow-2xl p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="h-10 w-10 rounded-full bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <h3 id="unlock-archive-title" className="text-sm font-bold text-slate-900">
                    সংরক্ষিত পত্রটি কি ইচ্ছাকৃতভাবে এডিট করতে চান?
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    এই পত্রটি চূড়ান্ত স্মারকসহ স্থায়ীভাবে লক করা আছে এবং কোনো লাইভ ডাটার কারণে এটি নিজে থেকে পরিবর্তিত হয় না। আপনি একমাত্র ইচ্ছাকৃতভাবে সংশোধন করলে পরিবর্তন সেভ হবে এবং পুনরায় লক ও পিডিএফ ডাউনলোড হবে।
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                <div className="font-bold text-slate-900">{activeDoc.title}</div>
                <div className="text-slate-600">
                  স্মারক নং: <strong>{toBnDigits(activeDoc.memoNo)}</strong>
                  {activeDoc.memoDate ? ` · তারিখ: ${formatBnDate(activeDoc.memoDate)}` : ''}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowUnlockModal(false)}
                  className="min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  না, অপরিবর্তিত রাখুন
                </button>
                <button
                  type="button"
                  onClick={() => openIntentionalEdit(activeDoc)}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Unlock className="h-3.5 w-3.5" />
                  <span>হ্যাঁ, আনলক করে এডিট করুন</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* INTENTIONAL UNLOCKED EDITOR FORM */}
        {isEditingUnlocked ? (
          <div className="rounded-2xl border-2 border-amber-300 bg-amber-50/30 p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200">
              <div className="flex items-center gap-2 font-bold text-amber-950 text-sm">
                <Unlock className="h-4 w-4 text-amber-700" />
                <span>ইচ্ছাকৃত সংশোধন মোড — সেভ করলেই পুনরায় লক ও PDF ডাউনলোড হবে</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingUnlocked(false)}
                  className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-3.5 py-1.5 font-bold text-slate-700 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveIntentionalEdit()}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Save className="h-4 w-4" />
                  <span>সংশোধন সেভ, লক ও PDF ডাউনলোড</span>
                </button>
              </div>
            </div>

            {/* Common Envelope Metadata */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-white rounded-xl border border-slate-200 p-3">
              <div className="sm:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">পত্রের শিরোনাম</label>
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">স্মারক / টোকেন নং</label>
                <input
                  type="text"
                  value={editMemoNo}
                  onChange={(e) => setEditMemoNo(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 py-1 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="text"
                  value={editMemoDate}
                  onChange={(e) => setEditMemoDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 py-1"
                />
              </div>
            </div>

            {/* Official A4 Snapshot Editor */}
            {activeDoc.snapshotKind === 'official_a4' && editA4 && (
              <div className="space-y-3 bg-white rounded-xl border border-slate-200 p-3.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">বিষয়</label>
                  <input
                    type="text"
                    value={editA4.subjectResolved}
                    onChange={(e) => setEditA4({ ...editA4, subjectResolved: e.target.value })}
                    className="w-full min-h-[38px] rounded-lg border border-slate-300 px-2.5 py-1"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পত্রের মূল বক্তব্য</label>
                    <textarea
                      rows={4}
                      value={editA4.introResolved || ''}
                      onChange={(e) => setEditA4({ ...editA4, introResolved: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">শর্তাবলি</label>
                    <textarea
                      rows={4}
                      value={editA4.conditionsResolved || ''}
                      onChange={(e) =>
                        setEditA4({ ...editA4, conditionsResolved: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">অনুলিপি তালিকা</label>
                  <textarea
                    rows={3}
                    value={editA4.copyListResolved || ''}
                    onChange={(e) => setEditA4({ ...editA4, copyListResolved: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                {editA4.rows.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="font-bold text-slate-800">
                      সারণির ঘরসমূহ (সরাসরি সংশোধনযোগ্য)
                    </div>
                    <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-lg">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 sticky top-0">
                          <tr>
                            <th className="border border-slate-200 px-2 py-1">#</th>
                            {editA4.leaves.map((lf) => (
                              <th key={lf.key} className="border border-slate-200 px-2 py-1">
                                {lf.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {editA4.rows.map((row, rIdx) => (
                            <tr key={row.id || rIdx}>
                              <td className="border border-slate-200 px-2 py-1 text-center font-bold">
                                {toBnDigits(rIdx + 1)}
                              </td>
                              {editA4.leaves.map((lf) => (
                                <td key={lf.key} className="border border-slate-200 p-0.5">
                                  <input
                                    type="text"
                                    value={row.cells[lf.key] ?? ''}
                                    onChange={(e) => {
                                      const nextRows = editA4.rows.map((rr, idx) =>
                                        idx === rIdx
                                          ? {
                                              ...rr,
                                              cells: { ...rr.cells, [lf.key]: e.target.value },
                                            }
                                          : rr
                                      );
                                      setEditA4({ ...editA4, rows: nextRows });
                                    }}
                                    className="w-full min-w-[75px] px-1.5 py-1 rounded border border-transparent focus:border-[#E2136E] outline-none"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* AI Letter Snapshot Editor */}
            {activeDoc.snapshotKind === 'ai_letter' && editLetter && (
              <div className="space-y-3 bg-white rounded-xl border border-slate-200 p-3.5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">প্রাপক</label>
                    <textarea
                      rows={3}
                      value={editLetter.draftSnapshot.recipient}
                      onChange={(e) =>
                        setEditLetter({
                          ...editLetter,
                          draftSnapshot: {
                            ...editLetter.draftSnapshot,
                            recipient: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div className="space-y-2">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">বিষয়</label>
                      <input
                        type="text"
                        value={editLetter.draftSnapshot.subject}
                        onChange={(e) =>
                          setEditLetter({
                            ...editLetter,
                            draftSnapshot: {
                              ...editLetter.draftSnapshot,
                              subject: e.target.value,
                            },
                          })
                        }
                        className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                      />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">সূত্র</label>
                      <input
                        type="text"
                        value={editLetter.draftSnapshot.reference}
                        onChange={(e) =>
                          setEditLetter({
                            ...editLetter,
                            draftSnapshot: {
                              ...editLetter.draftSnapshot,
                              reference: e.target.value,
                            },
                          })
                        }
                        className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">মূল পত্রাংশ</label>
                  <textarea
                    rows={6}
                    value={editLetter.draftSnapshot.body}
                    onChange={(e) =>
                      setEditLetter({
                        ...editLetter,
                        draftSnapshot: { ...editLetter.draftSnapshot, body: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">শর্তাবলি</label>
                    <textarea
                      rows={3}
                      value={editLetter.draftSnapshot.conditions}
                      onChange={(e) =>
                        setEditLetter({
                          ...editLetter,
                          draftSnapshot: {
                            ...editLetter.draftSnapshot,
                            conditions: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">অনুলিপি তালিকা</label>
                    <textarea
                      rows={3}
                      value={editLetter.draftSnapshot.copyList}
                      onChange={(e) =>
                        setEditLetter({
                          ...editLetter,
                          draftSnapshot: {
                            ...editLetter.draftSnapshot,
                            copyList: e.target.value,
                          },
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Pakkhik Snapshot Editor */}
            {activeDoc.snapshotKind === 'pakkhik' && editPakkhik && (
              <div className="space-y-3 bg-white rounded-xl border border-slate-200 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">পরিদর্শন বহি নং</label>
                    <input
                      type="text"
                      value={editPakkhik.inspectionBookNo}
                      onChange={(e) =>
                        setEditPakkhik({ ...editPakkhik, inspectionBookNo: e.target.value })
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">বিষয়</label>
                    <input
                      type="text"
                      value={editPakkhik.template.subject}
                      onChange={(e) =>
                        setEditPakkhik({
                          ...editPakkhik,
                          template: { ...editPakkhik.template, subject: e.target.value },
                        })
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                    />
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">প্রারম্ভিক অনুচ্ছেদ</label>
                  <textarea
                    rows={3}
                    value={editPakkhik.template.introText}
                    onChange={(e) =>
                      setEditPakkhik({
                        ...editPakkhik,
                        template: { ...editPakkhik.template, introText: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">অনুলিপি তালিকা</label>
                  <textarea
                    rows={3}
                    value={editPakkhik.template.copyList}
                    onChange={(e) =>
                      setEditPakkhik({
                        ...editPakkhik,
                        template: { ...editPakkhik.template, copyList: e.target.value },
                      })
                    }
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>
            )}

            {/* TR-21 Snapshot Editor */}
            {activeDoc.snapshotKind === 'tr21' && editTr21 && (
              <div className="space-y-3 bg-white rounded-xl border border-slate-200 p-3.5">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">টোকেন নং</label>
                    <input
                      type="text"
                      value={editTr21.token}
                      onChange={(e) => setEditTr21({ ...editTr21, token: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">টোকেন তারিখ</label>
                    <input
                      type="text"
                      value={editTr21.tokenDate}
                      onChange={(e) => setEditTr21({ ...editTr21, tokenDate: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ভাউচার নং</label>
                    <input
                      type="text"
                      value={editTr21.voucher}
                      onChange={(e) => setEditTr21({ ...editTr21, voucher: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ভাউচার তারিখ</label>
                    <input
                      type="text"
                      value={editTr21.voucherDate}
                      onChange={(e) => setEditTr21({ ...editTr21, voucherDate: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">প্রাপকের নাম (চেক)</label>
                    <input
                      type="text"
                      value={editTr21.payee}
                      onChange={(e) => setEditTr21({ ...editTr21, payee: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">টিআইএন</label>
                    <input
                      type="text"
                      value={editTr21.tin}
                      onChange={(e) => setEditTr21({ ...editTr21, tin: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">বিআইএন</label>
                    <input
                      type="text"
                      value={editTr21.bin}
                      onChange={(e) => setEditTr21({ ...editTr21, bin: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2 py-1"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">খরচের বিবরণ</div>
                  {editTr21.items.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={it.desc}
                        onChange={(e) =>
                          setEditTr21({
                            ...editTr21,
                            items: editTr21.items.map((r, i) =>
                              i === idx ? { ...r, desc: e.target.value } : r
                            ),
                          })
                        }
                        className="col-span-8 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={it.amt}
                        onChange={(e) =>
                          setEditTr21({
                            ...editTr21,
                            items: editTr21.items.map((r, i) =>
                              i === idx ? { ...r, amt: k2(Number(e.target.value) || 0) } : r
                            ),
                          })
                        }
                        className="col-span-4 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1 text-right font-bold tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="font-bold text-slate-800">কর্তনসমূহ</div>
                  {editTr21.deds.map((d, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input
                        type="text"
                        value={d.code}
                        onChange={(e) =>
                          setEditTr21({
                            ...editTr21,
                            deds: editTr21.deds.map((r, i) =>
                              i === idx ? { ...r, code: e.target.value } : r
                            ),
                          })
                        }
                        placeholder="কোড"
                        className="col-span-3 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1"
                      />
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) =>
                          setEditTr21({
                            ...editTr21,
                            deds: editTr21.deds.map((r, i) =>
                              i === idx ? { ...r, name: e.target.value } : r
                            ),
                          })
                        }
                        placeholder="বিবরণ"
                        className="col-span-5 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1"
                      />
                      <input
                        type="number"
                        step="0.01"
                        value={d.amt}
                        onChange={(e) =>
                          setEditTr21({
                            ...editTr21,
                            deds: editTr21.deds.map((r, i) =>
                              i === idx ? { ...r, amt: k2(Number(e.target.value) || 0) } : r
                            ),
                          })
                        }
                        className="col-span-4 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1 text-right font-bold tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accounts Sheet Snapshot Editor */}
            {activeDoc.snapshotKind === 'accounts_sheet' && editAccSheet && (
              <div className="space-y-3 bg-white rounded-xl border border-slate-200 p-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">বিবরণীর শিরোনাম</label>
                    <input
                      type="text"
                      value={editAccSheet.title}
                      onChange={(e) => setEditAccSheet({ ...editAccSheet, title: e.target.value })}
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">স্বাক্ষরকারী নাম</label>
                    <input
                      type="text"
                      value={editAccSheet.signName}
                      onChange={(e) =>
                        setEditAccSheet({ ...editAccSheet, signName: e.target.value })
                      }
                      className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                    />
                  </div>
                </div>
                {editAccSheet.bodyIntro !== undefined && (
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">বিস্তারিত অনুচ্ছেদ</label>
                    <textarea
                      rows={3}
                      value={editAccSheet.bodyIntro}
                      onChange={(e) =>
                        setEditAccSheet({ ...editAccSheet, bodyIntro: e.target.value })
                      }
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                    />
                  </div>
                )}
                {editAccSheet.rows.length > 0 && (
                  <div className="overflow-x-auto max-h-72 border border-slate-200 rounded-lg">
                    <table className="w-full text-[11px] border-collapse">
                      <tbody>
                        {editAccSheet.rows.map((row, rIdx) => (
                          <tr key={rIdx} className={row.bold ? 'bg-slate-50 font-bold' : ''}>
                            {row.cells.map((cell, cIdx) => (
                              <td key={cIdx} className="border border-slate-200 p-0.5">
                                <input
                                  type="text"
                                  value={cell}
                                  onChange={(e) => {
                                    const nextRows = editAccSheet.rows.map((rr, i) =>
                                      i === rIdx
                                        ? {
                                            ...rr,
                                            cells: rr.cells.map((cc, j) =>
                                              j === cIdx ? e.target.value : cc
                                            ),
                                          }
                                        : rr
                                    );
                                    setEditAccSheet({ ...editAccSheet, rows: nextRows });
                                  }}
                                  className="w-full min-w-[70px] px-1.5 py-1 rounded border border-transparent focus:border-[#E2136E] outline-none"
                                />
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* FROZEN READ-ONLY PREVIEW (100% SELF-CONTAINED FROM frozenPayload) */
          <div className="space-y-3">
            {activeDoc.snapshotKind === 'official_a4' && (() => {
              const p = activeDoc.frozenPayload as FrozenOfficialA4Payload;
              return (
                <OfficialA4Document
                  ref={a4Ref}
                  hideDefaultToolbar={true}
                  template={p.template}
                  officer={p.officer}
                  subjectResolved={p.subjectResolved}
                  introResolved={p.introResolved}
                  conditionsResolved={p.conditionsResolved}
                  copyMemoResolved={p.copyMemoResolved}
                  copyListResolved={p.copyListResolved}
                  copyDateResolved={p.copyDateResolved}
                  hideTopMemoRow={p.hideTopMemoRow}
                  memoNo={p.memoNo}
                  memoDate={p.memoDate}
                  columns={p.columns}
                  leaves={p.leaves}
                  mergeDepth={p.mergeDepth}
                  showSerialCol={p.showSerialCol}
                  serialColLabel={p.serialColLabel}
                  serialPerRow={p.serialPerRow}
                  colWidths={p.colWidths}
                  tableLayoutFixed={p.tableLayoutFixed}
                  footerLayout={p.footerLayout}
                  rows={p.rows}
                  totalRow={p.totalRow}
                  secondarySection={p.secondarySection}
                  kpiBoxes={p.kpiBoxes}
                  bannerNote={p.bannerNote}
                  showRecipientBlock={p.showRecipientBlock}
                  showIntroBlock={p.showIntroBlock}
                  showCopyBlock={p.showCopyBlock}
                  showOfficerSignatureBlock={p.showOfficerSignatureBlock}
                  compactSinglePage={p.compactSinglePage}
                  tableTopHeading={p.tableTopHeading}
                  zeroAllocationTitle={p.zeroAllocationTitle}
                  zeroAllocationCategories={p.zeroAllocationCategories}
                  summaryText={p.summaryText}
                  pdfFileName={`${activeDoc.sectionKey}_${activeDoc.memoNo || 'Report'}.pdf`}
                />
              );
            })()}

            {activeDoc.snapshotKind === 'ai_letter' && (() => {
              const p = activeDoc.frozenPayload as FrozenAiLetterPayload;
              const tpl = p.templateSnapshot;
              const d = p.draftSnapshot;
              const off = p.officer;
              const sigSrc = (off.signatureImageUrl || '').trim();
              const isLandscape = (d.orientation || tpl.orientation) === 'landscape';
              return (
                <ReportZoomFrame
                  naturalWidthPx={isLandscape ? 1123 : 794}
                  zoomPct={FIXED_REPORT_ZOOM_PCT}
                  scrollClassName="official-print-scroll-wrap bg-slate-200/80 rounded-2xl p-2 sm:p-4 overflow-x-auto"
                >
                  <div ref={customHostRef} className="flex justify-center">
                    <div
                      className={`official-a4-page ${
                        isLandscape ? 'official-a4-page--landscape' : 'official-a4-page--portrait'
                      } bg-white text-slate-950 font-nikosh shadow-md border border-slate-300`}
                      style={{
                        width: isLandscape ? '297mm' : '210mm',
                        minHeight: isLandscape ? '210mm' : '297mm',
                        padding: '15mm 18mm',
                        fontSize: `${d.fontSizePt || 12}pt`,
                        lineHeight: 1.55,
                      }}
                    >
                      <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-3">
                        <div className="text-center leading-snug">
                          <div className="font-bold" style={{ fontSize: `${(d.fontSizePt || 12) + 3}pt` }}>
                            {toBnDigits(tpl.govLine || off.govLine)}
                          </div>
                          <div className="font-bold" style={{ fontSize: `${(d.fontSizePt || 12) + 2}pt` }}>
                            {toBnDigits(tpl.office1 || off.officeLine1)}
                          </div>
                          {(tpl.office2 || off.officeLine2) && (
                            <div className="font-semibold">
                              {toBnDigits(tpl.office2 || off.officeLine2)}
                            </div>
                          )}
                          {(tpl.office3 || off.officeLine3) && (
                            <div>{toBnDigits(tpl.office3 || off.officeLine3)}</div>
                          )}
                          {tpl.docTitle && (
                            <div
                              className="mt-2 inline-block border-b-2 border-slate-900 px-4 pb-0.5 font-bold"
                              style={{ fontSize: `${(d.fontSizePt || 12) + 1.5}pt` }}
                            >
                              {toBnDigits(tpl.docTitle)}
                            </div>
                          )}
                        </div>
                      </OfficialDualLogoHeader>

                      <div className="flex justify-between items-baseline border-b border-slate-400 pb-1.5 mb-4">
                        <div>
                          <span className="font-bold">{tpl.memoLabel || 'স্মারক নংঃ '}</span>
                          <span>{toBnDigits(d.memoNo)}</span>
                        </div>
                        <div>
                          <span className="font-bold">{tpl.dateLabel || 'তারিখঃ'} </span>
                          <span>
                            {formatBnDate(d.dateIso)} {tpl.dateSuffix || 'খ্রিঃ'}
                          </span>
                        </div>
                      </div>

                      {d.recipient.trim() && (
                        <div className="mb-4 whitespace-pre-line">
                          <div className="font-bold">প্রাপক,</div>
                          <div className="pl-5">{toBnDigits(d.recipient)}</div>
                        </div>
                      )}

                      {d.subject.trim() && (
                        <div className="mb-2.5">
                          <span className="font-bold">বিষয়ঃ </span>
                          <span className="font-bold">{toBnDigits(d.subject)}</span>
                        </div>
                      )}

                      {d.reference.trim() && (
                        <div className="mb-3">
                          <span className="font-bold">সূত্রঃ </span>
                          <span>{toBnDigits(d.reference)}</span>
                        </div>
                      )}

                      <div className="mb-4 text-justify whitespace-pre-line leading-relaxed">
                        {toBnDigits(d.body)}
                      </div>

                      {d.conditions.trim() && (
                        <div className="mb-5 whitespace-pre-line leading-relaxed">
                          {toBnDigits(d.conditions)}
                        </div>
                      )}

                      <div className="flex justify-end mt-8 mb-6">
                        <div className="w-64 text-center">
                          {d.showSignature && sigSrc && (
                            <div className="flex justify-center items-end mb-1 min-h-[42px]">
                              <img
                                src={sigSrc}
                                alt="স্বাক্ষর"
                                crossOrigin="anonymous"
                                style={{ maxHeight: '42px', maxWidth: '180px', objectFit: 'contain' }}
                              />
                            </div>
                          )}
                          <div className="border-t border-slate-800 pt-1 font-bold whitespace-pre-line leading-snug">
                            {toBnDigits(d.signLines)}
                          </div>
                        </div>
                      </div>

                      {d.copyList.trim() && (
                        <div className="pt-3 border-t border-slate-300 text-left space-y-1.5">
                          <div className="flex justify-between items-baseline text-[0.95em]">
                            <div>
                              <span className="font-bold">{tpl.memoLabel || 'স্মারক নংঃ '}</span>
                              <span>{toBnDigits(d.memoNo)}</span>
                            </div>
                            <div>
                              <span className="font-bold">{tpl.dateLabel || 'তারিখঃ'} </span>
                              <span>
                                {formatBnDate(d.dateIso)} {tpl.dateSuffix || 'খ্রিঃ'}
                              </span>
                            </div>
                          </div>
                          <div className="font-bold underline">{toBnDigits(d.copyTitle)}</div>
                          <ol className="list-none space-y-0.5 pl-1">
                            {d.copyList
                              .split('\n')
                              .map((l) => l.trim())
                              .filter(Boolean)
                              .map((line, idx) => (
                                <li key={idx}>
                                  {toBnDigits(idx + 1)}। {toBnDigits(line)}
                                </li>
                              ))}
                          </ol>
                        </div>
                      )}
                    </div>
                  </div>
                </ReportZoomFrame>
              );
            })()}

            {activeDoc.snapshotKind === 'pakkhik' && (
              <PakkhikA4Pages
                data={activeDoc.frozenPayload as FrozenPakkhikPayload}
                zoomPct={FIXED_REPORT_ZOOM_PCT}
                pagesContainerRef={customHostRef}
              />
            )}

            {activeDoc.snapshotKind === 'tr21' && (
              <ReportZoomFrame
                naturalWidthPx={794}
                zoomPct={FIXED_REPORT_ZOOM_PCT}
                scrollClassName="official-print-scroll-wrap bg-slate-200/80 rounded-2xl p-2 sm:p-4 overflow-x-auto"
              >
                <Tr21A4Pages
                  data={activeDoc.frozenPayload as FrozenTr21Payload}
                  officer={db.officer}
                  hostRef={customHostRef}
                />
              </ReportZoomFrame>
            )}

            {activeDoc.snapshotKind === 'accounts_sheet' && (() => {
              const p = activeDoc.frozenPayload as FrozenAccountsSheetPayload;
              const isLandscape = activeDoc.orientation === 'landscape';
              return (
                <ReportZoomFrame
                  naturalWidthPx={isLandscape ? 1123 : 794}
                  zoomPct={FIXED_REPORT_ZOOM_PCT}
                  scrollClassName="official-print-scroll-wrap bg-slate-200/80 rounded-2xl p-2 sm:p-4 overflow-x-auto"
                >
                  <div ref={customHostRef} className="flex justify-center">
                    <div
                      className={`official-a4-page ${
                        isLandscape ? 'official-a4-page--landscape' : 'official-a4-page--portrait'
                      } bg-white text-black p-5 border border-slate-300 shadow-md`}
                      style={{
                        width: isLandscape ? '1123px' : '794px',
                      }}
                    >
                      <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-3">
                        <div className="text-center leading-relaxed">
                          <div className="text-xs sm:text-sm">অফিসের নামঃ {p.office}</div>
                          <div className="text-xs sm:text-sm">
                            অফিস আইডি নং-{toBnDigits(p.officeId || '------')}
                          </div>
                          <div className="text-xs sm:text-sm">
                            অর্থবছরঃ {toBnDigits(p.fyCustom || p.fy)}
                          </div>
                          <div className="text-sm sm:text-base font-bold mt-1">{p.title}</div>
                          {p.subtitle && <div className="text-xs font-bold">{p.subtitle}</div>}
                        </div>
                      </OfficialDualLogoHeader>

                      {(p.memoNo || p.memoDate) && (
                        <div className="flex justify-between items-baseline border-b border-slate-300 pb-1.5 mb-2.5 text-xs font-semibold">
                          <div>স্মারক নংঃ {toBnDigits(p.memoNo || '------')}</div>
                          <div>তারিখঃ {p.memoDate ? formatBnDate(p.memoDate) : '----------'} খ্রিঃ</div>
                        </div>
                      )}

                      {(p.rcptName || p.rcptDesig) && (
                        <div className="text-xs mb-2.5 leading-snug">
                          <div>বরাবর,</div>
                          <div className="pl-3 font-bold">{p.rcptName}</div>
                          <div className="pl-3">{p.rcptDesig}</div>
                        </div>
                      )}

                      {p.bodyIntro && (
                        <p className="text-xs text-justify leading-relaxed mb-2.5 whitespace-pre-line">
                          {p.bodyIntro}
                        </p>
                      )}

                      {p.summaryLines && p.summaryLines.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-3 text-xs border border-slate-200 bg-slate-50 rounded-lg px-3 py-1.5">
                          {p.summaryLines.map((sl, i) => (
                            <span key={i}>
                              {sl.label}: <strong>{sl.value}</strong>
                            </span>
                          ))}
                        </div>
                      )}

                      <table className="official-table official-table--compact text-[11px] w-full">
                        <thead>
                          {p.headers.map((hRow, rIdx) => (
                            <tr key={rIdx}>
                              {hRow.map((hc, cIdx) => (
                                <th
                                  key={cIdx}
                                  colSpan={hc.colSpan}
                                  rowSpan={hc.rowSpan}
                                  className={
                                    hc.align === 'left'
                                      ? 'text-left'
                                      : hc.align === 'right'
                                        ? 'text-right'
                                        : 'text-center'
                                  }
                                >
                                  {hc.label}
                                </th>
                              ))}
                            </tr>
                          ))}
                          {p.colNumbers && p.colNumbers.length > 0 && (
                            <tr className="text-[10px] text-slate-600 text-center">
                              {p.colNumbers.map((cn, idx) => (
                                <td key={idx}>{cn}</td>
                              ))}
                            </tr>
                          )}
                        </thead>
                        <tbody className="tabular-nums">
                          {p.rows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={`${row.bold ? 'font-bold' : ''} ${row.bgClass || ''}`}
                            >
                              {row.cells.map((cell, cIdx) => {
                                const align = row.colAligns?.[cIdx];
                                return (
                                  <td
                                    key={cIdx}
                                    className={
                                      align === 'left'
                                        ? 'text-left'
                                        : align === 'right'
                                          ? 'text-right'
                                          : align === 'center'
                                            ? 'text-center'
                                            : undefined
                                    }
                                  >
                                    {cell}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>

                      {p.footerNote && (
                        <div className="mt-3 text-xs whitespace-pre-line">{p.footerNote}</div>
                      )}

                      <div className="mt-8 text-right text-xs leading-relaxed">
                        <div className="font-bold">{p.signName}</div>
                        <div>{p.signDesig}</div>
                        <div>{p.signPlace}</div>
                      </div>
                    </div>
                  </div>
                </ReportZoomFrame>
              );
            })()}
          </div>
        )}
      </div>
    );
  }

  /* ==========================================================================
   * LIST VIEW: পূর্ববর্তী পত্র (SEARCHABLE + FILTERABLE BY SECTION)
   * ========================================================================== */
  const filterChips = ARCHIVE_SECTION_FILTERS[module] || [{ key: 'all', label: 'সকল' }];

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-rose-50 border border-rose-200 text-[#E2136E] flex items-center justify-center shrink-0">
              <Lock className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-900">
                {MODULE_TITLES[module]}
              </h3>
              <p className="text-[11px] text-slate-500">
                চূড়ান্ত স্মারক দিয়ে সেভ করা সকল পত্র ও বিল এখানে অপরিবর্তনীয় অবস্থায় সংরক্ষিত থাকে — একমাত্র ইচ্ছাকৃত আনলক ছাড়া পরিবর্তন হয় না।
              </p>
            </div>
          </div>

          <span className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 tabular-nums">
            মোট সংরক্ষিত: {toBnDigits(moduleDocs.length)}টি
          </span>
        </div>

        {/* Search + Filter Chips */}
        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="স্মারক নং, টোকেন, শিরোনাম বা তারিখ দিয়ে খুঁজুন..."
              className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white pl-9 pr-8 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-[#E2136E]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filterChips.map((chip) => {
            const count =
              chip.key === 'all'
                ? moduleDocs.length
                : moduleDocs.filter((d) => d.sectionKey === chip.key).length;
            const active = sectionFilter === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => setSectionFilter(chip.key)}
                className={`min-h-[32px] rounded-xl border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                  active
                    ? 'border-[#E2136E] bg-[#E2136E] text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300 hover:text-[#E2136E]'
                }`}
              >
                {chip.label} ({toBnDigits(count)})
              </button>
            );
          })}
        </div>
      </div>

      {filteredDocs.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-12 px-4 text-center space-y-2">
          <FileText className="h-9 w-9 text-slate-300 mx-auto" />
          <div className="text-sm font-bold text-slate-700">
            এখনো কোনো চূড়ান্ত সংরক্ষিত পত্র পাওয়া যায়নি
          </div>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            রিপোর্ট, বরাদ্দাদেশ, পত্র, পাক্ষিক প্রতিবেদন বা বিলে চূড়ান্ত স্মারক/টোকেন দিয়ে সেভ করলে স্বয়ংক্রিয়ভাবে পিডিএফ ডাউনলোড হয়ে এখানে স্থায়ীভাবে জমা হবে।
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredDocs.map((doc) => {
            const isDeleting = confirmDeleteId === doc.id;
            return (
              <div
                key={doc.id}
                className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs hover:border-rose-200 transition-colors flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-[10.5px] font-bold text-[#E2136E]">
                      {doc.sectionLabel || getArchiveKindBadgeLabel(doc.snapshotKind)}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10.5px] font-bold text-emerald-800">
                        <Lock className="h-3 w-3" />
                        <span>লকড</span>
                      </span>
                      {doc.isFinalApproved && doc.snapshotKind === 'tr21' && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">
                          <CheckCircle2 className="h-3 w-3" />
                          <span>উত্তোলিত</span>
                        </span>
                      )}
                      {doc.editCount > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10.5px] font-bold text-amber-800">
                          সংশোধিত {toBnDigits(doc.editCount)} বার
                        </span>
                      )}
                    </div>
                  </div>

                  <h4 className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                    {doc.title}
                  </h4>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600 tabular-nums">
                    <span>
                      স্মারক/টোকেন: <strong className="text-slate-900">{toBnDigits(doc.memoNo)}</strong>
                    </span>
                    {doc.memoDate && (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3 text-slate-400" />
                        <span>{formatBnDate(doc.memoDate)}</span>
                      </span>
                    )}
                    {doc.periodLabel && (
                      <span className="text-slate-500">· {doc.periodLabel}</span>
                    )}
                  </div>
                </div>

                {isDeleting ? (
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-100 bg-rose-50/70 rounded-xl px-2.5 py-2 text-[11px]">
                    <span className="font-bold text-rose-900 flex items-center gap-1">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      স্থায়ীভাবে মুছে ফেলবেন?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-700 cursor-pointer"
                      >
                        না
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const r = onDeleteArchive(doc.id);
                          setConfirmDeleteId(null);
                          onNotify?.(r.ok, r.ok ? r.message || 'মুছে ফেলা হয়েছে।' : r.error || 'ত্রুটি');
                        }}
                        className="rounded-lg bg-rose-600 px-2.5 py-1 font-bold text-white cursor-pointer"
                      >
                        নিশ্চিত মুছুন
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingUnlocked(false);
                        setSelectedId(doc.id);
                      }}
                      className="min-h-[36px] flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      <span>পড়ুন / দেখুন</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingUnlocked(false);
                        setSelectedId(doc.id);
                        setPendingAutoPdfId(doc.id);
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      <span>PDF</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(doc.id)}
                      aria-label="আর্কাইভ মুছুন"
                      className="min-h-[36px] rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1.5 text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
