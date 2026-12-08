export type AllocationCategory =
  | 'খাদ্য বান্ধব'
  | 'ওএমএস সাধারণ'
  | 'ওএমএস বিশেষ'
  | 'ওএমএস টিসিবি'
  | 'ইপি চাল'
  | 'ইপি গম'
  | 'ভিজিএফ মৎস্য'
  | 'ভিজিএফ ঈদ'
  | 'জি আর'
  | 'কাবিখা সাধারণ চাল'
  | 'কাবিখা সাধারণ গম'
  | 'কাবিখা বিশেষ চাল'
  | 'কাবিখা বিশেষ গম'
  | 'ভিডাব্লিউভি'
  | 'কার্নেল';

export type GrainType = 'চাল' | 'গম' | 'আটা' | 'কার্নেল';

export const GRAIN_OPTIONS: GrainType[] = ['চাল', 'গম', 'আটা', 'কার্নেল'];

export type CategoryFlowType = 'dealer_food' | 'dealer_oms' | 'ep' | 'relief' | 'kabikha' | 'vwb';

export type RegisterId =
  | 'reg-food'
  | 'reg-oms-gen'
  | 'reg-oms-spc'
  | 'reg-oms-tcb'
  | 'reg-ep-rice'
  | 'reg-ep-wheat'
  | 'reg-vgf-fish'
  | 'reg-vgf-eid'
  | 'reg-gr'
  | 'reg-kab-gen-rice'
  | 'reg-kab-gen-wheat'
  | 'reg-kab-spc-rice'
  | 'reg-kab-spc-wheat'
  | 'reg-vwb'
  | 'reg-kernel'
  | 'reg-challan';

export type ReportTemplateId =
  | RegisterId
  | 'monthly-dist'
  | 'alloc-summary'
  | 'monthly-cash'
  | 'monthly-ep'
  | 'alloc-food'
  | 'alloc-oms-gen'
  | 'alloc-oms-spc'
  | 'alloc-oms-tcb'
  | 'do-reg-book'
  | 'do-reg-issue'
  | 'do-reg-unused'
  | 'dlr-rep-food'
  | 'dlr-rep-oms'
  | 'lsd-pakkhik';

export interface CategoryMeta {
  id: string;
  category: AllocationCategory;
  shortLabel: string;
  regId: RegisterId;
  flowType: CategoryFlowType;
  requiresDC: boolean;
  requiresChallan: boolean;
  supportsProjects: boolean;
  hasPhase: boolean;
  defaultGrain: GrainType | '';
  groupLabel: 'ডিলার খাত' | 'ইপি' | 'ত্রাণ' | 'কাবিখা' | 'ভিডাব্লিউভি';
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'cat-food',
    category: 'খাদ্য বান্ধব',
    shortLabel: 'খাদ্য বান্ধব',
    regId: 'reg-food',
    flowType: 'dealer_food',
    requiresDC: false,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ডিলার খাত',
  },
  {
    id: 'cat-oms-gen',
    category: 'ওএমএস সাধারণ',
    shortLabel: 'ওএমএস সাধারণ',
    regId: 'reg-oms-gen',
    flowType: 'dealer_oms',
    requiresDC: false,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ডিলার খাত',
  },
  {
    id: 'cat-oms-spc',
    category: 'ওএমএস বিশেষ',
    shortLabel: 'ওএমএস বিশেষ',
    regId: 'reg-oms-spc',
    flowType: 'dealer_oms',
    requiresDC: false,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ডিলার খাত',
  },
  {
    id: 'cat-oms-tcb',
    category: 'ওএমএস টিসিবি',
    shortLabel: 'ওএমএস টিসিবি',
    regId: 'reg-oms-tcb',
    flowType: 'dealer_oms',
    requiresDC: true,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ডিলার খাত',
  },
  {
    id: 'cat-kernel',
    category: 'কার্নেল',
    shortLabel: 'কার্নেল',
    regId: 'reg-kernel',
    flowType: 'dealer_food',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'কার্নেল',
    groupLabel: 'ডিলার খাত',
  },
  {
    id: 'cat-ep-rice',
    category: 'ইপি চাল',
    shortLabel: 'ইপি চাল',
    regId: 'reg-ep-rice',
    flowType: 'ep',
    requiresDC: false,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ইপি',
  },
  {
    id: 'cat-ep-wheat',
    category: 'ইপি গম',
    shortLabel: 'ইপি গম',
    regId: 'reg-ep-wheat',
    flowType: 'ep',
    requiresDC: false,
    requiresChallan: true,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'গম',
    groupLabel: 'ইপি',
  },
  {
    id: 'cat-vgf-fish',
    category: 'ভিজিএফ মৎস্য',
    shortLabel: 'ভিজিএফ মৎস্য',
    regId: 'reg-vgf-fish',
    flowType: 'relief',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ত্রাণ',
  },
  {
    id: 'cat-vgf-eid',
    category: 'ভিজিএফ ঈদ',
    shortLabel: 'ভিজিএফ ঈদ',
    regId: 'reg-vgf-eid',
    flowType: 'relief',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ত্রাণ',
  },
  {
    id: 'cat-gr',
    category: 'জি আর',
    shortLabel: 'জি আর',
    regId: 'reg-gr',
    flowType: 'relief',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: true,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ত্রাণ',
  },
  {
    id: 'cat-kab-gen-rice',
    category: 'কাবিখা সাধারণ চাল',
    shortLabel: 'কাবিখা সাধারণ চাল',
    regId: 'reg-kab-gen-rice',
    flowType: 'kabikha',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: true,
    hasPhase: true,
    defaultGrain: 'চাল',
    groupLabel: 'কাবিখা',
  },
  {
    id: 'cat-kab-gen-wheat',
    category: 'কাবিখা সাধারণ গম',
    shortLabel: 'কাবিখা সাধারণ গম',
    regId: 'reg-kab-gen-wheat',
    flowType: 'kabikha',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: true,
    hasPhase: true,
    defaultGrain: 'গম',
    groupLabel: 'কাবিখা',
  },
  {
    id: 'cat-kab-spc-rice',
    category: 'কাবিখা বিশেষ চাল',
    shortLabel: 'কাবিখা বিশেষ চাল',
    regId: 'reg-kab-spc-rice',
    flowType: 'kabikha',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: true,
    hasPhase: true,
    defaultGrain: 'চাল',
    groupLabel: 'কাবিখা',
  },
  {
    id: 'cat-kab-spc-wheat',
    category: 'কাবিখা বিশেষ গম',
    shortLabel: 'কাবিখা বিশেষ গম',
    regId: 'reg-kab-spc-wheat',
    flowType: 'kabikha',
    requiresDC: true,
    requiresChallan: false,
    supportsProjects: true,
    hasPhase: true,
    defaultGrain: 'গম',
    groupLabel: 'কাবিখা',
  },
  {
    id: 'cat-vwb',
    category: 'ভিডাব্লিউভি',
    shortLabel: 'ভিডাব্লিউভি',
    regId: 'reg-vwb',
    flowType: 'vwb',
    requiresDC: false,
    requiresChallan: false,
    supportsProjects: false,
    hasPhase: false,
    defaultGrain: 'চাল',
    groupLabel: 'ভিডাব্লিউভি',
  },
];

