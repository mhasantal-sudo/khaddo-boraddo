import {
  DEFAULT_ANDROID_CONFIG,
  generateGitHubActionsWorkflow,
  generateMainActivityKt,
  type AndroidAppConfig,
} from '../shared/androidConfig.ts';

export const ENTRY_TARGET_URL = 'https://appassets.androidplatform.net/entry.html';

export const ENTRY_ANDROID_CONFIG: AndroidAppConfig = {
  ...DEFAULT_ANDROID_CONFIG,
  appName: 'খাদ্যবরাদ্দ এন্ট্রি',
  shortName: 'KhaddoEntry',
  packageName: 'com.foodalloc.entry',
  versionName: '1.0.0',
  versionCode: 1,
  targetUrl: ENTRY_TARGET_URL,
  primaryColor: '#0f172a',
  secondaryColor: '#059669',
  orientation: 'portrait',
  enableCameraQr: true,
  enableFileUpload: true,
  enablePdfDownloads: true,
  enablePullToRefresh: false,
  enableDeepLinks: false,
  openExternalVerifyInBrowser: true,
  hideAppsScriptBanner: true,
  bundleOfflineAssets: true,
};

export function generateEntryMainActivityKt(config: AndroidAppConfig): string {
  const baseKt = generateMainActivityKt({
    ...config,
    bundleOfflineAssets: true,
  });
  return baseKt.replace(
    'https://appassets.androidplatform.net/index.html',
    ENTRY_TARGET_URL
  );
}

export function generateEntryGitHubActionsWorkflow(config: AndroidAppConfig): string {
  const baseYaml = generateGitHubActionsWorkflow(config);
  return baseYaml.replace(
    'app/src/main/assets/index.html',
    'app/src/main/assets/entry.html'
  );
}

export function generateEntryProjectReadme(config: AndroidAppConfig): string {
  return `# ${config.appName} — Standalone Entry & Unsigned Report APK

উপজেলা, এলএসডি ও অর্থ — এই তিনটি শাখার জন্য স্বতন্ত্র এন্ট্রি অপারেটর এবং স্বাক্ষর-ছাড়া রিপোর্ট ও রেজিস্টার প্রিন্ট অ্যাপ।

- **Package ID**: \`${config.packageName}\` (মূল অ্যাপ \`com.foodalloc.upazila\` থেকে সম্পূর্ণ আলাদা — একই ফোনে পাশাপাশি ইনস্টল করা যাবে)
- **Start Page**: \`entry.html\`
- **Version**: \`${config.versionName}\` (${config.versionCode})

## মূল অ্যাপের সাথে সংযোগ
- এই অ্যাপে জমা দেওয়া সকল এন্ট্রি স্বয়ংক্রিয়ভাবে মূল অ্যাপের অ্যাডমিনের **পেন্ডিং অনুমোদন** তালিকায় যুক্ত হবে।
- এই অ্যাপ থেকে রিপোর্ট ও রেজিস্টার প্রিন্ট করলে কর্মকর্তার ডিজিটাল স্বাক্ষর প্রিন্ট হবে না।
`;
}
