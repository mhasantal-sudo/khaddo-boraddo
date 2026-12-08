import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  Edit3,
  Landmark,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Stamp,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AccountsBill,
  AccountsBillDeduction,
  AccountsBillItem,
  AccountsPayMasterItem,
  AccountsSalaryEmployeeEntry,
  AllocationDatabase,
} from '../types/allocation';
import {
  ACCOUNTS_MONTHS,
  SAL_CODES,
  accNum,
  calcBillTotals,
  currentMxMonth,
  detectAccountsMonthFromDate,
  ensureAccountsData,
  formatEditableMoneyStr,
  formatInrZeroBn,
  isSalaryBillRecord,
  k2,
  resolveAccountsBillMonth,
  resolveBillSalaryBreakdown,
} from '../shared/accountsEngine';
import {
  bnToEnDigits,
  normalizeAccountsDateStr,
  toBnDigits,
  toHtmlDateInputValue,
  triggerDatePicker,
} from '../shared/bnUtils';
import {
  resolveAuthoritativeSalaryEntries,
  splitAmountByWeights,
} from '../shared/salaryBillDistribution';

type ActionResult = { ok: boolean; billId?: string; message?: string; error?: string };

interface AccountsBillWithdrawalViewProps {
  db: AllocationDatabase;
  fy: string;
  onSaveBill: (bill: Omit<AccountsBill, 'id' | 'createdAt'> & { id?: string }) => ActionResult;
  onDeleteBill?: (billId: string) => ActionResult;
  onNotify?: (ok: boolean, text: string) => void;
}

