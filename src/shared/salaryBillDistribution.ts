import type {
  AccountsBill,
  AccountsDataBundle,
  AccountsNoteEntry,
  AccountsPayMasterEntry,
  AccountsPayMasterItem,
  AccountsSalaryEmployeeEntry,
  AccountsSalaryRow,
  AccountsSector,
} from '../types/allocation';
import {
  ACCOUNTS_MONTHS,
  SAL_CODES,
  accNum,
  buildNotesPrefixMap,
  calcBillTotals,
  detectAccountsMonthFromDate,
  isSalaryBillRecord,
  k2,
  normalizeAccountsMonthName,
  resolveAccountsBillMonth,
  resolveBillSalaryBreakdown,
} from './accountsEngine';
import { bnToEnDigits, toIsoDateStr } from './bnUtils';

export const OLD_BASIC_MONTHS = new Set(['জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর']);

export function normalizeFyKey(raw: string | undefined | null): string {
  const clean = bnToEnDigits(String(raw || '')).trim();
  const m = clean.match(/^(\d{4})\s*-\s*(\d{2,4})$/);
  if (!m) return clean;
  const y1 = m[1];
  const y2 = m[2].length === 2 ? `${y1.slice(0, 2)}${m[2]}` : m[2];
  return `${y1}-${y2}`;
}

export function normBnSalaryText(raw: string | undefined | null): string {
  return String(raw || '')
    .normalize('NFC')
    .replace(/\u09AF\u09BC/g, 'য়')
    .replace(/\u09AC\u09BC/g, 'ব')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function stripBnSalaryHonorifics(raw: string | undefined | null): string {
  return normBnSalaryText(raw)
    .replace(/^(মোঃ|মো:|মোহাম্মদ|মুহাম্মদ|জনাব|শ্রী|মিসেস|বেগম)\s+/g, '')
    .trim();
}

export function sameSalaryPersonName(
  a: string | undefined | null,
  b: string | undefined | null
): boolean {
  const na = normBnSalaryText(a);
  const nb = normBnSalaryText(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const ca = stripBnSalaryHonorifics(na);
  const cb = stripBnSalaryHonorifics(nb);
  return Boolean(ca && cb && (ca === cb || ca.includes(cb) || cb.includes(ca)));
}

export function isOldBasicSalaryMonth(monthName?: string | null): boolean {
  const m = normalizeAccountsMonthName(monthName) || String(monthName || '').trim();
  return OLD_BASIC_MONTHS.has(m);
}

export interface SalaryRosterEmployee {
  empId?: string;
  name: string;
  desig?: string;
  codeWeights: Map<string, number>;
  basicWeight: number;
  totalWeight: number;
  deduction?: number;
}

export interface SalaryCodeInputItem {
  code: string;
  name: string;
  amt: number;
}

export interface ResolvedSalaryOfficer {
  empId?: string;
  name: string;
  desig?: string;
  gross: number;
  ded: number;
  stamp: number;
  net: number;
  dedNote?: string;
  items?: AccountsPayMasterItem[];
}

export function parseOldBasicMapFromNotes(
  notes: AccountsNoteEntry[],
  fy: string
): Record<string, number> {
  const parseRaw = (raw: string | undefined): Record<string, number> => {
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const n = k2(accNum(v as string | number));
        if (n > 0) clean[normBnSalaryText(k)] = n;
      }
      return clean;
    } catch {
      return {};
    }
  };

  const targetMap = parseRaw(buildNotesPrefixMap(notes, fy, 'cb:').oldBasicMap);
  if (Object.keys(targetMap).length > 0) return targetMap;

  // Cross-FY fallback if pre-Oct oldBasicMap was saved under an adjacent FY
  const targetFy = normalizeFyKey(fy);
  const allFys = Array.from(
    new Set(notes.map((n) => normalizeFyKey(n.fy)).filter(Boolean))
  ).sort((a, b) => Math.abs(parseInt(a, 10) - parseInt(targetFy, 10)) - Math.abs(parseInt(b, 10) - parseInt(targetFy, 10)));
  for (const otherFy of allFys) {
    if (otherFy === targetFy) continue;
    const candidate = parseRaw(buildNotesPrefixMap(notes, otherFy, 'cb:').oldBasicMap);
    if (Object.keys(candidate).length > 0) return candidate;
  }
  return {};
}

