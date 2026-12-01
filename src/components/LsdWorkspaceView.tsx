import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpFromLine,
  Boxes,
  Building2,
  Check,
  CheckCircle2,
  ClipboardList,
  CloudUpload,
  Edit3,
  FileText,
  Layers,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Scale,
  Settings,
  ShoppingBag,
  Sparkles,
  Sprout,
  Trash2,
  Truck,
  Warehouse,
  Wheat,
  X,
} from 'lucide-react';
import {
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_LSD_SETTINGS,
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
  type AllocationCategory,
  type AllocationDatabase,
  type LsdBagType,
  type LsdCommodity,
  type LsdDeliveryItem,
  type LsdEmptyBagDirection,
  type LsdEmptyBagEntry,
  type LsdKhamar,
  type LsdReceiptSector,
  type LsdSettings,
  type ReportTemplateConfig,
  type ReportTemplateId,
} from '../types/allocation';
import {
  formatBnDate,
  formatBnQty,
  getEffectiveDefaultFy,
  isDateInFiscalYear,
  listFiscalYearOptions,
  round3,
  toBnDigits,
  todayIsoDate,
} from '../shared/bnUtils';
import {
  computeEmptyBagBalances,
  computeEmptyBagTotalsByType,
  computeKhamarBalances,
  computeNextKhamalSuggestion,
  formatKhamalNo,
  getPendingDOsForLsd,
  getSectorKhamalCode,
  incrementCardNo,
  parseKhamalSerialAndCard,
  parsePositiveSerial,
  simulateLsdDeliveryCascade,
  type KhamarBalanceView,
} from '../shared/lsdEngine';
import { PakkhikReportView } from './PakkhikReportView';
import { OfficialArchiveView } from './OfficialArchiveView';
import { AllocationSettingsView } from './AllocationSettingsView';
import type { SheetSyncUiState } from '../store/useAllocationStore';
import type { SavedOfficialArchiveDoc } from '../types/allocation';
import type { SaveArchiveInput, SaveArchiveResult } from '../shared/officialArchiveUtils';

export type LsdTabKey = 'stock' | 'pakkhik' | 'archives' | 'settings';
type StockSubTab = 'receipt' | 'delivery';
type ActionResult = { ok: boolean; message?: string; warning?: string; error?: string };

interface LsdWorkspaceViewProps {
  db: AllocationDatabase;
  activeTab?: LsdTabKey;
  onChangeTab?: (tab: LsdTabKey) => void;
  sheetSyncState?: SheetSyncUiState;
  isSyncingSheets?: boolean;
  isGoogleSigningIn?: boolean;
  hasGoogleToken?: boolean;
  spreadsheetName?: string;
  hasPendingSheetSync?: boolean;
  lastSyncMessage?: string;
  onGoogleSignIn?: () => Promise<ActionResult>;
  onSaveToSheet?: () => Promise<ActionResult>;
  onSyncFromSheet?: () => Promise<ActionResult>;
  onOpenSheetSettings?: () => void;
  onSaveReceiptSector: (sector: Omit<LsdReceiptSector, 'id'>, existingId?: string) => ActionResult;
  onDeleteReceiptSector: (id: string) => void;
  onSaveKhamarsBatch: (
    rows: Array<Omit<LsdKhamar, 'id' | 'createdAt' | 'shortfallQty'> & { shortfallQty?: number }>
  ) => ActionResult;
  onUpdateKhamar: (id: string, patch: Partial<Omit<LsdKhamar, 'id'>>) => ActionResult;
  onDeleteKhamar: (id: string) => ActionResult;
  onAdjustShortfall: (
    khamarId: string,
    shortfallQty: number,
    shortfallDate: string,
    shortfallNote?: string,
    preferredNextKhamarIds?: string[]
  ) => ActionResult;
  onRecordDelivery: (
    doIds: string[],
    orderedKhamarIds: string[],
    deliveryDate: string,
    note?: string
  ) => ActionResult;
  onRecordVInvoiceTransfer: (params: {
    vInvoiceNo: string;
    destinationCenter: string;
    commodity: LsdCommodity;
    deliveryDate: string;
    allocations: Array<{ khamarId: string; bags: number; qty: number }>;
    note?: string;
  }) => ActionResult;
  onRecordPaddyCrushing: (params: {
    millName: string;
    deliveryDate: string;
    allocations: Array<{ khamarId: string; bags: number; qty: number }>;
    note?: string;
  }) => ActionResult;
  onUpdateDelivery?: (
    id: string,
    params: {
      deliveryDate: string;
      allocations: Array<{ khamarId: string; bags: number; qty: number }>;
      note?: string;
      vInvoiceNo?: string;
      destinationCenter?: string;
      millName?: string;
    }
  ) => ActionResult;
  onRevertDeliveryToPending?: (id: string) => ActionResult;
  onDeleteDelivery: (id: string) => void;
  onSaveEmptyBagsBatch: (
    rows: Array<Omit<LsdEmptyBagEntry, 'id' | 'createdAt'>>
  ) => ActionResult;
  onUpdateEmptyBag: (id: string, patch: Partial<Omit<LsdEmptyBagEntry, 'id'>>) => ActionResult;
  onDeleteEmptyBag: (id: string) => ActionResult;
  onUpdateLsdSettings: (patch: Partial<LsdSettings>) => void;
  onSaveReportMemo: (key: string, no: string, date: string) => void;
  onUpdateTemplate: (id: ReportTemplateId, patch: Partial<ReportTemplateConfig>) => void;
  onResetTemplate: (id: ReportTemplateId) => void;
  onUpdateOfficer: (patch: Partial<AllocationDatabase['officer']>) => void;
  onSaveArchive?: (input: SaveArchiveInput) => SaveArchiveResult;
  onUpdateArchiveIntentional?: (
    id: string,
    patch: Partial<
      Pick<
        SavedOfficialArchiveDoc,
        'title' | 'memoNo' | 'memoDate' | 'periodLabel' | 'orientation' | 'frozenPayload'
      >
    >
  ) => ActionResult;
  onDeleteArchive?: (id: string) => ActionResult;
}

type LsdReceiptCategory = LsdCommodity | 'খালি বস্তা';

interface EmptyBagDraftRow {
  localId: string;
  bagType: LsdBagType;
  bagTypeTouched?: boolean;
  bags: string;
  shortfallBags: string;
  sourceOrNote: string;
}

const COMMODITY_META: Array<{
  key: LsdCommodity;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  circleTone: string;
  ring: string;
  badgeBg: string;
}> = [
  {
    key: 'চাল',
    label: 'চাল',
    icon: Wheat,
    circleTone: 'bg-rose-50 border-rose-200 text-[#E2136E]',
    ring: 'ring-[#E2136E]',
    badgeBg: 'bg-[#E2136E]',
  },
  {
    key: 'ধান',
    label: 'ধান',
    icon: Sprout,
    circleTone: 'bg-amber-50 border-amber-200 text-amber-700',
    ring: 'ring-amber-600',
    badgeBg: 'bg-amber-600',
  },
  {
    key: 'গম',
    label: 'গম',
    icon: Package,
    circleTone: 'bg-emerald-50 border-emerald-200 text-emerald-700',
    ring: 'ring-emerald-600',
    badgeBg: 'bg-emerald-600',
  },
];

const SECTOR_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  truck: Truck,
  sprout: Sprout,
  wheat: Wheat,
  sparkles: Sparkles,
  package: Package,
  boxes: Boxes,
  warehouse: Warehouse,
};

const SECTOR_CIRCLE_TONES: Record<string, string> = {
  truck: 'bg-sky-50 border-sky-200 text-sky-700',
  sprout: 'bg-emerald-50 border-emerald-200 text-emerald-700',
  wheat: 'bg-amber-50 border-amber-200 text-amber-700',
  sparkles: 'bg-violet-50 border-violet-200 text-violet-700',
  package: 'bg-rose-50 border-rose-200 text-[#E2136E]',
  boxes: 'bg-indigo-50 border-indigo-200 text-indigo-700',
  warehouse: 'bg-teal-50 border-teal-200 text-teal-700',
};

interface ReceiptDraftRow {
  localId: string;
  code: string;
  serial: string;
  cardNo: string;
  codeTouched?: boolean;
  serialTouched?: boolean;
  cardTouched?: boolean;
  bags: string;
  qty: string;
  comment: string;
}

