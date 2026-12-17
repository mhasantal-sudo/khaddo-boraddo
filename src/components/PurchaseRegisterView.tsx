import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  CheckSquare,
  ClipboardList,
  Download,
  Edit3,
  Layers,
  Play,
  Printer,
  RotateCcw,
  Square,
} from 'lucide-react';
import type { AllocationDatabase } from '../types/allocation';
import {
  buildNotesPrefixMap,
  ensureAccountsData,
  formatInrZeroBn,
  k2,
} from '../shared/accountsEngine';
import {
  PURCHASE_REG_NOTES_PREFIX,
  buildPurchaseRegisterSheetData,
  formatQtyBn,
  getPurchaseRegisterSectorOptions,
  memoQtyOverrideNoteKey,
  usedNoteKey,
  type PurchaseRegisterSheetData,
} from '../shared/purchaseRegisterEngine';
import { bnToEnDigits, formatBnDate, toBnDigits } from '../shared/bnUtils';
import { triggerSafePrint } from '../shared/downloadUtils';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import { useUnsignedReport } from '../shared/unsignedReportContext';

type ActionResult = { ok: boolean; message?: string; error?: string };

export interface PurchaseRegisterViewProps {
  db: AllocationDatabase;
  fy: string;
  initialCode?: string;
  allowContentEdit?: boolean;
  unsignedMode?: boolean;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}

const MIN_REGISTER_ROWS = 8;
const A4_LANDSCAPE_W = 1123;
const A4_LANDSCAPE_H = 794;
const PAGE_PAD_X = 28;
const PAGE_PAD_Y = 24;
const CONTENT_WIDTH_PX = A4_LANDSCAPE_W - PAGE_PAD_X * 2;
const PAGE_BODY_HEIGHT_PX = A4_LANDSCAPE_H - PAGE_PAD_Y * 2;

interface PaginatedSectorPage {
  key: string;
  sheet: PurchaseRegisterSheetData;
  sheetIdx: number;
  subPageIdx: number;
  totalSubPages: number;
  globalPageNumber: number;
  totalGlobalPages: number;
  rowStart: number;
  rowEnd: number; // indices into sheet.rows
  blankRowCount: number;
  showTotalRow: boolean;
  showSignFooter: boolean;
}

function formatEditableQtyInput(val: number): string {
  const clean = k2(Math.max(0, val));
  if (Math.abs(clean) < 0.0001) return toBnDigits('0');
  if (Number.isInteger(clean)) return toBnDigits(String(clean));
  return toBnDigits(clean.toFixed(2).replace(/\.?0+$/, ''));
}

