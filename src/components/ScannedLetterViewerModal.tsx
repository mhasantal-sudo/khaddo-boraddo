import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { formatBnDate, toBnDigits } from '../shared/bnUtils';
import type { ScannedLetterRecord, ScannedLetterStage } from '../shared/scannedLetterStore';

interface ScannedLetterViewerModalProps {
  letter: ScannedLetterRecord | null;
  onClose: () => void;
}

const STAGE_TITLES: Record<ScannedLetterStage, string> = {
  ministry: 'মন্ত্রণালয় বরাদ্দ পত্র',
  dc: 'জেলা প্রশাসক (ডিসি) বরাদ্দ পত্র',
  uno: 'ইউএনও উপবরাদ্দ পত্র',
  ucf: 'ইউসিএফ উপবরাদ্দ পত্র',
};

function formatCompactBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '০ KB';
  if (bytes < 1024 * 1024) {
    return `${toBnDigits(Math.max(1, Math.round(bytes / 1024)))} KB`;
  }
  return `${toBnDigits((bytes / (1024 * 1024)).toFixed(2))} MB`;
}

function dataUrlToBlob(dataUrl: string, fallbackMime: string): Blob | null {
  try {
    if (!dataUrl || !dataUrl.startsWith('data:')) return null;
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx < 0) return null;
    const header = dataUrl.slice(5, commaIdx);
    const payload = dataUrl.slice(commaIdx + 1);
    const mime = (header.split(';')[0] || fallbackMime || 'application/octet-stream').trim();

    if (/;base64/i.test(header)) {
      const cleanB64 = payload.replace(/\s+/g, '');
      const bin = window.atob(cleanB64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }

    const decoded = decodeURIComponent(payload);
    return new Blob([decoded], { type: mime });
  } catch {
    return null;
  }
}

