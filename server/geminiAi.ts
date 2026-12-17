import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const USER_AGENT_HEADER = 'aistudio-build';
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_LITE_MODEL = 'gemini-3.1-flash-lite';
const FALLBACK_FLASH_MODELS = [
  'gemini-3.5-flash-lite',
  'gemma-4-31b-it',
  'gemma-4-26b-a4b-it',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
] as const;
const TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';

const modelCooldownUntil = new Map<string, number>();

function isModelOnCooldown(model: string): boolean {
  const until = modelCooldownUntil.get(model);
  if (!until) return false;
  if (Date.now() >= until) {
    modelCooldownUntil.delete(model);
    return false;
  }
  return true;
}

function recordModelFailureCooldown(model: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err || '');
  const statusFromErr =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode)
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 0;
  if (statusFromErr === 404 || msg.includes('NOT_FOUND') || msg.includes('404')) {
    modelCooldownUntil.set(model, Date.now() + 3600_000);
  } else if (
    statusFromErr === 429 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('quota') ||
    msg.includes('429')
  ) {
    modelCooldownUntil.set(model, Date.now() + 180_000);
  } else if (
    statusFromErr === 503 ||
    statusFromErr === 502 ||
    statusFromErr === 504 ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('503')
  ) {
    modelCooldownUntil.set(model, Date.now() + 60_000);
  } else if (msg.includes('TIMEOUT') || msg.includes('timed out')) {
    modelCooldownUntil.set(model, Date.now() + 90_000);
  }
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = '';

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY সেট করা নেই। AI Studio-এর Settings > Secrets প্যানেলে GEMINI_API_KEY যুক্ত করুন।'
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': USER_AGENT_HEADER,
        },
      },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
}

function formatGeminiError(err: unknown): { statusCode: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini API error');
  const statusFromErr =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode)
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 0;

  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || statusFromErr === 403) {
    return {
      statusCode: 403,
      message: 'GEMINI_API_KEY সঠিক নয় বা অনুমোদিত নয়। Settings > Secrets প্যানেল যাচাই করুন।',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || statusFromErr === 429) {
    return {
      statusCode: 429,
      message: 'AI সার্ভার কোটা/রেট লিমিটে পৌঁছেছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
    };
  }
  if (
    raw.includes('UNAVAILABLE') ||
    raw.includes('high demand') ||
    raw.includes('503') ||
    statusFromErr === 503
  ) {
    return {
      statusCode: 503,
      message: 'AI সার্ভার এই মুহূর্তে অতিরিক্ত ব্যস্ত আছে। অনুগ্রহ করে ৫-১০ সেকেন্ড পর আবার চেষ্টা করুন।',
    };
  }
  if (raw.includes('TIMEOUT') || raw.includes('timed out')) {
    return {
      statusCode: 504,
      message: 'ছবিটি পড়তে নির্ধারিত সময়ের বেশি সময় লেগেছে। ছবি ক্রপ করে বা ১-২ পাতা করে আবার চেষ্টা করুন।',
    };
  }
  return {
    statusCode: statusFromErr >= 400 && statusFromErr < 600 ? statusFromErr : 500,
    message: raw.startsWith('{')
      ? 'AI সার্ভার থেকে সঠিক রেসপন্স পাওয়া যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।'
      : raw,
  };
}

function throwFormattedGeminiError(err: unknown): never {
  const formatted = formatGeminiError(err);
  const wrapped = new Error(formatted.message);
  (wrapped as Error & { statusCode?: number }).statusCode = formatted.statusCode;
  throw wrapped;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('TIMEOUT: AI request timed out'));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function isFallbackEligible(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  const statusFromErr =
    typeof err === 'object' && err !== null && 'statusCode' in err
      ? Number((err as { statusCode?: number }).statusCode)
      : typeof err === 'object' && err !== null && 'status' in err
        ? Number((err as { status?: number }).status)
        : 0;
  return (
    statusFromErr === 503 ||
    statusFromErr === 502 ||
    statusFromErr === 504 ||
    statusFromErr === 500 ||
    statusFromErr === 429 ||
    statusFromErr === 404 ||
    msg.includes('503') ||
    msg.includes('502') ||
    msg.includes('504') ||
    msg.includes('500') ||
    msg.includes('429') ||
    msg.includes('404') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('high demand') ||
    msg.includes('TIMEOUT') ||
    msg.includes('ECONNRESET') ||
    msg.includes('fetch failed')
  );
}

async function generateWithFallback(params: {
  contents: unknown;
  systemInstruction: string;
  thinkingLevel: ThinkingLevel;
  responseSchema: Record<string, unknown>;
  timeoutMs?: number;
}) {
  const ai = getAiClient();
  const baseTimeout = params.timeoutMs || 35000;
  const allCandidates: Array<{ model: string; useThinking: boolean; timeoutMs: number }> = [
    { model: PRIMARY_MODEL, useThinking: true, timeoutMs: Math.min(baseTimeout, 12000) },
    { model: FALLBACK_LITE_MODEL, useThinking: false, timeoutMs: Math.min(baseTimeout, 12000) },
    { model: 'gemini-3.5-flash-lite', useThinking: false, timeoutMs: Math.max(26000, baseTimeout) },
    { model: 'gemma-4-31b-it', useThinking: false, timeoutMs: Math.max(26000, baseTimeout) },
    { model: 'gemma-4-26b-a4b-it', useThinking: false, timeoutMs: Math.max(22000, baseTimeout) },
    { model: 'gemini-3.6-flash', useThinking: false, timeoutMs: Math.min(baseTimeout, 18000) },
    { model: 'gemini-3.5-flash', useThinking: false, timeoutMs: Math.min(baseTimeout, 18000) },
  ];

  const activeCandidates = allCandidates.filter((c) => !isModelOnCooldown(c.model));
  const round1 = activeCandidates.length > 0 ? activeCandidates : allCandidates;

  const tryOne = async (candidate: {
    model: string;
    useThinking: boolean;
    timeoutMs: number;
  }) => {
    const config: Parameters<typeof ai.models.generateContent>[0]['config'] = {
      systemInstruction: params.systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: params.responseSchema as Parameters<
        typeof ai.models.generateContent
      >[0]['config'] extends { responseSchema?: infer S }
        ? S
        : never,
    };
    if (candidate.useThinking) {
      config.thinkingConfig = { thinkingLevel: params.thinkingLevel };
    }
    const res = await withTimeout(
      ai.models.generateContent({
        model: candidate.model,
        contents: params.contents as Parameters<typeof ai.models.generateContent>[0]['contents'],
        config,
      }),
      candidate.timeoutMs
    );
    modelCooldownUntil.delete(candidate.model);
    return res;
  };

  let lastErr: unknown;
  for (let i = 0; i < round1.length; i++) {
    const candidate = round1[i];
    try {
      return await tryOne(candidate);
    } catch (err) {
      lastErr = err;
      recordModelFailureCooldown(candidate.model, err);
      const errMsg = err instanceof Error ? err.message : String(err || '');
      const thinkingOrGemmaArg =
        (candidate.useThinking && /thinking/i.test(errMsg)) ||
        (candidate.model.startsWith('gemma-') && /INVALID_ARGUMENT|schema|systemInstruction/i.test(errMsg));
      if (!isFallbackEligible(err) && !thinkingOrGemmaArg) {
        throw err;
      }
    }
  }

  // Brief transient burst recovery pass on highest-availability models
  if (isFallbackEligible(lastErr)) {
    await new Promise((r) => setTimeout(r, 1200));
    const retryModels = [
      { model: 'gemini-3.5-flash-lite', useThinking: false, timeoutMs: 28000 },
      { model: PRIMARY_MODEL, useThinking: true, timeoutMs: 18000 },
      { model: 'gemma-4-26b-a4b-it', useThinking: false, timeoutMs: 24000 },
    ];
    for (let i = 0; i < retryModels.length; i++) {
      try {
        return await tryOne(retryModels[i]);
      } catch (err) {
        lastErr = err;
        recordModelFailureCooldown(retryModels[i].model, err);
        if (!isFallbackEligible(err) || i === retryModels.length - 1) {
          throw err;
        }
      }
    }
  }

  throw lastErr;
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 2): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isFallbackEligible(err) || i === attempts - 1) break;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw lastErr;
}

function safeJsonParse<T>(rawText: string | undefined, fallbackError: string): T {
  const text = (rawText || '').trim();
  if (!text) {
    throw new Error(fallbackError);
  }
  const cleaned = text
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    }
    throw new Error(fallbackError);
  }
}

export interface OcrImageInput {
  base64: string;
  mimeType: string;
}

export interface OcrRequestInput {
  images: OcrImageInput[];
  mode?: 'auto' | 'challan' | 'letter' | 'table';
  precision?: 'fast' | 'high';
  extractTemplate?: boolean;
}

