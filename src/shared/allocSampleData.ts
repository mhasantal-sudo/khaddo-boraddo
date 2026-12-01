import {
  DEFAULT_LSD_RECEIPT_SECTORS,
  DEFAULT_LSD_SETTINGS,
  DEFAULT_OFFICER_PROFILE,
  createDefaultTemplatesMap,
  type AllocationDatabase,
} from '../types/allocation';
import { createDefaultAccountsData } from './accountsEngine';
import { createDefaultLetterTemplates } from './letterTemplates';

export function createEmptyAllocationDatabase(): AllocationDatabase {
  const officer = { ...DEFAULT_OFFICER_PROFILE };
  const templates = createDefaultTemplatesMap(officer);

  return {
    ministryAllocations: [],
    dcAllocations: [],
    dealerSuballocations: [],
    projects: [],
    unoSuballocations: [],
    doBooks: [],
    doIssues: [],
    challans: [],
    foodDealers: [],
    omsDealers: [],
    chairmen: [],
    fireServices: [],
    millers: [],
    rates: [],
    officer,
    templates,
    reportMemos: {},
    allocOrderForms: {},
    lsdReceiptSectors: [...DEFAULT_LSD_RECEIPT_SECTORS],
    lsdKhamars: [],
    lsdDeliveries: [],
    lsdEmptyBags: [],
    lsdSettings: { ...DEFAULT_LSD_SETTINGS },
    accounts: createDefaultAccountsData(officer),
    accountTransactions: [],
    accountBudgets: [],
    letterTemplates: createDefaultLetterTemplates(officer),
    savedLetters: [],
    officialArchives: [],
  };
}