export const CATEGORY_BY_NAME: Record<AllocationCategory, CategoryMeta> = Object.fromEntries(
  CATEGORIES.map((c) => [c.category, c])
) as Record<AllocationCategory, CategoryMeta>;

export const CHALLAN_CATEGORIES: AllocationCategory[] = [
  'খাদ্য বান্ধব',
  'ওএমএস সাধারণ',
  'ওএমএস বিশেষ',
  'ওএমএস টিসিবি',
  'ইপি চাল',
  'ইপি গম',
];

export const DEFAULT_UNIONS = [
  'সাতলা ইউনিয়ন',
  'হারতা ইউনিয়ন',
  'জল্লা ইউনিয়ন',
  'ওটরা ইউনিয়ন',
  'শোলক ইউনিয়ন',
  'বরাকোঠা ইউনিয়ন',
  'বামরাইল ইউনিয়ন',
  'শিকারপুর ইউনিয়ন',
  'গুঠিয়া ইউনিয়ন',
  'উজিরপুর পৌরসভা',
];

export interface MinistryAllocation {
  id: string;
  category: AllocationCategory;
  memoNo: string;
  memoDate: string;
  allocationQty: number;
  grain: GrainType;
  phase?: number;
  comment?: string;
  scannedLetterId?: string;
  createdAt: string;
}

export interface DCAllocation {
  id: string;
  category: AllocationCategory;
  ministryMemo: string;
  dcMemo: string;
  dcMemoDate: string;
  allocationQty: number;
  comment?: string;
  scannedLetterId?: string;
  createdAt: string;
}

export interface DealerSuballocation {
  id: string;
  category: AllocationCategory;
  sourceMemo: string;
  unoMemo: string;
  unoDate: string;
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
  scannedLetterId?: string;
  createdAt: string;
}

export interface ProjectEntry {
  id: string;
  category: AllocationCategory;
  dcMemo: string;
  projectNo: string;
  projectName: string;
  presidentName: string;
  unionName: string;
  allocationQty: number;
  comment?: string;
  createdAt: string;
}

export interface UNOSuballocation {
  id: string;
  category: AllocationCategory;
  ministryMemo: string;
  dcMemo: string;
  unoMemo: string;
  unoDate: string;
  unionName: string;
  recipientName: string;
  projectNo?: string;
  projectName?: string;
  allocationQty: number;
  comment?: string;
  scannedLetterId?: string;
  createdAt: string;
}

export interface DOBook {
  id: string;
  bookNo: number;
  startPage: number;
  endPage: number;
  totalCount: number;
  createdAt: string;
}

export interface ChallanRecord {
  id: string;
  sourceRowId?: string;
  challanNo: string;
  challanDate: string;
  category: AllocationCategory;
  dealerName: string;
  dealerAllocationId?: string;
  challanType: 'মূল চালান' | 'আয়কর চালান';
  bankName: string;
  doNo?: string;
  doDate?: string;
  allocationQty?: number;
  recordedAmount: number;
  depositedAmount: number;
  note?: string;
  createdAt: string;
}

export interface DOIssue {
  id: string;
  doNo: string;
  issueDate: string;
  lsdName?: string;
  category: AllocationCategory;
  grain?: GrainType;
  unionName: string;
  recipientName: string;
  salesCenter?: string;
  allocationQty: number;
  ministryMemo: string;
  dcMemo: string;
  unoMemo: string;
  projectNo?: string;
  projectName?: string;
  dealerAllocationId?: string;
  challanNo?: string;
  challanDate?: string;
  challanAmount?: number;
  taxChallanNo?: string;
  taxChallanDate?: string;
  taxChallanAmount?: number;
  requiredAmount?: number;
  requiredTaxAmount?: number;
  comment?: string;
  createdAt: string;
}

export interface FoodDealer {
  id: string;
  dealerName: string;
  fatherName: string;
  nid: string;
  mobile: string;
  unionName: string;
  salesCenter: string;
  cardCount: number;
  tcbCardCount?: number;
  totalQty: number;
  poNo: string;
  poDate: string;
  bankName: string;
  amount: number;
  supervisorName: string;
  supervisorDesignation: string;
  supervisorMobile: string;
}

export interface OMSDealer {
  id: string;
  dealerName: string;
  fatherName: string;
  nid: string;
  mobile: string;
  areaType: 'ইউনিয়ন' | 'পৌরসভা';
  unionName: string;
  municipality: string;
  salesCenter: string;
  cardCount?: number;
  tcbCardCount?: number;
  poNo: string;
  poDate: string;
  bankName: string;
  amount: number;
  supervisorName: string;
  supervisorDesignation: string;
  supervisorMobile: string;
}

export interface ChairmanEntry {
  id: string;
  unionName: string;
  chairmanName: string;
  mobile: string;
  supervisorName: string;
  supervisorMobile: string;
}

export interface FireServiceEntry {
  id: string;
  officeName: string;
  divisionName: string;
  riceRate: number;
  wheatRate: number;
}

export interface CategoryRate {
  id: string;
  category: AllocationCategory;
  unitPrice: number;
  taxRate: number;
}

export type MillerRecipientRole = 'mill' | 'miller' | 'owner' | 'representative';

export interface MillerEntry {
  id: string;
  millerName: string;
  millName: string;
  ownerName: string;
  representativeName: string;
  recipientRole?: MillerRecipientRole;
  mobile: string;
  unionName: string;
  address: string;
  licenseNo?: string;
  note?: string;
}

export interface AllocOrderFormFields {
  ministryDate: string;
  ministryMemo: string;
  dcDate: string;
  dcMemo: string;
  dfcMonth: string;
  dfcDate: string;
  dfcMemo: string;
  targetMonth: string;
  deadlineDate: string;
  ownMemoSuffix: string;
  bangabdaDate: string;
  ownDate: string;
  copyMillerText: string;
  openingStockByRow?: Record<string, string>;
}

