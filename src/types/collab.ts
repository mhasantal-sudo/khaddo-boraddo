import type {
  AccountsDataBundle,
  AccountsPayMasterEntry,
  AccountsSector,
  AccountsTaxRate,
  AllocationCategory,
  AllocOrderFormFields,
  CategoryRate,
  ChairmanEntry,
  ChallanRecord,
  DCAllocation,
  DOBook,
  DOIssue,
  DealerSuballocation,
  FireServiceEntry,
  FoodDealer,
  GrainType,
  LsdBagType,
  LsdCommodity,
  LsdDeliveryItem,
  LsdEmptyBagEntry,
  LsdKhamar,
  LsdReceiptSector,
  LsdSettings,
  MillerEntry,
  MinistryAllocation,
  OMSDealer,
  OfficerProfileSettings,
  ProjectEntry,
  ReportTemplateConfig,
  ReportTemplateId,
  UNOSuballocation,
} from './allocation';

export type RbacBranch = 'upazila' | 'lsd' | 'accounts';

export type RbacEntryKind =
  | 'ministry'
  | 'dc'
  | 'uno'
  | 'ucf'
  | 'challan'
  | 'do'
  | 'lsd_khamar'
  | 'lsd_delivery'
  | 'lsd_empty_bag'
  | 'lsd_shortfall'
  | 'acc_allot'
  | 'acc_bill'
  | 'acc_salary';

export interface RbacPermissionMeta {
  key: RbacEntryKind;
  branch: RbacBranch;
  label: string;
  shortDesc: string;
}

export const RBAC_BRANCH_META: Array<{
  key: RbacBranch;
  label: string;
  desc: string;
}> = [
  { key: 'upazila', label: 'উপজেলা শাখা', desc: 'মন্ত্রণালয়, ডিসি, ইউএনও, ইউসিএফ, চালান ও ডিও এন্ট্রি' },
  { key: 'lsd', label: 'এলএসডি শাখা', desc: 'খামাল প্রাপ্তি, বিতরণ, খালি বস্তা ও ঘাটতি এন্ট্রি' },
  { key: 'accounts', label: 'অর্থ শাখা', desc: 'অর্থবরাদ্দ প্রাপ্তি, টি.আর.-২১ বিল ও বেতন এন্ট্রি' },
];

export const RBAC_PERMISSION_LIST: RbacPermissionMeta[] = [
  { key: 'ministry', branch: 'upazila', label: 'মন্ত্রণালয় বরাদ্দ', shortDesc: 'মূল মন্ত্রণালয় বরাদ্দ এন্ট্রি' },
  { key: 'dc', branch: 'upazila', label: 'ডিসি বরাদ্দ ও প্রকল্প', shortDesc: 'জেলা প্রশাসক বরাদ্দ ও প্রকল্প তালিকা' },
  { key: 'uno', branch: 'upazila', label: 'ইউএনও উপবরাদ্দ', shortDesc: 'ইউএনও / ইউনিয়ন / প্রকল্প উপবরাদ্দ' },
  { key: 'ucf', branch: 'upazila', label: 'ইউসিএফ (ডিলার/ইপি)', shortDesc: 'খাদ্য বান্ধব, ওএমএস, ইপি ও মিলার উপবরাদ্দ' },
  { key: 'challan', branch: 'upazila', label: 'ট্রেজারি চালান', shortDesc: 'মূল ও আয়কর চালান এন্ট্রি' },
  { key: 'do', branch: 'upazila', label: 'ডিও ইস্যু / বই', shortDesc: 'নতুন ডিও ইস্যু বা ডিও বই এন্ট্রি' },

  { key: 'lsd_khamar', branch: 'lsd', label: 'খামাল / প্রাপ্তি এন্ট্রি', shortDesc: 'গুদামে খামাল ও শস্য প্রাপ্তি' },
  { key: 'lsd_delivery', branch: 'lsd', label: 'খামাল বিতরণ / প্রেরণ', shortDesc: 'ডিও বিতরণ, ভি ইনভয়েস ও ক্রাশিং' },
  { key: 'lsd_empty_bag', branch: 'lsd', label: 'খালি বস্তা এন্ট্রি', shortDesc: '৫০/৩০ কেজি খালি বস্তা প্রাপ্তি ও বিতরণ' },
  { key: 'lsd_shortfall', branch: 'lsd', label: 'গুদাম ঘাটতি', shortDesc: 'খামালের ঘাটতি সমন্বয় এন্ট্রি' },

  { key: 'acc_allot', branch: 'accounts', label: 'অর্থবরাদ্দ প্রাপ্তি', shortDesc: 'রেজিস্টার-১ বরাদ্দ প্রাপ্তি এন্ট্রি' },
  { key: 'acc_bill', branch: 'accounts', label: 'টি.আর.-২১ বিল / ভাউচার', shortDesc: 'খাতভিত্তিক বিল ও ভাউচার এন্ট্রি' },
  { key: 'acc_salary', branch: 'accounts', label: 'বেতন বিল / মাস্টার', shortDesc: 'বেতন বিল ও বেতন মাস্টার এন্ট্রি' },
];

