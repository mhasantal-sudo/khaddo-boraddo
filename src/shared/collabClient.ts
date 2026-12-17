import { getApiBaseOrigin, isAndroidWebViewOrigin } from './googleAuth';
import { callAndroidNativeHttp, hasAndroidNativeHttpBridge } from './gasBridge';
import type { AllocationCategory } from '../types/allocation';
import type {
  CollabAuthUser,
  CollabServerStatus,
  EntryUserAccount,
  PendingEntrySubmission,
  RbacBranch,
  RbacEntryKind,
  ScannedAttachmentPage,
  SharedMasterReferenceBundle,
} from '../types/collab';

// Session tokens and authenticated user state are kept STRICTLY in JS memory
// (never persisted to localStorage/sessionStorage).
let inMemoryCollabToken: string | null = null;
let inMemoryCollabUser: CollabAuthUser | null = null;
const sessionListeners = new Set<(user: CollabAuthUser | null) => void>();

function notifySessionChange() {
  for (const listener of sessionListeners) {
    try {
      listener(inMemoryCollabUser);
    } catch {
      // ignore subscriber failure
    }
  }
}

export function subscribeCollabSession(listener: (user: CollabAuthUser | null) => void): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

export function getCollabAuthUser(): CollabAuthUser | null {
  return inMemoryCollabUser;
}

export function getCollabAuthToken(): string | null {
  return inMemoryCollabToken;
}

export function setCollabSession(token: string | null, user: CollabAuthUser | null): void {
  inMemoryCollabToken = token;
  inMemoryCollabUser = user;
  notifySessionChange();
}

export function logoutCollabSession(): void {
  inMemoryCollabToken = null;
  inMemoryCollabUser = null;
  notifySessionChange();
}

function isCollabWarmupHtml(rawText: string): boolean {
  const lower = (rawText || '').toLowerCase();
  return (
    lower.includes('starting server...') ||
    lower.includes('please wait while your application starts') ||
    lower.includes('cookie check')
  );
}

function parseJsonStrict<T>(rawText: string, status: number, transportError?: string): T {
  const trimmed = (rawText || '').trim();
  if (trimmed.startsWith('<')) {
    if (
      trimmed.toLowerCase().includes('starting server...') ||
      trimmed.toLowerCase().includes('please wait while your application starts')
    ) {
      throw new Error('মূল সার্ভার এখন চালু হচ্ছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।');
    }
    throw new Error(
      isAndroidWebViewOrigin()
        ? 'APK থেকে সার্ভারের সাথে সংযোগ অনুমোদিত হয়নি (সাইন-ইন/কুকি-চেক পেজ এসেছে)। মূল অ্যাপের Share App ("Anyone with link") চালু রাখুন এবং পুরনো APK হলে নতুন আপডেটেড APK ইনস্টল করুন।'
        : 'সার্ভার থেকে সঠিক JSON উত্তর আসেনি। ইন্টারনেট সংযোগ ও সার্ভার লিংক যাচাই করুন।'
    );
  }
  let parsed: (T & { ok?: boolean; error?: string }) | null = null;
  if (trimmed) {
    try {
      parsed = JSON.parse(trimmed) as T & { ok?: boolean; error?: string };
    } catch {
      parsed = null;
    }
  }
  if (status === 401) {
    if (inMemoryCollabToken) {
      logoutCollabSession();
    }
    throw new Error(parsed?.error || 'সেশন মেয়াদ শেষ হয়েছে। অনুগ্রহ করে আবার লগইন করুন।');
  }
  if (status < 200 || status >= 300 || !parsed || parsed.ok === false) {
    throw new Error(parsed?.error || transportError || `সার্ভার ত্রুটি (${status || 'Network'})।`);
  }
  return parsed;
}

