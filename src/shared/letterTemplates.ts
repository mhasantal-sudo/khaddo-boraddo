import {
  DEFAULT_OFFICER_PROFILE,
  type OfficerProfileSettings,
  type SavedLetterTemplate,
} from '../types/allocation';
import { uid } from './bnUtils';

export const LETTER_TEMPLATE_CATEGORIES = [
  'সাধারণ সরকারি পত্র',
  'অফিস আদেশ',
  'বরাদ্দ / চাহিদাপত্র',
  'নোটিশ / কারণ দর্শানো',
  'প্রতিবেদন প্রেরণ',
  'অন্যান্য',
] as const;

export const COMMON_LETTER_PLACEHOLDERS = [
  '{বিষয়}',
  '{প্রাপক}',
  '{তারিখ}',
  '{মাস}',
  '{স্মারক}',
  '{পরিমাণ}',
  '{ডিলার}',
  '{গুদাম}',
  '{বিবরণ}',
] as const;

export function createBlankLetterTemplate(
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): SavedLetterTemplate {
  const now = new Date().toISOString();
  return {
    id: uid('ltpl'),
    name: 'নতুন পত্র টেমপ্লেট',
    category: 'সাধারণ সরকারি পত্র',
    orientation: 'portrait',
    govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
    office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
    office2: officer.officeLine2 || 'উজিরপুর, বরিশাল',
    office3: officer.officeLine3 || '',
    memoPrefix: '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
    memoLabel: 'স্মারক নংঃ ',
    dateLabel: 'তারিখঃ',
    dateSuffix: 'খ্রিঃ',
    docTitle: '',
    recipientTemplate: `${officer.recvName || 'জেলা খাদ্য নিয়ন্ত্রক'}\n${officer.recvDesig || 'জেলা খাদ্য নিয়ন্ত্রকের কার্যালয়'}\n${officer.recvPlace || 'বরিশাল'}`,
    subjectTemplate: '{বিষয়} প্রসঙ্গে।',
    referenceTemplate: '',
    bodyTemplate:
      'উপর্যুক্ত বিষয়ের পরিপ্রেক্ষিতে সবিনয়ে জানানো যাচ্ছে যে, {বিবরণ}।\n\nএমতাবস্থায়, {কার্যক্রম} এর জন্য মহোদয়ের সদয় অবগতি ও প্রয়োজনীয় ব্যবস্থা গ্রহণের অনুরোধ করা হলো।',
    conditionsTemplate: '',
    copyTitle: 'অনুলিপিঃ সদয় অবগতি ও প্রয়োজনীয় কার্যার্থে প্রেরণ করা হলোঃ',
    copyListTemplate: [
      'উপজেলা নির্বাহী অফিসার, উজিরপুর, বরিশাল।',
      'ভারপ্রাপ্ত কর্মকর্তা, শিকারপুর এলএসডি, উজিরপুর, বরিশাল।',
      'অফিস কপি।',
    ].join('\n'),
    signLines: [officer.officerName, officer.officerDesignation, officer.officerPlace]
      .filter(Boolean)
      .join('\n'),
    styleNotes: 'সংক্ষিপ্ত, স্পষ্ট ও বাংলাদেশ সরকারের প্রচলিত চলিত সরকারি পত্রের ভাষায় লিখুন।',
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultLetterTemplates(
  officer: OfficerProfileSettings = DEFAULT_OFFICER_PROFILE
): SavedLetterTemplate[] {
  const now = new Date().toISOString();
  const baseSign = [officer.officerName, officer.officerDesignation, officer.officerPlace]
    .filter(Boolean)
    .join('\n');
  const place = officer.officerPlace || 'উজিরপুর, বরিশাল';
  const recvDefault = [officer.recvName, officer.recvDesig, officer.recvPlace]
    .filter(Boolean)
    .join('\n');

  return [
    {
      id: 'ltpl-default-general',
      name: '১। সাধারণ সরকারি পত্র (ঊর্ধ্বতন দপ্তরে প্রেরণ)',
      category: 'সাধারণ সরকারি পত্র',
      orientation: 'portrait',
      govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
      office2: officer.officeLine2 || place,
      office3: officer.officeLine3 || '',
      memoPrefix: '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
      memoLabel: 'স্মারক নংঃ ',
      dateLabel: 'তারিখঃ',
      dateSuffix: 'খ্রিঃ',
      docTitle: '',
      recipientTemplate: recvDefault || 'জেলা খাদ্য নিয়ন্ত্রক\nবরিশাল।',
      subjectTemplate: '{বিষয়} প্রসঙ্গে।',
      referenceTemplate: 'মহোদয়ের দপ্তরের {তারিখ} খ্রিঃ তারিখের {স্মারক} নং স্মারক।',
      bodyTemplate:
        'উপর্যুক্ত বিষয় ও সূত্রস্থ স্মারকের পরিপ্রেক্ষিতে সবিনয়ে জানানো যাচ্ছে যে, {বিবরণ}।\n\nএমতাবস্থায়, বিষয়টি সদয় অবগতি ও পরবর্তী প্রয়োজনীয় ব্যবস্থা গ্রহণের জন্য মহোদয়ের সমীপে প্রেরণ করা হলো।',
      conditionsTemplate: '',
      copyTitle: 'অনুলিপিঃ সদয় অবগতি ও প্রয়োজনীয় কার্যার্থে প্রেরণ করা হলোঃ',
      copyListTemplate: [
        `উপজেলা নির্বাহী অফিসার, ${place}।`,
        `ভারপ্রাপ্ত কর্মকর্তা, এলএসডি, ${place}।`,
        'অফিস কপি।',
      ].join('\n'),
      signLines: baseSign,
      styleNotes: 'ঊর্ধ্বতন কর্মকর্তার নিকট বিনয়ী ও আনুষ্ঠানিক সরকারি ভাষায় লিখুন।',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ltpl-default-order',
      name: '২। অফিস আদেশ (ডিলার / খাদ্য বিতরণ নির্দেশনা)',
      category: 'অফিস আদেশ',
      orientation: 'portrait',
      govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
      office2: officer.officeLine2 || place,
      office3: officer.officeLine3 || '',
      memoPrefix: '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
      memoLabel: 'স্মারক নংঃ ',
      dateLabel: 'তারিখঃ',
      dateSuffix: 'খ্রিঃ',
      docTitle: 'অফিস আদেশ',
      recipientTemplate: 'সংশ্লিষ্ট {প্রাপক},\n' + place + '।',
      subjectTemplate: '{মাস} মাসের {বিষয়} সংক্রান্ত অফিস আদেশ।',
      referenceTemplate: 'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল-এর {স্মারক} নং স্মারকের নির্দেশনা।',
      bodyTemplate:
        'উপর্যুক্ত বিষয় ও সূত্রের আলোকে জানানো যাচ্ছে যে, {বিবরণ}। জনস্বার্থে এ আদেশ অবিলম্বে কার্যকর হবে।',
      conditionsTemplate: [
        'শর্তাবলি:',
        '১। নির্ধারিত সময়সীমা {তারিখ} তারিখের মধ্যে প্রয়োজনীয় কার্যক্রম সম্পন্ন করতে হবে।',
        '২। সরকারি বিধি-বিধান যথাযথভাবে অনুসরণ করতে হবে।',
        '৩। এ বিষয়ে কোনো অনিয়ম পরিলক্ষিত হলে বিধি মোতাবেক আইনানুগ ব্যবস্থা গ্রহণ করা হবে।',
      ].join('\n'),
      copyTitle: 'অনুলিপিঃ সদয় অবগতি ও প্রয়োজনীয় কার্যার্থে (জ্যেষ্ঠতার ক্রমানুসারে নয়):',
      copyListTemplate: [
        'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
        `উপজেলা নির্বাহী অফিসার, ${place}।`,
        `ভারপ্রাপ্ত কর্মকর্তা, এলএসডি, ${place}।`,
        'সংশ্লিষ্ট ডিলার / কর্মকর্তা।',
        'অফিস কপি।',
      ].join('\n'),
      signLines: baseSign,
      styleNotes: 'স্পষ্ট আদেশসূচক অফিস আদেশ ফরম্যাট এবং সংখ্যাযুক্ত শর্তাবলি ব্যবহার করুন।',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ltpl-default-demand',
      name: '৩। বরাদ্দ / চাহিদাপত্র প্রেরণ পত্র',
      category: 'বরাদ্দ / চাহিদাপত্র',
      orientation: 'portrait',
      govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
      office2: officer.officeLine2 || place,
      office3: officer.officeLine3 || '',
      memoPrefix: '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
      memoLabel: 'স্মারক নংঃ ',
      dateLabel: 'তারিখঃ',
      dateSuffix: 'খ্রিঃ',
      docTitle: '',
      recipientTemplate: recvDefault || 'জেলা খাদ্য নিয়ন্ত্রক\nবরিশাল।',
      subjectTemplate: '{মাস} মাসের {বিষয়} খাতে {পরিমাণ} মে.টন খাদ্যশস্যের চাহিদা/বরাদ্দ প্রসঙ্গে।',
      referenceTemplate: '',
      bodyTemplate:
        'উপর্যুক্ত বিষয়ের পরিপ্রেক্ষিতে জানানো যাচ্ছে যে, অত্র উপজেলার {বিবরণ} সুষ্ঠুভাবে পরিচালনার জন্য {মাস} মাসে সর্বমোট {পরিমাণ} মে.টন খাদ্যশস্যের প্রয়োজন রয়েছে।\n\nএমতাবস্থায়, উল্লেখিত পরিমাণ খাদ্যশস্য অত্র উপজেলার অনুকূলে বরাদ্দ প্রদানের প্রয়োজনীয় ব্যবস্থা গ্রহণের জন্য বিনীত অনুরোধ করা হলো।',
      conditionsTemplate: '',
      copyTitle: 'অনুলিপিঃ সদয় অবগতির জন্যঃ',
      copyListTemplate: [
        'আঞ্চলিক খাদ্য নিয়ন্ত্রক, বরিশাল।',
        `উপজেলা নির্বাহী অফিসার, ${place}।`,
        'অফিস কপি।',
      ].join('\n'),
      signLines: baseSign,
      styleNotes: 'খাত, মাস এবং পরিমাণ (মে.টন/টাকা) স্পষ্টভাবে উল্লেখ করে চাহিদাপত্র তৈরি করুন।',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ltpl-default-showcause',
      name: '৪। ডিলার / মিলার নোটিশ ও কারণ দর্শানো',
      category: 'নোটিশ / কারণ দর্শানো',
      orientation: 'portrait',
      govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
      office2: officer.officeLine2 || place,
      office3: officer.officeLine3 || '',
      memoPrefix: '১৩.০১.০৬৯৪.০০৭.১৬.০১৭.০৯-',
      memoLabel: 'স্মারক নংঃ ',
      dateLabel: 'তারিখঃ',
      dateSuffix: 'খ্রিঃ',
      docTitle: 'কারণ দর্শানো নোটিশ',
      recipientTemplate: '{প্রাপক}\n' + place + '।',
      subjectTemplate: '{বিষয়} — কারণ দর্শানো প্রসঙ্গে।',
      referenceTemplate: '',
      bodyTemplate:
        'উপর্যুক্ত বিষয়ে আপনার দৃষ্টি আকর্ষণপূর্বক জানানো যাচ্ছে যে, {বিবরণ}।\n\nএহেন কার্যকলাপ খাদ্য অধিদপ্তরের প্রচলিত বিধি ও ডিলারশিপ/চুক্তির শর্তের পরিপন্থী। এমতাবস্থায়, কেন আপনার বিরুদ্ধে প্রশাসনিক ও আইনানুগ ব্যবস্থা গ্রহণ করা হবে না — তা আগামী ০৩ (তিন) কার্যদিবসের মধ্যে নিম্নস্বাক্ষরকারীর কার্যালয়ে সশরীরে উপস্থিত হয়ে লিখিত জবাব দাখিল করার জন্য নির্দেশ প্রদান করা হলো।',
      conditionsTemplate: 'ব্যর্থতায় বিধি মোতাবেক একতরফা ব্যবস্থা গ্রহণ করা হবে।',
      copyTitle: 'অনুলিপিঃ সদয় অবগতি ও প্রয়োজনীয় কার্যার্থেঃ',
      copyListTemplate: [
        'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
        `উপজেলা নির্বাহী অফিসার, ${place}।`,
        'অফিস কপি।',
      ].join('\n'),
      signLines: baseSign,
      styleNotes: 'দৃঢ়, আইনসম্মত ও স্পষ্ট সময়সীমাসহ প্রশাসনিক নোটিশের ভাষায় লিখুন।',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'ltpl-default-lsd-report',
      name: '৫। এলএসডি মজুদ / পরিদর্শন প্রতিবেদন প্রেরণ',
      category: 'প্রতিবেদন প্রেরণ',
      orientation: 'portrait',
      govLine: officer.govLine || 'গণপ্রজাতন্ত্রী বাংলাদেশ সরকার',
      office1: officer.officeLine1 || 'উপজেলা খাদ্য নিয়ন্ত্রকের কার্যালয়',
      office2: officer.officeLine2 || place,
      office3: officer.officeLine3 || '',
      memoPrefix: '১৩.০১.০৬৯৪.০০৭.৬৮.০২০.৫০৬-',
      memoLabel: 'স্মারক নং-',
      dateLabel: 'তারিখঃ',
      dateSuffix: 'খ্রিঃ',
      docTitle: '',
      recipientTemplate: 'জেলা খাদ্য নিয়ন্ত্রক, বরিশাল।',
      subjectTemplate: '{গুদাম} এলএসডির {বিষয়} সংক্রান্ত প্রতিবেদন প্রেরণ।',
      referenceTemplate: 'মহোদয়ের দপ্তরের {স্মারক} নং স্মারক।',
      bodyTemplate:
        'সূত্রে উল্লেখিত স্মারকের নির্দেশ মোতাবেক {তারিখ} খ্রিঃ তারিখে অত্রাধীন {গুদাম} খাদ্য গুদামের {বিবরণ} সরেজমিনে যাচাই/পরিদর্শন করা হয়েছে। বর্ণিত প্রতিবেদন মহোদয়ের সদয় অবগতি ও পরবর্তী কার্যক্রমের জন্য এতদসঙ্গে প্রেরণ করা হলো।',
      conditionsTemplate: 'সংযুক্তি: বিস্তারিত বিবরণী/ছক — ০১ ফর্দ।',
      copyTitle: 'অনুলিপিঃ',
      copyListTemplate: [
        `ভারপ্রাপ্ত কর্মকর্তা, {গুদাম} এলএসডি, ${place}।`,
        'অফিস কপি।',
      ].join('\n'),
      signLines: baseSign,
      styleNotes: 'এলএসডি খাদ্য গুদামের দাপ্তরিক প্রতিবেদন প্রেরণের সাধু বা চলিত রীতি অনুসরণ করুন।',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function extractTemplatePlaceholders(tpl: Pick<
  SavedLetterTemplate,
  'recipientTemplate' | 'subjectTemplate' | 'referenceTemplate' | 'bodyTemplate' | 'conditionsTemplate' | 'copyListTemplate'
>): string[] {
  const combined = [
    tpl.recipientTemplate,
    tpl.subjectTemplate,
    tpl.referenceTemplate,
    tpl.bodyTemplate,
    tpl.conditionsTemplate,
    tpl.copyListTemplate,
  ].join('\n');
  const found = new Set<string>();
  const re = /\{([^{}]+)\}/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(combined)) !== null) {
    const key = match[1].trim();
    if (key) found.add(key);
  }
  return Array.from(found);
}

export function fillTemplatePlaceholders(
  text: string,
  values: Record<string, string>
): string {
  if (!text) return '';
  return text.replace(/\{([^{}]+)\}/g, (full, rawKey) => {
    const key = String(rawKey || '').trim();
    const val = values[key];
    return val !== undefined && val.trim() !== '' ? val.trim() : full;
  });
}
