import {
  CATEGORY_BY_NAME,
  DEFAULT_LSD_RECEIPT_SECTORS,
  type AllocationCategory,
  type AllocationDatabase,
  type DOIssue,
  type LsdBagType,
  type LsdCommodity,
  type LsdDeliveryItem,
  type LsdEmptyBagEntry,
  type LsdKhamar,
  type LsdKhamarAllocation,
  type LsdReceiptSector,
} from '../types/allocation';
import { bnToEnDigits, formatBnDate, round3, toBnDigits, toIsoDateStr, todayIsoDate } from './bnUtils';

export interface KhamarBalanceView {
  khamar: LsdKhamar;
  deliveredBags: number;
  deliveredQty: number;
  recordBags: number;
  recordQty: number;
  shortfallQty: number;
  verifiedBags: number;
  verifiedQty: number;
  avgBagWeightKg: number;
}

export interface PendingLsdDoItem {
  doIssue: DOIssue;
  commodity: LsdCommodity;
  deliveredQty: number;
  remainingQty: number;
}

export interface PendingLsdCategorySummary {
  category: AllocationCategory;
  commodity: LsdCommodity;
  doCount: number;
  totalRemainingQty: number;
  dos: PendingLsdDoItem[];
}

export function getCategoryLsdCommodity(category: AllocationCategory): LsdCommodity {
  const meta = CATEGORY_BY_NAME[category];
  if (meta?.defaultGrain === 'গম') return 'গম';
  return 'চাল';
}

const DEFAULT_SECTOR_CODE_MAP = new Map<string, string>(
  DEFAULT_LSD_RECEIPT_SECTORS.map((s) => [s.id, s.khamalCode || ''])
);

export function getSectorKhamalCode(sector?: LsdReceiptSector | null): string {
  if (!sector) return '';
  if (sector.khamalCode !== undefined) return sector.khamalCode;
  return DEFAULT_SECTOR_CODE_MAP.get(sector.id) || '';
}

export function extractReceiptYear(receiptDate?: string): string {
  const clean = bnToEnDigits(receiptDate || '').trim();
  const m = clean.match(/^(\d{4})-/);
  if (m) return m[1];
  const mEnd = clean.match(/(\d{4})$/);
  if (mEnd) return mEnd[1];
  return todayIsoDate().slice(0, 4);
}

export function parsePositiveSerial(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
  }
  const en = bnToEnDigits(String(raw ?? '')).trim();
  if (!/^\d{1,5}$/.test(en)) return null;
  const n = Number(en);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function formatKhamalNo(code: string, serial: string, cardNo: string): string {
  const cleanCode = code.trim().replace(/\/+$/, '');
  const cleanSerial = toBnDigits(serial.trim().replace(/^\/+|\/+$/g, ''));
  const cleanCard = toBnDigits(cardNo.trim().replace(/^\/+|\/+$/g, ''));
  return [cleanCode, cleanSerial, cleanCard].filter(Boolean).join('/');
}

export function parseKhamalSerialAndCard(
  khamar: Pick<LsdKhamar, 'khamarNo' | 'khamalCode' | 'khamalSerial' | 'khamalCardNo'>
): { code: string; serial: number | null; serialText: string; cardNo: string } {
  const explicitSerial = parsePositiveSerial(khamar.khamalSerial);
  const explicitCard = (khamar.khamalCardNo || '').trim();
  const explicitCode = (khamar.khamalCode || '').trim();

  if (explicitSerial !== null || explicitCard || explicitCode) {
    return {
      code: explicitCode,
      serial: explicitSerial,
      serialText: explicitSerial !== null ? toBnDigits(explicitSerial) : '',
      cardNo: explicitCard,
    };
  }

  const raw = (khamar.khamarNo || '').trim();
  if (!raw) return { code: '', serial: null, serialText: '', cardNo: '' };

  const parts = raw
    .split('/')
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    const lastEn = bnToEnDigits(last);
    const prev = parts[parts.length - 2];
    const prevSerial = parsePositiveSerial(prev);

    if (prevSerial !== null && /^\d{4,}$/.test(lastEn)) {
      return {
        code: parts.slice(0, -2).join('/'),
        serial: prevSerial,
        serialText: prev,
        cardNo: last,
      };
    }

    const lastSerial = parsePositiveSerial(last);
    if (lastSerial !== null && lastEn.length <= 4) {
      return {
        code: parts.slice(0, -1).join('/'),
        serial: lastSerial,
        serialText: last,
        cardNo: '',
      };
    }
  }

  return { code: raw, serial: null, serialText: '', cardNo: '' };
}

export function incrementCardNo(lastCardNo: string): string {
  const trimmed = lastCardNo.trim();
  if (!trimmed) return '';
  const en = bnToEnDigits(trimmed);
  const m = en.match(/^(.*?)(\d+)$/);
  if (!m) return '';
  const prefix = m[1];
  const digits = m[2];
  const nextNum = Number(digits) + 1;
  if (!Number.isFinite(nextNum)) return '';
  const padded = String(nextNum).padStart(digits.length, '0');
  return toBnDigits(`${prefix}${padded}`);
}

export interface KhamalSuggestionResult {
  year: string;
  nextSerial: number;
  nextSerialText: string;
  lastCardNo: string;
  suggestedCardNo: string;
  usedSerialsInYear: number[];
}

