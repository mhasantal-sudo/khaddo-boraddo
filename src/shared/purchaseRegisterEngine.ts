import type { AccountsBill, AccountsDataBundle, AccountsSector } from '../types/allocation';
import { bnToEnDigits, normalizeAccountsDateStr, toBnDigits } from './bnUtils';
import {
  SAL_CODE_SET,
  accNum,
  buildNotesPrefixMap,
  isSalaryBillRecord,
  k2,
} from './accountsEngine';

export const PURCHASE_REG_NOTES_PREFIX = 'purchreg:';

const PRIORITY_PURCHASE_SECTOR_CODES = ['3255101', '3255105', '3255104', '3211117'];

export interface PurchaseRegisterSectorOption {
  code: string;
  name: string;
  billCount: number;
  memoCount: number;
  totalAmount: number;
  productCount: number;
}

export interface PurchaseRegisterMemoColumn {
  slotIndex: number; // 0..N-1
  colKey: string; // unique key per memo (or bill fallback)
  headerLabel: string; // উৎস ও মেমো-১ .. N
  billId: string | null;
  sourceName: string; // দোকান/সরবরাহকারী/প্রাপক
  memoNo: string;
  memoDate: string;
  totalAmt: number;
}

export interface PurchaseRegisterCellEntry {
  colKey: string;
  billId: string;
  qty: number;
  unit: string;
  amt: number;
  hasExplicitQty: boolean;
  hasOverrideQty: boolean;
}

export interface PurchaseRegisterProductRow {
  sl: number;
  productKey: string;
  productName: string;
  unit: string;
  cellsBySlot: Array<PurchaseRegisterCellEntry | null>;
  totalQty: number;
  usedQty: number;
  unusedQty: number;
  hasSavedUsedOverride: boolean;
  totalAmt: number;
}

export interface PurchaseRegisterSheetData {
  fy: string;
  code: string;
  sectorName: string;
  memoColumns: PurchaseRegisterMemoColumn[];
  rows: PurchaseRegisterProductRow[];
  grandTotalQty: number;
  grandUsedQty: number;
  grandUnusedQty: number;
  grandTotalAmt: number;
  billCount: number;
  memoCount: number;
}

export function formatQtyBn(val: number): string {
  const rounded = k2(val);
  if (Math.abs(rounded) < 0.0001) return toBnDigits('0');
  if (Number.isInteger(rounded)) return toBnDigits(String(rounded));
  return toBnDigits(rounded.toFixed(2).replace(/\.?0+$/, ''));
}

export function normalizeProductKey(name: string): string {
  return bnToEnDigits(String(name || ''))
    .trim()
    .toLowerCase()
    .replace(/মনোহরি/g, 'মনোহারী')
    .replace(/স্টাম্প/g, 'স্ট্যাম্প')
    .replace(/[।,:\-–—/|()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function usedNoteKey(code: string, productKey: string): string {
  return `used::${bnToEnDigits(code).trim()}::${productKey}`;
}

export function memoQtyOverrideNoteKey(code: string, colKey: string, productKey: string): string {
  return `qty::${bnToEnDigits(code).trim()}::${colKey}::${productKey}`;
}

const QTY_UNIT_WORDS =
  'রিম|টি|টা|পিস|বক্স|প্যাকেট|বোতল|ডজন|সেট|কপি|বস্তা|কেজি|গ্রাম|লিটার|মিটার|টিন|কার্টন|পাতা|মাস|বার|জন|জোড়া|জোড়া|গজ|ফুট|সিট|শিট|প্যাক|জার|ডিব্বা|pcs|pc|box|rim|ream|pkt|packet|set|bottle|copy|unit|nos|kg|ltr|month|months';

const QTY_UNIT_RE = new RegExp(
  `(\\d+(?:\\.\\d+)?)\\s*(${QTY_UNIT_WORDS})(?=\\s|[।,)/\\-]|$)`,
  'i'
);

const BN_WORD_QTY_MAP: ReadonlyArray<readonly [RegExp, number, string]> = [
  [/(?:একটি|একটা|এক\s*টি|এক\s*টা)(?=\s|[।,)/\-]|$)/i, 1, 'টি'],
  [/(?:দুইটি|দুইটা|দুটি|দুটো|দুটা|দু['’]?টি|দু['’]?টা)(?=\s|[।,)/\-]|$)/i, 2, 'টি'],
  [/(?:তিনটি|তিনটা|তিন\s*টি)(?=\s|[।,)/\-]|$)/i, 3, 'টি'],
  [/(?:চারটি|চারটা|চার\s*টি)(?=\s|[।,)/\-]|$)/i, 4, 'টি'],
  [/(?:পাঁচটি|পাঁচটা|পাচটি|পাচটা)(?=\s|[।,)/\-]|$)/i, 5, 'টি'],
  [/(?:ছয়টি|ছয়টা|ছয়টি|ছয়টা)(?=\s|[।,)/\-]|$)/i, 6, 'টি'],
  [/(?:সাতটি|সাতটা)(?=\s|[।,)/\-]|$)/i, 7, 'টি'],
  [/(?:আটটি|আটটা)(?=\s|[।,)/\-]|$)/i, 8, 'টি'],
  [/(?:নয়টি|নয়টা|নয়টি|নয়টা)(?=\s|[।,)/\-]|$)/i, 9, 'টি'],
  [/(?:দশটি|দশটা)(?=\s|[।,)/\-]|$)/i, 10, 'টি'],
];

const MEMO_NO_GLOBAL_RE = new RegExp(
  `(?:^|[\\s(,;:\\-])(?:ক্যাশ\\s*)?(?:মেমো|ভাউচার|বিল|চালান|ইনভয়েস|ইনভয়েস|স্মারক)\\s*(?:নং|নম্বর|নং-|নং:|#)?\\s*[:.\\-–]?\\s*([A-Za-z0-9০-৯][A-Za-z0-9০-৯\\-/]{0,24})(?!\\s*(?:${QTY_UNIT_WORDS}|টাকা|\\/-))`,
  'gi'
);

const DATE_WITH_LABEL_RE =
  /(?:তারিখ|তাং|তাং-|তাং:|date|dt)\s*[:.\-–]?\s*([০-৯0-9]{1,4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4})/i;

const STANDALONE_DATE_RE =
  /(?:^|[\s(,;:\-])([০-৯0-9]{1,2}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4}|[০-৯0-9]{4}-[০-৯0-9]{1,2}-[০-৯0-9]{1,2})(?=$|[\s),;।:\-])/;

const SHOP_SUFFIX_KEYWORDS =
  'টেকনোলজি|টেকনোলজিস|কম্পিউটার্স|কম্পিউটারস|কম্পিউটার\\s*সিস্টেম(?:স)?|কম্পিউটার\\s*সিটি|কম্পিউটার\\s*জোন|কম্পিউটার\\s*পয়েন্ট|কম্পিউটার\\s*ওয়ার্ল্ড|কম্পিউটার|আইটি\\s*সল্যুশন(?:স)?|নেটওয়ার্ক(?:\\s*ইন্টারনেট\\s*সেবা)?|নেটওয়ার্ক(?:\\s*ইন্টারনেট\\s*সেবা)?|ইন্টারনেট\\s*সেবা|ব্রডব্যান্ড|আইএসপি|সিল\\s*ঘর|সীল\\s*ঘর|স্টোর(?:স)?|এন্টারপ্রাইজ|লাইব্রেরী|লাইব্রেরি|ট্রেডার্স|প্রিন্টার্স|ইলেকট্রনিক্স|হার্ডওয়্যার|এজেন্সী|এজেন্সি|কর্পোরেশন|সাপ্লায়ার্স|টেলিকম|ভান্ডার|মেশিনারিজ|বুক\\s*ডিপো|ট্রেডিং|সার্ভিস(?:েস)?|বিপণি|বিতান';