export interface OfficerProfileSettings {
  govLine: string;
  officeLine1: string;
  officeLine2: string;
  officeLine3: string;
  officerName: string;
  officerDesignation: string;
  officerPlace: string;
  recvName: string;
  recvDesig: string;
  recvPlace: string;
  signatureImageUrl: string;
  unions: string[];
  lsdNames?: string[];
  lockPin: string;
  uiFontScale?: number;
  reportFontScale?: number;
  tableFontScale?: number;
  mexpFontSize?: number;
  registerSignatureHeightPx?: number;
  reportSignatureHeightPx?: number;
  leftLogoUrl?: string;
  rightLogoUrl?: string;
  logoSizePx?: number;
  showLogosInRegisters?: boolean;
  showLogosInReports?: boolean;
  fiscalYearStartMonth?: number;
  fiscalYearStartDay?: number;
  defaultFiscalYear?: string;
  customFiscalYears?: string[];
  monthlyDistPrevKernelByFy?: Record<string, number>;
}

export interface ReportTemplateConfig {
  id: ReportTemplateId;
  label: string;
  kind: 'register' | 'report';
  govLine: string;
  office1: string;
  office2: string;
  office3: string;
  reportTitle: string;
  subject: string;
  memoPrefix: string;
  memoLabel: string;
  dateLabel: string;
  dateSuffix: string;
  recipientLines: string;
  introText: string;
  namePrefix: string;
  totalLabel: string;
  copyTitle: string;
  copyList: string;
  showCopyBlock: boolean;
  showCopyMemo: boolean;
  copyMemoText: string;
  showCopySignature: boolean;
  copySignLines: string;
  signLines: string;
  conditionsText?: string;
  hideTopMemoRow?: boolean;
  footerNote: string;
  orientation: 'landscape' | 'portrait';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  fontSizePt: number;
  showSignature: boolean;
  signatureHeightPx: number;
  challanSignRule: 'excess_only' | 'excess_or_equal';
  columnLabels: Record<string, string>;
  hiddenColumns: string[];
}

export interface AllocationSheetsConfig {
  enabled: boolean;
  spreadsheetId: string;
  spreadsheetName: string;
  sourceSpreadsheetId?: string;
  sourceSpreadsheetName?: string;
  challanSpreadsheetId?: string;
  challanSpreadsheetName?: string;
  challanAppsScriptUrl?: string;
  appsScriptUrl: string;
  apiSecret: string;
  autoSync: boolean;
  writeConfirmedSheetIds?: string[];
  importedSourceIds?: string[];
  lastSourceSyncAt?: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'idle' | 'ok' | 'error';
  lastSyncMessage?: string;
}

export type LsdCommodity = 'চাল' | 'ধান' | 'গম';
export type LsdBagType = '৫০ কেজি' | '৩০ কেজি';

export interface LsdReceiptSector {
  id: string;
  commodity: LsdCommodity;
  name: string;
  reportGroupLabel: string;
  khamalCode?: string;
  isProcurement?: boolean;
  iconKey: string;
  order: number;
}

export const DEFAULT_LSD_RECEIPT_SECTORS: LsdReceiptSector[] = [
  { id: 'lsd-sec-rice-v', commodity: 'চাল', name: 'ভি ইনভয়েস', reportGroupLabel: 'ভি ইনভয়েস', khamalCode: 'চা/ভি', isProcurement: false, iconKey: 'truck', order: 1 },
  { id: 'lsd-sec-rice-aman', commodity: 'চাল', name: 'অভ্যন্তরীণ আমন সংগ্রহ', reportGroupLabel: 'আমন সংগ্রহ', khamalCode: 'চা/আ', isProcurement: true, iconKey: 'sprout', order: 2 },
  { id: 'lsd-sec-rice-boro', commodity: 'চাল', name: 'অভ্যন্তরীণ বোরো সংগ্রহ', reportGroupLabel: 'বোরো চাল/২০২৬', khamalCode: 'চা/বো', isProcurement: true, iconKey: 'wheat', order: 3 },
  { id: 'lsd-sec-rice-falit-aman', commodity: 'চাল', name: 'ফলিত আমন', reportGroupLabel: 'ফলিত আমন', khamalCode: 'চা/আ/ফ', isProcurement: false, iconKey: 'sparkles', order: 4 },
  { id: 'lsd-sec-rice-falit-boro', commodity: 'চাল', name: 'ফলিত বোরো', reportGroupLabel: 'ফলিত/২০২৬', khamalCode: 'চা/বো/ফ', isProcurement: false, iconKey: 'package', order: 5 },
  { id: 'lsd-sec-paddy-aman', commodity: 'ধান', name: 'অভ্যন্তরীণ আমন সংগ্রহ', reportGroupLabel: 'আমন ধান', khamalCode: 'ধা/আ', isProcurement: true, iconKey: 'sprout', order: 6 },
  { id: 'lsd-sec-paddy-boro', commodity: 'ধান', name: 'অভ্যন্তরীণ বোরো সংগ্রহ', reportGroupLabel: 'বোরো ধান', khamalCode: 'ধা/বো', isProcurement: true, iconKey: 'wheat', order: 7 },
  { id: 'lsd-sec-wheat-v', commodity: 'গম', name: 'ভি ইনভয়েস', reportGroupLabel: 'ভি ইনভয়েস (গম)', khamalCode: 'গ/ভি', isProcurement: false, iconKey: 'truck', order: 8 },
  { id: 'lsd-sec-wheat-proc', commodity: 'গম', name: 'অভ্যন্তরীণ সংগ্রহ', reportGroupLabel: 'অভ্যন্তরীণ গম', khamalCode: 'গ/সং', isProcurement: false, iconKey: 'package', order: 9 },
];

export interface LsdKhamar {
  id: string;
  commodity: LsdCommodity;
  sectorId: string;
  sectorName: string;
  reportGroupLabel?: string;
  godownNo: string;
  khamarNo: string;
  khamalCode?: string;
  khamalSerial?: number;
  khamalCardNo?: string;
  receiptDate: string;
  bagType: LsdBagType;
  initialBags: number;
  initialQty: number;
  shortfallQty: number;
  shortfallNote?: string;
  shortfallDate?: string;
  comment?: string;
  createdAt: string;
}

export interface LsdKhamarAllocation {
  khamarId: string;
  khamarNo: string;
  godownNo: string;
  bags: number;
  qty: number;
}

export type LsdDeliveryType = 'do' | 'v-invoice' | 'crushing';

