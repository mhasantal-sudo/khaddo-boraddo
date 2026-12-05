import React from 'react';
import { AlertTriangle, CheckCircle2, X } from 'lucide-react';
import type { DuplicateMemoCheckResult } from '../shared/memoDuplicateGuard';
import { toBnDigits } from '../shared/bnUtils';

export const DuplicateMemoInlineBanner: React.FC<{
  match: DuplicateMemoCheckResult | null;
  approved?: boolean;
}> = ({ match, approved }) => {
  if (!match || match.usages.length === 0) return null;
  return (
    <div className="mt-1.5 rounded-xl border-2 border-rose-400 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 space-y-1.5">
      <div className="flex items-start gap-1.5 font-extrabold text-rose-700">
        <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
        <span>
          সতর্কবার্তা: স্মারক নং “{toBnDigits(match.memoNo)}” ইতিপূর্বে «{match.category}» খাতে ব্যবহার করা হয়েছে!
          {approved ? ' (পুনরায় এন্ট্রির জন্য অনুমোদিত)' : ''}
        </span>
      </div>
      <div className="space-y-1 pl-5">
        {match.usages.map((u, idx) => (
          <div
            key={`${u.stage}-${u.memoNo}-${u.dateIso}-${idx}`}
            className="rounded-lg border border-rose-200 bg-white/90 px-2.5 py-1.5 text-[11px] text-rose-900"
          >
            <div className="font-bold text-rose-700">
              {idx + 1}. {u.stageLabel} · স্মারক: {toBnDigits(u.memoNo)} · তারিখ: {u.dateLabel}
            </div>
            <div className="text-rose-800">{u.details.join(' · ')}</div>
          </div>
        ))}
      </div>
    </div>
  );
};

export interface DuplicateMemoAlertModalProps {
  open: boolean;
  sourceKind: 'manual' | 'ai';
  match: DuplicateMemoCheckResult | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export const DuplicateMemoAlertModal: React.FC<DuplicateMemoAlertModalProps> = ({
  open,
  sourceKind,
  match,
  onConfirm,
  onCancel,
}) => {
  if (!open || !match) return null;

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 sm:p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dup-memo-modal-title"
    >
      <div className="w-full max-w-lg rounded-2xl border-2 border-rose-500 bg-white shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        <div className="flex items-start justify-between gap-2 bg-rose-600 px-4 py-3 text-white">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 text-amber-200 shrink-0 mt-0.5" />
            <div>
              <h3 id="dup-memo-modal-title" className="text-sm sm:text-base font-extrabold leading-snug">
                সতর্কবার্তা: এই স্মারক ইতিপূর্বে ব্যবহার করা হয়েছে!
              </h3>
              <p className="text-[11px] text-rose-100 mt-0.5">
                {sourceKind === 'ai'
                  ? 'AI স্ক্যানারে পাওয়া স্মারক নম্বরটি এই খাতে আগে থেকেই বিদ্যমান'
                  : 'একই খাতে একই স্মারক একাধিকবার এন্ট্রি হতে যাচ্ছে'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-rose-100 hover:bg-rose-700 hover:text-white cursor-pointer"
            aria-label="বন্ধ করুন"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs sm:text-sm max-h-[70vh] overflow-y-auto">
          <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-bold">
            <div>খাত: {match.category}</div>
            <div>স্মারক নং: {toBnDigits(match.memoNo)}</div>
          </div>

          <div className="space-y-1.5">
            <div className="text-xs font-extrabold text-rose-700">
              স্মারকটি আগে যেভাবে ব্যবহার করা হয়েছে:
            </div>
            <div className="space-y-2">
              {match.usages.map((u, idx) => (
                <div
                  key={`${u.stage}-${u.memoNo}-${u.dateIso}-${idx}`}
                  className="rounded-xl border border-rose-200 bg-rose-50/60 px-3 py-2 text-xs text-rose-900 space-y-0.5"
                >
                  <div className="font-extrabold text-rose-700">
                    {toBnDigits(idx + 1)}. {u.stageLabel} · স্মারক: {toBnDigits(u.memoNo)} · তারিখ: {u.dateLabel}
                  </div>
                  <div className="text-rose-800 leading-relaxed">{u.details.join(' · ')}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs sm:text-sm font-extrabold text-rose-700">
            এই স্মারক ইতিপূর্বে ব্যবহার করা হয়েছে। আপনি কি পুনরায় এন্ট্রি করতে চান?
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rose-100 bg-slate-50 px-4 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-bold text-slate-800 cursor-pointer"
          >
            না, বাতিল করুন
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-extrabold text-white cursor-pointer shadow-xs"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>হ্যাঁ, পুনরায় এন্ট্রি করুন</span>
          </button>
        </div>
      </div>
    </div>
  );
};