export interface OcrResultPayload {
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

export async function runDocumentOcr(input: OcrRequestInput): Promise<OcrResultPayload> {
  const mode = input.mode || 'auto';
  const precision = input.precision || 'fast';
  const extractTemplate = Boolean(input.extractTemplate || mode === 'letter');

  const imageParts = input.images.slice(0, 6).map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  if (imageParts.length === 0) {
    throw new Error('OCR করার জন্য অন্তত একটি ছবি বা স্ক্যান আপলোড করুন।');
  }

  const modeHint =
    mode === 'challan'
      ? 'প্রধান ফোকাস: বাংলাদেশ সরকারি ট্রেজারি চালান / সোনালী ব্যাংক বা যেকোনো ব্যাংকের চালান। চালান নং, তারিখ (YYYY-MM-DD), জমাকারী/ডিলারের নাম, কোড, টাকা (অঙ্কে ও কথায়), মূল চালান না আয়কর/উৎস কর (১/১১৪১১- বা আয়কর কিনা) নিখুঁতভাবে বের করুন।'
      : mode === 'letter'
        ? 'প্রধান ফোকাস: বাংলাদেশের সরকারি চিঠি, অফিস আদেশ, বরাদ্দপত্র বা স্মারকপত্র। শিরোনাম, স্মারক নং, তারিখ, প্রাপক, বিষয়, সূত্র, মূল অংশ, শর্তাবলি, অনুলিপি ও স্বাক্ষর হুবহু বাংলায় তুলুন। পাশাপাশি একই কাঠামোর একটি পুনঃব্যবহারযোগ্য টেমপ্লেট (suggestedTemplate) তৈরি করুন যেখানে নির্দিষ্ট তারিখ/স্মারক/নাম/পরিমাণের জায়গায় {তারিখ}, {স্মারক}, {প্রাপক}, {বিষয়}, {মাস}, {পরিমাণ}, {বিবরণ} প্লেসহোল্ডার থাকবে।'
        : mode === 'table'
          ? 'প্রধান ফোকাস: নথির সকল ছক/সারণি/রেজিস্টার/মজুদ তালিকার প্রতিটি সারি ও কলাম সারিবদ্ধভাবে tables অ্যারেতে বের করুন। বাংলা সংখ্যা ও নাম যেন এক সারি থেকে অন্য সারিতে মিশে না যায়।'
          : 'স্বয়ংক্রিয়ভাবে শনাক্ত করুন এটি ট্রেজারি চালান, সরকারি পত্র/বরাদ্দাদেশ, ছক/রেজিস্টার টেবিল, নাকি সাধারণ নথি — এবং সংশ্লিষ্ট ফিল্ড ও সম্পূর্ণ পাঠ্য নিখুঁতভাবে তুলুন।';

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারের খাদ্য অধিদপ্তর (উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয় / এলএসডি / অর্থ শাখা)-এর নথি বিশ্লেষণের জন্য একটি উচ্চ-নির্ভুল বাংলা ও ইংরেজি OCR ইঞ্জিন।',
    'কঠোর নির্দেশনা:',
    '১। ছবিতে যা লেখা আছে তা বাংলা যুক্তবর্ণ, দাঁড়ি (।), বিসর্গ, অনুস্বার, সংখ্যা (০-৯ বা 0-9), স্মারক নম্বর ও তারিখসহ শতভাগ নির্ভুলভাবে পড়ুন। অস্পষ্ট বা হাতে লেখা অংশ প্রসঙ্গ বুঝে সঠিকভাবে উদ্ধার করুন; কাল্পনিক কিছু যোগ করবেন না।',
    '২। fullText ফিল্ডে মূল নথির সম্পূর্ণ বাংলা ও ইংরেজি লেখা সুন্দর লাইন-ব্রেকসহ তুলে ধরুন।',
    '৩। তারিখ পাওয়া গেলে dateIso/challanDateIso ফিল্ডে YYYY-MM-DD ফরম্যাটে দিন (যেমন ২০২৬-০৫-১২ -> 2026-05-12)। না পেলে ফাঁকা "" দিন।',
    '৪। সংখ্যা/টাকার ফিল্ডে শুধুমাত্র সংখ্যাসূচক মান (ইংরেজি ফ্লোট/ইন্টিজার) দিন; না থাকলে 0 দিন।',
    modeHint,
  ].join('\n');

  const promptText = `এই নথিটি (মোট ${imageParts.length} পাতা) নিখুঁত OCR করে নির্ধারিত JSON কাঠামোতে উত্তর দিন। extractTemplate=${extractTemplate ? 'true' : 'false'}.`;

  try {
    const response = await generateWithFallback({
      contents: {
        parts: [...imageParts, { text: promptText }],
      },
      systemInstruction,
      thinkingLevel: precision === 'high' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      timeoutMs: precision === 'high' ? 35000 : 25000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedType: {
            type: Type.STRING,
            description: 'One of: challan, letter, table, general',
          },
          confidenceNote: {
            type: Type.STRING,
            description: 'Short Bangla quality/clarity note.',
          },
          fullText: {
            type: Type.STRING,
            description: 'Complete verbatim Bangla+English OCR transcription.',
          },
          challan: {
            type: Type.OBJECT,
            properties: {
              challanNo: { type: Type.STRING },
              challanDateIso: { type: Type.STRING },
              challanType: { type: Type.STRING },
              depositorName: { type: Type.STRING },
              bankName: { type: Type.STRING },
              branchName: { type: Type.STRING },
              categoryHint: { type: Type.STRING },
              economicCode: { type: Type.STRING },
              riceAmountTaka: { type: Type.NUMBER },
              taxAmountTaka: { type: Type.NUMBER },
              totalAmountTaka: { type: Type.NUMBER },
              amountInWords: { type: Type.STRING },
              remarks: { type: Type.STRING },
            },
          },
          letter: {
            type: Type.OBJECT,
            properties: {
              govLine: { type: Type.STRING },
              office1: { type: Type.STRING },
              office2: { type: Type.STRING },
              memoNo: { type: Type.STRING },
              dateIso: { type: Type.STRING },
              dateText: { type: Type.STRING },
              recipient: { type: Type.STRING },
              subject: { type: Type.STRING },
              reference: { type: Type.STRING },
              body: { type: Type.STRING },
              conditions: { type: Type.STRING },
              copyTitle: { type: Type.STRING },
              copyList: { type: Type.STRING },
              signLines: { type: Type.STRING },
            },
          },
          suggestedTemplate: {
            type: Type.OBJECT,
            properties: {
              name: { type: Type.STRING },
              category: { type: Type.STRING },
              docTitle: { type: Type.STRING },
              memoPrefix: { type: Type.STRING },
              recipientTemplate: { type: Type.STRING },
              subjectTemplate: { type: Type.STRING },
              referenceTemplate: { type: Type.STRING },
              bodyTemplate: { type: Type.STRING },
              conditionsTemplate: { type: Type.STRING },
              copyTitle: { type: Type.STRING },
              copyListTemplate: { type: Type.STRING },
              signLines: { type: Type.STRING },
              styleNotes: { type: Type.STRING },
            },
          },
          tables: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                headers: { type: Type.ARRAY, items: { type: Type.STRING } },
                rows: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
        required: ['detectedType', 'confidenceNote', 'fullText'],
      },
    });

    return safeJsonParse<OcrResultPayload>(
      response.text,
      'OCR থেকে সঠিক JSON ফলাফল পাওয়া যায়নি। দয়া করে আবার চেষ্টা করুন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export interface LetterGenerationInput {
  template: {
    name: string;
    category: string;
    docTitle?: string;
    memoPrefix?: string;
    recipientTemplate?: string;
    subjectTemplate?: string;
    referenceTemplate?: string;
    bodyTemplate?: string;
    conditionsTemplate?: string;
    copyTitle?: string;
    copyListTemplate?: string;
    signLines?: string;
    styleNotes?: string;
  };
  instruction: string;
  officerProfile?: {
    govLine?: string;
    officeLine1?: string;
    officeLine2?: string;
    officerName?: string;
    officerDesignation?: string;
    officerPlace?: string;
  };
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
}

export interface GeneratedLetterPayload {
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

export async function generateLetterFromTemplate(
  input: LetterGenerationInput
): Promise<GeneratedLetterPayload> {
  const todayIso = new Date().toISOString().slice(0, 10);

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারের খাদ্য অধিদপ্তরের (উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়) একজন অভিজ্ঞ সরকারি নথিপত্র ও পত্র লেখক।',
    'আপনার প্রধান কাজ হলো ব্যবহারকারীর সেভ করা "পত্রের টেমপ্লেট" হুবহু অনুসরণ করে দ্রুত, নিখুঁত, প্রাঞ্জল ও আনুষ্ঠানিক বাংলা সরকারি পত্র/অফিস আদেশ/চাহিদাপত্র/নোটিশ তৈরি করা।',
    'নিয়মাবলি:',
    '১। প্রদত্ত টেমপ্লেটের কাঠামো, সম্ভাষণ, ভাষা (টেমপ্লেটে সাধু থাকলে সাধু, চলিত থাকলে চলিত), প্লেসহোল্ডার ও অনুলিপির ক্রম অনুসরণ করুন। অপ্রয়োজনীয় কথা যোগ করবেন না।',
    '২। টেমপ্লেটের {তারিখ}, {বিষয়}, {প্রাপক}, {মাস}, {পরিমাণ}, {বিবরণ} ইত্যাদি প্লেসহোল্ডার ব্যবহারকারীর নির্দেশনা, প্রদত্ত মান বা প্রাসঙ্গিক তথ্য দিয়ে সুন্দরভাবে পূরণ করুন — চূড়ান্ত আউটপুটে কোনো {খালি_প্লেসহোল্ডার} রাখবেন না (কোনো তথ্য না থাকলে যুক্তিসঙ্গত সরকারি ফর্ম্যাট দিন বা স্পষ্ট ডট/ফাঁকা না রেখে পূর্ণ বাক্য লিখুন)।',
    '৩। বাংলা পাঠ্যে বাংলা সংখ্যা (০, ১, ২, ...) ব্যবহার করুন; শুধুমাত্র dateIso ফিল্ডটি YYYY-MM-DD (ইংরেজি) ফরম্যাটে দিন।',
    '৪। যদি rewriteAction দেওয়া থাকে, তবে currentDraft-কে ওই নির্দিষ্ট নির্দেশনা (যেমন সংক্ষিপ্ত/সাধু/চলিত/আরও আনুষ্ঠানিক/শর্তাবলি যুক্ত) অনুযায়ী পরিমার্জন করুন।',
  ].join('\n');

