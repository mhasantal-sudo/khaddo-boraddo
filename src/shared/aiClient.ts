import {
  LIVE_PWA_APP_URL,
  getApiBaseOrigin,
  isAndroidWebViewOrigin,
} from './googleAuth';
import {
  callAndroidNativeHttp,
  getAndroidNativeBridgeVersion,
  hasAndroidNativeHttpBridge,
} from './gasBridge';
import type { OfficerProfileSettings, SavedLetterTemplate } from '../types/allocation';
import type { RbacBranch, UniversalSmartScanResult } from '../types/collab';

export interface OcrImagePayload {
  base64: string;
  mimeType: string;
}

export interface ClientOcrResult {
  detectedType: 'challan' | 'letter' | 'table' | 'general';
  confidenceNote: string;
  fullText: string;
  challan?: {
    challanNo: string;
    challanDateIso: string;
    challanType: 'মূল চালান' | 'আয়কর চালান';
    depositorName: string;
    bankName: string;
    branchName: string;
    categoryHint: string;
    economicCode: string;
    riceAmountTaka: number;
    taxAmountTaka: number;
    totalAmountTaka: number;
    amountInWords: string;
    remarks: string;
  };
  letter?: {
    govLine: string;
    office1: string;
    office2: string;
    memoNo: string;
    dateIso: string;
    dateText: string;
    recipient: string;
    subject: string;
    reference: string;
    body: string;
    conditions: string;
    copyTitle: string;
    copyList: string;
    signLines: string;
  };
  suggestedTemplate?: {
    name: string;
    category: string;
    docTitle: string;
    memoPrefix: string;
    recipientTemplate: string;
    subjectTemplate: string;
    referenceTemplate: string;
    bodyTemplate: string;
    conditionsTemplate: string;
    copyTitle: string;
    copyListTemplate: string;
    signLines: string;
    styleNotes: string;
  };
  tables?: Array<{
    title: string;
    headers: string[];
    rows: string[][];
  }>;
}

export interface GeneratedLetterResult {
  titleSuggestion: string;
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
}

export interface VoiceCommandResult {
  transcript: string;
  intent:
    | 'NAVIGATE_MODULE'
    | 'NAVIGATE_SECTION'
    | 'OPEN_CATEGORY'
    | 'OPEN_REGISTER'
    | 'OPEN_REPORT'
    | 'OPEN_LSD_TAB'
    | 'OPEN_ACCOUNTS_TAB'
    | 'OPEN_AI_TOOL'
    | 'DRAFT_LETTER'
    | 'CREATE_TEMPLATE'
    | 'SEARCH_QUERY'
    | 'SYNC_SHEET'
    | 'ANSWER_ONLY';
  targetModule?: string;
  targetSection?: string;
  targetStage?: string;
  categoryName?: string;
  registerId?: string;
  reportId?: string;
  lsdTab?: string;
  accountsTab?: string;
  aiTool?: string;
  templateNameHint?: string;
  letterPrompt?: string;
  searchQuery?: string;
  syncAction?: string;
  replyBn: string;
}

export interface DcProjectOcrResult {
  dcMemo: string;
  dcMemoDateIso: string;
  ministryMemoHint: string;
  totalAllocationMt: number;
  confidenceNote: string;
  projects: Array<{
    projectNo: string;
    projectName: string;
    presidentName: string;
    unionName: string;
    allocationQtyMt: number;
  }>;
}

export interface AccountsBillOcrResult {
  voucherNo: string;
  voucherDateText: string;
  payeeName: string;
  tin: string;
  bin: string;
  billSubjectSummary: string;
  totalBillAmount: number;
  vatAmount: number;
  taxAmount: number;
  confidenceNote: string;
  items: Array<{
    desc: string;
    amt: number;
    qty?: number;
    unit?: string;
    productName?: string;
    memoNo?: string;
    memoDateText?: string;
    vendorName?: string;
    memoDesc?: string;
  }>;
}

export type AllocationStageOcrType = 'ministry' | 'dc' | 'uno' | 'ucf';

export interface AllocationStageOcrResult {
  stage: AllocationStageOcrType;
  categoryHint: string;
  memoNo: string;
  memoDateIso: string;
  sourceMemoHint: string;
  allocationQtyMt: number;
  grain: string;
  phase: number;
  comment: string;
  confidenceNote: string;
  allocations: Array<{
    unionName: string;
    recipientName: string;
    salesCenter: string;
    projectNo: string;
    projectName: string;
    cardCount: number;
    allocationQtyMt: number;
  }>;
}

