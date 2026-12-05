import {
  CATEGORY_BY_NAME,
  type AllocationCategory,
  type AllocationDatabase,
} from '../types/allocation';
import {
  formatBnDate,
  formatBnQty,
  isKernelGrainOrCategory,
  memosLikelyMatch,
  normMemoNo,
  roundByGrain,
  toBnDigits,
} from './bnUtils';

export type AllocationMemoStage = 'ministry' | 'dc' | 'uno' | 'ucf';

export interface DuplicateMemoUsageItem {
  stage: AllocationMemoStage;
  stageLabel: string;
  memoNo: string;
  dateIso: string;
  dateLabel: string;
  totalQty: number;
  isKernel: boolean;
  details: string[];
}

export interface DuplicateMemoCheckResult {
  category: AllocationCategory;
  memoNo: string;
  normalizedKey: string;
  usages: DuplicateMemoUsageItem[];
}

function stripMemoLabelPrefix(raw: string | number | null | undefined): string {
  return String(raw ?? '')
    .trim()
    .replace(/^(?:স্মারক(?:\s*নং)?|নং|memo(?:\s*no)?|no)\s*[:.\-–]?\s*/i, '')
    .trim();
}

export function isSameOrLikelyMemo(
  a: string | number | null | undefined,
  b: string | number | null | undefined
): boolean {
  const na = normMemoNo(a);
  const nb = normMemoNo(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const sa = normMemoNo(stripMemoLabelPrefix(a));
  const sb = normMemoNo(stripMemoLabelPrefix(b));
  if (sa && sb && sa === sb) return true;
  return memosLikelyMatch(a, b) || memosLikelyMatch(stripMemoLabelPrefix(a), stripMemoLabelPrefix(b));
}

export function buildApprovedDuplicateKey(
  stage: AllocationMemoStage,
  category: AllocationCategory,
  memoNo: string
): string {
  return `${stage}::${category}::${normMemoNo(stripMemoLabelPrefix(memoNo))}`;
}

export function findMemoUsageInCategory(
  db: AllocationDatabase,
  options: {
    category: AllocationCategory;
    memoNo: string;
    stage: AllocationMemoStage;
    excludeId?: string;
    ignoreSourceMemoMatch?: string;
  }
): DuplicateMemoCheckResult | null {
  const rawMemo = (options.memoNo || '').trim();
  const strippedNorm = normMemoNo(stripMemoLabelPrefix(rawMemo));
  if (!strippedNorm) return null;

  const { category, excludeId, stage, ignoreSourceMemoMatch } = options;
  const catMeta = CATEGORY_BY_NAME[category];
  const usages: DuplicateMemoUsageItem[] = [];

  // 1. Ministry Allocations (same category)
  for (const m of db.ministryAllocations) {
    if (m.category !== category) continue;
    if (excludeId && m.id === excludeId) continue;
    if (!isSameOrLikelyMemo(m.memoNo, rawMemo)) continue;
    if (
      (stage === 'uno' || stage === 'ucf') &&
      ignoreSourceMemoMatch &&
      isSameOrLikelyMemo(m.memoNo, ignoreSourceMemoMatch) &&
      !isSameOrLikelyMemo(rawMemo, ignoreSourceMemoMatch)
    ) {
      continue;
    }
    const isKernel =
      isKernelGrainOrCategory(m.category) || isKernelGrainOrCategory(m.grain);
    const details = [
      `পণ্য: ${m.grain}`,
      `পরিমাণ: ${formatBnQty(m.allocationQty, isKernel ? 'কার্নেল' : m.grain)} মে.টন`,
    ];
    if (m.phase && m.phase > 0) details.push(`পর্যায়: ${toBnDigits(m.phase)}`);
    if (m.comment?.trim()) details.push(`মন্তব্য: ${m.comment.trim()}`);
    usages.push({
      stage: 'ministry',
      stageLabel: 'মন্ত্রণালয় বরাদ্দ',
      memoNo: m.memoNo,
      dateIso: m.memoDate || '',
      dateLabel: m.memoDate ? formatBnDate(m.memoDate) : 'তারিখ নেই',
      totalQty: Number(m.allocationQty) || 0,
      isKernel,
      details,
    });
  }

  // 2. DC Allocations (same category)
  for (const d of db.dcAllocations) {
    if (d.category !== category) continue;
    if (excludeId && d.id === excludeId) continue;
    if (!isSameOrLikelyMemo(d.dcMemo, rawMemo)) continue;
    const isKernel =
      isKernelGrainOrCategory(d.category) ||
      db.ministryAllocations.some(
        (m) =>
          m.category === category &&
          isSameOrLikelyMemo(m.memoNo, d.ministryMemo) &&
          m.grain === 'কার্নেল'
      );
    const projCount = catMeta?.supportsProjects
      ? db.projects.filter(
          (p) => p.category === category && isSameOrLikelyMemo(p.dcMemo, d.dcMemo)
        ).length
      : 0;
    const details = [
      `মন্ত্রণালয় স্মারক: ${toBnDigits(d.ministryMemo)}`,
      `পরিমাণ: ${formatBnQty(d.allocationQty, isKernel ? 'কার্নেল' : undefined)} মে.টন`,
    ];
    if (projCount > 0) details.push(`প্রকল্প: ${toBnDigits(projCount)}টি`);
    if (d.comment?.trim()) details.push(`মন্তব্য: ${d.comment.trim()}`);
    usages.push({
      stage: 'dc',
      stageLabel: isKernel ? 'জেলা খাদ্য নিয়ন্ত্রকের বরাদ্দ' : 'ডিসি বরাদ্দ',
      memoNo: d.dcMemo,
      dateIso: d.dcMemoDate || '',
      dateLabel: d.dcMemoDate ? formatBnDate(d.dcMemoDate) : 'তারিখ নেই',
      totalQty: Number(d.allocationQty) || 0,
      isKernel,
      details,
    });
  }

  // 3. UNO Suballocations (same category, grouped by memo + date)
  const unoGroups = new Map<
    string,
    {
      memoNo: string;
      dateIso: string;
      totalQty: number;
      isKernel: boolean;
      recipients: string[];
      unions: Set<string>;
      sourceMemos: Set<string>;
      projectNos: string[];
    }
  >();
  for (const u of db.unoSuballocations) {
    if (u.category !== category) continue;
    if (excludeId && u.id === excludeId) continue;
    if (!isSameOrLikelyMemo(u.unoMemo, rawMemo)) continue;
    const srcMemo = catMeta?.requiresDC ? u.dcMemo : u.ministryMemo;
    const isKernel =
      isKernelGrainOrCategory(u.category) ||
      db.ministryAllocations.some(
        (m) =>
          m.category === category &&
          isSameOrLikelyMemo(m.memoNo, u.ministryMemo) &&
          m.grain === 'কার্নেল'
      );
    const key = `${normMemoNo(u.unoMemo)}::${u.unoDate || ''}`;
    const existing = unoGroups.get(key) || {
      memoNo: u.unoMemo,
      dateIso: u.unoDate || '',
      totalQty: 0,
      isKernel,
      recipients: [],
      unions: new Set<string>(),
      sourceMemos: new Set<string>(),
      projectNos: [],
    };
    existing.totalQty = roundByGrain(
      existing.totalQty + (Number(u.allocationQty) || 0),
      existing.isKernel || isKernel ? 'কার্নেল' : undefined
    );
    existing.isKernel = existing.isKernel || isKernel;
    if (u.recipientName?.trim()) existing.recipients.push(u.recipientName.trim());
    if (u.unionName?.trim()) existing.unions.add(u.unionName.trim());
    if (srcMemo?.trim()) existing.sourceMemos.add(srcMemo.trim());
    if (u.projectNo?.trim()) existing.projectNos.push(u.projectNo.trim());
    unoGroups.set(key, existing);
  }
  for (const g of unoGroups.values()) {
    const uniqRecipients = Array.from(new Set(g.recipients));
    const recPreview =
      uniqRecipients.length <= 2
        ? uniqRecipients.join(', ')
        : `${uniqRecipients.slice(0, 2).join(', ')} ও আরও ${toBnDigits(uniqRecipients.length - 2)} জন`;
    const details: string[] = [
      `মোট পরিমাণ: ${formatBnQty(g.totalQty, g.isKernel ? 'কার্নেল' : undefined)} মে.টন`,
      `প্রাপক (${toBnDigits(g.recipients.length)}টি এন্ট্রি): ${recPreview || 'তালিকাভুক্ত'}`,
    ];
    if (g.projectNos.length > 0) {
      const uniqProj = Array.from(new Set(g.projectNos));
      details.push(
        `প্রকল্প নং: ${uniqProj.slice(0, 3).map(toBnDigits).join(', ')}${uniqProj.length > 3 ? '…' : ''}`
      );
    }
    if (g.sourceMemos.size > 0) {
      details.push(
        `উৎস স্মারক: ${Array.from(g.sourceMemos).map(toBnDigits).join(', ')}`
      );
    }
    usages.push({
      stage: 'uno',
      stageLabel: 'ইউএনও উপবরাদ্দ',
      memoNo: g.memoNo,
      dateIso: g.dateIso,
      dateLabel: g.dateIso ? formatBnDate(g.dateIso) : 'তারিখ নেই',
      totalQty: g.totalQty,
      isKernel: g.isKernel,
      details,
    });
  }

  // 4. Dealer / UCF Suballocations (same category, grouped by memo + date)
  const dealerGroups = new Map<
    string,
    {
      memoNo: string;
      dateIso: string;
      totalQty: number;
      isKernel: boolean;
      dealers: string[];
      sourceMemos: Set<string>;
    }
  >();
  for (const s of db.dealerSuballocations) {
    if (s.category !== category) continue;
    if (excludeId && s.id === excludeId) continue;
    const effectiveUnoMemo = (s.unoMemo || '').trim();
    if (!effectiveUnoMemo || !isSameOrLikelyMemo(effectiveUnoMemo, rawMemo)) continue;
    // If comparing Ministry/DC memo against a dealer suballocation whose unoMemo merely copied sourceMemo,
    // wait: if DC/Ministry already matched above, skip redundant noise only if unoMemo === sourceMemo;
    // if user is in UCF/UNO stage, checking dealerSuballocations is always relevant.
    if (
      (stage === 'ministry' || stage === 'dc') &&
      isSameOrLikelyMemo(effectiveUnoMemo, s.sourceMemo)
    ) {
      continue;
    }
    const isKernel =
      isKernelGrainOrCategory(s.category) ||
      db.ministryAllocations.some((m) => {
        if (m.category !== category || m.grain !== 'কার্নেল') return false;
        if (catMeta?.requiresDC) {
          const dcRec = db.dcAllocations.find(
            (d) => d.category === category && isSameOrLikelyMemo(d.dcMemo, s.sourceMemo)
          );
          return Boolean(dcRec && isSameOrLikelyMemo(m.memoNo, dcRec.ministryMemo));
        }
        return isSameOrLikelyMemo(m.memoNo, s.sourceMemo);
      });
    const key = `${normMemoNo(effectiveUnoMemo)}::${s.unoDate || ''}`;
    const existing = dealerGroups.get(key) || {
      memoNo: effectiveUnoMemo,
      dateIso: s.unoDate || '',
      totalQty: 0,
      isKernel,
      dealers: [],
      sourceMemos: new Set<string>(),
    };
    existing.totalQty = roundByGrain(
      existing.totalQty + (Number(s.allocationQty) || 0),
      existing.isKernel || isKernel ? 'কার্নেল' : undefined
    );
    existing.isKernel = existing.isKernel || isKernel;
    if (s.dealerName?.trim()) existing.dealers.push(s.dealerName.trim());
    if (s.sourceMemo?.trim()) existing.sourceMemos.add(s.sourceMemo.trim());
    dealerGroups.set(key, existing);
  }
  for (const g of dealerGroups.values()) {
    const uniqDealers = Array.from(new Set(g.dealers));
    const recPreview =
      uniqDealers.length <= 2
        ? uniqDealers.join(', ')
        : `${uniqDealers.slice(0, 2).join(', ')} ও আরও ${toBnDigits(uniqDealers.length - 2)} জন`;
    const details: string[] = [
      `মোট পরিমাণ: ${formatBnQty(g.totalQty, g.isKernel ? 'কার্নেল' : undefined)} মে.টন`,
      `প্রাপক/ডিলার (${toBnDigits(g.dealers.length)}টি এন্ট্রি): ${recPreview || 'তালিকাভুক্ত'}`,
    ];
    if (g.sourceMemos.size > 0) {
      details.push(
        `উৎস স্মারক: ${Array.from(g.sourceMemos).map(toBnDigits).join(', ')}`
      );
    }
    usages.push({
      stage: 'ucf',
      stageLabel: 'ইউসিএফ / ডিলার উপবরাদ্দ',
      memoNo: g.memoNo,
      dateIso: g.dateIso,
      dateLabel: g.dateIso ? formatBnDate(g.dateIso) : 'তারিখ নেই',
      totalQty: g.totalQty,
      isKernel: g.isKernel,
      details,
    });
  }

  if (usages.length === 0) return null;
  return {
    category,
    memoNo: rawMemo,
    normalizedKey: strippedNorm,
    usages,
  };
}