export function buildSalaryEmployeeRoster(
  fyPayMaster: AccountsPayMasterEntry[],
  fySalary: AccountsSalaryRow[]
): SalaryRosterEmployee[] {
  const roster: SalaryRosterEmployee[] = [];

  for (const pm of fyPayMaster) {
    const codeWeights = new Map<string, number>();
    let totalWeight = 0;
    for (const it of pm.items || []) {
      const c = bnToEnDigits(it.code || '').trim();
      const amt = k2(accNum(it.amt));
      if (c && amt > 0) {
        codeWeights.set(c, k2((codeWeights.get(c) || 0) + amt));
        totalWeight = k2(totalWeight + amt);
      }
    }
    if (!pm.name.trim() && totalWeight <= 0) continue;
    const basicWeight = k2(
      (codeWeights.get('3111101') || 0) + (codeWeights.get('3111201') || 0)
    );
    roster.push({
      empId: pm.id,
      name: pm.name.trim(),
      desig: pm.desig?.trim() || undefined,
      codeWeights,
      basicWeight,
      totalWeight,
      deduction: Math.max(0, k2(accNum(pm.deduction))),
    });
  }

  for (const sal of fySalary) {
    const sName = sal.name.trim();
    if (!sName) continue;
    const existing = roster.find((r) => sameSalaryPersonName(r.name, sName));
    const salWeights = new Map<string, number>();
    SAL_CODES.forEach(([code], idx) => {
      const annualAmt = accNum(sal.c?.[idx]);
      if (annualAmt > 0) {
        salWeights.set(code, k2(annualAmt / 12));
      }
    });
    if (!salWeights.has('3111101') && !salWeights.has('3111201') && accNum(sal.monthly) > 0) {
      const isOfficer =
        normBnSalaryText(sal.desig).includes('নিয়ন্ত্রক') ||
        normBnSalaryText(sal.desig).includes('নিয়ন্ত্রক') ||
        normBnSalaryText(sal.desig).includes('কর্মকর্তা');
      salWeights.set(isOfficer ? '3111101' : '3111201', k2(accNum(sal.monthly)));
    }

    if (existing) {
      if (!existing.desig && sal.desig?.trim()) existing.desig = sal.desig.trim();
      salWeights.forEach((v, c) => {
        if (!existing.codeWeights.has(c) && v > 0) {
          existing.codeWeights.set(c, v);
          existing.totalWeight = k2(existing.totalWeight + v);
        }
      });
      existing.basicWeight = k2(
        (existing.codeWeights.get('3111101') || 0) +
          (existing.codeWeights.get('3111201') || 0)
      );
    } else {
      let totalWeight = 0;
      salWeights.forEach((v) => {
        totalWeight = k2(totalWeight + v);
      });
      if (totalWeight <= 0) continue;
      roster.push({
        empId: sal.id,
        name: sName,
        desig: sal.desig?.trim() || undefined,
        codeWeights: salWeights,
        basicWeight: k2(
          (salWeights.get('3111101') || 0) + (salWeights.get('3111201') || 0)
        ),
        totalWeight,
      });
    }
  }

  return roster.filter((r) => r.totalWeight > 0);
}

export function buildPreOctSalaryRoster(
  fyPayMaster: AccountsPayMasterEntry[],
  fySalary: AccountsSalaryRow[],
  oldBasicMap: Record<string, number>
): SalaryRosterEmployee[] {
  const baseRoster = buildSalaryEmployeeRoster(fyPayMaster, fySalary);
  return baseRoster.map((emp) => {
    const codeWeights = new Map(emp.codeWeights);
    const hasOfficerBasic = (codeWeights.get('3111101') || 0) > 0;
    const hasStaffBasic = (codeWeights.get('3111201') || 0) > 0;
    const basicCode = hasOfficerBasic
      ? '3111101'
      : hasStaffBasic
        ? '3111201'
        : '3111201';

    const normKey = normBnSalaryText(emp.name);
    const coreKey = stripBnSalaryHonorifics(emp.name);
    const overrideAmt =
      oldBasicMap[normKey] ??
      oldBasicMap[coreKey] ??
      (emp.empId ? oldBasicMap[emp.empId] : undefined);

    let oldBasic = 0;
    if (overrideAmt !== undefined && accNum(overrideAmt) > 0) {
      oldBasic = k2(accNum(overrideAmt));
    } else {
      const matchedSal = fySalary.find((s) => sameSalaryPersonName(s.name, emp.name));
      if (matchedSal) {
        const colIdx = basicCode === '3111101' ? 0 : 1;
        const annualBasic = accNum(matchedSal.c?.[colIdx]);
        const fromAnnual = annualBasic > 0 ? k2(annualBasic / 12) : 0;
        const fromMonthly =
          accNum(matchedSal.monthly) > 0 ? k2(accNum(matchedSal.monthly)) : 0;
        oldBasic = fromAnnual > 0 ? fromAnnual : fromMonthly;
      }
    }

    if (oldBasic > 0) {
      codeWeights.set(basicCode, oldBasic);
    }

    const basicWeight = k2(
      (codeWeights.get('3111101') || 0) + (codeWeights.get('3111201') || 0)
    );
    let totalWeight = 0;
    codeWeights.forEach((v) => {
      totalWeight = k2(totalWeight + v);
    });
    return {
      ...emp,
      codeWeights,
      basicWeight,
      totalWeight,
    };
  });
}

export function splitAmountByWeights(
  totalAmt: number,
  weights: number[]
): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const totalW = weights.reduce((s, w) => s + w, 0);
  const out = new Array<number>(n).fill(0);
  if (totalW <= 0) return out;
  const activeIndices = weights
    .map((w, i) => (w > 0 ? i : -1))
    .filter((i) => i >= 0);
  if (activeIndices.length === 0) return out;
  let rem = k2(totalAmt);
  for (let k = 0; k < activeIndices.length; k++) {
    const idx = activeIndices[k];
    if (k === activeIndices.length - 1) {
      out[idx] = Math.max(0, k2(rem));
    } else {
      const share = k2((weights[idx] / totalW) * totalAmt);
      out[idx] = share;
      rem = k2(rem - share);
    }
  }
  return out;
}

export function splitExactByCents(totalAmt: number, weights: number[]): number[] {
  const n = weights.length;
  if (n === 0) return [];
  const totalCents = Math.max(0, Math.round(k2(totalAmt) * 100));
  if (totalCents === 0) return new Array<number>(n).fill(0);
  const safeWeights = weights.map((w) => Math.max(0, w));
  const totalW = safeWeights.reduce((s, w) => s + w, 0);
  if (totalW <= 0) {
    return splitExactByCents(totalAmt, new Array<number>(n).fill(1));
  }
  const rawShares = safeWeights.map((w) => (w / totalW) * totalCents);
  const floors = rawShares.map((s) => Math.floor(s));
  let remainder = totalCents - floors.reduce((s, v) => s + v, 0);
  const order = rawShares
    .map((s, idx) => ({ idx, frac: s - floors[idx], w: safeWeights[idx] }))
    .sort((a, b) => (b.frac !== a.frac ? b.frac - a.frac : b.w - a.w));
  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }
  return floors.map((c) => k2(c / 100));
}

