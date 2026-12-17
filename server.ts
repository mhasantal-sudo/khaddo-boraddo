import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { generateChallanPngIcon } from './server/pngIcon.ts';
import {
  DEFAULT_ANDROID_CONFIG,
  generateActivityMainXml,
  generateAdaptiveForegroundXml,
  generateAdaptiveIconXml,
  generateAndroidManifestXml,
  generateAppBuildGradleKts,
  generateColorsXml,
  generateFilePathsXml,
  generateGitHubActionsWorkflow,
  generateGradleProperties,
  generateGradleWrapperProperties,
  generateMainActivityKt,
  generateProjectReadme,
  generateRootBuildGradleKts,
  generateSettingsGradleKts,
  generateStringsXml,
  generateThemesXml,
  validateAndroidConfig,
  type AndroidAppConfig,
} from './src/shared/androidConfig.ts';
import {
  ENTRY_ANDROID_CONFIG,
  ENTRY_TARGET_URL,
  generateEntryGitHubActionsWorkflow,
  generateEntryMainActivityKt,
  generateEntryProjectReadme,
} from './src/entry-app/entryAndroidConfig.ts';
import {
  isDoPending,
  normalizeExternalDoList,
} from './src/shared/externalDoSync.ts';
import {
  pushFilesToGitHub,
  type GitHubFileEntry,
} from './src/shared/githubPush.ts';
import type { DeliveryOrder } from './src/types/grain.ts';
import {
  generateLetterFromTemplate,
  processVoiceCommand,
  runAccountsBillVoucherOcr,
  runAllocationLetterOcr,
  runDcProjectLetterOcr,
  runDocumentOcr,
  runUniversalSmartAllocationOcr,
  transcribeAudioBase64,
} from './server/geminiAi.ts';
import {
  authenticateAdminViaGoogleToken,
  changeAdminPasscode,
  checkLoginRateLimit,
  clearLoginFailures,
  createEntryUser,
  createPendingSubmission,
  deleteEntryUser,
  deleteSubmissionByActor,
  getCollabServerStatus,
  getMasterReferenceBundle,
  listEntryUsers,
  listSubmissionsForAuthUser,
  loginEntryUser,
  processSubmissionRowAction,
  recordLoginFailure,
  resolveAuthUserFromToken,
  resubmitReturnedSubmission,
  reviewSubmissionsByAdmin,
  saveMasterReferenceBundle,
  setupOrLoginAdminWithPasscode,
  updateEntryUser,
} from './server/collabStore.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const distDir = path.join(__dirname, 'dist');
const hasProdDist = fs.existsSync(path.join(distDir, 'index.html'));
const isCloudRunLive = Boolean(
  process.env.K_SERVICE && !process.env.K_SERVICE.startsWith('ais-dev-')
);
const isNpmStart = process.env.npm_lifecycle_event === 'start';
const isProduction =
  process.env.NODE_ENV === 'production' ||
  isCloudRunLive ||
  isNpmStart ||
  (hasProdDist && process.env.NODE_ENV !== 'development');

function resolveWritableDataFile(fileName: string): string {
  const primary = path.join(__dirname, 'data', fileName);
  try {
    const dir = path.dirname(primary);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.accessSync(dir, fs.constants.W_OK);
    return primary;
  } catch {
    const tmpDir = path.join(os.tmpdir(), 'khaddo-boraddo-data');
    try {
      if (!fs.existsSync(tmpDir)) {
        fs.mkdirSync(tmpDir, { recursive: true });
      }
    } catch {
      // ignore
    }
    return path.join(tmpDir, fileName);
  }
}

const EXTERNAL_DO_DATA_FILE = resolveWritableDataFile('external-dos.json');

function loadServerExternalDos(): DeliveryOrder[] {
  try {
    if (!fs.existsSync(EXTERNAL_DO_DATA_FILE)) return [];
    const raw = fs.readFileSync(EXTERNAL_DO_DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DeliveryOrder[]) : [];
  } catch {
    return [];
  }
}

function saveServerExternalDos(list: DeliveryOrder[]): void {
  try {
    const dir = path.dirname(EXTERNAL_DO_DATA_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(EXTERNAL_DO_DATA_FILE, JSON.stringify(list, null, 2), 'utf-8');
  } catch {
    // Ignore disk write failure on read-only fs
  }
}

function addDirectoryToZip(zip: JSZip, sourceDir: string, zipPrefix: string) {
  if (!fs.existsSync(sourceDir)) return;
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'aistudio' || entry.name === '.git' || entry.name === 'node_modules') {
      continue;
    }
    const fullPath = path.join(sourceDir, entry.name);
    const targetPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      addDirectoryToZip(zip, fullPath, targetPath);
    } else if (entry.isFile()) {
      zip.file(targetPath, fs.readFileSync(fullPath));
    }
  }
}

function addCleanSourceDirToZip(zip: JSZip, sourceDir: string, zipPrefix: string) {
  if (!fs.existsSync(sourceDir)) return;
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const fullPath = path.join(sourceDir, entry.name);
    const targetPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
    if (
      targetPath === 'public/assets/aistudio' ||
      targetPath.endsWith('/public/assets/aistudio')
    ) {
      continue;
    }
    if (entry.isDirectory()) {
      addCleanSourceDirToZip(zip, fullPath, targetPath);
    } else if (entry.isFile()) {
      zip.file(targetPath, fs.readFileSync(fullPath));
    }
  }
}

function packageWebSourceIntoZip(zip: JSZip, baseDir: string, prefix = '') {
  const joinZip = (p: string) => (prefix ? `${prefix}/${p}` : p);
  addCleanSourceDirToZip(zip, path.join(baseDir, 'src'), joinZip('src'));
  addCleanSourceDirToZip(zip, path.join(baseDir, 'server'), joinZip('server'));
  addCleanSourceDirToZip(zip, path.join(baseDir, 'public'), joinZip('public'));

  const rootFiles = [
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
    'index.html',
    'entry.html',
    'server.ts',
    'metadata.json',
    'firebase-applet-config.json',
    'firestore.rules',
    'firebase-blueprint.json',
    'README.md',
    'bun.lock',
    'package-lock.json',
    '.env.example',
    '.gitignore',
  ];
  for (const fileName of rootFiles) {
    const filePath = path.join(baseDir, fileName);
    if (fs.existsSync(filePath)) {
      zip.file(joinZip(fileName), fs.readFileSync(filePath));
    }
  }
}

function packageAndroidProjectIntoZip(
  zip: JSZip,
  prefix: string,
  config: AndroidAppConfig,
  distDir: string,
  hasDist: boolean,
  webSeed?: unknown
) {
  const joinZip = (p: string) => (prefix ? `${prefix}/${p}` : p);
  const pkgPath = config.packageName.replace(/\./g, '/');

  zip.file(joinZip('README.md'), generateProjectReadme(config));
  zip.file(joinZip('settings.gradle.kts'), generateSettingsGradleKts(config));
  zip.file(joinZip('build.gradle.kts'), generateRootBuildGradleKts());
  zip.file(joinZip('gradle.properties'), generateGradleProperties());
  zip.file(
    joinZip('gradle/wrapper/gradle-wrapper.properties'),
    generateGradleWrapperProperties()
  );
  zip.file(joinZip('.github/workflows/build-apk.yml'), generateGitHubActionsWorkflow(config));

  zip.file(joinZip('app/build.gradle.kts'), generateAppBuildGradleKts(config));
  zip.file(joinZip('app/proguard-rules.pro'), '# Custom ProGuard rules\n');
  zip.file(joinZip('app/src/main/AndroidManifest.xml'), generateAndroidManifestXml(config));
  zip.file(
    joinZip(`app/src/main/java/${pkgPath}/MainActivity.kt`),
    generateMainActivityKt(config)
  );

  if (hasDist) {
    addDirectoryToZip(zip, distDir, joinZip('app/src/main/assets'));
  }
  if (webSeed && typeof webSeed === 'object') {
    zip.file(joinZip('app/src/main/assets/web-seed.json'), JSON.stringify(webSeed));
  }

  zip.file(joinZip('app/src/main/res/layout/activity_main.xml'), generateActivityMainXml());
  zip.file(joinZip('app/src/main/res/values/strings.xml'), generateStringsXml(config));
  zip.file(joinZip('app/src/main/res/values/colors.xml'), generateColorsXml(config));
  zip.file(joinZip('app/src/main/res/values/themes.xml'), generateThemesXml());
  zip.file(joinZip('app/src/main/res/xml/file_paths.xml'), generateFilePathsXml());

  zip.file(joinZip('app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml'), generateAdaptiveIconXml());
  zip.file(
    joinZip('app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml'),
    generateAdaptiveIconXml()
  );
  zip.file(
    joinZip('app/src/main/res/drawable/ic_launcher_foreground.xml'),
    generateAdaptiveForegroundXml(config)
  );

  const densities: Array<{ folder: string; size: number }> = [
    { folder: 'mipmap-mdpi', size: 48 },
    { folder: 'mipmap-hdpi', size: 72 },
    { folder: 'mipmap-xhdpi', size: 96 },
    { folder: 'mipmap-xxhdpi', size: 144 },
    { folder: 'mipmap-xxxhdpi', size: 192 },
  ];

  for (const d of densities) {
    const squarePng = generateChallanPngIcon({
      size: d.size,
      primaryColor: config.primaryColor,
      secondaryColor: config.secondaryColor,
      roundedBackground: true,
    });
    const roundPng = generateChallanPngIcon({
      size: d.size,
      primaryColor: config.primaryColor,
      secondaryColor: config.secondaryColor,
      maskable: true,
    });
    zip.file(joinZip(`app/src/main/res/${d.folder}/ic_launcher.png`), squarePng);
    zip.file(joinZip(`app/src/main/res/${d.folder}/ic_launcher_round.png`), roundPng);
  }
}