let warmedAndroidAiOrigin: string | null = null;

function isWarmupOrTransientHtml(rawText: string): boolean {
  const lower = (rawText || '').toLowerCase();
  return (
    lower.includes('starting server...') ||
    lower.includes('please wait while your application starts') ||
    lower.includes('cookie check') ||
    lower.includes('502 bad gateway') ||
    lower.includes('503 service') ||
    lower.includes('504 gateway')
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function parseAiJsonResponse<T>(
  rawText: string,
  status: number,
  transportError?: string
): T {
  const trimmed = (rawText || '').trim();
  const isApk = isAndroidWebViewOrigin();
  const bridgeVer = isApk ? getAndroidNativeBridgeVersion() : 0;

  if (trimmed.startsWith('<')) {
    if (
      trimmed.toLowerCase().includes('starting server...') ||
      trimmed.toLowerCase().includes('please wait while your application starts')
    ) {
      throw new Error(
        'AI সার্ভার এখন চালু হচ্ছে (Server starting)। কয়েক সেকেন্ড অপেক্ষা করে আবার চেষ্টা করুন।'
      );
    }
    throw new Error(
      isApk
        ? bridgeVer > 0 && bridgeVer < 2
          ? 'আপনার ফোনের APK-টি পুরনো ভার্সনের (Bridge v1)। অনুগ্রহ করে সর্বশেষ APK ইনস্টল করুন।'
          : 'APK থেকে AI সার্ভারের সাথে সংযোগ অনুমোদিত হয়নি (সাইন-ইন বা কুকি-চেক পেজ এসেছে)। মূল অ্যাপের Share App ("Anyone with link") চালু রাখুন এবং ডিফল্ট সার্ভার লিংক ব্যবহার করুন।'
        : 'AI সার্ভারের সাথে সংযোগ পাওয়া যায়নি (HTML/Sign-in পেজ এসেছে)। পেজটি রিলোড করে আবার চেষ্টা করুন।'
    );
  }
  let data: { ok?: boolean; result?: T; error?: string } | null = null;
  if (trimmed) {
    try {
      data = JSON.parse(trimmed) as { ok?: boolean; result?: T; error?: string };
    } catch {
      data = null;
    }
  }
  if (isApk && status === 401 && bridgeVer > 0 && bridgeVer < 2) {
    throw new Error(
      'আপনার ফোনে পুরনো APK (Bridge v1) ইনস্টল আছে। অনুগ্রহ করে সর্বশেষ APK ডাউনলোড ও ইনস্টল করুন।'
    );
  }
  if (status < 200 || status >= 300 || !data?.ok || data.result === undefined) {
    throw new Error(
      data?.error ||
        transportError ||
        `AI সার্ভার ত্রুটি (${status || 'Network'})। কিছুক্ষণ পর আবার চেষ্টা করুন।`
    );
  }
  return data.result;
}

async function ensureAndroidNativeOriginWarmed(base: string, force = false): Promise<void> {
  if (!base || (!force && warmedAndroidAiOrigin === base)) return;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const probe = await callAndroidNativeHttp('GET', `${base}/api/collab/status`);
      const trimmed = (probe.text || '').trim();
      if (probe.ok && trimmed.startsWith('{')) {
        warmedAndroidAiOrigin = base;
        return;
      }
      if (trimmed.startsWith('<') && isWarmupOrTransientHtml(trimmed) && attempt < 2) {
        warmedAndroidAiOrigin = null;
        await waitMs(2200);
        continue;
      }
      if (probe.status === 401 || trimmed.startsWith('<')) {
        warmedAndroidAiOrigin = null;
        return parseAiJsonResponse<never>(
          probe.text,
          probe.status,
          probe.error
        );
      }
      return;
    } catch (err) {
      if (attempt < 2 && err instanceof Error && err.message.includes('Server starting')) {
        await waitMs(2200);
        continue;
      }
      if (err instanceof Error && err.message.startsWith('APK থেকে')) {
        throw err;
      }
      return;
    }
  }
}

function isTransientAiBusyJson(rawText: string, status: number): boolean {
  if (status === 422 || status === 503 || status === 502 || status === 504 || status === 429) {
    return true;
  }
  const lower = (rawText || '').toLowerCase();
  return (
    lower.includes('অতিরিক্ত ব্যস্ত') ||
    lower.includes('কোটা/রেট লিমিটে') ||
    lower.includes('high demand') ||
    lower.includes('unavailable')
  );
}