export interface LsdDeliveryItem {
  id: string;
  deliveryType?: LsdDeliveryType;
  deliveryDate: string;
  doId: string;
  doNo: string;
  vInvoiceNo?: string;
  destinationCenter?: string;
  millName?: string;
  category: AllocationCategory | 'অন্য কেন্দ্রে প্রেরণ' | 'ধান ক্রাশিং';
  commodity: LsdCommodity;
  recipientName: string;
  totalRequestedQty: number;
  khamarAllocations: LsdKhamarAllocation[];
  note?: string;
  createdAt: string;
}

export type LsdEmptyBagDirection = 'প্রাপ্তি' | 'বিতরণ';

export interface LsdEmptyBagEntry {
  id: string;
  godownNo: string;
  bagType: LsdBagType;
  entryDate: string;
  direction: LsdEmptyBagDirection;
  bags: number;
  shortfallBags?: number;
  sourceOrNote?: string;
  createdAt: string;
}

export interface LsdSettings {
  lsdName: string;
  defaultGodowns: string[];
  referenceSourceLine: string;
  inspectionBookNo: string;
}

export const DEFAULT_LSD_SETTINGS: LsdSettings = {
  lsdName: 'শিকারপুর এলএসডি',
  defaultGodowns: ['০১', '০২', '০৩', '০৪'],
  referenceSourceLine: 'মহোদয়ের দপ্তরের ১০/৬/২০২১খ্রিঃ তারিখের ১১৭০ (১০) নং স্মারক।',
  inspectionBookNo: '১',
};

export interface AccountTransaction {
  id: string;
  date: string;
  type: 'আয়' | 'ব্যয়';
  head: string;
  economicCode?: string;
  partyName?: string;
  voucherOrChallanNo?: string;
  amount: number;
  note?: string;
  createdAt: string;
}

export interface AccountBudgetHead {
  id: string;
  fiscalYear: string;
  headName: string;
  economicCode: string;
  allocatedBudget: number;
}

export interface AccountsProcurementRates {
  bd: number; // বোরো ধান (টাকা/মে.টন)
  ad: number; // আমন ধান (টাকা/মে.টন)
  bc: number; // বোরো চাল (টাকা/মে.টন)
  ac: number; // আমন চাল (টাকা/মে.টন)
}

export interface AccountsOfficeSettings {
  office: string;
  officeId: string;
  fy: string;
  signName: string;
  signDesig: string;
  signPlace: string;
  rcptName: string;
  rcptDesig: string;
  procRatesDefault?: AccountsProcurementRates;
  procRatesByFy?: Record<string, AccountsProcurementRates>;
  importedSourceSheetId?: string;
  importedSourceSheetTitle?: string;
  lastImportedAt?: string;
  billsCutoverV1?: boolean;
}

export interface AccountsSector {
  code: string;
  name: string;
}

export interface AccountsTaxRate {
  tax?: number;
  vat?: number;
}

export interface AccountsReg1Row {
  id: string;
  fy: string;
  code: string;
  date: string;
  allotNo: string;
  allot: number;
  billNo: string;
  billAmt: number;
  sig: string;
  billId?: string;
}

export interface AccountsBillItem {
  desc: string;
  amt: number;
  qty?: number;
  unit?: string;
  productName?: string;
  memoNo?: string;
  memoDate?: string;
  vendorName?: string;
  memoDesc?: string;
}

export interface AccountsBillDeduction {
  code: string;
  name: string;
  amt: number;
  manual?: boolean;
}

export interface AccountsBill {
  id: string;
  fy: string;
  code: string;
  title: string;
  token: string;
  tokenDate: string;
  voucher: string;
  voucherDate: string;
  tin: string;
  bin: string;
  payee: string;
  reward: string;
  prev: number;
  extra: number;
  extraRef: string;
  reduce: number;
  reduceRef: string;
  purta: number;
  items: AccountsBillItem[];
  deds: AccountsBillDeduction[];
  billKind?: 'tr21' | 'salary';
  salarySubType?: 'regular' | 'festival' | 'nababarsha' | 'arrear';
  salaryMonth?: string;
  salaryBreakdown?: AccountsPayMasterItem[];
  salaryEmployeeNames?: string[];
  salaryEmployeeEntries?: AccountsSalaryEmployeeEntry[];
  withdrawn?: boolean;
  withdrawDate?: string;
  withdrawMonth?: string;
  stampDeduction?: number;
  entriesLocked?: boolean;
  createdAt?: string;
}

