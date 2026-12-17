import {
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_LSD_SETTINGS,
  DEFAULT_OFFICER_PROFILE,
  REPORT_TEMPLATE_CATALOG,
  createDefaultTemplate,
  type AllocationDatabase,
  type ChairmanEntry,
  type DCAllocation,
  type DOIssue,
  type DealerSuballocation,
  type FireServiceEntry,
  type FoodDealer,
  type LsdKhamar,
  type MillerEntry,
  type MinistryAllocation,
  type OMSDealer,
  type OfficerProfileSettings,
  type ProjectEntry,
  type ReportTemplateConfig,
  type ReportTemplateId,
  type UNOSuballocation,
} from '../types/allocation';
import type { SharedMasterReferenceBundle } from '../types/collab';
import { DEFAULT_ALLOCATION_APPS_SCRIPT_URL, SOURCE_DATA_SPREADSHEET_ID } from '../types/grain';
import { createEmptyAllocationDatabase } from '../shared/allocSampleData';
import { ensureAccountsData } from '../shared/accountsEngine';
import {
  deduplicateChallanRecords,
  fetchAllocationFromAppsScript,
  fetchAllocationFromPublicSheet,
  fetchExternalChallansFromSheet,
  mergeAllocationDatabasesPreserveLocal,
  reconcileChallansAndDOs,
  sortChallansCleanly,
} from '../shared/allocSheetsSync';
import { importAccountsFromExternalGoogleSheet } from '../shared/accountsSheetsSync';
import { extractSpreadsheetId } from '../shared/googleSheetsSync';
import { toBnDigits } from '../shared/bnUtils';

export function buildUnsignedOfficerProfile(
  baseOfficer?: Partial<OfficerProfileSettings>,
  masterRef?: SharedMasterReferenceBundle | null
): OfficerProfileSettings {
  return {
    ...DEFAULT_OFFICER_PROFILE,
    ...(baseOfficer || {}),
    ...(masterRef?.officerDisplay || {}),
    ...(masterRef?.officeLine1 ? { officeLine1: masterRef.officeLine1 } : {}),
    ...(masterRef?.officePlace
      ? { officeLine2: masterRef.officePlace, officerPlace: masterRef.officePlace }
      : {}),
    ...(masterRef?.unions?.length ? { unions: masterRef.unions } : {}),
    ...(masterRef?.lsdNames?.length ? { lsdNames: masterRef.lsdNames } : {}),
    ...(masterRef?.defaultFiscalYear
      ? { defaultFiscalYear: masterRef.defaultFiscalYear }
      : {}),
    ...(masterRef?.customFiscalYears?.length
      ? { customFiscalYears: masterRef.customFiscalYears }
      : {}),
    // Strict Entry App rule: NEVER attach digital signature image or admin lock PIN
    signatureImageUrl: '',
    lockPin: '',
  };
}

export function buildUnsignedTemplatesMap(
  officer: OfficerProfileSettings,
  existing?: Partial<Record<ReportTemplateId, ReportTemplateConfig>>,
  masterTemplates?: Partial<Record<ReportTemplateId, ReportTemplateConfig>>
): Record<ReportTemplateId, ReportTemplateConfig> {
  const out = {} as Record<ReportTemplateId, ReportTemplateConfig>;
  for (const item of REPORT_TEMPLATE_CATALOG) {
    const defTpl = createDefaultTemplate(item, officer);
    const merged = {
      ...defTpl,
      ...(existing?.[item.id] || {}),
      ...(masterTemplates?.[item.id] || {}),
    };
    out[item.id] = {
      ...merged,
      showSignature: false,
      showCopySignature: false,
    };
  }
  return out;
}

