import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Loader2,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import {
  runAiVoiceCommand,
  type VoiceCommandResult,
} from '../shared/aiClient';

interface VoiceCommandModalProps {
  open: boolean;
  onClose: () => void;
  availableCategories: string[];
  availableRegisters: Array<{ id: string; label: string }>;
  availableReports: Array<{ id: string; label: string }>;
  savedTemplateNames: string[];
  appContextSummary: string;
  onExecuteCommand: (cmd: VoiceCommandResult) => string | void;
}

const SAMPLE_VOICE_COMMANDS = [
  'খাদ্য বান্ধব বরাদ্দ দেখাও',
  'ডিও ইস্যু ট্যাব খোলো',
  'অফিস আদেশ টেমপ্লেট দিয়ে ডিলারদের দ্রুত চাল উত্তোলনের চিঠি লেখো',
  'চালান স্ক্যান OCR খোলো',
  'এলএসডি মজুদ দেখাও',
  'গুগল শিট সিঙ্ক করো',
  'মোট পেন্ডিং ডিও কত মেট্রিক টন?',
];

function getSpeechRecCtor(): (new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string; isFinal?: boolean }>> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: unknown;
    webkitSpeechRecognition?: unknown;
  };
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as ReturnType<
    typeof getSpeechRecCtor
  >;
}

