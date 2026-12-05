import {
  DEFAULT_MAIN_APPS_SCRIPT_URL,
  type GasAppData,
  type ProductCategory,
} from '../types/grain';

export const GAS_BRIDGE_SNIPPET = `// ১. বিদ্যমান Code.gs ফাইলের doGet(e) ফাংশনের একদম শুরুতে এই ৩ লাইন বসান:
if (e && e.parameter && e.parameter.api === '1') {
  return gasApiJson_(handleGasApiAction_(e.parameter.action || 'getAppData', e.parameter));
}

// ২. Code.gs-এর একদম নিচে এই অংশটি পেস্ট করে নতুন Deployment করুন (বিদ্যমান কোনো লজিক বদলাবে না):
function doPost(e) {
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    return gasApiJson_(handleGasApiAction_(body.action, body.payload || body));
  } catch (err) {
    return gasApiJson_({ ok: false, error: err.message || String(err) });
  }
}

function handleGasApiAction_(action, p) {
  switch (action) {
    case 'getAppData': return { ok: true, data: getAppData(p.fy || null) };
    default: return { ok: false, error: 'Unknown action: ' + action };
  }
}

function gasApiJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}`;

export function bnToEnDigits(val: unknown): string {
  return String(val ?? '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

export function enToBnDigits(val: unknown): string {
  return String(val ?? '').replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)] || d);
}

export function parseGasNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = bnToEnDigits(val).replace(/,/g, '').trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function itemNameBnToProduct(item: string): ProductCategory {
  const s = String(item || '').trim();
  if (s === 'ধান') return 'paddy';
  if (s === 'গম') return 'wheat';
  if (s.includes('৩০')) return 'bosta_30';
  if (s.includes('৫০') || s.includes('বস্তা')) return 'bosta_50';
  return 'rice';
}

export function productToItemNameBn(product: ProductCategory): string {
  switch (product) {
    case 'paddy':
      return 'ধান';
    case 'rice':
      return 'চাল';
    case 'wheat':
      return 'গম';
    case 'bosta_50':
      return '৫০ কেজির বস্তা';
    case 'bosta_30':
      return '৩০ কেজির বস্তা';
  }
}

export function allocateBagsByWeight(totalBags: number, weights: number[]): number[] {
  const cleanTotal = Math.max(0, Math.round(totalBags));
  const sum = weights.reduce((a, b) => a + b, 0);
  if (!(sum > 0) || weights.length === 0) return weights.map(() => 0);

  const raw = weights.map((w) => (cleanTotal * w) / sum);
  const res = raw.map((r) => Math.floor(r));
  let left = cleanTotal - res.reduce((a, b) => a + b, 0);

  raw
    .map((r, i) => ({ i, f: r - Math.floor(r) }))
    .sort((a, b) => b.f - a.f)
    .forEach((o) => {
      if (left > 0) {
        res[o.i] += 1;
        left -= 1;
      }
    });

  return res;
}

export interface GasProxyResult<T = unknown> {
  ok: boolean;
  code?: 'HTML_NOT_JSON' | 'NETWORK_ERROR' | 'API_ERROR';
  data?: T;
  message?: string;
  error?: string;
}

interface AndroidBridgeWindow {
  AndroidBlobBridge?: {
    saveBase64File?: (base64Data: string, fileName: string, mimeType: string) => void;
    printCurrentPage?: () => void;
    getBridgeVersion?: () => number;
    httpRequest?: (requestId: string, method: string, url: string, body: string) => void;
    httpRequestWithHeaders?: (
      requestId: string,
      method: string,
      url: string,
      body: string,
      headersJson: string
    ) => void;
  };
  __androidHttpCallback?: (
    requestId: string,
    payload: { ok?: boolean; status?: number; text?: string; error?: string }
  ) => void;
}

export function hasAndroidNativeHttpBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as unknown as AndroidBridgeWindow;
  const bridge = w.AndroidBlobBridge;
  return Boolean(
    bridge &&
      (typeof bridge.httpRequestWithHeaders === 'function' ||
        typeof bridge.httpRequest === 'function')
  );
}

export function getAndroidNativeBridgeVersion(): number {
  if (typeof window === 'undefined') return 0;
  const w = window as unknown as AndroidBridgeWindow;
  const fn = w.AndroidBlobBridge?.getBridgeVersion;
  if (typeof fn === 'function') {
    try {
      const v = Number(fn.call(w.AndroidBlobBridge));
      return Number.isFinite(v) ? v : 1;
    } catch {
      return 1;
    }
  }
  return hasAndroidNativeHttpBridge() ? 1 : 0;
}

export function callAndroidNativeHttp(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  url: string,
  body = '',
  headers?: Record<string, string>
): Promise<{ ok: boolean; status: number; text: string; error?: string }> {
  return new Promise((resolve, reject) => {
    const w = window as unknown as AndroidBridgeWindow;
    const bridge = w.AndroidBlobBridge;
    const hasHeadersFn = Boolean(bridge && typeof bridge.httpRequestWithHeaders === 'function');
    const hasBasicFn = Boolean(bridge && typeof bridge.httpRequest === 'function');
    if (!bridge || (!hasHeadersFn && !hasBasicFn)) {
      reject(new Error('No Android HTTP bridge'));
      return;
    }

    const reqId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const prevCallback = w.__androidHttpCallback;
    type NativeHttpResult = { ok: boolean; status: number; text: string; error?: string };
    const winTyped = w as unknown as {
      __androidHttpPending?: Map<string, (res: NativeHttpResult) => void>;
    };
    const pendingMap: Map<string, (res: NativeHttpResult) => void> =
      winTyped.__androidHttpPending || new Map<string, (res: NativeHttpResult) => void>();
    winTyped.__androidHttpPending = pendingMap;

    if (!prevCallback) {
      w.__androidHttpCallback = (id, payload) => {
        const cb = pendingMap.get(id);
        if (cb) {
          pendingMap.delete(id);
          cb({
            ok: Boolean(payload?.ok),
            status: Number(payload?.status || 0),
            text: String(payload?.text || ''),
            error: payload?.error,
          });
        }
      };
    }

    const timeout = window.setTimeout(() => {
      if (pendingMap.has(reqId)) {
        pendingMap.delete(reqId);
        resolve({ ok: false, status: 0, text: '', error: 'সংযোগের সময়সীমা শেষ হয়েছে।' });
      }
    }, 125000);

    pendingMap.set(reqId, (res) => {
      window.clearTimeout(timeout);
      resolve(res);
    });

    if (hasHeadersFn && bridge.httpRequestWithHeaders) {
      bridge.httpRequestWithHeaders(reqId, method, url, body, JSON.stringify(headers || {}));
    } else if (bridge.httpRequest) {
      bridge.httpRequest(reqId, method, url, body);
    }
  });
}

async function directBrowserGasFetch<T>(
  targetUrl: string,
  action: string,
  payload: Record<string, unknown>
): Promise<GasProxyResult<T>> {
  let res: Response;
  if (action === 'getAppData') {
    const u = new URL(targetUrl);
    u.searchParams.set('api', '1');
    u.searchParams.set('action', 'getAppData');
    if (payload.fy) u.searchParams.set('fy', String(payload.fy));
    res = await fetch(u.toString(), { method: 'GET', redirect: 'follow' });
  } else {
    res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload }),
      redirect: 'follow',
    });
  }
  const text = await res.text();
  if (text.trim().startsWith('<')) {
    return {
      ok: false,
      code: 'HTML_NOT_JSON',
      error:
        'Apps Script Web App থেকে JSON-এর বদলে HTML এসেছে। Deploy → Manage deployments থেকে Who has access: Anyone এবং Version: New version দিয়ে ডিপ্লয় করুন।',
    };
  }
  const parsed = JSON.parse(text) as GasProxyResult<T> & Partial<GasAppData>;
  if (parsed && parsed.ok === false) {
    return { ok: false, code: 'API_ERROR', error: parsed.error || 'অ্যাপ স্ক্রিপ্ট ত্রুটি' };
  }
  if (parsed && 'data' in parsed && parsed.data !== undefined) {
    return { ok: true, data: parsed.data, message: parsed.message };
  }
  return { ok: true, data: parsed as unknown as T, message: parsed.message };
}