export function distributeSalaryCodesAcrossRoster(params: {
  roster: SalaryRosterEmployee[];
  codeItems: SalaryCodeInputItem[];
  totalGrossOverride?: number;
  ded: number;
  rawStamp?: number;
  useRosterDedWhenZero?: boolean;
}): ResolvedSalaryOfficer[] {
  const {
    roster,
    codeItems,
    totalGrossOverride,
    ded,
    rawStamp,
    useRosterDedWhenZero = false,
  } = params;
  if (roster.length === 0) return [];

  const positiveCodes = codeItems
    .filter((it) => accNum(it.amt) > 0)
    .slice()
    .sort((a, b) => {
      const ca = bnToEnDigits(a.code || '').trim();
      const cb = bnToEnDigits(b.code || '').trim();
      const pa = ca === '3111101' || ca === '3111201' ? 0 : ca === '3111352' ? 2 : 1;
      const pb = cb === '3111101' || cb === '3111201' ? 0 : cb === '3111352' ? 2 : 1;
      return pa - pb;
    });
  const perEmpItemMap = roster.map(
    () => new Map<string, { code: string; name: string; amt: number }>()
  );
  const billMonthBasic = new Array<number>(roster.length).fill(0);

  if (positiveCodes.length > 0) {
    for (const ci of positiveCodes) {
      const code = bnToEnDigits(ci.code || '').trim();
      const amt = k2(accNum(ci.amt));
      if (!code || amt <= 0) continue;

      let weights = roster.map((r) => r.codeWeights.get(code) || 0);
      if (weights.every((w) => w <= 0) && code === '3111352') {
        const refBasics = roster.map((r, idx) =>
          billMonthBasic[idx] > 0 ? billMonthBasic[idx] : r.basicWeight
        );
        const ratedWeights = roster.map((r, idx) => {
          const bAmt = refBasics[idx] || 0;
          if (bAmt <= 0) return 0;
          const isStaff =
            (r.codeWeights.get('3111201') || 0) > 0 &&
            (r.codeWeights.get('3111101') || 0) <= 0;
          const dNorm = normBnSalaryText(r.desig);
          const hrRatio =
            r.basicWeight > 0 ? (r.codeWeights.get('3111310') || 0) / r.basicWeight : 0;
          const isGrade10To20 =
            isStaff ||
            (/পরিদর্শক/.test(dNorm) && !/নিয়ন্ত্রক|নিয়ন্ত্রক/.test(dNorm)) ||
            hrRatio > 0.41;
          return k2(bAmt * (isGrade10To20 ? 0.15 : 0.1));
        });
        const ratedSum = k2(ratedWeights.reduce((s, w) => s + w, 0));
        if (ratedSum > 0 && Math.abs(ratedSum - amt) <= Math.max(5, amt * 0.05)) {
          weights = ratedWeights;
        }
      }
      if (weights.every((w) => w <= 0)) {
        weights = roster.map((r, idx) =>
          billMonthBasic[idx] > 0 ? billMonthBasic[idx] : r.basicWeight
        );
      }
      if (weights.every((w) => w <= 0)) {
        weights = roster.map((r) => r.totalWeight);
      }
      if (weights.every((w) => w <= 0)) {
        weights = roster.map(() => 1);
      }

      const shares = splitAmountByWeights(amt, weights);
      shares.forEach((share, idx) => {
        if (share <= 0) return;
        if (code === '3111101' || code === '3111201') {
          billMonthBasic[idx] = k2(billMonthBasic[idx] + share);
        }
        const prev = perEmpItemMap[idx].get(code);
        perEmpItemMap[idx].set(code, {
          code,
          name: ci.name || code,
          amt: k2((prev?.amt || 0) + share),
        });
      });
    }
  } else if (totalGrossOverride && totalGrossOverride > 0) {
    const weights = roster.map((r) => (r.totalWeight > 0 ? r.totalWeight : 1));
    const shares = splitAmountByWeights(totalGrossOverride, weights);
    shares.forEach((share, idx) => {
      if (share <= 0) return;
      const emp = roster[idx];
      const hasStaff = (emp?.codeWeights.get('3111201') || 0) > 0;
      const hasOfficer = (emp?.codeWeights.get('3111101') || 0) > 0;
      const empCode = hasStaff && !hasOfficer ? '3111201' : hasOfficer ? '3111101' : '';
      perEmpItemMap[idx].set('salary', {
        code: empCode,
        name:
          empCode === '3111201'
            ? 'মূল বেতন (কর্মচারী)'
            : empCode === '3111101'
              ? 'মোট বেতন (কর্মকর্তা)'
              : 'বেতন-ভাতাদি',
        amt: share,
      });
    });
  }

  const activeEmps = roster
    .map((emp, idx) => {
      const items = Array.from(perEmpItemMap[idx].values());
      const empGross = k2(items.reduce((s, it) => s + it.amt, 0));
      return { emp, items, empGross };
    })
    .filter((x) => x.empGross > 0);

  if (activeEmps.length === 0) return [];

  const count = activeEmps.length;
  const dedShares: number[] = (() => {
    const knownDeds = activeEmps.map((x) => Math.max(0, k2(x.emp.deduction || 0)));
    const sumKnown = k2(knownDeds.reduce((s, d) => s + d, 0));

    if (useRosterDedWhenZero && sumKnown > 0) {
      if (ded > sumKnown + 1) {
        const unknownGrossWeights = activeEmps.map((x, i) =>
          knownDeds[i] > 0 ? 0 : x.empGross
        );
        if (unknownGrossWeights.some((w) => w > 0)) {
          const remDed = Math.max(0, k2(ded - sumKnown));
          const unknownShares = splitExactByCents(remDed, unknownGrossWeights);
          return activeEmps.map((x, i) => {
            const rawD = knownDeds[i] > 0 ? knownDeds[i] : unknownShares[i];
            return Math.min(x.empGross, rawD);
          });
        }
      }
      return activeEmps.map((x, i) => Math.min(x.empGross, knownDeds[i]));
    }

    if (ded > 0) {
      return splitExactByCents(
        ded,
        activeEmps.map((x) => x.empGross)
      ).map((v, i) => Math.min(activeEmps[i].empGross, v));
    }

    if (useRosterDedWhenZero) {
      return activeEmps.map((x) =>
        Math.min(x.empGross, Math.max(0, k2(x.emp.deduction || 0)))
      );
    }
    return new Array<number>(count).fill(0);
  })();

  const totalExplicitStamp =
    rawStamp !== undefined && accNum(rawStamp) > 0 ? k2(accNum(rawStamp)) : 0;
  const stampShares =
    totalExplicitStamp > 0
      ? splitExactByCents(
          totalExplicitStamp,
          activeEmps.map((x, i) =>
            Math.max(0, k2(x.empGross - dedShares[i])) >= 400 ? 1 : 0
          )
        )
      : new Array<number>(count).fill(0);

  return activeEmps.map((entry, idx) => {
    const empDed = dedShares[idx] || 0;
    const boundedStamp = Math.min(
      Math.max(0, k2(entry.empGross - empDed)),
      stampShares[idx] || 0
    );

    const empNet = Math.max(0, k2(entry.empGross - empDed - boundedStamp));
    return {
      empId: entry.emp.empId,
      name: entry.emp.name,
      desig: entry.emp.desig,
      gross: entry.empGross,
      ded: empDed,
      stamp: boundedStamp,
      net: empNet,
      items: entry.items,
    };
  });
}