export function computeNextKhamalSuggestion(
  khamars: LsdKhamar[],
  commodity: LsdCommodity,
  receiptDate?: string
): KhamalSuggestionResult {
  const year = extractReceiptYear(receiptDate);
  const usedSet = new Set<number>();
  let maxSerial = 0;

  for (const k of khamars) {
    if (k.commodity !== commodity) continue;
    if (extractReceiptYear(k.receiptDate) !== year) continue;
    const { serial } = parseKhamalSerialAndCard(k);
    if (serial !== null && serial > 0) {
      usedSet.add(serial);
      if (serial > maxSerial) maxSerial = serial;
    }
  }

  let nextSerial = maxSerial + 1;
  while (usedSet.has(nextSerial)) {
    nextSerial += 1;
  }

  // Find the most recently entered card number across LSD khamars
  let lastCardNo = '';
  for (let i = khamars.length - 1; i >= 0; i -= 1) {
    const parsed = parseKhamalSerialAndCard(khamars[i]);
    if (parsed.cardNo && /\d+$/.test(bnToEnDigits(parsed.cardNo))) {
      lastCardNo = toBnDigits(parsed.cardNo);
      break;
    }
  }

  const suggestedCardNo = lastCardNo ? incrementCardNo(lastCardNo) : '';

  return {
    year,
    nextSerial,
    nextSerialText: toBnDigits(nextSerial),
    lastCardNo,
    suggestedCardNo,
    usedSerialsInYear: Array.from(usedSet).sort((a, b) => a - b),
  };
}

export function computeKhamarBalances(
  khamars: LsdKhamar[],
  deliveries: LsdDeliveryItem[],
  asOfDate?: string,
  opts?: { ignoreShortfallDateCutoff?: boolean }
): KhamarBalanceView[] {
  const asOfIso = asOfDate ? toIsoDateStr(asOfDate) || asOfDate : '';
  const deliveredMap = new Map<string, { bags: number; qty: number }>();
  for (const d of deliveries) {
    const delIso = d.deliveryDate ? toIsoDateStr(d.deliveryDate) || d.deliveryDate : '';
    if (asOfIso && delIso && delIso > asOfIso) continue;
    for (const alloc of d.khamarAllocations || []) {
      const cur = deliveredMap.get(alloc.khamarId) || { bags: 0, qty: 0 };
      cur.bags += Math.max(0, Math.round(Number(alloc.bags) || 0));
      cur.qty = round3(cur.qty + Math.max(0, Number(alloc.qty) || 0));
      deliveredMap.set(alloc.khamarId, cur);
    }
  }

  return khamars
    .filter((k) => {
      if (!asOfIso || !k.receiptDate) return true;
      const recIso = toIsoDateStr(k.receiptDate) || k.receiptDate;
      return !recIso || recIso <= asOfIso;
    })
    .map((k) => {
      const d = deliveredMap.get(k.id) || { bags: 0, qty: 0 };
      const initialBags = Math.max(0, Math.round(Number(k.initialBags) || 0));
      const initialQty = round3(Math.max(0, Number(k.initialQty) || 0));
      const recordBags = Math.max(0, initialBags - d.bags);
      const recordQty = round3(Math.max(0, initialQty - d.qty));
      const shortfallIso = k.shortfallDate
        ? toIsoDateStr(k.shortfallDate) || k.shortfallDate
        : '';
      const applyShortfall =
        Boolean(opts?.ignoreShortfallDateCutoff) ||
        !asOfIso ||
        !shortfallIso ||
        shortfallIso <= asOfIso;
      const rawShortfall = applyShortfall ? Math.max(0, Number(k.shortfallQty) || 0) : 0;
      const shortfallQty = round3(Math.min(recordQty, rawShortfall));
      const verifiedBags = recordBags;
      const verifiedQty = round3(Math.max(0, recordQty - shortfallQty));
      const avgBagWeightKg =
        verifiedBags > 0 ? Math.round(((verifiedQty * 1000) / verifiedBags) * 100) / 100 : 0;

      return {
        khamar: k,
        deliveredBags: d.bags,
        deliveredQty: d.qty,
        recordBags,
        recordQty,
        shortfallQty,
        verifiedBags,
        verifiedQty,
        avgBagWeightKg,
      };
    });
}