export async function callGasAction<T = unknown>(
  url: string,
  action: string,
  payload: Record<string, unknown> = {}
): Promise<GasProxyResult<T>> {
  const targetUrl = (url || DEFAULT_MAIN_APPS_SCRIPT_URL).trim();
  const isAndroidOfflineOrigin =
    typeof window !== 'undefined' &&
    window.location.hostname === 'appassets.androidplatform.net';

  try {
    if (isAndroidOfflineOrigin) {
      let text = '';
      const w = typeof window !== 'undefined' ? (window as unknown as AndroidBridgeWindow) : null;
      const hasNativeHttp = Boolean(w?.AndroidBlobBridge?.httpRequest);

      if (hasNativeHttp) {
        let nativeRes: { ok: boolean; status: number; text: string; error?: string };
        if (action === 'getAppData') {
          const u = new URL(targetUrl);
          u.searchParams.set('api', '1');
          u.searchParams.set('action', 'getAppData');
          if (payload.fy) u.searchParams.set('fy', String(payload.fy));
          nativeRes = await callAndroidNativeHttp('GET', u.toString());
        } else {
          nativeRes = await callAndroidNativeHttp(
            'POST',
            targetUrl,
            JSON.stringify({ action, payload })
          );
        }
        if (!nativeRes.ok && !nativeRes.text) {
          return {
            ok: false,
            code: 'NETWORK_ERROR',
            error: nativeRes.error || `HTTP ${nativeRes.status || 'Error'}`,
          };
        }
        text = nativeRes.text;
        if (text.trim().startsWith('<')) {
          return {
            ok: false,
            code: 'HTML_NOT_JSON',
            error: 'মেইন ওয়েব অ্যাপে Code.gs JSON ব্রিজ এখনো যুক্ত করা হয়নি।',
          };
        }
        const parsed = JSON.parse(text) as GasProxyResult<T> & Partial<GasAppData>;
        if (parsed && parsed.ok === false) {
          return { ok: false, code: 'API_ERROR', error: parsed.error || 'অ্যাপ স্ক্রিপ্ট ত্রুটি' };
        }
        if (parsed && 'data' in parsed && parsed.data !== undefined) {
          return { ok: true, data: parsed.data, message: parsed.message };
        }
        return { ok: true, data: parsed as unknown as T, message: parsed.message };
      }

      return await directBrowserGasFetch<T>(targetUrl, action, payload);
    }

    try {
      const res = await fetch('/api/gas-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl, action, payload }),
      });

      if (res.ok) {
        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          return (await res.json()) as GasProxyResult<T>;
        }
      }
    } catch {
      // Proxy unreachable (e.g. server restarting or standalone PWA); fall back to direct CORS-simple POST
    }

    return await directBrowserGasFetch<T>(targetUrl, action, payload);
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '';
    const friendly =
      !rawMsg || /failed to fetch/i.test(rawMsg)
        ? 'নেটওয়ার্ক বা সার্ভার সংযোগ ব্যর্থ হয়েছে (Failed to fetch) — ইন্টারনেট চালু আছে কি না ও পেজটি একবার Reload করে আবার চেষ্টা করুন; Apps Script লিংকটি সঠিক /exec URL এবং Who has access: Anyone কি না দেখুন।'
        : rawMsg;
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: friendly,
    };
  }
}
