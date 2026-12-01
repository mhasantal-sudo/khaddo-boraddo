import type { DriveSpreadsheetFile } from '../types/grain';
import { callAndroidNativeHttp } from './gasBridge';

const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3/files';

export class GoogleAuthExpiredError extends Error {
  constructor(message = 'Google সেশনের মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় Google Sign-In করুন।') {
    super(message);
    this.name = 'GoogleAuthExpiredError';
  }
}

export class PublicSheetAccessError extends Error {
  constructor(
    message = 'এই গুগল শিটটি এখনো পাবলিক লিংক শেয়ার করা নেই। Google Sheet-এ Share → General access → «Anyone with the link» (Viewer) অন করে আবার সিঙ্ক করুন।'
  ) {
    super(message);
    this.name = 'PublicSheetAccessError';
  }
}

import { getApiBaseOrigin } from './googleAuth';

export function extractSpreadsheetId(rawInput: string): string {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) return '';
  // Published-to-web URLs (/spreadsheets/d/e/2PACX-...) cannot use /d/ ID directly
  const pubMatch = trimmed.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/e\/([a-zA-Z0-9-_]+)/);
  if (pubMatch && pubMatch[1]) return '';
  const match = trimmed.match(/\/spreadsheets\/(?:u\/\d+\/)?d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  const driveMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9-_]+)/);
  if (driveMatch && driveMatch[1]) return driveMatch[1];
  const queryIdMatch = trimmed.match(/[?&#](?:id|key)=([a-zA-Z0-9-_]{15,})/);
  if (queryIdMatch && queryIdMatch[1]) return queryIdMatch[1];
  // If user pasted text alongside URL or raw ID without URL path
  if (!trimmed.includes('/') && !trimmed.includes(' ')) return trimmed;
  const bareIdMatch = trimmed.match(/\b([a-zA-Z0-9-_]{25,})\b/);
  if (bareIdMatch && bareIdMatch[1]) return bareIdMatch[1];
  return trimmed;
}

async function googleApiFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {}
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new GoogleAuthExpiredError();
  }

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    throw new Error(`Google API HTTP ${res.status}`);
  }

  if (!res.ok) {
    const errObj = parsed.error as { message?: string } | undefined;
    throw new Error(errObj?.message || `Google API ত্রুটি (HTTP ${res.status})`);
  }

  return parsed as T;
}

export async function listUserSpreadsheets(
  accessToken: string
): Promise<DriveSpreadsheetFile[]> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
  );
  const url = `${DRIVE_API_BASE}?q=${q}&fields=files(id,name,modifiedTime)&orderBy=modifiedTime%20desc&pageSize=30`;
  const data = await googleApiFetch<{ files?: DriveSpreadsheetFile[] }>(url, accessToken);
  return data.files || [];
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  locale?: string;
  timeZone?: string;
  sheetTitles: string[];
  sheetIdMap: Record<string, number>;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  rawSpreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Spreadsheet ID খালি রয়েছে।');
  }
  const url = `${SHEETS_API_BASE}/${encodeURIComponent(
    spreadsheetId
  )}?fields=properties(title,locale,timeZone),sheets(properties(sheetId,title))`;
  const data = await googleApiFetch<{
    properties?: { title?: string; locale?: string; timeZone?: string };
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(url, accessToken);

  const sheetTitles: string[] = [];
  const sheetIdMap: Record<string, number> = {};
  for (const s of data.sheets || []) {
    const title = s.properties?.title;
    const sheetId = s.properties?.sheetId;
    if (title) {
      sheetTitles.push(title);
      if (typeof sheetId === 'number') {
        sheetIdMap[title] = sheetId;
      }
    }
  }

  return {
    spreadsheetId,
    title: data.properties?.title || spreadsheetId,
    locale: data.properties?.locale,
    timeZone: data.properties?.timeZone,
    sheetTitles,
    sheetIdMap,
  };
}

export function parseCsvToRows(csvText: string): string[][] {
  const clean = String(csvText || '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentCell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentCell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentCell);
      currentCell = '';
    } else if (ch === '\r') {
      if (clean[i + 1] === '\n') i += 1;
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell);
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }
  return rows;
}

function isAndroidNativeHttpAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as {
    AndroidBlobBridge?: { httpRequest?: unknown };
  };
  return typeof w.AndroidBlobBridge?.httpRequest === 'function';
}

export async function fetchPublicGoogleUrl(
  url: string
): Promise<{
  ok: boolean;
  status: number;
  text: string;
  privateSheet?: boolean;
  rateLimited?: boolean;
}> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (isAndroidNativeHttpAvailable()) {
      const res = await callAndroidNativeHttp('GET', url);
      const body = res.text || '';
      if (res.status === 429) {
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          continue;
        }
        return { ok: false, status: 429, text: '', rateLimited: true };
      }
      const isPrivate =
        res.status === 401 ||
        res.status === 403 ||
        body.includes('accounts.google.com/ServiceLogin') ||
        /<title>\s*Sign in/i.test(body);
      return {
        ok: res.ok && !isPrivate,
        status: res.status,
        text: body,
        privateSheet: isPrivate,
      };
    }

    const proxyEndpoint = `${getApiBaseOrigin()}/api/public-sheets/fetch`;
    const res = await fetch(proxyEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      code?: string;
      status?: number;
      text?: string;
      error?: string;
    };
    if (data.code === 'RATE_LIMITED' || data.status === 429) {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
      return { ok: false, status: 429, text: '', rateLimited: true };
    }
    if (data.code === 'PRIVATE_SHEET') {
      return {
        ok: false,
        status: Number(data.status || 403),
        text: '',
        privateSheet: true,
      };
    }
    if (!res.ok) {
      throw new Error(data.error || `Google Sheet পড়া যায়নি (HTTP ${res.status})`);
    }
    return {
      ok: Boolean(data.ok),
      status: Number(data.status || 200),
      text: String(data.text || ''),
    };
  }
  return { ok: false, status: 429, text: '', rateLimited: true };
}