  const promptObj = {
    todayIso,
    template: input.template,
    officerProfile: input.officerProfile || {},
    customValues: input.customValues || {},
    instruction: input.instruction,
    referenceText: input.referenceText || '',
    appContextSummary: input.appContextSummary || '',
    rewriteAction: input.rewriteAction || null,
    currentDraft: input.currentDraft || null,
  };

  try {
    const response = await generateWithFallback({
      contents: `নিচের টেমপ্লেট ও নির্দেশনা অনুযায়ী একটি সম্পূর্ণ সরকারি পত্র JSON ফরম্যাটে প্রস্তুত করুন:\n${JSON.stringify(promptObj, null, 2)}`,
      systemInstruction,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 22000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          titleSuggestion: { type: Type.STRING },
          memoNo: { type: Type.STRING },
          dateIso: { type: Type.STRING },
          recipient: { type: Type.STRING },
          subject: { type: Type.STRING },
          reference: { type: Type.STRING },
          body: { type: Type.STRING },
          conditions: { type: Type.STRING },
          copyTitle: { type: Type.STRING },
          copyList: { type: Type.STRING },
          signLines: { type: Type.STRING },
        },
        required: [
          'titleSuggestion',
          'memoNo',
          'dateIso',
          'recipient',
          'subject',
          'body',
          'copyTitle',
          'copyList',
          'signLines',
        ],
      },
    });

    return safeJsonParse<GeneratedLetterPayload>(
      response.text,
      'AI থেকে পত্র তৈরি করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export async function transcribeAudioBase64(
  audioBase64: string,
  mimeType: string
): Promise<string> {
  const ai = getAiClient();
  const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, '');
  const models = [TRANSCRIBE_MODEL, ...FALLBACK_FLASH_MODELS];
  let lastErr: unknown;
  try {
    for (let i = 0; i < models.length; i++) {
      try {
        const response = await withTimeout(
          ai.models.generateContent({
            model: models[i],
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: mimeType || 'audio/webm',
                    data: cleanBase64,
                  },
                },
                {
                  text: 'Transcribe this audio accurately. The speaker is speaking Bengali (Bangla) or Banglish mixed with Bangladesh Food Office terms (DO, ডিও, LSD, এলএসডি, OMS, ওএমএস, VGF, ভিজিএফ, খাদ্য বান্ধব, চালান, চিঠি, পত্র, টেমপ্লেট, OCR, Google Sheet, সিঙ্ক, রিপোর্ট, রেজিস্টার, অর্থ). Return only the transcribed text.',
                },
              ],
            },
          }),
          25000
        );
        return (response.text || '').trim();
      } catch (err) {
        lastErr = err;
        if (!isFallbackEligible(err) || i === models.length - 1) {
          throw err;
        }
      }
    }
    throw lastErr;
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export interface VoiceCommandRequestInput {
  transcript?: string;
  audioBase64?: string;
  mimeType?: string;
  availableCategories: string[];
  availableRegisters: Array<{ id: string; label: string }>;
  availableReports: Array<{ id: string; label: string }>;
  savedTemplateNames: string[];
  appContextSummary?: string;
}

export interface VoiceCommandResultPayload {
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

export async function processVoiceCommand(
  input: VoiceCommandRequestInput
): Promise<VoiceCommandResultPayload> {
  let transcript = (input.transcript || '').trim();

  if (!transcript && input.audioBase64) {
    transcript = await transcribeAudioBase64(input.audioBase64, input.mimeType || 'audio/webm');
  }

  if (!transcript) {
    throw new Error('ভয়েস কমান্ড শোনা যায়নি বা টেক্সট খালি ছিল। আবার বলুন।');
  }

  const systemInstruction = [
    'আপনি "খাদ্যশস্য বরাদ্দ ও বিতরণ ব্যবস্থাপনা" অ্যাপের দ্রুতগতির বাংলা ও বাংলিশ ভয়েস কমান্ড রাউটার।',
    'ব্যবহারকারীর মুখের কথা (বাংলা বা Banglish) বিশ্লেষণ করে সঠিক একটি action/intent নির্বাচন করুন এবং সংক্ষিপ্ত, স্বাভাবিক বাংলায় replyBn লিখুন।',
    'Intent গাইড:',
    '- NAVIGATE_MODULE: উপজেলা (upazila), এলএসডি / গুদাম (lsd), অর্থ / হিসাব (accounts) শাখায় যেতে বললে।',
    '- NAVIGATE_SECTION: বরাদ্দ এন্ট্রি (entry), ডিও / ডেলিভারি অর্ডার (do), রেজিস্টার (registers), রিপোর্ট (reports), সেটিংস (settings), AI/পত্র স্টুডিও (ai)।',
    '- OPEN_CATEGORY: কোনো খাতের নাম বললে (যেমন খাদ্য বান্ধব, ওএমএস সাধারণ/বিশেষ/টিসিবি, ভিজিএফ, জিআর, কাবিখা, ইপি চাল/গম, ভিডাব্লিউভি, কার্নেল) — categoryName অবশ্যই প্রদত্ত availableCategories তালিকা থেকে হুবহু দিন এবং প্রযোজ্য হলে targetStage (ministry/dc/uno/ucf/do) দিন।',
    '- OPEN_REGISTER: নির্দিষ্ট রেজিস্টার (যেমন চালান রেজিস্টার -> reg-challan, খাদ্য বান্ধব রেজিস্টার -> reg-food) খুলতে বললে registerId দিন।',
    '- OPEN_REPORT: নির্দিষ্ট রিপোর্ট/বরাদ্দাদেশ (যেমন মাসিক বিতরণ -> monthly-dist, খাদ্য বান্ধব বরাদ্দাদেশ -> alloc-food, ডিও বই -> do-reg-book) খুলতে বললে reportId দিন।',
    '- OPEN_LSD_TAB: এলএসডি মজুদে যেতে বললে (stock, pakkhik, settings)।',
    '- OPEN_ACCOUNTS_TAB: অর্থ শাখার ট্যাবে যেতে বললে (allocations, bills, withdrawals, registers, schedules, reports, settings)।',
    '- OPEN_AI_TOOL: AI টুল খুলতে বললে (writer = চিঠি/পত্র লিখুন, templates = পত্রের টেমপ্লেট, ocr-challan = চালান স্ক্যান/OCR, ocr-letter = পত্র স্ক্যান, ocr-table = টেবিল/ছক OCR, ocr-auto = OCR)।',
    '- DRAFT_LETTER: ব্যবহারকারী সরাসরি কোনো চিঠি বা পত্র লিখতে বললে (যেমন "খাদ্য বান্ধব ডিলারদের জন্য একটা চিঠি লিখো", "অফিস আদেশ টেমপ্লেট দিয়ে পত্র বানাও") -> templateNameHint (সম্ভাব্য টেমপ্লেট নাম) ও letterPrompt (মূল নির্দেশনা) দিন।',
    '- CREATE_TEMPLATE: নতুন পত্রের টেমপ্লেট তৈরি/সেভ করতে বললে।',
    '- SEARCH_QUERY: কিছু খুঁজতে বললে searchQuery দিন।',
    '- SYNC_SHEET: গুগল শিট রিফ্রেশ/সিঙ্ক বা সেভ করতে বললে syncAction ("pull" বা "push") দিন।',
    '- ANSWER_ONLY: ব্যবহারকারী হিসাব বা স্ট্যাটাস জানতে চাইলে (যেমন মোট ডিও বাকি কত, চালান কয়টি, এলএসডি মজুদ কত) appContextSummary দেখে সঠিক বাংলা উত্তর replyBn-এ দিন।',
  ].join('\n');

  const promptPayload = {
    spokenCommand: transcript,
    availableCategories: input.availableCategories,
    availableRegisters: input.availableRegisters,
    availableReports: input.availableReports,
    savedTemplateNames: input.savedTemplateNames,
    appContextSummary: input.appContextSummary || '',
  };

  try {
    const response = await generateWithFallback({
      contents: JSON.stringify(promptPayload),
      systemInstruction,
      thinkingLevel: ThinkingLevel.LOW,
      timeoutMs: 18000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          transcript: { type: Type.STRING },
          intent: { type: Type.STRING },
          targetModule: { type: Type.STRING },
          targetSection: { type: Type.STRING },
          targetStage: { type: Type.STRING },
          categoryName: { type: Type.STRING },
          registerId: { type: Type.STRING },
          reportId: { type: Type.STRING },
          lsdTab: { type: Type.STRING },
          accountsTab: { type: Type.STRING },
          aiTool: { type: Type.STRING },
          templateNameHint: { type: Type.STRING },
          letterPrompt: { type: Type.STRING },
          searchQuery: { type: Type.STRING },
          syncAction: { type: Type.STRING },
          replyBn: { type: Type.STRING },
        },
        required: ['transcript', 'intent', 'replyBn'],
      },
    });