async function collabFetch<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
  requireAuth = false
): Promise<T> {
  const base = getApiBaseOrigin();
  const url = `${base}${path}`;
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (inMemoryCollabToken) {
    headers['Authorization'] = `Bearer ${inMemoryCollabToken}`;
  } else if (requireAuth) {
    throw new Error('প্রথমে লগইন করুন।');
  }

  const jsonBody = body !== undefined ? JSON.stringify(body) : '';
  if (isAndroidWebViewOrigin() && hasAndroidNativeHttpBridge()) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const nativeRes = await callAndroidNativeHttp(method, url, jsonBody, headers);
      if (
        attempt < 2 &&
        nativeRes.text.trim().startsWith('<') &&
        isCollabWarmupHtml(nativeRes.text)
      ) {
        await new Promise((r) => window.setTimeout(r, 2200));
        continue;
      }
      return parseJsonStrict<T>(nativeRes.text, nativeRes.status, nativeRes.error);
    }
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 35000);

  let fetchErr: unknown = null;
  try {
    const res = await fetch(url, {
      method,
      headers,
      cache: 'no-store',
      ...(body !== undefined ? { body: jsonBody } : {}),
      signal: controller.signal,
    });
    const text = await res.text();
    if (isAndroidWebViewOrigin() && (!res.ok || text.trim().startsWith('<')) && hasAndroidNativeHttpBridge()) {
      const nativeRes = await callAndroidNativeHttp(method, url, jsonBody, headers);
      if (nativeRes.text || nativeRes.error) {
        return parseJsonStrict<T>(nativeRes.text, nativeRes.status, nativeRes.error);
      }
    }
    return parseJsonStrict<T>(text, res.status);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('সার্ভার থেকে উত্তর আসতে বেশি সময় নিচ্ছে (Timeout)।');
    }
    fetchErr = err;
  } finally {
    window.clearTimeout(timer);
  }

  if (isAndroidWebViewOrigin() && hasAndroidNativeHttpBridge()) {
    const nativeRes = await callAndroidNativeHttp(method, url, jsonBody, headers);
    return parseJsonStrict<T>(nativeRes.text, nativeRes.status, nativeRes.error);
  }

  if (fetchErr instanceof Error) throw fetchErr;
  throw new Error('সার্ভারে সংযোগ করা যায়নি।');
}

export async function fetchCollabStatus(): Promise<CollabServerStatus> {
  const res = await collabFetch<{ ok: true; status: CollabServerStatus }>('GET', '/api/collab/status');
  return res.status;
}

export async function adminLoginWithPasscode(
  passcode: string,
  adminEmail?: string
): Promise<CollabAuthUser> {
  const res = await collabFetch<{ ok: true; token: string; user: CollabAuthUser }>(
    'POST',
    '/api/collab/admin/login',
    { passcode, adminEmail }
  );
  setCollabSession(res.token, res.user);
  return res.user;
}

export async function adminLoginWithGoogleToken(googleAccessToken: string): Promise<CollabAuthUser> {
  const res = await collabFetch<{ ok: true; token: string; user: CollabAuthUser }>(
    'POST',
    '/api/collab/admin/google-session',
    { googleAccessToken }
  );
  setCollabSession(res.token, res.user);
  return res.user;
}

export async function changeAdminPasscodeApi(newPasscode: string): Promise<void> {
  await collabFetch<{ ok: true }>('POST', '/api/collab/admin/passcode', { newPasscode }, true);
}

export async function entryUserLogin(email: string, password: string): Promise<CollabAuthUser> {
  const res = await collabFetch<{ ok: true; token: string; user: CollabAuthUser }>(
    'POST',
    '/api/collab/login',
    { email, password }
  );
  setCollabSession(res.token, res.user);
  return res.user;
}

export async function fetchCollabMe(): Promise<CollabAuthUser | null> {
  if (!inMemoryCollabToken) {
    return null;
  }
  try {
    const res = await collabFetch<{ ok: true; user: CollabAuthUser }>('GET', '/api/collab/me', undefined, true);
    const prevJson = inMemoryCollabUser ? JSON.stringify(inMemoryCollabUser) : '';
    const nextJson = JSON.stringify(res.user);
    inMemoryCollabUser = res.user;
    if (prevJson !== nextJson) {
      notifySessionChange();
    }
    return res.user;
  } catch {
    return null;
  }
}

export async function listAdminUsers(): Promise<EntryUserAccount[]> {
  const res = await collabFetch<{ ok: true; users: EntryUserAccount[] }>(
    'GET',
    '/api/collab/admin/users',
    undefined,
    true
  );
  return res.users;
}

export async function createAdminUser(input: {
  email: string;
  password: string;
  name: string;
  isActive?: boolean;
  branches: RbacBranch[];
  permissions: RbacEntryKind[];
  allowedCategories?: AllocationCategory[];
  note?: string;
}): Promise<EntryUserAccount> {
  const res = await collabFetch<{ ok: true; user: EntryUserAccount }>(
    'POST',
    '/api/collab/admin/users',
    input,
    true
  );
  return res.user;
}