export const LsdWorkspaceView: React.FC<LsdWorkspaceViewProps> = ({
  db,
  activeTab,
  onChangeTab,
  sheetSyncState,
  isSyncingSheets,
  isGoogleSigningIn,
  spreadsheetName,
  onGoogleSignIn,
  onSaveToSheet,
  onSyncFromSheet,
  onOpenSheetSettings,
  onSaveReceiptSector,
  onDeleteReceiptSector,
  onSaveKhamarsBatch,
  onUpdateKhamar,
  onDeleteKhamar,
  onAdjustShortfall,
  onRecordDelivery,
  onRecordVInvoiceTransfer,
  onRecordPaddyCrushing,
  onUpdateDelivery,
  onRevertDeliveryToPending,
  onDeleteDelivery,
  onSaveEmptyBagsBatch,
  onUpdateEmptyBag,
  onDeleteEmptyBag,
  onUpdateLsdSettings,
  onSaveReportMemo,
  onUpdateTemplate,
  onResetTemplate,
  onUpdateOfficer,
  onSaveArchive,
  onUpdateArchiveIntentional,
  onDeleteArchive,
}) => {
  const lsdSettings = db.lsdSettings || DEFAULT_LSD_SETTINGS;
  const sectors =
    db.lsdReceiptSectors && db.lsdReceiptSectors.length > 0
      ? db.lsdReceiptSectors
      : DEFAULT_LSD_RECEIPT_SECTORS;
  const khamars = db.lsdKhamars || [];
  const deliveries = db.lsdDeliveries || [];
  const emptyBags = db.lsdEmptyBags || [];

  const [internalTab, setInternalTab] = useState<LsdTabKey>('stock');
  const lsdTab = activeTab ?? internalTab;
  const setLsdTab = onChangeTab ?? setInternalTab;
  const [editingPakkhikTpl, setEditingPakkhikTpl] = useState(false);

  const fyOptions = useMemo(() => listFiscalYearOptions(db), [db]);
  const defaultFy = useMemo(() => getEffectiveDefaultFy(db.officer), [db.officer]);
  const [selectedFy, setSelectedFy] = useState<string>(() => getEffectiveDefaultFy(db.officer));
  useEffect(() => {
    setSelectedFy(defaultFy);
  }, [defaultFy]);

  useEffect(() => {
    setEditingPakkhikTpl(false);
  }, [lsdTab]);

  // Horizontal swipe pager for Receipt ⇄ Delivery
  const [stockSubTab, setStockSubTab] = useState<StockSubTab>('receipt');
  const pagerRef = useRef<HTMLDivElement>(null);
  const isProgScrollRef = useRef(false);

  const switchStockSubTab = (target: StockSubTab) => {
    setStockSubTab(target);
    const el = pagerRef.current;
    if (!el) return;
    const idx = target === 'receipt' ? 0 : 1;
    isProgScrollRef.current = true;
    el.scrollTo({ left: idx * el.clientWidth, behavior: 'smooth' });
    window.setTimeout(() => {
      isProgScrollRef.current = false;
    }, 360);
  };

  const handlePagerScroll = () => {
    if (isProgScrollRef.current) return;
    const el = pagerRef.current;
    if (!el || el.clientWidth <= 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    const next: StockSubTab = idx === 1 ? 'delivery' : 'receipt';
    if (next !== stockSubTab) setStockSubTab(next);
  };

  // Feedback banner
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const showFeedback = (res: ActionResult) => {
    const baseText = res.ok
      ? res.warning
        ? `${res.message || 'সম্পন্ন!'} (${res.warning})`
        : res.message || 'সম্পন্ন!'
      : res.error || 'ব্যর্থ হয়েছে।';
    setFeedback({
      ok: res.ok,
      text: baseText,
    });
    window.setTimeout(() => setFeedback(null), res.warning ? 7000 : 4500);
  };

  // Khamar balances & pending DOs
  const balances = useMemo(
    () => computeKhamarBalances(khamars, deliveries),
    [khamars, deliveries]
  );

  const commodityStockSummary = useMemo(() => {
    const map: Record<LsdCommodity, { bags: number; qty: number }> = {
      চাল: { bags: 0, qty: 0 },
      ধান: { bags: 0, qty: 0 },
      গম: { bags: 0, qty: 0 },
    };
    for (const b of balances) {
      map[b.khamar.commodity].bags += b.verifiedBags;
      map[b.khamar.commodity].qty = round3(map[b.khamar.commodity].qty + b.verifiedQty);
    }
    return map;
  }, [balances]);

  const fyDoIssues = useMemo(
    () =>
      selectedFy === 'ALL'
        ? db.doIssues
        : db.doIssues.filter((d) => isDateInFiscalYear(d.issueDate, selectedFy, db.officer)),
    [db.doIssues, selectedFy, db.officer]
  );

  const { pendingDos, categorySummaries } = useMemo(
    () => getPendingDOsForLsd(fyDoIssues, deliveries),
    [fyDoIssues, deliveries]
  );

  const emptyBagBalances = useMemo(() => computeEmptyBagBalances(emptyBags), [emptyBags]);
  const emptyBagTotals = useMemo(() => computeEmptyBagTotalsByType(emptyBags), [emptyBags]);

  // --- Receipt State ---
  const [receiptCategory, setReceiptCategory] = useState<LsdReceiptCategory>('চাল');
  const receiptCommodity: LsdCommodity =
    receiptCategory === 'খালি বস্তা' ? 'চাল' : receiptCategory;

  // --- Empty Bag (`খালি বস্তা`) State ---
  const [selectedEmptyBagType, setSelectedEmptyBagType] = useState<LsdBagType>('৫০ কেজি');
  const [emptyBagDirection, setEmptyBagDirection] = useState<LsdEmptyBagDirection>('প্রাপ্তি');
  const buildEmptyBagDraftRow = (bagType: LsdBagType): EmptyBagDraftRow => ({
    localId: `eb-row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    bagType,
    bags: '',
    shortfallBags: '',
    sourceOrNote: '',
  });
  const [emptyBagDrafts, setEmptyBagDrafts] = useState<EmptyBagDraftRow[]>(() => [
    buildEmptyBagDraftRow('৫০ কেজি'),
  ]);
  const [emptyBagFilterType, setEmptyBagFilterType] = useState<'ALL' | LsdBagType>('ALL');
  const [editingEmptyBag, setEditingEmptyBag] = useState<LsdEmptyBagEntry | null>(null);
  const [editEmptyBagForm, setEditEmptyBagForm] = useState({
    godownNo: '০১',
    bagType: '৫০ কেজি' as LsdBagType,
    entryDate: todayIsoDate(),
    direction: 'প্রাপ্তি' as LsdEmptyBagDirection,
    bags: '',
    shortfallBags: '',
    sourceOrNote: '',
  });

  useEffect(() => {
    setEmptyBagDrafts((prev) =>
      prev.map((r) => (r.bagTypeTouched ? r : { ...r, bagType: selectedEmptyBagType }))
    );
  }, [selectedEmptyBagType]);

  const commoditySectors = useMemo(
    () =>
      sectors
        .filter((s) => s.commodity === receiptCommodity)
        .sort((a, b) => (a.order || 0) - (b.order || 0)),
    [sectors, receiptCommodity]
  );
  const [selectedSectorId, setSelectedSectorId] = useState<string>('');
  useEffect(() => {
    if (!commoditySectors.some((s) => s.id === selectedSectorId)) {
      setSelectedSectorId(commoditySectors[0]?.id || '');
    }
  }, [commoditySectors, selectedSectorId]);

  const activeSector = useMemo(
    () => commoditySectors.find((s) => s.id === selectedSectorId) || commoditySectors[0] || null,
    [commoditySectors, selectedSectorId]
  );

  const godownOptions = useMemo(() => {
    const set = new Set<string>(lsdSettings.defaultGodowns || ['০১', '০২', '০৩']);
    for (const k of khamars) {
      if (k.godownNo) set.add(k.godownNo);
    }
    for (const eb of emptyBags) {
      if (eb.godownNo) set.add(eb.godownNo);
    }
    return Array.from(set);
  }, [lsdSettings.defaultGodowns, khamars, emptyBags]);

  const [fixedGodown, setFixedGodown] = useState<string>(godownOptions[0] || '০১');
  const [customGodown, setCustomGodown] = useState('');
  const [fixedDate, setFixedDate] = useState<string>(todayIsoDate());
  const [fixedBagType, setFixedBagType] = useState<LsdBagType>('৫০ কেজি');

  const activeSectorCode = useMemo(
    () => getSectorKhamalCode(activeSector),
    [activeSector]
  );

  const khamalSuggestion = useMemo(
    () => computeNextKhamalSuggestion(khamars, receiptCommodity, fixedDate),
    [khamars, receiptCommodity, fixedDate]
  );

  const recomputeUntouchedCascade = (
    rows: ReceiptDraftRow[],
    codeDefault: string,
    baseSerialNum: number,
    baseCardNo: string
  ): ReceiptDraftRow[] => {
    let prevSerialNum: number | null = null;
    let prevCardNo = '';

    return rows.map((row, idx) => {
      const nextCode = row.codeTouched ? row.code : codeDefault;

      let nextSerial = row.serial;
      if (!row.serialTouched) {
        const autoNum =
          idx === 0
            ? baseSerialNum
            : prevSerialNum !== null
              ? prevSerialNum + 1
              : baseSerialNum + idx;
        nextSerial = toBnDigits(autoNum);
        prevSerialNum = autoNum;
      } else {
        prevSerialNum = parsePositiveSerial(row.serial) ?? prevSerialNum;
      }

      let nextCard = row.cardNo;
      if (!row.cardTouched) {
        if (idx === 0) {
          nextCard = baseCardNo;
        } else {
          nextCard = prevCardNo.trim() ? incrementCardNo(prevCardNo) : '';
        }
      }
      prevCardNo = nextCard;

      return {
        ...row,
        code: nextCode,
        serial: nextSerial,
        cardNo: nextCard,
      };
    });
  };

  const buildDraftRow = (code: string, serial: string, cardNo: string): ReceiptDraftRow => ({
    localId: `row-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    code,
    serial,
    cardNo,
    bags: '',
    qty: '',
    comment: '',
  });

  const [draftRows, setDraftRows] = useState<ReceiptDraftRow[]>(() => {
    const initialSugg = computeNextKhamalSuggestion(khamars, 'চাল', todayIsoDate());
    return [buildDraftRow(activeSectorCode, initialSugg.nextSerialText, initialSugg.suggestedCardNo)];
  });

  // Sync code when user switches sector icon
  useEffect(() => {
    setDraftRows((prev) =>
      prev.map((r) => (r.codeTouched ? r : { ...r, code: activeSectorCode }))
    );
  }, [activeSector?.id, activeSectorCode]);

  // Reset serialTouched when commodity or receipt year changes (each commodity & year has its own serial)
  const prevCommodityYearRef = useRef(`${receiptCommodity}::${khamalSuggestion.year}`);
  useEffect(() => {
    const curKey = `${receiptCommodity}::${khamalSuggestion.year}`;
    const commodityOrYearChanged = prevCommodityYearRef.current !== curKey;
    prevCommodityYearRef.current = curKey;

    setDraftRows((prev) => {
      const prepared = commodityOrYearChanged
        ? prev.map((r) => ({ ...r, code: activeSectorCode, codeTouched: false, serialTouched: false }))
        : prev;
      return recomputeUntouchedCascade(
        prepared,
        activeSectorCode,
        khamalSuggestion.nextSerial,
        khamalSuggestion.suggestedCardNo
      );
    });
  }, [
    receiptCommodity,
    khamalSuggestion.year,
    khamalSuggestion.nextSerial,
    khamalSuggestion.suggestedCardNo,
    activeSectorCode,
  ]);

  const handleDraftFieldChange = (
    localId: string,
    field: 'code' | 'serial' | 'cardNo' | 'bags' | 'qty' | 'comment',
    value: string
  ) => {
    setDraftRows((prev) => {
      const updated = prev.map((r) => {
        if (r.localId !== localId) return r;
        if (field === 'code') return { ...r, code: value, codeTouched: true };
        if (field === 'serial') return { ...r, serial: value, serialTouched: true };
        if (field === 'cardNo') return { ...r, cardNo: value, cardTouched: true };
        return { ...r, [field]: value };
      });
      if (field === 'serial' || field === 'cardNo') {
        return recomputeUntouchedCascade(
          updated,
          activeSectorCode,
          khamalSuggestion.nextSerial,
          khamalSuggestion.suggestedCardNo
        );
      }
      return updated;
    });
  };

  const handleAddDraftRow = () => {
    setDraftRows((prev) => {
      const last = prev[prev.length - 1];
      const lastSerial = last
        ? parsePositiveSerial(last.serial) ?? khamalSuggestion.nextSerial + prev.length - 1
        : khamalSuggestion.nextSerial - 1;
      const nextSerial = toBnDigits(lastSerial + 1);
      const nextCard = last?.cardNo.trim()
        ? incrementCardNo(last.cardNo)
        : khamalSuggestion.suggestedCardNo;
      return [...prev, buildDraftRow(activeSectorCode, nextSerial, nextCard)];
    });
  };

  const handleSaveReceiptRows = () => {
    if (!activeSector) {
      showFeedback({ ok: false, error: 'প্রাপ্তি খাত নির্বাচন করুন।' });
      return;
    }
    const effectiveGodown =
      fixedGodown === '__custom__' ? customGodown.trim() || '০১' : fixedGodown;

    const payload = draftRows.map((r) => {
      const formatted = formatKhamalNo(r.code, r.serial, r.cardNo);
      const parsedSerial = parsePositiveSerial(r.serial);
      return {
        commodity: receiptCommodity,
        sectorId: activeSector.id,
        sectorName: activeSector.name,
        reportGroupLabel: activeSector.reportGroupLabel,
        godownNo: effectiveGodown,
        khamarNo: formatted,
        khamalCode: r.code.trim() || undefined,
        khamalSerial: parsedSerial ?? undefined,
        khamalCardNo: r.cardNo.trim() ? toBnDigits(r.cardNo.trim()) : undefined,
        receiptDate: fixedDate || todayIsoDate(),
        bagType: fixedBagType,
        initialBags: Math.max(0, Math.round(Number(r.bags) || 0)),
        initialQty: round3(Math.max(0, Number(r.qty) || 0)),
        comment: r.comment.trim() || activeSector.reportGroupLabel || activeSector.name,
      };
    });

    const res = onSaveKhamarsBatch(payload);
    showFeedback(res);
    if (res.ok) {
      // Immediately suggest the next serial & card number from the newly saved batch
      const validSaved = payload.filter(
        (p) => p.khamarNo.trim() && (p.initialBags > 0 || p.initialQty > 0)
      );
      const syntheticKhamars: LsdKhamar[] = [
        ...khamars,
        ...validSaved.map((p, idx) => ({
          ...p,
          id: `tmp-${idx}`,
          shortfallQty: 0,
          createdAt: new Date().toISOString(),
        })),
      ];
      const nextSugg = computeNextKhamalSuggestion(
        syntheticKhamars,
        receiptCommodity,
        fixedDate
      );
      setDraftRows([
        buildDraftRow(activeSectorCode, nextSugg.nextSerialText, nextSugg.suggestedCardNo),
      ]);
    }
  };

  const handleSaveEmptyBagRows = () => {
    const effectiveGodown =
      fixedGodown === '__custom__' ? customGodown.trim() || '০১' : fixedGodown;
    const payload = emptyBagDrafts.map((r) => ({
      godownNo: effectiveGodown,
      bagType: r.bagType,
      entryDate: fixedDate || todayIsoDate(),
      direction: emptyBagDirection,
      bags: Math.max(0, Math.round(Number(r.bags) || 0)),
      shortfallBags: Math.max(0, Math.round(Number(r.shortfallBags) || 0)) || undefined,
      sourceOrNote: r.sourceOrNote.trim() || undefined,
    }));
    const res = onSaveEmptyBagsBatch(payload);
    showFeedback(res);
    if (res.ok) {
      setEmptyBagDrafts([buildEmptyBagDraftRow(selectedEmptyBagType)]);
    }
  };

  // Khamar list filter & edit / shortfall modal
  const [khamarFilterCommodity, setKhamarFilterCommodity] = useState<'ALL' | LsdCommodity>('ALL');
  const filteredBalances = useMemo(
    () =>
      balances.filter(
        (b) => khamarFilterCommodity === 'ALL' || b.khamar.commodity === khamarFilterCommodity
      ),
    [balances, khamarFilterCommodity]
  );

  const [shortfallTarget, setShortfallTarget] = useState<KhamarBalanceView | null>(null);
  const [shortfallInput, setShortfallInput] = useState('');
  const [shortfallDateInput, setShortfallDateInput] = useState(todayIsoDate());
  const [shortfallNoteInput, setShortfallNoteInput] = useState('');
  const [shortfallNextOrder, setShortfallNextOrder] = useState<string[]>([]);

  const openShortfallModal = (b: KhamarBalanceView) => {
    setShortfallTarget(b);
    setShortfallInput(b.shortfallQty > 0 ? String(b.shortfallQty) : '');
    setShortfallDateInput(b.khamar.shortfallDate || todayIsoDate());
    setShortfallNoteInput(b.khamar.shortfallNote || '');
    setShortfallNextOrder(
      balances
        .filter(
          (x) =>
            x.khamar.id !== b.khamar.id &&
            x.khamar.commodity === b.khamar.commodity &&
            x.verifiedQty > 0.0005
        )
        .map((x) => x.khamar.id)
    );
  };

  const handleConfirmShortfall = () => {
    if (!shortfallTarget) return;
    const qty = round3(Math.max(0, Number(shortfallInput) || 0));
    const res = onAdjustShortfall(
      shortfallTarget.khamar.id,
      qty,
      shortfallDateInput,
      shortfallNoteInput.trim() || undefined,
      shortfallNextOrder
    );
    showFeedback(res);
    if (res.ok) setShortfallTarget(null);
  };

  const [editingKhamar, setEditingKhamar] = useState<LsdKhamar | null>(null);
  const [editKhamarForm, setEditKhamarForm] = useState({
    godownNo: '',
    code: '',
    serial: '',
    cardNo: '',
    bagType: '৫০ কেজি' as LsdBagType,
    initialBags: '',
    initialQty: '',
    receiptDate: '',
    comment: '',
  });

  // --- Delivery State (`বিতরণ`) ---
  const [deliveryCommodity, setDeliveryCommodity] = useState<LsdCommodity>('চাল');
  const [deliveryMode, setDeliveryMode] = useState<'do' | 'v-invoice' | 'crushing'>('do');
  const [deliveryStep, setDeliveryStep] = useState<'select-do' | 'select-khamar'>('select-do');
  const [selectedCategories, setSelectedCategories] = useState<AllocationCategory[]>([]);
  const [expandedCategory, setExpandedCategory] = useState<AllocationCategory | null>(null);
  const [selectedDoIds, setSelectedDoIds] = useState<string[]>([]);
  const [orderedKhamarIds, setOrderedKhamarIds] = useState<string[]>([]);
  const [deliveryDate, setDeliveryDate] = useState(todayIsoDate());
  const [deliveryNote, setDeliveryNote] = useState('');

  // V-Invoice (`অন্য কেন্দ্রে প্রেরণ`) state
  const [vInvoiceNo, setVInvoiceNo] = useState('');
  const [vInvoiceCenter, setVInvoiceCenter] = useState('');
  const [vInvoiceDate, setVInvoiceDate] = useState(todayIsoDate());
  const [vInvoiceNote, setVInvoiceNote] = useState('');
  const [vInvoiceSelected, setVInvoiceSelected] = useState<
    Record<string, { bags: string; qty: string }>
  >({});

  // Paddy Crushing (`ধান ক্রাশিং`) state
  const [crushingDate, setCrushingDate] = useState(todayIsoDate());
  const [crushingSelectedMillOption, setCrushingSelectedMillOption] = useState<string>(
    () => (db.millers && db.millers.length > 0 ? db.millers[0].millName || db.millers[0].millerName : '__custom__')
  );
  const [crushingCustomMillName, setCrushingCustomMillName] = useState('');
  const [crushingNote, setCrushingNote] = useState('');
  const [crushingSelected, setCrushingSelected] = useState<
    Record<string, { bags: string; qty: string }>
  >({});

  // Delivery history filter & edit/revert state
  const [deliveryHistoryFilter, setDeliveryHistoryFilter] = useState<
    'ALL' | 'do' | 'v-invoice' | 'crushing'
  >('ALL');
  const [confirmRevertDeliveryId, setConfirmRevertDeliveryId] = useState<string | null>(null);
  const [editingDelivery, setEditingDelivery] = useState<LsdDeliveryItem | null>(null);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editDeliveryNote, setEditDeliveryNote] = useState('');
  const [editDeliveryVInv, setEditDeliveryVInv] = useState('');
  const [editDeliveryCenter, setEditDeliveryCenter] = useState('');
  const [editDeliveryMill, setEditDeliveryMill] = useState('');
  const [editDeliveryAllocMap, setEditDeliveryAllocMap] = useState<
    Record<string, { bags: string; qty: string }>
  >({});

  const openEditDeliveryModal = (del: LsdDeliveryItem) => {
    setEditingDelivery(del);
    setEditDeliveryDate(del.deliveryDate || todayIsoDate());
    setEditDeliveryNote(del.note || '');
    setEditDeliveryVInv(del.vInvoiceNo || del.doNo || '');
    setEditDeliveryCenter(del.destinationCenter || del.recipientName || '');
    setEditDeliveryMill(del.millName || del.recipientName || '');
    const map: Record<string, { bags: string; qty: string }> = {};
    for (const a of del.khamarAllocations || []) {
      map[a.khamarId] = { bags: String(a.bags), qty: String(a.qty) };
    }
    setEditDeliveryAllocMap(map);
    setConfirmRevertDeliveryId(null);
  };

  const handleRevertDeliveryItem = (del: LsdDeliveryItem) => {
    if (onRevertDeliveryToPending) {
      const res = onRevertDeliveryToPending(del.id);
      showFeedback(res);
      if (res.ok && (del.deliveryType || 'do') === 'do') {
        setDeliveryCommodity(del.commodity);
        setDeliveryMode('do');
        setDeliveryStep('select-do');
        setExpandedCategory(del.category as AllocationCategory);
      }
    } else {
      onDeleteDelivery(del.id);
    }
    setConfirmRevertDeliveryId(null);
  };

  const editDeliveryBalances = useMemo(() => {
    if (!editingDelivery) return [];
    const otherDeliveries = deliveries.filter((d) => d.id !== editingDelivery.id);
    return computeKhamarBalances(khamars, otherDeliveries);
  }, [editingDelivery, khamars, deliveries]);

  const editDeliveryAvailableKhamars = useMemo(() => {
    if (!editingDelivery) return [];
    return editDeliveryBalances.filter(
      (b) =>
        b.khamar.commodity === editingDelivery.commodity &&
        (b.verifiedQty > 0.0005 ||
          b.verifiedBags > 0 ||
          Boolean(editDeliveryAllocMap[b.khamar.id]))
    );
  }, [editingDelivery, editDeliveryBalances, editDeliveryAllocMap]);

  const editDeliveryMaxForDo = useMemo(() => {
    if (!editingDelivery || (editingDelivery.deliveryType || 'do') !== 'do' || !editingDelivery.doId) {
      return undefined;
    }
    const doIssue = db.doIssues.find((d) => d.id === editingDelivery.doId);
    if (!doIssue) return undefined;
    const otherDoQty = round3(
      deliveries
        .filter((d) => d.id !== editingDelivery.id && d.doId === editingDelivery.doId)
        .reduce((s, d) => s + d.khamarAllocations.reduce((x, a) => x + a.qty, 0), 0)
    );
    return round3(Math.max(0, doIssue.allocationQty - otherDoQty));
  }, [editingDelivery, db.doIssues, deliveries]);

  const switchDeliveryCommodity = (nextComm: LsdCommodity) => {
    setDeliveryCommodity(nextComm);
    setDeliveryStep('select-do');
    setExpandedCategory(null);
    setSelectedCategories([]);
    setSelectedDoIds([]);
    setOrderedKhamarIds([]);
    setVInvoiceSelected({});
    if (nextComm === 'ধান') {
      setDeliveryMode('crushing');
    } else {
      setDeliveryMode('do');
    }
  };

  const millerOptions = useMemo(() => {
    const names = new Set<string>();
    for (const m of db.millers || []) {
      const label = (m.millName || m.millerName || '').trim();
      if (label) names.add(label);
    }
    return Array.from(names);
  }, [db.millers]);

  useEffect(() => {
    if (
      crushingSelectedMillOption !== '__custom__' &&
      millerOptions.length > 0 &&
      !millerOptions.includes(crushingSelectedMillOption)
    ) {
      setCrushingSelectedMillOption(millerOptions[0]);
    } else if (millerOptions.length === 0 && crushingSelectedMillOption !== '__custom__') {
      setCrushingSelectedMillOption('__custom__');
    }
  }, [millerOptions, crushingSelectedMillOption]);

  // Keep selected DO IDs synced cleanly with pendingDos
  useEffect(() => {
    const validIds = new Set(pendingDos.map((p) => p.doIssue.id));
    setSelectedDoIds((prev) => prev.filter((id) => validIds.has(id)));
  }, [pendingDos]);

  const commodityCategorySummaries = useMemo(
    () => categorySummaries.filter((cs) => cs.commodity === deliveryCommodity),
    [categorySummaries, deliveryCommodity]
  );

  const commodityPendingDos = useMemo(
    () => pendingDos.filter((p) => p.commodity === deliveryCommodity),
    [pendingDos, deliveryCommodity]
  );

  const toggleCategoryMultiSelect = (cat: AllocationCategory) => {
    const summary = commodityCategorySummaries.find((c) => c.category === cat);
    if (!summary) return;
    const catDoIds = summary.dos.map((d) => d.doIssue.id);
    const isAlreadySelected = selectedCategories.includes(cat);

    if (isAlreadySelected) {
      setSelectedCategories((prev) => prev.filter((c) => c !== cat));
      setSelectedDoIds((prev) => prev.filter((id) => !catDoIds.includes(id)));
    } else {
      setSelectedCategories((prev) => [...prev, cat]);
      setSelectedDoIds((prev) => Array.from(new Set([...prev, ...catDoIds])));
    }
  };

  const toggleSingleDoId = (doId: string, cat: AllocationCategory) => {
    setSelectedDoIds((prev) => {
      const next = prev.includes(doId) ? prev.filter((id) => id !== doId) : [...prev, doId];
      const catSummary = commodityCategorySummaries.find((c) => c.category === cat);
      if (catSummary) {
        const anyInCat = catSummary.dos.some((d) => next.includes(d.doIssue.id));
        setSelectedCategories((cats) =>
          anyInCat ? (cats.includes(cat) ? cats : [...cats, cat]) : cats.filter((c) => c !== cat)
        );
      }
      return next;
    });
  };

  const handleSelectAllCategoriesAndDos = () => {
    if (
      selectedDoIds.length === commodityPendingDos.length &&
      commodityPendingDos.length > 0
    ) {
      setSelectedCategories([]);
      setSelectedDoIds([]);
    } else {
      setSelectedCategories(commodityCategorySummaries.map((c) => c.category));
      setSelectedDoIds(commodityPendingDos.map((p) => p.doIssue.id));
    }
  };

  const selectedPendingDos = useMemo(
    () => pendingDos.filter((p) => selectedDoIds.includes(p.doIssue.id)),
    [pendingDos, selectedDoIds]
  );

  const selectedDoTotalMt = useMemo(
    () => round3(selectedPendingDos.reduce((s, p) => s + p.remainingQty, 0)),
    [selectedPendingDos]
  );

  const neededCommodities = useMemo(
    () => Array.from(new Set(selectedPendingDos.map((p) => p.commodity))),
    [selectedPendingDos]
  );

  const eligibleKhamarBalances = useMemo(
    () =>
      balances.filter(
        (b) =>
          b.verifiedQty > 0.0005 &&
          (neededCommodities.length === 0 || neededCommodities.includes(b.khamar.commodity))
      ),
    [balances, neededCommodities]
  );

  const commodityAvailableKhamars = useMemo(
    () =>
      balances.filter(
        (b) =>
          b.khamar.commodity === deliveryCommodity &&
          (b.verifiedQty > 0.0005 || b.verifiedBags > 0)
      ),
    [balances, deliveryCommodity]
  );

  const paddyAvailableKhamars = useMemo(
    () =>
      balances.filter(
        (b) =>
          b.khamar.commodity === 'ধান' &&
          (b.verifiedQty > 0.0005 || b.verifiedBags > 0)
      ),
    [balances]
  );

  const cascadePreview = useMemo(
    () => simulateLsdDeliveryCascade(selectedPendingDos, orderedKhamarIds, balances),
    [selectedPendingDos, orderedKhamarIds, balances]
  );

  const toggleKhamarInOrder = (kId: string) => {
    setOrderedKhamarIds((prev) =>
      prev.includes(kId) ? prev.filter((id) => id !== kId) : [...prev, kId]
    );
  };

  const handleConfirmDelivery = () => {
    const res = onRecordDelivery(
      selectedDoIds,
      orderedKhamarIds,
      deliveryDate,
      deliveryNote
    );
    showFeedback(res);
    if (res.ok) {
      setSelectedDoIds([]);
      setSelectedCategories([]);
      setOrderedKhamarIds([]);
      setDeliveryNote('');
      setDeliveryStep('select-do');
    }
  };

  const toggleVInvoiceKhamar = (b: KhamarBalanceView) => {
    setVInvoiceSelected((prev) => {
      if (prev[b.khamar.id]) {
        const next = { ...prev };
        delete next[b.khamar.id];
        return next;
      }
      return {
        ...prev,
        [b.khamar.id]: {
          bags: String(b.verifiedBags),
          qty: String(b.verifiedQty),
        },
      };
    });
  };

  const handleToggleAllVInvoiceKhamars = () => {
    const selectedCount = commodityAvailableKhamars.filter(
      (b) => vInvoiceSelected[b.khamar.id]
    ).length;
    if (
      selectedCount === commodityAvailableKhamars.length &&
      commodityAvailableKhamars.length > 0
    ) {
      setVInvoiceSelected({});
    } else {
      const next: Record<string, { bags: string; qty: string }> = {};
      for (const b of commodityAvailableKhamars) {
        next[b.khamar.id] = {
          bags: String(b.verifiedBags),
          qty: String(b.verifiedQty),
        };
      }
      setVInvoiceSelected(next);
    }
  };

  const handleConfirmVInvoiceTransfer = () => {
    const allocations = Object.entries(vInvoiceSelected).map(([khamarId, vals]) => ({
      khamarId,
      bags: Math.max(0, Math.round(Number(vals.bags) || 0)),
      qty: round3(Math.max(0, Number(vals.qty) || 0)),
    }));
    const res = onRecordVInvoiceTransfer({
      vInvoiceNo,
      destinationCenter: vInvoiceCenter,
      commodity: deliveryCommodity,
      deliveryDate: vInvoiceDate,
      allocations,
      note: vInvoiceNote,
    });
    showFeedback(res);
    if (res.ok) {
      setVInvoiceNo('');
      setVInvoiceCenter('');
      setVInvoiceNote('');
      setVInvoiceSelected({});
      setDeliveryMode(deliveryCommodity === 'ধান' ? 'crushing' : 'do');
    }
  };

  const toggleCrushingKhamar = (b: KhamarBalanceView) => {
    setCrushingSelected((prev) => {
      if (prev[b.khamar.id]) {
        const next = { ...prev };
        delete next[b.khamar.id];
        return next;
      }
      return {
        ...prev,
        [b.khamar.id]: {
          bags: String(b.verifiedBags),
          qty: String(b.verifiedQty),
        },
      };
    });
  };

  const handleToggleAllCrushingKhamars = () => {
    const selectedCount = paddyAvailableKhamars.filter(
      (b) => crushingSelected[b.khamar.id]
    ).length;
    if (
      selectedCount === paddyAvailableKhamars.length &&
      paddyAvailableKhamars.length > 0
    ) {
      setCrushingSelected({});
    } else {
      const next: Record<string, { bags: string; qty: string }> = {};
      for (const b of paddyAvailableKhamars) {
        next[b.khamar.id] = {
          bags: String(b.verifiedBags),
          qty: String(b.verifiedQty),
        };
      }
      setCrushingSelected(next);
    }
  };

  const handleConfirmPaddyCrushing = () => {
    const effectiveMill =
      crushingSelectedMillOption === '__custom__' || millerOptions.length === 0
        ? crushingCustomMillName.trim()
        : crushingSelectedMillOption.trim();
    const allocations = Object.entries(crushingSelected).map(([khamarId, vals]) => ({
      khamarId,
      bags: Math.max(0, Math.round(Number(vals.bags) || 0)),
      qty: round3(Math.max(0, Number(vals.qty) || 0)),
    }));
    const res = onRecordPaddyCrushing({
      millName: effectiveMill,
      deliveryDate: crushingDate,
      allocations,
      note: crushingNote,
    });
    showFeedback(res);
    if (res.ok) {
      setCrushingCustomMillName('');
      setCrushingNote('');
      setCrushingSelected({});
    }
  };

  // --- LSD Settings State ---
  const [newSectorCommodity, setNewSectorCommodity] = useState<LsdCommodity>('চাল');
  const [newSectorName, setNewSectorName] = useState('');
  const [newSectorCode, setNewSectorCode] = useState('');
  const [newSectorGroupLabel, setNewSectorGroupLabel] = useState('');
  const [newSectorIcon, setNewSectorIcon] = useState('package');
  const [newSectorIsProcurement, setNewSectorIsProcurement] = useState(true);
  const [editingSectorId, setEditingSectorId] = useState<string | null>(null);
  const [editSectorForm, setEditSectorForm] = useState({
    name: '',
    khamalCode: '',
    reportGroupLabel: '',
    iconKey: 'package',
    isProcurement: false,
  });
  const [godownsDraft, setGodownsDraft] = useState(() =>
    (lsdSettings.defaultGodowns || ['০১', '০২', '০৩']).join(', ')
  );

  // If user opened Template Editor from Pakkhik or LSD Settings, show ONLY the focused editor cleanly
  if (editingPakkhikTpl) {
    const tpl =
      db.templates['lsd-pakkhik'] ||
      createDefaultTemplate(
        REPORT_TEMPLATE_CATALOG.find((x) => x.id === 'lsd-pakkhik') ||
          REPORT_TEMPLATE_CATALOG[0],
        db.officer
      );
    return (
      <div className="space-y-4">
        <AllocationSettingsView
          db={db}
          sheetsConfig={{
            enabled: false,
            spreadsheetId: '',
            spreadsheetName: '',
            appsScriptUrl: '',
            apiSecret: '',
            autoSync: false,
          }}
          activeTab="templates"
          selectedTemplateId="lsd-pakkhik"
          focusedTemplateOnly
          onBackFromFocusedTemplate={() => setEditingPakkhikTpl(false)}
          onChangeTab={() => undefined}
          onSelectTemplateId={() => undefined}
          googleUser={null}
          hasGoogleToken={false}
          isGoogleSigningIn={false}
          googleAuthError={null}
          isSyncingSheets={false}
          hasPendingSheetSync={false}
          sheetSyncState="unlinked"
          driveFiles={[]}
          onGoogleSignIn={async () => ({ ok: false })}
          onGoogleSignOut={async () => undefined}
          onCancelGoogleSignIn={() => undefined}
          onAutoDetectDrive={async () => ({ ok: false })}
          onSyncFromSheet={async () => ({ ok: false })}
          onPushToSheet={async () => ({ ok: false })}
          onUpdateSheetsConfig={() => undefined}
          onUpdateOfficer={onUpdateOfficer}
          onUpdateTemplate={onUpdateTemplate}
          onResetTemplate={onResetTemplate}
          onSaveFoodDealer={() => undefined}
          onDeleteFoodDealer={() => undefined}
          onSaveOMSDealer={() => undefined}
          onDeleteOMSDealer={() => undefined}
          onUpdateDealerTcbCards={() => undefined}
          onSaveChairman={() => undefined}
          onDeleteChairman={() => undefined}
          onSaveFireService={() => undefined}
          onDeleteFireService={() => undefined}
          onSaveMiller={() => undefined}
          onDeleteMiller={() => undefined}
          onSaveRate={() => undefined}
          onExportBackup={() => undefined}
          onImportBackup={() => ({ ok: false })}
          snapshots={[]}
          onRecoverAndCleanChallans={() => ({ ok: false })}
          onRecoverChallansFromSnapshot={() => ({ ok: false })}
          onRestoreFullSnapshot={() => ({ ok: false })}
          onClearLocalData={() => undefined}
        />
        <span className="hidden">{tpl.id}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Standalone LSD Summary Strip (Navigation lives in Desktop Header & Mobile Bottom Nav) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
        <h2 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
          <Warehouse className="h-5 w-5 text-[#E2136E] shrink-0" />
          <span>{lsdSettings.lsdName || 'শিকারপুর এলএসডি'}</span>
        </h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600 tabular-nums">
          <span>
            চাল: <strong className="text-slate-900">{formatBnQty(commodityStockSummary.চাল.qty)}</strong> মে.টন ({toBnDigits(commodityStockSummary.চাল.bags)} বস্তা)
          </span>
          <span className="text-slate-300">·</span>
          <span>
            ধান: <strong className="text-slate-900">{formatBnQty(commodityStockSummary.ধান.qty)}</strong> মে.টন
          </span>
          <span className="text-slate-300">·</span>
          <span>
            গম: <strong className="text-slate-900">{formatBnQty(commodityStockSummary.গম.qty)}</strong> মে.টন
          </span>
          <span className="text-slate-300">·</span>
          <span>
            খালি বস্তা: <strong className="text-indigo-700">{toBnDigits(emptyBagTotals.total)}</strong> টি
          </span>
          <button
            type="button"
            onClick={() => setLsdTab(lsdTab === 'archives' ? 'stock' : 'archives')}
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-bold cursor-pointer transition-colors ${
              lsdTab === 'archives'
                ? 'border-[#E2136E] bg-[#E2136E] text-white'
                : 'border-rose-200 bg-rose-50 text-[#E2136E] hover:bg-rose-100'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>
              পূর্ববর্তী পত্র ({toBnDigits((db.officialArchives || []).filter((d) => d.module === 'lsd').length)})
            </span>
          </button>
        </div>
      </div>

      {sheetSyncState && (
        <div
          className={`no-print rounded-xl border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2 ${
            sheetSyncState === 'synced'
              ? 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              : sheetSyncState === 'syncing'
                ? 'border-sky-200 bg-sky-50/70 text-sky-950'
                : sheetSyncState === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-950'
                  : 'border-amber-200 bg-amber-50 text-amber-950'
          }`}
        >
          <div className="flex items-center gap-1.5 font-semibold min-w-0">
            {sheetSyncState === 'syncing' ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-700 shrink-0" />
            ) : sheetSyncState === 'synced' ? (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 text-amber-700 shrink-0" />
            )}
            <span className="truncate">
              {sheetSyncState === 'syncing'
                ? 'এলএসডি মজুদ ও বিতরণ মূল Google Sheet-এ সিঙ্ক/সেভ হচ্ছে...'
                : sheetSyncState === 'synced'
                  ? `মূল Google Sheet সিঙ্কড${spreadsheetName ? ` (${spreadsheetName})` : ''} · নতুন এন্ট্রি স্বয়ংক্রিয়ভাবে শিটে সেভ হয়`
                  : sheetSyncState === 'needs_auth'
                    ? 'নতুন এন্ট্রি শিটে পাঠাতে Google সাইন-ইন বা Apps Script প্রয়োজন'
                    : sheetSyncState === 'needs_write_confirm' || sheetSyncState === 'pending_push'
                      ? 'এলএসডি এন্ট্রি মূল Google Sheet-এ পাঠানোর জন্য অপেক্ষমাণ'
                      : sheetSyncState === 'unlinked'
                        ? 'কোনো মূল Google Sheet সংযুক্ত নেই'
                        : 'Google Sheet-এ সেভ করতে সমস্যা হয়েছে'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {sheetSyncState === 'needs_auth' && onGoogleSignIn && (
              <button
                type="button"
                disabled={isGoogleSigningIn || isSyncingSheets}
                onClick={async () => {
                  const r = await onGoogleSignIn();
                  showFeedback(r);
                }}
                className="rounded-lg bg-[#E2136E] hover:bg-[#B80D58] px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                সাইন-ইন ও শিটে সেভ
              </button>
            )}
            {(sheetSyncState === 'pending_push' ||
              sheetSyncState === 'needs_write_confirm' ||
              sheetSyncState === 'error') &&
              onSaveToSheet && (
                <button
                  type="button"
                  disabled={isSyncingSheets}
                  onClick={async () => {
                    const r = await onSaveToSheet();
                    showFeedback(r);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-amber-600 hover:bg-amber-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                >
                  <CloudUpload className="h-3 w-3" />
                  <span>এখনই শিটে সেভ করুন</span>
                </button>
              )}
            {onSyncFromSheet && (
              <button
                type="button"
                disabled={isSyncingSheets}
                onClick={async () => {
                  const r = await onSyncFromSheet();
                  showFeedback(r);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
              >
                <RefreshCw className={`h-3 w-3 ${isSyncingSheets ? 'animate-spin' : ''}`} />
                <span>সিঙ্ক</span>
              </button>
            )}
            {(sheetSyncState === 'error' ||
              sheetSyncState === 'unlinked' ||
              sheetSyncState === 'needs_auth') &&
              onOpenSheetSettings && (
                <button
                  type="button"
                  onClick={onOpenSheetSettings}
                  className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                >
                  সেটিংস
                </button>
              )}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`no-print rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 ${
            feedback.ok
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-1 rounded hover:bg-black/5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: মজুদ ও বিতরণ (Swipeable প্রাপ্তি ⇄ বিতরণ) */}
      {lsdTab === 'stock' && (
        <div className="space-y-4">
          {/* Sub-tab Switcher: প্রাপ্তি ⇄ বিতরণ + অর্থবছর */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5 w-full max-w-md">
              <button
                type="button"
                onClick={() => switchStockSubTab('receipt')}
                className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  stockSubTab === 'receipt'
                    ? 'bg-white text-[#E2136E] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowDownToLine className="h-4 w-4" />
                <span>প্রাপ্তি</span>
              </button>
              <button
                type="button"
                onClick={() => switchStockSubTab('delivery')}
                className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
                  stockSubTab === 'delivery'
                    ? 'bg-white text-[#E2136E] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ArrowUpFromLine className="h-4 w-4" />
                <span>বিতরণ</span>
                {pendingDos.length > 0 && (
                  <span className="text-[11px] font-bold text-amber-700 tabular-nums">
                    ({toBnDigits(pendingDos.length)})
                  </span>
                )}
              </button>
            </div>
            <select
              value={selectedFy}
              onChange={(e) => setSelectedFy(e.target.value)}
              title="অর্থবছর অনুযায়ী রেকর্ড পৃথক করুন"
              className="min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
            >
              <option value="ALL">সকল অর্থবছর</option>
              {fyOptions.map((fy) => (
                <option key={fy} value={fy}>
                  {fy}
                </option>
              ))}
            </select>
          </div>

          {/* Horizontal Swipe Pager */}
          <div
            ref={pagerRef}
            onScroll={handlePagerScroll}
            className="no-scrollbar flex items-start overflow-x-auto snap-x snap-mandatory"
          >
            {/* PAGE 0: প্রাপ্তি (Receipt & Khamar Stack) */}
            <div className="w-full shrink-0 snap-center snap-always space-y-5 pr-0.5">
              {/* Step 1: Commodity & Empty Bag Circular Icon Selector (চাল · ধান · গম · খালি বস্তা) */}
              <div>
                <div className="grid grid-cols-4 gap-2 sm:gap-3 max-w-2xl">
                  {COMMODITY_META.map((cm) => {
                    const Icon = cm.icon;
                    const active = receiptCategory === cm.key;
                    const stat = commodityStockSummary[cm.key];
                    return (
                      <button
                        key={cm.key}
                        type="button"
                        onClick={() => setReceiptCategory(cm.key)}
                        className="group flex flex-col items-center text-center gap-1.5 p-1.5 sm:p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[104px]"
                      >
                        <div className="relative inline-flex items-center justify-center">
                          <span
                            className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${cm.circleTone} ${
                              active ? `ring-2 ${cm.ring} ring-offset-2` : ''
                            }`}
                          >
                            <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
                          </span>
                          {active && (
                            <span
                              className={`absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full ${cm.badgeBg} text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10`}
                            >
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                        <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                          {cm.label}
                        </span>
                        <span className="text-[10.5px] font-semibold text-slate-600 tabular-nums leading-tight">
                          {formatBnQty(stat.qty)} মে.টন
                        </span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setReceiptCategory('খালি বস্তা')}
                    className="group flex flex-col items-center text-center gap-1.5 p-1.5 sm:p-2 rounded-2xl hover:bg-indigo-50/60 transition-colors cursor-pointer min-h-[104px]"
                  >
                    <div className="relative inline-flex items-center justify-center">
                      <span
                        className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border bg-indigo-50 border-indigo-200 text-indigo-700 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                          receiptCategory === 'খালি বস্তা'
                            ? 'ring-2 ring-indigo-600 ring-offset-2'
                            : ''
                        }`}
                      >
                        <ShoppingBag className="h-6 w-6 sm:h-7 sm:w-7" />
                      </span>
                      {receiptCategory === 'খালি বস্তা' && (
                        <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-indigo-600 text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10">
                          <Check className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                    <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                      খালি বস্তা
                    </span>
                    <span className="text-[10.5px] font-semibold text-slate-600 tabular-nums leading-tight">
                      {toBnDigits(emptyBagTotals.total)} টি বস্তা
                    </span>
                  </button>
                </div>
              </div>

              {receiptCategory === 'খালি বস্তা' ? (
                <>
                  {/* Step 2 (Empty Bags): 2 Circular Category Icons (৩০ কেজির খালি বস্তা · ৫০ কেজির খালি বস্তা) */}
                  <div>
                    <div className="text-xs font-bold text-slate-700 mb-2">
                      খালি বস্তার ক্যাটাগরি নির্বাচন করুন
                    </div>
                    <div className="grid grid-cols-2 gap-3 max-w-xs sm:max-w-sm">
                      {(
                        [
                          {
                            key: '৩০ কেজি' as LsdBagType,
                            title: '৩০ কেজির খালি বস্তা',
                            count: emptyBagTotals['৩০ কেজি'],
                            icon: ShoppingBag,
                            tone: 'bg-indigo-50 border-indigo-200 text-indigo-700',
                          },
                          {
                            key: '৫০ কেজি' as LsdBagType,
                            title: '৫০ কেজির খালি বস্তা',
                            count: emptyBagTotals['৫০ কেজি'],
                            icon: Boxes,
                            tone: 'bg-sky-50 border-sky-200 text-sky-700',
                          },
                        ] as const
                      ).map((cat) => {
                        const Icon = cat.icon;
                        const active = selectedEmptyBagType === cat.key;
                        return (
                          <button
                            key={cat.key}
                            type="button"
                            onClick={() => setSelectedEmptyBagType(cat.key)}
                            className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-indigo-50/50 transition-colors cursor-pointer min-h-[104px]"
                          >
                            <div className="relative inline-flex items-center justify-center">
                              <span
                                className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${cat.tone} ${
                                  active ? 'ring-2 ring-indigo-600 ring-offset-2' : ''
                                }`}
                              >
                                <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
                              </span>
                              {active && (
                                <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-indigo-600 text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10">
                                  <Check className="h-3 w-3" />
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-slate-900 leading-snug">
                              {cat.title}
                            </span>
                            <span className="text-[10.5px] font-bold text-indigo-700 tabular-nums leading-tight">
                              মজুদ: {toBnDigits(cat.count)} টি
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 3 (Empty Bags): Separate Empty Bag Stock Entry Form */}
                  <div className="rounded-2xl border border-indigo-200 bg-indigo-50/30 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <ShoppingBag className="h-4 w-4 text-indigo-600" />
                        <span>
                          খালি বস্তা ·{' '}
                          {selectedEmptyBagType === '৩০ কেজি'
                            ? '৩০ কেজির খালি বস্তা'
                            : '৫০ কেজির খালি বস্তা'}
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">
                        এটি গুদামের পৃথক খালি বস্তা মজুদ হিসেবে পাক্ষিক প্রতিবেদনের (বস্তা) সারণিতে যুক্ত হবে
                      </span>
                    </div>

                    {/* Fixed Header: গুদাম নং · তারিখ · লেনদেনের ধরন */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white/80 rounded-xl border border-indigo-100 p-2.5">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          গুদাম নং
                        </label>
                        <select
                          value={fixedGodown}
                          onChange={(e) => setFixedGodown(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-indigo-600"
                        >
                          {godownOptions.map((g) => (
                            <option key={g} value={g}>
                              গুদাম {toBnDigits(g)}
                            </option>
                          ))}
                          <option value="__custom__">+ নতুন</option>
                        </select>
                        {fixedGodown === '__custom__' && (
                          <input
                            type="text"
                            value={customGodown}
                            onChange={(e) => setCustomGodown(e.target.value)}
                            placeholder="যেমন: ০৫"
                            className="mt-1.5 w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          তারিখ
                        </label>
                        <input
                          type="date"
                          value={fixedDate}
                          onChange={(e) => setFixedDate(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:border-indigo-600"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-600 mb-1">
                          লেনদেনের ধরন
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              { key: 'প্রাপ্তি' as LsdEmptyBagDirection, label: 'প্রাপ্তি (জমা)' },
                              { key: 'বিতরণ' as LsdEmptyBagDirection, label: 'বিতরণ/ইস্যু' },
                            ] as const
                          ).map((dir) => (
                            <button
                              key={dir.key}
                              type="button"
                              onClick={() => setEmptyBagDirection(dir.key)}
                              className={`min-h-[40px] rounded-xl border px-2 py-1 text-xs font-bold transition-all cursor-pointer ${
                                emptyBagDirection === dir.key
                                  ? dir.key === 'প্রাপ্তি'
                                    ? 'border-indigo-600 bg-indigo-600 text-white'
                                    : 'border-amber-600 bg-amber-600 text-white'
                                  : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {dir.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Empty Bag Draft Rows */}
                    <div className="space-y-2.5">
                      {emptyBagDrafts.map((row, idx) => (
                        <div
                          key={row.localId}
                          className="rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3 space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                            <span>খালি বস্তা #{toBnDigits(idx + 1)}</span>
                            {emptyBagDrafts.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEmptyBagDrafts((prev) =>
                                    prev.filter((x) => x.localId !== row.localId)
                                  )
                                }
                                className="text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>বাদ</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                খালি বস্তার ক্যাটাগরি
                              </label>
                              <select
                                value={row.bagType}
                                onChange={(e) =>
                                  setEmptyBagDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === row.localId
                                        ? {
                                            ...x,
                                            bagType: e.target.value as LsdBagType,
                                            bagTypeTouched: true,
                                          }
                                        : x
                                    )
                                  )
                                }
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-indigo-600"
                              >
                                <option value="৩০ কেজি">৩০ কেজির খালি বস্তা</option>
                                <option value="৫০ কেজি">৫০ কেজির খালি বস্তা</option>
                              </select>
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                বস্তার সংখ্যা
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={row.bags}
                                onChange={(e) =>
                                  setEmptyBagDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === row.localId
                                        ? { ...x, bags: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="০"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold tabular-nums focus:outline-none focus:border-indigo-600"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                ঘাটতি বস্তা (ঐচ্ছিক)
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={row.shortfallBags}
                                onChange={(e) =>
                                  setEmptyBagDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === row.localId
                                        ? { ...x, shortfallBags: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="০"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold tabular-nums focus:outline-none focus:border-indigo-600"
                              />
                            </div>

                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                উৎস / মন্তব্য (ঐচ্ছিক)
                              </label>
                              <input
                                type="text"
                                value={row.sourceOrNote}
                                onChange={(e) =>
                                  setEmptyBagDrafts((prev) =>
                                    prev.map((x) =>
                                      x.localId === row.localId
                                        ? { ...x, sourceOrNote: e.target.value }
                                        : x
                                    )
                                  )
                                }
                                placeholder="যেমন: প্রাথমিক মজুদ / মিলার"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:border-indigo-600"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Bottom Action Row: + Button & সেভ Button */}
                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEmptyBagDrafts((prev) => [
                            ...prev,
                            buildEmptyBagDraftRow(selectedEmptyBagType),
                          ])
                        }
                        aria-label="আরও খালি বস্তা সারি যোগ করুন"
                        title="আরও খালি বস্তা সারি যোগ করুন"
                        className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center rounded-xl border border-indigo-300 bg-white hover:bg-indigo-50 px-3.5 py-2 text-sm font-bold text-indigo-700 shadow-xs cursor-pointer"
                      >
                        <Plus className="h-5 w-5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveEmptyBagRows}
                        className="min-h-[44px] flex-1 sm:flex-initial sm:min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                      >
                        <Check className="h-4 w-4" />
                        <span>সেভ</span>
                      </button>
                    </div>
                  </div>

                  {/* Empty Bag Balance Summary & Entries List */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <ShoppingBag className="h-4 w-4 text-indigo-600" />
                        <span>
                          মজুদকৃত খালি বস্তা তালিকা (মোট {toBnDigits(emptyBagTotals.total)} টি)
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {(['ALL', '৩০ কেজি', '৫০ কেজি'] as const).map((f) => (
                          <button
                            key={f}
                            type="button"
                            onClick={() => setEmptyBagFilterType(f)}
                            className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer ${
                              emptyBagFilterType === f
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {f === 'ALL' ? 'সকল' : f}
                          </button>
                        ))}
                      </div>
                    </div>

                    {emptyBagBalances.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                        এখনো কোনো খালি বস্তা এন্ট্রি করা হয়নি।
                      </div>
                    ) : (
                      <>
                        {/* Godown & BagType Summary Cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                          {emptyBagBalances
                            .filter(
                              (row) =>
                                emptyBagFilterType === 'ALL' ||
                                row.bagType === emptyBagFilterType
                            )
                            .map((row) => (
                              <div
                                key={`${row.godownNo}::${row.bagType}`}
                                className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-3 flex items-center justify-between gap-2"
                              >
                                <div>
                                  <div className="text-xs font-bold text-slate-900">
                                    {row.bagTypeLabel}
                                  </div>
                                  <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                                    গুদাম {toBnDigits(row.godownNo)} · রেকর্ড:{' '}
                                    {toBnDigits(row.recordBags)} টি
                                    {row.shortfallBags > 0
                                      ? ` · ঘাটতি: ${toBnDigits(row.shortfallBags)} টি`
                                      : ''}
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="text-sm font-bold text-indigo-700 tabular-nums">
                                    {toBnDigits(row.verifiedBags)} টি
                                  </div>
                                  <div className="text-[10px] text-slate-500">নিট মজুদ</div>
                                </div>
                              </div>
                            ))}
                        </div>

                        {/* Individual Empty Bag Entry Log */}
                        <div className="space-y-1.5 pt-2 border-t border-slate-100 max-h-80 overflow-y-auto">
                          {[...emptyBags]
                            .filter(
                              (e) =>
                                emptyBagFilterType === 'ALL' ||
                                e.bagType === emptyBagFilterType
                            )
                            .reverse()
                            .map((e) => (
                              <div
                                key={e.id}
                                className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-bold text-slate-900">
                                    {e.bagType === '৩০ কেজি'
                                      ? '৩০ কেজির খালি বস্তা'
                                      : '৫০ কেজির খালি বস্তা'}{' '}
                                    ·{' '}
                                    <span
                                      className={
                                        e.direction === 'বিতরণ'
                                          ? 'text-amber-700'
                                          : 'text-indigo-700'
                                      }
                                    >
                                      {e.direction === 'বিতরণ' ? 'বিতরণ/বিয়োগ' : 'প্রাপ্তি/জমা'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                                    গুদাম {toBnDigits(e.godownNo)} · {formatBnDate(e.entryDate)}
                                    {e.sourceOrNote ? ` · ${e.sourceOrNote}` : ''}
                                    {e.shortfallBags
                                      ? ` · ঘাটতি: ${toBnDigits(e.shortfallBags)} টি`
                                      : ''}
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="font-bold text-slate-900 tabular-nums">
                                    {e.direction === 'বিতরণ' ? '-' : '+'}
                                    {toBnDigits(e.bags)} টি
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingEmptyBag(e);
                                      setEditEmptyBagForm({
                                        godownNo: e.godownNo,
                                        bagType: e.bagType,
                                        entryDate: e.entryDate,
                                        direction: e.direction,
                                        bags: String(e.bags),
                                        shortfallBags: e.shortfallBags
                                          ? String(e.shortfallBags)
                                          : '',
                                        sourceOrNote: e.sourceOrNote || '',
                                      });
                                    }}
                                    className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 cursor-pointer"
                                    title="এডিট"
                                  >
                                    <Edit3 className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => showFeedback(onDeleteEmptyBag(e.id))}
                                    className="p-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 text-rose-700 cursor-pointer"
                                    title="মুছুন"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              </div>
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* Step 2: Circular Receipt Sector Icons Grid (Upazila style) */}
                  <div>
                    <div className="text-xs font-bold text-slate-700 mb-2">
                      প্রাপ্তি খাত ({receiptCommodity})
                    </div>
                    <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-7 gap-y-4 gap-x-2">
                      {commoditySectors.map((sec) => {
                        const Icon = SECTOR_ICONS[sec.iconKey] || Package;
                        const tone =
                          SECTOR_CIRCLE_TONES[sec.iconKey] ||
                          'bg-rose-50 border-rose-200 text-[#E2136E]';
                        const active = activeSector?.id === sec.id;
                        const secCode = getSectorKhamalCode(sec);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            onClick={() => setSelectedSectorId(sec.id)}
                            className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[104px]"
                          >
                            <div className="relative inline-flex items-center justify-center">
                              <span
                                className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${tone} ${
                                  active ? 'ring-2 ring-[#E2136E] ring-offset-2' : ''
                                }`}
                              >
                                <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
                              </span>
                              {active && (
                                <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-[#E2136E] text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10">
                                  <Check className="h-3 w-3" />
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                              {sec.name}
                            </span>
                            {secCode && (
                              <span className="text-[10px] font-bold text-[#E2136E] leading-none">
                                {secCode}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

              {/* Step 3: Khamal Receipt Entry Form */}
              {activeSector && (
                <div className="rounded-2xl border border-rose-200 bg-rose-50/30 p-3.5 sm:p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Boxes className="h-4 w-4 text-[#E2136E]" />
                      <span>
                        {receiptCommodity} · {activeSector.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLsdTab('settings')}
                      className="text-[11px] font-bold text-[#E2136E] hover:underline cursor-pointer"
                    >
                      {activeSectorCode
                        ? `কোড: ${activeSectorCode} (পরিবর্তন)`
                        : 'সেটিংস থেকে কোড সেট করুন'}
                    </button>
                  </div>

                  {/* Fixed Header Pair: গুদাম নং · তারিখ · বস্তার ধরন */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 bg-white/80 rounded-xl border border-rose-100 p-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        গুদাম নং
                      </label>
                      <select
                        value={fixedGodown}
                        onChange={(e) => setFixedGodown(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-[#E2136E]"
                      >
                        {godownOptions.map((g) => (
                          <option key={g} value={g}>
                            গুদাম {toBnDigits(g)}
                          </option>
                        ))}
                        <option value="__custom__">+ নতুন</option>
                      </select>
                      {fixedGodown === '__custom__' && (
                        <input
                          type="text"
                          value={customGodown}
                          onChange={(e) => setCustomGodown(e.target.value)}
                          placeholder="যেমন: ০৫"
                          className="mt-1.5 w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        তারিখ
                      </label>
                      <input
                        type="date"
                        value={fixedDate}
                        onChange={(e) => setFixedDate(e.target.value)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold focus:outline-none focus:border-[#E2136E]"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        বস্তার ধরন
                      </label>
                      <select
                        value={fixedBagType}
                        onChange={(e) => setFixedBagType(e.target.value as LsdBagType)}
                        className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-bold focus:outline-none focus:border-[#E2136E]"
                      >
                        <option value="৫০ কেজি">৫০ কেজির বস্তা</option>
                        <option value="৩০ কেজি">৩০ কেজির বস্তা</option>
                      </select>
                    </div>
                  </div>

                  {/* Simplified Khamal Entry Rows (Code + Serial + Card No + Bags + Qty + Comment) */}
                  <div className="space-y-2.5">
                    {draftRows.map((row, rIdx) => {
                      const previewNo = formatKhamalNo(row.code, row.serial, row.cardNo);
                      const rowSerialNum = parsePositiveSerial(row.serial);
                      const isUsedInSaved =
                        rowSerialNum !== null &&
                        khamalSuggestion.usedSerialsInYear.includes(rowSerialNum);
                      const isDupInBatch =
                        rowSerialNum !== null &&
                        draftRows.some(
                          (other, oIdx) =>
                            oIdx < rIdx && parsePositiveSerial(other.serial) === rowSerialNum
                        );

                      return (
                        <div
                          key={row.localId}
                          className="rounded-xl border border-slate-200 bg-white p-2.5 sm:p-3 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-500">
                            <div className="flex flex-wrap items-center gap-2">
                              <span>খামাল #{toBnDigits(rIdx + 1)}</span>
                              {previewNo && (
                                <span className="rounded-lg bg-rose-50 border border-rose-200 px-2 py-0.5 text-xs font-bold text-[#E2136E] tabular-nums">
                                  {previewNo}
                                </span>
                              )}
                            </div>
                            {draftRows.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftRows((prev) =>
                                    prev.filter((x) => x.localId !== row.localId)
                                  )
                                }
                                className="text-rose-600 hover:text-rose-800 inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>বাদ</span>
                              </button>
                            )}
                          </div>

                          {/* Khamal Card Number Structured Parts: কোড / সিরিয়াল / কার্ড নং */}
                          <div className="grid grid-cols-12 gap-2">
                            <div className="col-span-5 sm:col-span-4">
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                খামাল কোড
                              </label>
                              <input
                                type="text"
                                value={row.code}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'code', e.target.value)
                                }
                                placeholder="যেমন: চা/বো/ফ"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-slate-50/70 px-2.5 py-1.5 text-xs font-bold text-slate-900 focus:bg-white focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                            <div className="col-span-3 sm:col-span-3">
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                সিরিয়াল
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={row.serial}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'serial', e.target.value)
                                }
                                placeholder="১"
                                className={`w-full min-h-[40px] rounded-xl border px-2 py-1.5 text-xs font-bold text-center tabular-nums focus:outline-none ${
                                  isUsedInSaved || isDupInBatch
                                    ? 'border-rose-400 bg-rose-50 text-rose-900'
                                    : 'border-slate-300 focus:border-[#E2136E]'
                                }`}
                              />
                            </div>
                            <div className="col-span-4 sm:col-span-5">
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                কার্ড নং
                              </label>
                              <input
                                type="text"
                                inputMode="numeric"
                                value={row.cardNo}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'cardNo', e.target.value)
                                }
                                placeholder="১২১৬১৬৪"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5 text-xs font-bold tabular-nums focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                          </div>

                          {(isUsedInSaved || isDupInBatch) && rowSerialNum !== null && (
                            <div className="text-[11px] font-bold text-rose-700 flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                {toBnDigits(khamalSuggestion.year)} সালে {receiptCommodity}-এর সিরিয়াল নং{' '}
                                {toBnDigits(rowSerialNum)} ইতিমধ্যে ব্যবহৃত হয়েছে! অনুগ্রহ করে নতুন সিরিয়াল দিন।
                              </span>
                            </div>
                          )}

                          {/* Bags, Quantity & Comment */}
                          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                বস্তার সংখ্যা
                              </label>
                              <input
                                type="number"
                                min="0"
                                value={row.bags}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'bags', e.target.value)
                                }
                                placeholder="০"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold tabular-nums focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                পরিমাণ (মে.টন)
                              </label>
                              <input
                                type="number"
                                step="0.001"
                                min="0"
                                value={row.qty}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'qty', e.target.value)
                                }
                                placeholder="০.০০০"
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-bold tabular-nums focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                            <div className="col-span-2 sm:col-span-1">
                              <label className="block text-[11px] font-bold text-slate-600 mb-0.5">
                                মন্তব্য (ঐচ্ছিক)
                              </label>
                              <input
                                type="text"
                                value={row.comment}
                                onChange={(e) =>
                                  handleDraftFieldChange(row.localId, 'comment', e.target.value)
                                }
                                placeholder={activeSector.reportGroupLabel || 'বোরো/২৬'}
                                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 text-xs focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Bottom Action Row: + Button & Single সেভ Button */}
                  <div className="flex items-center justify-end gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={handleAddDraftRow}
                      aria-label="আরও খামাল সারি যোগ করুন"
                      title="আরও খামাল সারি যোগ করুন"
                      className="min-h-[44px] min-w-[48px] inline-flex items-center justify-center rounded-xl border border-rose-300 bg-white hover:bg-rose-50 px-3.5 py-2 text-sm font-bold text-[#E2136E] shadow-xs cursor-pointer"
                    >
                      <Plus className="h-5 w-5" />
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveReceiptRows}
                      className="min-h-[44px] flex-1 sm:flex-initial sm:min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                    >
                      <Check className="h-4 w-4" />
                      <span>সেভ</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Khamal Stock Ledger Table / Cards */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-[#E2136E]" />
                    <span>মজুদকৃত খামাল তালিকা ({toBnDigits(filteredBalances.length)}টি)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {(['ALL', 'চাল', 'ধান', 'গম'] as const).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setKhamarFilterCommodity(f)}
                        className={`min-h-[34px] rounded-lg px-2.5 py-1 text-xs font-bold border cursor-pointer ${
                          khamarFilterCommodity === f
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f === 'ALL' ? 'সকল' : f}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredBalances.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                    এখনো কোনো খামাল এন্ট্রি করা হয়নি।
                  </div>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {filteredBalances.map((b) => {
                      const k = b.khamar;
                      return (
                        <div
                          key={k.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/50 p-3 flex flex-col justify-between gap-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-bold text-slate-900 break-words">
                                {toBnDigits(k.khamarNo)}
                              </div>
                              <div className="text-[11px] text-slate-600 mt-0.5">
                                {k.commodity} · গোডাউন {toBnDigits(k.godownNo)} · {k.sectorName} ·{' '}
                                {formatBnDate(k.receiptDate)}
                              </div>
                            </div>
                            <span className="text-xs font-bold text-[#E2136E] tabular-nums shrink-0">
                              {formatBnQty(b.verifiedQty)} মে.টন
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700 tabular-nums pt-1 border-t border-slate-200/70">
                            <span>
                              বস্তা: <strong>{toBnDigits(b.verifiedBags)}</strong> ({k.bagType})
                            </span>
                            <span>
                              গড় ওজন: <strong>{toBnDigits(b.avgBagWeightKg.toFixed(2))} কেজি</strong>
                            </span>
                            {b.shortfallQty > 0.0005 && (
                              <span className="font-bold text-amber-700">
                                ঘাটতি: {formatBnQty(b.shortfallQty)} মে.টন
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-end gap-1.5 pt-1">
                            <button
                              type="button"
                              onClick={() => openShortfallModal(b)}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-900 cursor-pointer"
                            >
                              <Scale className="h-3.5 w-3.5" />
                              <span>ঘাটতি</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const parsed = parseKhamalSerialAndCard(k);
                                setEditingKhamar(k);
                                setEditKhamarForm({
                                  godownNo: k.godownNo,
                                  code: parsed.code || k.khamarNo,
                                  serial: parsed.serialText,
                                  cardNo: parsed.cardNo,
                                  bagType: k.bagType,
                                  initialBags: String(k.initialBags),
                                  initialQty: String(k.initialQty),
                                  receiptDate: k.receiptDate,
                                  comment: k.comment || '',
                                });
                              }}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              <span>এডিট</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => showFeedback(onDeleteKhamar(k.id))}
                              className="min-h-[34px] inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-rose-700 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
                </>
              )}
            </div>

            {/* PAGE 1: বিতরণ (Commodity Sub-menu: চাল · ধান · গম -> DO / অন্য কেন্দ্রে প্রেরণ / ধান ক্রাশিং) */}
            <div className="w-full shrink-0 snap-center snap-always space-y-5 pl-0.5">
              {/* Commodity Sub-Menu inside বিতরণ (Upazila-style Circular Icons: চাল · ধান · গম) */}
              <div className="grid grid-cols-3 gap-2.5 max-w-md pt-1">
                {(
                  [
                    {
                      key: 'চাল' as LsdCommodity,
                      label: 'চাল',
                      icon: Wheat,
                      count: pendingDos.filter((p) => p.commodity === 'চাল').length,
                      unit: 'ডিও',
                      tone: 'bg-rose-50 border-rose-200 text-[#E2136E]',
                      ring: 'ring-[#E2136E]',
                      badge: 'bg-[#E2136E]',
                    },
                    {
                      key: 'ধান' as LsdCommodity,
                      label: 'ধান',
                      icon: Sprout,
                      count: paddyAvailableKhamars.length,
                      unit: 'খামাল',
                      tone: 'bg-amber-50 border-amber-200 text-amber-700',
                      ring: 'ring-amber-600',
                      badge: 'bg-amber-600',
                    },
                    {
                      key: 'গম' as LsdCommodity,
                      label: 'গম',
                      icon: Package,
                      count: pendingDos.filter((p) => p.commodity === 'গম').length,
                      unit: 'ডিও',
                      tone: 'bg-emerald-50 border-emerald-200 text-emerald-700',
                      ring: 'ring-emerald-600',
                      badge: 'bg-emerald-600',
                    },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = deliveryCommodity === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => switchDeliveryCommodity(tab.key)}
                      className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[100px]"
                    >
                      <div className="relative inline-flex items-center justify-center">
                        <span
                          className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${tab.tone} ${
                            active ? `ring-2 ${tab.ring} ring-offset-2` : ''
                          }`}
                        >
                          <Icon className="h-6 w-6 sm:h-7 sm:w-7" />
                        </span>
                        {tab.count > 0 && (
                          <span
                            className={`absolute -top-1.5 left-1/2 -translate-x-1/2 inline-flex items-center rounded-full ${tab.badge} text-white border border-white shadow-xs px-2 py-0.5 text-[10px] font-bold leading-none whitespace-nowrap tabular-nums z-10`}
                          >
                            {toBnDigits(tab.count)} {tab.unit}
                          </span>
                        )}
                      </div>
                      <span className="text-xs sm:text-sm font-bold text-slate-900 leading-snug">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* VIEW A: অন্য কেন্দ্রে প্রেরণ (ভি ইনভয়েস) */}
              {deliveryMode === 'v-invoice' ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setDeliveryMode(deliveryCommodity === 'ধান' ? 'crushing' : 'do')
                      }
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4 text-[#E2136E]" />
                      <span>খাত তালিকায় ফিরুন</span>
                    </button>
                    <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <Truck className="h-4 w-4 text-[#E2136E]" />
                      <span>অন্য কেন্দ্রে প্রেরণ (ভি ইনভয়েস · {deliveryCommodity})</span>
                    </div>
                  </div>

                  {/* V-Invoice Header Inputs (No DO No — asks ভি ইনভয়েস নং + কেন্দ্রের নাম + তারিখ) */}
                  <div className="rounded-2xl border border-rose-200 bg-rose-50/30 p-3.5 sm:p-4 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          ভি ইনভয়েস নং *
                        </label>
                        <input
                          type="text"
                          value={vInvoiceNo}
                          onChange={(e) => setVInvoiceNo(e.target.value)}
                          placeholder="যেমন: ভি-১০২/২৬"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold focus:outline-none focus:border-[#E2136E]"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          প্রেরণকৃত কেন্দ্রের নাম *
                        </label>
                        <input
                          type="text"
                          value={vInvoiceCenter}
                          onChange={(e) => setVInvoiceCenter(e.target.value)}
                          placeholder="যেমন: বরিশাল এলএসডি"
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold focus:outline-none focus:border-[#E2136E]"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                        <input
                          type="date"
                          value={vInvoiceDate}
                          onChange={(e) => setVInvoiceDate(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          মন্তব্য (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={vInvoiceNote}
                          onChange={(e) => setVInvoiceNote(e.target.value)}
                          placeholder="প্রেরণ সংক্রান্ত নোট..."
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                        />
                      </div>
                    </div>

                    {/* Multi-Khamal Selector */}
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          প্রেরণের জন্য খামাল নির্বাচন করুন ({deliveryCommodity}) — ক্লিক করলে বস্তা ও পরিমাণ অটো যুক্ত হবে
                        </span>
                        {commodityAvailableKhamars.length > 0 && (
                          <button
                            type="button"
                            onClick={handleToggleAllVInvoiceKhamars}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                          >
                            {commodityAvailableKhamars.every(
                              (b) => Boolean(vInvoiceSelected[b.khamar.id])
                            )
                              ? 'নির্বাচন বাতিল'
                              : 'সব খামাল নির্বাচন'}
                          </button>
                        )}
                      </div>

                      {commodityAvailableKhamars.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-6 text-center text-xs text-slate-500">
                          প্রেরণের জন্য {deliveryCommodity}-এর কোনো মজুদকৃত খামাল নেই।
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                          {commodityAvailableKhamars.map((b) => {
                            const isSel = Boolean(vInvoiceSelected[b.khamar.id]);
                            return (
                              <button
                                key={b.khamar.id}
                                type="button"
                                onClick={() => toggleVInvoiceKhamar(b)}
                                className={`rounded-xl border p-2.5 text-left space-y-1 transition-all cursor-pointer ${
                                  isSel
                                    ? 'border-[#E2136E] bg-white ring-2 ring-[#E2136E]'
                                    : 'border-slate-200 bg-white/90 hover:bg-white'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold text-slate-900 break-words">
                                    {toBnDigits(b.khamar.khamarNo)}
                                  </span>
                                  {isSel && (
                                    <CheckCircle2 className="h-4 w-4 text-[#E2136E] shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  গোডাউন {toBnDigits(b.khamar.godownNo)} · {b.khamar.sectorName}
                                </div>
                                <div className="text-[11px] font-bold text-slate-800 tabular-nums">
                                  {toBnDigits(b.verifiedBags)} বস্তা · {formatBnQty(b.verifiedQty)} মে.টন
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Auto-filled selected khamals breakdown */}
                    {Object.keys(vInvoiceSelected).length > 0 && (() => {
                      const selectedRows = commodityAvailableKhamars.filter(
                        (b) => vInvoiceSelected[b.khamar.id]
                      );
                      const totBags = selectedRows.reduce(
                        (s, b) =>
                          s + Math.max(0, Math.round(Number(vInvoiceSelected[b.khamar.id]?.bags) || 0)),
                        0
                      );
                      const totQty = round3(
                        selectedRows.reduce(
                          (s, b) =>
                            s + Math.max(0, Number(vInvoiceSelected[b.khamar.id]?.qty) || 0),
                          0
                        )
                      );
                      return (
                        <div className="rounded-xl border border-rose-200 bg-white p-3 space-y-2.5">
                          <div className="text-xs font-bold text-slate-900">
                            নির্বাচিত খামালের প্রেরিত বস্তা ও পরিমাণ
                          </div>
                          <div className="space-y-2">
                            {selectedRows.map((b) => {
                              const entry = vInvoiceSelected[b.khamar.id];
                              return (
                                <div
                                  key={`vinv-${b.khamar.id}`}
                                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs"
                                >
                                  <div className="col-span-12 sm:col-span-5">
                                    <div className="font-bold text-slate-900">
                                      {toBnDigits(b.khamar.khamarNo)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                      গোডাউন {toBnDigits(b.khamar.godownNo)} · মজুদ: {toBnDigits(b.verifiedBags)} বস্তা / {formatBnQty(b.verifiedQty)} মে.টন
                                    </div>
                                  </div>
                                  <div className="col-span-5 sm:col-span-3">
                                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                      বস্তা
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      max={b.verifiedBags}
                                      value={entry.bags}
                                      onChange={(e) =>
                                        setVInvoiceSelected((prev) => ({
                                          ...prev,
                                          [b.khamar.id]: { ...prev[b.khamar.id], bags: e.target.value },
                                        }))
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums"
                                    />
                                  </div>
                                  <div className="col-span-5 sm:col-span-3">
                                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                      পরিমাণ (মে.টন)
                                    </label>
                                    <input
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      max={b.verifiedQty}
                                      value={entry.qty}
                                      onChange={(e) =>
                                        setVInvoiceSelected((prev) => ({
                                          ...prev,
                                          [b.khamar.id]: { ...prev[b.khamar.id], qty: e.target.value },
                                        }))
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums"
                                    />
                                  </div>
                                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => toggleVInvoiceKhamar(b)}
                                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="বাদ দিন"
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                            <div className="text-xs font-bold text-slate-800 tabular-nums">
                              মোট: {toBnDigits(selectedRows.length)}টি খামাল · {toBnDigits(totBags)} বস্তা ·{' '}
                              <span className="text-[#E2136E]">{formatBnQty(totQty)} মে.টন</span>
                            </div>
                            <button
                              type="button"
                              onClick={handleConfirmVInvoiceTransfer}
                              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                            >
                              <Truck className="h-4 w-4" />
                              <span>অন্য কেন্দ্রে প্রেরণ নিশ্চিত করুন</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : deliveryCommodity === 'ধান' ? (
                /* VIEW B: ধান বিতরণ -> ক্রাশিং (মিলে প্রেরণ) */
                <div className="space-y-4">
                  {/* Paddy sub-mode circular icons: ধান ক্রাশিং (মিল) vs অন্য কেন্দ্রে প্রেরণ */}
                  <div className="grid grid-cols-2 gap-3 max-w-xs sm:max-w-sm pt-1">
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('crushing')}
                      className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-amber-50/60 transition-colors cursor-pointer min-h-[100px]"
                    >
                      <div className="relative inline-flex items-center justify-center">
                        <span
                          className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border bg-amber-50 border-amber-200 text-amber-700 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                            deliveryMode === 'crushing'
                              ? 'ring-2 ring-amber-600 ring-offset-2'
                              : ''
                          }`}
                        >
                          <Building2 className="h-6 w-6 sm:h-7 sm:w-7" />
                        </span>
                        {deliveryMode === 'crushing' && (
                          <span className="absolute -top-0.5 -right-0.5 h-5 w-5 rounded-full bg-amber-600 text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <span className="text-xs font-bold text-slate-900 leading-snug">
                        ধান ক্রাশিং (মিল)
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeliveryMode('v-invoice')}
                      className="group flex flex-col items-center text-center gap-1.5 p-2 rounded-2xl hover:bg-rose-50/60 transition-colors cursor-pointer min-h-[100px]"
                    >
                      <div className="relative inline-flex items-center justify-center">
                        <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border bg-rose-50 border-rose-200 text-[#E2136E] flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                          <Truck className="h-6 w-6 sm:h-7 sm:w-7" />
                        </span>
                      </div>
                      <span className="text-xs font-bold text-slate-900 leading-snug">
                        অন্য কেন্দ্রে প্রেরণ
                      </span>
                    </button>
                  </div>

                  {/* Paddy Crushing Form */}
                  <div className="rounded-2xl border border-amber-200 bg-amber-50/30 p-3.5 sm:p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                        <Building2 className="h-4 w-4 text-amber-700" />
                        <span>ধান ক্রাশিংয়ের জন্য মিলে প্রেরণ</span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-600">
                        মজুদকৃত ধানের খামাল থেকে ক্রাশিংয়ের জন্য মিলে প্রেরণ রেকর্ড করুন
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">তারিখ *</label>
                        <input
                          type="date"
                          value={crushingDate}
                          onChange={(e) => setCrushingDate(e.target.value)}
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-semibold"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">মিলের নাম *</label>
                        {millerOptions.length > 0 ? (
                          <div className="space-y-1.5">
                            <select
                              value={crushingSelectedMillOption}
                              onChange={(e) => setCrushingSelectedMillOption(e.target.value)}
                              className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold focus:outline-none focus:border-amber-600"
                            >
                              {millerOptions.map((mName) => (
                                <option key={mName} value={mName}>
                                  {mName}
                                </option>
                              ))}
                              <option value="__custom__">+ নতুন মিলের নাম লিখুন</option>
                            </select>
                            {crushingSelectedMillOption === '__custom__' && (
                              <input
                                type="text"
                                value={crushingCustomMillName}
                                onChange={(e) => setCrushingCustomMillName(e.target.value)}
                                placeholder="মিলের নাম লিখুন..."
                                className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold"
                              />
                            )}
                          </div>
                        ) : (
                          <input
                            type="text"
                            value={crushingCustomMillName}
                            onChange={(e) => setCrushingCustomMillName(e.target.value)}
                            placeholder="যেমন: মেসার্স রহমান অটো রাইস মিল"
                            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold focus:outline-none focus:border-amber-600"
                          />
                        )}
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          মন্তব্য (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={crushingNote}
                          onChange={(e) => setCrushingNote(e.target.value)}
                          placeholder="যেমন: বোরো ধান ক্রাশিং..."
                          className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5"
                        />
                      </div>
                    </div>

                    {/* Multi-Khamal Picker for Paddy */}
                    <div className="space-y-2 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-bold text-slate-700">
                          ক্রাশিংয়ের জন্য ধানের খামাল নং সিলেক্ট করুন (একসাথে একাধিক খামাল সিলেক্ট করা যাবে)
                        </span>
                        {paddyAvailableKhamars.length > 0 && (
                          <button
                            type="button"
                            onClick={handleToggleAllCrushingKhamars}
                            className="min-h-[34px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                          >
                            {paddyAvailableKhamars.every(
                              (b) => Boolean(crushingSelected[b.khamar.id])
                            )
                              ? 'নির্বাচন বাতিল'
                              : 'সব ধান খামাল সিলেক্ট'}
                          </button>
                        )}
                      </div>

                      {paddyAvailableKhamars.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-slate-300 bg-white py-6 text-center text-xs text-slate-500">
                          ক্রাশিংয়ের জন্য কোনো ধানের খামাল মজুদে নেই। প্রথমে «প্রাপ্তি» থেকে ধানের খামাল যোগ করুন।
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
                          {paddyAvailableKhamars.map((b) => {
                            const isSel = Boolean(crushingSelected[b.khamar.id]);
                            return (
                              <button
                                key={b.khamar.id}
                                type="button"
                                onClick={() => toggleCrushingKhamar(b)}
                                className={`rounded-xl border p-2.5 text-left space-y-1 transition-all cursor-pointer ${
                                  isSel
                                    ? 'border-amber-600 bg-white ring-2 ring-amber-600'
                                    : 'border-slate-200 bg-white/90 hover:bg-white'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold text-slate-900 break-words">
                                    {toBnDigits(b.khamar.khamarNo)}
                                  </span>
                                  {isSel && (
                                    <CheckCircle2 className="h-4 w-4 text-amber-600 shrink-0" />
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  গোডাউন {toBnDigits(b.khamar.godownNo)} · {b.khamar.sectorName}
                                </div>
                                <div className="text-[11px] font-bold text-amber-800 tabular-nums">
                                  {toBnDigits(b.verifiedBags)} বস্তা · {formatBnQty(b.verifiedQty)} মে.টন
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Auto-populated Selected Paddy Khamals Summary */}
                    {Object.keys(crushingSelected).length > 0 && (() => {
                      const selectedRows = paddyAvailableKhamars.filter(
                        (b) => crushingSelected[b.khamar.id]
                      );
                      const totBags = selectedRows.reduce(
                        (s, b) =>
                          s + Math.max(0, Math.round(Number(crushingSelected[b.khamar.id]?.bags) || 0)),
                        0
                      );
                      const totQty = round3(
                        selectedRows.reduce(
                          (s, b) =>
                            s + Math.max(0, Number(crushingSelected[b.khamar.id]?.qty) || 0),
                          0
                        )
                      );
                      return (
                        <div className="rounded-xl border border-amber-200 bg-white p-3 space-y-2.5">
                          <div className="text-xs font-bold text-slate-900">
                            নির্বাচিত ধানের খামাল (স্বয়ংক্রিয় বস্তা ও পরিমাণ)
                          </div>
                          <div className="space-y-2">
                            {selectedRows.map((b) => {
                              const entry = crushingSelected[b.khamar.id];
                              return (
                                <div
                                  key={`crush-${b.khamar.id}`}
                                  className="grid grid-cols-12 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2 text-xs"
                                >
                                  <div className="col-span-12 sm:col-span-5">
                                    <div className="font-bold text-slate-900">
                                      {toBnDigits(b.khamar.khamarNo)}
                                    </div>
                                    <div className="text-[11px] text-slate-500 tabular-nums">
                                      গোডাউন {toBnDigits(b.khamar.godownNo)} · মজুদ: {toBnDigits(b.verifiedBags)} বস্তা / {formatBnQty(b.verifiedQty)} মে.টন
                                    </div>
                                  </div>
                                  <div className="col-span-5 sm:col-span-3">
                                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                      বস্তা
                                    </label>
                                    <input
                                      type="number"
                                      min="0"
                                      max={b.verifiedBags}
                                      value={entry.bags}
                                      onChange={(e) =>
                                        setCrushingSelected((prev) => ({
                                          ...prev,
                                          [b.khamar.id]: { ...prev[b.khamar.id], bags: e.target.value },
                                        }))
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums"
                                    />
                                  </div>
                                  <div className="col-span-5 sm:col-span-3">
                                    <label className="block text-[10px] font-bold text-slate-600 mb-0.5">
                                      পরিমাণ (মে.টন)
                                    </label>
                                    <input
                                      type="number"
                                      step="0.001"
                                      min="0"
                                      max={b.verifiedQty}
                                      value={entry.qty}
                                      onChange={(e) =>
                                        setCrushingSelected((prev) => ({
                                          ...prev,
                                          [b.khamar.id]: { ...prev[b.khamar.id], qty: e.target.value },
                                        }))
                                      }
                                      className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold tabular-nums"
                                    />
                                  </div>
                                  <div className="col-span-2 sm:col-span-1 flex justify-end">
                                    <button
                                      type="button"
                                      onClick={() => toggleCrushingKhamar(b)}
                                      className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                      title="বাদ দিন"
                                    >
                                      <X className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
                            <div className="text-xs font-bold text-slate-800 tabular-nums">
                              মোট: {toBnDigits(selectedRows.length)}টি খামাল · {toBnDigits(totBags)} বস্তা ·{' '}
                              <span className="text-amber-700">{formatBnQty(totQty)} মে.টন</span>
                            </div>
                            <button
                              type="button"
                              onClick={handleConfirmPaddyCrushing}
                              className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              <span>ক্রাশিংয়ে প্রেরণ নিশ্চিত করুন</span>
                            </button>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              ) : deliveryStep === 'select-do' ? (
                /* VIEW C: চাল / গম খাত নির্বাচন (ডিও খাতসমূহ + অন্য কেন্দ্রে প্রেরণ) */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs sm:text-sm font-bold text-slate-900 flex items-center gap-1.5">
                      <ClipboardList className="h-4 w-4 text-[#E2136E]" />
                      <span>
                        {deliveryCommodity} বিতরণ খাত (অপেক্ষমাণ ডিও: {toBnDigits(commodityPendingDos.length)}টি)
                      </span>
                    </div>
                    {commodityPendingDos.length > 0 && (
                      <button
                        type="button"
                        onClick={handleSelectAllCategoriesAndDos}
                        className="min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                      >
                        {selectedDoIds.length === commodityPendingDos.length
                          ? 'নির্বাচন বাতিল'
                          : 'সব ডিও খাত নির্বাচন'}
                      </button>
                    )}
                  </div>

                  {/* Circular Category Icon Grid (Pending DO Categories + অন্য কেন্দ্রে প্রেরণ) */}
                  <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-y-4 gap-x-2.5 pt-2">
                    {commodityCategorySummaries.map((cs) => {
                      const catSelectedCount = cs.dos.filter((d) =>
                        selectedDoIds.includes(d.doIssue.id)
                      ).length;
                      const isAllCatSelected = catSelectedCount === cs.dos.length;
                      const isPartialCatSelected = catSelectedCount > 0 && !isAllCatSelected;
                      const isExpanded = expandedCategory === cs.category;

                      return (
                        <div
                          key={cs.category}
                          className="flex flex-col items-center text-center gap-1.5 p-1.5 rounded-2xl hover:bg-rose-50/50 transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => toggleCategoryMultiSelect(cs.category)}
                            className="group flex flex-col items-center text-center gap-1.5 cursor-pointer w-full"
                          >
                            <div className="relative inline-flex items-center justify-center">
                              <span
                                className={`h-14 w-14 sm:h-16 sm:w-16 rounded-full border bg-rose-50 border-rose-200 text-[#E2136E] flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform ${
                                  isAllCatSelected
                                    ? 'ring-2 ring-[#E2136E] ring-offset-2'
                                    : isPartialCatSelected
                                      ? 'ring-2 ring-amber-500 ring-offset-2'
                                      : ''
                                }`}
                              >
                                <Wheat className="h-6 w-6 sm:h-7 sm:w-7" />
                              </span>
                              <span className="absolute -top-2 left-1/2 -translate-x-1/2 inline-flex items-center rounded-full bg-amber-500 text-white border border-white shadow-xs px-2 py-0.5 text-[10px] font-bold leading-none whitespace-nowrap tabular-nums z-10">
                                {toBnDigits(cs.doCount)} ডিও
                              </span>
                              {isAllCatSelected && (
                                <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-[#E2136E] text-white border-2 border-white shadow-xs inline-flex items-center justify-center z-10">
                                  <Check className="h-3 w-3" />
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                              {cs.category}
                            </span>
                            <span className="text-[10.5px] font-semibold text-slate-600 tabular-nums leading-tight">
                              {formatBnQty(cs.totalRemainingQty)} মে.টন
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedCategory(isExpanded ? null : cs.category)
                            }
                            className="min-h-[28px] rounded-full border border-slate-200 bg-white hover:border-[#E2136E] hover:text-[#E2136E] px-2.5 py-0.5 text-[10.5px] font-bold text-slate-700 cursor-pointer transition-colors"
                          >
                            {isExpanded ? 'বন্ধ করুন' : 'ডিও বাছাই'}
                          </button>
                        </div>
                      );
                    })}

                    {/* Additional খাত: অন্য কেন্দ্রে প্রেরণ (ভি ইনভয়েস এর মাধ্যমে) */}
                    <button
                      type="button"
                      onClick={() => setDeliveryMode('v-invoice')}
                      className="group flex flex-col items-center text-center gap-1.5 p-1.5 rounded-2xl hover:bg-indigo-50/60 transition-colors cursor-pointer"
                    >
                      <div className="relative inline-flex items-center justify-center">
                        <span className="h-14 w-14 sm:h-16 sm:w-16 rounded-full border bg-indigo-50 border-indigo-200 text-indigo-700 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform">
                          <Truck className="h-6 w-6 sm:h-7 sm:w-7" />
                        </span>
                      </div>
                      <span className="text-xs font-bold text-slate-900 leading-snug">
                        অন্য কেন্দ্রে প্রেরণ
                      </span>
                      <span className="text-[10.5px] font-semibold text-indigo-700 leading-tight">
                        ভি ইনভয়েস নং মূলে
                      </span>
                    </button>
                  </div>

                  {commodityCategorySummaries.length === 0 && (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50/50 py-4 text-center text-xs text-slate-600">
                      {deliveryCommodity} খাতে বিতরণের জন্য কোনো অপেক্ষমাণ ডিও নেই। তবে উপরের «অন্য কেন্দ্রে প্রেরণ» কার্ড থেকে ভি ইনভয়েস মূলে প্রেরণ করতে পারবেন।
                    </div>
                  )}

                  {/* Expanded DO-wise checklist for a chosen category */}
                  {expandedCategory && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                        <span>{expandedCategory} — ডিও তালিকা</span>
                        <button
                          type="button"
                          onClick={() => setExpandedCategory(null)}
                          className="text-slate-500 hover:text-slate-800 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="space-y-1.5 max-h-72 overflow-y-auto">
                        {commodityCategorySummaries
                          .find((c) => c.category === expandedCategory)
                          ?.dos.map((item) => {
                            const checked = selectedDoIds.includes(item.doIssue.id);
                            return (
                              <label
                                key={item.doIssue.id}
                                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs cursor-pointer ${
                                  checked
                                    ? 'border-[#E2136E] bg-white'
                                    : 'border-slate-200 bg-white/80'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      toggleSingleDoId(item.doIssue.id, expandedCategory)
                                    }
                                  />
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900">
                                      ডিও নং {toBnDigits(item.doIssue.doNo)} · {item.doIssue.recipientName}
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      {formatBnDate(item.doIssue.issueDate)}
                                      {item.doIssue.unionName ? ` · ${item.doIssue.unionName}` : ''}
                                    </div>
                                  </div>
                                </div>
                                <span className="font-bold text-[#E2136E] tabular-nums shrink-0">
                                  {formatBnQty(item.remainingQty)} মে.টন
                                </span>
                              </label>
                            );
                          })}
                      </div>
                      {(() => {
                        const catDeliveredList = [...deliveries]
                          .filter(
                            (del) =>
                              (del.deliveryType || 'do') === 'do' &&
                              del.commodity === deliveryCommodity &&
                              del.category === expandedCategory &&
                              (selectedFy === 'ALL' ||
                                isDateInFiscalYear(del.deliveryDate, selectedFy, db.officer))
                          )
                          .reverse();
                        if (catDeliveredList.length === 0) return null;
                        return (
                          <div className="pt-2 border-t border-slate-200 space-y-1.5">
                            <div className="text-[11px] font-bold text-slate-600 flex items-center justify-between">
                              <span>
                                {expandedCategory} — ইতিমধ্যে বিতরণকৃত ডিও ({toBnDigits(catDeliveredList.length)}টি · এডিট বা পেন্ডিংয়ে নিতে পারবেন)
                              </span>
                            </div>
                            <div className="space-y-1.5 max-h-44 overflow-y-auto">
                              {catDeliveredList.map((del) => {
                                const tot = del.khamarAllocations.reduce((s, a) => s + a.qty, 0);
                                return (
                                  <div
                                    key={del.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                                  >
                                    <div className="min-w-0">
                                      <div className="font-bold text-slate-800">
                                        ডিও নং {toBnDigits(del.doNo)} · {del.recipientName}
                                      </div>
                                      <div className="text-[10.5px] text-slate-500 tabular-nums">
                                        {formatBnDate(del.deliveryDate)} ·{' '}
                                        {del.khamarAllocations
                                          .map(
                                            (a) =>
                                              `খামাল ${toBnDigits(a.khamarNo)} (${toBnDigits(a.bags)} বস্তা / ${formatBnQty(a.qty)} মে.টন)`
                                          )
                                          .join(' + ')}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <span className="font-bold text-emerald-700 tabular-nums">
                                        {formatBnQty(tot)} মে.টন
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => openEditDeliveryModal(del)}
                                        className="rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 text-[10.5px] font-bold text-indigo-800 cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <Edit3 className="h-3 w-3" />
                                        <span>এডিট</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleRevertDeliveryItem(del)}
                                        className="rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2 py-1 text-[10.5px] font-bold text-amber-900 cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <RotateCcw className="h-3 w-3" />
                                        <span>পেন্ডিংয়ে নিন</span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}

                  {/* Bottom Action Bar to Proceed to Khamar Selection */}
                  {selectedDoIds.length > 0 && (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                        নির্বাচিত: {toBnDigits(selectedDoIds.length)}টি ডিও · মোট{' '}
                        <span className="text-[#E2136E]">
                          {formatBnQty(selectedDoTotalMt)} মে.টন
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setDeliveryStep('select-khamar')}
                        className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                      >
                        <span>বিতরণ করুন</span>
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                /* STEP 2 (DO): Khamar Selection & Live Cascading Deduction */
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setDeliveryStep('select-do')}
                      className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      <ArrowLeft className="h-4 w-4 text-[#E2136E]" />
                      <span>ডিও পরিবর্তনে ফিরুন</span>
                    </button>

                    <div className="text-xs sm:text-sm font-bold text-slate-900 tabular-nums">
                      বিতরণযোগ্য চাহিদা: {toBnDigits(selectedPendingDos.length)}টি ডিও ·{' '}
                      <span className="text-[#E2136E]">{formatBnQty(selectedDoTotalMt)} মে.টন</span>
                    </div>
                  </div>

                  {/* Khamal Selection Cards */}
                  <div>
                    <div className="text-xs font-bold text-slate-700 mb-2">
                      খামাল নির্বাচন করুন (ক্রমানুসারে সিলেক্ট করুন — কম পড়লে স্বয়ংক্রিয়ভাবে পরের খামালে যাবে)
                    </div>
                    {eligibleKhamarBalances.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-300 py-8 text-center text-xs text-slate-500">
                        নির্বাচিত পণ্যের ({neededCommodities.join(', ')}) জন্য মজুদকৃত খামাল নেই। প্রথমে «প্রাপ্তি» থেকে খামাল যুক্ত করুন।
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                        {eligibleKhamarBalances.map((b) => {
                          const orderIdx = orderedKhamarIds.indexOf(b.khamar.id);
                          const isSelected = orderIdx >= 0;
                          const after = cascadePreview.khamarRemainingAfter[b.khamar.id];

                          return (
                            <div
                              key={b.khamar.id}
                              className={`rounded-2xl border p-3 flex flex-col justify-between gap-2 transition-all ${
                                isSelected
                                  ? 'border-[#E2136E] bg-rose-50/70 ring-1 ring-[#E2136E]'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => toggleKhamarInOrder(b.khamar.id)}
                                className="text-left space-y-1 cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <span className="text-xs font-bold text-slate-900 break-words">
                                    {toBnDigits(b.khamar.khamarNo)}
                                  </span>
                                  {isSelected && (
                                    <span className="h-5 w-5 rounded-full bg-[#E2136E] text-white text-[10px] font-bold flex items-center justify-center shrink-0 tabular-nums">
                                      {toBnDigits(orderIdx + 1)}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500">
                                  {b.khamar.commodity} · গোডাউন {toBnDigits(b.khamar.godownNo)} ·{' '}
                                  {b.khamar.sectorName}
                                </div>
                                <div className="text-[11px] font-bold text-slate-800 tabular-nums pt-0.5">
                                  ব্যালেন্স: {formatBnQty(b.verifiedQty)} মে.টন ({toBnDigits(b.verifiedBags)} বস্তা)
                                </div>
                                {isSelected && after && (
                                  <div className="text-[10.5px] font-bold text-emerald-700 tabular-nums">
                                    বিতরণ: {formatBnQty(after.usedQty)} মে.টন · থাকবে:{' '}
                                    {formatBnQty(after.qty)}
                                  </div>
                                )}
                              </button>

                              <button
                                type="button"
                                onClick={() => openShortfallModal(b)}
                                className="min-h-[32px] w-full rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-[10.5px] font-bold text-amber-900 flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Scale className="h-3 w-3" />
                                <span>ঘাটতি এডজাস্ট</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Delivery Date + Cascade Confirm */}
                  {orderedKhamarIds.length > 0 && (
                    <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            বিতরণের তারিখ
                          </label>
                          <input
                            type="date"
                            value={deliveryDate}
                            onChange={(e) => setDeliveryDate(e.target.value)}
                            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-bold text-slate-600 mb-1">
                            মন্তব্য (ঐচ্ছিক)
                          </label>
                          <input
                            type="text"
                            value={deliveryNote}
                            onChange={(e) => setDeliveryNote(e.target.value)}
                            placeholder="বিতরণ সংক্রান্ত নোট..."
                            className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                      </div>

                      {cascadePreview.totalUnfilledQty > 0.0005 && (
                        <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                          <AlertTriangle className="h-4 w-4 shrink-0" />
                          <span>
                            নির্বাচিত খামালগুলোতে {formatBnQty(cascadePreview.totalAllocatedQty)} মে.টন কাভার হবে, আরও{' '}
                            {formatBnQty(cascadePreview.totalUnfilledQty)} মে.টন বাকি থাকবে (পরবর্তী খামাল সিলেক্ট করুন)।
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <span className="text-xs font-bold text-slate-800 tabular-nums">
                          মোট কাভার: {formatBnQty(cascadePreview.totalAllocatedQty)} /{' '}
                          {formatBnQty(cascadePreview.totalRequestedQty)} মে.টন
                        </span>
                        <button
                          type="button"
                          onClick={handleConfirmDelivery}
                          className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-5 py-2 text-xs sm:text-sm font-bold text-white shadow-xs cursor-pointer"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          <span>বিতরণ নিশ্চিত করুন</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Recent LSD Delivery History */}
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs sm:text-sm font-bold text-slate-900">
                    সাম্প্রতিক বিতরণ ও প্রেরণ রেকর্ড ({toBnDigits(deliveries.length)}টি)
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { key: 'ALL', label: 'সকল' },
                        { key: 'do', label: 'ডিও' },
                        { key: 'v-invoice', label: 'অন্য কেন্দ্রে প্রেরণ' },
                        { key: 'crushing', label: 'ধান ক্রাশিং' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setDeliveryHistoryFilter(f.key)}
                        className={`min-h-[32px] rounded-lg px-2.5 py-1 text-[11px] font-bold border cursor-pointer ${
                          deliveryHistoryFilter === f.key
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                {(() => {
                  const filteredDeliveries = [...deliveries]
                    .filter((del) => {
                      const dType = del.deliveryType || 'do';
                      if (deliveryHistoryFilter !== 'ALL' && dType !== deliveryHistoryFilter) {
                        return false;
                      }
                      if (
                        selectedFy !== 'ALL' &&
                        !isDateInFiscalYear(del.deliveryDate, selectedFy, db.officer)
                      ) {
                        return false;
                      }
                      return true;
                    })
                    .reverse();
                  if (filteredDeliveries.length === 0) {
                    return (
                      <div className="text-xs text-slate-500 py-4 text-center">
                        এখনো কোনো বিতরণ বা প্রেরণ রেকর্ড করা হয়নি।
                      </div>
                    );
                  }
                  return (
                    <div className="space-y-2 max-h-96 overflow-y-auto">
                      {filteredDeliveries.map((del) => {
                        const tot = del.khamarAllocations.reduce((s, a) => s + a.qty, 0);
                        const dType = del.deliveryType || 'do';
                        const headline =
                          dType === 'v-invoice'
                            ? `ভি ইনভয়েস ${toBnDigits(del.vInvoiceNo || del.doNo)} · অন্য কেন্দ্রে প্রেরণ (${del.commodity}) · ${del.destinationCenter || del.recipientName}`
                            : dType === 'crushing'
                              ? `ধান ক্রাশিং · ${del.millName || del.recipientName}`
                              : `ডিও ${toBnDigits(del.doNo)} · ${del.category} · ${del.recipientName}`;
                        const isConfirmingRevert = confirmRevertDeliveryId === del.id;
                        return (
                          <div
                            key={del.id}
                            className="rounded-xl border border-slate-200 bg-slate-50/50 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-bold text-slate-900">{headline}</div>
                              <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                                {formatBnDate(del.deliveryDate)} ·{' '}
                                {del.khamarAllocations
                                  .map(
                                    (a) =>
                                      `খামাল ${toBnDigits(a.khamarNo)} (${toBnDigits(a.bags)} বস্তা / ${formatBnQty(a.qty)} মে.টন)`
                                  )
                                  .join(' + ')}
                                {del.note ? ` · ${del.note}` : ''}
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <span className="font-bold text-[#E2136E] tabular-nums mr-1">
                                {formatBnQty(tot)} মে.টন
                              </span>
                              <button
                                type="button"
                                onClick={() => openEditDeliveryModal(del)}
                                title="খামাল, বস্তা ও পরিমাণ এডিট করুন"
                                className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2 py-1 text-[11px] font-bold text-indigo-800 cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" />
                                <span>এডিট</span>
                              </button>
                              {isConfirmingRevert ? (
                                <div className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-1.5 py-0.5">
                                  <button
                                    type="button"
                                    onClick={() => handleRevertDeliveryItem(del)}
                                    className="rounded bg-amber-600 hover:bg-amber-700 px-2 py-0.5 text-[10.5px] font-bold text-white cursor-pointer"
                                  >
                                    {dType === 'do' ? 'পেন্ডিংয়ে ফেরত নিশ্চিত' : 'বাতিল নিশ্চিত'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmRevertDeliveryId(null)}
                                    className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700 cursor-pointer"
                                  >
                                    না
                                  </button>
                                </div>
                              ) : dType === 'do' ? (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevertDeliveryId(del.id)}
                                  title="বিতরণ বাতিল করে সংশ্লিষ্ট খাতের পেন্ডিংয়ে ফেরত পাঠান"
                                  className="min-h-[30px] inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900 cursor-pointer"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  <span>পেন্ডিংয়ে ফেরত</span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmRevertDeliveryId(del.id)}
                                  title="মুছুন"
                                  className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: পাক্ষিক প্রতিবেদন */}
      {lsdTab === 'pakkhik' && (
        <PakkhikReportView
          db={db}
          onSaveReportMemo={onSaveReportMemo}
          onEditTemplate={() => setEditingPakkhikTpl(true)}
          onSaveArchive={onSaveArchive}
        />
      )}

      {/* TAB 2B: এলএসডি পূর্ববর্তী পত্র */}
      {lsdTab === 'archives' && (
        <OfficialArchiveView
          module="lsd"
          db={db}
          onUpdateArchiveIntentional={
            onUpdateArchiveIntentional || (() => ({ ok: false, error: 'অনুপস্থিত' }))
          }
          onDeleteArchive={onDeleteArchive || (() => ({ ok: false, error: 'অনুপস্থিত' }))}
          onNotify={(ok, text) => showFeedback({ ok, message: ok ? text : undefined, error: ok ? undefined : text })}
        />
      )}

      {/* TAB 3: এলএসডি সেটিংস */}
      {lsdTab === 'settings' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">এলএসডি প্রোফাইল ও গুদাম সেটিংস</h3>
              <button
                type="button"
                onClick={() => setEditingPakkhikTpl(true)}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>পাক্ষিক প্রতিবেদন টেমপ্লেট এডিট</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">এলএসডির নাম</label>
                <input
                  type="text"
                  value={lsdSettings.lsdName}
                  onChange={(e) => onUpdateLsdSettings({ lsdName: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  গোডাউন নম্বরসমূহ (কমা দিয়ে)
                </label>
                <input
                  type="text"
                  value={godownsDraft}
                  onChange={(e) => {
                    setGodownsDraft(e.target.value);
                    const arr = e.target.value
                      .split(',')
                      .map((x) => x.trim())
                      .filter(Boolean);
                    if (arr.length > 0) onUpdateLsdSettings({ defaultGodowns: arr });
                  }}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  ডিফল্ট পরিদর্শন বহি নং
                </label>
                <input
                  type="text"
                  value={lsdSettings.inspectionBookNo}
                  onChange={(e) => onUpdateLsdSettings({ inspectionBookNo: e.target.value })}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>
          </div>

          {/* Receipt Sectors & Khamal Code Configuration (Settings-Driven Codes & Icons) */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  প্রাপ্তি খাতের কোড ও আইকন সেটিংস (চাল · ধান · গম)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  প্রতিটি খাতের জন্য খামাল কোড (যেমন: চা/বো, চা/বো/ফ) সেট করুন — সিরিয়াল ও কার্ড নম্বর স্বয়ংক্রিয়ভাবে সাজেস্ট হবে।
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-700 tabular-nums">
                {(['চাল', 'ধান', 'গম'] as const).map((c) => {
                  const s = computeNextKhamalSuggestion(khamars, c, fixedDate);
                  return (
                    <span
                      key={c}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1"
                    >
                      {c} পরবর্তী সিরিয়াল: <strong className="text-[#E2136E]">{s.nextSerialText}</strong>
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5 bg-slate-50 rounded-xl border border-slate-200 p-3 text-xs">
              <div>
                <label className="block font-bold text-slate-600 mb-1">পণ্য</label>
                <select
                  value={newSectorCommodity}
                  onChange={(e) => setNewSectorCommodity(e.target.value as LsdCommodity)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                >
                  <option value="চাল">চাল</option>
                  <option value="ধান">ধান</option>
                  <option value="গম">গম</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">প্রাপ্তি খাতের নাম</label>
                <input
                  type="text"
                  value={newSectorName}
                  onChange={(e) => setNewSectorName(e.target.value)}
                  placeholder="যেমন: ফলিত বোরো"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">খামাল কোড</label>
                <input
                  type="text"
                  value={newSectorCode}
                  onChange={(e) => setNewSectorCode(e.target.value)}
                  placeholder="যেমন: চা/বো/ফ"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">পাক্ষিক রিপোর্ট গ্রুপ</label>
                <input
                  type="text"
                  value={newSectorGroupLabel}
                  onChange={(e) => setNewSectorGroupLabel(e.target.value)}
                  placeholder="যেমন: ফলিত/২০২৬"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-600 mb-1">আইকন</label>
                <select
                  value={newSectorIcon}
                  onChange={(e) => setNewSectorIcon(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="wheat">ধান/গম</option>
                  <option value="truck">ভি ইনভয়েস</option>
                  <option value="sprout">সংগ্রহ</option>
                  <option value="sparkles">ফলিত</option>
                  <option value="package">বস্তা/পণ্য</option>
                </select>
              </div>
              <div className="flex items-end gap-2">
                {(newSectorCommodity === 'চাল' || newSectorCommodity === 'ধান') && (
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer pb-2">
                    <input
                      type="checkbox"
                      checked={newSectorIsProcurement}
                      onChange={(e) => setNewSectorIsProcurement(e.target.checked)}
                      className="rounded border-slate-300 text-[#E2136E] focus:ring-[#E2136E]"
                    />
                    <span>সংগ্রহ (অর্থ)</span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const res = onSaveReceiptSector({
                      commodity: newSectorCommodity,
                      name: newSectorName,
                      khamalCode: newSectorCode.trim(),
                      reportGroupLabel: newSectorGroupLabel.trim() || newSectorName.trim(),
                      isProcurement:
                        newSectorCommodity === 'গম' ? false : newSectorIsProcurement,
                      iconKey: newSectorIcon,
                      order: sectors.length + 1,
                    });
                    showFeedback(res);
                    if (res.ok) {
                      setNewSectorName('');
                      setNewSectorCode('');
                      setNewSectorGroupLabel('');
                    }
                  }}
                  className="flex-1 min-h-[40px] inline-flex items-center justify-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 font-bold text-white cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>যোগ করুন</span>
                </button>
              </div>
            </div>

            {(['চাল', 'ধান', 'গম'] as const).map((comm) => {
              const commSectors = sectors
                .filter((s) => s.commodity === comm)
                .sort((a, b) => (a.order || 0) - (b.order || 0));
              if (commSectors.length === 0) return null;
              return (
                <div key={comm} className="space-y-2">
                  <div className="text-xs font-bold text-slate-700 pt-1 border-t border-slate-100">
                    {comm} খাতসমূহ ({toBnDigits(commSectors.length)}টি)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {commSectors.map((s) => {
                      const Icon = SECTOR_ICONS[s.iconKey] || Package;
                      const currentCode = getSectorKhamalCode(s);
                      const isEditing = editingSectorId === s.id;

                      return (
                        <div
                          key={s.id}
                          className="rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <Icon className="h-4 w-4 text-[#E2136E] shrink-0" />
                              <div className="min-w-0">
                                <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                                  <span className="truncate">{s.name}</span>
                                  {s.isProcurement && (
                                    <span className="text-[10px] font-bold text-emerald-700 shrink-0">
                                      (অর্থ সংগ্রহ)
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-500 truncate">
                                  রিপোর্ট খাত: {s.reportGroupLabel}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  if (isEditing) {
                                    setEditingSectorId(null);
                                  } else {
                                    setEditingSectorId(s.id);
                                    setEditSectorForm({
                                      name: s.name,
                                      khamalCode: currentCode,
                                      reportGroupLabel: s.reportGroupLabel,
                                      iconKey: s.iconKey,
                                      isProcurement: Boolean(s.isProcurement),
                                    });
                                  }
                                }}
                                title="বিস্তারিত এডিট"
                                className="p-1.5 rounded-lg text-slate-600 hover:bg-white cursor-pointer"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteReceiptSector(s.id)}
                                title="মুছুন"
                                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="space-y-2 pt-1 border-t border-slate-200">
                              <input
                                type="text"
                                value={editSectorForm.name}
                                onChange={(e) =>
                                  setEditSectorForm((p) => ({ ...p, name: e.target.value }))
                                }
                                placeholder="খাতের নাম"
                                className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold"
                              />
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={editSectorForm.khamalCode}
                                  onChange={(e) =>
                                    setEditSectorForm((p) => ({
                                      ...p,
                                      khamalCode: e.target.value,
                                    }))
                                  }
                                  placeholder="খামাল কোড"
                                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold"
                                />
                                <input
                                  type="text"
                                  value={editSectorForm.reportGroupLabel}
                                  onChange={(e) =>
                                    setEditSectorForm((p) => ({
                                      ...p,
                                      reportGroupLabel: e.target.value,
                                    }))
                                  }
                                  placeholder="রিপোর্ট গ্রুপ"
                                  className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                                />
                              </div>
                              {(s.commodity === 'চাল' || s.commodity === 'ধান') && (
                                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={editSectorForm.isProcurement}
                                    onChange={(e) =>
                                      setEditSectorForm((p) => ({
                                        ...p,
                                        isProcurement: e.target.checked,
                                      }))
                                    }
                                    className="rounded border-slate-300 text-[#E2136E] focus:ring-[#E2136E]"
                                  />
                                  <span>সংগ্রহ হিসাব স্বয়ংক্রিয়ভাবে অর্থ শাখায় যাবে</span>
                                </label>
                              )}
                              <div className="flex items-center justify-between gap-1.5">
                                <select
                                  value={editSectorForm.iconKey}
                                  onChange={(e) =>
                                    setEditSectorForm((p) => ({ ...p, iconKey: e.target.value }))
                                  }
                                  className="min-h-[34px] rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
                                >
                                  <option value="wheat">ধান/গম</option>
                                  <option value="truck">ভি ইনভয়েস</option>
                                  <option value="sprout">সংগ্রহ</option>
                                  <option value="sparkles">ফলিত</option>
                                  <option value="package">বস্তা/পণ্য</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const res = onSaveReceiptSector(
                                      {
                                        commodity: s.commodity,
                                        name: editSectorForm.name,
                                        khamalCode: editSectorForm.khamalCode.trim(),
                                        reportGroupLabel:
                                          editSectorForm.reportGroupLabel.trim() ||
                                          editSectorForm.name.trim(),
                                        isProcurement:
                                          s.commodity === 'গম'
                                            ? false
                                            : editSectorForm.isProcurement,
                                        iconKey: editSectorForm.iconKey,
                                        order: s.order,
                                      },
                                      s.id
                                    );
                                    showFeedback(res);
                                    if (res.ok) setEditingSectorId(null);
                                  }}
                                  className="min-h-[34px] rounded-lg bg-[#E2136E] px-3 py-1 text-xs font-bold text-white cursor-pointer"
                                >
                                  সেভ
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 pt-1 border-t border-slate-200/70">
                              <span className="text-[11px] font-bold text-slate-600 shrink-0">
                                খামাল কোড:
                              </span>
                              <input
                                type="text"
                                value={currentCode}
                                onChange={(e) =>
                                  onSaveReceiptSector(
                                    {
                                      commodity: s.commodity,
                                      name: s.name,
                                      reportGroupLabel: s.reportGroupLabel,
                                      khamalCode: e.target.value,
                                      isProcurement: s.isProcurement,
                                      iconKey: s.iconKey,
                                      order: s.order,
                                    },
                                    s.id
                                  )
                                }
                                placeholder="যেমন: চা/বো/ফ"
                                className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold text-[#E2136E] focus:outline-none focus:border-[#E2136E]"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal: Shortfall Adjust (`ঘাটতি এন্ট্রি`) */}
      {shortfallTarget && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setShortfallTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                গুদাম ঘাটতি এডজাস্ট — {toBnDigits(shortfallTarget.khamar.khamarNo)}
              </h3>
              <button
                type="button"
                onClick={() => setShortfallTarget(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-xs space-y-1 tabular-nums">
              <div>
                রেকর্ড মজুদ: <strong>{formatBnQty(shortfallTarget.recordQty)} মে.টন</strong> (
                {toBnDigits(shortfallTarget.recordBags)} বস্তা)
              </div>
              {shortfallTarget.deliveredQty > 0.0005 && (
                <div>
                  ইতিমধ্যে বিতরণ হয়েছে:{' '}
                  <strong>{formatBnQty(shortfallTarget.deliveredQty)} মে.টন</strong>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">ঘাটতি পরিমাণ (মে.টন)</label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  value={shortfallInput}
                  onChange={(e) => setShortfallInput(e.target.value)}
                  placeholder="০.০০০"
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="date"
                  value={shortfallDateInput}
                  onChange={(e) => setShortfallDateInput(e.target.value)}
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="block font-bold text-slate-700 mb-1">মন্তব্য</label>
              <input
                type="text"
                value={shortfallNoteInput}
                onChange={(e) => setShortfallNoteInput(e.target.value)}
                placeholder="যেমন: শুষ্কতাজনিত ঘাটতি"
                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShortfallTarget(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleConfirmShortfall}
                className="min-h-[40px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                সমন্বয় সেভ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Khamar */}
      {editingKhamar && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setEditingKhamar(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">খামাল তথ্য হালনাগাদ</h3>
              <button
                type="button"
                onClick={() => setEditingKhamar(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">গুদাম নং</label>
                <input
                  type="text"
                  value={editKhamarForm.godownNo}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, godownNo: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">খামাল কোড</label>
                <input
                  type="text"
                  value={editKhamarForm.code}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, code: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">সিরিয়াল</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editKhamarForm.serial}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, serial: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">কার্ড নং</label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={editKhamarForm.cardNo}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, cardNo: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold tabular-nums"
                />
              </div>
              <div className="col-span-2 rounded-lg bg-rose-50/70 border border-rose-200 px-3 py-1.5 text-xs font-bold text-[#E2136E] tabular-nums">
                পূর্ণ খামাল নং:{' '}
                {formatKhamalNo(editKhamarForm.code, editKhamarForm.serial, editKhamarForm.cardNo) ||
                  '—'}
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">বস্তার ধরন</label>
                <select
                  value={editKhamarForm.bagType}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({
                      ...p,
                      bagType: e.target.value as LsdBagType,
                    }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5"
                >
                  <option value="৫০ কেজি">৫০ কেজির বস্তা</option>
                  <option value="৩০ কেজি">৩০ কেজির বস্তা</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="date"
                  value={editKhamarForm.receiptDate}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, receiptDate: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">বস্তার সংখ্যা</label>
                <input
                  type="number"
                  value={editKhamarForm.initialBags}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, initialBags: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">পরিমাণ (মে.টন)</label>
                <input
                  type="number"
                  step="0.001"
                  value={editKhamarForm.initialQty}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, initialQty: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-700 mb-1">মন্তব্য</label>
                <input
                  type="text"
                  value={editKhamarForm.comment}
                  onChange={(e) =>
                    setEditKhamarForm((p) => ({ ...p, comment: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingKhamar(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const fullNo = formatKhamalNo(
                    editKhamarForm.code,
                    editKhamarForm.serial,
                    editKhamarForm.cardNo
                  );
                  const parsedSerial = parsePositiveSerial(editKhamarForm.serial);
                  const res = onUpdateKhamar(editingKhamar.id, {
                    godownNo: editKhamarForm.godownNo.trim() || '০১',
                    khamarNo: fullNo || editingKhamar.khamarNo,
                    khamalCode: editKhamarForm.code.trim() || undefined,
                    khamalSerial: parsedSerial ?? undefined,
                    khamalCardNo: editKhamarForm.cardNo.trim()
                      ? toBnDigits(editKhamarForm.cardNo.trim())
                      : undefined,
                    bagType: editKhamarForm.bagType,
                    receiptDate: editKhamarForm.receiptDate,
                    initialBags: Math.max(0, Math.round(Number(editKhamarForm.initialBags) || 0)),
                    initialQty: round3(Math.max(0, Number(editKhamarForm.initialQty) || 0)),
                    comment: editKhamarForm.comment.trim(),
                  });
                  showFeedback(res);
                  if (res.ok) setEditingKhamar(null);
                }}
                className="min-h-[40px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                আপডেট করুন
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Edit Empty Bag (`খালি বস্তা হালনাগাদ`) */}
      {editingEmptyBag && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
          onClick={() => setEditingEmptyBag(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">খালি বস্তা তথ্য হালনাগাদ</h3>
              <button
                type="button"
                onClick={() => setEditingEmptyBag(null)}
                className="p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">গুদাম নং</label>
                <input
                  type="text"
                  value={editEmptyBagForm.godownNo}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({ ...p, godownNo: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">তারিখ</label>
                <input
                  type="date"
                  value={editEmptyBagForm.entryDate}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({ ...p, entryDate: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">খালি বস্তার ধরন</label>
                <select
                  value={editEmptyBagForm.bagType}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({
                      ...p,
                      bagType: e.target.value as LsdBagType,
                    }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                >
                  <option value="৩০ কেজি">৩০ কেজির খালি বস্তা</option>
                  <option value="৫০ কেজি">৫০ কেজির খালি বস্তা</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">লেনদেনের ধরন</label>
                <select
                  value={editEmptyBagForm.direction}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({
                      ...p,
                      direction: e.target.value as LsdEmptyBagDirection,
                    }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                >
                  <option value="প্রাপ্তি">প্রাপ্তি (জমা)</option>
                  <option value="বিতরণ">বিতরণ/ইস্যু</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">বস্তার সংখ্যা</label>
                <input
                  type="number"
                  min="0"
                  value={editEmptyBagForm.bags}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({ ...p, bags: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold tabular-nums"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">ঘাটতি বস্তা</label>
                <input
                  type="number"
                  min="0"
                  value={editEmptyBagForm.shortfallBags}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({ ...p, shortfallBags: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold tabular-nums"
                />
              </div>
              <div className="col-span-2">
                <label className="block font-bold text-slate-700 mb-1">উৎস / মন্তব্য</label>
                <input
                  type="text"
                  value={editEmptyBagForm.sourceOrNote}
                  onChange={(e) =>
                    setEditEmptyBagForm((p) => ({ ...p, sourceOrNote: e.target.value }))
                  }
                  className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingEmptyBag(null)}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={() => {
                  const res = onUpdateEmptyBag(editingEmptyBag.id, {
                    godownNo: editEmptyBagForm.godownNo.trim() || '০১',
                    bagType: editEmptyBagForm.bagType,
                    entryDate: editEmptyBagForm.entryDate,
                    direction: editEmptyBagForm.direction,
                    bags: Math.max(0, Math.round(Number(editEmptyBagForm.bags) || 0)),
                    shortfallBags:
                      Math.max(0, Math.round(Number(editEmptyBagForm.shortfallBags) || 0)) ||
                      undefined,
                    sourceOrNote: editEmptyBagForm.sourceOrNote.trim() || undefined,
                  });
                  showFeedback(res);
                  if (res.ok) setEditingEmptyBag(null);
                }}
                className="min-h-[40px] rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                আপডেট করুন
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal: Edit Delivery (`বিতরণকৃত ডিও / প্রেরণ এডিট — খামাল, পরিমাণ ও বস্তা`) */}
      {editingDelivery && (
        <div
          className="no-print fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingDelivery(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-2xl bg-white border border-slate-200 shadow-xl p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  বিতরণ এডিট ({editingDelivery.commodity}) —{' '}
                  {(editingDelivery.deliveryType || 'do') === 'do'
                    ? `ডিও নং ${toBnDigits(editingDelivery.doNo)} (${editingDelivery.category})`
                    : (editingDelivery.deliveryType || 'do') === 'v-invoice'
                      ? `ভি ইনভয়েস ${toBnDigits(editingDelivery.vInvoiceNo || editingDelivery.doNo)}`
                      : 'ধান ক্রাশিং'}
                </h3>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  প্রাপক: <span className="font-semibold text-slate-800">{editingDelivery.recipientName}</span>
                  {editDeliveryMaxForDo !== undefined && (
                    <>
                      {' '}
                      · সর্বোচ্চ অনুমোদিত ডিও পরিমাণ:{' '}
                      <strong className="text-[#E2136E] tabular-nums">
                        {formatBnQty(editDeliveryMaxForDo)} মে.টন
                      </strong>
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingDelivery(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">বিতরণ / প্রেরণের তারিখ</label>
                <input
                  type="date"
                  value={editDeliveryDate}
                  onChange={(e) => setEditDeliveryDate(e.target.value)}
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 px-2.5 py-1.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">মন্তব্য (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={editDeliveryNote}
                  onChange={(e) => setEditDeliveryNote(e.target.value)}
                  placeholder="মন্তব্য লিখুন..."
                  className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                />
              </div>
              {(editingDelivery.deliveryType || 'do') === 'v-invoice' && (
                <>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">ভি ইনভয়েস নং</label>
                    <input
                      type="text"
                      value={editDeliveryVInv}
                      onChange={(e) => setEditDeliveryVInv(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">গন্তব্য কেন্দ্রের নাম</label>
                    <input
                      type="text"
                      value={editDeliveryCenter}
                      onChange={(e) => setEditDeliveryCenter(e.target.value)}
                      className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                    />
                  </div>
                </>
              )}
              {(editingDelivery.deliveryType || 'do') === 'crushing' && (
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">মিলের নাম</label>
                  <input
                    type="text"
                    value={editDeliveryMill}
                    onChange={(e) => setEditDeliveryMill(e.target.value)}
                    className="w-full min-h-[38px] rounded-xl border border-slate-300 px-3 py-1.5"
                  />
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800">
                  খামাল নির্বাচন ও পরিমাণ/বস্তা সংশোধন ({editingDelivery.commodity})
                </div>
                {(editingDelivery.deliveryType || 'do') === 'do' &&
                  editDeliveryMaxForDo !== undefined &&
                  editDeliveryAvailableKhamars.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const checkedIds = Object.keys(editDeliveryAllocMap);
                        const orderedIds =
                          checkedIds.length > 0
                            ? checkedIds
                            : editDeliveryAvailableKhamars.map((b) => b.khamar.id);
                        const targetRemaining = editDeliveryMaxForDo;
                        const matchedDo = db.doIssues.find((d) => d.id === editingDelivery.doId);
                        const fakePending = [
                          {
                            doIssue: matchedDo
                              ? { ...matchedDo, allocationQty: targetRemaining }
                              : {
                                  id: editingDelivery.doId || 'edit-do',
                                  fy: '',
                                  doNo: editingDelivery.doNo,
                                  issueDate: editingDelivery.deliveryDate,
                                  category: editingDelivery.category as AllocationCategory,
                                  recipientName: editingDelivery.recipientName,
                                  unionName: '',
                                  ministryMemo: '',
                                  dcMemo: '',
                                  unoMemo: '',
                                  allocationQty: targetRemaining,
                                  createdAt: '',
                                },
                            commodity: editingDelivery.commodity,
                            deliveredQty: 0,
                            remainingQty: targetRemaining,
                          },
                        ];
                        const sim = simulateLsdDeliveryCascade(
                          fakePending,
                          orderedIds,
                          editDeliveryBalances
                        );
                        const nextMap: Record<string, { bags: string; qty: string }> = {};
                        for (const p of sim.plans) {
                          for (const a of p.allocations) {
                            nextMap[a.khamarId] = {
                              bags: String(a.bags),
                              qty: String(a.qty),
                            };
                          }
                        }
                        if (Object.keys(nextMap).length > 0) {
                          setEditDeliveryAllocMap(nextMap);
                        }
                      }}
                      className="min-h-[30px] rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 text-[11px] font-bold text-indigo-800 cursor-pointer"
                    >
                      স্বয়ংক্রিয় খামাল বণ্টন ({formatBnQty(editDeliveryMaxForDo)} মে.টন)
                    </button>
                  )}
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {editDeliveryAvailableKhamars.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-300 py-4 text-center text-xs text-slate-500">
                    এই পণ্যের কোনো ব্যবহারযোগ্য খামাল পাওয়া যায়নি।
                  </div>
                ) : (
                  editDeliveryAvailableKhamars.map((b) => {
                    const checked = Boolean(editDeliveryAllocMap[b.khamar.id]);
                    const entry = editDeliveryAllocMap[b.khamar.id] || { bags: '', qty: '' };
                    return (
                      <div
                        key={b.khamar.id}
                        className={`rounded-xl border p-2.5 text-xs space-y-2 ${
                          checked
                            ? 'border-[#E2136E] bg-rose-50/40'
                            : 'border-slate-200 bg-slate-50/40'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-900">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                setEditDeliveryAllocMap((prev) => {
                                  if (prev[b.khamar.id]) {
                                    const next = { ...prev };
                                    delete next[b.khamar.id];
                                    return next;
                                  }
                                  return {
                                    ...prev,
                                    [b.khamar.id]: {
                                      bags: String(b.verifiedBags),
                                      qty: String(b.verifiedQty),
                                    },
                                  };
                                });
                              }}
                            />
                            <span>
                              গুদাম {toBnDigits(b.khamar.godownNo)} · খামাল {toBnDigits(b.khamar.khamarNo)}
                            </span>
                            <span className="text-[10.5px] font-normal text-slate-500">
                              ({b.khamar.sectorName})
                            </span>
                          </label>
                          <span className="text-[11px] font-semibold text-emerald-700 tabular-nums">
                            সর্বোচ্চ ব্যালেন্স: {toBnDigits(b.verifiedBags)} বস্তা / {formatBnQty(b.verifiedQty)} মে.টন
                          </span>
                        </div>

                        {checked && (
                          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-rose-200/70">
                            <div>
                              <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                                বস্তা
                              </label>
                              <input
                                type="number"
                                min="0"
                                max={b.verifiedBags}
                                value={entry.bags}
                                onChange={(e) =>
                                  setEditDeliveryAllocMap((prev) => ({
                                    ...prev,
                                    [b.khamar.id]: { ...prev[b.khamar.id], bags: e.target.value },
                                  }))
                                }
                                className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold tabular-nums"
                              />
                            </div>
                            <div>
                              <label className="block text-[10.5px] font-bold text-slate-700 mb-0.5">
                                পরিমাণ (মে.টন)
                              </label>
                              <input
                                type="number"
                                step="0.001"
                                min="0"
                                max={b.verifiedQty}
                                value={entry.qty}
                                onChange={(e) =>
                                  setEditDeliveryAllocMap((prev) => ({
                                    ...prev,
                                    [b.khamar.id]: { ...prev[b.khamar.id], qty: e.target.value },
                                  }))
                                }
                                className="w-full min-h-[34px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold tabular-nums"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {(() => {
              const allocRows = Object.entries(editDeliveryAllocMap).map(([khamarId, v]) => ({
                khamarId,
                bags: Math.max(0, Math.round(Number(v.bags) || 0)),
                qty: round3(Math.max(0, Number(v.qty) || 0)),
              }));
              const totEditBags = allocRows.reduce((s, r) => s + r.bags, 0);
              const totEditQty = round3(allocRows.reduce((s, r) => s + r.qty, 0));
              const isOverDo =
                editDeliveryMaxForDo !== undefined && totEditQty > editDeliveryMaxForDo + 0.0005;
              const remainingBackToPending =
                editDeliveryMaxForDo !== undefined
                  ? round3(Math.max(0, editDeliveryMaxForDo - totEditQty))
                  : 0;

              return (
                <div className="space-y-2 pt-2 border-t border-slate-200">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold tabular-nums">
                    <span className="text-slate-800">
                      মোট নির্বাচিত: {toBnDigits(allocRows.filter((r) => r.qty > 0 || r.bags > 0).length)}টি খামাল ·{' '}
                      {toBnDigits(totEditBags)} বস্তা ·{' '}
                      <span className={isOverDo ? 'text-rose-600' : 'text-[#E2136E]'}>
                        {formatBnQty(totEditQty)} মে.টন
                      </span>
                    </span>
                    {isOverDo && (
                      <span className="text-[11px] text-rose-600">
                        ডিও সীমা ({formatBnQty(editDeliveryMaxForDo!)} মে.টন) অতিক্রম করেছে
                      </span>
                    )}
                  </div>

                  {!isOverDo &&
                    (editingDelivery.deliveryType || 'do') === 'do' &&
                    remainingBackToPending > 0.0005 && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11px] font-semibold text-amber-900">
                        অবশিষ্ট {formatBnQty(remainingBackToPending)} মে.টন স্বয়ংক্রিয়ভাবে «{editingDelivery.category}» খাতের পেন্ডিংয়ে ফিরে যাবে।
                      </div>
                    )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {(editingDelivery.deliveryType || 'do') === 'do' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const target = editingDelivery;
                          setEditingDelivery(null);
                          handleRevertDeliveryItem(target);
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>সম্পূর্ণ পেন্ডিংয়ে ফেরত নিন</span>
                      </button>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingDelivery(null)}
                        className="min-h-[38px] rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                      >
                        বাতিল
                      </button>
                      <button
                        type="button"
                        disabled={isOverDo}
                        onClick={() => {
                          if (!onUpdateDelivery) return;
                          const res = onUpdateDelivery(editingDelivery.id, {
                            deliveryDate: editDeliveryDate,
                            allocations: allocRows,
                            note: editDeliveryNote,
                            vInvoiceNo: editDeliveryVInv,
                            destinationCenter: editDeliveryCenter,
                            millName: editDeliveryMill,
                          });
                          showFeedback(res);
                          if (res.ok) setEditingDelivery(null);
                        }}
                        className="min-h-[38px] rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-50 px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                      >
                        আপডেট সেভ করুন
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      )}
    </div>
  );
};