async function postAiToOriginViaNativeBridge<T>(
  base: string,
  endpoint: string,
  jsonBody: string,
  nativeHeaders: Record<string, string>
): Promise<T> {
  const targetUrl = `${base}${endpoint}`;
  let lastText = '';
  let lastStatus = 0;
  let lastError: string | undefined;

  for (let attempt = 0; attempt < 3; attempt++) {
    if (base) {
      await ensureAndroidNativeOriginWarmed(base, attempt > 0);
    }
    const nativeRes = await callAndroidNativeHttp('POST', targetUrl, jsonBody, nativeHeaders);
    lastText = nativeRes.text || '';
    lastStatus = nativeRes.status || 0;
    lastError = nativeRes.error;

    const trimmed = lastText.trim();
    if (trimmed.startsWith('{')) {
      if (attempt < 2 && !nativeRes.ok && isTransientAiBusyJson(lastText, lastStatus)) {
        await waitMs(2200);
        continue;
      }
      const parsedResult = parseAiJsonResponse<T>(lastText, lastStatus, lastError);
      if (base) warmedAndroidAiOrigin = base;
      return parsedResult;
    }

    const shouldRetryTransient =
      attempt < 2 &&
      ((trimmed.startsWith('<') && isWarmupOrTransientHtml(trimmed)) ||
        (!nativeRes.ok && !trimmed && !/401|403/.test(String(lastStatus))));

    if (shouldRetryTransient) {
      warmedAndroidAiOrigin = null;
      await waitMs(2400);
      continue;
    }

    break;
  }

  if (!lastText.trim()) {
    throw new Error(
      lastError ||
        'AI সার্ভারে সংযোগ করা যায়নি। অনুগ্রহ করে ইন্টারনেট সংযোগ যাচাই করুন বা কিছুক্ষণ পর আবার চেষ্টা করুন।'
    );
  }
  const parsedResult = parseAiJsonResponse<T>(lastText, lastStatus, lastError);
  if (base) warmedAndroidAiOrigin = base;
  return parsedResult;
}

async function postAiJson<T>(endpoint: string, payload: unknown, timeoutMs = 95000): Promise<T> {
  const base = getApiBaseOrigin();
  const targetUrl = `${base}${endpoint}`;
  const jsonBody = JSON.stringify(payload);
  const nativeHeaders = { 'Content-Type': 'application/json' };

  if (isAndroidWebViewOrigin() && hasAndroidNativeHttpBridge()) {
    try {
      return await postAiToOriginViaNativeBridge<T>(base, endpoint, jsonBody, nativeHeaders);
    } catch (primaryErr) {
      if (base && LIVE_PWA_APP_URL && base !== LIVE_PWA_APP_URL) {
        try {
          return await postAiToOriginViaNativeBridge<T>(
            LIVE_PWA_APP_URL,
            endpoint,
            jsonBody,
            nativeHeaders
          );
        } catch {
          // fall through to throw primaryErr
        }
      }
      throw primaryErr;
    }
  }

  let fetchErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(targetUrl, {
        method: 'POST',
        headers: nativeHeaders,
        body: jsonBody,
        signal: controller.signal,
      });
      const rawText = await res.text();
      const trimmed = rawText.trim();
      if (attempt < 2 && trimmed.startsWith('<') && isWarmupOrTransientHtml(trimmed)) {
        await waitMs(2400);
        continue;
      }
      if (attempt < 2 && !res.ok && trimmed.startsWith('{') && isTransientAiBusyJson(rawText, res.status)) {
        await waitMs(2200);
        continue;
      }
      if (isAndroidWebViewOrigin() && (!res.ok || trimmed.startsWith('<'))) {
        if (hasAndroidNativeHttpBridge()) {
          return await postAiToOriginViaNativeBridge<T>(base, endpoint, jsonBody, nativeHeaders);
        }
      }
      return parseAiJsonResponse<T>(rawText, res.status);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw new Error(
          'AI সার্ভার উত্তর দিতে বেশি সময় নিচ্ছে (Timeout)। অনুগ্রহ করে ১-২টি পরিষ্কার ছবি দিয়ে আবার চেষ্টা করুন।'
        );
      }
      fetchErr = err;
      break;
    } finally {
      window.clearTimeout(timer);
    }
  }

  if (
    isAndroidWebViewOrigin() &&
    hasAndroidNativeHttpBridge() &&
    !(fetchErr instanceof Error && fetchErr.message.startsWith('APK থেকে'))
  ) {
    return await postAiToOriginViaNativeBridge<T>(base, endpoint, jsonBody, nativeHeaders);
  }

  if (fetchErr instanceof Error) throw fetchErr;
  throw new Error('AI সার্ভারে সংযোগ ব্যর্থ হয়েছে।');
}