function packageEntryAndroidProjectIntoZip(
  zip: JSZip,
  prefix: string,
  config: AndroidAppConfig,
  distDir: string,
  hasDist: boolean
) {
  packageAndroidProjectIntoZip(zip, prefix, config, distDir, hasDist);
  const joinZip = (p: string) => (prefix ? `${prefix}/${p}` : p);
  const pkgPath = config.packageName.replace(/\./g, '/');
  zip.file(joinZip('README.md'), generateEntryProjectReadme(config));
  zip.file(
    joinZip('.github/workflows/build-apk.yml'),
    generateEntryGitHubActionsWorkflow(config)
  );
  zip.file(
    joinZip(`app/src/main/java/${pkgPath}/MainActivity.kt`),
    generateEntryMainActivityKt(config)
  );
}

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  app.use(express.json({ limit: '35mb' }));
  app.use(express.urlencoded({ extended: true, limit: '35mb' }));

  app.get(['/health', '/healthz', '/_ah/health'], (_req, res) => {
    res.status(200).json({ ok: true, status: 'healthy' });
  });

  // CORS & routes for Gemini AI endpoints (OCR, Letter Templates/Drafting, Voice Commands)
  app.use('/api/ai', express.text({ limit: '35mb', type: 'text/plain' }), (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (typeof req.body === 'string' && req.body.trim().startsWith('{')) {
      try {
        req.body = JSON.parse(req.body);
      } catch {
        // leave as string
      }
    }
    next();
  });

  const sendAiRouteError = (
    res: express.Response,
    err: unknown,
    fallbackMsg: string
  ) => {
    const rawStatus =
      typeof err === 'object' && err !== null && 'statusCode' in err
        ? Number((err as { statusCode?: number }).statusCode) || 500
        : 500;
    // Map 502/503/504 to HTTP 422 so AI Studio Cloud Run nginx does not intercept
    // upstream gateway status codes and replace our JSON body with Starting Server HTML.
    const safeStatus =
      rawStatus === 502 || rawStatus === 503 || rawStatus === 504 ? 422 : rawStatus;
    res.status(safeStatus).json({
      ok: false,
      upstreamStatus: rawStatus,
      error: err instanceof Error ? err.message : fallbackMsg,
    });
  };

  app.post('/api/ai/ocr', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        images?: Array<{ base64?: string; mimeType?: string }>;
        mode?: 'auto' | 'challan' | 'letter' | 'table';
        precision?: 'fast' | 'high';
        extractTemplate?: boolean;
      };
      const images = Array.isArray(body.images)
        ? body.images
            .filter((img) => typeof img?.base64 === 'string' && img.base64.trim().length > 0)
            .map((img) => ({
              base64: String(img.base64),
              mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
            }))
        : [];
      if (images.length === 0) {
        res.status(400).json({ ok: false, error: 'OCR করার জন্য ছবি বা স্ক্যান আপলোড করুন।' });
        return;
      }
      const result = await runDocumentOcr({
        images,
        mode: body.mode || 'auto',
        precision: body.precision === 'high' ? 'high' : 'fast',
        extractTemplate: Boolean(body.extractTemplate),
      });
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'OCR প্রসেসিং ব্যর্থ হয়েছে।');
    }
  });

  app.post('/api/ai/ocr-dc-projects', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        images?: Array<{ base64?: string; mimeType?: string }>;
        category?: string;
        unionsList?: string[];
        precision?: 'fast' | 'high';
      };
      const images = Array.isArray(body.images)
        ? body.images
            .filter((img) => typeof img?.base64 === 'string' && img.base64.trim().length > 0)
            .map((img) => ({
              base64: String(img.base64),
              mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
            }))
        : [];
      if (images.length === 0) {
        res.status(400).json({ ok: false, error: 'স্ক্যান করার জন্য অন্তত একটি ছবি বা PDF দিন।' });
        return;
      }
      const result = await runDcProjectLetterOcr({
        images,
        category: body.category,
        unionsList: Array.isArray(body.unionsList) ? body.unionsList : [],
        precision: body.precision === 'high' ? 'high' : 'fast',
      });
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'ডিসি প্রকল্প পত্র স্ক্যান করা যায়নি।');
    }
  });

  app.post('/api/ai/ocr-accounts-bill', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        images?: Array<{ base64?: string; mimeType?: string }>;
        sectorCode?: string;
        sectorName?: string;
        officeName?: string;
        precision?: 'fast' | 'high';
      };
      const images = Array.isArray(body.images)
        ? body.images
            .filter((img) => typeof img?.base64 === 'string' && img.base64.trim().length > 0)
            .map((img) => ({
              base64: String(img.base64),
              mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
            }))
        : [];
      if (images.length === 0) {
        res.status(400).json({ ok: false, error: 'স্ক্যান করার জন্য বিল বা ভাউচারের ছবি বা PDF দিন।' });
        return;
      }
      const result = await runAccountsBillVoucherOcr({
        images,
        sectorCode: body.sectorCode,
        sectorName: body.sectorName,
        officeName: body.officeName,
        precision: body.precision === 'high' ? 'high' : 'fast',
      });
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'বিল বা ভাউচার স্ক্যান করা যায়নি।');
    }
  });

  app.post('/api/ai/ocr-allocation', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        images?: Array<{ base64?: string; mimeType?: string }>;
        stage?: 'ministry' | 'dc' | 'uno' | 'ucf';
        category?: string;
        officePlaceHint?: string;
        availableCategories?: string[];
        unionsList?: string[];
        recipientsList?: Array<{
          name: string;
          unionName?: string;
          salesCenter?: string;
        }>;
        precision?: 'fast' | 'high';
      };
      const images = Array.isArray(body.images)
        ? body.images
            .filter((img) => typeof img?.base64 === 'string' && img.base64.trim().length > 0)
            .map((img) => ({
              base64: String(img.base64),
              mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
            }))
        : [];
      if (images.length === 0) {
        res.status(400).json({ ok: false, error: 'স্ক্যান করার জন্য অন্তত একটি ছবি বা PDF দিন।' });
        return;
      }
      const stage =
        body.stage === 'dc' || body.stage === 'uno' || body.stage === 'ucf'
          ? body.stage
          : 'ministry';
      const result = await runAllocationLetterOcr({
        images,
        stage,
        category: body.category,
        officePlaceHint: body.officePlaceHint,
        availableCategories: Array.isArray(body.availableCategories) ? body.availableCategories : [],
        unionsList: Array.isArray(body.unionsList) ? body.unionsList : [],
        recipientsList: Array.isArray(body.recipientsList) ? body.recipientsList : [],
        precision: body.precision === 'high' ? 'high' : 'fast',
      });
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'বরাদ্দপত্র স্ক্যান করা যায়নি।');
    }
  });

  app.post('/api/ai/smart-scan', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        images?: Array<{ base64?: string; mimeType?: string }>;
        allowedBranches?: Array<'upazila' | 'lsd' | 'accounts'>;
        allowedPermissions?: string[];
        availableCategories?: string[];
        unionsList?: string[];
        officePlaceHint?: string;
        accountsSectors?: Array<{ code: string; name: string }>;
        recipientsList?: Array<{ name: string; unionName?: string; salesCenter?: string }>;
        precision?: 'fast' | 'high';
      };
      const images = Array.isArray(body.images)
        ? body.images
            .filter((img) => typeof img?.base64 === 'string' && img.base64.trim().length > 0)
            .map((img) => ({
              base64: String(img.base64),
              mimeType: typeof img.mimeType === 'string' && img.mimeType ? img.mimeType : 'image/jpeg',
            }))
        : [];
      if (images.length === 0) {
        res.status(400).json({ ok: false, error: 'স্ক্যান করার জন্য অন্তত একটি ছবি বা PDF দিন।' });
        return;
      }
      const result = await runUniversalSmartAllocationOcr({
        images,
        allowedBranches: Array.isArray(body.allowedBranches) ? body.allowedBranches : undefined,
        allowedPermissions: Array.isArray(body.allowedPermissions) ? body.allowedPermissions : undefined,
        availableCategories: Array.isArray(body.availableCategories) ? body.availableCategories : [],
        unionsList: Array.isArray(body.unionsList) ? body.unionsList : [],
        officePlaceHint: body.officePlaceHint,
        accountsSectors: Array.isArray(body.accountsSectors) ? body.accountsSectors : [],
        recipientsList: Array.isArray(body.recipientsList) ? body.recipientsList : [],
        precision: body.precision === 'high' ? 'high' : 'fast',
      });
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'স্মার্ট ডকুমেন্ট স্ক্যান করা যায়নি।');
    }
  });

  app.post('/api/ai/generate-letter', async (req, res) => {
    try {
      const body = (req.body || {}) as Parameters<typeof generateLetterFromTemplate>[0];
      if (!body || !body.template) {
        res.status(400).json({ ok: false, error: 'পত্রের টেমপ্লেট পাওয়া যায়নি।' });
        return;
      }
      const result = await generateLetterFromTemplate(body);
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'পত্র তৈরি ব্যর্থ হয়েছে।');
    }
  });

  app.post('/api/ai/transcribe', async (req, res) => {
    try {
      const body = (req.body || {}) as { audioBase64?: string; mimeType?: string };
      if (!body.audioBase64) {
        res.status(400).json({ ok: false, error: 'অডিও ডেটা পাওয়া যায়নি।' });
        return;
      }
      const transcript = await transcribeAudioBase64(
        body.audioBase64,
        body.mimeType || 'audio/webm'
      );
      res.json({ ok: true, result: { transcript } });
    } catch (err) {
      sendAiRouteError(res, err, 'ভয়েস ট্রান্সক্রাইব ব্যর্থ হয়েছে।');
    }
  });

  app.post('/api/ai/voice-command', async (req, res) => {
    try {
      const body = (req.body || {}) as Parameters<typeof processVoiceCommand>[0];
      if (!body.transcript && !body.audioBase64) {
        res.status(400).json({ ok: false, error: 'ভয়েস কমান্ড বা টেক্সট দিন।' });
        return;
      }
      const result = await processVoiceCommand(body);
      res.json({ ok: true, result });
    } catch (err) {
      sendAiRouteError(res, err, 'ভয়েস কমান্ড প্রসেস করা যায়নি।');
    }
  });

  app.use('/api/external-dos', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/external-dos', (_req, res) => {
    const list = loadServerExternalDos();
    const pending = list.filter((d) => isDoPending(d));
    const distributed = list.filter((d) => !isDoPending(d));
    res.json({
      ok: true,
      pending,
      distributed,
      deliveryOrders: list,
    });
  });

  app.post('/api/external-dos', (req, res) => {
    const normalized = normalizeExternalDoList(req.body);
    if (normalized.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'সঠিক ডিও তথ্য পাওয়া যায়নি (doNumber আবশ্যক)।',
      });
      return;
    }

    const existing = loadServerExternalDos();
    const byKey = new Map<string, DeliveryOrder>();
    for (const d of existing) {
      const k = d.externalId || `${d.doNumber}::${d.product}`;
      byKey.set(k, d);
    }

    let added = 0;
    let updated = 0;
    const nowIso = new Date().toISOString();

    for (const item of normalized) {
      const key = item.externalId || `${item.doNumber}::${item.product}`;
      const match =
        byKey.get(key) ||
        existing.find(
          (d) =>
            d.doNumber.trim().toLowerCase() === item.doNumber.trim().toLowerCase() &&
            d.product === item.product
        );

      if (match) {
        const keepDistributed = !isDoPending(match) || item.status === 'distributed';
        const next: DeliveryOrder = {
          ...match,
          externalId: item.externalId,
          category: item.category || match.category,
          totalBags: item.totalBags || match.totalBags,
          totalMt: item.totalMt || match.totalMt,
          recipient: item.recipient || match.recipient,
          date: item.date || match.date,
          source: 'external_app',
          status: keepDistributed ? 'distributed' : 'pending',
        };
        byKey.set(match.externalId || `${match.doNumber}::${match.product}`, next);
        updated += 1;
      } else {
        const created: DeliveryOrder = {
          id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          externalId: item.externalId,
          doNumber: item.doNumber,
          product: item.product,
          category: item.category,
          totalBags: item.totalBags,
          totalMt: item.totalMt,
          deliveredBags: item.deliveredBags,
          deliveredMt: item.deliveredMt,
          recipient: item.recipient,
          date: item.date,
          source: 'external_app',
          status: item.status,
          createdAt: nowIso,
        };
        byKey.set(key, created);
        added += 1;
      }
    }

    const merged = Array.from(byKey.values());
    saveServerExternalDos(merged);
    res.json({ ok: true, added, updated, total: merged.length });
  });

  app.post('/api/external-dos/mark-distributed', (req, res) => {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      res.json({ ok: true, updated: 0 });
      return;
    }

    const existing = loadServerExternalDos();
    let updated = 0;
    const nowIso = new Date().toISOString();

    const nextList = existing.map((d) => {
      const hit = items.find(
        (m: { externalId?: string; id?: string; doNumber?: string; product?: string }) =>
          (m.externalId && d.externalId && m.externalId === d.externalId) ||
          (m.id && d.id === m.id) ||
          (m.doNumber &&
            d.doNumber.trim().toLowerCase() === String(m.doNumber).trim().toLowerCase() &&
            (!m.product || m.product === d.product))
      );
      if (!hit) return d;
      updated += 1;
      return {
        ...d,
        deliveredBags: Number(hit.deliveredBags ?? d.totalBags),
        deliveredMt: Number(hit.deliveredMt ?? d.totalMt),
        status: 'distributed' as const,
        distributedAt: hit.distributedAt || nowIso,
        distributedFrom: Array.isArray(hit.distributedFrom)
          ? hit.distributedFrom
          : d.distributedFrom,
      };
    });

    if (updated > 0) {
      saveServerExternalDos(nextList);
    }
    res.json({ ok: true, updated });
  });

  app.post('/api/external-sync/pull', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const apiSecret = String(req.body?.apiSecret || '').trim();
    const serverStored = loadServerExternalDos();

    if (!rawUrl) {
      res.json({
        ok: true,
        deliveryOrders: serverStored,
        externalCount: 0,
        webhookCount: serverStored.length,
      });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      res.status(400).json({ ok: false, error: 'সঠিক https:// বা http:// ওয়েব অ্যাপ লিংক দিন।' });
      return;
    }

    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (apiSecret) {
        headers['X-API-Key'] = apiSecret;
        headers['Authorization'] = `Bearer ${apiSecret}`;
      }

      const upstream = await fetch(parsedUrl.toString(), {
        method: 'GET',
        headers,
        redirect: 'follow',
      });

      if (!upstream.ok) {
        res.status(502).json({
          ok: false,
          error: `অন্য ওয়েব অ্যাপ থেকে রেসপন্স পাওয়া যায়নি (HTTP ${upstream.status})।`,
        });
        return;
      }

      const text = await upstream.text();
      let jsonBody: unknown;
      try {
        jsonBody = JSON.parse(text);
      } catch {
        res.status(502).json({
          ok: false,
          error: 'অন্য ওয়েব অ্যাপ থেকে সঠিক JSON ডেটা আসেনি।',
        });
        return;
      }

      const externalNormalized = normalizeExternalDoList(jsonBody);
      const nowIso = new Date().toISOString();

      const externalAsOrders: DeliveryOrder[] = externalNormalized.map((item) => ({
        id: `ext-${item.externalId}`,
        externalId: item.externalId,
        doNumber: item.doNumber,
        product: item.product,
        category: item.category,
        totalBags: item.totalBags,
        totalMt: item.totalMt,
        deliveredBags: item.deliveredBags,
        deliveredMt: item.deliveredMt,
        recipient: item.recipient,
        date: item.date,
        source: 'external_app',
        status: item.status,
        createdAt: nowIso,
      }));

      res.json({
        ok: true,
        deliveryOrders: [...externalAsOrders, ...serverStored],
        externalCount: externalAsOrders.length,
        webhookCount: serverStored.length,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'সংযোগ ব্যর্থ হয়েছে।';
      res.status(502).json({
        ok: false,
        error: `অন্য ওয়েব অ্যাপের সাথে সংযোগ করা যায়নি: ${msg}`,
      });
    }
  });

  app.post('/api/external-sync/push-status', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const apiSecret = String(req.body?.apiSecret || '').trim();
    const distributedDos = Array.isArray(req.body?.distributedDos) ? req.body.distributedDos : [];

    if (!rawUrl || distributedDos.length === 0) {
      res.json({ ok: true, skipped: true });
      return;
    }

    try {
      const parsedUrl = new URL(rawUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        res.status(400).json({ ok: false, error: 'Invalid URL protocol' });
        return;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (apiSecret) {
        headers['X-API-Key'] = apiSecret;
        headers['Authorization'] = `Bearer ${apiSecret}`;
      }

      const upstream = await fetch(parsedUrl.toString(), {
        method: 'POST',
        headers,
        body: JSON.stringify({
          action: 'mark_distributed',
          distributedDos,
        }),
        redirect: 'follow',
      });

      res.json({ ok: upstream.ok, status: upstream.status });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Push status failed',
      });
    }
  });

  app.post('/api/gas-proxy', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    const action = String(req.body?.action || 'getAppData').trim();
    const payload =
      req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : {};

    if (!rawUrl) {
      res.json({ ok: false, code: 'API_ERROR', error: 'অ্যাপস স্ক্রিপ্ট URL দেওয়া হয়নি।' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
      if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
        throw new Error('Invalid protocol');
      }
    } catch {
      res.json({ ok: false, code: 'API_ERROR', error: 'সঠিক https:// অ্যাপস স্ক্রিপ্ট URL দিন।' });
      return;
    }

    try {
      let upstream: Response;
      if (action === 'getAppData') {
        parsedUrl.searchParams.set('api', '1');
        parsedUrl.searchParams.set('action', 'getAppData');
        if (payload.fy) {
          parsedUrl.searchParams.set('fy', String(payload.fy));
        }
        upstream = await fetch(parsedUrl.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json' },
          redirect: 'follow',
        });
      } else {
        upstream = await fetch(parsedUrl.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'text/plain;charset=utf-8',
            Accept: 'application/json',
          },
          body: JSON.stringify({ action, payload }),
          redirect: 'follow',
        });
      }

      const text = await upstream.text();
      const trimmed = text.trim();

      if (!trimmed || trimmed.startsWith('<')) {
        const isLoginRedirect =
          trimmed.includes('accounts.google.com') || trimmed.includes('ServiceLogin');
        res.json({
          ok: false,
          code: 'HTML_NOT_JSON',
          error: isLoginRedirect
            ? 'Apps Script Web App-এ "Who has access: Anyone" দেওয়া নেই। Apps Script-এ Deploy → Manage deployments থেকে Anyone নির্বাচন করে New version ডিপ্লয় করুন।'
            : 'Apps Script Web App থেকে JSON-এর বদলে HTML এসেছে। Deploy → Manage deployments → Version: New version দিয়ে নতুন কোড ডিপ্লয় করুন এবং ৪ নম্বর ঘরে /exec লিংক দিন।',
        });
        return;
      }

      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        res.json({
          ok: false,
          code: 'HTML_NOT_JSON',
          error: 'অ্যাপস স্ক্রিপ্ট থেকে সঠিক JSON রেসপন্স আসেনি।',
        });
        return;
      }

      if (parsed.ok === false) {
        res.json({
          ok: false,
          code: 'API_ERROR',
          error: String(parsed.error || 'অ্যাপস স্ক্রিপ্ট অনুরোধ ব্যর্থ হয়েছে।'),
        });
        return;
      }

      if ('data' in parsed) {
        res.json({
          ok: true,
          data: parsed.data,
          message: parsed.message ? String(parsed.message) : undefined,
        });
        return;
      }

      res.json({
        ok: true,
        data: parsed,
      });
    } catch (err) {
      res.json({
        ok: false,
        code: 'NETWORK_ERROR',
        error: err instanceof Error ? err.message : 'মেইন ওয়েব অ্যাপে সংযোগ ব্যর্থ হয়েছে।',
      });
    }
  });

  app.use('/api/public-sheets', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/public-sheets/fetch', async (req, res) => {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Google Sheet URL দেওয়া হয়নি।' });
      return;
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(rawUrl);
      if (
        parsedUrl.protocol !== 'https:' ||
        parsedUrl.hostname !== 'docs.google.com' ||
        !parsedUrl.pathname.startsWith('/spreadsheets/')
      ) {
        throw new Error('Invalid Google Sheets URL');
      }
    } catch {
      res.status(400).json({ ok: false, error: 'শুধুমাত্র বৈধ Google Sheets লিংক সমর্থিত।' });
      return;
    }

    const userAgents = [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36',
    ];

    try {
      let upstream!: Response;
      let finalUrl = parsedUrl.toString();
      let text = '';

      for (let attempt = 0; attempt < 3; attempt++) {
        upstream = await fetch(parsedUrl.toString(), {
          method: 'GET',
          headers: {
            Accept: 'text/csv, text/html, text/plain, */*',
            'Accept-Language': 'en-US,en;q=0.9,bn;q=0.8',
            'User-Agent': userAgents[attempt === 1 ? 1 : 0],
          },
          redirect: 'follow',
        });
        finalUrl = upstream.url || parsedUrl.toString();
        text = await upstream.text();

        if (upstream.status === 429 || upstream.status === 502 || upstream.status === 503 || upstream.status === 504) {
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 450 * (attempt + 1)));
            continue;
          }
        }
        break;
      }

      if (upstream.status === 429) {
        res.json({
          ok: false,
          code: 'RATE_LIMITED',
          status: 429,
          finalUrl,
          text: '',
          error: 'Google Sheets সার্ভার সাময়িকভাবে বেশি অনুরোধের কারণে সীমিত করেছে (HTTP 429)। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।',
        });
        return;
      }

      if (
        finalUrl.includes('accounts.google.com') ||
        text.includes('accounts.google.com/ServiceLogin') ||
        /<title>\s*Sign in/i.test(text) ||
        upstream.status === 401 ||
        upstream.status === 403
      ) {
        res.json({
          ok: false,
          code: 'PRIVATE_SHEET',
          status: upstream.status,
          error:
            'এই গুগল শিটটি এখনো পাবলিক লিংক শেয়ার করা নেই। Google Sheet-এ Share → General access → Anyone with the link (Viewer) চালু করুন।',
        });
        return;
      }
      res.json({
        ok: upstream.ok,
        status: upstream.status,
        finalUrl,
        text,
      });
    } catch (err) {
      res.json({
        ok: false,
        code: 'NETWORK_ERROR',
        error: err instanceof Error ? err.message : 'Google Sheet পড়া যায়নি।',
      });
    }
  });

  const androidAuthSessions = new Map<
    string,
    {
      accessToken: string;
      user: {
        uid: string;
        email: string | null;
        displayName: string | null;
        photoURL: string | null;
      };
      expiresAt: number;
    }
  >();

  const pruneAndroidAuthSessions = () => {
    const now = Date.now();
    for (const [k, v] of androidAuthSessions.entries()) {
      if (v.expiresAt <= now) {
        androidAuthSessions.delete(k);
      }
    }
  };

  app.use('/api/android-auth', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.post('/api/android-auth/complete', (req, res) => {
    pruneAndroidAuthSessions();
    const state = String(req.body?.state || '').trim();
    const accessToken = String(req.body?.accessToken || '').trim();
    const rawUser = req.body?.user && typeof req.body.user === 'object' ? req.body.user : {};
    if (state.length < 16 || !accessToken) {
      res.status(400).json({ ok: false, error: 'অবৈধ সাইন-ইন সেশন।' });
      return;
    }
    androidAuthSessions.set(state, {
      accessToken,
      user: {
        uid: String(rawUser.uid || ''),
        email: rawUser.email ? String(rawUser.email) : null,
        displayName: rawUser.displayName ? String(rawUser.displayName) : null,
        photoURL: rawUser.photoURL ? String(rawUser.photoURL) : null,
      },
      expiresAt: Date.now() + 3 * 60 * 1000,
    });
    res.json({ ok: true });
  });

  app.get('/api/android-auth/consume', (req, res) => {
    pruneAndroidAuthSessions();
    const state = String(req.query?.state || '').trim();
    if (!state) {
      res.status(400).json({ ok: false, error: 'Missing state' });
      return;
    }
    const entry = androidAuthSessions.get(state);
    if (!entry) {
      res.json({ ok: true, pending: true });
      return;
    }
    androidAuthSessions.delete(state);
    res.json({
      ok: true,
      pending: false,
      accessToken: entry.accessToken,
      user: entry.user,
    });
  });

  app.use(['/api/build-android-project', '/api/download-source-zip', '/api/download-source-txt', '/api/download-single-source-file'], (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const handleBuildAndroidProjectZip = async (
    incoming: Partial<AndroidAppConfig>,
    webSeed: unknown,
    res: express.Response
  ) => {
    const distDir = path.join(__dirname, 'dist');
    const hasDist = fs.existsSync(path.join(distDir, 'index.html'));

    const config: AndroidAppConfig = {
      ...DEFAULT_ANDROID_CONFIG,
      ...incoming,
      targetUrl: DEFAULT_ANDROID_CONFIG.targetUrl,
      versionCode: Number(incoming.versionCode ?? DEFAULT_ANDROID_CONFIG.versionCode),
      bundleOfflineAssets: true,
    };

    const errors = validateAndroidConfig(config);
    if (errors.length > 0) {
      res.status(400).json({ error: errors.join(' ') });
      return;
    }

    try {
      const zip = new JSZip();
      packageAndroidProjectIntoZip(zip, '', config, distDir, hasDist, webSeed);
      packageWebSourceIntoZip(zip, __dirname, 'web-source');

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="khaddo-boraddo-android-apk.zip"'
      );
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package Android project';
      res.status(500).json({ error: message });
    }
  };

  app.get('/api/build-android-project', async (req, res) => {
    const incoming: Partial<AndroidAppConfig> = {};
    if (typeof req.query.appName === 'string' && req.query.appName.trim()) {
      incoming.appName = req.query.appName.trim();
    }
    if (typeof req.query.packageName === 'string' && req.query.packageName.trim()) {
      incoming.packageName = req.query.packageName.trim();
    }
    if (typeof req.query.targetUrl === 'string' && req.query.targetUrl.trim()) {
      incoming.targetUrl = req.query.targetUrl.trim();
    }
    await handleBuildAndroidProjectZip(incoming, undefined, res);
  });

  app.post('/api/build-android-project', async (req, res) => {
    const incoming = (req.body || {}) as Partial<AndroidAppConfig>;
    const webSeed = (req.body as { webSeed?: unknown })?.webSeed;
    await handleBuildAndroidProjectZip(incoming, webSeed, res);
  });

  const collectWebSourceFiles = () => {
    const files: Array<{ path: string; category: string; size: number; content: string }> = [];
    const textExts = new Set([
      '.ts',
      '.tsx',
      '.js',
      '.jsx',
      '.css',
      '.html',
      '.json',
      '.svg',
      '.md',
      '.example',
      '.gitignore',
      '.yml',
      '.yaml',
      '.rules',
    ]);

    const walkDir = (sourceDir: string, prefix: string, category: string) => {
      if (!fs.existsSync(sourceDir)) return;
      const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
          continue;
        }
        const fullPath = path.join(sourceDir, entry.name);
        const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (relPath.startsWith('public/assets/aistudio')) {
          continue;
        }
        if (entry.isDirectory()) {
          walkDir(fullPath, relPath, category);
        } else if (entry.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (!textExts.has(ext) && entry.name !== '.gitignore' && entry.name !== '.env.example') {
            continue;
          }
          const content = fs.readFileSync(fullPath, 'utf-8');
          files.push({
            path: relPath,
            category,
            size: Buffer.byteLength(content, 'utf-8'),
            content,
          });
        }
      }
    };

    const rootFiles = [
      'package.json',
      'tsconfig.json',
      'vite.config.ts',
      'index.html',
      'entry.html',
      'server.ts',
      'metadata.json',
      'firebase-applet-config.json',
      'firestore.rules',
      'firebase-blueprint.json',
      'README.md',
      '.env.example',
      '.gitignore',
    ];
    for (const fileName of rootFiles) {
      const filePath = path.join(__dirname, fileName);
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf-8');
        files.push({
          path: fileName,
          category: 'Root & Config',
          size: Buffer.byteLength(content, 'utf-8'),
          content,
        });
      }
    }

    walkDir(path.join(__dirname, 'src'), 'src', 'Frontend (src)');
    walkDir(path.join(__dirname, 'server'), 'server', 'Server');
    walkDir(path.join(__dirname, 'public'), 'public', 'Public Assets');

    return files;
  };

  app.get('/api/source-files', (_req, res) => {
    try {
      const files = collectWebSourceFiles();
      const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
      res.json({ ok: true, totalFiles: files.length, totalBytes, files });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'সোর্স ফাইল পড়া যায়নি।',
      });
    }
  });

  const collectAndroidSourceFiles = (incoming: Partial<AndroidAppConfig>) => {
    const config: AndroidAppConfig = {
      ...DEFAULT_ANDROID_CONFIG,
      ...incoming,
      versionCode: Number(incoming.versionCode ?? DEFAULT_ANDROID_CONFIG.versionCode),
    };
    const pkgPath = config.packageName.replace(/\./g, '/');
    const rawList: Array<{ path: string; category: string; content: string }> = [
      { path: 'README.md', category: 'Root & Gradle', content: generateProjectReadme(config) },
      { path: 'settings.gradle.kts', category: 'Root & Gradle', content: generateSettingsGradleKts(config) },
      { path: 'build.gradle.kts', category: 'Root & Gradle', content: generateRootBuildGradleKts() },
      { path: 'gradle.properties', category: 'Root & Gradle', content: generateGradleProperties() },
      { path: 'gradle/wrapper/gradle-wrapper.properties', category: 'Root & Gradle', content: generateGradleWrapperProperties() },
      { path: '.github/workflows/build-apk.yml', category: 'GitHub Actions', content: generateGitHubActionsWorkflow(config) },
      { path: 'app/build.gradle.kts', category: 'Android App', content: generateAppBuildGradleKts(config) },
      { path: 'app/proguard-rules.pro', category: 'Android App', content: '# Custom ProGuard rules\n' },
      { path: 'app/src/main/AndroidManifest.xml', category: 'Android App', content: generateAndroidManifestXml(config) },
      { path: `app/src/main/java/${pkgPath}/MainActivity.kt`, category: 'Android Kotlin', content: generateMainActivityKt(config) },
      { path: 'app/src/main/res/layout/activity_main.xml', category: 'Android Resources', content: generateActivityMainXml() },
      { path: 'app/src/main/res/values/strings.xml', category: 'Android Resources', content: generateStringsXml(config) },
      { path: 'app/src/main/res/values/colors.xml', category: 'Android Resources', content: generateColorsXml(config) },
      { path: 'app/src/main/res/values/themes.xml', category: 'Android Resources', content: generateThemesXml() },
      { path: 'app/src/main/res/xml/file_paths.xml', category: 'Android Resources', content: generateFilePathsXml() },
      { path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', category: 'Android Resources', content: generateAdaptiveIconXml() },
      { path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', category: 'Android Resources', content: generateAdaptiveIconXml() },
      { path: 'app/src/main/res/drawable/ic_launcher_foreground.xml', category: 'Android Resources', content: generateAdaptiveForegroundXml(config) },
    ];
    return rawList.map((f) => ({
      ...f,
      size: Buffer.byteLength(f.content, 'utf-8'),
    }));
  };

  app.post('/api/android-source-files', (req, res) => {
    try {
      const incoming = (req.body || {}) as Partial<AndroidAppConfig>;
      const files = collectAndroidSourceFiles(incoming);
      const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
      res.json({ ok: true, totalFiles: files.length, totalBytes, files });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Android সোর্স ফাইল তৈরি করা যায়নি।',
      });
    }
  });

  app.get('/api/download-source-txt', (req, res) => {
    try {
      const scope = req.query.scope === 'android' ? 'android' : 'web';
      const files =
        scope === 'android'
          ? collectAndroidSourceFiles({
              appName:
                typeof req.query.appName === 'string' && req.query.appName.trim()
                  ? req.query.appName.trim()
                  : undefined,
              packageName:
                typeof req.query.packageName === 'string' && req.query.packageName.trim()
                  ? req.query.packageName.trim()
                  : undefined,
            })
          : collectWebSourceFiles();
      const combined = files
        .map(
          (f) =>
            `// ==========================================\n// FILE: ${f.path}\n// ==========================================\n${f.content}`
        )
        .join('\n\n');
      const fileName =
        scope === 'android'
          ? 'khaddo-stock-android-all-code.txt'
          : 'khaddo-stock-web-all-code.txt';
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(combined);
    } catch (err) {
      res.status(500).send(err instanceof Error ? err.message : 'Failed to build text bundle');
    }
  });

  app.get('/api/download-single-source-file', (req, res) => {
    try {
      const scope = req.query.scope === 'android' ? 'android' : 'web';
      const targetPath = typeof req.query.path === 'string' ? req.query.path : '';
      const files =
        scope === 'android'
          ? collectAndroidSourceFiles({
              appName:
                typeof req.query.appName === 'string' && req.query.appName.trim()
                  ? req.query.appName.trim()
                  : undefined,
              packageName:
                typeof req.query.packageName === 'string' && req.query.packageName.trim()
                  ? req.query.packageName.trim()
                  : undefined,
            })
          : collectWebSourceFiles();
      const found = files.find((f) => f.path === targetPath);
      if (!found) {
        res.status(404).send('File not found');
        return;
      }
      const baseName = (found.path.split('/').pop() || 'code.txt').replace(/"/g, '');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${baseName}"`);
      res.send(found.content);
    } catch (err) {
      res.status(500).send(err instanceof Error ? err.message : 'Failed to download file');
    }
  });

  app.get('/api/download-source-zip', async (req, res) => {
    try {
      const scope = req.query.scope === 'web' ? 'web' : 'full';
      const zip = new JSZip();
      const distDir = path.join(__dirname, 'dist');
      const hasDist = fs.existsSync(path.join(distDir, 'index.html'));
      const config: AndroidAppConfig = {
        ...DEFAULT_ANDROID_CONFIG,
        ...(typeof req.query.appName === 'string' && req.query.appName.trim()
          ? { appName: req.query.appName.trim() }
          : {}),
        ...(typeof req.query.packageName === 'string' && req.query.packageName.trim()
          ? { packageName: req.query.packageName.trim() }
          : {}),
        targetUrl: DEFAULT_ANDROID_CONFIG.targetUrl,
        bundleOfflineAssets: true,
      };

      packageWebSourceIntoZip(zip, __dirname, '');
      if (scope === 'full') {
        packageAndroidProjectIntoZip(zip, 'android', config, distDir, hasDist);
        zip.file('.github/workflows/build-apk.yml', generateGitHubActionsWorkflow(config));
      }

      if (!fs.existsSync(path.join(__dirname, 'README.md'))) {
        zip.file(
          'UPDATE_GUIDE.md',
          [
            '# খাদ্যশস্য বরাদ্দ ও বিতরণ ব্যবস্থাপনা — Source Code & Update Guide',
            '',
            '## ১. লোকাল কম্পিউটার বা সার্ভারে চালানো / আপডেট করা',
            '1. Node.js 20+ ইনস্টল করুন।',
            '2. Unzip করা ফোল্ডারে টার্মিনাল খুলুন এবং রান করুন:',
            '   ```bash',
            '   npm install',
            '   npm run dev',
            '   ```',
            '3. কোড আপডেট করার পর প্রোডাকশন বিল্ড তৈরি করতে:',
            '   ```bash',
            '   npm run build',
            '   npm start',
            '   ```',
            '',
            '## ২. GitHub থেকে সহজে আপডেট ও অটো APK বিল্ড',
            '1. এই ZIP ফাইলটি আগে Unzip করুন (সরাসরি .zip আপলোড করবেন না)।',
            '2. Unzip করা সকল ফাইল ও ফোল্ডার (`src/`, `public/`, `server/`, `.github/`, `package.json`, `server.ts`, `android/`) GitHub রিপোজিটরিতে আপলোড করুন।',
            '3. পরবর্তীতে GitHub-এ যেকোনো ফাইল এডিট করে Commit করলেই `.github/workflows/build-apk.yml` স্বয়ংক্রিয়ভাবে নতুন Web + APK বিল্ড করবে।',
            '',
          ].join('\n')
        );
      }

      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });

      const fileName =
        scope === 'web'
          ? 'khaddo-boraddo-web-source.zip'
          : 'khaddo-boraddo-source-code.zip';

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package source code';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/push-to-github', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        token?: string;
        repository?: string;
        branch?: string;
        scope?: 'full' | 'web';
        commitMessage?: string;
        autoCreateRepo?: boolean;
        isPrivateRepo?: boolean;
        appName?: string;
        packageName?: string;
        targetUrl?: string;
      };

      const token = typeof body.token === 'string' ? body.token.trim() : '';
      const repository = typeof body.repository === 'string' ? body.repository.trim() : '';
      if (!token) {
        res.status(400).json({ ok: false, error: 'GitHub Personal Access Token দিন।' });
        return;
      }
      if (!repository) {
        res.status(400).json({ ok: false, error: 'GitHub রিপোজিটরির নাম বা লিংক দিন।' });
        return;
      }

      const scope = body.scope === 'web' ? 'web' : 'full';
      const zip = new JSZip();
      const distDir = path.join(__dirname, 'dist');
      const config: AndroidAppConfig = {
        ...DEFAULT_ANDROID_CONFIG,
        ...(typeof body.appName === 'string' && body.appName.trim()
          ? { appName: body.appName.trim() }
          : {}),
        ...(typeof body.packageName === 'string' && body.packageName.trim()
          ? { packageName: body.packageName.trim() }
          : {}),
        targetUrl: DEFAULT_ANDROID_CONFIG.targetUrl,
        bundleOfflineAssets: true,
      };

      packageWebSourceIntoZip(zip, __dirname, '');
      if (scope === 'full') {
        packageAndroidProjectIntoZip(zip, 'android', config, distDir, false);
        zip.file('.github/workflows/build-apk.yml', generateGitHubActionsWorkflow(config));
      }

      if (!fs.existsSync(path.join(__dirname, 'README.md'))) {
        zip.file(
          'README.md',
          [
            '# খাদ্যশস্য বরাদ্দ ও বিতরণ ব্যবস্থাপনা সিস্টেম',
            '',
            '## ওয়েব অ্যাপ চালানো',
            '```bash',
            'npm install',
            'npm run dev',
            '```',
            '',
            '## GitHub Actions দিয়ে স্বয়ংক্রিয় Android APK বিল্ড',
            '- এই রিপোজিটরিতে কোড পুশ করলে `.github/workflows/build-apk.yml` স্বয়ংক্রিয়ভাবে Web বিল্ড ও `app-debug.apk` তৈরি করবে।',
            '- GitHub-এর **Actions** ট্যাব থেকে সর্বশেষ সফল রান খুলে **Artifacts** থেকে APK ডাউনলোড করুন।',
            '',
          ].join('\n')
        );
      }

      const entries = Object.values(zip.files).filter((entry) => !entry.dir);
      const files: GitHubFileEntry[] = await Promise.all(
        entries.map(async (entry) => {
          const buf = await entry.async('nodebuffer');
          return {
            path: entry.name,
            base64Content: buf.toString('base64'),
          };
        })
      );

      const result = await pushFilesToGitHub({
        token,
        repository,
        branch: typeof body.branch === 'string' ? body.branch : undefined,
        commitMessage: typeof body.commitMessage === 'string' ? body.commitMessage : undefined,
        autoCreateRepo: body.autoCreateRepo !== false,
        isPrivateRepo: Boolean(body.isPrivateRepo),
        cleanTree: scope === 'full',
        files,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub-এ কোড পুশ করা যায়নি।';
      res.status(400).json({ ok: false, error: message });
    }
  });

  // =========================================================================
  // Standalone Entry App APK, Source & GitHub Export (/api/entry-app/*)
  // Completely isolated from Main App (/api/build-android-project, /api/push-to-github)
  // =========================================================================
  app.use(
    [
      '/api/entry-app/build-android-project',
      '/api/entry-app/download-source-zip',
      '/api/entry-app/android-source-files',
      '/api/entry-app/push-to-github',
    ],
    (req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
      next();
    }
  );

  const buildEntryAndroidConfig = (incoming: Partial<AndroidAppConfig>): AndroidAppConfig => ({
    ...ENTRY_ANDROID_CONFIG,
    ...incoming,
    targetUrl: ENTRY_TARGET_URL,
    versionCode: Number(incoming.versionCode ?? ENTRY_ANDROID_CONFIG.versionCode),
    bundleOfflineAssets: true,
  });

  const collectEntryAndroidSourceFiles = (incoming: Partial<AndroidAppConfig>) => {
    const config = buildEntryAndroidConfig(incoming);
    const pkgPath = config.packageName.replace(/\./g, '/');
    const rawList: Array<{ path: string; category: string; content: string }> = [
      { path: 'README.md', category: 'Root & Gradle', content: generateEntryProjectReadme(config) },
      { path: 'settings.gradle.kts', category: 'Root & Gradle', content: generateSettingsGradleKts(config) },
      { path: 'build.gradle.kts', category: 'Root & Gradle', content: generateRootBuildGradleKts() },
      { path: 'gradle.properties', category: 'Root & Gradle', content: generateGradleProperties() },
      { path: 'gradle/wrapper/gradle-wrapper.properties', category: 'Root & Gradle', content: generateGradleWrapperProperties() },
      { path: '.github/workflows/build-apk.yml', category: 'GitHub Actions', content: generateEntryGitHubActionsWorkflow(config) },
      { path: 'app/build.gradle.kts', category: 'Android App', content: generateAppBuildGradleKts(config) },
      { path: 'app/proguard-rules.pro', category: 'Android App', content: '# Custom ProGuard rules\n' },
      { path: 'app/src/main/AndroidManifest.xml', category: 'Android App', content: generateAndroidManifestXml(config) },
      { path: `app/src/main/java/${pkgPath}/MainActivity.kt`, category: 'Android Kotlin', content: generateEntryMainActivityKt(config) },
      { path: 'app/src/main/res/layout/activity_main.xml', category: 'Android Resources', content: generateActivityMainXml() },
      { path: 'app/src/main/res/values/strings.xml', category: 'Android Resources', content: generateStringsXml(config) },
      { path: 'app/src/main/res/values/colors.xml', category: 'Android Resources', content: generateColorsXml(config) },
      { path: 'app/src/main/res/values/themes.xml', category: 'Android Resources', content: generateThemesXml() },
      { path: 'app/src/main/res/xml/file_paths.xml', category: 'Android Resources', content: generateFilePathsXml() },
      { path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml', category: 'Android Resources', content: generateAdaptiveIconXml() },
      { path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml', category: 'Android Resources', content: generateAdaptiveIconXml() },
      { path: 'app/src/main/res/drawable/ic_launcher_foreground.xml', category: 'Android Resources', content: generateAdaptiveForegroundXml(config) },
    ];
    return rawList.map((f) => ({
      ...f,
      size: Buffer.byteLength(f.content, 'utf-8'),
    }));
  };

  app.post('/api/entry-app/android-source-files', (req, res) => {
    try {
      const incoming = (req.body || {}) as Partial<AndroidAppConfig>;
      const files = collectEntryAndroidSourceFiles(incoming);
      const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
      res.json({ ok: true, totalFiles: files.length, totalBytes, files });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'এন্ট্রি অ্যাপের Android সোর্স ফাইল তৈরি করা যায়নি।',
      });
    }
  });

  const handleEntryAndroidProjectZip = async (
    incoming: Partial<AndroidAppConfig>,
    res: express.Response
  ) => {
    const distDir = path.join(__dirname, 'dist');
    const hasDist = fs.existsSync(path.join(distDir, 'entry.html'));
    const config = buildEntryAndroidConfig(incoming);
    const errors = validateAndroidConfig(config);
    if (errors.length > 0) {
      res.status(400).json({ error: errors.join(' ') });
      return;
    }
    try {
      const zip = new JSZip();
      packageEntryAndroidProjectIntoZip(zip, '', config, distDir, hasDist);
      packageWebSourceIntoZip(zip, __dirname, 'web-source');
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'attachment; filename="khaddo-entry-android-apk.zip"');
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package Entry Android project';
      res.status(500).json({ error: message });
    }
  };

  app.get('/api/entry-app/build-android-project', async (req, res) => {
    const incoming: Partial<AndroidAppConfig> = {};
    if (typeof req.query.appName === 'string' && req.query.appName.trim()) {
      incoming.appName = req.query.appName.trim();
    }
    if (typeof req.query.packageName === 'string' && req.query.packageName.trim()) {
      incoming.packageName = req.query.packageName.trim();
    }
    await handleEntryAndroidProjectZip(incoming, res);
  });

  app.post('/api/entry-app/build-android-project', async (req, res) => {
    const incoming = (req.body || {}) as Partial<AndroidAppConfig>;
    await handleEntryAndroidProjectZip(incoming, res);
  });

  app.get('/api/entry-app/download-source-zip', async (req, res) => {
    try {
      const zip = new JSZip();
      const distDir = path.join(__dirname, 'dist');
      const hasDist = fs.existsSync(path.join(distDir, 'entry.html'));
      const config = buildEntryAndroidConfig({
        ...(typeof req.query.appName === 'string' && req.query.appName.trim()
          ? { appName: req.query.appName.trim() }
          : {}),
        ...(typeof req.query.packageName === 'string' && req.query.packageName.trim()
          ? { packageName: req.query.packageName.trim() }
          : {}),
      });
      packageWebSourceIntoZip(zip, __dirname, '');
      packageEntryAndroidProjectIntoZip(zip, 'android', config, distDir, hasDist);
      zip.file('.github/workflows/build-apk.yml', generateEntryGitHubActionsWorkflow(config));
      zip.file('README.md', generateEntryProjectReadme(config));
      const buffer = await zip.generateAsync({
        type: 'nodebuffer',
        compression: 'DEFLATE',
        compressionOptions: { level: 6 },
      });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Disposition', 'attachment; filename="khaddo-entry-full-source.zip"');
      res.send(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to package Entry source code';
      res.status(500).json({ error: message });
    }
  });

  app.post('/api/entry-app/push-to-github', async (req, res) => {
    try {
      const body = (req.body || {}) as {
        token?: string;
        repository?: string;
        branch?: string;
        commitMessage?: string;
        autoCreateRepo?: boolean;
        isPrivateRepo?: boolean;
        appName?: string;
        packageName?: string;
      };
      const token = typeof body.token === 'string' ? body.token.trim() : '';
      const repository = typeof body.repository === 'string' ? body.repository.trim() : '';
      if (!token) {
        res.status(400).json({ ok: false, error: 'GitHub Personal Access Token দিন।' });
        return;
      }
      if (!repository) {
        res.status(400).json({ ok: false, error: 'GitHub রিপোজিটরির নাম বা লিংক দিন।' });
        return;
      }
      const distDir = path.join(__dirname, 'dist');
      const config = buildEntryAndroidConfig({
        ...(typeof body.appName === 'string' && body.appName.trim()
          ? { appName: body.appName.trim() }
          : {}),
        ...(typeof body.packageName === 'string' && body.packageName.trim()
          ? { packageName: body.packageName.trim() }
          : {}),
      });
      const zip = new JSZip();
      packageWebSourceIntoZip(zip, __dirname, '');
      packageEntryAndroidProjectIntoZip(zip, 'android', config, distDir, false);
      zip.file('.github/workflows/build-apk.yml', generateEntryGitHubActionsWorkflow(config));
      zip.file('README.md', generateEntryProjectReadme(config));
      const entries = Object.values(zip.files).filter((entry) => !entry.dir);
      const files: GitHubFileEntry[] = await Promise.all(
        entries.map(async (entry) => {
          const buf = await entry.async('nodebuffer');
          return {
            path: entry.name,
            base64Content: buf.toString('base64'),
          };
        })
      );
      const result = await pushFilesToGitHub({
        token,
        repository,
        branch: typeof body.branch === 'string' ? body.branch : undefined,
        commitMessage:
          typeof body.commitMessage === 'string'
            ? body.commitMessage
            : 'Update Khaddo Boraddo standalone Entry App (com.foodalloc.entry)',
        autoCreateRepo: body.autoCreateRepo !== false,
        isPrivateRepo: Boolean(body.isPrivateRepo),
        cleanTree: true,
        files,
      });
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'GitHub-এ এন্ট্রি অ্যাপ পুশ করা যায়নি।';
      res.status(400).json({ ok: false, error: message });
    }
  });

  // =========================================================================
  // Multi-user RBAC & Pending Approval Queue API (/api/collab/*)
  // Allowlisted origins only (no wildcard '*' on authenticated endpoints)
  // =========================================================================
  const isAllowedCollabOrigin = (originHeader: string | undefined, hostHeader: string | undefined): string | null => {
    if (!originHeader) return null;
    const o = originHeader.trim();
    if (o === 'https://appassets.androidplatform.net' || o === 'null') {
      return o;
    }
    try {
      const parsed = new URL(o);
      if (parsed.protocol === 'file:') return o;
      if (hostHeader && parsed.host === hostHeader) return o;
      if (
        (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
        (parsed.protocol === 'http:' || parsed.protocol === 'https:')
      ) {
        return o;
      }
      if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.run.app')) {
        return o;
      }
    } catch {
      return null;
    }
    return null;
  };

  app.use('/api/collab', (req, res, next) => {
    const allowed = isAllowedCollabOrigin(req.headers.origin, req.headers.host);
    if (allowed) {
      res.setHeader('Access-Control-Allow-Origin', allowed);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  const extractBearerToken = (req: express.Request): string | null => {
    const raw = req.headers.authorization || '';
    if (!raw.toLowerCase().startsWith('bearer ')) return null;
    return raw.slice(7).trim() || null;
  };

  const getRateLimitKey = (req: express.Request, tag: string): string => {
    const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown')
      .split(',')[0]
      .trim();
    return `${tag}:${ip}`;
  };

  app.get('/api/collab/status', (_req, res) => {
    res.json({ ok: true, status: getCollabServerStatus() });
  });

  app.post('/api/collab/admin/login', (req, res) => {
    const key = getRateLimitKey(req, 'admin_login');
    const rl = checkLoginRateLimit(key);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: `অনেকবার ভুল পাসকোড দেওয়া হয়েছে। ${rl.retryAfterSec || 60} সেকেন্ড পর আবার চেষ্টা করুন।`,
      });
      return;
    }
    const body = (req.body || {}) as { passcode?: string; adminEmail?: string };
    const result = setupOrLoginAdminWithPasscode({
      passcode: String(body.passcode || ''),
      adminEmail: typeof body.adminEmail === 'string' ? body.adminEmail : undefined,
    });
    if (!result.ok) {
      recordLoginFailure(key);
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    clearLoginFailures(key);
    res.json({ ok: true, token: result.token, user: result.user });
  });

  app.post('/api/collab/admin/google-session', async (req, res) => {
    const key = getRateLimitKey(req, 'admin_google');
    const rl = checkLoginRateLimit(key);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: `অনেকবার চেষ্টা করা হয়েছে। ${rl.retryAfterSec || 60} সেকেন্ড পর আবার চেষ্টা করুন।`,
      });
      return;
    }
    const body = (req.body || {}) as { googleAccessToken?: string };
    const result = await authenticateAdminViaGoogleToken(String(body.googleAccessToken || ''));
    if (!result.ok) {
      recordLoginFailure(key);
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    clearLoginFailures(key);
    res.json({ ok: true, token: result.token, user: result.user });
  });

  app.post('/api/collab/admin/passcode', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন পাসকোড পরিবর্তন করতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as { newPasscode?: string };
    const result = changeAdminPasscode(String(body.newPasscode || ''));
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.post('/api/collab/login', (req, res) => {
    const key = getRateLimitKey(req, 'entry_login');
    const rl = checkLoginRateLimit(key);
    if (!rl.allowed) {
      res.status(429).json({
        ok: false,
        error: `অনেকবার ভুল লগইন চেষ্টা করা হয়েছে। ${rl.retryAfterSec || 60} সেকেন্ড পর আবার চেষ্টা করুন।`,
      });
      return;
    }
    const body = (req.body || {}) as { email?: string; password?: string };
    const result = loginEntryUser(String(body.email || ''), String(body.password || ''));
    if (!result.ok) {
      recordLoginFailure(key);
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    clearLoginFailures(key);
    res.json({ ok: true, token: result.token, user: result.user });
  });

  app.get('/api/collab/me', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'সেশন বৈধ নয় বা মেয়াদ শেষ হয়েছে।' });
      return;
    }
    res.json({ ok: true, user: authUser });
  });

  app.get('/api/collab/admin/users', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন ইউজার তালিকা দেখতে পারবেন।' });
      return;
    }
    res.json({ ok: true, users: listEntryUsers() });
  });

  app.post('/api/collab/admin/users', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন নতুন ইউজার তৈরি করতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as {
      email?: string;
      password?: string;
      name?: string;
      isActive?: boolean;
      branches?: Array<'upazila' | 'lsd' | 'accounts'>;
      permissions?: string[];
      allowedCategories?: string[];
      note?: string;
    };
    const result = createEntryUser({
      email: String(body.email || ''),
      password: String(body.password || ''),
      name: String(body.name || ''),
      isActive: body.isActive,
      branches: Array.isArray(body.branches) ? body.branches : [],
      permissions: Array.isArray(body.permissions) ? (body.permissions as never[]) : [],
      allowedCategories: Array.isArray(body.allowedCategories) ? (body.allowedCategories as never[]) : undefined,
      note: typeof body.note === 'string' ? body.note : undefined,
    });
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.status(201).json({ ok: true, user: result.user });
  });

  app.put('/api/collab/admin/users/:userId', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন ইউজার তথ্য হালনাগাদ করতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = updateEntryUser(String(req.params.userId || ''), body as never);
    if (!result.ok) {
      res.status(400).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, user: result.user });
  });

  app.delete('/api/collab/admin/users/:userId', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন ইউজার মুছতে পারবেন।' });
      return;
    }
    const result = deleteEntryUser(String(req.params.userId || ''));
    if (!result.ok) {
      res.status(404).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  app.get('/api/collab/master-ref', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'অনুমোদিত লগইন প্রয়োজন।' });
      return;
    }
    res.json({ ok: true, masterRef: getMasterReferenceBundle() });
  });

  app.post('/api/collab/master-ref', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন মাস্টার রেফারেন্স সিঙ্ক করতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as { masterRef?: unknown };
    if (!body.masterRef || typeof body.masterRef !== 'object') {
      res.status(400).json({ ok: false, error: 'মাস্টার রেফারেন্স ডেটা পাওয়া যায়নি।' });
      return;
    }
    const saved = saveMasterReferenceBundle(body.masterRef as never);
    res.json({ ok: true, updatedAt: saved.updatedAt });
  });

  app.get('/api/collab/submissions', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'পেন্ডিং তালিকা দেখতে লগইন করুন।' });
      return;
    }
    res.json({ ok: true, submissions: listSubmissionsForAuthUser(authUser) });
  });

  app.post('/api/collab/submissions', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'এন্ট্রি জমা দিতে লগইন করুন।' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = createPendingSubmission(authUser, body as never);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.status(201).json({ ok: true, submission: result.submission });
  });

  app.put('/api/collab/submissions/:id', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'এন্ট্রি সংশোধন করতে লগইন করুন।' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = resubmitReturnedSubmission(authUser, String(req.params.id || ''), body as never);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, submission: result.submission });
  });

  app.post('/api/collab/submissions/review', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন এন্ট্রি অনুমোদন বা ফেরত দিতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as {
      ids?: string[];
      action?: 'approve' | 'return';
      reviewNote?: string;
    };
    const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === 'string') : [];
    if (ids.length === 0) {
      res.status(400).json({ ok: false, error: 'অন্তত একটি পেন্ডিং এন্ট্রি নির্বাচন করুন।' });
      return;
    }
    const action = body.action === 'return' ? 'return' : 'approve';
    const result = reviewSubmissionsByAdmin(authUser, {
      ids,
      action,
      reviewNote: typeof body.reviewNote === 'string' ? body.reviewNote : undefined,
    });
    res.json({ ok: true, updatedIds: result.updatedIds, submissions: result.submissions });
  });

  app.post('/api/collab/submissions/:id/row-action', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser || authUser.role !== 'admin') {
      res.status(403).json({ ok: false, error: 'শুধুমাত্র অ্যাডমিন সারি সম্পাদনা বা অনুমোদন করতে পারবেন।' });
      return;
    }
    const body = (req.body || {}) as Record<string, unknown>;
    const result = processSubmissionRowAction(authUser, String(req.params.id || ''), body as never);
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({
      ok: true,
      submission: result.submission,
      ...(result.createdSplit ? { createdSplit: result.createdSplit } : {}),
      submissions: result.submissions,
    });
  });

  app.delete('/api/collab/submissions/:id', (req, res) => {
    const authUser = resolveAuthUserFromToken(extractBearerToken(req));
    if (!authUser) {
      res.status(401).json({ ok: false, error: 'লগইন প্রয়োজন।' });
      return;
    }
    const result = deleteSubmissionByActor(authUser, String(req.params.id || ''));
    if (!result.ok) {
      res.status(result.status).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true });
  });

  httpServer.on('error', (err) => {
    console.error('HTTP server failed to bind/listen:', err);
    process.exit(1);
  });

  // Bind HTTP server immediately so Cloud Run startup & health probes succeed without waiting for Vite
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });

  const shutdown = () => {
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled =
      process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE);
    const viteReady = createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ...(hmrDisabled ? { ws: false as const, watch: null } : {}),
      },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await viteReady;
        if (hmrDisabled && req.path === '/@vite/client') {
          const transformed = await vite.transformRequest('/@vite/client');
          if (transformed?.code) {
            const safeClientCode = transformed.code.replace(
              'const createWebSocketModuleRunnerTransport = (options) => {',
              'const createWebSocketModuleRunnerTransport = (_options) => ({ connect() {}, disconnect() {}, send() {} }); const _disabledWsModuleRunnerTransport = (options) => {'
            );
            res
              .status(200)
              .set({
                'Content-Type': 'application/javascript; charset=utf-8',
                'Cache-Control': 'no-store',
              })
              .end(safeClientCode);
            return;
          }
        }
        if (req.path === '/entry' || req.path === '/entry/') {
          const rawHtml = fs.readFileSync(path.join(__dirname, 'entry.html'), 'utf-8');
          const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(transformed);
          return;
        }
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    let prodBuildPromise: Promise<void> | null = null;
    const ensureProdDistReady = async (): Promise<void> => {
      if (fs.existsSync(path.join(distDir, 'index.html'))) {
        return;
      }
      if (!prodBuildPromise) {
        prodBuildPromise = (async () => {
          console.log('Production dist/ not found; building client bundle with Vite...');
          const { build } = await import('vite');
          await build();
        })().catch((err) => {
          prodBuildPromise = null;
          throw err;
        });
      }
      await prodBuildPromise;
    };

    // Kick off background build immediately if dist/ was not pre-built
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      void ensureProdDistReady().catch((err) => {
        console.error('Background production build failed:', err);
      });
    }

    const staticMiddleware = express.static(distDir);
    app.use(async (req, res, next) => {
      try {
        await ensureProdDistReady();
        staticMiddleware(req, res, next);
      } catch (err) {
        next(err);
      }
    });
    app.get(['/entry', '/entry/'], async (_req, res, next) => {
      try {
        await ensureProdDistReady();
        const entryFile = path.join(distDir, 'entry.html');
        if (fs.existsSync(entryFile)) {
          res.sendFile(entryFile);
        } else {
          res.status(404).send('Entry build output not found. Run npm run build first.');
        }
      } catch (err) {
        next(err);
      }
    });
    app.use(async (_req, res, next) => {
      try {
        await ensureProdDistReady();
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.sendFile(indexFile);
        } else {
          res.status(404).send('Build output not found. Run npm run build first.');
        }
      } catch (err) {
        next(err);
      }
    });
  }
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
