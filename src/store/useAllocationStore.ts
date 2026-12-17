import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  CATEGORY_BY_NAME,
  CHALLAN_CATEGORIES,
  DEFAULT_LSD_NAMES,
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_LSD_SETTINGS,
  DEFAULT_OFFICER_PROFILE,
  createDefaultTemplate,
  createDefaultTemplatesMap,
  resolveDefaultLsdForGrain,
  REPORT_TEMPLATE_CATALOG,
  type AccountBudgetHead,
  type AccountTransaction,
  type AccountsBill,
  type AccountsDataBundle,
  type AccountsKhaEntry,
  type AccountsMexpMonth,
  type AccountsOfficeSettings,
  type AccountsPayMasterEntry,
  type AccountsProcurementRates,
  type AccountsReg1Row,
  type AccountsSalaryRow,
  type AccountsTaxRate,
  type AllocationCategory,
  type AllocationDatabase,
  type AllocationDbSnapshot,
  type AllocationSheetsConfig,
  type AllocOrderFormFields,
  type CategoryRate,
  type ChairmanEntry,
  type ChallanRecord,
  type DCAllocation,
  type DOBook,
  type DOIssue,
  type DealerSuballocation,
  type FireServiceEntry,
  type FoodDealer,
  type GeneratedOfficialLetter,
  type LsdCommodity,
  type LsdDeliveryItem,
  type LsdEmptyBagEntry,
  type LsdKhamar,
  type LsdKhamarAllocation,
  type LsdReceiptSector,
  type LsdSettings,
  type MillerEntry,
  type MinistryAllocation,
  type OMSDealer,
  type OfficerProfileSettings,
  type ProjectEntry,
  type ReportTemplateConfig,
  type ReportTemplateId,
  type SavedLetterTemplate,
  type SavedOfficialArchiveDoc,
  type UNOSuballocation,
} from '../types/allocation';
import { createDefaultLetterTemplates } from '../shared/letterTemplates';
import {
  DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
  DEFAULT_ALLOCATION_SPREADSHEET_ID,
  SOURCE_DATA_SPREADSHEET_ID,
  type DriveSpreadsheetFile,
  type SheetWriteConfirmRequest,
} from '../types/grain';
import { createEmptyAllocationDatabase } from '../shared/allocSampleData';
import {
  ALLOC_SHEET_TABS,
  autoDetectAllocationSpreadsheets,
  buildSyncBaselineMap,
  countAllocationDatabaseRecords,
  createNewMainAllocationSpreadsheet,
  fetchAllocationFromAppsScript,
  fetchAllocationFromOAuthSheet,
  fetchAllocationFromPublicSheet,
  fetchExternalChallansFromAppsScript,
  fetchExternalChallansFromSheet,
  deduplicateChallanRecords,
  hasPopulatedAccountsData,
  mergeAllocationDatabasesPreserveLocal,
  mergeAllocationDatabasesThreeWay,
  parsePastedChallanTableText,
  reconcileChallansAndDOs,
  recoverMissingChallansFromDOs,
  sortChallansCleanly,
  syncDeletedTombstonesDelta,
  writeAllocationDatabaseToAppsScript,
  writeAllocationDatabaseToOAuthSheet,
} from '../shared/allocSheetsSync';
import { enrichGrPuja2026Database } from '../shared/grPuja2026Lookup';
import {
  accNum,
  detectAccountsMonthFromDate,
  ensureAccountsData,
  extractBillCodeAmounts,
  extractSalaryBreakdownFromItems,
  isSalaryBillRecord,
  k2,
  normalizeAccountsMonthName,
  resolveAccountsBillMonth,
  resolveBillSalaryBreakdown,
  sortReg1RowsFifo,
} from '../shared/accountsEngine';
import {
  PURCHASE_REG_NOTES_PREFIX,
  collectBillMemoColKeys,
} from '../shared/purchaseRegisterEngine';
import {
  detectSalaryEntriesCorruption,
  repairCorruptedSalaryBillsInBundle,
  sameSalaryPersonName,
} from '../shared/salaryBillDistribution';
import {
  discoverAccountsSpreadsheets,
  importAccountsFromExternalGoogleSheet,
  type DiscoveredAccountsSpreadsheet,
} from '../shared/accountsSheetsSync';
import { getUnusedDoNumbers } from '../shared/allocReportEngine';
import { triggerBlobDownload } from '../shared/downloadUtils';
import {
  applyKhamarShortfallWithCascade,
  computeKhamarBalances,
  extractReceiptYear,
  getPendingDOsForLsd,
  parseKhamalSerialAndCard,
  simulateLsdDeliveryCascade,
} from '../shared/lsdEngine';
import {
  bnToEnDigits,
  fiscalYearLabel,
  formatBnDate,
  formatBnQty,
  isChallanOnOrBeforeDo,
  isKernelGrainOrCategory,
  isPlaceholderUnion,
  isSamePartyName,
  memosLikelyMatch,
  namesFuzzyMatch,
  namesLikelyMatch,
  normChallanNo,
  normDoNo,
  normMemoNo,
  normalizeAccountsDateStr,
  parseMonthYear,
  qtyToleranceByGrain,
  round2,
  round3,
  roundByGrain,
  roundKernel,
  toBnDigits,
  toIsoDateStr,
  todayIsoDate,
  uid,
  unionsLikelyMatch,
} from '../shared/bnUtils';
import { isSameOrLikelyMemo } from '../shared/memoDuplicateGuard';
import {
  cancelPendingAndroidSignIn,
  clearGoogleAccessToken,
  getGoogleAccessToken,
  googleLogout,
  googleSignIn,
  initGoogleAuth,
} from '../shared/googleAuth';
import { extractSpreadsheetId, GoogleAuthExpiredError } from '../shared/googleSheetsSync';
import {
  flushNativePhoneStorageWrites,
  loadDurableDbRecord,
  loadDurableDeletedKeys,
  loadDurableSnapshots,
  loadDurableSyncBaseline,
  loadDurableSyncMeta,
  saveDurableDbRecord,
  saveDurableDeletedKeys,
  saveDurableSnapshots,
  saveDurableSyncBaseline,
  saveDurableSyncMeta,
} from '../shared/offlineDbStorage';
import {
  saveScannedLetter,
  type ScannedLetterStage,
} from '../shared/scannedLetterStore';
import type {
  PendingEntrySubmission,
  SharedMasterReferenceBundle,
} from '../types/collab';

export function buildSharedMasterReferenceBundle(
  db: AllocationDatabase
): SharedMasterReferenceBundle {
  const acc = ensureAccountsData(db.accounts, db.officer);
  const {
    signatureImageUrl: _omitSig,
    lockPin: _omitPin,
    reportSignatureHeightPx: _omitRepSigH,
    registerSignatureHeightPx: _omitRegSigH,
    ...safeOfficerDisplay
  } = db.officer || DEFAULT_OFFICER_PROFILE;
  void _omitSig;
  void _omitPin;
  void _omitRepSigH;
  void _omitRegSigH;

  const unsignedTemplates: Partial<Record<ReportTemplateId, ReportTemplateConfig>> = {};
  if (db.templates) {
    (Object.keys(db.templates) as ReportTemplateId[]).forEach((tplId) => {
      const tpl = db.templates[tplId];
      if (tpl) {
        unsignedTemplates[tplId] = {
          ...tpl,
          showSignature: false,
          showCopySignature: false,
        };
      }
    });
  }

  return {
    updatedAt: new Date().toISOString(),
    officeLine1: db.officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
    officePlace: db.officer.officerPlace || 'উজিরপুর, বরিশাল',
    lsdName: db.officer.lsdNames?.[0] || DEFAULT_LSD_NAMES[0],
    lsdNames:
      db.officer.lsdNames && db.officer.lsdNames.length > 0
        ? db.officer.lsdNames
        : [...DEFAULT_LSD_NAMES],
    defaultGodowns:
      db.lsdSettings?.defaultGodowns && db.lsdSettings.defaultGodowns.length > 0
        ? db.lsdSettings.defaultGodowns
        : [...DEFAULT_LSD_SETTINGS.defaultGodowns],
    unions: db.officer.unions || [],
    defaultFiscalYear: db.officer.defaultFiscalYear,
    customFiscalYears: db.officer.customFiscalYears,
    officerDisplay: safeOfficerDisplay,
    templates: unsignedTemplates,
    reportMemos: db.reportMemos || {},
    allocOrderForms: db.allocOrderForms || {},
    ministryAllocations: (db.ministryAllocations || []).map((m) => ({
      id: m.id,
      category: m.category,
      memoNo: m.memoNo,
      memoDate: m.memoDate,
      allocationQty: m.allocationQty,
      grain: m.grain,
      phase: m.phase,
    })),
    dcAllocations: (db.dcAllocations || []).map((d) => ({
      id: d.id,
      category: d.category,
      ministryMemo: d.ministryMemo,
      dcMemo: d.dcMemo,
      dcMemoDate: d.dcMemoDate,
      allocationQty: d.allocationQty,
    })),
    projects: (db.projects || []).map((p) => ({
      id: p.id,
      category: p.category,
      dcMemo: p.dcMemo,
      projectNo: p.projectNo,
      projectName: p.projectName,
      presidentName: p.presidentName,
      unionName: p.unionName,
      allocationQty: p.allocationQty,
    })),
    unoSuballocations: (db.unoSuballocations || []).map((u) => ({
      id: u.id,
      category: u.category,
      ministryMemo: u.ministryMemo,
      dcMemo: u.dcMemo,
      unoMemo: u.unoMemo,
      unoDate: u.unoDate,
      unionName: u.unionName,
      recipientName: u.recipientName,
      projectNo: u.projectNo,
      projectName: u.projectName,
      allocationQty: u.allocationQty,
    })),
    dealerSuballocations: (db.dealerSuballocations || []).map((s) => ({
      id: s.id,
      category: s.category,
      sourceMemo: s.sourceMemo,
      unoMemo: s.unoMemo,
      unoDate: s.unoDate,
      dealerName: s.dealerName,
      unionName: s.unionName,
      salesCenter: s.salesCenter,
      cardCount: s.cardCount,
      unusedCards: s.unusedCards,
      allocationQty: s.allocationQty,
      totalAmount: s.totalAmount,
      taxAmount: s.taxAmount,
    })),
    foodDealers: (db.foodDealers || []).map((d) => ({
      id: d.id,
      dealerName: d.dealerName,
      unionName: d.unionName,
      salesCenter: d.salesCenter,
      cardCount: d.cardCount,
      tcbCardCount: d.tcbCardCount,
    })),
    omsDealers: (db.omsDealers || []).map((d) => ({
      id: d.id,
      dealerName: d.dealerName,
      areaType: d.areaType,
      unionName: d.unionName,
      municipality: d.municipality,
      salesCenter: d.salesCenter,
      cardCount: d.cardCount,
      tcbCardCount: d.tcbCardCount,
    })),
    chairmen: (db.chairmen || []).map((c) => ({
      id: c.id,
      unionName: c.unionName,
      chairmanName: c.chairmanName,
      mobile: c.mobile,
    })),
    fireServices: (db.fireServices || []).map((f) => ({
      id: f.id,
      officeName: f.officeName,
      divisionName: f.divisionName,
      riceRate: f.riceRate,
      wheatRate: f.wheatRate,
    })),
    millers: (db.millers || []).map((m) => ({
      id: m.id,
      millerName: m.millerName,
      millName: m.millName,
      ownerName: m.ownerName,
      representativeName: m.representativeName,
      recipientRole: m.recipientRole,
      unionName: m.unionName,
    })),
    rates: db.rates || [],
    doBooks: db.doBooks || [],
    doIssues: (db.doIssues || []).map((d) => ({
      id: d.id,
      doNo: d.doNo,
      issueDate: d.issueDate,
      lsdName: d.lsdName,
      category: d.category,
      unionName: d.unionName,
      recipientName: d.recipientName,
      allocationQty: d.allocationQty,
      ministryMemo: d.ministryMemo,
      dcMemo: d.dcMemo,
      unoMemo: d.unoMemo,
      dealerAllocationId: d.dealerAllocationId,
      projectNo: d.projectNo,
    })),
    challans: db.challans || [],
    lsdReceiptSectors: db.lsdReceiptSectors || [...DEFAULT_LSD_RECEIPT_SECTORS],
    lsdKhamars: (db.lsdKhamars || []).map((k) => ({
      id: k.id,
      commodity: k.commodity,
      sectorId: k.sectorId,
      sectorName: k.sectorName,
      godownNo: k.godownNo,
      khamarNo: k.khamarNo,
      khamalCode: k.khamalCode,
      khamalSerial: k.khamalSerial,
      khamalCardNo: k.khamalCardNo,
      receiptDate: k.receiptDate,
      bagType: k.bagType,
      initialBags: k.initialBags,
      initialQty: k.initialQty,
      shortfallQty: k.shortfallQty,
    })),
    lsdDeliveries: db.lsdDeliveries || [],
    lsdEmptyBags: db.lsdEmptyBags || [],
    lsdSettings: db.lsdSettings || { ...DEFAULT_LSD_SETTINGS },
    accountsSectors: acc.sectors,
    accountsTaxRates: acc.taxRates,
    accountsPayMaster: acc.payMaster,
    accountsFy: acc.settings.fy,
    accounts: acc,
  };
}

const STORAGE_DB_KEY = 'khaddo_boraddo_db_v1';
const STORAGE_DB_REV_KEY = 'khaddo_boraddo_db_rev_v1';
const STORAGE_SYNCED_REV_KEY = 'khaddo_boraddo_synced_rev_v1';
const STORAGE_SHEETS_KEY = 'khaddo_boraddo_sheets_v1';
const STORAGE_PENDING_PUSH_KEY = 'khaddo_boraddo_pending_push_v1';
const STORAGE_SNAPSHOTS_KEY = 'khaddo_boraddo_snapshots_v1';
const STORAGE_DELETED_CHALLAN_KEYS_KEY = 'khaddo_boraddo_deleted_challans_v1';
const STORAGE_DELETED_SYNC_KEYS_KEY = 'khaddo_boraddo_deleted_sync_keys_v1';
const STORAGE_MANUAL_CHALLAN_LOCKS_KEY = 'khaddo_boraddo_manual_challan_locks_v1';
const STORAGE_SYNCED_BASELINE_KEY = 'khaddo_boraddo_synced_baseline_v1';
const LEGACY_GRAIN_SHEETS_KEY = 'khaddo_stock_gsheets_config_v1';
const PORTRAIT_MIGRATION_KEY = 'khaddo_boraddo_portrait_migrated_v1';
const PURGE_SAMPLE_MIGRATION_KEY = 'khaddo_boraddo_purge_sample_v1';
const CLEAN_TITLES_MIGRATION_KEY = 'khaddo_boraddo_clean_titles_v1';
const EXISTING_BILLS_WITHDRAWN_MIGRATION_KEY = 'khaddo_accounts_existing_bills_withdrawn_v1';
const MONTHLY_NO_COPY_MIGRATION_KEY = 'khaddo_boraddo_monthly_no_copy_v1';
const CHALLAN_SIGN_EQUAL_MIGRATION_KEY = 'khaddo_boraddo_challan_sign_equal_v1';
const ALLOC_ORDER_V2_MIGRATION_KEY = 'khaddo_boraddo_alloc_orders_v2';
const ORDER_PORTRAIT_MIGRATION_KEY = 'khaddo_boraddo_order_portrait_v1';

function loadSyncedBaselineMap(): Record<string, string> | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(STORAGE_SYNCED_BASELINE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : null;
  } catch {
    return null;
  }
}

function saveSyncedBaselineMap(map: Record<string, string>): void {
  void saveDurableSyncBaseline(map);
  try {
    if (typeof localStorage === 'undefined') return;
    const serialized = JSON.stringify(map);
    if (serialized.length <= 450_000) {
      localStorage.setItem(STORAGE_SYNCED_BASELINE_KEY, serialized);
    }
  } catch {
    // ignore quota errors; durable IndexedDB + Android filesDir already stored full baseline
  }
}

function loadLocalRevision(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const n = Number(localStorage.getItem(STORAGE_DB_REV_KEY) || '0');
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function saveLocalRevision(rev: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_DB_REV_KEY, String(Math.max(0, Math.floor(rev))));
  } catch {
    // ignore
  }
}

function loadSyncedRevision(): number {
  try {
    if (typeof localStorage === 'undefined') return 0;
    const n = Number(localStorage.getItem(STORAGE_SYNCED_REV_KEY) || '0');
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function saveSyncedRevision(rev: number): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_SYNCED_REV_KEY, String(Math.max(0, Math.floor(rev))));
  } catch {
    // ignore
  }
}

function hasDatabaseContent(db: AllocationDatabase | null | undefined): boolean {
  if (!db) return false;
  return countAllocationDatabaseRecords(db) > 0 || hasPopulatedAccountsData(db.accounts);
}

function persistActiveDbToLocalStorage(db: AllocationDatabase): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    const serialized = JSON.stringify(db);
    // Avoid blocking Android WebView's 5MB localStorage when durable IndexedDB + filesDir already stores full DB
    if (serialized.length > 2_600_000) {
      return false;
    }
    localStorage.setItem(STORAGE_DB_KEY, serialized);
    return true;
  } catch {
    try {
      localStorage.removeItem(STORAGE_SNAPSHOTS_KEY);
      const serialized = JSON.stringify(db);
      if (serialized.length <= 2_600_000) {
        localStorage.setItem(STORAGE_DB_KEY, serialized);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }
}

function loadInitialSnapshots(): AllocationDbSnapshot[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_SNAPSHOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AllocationDbSnapshot[]).slice(0, 12) : [];
  } catch {
    return [];
  }
}

function persistSnapshots(list: AllocationDbSnapshot[]): void {
  // Store snapshots strictly in non-blocking IndexedDB + native phone storage (never stall main thread with 5MB localStorage)
  void saveDurableSnapshots(list.slice(0, 12));
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_SNAPSHOTS_KEY)) {
      localStorage.removeItem(STORAGE_SNAPSHOTS_KEY);
    }
  } catch {
    // ignore
  }
}

function loadDeletedChallanKeys(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(STORAGE_DELETED_CHALLAN_KEYS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function loadDeletedSyncKeys(): Set<string> {
  try {
    if (typeof localStorage === 'undefined') return new Set();
    const raw = localStorage.getItem(STORAGE_DELETED_SYNC_KEYS_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function persistDeletedChallanKeys(keys: Set<string>, syncKeys?: Set<string>): void {
  void saveDurableDeletedKeys({
    deletedSyncKeys: syncKeys ? Array.from(syncKeys) : [],
    deletedChallanKeys: Array.from(keys),
  });
  try {
    if (typeof localStorage === 'undefined') return;
    if (keys.size === 0) {
      localStorage.removeItem(STORAGE_DELETED_CHALLAN_KEYS_KEY);
    } else {
      localStorage.setItem(STORAGE_DELETED_CHALLAN_KEYS_KEY, JSON.stringify(Array.from(keys)));
    }
    if (syncKeys) {
      if (syncKeys.size === 0) {
        localStorage.removeItem(STORAGE_DELETED_SYNC_KEYS_KEY);
      } else {
        const serialized = JSON.stringify(Array.from(syncKeys));
        if (serialized.length <= 250_000) {
          localStorage.setItem(STORAGE_DELETED_SYNC_KEYS_KEY, serialized);
        }
      }
    }
  } catch {
    // ignore
  }
}

interface ManualChallanLockOverride {
  dealerAllocationId?: string;
  doNo?: string;
  unlocked?: boolean;
}

function getChallanLockMapKey(c: Pick<ChallanRecord, 'id' | 'challanNo' | 'challanType'>): string {
  const n = normChallanNo(c.challanNo);
  return n ? `${n}::${c.challanType}` : `id::${c.id}`;
}

function loadManualChallanLocks(): Record<string, ManualChallanLockOverride> {
  try {
    if (typeof localStorage === 'undefined') return {};
    const raw = localStorage.getItem(STORAGE_MANUAL_CHALLAN_LOCKS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, ManualChallanLockOverride>) : {};
  } catch {
    return {};
  }
}

function saveManualChallanLock(
  c: Pick<ChallanRecord, 'id' | 'challanNo' | 'challanType'>,
  override: ManualChallanLockOverride | null
): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const all = loadManualChallanLocks();
    const key = getChallanLockMapKey(c);
    if (!override) {
      delete all[key];
    } else {
      all[key] = override;
    }
    if (Object.keys(all).length === 0) {
      localStorage.removeItem(STORAGE_MANUAL_CHALLAN_LOCKS_KEY);
    } else {
      localStorage.setItem(STORAGE_MANUAL_CHALLAN_LOCKS_KEY, JSON.stringify(all));
    }
  } catch {
    // ignore
  }
}

function applyManualChallanLocks(challans: ChallanRecord[]): ChallanRecord[] {
  const locks = loadManualChallanLocks();
  if (Object.keys(locks).length === 0) return challans;
  return challans.map((c) => {
    const ov = locks[getChallanLockMapKey(c)];
    if (!ov) return c;
    if (ov.unlocked) {
      return {
        ...c,
        dealerAllocationId: undefined,
        doNo: undefined,
        doDate: undefined,
      };
    }
    return {
      ...c,
      dealerAllocationId: ov.dealerAllocationId !== undefined ? ov.dealerAllocationId : c.dealerAllocationId,
      doNo: ov.doNo !== undefined ? ov.doNo : c.doNo,
    };
  });
}

function getWriteTargetKey(spreadsheetId: string, gasUrl: string): string {
  const cleanId = extractSpreadsheetId(spreadsheetId);
  const cleanGas = String(gasUrl || '').trim();
  if (cleanId) return `sheet:${cleanId}`;
  if (cleanGas) return `gas:${cleanGas}`;
  return '';
}

function hasEffectiveWriteConfirmation(
  cfg: AllocationSheetsConfig,
  targetId: string,
  gasUrl: string,
  hasDataOrHistory: boolean
): boolean {
  const confirmed = cfg.writeConfirmedSheetIds || [];
  const combinedKey = getWriteTargetKey(targetId, gasUrl);
  const sheetKey = targetId ? `sheet:${targetId}` : '';
  const gasKey = gasUrl ? `gas:${gasUrl}` : '';
  if (
    (combinedKey && confirmed.includes(combinedKey)) ||
    (sheetKey && confirmed.includes(sheetKey)) ||
    (gasKey && confirmed.includes(gasKey))
  ) {
    return true;
  }
  if (
    cfg.lastSyncAt ||
    (hasDataOrHistory &&
      ((gasUrl && gasUrl === DEFAULT_ALLOCATION_APPS_SCRIPT_URL) ||
        (targetId && targetId === DEFAULT_ALLOCATION_SPREADSHEET_ID)))
  ) {
    return true;
  }
  return false;
}

function loadPendingPushFlag(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(STORAGE_PENDING_PUSH_KEY) === '1';
  } catch {
    return false;
  }
}

function savePendingPushFlag(pending: boolean): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (pending) {
      localStorage.setItem(STORAGE_PENDING_PUSH_KEY, '1');
    } else {
      localStorage.removeItem(STORAGE_PENDING_PUSH_KEY);
    }
  } catch {
    // ignore
  }
}

const SAMPLE_ID_PREFIXES = new Set([
  'min-1', 'min-2', 'min-3', 'min-4', 'min-5',
  'dc-1', 'dc-2',
  'ds-1', 'ds-2', 'ds-3', 'ds-4', 'ds-5',
  'prj-1', 'prj-2',
  'uno-1', 'uno-2', 'uno-3',
  'book-1',
  'chln-1', 'chln-2', 'chln-3', 'chln-4',
  'do-1', 'do-2', 'do-3', 'do-4', 'do-5', 'do-6',
  'fd-1', 'fd-2', 'fd-3', 'fd-4',
  'od-1', 'od-2',
  'ch-1', 'ch-2', 'ch-3', 'ch-4',
  'fs-1',
  'rt-1', 'rt-2', 'rt-3', 'rt-4', 'rt-5', 'rt-6',
]);

const SAMPLE_REPORT_MEMO_KEYS = new Set([
  'allocFood|2026-11',
  'monthly-dist|2026-11',
  'monthly-cash|2026-11',
  'monthly-ep|2026-11',
]);

function stripSampleIds<T extends { id: string }>(arr: T[] | undefined): T[] {
  return (arr || []).filter((item) => !SAMPLE_ID_PREFIXES.has(item.id));
}

function recoverAndRepairSalaryBills(
  accounts: AccountsDataBundle,
  snapshots: AllocationDbSnapshot[]
): { accounts: AccountsDataBundle; recoveredOrRepairedCount: number } {
  let recoveredCount = 0;
  let workingAccounts = accounts;

  if (snapshots.length > 0) {
    // 1. Recover corrupted/empty salary employee entries on bills from snapshots
    if (Array.isArray(accounts.bills) && accounts.bills.length > 0) {
      const recoveredBills = accounts.bills.map((b) => {
        if (!isSalaryBillRecord(b)) return b;
        const curEntries = b.salaryEmployeeEntries || [];
        const curCorrupt =
          curEntries.length > 0 &&
          (() => {
            const c = detectSalaryEntriesCorruption({
              bill: b,
              entries: curEntries,
              matchedPmDeds: curEntries.map(() => ({ matched: false, ded: 0 })),
              resolvedBreakdown: resolveBillSalaryBreakdown(b, accounts.sectors),
            });
            return c.dedCorrupted || c.grossCorrupted;
          })();

        if (curEntries.length > 0 && !curCorrupt) return b;

        const curGross = k2((b.items || []).reduce((s, it) => s + accNum(it.amt), 0));
        for (const snap of snapshots) {
          const snapBills = snap.db?.accounts?.bills;
          if (!Array.isArray(snapBills)) continue;
          const sb = snapBills.find((x) => x.id === b.id);
          if (!sb || !Array.isArray(sb.salaryEmployeeEntries) || sb.salaryEmployeeEntries.length === 0) {
            continue;
          }
          const snapGross = k2((sb.items || []).reduce((s, it) => s + accNum(it.amt), 0));
          if (Math.abs(snapGross - curGross) > 1) continue;
          const snapCorrupt = detectSalaryEntriesCorruption({
            bill: sb,
            entries: sb.salaryEmployeeEntries,
            matchedPmDeds: sb.salaryEmployeeEntries.map(() => ({ matched: false, ded: 0 })),
            resolvedBreakdown: resolveBillSalaryBreakdown(sb, snap.db?.accounts?.sectors || accounts.sectors),
          });
          if (snapCorrupt.dedCorrupted || snapCorrupt.grossCorrupted) continue;

          recoveredCount += 1;
          return {
            ...b,
            entriesLocked: true,
            salaryEmployeeEntries: sb.salaryEmployeeEntries,
            salaryEmployeeNames:
              sb.salaryEmployeeNames || sb.salaryEmployeeEntries.map((e) => e.name),
            deds: sb.deds?.length ? sb.deds : b.deds,
            ...(b.stampDeduction === undefined && sb.stampDeduction !== undefined
              ? { stampDeduction: sb.stampDeduction }
              : {}),
          };
        }
        return b;
      });

      if (recoveredCount > 0) {
        workingAccounts = {
          ...workingAccounts,
          bills: recoveredBills,
        };
      }
    }

    // 2. Recover missing FY PayMaster lists (when FY PayMaster became empty) or zeroed deductions from snapshots (never fabricate)
    const curPmList = Array.isArray(workingAccounts.payMaster) ? [...workingAccounts.payMaster] : [];
    let pmChanged = false;
    const fysInCurrentPm = new Set(curPmList.map((p) => bnToEnDigits(p.fy || '').trim()).filter(Boolean));
    for (const snap of snapshots) {
      const snapPm = snap.db?.accounts?.payMaster;
      if (!Array.isArray(snapPm) || snapPm.length === 0) continue;
      // Restore an entire FY's PayMaster if that FY currently has 0 entries
      const byFy = new Map<string, AccountsPayMasterEntry[]>();
      for (const sp of snapPm) {
        const sfy = bnToEnDigits(sp.fy || '').trim();
        if (!sfy) continue;
        const arr = byFy.get(sfy) || [];
        arr.push(sp);
        byFy.set(sfy, arr);
      }
      for (const [sfy, entries] of byFy.entries()) {
        if (!fysInCurrentPm.has(sfy) && entries.length > 0) {
          for (const e of entries) {
            curPmList.push(e);
          }
          fysInCurrentPm.add(sfy);
          pmChanged = true;
          recoveredCount += 1;
        }
      }
    }

    const repairedPm = curPmList.map((pm) => {
      if (accNum(pm.deduction) > 0) return pm;
      const pmFy = bnToEnDigits(pm.fy || '').trim();
      for (const snap of snapshots) {
        const snapPm = snap.db?.accounts?.payMaster;
        if (!Array.isArray(snapPm)) continue;
        const match =
          snapPm.find((s) => pm.id && s.id === pm.id) ||
          snapPm.find(
            (s) =>
              bnToEnDigits(s.fy || '').trim() === pmFy &&
              sameSalaryPersonName(s.name, pm.name)
          );
        if (match && accNum(match.deduction) > 0) {
          pmChanged = true;
          recoveredCount += 1;
          return {
            ...pm,
            deduction: k2(accNum(match.deduction)),
          };
        }
      }
      return pm;
    });

    if (pmChanged) {
      workingAccounts = {
        ...workingAccounts,
        payMaster: repairedPm,
      };
    }
  }

  const repairedRes = repairCorruptedSalaryBillsInBundle(workingAccounts);
  return {
    accounts: repairedRes.bundle,
    recoveredOrRepairedCount: recoveredCount + repairedRes.repairedCount,
  };
}

function loadInitialDatabase(): AllocationDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AllocationDatabase>;
      const emptyBase = createEmptyAllocationDatabase();
      const officer: OfficerProfileSettings = {
        ...DEFAULT_OFFICER_PROFILE,
        ...(parsed.officer || {}),
        lsdNames:
          Array.isArray(parsed.officer?.lsdNames) && parsed.officer.lsdNames.length > 0
            ? parsed.officer.lsdNames
            : [...DEFAULT_LSD_NAMES],
      };
      const defaultTpls = createDefaultTemplatesMap(officer);
      const mergedTemplates = { ...defaultTpls };
      for (const item of REPORT_TEMPLATE_CATALOG) {
        if (parsed.templates?.[item.id]) {
          mergedTemplates[item.id] = {
            ...defaultTpls[item.id],
            ...parsed.templates[item.id],
          };
        }
      }

      if (localStorage.getItem(PORTRAIT_MIGRATION_KEY) !== '1') {
        mergedTemplates['monthly-dist'] = {
          ...mergedTemplates['monthly-dist'],
          orientation: 'portrait',
          fontSizePt: mergedTemplates['monthly-dist'].fontSizePt < 9 ? 9.5 : mergedTemplates['monthly-dist'].fontSizePt,
        };
        localStorage.setItem(PORTRAIT_MIGRATION_KEY, '1');
      }

      if (localStorage.getItem(CLEAN_TITLES_MIGRATION_KEY) !== '1') {
        const cleanMonthly = (id: 'monthly-dist' | 'monthly-cash' | 'monthly-ep', cleanLabel: string) => {
          mergedTemplates[id] = {
            ...mergedTemplates[id],
            label: cleanLabel,
            reportTitle: (mergedTemplates[id].reportTitle || cleanLabel).replace(/\s*\(৩\.[১২৩]\)\s*/g, '').trim() || cleanLabel,
          };
        };
        cleanMonthly('monthly-dist', 'মাসিক বিতরণ রিপোর্ট');
        cleanMonthly('monthly-cash', 'নগদ বিক্রয় রিপোর্ট');
        cleanMonthly('monthly-ep', 'ইপি রেশন রিপোর্ট');
        localStorage.setItem(CLEAN_TITLES_MIGRATION_KEY, '1');
      }

      if (localStorage.getItem(MONTHLY_NO_COPY_MIGRATION_KEY) !== '1') {
        (['monthly-dist', 'monthly-cash', 'monthly-ep'] as const).forEach((id) => {
          mergedTemplates[id] = {
            ...mergedTemplates[id],
            showCopyBlock: false,
          };
        });
        localStorage.setItem(MONTHLY_NO_COPY_MIGRATION_KEY, '1');
      }

      if (localStorage.getItem(CHALLAN_SIGN_EQUAL_MIGRATION_KEY) !== '1') {
        mergedTemplates['reg-challan'] = {
          ...mergedTemplates['reg-challan'],
          challanSignRule: 'excess_or_equal',
        };
        localStorage.setItem(CHALLAN_SIGN_EQUAL_MIGRATION_KEY, '1');
      }

      if (localStorage.getItem(ALLOC_ORDER_V2_MIGRATION_KEY) !== '1') {
        const curFood = mergedTemplates['alloc-food'];
        if (
          !curFood?.introText ||
          curFood.introText.startsWith('উপর্যুক্ত বিষয় ও সূত্রের প্রেক্ষিতে জানানো যাচ্ছে যে,')
        ) {
          mergedTemplates['alloc-food'] = {
            ...defaultTpls['alloc-food'],
            orientation: curFood?.orientation || defaultTpls['alloc-food'].orientation,
            fontSizePt: curFood?.fontSizePt || defaultTpls['alloc-food'].fontSizePt,
            marginTopMm: curFood?.marginTopMm ?? defaultTpls['alloc-food'].marginTopMm,
            marginRightMm: curFood?.marginRightMm ?? defaultTpls['alloc-food'].marginRightMm,
            marginBottomMm: curFood?.marginBottomMm ?? defaultTpls['alloc-food'].marginBottomMm,
            marginLeftMm: curFood?.marginLeftMm ?? defaultTpls['alloc-food'].marginLeftMm,
            columnLabels: curFood?.columnLabels || {},
            hiddenColumns: curFood?.hiddenColumns || [],
          };
        } else {
          mergedTemplates['alloc-food'] = {
            ...curFood,
            hideTopMemoRow: curFood.hideTopMemoRow ?? true,
          };
        }
        localStorage.setItem(ALLOC_ORDER_V2_MIGRATION_KEY, '1');
      }

      if (localStorage.getItem(ORDER_PORTRAIT_MIGRATION_KEY) !== '1') {
        (['alloc-food', 'alloc-oms-tcb'] as const).forEach((id) => {
          mergedTemplates[id] = {
            ...mergedTemplates[id],
            orientation: 'portrait',
          };
        });
        localStorage.setItem(ORDER_PORTRAIT_MIGRATION_KEY, '1');
      }

      const needsBillsWithdrawnMigration =
        localStorage.getItem(EXISTING_BILLS_WITHDRAWN_MIGRATION_KEY) !== '1';
      const hadPendingExistingBills =
        needsBillsWithdrawnMigration &&
        Boolean(parsed.accounts?.bills?.some((b) => !b.withdrawn));
      const accountsSource =
        needsBillsWithdrawnMigration && parsed.accounts
          ? {
              ...parsed.accounts,
              settings: {
                ...(parsed.accounts.settings || createEmptyAllocationDatabase().accounts!.settings),
                billsCutoverV1: false,
              },
            }
          : parsed.accounts;

      const ensuredAccounts = ensureAccountsData(accountsSource, officer);
      const salaryRepairRes = recoverAndRepairSalaryBills(ensuredAccounts, loadInitialSnapshots());

      let dbObj: AllocationDatabase = {
        ...emptyBase,
        ...parsed,
        millers: Array.isArray(parsed.millers) ? parsed.millers : [],
        allocOrderForms: parsed.allocOrderForms || {},
        lsdReceiptSectors:
          Array.isArray(parsed.lsdReceiptSectors) && parsed.lsdReceiptSectors.length > 0
            ? parsed.lsdReceiptSectors
            : [...DEFAULT_LSD_RECEIPT_SECTORS],
        lsdKhamars: Array.isArray(parsed.lsdKhamars) ? parsed.lsdKhamars : [],
        lsdDeliveries: Array.isArray(parsed.lsdDeliveries) ? parsed.lsdDeliveries : [],
        lsdEmptyBags: Array.isArray(parsed.lsdEmptyBags) ? parsed.lsdEmptyBags : [],
        lsdSettings: {
          ...DEFAULT_LSD_SETTINGS,
          ...(parsed.lsdSettings || {}),
        },
        accounts: salaryRepairRes.accounts,
        accountTransactions: Array.isArray(parsed.accountTransactions)
          ? parsed.accountTransactions
          : [],
        accountBudgets: Array.isArray(parsed.accountBudgets) ? parsed.accountBudgets : [],
        officer,
        templates: mergedTemplates,
        letterTemplates:
          Array.isArray(parsed.letterTemplates) && parsed.letterTemplates.length > 0
            ? parsed.letterTemplates
            : createDefaultLetterTemplates(officer),
        savedLetters: Array.isArray(parsed.savedLetters) ? parsed.savedLetters : [],
        officialArchives: Array.isArray(parsed.officialArchives) ? parsed.officialArchives : [],
      };
      if (salaryRepairRes.recoveredOrRepairedCount > 0) {
        savePendingPushFlag(true);
      }
      if (needsBillsWithdrawnMigration) {
        localStorage.setItem(EXISTING_BILLS_WITHDRAWN_MIGRATION_KEY, '1');
        if (hadPendingExistingBills) {
          savePendingPushFlag(true);
        }
      }

      if (localStorage.getItem(PURGE_SAMPLE_MIGRATION_KEY) !== '1') {
        const cleanedMemos: Record<string, { no: string; date: string }> = {};
        for (const [k, v] of Object.entries(dbObj.reportMemos || {})) {
          if (!SAMPLE_REPORT_MEMO_KEYS.has(k)) cleanedMemos[k] = v;
        }
        dbObj = {
          ...dbObj,
          ministryAllocations: stripSampleIds(dbObj.ministryAllocations),
          dcAllocations: stripSampleIds(dbObj.dcAllocations),
          dealerSuballocations: stripSampleIds(dbObj.dealerSuballocations),
          projects: stripSampleIds(dbObj.projects),
          unoSuballocations: stripSampleIds(dbObj.unoSuballocations),
          doBooks: stripSampleIds(dbObj.doBooks),
          doIssues: stripSampleIds(dbObj.doIssues),
          challans: stripSampleIds(dbObj.challans),
          foodDealers: stripSampleIds(dbObj.foodDealers),
          omsDealers: stripSampleIds(dbObj.omsDealers),
          chairmen: stripSampleIds(dbObj.chairmen),
          fireServices: stripSampleIds(dbObj.fireServices),
          rates: stripSampleIds(dbObj.rates),
          reportMemos: cleanedMemos,
        };
        localStorage.setItem(PURGE_SAMPLE_MIGRATION_KEY, '1');
      }

      const grEnrichRes = enrichGrPuja2026Database(dbObj);
      if (grEnrichRes.updatedCount > 0) {
        savePendingPushFlag(true);
      }

      return reconcileChallansAndDOs(grEnrichRes.db);
    }
  } catch {
    // ignore storage parse failure
  }
  const initial = createEmptyAllocationDatabase();
  try {
    localStorage.setItem(PORTRAIT_MIGRATION_KEY, '1');
    localStorage.setItem(CLEAN_TITLES_MIGRATION_KEY, '1');
    localStorage.setItem(PURGE_SAMPLE_MIGRATION_KEY, '1');
    localStorage.setItem(MONTHLY_NO_COPY_MIGRATION_KEY, '1');
    localStorage.setItem(CHALLAN_SIGN_EQUAL_MIGRATION_KEY, '1');
    localStorage.setItem(ALLOC_ORDER_V2_MIGRATION_KEY, '1');
    localStorage.setItem(EXISTING_BILLS_WITHDRAWN_MIGRATION_KEY, '1');
    localStorage.setItem(STORAGE_DB_KEY, JSON.stringify(initial));
  } catch {
    // ignore quota error
  }
  return initial;
}

function normalizeHydratedDatabase(
  parsed: Partial<AllocationDatabase>,
  fallbackOfficer: OfficerProfileSettings
): AllocationDatabase {
  const emptyBase = createEmptyAllocationDatabase();
  const officer: OfficerProfileSettings = {
    ...DEFAULT_OFFICER_PROFILE,
    ...fallbackOfficer,
    ...(parsed.officer || {}),
    lsdNames:
      Array.isArray(parsed.officer?.lsdNames) && parsed.officer.lsdNames.length > 0
        ? parsed.officer.lsdNames
        : [...DEFAULT_LSD_NAMES],
  };
  const defaultTpls = createDefaultTemplatesMap(officer);
  const mergedTemplates = { ...defaultTpls };
  for (const item of REPORT_TEMPLATE_CATALOG) {
    if (parsed.templates?.[item.id]) {
      mergedTemplates[item.id] = {
        ...defaultTpls[item.id],
        ...parsed.templates[item.id],
      };
    }
  }
  const hydratedBase: AllocationDatabase = {
    ...emptyBase,
    ...parsed,
    millers: Array.isArray(parsed.millers) ? parsed.millers : [],
    allocOrderForms: parsed.allocOrderForms || {},
    lsdReceiptSectors:
      Array.isArray(parsed.lsdReceiptSectors) && parsed.lsdReceiptSectors.length > 0
        ? parsed.lsdReceiptSectors
        : [...DEFAULT_LSD_RECEIPT_SECTORS],
    lsdKhamars: Array.isArray(parsed.lsdKhamars) ? parsed.lsdKhamars : [],
    lsdDeliveries: Array.isArray(parsed.lsdDeliveries) ? parsed.lsdDeliveries : [],
    lsdEmptyBags: Array.isArray(parsed.lsdEmptyBags) ? parsed.lsdEmptyBags : [],
    lsdSettings: {
      ...DEFAULT_LSD_SETTINGS,
      ...(parsed.lsdSettings || {}),
    },
    accounts: ensureAccountsData(parsed.accounts, officer),
    accountTransactions: Array.isArray(parsed.accountTransactions)
      ? parsed.accountTransactions
      : [],
    accountBudgets: Array.isArray(parsed.accountBudgets) ? parsed.accountBudgets : [],
    officer,
    templates: mergedTemplates,
    letterTemplates:
      Array.isArray(parsed.letterTemplates) && parsed.letterTemplates.length > 0
        ? parsed.letterTemplates
        : createDefaultLetterTemplates(officer),
    savedLetters: Array.isArray(parsed.savedLetters) ? parsed.savedLetters : [],
    officialArchives: Array.isArray(parsed.officialArchives) ? parsed.officialArchives : [],
  };
  const grEnrichRes = enrichGrPuja2026Database(hydratedBase);
  if (grEnrichRes.updatedCount > 0) {
    savePendingPushFlag(true);
  }
  return reconcileChallansAndDOs(grEnrichRes.db);
}

function loadInitialSheetsConfig(): AllocationSheetsConfig {
  const defaults: AllocationSheetsConfig = {
    enabled: true,
    spreadsheetId: DEFAULT_ALLOCATION_SPREADSHEET_ID,
    spreadsheetName: 'food office register all task',
    sourceSpreadsheetId: SOURCE_DATA_SPREADSHEET_ID,
    sourceSpreadsheetName: '',
    challanSpreadsheetId: '',
    challanSpreadsheetName: '',
    challanAppsScriptUrl: '',
    appsScriptUrl: DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
    apiSecret: '',
    autoSync: true,
    lastSyncStatus: 'idle',
    importedSourceIds: [],
  };

  let parsed: Partial<AllocationSheetsConfig> | null = null;
  try {
    const raw = localStorage.getItem(STORAGE_SHEETS_KEY);
    if (raw) parsed = JSON.parse(raw) as Partial<AllocationSheetsConfig>;
  } catch {
    // ignore
  }

  let legacySpreadsheetId = '';
  let legacySpreadsheetName = '';
  let legacyChallanId = '';
  let legacyChallanName = '';
  let legacyAppsScriptUrl = '';
  try {
    const legacyRaw = localStorage.getItem(LEGACY_GRAIN_SHEETS_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as Record<string, unknown>;
      const extDoId = extractSpreadsheetId(String(legacy.externalDoSpreadsheetId || ''));
      const mainId = extractSpreadsheetId(String(legacy.spreadsheetId || ''));
      if (extDoId) {
        legacySpreadsheetId = extDoId;
        legacySpreadsheetName = String(legacy.externalDoSpreadsheetName || '');
      } else if (mainId) {
        legacySpreadsheetId = mainId;
        legacySpreadsheetName = String(legacy.spreadsheetName || '');
      }
      if (extDoId && mainId && extDoId !== mainId) {
        legacyChallanId = mainId;
        legacyChallanName = String(legacy.spreadsheetName || '');
      }
      legacyAppsScriptUrl = String(legacy.appsScriptUrl || '');
    }
  } catch {
    // ignore
  }

  const resolvedMainId =
    extractSpreadsheetId(parsed?.spreadsheetId || legacySpreadsheetId || '') ||
    DEFAULT_ALLOCATION_SPREADSHEET_ID;
  const resolvedMainName =
    parsed?.spreadsheetName ||
    legacySpreadsheetName ||
    (resolvedMainId === DEFAULT_ALLOCATION_SPREADSHEET_ID ? 'food office register all task' : '');
  const resolvedGasUrl =
    String(parsed?.appsScriptUrl || legacyAppsScriptUrl || '').trim() ||
    DEFAULT_ALLOCATION_APPS_SCRIPT_URL;

  return {
    ...defaults,
    ...(parsed || {}),
    enabled: parsed?.enabled ?? true,
    spreadsheetId: resolvedMainId,
    spreadsheetName: resolvedMainName,
    sourceSpreadsheetId:
      extractSpreadsheetId(parsed?.sourceSpreadsheetId || '') || SOURCE_DATA_SPREADSHEET_ID,
    challanSpreadsheetId: parsed?.challanSpreadsheetId || legacyChallanId,
    challanSpreadsheetName: parsed?.challanSpreadsheetName || legacyChallanName,
    appsScriptUrl: resolvedGasUrl,
    autoSync: parsed?.autoSync ?? true,
    importedSourceIds: Array.isArray(parsed?.importedSourceIds) ? parsed.importedSourceIds : [],
  };
}

export interface ActionResult {
  ok: boolean;
  message?: string;
  warning?: string;
  error?: string;
}

export type SheetSyncUiState =
  | 'unlinked'
  | 'syncing'
  | 'synced'
  | 'pending_push'
  | 'needs_auth'
  | 'needs_write_confirm'
  | 'error';

export function useAllocationStore() {
  const [db, setDbState] = useState<AllocationDatabase>(loadInitialDatabase);
  const [sheetsConfig, setSheetsConfig] = useState<AllocationSheetsConfig>(loadInitialSheetsConfig);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleAccessToken, setGoogleAccessToken] = useState<string | null>(() =>
    getGoogleAccessToken()
  );
  const [isGoogleSigningIn, setIsGoogleSigningIn] = useState(false);
  const [googleAuthError, setGoogleAuthError] = useState<string | null>(null);
  const [isSyncingSheets, setIsSyncingSheets] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [hasPendingSheetSync, setHasPendingSheetSync] = useState<boolean>(
    () => loadPendingPushFlag() || loadLocalRevision() > loadSyncedRevision()
  );
  const [snapshots, setSnapshots] = useState<AllocationDbSnapshot[]>(loadInitialSnapshots);
  const [writeConfirmState, setWriteConfirmState] = useState<{
    request: SheetWriteConfirmRequest;
    targetKey: string;
    overrideGasUrl?: string;
    overrideSheetId?: string;
    resolveResult?: (res: ActionResult) => void;
  } | null>(null);

  const dbRef = useRef(db);
  const sheetsConfigRef = useRef(sheetsConfig);
  const tokenRef = useRef(googleAccessToken);
  const initialAutoSyncDoneRef = useRef(false);
  const localRevisionRef = useRef<number>(loadLocalRevision());
  const syncedRevisionRef = useRef<number>(loadSyncedRevision());
  if (loadPendingPushFlag() && localRevisionRef.current <= syncedRevisionRef.current) {
    localRevisionRef.current = syncedRevisionRef.current + 1;
    saveLocalRevision(localRevisionRef.current);
  }
  const lsMirrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lsMirrorPendingDbRef = useRef<AllocationDatabase | null>(null);
  const autoPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryAttemptRef = useRef<number>(0);
  const isPushingRef = useRef(false);
  const pendingAutoPushRef = useRef(false);
  const touchedMainChallansRef = useRef(false);
  const hadNonEmptyDbRef = useRef(hasDatabaseContent(db));
  const deletedChallanKeysRef = useRef<Set<string>>(loadDeletedChallanKeys());
  const deletedSyncKeysRef = useRef<Set<string>>(loadDeletedSyncKeys());
  const baselineMapRef = useRef<Record<string, string> | null>(loadSyncedBaselineMap());
  const snapshotsRef = useRef<AllocationDbSnapshot[]>(snapshots);
  const idbHydrationPromiseRef = useRef<Promise<void> | null>(null);
  const initialRemotePullDoneRef = useRef(false);

  const flushLocalStorageMirror = useCallback(() => {
    if (lsMirrorTimerRef.current) {
      clearTimeout(lsMirrorTimerRef.current);
      lsMirrorTimerRef.current = null;
    }
    const pendingDb = lsMirrorPendingDbRef.current;
    if (pendingDb) {
      lsMirrorPendingDbRef.current = null;
      persistActiveDbToLocalStorage(pendingDb);
    }
    flushNativePhoneStorageWrites();
  }, []);

  const setDb = useCallback(
    (
      updater: React.SetStateAction<AllocationDatabase>,
      opts?: { markClean?: boolean; skipBump?: boolean }
    ) => {
      const prev = dbRef.current;
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return;
      dbRef.current = next;
      if (hasDatabaseContent(next)) {
        hadNonEmptyDbRef.current = true;
      }
      if (!opts?.skipBump) {
        localRevisionRef.current += 1;
        saveLocalRevision(localRevisionRef.current);
        if (!opts?.markClean) {
          const tombstoneChanged = syncDeletedTombstonesDelta(
            prev,
            next,
            deletedSyncKeysRef.current,
            deletedChallanKeysRef.current
          );
          if (tombstoneChanged) {
            persistDeletedChallanKeys(deletedChallanKeysRef.current, deletedSyncKeysRef.current);
          }
        }
      }
      const isClean = Boolean(opts?.markClean);
      if (isClean) {
        syncedRevisionRef.current = localRevisionRef.current;
        saveSyncedRevision(syncedRevisionRef.current);
        savePendingPushFlag(false);
        setHasPendingSheetSync(false);
        retryAttemptRef.current = 0;
      } else if (!opts?.skipBump) {
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        retryAttemptRef.current = 0;
      }
      // Write immediately to non-blocking IndexedDB + native phone storage; mirror to localStorage off the main tap path
      void saveDurableDbRecord(next, localRevisionRef.current);
      void saveDurableSyncMeta({
        pendingPush: !isClean && (loadPendingPushFlag() || localRevisionRef.current > syncedRevisionRef.current),
        syncedRevision: syncedRevisionRef.current,
      });
      setDbState(next);
    },
    []
  );

  const getLsdOfflineOrSyncWarning = useCallback((): string | undefined => {
    const cfg = sheetsConfigRef.current;
    const tId = extractSpreadsheetId(cfg.spreadsheetId);
    const gUrl = String(cfg.appsScriptUrl || '').trim();
    const hasAuthOrGas = Boolean(gUrl || ((tokenRef.current || getGoogleAccessToken()) && tId));
    const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;
    const confirmed = hasEffectiveWriteConfirmation(cfg, tId, gUrl, hasData);
    if (cfg.autoSync === false) {
      return 'অটো-সিঙ্ক বন্ধ থাকায় এন্ট্রিটি শুধু অ্যাপে আছে; Google Sheet-এ পাঠাতে "শিটে সেভ করুন" চাপুন।';
    }
    if (!tId && !gUrl) {
      return 'মূল Google Sheet সংযুক্ত না থাকায় এন্ট্রিটি শুধু অ্যাপে আছে।';
    }
    if (!hasAuthOrGas) {
      return 'অ্যাপে স্থায়ীভাবে সেভ হয়েছে। Google Sheet-এ পাঠাতে Google Sign-In করুন অথবা Apps Script URL যুক্ত করুন।';
    }
    if (!confirmed) {
      return 'অ্যাপে স্থায়ীভাবে সেভ হয়েছে। Google Sheet-এ অটো-সিঙ্ক চালু করতে উপরের "এখনই Google Sheet-এ সেভ করুন" বাটনে একবার নিশ্চিত করুন।';
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return 'অফলাইনে থাকায় ডেটা অ্যাপে নিরাপদভাবে সেভ হয়েছে; ইন্টারনেট সংযোগ পেলেই স্বয়ংক্রিয়ভাবে শিটে সিঙ্ক হবে।';
    }
    return undefined;
  }, []);

  const recordAutoSnapshot = useCallback((targetDb: AllocationDatabase, reason: string) => {
    if (!hasDatabaseContent(targetDb)) return;
    const snap: AllocationDbSnapshot = {
      id: uid('snap'),
      createdAt: new Date().toISOString(),
      reason,
      challanCount: targetDb.challans.length,
      doCount: targetDb.doIssues.length,
      db: targetDb,
    };
    setSnapshots((prev) => {
      const latest = prev[0];
      if (
        latest &&
        latest.challanCount === snap.challanCount &&
        latest.doCount === snap.doCount &&
        latest.reason === snap.reason &&
        Date.now() - new Date(latest.createdAt).getTime() < 5000
      ) {
        return prev;
      }
      const next = [snap, ...prev].slice(0, 12);
      snapshotsRef.current = next;
      persistSnapshots(next);
      return next;
    });
  }, []);

  useEffect(() => {
    dbRef.current = db;
    if (hasDatabaseContent(db)) {
      hadNonEmptyDbRef.current = true;
    }
  }, [db]);

  useEffect(() => {
    snapshotsRef.current = snapshots;
  }, [snapshots]);

  useEffect(() => {
    sheetsConfigRef.current = sheetsConfig;
  }, [sheetsConfig]);

  useEffect(() => {
    tokenRef.current = googleAccessToken;
  }, [googleAccessToken]);

  useEffect(() => {
    lsMirrorPendingDbRef.current = db;
    if (lsMirrorTimerRef.current) {
      clearTimeout(lsMirrorTimerRef.current);
    }
    lsMirrorTimerRef.current = setTimeout(() => {
      lsMirrorTimerRef.current = null;
      const target = lsMirrorPendingDbRef.current;
      if (!target) return;
      lsMirrorPendingDbRef.current = null;
      const wIdle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void })
        .requestIdleCallback;
      if (typeof wIdle === 'function') {
        wIdle(() => persistActiveDbToLocalStorage(target), { timeout: 1200 });
      } else {
        persistActiveDbToLocalStorage(target);
      }
    }, 520);
    return () => {
      if (lsMirrorTimerRef.current) {
        clearTimeout(lsMirrorTimerRef.current);
        lsMirrorTimerRef.current = null;
      }
    };
  }, [db]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const onHiddenOrLeave = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalStorageMirror();
      }
    };
    window.addEventListener('pagehide', flushLocalStorageMirror);
    window.addEventListener('beforeunload', flushLocalStorageMirror);
    document.addEventListener('visibilitychange', onHiddenOrLeave);
    return () => {
      flushLocalStorageMirror();
      window.removeEventListener('pagehide', flushLocalStorageMirror);
      window.removeEventListener('beforeunload', flushLocalStorageMirror);
      document.removeEventListener('visibilitychange', onHiddenOrLeave);
    };
  }, [flushLocalStorageMirror]);

  useEffect(() => {
    if (!idbHydrationPromiseRef.current) {
      idbHydrationPromiseRef.current = (async () => {
        try {
          const [idbRec, idbMeta, idbSnaps, idbBaseline, idbDeleted] = await Promise.all([
            loadDurableDbRecord(),
            loadDurableSyncMeta(),
            loadDurableSnapshots(),
            loadDurableSyncBaseline(),
            loadDurableDeletedKeys(),
          ]);

          if (idbBaseline && (!baselineMapRef.current || Object.keys(idbBaseline).length >= Object.keys(baselineMapRef.current).length)) {
            baselineMapRef.current = idbBaseline;
          } else if (baselineMapRef.current) {
            void saveDurableSyncBaseline(baselineMapRef.current);
          }

          if (idbDeleted) {
            let mergedDeleted = false;
            for (const k of idbDeleted.deletedSyncKeys) {
              if (k && !deletedSyncKeysRef.current.has(k)) {
                deletedSyncKeysRef.current.add(k);
                mergedDeleted = true;
              }
            }
            for (const ck of idbDeleted.deletedChallanKeys) {
              if (ck && !deletedChallanKeysRef.current.has(ck)) {
                deletedChallanKeysRef.current.add(ck);
                mergedDeleted = true;
              }
            }
            if (mergedDeleted) {
              persistDeletedChallanKeys(deletedChallanKeysRef.current, deletedSyncKeysRef.current);
            }
          }

          if (idbSnaps.length > 0) {
            setSnapshots((prev) => {
              const nextSnaps =
                idbSnaps.length >= prev.length
                  ? idbSnaps
                  : [...prev, ...idbSnaps.filter((s) => !new Set(prev.map((x) => x.id)).has(s.id))].slice(0, 12);
              snapshotsRef.current = nextSnaps;
              return nextSnaps;
            });
          }

          if (idbRec && idbRec.db) {
            const curHasData = hasDatabaseContent(dbRef.current);
            const idbHasData = hasDatabaseContent(idbRec.db);
            const idbIsNewer =
              idbRec.revision > localRevisionRef.current ||
              (!curHasData && idbHasData);

            if (idbIsNewer) {
              const restored = normalizeHydratedDatabase(idbRec.db, dbRef.current.officer);
              localRevisionRef.current = Math.max(localRevisionRef.current, idbRec.revision, 1);
              saveLocalRevision(localRevisionRef.current);

              const resolvedSyncedRev = Math.max(
                syncedRevisionRef.current,
                idbMeta?.syncedRevision ?? 0
              );
              syncedRevisionRef.current = resolvedSyncedRev;
              saveSyncedRevision(resolvedSyncedRev);

              const pending =
                Boolean(idbMeta?.pendingPush) ||
                loadPendingPushFlag() ||
                localRevisionRef.current > resolvedSyncedRev ||
                deletedSyncKeysRef.current.size > 0 ||
                deletedChallanKeysRef.current.size > 0;
              savePendingPushFlag(pending);
              setHasPendingSheetSync(pending);
              hadNonEmptyDbRef.current = hadNonEmptyDbRef.current || hasDatabaseContent(restored);
              dbRef.current = restored;
              lsMirrorPendingDbRef.current = restored;
              flushLocalStorageMirror();
              setDbState(restored);
            } else {
              if (idbMeta) {
                if (idbMeta.syncedRevision > syncedRevisionRef.current) {
                  syncedRevisionRef.current = idbMeta.syncedRevision;
                  saveSyncedRevision(idbMeta.syncedRevision);
                }
                if (idbMeta.pendingPush && !loadPendingPushFlag()) {
                  savePendingPushFlag(true);
                  setHasPendingSheetSync(true);
                }
              }
              void saveDurableDbRecord(dbRef.current, localRevisionRef.current);
            }
          } else {
            void saveDurableDbRecord(dbRef.current, localRevisionRef.current);
            void saveDurableSyncMeta({
              pendingPush:
                loadPendingPushFlag() || localRevisionRef.current > syncedRevisionRef.current,
              syncedRevision: syncedRevisionRef.current,
            });
          }
        } catch {
          // ignore IDB hydration failures
        }
      })();
    }
  }, [flushLocalStorageMirror]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SHEETS_KEY, JSON.stringify(sheetsConfig));
    } catch {
      // ignore storage quota errors
    }
  }, [sheetsConfig]);

  useEffect(() => {
    const unsub = initGoogleAuth(
      (user, token) => {
        setGoogleUser(user);
        setGoogleAccessToken(token);
      },
      () => {
        setGoogleUser(null);
        setGoogleAccessToken(null);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (localStorage.getItem('khaddo_boraddo_seed_loaded') === '1') return;
    if (hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current) {
      localStorage.setItem('khaddo_boraddo_seed_loaded', '1');
      return;
    }
    fetch('/web-seed.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((seed) => {
        if (!seed || typeof seed !== 'object') return;
        if (hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current) {
          localStorage.setItem('khaddo_boraddo_seed_loaded', '1');
          return;
        }
        if (seed.db && typeof seed.db === 'object') {
          setDb(
            (prev) => (hasDatabaseContent(prev) ? prev : { ...prev, ...seed.db }),
            { markClean: true, skipBump: true }
          );
        }
        if (seed.sheetsConfig && typeof seed.sheetsConfig === 'object') {
          setSheetsConfig((prev) => ({ ...prev, ...seed.sheetsConfig }));
        }
        localStorage.setItem('khaddo_boraddo_seed_loaded', '1');
      })
      .catch(() => {
        // optional
      });
  }, [setDb]);

  const usageIndex = useMemo(() => {
    const minById = new Map<string, { total: number; used: number; remaining: number }>();
    const dcById = new Map<string, { total: number; used: number; remaining: number }>();

    const fyKeyOf = (dateStr?: string): string => {
      const parsed = dateStr ? parseMonthYear(dateStr) : null;
      return parsed ? fiscalYearLabel(parsed.year, parsed.month) : '';
    };

    const allocatePool = <T extends { id: string; allocationQty: number }>(
      upstreams: Array<{ rec: T; date: string }>,
      downstreams: Array<{ memoKey: string; qty: number; date: string }>,
      getUpstreamMemo: (r: T) => string,
      outMap: Map<string, { total: number; used: number; remaining: number }>,
      isKernelPool = false
    ) => {
      const rQty = isKernelPool ? roundKernel : round3;
      const tol = isKernelPool ? 1e-6 : 0.0005;
      const directUsed = new Map<string, number>();
      const unlinked: Array<{ qty: number; date: string }> = [];

      for (const item of downstreams) {
        if (item.qty <= 0) continue;
        const key = (item.memoKey || '').trim();
        let matched: T | undefined;
        if (key) {
          const nk = normMemoNo(key);
          matched =
            upstreams.find((u) => normMemoNo(getUpstreamMemo(u.rec)) === nk)?.rec ||
            upstreams.find((u) => memosLikelyMatch(getUpstreamMemo(u.rec), key))?.rec;
        }
        if (matched) {
          directUsed.set(matched.id, rQty((directUsed.get(matched.id) || 0) + item.qty));
        } else {
          unlinked.push({ qty: item.qty, date: item.date });
        }
      }

      const sortedUpstreams = [...upstreams].sort((a, b) =>
        (a.date || '').localeCompare(b.date || '')
      );
      const remCap = new Map<string, number>();
      const fifoUsed = new Map<string, number>();
      for (const u of sortedUpstreams) {
        const total = Number(u.rec.allocationQty) || 0;
        const used = directUsed.get(u.rec.id) || 0;
        remCap.set(u.rec.id, Math.max(0, rQty(total - used)));
        fifoUsed.set(u.rec.id, 0);
      }

      for (const item of unlinked) {
        let left = item.qty;
        const itemFy = fyKeyOf(item.date);
        const passList = itemFy
          ? [
              sortedUpstreams.filter((u) => {
                const uFy = fyKeyOf(u.date);
                return !uFy || uFy === itemFy;
              }),
              sortedUpstreams,
            ]
          : [sortedUpstreams];

        for (const candidates of passList) {
          if (left <= tol) break;
          for (const u of candidates) {
            if (left <= tol) break;
            const cap = remCap.get(u.rec.id) || 0;
            if (cap <= tol) continue;
            const take = Math.min(cap, left);
            remCap.set(u.rec.id, rQty(cap - take));
            fifoUsed.set(u.rec.id, rQty((fifoUsed.get(u.rec.id) || 0) + take));
            left = rQty(left - take);
          }
        }
      }

      for (const u of upstreams) {
        const total = rQty(Number(u.rec.allocationQty) || 0);
        const used = rQty((directUsed.get(u.rec.id) || 0) + (fifoUsed.get(u.rec.id) || 0));
        outMap.set(u.rec.id, {
          total,
          used,
          remaining: rQty(total - used),
        });
      }
    };

    const categories = new Set<AllocationCategory>([
      ...db.ministryAllocations.map((m) => m.category),
      ...db.dcAllocations.map((d) => d.category),
    ]);

    for (const category of categories) {
      const meta = CATEGORY_BY_NAME[category];
      if (!meta) continue;
      const hasKernelInCat =
        category === 'কার্নেল' ||
        db.ministryAllocations.some((m) => m.category === category && m.grain === 'কার্নেল');

      const mins = db.ministryAllocations
        .filter((m) => m.category === category)
        .map((rec) => ({ rec, date: rec.memoDate || rec.createdAt }));

      const minDownstreams = meta.requiresDC
        ? db.dcAllocations
            .filter((d) => d.category === category)
            .map((d) => ({
              memoKey: d.ministryMemo,
              qty: Number(d.allocationQty) || 0,
              date: d.dcMemoDate || d.createdAt,
            }))
        : meta.flowType === 'vwb'
          ? db.unoSuballocations
              .filter((u) => u.category === category)
              .map((u) => ({
                memoKey: u.ministryMemo || u.dcMemo,
                qty: Number(u.allocationQty) || 0,
                date: u.unoDate || u.createdAt,
              }))
          : db.dealerSuballocations
              .filter((s) => s.category === category)
              .map((s) => ({
                memoKey: s.sourceMemo,
                qty: Number(s.allocationQty) || 0,
                date: s.unoDate || s.createdAt,
              }));

      allocatePool(mins, minDownstreams, (m) => m.memoNo, minById, hasKernelInCat);

      const dcs = db.dcAllocations
        .filter((d) => d.category === category)
        .map((rec) => ({ rec, date: rec.dcMemoDate || rec.createdAt }));

      const dcDownstreams =
        meta.flowType === 'dealer_oms'
          ? db.dealerSuballocations
              .filter((s) => s.category === category)
              .map((s) => ({
                memoKey: s.sourceMemo,
                qty: Number(s.allocationQty) || 0,
                date: s.unoDate || s.createdAt,
              }))
          : db.unoSuballocations
              .filter((u) => u.category === category)
              .map((u) => ({
                memoKey: u.dcMemo,
                qty: Number(u.allocationQty) || 0,
                date: u.unoDate || u.createdAt,
              }));

      allocatePool(dcs, dcDownstreams, (d) => d.dcMemo, dcById, hasKernelInCat);
    }

    return { minById, dcById };
  }, [db.ministryAllocations, db.dcAllocations, db.unoSuballocations, db.dealerSuballocations]);

  const isKernelSelection = useCallback(
    (category: AllocationCategory, memoHint?: string): boolean => {
      if (category === 'কার্নেল') return true;
      const t = String(memoHint || '').trim();
      if (!t) return false;
      const nt = normMemoNo(t);
      const dcMatch = db.dcAllocations.find(
        (d) =>
          d.category === category &&
          (d.dcMemo === t || (nt && normMemoNo(d.dcMemo) === nt) || memosLikelyMatch(d.dcMemo, t))
      );
      const minMemo = dcMatch ? dcMatch.ministryMemo : t;
      const nm = normMemoNo(minMemo);
      const minMatch = db.ministryAllocations.find(
        (m) =>
          m.category === category &&
          (m.memoNo === minMemo ||
            (nm && normMemoNo(m.memoNo) === nm) ||
            memosLikelyMatch(m.memoNo, minMemo))
      );
      return minMatch?.grain === 'কার্নেল';
    },
    [db.dcAllocations, db.ministryAllocations]
  );

  const getMinistryUsage = useCallback(
    (category: AllocationCategory, memoNo: string) => {
      const target = (memoNo || '').trim();
      const normTarget = normMemoNo(target);
      const minRec =
        db.ministryAllocations.find((m) => m.category === category && m.memoNo === memoNo) ||
        (normTarget
          ? db.ministryAllocations.find(
              (m) => m.category === category && normMemoNo(m.memoNo) === normTarget
            ) ||
            db.ministryAllocations.find(
              (m) => m.category === category && memosLikelyMatch(m.memoNo, target)
            )
          : undefined);
      if (!minRec) return { total: 0, used: 0, remaining: 0 };
      const g = minRec.category === 'কার্নেল' || minRec.grain === 'কার্নেল' ? 'কার্নেল' : minRec.grain;
      return usageIndex.minById.get(minRec.id) || {
        total: roundByGrain(Number(minRec.allocationQty) || 0, g),
        used: 0,
        remaining: roundByGrain(Number(minRec.allocationQty) || 0, g),
      };
    },
    [db.ministryAllocations, usageIndex]
  );

  const getDCUsage = useCallback(
    (category: AllocationCategory, dcMemo: string) => {
      const target = (dcMemo || '').trim();
      const normTarget = normMemoNo(target);
      const dcRec =
        db.dcAllocations.find((d) => d.category === category && d.dcMemo === dcMemo) ||
        (normTarget
          ? db.dcAllocations.find(
              (d) => d.category === category && normMemoNo(d.dcMemo) === normTarget
            ) ||
            db.dcAllocations.find(
              (d) => d.category === category && memosLikelyMatch(d.dcMemo, target)
            )
          : undefined);
      if (!dcRec) return { total: 0, used: 0, remaining: 0 };
      const g = isKernelSelection(category, dcRec.ministryMemo) ? 'কার্নেল' : undefined;
      return usageIndex.dcById.get(dcRec.id) || {
        total: roundByGrain(Number(dcRec.allocationQty) || 0, g),
        used: 0,
        remaining: roundByGrain(Number(dcRec.allocationQty) || 0, g),
      };
    },
    [db.dcAllocations, isKernelSelection, usageIndex]
  );

  const addMinistryAllocation = useCallback(
    (input: Omit<MinistryAllocation, 'id' | 'createdAt'> & { allowDuplicateMemo?: boolean }): ActionResult => {
      const { allowDuplicateMemo, ...restInput } = input;
      const memo = restInput.memoNo.trim();
      if (!memo) return { ok: false, error: 'মন্ত্রণালয়ের স্মারক নং দিন।' };
      if ((Number(restInput.allocationQty) || 0) <= 0) {
        return { ok: false, error: 'বরাদ্দের পরিমাণ ০-এর বেশি হতে হবে।' };
      }
      const dup = !allowDuplicateMemo && db.ministryAllocations.some(
        (m) => m.category === restInput.category && isSameOrLikelyMemo(m.memoNo, memo)
      );
      if (dup) {
        return { ok: false, error: `স্মারক নং "${memo}" এই খাতে আগেই এন্ট্রি আছে।` };
      }
      const grainHint =
        isKernelGrainOrCategory(restInput.category) || isKernelGrainOrCategory(restInput.grain)
          ? 'কার্নেল'
          : restInput.grain;
      const row: MinistryAllocation = {
        ...restInput,
        memoNo: memo,
        allocationQty: roundByGrain(restInput.allocationQty, grainHint),
        id: uid('min'),
        createdAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        ministryAllocations: [row, ...prev.ministryAllocations],
      }));
      return { ok: true, message: 'মন্ত্রণালয় বরাদ্দ সংরক্ষিত হয়েছে।' };
    },
    [db.ministryAllocations]
  );

  const updateMinistryAllocation = useCallback(
    (
      id: string,
      patch: Partial<Omit<MinistryAllocation, 'id' | 'createdAt' | 'category'>> & {
        allowDuplicateMemo?: boolean;
      }
    ): ActionResult => {
      const existing = db.ministryAllocations.find((m) => m.id === id);
      if (!existing) return { ok: false, error: 'মন্ত্রণালয় বরাদ্দ খুঁজে পাওয়া যায়নি।' };
      const { allowDuplicateMemo, ...restPatch } = patch;
      const grainHint =
        isKernelGrainOrCategory(existing.category) ||
        isKernelGrainOrCategory(restPatch.grain ?? existing.grain)
          ? 'কার্নেল'
          : existing.grain;
      const nextMemo = (restPatch.memoNo ?? existing.memoNo).trim();
      const nextQty = roundByGrain(restPatch.allocationQty ?? existing.allocationQty, grainHint);
      if (!nextMemo) return { ok: false, error: 'মন্ত্রণালয়ের স্মারক নং দিন।' };
      if (nextQty <= 0) return { ok: false, error: 'বরাদ্দের পরিমাণ ০-এর বেশি হতে হবে।' };
      if (
        !allowDuplicateMemo &&
        !isSameOrLikelyMemo(nextMemo, existing.memoNo) &&
        db.ministryAllocations.some(
          (m) => m.id !== id && m.category === existing.category && isSameOrLikelyMemo(m.memoNo, nextMemo)
        )
      ) {
        return { ok: false, error: `স্মারক নং "${nextMemo}" এই খাতে আগেই আছে।` };
      }
      const usage = getMinistryUsage(existing.category, existing.memoNo);
      if (nextQty + qtyToleranceByGrain(grainHint) < usage.used) {
        return {
          ok: false,
          error: `ইতিমধ্যে ${formatBnQty(usage.used, grainHint)} মে.টন ব্যবহৃত হয়েছে; এর চেয়ে কম পরিমাণ দেওয়া যাবে না।`,
        };
      }
      const oldMemo = existing.memoNo;
      const memoChanged = nextMemo !== oldMemo;
      const meta = CATEGORY_BY_NAME[existing.category];
      setDb((prev) => ({
        ...prev,
        ministryAllocations: prev.ministryAllocations.map((m) =>
          m.id === id
            ? {
                ...m,
                ...restPatch,
                memoNo: nextMemo,
                allocationQty: nextQty,
              }
            : m
        ),
        dcAllocations: memoChanged
          ? prev.dcAllocations.map((d) =>
              d.category === existing.category && memosLikelyMatch(d.ministryMemo, oldMemo)
                ? { ...d, ministryMemo: nextMemo }
                : d
            )
          : prev.dcAllocations,
        unoSuballocations: memoChanged
          ? prev.unoSuballocations.map((u) =>
              u.category === existing.category && memosLikelyMatch(u.ministryMemo, oldMemo)
                ? { ...u, ministryMemo: nextMemo }
                : u
            )
          : prev.unoSuballocations,
        dealerSuballocations:
          memoChanged && !meta?.requiresDC
            ? prev.dealerSuballocations.map((s) =>
                s.category === existing.category && memosLikelyMatch(s.sourceMemo, oldMemo)
                  ? { ...s, sourceMemo: nextMemo }
                  : s
              )
            : prev.dealerSuballocations,
        doIssues: memoChanged
          ? prev.doIssues.map((d) =>
              d.category === existing.category && memosLikelyMatch(d.ministryMemo, oldMemo)
                ? { ...d, ministryMemo: nextMemo }
                : d
            )
          : prev.doIssues,
      }));
      return { ok: true, message: 'মন্ত্রণালয় বরাদ্দ হালনাগাদ হয়েছে।' };
    },
    [db.ministryAllocations, getMinistryUsage]
  );

  const deleteMinistryAllocation = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      ministryAllocations: prev.ministryAllocations.filter((m) => m.id !== id),
    }));
  }, []);

  const addDCAllocation = useCallback(
    (
      input: Omit<DCAllocation, 'id' | 'createdAt'> & { allowDuplicateMemo?: boolean },
      attachedProjects?: Array<Omit<ProjectEntry, 'id' | 'category' | 'dcMemo' | 'createdAt'>>
    ): ActionResult => {
      const { allowDuplicateMemo, ...restInput } = input;
      const mMemo = restInput.ministryMemo.trim();
      const dcMemo = restInput.dcMemo.trim();
      const kernelHint = isKernelSelection(restInput.category, mMemo) ? 'কার্নেল' : undefined;
      const qty = roundByGrain(restInput.allocationQty, kernelHint);
      if (!mMemo || !dcMemo || !restInput.dcMemoDate || qty <= 0) {
        return { ok: false, error: 'মন্ত্রণালয় স্মারক, ডিসি স্মারক, তারিখ ও পরিমাণ সবগুলো পূরণ করুন।' };
      }
      const dup = !allowDuplicateMemo && db.dcAllocations.some(
        (d) => d.category === restInput.category && isSameOrLikelyMemo(d.dcMemo, dcMemo)
      );
      if (dup) {
        return { ok: false, error: `ডিসি স্মারক "${dcMemo}" এই খাতে আগেই আছে।` };
      }
      const usage = getMinistryUsage(restInput.category, mMemo);
      if (qty > usage.remaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `মন্ত্রণালয় অবশিষ্ট ব্যালেন্স (${formatBnQty(usage.remaining, kernelHint)} মে.টন) এর চেয়ে বেশি ডিসি বরাদ্দ দেওয়া যাবে না।`,
        };
      }
      const now = new Date().toISOString();
      const dcRow: DCAllocation = {
        ...restInput,
        ministryMemo: mMemo,
        dcMemo,
        allocationQty: qty,
        comment: restInput.comment?.trim() || undefined,
        id: uid('dc'),
        createdAt: now,
      };
      const newProjects: ProjectEntry[] = (attachedProjects || []).map((p) => ({
        ...p,
        id: uid('prj'),
        category: restInput.category,
        dcMemo,
        allocationQty: roundByGrain(p.allocationQty, kernelHint),
        comment: p.comment?.trim() || undefined,
        createdAt: now,
      }));
      setDb((prev) => ({
        ...prev,
        dcAllocations: [dcRow, ...prev.dcAllocations],
        projects: [...newProjects, ...prev.projects],
      }));
      return {
        ok: true,
        message:
          newProjects.length > 0
            ? `ডিসি বরাদ্দ ও ${toBnDigits(newProjects.length)}টি প্রকল্প সংরক্ষিত হয়েছে।`
            : 'ডিসি বরাদ্দ সংরক্ষিত হয়েছে।',
      };
    },
    [db.dcAllocations, getMinistryUsage, isKernelSelection]
  );

  const updateDCAllocation = useCallback(
    (
      id: string,
      patch: Partial<Omit<DCAllocation, 'id' | 'createdAt' | 'category'>> & {
        allowDuplicateMemo?: boolean;
      }
    ): ActionResult => {
      const existing = db.dcAllocations.find((d) => d.id === id);
      if (!existing) return { ok: false, error: 'ডিসি বরাদ্দ খুঁজে পাওয়া যায়নি।' };
      const { allowDuplicateMemo, ...restPatch } = patch;
      const nextMinMemo = (restPatch.ministryMemo ?? existing.ministryMemo).trim();
      const nextDcMemo = (restPatch.dcMemo ?? existing.dcMemo).trim();
      const nextDate = (restPatch.dcMemoDate ?? existing.dcMemoDate).trim();
      const kernelHint = isKernelSelection(existing.category, nextMinMemo) ? 'কার্নেল' : undefined;
      const nextQty = roundByGrain(restPatch.allocationQty ?? existing.allocationQty, kernelHint);
      if (!nextMinMemo || !nextDcMemo || !nextDate || nextQty <= 0) {
        return { ok: false, error: 'মন্ত্রণালয় স্মারক, ডিসি স্মারক, তারিখ ও পরিমাণ সবগুলো পূরণ করুন।' };
      }
      if (
        !allowDuplicateMemo &&
        !isSameOrLikelyMemo(nextDcMemo, existing.dcMemo) &&
        db.dcAllocations.some(
          (d) => d.id !== id && d.category === existing.category && isSameOrLikelyMemo(d.dcMemo, nextDcMemo)
        )
      ) {
        return { ok: false, error: `ডিসি স্মারক "${nextDcMemo}" এই খাতে আগেই আছে।` };
      }
      const minUsage = getMinistryUsage(existing.category, nextMinMemo);
      const effectiveRemaining = memosLikelyMatch(nextMinMemo, existing.ministryMemo)
        ? roundByGrain(minUsage.remaining + existing.allocationQty, kernelHint)
        : minUsage.remaining;
      if (nextQty > effectiveRemaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `মন্ত্রণালয় অবশিষ্ট ব্যালেন্স (${formatBnQty(effectiveRemaining, kernelHint)} মে.টন) এর চেয়ে বেশি ডিসি বরাদ্দ দেওয়া যাবে না।`,
        };
      }
      const dcUsage = getDCUsage(existing.category, existing.dcMemo);
      if (nextQty + qtyToleranceByGrain(kernelHint) < dcUsage.used) {
        return {
          ok: false,
          error: `ইতিমধ্যে ${formatBnQty(dcUsage.used, kernelHint)} মে.টন উপবরাদ্দ হয়েছে; এর চেয়ে কম পরিমাণ দেওয়া যাবে না।`,
        };
      }
      const oldDcMemo = existing.dcMemo;
      const dcChanged = nextDcMemo !== oldDcMemo;
      const meta = CATEGORY_BY_NAME[existing.category];
      setDb((prev) => ({
        ...prev,
        dcAllocations: prev.dcAllocations.map((d) =>
          d.id === id
            ? {
                ...d,
                ministryMemo: nextMinMemo,
                dcMemo: nextDcMemo,
                dcMemoDate: nextDate,
                allocationQty: nextQty,
                comment:
                  patch.comment !== undefined ? patch.comment.trim() || undefined : d.comment,
                ...(patch.scannedLetterId !== undefined
                  ? { scannedLetterId: patch.scannedLetterId }
                  : {}),
              }
            : d
        ),
        projects: dcChanged
          ? prev.projects.map((p) =>
              p.category === existing.category && memosLikelyMatch(p.dcMemo, oldDcMemo)
                ? { ...p, dcMemo: nextDcMemo }
                : p
            )
          : prev.projects,
        unoSuballocations: dcChanged
          ? prev.unoSuballocations.map((u) =>
              u.category === existing.category && memosLikelyMatch(u.dcMemo, oldDcMemo)
                ? { ...u, dcMemo: nextDcMemo, ministryMemo: nextMinMemo }
                : u
            )
          : prev.unoSuballocations,
        dealerSuballocations:
          dcChanged && meta?.requiresDC
            ? prev.dealerSuballocations.map((s) =>
                s.category === existing.category && memosLikelyMatch(s.sourceMemo, oldDcMemo)
                  ? { ...s, sourceMemo: nextDcMemo }
                  : s
              )
            : prev.dealerSuballocations,
        doIssues: dcChanged
          ? prev.doIssues.map((d) =>
              d.category === existing.category && memosLikelyMatch(d.dcMemo, oldDcMemo)
                ? { ...d, dcMemo: nextDcMemo, ministryMemo: nextMinMemo }
                : d
            )
          : prev.doIssues,
      }));
      return { ok: true, message: 'ডিসি বরাদ্দ হালনাগাদ হয়েছে।' };
    },
    [db.dcAllocations, getDCUsage, getMinistryUsage]
  );

  const deleteDCAllocation = useCallback((id: string) => {
    setDb((prev) => {
      const target = prev.dcAllocations.find((d) => d.id === id);
      return {
        ...prev,
        dcAllocations: prev.dcAllocations.filter((d) => d.id !== id),
        projects: target
          ? prev.projects.filter((p) => !(p.category === target.category && p.dcMemo === target.dcMemo))
          : prev.projects,
      };
    });
  }, []);

  const addProjectsToDC = useCallback(
    (
      category: AllocationCategory,
      dcMemo: string,
      entries: Array<Omit<ProjectEntry, 'id' | 'category' | 'dcMemo' | 'createdAt'>>
    ): ActionResult => {
      if (!dcMemo) return { ok: false, error: 'ডিসি স্মারক নির্বাচন করুন।' };
      if (!entries.length) return { ok: false, error: 'কমপক্ষে ১টি প্রকল্প যোগ করুন।' };
      const now = new Date().toISOString();
      const rows: ProjectEntry[] = entries.map((p) => ({
        ...p,
        id: uid('prj'),
        category,
        dcMemo,
        allocationQty: round3(p.allocationQty),
        comment: p.comment?.trim() || undefined,
        createdAt: now,
      }));
      setDb((prev) => ({
        ...prev,
        projects: [...rows, ...prev.projects],
      }));
      return { ok: true, message: `${toBnDigits(rows.length)}টি প্রকল্প যোগ হয়েছে।` };
    },
    []
  );

  const updateProject = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          ProjectEntry,
          'projectNo' | 'projectName' | 'presidentName' | 'unionName' | 'allocationQty' | 'comment'
        >
      >
    ): ActionResult => {
      const existing = db.projects.find((p) => p.id === id);
      if (!existing) return { ok: false, error: 'প্রকল্প খুঁজে পাওয়া যায়নি।' };
      const nextQty = round3(patch.allocationQty ?? existing.allocationQty);
      if (nextQty <= 0) return { ok: false, error: 'প্রকল্পের পরিমাণ ০-এর বেশি হতে হবে।' };
      const nextNo = (patch.projectNo ?? existing.projectNo).trim() || existing.projectNo;
      const nextName = (patch.projectName ?? existing.projectName).trim();
      const nextPres = (patch.presidentName ?? existing.presidentName).trim();
      const nextUnion = (patch.unionName ?? existing.unionName).trim() || existing.unionName;
      const matchesOldProj = (cat: AllocationCategory, dcMemo: string, projNo?: string) =>
        cat === existing.category &&
        memosLikelyMatch(dcMemo, existing.dcMemo) &&
        normMemoNo(projNo || '') === normMemoNo(existing.projectNo);

      setDb((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === id
            ? {
                ...p,
                projectNo: nextNo,
                projectName: nextName,
                presidentName: nextPres,
                unionName: nextUnion,
                allocationQty: nextQty,
                comment:
                  patch.comment !== undefined ? patch.comment.trim() || undefined : p.comment,
              }
            : p
        ),
        unoSuballocations: prev.unoSuballocations.map((u) =>
          matchesOldProj(u.category, u.dcMemo, u.projectNo)
            ? {
                ...u,
                projectNo: nextNo,
                projectName: nextName || u.projectName,
              }
            : u
        ),
        doIssues: prev.doIssues.map((d) =>
          matchesOldProj(d.category, d.dcMemo, d.projectNo)
            ? {
                ...d,
                projectNo: nextNo,
              }
            : d
        ),
      }));
      return { ok: true, message: 'প্রকল্পের তথ্য হালনাগাদ হয়েছে।' };
    },
    [db.projects]
  );

  const deleteProject = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      projects: prev.projects.filter((p) => p.id !== id),
    }));
  }, []);

  const transferProject = useCallback(
    (
      id: string,
      target: { category?: AllocationCategory; dcMemo: string }
    ): ActionResult => {
      const existing = db.projects.find((p) => p.id === id);
      if (!existing) return { ok: false, error: 'প্রকল্প খুঁজে পাওয়া যায়নি।' };
      const targetCat = target.category || existing.category;
      const targetMeta = CATEGORY_BY_NAME[targetCat];
      if (!targetMeta?.supportsProjects) {
        return { ok: false, error: 'নির্বাচিত খাতে প্রকল্প স্থানান্তরযোগ্য নয়।' };
      }
      const nextDcMemo = target.dcMemo.trim();
      if (!nextDcMemo) {
        return { ok: false, error: 'লক্ষ্য ডিসি স্মারক নির্বাচন করুন।' };
      }
      const hasDc = db.dcAllocations.some(
        (d) =>
          d.category === targetCat &&
          (normMemoNo(d.dcMemo) === normMemoNo(nextDcMemo) || memosLikelyMatch(d.dcMemo, nextDcMemo))
      );
      if (!hasDc) {
        return { ok: false, error: `${targetCat} খাতে "${toBnDigits(nextDcMemo)}" ডিসি স্মারক পাওয়া যায়নি।` };
      }
      setDb((prev) => ({
        ...prev,
        projects: prev.projects.map((p) =>
          p.id === id ? { ...p, category: targetCat, dcMemo: nextDcMemo } : p
        ),
      }));
      return {
        ok: true,
        message: `প্রকল্প ${toBnDigits(existing.projectNo)} সফলভাবে "${targetCat} (${toBnDigits(nextDcMemo)})"-এ স্থানান্তরিত হয়েছে।`,
      };
    },
    [db.dcAllocations, db.projects]
  );

  const saveDealerSuballocationBatch = useCallback(
    (payload: {
      category: AllocationCategory;
      sourceMemo: string;
      unoMemo: string;
      unoDate: string;
      comment?: string;
      scannedLetterId?: string;
      rows: Array<{
        dealerName: string;
        unionName: string;
        salesCenter: string;
        cardCount: number;
        unusedCards: number;
        openingStock?: number;
        allocationQty: number;
        totalAmount: number;
        taxAmount: number;
        comment?: string;
      }>;
    }): ActionResult => {
      const { category, sourceMemo, unoMemo, unoDate, comment, scannedLetterId, rows } = payload;
      if (!sourceMemo || !unoDate) {
        return { ok: false, error: 'উৎস স্মারক ও তারিখ দিন।' };
      }
      const validRows = rows.filter((r) => Number(r.allocationQty) > 0);
      if (!validRows.length) {
        return { ok: false, error: 'কোনো প্রাপক বা পরিমাণ ০-এর বেশি নয়।' };
      }
      const kernelHint = isKernelSelection(category, sourceMemo) ? 'কার্নেল' : undefined;
      const totalRequested = roundByGrain(
        validRows.reduce((s, r) => s + Number(r.allocationQty), 0),
        kernelHint
      );
      const meta = CATEGORY_BY_NAME[category];
      const upstream = meta.requiresDC
        ? getDCUsage(category, sourceMemo)
        : getMinistryUsage(category, sourceMemo);

      if (totalRequested > upstream.remaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `মোট চাহিদা (${formatBnQty(totalRequested, kernelHint)} মে.টন) অবশিষ্ট বরাদ্দের (${formatBnQty(upstream.remaining, kernelHint)} মে.টন) চেয়ে বেশি!`,
        };
      }

      const now = new Date().toISOString();
      const created: DealerSuballocation[] = validRows.map((r) => {
        const effComment = (r.comment ?? comment)?.trim();
        return {
          id: uid('ds'),
          category,
          sourceMemo,
          unoMemo: unoMemo.trim() || sourceMemo,
          unoDate,
          dealerName: r.dealerName,
          unionName: r.unionName,
          salesCenter: r.salesCenter,
          cardCount: Math.round(r.cardCount || 0),
          unusedCards: Math.round(r.unusedCards || 0),
          openingStock: r.openingStock && r.openingStock > 0 ? round3(r.openingStock) : undefined,
          allocationQty: roundByGrain(r.allocationQty, kernelHint),
          totalAmount: round2(r.totalAmount),
          taxAmount: round2(r.taxAmount),
          ...(effComment ? { comment: effComment } : {}),
          ...(scannedLetterId ? { scannedLetterId } : {}),
          createdAt: now,
        };
      });
      setDb((prev) => ({
        ...prev,
        dealerSuballocations: [...created, ...prev.dealerSuballocations],
      }));
      return {
        ok: true,
        message: `${toBnDigits(created.length)} জন প্রাপকের উপবরাদ্দ (${formatBnQty(totalRequested, kernelHint)} মে.টন) সংরক্ষিত হয়েছে।`,
      };
    },
    [getDCUsage, getMinistryUsage, isKernelSelection]
  );

  const updateDealerSuballocation = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          DealerSuballocation,
          'unoMemo' | 'unoDate' | 'dealerName' | 'unionName' | 'allocationQty' | 'comment' | 'scannedLetterId'
        >
      >
    ): ActionResult => {
      const existing = db.dealerSuballocations.find((r) => r.id === id);
      if (!existing) return { ok: false, error: 'উপবরাদ্দ রেকর্ড পাওয়া যায়নি।' };
      const kernelHint = isKernelSelection(existing.category, existing.sourceMemo) ? 'কার্নেল' : undefined;
      const nextQty = roundByGrain(patch.allocationQty ?? existing.allocationQty, kernelHint);
      if (nextQty <= 0) return { ok: false, error: 'বরাদ্দ পরিমাণ ০-এর বেশি হতে হবে।' };
      const meta = CATEGORY_BY_NAME[existing.category];
      const upstream = meta.requiresDC
        ? getDCUsage(existing.category, existing.sourceMemo)
        : getMinistryUsage(existing.category, existing.sourceMemo);
      const effectiveRemaining = roundByGrain(upstream.remaining + existing.allocationQty, kernelHint);
      if (nextQty > effectiveRemaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `অবশিষ্ট বরাদ্দ (${formatBnQty(effectiveRemaining, kernelHint)} মে.টন) এর চেয়ে বেশি পরিমাণ দেওয়া যাবে না।`,
        };
      }
      const rate = db.rates.find((r) => r.category === existing.category);
      const nextTotal =
        rate && rate.unitPrice > 0
          ? round2(nextQty * rate.unitPrice)
          : existing.allocationQty > 0
            ? round2((existing.totalAmount / existing.allocationQty) * nextQty)
            : existing.totalAmount;
      const nextTax =
        rate && rate.taxRate > 0
          ? round2(nextQty * rate.taxRate)
          : existing.allocationQty > 0
            ? round2((existing.taxAmount / existing.allocationQty) * nextQty)
            : existing.taxAmount;
      setDb((prev) => ({
        ...prev,
        dealerSuballocations: prev.dealerSuballocations.map((r) =>
          r.id === id
            ? {
                ...r,
                unoMemo: (patch.unoMemo ?? r.unoMemo).trim() || r.sourceMemo,
                unoDate: (patch.unoDate ?? r.unoDate).trim() || r.unoDate,
                dealerName: (patch.dealerName ?? r.dealerName).trim() || r.dealerName,
                unionName: (patch.unionName ?? r.unionName).trim() || r.unionName,
                allocationQty: nextQty,
                totalAmount: nextTotal,
                taxAmount: nextTax,
                comment:
                  patch.comment !== undefined ? patch.comment.trim() || undefined : r.comment,
                ...(patch.scannedLetterId !== undefined
                  ? { scannedLetterId: patch.scannedLetterId }
                  : {}),
              }
            : r
        ),
      }));
      return { ok: true, message: 'উপবরাদ্দ হালনাগাদ হয়েছে।' };
    },
    [db.dealerSuballocations, db.rates, getDCUsage, getMinistryUsage, isKernelSelection]
  );

  const deleteDealerSuballocation = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      dealerSuballocations: prev.dealerSuballocations.filter((r) => r.id !== id),
    }));
  }, []);

  const saveUNOSuballocationBatch = useCallback(
    (payload: {
      category: AllocationCategory;
      sourceMemo: string;
      unoMemo: string;
      unoDate: string;
      comment?: string;
      scannedLetterId?: string;
      rows: Array<{
        unionName: string;
        recipientName: string;
        projectNo?: string;
        projectName?: string;
        allocationQty: number;
        comment?: string;
      }>;
    }): ActionResult => {
      const { category, sourceMemo, unoMemo, unoDate, comment, scannedLetterId, rows } = payload;
      if (!sourceMemo || !unoMemo.trim() || !unoDate) {
        return { ok: false, error: 'স্মারক নং, ইউএনও স্মারক ও তারিখ সবগুলো দিন।' };
      }
      const validRows = rows.filter((r) => Number(r.allocationQty) > 0);
      if (!validRows.length) {
        return { ok: false, error: 'কোনো বরাদ্দ পরিমাণ ০-এর বেশি নয়।' };
      }
      const kernelHint = isKernelSelection(category, sourceMemo) ? 'কার্নেল' : undefined;
      const totalReq = roundByGrain(
        validRows.reduce((s, r) => s + Number(r.allocationQty), 0),
        kernelHint
      );
      const meta = CATEGORY_BY_NAME[category];
      const upstream = meta.requiresDC
        ? getDCUsage(category, sourceMemo)
        : getMinistryUsage(category, sourceMemo);

      if (totalReq > upstream.remaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `মোট উপবরাদ্দ (${formatBnQty(totalReq, kernelHint)} মে.টন) অবশিষ্ট বরাদ্দের (${formatBnQty(upstream.remaining, kernelHint)} মে.টন) চেয়ে বেশি!`,
        };
      }

      const dcRec = meta.requiresDC
        ? db.dcAllocations.find(
            (d) => d.category === category && memosLikelyMatch(d.dcMemo, sourceMemo)
          )
        : undefined;
      const now = new Date().toISOString();
      const created: UNOSuballocation[] = validRows.map((r) => {
        const effComment = (r.comment ?? comment)?.trim();
        return {
          id: uid('uno'),
          category,
          ministryMemo: meta.requiresDC ? dcRec?.ministryMemo || '' : sourceMemo,
          dcMemo: meta.requiresDC ? sourceMemo : '',
          unoMemo: unoMemo.trim(),
          unoDate,
          unionName: r.unionName,
          recipientName: r.recipientName,
          projectNo: r.projectNo,
          projectName: r.projectName,
          allocationQty: roundByGrain(r.allocationQty, kernelHint),
          ...(effComment ? { comment: effComment } : {}),
          ...(scannedLetterId ? { scannedLetterId } : {}),
          createdAt: now,
        };
      });
      setDb((prev) => ({
        ...prev,
        unoSuballocations: [...created, ...prev.unoSuballocations],
      }));
      return {
        ok: true,
        message: `${toBnDigits(created.length)} টি ইউএনও উপবরাদ্দ (${formatBnQty(totalReq, kernelHint)} মে.টন) সংরক্ষিত হয়েছে।`,
      };
    },
    [db.dcAllocations, getDCUsage, getMinistryUsage, isKernelSelection]
  );

  const updateUNOSuballocation = useCallback(
    (
      id: string,
      patch: Partial<
        Pick<
          UNOSuballocation,
          'unoMemo' | 'unoDate' | 'unionName' | 'recipientName' | 'allocationQty' | 'comment' | 'scannedLetterId'
        >
      >
    ): ActionResult => {
      const existing = db.unoSuballocations.find((u) => u.id === id);
      if (!existing) return { ok: false, error: 'উপবরাদ্দ রেকর্ড পাওয়া যায়নি।' };
      const meta = CATEGORY_BY_NAME[existing.category];
      const sourceMemo = meta.requiresDC ? existing.dcMemo : existing.ministryMemo;
      const kernelHint = isKernelSelection(existing.category, sourceMemo) ? 'কার্নেল' : undefined;
      const nextQty = roundByGrain(patch.allocationQty ?? existing.allocationQty, kernelHint);
      if (nextQty <= 0) return { ok: false, error: 'বরাদ্দ পরিমাণ ০-এর বেশি হতে হবে।' };
      const upstream = meta.requiresDC
        ? getDCUsage(existing.category, sourceMemo)
        : getMinistryUsage(existing.category, sourceMemo);
      const effectiveRemaining = roundByGrain(upstream.remaining + existing.allocationQty, kernelHint);
      if (nextQty > effectiveRemaining + qtyToleranceByGrain(kernelHint)) {
        return {
          ok: false,
          error: `অবশিষ্ট বরাদ্দ (${formatBnQty(effectiveRemaining, kernelHint)} মে.টন) এর চেয়ে বেশি পরিমাণ দেওয়া যাবে না।`,
        };
      }
      const nextUnoMemo = (patch.unoMemo ?? existing.unoMemo).trim() || existing.unoMemo;
      const nextUnoDate = (patch.unoDate ?? existing.unoDate).trim() || existing.unoDate;
      const nextUnion = (patch.unionName ?? existing.unionName).trim() || existing.unionName;
      const nextRecipient =
        (patch.recipientName ?? existing.recipientName).trim() || existing.recipientName;
      const syncLinkedDo = !meta.requiresChallan;
      setDb((prev) => {
        const nextUnoSubs = prev.unoSuballocations.map((u) =>
          u.id === id
            ? {
                ...u,
                unoMemo: nextUnoMemo,
                unoDate: nextUnoDate,
                unionName: nextUnion,
                recipientName: nextRecipient,
                allocationQty: nextQty,
                comment:
                  patch.comment !== undefined ? patch.comment.trim() || undefined : u.comment,
                ...(patch.scannedLetterId !== undefined
                  ? { scannedLetterId: patch.scannedLetterId }
                  : {}),
              }
            : u
        );
        if (!syncLinkedDo) {
          return {
            ...prev,
            unoSuballocations: nextUnoSubs,
          };
        }
        const matchedDoIds = new Set<string>();
        const matchedDoNos = new Set<string>();
        const nextDoIssues = prev.doIssues.map((d) => {
          if (d.category !== existing.category) return d;
          const directIdHit =
            Boolean(d.dealerAllocationId) && normMemoNo(d.dealerAllocationId) === normMemoNo(id);
          const unlinkedMemoHit =
            !d.dealerAllocationId &&
            Boolean(existing.unoMemo && d.unoMemo && memosLikelyMatch(d.unoMemo, existing.unoMemo)) &&
            Math.abs((d.allocationQty || 0) - existing.allocationQty) <= 0.05 &&
            ((!isPlaceholderUnion(existing.unionName) &&
              !isPlaceholderUnion(d.unionName) &&
              unionsLikelyMatch(d.unionName, existing.unionName)) ||
              namesFuzzyMatch(d.recipientName, existing.recipientName));
          if (!directIdHit && !unlinkedMemoHit) return d;
          matchedDoIds.add(d.id);
          const nk = normDoNo(d.doNo);
          if (nk) matchedDoNos.add(nk);
          return {
            ...d,
            dealerAllocationId: d.dealerAllocationId || id,
            unoMemo: nextUnoMemo || d.unoMemo,
            unionName: !isPlaceholderUnion(nextUnion) ? nextUnion : d.unionName,
            recipientName: nextRecipient,
          };
        });
        const nextDeliveries =
          matchedDoIds.size > 0 || matchedDoNos.size > 0
            ? (prev.lsdDeliveries || []).map((del) => {
                if (del.deliveryType && del.deliveryType !== 'do') return del;
                const hit =
                  (del.doId && matchedDoIds.has(del.doId)) ||
                  (del.category === existing.category && del.doNo && matchedDoNos.has(normDoNo(del.doNo)));
                return hit ? { ...del, recipientName: nextRecipient } : del;
              })
            : prev.lsdDeliveries;
        return reconcileChallansAndDOs({
          ...prev,
          unoSuballocations: nextUnoSubs,
          doIssues: nextDoIssues,
          lsdDeliveries: nextDeliveries,
        });
      });
      return { ok: true, message: 'উপবরাদ্দ ও সংশ্লিষ্ট ডিও তথ্য হালনাগাদ হয়েছে।' };
    },
    [db.unoSuballocations, getDCUsage, getMinistryUsage]
  );

  const deleteUNOSuballocation = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      unoSuballocations: prev.unoSuballocations.filter((u) => u.id !== id),
    }));
  }, []);

  const saveDOBook = useCallback(
    (input: { bookNo: number; startPage: number; endPage: number }): ActionResult => {
      const bookNo = Math.round(input.bookNo);
      const startPage = Math.round(input.startPage);
      const endPage = Math.round(input.endPage);
      if (bookNo <= 0 || startPage <= 0 || endPage < startPage) {
        return { ok: false, error: 'সঠিক বই নং, শুরু পাতা ও শেষ পাতা দিন (শেষ পাতা >= শুরু পাতা)।' };
      }
      const overlap = db.doBooks.find(
        (b) => startPage <= b.endPage && endPage >= b.startPage
      );
      if (overlap) {
        return {
          ok: false,
          error: `বই নং ${toBnDigits(overlap.bookNo)}-এর পাতার (${toBnDigits(overlap.startPage)}-${toBnDigits(overlap.endPage)}) সাথে মিল আছে!`,
        };
      }
      const row: DOBook = {
        id: uid('book'),
        bookNo,
        startPage,
        endPage,
        totalCount: endPage - startPage + 1,
        createdAt: new Date().toISOString(),
      };
      setDb((prev) => ({ ...prev, doBooks: [...prev.doBooks, row] }));
      return { ok: true, message: `বই নং ${toBnDigits(bookNo)} (${toBnDigits(row.totalCount)}টি ডিও) সংরক্ষিত হয়েছে।` };
    },
    [db.doBooks]
  );

  const updateDOBook = useCallback(
    (
      id: string,
      input: { bookNo: number; startPage: number; endPage: number }
    ): ActionResult => {
      const existing = db.doBooks.find((b) => b.id === id);
      if (!existing) return { ok: false, error: 'ডিও বই খুঁজে পাওয়া যায়নি।' };
      const bookNo = Math.round(input.bookNo);
      const startPage = Math.round(input.startPage);
      const endPage = Math.round(input.endPage);
      if (bookNo <= 0 || startPage <= 0 || endPage < startPage) {
        return { ok: false, error: 'সঠিক বই নং, শুরু পাতা ও শেষ পাতা দিন (শেষ পাতা >= শুরু পাতা)।' };
      }
      const overlap = db.doBooks.find(
        (b) => b.id !== id && startPage <= b.endPage && endPage >= b.startPage
      );
      if (overlap) {
        return {
          ok: false,
          error: `বই নং ${toBnDigits(overlap.bookNo)}-এর পাতার (${toBnDigits(overlap.startPage)}-${toBnDigits(overlap.endPage)}) সাথে মিল আছে!`,
        };
      }
      const totalCount = endPage - startPage + 1;
      setDb((prev) => ({
        ...prev,
        doBooks: prev.doBooks.map((b) =>
          b.id === id ? { ...b, bookNo, startPage, endPage, totalCount } : b
        ),
      }));
      return { ok: true, message: `বই নং ${toBnDigits(bookNo)} (${toBnDigits(totalCount)}টি ডিও) হালনাগাদ হয়েছে।` };
    },
    [db.doBooks]
  );

  const deleteDOBook = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, doBooks: prev.doBooks.filter((b) => b.id !== id) }));
  }, []);

  const saveChallan = useCallback(
    (input: Omit<ChallanRecord, 'id' | 'createdAt'>, existingId?: string): ActionResult => {
      if (!input.challanNo.trim() || !input.dealerName.trim()) {
        return { ok: false, error: 'চালান নং ও ডিলারের নাম দিন।' };
      }
      const normNo = normChallanNo(input.challanNo);
      if (!normNo) {
        return { ok: false, error: 'সঠিক চালান নম্বর দিন।' };
      }

      // একবার ব্যবহৃত চালান পুনরায় এন্ট্রি নেওয়া যাবে না (একই ধরন ও নম্বরের চালান ডুপ্লিকেট বা ইতিমধ্যে ব্যবহৃত হলে বাতিল)
      const dupChallan = db.challans.find(
        (c) =>
          c.id !== existingId &&
          c.challanType === input.challanType &&
          normChallanNo(c.challanNo) === normNo
      );
      if (dupChallan) {
        return {
          ok: false,
          error: `${input.challanType} নং ${toBnDigits(input.challanNo.trim())} ইতিমধ্যে ব্যবহৃত হয়েছে (${dupChallan.dealerName})! একবার ব্যবহৃত চালান আর ব্যবহার করা যাবে না।`,
        };
      }

      const existingRec = existingId ? db.challans.find((c) => c.id === existingId) : undefined;
      const usedInDo = db.doIssues.find((d) => {
        const matchMain =
          input.challanType === 'মূল চালান' && d.challanNo && normChallanNo(d.challanNo) === normNo;
        const matchTax =
          input.challanType === 'আয়কর চালান' && d.taxChallanNo && normChallanNo(d.taxChallanNo) === normNo;
        if (!matchMain && !matchTax) return false;
        if (
          existingRec &&
          existingRec.doNo &&
          normMemoNo(d.doNo) === normMemoNo(existingRec.doNo) &&
          normChallanNo(existingRec.challanNo) === normNo
        ) {
          return false;
        }
        return true;
      });
      if (usedInDo) {
        return {
          ok: false,
          error: `${input.challanType} নং ${toBnDigits(input.challanNo.trim())} ইতিমধ্যে ডিও নং ${toBnDigits(usedInDo.doNo)} (${usedInDo.recipientName})-এ ব্যবহৃত হয়েছে! একবার ব্যবহৃত চালান আর ব্যবহার করা যাবে না।`,
        };
      }

      const targetDoNo = (input.doNo || '').trim();
      const targetDoNorm = normDoNo(targetDoNo);
      if (targetDoNorm) {
        const targetDo = db.doIssues.find((d) => normDoNo(d.doNo) === targetDoNorm);
        if (targetDo) {
          if (targetDo.category !== input.category) {
            return {
              ok: false,
              error: `এক খাতের চালান (${input.category}) অন্য খাতের ডিও নং ${toBnDigits(targetDo.doNo)} (${targetDo.category})-এ যুক্ত করা যাবে না!`,
            };
          }
          if (!isSamePartyName(targetDo.recipientName, input.dealerName)) {
            return {
              ok: false,
              error: `এক ডিলার/ব্যক্তির চালান (${input.dealerName}) অন্য ডিলার/ব্যক্তির ডিও নং ${toBnDigits(targetDo.doNo)} (${targetDo.recipientName})-এ যুক্ত করা যাবে না!`,
            };
          }
          if (!isChallanOnOrBeforeDo(input.challanDate, targetDo.issueDate, true)) {
            return {
              ok: false,
              error: `চালানের তারিখ অবশ্যই ডিও ইস্যুর একই তারিখ বা তার আগের তারিখ হতে হবে (ডিও তারিখ: ${targetDo.issueDate})!`,
            };
          }
          const alreadyAssigned =
            input.challanType === 'মূল চালান' ? targetDo.challanNo : targetDo.taxChallanNo;
          if (alreadyAssigned && normChallanNo(alreadyAssigned) !== normNo) {
            return {
              ok: false,
              error: `ডিও নং ${toBnDigits(targetDo.doNo)}-এ ইতিমধ্যে ${input.challanType} নং ${toBnDigits(alreadyAssigned)} যুক্ত আছে!`,
            };
          }
        }
      }

      touchedMainChallansRef.current = true;
      if (normNo) {
        const ck = `${normNo}::${input.challanType}`;
        deletedChallanKeysRef.current.delete(ck);
        deletedSyncKeysRef.current.delete(`chl:${ck}`);
        persistDeletedChallanKeys(deletedChallanKeysRef.current, deletedSyncKeysRef.current);
      }

      // Preserve same-row pairing (sourceRowId / dealerAllocationId) when linking tax challan to an existing DO or main challan
      const pairedTargetDo = targetDoNorm
        ? db.doIssues.find((d) => normDoNo(d.doNo) === targetDoNorm)
        : undefined;
      const counterpartType: ChallanRecord['challanType'] =
        input.challanType === 'আয়কর চালান' ? 'মূল চালান' : 'আয়কর চালান';
      const pairedCounterpart = db.challans.find(
        (c) =>
          c.challanType === counterpartType &&
          c.category === input.category &&
          isSamePartyName(c.dealerName, input.dealerName) &&
          ((targetDoNorm && c.doNo && normDoNo(c.doNo) === targetDoNorm) ||
            (input.dealerAllocationId &&
              c.dealerAllocationId &&
              normMemoNo(c.dealerAllocationId) === normMemoNo(input.dealerAllocationId)) ||
            (pairedTargetDo?.dealerAllocationId &&
              c.dealerAllocationId &&
              normMemoNo(c.dealerAllocationId) === normMemoNo(pairedTargetDo.dealerAllocationId)))
      );
      const inheritedSourceRowId =
        input.sourceRowId ||
        existingRec?.sourceRowId ||
        pairedCounterpart?.sourceRowId ||
        (pairedCounterpart && !pairedCounterpart.id.startsWith('ch-ext-t-')
          ? pairedCounterpart.id
          : undefined);
      const inheritedSubId =
        input.dealerAllocationId ||
        existingRec?.dealerAllocationId ||
        pairedTargetDo?.dealerAllocationId ||
        pairedCounterpart?.dealerAllocationId;

      if (existingId) {
        setDb((prev) =>
          reconcileChallansAndDOs({
            ...prev,
            challans: prev.challans.map((c) =>
              c.id === existingId
                ? {
                    ...c,
                    ...input,
                    sourceRowId: inheritedSourceRowId ?? c.sourceRowId,
                    dealerAllocationId: inheritedSubId ?? c.dealerAllocationId,
                    challanNo: input.challanNo.trim(),
                    recordedAmount: round2(input.recordedAmount),
                    depositedAmount: round2(input.depositedAmount),
                  }
                : c
            ),
          })
        );
        return { ok: true, message: 'চালান তথ্য আপডেট হয়েছে।' };
      }
      const row: ChallanRecord = {
        ...input,
        sourceRowId: inheritedSourceRowId,
        dealerAllocationId: inheritedSubId,
        challanNo: input.challanNo.trim(),
        recordedAmount: round2(input.recordedAmount),
        depositedAmount: round2(input.depositedAmount),
        id: uid('chln'),
        createdAt: new Date().toISOString(),
      };
      setDb((prev) =>
        reconcileChallansAndDOs({
          ...prev,
          challans: [row, ...prev.challans],
        })
      );
      return { ok: true, message: 'নতুন চালান সংরক্ষিত হয়েছে।' };
    },
    [db.challans, db.doIssues]
  );

  const deleteChallan = useCallback((id: string) => {
    touchedMainChallansRef.current = true;
    recordAutoSnapshot(dbRef.current, 'চালান মুছে ফেলার আগে');
    setDb((prev) => {
      const target = prev.challans.find((c) => c.id === id);
      const targetNorm = target ? normChallanNo(target.challanNo) : '';
      if (target) {
        const delKey = targetNorm ? `${targetNorm}::${target.challanType}` : `id::${target.id}`;
        deletedChallanKeysRef.current.add(delKey);
        deletedSyncKeysRef.current.add(`chl:${delKey}`);
        if (target.id) deletedSyncKeysRef.current.add(`chl:${target.id}`);
        persistDeletedChallanKeys(deletedChallanKeysRef.current, deletedSyncKeysRef.current);
      }
      const cleanedDos = target
        ? prev.doIssues.map((d) => {
            if (
              target.challanType === 'মূল চালান' &&
              d.challanNo &&
              normChallanNo(d.challanNo) === targetNorm
            ) {
              return { ...d, challanNo: undefined, challanDate: undefined, challanAmount: undefined };
            }
            if (
              target.challanType === 'আয়কর চালান' &&
              d.taxChallanNo &&
              normChallanNo(d.taxChallanNo) === targetNorm
            ) {
              return {
                ...d,
                taxChallanNo: undefined,
                taxChallanDate: undefined,
                taxChallanAmount: undefined,
              };
            }
            return d;
          })
        : prev.doIssues;
      return reconcileChallansAndDOs({
        ...prev,
        challans: prev.challans.filter((c) => c.id !== id),
        doIssues: cleanedDos,
      });
    });
  }, [recordAutoSnapshot]);

  const relinkChallan = useCallback(
    (
      challanId: string,
      target: { dealerAllocationId?: string; doNo?: string; clearLink?: boolean }
    ): ActionResult => {
      const targetChallan = db.challans.find((c) => c.id === challanId);
      if (!targetChallan) {
        return { ok: false, error: 'চালান রেকর্ডটি পাওয়া যায়নি।' };
      }

      const normChNo = normChallanNo(targetChallan.challanNo);
      const nextSubId = (target.dealerAllocationId || '').trim();
      const nextDoNoRaw = (target.doNo || '').trim();
      const nextDoNorm = normDoNo(nextDoNoRaw);

      if (!target.clearLink && nextSubId) {
        const subMeta =
          db.dealerSuballocations.find((s) => normMemoNo(s.id) === normMemoNo(nextSubId)) ||
          db.unoSuballocations.find((u) => normMemoNo(u.id) === normMemoNo(nextSubId));
        if (subMeta && subMeta.category !== targetChallan.category) {
          return {
            ok: false,
            error: `ভিন্ন খাতের বরাদ্দে (${subMeta.category}) এই চালান (${targetChallan.category}) লিংক করা যাবে না।`,
          };
        }
      }

      let resolvedDoDate: string | undefined;
      if (!target.clearLink && nextDoNorm) {
        const targetDo = db.doIssues.find((d) => normDoNo(d.doNo) === nextDoNorm);
        if (targetDo) {
          if (targetDo.category !== targetChallan.category) {
            return {
              ok: false,
              error: `ডিও নং ${toBnDigits(targetDo.doNo)} ভিন্ন খাতের (${targetDo.category})।`,
            };
          }
          resolvedDoDate = targetDo.issueDate;
        }
      }

      touchedMainChallansRef.current = true;
      recordAutoSnapshot(dbRef.current, 'চালান লিংক পরিবর্তনের আগে');

      if (target.clearLink) {
        saveManualChallanLock(targetChallan, { unlocked: true });
      } else {
        saveManualChallanLock(targetChallan, {
          dealerAllocationId: nextSubId || undefined,
          doNo: nextDoNoRaw || undefined,
        });
      }

      setDb((prev) => {
        const subMatch = nextSubId
          ? prev.dealerSuballocations.find((s) => normMemoNo(s.id) === normMemoNo(nextSubId))
          : undefined;
        const unoMatch = nextSubId && !subMatch
          ? prev.unoSuballocations.find((u) => normMemoNo(u.id) === normMemoNo(nextSubId))
          : undefined;
        const resolvedSubIdVal = target.clearLink
          ? undefined
          : subMatch?.id || unoMatch?.id || nextSubId || undefined;
        const resolvedDealerName =
          targetChallan.dealerName && targetChallan.dealerName !== '—'
            ? targetChallan.dealerName
            : subMatch?.dealerName || unoMatch?.recipientName || targetChallan.dealerName;

        const cleanedDos = prev.doIssues.map((d) => {
          const isSameDoTarget = !target.clearLink && nextDoNorm && normDoNo(d.doNo) === nextDoNorm;
          if (targetChallan.challanType === 'মূল চালান') {
            const heldThis = Boolean(normChNo && d.challanNo && normChallanNo(d.challanNo) === normChNo);
            if (isSameDoTarget) {
              return {
                ...d,
                dealerAllocationId: resolvedSubIdVal || d.dealerAllocationId,
                challanNo: targetChallan.challanNo,
                challanDate: targetChallan.challanDate,
                challanAmount: targetChallan.depositedAmount,
              };
            }
            if (heldThis) {
              return { ...d, challanNo: undefined, challanDate: undefined, challanAmount: undefined };
            }
          } else {
            const heldThis = Boolean(normChNo && d.taxChallanNo && normChallanNo(d.taxChallanNo) === normChNo);
            if (isSameDoTarget) {
              return {
                ...d,
                dealerAllocationId: resolvedSubIdVal || d.dealerAllocationId,
                taxChallanNo: targetChallan.challanNo,
                taxChallanDate: targetChallan.challanDate,
                taxChallanAmount: targetChallan.depositedAmount,
              };
            }
            if (heldThis) {
              return { ...d, taxChallanNo: undefined, taxChallanDate: undefined, taxChallanAmount: undefined };
            }
          }
          return d;
        });

        const updatedChallans = prev.challans.map((c) => {
          if (c.id !== challanId) return c;
          if (target.clearLink) {
            return {
              ...c,
              dealerAllocationId: undefined,
              doNo: undefined,
              doDate: undefined,
            };
          }
          return {
            ...c,
            dealerName: resolvedDealerName,
            dealerAllocationId: resolvedSubIdVal,
            doNo: nextDoNoRaw || undefined,
            doDate: nextDoNoRaw ? resolvedDoDate || c.doDate : undefined,
          };
        });

        return reconcileChallansAndDOs({
          ...prev,
          challans: updatedChallans,
          doIssues: cleanedDos,
        });
      });

      return {
        ok: true,
        message: target.clearLink
          ? `চালান নং ${toBnDigits(targetChallan.challanNo)} লিংক থেকে মুক্ত করা হয়েছে।`
          : `চালান নং ${toBnDigits(targetChallan.challanNo)} নির্বাচিত বরাদ্দে লক করা হয়েছে।`,
      };
    },
    [db.challans, db.dealerSuballocations, db.doIssues, db.unoSuballocations, recordAutoSnapshot]
  );

  const verifyChallanForRecipient = useCallback(
    (
      category: AllocationCategory,
      dealerName: string,
      allocationQty: number,
      opts?: {
        subId?: string;
        unoDate?: string;
        unoMemo?: string;
        ministryMemo?: string;
        issueDate?: string;
        excludeDoId?: string;
        excludeChallanIds?: Set<string>;
      }
    ) => {
      if (!CHALLAN_CATEGORIES.includes(category)) {
        return { applicable: false, ok: true, message: 'চালান প্রযোজ্য নয় (বিনামূল্য খাত)' };
      }

      const resolveKernelByMemo = (memoRaw?: string): boolean => {
        const t = (memoRaw || '').trim();
        if (!t) return false;
        const dcRec = CATEGORY_BY_NAME[category]?.requiresDC
          ? db.dcAllocations.find(
              (d) =>
                d.category === category &&
                (d.dcMemo === t || normMemoNo(d.dcMemo) === normMemoNo(t))
            )
          : undefined;
        const minMemo = dcRec ? dcRec.ministryMemo : t;
        const minRec = db.ministryAllocations.find(
          (m) =>
            m.category === category &&
            (m.memoNo === minMemo || normMemoNo(m.memoNo) === normMemoNo(minMemo))
        );
        return minRec?.grain === 'কার্নেল';
      };

      const subRec = opts?.subId
        ? db.dealerSuballocations.find((s) => s.id === opts.subId)
        : opts?.unoMemo
          ? db.dealerSuballocations.find(
              (s) =>
                s.category === category &&
                normMemoNo(s.unoMemo) === normMemoNo(opts.unoMemo) &&
                isSamePartyName(s.dealerName, dealerName)
            )
          : undefined;

      if (resolveKernelByMemo(opts?.ministryMemo) || (subRec && resolveKernelByMemo(subRec.sourceMemo))) {
        return {
          applicable: false,
          ok: true,
          requiredAmount: 0,
          requiredTaxAmount: 0,
          message: 'কার্নেল বরাদ্দে চালান প্রযোজ্য নয়',
        };
      }

      const rate = db.rates.find((r) => r.category === category);
      const effUnitPrice = rate?.unitPrice || (category === 'খাদ্য বান্ধব' ? 13000 : 0);
      const effTaxRate = rate?.taxRate || (category === 'খাদ্য বান্ধব' ? 200 : 0);
      const reqMain = round2(allocationQty * effUnitPrice);
      const reqTax = round2(allocationQty * effTaxRate);

      // ইতিমধ্যে অন্য ডিও-তে ব্যবহৃত সব চালান নং ও চালান আইডি চিহ্নিত করি যাতে একবার ব্যবহৃত চালান আর ব্যবহার করা না যায়
      const usedMainNos = new Set<string>();
      const usedTaxNos = new Set<string>();
      const usedDoNos = new Set<string>();
      for (const d of db.doIssues) {
        if (opts?.excludeDoId && d.id === opts.excludeDoId) continue;
        const dKey = normDoNo(d.doNo);
        if (dKey) usedDoNos.add(dKey);
        if (d.challanNo && isChallanOnOrBeforeDo(d.challanDate, d.issueDate, false)) {
          usedMainNos.add(normChallanNo(d.challanNo));
        }
        if (d.taxChallanNo && isChallanOnOrBeforeDo(d.taxChallanDate, d.issueDate, false)) {
          usedTaxNos.add(normChallanNo(d.taxChallanNo));
        }
      }

      const reqSubNorm = opts?.subId ? normMemoNo(opts.subId) : '';
      const excludeDoNoNorm = opts?.excludeDoId
        ? normDoNo(db.doIssues.find((d) => d.id === opts.excludeDoId)?.doNo)
        : '';

      const isChallanAlreadyUsed = (c: ChallanRecord): boolean => {
        if (opts?.excludeChallanIds?.has(c.id)) return true;
        const cNo = normChallanNo(c.challanNo);
        if (c.challanType === 'মূল চালান' && cNo && usedMainNos.has(cNo)) return true;
        if (c.challanType === 'আয়কর চালান' && cNo && usedTaxNos.has(cNo)) return true;
        const cDoKey = normDoNo(c.doNo);
        if (cDoKey && (!excludeDoNoNorm || cDoKey !== excludeDoNoNorm)) return true;
        return false;
      };

      const targetDoDate = (opts?.issueDate || '').trim();
      const challanNumSortVal = (no: string): number => {
        const digits = bnToEnDigits(no || '').replace(/\D/g, '');
        return digits ? Number(digits) : Number.MAX_SAFE_INTEGER;
      };

      const getEffectiveChallanDealer = (c: ChallanRecord): string => {
        if (c.dealerName && c.dealerName !== '—') return c.dealerName;
        if (c.dealerAllocationId) {
          const targetNorm = normMemoNo(c.dealerAllocationId);
          const linkedDealer = db.dealerSuballocations.find(
            (s) => normMemoNo(s.id) === targetNorm
          );
          if (linkedDealer && (!c.category || linkedDealer.category === c.category)) {
            return linkedDealer.dealerName;
          }
          const linkedUno = db.unoSuballocations.find(
            (u) => normMemoNo(u.id) === targetNorm
          );
          if (linkedUno && (!c.category || linkedUno.category === c.category)) {
            return linkedUno.recipientName;
          }
        }
        return '';
      };

      const getSourcePairBaseId = (c?: ChallanRecord): string => {
        if (!c) return '';
        const raw = (
          c.sourceRowId ||
          (!c.id.startsWith('ch-ext-') && !c.id.startsWith('ch-rec-') && !c.id.startsWith('ch-paste-')
            ? c.id
            : '')
        ).trim();
        return raw ? raw.replace(/-(TAX|MAIN)$/i, '').trim() : '';
      };

      const pickChallan = (
        type: ChallanRecord['challanType'],
        pairedSourceBaseId?: string
      ): { chosen?: ChallanRecord; hadUsedOnly: boolean; hadPostDatedOnly: boolean; hadOtherLockedOnly: boolean } => {
        // Strict Allocation Lock:
        // 1) A challan linked to a dealerAllocationId is LOCKED there and NEVER searches/matches any other allocation.
        // 2) Same category & same dealer/institution/person ONLY (never cross-category or cross-dealer).
        const samePartyAndCat = db.challans.filter((c) => {
          if (c.challanType !== type || c.category !== category) return false;
          const cSubNorm = normMemoNo(c.dealerAllocationId);
          if (cSubNorm && (!reqSubNorm || cSubNorm !== reqSubNorm)) {
            return false;
          }
          const effDealer = getEffectiveChallanDealer(c);
          if (cSubNorm && reqSubNorm && cSubNorm === reqSubNorm) {
            return !effDealer || isSamePartyName(effDealer, dealerName);
          }
          return Boolean(effDealer && isSamePartyName(effDealer, dealerName));
        });
        if (samePartyAndCat.length === 0) {
          const hadOtherLockedOnly = db.challans.some((c) => {
            if (c.challanType !== type || c.category !== category) return false;
            const cSubNorm = normMemoNo(c.dealerAllocationId);
            if (!cSubNorm || (reqSubNorm && cSubNorm === reqSubNorm)) return false;
            const effDealer = getEffectiveChallanDealer(c);
            return Boolean(effDealer && isSamePartyName(effDealer, dealerName));
          });
          return { chosen: undefined, hadUsedOnly: false, hadPostDatedOnly: false, hadOtherLockedOnly };
        }

        const unused = samePartyAndCat.filter((c) => !isChallanAlreadyUsed(c));
        if (unused.length === 0) {
          return { chosen: undefined, hadUsedOnly: true, hadPostDatedOnly: false, hadOtherLockedOnly: false };
        }

        // Strict date rule: challan date must be <= DO issue date (when DO issue date is known)
        const dateEligible = targetDoDate
          ? unused.filter((c) => isChallanOnOrBeforeDo(c.challanDate, targetDoDate, true))
          : unused.filter((c) => Boolean(toIsoDateStr(c.challanDate)));

        if (dateEligible.length === 0) {
          return { chosen: undefined, hadUsedOnly: false, hadPostDatedOnly: true, hadOtherLockedOnly: false };
        }

        // Earliest challan maps to earliest DO for the same dealer & category;
        // keep base-ID pairs together, prioritize explicit subId, then UNO-window/qty/deposit fit
        const targetReqAmt = type === 'মূল চালান' ? reqMain : reqTax;
        const unoIso = opts?.unoDate ? toIsoDateStr(opts.unoDate) : '';
        const shiftIsoDays = (iso: string, deltaDays: number): string => {
          const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
          if (!m) return iso;
          const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
          return dt.toISOString().slice(0, 10);
        };
        const unoWindowStart = unoIso ? shiftIsoDays(unoIso, -10) : '';
        const unoMonth = unoIso ? unoIso.slice(0, 7) : '';

        const sorted = [...dateEligible].sort((a, b) => {
          if (pairedSourceBaseId) {
            const pairA = getSourcePairBaseId(a) === pairedSourceBaseId ? 0 : 1;
            const pairB = getSourcePairBaseId(b) === pairedSourceBaseId ? 0 : 1;
            if (pairA !== pairB) return pairA - pairB;
          }

          if (opts?.subId) {
            const subA = a.dealerAllocationId && normMemoNo(a.dealerAllocationId) === normMemoNo(opts.subId) ? 0 : 1;
            const subB = b.dealerAllocationId && normMemoNo(b.dealerAllocationId) === normMemoNo(opts.subId) ? 0 : 1;
            if (subA !== subB) return subA - subB;
          }

          const isoA = toIsoDateStr(a.challanDate) || '9999-12-31';
          const isoB = toIsoDateStr(b.challanDate) || '9999-12-31';

          if (unoWindowStart) {
            const inWinA = (isoA >= unoWindowStart && (!targetDoDate || isoA <= targetDoDate)) || (unoMonth && isoA.slice(0, 7) === unoMonth) ? 0 : 1;
            const inWinB = (isoB >= unoWindowStart && (!targetDoDate || isoB <= targetDoDate)) || (unoMonth && isoB.slice(0, 7) === unoMonth) ? 0 : 1;
            if (inWinA !== inWinB) return inWinA - inWinB;
          }

          const qMatchA = a.allocationQty && allocationQty > 0 && Math.abs(a.allocationQty - allocationQty) <= 0.05 ? 0 : 1;
          const qMatchB = b.allocationQty && allocationQty > 0 && Math.abs(b.allocationQty - allocationQty) <= 0.05 ? 0 : 1;
          if (qMatchA !== qMatchB) return qMatchA - qMatchB;

          if (targetReqAmt > 0) {
            const sufA = a.depositedAmount + 0.01 >= targetReqAmt ? 0 : 1;
            const sufB = b.depositedAmount + 0.01 >= targetReqAmt ? 0 : 1;
            if (sufA !== sufB) return sufA - sufB;
          }

          if (isoA !== isoB) return isoA.localeCompare(isoB);

          const qDiffA = a.allocationQty ? Math.abs(a.allocationQty - allocationQty) : 999;
          const qDiffB = b.allocationQty ? Math.abs(b.allocationQty - allocationQty) : 999;
          if (Math.abs(qDiffA - qDiffB) > 0.001) return qDiffA - qDiffB;
          return challanNumSortVal(a.challanNo) - challanNumSortVal(b.challanNo);
        });

        return { chosen: sorted[0], hadUsedOnly: false, hadPostDatedOnly: false, hadOtherLockedOnly: false };
      };

      const mainRes = pickChallan('মূল চালান');
      const pairedMainBaseId = getSourcePairBaseId(mainRes.chosen);
      const taxRes = pickChallan('আয়কর চালান', pairedMainBaseId || undefined);
      const mainC = mainRes.chosen;
      const taxC = taxRes.chosen;

      const errs: string[] = [];
      if (!mainC && reqMain > 0) {
        if (mainRes.hadUsedOnly) {
          errs.push('এই ডিলারের মূল চালান ইতিমধ্যে অন্য ডিও-তে ব্যবহৃত হয়েছে');
        } else if (mainRes.hadPostDatedOnly) {
          errs.push('মূল চালানের তারিখ ডিও ইস্যুর তারিখের পরে হওয়ায় সংযুক্ত করা যায়নি');
        } else if (mainRes.hadOtherLockedOnly) {
          errs.push('মূল চালান অন্য বরাদ্দে লক করা আছে (প্রয়োজনে ম্যানুয়ালি পরিবর্তন করুন)');
        } else {
          errs.push('একই খাত ও ডিলারের মূল চালান পাওয়া যায়নি');
        }
      } else if (mainC && mainC.depositedAmount + 0.01 < reqMain) {
        errs.push(`মূল চালানে কম জমা (${toBnDigits(round2(reqMain - mainC.depositedAmount))} ৳)`);
      }

      if (reqTax > 0) {
        if (!taxC) {
          if (taxRes.hadUsedOnly) {
            errs.push('এই ডিলারের আয়কর চালান ইতিমধ্যে অন্য ডিও-তে ব্যবহৃত হয়েছে');
          } else if (taxRes.hadPostDatedOnly) {
            errs.push('আয়কর চালানের তারিখ ডিও ইস্যুর তারিখের পরে হওয়ায় সংযুক্ত করা যায়নি');
          } else if (taxRes.hadOtherLockedOnly) {
            errs.push('আয়কর চালান অন্য বরাদ্দে লক করা আছে (প্রয়োজনে ম্যানুয়ালি পরিবর্তন করুন)');
          } else {
            errs.push('একই খাত ও ডিলারের আয়কর চালান পাওয়া যায়নি');
          }
        } else if (taxC.depositedAmount + 0.01 < reqTax) {
          errs.push(`আয়কর চালানে কম জমা (${toBnDigits(round2(reqTax - taxC.depositedAmount))} ৳)`);
        }
      }

      return {
        applicable: true,
        ok: errs.length === 0,
        requiredAmount: reqMain,
        requiredTaxAmount: reqTax,
        mainChallan: mainC,
        taxChallan: taxC,
        errors: errs,
      };
    },
    [db.challans, db.dcAllocations, db.dealerSuballocations, db.doIssues, db.ministryAllocations, db.rates, db.unoSuballocations]
  );

  const issueDOBatch = useCallback(
    (
      items: Array<{
        category: AllocationCategory;
        unionName: string;
        recipientName: string;
        salesCenter?: string;
        allocationQty: number;
        ministryMemo: string;
        dcMemo: string;
        unoMemo: string;
        unoDate?: string;
        subId?: string;
        projectNo?: string;
        doNo: string;
        issueDate: string;
        lsdName?: string;
        comment?: string;
      }>
    ): ActionResult => {
      if (!items.length) return { ok: false, error: 'কোনো ডিও নম্বর দেওয়া হয়নি।' };
      const existingSet = new Set(db.doIssues.map((d) => normDoNo(d.doNo)).filter(Boolean));
      const batchSet = new Set<string>();
      for (const it of items) {
        const dNo = it.doNo.trim();
        const dKey = normDoNo(dNo);
        if (!dKey || !it.issueDate) {
          return { ok: false, error: 'প্রতিটি নির্বাচিত প্রাপকের জন্য ডিও নং এবং তারিখ দিন।' };
        }
        if (existingSet.has(dKey)) {
          return { ok: false, error: `ডিও নং ${toBnDigits(dNo)} আগেই ইস্যু করা হয়েছে!` };
        }
        if (batchSet.has(dKey)) {
          return { ok: false, error: `একই ডিও নং ${toBnDigits(dNo)} দুইবার লেখা হয়েছে!` };
        }
        batchSet.add(dKey);
      }

      // একাধিক ডিও ইস্যুর ক্ষেত্রে direct subId-যুক্ত বা সমমাসিক আইটেম আগে প্রসেস হবে যাতে পূর্বের খালি আইটেম পরের চালান না নেয়
      const doNumVal = (no: string): number => {
        const digits = bnToEnDigits(no || '').replace(/\D/g, '');
        return digits ? Number(digits) : Number.MAX_SAFE_INTEGER;
      };
      const hasDirectSubChallan = (subId?: string): number => {
        const sn = normMemoNo(subId);
        if (!sn) return 1;
        return db.challans.some((c) => c.dealerAllocationId && normMemoNo(c.dealerAllocationId) === sn) ? 0 : 1;
      };
      const sortedItems = [...items].sort((a, b) => {
        const subRankA = hasDirectSubChallan(a.subId);
        const subRankB = hasDirectSubChallan(b.subId);
        if (subRankA !== subRankB) return subRankA - subRankB;
        const isoA = toIsoDateStr(a.issueDate) || '9999-12-31';
        const isoB = toIsoDateStr(b.issueDate) || '9999-12-31';
        if (isoA !== isoB) return isoA.localeCompare(isoB);
        return doNumVal(a.doNo) - doNumVal(b.doNo);
      });

      const batchUsedChallanIds = new Set<string>();
      const warnings: string[] = [];
      const now = new Date().toISOString();
      const created: DOIssue[] = sortedItems.map((it) => {
        const check = verifyChallanForRecipient(it.category, it.recipientName, it.allocationQty, {
          subId: it.subId,
          unoDate: it.unoDate,
          unoMemo: it.unoMemo,
          ministryMemo: it.ministryMemo,
          issueDate: it.issueDate,
          excludeChallanIds: batchUsedChallanIds,
        });
        if (check.mainChallan) batchUsedChallanIds.add(check.mainChallan.id);
        if (check.taxChallan) batchUsedChallanIds.add(check.taxChallan.id);
        if (check.applicable && !check.ok && check.errors && check.errors.length > 0) {
          warnings.push(
            `${it.recipientName} (ডিও ${toBnDigits(it.doNo)}): ${check.errors.join(', ')}`
          );
        }

        const matchedMin = db.ministryAllocations.find(
          (m) => m.category === it.category && String(m.memoNo || '').trim() === String(it.ministryMemo || '').trim()
        );
        const resolvedLsd =
          it.lsdName?.trim() || resolveDefaultLsdForGrain(matchedMin?.grain, it.category);
        const grainHint =
          isKernelGrainOrCategory(it.category) || isKernelGrainOrCategory(matchedMin?.grain)
            ? 'কার্নেল'
            : matchedMin?.grain;

        return {
          id: uid('do'),
          doNo: it.doNo.trim(),
          issueDate: it.issueDate,
          lsdName: resolvedLsd,
          category: it.category,
          unionName: it.unionName,
          recipientName: it.recipientName,
          salesCenter: it.salesCenter,
          allocationQty: roundByGrain(it.allocationQty, grainHint),
          ministryMemo: it.ministryMemo,
          dcMemo: it.dcMemo,
          unoMemo: it.unoMemo,
          dealerAllocationId: it.subId,
          projectNo: it.projectNo,
          challanNo: check.mainChallan?.challanNo,
          challanDate: check.mainChallan?.challanDate,
          challanAmount: check.mainChallan?.depositedAmount,
          taxChallanNo: check.taxChallan?.challanNo,
          taxChallanDate: check.taxChallan?.challanDate,
          taxChallanAmount: check.taxChallan?.depositedAmount,
          requiredAmount: check.requiredAmount,
          requiredTaxAmount: check.requiredTaxAmount,
          ...(it.comment?.trim() ? { comment: it.comment.trim() } : {}),
          createdAt: now,
        };
      });

      setDb((prev) =>
        reconcileChallansAndDOs({
          ...prev,
          doIssues: [...created, ...prev.doIssues],
        })
      );
      return {
        ok: true,
        message: `${toBnDigits(created.length)} টি ডিও সফলভাবে ইস্যু হয়েছে।`,
        warning: warnings.length > 0 ? warnings.join(' · ') : undefined,
      };
    },
    [db.doIssues, db.ministryAllocations, verifyChallanForRecipient]
  );

  const updateDOIssue = useCallback(
    (
      id: string,
      patch: Partial<Pick<DOIssue, 'doNo' | 'issueDate' | 'lsdName' | 'allocationQty' | 'comment'>>
    ): ActionResult => {
      const existing = db.doIssues.find((d) => d.id === id);
      if (!existing) return { ok: false, error: 'ডিও রেকর্ড পাওয়া যায়নি।' };
      const nextDoNo = (patch.doNo ?? existing.doNo).trim();
      const nextDate = (patch.issueDate ?? existing.issueDate).trim();
      const kernelHint = isKernelSelection(existing.category, existing.ministryMemo || existing.dcMemo)
        ? 'কার্নেল'
        : undefined;
      const nextQty = roundByGrain(patch.allocationQty ?? existing.allocationQty, kernelHint);
      const nextDoKey = normDoNo(nextDoNo);
      if (!nextDoKey || !nextDate) {
        return { ok: false, error: 'ডিও নং এবং তারিখ পূরণ করুন।' };
      }
      if (nextQty <= 0) {
        return { ok: false, error: 'ডিও পরিমাণ ০-এর বেশি হতে হবে।' };
      }
      if (db.doIssues.some((d) => d.id !== id && normDoNo(d.doNo) === nextDoKey)) {
        return { ok: false, error: `ডিও নং ${toBnDigits(nextDoNo)} আগেই ইস্যু করা হয়েছে!` };
      }
      setDb((prev) => {
        const mainKey = existing.challanNo ? normChallanNo(existing.challanNo) : '';
        const taxKey = existing.taxChallanNo ? normChallanNo(existing.taxChallanNo) : '';
        const oldDoKey = normDoNo(existing.doNo);
        const mainDateOk = isChallanOnOrBeforeDo(existing.challanDate, nextDate, false);
        const taxDateOk = isChallanOnOrBeforeDo(existing.taxChallanDate, nextDate, false);
        const syncedChallans = prev.challans.map((c) => {
          const cNoKey = normChallanNo(c.challanNo);
          const cDoKey = normDoNo(c.doNo);
          if (c.category !== existing.category) return c;
          const isMainOfThis = c.challanType === 'মূল চালান' && ((mainKey && cNoKey === mainKey) || (oldDoKey && cDoKey === oldDoKey));
          const isTaxOfThis = c.challanType === 'আয়কর চালান' && ((taxKey && cNoKey === taxKey) || (oldDoKey && cDoKey === oldDoKey));
          if (!isMainOfThis && !isTaxOfThis) return c;
          const keepPinned = isMainOfThis ? mainDateOk : taxDateOk;
          if (!keepPinned) {
            return { ...c, doNo: undefined, doDate: undefined };
          }
          return { ...c, doNo: nextDoNo, doDate: nextDate };
        });
        return reconcileChallansAndDOs({
          ...prev,
          challans: syncedChallans,
          doIssues: prev.doIssues.map((d) => {
            if (d.id !== id) return d;
            return {
              ...d,
              doNo: nextDoNo,
              issueDate: nextDate,
              lsdName:
                patch.lsdName !== undefined ? patch.lsdName.trim() || undefined : d.lsdName,
              allocationQty: nextQty,
              comment:
                patch.comment !== undefined ? patch.comment.trim() || undefined : d.comment,
              challanNo: mainDateOk ? d.challanNo : undefined,
              challanDate: mainDateOk ? d.challanDate : undefined,
              challanAmount: mainDateOk ? d.challanAmount : undefined,
              taxChallanNo: taxDateOk ? d.taxChallanNo : undefined,
              taxChallanDate: taxDateOk ? d.taxChallanDate : undefined,
              taxChallanAmount: taxDateOk ? d.taxChallanAmount : undefined,
            };
          }),
        });
      });
      return { ok: true, message: 'ডিও তথ্য হালনাগাদ হয়েছে।' };
    },
    [db.doIssues]
  );

  const deleteDOIssue = useCallback((id: string) => {
    setDb((prev) => {
      const target = prev.doIssues.find((d) => d.id === id);
      const targetDoKey = target ? normDoNo(target.doNo) : '';
      const targetMainKey = target?.challanNo ? normChallanNo(target.challanNo) : '';
      const targetTaxKey = target?.taxChallanNo ? normChallanNo(target.taxChallanNo) : '';
      const cleanedChallans = target
        ? prev.challans.map((c) => {
            if (c.category !== target.category) return c;
            const cDoKey = normDoNo(c.doNo);
            const cNoKey = normChallanNo(c.challanNo);
            const matchesDeletedDo =
              (targetDoKey && cDoKey === targetDoKey) ||
              (c.challanType === 'মূল চালান' && targetMainKey && cNoKey === targetMainKey) ||
              (c.challanType === 'আয়কর চালান' && targetTaxKey && cNoKey === targetTaxKey);
            if (!matchesDeletedDo) return c;
            return { ...c, doNo: undefined, doDate: undefined };
          })
        : prev.challans;
      return reconcileChallansAndDOs({
        ...prev,
        challans: cleanedChallans,
        doIssues: prev.doIssues.filter((d) => d.id !== id),
      });
    });
  }, []);

  const saveFoodDealer = useCallback((dealer: Omit<FoodDealer, 'id'>, existingId?: string) => {
    const qty = round3((Number(dealer.cardCount) || 0) * 0.03);
    setDb((prev) => {
      if (existingId) {
        return {
          ...prev,
          foodDealers: prev.foodDealers.map((d) =>
            d.id === existingId ? { ...dealer, totalQty: qty, id: existingId } : d
          ),
        };
      }
      return {
        ...prev,
        foodDealers: [...prev.foodDealers, { ...dealer, totalQty: qty, id: uid('fd') }],
      };
    });
  }, []);

  const deleteFoodDealer = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, foodDealers: prev.foodDealers.filter((d) => d.id !== id) }));
  }, []);

  const saveOMSDealer = useCallback((dealer: Omit<OMSDealer, 'id'>, existingId?: string) => {
    setDb((prev) => {
      if (existingId) {
        return {
          ...prev,
          omsDealers: prev.omsDealers.map((d) =>
            d.id === existingId ? { ...dealer, id: existingId } : d
          ),
        };
      }
      return {
        ...prev,
        omsDealers: [...prev.omsDealers, { ...dealer, id: uid('od') }],
      };
    });
  }, []);

  const deleteOMSDealer = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, omsDealers: prev.omsDealers.filter((d) => d.id !== id) }));
  }, []);

  const updateDealerTcbCards = useCallback(
    (updates: Array<{ kind: 'food' | 'oms'; id: string; tcbCardCount: number }>) => {
      const foodMap = new Map<string, number>();
      const omsMap = new Map<string, number>();
      for (const u of updates) {
        const val = Math.max(0, Math.round(Number(u.tcbCardCount) || 0));
        if (u.kind === 'food') foodMap.set(u.id, val);
        else omsMap.set(u.id, val);
      }
      setDb((prev) => ({
        ...prev,
        foodDealers: prev.foodDealers.map((d) =>
          foodMap.has(d.id) ? { ...d, tcbCardCount: foodMap.get(d.id)! } : d
        ),
        omsDealers: prev.omsDealers.map((d) =>
          omsMap.has(d.id) ? { ...d, tcbCardCount: omsMap.get(d.id)! } : d
        ),
      }));
    },
    []
  );

  const saveChairman = useCallback((item: Omit<ChairmanEntry, 'id'>, existingId?: string) => {
    setDb((prev) => {
      if (existingId) {
        return {
          ...prev,
          chairmen: prev.chairmen.map((c) => (c.id === existingId ? { ...item, id: existingId } : c)),
        };
      }
      return { ...prev, chairmen: [...prev.chairmen, { ...item, id: uid('ch') }] };
    });
  }, []);

  const deleteChairman = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, chairmen: prev.chairmen.filter((c) => c.id !== id) }));
  }, []);

  const saveFireService = useCallback((item: Omit<FireServiceEntry, 'id'>, existingId?: string) => {
    setDb((prev) => {
      if (existingId) {
        return {
          ...prev,
          fireServices: prev.fireServices.map((f) =>
            f.id === existingId ? { ...item, id: existingId } : f
          ),
        };
      }
      return { ...prev, fireServices: [...prev.fireServices, { ...item, id: uid('fs') }] };
    });
  }, []);

  const deleteFireService = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, fireServices: prev.fireServices.filter((f) => f.id !== id) }));
  }, []);

  const saveMiller = useCallback((item: Omit<MillerEntry, 'id'>, existingId?: string) => {
    setDb((prev) => {
      const list = prev.millers || [];
      if (existingId) {
        return {
          ...prev,
          millers: list.map((m) => (m.id === existingId ? { ...item, id: existingId } : m)),
        };
      }
      return { ...prev, millers: [...list, { ...item, id: uid('ml') }] };
    });
  }, []);

  const deleteMiller = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      millers: (prev.millers || []).filter((m) => m.id !== id),
    }));
  }, []);

  const saveRate = useCallback((category: AllocationCategory, unitPrice: number, taxRate: number) => {
    setDb((prev) => {
      const existing = prev.rates.find((r) => r.category === category);
      if (existing) {
        return {
          ...prev,
          rates: prev.rates.map((r) =>
            r.category === category ? { ...r, unitPrice, taxRate } : r
          ),
        };
      }
      const next: CategoryRate = { id: uid('rt'), category, unitPrice, taxRate };
      return { ...prev, rates: [...prev.rates, next] };
    });
  }, []);

  const deleteRate = useCallback((id: string) => {
    setDb((prev) => ({ ...prev, rates: prev.rates.filter((r) => r.id !== id) }));
  }, []);

  const updateOfficerProfile = useCallback((patch: Partial<OfficerProfileSettings>) => {
    setDb((prev) => ({
      ...prev,
      officer: { ...prev.officer, ...patch },
    }));
  }, []);

  const updateReportTemplate = useCallback(
    (id: ReportTemplateId, patch: Partial<ReportTemplateConfig>) => {
      setDb((prev) => {
        const catalogItem = REPORT_TEMPLATE_CATALOG.find((x) => x.id === id);
        const baseTemplate =
          prev.templates[id] ||
          (catalogItem
            ? createDefaultTemplate(catalogItem, prev.officer)
            : prev.templates['monthly-dist']);
        return {
          ...prev,
          templates: {
            ...prev.templates,
            [id]: { ...baseTemplate, ...patch },
          },
        };
      });
    },
    []
  );

  const resetReportTemplate = useCallback((id: ReportTemplateId) => {
    setDb((prev) => {
      const item = REPORT_TEMPLATE_CATALOG.find((x) => x.id === id);
      if (!item) return prev;
      return {
        ...prev,
        templates: {
          ...prev.templates,
          [id]: createDefaultTemplate(item, prev.officer),
        },
      };
    });
  }, []);

  const saveReportMemo = useCallback((key: string, no: string, date: string) => {
    setDb((prev) => ({
      ...prev,
      reportMemos: { ...prev.reportMemos, [key]: { no, date } },
    }));
  }, []);

  const saveLetterTemplate = useCallback((tpl: SavedLetterTemplate): ActionResult => {
    if (!tpl.name.trim()) {
      return { ok: false, error: 'পত্র টেমপ্লেটের নাম লিখুন।' };
    }
    const nowIso = new Date().toISOString();
    const entry: SavedLetterTemplate = {
      ...tpl,
      id: tpl.id || uid('ltpl'),
      name: tpl.name.trim(),
      createdAt: tpl.createdAt || nowIso,
      updatedAt: nowIso,
    };
    setDb((prev) => {
      const existing = prev.letterTemplates || createDefaultLetterTemplates(prev.officer);
      const idx = existing.findIndex((x) => x.id === entry.id);
      const next =
        idx >= 0
          ? existing.map((x) => (x.id === entry.id ? entry : x))
          : [entry, ...existing];
      return { ...prev, letterTemplates: next };
    });
    return { ok: true, message: `"${entry.name}" পত্র টেমপ্লেট সফলভাবে সেভ হয়েছে!` };
  }, []);

  const deleteLetterTemplate = useCallback((id: string) => {
    setDb((prev) => {
      const existing = prev.letterTemplates || [];
      return {
        ...prev,
        letterTemplates: existing.filter((x) => x.id !== id),
      };
    });
  }, []);

  const resetDefaultLetterTemplates = useCallback((): ActionResult => {
    setDb((prev) => {
      const defaults = createDefaultLetterTemplates(prev.officer);
      const customOnly = (prev.letterTemplates || []).filter(
        (t) => !t.id.startsWith('ltpl-default-')
      );
      return {
        ...prev,
        letterTemplates: [...defaults, ...customOnly],
      };
    });
    return { ok: true, message: 'ডিফল্ট পত্র টেমপ্লেটগুলো রিসেট করা হয়েছে (কাস্টম টেমপ্লেট অক্ষত রয়েছে)।' };
  }, []);

  const saveGeneratedLetter = useCallback((letter: GeneratedOfficialLetter): ActionResult => {
    if (!letter.subject.trim() && !letter.body.trim()) {
      return { ok: false, error: 'পত্রের বিষয় বা মূল লেখা খালি রাখা যাবে না।' };
    }
    const nowIso = new Date().toISOString();
    const entry: GeneratedOfficialLetter = {
      ...letter,
      id: letter.id || uid('ltr'),
      title: (letter.title || letter.subject || 'সরকারি পত্র').trim(),
      createdAt: letter.createdAt || nowIso,
      updatedAt: nowIso,
    };
    setDb((prev) => {
      const existing = prev.savedLetters || [];
      const idx = existing.findIndex((x) => x.id === entry.id);
      const next =
        idx >= 0
          ? existing.map((x) => (x.id === entry.id ? entry : x))
          : [entry, ...existing];
      return { ...prev, savedLetters: next };
    });
    return { ok: true, message: 'পত্রটি সেভকৃত পত্রে সংরক্ষিত হয়েছে!' };
  }, []);

  const deleteGeneratedLetter = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      savedLetters: (prev.savedLetters || []).filter((x) => x.id !== id),
    }));
  }, []);

  const saveOfficialArchive = useCallback(
    (
      doc: Omit<SavedOfficialArchiveDoc, 'id' | 'createdAt' | 'updatedAt' | 'editCount' | 'isLocked'> & {
        id?: string;
        allowReplaceExistingUnlocked?: boolean;
      }
    ): ActionResult & { archiveId?: string; alreadyArchived?: boolean } => {
      if (!String(doc.memoNo || '').trim()) {
        return { ok: false, error: 'চূড়ান্ত সংরক্ষণের জন্য স্মারক / ভাউচার নম্বর দিন।' };
      }
      const nowIso = new Date().toISOString();
      const normMemo = String(doc.memoNo || '').trim();
      const normDate = String(doc.memoDate || '').trim();

      let createdId = doc.id || uid('arch');
      let alreadyLockedSame = false;

      setDb((prev) => {
        const existing = prev.officialArchives || [];
        // Check if an identical frozen document already exists (same module + sectionKey + sourceEntityId + memoNo + memoDate)
        const dup = existing.find(
          (x) =>
            x.module === doc.module &&
            x.sectionKey === doc.sectionKey &&
            (doc.sourceEntityId ? x.sourceEntityId === doc.sourceEntityId : true) &&
            x.memoNo.trim() === normMemo &&
            x.memoDate.trim() === normDate
        );
        if (dup) {
          createdId = dup.id;
          // If it's a TR-21 newly transitioning to final approved (withdrawn) OR explicitly allowed, update only when not yet final approved -> final approved
          if (doc.isFinalApproved && !dup.isFinalApproved) {
            const updated: SavedOfficialArchiveDoc = {
              ...dup,
              title: doc.title,
              periodLabel: doc.periodLabel,
              orientation: doc.orientation,
              isFinalApproved: true,
              isLocked: true,
              frozenPayload: doc.frozenPayload,
              updatedAt: nowIso,
            };
            return {
              ...prev,
              officialArchives: existing.map((x) => (x.id === dup.id ? updated : x)),
            };
          }
          alreadyLockedSame = true;
          return prev;
        }

        const entry: SavedOfficialArchiveDoc = {
          id: createdId,
          module: doc.module,
          sectionKey: doc.sectionKey,
          sectionLabel: doc.sectionLabel,
          title: doc.title.trim() || doc.sectionLabel,
          memoNo: normMemo,
          memoDate: normDate,
          fy: doc.fy,
          periodLabel: doc.periodLabel,
          snapshotKind: doc.snapshotKind,
          orientation: doc.orientation,
          isLocked: true,
          isFinalApproved: Boolean(doc.isFinalApproved),
          editCount: 0,
          sourceEntityId: doc.sourceEntityId,
          frozenPayload: doc.frozenPayload,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          officialArchives: [entry, ...existing],
        };
      });

      return {
        ok: true,
        archiveId: createdId,
        alreadyArchived: alreadyLockedSame,
        message: alreadyLockedSame
          ? 'এই স্মারকের পত্রটি ইতিমধ্যে অপরিবর্তনীয়ভাবে «পূর্ববর্তী পত্র»-এ সংরক্ষিত আছে।'
          : 'পত্রটি «পূর্ববর্তী পত্র» শাখায় স্থায়ী ও অপরিবর্তনীয়ভাবে সেভ হয়েছে!',
      };
    },
    []
  );

  const updateOfficialArchiveIntentional = useCallback(
    (
      id: string,
      patch: {
        memoNo?: string;
        memoDate?: string;
        title?: string;
        periodLabel?: string;
        orientation?: 'portrait' | 'landscape';
        frozenPayload?: unknown;
      }
    ): ActionResult => {
      const target = (dbRef.current.officialArchives || []).find((x) => x.id === id);
      if (!target) {
        return { ok: false, error: 'সংরক্ষিত পত্রটি পাওয়া যায়নি।' };
      }
      const nowIso = new Date().toISOString();
      setDb((prev) => ({
        ...prev,
        officialArchives: (prev.officialArchives || []).map((item) =>
          item.id === id
            ? {
                ...item,
                memoNo: patch.memoNo !== undefined ? patch.memoNo.trim() : item.memoNo,
                memoDate: patch.memoDate !== undefined ? patch.memoDate.trim() : item.memoDate,
                title: patch.title !== undefined ? patch.title.trim() : item.title,
                periodLabel:
                  patch.periodLabel !== undefined ? patch.periodLabel : item.periodLabel,
                orientation:
                  patch.orientation !== undefined ? patch.orientation : item.orientation,
                frozenPayload:
                  patch.frozenPayload !== undefined ? patch.frozenPayload : item.frozenPayload,
                isLocked: true,
                editCount: (item.editCount || 0) + 1,
                updatedAt: nowIso,
              }
            : item
        ),
      }));
      return {
        ok: true,
        message: 'ইচ্ছাকৃত সংশোধন সফলভাবে সেভ হয়েছে এবং পত্রটি পুনরায় লক করা হয়েছে!',
      };
    },
    []
  );

  const deleteOfficialArchive = useCallback((id: string): ActionResult => {
    setDb((prev) => ({
      ...prev,
      officialArchives: (prev.officialArchives || []).filter((x) => x.id !== id),
    }));
    return { ok: true, message: 'সংরক্ষিত পত্রটি তালিকা থেকে মুছে ফেলা হয়েছে।' };
  }, []);

  const saveAllocOrderForm = useCallback((key: string, patch: Partial<AllocOrderFormFields>) => {
    setDb((prev) => {
      const cur = prev.allocOrderForms?.[key] || {
        ministryDate: '',
        ministryMemo: '',
        dcDate: '',
        dcMemo: '',
        dfcMonth: '',
        dfcDate: '',
        dfcMemo: '',
        targetMonth: '',
        deadlineDate: '',
        ownMemoSuffix: '',
        bangabdaDate: '',
        ownDate: '',
        copyMillerText: '',
      };
      return {
        ...prev,
        allocOrderForms: {
          ...(prev.allocOrderForms || {}),
          [key]: { ...cur, ...patch },
        },
      };
    });
  }, []);

  // --- LSD Operations ---
  const saveLsdReceiptSector = useCallback(
    (sector: Omit<LsdReceiptSector, 'id'>, existingId?: string): ActionResult => {
      const name = sector.name.trim();
      if (!name) return { ok: false, error: 'প্রাপ্তি খাতের নাম লিখুন।' };
      const khamalCode =
        sector.khamalCode !== undefined ? sector.khamalCode.trim() : undefined;
      setDb((prev) => {
        const list =
          prev.lsdReceiptSectors && prev.lsdReceiptSectors.length > 0
            ? prev.lsdReceiptSectors
            : [...DEFAULT_LSD_RECEIPT_SECTORS];
        if (existingId) {
          return {
            ...prev,
            lsdReceiptSectors: list.map((s) =>
              s.id === existingId
                ? {
                    ...s,
                    ...sector,
                    name,
                    khamalCode: khamalCode !== undefined ? khamalCode : s.khamalCode,
                    id: existingId,
                  }
                : s
            ),
          };
        }
        const nextOrder =
          list.reduce((mx, x) => Math.max(mx, Number(x.order) || 0), 0) + 1;
        return {
          ...prev,
          lsdReceiptSectors: [
            ...list,
            {
              ...sector,
              name,
              khamalCode: khamalCode ?? '',
              order: sector.order || nextOrder,
              id: uid('lsec'),
            },
          ],
        };
      });
      return { ok: true, message: 'এলএসডি প্রাপ্তি খাত সংরক্ষিত হয়েছে!' };
    },
    []
  );

  const deleteLsdReceiptSector = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      lsdReceiptSectors: (prev.lsdReceiptSectors || DEFAULT_LSD_RECEIPT_SECTORS).filter(
        (s) => s.id !== id
      ),
    }));
  }, []);

  const saveLsdKhamarsBatch = useCallback(
    (
      rows: Array<
        Omit<LsdKhamar, 'id' | 'createdAt' | 'shortfallQty'> & {
          shortfallQty?: number;
        }
      >
    ): ActionResult => {
      const validRows = rows.filter(
        (r) =>
          r.khamarNo.trim() &&
          (Number(r.initialBags) > 0 || Number(r.initialQty) > 0)
      );
      if (validRows.length === 0) {
        return {
          ok: false,
          error: 'অন্তত একটি খামালের নম্বর, বস্তা ও পরিমাণ (মে.টন) প্রদান করুন।',
        };
      }

      // Enforce unique serial per commodity per year
      const curKhamars = dbRef.current.lsdKhamars || [];
      const existingSerialKeys = new Set<string>();
      for (const k of curKhamars) {
        const parsed = parseKhamalSerialAndCard(k);
        if (parsed.serial !== null && parsed.serial > 0) {
          existingSerialKeys.add(
            `${k.commodity}::${extractReceiptYear(k.receiptDate)}::${parsed.serial}`
          );
        }
      }
      const batchSerialKeys = new Set<string>();
      for (const r of validRows) {
        const parsed = parseKhamalSerialAndCard(r);
        if (parsed.serial !== null && parsed.serial > 0) {
          const yr = extractReceiptYear(r.receiptDate);
          const key = `${r.commodity}::${yr}::${parsed.serial}`;
          if (existingSerialKeys.has(key) || batchSerialKeys.has(key)) {
            return {
              ok: false,
              error: `${toBnDigits(yr)} সালে ${r.commodity}-এর খামাল সিরিয়াল নং ${toBnDigits(parsed.serial)} ইতিমধ্যে ব্যবহৃত হয়েছে। একই বছরে একই সিরিয়াল দ্বিতীয়বার ব্যবহার করা যাবে না।`,
            };
          }
          batchSerialKeys.add(key);
        }
      }

      const nowIso = new Date().toISOString();
      const newItems: LsdKhamar[] = validRows.map((r) => {
        const parsed = parseKhamalSerialAndCard(r);
        return {
          ...r,
          id: uid('khm'),
          khamarNo: r.khamarNo.trim(),
          khamalCode: r.khamalCode?.trim() || parsed.code || undefined,
          khamalSerial: r.khamalSerial ?? (parsed.serial ?? undefined),
          khamalCardNo: r.khamalCardNo?.trim() || parsed.cardNo || undefined,
          godownNo: r.godownNo.trim() || '০১',
          receiptDate: r.receiptDate || todayIsoDate(),
          initialBags: Math.max(0, Math.round(Number(r.initialBags) || 0)),
          initialQty: round3(Math.max(0, Number(r.initialQty) || 0)),
          shortfallQty: round3(Math.max(0, Number(r.shortfallQty) || 0)),
          createdAt: nowIso,
        };
      });
      setDb((prev) => ({
        ...prev,
        lsdKhamars: [...(prev.lsdKhamars || []), ...newItems],
      }));
      const sheetWarn = getLsdOfflineOrSyncWarning();
      return {
        ok: true,
        message: `${toBnDigits(newItems.length)}টি খামাল এলএসডি মজুদে যুক্ত হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const updateLsdKhamar = useCallback(
    (id: string, patch: Partial<Omit<LsdKhamar, 'id'>>): ActionResult => {
      const curKhamars = dbRef.current.lsdKhamars || [];
      const existing = curKhamars.find((k) => k.id === id);
      if (existing) {
        const merged = { ...existing, ...patch };
        const parsed = parseKhamalSerialAndCard(merged);
        if (parsed.serial !== null && parsed.serial > 0) {
          const yr = extractReceiptYear(merged.receiptDate);
          const duplicate = curKhamars.find((other) => {
            if (other.id === id) return false;
            if (other.commodity !== merged.commodity) return false;
            if (extractReceiptYear(other.receiptDate) !== yr) return false;
            return parseKhamalSerialAndCard(other).serial === parsed.serial;
          });
          if (duplicate) {
            return {
              ok: false,
              error: `${toBnDigits(yr)} সালে ${merged.commodity}-এর সিরিয়াল নং ${toBnDigits(parsed.serial)} অন্য একটি খামালে (${toBnDigits(duplicate.khamarNo)}) ব্যবহৃত আছে।`,
            };
          }
        }
      }

      setDb((prev) => ({
        ...prev,
        lsdKhamars: (prev.lsdKhamars || []).map((k) =>
          k.id === id
            ? {
                ...k,
                ...patch,
                initialBags:
                  patch.initialBags !== undefined
                    ? Math.max(0, Math.round(Number(patch.initialBags) || 0))
                    : k.initialBags,
                initialQty:
                  patch.initialQty !== undefined
                    ? round3(Math.max(0, Number(patch.initialQty) || 0))
                    : k.initialQty,
              }
            : k
        ),
      }));
      return { ok: true, message: 'খামালের তথ্য হালনাগাদ হয়েছে।' };
    },
    []
  );

  const deleteLsdKhamar = useCallback((id: string): ActionResult => {
    const curDb = dbRef.current;
    const isUsed = (curDb.lsdDeliveries || []).some((d) =>
      (d.khamarAllocations || []).some((a) => a.khamarId === id)
    );
    if (isUsed) {
      return {
        ok: false,
        error:
          'এই খামাল থেকে ইতিমধ্যে ডিও বিতরণ রেকর্ড করা আছে। আগে সংশ্লিষ্ট বিতরণ মুছুন।',
      };
    }
    setDb((prev) => ({
      ...prev,
      lsdKhamars: (prev.lsdKhamars || []).filter((k) => k.id !== id),
    }));
    return { ok: true, message: 'খামালটি মুছে ফেলা হয়েছে।' };
  }, []);

  const adjustLsdKhamarShortfall = useCallback(
    (
      khamarId: string,
      shortfallQty: number,
      shortfallDate: string,
      shortfallNote?: string,
      preferredNextKhamarIds: string[] = []
    ): ActionResult => {
      const curDb = dbRef.current;
      const res = applyKhamarShortfallWithCascade(
        curDb.lsdKhamars || [],
        curDb.lsdDeliveries || [],
        khamarId,
        shortfallQty,
        shortfallDate,
        shortfallNote,
        preferredNextKhamarIds
      );
      if (!res.ok) {
        return { ok: false, error: res.error || 'ঘাটতি সমন্বয় করা যায়নি।' };
      }
      setDb((prev) => ({
        ...prev,
        lsdKhamars: res.khamars,
        lsdDeliveries: res.deliveries,
      }));
      if (res.shiftedQty > 0.0005) {
        return {
          ok: true,
          message: `ঘাটতি সমন্বয় হয়েছে! অতিরিক্ত ${toBnDigits(res.shiftedQty)} মে.টন স্বয়ংক্রিয়ভাবে পরবর্তী খামালে স্থানান্তর হয়েছে (${res.shiftedDetails.join('; ')})।`,
        };
      }
      return { ok: true, message: 'গুদাম ঘাটতি সফলভাবে সমন্বয় হয়েছে।' };
    },
    []
  );

  const recordLsdDelivery = useCallback(
    (
      doIds: string[],
      orderedKhamarIds: string[],
      deliveryDate: string,
      note?: string
    ): ActionResult => {
      if (doIds.length === 0) {
        return { ok: false, error: 'অন্তত একটি ডিও নির্বাচন করুন।' };
      }
      if (orderedKhamarIds.length === 0) {
        return { ok: false, error: 'অন্তত একটি খামাল নির্বাচন করুন।' };
      }
      const curDb = dbRef.current;
      const khamars = curDb.lsdKhamars || [];
      const deliveries = curDb.lsdDeliveries || [];
      const { pendingDos } = getPendingDOsForLsd(curDb.doIssues, deliveries);
      const selectedPending = pendingDos.filter((p) => doIds.includes(p.doIssue.id));
      if (selectedPending.length === 0) {
        return { ok: false, error: 'নির্বাচিত ডিওগুলোতে অবশিষ্ট পরিমাণ নেই।' };
      }
      const balances = computeKhamarBalances(khamars, deliveries);
      const sim = simulateLsdDeliveryCascade(selectedPending, orderedKhamarIds, balances);
      if (sim.totalAllocatedQty <= 0.0005) {
        return {
          ok: false,
          error:
            'নির্বাচিত খামালগুলোতে নির্বাচিত ডিও-এর পণ্য (চাল/গম) অনুযায়ী পর্যাপ্ত মজুদ ব্যালেন্স নেই।',
        };
      }

      const nowIso = new Date().toISOString();
      const created: LsdDeliveryItem[] = sim.plans
        .filter((p) => p.allocatedQty > 0.0005)
        .map((p) => ({
          id: uid('ldel'),
          deliveryType: 'do',
          deliveryDate: deliveryDate || todayIsoDate(),
          doId: p.doItem.doIssue.id,
          doNo: p.doItem.doIssue.doNo,
          category: p.doItem.doIssue.category,
          commodity: p.doItem.commodity,
          recipientName: p.doItem.doIssue.recipientName,
          totalRequestedQty: p.doItem.remainingQty,
          khamarAllocations: p.allocations,
          note: note?.trim() || undefined,
          createdAt: nowIso,
        }));

      setDb((prev) => ({
        ...prev,
        lsdDeliveries: [...(prev.lsdDeliveries || []), ...created],
      }));

      const sheetWarn = getLsdOfflineOrSyncWarning();

      if (sim.totalUnfilledQty > 0.0005) {
        return {
          ok: true,
          message: `${toBnDigits(created.length)}টি ডিও-এর বিপরীতে ${toBnDigits(sim.totalAllocatedQty)} মে.টন বিতরণ হয়েছে (${toBnDigits(sim.totalUnfilledQty)} মে.টন ব্যালেন্স স্বল্পতায় অবশিষ্ট রইলো)।`,
          warning: sheetWarn,
        };
      }
      return {
        ok: true,
        message: `${toBnDigits(created.length)}টি ডিও-এর মোট ${toBnDigits(sim.totalAllocatedQty)} মে.টন খামাল থেকে বিতরণ সম্পন্ন হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const recordLsdKhamalDirectDelivery = useCallback(
    (params: {
      khamarId: string;
      deliveryDate: string;
      items: Array<{ doId: string; qty: number; bags: number }>;
      note?: string;
    }): ActionResult => {
      if (!params.khamarId) {
        return { ok: false, error: 'অনুগ্রহ করে একটি খামাল নির্বাচন করুন।' };
      }
      const cleanItems = (params.items || [])
        .map((it) => ({
          doId: it.doId,
          qty: round3(Math.max(0, Number(it.qty) || 0)),
          bags: Math.max(0, Math.round(Number(it.bags) || 0)),
        }))
        .filter((it) => it.qty > 0.0005);

      if (cleanItems.length === 0) {
        return { ok: false, error: 'বিতরণের জন্য অন্তত একটি ডিও ও পরিমাণ নির্বাচন করুন।' };
      }

      const curDb = dbRef.current;
      const khamars = curDb.lsdKhamars || [];
      const deliveries = curDb.lsdDeliveries || [];
      const balances = computeKhamarBalances(khamars, deliveries);
      const bal = balances.find((b) => b.khamar.id === params.khamarId);
      if (!bal) {
        return { ok: false, error: 'নির্বাচিত খামালটি পাওয়া যায়নি।' };
      }

      const totalQty = round3(cleanItems.reduce((s, it) => s + it.qty, 0));
      const totalBags = cleanItems.reduce((s, it) => s + it.bags, 0);

      if (totalQty > bal.verifiedQty + 0.0005) {
        return {
          ok: false,
          error: `খামাল ${toBnDigits(bal.khamar.khamarNo)}-এ অবশিষ্ট মজুদ ${toBnDigits(bal.verifiedQty)} মে.টন — এর চেয়ে বেশি (${toBnDigits(totalQty)} মে.টন) বিতরণ করা যাবে না।`,
        };
      }
      if (totalBags > bal.verifiedBags) {
        return {
          ok: false,
          error: `খামাল ${toBnDigits(bal.khamar.khamarNo)}-এ ${toBnDigits(bal.verifiedBags)}টির বেশি বস্তা নেই (${toBnDigits(totalBags)} বস্তা দেওয়া হয়েছে)।`,
        };
      }

      const { pendingDos } = getPendingDOsForLsd(curDb.doIssues, deliveries);
      const pendingById = new Map(pendingDos.map((p) => [p.doIssue.id, p]));
      const nowIso = new Date().toISOString();
      const created: LsdDeliveryItem[] = [];

      for (const it of cleanItems) {
        const pending = pendingById.get(it.doId);
        if (!pending) {
          return { ok: false, error: 'নির্বাচিত একটি ডিও পেন্ডিং তালিকায় নেই।' };
        }
        if (pending.commodity !== bal.khamar.commodity) {
          return {
            ok: false,
            error: `ডিও নং ${toBnDigits(pending.doIssue.doNo)} (${pending.commodity}) এই খামালের পণ্য (${bal.khamar.commodity})-এর সাথে মিলছে না।`,
          };
        }
        if (it.qty > pending.remainingQty + 0.0005) {
          return {
            ok: false,
            error: `ডিও নং ${toBnDigits(pending.doIssue.doNo)}-এর অবশিষ্ট পরিমাণ ${toBnDigits(pending.remainingQty)} মে.টনের বেশি দেওয়া যাবে না।`,
          };
        }
        created.push({
          id: uid('ldel'),
          deliveryType: 'do',
          deliveryDate: params.deliveryDate || todayIsoDate(),
          doId: pending.doIssue.id,
          doNo: pending.doIssue.doNo,
          category: pending.doIssue.category,
          commodity: pending.commodity,
          recipientName: pending.doIssue.recipientName,
          totalRequestedQty: pending.remainingQty,
          khamarAllocations: [
            {
              khamarId: bal.khamar.id,
              khamarNo: bal.khamar.khamarNo,
              godownNo: bal.khamar.godownNo,
              bags: it.bags,
              qty: it.qty,
            },
          ],
          note: params.note?.trim() || undefined,
          createdAt: nowIso,
        });
      }

      setDb((prev) => ({
        ...prev,
        lsdDeliveries: [...(prev.lsdDeliveries || []), ...created],
      }));

      const sheetWarn = getLsdOfflineOrSyncWarning();

      return {
        ok: true,
        message: `খামাল ${toBnDigits(bal.khamar.khamarNo)} থেকে ${toBnDigits(created.length)}টি ডিও-এর ${toBnDigits(totalQty)} মে.টন (${toBnDigits(totalBags)} বস্তা) বিতরণ সম্পন্ন হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const recordLsdVInvoiceTransfer = useCallback(
    (params: {
      vInvoiceNo: string;
      destinationCenter: string;
      commodity: LsdCommodity;
      deliveryDate: string;
      allocations: Array<{ khamarId: string; bags: number; qty: number }>;
      note?: string;
    }): ActionResult => {
      const cleanInv = params.vInvoiceNo.trim();
      const cleanCenter = params.destinationCenter.trim();
      if (!cleanInv) {
        return { ok: false, error: 'ভি ইনভয়েস নং প্রদান করুন।' };
      }
      if (!cleanCenter) {
        return { ok: false, error: 'যে কেন্দ্রে প্রেরণ করা হয়েছে সেই কেন্দ্রের নাম লিখুন।' };
      }
      if (!params.allocations || params.allocations.length === 0) {
        return { ok: false, error: 'অন্তত একটি খামাল নির্বাচন করুন।' };
      }

      const curDb = dbRef.current;
      const balances = computeKhamarBalances(
        curDb.lsdKhamars || [],
        curDb.lsdDeliveries || []
      );
      const balMap = new Map(balances.map((b) => [b.khamar.id, b]));
      const builtAllocs: LsdKhamarAllocation[] = [];

      for (const req of params.allocations) {
        const b = balMap.get(req.khamarId);
        if (!b) continue;
        const bags = Math.max(0, Math.round(Number(req.bags) || 0));
        const qty = round3(Math.max(0, Number(req.qty) || 0));
        if (bags <= 0 && qty <= 0.0005) continue;
        if (qty > b.verifiedQty + 0.0005) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ পর্যাপ্ত মজুদ (${toBnDigits(b.verifiedQty)} মে.টন) নেই।`,
          };
        }
        if (bags > b.verifiedBags) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ ${toBnDigits(b.verifiedBags)}টির বেশি বস্তা নেই।`,
          };
        }
        builtAllocs.push({
          khamarId: b.khamar.id,
          khamarNo: b.khamar.khamarNo,
          godownNo: b.khamar.godownNo,
          bags,
          qty,
        });
      }

      if (builtAllocs.length === 0) {
        return { ok: false, error: 'সঠিক বস্তা ও পরিমাণ (মে.টন) প্রদান করুন।' };
      }

      const totalQty = round3(builtAllocs.reduce((s, a) => s + a.qty, 0));
      const newItem: LsdDeliveryItem = {
        id: uid('ldel'),
        deliveryType: 'v-invoice',
        deliveryDate: params.deliveryDate || todayIsoDate(),
        doId: '',
        doNo: toBnDigits(cleanInv),
        vInvoiceNo: toBnDigits(cleanInv),
        destinationCenter: cleanCenter,
        category: 'অন্য কেন্দ্রে প্রেরণ',
        commodity: params.commodity,
        recipientName: cleanCenter,
        totalRequestedQty: totalQty,
        khamarAllocations: builtAllocs,
        note: params.note?.trim() || undefined,
        createdAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        lsdDeliveries: [...(prev.lsdDeliveries || []), newItem],
      }));

      const sheetWarn = getLsdOfflineOrSyncWarning();

      return {
        ok: true,
        message: `ভি ইনভয়েস ${toBnDigits(cleanInv)} মূলে ${cleanCenter}-এ ${toBnDigits(totalQty)} মে.টন প্রেরণ সংরক্ষিত হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const recordLsdPaddyCrushing = useCallback(
    (params: {
      millName: string;
      deliveryDate: string;
      allocations: Array<{ khamarId: string; bags: number; qty: number }>;
      note?: string;
    }): ActionResult => {
      const cleanMill = params.millName.trim();
      if (!cleanMill) {
        return { ok: false, error: 'ক্রাশিংয়ের জন্য মিলের নাম নির্বাচন বা লিখুন।' };
      }
      if (!params.allocations || params.allocations.length === 0) {
        return { ok: false, error: 'অন্তত একটি ধানের খামাল নির্বাচন করুন।' };
      }

      const curDb = dbRef.current;
      const balances = computeKhamarBalances(
        curDb.lsdKhamars || [],
        curDb.lsdDeliveries || []
      );
      const balMap = new Map(balances.map((b) => [b.khamar.id, b]));
      const builtAllocs: LsdKhamarAllocation[] = [];

      for (const req of params.allocations) {
        const b = balMap.get(req.khamarId);
        if (!b || b.khamar.commodity !== 'ধান') continue;
        const bags = Math.max(0, Math.round(Number(req.bags) || 0));
        const qty = round3(Math.max(0, Number(req.qty) || 0));
        if (bags <= 0 && qty <= 0.0005) continue;
        if (qty > b.verifiedQty + 0.0005) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ পর্যাপ্ত ধান (${toBnDigits(b.verifiedQty)} মে.টন) নেই।`,
          };
        }
        if (bags > b.verifiedBags) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ ${toBnDigits(b.verifiedBags)}টির বেশি বস্তা নেই।`,
          };
        }
        builtAllocs.push({
          khamarId: b.khamar.id,
          khamarNo: b.khamar.khamarNo,
          godownNo: b.khamar.godownNo,
          bags,
          qty,
        });
      }

      if (builtAllocs.length === 0) {
        return { ok: false, error: 'সঠিক ধানের খামাল, বস্তা ও পরিমাণ প্রদান করুন।' };
      }

      const totalQty = round3(builtAllocs.reduce((s, a) => s + a.qty, 0));
      const totalBags = builtAllocs.reduce((s, a) => s + a.bags, 0);
      const newItem: LsdDeliveryItem = {
        id: uid('ldel'),
        deliveryType: 'crushing',
        deliveryDate: params.deliveryDate || todayIsoDate(),
        doId: '',
        doNo: 'ক্রাশিং',
        millName: cleanMill,
        category: 'ধান ক্রাশিং',
        commodity: 'ধান',
        recipientName: cleanMill,
        totalRequestedQty: totalQty,
        khamarAllocations: builtAllocs,
        note: params.note?.trim() || undefined,
        createdAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        lsdDeliveries: [...(prev.lsdDeliveries || []), newItem],
      }));

      const sheetWarn = getLsdOfflineOrSyncWarning();

      return {
        ok: true,
        message: `${cleanMill}-এ ক্রাশিংয়ের জন্য ${toBnDigits(builtAllocs.length)}টি খামালের ${toBnDigits(totalBags)} বস্তা (${toBnDigits(totalQty)} মে.টন) ধান প্রেরণ সংরক্ষিত হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const updateLsdDelivery = useCallback(
    (
      id: string,
      params: {
        deliveryDate: string;
        allocations: Array<{ khamarId: string; bags: number; qty: number }>;
        note?: string;
        vInvoiceNo?: string;
        destinationCenter?: string;
        millName?: string;
      }
    ): ActionResult => {
      const curDb = dbRef.current;
      const allDeliveries = curDb.lsdDeliveries || [];
      const target = allDeliveries.find((d) => d.id === id);
      if (!target) {
        return { ok: false, error: 'সম্পাদনার জন্য বিতরণ রেকর্ডটি পাওয়া যায়নি।' };
      }

      const otherDeliveries = allDeliveries.filter((d) => d.id !== id);
      const balances = computeKhamarBalances(curDb.lsdKhamars || [], otherDeliveries);
      const balMap = new Map(balances.map((b) => [b.khamar.id, b]));

      const dType = target.deliveryType || 'do';
      const cleanInv = (params.vInvoiceNo ?? target.vInvoiceNo ?? '').trim();
      const cleanCenter = (params.destinationCenter ?? target.destinationCenter ?? '').trim();
      const cleanMill = (params.millName ?? target.millName ?? '').trim();

      if (dType === 'v-invoice') {
        if (!cleanInv) return { ok: false, error: 'ভি ইনভয়েস নং প্রদান করুন।' };
        if (!cleanCenter) return { ok: false, error: 'প্রেরিত কেন্দ্রের নাম লিখুন।' };
      }
      if (dType === 'crushing' && !cleanMill) {
        return { ok: false, error: 'মিলের নাম লিখুন।' };
      }

      const builtAllocs: LsdKhamarAllocation[] = [];
      for (const req of params.allocations || []) {
        const b = balMap.get(req.khamarId);
        if (!b || b.khamar.commodity !== target.commodity) continue;
        const bags = Math.max(0, Math.round(Number(req.bags) || 0));
        const qty = round3(Math.max(0, Number(req.qty) || 0));
        if (bags <= 0 && qty <= 0.0005) continue;
        if (qty > b.verifiedQty + 0.0005) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ পর্যাপ্ত মজুদ (${toBnDigits(b.verifiedQty)} মে.টন) নেই।`,
          };
        }
        if (bags > b.verifiedBags) {
          return {
            ok: false,
            error: `খামাল ${toBnDigits(b.khamar.khamarNo)}-এ ${toBnDigits(b.verifiedBags)}টির বেশি বস্তা নেই।`,
          };
        }
        builtAllocs.push({
          khamarId: b.khamar.id,
          khamarNo: b.khamar.khamarNo,
          godownNo: b.khamar.godownNo,
          bags,
          qty,
        });
      }

      if (builtAllocs.length === 0) {
        return {
          ok: false,
          error:
            'অন্তত একটি খামাল, বস্তা ও পরিমাণ দিন অথবা সম্পূর্ণ ফেরত নিতে "পেন্ডিংয়ে নিন" ব্যবহার করুন।',
        };
      }

      const totalNewQty = round3(builtAllocs.reduce((s, a) => s + a.qty, 0));
      if (dType === 'do' && target.doId) {
        const doIssue = curDb.doIssues.find((d) => d.id === target.doId);
        if (doIssue) {
          const otherDeliveredForDo = round3(
            otherDeliveries
              .filter((d) => d.doId === target.doId)
              .reduce(
                (s, d) => s + d.khamarAllocations.reduce((x, a) => x + a.qty, 0),
                0
              )
          );
          const maxAllowed = round3(Math.max(0, doIssue.allocationQty - otherDeliveredForDo));
          if (totalNewQty > maxAllowed + 0.0005) {
            return {
              ok: false,
              error: `ডিও নং ${toBnDigits(target.doNo)}-এর সর্বোচ্চ অবশিষ্ট পরিমাণ ${toBnDigits(maxAllowed)} মে.টন-এর বেশি বিতরণ করা যাবে না।`,
            };
          }
        }
      }

      setDb((prev) => ({
        ...prev,
        lsdDeliveries: (prev.lsdDeliveries || []).map((item) => {
          if (item.id !== id) return item;
          return {
            ...item,
            deliveryDate: params.deliveryDate || item.deliveryDate,
            khamarAllocations: builtAllocs,
            note: params.note?.trim() || undefined,
            ...(dType === 'v-invoice'
              ? {
                  vInvoiceNo: cleanInv,
                  doNo: cleanInv,
                  destinationCenter: cleanCenter,
                  recipientName: cleanCenter,
                  totalRequestedQty: totalNewQty,
                }
              : dType === 'crushing'
                ? {
                    millName: cleanMill,
                    recipientName: cleanMill,
                    totalRequestedQty: totalNewQty,
                  }
                : {}),
          };
        }),
      }));

      const sheetWarn = getLsdOfflineOrSyncWarning();

      return {
        ok: true,
        message: `বিতরণ রেকর্ড (${toBnDigits(totalNewQty)} মে.টন) সফলভাবে আপডেট হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const revertLsdDeliveryToPending = useCallback((id: string): ActionResult => {
    const curDb = dbRef.current;
    const target = (curDb.lsdDeliveries || []).find((d) => d.id === id);
    if (!target) {
      return { ok: false, error: 'রেকর্ডটি পাওয়া যায়নি।' };
    }
    setDb((prev) => ({
      ...prev,
      lsdDeliveries: (prev.lsdDeliveries || []).filter((d) => d.id !== id),
    }));
    const dType = target.deliveryType || 'do';
    return {
      ok: true,
      message:
        dType === 'do'
          ? `ডিও নং ${toBnDigits(target.doNo)} (${target.category}) পুনরায় সংশ্লিষ্ট খাতের পেন্ডিংয়ে ফেরত নেওয়া হয়েছে ও খামালের মজুদ সমন্বয় হয়েছে।`
          : 'প্রেরণ রেকর্ড বাতিল করে খামালের মজুদ ফেরত আনা হয়েছে।',
    };
  }, []);

  const deleteLsdDelivery = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      lsdDeliveries: (prev.lsdDeliveries || []).filter((d) => d.id !== id),
    }));
  }, []);

  const updateLsdSettings = useCallback((patch: Partial<LsdSettings>) => {
    setDb((prev) => ({
      ...prev,
      lsdSettings: {
        ...DEFAULT_LSD_SETTINGS,
        ...(prev.lsdSettings || {}),
        ...patch,
      },
    }));
  }, []);

  const saveLsdEmptyBagsBatch = useCallback(
    (rows: Array<Omit<LsdEmptyBagEntry, 'id' | 'createdAt'>>): ActionResult => {
      const validRows = rows.filter((r) => {
        const bags = Math.max(0, Math.round(Number(r.bags) || 0));
        const shortfall = Math.max(0, Math.round(Number(r.shortfallBags) || 0));
        return bags > 0 || shortfall > 0;
      });
      if (validRows.length === 0) {
        return { ok: false, error: 'অনুগ্রহ করে খালি বস্তার সঠিক সংখ্যা প্রদান করুন।' };
      }
      const nowIso = new Date().toISOString();
      const newItems: LsdEmptyBagEntry[] = validRows.map((r) => ({
        id: uid('ebg'),
        godownNo: (r.godownNo || '').trim() || '০১',
        bagType: r.bagType === '৩০ কেজি' ? '৩০ কেজি' : '৫০ কেজি',
        entryDate: r.entryDate || todayIsoDate(),
        direction: r.direction === 'বিতরণ' ? 'বিতরণ' : 'প্রাপ্তি',
        bags: Math.max(0, Math.round(Number(r.bags) || 0)),
        shortfallBags: Math.max(0, Math.round(Number(r.shortfallBags) || 0)) || undefined,
        sourceOrNote: r.sourceOrNote?.trim() || undefined,
        createdAt: nowIso,
      }));
      setDb((prev) => ({
        ...prev,
        lsdEmptyBags: [...(prev.lsdEmptyBags || []), ...newItems],
      }));
      const sheetWarn = getLsdOfflineOrSyncWarning();
      return {
        ok: true,
        message: `${toBnDigits(newItems.length)}টি খালি বস্তার এন্ট্রি সংরক্ষিত হয়েছে!`,
        warning: sheetWarn,
      };
    },
    []
  );

  const updateLsdEmptyBag = useCallback(
    (id: string, patch: Partial<Omit<LsdEmptyBagEntry, 'id'>>): ActionResult => {
      setDb((prev) => ({
        ...prev,
        lsdEmptyBags: (prev.lsdEmptyBags || []).map((item) =>
          item.id === id
            ? {
                ...item,
                ...patch,
                godownNo:
                  patch.godownNo !== undefined
                    ? patch.godownNo.trim() || '০১'
                    : item.godownNo,
                bags:
                  patch.bags !== undefined
                    ? Math.max(0, Math.round(Number(patch.bags) || 0))
                    : item.bags,
                shortfallBags:
                  patch.shortfallBags !== undefined
                    ? Math.max(0, Math.round(Number(patch.shortfallBags) || 0)) || undefined
                    : item.shortfallBags,
                sourceOrNote:
                  patch.sourceOrNote !== undefined
                    ? patch.sourceOrNote.trim() || undefined
                    : item.sourceOrNote,
              }
            : item
        ),
      }));
      return { ok: true, message: 'খালি বস্তার তথ্য হালনাগাদ হয়েছে।' };
    },
    []
  );

  const deleteLsdEmptyBag = useCallback((id: string): ActionResult => {
    setDb((prev) => ({
      ...prev,
      lsdEmptyBags: (prev.lsdEmptyBags || []).filter((item) => item.id !== id),
    }));
    return { ok: true, message: 'খালি বস্তার এন্ট্রিটি মুছে ফেলা হয়েছে।' };
  }, []);

  // --- Accounts Operations (`অর্থ`) ---
  const saveAccountTransaction = useCallback(
    (tx: Omit<AccountTransaction, 'id' | 'createdAt'>, existingId?: string): ActionResult => {
      if (!tx.head.trim() || !(Number(tx.amount) > 0)) {
        return { ok: false, error: 'খাতের নাম এবং সঠিক টাকার পরিমাণ লিখুন।' };
      }
      setDb((prev) => {
        const list = prev.accountTransactions || [];
        if (existingId) {
          return {
            ...prev,
            accountTransactions: list.map((x) =>
              x.id === existingId ? { ...x, ...tx, head: tx.head.trim() } : x
            ),
          };
        }
        return {
          ...prev,
          accountTransactions: [
            ...list,
            {
              ...tx,
              head: tx.head.trim(),
              amount: Number(tx.amount) || 0,
              id: uid('actx'),
              createdAt: new Date().toISOString(),
            },
          ],
        };
      });
      return { ok: true, message: 'হিসাব এন্ট্রি সংরক্ষিত হয়েছে!' };
    },
    []
  );

  const deleteAccountTransaction = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      accountTransactions: (prev.accountTransactions || []).filter((x) => x.id !== id),
    }));
  }, []);

  const saveAccountBudgetHead = useCallback(
    (head: Omit<AccountBudgetHead, 'id'>, existingId?: string): ActionResult => {
      if (!head.headName.trim()) {
        return { ok: false, error: 'বাজেট খাতের নাম লিখুন।' };
      }
      setDb((prev) => {
        const list = prev.accountBudgets || [];
        if (existingId) {
          return {
            ...prev,
            accountBudgets: list.map((b) =>
              b.id === existingId ? { ...head, id: existingId } : b
            ),
          };
        }
        return {
          ...prev,
          accountBudgets: [...list, { ...head, id: uid('abud') }],
        };
      });
      return { ok: true, message: 'বাজেট খাত সংরক্ষিত হয়েছে!' };
    },
    []
  );

  const deleteAccountBudgetHead = useCallback((id: string) => {
    setDb((prev) => ({
      ...prev,
      accountBudgets: (prev.accountBudgets || []).filter((b) => b.id !== id),
    }));
  }, []);

  // --- Full Accounts System (`হিসাব ও অর্থ শাখা`) ---
  const updateAccountsSettings = useCallback(
    (patch: Partial<AccountsOfficeSettings>): ActionResult => {
      if (patch.fy !== undefined) {
        const cleanFy = bnToEnDigits(patch.fy).trim();
        if (!/^\d{4}-\d{4}$/.test(cleanFy)) {
          return { ok: false, error: 'অর্থবছর 2025-2026 এই ধরনে লিখুন।' };
        }
        patch = { ...patch, fy: cleanFy };
      }
      if (patch.officeId !== undefined) {
        patch = { ...patch, officeId: bnToEnDigits(patch.officeId).trim() };
      }
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        return {
          ...prev,
          accounts: {
            ...acc,
            settings: {
              ...acc.settings,
              ...patch,
            },
          },
        };
      });
      return { ok: true, message: 'অর্থ শাখার সেটিংস সেভ হয়েছে।' };
    },
    []
  );

  const saveAccountsProcRatesForFy = useCallback(
    (fy: string, rates: AccountsProcurementRates): ActionResult => {
      const cleanFy = bnToEnDigits(fy).trim();
      if (!/^\d{4}-\d{4}$/.test(cleanFy)) {
        return { ok: false, error: 'সঠিক অর্থবছর নির্বাচন করুন।' };
      }
      const cleanRates: AccountsProcurementRates = {
        bd: Number(rates.bd) || 0,
        ad: Number(rates.ad) || 0,
        bc: Number(rates.bc) || 0,
        ac: Number(rates.ac) || 0,
      };
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        return {
          ...prev,
          accounts: {
            ...acc,
            settings: {
              ...acc.settings,
              procRatesDefault: cleanRates,
              procRatesByFy: {
                ...(acc.settings.procRatesByFy || {}),
                [cleanFy]: cleanRates,
              },
            },
          },
        };
      });
      return { ok: true, message: `${toBnDigits(cleanFy)} অর্থবছরের ধান ও চালের সংগ্রহ মূল্য সেভ হয়েছে।` };
    },
    []
  );

  const addAccountsSector = useCallback((code: string, name: string): ActionResult => {
    const cleanCode = bnToEnDigits(code).trim();
    const cleanName = name.trim();
    if (!cleanCode || !cleanName) {
      return { ok: false, error: 'অর্থনৈতিক কোড এবং খাতের নাম দিন।' };
    }
    const curAcc = ensureAccountsData(dbRef.current.accounts, dbRef.current.officer);
    if (curAcc.sectors.some((s) => s.code === cleanCode)) {
      return { ok: false, error: `কোড ${toBnDigits(cleanCode)} ইতিমধ্যে রয়েছে।` };
    }
    setDb((prev) => {
      const acc = ensureAccountsData(prev.accounts, prev.officer);
      return {
        ...prev,
        accounts: {
          ...acc,
          sectors: [...acc.sectors, { code: cleanCode, name: cleanName }],
        },
      };
    });
    return { ok: true, message: 'নতুন অর্থনৈতিক খাত যোগ হয়েছে।' };
  }, []);

  const deleteAccountsSector = useCallback((code: string): ActionResult => {
    const cleanCode = bnToEnDigits(code).trim();
    setDb((prev) => {
      const acc = ensureAccountsData(prev.accounts, prev.officer);
      return {
        ...prev,
        accounts: {
          ...acc,
          sectors: acc.sectors.filter((s) => s.code !== cleanCode),
        },
      };
    });
    return { ok: true, message: 'খাত মুছে ফেলা হয়েছে।' };
  }, []);

  const saveAccountsTaxRates = useCallback(
    (taxRates: Record<string, AccountsTaxRate>): ActionResult => {
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        return {
          ...prev,
          accounts: {
            ...acc,
            taxRates,
          },
        };
      });
      return { ok: true, message: 'মূসক ও আয়কর হার সেভ হয়েছে।' };
    },
    []
  );

  const saveAccountsReg1Rows = useCallback(
    (fy: string, code: string, rows: AccountsReg1Row[]): ActionResult => {
      const cleanFy = bnToEnDigits(fy).trim();
      const cleanCode = bnToEnDigits(code).trim();
      const filtered = sortReg1RowsFifo(
        rows
          .filter(
            (r) =>
              r.date ||
              r.allotNo ||
              Number(r.allot) !== 0 ||
              r.billNo ||
              Number(r.billAmt) > 0 ||
              r.sig
          )
          .map((r) => ({
            ...r,
            id: r.id || uid('reg1'),
            fy: cleanFy,
            code: cleanCode,
            date: normalizeAccountsDateStr(r.date),
            allot: k2(accNum(r.allot)),
            billAmt: Math.max(0, k2(accNum(r.billAmt))),
          }))
      );

      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const others = acc.reg1.filter(
          (r) =>
            !(
              bnToEnDigits(r.fy).trim() === cleanFy &&
              bnToEnDigits(r.code).trim() === cleanCode
            )
        );
        return {
          ...prev,
          accounts: {
            ...acc,
            reg1: [...others, ...filtered],
          },
        };
      });
      return { ok: true, message: 'রেজিস্টার-১ সেভ হয়েছে।' };
    },
    []
  );

  const saveAccountsBill = useCallback(
    (bill: Omit<AccountsBill, 'id'> & { id?: string }): ActionResult & { billId?: string } => {
      const billId = bill.id || uid('abill');
      const cleanFy = bnToEnDigits(bill.fy).trim();
      const cleanCode = bnToEnDigits(bill.code).trim();
      const cleanItems = (bill.items || []).map((i) => {
        const rawQty = Number((i as { qty?: unknown }).qty);
        const qty = Number.isFinite(rawQty) && rawQty > 0 ? k2(rawQty) : undefined;
        const unit = typeof (i as { unit?: unknown }).unit === 'string' ? String((i as { unit?: unknown }).unit).trim() : '';
        const productName = typeof i.productName === 'string' ? i.productName.trim() : '';
        const memoNo = typeof i.memoNo === 'string' ? i.memoNo.trim() : '';
        const memoDate = i.memoDate ? normalizeAccountsDateStr(i.memoDate) : '';
        const vendorName = typeof i.vendorName === 'string' ? i.vendorName.trim() : '';
        const memoDesc = typeof i.memoDesc === 'string' ? i.memoDesc.trim() : '';
        return {
          desc: String(i.desc || ''),
          amt: k2(accNum(i.amt)),
          ...(qty !== undefined ? { qty } : {}),
          ...(unit ? { unit } : {}),
          ...(productName ? { productName } : {}),
          ...(memoNo ? { memoNo } : {}),
          ...(memoDate ? { memoDate } : {}),
          ...(vendorName ? { vendorName } : {}),
          ...(memoDesc ? { memoDesc } : {}),
        };
      });
      const cleanDeds = (bill.deds || []).map((d) => ({
        code: bnToEnDigits(d.code || '').trim(),
        name: String(d.name || ''),
        amt: k2(accNum(d.amt)),
        manual: Boolean(d.manual),
      }));
      const tokenDate = normalizeAccountsDateStr(bill.tokenDate);
      const voucherDate = normalizeAccountsDateStr(bill.voucherDate);
      const withdrawDate = normalizeAccountsDateStr(bill.withdrawDate);
      const isWithdrawn = Boolean(bill.withdrawn);
      const cleanSalaryMonth = normalizeAccountsMonthName(bill.salaryMonth) || String(bill.salaryMonth || '').trim();
      const resolvedWithdrawMonth = isWithdrawn
        ? String(
            normalizeAccountsMonthName(bill.withdrawMonth) ||
              detectAccountsMonthFromDate(withdrawDate || tokenDate || voucherDate || '') ||
              cleanSalaryMonth ||
              resolveAccountsBillMonth({
                ...bill,
                tokenDate,
                voucherDate,
                withdrawDate,
              }) ||
              ''
          ).trim()
        : '';

      let cleanBreakdown = Array.isArray(bill.salaryBreakdown)
        ? bill.salaryBreakdown
            .map((sb) => ({
              code: bnToEnDigits(sb.code || '').trim(),
              name: String(sb.name || ''),
              amt: k2(Number(sb.amt) || 0),
            }))
            .filter((sb) => sb.code && sb.amt > 0)
        : undefined;
      if ((!cleanBreakdown || cleanBreakdown.length === 0) && bill.billKind === 'salary') {
        const inferred = extractSalaryBreakdownFromItems(cleanItems);
        if (inferred.length > 0) cleanBreakdown = inferred;
      }
      const cleanEmpNames = Array.isArray(bill.salaryEmployeeNames)
        ? bill.salaryEmployeeNames.map((n) => String(n || '').trim()).filter(Boolean)
        : undefined;
      const cleanEmpEntries = Array.isArray(bill.salaryEmployeeEntries)
        ? bill.salaryEmployeeEntries
            .map((emp) => {
              const gross = Math.max(0, k2(Number(emp.gross) || 0));
              const ded = Math.max(0, k2(Number(emp.ded) || 0));
              const stamp = Math.max(0, k2(Number(emp.stamp) || 0));
              const net = Math.max(0, k2(emp.net !== undefined ? Number(emp.net) || 0 : gross - ded - stamp));
              return {
                ...(emp.empId ? { empId: String(emp.empId) } : {}),
                name: String(emp.name || '').trim(),
                ...(emp.desig ? { desig: String(emp.desig).trim() } : {}),
                gross,
                ded,
                stamp,
                net,
                ...(emp.dedNote ? { dedNote: String(emp.dedNote).trim() } : {}),
                ...(Array.isArray(emp.items) && emp.items.length > 0
                  ? {
                      items: emp.items
                        .map((it) => ({
                          code: bnToEnDigits(it.code || '').trim(),
                          name: String(it.name || ''),
                          amt: k2(Number(it.amt) || 0),
                        }))
                        .filter((it) => it.code && it.amt > 0),
                    }
                  : {}),
              };
            })
            .filter((emp) => emp.name)
        : undefined;

      const cleanStampDeduction =
        bill.stampDeduction !== undefined && bill.stampDeduction !== null
          ? Math.max(0, k2(Number(bill.stampDeduction) || 0))
          : undefined;

      const preliminaryBill: AccountsBill = {
        ...bill,
        id: billId,
        fy: cleanFy,
        code: cleanCode,
        tokenDate,
        voucherDate,
        prev: k2(accNum(bill.prev)),
        extra: k2(accNum(bill.extra)),
        reduce: k2(accNum(bill.reduce)),
        purta: k2(accNum(bill.purta)),
        items: cleanItems,
        deds: cleanDeds,
        ...(bill.billKind ? { billKind: bill.billKind } : {}),
        ...(bill.salarySubType ? { salarySubType: bill.salarySubType } : {}),
        ...(cleanSalaryMonth ? { salaryMonth: cleanSalaryMonth } : {}),
        ...(cleanBreakdown && cleanBreakdown.length > 0 ? { salaryBreakdown: cleanBreakdown } : {}),
        ...(cleanEmpNames && cleanEmpNames.length > 0 ? { salaryEmployeeNames: cleanEmpNames } : {}),
        ...(cleanEmpEntries && cleanEmpEntries.length > 0 ? { salaryEmployeeEntries: cleanEmpEntries } : {}),
        withdrawn: isWithdrawn,
        withdrawDate,
        withdrawMonth: resolvedWithdrawMonth,
        ...(cleanStampDeduction !== undefined ? { stampDeduction: cleanStampDeduction } : {}),
        createdAt: bill.createdAt || new Date().toISOString(),
      };
      const isSalaryBill = isSalaryBillRecord(preliminaryBill);
      const effectiveCode = isSalaryBill
        ? cleanBreakdown && cleanBreakdown.length === 1
          ? cleanBreakdown[0].code
          : ''
        : cleanCode;
      const savedBill: AccountsBill = {
        ...preliminaryBill,
        code: effectiveCode,
        ...(isSalaryBill ? { billKind: 'salary' as const } : {}),
        ...(isSalaryBill && cleanEmpEntries && cleanEmpEntries.length > 0
          ? { entriesLocked: true }
          : {}),
      };
      const baseVoucherLabel = savedBill.voucher
        ? `${savedBill.voucher}${savedBill.voucherDate ? ` তাং-${savedBill.voucherDate}` : ''}`
        : savedBill.title || (isSalaryBill ? 'বেতন বিল' : 'টি.আর. বিল');
      const tokenPart =
        isWithdrawn && savedBill.token
          ? ` [টোকেন: ${savedBill.token}${savedBill.tokenDate ? ` তাং-${savedBill.tokenDate}` : ''}]`
          : '';
      const billNoLabel = `${baseVoucherLabel}${tokenPart}`.trim();

      const targetAllocEntries = extractBillCodeAmounts(savedBill);

      const isBillAppId = (rawId: unknown) => {
        const s = String(rawId || '');
        return s === billId || s.startsWith(`${billId}::`);
      };

      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const billIdx = acc.bills.findIndex((b) => b.id === billId);
        const finalBill: AccountsBill = {
          ...savedBill,
          createdAt:
            bill.createdAt ||
            (billIdx >= 0 ? acc.bills[billIdx].createdAt : undefined) ||
            savedBill.createdAt,
        };
        const nextBills =
          billIdx >= 0
            ? acc.bills.map((b, i) => (i === billIdx ? finalBill : b))
            : [...acc.bills, finalBill];

        // Sync linked row(s) into Register-1 automatically (1 per economic code)
        const existingLinkedByCode = new Map<string, AccountsReg1Row>();
        for (const r of acc.reg1) {
          if (r.billId === billId) {
            existingLinkedByCode.set(bnToEnDigits(r.code).trim(), r);
          }
        }
        const withdrawRegDate = isWithdrawn
          ? withdrawDate || savedBill.tokenDate || savedBill.voucherDate || ''
          : savedBill.voucherDate || '';
        const rebuiltLinkedRows: AccountsReg1Row[] = targetAllocEntries.map((entry) => {
          const prevRow = existingLinkedByCode.get(entry.code);
          if (prevRow) {
            return {
              ...prevRow,
              fy: cleanFy,
              code: entry.code,
              date: isWithdrawn
                ? withdrawRegDate || normalizeAccountsDateStr(prevRow.date)
                : savedBill.voucherDate || normalizeAccountsDateStr(prevRow.date),
              billNo: billNoLabel,
              billAmt: entry.amt,
            };
          }
          return {
            id: uid('reg1'),
            fy: cleanFy,
            code: entry.code,
            date: withdrawRegDate,
            allotNo: '',
            allot: 0,
            billNo: billNoLabel,
            billAmt: entry.amt,
            sig: '',
            billId,
          };
        });
        const mergedReg1 = [
          ...acc.reg1.filter((r) => r.billId !== billId),
          ...rebuiltLinkedRows,
        ];
        const affectedCodes = new Set(targetAllocEntries.map((e) => e.code));
        const untouchedReg1 = mergedReg1.filter(
          (r) =>
            !(
              bnToEnDigits(r.fy).trim() === cleanFy &&
              affectedCodes.has(bnToEnDigits(r.code).trim())
            )
        );
        const sortedAffectedReg1: AccountsReg1Row[] = [];
        for (const c of affectedCodes) {
          sortedAffectedReg1.push(
            ...sortReg1RowsFifo(
              mergedReg1.filter(
                (r) =>
                  bnToEnDigits(r.fy).trim() === cleanFy &&
                  bnToEnDigits(r.code).trim() === c
              )
            )
          );
        }
        const nextReg1 = [...untouchedReg1, ...sortedAffectedReg1];

        // Sync Monthly Expenditure (`acc.mexp`) when withdrawn
        let alreadyUpToDateInTarget = false;
        if (isWithdrawn && resolvedWithdrawMonth) {
          const hasAnyOtherMonth = acc.mexp.some(
            (mEntry) =>
              (bnToEnDigits(mEntry.fy).trim() !== cleanFy ||
                mEntry.month !== resolvedWithdrawMonth) &&
              (mEntry.approved || []).some((a) => isBillAppId(a.id))
          );
          if (!hasAnyOtherMonth) {
            const targetMonth = acc.mexp.find(
              (mEntry) =>
                bnToEnDigits(mEntry.fy).trim() === cleanFy &&
                mEntry.month === resolvedWithdrawMonth
            );
            if (targetMonth) {
              const existingApps = (targetMonth.approved || []).filter((a) => isBillAppId(a.id));
              if (
                existingApps.length === targetAllocEntries.length &&
                targetAllocEntries.every((te) => {
                  const found = existingApps.find(
                    (ea) => bnToEnDigits(ea.code || '').trim() === te.code
                  );
                  const foundRow = (targetMonth.rows || []).find(
                    (r) => bnToEnDigits(r.code || '').trim() === te.code
                  );
                  return (
                    Boolean(found) &&
                    Math.abs(accNum(found!.amt) - te.amt) < 0.001 &&
                    Boolean(foundRow) &&
                    accNum(foundRow!.cur) + 0.001 >= te.amt
                  );
                })
              ) {
                alreadyUpToDateInTarget = true;
              }
            }
          }
        }

        let nextMexp: AccountsMexpMonth[] = alreadyUpToDateInTarget
          ? acc.mexp
          : acc.mexp.map((mEntry) => {
              const prevApps = (mEntry.approved || []).filter((a) => isBillAppId(a.id));
              if (prevApps.length === 0) return mEntry;
              const subtractByCode = new Map<string, number>();
              for (const pa of prevApps) {
                const c = bnToEnDigits(pa.code || '').trim();
                if (c) subtractByCode.set(c, k2((subtractByCode.get(c) || 0) + accNum(pa.amt)));
              }
              const updatedRows = (mEntry.rows || []).map((r) => {
                const c = bnToEnDigits(r.code).trim();
                const dec = subtractByCode.get(c) || 0;
                return dec > 0 ? { ...r, cur: Math.max(0, k2(accNum(r.cur) - dec)) } : r;
              });
              return {
                ...mEntry,
                rows: updatedRows,
                approved: (mEntry.approved || []).filter((a) => !isBillAppId(a.id)),
              };
            });

        if (isWithdrawn && resolvedWithdrawMonth && !alreadyUpToDateInTarget && targetAllocEntries.length > 0) {
          const targetIdx = nextMexp.findIndex(
            (m) => bnToEnDigits(m.fy).trim() === cleanFy && m.month === resolvedWithdrawMonth
          );
          const addByCode = new Map<string, { name: string; amt: number }>();
          for (const te of targetAllocEntries) {
            const sName =
              acc.sectors.find((s) => bnToEnDigits(s.code).trim() === te.code)?.name ||
              te.name ||
              'অন্যান্য খাত';
            const prev = addByCode.get(te.code);
            addByCode.set(te.code, {
              name: sName,
              amt: k2((prev?.amt || 0) + te.amt),
            });
          }
          const newApprovedList =
            !isSalaryBill && targetAllocEntries.length === 1
              ? [{ id: billId, code: targetAllocEntries[0].code, amt: targetAllocEntries[0].amt }]
              : Array.from(addByCode.entries()).map(([code, v]) => ({
                  id: `${billId}::${code}`,
                  code,
                  amt: v.amt,
                }));

          if (targetIdx >= 0) {
            const target = nextMexp[targetIdx];
            const existingRowCodes = new Set(
              (target.rows || []).map((r) => bnToEnDigits(r.code).trim())
            );
            const updatedRows = (target.rows || []).map((r) => {
              const c = bnToEnDigits(r.code).trim();
              const add = addByCode.get(c);
              return add ? { ...r, cur: k2(accNum(r.cur) + add.amt) } : r;
            });
            for (const [code, v] of addByCode.entries()) {
              if (!existingRowCodes.has(code)) {
                updatedRows.push({ code, name: v.name, cur: v.amt, note: '' });
              }
            }
            nextMexp = nextMexp.map((m, i) =>
              i === targetIdx
                ? {
                    ...m,
                    rows: updatedRows,
                    approved: [
                      ...(m.approved || []).filter((a) => !isBillAppId(a.id)),
                      ...newApprovedList,
                    ],
                  }
                : m
            );
          } else {
            const baseRows = acc.sectors.map((s) => {
              const sCode = bnToEnDigits(s.code).trim();
              const add = addByCode.get(sCode);
              return {
                code: sCode,
                name: s.name,
                cur: add ? add.amt : 0,
                note: '',
              };
            });
            const baseCodes = new Set(baseRows.map((r) => r.code));
            for (const [code, v] of addByCode.entries()) {
              if (!baseCodes.has(code)) {
                baseRows.push({ code, name: v.name, cur: v.amt, note: '' });
              }
            }
            nextMexp = [
              ...nextMexp,
              {
                id: `${cleanFy}::${resolvedWithdrawMonth}`,
                fy: cleanFy,
                month: resolvedWithdrawMonth,
                meta: {},
                rows: baseRows,
                approved: newApprovedList,
              },
            ];
          }
        }

        // If a non-salary bill's items/quantities/memos were edited, clear stale cell qty overrides
        // for its memos so the newly edited bill values appear live in Purchase Register.
        let nextNotes = acc.notes;
        if (billIdx >= 0 && !isSalaryBill) {
          const prevBill = acc.bills[billIdx];
          const prevItemsSig = JSON.stringify(
            (prevBill.items || []).map((it) => ({
              desc: it.desc || '',
              qty: it.qty ?? null,
              unit: it.unit || '',
              productName: it.productName || '',
              memoNo: it.memoNo || '',
              memoDate: it.memoDate || '',
              vendorName: it.vendorName || '',
            }))
          );
          const nextItemsSig = JSON.stringify(
            (finalBill.items || []).map((it) => ({
              desc: it.desc || '',
              qty: it.qty ?? null,
              unit: it.unit || '',
              productName: it.productName || '',
              memoNo: it.memoNo || '',
              memoDate: it.memoDate || '',
              vendorName: it.vendorName || '',
            }))
          );
          const metaChanged =
            prevItemsSig !== nextItemsSig ||
            String(prevBill.voucher || '') !== String(finalBill.voucher || '') ||
            String(prevBill.payee || '') !== String(finalBill.payee || '');
          if (metaChanged && cleanCode) {
            const targetCols = new Set<string>([
              billId,
              ...collectBillMemoColKeys(prevBill),
              ...collectBillMemoColKeys(finalBill),
            ]);
            const prefixes = Array.from(targetCols).map(
              (colK) => `${PURCHASE_REG_NOTES_PREFIX}qty::${cleanCode}::${colK}::`
            );
            nextNotes = acc.notes.filter((n) => {
              if (bnToEnDigits(n.fy).trim() !== cleanFy) return true;
              return !prefixes.some((pf) => n.key.startsWith(pf));
            });
          }
        }

        return {
          ...prev,
          accounts: {
            ...acc,
            bills: nextBills,
            reg1: nextReg1,
            mexp: nextMexp,
            notes: nextNotes,
          },
        };
      });

      return {
        ok: true,
        billId,
        message:
          isWithdrawn && resolvedWithdrawMonth
            ? `বিল উত্তোলন সেভ হয়েছে, রেজিস্টার-১ ও ${resolvedWithdrawMonth} মাসের প্রকৃত ব্যয়ে যুক্ত হয়েছে।`
            : isSalaryBill
              ? 'বেতন বিল জমা নেওয়া হয়েছে — এখন «বিল উত্তোলন» মেনুতে দেখাবে।'
              : 'বিল সেভ হয়েছে এবং রেজিস্টার-১ স্বয়ংক্রিয়ভাবে হালনাগাদ হয়েছে।',
      };
    },
    []
  );

  const deleteAccountsBill = useCallback((billId: string): ActionResult => {
    const isBillAppId = (rawId: unknown) => {
      const s = String(rawId || '');
      return s === billId || s.startsWith(`${billId}::`);
    };
    setDb((prev) => {
      const acc = ensureAccountsData(prev.accounts, prev.officer);
      const nextMexp = acc.mexp.map((mEntry) => {
        const prevApps = (mEntry.approved || []).filter((a) => isBillAppId(a.id));
        if (prevApps.length === 0) return mEntry;
        const subtractByCode = new Map<string, number>();
        for (const pa of prevApps) {
          const c = bnToEnDigits(pa.code || '').trim();
          if (c) subtractByCode.set(c, k2((subtractByCode.get(c) || 0) + accNum(pa.amt)));
        }
        return {
          ...mEntry,
          rows: (mEntry.rows || []).map((r) => {
            const c = bnToEnDigits(r.code).trim();
            const dec = subtractByCode.get(c) || 0;
            return dec > 0 ? { ...r, cur: Math.max(0, k2(accNum(r.cur) - dec)) } : r;
          }),
          approved: (mEntry.approved || []).filter((a) => !isBillAppId(a.id)),
        };
      });
      return {
        ...prev,
        accounts: {
          ...acc,
          bills: acc.bills.filter((b) => b.id !== billId),
          reg1: acc.reg1.filter((r) => r.billId !== billId),
          mexp: nextMexp,
        },
      };
    });
    return { ok: true, message: 'বিল এবং সংশ্লিষ্ট রেজিস্টার/ব্যয় এন্ট্রি মুছে ফেলা হয়েছে।' };
  }, []);

  const saveAccountsSalaryRows = useCallback(
    (fy: string, rows: AccountsSalaryRow[]): ActionResult => {
      const cleanFy = bnToEnDigits(fy).trim();
      const cleaned = rows
        .filter(
          (r) =>
            r.name.trim() ||
            r.desig.trim() ||
            Number(r.monthly) > 0 ||
            Number(r.annual) > 0 ||
            (r.c || []).some((x) => Number(x) > 0)
        )
        .map((r) => ({
          ...r,
          id: r.id || uid('sal'),
          fy: cleanFy,
          monthly: k2(accNum(r.monthly)),
          annual: k2(accNum(r.annual)),
          c: Array.from({ length: 16 }, (_, j) => k2(accNum(r.c?.[j]))),
        }));
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const others = acc.salary.filter((r) => bnToEnDigits(r.fy).trim() !== cleanFy);
        return {
          ...prev,
          accounts: {
            ...acc,
            salary: [...others, ...cleaned],
          },
        };
      });
      return { ok: true, message: 'ছক-ক (বেতন-ভাতা) সেভ হয়েছে।' };
    },
    []
  );

  const saveAccountsPayMasterEntry = useCallback(
    (entry: Omit<AccountsPayMasterEntry, 'id'> & { id?: string }): ActionResult => {
      if (!entry.name.trim()) {
        return { ok: false, error: 'কর্মকর্তা/কর্মচারীর নাম দিন।' };
      }
      const cleanFy = bnToEnDigits(entry.fy).trim();
      const entryId = entry.id || uid('pm');
      const nowIso = new Date().toISOString();
      const baseCleaned: Omit<AccountsPayMasterEntry, 'createdAt' | 'updatedAt'> = {
        ...entry,
        id: entryId,
        fy: cleanFy,
        name: entry.name.trim(),
        deduction: Math.max(0, k2(accNum(entry.deduction))),
        items: (entry.items || [])
          .filter((x) => x.code && accNum(x.amt) > 0)
          .map((x) => ({
            code: bnToEnDigits(x.code).trim(),
            name: x.name || '',
            amt: k2(accNum(x.amt)),
          })),
      };
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const existing = acc.payMaster.find((p) => p.id === entryId);
        const cleaned: AccountsPayMasterEntry = {
          ...baseCleaned,
          createdAt: entry.createdAt || existing?.createdAt || nowIso,
          updatedAt: nowIso,
        };
        return {
          ...prev,
          accounts: {
            ...acc,
            payMaster: existing
              ? acc.payMaster.map((p) => (p.id === entryId ? cleaned : p))
              : [...acc.payMaster, cleaned],
          },
        };
      });
      return { ok: true, message: 'বেতন মাস্টার এন্ট্রি সেভ হয়েছে।' };
    },
    []
  );

  const deleteAccountsPayMasterEntry = useCallback((id: string): ActionResult => {
    setDb((prev) => {
      const acc = ensureAccountsData(prev.accounts, prev.officer);
      return {
        ...prev,
        accounts: {
          ...acc,
          payMaster: acc.payMaster.filter((p) => p.id !== id),
        },
      };
    });
    return { ok: true, message: 'বেতন মাস্টার থেকে মুছে ফেলা হয়েছে।' };
  }, []);

  const saveAccountsKhaEntries = useCallback(
    (fy: string, entries: AccountsKhaEntry[]): ActionResult => {
      const cleanFy = bnToEnDigits(fy).trim();
      const cleaned = entries
        .filter((e) => accNum(e.arrears) > 0 || accNum(e.demand) > 0 || e.remark.trim())
        .map((e) => ({
          ...e,
          id: e.id || `${cleanFy}::${e.code}`,
          fy: cleanFy,
          code: bnToEnDigits(e.code).trim(),
          arrears: k2(accNum(e.arrears)),
          demand: k2(accNum(e.demand)),
        }));
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const others = acc.kha.filter((k) => bnToEnDigits(k.fy).trim() !== cleanFy);
        return {
          ...prev,
          accounts: {
            ...acc,
            kha: [...others, ...cleaned],
          },
        };
      });
      return { ok: true, message: 'ছক-খ চাহিদা সেভ হয়েছে।' };
    },
    []
  );

  const saveAccountsMexpMonth = useCallback((monthEntry: AccountsMexpMonth): ActionResult => {
    const cleanFy = bnToEnDigits(monthEntry.fy).trim();
    const id = `${cleanFy}::${monthEntry.month}`;
    const cleaned: AccountsMexpMonth = {
      ...monthEntry,
      id,
      fy: cleanFy,
      rows: (monthEntry.rows || [])
        .filter((r) => r.manualV2 === true || accNum(r.cur) > 0 || r.note.trim())
        .map((r) => ({
          code: bnToEnDigits(r.code).trim(),
          name: r.name || '',
          cur: k2(accNum(r.cur)),
          note: r.note || '',
          ...(r.manualV2 === true
            ? { manualV2: true, manualDelta: k2(accNum(r.manualDelta)) }
            : {}),
        })),
      approved: (monthEntry.approved || []).map((a) => ({
        id: String(a.id),
        code: bnToEnDigits(a.code).trim(),
        amt: k2(accNum(a.amt)),
      })),
    };
    setDb((prev) => {
      const acc = ensureAccountsData(prev.accounts, prev.officer);
      const exists = acc.mexp.some((m) => m.id === id);
      return {
        ...prev,
        accounts: {
          ...acc,
          mexp: exists
            ? acc.mexp.map((m) => (m.id === id ? cleaned : m))
            : [...acc.mexp, cleaned],
        },
      };
    });
    return { ok: true, message: `${monthEntry.month} মাসের প্রকৃত ব্যয় সেভ হয়েছে।` };
  }, []);

  const saveAccountsNotesPrefix = useCallback(
    (fy: string, prefix: string, values: Record<string, string>): ActionResult => {
      const cleanFy = bnToEnDigits(fy).trim();
      setDb((prev) => {
        const acc = ensureAccountsData(prev.accounts, prev.officer);
        const kept = acc.notes.filter(
          (n) => !(bnToEnDigits(n.fy).trim() === cleanFy && n.key.startsWith(prefix))
        );
        const added = Object.entries(values)
          .filter(([, v]) => String(v ?? '').trim() !== '')
          .map(([k, v]) => {
            const fullKey = `${prefix}${k}`;
            return {
              id: `${cleanFy}::${fullKey}`,
              fy: cleanFy,
              key: fullKey,
              value: String(v),
            };
          });
        return {
          ...prev,
          accounts: {
            ...acc,
            notes: [...kept, ...added],
          },
        };
      });
      return { ok: true, message: 'তথ্য সেভ হয়েছে।' };
    },
    []
  );

  const scanOldAccountsDriveSheets = useCallback(async (): Promise<{
    ok: boolean;
    candidates?: DiscoveredAccountsSpreadsheet[];
    error?: string;
  }> => {
    const token = tokenRef.current ?? getGoogleAccessToken();
    if (!token) {
      return {
        ok: false,
        error: 'গুগল ড্রাইভে আপনার শেয়ারকৃত শিট খুঁজতে আগে Google Sign-In করুন।',
      };
    }
    try {
      const candidates = await discoverAccountsSpreadsheets(token);
      return { ok: true, candidates };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'গুগল ড্রাইভ স্ক্যান করা যায়নি।',
      };
    }
  }, []);

  const importOldAccountsSpreadsheet = useCallback(
    async (rawIdOrUrl: string): Promise<ActionResult> => {
      const token = tokenRef.current ?? getGoogleAccessToken();
      const curDb = dbRef.current;
      recordAutoSnapshot(curDb, 'পুরোনো অর্থ শিট থেকে ডেটা ইমপোর্টের আগে');
      try {
        const res = await importAccountsFromExternalGoogleSheet({
          rawSpreadsheetIdOrUrl: rawIdOrUrl,
          accessToken: token,
          appsScriptUrl: sheetsConfigRef.current.appsScriptUrl || DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
          currentAccounts: ensureAccountsData(curDb.accounts, curDb.officer),
          officer: curDb.officer,
        });
        const repairedAcc = recoverAndRepairSalaryBills(
          ensureAccountsData(res.accounts, curDb.officer),
          snapshotsRef.current
        ).accounts;
        setDb((prev) => ({
          ...prev,
          accounts: repairedAcc,
        }));
        const summary = [
          res.counts.reg1 ? `রেজিস্টার-১: ${toBnDigits(res.counts.reg1)}` : '',
          res.counts.bills ? `বিল: ${toBnDigits(res.counts.bills)}` : '',
          res.counts.mexpMonths ? `মাসিক ব্যয়: ${toBnDigits(res.counts.mexpMonths)} মাস` : '',
          res.counts.payMaster ? `বেতন মাস্টার: ${toBnDigits(res.counts.payMaster)}` : '',
          res.counts.salary ? `বেতন ছক: ${toBnDigits(res.counts.salary)}` : '',
          res.counts.kha ? `ছক-খ: ${toBnDigits(res.counts.kha)}` : '',
        ]
          .filter(Boolean)
          .join(', ');
        return {
          ok: true,
          message: `"${res.title}" থেকে সফলভাবে ইমপোর্ট হয়েছে (${res.matchedTabNames.length}টি ট্যাব${summary ? ` — ${summary}` : ''})। এখন সব ডেটা মূল Google Sheet-এ আলাদা ট্যাবে সেভ করার জন্য প্রস্তুত।`,
        };
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'পুরোনো অর্থ শিট থেকে ডেটা আনা যায়নি।',
        };
      }
    },
    [recordAutoSnapshot]
  );

  const importAllFromSourceSheet = useCallback(
    async (rawSourceIdOrUrl?: string, tokenOverride?: string | null): Promise<ActionResult> => {
      const cfg = sheetsConfigRef.current;
      const curDb = dbRef.current;
      const sourceId = extractSpreadsheetId(
        rawSourceIdOrUrl ?? cfg.sourceSpreadsheetId ?? SOURCE_DATA_SPREADSHEET_ID
      );
      if (!sourceId) {
        return { ok: false, error: 'উৎস Google Sheet ID বা লিংক দিন।' };
      }

      setIsSyncingSheets(true);
      setGoogleAuthError(null);
      recordAutoSnapshot(curDb, 'উৎস শিট থেকে ডেটা পূরণের আগে');

      try {
        const token = tokenOverride ?? tokenRef.current ?? getGoogleAccessToken();
        const gasFallback = String(cfg.appsScriptUrl || DEFAULT_ALLOCATION_APPS_SCRIPT_URL).trim();
        let nextDb = curDb;
        let sourceTitle = cfg.sourceSpreadsheetName || '';
        let importedAny = false;
        let matchedTabsCount = 0;
        let primaryErr: unknown = null;

        // 1. Try reading Allocation, DO, Challan, Dealers & LSD tabs from source sheet (OAuth -> Public -> Apps Script fallback)
        try {
          let allocRes: {
            db: AllocationDatabase;
            title: string;
            tabsFound: string[];
            matchedTabNames: string[];
          };
          if (token) {
            try {
              allocRes = await fetchAllocationFromOAuthSheet(token, sourceId, curDb);
            } catch (oauthErr) {
              if (oauthErr instanceof GoogleAuthExpiredError) {
                clearGoogleAccessToken();
                setGoogleAccessToken(null);
                tokenRef.current = null;
              }
              try {
                if (gasFallback) {
                  allocRes = await fetchAllocationFromAppsScript(gasFallback, sourceId, curDb);
                } else {
                  throw oauthErr;
                }
              } catch {
                if (gasFallback !== DEFAULT_ALLOCATION_APPS_SCRIPT_URL) {
                  try {
                    allocRes = await fetchAllocationFromAppsScript(
                      DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
                      sourceId,
                      curDb
                    );
                  } catch {
                    throw oauthErr;
                  }
                } else {
                  throw oauthErr;
                }
              }
            }
          } else {
            try {
              allocRes = await fetchAllocationFromPublicSheet(sourceId, curDb);
            } catch (pubErr) {
              try {
                if (gasFallback) {
                  allocRes = await fetchAllocationFromAppsScript(gasFallback, sourceId, curDb);
                } else {
                  throw pubErr;
                }
              } catch {
                if (gasFallback !== DEFAULT_ALLOCATION_APPS_SCRIPT_URL) {
                  try {
                    allocRes = await fetchAllocationFromAppsScript(
                      DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
                      sourceId,
                      curDb
                    );
                  } catch {
                    throw pubErr;
                  }
                } else {
                  throw pubErr;
                }
              }
            }
          }

          if (allocRes.title) sourceTitle = allocRes.title;
          // Guard: Accounts workbooks also have a "Settings" tab; ignore Settings-only match so we don't clobber Officer/LSD settings
          const nonSettingsMatched = (allocRes.matchedTabNames || []).filter(
            (n) => n.trim().toLowerCase() !== 'settings'
          );
          if (nonSettingsMatched.length > 0) {
            nextDb = mergeAllocationDatabasesPreserveLocal(curDb, allocRes.db, {
              deletedChallanKeys: deletedChallanKeysRef.current,
              preferLocal: countAllocationDatabaseRecords(curDb) > 0,
            }).merged;
            matchedTabsCount += nonSettingsMatched.length;
            importedAny = true;
          }
        } catch (err) {
          primaryErr = err;
        }

        // 2. If challans were not yet filled from Step 1, try Challan reader (with Apps Script fallback)
        if (!importedAny || nextDb.challans.length === curDb.challans.length) {
          try {
            const extChallan = await fetchExternalChallansFromSheet(
              sourceId,
              token,
              gasFallback || DEFAULT_ALLOCATION_APPS_SCRIPT_URL
            );
            if (extChallan.title && !sourceTitle) sourceTitle = extChallan.title;
            if (extChallan.challans.length > 0) {
              nextDb = {
                ...nextDb,
                challans: sortChallansCleanly(
                  deduplicateChallanRecords([...nextDb.challans, ...extChallan.challans])
                ),
              };
              importedAny = true;
              matchedTabsCount += 1;
            }
          } catch (err) {
            if (!primaryErr) primaryErr = err;
            if (err instanceof GoogleAuthExpiredError) {
              clearGoogleAccessToken();
              setGoogleAccessToken(null);
              tokenRef.current = null;
            }
          }
        }

        // 3. Import Accounts (`হিসাব ও অর্থ শাখা`) tabs with Apps Script fallback
        try {
          const accRes = await importAccountsFromExternalGoogleSheet({
            rawSpreadsheetIdOrUrl: sourceId,
            accessToken: tokenRef.current,
            appsScriptUrl: gasFallback,
            currentAccounts: ensureAccountsData(nextDb.accounts, nextDb.officer),
            officer: nextDb.officer,
          });
          if (accRes.title && !sourceTitle) sourceTitle = accRes.title;
          if (accRes.matchedTabNames.length > 0) {
            nextDb = {
              ...nextDb,
              accounts: accRes.accounts,
            };
            importedAny = true;
            matchedTabsCount += accRes.matchedTabNames.length;
          }
        } catch (err) {
          if (err instanceof GoogleAuthExpiredError) {
            clearGoogleAccessToken();
            setGoogleAccessToken(null);
            tokenRef.current = null;
          }
          if (!primaryErr) primaryErr = err;
        }

        if (!importedAny) {
          throw primaryErr || new Error('উৎস Google Sheet থেকে কোনো ডেটা পাওয়া যায়নি।');
        }

        nextDb = mergeAllocationDatabasesPreserveLocal(curDb, nextDb, {
          deletedChallanKeys: deletedChallanKeysRef.current,
          preferLocal: countAllocationDatabaseRecords(curDb) > 0,
        }).merged;
        if (nextDb.accounts) {
          nextDb = {
            ...nextDb,
            accounts: recoverAndRepairSalaryBills(
              ensureAccountsData(nextDb.accounts, nextDb.officer),
              snapshotsRef.current
            ).accounts,
          };
        }
        nextDb = reconcileChallansAndDOs({
          ...nextDb,
          challans: sortChallansCleanly(deduplicateChallanRecords(nextDb.challans)),
        });

        touchedMainChallansRef.current = true;
        setDb(nextDb);
        savePendingPushFlag(true);

        const accCount =
          (nextDb.accounts?.reg1?.length || 0) +
          (nextDb.accounts?.bills?.length || 0) +
          (nextDb.accounts?.payMaster?.length || 0) +
          (nextDb.accounts?.mexp?.length || 0);
        const summaryDetails = `মন্ত্রণালয় ${toBnDigits(nextDb.ministryAllocations.length)}, ডিও ${toBnDigits(
          nextDb.doIssues.length
        )}, চালান ${toBnDigits(nextDb.challans.length)}, এলএসডি ${toBnDigits(
          (nextDb.lsdKhamars || []).length + (nextDb.lsdDeliveries || []).length
        )}, অর্থ ${toBnDigits(accCount)}`;

        setSheetsConfig((prev) => {
          const prevImported = prev.importedSourceIds || [];
          const nextImported = prevImported.includes(sourceId)
            ? prevImported
            : [...prevImported, sourceId];
          return {
            ...prev,
            enabled: true,
            sourceSpreadsheetId: sourceId,
            sourceSpreadsheetName: sourceTitle || prev.sourceSpreadsheetName,
            importedSourceIds: nextImported,
            lastSourceSyncAt: new Date().toISOString(),
            lastSyncStatus: 'ok',
            lastSyncMessage: `${sourceTitle || 'উৎস শিট'} থেকে ডেটা (${toBnDigits(
              matchedTabsCount
            )}টি ট্যাব · ${summaryDetails}) পূরণ হয়েছে — মূল শিটে সেভের জন্য প্রস্তুত`,
          };
        });

        return {
          ok: true,
          message: `"${sourceTitle || sourceId}" থেকে সকল ডেটা সফলভাবে এনে পূরণ করা হয়েছে (${summaryDetails})!`,
        };
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearGoogleAccessToken();
          setGoogleAccessToken(null);
          tokenRef.current = null;
        }
        const msg =
          err instanceof Error ? err.message : 'উৎস Google Sheet থেকে ডেটা আনা যায়নি।';
        setSheetsConfig((prev) => ({
          ...prev,
          sourceSpreadsheetId: sourceId,
          lastSyncStatus: 'error',
          lastSyncMessage: msg,
        }));
        return { ok: false, error: msg };
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [recordAutoSnapshot]
  );

  const fetchRemoteSheetSnapshot = useCallback(
    async (
      targetId: string,
      challanTargetId: string,
      challanGasUrl: string,
      mainGasUrl: string,
      token: string | null,
      curDb: AllocationDatabase,
      fallbackTitle: string
    ): Promise<{
      db: AllocationDatabase;
      mainTitle: string;
      tabsCount: number;
      resolvedSheetId: string;
      challanTitle: string;
      challanSyncedCount: number;
    }> => {
      let nextDb = curDb;
      let mainTitle = fallbackTitle;
      let tabsCount = 0;
      let resolvedSheetId = targetId;

      if (targetId || mainGasUrl) {
        let res: {
          db: AllocationDatabase;
          title: string;
          tabsFound: string[];
          matchedTabNames: string[];
          spreadsheetId?: string;
        };
        if (token && targetId) {
          try {
            res = await fetchAllocationFromOAuthSheet(token, targetId, curDb);
          } catch (oauthErr) {
            if (oauthErr instanceof GoogleAuthExpiredError) {
              clearGoogleAccessToken();
              setGoogleAccessToken(null);
              tokenRef.current = null;
            }
            try {
              if (mainGasUrl) {
                res = await fetchAllocationFromAppsScript(mainGasUrl, targetId, curDb);
              } else {
                res = await fetchAllocationFromPublicSheet(targetId, curDb);
              }
            } catch (secondErr) {
              if (DEFAULT_ALLOCATION_APPS_SCRIPT_URL && mainGasUrl !== DEFAULT_ALLOCATION_APPS_SCRIPT_URL) {
                try {
                  res = await fetchAllocationFromAppsScript(
                    DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
                    targetId,
                    curDb
                  );
                } catch {
                  throw secondErr || oauthErr;
                }
              } else {
                throw secondErr || oauthErr;
              }
            }
          }
        } else if (targetId) {
          try {
            res = await fetchAllocationFromPublicSheet(targetId, curDb);
          } catch (pubErr) {
            if (mainGasUrl) {
              try {
                res = await fetchAllocationFromAppsScript(mainGasUrl, targetId, curDb);
              } catch {
                throw pubErr;
              }
            } else if (DEFAULT_ALLOCATION_APPS_SCRIPT_URL) {
              try {
                res = await fetchAllocationFromAppsScript(
                  DEFAULT_ALLOCATION_APPS_SCRIPT_URL,
                  targetId,
                  curDb
                );
              } catch {
                throw pubErr;
              }
            } else {
              throw pubErr;
            }
          }
        } else {
          res = await fetchAllocationFromAppsScript(mainGasUrl, '', curDb);
        }
        nextDb = res.db;
        mainTitle = res.title;
        tabsCount = res.matchedTabNames.length || res.tabsFound.length;
        if (!resolvedSheetId && res.spreadsheetId) {
          resolvedSheetId = extractSpreadsheetId(res.spreadsheetId);
        }
      }

      let challanTitle = '';
      let challanSyncedCount = 0;

      if (challanTargetId) {
        const extChallan = await fetchExternalChallansFromSheet(
          challanTargetId,
          token,
          challanGasUrl || mainGasUrl || DEFAULT_ALLOCATION_APPS_SCRIPT_URL
        );
        challanTitle = extChallan.title || challanTitle;
        if (extChallan.challans.length > 0) {
          const dedupedExt = deduplicateChallanRecords(extChallan.challans);
          challanSyncedCount = dedupedExt.length;
          nextDb = { ...nextDb, challans: dedupedExt };
        }
      } else if (challanGasUrl) {
        const extGas = await fetchExternalChallansFromAppsScript(challanGasUrl);
        challanTitle = 'চালান ওয়েব অ্যাপ';
        if (extGas.challans.length > 0) {
          const dedupedGas = deduplicateChallanRecords(extGas.challans);
          challanSyncedCount = dedupedGas.length;
          nextDb = { ...nextDb, challans: dedupedGas };
        }
      }

      return {
        db: nextDb,
        mainTitle,
        tabsCount,
        resolvedSheetId,
        challanTitle,
        challanSyncedCount,
      };
    },
    []
  );

  const syncFromGoogleSheet = useCallback(
    async (
      rawIdOrUrl?: string,
      rawChallanIdOrUrl?: string,
      rawChallanGasUrl?: string,
      tokenOverride?: string | null,
      rawMainGasUrl?: string
    ): Promise<ActionResult> => {
      const cfg = sheetsConfigRef.current;
      const curDb = dbRef.current;
      const targetId = extractSpreadsheetId(rawIdOrUrl ?? cfg.spreadsheetId);
      const challanTargetId = extractSpreadsheetId(
        rawChallanIdOrUrl ?? cfg.challanSpreadsheetId ?? ''
      );
      const challanGasUrl = String(rawChallanGasUrl ?? cfg.challanAppsScriptUrl ?? '').trim();
      const mainGasUrl = String(rawMainGasUrl ?? cfg.appsScriptUrl ?? '').trim();

      if (!targetId && !challanTargetId && !challanGasUrl && !mainGasUrl) {
        return { ok: false, error: 'সেটিংসে Google Sheet ID বা Apps Script লিংক যুক্ত করুন।' };
      }

      setIsSyncingSheets(true);
      setGoogleAuthError(null);
      recordAutoSnapshot(curDb, 'Google Sheet সিঙ্ক (Pull)-এর আগে');
      try {
        const token = tokenOverride ?? tokenRef.current ?? getGoogleAccessToken();
        const remote = await fetchRemoteSheetSnapshot(
          targetId,
          challanTargetId,
          challanGasUrl,
          mainGasUrl,
          token,
          curDb,
          cfg.spreadsheetName
        );
        let nextDb = remote.db;
        const { mainTitle, tabsCount, resolvedSheetId, challanSyncedCount } = remote;
        const challanTitle = remote.challanTitle || cfg.challanSpreadsheetName || '';

        // Preserve genuinely unsynced local edits while NEVER erasing direct entries/edits made in Google Sheets
        const hasNewerLocalLsd = (curDb.lsdDeliveries || []).some(
          (d) => Boolean(cfg.lastSyncAt) && Boolean(d.createdAt) && d.createdAt > (cfg.lastSyncAt || '')
        );
        const isDirtyByFlagOrRev =
          loadPendingPushFlag() ||
          localRevisionRef.current > syncedRevisionRef.current ||
          deletedSyncKeysRef.current.size > 0 ||
          deletedChallanKeysRef.current.size > 0;
        const hadUnsyncedLocal =
          isDirtyByFlagOrRev ||
          hasNewerLocalLsd ||
          (!cfg.lastSyncAt && hasDatabaseContent(curDb));

        let needsPushBack = false;
        if (!hasDatabaseContent(nextDb) && hasDatabaseContent(curDb)) {
          // NEVER allow an empty remote sheet to wipe existing phone/local data
          nextDb = curDb;
          needsPushBack = true;
        } else if (hadUnsyncedLocal && hasDatabaseContent(curDb)) {
          const mergeRes = mergeAllocationDatabasesThreeWay(
            curDb,
            nextDb,
            baselineMapRef.current,
            {
              deletedChallanKeys: deletedChallanKeysRef.current,
              deletedSyncKeys: deletedSyncKeysRef.current,
              respectLocalDeletions: isDirtyByFlagOrRev,
              preferRemoteOnBothModified: false,
            }
          );
          nextDb = mergeRes.merged;
          needsPushBack = mergeRes.needsPushBack;
        } else if (
          !hasPopulatedAccountsData(nextDb.accounts) &&
          hasPopulatedAccountsData(curDb.accounts)
        ) {
          nextDb = { ...nextDb, accounts: curDb.accounts };
          needsPushBack = true;
        }

        if (nextDb.accounts) {
          const pullRepairRes = recoverAndRepairSalaryBills(
            ensureAccountsData(nextDb.accounts, nextDb.officer),
            snapshotsRef.current
          );
          if (pullRepairRes.recoveredOrRepairedCount > 0) {
            nextDb = { ...nextDb, accounts: pullRepairRes.accounts };
            needsPushBack = true;
          }
        }

        nextDb = {
          ...nextDb,
          challans: applyManualChallanLocks(nextDb.challans),
        };
        nextDb = reconcileChallansAndDOs(nextDb);

        const nextBaseline = buildSyncBaselineMap(nextDb);
        baselineMapRef.current = nextBaseline;
        saveSyncedBaselineMap(nextBaseline);
        initialRemotePullDoneRef.current = true;

        if (needsPushBack) {
          touchedMainChallansRef.current = true;
          setDb(nextDb);
        } else {
          touchedMainChallansRef.current = false;
          setDb(nextDb, { markClean: true });
        }

        const summaryDetails = `মন্ত্রণালয় ${toBnDigits(nextDb.ministryAllocations.length)}, উপবরাদ্দ ${toBnDigits(
          nextDb.dealerSuballocations.length + nextDb.unoSuballocations.length
        )}, ডিও ${toBnDigits(nextDb.doIssues.length)}, চালান ${toBnDigits(
          nextDb.challans.length
        )}, এলএসডি বিতরণ ${toBnDigits((nextDb.lsdDeliveries || []).length)}`;

        const hasMainSource = Boolean(resolvedSheetId || mainGasUrl);
        const syncMsg = hasMainSource
          ? `${mainTitle} (${toBnDigits(tabsCount)}টি ট্যাব · ${summaryDetails}${
              challanTitle ? ` · চালান উৎস: ${challanTitle}` : ''
            })`
          : `${challanTitle || 'চালান শিট'} থেকে ${toBnDigits(challanSyncedCount)}টি চালান সিঙ্ক হয়েছে`;

        setSheetsConfig((prev) => {
          const effectiveGas = mainGasUrl || String(prev.appsScriptUrl || '').trim();
          const confirmed = prev.writeConfirmedSheetIds || [];
          const syncedKey =
            (resolvedSheetId || effectiveGas) && tabsCount > 0
              ? getWriteTargetKey(resolvedSheetId, effectiveGas)
              : '';
          const nextConfirmed =
            syncedKey && !confirmed.includes(syncedKey) ? [...confirmed, syncedKey] : confirmed;
          return {
            ...prev,
            enabled: true,
            spreadsheetId: resolvedSheetId || prev.spreadsheetId,
            spreadsheetName: mainTitle || prev.spreadsheetName,
            appsScriptUrl: effectiveGas || prev.appsScriptUrl,
            writeConfirmedSheetIds: nextConfirmed,
            challanSpreadsheetId: challanTargetId || prev.challanSpreadsheetId,
            challanSpreadsheetName: challanTitle || prev.challanSpreadsheetName,
            challanAppsScriptUrl: challanGasUrl || prev.challanAppsScriptUrl,
            lastSyncAt: new Date().toISOString(),
            lastSyncStatus: 'ok',
            lastSyncMessage: syncMsg,
          };
        });

        return {
          ok: true,
          message: hasMainSource
            ? `"${mainTitle}" থেকে সফলভাবে সিঙ্ক হয়েছে (${summaryDetails})।`
            : `${challanTitle || 'চালান শিট'} থেকে ${toBnDigits(challanSyncedCount)}টি চালান সিঙ্ক হয়েছে!`,
        };
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearGoogleAccessToken();
          setGoogleAccessToken(null);
          tokenRef.current = null;
        }
        const msg = err instanceof Error ? err.message : 'Google Sheet সিঙ্ক ব্যর্থ হয়েছে।';
        setSheetsConfig((prev) => ({
          ...prev,
          spreadsheetId: targetId || prev.spreadsheetId,
          lastSyncStatus: 'error',
          lastSyncMessage: msg,
        }));
        return { ok: false, error: msg };
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [fetchRemoteSheetSnapshot, recordAutoSnapshot, setDb, snapshots]
  );

  const pushToGoogleSheet = useCallback(
    async (
      overrideGasUrl?: string,
      overrideSheetId?: string,
      tokenOverride?: string | null,
      opts?: { skipPrePull?: boolean }
    ): Promise<ActionResult> => {
      const cfg = sheetsConfigRef.current;
      const targetId = extractSpreadsheetId(overrideSheetId ?? cfg.spreadsheetId);
      const gasUrl = String(overrideGasUrl ?? cfg.appsScriptUrl ?? '').trim();
      const token = tokenOverride ?? tokenRef.current ?? getGoogleAccessToken();

      if (!targetId && !gasUrl) {
        return {
          ok: false,
          error: 'প্রথমে মূল Google Sheet ID অথবা Apps Script Web App URL যুক্ত করুন।',
        };
      }
      if (!token && !gasUrl) {
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        void saveDurableSyncMeta({
          pendingPush: true,
          syncedRevision: syncedRevisionRef.current,
        });
        return {
          ok: false,
          error:
            'শিটে ডেটা লিখতে প্রথমে Google Sign-In করুন অথবা নিচে "মূল শিট Save/Push Apps Script Web App URL" যুক্ত করুন।',
        };
      }

      let curDb = dbRef.current;
      if (!hasDatabaseContent(curDb) && !hadNonEmptyDbRef.current) {
        return {
          ok: false,
          error:
            'অ্যাপে এখনো কোনো বরাদ্দ বা ডিও ডেটা নেই। খালি অ্যাপ থেকে Push করলে Google Sheet-এর বিদ্যমান ডেটা মুছে যেতে পারে—তাই আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» বাটনে ক্লিক করে শিট থেকে ডেটা আনুন।',
        };
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        void saveDurableSyncMeta({
          pendingPush: true,
          syncedRevision: syncedRevisionRef.current,
        });
        return {
          ok: false,
          error:
            'অফলাইনে থাকায় পরিবর্তনগুলো অ্যাপে নিরাপদভাবে সেভ রয়েছে; ইন্টারনেট সংযোগ পেলেই স্বয়ংক্রিয়ভাবে শিটে সিঙ্ক হবে।',
        };
      }

      if (isPushingRef.current) {
        pendingAutoPushRef.current = true;
        return {
          ok: true,
          message: 'শিটে সেভ চলমান রয়েছে — নতুন পরিবর্তনগুলো পরপরই সিঙ্ক হবে।',
        };
      }

      recordAutoSnapshot(curDb, 'Google Sheet-এ সেভ (Push)-এর আগে');
      isPushingRef.current = true;
      setIsSyncingSheets(true);
      let pushSucceeded = false;
      try {
        // Pre-pull & merge remote Sheet rows/edits BEFORE writing so direct entries saved in Google Sheet are never erased
        if (!opts?.skipPrePull && (targetId || gasUrl)) {
          try {
            const remote = await fetchRemoteSheetSnapshot(
              targetId,
              '',
              '',
              gasUrl,
              token,
              curDb,
              cfg.spreadsheetName
            );
            if (hasDatabaseContent(remote.db)) {
              const preMerge = mergeAllocationDatabasesThreeWay(
                curDb,
                remote.db,
                baselineMapRef.current,
                {
                  deletedChallanKeys: deletedChallanKeysRef.current,
                  deletedSyncKeys: deletedSyncKeysRef.current,
                  respectLocalDeletions: true,
                  preferRemoteOnBothModified: false,
                }
              );
              if (preMerge.importedFromRemoteCount > 0) {
                curDb = reconcileChallansAndDOs({
                  ...preMerge.merged,
                  challans: applyManualChallanLocks(preMerge.merged.challans),
                });
                setDb(curDb, { skipBump: true });
              }
            }
          } catch (preErr) {
            if (preErr instanceof GoogleAuthExpiredError) {
              clearGoogleAccessToken();
              setGoogleAccessToken(null);
              tokenRef.current = null;
            }
            // Non-fatal if sheet is brand new or public read is unavailable; write protections still guard challans/empty sheets
          }
        }

        const pushStartRevision = localRevisionRef.current;
        const writeOpts = {
          skipChallansTab: false,
          allowEmptyOverwrite: hadNonEmptyDbRef.current,
          deletedChallanKeys: Array.from(deletedChallanKeysRef.current),
        };

        let tabsUpdated = 0;
        let modeLabel = 'Google OAuth';
        const activeToken = tokenRef.current ?? token;

        if (activeToken && targetId) {
          try {
            const res = await writeAllocationDatabaseToOAuthSheet(
              activeToken,
              targetId,
              curDb,
              writeOpts
            );
            tabsUpdated = res.tabsUpdated;
          } catch (oauthErr) {
            if (oauthErr instanceof GoogleAuthExpiredError) {
              clearGoogleAccessToken();
              setGoogleAccessToken(null);
              tokenRef.current = null;
            }
            if (gasUrl) {
              const gasRes = await writeAllocationDatabaseToAppsScript(
                gasUrl,
                targetId,
                curDb,
                writeOpts
              );
              tabsUpdated = gasRes.tabsUpdated;
              modeLabel = 'Apps Script';
            } else {
              throw oauthErr;
            }
          }
        } else if (gasUrl) {
          const gasRes = await writeAllocationDatabaseToAppsScript(
            gasUrl,
            targetId,
            curDb,
            writeOpts
          );
          tabsUpdated = gasRes.tabsUpdated;
          modeLabel = 'Apps Script';
        }

        pushSucceeded = true;
        syncedRevisionRef.current = Math.max(syncedRevisionRef.current, pushStartRevision);
        saveSyncedRevision(syncedRevisionRef.current);

        const pushedBaseline = buildSyncBaselineMap(curDb);
        baselineMapRef.current = pushedBaseline;
        saveSyncedBaselineMap(pushedBaseline);

        const hasMidFlightEdits = localRevisionRef.current > pushStartRevision;

        if (hasMidFlightEdits) {
          savePendingPushFlag(true);
          setHasPendingSheetSync(true);
          pendingAutoPushRef.current = true;
        } else {
          touchedMainChallansRef.current = false;
          deletedChallanKeysRef.current.clear();
          deletedSyncKeysRef.current.clear();
          persistDeletedChallanKeys(deletedChallanKeysRef.current, deletedSyncKeysRef.current);
          savePendingPushFlag(false);
          setHasPendingSheetSync(false);
          retryAttemptRef.current = 0;
        }
        initialRemotePullDoneRef.current = true;
        void saveDurableSyncMeta({
          pendingPush: hasMidFlightEdits,
          syncedRevision: syncedRevisionRef.current,
        });

        const targetKey = getWriteTargetKey(targetId, gasUrl);
        setSheetsConfig((prev) => {
          const confirmed = prev.writeConfirmedSheetIds || [];
          const nextConfirmed =
            targetKey && !confirmed.includes(targetKey) ? [...confirmed, targetKey] : confirmed;
          return {
            ...prev,
            enabled: true,
            spreadsheetId: targetId || prev.spreadsheetId,
            appsScriptUrl: gasUrl || prev.appsScriptUrl,
            writeConfirmedSheetIds: nextConfirmed,
            lastSyncAt: new Date().toISOString(),
            lastSyncStatus: 'ok',
            lastSyncMessage: `সকল ডেটা Google Sheet-এ (${toBnDigits(tabsUpdated)}টি ট্যাব · ${modeLabel}) সেভ হয়েছে`,
          };
        });
        return {
          ok: true,
          message: `সকল বরাদ্দ, ডিও, চালান ও সেটিংস Google Sheet-এ (${modeLabel}) সেভ হয়েছে!`,
        };
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearGoogleAccessToken();
          setGoogleAccessToken(null);
          tokenRef.current = null;
        }
        retryAttemptRef.current = Math.min(10, retryAttemptRef.current + 1);
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        void saveDurableSyncMeta({
          pendingPush: true,
          syncedRevision: syncedRevisionRef.current,
        });
        const msg = err instanceof Error ? err.message : 'শিটে সংরক্ষণ ব্যর্থ হয়েছে।';
        setSheetsConfig((prev) => ({
          ...prev,
          lastSyncStatus: 'error',
          lastSyncMessage: `অফলাইন/শিটে সেভ অপেক্ষমাণ (${msg})`,
        }));
        return { ok: false, error: msg };
      } finally {
        isPushingRef.current = false;
        setIsSyncingSheets(false);
        if (pushSucceeded && pendingAutoPushRef.current) {
          pendingAutoPushRef.current = false;
          if (
            loadPendingPushFlag() ||
            localRevisionRef.current > syncedRevisionRef.current
          ) {
            setTimeout(() => {
              void pushToGoogleSheet();
            }, 80);
          }
        } else if (!pushSucceeded) {
          pendingAutoPushRef.current = false;
        }
      }
    },
    [fetchRemoteSheetSnapshot, recordAutoSnapshot, setDb]
  );

  const buildWriteConfirmRequest = useCallback(
    (overrideGasUrl?: string, overrideSheetId?: string): SheetWriteConfirmRequest => {
      const cfg = sheetsConfigRef.current;
      const curDb = dbRef.current;
      const targetId = extractSpreadsheetId(overrideSheetId ?? cfg.spreadsheetId);
      const gasUrl = String(overrideGasUrl ?? cfg.appsScriptUrl ?? '').trim();
      const targetName =
        cfg.spreadsheetName ||
        (targetId ? `Google Sheet (${targetId.slice(0, 12)}...)` : '') ||
        (gasUrl ? 'সংযুক্ত Apps Script শিট' : 'সংযুক্ত Google Sheet');

      return {
        title: 'Google Sheet-এ সকল ডেটা সেভ নিশ্চিত করুন',
        description:
          'অ্যাপের সকল বরাদ্দ, উপবরাদ্দ, প্রকল্প, ডিও ইস্যু, চালান, ডিলার/মাস্টার তালিকা এবং টেমপ্লেট সেটিংস আপনার সংযুক্ত Google Sheet-এ হালনাগাদ ও সংরক্ষণ করা হবে।',
        spreadsheetName: targetName,
        targetSheets: Object.values(ALLOC_SHEET_TABS).map((t) => t.name),
        details: [
          `মন্ত্রণালয় ও ডিসি বরাদ্দ: ${toBnDigits(curDb.ministryAllocations.length + curDb.dcAllocations.length)}টি`,
          `ডিলার ও ইউএনও উপবরাদ্দ: ${toBnDigits(curDb.dealerSuballocations.length + curDb.unoSuballocations.length)}টি (প্রকল্প ${toBnDigits(curDb.projects.length)}টি)`,
          `ডিও বই ও ইস্যু: ${toBnDigits(curDb.doBooks.length)}টি বই, ${toBnDigits(curDb.doIssues.length)}টি ডিও`,
          `ট্রেজারি চালান ও ডিলার তালিকা: ${toBnDigits(curDb.challans.length)}টি চালান, ${toBnDigits(curDb.foodDealers.length + curDb.omsDealers.length)} জন ডিলার`,
          `এলএসডি গুদাম ও হিসাব: ${toBnDigits((curDb.lsdKhamars || []).length)}টি খামাল, ${toBnDigits((curDb.lsdDeliveries || []).length)}টি বিতরণ, ${toBnDigits((curDb.lsdEmptyBags || []).length)}টি খালি বস্তা`,
        ],
        isDestructive: true,
        confirmLabel: 'নিশ্চিত ও Google Sheet-এ সেভ করুন',
      };
    },
    []
  );

  const requestPushToGoogleSheet = useCallback(
    (overrideGasUrl?: string, overrideSheetId?: string): Promise<ActionResult> => {
      const cfg = sheetsConfigRef.current;
      const targetId = extractSpreadsheetId(overrideSheetId ?? cfg.spreadsheetId);
      const gasUrl = String(overrideGasUrl ?? cfg.appsScriptUrl ?? '').trim();
      const token = tokenRef.current ?? getGoogleAccessToken();

      if (!targetId && !gasUrl) {
        return Promise.resolve({
          ok: false,
          error: 'প্রথমে মূল Google Sheet ID অথবা Apps Script Web App URL যুক্ত করুন।',
        });
      }
      if (!token && !gasUrl) {
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        return Promise.resolve({
          ok: false,
          error:
            'শিটে ডেটা লিখতে প্রথমে Google Sign-In করুন অথবা নিচে "মূল শিট Save/Push Apps Script Web App URL" যুক্ত করুন।',
        });
      }

      if (!hasDatabaseContent(dbRef.current) && !hadNonEmptyDbRef.current) {
        return Promise.resolve({
          ok: false,
          error:
            'অ্যাপে এখনো কোনো বরাদ্দ বা ডিও ডেটা নেই। খালি অ্যাপ থেকে Push করলে Google Sheet-এর বিদ্যমান ডেটা মুছে যেতে পারে—তাই আগে «লিংক সেভ ও শিট থেকে ডেটা আনুন» বাটনে ক্লিক করে শিট থেকে ডেটা আনুন।',
        });
      }

      const targetKey = getWriteTargetKey(targetId, gasUrl);
      const request = buildWriteConfirmRequest(overrideGasUrl, overrideSheetId);

      return new Promise<ActionResult>((resolve) => {
        setWriteConfirmState({
          request,
          targetKey,
          overrideGasUrl,
          overrideSheetId,
          resolveResult: resolve,
        });
      });
    },
    [buildWriteConfirmRequest]
  );

  const confirmPendingSheetWrite = useCallback(async () => {
    const pending = writeConfirmState;
    if (!pending) return;
    if (pending.targetKey) {
      setSheetsConfig((prev) => {
        const list = prev.writeConfirmedSheetIds || [];
        return list.includes(pending.targetKey)
          ? prev
          : { ...prev, writeConfirmedSheetIds: [...list, pending.targetKey] };
      });
    }
    const res = await pushToGoogleSheet(pending.overrideGasUrl, pending.overrideSheetId);
    setWriteConfirmState(null);
    pending.resolveResult?.(res);
  }, [pushToGoogleSheet, writeConfirmState]);

  const cancelPendingSheetWrite = useCallback(() => {
    const pending = writeConfirmState;
    setWriteConfirmState(null);
    pending?.resolveResult?.({
      ok: false,
      error: 'ব্যবহারকারী Google Sheet সেভ বাতিল করেছেন।',
    });
  }, [writeConfirmState]);

  const autoDetectAndSyncDriveSheets = useCallback(
    async (tokenOverride?: string | null): Promise<ActionResult> => {
      const token = tokenOverride ?? tokenRef.current ?? getGoogleAccessToken();
      if (!token) {
        return { ok: false, error: 'Google Drive স্ক্যান করতে প্রথমে Google Sign-In করুন।' };
      }
      setIsSyncingSheets(true);
      try {
        const res = await autoDetectAllocationSpreadsheets(token);
        setDriveFiles(res.files);
        const curCfg = sheetsConfigRef.current;
        const detectedMainId = res.main?.file.id || curCfg.spreadsheetId;
        const detectedMainName = res.main?.meta.title || curCfg.spreadsheetName;
        const detectedChallanId = res.challan?.file.id || curCfg.challanSpreadsheetId || '';
        const detectedChallanName = res.challan?.meta.title || curCfg.challanSpreadsheetName || '';

        if (!detectedMainId && !detectedChallanId) {
          return {
            ok: true,
            message: `Google Drive-এ ${toBnDigits(res.files.length)}টি শিট পাওয়া গেছে; ড্রপডাউন থেকে আপনার শিট নির্বাচন করুন।`,
          };
        }

        setSheetsConfig((prev) => ({
          ...prev,
          enabled: true,
          spreadsheetId: detectedMainId,
          spreadsheetName: detectedMainName,
          challanSpreadsheetId: detectedChallanId,
          challanSpreadsheetName: detectedChallanName,
        }));

        const syncRes = await syncFromGoogleSheet(
          detectedMainId,
          detectedChallanId,
          curCfg.challanAppsScriptUrl,
          token
        );
        return syncRes.ok
          ? {
              ok: true,
              message: `Drive থেকে অটো-ডিটেক্ট ও সিঙ্ক সম্পন্ন (${detectedMainName || detectedChallanName})!`,
            }
          : syncRes;
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearGoogleAccessToken();
          setGoogleAccessToken(null);
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Google Drive স্ক্যান ব্যর্থ হয়েছে।',
        };
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [syncFromGoogleSheet]
  );

  const createAndLinkMainSheet = useCallback(
    async (title?: string): Promise<ActionResult> => {
      const token = tokenRef.current ?? getGoogleAccessToken();
      if (!token) {
        return {
          ok: false,
          error: 'নতুন Google Sheet তৈরি করতে প্রথমে গুগল সাইন-ইন করুন।',
        };
      }
      setIsSyncingSheets(true);
      try {
        const created = await createNewMainAllocationSpreadsheet(token, title);
        const key = getWriteTargetKey(created.spreadsheetId, sheetsConfigRef.current.appsScriptUrl || '');
        setSheetsConfig((prev) => ({
          ...prev,
          enabled: true,
          spreadsheetId: created.spreadsheetId,
          spreadsheetName: created.title,
          writeConfirmedSheetIds: key
            ? Array.from(new Set([...(prev.writeConfirmedSheetIds || []), key]))
            : prev.writeConfirmedSheetIds,
          lastSyncStatus: 'ok',
          lastSyncMessage: `নতুন মূল শিট "${created.title}" সংযুক্ত হয়েছে`,
        }));
        if (countAllocationDatabaseRecords(dbRef.current) > 0) {
          await pushToGoogleSheet(sheetsConfigRef.current.appsScriptUrl, created.spreadsheetId, token);
        }
        return {
          ok: true,
          message: `নতুন মূল Google Sheet "${created.title}" তৈরি ও সংযুক্ত হয়েছে!`,
        };
      } catch (err) {
        if (err instanceof GoogleAuthExpiredError) {
          clearGoogleAccessToken();
          setGoogleAccessToken(null);
          tokenRef.current = null;
        }
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'নতুন Google Sheet তৈরি করা যায়নি।',
        };
      } finally {
        setIsSyncingSheets(false);
      }
    },
    [pushToGoogleSheet]
  );

  const handleGoogleSignIn = useCallback(async (): Promise<ActionResult> => {
    setIsGoogleSigningIn(true);
    setGoogleAuthError(null);
    try {
      const { user, accessToken } = await googleSignIn();
      setGoogleUser(user);
      setGoogleAccessToken(accessToken);
      tokenRef.current = accessToken;

      const cfg = sheetsConfigRef.current;
      const targetId = extractSpreadsheetId(cfg.spreadsheetId);
      const gasUrl = String(cfg.appsScriptUrl || '').trim();

      if (
        targetId ||
        gasUrl ||
        cfg.challanSpreadsheetId ||
        cfg.challanAppsScriptUrl
      ) {
        await syncFromGoogleSheet(
          cfg.spreadsheetId,
          cfg.challanSpreadsheetId,
          cfg.challanAppsScriptUrl,
          accessToken,
          cfg.appsScriptUrl
        );
      } else {
        await autoDetectAndSyncDriveSheets(accessToken);
      }

      const postSyncCfg = sheetsConfigRef.current;
      const srcId = extractSpreadsheetId(postSyncCfg.sourceSpreadsheetId || SOURCE_DATA_SPREADSHEET_ID);
      const needsAccountsFill = !hasPopulatedAccountsData(dbRef.current.accounts);
      const needsAllocFill =
        dbRef.current.ministryAllocations.length === 0 &&
        dbRef.current.dcAllocations.length === 0 &&
        dbRef.current.dealerSuballocations.length === 0 &&
        dbRef.current.unoSuballocations.length === 0 &&
        dbRef.current.doIssues.length === 0;

      if (srcId && (needsAllocFill || (needsAccountsFill && !(postSyncCfg.importedSourceIds || []).includes(srcId)))) {
        const srcRes = await importAllFromSourceSheet(srcId, accessToken);
        if (!srcRes.ok) {
          return {
            ok: false,
            error: srcRes.error || 'উৎস শিট থেকে ডেটা আনা যায়নি।',
          };
        }
      }

      const finalTargetId = extractSpreadsheetId(sheetsConfigRef.current.spreadsheetId);
      const finalGasUrl = String(sheetsConfigRef.current.appsScriptUrl || '').trim();
      const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;
      const isConfirmed = hasEffectiveWriteConfirmation(
        sheetsConfigRef.current,
        finalTargetId,
        finalGasUrl,
        hasData
      );
      const pendingLocal =
        loadPendingPushFlag() ||
        localRevisionRef.current > syncedRevisionRef.current;

      if (pendingLocal && (finalTargetId || finalGasUrl) && isConfirmed) {
        const pushRes = await pushToGoogleSheet(finalGasUrl, finalTargetId, accessToken);
        if (!pushRes.ok) return pushRes;
      }

      return { ok: true, message: 'Google সাইন-ইন ও সকল শিট সিঙ্ক সম্পন্ন হয়েছে।' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google সাইন-ইন ব্যর্থ হয়েছে।';
      setGoogleAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      setIsGoogleSigningIn(false);
    }
  }, [autoDetectAndSyncDriveSheets, importAllFromSourceSheet, pushToGoogleSheet, syncFromGoogleSheet]);

  const handleGoogleSignOut = useCallback(async () => {
    await googleLogout();
    setGoogleUser(null);
    setGoogleAccessToken(null);
    setDriveFiles([]);
  }, []);

  const cancelGoogleSignIn = useCallback(() => {
    cancelPendingAndroidSignIn();
    setIsGoogleSigningIn(false);
    setGoogleAuthError(
      'Google সাইন-ইন বাতিল করা হয়েছে। চাইলে লগইন ছাড়াই নিচে Apps Script URL দিয়ে শিটে সেভ করতে পারবেন।'
    );
  }, []);

  useEffect(() => {
    if (initialAutoSyncDoneRef.current) return;
    initialAutoSyncDoneRef.current = true;

    const runInitialStartupSync = async () => {
      if (idbHydrationPromiseRef.current) {
        await idbHydrationPromiseRef.current;
      }

      const cfg = sheetsConfigRef.current;
      const hasDirtyOffline =
        loadPendingPushFlag() ||
        localRevisionRef.current > syncedRevisionRef.current ||
        deletedSyncKeysRef.current.size > 0 ||
        deletedChallanKeysRef.current.size > 0;
      if (hasDirtyOffline) {
        setHasPendingSheetSync(true);
      }

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      // If unsynced offline edits/deletions exist, pull & merge safely first then push once without double pre-pull.
      if (hasDirtyOffline) {
        let pulledSuccessfully = false;
        if (
          cfg.autoSync !== false &&
          (cfg.spreadsheetId ||
            cfg.appsScriptUrl ||
            cfg.challanSpreadsheetId ||
            cfg.challanAppsScriptUrl)
        ) {
          const pullRes = await syncFromGoogleSheet(
            cfg.spreadsheetId,
            cfg.challanSpreadsheetId,
            cfg.challanAppsScriptUrl,
            undefined,
            cfg.appsScriptUrl
          );
          pulledSuccessfully = pullRes.ok;
        }
        const targetId = extractSpreadsheetId(cfg.spreadsheetId);
        const gasUrl = String(cfg.appsScriptUrl || '').trim();
        const token = tokenRef.current ?? getGoogleAccessToken();
        const canWrite = Boolean(gasUrl || (token && targetId));
        const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;
        const isConfirmed = hasEffectiveWriteConfirmation(cfg, targetId, gasUrl, hasData);
        if (cfg.autoSync !== false && canWrite && isConfirmed && hasData) {
          await pushToGoogleSheet(
            undefined,
            undefined,
            undefined,
            pulledSuccessfully ? { skipPrePull: true } : undefined
          );
        }
        return;
      }

      if (
        cfg.autoSync !== false &&
        (cfg.spreadsheetId ||
          cfg.appsScriptUrl ||
          cfg.challanSpreadsheetId ||
          cfg.challanAppsScriptUrl)
      ) {
        await syncFromGoogleSheet(
          cfg.spreadsheetId,
          cfg.challanSpreadsheetId,
          cfg.challanAppsScriptUrl,
          undefined,
          cfg.appsScriptUrl
        );
      }

      const postCfg = sheetsConfigRef.current;
      const srcId = extractSpreadsheetId(postCfg.sourceSpreadsheetId || SOURCE_DATA_SPREADSHEET_ID);
      const needsAccountsFill = !hasPopulatedAccountsData(dbRef.current.accounts);
      const needsAllocFill =
        dbRef.current.ministryAllocations.length === 0 &&
        dbRef.current.dcAllocations.length === 0 &&
        dbRef.current.dealerSuballocations.length === 0 &&
        dbRef.current.unoSuballocations.length === 0 &&
        dbRef.current.doIssues.length === 0;

      if (
        postCfg.autoSync !== false &&
        srcId &&
        (needsAllocFill || (needsAccountsFill && !(postCfg.importedSourceIds || []).includes(srcId)))
      ) {
        await importAllFromSourceSheet(srcId, tokenRef.current);
      }
    };

    void runInitialStartupSync();
  }, [importAllFromSourceSheet, pushToGoogleSheet, syncFromGoogleSheet]);

  const scheduleAutoPush = useCallback(() => {
    const cfg = sheetsConfigRef.current;
    const targetId = extractSpreadsheetId(cfg.spreadsheetId);
    const gasUrl = String(cfg.appsScriptUrl || '').trim();
    const hasWriteTarget = Boolean(targetId || gasUrl);
    const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;

    if (!hasData) {
      return;
    }

    const isDirty =
      loadPendingPushFlag() || localRevisionRef.current > syncedRevisionRef.current;

    if (isDirty) {
      savePendingPushFlag(true);
      setHasPendingSheetSync(true);
    } else {
      savePendingPushFlag(false);
      setHasPendingSheetSync(false);
    }

    if (cfg.autoSync === false || !hasWriteTarget) return;

    const token = tokenRef.current || getGoogleAccessToken();
    const canWrite = Boolean(gasUrl || (token && targetId));
    const isConfirmed = hasEffectiveWriteConfirmation(cfg, targetId, gasUrl, hasData);

    if (!canWrite || !isConfirmed || !isDirty) return;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }

    if (autoPushTimerRef.current) {
      clearTimeout(autoPushTimerRef.current);
    }
    autoPushTimerRef.current = setTimeout(() => {
      autoPushTimerRef.current = null;
      const stillDirty =
        loadPendingPushFlag() || localRevisionRef.current > syncedRevisionRef.current;
      if (!stillDirty) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      if (isPushingRef.current) {
        pendingAutoPushRef.current = true;
        return;
      }
      void pushToGoogleSheet();
    }, 450);
  }, [pushToGoogleSheet]);

  useEffect(() => {
    scheduleAutoPush();
    return () => {
      if (autoPushTimerRef.current) {
        clearTimeout(autoPushTimerRef.current);
      }
    };
  }, [
    db,
    googleAccessToken,
    sheetsConfig.appsScriptUrl,
    sheetsConfig.spreadsheetId,
    sheetsConfig.autoSync,
    sheetsConfig.writeConfirmedSheetIds,
    sheetsConfig.lastSyncAt,
    scheduleAutoPush,
  ]);

  useEffect(() => {
    if (retryPushTimerRef.current) {
      clearTimeout(retryPushTimerRef.current);
      retryPushTimerRef.current = null;
    }
    if (!hasPendingSheetSync) return;

    const cfg = sheetsConfigRef.current;
    if (cfg.autoSync === false) return;
    const targetId = extractSpreadsheetId(cfg.spreadsheetId);
    const gasUrl = String(cfg.appsScriptUrl || '').trim();
    const token = tokenRef.current || getGoogleAccessToken();
    const canWrite = Boolean(gasUrl || (token && targetId));
    const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;
    const isConfirmed = hasEffectiveWriteConfirmation(cfg, targetId, gasUrl, hasData);
    if (!canWrite || !isConfirmed || !hasData) return;

    const scheduleRetry = () => {
      const delays = [4000, 10000, 20000, 35000];
      const delay = delays[Math.min(retryAttemptRef.current, delays.length - 1)];
      retryPushTimerRef.current = setTimeout(async () => {
        retryPushTimerRef.current = null;
        const stillDirty =
          loadPendingPushFlag() ||
          localRevisionRef.current > syncedRevisionRef.current ||
          deletedSyncKeysRef.current.size > 0 ||
          deletedChallanKeysRef.current.size > 0;
        if (!stillDirty) return;
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          scheduleRetry();
          return;
        }
        if (isPushingRef.current) {
          pendingAutoPushRef.current = true;
          scheduleRetry();
          return;
        }
        const res = await pushToGoogleSheet();
        if (!res.ok) {
          const curCfg = sheetsConfigRef.current;
          const curGas = String(curCfg.appsScriptUrl || '').trim();
          const curId = extractSpreadsheetId(curCfg.spreadsheetId);
          const curToken = tokenRef.current || getGoogleAccessToken();
          if (curGas || (curToken && curId)) {
            scheduleRetry();
          }
        }
      }, delay);
    };

    scheduleRetry();
    return () => {
      if (retryPushTimerRef.current) {
        clearTimeout(retryPushTimerRef.current);
        retryPushTimerRef.current = null;
      }
    };
  }, [
    hasPendingSheetSync,
    googleAccessToken,
    sheetsConfig.appsScriptUrl,
    sheetsConfig.spreadsheetId,
    sheetsConfig.autoSync,
    sheetsConfig.writeConfirmedSheetIds,
    sheetsConfig.lastSyncStatus,
    pushToGoogleSheet,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const flushPendingPush = (allowPullWhenClean = false) => {
      const cfg = sheetsConfigRef.current;
      if (cfg.autoSync === false) return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const targetId = extractSpreadsheetId(cfg.spreadsheetId);
      const gasUrl = String(cfg.appsScriptUrl || '').trim();
      const token = tokenRef.current || getGoogleAccessToken();
      const canWrite = Boolean(gasUrl || (token && targetId));
      const hasData = hasDatabaseContent(dbRef.current) || hadNonEmptyDbRef.current;
      const isConfirmed = hasEffectiveWriteConfirmation(cfg, targetId, gasUrl, hasData);
      const isDirty =
        loadPendingPushFlag() ||
        localRevisionRef.current > syncedRevisionRef.current ||
        deletedSyncKeysRef.current.size > 0 ||
        deletedChallanKeysRef.current.size > 0;

      if (!isDirty) {
        if (
          allowPullWhenClean &&
          !initialRemotePullDoneRef.current &&
          (targetId || gasUrl || cfg.challanSpreadsheetId || cfg.challanAppsScriptUrl)
        ) {
          void syncFromGoogleSheet(
            cfg.spreadsheetId,
            cfg.challanSpreadsheetId,
            cfg.challanAppsScriptUrl,
            undefined,
            cfg.appsScriptUrl
          );
        }
        return;
      }

      if (!hasData || !canWrite || !isConfirmed) return;
      if (autoPushTimerRef.current) {
        clearTimeout(autoPushTimerRef.current);
        autoPushTimerRef.current = null;
      }
      if (isPushingRef.current) {
        pendingAutoPushRef.current = true;
        return;
      }
      void pushToGoogleSheet();
    };
    const onOnline = () => {
      retryAttemptRef.current = 0;
      flushPendingPush(true);
    };
    const onFocus = () => {
      retryAttemptRef.current = 0;
      flushPendingPush(false);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        retryAttemptRef.current = 0;
        flushPendingPush(false);
      } else {
        flushLocalStorageMirror();
      }
    };
    const onPageHide = () => {
      flushLocalStorageMirror();
      flushPendingPush(false);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushLocalStorageMirror, pushToGoogleSheet, syncFromGoogleSheet]);

  const sheetSyncState: SheetSyncUiState = useMemo(() => {
    const targetId = extractSpreadsheetId(sheetsConfig.spreadsheetId);
    const gasUrl = String(sheetsConfig.appsScriptUrl || '').trim();
    if (!targetId && !gasUrl) return 'unlinked';
    if (isSyncingSheets) return 'syncing';
    const token = googleAccessToken || getGoogleAccessToken();
    const canWrite = Boolean(gasUrl || (token && targetId));
    const hasData = hasDatabaseContent(db) || hadNonEmptyDbRef.current;
    if (hasPendingSheetSync) {
      if (!canWrite) return 'needs_auth';
      const isConfirmed = hasEffectiveWriteConfirmation(sheetsConfig, targetId, gasUrl, hasData);
      if (!isConfirmed) return 'needs_write_confirm';
    }
    if (sheetsConfig.lastSyncStatus === 'error') return 'error';
    if (hasPendingSheetSync) return 'pending_push';
    return 'synced';
  }, [
    db,
    googleAccessToken,
    hasPendingSheetSync,
    isSyncingSheets,
    sheetsConfig,
  ]);

  const exportBackupJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ db, sheetsConfig }, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    triggerBlobDownload(blob, `khaddo-boraddo-backup-${new Date().toISOString().slice(0, 10)}.json`);
  }, [db, sheetsConfig]);

  const importBackupJson = useCallback((jsonText: string): ActionResult => {
    try {
      const parsed = JSON.parse(jsonText) as {
        db?: Partial<AllocationDatabase>;
        sheetsConfig?: Partial<AllocationSheetsConfig>;
      } & Partial<AllocationDatabase>;
      const source = parsed.db ? parsed.db : parsed;
      const emptyBase = createEmptyAllocationDatabase();
      const nextOfficer = { ...DEFAULT_OFFICER_PROFILE, ...(source.officer || {}) };
      const defaultTpls = createDefaultTemplatesMap(nextOfficer);
      recordAutoSnapshot(dbRef.current, 'JSON ব্যাকআপ রিস্টোরের আগে');
      setDb(
        reconcileChallansAndDOs({
          ...emptyBase,
          ...source,
          lsdReceiptSectors:
            Array.isArray(source.lsdReceiptSectors) && source.lsdReceiptSectors.length > 0
              ? source.lsdReceiptSectors
              : emptyBase.lsdReceiptSectors,
          lsdKhamars: Array.isArray(source.lsdKhamars) ? source.lsdKhamars : [],
          lsdDeliveries: Array.isArray(source.lsdDeliveries) ? source.lsdDeliveries : [],
          lsdEmptyBags: Array.isArray(source.lsdEmptyBags) ? source.lsdEmptyBags : [],
          lsdSettings: {
            ...DEFAULT_LSD_SETTINGS,
            ...(source.lsdSettings || {}),
          },
          officer: nextOfficer,
          templates: { ...defaultTpls, ...(source.templates || {}) },
          letterTemplates:
            Array.isArray(source.letterTemplates) && source.letterTemplates.length > 0
              ? source.letterTemplates
              : emptyBase.letterTemplates,
          savedLetters: Array.isArray(source.savedLetters) ? source.savedLetters : [],
          officialArchives: Array.isArray(source.officialArchives) ? source.officialArchives : [],
        })
      );
      if (parsed.sheetsConfig) {
        setSheetsConfig((prev) => ({ ...prev, ...parsed.sheetsConfig }));
      }
      return { ok: true, message: 'ব্যাকআপ ডেটা সফলভাবে রিস্টোর হয়েছে!' };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'সঠিক JSON ব্যাকআপ ফাইল নয়।',
      };
    }
  }, [recordAutoSnapshot]);

  const recoverAndCleanChallans = useCallback(
    (pastedTableText = ''): ActionResult => {
      const curDb = dbRef.current;
      recordAutoSnapshot(curDb, 'চালান রিকভারি ও পরিষ্কারের আগে');

      const pastedRecords = pastedTableText.trim()
        ? parsePastedChallanTableText(pastedTableText).map((c) => ({
            ...c,
            id: c.id.startsWith('ch-paste-') ? c.id : `ch-paste-${c.id}`,
          }))
        : [];

      if (pastedTableText.trim() && pastedRecords.length === 0) {
        return {
          ok: false,
          error:
            'পেস্ট করা লেখা থেকে কোনো বৈধ চালান সারি পাওয়া যায়নি। Google Sheet থেকে চালান সারি কপি করে পেস্ট করুন।',
        };
      }

      const existingKeySet = new Set(
        curDb.challans
          .map((c) => {
            const n = normChallanNo(c.challanNo);
            return n ? `${n}::${c.challanType}` : `id::${c.id}`;
          })
          .filter(Boolean)
      );

      const newFromPaste = pastedRecords.filter((c) => {
        const n = normChallanNo(c.challanNo);
        const k = n ? `${n}::${c.challanType}` : `id::${c.id}`;
        if (n) deletedChallanKeysRef.current.delete(`${n}::${c.challanType}`);
        return !existingKeySet.has(k);
      });

      const mergedForDoRecovery: AllocationDatabase = {
        ...curDb,
        challans: [...curDb.challans, ...pastedRecords],
      };

      const doRecRes = recoverMissingChallansFromDOs(mergedForDoRecovery);
      for (const c of doRecRes.db.challans) {
        const n = normChallanNo(c.challanNo);
        if (n) deletedChallanKeysRef.current.delete(`${n}::${c.challanType}`);
      }
      persistDeletedChallanKeys(deletedChallanKeysRef.current);

      touchedMainChallansRef.current = true;
      savePendingPushFlag(true);
      setHasPendingSheetSync(true);
      setDb(doRecRes.db);

      const totalRecovered = newFromPaste.length + doRecRes.recoveredCount;
      const dupsRemoved = Math.max(0, curDb.challans.length + pastedRecords.length - doRecRes.db.challans.length);
      return {
        ok: true,
        message: `সম্পন্ন! পেস্ট/ডিও থেকে ${toBnDigits(totalRecovered)}টি চালান পুনরুদ্ধার ও ${toBnDigits(dupsRemoved)}টি ডুপ্লিকেট সারি পরিষ্কার করে মোট ${toBnDigits(doRecRes.db.challans.length)}টি চালান সাজানো হয়েছে। এখন Google Sheet-এ সেভ (Push) করুন।`,
      };
    },
    [recordAutoSnapshot]
  );

  const recoverChallansFromSnapshot = useCallback(
    (snapshotId: string): ActionResult => {
      const snap = snapshots.find((s) => s.id === snapshotId);
      if (!snap) {
        return { ok: false, error: 'নির্বাচিত স্ন্যাপশট পাওয়া যায়নি।' };
      }
      const curDb = dbRef.current;
      recordAutoSnapshot(curDb, 'স্ন্যাপশট থেকে রিকভারির আগে');

      const curKeys = new Set(
        curDb.challans.map((c) => {
          const n = normChallanNo(c.challanNo);
          return n ? `${n}::${c.challanType}` : `id::${c.id}`;
        })
      );
      const restoredOnly = (snap.db.challans || []).filter((c) => {
        const n = normChallanNo(c.challanNo);
        const k = n ? `${n}::${c.challanType}` : `id::${c.id}`;
        if (n) deletedChallanKeysRef.current.delete(`${n}::${c.challanType}`);
        return !curKeys.has(k);
      });
      persistDeletedChallanKeys(deletedChallanKeysRef.current);

      const nextChallans = sortChallansCleanly(
        deduplicateChallanRecords([...curDb.challans, ...restoredOnly])
      );
      const nextDb = reconcileChallansAndDOs({
        ...curDb,
        challans: nextChallans,
      });

      touchedMainChallansRef.current = true;
      savePendingPushFlag(true);
      setHasPendingSheetSync(true);
      setDb(nextDb);

      return {
        ok: true,
        message: `স্ন্যাপশট থেকে ${toBnDigits(restoredOnly.length)}টি হারানো চালান বর্তমান তালিকায় যুক্ত ও ডুপ্লিকেটমুক্ত করে সাজানো হয়েছে (মোট ${toBnDigits(nextDb.challans.length)}টি)।`,
      };
    },
    [recordAutoSnapshot, snapshots]
  );

  const restoreFullSnapshot = useCallback(
    (snapshotId: string): ActionResult => {
      const snap = snapshots.find((s) => s.id === snapshotId);
      if (!snap) {
        return { ok: false, error: 'নির্বাচিত স্ন্যাপশট পাওয়া যায়নি।' };
      }
      recordAutoSnapshot(dbRef.current, 'সম্পূর্ণ স্ন্যাপশট রিস্টোরের আগে');
      const restored = reconcileChallansAndDOs({
        ...snap.db,
        lsdEmptyBags: Array.isArray(snap.db.lsdEmptyBags) ? snap.db.lsdEmptyBags : [],
        challans: sortChallansCleanly(deduplicateChallanRecords(snap.db.challans || [])),
      });
      touchedMainChallansRef.current = true;
      deletedChallanKeysRef.current.clear();
      persistDeletedChallanKeys(deletedChallanKeysRef.current);
      savePendingPushFlag(true);
      setHasPendingSheetSync(true);
      setDb(restored);
      return {
        ok: true,
        message: `স্ন্যাপশটের সম্পূর্ণ ডেটা (${toBnDigits(restored.challans.length)}টি চালান, ${toBnDigits(restored.doIssues.length)}টি ডিও) রিস্টোর হয়েছে!`,
      };
    },
    [recordAutoSnapshot, snapshots]
  );

  const clearAllLocalData = useCallback(() => {
    recordAutoSnapshot(dbRef.current, 'লোকাল ক্যাশ মোছার আগে');
    hadNonEmptyDbRef.current = false;
    const emptyBase = createEmptyAllocationDatabase();
    setDb(
      (prev) => ({
        ...emptyBase,
        officer: prev.officer,
        templates: prev.templates,
        letterTemplates: prev.letterTemplates,
      }),
      { markClean: true, skipBump: true }
    );
  }, [recordAutoSnapshot, setDb]);

  const applyApprovedSubmissionsBatch = useCallback(
    async (
      submissions: PendingEntrySubmission[]
    ): Promise<{
      ok: boolean;
      appliedIds: string[];
      failed: Array<{ id: string; title: string; error: string }>;
      message: string;
    }> => {
      if (!submissions || submissions.length === 0) {
        return { ok: false, appliedIds: [], failed: [], message: 'কোনো এন্ট্রি নির্বাচিত নেই।' };
      }

      const stageOrder: Record<PendingEntrySubmission['entryKind'], number> = {
        ministry: 1,
        dc: 2,
        uno: 3,
        ucf: 4,
        challan: 5,
        do: 6,
        lsd_khamar: 7,
        lsd_delivery: 8,
        lsd_shortfall: 9,
        lsd_empty_bag: 10,
        acc_allot: 11,
        acc_bill: 12,
        acc_salary: 13,
      };
      const ordered = [...submissions].sort(
        (a, b) => (stageOrder[a.entryKind] || 99) - (stageOrder[b.entryKind] || 99)
      );

      let working: AllocationDatabase = {
        ...dbRef.current,
        ministryAllocations: [...dbRef.current.ministryAllocations],
        dcAllocations: [...dbRef.current.dcAllocations],
        projects: [...dbRef.current.projects],
        unoSuballocations: [...dbRef.current.unoSuballocations],
        dealerSuballocations: [...dbRef.current.dealerSuballocations],
        challans: [...dbRef.current.challans],
        doIssues: [...dbRef.current.doIssues],
        lsdKhamars: [...(dbRef.current.lsdKhamars || [])],
        lsdDeliveries: [...(dbRef.current.lsdDeliveries || [])],
        lsdEmptyBags: [...(dbRef.current.lsdEmptyBags || [])],
      };

      const toLongAccountsFy = (rawFy: string | undefined, fallbackFy: string): string => {
        const clean = bnToEnDigits(rawFy || '').trim();
        if (/^\d{4}-\d{4}$/.test(clean)) return clean;
        const mShort = clean.match(/^(\d{4})-(\d{2})$/);
        if (mShort) {
          const y1 = Number(mShort[1]);
          return `${y1}-${y1 + 1}`;
        }
        return bnToEnDigits(fallbackFy || '').trim() || '2026-2027';
      };

      const computeWorkingMinRemaining = (cat: AllocationCategory, memoNo: string): number => {
        const normM = normMemoNo(memoNo);
        const minRec =
          working.ministryAllocations.find((m) => m.category === cat && normMemoNo(m.memoNo) === normM) ||
          working.ministryAllocations.find((m) => m.category === cat && memosLikelyMatch(m.memoNo, memoNo));
        if (!minRec) return 0;
        const meta = CATEGORY_BY_NAME[cat];
        const gHint = cat === 'কার্নেল' || minRec.grain === 'কার্নেল' ? 'কার্নেল' : undefined;
        let used = 0;
        if (meta?.requiresDC) {
          used = working.dcAllocations
            .filter((d) => d.category === cat && memosLikelyMatch(d.ministryMemo, minRec.memoNo))
            .reduce((s, d) => s + (Number(d.allocationQty) || 0), 0);
        } else if (meta?.flowType === 'vwb') {
          used = working.unoSuballocations
            .filter((u) => u.category === cat && memosLikelyMatch(u.ministryMemo || u.dcMemo, minRec.memoNo))
            .reduce((s, u) => s + (Number(u.allocationQty) || 0), 0);
        } else {
          used = working.dealerSuballocations
            .filter((d) => d.category === cat && memosLikelyMatch(d.sourceMemo, minRec.memoNo))
            .reduce((s, d) => s + (Number(d.allocationQty) || 0), 0);
        }
        return Math.max(0, roundByGrain((Number(minRec.allocationQty) || 0) - used, gHint));
      };

      const computeWorkingDcRemaining = (cat: AllocationCategory, dcMemo: string): number => {
        const normD = normMemoNo(dcMemo);
        const dcRec =
          working.dcAllocations.find((d) => d.category === cat && normMemoNo(d.dcMemo) === normD) ||
          working.dcAllocations.find((d) => d.category === cat && memosLikelyMatch(d.dcMemo, dcMemo));
        if (!dcRec) return 0;
        const meta = CATEGORY_BY_NAME[cat];
        const gHint = cat === 'কার্নেল' ? 'কার্নেল' : undefined;
        const used =
          meta?.flowType === 'dealer_oms' || meta?.flowType === 'dealer_food' || meta?.flowType === 'ep'
            ? working.dealerSuballocations
                .filter((s) => s.category === cat && memosLikelyMatch(s.sourceMemo, dcRec.dcMemo))
                .reduce((sum, s) => sum + (Number(s.allocationQty) || 0), 0)
            : working.unoSuballocations
                .filter((u) => u.category === cat && memosLikelyMatch(u.dcMemo, dcRec.dcMemo))
                .reduce((sum, u) => sum + (Number(u.allocationQty) || 0), 0);
        return Math.max(0, roundByGrain((Number(dcRec.allocationQty) || 0) - used, gHint));
      };

      const appliedIds: string[] = [];
      const failed: Array<{ id: string; title: string; error: string }> = [];
      const pendingScannedLetters: Array<{
        id: string;
        stage: ScannedLetterStage;
        category: string;
        memoNo: string;
        memoDate: string;
        pages: PendingEntrySubmission['scannedPages'];
      }> = [];

      const nowIso = new Date().toISOString();

      for (const sub of ordered) {
        const p = sub.payload || {};
        try {
          if (sub.entryKind === 'ministry') {
            const cat = (String(p.category || sub.category || 'খাদ্য বান্ধব') as AllocationCategory);
            const memo = String(p.memoNo || sub.memoNo || '').trim();
            const memoDate = String(p.memoDate || sub.entryDate || todayIsoDate()).trim();
            const qty = Number(p.allocationQty) || 0;
            const grain = (String(p.grain || CATEGORY_BY_NAME[cat]?.defaultGrain || 'চাল') as MinistryAllocation['grain']);
            if (!memo || qty <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'স্মারক নং বা পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            if (working.ministryAllocations.some((m) => m.category === cat && isSameOrLikelyMemo(m.memoNo, memo))) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: `স্মারক নং "${memo}" এই খাতে আগেই আছে।` });
              continue;
            }
            const gHint = isKernelGrainOrCategory(cat) || isKernelGrainOrCategory(grain) ? 'কার্নেল' : grain;
            let scannedId: string | undefined;
            if (sub.scannedPages && sub.scannedPages.length > 0) {
              scannedId = uid('ltr');
              pendingScannedLetters.push({
                id: scannedId,
                stage: 'ministry',
                category: cat,
                memoNo: memo,
                memoDate,
                pages: sub.scannedPages,
              });
            }
            working.ministryAllocations = [
              {
                id: uid('min'),
                category: cat,
                memoNo: memo,
                memoDate,
                allocationQty: roundByGrain(qty, gHint),
                grain,
                phase: Number(p.phase) || 0,
                comment: String(p.comment || '').trim() || undefined,
                ...(scannedId ? { scannedLetterId: scannedId } : {}),
                createdAt: nowIso,
              },
              ...working.ministryAllocations,
            ];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'dc') {
            const cat = (String(p.category || sub.category || 'টিআর') as AllocationCategory);
            let mMemo = String(p.ministryMemo || p.sourceMemo || '').trim();
            const dcMemo = String(p.dcMemo || sub.memoNo || '').trim();
            const dcMemoDate = String(p.dcMemoDate || sub.entryDate || todayIsoDate()).trim();
            const qty = Number(p.allocationQty) || 0;
            const rawRows = Array.isArray(p.rows) ? (p.rows as Array<Record<string, unknown>>) : [];
            const gHint = cat === 'কার্নেল' ? 'কার্নেল' : undefined;
            const existingDc = working.dcAllocations.find(
              (d) => d.category === cat && isSameOrLikelyMemo(d.dcMemo, dcMemo)
            );
            if (!mMemo) {
              const latestMin = working.ministryAllocations.find((m) => m.category === cat);
              if (latestMin) mMemo = latestMin.memoNo;
            }
            if (!existingDc && (!mMemo || !dcMemo || qty <= 0)) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'মন্ত্রণালয়/ডিসি স্মারক বা পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            if (existingDc && rawRows.length === 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: `ডিসি স্মারক "${dcMemo}" আগেই আছে।` });
              continue;
            }
            let scannedId: string | undefined;
            if (sub.scannedPages && sub.scannedPages.length > 0) {
              scannedId = uid('ltr');
              pendingScannedLetters.push({
                id: scannedId,
                stage: 'dc',
                category: cat,
                memoNo: dcMemo,
                memoDate: dcMemoDate,
                pages: sub.scannedPages,
              });
            }
            if (!existingDc) {
              const rem = computeWorkingMinRemaining(cat, mMemo);
              if (qty > rem + qtyToleranceByGrain(gHint)) {
                failed.push({
                  id: sub.id,
                  title: sub.summaryTitle,
                  error: `মন্ত্রণালয় অবশিষ্ট ব্যালেন্স (${formatBnQty(rem, gHint)} মে.টন) এর চেয়ে বেশি।`,
                });
                continue;
              }
              working.dcAllocations = [
                {
                  id: uid('dc'),
                  category: cat,
                  ministryMemo: mMemo,
                  dcMemo,
                  dcMemoDate,
                  allocationQty: roundByGrain(qty, gHint),
                  comment: String(p.comment || '').trim() || undefined,
                  ...(scannedId ? { scannedLetterId: scannedId } : {}),
                  createdAt: nowIso,
                },
                ...working.dcAllocations,
              ];
            }
            if (rawRows.length > 0) {
              const prjs: ProjectEntry[] = rawRows
                .filter((r) => Number(r.allocationQty) > 0)
                .map((r) => ({
                  id: uid('prj'),
                  category: cat,
                  dcMemo: existingDc ? existingDc.dcMemo : dcMemo,
                  projectNo: String(r.projectNo || '').trim() || '১',
                  projectName: String(r.projectName || '').trim() || 'প্রকল্প',
                  presidentName: String(r.presidentName || r.recipientName || '').trim(),
                  unionName: String(r.unionName || '').trim(),
                  allocationQty: roundByGrain(Number(r.allocationQty) || 0, gHint),
                  createdAt: nowIso,
                }));
              working.projects = [...prjs, ...working.projects];
            }
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'uno') {
            const cat = (String(p.category || sub.category || 'ভিজিএফ') as AllocationCategory);
            const meta = CATEGORY_BY_NAME[cat];
            let sourceMemo = String(p.sourceMemo || '').trim();
            const unoMemo = String(p.unoMemo || sub.memoNo || '').trim();
            const unoDate = String(p.unoDate || sub.entryDate || todayIsoDate()).trim();
            const rawRows = Array.isArray(p.rows) ? (p.rows as Array<Record<string, unknown>>) : [];
            const validRows = rawRows.filter((r) => Number(r.allocationQty) > 0);
            if (!sourceMemo) {
              sourceMemo = meta?.requiresDC
                ? working.dcAllocations.find((d) => d.category === cat)?.dcMemo || ''
                : working.ministryAllocations.find((m) => m.category === cat)?.memoNo || '';
            }
            if (!sourceMemo || !unoMemo || validRows.length === 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'উৎস স্মারক, ইউএনও স্মারক বা প্রাপক তালিকা অসম্পূর্ণ।' });
              continue;
            }
            const gHint = cat === 'কার্নেল' ? 'কার্নেল' : undefined;
            const totalReq = validRows.reduce((s, r) => s + (Number(r.allocationQty) || 0), 0);
            const rem = meta?.requiresDC
              ? computeWorkingDcRemaining(cat, sourceMemo)
              : computeWorkingMinRemaining(cat, sourceMemo);
            if (totalReq > rem + qtyToleranceByGrain(gHint)) {
              failed.push({
                id: sub.id,
                title: sub.summaryTitle,
                error: `অবশিষ্ট বরাদ্দ (${formatBnQty(rem, gHint)} মে.টন) এর চেয়ে বেশি।`,
              });
              continue;
            }
            let scannedId: string | undefined;
            if (sub.scannedPages && sub.scannedPages.length > 0) {
              scannedId = uid('ltr');
              pendingScannedLetters.push({
                id: scannedId,
                stage: 'uno',
                category: cat,
                memoNo: unoMemo,
                memoDate: unoDate,
                pages: sub.scannedPages,
              });
            }
            const dcRec = meta?.requiresDC
              ? working.dcAllocations.find((d) => d.category === cat && memosLikelyMatch(d.dcMemo, sourceMemo))
              : undefined;
            const created: UNOSuballocation[] = validRows.map((r) => ({
              id: uid('uno'),
              category: cat,
              ministryMemo: meta?.requiresDC ? dcRec?.ministryMemo || '' : sourceMemo,
              dcMemo: meta?.requiresDC ? sourceMemo : '',
              unoMemo,
              unoDate,
              unionName: String(r.unionName || '').trim(),
              recipientName: String(r.recipientName || '').trim(),
              projectNo: String(r.projectNo || '').trim() || undefined,
              projectName: String(r.projectName || '').trim() || undefined,
              allocationQty: roundByGrain(Number(r.allocationQty) || 0, gHint),
              comment: String(p.comment || '').trim() || undefined,
              ...(scannedId ? { scannedLetterId: scannedId } : {}),
              createdAt: nowIso,
            }));
            working.unoSuballocations = [...created, ...working.unoSuballocations];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'ucf') {
            const cat = (String(p.category || sub.category || 'খাদ্য বান্ধব') as AllocationCategory);
            const meta = CATEGORY_BY_NAME[cat];
            let sourceMemo = String(p.sourceMemo || '').trim();
            const unoMemo = String(p.unoMemo || sub.memoNo || sourceMemo).trim();
            const unoDate = String(p.unoDate || sub.entryDate || todayIsoDate()).trim();
            const rawRows = Array.isArray(p.rows) ? (p.rows as Array<Record<string, unknown>>) : [];
            const validRows = rawRows.filter((r) => Number(r.allocationQty) > 0);
            if (!sourceMemo) {
              sourceMemo = meta?.requiresDC
                ? working.dcAllocations.find((d) => d.category === cat)?.dcMemo || ''
                : working.ministryAllocations.find((m) => m.category === cat)?.memoNo || '';
            }
            if (!sourceMemo || validRows.length === 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'উৎস স্মারক বা প্রাপক তালিকা অসম্পূর্ণ।' });
              continue;
            }
            const gHint = cat === 'কার্নেল' ? 'কার্নেল' : undefined;
            const totalReq = validRows.reduce((s, r) => s + (Number(r.allocationQty) || 0), 0);
            const rem = meta?.requiresDC
              ? computeWorkingDcRemaining(cat, sourceMemo)
              : computeWorkingMinRemaining(cat, sourceMemo);
            if (totalReq > rem + qtyToleranceByGrain(gHint)) {
              failed.push({
                id: sub.id,
                title: sub.summaryTitle,
                error: `অবশিষ্ট বরাদ্দ (${formatBnQty(rem, gHint)} মে.টন) এর চেয়ে বেশি।`,
              });
              continue;
            }
            const rate = working.rates.find((r) => r.category === cat);
            let scannedId: string | undefined;
            if (sub.scannedPages && sub.scannedPages.length > 0) {
              scannedId = uid('ltr');
              pendingScannedLetters.push({
                id: scannedId,
                stage: 'ucf',
                category: cat,
                memoNo: unoMemo || sourceMemo,
                memoDate: unoDate,
                pages: sub.scannedPages,
              });
            }
            const created: DealerSuballocation[] = validRows.map((r) => {
              const q = roundByGrain(Number(r.allocationQty) || 0, gHint);
              return {
                id: uid('ds'),
                category: cat,
                sourceMemo,
                unoMemo: unoMemo || sourceMemo,
                unoDate,
                dealerName: String(r.dealerName || r.recipientName || '').trim(),
                unionName: String(r.unionName || '').trim(),
                salesCenter: String(r.salesCenter || '').trim(),
                cardCount: Math.round(Number(r.cardCount) || 0),
                unusedCards: 0,
                allocationQty: q,
                totalAmount: rate && rate.unitPrice > 0 ? round2(q * rate.unitPrice) : 0,
                taxAmount: rate && rate.taxRate > 0 ? round2(q * rate.taxRate) : 0,
                comment: String(p.comment || '').trim() || undefined,
                ...(scannedId ? { scannedLetterId: scannedId } : {}),
                createdAt: nowIso,
              };
            });
            working.dealerSuballocations = [...created, ...working.dealerSuballocations];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'challan') {
            const cat = (String(p.category || sub.category || 'খাদ্য বান্ধব') as AllocationCategory);
            const challanNo = String(p.challanNo || sub.memoNo || '').trim();
            const challanDate = String(p.challanDate || sub.entryDate || todayIsoDate()).trim();
            const challanType =
              p.challanType === 'আয়কর চালান' ? 'আয়কর চালান' : 'মূল চালান';
            const dealerName = String(p.dealerName || '').trim();
            const amt = round2(Number(p.depositedAmount || p.recordedAmount) || 0);
            const normNo = normChallanNo(challanNo);
            if (!normNo || !dealerName || amt <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'চালান নং, ডিলার বা টাকার পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            if (
              working.challans.some(
                (c) => c.challanType === challanType && normChallanNo(c.challanNo) === normNo
              )
            ) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: `চালান নং ${toBnDigits(challanNo)} আগেই ব্যবহৃত হয়েছে।` });
              continue;
            }
            const chRow: ChallanRecord = {
              id: uid('chln'),
              challanNo,
              challanDate,
              category: cat,
              dealerName,
              challanType,
              bankName: String(p.bankName || 'সোনালী ব্যাংক').trim(),
              allocationQty: round3(Number(p.allocationQty) || 0),
              recordedAmount: amt,
              depositedAmount: amt,
              note: String(p.note || '').trim() || undefined,
              createdAt: nowIso,
            };
            working = reconcileChallansAndDOs({
              ...working,
              challans: [chRow, ...working.challans],
            });
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'do') {
            const cat = (String(p.category || sub.category || 'খাদ্য বান্ধব') as AllocationCategory);
            const doNo = String(p.doNo || sub.memoNo || '').trim();
            const issueDate = String(p.issueDate || sub.entryDate || todayIsoDate()).trim();
            const recipientName = String(p.recipientName || '').trim();
            const q = Number(p.allocationQty) || 0;
            const dKey = normDoNo(doNo);
            if (!dKey || !recipientName || q <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'ডিও নম্বর, প্রাপক বা পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            if (working.doIssues.some((d) => normDoNo(d.doNo) === dKey)) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: `ডিও নং ${toBnDigits(doNo)} আগেই ইস্যু হয়েছে।` });
              continue;
            }
            const matchedMin = working.ministryAllocations.find(
              (m) => m.category === cat && (!p.ministryMemo || memosLikelyMatch(m.memoNo, String(p.ministryMemo)))
            );
            const gHint = isKernelGrainOrCategory(cat) || isKernelGrainOrCategory(matchedMin?.grain) ? 'কার্নেল' : matchedMin?.grain;
            const doRow: DOIssue = {
              id: uid('do'),
              doNo,
              issueDate,
              lsdName: String(p.lsdName || '').trim() || resolveDefaultLsdForGrain(matchedMin?.grain, cat),
              category: cat,
              grain: (String(p.grain || matchedMin?.grain || '') as DOIssue['grain']) || undefined,
              unionName: String(p.unionName || '').trim(),
              recipientName,
              salesCenter: String(p.salesCenter || '').trim() || undefined,
              allocationQty: roundByGrain(q, gHint),
              ministryMemo: String(p.ministryMemo || matchedMin?.memoNo || '').trim(),
              dcMemo: '',
              unoMemo: String(p.unoMemo || '').trim(),
              challanNo: String(p.challanNo || '').trim() || undefined,
              challanAmount: Number(p.challanAmount) > 0 ? round2(Number(p.challanAmount)) : undefined,
              comment: String(p.comment || '').trim() || undefined,
              createdAt: nowIso,
            };
            working = reconcileChallansAndDOs({
              ...working,
              doIssues: [doRow, ...working.doIssues],
            });
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'lsd_khamar') {
            const khamarNo = String(p.khamarNo || sub.memoNo || '').trim();
            const commodity = (String(p.commodity || 'চাল') as LsdCommodity);
            const receiptDate = String(p.receiptDate || sub.entryDate || todayIsoDate()).trim();
            const initialQty = round3(Math.max(0, Number(p.initialQty) || 0));
            const initialBags = Math.max(0, Math.round(Number(p.initialBags) || 0));
            if (!khamarNo || initialQty <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'খামাল নং বা পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            const parsed = parseKhamalSerialAndCard({ khamarNo });
            if (parsed.serial !== null && parsed.serial > 0) {
              const yr = extractReceiptYear(receiptDate);
              const dupSerial = (working.lsdKhamars || []).some(
                (k) =>
                  k.commodity === commodity &&
                  extractReceiptYear(k.receiptDate) === yr &&
                  parseKhamalSerialAndCard(k).serial === parsed.serial
              );
              if (dupSerial) {
                failed.push({
                  id: sub.id,
                  title: sub.summaryTitle,
                  error: `${toBnDigits(yr)} সালে ${commodity}-এর সিরিয়াল নং ${toBnDigits(parsed.serial)} আগেই আছে।`,
                });
                continue;
              }
            }
            const sec = (working.lsdReceiptSectors || []).find((s) => s.id === p.sectorId);
            const khRow: LsdKhamar = {
              id: uid('khm'),
              commodity,
              sectorId: String(sec?.id || p.sectorId || ''),
              sectorName: String(sec?.name || p.sectorName || 'ভি ইনভয়েস'),
              reportGroupLabel: sec?.reportGroupLabel,
              godownNo: String(p.godownNo || '০১').trim() || '০১',
              khamarNo,
              khamalCode: parsed.code || undefined,
              khamalSerial: parsed.serial ?? undefined,
              khamalCardNo: parsed.cardNo || undefined,
              receiptDate,
              bagType: p.bagType === '৩০ কেজি' ? '৩০ কেজি' : '৫০ কেজি',
              initialBags,
              initialQty,
              shortfallQty: 0,
              comment: String(p.comment || '').trim() || undefined,
              createdAt: nowIso,
            };
            working.lsdKhamars = [...(working.lsdKhamars || []), khRow];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'lsd_delivery') {
            const khamarId = String(p.khamarId || '').trim();
            const reqQty = round3(Math.max(0, Number(p.totalRequestedQty) || 0));
            const delType =
              p.deliveryType === 'v-invoice' || p.deliveryType === 'crushing'
                ? p.deliveryType
                : 'do';
            const doNo = String(p.doNo || p.vInvoiceNo || sub.memoNo || '').trim();
            const balances = computeKhamarBalances(working.lsdKhamars || [], working.lsdDeliveries || []);
            const bal = balances.find((b) => b.khamar.id === khamarId);
            if (!bal || reqQty <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'খামাল পাওয়া যায়নি বা পরিমাণ ০।' });
              continue;
            }
            if (reqQty > bal.verifiedQty + 0.0005) {
              failed.push({
                id: sub.id,
                title: sub.summaryTitle,
                error: `খামাল ${toBnDigits(bal.khamar.khamarNo)}-এ পর্যাপ্ত মজুদ (${formatBnQty(bal.verifiedQty)} মে.টন) নেই।`,
              });
              continue;
            }
            const estBags =
              bal.khamar.initialQty > 0
                ? Math.min(
                    bal.verifiedBags,
                    Math.max(1, Math.round((reqQty / bal.khamar.initialQty) * bal.khamar.initialBags))
                  )
                : Math.min(bal.verifiedBags, Math.round(reqQty * 20));
            const matchedDo =
              delType === 'do' && doNo
                ? working.doIssues.find((d) => normDoNo(d.doNo) === normDoNo(doNo))
                : undefined;
            const newDel: LsdDeliveryItem = {
              id: uid('ldel'),
              deliveryType: delType,
              deliveryDate: String(p.deliveryDate || sub.entryDate || todayIsoDate()),
              doId: matchedDo?.id || '',
              doNo: doNo || 'বিতরণ',
              ...(delType === 'v-invoice' ? { vInvoiceNo: doNo, destinationCenter: String(p.recipientName || '') } : {}),
              ...(delType === 'crushing' ? { millName: String(p.recipientName || '') } : {}),
              category: (delType === 'v-invoice'
                ? 'অন্য কেন্দ্রে প্রেরণ'
                : delType === 'crushing'
                  ? 'ধান ক্রাশিং'
                  : String(p.category || matchedDo?.category || 'খাদ্য বান্ধব')) as LsdDeliveryItem['category'],
              commodity: bal.khamar.commodity,
              recipientName: String(p.recipientName || matchedDo?.recipientName || 'প্রাপক'),
              totalRequestedQty: reqQty,
              khamarAllocations: [
                {
                  khamarId: bal.khamar.id,
                  khamarNo: bal.khamar.khamarNo,
                  godownNo: bal.khamar.godownNo,
                  bags: estBags,
                  qty: reqQty,
                },
              ],
              note: String(p.note || '').trim() || undefined,
              createdAt: nowIso,
            };
            working.lsdDeliveries = [...(working.lsdDeliveries || []), newDel];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'lsd_empty_bag') {
            const bags = Math.max(0, Math.round(Number(p.bags) || 0));
            if (bags <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'বস্তার সংখ্যা ০-এর বেশি হতে হবে।' });
              continue;
            }
            const eb: LsdEmptyBagEntry = {
              id: uid('ebg'),
              godownNo: String(p.godownNo || '০১').trim() || '০১',
              bagType: p.bagType === '৩০ কেজি' ? '৩০ কেজি' : '৫০ কেজি',
              entryDate: String(p.entryDate || sub.entryDate || todayIsoDate()),
              direction: p.direction === 'বিতরণ' ? 'বিতরণ' : 'প্রাপ্তি',
              bags,
              sourceOrNote: String(p.sourceOrNote || '').trim() || undefined,
              createdAt: nowIso,
            };
            working.lsdEmptyBags = [...(working.lsdEmptyBags || []), eb];
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'lsd_shortfall') {
            const khamarId = String(p.khamarId || '').trim();
            const sfQty = round3(Math.max(0, Number(p.shortfallQty) || 0));
            const res = applyKhamarShortfallWithCascade(
              working.lsdKhamars || [],
              working.lsdDeliveries || [],
              khamarId,
              sfQty,
              String(p.shortfallDate || sub.entryDate || todayIsoDate()),
              String(p.shortfallNote || 'গুদাম ঘাটতি')
            );
            if (!res.ok) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: res.error || 'ঘাটতি সমন্বয় করা যায়নি।' });
              continue;
            }
            working.lsdKhamars = res.khamars;
            working.lsdDeliveries = res.deliveries;
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'acc_allot') {
            const acc = ensureAccountsData(working.accounts, working.officer);
            const cleanFy = toLongAccountsFy(String(p.fy || sub.fy || ''), acc.settings.fy);
            const cleanCode = bnToEnDigits(String(p.code || '')).trim();
            const allotAmt = k2(accNum(p.allot));
            const allotNo = String(p.allotNo || sub.memoNo || '').trim();
            if (!cleanCode || !allotNo || allotAmt <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'কোড, মঞ্জুরি নং বা বরাদ্দ টাকা অসম্পূর্ণ।' });
              continue;
            }
            const newRow: AccountsReg1Row = {
              id: uid('reg1'),
              fy: cleanFy,
              code: cleanCode,
              date: normalizeAccountsDateStr(String(p.date || formatBnDate(sub.entryDate || todayIsoDate()))),
              allotNo,
              allot: allotAmt,
              billNo: '',
              billAmt: 0,
              sig: '',
            };
            const targetRows = sortReg1RowsFifo([
              ...acc.reg1.filter(
                (r) =>
                  bnToEnDigits(r.fy).trim() === cleanFy &&
                  bnToEnDigits(r.code).trim() === cleanCode
              ),
              newRow,
            ]);
            const otherRows = acc.reg1.filter(
              (r) =>
                !(
                  bnToEnDigits(r.fy).trim() === cleanFy &&
                  bnToEnDigits(r.code).trim() === cleanCode
                )
            );
            working.accounts = {
              ...acc,
              reg1: [...otherRows, ...targetRows],
            };
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'acc_bill') {
            const acc = ensureAccountsData(working.accounts, working.officer);
            const cleanFy = toLongAccountsFy(String(p.fy || sub.fy || ''), acc.settings.fy);
            const cleanCode = bnToEnDigits(String(p.code || '')).trim();
            const rawItems = Array.isArray(p.items) ? (p.items as Array<{ desc?: string; amt?: number; qty?: number; unit?: string }>) : [];
            const cleanItems = rawItems
              .map((it) => {
                const rawQty = Number(it.qty);
                const qty = Number.isFinite(rawQty) && rawQty > 0 ? k2(rawQty) : undefined;
                const unit = typeof it.unit === 'string' ? it.unit.trim() : '';
                return {
                  desc: String(it.desc || 'বিল বাবদ'),
                  amt: k2(accNum(it.amt)),
                  ...(qty !== undefined ? { qty } : {}),
                  ...(unit ? { unit } : {}),
                };
              })
              .filter((it) => it.amt > 0);
            if (!cleanCode || cleanItems.length === 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'কোড বা বিলের পরিমাণ অসম্পূর্ণ।' });
              continue;
            }
            const deds: AccountsBill['deds'] = [];
            const vatAmt = k2(accNum(p.vat));
            const taxAmt = k2(accNum(p.tax));
            if (taxAmt > 0) deds.push({ code: '1111101', name: 'ব্যক্তি কর্তৃক দেয় আয়কর', amt: taxAmt, manual: true });
            if (vatAmt > 0) deds.push({ code: '1141101', name: 'দেশজ পণ্য ও সেবার ওপর মূসক', amt: vatAmt, manual: true });
            const billId = uid('abill');
            const vDate = normalizeAccountsDateStr(String(p.voucherDate || formatBnDate(sub.entryDate || todayIsoDate())));
            const voucherNo = String(p.voucher || sub.memoNo || '').trim();
            const newBill: AccountsBill = {
              id: billId,
              fy: cleanFy,
              code: cleanCode,
              title: String(p.title || 'দাপ্তরিক ব্যয় বিল').trim(),
              token: '',
              tokenDate: '',
              voucher: voucherNo,
              voucherDate: vDate,
              tin: String(p.tin || '').trim(),
              bin: String(p.bin || '').trim(),
              payee: String(p.payee || '').trim(),
              reward: '',
              prev: 0,
              extra: 0,
              extraRef: '',
              reduce: 0,
              reduceRef: '',
              purta: 0,
              items: cleanItems,
              deds,
              billKind: 'tr21',
              withdrawn: false,
              withdrawDate: '',
              withdrawMonth: '',
              createdAt: nowIso,
            };
            const billEntries = extractBillCodeAmounts(newBill);
            const billLabel = `${voucherNo || newBill.title}${vDate ? ` তাং-${vDate}` : ''}`;
            const regRowsToAdd: AccountsReg1Row[] = billEntries.map((be) => ({
              id: uid('reg1'),
              fy: cleanFy,
              code: be.code,
              date: vDate,
              allotNo: '',
              allot: 0,
              billNo: billLabel,
              billAmt: be.amt,
              sig: '',
              billId,
            }));
            const mergedReg1 = [...acc.reg1, ...regRowsToAdd];
            const regForCode = sortReg1RowsFifo(
              mergedReg1.filter(
                (r) => bnToEnDigits(r.fy).trim() === cleanFy && bnToEnDigits(r.code).trim() === cleanCode
              )
            );
            const regOthers = mergedReg1.filter(
              (r) => !(bnToEnDigits(r.fy).trim() === cleanFy && bnToEnDigits(r.code).trim() === cleanCode)
            );
            working.accounts = {
              ...acc,
              bills: [...acc.bills, newBill],
              reg1: [...regOthers, ...regForCode],
            };
            appliedIds.push(sub.id);
          } else if (sub.entryKind === 'acc_salary') {
            const acc = ensureAccountsData(working.accounts, working.officer);
            const cleanFy = toLongAccountsFy(String(p.fy || sub.fy || ''), acc.settings.fy);
            const cleanCode = bnToEnDigits(String(p.code || '3111101')).trim() || '3111101';
            const empName = String(p.employeeName || '').trim();
            const salAmt = k2(accNum(p.grossAmount));
            if (!empName || salAmt <= 0) {
              failed.push({ id: sub.id, title: sub.summaryTitle, error: 'কর্মচারীর নাম বা বেতন অঙ্ক অসম্পূর্ণ।' });
              continue;
            }
            const salMonth = String(p.salaryMonth || '').trim() || 'মাসিক';
            const eDate = normalizeAccountsDateStr(String(p.entryDate || formatBnDate(sub.entryDate || todayIsoDate())));
            const secName = acc.sectors.find((s) => s.code === cleanCode)?.name || 'বেতন-ভাতা';
            const billId = uid('abill');
            const newSalBill: AccountsBill = {
              id: billId,
              fy: cleanFy,
              code: cleanCode,
              title: `${salMonth} মাসের বেতন বিল — ${empName}`,
              token: '',
              tokenDate: '',
              voucher: '',
              voucherDate: eDate,
              tin: '',
              bin: '',
              payee: empName,
              reward: '',
              prev: 0,
              extra: 0,
              extraRef: '',
              reduce: 0,
              reduceRef: '',
              purta: 0,
              items: [{ desc: `${secName} (${cleanCode})`, amt: salAmt }],
              deds: [],
              billKind: 'salary',
              salaryMonth: salMonth,
              salaryBreakdown: [{ code: cleanCode, name: secName, amt: salAmt }],
              salaryEmployeeNames: [empName],
              salaryEmployeeEntries: [
                {
                  name: empName,
                  gross: salAmt,
                  ded: 0,
                  stamp: 0,
                  net: salAmt,
                  items: [{ code: cleanCode, name: secName, amt: salAmt }],
                },
              ],
              withdrawn: false,
              withdrawDate: '',
              withdrawMonth: '',
              entriesLocked: true,
              createdAt: nowIso,
            };
            const salRegRow: AccountsReg1Row = {
              id: uid('reg1'),
              fy: cleanFy,
              code: cleanCode,
              date: eDate,
              allotNo: '',
              allot: 0,
              billNo: `বেতন বিল (${salMonth}) — ${empName}`,
              billAmt: salAmt,
              sig: '',
              billId,
            };
            const mergedReg1 = [...acc.reg1, salRegRow];
            const regForCode = sortReg1RowsFifo(
              mergedReg1.filter(
                (r) => bnToEnDigits(r.fy).trim() === cleanFy && bnToEnDigits(r.code).trim() === cleanCode
              )
            );
            const regOthers = mergedReg1.filter(
              (r) => !(bnToEnDigits(r.fy).trim() === cleanFy && bnToEnDigits(r.code).trim() === cleanCode)
            );
            working.accounts = {
              ...acc,
              bills: [...acc.bills, newSalBill],
              reg1: [...regOthers, ...regForCode],
            };
            appliedIds.push(sub.id);
          }
        } catch (err) {
          failed.push({
            id: sub.id,
            title: sub.summaryTitle,
            error: err instanceof Error ? err.message : 'এন্ট্রি প্রয়োগ ব্যর্থ।',
          });
        }
      }

      if (appliedIds.length > 0) {
        savePendingPushFlag(true);
        setHasPendingSheetSync(true);
        setDb(() => working);
        for (const ltr of pendingScannedLetters) {
          void saveScannedLetter(ltr);
        }
      }

      return {
        ok: appliedIds.length > 0,
        appliedIds,
        failed,
        message:
          appliedIds.length > 0
            ? `${toBnDigits(appliedIds.length)}টি এন্ট্রি অনুমোদিত হয়ে মূল ডেটাবেজ ও রেজিস্টারে যুক্ত হয়েছে।`
            : 'কোনো এন্ট্রি অনুমোদন করা যায়নি।',
      };
    },
    [setDb]
  );

  const unusedDoList = useMemo(() => getUnusedDoNumbers(db), [db]);

  return {
    db,
    sheetsConfig,
    setSheetsConfig,
    googleUser,
    hasGoogleToken: Boolean(googleAccessToken),
    isGoogleSigningIn,
    googleAuthError,
    isSyncingSheets,
    hasPendingSheetSync,
    sheetSyncState,
    snapshots,
    pendingWriteConfirmRequest: writeConfirmState?.request || null,
    confirmPendingSheetWrite,
    cancelPendingSheetWrite,
    driveFiles,
    unusedDoList,
    applyApprovedSubmissionsBatch,
    getMinistryUsage,
    getDCUsage,
    addMinistryAllocation,
    updateMinistryAllocation,
    deleteMinistryAllocation,
    addDCAllocation,
    updateDCAllocation,
    deleteDCAllocation,
    addProjectsToDC,
    updateProject,
    deleteProject,
    transferProject,
    saveDealerSuballocationBatch,
    updateDealerSuballocation,
    deleteDealerSuballocation,
    saveUNOSuballocationBatch,
    updateUNOSuballocation,
    deleteUNOSuballocation,
    saveDOBook,
    updateDOBook,
    deleteDOBook,
    saveChallan,
    deleteChallan,
    relinkChallan,
    verifyChallanForRecipient,
    issueDOBatch,
    updateDOIssue,
    deleteDOIssue,
    saveFoodDealer,
    deleteFoodDealer,
    saveOMSDealer,
    deleteOMSDealer,
    updateDealerTcbCards,
    saveChairman,
    deleteChairman,
    saveFireService,
    deleteFireService,
    saveMiller,
    deleteMiller,
    saveRate,
    deleteRate,
    updateOfficerProfile,
    updateReportTemplate,
    resetReportTemplate,
    saveReportMemo,
    saveLetterTemplate,
    deleteLetterTemplate,
    resetDefaultLetterTemplates,
    saveGeneratedLetter,
    deleteGeneratedLetter,
    saveOfficialArchive,
    updateOfficialArchiveIntentional,
    deleteOfficialArchive,
    saveAllocOrderForm,
    saveLsdReceiptSector,
    deleteLsdReceiptSector,
    saveLsdKhamarsBatch,
    updateLsdKhamar,
    deleteLsdKhamar,
    adjustLsdKhamarShortfall,
    recordLsdDelivery,
    recordLsdKhamalDirectDelivery,
    recordLsdVInvoiceTransfer,
    recordLsdPaddyCrushing,
    updateLsdDelivery,
    revertLsdDeliveryToPending,
    deleteLsdDelivery,
    saveLsdEmptyBagsBatch,
    updateLsdEmptyBag,
    deleteLsdEmptyBag,
    updateLsdSettings,
    saveAccountTransaction,
    deleteAccountTransaction,
    saveAccountBudgetHead,
    deleteAccountBudgetHead,
    updateAccountsSettings,
    saveAccountsProcRatesForFy,
    addAccountsSector,
    deleteAccountsSector,
    saveAccountsTaxRates,
    saveAccountsReg1Rows,
    saveAccountsBill,
    deleteAccountsBill,
    saveAccountsSalaryRows,
    saveAccountsPayMasterEntry,
    deleteAccountsPayMasterEntry,
    saveAccountsKhaEntries,
    saveAccountsMexpMonth,
    saveAccountsNotesPrefix,
    scanOldAccountsDriveSheets,
    importOldAccountsSpreadsheet,
    handleGoogleSignIn,
    handleGoogleSignOut,
    cancelGoogleSignIn,
    importAllFromSourceSheet,
    syncFromGoogleSheet,
    autoDetectAndSyncDriveSheets,
    createAndLinkMainSheet,
    pushToGoogleSheet,
    requestPushToGoogleSheet,
    exportBackupJson,
    importBackupJson,
    recoverAndCleanChallans,
    recoverChallansFromSnapshot,
    restoreFullSnapshot,
    clearAllLocalData,
  };
}
