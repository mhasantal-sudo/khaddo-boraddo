import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ImagePlus,
  Loader2,
  RefreshCw,
  SwitchCamera,
  Trash2,
  X,
} from 'lucide-react';
import { toBnDigits } from '../shared/bnUtils';

interface InAppCameraModalProps {
  open: boolean;
  title?: string;
  subtitle?: string;
  maxPages?: number;
  onClose: () => void;
  onConfirmFiles: (files: File[]) => void;
  onFallbackNativeCamera?: () => void;
  onFallbackGallery?: () => void;
}

interface CapturedShot {
  id: string;
  file: File;
  previewUrl: string;
}

export const InAppCameraModal: React.FC<InAppCameraModalProps> = ({
  open,
  title = 'সরাসরি ক্যামেরা স্ক্যানার',
  subtitle = 'পত্র বা ভাউচার ক্যামেরার ফ্রেমে ধরে ছবি তুলুন (একাধিক পাতা তোলা যাবে)',
  maxPages = 6,
  onClose,
  onConfirmFiles,
  onFallbackNativeCamera,
  onFallbackGallery,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [starting, setStarting] = useState(false);
  const [streamReady, setStreamReady] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [shots, setShots] = useState<CapturedShot[]>([]);

  const stopCameraStream = useCallback(() => {
    const s = streamRef.current;
    if (s) {
      for (const track of s.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
  }, []);

  const clearShots = useCallback(() => {
    setShots((prev) => {
      for (const sh of prev) {
        try {
          URL.revokeObjectURL(sh.previewUrl);
        } catch {
          // ignore
        }
      }
      return [];
    });
  }, []);

  const startCamera = useCallback(
    async (mode: 'environment' | 'user') => {
      stopCameraStream();
      setCamError(null);
      setStarting(true);

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCamError(
          'এই ব্রাউজার/ডিভাইসে ইন-অ্যাপ ক্যামেরা চালু করা যাচ্ছে না। নিচের «ফোনের ক্যামেরা / গ্যালারি» বাটন ব্যবহার করুন।'
        );
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: mode },
              width: { ideal: 1920 },
              height: { ideal: 1080 },
            },
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch {
            // autoplay might settle on loadedmetadata
          }
        }
        setStreamReady(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (/notallowed|permission|denied/i.test(msg)) {
          setCamError(
            'ক্যামেরা ব্যবহারের অনুমতি পাওয়া যায়নি। ব্রাউজার বা ফোনের App Settings থেকে Camera Permission চালু করুন, অথবা নিচের গ্যালারি/PDF বাটন ব্যবহার করুন।'
          );
        } else {
          setCamError(
            'ক্যামেরা চালু করা যায়নি। নিচের «ডিভাইস ক্যামেরা» বা «ছবি / PDF» বাটনে ট্যাপ করুন।'
          );
        }
      } finally {
        setStarting(false);
      }
    },
    [stopCameraStream]
  );

  useEffect(() => {
    if (!open) {
      stopCameraStream();
      clearShots();
      setCamError(null);
      return;
    }
    void startCamera(facingMode);
    return () => {
      stopCameraStream();
    };
  }, [open, facingMode, startCamera, stopCameraStream, clearShots]);

  if (!open) return null;

  const handleCapturePhoto = async () => {
    const video = videoRef.current;
    if (!video || !streamReady || shots.length >= maxPages || capturing) return;
    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    if (vw <= 0 || vh <= 0) return;

    setCapturing(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = vw;
      canvas.height = vh;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, vw, vh);

      const blob = await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92);
      });
      if (!blob) return;

      const fileName = `camera_scan_${Date.now()}_${shots.length + 1}.jpg`;
      const file = new File([blob], fileName, { type: 'image/jpeg' });
      const previewUrl = URL.createObjectURL(blob);
      setShots((prev) => [...prev, { id: `shot-${Date.now()}-${prev.length}`, file, previewUrl }]);
    } finally {
      setCapturing(false);
    }
  };

  const handleRemoveShot = (id: string) => {
    setShots((prev) => {
      const target = prev.find((s) => s.id === id);
      if (target) {
        try {
          URL.revokeObjectURL(target.previewUrl);
        } catch {
          // ignore
        }
      }
      return prev.filter((s) => s.id !== id);
    });
  };

  const handleConfirm = () => {
    if (shots.length === 0) return;
    const files = shots.map((s) => s.file);
    stopCameraStream();
    clearShots();
    onConfirmFiles(files);
    onClose();
  };

  const handleClose = () => {
    stopCameraStream();
    clearShots();
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/85 p-2 sm:p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      data-no-pager-drag="true"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 text-white shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Header */}
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Camera className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold truncate">{title}</h3>
              <p className="text-[11px] text-slate-300 truncate">{subtitle}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="rounded-lg bg-slate-800 hover:bg-slate-700 p-2 text-slate-200 cursor-pointer"
              title="ক্যামেরা পরিবর্তন (সামনে/পেছনে)"
            >
              <SwitchCamera className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="rounded-lg bg-slate-800 hover:bg-rose-700 p-2 text-slate-200 cursor-pointer"
              aria-label="বন্ধ করুন"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Live Camera Viewfinder */}
        <div className="relative bg-black flex-1 min-h-[260px] max-h-[54vh] flex items-center justify-center overflow-hidden">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            onLoadedMetadata={() => {
              if (videoRef.current) {
                void videoRef.current.play().catch(() => {});
                setStreamReady(true);
              }
            }}
            className="w-full h-full object-contain max-h-[54vh]"
          />

          {/* Scanner Corner Guides */}
          {streamReady && !camError && (
            <div className="pointer-events-none absolute inset-4">
              <div className="absolute top-0 left-0 h-6 w-6 border-t-2 border-l-2 border-emerald-400 rounded-tl-md" />
              <div className="absolute top-0 right-0 h-6 w-6 border-t-2 border-r-2 border-emerald-400 rounded-tr-md" />
              <div className="absolute bottom-0 left-0 h-6 w-6 border-b-2 border-l-2 border-emerald-400 rounded-bl-md" />
              <div className="absolute bottom-0 right-0 h-6 w-6 border-b-2 border-r-2 border-emerald-400 rounded-br-md" />
            </div>
          )}

          {starting && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/80 gap-2 text-xs font-bold text-emerald-300">
              <Loader2 className="h-7 w-7 animate-spin" />
              <span>ক্যামেরা চালু হচ্ছে...</span>
            </div>
          )}

          {camError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-950/95 p-5 text-center space-y-3">
              <AlertTriangle className="h-9 w-9 text-amber-400" />
              <p className="text-xs sm:text-sm font-bold text-amber-100 max-w-sm leading-relaxed">
                {camError}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void startCamera(facingMode)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 px-3 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>আবার চেষ্টা</span>
                </button>
                {onFallbackNativeCamera && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onFallbackNativeCamera();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>ডিভাইস ক্যামেরা</span>
                  </button>
                )}
                {onFallbackGallery && (
                  <button
                    type="button"
                    onClick={() => {
                      handleClose();
                      onFallbackGallery();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 text-xs font-extrabold text-white cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>ছবি / PDF দিন</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Captured Pages Strip */}
        {shots.length > 0 && (
          <div className="px-3 py-2 bg-slate-950 border-t border-slate-800 flex items-center gap-2 overflow-x-auto">
            {shots.map((sh, idx) => (
              <div
                key={sh.id}
                className="relative h-14 w-12 rounded-lg border border-emerald-400/60 overflow-hidden shrink-0 bg-slate-800"
              >
                <img
                  src={sh.previewUrl}
                  alt={`পাতা ${idx + 1}`}
                  className="h-full w-full object-cover"
                />
                <span className="absolute bottom-0.5 left-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                  {toBnDigits(idx + 1)}
                </span>
                <button
                  type="button"
                  onClick={() => handleRemoveShot(sh.id)}
                  className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                  aria-label="ছবি বাদ দিন"
                >
                  <Trash2 className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Controls Footer */}
        <div className="px-4 py-3 bg-slate-950 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {onFallbackGallery && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onFallbackGallery();
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-bold text-slate-200 cursor-pointer"
              >
                <ImagePlus className="h-4 w-4 text-sky-400" />
                <span>গ্যালারি / PDF</span>
              </button>
            )}
            {onFallbackNativeCamera && (
              <button
                type="button"
                onClick={() => {
                  handleClose();
                  onFallbackNativeCamera();
                }}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-bold text-slate-200 cursor-pointer"
                title="ডিভাইসের ডিফল্ট ক্যামেরা অ্যাপ খুলুন"
              >
                <Camera className="h-3.5 w-3.5 text-slate-300" />
                <span className="hidden sm:inline">ফোনের ক্যামেরা</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              disabled={!streamReady || capturing || shots.length >= maxPages}
              onClick={() => void handleCapturePhoto()}
              className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm cursor-pointer"
            >
              <Camera className="h-4 w-4" />
              <span>{shots.length === 0 ? 'ছবি তুলুন' : 'আরও পাতা তুলুন'}</span>
            </button>

            {shots.length > 0 && (
              <button
                type="button"
                onClick={handleConfirm}
                className="min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#c50e5e] px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm cursor-pointer"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>স্ক্যান করুন ({toBnDigits(shots.length)})</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