export function getPendingDOsForLsd(
  doIssues: DOIssue[],
  deliveries: LsdDeliveryItem[]
): {
  pendingDos: PendingLsdDoItem[];
  categorySummaries: PendingLsdCategorySummary[];
} {
  const deliveredByDoId = new Map<string, number>();
  for (const del of deliveries) {
    if ((del.deliveryType && del.deliveryType !== 'do') || !del.doId) continue;
    const sum = (del.khamarAllocations || []).reduce(
      (s, a) => s + (Number(a.qty) || 0),
      0
    );
    deliveredByDoId.set(
      del.doId,
      round3((deliveredByDoId.get(del.doId) || 0) + sum)
    );
  }

  const pendingDos: PendingLsdDoItem[] = [];
  for (const d of doIssues) {
    const total = round3(Math.max(0, Number(d.allocationQty) || 0));
    if (total <= 0.0005) continue;
    const deliveredQty = deliveredByDoId.get(d.id) || 0;
    const remainingQty = round3(Math.max(0, total - deliveredQty));
    if (remainingQty > 0.0005) {
      pendingDos.push({
        doIssue: d,
        commodity: getCategoryLsdCommodity(d.category),
        deliveredQty,
        remainingQty,
      });
    }
  }

  pendingDos.sort((a, b) => {
    const dCmp = (a.doIssue.issueDate || '').localeCompare(b.doIssue.issueDate || '');
    if (dCmp !== 0) return dCmp;
    return (a.doIssue.doNo || '').localeCompare(b.doIssue.doNo || '');
  });

  const catMap = new Map<AllocationCategory, PendingLsdCategorySummary>();
  for (const item of pendingDos) {
    const existing = catMap.get(item.doIssue.category);
    if (existing) {
      existing.doCount += 1;
      existing.totalRemainingQty = round3(existing.totalRemainingQty + item.remainingQty);
      existing.dos.push(item);
    } else {
      catMap.set(item.doIssue.category, {
        category: item.doIssue.category,
        commodity: item.commodity,
        doCount: 1,
        totalRemainingQty: item.remainingQty,
        dos: [item],
      });
    }
  }

  return {
    pendingDos,
    categorySummaries: Array.from(catMap.values()),
  };
}

export interface SimulatedDoPlan {
  doItem: PendingLsdDoItem;
  allocations: LsdKhamarAllocation[];
  allocatedQty: number;
  unfilledQty: number;
}

export function simulateLsdDeliveryCascade(
  selectedDos: PendingLsdDoItem[],
  orderedKhamarIds: string[],
  khamarBalances: KhamarBalanceView[]
): {
  plans: SimulatedDoPlan[];
  totalRequestedQty: number;
  totalAllocatedQty: number;
  totalUnfilledQty: number;
  khamarRemainingAfter: Record<string, { bags: number; qty: number; usedBags: number; usedQty: number }>;
} {
  const balById = new Map(khamarBalances.map((b) => [b.khamar.id, b]));
  const working = new Map<string, { bags: number; qty: number; usedBags: number; usedQty: number; commodity: LsdCommodity; khamarNo: string; godownNo: string }>();

  for (const kId of orderedKhamarIds) {
    const b = balById.get(kId);
    if (b && b.verifiedQty > 0.0005) {
      working.set(kId, {
        bags: b.verifiedBags,
        qty: b.verifiedQty,
        usedBags: 0,
        usedQty: 0,
        commodity: b.khamar.commodity,
        khamarNo: b.khamar.khamarNo,
        godownNo: b.khamar.godownNo,
      });
    }
  }

  const plans: SimulatedDoPlan[] = [];
  let totalRequestedQty = 0;
  let totalAllocatedQty = 0;

  for (const item of selectedDos) {
    let need = round3(item.remainingQty);
    totalRequestedQty = round3(totalRequestedQty + need);
    const allocations: LsdKhamarAllocation[] = [];

    // Prefer same commodity khamars in exact user selection order
    for (const kId of orderedKhamarIds) {
      if (need <= 0.0005) break;
      const w = working.get(kId);
      if (!w || w.qty <= 0.0005) continue;
      if (w.commodity !== item.commodity) continue;

      const takeQty = round3(Math.min(need, w.qty));
      let takeBags = 0;
      if (takeQty >= w.qty - 0.0005) {
        takeBags = w.bags;
      } else if (w.bags > 0 && w.qty > 0) {
        takeBags = Math.min(w.bags, Math.max(0, Math.round((takeQty / w.qty) * w.bags)));
      }

      allocations.push({
        khamarId: kId,
        khamarNo: w.khamarNo,
        godownNo: w.godownNo,
        bags: takeBags,
        qty: takeQty,
      });

      w.qty = round3(Math.max(0, w.qty - takeQty));
      w.bags = Math.max(0, w.bags - takeBags);
      w.usedQty = round3(w.usedQty + takeQty);
      w.usedBags += takeBags;
      need = round3(Math.max(0, need - takeQty));
    }

    const allocatedQty = round3(allocations.reduce((s, a) => s + a.qty, 0));
    totalAllocatedQty = round3(totalAllocatedQty + allocatedQty);
    plans.push({
      doItem: item,
      allocations,
      allocatedQty,
      unfilledQty: round3(Math.max(0, item.remainingQty - allocatedQty)),
    });
  }

  const khamarRemainingAfter: Record<
    string,
    { bags: number; qty: number; usedBags: number; usedQty: number }
  > = {};
  for (const [kId, w] of working.entries()) {
    khamarRemainingAfter[kId] = {
      bags: w.bags,
      qty: w.qty,
      usedBags: w.usedBags,
      usedQty: w.usedQty,
    };
  }

  return {
    plans,
    totalRequestedQty,
    totalAllocatedQty,
    totalUnfilledQty: round3(Math.max(0, totalRequestedQty - totalAllocatedQty)),
    khamarRemainingAfter,
  };
}

export interface ShortfallCascadeResult {
  ok: boolean;
  khamars: LsdKhamar[];
  deliveries: LsdDeliveryItem[];
  shiftedQty: number;
  shiftedDetails: string[];
  error?: string;
}