export interface EntryUserAccount {
  id: string;
  email: string;
  name: string;
  isActive: boolean;
  branches: RbacBranch[];
  permissions: RbacEntryKind[];
  allowedCategories?: AllocationCategory[];
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export type PendingSubmissionStatus = 'pending' | 'approved' | 'returned';

export interface ScannedAttachmentPage {
  mimeType: string;
  dataUrl: string;
  bytes: number;
}

export interface PendingEntrySubmission {
  id: string;
  status: PendingSubmissionStatus;
  branch: RbacBranch;
  entryKind: RbacEntryKind;
  category?: AllocationCategory;
  fy?: string;
  memoNo?: string;
  entryDate?: string;
  summaryTitle: string;
  summaryQtyOrAmt: string;
  payload: Record<string, unknown>;
  scannedPages: ScannedAttachmentPage[];
  submittedById: string;
  submittedByEmail: string;
  submittedByName: string;
  submittedAt: string;
  updatedAt: string;
  editRevision: number;
  reviewedByEmail?: string;
  reviewedAt?: string;
  reviewNote?: string;
  approvedAt?: string;
}

export interface SharedMasterReferenceBundle {
  updatedAt: string;
  officeLine1: string;
  officePlace: string;
  lsdName: string;
  lsdNames: string[];
  defaultGodowns: string[];
  unions: string[];
  defaultFiscalYear?: string;
  customFiscalYears?: string[];
  ministryAllocations: Array<Pick<MinistryAllocation, 'id' | 'category' | 'memoNo' | 'memoDate' | 'allocationQty' | 'grain' | 'phase'>>;
  dcAllocations: Array<Pick<DCAllocation, 'id' | 'category' | 'ministryMemo' | 'dcMemo' | 'dcMemoDate' | 'allocationQty'>>;
  projects: Array<Pick<ProjectEntry, 'id' | 'category' | 'dcMemo' | 'projectNo' | 'projectName' | 'presidentName' | 'unionName' | 'allocationQty'>>;
  unoSuballocations: Array<Pick<UNOSuballocation, 'id' | 'category' | 'ministryMemo' | 'dcMemo' | 'unoMemo' | 'unoDate' | 'unionName' | 'recipientName' | 'projectNo' | 'projectName' | 'allocationQty'>>;
  dealerSuballocations: Array<Pick<DealerSuballocation, 'id' | 'category' | 'sourceMemo' | 'unoMemo' | 'unoDate' | 'dealerName' | 'unionName' | 'salesCenter' | 'cardCount' | 'unusedCards' | 'allocationQty' | 'totalAmount' | 'taxAmount'>>;
  foodDealers: Array<Pick<FoodDealer, 'id' | 'dealerName' | 'unionName' | 'salesCenter' | 'cardCount' | 'tcbCardCount'>>;
  omsDealers: Array<Pick<OMSDealer, 'id' | 'dealerName' | 'areaType' | 'unionName' | 'municipality' | 'salesCenter' | 'cardCount' | 'tcbCardCount'>>;
  chairmen: Array<Pick<ChairmanEntry, 'id' | 'unionName' | 'chairmanName' | 'mobile'>>;
  fireServices: Array<Pick<FireServiceEntry, 'id' | 'officeName' | 'divisionName' | 'riceRate' | 'wheatRate'>>;
  millers: Array<Pick<MillerEntry, 'id' | 'millerName' | 'millName' | 'ownerName' | 'representativeName' | 'recipientRole' | 'unionName'>>;
  rates: CategoryRate[];
  doBooks: DOBook[];
  doIssues: Array<Pick<DOIssue, 'id' | 'doNo' | 'issueDate' | 'lsdName' | 'category' | 'unionName' | 'recipientName' | 'allocationQty' | 'ministryMemo' | 'dcMemo' | 'unoMemo' | 'dealerAllocationId' | 'projectNo'>>;
  lsdReceiptSectors: LsdReceiptSector[];
  lsdKhamars: Array<Pick<LsdKhamar, 'id' | 'commodity' | 'sectorId' | 'sectorName' | 'godownNo' | 'khamarNo' | 'khamalCode' | 'khamalSerial' | 'khamalCardNo' | 'receiptDate' | 'bagType' | 'initialBags' | 'initialQty' | 'shortfallQty'>>;
  lsdSettings: LsdSettings;
  accountsSectors: AccountsSector[];
  accountsTaxRates: Record<string, AccountsTaxRate>;
  accountsPayMaster: AccountsPayMasterEntry[];
  accountsFy: string;
  officerDisplay?: Partial<
    Omit<
      OfficerProfileSettings,
      'signatureImageUrl' | 'lockPin' | 'reportSignatureHeightPx' | 'registerSignatureHeightPx'
    >
  >;
  templates?: Partial<Record<ReportTemplateId, ReportTemplateConfig>>;
  reportMemos?: Record<string, { no: string; date: string }>;
  allocOrderForms?: Record<string, AllocOrderFormFields>;
  challans?: ChallanRecord[];
  lsdDeliveries?: LsdDeliveryItem[];
  lsdEmptyBags?: LsdEmptyBagEntry[];
  accounts?: AccountsDataBundle;
}

export interface CollabAuthUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'entry_user';
  branches: RbacBranch[];
  permissions: RbacEntryKind[];
  allowedCategories?: AllocationCategory[];
}