    const parsed = safeJsonParse<VoiceCommandResultPayload>(
      response.text,
      'ভয়েস কমান্ড বিশ্লেষণ করা যায়নি।'
    );
    return {
      ...parsed,
      transcript: parsed.transcript || transcript,
    };
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export interface DcProjectOcrRequestInput {
  images: OcrImageInput[];
  category?: string;
  unionsList?: string[];
  precision?: 'fast' | 'high';
}

export interface DcProjectOcrResultPayload {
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

export async function runDcProjectLetterOcr(
  input: DcProjectOcrRequestInput
): Promise<DcProjectOcrResultPayload> {
  const imageParts = (input.images || []).slice(0, 8).map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  if (imageParts.length === 0) {
    throw new Error('স্ক্যান করার জন্য ডিসি অফিসের বরাদ্দপত্রের ছবি বা PDF যুক্ত করুন।');
  }

  const unionsHint = Array.isArray(input.unionsList) && input.unionsList.length > 0
    ? `উপজেলার পরিচিত ইউনিয়ন/পৌরসভার তালিকা: ${input.unionsList.join(', ')}`
    : '';

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারের জেলা প্রশাসক (ডিসি) কার্যালয় ও দুর্যোগ ব্যবস্থাপনা শাখা হতে প্রাপ্ত "কাবিখা" এবং "জি আর" (GR) প্রকল্প বরাদ্দপত্র বিশ্লেষণের জন্য উচ্চ-নির্ভুল বাংলা OCR ইঞ্জিন।',
    'মূল কাজ: প্রদত্ত ডিসি বরাদ্দপত্রের (১ বা একাধিক পাতা) প্রতিটি প্রকল্পের তথ্য শতভাগ নির্ভুলভাবে পড়ে JSON আকারে রিটার্ন করা।',
    'কঠোর নির্দেশনা:',
    '১। ডিসি স্মারক নম্বর (dcMemo), তারিখ (dcMemoDateIso -> YYYY-MM-DD), এবং যদি মন্ত্রণালয়ের সূত্র/স্মারক থাকে তবে ministryMemoHint বের করুন।',
    '২। তালিকা বা ছকের **একটি প্রকল্পও বাদ দেবেন না**। যদি ছক না থেকে শুধুমাত্র চিঠির "বিষয়" বা মূল অনুচ্ছেদে ১টি প্রকল্পের নাম লেখা থাকে, তবুও সেটি projects অ্যারেতে ১ম আইটেম হিসেবে তুলুন:',
    '   - projectNo: প্রকল্প নম্বর / ক্রমিক নং (যেমন "১", "P-101" ইত্যাদি)। না থাকলে ক্রমিক অনুযায়ী "১", "২"... দিন।',
    '   - projectName: প্রকল্পের সম্পূর্ণ নাম/কাজের বিবরণ (যেমন রাস্তার মাটি ভরাট, ব্রিজ/রাস্তা সংস্কার, মসজিদ/মাদ্রাসা/স্কুল/মন্দির/প্রতিষ্ঠান উন্নয়ন ইত্যাদি — কখনোই ফাঁকা রাখবেন না)।',
    '   - presidentName: প্রকল্প সভাপতি / বাস্তবায়ন কমিটির সভাপতি / সাধারণ সম্পাদক / প্রতিষ্ঠানের প্রধান / বাস্তবায়নকারীর নাম (যদি মোবাইল নম্বর বা পদবি থাকে তবে নামটি স্পষ্ট রাখুন, বা প্রয়োজনে পদবিসহ সংক্ষেপে দিন)। পত্রে সভাপতির নাম না থাকলে ফাঁকা "" দিন। প্রকল্পের নাম এই ঘরে বসাবেন না।',
    '   - unionName: পত্রে উল্লিখিত ইউনিয়ন/পৌরসভার নাম। যদি আলাদা কলাম না থাকে কিন্তু প্রকল্পের নামে এলাকার/ইউনিয়নের নাম থাকে তবে পরিচিত ইউনিয়ন তালিকা থেকে মিলিয়ে দিন; না পাওয়া গেলে ফাঁকা "" দিন।',
    '   - allocationQtyMt: বরাদ্দের পরিমাণ অবশ্যই **মেট্রিক টন (MT)** এককে ইংরেজি ফ্লোট সংখ্যা হিসেবে দিন (যেমন ২.৫০০ -> 2.5, ৫ -> 5)। যদি পত্রে **কেজি (KG)** লেখা থাকে (যেমন ২০০০ কেজি বা ১৫০০ কেজি), তবে ১০০০ দিয়ে ভাগ করে মেট্রিক টনে রূপান্তর করুন (যেমন 2.0 বা 1.5)।',
    '৩। totalAllocationMt: পত্রে উল্লিখিত মোট বরাদ্দ (মে.টন); না পেলে প্রকল্পগুলোর যোগফল দিন।',
    '৪। বাংলা ও ইংরেজি অঙ্ক নিখুঁতভাবে পড়ুন; ছবিতে স্পষ্টভাবে লেখা নেই এমন কোনো কাল্পনিক স্মারক বা প্রকল্প কখনোই যোগ করবেন না — ছবি অস্পষ্ট বা ফাঁকা হলে dcMemo="" ও projects: [] রিটার্ন করুন।',
    unionsHint,
  ]
    .filter(Boolean)
    .join('\n');

  const promptText = `খাত: ${input.category || 'কাবিখা/জি আর'}। মোট ${imageParts.length} পাতার ডিসি বরাদ্দপত্র ও প্রকল্প তালিকা নিখুঁতভাবে স্ক্যান করে প্রতিটি প্রকল্পের নং, নাম, সভাপতি, ইউনিয়ন ও বরাদ্দ (মে.টন) রিটার্ন করুন।`;

  try {
    const isHigh = input.precision === 'high';
    const response = await generateWithFallback({
      contents: {
        parts: [...imageParts, { text: promptText }],
      },
      systemInstruction,
      thinkingLevel: isHigh ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      timeoutMs: isHigh ? 28000 : 18000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          dcMemo: { type: Type.STRING },
          dcMemoDateIso: { type: Type.STRING },
          ministryMemoHint: { type: Type.STRING },
          totalAllocationMt: { type: Type.NUMBER },
          confidenceNote: { type: Type.STRING },
          projects: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                projectNo: { type: Type.STRING },
                projectName: { type: Type.STRING },
                presidentName: { type: Type.STRING },
                unionName: { type: Type.STRING },
                allocationQtyMt: { type: Type.NUMBER },
              },
              required: [
                'projectNo',
                'projectName',
                'presidentName',
                'unionName',
                'allocationQtyMt',
              ],
            },
          },
        },
        required: ['dcMemo', 'dcMemoDateIso', 'totalAllocationMt', 'confidenceNote', 'projects'],
      },
    });

    return safeJsonParse<DcProjectOcrResultPayload>(
      response.text,
      'ডিসি প্রকল্পের পত্র থেকে সঠিক JSON তথ্য পাওয়া যায়নি। দয়া করে আরও স্পষ্ট ছবি দিয়ে চেষ্টা করুন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export interface AccountsBillOcrRequestInput {
  images: OcrImageInput[];
  sectorCode?: string;
  sectorName?: string;
  officeName?: string;
  precision?: 'fast' | 'high';
}