/**
 * Adjusts shortfall on a khamar.
 * - Keeps bag count unchanged on record (only net quantity and average bag weight change).
 * - If deliveries ALREADY drawn from this khamar exceed (initialQty - newShortfallQty),
 *   automatically shifts the excess from the LAST DO delivery(s) on this khamar onto the next khamar(s) in sequence.
 */
export function applyKhamarShortfallWithCascade(
  khamars: LsdKhamar[],
  deliveries: LsdDeliveryItem[],
  targetKhamarId: string,
  requestedShortfallQty: number,
  shortfallDate: string,
  shortfallNote?: string,
  preferredNextKhamarIds: string[] = []
): ShortfallCascadeResult {
  const target = khamars.find((k) => k.id === targetKhamarId);
  if (!target) {
    return {
      ok: false,
      khamars,
      deliveries,
      shiftedQty: 0,
      shiftedDetails: [],
      error: 'খামালটি পাওয়া যায়নি।',
    };
  }

  const cleanShortfall = round3(Math.max(0, requestedShortfallQty));
  if (cleanShortfall > round3(target.initialQty) + 0.0005) {
    return {
      ok: false,
      khamars,
      deliveries,
      shiftedQty: 0,
      shiftedDetails: [],
      error: `ঘাটতির পরিমাণ খামালের প্রাথমিক মজুদ (${toBnDigits(round3(target.initialQty))} মে.টন)-এর বেশি হতে পারে না।`,
    };
  }

  const nextDeliveries: LsdDeliveryItem[] = deliveries.map((d) => ({
    ...d,
    khamarAllocations: (d.khamarAllocations || []).map((a) => ({ ...a })),
  }));

  const currentDeliveredQty = round3(
    nextDeliveries.reduce(
      (s, d) =>
        s +
        d.khamarAllocations
          .filter((a) => a.khamarId === targetKhamarId)
          .reduce((sa, a) => sa + a.qty, 0),
      0
    )
  );

  const maxAllowedDelivered = round3(Math.max(0, target.initialQty - cleanShortfall));
  let excessToShift = round3(Math.max(0, currentDeliveredQty - maxAllowedDelivered));
  let shiftedQty = 0;
  const shiftedDetails: string[] = [];

  if (excessToShift > 0.0005) {
    // Build candidate next khamars in sequence (preferred IDs first, then remaining khamars of same commodity)
    const candidateOrder: string[] = [];
    const seen = new Set<string>([targetKhamarId]);
    for (const id of preferredNextKhamarIds) {
      if (!seen.has(id)) {
        const k = khamars.find((x) => x.id === id);
        if (k && k.commodity === target.commodity) {
          seen.add(id);
          candidateOrder.push(id);
        }
      }
    }
    for (const k of khamars) {
      if (!seen.has(k.id) && k.commodity === target.commodity) {
        seen.add(k.id);
        candidateOrder.push(k.id);
      }
    }

    const curBalances = computeKhamarBalances(khamars, nextDeliveries);
    const balMap = new Map(
      curBalances.map((b) => [
        b.khamar.id,
        {
          khamarNo: b.khamar.khamarNo,
          godownNo: b.khamar.godownNo,
          availQty: b.verifiedQty,
          availBags: b.verifiedBags,
        },
      ])
    );

    const totalAvailInOthers = round3(
      candidateOrder.reduce((s, id) => s + (balMap.get(id)?.availQty || 0), 0)
    );
    if (totalAvailInOthers + 0.0005 < excessToShift) {
      return {
        ok: false,
        khamars,
        deliveries,
        shiftedQty: 0,
        shiftedDetails: [],
        error: `এই ঘাটতি (${toBnDigits(cleanShortfall)} মে.টন) সমন্বয়ের জন্য পূর্বের ডিও থেকে ${toBnDigits(excessToShift)} মে.টন পরবর্তী খামালে স্থানান্তর করতে হবে, কিন্তু অন্য ${target.commodity} খামালে পর্যাপ্ত ব্যালেন্স (${toBnDigits(totalAvailInOthers)} মে.টন) নেই।`,
      };
    }

    // Iterate deliveries from latest to oldest to shift excess from the last DO(s) on this khamar
    const indexedDeliveries = nextDeliveries
      .map((d, idx) => ({ d, idx }))
      .sort((a, b) => {
        const dt = (a.d.deliveryDate || '').localeCompare(b.d.deliveryDate || '');
        if (dt !== 0) return -dt;
        return -(a.d.createdAt || '').localeCompare(b.d.createdAt || '');
      });

    for (const { d } of indexedDeliveries) {
      if (excessToShift <= 0.0005) break;
      if ((d.deliveryType && d.deliveryType !== 'do') || !d.doId) continue;
      const allocIdx = d.khamarAllocations.findIndex((a) => a.khamarId === targetKhamarId);
      if (allocIdx < 0) continue;

      const alloc = d.khamarAllocations[allocIdx];
      const reduceQty = round3(Math.min(excessToShift, alloc.qty));
      if (reduceQty <= 0.0005) continue;

      const reduceBags =
        reduceQty >= alloc.qty - 0.0005
          ? alloc.bags
          : alloc.qty > 0
            ? Math.min(alloc.bags, Math.round((reduceQty / alloc.qty) * alloc.bags))
            : 0;

      alloc.qty = round3(Math.max(0, alloc.qty - reduceQty));
      alloc.bags = Math.max(0, alloc.bags - reduceBags);
      if (alloc.qty <= 0.0005) {
        d.khamarAllocations.splice(allocIdx, 1);
      }

      // Allocate `reduceQty` to candidate next khamar(s) in order
      let toAssign = reduceQty;
      for (const nextId of candidateOrder) {
        if (toAssign <= 0.0005) break;
        const nb = balMap.get(nextId);
        if (!nb || nb.availQty <= 0.0005) continue;

        const takeQty = round3(Math.min(toAssign, nb.availQty));
        const takeBags =
          takeQty >= nb.availQty - 0.0005
            ? nb.availBags
            : nb.availQty > 0
              ? Math.min(nb.availBags, Math.max(0, Math.round((takeQty / nb.availQty) * nb.availBags)))
              : 0;

        const existingNext = d.khamarAllocations.find((a) => a.khamarId === nextId);
        if (existingNext) {
          existingNext.qty = round3(existingNext.qty + takeQty);
          existingNext.bags += takeBags;
        } else {
          d.khamarAllocations.push({
            khamarId: nextId,
            khamarNo: nb.khamarNo,
            godownNo: nb.godownNo,
            bags: takeBags,
            qty: takeQty,
          });
        }

        nb.availQty = round3(Math.max(0, nb.availQty - takeQty));
        nb.availBags = Math.max(0, nb.availBags - takeBags);
        toAssign = round3(Math.max(0, toAssign - takeQty));
        shiftedDetails.push(
          `ডিও নং ${toBnDigits(d.doNo)}: ${toBnDigits(takeQty)} মে.টন → খামাল ${toBnDigits(nb.khamarNo)}`
        );
      }

      shiftedQty = round3(shiftedQty + reduceQty);
      excessToShift = round3(Math.max(0, excessToShift - reduceQty));
    }
    if (excessToShift > 0.0005) {
      return {
        ok: false,
        khamars,
        deliveries,
        shiftedQty: 0,
        shiftedDetails: [],
        error: `এই খামাল থেকে ইতিমধ্যে ভি ইনভয়েস/ক্রাশিংয়ে বিতরণ হওয়ায় অবশিষ্ট ${toBnDigits(excessToShift)} মে.টন ঘাটতি সমন্বয় করা যাচ্ছে না।`,
      };
    }
  }

  const nextKhamars = khamars.map((k) =>
    k.id === targetKhamarId
      ? {
          ...k,
          shortfallQty: cleanShortfall,
          shortfallDate: shortfallDate || todayIsoDate(),
          shortfallNote: shortfallNote ?? k.shortfallNote,
        }
      : k
  );

  return {
    ok: true,
    khamars: nextKhamars,
    deliveries: nextDeliveries,
    shiftedQty,
    shiftedDetails,
  };
}