export function selectSalaryRosterForBill(params: {
  gross: number;
  empNamesHint?: string[];
  payeeHint?: string;
  code: string;
  roster: SalaryRosterEmployee[];
}): SalaryRosterEmployee[] {
  const { gross, empNamesHint, payeeHint, code, roster } = params;
  const cleanCode = bnToEnDigits(code || '').trim();
  let selectedRoster: SalaryRosterEmployee[] = [];

  if (empNamesHint && empNamesHint.length > 0) {
    for (const rawName of empNamesHint) {
      const found = roster.find((r) => sameSalaryPersonName(r.name, rawName));
      if (found) {
        if (!selectedRoster.includes(found)) selectedRoster.push(found);
      } else if (rawName.trim()) {
        selectedRoster.push({
          name: rawName.trim(),
          codeWeights: new Map(),
          basicWeight: 1,
          totalWeight: 1,
        });
      }
    }
  } else {
    const normPayee = normBnSalaryText(payeeHint);
    const cleanPayeeForSep = normPayee.replace(/^[,;|/\s]+|[,;|/\s]+$/g, '');
    const payeeMatches = cleanPayeeForSep
      ? roster.filter((r) => {
          const core = stripBnSalaryHonorifics(r.name);
          return (
            core &&
            (cleanPayeeForSep.includes(core) ||
              cleanPayeeForSep.includes(normBnSalaryText(r.name)))
          );
        })
      : [];

    const strippedMatchedPayee = payeeMatches.reduce((txt, m) => {
      return txt
        .replace(normBnSalaryText(m.name), ' ')
        .replace(stripBnSalaryHonorifics(m.name), ' ');
    }, cleanPayeeForSep);
    const hasMultiPayeeSeparators =
      /[,;|/&+]/.test(strippedMatchedPayee) ||
      /(?:^|\s)(?:ও|এবং|গং)(?:\s|$)/.test(cleanPayeeForSep);
    const matchedTotalWeight = payeeMatches.reduce(
      (s, r) => s + (r.codeWeights.get(cleanCode) || r.totalWeight),
      0
    );
    const payeeLooksComplete =
      payeeMatches.length > 0 &&
      (!hasMultiPayeeSeparators || payeeMatches.length >= 2) &&
      (gross <= 0 || matchedTotalWeight >= gross * 0.6);

    selectedRoster = payeeLooksComplete ? payeeMatches : roster;

    if (selectedRoster === roster) {
      if (cleanCode === '3111101') {
        const officersOnly = roster.filter((r) => (r.codeWeights.get('3111101') || 0) > 0);
        if (officersOnly.length > 0) selectedRoster = officersOnly;
      } else if (cleanCode === '3111201') {
        const staffOnly = roster.filter((r) => (r.codeWeights.get('3111201') || 0) > 0);
        if (staffOnly.length > 0) selectedRoster = staffOnly;
      }
    }
  }

  return selectedRoster;
}

export interface SalaryEntriesCorruptionInfo {
  dedCorrupted: boolean;
  grossCorrupted: boolean;
  reason?: 'uniform_equal_ded' | 'proportional_ratio_ded' | 'scaled_fractional_gross';
}

function hasFractionalPaisa(val: number): boolean {
  const n = Math.abs(accNum(val));
  return Math.abs(n - Math.round(n)) >= 0.009;
}

/**
 * Detects ONLY provably corrupted auto-split entries:
 * 1. Uniform equal ded across >1 employees when PayMaster has distinct deds (no dedNote).
 * 2. Proportional percentage-split ded (identical ded/gross ratio across all rows with fractional paisa, no dedNote).
 * 3. Scaled fractional employee gross (fractional paisa across rows when bill economic codes are clean integers).
 */