export async function updateAdminUser(
  userId: string,
  patch: {
    email?: string;
    name?: string;
    password?: string;
    isActive?: boolean;
    branches?: RbacBranch[];
    permissions?: RbacEntryKind[];
    allowedCategories?: AllocationCategory[];
    note?: string;
  }
): Promise<EntryUserAccount> {
  const res = await collabFetch<{ ok: true; user: EntryUserAccount }>(
    'PUT',
    `/api/collab/admin/users/${encodeURIComponent(userId)}`,
    patch,
    true
  );
  return res.user;
}

export async function deleteAdminUser(userId: string): Promise<void> {
  await collabFetch<{ ok: true }>(
    'DELETE',
    `/api/collab/admin/users/${encodeURIComponent(userId)}`,
    undefined,
    true
  );
}

export async function fetchMasterRef(): Promise<SharedMasterReferenceBundle | null> {
  const res = await collabFetch<{ ok: true; masterRef: SharedMasterReferenceBundle | null }>(
    'GET',
    '/api/collab/master-ref',
    undefined,
    true
  );
  return res.masterRef;
}

export async function publishMasterRef(masterRef: SharedMasterReferenceBundle): Promise<string> {
  const res = await collabFetch<{ ok: true; updatedAt: string }>(
    'POST',
    '/api/collab/master-ref',
    { masterRef },
    true
  );
  return res.updatedAt;
}

export async function fetchSubmissions(): Promise<PendingEntrySubmission[]> {
  const res = await collabFetch<{ ok: true; submissions: PendingEntrySubmission[] }>(
    'GET',
    '/api/collab/submissions',
    undefined,
    true
  );
  return res.submissions;
}

export async function submitPendingEntry(input: {
  branch: RbacBranch;
  entryKind: RbacEntryKind;
  category?: AllocationCategory;
  fy?: string;
  memoNo?: string;
  entryDate?: string;
  summaryTitle: string;
  summaryQtyOrAmt: string;
  payload: Record<string, unknown>;
  scannedPages?: ScannedAttachmentPage[];
}): Promise<PendingEntrySubmission> {
  const res = await collabFetch<{ ok: true; submission: PendingEntrySubmission }>(
    'POST',
    '/api/collab/submissions',
    input,
    true
  );
  return res.submission;
}

export async function resubmitEntry(
  submissionId: string,
  input: {
    branch?: RbacBranch;
    entryKind?: RbacEntryKind;
    category?: AllocationCategory;
    fy?: string;
    memoNo?: string;
    entryDate?: string;
    summaryTitle?: string;
    summaryQtyOrAmt?: string;
    payload: Record<string, unknown>;
    scannedPages?: ScannedAttachmentPage[];
  }
): Promise<PendingEntrySubmission> {
  const res = await collabFetch<{ ok: true; submission: PendingEntrySubmission }>(
    'PUT',
    `/api/collab/submissions/${encodeURIComponent(submissionId)}`,
    input,
    true
  );
  return res.submission;
}

export async function reviewSubmissions(params: {
  ids: string[];
  action: 'approve' | 'return';
  reviewNote?: string;
}): Promise<{ updatedIds: string[]; submissions: PendingEntrySubmission[] }> {
  const res = await collabFetch<{
    ok: true;
    updatedIds: string[];
    submissions: PendingEntrySubmission[];
  }>('POST', '/api/collab/submissions/review', params, true);
  return { updatedIds: res.updatedIds, submissions: res.submissions };
}

export async function rowActionSubmission(
  submissionId: string,
  params: {
    action: 'save_edit' | 'approve_rows' | 'return_rows';
    rowIndices?: number[];
    reviewNote?: string;
    category?: AllocationCategory;
    memoNo?: string;
    entryDate?: string;
    summaryTitle?: string;
    summaryQtyOrAmt?: string;
    payload?: Record<string, unknown>;
  }
): Promise<{
  submission: PendingEntrySubmission;
  createdSplit?: PendingEntrySubmission;
  submissions: PendingEntrySubmission[];
}> {
  const res = await collabFetch<{
    ok: true;
    submission: PendingEntrySubmission;
    createdSplit?: PendingEntrySubmission;
    submissions: PendingEntrySubmission[];
  }>('POST', `/api/collab/submissions/${encodeURIComponent(submissionId)}/row-action`, params, true);
  return {
    submission: res.submission,
    ...(res.createdSplit ? { createdSplit: res.createdSplit } : {}),
    submissions: res.submissions,
  };
}

export async function deleteSubmission(submissionId: string): Promise<void> {
  await collabFetch<{ ok: true }>(
    'DELETE',
    `/api/collab/submissions/${encodeURIComponent(submissionId)}`,
    undefined,
    true
  );
}