export const VoiceCommandModal: React.FC<VoiceCommandModalProps> = ({
  open,
  onClose,
  availableCategories,
  availableRegisters,
  availableReports,
  savedTemplateNames,
  appContextSummary,
  onExecuteCommand,
}) => {
  const [captureMode, setCaptureMode] = useState<'auto' | 'record'>(() =>
    getSpeechRecCtor() ? 'auto' : 'record'
  );
  const [listening, setListening] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [commandText, setCommandText] = useState('');
  const [lastResult, setLastResult] = useState<VoiceCommandResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const speechRecRef = useRef<{ stop: () => void } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    if (!open) {
      stopCapture();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const stopCapture = () => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setListening(false);
  };

  const executeTextCommand = async (rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      setErrorMsg('ভয়েস কমান্ড বলুন অথবা টাইপ করুন।');
      return;
    }
    setErrorMsg(null);
    setProcessing(true);
    try {
      const res = await runAiVoiceCommand({
        transcript: clean,
        availableCategories,
        availableRegisters,
        availableReports,
        savedTemplateNames,
        appContextSummary,
      });
      setLastResult(res);
      setCommandText(res.transcript || clean);
      const actionNote = onExecuteCommand(res);
      if (actionNote) {
        setLastResult((prev) => (prev ? { ...prev, replyBn: actionNote } : prev));
      }
      if (res.intent !== 'ANSWER_ONLY') {
        window.setTimeout(() => {
          onClose();
        }, 1200);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ভয়েস কমান্ড প্রসেস করা যায়নি।');
    } finally {
      setProcessing(false);
    }
  };

  const executeAudioCommand = async (blob: Blob, mimeType: string) => {
    setErrorMsg(null);
    setProcessing(true);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('অডিও পড়া যায়নি।'));
        reader.readAsDataURL(blob);
      });
      const res = await runAiVoiceCommand({
        audioBase64: base64,
        mimeType,
        availableCategories,
        availableRegisters,
        availableReports,
        savedTemplateNames,
        appContextSummary,
      });
      setLastResult(res);
      setCommandText(res.transcript || '');
      const actionNote = onExecuteCommand(res);
      if (actionNote) {
        setLastResult((prev) => (prev ? { ...prev, replyBn: actionNote } : prev));
      }
      if (res.intent !== 'ANSWER_ONLY') {
        window.setTimeout(() => {
          onClose();
        }, 1200);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'অডিও কমান্ড বুঝতে সমস্যা হয়েছে।');
    } finally {
      setProcessing(false);
    }
  };

  const handleToggleListening = async () => {
    if (listening) {
      stopCapture();
      return;
    }

    setErrorMsg(null);
    const SpeechCtor = getSpeechRecCtor();
    if (captureMode === 'auto' && SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.lang = 'bn-BD';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        speechRecRef.current = rec;
        setListening(true);

        rec.onresult = (e) => {
          const text = e.results?.[0]?.[0]?.transcript?.trim() || '';
          setListening(false);
          speechRecRef.current = null;
          if (text) {
            setCommandText(text);
            void executeTextCommand(text);
          }
        };
        rec.onerror = () => {
          setListening(false);
          speechRecRef.current = null;
          setCaptureMode('record');
        };
        rec.onend = () => {
          setListening(false);
          speechRecRef.current = null;
        };
        rec.start();
        return;
      } catch {
        setCaptureMode('record');
      }
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setErrorMsg('এই ব্রাউজারে মাইক্রোফোন সাপোর্ট নেই। নিচে টাইপ করে কমান্ড দিন।');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : 'audio/mp4';
      const mr = new MediaRecorder(stream, { mimeType });
      const chunks: BlobPart[] = [];
      mediaRecorderRef.current = mr;

      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setListening(false);
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size >= 200) {
          void executeAudioCommand(blob, mimeType);
        }
      };

      mr.start();
      setListening(true);
    } catch {
      setErrorMsg('মাইক্রোফোন অনুমতি পাওয়া যায়নি। নিচের বক্সে লিখে কমান্ড দিতে পারেন।');
      setListening(false);
    }
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="বাংলা ও বাংলিশ ভয়েস কমান্ড"
      className="no-print fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-3xl bg-white shadow-2xl border border-slate-200 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="bg-gradient-to-r from-[#D81B60] to-[#9E0B4B] text-white px-5 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="h-9 w-9 rounded-full bg-white/20 flex items-center justify-center">
              <Volume2 className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-sm sm:text-base font-bold leading-tight">
                ভয়েস কমান্ড (বাংলা ও Banglish)
              </h2>
              <p className="text-[11px] text-rose-100">
                মাইকে কথা বলে সরাসরি খাত, ডিও, পত্র, OCR বা শিট সিঙ্ক চালান
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Mic Trigger Circle */}
          <div className="flex flex-col items-center text-center space-y-2.5">
            <button
              type="button"
              disabled={processing}
              onClick={() => void handleToggleListening()}
              className={`h-20 w-20 rounded-full flex items-center justify-center shadow-lg transition-all cursor-pointer ${
                listening
                  ? 'bg-rose-600 text-white ring-8 ring-rose-200 animate-pulse scale-105'
                  : processing
                    ? 'bg-slate-200 text-slate-600'
                    : 'bg-[#E2136E] hover:bg-[#B80D58] text-white'
              }`}
            >
              {processing ? (
                <Loader2 className="h-8 w-8 animate-spin" />
              ) : listening ? (
                <MicOff className="h-8 w-8" />
              ) : (
                <Mic className="h-8 w-8" />
              )}
            </button>

            <div className="text-xs font-bold text-slate-800">
              {processing
                ? 'কমান্ড বোঝা ও কার্যকর করা হচ্ছে...'
                : listening
                  ? captureMode === 'record'
                    ? 'শোনা হচ্ছে... কথা শেষে আবার ক্লিক করে থামান'
                    : 'শোনা হচ্ছে... বাংলায় কমান্ড বলুন'
                  : 'কথা বলতে উপরের মাইক্রোফোন বাটনে চাপ দিন'}
            </div>

            {getSpeechRecCtor() && (
              <div className="inline-flex rounded-full bg-slate-100 p-0.5 text-[10.5px] font-bold">
                <button
                  type="button"
                  onClick={() => setCaptureMode('auto')}
                  className={`px-2.5 py-1 rounded-full cursor-pointer ${
                    captureMode === 'auto' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                  }`}
                >
                  দ্রুত লাইভ ভয়েস
                </button>
                <button
                  type="button"
                  onClick={() => setCaptureMode('record')}
                  className={`px-2.5 py-1 rounded-full cursor-pointer ${
                    captureMode === 'record'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  AI অডিও রেকর্ড (উচ্চ নির্ভুল)
                </button>
              </div>
            )}
          </div>

          {/* Text Input / Recognized Command */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeTextCommand(commandText);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={commandText}
              onChange={(e) => setCommandText(e.target.value)}
              placeholder="অথবা এখানে কমান্ড লিখুন (যেমন: চালান রেজিস্টার খোলো)..."
              className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs sm:text-sm outline-none focus:border-[#E2136E]"
            />
            <button
              type="submit"
              disabled={processing || !commandText.trim()}
              className="h-10 w-10 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white flex items-center justify-center cursor-pointer"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>

          {errorMsg && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-900">
              {errorMsg}
            </div>
          )}

          {lastResult && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-3 space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{lastResult.replyBn}</span>
              </div>
              {lastResult.transcript && (
                <div className="text-[11px] text-emerald-800 pl-5">
                  শোনা কথা: &ldquo;{lastResult.transcript}&rdquo;
                </div>
              )}
            </div>
          )}

          {/* Quick Sample Commands */}
          <div>
            <div className="text-[11px] font-bold text-slate-500 mb-1.5 flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[#E2136E]" />
              উদাহরণ কমান্ড (ক্লিক করে পরীক্ষা করুন):
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_VOICE_COMMANDS.map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  disabled={processing}
                  onClick={() => {
                    setCommandText(cmd);
                    void executeTextCommand(cmd);
                  }}
                  className="rounded-full border border-slate-200 bg-slate-50 hover:border-rose-300 hover:bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 cursor-pointer"
                >
                  {cmd}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