export interface PakkhikSectorGroup {
  sectorLabel: string;
  rows: Array<{
    serial: number;
    godownNo: string;
    khamarNo: string;
    commodity: LsdCommodity;
    recordBags: number;
    recordQty: number;
    verifiedBags: number;
    verifiedQty: number;
    shortfallBags: number;
    shortfallQty: number;
    comment: string;
  }>;
  subRecordBags: number;
  subRecordQty: number;
  subVerifiedBags: number;
  subVerifiedQty: number;
  subShortfallQty: number;
}

export interface PakkhikCommoditySection {
  commodity: LsdCommodity;
  groups: PakkhikSectorGroup[];
  totalRecordBags: number;
  totalRecordQty: number;
  totalVerifiedBags: number;
  totalVerifiedQty: number;
  totalShortfallQty: number;
}

export interface PakkhikBagSummaryRow {
  serial: number;
  godownNo: string;
  bagTypeLabel: string;
  recordBags: number;
  verifiedBags: number;
}

export interface PakkhikReportData {
  reportDate: string;
  pakkhikLabel: '১ম পক্ষ' | '২য় পক্ষ';
  periodStartIso: string;
  periodEndIso: string;
  periodLineText: string;
  asOfLineText: string;
  commoditySections: PakkhikCommoditySection[];
  grandTotals: {
    recordBags: number;
    recordQty: number;
    verifiedBags: number;
    verifiedQty: number;
    shortfallQty: number;
  };
  bagSummaryRows: PakkhikBagSummaryRow[];
  bagTotalRecord: number;
  bagTotalVerified: number;
}

export function computePakkhikPeriodInfo(reportDateIso: string): {
  pakkhikLabel: '১ম পক্ষ' | '২য় পক্ষ';
  periodStartIso: string;
  periodEndIso: string;
  periodLineText: string;
  asOfLineText: string;
} {
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(reportDateIso)
    ? reportDateIso
    : todayIsoDate();
  const [yStr, mStr, dStr] = clean.split('-');
  const day = Number(dStr) || 1;
  const pakkhikLabel: '১ম পক্ষ' | '২য় পক্ষ' = day <= 15 ? '১ম পক্ষ' : '২য় পক্ষ';
  const startDay = day <= 15 ? '01' : '16';
  const periodStartIso = `${yStr}-${mStr}-${startDay}`;
  const periodEndIso = clean;

  return {
    pakkhikLabel,
    periodStartIso,
    periodEndIso,
    periodLineText: `${formatBnDate(periodStartIso)} খ্রিঃ হইতে ${formatBnDate(periodEndIso)} খ্রিঃ পর্যন্ত`,
    asOfLineText: `${formatBnDate(periodEndIso)} খ্রিঃ`,
  };
}