export function buildUnsignedEntryDatabase(opts: {
  masterRef?: SharedMasterReferenceBundle | null;
  sheetDb?: AllocationDatabase | null;
}): AllocationDatabase {
  const empty = createEmptyAllocationDatabase();
  const base = opts.sheetDb ? { ...empty, ...opts.sheetDb } : empty;
  const m = opts.masterRef || null;
  const fallbackTs = m?.updatedAt || new Date().toISOString();

  const officer = buildUnsignedOfficerProfile(base.officer, m);
  const templates = buildUnsignedTemplatesMap(officer, base.templates, m?.templates);

  const lsdSettings = {
    ...DEFAULT_LSD_SETTINGS,
    ...(base.lsdSettings || {}),
    ...(m?.lsdSettings || {}),
  };

  const lsdReceiptSectors =
    m?.lsdReceiptSectors && m.lsdReceiptSectors.length > 0
      ? m.lsdReceiptSectors
      : base.lsdReceiptSectors?.length
        ? base.lsdReceiptSectors
        : [...DEFAULT_LSD_RECEIPT_SECTORS];

  const baseAccounts = ensureAccountsData(base.accounts, officer);
  const masterAccounts = m?.accounts ? ensureAccountsData(m.accounts, officer) : null;
  const accounts = ensureAccountsData(
    {
      ...(masterAccounts || baseAccounts),
      reg1: baseAccounts.reg1.length > 0 ? baseAccounts.reg1 : masterAccounts?.reg1 || [],
      bills: baseAccounts.bills.length > 0 ? baseAccounts.bills : masterAccounts?.bills || [],
      mexp:
        (baseAccounts.mexp || []).length > 0
          ? baseAccounts.mexp
          : masterAccounts?.mexp || [],
      salary:
        baseAccounts.salary.length > 0 ? baseAccounts.salary : masterAccounts?.salary || [],
      kha: baseAccounts.kha.length > 0 ? baseAccounts.kha : masterAccounts?.kha || [],
      notes:
        (baseAccounts.notes || []).length > 0
          ? baseAccounts.notes
          : masterAccounts?.notes || [],
      sectors:
        m?.accountsSectors && m.accountsSectors.length > 0
          ? m.accountsSectors
          : masterAccounts?.sectors?.length
            ? masterAccounts.sectors
            : baseAccounts.sectors,
      taxRates:
        m?.accountsTaxRates && Object.keys(m.accountsTaxRates).length > 0
          ? { ...(masterAccounts?.taxRates || baseAccounts.taxRates), ...m.accountsTaxRates }
          : masterAccounts?.taxRates || baseAccounts.taxRates,
      payMaster:
        baseAccounts.payMaster.length > 0
          ? baseAccounts.payMaster
          : m?.accountsPayMaster && m.accountsPayMaster.length > 0
            ? m.accountsPayMaster
            : masterAccounts?.payMaster || [],
      settings: {
        ...(masterAccounts?.settings || baseAccounts.settings),
        office: officer.officeLine1 || masterAccounts?.settings?.office || baseAccounts.settings.office,
        fy: m?.accountsFy || officer.defaultFiscalYear || baseAccounts.settings.fy,
      },
    },
    officer
  );

  const masterMinistry: MinistryAllocation[] = (m?.ministryAllocations || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterDc: DCAllocation[] = (m?.dcAllocations || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterUno: UNOSuballocation[] = (m?.unoSuballocations || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterDealerSub: DealerSuballocation[] = (m?.dealerSuballocations || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterDoIssues: DOIssue[] = (m?.doIssues || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterFoodDealers: FoodDealer[] = (m?.foodDealers || []).map((x) => ({
    id: x.id,
    unionName: x.unionName,
    dealerName: x.dealerName,
    fatherName: '',
    nid: '',
    mobile: '',
    salesCenter: x.salesCenter,
    cardCount: x.cardCount,
    tcbCardCount: x.tcbCardCount,
    totalQty: 0,
    poNo: '',
    poDate: '',
    bankName: '',
    amount: 0,
    supervisorName: '',
    supervisorDesignation: '',
    supervisorMobile: '',
  }));
  const masterOmsDealers: OMSDealer[] = (m?.omsDealers || []).map((x) => ({
    id: x.id,
    areaType: x.areaType,
    unionName: x.unionName,
    municipality: x.municipality,
    dealerName: x.dealerName,
    fatherName: '',
    nid: '',
    mobile: '',
    salesCenter: x.salesCenter,
    cardCount: x.cardCount,
    tcbCardCount: x.tcbCardCount,
    poNo: '',
    poDate: '',
    bankName: '',
    amount: 0,
    supervisorName: '',
    supervisorDesignation: '',
    supervisorMobile: '',
  }));
  const masterProjects: ProjectEntry[] = (m?.projects || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));
  const masterChairmen: ChairmanEntry[] = (m?.chairmen || []).map((x) => ({
    ...x,
    supervisorName: '',
    supervisorMobile: '',
  }));
  const masterFireServices: FireServiceEntry[] = (m?.fireServices || []).map((x) => ({
    ...x,
    memoNo: '',
    memoDate: '',
  }));
  const masterMillers: MillerEntry[] = (m?.millers || []).map((x) => ({
    ...x,
    mobile: '',
    address: '',
  }));
  const masterLsdKhamars: LsdKhamar[] = (m?.lsdKhamars || []).map((x) => ({
    ...x,
    createdAt: fallbackTs,
  }));

  const mergedDb: AllocationDatabase = {
    ...base,
    officer,
    templates,
    reportMemos: {
      ...(m?.reportMemos || {}),
      ...(base.reportMemos || {}),
    },
    allocOrderForms: {
      ...(m?.allocOrderForms || {}),
      ...(base.allocOrderForms || {}),
    },
    ministryAllocations:
      base.ministryAllocations.length > 0 ? base.ministryAllocations : masterMinistry,
    dcAllocations:
      base.dcAllocations.length > 0 ? base.dcAllocations : masterDc,
    unoSuballocations:
      base.unoSuballocations.length > 0 ? base.unoSuballocations : masterUno,
    dealerSuballocations:
      base.dealerSuballocations.length > 0 ? base.dealerSuballocations : masterDealerSub,
    doBooks: base.doBooks.length > 0 ? base.doBooks : m?.doBooks || [],
    doIssues: base.doIssues.length > 0 ? base.doIssues : masterDoIssues,
    challans: base.challans.length > 0 ? base.challans : m?.challans || [],
    foodDealers: base.foodDealers.length > 0 ? base.foodDealers : masterFoodDealers,
    omsDealers: base.omsDealers.length > 0 ? base.omsDealers : masterOmsDealers,
    projects: base.projects.length > 0 ? base.projects : masterProjects,
    chairmen: base.chairmen.length > 0 ? base.chairmen : masterChairmen,
    fireServices: base.fireServices.length > 0 ? base.fireServices : masterFireServices,
    millers: base.millers.length > 0 ? base.millers : masterMillers,
    rates: base.rates.length > 0 ? base.rates : m?.rates || [],
    lsdSettings,
    lsdReceiptSectors,
    lsdKhamars:
      (base.lsdKhamars || []).length > 0 ? base.lsdKhamars || [] : masterLsdKhamars,
    lsdDeliveries:
      (base.lsdDeliveries || []).length > 0
        ? base.lsdDeliveries || []
        : m?.lsdDeliveries || [],
    lsdEmptyBags:
      (base.lsdEmptyBags || []).length > 0
        ? base.lsdEmptyBags || []
        : m?.lsdEmptyBags || [],
    accounts,
  };

  return enforceStrictUnsignedDb(reconcileChallansAndDOs(mergedDb));
}

export function enforceStrictUnsignedDb(db: AllocationDatabase): AllocationDatabase {
  const officer: OfficerProfileSettings = {
    ...db.officer,
    signatureImageUrl: '',
  };
  const templates = buildUnsignedTemplatesMap(officer, db.templates);
  return {
    ...db,
    officer,
    templates,
  };
}

export async function hydrateEntryReportDatabaseFromSheet(params: {
  currentDb: AllocationDatabase;
  masterRef?: SharedMasterReferenceBundle | null;
  rawSpreadsheetIdOrUrl?: string;
  appsScriptUrl?: string;
}): Promise<{
  db: AllocationDatabase;
  title: string;
  countsSummary: string;
}> {
  const spreadsheetId = extractSpreadsheetId(
    params.rawSpreadsheetIdOrUrl || SOURCE_DATA_SPREADSHEET_ID
  );
  if (!spreadsheetId) {
    throw new Error('বৈধ Google Sheet ID বা লিংক দিন।');
  }
  const gasUrl = (params.appsScriptUrl || DEFAULT_ALLOCATION_APPS_SCRIPT_URL).trim();

  let workingDb = params.currentDb;
  let title = spreadsheetId;
  let importedAny = false;
  let primaryErr: unknown = null;

  try {
    let allocRes: {
      db: AllocationDatabase;
      title: string;
      matchedTabNames: string[];
    };
    try {
      allocRes = await fetchAllocationFromPublicSheet(spreadsheetId, workingDb);
    } catch (pubErr) {
      if (gasUrl) {
        allocRes = await fetchAllocationFromAppsScript(gasUrl, spreadsheetId, workingDb);
      } else {
        throw pubErr;
      }
    }
    if (allocRes.title) title = allocRes.title;
    const nonSettings = (allocRes.matchedTabNames || []).filter(
      (n) => n.trim().toLowerCase() !== 'settings'
    );
    if (nonSettings.length > 0) {
      workingDb = mergeAllocationDatabasesPreserveLocal(workingDb, allocRes.db, {
        preferLocal: false,
      }).merged;
      importedAny = true;
    }
  } catch (err) {
    primaryErr = err;
  }

  try {
    const extChallan = await fetchExternalChallansFromSheet(spreadsheetId, null, gasUrl);
    if (extChallan.title && title === spreadsheetId) title = extChallan.title;
    if (extChallan.challans.length > 0) {
      workingDb = {
        ...workingDb,
        challans: sortChallansCleanly(
          deduplicateChallanRecords([...workingDb.challans, ...extChallan.challans])
        ),
      };
      importedAny = true;
    }
  } catch (err) {
    if (!primaryErr) primaryErr = err;
  }

  try {
    const accRes = await importAccountsFromExternalGoogleSheet({
      rawSpreadsheetIdOrUrl: spreadsheetId,
      appsScriptUrl: gasUrl,
      currentAccounts: ensureAccountsData(workingDb.accounts, workingDb.officer),
      officer: workingDb.officer,
    });
    if (accRes.title && title === spreadsheetId) title = accRes.title;
    if (accRes.matchedTabNames.length > 0) {
      workingDb = {
        ...workingDb,
        accounts: accRes.accounts,
      };
      importedAny = true;
    }
  } catch (err) {
    if (!primaryErr) primaryErr = err;
  }

  if (!importedAny) {
    throw primaryErr instanceof Error
      ? primaryErr
      : new Error('Google Sheet থেকে রিপোর্ট ডেটা পাওয়া যায়নি। শিটটি Anyone with link (Viewer) করা আছে কিনা দেখুন।');
  }

  const finalDb = buildUnsignedEntryDatabase({
    masterRef: params.masterRef,
    sheetDb: workingDb,
  });

  const accCount =
    (finalDb.accounts?.reg1?.length || 0) +
    (finalDb.accounts?.bills?.length || 0) +
    (finalDb.accounts?.payMaster?.length || 0) +
    (finalDb.accounts?.mexp?.length || 0);

  const countsSummary = `ডিও ${toBnDigits(finalDb.doIssues.length)}, চালান ${toBnDigits(
    finalDb.challans.length
  )}, এলএসডি খামাল ${toBnDigits((finalDb.lsdKhamars || []).length)}, অর্থ ${toBnDigits(accCount)}`;

  return {
    db: finalDb,
    title,
    countsSummary,
  };
}
