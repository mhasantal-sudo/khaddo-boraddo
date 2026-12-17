import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import { Download, Edit3, FileText, Lock, Printer } from 'lucide-react';
import {
  DEFAULT_LSD_SETTINGS,
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
  type AllocationDatabase,
} from '../types/allocation';
import { toBnDigits, todayIsoDate } from '../shared/bnUtils';
import { buildPakkhikReportData } from '../shared/lsdEngine';
import {
  buildPakkhikArchiveInput,
  type SaveArchiveInput,
  type SaveArchiveResult,
} from '../shared/officialArchiveUtils';
import { PakkhikA4Pages } from './PakkhikA4Pages';
import { FIXED_REPORT_ZOOM_PCT } from './ReportZoomFrame';

interface PakkhikReportViewProps {
  db: AllocationDatabase;
  onSaveReportMemo: (key: string, no: string, date: string) => void;
  onEditTemplate: () => void;
  onSaveArchive?: (input: SaveArchiveInput) => SaveArchiveResult;
  hideEditControls?: boolean;
  unsignedMode?: boolean;
}

export const PakkhikReportView: React.FC<PakkhikReportViewProps> = ({
  db,
  onSaveReportMemo,
  onEditTemplate,
  onSaveArchive,
  hideEditControls = false,
  unsignedMode,
}) => {
  const savedMemo = db.reportMemos?.['lsd-pakkhik'];
  const lsdSettings = db.lsdSettings || DEFAULT_LSD_SETTINGS;
  const template =
    db.templates['lsd-pakkhik'] ||
    createDefaultTemplate(
      REPORT_TEMPLATE_CATALOG.find((x) => x.id === 'lsd-pakkhik') ||
        REPORT_TEMPLATE_CATALOG[0],
      db.officer
    );

  const [memoNo, setMemoNo] = useState(
    () => savedMemo?.no || template.memoPrefix || '১৩.০১.০৬৯৪.০০৭.৬৮.০২০.৫০৬'
  );
  const [reportDate, setReportDate] = useState(() => savedMemo?.date || todayIsoDate());
  const [inspectionBookNo, setInspectionBookNo] = useState(
    () => lsdSettings.inspectionBookNo || '১'
  );

  useEffect(() => {
    if (savedMemo?.no !== undefined) setMemoNo(savedMemo.no);
    if (savedMemo?.date) setReportDate(savedMemo.date);
  }, [savedMemo?.no, savedMemo?.date]);

  const handleChangeMemo = (nextNo: string, nextDate: string) => {
    setMemoNo(nextNo);
    setReportDate(nextDate);
    onSaveReportMemo('lsd-pakkhik', nextNo, nextDate);
  };

  const reportData = useMemo(
    () => buildPakkhikReportData(db, reportDate),
    [db, reportDate]
  );

  const isLandscape = template.orientation === 'landscape';
  const pageWidthPx = isLandscape ? 1123 : 794;
  const pageHeightPx = isLandscape ? 794 : 1123;

  const pagesContainerRef = useRef<HTMLDivElement>(null);
  const [pageCount, setPageCount] = useState(1);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [pdfStatus, setPdfStatus] = useState<string | null>(null);

  const handlePrint = () => {
    if (typeof window !== 'undefined' && window.AndroidBlobBridge?.printCurrentPage) {
      window.AndroidBlobBridge.printCurrentPage();
      return;
    }
    if (typeof document !== 'undefined') {
      let styleEl = document.getElementById('official-print-page-size') as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'official-print-page-size';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `@media print { @page { size: A4 ${isLandscape ? 'landscape' : 'portrait'}; margin: 0; } }`;
    }
    window.print();
  };

  const handleDownloadPdf = async (statusOverride?: string) => {
    const container = pagesContainerRef.current;
    if (!container) return;
    setIsExportingPdf(true);
    setPdfStatus(statusOverride || 'পাক্ষিক প্রতিবেদন পিডিএফ তৈরি হচ্ছে...');
    try {
      if (document.fonts) {
        await document.fonts.load("14px 'Nikosh'").catch(() => undefined);
        await document.fonts.ready;
      }
      const pageNodes = Array.from(
        container.querySelectorAll('.official-a4-page')
      ) as HTMLElement[];
      if (!pageNodes.length) throw new Error('প্রিন্টযোগ্য কোনো পাতা পাওয়া যায়নি।');

      const doc = new jsPDF({
        orientation: isLandscape ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      const pdfW = isLandscape ? 297 : 210;
      const pdfH = isLandscape ? 210 : 297;

      for (let i = 0; i < pageNodes.length; i++) {
        const node = pageNodes[i];
        const canvas = await html2canvas(node, {
          scale: 2,
          useCORS: true,
          allowTaint: false,
          backgroundColor: '#ffffff',
          logging: false,
          width: pageWidthPx,
          height: pageHeightPx,
          windowWidth: pageWidthPx,
          windowHeight: pageHeightPx,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc, clonedNode) => {
            clonedDoc.documentElement.style.margin = '0';
            clonedDoc.documentElement.style.padding = '0';
            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.background = '#ffffff';
            clonedNode.style.margin = '0';
            clonedNode.style.transform = 'none';
            clonedNode.style.width = `${pageWidthPx}px`;
            clonedNode.style.height = `${pageHeightPx}px`;
            clonedNode.style.border = 'none';
            clonedNode.style.boxShadow = 'none';
            clonedDoc.body.replaceChildren(clonedNode);
          },
        });
        const imgData = canvas.toDataURL('image/png', 1.0);
        if (i > 0) doc.addPage('a4', isLandscape ? 'landscape' : 'portrait');
        doc.addImage(imgData, 'PNG', 0, 0, pdfW, pdfH, undefined, 'FAST');
      }

      const fileName = `Pakkhik_Report_${reportDate}.pdf`;
      if (window.AndroidBlobBridge?.saveBase64File) {
        const dataUri = doc.output('datauristring');
        const base64 = dataUri.split(',')[1] || '';
        window.AndroidBlobBridge.saveBase64File(base64, fileName, 'application/pdf');
      } else {
        doc.save(fileName);
      }
      setPdfStatus(statusOverride ? 'পূর্ববর্তী পত্রে সংরক্ষিত ও পিডিএফ ডাউনলোড সম্পন্ন হয়েছে!' : 'পিডিএফ ডাউনলোড সম্পন্ন হয়েছে!');
      window.setTimeout(() => setPdfStatus(null), 3500);
    } catch (err) {
      setPdfStatus(err instanceof Error ? `পিডিএফ ত্রুটি: ${err.message}` : 'পিডিএফ তৈরি করা যায়নি।');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const savePakkhikToArchiveOnly = (): boolean => {
    const cleanMemo = memoNo.trim() || template.memoPrefix || 'পাক্ষিক';
    onSaveReportMemo('lsd-pakkhik', cleanMemo, reportDate);
    if (!onSaveArchive) return false;
    const archiveInput = buildPakkhikArchiveInput({
      template,
      officer: db.officer,
      lsdSettings,
      memoNo: cleanMemo,
      reportDate,
      inspectionBookNo,
      reportData,
    });
    const res = onSaveArchive(archiveInput);
    if (!res.ok) {
      setPdfStatus(res.error || 'পূর্ববর্তী পত্রে সংরক্ষণ করা যায়নি।');
      return false;
    }
    setPdfStatus('পাক্ষিক প্রতিবেদন ও সারসংক্ষেপ স্থায়ীভাবে সংরক্ষিত হয়েছে!');
    window.setTimeout(() => setPdfStatus(null), 4000);
    return true;
  };

  const handleFinalizeAndArchive = async () => {
    const cleanMemo = memoNo.trim();
    if (!cleanMemo) {
      setPdfStatus('চূড়ান্ত সেভ করতে অনুগ্রহ করে আগে স্মারক নম্বর লিখুন।');
      return;
    }
    if (!savePakkhikToArchiveOnly() && onSaveArchive) return;
    await handleDownloadPdf('চূড়ান্ত স্মারকসহ পূর্ববর্তী পত্রে সেভ ও PDF তৈরি হচ্ছে...');
  };

  return (
    <div className="space-y-3">
      {/* Compact Control Bar */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-3 sm:p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-700">
            <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
              <FileText className="h-4 w-4 text-[#E2136E]" />
              {toBnDigits(template.reportTitle)}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-bold text-[#E2136E]">{reportData.pakkhikLabel}</span>
            <span className="text-slate-400">·</span>
            <span className="font-semibold text-slate-600 tabular-nums">
              {toBnDigits(pageCount)} পাতা
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!hideEditControls && (
              <button
                type="button"
                onClick={onEditTemplate}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5 text-slate-600" />
                <span>টেমপ্লেট এডিট</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-slate-700" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf}
              onClick={() => void handleDownloadPdf()}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 disabled:opacity-60 px-3 py-1.5 text-xs font-bold text-[#E2136E] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isExportingPdf ? 'তৈরি হচ্ছে...' : 'PDF'}</span>
            </button>

            {onSaveArchive && !hideEditControls && (
              <>
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={savePakkhikToArchiveOnly}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 disabled:opacity-60 px-3 py-1.5 text-xs font-bold text-emerald-800 cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>সারসংক্ষেপ সেভ</span>
                </button>
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() => void handleFinalizeAndArchive()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-60 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5" />
                  <span>চূড়ান্ত সেভ (স্মারকসহ) ও PDF ডাউনলোড</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Memo + Date + Inspection Book */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100">
          <div className="sm:col-span-6">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              স্মারক নম্বর
            </label>
            <input
              type="text"
              value={memoNo}
              onChange={(e) => handleChangeMemo(e.target.value, reportDate)}
              className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#E2136E]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              তারিখ (১–১৫ = ১ম পক্ষ · ১৬+ = ২য় পক্ষ)
            </label>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => handleChangeMemo(memoNo, e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#E2136E]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              পরিদর্শন বহি নং
            </label>
            <input
              type="text"
              value={inspectionBookNo}
              onChange={(e) => setInspectionBookNo(e.target.value)}
              className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-center focus:outline-none focus:border-[#E2136E]"
            />
          </div>
        </div>
      </div>

      {pdfStatus && (
        <div className="no-print text-xs font-bold text-[#E2136E] bg-rose-50 border border-rose-200 rounded-xl px-3.5 py-2">
          {pdfStatus}
        </div>
      )}

      <PakkhikA4Pages
        data={{
          template,
          officer: db.officer,
          lsdSettings,
          memoNo,
          reportDate,
          inspectionBookNo,
          reportData,
        }}
        zoomPct={FIXED_REPORT_ZOOM_PCT}
        pagesContainerRef={pagesContainerRef}
        onPageCountChange={setPageCount}
        unsignedMode={unsignedMode}
      />
    </div>
  );
};
