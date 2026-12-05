import React, { useEffect, useMemo, useRef, useState } from 'react';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { triggerBlobDownload } from '../shared/downloadUtils';
import {
  BookMarked,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  MicOff,
  Plus,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  ScanText,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  type AllocationCategory,
  type AllocationDatabase,
  type ChallanRecord,
  type GeneratedOfficialLetter,
  type SavedLetterTemplate,
} from '../types/allocation';
import {
  formatBnDate,
  toBnDigits,
  todayIsoDate,
  uid,
} from '../shared/bnUtils';
import { FIXED_REPORT_ZOOM_PCT, ReportZoomFrame } from './ReportZoomFrame';
import {
  COMMON_LETTER_PLACEHOLDERS,
  LETTER_TEMPLATE_CATEGORIES,
  createBlankLetterTemplate,
  createDefaultLetterTemplates,
  extractTemplatePlaceholders,
  fillTemplatePlaceholders,
} from '../shared/letterTemplates';
import {
  prepareImageForOcr,
  runAiGenerateLetter,
  runAiOcr,
  runAiTranscribeAudio,
  type ClientOcrResult,
} from '../shared/aiClient';
import type { ActionResult } from '../store/useAllocationStore';
import { InAppCameraModal } from './InAppCameraModal';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';

export type AiStudioTabKey = 'writer' | 'templates' | 'ocr';

export interface ExternalAiStudioTrigger {
  tab?: AiStudioTabKey;
  ocrMode?: 'auto' | 'challan' | 'letter' | 'table';
  templateNameHint?: string;
  letterPrompt?: string;
  autoGenerate?: boolean;
  nonce: number;
}

interface AiLetterAndOcrViewProps {
  db: AllocationDatabase;
  appContextSummary: string;
  externalTrigger?: ExternalAiStudioTrigger | null;
  onSaveLetterTemplate: (tpl: SavedLetterTemplate) => ActionResult;
  onDeleteLetterTemplate: (id: string) => void;
  onResetDefaultLetterTemplates: () => ActionResult;
  onSaveGeneratedLetter: (letter: GeneratedOfficialLetter) => ActionResult;
  onDeleteGeneratedLetter: (id: string) => void;
  onSaveChallan: (
    input: Omit<ChallanRecord, 'id' | 'createdAt'>,
    existingId?: string
  ) => ActionResult;
}

interface QueuedScanImage {
  id: string;
  name: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
}

function getSpeechRecognitionCtor(): (new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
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
    typeof getSpeechRecognitionCtor
  >;
}