function sniffMimeFromBase64(b64: string): string | null {
  const s = (b64 || '').trim().slice(0, 24);
  if (s.startsWith('JVBERi0')) return 'application/pdf';
  if (s.startsWith('iVBORw0KGgo')) return 'image/png';
  if (s.startsWith('/9j/')) return 'image/jpeg';
  if (s.startsWith('UklGR')) return 'image/webp';
  if (s.startsWith('R0lGOD')) return 'image/gif';
  return null;
}

function inferMimeType(file: File, rawDataUrl: string): string {
  const explicitType = (file.type || '').trim().toLowerCase();
  if (
    explicitType &&
    explicitType.includes('/') &&
    explicitType !== 'application/octet-stream'
  ) {
    return explicitType;
  }
  const dataMatch = /^data:([^;]+);base64,/i.exec(rawDataUrl);
  if (dataMatch?.[1] && dataMatch[1].toLowerCase() !== 'application/octet-stream') {
    return dataMatch[1].toLowerCase();
  }
  const b64Part = rawDataUrl.includes(',') ? rawDataUrl.split(',')[1] || '' : '';
  const sniffed = sniffMimeFromBase64(b64Part);
  if (sniffed) return sniffed;
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  return 'image/jpeg';
}

/**
 * Optimizes an image/camera scan before OCR:
 * - Preserves sharp Bengali conjuncts up to 1650px max dimension for fast upload
 * - Gently boosts text contrast when supported
 * - Always resolves quickly even if browser filter/image decoding fails
 */
export async function prepareImageForOcr(
  file: File,
  enhanceContrast = true
): Promise<{ dataUrl: string; base64: string; mimeType: string }> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });

  const detectedMime = inferMimeType(file, rawDataUrl);
  const rawBase64 = rawDataUrl.split(',')[1] || '';
  if (!rawBase64.trim()) {
    throw new Error('ফাইলটি খালি বা পড়া যায়নি। অনুগ্রহ করে পরিষ্কার ছবি অথবা PDF দিন।');
  }
  if (!detectedMime.startsWith('image/')) {
    if (file.size > 18 * 1024 * 1024) {
      throw new Error('PDF ফাইলটি অনেক বড় (১৮ এমবি-র বেশি)। অনুগ্রহ করে ছোট বা কয়েক পাতার PDF দিন।');
    }
    return {
      dataUrl: rawDataUrl.startsWith('data:application/octet-stream')
        ? `data:${detectedMime};base64,${rawBase64}`
        : rawDataUrl,
      base64: rawBase64,
      mimeType: detectedMime,
    };
  }

  let objectUrl: string | null = null;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const t = window.setTimeout(() => reject(new Error('Image decode timeout')), 9000);
      el.onload = () => {
        window.clearTimeout(t);
        resolve(el);
      };
      el.onerror = () => {
        if (objectUrl && el.src === objectUrl) {
          el.src = rawDataUrl;
          return;
        }
        window.clearTimeout(t);
        reject(new Error('ছবি ডিকোড করা যায়নি।'));
      };
      try {
        objectUrl = URL.createObjectURL(file);
        el.src = objectUrl;
      } catch {
        el.src = rawDataUrl;
      }
    });

    const maxEdge = 1650;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (!(w > 0 && h > 0)) {
      return {
        dataUrl: rawDataUrl,
        base64: rawBase64,
        mimeType: detectedMime,
      };
    }
    if (w > maxEdge || h > maxEdge) {
      const ratio = Math.min(maxEdge / w, maxEdge / h);
      w = Math.max(1, Math.round(w * ratio));
      h = Math.max(1, Math.round(h * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        dataUrl: rawDataUrl,
        base64: rawBase64,
        mimeType: detectedMime,
      };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    if (enhanceContrast && 'filter' in ctx) {
      ctx.filter = 'contrast(1.1) brightness(1.02)';
    }
    ctx.drawImage(img, 0, 0, w, h);

    const outMime = 'image/jpeg';
    let outUrl = canvas.toDataURL(outMime, 0.82);
    if (outUrl.length > 1_600_000) {
      outUrl = canvas.toDataURL(outMime, 0.68);
    }
    return {
      dataUrl: outUrl,
      base64: outUrl.split(',')[1] || '',
      mimeType: outMime,
    };
  } catch {
    return {
      dataUrl: rawDataUrl,
      base64: rawBase64,
      mimeType: detectedMime,
    };
  } finally {
    if (objectUrl) {
      try {
        URL.revokeObjectURL(objectUrl);
      } catch {
        // ignore
      }
    }
  }
}