export interface AccountsSalaryEmployeeEntry {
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

export interface AccountsCashBookEntry {
  id: string;
  fy: string;
  date: string;
  particularsReceipt: string;
  col3Treasury: number;
  col4PermAdv: number;
  col5Other: number;
  particularsPayment: string;
  col8Treasury: number;
  col9PermAdv: number;
  col10Other: number;
  remark: string;
}

export interface AccountsSalaryRow {
  id: string;
  fy: string;
  name: string;
  desig: string;
  monthly: number;
  annual: number;
  c: number[];
  remark: string;
}

export interface AccountsPayMasterItem {
  code: string;
  name: string;
  amt: number;
}

export interface AccountsPayMasterEntry {
  id: string;
  fy: string;
  name: string;
  desig: string;
  office: string;
  officeId: string;
  nid: string;
  deduction?: number;
  items: AccountsPayMasterItem[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AccountsKhaEntry {
  id: string;
  fy: string;
  code: string;
  arrears: number;
  demand: number;
  remark: string;
}

export interface AccountsMexpRow {
  code: string;
  name: string;
  cur: number;
  note: string;
  manualV2?: boolean;
  manualDelta?: number;
}

export interface AccountsMexpApprovedBill {
  id: string;
  code: string;
  amt: number;
}

export interface AccountsMexpMonth {
  id: string;
  fy: string;
  month: string;
  meta: {
    memo?: string;
    date?: string;
  };
  rows: AccountsMexpRow[];
  approved: AccountsMexpApprovedBill[];
}

export interface AccountsNoteEntry {
  id: string;
  fy: string;
  key: string;
  value: string;
}

export interface AccountsDataBundle {
  settings: AccountsOfficeSettings;
  sectors: AccountsSector[];
  taxRates: Record<string, AccountsTaxRate>;
  reg1: AccountsReg1Row[];
  bills: AccountsBill[];
  salary: AccountsSalaryRow[];
  payMaster: AccountsPayMasterEntry[];
  kha: AccountsKhaEntry[];
  mexp: AccountsMexpMonth[];
  notes: AccountsNoteEntry[];
}

export type ArchiveModuleKey = 'upazila' | 'lsd' | 'accounts';

export type ArchiveSnapshotKind =
  | 'official_a4'
  | 'ai_letter'
  | 'pakkhik'
  | 'tr21'
  | 'accounts_sheet';

export interface SavedOfficialArchiveDoc {
  id: string;
  module: ArchiveModuleKey;
  sectionKey: string;
  sectionLabel: string;
  title: string;
  memoNo: string;
  memoDate: string;
  fy?: string;
  periodLabel?: string;
  snapshotKind: ArchiveSnapshotKind;
  orientation: 'portrait' | 'landscape';
  isLocked: boolean;
  isFinalApproved?: boolean;
  editCount: number;
  sourceEntityId?: string;
  frozenPayload: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface AllocationDatabase {
  ministryAllocations: MinistryAllocation[];
  dcAllocations: DCAllocation[];
  dealerSuballocations: DealerSuballocation[];
  projects: ProjectEntry[];
  unoSuballocations: UNOSuballocation[];
  doBooks: DOBook[];
  doIssues: DOIssue[];
  challans: ChallanRecord[];
  foodDealers: FoodDealer[];
  omsDealers: OMSDealer[];
  chairmen: ChairmanEntry[];
  fireServices: FireServiceEntry[];
  millers: MillerEntry[];
  rates: CategoryRate[];
  officer: OfficerProfileSettings;
  templates: Record<ReportTemplateId, ReportTemplateConfig>;
  reportMemos: Record<string, { no: string; date: string }>;
  allocOrderForms?: Record<string, AllocOrderFormFields>;
  lsdReceiptSectors?: LsdReceiptSector[];
  lsdKhamars?: LsdKhamar[];
  lsdDeliveries?: LsdDeliveryItem[];
  lsdEmptyBags?: LsdEmptyBagEntry[];
  lsdSettings?: LsdSettings;
  accounts?: AccountsDataBundle;
  accountTransactions?: AccountTransaction[];
  accountBudgets?: AccountBudgetHead[];
  letterTemplates?: SavedLetterTemplate[];
  savedLetters?: GeneratedOfficialLetter[];
  officialArchives?: SavedOfficialArchiveDoc[];
}

export interface SavedLetterTemplate {
  id: string;
  name: string;
  category: string;
  orientation: 'portrait' | 'landscape';
  govLine: string;
  office1: string;
  office2: string;
  office3: string;
  memoPrefix: string;
  memoLabel: string;
  dateLabel: string;
  dateSuffix: string;
  docTitle: string;
  recipientTemplate: string;
  subjectTemplate: string;
  referenceTemplate: string;
  bodyTemplate: string;
  conditionsTemplate: string;
  copyTitle: string;
  copyListTemplate: string;
  signLines: string;
  styleNotes: string;
  createdAt: string;
  updatedAt: string;
}

export interface GeneratedOfficialLetter {
  id: string;
  templateId: string;
  templateName: string;
  title: string;
  memoNo: string;
  dateIso: string;
  recipient: string;
  subject: string;
  reference: string;
  body: string;
  conditions: string;
  copyTitle: string;
  copyList: string;
  signLines: string;
  orientation: 'portrait' | 'landscape';
  fontSizePt: number;
  showSignature: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AllocationDbSnapshot {
  id: string;
  createdAt: string;
  reason: string;
  challanCount: number;
  doCount: number;
  db: AllocationDatabase;
}

export interface TemplateCatalogItem {
  id: ReportTemplateId;
  label: string;
  kind: 'register' | 'report';
  defaultOrientation: 'landscape' | 'portrait';
  defaultSubject: string;
}

export const REPORT_TEMPLATE_CATALOG: TemplateCatalogItem[] = [
  { id: 'reg-food', label: 'খাদ্য বান্ধব রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'খাদ্য বান্ধব কর্মসূচির বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-oms-gen', label: 'ওএমএস সাধারণ রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ওএমএস সাধারণ খাতের বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-oms-spc', label: 'ওএমএস বিশেষ রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ওএমএস বিশেষ খাতের বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-oms-tcb', label: 'ওএমএস টিসিবি রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ওএমএস টিসিবি খাতের বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-ep-rice', label: 'ইপি চাল রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ইপি (চাল) রেশন বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-ep-wheat', label: 'ইপি গম রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ইপি (গম) রেশন বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-vgf-fish', label: 'ভিজিএফ মৎস্য রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ভিজিএফ মৎস্য খাতের বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-vgf-eid', label: 'ভিজিএফ ঈদ রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ভিজিএফ ঈদ খাতের বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-gr', label: 'জি আর রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'জি আর (খাদ্যশস্য) বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-kab-gen-rice', label: 'কাবিখা সাধারণ চাল রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'কাবিখা সাধারণ (চাল) প্রকল্প ভিত্তিক বরাদ্দ ও ডিও রেজিস্টার' },
  { id: 'reg-kab-gen-wheat', label: 'কাবিখা সাধারণ গম রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'কাবিখা সাধারণ (গম) প্রকল্প ভিত্তিক বরাদ্দ ও ডিও রেজিস্টার' },
  { id: 'reg-kab-spc-rice', label: 'কাবিখা বিশেষ চাল রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'কাবিখা বিশেষ (চাল) প্রকল্প ভিত্তিক বরাদ্দ ও ডিও রেজিস্টার' },
  { id: 'reg-kab-spc-wheat', label: 'কাবিখা বিশেষ গম রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'কাবিখা বিশেষ (গম) প্রকল্প ভিত্তিক বরাদ্দ ও ডিও রেজিস্টার' },
  { id: 'reg-vwb', label: 'ভিডাব্লিউভি রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ভিডাব্লিউভি (VWB) কর্মসূচির বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-kernel', label: 'কার্নেল রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'কার্নেল (খাদ্যশস্য) বরাদ্দ ও ডিও বিতরণ রেজিস্টার' },
  { id: 'reg-challan', label: 'চালান রেজিস্টার', kind: 'register', defaultOrientation: 'landscape', defaultSubject: 'ট্রেজারি চালান ও গরমিল যাচাই রেজিস্টার' },
  { id: 'monthly-dist', label: 'মাসিক বিতরণ রিপোর্ট', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'মাস ভিত্তিক ও খাত ভিত্তিক খাদ্য শস্য বিলি আদেশের তথ্য প্রেরণ।' },
  { id: 'alloc-summary', label: 'বরাদ্দ ও বিতরণ স্থিতি', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'খাত ভিত্তিক প্রাপ্ত বরাদ্দ, উপবরাদ্দ, ডিও ইস্যু ও অবশিষ্ট স্থিতির বিবরণী।' },
  { id: 'monthly-cash', label: 'নগদ বিক্রয় রিপোর্ট', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'নগদ মূল্যে বিক্রিত খাদ্য শস্যের মাসিক হিসাব বিবরণী।' },
  { id: 'monthly-ep', label: 'ইপি রেশন রিপোর্ট', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'ইপি গ্রাহকদের অনুকূলে সরবরাহকৃত রেশনের (চাল ও গম) পরিমাণ।' },
  { id: 'alloc-food', label: 'খাদ্য বান্ধব বরাদ্দাদেশ', kind: 'report', defaultOrientation: 'portrait', defaultSubject: '' },
  { id: 'alloc-oms-gen', label: 'ওএমএস (সাধারণ) বরাদ্দাদেশ', kind: 'report', defaultOrientation: 'portrait', defaultSubject: '' },
  { id: 'alloc-oms-spc', label: 'ওএমএস (বিশেষ) বরাদ্দাদেশ', kind: 'report', defaultOrientation: 'portrait', defaultSubject: '' },
  {
    id: 'alloc-oms-tcb',
    label: 'ওএমএস (টিসিবি) বরাদ্দাদেশ',
    kind: 'report',
    defaultOrientation: 'portrait',
    defaultSubject:
      "টিসিবির উপকারভোগী স্মার্ট কার্ডধারীদের নিকট টিসিবি'র পণ্য বিক্রয়ের সাথে খাদ্য অধিদপ্তরের ওএমএস চাল বিক্রয়ের নিমিত্ত {মাস_বক্স} মাসের চালের উপ-বরাদ্দ প্রদান প্রসঙ্গে।",
  },
  { id: 'do-reg-book', label: 'ডিও বই রেজিস্ট্রার', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'ডিও বই ও পাতার হিসাব বিবরণী রেজিস্টার' },
  { id: 'do-reg-issue', label: 'ডিও ইস্যু রেজিস্টার', kind: 'report', defaultOrientation: 'landscape', defaultSubject: 'তারিখ ভিত্তিক ডিও ইস্যু রেজিস্টার' },
  { id: 'do-reg-unused', label: 'অব্যবহৃত ডিও তালিকা', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'ডিও বই অনুযায়ী অব্যবহৃত ডিও পাতার তালিকা' },
  { id: 'dlr-rep-food', label: 'ডিলার রিপোর্ট — খাদ্য বান্ধব', kind: 'report', defaultOrientation: 'landscape', defaultSubject: 'উপজেলা খাদ্য বান্ধব ডিলারগণের পূর্ণাঙ্গ তালিকা' },
  { id: 'dlr-rep-oms', label: 'ডিলার রিপোর্ট — ওএমএস', kind: 'report', defaultOrientation: 'landscape', defaultSubject: 'উপজেলা ওএমএস (OMS) ডিলারগণের পূর্ণাঙ্গ তালিকা' },
  { id: 'lsd-pakkhik', label: 'পাক্ষিক মজুদ যাচাই প্রতিবেদন (এলএসডি)', kind: 'report', defaultOrientation: 'portrait', defaultSubject: 'শিকারপুর এলএসডির পাক্ষিক মজুদ যাচাই প্রতিবেদন।' },
];

export const DEFAULT_LSD_NAMES: string[] = [
  'শিকারপুর এলএসডি',
  'বরিশাল সদর এলএসডি',
];

export function resolveDefaultLsdForGrain(
  grain?: string,
  category?: AllocationCategory | string
): string {
  const g = String(grain || '').trim();
  const catGrain = category
    ? CATEGORY_BY_NAME[category as AllocationCategory]?.defaultGrain
    : undefined;
  const effGrain = g || catGrain || '';
  if (effGrain === 'গম' || String(category || '').includes('গম')) {
    return 'বরিশাল সদর এলএসডি';
  }
  return 'শিকারপুর এলএসডি';
}

export function resolveDoLsdName(
  d: { lsdName?: string; category?: AllocationCategory | string; ministryMemo?: string },
  ministryAllocations?: Array<{ category: AllocationCategory; memoNo: string; grain: GrainType }>,
  fallbackGrain?: string
): string {
  const explicit = String(d.lsdName || '').trim();
  if (explicit) return explicit;
  let matchedGrain = fallbackGrain;
  if (!matchedGrain && ministryAllocations && d.category && d.ministryMemo) {
    const cleanMemo = String(d.ministryMemo).trim();
    const minRec = ministryAllocations.find(
      (m) => m.category === d.category && String(m.memoNo || '').trim() === cleanMemo
    );
    if (minRec?.grain) matchedGrain = minRec.grain;
  }
  return resolveDefaultLsdForGrain(matchedGrain, d.category);
}

export const DEFAULT_OFFICER_PROFILE: OfficerProfileSettings = {
  govLine: 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
  officeLine1: 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
  officeLine2: 'উজিরপুর, বরিশাল',
  officeLine3: '',
  officerName: 'উপজেলা খাদ্য নিয়ন্ত্রক',
  officerDesignation: 'উপজেলা খাদ্য নিয়ন্ত্রক',
  officerPlace: 'উজিরপুর, বরিশাল',
  recvName: 'জেলা খাদ্য নিয়ন্ত্রক',
  recvDesig: 'জেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
  recvPlace: 'বরিশাল',
  signatureImageUrl: '/default-signature.png',
  unions: [...DEFAULT_UNIONS],
  lsdNames: [...DEFAULT_LSD_NAMES],
  lockPin: '',
  uiFontScale: 108,
  mexpFontSize: 12,
  registerSignatureHeightPx: 26,
  reportSignatureHeightPx: 38,
  leftLogoUrl: '',
  rightLogoUrl: '',
  logoSizePx: 52,
  showLogosInRegisters: true,
  showLogosInReports: true,
  fiscalYearStartMonth: 6,
  fiscalYearStartDay: 1,
  defaultFiscalYear: '',
  customFiscalYears: [],
};

export function createDefaultTemplate(
  item: TemplateCatalogItem,
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): ReportTemplateConfig {
  const isAllocFood = item.id === 'alloc-food';
  const isAllocOmsGen = item.id === 'alloc-oms-gen';
  const isAllocOmsSpc = item.id === 'alloc-oms-spc';
  const isAllocOmsTcb = item.id === 'alloc-oms-tcb';
  const isPakkhik = item.id === 'lsd-pakkhik';
  const isAnyAllocOrder = isAllocFood || isAllocOmsGen || isAllocOmsSpc || isAllocOmsTcb;

  const defaultReportTitle = isAllocOmsTcb
    ? 'অফিস আদেশ'
    : isPakkhik
      ? 'পাক্ষিক মজুদ যাচাই প্রতিবেদন'
      : item.label;

  const defaultIntroText = isAllocFood
    ? 'খাদ্য মন্ত্রণালয়ের {মন্ত্রণালয়_তারিখ} খ্রিঃ তারিখের {মন্ত্রণালয়_স্মারক} নং স্মারক পত্রের এবং জেলা খাদ্য নিয়ন্ত্রক, বরিশাল-এর {ডিএফসি_মাস} মাসের {ডিএফসি_স্মারক} নং স্মারকের আদেশ মোতাবেক জানানো যাচ্ছে যে, {মাস_বক্স} মাসের জন্য উজিরপুর উপজেলার খাদ্য বান্ধব কর্মসূচির ডিলারদের অনুকূলে নিম্নবর্ণিত ছক মোতাবেক চাল উপবরাদ্দ প্রদান করা হলো। নির্ধারিত সময়ের মধ্যে ট্রেজারি চালানের মাধ্যমে অর্থ জমা পূর্বক ডিও গ্রহণের জন্য নির্দেশক্রমে অনুরোধ করা হলো।'
    : isAllocOmsTcb
      ? 'জেলা প্রশাসকের কার্যালয়, বরিশাল (ব্যবসা, বাণিজ্য ও বিনিয়োগ শাখা)-এর {ডিসি_তারিখ} খ্রি. তারিখের {ডিসি_স্মারক} নং স্মারক এবং জেলা খাদ্য নিয়ন্ত্রকের কার্যালয়, বরিশাল-এর {ডিএফসি_তারিখ} খ্রি. তারিখের {ডিএফসি_স্মারক} নং স্মারক পত্রদ্বয়ের নির্দেশনার পরিপ্রেক্ষিতে জানানো যাচ্ছে যে, উজিরপুর উপজেলার ০৯টি ইউনিয়ন ও ০১টি পৌরসভার টিসিবির উপকারভোগী স্মার্ট কার্ডধারীদের নিকট টিসিবি\'র পণ্যের সাথে ভর্তুকি মূল্যে চাল বিক্রয়ের নিমিত্ত {মাস_বক্স} মাসের জন্য বর্তমান এক্টিভেটেড কার্ডের বিপরীতে কার্ডপ্রতি ০৫ (পাঁচ) কেজি হারে ওএমএস চাল নিম্নবর্ণিত ছক অনুযায়ী মনোনীত খাদ্যবান্ধব/ওএমএস ডিলারগণের অনুকূলে উপ-বরাদ্দ প্রদান করা হলো:'
      : isAllocOmsSpc
        ? 'খাদ্য মন্ত্রণালয়ের {মন্ত্রণালয়_তারিখ} খ্রিঃ তারিখের {মন্ত্রণালয়_স্মারক} নং স্মারক পত্রের এবং জেলা খাদ্য নিয়ন্ত্রক, বরিশাল-এর {ডিএফসি_মাস} মাসের {ডিএফসি_স্মারক} নং স্মারকের আদেশ মোতাবেক জানানো যাচ্ছে যে, {মাস_বক্স} মাসের জন্য উজিরপুর উপজেলার ওএমএস (বিশেষ) কার্যক্রমের পণ্য বিক্রয়ের নিমিত্ত ডিলারদের অনুকূলে নিম্নবর্ণিত ছক মোতাবেক চাল উপবরাদ্দ প্রদান করা হলো। নির্ধারিত সময়ের মধ্যে ট্রেজারি চালানের মাধ্যমে অর্থ জমা পূর্বক ডিও গ্রহণের জন্য নির্দেশক্রমে অনুরোধ করা হলো।'
        : isAllocOmsGen
          ? 'খাদ্য মন্ত্রণালয়ের {মন্ত্রণালয়_তারিখ} খ্রিঃ তারিখের {মন্ত্রণালয়_স্মারক} নং স্মারক পত্রের এবং জেলা খাদ্য নিয়ন্ত্রক, বরিশাল-এর {ডিএফসি_মাস} মাসের {ডিএফসি_স্মারক} নং স্মারকের আদেশ মোতাবেক জানানো যাচ্ছে যে, {মাস_বক্স} মাসের জন্য উজিরপুর উপজেলার ওএমএস (সাধারণ) কার্যক্রমের পণ্য বিক্রয়ের নিমিত্ত ডিলারদের অনুকূলে নিম্নবর্ণিত ছক মোতাবেক চাল উপবরাদ্দ প্রদান করা হলো। নির্ধারিত সময়ের মধ্যে ট্রেজারি চালানের মাধ্যমে অর্থ জমা পূর্বক ডিও গ্রহণের জন্য নির্দেশক্রমে অনুরোধ করা হলো।'
          : isPakkhik
            ? 'সূত্রে উল্লেখিত স্মারকের নির্দেশ মোতাবেক {তারিখ} খ্রিঃ তারিখে আমার অধীনস্থ শিকারপুর খাদ্য গুদামে মজুদ খাদ্য শস্যের {পক্ষ} এর পাক্ষিক মজুদ যাচাইয়ের কাজ গণনার মাধ্যমে সম্পাদন করিয়া পরিদর্শন বহির নং-{পরিদর্শন_বহি} পৃষ্ঠায় মন্তব্য লিপিবদ্ধ করিয়াছি। ইহা আপনার পরবর্তী সদয় কার্যক্রমের জন্য নিম্নোক্ত ছকে দাখিল করা হইল।'
            : '';

  const defaultConditionsText = isAllocOmsTcb
    ? [
        'শর্তাবলি:',
        '১। সংশ্লিষ্ট ডিলারগণকে আগামী {শেষ_তারিখ} খ্রি. তারিখের মধ্যে নির্ধারিত কোডে চালের মূল্য ও আয়করের টাকা ট্রেজারি চালানের মাধ্যমে জমা প্রদানপূর্বক অত্র কার্যালয় হতে ডিও (DO) গ্রহণ করে শিকারপুর এলএসডি হতে চাল উত্তোলন নিশ্চিত করতে হবে।',
        '২। পরবর্তীতে টিসিবি ডিলারগণের উপকারভোগীর চাহিদা অনুযায়ী সংশ্লিষ্ট টিসিবি ডিলারদের অনুকূলে চাল সরবরাহ করতে হবে।',
        '৩। এ বিষয়ে কোনো প্রকার অনিয়ম পরিলক্ষিত হলে প্রচলিত বিধি মোতাবেক আইনানুগ ব্যবস্থা গ্রহণ করা হবে।',
      ].join('\n')
    : isPakkhik
      ? 'মহোদয়ের দপ্তরের ১০/৬/২০২১খ্রিঃ তারিখের ১১৭০ (১০) নং স্মারক।'
      : '';

  const defaultCopyTitle = isAllocOmsTcb
    ? 'অনুলিপি: সদয় অবগতি ও প্রয়োজনীয় কার্যার্থে প্রেরণ করা হলো (জ্যেষ্ঠতার ক্রমানুসারে নয়):'
    : isPakkhik
      ? 'অনুলিপিঃ'
      : 'সদয় অবগতি ও প্রয়োজনীয় কার্যার্থে অনুলিপি প্রেরণ করা হলোঃ';

  const defaultCopyList = isAllocFood
    ? [
        'আঞ্চলিক খাদ্য নিয়ন্ত্রক, বরিশাল।',
        'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
        'উপজেলা নির্বাহী অফিসার, উজিরপুর, বরিশাল।',
        'সংশ্লিষ্ট মিল মালিক {মিল_মালিক}',
        'ভারপ্রাপ্ত কর্মকর্তা, এলএসডি, শিকারপুর, উজিরপুর, বরিশাল।',
        'সংশ্লিষ্ট ডিলার, উজিরপুর, বরিশাল (আদেশ পালনার্থে)।',
        'অফিস কপি।',
      ].join('\n')
    : isPakkhik
      ? [
          'ভারপ্রাপ্ত কর্মকর্তা, শিকারপুর এলএসডি, উজিরপুর, বরিশাল।',
          'অফিস কপি।',
        ].join('\n')
      : isAllocOmsTcb
        ? [
            'আঞ্চলিক খাদ্য নিয়ন্ত্রক, বরিশাল।',
            'জেলা প্রশাসক, বরিশাল (সদয় অবগতির জন্য)।',
            'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
            'উপজেলা নির্বাহী অফিসার, উজিরপুর, বরিশাল (সদয় অবগতির জন্য)।',
            'ভারপ্রাপ্ত কর্মকর্তা, শিকারপুর এলএসডি, উজিরপুর, বরিশাল।',
            'সংশ্লিষ্ট ডিলার, ......... বিক্রয় কেন্দ্র, উজিরপুর, বরিশাল (আদেশ পালনার্থে)।',
            'সংশ্লিষ্ট টিসিবি ডিলার, উজিরপুর, বরিশাল।',
            'অফিস কপি।',
          ].join('\n')
        : isAllocOmsGen || isAllocOmsSpc
          ? [
              'আঞ্চলিক খাদ্য নিয়ন্ত্রক, বরিশাল।',
              'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
              'উপজেলা নির্বাহী অফিসার, উজিরপুর, বরিশাল।',
              'ভারপ্রাপ্ত কর্মকর্তা, এলএসডি, শিকারপুর, উজিরপুর, বরিশাল।',
              'সংশ্লিষ্ট ডিলার, উজিরপুর, বরিশাল (আদেশ পালনার্থে)।',
              'অফিস কপি।',
            ].join('\n')
          : [
              'জেলা প্রশাসক, বরিশাল।',
              'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
              'উপজেলা নির্বাহী অফিসার, উজিরপুর, বরিশাল।',
              'ভারপ্রাপ্ত কর্মকর্তা, এলএসডি, শিকারপুর, উজিরপুর, বরিশাল।',
              'সংশ্লিষ্ট ডিলার / ইউনিয়ন পরিষদ চেয়ারম্যান।',
            ].join('\n');

  const defaultRecipient = isPakkhik
    ? 'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।'
    : `${officer.recvName}\n${officer.recvDesig}\n${officer.recvPlace}`;

  const defaultCopySign = isPakkhik
    ? [officer.officerDesignation, officer.officerPlace].filter(Boolean).join('\n')
    : [officer.officerName, officer.officerDesignation, officer.officerPlace]
        .filter(Boolean)
        .join('\n');

  return {
    id: item.id,
    label: item.label,
    kind: item.kind,
    govLine: officer.govLine,
    office1: officer.officeLine1,
    office2: officer.officeLine2,
    office3: officer.officeLine3,
    reportTitle: defaultReportTitle,
    subject: item.defaultSubject,
    memoPrefix: isPakkhik ? '১৩.০১.০৬৯৪.০০৭.৬৮.০২০.৫০৬' : '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
    memoLabel: isPakkhik ? 'স্মারক নং-' : 'স্মারক নংঃ ',
    dateLabel: 'তারিখঃ',
    dateSuffix: 'খ্রিঃ',
    recipientLines: defaultRecipient,
    introText: defaultIntroText,
    namePrefix: isAllocFood ? 'জনাব, ' : '',
    totalLabel: 'সর্বমোট',
    copyTitle: defaultCopyTitle,
    copyList: defaultCopyList,
    showCopyBlock: isAnyAllocOrder || isPakkhik,
    showCopyMemo: true,
    copyMemoText: isAnyAllocOrder
      ? 'স্মারক নং- ১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-{স্মারক_শেষ}'
      : isPakkhik
        ? 'স্মারক নং-{স্মারক}'
        : '',
    showCopySignature: true,
    copySignLines: defaultCopySign,
    signLines: [officer.officerName, officer.officerDesignation, officer.officerPlace]
      .filter(Boolean)
      .join('\n'),
    conditionsText: defaultConditionsText,
    hideTopMemoRow: isAnyAllocOrder,
    footerNote: '',
    orientation: item.defaultOrientation,
    marginTopMm: 10,
    marginRightMm: 10,
    marginBottomMm: 10,
    marginLeftMm: 10,
    fontSizePt: item.kind === 'register' ? 9.5 : isAnyAllocOrder ? 10 : isPakkhik ? 10 : 10.5,
    showSignature: true,
    signatureHeightPx:
      item.kind === 'register'
        ? (officer.registerSignatureHeightPx ?? 26)
        : (officer.reportSignatureHeightPx ?? 38),
    challanSignRule: 'excess_or_equal',
    columnLabels: {},
    hiddenColumns: [],
  };
}

export function createDefaultTemplatesMap(
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): Record<ReportTemplateId, ReportTemplateConfig> {
  const map = {} as Record<ReportTemplateId, ReportTemplateConfig>;
  for (const item of REPORT_TEMPLATE_CATALOG) {
    map[item.id] = createDefaultTemplate(item, officer);
  }
  return map;
}