export const PurchaseRegisterView: React.FC<PurchaseRegisterViewProps> = ({
  db,
  fy,
  initialCode,
  allowContentEdit = true,
  unsignedMode = false,
  onSaveNotesPrefix,
  onNotify,
}) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();

  const sectorOptions = useMemo(
    () => getPurchaseRegisterSectorOptions(accounts, normFy),
    [accounts, normFy]
  );

  const activeSectorOptions = useMemo(
    () => sectorOptions.filter((s) => s.billCount > 0),
    [sectorOptions]
  );

  const sectorOrderMap = useMemo(() => {
    const map = new Map<string, number>();
    sectorOptions.forEach((opt, idx) => map.set(opt.code, idx));
    return map;
  }, [sectorOptions]);

  const sortCodesByOrder = useMemo(
    () => (codes: string[]) =>
      Array.from(new Set(codes))
        .filter((c) => sectorOptions.some((s) => s.code === c))
        .sort((a, b) => (sectorOrderMap.get(a) ?? 999) - (sectorOrderMap.get(b) ?? 999)),
    [sectorOptions, sectorOrderMap]
  );

  const defaultInitialCodes = useMemo(() => {
    const pref = initialCode ? bnToEnDigits(initialCode).trim() : '';
    if (pref && sectorOptions.some((s) => s.code === pref)) return [pref];
    if (activeSectorOptions.length > 0) return [activeSectorOptions[0].code];
    return [sectorOptions[0]?.code || '3255105'];
  }, [initialCode, activeSectorOptions, sectorOptions]);

  // Checked sectors (multi-sector checkboxes) vs actively rendered sheets
  const [checkedCodes, setCheckedCodes] = useState<string[]>(defaultInitialCodes);
  const [renderedCodes, setRenderedCodes] = useState<string[]>(defaultInitialCodes);
  const [singleDropdownCode, setSingleDropdownCode] = useState<string>(defaultInitialCodes[0]);
  const [editMemoQtyMode, setEditMemoQtyMode] = useState(false);

  // Sync defaults when FY or initialCode changes cleanly
  useEffect(() => {
    const pref = initialCode ? bnToEnDigits(initialCode).trim() : '';
    if (pref && sectorOptions.some((s) => s.code === pref)) {
      setCheckedCodes([pref]);
      setRenderedCodes([pref]);
      setSingleDropdownCode(pref);
      return;
    }

    setCheckedCodes((prev) => {
      const valid = prev.filter((c) => sectorOptions.some((s) => s.code === c));
      if (valid.length > 0) return valid;
      if (activeSectorOptions.length > 0) return [activeSectorOptions[0].code];
      return [sectorOptions[0]?.code || '3255105'];
    });

    setRenderedCodes((prev) => {
      const valid = prev.filter((c) => sectorOptions.some((s) => s.code === c));
      if (valid.length > 0) return valid;
      if (activeSectorOptions.length > 0) return [activeSectorOptions[0].code];
      return [sectorOptions[0]?.code || '3255105'];
    });
  }, [initialCode, normFy, sectorOptions, activeSectorOptions]);

  const savedNotesMap = useMemo(
    () => buildNotesPrefixMap(accounts.notes || [], normFy, PURCHASE_REG_NOTES_PREFIX),
    [accounts.notes, normFy]
  );

  const sheetsToRender: PurchaseRegisterSheetData[] = useMemo(() => {
    const ordered = sortCodesByOrder(renderedCodes);
    const effective =
      ordered.length > 0
        ? ordered
        : [activeSectorOptions[0]?.code || sectorOptions[0]?.code || '3255105'];
    return effective.map((code) => buildPurchaseRegisterSheetData(accounts, normFy, code, 0));
  }, [renderedCodes, sortCodesByOrder, activeSectorOptions, sectorOptions, accounts, normFy]);

  // Keep singleDropdownCode aligned if rendering a single sheet
  useEffect(() => {
    if (sheetsToRender.length === 1 && sheetsToRender[0]?.code) {
      setSingleDropdownCode(sheetsToRender[0].code);
    }
  }, [sheetsToRender]);

  const hasPendingMarkChanges = useMemo(() => {
    const a = sortCodesByOrder(checkedCodes);
    const b = sortCodesByOrder(renderedCodes);
    if (a.length !== b.length) return true;
    return a.some((val, i) => val !== b[i]);
  }, [checkedCodes, renderedCodes, sortCodesByOrder]);

  const allActiveChecked =
    activeSectorOptions.length > 0 &&
    activeSectorOptions.every((opt) => checkedCodes.includes(opt.code));

  const toggleSectorCheck = (code: string) => {
    setCheckedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : sortCodesByOrder([...prev, code])
    );
  };

  const handleRunMarkedSectors = () => {
    const ordered = sortCodesByOrder(checkedCodes);
    if (ordered.length === 0) {
      onNotify?.(false, 'অনুগ্রহ করে অন্তত একটি খাত মার্ক করুন।');
      return;
    }
    setRenderedCodes(ordered);
    onNotify?.(
      true,
      ordered.length > 1
        ? `${toBnDigits(ordered.length)}টি খাতের ক্রয় রেজিস্টার একত্রে লোড হয়েছে।`
        : `${sectorOptions.find((s) => s.code === ordered[0])?.name || ordered[0]} খাতের ক্রয় রেজিস্টার লোড হয়েছে।`
    );
  };

  const handleCheckAllAndRun = () => {
    if (activeSectorOptions.length === 0) return;
    const allCodes = activeSectorOptions.map((o) => o.code);
    setCheckedCodes(allCodes);
    setRenderedCodes(allCodes);
    onNotify?.(true, `সবগুলো (${toBnDigits(allCodes.length)}টি) সক্রিয় খাত একত্রে রান করা হয়েছে।`);
  };

  const handleSelectSingleFromDropdown = (code: string) => {
    setSingleDropdownCode(code);
    setCheckedCodes([code]);
    setRenderedCodes([code]);
  };

  // Pagination & PDF state
  const measureRootRef = useRef<HTMLDivElement>(null);
  const pagesHostRef = useRef<HTMLDivElement>(null);
  const [paginatedPages, setPaginatedPages] = useState<PaginatedSectorPage[]>([]);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  // Local draft overrides while typing so inputs feel responsive without cursor jumps
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraftInputs({});
  }, [normFy, renderedCodes]);

  const reportFontScale = Math.min(
    1.35,
    Math.max(0.75, Number(db.officer?.reportFontScale ?? 100) / 100)
  );
  const tableFontScale = Math.min(
    1.35,
    Math.max(0.75, Number(db.officer?.tableFontScale ?? 100) / 100)
  );

  // Compute pixel-accurate page breaks across all marked sheets
  useLayoutEffect(() => {
    const root = measureRootRef.current;
    if (!root) return;

    const nextAllPages: Array<Omit<PaginatedSectorPage, 'globalPageNumber' | 'totalGlobalPages'>> =
      [];

    sheetsToRender.forEach((sheet, sheetIdx) => {
      const headerEl = root.querySelector(`[data-pr-measure-header="${sheetIdx}"]`) as HTMLElement | null;
      const theadEl = root.querySelector(`[data-pr-measure-thead="${sheetIdx}"]`) as HTMLElement | null;
      const totalEl = root.querySelector(`[data-pr-measure-total="${sheetIdx}"]`) as HTMLElement | null;
      const signEl = root.querySelector(`[data-pr-measure-sign="${sheetIdx}"]`) as HTMLElement | null;
      const footerEl = root.querySelector(`[data-pr-measure-footer="${sheetIdx}"]`) as HTMLElement | null;
      const blankSampleEl = root.querySelector(`[data-pr-measure-blank="${sheetIdx}"]`) as HTMLElement | null;

      const headerH = headerEl ? Math.ceil(headerEl.getBoundingClientRect().height) : 130;
      const theadH = theadEl ? Math.ceil(theadEl.getBoundingClientRect().height) : 85;
      const totalH = totalEl ? Math.ceil(totalEl.getBoundingClientRect().height) : 0;
      const signH = signEl ? Math.ceil(signEl.getBoundingClientRect().height) + 28 : 85;
      const footerH = footerEl ? Math.ceil(footerEl.getBoundingClientRect().height) + 14 : 34;
      const blankH = blankSampleEl ? Math.ceil(blankSampleEl.getBoundingClientRect().height) : 34;

      const availContentH = PAGE_BODY_HEIGHT_PX - footerH - 10;
      const rowEls = Array.from(
        root.querySelectorAll(`[data-pr-measure-row^="${sheetIdx}:"]`)
      ) as HTMLElement[];
      const rowHeights = sheet.rows.map((_, rIdx) => {
        const el = rowEls[rIdx];
        return el ? Math.ceil(el.getBoundingClientRect().height) : 36;
      });

      const sectorSubPages: Array<{
        rowStart: number;
        rowEnd: number;
        blankRowCount: number;
        showTotalRow: boolean;
        showSignFooter: boolean;
      }> = [];

      const fixedPerPageH = headerH + 10 + theadH + 6;
      const maxRowsBudget = Math.max(120, availContentH - fixedPerPageH);

      if (sheet.rows.length === 0) {
        // Empty form: fit as many blank rows as cleanly fit with signatory
        const maxBlanks = Math.min(
          MIN_REGISTER_ROWS,
          Math.max(4, Math.floor((maxRowsBudget - signH) / Math.max(24, blankH)))
        );
        sectorSubPages.push({
          rowStart: 0,
          rowEnd: 0,
          blankRowCount: maxBlanks,
          showTotalRow: false,
          showSignFooter: true,
        });
      } else {
        let cursor = 0;
        while (cursor < sheet.rows.length) {
          let usedRowsH = 0;
          let end = cursor;
          while (end < sheet.rows.length) {
            const rh = rowHeights[end] || 36;
            if (end > cursor && usedRowsH + rh > maxRowsBudget) {
              break;
            }
            usedRowsH += rh;
            end += 1;
            if (usedRowsH >= maxRowsBudget) break;
          }
          sectorSubPages.push({
            rowStart: cursor,
            rowEnd: end,
            blankRowCount: 0,
            showTotalRow: false,
            showSignFooter: false,
          });
          cursor = end;
        }

        // Attach padding blanks (if single subpage & < MIN_REGISTER_ROWS), total row & sign footer cleanly
        const last = sectorSubPages[sectorSubPages.length - 1];
        const lastUsedH = rowHeights
          .slice(last.rowStart, last.rowEnd)
          .reduce((s, h) => s + h, 0);

        let blanksWanted = Math.max(0, MIN_REGISTER_ROWS - sheet.rows.length);
        while (
          blanksWanted > 0 &&
          lastUsedH + blanksWanted * blankH + totalH + signH > maxRowsBudget
        ) {
          blanksWanted -= 1;
        }
        const totalNeededWithBlanks = lastUsedH + blanksWanted * blankH + totalH + signH;

        if (totalNeededWithBlanks <= maxRowsBudget) {
          last.blankRowCount = blanksWanted;
          last.showTotalRow = true;
          last.showSignFooter = true;
        } else if (lastUsedH + totalH <= maxRowsBudget) {
          // Total fits on last row page; push signatory block cleanly onto next page with official header
          last.showTotalRow = true;
          last.showSignFooter = false;
          sectorSubPages.push({
            rowStart: last.rowEnd,
            rowEnd: last.rowEnd,
            blankRowCount: 0,
            showTotalRow: false,
            showSignFooter: true,
          });
        } else {
          // Pull last row (if >1 row on last page) onto a final page so Total + Signatory stay anchored cleanly
          if (last.rowEnd - last.rowStart > 1) {
            const movedRowStart = last.rowEnd - 1;
            last.rowEnd = movedRowStart;
            sectorSubPages.push({
              rowStart: movedRowStart,
              rowEnd: sheet.rows.length,
              blankRowCount: 0,
              showTotalRow: true,
              showSignFooter: true,
            });
          } else {
            sectorSubPages.push({
              rowStart: last.rowEnd,
              rowEnd: last.rowEnd,
              blankRowCount: 0,
              showTotalRow: true,
              showSignFooter: true,
            });
          }
        }
      }

      sectorSubPages.forEach((sp, subPageIdx) => {
        nextAllPages.push({
          key: `${sheet.code}-${subPageIdx}`,
          sheet,
          sheetIdx,
          subPageIdx,
          totalSubPages: sectorSubPages.length,
          ...sp,
        });
      });
    });

    const totalGlobalPages = nextAllPages.length;
    setPaginatedPages(
      nextAllPages.map((p, idx) => ({
        ...p,
        globalPageNumber: idx + 1,
        totalGlobalPages,
      }))
    );
  }, [sheetsToRender, db.officer, unsignedMode, reportFontScale, tableFontScale]);

  const persistNotesUpdate = (updater: (next: Record<string, string>) => void, toastMsg?: string) => {
    if (!allowContentEdit) return;
    const nextMap: Record<string, string> = { ...savedNotesMap };
    updater(nextMap);
    const res = onSaveNotesPrefix(normFy, PURCHASE_REG_NOTES_PREFIX, nextMap);
    if (!res.ok) {
      onNotify?.(false, res.error || 'তথ্য সংরক্ষণ করা যায়নি।');
    } else if (toastMsg) {
      onNotify?.(true, toastMsg);
    }
  };

  const commitUsedOrUnusedChange = (
    sheet: PurchaseRegisterSheetData,
    productKey: string,
    totalQty: number,
    field: 'used' | 'unused',
    rawVal: string
  ) => {
    if (!allowContentEdit) return;
    const enVal = bnToEnDigits(rawVal).replace(/[^\d.]/g, '').trim();
    const parsed = enVal === '' ? 0 : Number(enVal);
    const safeVal = Number.isFinite(parsed) ? Math.max(0, Math.min(totalQty, k2(parsed))) : 0;
    const nextUsed = field === 'used' ? safeVal : k2(Math.max(0, totalQty - safeVal));

    const uKey = usedNoteKey(sheet.code, productKey);
    persistNotesUpdate((next) => {
      if (Math.abs(nextUsed - totalQty) < 0.0001) {
        delete next[uKey];
      } else {
        next[uKey] = String(nextUsed);
      }
    });
  };

  const commitMemoCellQtyChange = (
    sheet: PurchaseRegisterSheetData,
    colKey: string,
    billId: string,
    productKey: string,
    rawVal: string
  ) => {
    if (!allowContentEdit) return;
    const enVal = bnToEnDigits(rawVal).replace(/[^\d.]/g, '').trim();
    const parsed = enVal === '' ? 0 : Number(enVal);
    const safeQty = Number.isFinite(parsed) && parsed >= 0 ? k2(parsed) : 0;
    const qKey = memoQtyOverrideNoteKey(sheet.code, colKey, productKey);
    const legacyQKey = memoQtyOverrideNoteKey(sheet.code, billId, productKey);

    persistNotesUpdate((next) => {
      if (legacyQKey !== qKey) {
        delete next[legacyQKey];
      }
      if (enVal === '') {
        delete next[qKey];
      } else {
        next[qKey] = String(safeQty);
      }
    });
  };

  const handleResetSectorUsage = (sheet: PurchaseRegisterSheetData) => {
    if (!allowContentEdit) return;
    const codePrefix = `used::${bnToEnDigits(sheet.code).trim()}::`;
    persistNotesUpdate((next) => {
      for (const k of Object.keys(next)) {
        if (k.startsWith(codePrefix)) delete next[k];
      }
    }, `${sheet.sectorName} খাতের ব্যবহৃত/অব্যবহৃত হিসাব রিসেট হয়েছে (সব ব্যবহৃত)।`);
    setDraftInputs({});
  };

  const handlePrint = () => {
    if (typeof document !== 'undefined') {
      let styleEl = document.getElementById('official-print-page-size') as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'official-print-page-size';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `@media print { @page { size: A4 landscape; margin: 0; } }`;
    }
    triggerSafePrint();
  };

  const handleDownloadPdf = async () => {
    const container = pagesHostRef.current;
    if (!container) return;
    setIsExportingPdf(true);
    try {
      if (document.fonts) {
        await document.fonts.load("14px 'Nikosh'").catch(() => undefined);
        await document.fonts.load("14px 'Noto Serif Bengali'").catch(() => undefined);
        await document.fonts.ready;
      }

      const imgs = Array.from(container.querySelectorAll('img')) as HTMLImageElement[];
      await Promise.all(
        imgs.map((img) => {
          if (img.complete) return Promise.resolve();
          return new Promise<void>((res) => {
            const done = () => res();
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            window.setTimeout(done, 2500);
          });
        })
      );

      const pageNodes = Array.from(
        container.querySelectorAll('.purchase-reg-a4-page')
      ) as HTMLElement[];

      if (!pageNodes.length) {
        throw new Error('প্রিন্টযোগ্য কোনো পাতা পাওয়া যায়নি।');
      }

      const doc = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
      });

      for (let i = 0; i < pageNodes.length; i++) {
        const node = pageNodes[i];
        const canvas = await html2canvas(node, {
          scale: 2,
          useCORS: true,
          allowTaint: false,
          backgroundColor: '#ffffff',
          logging: false,
          width: A4_LANDSCAPE_W,
          height: A4_LANDSCAPE_H,
          windowWidth: A4_LANDSCAPE_W,
          windowHeight: A4_LANDSCAPE_H,
          x: 0,
          y: 0,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc, clonedNode) => {
            clonedDoc.documentElement.style.margin = '0';
            clonedDoc.documentElement.style.padding = '0';
            clonedDoc.documentElement.style.width = `${A4_LANDSCAPE_W}px`;
            clonedDoc.documentElement.style.height = `${A4_LANDSCAPE_H}px`;
            clonedDoc.documentElement.style.overflow = 'hidden';

            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.width = `${A4_LANDSCAPE_W}px`;
            clonedDoc.body.style.height = `${A4_LANDSCAPE_H}px`;
            clonedDoc.body.style.background = '#ffffff';
            clonedDoc.body.style.overflow = 'hidden';

            clonedNode.style.margin = '0';
            clonedNode.style.transform = 'none';
            clonedNode.style.width = `${A4_LANDSCAPE_W}px`;
            clonedNode.style.height = `${A4_LANDSCAPE_H}px`;
            clonedNode.style.border = 'none';
            clonedNode.style.boxShadow = 'none';
            clonedNode.style.boxSizing = 'border-box';

            const fixStyle = clonedDoc.createElement('style');
            fixStyle.textContent = `
              .no-print { display: none !important; }
              .pdf-print-only { display: inline !important; }
              .official-table th,
              .official-table td {
                overflow-wrap: break-word !important;
                word-break: normal !important;
                letter-spacing: 0 !important;
              }
            `;
            clonedDoc.head.appendChild(fixStyle);
            clonedDoc.body.replaceChildren(clonedNode);
          },
        });

        const imgData = canvas.toDataURL('image/png', 1.0);
        if (i > 0) doc.addPage('a4', 'landscape');
        doc.addImage(imgData, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
      }

      const fileName =
        sheetsToRender.length > 1
          ? `Purchase_Register_Combined_${normFy}.pdf`
          : `Purchase_Register_${sheetsToRender[0]?.code || '3255105'}_${normFy}.pdf`;

      const bridge = (
        window as unknown as {
          AndroidBlobBridge?: {
            saveBase64File?: (dataUrlOrB64: string, name: string, mime: string) => void;
          };
        }
      ).AndroidBlobBridge;

      if (bridge?.saveBase64File) {
        const dataUri = doc.output('datauristring');
        const base64 = dataUri.split(',')[1] || '';
        bridge.saveBase64File(base64, fileName, 'application/pdf');
      } else {
        doc.save(fileName);
      }

      onNotify?.(
        true,
        sheetsToRender.length > 1
          ? `${toBnDigits(sheetsToRender.length)}টি খাতের (${toBnDigits(pageNodes.length)} পাতা) সমন্বিত PDF ডাউনলোড সম্পন্ন হয়েছে।`
          : `ক্রয় রেজিস্টার PDF ডাউনলোড সম্পন্ন হয়েছে।`
      );
    } catch (err) {
      onNotify?.(false, err instanceof Error ? err.message : 'পিডিএফ তৈরি করা যায়নি।');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Shared header renderer matching other official registers (Office Name + ID + Dual Logos + Title + Sector Banner)
  const renderOfficialPageHeader = (
    sheet: PurchaseRegisterSheetData,
    isContinuation: boolean,
    measureSheetIdx?: number
  ) => (
    <div
      {...(measureSheetIdx !== undefined ? { 'data-pr-measure-header': measureSheetIdx } : {})}
      className="mb-2.5 shrink-0"
    >
      <OfficialDualLogoHeader officer={db.officer} mode="register" className="mb-2" customSizePx={54}>
        <div className="text-center leading-snug">
          <div
            style={{ fontSize: `${Math.round(12.5 * reportFontScale)}px` }}
            className="font-bold text-slate-900"
          >
            অফিসের নামঃ {accounts.settings.office}
          </div>
          <div
            style={{ fontSize: `${Math.round(11.5 * reportFontScale)}px` }}
            className="text-slate-700 font-semibold"
          >
            অফিস আইডি নং-{toBnDigits(accounts.settings.officeId || '------')} · অর্থবছরঃ{' '}
            {toBnDigits(sheet.fy)}
          </div>
          <h2
            style={{ fontSize: `${Math.round(16.5 * reportFontScale)}px` }}
            className="font-extrabold tracking-tight text-[#1e3a8a] mt-0.5"
          >
            ক্রয় রেজিস্টার (Purchase Register)
            {isContinuation ? (
              <span className="ml-2 text-[12px] font-bold text-slate-600">(চলমান পাতা)</span>
            ) : null}
          </h2>
        </div>
      </OfficialDualLogoHeader>

      <div
        style={{ fontSize: `${Math.round(12 * reportFontScale)}px` }}
        className="flex flex-wrap items-center justify-between gap-3 bg-[#eef3fa] border-y border-[#94a3b8] px-3.5 py-1.5 font-bold text-slate-800"
      >
        <div>
          <span className="text-slate-600 font-semibold">খাতের নাম: </span>
          <span className="text-slate-950 font-extrabold">{sheet.sectorName}</span>
        </div>
        <div>
          <span className="text-slate-600 font-semibold">কোড নম্বর: </span>
          <span className="text-slate-950 font-extrabold tabular-nums">
            {toBnDigits(sheet.code)}
          </span>
        </div>
        <div>
          <span className="text-slate-600 font-semibold">অর্থবছর: </span>
          <span className="text-slate-950 font-extrabold tabular-nums">
            {toBnDigits(sheet.fy)}
          </span>
        </div>
      </div>
    </div>
  );

  const renderTableThead = (sheet: PurchaseRegisterSheetData, measureSheetIdx?: number) => {
    const memoCols = sheet.memoColumns;
    return (
      <thead {...(measureSheetIdx !== undefined ? { 'data-pr-measure-thead': measureSheetIdx } : {})}>
        <tr>
          <th
            rowSpan={3}
            className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-1.5 py-1.5 text-center font-bold align-middle w-[46px]"
          >
            ক্রমিক নং
          </th>
          <th
            rowSpan={3}
            className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-2 py-1.5 text-center font-bold align-middle min-w-[155px]"
          >
            পণ্যের নাম
          </th>
          <th
            colSpan={memoCols.length}
            className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-2 py-1 text-center font-bold align-middle"
          >
            উৎস ও মেমো নং (ক্রয়কৃত পণ্যের সংখ্যা)
          </th>
          <th
            rowSpan={3}
            className="bg-[#dbeafe] text-[#1e3a8a] border border-[#1e3a8a] px-1.5 py-1.5 text-center font-extrabold align-middle w-[68px]"
          >
            সর্বমোট
          </th>
          <th
            rowSpan={3}
            className="bg-[#0f172a] text-white border border-[#0f172a] px-1.5 py-1.5 text-center font-bold align-middle w-[72px]"
          >
            ব্যবহৃত পণ্য
          </th>
          <th
            rowSpan={3}
            className="bg-[#dcfce7] text-[#14532d] border border-[#1e3a8a] px-1.5 py-1.5 text-center font-extrabold align-middle w-[72px]"
          >
            অব্যবহৃত
            <br />
            পণ্য
          </th>
        </tr>
        <tr>
          {memoCols.map((col) => (
            <th
              key={col.slotIndex}
              className="bg-[#e8eff8] text-[#1e293b] border border-[#64748b] px-1 py-1 text-center font-bold align-middle min-w-[78px]"
            >
              {col.headerLabel}
            </th>
          ))}
        </tr>
        <tr>
          {memoCols.map((col) => {
            const formattedMemoDate = col.memoDate ? formatBnDate(col.memoDate) : '';
            return (
              <th
                key={col.slotIndex}
                className="bg-white text-slate-800 border border-[#64748b] px-1.5 py-1 text-left font-medium align-top leading-snug text-[9.5px]"
              >
                {col.billId ? (
                  <div className="space-y-0.5">
                    {col.sourceName ? (
                      <div className="font-bold text-slate-900 break-words line-clamp-2">
                        {col.sourceName}
                      </div>
                    ) : null}
                    <div className="text-slate-700 font-semibold tabular-nums">
                      মেমো:{' '}
                      <span className="text-slate-950 font-bold">
                        {col.memoNo ? toBnDigits(col.memoNo) : '—'}
                      </span>
                    </div>
                    {formattedMemoDate ? (
                      <div className="text-slate-600 font-semibold tabular-nums">
                        তারিখ:{' '}
                        <span className="text-slate-900 font-bold">
                          {formattedMemoDate}
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-slate-600 font-semibold py-0.5">মেমো ও তারিখ:</div>
                )}
              </th>
            );
          })}
        </tr>
      </thead>
    );
  };

  const renderTotalsRow = (sheet: PurchaseRegisterSheetData, measureSheetIdx?: number) => {
    if (sheet.rows.length === 0) return null;
    const memoCols = sheet.memoColumns;
    return (
      <tr
        {...(measureSheetIdx !== undefined ? { 'data-pr-measure-total': measureSheetIdx } : {})}
        className="bg-slate-100/90 font-extrabold text-slate-900"
      >
        <td colSpan={2} className="border border-[#64748b] px-2.5 py-1.5 text-right font-extrabold">
          মোট (সকল পণ্য)
        </td>
        {memoCols.map((col) => {
          const colQtySum = k2(
            sheet.rows.reduce((s, r) => s + (r.cellsBySlot[col.slotIndex]?.qty || 0), 0)
          );
          return (
            <td
              key={col.slotIndex}
              className="border border-[#64748b] px-1.5 py-1.5 text-center tabular-nums"
            >
              {col.billId && colQtySum > 0 ? formatQtyBn(colQtySum) : ''}
            </td>
          );
        })}
        <td className="bg-[#dbeafe] border border-[#64748b] px-2 py-1.5 text-center text-[#1e3a8a] tabular-nums">
          {formatQtyBn(sheet.grandTotalQty)}
        </td>
        <td className="border border-[#64748b] px-2 py-1.5 text-center text-slate-950 tabular-nums">
          {formatQtyBn(sheet.grandUsedQty)}
        </td>
        <td className="bg-[#dcfce7] border border-[#64748b] px-2 py-1.5 text-center text-[#14532d] tabular-nums">
          {formatQtyBn(sheet.grandUnusedQty)}
        </td>
      </tr>
    );
  };

  const isUnsignedCtx = useUnsignedReport(unsignedMode);
  const renderSignatoryBlock = (measureSheetIdx?: number) =>
    isUnsignedCtx ? null : (
      <div
        {...(measureSheetIdx !== undefined ? { 'data-pr-measure-sign': measureSheetIdx } : {})}
        style={{ fontSize: `${Math.round(11.5 * reportFontScale)}px` }}
        className="mt-8 px-4 grid grid-cols-3 gap-10 text-center font-bold text-slate-800 shrink-0"
      >
        <div className="pt-4">
          <div className="border-t border-slate-700 pt-1.5">প্রস্তুতকারী / স্টোর কিপার</div>
        </div>
        <div className="pt-4">
          <div className="border-t border-slate-700 pt-1.5">যাচাইকারী কর্মকর্তা</div>
        </div>
        <div className="pt-4">
          <div className="border-t border-slate-700 pt-1.5">অনুমোদনকারী কর্মকর্তা</div>
        </div>
      </div>
    );

  const renderBottomPageFooter = (
    sheet: PurchaseRegisterSheetData,
    globalPageNum: number,
    totalGlobalPages: number,
    measureSheetIdx?: number
  ) => (
    <div
      {...(measureSheetIdx !== undefined ? { 'data-pr-measure-footer': measureSheetIdx } : {})}
      className="mt-auto pt-2 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500 shrink-0"
    >
      <span>
        ক্রয় রেজিস্টার — {sheet.sectorName} ({toBnDigits(sheet.code)}) | অর্থবছর:{' '}
        {toBnDigits(sheet.fy)}
      </span>
      <span className="tabular-nums font-semibold">
        পৃষ্ঠা {toBnDigits(globalPageNum)} / {toBnDigits(totalGlobalPages)}
      </span>
    </div>
  );

  const sheetsWithUnused = useMemo(
    () => sheetsToRender.filter((s) => s.grandUnusedQty > 0),
    [sheetsToRender]
  );
  const hasAnyRenderedRows = useMemo(
    () => sheetsToRender.some((s) => s.rows.length > 0),
    [sheetsToRender]
  );

  return (
    <div className="space-y-4">
      {/* Control Toolbar (No-Print) */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-xl bg-[#1e3a8a]/10 text-[#1e3a8a] flex items-center justify-center shrink-0">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                ক্রয় রেজিস্টার (Purchase Register)
              </h3>
              <p className="text-[11px] text-slate-500">
                খাতভিত্তিক মার্ক করে একত্রে দেখুন এবং প্রত্যেক পাতায় অফিস হেডার ও লোগোসহ A4 PDF ডাউনলোড করুন
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {allowContentEdit && hasAnyRenderedRows && (
              <button
                type="button"
                onClick={() => setEditMemoQtyMode((v) => !v)}
                className={`whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                  editMemoQtyMode
                    ? 'border-indigo-500 bg-indigo-50 text-indigo-800'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
                title="পুরোনো বিলে সংখ্যা উল্লেখ না থাকলে সরাসরি মেমো ঘরে সংখ্যা লিখুন"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{editMemoQtyMode ? 'সংখ্যা সম্পাদনা চালু' : 'মেমোর সংখ্যা সংশোধন'}</span>
              </button>
            )}

            {allowContentEdit && sheetsWithUnused.length === 1 && (
              <button
                type="button"
                onClick={() => handleResetSectorUsage(sheetsWithUnused[0])}
                className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                title="সব পণ্যের ব্যবহৃত সংখ্যা সর্বমোটের সমান করুন"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>সব ব্যবহৃত রিসেট</span>
              </button>
            )}

            <button
              type="button"
              onClick={handlePrint}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              disabled={isExportingPdf || paginatedPages.length === 0}
              onClick={() => void handleDownloadPdf()}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a8a] hover:bg-[#172e6e] disabled:opacity-60 px-3.5 py-1.5 text-xs font-extrabold text-white cursor-pointer shadow-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {isExportingPdf
                  ? 'PDF তৈরি হচ্ছে...'
                  : sheetsToRender.length > 1
                    ? `একত্রে PDF ডাউনলোড (${toBnDigits(sheetsToRender.length)} খাত)`
                    : 'পিডিএফ ডাউনলোড'}
              </span>
            </button>
          </div>
        </div>

        {/* Multi-Sector Marking + Run Controls */}
        <div className="pt-2.5 border-t border-slate-100 space-y-2.5">
          {activeSectorOptions.length > 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11.5px] font-extrabold text-slate-800 flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-[#1e3a8a]" />
                  <span>
                    খাতভিত্তিক মার্ক করে রান করুন (মোট সক্রিয় খাত: {toBnDigits(activeSectorOptions.length)}টি)
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setCheckedCodes(
                        allActiveChecked ? [] : activeSectorOptions.map((o) => o.code)
                      )
                    }
                    className="whitespace-nowrap rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                  >
                    {allActiveChecked ? 'সব আনমার্ক করুন' : 'সব মার্ক করুন'}
                  </button>

                  <button
                    type="button"
                    onClick={handleCheckAllAndRun}
                    className="whitespace-nowrap rounded-lg border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-bold text-indigo-900 cursor-pointer"
                  >
                    সব সক্রিয় একত্রে রান
                  </button>

                  <button
                    type="button"
                    disabled={checkedCodes.length === 0}
                    onClick={handleRunMarkedSectors}
                    className={`whitespace-nowrap inline-flex items-center gap-1 rounded-lg px-3 py-1 text-[11px] font-extrabold text-white cursor-pointer transition-colors disabled:opacity-45 ${
                      hasPendingMarkChanges
                        ? 'bg-[#E2136E] hover:bg-[#B80D58] ring-2 ring-[#E2136E]/25'
                        : 'bg-emerald-700 hover:bg-emerald-800'
                    }`}
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>
                      মার্ককৃত খাত রান করুন ({toBnDigits(checkedCodes.length)})
                    </span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {activeSectorOptions.map((opt) => {
                  const checked = checkedCodes.includes(opt.code);
                  const isRendered = renderedCodes.includes(opt.code);
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => toggleSectorCheck(opt.code)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                        checked
                          ? 'border-[#1e3a8a] bg-[#1e3a8a] text-white'
                          : isRendered
                            ? 'border-amber-400 bg-amber-50 text-amber-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {checked ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 opacity-65" />
                      )}
                      <span>
                        {opt.name} ({toBnDigits(opt.code)}) · {toBnDigits(opt.billCount)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-bold text-slate-600 whitespace-nowrap">
                অন্য যেকোনো খাত (খালি ফরমসহ):
              </label>
              <select
                value={singleDropdownCode}
                onChange={(e) => handleSelectSingleFromDropdown(e.target.value)}
                className="min-h-[34px] rounded-xl border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-900"
              >
                {sectorOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.name} ({toBnDigits(opt.code)})
                    {opt.billCount > 0 ? ` — বিল ${toBnDigits(opt.billCount)}টি` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="text-[11px] font-bold text-slate-600">
              বর্তমানে প্রদর্শিত: <span className="text-[#1e3a8a]">{toBnDigits(sheetsToRender.length)}টি খাত</span> ·{' '}
              <span className="text-emerald-700">{toBnDigits(paginatedPages.length)}টি A4 পাতা</span>
            </div>
          </div>
        </div>

        {allowContentEdit && hasAnyRenderedRows && (
          <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
            <strong>হিসাব নিয়ম:</strong> প্রাথমিকভাবে <strong>ব্যবহৃত পণ্য = সর্বমোট</strong> এবং{' '}
            <strong>অব্যবহৃত পণ্য = ০</strong> থাকে। যেকোনো ঘরে সংখ্যা পরিবর্তন করলে অপর ঘরটি{' '}
            <strong>(সর্বমোট − ব্যবহৃত / অব্যবহৃত)</strong> অনুযায়ী স্বয়ংক্রিয়ভাবে হালনাগাদ হয়ে সংরক্ষিত হবে।
          </div>
        )}
      </div>

      {/* Hidden Offscreen Measurement Tree matching exact page typography & table column rules */}
      <div
        ref={measureRootRef}
        aria-hidden="true"
        style={{
          position: 'fixed',
          left: '-99999px',
          top: 0,
          width: `${CONTENT_WIDTH_PX}px`,
          visibility: 'hidden',
          pointerEvents: 'none',
          ['--report-font-scale' as string]: reportFontScale,
          ['--table-font-scale' as string]: tableFontScale,
        }}
        className="font-nikosh bg-white"
      >
        {sheetsToRender.map((sheet, sheetIdx) => (
          <div key={`m-${sheet.code}-${sheetIdx}`}>
            {renderOfficialPageHeader(sheet, false, sheetIdx)}
            <table
              className={`official-table w-full border-collapse border-[1.5px] border-[#1e3a8a] text-[11px] ${
                sheet.memoColumns.length > 6 ? 'official-table--compact' : ''
              }`}
              style={{ fontSize: `${(11 * tableFontScale).toFixed(2)}px` }}
            >
              {renderTableThead(sheet, sheetIdx)}
              <tbody>
                {sheet.rows.map((row, rIdx) => (
                  <tr key={row.productKey} data-pr-measure-row={`${sheetIdx}:${rIdx}`}>
                    <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold">
                      {toBnDigits(row.sl)}
                    </td>
                    <td className="border border-[#64748b] px-2 py-1.5 text-left font-semibold">
                      <span>{row.productName}</span>
                      {row.unit ? <span className="ml-1 text-[10px]">({row.unit})</span> : null}
                    </td>
                    {sheet.memoColumns.map((col) => (
                      <td
                        key={col.slotIndex}
                        className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold"
                      >
                        {row.cellsBySlot[col.slotIndex] ? formatQtyBn(row.cellsBySlot[col.slotIndex]!.qty) : ''}
                      </td>
                    ))}
                    <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-extrabold">
                      {formatQtyBn(row.totalQty)}
                    </td>
                    <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold">
                      {formatQtyBn(row.usedQty)}
                    </td>
                    <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-extrabold">
                      {formatQtyBn(row.unusedQty)}
                    </td>
                  </tr>
                ))}
                <tr data-pr-measure-blank={sheetIdx}>
                  <td className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                  <td className="border border-[#64748b] px-2 py-2.5">&nbsp;</td>
                  {sheet.memoColumns.map((col) => (
                    <td key={col.slotIndex} className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                  ))}
                  <td className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                  <td className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                  <td className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                </tr>
                {renderTotalsRow(sheet, sheetIdx)}
              </tbody>
            </table>
            {renderSignatoryBlock(sheetIdx)}
            {renderBottomPageFooter(sheet, 1, 1, sheetIdx)}
          </div>
        ))}
      </div>

      {/* Rendered Exact A4 Landscape Pages (One Discrete Page Frame per Page, Zero Cut Headers) */}
      <ReportZoomFrame zoomPct={FIXED_REPORT_ZOOM_PCT} naturalWidthPx={A4_LANDSCAPE_W}>
        <div
          ref={pagesHostRef}
          className="official-print-pages-host flex flex-col gap-5 items-center"
          style={{
            ['--report-font-scale' as string]: reportFontScale,
            ['--table-font-scale' as string]: tableFontScale,
          }}
        >
          {paginatedPages.map((page) => {
            const { sheet, subPageIdx, globalPageNumber, totalGlobalPages } = page;
            const memoCols = sheet.memoColumns;
            const sliceRows = sheet.rows.slice(page.rowStart, page.rowEnd);
            const showTable =
              sliceRows.length > 0 || page.blankRowCount > 0 || page.showTotalRow;

            return (
              <div
                key={page.key}
                className="official-a4-page official-a4-page--landscape purchase-reg-a4-page bg-white text-slate-900 border border-slate-200 shadow-sm font-nikosh flex flex-col justify-between"
                style={{
                  width: `${A4_LANDSCAPE_W}px`,
                  height: `${A4_LANDSCAPE_H}px`,
                  padding: `${PAGE_PAD_Y}px ${PAGE_PAD_X}px`,
                  boxSizing: 'border-box',
                  overflow: 'hidden',
                }}
              >
                <div className="flex flex-col min-h-0">
                  {renderOfficialPageHeader(sheet, subPageIdx > 0)}

                  {showTable && (
                    <table
                      className={`official-table w-full border-collapse border-[1.5px] border-[#1e3a8a] text-[11px] ${
                        memoCols.length > 6 ? 'official-table--compact' : ''
                      }`}
                      style={{ fontSize: `${(11 * tableFontScale).toFixed(2)}px` }}
                    >
                      {renderTableThead(sheet)}
                      <tbody>
                        {sliceRows.map((row) => {
                          const usedDraftKey = `${sheet.code}::${row.productKey}::used`;
                          const unusedDraftKey = `${sheet.code}::${row.productKey}::unused`;
                          const usedDisplay =
                            draftInputs[usedDraftKey] !== undefined
                              ? draftInputs[usedDraftKey]
                              : formatEditableQtyInput(row.usedQty);
                          const unusedDisplay =
                            draftInputs[unusedDraftKey] !== undefined
                              ? draftInputs[unusedDraftKey]
                              : formatEditableQtyInput(row.unusedQty);

                          return (
                            <tr key={row.productKey} className="hover:bg-slate-50/70">
                              <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold tabular-nums align-middle">
                                {toBnDigits(row.sl)}
                              </td>
                              <td className="border border-[#64748b] px-2 py-1.5 text-left font-semibold text-slate-900 align-middle">
                                <span>{row.productName}</span>
                                {row.unit ? (
                                  <span className="ml-1 text-[10px] font-medium text-slate-500">
                                    ({row.unit})
                                  </span>
                                ) : null}
                              </td>

                              {memoCols.map((col) => {
                                const cell = row.cellsBySlot[col.slotIndex];
                                if (!cell) {
                                  return (
                                    <td
                                      key={col.slotIndex}
                                      className="border border-[#64748b] px-1.5 py-1.5 text-center text-slate-300 align-middle"
                                    />
                                  );
                                }

                                const memoDraftKey = `${sheet.code}::${cell.colKey}::${row.productKey}::memo`;
                                const memoQtyDisplay =
                                  draftInputs[memoDraftKey] !== undefined
                                    ? draftInputs[memoDraftKey]
                                    : formatEditableQtyInput(cell.qty);

                                return (
                                  <td
                                    key={col.slotIndex}
                                    className="border border-[#64748b] px-1.5 py-1 text-center font-bold text-slate-900 tabular-nums align-middle"
                                    title={
                                      cell.amt > 0
                                        ? `টাকা: ${formatInrZeroBn(cell.amt)}${
                                            cell.hasExplicitQty
                                              ? ''
                                              : ' (স্বয়ংক্রিয়/সম্পাদনাযোগ্য সংখ্যা)'
                                          }`
                                        : undefined
                                    }
                                  >
                                    {allowContentEdit && editMemoQtyMode ? (
                                      <>
                                        <input
                                          type="text"
                                          inputMode="decimal"
                                          value={memoQtyDisplay}
                                          onChange={(e) =>
                                            setDraftInputs((prev) => ({
                                              ...prev,
                                              [memoDraftKey]: e.target.value,
                                            }))
                                          }
                                          onBlur={(e) => {
                                            commitMemoCellQtyChange(
                                              sheet,
                                              cell.colKey,
                                              cell.billId,
                                              row.productKey,
                                              e.target.value
                                            );
                                            setDraftInputs((prev) => {
                                              const copy = { ...prev };
                                              delete copy[memoDraftKey];
                                              return copy;
                                            });
                                          }}
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              (e.currentTarget as HTMLInputElement).blur();
                                            }
                                          }}
                                          className="no-print w-14 mx-auto block rounded border border-indigo-300 bg-indigo-50/70 px-1 py-0.5 text-center font-bold text-slate-950 tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500"
                                        />
                                        <span className="hidden print:inline pdf-print-only font-bold tabular-nums">
                                          {formatQtyBn(cell.qty)}
                                        </span>
                                      </>
                                    ) : (
                                      <span>{formatQtyBn(cell.qty)}</span>
                                    )}
                                  </td>
                                );
                              })}

                              {/* সর্বমোট */}
                              <td className="bg-[#f1f6fd] border border-[#64748b] px-1.5 py-1.5 text-center font-extrabold text-[#1e3a8a] tabular-nums align-middle">
                                {formatQtyBn(row.totalQty)}
                              </td>

                              {/* ব্যবহৃত পণ্য (editable) */}
                              <td className="border border-[#64748b] px-1.5 py-1 text-center font-bold text-slate-900 tabular-nums align-middle">
                                {allowContentEdit ? (
                                  <>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      aria-label={`${row.productName} ব্যবহৃত পণ্য`}
                                      value={usedDisplay}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        const en = bnToEnDigits(raw).replace(/[^\d.]/g, '').trim();
                                        const num = en === '' ? 0 : Number(en);
                                        const clamped = Number.isFinite(num)
                                          ? Math.max(0, Math.min(row.totalQty, k2(num)))
                                          : 0;
                                        setDraftInputs((prev) => ({
                                          ...prev,
                                          [usedDraftKey]: raw,
                                          [unusedDraftKey]: formatEditableQtyInput(
                                            Math.max(0, k2(row.totalQty - clamped))
                                          ),
                                        }));
                                      }}
                                      onBlur={(e) => {
                                        commitUsedOrUnusedChange(
                                          sheet,
                                          row.productKey,
                                          row.totalQty,
                                          'used',
                                          e.target.value
                                        );
                                        setDraftInputs((prev) => {
                                          const copy = { ...prev };
                                          delete copy[usedDraftKey];
                                          delete copy[unusedDraftKey];
                                          return copy;
                                        });
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          (e.currentTarget as HTMLInputElement).blur();
                                        }
                                      }}
                                      className="no-print w-14 mx-auto block rounded border border-slate-300 bg-white px-1 py-0.5 text-center font-extrabold text-slate-950 tabular-nums focus:border-[#1e3a8a] focus:outline-none focus:ring-2 focus:ring-[#1e3a8a]/25"
                                    />
                                    <span className="hidden print:inline pdf-print-only font-extrabold tabular-nums">
                                      {formatQtyBn(row.usedQty)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="font-extrabold tabular-nums">
                                    {formatQtyBn(row.usedQty)}
                                  </span>
                                )}
                              </td>

                              {/* অব্যবহৃত পণ্য (bi-directionally editable) */}
                              <td className="bg-[#f0faf4] border border-[#64748b] px-1.5 py-1 text-center font-extrabold text-[#14532d] tabular-nums align-middle">
                                {allowContentEdit ? (
                                  <>
                                    <input
                                      type="text"
                                      inputMode="decimal"
                                      aria-label={`${row.productName} অব্যবহৃত পণ্য`}
                                      value={unusedDisplay}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        const en = bnToEnDigits(raw).replace(/[^\d.]/g, '').trim();
                                        const num = en === '' ? 0 : Number(en);
                                        const clamped = Number.isFinite(num)
                                          ? Math.max(0, Math.min(row.totalQty, k2(num)))
                                          : 0;
                                        setDraftInputs((prev) => ({
                                          ...prev,
                                          [unusedDraftKey]: raw,
                                          [usedDraftKey]: formatEditableQtyInput(
                                            Math.max(0, k2(row.totalQty - clamped))
                                          ),
                                        }));
                                      }}
                                      onBlur={(e) => {
                                        commitUsedOrUnusedChange(
                                          sheet,
                                          row.productKey,
                                          row.totalQty,
                                          'unused',
                                          e.target.value
                                        );
                                        setDraftInputs((prev) => {
                                          const copy = { ...prev };
                                          delete copy[usedDraftKey];
                                          delete copy[unusedDraftKey];
                                          return copy;
                                        });
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          (e.currentTarget as HTMLInputElement).blur();
                                        }
                                      }}
                                      className="no-print w-14 mx-auto block rounded border border-emerald-300 bg-white px-1 py-0.5 text-center font-extrabold text-[#14532d] tabular-nums focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-600/25"
                                    />
                                    <span className="hidden print:inline pdf-print-only font-extrabold tabular-nums">
                                      {formatQtyBn(row.unusedQty)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="font-extrabold tabular-nums">
                                    {formatQtyBn(row.unusedQty)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}

                        {/* Pad empty grid rows matching official PDF register sheet */}
                        {Array.from({ length: page.blankRowCount }, (_, bIdx) => (
                          <tr key={`blank-${bIdx}`}>
                            <td className="border border-[#64748b] px-1.5 py-2.5 text-center text-slate-300">
                              &nbsp;
                            </td>
                            <td className="border border-[#64748b] px-2 py-2.5">&nbsp;</td>
                            {memoCols.map((col) => (
                              <td key={col.slotIndex} className="border border-[#64748b] px-1.5 py-2.5">
                                &nbsp;
                              </td>
                            ))}
                            <td className="bg-[#f1f6fd] border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                            <td className="border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                            <td className="bg-[#f0faf4] border border-[#64748b] px-1.5 py-2.5">&nbsp;</td>
                          </tr>
                        ))}

                        {page.showTotalRow && renderTotalsRow(sheet)}
                      </tbody>
                    </table>
                  )}

                  {page.showSignFooter && renderSignatoryBlock()}
                </div>

                {renderBottomPageFooter(sheet, globalPageNumber, totalGlobalPages)}
              </div>
            );
          })}
        </div>
      </ReportZoomFrame>
    </div>
  );
};