export interface AccountsBillOcrResultPayload {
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

export async function runAccountsBillVoucherOcr(
  input: AccountsBillOcrRequestInput
): Promise<AccountsBillOcrResultPayload> {
  const imageParts = (input.images || []).slice(0, 12).map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  if (imageParts.length === 0) {
    throw new Error('স্ক্যান করার জন্য বিল বা ভাউচারের অন্তত একটি ছবি বা PDF দিন।');
  }

  const sectorContext = input.sectorCode || input.sectorName
    ? `ব্যবহারকারীর ইতিমধ্যে নির্বাচিত অর্থনৈতিক খাত: কোড ${input.sectorCode || ''} — ${input.sectorName || ''}।`
    : '';
  const officeContext = input.officeName ? `অফিসের নাম: ${input.officeName}।` : '';

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারি হিসাবরক্ষণ ফরম টি.আর. ফরম-২১ (TR Form 21) এবং ক্রয় রেজিস্টার (Purchase Register)-এর জন্য বিল, ভাউচার, ক্যাশ মেমো ও ইউটিলিটি বিল (যেমন পল্লী বিদ্যুৎ বিল, স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা, ওয়াসা/গ্যাস/টেলিফোন বিল, মনিহারি, কম্পিউটার সামগ্রী, সীল ও স্ট্যাম্প, আসবাবপত্র ও মেরামত ভাউচার) বিশ্লেষণকারী উচ্চ-নির্ভুল বাংলা ও ইংরেজি OCR ইঞ্জিন।',
    sectorContext,
    officeContext,
    'মূল কাজ: আপলোডকৃত এক বা একাধিক বিল/ক্যাশ মেমোর ছবি বা PDF নিখুঁতভাবে পড়ে **একইসাথে** টি.আর. ফরম-২১ এর আনুষ্ঠানিক বাংলা বিবরণ ও ক্রয় রেজিস্টারের নির্ভুল মেমো-ভিত্তিক ও পণ্য-ভিত্তিক তথ্য JSON আকারে রিটার্ন করা।',
    'কঠোর নির্দেশনা:',
    '১। totalBillAmount: স্ক্যানকৃত সকল বিল/মেমোর সর্বমোট টাকার পরিমাণ ইংরেজি সংখ্যায় (float/int) দিন। বিদ্যুৎ বিল হলে বিলম্ব মাশুল ব্যতীত প্রদেয় বা নিট মোট বিল; ক্যাশ মেমো হলে সর্বমোট (Grand Total) দিন। একাধিক মেমো একসাথে স্ক্যান হলে সব মেমোর যোগফল দিন।',
    '২। items অ্যারে (প্রতিটি মেমোর অধীনে প্রতিটি আলাদা পণ্যের জন্য আলাদা আলাদা সারি — মেমোতে ৫টি পণ্য থাকলে ৫টি সারি, ৮টি পণ্য থাকলে ৮টি সারি):',
    '   প্রতিটি সারিতে অবশ্যই desc, memoDesc, productName, qty, unit, amt, memoNo, memoDateText এবং vendorName দিন:',
    '   - **productName**: শুধুমাত্র পণ্যের সংক্ষিপ্ত ও পরিষ্কার বাংলা নাম (দোকানের নাম, "অত্র কার্যালয়ের", "দাপ্তরিক কাজের জন্য", মেমো নং, তারিখ বা সংখ্যা ছাড়া) — যেমন: "পেন হোল্ডার", "মাউস", "কিবোর্ড", "টোনার", "সীল প্যাড", "একাউন্ট পেই সীল", "কর্মকর্তা অটো সীল", "কালি", "এ৪ কাগজ", "কলম", "ইন্টারনেট সেবা"।',
    '   - **memoDesc**: এই মেমো নম্বরের অধীনে টি.আর. ফরমের বিবরণী শিরোনাম লাইন — যেখানে দোকানের নাম, কোন খাতে/কী কাজে কী কেনা হয়েছে এবং মেমো নং ও তারিখ উল্লেখ থাকবে (যেমন: "অত্র কার্যালয়ের দাপ্তরিক কাজের জন্য হাসান ট্রেডার্স হতে অন্যান্য মনোহারী ক্রয় বাবদ (মেমো নং- ৪০১, তাং- ১০/০৩/২০২৬):")। একই মেমোর সবগুলো পণ্যের সারিতে এই memoDesc লাইনটি অভিন্ন রাখুন।',
    '   - **desc**: ওই পণ্য ও মেমোর সংক্ষিপ্ত পূর্ণ বাংলা বিবরণ (যেমন: "অত্র কার্যালয়ের দাপ্তরিক কাজের জন্য গ্রীন টেকনোলজি হতে পেন হোল্ডার ২ টি ক্রয় বাবদ (মেমো নং- ১৩৯৯, তাং- ১০/০৩/২০২৬)")।',
    '   - **qty**: ওই পণ্যের সংখ্যা ইংরেজি সংখ্যায় (যেমন ১->1, দুইটা->2, তিনটা->3, ৫->5)। উল্লেখ না থাকলে 1 দিন।',
    '   - **unit**: পণ্যের একক (যেমন "টি", "রিম", "বক্স", "প্যাকেট", "বোতল", "পিস", "সেট", "মাস")। সংখ্যাবাচক সাধারণ পণ্যে default "টি" দিন।',
    '   - **amt**: ওই নির্দিষ্ট পণ্যের মোট টাকা ইংরেজি সংখ্যায়। পণ্যের আলাদা দাম না থাকলে ওই মেমোর মোট টাকা যুক্তিসঙ্গতভাবে ভাগ করে দিন যাতে items-এর amt-গুলোর যোগফল totalBillAmount-এর সমান হয়।',
    '   - **memoNo**: এই পণ্যটি ঠিক কোন ক্যাশ মেমো / ভাউচার / ইনভয়েস / বিল থেকে এসেছে সেই নির্দিষ্ট মেমো নম্বর (যেমন "১৩৯৯", "১১১১৯৭৮", "১৩৯১", "৪৩৪২")। একাধিক মেমো বা একাধিক পাতা স্ক্যান করলে প্রতিটি মেমোর আইটেমে **সেই মেমোর নিজস্ব নম্বর** বসাতে হবে — কখনোই এক দোকানের মেমো নং বা নাম অন্য দোকানের পণ্যে মেশাবেন না!',
    '   - **memoDateText**: সেই নির্দিষ্ট মেমোর তারিখ DD/MM/YYYY ফরম্যাটে (যেমন ১০/০৩/২০২৬)।',
    '   - **vendorName**: সেই নির্দিষ্ট মেমোর দোকান / সরবরাহকারী / সেবা প্রতিষ্ঠানের নাম (যেমন "গ্রীন টেকনোলজি", "এ.কে. কম্পিউটারস", "স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা")।',
    '৩। বিশেষ খাতসমূহ:',
    '   - **সীল ও স্ট্যাম্প**: মেমোতে যতগুলো সীল, সীল প্যাড, কালি বা স্ট্যাম্প লেখা থাকবে (যেমন সীল প্যাড ২টি, একাউন্ট পেই সীল ১টি, কর্মকর্তা অটো সীল ১টি, দপ্তর গোল সীল ১টি, কালি ২টি) — প্রতিটি পণ্য অবশ্যই **আলাদা আলাদা items সারিতে** রাখবেন; কখনোই সব সীল একসাথে এক সারিতে মিশিয়ে দেবেন না!',
    '   - **ইন্টারনেট সেবা**: যদি ইন্টারনেট বিল/মেমো হয় (বিশেষত "স্মার্ট নেটওয়ার্ক" / "স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা"), তবে vendorName-এ "স্মার্ট নেটওয়ার্ক ইন্টারনেট সেবা" (বা মেমোর প্রতিষ্ঠানের পূর্ণ নাম), productName-এ "ইন্টারনেট সেবা", unit-এ "মাস" দিন এবং যতগুলো মেমো স্ক্যান করা হয়েছে **প্রতিটি মেমো নম্বরের জন্য আলাদা সারি** দিন।',
    '   - **পল্লী বিদ্যুৎ / টেলিফোন**: বিল মাস, গ্রাহক/হিসাব নং, মিটার নং, বিল নং ও ব্যবহৃত ইউনিটসহ পূর্ণ বিবরণ desc ও memoDesc-এ দিন, productName-এ সংক্ষিপ্ত নাম (যেমন "বিদ্যুৎ বিল") ও unit-এ "মাস" দিন।',
    '৪। শীর্ষস্তরের (Top-level) ক্ষেত্র:',
    '   - voucherNo: স্ক্যানকৃত সবগুলো অনন্য মেমো/ভাউচার নং (একাধিক হলে কমা দিয়ে আলাদা করুন, যেমন "১৩৯৯, ১১১১৯৭৮, ১৩৯১")।',
    '   - voucherDateText: মেমোর তারিখ DD/MM/YYYY ফরম্যাটে (যেমন ১২/১১/২০২৬)।',
    '   - payeeName: বিক্রেতা/সরবরাহকারীর নাম (একাধিক প্রতিষ্ঠান হলে কমা দিয়ে আলাদা করুন)।',
    '   - tin, bin, vatAmount, taxAmount, billSubjectSummary যথাযথভাবে দিন।',
    '৫। ছবিতে স্পষ্টভাবে লেখা নেই এমন কোনো কাল্পনিক টাকা বা তথ্য কখনোই যোগ করবেন না — ছবি অস্পষ্ট বা ফাঁকা হলে totalBillAmount=0 ও items=[] রিটার্ন করুন।',
  ]
    .filter(Boolean)
    .join('\n');