export function detectSalaryEntriesCorruption(params: {
  bill: Pick<AccountsBill, 'salarySubType' | 'salaryBreakdown' | 'items' | 'code' | 'title' | 'billKind' | 'entriesLocked' | 'withdrawn'>;
  entries: AccountsSalaryEmployeeEntry[];
  matchedPmDeds: Array<{ matched: boolean; ded: number }>;
  resolvedBreakdown?: AccountsPayMasterItem[];
}): SalaryEntriesCorruptionInfo {
  const { bill, entries, matchedPmDeds, resolvedBreakdown } = params;
  const isRegularSal = !bill.salarySubType || bill.salarySubType === 'regular';
  if (bill.entriesLocked === true || !isRegularSal || entries.length <= 1) {
    return { dedCorrupted: false, grossCorrupted: false };
  }

  const allNoDedNote = entries.every((e) => !String(e.dedNote || '').trim());
  const deds = entries.map((e) => Math.max(0, k2(accNum(e.ded))));
  const grosses = entries.map((e) => Math.max(0, k2(accNum(e.gross))));
  const sumSavedDeds = k2(deds.reduce((s, d) => s + d, 0));
  const sumSavedGross = k2(grosses.reduce((s, g) => s + g, 0));
  const pmDeds = matchedPmDeds.map((m) => Math.max(0, k2(m.ded)));
  const sumPmDeds = k2(pmDeds.reduce((s, d) => s + d, 0));
  const differsFromPm = matchedPmDeds.some(
    (m, idx) => m.matched && Math.abs(m.ded - deds[idx]) > 0.05
  );
  const allMatchedAlreadyExact =
    matchedPmDeds.some((m) => m.matched) &&
    matchedPmDeds.every((m, idx) => !m.matched || Math.abs(m.ded - deds[idx]) <= 0.01);
  const allDedsCleanHalfOrInt = deds.every((d) => Math.abs(d * 2 - Math.round(d * 2)) < 0.005);

  // 1. Uniform equal deduction bug (all rows identical positive ded, while PayMaster has distinct values)
  // Protect already-withdrawn bills with clean integer/.50 deds from future PayMaster edits
  const hasUniformEqualDed =
    !allMatchedAlreadyExact &&
    !(bill.withdrawn && allDedsCleanHalfOrInt) &&
    allNoDedNote &&
    deds.every((d) => d > 0 && Math.abs(d - deds[0]) <= 0.05) &&
    differsFromPm &&
    new Set(pmDeds.map((d) => Math.round(d * 100))).size > 1;

  // 2. Identical percentage-ratio deduction bug (e.g. 6119.73/45953.84 == 6394.62/48018.05 == 3011.95/22617.11)
  const fractionalDedCount = deds.filter((d) => hasFractionalPaisa(d)).length;
  let hasIdenticalRatioPercentDed = false;
  if (
    !allMatchedAlreadyExact &&
    !(bill.withdrawn && allDedsCleanHalfOrInt) &&
    allNoDedNote &&
    sumSavedGross > 0 &&
    sumSavedDeds > 0 &&
    grosses.every((g) => g > 0) &&
    deds.every((d) => d > 0)
  ) {
    const overallRatio = sumSavedDeds / sumSavedGross;
    const allMatchOverallRatio = entries.every((_, idx) => {
      const r = deds[idx] / grosses[idx];
      return Math.abs(r - overallRatio) <= 0.0015;
    });
    const hasDistinctDedValues = new Set(deds.map((d) => Math.round(d * 100))).size > 1;
    if (
      allMatchOverallRatio &&
      hasDistinctDedValues &&
      (fractionalDedCount >= 2 ||
        (sumPmDeds > 0 &&
          Math.abs(sumSavedDeds - sumPmDeds) <= Math.max(2, entries.length) &&
          differsFromPm))
    ) {
      hasIdenticalRatioPercentDed = true;
    }
  }

  // 3. Scaled fractional gross bug (e.g. 45953.84, 48018.05, 22617.11 when all bill code totals are whole integers)
  const breakdown = resolvedBreakdown || [];
  const breakdownAllIntegers =
    breakdown.length > 0 && breakdown.every((sb) => !hasFractionalPaisa(sb.amt));
  const fractionalGrossCount = grosses.filter((g) => hasFractionalPaisa(g)).length;
  const entriesLackExactItems = entries.some((e) => {
    const g = k2(accNum(e.gross));
    if (!e.items || e.items.length === 0) return true;
    const itemSum = k2(e.items.reduce((s, it) => s + accNum(it.amt), 0));
    return Math.abs(itemSum - g) > 0.009;
  });
  const grossCorrupted =
    breakdownAllIntegers && fractionalGrossCount >= 2 && entriesLackExactItems;

  const dedCorrupted = hasUniformEqualDed || hasIdenticalRatioPercentDed;
  return {
    dedCorrupted,
    grossCorrupted,
    reason: hasUniformEqualDed
      ? 'uniform_equal_ded'
      : hasIdenticalRatioPercentDed
        ? 'proportional_ratio_ded'
        : grossCorrupted
          ? 'scaled_fractional_gross'
          : undefined,
  };
}

export function buildInferredDedMapFromCleanBills(
  bills: AccountsBill[],
  fy?: string
): Map<string, number> {
  const normTargetFy = fy ? normalizeFyKey(fy) : '';
  const map = new Map<string, number>();

  const scanBills = (billList: AccountsBill[]) => {
    for (const b of billList) {
      if (!isSalaryBillRecord(b)) continue;
      if (b.salarySubType && b.salarySubType !== 'regular') continue;
      const entries = b.salaryEmployeeEntries || [];
      if (entries.length > 0) {
        const corruption = detectSalaryEntriesCorruption({
          bill: b,
          entries,
          matchedPmDeds: entries.map(() => ({ matched: false, ded: 0 })),
          resolvedBreakdown: resolveBillSalaryBreakdown(b),
        });
        if (corruption.dedCorrupted) continue;
        for (const e of entries) {
          const ed = Math.max(0, k2(accNum(e.ded)));
          if (ed > 0) {
            const core = stripBnSalaryHonorifics(e.name);
            if (core && !map.has(core)) map.set(core, ed);
            if (e.empId && !map.has(`id::${e.empId}`)) map.set(`id::${e.empId}`, ed);
          }
        }
      }
    }
  };

  if (normTargetFy) {
    scanBills(bills.filter((b) => normalizeFyKey(b.fy) === normTargetFy));
  }
  // Cross-FY fallback only for employees not already found in target FY
  scanBills(bills);
  return map;
}

