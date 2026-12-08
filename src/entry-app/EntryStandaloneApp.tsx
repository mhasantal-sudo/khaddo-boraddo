import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Globe,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Printer,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { CollabAuthUser, SharedMasterReferenceBundle } from '../types/collab';
import { RBAC_BRANCH_META, RBAC_PERMISSION_LIST } from '../types/collab';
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
import { getAndroidNativeBridgeVersion, hasAndroidNativeHttpBridge } from '../shared/gasBridge';
import { EntryUserWorkspace } from '../components/EntryUserWorkspace';
import { EntryReportsPanel } from './EntryReportsPanel';
import { EntryApkExportModal } from './EntryApkExportModal';
import { buildUnsignedEntryDatabase } from './entryDbBuilder';

export const EntryStandaloneApp: React.FC = () => {
  const [user, setUser] = useState<CollabAuthUser | null>(() => getCollabAuthUser());
  const [masterRef, setMasterRef] = useState<SharedMasterReferenceBundle | null>(null);
  const [primaryTab, setPrimaryTab] = useState<'entry' | 'reports'>('entry');
  const [showExportModal, setShowExportModal] = useState(false);
  const [syncingLiveAccess, setSyncingLiveAccess] = useState(false);
  const [lastSyncedTime, setLastSyncedTime] = useState<string | null>(null);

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

  useEffect(() => {
    const unsub = subscribeCollabSession((nextUser) => {
      setUser(nextUser && nextUser.role === 'entry_user' ? nextUser : null);
    });
    return unsub;
  }, []);

  const refreshMasterRef = useCallback(async () => {
    if (!getCollabAuthToken()) return;
    try {
      const m = await fetchMasterRef();
      setMasterRef(m);
    } catch {
      // Master ref might not be published yet; keep fallback empty DB
    }
  }, []);

  const syncLiveSessionAndMasterRef = useCallback(async () => {
    if (!getCollabAuthToken()) return;
    setSyncingLiveAccess(true);
    try {
      const [me] = await Promise.all([fetchCollabMe(), refreshMasterRef()]);
      if (me && me.role === 'entry_user') {
        setUser(me);
        const now = new Date();
        setLastSyncedTime(
          now.toLocaleTimeString('bn-BD', { hour: '2-digit', minute: '2-digit' })
        );
      }
    } finally {
      setSyncingLiveAccess(false);
    }
  }, [refreshMasterRef]);

  useEffect(() => {
    if (user?.id) {
      void syncLiveSessionAndMasterRef();
    }
  }, [user?.id, syncLiveSessionAndMasterRef]);

  useEffect(() => {
    if (!user?.id) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionAndMasterRef();
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLiveSessionAndMasterRef();
      }
    }, 15000);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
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
    setMasterRef(null);
    setPrimaryTab('entry');
  };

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
  const bridgeVer = getAndroidNativeBridgeVersion();
  const hasBridge = hasAndroidNativeHttpBridge();

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      {/* Unified Standalone Entry App Header */}
      <header className="no-print sticky top-0 z-40 bg-slate-900 text-white border-b border-slate-800 shadow-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-sm sm:text-base font-extrabold text-white leading-tight">
                  {masterRef?.officeLine1 || 'খাদ্যবরাদ্দ এন্ট্রি অ্যাপ'}
                </h1>
                <span className="rounded-md bg-emerald-500/20 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-extrabold text-emerald-300">
                  ৩ শাখা (উপজেলা · এলএসডি · অর্থ)
                </span>
                {inApk && (
                  <span className="rounded-md bg-indigo-500/25 border border-indigo-400/40 px-2 py-0.5 text-[10px] font-bold text-indigo-200">
                    APK ব্রিজ: {hasBridge ? `v${bridgeVer || 1}` : 'ওয়েব'}
                  </span>
                )}
              </div>
              {user ? (
                <div className="text-[11px] text-slate-300 mt-0.5">
                  অপারেটর: <strong className="text-white">{user.name}</strong> ({user.email}) · অনুমোদিত:{' '}
                  {user.branches
                    .map((b) => RBAC_BRANCH_META.find((m) => m.key === b)?.label || b)
                    .join(', ')}
                </div>
              ) : (
                <div className="text-[11px] text-slate-300 mt-0.5">
                  অ্যাডমিন নিয়ন্ত্রিত স্বতন্ত্র এন্ট্রি ও স্বাক্ষর-ছাড়া রিপোর্ট/রেজিস্টার অ্যাপ
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {user && (
              <div className="inline-flex rounded-xl bg-slate-800 border border-slate-700 p-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setPrimaryTab('entry');
                    void syncLiveSessionAndMasterRef();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    primaryTab === 'entry'
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  <span>এন্ট্রি ও ইতিহাস</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPrimaryTab('reports');
                    void syncLiveSessionAndMasterRef();
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer ${
                    primaryTab === 'reports'
                      ? 'bg-amber-400 text-slate-950'
                      : 'text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>রিপোর্ট ও রেজিস্টার (স্বাক্ষর ছাড়া)</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowServerPanel((v) => !v)}
              className="rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
              title="সংযোগ পরীক্ষা ও সার্ভার সেটিংস"
            >
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              <span className="hidden sm:inline">সংযোগ</span>
            </button>

            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="rounded-xl bg-indigo-600 hover:bg-indigo-500 px-2.5 py-1.5 text-xs font-extrabold text-white inline-flex items-center gap-1 cursor-pointer"
              title="এন্ট্রি অ্যাপের আলাদা Android APK ও GitHub এক্সপোর্ট"
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>APK / GitHub</span>
            </button>

            {user && (
              <>
                <button
                  type="button"
                  disabled={syncingLiveAccess}
                  onClick={() => void syncLiveSessionAndMasterRef()}
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-200 inline-flex items-center gap-1 cursor-pointer"
                  title="অ্যাডমিন অ্যাক্সেস ও মাস্টার ডেটা সিঙ্ক করুন"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingLiveAccess ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-extrabold text-white inline-flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>লগআউট</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Server & Connection Verification Bar */}
        {showServerPanel && (
          <div className="border-t border-slate-800 bg-slate-950/90 px-3 sm:px-5 py-3">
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
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 px-3 py-1.5 font-extrabold text-white inline-flex items-center gap-1.5 cursor-pointer"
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
                    className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveServerUrl}
                    className="rounded-lg bg-slate-700 hover:bg-slate-600 px-3 py-1.5 font-bold text-white cursor-pointer"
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
        )}
      </header>

      {/* Main Content */}
      {!user ? (
        <main className="max-w-md mx-auto px-4 py-8 sm:py-12 space-y-4">
          <div className="rounded-2xl border border-slate-200 bg-white shadow-xl overflow-hidden">
            <div className="bg-gradient-to-r from-slate-900 to-emerald-900 px-5 py-4 text-white">
              <div className="flex items-center gap-2.5">
                <div className="h-10 w-10 rounded-xl bg-white/10 border border-white/20 flex items-center justify-center">
                  <KeyRound className="h-5 w-5 text-emerald-300" />
                </div>
                <div>
                  <h2 className="text-base font-extrabold">এন্ট্রি অপারেটর লগইন</h2>
                  <p className="text-[11px] text-emerald-100">
                    উপজেলা, এলএসডি ও অর্থ শাখা · স্বতন্ত্র এন্ট্রি অ্যাপ
                  </p>
                </div>
              </div>
            </div>

            <form onSubmit={handleLogin} className="p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 leading-relaxed flex items-start gap-2">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                  মূল অ্যাপের অ্যাডমিন প্যানেল থেকে আপনার জন্য নির্ধারিত ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করুন। আপনার জমাকৃত প্রতিটি এন্ট্রি স্বয়ংক্রিয়ভাবে অ্যাডমিনের <strong>পেন্ডিং অনুমোদন</strong> তালিকায় পৌঁছাবে।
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
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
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
                  className="w-full min-h-[44px] rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-emerald-600 focus:outline-none"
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
                className="w-full min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {loggingIn ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                <span>{loggingIn ? 'লগইন যাচাই হচ্ছে...' : 'লগইন করুন'}</span>
              </button>
            </form>
          </div>
        </main>
      ) : (
        <>
          {/* Live Admin-Granted Access Summary Bar */}
          <div className="no-print bg-white border-b border-slate-200 px-3 sm:px-5 py-2.5">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 font-extrabold text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-0.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
                  <span>অ্যাডমিন প্রদত্ত অ্যাক্সেস:</span>
                </span>
                {user.branches.map((b) => (
                  <span
                    key={b}
                    className="rounded-md bg-slate-900 text-white px-2 py-0.5 font-extrabold"
                  >
                    {RBAC_BRANCH_META.find((m) => m.key === b)?.label || b}
                  </span>
                ))}
                <span className="text-slate-400">·</span>
                <span className="font-bold text-slate-700">
                  ধাপ:{' '}
                  {user.permissions.length > 0
                    ? user.permissions
                        .map((p) => RBAC_PERMISSION_LIST.find((m) => m.key === p)?.label || p)
                        .join(', ')
                    : 'অনুমতি নেই'}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-bold text-indigo-800">
                  খাত:{' '}
                  {user.allowedCategories && user.allowedCategories.length > 0
                    ? user.allowedCategories.join(', ')
                    : 'সব খাত অনুমোদিত'}
                </span>
              </div>
              <button
                type="button"
                disabled={syncingLiveAccess}
                onClick={() => void syncLiveSessionAndMasterRef()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer shrink-0"
              >
                <RefreshCw className={`h-3 w-3 ${syncingLiveAccess ? 'animate-spin' : ''}`} />
                <span>
                  {syncingLiveAccess
                    ? 'সিঙ্ক হচ্ছে...'
                    : lastSyncedTime
                      ? `সিঙ্কড (${lastSyncedTime})`
                      : 'অ্যাক্সেস সিঙ্ক'}
                </span>
              </button>
            </div>
          </div>

          {primaryTab === 'entry' ? (
            <div data-entry-host="1">
              <EntryUserWorkspace
                user={user}
                localFallbackDb={unsignedLocalFallbackDb}
                onLogout={handleLogout}
              />
            </div>
          ) : (
            <EntryReportsPanel user={user} masterRef={masterRef} />
          )}
        </>
      )}

      <EntryApkExportModal
        open={showExportModal}
        onClose={() => setShowExportModal(false)}
      />
    </div>
  );
};