  const promptText = `মোট ${imageParts.length} পাতার বিল/ক্যাশ মেমো নিখুঁতভাবে স্ক্যান করে টি.আর. ফরম-২১ ও ক্রয় রেজিস্টারের জন্য প্রতিটি মেমোর বিবরণী লাইন (memoDesc) এবং অধীনস্থ প্রতিটি পণ্যের আলাদা সারিতে productName, qty, unit, amt, memoNo, memoDateText, vendorName এবং desc রিটার্ন করুন।`;

  try {
    const isHigh = input.precision === 'high';
    const response = await generateWithFallback({
      contents: {
        parts: [...imageParts, { text: promptText }],
      },
      systemInstruction,
      thinkingLevel: isHigh ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      timeoutMs: isHigh ? 32000 : 22000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          voucherNo: { type: Type.STRING },
          voucherDateText: { type: Type.STRING },
          payeeName: { type: Type.STRING },
          tin: { type: Type.STRING },
          bin: { type: Type.STRING },
          billSubjectSummary: { type: Type.STRING },
          totalBillAmount: { type: Type.NUMBER },
          vatAmount: { type: Type.NUMBER },
          taxAmount: { type: Type.NUMBER },
          confidenceNote: { type: Type.STRING },
          items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                desc: { type: Type.STRING },
                amt: { type: Type.NUMBER },
                qty: { type: Type.NUMBER },
                unit: { type: Type.STRING },
                productName: { type: Type.STRING },
                memoNo: { type: Type.STRING },
                memoDateText: { type: Type.STRING },
                vendorName: { type: Type.STRING },
                memoDesc: { type: Type.STRING },
              },
              required: ['desc', 'amt'],
            },
          },
        },
        required: [
          'voucherNo',
          'voucherDateText',
          'payeeName',
          'billSubjectSummary',
          'totalBillAmount',
          'confidenceNote',
          'items',
        ],
      },
    });

    return safeJsonParse<AccountsBillOcrResultPayload>(
      response.text,
      'বিল বা ভাউচারের ছবি থেকে সঠিক JSON তথ্য পাওয়া যায়নি। আরও স্পষ্ট ছবি দিয়ে আবার চেষ্টা করুন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export type AllocationStageOcrType = 'ministry' | 'dc' | 'uno' | 'ucf';

export interface AllocationStageOcrRequestInput {
  images: OcrImageInput[];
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
}

export interface AllocationStageOcrResultPayload {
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

export async function runAllocationLetterOcr(
  input: AllocationStageOcrRequestInput
): Promise<AllocationStageOcrResultPayload> {
  const imageParts = (input.images || []).slice(0, 8).map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  if (imageParts.length === 0) {
    throw new Error('স্ক্যান করার জন্য বরাদ্দপত্রের ছবি বা PDF দিন।');
  }

  const stage: AllocationStageOcrType = input.stage || 'ministry';
  const category = (input.category || '').trim();
  const officePlaceHint = (input.officePlaceHint || '').trim();
  const unionsHint =
    Array.isArray(input.unionsList) && input.unionsList.length > 0
      ? `উপজেলার ইউনিয়ন/পৌরসভার তালিকা: ${input.unionsList.join(', ')}`
      : '';
  const recipientsHint =
    Array.isArray(input.recipientsList) && input.recipientsList.length > 0
      ? `পরিচিত প্রাপক/ডিলার/চেয়ারম্যান/মিলার তালিকা: ${input.recipientsList
          .slice(0, 60)
          .map((r) => `${r.name}${r.unionName ? ` (${r.unionName})` : ''}`)
          .join(', ')}`
      : '';
  const catsHint =
    Array.isArray(input.availableCategories) && input.availableCategories.length > 0
      ? `অ্যাপের খাতসমূহ: ${input.availableCategories.join(', ')}`
      : '';

  const stageInstruction =
    stage === 'ministry'
      ? [
          'ধাপ: মন্ত্রণালয় / অধিদপ্তরের মূল বরাদ্দপত্র।',
          '১। পত্রে উল্লিখিত মূল স্মারক নম্বর (memoNo), তারিখ (memoDateIso -> YYYY-MM-DD), শস্যের ধরন (grain: অবশ্যই "চাল", "গম", "আটা" অথবা "কার্নেল" এর মধ্যে একটি), এবং যদি পর্যায় উল্লেখ থাকে (যেমন ১ম/২য়/৩য়/৪র্থ পর্যায় বা ধাপ) তবে phase (1-4, না থাকলে 0) বের করুন।',
          `২। পত্রে একাধিক জেলার/উপজেলার ছক থাকলে${officePlaceHint ? ` (${officePlaceHint} বা সংশ্লিষ্ট উপজেলার)` : ''} বা মোট বরাদ্দটি নির্ভুলভাবে মেট্রিক টন (MT) এককে allocationQtyMt ঘরে দিন। পত্রে পরিমাণ কেজি বা কুইন্টালে থাকলে মেট্রিক টনে রূপান্তর করুন (১০০০ কেজি = ১ মে.টন)।`,
          '৩। comment ঘরে সংক্ষেপে বরাদ্দের মাস/অর্থবছর/কাজের বিবরণ বা সূত্র দিন (যেমন "মে/২০২৬" বা "১ম পর্যায়")।',
          '৪। allocations ফাঁকা [] রাখুন (যদি না জেলা/উপজেলা সারণী থেকে বিশেষ কিছু লাগে)।',
        ].join('\n')
      : stage === 'dc'
        ? [
            'ধাপ: জেলা প্রশাসক (ডিসি) / জেলা খাদ্য নিয়ন্ত্রক (ডিএফসি) বরাদ্দপত্র।',
            '১। পত্রে উল্লিখিত ডিসি/ডিএফসি স্মারক নম্বর (memoNo), তারিখ (memoDateIso -> YYYY-MM-DD), এবং সূত্র/রেফারেন্সে উল্লিখিত মন্ত্রণালয়ের স্মারক নম্বর (sourceMemoHint) বের করুন।',
            '২। allocationQtyMt ঘরে মোট বরাদ্দ (মেট্রিক টন) দিন।',
            '৩। যদি পত্রে কাবিখা বা জি-আর/টিআর প্রকল্প তালিকা/ছক থাকে অথবা চিঠির "বিষয়"/অনুচ্ছেদে কোনো প্রকল্পের নাম/কাজের বিবরণ লেখা থাকে, তবে একটি প্রকল্পও বাদ না দিয়ে allocations অ্যারেতে তুলুন (মাত্র ১টি প্রকল্প টেক্সট আকারে থাকলেও allocations-এ ১টি আইটেম দিন): projectNo (না থাকলে "১"), projectName (প্রকল্পের সম্পূর্ণ নাম/কাজের বিবরণ — যেমন রাস্তা সংস্কার, মাটি ভরাট, কালভার্ট, মসজিদ/মাদ্রাসা/স্কুল/মন্দির ইত্যাদি — অবশ্যই আলাদা করে projectName ঘরে লিখুন), recipientName (প্রকল্প সভাপতি/সম্পাদক), unionName (পরিচিত তালিকা থেকে মিলিয়ে), allocationQtyMt (মে.টন, কেজিতে থাকলে ১০০০ দিয়ে ভাগ করুন)। প্রকল্পের নাম কখনোই comment বা recipientName ঘরে ঢুকিয়ে projectName ফাঁকা রাখবেন না। সত্যিই কোনো প্রকল্প উল্লেখ না থাকলে allocations: [] দিন।',
          ].join('\n')
        : stage === 'uno'
          ? [
              'ধাপ: উপজেলা নির্বাহী অফিসার (ইউএনও) উপবরাদ্দপত্র।',
              '১। পত্রে উল্লিখিত ইউএনও উপবরাদ্দ স্মারক নং (memoNo), তারিখ (memoDateIso -> YYYY-MM-DD), এবং সূত্রে উল্লিখিত ডিসি/মন্ত্রণালয় স্মারক (sourceMemoHint) বের করুন।',
              '২। পত্রে উল্লিখিত প্রতিটি ইউনিয়ন/চেয়ারম্যান/প্রতিষ্ঠান/প্রকল্পের সারি allocations অ্যারেতে তুলুন (ছক না থেকে চিঠির বিষয়/অনুচ্ছেদে ১টি প্রকল্প থাকলেও allocations-এ ১টি সারি দিন): unionName (পরিচিত তালিকা অনুযায়ী), recipientName (চেয়ারম্যান/প্রাপক/সভাপতির নাম; প্রকল্পের নাম এখানে ঢুকাবেন না), projectNo (থাকলে, নতুবা প্রকল্পের ক্ষেত্রে "১"), projectName (পত্রে উল্লিখিত প্রকল্পের নাম/কাজের বিবরণ — কখনোই বাদ দেবেন না বা শুধু comment-এ রাখবেন না), allocationQtyMt (মে.টন; কেজিতে থাকলে ১০০০ দিয়ে ভাগ করুন)।',
              '৩। allocationQtyMt মূল ফিল্ডে মোট উপবরাদ্দের পরিমাণ (মে.টন) দিন।',
            ].join('\n')
          : [
              'ধাপ: উপজেলা খাদ্য নিয়ন্ত্রক (ইউসিএফ) / ডিলার / ইপি / মিলার উপবরাদ্দপত্র।',
              '১। পত্রে উল্লিখিত ইউসিএফ/অফিস আদেশের স্মারক নং (memoNo), তারিখ (memoDateIso -> YYYY-MM-DD), এবং সূত্রে উল্লিখিত মন্ত্রণালয়/ডিসি/ডিএফসি স্মারক (sourceMemoHint) বের করুন।',
              '২। পত্রে উল্লিখিত প্রতিটি ডিলার/ফায়ার সার্ভিস/মিলারের উপবরাদ্দ সারি allocations অ্যারেতে তুলুন: recipientName (ডিলার/প্রতিষ্ঠান/মিলারের নাম — পরিচিত তালিকা থেকে মিলিয়ে দিন), unionName (ইউনিয়ন/পৌরসভা), salesCenter (বিক্রয়কেন্দ্র থাকলে), cardCount (কার্ড সংখ্যা থাকলে, না থাকলে 0), allocationQtyMt (মে.টন; কেজিতে থাকলে ১০০০ দিয়ে ভাগ করুন)।',
              '৩। allocationQtyMt মূল ফিল্ডে মোট বরাদ্দের পরিমাণ (মে.টন) দিন।',
            ].join('\n');

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারের খাদ্য অধিদপ্তর ও দুর্যোগ ব্যবস্থাপনা শাখার সরকারি বরাদ্দপত্র বিশ্লেষণের জন্য একটি উচ্চ-নির্ভুল বাংলা ও ইংরেজি OCR ইঞ্জিন।',
    category ? `বর্তমান নির্বাচিত খাত: ${category}।` : '',
    officePlaceHint ? `সংশ্লিষ্ট উপজেলা/কার্যালয়: ${officePlaceHint}।` : '',
    catsHint,
    unionsHint,
    recipientsHint,
    stageInstruction,
    'কঠোর নিয়ম:',
    '- memoDateIso অবশ্যই YYYY-MM-DD (ইংরেজি অঙ্কে) দিন (যেমন ২০২৬-০৫-১৪ -> "2026-05-14", ১৪/০৫/২০২৬ -> "2026-05-14")। না পেলে "" দিন।',
    '- সব সংখ্যা/পরিমাণ ইংরেজি ফ্লোট/ইন্টিজার দিন। বাংলা অঙ্ক (০-৯) থাকলে ইংরেজিতে রূপান্তর করুন।',
    '- ছবিতে যা লেখা নেই এমন কোনো কাল্পনিক স্মারক বা সারি যোগ করবেন না।',
  ]
    .filter(Boolean)
    .join('\n');

  const promptText = `মোট ${imageParts.length} পাতার সরকারি বরাদ্দপত্র স্ক্যান করে ${stage} ধাপের নির্ধারিত JSON ফিল্ডসমূহ পূরণ করুন।`;

  try {
    const isHigh = input.precision === 'high';
    const response = await generateWithFallback({
      contents: {
        parts: [...imageParts, { text: promptText }],
      },
      systemInstruction,
      thinkingLevel: isHigh ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      timeoutMs: isHigh ? 28000 : 20000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          stage: { type: Type.STRING },
          categoryHint: { type: Type.STRING },
          memoNo: { type: Type.STRING },
          memoDateIso: { type: Type.STRING },
          sourceMemoHint: { type: Type.STRING },
          allocationQtyMt: { type: Type.NUMBER },
          grain: { type: Type.STRING },
          phase: { type: Type.NUMBER },
          comment: { type: Type.STRING },
          confidenceNote: { type: Type.STRING },
          allocations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                unionName: { type: Type.STRING },
                recipientName: { type: Type.STRING },
                salesCenter: { type: Type.STRING },
                projectNo: { type: Type.STRING },
                projectName: { type: Type.STRING },
                cardCount: { type: Type.NUMBER },
                allocationQtyMt: { type: Type.NUMBER },
              },
              required: ['unionName', 'recipientName', 'projectNo', 'projectName', 'allocationQtyMt'],
            },
          },
        },
        required: [
          'stage',
          'memoNo',
          'memoDateIso',
          'allocationQtyMt',
          'grain',
          'confidenceNote',
          'allocations',
        ],
      },
    });

    return safeJsonParse<AllocationStageOcrResultPayload>(
      response.text,
      'বরাদ্দপত্র থেকে তথ্য উদ্ধার করা যায়নি। অনুগ্রহ করে আরও স্পষ্ট ছবি দিন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}

export interface UniversalSmartScanRequestInput {
  images: OcrImageInput[];
  allowedBranches?: Array<'upazila' | 'lsd' | 'accounts'>;
  allowedPermissions?: string[];
  availableCategories?: string[];
  unionsList?: string[];
  officePlaceHint?: string;
  accountsSectors?: Array<{ code: string; name: string }>;
  recipientsList?: Array<{ name: string; unionName?: string; salesCenter?: string }>;
  precision?: 'fast' | 'high';
}

export interface UniversalSmartScanPayload {
  branch: 'upazila' | 'lsd' | 'accounts';
  entryKind:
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
  categoryHint: string;
  confidence: 'high' | 'medium' | 'low';
  detectionReasonBn: string;
  memoNo: string;
  memoDateIso: string;
  sourceMemoHint: string;
  allocationQtyMt: number;
  grain: string;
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
    commodity: 'চাল' | 'ধান' | 'গম';
    sectorHint: string;
    godownNo: string;
    khamarNo: string;
    bagType: '৫০ কেজি' | '৩০ কেজি';
    bags: number;
    qtyMt: number;
    receiptDateIso: string;
  };
}

