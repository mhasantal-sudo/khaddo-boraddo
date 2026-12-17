import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Globe,
  KeyRound,
  Loader2,
  LogIn,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { CollabAuthUser, SharedMasterReferenceBundle } from '../types/collab';
import {
  entryUserLogin,
  fetchCollabMe,
  fetchCollabStatus,
  fetchMasterRef,
  getCollabAuthToken,
  getCollabAuthUser,
  logoutCollabSession,
  subscribeCollabSession,
} from '../shared/collabClient';
import {
  LIVE_PWA_APP_URL,
  getApiBaseOrigin,
  isAndroidWebViewOrigin,
  normalizeAiServerOverrideUrl,
} from '../shared/googleAuth';
import { loadDurableEntryJson, saveDurableEntryJson } from '../shared/offlineDbStorage';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { EntryApkExportModal } from './EntryApkExportModal';
import { EntryPortalShell } from './EntryPortalShell';
import { buildUnsignedEntryDatabase } from './entryDbBuilder';

export const EntryStandaloneApp: React.FC = () => {
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<CollabAuthUser | null>(() => getCollabAuthUser());
  const [cachedProfile, setCachedProfile] = useState<CollabAuthUser | null>(null);
  const [offlinePortalRequested, setOfflinePortalRequested] = useState(false);
  const [masterRef, setMasterRef] = useState<SharedMasterReferenceBundle | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [syncingLiveAccess, setSyncingLiveAccess] = useState(false);

  // Login form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Server link & connection tester (especially useful for standalone APK)
  const [showServerPanel, setShowServerPanel] = useState(false);
  const [serverInput, setServerInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem('khaddo_ai_server_url') || LIVE_PWA_APP_URL;
    } catch {
      return LIVE_PWA_APP_URL;
    }
  });
  const [connTesting, setConnTesting] = useState(false);
  const [connResult, setConnResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Load durable phone-stored masterRef and last non-secret operator profile
  useEffect(() => {
    let active = true;
    void (async () => {
      const [cachedMaster, savedProfile] = await Promise.all([
        loadDurableEntryJson<SharedMasterReferenceBundle>('master_ref_v1'),
        loadDurableEntryJson<CollabAuthUser>('last_user_profile_v1'),
      ]);
      if (!active) return;
      if (cachedMaster && typeof cachedMaster === 'object') {
        setMasterRef((prev) => prev || cachedMaster);
      }
      if (savedProfile && savedProfile.role === 'entry_user' && savedProfile.id) {
        setCachedProfile(savedProfile);
        if (!email && savedProfile.email) {
          setEmail(savedProfile.email);
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          setOfflinePortalRequested(true);
        }
      }
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const unsub = subscribeCollabSession((nextUser) => {
      const valid = nextUser && nextUser.role === 'entry_user' ? nextUser : null;
      setUser(valid);
      if (valid) {
        setCachedProfile(valid);
        setOfflinePortalRequested(false);
        void saveDurableEntryJson('last_user_profile_v1', valid);
      }
    });
    return unsub;
  }, []);

  const refreshMasterRef = useCallback(async () => {
    if (!getCollabAuthToken() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    try {
      const m = await fetchMasterRef();
      setMasterRef(m);
      void saveDurableEntryJson('master_ref_v1', m);
    } catch {
      // Master ref might not be published yet; keep cached/fallback DB
    }
  }, []);

  const syncLiveSessionAndMasterRef = useCallback(async () => {
    if (!getCollabAuthToken() || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
      return;
    }
    setSyncingLiveAccess(true);
    try {
      const [me] = await Promise.all([fetchCollabMe(), refreshMasterRef()]);
      if (me && me.role === 'entry_user') {
        setUser(me);
        setCachedProfile(me);
        void saveDurableEntryJson('last_user_profile_v1', me);
      }
    } catch {
      // ignore offline transient failure
    } finally {
      setSyncingLiveAccess(false);
    }
  }, [refreshMasterRef]);

  useEffect(() => {
    if (user?.id && isOnline) {
      void syncLiveSessionAndMasterRef();
    }
  }, [user?.id, isOnline, syncLiveSessionAndMasterRef]);

  useEffect(() => {
    if (!user?.id) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void syncLiveSessionAndMasterRef();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false) {
        void syncLiveSessionAndMasterRef();
      }
    }, 15000);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [user?.id, syncLiveSessionAndMasterRef]);

  const unsignedLocalFallbackDb = useMemo(
    () => buildUnsignedEntryDatabase({ masterRef }),
    [masterRef]
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) {
      setLoginError('অ্যাডমিনের দেওয়া ইমেইল ও পাসওয়ার্ড দিন।');
      return;
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setLoginError('বর্তমানে ইন্টারনেট সংযোগ নেই। অফলাইন মোডে কাজ করতে নিচের "অফলাইন মোডে প্রবেশ করুন" বাটনে চাপুন।');
      return;
    }
    setLoggingIn(true);
    setLoginError(null);
    try {
      const loggedIn = await entryUserLogin(email.trim(), password);
      if (loggedIn.role !== 'entry_user') {
        logoutCollabSession();
        setLoginError('এটি এন্ট্রি অপারেটর লগইন নয়। মূল অ্যাপ থেকে অ্যাডমিন পাসকোড দিয়ে লগইন করুন।');
        return;
      }
      setUser(loggedIn);
      setCachedProfile(loggedIn);
      setOfflinePortalRequested(false);
      void saveDurableEntryJson('last_user_profile_v1', loggedIn);
      setPassword('');
      await refreshMasterRef();
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'লগইন করা যায়নি।');
    } finally {
      setLoggingIn(false);
    }
  };

  const handleLogout = () => {
    logoutCollabSession();
    setUser(null);
    setOfflinePortalRequested(false);
    setCachedProfile(null);
    setMasterRef(null);
    void saveDurableEntryJson('last_user_profile_v1', null);
  };

  const activePortalUser = user || (offlinePortalRequested ? cachedProfile : null);

  const handleSaveServerUrl = () => {
    const norm = normalizeAiServerOverrideUrl(serverInput);
    if (!norm.valid) {
      setConnResult({ ok: false, text: 'বৈধ HTTPS লিংক দিন।' });
      return;
    }
    try {
      if (!norm.url || norm.normalizedFromAiStudio) {
        window.localStorage.removeItem('khaddo_ai_server_url');
        setServerInput(LIVE_PWA_APP_URL);
      } else {
        window.localStorage.setItem('khaddo_ai_server_url', norm.url);
        setServerInput(norm.url);
      }
    } catch {
      // ignore
    }
    setConnResult({
      ok: true,
      text: 'সার্ভার লিংক সংরক্ষিত হয়েছে। এখন "সংযোগ পরীক্ষা" বাটনে চাপুন।',
    });
  };

  const handleTestConnection = async () => {
    setConnTesting(true);
    setConnResult(null);
    try {
      const status = await fetchCollabStatus();
      const base = getApiBaseOrigin() || window.location.origin;
      setConnResult({
        ok: true,
        text: `সংযোগ সফল! মূল সার্ভার (${base}) সচল আছে · নিবন্ধিত অপারেটর ${status.entryUserCount} জন · পেন্ডিং ${status.pendingCount}টি।`,
      });
    } catch (err) {
      setConnResult({
        ok: false,
        text: err instanceof Error ? err.message : 'সার্ভারের সাথে সংযোগ পাওয়া যায়নি।',
      });
    } finally {
      setConnTesting(false);
    }
  };

  const inApk = isAndroidWebViewOrigin();

  const serverPanelNode = showServerPanel ? (
    <div className="border-t border-emerald-950/30 bg-slate-950/90 px-3 sm:px-5 py-3">
      <div className="max-w-5xl mx-auto space-y-2.5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-slate-200 font-bold">
            <Globe className="h-4 w-4 text-emerald-400" />
            <span>মূল সার্ভার সংযোগ ({getApiBaseOrigin() || window.location.origin})</span>
          </div>
          <button
            type="button"
            disabled={connTesting}
            onClick={() => void handleTestConnection()}
            className="min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3 py-1.5 font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            {connTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Wifi className="h-3.5 w-3.5" />
            )}
            <span>সংযোগ পরীক্ষা করুন</span>
          </button>
        </div>

        {inApk && (
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={serverInput}
              onChange={(e) => setServerInput(e.target.value)}
              placeholder={LIVE_PWA_APP_URL}
              className="flex-1 min-h-[42px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
            />
            <button
              type="button"
              onClick={handleSaveServerUrl}
              className="min-h-[42px] rounded-lg bg-slate-700 hover:bg-slate-600 px-3 py-1.5 font-bold text-white cursor-pointer"
            >
              সার্ভার লিংক সেভ
            </button>
          </div>
        )}

        {connResult && (
          <div
            className={`rounded-lg border px-3 py-2 font-bold flex items-start gap-2 ${
              connResult.ok
                ? 'border-emerald-700 bg-emerald-950/70 text-emerald-200'
                : 'border-rose-700 bg-rose-950/70 text-rose-200'
            }`}
          >
            {connResult.ok ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
            )}
            <span>{connResult.text}</span>
          </div>
        )}
      </div>
    </div>
  ) : null;

  return (
    <>
      {activePortalUser ? (
        <>
          {!user && (
            <div className="no-print bg-amber-50 border-b border-amber-300 px-3 sm:px-5 py-2 text-xs font-bold text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <span>
                {isOnline
                  ? 'অফলাইন সংরক্ষিত তথ্য চালু আছে — ফোনের পেন্ডিং এন্ট্রি সার্ভারে পাঠাতে লাইভ লগইন করুন।'
                  : 'অফলাইন মোড চালু — সব এন্ট্রি ও রিপোর্ট ফোনের স্টোরেজে সংরক্ষিত থাকছে।'}
              </span>
              {isOnline && (
                <button
                  type="button"
                  onClick={() => setOfflinePortalRequested(false)}
                  className="rounded-lg bg-[#0D6E4E] hover:bg-[#074E38] px-3 py-1 text-[11px] font-extrabold text-white cursor-pointer"
                >
                  এখনই লগইন ও সিঙ্ক করুন
                </button>
              )}
            </div>
          )}
          <EntryPortalShell
            user={activePortalUser}
            masterRef={masterRef}
            localFallbackDb={unsignedLocalFallbackDb}
            syncing={syncingLiveAccess}
            onSync={syncLiveSessionAndMasterRef}
            onToggleServerPanel={() => setShowServerPanel((v) => !v)}
            onOpenApkExport={() => setShowExportModal(true)}
            onLogout={handleLogout}
            serverPanelNode={serverPanelNode}
          />
        </>
      ) : (
        <div className="min-h-screen bg-[#f4f7f5] text-slate-900">
          <header className="no-print sticky top-0 z-40 bg-gradient-to-r from-[#0D6E4E] to-[#074E38] text-white shadow-md">
            <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
                  <ClipboardList className="h-5 w-5 text-white" />
                </div>
                <div>
                  <h1 className="text-sm sm:text-base font-extrabold text-white leading-tight">
                    খাদ্যবরাদ্দ এন্ট্রি পোর্টাল
                  </h1>
                  <p className="text-[11px] text-emerald-100">অপারেটর লগইন</p>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowServerPanel((v) => !v)}
                  className="min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Wifi className="h-4 w-4" />
                  <span className="hidden sm:inline">সংযোগ</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowExportModal(true)}
                  className="min-h-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 px-3 py-1.5 text-xs font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Smartphone className="h-4 w-4" />
                  <span>APK</span>
                </button>
              </div>
            </div>
            {serverPanelNode}
          </header>

          <main className="max-w-md mx-auto px-4 py-8 sm:py-12 space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
              <div className="bg-gradient-to-r from-[#0D6E4E] to-[#074E38] px-5 py-4 text-white">
                <div className="flex items-center gap-2.5">
                  <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center">
                    <KeyRound className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <h2 className="text-base font-extrabold">এন্ট্রি অপারেটর লগইন</h2>
                    <p className="text-[11px] text-emerald-100">
                      উপজেলা, এলএসডি ও অর্থ শাখা
                    </p>
                  </div>
                </div>
              </div>

              <form onSubmit={handleLogin} className="p-5 space-y-4 text-xs">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 leading-relaxed flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div>
                    অ্যাডমিনের দেওয়া ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন। জমাকৃত এন্ট্রি অ্যাডমিনের অনুমোদন তালিকায় পৌঁছাবে।
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1" htmlFor="entry-email">
                    অপারেটর ইমেইল বা ইউজার আইডি
                  </label>
                  <input
                    id="entry-email"
                    type="text"
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="যেমন: operator@upazila.gov.bd"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D6E4E] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1" htmlFor="entry-password">
                    পাসওয়ার্ড
                  </label>
                  <input
                    id="entry-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="পাসওয়ার্ড লিখুন"
                    className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-[#0D6E4E] focus:outline-none"
                  />
                </div>

                {loginError && (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-bold text-rose-800 flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                    <span>{loginError}</span>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loggingIn}
                  className="w-full min-h-[48px] rounded-xl bg-[#0D6E4E] hover:bg-[#074E38] disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {loggingIn ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <LogIn className="h-4 w-4" />
                  )}
                  <span>{loggingIn ? 'লগইন যাচাই হচ্ছে...' : 'লগইন করুন'}</span>
                </button>

                {cachedProfile && (
                  <button
                    type="button"
                    onClick={() => setOfflinePortalRequested(true)}
                    className="w-full min-h-[44px] rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-[#074E38] font-extrabold text-xs inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>অফলাইনে কাজ করুন ({cachedProfile.name})</span>
                  </button>
                )}
              </form>
            </div>
          </main>
        </div>
      )}

      <EntryApkExportModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
      />
    </>
  );
};
