import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  FileText,
  ImagePlus,
  Loader2,
  QrCode,
  RefreshCw,
  ScanLine,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CATEGORIES } from '../types/allocation';
import {
  RBAC_BRANCH_META,
  RBAC_PERMISSION_LIST,
  type RbacBranch,
  type RbacEntryKind,
  type ScannedAttachmentPage,
  type SharedMasterReferenceBundle,
  type UniversalSmartScanResult,
} from '../types/collab';
import { prepareImageForOcr, runAiUniversalSmartScan, type OcrImagePayload } from '../shared/aiClient';
import { compressLetterPageForArchive } from '../shared/scannedLetterStore';
import { toBnDigits } from '../shared/bnUtils';
import { InAppCameraModal } from './InAppCameraModal';

interface SmartQrScannerModalProps {
  open: boolean;
  allowedBranches: RbacBranch[];
  allowedPermissions: RbacEntryKind[];
  allowedCategories?: string[];
  masterRef: SharedMasterReferenceBundle | null;
  onClose: () => void;
  onApplyScan: (
    result: UniversalSmartScanResult,
    scannedPages: ScannedAttachmentPage[]
  ) => void;
}

interface PendingPageItem {
  id: string;
  name: string;
  ocr: OcrImagePayload;
  archive: ScannedAttachmentPage;
  previewUrl: string;
  isPdf: boolean;
}