export const AiLetterAndOcrView: React.FC<AiLetterAndOcrViewProps> = ({
  db,
  appContextSummary,
  externalTrigger,
  onSaveLetterTemplate,
  onDeleteLetterTemplate,
  onResetDefaultLetterTemplates,
  onSaveGeneratedLetter,
  onDeleteGeneratedLetter,
  onSaveChallan,
}) => {
  const templates = useMemo<SavedLetterTemplate[]>(
    () =>
      Array.isArray(db.letterTemplates) && db.letterTemplates.length > 0
        ? db.letterTemplates
        : createDefaultLetterTemplates(db.officer),
    [db.letterTemplates, db.officer]
  );

  const savedLetters = useMemo<GeneratedOfficialLetter[]>(
    () => (Array.isArray(db.savedLetters) ? db.savedLetters : []),
    [db.savedLetters]
  );

  const [activeTab, setActiveTab] = useState<AiStudioTabKey>('writer');
  const [statusBanner, setStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);

  // Writer State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    () => templates[0]?.id || ''
  );
  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0],
    [templates, selectedTemplateId]
  );

  const [aiPrompt, setAiPrompt] = useState('');
  const [includeAppContext, setIncludeAppContext] = useState(true);
  const [referenceOcrText, setReferenceOcrText] = useState('');
  const [placeholderValues, setPlaceholderValues] = useState<Record<string, string>>({});
  const [isGeneratingLetter, setIsGeneratingLetter] = useState(false);
  const [showSavedLettersDrawer, setShowSavedLettersDrawer] = useState(false);

  const [draft, setDraft] = useState<GeneratedOfficialLetter>(() => {
    const tpl = templates[0] || createBlankLetterTemplate(db.officer);
    const now = new Date().toISOString();
    return {
      id: '',
      templateId: tpl.id,
      templateName: tpl.name,
      title: tpl.name,
      memoNo: tpl.memoPrefix || '',
      dateIso: todayIsoDate(),
      recipient: tpl.recipientTemplate,
      subject: tpl.subjectTemplate,
      reference: tpl.referenceTemplate,
      body: tpl.bodyTemplate,
      conditions: tpl.conditionsTemplate,
      copyTitle: tpl.copyTitle,
      copyList: tpl.copyListTemplate,
      signLines: tpl.signLines,
      orientation: tpl.orientation || 'portrait',
      fontSizePt: 11,
      showSignature: true,
      createdAt: now,
      updatedAt: now,
    };
  });

  const [copiedLetterText, setCopiedLetterText] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const a4PreviewRef = useRef<HTMLDivElement>(null);

  // Voice Dictation inside Prompt Box
  const [isDictating, setIsDictating] = useState(false);
  const [isTranscribingDictation, setIsTranscribingDictation] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<{ stop: () => void } | null>(null);

  // Template Builder State
  const [editingTpl, setEditingTpl] = useState<SavedLetterTemplate | null>(null);
  const [tplSearch, setTplSearch] = useState('');

  // OCR State
  const [ocrImages, setOcrImages] = useState<QueuedScanImage[]>([]);
  const [ocrMode, setOcrMode] = useState<'auto' | 'challan' | 'letter' | 'table'>('auto');
  const [ocrPrecision, setOcrPrecision] = useState<'fast' | 'high'>('fast');
  const [enhanceScanContrast, setEnhanceScanContrast] = useState(true);
  const [isRunningOcr, setIsRunningOcr] = useState(false);
  const [ocrResult, setOcrResult] = useState<ClientOcrResult | null>(null);
  const [ocrTextDraft, setOcrTextDraft] = useState('');
  const [copiedOcr, setCopiedOcr] = useState(false);

  // Editable Challan draft extracted from OCR
  const [challanDraft, setChallanDraft] = useState<{
    challanNo: string;
    challanDate: string;
    challanType: 'মূল চালান' | 'আয়কর চালান';
    category: AllocationCategory;
    dealerName: string;
    bankName: string;
    depositedAmount: string;
    note: string;
  }>({
    challanNo: '',
    challanDate: todayIsoDate(),
    challanType: 'মূল চালান',
    category: 'খাদ্য বান্ধব',
    dealerName: '',
    bankName: 'সোনালী ব্যাংক',
    depositedAmount: '',
    note: '',
  });
  const [inAppCamOpen, setInAppCamOpen] = useState(false);
  const ocrFileInputRef = useRef<HTMLInputElement | null>(null);
  const ocrNativeCamInputRef = useRef<HTMLInputElement | null>(null);

  const showStatus = (ok: boolean, text: string) => {
    setStatusBanner({ ok, text });
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  };

  // Sync draft header when user selects a different template
  const applyTemplateToDraft = (tpl: SavedLetterTemplate) => {
    setSelectedTemplateId(tpl.id);
    setPlaceholderValues({});
    setDraft((prev) => ({
      ...prev,
      id: '',
      templateId: tpl.id,
      templateName: tpl.name,
      title: tpl.name,
      memoNo: tpl.memoPrefix || prev.memoNo,
      recipient: tpl.recipientTemplate,
      subject: tpl.subjectTemplate,
      reference: tpl.referenceTemplate,
      body: tpl.bodyTemplate,
      conditions: tpl.conditionsTemplate,
      copyTitle: tpl.copyTitle,
      copyList: tpl.copyListTemplate,
      signLines: tpl.signLines,
      orientation: tpl.orientation || 'portrait',
    }));
  };

  const detectedPlaceholders = useMemo(
    () => (selectedTemplate ? extractTemplatePlaceholders(selectedTemplate) : []),
    [selectedTemplate]
  );

  // Handle external voice-command / navigation triggers
  useEffect(() => {
    if (!externalTrigger) return;
    if (externalTrigger.tab) {
      setActiveTab(externalTrigger.tab);
    }
    if (externalTrigger.ocrMode) {
      setOcrMode(externalTrigger.ocrMode);
    }
    let matchedTpl = selectedTemplate;
    if (externalTrigger.templateNameHint) {
      const hint = externalTrigger.templateNameHint.toLowerCase();
      const found =
        templates.find((t) => t.name.toLowerCase().includes(hint)) ||
        templates.find((t) => t.category.toLowerCase().includes(hint));
      if (found) {
        matchedTpl = found;
        applyTemplateToDraft(found);
      }
    }
    if (externalTrigger.letterPrompt) {
      setAiPrompt(externalTrigger.letterPrompt);
      if (externalTrigger.autoGenerate && matchedTpl) {
        void handleGenerateLetterWithAi(matchedTpl, externalTrigger.letterPrompt);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [externalTrigger?.nonce]);

  const handleApplyPlaceholdersLocally = () => {
    if (!selectedTemplate) return;
    const vals: Record<string, string> = {
      ...placeholderValues,
      তারিখ: placeholderValues['তারিখ'] || formatBnDate(draft.dateIso),
      স্মারক: placeholderValues['স্মারক'] || draft.memoNo || selectedTemplate.memoPrefix,
    };
    setDraft((prev) => ({
      ...prev,
      recipient: fillTemplatePlaceholders(selectedTemplate.recipientTemplate, vals),
      subject: fillTemplatePlaceholders(selectedTemplate.subjectTemplate, vals),
      reference: fillTemplatePlaceholders(selectedTemplate.referenceTemplate, vals),
      body: fillTemplatePlaceholders(selectedTemplate.bodyTemplate, vals),
      conditions: fillTemplatePlaceholders(selectedTemplate.conditionsTemplate, vals),
      copyList: fillTemplatePlaceholders(selectedTemplate.copyListTemplate, vals),
    }));
    showStatus(true, 'টেমপ্লেটের ফাঁকা ঘরগুলো প্রদত্ত তথ্য দিয়ে পূরণ করা হয়েছে!');
  };

  const handleGenerateLetterWithAi = async (
    tplOverride?: SavedLetterTemplate,
    promptOverride?: string,
    rewriteAction?: 'shorter' | 'formal' | 'sadhu' | 'cholito' | 'add_conditions'
  ) => {
    const tpl = tplOverride || selectedTemplate;
    if (!tpl) {
      showStatus(false, 'প্রথমে একটি পত্রের টেমপ্লেট নির্বাচন করুন।');
      return;
    }
    const instructionText = (promptOverride ?? aiPrompt).trim();
    if (!rewriteAction && !instructionText && !referenceOcrText.trim() && Object.keys(placeholderValues).length === 0) {
      showStatus(false, 'পত্রের বিষয় বা সংক্ষিপ্ত নির্দেশনা লিখুন অথবা মাইক্রোফোনে বলুন।');
      return;
    }

    setIsGeneratingLetter(true);
    try {
      const res = await runAiGenerateLetter({
        template: tpl,
        instruction:
          instructionText ||
          'নির্বাচিত টেমপ্লেট ও প্রদত্ত তথ্য অনুযায়ী পূর্ণাঙ্গ সরকারি পত্র প্রস্তুত করুন।',
        officerProfile: db.officer,
        appContextSummary: includeAppContext ? appContextSummary : undefined,
        referenceText: referenceOcrText.trim() || undefined,
        customValues: placeholderValues,
        rewriteAction,
        currentDraft: rewriteAction
          ? {
              memoNo: draft.memoNo,
              dateIso: draft.dateIso,
              recipient: draft.recipient,
              subject: draft.subject,
              reference: draft.reference,
              body: draft.body,
              conditions: draft.conditions,
              copyTitle: draft.copyTitle,
              copyList: draft.copyList,
              signLines: draft.signLines,
            }
          : undefined,
      });

      setDraft((prev) => ({
        ...prev,
        templateId: tpl.id,
        templateName: tpl.name,
        title: res.titleSuggestion || res.subject || tpl.name,
        memoNo: res.memoNo || prev.memoNo || tpl.memoPrefix,
        dateIso: res.dateIso || prev.dateIso || todayIsoDate(),
        recipient: res.recipient || prev.recipient,
        subject: res.subject || prev.subject,
        reference: res.reference ?? prev.reference,
        body: res.body || prev.body,
        conditions: res.conditions ?? prev.conditions,
        copyTitle: res.copyTitle || prev.copyTitle,
        copyList: res.copyList ?? prev.copyList,
        signLines: res.signLines || prev.signLines,
      }));
      showStatus(true, 'সেভ করা টেমপ্লেট অনুসরণ করে AI পত্র তৈরি সম্পন্ন হয়েছে!');
    } catch (err) {
      showStatus(
        false,
        err instanceof Error ? err.message : 'AI দিয়ে পত্র তৈরি করা যায়নি।'
      );
    } finally {
      setIsGeneratingLetter(false);
    }
  };

  // Dictation inside AI Letter Prompt
  const stopDictation = () => {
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
    setIsDictating(false);
  };

  const handleToggleDictation = async () => {
    if (isDictating) {
      stopDictation();
      return;
    }

    const SpeechCtor = getSpeechRecognitionCtor();
    if (SpeechCtor) {
      try {
        const rec = new SpeechCtor();
        rec.lang = 'bn-BD';
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        speechRecRef.current = rec;
        setIsDictating(true);
        rec.onresult = (e) => {
          const text = e.results?.[0]?.[0]?.transcript?.trim();
          if (text) {
            setAiPrompt((prev) => (prev ? `${prev} ${text}` : text));
          }
        };
        rec.onerror = () => {
          setIsDictating(false);
          speechRecRef.current = null;
        };
        rec.onend = () => {
          setIsDictating(false);
          speechRecRef.current = null;
        };
        rec.start();
        return;
      } catch {
        // Fall through to MediaRecorder + Gemini Transcribe
      }
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      showStatus(false, 'এই ডিভাইসে মাইক্রোফোন সাপোর্ট পাওয়া যায়নি।');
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
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setIsDictating(false);
        const blob = new Blob(chunks, { type: mimeType });
        if (blob.size < 200) return;
        setIsTranscribingDictation(true);
        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
            reader.onerror = () => reject(new Error('অডিও পড়া যায়নি।'));
            reader.readAsDataURL(blob);
          });
          const res = await runAiTranscribeAudio({ audioBase64: base64, mimeType });
          if (res.transcript) {
            setAiPrompt((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
          }
        } catch (err) {
          showStatus(
            false,
            err instanceof Error ? err.message : 'ভয়েস রূপান্তর করা যায়নি।'
          );
        } finally {
          setIsTranscribingDictation(false);
        }
      };
      mr.start();
      setIsDictating(true);
    } catch {
      showStatus(false, 'মাইক্রোফোন ব্যবহারের অনুমতি পাওয়া যায়নি।');
      setIsDictating(false);
    }
  };

  const handleSaveCurrentAsTemplate = () => {
    const nowIso = new Date().toISOString();
    const tpl = createBlankLetterTemplate(db.officer);
    tpl.name = draft.subject ? `${draft.subject.slice(0, 40)} (টেমপ্লেট)` : 'সংরক্ষিত পত্র টেমপ্লেট';
    tpl.orientation = draft.orientation;
    tpl.docTitle = selectedTemplate?.docTitle || '';
    tpl.memoPrefix = draft.memoNo;
    tpl.recipientTemplate = draft.recipient;
    tpl.subjectTemplate = draft.subject;
    tpl.referenceTemplate = draft.reference;
    tpl.bodyTemplate = draft.body;
    tpl.conditionsTemplate = draft.conditions;
    tpl.copyTitle = draft.copyTitle;
    tpl.copyListTemplate = draft.copyList;
    tpl.signLines = draft.signLines;
    tpl.createdAt = nowIso;
    tpl.updatedAt = nowIso;
    setEditingTpl(tpl);
    setActiveTab('templates');
    showStatus(true, 'বর্তমান পত্রটি টেমপ্লেট এডিটরে লোড হয়েছে — নাম দিয়ে সেভ করুন!');
  };

  const buildPlainLetterText = () => {
    const hdr = [
      selectedTemplate?.govLine || db.officer.govLine,
      selectedTemplate?.office1 || db.officer.officeLine1,
      selectedTemplate?.office2 || db.officer.officeLine2,
      selectedTemplate?.office3 || db.officer.officeLine3,
    ]
      .filter(Boolean)
      .join('\n');

    const lines = [
      hdr,
      '',
      `${selectedTemplate?.memoLabel || 'স্মারক নংঃ '} ${toBnDigits(draft.memoNo)}    তারিখঃ ${formatBnDate(draft.dateIso)} খ্রিঃ`,
      '',
      selectedTemplate?.docTitle ? `--- ${selectedTemplate.docTitle} ---\n` : '',
      draft.recipient ? `প্রাপক,\n${draft.recipient}\n` : '',
      draft.subject ? `বিষয়ঃ ${draft.subject}` : '',
      draft.reference ? `সূত্রঃ ${draft.reference}` : '',
      '',
      draft.body,
      draft.conditions ? `\n${draft.conditions}` : '',
      '',
      draft.signLines,
      draft.copyList
        ? `\n${draft.copyTitle}\n${draft.copyList
            .split('\n')
            .filter((x) => x.trim())
            .map((l, i) => `${toBnDigits(i + 1)}। ${l.trim()}`)
            .join('\n')}`
        : '',
    ];
    return lines.filter((l) => l !== undefined).join('\n');
  };

  const handleCopyLetter = async () => {
    try {
      await navigator.clipboard.writeText(buildPlainLetterText());
      setCopiedLetterText(true);
      window.setTimeout(() => setCopiedLetterText(false), 2000);
    } catch {
      showStatus(false, 'ক্লিপবোর্ডে কপি করা যায়নি।');
    }
  };

  const handlePrintLetter = () => {
    const bridge = (
      window as unknown as { AndroidBlobBridge?: { printCurrentPage?: () => void } }
    ).AndroidBlobBridge;
    if (bridge?.printCurrentPage) {
      bridge.printCurrentPage();
      return;
    }
    let styleEl = document.getElementById('official-print-page-size') as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'official-print-page-size';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = `@media print { @page { size: A4 ${draft.orientation}; margin: 0; } }`;
    window.print();
  };

  const handleDownloadLetterPdf = async () => {
    const node = a4PreviewRef.current;
    if (!node) return;
    setIsExportingPdf(true);
    try {
      if (document.fonts) {
        await document.fonts.load("14px 'Nikosh'").catch(() => undefined);
        await document.fonts.ready;
      }
      const isLandscape = draft.orientation === 'landscape';
      const wPx = isLandscape ? 1123 : 794;
      const hPx = isLandscape ? 794 : 1123;
      const canvas = await html2canvas(node, {
        scale: 2,
        useCORS: true,
        allowTaint: false,
        backgroundColor: '#ffffff',
        logging: false,
        width: wPx,
        height: hPx,
        windowWidth: wPx,
        windowHeight: hPx,
        scrollX: 0,
        scrollY: 0,
        onclone: (clonedDoc, clonedNode) => {
          clonedDoc.documentElement.style.margin = '0';
          clonedDoc.documentElement.style.padding = '0';
          clonedDoc.documentElement.style.width = `${wPx}px`;
          clonedDoc.documentElement.style.height = `${hPx}px`;
          clonedDoc.body.style.margin = '0';
          clonedDoc.body.style.padding = '0';
          clonedDoc.body.style.width = `${wPx}px`;
          clonedDoc.body.style.height = `${hPx}px`;
          clonedDoc.body.style.background = '#ffffff';
          clonedNode.style.margin = '0';
          clonedNode.style.transform = 'none';
          clonedNode.style.border = 'none';
          clonedNode.style.boxShadow = 'none';
          clonedDoc.body.replaceChildren(clonedNode);
        },
      });
      const imgData = canvas.toDataURL('image/png', 1.0);
      const doc = new jsPDF({
        orientation: isLandscape ? 'landscape' : 'portrait',
        unit: 'mm',
        format: 'a4',
      });
      doc.addImage(
        imgData,
        'PNG',
        0,
        0,
        isLandscape ? 297 : 210,
        isLandscape ? 210 : 297,
        undefined,
        'FAST'
      );
      const fileName = `official-letter-${draft.dateIso || todayIsoDate()}.pdf`;
      const bridge = (
        window as unknown as {
          AndroidBlobBridge?: {
            saveBase64File?: (b64: string, name: string, mime: string) => void;
          };
        }
      ).AndroidBlobBridge;
      if (bridge?.saveBase64File) {
        const b64 = doc.output('datauristring').split(',')[1] || '';
        bridge.saveBase64File(b64, fileName, 'application/pdf');
      } else {
        doc.save(fileName);
      }
      showStatus(true, 'নিকোশ ফন্টে A4 PDF ডাউনলোড সম্পন্ন হয়েছে!');
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : 'PDF তৈরি করা যায়নি।');
    } finally {
      setIsExportingPdf(false);
    }
  };

  // OCR Upload & Handlers
  const handleFilesSelected = async (files: FileList | File[]) => {
    const arr = Array.from(files).slice(0, 6);
    if (arr.length === 0) return;
    try {
      const prepared = await Promise.all(
        arr.map(async (f) => {
          const opt = await prepareImageForOcr(f, enhanceScanContrast);
          return {
            id: uid('scan'),
            name: f.name || 'scan.jpg',
            dataUrl: opt.dataUrl,
            base64: opt.base64,
            mimeType: opt.mimeType,
          };
        })
      );
      setOcrImages((prev) => [...prev, ...prepared].slice(0, 6));
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : 'ছবি লোড করা যায়নি।');
    }
  };

  const handlePasteOcrImage = async (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      await handleFilesSelected(files);
    }
  };

  const handleExecuteOcr = async (extractTemplate = false) => {
    if (ocrImages.length === 0) {
      showStatus(false, 'প্রথমে চালান, পত্র বা নথির ছবি/স্ক্যান যোগ করুন।');
      return;
    }
    setIsRunningOcr(true);
    try {
      const res = await runAiOcr({
        images: ocrImages.map((img) => ({ base64: img.base64, mimeType: img.mimeType })),
        mode: ocrMode,
        precision: ocrPrecision,
        extractTemplate: extractTemplate || ocrMode === 'letter',
      });
      setOcrResult(res);
      setOcrTextDraft(res.fullText || '');

      if (res.challan) {
        const hint = (res.challan.categoryHint || '').trim();
        const matchedCat =
          CATEGORIES.find((c) => c.category === hint)?.category ||
          CATEGORIES.find((c) => hint.includes(c.category))?.category ||
          'খাদ্য বান্ধব';
        const amt =
          res.challan.challanType === 'আয়কর চালান'
            ? res.challan.taxAmountTaka || res.challan.totalAmountTaka
            : res.challan.riceAmountTaka || res.challan.totalAmountTaka;
        setChallanDraft({
          challanNo: res.challan.challanNo || '',
          challanDate: res.challan.challanDateIso || todayIsoDate(),
          challanType:
            res.challan.challanType === 'আয়কর চালান' ? 'আয়কর চালান' : 'মূল চালান',
          category: matchedCat,
          dealerName: res.challan.depositorName || '',
          bankName: [res.challan.bankName, res.challan.branchName]
            .filter(Boolean)
            .join(', ') || 'সোনালী ব্যাংক',
          depositedAmount: amt > 0 ? String(amt) : '',
          note: res.challan.remarks || '',
        });
      }
      showStatus(true, 'উচ্চ-নির্ভুল OCR বিশ্লেষণ সম্পন্ন হয়েছে!');
    } catch (err) {
      showStatus(false, err instanceof Error ? err.message : 'OCR করা যায়নি।');
    } finally {
      setIsRunningOcr(false);
    }
  };

  const handleSaveOcrAsTemplate = () => {
    if (!ocrResult) return;
    const sug = ocrResult.suggestedTemplate;
    const ltr = ocrResult.letter;
    const tpl = createBlankLetterTemplate(db.officer);
    tpl.name = sug?.name || ltr?.subject?.slice(0, 45) || 'স্ক্যানকৃত পত্র টেমপ্লেট';
    tpl.category = sug?.category || 'সাধারণ সরকারি পত্র';
    tpl.govLine = ltr?.govLine || tpl.govLine;
    tpl.office1 = ltr?.office1 || tpl.office1;
    tpl.office2 = ltr?.office2 || tpl.office2;
    tpl.docTitle = sug?.docTitle || '';
    tpl.memoPrefix = sug?.memoPrefix || ltr?.memoNo || tpl.memoPrefix;
    tpl.recipientTemplate = sug?.recipientTemplate || ltr?.recipient || tpl.recipientTemplate;
    tpl.subjectTemplate = sug?.subjectTemplate || ltr?.subject || tpl.subjectTemplate;
    tpl.referenceTemplate = sug?.referenceTemplate || ltr?.reference || '';
    tpl.bodyTemplate = sug?.bodyTemplate || ltr?.body || ocrTextDraft;
    tpl.conditionsTemplate = sug?.conditionsTemplate || ltr?.conditions || '';
    tpl.copyTitle = sug?.copyTitle || ltr?.copyTitle || tpl.copyTitle;
    tpl.copyListTemplate = sug?.copyListTemplate || ltr?.copyList || tpl.copyListTemplate;
    tpl.signLines = sug?.signLines || ltr?.signLines || tpl.signLines;
    tpl.styleNotes = sug?.styleNotes || tpl.styleNotes;

    setEditingTpl(tpl);
    setActiveTab('templates');
    showStatus(true, 'স্ক্যানকৃত পত্র থেকে টেমপ্লেট তৈরি হয়েছে — যাচাই করে সেভ করুন!');
  };

  const handleReplyFromOcrLetter = () => {
    setReferenceOcrText(ocrTextDraft);
    setAiPrompt(
      ocrResult?.letter?.subject
        ? `"${ocrResult.letter.subject}" বিষয়ে সূত্রস্থ পত্রের আলোকে পরবর্তী করণীয়/প্রতিউত্তর পত্র তৈরি করুন।`
        : 'সংযুক্ত স্ক্যানকৃত পত্রের আলোকে একটি সরকারি পত্র তৈরি করুন।'
    );
    setActiveTab('writer');
    showStatus(true, 'স্ক্যানকৃত পত্র রেফারেন্স হিসেবে পত্র লেখকে যুক্ত হয়েছে!');
  };

  const handleSaveOcrChallan = () => {
    const amt = Number(challanDraft.depositedAmount) || 0;
    const res = onSaveChallan({
      challanNo: challanDraft.challanNo.trim(),
      challanDate: challanDraft.challanDate || todayIsoDate(),
      category: challanDraft.category,
      dealerName: challanDraft.dealerName.trim(),
      challanType: challanDraft.challanType,
      bankName: challanDraft.bankName.trim() || 'সোনালী ব্যাংক',
      recordedAmount: amt,
      depositedAmount: amt,
      note: challanDraft.note.trim() || 'OCR থেকে এন্ট্রি',
    });
    showStatus(
      res.ok,
      res.ok ? 'চালানটি সফলভাবে অ্যাপের চালান রেজিস্টারে সংরক্ষিত হয়েছে!' : res.error || 'চালান সেভ হয়নি।'
    );
  };

  const handleExportOcrTableXlsx = (table: {
    title: string;
    headers: string[];
    rows: string[][];
  }) => {
    const aoa = [table.headers, ...table.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'OCR_Table');
    const wbOut = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const excelBlob = new Blob([wbOut], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    triggerBlobDownload(excelBlob, `${(table.title || 'ocr-table').slice(0, 30)}.xlsx`);
  };

  const filteredTemplates = useMemo(() => {
    const q = tplSearch.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.subjectTemplate.toLowerCase().includes(q)
    );
  }, [templates, tplSearch]);

  const sigSrc = db.officer.signatureImageUrl || '/default-signature.png';

  return (
    <div className="space-y-5">
      {/* Top Sub-Navigation */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            <span className="h-8 w-8 rounded-xl bg-rose-100 text-[#E2136E] inline-flex items-center justify-center">
              <Sparkles className="h-4 w-4" />
            </span>
            <span>AI পত্র, টেমপ্লেট ও উন্নত বাংলা OCR স্টুডিও</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            নিজস্ব পত্রের টেমপ্লেট সেভ করুন, AI ও ভয়েস দিয়ে দ্রুত চিঠি বানান এবং চালান/নথি হাই-অ্যাকুরেসি OCR করুন।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-2xl">
          {(
            [
              { key: 'writer', label: 'AI পত্র তৈরি', icon: Wand2 },
              {
                key: 'templates',
                label: `পত্রের টেমপ্লেট (${toBnDigits(templates.length)})`,
                icon: BookMarked,
              },
              { key: 'ocr', label: 'উন্নত OCR স্ক্যান', icon: ScanText },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#E2136E] text-white shadow-xs'
                    : 'text-slate-700 hover:bg-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusBanner && (
        <div
          className={`no-print rounded-2xl border px-4 py-2.5 text-xs font-bold flex items-center justify-between gap-2 ${
            statusBanner.ok
              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
              : 'border-rose-300 bg-rose-50 text-rose-900'
          }`}
        >
          <span>{statusBanner.text}</span>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="p-1 rounded-lg hover:bg-black/5 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* TAB 1: AI LETTER WRITER */}
      {activeTab === 'writer' && (
        <div className="space-y-5">
          {/* Control & Prompt Card */}
          <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Template Selector + AI Prompt */}
            <div className="lg:col-span-7 space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800">
                  ১। সংরক্ষিত পত্রের টেমপ্লেট নির্বাচন করুন
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSavedLettersDrawer((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-800 cursor-pointer"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-600" />
                    <span>সেভকৃত পত্র ({toBnDigits(savedLetters.length)})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTpl(createBlankLetterTemplate(db.officer));
                      setActiveTab('templates');
                    }}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-[#E2136E] cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>নতুন টেমপ্লেট</span>
                  </button>
                </div>
              </div>

              <div className="flex gap-2">
                <select
                  value={selectedTemplate?.id || ''}
                  onChange={(e) => {
                    const found = templates.find((t) => t.id === e.target.value);
                    if (found) applyTemplateToDraft(found);
                  }}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs sm:text-sm font-bold text-slate-900 outline-none focus:border-[#E2136E]"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category})
                    </option>
                  ))}
                </select>
                {selectedTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTpl({ ...selectedTemplate });
                      setActiveTab('templates');
                    }}
                    title="এই টেমপ্লেট সম্পাদনা করুন"
                    className="shrink-0 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">এডিট</span>
                  </button>
                )}
              </div>

              {showSavedLettersDrawer && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-amber-950">সংরক্ষিত পত্রসমূহ</span>
                    <button
                      type="button"
                      onClick={() => setShowSavedLettersDrawer(false)}
                      className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      বন্ধ করুন
                    </button>
                  </div>
                  {savedLetters.length === 0 ? (
                    <p className="text-[11px] text-amber-900">এখনো কোনো পত্র সেভ করা হয়নি।</p>
                  ) : (
                    <div className="max-h-44 overflow-y-auto space-y-1.5">
                      {savedLetters.map((ltr) => (
                        <div
                          key={ltr.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-white px-2.5 py-1.5 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setDraft({ ...ltr });
                              if (ltr.templateId) setSelectedTemplateId(ltr.templateId);
                              setShowSavedLettersDrawer(false);
                              showStatus(true, `"${ltr.title}" লোড করা হয়েছে।`);
                            }}
                            className="text-left flex-1 min-w-0 cursor-pointer"
                          >
                            <div className="font-bold text-slate-900 truncate">{ltr.title}</div>
                            <div className="text-[10px] text-slate-500">
                              {formatBnDate(ltr.dateIso)} · {ltr.memoNo}
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGeneratedLetter(ltr.id)}
                            className="p-1 text-rose-600 hover:bg-rose-50 rounded cursor-pointer"
                            title="মুছুন"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Detected Placeholder Quick Fill */}
              {detectedPlaceholders.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-slate-600">
                      টেমপ্লেটের ফাঁকা জায়গা (সরাসরি পূরণ বা AI-এর জন্য)
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyPlaceholdersLocally}
                      className="text-[11px] font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      সরাসরি বসিয়ে দিন
                    </button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {detectedPlaceholders.map((ph) => (
                      <input
                        key={ph}
                        type="text"
                        value={placeholderValues[ph] || ''}
                        onChange={(e) =>
                          setPlaceholderValues((prev) => ({ ...prev, [ph]: e.target.value }))
                        }
                        placeholder={ph}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-[#E2136E]"
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* AI Prompt + Voice Input */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800">
                    ২। কী বিষয়ে পত্র তৈরি করবেন লিখুন বা মাইক্রোফোনে বলুন
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleToggleDictation()}
                    disabled={isTranscribingDictation}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold transition-all cursor-pointer ${
                      isDictating
                        ? 'bg-rose-600 text-white animate-pulse'
                        : 'bg-white border border-rose-300 text-[#E2136E] hover:bg-rose-50'
                    }`}
                  >
                    {isTranscribingDictation ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : isDictating ? (
                      <MicOff className="h-3 w-3" />
                    ) : (
                      <Mic className="h-3 w-3" />
                    )}
                    <span>
                      {isTranscribingDictation
                        ? 'শোনা হচ্ছে...'
                        : isDictating
                          ? 'থামান'
                          : 'মুখে বলুন'}
                    </span>
                  </button>
                </div>

                <textarea
                  rows={3}
                  value={aiPrompt}
                  onChange={(e) => setAiPrompt(e.target.value)}
                  placeholder="যেমন: মে ২০২৬ মাসের খাদ্য বান্ধব কর্মসূচির ১৫০ মে.টন চাল আগামী ২০ তারিখের মধ্যে চালান জমা দিয়ে ডিও নেওয়ার জন্য ডিলারদের প্রতি অফিস আদেশ লিখো।"
                  className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs sm:text-sm outline-none focus:border-[#E2136E]"
                />

                {referenceOcrText && (
                  <div className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] flex items-center justify-between gap-2">
                    <span className="font-bold text-sky-900 truncate">
                      OCR রেফারেন্স সংযুক্ত আছে ({toBnDigits(referenceOcrText.length)} অক্ষর)
                    </span>
                    <button
                      type="button"
                      onClick={() => setReferenceOcrText('')}
                      className="text-rose-700 font-bold cursor-pointer"
                    >
                      সরান
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeAppContext}
                      onChange={(e) => setIncludeAppContext(e.target.checked)}
                      className="rounded accent-[#E2136E]"
                    />
                    <span>অ্যাপের বর্তমান বরাদ্দ/ডিও/এলএসডি তথ্য রেফারেন্স হিসেবে দিন</span>
                  </label>

                  <button
                    type="button"
                    disabled={isGeneratingLetter}
                    onClick={() => void handleGenerateLetterWithAi()}
                    className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-60 px-4 py-2 text-xs sm:text-sm font-bold text-white shadow-sm cursor-pointer"
                  >
                    {isGeneratingLetter ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Wand2 className="h-4 w-4" />
                    )}
                    <span>
                      {isGeneratingLetter ? 'দ্রুত পত্র তৈরি হচ্ছে...' : 'AI দিয়ে পত্র তৈরি করুন'}
                    </span>
                  </button>
                </div>

                {/* Quick 1-click AI Refinements */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] font-bold text-slate-500">দ্রুত পরিমার্জন:</span>
                  {(
                    [
                      { key: 'shorter', label: 'আরও সংক্ষিপ্ত' },
                      { key: 'formal', label: 'আরও আনুষ্ঠানিক' },
                      { key: 'sadhu', label: 'সাধু ভাষা' },
                      { key: 'cholito', label: 'চলিত ভাষা' },
                      { key: 'add_conditions', label: 'শর্তাবলি যোগ' },
                    ] as const
                  ).map((act) => (
                    <button
                      key={act.key}
                      type="button"
                      disabled={isGeneratingLetter}
                      onClick={() =>
                        void handleGenerateLetterWithAi(undefined, aiPrompt, act.key)
                      }
                      className="rounded-full border border-slate-300 bg-white hover:border-[#E2136E] hover:text-[#E2136E] px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                    >
                      {act.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Direct Manual Field Editor */}
            <div className="lg:col-span-5 space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-800">পত্রের ফিল্ড সম্পাদনা</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      const res = onSaveGeneratedLetter(draft);
                      showStatus(res.ok, res.ok ? res.message! : res.error!);
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                  >
                    <Save className="h-3.5 w-3.5" />
                    <span>সেভ করুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveCurrentAsTemplate}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-800 cursor-pointer"
                    title="এই পত্রের কাঠামো নতুন টেমপ্লেট হিসেবে সেভ করুন"
                  >
                    <BookMarked className="h-3.5 w-3.5 text-[#E2136E]" />
                    <span>টেমপ্লেট বানান</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">স্মারক নং</label>
                  <input
                    type="text"
                    value={draft.memoNo}
                    onChange={(e) => setDraft((p) => ({ ...p, memoNo: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-0.5">তারিখ</label>
                  <input
                    type="date"
                    value={draft.dateIso}
                    onChange={(e) => setDraft((p) => ({ ...p, dateIso: e.target.value }))}
                    className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">প্রাপক</label>
                <textarea
                  rows={2}
                  value={draft.recipient}
                  onChange={(e) => setDraft((p) => ({ ...p, recipient: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">বিষয়</label>
                <input
                  type="text"
                  value={draft.subject}
                  onChange={(e) => setDraft((p) => ({ ...p, subject: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">সূত্র (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={draft.reference}
                  onChange={(e) => setDraft((p) => ({ ...p, reference: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">মূল পত্র</label>
                <textarea
                  rows={4}
                  value={draft.body}
                  onChange={(e) => setDraft((p) => ({ ...p, body: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs leading-relaxed"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">শর্তাবলি / সংযুক্তি</label>
                <textarea
                  rows={2}
                  value={draft.conditions}
                  onChange={(e) => setDraft((p) => ({ ...p, conditions: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-0.5">অনুলিপি তালিকা (প্রতি লাইনে একটি)</label>
                <textarea
                  rows={3}
                  value={draft.copyList}
                  onChange={(e) => setDraft((p) => ({ ...p, copyList: e.target.value }))}
                  className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Print / PDF Toolbar */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold text-slate-700">A4 নিকোশ প্রিভিউ</span>
              <select
                value={draft.orientation}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    orientation: e.target.value === 'landscape' ? 'landscape' : 'portrait',
                  }))
                }
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs font-bold"
              >
                <option value="portrait">লম্বা (Portrait)</option>
                <option value="landscape">আড়াআড়ি (Landscape)</option>
              </select>
              <label className="inline-flex items-center gap-1 font-semibold text-slate-600">
                <span>ফন্ট:</span>
                <input
                  type="number"
                  min={8}
                  max={14}
                  step={0.5}
                  value={draft.fontSizePt}
                  onChange={(e) =>
                    setDraft((p) => ({ ...p, fontSizePt: Number(e.target.value) || 11 }))
                  }
                  className="w-14 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs text-center"
                />
              </label>
              <label className="inline-flex items-center gap-1 font-semibold text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.showSignature}
                  onChange={(e) => setDraft((p) => ({ ...p, showSignature: e.target.checked }))}
                  className="accent-[#E2136E]"
                />
                <span>স্বাক্ষর</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLetter()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                {copiedLetterText ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copiedLetterText ? 'কপি হয়েছে' : 'টেক্সট কপি'}</span>
              </button>
              <button
                type="button"
                onClick={handlePrintLetter}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>প্রিন্ট</span>
              </button>
              <button
                type="button"
                disabled={isExportingPdf}
                onClick={() => void handleDownloadLetterPdf()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0D6E4E] hover:bg-[#09543B] disabled:opacity-50 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer"
              >
                {isExportingPdf ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>PDF ডাউনলোড</span>
              </button>
            </div>
          </div>

          {/* A4 Printable Nikosh Official Letter */}
          <ReportZoomFrame
            naturalWidthPx={draft.orientation === 'landscape' ? 1123 : 794}
            zoomPct={FIXED_REPORT_ZOOM_PCT}
            scrollClassName="official-print-scroll-wrap overflow-x-auto pb-4"
          >
            <div className="official-print-pages-host flex justify-center">
              <div
                ref={a4PreviewRef}
                className={`official-a4-page ${
                  draft.orientation === 'landscape'
                    ? 'official-a4-page--landscape'
                    : 'official-a4-page--portrait'
                } font-nikosh bg-white text-slate-950 border border-slate-300 shadow-lg box-border`}
                style={{
                  width: draft.orientation === 'landscape' ? '1123px' : '794px',
                  minHeight: draft.orientation === 'landscape' ? '794px' : '1123px',
                  padding: '48px 56px',
                  fontSize: `${draft.fontSizePt}pt`,
                  lineHeight: 1.55,
                }}
              >
                {/* Gov & Office Header */}
                <OfficialDualLogoHeader officer={db.officer} mode="report" className="mb-4">
                  <div className="text-center leading-snug">
                    <div className="font-bold" style={{ fontSize: `${draft.fontSizePt + 1}pt` }}>
                      {toBnDigits(selectedTemplate?.govLine || db.officer.govLine)}
                    </div>
                    <div className="font-bold" style={{ fontSize: `${draft.fontSizePt + 2}pt` }}>
                      {toBnDigits(selectedTemplate?.office1 || db.officer.officeLine1)}
                    </div>
                    {(selectedTemplate?.office2 || db.officer.officeLine2) && (
                      <div className="font-semibold">
                        {toBnDigits(selectedTemplate?.office2 || db.officer.officeLine2)}
                      </div>
                    )}
                    {(selectedTemplate?.office3 || db.officer.officeLine3) && (
                      <div>{toBnDigits(selectedTemplate?.office3 || db.officer.officeLine3)}</div>
                    )}
                    {selectedTemplate?.docTitle && (
                      <div
                        className="mt-2 inline-block border-b-2 border-slate-900 px-4 pb-0.5 font-bold"
                        style={{ fontSize: `${draft.fontSizePt + 1.5}pt` }}
                      >
                        {toBnDigits(selectedTemplate.docTitle)}
                      </div>
                    )}
                  </div>
                </OfficialDualLogoHeader>

                {/* Memo & Date Row */}
                <div className="flex justify-between items-baseline border-b border-slate-400 pb-1.5 mb-4">
                  <div>
                    <span className="font-bold">
                      {selectedTemplate?.memoLabel || 'স্মারক নংঃ '}{' '}
                    </span>
                    <span>{toBnDigits(draft.memoNo)}</span>
                  </div>
                  <div>
                    <span className="font-bold">{selectedTemplate?.dateLabel || 'তারিখঃ'} </span>
                    <span>
                      {formatBnDate(draft.dateIso)} {selectedTemplate?.dateSuffix || 'খ্রিঃ'}
                    </span>
                  </div>
                </div>

                {/* Recipient */}
                {draft.recipient.trim() && (
                  <div className="mb-4 whitespace-pre-line">
                    <div className="font-bold">প্রাপক,</div>
                    <div className="pl-5">{toBnDigits(draft.recipient)}</div>
                  </div>
                )}

                {/* Subject */}
                {draft.subject.trim() && (
                  <div className="mb-2.5">
                    <span className="font-bold">বিষয়ঃ </span>
                    <span className="font-bold">{toBnDigits(draft.subject)}</span>
                  </div>
                )}

                {/* Reference */}
                {draft.reference.trim() && (
                  <div className="mb-3">
                    <span className="font-bold">সূত্রঃ </span>
                    <span>{toBnDigits(draft.reference)}</span>
                  </div>
                )}

                {/* Body */}
                <div className="mb-4 text-justify whitespace-pre-line leading-relaxed">
                  {toBnDigits(draft.body)}
                </div>

                {/* Conditions */}
                {draft.conditions.trim() && (
                  <div className="mb-5 whitespace-pre-line leading-relaxed">
                    {toBnDigits(draft.conditions)}
                  </div>
                )}

                {/* Officer Signature Block */}
                <div className="flex justify-end mt-8 mb-6">
                  <div className="w-64 text-center">
                    {draft.showSignature && sigSrc && (
                      <div className="flex justify-center items-end mb-1 min-h-[42px]">
                        <img
                          src={sigSrc}
                          alt="স্বাক্ষর"
                          crossOrigin="anonymous"
                          style={{ maxHeight: '42px', maxWidth: '180px', objectFit: 'contain' }}
                        />
                      </div>
                    )}
                    <div className="border-t border-slate-800 pt-1 font-bold whitespace-pre-line leading-snug">
                      {toBnDigits(draft.signLines)}
                    </div>
                  </div>
                </div>

                {/* Copy Block */}
                {draft.copyList.trim() && (
                  <div className="pt-3 border-t border-slate-300 text-left space-y-1.5">
                    <div className="flex justify-between items-baseline text-[0.95em]">
                      <div>
                        <span className="font-bold">
                          {selectedTemplate?.memoLabel || 'স্মারক নংঃ '}{' '}
                        </span>
                        <span>{toBnDigits(draft.memoNo)}</span>
                      </div>
                      <div>
                        <span className="font-bold">{selectedTemplate?.dateLabel || 'তারিখঃ'} </span>
                        <span>
                          {formatBnDate(draft.dateIso)} {selectedTemplate?.dateSuffix || 'খ্রিঃ'}
                        </span>
                      </div>
                    </div>
                    <div className="font-bold underline">{toBnDigits(draft.copyTitle)}</div>
                    <ol className="list-none space-y-0.5 pl-1">
                      {draft.copyList
                        .split('\n')
                        .map((l) => l.trim())
                        .filter(Boolean)
                        .map((line, idx) => (
                          <li key={idx}>
                            {toBnDigits(idx + 1)}। {toBnDigits(line)}
                          </li>
                        ))}
                    </ol>
                  </div>
                )}
              </div>
            </div>
          </ReportZoomFrame>
        </div>
      )}

      {/* TAB 2: SAVED LETTER TEMPLATES BUILDER */}
      {activeTab === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Template List */}
          <div className="lg:col-span-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">সেভকৃত পত্রের টেমপ্লেটসমূহ</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOcrMode('letter');
                    setActiveTab('ocr');
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-sky-300 bg-sky-50 hover:bg-sky-100 px-2.5 py-1.5 text-[11px] font-bold text-sky-900 cursor-pointer"
                >
                  <ScanText className="h-3.5 w-3.5" />
                  <span>OCR থেকে</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingTpl(createBlankLetterTemplate(db.officer))}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  <span>নতুন তৈরি</span>
                </button>
              </div>
            </div>

            <input
              type="text"
              value={tplSearch}
              onChange={(e) => setTplSearch(e.target.value)}
              placeholder="টেমপ্লেট খুঁজুন..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs outline-none focus:border-[#E2136E]"
            />

            <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {filteredTemplates.map((tpl) => {
                const isEditing = editingTpl?.id === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className={`rounded-2xl border p-3 transition-colors ${
                      isEditing
                        ? 'border-[#E2136E] bg-rose-50/50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-bold text-slate-900 break-words">
                          {tpl.name}
                        </div>
                        <div className="mt-0.5 inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-500">
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                            {tpl.category}
                          </span>
                          <span>
                            {tpl.orientation === 'landscape' ? 'আড়াআড়ি' : 'লম্বা A4'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            applyTemplateToDraft(tpl);
                            setActiveTab('writer');
                          }}
                          className="rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                        >
                          পত্র লিখুন
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTpl({ ...tpl })}
                          className="rounded-lg border border-slate-200 hover:bg-slate-100 p-1.5 text-slate-700 cursor-pointer"
                          title="সম্পাদনা"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (templates.length <= 1) {
                              showStatus(false, 'অন্তত একটি টেমপ্লেট রাখতে হবে।');
                              return;
                            }
                            onDeleteLetterTemplate(tpl.id);
                            if (editingTpl?.id === tpl.id) setEditingTpl(null);
                            showStatus(true, 'টেমপ্লেট মুছে ফেলা হয়েছে।');
                          }}
                          className="rounded-lg border border-rose-200 hover:bg-rose-50 p-1.5 text-rose-600 cursor-pointer"
                          title="মুছুন"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    {tpl.subjectTemplate && (
                      <p className="mt-1.5 text-[11px] text-slate-600 line-clamp-2">
                        বিষয়ঃ {tpl.subjectTemplate}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                const r = onResetDefaultLetterTemplates();
                showStatus(r.ok, r.message || '');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>ডিফল্ট ৫টি টেমপ্লেট ফিরিয়ে আনুন</span>
            </button>
          </div>

          {/* Right: Template Editor Form */}
          <div className="lg:col-span-7">
            {editingTpl ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <h3 className="text-sm font-bold text-slate-900">
                    পত্রের টেমপ্লেট সেটআপ ও সেভ
                  </h3>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingTpl(null)}
                      className="rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const res = onSaveLetterTemplate(editingTpl);
                        showStatus(res.ok, res.ok ? res.message! : res.error!);
                        if (res.ok) {
                          setSelectedTemplateId(editingTpl.id);
                          setEditingTpl(null);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-1.5 text-xs font-bold text-white cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>টেমপ্লেট সেভ করুন</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      টেমপ্লেটের নাম *
                    </label>
                    <input
                      type="text"
                      value={editingTpl.name}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, name: e.target.value } : p))
                      }
                      placeholder="যেমন: ওএমএস ডিলার নির্দেশনা পত্র"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">ধরন</label>
                    <select
                      value={editingTpl.category}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, category: e.target.value } : p))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold"
                    >
                      {LETTER_TEMPLATE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      সরকারি শিরোনাম ও দপ্তর
                    </label>
                    <input
                      type="text"
                      value={editingTpl.govLine}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, govLine: e.target.value } : p))
                      }
                      placeholder="গণপ্রজাতন্ত্রী বাংলাদেশ সরকার"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs mb-1.5"
                    />
                    <input
                      type="text"
                      value={editingTpl.office1}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, office1: e.target.value } : p))
                      }
                      placeholder="উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs mb-1.5"
                    />
                    <input
                      type="text"
                      value={editingTpl.office2}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, office2: e.target.value } : p))
                      }
                      placeholder="উজিরপুর, বরিশাল"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700">
                      স্মারক ও শিরোনাম
                    </label>
                    <input
                      type="text"
                      value={editingTpl.memoPrefix}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, memoPrefix: e.target.value } : p))
                      }
                      placeholder="স্মারক প্রিফিক্স (যেমন: ১৩.০১.০৬৯৪...)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={editingTpl.docTitle}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, docTitle: e.target.value } : p))
                      }
                      placeholder="উপরের মধ্যবর্তী শিরোনাম (যেমন: অফিস আদেশ / খালি)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <select
                      value={editingTpl.orientation}
                      onChange={(e) =>
                        setEditingTpl((p) =>
                          p
                            ? {
                                ...p,
                                orientation:
                                  e.target.value === 'landscape' ? 'landscape' : 'portrait',
                              }
                            : p
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold"
                    >
                      <option value="portrait">পৃষ্ঠা: লম্বা A4 (Portrait)</option>
                      <option value="landscape">পৃষ্ঠা: আড়াআড়ি A4 (Landscape)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    প্রাপক কাঠামো
                  </label>
                  <textarea
                    rows={2}
                    value={editingTpl.recipientTemplate}
                    onChange={(e) =>
                      setEditingTpl((p) => (p ? { ...p, recipientTemplate: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      বিষয় কাঠামো
                    </label>
                    <input
                      type="text"
                      value={editingTpl.subjectTemplate}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, subjectTemplate: e.target.value } : p))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      সূত্র কাঠামো (ঐচ্ছিক)
                    </label>
                    <input
                      type="text"
                      value={editingTpl.referenceTemplate}
                      onChange={(e) =>
                        setEditingTpl((p) =>
                          p ? { ...p, referenceTemplate: e.target.value } : p
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                    <label className="text-[11px] font-bold text-slate-700">
                      মূল পত্র কাঠামো (প্লেসহোল্ডার ক্লিক করে যোগ করুন)
                    </label>
                    <div className="flex flex-wrap gap-1">
                      {COMMON_LETTER_PLACEHOLDERS.map((ph) => (
                        <button
                          key={ph}
                          type="button"
                          onClick={() =>
                            setEditingTpl((p) =>
                              p ? { ...p, bodyTemplate: `${p.bodyTemplate} ${ph}`.trim() } : p
                            )
                          }
                          className="rounded-md bg-rose-50 border border-rose-200 px-1.5 py-0.5 text-[10px] font-bold text-[#E2136E] hover:bg-rose-100 cursor-pointer"
                        >
                          +{ph}
                        </button>
                      ))}
                    </div>
                  </div>
                  <textarea
                    rows={5}
                    value={editingTpl.bodyTemplate}
                    onChange={(e) =>
                      setEditingTpl((p) => (p ? { ...p, bodyTemplate: e.target.value } : p))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs leading-relaxed"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    শর্তাবলি / সংযুক্তি কাঠামো (ঐচ্ছিক)
                  </label>
                  <textarea
                    rows={2}
                    value={editingTpl.conditionsTemplate}
                    onChange={(e) =>
                      setEditingTpl((p) =>
                        p ? { ...p, conditionsTemplate: e.target.value } : p
                      )
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      অনুলিপি তালিকা
                    </label>
                    <textarea
                      rows={3}
                      value={editingTpl.copyListTemplate}
                      onChange={(e) =>
                        setEditingTpl((p) =>
                          p ? { ...p, copyListTemplate: e.target.value } : p
                        )
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-bold text-slate-700">
                      স্বাক্ষর ব্লক ও AI লেখার নির্দেশনা
                    </label>
                    <textarea
                      rows={2}
                      value={editingTpl.signLines}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, signLines: e.target.value } : p))
                      }
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      value={editingTpl.styleNotes}
                      onChange={(e) =>
                        setEditingTpl((p) => (p ? { ...p, styleNotes: e.target.value } : p))
                      }
                      placeholder="AI কীভাবে লিখবে তার নির্দেশনা (যেমন: সংক্ষিপ্ত চলিত ভাষা)"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[300px] rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 flex flex-col items-center justify-center p-6 text-center space-y-3">
                <BookMarked className="h-10 w-10 text-rose-400" />
                <div className="text-sm font-bold text-slate-800">
                  নতুন পত্রের টেমপ্লেট বানান অথবা বাম পাশ থেকে যেকোনো একটি এডিট করুন
                </div>
                <p className="text-xs text-slate-500 max-w-md">
                  আপনার নিজস্ব অফিসের ফরম্যাট অনুযায়ী টেমপ্লেট সেভ করে রাখলে AI প্রতিবার ঠিক ওই কাঠামো ও ভাষাতেই নিখুঁত পত্র তৈরি করে দেবে।
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingTpl(createBlankLetterTemplate(db.officer))}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-4 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    <span>নতুন টেমপ্লেট তৈরি করুন</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOcrMode('letter');
                      setActiveTab('ocr');
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 px-4 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <ScanText className="h-4 w-4 text-sky-700" />
                    <span>পুরনো পত্র স্ক্যান করে টেমপ্লেট বানান</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: HIGH-ACCURACY BANGLA+ENGLISH OCR */}
      {activeTab === 'ocr' && (
        <div className="space-y-4" onPaste={handlePasteOcrImage}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Upload & Settings */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5">
              <div>
                <div className="text-xs font-bold text-slate-800 mb-1.5">
                  ১। নথির ধরন নির্বাচন করুন
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { key: 'auto', label: 'স্বয়ংক্রিয় (Auto)' },
                      { key: 'challan', label: 'ট্রেজারি চালান' },
                      { key: 'letter', label: 'সরকারি পত্র / আদেশ' },
                      { key: 'table', label: 'ছক / রেজিস্টার টেবিল' },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.key}
                      type="button"
                      onClick={() => setOcrMode(m.key)}
                      className={`rounded-xl border px-3 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        ocrMode === m.key
                          ? 'bg-[#E2136E] text-white border-[#E2136E]'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-rose-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-slate-600 block">নির্ভুলতা মোড</span>
                  <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 mt-1">
                    <button
                      type="button"
                      onClick={() => setOcrPrecision('fast')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        ocrPrecision === 'fast'
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      দ্রুত (Fast)
                    </button>
                    <button
                      type="button"
                      onClick={() => setOcrPrecision('high')}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                        ocrPrecision === 'high'
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-600'
                      }`}
                    >
                      হাই-প্রিসিশন (ঝাপসা/হাতে লেখা)
                    </button>
                  </div>
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer mt-3">
                  <input
                    type="checkbox"
                    checked={enhanceScanContrast}
                    onChange={(e) => setEnhanceScanContrast(e.target.checked)}
                    className="accent-[#E2136E]"
                  />
                  <span>স্বচ্ছতা ও কনট্রাস্ট বাড়ান</span>
                </label>
              </div>

              {/* Dropzone / Camera / File */}
              <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-4 text-center space-y-2.5">
                <ImagePlus className="h-8 w-8 text-[#E2136E] mx-auto" />
                <div className="text-xs font-bold text-slate-800">
                  ছবি / স্ক্যান আপলোড করুন বা Ctrl+V দিয়ে পেস্ট করুন (সর্বোচ্চ ৬ পাতা)
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <label className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3 py-2 text-xs font-bold text-white cursor-pointer">
                    <Upload className="h-3.5 w-3.5" />
                    <span>গ্যালারি / ফাইল</span>
                    <input
                      ref={ocrFileInputRef}
                      type="file"
                      accept="image/*,application/pdf"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files) void handleFilesSelected(e.target.files);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => setInAppCamOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 hover:bg-rose-100 px-3 py-2 text-xs font-bold text-[#E2136E] cursor-pointer"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>ক্যামেরা দিয়ে তুলুন</span>
                  </button>
                  <input
                    ref={ocrNativeCamInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) void handleFilesSelected(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </div>
              </div>

              {ocrImages.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span>সংযুক্ত পাতা ({toBnDigits(ocrImages.length)})</span>
                    <button
                      type="button"
                      onClick={() => setOcrImages([])}
                      className="text-rose-600 text-[11px] cursor-pointer"
                    >
                      সব সরান
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {ocrImages.map((img, i) => (
                      <div
                        key={img.id}
                        className="relative rounded-xl border border-slate-200 bg-white overflow-hidden aspect-[3/4]"
                      >
                        {img.mimeType.startsWith('image/') ? (
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="h-full w-full flex flex-col items-center justify-center p-2 text-center text-[10px] font-bold text-slate-600">
                            <FileText className="h-6 w-6 mb-1 text-rose-600" />
                            <span className="truncate w-full">{img.name}</span>
                          </div>
                        )}
                        <span className="absolute top-1 left-1 rounded bg-black/65 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {toBnDigits(i + 1)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOcrImages((prev) => prev.filter((x) => x.id !== img.id))
                          }
                          className="absolute top-1 right-1 h-5 w-5 rounded-full bg-rose-600 text-white flex items-center justify-center cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={isRunningOcr || ocrImages.length === 0}
                onClick={() => void handleExecuteOcr(ocrMode === 'letter')}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] disabled:opacity-50 px-4 py-2.5 text-sm font-bold text-white shadow-sm cursor-pointer"
              >
                {isRunningOcr ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <ScanText className="h-4 w-4" />
                )}
                <span>
                  {isRunningOcr
                    ? 'হাই-অ্যাকুরেসি OCR চলছে...'
                    : 'বাংলা + ইংরেজি OCR শুরু করুন'}
                </span>
              </button>
            </div>

            {/* OCR Results Panel */}
            <div className="lg:col-span-7 space-y-4">
              {ocrResult ? (
                <>
                  {/* Confidence & Detected Type */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-xs">
                    <div className="flex items-center gap-2 font-bold text-emerald-950">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                      <span>
                        শনাক্তকৃত ধরন:{' '}
                        {ocrResult.detectedType === 'challan'
                          ? 'ট্রেজারি চালান'
                          : ocrResult.detectedType === 'letter'
                            ? 'সরকারি পত্র / আদেশ'
                            : ocrResult.detectedType === 'table'
                              ? 'ছক / রেজিস্টার টেবিল'
                              : 'সাধারণ নথি'}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-800">
                      {ocrResult.confidenceNote}
                    </span>
                  </div>

                  {/* Structured Challan Box */}
                  {(ocrMode === 'challan' || ocrResult.detectedType === 'challan') &&
                    ocrResult.challan && (
                      <div className="rounded-2xl border border-amber-300 bg-amber-50/60 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h3 className="text-xs sm:text-sm font-bold text-amber-950">
                            উদ্ধারকৃত চালান তথ্য (যাচাই করে রেজিস্টারে সেভ করুন)
                          </h3>
                          <button
                            type="button"
                            onClick={handleSaveOcrChallan}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                          >
                            <Save className="h-3.5 w-3.5" />
                            <span>চালান সেভ করুন</span>
                          </button>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              চালান নং
                            </label>
                            <input
                              type="text"
                              value={challanDraft.challanNo}
                              onChange={(e) =>
                                setChallanDraft((p) => ({ ...p, challanNo: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              তারিখ
                            </label>
                            <input
                              type="date"
                              value={challanDraft.challanDate}
                              onChange={(e) =>
                                setChallanDraft((p) => ({ ...p, challanDate: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              চালানের ধরন
                            </label>
                            <select
                              value={challanDraft.challanType}
                              onChange={(e) =>
                                setChallanDraft((p) => ({
                                  ...p,
                                  challanType:
                                    e.target.value === 'আয়কর চালান'
                                      ? 'আয়কর চালান'
                                      : 'মূল চালান',
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                            >
                              <option value="মূল চালান">মূল চালান</option>
                              <option value="আয়কর চালান">আয়কর চালান</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              খাত
                            </label>
                            <select
                              value={challanDraft.category}
                              onChange={(e) =>
                                setChallanDraft((p) => ({
                                  ...p,
                                  category: e.target.value as AllocationCategory,
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 font-bold"
                            >
                              {CATEGORIES.map((c) => (
                                <option key={c.id} value={c.category}>
                                  {c.category}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              জমাকারী / ডিলার
                            </label>
                            <input
                              type="text"
                              value={challanDraft.dealerName}
                              onChange={(e) =>
                                setChallanDraft((p) => ({ ...p, dealerName: e.target.value }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-600">
                              টাকা (অঙ্কে)
                            </label>
                            <input
                              type="number"
                              value={challanDraft.depositedAmount}
                              onChange={(e) =>
                                setChallanDraft((p) => ({
                                  ...p,
                                  depositedAmount: e.target.value,
                                }))
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-bold"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                  {/* Letter Actions Box */}
                  {(ocrMode === 'letter' ||
                    ocrResult.detectedType === 'letter' ||
                    Boolean(ocrResult.letter?.subject || ocrResult.suggestedTemplate)) && (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-rose-950">
                          পত্র / আদেশ কাঠামো শনাক্ত হয়েছে
                        </div>
                        <p className="text-[11px] text-rose-800">
                          এটিকে সরাসরি টেমপ্লেট হিসেবে সেভ করুন অথবা এর ভিত্তিতে নতুন পত্র তৈরি করুন।
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={handleSaveOcrAsTemplate}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#E2136E] hover:bg-[#B80D58] px-3 py-1.5 text-xs font-bold text-white cursor-pointer"
                        >
                          <BookMarked className="h-3.5 w-3.5" />
                          <span>টেমপ্লেট হিসেবে সেভ করুন</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleReplyFromOcrLetter}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white hover:bg-rose-100 px-3 py-1.5 text-xs font-bold text-[#E2136E] cursor-pointer"
                        >
                          <Wand2 className="h-3.5 w-3.5" />
                          <span>এই পত্রে নতুন/উত্তর পত্র লিখুন</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Extracted Tables */}
                  {ocrResult.tables && ocrResult.tables.length > 0 && (
                    <div className="space-y-3">
                      {ocrResult.tables.map((tbl, idx) => (
                        <div
                          key={idx}
                          className="rounded-2xl border border-slate-200 bg-white p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                              <Layers className="h-3.5 w-3.5 text-indigo-600" />
                              {tbl.title || `ছক ${toBnDigits(idx + 1)}`}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleExportOcrTableXlsx(tbl)}
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5" />
                              <span>Excel ডাউনলোড</span>
                            </button>
                          </div>
                          <div className="overflow-x-auto">
                            <table className="w-full border-collapse text-xs">
                              <thead>
                                <tr className="bg-slate-100">
                                  {tbl.headers.map((h, hi) => (
                                    <th
                                      key={hi}
                                      className="border border-slate-300 px-2 py-1 text-left font-bold"
                                    >
                                      {h}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {tbl.rows.map((row, ri) => (
                                  <tr key={ri} className="hover:bg-slate-50">
                                    {row.map((cell, ci) => (
                                      <td
                                        key={ci}
                                        className="border border-slate-200 px-2 py-1"
                                      >
                                        {cell}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Full Editable Extracted Text */}
                  <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-slate-800">
                        সম্পূর্ণ উদ্ধৃত টেক্সট (বাংলা + ইংরেজি)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await navigator.clipboard.writeText(ocrTextDraft);
                            setCopiedOcr(true);
                            window.setTimeout(() => setCopiedOcr(false), 1800);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 cursor-pointer"
                        >
                          {copiedOcr ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span>{copiedOcr ? 'কপি হয়েছে' : 'কপি'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleReplyFromOcrLetter}
                          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 hover:bg-slate-800 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                        >
                          <RefreshCw className="h-3 w-3" />
                          <span>পত্র লেখায় পাঠান</span>
                        </button>
                      </div>
                    </div>
                    <textarea
                      rows={12}
                      value={ocrTextDraft}
                      onChange={(e) => setOcrTextDraft(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 p-3 text-xs sm:text-sm leading-relaxed outline-none focus:border-[#E2136E]"
                    />
                  </div>
                </>
              ) : (
                <div className="h-full min-h-[320px] rounded-2xl border border-dashed border-slate-300 bg-slate-50/50 flex flex-col items-center justify-center p-6 text-center space-y-2">
                  <ScanText className="h-10 w-10 text-rose-400" />
                  <div className="text-sm font-bold text-slate-800">
                    ট্রেজারি চালান, সরকারি চিঠি বা রেজিস্টার পাতার ছবি দিন
                  </div>
                  <p className="text-xs text-slate-500 max-w-md">
                    বাংলা যুক্তাক্ষর, সংখ্যা, ছক/টেবিল, চালান নম্বর ও টাকা নিখুঁতভাবে বের করে সরাসরি চালান এন্ট্রি, Excel ডাউনলোড বা পত্রের টেমপ্লেট হিসেবে সেভ করা যাবে।
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      <InAppCameraModal
        open={inAppCamOpen}
        title="OCR ডকুমেন্ট ক্যামেরা"
        subtitle="চালান, চিঠি বা রেজিস্টার পাতার ছবি তুলুন"
        maxPages={6}
        onClose={() => setInAppCamOpen(false)}
        onConfirmFiles={(files) => {
          void handleFilesSelected(files);
        }}
        onFallbackNativeCamera={() => ocrNativeCamInputRef.current?.click()}
        onFallbackGallery={() => ocrFileInputRef.current?.click()}
      />
    </div>
  );
};
