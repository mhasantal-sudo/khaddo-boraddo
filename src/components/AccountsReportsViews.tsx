import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  AlertCircle,
  Download,
  Edit3,
  FileSpreadsheet,
  Plus,
  Printer,
  Save,
  Sprout,
  Trash2,
  UserPlus,
  Wheat,
  X,
} from 'lucide-react';
import {
  DEFAULT_LSD_RECEIPT_SECTORS,
  type AccountsKhaEntry,
  type AccountsMexpApprovedBill,
  type AccountsMexpMonth,
  type AccountsMexpRow,
  type AccountsPayMasterEntry,
  type AccountsProcurementRates,
  type AccountsReg1Row,
  type AccountsSalaryRow,
  type AllocationDatabase,
  type OfficerProfileSettings,
} from '../types/allocation';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import { useUnsignedReport } from '../shared/unsignedReportContext';
import {
  ACCOUNTS_MONTHS,
  MXL_GROUPS,
  SAL_CODES,
  SURRENDER_GROUP_LABELS,
  accNum,
  blankSalaryRow,
  buildKhaMap,
  buildNotesPrefixMap,
  computeDemandSchedule,
  computeMexpState,
  computeReg1Running,
  computeReg2Totals,
  computeReimbursementValues,
  currentMxMonth,
  detectSeasonFromKhamar,
  ensureAccountsData,
  formatEditableMoneyStr,
  formatInrBn,
  formatInrPlainBn,
  formatInrZeroBn,
  formatMtfBn,
  fyPrev,
  fyShort,
  getLsdProcurementByFyAndMonth,
  getProcurementRatesForFy,
  k2,
  khaSectorList,
  listLsdProcurementByOtherFys,
  mxYear,
  salaryRowTotal,
  sortReg1RowsFifo,
} from '../shared/accountsEngine';
import { normLsdCommodity } from '../shared/lsdEngine';
import {
  bnToEnDigits,
  formatBnDate,
  normalizeAccountsDateStr,
  toBnDigits,
  toHtmlDateInputValue,
  triggerDatePicker,
} from '../shared/bnUtils';
import { triggerBlobDownload, triggerSafePrint } from '../shared/downloadUtils';

type ActionResult = { ok: boolean; message?: string; error?: string };

/* Common Header + Signatory + Print Bar helpers */
function AccountsOfficialHeader({
  office,
  officeId,
  fy,
  fyCustom,
  title,
  officer,
}: {
  office: string;
  officeId: string;
  fy: string;
  fyCustom?: string;
  title: React.ReactNode;
  officer?: OfficerProfileSettings;
}) {
  return (
    <div data-pdf-role="report-header">
      <OfficialDualLogoHeader officer={officer} mode="report" className="mb-3">
        <div className="text-center leading-relaxed">
          <div className="text-xs sm:text-sm">অফিসের নামঃ {office}</div>
          <div className="text-xs sm:text-sm">অফিস আইডি নং-{toBnDigits(officeId || '------')}</div>
          <div className="text-xs sm:text-sm">অর্থবছরঃ {toBnDigits(fyCustom || fy)}</div>
          <div className="text-sm sm:text-base font-bold mt-1">{title}</div>
        </div>
      </OfficialDualLogoHeader>
    </div>
  );
}

function AccountsSignBlock({
  signName,
  signDesig,
  signPlace,
  className = 'mt-8 text-right text-xs leading-relaxed',
}: {
  signName: string;
  signDesig: string;
  signPlace: string;
  className?: string;
}) {
  const isUnsigned = useUnsignedReport();
  if (isUnsigned) return null;
  return (
    <div data-pdf-role="sign-footer" className={className}>
      <div className="font-bold">{signName}</div>
      <div>{signDesig}</div>
      <div>{signPlace}</div>
    </div>
  );
}

