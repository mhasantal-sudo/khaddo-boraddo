import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Edit3,
  ExternalLink,
  KeyRound,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { CATEGORIES, type AllocationCategory, type AllocationDatabase } from '../types/allocation';
import {
  RBAC_BRANCH_META,
  RBAC_PERMISSION_LIST,
  type CollabAuthUser,
  type CollabServerStatus,
  type EntryUserAccount,
  type RbacBranch,
  type RbacEntryKind,
} from '../types/collab';
import {
  adminLoginWithGoogleToken,
  adminLoginWithPasscode,
  changeAdminPasscodeApi,
  createAdminUser,
  deleteAdminUser,
  fetchCollabStatus,
  listAdminUsers,
  publishMasterRef,
  updateAdminUser,
} from '../shared/collabClient';
import { buildSharedMasterReferenceBundle } from '../store/useAllocationStore';
import { LIVE_PWA_APP_URL } from '../shared/googleAuth';
import { toBnDigits } from '../shared/bnUtils';
import { EntryApkExportModal } from '../entry-app/EntryApkExportModal';

interface AdminAccessPanelProps {
  db: AllocationDatabase;
  collabUser: CollabAuthUser | null;
  googleAccessToken: string | null;
  googleEmail?: string | null;
  onAdminSessionChanged?: () => void;
}