export async function fetchPublicCsvWithFallback(
  spreadsheetId: string,
  gid?: string,
  sheetName?: string
): Promise<unknown[][]> {
  const candidates: string[] = [];
  if (gid) {
    candidates.push(
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=${encodeURIComponent(gid)}`
    );
  }
  if (sheetName) {
    candidates.push(
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(sheetName)}`
    );
  }
  if (gid) {
    candidates.push(
      `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}`
    );
  }

  let sawPrivate = false;
  let sawNonPrivateSuccessOrNotFound = false;

  for (const url of candidates) {
    const res = await fetchPublicGoogleUrl(url);
    if (res.ok && res.text && !res.text.trim().startsWith('<')) {
      return parseCsvToRows(res.text);
    }
    if (res.ok && res.text === '') {
      // Empty tab returns 200 with empty CSV body
      sawNonPrivateSuccessOrNotFound = true;
      return [];
    }
    if (res.privateSheet) {
      sawPrivate = true;
      continue;
    }
    if (!res.rateLimited) {
      sawNonPrivateSuccessOrNotFound = true;
    }
  }

  if (sawPrivate && !sawNonPrivateSuccessOrNotFound) {
    throw new PublicSheetAccessError();
  }
  return [];
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function decodeJsQuotedString(raw: string): string {
  try {
    return JSON.parse(`"${raw.replace(/\\x([0-9a-fA-F]{2})/g, '\\u00$1')}"`);
  } catch {
    return raw;
  }
}

function parseTabsFromHtml(html: string): {
  title?: string;
  locale?: string;
  sheetTitles: string[];
  sheetIdMap: Record<string, number>;
  gidMap: Record<string, string>;
} {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? decodeHtmlEntities(titleMatch[1].replace(/\s*-\s*Google (?:Sheets|ドライブ|スプレッドシート)\s*$/i, '').trim())
    : undefined;

  const sheetTitles: string[] = [];
  const sheetIdMap: Record<string, number> = {};
  const gidMap: Record<string, string> = {};

  const pushTab = (name: string, gid: string) => {
    const cleanName = name.trim();
    if (!cleanName || !gid) return;
    if (!gidMap[cleanName]) {
      sheetTitles.push(cleanName);
      gidMap[cleanName] = gid;
      const numGid = Number(gid);
      if (Number.isFinite(numGid)) {
        sheetIdMap[cleanName] = numGid;
      }
    }
  };

  const jsRegex = /items\.push\(\{name:\s*"((?:[^"\\]|\\.)*)"[^}]*?gid(?:=|\\x3d|\\u003d)(\d+)/gi;
  let m: RegExpExecArray | null;
  while ((m = jsRegex.exec(html)) !== null) {
    pushTab(decodeJsQuotedString(m[1]), m[2]);
  }

  if (sheetTitles.length === 0) {
    const domRegex = /id=["']sheet-button-(\d+)["'][^>]*>[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/gi;
    while ((m = domRegex.exec(html)) !== null) {
      pushTab(decodeHtmlEntities(m[2].replace(/<[^>]+>/g, '')), m[1]);
    }
  }

  const localeMatch = html.match(/["']locale["']\s*[:=]\s*["']([a-z]{2}_[A-Z]{2})["']/);
  const locale = localeMatch?.[1];

  return { title, locale, sheetTitles, sheetIdMap, gidMap };
}

export async function getPublicSpreadsheetMetadata(
  rawSpreadsheetId: string
): Promise<{ meta: SpreadsheetMetadata; gidMap: Record<string, string> }> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error(
      'সঠিক Google Sheet ID বা লিংক দিন (Published /d/e/ লিংকের বদলে মূল /spreadsheets/d/... লিংক দিন)।'
    );
  }

  const htmlEndpoints = [
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/htmlview`,
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/edit?usp=sharing`,
  ];

  let sawPrivate = false;
  let sawRateLimit = false;
  let lastStatus = 0;

  for (const url of htmlEndpoints) {
    const htmlRes = await fetchPublicGoogleUrl(url);
    lastStatus = htmlRes.status;
    if (htmlRes.rateLimited) {
      sawRateLimit = true;
      continue;
    }
    if (htmlRes.privateSheet) {
      sawPrivate = true;
      continue;
    }
    if (!htmlRes.ok || !htmlRes.text) {
      continue;
    }

    const html = htmlRes.text;
    if (
      html.includes('accounts.google.com/ServiceLogin') ||
      /<title>\s*Sign in/i.test(html)
    ) {
      sawPrivate = true;
      continue;
    }

    const parsed = parseTabsFromHtml(html);
    if (parsed.sheetTitles.length > 0 || url.endsWith('/htmlview')) {
      return {
        meta: {
          spreadsheetId,
          title: parsed.title || spreadsheetId,
          locale: parsed.locale,
          sheetTitles: parsed.sheetTitles,
          sheetIdMap: parsed.sheetIdMap,
        },
        gidMap: parsed.gidMap,
      };
    }
  }

  // Fallback: verify whether gviz/tq or export?format=csv responds publicly even when htmlview failed
  const probeUrls = [
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/gviz/tq?tqx=out:csv`,
    `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=csv&gid=0`,
  ];
  for (const probeUrl of probeUrls) {
    const probe = await fetchPublicGoogleUrl(probeUrl);
    if (probe.ok && !probe.text.trim().startsWith('<')) {
      return {
        meta: {
          spreadsheetId,
          title: spreadsheetId,
          sheetTitles: [],
          sheetIdMap: {},
        },
        gidMap: {},
      };
    }
    if (probe.rateLimited) sawRateLimit = true;
    if (probe.privateSheet) sawPrivate = true;
  }

  if (sawRateLimit && !sawPrivate) {
    throw new Error(
      'Google Sheets সার্ভার সাময়িকভাবে বেশি অনুরোধের কারণে সীমিত করেছে (HTTP 429)। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
    );
  }
  if (sawPrivate) {
    throw new PublicSheetAccessError();
  }
  throw new Error(
    `Google Sheet পাওয়া যায়নি (HTTP ${lastStatus || 404})। লিংক/ID সঠিক কিনা ও Share অপশন চালু আছে কিনা দেখুন।`
  );
}