export const ScannedLetterViewerModal: React.FC<ScannedLetterViewerModalProps> = ({
  letter,
  onClose,
}) => {
  const [pageIdx, setPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [useFallbackRawUrl, setUseFallbackRawUrl] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    setPageIdx(0);
    setZoom(1);
    setUseFallbackRawUrl(false);
    setMediaFailed(false);
  }, [letter?.id]);

  useEffect(() => {
    setUseFallbackRawUrl(false);
    setMediaFailed(false);
  }, [pageIdx]);

  useEffect(() => {
    if (!letter) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [letter, onClose]);

  const activePage =
    letter && Array.isArray(letter.pages) && letter.pages.length > 0
      ? letter.pages[pageIdx] || letter.pages[0]
      : null;

  const isPdf = Boolean(
    activePage &&
      (activePage.mimeType.toLowerCase().includes('pdf') ||
        activePage.dataUrl.toLowerCase().startsWith('data:application/pdf'))
  );

  const objectUrl = useMemo(() => {
    if (!activePage || typeof URL === 'undefined') return null;
    const blob = dataUrlToBlob(activePage.dataUrl, activePage.mimeType);
    if (!blob) return null;
    return URL.createObjectURL(blob);
  }, [activePage]);

  useEffect(() => {
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [objectUrl]);

  if (!letter) return null;

  const totalPages = Array.isArray(letter.pages) ? letter.pages.length : 0;
  const ext = isPdf
    ? 'pdf'
    : activePage?.mimeType.includes('webp')
      ? 'webp'
      : activePage?.mimeType.includes('png')
        ? 'png'
        : 'jpg';
  const safeMemo = (letter.memoNo || 'letter').replace(/[^\w\u0980-\u09FF.-]+/g, '_');
  const downloadName = `${letter.stage}-${safeMemo}-p${pageIdx + 1}.${ext}`;

  const primarySrc = activePage
    ? !useFallbackRawUrl && objectUrl
      ? objectUrl
      : activePage.dataUrl
    : '';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="স্ক্যানকৃত মূল পত্র"
      className="no-print fixed inset-0 z-[9999] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[92vh] rounded-2xl bg-white shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 border-b border-slate-200 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="h-4 w-4 text-[#E2136E] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                {STAGE_TITLES[letter.stage] || 'স্ক্যানকৃত মূল পত্র'} · {letter.category}
              </div>
              <div className="text-[11px] text-slate-600 truncate">
                স্মারক: <strong className="text-slate-900">{toBnDigits(letter.memoNo)}</strong>
                {letter.memoDate ? ` · ${formatBnDate(letter.memoDate)}` : ''}
                {` · ${formatCompactBytes(letter.totalBytes)}`}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activePage && !isPdf && (
              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
                  className="p-1.5 text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                  title="ছোট করুন"
                  aria-label="ছোট করুন"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoom(1)}
                  className="px-1.5 text-[11px] font-bold text-slate-700 cursor-pointer tabular-nums"
                >
                  {toBnDigits(Math.round(zoom * 100))}%
                </button>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.6, Number((z + 0.2).toFixed(2))))}
                  className="p-1.5 text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                  title="বড় করুন"
                  aria-label="বড় করুন"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {activePage && primarySrc && (
              <a
                href={objectUrl || activePage.dataUrl}
                download={downloadName}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1.5 text-xs font-bold text-slate-800"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">ডাউনলোড</span>
              </a>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="বন্ধ করুন"
              className="h-8 w-8 rounded-lg bg-slate-200/80 hover:bg-slate-300 text-slate-800 flex items-center justify-center cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-auto bg-slate-100 p-3 flex flex-col items-center justify-start gap-2.5">
          {!activePage || !primarySrc ? (
            <div className="w-full max-w-md my-10 rounded-xl border border-amber-200 bg-amber-50 p-5 text-center space-y-2 text-xs text-amber-950">
              <FileText className="h-8 w-8 text-amber-600 mx-auto" />
              <div className="font-bold text-sm">পত্রের পাতা লোড করা যায়নি</div>
              <p className="text-amber-800">
                সংরক্ষিত এই পত্রে কোনো দৃশ্যমান ছবি বা পাতা পাওয়া যায়নি। নতুন করে স্ক্যান করে সংযুক্ত করতে পারেন।
              </p>
            </div>
          ) : isPdf ? (
            <div className="w-full flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50/90 px-3 py-2 text-xs text-indigo-950">
                <span>PDF পত্র প্রিভিউ (ব্রাউজারে না দেখালে ডাউনলোড করে খুলুন)</span>
                <a
                  href={objectUrl || activePage.dataUrl}
                  download={downloadName}
                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 px-2.5 py-1 text-[11px] font-bold text-white"
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>PDF ডাউনলোড / খুলুন</span>
                </a>
              </div>
              <object
                data={objectUrl || activePage.dataUrl}
                type="application/pdf"
                className="w-full h-[70vh] rounded-lg border border-slate-300 bg-white"
              >
                <iframe
                  title={`পত্র ${toBnDigits(letter.memoNo)}`}
                  src={objectUrl || activePage.dataUrl}
                  className="w-full h-[70vh] rounded-lg border border-slate-300 bg-white"
                />
              </object>
            </div>
          ) : mediaFailed ? (
            <div className="w-full max-w-md my-10 rounded-xl border border-slate-200 bg-white p-5 text-center space-y-3 text-xs text-slate-700">
              <FileText className="h-8 w-8 text-slate-400 mx-auto" />
              <div className="font-bold text-sm text-slate-900">ছবি প্রদর্শনে সমস্যা হয়েছে</div>
              <a
                href={objectUrl || activePage.dataUrl}
                download={downloadName}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] px-4 py-2 font-bold text-white"
              >
                <Download className="h-4 w-4" />
                <span>পত্র ডাউনলোড করুন</span>
              </a>
            </div>
          ) : (
            <div className="overflow-auto max-w-full flex justify-center">
              <img
                src={primarySrc}
                alt={`মূল পত্র ${toBnDigits(letter.memoNo)} (পাতা ${toBnDigits(pageIdx + 1)})`}
                onError={() => {
                  if (!useFallbackRawUrl && activePage.dataUrl && primarySrc !== activePage.dataUrl) {
                    setUseFallbackRawUrl(true);
                  } else {
                    setMediaFailed(true);
                  }
                }}
                style={{ width: `${Math.round(zoom * 100)}%`, maxWidth: zoom <= 1 ? '100%' : 'none' }}
                className="rounded-lg border border-slate-300 bg-white shadow-sm object-contain transition-[width] duration-150"
              />
            </div>
          )}
        </div>

        {totalPages > 1 && (
          <div className="flex items-center justify-center gap-3 px-3 py-2 border-t border-slate-200 bg-white text-xs font-bold">
            <button
              type="button"
              disabled={pageIdx <= 0}
              onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>আগের পাতা</span>
            </button>
            <span className="tabular-nums text-slate-700">
              পাতা {toBnDigits(pageIdx + 1)} / {toBnDigits(totalPages)}
            </span>
            <button
              type="button"
              disabled={pageIdx >= totalPages - 1}
              onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 disabled:opacity-40 cursor-pointer"
            >
              <span>পরের পাতা</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
};