export function useAccountsSheetPdf(
  defaultName: string,
  onNotify?: (ok: boolean, text: string) => void,
  officer?: OfficerProfileSettings,
  customFontPx?: { outsidePx: number; tablePx: number },
  contHeaderTitle?: string
) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const downloadPdf = async (landscape = true, fitOnePage = false) => {
    const el = sheetRef.current;
    if (!el) return;
    setIsGenerating(true);
    const markerAttr = 'data-accounts-pdf-target';
    const sandboxAttr = 'data-accounts-pdf-sandbox';
    el.setAttribute(markerAttr, '1');
    const reportScale = Math.min(1.45, Math.max(0.7, Number(officer?.reportFontScale ?? 100) / 100));
    const tableScale = Math.min(1.45, Math.max(0.7, Number(officer?.tableFontScale ?? 100) / 100));
    const fitTablePx = ((landscape ? 9.5 : 10) * tableScale).toFixed(2);
    const normalTablePx = (11.5 * tableScale).toFixed(2);
    const compactTablePx = (10.5 * tableScale).toFixed(2);

    let sandbox: HTMLDivElement | null = null;
    let sharedStyleEl: HTMLStyleElement | null = null;

    try {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;

      const targetW = landscape ? 1123 : 794;
      const pageW = landscape ? 297 : 210;
      const pageH = landscape ? 210 : 297;
      const margin = fitOnePage ? 6 : 8;
      const usableW = pageW - margin * 2;
      const usableH = pageH - margin * 2;
      const pageBoxH = Math.floor((targetW * usableH) / usableW);
      const padY = customFontPx ? 12 : fitOnePage ? 14 : 16;
      const padX = customFontPx ? 16 : fitOnePage ? 18 : 20;

      const makeFitCss = (scopeSelector: string, bal: number) => {
        const outBase = (landscape ? 11.2 : 11.6) * reportScale * bal;
        const tblBase = (landscape ? 10.6 : 11.0) * tableScale * bal;
        const logoPx = Math.max(24, Math.round((Number(officer?.logoSizePx ?? 54) || 54) * bal));
        const pY = (3.4 * bal).toFixed(2);
        const pX = (4.2 * bal).toFixed(2);
        const lh = (1.16 + 0.2 * bal).toFixed(2);
        const mLg = Math.round(16 * bal);
        const mMd = Math.round(10 * bal);
        const mSm = Math.round(6 * bal);
        return `
          ${scopeSelector} * { box-sizing: border-box; }
          ${scopeSelector},
          ${scopeSelector} .text-xs,
          ${scopeSelector} p,
          ${scopeSelector} div,
          ${scopeSelector} span,
          ${scopeSelector} input {
            font-size: ${outBase.toFixed(2)}px !important;
            line-height: ${lh} !important;
          }
          ${scopeSelector} .text-sm {
            font-size: ${(outBase * 1.14).toFixed(2)}px !important;
            line-height: ${lh} !important;
          }
          ${scopeSelector} .text-base {
            font-size: ${(outBase * 1.28).toFixed(2)}px !important;
            line-height: ${lh} !important;
          }
          ${scopeSelector} img[alt="বাম লোগো"],
          ${scopeSelector} img[alt="ডান লোগো"] {
            max-width: ${logoPx}px !important;
            max-height: ${logoPx}px !important;
          }
          ${scopeSelector} .mb-1\.5 { margin-bottom: ${mSm}px !important; }
          ${scopeSelector} .mb-2,
          ${scopeSelector} .mb-3 { margin-bottom: ${mMd}px !important; }
          ${scopeSelector} .mt-5,
          ${scopeSelector} .mt-8 { margin-top: ${mLg}px !important; }
          ${scopeSelector} table.official-table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; }
          ${scopeSelector} table.official-table,
          ${scopeSelector} table.official-table th,
          ${scopeSelector} table.official-table td,
          ${scopeSelector} table.official-table th *,
          ${scopeSelector} table.official-table td * {
            font-size: ${tblBase.toFixed(2)}px !important;
          }
          ${scopeSelector} table.official-table th,
          ${scopeSelector} table.official-table td {
            padding: ${pY}px ${pX}px !important;
            line-height: ${lh} !important;
          }
          ${scopeSelector} .no-print { display: none !important; }
          ${scopeSelector} .pdf-print-only { display: inline !important; }
        `;
      };

      let activeFitBal = 1;
      const buildPdfCssText = (scopeSelector: string) =>
        customFontPx
          ? `
            ${scopeSelector} * { box-sizing: border-box; }
            ${scopeSelector},
            ${scopeSelector} .text-xs,
            ${scopeSelector} .text-sm,
            ${scopeSelector} .text-base,
            ${scopeSelector} p,
            ${scopeSelector} div,
            ${scopeSelector} span,
            ${scopeSelector} input {
              font-size: ${customFontPx.outsidePx}px !important;
            }
            ${scopeSelector} table.official-table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; }
            ${scopeSelector} table.official-table,
            ${scopeSelector} table.official-table th,
            ${scopeSelector} table.official-table td,
            ${scopeSelector} table.official-table th *,
            ${scopeSelector} table.official-table td * {
              font-size: ${customFontPx.tablePx}px !important;
            }
            ${scopeSelector} table.official-table th,
            ${scopeSelector} table.official-table td {
              padding: 2.2px 4px !important;
              line-height: 1.22 !important;
            }
            ${scopeSelector} .no-print { display: none !important; }
            ${scopeSelector} .pdf-print-only { display: inline !important; }
          `
          : fitOnePage
          ? makeFitCss(scopeSelector, activeFitBal)
          : `
            ${scopeSelector} * { box-sizing: border-box; }
            ${scopeSelector} table.official-table { width: 100% !important; max-width: 100% !important; border-collapse: collapse !important; }
            ${scopeSelector} table.official-table th,
            ${scopeSelector} table.official-table td {
              font-size: ${normalTablePx}px !important;
            }
            ${scopeSelector} table.official-table--compact th,
            ${scopeSelector} table.official-table--compact td {
              font-size: ${compactTablePx}px !important;
            }
            ${scopeSelector} .no-print { display: none !important; }
            ${scopeSelector} .pdf-print-only { display: inline !important; }
          `;

      // Offscreen sandbox at exact targetW to measure true heights before building discrete A4 pages
      sandbox = document.createElement('div');
      sandbox.setAttribute(sandboxAttr, '1');
      sandbox.style.cssText = `
        position: fixed;
        left: -99999px;
        top: 0;
        width: ${targetW}px;
        background: #ffffff;
        z-index: -1;
        pointer-events: none;
        visibility: visible;
      `;
      sandbox.style.setProperty('--report-font-scale', String(reportScale));
      sandbox.style.setProperty('--table-font-scale', String(tableScale));
      if (customFontPx) {
        sandbox.style.setProperty('--mexp-outside-font', `${customFontPx.outsidePx}px`);
        sandbox.style.setProperty('--mexp-table-font', `${customFontPx.tablePx}px`);
        sandbox.style.fontSize = `${customFontPx.outsidePx}px`;
      }

      sharedStyleEl = document.createElement('style');
      sharedStyleEl.textContent = buildPdfCssText(`[${sandboxAttr}="1"]`);
      document.head.appendChild(sharedStyleEl);
      document.body.appendChild(sandbox);

      const measureClone = el.cloneNode(true) as HTMLElement;
      measureClone.style.width = `${targetW}px`;
      measureClone.style.minWidth = `${targetW}px`;
      measureClone.style.maxWidth = `${targetW}px`;
      measureClone.style.border = 'none';
      measureClone.style.borderRadius = '0';
      measureClone.style.boxShadow = 'none';
      measureClone.style.margin = '0';
      measureClone.style.overflow = 'visible';
      measureClone.style.background = '#ffffff';
      measureClone.style.padding = `${padY}px ${padX}px`;
      sandbox.appendChild(measureClone);

      const imgs = Array.from(measureClone.querySelectorAll('img'));
      if (imgs.length > 0) {
        await Promise.all(
          imgs.map((im) =>
            im.complete
              ? Promise.resolve()
              : new Promise<void>((res) => {
                  im.onload = () => res();
                  im.onerror = () => res();
                })
          )
        );
      }

      let totalNaturalH = Math.ceil(measureClone.getBoundingClientRect().height);
      if (fitOnePage && !customFontPx && totalNaturalH > pageBoxH - 8) {
        for (let iter = 0; iter < 4 && totalNaturalH > pageBoxH - 8 && activeFitBal > 0.58; iter++) {
          const factor = Math.max(0.75, Math.min(0.96, Math.sqrt((pageBoxH - 8) / totalNaturalH)));
          activeFitBal = Math.max(0.58, Math.floor(activeFitBal * factor * 1000) / 1000);
          sharedStyleEl.textContent = buildPdfCssText(`[${sandboxAttr}="1"]`);
          totalNaturalH = Math.ceil(measureClone.getBoundingClientRect().height);
        }
      }
      const isUserEnlargedCustom =
        Boolean(customFontPx) &&
        (customFontPx!.outsidePx > 12.2 || customFontPx!.tablePx > 12.2);
      const fitsSinglePage =
        totalNaturalH <= pageBoxH - 8 ||
        (fitOnePage && (!isUserEnlargedCustom || totalNaturalH <= pageBoxH * 1.04));

      const pdf = new jsPDF({
        unit: 'mm',
        format: 'a4',
        orientation: landscape ? 'landscape' : 'portrait',
        compress: true,
      });

      const captureSinglePageFallback = async () => {
        const cv = await html2canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          width: targetW,
          windowWidth: targetW,
          scrollX: 0,
          scrollY: 0,
          onclone: (clonedDoc) => {
            const clonedEl = clonedDoc.querySelector(`[${markerAttr}="1"]`) as HTMLElement | null;
            if (!clonedEl) return;

            clonedDoc.documentElement.style.setProperty('--report-font-scale', String(reportScale));
            clonedDoc.documentElement.style.setProperty('--table-font-scale', String(tableScale));
            clonedDoc.documentElement.style.width = `${targetW}px`;
            clonedDoc.documentElement.style.minWidth = `${targetW}px`;
            clonedDoc.documentElement.style.margin = '0';
            clonedDoc.documentElement.style.padding = '0';
            clonedDoc.documentElement.style.overflow = 'visible';

            clonedDoc.body.style.width = `${targetW}px`;
            clonedDoc.body.style.minWidth = `${targetW}px`;
            clonedDoc.body.style.margin = '0';
            clonedDoc.body.style.padding = '0';
            clonedDoc.body.style.overflow = 'visible';
            clonedDoc.body.style.background = '#ffffff';

            clonedDoc.body.replaceChildren(clonedEl);

            clonedEl.style.width = `${targetW}px`;
            clonedEl.style.minWidth = `${targetW}px`;
            clonedEl.style.maxWidth = `${targetW}px`;
            clonedEl.style.boxSizing = 'border-box';
            clonedEl.style.overflow = 'visible';
            clonedEl.style.border = 'none';
            clonedEl.style.borderRadius = '0';
            clonedEl.style.boxShadow = 'none';
            clonedEl.style.margin = '0';
            clonedEl.style.background = '#ffffff';
            clonedEl.style.padding = `${padY}px ${padX}px`;

            if (customFontPx) {
              clonedEl.style.setProperty('--mexp-outside-font', `${customFontPx.outsidePx}px`);
              clonedEl.style.setProperty('--mexp-table-font', `${customFontPx.tablePx}px`);
              clonedEl.style.fontSize = `${customFontPx.outsidePx}px`;
            }

            const styleTag = clonedDoc.createElement('style');
            styleTag.textContent = buildPdfCssText(`[${markerAttr}="1"]`);
            clonedDoc.head.appendChild(styleTag);
          },
        });
        const dataUrl = cv.toDataURL('image/jpeg', 0.96);
        const imgH = (usableW * cv.height) / cv.width;
        if (imgH <= usableH) {
          pdf.addImage(dataUrl, 'JPEG', margin, margin, usableW, imgH);
        } else if (fitOnePage) {
          const ratio = Math.min(usableW / cv.width, usableH / cv.height);
          const drawW = cv.width * ratio;
          const drawH = cv.height * ratio;
          const offsetX = margin + (usableW - drawW) / 2;
          pdf.addImage(dataUrl, 'JPEG', offsetX, margin, drawW, drawH);
        } else {
          // Safe cropped slice fallback for non-table long documents
          const slicePxH = Math.floor((cv.width * usableH) / usableW);
          let srcY = 0;
          let pageIdx = 0;
          while (srcY < cv.height) {
            const takeH = Math.min(slicePxH, cv.height - srcY);
            const sliceCanvas = document.createElement('canvas');
            sliceCanvas.width = cv.width;
            sliceCanvas.height = takeH;
            const ctx = sliceCanvas.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
              ctx.drawImage(cv, 0, srcY, cv.width, takeH, 0, 0, cv.width, takeH);
            }
            if (pageIdx > 0) pdf.addPage();
            const drawH = (usableW * takeH) / cv.width;
            pdf.addImage(sliceCanvas.toDataURL('image/jpeg', 0.96), 'JPEG', margin, margin, usableW, drawH);
            srcY += takeH;
            pageIdx++;
          }
        }
      };

      const sectorListEl = measureClone.querySelector('[data-pdf-role="sector-list"]') as HTMLElement | null;
      const singleTableEl = !sectorListEl
        ? (measureClone.querySelector('[data-pdf-role="single-table"]') as HTMLTableElement | null) ||
          (measureClone.querySelector('table.official-table') as HTMLTableElement | null)
        : null;

      if (fitsSinglePage || (!sectorListEl && !singleTableEl)) {
        await captureSinglePageFallback();
      } else {
        const footerStripH = 26;
        const bodyMaxH = pageBoxH - padY * 2 - footerStripH - 16;

        const outerHeight = (node: HTMLElement | null, extra = 0): number => {
          if (!node) return 0;
          const cs = window.getComputedStyle(node);
          const mt = parseFloat(cs.marginTop || '0') || 0;
          const mb = parseFloat(cs.marginBottom || '0') || 0;
          return Math.ceil(node.getBoundingClientRect().height + mt + mb + extra);
        };

        const createContHeader = (): HTMLElement => {
          const bar = document.createElement('div');
          bar.style.cssText =
            'border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-bottom: 8px; display: flex; justify-content: space-between; align-items: center; font-size: 11px; font-weight: 700; color: #1e293b;';
          const leftSpan = document.createElement('span');
          leftSpan.textContent = contHeaderTitle || defaultName;
          const rightSpan = document.createElement('span');
          rightSpan.textContent = 'চলমান পাতা';
          rightSpan.style.fontWeight = '600';
          rightSpan.style.color = '#64748b';
          bar.appendChild(leftSpan);
          bar.appendChild(rightSpan);
          return bar;
        };

        // Measure exact continuation header height in sandbox
        const tempCont = createContHeader();
        sandbox.appendChild(tempCont);
        const contHeaderH = outerHeight(tempCont, 4);
        tempCont.remove();

        const measureTableMetrics = (tbl: HTMLTableElement) => {
          const thead = tbl.querySelector('thead');
          const tbody = tbl.querySelector('tbody');
          const theadH = thead ? Math.ceil(thead.getBoundingClientRect().height) : 0;
          const rows = tbody
            ? (Array.from(tbody.children).filter((ch) => ch.tagName === 'TR') as HTMLTableRowElement[])
            : [];
          const rowHeights = rows.map((r) => Math.ceil(r.getBoundingClientRect().height));
          const firstTr = tbl.querySelector('thead > tr');
          const hasColSpan = firstTr
            ? Array.from(firstTr.children).some((c) => Number(c.getAttribute('colspan') || 1) > 1)
            : true;
          const colWidths =
            !hasColSpan && firstTr
              ? Array.from(firstTr.children).map((c) => Math.round(c.getBoundingClientRect().width * 10) / 10)
              : [];
          return { thead, tbody, theadH, rows, rowHeights, colWidths, hasColSpan };
        };

        const buildSlicedTable = (
          srcTable: HTMLTableElement,
          metrics: ReturnType<typeof measureTableMetrics>,
          rowStart: number,
          rowEnd: number
        ): HTMLTableElement => {
          const cloneTbl = srcTable.cloneNode(false) as HTMLTableElement;
          cloneTbl.style.width = '100%';
          cloneTbl.style.maxWidth = '100%';
          if (!metrics.hasColSpan && metrics.colWidths.length > 0) {
            cloneTbl.style.tableLayout = 'fixed';
            const cg = document.createElement('colgroup');
            for (const w of metrics.colWidths) {
              const col = document.createElement('col');
              col.style.width = `${w}px`;
              cg.appendChild(col);
            }
            cloneTbl.appendChild(cg);
          }
          if (metrics.thead) {
            cloneTbl.appendChild(metrics.thead.cloneNode(true));
          }
          const newBody = document.createElement('tbody');
          if (metrics.tbody) newBody.className = metrics.tbody.className;
          for (let i = rowStart; i < rowEnd; i++) {
            newBody.appendChild(metrics.rows[i].cloneNode(true));
          }
          cloneTbl.appendChild(newBody);
          return cloneTbl;
        };

        const buildPageContainer = (
          bodyContent: HTMLElement[],
          pageNum: number,
          totalPages: number
        ): HTMLElement => {
          const box = document.createElement('div');
          box.className = el.classList.contains('official-report-sheet--mexp')
            ? 'official-report-sheet official-report-sheet--mexp'
            : 'official-report-sheet';
          box.setAttribute(sandboxAttr, '1');
          box.style.cssText = `
            width: ${targetW}px;
            height: ${pageBoxH}px;
            padding: ${padY}px ${padX}px;
            background: #ffffff;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
            overflow: hidden;
            box-sizing: border-box;
          `;
          box.style.setProperty('--report-font-scale', String(reportScale));
          box.style.setProperty('--table-font-scale', String(tableScale));
          if (customFontPx) {
            box.style.setProperty('--mexp-outside-font', `${customFontPx.outsidePx}px`);
            box.style.setProperty('--mexp-table-font', `${customFontPx.tablePx}px`);
            box.style.fontSize = `${customFontPx.outsidePx}px`;
          }

          const mainWrap = document.createElement('div');
          mainWrap.style.cssText =
            'flex: 1 1 auto; overflow: hidden; min-height: 0; padding-bottom: 8px; box-sizing: border-box;';
          for (const node of bodyContent) {
            mainWrap.appendChild(node);
          }
          box.appendChild(mainWrap);

          const footer = document.createElement('div');
          footer.style.cssText = `
            flex: 0 0 auto;
            height: ${footerStripH}px;
            border-top: 1px solid #cbd5e1;
            padding-top: 4px;
            display: flex;
            justify-content: space-between;
            align-items: center;
            font-size: 10px;
            color: #475569;
            background: #ffffff;
          `;
          const fLeft = document.createElement('span');
          fLeft.textContent = contHeaderTitle || defaultName;
          const fRight = document.createElement('span');
          fRight.textContent = `পৃষ্ঠা ${toBnDigits(pageNum)} / ${toBnDigits(totalPages)}`;
          fRight.style.fontWeight = '700';
          footer.appendChild(fLeft);
          footer.appendChild(fRight);
          box.appendChild(footer);
          return box;
        };

        const reportHeaderEl = measureClone.querySelector('[data-pdf-role="report-header"]') as HTMLElement | null;
        const signFooterEl = measureClone.querySelector('[data-pdf-role="sign-footer"]') as HTMLElement | null;
        const signH = signFooterEl ? outerHeight(signFooterEl, 16) : 0;

        const pageNodes: HTMLElement[] = [];

        if (sectorListEl) {
          const headerH = reportHeaderEl ? outerHeight(reportHeaderEl, 8) : 0;
          const blockEls = Array.from(
            sectorListEl.querySelectorAll('[data-pdf-role="sector-block"]')
          ) as HTMLElement[];

          const parsedBlocks = blockEls
            .map((blk) => {
              const titleEl = blk.querySelector('[data-pdf-role="sector-title"]') as HTMLElement | null;
              const tblEl = blk.querySelector('table.official-table') as HTMLTableElement | null;
              if (!tblEl) return null;
              const titleH = titleEl ? outerHeight(titleEl, 6) : 0;
              const metrics = measureTableMetrics(tblEl);
              const rowsSumH = metrics.rowHeights.reduce((acc, h) => acc + h, 0);
              return { titleEl, tblEl, titleH, metrics, rowsSumH };
            })
            .filter((x): x is NonNullable<typeof x> => x !== null);

          interface SectorSlicePlan {
            secIdx: number;
            rowStart: number;
            rowEnd: number;
            isCont: boolean;
          }
          interface Reg2PagePlan {
            isFirst: boolean;
            slices: SectorSlicePlan[];
            usedH: number;
            includeSign: boolean;
          }

          const plans: Reg2PagePlan[] = [
            { isFirst: true, slices: [], usedH: headerH, includeSign: false },
          ];
          const curPlan = () => plans[plans.length - 1];
          const openNewPlan = () => {
            plans.push({ isFirst: false, slices: [], usedH: contHeaderH, includeSign: false });
          };

          parsedBlocks.forEach((blk, secIdx) => {
            const fullSecH = blk.titleH + blk.metrics.theadH + blk.rowsSumH + 4;
            const freshMaxBody = bodyMaxH - contHeaderH;

            // Keep short/normal sector blocks together without breaking mid-table
            if (fullSecH <= freshMaxBody) {
              const p = curPlan();
              const gap = p.slices.length > 0 ? 14 : 0;
              if (p.slices.length > 0 && p.usedH + gap + fullSecH > bodyMaxH) {
                openNewPlan();
              }
              const target = curPlan();
              const gap2 = target.slices.length > 0 ? 14 : 0;
              target.slices.push({
                secIdx,
                rowStart: 0,
                rowEnd: blk.metrics.rows.length,
                isCont: false,
              });
              target.usedH += gap2 + fullSecH;
              return;
            }

            // Sector taller than a single page -> split cleanly across <tr> boundaries ONLY
            let cursor = 0;
            const totalRows = blk.metrics.rows.length;
            while (cursor < totalRows) {
              const p = curPlan();
              const gap = p.slices.length > 0 ? 14 : 0;
              const minRowsNeed =
                blk.metrics.rowHeights[cursor] +
                (cursor + 1 < totalRows ? blk.metrics.rowHeights[cursor + 1] : 0);
              const minStartH = blk.titleH + blk.metrics.theadH + minRowsNeed + 4;
              if (p.slices.length > 0 && p.usedH + gap + minStartH > bodyMaxH) {
                openNewPlan();
              }

              const target = curPlan();
              const gapNow = target.slices.length > 0 ? 14 : 0;
              target.usedH += gapNow + blk.titleH + blk.metrics.theadH + 4;

              const sliceStart = cursor;
              while (cursor < totalRows && target.usedH + blk.metrics.rowHeights[cursor] <= bodyMaxH) {
                target.usedH += blk.metrics.rowHeights[cursor];
                cursor++;
              }
              if (cursor === sliceStart) {
                target.usedH += blk.metrics.rowHeights[cursor];
                cursor++;
              }
              // Avoid stranding only the final "সর্বমোট" row alone on the next page
              if (cursor === totalRows - 1 && cursor - sliceStart >= 2) {
                cursor--;
                target.usedH -= blk.metrics.rowHeights[cursor];
              }
              target.slices.push({
                secIdx,
                rowStart: sliceStart,
                rowEnd: cursor,
                isCont: sliceStart > 0,
              });

              if (cursor < totalRows) {
                openNewPlan();
              }
            }
          });

          if (signFooterEl) {
            const lastP = curPlan();
            if (lastP.usedH + signH <= bodyMaxH) {
              lastP.includeSign = true;
            } else {
              const lastSlice = lastP.slices[lastP.slices.length - 1];
              const lastBlk = lastSlice ? parsedBlocks[lastSlice.secIdx] : undefined;
              const lastSliceH =
                lastSlice && lastBlk
                  ? lastBlk.titleH +
                    lastBlk.metrics.theadH +
                    lastBlk.metrics.rowHeights
                      .slice(lastSlice.rowStart, lastSlice.rowEnd)
                      .reduce((a, b) => a + b, 0) +
                    4
                  : bodyMaxH;
              if (lastP.slices.length > 1 && contHeaderH + lastSliceH + signH <= bodyMaxH) {
                const moved = lastP.slices.pop()!;
                openNewPlan();
                const np = curPlan();
                np.slices.push(moved);
                np.includeSign = true;
              } else {
                openNewPlan();
                curPlan().includeSign = true;
              }
            }
          }

          const buildReg2Page = (plan: Reg2PagePlan, pNum: number, totP: number) => {
            const nodes: HTMLElement[] = [];
            if (plan.isFirst && reportHeaderEl) {
              nodes.push(reportHeaderEl.cloneNode(true) as HTMLElement);
            } else if (!plan.isFirst) {
              nodes.push(createContHeader());
            }

            plan.slices.forEach((sl, slIdx) => {
              const blk = parsedBlocks[sl.secIdx];
              const wrap = document.createElement('div');
              if (slIdx > 0) wrap.style.marginTop = '12px';
              if (blk.titleEl) {
                const tClone = blk.titleEl.cloneNode(true) as HTMLElement;
                if (sl.isCont) {
                  tClone.textContent = `${tClone.textContent || ''} (চলমান)`;
                }
                wrap.appendChild(tClone);
              }
              wrap.appendChild(buildSlicedTable(blk.tblEl, blk.metrics, sl.rowStart, sl.rowEnd));
              nodes.push(wrap);
            });

            if (plan.includeSign && signFooterEl) {
              const sClone = signFooterEl.cloneNode(true) as HTMLElement;
              sClone.style.marginTop = '14px';
              nodes.push(sClone);
            }

            return buildPageContainer(nodes, pNum, totP);
          };

          // Sandbox DOM overflow guard: never allow any table/signature to enter footer strip
          let reg2Guard = 0;
          while (reg2Guard < 16) {
            reg2Guard++;
            let hadOverflow = false;
            for (let pi = 0; pi < plans.length; pi++) {
              const testEl = buildReg2Page(plans[pi], pi + 1, plans.length);
              sandbox!.appendChild(testEl);
              const mainWrap = testEl.firstElementChild as HTMLElement | null;
              const overflowed = Boolean(
                mainWrap && mainWrap.scrollHeight > mainWrap.clientHeight + 1
              );
              testEl.remove();
              if (!overflowed) continue;

              hadOverflow = true;
              const p = plans[pi];
              if (p.includeSign && p.slices.length > 0) {
                p.includeSign = false;
                plans.splice(pi + 1, 0, {
                  isFirst: false,
                  slices: [],
                  usedH: contHeaderH + signH,
                  includeSign: true,
                });
                break;
              }
              if (p.slices.length > 1) {
                const moved = p.slices.pop()!;
                const nextP = plans[pi + 1];
                if (nextP && !nextP.isFirst) {
                  nextP.slices.unshift(moved);
                } else {
                  plans.splice(pi + 1, 0, {
                    isFirst: false,
                    slices: [moved],
                    usedH: contHeaderH,
                    includeSign: false,
                  });
                }
                break;
              }
              if (p.slices.length === 1 && p.slices[0].rowEnd - p.slices[0].rowStart > 1) {
                const sl = p.slices[0];
                const newEnd = sl.rowEnd - 1;
                const movedSlice: SectorSlicePlan = {
                  secIdx: sl.secIdx,
                  rowStart: newEnd,
                  rowEnd: sl.rowEnd,
                  isCont: true,
                };
                sl.rowEnd = newEnd;
                const nextP = plans[pi + 1];
                if (
                  nextP &&
                  !nextP.isFirst &&
                  nextP.slices[0] &&
                  nextP.slices[0].secIdx === sl.secIdx &&
                  nextP.slices[0].rowStart === movedSlice.rowEnd
                ) {
                  nextP.slices[0].rowStart = movedSlice.rowStart;
                  nextP.slices[0].isCont = true;
                } else {
                  plans.splice(pi + 1, 0, {
                    isFirst: false,
                    slices: [movedSlice],
                    usedH: contHeaderH,
                    includeSign: false,
                  });
                }
                break;
              }
            }
            if (!hadOverflow) break;
          }

          const totalPages = plans.length;
          plans.forEach((plan, pIdx) => {
            const pageEl = buildReg2Page(plan, pIdx + 1, totalPages);
            sandbox!.appendChild(pageEl);
            pageNodes.push(pageEl);
          });
        } else if (singleTableEl) {
          // Single-table sheet (e.g. Register-1, Chak-Ka, Demand, Kha, MEXP)
          const children = Array.from(measureClone.children) as HTMLElement[];
          const tblTopIdx = children.findIndex((c) => c === singleTableEl || c.contains(singleTableEl));
          const preEls = tblTopIdx > 0 ? children.slice(0, tblTopIdx) : [];
          const postEls = tblTopIdx >= 0 ? children.slice(tblTopIdx + 1) : [];

          const preH = preEls.reduce((acc, elNode) => acc + outerHeight(elNode, 8), 0);
          const postH = postEls.reduce((acc, elNode) => acc + outerHeight(elNode, 14), 0);
          const metrics = measureTableMetrics(singleTableEl);
          const totalRows = metrics.rows.length;

          interface SinglePagePlan {
            isFirst: boolean;
            rowStart: number;
            rowEnd: number;
            usedH: number;
            includePost: boolean;
          }

          const plans: SinglePagePlan[] = [];
          let cursor = 0;
          if (totalRows === 0) {
            plans.push({
              isFirst: true,
              rowStart: 0,
              rowEnd: 0,
              usedH: preH + metrics.theadH,
              includePost: true,
            });
          } else {
            while (cursor < totalRows) {
              const isFirst = plans.length === 0;
              let usedH = (isFirst ? preH : contHeaderH) + metrics.theadH + 8;
              const sliceStart = cursor;
              while (cursor < totalRows && usedH + metrics.rowHeights[cursor] <= bodyMaxH) {
                usedH += metrics.rowHeights[cursor];
                cursor++;
              }
              if (cursor === sliceStart) {
                usedH += metrics.rowHeights[cursor];
                cursor++;
              }
              if (cursor === totalRows - 1 && cursor - sliceStart >= 2) {
                cursor--;
                usedH -= metrics.rowHeights[cursor];
              }
              plans.push({
                isFirst,
                rowStart: sliceStart,
                rowEnd: cursor,
                usedH,
                includePost: false,
              });
            }

            if (postEls.length > 0) {
              const lastP = plans[plans.length - 1];
              if (lastP.usedH + postH <= bodyMaxH) {
                lastP.includePost = true;
              } else {
                const splitPoint = lastP.rowEnd - 2;
                const movedRowsH =
                  lastP.rowEnd - lastP.rowStart >= 3
                    ? metrics.rowHeights
                        .slice(splitPoint, lastP.rowEnd)
                        .reduce((a, b) => a + b, 0)
                    : 0;
                if (
                  lastP.rowEnd - lastP.rowStart >= 3 &&
                  contHeaderH + metrics.theadH + movedRowsH + postH + 8 <= bodyMaxH
                ) {
                  // Move last 2 rows (e.g. last entry + সর্বমোট) onto final page with signature
                  const movedEnd = lastP.rowEnd;
                  lastP.rowEnd = splitPoint;
                  plans.push({
                    isFirst: false,
                    rowStart: splitPoint,
                    rowEnd: movedEnd,
                    usedH: contHeaderH + metrics.theadH + movedRowsH + postH + 8,
                    includePost: true,
                  });
                } else {
                  plans.push({
                    isFirst: false,
                    rowStart: totalRows,
                    rowEnd: totalRows,
                    usedH: contHeaderH + postH,
                    includePost: true,
                  });
                }
              }
            }
          }

          const buildSinglePage = (plan: SinglePagePlan, pNum: number, totP: number) => {
            const nodes: HTMLElement[] = [];
            if (plan.isFirst) {
              preEls.forEach((pe) => {
                const c = pe.cloneNode(true) as HTMLElement;
                c.style.marginBottom = '8px';
                nodes.push(c);
              });
            } else {
              nodes.push(createContHeader());
            }

            if (plan.rowEnd > plan.rowStart || (plan.rowStart === 0 && totalRows === 0)) {
              nodes.push(buildSlicedTable(singleTableEl, metrics, plan.rowStart, plan.rowEnd));
            }

            if (plan.includePost) {
              postEls.forEach((po) => {
                const c = po.cloneNode(true) as HTMLElement;
                c.style.marginTop = '14px';
                nodes.push(c);
              });
            }

            return buildPageContainer(nodes, pNum, totP);
          };

          // Sandbox DOM overflow guard: never allow any table/signature to enter footer strip
          let singleGuard = 0;
          while (singleGuard < 16) {
            singleGuard++;
            let hadOverflow = false;
            for (let pi = 0; pi < plans.length; pi++) {
              const testEl = buildSinglePage(plans[pi], pi + 1, plans.length);
              sandbox!.appendChild(testEl);
              const mainWrap = testEl.firstElementChild as HTMLElement | null;
              const overflowed = Boolean(
                mainWrap && mainWrap.scrollHeight > mainWrap.clientHeight + 1
              );
              testEl.remove();
              if (!overflowed) continue;

              hadOverflow = true;
              const p = plans[pi];
              if (p.includePost && p.rowEnd > p.rowStart) {
                p.includePost = false;
                plans.splice(pi + 1, 0, {
                  isFirst: false,
                  rowStart: totalRows,
                  rowEnd: totalRows,
                  usedH: contHeaderH + postH,
                  includePost: true,
                });
                break;
              }
              if (p.rowEnd - p.rowStart > 1) {
                const movedStart = p.rowEnd - 1;
                const oldEnd = p.rowEnd;
                p.rowEnd = movedStart;
                const nextP = plans[pi + 1];
                if (nextP && !nextP.isFirst && nextP.rowStart === oldEnd) {
                  nextP.rowStart = movedStart;
                } else {
                  plans.splice(pi + 1, 0, {
                    isFirst: false,
                    rowStart: movedStart,
                    rowEnd: oldEnd,
                    usedH: contHeaderH + metrics.theadH,
                    includePost: false,
                  });
                }
                break;
              }
            }
            if (!hadOverflow) break;
          }

          const totalPages = plans.length;
          plans.forEach((plan, pIdx) => {
            const pageEl = buildSinglePage(plan, pIdx + 1, totalPages);
            sandbox!.appendChild(pageEl);
            pageNodes.push(pageEl);
          });
        }

        for (let pIdx = 0; pIdx < pageNodes.length; pIdx++) {
          const pNode = pageNodes[pIdx];
          const pageCv = await html2canvas(pNode, {
            scale: 2,
            useCORS: true,
            backgroundColor: '#ffffff',
            width: targetW,
            height: pageBoxH,
            windowWidth: targetW,
            windowHeight: pageBoxH,
            x: 0,
            y: 0,
            scrollX: 0,
            scrollY: 0,
            onclone: (clonedDoc, clonedPage) => {
              clonedDoc.documentElement.style.setProperty('--report-font-scale', String(reportScale));
              clonedDoc.documentElement.style.setProperty('--table-font-scale', String(tableScale));
              clonedDoc.documentElement.style.width = `${targetW}px`;
              clonedDoc.documentElement.style.height = `${pageBoxH}px`;
              clonedDoc.documentElement.style.margin = '0';
              clonedDoc.documentElement.style.padding = '0';
              clonedDoc.documentElement.style.overflow = 'hidden';

              clonedDoc.body.style.width = `${targetW}px`;
              clonedDoc.body.style.height = `${pageBoxH}px`;
              clonedDoc.body.style.margin = '0';
              clonedDoc.body.style.padding = '0';
              clonedDoc.body.style.overflow = 'hidden';
              clonedDoc.body.style.background = '#ffffff';

              clonedPage.style.position = 'static';
              clonedPage.style.left = '0';
              clonedPage.style.top = '0';
              clonedDoc.body.replaceChildren(clonedPage);

              const st = clonedDoc.createElement('style');
              st.textContent = buildPdfCssText(`[${sandboxAttr}="1"]`);
              clonedDoc.head.appendChild(st);
            },
          });

          if (pIdx > 0) pdf.addPage();
          pdf.addImage(pageCv.toDataURL('image/jpeg', 0.96), 'JPEG', margin, margin, usableW, usableH);
        }
      }

      const cleanName = `${defaultName}.pdf`.replace(/[^\w\-.]+/g, '_');
      triggerBlobDownload(pdf.output('blob'), cleanName);
      onNotify?.(true, 'পিডিএফ ডাউনলোড হয়েছে।');
    } catch (err) {
      onNotify?.(
        false,
        `পিডিএফ তৈরি হয়নি: ${err instanceof Error ? err.message : 'ত্রুটি'}`
      );
    } finally {
      if (sandbox && sandbox.parentNode) sandbox.parentNode.removeChild(sandbox);
      if (sharedStyleEl && sharedStyleEl.parentNode) sharedStyleEl.parentNode.removeChild(sharedStyleEl);
      el.removeAttribute(markerAttr);
      setIsGenerating(false);
    }
  };

  return { sheetRef, isGenerating, downloadPdf };
}