export function buildPakkhikReportData(
  db: AllocationDatabase,
  reportDateIso: string
): PakkhikReportData {
  const periodInfo = computePakkhikPeriodInfo(reportDateIso);
  const khamars = db.lsdKhamars || [];
  const deliveries = db.lsdDeliveries || [];
  const sectors: LsdReceiptSector[] =
    db.lsdReceiptSectors && db.lsdReceiptSectors.length > 0
      ? db.lsdReceiptSectors
      : DEFAULT_LSD_RECEIPT_SECTORS;
  const sectorMap = new Map(sectors.map((s) => [s.id, s]));

  const balances = computeKhamarBalances(
    khamars,
    deliveries,
    periodInfo.periodEndIso,
    { ignoreShortfallDateCutoff: true }
  ).filter(
    (b) => b.verifiedQty > 0.0005 || (b.shortfallQty <= 0.0005 && b.verifiedBags > 0)
  );

  const commodityOrder: LsdCommodity[] = ['চাল', 'গম', 'ধান'];
  const commoditySections: PakkhikCommoditySection[] = [];

  for (const commodity of commodityOrder) {
    const items = balances.filter((b) => b.khamar.commodity === commodity);
    if (items.length === 0) continue;

    // Group by sector label (`reportGroupLabel` -> fallback `sectorName`)
    const groupMap = new Map<string, KhamarBalanceView[]>();
    for (const item of items) {
      const sec = sectorMap.get(item.khamar.sectorId);
      const grpLabel =
        item.khamar.reportGroupLabel?.trim() ||
        sec?.reportGroupLabel?.trim() ||
        item.khamar.sectorName ||
        'অন্যান্য';
      const arr = groupMap.get(grpLabel) || [];
      arr.push(item);
      groupMap.set(grpLabel, arr);
    }

    let serialCounter = 1;
    const groups: PakkhikSectorGroup[] = [];
    let totalRecordBags = 0;
    let totalRecordQty = 0;
    let totalVerifiedBags = 0;
    let totalVerifiedQty = 0;

    for (const [sectorLabel, grpItems] of groupMap.entries()) {
      const sorted = [...grpItems].sort((a, b) => {
        const gCmp = (a.khamar.godownNo || '').localeCompare(b.khamar.godownNo || '');
        if (gCmp !== 0) return gCmp;
        const sa = parseKhamalSerialAndCard(a.khamar).serial;
        const sb = parseKhamalSerialAndCard(b.khamar).serial;
        if (sa !== null && sb !== null && sa !== sb) return sa - sb;
        return (a.khamar.khamarNo || '').localeCompare(b.khamar.khamarNo || '');
      });

      let subRecordBags = 0;
      let subRecordQty = 0;
      let subVerifiedBags = 0;
      let subVerifiedQty = 0;

      const rows = sorted.map((b) => {
        subRecordBags += b.verifiedBags;
        subRecordQty = round3(subRecordQty + b.verifiedQty);
        subVerifiedBags += b.verifiedBags;
        subVerifiedQty = round3(subVerifiedQty + b.verifiedQty);

        const sec = sectorMap.get(b.khamar.sectorId);
        const comment =
          b.khamar.comment?.trim() ||
          sec?.reportGroupLabel?.trim() ||
          b.khamar.sectorName;

        return {
          serial: serialCounter++,
          godownNo: b.khamar.godownNo || '০১',
          khamarNo: b.khamar.khamarNo,
          commodity,
          recordBags: b.verifiedBags,
          recordQty: b.verifiedQty,
          verifiedBags: b.verifiedBags,
          verifiedQty: b.verifiedQty,
          shortfallBags: 0,
          shortfallQty: 0,
          comment,
        };
      });

      totalRecordBags += subRecordBags;
      totalRecordQty = round3(totalRecordQty + subRecordQty);
      totalVerifiedBags += subVerifiedBags;
      totalVerifiedQty = round3(totalVerifiedQty + subVerifiedQty);

      groups.push({
        sectorLabel,
        rows,
        subRecordBags,
        subRecordQty,
        subVerifiedBags,
        subVerifiedQty,
        subShortfallQty: 0,
      });
    }

    commoditySections.push({
      commodity,
      groups,
      totalRecordBags,
      totalRecordQty,
      totalVerifiedBags,
      totalVerifiedQty,
      totalShortfallQty: 0,
    });
  }

  const grandTotals = commoditySections.reduce(
    (acc, sec) => ({
      recordBags: acc.recordBags + sec.totalRecordBags,
      recordQty: round3(acc.recordQty + sec.totalRecordQty),
      verifiedBags: acc.verifiedBags + sec.totalVerifiedBags,
      verifiedQty: round3(acc.verifiedQty + sec.totalVerifiedQty),
      shortfallQty: 0,
    }),
    { recordBags: 0, recordQty: 0, verifiedBags: 0, verifiedQty: 0, shortfallQty: 0 }
  );

  // Bag type breakdown from separate `খালি বস্তা` records (`৫০ কেজির বস্তা`, `৩০ কেজির বস্তা`)
  const emptyBagBalances = computeEmptyBagBalances(
    db.lsdEmptyBags || [],
    periodInfo.periodEndIso,
    { ignoreShortfallDateCutoff: true }
  ).filter((item) => item.verifiedBags > 0);

  const bagSummaryRows: PakkhikBagSummaryRow[] = emptyBagBalances.map((item, idx) => ({
    serial: idx + 1,
    godownNo: item.godownNo,
    bagTypeLabel: item.bagType === '৫০ কেজি' ? '৫০ কেজির বস্তা' : '৩০ কেজির বস্তা',
    recordBags: item.verifiedBags,
    verifiedBags: item.verifiedBags,
  }));

  return {
    reportDate: periodInfo.periodEndIso,
    ...periodInfo,
    commoditySections,
    grandTotals,
    bagSummaryRows,
    bagTotalRecord: bagSummaryRows.reduce((s, r) => s + r.recordBags, 0),
    bagTotalVerified: bagSummaryRows.reduce((s, r) => s + r.verifiedBags, 0),
  };
}