const MESARS_VENDOR_RE = new RegExp(
  `(?:মেসার্স|M\\/s\\.?)\\s+([\\u0980-\\u09FFA-Za-z0-9.\\-\\s]{2,55}?)(?=\\s*(?:হতে|থেকে|হইতে|এর\\s*নিকট|,|;|\\(|\\)|।|\\n|$))`,
  'i'
);

const FROM_VENDOR_RE =
  /([^\n,;()।]{3,65}?)\s+(?:হতে|থেকে|হইতে|এর\s*নিকট\s*(?:হতে|থেকে))(?=\s|[,;()।]|$)/i;

const SUFFIX_VENDOR_RE = new RegExp(
  `([^\\n,;()।]{2,55}?(?:${SHOP_SUFFIX_KEYWORDS}))(?:র|ের|য়ের)?(?=\\s*(?:হতে|থেকে|হইতে|এর|,|;|\\(|\\)|।|\\n|$))`,
  'i'
);

const BOILERPLATE_PREFIX_PATTERNS: RegExp[] = [
  /^[০-৯0-9]{1,2}[.)]\s*/,
  /^(?:অত্র\s*(?:কার্যালয়ের|কার্যালয়ের|অফিসের|দপ্তরের)\s*)/i,
  /^(?:দাপ্তরিক\s*কাজের\s*জন্য\s*)/i,
  /^(?:সরকারি\s*কাজের\s*জন্য\s*)/i,
  /^(?:অফিসের\s*কাজের\s*জন্য\s*)/i,
  /^(?:যাবতীয়\s*কাজের\s*(?:জন্য\s*)?|যাবতীয়\s*কাজের\s*(?:জন্য\s*)?|যত\s*কাজের\s*(?:জন্য\s*)?)/i,
  /^(?:জরুরি\s*ভিত্তিতে\s*)/i,
  /^(?:প্রয়োজনীয়\s*|প্রয়োজনীয়\s*|নিত্যপ্রয়োজনীয়\s*|নিত্যপ্রয়োজনীয়\s*)/i,
  /^(?:ব্যবহারের\s*জন্য\s*)/i,
  /^(?:ক্রয়কৃত\s*|ক্রয়কৃত\s*)/i,
  /^(?:হতে|থেকে|হইতে)\s+/i,
  /^(?:এবং|ও|তাছাড়া|তাছাড়া)\s+/i,
];

function stripLeadingBoilerplate(text: string): string {
  let s = String(text || '').trim();
  let changed = true;
  while (changed) {
    changed = false;
    for (const rx of BOILERPLATE_PREFIX_PATTERNS) {
      const next = s.replace(rx, '').trim();
      if (next !== s) {
        s = next;
        changed = true;
      }
    }
  }
  return s.replace(/^[,.\-–—:;\s]+/, '').trim();
}

function looksLikeDateString(val: string): boolean {
  const s = bnToEnDigits(val).trim();
  return (
    /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(s) ||
    /^\d{4}[./-]\d{1,2}[./-]\d{1,2}$/.test(s)
  );
}

function isSmartNetworkMatch(text: string): boolean {
  const s = String(text || '').toLowerCase();
  return (
    s.includes('স্মার্ট নেটওয়ার্ক') ||
    s.includes('স্মার্ট নেটওয়ার্ক') ||
    s.includes('smart network')
  );
}

function normalizeInternetSourceName(rawSource: string, sectorContextText = ''): string {
  const s = String(rawSource || '').trim();
  if (isSmartNetworkMatch(s) || (!s && isSmartNetworkMatch(sectorContextText))) {
    return 'স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা';
  }
  return s;
}

function extractAllMemoNosFromText(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const addMemo = (cand: string) => {
    const clean = String(cand || '').replace(/[.,;)]+$/, '').trim();
    if (!clean || looksLikeDateString(clean)) return;
    const k = bnToEnDigits(clean).toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  };

  // Detect multi-number lists right after a single memo header e.g. "মেমো নং- ১০১, ১০২, ১০৩"
  const listRe = new RegExp(
    `(?:^|[\\s(,;:\\-])(?:ক্যাশ\\s*)?(?:মেমো|ভাউচার|বিল|চালান|ইনভয়েস|ইনভয়েস|স্মারক)\\s*(?:নং|নম্বর|নং-|নং:|#)?\\s*[:.\\-–]?\\s*([A-Za-z0-9০-৯][A-Za-z0-9০-৯\\-/]*(?:\\s*,\\s*[A-Za-z0-9০-৯][A-Za-z0-9০-৯\\-/]*)+)(?!\\s*(?:${QTY_UNIT_WORDS}|টাকা|\\/-))`,
    'gi'
  );
  let lm: RegExpExecArray | null;
  while ((lm = listRe.exec(text)) !== null) {
    const tokens = String(lm[1] || '')
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    for (const tok of tokens) {
      if (/^[A-Za-z0-9০-৯\-/]{1,24}$/.test(tok) && !looksLikeDateString(tok)) {
        addMemo(tok);
      }
    }
  }

  MEMO_NO_GLOBAL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = MEMO_NO_GLOBAL_RE.exec(text)) !== null) {
    addMemo(m[1] || '');
  }

  if (out.length === 0) {
    const fallback = /(?:^|[\s(])নং\s*[:.\-–]?\s*([A-Za-z0-9০-৯][A-Za-z0-9০-৯\-/]{1,20})/i.exec(text);
    if (fallback?.[1]) {
      addMemo(fallback[1]);
    }
  }
  return out;
}

function extractMemoNoFromText(text: string): string {
  return extractAllMemoNosFromText(text)[0] || '';
}

function extractDateFromText(text: string): string {
  const labeled = DATE_WITH_LABEL_RE.exec(text);
  if (labeled?.[1]) {
    return normalizeAccountsDateStr(labeled[1]);
  }
  const standalone = STANDALONE_DATE_RE.exec(text);
  if (standalone?.[1]) {
    return normalizeAccountsDateStr(standalone[1]);
  }
  return '';
}

function cleanVendorName(raw: string): string {
  let s = String(raw || '').trim();
  // Drop any leading purpose or transition phrase before the shop name
  s = s.replace(
    /^.*?(?:কাজের\s*(?:ব্যবহারের\s*)?জন্য|ব্যবহারের\s*জন্য|কার্যালয়ের\s*জন্য|কার্যালয়ের\s*জন্য|অফিসের\s*জন্য|ক্রয়ের\s*জন্য|ক্রয়ের\s*জন্য|ক্রয়\s*বাবদ|ক্রয়\s*বাবদ|সরবরাহ\s*বাবদ|বাবদ|জন্য|তারপর|পরে|এবং)\s*[:.\-–—]*\s+/i,
    ''
  );
  s = stripLeadingBoilerplate(s);
  s = s
    .replace(/^(?:নগদ|বাকি|সরাসরি)\s+/i, '')
    .replace(/\s*(?:হতে|থেকে|হইতে|এর\s*নিকট).*$/i, '')
    .replace(/(?:র|ের|য়ের)$/i, (match, _offset, full) => {
      // Only strip possessive suffix when attached to known vendor words like টেকনোলজির -> টেকনোলজি, কম্পিউটারসের -> কম্পিউটারস
      const stem = full.slice(0, full.length - match.length);
      if (/(?:টেকনোলজি|কম্পিউটারস|কম্পিউটার্স|কম্পিউটার|স্টোর|লাইব্রেরী|লাইব্রেরি|ট্রেডার্স|এন্টারপ্রাইজ|সিস্টেম)$/i.test(stem)) {
        return '';
      }
      return match;
    })
    .replace(/[।,:;.\-–]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(?:মালামাল|পণ্য|কম্পিউটার\s*সামগ্রী|মনোহারী|অন্যান্য\s*মনোহারী|সীল\s*ও\s*স্ট্যাম্প|স্ট্যাম্প\s*ও\s*সিল)$/i.test(s)) {
    return '';
  }
  return normalizeInternetSourceName(s);
}

