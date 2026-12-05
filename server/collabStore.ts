import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CollabAuthUser,
  CollabServerStatus,
  EntryUserAccount,
  PendingEntrySubmission,
  RbacBranch,
  RbacEntryKind,
  ScannedAttachmentPage,
  SharedMasterReferenceBundle,
} from '../src/types/collab.ts';
import type { AllocationCategory } from '../src/types/allocation.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const COLLAB_DATA_FILE = path.join(__dirname, '..', 'data', 'collab-state.json');

interface StoredEntryUser extends EntryUserAccount {
  passwordHash: string;
  passwordSalt: string;
}

interface CollabPersistedState {
  adminEmail: string | null;
  adminPassHash: string | null;
  adminPassSalt: string | null;
  users: StoredEntryUser[];
  submissions: PendingEntrySubmission[];
  masterRef: SharedMasterReferenceBundle | null;
}

const VALID_BRANCHES = new Set<RbacBranch>(['upazila', 'lsd', 'accounts']);
const VALID_PERMS = new Set<RbacEntryKind>([
  'ministry',
  'dc',
  'uno',
  'ucf',
  'challan',
  'do',
  'lsd_khamar',
  'lsd_delivery',
  'lsd_empty_bag',
  'lsd_shortfall',
  'acc_allot',
  'acc_bill',
  'acc_salary',
]);

// Ephemeral fallback secret kept ONLY in process memory if SESSION_SECRET is unset
const PROCESS_SESSION_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Simple in-memory login rate limiter (max 12 failures per 10 mins per key)
const loginAttempts = new Map<string, { count: number; resetAt: number }>();

export function checkLoginRateLimit(key: string): { allowed: boolean; retryAfterSec?: number } {
  const now = Date.now();
  for (const [k, v] of loginAttempts.entries()) {
    if (v.resetAt <= now) loginAttempts.delete(k);
  }
  const cur = loginAttempts.get(key);
  if (!cur) return { allowed: true };
  if (cur.count >= 12 && cur.resetAt > now) {
    return { allowed: false, retryAfterSec: Math.ceil((cur.resetAt - now) / 1000) };
  }
  return { allowed: true };
}

export function recordLoginFailure(key: string): void {
  const now = Date.now();
  const cur = loginAttempts.get(key);
  if (!cur || cur.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 10 * 60 * 1000 });
  } else {
    cur.count += 1;
  }
}

export function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

