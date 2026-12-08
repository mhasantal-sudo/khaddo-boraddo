import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileCode2,
  FolderGit2,
  Loader2,
  Package,
  Smartphone,
  UploadCloud,
  X,
} from 'lucide-react';
import { getApiBaseOrigin, isInEmbeddedIframe } from '../shared/googleAuth';
import { triggerBlobDownload } from '../shared/downloadUtils';
import { toBnDigits } from '../shared/bnUtils';
import type { GitHubPushResult } from '../shared/githubPush';
import {
  buildEntrySourceZipClientFallback,
  pushEntrySourceToGitHubClientFallback,
} from '../shared/sourceBundleClient';
import { ENTRY_ANDROID_CONFIG, ENTRY_TARGET_URL } from './entryAndroidConfig';

interface EntryApkExportModalProps {
  open: boolean;
  onClose: () => void;
  onOpenCodeViewer?: () => void;
}

export const EntryApkExportModal: React.FC<EntryApkExportModalProps> = ({
  open,
  onClose,
  onOpenCodeViewer,
}) => {
  const [appName, setAppName] = useState(ENTRY_ANDROID_CONFIG.appName);
  const [packageName, setPackageName] = useState(ENTRY_ANDROID_CONFIG.packageName);
  const [ghRepo, setGhRepo] = useState('khaddo-boraddo-entry');
  const [ghToken, setGhToken] = useState('');
  const [ghShowToken, setGhShowToken] = useState(false);
  const [ghBranch, setGhBranch] = useState('main');
  const [ghPrivate, setGhPrivate] = useState(false);

  const [busyAction, setBusyAction] = useState<'apk' | 'src' | 'gh' | null>(null);
  const [ghProgress, setGhProgress] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ghResult, setGhResult] = useState<GitHubPushResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const apiBase = getApiBaseOrigin();
  const inIframe = isInEmbeddedIframe();
  const cleanAppName = appName.trim() || ENTRY_ANDROID_CONFIG.appName;
  const cleanPkgName = packageName.trim() || ENTRY_ANDROID_CONFIG.packageName;
  const entryAppUrl = `${
    apiBase || (typeof window !== 'undefined' ? window.location.origin : '')
  }/entry.html`;
  const directApkUrl = `${apiBase}/api/entry-app/build-android-project?appName=${encodeURIComponent(
    cleanAppName
  )}&packageName=${encodeURIComponent(cleanPkgName)}&targetUrl=${encodeURIComponent(ENTRY_TARGET_URL)}`;
  const directSrcUrl = `${apiBase}/api/entry-app/download-source-zip?scope=full&appName=${encodeURIComponent(
    cleanAppName
  )}&packageName=${encodeURIComponent(cleanPkgName)}`;

  const copyQuick = async (txt: string, key: string) => {
    try {
      await navigator.clipboard?.writeText(txt);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((p) => (p === key ? null : p)), 2200);
    } catch {
      // ignore
    }
  };

  const handleDownloadApkZip = async () => {
    setBusyAction('apk');
    setStatusMsg(null);
    try {
      let blob: Blob | null = null;
      try {
        const res = await fetch(directApkUrl, { cache: 'no-store' });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
          const b = await res.blob();
          if (b.size > 0) blob = b;
        }
      } catch {
        // Fallback below
      }
      if (!blob) {
        blob = await buildEntrySourceZipClientFallback('android-only', cleanAppName, cleanPkgName);
      }
      triggerBlobDownload(blob, 'khaddo-entry-android-apk.zip');
      setStatusMsg({
        ok: true,
        text: 'স্বতন্ত্র এন্ট্রি অ্যাপের Android APK প্রজেক্ট (.zip) ডাউনলোড হয়েছে।',
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'APK প্রজেক্ট ডাউনলোড ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSourceZip = async () => {
    setBusyAction('src');
    setStatusMsg(null);
    try {
      let blob: Blob | null = null;
      try {
        const res = await fetch(directSrcUrl, { cache: 'no-store' });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && !ct.includes('text/html') && !ct.includes('application/json')) {
          const b = await res.blob();
          if (b.size > 0) blob = b;
        }
      } catch {
        // Fallback below
      }
      if (!blob) {
        blob = await buildEntrySourceZipClientFallback('full', cleanAppName, cleanPkgName);
      }
      triggerBlobDownload(blob, 'khaddo-entry-full-source.zip');
      setStatusMsg({
        ok: true,
        text: 'এন্ট্রি অ্যাপের পূর্ণাঙ্গ সোর্স কোড (.zip) ডাউনলোড হয়েছে।',
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'সোর্স কোড ডাউনলোড ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handlePushToGitHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ghRepo.trim() || !ghToken.trim()) {
      setStatusMsg({ ok: false, text: 'GitHub রিপোজিটরি নাম ও Personal Access Token দিন।' });
      return;
    }
    setBusyAction('gh');
    setGhProgress('এন্ট্রি ইউজার অ্যাপের সোর্স কোড প্রস্তুত হচ্ছে...');
    setStatusMsg(null);
    setGhResult(null);
    try {
      let result: GitHubPushResult | null = null;
      let shouldFallback = false;

      try {
        const res = await fetch(`${apiBase}/api/entry-app/push-to-github`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            token: ghToken.trim(),
            repository: ghRepo.trim(),
            branch: ghBranch.trim() || 'main',
            autoCreateRepo: true,
            isPrivateRepo: ghPrivate,
            appName: cleanAppName,
            packageName: cleanPkgName,
          }),
        });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.status === 404 || ct.includes('text/html')) {
          shouldFallback = true;
        } else {
          const data = (await res.json()) as Partial<GitHubPushResult> & { error?: string };
          if (!res.ok || !data.ok) {
            throw new Error(data.error || 'GitHub-এ এন্ট্রি অ্যাপ পুশ করা যায়নি।');
          }
          result = data as GitHubPushResult;
        }
      } catch (err) {
        if (err instanceof TypeError) {
          shouldFallback = true;
        } else if (!shouldFallback) {
          throw err;
        }
      }

      if (shouldFallback || !result) {
        result = await pushEntrySourceToGitHubClientFallback({
          token: ghToken.trim(),
          repository: ghRepo.trim(),
          branch: ghBranch.trim() || 'main',
          autoCreateRepo: true,
          isPrivateRepo: ghPrivate,
          appName: cleanAppName,
          packageName: cleanPkgName,
          onProgress: (phase, done, total) => {
            setGhProgress(total > 1 && done > 0 ? `${phase} (${done}/${total})` : phase);
          },
        });
      }

      setGhResult(result);
      setStatusMsg({
        ok: true,
        text: `সফল! ${toBnDigits(result.filesUploaded || 0)}টি ফাইল (${result.owner}/${result.repo}) GitHub-এ পুশ হয়েছে। Actions থেকে এন্ট্রি অ্যাপের আলাদা app-debug.apk ডাউনলোড করুন।`,
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'GitHub পুশ ব্যর্থ হয়েছে।',
      });
    } finally {
      setBusyAction(null);
      setGhProgress(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
      <div className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden my-auto">
        <div className="bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold">
                আলাদা এন্ট্রি ইউজার অ্যাপ — কোড, APK ও GitHub পুশ
              </h3>
              <p className="text-[11px] text-slate-300">
                মূল অ্যাপ (com.foodalloc.upazila) থেকে সম্পূর্ণ পৃথক প্যাকেজ ({cleanPkgName})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 text-xs max-h-[82vh] overflow-y-auto">
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-emerald-950 leading-relaxed space-y-1.5">
            <div>
              <strong>স্বয়ংক্রিয় অ্যাক্সেস সিঙ্ক:</strong> আপনার ফোনে আগে থেকেই ইনস্টল করা মূল অ্যাপ থেকে এন্ট্রি ইউজারকে যে শাখা, কাজের ধাপ বা খাতের অ্যাক্সেস দেবেন, তা এই এন্ট্রি অ্যাপে ({cleanPkgName}) স্বয়ংক্রিয়ভাবে চালু ও প্রদর্শিত হবে।
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <span className="font-mono text-[11px] bg-white border border-emerald-300 rounded-lg px-2 py-1 break-all">
                {entryAppUrl}
              </span>
              <button
                type="button"
                onClick={() => void copyQuick(entryAppUrl, 'entry-url')}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
              >
                <Copy className="h-3 w-3" />
                <span>{copiedKey === 'entry-url' ? 'কপি হয়েছে!' : 'এন্ট্রি লিংক কপি'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-700 mb-1">এন্ট্রি অ্যাপের নাম</label>
              <input
                type="text"
                value={appName}
                onChange={(e) => setAppName(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Android Package ID</label>
              <input
                type="text"
                value={packageName}
                onChange={(e) => setPackageName(e.target.value)}
                className="w-full min-h-[40px] rounded-xl border border-slate-300 px-3 py-1.5 font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {inIframe ? (
              <a
                href={directApkUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[180px] min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-extrabold text-white"
              >
                <Download className="h-4 w-4" />
                <span>এন্ট্রি APK প্রজেক্ট (.zip)</span>
              </a>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null}
                onClick={() => void handleDownloadApkZip()}
                className="flex-1 min-w-[180px] min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 px-4 py-2 text-xs sm:text-sm font-extrabold text-white cursor-pointer"
              >
                {busyAction === 'apk' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                <span>এন্ট্রি APK প্রজেক্ট (.zip)</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyAction !== null}
              onClick={() => void handleDownloadSourceZip()}
              className="flex-1 min-w-[180px] min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-60 px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-800 cursor-pointer"
            >
              {busyAction === 'src' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Package className="h-4 w-4" />
              )}
              <span>এন্ট্রি সোর্স কোড (.zip)</span>
            </button>

            {onOpenCodeViewer && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenCodeViewer();
                }}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
              >
                <FileCode2 className="h-4 w-4 text-emerald-400" />
                <span>কোড দেখুন ও কপি</span>
              </button>
            )}
          </div>

          <form
            onSubmit={handlePushToGitHub}
            className="rounded-xl border-2 border-indigo-200 bg-indigo-50/40 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-extrabold text-indigo-950">
                <FolderGit2 className="h-4 w-4 text-indigo-600" />
                <span>১-ক্লিকে আলাদা GitHub রিপোজিটরিতে এন্ট্রি অ্যাপ পুশ (Auto APK Build)</span>
              </div>
              <a
                href="https://github.com/settings/tokens/new?scopes=repo,workflow&description=Khaddo+Entry+App+APK"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-white"
              >
                <ExternalLink className="h-3 w-3 text-amber-300" />
                <span>Token তৈরি করুন</span>
              </a>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  GitHub রিপোজিটরি নাম বা লিংক
                </label>
                <input
                  type="text"
                  value={ghRepo}
                  onChange={(e) => setGhRepo(e.target.value)}
                  placeholder="khaddo-boraddo-entry"
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Branch</label>
                <input
                  type="text"
                  value={ghBranch}
                  onChange={(e) => setGhBranch(e.target.value)}
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">
                GitHub Personal Access Token (repo + workflow)
              </label>
              <div className="relative">
                <input
                  type={ghShowToken ? 'text' : 'password'}
                  value={ghToken}
                  onChange={(e) => setGhToken(e.target.value)}
                  placeholder="ghp_..."
                  autoComplete="off"
                  className="w-full min-h-[38px] rounded-lg border border-slate-300 bg-white pl-2.5 pr-9 py-1.5 font-mono"
                />
                <button
                  type="button"
                  onClick={() => setGhShowToken((v) => !v)}
                  className="absolute inset-y-0 right-0 px-2.5 text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {ghShowToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={ghPrivate}
                onChange={(e) => setGhPrivate(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Private রিপোজিটরি হিসেবে তৈরি করুন</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={busyAction !== null}
                className="flex-1 min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 px-4 py-2 text-xs sm:text-sm font-extrabold text-white cursor-pointer"
              >
                {busyAction === 'gh' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <UploadCloud className="h-4 w-4" />
                )}
                <span>{busyAction === 'gh' ? 'GitHub-এ পুশ হচ্ছে...' : 'আলাদা GitHub রিপোজিটরিতে পুশ করুন'}</span>
              </button>
              {ghProgress && (
                <span className="text-[11px] font-bold text-indigo-800">{ghProgress}</span>
              )}
            </div>
          </form>

          {statusMsg && (
            <div
              className={`rounded-xl border p-3 text-xs font-bold flex items-start gap-2 ${
                statusMsg.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  : 'border-rose-300 bg-rose-50 text-rose-900'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
              <div className="space-y-1.5">
                <div>{statusMsg.text}</div>
                {ghResult && (
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={ghResult.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-white border border-emerald-300 px-2.5 py-1 text-[11px] font-extrabold text-emerald-900"
                    >
                      <span>GitHub রিপোজিটরি</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    <a
                      href={ghResult.actionsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#E2136E] px-2.5 py-1 text-[11px] font-extrabold text-white"
                    >
                      <span>Actions থেকে APK ডাউনলোড</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