export interface EmptyBagBalanceSummary {
  godownNo: string;
  bagType: LsdBagType;
  bagTypeLabel: string;
  receiptBags: number;
  issuedBags: number;
  recordBags: number;
  shortfallBags: number;
  verifiedBags: number;
}

export function computeEmptyBagBalances(
  entries: LsdEmptyBagEntry[],
  asOfDate?: string,
  opts?: { ignoreShortfallDateCutoff?: boolean }
): EmptyBagBalanceSummary[] {
  const asOfIso = asOfDate ? toIsoDateStr(asOfDate) || asOfDate : '';
  const map = new Map<
    string,
    {
      godownNo: string;
      bagType: LsdBagType;
      receiptBags: number;
      issuedBags: number;
      shortfallBags: number;
    }
  >();

  for (const e of entries) {
    const entryIso = e.entryDate ? toIsoDateStr(e.entryDate) || e.entryDate : '';
    const isAfterCutoff = Boolean(asOfIso && entryIso && entryIso > asOfIso);
    const shortfall = Math.max(0, Math.round(Number(e.shortfallBags) || 0));
    if (isAfterCutoff && !(opts?.ignoreShortfallDateCutoff && shortfall > 0)) {
      continue;
    }
    const bagType: LsdBagType = e.bagType === '৩০ কেজি' ? '৩০ কেজি' : '৫০ কেজি';
    const godownNo = (e.godownNo || '০১').trim() || '০১';
    const key = `${godownNo}::${bagType}`;
    const cur = map.get(key) || {
      godownNo,
      bagType,
      receiptBags: 0,
      issuedBags: 0,
      shortfallBags: 0,
    };
    if (!isAfterCutoff) {
      const bags = Math.max(0, Math.round(Number(e.bags) || 0));
      if (e.direction === 'বিতরণ') {
        cur.issuedBags += bags;
      } else {
        cur.receiptBags += bags;
      }
    }
    cur.shortfallBags += shortfall;
    map.set(key, cur);
  }

  return Array.from(map.values())
    .filter((x) => x.receiptBags > 0 || x.issuedBags > 0 || x.shortfallBags > 0)
    .sort((a, b) => {
      const gCmp = a.godownNo.localeCompare(b.godownNo);
      if (gCmp !== 0) return gCmp;
      return a.bagType === '৫০ কেজি' ? -1 : 1;
    })
    .map((x) => {
      const recordBags = Math.max(0, x.receiptBags - x.issuedBags);
      const verifiedBags = Math.max(0, recordBags - x.shortfallBags);
      return {
        godownNo: x.godownNo,
        bagType: x.bagType,
        bagTypeLabel: x.bagType === '৩০ কেজি' ? '৩০ কেজির খালি বস্তা' : '৫০ কেজির খালি বস্তা',
        receiptBags: x.receiptBags,
        issuedBags: x.issuedBags,
        recordBags,
        shortfallBags: x.shortfallBags,
        verifiedBags,
      };
    });
}

export function computeEmptyBagTotalsByType(
  entries: LsdEmptyBagEntry[],
  asOfDate?: string
): { '৩০ কেজি': number; '৫০ কেজি': number; total: number } {
  const list = computeEmptyBagBalances(entries, asOfDate);
  let bag30 = 0;
  let bag50 = 0;
  for (const row of list) {
    if (row.bagType === '৩০ কেজি') bag30 += row.verifiedBags;
    else bag50 += row.verifiedBags;
  }
  return {
    '৩০ কেজি': bag30,
    '৫০ কেজি': bag50,
    total: bag30 + bag50,
  };
}

function normalizeBnSearchText(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, '\u09DF')
    .replace(/\u09A1\u09BC/g, '\u09DC')
    .replace(/\u09A2\u09BC/g, '\u09DD')
    .trim()
    .toLowerCase();
}

export function normLsdCommodity(raw?: string | null): LsdCommodity | '' {
  const txt = normalizeBnSearchText(raw);
  if (!txt) return '';
  if (txt.includes('গম') || txt.includes('wheat')) return 'গম';
  if (txt.includes('ধান') || txt.includes('paddy')) return 'ধান';
  if (txt.includes('চাল') || txt.includes('rice')) return 'চাল';
  return '';
}