function hashPasswordScrypt(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

function verifyPasswordScrypt(password: string, expectedHash: string, salt: string): boolean {
  if (!password || !expectedHash || !salt) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

let cachedState: CollabPersistedState | null = null;

function readState(): CollabPersistedState {
  if (cachedState) return cachedState;
  try {
    if (fs.existsSync(COLLAB_DATA_FILE)) {
      const raw = fs.readFileSync(COLLAB_DATA_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<CollabPersistedState>;
      cachedState = {
        adminEmail: typeof parsed.adminEmail === 'string' ? parsed.adminEmail : null,
        adminPassHash: typeof parsed.adminPassHash === 'string' ? parsed.adminPassHash : null,
        adminPassSalt: typeof parsed.adminPassSalt === 'string' ? parsed.adminPassSalt : null,
        users: Array.isArray(parsed.users) ? parsed.users : [],
        submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
        masterRef: parsed.masterRef && typeof parsed.masterRef === 'object' ? parsed.masterRef : null,
      };
      return cachedState;
    }
  } catch {
    // ignore corrupt/missing file
  }
  cachedState = {
    adminEmail: null,
    adminPassHash: null,
    adminPassSalt: null,
    users: [],
    submissions: [],
    masterRef: null,
  };
  return cachedState;
}

function writeState(next: CollabPersistedState): void {
  cachedState = next;
  try {
    const dir = path.dirname(COLLAB_DATA_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${COLLAB_DATA_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tmp, COLLAB_DATA_FILE);
  } catch {
    // ignore disk error if ephemeral fs is read-only
  }
}

function toPublicUser(u: StoredEntryUser): EntryUserAccount {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    isActive: u.isActive,
    branches: u.branches,
    permissions: u.permissions,
    ...(u.allowedCategories && u.allowedCategories.length > 0
      ? { allowedCategories: u.allowedCategories }
      : {}),
    ...(u.note ? { note: u.note } : {}),
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function sanitizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

function sanitizeBranches(list: unknown): RbacBranch[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.filter((b): b is RbacBranch => VALID_BRANCHES.has(b as RbacBranch))));
}

function sanitizePermissions(list: unknown): RbacEntryKind[] {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.filter((p): p is RbacEntryKind => VALID_PERMS.has(p as RbacEntryKind))));
}

export interface SignedSessionPayload {
  sub: string;
  role: 'admin' | 'entry_user';
  email: string;
  exp: number;
}

export function mintSessionToken(payload: Omit<SignedSessionPayload, 'exp'>): string {
  const full: SignedSessionPayload = {
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', PROCESS_SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): SignedSessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;
  try {
    const expectedSig = crypto
      .createHmac('sha256', PROCESS_SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    if (!timingSafeStringEqual(sig, expectedSig)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedSessionPayload;
    if (!decoded || typeof decoded.exp !== 'number' || decoded.exp <= Date.now()) {
      return null;
    }
    if (decoded.role !== 'admin' && decoded.role !== 'entry_user') return null;
    return decoded;
  } catch {
    return null;
  }
}

export function resolveAuthUserFromToken(token: string | undefined | null): CollabAuthUser | null {
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const state = readState();
  if (payload.role === 'admin') {
    return {
      id: 'admin',
      email: payload.email || state.adminEmail || 'admin@local',
      name: 'অ্যাডমিন',
      role: 'admin',
      branches: ['upazila', 'lsd', 'accounts'],
      permissions: Array.from(VALID_PERMS),
    };
  }
  const user = state.users.find((u) => u.id === payload.sub);
  if (!user || !user.isActive) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: 'entry_user',
    branches: user.branches,
    permissions: user.permissions,
    allowedCategories: user.allowedCategories,
  };
}

export function getCollabServerStatus(): CollabServerStatus {
  const state = readState();
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();
  const pendingCount = state.submissions.filter((s) => s.status === 'pending').length;
  const returnedCount = state.submissions.filter((s) => s.status === 'returned').length;
  const hint = state.adminEmail
    ? state.adminEmail.replace(/(^.{2})[^@]*(@.*$)/, '$1***$2')
    : null;
  return {
    adminConfigured: Boolean(envPass || state.adminPassHash || state.adminEmail),
    adminEmailHint: hint,
    requiresPasscodeEnv: Boolean(envPass),
    entryUserCount: state.users.length,
    pendingCount,
    returnedCount,
    masterRefUpdatedAt: state.masterRef?.updatedAt || null,
  };
}

export function setupOrLoginAdminWithPasscode(params: {
  passcode: string;
  adminEmail?: string;
}): { ok: true; token: string; user: CollabAuthUser } | { ok: false; error: string; status: number } {
  const pass = String(params.passcode || '').trim();
  if (pass.length < 4) {
    return { ok: false, error: 'অ্যাডমিন পাসকোড কমপক্ষে ৪ অক্ষরের হতে হবে।', status: 400 };
  }
  const state = readState();
  const envPass = (process.env.ADMIN_PASSCODE || '').trim();

  if (envPass) {
    if (!timingSafeStringEqual(pass, envPass)) {
      return { ok: false, error: 'অ্যাডমিন পাসকোড সঠিক নয়।', status: 401 };
    }
    const email = sanitizeEmail(params.adminEmail || state.adminEmail || 'admin@office.gov.bd');
    if (!state.adminEmail && params.adminEmail) {
      writeState({ ...state, adminEmail: email });
    }
    const token = mintSessionToken({ sub: 'admin', role: 'admin', email });
    return {
      ok: true,
      token,
      user: {
        id: 'admin',
        email,
        name: 'অ্যাডমিন',
        role: 'admin',
        branches: ['upazila', 'lsd', 'accounts'],
        permissions: Array.from(VALID_PERMS),
      },
    };
  }

  if (!state.adminPassHash || !state.adminPassSalt) {
    // First-time Admin passcode setup
    const { hash, salt } = hashPasswordScrypt(pass);
    const email = sanitizeEmail(params.adminEmail || state.adminEmail || 'admin@office.gov.bd');
    writeState({
      ...state,
      adminEmail: email,
      adminPassHash: hash,
      adminPassSalt: salt,
    });
    const token = mintSessionToken({ sub: 'admin', role: 'admin', email });
    return {
      ok: true,
      token,
      user: {
        id: 'admin',
        email,
        name: 'অ্যাডমিন',
        role: 'admin',
        branches: ['upazila', 'lsd', 'accounts'],
        permissions: Array.from(VALID_PERMS),
      },
    };
  }

  if (!verifyPasswordScrypt(pass, state.adminPassHash, state.adminPassSalt)) {
    return { ok: false, error: 'অ্যাডমিন পাসকোড সঠিক নয়।', status: 401 };
  }

  const email = state.adminEmail || 'admin@office.gov.bd';
  const token = mintSessionToken({ sub: 'admin', role: 'admin', email });
  return {
    ok: true,
    token,
    user: {
      id: 'admin',
      email,
      name: 'অ্যাডমিন',
      role: 'admin',
      branches: ['upazila', 'lsd', 'accounts'],
      permissions: Array.from(VALID_PERMS),
    },
  };
}

export async function authenticateAdminViaGoogleToken(
  googleAccessToken: string
): Promise<{ ok: true; token: string; user: CollabAuthUser } | { ok: false; error: string; status: number }> {
  const cleanToken = String(googleAccessToken || '').trim();
  if (!cleanToken) {
    return { ok: false, error: 'Google অ্যাক্সেস টোকেন পাওয়া যায়নি।', status: 400 };
  }

  try {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${cleanToken}` },
    });
    if (!resp.ok) {
      return { ok: false, error: 'Google টোকেন যাচাই করা যায়নি (পুনরায় Sign-In করুন)।', status: 401 };
    }
    const info = (await resp.json()) as { email?: string; email_verified?: boolean; name?: string };
    const email = sanitizeEmail(info.email || '');
    if (!email || info.email_verified === false) {
      return { ok: false, error: 'যাচাইকৃত Google ইমেইল পাওয়া যায়নি।', status: 401 };
    }

    const state = readState();
    if (!state.adminEmail) {
      // First Google-verified Admin claim binds adminEmail
      writeState({ ...state, adminEmail: email });
    } else if (state.adminEmail !== email) {
      return {
        ok: false,
        error: `এই ইমেইল (${email}) অ্যাডমিন হিসেবে অনুমোদিত নয়।`,
        status: 403,
      };
    }

    const token = mintSessionToken({ sub: 'admin', role: 'admin', email });
    return {
      ok: true,
      token,
      user: {
        id: 'admin',
        email,
        name: info.name || 'অ্যাডমিন',
        role: 'admin',
        branches: ['upazila', 'lsd', 'accounts'],
        permissions: Array.from(VALID_PERMS),
      },
    };
  } catch {
    return { ok: false, error: 'Google পরিচয় যাচাই ব্যর্থ হয়েছে।', status: 502 };
  }
}

export function changeAdminPasscode(newPasscode: string): { ok: true } | { ok: false; error: string } {
  const pass = String(newPasscode || '').trim();
  if (pass.length < 4) {
    return { ok: false, error: 'নতুন অ্যাডমিন পাসকোড কমপক্ষে ৪ অক্ষরের হতে হবে।' };
  }
  const state = readState();
  const { hash, salt } = hashPasswordScrypt(pass);
  writeState({
    ...state,
    adminPassHash: hash,
    adminPassSalt: salt,
  });
  return { ok: true };
}

export function loginEntryUser(
  emailRaw: string,
  passwordRaw: string
): { ok: true; token: string; user: CollabAuthUser } | { ok: false; error: string; status: number } {
  const email = sanitizeEmail(emailRaw);
  const password = String(passwordRaw || '');
  if (!email || !password) {
    return { ok: false, error: 'ইমেইল এবং পাসওয়ার্ড উভয়ই দিন।', status: 400 };
  }
  const state = readState();
  const user = state.users.find((u) => u.email === email);
  if (!user || !verifyPasswordScrypt(password, user.passwordHash, user.passwordSalt)) {
    return { ok: false, error: 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।', status: 401 };
  }
  if (!user.isActive) {
    return {
      ok: false,
      error: 'আপনার অ্যাকাউন্টটি অ্যাডমিন সাময়িকভাবে নিষ্ক্রিয় করেছেন।',
      status: 403,
    };
  }
  const token = mintSessionToken({ sub: user.id, role: 'entry_user', email: user.email });
  return {
    ok: true,
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: 'entry_user',
      branches: user.branches,
      permissions: user.permissions,
      allowedCategories: user.allowedCategories,
    },
  };
}

export function listEntryUsers(): EntryUserAccount[] {
  return readState().users.map(toPublicUser);
}

export function createEntryUser(input: {
  email: string;
  password: string;
  name: string;
  isActive?: boolean;
  branches: RbacBranch[];
  permissions: RbacEntryKind[];
  allowedCategories?: AllocationCategory[];
  note?: string;
}): { ok: true; user: EntryUserAccount } | { ok: false; error: string } {
  const email = sanitizeEmail(input.email);
  const name = String(input.name || '').trim();
  const password = String(input.password || '');
  if (!email || !email.includes('@')) {
    return { ok: false, error: 'সঠিক ইমেইল অ্যাড্রেস লিখুন।' };
  }
  if (!name) {
    return { ok: false, error: 'ব্যবহারকারীর নাম লিখুন।' };
  }
  if (password.length < 4) {
    return { ok: false, error: 'পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের দিন।' };
  }
  const branches = sanitizeBranches(input.branches);
  const permissions = sanitizePermissions(input.permissions);
  if (branches.length === 0 || permissions.length === 0) {
    return { ok: false, error: 'অন্তত একটি শাখা ও একটি এন্ট্রি কাজের অনুমতি নির্বাচন করুন।' };
  }

  const state = readState();
  if (state.users.some((u) => u.email === email)) {
    return { ok: false, error: `"${email}" ইমেইলে ইতিমধ্যে একটি ইউজার অ্যাকাউন্ট রয়েছে।` };
  }

  const { hash, salt } = hashPasswordScrypt(password);
  const nowIso = new Date().toISOString();
  const created: StoredEntryUser = {
    id: `usr-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    email,
    name,
    isActive: input.isActive !== false,
    branches,
    permissions,
    ...(Array.isArray(input.allowedCategories) && input.allowedCategories.length > 0
      ? { allowedCategories: input.allowedCategories }
      : {}),
    ...(input.note?.trim() ? { note: input.note.trim() } : {}),
    passwordHash: hash,
    passwordSalt: salt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeState({
    ...state,
    users: [created, ...state.users],
  });
  return { ok: true, user: toPublicUser(created) };
}

export function updateEntryUser(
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
): { ok: true; user: EntryUserAccount } | { ok: false; error: string } {
  const state = readState();
  const target = state.users.find((u) => u.id === userId);
  if (!target) {
    return { ok: false, error: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।' };
  }
  const nextEmail = patch.email !== undefined ? sanitizeEmail(patch.email) : target.email;
  if (!nextEmail || !nextEmail.includes('@')) {
    return { ok: false, error: 'সঠিক ইমেইল অ্যাড্রেস লিখুন।' };
  }
  if (state.users.some((u) => u.id !== userId && u.email === nextEmail)) {
    return { ok: false, error: `"${nextEmail}" ইমেইলটি অন্য ইউজারের সাথে ব্যবহৃত হচ্ছে।` };
  }
  const nextName = patch.name !== undefined ? String(patch.name).trim() : target.name;
  if (!nextName) {
    return { ok: false, error: 'ব্যবহারকারীর নাম খালি রাখা যাবে না।' };
  }

  let nextHash = target.passwordHash;
  let nextSalt = target.passwordSalt;
  if (patch.password !== undefined && patch.password.trim().length > 0) {
    if (patch.password.trim().length < 4) {
      return { ok: false, error: 'নতুন পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে।' };
    }
    const hashed = hashPasswordScrypt(patch.password.trim());
    nextHash = hashed.hash;
    nextSalt = hashed.salt;
  }

  const nextBranches =
    patch.branches !== undefined ? sanitizeBranches(patch.branches) : target.branches;
  const nextPerms =
    patch.permissions !== undefined ? sanitizePermissions(patch.permissions) : target.permissions;

  const updated: StoredEntryUser = {
    ...target,
    email: nextEmail,
    name: nextName,
    isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : target.isActive,
    branches: nextBranches,
    permissions: nextPerms,
    allowedCategories:
      patch.allowedCategories !== undefined
        ? patch.allowedCategories.length > 0
          ? patch.allowedCategories
          : undefined
        : target.allowedCategories,
    note: patch.note !== undefined ? patch.note.trim() || undefined : target.note,
    passwordHash: nextHash,
    passwordSalt: nextSalt,
    updatedAt: new Date().toISOString(),
  };

  writeState({
    ...state,
    users: state.users.map((u) => (u.id === userId ? updated : u)),
  });
  return { ok: true, user: toPublicUser(updated) };
}

export function deleteEntryUser(userId: string): { ok: true } | { ok: false; error: string } {
  const state = readState();
  if (!state.users.some((u) => u.id === userId)) {
    return { ok: false, error: 'ব্যবহারকারী পাওয়া যায়নি।' };
  }
  writeState({
    ...state,
    users: state.users.filter((u) => u.id !== userId),
  });
  return { ok: true };
}

export function getMasterReferenceBundle(): SharedMasterReferenceBundle | null {
  return readState().masterRef;
}

export function saveMasterReferenceBundle(bundle: SharedMasterReferenceBundle): SharedMasterReferenceBundle {
  const state = readState();
  const next: SharedMasterReferenceBundle = {
    ...bundle,
    updatedAt: new Date().toISOString(),
  };
  writeState({
    ...state,
    masterRef: next,
  });
  return next;
}

function sanitizeScannedPages(raw: unknown): ScannedAttachmentPage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 6)
    .filter((p): p is ScannedAttachmentPage => Boolean(p && typeof p.dataUrl === 'string' && p.dataUrl.startsWith('data:')))
    .map((p) => ({
      mimeType: typeof p.mimeType === 'string' && p.mimeType ? p.mimeType : 'image/jpeg',
      dataUrl: p.dataUrl,
      bytes: Number(p.bytes) || p.dataUrl.length,
    }));
}

export function listSubmissionsForAuthUser(authUser: CollabAuthUser): PendingEntrySubmission[] {
  const all = readState().submissions;
  if (authUser.role === 'admin') {
    return all;
  }
  return all.filter((s) => s.submittedById === authUser.id);
}

export function createPendingSubmission(
  authUser: CollabAuthUser,
  input: {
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
  }
): { ok: true; submission: PendingEntrySubmission } | { ok: false; error: string; status: number } {
  if (!VALID_BRANCHES.has(input.branch) || !VALID_PERMS.has(input.entryKind)) {
    return { ok: false, error: 'অবৈধ শাখা বা এন্ট্রি ধরন।', status: 400 };
  }
  if (authUser.role === 'entry_user') {
    if (!authUser.branches.includes(input.branch) || !authUser.permissions.includes(input.entryKind)) {
      return { ok: false, error: 'এই শাখা বা ধাপে আপনার এন্ট্রি দেওয়ার অনুমতি নেই।', status: 403 };
    }
    if (
      input.category &&
      Array.isArray(authUser.allowedCategories) &&
      authUser.allowedCategories.length > 0 &&
      !authUser.allowedCategories.includes(input.category)
    ) {
      return {
        ok: false,
        error: `"${input.category}" খাতে আপনার এন্ট্রি করার অনুমতি নেই।`,
        status: 403,
      };
    }
  }
  if (!input.payload || typeof input.payload !== 'object') {
    return { ok: false, error: 'এন্ট্রি ডেটা পাওয়া যায়নি।', status: 400 };
  }

  const nowIso = new Date().toISOString();
  const created: PendingEntrySubmission = {
    id: `sub-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    status: 'pending',
    branch: input.branch,
    entryKind: input.entryKind,
    ...(input.category ? { category: input.category } : {}),
    ...(input.fy ? { fy: String(input.fy) } : {}),
    ...(input.memoNo ? { memoNo: String(input.memoNo).trim() } : {}),
    ...(input.entryDate ? { entryDate: String(input.entryDate).trim() } : {}),
    summaryTitle: String(input.summaryTitle || 'নতুন পেন্ডিং এন্ট্রি').trim(),
    summaryQtyOrAmt: String(input.summaryQtyOrAmt || '').trim(),
    payload: input.payload,
    scannedPages: sanitizeScannedPages(input.scannedPages),
    submittedById: authUser.id,
    submittedByEmail: authUser.email,
    submittedByName: authUser.name,
    submittedAt: nowIso,
    updatedAt: nowIso,
    editRevision: 1,
  };

  const state = readState();
  writeState({
    ...state,
    submissions: [created, ...state.submissions],
  });
  return { ok: true, submission: created };
}

export function resubmitReturnedSubmission(
  authUser: CollabAuthUser,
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
): { ok: true; submission: PendingEntrySubmission } | { ok: false; error: string; status: number } {
  const state = readState();
  const target = state.submissions.find((s) => s.id === submissionId);
  if (!target) {
    return { ok: false, error: 'এন্ট্রিটি খুঁজে পাওয়া যায়নি।', status: 404 };
  }
  if (authUser.role !== 'admin' && target.submittedById !== authUser.id) {
    return { ok: false, error: 'অন্যের এন্ট্রি সম্পাদনার অনুমতি নেই।', status: 403 };
  }
  if (target.status === 'approved') {
    return { ok: false, error: 'অনুমোদিত এন্ট্রি পরিবর্তন করা যাবে না।', status: 400 };
  }

  const nextBranch = input.branch && VALID_BRANCHES.has(input.branch) ? input.branch : target.branch;
  const nextKind =
    input.entryKind && VALID_PERMS.has(input.entryKind) ? input.entryKind : target.entryKind;

  if (authUser.role === 'entry_user') {
    if (!authUser.branches.includes(nextBranch) || !authUser.permissions.includes(nextKind)) {
      return { ok: false, error: 'এই শাখা বা ধাপে আপনার এন্ট্রির অনুমতি নেই।', status: 403 };
    }
  }

  const nowIso = new Date().toISOString();
  const updated: PendingEntrySubmission = {
    ...target,
    status: 'pending',
    branch: nextBranch,
    entryKind: nextKind,
    category: input.category !== undefined ? input.category : target.category,
    fy: input.fy !== undefined ? input.fy : target.fy,
    memoNo: input.memoNo !== undefined ? String(input.memoNo).trim() : target.memoNo,
    entryDate: input.entryDate !== undefined ? String(input.entryDate).trim() : target.entryDate,
    summaryTitle: input.summaryTitle ? String(input.summaryTitle).trim() : target.summaryTitle,
    summaryQtyOrAmt:
      input.summaryQtyOrAmt !== undefined
        ? String(input.summaryQtyOrAmt).trim()
        : target.summaryQtyOrAmt,
    payload: input.payload,
    scannedPages:
      input.scannedPages !== undefined
        ? sanitizeScannedPages(input.scannedPages)
        : target.scannedPages,
    updatedAt: nowIso,
    editRevision: (target.editRevision || 1) + 1,
    reviewNote: target.reviewNote,
  };

  writeState({
    ...state,
    submissions: state.submissions.map((s) => (s.id === submissionId ? updated : s)),
  });
  return { ok: true, submission: updated };
}

export function reviewSubmissionsByAdmin(
  adminUser: CollabAuthUser,
  params: {
    ids: string[];
    action: 'approve' | 'return';
    reviewNote?: string;
  }
): { ok: true; updatedIds: string[]; submissions: PendingEntrySubmission[] } {
  const idSet = new Set(Array.isArray(params.ids) ? params.ids : []);
  const state = readState();
  const nowIso = new Date().toISOString();
  const updatedIds: string[] = [];

  const nextList = state.submissions.map((sub) => {
    if (!idSet.has(sub.id)) return sub;
    if (sub.status === 'approved' && params.action === 'approve') return sub;
    updatedIds.push(sub.id);
    if (params.action === 'approve') {
      return {
        ...sub,
        status: 'approved' as const,
        reviewedByEmail: adminUser.email,
        reviewedAt: nowIso,
        approvedAt: nowIso,
        reviewNote: params.reviewNote?.trim() || undefined,
        updatedAt: nowIso,
      };
    }
    return {
      ...sub,
      status: 'returned' as const,
      reviewedByEmail: adminUser.email,
      reviewedAt: nowIso,
      reviewNote: params.reviewNote?.trim() || 'অনুগ্রহ করে তথ্য যাচাই করে সংশোধনপূর্বক পুনরায় পাঠান।',
      updatedAt: nowIso,
    };
  });

  writeState({
    ...state,
    submissions: nextList,
  });

  return {
    ok: true,
    updatedIds,
    submissions: nextList,
  };
}

export function deleteSubmissionByActor(
  authUser: CollabAuthUser,
  submissionId: string
): { ok: true } | { ok: false; error: string; status: number } {
  const state = readState();
  const target = state.submissions.find((s) => s.id === submissionId);
  if (!target) {
    return { ok: false, error: 'এন্ট্রিটি পাওয়া যায়নি।', status: 404 };
  }
  if (authUser.role !== 'admin') {
    if (target.submittedById !== authUser.id || target.status === 'approved') {
      return { ok: false, error: 'এই এন্ট্রি মুছে ফেলার অনুমতি নেই।', status: 403 };
    }
  }
  writeState({
    ...state,
    submissions: state.submissions.filter((s) => s.id !== submissionId),
  });
  return { ok: true };
}