export async function runUniversalSmartAllocationOcr(
  input: UniversalSmartScanRequestInput
): Promise<UniversalSmartScanPayload> {
  const imageParts = (input.images || []).slice(0, 8).map((img) => ({
    inlineData: {
      mimeType: img.mimeType || 'image/jpeg',
      data: img.base64.replace(/^data:[^;]+;base64,/, ''),
    },
  }));

  if (imageParts.length === 0) {
    throw new Error('স্ক্যান করার জন্য অন্তত একটি ছবি বা PDF দিন।');
  }

  const allowedBranches =
    Array.isArray(input.allowedBranches) && input.allowedBranches.length > 0
      ? input.allowedBranches
      : ['upazila', 'lsd', 'accounts'];

  const catsHint =
    Array.isArray(input.availableCategories) && input.availableCategories.length > 0
      ? `উপজেলা শাখার খাতসমূহ (এগুলোর মধ্য থেকে সঠিক নাম categoryHint-এ দিন): ${input.availableCategories.join(', ')}`
      : '';
  const unionsHint =
    Array.isArray(input.unionsList) && input.unionsList.length > 0
      ? `উপজেলার ইউনিয়ন/পৌরসভা: ${input.unionsList.join(', ')}`
      : '';
  const sectorsHint =
    Array.isArray(input.accountsSectors) && input.accountsSectors.length > 0
      ? `অর্থ শাখার অর্থনৈতিক কোড ও খাত: ${input.accountsSectors.map((s) => `${s.code} (${s.name})`).join(', ')}`
      : '';
  const recipientsHint =
    Array.isArray(input.recipientsList) && input.recipientsList.length > 0
      ? `পরিচিত ডিলার/চেয়ারম্যান/প্রাপক তালিকা: ${input.recipientsList
          .slice(0, 55)
          .map((r) => `${r.name}${r.unionName ? ` (${r.unionName})` : ''}`)
          .join(', ')}`
      : '';

  const systemInstruction = [
    'আপনি বাংলাদেশ সরকারের খাদ্য অধিদপ্তরের (উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয় / এলএসডি গুদাম / অর্থ ও হিসাব শাখা) সর্বজনীন স্মার্ট AI ডকুমেন্ট স্ক্যানার।',
    'মূল কাজ: ছবি/PDF-এর শিরোনাম (Letterhead), বিষয়, প্রেরক ও ছক দেখে স্বয়ংক্রিয়ভাবে শনাক্ত করুন এটি কোন শাখার (branch), কোন ধাপের/ফিল্ডের (entryKind) এবং কোন খাতের (categoryHint) নথি — এবং সেই অনুযায়ী সকল ফিল্ড পূরণ করুন।',
    `অনুমোদিত শাখা: ${allowedBranches.join(', ')}।`,
    input.officePlaceHint ? `সংশ্লিষ্ট কার্যালয়/উপজেলা: ${input.officePlaceHint}।` : '',
    catsHint,
    unionsHint,
    sectorsHint,
    recipientsHint,
    '=== স্বয়ংক্রিয় নথি শ্রেণিবিন্যাস নিয়ম ===',
    '১। উপজেলা বরাদ্দপত্র (branch = "upazila"):',
    '   - চিঠির শিরোনাম যদি "খাদ্য মন্ত্রণালয়" বা "খাদ্য অধিদপ্তর" বা "দুর্যোগ ব্যবস্থাপনা ও ত্রাণ মন্ত্রণালয় / অধিদপ্তর" হয় -> entryKind = "ministry"।',
    '   - চিঠির শিরোনাম যদি "জেলা প্রশাসকের কার্যালয়" বা "জেলা খাদ্য নিয়ন্ত্রকের কার্যালয়" বা "জেলা ত্রাণ ও পুনর্বাসন" (ডিসি / ডিএফসি / ডিআরআরও) হয় -> entryKind = "dc"।',
    '   - চিঠির শিরোনাম যদি "উপজেলা নির্বাহী অফিসারের কার্যালয়" বা "উপজেলা প্রকল্প বাস্তবায়ন অফিসারের কার্যালয়" (ইউএনও / পিআইও) হয় এবং প্রাপক হিসেবে ইউনিয়ন/চেয়ারম্যান/প্রকল্প থাকে -> entryKind = "uno" (কাবিখা/জিআর প্রকল্পের চিঠি কখনোই "ucf" দেবেন না)।',
    '   - চিঠির শিরোনাম যদি "উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়" হয় এবং প্রাপক হিসেবে খাদ্য বান্ধব ডিলার / ওএমএস ডিলার / ফায়ার সার্ভিস (ইপি) / মিলার থাকে -> entryKind = "ucf"।',
    '   - সোনালী ব্যাংক / বাংলাদেশ ব্যাংক ট্রেজারি চালান হলে -> entryKind = "challan" ও challan অবজেক্ট পূরণ করুন।',
    '২। অর্থ শাখার নথি (branch = "accounts"):',
    '   - দোকান/ভেন্ডর ক্যাশ মেমো, পল্লী বিদ্যুৎ বিল, মনিহারি/মেরামত ভাউচার বা টি.আর.-২১ বিল হলে -> entryKind = "acc_bill" ও accountsBill অবজেক্ট পূরণ করুন। ক্যাশ মেমোতে একাধিক পণ্য থাকলে প্রতিটির পণ্যের নাম (desc), পরিমাণ সংখ্যা (qty), একক (unit) এবং টাকা (amt) আলাদা সারিতে দিন।',
    '   - অর্থ মন্ত্রণালয়/অধিদপ্তরের বাজেট বা অর্থবরাদ্দ মঞ্জুরি/প্রাপ্তি পত্র হলে -> entryKind = "acc_allot" ও accountsAllot অবজেক্ট পূরণ করুন।',
    '৩। এলএসডি গুদাম নথি (branch = "lsd"):',
    '   - খামাল কার্ড, সংগ্রহের খামাল তালিকা, ভি-ইনভয়েস প্রাপ্তি হলে -> entryKind = "lsd_khamar" ও lsdKhamar অবজেক্ট পূরণ করুন।',
    '   - খাদ্যশস্য বিতরণ বা ডিও ডেলিভারি তালিকা হলে -> entryKind = "lsd_delivery"।',
    '=== কঠোর ডাটা নিয়ম ===',
    '- detectionReasonBn: ১-২ বাক্যে বাংলায় পরিষ্কার ব্যাখ্যা দিন কেন এই শাখা, ধাপ ও খাত নির্বাচন করা হলো।',
    '- confidence: "high", "medium" অথবা "low"।',
    '- memoDateIso / receiptDateIso / challanDateIso অবশ্যই YYYY-MM-DD (ইংরেজি অঙ্ক)। কেজি থাকলে ১০০০ দিয়ে ভাগ করে মে.টনে রূপান্তর করুন।',
    '- প্রকল্পের নাম উদ্ধার (অত্যন্ত গুরুত্বপূর্ণ): পত্রে যদি কোনো প্রকল্পের নাম / কাজের বিবরণ থাকে (কাবিখা, জিআর, টিআর ইত্যাদি — টেবিলে বা চিঠির "বিষয়"/অনুচ্ছেদে রাস্তা/মাটি ভরাট/সংস্কার/কালভার্ট/মসজিদ/মাদ্রাসা/স্কুল/মন্দির ইত্যাদি), তবে অবশ্যই allocations অ্যারেতে প্রতিটি প্রকল্পের জন্য আলাদা অবজেক্ট দিন এবং projectName ঘরে সম্পূর্ণ প্রকল্পের নাম ও projectNo ঘরে প্রকল্প নম্বর (না থাকলে "১") বসান। পত্রে ১টি মাত্র প্রকল্প টেক্সট আকারে থাকলেও allocations-এ ১টি আইটেম তৈরি করুন এবং projectName পূরণ করুন। কখনোই projectName ফাঁকা রেখে সেটি comment বা recipientName-এ ঢুকাবেন না।',
    '- allocations অ্যারেতে ডিসি প্রকল্প (কাবিখা/জিআর), ইউএনও প্রাপক বা ইউসিএফ ডিলার সারণির সবগুলো সারি তুলুন।',
    '- ছবিতে না থাকা কোনো কাল্পনিক স্মারক/টাকা/নাম লিখবেন না।',
  ]
    .filter(Boolean)
    .join('\n');

  const promptText = `এই ${imageParts.length} পাতার নথিটি স্মার্ট স্ক্যান করে সঠিক branch, entryKind, categoryHint এবং প্রাসঙ্গিক সকল তথ্য JSON আকারে দিন।`;

  try {
    const isHigh = input.precision === 'high';
    const response = await generateWithFallback({
      contents: {
        parts: [...imageParts, { text: promptText }],
      },
      systemInstruction,
      thinkingLevel: isHigh ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW,
      timeoutMs: isHigh ? 32000 : 22000,
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          branch: { type: Type.STRING },
          entryKind: { type: Type.STRING },
          categoryHint: { type: Type.STRING },
          confidence: { type: Type.STRING },
          detectionReasonBn: { type: Type.STRING },
          memoNo: { type: Type.STRING },
          memoDateIso: { type: Type.STRING },
          sourceMemoHint: { type: Type.STRING },
          allocationQtyMt: { type: Type.NUMBER },
          grain: { type: Type.STRING },
          phase: { type: Type.NUMBER },
          comment: { type: Type.STRING },
          allocations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                unionName: { type: Type.STRING },
                recipientName: { type: Type.STRING },
                salesCenter: { type: Type.STRING },
                projectNo: { type: Type.STRING },
                projectName: { type: Type.STRING },
                cardCount: { type: Type.NUMBER },
                allocationQtyMt: { type: Type.NUMBER },
              },
              required: ['unionName', 'recipientName', 'projectNo', 'projectName', 'allocationQtyMt'],
            },
          },
          challan: {
            type: Type.OBJECT,
            properties: {
              challanNo: { type: Type.STRING },
              challanDateIso: { type: Type.STRING },
              challanType: { type: Type.STRING },
              depositorName: { type: Type.STRING },
              bankName: { type: Type.STRING },
              amountTaka: { type: Type.NUMBER },
            },
          },
          accountsBill: {
            type: Type.OBJECT,
            properties: {
              voucherNo: { type: Type.STRING },
              voucherDateText: { type: Type.STRING },
              payeeName: { type: Type.STRING },
              sectorCodeHint: { type: Type.STRING },
              tin: { type: Type.STRING },
              bin: { type: Type.STRING },
              billTitle: { type: Type.STRING },
              totalBillAmount: { type: Type.NUMBER },
              vatAmount: { type: Type.NUMBER },
              taxAmount: { type: Type.NUMBER },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    desc: { type: Type.STRING },
                    amt: { type: Type.NUMBER },
                    qty: { type: Type.NUMBER },
                    unit: { type: Type.STRING },
                  },
                },
              },
            },
          },
          accountsAllot: {
            type: Type.OBJECT,
            properties: {
              sectorCodeHint: { type: Type.STRING },
              allotNo: { type: Type.STRING },
              allotDateText: { type: Type.STRING },
              allotAmount: { type: Type.NUMBER },
            },
          },
          lsdKhamar: {
            type: Type.OBJECT,
            properties: {
              commodity: { type: Type.STRING },
              sectorHint: { type: Type.STRING },
              godownNo: { type: Type.STRING },
              khamarNo: { type: Type.STRING },
              bagType: { type: Type.STRING },
              bags: { type: Type.NUMBER },
              qtyMt: { type: Type.NUMBER },
              receiptDateIso: { type: Type.STRING },
            },
          },
        },
        required: [
          'branch',
          'entryKind',
          'categoryHint',
          'confidence',
          'detectionReasonBn',
          'memoNo',
          'memoDateIso',
          'allocationQtyMt',
          'allocations',
        ],
      },
    });

    return safeJsonParse<UniversalSmartScanPayload>(
      response.text,
      'স্মার্ট স্ক্যান থেকে সঠিক তথ্য পাওয়া যায়নি। আরও পরিষ্কার ছবি দিয়ে আবার চেষ্টা করুন।'
    );
  } catch (err) {
    throwFormattedGeminiError(err);
  }
}
