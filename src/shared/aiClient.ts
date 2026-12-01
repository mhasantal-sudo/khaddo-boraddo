import { getApiBaseOrigin } from './googleAuth';
import type { OfficerProfileSettings, SavedLetterTemplate } from '../types/allocation';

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

async function postAiJson<T>(endpoint: string, payload: unknown, timeoutMs = 65000): Promise<T> {
  const base = getApiBaseOrigin();
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${base}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const data = (await res.json().catch(() => null)) as
      | { ok?: boolean; result?: T; error?: string }
      | null;

    if (!res.ok || !data?.ok || data.result === undefined) {
      throw new Error(
        data?.error || `AI সার্ভার ত্রুটি (${res.status})। কিছুক্ষণ পর আবার চেষ্টা করুন।`
      );
    }
    return data.result;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(
        'AI সার্ভার উত্তর দিতে বেশি সময় নিচ্ছে (Timeout)। অনুগ্রহ করে ১-২টি পরিষ্কার ছবি দিয়ে আবার চেষ্টা করুন।'
      );
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

function inferMimeType(file: File, rawDataUrl: string): string {
  if (file.type && file.type.includes('/')) return file.type;
  const dataMatch = /^data:([^;]+);base64,/i.exec(rawDataUrl);
  if (dataMatch?.[1] && dataMatch[1] !== 'application/octet-stream') {
    return dataMatch[1];
  }
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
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
  if (!detectedMime.startsWith('image/')) {
    const base64 = rawDataUrl.split(',')[1] || '';
    return { dataUrl: rawDataUrl, base64, mimeType: detectedMime };
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const t = window.setTimeout(() => reject(new Error('Image decode timeout')), 8000);
      el.onload = () => {
        window.clearTimeout(t);
        resolve(el);
      };
      el.onerror = () => {
        window.clearTimeout(t);
        reject(new Error('ছবি ডিকোড করা যায়নি।'));
      };
      el.src = rawDataUrl;
    });

    const maxEdge = 1650;
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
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
        base64: rawDataUrl.split(',')[1] || '',
        mimeType: file.type || 'image/jpeg',
      };
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    if (enhanceContrast && 'filter' in ctx) {
      ctx.filter = 'contrast(1.1) brightness(1.02)';
    }
    ctx.drawImage(img, 0, 0, w, h);

    const outMime = 'image/jpeg';
    const outUrl = canvas.toDataURL(outMime, 0.84);
    return {
      dataUrl: outUrl,
      base64: outUrl.split(',')[1] || '',
      mimeType: outMime,
    };
  } catch {
    return {
      dataUrl: rawDataUrl,
      base64: rawDataUrl.split(',')[1] || '',
      mimeType: file.type || 'image/jpeg',
    };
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