export function getEffectivePayMasterForFy(
  accounts: Pick<AccountsDataBundle, 'payMaster' | 'salary' | 'bills'>,
  targetFy: string
): AccountsPayMasterEntry[] {
  const fyKey = normalizeFyKey(targetFy);
  const direct = accounts.payMaster.filter((p) => normalizeFyKey(p.fy) === fyKey);
  const targetYearStart = parseInt(fyKey, 10) || 0;
  const otherSorted = accounts.payMaster
    .filter((p) => normalizeFyKey(p.fy) !== fyKey)
    .slice()
    .sort((a, b) => {
      const da = Math.abs((parseInt(normalizeFyKey(a.fy), 10) || 0) - targetYearStart);
      const db = Math.abs((parseInt(normalizeFyKey(b.fy), 10) || 0) - targetYearStart);
      return da - db;
    });

  const baseList = direct.length > 0 ? direct : otherSorted;
  const inferredDedMap = buildInferredDedMapFromCleanBills(accounts.bills, fyKey);

  return baseList.map((pm) => {
    const ownDed = Math.max(0, k2(accNum(pm.deduction)));
    if (ownDed > 0) return pm;
    // Cross-FY PayMaster fallback if this FY's PayMaster entry has deduction === 0
    const crossPm = otherSorted.find(
      (o) => accNum(o.deduction) > 0 && sameSalaryPersonName(o.name, pm.name)
    );
    const crossDed = crossPm ? Math.max(0, k2(accNum(crossPm.deduction))) : 0;
    if (crossDed > 0) return { ...pm, deduction: crossDed };
    const inferred =
      (pm.id ? inferredDedMap.get(`id::${pm.id}`) : undefined) ??
      inferredDedMap.get(stripBnSalaryHonorifics(pm.name)) ??
      0;
    return inferred > 0 ? { ...pm, deduction: inferred } : pm;
  });
}

export interface AuthoritativeSalaryResolution {
  entries: AccountsSalaryEmployeeEntry[];
  wasRepaired: boolean;
  repairedReason?: 'missing_entries' | 'uniform_equal_ded' | 'proportional_ratio_ded' | 'scaled_fractional_gross';
  effectiveSalMonth: string;
  hasBasicPay: boolean;
}