export interface CollabServerStatus {
  adminConfigured: boolean;
  adminEmailHint: string | null;
  requiresPasscodeEnv: boolean;
  entryUserCount: number;
  pendingCount: number;
  returnedCount: number;
  masterRefUpdatedAt: string | null;
  revision?: string;
}

export interface UniversalSmartScanResult {
  branch: RbacBranch;
  entryKind: RbacEntryKind;
  categoryHint: string;
  confidence: 'high' | 'medium' | 'low';
  detectionReasonBn: string;
  memoNo: string;
  memoDateIso: string;
  sourceMemoHint: string;
  allocationQtyMt: number;
  grain: GrainType | '';
  phase: number;
  comment: string;
  allocations: Array<{
    unionName: string;
    recipientName: string;
    salesCenter: string;
    projectNo: string;
    projectName: string;
    cardCount: number;
    allocationQtyMt: number;
  }>;
  challan?: {
    challanNo: string;
    challanDateIso: string;
    challanType: 'মূল চালান' | 'আয়কর চালান';
    depositorName: string;
    bankName: string;
    amountTaka: number;
  };
  accountsBill?: {
    voucherNo: string;
    voucherDateText: string;
    payeeName: string;
    sectorCodeHint: string;
    tin: string;
    bin: string;
    billTitle: string;
    totalBillAmount: number;
    vatAmount: number;
    taxAmount: number;
    items: Array<{ desc: string; amt: number; qty?: number; unit?: string }>;
  };
  accountsAllot?: {
    sectorCodeHint: string;
    allotNo: string;
    allotDateText: string;
    allotAmount: number;
  };
  lsdKhamar?: {
    commodity: LsdCommodity;
    sectorHint: string;
    godownNo: string;
    khamarNo: string;
    bagType: LsdBagType;
    bags: number;
    qtyMt: number;
    receiptDateIso: string;
  };
}
