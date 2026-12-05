import React, { useState } from 'react';
import { AlertTriangle, KeyRound, Loader2, LogIn, Mail, Settings2, X } from 'lucide-react';
import { entryUserLogin } from '../shared/collabClient';
import {
  LIVE_PWA_APP_URL,
  isAndroidWebViewOrigin,
  normalizeAiServerOverrideUrl,
} from '../shared/googleAuth';
import type { CollabAuthUser } from '../types/collab';

interface EntryUserLoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: CollabAuthUser) => void;
}

export const EntryUserLoginModal: React.FC<EntryUserLoginModalProps> = ({
  open,
  onClose,
  onSuccess,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showServerOpt, setShowServerOpt] = useState(false);
  const [serverUrl, setServerUrl] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      const raw = window.localStorage.getItem('khaddo_ai_server_url') || '';
      const norm = normalizeAiServerOverrideUrl(raw);
      if (norm.normalizedFromAiStudio) {
        window.localStorage.removeItem('khaddo_ai_server_url');
        return '';
      }
      return norm.valid ? norm.url : '';
    } catch {
      return '';
    }
  });
  const [serverSavedNote, setServerSavedNote] = useState<string | null>(null);

  if (!open) return null;

  const isApk = isAndroidWebViewOrigin();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await entryUserLogin(email.trim(), password);
      setPassword('');
      onSuccess(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লগইন সম্পন্ন করা যায়নি।');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-950/65 p-3 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="bg-slate-900 text-white px-4 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LogIn className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-sm sm:text-base font-extrabold">এন্ট্রি ইউজার লগইন</h3>
              <p className="text-[11px] text-slate-300">
                অ্যাডমিন প্রদত্ত ইমেইল ও পাসওয়ার্ড দিয়ে প্রবেশ করুন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3.5">
          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-800 flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">ইমেইল অ্যাড্রেস</label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="operator@example.com"
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm font-semibold focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">পাসওয়ার্ড</label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full rounded-xl border border-slate-300 pl-9 pr-3 py-2.5 text-sm font-semibold focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
            নোট: লগইন করার পর আপনি কেবল আপনার নির্ধারিত শাখা ও কাজের এন্ট্রি জমা দিতে পারবেন। অ্যাডমিনের অনুমোদনের পরই সেগুলো মূল রেকর্ডে যুক্ত হবে।
          </div>

          {(isApk || error) && (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setShowServerOpt((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <Settings2 className="h-3.5 w-3.5" />
                <span>{showServerOpt ? 'সার্ভার লিংক লুকান' : 'APK সার্ভার লিংক সেট করুন (প্রয়োজনে)'}</span>
              </button>
              {showServerOpt && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-2.5 space-y-2">
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={serverUrl}
                      onChange={(e) => setServerUrl(e.target.value)}
                      placeholder={LIVE_PWA_APP_URL}
                      className="flex-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const norm = normalizeAiServerOverrideUrl(serverUrl);
                        try {
                          if (!norm.valid) {
                            setServerSavedNote('অবৈধ লিংক (https:// দিন)।');
                          } else if (!norm.url || norm.normalizedFromAiStudio) {
                            window.localStorage.removeItem('khaddo_ai_server_url');
                            setServerUrl('');
                            setServerSavedNote(
                              norm.normalizedFromAiStudio
                                ? 'সঠিক ডিফল্ট পাবলিক সার্ভার সেট হয়েছে।'
                                : 'ডিফল্ট সার্ভার সেট হয়েছে।'
                            );
                          } else {
                            window.localStorage.setItem('khaddo_ai_server_url', norm.url);
                            setServerUrl(norm.url);
                            setServerSavedNote('সার্ভার লিংক সেভ হয়েছে।');
                          }
                        } catch {
                          setServerSavedNote('সেভ করা যায়নি।');
                        }
                      }}
                      className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                    >
                      সেভ
                    </button>
                  </div>
                  {serverSavedNote && (
                    <div className="text-[10.5px] font-bold text-emerald-700">{serverSavedNote}</div>
                  )}
                </div>
              )}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 px-4 py-2.5 text-sm font-extrabold text-white cursor-pointer"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
            <span>লগইন করুন</span>
          </button>
        </form>
      </div>
    </div>
  );
};