export function resolveAuthoritativeSalaryEntries(params: {
  bill: AccountsBill;
  accounts: Pick<AccountsDataBundle, 'payMaster' | 'salary' | 'bills' | 'notes' | 'sectors'>;
  fallbackFy?: string;
}): AuthoritativeSalaryResolution {
  const { bill, accounts, fallbackFy } = params;
  const fyKey = normalizeFyKey(bill.fy || fallbackFy || '');
  const resolvedBreakdown = resolveBillSalaryBreakdown(bill, accounts.sectors);
  const totals = calcBillTotals(bill, 0);

  const codeItems: SalaryCodeInputItem[] = resolvedBreakdown
    .filter((sb) => accNum(sb.amt) > 0)
    .map((sb) => ({
      code: bnToEnDigits(sb.code || '').trim(),
      name: sb.name || sb.code,
      amt: k2(accNum(sb.amt)),
    }));
  const cleanCode = bnToEnDigits(bill.code || '').trim();
  if (codeItems.length === 0 && cleanCode && totals.g > 0) {
    codeItems.push({ code: cleanCode, name: bill.title || cleanCode, amt: totals.g });
  }

  const codesSet = new Set(codeItems.map((ci) => ci.code));
  const explicitEntries = bill.salaryEmployeeEntries || [];
  const hasBasicPay =
    codesSet.has('3111101') ||
    codesSet.has('3111201') ||
    explicitEntries.some((emp) =>
      (emp.items || []).some((it) => {
        const c = bnToEnDigits(it.code || '').trim();
        return c === '3111101' || c === '3111201';
      })
    );
  const isRegularSal = !bill.salarySubType || bill.salarySubType === 'regular';

  const rowMonth =
    resolveAccountsBillMonth(bill) ||
    detectAccountsMonthFromDate(bill.withdrawDate || bill.tokenDate || bill.voucherDate || '') ||
    '';
  const explicitSalMonth =
    normalizeAccountsMonthName(bill.salaryMonth) || normalizeAccountsMonthName(bill.title);

  let supersededPrevMonth = '';
  const cashIso = toIsoDateStr(bill.withdrawDate || bill.tokenDate || bill.voucherDate);
  if (isRegularSal && hasBasicPay && !explicitSalMonth && /^\d{4}-\d{2}-\d{2}$/.test(cashIso)) {
    const dayNum = Number(cashIso.slice(8, 10));
    const rowIdx = ACCOUNTS_MONTHS.indexOf(rowMonth as (typeof ACCOUNTS_MONTHS)[number]);
    if (dayNum >= 1 && dayNum <= 10 && rowIdx > 0) {
      supersededPrevMonth = ACCOUNTS_MONTHS[rowIdx - 1];
    }
  }
  const effectiveSalMonth = explicitSalMonth || supersededPrevMonth || rowMonth;

  const effectivePm = getEffectivePayMasterForFy(accounts, fyKey);
  const fySalaryDirect = accounts.salary.filter((s) => normalizeFyKey(s.fy) === fyKey);
  const fySalary = fySalaryDirect.length > 0 ? fySalaryDirect : accounts.salary;
  const oldBasicMap = parseOldBasicMapFromNotes(accounts.notes, fyKey);

  const activeRoster = isOldBasicSalaryMonth(effectiveSalMonth)
    ? buildPreOctSalaryRoster(effectivePm, fySalary, oldBasicMap)
    : buildSalaryEmployeeRoster(effectivePm, fySalary);

  const findRosterForEntry = (empId?: string, name?: string) => {
    if (empId) {
      const byId = activeRoster.find((r) => r.empId === empId);
      if (byId) return byId;
    }
    return activeRoster.find((r) => sameSalaryPersonName(r.name, name));
  };

  if (explicitEntries.length > 0) {
    const matchedRosters = explicitEntries.map((e) => findRosterForEntry(e.empId, e.name));
    const matchedPmDeds = matchedRosters.map((r) => ({
      matched: Boolean(r),
      ded: r ? Math.max(0, k2(accNum(r.deduction))) : 0,
    }));
    const corruption = detectSalaryEntriesCorruption({
      bill,
      entries: explicitEntries,
      matchedPmDeds,
      resolvedBreakdown,
    });

    const entryRosterList: SalaryRosterEmployee[] = explicitEntries.map((e, idx) => {
      const m = matchedRosters[idx];
      return (
        m || {
          empId: e.empId,
          name: e.name,
          desig: e.desig,
          codeWeights: new Map(),
          basicWeight: Math.max(1, accNum(e.gross)),
          totalWeight: Math.max(1, accNum(e.gross)),
          deduction: 0,
        }
      );
    });

    const distByRoster = distributeSalaryCodesAcrossRoster({
      roster: entryRosterList,
      codeItems,
      totalGrossOverride: totals.g,
      ded: totals.d,
      useRosterDedWhenZero: isRegularSal && hasBasicPay,
    });

    // Preserve clean user entries 100% verbatim; ONLY repair corrupted fields!
    const sumExplicitDeds = k2(
      explicitEntries.reduce((s, e) => s + Math.max(0, k2(accNum(e.ded))), 0)
    );
    const hasExplicitZeroBillStamp =
      bill.stampDeduction !== undefined && accNum(bill.stampDeduction) === 0;
    const allEmpStampMissing = explicitEntries.every((e) => e.stamp === undefined);
    const billLevelStampShares =
      allEmpStampMissing &&
      bill.stampDeduction !== undefined &&
      !hasExplicitZeroBillStamp &&
      !(explicitEntries.length > 1 && accNum(bill.stampDeduction) === 10)
        ? splitAmountByWeights(
            Math.max(0, accNum(bill.stampDeduction)),
            explicitEntries.map((e) => Math.max(0, accNum(e.gross)))
          )
        : [];

    const hasAnyMatchedPmDed = matchedPmDeds.some((m) => m.matched && m.ded > 0);
    const repairedEntries: AccountsSalaryEmployeeEntry[] = explicitEntries.map((e, idx) => {
      const dist = distByRoster[idx];
      const matched = matchedRosters[idx];
      const pmDed = isRegularSal && matched ? Math.max(0, k2(accNum(matched.deduction))) : 0;

      // Gross: keep saved gross verbatim unless grossCorrupted and dist provides clean integer breakdown
      const useDistGross =
        corruption.grossCorrupted && dist && dist.gross > 0 && activeRoster.length > 0;
      const gVal = useDistGross ? dist.gross : k2(accNum(e.gross));

      const rawItems =
        !useDistGross && e.items && e.items.length > 0
          ? e.items
              .filter((it) => accNum(it.amt) > 0)
              .map((it) => ({
                code: bnToEnDigits(it.code || '').trim(),
                name: it.name,
                amt: k2(accNum(it.amt)),
              }))
          : dist?.items || [];

      const rawItemsSum = k2(rawItems.reduce((s, it) => s + accNum(it.amt), 0));
      const finalItems =
        rawItems.length > 0 && rawItemsSum > 0 && Math.abs(rawItemsSum - gVal) > 0.009
          ? (() => {
              const scaled = splitAmountByWeights(
                gVal,
                rawItems.map((it) => accNum(it.amt))
              );
              return rawItems.map((it, itIdx) => ({
                ...it,
                amt: scaled[itIdx] ?? accNum(it.amt),
              }));
            })()
          : rawItems.length > 0
            ? rawItems
            : codeItems.length > 0 && gVal > 0
              ? [{ code: codeItems[0].code, name: codeItems[0].name, amt: gVal }]
              : undefined;

      // Ded: keep saved ded verbatim unless dedCorrupted OR (all saved deds are 0 while bill has totals.d > 0)
      const savedDed = Math.max(0, k2(accNum(e.ded)));
      let dVal = savedDed;
      if (corruption.dedCorrupted) {
        if (hasAnyMatchedPmDed && matched) {
          dVal = Math.min(gVal, pmDed);
        } else if (pmDed > 0) {
          dVal = Math.min(gVal, pmDed);
        } else if (dist && dist.ded > 0) {
          dVal = Math.min(gVal, dist.ded);
        }
      } else if (sumExplicitDeds === 0 && totals.d > 0) {
        dVal = pmDed > 0 ? Math.min(gVal, pmDed) : dist ? Math.min(gVal, dist.ded) : 0;
      }

      const rawEmpStamp =
        e.stamp !== undefined
          ? Math.max(0, k2(accNum(e.stamp)))
          : hasExplicitZeroBillStamp
            ? 0
            : billLevelStampShares[idx] !== undefined
              ? billLevelStampShares[idx]
              : 0;
      const stampVal = Math.min(Math.max(0, k2(gVal - dVal)), rawEmpStamp);
      const netVal = Math.max(0, k2(gVal - dVal - stampVal));

      return {
        ...(e.empId || matched?.empId ? { empId: e.empId || matched?.empId } : {}),
        name: e.name,
        ...(e.desig || matched?.desig ? { desig: e.desig || matched?.desig } : {}),
        gross: gVal,
        ded: dVal,
        stamp: stampVal,
        net: netVal,
        ...(e.dedNote?.trim() ? { dedNote: e.dedNote.trim() } : {}),
        ...(finalItems && finalItems.length > 0 ? { items: finalItems } : {}),
      };
    });

    return {
      entries: repairedEntries,
      wasRepaired: corruption.dedCorrupted || corruption.grossCorrupted,
      repairedReason: corruption.reason,
      effectiveSalMonth,
      hasBasicPay,
    };
  }

  // No explicit salaryEmployeeEntries: reconstruct cleanly code-by-code from roster
  if (activeRoster.length === 0) {
    return {
      entries: [],
      wasRepaired: false,
      effectiveSalMonth,
      hasBasicPay,
    };
  }

  const firstCode = codeItems[0]?.code || cleanCode || '';
  const selectedRoster = selectSalaryRosterForBill({
    gross: totals.g,
    empNamesHint: bill.salaryEmployeeNames,
    payeeHint: bill.payee,
    code: firstCode,
    roster: activeRoster,
  });

  const resolvedOfficers = distributeSalaryCodesAcrossRoster({
    roster: selectedRoster,
    codeItems,
    totalGrossOverride: totals.g,
    ded: totals.d,
    rawStamp:
      bill.stampDeduction !== undefined ? accNum(bill.stampDeduction) : undefined,
    useRosterDedWhenZero: isRegularSal && hasBasicPay,
  });

  const reconstructedEntries: AccountsSalaryEmployeeEntry[] = resolvedOfficers.map((o) => ({
    ...(o.empId ? { empId: o.empId } : {}),
    name: o.name,
    ...(o.desig ? { desig: o.desig } : {}),
    gross: o.gross,
    ded: o.ded,
    stamp: o.stamp,
    net: o.net,
    ...(o.dedNote ? { dedNote: o.dedNote } : {}),
    ...(o.items && o.items.length > 0 ? { items: o.items } : {}),
  }));

  return {
    entries: reconstructedEntries,
    wasRepaired: reconstructedEntries.length > 0,
    repairedReason: reconstructedEntries.length > 0 ? 'missing_entries' : undefined,
    effectiveSalMonth,
    hasBasicPay,
  };
}

