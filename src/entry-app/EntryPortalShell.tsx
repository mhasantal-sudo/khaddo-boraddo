import React, { startTransition, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardList,
  FilePlus2,
  FileText,
  LogOut,
  MoreVertical,
  RefreshCw,
  Smartphone,
  Wifi,
} from 'lucide-react';
import type { AllocationDatabase } from '../types/allocation';
import type { CollabAuthUser, SharedMasterReferenceBundle } from '../types/collab';
import { toBnDigits } from '../shared/bnUtils';
import { EntryUserWorkspace } from '../components/EntryUserWorkspace';
import { EntryReportsPanel } from './EntryReportsPanel';
import { buildUnsignedEntryDatabase, enforceStrictUnsignedDb } from './entryDbBuilder';

export type EntryShellTab = 'entry' | 'history' | 'registers' | 'reports';

interface EntryPortalShellProps {
  user: CollabAuthUser;
  masterRef: SharedMasterReferenceBundle | null;
  localFallbackDb?: AllocationDatabase;
  syncing?: boolean;
  onSync?: () => void | Promise<void>;
  onToggleServerPanel?: () => void;
  onOpenApkExport?: () => void;
  onLogout: () => void;
  serverPanelNode?: React.ReactNode;
}

export const EntryPortalShell: React.FC<EntryPortalShellProps> = ({
  user,
  masterRef,
  localFallbackDb,
  syncing = false,
  onSync,
  onToggleServerPanel,
  onOpenApkExport,
  onLogout,
  serverPanelNode,
}) => {
  const [primaryTab, setPrimaryTab] = useState<EntryShellTab>('entry');
  const [counts, setCounts] = useState<{ pending: number; returned: number }>({
    pending: 0,
    returned: 0,
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const effectiveDb = useMemo<AllocationDatabase>(() => {
    const safeLocal = localFallbackDb ? enforceStrictUnsignedDb(localFallbackDb) : null;
    return enforceStrictUnsignedDb(
      buildUnsignedEntryDatabase({
        masterRef,
        sheetDb: safeLocal,
      })
    );
  }, [masterRef, localFallbackDb]);

  // Apply identical typography scale variables as Main App
  useEffect(() => {
    const officer = effectiveDb.officer;
    const scale = Math.max(85, Math.min(135, officer.uiFontScale ?? 108));
    const px = Math.round(((16 * scale) / 100) * 10) / 10;
    const reportScale = Math.max(70, Math.min(150, officer.reportFontScale ?? 100)) / 100;
    const tableScale = Math.max(70, Math.min(150, officer.tableFontScale ?? 100)) / 100;
    document.documentElement.style.fontSize = `${px}px`;
    document.documentElement.style.setProperty('--report-font-scale', String(reportScale));
    document.documentElement.style.setProperty('--table-font-scale', String(tableScale));
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', '#0D6E4E');
    }
  }, [effectiveDb.officer]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(ev.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  const switchTab = (tab: EntryShellTab) => {
    startTransition(() => {
      setPrimaryTab(tab);
    });
    if ((tab === 'registers' || tab === 'reports') && onSync) {
      void onSync();
    }
  };

  const officeTitle =
    masterRef?.officeLine1 || effectiveDb.officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়';
  const totalBadge = counts.pending + counts.returned;

  return (
    <div data-unsigned-mode="1" className="min-h-screen bg-[#f4f7f5] text-slate-900">
      {/* Clean Main-App Emerald Header */}
      <header className="no-print sticky top-0 z-40 bg-gradient-to-r from-[#0D6E4E] to-[#074E38] text-white shadow-md">
        <div className="max-w-7xl mx-auto px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <ClipboardList className="h-5 w-5 text-white" />
            </div>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-extrabold text-white truncate">
                {officeTitle}
              </h1>
              <p className="text-[11px] text-emerald-100 truncate">
                অপারেটর: <strong className="text-white">{user.name}</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0" ref={menuRef}>
            {onSync && (
              <button
                type="button"
                disabled={syncing}
                onClick={() => void onSync()}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 inline-flex items-center justify-center text-white cursor-pointer"
                title="তথ্য রিফ্রেশ ও সিঙ্ক"
                aria-label="তথ্য রিফ্রেশ ও সিঙ্ক"
              >
                <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} />
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 inline-flex items-center justify-center text-white cursor-pointer"
                title="মেনু"
                aria-label="মেনু"
              >
                <MoreVertical className="h-5 w-5" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-slate-200 bg-white text-slate-800 shadow-xl py-1.5 z-50 text-xs font-bold">
                  {onSync && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void onSync();
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-50 text-left cursor-pointer"
                    >
                      <RefreshCw className={`h-4 w-4 text-[#0D6E4E] ${syncing ? 'animate-spin' : ''}`} />
                      <span>রিফ্রেশ ও লাইভ সিঙ্ক</span>
                    </button>
                  )}

                  {onToggleServerPanel && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onToggleServerPanel();
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-50 text-left cursor-pointer"
                    >
                      <Wifi className="h-4 w-4 text-emerald-600" />
                      <span>সার্ভার ও সংযোগ</span>
                    </button>
                  )}

                  {onOpenApkExport && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenApkExport();
                      }}
                      className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 hover:bg-slate-50 text-left cursor-pointer"
                    >
                      <Smartphone className="h-4 w-4 text-indigo-600" />
                      <span>APK / GitHub</span>
                    </button>
                  )}

                  <div className="my-1 border-t border-slate-100" />

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full min-h-[44px] px-3.5 py-2 flex items-center gap-2.5 hover:bg-rose-50 text-rose-600 text-left cursor-pointer"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>লগআউট</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {serverPanelNode}
      </header>

      {/* Main Content */}
      {primaryTab === 'entry' || primaryTab === 'history' ? (
        <EntryUserWorkspace
          user={user}
          localFallbackDb={effectiveDb}
          onLogout={onLogout}
          embeddedShell
          controlledTab={primaryTab === 'entry' ? 'new' : 'history'}
          onTabChange={(t) => switchTab(t === 'new' ? 'entry' : 'history')}
          onCountsChange={setCounts}
        />
      ) : (
        <EntryReportsPanel
          user={user}
          masterRef={masterRef}
          localFallbackDb={effectiveDb}
          forcedMode={primaryTab}
          hideHeaderBanner
        />
      )}

      {/* Clean 4-Tab Fixed Bottom Navigation */}
      <nav
        aria-label="এন্ট্রি অ্যাপ মেনু"
        className="no-print fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-lg"
      >
        <div className="max-w-3xl mx-auto grid grid-cols-4">
          {(
            [
              { key: 'entry', label: 'এন্ট্রি', icon: FilePlus2 },
              { key: 'history', label: 'তালিকা', icon: ClipboardList },
              { key: 'registers', label: 'রেজিস্টার', icon: BookOpen },
              { key: 'reports', label: 'রিপোর্ট', icon: FileText },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = primaryTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => switchTab(item.key)}
                className={`relative min-h-[54px] py-1.5 px-1 flex flex-col items-center justify-center gap-0.5 text-[11px] font-extrabold cursor-pointer transition-colors ${
                  active
                    ? 'text-[#0D6E4E] bg-emerald-50/70'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                {active && (
                  <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[#0D6E4E]" />
                )}
                <div className="relative">
                  <Icon className="h-5 w-5" />
                  {item.key === 'history' && totalBadge > 0 && (
                    <span
                      className={`absolute -top-1.5 -right-3 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-extrabold flex items-center justify-center text-white ${
                        counts.returned > 0 ? 'bg-rose-600' : 'bg-[#0D6E4E]'
                      }`}
                    >
                      {toBnDigits(totalBadge)}
                    </span>
                  )}
                </div>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
};