/* ============================================================================
 * 1. অর্থ বরাদ্দ রেজিস্টার-১
 * ============================================================================ */
export const Reg1View: React.FC<{
  db: AllocationDatabase;
  fy: string;
  initialCode?: string;
  hideCodeSelector?: boolean;
  quickAllocationMode?: boolean;
  onSaveReg1Rows: (fy: string, code: string, rows: AccountsReg1Row[]) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({
  db,
  fy,
  initialCode,
  hideCodeSelector = false,
  quickAllocationMode = false,
  onSaveReg1Rows,
  onNotify,
}) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const [selectedCode, setSelectedCode] = useState(
    () => (initialCode ? bnToEnDigits(initialCode).trim() : '')
  );
  const [editMode, setEditMode] = useState(false);
  const [quickEntryKind, setQuickEntryKind] = useState<'allot' | 'surrender'>('allot');
  const [quickDate, setQuickDate] = useState('');
  const [quickAllotNo, setQuickAllotNo] = useState('');
  const [quickAllotAmt, setQuickAllotAmt] = useState('');

  useEffect(() => {
    if (initialCode) {
      setSelectedCode(bnToEnDigits(initialCode).trim());
    }
  }, [initialCode]);

  const sectorName = useMemo(
    () => accounts.sectors.find((s) => s.code === selectedCode)?.name || '',
    [accounts.sectors, selectedCode]
  );

  const savedRows = useMemo(
    () =>
      accounts.reg1.filter(
        (r) =>
          bnToEnDigits(r.fy).trim() === normFy &&
          bnToEnDigits(r.code).trim() === bnToEnDigits(selectedCode).trim()
      ),
    [accounts.reg1, normFy, selectedCode]
  );

  type Reg1DraftRow = AccountsReg1Row & { allotStr: string; billAmtStr: string };

  const formatSignedMoneyStr = (v: number): string => {
    if (!v) return '';
    return v < 0
      ? `-${formatEditableMoneyStr(Math.abs(v))}`
      : formatEditableMoneyStr(v);
  };

  const toReg1DraftRow = (r: AccountsReg1Row): Reg1DraftRow => ({
    ...r,
    allotStr: formatSignedMoneyStr(accNum(r.allot)),
    billAmtStr: accNum(r.billAmt) > 0 ? formatEditableMoneyStr(r.billAmt) : '',
  });

  const makeBlankRow = (): Reg1DraftRow => ({
    id: `reg1-tmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    fy: normFy,
    code: selectedCode,
    date: '',
    allotNo: '',
    allot: 0,
    billNo: '',
    billAmt: 0,
    sig: '',
    allotStr: '',
    billAmtStr: '',
  });

  const [draftRows, setDraftRows] = useState<Reg1DraftRow[]>([]);

  useEffect(() => {
    setEditMode(false);
    const ordered = sortReg1RowsFifo(savedRows);
    setDraftRows(ordered.length > 0 ? ordered.map(toReg1DraftRow) : [makeBlankRow()]);
  }, [normFy, selectedCode, savedRows]);

  const activeRows = editMode ? draftRows : savedRows;
  const computed = useMemo(
    () => computeReg1Running(activeRows, !editMode),
    [activeRows, editMode]
  );
  const lastComputed = computed[computed.length - 1];
  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Register1_${selectedCode}_${normFy}`,
    onNotify,
    db.officer,
    undefined,
    selectedCode
      ? `অর্থ বরাদ্দ রেজিস্টার (১) — খাত নংঃ ${toBnDigits(selectedCode)} ${sectorName}`
      : 'অর্থ বরাদ্দ রেজিস্টার (১)'
  );

  const handleSave = () => {
    if (!selectedCode) {
      onNotify?.(false, 'অনুগ্রহ করে প্রথমে অর্থনৈতিক খাত নির্বাচন করুন।');
      return;
    }
    const cleanRows: AccountsReg1Row[] = draftRows.map(({ allotStr, billAmtStr, ...r }) => ({
      ...r,
      allot: k2(accNum(allotStr)),
      billAmt: Math.max(0, k2(accNum(billAmtStr))),
    }));
    const res = onSaveReg1Rows(normFy, selectedCode, cleanRows);
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  const handleQuickAddAllocation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCode) {
      onNotify?.(false, 'অনুগ্রহ করে প্রথমে অর্থনৈতিক খাত নির্বাচন করুন।');
      return;
    }
    const rawAmt = Math.abs(accNum(quickAllotAmt));
    if (rawAmt <= 0) {
      onNotify?.(
        false,
        quickEntryKind === 'surrender'
          ? 'সারেন্ডারের সঠিক টাকার পরিমাণ দিন।'
          : 'প্রাপ্ত বরাদ্দের সঠিক টাকার পরিমাণ দিন।'
      );
      return;
    }
    const finalAllot = quickEntryKind === 'surrender' ? -rawAmt : rawAmt;
    const newRow: AccountsReg1Row = {
      id: `reg1-alloc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fy: normFy,
      code: selectedCode,
      date: normalizeAccountsDateStr(quickDate),
      allotNo: quickAllotNo.trim(),
      allot: finalAllot,
      billNo: '',
      billAmt: 0,
      sig: '',
    };
    const nextRows = [...savedRows, newRow];
    const res = onSaveReg1Rows(normFy, selectedCode, nextRows);
    if (res.ok) {
      setQuickDate('');
      setQuickAllotNo('');
      setQuickAllotAmt('');
    }
    onNotify?.(
      res.ok,
      res.ok
        ? quickEntryKind === 'surrender'
          ? 'অর্থ সারেন্ডার সেভ হয়েছে।'
          : 'প্রাপ্ত বরাদ্দ সেভ হয়েছে।'
        : res.error || 'সেভ হয়নি।'
    );
  };

  return (
    <div className="space-y-3">
      {quickAllocationMode && (
        <form
          onSubmit={handleQuickAddAllocation}
          className="no-print rounded-2xl border border-rose-200 bg-rose-50/35 p-3.5 text-xs space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-bold text-slate-900">
              {quickEntryKind === 'surrender' ? 'অর্থ সমর্পণ / সারেন্ডার এন্ট্রি' : 'নতুন প্রাপ্ত বরাদ্দ এন্ট্রি'} —{' '}
              {toBnDigits(selectedCode)} ({sectorName})
            </div>
            <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setQuickEntryKind('allot')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                  quickEntryKind === 'allot'
                    ? 'bg-[#E2136E] text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                প্রাপ্ত বরাদ্দ (+)
              </button>
              <button
                type="button"
                onClick={() => setQuickEntryKind('surrender')}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
                  quickEntryKind === 'surrender'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                অর্থ সারেন্ডার (-)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
            <div>
              <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
              <input
                type="date"
                value={toHtmlDateInputValue(quickDate)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setQuickDate(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 cursor-pointer"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {quickEntryKind === 'surrender' ? 'সারেন্ডার স্মারক / পত্র নং' : 'বরাদ্দ স্মারক / পত্র নং'}
              </label>
              <input
                type="text"
                value={quickAllotNo}
                onChange={(e) => setQuickAllotNo(e.target.value)}
                placeholder="স্মারক / পত্র নং"
                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                {quickEntryKind === 'surrender' ? 'সারেন্ডারকৃত অর্থ (টাকা)' : 'প্রাপ্ত বরাদ্দ (টাকা)'}
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={quickAllotAmt}
                onChange={(e) => setQuickAllotAmt(e.target.value)}
                placeholder="০"
                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-right font-bold tabular-nums"
              />
            </div>
            <button
              type="submit"
              className={`min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 font-bold text-white cursor-pointer ${
                quickEntryKind === 'surrender'
                  ? 'bg-amber-600 hover:bg-amber-700'
                  : 'bg-[#E2136E] hover:bg-[#B80D58]'
              }`}
            >
              <Plus className="h-4 w-4" />
              <span>{quickEntryKind === 'surrender' ? 'সারেন্ডার সেভ করুন' : 'বরাদ্দ সেভ করুন'}</span>
            </button>
          </div>
        </form>
      )}

      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        {!hideCodeSelector ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs font-bold text-slate-700">খাত কোড:</label>
            <select
              value={selectedCode}
              onChange={(e) => setSelectedCode(e.target.value)}
              className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
            >
              <option value="">-- খাত নির্বাচন করুন --</option>
              {accounts.sectors.map((s) => (
                <option key={s.code} value={s.code}>
                  {toBnDigits(s.code)} — {s.name}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div className="text-xs font-bold text-slate-800">
            {toBnDigits(selectedCode)} — {sectorName}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          {editMode ? (
            <>
              <button
                type="button"
                onClick={() => setDraftRows((prev) => [...prev, makeBlankRow()])}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>+ সারি</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditMode(false);
                  const ordered = sortReg1RowsFifo(savedRows);
                  setDraftRows(
                    ordered.length > 0 ? ordered.map(toReg1DraftRow) : [makeBlankRow()]
                  );
                }}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  const ordered = sortReg1RowsFifo(savedRows);
                  setDraftRows(
                    ordered.length > 0 ? ordered.map(toReg1DraftRow) : [makeBlankRow()]
                  );
                  setEditMode(true);
                }}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>এডিট মোড</span>
              </button>
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ</span>
              </button>
            </>
          )}
        </div>
      </div>

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 overflow-x-auto"
        >
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          title={
            <>
              অর্থ বরাদ্দ রেজিস্টার (১)
              <div className="text-xs font-semibold mt-0.5">
                {selectedCode
                  ? `খাত নংঃ ${toBnDigits(selectedCode)} ${sectorName}`
                  : 'কোনো অর্থনৈতিক খাত নির্বাচিত নেই'}
              </div>
            </>
          }
        />

        <table data-pdf-role="single-table" className="official-table text-xs">
          <thead>
            <tr>
              <th>ক্রঃ নং</th>
              <th>তারিখ</th>
              <th>বরাদ্দ পত্র নং</th>
              <th>প্রাপ্ত বরাদ্দ টাকা</th>
              <th>মোট প্রাপ্ত বরাদ্দ</th>
              <th>বিল/ভাউচার নং</th>
              <th>খরচ</th>
              <th>মোট খরচ</th>
              <th>অবশিষ্ট টাকা</th>
              <th>স্বাক্ষর</th>
              {editMode && <th className="no-print" />}
            </tr>
            <tr className="text-[11px] text-slate-500 text-center">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
                <td key={i}>{toBnDigits(i)}</td>
              ))}
              {editMode && <td className="no-print" />}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {computed.length === 0 && (
              <tr>
                <td colSpan={editMode ? 11 : 10} className="py-6 text-center text-slate-500">
                  {selectedCode
                    ? 'এই খাতে এখনো কোনো বরাদ্দ বা বিল এন্ট্রি নেই। “এডিট মোড” থেকে যোগ করুন অথবা টি.আর. ফরম ২১ বিল তৈরি করুন।'
                    : 'অনুগ্রহ করে উপর থেকে একটি অর্থনৈতিক খাত নির্বাচন করুন।'}
                </td>
              </tr>
            )}
            {computed.map((r, idx) => (
              <tr key={r.id || idx}>
                <td className="text-center">{toBnDigits(idx + 1)}</td>
                <td>
                  {editMode ? (
                    <input
                      type="date"
                      value={toHtmlDateInputValue(r.date)}
                      onClick={(e) => triggerDatePicker(e.currentTarget)}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, date: e.target.value } : row))
                        )
                      }
                      className="w-full min-w-[130px] border border-slate-300 rounded px-1.5 py-1 bg-white cursor-pointer"
                    />
                  ) : (
                    <span className="whitespace-nowrap">
                      {toBnDigits(normalizeAccountsDateStr(r.date))}
                    </span>
                  )}
                </td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.allotNo}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, allotNo: e.target.value } : row
                          )
                        )
                      }
                      className="w-full min-w-[110px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    toBnDigits(r.allotNo)
                  )}
                </td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftRows[idx]?.allotStr ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraftRows((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, allotStr: raw, allot: accNum(raw) } : row
                          )
                        );
                      }}
                      className="w-full min-w-[85px] border border-slate-300 rounded px-1.5 py-1 text-right"
                    />
                  ) : (
                    formatInrBn(r.allot)
                  )}
                </td>
                <td className="text-right font-semibold">{formatInrBn(r.ta)}</td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.billNo}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, billNo: e.target.value } : row
                          )
                        )
                      }
                      className="w-full min-w-[110px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    toBnDigits(r.billNo)
                  )}
                </td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftRows[idx]?.billAmtStr ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraftRows((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, billAmtStr: raw, billAmt: accNum(raw) } : row
                          )
                        );
                      }}
                      className="w-full min-w-[85px] border border-slate-300 rounded px-1.5 py-1 text-right"
                    />
                  ) : (
                    formatInrBn(r.billAmt)
                  )}
                </td>
                <td className="text-right font-semibold">{formatInrBn(r.tb)}</td>
                <td className={`text-right font-bold ${r.rem < 0 ? 'text-rose-700' : ''}`}>
                  {r.ta || r.tb ? formatInrZeroBn(r.rem) : ''}
                </td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.sig}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, sig: e.target.value } : row))
                        )
                      }
                      className="w-full min-w-[80px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    r.sig
                  )}
                </td>
                {editMode && (
                  <td className="no-print text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setDraftRows((prev) => {
                          const next = prev.filter((_, i) => i !== idx);
                          return next.length > 0 ? next : [makeBlankRow()];
                        })
                      }
                      className="p-1 rounded text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td colSpan={3} className="text-right">
                সর্বমোট
              </td>
              <td className="text-right">{lastComputed ? formatInrZeroBn(lastComputed.ta) : ''}</td>
              <td className="text-right">{lastComputed ? formatInrZeroBn(lastComputed.ta) : ''}</td>
              <td />
              <td className="text-right">{lastComputed ? formatInrZeroBn(lastComputed.tb) : ''}</td>
              <td className="text-right">{lastComputed ? formatInrZeroBn(lastComputed.tb) : ''}</td>
              <td
                className={`text-right ${lastComputed && lastComputed.rem < 0 ? 'text-rose-700' : ''}`}
              >
                {lastComputed ? formatInrZeroBn(lastComputed.rem) : ''}
              </td>
              <td />
              {editMode && <td className="no-print" />}
            </tr>
          </tbody>
        </table>

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 2. অর্থ বরাদ্দ রেজিস্টার-২ (রেজিস্টার-১ ছকে সকল খাত একসাথে)
 * ============================================================================ */
export const Reg2View: React.FC<{
  db: AllocationDatabase;
  fy: string;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Register2_${normFy}`,
    onNotify,
    db.officer,
    undefined,
    `অর্থ বরাদ্দ রেজিস্টার (২) — অর্থবছরঃ ${toBnDigits(normFy)}`
  );

  const sectorTables = useMemo(() => {
    const tables = accounts.sectors.map((s, origIdx) => {
      const cleanCode = bnToEnDigits(s.code).trim();
      const rows = accounts.reg1.filter(
        (r) =>
          bnToEnDigits(r.fy).trim() === normFy &&
          bnToEnDigits(r.code).trim() === cleanCode
      );
      const computed = computeReg1Running(rows);
      const lastComputed = computed[computed.length - 1];
      const ta = lastComputed?.ta || 0;
      const tb = lastComputed?.tb || 0;
      // 0 = allocated & running/active, 1 = running without allocation yet, 2 = unallocated empty
      const priority = ta > 0 ? 0 : tb > 0 || computed.length > 0 ? 1 : 2;
      return {
        code: cleanCode,
        name: s.name,
        computed,
        lastComputed,
        priority,
        origIdx,
      };
    });
    return tables.sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.origIdx - b.origIdx;
    });
  }, [accounts.sectors, accounts.reg1, normFy]);

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">
          মোট খাত: <strong className="text-slate-900">{toBnDigits(sectorTables.length)}টি</strong>{' '}
          (রেজিস্টার-১ অনুরূপ ছকে সকল খাত একসাথে)
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => triggerSafePrint()}
            className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
            <span>প্রিন্ট / PDF</span>
          </button>
          <button
            type="button"
            disabled={isGenerating}
            onClick={() => void downloadPdf(true)}
            className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>পিডিএফ</span>
          </button>
        </div>
      </div>

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 overflow-x-auto"
        >
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          title={
            <>
              অর্থ বরাদ্দ রেজিস্টার (২)
              <div className="text-xs font-semibold mt-0.5">
                (সকল খাত একসাথে — অর্থ বরাদ্দ রেজিস্টার-১ এর ছক অনুযায়ী)
              </div>
            </>
          }
        />

        <div data-pdf-role="sector-list" className="space-y-6">
          {sectorTables.map((sec) => (
            <div key={sec.code} data-pdf-role="sector-block" className="break-inside-avoid">
              <div data-pdf-role="sector-title" className="text-center font-bold text-xs sm:text-sm text-slate-900 mb-1.5">
                খাতঃ {sec.name} — অর্থনৈতিক কোড নংঃ {toBnDigits(sec.code)}
              </div>

              <table data-pdf-role="sector-table" className="official-table text-xs">
                <thead>
                  <tr>
                    <th>ক্রঃ নং</th>
                    <th>তারিখ</th>
                    <th>বরাদ্দ পত্র নং</th>
                    <th>প্রাপ্ত বরাদ্দ টাকা</th>
                    <th>মোট প্রাপ্ত বরাদ্দ</th>
                    <th>বিল/ভাউচার নং</th>
                    <th>খরচ</th>
                    <th>মোট খরচ</th>
                    <th>অবশিষ্ট টাকা</th>
                    <th>স্বাক্ষর</th>
                  </tr>
                  <tr className="text-[11px] text-slate-500 text-center">
                    {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((i) => (
                      <td key={i}>{toBnDigits(i)}</td>
                    ))}
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {sec.computed.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-3 text-center text-slate-500">
                        এই খাতে এখনো কোনো বরাদ্দ বা বিল এন্ট্রি নেই।
                      </td>
                    </tr>
                  ) : (
                    sec.computed.map((r, idx) => (
                      <tr key={r.id || idx}>
                        <td className="text-center">{toBnDigits(idx + 1)}</td>
                        <td className="whitespace-nowrap">
                          {toBnDigits(normalizeAccountsDateStr(r.date))}
                        </td>
                        <td>{toBnDigits(r.allotNo)}</td>
                        <td className="text-right">{formatInrBn(r.allot)}</td>
                        <td className="text-right font-semibold">{formatInrBn(r.ta)}</td>
                        <td>{toBnDigits(r.billNo)}</td>
                        <td className="text-right">{formatInrBn(r.billAmt)}</td>
                        <td className="text-right font-semibold">{formatInrBn(r.tb)}</td>
                        <td className={`text-right font-bold ${r.rem < 0 ? 'text-rose-700' : ''}`}>
                          {r.ta || r.tb ? formatInrZeroBn(r.rem) : ''}
                        </td>
                        <td>{r.sig}</td>
                      </tr>
                    ))
                  )}
                  <tr className="bg-slate-50 font-bold">
                    <td colSpan={3} className="text-right">
                      সর্বমোট
                    </td>
                    <td className="text-right">
                      {sec.lastComputed ? formatInrZeroBn(sec.lastComputed.ta) : ''}
                    </td>
                    <td className="text-right">
                      {sec.lastComputed ? formatInrZeroBn(sec.lastComputed.ta) : ''}
                    </td>
                    <td />
                    <td className="text-right">
                      {sec.lastComputed ? formatInrZeroBn(sec.lastComputed.tb) : ''}
                    </td>
                    <td className="text-right">
                      {sec.lastComputed ? formatInrZeroBn(sec.lastComputed.tb) : ''}
                    </td>
                    <td
                      className={`text-right ${
                        sec.lastComputed && sec.lastComputed.rem < 0 ? 'text-rose-700' : ''
                      }`}
                    >
                      {sec.lastComputed ? formatInrZeroBn(sec.lastComputed.rem) : ''}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          ))}
        </div>

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 3. ছক-ক (বেতন-ভাতা)
 * ============================================================================ */
