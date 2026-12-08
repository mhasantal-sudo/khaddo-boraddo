import React, { useEffect, useMemo, useState } from 'react';
import {
  ClipboardList,
  Download,
  Edit3,
  Layers,
  Printer,
  RotateCcw,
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
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import { useAccountsSheetPdf } from './AccountsReportsViews';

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

  const [selectedCode, setSelectedCode] = useState<string>(() => {
    const pref = initialCode ? bnToEnDigits(initialCode).trim() : '';
    if (pref && sectorOptions.some((s) => s.code === pref)) return pref;
    return activeSectorOptions[0]?.code || sectorOptions[0]?.code || '3255105';
  });

  const [viewMode, setViewMode] = useState<'single' | 'all-active'>('single');
  const [editMemoQtyMode, setEditMemoQtyMode] = useState(false);

  // Sync selected code if FY or initialCode changes and current selection is missing
  useEffect(() => {
    const pref = initialCode ? bnToEnDigits(initialCode).trim() : '';
    if (pref && sectorOptions.some((s) => s.code === pref)) {
      setSelectedCode(pref);
      return;
    }
    const stillValid = sectorOptions.some((s) => s.code === selectedCode);
    const hasBillsForCurrent = activeSectorOptions.some((s) => s.code === selectedCode);
    if (!stillValid || (!hasBillsForCurrent && activeSectorOptions.length > 0)) {
      setSelectedCode(activeSectorOptions[0]?.code || sectorOptions[0]?.code || '3255105');
    }
  }, [initialCode, normFy, sectorOptions, activeSectorOptions, selectedCode]);

  const savedNotesMap = useMemo(
    () => buildNotesPrefixMap(accounts.notes || [], normFy, PURCHASE_REG_NOTES_PREFIX),
    [accounts.notes, normFy]
  );

  const sheetsToRender: PurchaseRegisterSheetData[] = useMemo(() => {
    if (viewMode === 'all-active' && activeSectorOptions.length > 0) {
      return activeSectorOptions.map((opt) =>
        buildPurchaseRegisterSheetData(accounts, normFy, opt.code, 0)
      );
    }
    return [buildPurchaseRegisterSheetData(accounts, normFy, selectedCode, 0)];
  }, [viewMode, activeSectorOptions, accounts, normFy, selectedCode]);

  const activeSingleSheet = sheetsToRender[0];
  const pdfFileName =
    viewMode === 'all-active'
      ? `Purchase_Register_All_Active_${normFy}`
      : `Purchase_Register_${selectedCode}_${normFy}`;

  const { sheetRef, isGenerating, downloadPdf } = useAccountsSheetPdf(
    pdfFileName,
    onNotify,
    db.officer
  );

  // Local draft overrides while typing so inputs feel responsive without cursor jumps
  const [draftInputs, setDraftInputs] = useState<Record<string, string>>({});

  useEffect(() => {
    setDraftInputs({});
  }, [normFy, selectedCode, viewMode]);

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

  const renderSingleSheet = (
    sheet: PurchaseRegisterSheetData,
    sheetIdx: number,
    totalSheets: number
  ) => {
    const blankRowCount = Math.max(0, MIN_REGISTER_ROWS - sheet.rows.length);
    const memoCols = sheet.memoColumns;
    const isSingleView = totalSheets === 1;

    return (
      <div
        key={sheet.code}
        data-pdf-role={isSingleView ? undefined : 'sector-block'}
        className={`bg-white text-slate-900 ${
          !isSingleView && sheetIdx > 0 ? 'mt-8 pt-6 border-t-2 border-dashed border-slate-300' : ''
        }`}
      >
        {/* Top Title + Sector Info Banner matching PDF template */}
        <div data-pdf-role="report-header" className="mb-3">
          <div className="text-center pb-2">
            <h2 className="text-[20px] font-extrabold tracking-tight text-[#1e3a8a]">
              ক্রয় রেজিস্টার (Purchase Register)
            </h2>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#eef3fa] border-y border-[#cbd5e1] px-3.5 py-2 text-[12.5px] font-bold text-slate-800">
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

        {/* Main Register Table */}
        <div className="w-full overflow-x-auto">
          <table
            data-pdf-role={isSingleView ? 'single-table' : undefined}
            className={`official-table w-full border-collapse border-[1.5px] border-[#1e3a8a] text-[11px] ${
              memoCols.length > 6 ? 'official-table--compact' : ''
            }`}
          >
            <thead>
              <tr>
                <th
                  rowSpan={3}
                  className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-1.5 py-2 text-center font-bold align-middle w-[52px]"
                >
                  ক্রমিক নং
                </th>
                <th
                  rowSpan={3}
                  className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-2.5 py-2 text-center font-bold align-middle min-w-[165px]"
                >
                  পণ্যের নাম
                </th>
                <th
                  colSpan={memoCols.length}
                  className="bg-[#1e3a8a] text-white border border-[#1e3a8a] px-2 py-1.5 text-center font-bold align-middle"
                >
                  উৎস ও মেমো নং (ক্রয়কৃত পণ্যের সংখ্যা)
                </th>
                <th
                  rowSpan={3}
                  className="bg-[#dbeafe] text-[#1e3a8a] border border-[#1e3a8a] px-2 py-2 text-center font-extrabold align-middle w-[72px]"
                >
                  সর্বমোট
                </th>
                <th
                  rowSpan={3}
                  className="bg-[#0f172a] text-white border border-[#0f172a] px-2 py-2 text-center font-bold align-middle w-[76px]"
                >
                  ব্যবহৃত পণ্য
                </th>
                <th
                  rowSpan={3}
                  className="bg-[#dcfce7] text-[#14532d] border border-[#1e3a8a] px-2 py-2 text-center font-extrabold align-middle w-[78px]"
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
                    className="bg-[#e8eff8] text-[#1e293b] border border-[#64748b] px-1.5 py-1 text-center font-bold align-middle min-w-[82px]"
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

            <tbody>
              {sheet.rows.map((row) => {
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
                    <td className="border border-[#64748b] px-1.5 py-2 text-center font-bold tabular-nums align-middle">
                      {toBnDigits(row.sl)}
                    </td>
                    <td className="border border-[#64748b] px-2.5 py-2 text-left font-semibold text-slate-900 align-middle">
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
                            className="border border-[#64748b] px-1.5 py-2 text-center text-slate-300 align-middle"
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
                          className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold text-slate-900 tabular-nums align-middle"
                          title={
                            cell.amt > 0
                              ? `টাকা: ${formatInrZeroBn(cell.amt)}${
                                  cell.hasExplicitQty ? '' : ' (স্বয়ংক্রিয়/সম্পাদনাযোগ্য সংখ্যা)'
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
                    <td className="bg-[#f1f6fd] border border-[#64748b] px-2 py-2 text-center font-extrabold text-[#1e3a8a] tabular-nums align-middle">
                      {formatQtyBn(row.totalQty)}
                    </td>

                    {/* ব্যবহৃত পণ্য (editable) */}
                    <td className="border border-[#64748b] px-1.5 py-1.5 text-center font-bold text-slate-900 tabular-nums align-middle">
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
                        <span className="font-extrabold tabular-nums">{formatQtyBn(row.usedQty)}</span>
                      )}
                    </td>

                    {/* অব্যবহৃত পণ্য (bi-directionally editable) */}
                    <td className="bg-[#f0faf4] border border-[#64748b] px-1.5 py-1.5 text-center font-extrabold text-[#14532d] tabular-nums align-middle">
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
              {Array.from({ length: blankRowCount }, (_, bIdx) => (
                <tr key={`blank-${bIdx}`}>
                  <td className="border border-[#64748b] px-1.5 py-3 text-center text-slate-300">
                    &nbsp;
                  </td>
                  <td className="border border-[#64748b] px-2.5 py-3">&nbsp;</td>
                  {memoCols.map((col) => (
                    <td key={col.slotIndex} className="border border-[#64748b] px-1.5 py-3">
                      &nbsp;
                    </td>
                  ))}
                  <td className="bg-[#f1f6fd] border border-[#64748b] px-2 py-3">&nbsp;</td>
                  <td className="border border-[#64748b] px-2 py-3">&nbsp;</td>
                  <td className="bg-[#f0faf4] border border-[#64748b] px-2 py-3">&nbsp;</td>
                </tr>
              ))}

              {/* Totals Row when products exist */}
              {sheet.rows.length > 0 && (
                <tr className="bg-slate-100/90 font-extrabold text-slate-900">
                  <td
                    colSpan={2}
                    className="border border-[#64748b] px-2.5 py-2 text-right font-extrabold"
                  >
                    মোট (সকল পণ্য)
                  </td>
                  {memoCols.map((col) => {
                    const colQtySum = k2(
                      sheet.rows.reduce(
                        (s, r) => s + (r.cellsBySlot[col.slotIndex]?.qty || 0),
                        0
                      )
                    );
                    return (
                      <td
                        key={col.slotIndex}
                        className="border border-[#64748b] px-1.5 py-2 text-center tabular-nums"
                      >
                        {col.billId && colQtySum > 0 ? formatQtyBn(colQtySum) : ''}
                      </td>
                    );
                  })}
                  <td className="bg-[#dbeafe] border border-[#64748b] px-2 py-2 text-center text-[#1e3a8a] tabular-nums">
                    {formatQtyBn(sheet.grandTotalQty)}
                  </td>
                  <td className="border border-[#64748b] px-2 py-2 text-center text-slate-950 tabular-nums">
                    {formatQtyBn(sheet.grandUsedQty)}
                  </td>
                  <td className="bg-[#dcfce7] border border-[#64748b] px-2 py-2 text-center text-[#14532d] tabular-nums">
                    {formatQtyBn(sheet.grandUnusedQty)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 3-Column Signatory Strip matching PDF template */}
        <div
          data-pdf-role="sign-footer"
          data-unsigned-mode={unsignedMode ? '1' : undefined}
          className="mt-12 px-4 grid grid-cols-3 gap-10 text-center text-[12px] font-bold text-slate-800"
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

        {/* Bottom Footer Strip matching PDF template */}
        <div className="mt-5 pt-2 border-t border-slate-200 flex items-center justify-between text-[11px] text-slate-500">
          <span>
            ক্রয় রেজিস্টার — {sheet.sectorName} ({toBnDigits(sheet.code)}) | অর্থবছর:{' '}
            {toBnDigits(sheet.fy)}
          </span>
          <span className="tabular-nums">
            Page {sheetIdx + 1} of {totalSheets}
          </span>
        </div>
      </div>
    );
  };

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
                খাত ও কোডভিত্তিক বিল ও ভাউচার থেকে পণ্যের ক্রয়, ব্যবহৃত ও অব্যবহৃত মজুদ হিসাব
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeSectorOptions.length > 1 && (
              <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setViewMode('single')}
                  className={`whitespace-nowrap px-2.5 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    viewMode === 'single'
                      ? 'bg-white text-[#1e3a8a] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  নির্বাচিত খাত
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('all-active')}
                  className={`whitespace-nowrap inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg font-bold transition-colors cursor-pointer ${
                    viewMode === 'all-active'
                      ? 'bg-white text-[#1e3a8a] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>সব সক্রিয় খাত ({toBnDigits(activeSectorOptions.length)})</span>
                </button>
              </div>
            )}

            {allowContentEdit && viewMode === 'single' && activeSingleSheet.rows.length > 0 && (
              <>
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

                {activeSingleSheet.grandUnusedQty > 0 && (
                  <button
                    type="button"
                    onClick={() => handleResetSectorUsage(activeSingleSheet)}
                    className="whitespace-nowrap inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                    title="সব পণ্যের ব্যবহৃত সংখ্যা সর্বমোটের সমান করুন"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>সব ব্যবহৃত রিসেট</span>
                  </button>
                )}
              </>
            )}

            <button
              type="button"
              onClick={() => triggerSafePrint()}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>প্রিন্ট</span>
            </button>

            <button
              type="button"
              disabled={isGenerating}
              onClick={() => downloadPdf(true, false)}
              className="whitespace-nowrap inline-flex items-center gap-1.5 rounded-xl bg-[#1e3a8a] hover:bg-[#172e6e] disabled:opacity-60 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{isGenerating ? 'PDF তৈরি হচ্ছে...' : 'পিডিএফ ডাউনলোড'}</span>
            </button>
          </div>
        </div>

        {/* Sector Selector + Active Chips */}
        {viewMode === 'single' && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-2 border-t border-slate-100">
            <div className="sm:w-72 shrink-0">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                খাত ও কোড নির্বাচন করুন
              </label>
              <select
                value={selectedCode}
                onChange={(e) => setSelectedCode(e.target.value)}
                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-900"
              >
                {sectorOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.name} ({toBnDigits(opt.code)})
                    {opt.billCount > 0 ? ` — বিল ${toBnDigits(opt.billCount)}টি` : ''}
                  </option>
                ))}
              </select>
            </div>

            {activeSectorOptions.length > 0 && (
              <div className="flex-1 min-w-0">
                <div className="text-[11px] font-bold text-slate-500 mb-1">
                  বিল এন্ট্রি থাকা খাতসমূহ:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {activeSectorOptions.map((opt) => {
                    const active = opt.code === selectedCode;
                    return (
                      <button
                        key={opt.code}
                        type="button"
                        onClick={() => setSelectedCode(opt.code)}
                        className={`whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                          active
                            ? 'border-[#1e3a8a] bg-[#1e3a8a] text-white'
                            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {opt.name} ({toBnDigits(opt.code)}) · {toBnDigits(opt.billCount)}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {allowContentEdit && activeSingleSheet.rows.length > 0 && (
          <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
            <strong>হিসাব নিয়ম:</strong> প্রাথমিকভাবে <strong>ব্যবহৃত পণ্য = সর্বমোট</strong> এবং{' '}
            <strong>অব্যবহৃত পণ্য = ০</strong> থাকে। যেকোনো ঘরে সংখ্যা পরিবর্তন করলে অপর ঘরটি{' '}
            <strong>(সর্বমোট − ব্যবহৃত / অব্যবহৃত)</strong> অনুযায়ী স্বয়ংক্রিয়ভাবে হালনাগাদ হয়ে সংরক্ষিত হবে।
          </div>
        )}
      </div>

      {/* Printable Official Landscape Register Sheet */}
      <ReportZoomFrame zoomPct={FIXED_REPORT_ZOOM_PCT} naturalWidthPx={1123}>
        <div
          ref={sheetRef}
          className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm print:border-0 print:rounded-none print:shadow-none print:p-0"
        >
          <div data-pdf-role={sheetsToRender.length > 1 ? 'sector-list' : undefined}>
            {sheetsToRender.map((sheet, idx) =>
              renderSingleSheet(sheet, idx, sheetsToRender.length)
            )}
          </div>
        </div>
      </ReportZoomFrame>
    </div>
  );
};
