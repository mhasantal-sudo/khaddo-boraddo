import { useEffect, useState } from 'react';
import { normMemoNo } from './bnUtils';

export type ScannedLetterStage = 'ministry' | 'dc' | 'uno' | 'ucf';

export interface ScannedLetterPage {
  mimeType: string;
  dataUrl: string;
  bytes: number;
}

export interface ScannedLetterRecord {
  id: string;
  stage: ScannedLetterStage;
  category: string;
  memoNo: string;
  memoDate: string;
  pages: ScannedLetterPage[];
  totalBytes: number;
  createdAt: string;
}

const IDB_NAME = 'khaddo_scanned_letters_v1';
const IDB_VERSION = 1;
const STORE_NAME = 'letters';
const FALLBACK_LS_KEY = 'khaddo_scanned_letters_fallback_v1';

type Listener = () => void;
const listeners = new Set<Listener>();
let memoryIndex = new Map<string, ScannedLetterRecord>();
let initialized = false;
let initPromise: Promise<void> | null = null;

function notifyListeners() {
  for (const l of listeners) l();
}

export function makeLetterLookupKey(
  stage: ScannedLetterStage,
  category: string,
  memoNo: string
): string {
  return `${stage}::${category.trim()}::${normMemoNo(memoNo)}`;
}

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val: IDBDatabase | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 2500);
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => finish(req.result);
      req.onerror = () => finish(null);
      req.onblocked = () => finish(null);
    } catch {
      finish(null);
    }
  });
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.floor((b64.length * 3) / 4);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি।'));
    reader.readAsDataURL(file);
  });
}

function decodeImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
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
    el.src = src;
  });
}

/**
 * Compresses an official letter scan to an ultra-lightweight (~25-60 KB) legible grayscale WebP/JPEG copy
 * so saving hundreds of letters consumes negligible storage space.
 */
export async function compressLetterPageForArchive(file: File): Promise<ScannedLetterPage> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const mime = (file.type || '').toLowerCase();
  const isImage =
    mime.startsWith('image/') || /^data:image\//i.test(rawDataUrl);

  if (!isImage) {
    const finalMime =
      mime ||
      (/^data:([^;]+);base64,/i.exec(rawDataUrl)?.[1] || 'application/pdf');
    return {
      mimeType: finalMime,
      dataUrl: rawDataUrl,
      bytes: estimateDataUrlBytes(rawDataUrl),
    };
  }

  try {
    const img = await decodeImage(rawDataUrl);
    const srcW = img.naturalWidth || img.width || 1000;
    const srcH = img.naturalHeight || img.height || 1400;

    const encodeAt = (maxEdge: number, quality: number, preferWebp: boolean): string => {
      let w = srcW;
      let h = srcH;
      if (w > maxEdge || h > maxEdge) {
        const ratio = Math.min(maxEdge / w, maxEdge / h);
        w = Math.max(1, Math.round(w * ratio));
        h = Math.max(1, Math.round(h * ratio));
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return rawDataUrl;

      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      if ('filter' in ctx) {
        ctx.filter = 'grayscale(1) contrast(1.16) brightness(1.03)';
      }
      ctx.drawImage(img, 0, 0, w, h);

      if (preferWebp) {
        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp')) {
          return webp;
        }
      }
      return canvas.toDataURL('image/jpeg', quality);
    };

    // Target ultra-compact size (~35-65 KB per page) while preserving crisp Bangla legibility
    let bestUrl = encodeAt(1080, 0.48, true);
    let bestBytes = estimateDataUrlBytes(bestUrl);

    if (bestBytes > 68 * 1024) {
      bestUrl = encodeAt(1000, 0.36, true);
      bestBytes = estimateDataUrlBytes(bestUrl);
    }
    if (bestBytes > 88 * 1024) {
      bestUrl = encodeAt(860, 0.3, true);
      bestBytes = estimateDataUrlBytes(bestUrl);
    }

    const outMime = /^data:([^;]+);base64,/i.exec(bestUrl)?.[1] || 'image/jpeg';
    return {
      mimeType: outMime,
      dataUrl: bestUrl,
      bytes: bestBytes,
    };
  } catch {
    return {
      mimeType: file.type || 'image/jpeg',
      dataUrl: rawDataUrl,
      bytes: estimateDataUrlBytes(rawDataUrl),
    };
  }
}