export const SalaryScheduleView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  onSaveSalaryRows: (fy: string, rows: AccountsSalaryRow[]) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, onSaveSalaryRows, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const saved = useMemo(
    () => accounts.salary.filter((r) => bnToEnDigits(r.fy).trim() === normFy),
    [accounts.salary, normFy]
  );

  type SalaryDraftRow = AccountsSalaryRow & {
    monthlyStr: string;
    annualStr: string;
    cStr: string[];
  };

  const toSalaryDraftRow = (r: AccountsSalaryRow): SalaryDraftRow => ({
    ...r,
    c: [...r.c],
    monthlyStr: accNum(r.monthly) > 0 ? formatEditableMoneyStr(r.monthly) : '',
    annualStr: accNum(r.annual) > 0 ? formatEditableMoneyStr(r.annual) : '',
    cStr: Array.from({ length: 16 }, (_, j) =>
      accNum(r.c?.[j]) > 0 ? formatEditableMoneyStr(r.c?.[j]) : ''
    ),
  });

  const makeBlankSalaryDraft = (id: string): SalaryDraftRow =>
    toSalaryDraftRow(blankSalaryRow(normFy, id));

  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<SalaryDraftRow[]>([]);

  useEffect(() => {
    setEditMode(false);
    setDraft(
      saved.length > 0
        ? saved.map(toSalaryDraftRow)
        : [makeBlankSalaryDraft(`sal-tmp-${Date.now()}`)]
    );
  }, [normFy, saved]);

  const activeRows = editMode ? draft : saved;
  const colSums = useMemo(() => {
    let annualSum = 0;
    const cSums = Array(16).fill(0);
    let grand = 0;
    for (const r of activeRows) {
      annualSum = k2(annualSum + accNum(r.annual));
      r.c.forEach((v, idx) => {
        cSums[idx] = k2(cSums[idx] + accNum(v));
      });
      grand = k2(grand + salaryRowTotal(r));
    }
    return { annualSum, cSums, grand };
  }, [activeRows]);

  const fyStartTwo = normFy.split('-')[0]?.slice(2) || '২৬';
  const monthlyHeader = `১লা জুলাই/${toBnDigits(fyStartTwo)} তারিখে মাসিক মূল বেতন`;
  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Salary_ChakKa_${normFy}`,
    onNotify,
    db.officer
  );

  const handleSave = () => {
    const cleanRows: AccountsSalaryRow[] = draft.map(({ monthlyStr, annualStr, cStr, ...r }) => ({
      ...r,
      monthly: k2(accNum(monthlyStr)),
      annual: k2(accNum(annualStr)),
      c: Array.from({ length: 16 }, (_, j) => k2(accNum(cStr[j]))),
    }));
    const res = onSaveSalaryRows(normFy, cleanRows);
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        {editMode ? (
          <button
            type="button"
            onClick={() =>
              setDraft((prev) => [
                ...prev,
                makeBlankSalaryDraft(`sal-tmp-${Date.now()}-${prev.length}`),
              ])
            }
            className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>+ কর্মকর্তা/কর্মচারী</span>
          </button>
        ) : (
          <div />
        )}
        <div className="flex flex-wrap items-center gap-2">
          {editMode ? (
            <>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditMode(false);
                  setDraft(
                    saved.length > 0
                      ? saved.map(toSalaryDraftRow)
                      : [makeBlankSalaryDraft(`sal-tmp-${Date.now()}`)]
                  );
                }}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setDraft(
                    saved.length > 0
                      ? saved.map(toSalaryDraftRow)
                      : [makeBlankSalaryDraft(`sal-tmp-${Date.now()}`)]
                  );
                  setEditMode(true);
                }}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>এডিট মোড</span>
              </button>
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ</span>
              </button>
            </>
          )}
        </div>
      </div>

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto"
        >
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          title={
            <>
              ছক “ক”
              <div className="text-xs font-bold">
                অর্থবছর ভিত্তিক কর্মকর্তা/কর্মচারীদের বেতন-ভাতাদি বাবদ প্রয়োজনীয় অর্থ চাহিদার বিবরণী
              </div>
            </>
          }
        />

        <table className="official-table official-table--compact text-[11px]">
          <thead>
            <tr>
              <th>ক্রঃ নং</th>
              <th>কর্মকর্তা/ কর্মচারীর নাম</th>
              <th>পদবী</th>
              <th>{monthlyHeader}</th>
              <th>বাৎসরিক</th>
              {SAL_CODES.map(([c, n]) => (
                <th key={c}>
                  {toBnDigits(c)}
                  <br />
                  {n}
                </th>
              ))}
              <th>মোট (৫ থেকে ২১)</th>
              <th>মন্তব্য (পিআরএল এ গেলে ল্যাম্পগ্রান্টের পরিমাণ)</th>
              {editMode && <th className="no-print" />}
            </tr>
            <tr className="text-[10px] text-slate-500 text-center">
              {Array.from({ length: 23 }, (_, i) => (
                <td key={i}>{toBnDigits(i + 1)}</td>
              ))}
              {editMode && <td className="no-print" />}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {activeRows.length === 0 && (
              <tr>
                <td colSpan={editMode ? 24 : 23} className="py-6 text-center text-slate-500">
                  কোনো কর্মকর্তা/কর্মচারীর তথ্য নেই। “এডিট মোড” থেকে যোগ করুন।
                </td>
              </tr>
            )}
            {activeRows.map((r, idx) => (
              <tr key={r.id || idx}>
                <td className="text-center">{toBnDigits(idx + 1)}</td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.name}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                        )
                      }
                      className="min-w-[110px] border border-slate-300 rounded px-1 py-0.5"
                    />
                  ) : (
                    r.name
                  )}
                </td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.desig}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, desig: e.target.value } : row
                          )
                        )
                      }
                      className="min-w-[95px] border border-slate-300 rounded px-1 py-0.5"
                    />
                  ) : (
                    r.desig
                  )}
                </td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft[idx]?.monthlyStr ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraft((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, monthlyStr: raw, monthly: accNum(raw) } : row
                          )
                        );
                      }}
                      className="min-w-[65px] border border-slate-300 rounded px-1 py-0.5 text-right"
                    />
                  ) : (
                    formatInrBn(r.monthly)
                  )}
                </td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draft[idx]?.annualStr ?? ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setDraft((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, annualStr: raw, annual: accNum(raw) } : row
                          )
                        );
                      }}
                      className="min-w-[65px] border border-slate-300 rounded px-1 py-0.5 text-right"
                    />
                  ) : (
                    formatInrBn(r.annual)
                  )}
                </td>
                {SAL_CODES.map(([code], j) => (
                  <td key={code} className="text-right">
                    {editMode ? (
                      <input
                        type="text"
                        inputMode="decimal"
                        value={draft[idx]?.cStr?.[j] ?? ''}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setDraft((prev) =>
                            prev.map((row, i) => {
                              if (i !== idx) return row;
                              const nextC = [...row.c];
                              nextC[j] = accNum(raw);
                              const nextCStr = [...row.cStr];
                              nextCStr[j] = raw;
                              return { ...row, c: nextC, cStr: nextCStr };
                            })
                          );
                        }}
                        className="min-w-[60px] border border-slate-300 rounded px-1 py-0.5 text-right"
                      />
                    ) : (
                      formatInrBn(r.c[j] || 0)
                    )}
                  </td>
                ))}
                <td className="text-right font-bold">{formatInrBn(salaryRowTotal(r))}</td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={r.remark}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, remark: e.target.value } : row
                          )
                        )
                      }
                      className="min-w-[90px] border border-slate-300 rounded px-1 py-0.5"
                    />
                  ) : (
                    r.remark
                  )}
                </td>
                {editMode && (
                  <td className="no-print text-center">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => {
                          const next = prev.filter((_, i) => i !== idx);
                          return next.length > 0
                            ? next
                            : [makeBlankSalaryDraft(`sal-tmp-${Date.now()}`)];
                        })
                      }
                      className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </td>
                )}
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td colSpan={4}>সর্বমোট</td>
              <td className="text-right">{formatInrZeroBn(colSums.annualSum)}</td>
              {colSums.cSums.map((s, j) => (
                <td key={j} className="text-right">
                  {formatInrZeroBn(s)}
                </td>
              ))}
              <td className="text-right">{formatInrZeroBn(colSums.grand)}</td>
              <td />
              {editMode && <td className="no-print" />}
            </tr>
          </tbody>
        </table>

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 4. বেতন মাস্টার
 * ============================================================================ */
export const PayMasterView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  onSavePayMasterEntry: (
    entry: Omit<AccountsPayMasterEntry, 'id' | 'createdAt'> & { id?: string }
  ) => ActionResult;
  onDeletePayMasterEntry: (id: string) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, onSavePayMasterEntry, onDeletePayMasterEntry, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const list = useMemo(
    () => accounts.payMaster.filter((p) => bnToEnDigits(p.fy).trim() === normFy),
    [accounts.payMaster, normFy]
  );

  const blankForm = () => ({
    id: undefined as string | undefined,
    name: '',
    desig: '',
    office: accounts.settings.office || '',
    officeId: accounts.settings.officeId || '',
    nid: '',
    deduction: '',
    amounts: Object.fromEntries(SAL_CODES.map(([c]) => [c, ''])) as Record<string, string>,
  });

  const [form, setForm] = useState(blankForm);
  const [confirmDelId, setConfirmDelId] = useState<string | null>(null);

  useEffect(() => {
    setForm(blankForm());
  }, [normFy]);

  const handleSave = () => {
    const res = onSavePayMasterEntry({
      id: form.id,
      fy: normFy,
      name: form.name,
      desig: form.desig,
      office: form.office,
      officeId: form.officeId,
      nid: form.nid,
      deduction: Math.max(0, k2(accNum(form.deduction || 0))),
      items: SAL_CODES.map(([code, name]) => ({
        code,
        name,
        amt: accNum(form.amounts[code] || 0),
      })),
    });
    if (res.ok) setForm(blankForm());
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  const totalEntered = useMemo(
    () => SAL_CODES.reduce((s, [c]) => k2(s + accNum(form.amounts[c] || 0)), 0),
    [form.amounts]
  );
  const totalDeduction = useMemo(
    () => Math.max(0, k2(accNum(form.deduction || 0))),
    [form.deduction]
  );
  const netPayablePreview = useMemo(
    () => Math.max(0, k2(totalEntered - totalDeduction)),
    [totalEntered, totalDeduction]
  );

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-rose-200 bg-rose-50/25 p-4 space-y-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <UserPlus className="h-4 w-4 text-[#E2136E]" />
            <span>{form.id ? 'কর্মকর্তা/কর্মচারী তথ্য হালনাগাদ' : 'নতুন কর্মকর্তা/কর্মচারী বেতন মাস্টার'}</span>
          </h3>
          {form.id && (
            <button
              type="button"
              onClick={() => setForm(blankForm())}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-bold text-slate-700 cursor-pointer"
            >
              + নতুন এন্ট্রি
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div>
            <label className="block font-bold text-slate-700 mb-1">নাম *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">পদবী</label>
            <input
              type="text"
              value={form.desig}
              onChange={(e) => setForm({ ...form, desig: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">দপ্তর</label>
            <input
              type="text"
              value={form.office}
              onChange={(e) => setForm({ ...form, office: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">প্রাতিষ্ঠানিক কোড</label>
            <input
              type="text"
              value={form.officeId}
              onChange={(e) => setForm({ ...form, officeId: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
          <div>
            <label className="block font-bold text-slate-700 mb-1">NID নং</label>
            <input
              type="text"
              value={form.nid}
              onChange={(e) => setForm({ ...form, nid: e.target.value })}
              className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
            />
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          {SAL_CODES.map(([code, name]) => (
            <div key={code} className="rounded-xl border border-slate-200 bg-white p-2">
              <div className="text-[11px] font-bold text-slate-600 truncate" title={name}>
                {toBnDigits(code)} · {name}
              </div>
              <input
                type="text"
                inputMode="decimal"
                value={form.amounts[code] || ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    amounts: { ...form.amounts, [code]: e.target.value },
                  })
                }
                placeholder="০"
                className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1 text-right font-bold tabular-nums"
              />
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1 items-center">
          <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2">
            <label className="block text-[11px] font-bold text-amber-900">
              মোট কর্তন (টাকা)
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={form.deduction}
              onChange={(e) => setForm({ ...form, deduction: e.target.value })}
              placeholder="০"
              className="mt-1 w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-right font-bold text-amber-900 tabular-nums"
            />
          </div>
          <div className="sm:col-span-1 lg:col-span-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-bold text-slate-800 tabular-nums px-1">
            <span>
              মোট বেতন-ভাতা:{' '}
              <span className="text-[#E2136E]">{formatInrZeroBn(totalEntered)}</span>
            </span>
            {totalDeduction > 0 && (
              <span>
                মোট কর্তন:{' '}
                <span className="text-amber-800">-{formatInrZeroBn(totalDeduction)}</span>
              </span>
            )}
            <span>
              নিট প্রাপ্য:{' '}
              <span className="text-emerald-700">{formatInrZeroBn(netPayablePreview)}</span>
            </span>
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 font-bold text-white cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{form.id ? 'আপডেট সেভ করুন' : 'বেতন মাস্টারে সেভ করুন'}</span>
            </button>
          </div>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <h3 className="text-sm font-bold text-slate-900">
          সংরক্ষিত কর্মকর্তা/কর্মচারী ({toBnDigits(list.length)} জন) — অর্থবছর {toBnDigits(normFy)}
        </h3>
        {list.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            এই অর্থবছরে এখনো কোনো কর্মকর্তা/কর্মচারী বেতন মাস্টারে যুক্ত হয়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="py-2 px-3 text-left font-bold">নাম ও পদবী</th>
                  <th className="py-2 px-3 text-left font-bold">NID / কোড</th>
                  <th className="py-2 px-3 text-right font-bold">মোট বেতন-ভাতা</th>
                  <th className="py-2 px-3 text-right font-bold">মোট কর্তন</th>
                  <th className="py-2 px-3 text-right font-bold">নিট প্রাপ্য</th>
                  <th className="py-2 px-3 text-right font-bold">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {list.map((p) => {
                  const sum = (p.items || []).reduce((s, it) => k2(s + accNum(it.amt)), 0);
                  const ded = Math.max(0, k2(accNum(p.deduction)));
                  const net = Math.max(0, k2(sum - ded));
                  return (
                    <tr key={p.id}>
                      <td className="py-2 px-3">
                        <div className="font-bold text-slate-900">{p.name}</div>
                        <div className="text-[11px] text-slate-500">{p.desig}</div>
                      </td>
                      <td className="py-2 px-3 text-[11px] text-slate-600">
                        {p.nid ? `NID: ${toBnDigits(p.nid)}` : ''}
                        {p.officeId ? ` · কোড: ${toBnDigits(p.officeId)}` : ''}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-slate-800">
                        {formatInrZeroBn(sum)}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-amber-800">
                        {ded > 0 ? formatInrZeroBn(ded) : '০'}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-emerald-700">
                        {formatInrZeroBn(net)}
                      </td>
                      <td className="py-2 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const nextAmts = Object.fromEntries(SAL_CODES.map(([c]) => [c, '']));
                              for (const it of p.items || []) {
                                if (accNum(it.amt) > 0) nextAmts[it.code] = formatEditableMoneyStr(it.amt);
                              }
                              setForm({
                                id: p.id,
                                name: p.name,
                                desig: p.desig,
                                office: p.office,
                                officeId: p.officeId,
                                nid: p.nid,
                                deduction: accNum(p.deduction) > 0 ? formatEditableMoneyStr(p.deduction) : '',
                                amounts: nextAmts,
                              });
                            }}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-[#E2136E] hover:text-[#E2136E] cursor-pointer"
                          >
                            এডিট
                          </button>
                          {confirmDelId === p.id ? (
                            <button
                              type="button"
                              onClick={() => {
                                const res = onDeletePayMasterEntry(p.id);
                                setConfirmDelId(null);
                                onNotify?.(res.ok, res.message || 'মুছে ফেলা হয়েছে।');
                              }}
                              className="rounded-lg bg-rose-600 text-white px-2 py-1 text-[11px] font-bold cursor-pointer"
                            >
                              নিশ্চিত
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDelId(p.id)}
                              className="rounded-lg border border-rose-200 bg-rose-50 text-rose-700 p-1 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

/* ============================================================================
 * 5. ছক-খ (বেতন ব্যতীত চাহিদা)
 * ============================================================================ */
export const KhaScheduleView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  onSaveKhaEntries: (fy: string, entries: AccountsKhaEntry[]) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, onSaveKhaEntries, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const prevFy = fyPrev(normFy);

  const curTotals = useMemo(() => computeReg2Totals(accounts.reg1, normFy), [accounts.reg1, normFy]);
  const prevTotals = useMemo(() => computeReg2Totals(accounts.reg1, prevFy), [accounts.reg1, prevFy]);
  const savedMap = useMemo(() => buildKhaMap(accounts.kha, normFy), [accounts.kha, normFy]);
  const allSectors = useMemo(() => khaSectorList(accounts.sectors), [accounts.sectors]);

  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<Record<string, { arrears: string; demand: string; remark: string }>>({});

  useEffect(() => {
    setEditMode(false);
    const m: Record<string, { arrears: string; demand: string; remark: string }> = {};
    for (const s of allSectors) {
      const e = savedMap[s.code];
      m[s.code] = {
        arrears: e?.arrears ? formatEditableMoneyStr(e.arrears) : '',
        demand: e?.demand ? formatEditableMoneyStr(e.demand) : '',
        remark: e?.remark || '',
      };
    }
    setDraft(m);
  }, [normFy, savedMap, allSectors]);

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `ChakKha_${normFy}`,
    onNotify,
    db.officer
  );
  const visibleList = editMode
    ? allSectors
    : allSectors.filter((s) => accNum(savedMap[s.code]?.demand) > 0);

  const handleSave = () => {
    const entries: AccountsKhaEntry[] = allSectors.map((s) => {
      const d = draft[s.code] || { arrears: '', demand: '', remark: '' };
      return {
        id: `${normFy}::${s.code}`,
        fy: normFy,
        code: s.code,
        arrears: accNum(d.arrears),
        demand: accNum(d.demand),
        remark: d.remark,
      };
    });
    const res = onSaveKhaEntries(normFy, entries);
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-end gap-2">
        {editMode ? (
          <>
            <button
              type="button"
              onClick={handleSave}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>সব সেভ করুন</span>
            </button>
            <button
              type="button"
              onClick={() => setEditMode(false)}
              className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
            >
              বাতিল
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Edit3 className="h-3.5 w-3.5" />
              <span>ডেটা এন্ট্রি / এডিট</span>
            </button>
            <button
              type="button"
              onClick={() => triggerSafePrint()}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
              <span>প্রিন্ট / PDF</span>
            </button>
            <button
              type="button"
              disabled={isGenerating}
              onClick={() => void downloadPdf(true)}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>পিডিএফ</span>
            </button>
          </>
        )}
      </div>

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto"
        >
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          title={
            <>
              ছক-“খ”
              <br />
              চাহিদাপত্র প্রেরণের ‘ছক’
              <div className="text-xs font-semibold">(বেতন ও ভাতাদি ব্যতীত)</div>
            </>
          }
        />

        <table className="official-table text-xs">
          <thead>
            <tr>
              <th rowSpan={2}>অর্থনৈতিক কোড নং</th>
              <th rowSpan={2}>খাতের নাম</th>
              <th colSpan={2}>
                পূর্ববর্তী অর্থ বছর
                <br />
                {toBnDigits(prevFy)}
              </th>
              <th colSpan={5}>চলতি অর্থ বছর {toBnDigits(normFy)}</th>
            </tr>
            <tr>
              <th>প্রকৃত ব্যয়</th>
              <th>বকেয়ার পরিমাণ (যদি থাকে)</th>
              <th>এ পর্যন্ত প্রাপ্ত বরাদ্দ</th>
              <th>এ পর্যন্ত প্রকৃত ব্যয়</th>
              <th>বর্তমান অবশিষ্ট</th>
              <th>চাহিদার পরিমাণ বকেয়াসহ</th>
              <th>মন্তব্য</th>
            </tr>
            <tr className="text-[11px] text-slate-500 text-center">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => (
                <td key={i}>{toBnDigits(i)}</td>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {visibleList.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-6 text-center text-slate-500">
                  কোনো খাতে চাহিদা (কলাম ৮) দেওয়া হয়নি। “ডেটা এন্ট্রি / এডিট” বাটনে ক্লিক করে দিন।
                </td>
              </tr>
            ) : (
              visibleList.map((s) => {
                const cur = curTotals[s.code] || { a: 0, b: 0 };
                const pr = prevTotals[s.code] || { b: 0 };
                const d = draft[s.code] || { arrears: '', demand: '', remark: '' };
                const rem = k2(cur.a - cur.b);
                return (
                  <tr key={s.code}>
                    <td className="text-center font-semibold">{toBnDigits(s.code)}</td>
                    <td>{s.name}</td>
                    <td className="text-right">{formatInrBn(pr.b)}</td>
                    <td className="text-right">
                      {editMode ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={d.arrears}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [s.code]: { ...d, arrears: e.target.value },
                            }))
                          }
                          className="w-full min-w-[75px] border border-slate-300 rounded px-1.5 py-1 text-right"
                        />
                      ) : (
                        formatInrBn(accNum(d.arrears))
                      )}
                    </td>
                    <td className="text-right">{formatInrBn(cur.a)}</td>
                    <td className="text-right">{formatInrBn(cur.b)}</td>
                    <td className="text-right font-semibold">
                      {cur.a || cur.b ? formatInrZeroBn(rem) : ''}
                    </td>
                    <td className="text-right">
                      {editMode ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={d.demand}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [s.code]: { ...d, demand: e.target.value },
                            }))
                          }
                          className="w-full min-w-[75px] border border-slate-300 rounded px-1.5 py-1 text-right"
                        />
                      ) : (
                        formatInrBn(accNum(d.demand))
                      )}
                    </td>
                    <td>
                      {editMode ? (
                        <input
                          type="text"
                          value={d.remark}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              [s.code]: { ...d, remark: e.target.value },
                            }))
                          }
                          className="w-full min-w-[90px] border border-slate-300 rounded px-1.5 py-1"
                        />
                      ) : (
                        d.remark
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 6. ছক-ক (খাত ভিত্তিক সমর্পণকৃত টাকার হিসাব)
 * ============================================================================ */
export const SurrenderView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  allowContentEdit?: boolean;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, allowContentEdit = true, onSaveNotesPrefix, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const totals = useMemo(() => computeReg2Totals(accounts.reg1, normFy), [accounts.reg1, normFy]);
  const savedSurr = useMemo(
    () => buildNotesPrefixMap(accounts.notes, normFy, 'surr:'),
    [accounts.notes, normFy]
  );

  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [metaMemo, setMetaMemo] = useState<string>(savedSurr.__memo || '');
  const [metaDate, setMetaDate] = useState<string>(savedSurr.__date || '');

  useEffect(() => {
    setEditMode(false);
    setDraft({ ...savedSurr });
    setMetaMemo(savedSurr.__memo || '');
    setMetaDate(savedSurr.__date || '');
  }, [normFy, savedSurr]);

  const rowsList = useMemo(
    () =>
      accounts.sectors.filter(
        (s) => s.code !== '3211109' && s.code !== '4124101' && s.code !== '3221108'
      ),
    [accounts.sectors]
  );

  let A = 0;
  let B = 0;
  for (const s of rowsList) {
    const t = totals[s.code] || { a: 0, b: 0 };
    A = k2(A + t.a);
    B = k2(B + t.b);
  }

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Surrender_${normFy}`,
    onNotify,
    db.officer
  );

  const handleSave = () => {
    const res = onSaveNotesPrefix(normFy, 'surr:', {
      ...draft,
      __memo: metaMemo,
      __date: metaDate,
    });
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  const handleSaveMetaOnly = () => {
    const res = onSaveNotesPrefix(normFy, 'surr:', {
      ...savedSurr,
      __memo: metaMemo,
      __date: metaDate,
    });
    onNotify?.(res.ok, res.ok ? 'তারিখ ও স্মারক সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  let lastGroup = '';

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-slate-700">
            স্মারক:
            <input
              type="text"
              value={metaMemo}
              onChange={(e) => setMetaMemo(e.target.value)}
              placeholder="স্মারক নং"
              className="ml-1.5 min-h-[34px] w-40 rounded-xl border border-slate-300 bg-white px-2.5 py-1"
            />
          </label>
          <label className="font-bold text-slate-700">
            তারিখ:
            <input
              type="date"
              value={toHtmlDateInputValue(metaDate)}
              onClick={(e) => triggerDatePicker(e.currentTarget)}
              onChange={(e) => setMetaDate(e.target.value)}
              className="ml-1.5 min-h-[34px] w-36 rounded-xl border border-slate-300 bg-white px-2.5 py-1 cursor-pointer"
            />
          </label>
          {!allowContentEdit && (
            <button
              type="button"
              onClick={handleSaveMetaOnly}
              className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1 text-xs font-bold text-white cursor-pointer"
            >
              <Save className="h-3.5 w-3.5" />
              <span>তারিখ ও স্মারক সেভ</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allowContentEdit && editMode ? (
            <>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraft({ ...savedSurr });
                  setEditMode(false);
                }}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              {allowContentEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft({ ...savedSurr });
                    setEditMode(true);
                  }}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>এডিট মোড</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ</span>
              </button>
            </>
          )}
        </div>
      </div>

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto"
        >
        {(metaMemo || metaDate) && (
          <div className="flex justify-between items-center text-xs mb-2">
            <div>স্মারক নং: {toBnDigits(metaMemo || '................')}</div>
            <div>তারিখ: {toBnDigits(normalizeAccountsDateStr(metaDate) || '............')}</div>
          </div>
        )}
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          fyCustom={fyShort(normFy)}
          title={
            <>
              ছক-“ক”
              <br />
              খাত ভিত্তিক সমর্পণকৃত টাকার হিসাব
            </>
          }
        />

        <table className="official-table text-xs">
          <thead>
            <tr>
              <th>অর্থনৈতিক কোড নং</th>
              <th>খাতের বিবরণ</th>
              <th>মোট বরাদ্দের পরিমাণ</th>
              <th>মোট খরচের পরিমাণ</th>
              <th>সমর্পণকৃত টাকার পরিমাণ</th>
              <th>মন্তব্য</th>
            </tr>
            <tr className="text-[11px] text-slate-500 text-center">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <td key={i}>{toBnDigits(i)}</td>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {rowsList.map((s) => {
              const g = s.code.slice(0, 2);
              const showGroup = g !== lastGroup;
              lastGroup = g;
              const t = totals[s.code] || { a: 0, b: 0 };
              const surrAmt = k2(t.a - t.b);
              return (
                <React.Fragment key={s.code}>
                  {showGroup && (
                    <tr className="bg-slate-50/80 font-bold">
                      <td className="text-center">{toBnDigits(g)}</td>
                      <td>{SURRENDER_GROUP_LABELS[g] || ''}</td>
                      <td />
                      <td />
                      <td />
                      <td />
                    </tr>
                  )}
                  <tr>
                    <td className="text-center">{toBnDigits(s.code)}</td>
                    <td>{s.name}</td>
                    <td className="text-right">{formatInrBn(t.a)}</td>
                    <td className="text-right">{formatInrBn(t.b)}</td>
                    <td className="text-right font-bold">{formatInrBn(surrAmt)}</td>
                    <td>
                      {editMode ? (
                        <input
                          type="text"
                          value={draft[s.code] || ''}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, [s.code]: e.target.value }))
                          }
                          className="w-full min-w-[90px] border border-slate-300 rounded px-1.5 py-1"
                        />
                      ) : (
                        savedSurr[s.code] || ''
                      )}
                    </td>
                  </tr>
                </React.Fragment>
              );
            })}
            <tr className="bg-slate-50 font-bold">
              <td />
              <td>সর্বমোট=</td>
              <td className="text-right">{formatInrZeroBn(A)}</td>
              <td className="text-right">{formatInrZeroBn(B)}</td>
              <td className="text-right">{formatInrZeroBn(A - B)}</td>
              <td />
            </tr>
          </tbody>
        </table>

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 7. চাল ক্রয় (৪১২৪১০১) ও ব্যাংক চার্জ (৩২২১১০৮) চাহিদা
 * ============================================================================ */