export const AccountsBillWithdrawalView: React.FC<AccountsBillWithdrawalViewProps> = ({
  db,
  fy,
  onSaveBill,
  onDeleteBill,
  onNotify,
}) => {
  const accounts = useMemo(
    () => ensureAccountsData(db.accounts, db.officer),
    [db.accounts, db.officer]
  );
  const normFy = bnToEnDigits(fy).trim();

  const sectorNameByCode = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of accounts.sectors) {
      m.set(bnToEnDigits(s.code).trim(), s.name);
    }
    return m;
  }, [accounts.sectors]);

  const [listMode, setListMode] = useState<'pending' | 'withdrawn'>('pending');
  const [searchTerm, setSearchTerm] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [activeBill, setActiveBill] = useState<AccountsBill | null>(null);
  const [withdrawDate, setWithdrawDate] = useState('');
  const [token, setToken] = useState('');
  const [tokenDate, setTokenDate] = useState('');
  const [withdrawMonth, setWithdrawMonth] = useState<string>(() => currentMxMonth());
  const [stampDeductionStr, setStampDeductionStr] = useState('10');
  const [formError, setFormError] = useState<string | null>(null);

  // Editable bill core details & amounts (both pending & withdrawn bills)
  const [showAmountEditor, setShowAmountEditor] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editVoucher, setEditVoucher] = useState('');
  const [editVoucherDate, setEditVoucherDate] = useState('');
  const [editPayee, setEditPayee] = useState('');
  const [editSalaryRows, setEditSalaryRows] = useState<
    Array<{ code: string; name: string; amtStr: string }>
  >([]);
  const [editItems, setEditItems] = useState<Array<{ desc: string; amtStr: string; qtyStr: string; unit: string }>>([]);
  const [editDeds, setEditDeds] = useState<
    Array<{ code: string; name: string; amtStr: string; manual?: boolean }>
  >([]);
  const [editEmpEntries, setEditEmpEntries] = useState<
    Array<{
      empId?: string;
      name: string;
      desig?: string;
      grossStr: string;
      dedStr: string;
      stampStr: string;
      dedNote?: string;
    }>
  >([]);
  const [preservedItemsByEmpKey, setPreservedItemsByEmpKey] = useState<
    Record<string, AccountsPayMasterItem[]>
  >({});
  const [empRestoredNotice, setEmpRestoredNotice] = useState<string | null>(null);

  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const fyBillsLatestFirst = useMemo(() => {
    return accounts.bills
      .map((b, idx) => ({ b, idx }))
      .filter(({ b }) => bnToEnDigits(b.fy).trim() === normFy)
      .sort((a, b) => {
        const ca = String(a.b.createdAt || '');
        const cb = String(b.b.createdAt || '');
        if (ca && cb && ca !== cb) return ca < cb ? 1 : -1;
        return b.idx - a.idx;
      })
      .map(({ b }) => b);
  }, [accounts.bills, normFy]);

  const pendingBills = useMemo(
    () => fyBillsLatestFirst.filter((b) => !b.withdrawn),
    [fyBillsLatestFirst]
  );

  const withdrawnBills = useMemo(
    () => fyBillsLatestFirst.filter((b) => Boolean(b.withdrawn)),
    [fyBillsLatestFirst]
  );

  const visibleBills = useMemo(() => {
    const base = listMode === 'pending' ? pendingBills : withdrawnBills;
    const q = searchTerm.trim().toLowerCase();
    if (!q) return base;
    const qEn = bnToEnDigits(q);
    return base.filter((b) => {
      const code = bnToEnDigits(b.code || '').trim();
      const sName = (sectorNameByCode.get(code) || b.title || '').toLowerCase();
      const breakdownMatch = resolveBillSalaryBreakdown(b, accounts.sectors).some(
        (sb) =>
          bnToEnDigits(sb.code).includes(qEn) ||
          toBnDigits(sb.code).includes(q) ||
          sb.name.toLowerCase().includes(q)
      );
      const empMatch = (b.salaryEmployeeNames || []).some((n) => n.toLowerCase().includes(q));
      return (
        code.toLowerCase().includes(qEn) ||
        toBnDigits(code).includes(q) ||
        sName.includes(q) ||
        String(b.title || '').toLowerCase().includes(q) ||
        String(b.voucher || '').toLowerCase().includes(q) ||
        String(b.payee || '').toLowerCase().includes(q) ||
        String(b.token || '').toLowerCase().includes(q) ||
        breakdownMatch ||
        empMatch
      );
    });
  }, [listMode, pendingBills, withdrawnBills, searchTerm, sectorNameByCode]);

  const openBillForWithdraw = (b: AccountsBill) => {
    const initWithdrawDate = normalizeAccountsDateStr(b.withdrawDate || b.tokenDate || '');
    const detected = resolveAccountsBillMonth(b);
    setActiveBill(b);
    setFormError(null);
    setEmpRestoredNotice(null);
    setPreservedItemsByEmpKey({});
    setConfirmDeleteId(null);
    setWithdrawDate(initWithdrawDate);
    setToken(b.token || '');
    setTokenDate(normalizeAccountsDateStr(b.tokenDate) || initWithdrawDate);
    setWithdrawMonth(b.withdrawMonth || detected || currentMxMonth());

    // Hydrate editable fields
    setEditTitle(b.title || '');
    setEditVoucher(b.voucher || '');
    setEditVoucherDate(normalizeAccountsDateStr(b.voucherDate));
    setEditPayee(b.payee || '');

    let defaultStampSum = 10;
    const isSalBill = isSalaryBillRecord(b);
    if (isSalBill) {
      const resolvedBreakdown = resolveBillSalaryBreakdown(b, accounts.sectors);
      const existingByCode = new Map<string, AccountsPayMasterItem>();
      for (const sb of resolvedBreakdown) {
        const clean = bnToEnDigits(sb.code || '').trim();
        if (clean) existingByCode.set(clean, { ...sb, code: clean });
      }
      const rows: Array<{ code: string; name: string; amtStr: string }> = [];
      const seen = new Set<string>();
      for (const [sc, sName] of SAL_CODES) {
        const found = existingByCode.get(sc);
        if (found) {
          rows.push({ code: sc, name: found.name || sName, amtStr: formatEditableMoneyStr(found.amt) });
          seen.add(sc);
        }
      }
      for (const sb of resolvedBreakdown) {
        const clean = bnToEnDigits(sb.code || '').trim();
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          rows.push({
            code: clean,
            name: sb.name || sectorNameByCode.get(clean) || clean,
            amtStr: formatEditableMoneyStr(sb.amt),
          });
        }
      }
      if (rows.length === 0) {
        const fallbackCode = bnToEnDigits(b.code || '').trim();
        const fallbackGross =
          k2((b.items || []).reduce((s, it) => s + accNum(it.amt), 0)) ||
          k2((b.salaryEmployeeEntries || []).reduce((s, e) => s + accNum(e.gross), 0));
        if (fallbackCode && fallbackGross > 0) {
          rows.push({
            code: fallbackCode,
            name:
              SAL_CODES.find(([sc]) => sc === fallbackCode)?.[1] ||
              sectorNameByCode.get(fallbackCode) ||
              fallbackCode,
            amtStr: formatEditableMoneyStr(fallbackGross),
          });
        }
      }
      setEditSalaryRows(rows);
      setEditItems([]);

      const resolved = resolveAuthoritativeSalaryEntries({
        bill: b,
        accounts,
        fallbackFy: normFy,
      });

      const itemsMap: Record<string, AccountsPayMasterItem[]> = {};
      const hydratedEmps = resolved.entries.map((e) => {
        if (e.items && e.items.length > 0) {
          if (e.empId) itemsMap[e.empId] = e.items;
          itemsMap[e.name.trim()] = e.items;
        }
        return {
          empId: e.empId,
          name: e.name,
          desig: e.desig,
          grossStr: accNum(e.gross) > 0 ? formatEditableMoneyStr(e.gross) : '0',
          dedStr: accNum(e.ded) > 0 ? formatEditableMoneyStr(e.ded) : '',
          stampStr: accNum(e.stamp) > 0 ? formatEditableMoneyStr(e.stamp) : '0',
          dedNote: e.dedNote || '',
        };
      });

      setPreservedItemsByEmpKey(itemsMap);
      setEditEmpEntries(hydratedEmps);

      const hasZeroPmFallback =
        resolved.entries.length > 1 &&
        resolved.entries.filter((e) => Math.abs(e.ded - Math.round(e.ded)) >= 0.009).length >= 2;
      if (resolved.wasRepaired) {
        setEmpRestoredNotice(
          hasZeroPmFallback
            ? 'বেতন মাস্টারে সবার কর্তন ০ থাকায় এই বিলের মোট কর্তন অনুপাতে ভাগ হয়েছে; নিচে প্রতিটি কর্মচারীর সঠিক কর্তন লিখে সেভ করলে তা স্থায়ীভাবে লক থাকবে।'
            : 'বেতন মাস্টার ও অর্থনৈতিক কোড অনুযায়ী কর্মকর্তা/কর্মচারীদের সঠিক মূল বেতন ও কর্তন পুনরুদ্ধার করা হয়েছে।'
        );
      }

      let defaultDedSum = 0;
      if (hydratedEmps.length > 0) {
        defaultStampSum = k2(
          hydratedEmps.reduce((s, e) => s + Math.max(0, accNum(e.stampStr)), 0)
        );
        defaultDedSum = k2(
          hydratedEmps.reduce((s, e) => s + Math.max(0, accNum(e.dedStr)), 0)
        );
      }
      setStampDeductionStr(
        b.stampDeduction !== undefined
          ? accNum(b.stampDeduction) > 0
            ? formatEditableMoneyStr(b.stampDeduction)
            : '0'
          : defaultStampSum > 0
            ? formatEditableMoneyStr(defaultStampSum)
            : '0'
      );
      const rawBillDeds = (b.deds || []).map((d) => ({
        code: d.code || '',
        name: d.name || '',
        amtStr: accNum(d.amt) > 0 ? formatEditableMoneyStr(d.amt) : '0',
        manual: d.manual,
      }));
      const rawBillDedSum = k2(rawBillDeds.reduce((s, d) => s + Math.max(0, accNum(d.amtStr)), 0));
      if (
        hydratedEmps.length > 0 &&
        defaultDedSum > 0 &&
        (rawBillDeds.length === 0 || Math.abs(defaultDedSum - rawBillDedSum) > 0.05)
      ) {
        setEditDeds([
          {
            code: '',
            name: 'বেতন বিল হতে কর্মকর্তা/কর্মচারীভিত্তিক কর্তন (ডিডাক্ট)',
            amtStr: formatEditableMoneyStr(defaultDedSum),
            manual: true,
          },
        ]);
      } else if (hydratedEmps.length > 0 && defaultDedSum === 0 && resolved.wasRepaired) {
        setEditDeds([]);
      } else {
        setEditDeds(rawBillDeds);
      }
      setShowAmountEditor(Boolean(b.withdrawn));
      return;
    } else {
      setEditSalaryRows([]);
      setEditEmpEntries([]);
      const items = (b.items && b.items.length > 0 ? b.items : [{ desc: '', amt: 0 }]).map(
        (it) => {
          const q = accNum(it.qty);
          return {
            desc: it.desc || '',
            amtStr: accNum(it.amt) > 0 ? formatEditableMoneyStr(it.amt) : '0',
            qtyStr: q > 0 ? (Number.isInteger(q) ? String(q) : String(Math.round(q * 100) / 100)) : '',
            unit: String(it.unit || ''),
          };
        }
      );
      setEditItems(items);
    }

    setStampDeductionStr(
      b.stampDeduction !== undefined
        ? accNum(b.stampDeduction) > 0
          ? formatEditableMoneyStr(b.stampDeduction)
          : '0'
        : defaultStampSum > 0
          ? formatEditableMoneyStr(defaultStampSum)
          : '0'
    );

    setEditDeds(
      (b.deds || []).map((d) => ({
        code: d.code || '',
        name: d.name || '',
        amtStr: accNum(d.amt) > 0 ? formatEditableMoneyStr(d.amt) : '0',
        manual: d.manual,
      }))
    );
    setShowAmountEditor(Boolean(b.withdrawn));
  };

  const handleWithdrawDateChange = (val: string) => {
    const norm = normalizeAccountsDateStr(val);
    const prevDate = withdrawDate;
    setWithdrawDate(norm);
    if (!tokenDate || tokenDate === prevDate) {
      setTokenDate(norm);
    }
    const detected = detectAccountsMonthFromDate(norm);
    if (detected) {
      setWithdrawMonth(detected);
    }
  };

  const syncEmpTotalsToBill = (
    nextEmps: typeof editEmpEntries
  ) => {
    const totalStamp = k2(
      nextEmps.reduce((s, emp) => s + Math.max(0, accNum(emp.stampStr)), 0)
    );
    const totalEmpDed = k2(
      nextEmps.reduce((s, emp) => s + Math.max(0, accNum(emp.dedStr)), 0)
    );
    setStampDeductionStr(totalStamp > 0 ? formatEditableMoneyStr(totalStamp) : '0');
    setEditDeds(() =>
      totalEmpDed > 0
        ? [
            {
              code: '',
              name: 'বেতন বিল হতে কর্মকর্তা/কর্মচারীভিত্তিক কর্তন (ডিডাক্ট)',
              amtStr: formatEditableMoneyStr(totalEmpDed),
              manual: true,
            },
          ]
        : []
    );
  };

  const handleEmpGrossChange = (idx: number, val: string) => {
    setFormError(null);
    const prevTotal = k2(
      editEmpEntries.reduce((s, row) => s + Math.max(0, accNum(row.grossStr)), 0)
    );
    const nextEmps = editEmpEntries.map((row, i) =>
      i === idx ? { ...row, grossStr: val } : row
    );
    const nextTotal = k2(
      nextEmps.reduce((s, row) => s + Math.max(0, accNum(row.grossStr)), 0)
    );
    const delta = k2(nextTotal - prevTotal);
    setEditEmpEntries(nextEmps);
    if (Math.abs(delta) > 0.001) {
      setEditSalaryRows((prevRows) => {
        if (prevRows.length === 0) {
          if (nextTotal <= 0) return prevRows;
          const fallbackCode =
            activeBill?.salarySubType === 'festival'
              ? '3111325'
              : activeBill?.salarySubType === 'nababarsha'
                ? '3111335'
                : bnToEnDigits(activeBill?.code || '').trim();
          if (!fallbackCode) return prevRows;
          const fallbackName =
            SAL_CODES.find(([sc]) => sc === fallbackCode)?.[1] ||
            sectorNameByCode.get(fallbackCode) ||
            fallbackCode;
          return [{ code: fallbackCode, name: fallbackName, amtStr: formatEditableMoneyStr(nextTotal) }];
        }
        const targetIdx = (() => {
          const basicIdx = prevRows.findIndex(
            (r) => r.code === '3111101' || r.code === '3111201'
          );
          return basicIdx >= 0 ? basicIdx : 0;
        })();
        return prevRows.map((r, rIdx) => {
          if (rIdx !== targetIdx) return r;
          const updated = Math.max(0, k2(accNum(r.amtStr) + delta));
          return { ...r, amtStr: updated > 0 ? formatEditableMoneyStr(updated) : '0' };
        });
      });
    }
  };

  const liveDraftTotals = useMemo(() => {
    if (!activeBill) {
      return { gross: 0, ded: 0, payable: 0, stamp: 0, netCashBook: 0 };
    }
    const dedsSum = k2(editDeds.reduce((s, d) => s + Math.max(0, accNum(d.amtStr)), 0));
    let gross = 0;
    if (isSalaryBillRecord(activeBill)) {
      gross = k2(editSalaryRows.reduce((s, r) => s + Math.max(0, accNum(r.amtStr)), 0));
    } else {
      gross = k2(editItems.reduce((s, it) => s + Math.max(0, accNum(it.amtStr)), 0));
    }
    const payable = k2(Math.max(0, gross - dedsSum));
    const stamp = Math.max(0, k2(accNum(stampDeductionStr)));
    const netCashBook = Math.max(0, k2(payable - stamp));
    return { gross, ded: dedsSum, payable, stamp, netCashBook };
  }, [activeBill, editSalaryRows, editItems, editDeds, stampDeductionStr]);

  const buildUpdatedBillPayload = (): Omit<AccountsBill, 'id' | 'createdAt'> & {
    id?: string;
    createdAt?: string;
  } => {
    if (!activeBill) {
      throw new Error('No active bill');
    }
    const cleanDeds: AccountsBillDeduction[] = editDeds
      .map((d) => ({
        code: bnToEnDigits(d.code || '').trim(),
        name: d.name.trim(),
        amt: k2(Math.max(0, accNum(d.amtStr))),
        manual: d.manual,
      }))
      .filter((d) => d.name || d.amt > 0);

    if (isSalaryBillRecord(activeBill)) {
      const cleanBreakdown: AccountsPayMasterItem[] = editSalaryRows
        .map((r) => ({
          code: bnToEnDigits(r.code).trim(),
          name: r.name.trim() || sectorNameByCode.get(bnToEnDigits(r.code).trim()) || r.code,
          amt: k2(Math.max(0, accNum(r.amtStr))),
        }))
        .filter((r) => r.code && r.amt > 0);

      const cleanItems: AccountsBillItem[] =
        cleanBreakdown.length > 0
          ? cleanBreakdown.map((sb) => ({
              desc: `${toBnDigits(sb.code)} — ${sb.name}`,
              amt: sb.amt,
            }))
          : [{ desc: editTitle.trim() || 'বেতন-ভাতাদি বিল', amt: 0 }];

      const prevEntries = activeBill.salaryEmployeeEntries || [];
      const cleanEmpEntries: AccountsSalaryEmployeeEntry[] | undefined =
        editEmpEntries.length > 0
          ? editEmpEntries
              .map((emp) => {
                const gross = Math.max(0, k2(accNum(emp.grossStr)));
                const ded = Math.max(0, k2(accNum(emp.dedStr)));
                const stamp = Math.max(0, k2(accNum(emp.stampStr)));
                const net = Math.max(0, k2(gross - ded - stamp));
                const matchedPrev = prevEntries.find(
                  (pe) =>
                    (emp.empId && pe.empId === emp.empId) ||
                    pe.name.trim() === emp.name.trim()
                );
                const sourceItems =
                  (emp.empId && preservedItemsByEmpKey[emp.empId]) ||
                  preservedItemsByEmpKey[emp.name.trim()] ||
                  matchedPrev?.items;
                return {
                  ...(emp.empId ? { empId: emp.empId } : {}),
                  name: emp.name.trim(),
                  ...(emp.desig ? { desig: emp.desig } : {}),
                  gross,
                  ded,
                  stamp,
                  net,
                  ...(emp.dedNote?.trim() ? { dedNote: emp.dedNote.trim() } : {}),
                  ...(sourceItems && sourceItems.length > 0
                    ? {
                        items: (() => {
                          if (activeBill.salarySubType === 'festival') {
                            return [{ code: '3111325', name: 'উৎসব ভাতা', amt: gross }];
                          }
                          if (activeBill.salarySubType === 'nababarsha') {
                            return [{ code: '3111335', name: 'বাংলা নববর্ষ ভাতা', amt: gross }];
                          }
                          const prevSum = k2(
                            sourceItems.reduce((s, it) => s + accNum(it.amt), 0)
                          );
                          if (prevSum > 0 && Math.abs(prevSum - gross) > 0.01) {
                            const scaled = splitAmountByWeights(
                              gross,
                              sourceItems.map((it) => accNum(it.amt))
                            );
                            return sourceItems.map((it, idx) => ({
                              ...it,
                              amt: scaled[idx] ?? accNum(it.amt),
                            }));
                          }
                          return sourceItems;
                        })(),
                      }
                    : {}),
                };
              })
              .filter((e) => e.name)
          : activeBill.salaryEmployeeEntries;

      return {
        ...activeBill,
        billKind: 'salary',
        code: cleanBreakdown.length === 1 ? cleanBreakdown[0].code : '',
        title: editTitle.trim() || activeBill.title,
        voucher: editVoucher.trim(),
        voucherDate: editVoucherDate.trim(),
        payee: editPayee.trim(),
        items: cleanItems,
        deds: cleanDeds,
        salaryBreakdown: cleanBreakdown,
        ...(cleanEmpEntries && cleanEmpEntries.length > 0
          ? {
              salaryEmployeeNames: cleanEmpEntries.map((e) => e.name),
              salaryEmployeeEntries: cleanEmpEntries,
              entriesLocked: true,
            }
          : {}),
      };
    }

    const cleanItems: AccountsBillItem[] = editItems.map((it) => {
      const q = accNum(it.qtyStr);
      const cleanUnit = it.unit.trim();
      return {
        desc: it.desc.trim(),
        amt: k2(Math.max(0, accNum(it.amtStr))),
        ...(q > 0 ? { qty: k2(q) } : {}),
        ...(cleanUnit ? { unit: cleanUnit } : {}),
      };
    });

    return {
      ...activeBill,
      title: editTitle.trim() || activeBill.title,
      voucher: editVoucher.trim(),
      voucherDate: editVoucherDate.trim(),
      payee: editPayee.trim(),
      items: cleanItems.length > 0 ? cleanItems : [{ desc: '', amt: 0 }],
      deds: cleanDeds,
    };
  };

  const handleSaveWithdrawal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeBill) return;
    setFormError(null);
    if (!activeBill.withdrawn && !withdrawDate.trim() && !tokenDate.trim()) {
      const msg = 'বিল উত্তোলনের তারিখ অথবা টোকেন তারিখ লিখুন।';
      setFormError(msg);
      onNotify?.(false, msg);
      return;
    }
    if (liveDraftTotals.gross <= 0) {
      const msg = 'বিলের মোট টাকার পরিমাণ ০-এর বেশি হতে হবে।';
      setFormError(msg);
      onNotify?.(false, msg);
      return;
    }
    const finalDate =
      withdrawDate.trim() ||
      tokenDate.trim() ||
      (activeBill.withdrawn ? activeBill.voucherDate || '' : '');
    const finalMonth =
      withdrawMonth ||
      detectAccountsMonthFromDate(finalDate) ||
      currentMxMonth();

    const basePayload = buildUpdatedBillPayload();
    const res = onSaveBill({
      ...basePayload,
      withdrawn: true,
      withdrawDate: finalDate,
      token: token.trim(),
      tokenDate: tokenDate.trim() || finalDate,
      withdrawMonth: finalMonth,
      stampDeduction: liveDraftTotals.stamp,
    });
    if (res.ok) {
      setActiveBill(null);
      setFormError(null);
    } else {
      setFormError(res.error || 'সেভ হয়নি।');
    }
    onNotify?.(
      res.ok,
      res.ok ? res.message || 'বিল উত্তোলন সেভ হয়েছে।' : res.error || 'সেভ হয়নি।'
    );
  };

  const handleSavePendingEditsOnly = () => {
    if (!activeBill) return;
    setFormError(null);
    if (liveDraftTotals.gross <= 0) {
      const msg = 'বিলের মোট টাকার পরিমাণ ০-এর বেশি হতে হবে।';
      setFormError(msg);
      onNotify?.(false, msg);
      return;
    }
    const basePayload = buildUpdatedBillPayload();
    const res = onSaveBill({
      ...basePayload,
      withdrawn: false,
      withdrawDate: '',
      withdrawMonth: '',
      stampDeduction: liveDraftTotals.stamp,
    });
    if (res.ok) {
      setActiveBill(null);
      setFormError(null);
    } else {
      setFormError(res.error || 'আপডেট হয়নি।');
    }
    onNotify?.(
      res.ok,
      res.ok ? 'বিলের তথ্য আপডেট করা হয়েছে।' : res.error || 'আপডেট হয়নি।'
    );
  };

  const handleRevertWithdrawal = () => {
    if (!activeBill) return;
    setFormError(null);
    const basePayload = buildUpdatedBillPayload();
    const res = onSaveBill({
      ...basePayload,
      withdrawn: false,
      withdrawDate: '',
      withdrawMonth: '',
      stampDeduction: liveDraftTotals.stamp,
    });
    if (res.ok) {
      setActiveBill(null);
      setFormError(null);
    } else {
      setFormError(res.error || 'বাতিল করা যায়নি।');
    }
    onNotify?.(
      res.ok,
      res.ok
        ? 'বিলটি অ-উত্তোলিত অবস্থায় ফেরত নেওয়া হয়েছে এবং মাসিক ব্যয় থেকে সমন্বয় হয়েছে।'
        : res.error || 'বাতিল করা যায়নি।'
    );
  };

  const handleDeleteBillConfirmed = (billId: string) => {
    if (!onDeleteBill) return;
    const res = onDeleteBill(billId);
    if (res.ok) {
      setConfirmDeleteId(null);
      if (activeBill?.id === billId) {
        setActiveBill(null);
      }
    }
    onNotify?.(
      res.ok,
      res.ok ? res.message || 'বিল মুছে ফেলা হয়েছে।' : res.error || 'মোছা যায়নি।'
    );
  };

  const handleAddSalaryCodeRow = (code: string) => {
    const clean = bnToEnDigits(code).trim();
    if (!clean) return;
    if (editSalaryRows.some((r) => bnToEnDigits(r.code).trim() === clean)) return;
    const foundName =
      SAL_CODES.find(([sc]) => sc === clean)?.[1] ||
      sectorNameByCode.get(clean) ||
      clean;
    setEditSalaryRows((prev) => [...prev, { code: clean, name: foundName, amtStr: '0' }]);
  };

  const availableExtraSalaryCodes = useMemo(() => {
    const existing = new Set(editSalaryRows.map((r) => bnToEnDigits(r.code).trim()));
    return SAL_CODES.filter(([c]) => !existing.has(c));
  }, [editSalaryRows]);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeStartRef.current || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    if (dx < 0 && listMode === 'pending') {
      setListMode('withdrawn');
    } else if (dx > 0 && listMode === 'withdrawn') {
      setListMode('pending');
    }
  };

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="space-y-4"
    >
      {/* Top Bar: Switch Pending vs Withdrawn + Search */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="inline-flex rounded-2xl border border-slate-200 bg-slate-100/80 p-1">
          <button
            type="button"
            onClick={() => setListMode('pending')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              listMode === 'pending'
                ? 'bg-[#E2136E] text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>সর্বশেষ অ-উত্তোলিত বিল ({toBnDigits(pendingBills.length)})</span>
          </button>

          <button
            type="button"
            onClick={() => setListMode('withdrawn')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              listMode === 'withdrawn'
                ? 'bg-emerald-700 text-white shadow-xs'
                : 'text-slate-700 hover:bg-white'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>ইতিপূর্বে উত্তোলনকৃত ({toBnDigits(withdrawnBills.length)})</span>
          </button>
        </div>

        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="খাত, ভাউচার, টোকেন বা প্রাপক..."
            className="w-full min-h-[38px] rounded-xl border border-slate-300 bg-white pl-9 pr-8 py-1.5 text-xs font-medium text-slate-900 outline-none focus:border-[#E2136E]"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="খোঁজা মুছুন"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Subtle mobile/touch swipe indicator */}
      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 px-1">
        <span className="inline-flex items-center gap-1">
          {listMode === 'pending' ? (
            <>
              <span>বামে স্লাইড করলে বা “ইতিপূর্বে উত্তোলনকৃত” বাটনে চাপলে উত্তোলিত বিল দেখাবে</span>
              <ArrowRight className="h-3 w-3 text-slate-400" />
            </>
          ) : (
            <>
              <ArrowLeft className="h-3 w-3 text-slate-400" />
              <span>ডানে স্লাইড করলে অপেক্ষমাণ সর্বশেষ বিলগুলো দেখাবে</span>
            </>
          )}
        </span>
        <span className="tabular-nums text-slate-600 font-bold">
          মোট {toBnDigits(visibleBills.length)}টি বিল
        </span>
      </div>

      {/* Active Bill Withdrawal & Full Edit Form */}
      {activeBill && (
        <form
          onSubmit={handleSaveWithdrawal}
          className="rounded-2xl border-2 border-[#E2136E]/40 bg-rose-50/40 p-4 space-y-3.5 text-xs shadow-xs"
        >
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-rose-200/80">
            <div>
              <div className="text-[11px] font-bold text-[#E2136E] flex items-center gap-1.5">
                <Landmark className="h-3.5 w-3.5" />
                <span>
                  {activeBill.withdrawn
                    ? 'উত্তোলিত বিলের তারিখ, টোকেন ও টাকার পরিমাণ এডিট করুন'
                    : 'বিল উত্তোলনের তথ্য এন্ট্রি করুন'}
                </span>
              </div>
              <h4 className="text-sm font-bold text-slate-900 mt-0.5 flex flex-wrap items-center gap-1.5">
                {isSalaryBillRecord(activeBill) ? (
                  <>
                    <Users className="h-4 w-4 text-[#E2136E] shrink-0" />
                    <span>{editTitle || activeBill.title || 'বেতন-ভাতাদি বিল'}</span>
                    {editSalaryRows.filter((r) => accNum(r.amtStr) > 0).length > 0 && (
                      <span className="text-[11px] font-bold text-[#E2136E]">
                        ({toBnDigits(editSalaryRows.filter((r) => accNum(r.amtStr) > 0).length)}টি খাত)
                      </span>
                    )}
                  </>
                ) : (
                  <span>
                    খাত {toBnDigits(activeBill.code)} —{' '}
                    {sectorNameByCode.get(bnToEnDigits(activeBill.code).trim()) ||
                      editTitle ||
                      activeBill.title}
                  </span>
                )}
              </h4>
              <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>
                  ভাউচার: <strong>{toBnDigits(editVoucher || '—')}</strong>
                  {editVoucherDate ? ` (তাং: ${toBnDigits(editVoucherDate)})` : ''}
                </span>
                {editPayee && <span>· প্রাপক: {editPayee}</span>}
                <span>
                  · মোট বিল:{' '}
                  <strong className="text-slate-900">
                    {formatInrZeroBn(liveDraftTotals.gross)}
                  </strong>
                </span>
                <span>
                  · প্রদেয়:{' '}
                  <strong className="text-[#E2136E]">
                    {formatInrZeroBn(liveDraftTotals.payable)}
                  </strong>
                </span>
                <span>
                  · স্ট্যাম্প:{' '}
                  <strong className="text-amber-800">
                    {formatInrZeroBn(liveDraftTotals.stamp)}
                  </strong>
                </span>
                <span>
                  · ক্যাশ বই নিট:{' '}
                  <strong className="text-emerald-800">
                    {formatInrZeroBn(liveDraftTotals.netCashBook)}
                  </strong>
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowAmountEditor((v) => !v)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  showAmountEditor
                    ? 'border-[#E2136E] bg-white text-[#E2136E]'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>
                  {showAmountEditor ? 'টাকা ও বিবরণ এডিট লুকান' : 'টাকার পরিমাণ ও তারিখ এডিট'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setActiveBill(null)}
                aria-label="বন্ধ করুন"
                className="rounded-lg border border-slate-300 bg-white p-1.5 text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Primary Withdrawal Inputs + Stamp Deduction */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">
                উত্তোলনের তারিখ * (ক্যাশ বুক সিরিয়াল)
              </label>
              <input
                type="date"
                value={toHtmlDateInputValue(withdrawDate)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => handleWithdrawDateChange(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-medium cursor-pointer"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                টোকেন নং
              </label>
              <input
                type="text"
                value={token}
                onChange={(e) => {
                  setFormError(null);
                  setToken(e.target.value);
                }}
                placeholder="টোকেন নং লিখুন"
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                টোকেন তারিখ
              </label>
              <input
                type="date"
                value={toHtmlDateInputValue(tokenDate)}
                onClick={(e) => triggerDatePicker(e.currentTarget)}
                onChange={(e) => setTokenDate(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-medium cursor-pointer"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                মাসিক প্রকৃত ব্যয়ের মাস
              </label>
              <select
                value={withdrawMonth}
                onChange={(e) => setWithdrawMonth(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-bold text-[#E2136E]"
              >
                {ACCOUNTS_MONTHS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-bold text-amber-900 mb-1 flex items-center gap-1">
                <Stamp className="h-3.5 w-3.5 text-amber-700" />
                <span>স্ট্যাম্প বাবত কর্তন (টাকা)</span>
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={stampDeductionStr}
                onChange={(e) => setStampDeductionStr(e.target.value)}
                placeholder="10"
                className="w-full min-h-[40px] rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-right font-bold text-amber-900 tabular-nums"
              />
            </div>
          </div>

          {/* Officer-Wise Net Salary, Deductions & 10-Taka Stamp Adjustment for Salary Bills */}
          {isSalaryBillRecord(activeBill) && editEmpEntries.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-white p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  কর্মকর্তা/কর্মচারী নামভিত্তিক নিট উত্তোলন ও ১০ টাকা স্ট্যাম্প সমন্বয়
                </span>
                <span className="text-[11px] font-bold text-emerald-800 tabular-nums">
                  মোট {toBnDigits(editEmpEntries.length)} জন · স্ট্যাম্প{' '}
                  {formatInrZeroBn(
                    editEmpEntries.reduce((s, e) => s + Math.max(0, accNum(e.stampStr)), 0)
                  )}
                </span>
              </div>
              {empRestoredNotice && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/90 px-2.5 py-1.5 text-[11px] font-semibold text-amber-950 flex items-start gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                  <span>{empRestoredNotice}</span>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-700">
                      <th className="py-1 px-2 text-left">নাম ও পদবী</th>
                      <th className="py-1 px-2 text-right">মোট বেতন</th>
                      <th className="py-1 px-2 text-right">ডিডাক্ট/কর্তন</th>
                      <th className="py-1 px-2 text-right">স্ট্যাম্প (১০৳)</th>
                      <th className="py-1 px-2 text-right">নিট উত্তোলন</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums">
                    {editEmpEntries.map((emp, idx) => {
                      const g = Math.max(0, k2(accNum(emp.grossStr)));
                      const d = Math.max(0, k2(accNum(emp.dedStr)));
                      const st = Math.max(0, k2(accNum(emp.stampStr)));
                      const n = Math.max(0, k2(g - d - st));
                      return (
                        <tr key={emp.empId || `${emp.name}-${idx}`}>
                          <td className="py-1 px-2">
                            <span className="font-bold text-slate-900">{emp.name}</span>
                            {emp.desig && (
                              <span className="text-slate-500 ml-1">({emp.desig})</span>
                            )}
                          </td>
                          <td className="py-1 px-2 text-right">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={emp.grossStr}
                              onChange={(e) => handleEmpGrossChange(idx, e.target.value)}
                              className="w-24 rounded border border-slate-300 px-1.5 py-0.5 text-right font-semibold"
                            />
                          </td>
                          <td className="py-1 px-2 text-right">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={emp.dedStr}
                              placeholder="০"
                              onChange={(e) => {
                                const next = editEmpEntries.map((row, i) =>
                                  i === idx ? { ...row, dedStr: e.target.value } : row
                                );
                                setEditEmpEntries(next);
                                syncEmpTotalsToBill(next);
                              }}
                              className="w-20 rounded border border-slate-300 px-1.5 py-0.5 text-right font-bold"
                            />
                          </td>
                          <td className="py-1 px-2 text-right">
                            <input
                              type="text"
                              inputMode="decimal"
                              value={emp.stampStr}
                              onChange={(e) => {
                                const next = editEmpEntries.map((row, i) =>
                                  i === idx ? { ...row, stampStr: e.target.value } : row
                                );
                                setEditEmpEntries(next);
                                syncEmpTotalsToBill(next);
                              }}
                              className="w-16 rounded border border-amber-300 bg-amber-50/40 px-1.5 py-0.5 text-right font-bold text-amber-900"
                            />
                          </td>
                          <td className="py-1 px-2 text-right font-extrabold text-emerald-800">
                            {formatInrZeroBn(n)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Expandable Full Amount & Bill Detail Editor */}
          {showAmountEditor && (
            <div className="rounded-xl border border-rose-200 bg-white p-3.5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    বিলের শিরোনাম / বিবরণ
                  </label>
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ভাউচার / বিল নং
                  </label>
                  <input
                    type="text"
                    value={editVoucher}
                    onChange={(e) => setEditVoucher(e.target.value)}
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1 font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ভাউচার / দাখিল তারিখ
                  </label>
                  <input
                    type="date"
                    value={toHtmlDateInputValue(editVoucherDate)}
                    onClick={(e) => triggerDatePicker(e.currentTarget)}
                    onChange={(e) => setEditVoucherDate(e.target.value)}
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 cursor-pointer"
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    প্রাপক / মন্তব্য
                  </label>
                  <input
                    type="text"
                    value={editPayee}
                    onChange={(e) => setEditPayee(e.target.value)}
                    className="w-full min-h-[36px] rounded-lg border border-slate-300 px-2.5 py-1"
                  />
                </div>
              </div>

              {isSalaryBillRecord(activeBill) ? (
                <div className="space-y-2 pt-1 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      খাতভিত্তিক বেতন-ভাতাদির টাকা পরিবর্তন করুন
                    </span>
                    {availableExtraSalaryCodes.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => handleAddSalaryCodeRow(e.target.value)}
                        className="rounded-lg border border-slate-300 bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700"
                      >
                        <option value="">+ খাত যোগ করুন...</option>
                        {availableExtraSalaryCodes.map(([c, n]) => (
                          <option key={c} value={c}>
                            {toBnDigits(c)} — {n}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {editSalaryRows.map((row, idx) => (
                      <div
                        key={row.code}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5"
                      >
                        <div className="min-w-0">
                          <div className="text-[10.5px] font-bold text-[#E2136E] tabular-nums">
                            {toBnDigits(row.code)}
                          </div>
                          <div className="text-[11px] font-bold text-slate-800 truncate">
                            {row.name}
                          </div>
                        </div>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={row.amtStr}
                          onChange={(e) =>
                            setEditSalaryRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, amtStr: e.target.value } : r
                              )
                            )
                          }
                          className="w-24 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right font-bold tabular-nums"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5 pt-1 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">বিলের আইটেম ও টাকার পরিমাণ</span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditItems((prev) => [...prev, { desc: '', amtStr: '0', qtyStr: '', unit: '' }])
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      <Plus className="h-3 w-3" />
                      <span>আইটেম যোগ</span>
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {editItems.map((it, idx) => (
                      <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                        <input
                          type="text"
                          value={it.desc}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, desc: e.target.value } : row
                              )
                            )
                          }
                          placeholder="খরচের বিবরণ"
                          className="flex-1 min-w-[160px] min-h-[34px] rounded-lg border border-slate-300 px-2.5 py-1"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={it.qtyStr}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, qtyStr: e.target.value } : row
                              )
                            )
                          }
                          placeholder="পরিমাণ"
                          title="পণ্যের সংখ্যা"
                          className="w-16 min-h-[34px] rounded-lg border border-slate-300 px-1.5 py-1 text-center font-bold tabular-nums"
                        />
                        <input
                          type="text"
                          value={it.unit}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, unit: e.target.value } : row
                              )
                            )
                          }
                          placeholder="একক"
                          className="w-16 min-h-[34px] rounded-lg border border-slate-300 px-1.5 py-1 text-center text-xs"
                        />
                        <input
                          type="text"
                          inputMode="decimal"
                          value={it.amtStr}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) =>
                                i === idx ? { ...row, amtStr: e.target.value } : row
                              )
                            )
                          }
                          className="w-24 min-h-[34px] rounded-lg border border-slate-300 px-2 py-1 text-right font-bold tabular-nums"
                        />
                        {editItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50 cursor-pointer"
                            aria-label="আইটেম মুছুন"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {editDeds.length > 0 && (
                    <div className="space-y-1.5 pt-2 border-t border-slate-100">
                      <span className="block font-bold text-slate-700">
                        কর্তনসমূহ (মূসক/আয়কর/অন্যান্য)
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {editDeds.map((d, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={d.name}
                              onChange={(e) =>
                                setEditDeds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, name: e.target.value } : row
                                  )
                                )
                              }
                              className="flex-1 min-h-[32px] rounded-lg border border-slate-300 px-2 py-1"
                            />
                            <input
                              type="text"
                              inputMode="decimal"
                              value={d.amtStr}
                              onChange={(e) =>
                                setEditDeds((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, amtStr: e.target.value } : row
                                  )
                                )
                              }
                              className="w-24 min-h-[32px] rounded-lg border border-slate-300 px-2 py-1 text-right font-bold tabular-nums"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Impact Breakdown Box */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 px-3 py-2 text-[11px] font-semibold text-emerald-950 space-y-1">
            <div>
              সেভ করলে রেজিস্টার-১ এবং <strong>“{withdrawMonth}”</strong> মাসের মাসিক প্রকৃত ব্যয়
              বিবরণীতে মূল ব্যয় <strong>{formatInrZeroBn(liveDraftTotals.gross)}</strong> যুক্ত হবে
              (স্ট্যাম্প বাবত <strong>{formatInrZeroBn(liveDraftTotals.stamp)}</strong> মাসিক প্রকৃত
              ব্যয় থেকে কাটা হবে না)।
            </div>
            <div className="text-amber-950">
              ক্যাশ বইয়ে (ফরম নং ৩৭৬) প্রদেয় {formatInrZeroBn(liveDraftTotals.payable)} থেকে
              স্ট্যাম্প বাবত {formatInrZeroBn(liveDraftTotals.stamp)} কর্তন বাদে নিট{' '}
              <strong>{formatInrZeroBn(liveDraftTotals.netCashBook)}</strong> হিসাবভুক্ত হবে।
            </div>
          </div>

          {/* Inline Validation / Save Error Banner */}
          {formError && (
            <div className="rounded-xl border border-rose-300 bg-rose-100/80 px-3 py-2 text-xs font-bold text-rose-900 flex items-center gap-2">
              <AlertCircle className="h-4 w-4 text-rose-700 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {activeBill.withdrawn && (
                <button
                  type="button"
                  onClick={handleRevertWithdrawal}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 px-3 py-1.5 text-xs font-bold text-amber-900 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>অ-উত্তোলিত করুন</span>
                </button>
              )}

              {onDeleteBill &&
                (confirmDeleteId === activeBill.id ? (
                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-2.5 py-1">
                    <span className="text-[11px] font-bold text-rose-900">স্থায়ীভাবে মুছবেন?</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteBillConfirmed(activeBill.id)}
                      className="rounded-lg bg-rose-700 hover:bg-rose-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                    >
                      নিশ্চিত মুছুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-bold text-slate-700 cursor-pointer whitespace-nowrap"
                    >
                      না
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(activeBill.id)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>বিল ডিলিট করুন</span>
                  </button>
                ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!activeBill.withdrawn && showAmountEditor && (
                <button
                  type="button"
                  onClick={handleSavePendingEditsOnly}
                  className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 text-[#E2136E]" />
                  <span>শুধু তথ্য সেভ</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setActiveBill(null)}
                className="min-h-[38px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-1.5 text-xs font-bold text-slate-700 cursor-pointer whitespace-nowrap"
              >
                বাতিল
              </button>
              <button
                type="submit"
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 text-xs font-bold text-white shadow-xs cursor-pointer whitespace-nowrap"
              >
                <Save className="h-4 w-4" />
                <span>{activeBill.withdrawn ? 'আপডেট সেভ করুন' : 'উত্তোলন সেভ করুন'}</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Bill Cards / Table List */}
      {visibleBills.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 py-10 px-4 text-center text-xs text-slate-500 space-y-2">
          <Receipt className="h-8 w-8 mx-auto text-slate-300" />
          <p className="font-bold text-slate-700">
            {listMode === 'pending'
              ? 'উত্তোলনের জন্য অপেক্ষমাণ কোনো অ-উত্তোলিত বিল নেই।'
              : 'এই অর্থবছরে এখনো কোনো বিল উত্তোলন করা হয়নি।'}
          </p>
          {listMode === 'pending' && withdrawnBills.length > 0 && (
            <button
              type="button"
              onClick={() => setListMode('withdrawn')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>ইতিপূর্বে উত্তোলনকৃত বিল দেখুন ({toBnDigits(withdrawnBills.length)}টি)</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {visibleBills.map((b) => {
            const code = bnToEnDigits(b.code || '').trim();
            const sectorName = sectorNameByCode.get(code) || b.title || '';
            const totals = calcBillTotals(b, 0);
            const stamp = b.stampDeduction !== undefined ? accNum(b.stampDeduction) : 0;
            const isSelected = activeBill?.id === b.id;
            const isConfirmingDel = confirmDeleteId === b.id;
            return (
              <div
                key={b.id}
                onClick={() => openBillForWithdraw(b)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openBillForWithdraw(b);
                  }
                }}
                className={`rounded-2xl border p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2.5 ${
                  isSelected
                    ? 'border-[#E2136E] bg-rose-50/40 ring-1 ring-[#E2136E]'
                    : 'border-slate-200 bg-white hover:border-rose-300 hover:shadow-xs'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {isSalaryBillRecord(b) ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 rounded-md bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10.5px] font-bold text-[#E2136E]">
                          <Users className="h-3 w-3" />
                          <span>বেতন বিল</span>
                        </span>
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {b.title || 'বেতন-ভাতাদি বিল'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[11px] font-bold text-[#E2136E] tabular-nums">
                          খাত {toBnDigits(code)}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span className="text-xs font-bold text-slate-900 truncate">
                          {sectorName}
                        </span>
                      </div>
                    )}
                    <div className="text-xs font-semibold text-slate-700 mt-1 tabular-nums">
                      ভাউচার: {toBnDigits(b.voucher || '—')}
                      {b.voucherDate ? ` (${toBnDigits(b.voucherDate)})` : ''}
                      {b.payee ? ` · ${b.payee}` : ''}
                    </div>
                    {(() => {
                      const cardBreakdown = isSalaryBillRecord(b)
                        ? resolveBillSalaryBreakdown(b, accounts.sectors)
                        : [];
                      if (cardBreakdown.length > 0) {
                        return (
                          <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1 tabular-nums">
                            {cardBreakdown
                              .slice(0, 4)
                              .map((sb) => `${toBnDigits(sb.code)}: ${formatInrZeroBn(sb.amt)}`)
                              .join(' · ')}
                            {cardBreakdown.length > 4
                              ? ` (+${toBnDigits(cardBreakdown.length - 4)} খাত)`
                              : ''}
                          </div>
                        );
                      }
                      return b.items?.[0]?.desc ? (
                        <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                          {b.items[0].desc}
                        </div>
                      ) : null;
                    })()}
                  </div>

                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-xs font-bold text-slate-900">
                      {formatInrZeroBn(totals.g)}
                    </div>
                    <div className="text-[11px] font-semibold text-emerald-700">
                      প্রদেয়: {formatInrZeroBn(totals.p)}
                    </div>
                    {b.withdrawn && stamp > 0 && (
                      <div className="text-[10px] font-semibold text-amber-800">
                        স্ট্যাম্প: -{formatInrZeroBn(stamp)}
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  {b.withdrawn ? (
                    <div className="flex flex-wrap items-center gap-2 text-emerald-800 font-bold tabular-nums">
                      <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 border border-emerald-200 px-2 py-0.5">
                        <Calendar className="h-3 w-3" />
                        <span>
                          উত্তোলন:{' '}
                          {toBnDigits(normalizeAccountsDateStr(b.withdrawDate || b.tokenDate || '')) ||
                            '—'}
                        </span>
                      </span>
                      <span>টোকেন: {toBnDigits(b.token || '—')}</span>
                      {b.withdrawMonth && (
                        <span className="text-[#E2136E]">({b.withdrawMonth})</span>
                      )}
                    </div>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2 py-0.5 font-bold text-amber-800">
                      <Clock className="h-3 w-3" />
                      <span>অ-উত্তোলিত</span>
                    </span>
                  )}

                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {onDeleteBill &&
                      (isConfirmingDel ? (
                        <div className="inline-flex items-center gap-1 rounded-lg border border-rose-300 bg-rose-50 px-1.5 py-0.5">
                          <button
                            type="button"
                            onClick={() => handleDeleteBillConfirmed(b.id)}
                            className="rounded bg-rose-700 px-2 py-0.5 text-[10.5px] font-bold text-white cursor-pointer whitespace-nowrap"
                          >
                            মুছুন
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[10.5px] font-bold text-slate-700 cursor-pointer"
                          >
                            না
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(b.id)}
                          aria-label="বিল মুছুন"
                          title="বিল মুছুন"
                          className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1 text-rose-700 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ))}

                    <button
                      type="button"
                      onClick={() => openBillForWithdraw(b)}
                      className="inline-flex items-center gap-1 font-bold text-[#E2136E] cursor-pointer whitespace-nowrap"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>{b.withdrawn ? 'এডিট করুন' : 'উত্তোলন এন্ট্রি'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