export function runAiOcr(params: {
  images: OcrImagePayload[];
  mode: 'auto' | 'challan' | 'letter' | 'table';
  precision: 'fast' | 'high';
  extractTemplate?: boolean;
}): Promise<ClientOcrResult> {
  return postAiJson<ClientOcrResult>('/api/ai/ocr', params);
}

export function runAiGenerateLetter(params: {
  template: Partial<SavedLetterTemplate>;
  instruction: string;
  officerProfile?: Partial<OfficerProfileSettings>;
  appContextSummary?: string;
  referenceText?: string;
  customValues?: Record<string, string>;
  rewriteAction?: 'shorter' | 'formal' | 'sadhu' | 'cholito' | 'add_conditions';
  currentDraft?: {
    memoNo?: string;
    dateIso?: string;
    recipient?: string;
    subject?: string;
    reference?: string;
    body?: string;
    conditions?: string;
    copyTitle?: string;
    copyList?: string;
    signLines?: string;
  };
}): Promise<GeneratedLetterResult> {
  return postAiJson<GeneratedLetterResult>('/api/ai/generate-letter', params);
}

export function runAiTranscribeAudio(params: {
  audioBase64: string;
  mimeType: string;
}): Promise<{ transcript: string }> {
  return postAiJson<{ transcript: string }>('/api/ai/transcribe', params);
}

export function runAiVoiceCommand(params: {
  transcript?: string;
  audioBase64?: string;
  mimeType?: string;
  availableCategories: string[];
  availableRegisters: Array<{ id: string; label: string }>;
  availableReports: Array<{ id: string; label: string }>;
  savedTemplateNames: string[];
  appContextSummary?: string;
}): Promise<VoiceCommandResult> {
  return postAiJson<VoiceCommandResult>('/api/ai/voice-command', params);
}

export function runAiDcProjectOcr(params: {
  images: OcrImagePayload[];
  category: string;
  unionsList: string[];
  precision?: 'fast' | 'high';
}): Promise<DcProjectOcrResult> {
  return postAiJson<DcProjectOcrResult>('/api/ai/ocr-dc-projects', params);
}

export function runAiAccountsBillOcr(params: {
  images: OcrImagePayload[];
  sectorCode?: string;
  sectorName?: string;
  officeName?: string;
  precision?: 'fast' | 'high';
}): Promise<AccountsBillOcrResult> {
  return postAiJson<AccountsBillOcrResult>('/api/ai/ocr-accounts-bill', params);
}

export function runAiAllocationOcr(params: {
  images: OcrImagePayload[];
  stage: AllocationStageOcrType;
  category?: string;
  officePlaceHint?: string;
  availableCategories?: string[];
  unionsList?: string[];
  recipientsList?: Array<{
    name: string;
    unionName?: string;
    salesCenter?: string;
  }>;
  precision?: 'fast' | 'high';
}): Promise<AllocationStageOcrResult> {
  return postAiJson<AllocationStageOcrResult>('/api/ai/ocr-allocation', params);
}

export function runAiUniversalSmartScan(params: {
  images: OcrImagePayload[];
  allowedBranches?: RbacBranch[];
  allowedPermissions?: string[];
  availableCategories?: string[];
  unionsList?: string[];
  officePlaceHint?: string;
  accountsSectors?: Array<{ code: string; name: string }>;
  recipientsList?: Array<{ name: string; unionName?: string; salesCenter?: string }>;
  precision?: 'fast' | 'high';
}): Promise<UniversalSmartScanResult> {
  return postAiJson<UniversalSmartScanResult>('/api/ai/smart-scan', params, 95000);
}