async function ensureInitialized(): Promise<void> {
  if (initialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const nextMap = new Map<string, ScannedLetterRecord>();
    const db = await openDatabase();
    if (db) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          window.clearTimeout(t);
          resolve();
        };
        const t = window.setTimeout(finish, 2500);
        try {
          const tx = db.transaction(STORE_NAME, 'readonly');
          const store = tx.objectStore(STORE_NAME);
          const req = store.getAll();
          req.onsuccess = () => {
            const rows = Array.isArray(req.result) ? (req.result as ScannedLetterRecord[]) : [];
            for (const row of rows) {
              if (row?.id) nextMap.set(row.id, row);
            }
            finish();
          };
          req.onerror = finish;
        } catch {
          finish();
        }
      });
    } else if (typeof localStorage !== 'undefined') {
      try {
        const raw = localStorage.getItem(FALLBACK_LS_KEY);
        if (raw) {
          const rows = JSON.parse(raw) as ScannedLetterRecord[];
          for (const row of rows) {
            if (row?.id) nextMap.set(row.id, row);
          }
        }
      } catch {
        // Ignore parse failure
      }
    }
    for (const [id, rec] of memoryIndex.entries()) {
      if (!nextMap.has(id)) nextMap.set(id, rec);
    }
    memoryIndex = nextMap;
    initialized = true;
    notifyListeners();
  })();

  return initPromise;
}

async function persistRecord(record: ScannedLetterRecord): Promise<void> {
  memoryIndex = new Map(memoryIndex);
  memoryIndex.set(record.id, record);
  notifyListeners();

  await ensureInitialized();
  memoryIndex = new Map(memoryIndex);
  memoryIndex.set(record.id, record);
  notifyListeners();

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        window.clearTimeout(t);
        resolve();
      };
      const t = window.setTimeout(finish, 2500);
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record);
        tx.oncomplete = finish;
        tx.onerror = finish;
      } catch {
        finish();
      }
    });
  } else if (typeof localStorage !== 'undefined') {
    try {
      const compact = Array.from(memoryIndex.values()).slice(0, 40);
      localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(compact));
    } catch {
      // Ignore quota exceeded on fallback
    }
  }
}

export async function saveScannedLetter(params: {
  id?: string;
  stage: ScannedLetterStage;
  category: string;
  memoNo: string;
  memoDate: string;
  pages: ScannedLetterPage[];
}): Promise<ScannedLetterRecord> {
  const id =
    params.id ||
    `ltr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const totalBytes = params.pages.reduce((s, p) => s + (p.bytes || 0), 0);
  const record: ScannedLetterRecord = {
    id,
    stage: params.stage,
    category: params.category.trim(),
    memoNo: params.memoNo.trim(),
    memoDate: params.memoDate.trim(),
    pages: params.pages,
    totalBytes,
    createdAt: new Date().toISOString(),
  };
  await persistRecord(record);
  return record;
}

export async function updateScannedLetterMeta(
  id: string,
  patch: Partial<Pick<ScannedLetterRecord, 'category' | 'memoNo' | 'memoDate'>>
): Promise<void> {
  await ensureInitialized();
  const existing = memoryIndex.get(id);
  if (!existing) return;
  const updated: ScannedLetterRecord = {
    ...existing,
    category: patch.category !== undefined ? patch.category.trim() : existing.category,
    memoNo: patch.memoNo !== undefined ? patch.memoNo.trim() : existing.memoNo,
    memoDate: patch.memoDate !== undefined ? patch.memoDate.trim() : existing.memoDate,
  };
  await persistRecord(updated);
}

export async function deleteScannedLetter(id: string): Promise<void> {
  await ensureInitialized();
  if (!memoryIndex.has(id)) return;
  memoryIndex = new Map(memoryIndex);
  memoryIndex.delete(id);
  notifyListeners();

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  } else if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(
        FALLBACK_LS_KEY,
        JSON.stringify(Array.from(memoryIndex.values()))
      );
    } catch {
      // Ignore
    }
  }
}

export function getScannedLetterById(id?: string): ScannedLetterRecord | null {
  if (!id) return null;
  return memoryIndex.get(id) || null;
}

export function resolveScannedLetterForRecord(params: {
  scannedLetterId?: string;
  stage: ScannedLetterStage;
  category: string;
  memoNo: string;
}): ScannedLetterRecord | null {
  if (params.scannedLetterId) {
    const direct = memoryIndex.get(params.scannedLetterId);
    if (direct) return direct;
  }
  const targetMemo = normMemoNo(params.memoNo);
  const targetCat = params.category.trim();
  if (!targetMemo) return null;
  let found: ScannedLetterRecord | null = null;
  for (const rec of memoryIndex.values()) {
    if (
      rec.stage === params.stage &&
      rec.category.trim() === targetCat &&
      normMemoNo(rec.memoNo) === targetMemo
    ) {
      if (!found || rec.createdAt > found.createdAt) {
        found = rec;
      }
    }
  }
  if (found) return found;
  for (const rec of memoryIndex.values()) {
    if (rec.category.trim() === targetCat && normMemoNo(rec.memoNo) === targetMemo) {
      if (!found || rec.createdAt > found.createdAt) {
        found = rec;
      }
    }
  }
  return found;
}

if (typeof window !== 'undefined') {
  void ensureInitialized();
}

export function useScannedLettersIndex(): {
  byId: Map<string, ScannedLetterRecord>;
  version: number;
} {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const bump = () => {
      if (active) setVersion((v) => v + 1);
    };
    listeners.add(bump);
    void ensureInitialized();
    return () => {
      active = false;
      listeners.delete(bump);
    };
  }, []);

  return { byId: memoryIndex, version };
}