export const SmartQrScannerModal: React.FC<SmartQrScannerModalProps> = ({
  open,
  allowedBranches,
  allowedPermissions,
  allowedCategories,
  masterRef,
  onClose,
  onApplyScan,
}) => {
  const [pages, setPages] = useState<PendingPageItem[]>([]);
  const [precision, setPrecision] = useState<'fast' | 'high'>('fast');
  const [scanning, setScanning] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scanResult, setScanResult] = useState<UniversalSmartScanResult | null>(null);
  const [overrideBranch, setOverrideBranch] = useState<RbacBranch>(allowedBranches[0] || 'upazila');
  const [overrideKind, setOverrideKind] = useState<RbacEntryKind>(allowedPermissions[0] || 'ministry');
  const [overrideCategory, setOverrideCategory] = useState<string>('');
  const [inAppCamOpen, setInAppCamOpen] = useState(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
  }, [open]);

  const availableCategories = useMemo(() => {
    const all = CATEGORIES.map((c) => c.category);
    if (allowedCategories && allowedCategories.length > 0) {
      return all.filter((c) => allowedCategories.includes(c));
    }
    return all;
  }, [allowedCategories]);

  const branchKinds = useMemo(() => {
    return RBAC_PERMISSION_LIST.filter(
      (p) => p.branch === overrideBranch && allowedPermissions.includes(p.key)
    );
  }, [overrideBranch, allowedPermissions]);

  useEffect(() => {
    if (branchKinds.length > 0 && !branchKinds.some((k) => k.key === overrideKind)) {
      setOverrideKind(branchKinds[0].key);
    }
  }, [branchKinds, overrideKind]);

  if (!open) return null;

  const handleFilesSelected = async (fileList: FileList | File[] | null) => {
    if (!fileList || fileList.length === 0) return;
    setError(null);
    setPreparing(true);
    try {
      const files = Array.from(fileList).slice(0, 8 - pages.length);
      const nextItems: PendingPageItem[] = [];
      for (const file of files) {
        const [ocrPrepared, archivePage] = await Promise.all([
          prepareImageForOcr(file, true),
          compressLetterPageForArchive(file),
        ]);
        const isPdf =
          ocrPrepared.mimeType.includes('pdf') || file.name.toLowerCase().endsWith('.pdf');
        nextItems.push({
          id: `pg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || 'স্ক্যান পাতা',
          ocr: { base64: ocrPrepared.base64, mimeType: ocrPrepared.mimeType },
          archive: archivePage,
          previewUrl: ocrPrepared.dataUrl,
          isPdf,
        });
      }
      setPages((prev) => [...prev, ...nextItems].slice(0, 8));
      setScanResult(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ছবি বা PDF প্রস্তুত করা যায়নি।');
    } finally {
      setPreparing(false);
    }
  };

  const handleRunSmartScan = async () => {
    if (pages.length === 0) {
      setError('অনুগ্রহ করে প্রথমে ক্যামেরা দিয়ে ছবি তুলুন অথবা গ্যালারি/PDF থেকে পাতা নির্বাচন করুন।');
      return;
    }
    setError(null);
    setScanning(true);
    try {
      const recipientsList: Array<{ name: string; unionName?: string; salesCenter?: string }> = [];
      if (masterRef) {
        for (const d of masterRef.foodDealers) {
          recipientsList.push({
            name: d.dealerName,
            unionName: d.unionName,
            salesCenter: d.salesCenter,
          });
        }
        for (const d of masterRef.omsDealers) {
          recipientsList.push({
            name: d.dealerName,
            unionName: d.unionName || d.municipality,
            salesCenter: d.salesCenter,
          });
        }
        for (const c of masterRef.chairmen) {
          recipientsList.push({ name: c.chairmanName, unionName: c.unionName });
        }
        for (const m of masterRef.millers) {
          recipientsList.push({
            name: m.millName || m.millerName,
            unionName: m.unionName,
          });
        }
      }

      const res = await runAiUniversalSmartScan({
        images: pages.map((p) => p.ocr),
        allowedBranches,
        allowedPermissions,
        availableCategories,
        unionsList: masterRef?.unions || [],
        officePlaceHint: masterRef?.officePlace || '',
        accountsSectors: (masterRef?.accountsSectors || []).map((s) => ({
          code: s.code,
          name: s.name,
        })),
        recipientsList,
        precision,
      });

      const resolvedBranch = allowedBranches.includes(res.branch)
        ? res.branch
        : allowedBranches[0] || 'upazila';

      let resolvedKind = res.entryKind;
      if (!allowedPermissions.includes(resolvedKind)) {
        const sameBranchPerm = RBAC_PERMISSION_LIST.find(
          (p) => p.branch === resolvedBranch && allowedPermissions.includes(p.key)
        );
        resolvedKind = sameBranchPerm?.key || allowedPermissions[0] || res.entryKind;
      }

      const matchedCat =
        availableCategories.find((c) => c === res.categoryHint) ||
        availableCategories.find((c) => res.categoryHint?.includes(c)) ||
        availableCategories[0] ||
        '';

      setOverrideBranch(resolvedBranch);
      setOverrideKind(resolvedKind);
      setOverrideCategory(matchedCat);
      setScanResult({
        ...res,
        branch: resolvedBranch,
        entryKind: resolvedKind,
        categoryHint: matchedCat || res.categoryHint,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'স্মার্ট স্ক্যান সম্পন্ন করা যায়নি।');
    } finally {
      setScanning(false);
    }
  };

  const handleConfirmApply = () => {
    if (!scanResult) return;
    const finalResult: UniversalSmartScanResult = {
      ...scanResult,
      branch: overrideBranch,
      entryKind: overrideKind,
      categoryHint: overrideCategory || scanResult.categoryHint,
    };
    onApplyScan(
      finalResult,
      pages.map((p) => p.archive)
    );
    setPages([]);
    setScanResult(null);
    onClose();
  };

  const handleReset = () => {
    setPages([]);
    setScanResult(null);
    setError(null);
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/70 p-3 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-700 bg-white shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* QR-style Dark Scanner Header */}
        <div className="bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <QrCode className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold flex items-center gap-1.5">
                <span>স্মার্ট QR স্টাইল ডকুমেন্ট স্ক্যানার</span>
                <span className="text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2 py-0.5 rounded-md">
                  AI অটো-শনাক্তকরণ
                </span>
              </h3>
              <p className="text-[11px] text-slate-300">
                চিঠি, চালান, প্রকল্প, খামাল বা বিল স্ক্যান করলেই শাখা, খাত ও ধাপ নিজেই নির্ধারণ করবে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {/* QR Viewfinder Capture Box */}
          <div className="relative rounded-2xl bg-slate-950 border border-slate-800 p-4 sm:p-5 text-center overflow-hidden">
            <div className="pointer-events-none absolute top-3 left-3 h-5 w-5 border-t-2 border-l-2 border-emerald-400 rounded-tl-md" />
            <div className="pointer-events-none absolute top-3 right-3 h-5 w-5 border-t-2 border-r-2 border-emerald-400 rounded-tr-md" />
            <div className="pointer-events-none absolute bottom-3 left-3 h-5 w-5 border-b-2 border-l-2 border-emerald-400 rounded-bl-md" />
            <div className="pointer-events-none absolute bottom-3 right-3 h-5 w-5 border-b-2 border-r-2 border-emerald-400 rounded-br-md" />

            <div className="mx-auto max-w-md space-y-3">
              <div className="inline-flex items-center gap-2 text-emerald-300 text-xs font-bold">
                <ScanLine className="h-4 w-4 animate-pulse" />
                <span>ডকুমেন্টের ছবি তুলুন বা PDF আপলোড করুন (সর্বোচ্চ ৮ পাতা)</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={preparing || scanning || pages.length >= 8}
                  onClick={() => setInAppCamOpen(true)}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-white shadow-sm cursor-pointer"
                >
                  <Camera className="h-4 w-4" />
                  <span>ক্যামেরা দিয়ে স্ক্যান করুন</span>
                </button>
                <button
                  type="button"
                  disabled={preparing || scanning || pages.length >= 8}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[46px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 disabled:opacity-50 px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-100 cursor-pointer"
                >
                  <ImagePlus className="h-4 w-4" />
                  <span>ছবি / PDF ফাইল বাছাই করুন</span>
                </button>
              </div>

              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleFilesSelected(e.target.files);
                  e.target.value = '';
                }}
              />

              <div className="flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-300 pt-1">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="smartScanPrecision"
                    checked={precision === 'fast'}
                    onChange={() => setPrecision('fast')}
                  />
                  <span>দ্রুত স্ক্যান</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    name="smartScanPrecision"
                    checked={precision === 'high'}
                    onChange={() => setPrecision('high')}
                  />
                  <span>উচ্চ নির্ভুলতা (জটিল ছক/হাতের লেখা)</span>
                </label>
              </div>
            </div>
          </div>

          {preparing && (
            <div className="flex items-center justify-center gap-2 rounded-xl bg-sky-50 border border-sky-200 px-3 py-2 text-xs font-bold text-sky-800">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>পাতা অপটিমাইজ ও কম্প্রেস করা হচ্ছে...</span>
            </div>
          )}

          {/* Uploaded / Captured Pages */}
          {pages.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>সংযুক্ত পাতা ({toBnDigits(pages.length)}টি)</span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-rose-600 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>সব মুছুন</span>
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {pages.map((p, idx) => (
                  <div
                    key={p.id}
                    className="relative rounded-xl border border-slate-200 bg-slate-50 p-1.5 flex flex-col gap-1"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setPages((prev) => prev.filter((item) => item.id !== p.id))
                      }
                      className="absolute -top-1.5 -right-1.5 h-6 w-6 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-xs cursor-pointer"
                      title="পাতা সরান"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                    {p.isPdf ? (
                      <div className="h-24 rounded-lg bg-slate-200 flex flex-col items-center justify-center text-slate-700 text-[11px] font-bold px-2 text-center">
                        <FileText className="h-7 w-7 text-rose-600 mb-1" />
                        <span className="truncate w-full">{p.name}</span>
                      </div>
                    ) : (
                      <img
                        src={p.previewUrl}
                        alt={`পাতা ${idx + 1}`}
                        className="h-24 w-full object-cover rounded-lg border border-slate-200"
                      />
                    )}
                    <div className="text-[10px] text-slate-600 font-semibold text-center truncate">
                      পাতা {toBnDigits(idx + 1)} · {toBnDigits(Math.round(p.archive.bytes / 1024))} KB
                    </div>
                  </div>
                ))}
              </div>

              {!scanResult && (
                <button
                  type="button"
                  disabled={scanning}
                  onClick={handleRunSmartScan}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm cursor-pointer"
                >
                  {scanning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>AI দিয়ে শাখা, খাত ও তথ্য বিশ্লেষণ করা হচ্ছে...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4 text-emerald-300" />
                      <span>স্মার্ট স্ক্যান ও শনাক্ত করুন</span>
                    </>
                  )}
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2 flex-1 min-w-[200px]">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
              {pages.length > 0 && !scanning && (
                <button
                  type="button"
                  onClick={() => void handleRunSmartScan()}
                  className="rounded-lg bg-rose-700 hover:bg-rose-800 px-3 py-1.5 text-[11px] font-extrabold text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>আবার চেষ্টা করুন</span>
                </button>
              )}
            </div>
          )}

          {/* Detection Preview + Manual Override */}
          {scanResult && (
            <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50/70 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-extrabold text-emerald-900">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span>AI শনাক্তকরণ সম্পন্ন (প্রয়োজনে নিচে শাখা/ফিল্ড বদলাতে পারবেন)</span>
                </div>
                <span className="text-[11px] font-bold px-2 py-0.5 rounded-md bg-white border border-emerald-300 text-emerald-800">
                  নিশ্চয়তা:{' '}
                  {scanResult.confidence === 'high'
                    ? 'উচ্চ'
                    : scanResult.confidence === 'medium'
                      ? 'মাঝারি'
                      : 'নিম্ন'}
                </span>
              </div>

              {scanResult.detectionReasonBn && (
                <p className="text-xs text-emerald-900 bg-white/80 rounded-xl px-3 py-2 border border-emerald-200">
                  <strong>শনাক্তের কারণ:</strong> {scanResult.detectionReasonBn}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    শাখা নির্বাচন / পরিবর্তন
                  </label>
                  <select
                    value={overrideBranch}
                    onChange={(e) => setOverrideBranch(e.target.value as RbacBranch)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                  >
                    {RBAC_BRANCH_META.filter((b) => allowedBranches.includes(b.key)).map((b) => (
                      <option key={b.key} value={b.key}>
                        {b.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ধাপ / এন্ট্রি ফিল্ড
                  </label>
                  <select
                    value={overrideKind}
                    onChange={(e) => setOverrideKind(e.target.value as RbacEntryKind)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                  >
                    {branchKinds.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>

                {overrideBranch === 'upazila' && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      খাত নির্বাচন / পরিবর্তন
                    </label>
                    <select
                      value={overrideCategory}
                      onChange={(e) => setOverrideCategory(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900"
                    >
                      {availableCategories.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              <div className="rounded-xl bg-white border border-emerald-200 px-3 py-2 text-xs text-slate-700 flex flex-wrap gap-x-4 gap-y-1">
                {scanResult.memoNo && (
                  <span>
                    <strong>স্মারক:</strong> {toBnDigits(scanResult.memoNo)}
                  </span>
                )}
                {scanResult.memoDateIso && (
                  <span>
                    <strong>তারিখ:</strong> {toBnDigits(scanResult.memoDateIso)}
                  </span>
                )}
                {scanResult.allocationQtyMt > 0 && (
                  <span>
                    <strong>পরিমাণ:</strong> {toBnDigits(scanResult.allocationQtyMt)} মে.টন
                  </span>
                )}
                {scanResult.allocations.length > 0 && (
                  <span>
                    <strong>সারি/প্রাপক:</strong> {toBnDigits(scanResult.allocations.length)}টি
                  </span>
                )}
                {scanResult.accountsBill && scanResult.accountsBill.totalBillAmount > 0 && (
                  <span>
                    <strong>বিল মোট:</strong> {toBnDigits(scanResult.accountsBill.totalBillAmount)} ৳
                  </span>
                )}
                {scanResult.challan && scanResult.challan.amountTaka > 0 && (
                  <span>
                    <strong>চালান:</strong> {toBnDigits(scanResult.challan.amountTaka)} ৳
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleRunSmartScan}
                  disabled={scanning}
                  className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  আবার স্ক্যান করুন
                </button>
                <button
                  type="button"
                  onClick={handleConfirmApply}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>ফর্মে তথ্য বসান ও যাচাই করুন</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      <InAppCameraModal
        open={inAppCamOpen}
        title="স্মার্ট QR ডকুমেন্ট ক্যামেরা"
        subtitle="ডকুমেন্ট ক্যামেরায় ধরে ছবি তুলুন — ফলাফল স্বয়ংক্রিয়ভাবে এন্ট্রি ফরমে বসবে"
        maxPages={Math.max(1, 8 - pages.length)}
        onClose={() => setInAppCamOpen(false)}
        onConfirmFiles={(capturedFiles) => {
          void handleFilesSelected(capturedFiles);
        }}
        onFallbackNativeCamera={() => cameraInputRef.current?.click()}
        onFallbackGallery={() => fileInputRef.current?.click()}
      />
    </div>
  );
};