export const AdminAccessPanel: React.FC<AdminAccessPanelProps> = ({
  db,
  collabUser,
  googleAccessToken,
  googleEmail,
  onAdminSessionChanged,
}) => {
  const [status, setStatus] = useState<CollabServerStatus | null>(null);
  const [users, setUsers] = useState<EntryUserAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [adminEmailInput, setAdminEmailInput] = useState(googleEmail || '');
  const [newPasscodeInput, setNewPasscodeInput] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedEntryLink, setCopiedEntryLink] = useState(false);
  const [showEntryApkModal, setShowEntryApkModal] = useState(false);

  // User Create / Edit Form
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [uActive, setUActive] = useState(true);
  const [uBranches, setUBranches] = useState<RbacBranch[]>(['upazila']);
  const [uPerms, setUPerms] = useState<RbacEntryKind[]>(['ministry', 'dc', 'uno', 'ucf']);
  const [uCategories, setUCategories] = useState<AllocationCategory[]>([]);
  const [uNote, setUNote] = useState('');

  const isAdminUnlocked = collabUser?.role === 'admin';
  const lastRevRef = useRef<string>('');

  const refreshData = useCallback(
    async (forceAdminUnlocked?: boolean) => {
      const unlocked = forceAdminUnlocked ?? isAdminUnlocked;
      try {
        const st = await fetchCollabStatus();
        lastRevRef.current = st.revision || `${st.entryUserCount}:${st.pendingCount}`;
        setStatus(st);
        if (unlocked) {
          const list = await listAdminUsers();
          setUsers(list);
          setStatus((prev) =>
            prev
              ? { ...prev, entryUserCount: Math.max(prev.entryUserCount, list.length) }
              : prev
          );
        }
      } catch (err) {
        if (unlocked) {
          setFeedback({
            type: 'err',
            text:
              err instanceof Error
                ? err.message
                : 'সার্ভার থেকে এন্ট্রি ইউজার তালিকা রিফ্রেশ করা যায়নি।',
          });
        }
      }
    },
    [isAdminUnlocked]
  );

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  // Live background sync so new submissions or edits appear without manual refresh
  useEffect(() => {
    let active = true;
    const poll = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const st = await fetchCollabStatus();
        if (!active) return;
        const rev = st.revision || `${st.entryUserCount}:${st.pendingCount}`;
        if (rev !== lastRevRef.current) {
          lastRevRef.current = rev;
          setStatus(st);
          if (isAdminUnlocked) {
            const list = await listAdminUsers();
            if (active) setUsers(list);
          }
        }
      } catch {
        // ignore transient offline checks
      }
    };
    const onWake = () => {
      if (document.visibilityState === 'visible') void poll();
    };
    window.addEventListener('focus', onWake);
    document.addEventListener('visibilitychange', onWake);
    const id = window.setInterval(() => void poll(), 5000);
    return () => {
      active = false;
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onWake);
      window.clearInterval(id);
    };
  }, [isAdminUnlocked]);

  useEffect(() => {
    if (googleEmail && !adminEmailInput) {
      setAdminEmailInput(googleEmail);
    }
  }, [googleEmail, adminEmailInput]);

  const handleSyncMasterRef = async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const bundle = buildSharedMasterReferenceBundle(db);
      await publishMasterRef(bundle);
      setFeedback({
        type: 'ok',
        text: 'ইউনিয়ন, ডিলার, প্রাপক, এলএসডি ও অর্থ খাতের মাস্টার তালিকা সার্ভারে সিঙ্ক হয়েছে।',
      });
      await refreshData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'মাস্টার তালিকা সিঙ্ক করা যায়নি।',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleUnlockByPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      await adminLoginWithPasscode(passcodeInput, adminEmailInput || undefined);
      setPasscodeInput('');
      // Immediately sync master reference bundle after Admin unlocks
      try {
        await publishMasterRef(buildSharedMasterReferenceBundle(db));
      } catch {
        // non-fatal
      }
      onAdminSessionChanged?.();
      setFeedback({ type: 'ok', text: 'অ্যাডমিন প্যানেল আনলক হয়েছে এবং মাস্টার ডেটা সিঙ্ক হয়েছে।' });
      await refreshData(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'অ্যাডমিন আনলক ব্যর্থ হয়েছে।',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleUnlockByGoogle = async () => {
    if (!googleAccessToken) return;
    setLoading(true);
    setFeedback(null);
    try {
      await adminLoginWithGoogleToken(googleAccessToken);
      try {
        await publishMasterRef(buildSharedMasterReferenceBundle(db));
      } catch {
        // non-fatal
      }
      onAdminSessionChanged?.();
      setFeedback({ type: 'ok', text: 'Google অ্যাকাউন্ট দিয়ে অ্যাডমিন সেশন চালু হয়েছে।' });
      await refreshData(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Google যাচাই ব্যর্থ হয়েছে।',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleChangePasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      await changeAdminPasscodeApi(newPasscodeInput);
      setNewPasscodeInput('');
      setFeedback({ type: 'ok', text: 'অ্যাডমিন পাসকোড সফলভাবে পরিবর্তন করা হয়েছে।' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'পাসকোড পরিবর্তন করা যায়নি।',
      });
    } finally {
      setLoading(false);
    }
  };

  const openCreateForm = () => {
    setEditingUserId(null);
    setUName('');
    setUEmail('');
    setUPassword('');
    setUActive(true);
    setUBranches(['upazila']);
    setUPerms(['ministry', 'dc', 'uno', 'ucf', 'challan', 'do']);
    setUCategories([]);
    setUNote('');
    setShowForm(true);
  };

  const openEditForm = (u: EntryUserAccount) => {
    setEditingUserId(u.id);
    setUName(u.name);
    setUEmail(u.email);
    setUPassword('');
    setUActive(u.isActive);
    setUBranches(u.branches);
    setUPerms(u.permissions);
    setUCategories(u.allowedCategories || []);
    setUNote(u.note || '');
    setShowForm(true);
  };

  const toggleBranch = (b: RbacBranch) => {
    setUBranches((prev) => {
      const exists = prev.includes(b);
      const next = exists ? prev.filter((x) => x !== b) : [...prev, b];
      if (!exists) {
        const defaultBranchPerms = RBAC_PERMISSION_LIST.filter((p) => p.branch === b).map(
          (p) => p.key
        );
        setUPerms((cur) => Array.from(new Set([...cur, ...defaultBranchPerms])));
      } else {
        setUPerms((cur) =>
          cur.filter((p) => RBAC_PERMISSION_LIST.find((m) => m.key === p)?.branch !== b)
        );
      }
      return next;
    });
  };

  const togglePerm = (perm: RbacEntryKind, branch: RbacBranch) => {
    setUPerms((prev) => {
      const next = prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm];
      if (!prev.includes(perm) && !uBranches.includes(branch)) {
        setUBranches((b) => Array.from(new Set([...b, branch])));
      }
      return next;
    });
  };

  const toggleCategory = (cat: AllocationCategory) => {
    setUCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setFeedback(null);
    try {
      if (editingUserId) {
        const updated = await updateAdminUser(editingUserId, {
          name: uName,
          email: uEmail,
          ...(uPassword.trim() ? { password: uPassword.trim() } : {}),
          isActive: uActive,
          branches: uBranches,
          permissions: uPerms,
          allowedCategories: uCategories,
          note: uNote,
        });
        setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        setFeedback({ type: 'ok', text: `ইউজার "${uName}"-এর তথ্য ও অনুমতি হালনাগাদ হয়েছে।` });
      } else {
        const created = await createAdminUser({
          name: uName,
          email: uEmail,
          password: uPassword,
          isActive: uActive,
          branches: uBranches,
          permissions: uPerms,
          allowedCategories: uCategories,
          note: uNote,
        });
        setUsers((prev) => {
          const next = [created, ...prev.filter((item) => item.id !== created.id)];
          setStatus((st) =>
            st ? { ...st, entryUserCount: Math.max(st.entryUserCount, next.length) } : st
          );
          return next;
        });
        setFeedback({
          type: 'ok',
          text: `নতুন এন্ট্রি ইউজার "${uName}" তৈরি হয়েছে। এখন তিনি ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করতে পারবেন।`,
        });
      }
      setShowForm(false);
      setEditingUserId(null);
      try {
        await publishMasterRef(buildSharedMasterReferenceBundle(db));
      } catch {
        // non-fatal background master ref sync
      }
      await refreshData(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ইউজার সংরক্ষণ ব্যর্থ হয়েছে।',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleToggleActive = async (u: EntryUserAccount) => {
    setLoading(true);
    setFeedback(null);
    try {
      const updated = await updateAdminUser(u.id, { isActive: !u.isActive });
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      await refreshData(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'অবস্থা পরিবর্তন করা যায়নি।',
      });
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteUser = async (u: EntryUserAccount) => {
    setLoading(true);
    setFeedback(null);
    try {
      await deleteAdminUser(u.id);
      setUsers((prev) => {
        const next = prev.filter((item) => item.id !== u.id);
        setStatus((st) => (st ? { ...st, entryUserCount: next.length } : st));
        return next;
      });
      setFeedback({ type: 'ok', text: `"${u.name}" অ্যাকাউন্ট মুছে ফেলা হয়েছে।` });
      await refreshData(true);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ইউজার মুছে ফেলা যায়নি।',
      });
    } finally {
      setLoading(false);
    }
  };

  const shareAppUrl =
    typeof window !== 'undefined' &&
    window.location.origin.startsWith('https://') &&
    window.location.hostname !== 'appassets.androidplatform.net'
      ? window.location.origin
      : LIVE_PWA_APP_URL;
  const shareEntryAppUrl = `${shareAppUrl.replace(/\/+$/, '')}/entry.html`;
  const displayedUserCount = isAdminUnlocked
    ? Math.max(users.length, status?.entryUserCount ?? 0)
    : (status?.entryUserCount ?? 0);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50 via-white to-emerald-50 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="h-10 w-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
              অ্যাডমিন অপশন — এন্ট্রি ইউজার ও অ্যাক্সেস নিয়ন্ত্রণ
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              নতুন ইমেইল ও পাসওয়ার্ড দিয়ে আলাদা এন্ট্রি ইউজার তৈরি করুন এবং শাখা ও ফিল্ড অনুযায়ী আলাদা অ্যাক্সেস নির্ধারণ করুন।
              ইউজারদের সব এন্ট্রি আগে অ্যাডমিনের অনুমোদনের জন্য পেন্ডিং থাকবে।
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 font-bold text-slate-700">
            ইউজার: {toBnDigits(displayedUserCount)} জন
          </span>
          <span className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 font-bold text-amber-800">
            পেন্ডিং: {toBnDigits(status?.pendingCount ?? 0)}টি
          </span>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {!isAdminUnlocked ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
            <Lock className="h-4 w-4 text-indigo-600" />
            <span>
              {status?.adminConfigured
                ? 'অ্যাডমিন হিসেবে আনলক করুন'
                : 'প্রথমবার অ্যাডমিন পাসকোড সেট করে চালু করুন'}
            </span>
          </div>

          {googleAccessToken && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-emerald-900">
                আপনি Google-এ সাইন-ইন আছেন ({googleEmail || 'যুক্ত'})। ১-ক্লিকে অ্যাডমিন সেশন চালু করুন:
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleUnlockByGoogle}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Google দিয়ে অ্যাডমিন খুলুন</span>
              </button>
            </div>
          )}

          <form onSubmit={handleUnlockByPasscode} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">অ্যাডমিন ইমেইল</label>
              <input
                type="email"
                value={adminEmailInput}
                onChange={(e) => setAdminEmailInput(e.target.value)}
                placeholder="admin@office.gov.bd"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                {status?.adminConfigured ? 'অ্যাডমিন পাসকোড' : 'নতুন অ্যাডমিন পাসকোড (কমপক্ষে ৪ অক্ষর)'}
              </label>
              <input
                type="password"
                required
                minLength={4}
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-extrabold text-white cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>{status?.adminConfigured ? 'আনলক করুন' : 'সেট ও আনলক করুন'}</span>
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Action Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <UserPlus className="h-4 w-4" />
                <span>নতুন এন্ট্রি ইউজার তৈরি করুন</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleSyncMasterRef}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3 py-2 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>মাস্টার ডেটা সিঙ্ক করুন</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={shareEntryAppUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-3 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>এন্ট্রি অ্যাপ ওয়েব খুলুন</span>
              </a>
              <button
                type="button"
                onClick={() => setShowEntryApkModal(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 px-3 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <Smartphone className="h-3.5 w-3.5" />
                <span>এন্ট্রি অ্যাপ APK ও GitHub পুশ</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareEntryAppUrl);
                  setCopiedEntryLink(true);
                  window.setTimeout(() => setCopiedEntryLink(false), 2500);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedEntryLink ? 'এন্ট্রি লিংক কপি হয়েছে!' : 'এন্ট্রি অ্যাপ লিংক (/entry.html)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(shareAppUrl);
                  setCopiedLink(true);
                  window.setTimeout(() => setCopiedLink(false), 2500);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{copiedLink ? 'মূল লিংক কপি!' : 'মূল অ্যাপ লিংক'}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-[11px] text-emerald-950 leading-relaxed space-y-1">
            <div>
              <strong>স্বয়ংক্রিয় রিয়েল-টাইম লিংক ও অ্যাক্সেস সিঙ্ক:</strong> এখান থেকে তৈরি যেকোনো এন্ট্রি ইউজার আইডি দিয়ে এন্ট্রি অ্যাপ (<code className="font-mono font-bold">/entry.html</code> বা <code className="font-mono font-bold">com.foodalloc.entry</code>) থেকে লগইন করে এন্ট্রি পাঠালে তা সাথে সাথে (স্বয়ংক্রিয় রিফ্রেশে) মূল অ্যাপের উপরের <strong>অনুমোদন</strong> বাটনে শো করবে।
            </div>
            <div className="text-[10.5px] text-emerald-900">
              <strong>সংযুক্ত সার্ভার:</strong> <code className="font-mono">{shareEntryAppUrl}</code>
            </div>
          </div>

          {/* Create / Edit Entry User Form */}
          {showForm && (
            <form
              onSubmit={handleSaveUser}
              className="rounded-2xl border-2 border-indigo-300 bg-white p-4 space-y-4 shadow-sm"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-extrabold text-indigo-950 flex items-center gap-1.5">
                  <Plus className="h-4 w-4" />
                  <span>
                    {editingUserId
                      ? 'এন্ট্রি ইউজার ও অ্যাক্সেস সম্পাদনা'
                      : 'নতুন এন্ট্রি ইউজার অ্যাকাউন্ট তৈরি'}
                  </span>
                </h4>
                <button
                  type="button"
                  onClick={() => setShowForm(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">ইউজারের নাম *</label>
                  <input
                    type="text"
                    required
                    value={uName}
                    onChange={(e) => setUName(e.target.value)}
                    placeholder="যেমন: মো. করিম (অপারেটর)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">লগইন ইমেইল *</label>
                  <input
                    type="email"
                    required
                    value={uEmail}
                    onChange={(e) => setUEmail(e.target.value)}
                    placeholder="operator@example.com"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {editingUserId ? 'নতুন পাসওয়ার্ড (বদলাতে চাইলে)' : 'পাসওয়ার্ড *'}
                  </label>
                  <input
                    type="text"
                    required={!editingUserId}
                    minLength={4}
                    value={uPassword}
                    onChange={(e) => setUPassword(e.target.value)}
                    placeholder={editingUserId ? 'অপরিবর্তিত রাখতে ফাঁকা রাখুন' : 'কমপক্ষে ৪ অক্ষর'}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
                  />
                </div>
              </div>

              {/* Branch Checkboxes */}
              <div className="space-y-1.5">
                <div className="text-xs font-extrabold text-slate-800">১. অনুমোদিত শাখা নির্বাচন করুন:</div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {RBAC_BRANCH_META.map((b) => {
                    const checked = uBranches.includes(b.key);
                    return (
                      <label
                        key={b.key}
                        className={`rounded-xl border p-2.5 cursor-pointer flex items-start gap-2 ${
                          checked
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-950'
                            : 'border-slate-200 bg-slate-50 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBranch(b.key)}
                          className="mt-0.5"
                        />
                        <div>
                          <div className="text-xs font-extrabold">{b.label}</div>
                          <div className="text-[10px] opacity-80">{b.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Granular Permissions */}
              <div className="space-y-2">
                <div className="text-xs font-extrabold text-slate-800">
                  ২. অনুমোদিত এন্ট্রি কাজের ধরন (ফিল্ড/ধাপ):
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {RBAC_BRANCH_META.map((b) => {
                    const items = RBAC_PERMISSION_LIST.filter((p) => p.branch === b.key);
                    return (
                      <div key={b.key} className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5 space-y-1.5">
                        <div className="text-[11px] font-extrabold text-slate-800 border-b border-slate-200 pb-1">
                          {b.label}
                        </div>
                        {items.map((p) => (
                          <label key={p.key} className="flex items-start gap-2 text-xs cursor-pointer">
                            <input
                              type="checkbox"
                              checked={uPerms.includes(p.key)}
                              onChange={() => togglePerm(p.key, b.key)}
                              className="mt-0.5"
                            />
                            <span>
                              <span className="font-bold text-slate-800">{p.label}</span>
                              <span className="block text-[10px] text-slate-500">{p.shortDesc}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Optional Category Scoping */}
              {uBranches.includes('upazila') && (
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold text-slate-800">
                    ৩. নির্দিষ্ট খাতে সীমাবদ্ধ রাখুন (ঐচ্ছিক — কোনোটি টিক না দিলে সব খাত উন্মুক্ত থাকবে):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((c) => {
                      const active = uCategories.includes(c.category);
                      return (
                        <button
                          key={c.category}
                          type="button"
                          onClick={() => toggleCategory(c.category)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                            active
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {c.category}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
                <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={uActive}
                    onChange={(e) => setUActive(e.target.checked)}
                  />
                  <span>অ্যাকাউন্ট সক্রিয় রাখুন</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-extrabold text-white cursor-pointer"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>{editingUserId ? 'পরিবর্তন সেভ করুন' : 'ইউজার তৈরি করুন'}</span>
                </button>
              </div>
            </form>
          )}

          {/* Entry Users List */}
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex items-center justify-between">
              <div className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                <Users className="h-4 w-4 text-indigo-600" />
                <span>তৈরিকৃত এন্ট্রি ইউজার তালিকা ({toBnDigits(users.length)} জন)</span>
              </div>
            </div>
            {users.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                এখনো কোনো এন্ট্রি ইউজার তৈরি করা হয়নি। উপরের “নতুন এন্ট্রি ইউজার তৈরি করুন” বাটনে ক্লিক করুন।
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {users.map((u) => (
                  <div key={u.id} className="p-3.5 flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-slate-900">{u.name}</span>
                        <span className="text-xs font-semibold text-slate-600">{u.email}</span>
                        <span
                          className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                            u.isActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {u.isActive ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[11px]">
                        {u.branches.map((b) => (
                          <span
                            key={b}
                            className="rounded-md bg-indigo-50 border border-indigo-200 px-2 py-0.5 font-bold text-indigo-800"
                          >
                            {RBAC_BRANCH_META.find((m) => m.key === b)?.label || b}
                          </span>
                        ))}
                        <span className="text-slate-500 font-semibold">
                          · অনুমতি: {toBnDigits(u.permissions.length)}টি ধাপ
                        </span>
                        {u.allowedCategories && u.allowedCategories.length > 0 && (
                          <span className="text-emerald-700 font-semibold">
                            · খাত সীমাবদ্ধ ({toBnDigits(u.allowedCategories.length)}টি)
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(u)}
                        className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>অ্যাক্সেস / পাসওয়ার্ড</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleActive(u)}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${
                          u.isActive
                            ? 'border-amber-300 bg-amber-50 text-amber-800'
                            : 'border-emerald-300 bg-emerald-50 text-emerald-800'
                        }`}
                      >
                        {u.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                        <span>{u.isActive ? 'বন্ধ করুন' : 'চালু করুন'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteUser(u)}
                        className="rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 p-1.5 text-rose-700 cursor-pointer"
                        title="মুছে ফেলুন"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Change Admin Passcode */}
          {!status?.requiresPasscodeEnv && (
            <form
              onSubmit={handleChangePasscode}
              className="rounded-2xl border border-slate-200 bg-slate-50 p-3.5 flex flex-wrap items-end gap-2.5"
            >
              <div className="flex-1 min-w-[200px]">
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  অ্যাডমিন পাসকোড পরিবর্তন (ঐচ্ছিক)
                </label>
                <input
                  type="password"
                  minLength={4}
                  value={newPasscodeInput}
                  onChange={(e) => setNewPasscodeInput(e.target.value)}
                  placeholder="নতুন পাসকোড (কমপক্ষে ৪ অক্ষর)"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                />
              </div>
              <button
                type="submit"
                disabled={loading || newPasscodeInput.trim().length < 4}
                className="rounded-xl bg-slate-800 hover:bg-slate-900 disabled:opacity-50 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                পাসকোড আপডেট করুন
              </button>
            </form>
          )}
        </div>
      )}
      <EntryApkExportModal
        open={showEntryApkModal}
        onClose={() => setShowEntryApkModal(false)}
      />
    </div>
  );
};