/**
 * Safely repairs ONLY corrupted or missing salaryEmployeeEntries on salary bills
 * without ever modifying clean user-submitted bills or economic code totals.
 */
export function repairCorruptedSalaryBillsInBundle(
  bundle: AccountsDataBundle
): { bundle: AccountsDataBundle; repairedCount: number } {
  if (bundle.payMaster.length === 0 && bundle.salary.length === 0) {
    return { bundle, repairedCount: 0 };
  }
  let repairedCount = 0;

  const nextBills = bundle.bills.map((b) => {
    if (!isSalaryBillRecord(b) || b.entriesLocked === true) return b;
    const isRegularSal = !b.salarySubType || b.salarySubType === 'regular';
    const hasExistingEntries = Array.isArray(b.salaryEmployeeEntries) && b.salaryEmployeeEntries.length > 0;

    const resolved = resolveAuthoritativeSalaryEntries({
      bill: b,
      accounts: bundle,
      fallbackFy: b.fy || bundle.settings.fy,
    });

    if (resolved.entries.length === 0) return b;

    if (hasExistingEntries) {
      if (!resolved.wasRepaired) return b;
      const sumRestoredDed = k2(resolved.entries.reduce((s, e) => s + accNum(e.ded), 0));
      const nextDeds =
        resolved.repairedReason === 'proportional_ratio_ded' ||
        resolved.repairedReason === 'uniform_equal_ded'
          ? sumRestoredDed > 0
            ? [
                {
                  code: '',
                  name: 'বেতন বিল হতে কর্মকর্তা/কর্মচারীভিত্তিক কর্তন (ডিডাক্ট)',
                  amt: sumRestoredDed,
                  manual: true,
                },
              ]
            : []
          : b.deds;
      repairedCount += 1;
      return {
        ...b,
        deds: nextDeds,
        salaryEmployeeNames: resolved.entries.map((e) => e.name),
        salaryEmployeeEntries: resolved.entries,
      };
    }

    // Reconstruct missing salaryEmployeeEntries ONLY if the bill is withdrawn or has bill-level ded / payMaster ded
    const sumRestoredDed = k2(resolved.entries.reduce((s, e) => s + accNum(e.ded), 0));
    const sumBillDed = k2((b.deds || []).reduce((s, d) => s + accNum(d.amt), 0));
    if (!b.withdrawn && !isRegularSal && sumBillDed === 0) {
      return b;
    }
    const nextDeds =
      sumRestoredDed > 0 && (sumBillDed === 0 || Math.abs(sumBillDed - sumRestoredDed) > 0.05)
        ? [
            {
              code: '',
              name: 'বেতন বিল হতে কর্মকর্তা/কর্মচারীভিত্তিক কর্তন (ডিডাক্ট)',
              amt: sumRestoredDed,
              manual: true,
            },
          ]
        : b.deds;

    repairedCount += 1;
    return {
      ...b,
      deds: nextDeds,
      salaryEmployeeNames: resolved.entries.map((e) => e.name),
      salaryEmployeeEntries: resolved.entries,
    };
  });

  if (repairedCount === 0) {
    return { bundle, repairedCount: 0 };
  }
  return {
    bundle: {
      ...bundle,
      bills: nextBills,
    },
    repairedCount,
  };
}