export const ProcurementDemandView: React.FC<{
  kind: 'cal' | 'bnk';
  db: AllocationDatabase;
  fy: string;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onChangeFy?: (fy: string) => void;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ kind, db, fy, onSaveNotesPrefix, onChangeFy, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const prevFy = fyPrev(normFy);

  const savedRepNotes = useMemo(
    () => buildNotesPrefixMap(accounts.notes, normFy, 'rep:'),
    [accounts.notes, normFy]
  );
  const savedDemNotes = useMemo(
    () => buildNotesPrefixMap(accounts.notes, normFy, 'dem:'),
    [accounts.notes, normFy]
  );
  const prevRepNotes = useMemo(
    () => buildNotesPrefixMap(accounts.notes, prevFy, 'rep:'),
    [accounts.notes, prevFy]
  );

  const placeParts = (accounts.settings.signPlace || '').split(',').map((s) => s.trim());
  const defaultMon = savedRepNotes.month || 'জুন';

  const [editMode, setEditMode] = useState(false);
  const [draftDem, setDraftDem] = useState<Record<string, string>>({});

  useEffect(() => {
    setEditMode(false);
    setDraftDem({
      cal_dist: savedDemNotes.cal_dist || placeParts[1] || '',
      cal_upz: savedDemNotes.cal_upz || placeParts[0] || '',
      cal_paidArr: savedDemNotes.cal_paidArr || '',
      cal_remark: savedDemNotes.cal_remark || '',
      bnk_dist: savedDemNotes.bnk_dist || placeParts[1] || '',
      bnk_upz: savedDemNotes.bnk_upz || placeParts[0] || '',
      bnk_arrears: savedDemNotes.bnk_arrears || '',
      bnk_paidArr: savedDemNotes.bnk_paidArr || '',
      bnk_remark: savedDemNotes.bnk_remark || '',
    });
  }, [normFy, savedDemNotes]);

  const lsdProc = useMemo(
    () => getLsdProcurementByFyAndMonth(db.lsdKhamars || [], db.lsdReceiptSectors, normFy, defaultMon),
    [db.lsdKhamars, db.lsdReceiptSectors, normFy, defaultMon]
  );
  const otherFyProcs = useMemo(
    () => listLsdProcurementByOtherFys(db.lsdKhamars || [], db.lsdReceiptSectors, normFy),
    [db.lsdKhamars, db.lsdReceiptSectors, normFy]
  );
  const rates = useMemo(
    () => getProcurementRatesForFy(accounts.settings, normFy),
    [accounts.settings, normFy]
  );
  const reg2Totals = useMemo(
    () => computeReg2Totals(accounts.reg1, normFy),
    [accounts.reg1, normFy]
  );

  const repCalc = useMemo(
    () =>
      computeReimbursementValues({
        arDhan: accNum(savedRepNotes.ar_dhan),
        arChal: accNum(savedRepNotes.ar_chal),
        q: {
          bd: lsdProc.boroDhanMt,
          ad: lsdProc.amonDhanMt,
          bc: lsdProc.boroChalMt,
          ac: lsdProc.amonChalMt,
        },
        r: rates,
        reg2Totals,
      }),
    [savedRepNotes, lsdProc, rates, reg2Totals]
  );

  const demValues = useMemo(
    () => computeDemandSchedule(kind, repCalc, editMode ? draftDem : savedDemNotes),
    [kind, repCalc, draftDem, savedDemNotes, editMode]
  );

  const prevClosing = prevRepNotes.closing;
  const mismatch =
    prevClosing !== undefined && Math.abs(accNum(prevClosing) - repCalc.c5) > 0.01;

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `${kind === 'cal' ? 'Chal_Demand_4124101' : 'Bank_Charge_3221108'}_${normFy}`,
    onNotify,
    db.officer
  );

  const handleSave = () => {
    const merged = { ...savedDemNotes, ...draftDem };
    const res = onSaveNotesPrefix(normFy, 'dem:', merged);
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-600">
          পুনর্ভরণ রিপোর্টের মাস ({defaultMon}) ও এলএসডি সংগ্রহ ({toBnDigits(lsdProc.usedKhamars.length)}টি খামাল) থেকে স্বয়ংক্রিয়ভাবে হিসাবকৃত
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editMode ? (
            <>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setEditMode(true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>এডিট মোড</span>
              </button>
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ</span>
              </button>
            </>
          )}
        </div>
      </div>

      {((lsdProc.usedKhamars.length === 0 && otherFyProcs.length > 0) ||
        (lsdProc.boroChalMt === 0 &&
          lsdProc.amonChalMt === 0 &&
          otherFyProcs.some((o) => o.boroChalMt > 0 || o.amonChalMt > 0))) && (
        <div className="no-print rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            অন্য অর্থবছরে এলএসডি সংগ্রহ খামাল রয়েছে:{' '}
            {otherFyProcs
              .map(
                (o) =>
                  `${toBnDigits(o.fy)} (ধান ${formatMtfBn(o.boroDhanMt + o.amonDhanMt)}, চাল ${formatMtfBn(o.boroChalMt + o.amonChalMt)})`
              )
              .join(' | ')}
          </span>
          {onChangeFy && otherFyProcs[0] && (
            <button
              type="button"
              onClick={() => onChangeFy(otherFyProcs[0].fy)}
              className="rounded-lg border border-amber-300 bg-white hover:bg-amber-100 px-2.5 py-1 font-bold text-amber-900 cursor-pointer whitespace-nowrap"
            >
              {toBnDigits(otherFyProcs[0].fy)} অর্থবছর দেখুন
            </button>
          )}
        </div>
      )}

      {mismatch && (
        <div className="no-print rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            সতর্কতা: গত অর্থবছর ({toBnDigits(prevFy)}) জুন মাসের অপরিশোধিত বিল ছিল{' '}
            {formatInrZeroBn(accNum(prevClosing))}, কিন্তু চলতি বছরের বকেয়া {formatInrZeroBn(repCalc.c5)} — পুনর্ভরণ রিপোর্টে যাচাই করুন।
          </span>
        </div>
      )}

      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 overflow-x-auto"
        >
        <AccountsOfficialHeader
          officer={db.officer}
          office={accounts.settings.office}
          officeId={accounts.settings.officeId}
          fy={normFy}
          title={
            kind === 'cal' ? (
              <>
                ছক “ক”
                <br />
                {toBnDigits(normFy)} অর্থবছরে কোড নং- ৪১২৪১০১ এ চাল ক্রয় চাহিদা প্রেরণের ছক
              </>
            ) : (
              <>
                ছক “খ”
                <br />
                {toBnDigits(normFy)} অর্থবছরে অর্থনৈতিক কোড নং- ৩২২১১০৮ এ ব্যাংক চার্জ চাহিদা প্রেরণের ছক
              </>
            )
          }
        />

        {kind === 'cal' ? (
          <table className="official-table text-xs">
            <thead>
              <tr>
                <th rowSpan={2}>ক্রঃ নং</th>
                <th rowSpan={2}>জেলার নাম</th>
                <th rowSpan={2}>উপজেলার নাম</th>
                <th colSpan={3}>উপজেলায় অভ্যন্তরীণ ধান ও চাল সংগ্রহ বাবদ মোট বিল (টাকায়)</th>
                <th rowSpan={2}>{toBnDigits(normFy)} অর্থবছরে বরাদ্দকৃত টাকার পরিমাণ</th>
                <th colSpan={3}>এ পর্যন্ত পরিশোধিত টাকার পরিমাণ</th>
                <th rowSpan={2}>অব্যয়িত টাকার পরিমাণ (৭-১০)</th>
                <th rowSpan={2}>নতুন চাহিদার পরিমাণ (৬-৭)</th>
                <th rowSpan={2}>মন্তব্য</th>
              </tr>
              <tr>
                <th>চলতি বছরে সংগৃহীত ধান ও চালের মূল্য বাবদ বিল</th>
                <th>গত বছরের বকেয়া</th>
                <th>সর্বমোট (৪+৫)</th>
                <th>বকেয়া পরিশোধ</th>
                <th>চলতি বিল পরিশোধ</th>
                <th>সর্বমোট</th>
              </tr>
              <tr className="text-[11px] text-slate-500 text-center">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => (
                  <td key={i}>{toBnDigits(i)}</td>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr>
                <td className="text-center">{toBnDigits(1)}</td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.cal_dist || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, cal_dist: e.target.value })}
                      className="min-w-[80px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.cal_dist || ''
                  )}
                </td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.cal_upz || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, cal_upz: e.target.value })}
                      className="min-w-[80px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.cal_upz || ''
                  )}
                </td>
                {[4, 5, 6, 7].map((idx) => (
                  <td key={idx} className="text-right">
                    {formatInrPlainBn(demValues[idx])}
                  </td>
                ))}
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftDem.cal_paidArr || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, cal_paidArr: e.target.value })}
                      className="min-w-[75px] border border-slate-300 rounded px-1.5 py-1 text-right"
                    />
                  ) : (
                    formatInrPlainBn(demValues[8])
                  )}
                </td>
                {[9, 10, 11, 12].map((idx) => (
                  <td key={idx} className="text-right font-semibold">
                    {formatInrPlainBn(demValues[idx])}
                  </td>
                ))}
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.cal_remark || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, cal_remark: e.target.value })}
                      className="min-w-[85px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.cal_remark || ''
                  )}
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={3} className="text-center">
                  সর্বমোট=
                </td>
                {[4, 5, 6, 7, 8, 9, 10, 11, 12].map((idx) => (
                  <td key={idx} className="text-right">
                    {formatInrPlainBn(demValues[idx])}
                  </td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        ) : (
          <table className="official-table text-xs">
            <thead>
              <tr>
                <th rowSpan={2}>ক্রঃ নং</th>
                <th rowSpan={2}>জেলার নাম</th>
                <th rowSpan={2}>উপজেলার নাম</th>
                <th rowSpan={2}>চলতি অর্থবছরের ধান ও চাল ক্রয়ের পরিমাণ (টাকায়)</th>
                <th colSpan={3}>১% হারে ব্যাংক চার্জের চাহিদা</th>
                <th rowSpan={2}>{toBnDigits(normFy)} অর্থবছরে বরাদ্দকৃত টাকার পরিমাণ</th>
                <th colSpan={3}>এ পর্যন্ত পরিশোধিত টাকার পরিমাণ</th>
                <th rowSpan={2}>অব্যয়িত টাকার পরিমাণ (৮-১১)</th>
                <th rowSpan={2}>নতুন চাহিদার পরিমাণ (৭-৮)</th>
                <th rowSpan={2}>মন্তব্য</th>
              </tr>
              <tr>
                <th>চলতি বছর</th>
                <th>বকেয়া</th>
                <th>মোট</th>
                <th>বকেয়া পরিশোধ</th>
                <th>চলতি বিল পরিশোধ</th>
                <th>সর্বমোট</th>
              </tr>
              <tr className="text-[11px] text-slate-500 text-center">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map((i) => (
                  <td key={i}>{toBnDigits(i)}</td>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              <tr>
                <td className="text-center">{toBnDigits(1)}</td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.bnk_dist || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, bnk_dist: e.target.value })}
                      className="min-w-[80px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.bnk_dist || ''
                  )}
                </td>
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.bnk_upz || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, bnk_upz: e.target.value })}
                      className="min-w-[80px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.bnk_upz || ''
                  )}
                </td>
                <td className="text-right">{formatInrPlainBn(demValues[4])}</td>
                <td className="text-right">{formatInrPlainBn(demValues[5])}</td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftDem.bnk_arrears || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, bnk_arrears: e.target.value })}
                      className="min-w-[75px] border border-slate-300 rounded px-1.5 py-1 text-right"
                    />
                  ) : (
                    formatInrPlainBn(demValues[6])
                  )}
                </td>
                <td className="text-right font-semibold">{formatInrPlainBn(demValues[7])}</td>
                <td className="text-right">{formatInrPlainBn(demValues[8])}</td>
                <td className="text-right">
                  {editMode ? (
                    <input
                      type="text"
                      inputMode="decimal"
                      value={draftDem.bnk_paidArr || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, bnk_paidArr: e.target.value })}
                      className="min-w-[75px] border border-slate-300 rounded px-1.5 py-1 text-right"
                    />
                  ) : (
                    formatInrPlainBn(demValues[9])
                  )}
                </td>
                {[10, 11, 12, 13].map((idx) => (
                  <td key={idx} className="text-right font-semibold">
                    {formatInrPlainBn(demValues[idx])}
                  </td>
                ))}
                <td>
                  {editMode ? (
                    <input
                      type="text"
                      value={draftDem.bnk_remark || ''}
                      onChange={(e) => setDraftDem({ ...draftDem, bnk_remark: e.target.value })}
                      className="min-w-[85px] border border-slate-300 rounded px-1.5 py-1"
                    />
                  ) : (
                    draftDem.bnk_remark || ''
                  )}
                </td>
              </tr>
              <tr className="bg-slate-50 font-bold">
                <td colSpan={3} className="text-center">
                  সর্বমোট=
                </td>
                {[4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((idx) => (
                  <td key={idx} className="text-right">
                    {formatInrPlainBn(demValues[idx])}
                  </td>
                ))}
                <td />
              </tr>
            </tbody>
          </table>
        )}

        <AccountsSignBlock
          signName={accounts.settings.signName}
          signDesig={accounts.settings.signDesig}
          signPlace={accounts.settings.signPlace}
        />
        </div>
      </ReportZoomFrame>
    </div>
  );
};