export function findLsdSectorForKhamar(
  khamar: LsdKhamar,
  sectors: LsdReceiptSector[]
): LsdReceiptSector | undefined {
  const comm = normLsdCommodity(khamar.commodity);
  const sName = normalizeBnSearchText(khamar.sectorName);
  const sGroup = normalizeBnSearchText(khamar.reportGroupLabel);
  const sCode = normalizeBnSearchText(khamar.khamalCode);

  if (khamar.sectorId) {
    const exactId = sectors.find(
      (s) => s.id === khamar.sectorId && (!comm || normLsdCommodity(s.commodity) === comm)
    );
    if (exactId) return exactId;
    const byIdOnly = sectors.find((s) => s.id === khamar.sectorId);
    if (byIdOnly) return byIdOnly;
  }

  const sameComm = comm
    ? sectors.filter((s) => normLsdCommodity(s.commodity) === comm)
    : sectors;

  const matchedSameComm = sameComm.find(
    (s) =>
      (sName && normalizeBnSearchText(s.name) === sName) ||
      (sGroup && normalizeBnSearchText(s.reportGroupLabel) === sGroup) ||
      (sCode && normalizeBnSearchText(s.khamalCode) === sCode)
  );
  if (matchedSameComm) return matchedSameComm;

  return sectors.find(
    (s) =>
      (sName && normalizeBnSearchText(s.name) === sName) ||
      (sGroup && normalizeBnSearchText(s.reportGroupLabel) === sGroup)
  );
}

export function isProcurementLsdKhamar(
  khamar: LsdKhamar,
  sectors: LsdReceiptSector[]
): boolean {
  const comm = normLsdCommodity(khamar.commodity);
  if (comm !== 'ধান' && comm !== 'চাল') return false;

  const sector = findLsdSectorForKhamar(khamar, sectors);
  if (sector && normLsdCommodity(sector.commodity) === 'গম') return false;

  const sectorText = normalizeBnSearchText(
    `${khamar.sectorName || ''} ${khamar.reportGroupLabel || ''} ${khamar.khamalCode || ''} ${sector?.name || ''} ${sector?.reportGroupLabel || ''} ${sector?.khamalCode || ''}`
  );
  const khamarCodeNo = normalizeBnSearchText(`${khamar.khamalCode || ''} ${khamar.khamarNo || ''}`);
  const combined = `${sectorText} ${normalizeBnSearchText(`${khamar.khamarNo || ''} ${khamar.comment || ''}`)}`;

  // Strictly exclude V-Invoice, Falit/Crushing, Transfer, and explicit Wheat sectors
  if (
    /ভি\s*ইনভ|ভিনইনভ|ইনভয়েস|v[\s-]*invoice|vinvoice|invoice|(?:^|[\s/,(])ভি(?:$|[\s/,)])/.test(
      combined
    )
  ) {
    return false;
  }
  if (
    /ফলিত|falit|খলিত|বদলি|স্থানান্তর|ছাঁটাই|ক্রাশিং|crushing/.test(combined) ||
    /(?:^|\/)ফ(?:$|\/)/.test(khamarCodeNo)
  ) {
    return false;
  }
  if (/(?:^|[\s/,(])(?:গম|wheat)(?:$|[\s/,)])/.test(sectorText)) {
    return false;
  }

  if (sector?.isProcurement === true) return true;

  if (
    /সংগ্রহ|procurement|অভ্যন্তরীণ|আভ্যন্তরীণ|বোরো|আমন|boro|aman|সিদ্ধ|আতপ|কৃষক/.test(
      combined
    )
  ) {
    return true;
  }

  return false;
}

export interface ProcurementAccountsSummary {
  allEntries: LsdKhamar[];
  paddyEntries: LsdKhamar[];
  riceEntries: LsdKhamar[];
  paddyBags: number;
  paddyQty: number;
  riceBags: number;
  riceQty: number;
  totalBags: number;
  totalQty: number;
}

export function getProcurementKhamarsForAccounts(
  db: AllocationDatabase
): ProcurementAccountsSummary {
  const sectors =
    db.lsdReceiptSectors && db.lsdReceiptSectors.length > 0
      ? db.lsdReceiptSectors
      : DEFAULT_LSD_RECEIPT_SECTORS;
  const khamars = db.lsdKhamars || [];
  const allEntries = khamars
    .filter((k) => isProcurementLsdKhamar(k, sectors))
    .sort((a, b) => (b.receiptDate || '').localeCompare(a.receiptDate || ''));

  const paddyEntries = allEntries.filter((k) => normLsdCommodity(k.commodity) === 'ধান');
  const riceEntries = allEntries.filter((k) => normLsdCommodity(k.commodity) === 'চাল');

  const paddyBags = paddyEntries.reduce((s, k) => s + (Number(k.initialBags) || 0), 0);
  const paddyQty = round3(
    paddyEntries.reduce((s, k) => s + (Number(k.initialQty) || 0), 0)
  );
  const riceBags = riceEntries.reduce((s, k) => s + (Number(k.initialBags) || 0), 0);
  const riceQty = round3(
    riceEntries.reduce((s, k) => s + (Number(k.initialQty) || 0), 0)
  );

  return {
    allEntries,
    paddyEntries,
    riceEntries,
    paddyBags,
    paddyQty,
    riceBags,
    riceQty,
    totalBags: paddyBags + riceBags,
    totalQty: round3(paddyQty + riceQty),
  };
}