function extractVendorFromSingleSentence(cleanedForVendor: string): string {
  if (isSmartNetworkMatch(cleanedForVendor)) {
    return 'স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা';
  }

  const mesarsMatch = MESARS_VENDOR_RE.exec(cleanedForVendor);
  if (mesarsMatch?.[1]) {
    const v = cleanVendorName(`মেসার্স ${mesarsMatch[1]}`);
    if (v.length >= 4) return v;
  }

  const fromMatch = FROM_VENDOR_RE.exec(cleanedForVendor);
  if (fromMatch?.[1]) {
    const v = cleanVendorName(fromMatch[1]);
    if (v.length >= 3 && v.length <= 55) return v;
  }

  const suffixMatch = SUFFIX_VENDOR_RE.exec(cleanedForVendor);
  if (suffixMatch?.[1]) {
    const v = cleanVendorName(suffixMatch[1]);
    if (v.length >= 3 && v.length <= 55) return v;
  }

  return '';
}

function extractSourceNameFromText(text: string): string {
  const cleanedForVendor = text
    .replace(/\([^)]*(?:মেমো|ভাউচার|তাং|তারিখ|টাকা|\/-)[^)]*\)/gi, ' ')
    .replace(/(?:^|[\s(,;:\-])(?:ক্যাশ\s*)?(?:মেমো|ভাউচার|বিল|চালান|ইনভয়েস|ইনভয়েস|স্মারক)\s*(?:নং|নম্বর|নং-|নং:|#)?\s*[:.\-–]?\s*[A-Za-z0-9০-৯\-/]+/gi, ' ')
    .replace(/(?:তারিখ|তাং|date|dt)\s*[:.\-–]?\s*[০-৯0-9]{1,4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4}/gi, ' ')
    .trim();

  // If multiple sentences exist in one clause (e.g. "...। তারপর গ্রিন টেকনোলজি থেকে ... (মেমো-১৩৯১)"),
  // check from the LAST sentence backward so the vendor closest to this clause's memo wins.
  const sentences = cleanedForVendor
    .split(/[।\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (let i = sentences.length - 1; i >= 0; i--) {
    const v = extractVendorFromSingleSentence(sentences[i]);
    if (v) return v;
  }

  return extractVendorFromSingleSentence(cleanedForVendor);
}

function splitMultiTokenList(raw: string): string[] {
  const s = String(raw || '').trim();
  if (!s) return [];
  return s
    .split(/[,;।\n]+|\s+ও\s+|\s*&\s*|\s+\/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
}

/**
 * Splits a single TR-21 item description into separate memo clauses when
 * multiple distinct cash memos / voucher numbers appear inside one textarea.
 */
function splitDescIntoMemoClauses(desc: string): string[] {
  const raw = String(desc || '').trim();
  if (!raw) return [];

  // 1) Split on newlines, semicolons, or Bengali sentence dari (।) if 2+ segments carry a memo number
  const lineParts = raw
    .split(/\r?\n+|;+|।\s*/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lineParts.length > 1) {
    const memoLines = lineParts.filter((l) => Boolean(extractMemoNoFromText(l)));
    if (memoLines.length >= 2) {
      // If a leading sentence has no memo (pure preamble), attach/fold it or return memo-bearing parts cleanly
      if (memoLines.length === lineParts.length) {
        return lineParts;
      }
      const merged: string[] = [];
      let pendingPreamble = '';
      for (const seg of lineParts) {
        if (extractMemoNoFromText(seg)) {
          merged.push(pendingPreamble ? `${pendingPreamble} ${seg}` : seg);
          pendingPreamble = '';
        } else if (merged.length > 0) {
          merged[merged.length - 1] = `${merged[merged.length - 1]} ${seg}`;
        } else {
          pendingPreamble = pendingPreamble ? `${pendingPreamble} ${seg}` : seg;
        }
      }
      if (merged.length >= 2) {
        return merged;
      }
    }
  }

  // 2) Split on numbered markers like "১) ... ২) ..." or "1. ... 2. ..." if 2+ segments carry a memo
  const numberedParts = raw
    .split(/(?:^|[\s।,;])(?=[০-৯0-9]{1,2}[.)]\s+)/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (numberedParts.length > 1) {
    const memoNumbered = numberedParts.filter((p) => Boolean(extractMemoNoFromText(p)));
    if (memoNumbered.length >= 2) {
      return numberedParts;
    }
  }

  // 3) Count inline memo occurrences
  MEMO_NO_GLOBAL_RE.lastIndex = 0;
  const matches: Array<{ index: number; end: number }> = [];
  let m: RegExpExecArray | null;
  while ((m = MEMO_NO_GLOBAL_RE.exec(raw)) !== null) {
    if (m[1] && !looksLikeDateString(m[1])) {
      matches.push({ index: m.index, end: m.index + m[0].length });
    }
  }

  if (matches.length <= 1) {
    return [raw];
  }

  // Check if the first memo appears at the very start (prefix memo style) vs after vendor/product (suffix style)
  const prefixBeforeFirst = stripTr21NarrativeToProductText(raw.slice(0, matches[0].index));
  const isPrefixMemoStyle =
    prefixBeforeFirst.replace(/[()[\]{}\s,.:;-]/g, '').length < 3;

  const clauses: string[] = [];
  let cursor = 0;

  if (isPrefixMemoStyle) {
    for (let i = 1; i < matches.length; i++) {
      let splitAt = matches[i].index;
      const lookBack = raw.slice(cursor, splitAt);
      const sepMatch = /[,।;\n]\s*(?:ক্যাশ\s*)?$/i.exec(lookBack);
      if (sepMatch) {
        splitAt -= sepMatch[0].length;
        const slice = raw.slice(cursor, splitAt).trim();
        if (slice) clauses.push(slice);
        cursor = splitAt + sepMatch[0].replace(/(?:ক্যাশ\s*)$/i, '').length;
      } else {
        const slice = raw.slice(cursor, splitAt).trim();
        if (slice) clauses.push(slice);
        cursor = splitAt;
      }
    }
  } else {
    for (let i = 0; i < matches.length - 1; i++) {
      const cur = matches[i];
      const next = matches[i + 1];
      const beforeCur = raw.slice(cursor, cur.index);
      const openParens = (beforeCur.match(/\(/g) || []).length - (beforeCur.match(/\)/g) || []).length;
      const afterText = raw.slice(cur.end, next.index);

      let tailLen = 0;
      if (openParens > 0) {
        const closeIdx = afterText.indexOf(')');
        if (closeIdx !== -1) {
          const rest = afterText.slice(closeIdx + 1);
          const punct = /^[\s,।;]*/.exec(rest);
          tailLen = closeIdx + 1 + (punct ? punct[0].length : 0);
        }
      } else {
        const dateTail =
          /^(?:\s*[,।;\-–]?\s*(?:তারিখ|তাং|date|dt)?\s*[:.\-–]?\s*[০-৯0-9]{1,4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4})?[\s),।;]*/i.exec(
            afterText
          );
        tailLen = dateTail ? dateTail[0].length : 0;
      }

      const candidateEnd = cur.end + tailLen;
      if (candidateEnd < next.index) {
        const slice = raw.slice(cursor, candidateEnd).trim();
        if (slice) clauses.push(slice);
        cursor = candidateEnd;
      }
    }
  }

  const tail = raw.slice(cursor).trim();
  if (tail) clauses.push(tail);

  return clauses.length > 0 ? clauses : [raw];
}

function stripNonQtyNumbersForInference(raw: string): string {
  return bnToEnDigits(raw)
    .replace(/\b\d{1,2}[./-]\d{1,2}[./-]\d{2,4}\b/g, ' ')
    .replace(/\b\d{4}[./-]\d{1,2}[./-]\d{1,2}\b/g, ' ')
    .replace(
      /(?:^|[\s(,;:\-])(?:ক্যাশ\s*)?(?:মেমো|স্মারক|বিল|ভাউচার|হিসাব|মিটার|টোকেন|কোড|চালান|ইনভয়েস|ইনভয়েস)\s*(?:নং|নম্বর|#)?\s*[:.\-–]?\s*[A-Za-z0-9.\-/]+/gi,
      ' '
    )
    .replace(/\d+(?:,\d{3})*(?:\.\d+)?\s*(?:\/-|\s*টাকা|tk|taka|bdt)/gi, ' ');
}

/**
 * Strips TR-21 narrative boilerplate, shop names, memo numbers, dates, amounts, and quantities
 * so ONLY clean, concise product names remain for the Purchase Register.
 */
function cleanParentheticalMetadata(raw: string): string {
  return raw.replace(/\(([^)]*)\)/g, (_full, inner: string) => {
    const content = String(inner || '').trim();
    const looksLikeProductList =
      /(?:,|ও|এবং)/.test(content) &&
      /(?:একটি|একটা|দুইটি|দুইটা|দুটা|তিনটি|তিনটা|টি|টা|রিম|বক্স|প্যাকেট)/.test(content);
    if (looksLikeProductList) {
      // Preserve product list inside parentheses while stripping memo/date/amount tags inside it
      return ` ${content
        .replace(
          /(?:^|[\s,;:\-])(?:ক্যাশ\s*)?(?:মেমো|ভাউচার|বিল|চালান|ইনভয়েস|ইনভয়েস|স্মারক)\s*(?:নং|নম্বর|#)?\s*[:.\-–]?\s*[A-Za-z0-9০-৯.\-/]+/gi,
          ' '
        )
        .replace(/(?:তারিখ|তাং|date|dt)\s*[:.\-–]?\s*[০-৯0-9]{1,4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4}/gi, ' ')
        .replace(/(?:সর্বমোট|মোট\s*টাকা|মোট)?\s*[০-৯0-9,]+(?:\.[০-৯0-9]+)?\s*(?:\/-|\s*টাকা|tk|taka|bdt)/gi, ' ')} `;
    }
    if (/(?:মেমো|ভাউচার|তাং|তারিখ|টাকা|হিসাব|মিটার|কোড|বিল|\/-)/i.test(content)) {
      return ' ';
    }
    return ` (${content}) `;
  });
}

function stripTr21NarrativeToProductText(raw: string, extractedVendor?: string): string {
  let s = String(raw || '').trim();
  if (!s) return '';

  // Clean parenthetical metadata without deleting product lists wrapped in (...)
  s = cleanParentheticalMetadata(s);

  // Remove explicit memo/date/amount segments outside parentheses
  s = s.replace(
    /(?:^|[\s(,;:\-])(?:ক্যাশ\s*)?(?:মেমো|স্মারক|ভাউচার|বিল|চালান|ইনভয়েস|ইনভয়েস|কোড)\s*(?:নং|নম্বর|#)?\s*[:.\-–]?\s*[A-Za-z0-9০-৯.\-/]+(?:\s*,\s*[A-Za-z0-9০-৯\-/]+)*/gi,
    ' '
  );
  s = s.replace(
    /(?:তারিখ|তাং|date|dt)\s*[:.\-–]?\s*[০-৯0-9]{1,4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4}/gi,
    ' '
  );
  s = s.replace(
    /(?:^|[\s(,;:\-])(?:[০-৯0-9]{1,2}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{2,4}|[০-৯0-9]{4}[./\-][০-৯0-9]{1,2}[./\-][০-৯0-9]{1,2})(?=$|[\s),;।:\-])/g,
    ' '
  );
  s = s.replace(
    /(?:সর্বমোট|মোট\s*টাকা|মোট)?\s*[০-৯0-9,]+(?:\.[০-৯0-9]+)?\s*(?:\/-|\s*টাকা|tk|taka|bdt)/gi,
    ' '
  );

  // Remove "মেসার্স ... হতে/থেকে" or "<vendor> হতে/থেকে"
  if (extractedVendor) {
    const escaped = extractedVendor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(
      new RegExp(`(?:মেসার্স\\s+)?${escaped}(?:র|ের|য়ের)?\\s*(?:এর\\s*নিকট\\s*)?(?:হতে|থেকে|হইতে)?`, 'gi'),
      ' '
    );
  }
  s = s.replace(
    /(?:মেসার্স|M\/s\.?)\s+[\u0980-\u09FFA-Za-z0-9.\-\s]{2,55}?(?:হতে|থেকে|হইতে|এর\s*নিকট\s*(?:হতে|থেকে))/gi,
    ' '
  );
  s = s.replace(
    /[^\n,;()।]{2,60}?(?:এর\s*নিকট\s*)?(?:হতে|থেকে|হইতে)(?=\s|[,;।]|$)/gi,
    ' '
  );

  // Strip purpose & payment boilerplate WITHOUT deleting products that appear after "বাবদ" or ":"!
  s = s
    .replace(/অত্র\s*(?:কার্যালয়ের|কার্যালয়ের|অফিসের|দপ্তরের)/gi, ' ')
    .replace(
      /(?:দাপ্তরিক|সরকারি|অফিসের|যাবতীয়|যাবতীয়|সকল|যত|প্রয়োজনীয়|প্রয়োজনীয়|নিত্যপ্রয়োজনীয়|নিত্যপ্রয়োজনীয়|বিভিন্ন)?\s*কাজের\s*(?:ব্যবহারের\s*)?(?:জন্য|নিমিত্তে)?/gi,
      ' '
    )
    .replace(
      /(?:প্রিন্টার(?:ের)?|ফটোকপি\s*মেশিন(?:ের)?|কম্পিউটার(?:ের)?|অফিস)\s*(?:ব্যবহারের\s*)?জন্য/gi,
      ' '
    )
    .replace(
      /(?:কম্পিউটার\s*সামগ্রী|অন্যান্য\s*মনোহারী|মনোহারী\s*সামগ্রী|সীল\s*ও\s*স্ট্যাম্প|সিল\s*ও\s*স্ট্যাম্প|স্ট্যাম্প\s*ও\s*সিল|সীল\s*ও\s*স্টাম্প|মনোহারী|মালামাল|পণ্য\s*সামগ্রী)\s*(?:(?:মালামাল\s*)?(?:ক্রয়|ক্রয়|সরবরাহ|মেরামত|সংগ্রহ|প্রদান)?\s*(?:কাজের\s*)?(?:বিল\s*)?বাবদ\s*[:.\-–—]*|(?:যথা\s*:?|:|-|–)+)/gi,
      ' '
    )
    .replace(/(?:জরুরি\s*ভিত্তিতে|বিভিন্ন\s*প্রকার(?:ের)?|প্রয়োজনীয়|প্রয়োজনীয়|ব্যবহারের\s*জন্য|ক্রয়কৃত|ক্রয়কৃত)/gi, ' ')
    .replace(
      /(?:মালামাল\s*)?(?:ক্রয়|ক্রয়|সরবরাহ|মেরামত|সংগ্রহ|প্রদান)?\s*(?:কাজের\s*)?(?:বিল\s*)?বাবদ\s*[:.\-–—]*/gi,
      ' '
    )
    .replace(/(?:^|\s)(?:ক্রয়|ক্রয়|সরবরাহ|বাবদ|তারপর)(?=$|\s|[,।;:])/gi, ' ');

  s = stripLeadingBoilerplate(s);
  s = s.replace(/[।:;]+$/g, '').replace(/\s+/g, ' ').trim();
  return s;
}

/**
 * Canonicalizes product variants into clean Purchase Register product names so identical
 * products across memos (e.g. টোনার, টোনার প্রিন্টেক্স ৪২৬, টোনার ট্রাস্ট ২২৬এ) merge into one row,
 * while keeping distinct products (e.g. সীল প্যাড, একাউন্ট পেই সীল, কালি) separate.
 */
export function canonicalizeProductName(rawProduct: string): string {
  let s = String(rawProduct || '')
    .replace(/^[০-৯0-9]+[.)\-]\s*/, '')
    .replace(/^[•\-–*]\s*/, '')
    .replace(/\([^)]*$/g, '')
    .replace(/^[^(]*\)/g, '')
    .replace(/[()[\]{}।,:;.\-–]+$/g, '')
    .replace(/^[()[\]{}।,:;.\-–]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!s) return '';

  // Remove inline qty/unit markers while preserving original Bengali/English digits in product names (e.g. এ৪ কাগজ)
  const enTest = stripNonQtyNumbersForInference(s);
  const unitHit = QTY_UNIT_RE.exec(enTest);
  if (unitHit) {
    const unitEsc = unitHit[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const bnAndEnNum = unitHit[1]
      .split('')
      .map((ch) => (/\d/.test(ch) ? `[${ch}${toBnDigits(ch)}]` : ch.replace('.', '\\.')))
      .join('');
    s = s
      .replace(
        new RegExp(`(?:^|[-–:\\s(]+)${bnAndEnNum}\\s*${unitEsc}(?=$|[\\s).,।;:\\-])`, 'gi'),
        ' '
      )
      .replace(/\s+/g, ' ')
      .trim();
  }
  for (const [wordRe] of BN_WORD_QTY_MAP) {
    s = s.replace(wordRe, ' ').replace(/\s+/g, ' ').trim();
  }

  s = stripLeadingBoilerplate(s).replace(/[-–,:;।(]+$/, '').trim();
  if (!s) return '';

  const lowerBn = bnToEnDigits(s).toLowerCase();

  // Canonical computer & internet service product merges (so variants combine cleanly)
  if ((lowerBn.includes('টোনার') || lowerBn.includes('toner')) && !lowerBn.includes('রিফিল পাউডার')) {
    return 'টোনার';
  }
  if (lowerBn.includes('মাউস') || lowerBn.includes('mouse')) {
    return 'মাউস';
  }
  if (
    lowerBn.includes('কিবোর্ড') ||
    lowerBn.includes('কী-বোর্ড') ||
    lowerBn.includes('কী বোর্ড') ||
    lowerBn.includes('keyboard')
  ) {
    return 'কিবোর্ড';
  }
  if (
    lowerBn.includes('পেনড্রাইভ') ||
    lowerBn.includes('পেন ড্রাইভ') ||
    lowerBn.includes('pendrive') ||
    lowerBn.includes('pen drive')
  ) {
    return 'পেনড্রাইভ';
  }
  if (lowerBn.includes('কার্টিজ') || lowerBn.includes('কার্ট্রিজ') || lowerBn.includes('cartridge')) {
    return 'কার্টিজ';
  }
  if (
    lowerBn.includes('ইন্টারনেট') ||
    lowerBn.includes('internet') ||
    lowerBn.includes('ব্রডব্যান্ড')
  ) {
    return 'ইন্টারনেট সেবা';
  }

  // Strip trailing standalone alphanumeric model codes (e.g., "426", "226A") if a Bengali base noun precedes it
  s = s.replace(/\s+(?:[A-Za-z]{0,3}\d{2,4}[A-Za-z]{0,2}|[০-৯]{2,4}[অ-হA-Za-z]?)$/g, '').trim();

  return s || String(rawProduct || '').trim();
}

function extractQtyAndUnitFromSegment(
  segment: string,
  explicitQty?: number,
  explicitUnit?: string,
  isSingleProductInItem = true
): { qty: number; unit: string; hasExplicitQty: boolean } {
  const cleanExplicitUnit = String(explicitUnit || '').trim();
  const numExplicit = accNum(explicitQty);

  const stripped = stripNonQtyNumbersForInference(segment);
  const digitMatch = QTY_UNIT_RE.exec(stripped);
  if (digitMatch) {
    const parsedQty = k2(Number(digitMatch[1]));
    if (parsedQty > 0) {
      return {
        qty: numExplicit > 0 && isSingleProductInItem ? k2(numExplicit) : parsedQty,
        unit: cleanExplicitUnit || digitMatch[2],
        hasExplicitQty: numExplicit > 0 && isSingleProductInItem,
      };
    }
  }

  for (const [wordRe, val, defUnit] of BN_WORD_QTY_MAP) {
    if (wordRe.test(segment)) {
      return {
        qty: numExplicit > 0 && isSingleProductInItem ? k2(numExplicit) : val,
        unit: cleanExplicitUnit || defUnit,
        hasExplicitQty: numExplicit > 0 && isSingleProductInItem,
      };
    }
  }

  // Check for trailing/standalone small quantity after dash/colon like "মাউস - ২" or "টোনার (৩)"
  const parenNum = /\(([০-৯0-9]{1,4})\)/.exec(bnToEnDigits(segment));
  if (parenNum?.[1]) {
    const q = k2(Number(parenNum[1]));
    if (q > 0 && q < 10000) {
      return {
        qty: numExplicit > 0 && isSingleProductInItem ? k2(numExplicit) : q,
        unit: cleanExplicitUnit,
        hasExplicitQty: numExplicit > 0 && isSingleProductInItem,
      };
    }
  }

  if (numExplicit > 0 && isSingleProductInItem) {
    return {
      qty: k2(numExplicit),
      unit: cleanExplicitUnit,
      hasExplicitQty: true,
    };
  }

  return {
    qty: 1,
    unit: cleanExplicitUnit,
    hasExplicitQty: false,
  };
}

function splitClauseIntoProductParts(
  cleanedText: string,
  fallbackTitle: string,
  totalAmt: number,
  explicitQty?: number,
  explicitUnit?: string
): Array<{ name: string; qty: number; unit: string; amt: number; hasExplicitQty: boolean }> {
  const text = cleanedText.trim();
  if (!text) {
    const fallbackName = canonicalizeProductName(fallbackTitle) || 'দাপ্তরিক পণ্য/সেবা';
    const q = accNum(explicitQty) > 0 ? k2(accNum(explicitQty)) : 1;
    return [
      {
        name: fallbackName,
        qty: q,
        unit: String(explicitUnit || '').trim(),
        amt: k2(totalAmt),
        hasExplicitQty: accNum(explicitQty) > 0,
      },
    ];
  }

  // Split multi-product lists separated by `,`, `;`, `।`, newlines, numbered bullets, `ও`, `এবং`, `+`
  const rawParts = text
    .split(/\s*(?:\r?\n+|,|;|।\s*|(?:^|\s)[০-৯0-9]{1,2}[.)]\s+|(?:\s+ও\s+)|(?:\s+এবং\s+)|\s*\+\s*)\s*/)
    .map((p) => p.trim())
    .filter(Boolean);

  // Only keep multi-part split if parts actually look like products (not short fragments like "ক")
  const parts = rawParts.length > 1 && rawParts.every((p) => p.length >= 2) ? rawParts : [text];
  const isSingle = parts.length === 1;

  const out: Array<{ name: string; qty: number; unit: string; amt: number; hasExplicitQty: boolean }> = [];
  parts.forEach((part, idx) => {
    const qInfo = extractQtyAndUnitFromSegment(part, explicitQty, explicitUnit, isSingle);
    const name = canonicalizeProductName(part);
    if (!name) return;
    out.push({
      name,
      qty: qInfo.qty,
      unit: qInfo.unit,
      amt: idx === 0 ? k2(totalAmt) : 0,
      hasExplicitQty: qInfo.hasExplicitQty,
    });
  });

  if (out.length === 0) {
    const fallbackName = canonicalizeProductName(text) || canonicalizeProductName(fallbackTitle) || 'দাপ্তরিক পণ্য/সেবা';
    const q = accNum(explicitQty) > 0 ? k2(accNum(explicitQty)) : 1;
    out.push({
      name: fallbackName,
      qty: q,
      unit: String(explicitUnit || '').trim(),
      amt: k2(totalAmt),
      hasExplicitQty: accNum(explicitQty) > 0,
    });
  }

  return out;
}

interface ExtractedMemoLine {
  colKey: string;
  billId: string;
  sourceName: string;
  memoNo: string;
  memoDate: string;
  amt: number;
  products: Array<{ name: string; qty: number; unit: string; amt: number; hasExplicitQty: boolean }>;
}

function normalizeVendorKey(sourceName: string): string {
  return normalizeProductKey(
    String(sourceName || '').replace(/^(?:মেসার্স|M\/s\.?)\s+/i, '')
  );
}

function buildMemoColumnKey(memoNo: string, sourceName: string, billId: string): string {
  const cleanMemo = bnToEnDigits(memoNo).trim().toLowerCase().replace(/\s+/g, '');
  const cleanSource = normalizeVendorKey(sourceName);
  if (cleanMemo) {
    return cleanSource ? `memo::${cleanMemo}::${cleanSource}` : `memo::${cleanMemo}`;
  }
  if (cleanSource) {
    return `bill::${billId}::${cleanSource}`;
  }
  return `bill::${billId}`;
}

function isInternetBillContext(bill: AccountsBill, sectorName: string): boolean {
  const code = bnToEnDigits(bill.code).trim();
  const combined = `${code} ${sectorName} ${bill.title || ''} ${bill.payee || ''}`.toLowerCase();
  return (
    combined.includes('ইন্টারনেট') ||
    combined.includes('internet') ||
    isSmartNetworkMatch(combined)
  );
}

function extractMemoLinesFromBill(bill: AccountsBill, sectorName: string): ExtractedMemoLine[] {
  const voucherTokens = splitMultiTokenList(bill.voucher || bill.token || '');
  const payeeTokens = splitMultiTokenList(bill.payee || '');
  const fallbackDate = normalizeAccountsDateStr(
    bill.voucherDate || bill.withdrawDate || bill.tokenDate || ''
  );
  const isInternet = isInternetBillContext(bill, sectorName);
  const sectorAndBillText = `${sectorName} ${bill.title || ''} ${bill.payee || ''}`;

  const rawItems =
    bill.items && bill.items.length > 0
      ? bill.items
      : [{ desc: bill.title || sectorName, amt: 0 }];

  const extracted: ExtractedMemoLine[] = [];
  let runningClauseIdx = 0;

  for (const item of rawItems) {
    const descStr = String(item.desc || '').trim();
    const amtVal = k2(accNum(item.amt));
    const explicitProd = String(item.productName || '').trim();
    const explicitMemo = String(item.memoNo || '').trim();
    const explicitDate = item.memoDate ? normalizeAccountsDateStr(item.memoDate) : '';
    const explicitVendor = String(item.vendorName || '').trim();

    if (!descStr && !explicitProd && amtVal <= 0 && accNum(item.qty) <= 0) continue;

    // Split item text if multiple memos are embedded in one textarea (unless item already specifies a single memoNo)
    const clauses = explicitMemo
      ? [descStr || explicitProd || bill.title || sectorName]
      : descStr
        ? splitDescIntoMemoClauses(descStr)
        : [explicitProd || bill.title || sectorName];
    const singleClauseInItem = clauses.length === 1;

    for (let cIdx = 0; cIdx < clauses.length; cIdx++) {
      const clause = clauses[cIdx];
      const inlineMemos = explicitMemo ? [explicitMemo] : extractAllMemoNosFromText(clause);
      let memoDate = explicitDate || extractDateFromText(clause);
      let sourceName = explicitVendor || extractSourceNameFromText(clause);

      if (!sourceName) {
        if (payeeTokens.length === 1) {
          sourceName = payeeTokens[0];
        } else if (payeeTokens.length > 1 && payeeTokens.length >= clauses.length && payeeTokens[runningClauseIdx]) {
          sourceName = payeeTokens[runningClauseIdx];
        } else if (payeeTokens.length > 1) {
          // Only fall back to payee token if none was found and index matches raw item count
          sourceName = payeeTokens[runningClauseIdx] || '';
        } else {
          sourceName = String(bill.payee || '').trim();
        }
      }

      if (isInternet) {
        sourceName = normalizeInternetSourceName(sourceName, `${clause} ${sectorAndBillText}`);
      } else {
        sourceName = normalizeInternetSourceName(sourceName, clause);
      }

      if (!memoDate) {
        memoDate = fallbackDate;
      }

      let memoListForClause = inlineMemos;
      if (memoListForClause.length === 0) {
        // If single summary item covers N scanned memos in bill.voucher (e.g. Internet service 4 memos),
        // expand into N separate memo columns so EVERY memo number gets its own column!
        if (rawItems.length === 1 && clauses.length === 1 && voucherTokens.length > 1) {
          memoListForClause = voucherTokens;
        } else if (voucherTokens.length > 1) {
          memoListForClause = [voucherTokens[runningClauseIdx] || voucherTokens[0] || ''];
        } else {
          memoListForClause = [voucherTokens[0] || String(bill.voucher || bill.token || '').trim()];
        }
      }

      const cleanedText = stripTr21NarrativeToProductText(clause, sourceName);
      const perMemoExpansion = memoListForClause.length > 1 && !explicitMemo;

      for (let mIdx = 0; mIdx < memoListForClause.length; mIdx++) {
        const memoNo = memoListForClause[mIdx];
        const perMemoAmt = perMemoExpansion
          ? mIdx === 0 && cIdx === 0
            ? amtVal
            : 0
          : cIdx === 0
            ? amtVal
            : 0;

        let products: Array<{
          name: string;
          qty: number;
          unit: string;
          amt: number;
          hasExplicitQty: boolean;
        }>;

        if (explicitProd && singleClauseInItem) {
          const cleanName = canonicalizeProductName(explicitProd) || explicitProd;
          const qVal = accNum(item.qty) > 0 ? k2(accNum(item.qty)) : 1;
          products = [
            {
              name: cleanName,
              qty: perMemoExpansion ? 1 : qVal,
              unit: String(item.unit || (isInternet ? 'মাস' : '')).trim(),
              amt: perMemoAmt,
              hasExplicitQty: accNum(item.qty) > 0,
            },
          ];
        } else if (isInternet) {
          const qInfo = extractQtyAndUnitFromSegment(
            cleanedText,
            singleClauseInItem && !perMemoExpansion ? item.qty : undefined,
            singleClauseInItem ? item.unit || 'মাস' : 'মাস',
            true
          );
          products = [
            {
              name: 'ইন্টারনেট সেবা',
              qty: perMemoExpansion ? 1 : qInfo.qty,
              unit: qInfo.unit || 'মাস',
              amt: perMemoAmt,
              hasExplicitQty: qInfo.hasExplicitQty,
            },
          ];
        } else {
          products = splitClauseIntoProductParts(
            cleanedText,
            bill.title || sectorName,
            perMemoAmt,
            singleClauseInItem && !perMemoExpansion ? item.qty : undefined,
            singleClauseInItem ? item.unit : undefined
          );
          if (perMemoExpansion) {
            products = products.map((p) => ({
              ...p,
              qty: 1,
            }));
          }
        }

        if (products.length > 0) {
          extracted.push({
            colKey: buildMemoColumnKey(memoNo, sourceName, bill.id),
            billId: bill.id,
            sourceName,
            memoNo,
            memoDate,
            amt: perMemoAmt,
            products,
          });
        }
      }

      runningClauseIdx += 1;
    }
  }

  return extracted;
}

function parseDateSortKey(dateStr: string, fallbackCreatedAt?: string): string {
  const norm = normalizeAccountsDateStr(dateStr);
  const en = bnToEnDigits(norm).trim();
  const mIso = en.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})$/);
  if (mIso) {
    const yyyy = mIso[1];
    const mm = mIso[2].padStart(2, '0');
    const dd = mIso[3].padStart(2, '0');
    return `${yyyy}-${mm}-${dd}::${String(fallbackCreatedAt || '')}`;
  }
  const mDmy = en.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (mDmy) {
    const dd = mDmy[1].padStart(2, '0');
    const mm = mDmy[2].padStart(2, '0');
    const yyyy = mDmy[3].length === 2 ? `20${mDmy[3]}` : mDmy[3];
    return `${yyyy}-${mm}-${dd}::${String(fallbackCreatedAt || '')}`;
  }
  return `9999-99-99::${String(fallbackCreatedAt || '')}`;
}

export function collectBillMemoColKeys(bill: AccountsBill, sectorName = ''): string[] {
  const lines = extractMemoLinesFromBill(bill, sectorName || bill.title || bill.code || '');
  return Array.from(new Set(lines.map((l) => l.colKey)));
}

function billSortKey(b: AccountsBill): string {
  const dStr = normalizeAccountsDateStr(b.voucherDate || b.withdrawDate || b.tokenDate || '');
  return `${parseDateSortKey(dStr, b.createdAt)}::${b.id}`;
}

export function isEligiblePurchaseSectorCode(code: string): boolean {
  const clean = bnToEnDigits(code).trim();
  if (!clean) return false;
  if (SAL_CODE_SET.has(clean) || clean.startsWith('31')) return false;
  if (clean === '4124101' || clean === '3221108') return false;
  return true;
}

export function getPurchaseRegisterSectorOptions(
  accounts: AccountsDataBundle,
  fy: string
): PurchaseRegisterSectorOption[] {
  const normFy = bnToEnDigits(fy).trim();
  const sectorMap = new Map<string, { name: string; bills: AccountsBill[] }>();

  for (const s of accounts.sectors || []) {
    const code = bnToEnDigits(s.code).trim();
    if (!isEligiblePurchaseSectorCode(code)) continue;
    if (!sectorMap.has(code)) {
      sectorMap.set(code, { name: s.name, bills: [] });
    }
  }

  for (const b of accounts.bills || []) {
    if (bnToEnDigits(b.fy).trim() !== normFy) continue;
    if (isSalaryBillRecord(b)) continue;
    const code = bnToEnDigits(b.code).trim();
    if (!isEligiblePurchaseSectorCode(code)) continue;
    if (!sectorMap.has(code)) {
      sectorMap.set(code, { name: b.title || code, bills: [] });
    }
    sectorMap.get(code)!.bills.push(b);
  }

  const options: PurchaseRegisterSectorOption[] = [];
  sectorMap.forEach((val, code) => {
    const prodKeys = new Set<string>();
    const memoKeys = new Set<string>();
    let totalAmount = 0;

    for (const b of val.bills) {
      totalAmount = k2(
        totalAmount + (b.items || []).reduce((s, it) => s + accNum(it.amt), 0)
      );
      const lines = extractMemoLinesFromBill(b, val.name);
      for (const line of lines) {
        memoKeys.add(line.colKey);
        for (const p of line.products) {
          prodKeys.add(normalizeProductKey(p.name) || 'item');
        }
      }
    }

    options.push({
      code,
      name: val.name,
      billCount: val.bills.length,
      memoCount: memoKeys.size,
      totalAmount,
      productCount: prodKeys.size,
    });
  });

  return options.sort((a, b) => {
    const aHas = a.billCount > 0 ? 1 : 0;
    const bHas = b.billCount > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;

    const aPrio = PRIORITY_PURCHASE_SECTOR_CODES.indexOf(a.code);
    const bPrio = PRIORITY_PURCHASE_SECTOR_CODES.indexOf(b.code);
    if (aPrio !== -1 || bPrio !== -1) {
      if (aPrio === -1) return 1;
      if (bPrio === -1) return -1;
      return aPrio - bPrio;
    }

    return a.code.localeCompare(b.code);
  });
}

export function buildPurchaseRegisterSheetData(
  accounts: AccountsDataBundle,
  fy: string,
  sectorCode: string,
  minMemoSlots = 0
): PurchaseRegisterSheetData {
  const normFy = bnToEnDigits(fy).trim();
  const cleanCode = bnToEnDigits(sectorCode).trim();
  const notesMap = buildNotesPrefixMap(accounts.notes || [], normFy, PURCHASE_REG_NOTES_PREFIX);

  const sectorName =
    accounts.sectors.find((s) => bnToEnDigits(s.code).trim() === cleanCode)?.name ||
    accounts.bills.find(
      (b) =>
        bnToEnDigits(b.fy).trim() === normFy &&
        bnToEnDigits(b.code).trim() === cleanCode &&
        !isSalaryBillRecord(b)
    )?.title ||
    cleanCode;

  const sectorBills = (accounts.bills || [])
    .filter(
      (b) =>
        bnToEnDigits(b.fy).trim() === normFy &&
        bnToEnDigits(b.code).trim() === cleanCode &&
        !isSalaryBillRecord(b)
    )
    .sort((a, b) => billSortKey(a).localeCompare(billSortKey(b)));

  type MemoColAcc = {
    colKey: string;
    billId: string;
    sourceName: string;
    memoNo: string;
    memoDate: string;
    sortKey: string;
    totalAmt: number;
    orderIdx: number;
  };

  const memoColOrder: string[] = [];
  const memoColMap = new Map<string, MemoColAcc>();
  const allExtractedLines: Array<{ line: ExtractedMemoLine; bill: AccountsBill }> = [];

  for (const bill of sectorBills) {
    const lines = extractMemoLinesFromBill(bill, sectorName);
    for (const line of lines) {
      allExtractedLines.push({ line, bill });
      const existing = memoColMap.get(line.colKey);
      if (!existing) {
        const orderIdx = memoColOrder.length;
        memoColOrder.push(line.colKey);
        memoColMap.set(line.colKey, {
          colKey: line.colKey,
          billId: bill.id,
          sourceName: line.sourceName,
          memoNo: line.memoNo,
          memoDate: line.memoDate,
          sortKey: `${parseDateSortKey(line.memoDate, bill.createdAt)}::${String(orderIdx).padStart(4, '0')}`,
          totalAmt: k2(line.amt),
          orderIdx,
        });
      } else {
        if (!existing.sourceName && line.sourceName) existing.sourceName = line.sourceName;
        if (!existing.memoNo && line.memoNo) existing.memoNo = line.memoNo;
        if (!existing.memoDate && line.memoDate) {
          existing.memoDate = line.memoDate;
          existing.sortKey = `${parseDateSortKey(line.memoDate, bill.createdAt)}::${String(existing.orderIdx).padStart(4, '0')}`;
        }
        existing.totalAmt = k2(existing.totalAmt + line.amt);
      }
    }
  }

  // Sort unique memo columns chronologically by memoDate (preserving entry order on ties)
  const sortedMemoCols = memoColOrder
    .map((k) => memoColMap.get(k)!)
    .sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  const slotIndexByColKey = new Map<string, number>();
  sortedMemoCols.forEach((c, idx) => slotIndexByColKey.set(c.colKey, idx));

  const slotCount = Math.max(minMemoSlots, sortedMemoCols.length, 1);
  const memoColumns: PurchaseRegisterMemoColumn[] = Array.from({ length: slotCount }, (_, idx) => {
    const col = sortedMemoCols[idx];
    if (!col) {
      return {
        slotIndex: idx,
        colKey: `empty-${idx}`,
        headerLabel: `উৎস ও মেমো-${toBnDigits(idx + 1)}`,
        billId: null,
        sourceName: '',
        memoNo: '',
        memoDate: '',
        totalAmt: 0,
      };
    }
    return {
      slotIndex: idx,
      colKey: col.colKey,
      headerLabel: `উৎস ও মেমো-${toBnDigits(idx + 1)}`,
      billId: col.billId,
      sourceName: col.sourceName,
      memoNo: col.memoNo,
      memoDate: col.memoDate,
      totalAmt: col.totalAmt,
    };
  });

  type ProductAcc = {
    productKey: string;
    productName: string;
    unit: string;
    cellsBySlot: Array<PurchaseRegisterCellEntry | null>;
  };

  const productOrder: string[] = [];
  const productMap = new Map<string, ProductAcc>();

  for (const { line, bill } of allExtractedLines) {
    const slotIdx = slotIndexByColKey.get(line.colKey);
    if (slotIdx === undefined) continue;

    for (const part of line.products) {
      const pk = normalizeProductKey(part.name) || `item-${slotIdx}`;
      if (!productMap.has(pk)) {
        productOrder.push(pk);
        productMap.set(pk, {
          productKey: pk,
          productName: part.name,
          unit: part.unit,
          cellsBySlot: Array(slotCount).fill(null),
        });
      }

      const acc = productMap.get(pk)!;
      if (!acc.unit && part.unit) acc.unit = part.unit;

      const overrideKey = memoQtyOverrideNoteKey(cleanCode, line.colKey, pk);
      const legacyBillOverrideKey = memoQtyOverrideNoteKey(cleanCode, bill.id, pk);
      const hasOverride =
        Object.prototype.hasOwnProperty.call(notesMap, overrideKey) ||
        Object.prototype.hasOwnProperty.call(notesMap, legacyBillOverrideKey);
      const overrideVal = hasOverride
        ? accNum(
            Object.prototype.hasOwnProperty.call(notesMap, overrideKey)
              ? notesMap[overrideKey]
              : notesMap[legacyBillOverrideKey]
          )
        : NaN;

      const existingCell = acc.cellsBySlot[slotIdx];
      if (!existingCell) {
        const effQty =
          hasOverride && Number.isFinite(overrideVal) && overrideVal >= 0
            ? k2(overrideVal)
            : k2(part.qty);
        acc.cellsBySlot[slotIdx] = {
          colKey: line.colKey,
          billId: bill.id,
          qty: effQty,
          unit: part.unit || acc.unit,
          amt: k2(part.amt),
          hasExplicitQty: part.hasExplicitQty,
          hasOverrideQty: hasOverride,
        };
      } else {
        const nextQty = hasOverride
          ? k2(overrideVal)
          : k2(existingCell.qty + part.qty);
        existingCell.qty = nextQty;
        existingCell.amt = k2(existingCell.amt + part.amt);
        if (!existingCell.unit && part.unit) existingCell.unit = part.unit;
        existingCell.hasExplicitQty = existingCell.hasExplicitQty || part.hasExplicitQty;
      }
    }
  }

  let grandTotalQty = 0;
  let grandUsedQty = 0;
  let grandUnusedQty = 0;
  let grandTotalAmt = 0;

  const rows: PurchaseRegisterProductRow[] = productOrder.map((pk, idx) => {
    const acc = productMap.get(pk)!;
    const totalQty = k2(
      acc.cellsBySlot.reduce((s, cell) => s + (cell ? accNum(cell.qty) : 0), 0)
    );
    const totalAmt = k2(
      acc.cellsBySlot.reduce((s, cell) => s + (cell ? accNum(cell.amt) : 0), 0)
    );

    const uKey = usedNoteKey(cleanCode, pk);
    const hasSavedUsed = Object.prototype.hasOwnProperty.call(notesMap, uKey);
    let usedQty = totalQty;
    if (hasSavedUsed) {
      const parsedUsed = Math.max(0, k2(accNum(notesMap[uKey])));
      usedQty = Math.min(totalQty, parsedUsed);
    }
    const unusedQty = Math.max(0, k2(totalQty - usedQty));

    grandTotalQty = k2(grandTotalQty + totalQty);
    grandUsedQty = k2(grandUsedQty + usedQty);
    grandUnusedQty = k2(grandUnusedQty + unusedQty);
    grandTotalAmt = k2(grandTotalAmt + totalAmt);

    return {
      sl: idx + 1,
      productKey: pk,
      productName: acc.productName,
      unit: acc.unit,
      cellsBySlot: acc.cellsBySlot,
      totalQty,
      usedQty,
      unusedQty,
      hasSavedUsedOverride: hasSavedUsed,
      totalAmt,
    };
  });

  return {
    fy: normFy,
    code: cleanCode,
    sectorName,
    memoColumns,
    rows,
    grandTotalQty,
    grandUsedQty,
    grandUnusedQty,
    grandTotalAmt,
    billCount: sectorBills.length,
    memoCount: sortedMemoCols.length,
  };
}