/* ============================================================================
 * 8. মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী (`MexpView`)
 * ============================================================================ */
export const MexpView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  allowContentEdit?: boolean;
  onSaveMexpMonth: (monthEntry: AccountsMexpMonth) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({ db, fy, allowContentEdit = true, onSaveMexpMonth, onNotify }) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();

  const [month, setMonth] = useState<string>(() => currentMxMonth());
  const [editMode, setEditMode] = useState(false);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualSectorCode, setManualSectorCode] = useState('');
  const [manualAmount, setManualAmount] = useState('');

  const computed = useMemo(
    () => computeMexpState(accounts.mexp, normFy, month, accounts.sectors, accounts.bills),
    [accounts.mexp, normFy, month, accounts.sectors, accounts.bills]
  );

  type MexpDraftRow = AccountsMexpRow & { curStr?: string };
  const toMexpDraftRow = (r: AccountsMexpRow): MexpDraftRow => ({
    ...r,
    curStr: accNum(r.cur) > 0 ? formatEditableMoneyStr(r.cur) : '',
  });

  const [draftMeta, setDraftMeta] = useState<{ memo?: string; date?: string }>({});
  const [draftRows, setDraftRows] = useState<MexpDraftRow[]>([]);
  const [draftApproved, setDraftApproved] = useState<AccountsMexpApprovedBill[]>([]);

  useEffect(() => {
    setEditMode(false);
    setDraftMeta(computed.currentEntry.meta || {});
    setDraftRows(computed.rows.map(toMexpDraftRow));
    setDraftApproved((computed.currentEntry.approved || []).map((a) => ({ ...a })));
  }, [normFy, month, computed.currentEntry, computed.rows]);

  const activeRows = allowContentEdit && editMode ? draftRows : computed.rows;
  const activeMeta = editMode || !allowContentEdit ? draftMeta : computed.currentEntry.meta || {};

  const sectorNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of accounts.sectors) m.set(s.code, s.name);
    return m;
  }, [accounts.sectors]);

  const adjustRowAmount = (code: string, delta: number) => {
    const cleanCode = bnToEnDigits(code).trim();
    setDraftRows((prev) => {
      const idx = prev.findIndex((r) => bnToEnDigits(r.code).trim() === cleanCode);
      if (idx >= 0) {
        return prev.map((r, i) => {
          if (i !== idx) return r;
          const nextCur = Math.max(0, k2(accNum(r.cur) + delta));
          return { ...r, cur: nextCur, curStr: nextCur > 0 ? formatEditableMoneyStr(nextCur) : '' };
        });
      }
      if (delta <= 0) return prev;
      const nextCur = k2(delta);
      return [
        ...prev,
        {
          code: cleanCode,
          name: sectorNameByCode.get(cleanCode) || 'অন্যান্য খাত',
          cur: nextCur,
          curStr: nextCur > 0 ? formatEditableMoneyStr(nextCur) : '',
          note: '',
        },
      ];
    });
  };

  const handleApplyManualAdd = () => {
    if (!bnToEnDigits(manualSectorCode).trim()) {
      onNotify?.(false, 'অনুগ্রহ করে অর্থনৈতিক খাত নির্বাচন করুন।');
      return;
    }
    const amt = accNum(manualAmount);
    if (!amt) {
      onNotify?.(false, 'সঠিক টাকার পরিমাণ দিন।');
      return;
    }
    adjustRowAmount(manualSectorCode, amt);
    setManualAmount('');
    setManualSectorCode('');
    setShowManualModal(false);
    onNotify?.(true, 'খাতে টাকা যোগ হয়েছে।');
  };

  const handleResetToBills = () => {
    setDraftRows((prev) =>
      prev.map((r) => {
        const code = bnToEnDigits(r.code).trim();
        const liveAmt = accNum(computed.liveCurByCode[code] || 0);
        return {
          code,
          name: r.name,
          cur: liveAmt,
          curStr: liveAmt > 0 ? formatEditableMoneyStr(liveAmt) : '',
          note: r.note || '',
        };
      })
    );
    onNotify?.(
      true,
      'সকল খাতের ব্যয় «বিল উত্তোলন» অনুযায়ী রিসেট হয়েছে — স্থায়ী করতে «সব সেভ করুন» চাপুন।'
    );
  };

  const handleSave = () => {
    const normalizedRows: AccountsMexpRow[] = draftRows.map((r) => {
      const code = bnToEnDigits(r.code).trim();
      const liveAmt = accNum(computed.liveCurByCode[code] || 0);
      const curAmt = Math.max(0, k2(accNum(r.cur)));
      const delta = k2(curAmt - liveAmt);
      const isManual = Math.abs(delta) > 0.001;
      return {
        code,
        name: r.name,
        cur: curAmt,
        note: r.note || '',
        ...(isManual ? { manualV2: true, manualDelta: delta } : {}),
      };
    });
    const res = onSaveMexpMonth({
      id: `${normFy}::${month}`,
      fy: normFy,
      month,
      meta: draftMeta,
      rows: normalizedRows,
      approved: draftApproved,
    });
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  // Build grouped display model matching GAS `mxModel()`
  const groupedSections = useMemo(() => {
    const rowByCode = new Map<string, { row: AccountsMexpRow; idx: number }>();
    activeRows.forEach((r, idx) => rowByCode.set(bnToEnDigits(r.code).trim(), { row: r, idx }));
    const usedCodes = new Set<string>();
    const sections: Array<{
      g: string;
      rows: Array<{
        code: string;
        showCode: string;
        name: string;
        prev: number;
        cur: number;
        cum: number;
        note: string;
        idx: number;
        extra: boolean;
      }>;
    }> = [];

    for (const grp of MXL_GROUPS) {
      const list = grp.rows.map(([code, defName, displayCode]) => {
        usedCodes.add(code);
        const found = rowByCode.get(code);
        const prev = accNum(computed.cumPrev[code] || 0);
        const cur = found ? accNum(found.row.cur) : 0;
        return {
          code,
          showCode: displayCode || code,
          name: defName,
          prev,
          cur,
          cum: k2(prev + cur),
          note: found?.row.note || '',
          idx: found ? found.idx : -1,
          extra: false,
        };
      });
      sections.push({ g: grp.g, rows: list });
    }

    const extras: Array<{
      code: string;
      showCode: string;
      name: string;
      prev: number;
      cur: number;
      cum: number;
      note: string;
      idx: number;
      extra: boolean;
    }> = [];

    activeRows.forEach((r, idx) => {
      const c = bnToEnDigits(r.code).trim();
      if (usedCodes.has(c)) return;
      usedCodes.add(c);
      const prev = accNum(computed.cumPrev[c] || 0);
      const cur = accNum(r.cur);
      extras.push({
        code: c,
        showCode: c,
        name: sectorNameByCode.get(c) || r.name || 'অন্যান্য খাত',
        prev,
        cur,
        cum: k2(prev + cur),
        note: r.note || '',
        idx,
        extra: true,
      });
    });

    for (const c of Object.keys(computed.cumPrev)) {
      if (usedCodes.has(c) || !computed.cumPrev[c]) continue;
      const prev = accNum(computed.cumPrev[c]);
      extras.push({
        code: c,
        showCode: c,
        name: sectorNameByCode.get(c) || 'অন্যান্য খাত',
        prev,
        cur: 0,
        cum: prev,
        note: '',
        idx: -1,
        extra: true,
      });
    }

    if (extras.length > 0) {
      const targetSp = sections.find((s) => s.g.includes('বিশেষ কার্যক্রম'));
      if (targetSp) {
        targetSp.rows.push(...extras);
      } else {
        sections.push({ g: 'অন্যান্য খাত', rows: extras });
      }
    }
    return sections;
  }, [activeRows, computed.cumPrev, sectorNameByCode]);

  const grandSums = useMemo(() => {
    let p = 0;
    let c = 0;
    for (const s of groupedSections) {
      for (const r of s.rows) {
        p = k2(p + r.prev);
        c = k2(c + r.cur);
      }
    }
    return { p, c, t: k2(p + c) };
  }, [groupedSections]);

  const yrStr = mxYear(normFy, month);
  const officeParts = String(accounts.settings.office || '').split(',');
  const officeLine1 = officeParts[0] || '';
  const officeLine2 = officeParts.slice(1).join(',').trim();
  const mexpBaseFont = Math.min(20, Math.max(8, Number(db.officer.mexpFontSize ?? 12)));
  const mexpReportScale = Math.min(1.5, Math.max(0.7, Number(db.officer.reportFontScale ?? 100) / 100));
  const mexpTableScale = Math.min(1.5, Math.max(0.7, Number(db.officer.tableFontScale ?? 100) / 100));
  const mexpOutsidePx = Math.round(mexpBaseFont * mexpReportScale * 100) / 100;
  const mexpTablePx = Math.round(mexpBaseFont * mexpTableScale * 100) / 100;
  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Mexp_${month}_${yrStr}_${normFy}`,
    onNotify,
    db.officer,
    { outsidePx: mexpOutsidePx, tablePx: mexpTablePx },
    `মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী — ${month}/${toBnDigits(yrStr)}`
  );

  const handleSaveMetaOnly = () => {
    const res = onSaveMexpMonth({
      id: `${normFy}::${month}`,
      fy: normFy,
      month,
      meta: draftMeta,
      rows: computed.rows,
      approved: computed.currentEntry.approved || [],
    });
    onNotify?.(res.ok, res.ok ? 'মাসের তারিখ ও স্মারক সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-slate-700">হিসাবের মাস:</label>
          <select
            value={month}
            onChange={(e) => {
              setEditMode(false);
              setMonth(e.target.value);
            }}
            className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
          >
            {ACCOUNTS_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {!allowContentEdit && (
            <>
              <input
                type="text"
                value={draftMeta.memo || ''}
                onChange={(e) => setDraftMeta({ ...draftMeta, memo: e.target.value })}
                placeholder="স্মারক নং"
                className="min-h-[36px] w-36 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
              <input
                type="date"
                value={toHtmlDateInputValue(draftMeta.date)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setDraftMeta({ ...draftMeta, date: e.target.value })}
                className="min-h-[36px] w-36 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs cursor-pointer"
              />
              <button
                type="button"
                onClick={handleSaveMetaOnly}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>তারিখ ও স্মারক সেভ</span>
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allowContentEdit && editMode ? (
            <>
              <button
                type="button"
                onClick={() => setShowManualModal(true)}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                ম্যানুয়াল যোগ
              </button>
              <button
                type="button"
                onClick={handleResetToBills}
                className="min-h-[36px] rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 cursor-pointer"
              >
                বিল অনুযায়ী রিসেট
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              {allowContentEdit && (
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>এডিট মোড</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(false, true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ (১ পাতা)</span>
              </button>
            </>
          )}
        </div>
      </div>

      {computed.missMonths.length > 0 && (
        <div className="no-print rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 font-semibold">
          তথ্য: {computed.missMonths.join(', ')} মাসের ব্যয় সেভ করা নেই, তাই “পূর্ববর্তী মাস পর্যন্ত”
          কলামে সেগুলো ধরা হয়নি।
        </div>
      )}

      {computed.autoLinkedBillIds.length > 0 && (
        <div className="no-print rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs text-emerald-950 font-semibold">
          স্বয়ংক্রিয় হিসাব: এই মাসে উত্তোলনকৃত {toBnDigits(computed.autoLinkedBillIds.length)}টি বিল “বিল উত্তোলন” থেকে সরাসরি “চলতি মাসের প্রকৃত ব্যয়” কলামে যুক্ত হয়েছে।
        </div>
      )}

      {/* Printable Official Statement */}
      <ReportZoomFrame naturalWidthPx={794} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          style={
            {
              '--mexp-outside-font': `${mexpOutsidePx}px`,
              '--mexp-table-font': `${mexpTablePx}px`,
              fontSize: `${mexpOutsidePx}px`,
            } as React.CSSProperties
          }
          className="official-report-sheet official-report-sheet--mexp rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 overflow-x-auto"
        >
        <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-2">
          <div className="text-center leading-snug">
            <div className="font-bold">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</div>
            <div>{officeLine1}</div>
            {officeLine2 && <div>{officeLine2}</div>}
          </div>
        </OfficialDualLogoHeader>

        <div className="flex flex-wrap justify-between items-center gap-3 mb-1.5">
          <div>
            স্মারক নং :{' '}
            {editMode ? (
              <input
                type="text"
                value={activeMeta.memo || ''}
                onChange={(e) => setDraftMeta({ ...draftMeta, memo: e.target.value })}
                className="min-w-[220px] border border-slate-300 rounded px-2 py-1"
              />
            ) : (
              toBnDigits(activeMeta.memo || '................................')
            )}
          </div>
          <div>
            তারিখ:{' '}
            {editMode ? (
              <input
                type="date"
                value={toHtmlDateInputValue(activeMeta.date)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setDraftMeta({ ...draftMeta, date: e.target.value })}
                className="min-w-[140px] border border-slate-300 rounded px-2 py-1 bg-white cursor-pointer"
              />
            ) : (
              formatBnDate(normalizeAccountsDateStr(activeMeta.date)) || '................'
            )}
          </div>
        </div>

        <div className="font-semibold mb-1.5 leading-snug">
          বিষয়: মাসিক প্রকৃত ব্যয়ের হিসাব বিবরণী।
        </div>
        <div className="text-center font-bold whitespace-nowrap mb-2 leading-snug">
          <span>অর্থবছর - {toBnDigits(normFy)}</span>
          <span className="inline-block w-6" aria-hidden="true" />
          <span>হিসাবের মাস: {month}/{toBnDigits(yrStr)}</span>
        </div>

        <table className="official-table">
          <thead>
            <tr>
              <th>অর্থনৈতিক খাতের বিবরণ</th>
              <th>কোড নং</th>
              <th>পূর্ববর্তী মাস পর্যন্ত প্রকৃত ব্যয়</th>
              <th>
                চলতি মাসের প্রকৃত ব্যয় ({month}/{toBnDigits(yrStr)} খ্রিঃ)
              </th>
              <th>
                ক্রমপুঞ্জিত প্রকৃত ব্যয় (জুলাই/{toBnDigits(normFy.slice(2, 4))} হতে {month}/
                {toBnDigits(yrStr.slice(2))})
              </th>
              <th>মন্তব্য</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {groupedSections.map((grp) => {
              const visibleRows = grp.rows.filter(
                (r) => editMode || !r.extra || r.prev || r.cur || r.cum || r.note
              );
              return (
                <React.Fragment key={grp.g}>
                  <tr className="bg-slate-100/80 font-bold">
                    <td colSpan={6}>{grp.g}</td>
                  </tr>
                  {visibleRows.map((r) => (
                    <tr key={r.code}>
                      <td>{r.name}</td>
                      <td className="text-center">{toBnDigits(r.showCode)}</td>
                      <td className="text-right">{r.prev ? formatInrZeroBn(r.prev) : ''}</td>
                      <td className="text-right">
                        {editMode && r.idx >= 0 ? (
                          <input
                            type="text"
                            inputMode="decimal"
                            value={draftRows[r.idx]?.curStr ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value;
                              setDraftRows((prev) =>
                                prev.map((row, i) =>
                                  i === r.idx ? { ...row, curStr: raw, cur: accNum(raw) } : row
                                )
                              );
                            }}
                            className="w-full min-w-[90px] border border-slate-300 rounded px-1.5 py-0.5 text-right"
                          />
                        ) : r.cur ? (
                          formatInrZeroBn(r.cur)
                        ) : (
                          ''
                        )}
                      </td>
                      <td className="text-right font-semibold">
                        {r.cum ? formatInrZeroBn(r.cum) : ''}
                      </td>
                      <td>
                        {editMode && r.idx >= 0 ? (
                          <input
                            type="text"
                            value={draftRows[r.idx]?.note || ''}
                            onChange={(e) =>
                              setDraftRows((prev) =>
                                prev.map((row, i) =>
                                  i === r.idx ? { ...row, note: e.target.value } : row
                                )
                              )
                            }
                            className="w-full min-w-[85px] border border-slate-300 rounded px-1.5 py-0.5"
                          />
                        ) : (
                          r.note
                        )}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
            <tr className="bg-slate-50 font-bold">
              <td colSpan={2}>সর্বমোট:</td>
              <td className="text-right">{formatInrZeroBn(grandSums.p)}</td>
              <td className="text-right">{formatInrZeroBn(grandSums.c)}</td>
              <td className="text-right">{formatInrZeroBn(grandSums.t)}</td>
              <td />
            </tr>
          </tbody>
        </table>

        <div className="flex flex-wrap justify-between items-end gap-4 mt-5">
          <div className="leading-relaxed">
            <div className="font-bold">প্রাপক:</div>
            <div>{accounts.settings.rcptName}</div>
            <div>{accounts.settings.rcptDesig}</div>
          </div>
          <AccountsSignBlock
            signName={accounts.settings.signName}
            signDesig={accounts.settings.signDesig}
            signPlace={accounts.settings.signPlace}
            className="mt-0 text-right leading-relaxed"
          />
        </div>
        </div>
      </ReportZoomFrame>

      {/* Manual Add Modal */}
      {showManualModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setShowManualModal(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white p-4 space-y-3 shadow-xl border border-slate-200 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="text-sm font-bold text-slate-900">ম্যানুয়াল খাত যোগ</h4>
            <div>
              <label className="block font-bold text-slate-700 mb-1">অর্থনৈতিক খাত</label>
              <select
                value={manualSectorCode}
                onChange={(e) => setManualSectorCode(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-300 px-2.5 py-1.5 font-bold"
              >
                <option value="">-- অর্থনৈতিক খাত নির্বাচন করুন --</option>
                {accounts.sectors.map((s) => (
                  <option key={s.code} value={s.code}>
                    {toBnDigits(s.code)} — {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">টাকার পরিমাণ</label>
              <input
                type="text"
                inputMode="decimal"
                value={manualAmount}
                onChange={(e) => setManualAmount(e.target.value)}
                placeholder="০"
                className="w-full min-h-[38px] rounded-xl border border-slate-300 px-2.5 py-1.5 font-bold tabular-nums"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowManualModal(false)}
                className="rounded-xl border border-slate-300 px-3 py-1.5 font-bold cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleApplyManualAdd}
                className="rounded-xl bg-[#E2136E] text-white px-4 py-1.5 font-bold cursor-pointer"
              >
                যোগ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * 9. পুনর্ভরণ রিপোর্ট (`ReimbursementReportView`) — এলএসডি সংগ্রহ লিংকসহ
 * ============================================================================ */
export const ReimbursementReportView: React.FC<{
  db: AllocationDatabase;
  fy: string;
  allowContentEdit?: boolean;
  onSaveNotesPrefix: (fy: string, prefix: string, values: Record<string, string>) => ActionResult;
  onSaveProcRatesForFy?: (fy: string, rates: AccountsProcurementRates) => ActionResult;
  onChangeFy?: (fy: string) => void;
  onNotify?: (ok: boolean, text: string) => void;
}> = ({
  db,
  fy,
  allowContentEdit = true,
  onSaveNotesPrefix,
  onSaveProcRatesForFy,
  onChangeFy,
  onNotify,
}) => {
  const accounts = useMemo(() => ensureAccountsData(db.accounts, db.officer), [db.accounts, db.officer]);
  const normFy = bnToEnDigits(fy).trim();
  const prevFy = fyPrev(normFy);

  const savedRep = useMemo(
    () => buildNotesPrefixMap(accounts.notes, normFy, 'rep:'),
    [accounts.notes, normFy]
  );
  const prevRep = useMemo(
    () => buildNotesPrefixMap(accounts.notes, prevFy, 'rep:'),
    [accounts.notes, prevFy]
  );
  const reg2Totals = useMemo(
    () => computeReg2Totals(accounts.reg1, normFy),
    [accounts.reg1, normFy]
  );
  const placeParts = (accounts.settings.signPlace || '').split(',').map((s) => s.trim());

  const [month, setMonth] = useState<string>(() => savedRep.month || 'জুন');
  const [editMode, setEditMode] = useState(false);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [showInlineRates, setShowInlineRates] = useState(false);
  const [inlineRatesDraft, setInlineRatesDraft] = useState<
    Record<'bd' | 'ad' | 'bc' | 'ac', string>
  >({
    bd: '',
    ad: '',
    bc: '',
    ac: '',
  });

  const activeRates = useMemo(
    () => getProcurementRatesForFy(accounts.settings, normFy),
    [accounts.settings, normFy]
  );

  useEffect(() => {
    setInlineRatesDraft({
      bd: accNum(activeRates.bd) > 0 ? formatEditableMoneyStr(activeRates.bd) : '',
      ad: accNum(activeRates.ad) > 0 ? formatEditableMoneyStr(activeRates.ad) : '',
      bc: accNum(activeRates.bc) > 0 ? formatEditableMoneyStr(activeRates.bc) : '',
      ac: accNum(activeRates.ac) > 0 ? formatEditableMoneyStr(activeRates.ac) : '',
    });
  }, [activeRates]);

  useEffect(() => {
    setEditMode(false);
    setMonth(savedRep.month || 'জুন');
    setDraft({
      memo: savedRep.memo || '',
      date: savedRep.date || '',
      upz: savedRep.upz || placeParts[0] || '',
      ar_dhan: savedRep.ar_dhan || '',
      ar_chal: savedRep.ar_chal || '',
      rcpt:
        savedRep.rcpt ||
        `জেলা খাদ্য নিয়ন্ত্রক${placeParts[1] ? `, ${placeParts[1]}` : ''}`,
    });
  }, [normFy, savedRep, activeRates]);

  const effSectors = useMemo(
    () =>
      db.lsdReceiptSectors && db.lsdReceiptSectors.length > 0
        ? db.lsdReceiptSectors
        : DEFAULT_LSD_RECEIPT_SECTORS,
    [db.lsdReceiptSectors]
  );

  // Pull farmer/internal procurement ONLY from LSD khamars within [FY Start .. Month End]
  // Strictly excludes ভি ইনভয়েস, ফলিত, বদলি, and গম
  const lsdProc = useMemo(
    () => getLsdProcurementByFyAndMonth(db.lsdKhamars || [], effSectors, normFy, month),
    [db.lsdKhamars, effSectors, normFy, month]
  );

  const fullFyProc = useMemo(
    () => getLsdProcurementByFyAndMonth(db.lsdKhamars || [], effSectors, normFy, 'জুন'),
    [db.lsdKhamars, effSectors, normFy]
  );

  const otherFyProcs = useMemo(
    () => listLsdProcurementByOtherFys(db.lsdKhamars || [], effSectors, normFy),
    [db.lsdKhamars, effSectors, normFy]
  );

  const rep = useMemo(
    () =>
      computeReimbursementValues({
        arDhan: accNum(allowContentEdit && editMode ? draft.ar_dhan : savedRep.ar_dhan),
        arChal: accNum(allowContentEdit && editMode ? draft.ar_chal : savedRep.ar_chal),
        q: {
          bd: lsdProc.boroDhanMt,
          ad: lsdProc.amonDhanMt,
          bc: lsdProc.boroChalMt,
          ac: lsdProc.amonChalMt,
        },
        r: activeRates,
        reg2Totals,
      }),
    [allowContentEdit, editMode, draft.ar_dhan, draft.ar_chal, savedRep, lsdProc, activeRates, reg2Totals]
  );

  const cardBreakdown = useMemo(() => {
    const bdAmt = k2(lsdProc.boroDhanMt * accNum(activeRates.bd));
    const adAmt = k2(lsdProc.amonDhanMt * accNum(activeRates.ad));
    const bcAmt = k2(lsdProc.boroChalMt * accNum(activeRates.bc));
    const acAmt = k2(lsdProc.amonChalMt * accNum(activeRates.ac));
    return { bdAmt, adAmt, bcAmt, acAmt };
  }, [lsdProc, activeRates]);

  const missingRateExists =
    (lsdProc.boroDhanMt > 0 && accNum(activeRates.bd) <= 0) ||
    (lsdProc.amonDhanMt > 0 && accNum(activeRates.ad) <= 0) ||
    (lsdProc.boroChalMt > 0 && accNum(activeRates.bc) <= 0) ||
    (lsdProc.amonChalMt > 0 && accNum(activeRates.ac) <= 0);

  const prevClosing = prevRep.closing;
  const hasClosingMismatch =
    prevClosing !== undefined && Math.abs(accNum(prevClosing) - rep.c5) > 0.01;
  const yrStr = mxYear(normFy, month);

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    `Reimbursement_${month}_${yrStr}_${normFy}`,
    onNotify,
    db.officer
  );

  const handleSave = () => {
    const nextNotes: Record<string, string> = {
      ...savedRep,
      ...draft,
      month,
    };
    if (month === 'জুন') {
      nextNotes.closing = String(rep.c15);
    }
    const res = onSaveNotesPrefix(normFy, 'rep:', nextNotes);
    if (res.ok) setEditMode(false);
    onNotify?.(res.ok, res.ok ? res.message || 'সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  const handleSaveMetaOnly = () => {
    const nextNotes: Record<string, string> = {
      ...savedRep,
      memo: draft.memo || '',
      date: draft.date || '',
      month,
    };
    if (month === 'জুন') {
      nextNotes.closing = String(rep.c15);
    }
    const res = onSaveNotesPrefix(normFy, 'rep:', nextNotes);
    onNotify?.(res.ok, res.ok ? 'মাসের তারিখ ও স্মারক সেভ হয়েছে।' : res.error || 'ত্রুটি');
  };

  return (
    <div className="space-y-3">
      {/* Top Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="font-bold text-slate-700">প্রতিবেদনাধীন মাস:</label>
          <select
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="min-h-[38px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold"
          >
            {ACCOUNTS_MONTHS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          {!allowContentEdit && (
            <>
              <input
                type="text"
                value={draft.memo || ''}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
                placeholder="স্মারক নং"
                className="min-h-[36px] w-40 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
              <input
                type="date"
                value={toHtmlDateInputValue(draft.date)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className="min-h-[36px] w-36 rounded-xl border border-slate-300 bg-white px-2.5 py-1 text-xs cursor-pointer"
              />
              <button
                type="button"
                onClick={handleSaveMetaOnly}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>তারিখ ও স্মারক সেভ</span>
              </button>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {allowContentEdit && editMode ? (
            <>
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                <span>সব সেভ করুন</span>
              </button>
              <button
                type="button"
                onClick={() => setEditMode(false)}
                className="min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 cursor-pointer"
              >
                বাতিল
              </button>
            </>
          ) : (
            <>
              {allowContentEdit && (
                <button
                  type="button"
                  onClick={() => setEditMode(true)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  <span>এডিট মোড</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => triggerSafePrint()}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5 text-[#E2136E]" />
                <span>প্রিন্ট / PDF</span>
              </button>
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => void downloadPdf(true, true)}
                className="min-h-[36px] inline-flex items-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>পিডিএফ (১ পাতা)</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* LSD Live Quantity + Taka Strip */}
      <div className="no-print grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs tabular-nums">
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="text-[11px] font-bold text-slate-500">অভ্যন্তরীণ বোরো সংগ্রহ (ধান)</div>
          <div className="font-bold text-slate-900 mt-0.5">{formatMtfBn(lsdProc.boroDhanMt)}</div>
          <div className="text-[11px] text-slate-600">দর: {formatInrZeroBn(activeRates.bd)}/মে.টন</div>
          <div className="text-[11px] font-bold text-[#E2136E] mt-0.5">
            হিসাব: {formatInrZeroBn(cardBreakdown.bdAmt)} ৳
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="text-[11px] font-bold text-slate-500">অভ্যন্তরীণ আমন সংগ্রহ (ধান)</div>
          <div className="font-bold text-slate-900 mt-0.5">{formatMtfBn(lsdProc.amonDhanMt)}</div>
          <div className="text-[11px] text-slate-600">দর: {formatInrZeroBn(activeRates.ad)}/মে.টন</div>
          <div className="text-[11px] font-bold text-[#E2136E] mt-0.5">
            হিসাব: {formatInrZeroBn(cardBreakdown.adAmt)} ৳
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
          <div className="text-[11px] font-bold text-emerald-800">অভ্যন্তরীণ বোরো সংগ্রহ (চাল)</div>
          <div className="font-bold text-slate-900 mt-0.5">{formatMtfBn(lsdProc.boroChalMt)}</div>
          <div className="text-[11px] text-slate-600">দর: {formatInrZeroBn(activeRates.bc)}/মে.টন</div>
          <div className="text-[11px] font-bold text-emerald-800 mt-0.5">
            হিসাব: {formatInrZeroBn(cardBreakdown.bcAmt)} ৳
          </div>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-2.5">
          <div className="text-[11px] font-bold text-emerald-800">অভ্যন্তরীণ আমন সংগ্রহ (চাল)</div>
          <div className="font-bold text-slate-900 mt-0.5">{formatMtfBn(lsdProc.amonChalMt)}</div>
          <div className="text-[11px] text-slate-600">দর: {formatInrZeroBn(activeRates.ac)}/মে.টন</div>
          <div className="text-[11px] font-bold text-emerald-800 mt-0.5">
            হিসাব: {formatInrZeroBn(cardBreakdown.acAmt)} ৳
          </div>
        </div>
      </div>

      {missingRateExists && (
        <div className="no-print rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold">
              {toBnDigits(normFy)} অর্থবছরের ধান/চালের সংগ্রহ দর ০ টাকা রয়েছে — টাকার হিসাব পেতে সংগ্রহ দর সেট করুন।
            </span>
            {onSaveProcRatesForFy && (
              <button
                type="button"
                onClick={() => setShowInlineRates((v) => !v)}
                className="rounded-lg border border-amber-400 bg-white hover:bg-amber-100 px-2.5 py-1 font-bold text-amber-900 cursor-pointer"
              >
                {showInlineRates ? 'বন্ধ করুন' : 'এখানেই দর সেট করুন'}
              </button>
            )}
          </div>
          {showInlineRates && onSaveProcRatesForFy && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-amber-200 items-end">
              {(
                [
                  ['bd', 'বোরো ধান দর'],
                  ['ad', 'আমন ধান দর'],
                  ['bc', 'বোরো চাল দর'],
                  ['ac', 'আমন চাল দর'],
                ] as const
              ).map(([rk, lbl]) => (
                <div key={rk}>
                  <label className="block text-[11px] font-bold text-amber-900 mb-0.5">{lbl}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={inlineRatesDraft[rk] ?? ''}
                    onChange={(e) =>
                      setInlineRatesDraft({ ...inlineRatesDraft, [rk]: e.target.value })
                    }
                    placeholder="৳/মে.টন"
                    className="w-full min-h-[34px] rounded-lg border border-amber-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                  />
                </div>
              ))}
              <button
                type="button"
                onClick={() => {
                  const parsedRates: AccountsProcurementRates = {
                    bd: k2(accNum(inlineRatesDraft.bd)),
                    ad: k2(accNum(inlineRatesDraft.ad)),
                    bc: k2(accNum(inlineRatesDraft.bc)),
                    ac: k2(accNum(inlineRatesDraft.ac)),
                  };
                  const res = onSaveProcRatesForFy(normFy, parsedRates);
                  onNotify?.(res.ok, res.ok ? res.message || 'দর সেভ হয়েছে।' : res.error || 'ত্রুটি');
                  if (res.ok) setShowInlineRates(false);
                }}
                className="min-h-[34px] rounded-lg bg-amber-700 hover:bg-amber-800 px-3 py-1 font-bold text-white cursor-pointer"
              >
                দর সেভ করুন
              </button>
            </div>
          )}
        </div>
      )}

      {month !== 'জুন' && fullFyProc.usedKhamars.length > lsdProc.usedKhamars.length && (
        <div className="no-print rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2 text-xs text-sky-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            তথ্য: বর্তমানে <strong>“{month}”</strong> মাস পর্যন্ত হিসাব দেখানো হচ্ছে (মোট{' '}
            {toBnDigits(lsdProc.usedKhamars.length)}টি সংগ্রহ খামাল)। পুরো{' '}
            {toBnDigits(normFy)} অর্থবছরের <strong>“জুন”</strong> মাস পর্যন্ত{' '}
            <strong>{toBnDigits(fullFyProc.usedKhamars.length)}টি</strong> সংগ্রহ খামাল রয়েছে।
          </span>
          <button
            type="button"
            onClick={() => setMonth('জুন')}
            className="rounded-lg border border-sky-300 bg-white hover:bg-sky-100 px-2.5 py-1 font-bold text-sky-900 cursor-pointer whitespace-nowrap"
          >
            জুন পর্যন্ত পুরো অর্থবছর দেখুন
          </button>
        </div>
      )}

      {((lsdProc.usedKhamars.length === 0 && otherFyProcs.length > 0) ||
        (lsdProc.boroChalMt === 0 &&
          lsdProc.amonChalMt === 0 &&
          otherFyProcs.some((o) => o.boroChalMt > 0 || o.amonChalMt > 0))) && (
        <div className="no-print rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            অন্য অর্থবছরের এলএসডি সংগ্রহ খামাল পাওয়া গেছে:{' '}
            {otherFyProcs
              .map(
                (o) =>
                  `${toBnDigits(o.fy)} (ধান ${formatMtfBn(o.boroDhanMt + o.amonDhanMt)}, চাল ${formatMtfBn(o.boroChalMt + o.amonChalMt)})`
              )
              .join(' | ')}
          </span>
          {onChangeFy && otherFyProcs[0] && (
            <button
              type="button"
              onClick={() => onChangeFy(otherFyProcs[0].fy)}
              className="rounded-lg border border-amber-300 bg-white hover:bg-amber-100 px-2.5 py-1 font-bold text-amber-900 cursor-pointer whitespace-nowrap"
            >
              {toBnDigits(otherFyProcs[0].fy)} অর্থবছরে দেখুন
            </button>
          )}
        </div>
      )}

      {hasClosingMismatch && (
        <div className="no-print rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-bold text-amber-950 flex items-center gap-2">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            মিল নেই: গত অর্থবছর ({toBnDigits(prevFy)}) জুন মাসের অপরিশোধিত বিল ছিল{' '}
            {formatInrZeroBn(accNum(prevClosing))}, আর এখানে কলাম ৫-এ মোট বকেয়া হচ্ছে{' '}
            {formatInrZeroBn(rep.c5)}।
          </span>
        </div>
      )}

      {/* Printable Official 15-Column Reimbursement Report */}
      <ReportZoomFrame naturalWidthPx={1123} zoomPct={FIXED_REPORT_ZOOM_PCT} disabled={editMode}>
        <div
          ref={sheetRef}
          className="official-report-sheet rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 overflow-x-auto text-xs"
        >
        <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-3">
          <div className="text-center leading-relaxed">
            <div className="text-sm sm:text-base font-bold">গণপ্রজাতন্ত্রী বাংলাদেশ সরকার</div>
            <div>{accounts.settings.office}</div>
          </div>
        </OfficialDualLogoHeader>

        <div className="flex flex-wrap justify-between items-center gap-3 mb-2">
          <div>
            স্মারক নং -{' '}
            {allowContentEdit && editMode ? (
              <input
                type="text"
                value={draft.memo || ''}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
                className="min-w-[220px] border border-slate-300 rounded px-2 py-1"
              />
            ) : (
              toBnDigits(draft.memo || '................................')
            )}
          </div>
          <div>
            তারিখঃ{' '}
            {allowContentEdit && editMode ? (
              <input
                type="text"
                value={draft.date || ''}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                className="min-w-[110px] border border-slate-300 rounded px-2 py-1"
              />
            ) : (
              toBnDigits(draft.date || '................')
            )}
          </div>
        </div>

        <p className="font-semibold mb-3 leading-relaxed">
          বিষয়ঃ পূনর্ভরণ রিপোর্ট - মাসের নামঃ {month}/{toBnDigits(yrStr)} খ্রি. অর্থবছরঃ{' '}
          {toBnDigits(normFy)}
          <br />
          অফিস আইডি নং-{toBnDigits(accounts.settings.officeId || '------')}
        </p>

        <table className="official-table official-table--compact text-[11px]">
          <thead>
            <tr>
              <th rowSpan={3}>ক্রঃ নং</th>
              <th rowSpan={3}>উপজেলার নাম</th>
              <th colSpan={3}>পূর্ববর্তী অর্থবছরের বকেয়ার পরিমাণ (টাকায়)</th>
              <th colSpan={5}>
                চলতি অর্থবছরের প্রতিবেদনাধীন মাস পর্যন্ত সংগৃহীত খাদ্যশস্যের পরিমাণ ও মূল্য
              </th>
              <th rowSpan={3}>
                পূর্ববর্তী অর্থবছরের বকেয়াসহ প্রতিবেদনাধীন মাস পর্যন্ত সংগৃহীত খাদ্যশস্যের মোট (টাকায়)
              </th>
              <th rowSpan={3}>চলতি অর্থবছরে প্রাপ্ত বরাদ্দের পরিমাণ (টাকায়)</th>
              <th rowSpan={3}>এ পর্যন্ত পরিশোধিত অর্থের পরিমাণ (টাকায়)</th>
              <th rowSpan={3}>বর্তমানে অব্যয়িত অর্থের পরিমাণ (টাকায়)</th>
              <th rowSpan={3}>অপরিশোধিত পুনর্ভরণ বিলের পরিমাণ (টাকায়)</th>
            </tr>
            <tr>
              <th rowSpan={2}>ধান</th>
              <th rowSpan={2}>চাল</th>
              <th rowSpan={2}>মোট</th>
              <th colSpan={2}>পরিমাণ (মে.টন)</th>
              <th colSpan={3}>মূল্য (টাকায়)</th>
            </tr>
            <tr>
              <th>ধান</th>
              <th>চাল</th>
              <th>ধান</th>
              <th>চাল</th>
              <th>মোট</th>
            </tr>
            <tr className="text-[10px] text-slate-500 text-center">
              {[
                '১',
                '২',
                '৩',
                '৪',
                '৫(৩+৪)',
                '৬',
                '৭',
                '৮',
                '৯',
                '১০(৮+৯)',
                '১১(৫+১০)',
                '১২',
                '১৩',
                '১৪(১২-১৩)',
                '১৫(১১-১৩)',
              ].map((lbl) => (
                <td key={lbl}>{lbl}</td>
              ))}
            </tr>
          </thead>
          <tbody className="tabular-nums">
            <tr>
              <td className="text-center">{toBnDigits(1)}</td>
              <td>
                {allowContentEdit && editMode ? (
                  <input
                    type="text"
                    value={draft.upz || ''}
                    onChange={(e) => setDraft({ ...draft, upz: e.target.value })}
                    className="min-w-[85px] border border-slate-300 rounded px-1 py-0.5"
                  />
                ) : (
                  draft.upz || ''
                )}
              </td>
              <td className="text-right">
                {allowContentEdit && editMode ? (
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.ar_dhan || ''}
                    onChange={(e) => setDraft({ ...draft, ar_dhan: e.target.value })}
                    className="min-w-[65px] border border-slate-300 rounded px-1 py-0.5 text-right"
                  />
                ) : (
                  formatInrBn(rep.c3, true)
                )}
              </td>
              <td className="text-right">
                {allowContentEdit && editMode ? (
                  <input
                    type="text"
                    inputMode="decimal"
                    value={draft.ar_chal || ''}
                    onChange={(e) => setDraft({ ...draft, ar_chal: e.target.value })}
                    className="min-w-[65px] border border-slate-300 rounded px-1 py-0.5 text-right"
                  />
                ) : (
                  formatInrBn(rep.c4, true)
                )}
              </td>
              <td className="text-right font-semibold">{formatInrBn(rep.c5, true)}</td>
              <td className="text-right">{formatMtfBn(rep.c6)}</td>
              <td className="text-right">{formatMtfBn(rep.c7)}</td>
              <td className="text-right">{formatInrBn(rep.c8, true)}</td>
              <td className="text-right">{formatInrBn(rep.c9, true)}</td>
              <td className="text-right font-semibold">{formatInrBn(rep.c10, true)}</td>
              <td className="text-right font-bold">{formatInrBn(rep.c11, true)}</td>
              <td className="text-right">{formatInrBn(rep.c12, true)}</td>
              <td className="text-right">{formatInrBn(rep.c13, true)}</td>
              <td className="text-right">{formatInrBn(rep.c14, true)}</td>
              <td className="text-right font-bold text-[#E2136E]">
                {formatInrBn(rep.c15, true)}
              </td>
            </tr>
            <tr className="bg-slate-50 font-bold">
              <td colSpan={2} className="text-center">
                মোট
              </td>
              <td className="text-right">{formatInrBn(rep.c3, true)}</td>
              <td className="text-right">{formatInrBn(rep.c4, true)}</td>
              <td className="text-right">{formatInrBn(rep.c5, true)}</td>
              <td className="text-right">{formatMtfBn(rep.c6)}</td>
              <td className="text-right">{formatMtfBn(rep.c7)}</td>
              <td className="text-right">{formatInrBn(rep.c8, true)}</td>
              <td className="text-right">{formatInrBn(rep.c9, true)}</td>
              <td className="text-right">{formatInrBn(rep.c10, true)}</td>
              <td className="text-right">{formatInrBn(rep.c11, true)}</td>
              <td className="text-right">{formatInrBn(rep.c12, true)}</td>
              <td className="text-right">{formatInrBn(rep.c13, true)}</td>
              <td className="text-right">{formatInrBn(rep.c14, true)}</td>
              <td className="text-right">{formatInrBn(rep.c15, true)}</td>
            </tr>
          </tbody>
        </table>

        <div className="flex flex-wrap justify-between items-end gap-4 mt-8">
          <div>
            <div className="font-bold">প্রাপকঃ</div>
            {allowContentEdit && editMode ? (
              <input
                type="text"
                value={draft.rcpt || ''}
                onChange={(e) => setDraft({ ...draft, rcpt: e.target.value })}
                className="mt-1 min-w-[240px] border border-slate-300 rounded px-2 py-1"
              />
            ) : (
              <div>{draft.rcpt || ''}</div>
            )}
          </div>
          <AccountsSignBlock
            signName={accounts.settings.signName}
            signDesig={accounts.settings.signDesig}
            signPlace={accounts.settings.signPlace}
          />
        </div>
        </div>
      </ReportZoomFrame>

      {/* Breakdown of included LSD Procurement Khamals */}
      <div className="no-print rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
            <FileSpreadsheet className="h-4 w-4 text-[#E2136E]" />
            <span>এলএসডি থেকে প্রাপ্ত ধান ও চাল সংগ্রহ খামালের তালিকা ({toBnDigits(lsdProc.usedKhamars.length)}টি)</span>
          </h4>
          <span className="text-[11px] text-slate-500">
            অভ্যন্তরীণ বোরো/আমন সংগ্রহের মোট প্রাপ্তি ধরা হয়েছে — ভি ইনভয়েস, ফলিত, বদলি ও গম বাদ।
          </span>
        </div>

        {lsdProc.usedKhamars.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-xs text-slate-500">
            {toBnDigits(normFy)} অর্থবছরের {month} মাস পর্যন্ত এলএসডি শাখায় কোনো বোরো/আমন ধান বা চাল সংগ্রহ খামাল এন্ট্রি পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                  <th className="py-2 px-3 text-left font-bold">তারিখ</th>
                  <th className="py-2 px-3 text-left font-bold">খামাল নং</th>
                  <th className="py-2 px-3 text-left font-bold">খাত (মৌসুম)</th>
                  <th className="py-2 px-3 text-center font-bold">পণ্য</th>
                  <th className="py-2 px-3 text-right font-bold">প্রাপ্তি (মে.টন)</th>
                  <th className="py-2 px-3 text-right font-bold">দর (৳/মে.টন)</th>
                  <th className="py-2 px-3 text-right font-bold">মোট টাকা</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {lsdProc.usedKhamars.map((k) => {
                  const comm = normLsdCommodity(k.commodity);
                  const season = detectSeasonFromKhamar(k, effSectors);
                  const unitRate =
                    comm === 'ধান'
                      ? season === 'boro'
                        ? accNum(activeRates.bd)
                        : accNum(activeRates.ad)
                      : season === 'boro'
                        ? accNum(activeRates.bc)
                        : accNum(activeRates.ac);
                  const qty = Number(k.initialQty) || 0;
                  const amt = k2(qty * unitRate);
                  return (
                    <tr key={k.id}>
                      <td className="py-2 px-3">{toBnDigits(k.receiptDate)}</td>
                      <td className="py-2 px-3 font-bold text-slate-900">{k.khamarNo}</td>
                      <td className="py-2 px-3">
                        {k.sectorName || (season === 'boro' ? 'অভ্যন্তরীণ বোরো সংগ্রহ' : 'অভ্যন্তরীণ আমন সংগ্রহ')}{' '}
                        <span className="text-[10px] text-slate-500">
                          ({season === 'boro' ? 'বোরো' : 'আমন'})
                        </span>
                      </td>
                      <td className="py-2 px-3 text-center font-bold text-[#E2136E]">{comm || k.commodity}</td>
                      <td className="py-2 px-3 text-right font-bold">{toBnDigits(qty.toFixed(3))}</td>
                      <td className="py-2 px-3 text-right text-slate-600">{formatInrZeroBn(unitRate)}</td>
                      <td className="py-2 px-3 text-right font-bold text-slate-900">{formatInrBn(amt, true)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold tabular-nums">
                  <td colSpan={4} className="py-2 px-3 text-right text-slate-700">
                    সর্বমোট (ধান {formatMtfBn(rep.c6)} মে.টন + চাল {formatMtfBn(rep.c7)} মে.টন):
                  </td>
                  <td className="py-2 px-3 text-right text-slate-900">
                    {toBnDigits((rep.c6 + rep.c7).toFixed(3))}
                  </td>
                  <td className="py-2 px-3" />
                  <td className="py-2 px-3 text-right text-[#E2136E]">
                    {formatInrZeroBn(rep.c10)} ৳
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
