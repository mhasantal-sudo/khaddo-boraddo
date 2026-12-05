import type {
  AllocationDatabase,
  DOIssue,
  ProjectEntry,
  UNOSuballocation,
} from '../types/allocation';
import {
  isPlaceholderUnion,
  memosLikelyMatch,
  namesFuzzyMatch,
  namesLikelyMatch,
  normDoNo,
  normMemoNo,
  unionsLikelyMatch,
} from './bnUtils';

export interface GrPuja2026Row {
  sl: number;
  unoMemo: string;
  unoDate: string;
  doNo: string;
  doDate: string;
  projectNo: string;
  projectName: string;
  unionName: string;
  presidentName: string;
  qtyMt: number;
  lsdName: string;
}

export const GR_PUJA_2026_MINISTRY_MEMO = '৪৫৯';
export const GR_PUJA_2026_DC_MEMO = '১০১২';

const L = 'শিকারপুর এলএসডি';
const Q = 0.6;

export const GR_PUJA_2026_ROWS: readonly GrPuja2026Row[] = [
  { sl: 1, unoMemo: '৬৪৯', unoDate: '2026-10-06', doNo: '0239474', doDate: '2026-10-07', projectNo: '৬৪', projectName: 'দত্তস্বার বড়বাড়ি সার্বজনীন দূর্গা পূজা', unionName: 'শোলক ইউনিয়ন', presidentName: 'হাওলাদার সখানত', qtyMt: Q, lsdName: L },
  { sl: 2, unoMemo: '৬৭৫', unoDate: '2026-10-06', doNo: '0239475', doDate: '2026-10-07', projectNo: '৯০', projectName: 'জয়শ্রী ডাঃ সুরেন্দ্রনাথ রায়ের বাড়ী শ্রী শ্রী দুর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'সমীর রায় প্রদিপ কুমার', qtyMt: Q, lsdName: L },
  { sl: 3, unoMemo: '৬৭৭', unoDate: '2026-10-06', doNo: '0239476', doDate: '2026-10-07', projectNo: '৯২', projectName: 'মাদার্শী সত্য সনাতন আশ্রম শ্রী শ্রী দূর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'মৃন্ময় মন্ডল', qtyMt: Q, lsdName: L },
  { sl: 4, unoMemo: '৫৮৯', unoDate: '2026-10-06', doNo: '0239477', doDate: '2026-10-07', projectNo: '০৪', projectName: 'পশ্চিম সাতলা বিশ্বাস বাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'বিপুল বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 5, unoMemo: '৬০০', unoDate: '2026-10-06', doNo: '0239478', doDate: '2026-10-07', projectNo: '১৫', projectName: 'দক্ষিন সাতলা গাইন বাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'হিরোলাল গাইন', qtyMt: Q, lsdName: L },
  { sl: 6, unoMemo: '৫৯৭', unoDate: '2026-10-06', doNo: '0239479', doDate: '2026-10-07', projectNo: '১২', projectName: 'পূর্ব রাজাপুর সঃ প্রাঃ বিদ্যালয় সার্বজনীন দূর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'দিলিপ কুমার বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 7, unoMemo: '৫৯৪', unoDate: '2026-10-06', doNo: '0239480', doDate: '2026-10-07', projectNo: '০৯', projectName: 'পশ্চিম শিবপুর গনেশ পাগল সেবা আশ্রম সংলগ্ন সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'পুলিন বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 8, unoMemo: '৬১৮', unoDate: '2026-10-06', doNo: '0239481', doDate: '2026-10-07', projectNo: '৩৩', projectName: 'হারতা সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'অশোক বাড়ৈ', qtyMt: Q, lsdName: L },
  { sl: 9, unoMemo: '৬২৩', unoDate: '2026-10-06', doNo: '0239482', doDate: '2026-10-07', projectNo: '৩৮', projectName: 'পশ্চিম কুড়লিয়া সার্বজনীন দূর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'অনন্ত কুমার রায়', qtyMt: Q, lsdName: L },
  { sl: 10, unoMemo: '৬৩৬', unoDate: '2026-10-06', doNo: '0239483', doDate: '2026-10-07', projectNo: '৫১', projectName: 'পশ্চিম কারফা ক্ষিতিশ বাড়ৈ এর বাড়ী সার্বজনীন দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'ক্ষিতিস চন্দ্র বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 11, unoMemo: '৬৩৫', unoDate: '2026-10-06', doNo: '0239484', doDate: '2026-10-07', projectNo: '৫০', projectName: 'কারফা বাজার সার্বজনীন শ্রী শ্রী দূর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'রিপন বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 12, unoMemo: '৬৩৪', unoDate: '2026-10-06', doNo: '0239485', doDate: '2026-10-06', projectNo: '৪৯', projectName: 'মুন্সীরতালুক ভরত বিশ্বাস বাড়ী সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সুমন বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 13, unoMemo: '৬১১', unoDate: '2026-10-06', doNo: '0239486', doDate: '2026-10-06', projectNo: '২৬', projectName: 'জামবাড়ি সার্বজনীন শ্রী হরি গুরুচাদ ও দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'বিশ্বনাথ বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 14, unoMemo: '৬০৭', unoDate: '2026-10-06', doNo: '0239487', doDate: '2026-10-07', projectNo: '২২', projectName: 'কালবিলা সার্বজনীন শ্রী শ্রী গণেশ পাগল সেবাশ্রম ও কল্যাণ কেন্দ্র', unionName: 'হারতা ইউনিয়ন', presidentName: 'অমল মজুমদার', qtyMt: Q, lsdName: L },
  { sl: 15, unoMemo: '৬১২', unoDate: '2026-10-06', doNo: '0239488', doDate: '2026-10-07', projectNo: '২৭', projectName: 'জামবাড়ি সার্বজনীন শ্রী শ্রী রাধা কৃষ্ণ ও দুর্গা মন্দির সেবাশ্রম', unionName: 'হারতা ইউনিয়ন', presidentName: 'মিল্টন বল্লভ', qtyMt: Q, lsdName: L },
  { sl: 16, unoMemo: '৬১০', unoDate: '2026-10-06', doNo: '239489', doDate: '2026-10-07', projectNo: '২৫', projectName: 'জামবাড়ি সাবর্জনীন শ্রী শ্রী দুর্গা হরি মনষা কৃষ্ণ মন্দির (ভাংরাবাড়ি)', unionName: 'হারতা ইউনিয়ন', presidentName: 'বিজয় বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 17, unoMemo: '৬৩৭', unoDate: '2026-10-06', doNo: '239490', doDate: '2026-10-07', projectNo: '৫২', projectName: 'বিলগাববাড়ী সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'প্রনব কুমার হালদার', qtyMt: Q, lsdName: L },
  { sl: 18, unoMemo: '৬০৯', unoDate: '2026-10-06', doNo: '239491', doDate: '2026-10-07', projectNo: '২৪', projectName: 'পূর্ব কালবিলা শ্রী শ্রী কালী দুর্গা ও রাধাকৃষ্ণ সেবাশ্রম', unionName: 'হারতা ইউনিয়ন', presidentName: 'খোকন মজুমদার', qtyMt: Q, lsdName: L },
  { sl: 19, unoMemo: '৬২১', unoDate: '2026-10-06', doNo: '239492', doDate: '2026-10-07', projectNo: '৩৬', projectName: 'শ্রী শ্রী হরিগুরুচাঁদ মতুয়া মিশন মন্দির!', unionName: 'হারতা ইউনিয়ন', presidentName: 'প্রমিলা হালদার', qtyMt: Q, lsdName: L },
  { sl: 20, unoMemo: '৬০৬', unoDate: '2026-10-06', doNo: '239493', doDate: '2026-10-07', projectNo: '২১', projectName: 'কালবিলা বড়ই ভিটা সার্বজনীন শ্রী শ্রী রাধাগোবিন্দ সেবাশ্রম ও দুর্গা মন্দির।', unionName: 'হারতা ইউনিয়ন', presidentName: 'বিমল দাস', qtyMt: Q, lsdName: L },
  { sl: 21, unoMemo: '৬১৬', unoDate: '2026-10-06', doNo: '239494', doDate: '2026-10-07', projectNo: '৩১', projectName: 'হারতা বাজার ডাকবাংলো সংলগ্ন সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'উমেশ চন্দ্র রায়', qtyMt: Q, lsdName: L },
  { sl: 22, unoMemo: '৬৫০', unoDate: '2026-10-06', doNo: '239495', doDate: '2026-10-07', projectNo: '৬৫', projectName: 'পশ্চিম দত্তসার সার্ব্বজনীন শ্রী শ্রী দুর্গা পূজা', unionName: 'শোলক ইউনিয়ন', presidentName: 'ধীরেন হাওলাদার', qtyMt: Q, lsdName: L },
  { sl: 23, unoMemo: '৬৫৭', unoDate: '2026-10-06', doNo: '239496', doDate: '2026-10-07', projectNo: '৭২', projectName: 'রামেরকাঠী সার্বজনীন শ্রী শ্রী দুর্গা ও কালী মাতার মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'নিপুল চন্দ্র সমাদ্দার', qtyMt: Q, lsdName: L },
  { sl: 24, unoMemo: '৬৫১', unoDate: '2026-10-06', doNo: '239497', doDate: '2026-10-07', projectNo: '৬৬', projectName: 'দত্তেসার রায় বাড়ি সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'প্রসেনজিত রায়', qtyMt: Q, lsdName: L },
  { sl: 25, unoMemo: '৬৫২', unoDate: '2026-10-06', doNo: '239498', doDate: '2026-10-07', projectNo: '৬৭', projectName: 'পূর্ব দত্তসার সার্বজনীন রাধেশ্যাম সেবাশ্রম ও শ্রী শ্রী দুর্গা পূজা', unionName: 'শোলক ইউনিয়ন', presidentName: 'রনিজিত রায়', qtyMt: Q, lsdName: L },
  { sl: 26, unoMemo: '৬৬৪', unoDate: '2026-10-06', doNo: '239499', doDate: '2026-10-07', projectNo: '৭৯', projectName: 'নাবিকেলী শ্রী শ্রী সার্বজনীন দুর্গা মন্দির!', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'দুলাল চন্দ্র মন্ডল', qtyMt: Q, lsdName: L },
  { sl: 27, unoMemo: '৬৬১', unoDate: '2026-10-06', doNo: '239500', doDate: '2026-10-07', projectNo: '৭৬', projectName: 'পূর্ব বড়াকোঠা শ্রী শ্রী সার্বজনীন কালী ও দূর্গা মন্দির', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'ডা: বিনোদ কুমার সরকার', qtyMt: Q, lsdName: L },
  { sl: 28, unoMemo: '৬৬৬', unoDate: '2026-10-06', doNo: '239501', doDate: '2026-10-07', projectNo: '৮১', projectName: 'গড়িয়া শ্রী শ্রী দূর্গা-কালী মন্দির।', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'সঞ্জয় চন্দ্র দে', qtyMt: Q, lsdName: L },
  { sl: 29, unoMemo: '৬৪৭', unoDate: '2026-10-06', doNo: '239502', doDate: '2026-10-07', projectNo: '৬২', projectName: 'গজেন্দ্র সর্বজনীন শ্রী শ্রী হরি, শিব, দুর্গা ও কালি মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'সুশান্ত কুমার শীল', qtyMt: Q, lsdName: L },
  { sl: 30, unoMemo: '৬৫৪', unoDate: '2026-10-06', doNo: '239503', doDate: '2026-10-07', projectNo: '৬৯', projectName: 'সার্বজনীন শ্রী শ্রী কৃষ্ণ ভক্ত সেবাশ্রম ও দুর্গা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'কানাই লাল বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 31, unoMemo: '৬৪৫', unoDate: '2026-10-06', doNo: '239504', doDate: '2026-10-07', projectNo: '৬০', projectName: 'ওটরা হাট সার্বজনীন শ্রী শ্রী দুর্গা ও কালী মন্দির', unionName: 'ওটরা ইউনিয়ন', presidentName: 'মন্টু লাল বেপারী', qtyMt: Q, lsdName: L },
  { sl: 32, unoMemo: '৬৮৪', unoDate: '2026-10-07', doNo: '239505', doDate: '2026-10-07', projectNo: '৯৯', projectName: 'গুঠিয়া বালাবাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'অসিম কুমার দাস', qtyMt: Q, lsdName: L },
  { sl: 33, unoMemo: '৬৮০', unoDate: '2026-10-06', doNo: '239506', doDate: '2026-10-07', projectNo: '৯৫', projectName: 'সেনের হাট সার্বজনীন দুর্গা মন্দির', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'পরিতোষ কুমার রায়', qtyMt: Q, lsdName: L },
  { sl: 34, unoMemo: '৬৫৩', unoDate: '2026-10-06', doNo: '239507', doDate: '2026-10-07', projectNo: '৬৮', projectName: 'আন্ধারমানিক শ্রী শ্রী সনাতন সেবাশ্রম ও দুর্গা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'প্রমানন্দ বেপারী', qtyMt: Q, lsdName: L },
  { sl: 35, unoMemo: '৬৭০', unoDate: '2026-10-06', doNo: '239508', doDate: '2026-10-07', projectNo: '৮৫', projectName: 'মূলপাইন সার্বজনীন দূর্গা মন্দির।', unionName: 'বামরাইল ইউনিয়ন', presidentName: 'নির্মল চন্দ্র রায়', qtyMt: Q, lsdName: L },
  { sl: 36, unoMemo: '৬৪৮', unoDate: '2026-10-06', doNo: '239509', doDate: '2026-10-07', projectNo: '৬৩', projectName: 'ধামুরা বাজার সার্বজনীন শ্রী শ্রী হরি ও দূর্গা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'পলাশ কুন্ডু', qtyMt: Q, lsdName: L },
  { sl: 37, unoMemo: '৬৮৩', unoDate: '2026-10-06', doNo: '239510', doDate: '2026-10-07', projectNo: '৯৮', projectName: 'গুঠিয়া মালাকার বাড়ী সার্বজনীন দুর্গা মন্দির', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'রঞ্জন মালাকার / সুধির', qtyMt: Q, lsdName: L },
  { sl: 38, unoMemo: '৫৯৯', unoDate: '2026-10-06', doNo: '239511', doDate: '2026-10-07', projectNo: '১৪', projectName: 'আলামদী সমদ্দার বাড়ী সার্বজনীন দূর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'দেবাঞ্জন সমদ্দর', qtyMt: Q, lsdName: L },
  { sl: 39, unoMemo: '৬৭৬', unoDate: '2026-10-06', doNo: '239512', doDate: '2026-10-07', projectNo: '৯১', projectName: 'শিকারপুর ব্যানার্জী বাড়ী শ্রী শ্রী দুর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'রাজিব ব্যানার্জি', qtyMt: Q, lsdName: L },
  { sl: 40, unoMemo: '৬৮৫', unoDate: '2026-10-06', doNo: '239513', doDate: '2026-10-07', projectNo: '১০০', projectName: 'বৈরকাঠী সার্বজনীন দূর্গা মন্দির', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'শ্যামল চন্দ্র হালদার', qtyMt: Q, lsdName: L },
  { sl: 41, unoMemo: '৬৭৪', unoDate: '2026-10-06', doNo: '239514', doDate: '2026-10-07', projectNo: '৮৮', projectName: 'মুন্ডপাশা সার্বজনীন শ্রী শ্রী দুর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'বাবুল চন্দ্র দাস', qtyMt: Q, lsdName: L },
  { sl: 42, unoMemo: '৬৮১', unoDate: '2026-10-06', doNo: '239515', doDate: '2026-10-07', projectNo: '৯৬', projectName: 'রৈভদ্রদী দাসেরহাট সার্বজনীন দুর্গা মন্দির।', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'গৌতম চন্দ্র মিত্র', qtyMt: Q, lsdName: L },
  { sl: 43, unoMemo: '৬৪২', unoDate: '2026-10-06', doNo: '239516', doDate: '2026-10-07', projectNo: '৫৭', projectName: 'পশ্চিম কেশবকাঠী সার্বজনীন কালী ও দূর্গা মন্দির।', unionName: 'ওটরা ইউনিয়ন', presidentName: 'নিত্যানন্দ সরকার', qtyMt: Q, lsdName: L },
  { sl: 44, unoMemo: '৬৪৪', unoDate: '2026-10-06', doNo: '239517', doDate: '2026-10-07', projectNo: '৫৯', projectName: 'যোগীরকান্দা শ্রী শ্রী সার্বজনীন দুর্গা মন্দির', unionName: 'ওটরা ইউনিয়ন', presidentName: 'অরুন দাস', qtyMt: Q, lsdName: L },
  { sl: 45, unoMemo: '৬৭২', unoDate: '2026-10-06', doNo: '239518', doDate: '2026-10-07', projectNo: '৮৭', projectName: 'তারাবাড়ী সার্বজনীন শ্রী শ্রী দূর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'দেবাশীষ দাস', qtyMt: Q, lsdName: L },
  { sl: 46, unoMemo: '৬৩২', unoDate: '2026-10-06', doNo: '239519', doDate: '2026-10-07', projectNo: '৪৭', projectName: 'মুন্সীরতালুক সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'অমল গাইন', qtyMt: Q, lsdName: L },
  { sl: 47, unoMemo: '৬৪৬', unoDate: '2026-10-06', doNo: '239520', doDate: '2026-10-07', projectNo: '৬১', projectName: 'ওটরা সার্বজনীন শ্রী শ্রী রাধাকৃষ্ণ ও দূর্গা মন্দির সেবাশ্রম।', unionName: 'ওটরা ইউনিয়ন', presidentName: 'রমেশ চন্দ্র শিকারী', qtyMt: Q, lsdName: L },
  { sl: 48, unoMemo: '৬৬৫', unoDate: '2026-10-06', doNo: '239521', doDate: '2026-10-07', projectNo: '৮০', projectName: 'সাকরাল শ্রী শ্রী সার্বজনীন দূর্গা মন্দির।', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'বিমল চন্দ্র সরকার', qtyMt: Q, lsdName: L },
  { sl: 49, unoMemo: '৬৫৯', unoDate: '2026-10-06', doNo: '239522', doDate: '2026-10-07', projectNo: '৭৪', projectName: 'উঃ বড়াকোঠা ইটখোলা সার্বজনীন দুর্গা মন্দির!', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'স্বপন কুমার দাস', qtyMt: Q, lsdName: L },
  { sl: 50, unoMemo: '৬৫৮', unoDate: '2026-10-06', doNo: '239523', doDate: '2026-10-07', projectNo: '৭৩', projectName: 'শোলক তেতুলতলা সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'ক্ষিতিশ চন্দ্র দাস', qtyMt: Q, lsdName: L },
  { sl: 51, unoMemo: '৬৪০', unoDate: '2026-10-06', doNo: '239524', doDate: '2026-10-07', projectNo: '৫৫', projectName: 'জল্লা বাহেরঘাট ঘরাই বাড়ী সার্বজনীন শ্রী শ্রী দূর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সুশান্ত কুমার মজুমদার', qtyMt: Q, lsdName: L },
  { sl: 52, unoMemo: '৬৭৯', unoDate: '2026-10-06', doNo: '239525', doDate: '2026-10-07', projectNo: '৯৪', projectName: 'হানুয়া দাসেরহাট সার্বজনীন দুর্গা মন্দির।', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'গৌতম চন্দ্র দাস', qtyMt: Q, lsdName: L },
  { sl: 53, unoMemo: '৬৭৮', unoDate: '2026-10-06', doNo: '239526', doDate: '2026-10-07', projectNo: '৯৩', projectName: 'শিকারপুর মনষা বাড়ী সার্বজনীন শ্রী শ্রী দুর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'ঝন্টু চন্দ্র দাস', qtyMt: Q, lsdName: L },
  { sl: 54, unoMemo: '৬৭১', unoDate: '2026-10-06', doNo: '239527', doDate: '2026-10-07', projectNo: '৮৬', projectName: 'হস্তিশুন্ড সার্বজনীন দূর্গা মন্দির।', unionName: 'বামরাইল ইউনিয়ন', presidentName: 'সুজন চন্দ্র বেপারী', qtyMt: Q, lsdName: L },
  { sl: 55, unoMemo: '৬২০', unoDate: '2026-10-06', doNo: '239528', doDate: '2026-10-07', projectNo: '৩৫', projectName: 'হারতা বাজার উত্তরপাড় নিউ মার্কেট সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'বাসুদেব পাড়ুয়া', qtyMt: Q, lsdName: L },
  { sl: 56, unoMemo: '৬০৪', unoDate: '2026-10-06', doNo: '0239529', doDate: '2026-10-06', projectNo: '১৯', projectName: 'দঃ শিবপুর সার্বজনীন দুর্গা মন্দির (যুব সংঘ সংলগ্ন)', unionName: 'সাতলা ইউনিয়ন', presidentName: 'মানিক মজুমদার', qtyMt: Q, lsdName: L },
  { sl: 57, unoMemo: '৬৩৩', unoDate: '2026-10-06', doNo: '0239530', doDate: '2026-10-08', projectNo: '৪৮', projectName: 'টাকা বাড়ী সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'চিত্তরঞ্জন হালদার', qtyMt: Q, lsdName: L },
  { sl: 58, unoMemo: '৫৯৮', unoDate: '2026-10-06', doNo: '239531', doDate: '2026-10-08', projectNo: '১৩', projectName: 'উত্তর সতলা প্রয়াত সংসদ হরনাথ বাইনের দীঘিরপাড় সেবাশ্রম সার্বজনীন দুর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'মনোরঞ্জন বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 59, unoMemo: '৫৮৮', unoDate: '2026-10-06', doNo: '0239532', doDate: '2026-10-08', projectNo: '০৩', projectName: 'পশ্চিম সাতলা হালদার বাড়ী সার্বজনীন দূর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'বিভূতি হালদার', qtyMt: Q, lsdName: L },
  { sl: 60, unoMemo: '৬৬২', unoDate: '2026-10-06', doNo: '0239533', doDate: '2026-10-08', projectNo: '৭৭', projectName: 'শ্রী শ্রী মালিকান্দা সার্বজনীন দুর্গা মন্দির', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'রতন কুমার হালদার', qtyMt: Q, lsdName: L },
  { sl: 61, unoMemo: '৬৬৩', unoDate: '2026-10-06', doNo: '0239534', doDate: '2026-10-08', projectNo: '৭৮', projectName: 'মালিকান্দা শ্রী শ্রী জগন্নাথ দেব শিব ও দূর্গা মন্দির।', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'রনজিত কুমার রায়', qtyMt: Q, lsdName: L },
  { sl: 62, unoMemo: '৬৬৯', unoDate: '2026-10-06', doNo: '0239535', doDate: '2026-10-08', projectNo: '৮৪', projectName: 'ধামসর সার্বজনীন দুর্গা মন্দির!', unionName: 'বামরাইল ইউনিয়ন', presidentName: 'দিপক হালদার', qtyMt: Q, lsdName: L },
  { sl: 63, unoMemo: '৫৮৬', unoDate: '2026-10-06', doNo: '0239536', doDate: '2026-10-08', projectNo: '০১', projectName: 'আলামদী বিশ্বাস বাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'আনন্দ বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 64, unoMemo: '৬৩৯', unoDate: '2026-10-06', doNo: '0239537', doDate: '2026-10-08', projectNo: '৫৪', projectName: 'পীরেরপাড় সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'পলাশ বিক্রম', qtyMt: Q, lsdName: L },
  { sl: 65, unoMemo: '৬৩০', unoDate: '2026-10-06', doNo: '0239538', doDate: '2026-10-08', projectNo: '৪৫', projectName: 'কুড়লিয়া বৈদ্যবাড়ী শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'নয়ন রায়', qtyMt: Q, lsdName: L },
  { sl: 66, unoMemo: '৬২৯', unoDate: '2026-10-06', doNo: '0239539', doDate: '2026-10-08', projectNo: '৪৪', projectName: 'কুড়লিয়া বৌসের স্কুল সংলগ্ন সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সুধির রঞ্জন বাড়ৈ', qtyMt: Q, lsdName: L },
  { sl: 67, unoMemo: '৬২৪', unoDate: '2026-10-06', doNo: '0239540', doDate: '2026-10-08', projectNo: '৩৯', projectName: 'কুড়লিয়া বাজার সার্বজনীন দুর্গা পূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'অরুন কুমার রায়', qtyMt: Q, lsdName: L },
  { sl: 68, unoMemo: '৬২৬', unoDate: '2026-10-06', doNo: '0239541', doDate: '2026-10-08', projectNo: '৪১', projectName: 'কুড়লিয়া আলোশিখা সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির', unionName: 'জল্লা ইউনিয়ন', presidentName: 'নিখিল বৈদ্য', qtyMt: Q, lsdName: L },
  { sl: 69, unoMemo: '৬৪৩', unoDate: '2026-10-08', doNo: '239542', doDate: '2026-10-08', projectNo: '৫৮', projectName: 'পশ্চিম কেশবকাঠী ঘোষ বাড়ী সার্বজনীন দূর্গা মন্দির', unionName: 'ওটরা ইউনিয়ন', presidentName: 'সঞ্জয় বসু', qtyMt: Q, lsdName: L },
  { sl: 70, unoMemo: '৬২৮', unoDate: '2026-10-08', doNo: '239543', doDate: '2026-10-08', projectNo: '৪৩', projectName: 'কুড়লিয়া বালাবাড়ী সার্বজনীন দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সরবিন্দু বালা', qtyMt: Q, lsdName: L },
  { sl: 71, unoMemo: '৬২৭', unoDate: '2026-10-08', doNo: '239544', doDate: '2026-10-08', projectNo: '৪২', projectName: 'কুড়লিয়া পানবাড়ী বাজার সার্বজনীন দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সুব্রত বালা', qtyMt: Q, lsdName: L },
  { sl: 72, unoMemo: '৬৮৬', unoDate: '2026-10-08', doNo: '239545', doDate: '2026-10-08', projectNo: '১০১', projectName: 'কাকড়াধারী সার্বজনীন দুর্গা মন্দির।', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'সুজন চন্ড দাস', qtyMt: Q, lsdName: L },
  { sl: 73, unoMemo: '৬১৪', unoDate: '2026-10-08', doNo: '239546', doDate: '2026-10-08', projectNo: '২৯', projectName: 'দক্ষিণ নাথারকান্দি মধুসূদন পান্ডে বাড়ি সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'মন্টুলাল পান্ডে', qtyMt: Q, lsdName: L },
  { sl: 74, unoMemo: '৬৪১', unoDate: '2026-10-08', doNo: '239547', doDate: '2026-10-08', projectNo: '৫৬', projectName: 'তারাশিরা গজালিয়া সার্বজনীন দূর্গা মন্দির।', unionName: 'ওটরা ইউনিয়ন', presidentName: 'শুকলাল রায়', qtyMt: Q, lsdName: L },
  { sl: 75, unoMemo: '৬৬৮', unoDate: '2026-10-08', doNo: '239548', doDate: '2026-10-08', projectNo: '৮৩', projectName: 'ভরসাকাঠী সার্বজনীন দুর্গা মন্দির', unionName: 'বামরাইল ইউনিয়ন', presidentName: 'সুভাষ চন্দ্র অধিকারী', qtyMt: Q, lsdName: L },
  { sl: 76, unoMemo: '৬০১', unoDate: '2026-10-08', doNo: '239549', doDate: '2026-10-08', projectNo: '১৬', projectName: 'শিবপুর উপেন্দ্রনাথ সরকার বাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'নির্মল রায়', qtyMt: Q, lsdName: L },
  { sl: 77, unoMemo: '৫৮৭', unoDate: '2026-10-08', doNo: '239550', doDate: '2026-10-08', projectNo: '০২', projectName: 'আলামদী ভরৎসেন সার্বজনীন দুর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'সুশান্ত সমদ্দার', qtyMt: Q, lsdName: L },
  { sl: 78, unoMemo: '৬১৭', unoDate: '2026-10-08', doNo: '239551', doDate: '2026-10-08', projectNo: '৩২', projectName: 'উত্তর হারতা পাড়ুয়া বাড়ী সার্বজনীন কালী ও দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'রমেন্দ্রনাথ রায়', qtyMt: Q, lsdName: L },
  { sl: 79, unoMemo: '৬৯১', unoDate: '2026-10-06', doNo: '239552', doDate: '2026-10-08', projectNo: '১০৬', projectName: 'উত্তর রাখালতলা প্রাঃ বিদ্যালয় সংলগ্ন সার্বজনীন দূর্গা মন্দির', unionName: 'উজিরপুর পৌরসভা', presidentName: 'বিজয় কৃষ্ণ ঘরামী', qtyMt: Q, lsdName: L },
  { sl: 80, unoMemo: '৬৯২', unoDate: '2026-10-06', doNo: '239553', doDate: '2026-10-08', projectNo: '১০৭', projectName: 'উজিরপুর আদর্শ গ্রাম সংলগ্ন নারায়ন চন্দ্র ঘরামী বাড়ী সার্বজনীন দুর্গা মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'সঞ্জয় ঘরামী', qtyMt: Q, lsdName: L },
  { sl: 81, unoMemo: '৫৯৫', unoDate: '2026-10-06', doNo: '239554', doDate: '2026-10-11', projectNo: '১০', projectName: 'উত্তর সাতলা বৈদ্য পাড়া সার্বজনীন দূর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'হরশীত বৈদ্য', qtyMt: Q, lsdName: L },
  { sl: 82, unoMemo: '৬০৫', unoDate: '2026-10-06', doNo: '239555', doDate: '2026-10-11', projectNo: '২০', projectName: 'সাতলা পটিবাড়ী স্পোর্টিং ক্লাব সার্বজনীন দূর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'সুনিল বালা', qtyMt: Q, lsdName: L },
  { sl: 83, unoMemo: '৫৯২', unoDate: '2026-06-09', doNo: '239556', doDate: '2026-10-11', projectNo: '০৭', projectName: 'পটিবাড়ী স: প্রা: বিদ্যালয় সংলগ্ন সার্বজনীন দুর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'অমল চন্দ্র সরকার', qtyMt: Q, lsdName: L },
  { sl: 84, unoMemo: '৬৮২', unoDate: '2026-10-06', doNo: '239557', doDate: '2026-10-11', projectNo: '৯৭', projectName: 'নিত্যানন্দি সার্বজনীন দুর্গা পুজা মন্দির।', unionName: 'গুঠিয়া ইউনিয়ন', presidentName: 'পলাশ চন্দ্র', qtyMt: Q, lsdName: L },
  { sl: 85, unoMemo: '৫৯১', unoDate: '2026-10-06', doNo: '239558', doDate: '2026-10-11', projectNo: '০৬', projectName: 'পটিবাড়ী বাইনবাড়ী সার্বজনীন দুর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'সভা রঞ্জন বাইন', qtyMt: Q, lsdName: L },
  { sl: 86, unoMemo: '৬৩১', unoDate: '2026-10-06', doNo: '239559', doDate: '2026-10-11', projectNo: '৪৬', projectName: 'মুন্সীরতালুক সুধীর মন্ডলের বাড়ী সার্বজনীন দূর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'সুধির রঞ্জন মন্ডল', qtyMt: Q, lsdName: L },
  { sl: 87, unoMemo: '৬২৫', unoDate: '2026-10-06', doNo: '239560', doDate: '2026-10-11', projectNo: '৪০', projectName: 'দক্ষিন কুড়লিয়া প্রাথমিক বিদ্যালয় সংলগ্ন সার্বজননীন দূর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'রনজিত হালদার', qtyMt: Q, lsdName: L },
  { sl: 88, unoMemo: '৬৬৭', unoDate: '2026-10-06', doNo: '239561', doDate: '2026-10-11', projectNo: '৮২', projectName: 'বামরাইল সার্বজনীন দুর্গা মন্দির', unionName: 'বামরাইল ইউনিয়ন', presidentName: 'স্বপন সাহা', qtyMt: Q, lsdName: L },
  { sl: 89, unoMemo: '৬০২', unoDate: '2026-10-06', doNo: '239562', doDate: '2026-10-11', projectNo: '১৭', projectName: 'পটিবাড়ী মন্ডল পাড়া সার্বজনীন দুর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'নির্মল মন্ডল', qtyMt: Q, lsdName: L },
  { sl: 90, unoMemo: '৬০৮', unoDate: '2026-10-06', doNo: '239563', doDate: '2026-10-11', projectNo: '২৩', projectName: 'মধ্য কালবিলা টাইগার ক্লাব সার্বজনীন দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'সুশীল কুমার দাস', qtyMt: Q, lsdName: L },
  { sl: 91, unoMemo: '৬৯৩', unoDate: '2026-10-06', doNo: '239564', doDate: '2026-10-11', projectNo: '১০৮', projectName: 'উজিরপুর কর্মকার পাড়া সার্বজনীন দূর্গা মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'অশোক রায়', qtyMt: Q, lsdName: L },
  { sl: 92, unoMemo: '৫৯৩', unoDate: '2026-10-06', doNo: '239565', doDate: '2026-10-11', projectNo: '০৮', projectName: 'শিবপুর নবীন মা: বিদ্যালয় সংলগ্ন সার্বজনীন দুর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'মধু সুদন বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 93, unoMemo: '৬৯৬', unoDate: '2026-10-06', doNo: '239566', doDate: '2026-10-11', projectNo: '১১১', projectName: 'উজিরপুর কমলাপুর সার্বজনীন শ্রী শ্রী দুর্গা ও কালী মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'মিন্টু সিকদার', qtyMt: Q, lsdName: L },
  { sl: 94, unoMemo: '৫৯০', unoDate: '2026-10-06', doNo: '239567', doDate: '2026-10-11', projectNo: '০৫', projectName: 'পূর্ব সাতলা ইউনাইটেড মাঃ বিঃ সংলগ্ন সার্বজনীন দূর্গা মন্দির।', unionName: 'সাতলা ইউনিয়ন', presidentName: 'স্বপন সমদ্দার', qtyMt: Q, lsdName: L },
  { sl: 95, unoMemo: '৬৯০', unoDate: '2026-10-06', doNo: '239568', doDate: '2026-10-12', projectNo: '১০৫', projectName: 'রাখালতলা স: প্রা: বিদ্যালয় সংলগ্ন সার্বজনীন দুর্গা মন্দির', unionName: 'উজিরপুর পৌরসভা', presidentName: 'নিত্যানন্দ দত্ত', qtyMt: Q, lsdName: L },
  { sl: 96, unoMemo: '৬১৩', unoDate: '2026-10-06', doNo: '239569', doDate: '2026-10-12', projectNo: '২৮', projectName: 'নাথারকান্দি সার্বজনীন রাধা গোবিন্দ সেবাশ্রম ও দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'সবুজ বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 97, unoMemo: '৫৯৬', unoDate: '2026-10-06', doNo: '239570', doDate: '2026-10-12', projectNo: '১১', projectName: 'দক্ষিন রাজাপুর সার্বজনীন দুর্গা মন্দির (স্লইজ গেট)', unionName: 'সাতলা ইউনিয়ন', presidentName: 'দুলাল রায়', qtyMt: Q, lsdName: L },
  { sl: 98, unoMemo: '৬০৩', unoDate: '2026-10-06', doNo: '239571', doDate: '2026-10-12', projectNo: '১৮', projectName: 'দক্ষিন পাড়া পটিবাড়ী সার্বজনীন দূর্গা মন্দির', unionName: 'সাতলা ইউনিয়ন', presidentName: 'বিমল কীর্ত্তনীয়া', qtyMt: Q, lsdName: L },
  { sl: 99, unoMemo: '৬৮৭', unoDate: '2026-10-06', doNo: '239572', doDate: '2026-10-12', projectNo: '১০২', projectName: 'উজিরপুর বন্দর কেন্দ্রীয় সার্বজনীন শ্রীশ্রী দূর্গা ও হরি মন্দির', unionName: 'উজিরপুর পৌরসভা', presidentName: 'জয়ন্ত কুমার নন্দী', qtyMt: Q, lsdName: L },
  { sl: 100, unoMemo: '৬১৫', unoDate: '2026-10-06', doNo: '239573', doDate: '2026-10-12', projectNo: '৩০', projectName: 'দক্ষিণ নাথারকান্দি জীতেন্দ্র নাথ পান্ডের বাড়ি সার্বজনীন শ্রী শ্রী দুর্গা মন্দির', unionName: 'হারতা ইউনিয়ন', presidentName: 'পুলিন হালদার', qtyMt: Q, lsdName: L },
  { sl: 101, unoMemo: '৬২২', unoDate: '2026-10-06', doNo: '239574', doDate: '2026-10-13', projectNo: '৩৭', projectName: 'উওর কুড়লিয়া সরকারি প্রাথমিক বিদ্যালয় সংলগ্ন সার্বজননীন শ্রী শ্রী দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'তপন বাড়ৈ', qtyMt: Q, lsdName: L },
  { sl: 102, unoMemo: '৬৩৮', unoDate: '2026-10-06', doNo: '239575', doDate: '2026-10-14', projectNo: '৫৩', projectName: 'ইন্দুরকানী কুলের বাজার সার্বজনীন শ্রী শ্রী দুর্গাপূজা মন্দির।', unionName: 'জল্লা ইউনিয়ন', presidentName: 'নিপু বাড়ৈ', qtyMt: Q, lsdName: L },
  { sl: 103, unoMemo: '৬৮৯', unoDate: '2026-10-06', doNo: '239576', doDate: '2026-10-14', projectNo: '১০৪', projectName: 'ইচলাদী ফকির বাড়ী সংলগ্ন সার্বজনীন দুর্গা মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'প্রদীপ কুমার নন্দী', qtyMt: Q, lsdName: L },
  { sl: 104, unoMemo: '৬৯৫', unoDate: '2026-10-06', doNo: '239577', doDate: '2026-10-14', projectNo: '১১০', projectName: 'উজিরপুর সার্বজনীন দূর্গা, কালী লোকনাথ সরস্বতী মন্দির সেবাশ্রম।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'রানা মন্ডল', qtyMt: Q, lsdName: L },
  { sl: 105, unoMemo: '৬৫৫', unoDate: '2026-10-06', doNo: '239578', doDate: '2026-10-14', projectNo: '৭০', projectName: 'উত্তর রামেরকাঠী সার্বজনীন শ্রী শ্রী রাধাকৃষ্ণ সেবাশ্রম', unionName: 'শোলক ইউনিয়ন', presidentName: 'অঞ্জন বৈদ্য', qtyMt: Q, lsdName: L },
  { sl: 106, unoMemo: '৬৮৮', unoDate: '2026-10-06', doNo: '239579', doDate: '2026-10-15', projectNo: '১০৩', projectName: 'কুমার বাজার সার্বজনীন দূর্গা মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'শিশির কান্তী ব্রক্ষ্য', qtyMt: Q, lsdName: L },
  { sl: 107, unoMemo: '৬৫৬', unoDate: '2026-10-06', doNo: '239580', doDate: '2026-10-15', projectNo: '৭১', projectName: 'বিশ্বাস ভবন সার্বজনীন পূজা মন্দির', unionName: 'শোলক ইউনিয়ন', presidentName: 'হরিপদ বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 108, unoMemo: '৬৯৪', unoDate: '2026-10-06', doNo: '239581', doDate: '2026-10-15', projectNo: '১০৯', projectName: 'উজিরপুর হাসপাতাল রোডস্থ শ্রী শ্রী সার্বজনীন দুর্গা মন্দির।', unionName: 'উজিরপুর পৌরসভা', presidentName: 'সমীর কৃষ্ণ ঘোষ', qtyMt: Q, lsdName: L },
  { sl: 109, unoMemo: '৬১৯', unoDate: '2026-10-06', doNo: '239582', doDate: '2026-10-15', projectNo: '৩৪', projectName: 'শ্রী শ্রী রাধাগোবিন্দ ও দুর্গা মন্দির।', unionName: 'হারতা ইউনিয়ন', presidentName: 'গোপাল বিশ্বাস', qtyMt: Q, lsdName: L },
  { sl: 110, unoMemo: '৬৭৪', unoDate: '2026-10-06', doNo: '239583', doDate: '2026-10-15', projectNo: '৮৯', projectName: 'শিকারপুর বন্দর সার্বজনীন শ্রী শ্রী দুর্গা মন্দির।', unionName: 'শিকারপুর ইউনিয়ন', presidentName: 'প্রদীপ কুমার সাহা', qtyMt: Q, lsdName: L },
  { sl: 111, unoMemo: '৬৬০', unoDate: '2026-10-06', doNo: '240323', doDate: '2026-10-19', projectNo: '৭৫', projectName: 'মধ্য বড়াকোঠা কালী বাড়ী সার্বজনীন কালী ও দূর্গা মন্দির', unionName: 'বরাকোঠা ইউনিয়ন', presidentName: 'সুমন হালদার', qtyMt: Q, lsdName: L },
];

const ROW_BY_NORM_DO = new Map<string, GrPuja2026Row>();
const ROW_BY_NORM_PROJ = new Map<string, GrPuja2026Row>();
const ROWS_BY_NORM_UNO_MEMO = new Map<string, GrPuja2026Row[]>();

for (const row of GR_PUJA_2026_ROWS) {
  const nDo = normDoNo(row.doNo);
  if (nDo) ROW_BY_NORM_DO.set(nDo, row);
  const nProj = normDoNo(row.projectNo);
  if (nProj) ROW_BY_NORM_PROJ.set(nProj, row);
  const nUno = normMemoNo(row.unoMemo);
  if (nUno) {
    const arr = ROWS_BY_NORM_UNO_MEMO.get(nUno) || [];
    arr.push(row);
    ROWS_BY_NORM_UNO_MEMO.set(nUno, arr);
  }
}

function isBlankOrPlaceholderName(value: string | undefined, unionName?: string): boolean {
  const trimmed = String(value || '').trim();
  if (!trimmed) return true;
  if (/^[\u2014\u2013\-_.()—–\s]+$/.test(trimmed)) return true;
  if (['নেই', 'n/a', 'na', 'nil', 'none', 'null'].includes(trimmed.toLowerCase())) return true;
  if (unionName && unionsLikelyMatch(trimmed, unionName) && trimmed.length <= unionName.trim().length + 4) {
    return true;
  }
  return false;
}

function scoreCandidateRow(
  unionName: string | undefined,
  personName: string | undefined,
  unoMemo: string | undefined,
  row: GrPuja2026Row
): number {
  let score = 0;
  if (unoMemo && memosLikelyMatch(unoMemo, row.unoMemo)) score += 60;
  if (unionName && !isPlaceholderUnion(unionName) && unionsLikelyMatch(unionName, row.unionName)) {
    score += 30;
  }
  if (personName && !isBlankOrPlaceholderName(personName, unionName)) {
    if (namesLikelyMatch(personName, row.presidentName)) {
      score += 110;
    } else if (namesFuzzyMatch(personName, row.presidentName)) {
      score += 75;
    } else if (namesLikelyMatch(personName, row.projectName)) {
      score += 95;
    } else if (namesFuzzyMatch(personName, row.projectName)) {
      score += 65;
    }
  }
  return score;
}

/**
 * Matches existing 'জি আর' DOs, UNO suballocations, and DC Projects against the verified
 * 111 Durga Puja 2026 GR register entries (Ministry Memo ৪৫৯ / DC Memo ১০১২) and populates
 * projectNo, projectName, unionName, and presidentName/recipientName without altering
 * unrelated memos or adding phantom entries to an empty database.
 */
export function enrichGrPuja2026Database(db: AllocationDatabase): {
  db: AllocationDatabase;
  updatedCount: number;
} {
  const hasAnyGr =
    db.doIssues.some((d) => d.category === 'জি আর') ||
    db.unoSuballocations.some((u) => u.category === 'জি আর') ||
    db.projects.some((p) => p.category === 'জি আর');

  if (!hasAnyGr) {
    return { db, updatedCount: 0 };
  }

  let updatedCount = 0;
  const activeRowBySl = new Map<number, GrPuja2026Row>();
  const matchedDoItems: Array<{ doItem: DOIssue; row: GrPuja2026Row }> = [];

  // 1. Match DOIssue rows by DO number (exact 1-to-1)
  const doPatchById = new Map<string, Partial<DOIssue>>();
  for (const d of db.doIssues) {
    if (d.category !== 'জি আর') continue;
    const nDo = normDoNo(d.doNo);
    const row = nDo ? ROW_BY_NORM_DO.get(nDo) : undefined;
    if (!row) continue;

    matchedDoItems.push({ doItem: d, row });
    activeRowBySl.set(row.sl, row);

    const nextProjNo = row.projectNo;
    const nextProjName = row.projectName;
    const nextUnion =
      !d.unionName?.trim() || isPlaceholderUnion(d.unionName) || !unionsLikelyMatch(d.unionName, row.unionName)
        ? row.unionName
        : d.unionName;
    const nextRecipient = isBlankOrPlaceholderName(d.recipientName, d.unionName)
      ? row.presidentName
      : d.recipientName;
    const nextDcMemo = d.dcMemo?.trim() ? d.dcMemo : GR_PUJA_2026_DC_MEMO;
    const nextMinMemo = d.ministryMemo?.trim() ? d.ministryMemo : GR_PUJA_2026_MINISTRY_MEMO;
    const nextUnoMemo = d.unoMemo?.trim() ? d.unoMemo : row.unoMemo;

    if (
      d.projectNo !== nextProjNo ||
      d.projectName !== nextProjName ||
      d.unionName !== nextUnion ||
      d.recipientName !== nextRecipient ||
      d.dcMemo !== nextDcMemo ||
      d.ministryMemo !== nextMinMemo ||
      d.unoMemo !== nextUnoMemo
    ) {
      doPatchById.set(d.id, {
        projectNo: nextProjNo,
        projectName: nextProjName,
        unionName: nextUnion,
        recipientName: nextRecipient,
        dcMemo: nextDcMemo,
        ministryMemo: nextMinMemo,
        unoMemo: nextUnoMemo,
      });
    }
  }

  // 2. Match UNOSuballocation rows 1-to-1 to the 111 rows
  const grUnos = db.unoSuballocations.filter((u) => u.category === 'জি আর');
  const unoById = new Map<string, UNOSuballocation>();
  const unoByNormId = new Map<string, UNOSuballocation>();
  for (const u of grUnos) {
    unoById.set(u.id, u);
    const nid = normMemoNo(u.id);
    if (nid) unoByNormId.set(nid, u);
  }

  const unoIdToRow = new Map<string, GrPuja2026Row>();
  const usedRowSlsForUno = new Set<number>();

  // Pass 2a: Direct dealerAllocationId link from matched DOs
  // Skip overwriting if >1 distinct matched DOs share the exact same single UNOSuballocation (combined 1.200 MT entry)
  const unoRefCount = new Map<string, number>();
  for (const { doItem } of matchedDoItems) {
    if (!doItem.dealerAllocationId) continue;
    const u = unoById.get(doItem.dealerAllocationId) || unoByNormId.get(normMemoNo(doItem.dealerAllocationId));
    if (u) unoRefCount.set(u.id, (unoRefCount.get(u.id) || 0) + 1);
  }

  for (const { doItem, row } of matchedDoItems) {
    if (!doItem.dealerAllocationId) continue;
    const u = unoById.get(doItem.dealerAllocationId) || unoByNormId.get(normMemoNo(doItem.dealerAllocationId));
    if (!u) continue;
    if ((unoRefCount.get(u.id) || 0) > 1 && Math.abs((u.allocationQty || 0) - 0.6) > 0.15) {
      continue;
    }
    if (!unoIdToRow.has(u.id) && !usedRowSlsForUno.has(row.sl)) {
      unoIdToRow.set(u.id, row);
      usedRowSlsForUno.add(row.sl);
    }
  }

  // Pass 2b: UNOSuballocations with matching projectNo + DC memo 1012 (or Ministry memo 459)
  for (const u of grUnos) {
    if (unoIdToRow.has(u.id)) continue;
    if (u.dcMemo?.trim() && !memosLikelyMatch(u.dcMemo, GR_PUJA_2026_DC_MEMO)) continue;
    if (u.ministryMemo?.trim() && !memosLikelyMatch(u.ministryMemo, GR_PUJA_2026_MINISTRY_MEMO)) continue;
    const nProj = normDoNo(u.projectNo);
    if (!nProj) continue;
    const row = ROW_BY_NORM_PROJ.get(nProj);
    if (!row || usedRowSlsForUno.has(row.sl)) continue;
    const unionOk = isPlaceholderUnion(u.unionName) || unionsLikelyMatch(u.unionName, row.unionName);
    const hasMemoSignal =
      memosLikelyMatch(u.dcMemo, GR_PUJA_2026_DC_MEMO) ||
      memosLikelyMatch(u.ministryMemo, GR_PUJA_2026_MINISTRY_MEMO) ||
      memosLikelyMatch(u.unoMemo, row.unoMemo) ||
      activeRowBySl.has(row.sl);
    if (unionOk && hasMemoSignal) {
      unoIdToRow.set(u.id, row);
      usedRowSlsForUno.add(row.sl);
      activeRowBySl.set(row.sl, row);
    }
  }

  // Pass 2c: Match UNOSuballocations to matched DO rows that don't yet have a mapped UNO row
  for (const { doItem, row } of matchedDoItems) {
    if (usedRowSlsForUno.has(row.sl)) continue;
    let bestUno: UNOSuballocation | null = null;
    let bestScore = -1;
    for (const u of grUnos) {
      if (unoIdToRow.has(u.id)) continue;
      if (u.dcMemo?.trim() && !memosLikelyMatch(u.dcMemo, GR_PUJA_2026_DC_MEMO)) continue;
      if (u.ministryMemo?.trim() && !memosLikelyMatch(u.ministryMemo, GR_PUJA_2026_MINISTRY_MEMO)) continue;
      const unionOk = isPlaceholderUnion(u.unionName) || unionsLikelyMatch(u.unionName, row.unionName);
      if (!unionOk) continue;

      let sc = 0;
      if (u.unoMemo && memosLikelyMatch(u.unoMemo, row.unoMemo)) sc += 60;
      if (unionsLikelyMatch(u.unionName, row.unionName)) sc += 30;
      if (namesLikelyMatch(u.recipientName, doItem.recipientName) || namesLikelyMatch(u.recipientName, row.presidentName)) {
        sc += 110;
      } else if (namesFuzzyMatch(u.recipientName, doItem.recipientName) || namesFuzzyMatch(u.recipientName, row.presidentName)) {
        sc += 75;
      } else if (namesLikelyMatch(u.projectName, row.projectName)) {
        sc += 95;
      }
      if (Math.abs((u.allocationQty || 0) - row.qtyMt) <= 0.05) sc += 15;

      if (sc >= 100 && sc > bestScore) {
        bestScore = sc;
        bestUno = u;
      }
    }
    if (bestUno) {
      unoIdToRow.set(bestUno.id, row);
      usedRowSlsForUno.add(row.sl);
      if (!doItem.dealerAllocationId) {
        const existingPatch = doPatchById.get(doItem.id) || {};
        doPatchById.set(doItem.id, { ...existingPatch, dealerAllocationId: bestUno.id });
      }
    }
  }

  // Pass 2d: Remaining UNOSuballocations under DC memo 1012 / matching UNO memo -> score against unused rows
  for (const u of grUnos) {
    if (unoIdToRow.has(u.id)) continue;
    if (u.dcMemo?.trim() && !memosLikelyMatch(u.dcMemo, GR_PUJA_2026_DC_MEMO)) continue;
    if (u.ministryMemo?.trim() && !memosLikelyMatch(u.ministryMemo, GR_PUJA_2026_MINISTRY_MEMO)) continue;
    const hasRelevantMemo =
      memosLikelyMatch(u.dcMemo, GR_PUJA_2026_DC_MEMO) ||
      Boolean(u.unoMemo && ROWS_BY_NORM_UNO_MEMO.has(normMemoNo(u.unoMemo)));
    if (!hasRelevantMemo) continue;

    let bestRow: GrPuja2026Row | null = null;
    let bestScore = -1;
    for (const row of GR_PUJA_2026_ROWS) {
      if (usedRowSlsForUno.has(row.sl)) continue;
      const sc = scoreCandidateRow(u.unionName, u.recipientName, u.unoMemo, row);
      if (sc >= 95 && sc > bestScore) {
        bestScore = sc;
        bestRow = row;
      }
    }
    if (bestRow) {
      unoIdToRow.set(u.id, bestRow);
      usedRowSlsForUno.add(bestRow.sl);
      activeRowBySl.set(bestRow.sl, bestRow);
    }
  }

  // Apply patches to DOIssue[]
  const nextDoIssues: DOIssue[] = db.doIssues.map((d) => {
    const patch = doPatchById.get(d.id);
    if (!patch) return d;
    updatedCount += 1;
    return { ...d, ...patch };
  });

  // Apply patches to UNOSuballocation[]
  const nextUnoSubs: UNOSuballocation[] = db.unoSuballocations.map((u) => {
    const row = unoIdToRow.get(u.id);
    if (!row) return u;

    const nextProjNo = row.projectNo;
    const nextProjName = row.projectName;
    const nextUnion =
      !u.unionName?.trim() || isPlaceholderUnion(u.unionName)
        ? row.unionName
        : u.unionName;
    const nextRecipient = isBlankOrPlaceholderName(u.recipientName, u.unionName)
      ? row.presidentName
      : u.recipientName;
    const nextDcMemo = u.dcMemo?.trim() ? u.dcMemo : GR_PUJA_2026_DC_MEMO;
    const nextMinMemo = u.ministryMemo?.trim() ? u.ministryMemo : GR_PUJA_2026_MINISTRY_MEMO;
    const nextUnoMemo = u.unoMemo?.trim() ? u.unoMemo : row.unoMemo;

    if (
      u.projectNo === nextProjNo &&
      u.projectName === nextProjName &&
      u.unionName === nextUnion &&
      u.recipientName === nextRecipient &&
      u.dcMemo === nextDcMemo &&
      u.ministryMemo === nextMinMemo &&
      u.unoMemo === nextUnoMemo
    ) {
      return u;
    }
    updatedCount += 1;
    return {
      ...u,
      projectNo: nextProjNo,
      projectName: nextProjName,
      unionName: nextUnion,
      recipientName: nextRecipient,
      dcMemo: nextDcMemo,
      ministryMemo: nextMinMemo,
      unoMemo: nextUnoMemo,
    };
  });

  // 3. Match & enrich existing ProjectEntry rows, and ensure active Puja projects exist in db.projects
  const usedRowSlsForProj = new Set<number>();
  const existingProjectByNormNo = new Map<string, ProjectEntry>();
  const nextProjects: ProjectEntry[] = db.projects.map((p) => {
    if (p.category !== 'জি আর') return p;
    if (p.dcMemo?.trim() && !memosLikelyMatch(p.dcMemo, GR_PUJA_2026_DC_MEMO)) return p;

    let row: GrPuja2026Row | undefined;
    const nProj = normDoNo(p.projectNo);
    if (nProj) {
      const cand = ROW_BY_NORM_PROJ.get(nProj);
      if (cand && !usedRowSlsForProj.has(cand.sl)) {
        const unionOk = isPlaceholderUnion(p.unionName) || unionsLikelyMatch(p.unionName, cand.unionName);
        if (unionOk || activeRowBySl.has(cand.sl) || memosLikelyMatch(p.dcMemo, GR_PUJA_2026_DC_MEMO)) {
          row = cand;
        }
      }
    }
    if (!row && memosLikelyMatch(p.dcMemo, GR_PUJA_2026_DC_MEMO)) {
      let best: GrPuja2026Row | undefined;
      let bestSc = -1;
      for (const cand of GR_PUJA_2026_ROWS) {
        if (usedRowSlsForProj.has(cand.sl)) continue;
        const sc = scoreCandidateRow(p.unionName, p.presidentName || p.projectName, undefined, cand);
        if (sc >= 95 && sc > bestSc) {
          bestSc = sc;
          best = cand;
        }
      }
      row = best;
    }
    if (!row) return p;

    usedRowSlsForProj.add(row.sl);
    activeRowBySl.set(row.sl, row);

    const nextProjNo = row.projectNo;
    const nextProjName = row.projectName;
    const nextUnion =
      !p.unionName?.trim() || isPlaceholderUnion(p.unionName)
        ? row.unionName
        : p.unionName;
    const nextPresident = isBlankOrPlaceholderName(p.presidentName, p.unionName)
      ? row.presidentName
      : p.presidentName;
    const nextDcMemo = p.dcMemo?.trim() ? p.dcMemo : GR_PUJA_2026_DC_MEMO;

    const updatedProj: ProjectEntry =
      p.projectNo === nextProjNo &&
      p.projectName === nextProjName &&
      p.unionName === nextUnion &&
      p.presidentName === nextPresident &&
      p.dcMemo === nextDcMemo
        ? p
        : {
            ...p,
            projectNo: nextProjNo,
            projectName: nextProjName,
            unionName: nextUnion,
            presidentName: nextPresident,
            dcMemo: nextDcMemo,
          };

    if (updatedProj !== p) updatedCount += 1;
    existingProjectByNormNo.set(normDoNo(updatedProj.projectNo), updatedProj);
    return updatedProj;
  });

  // Upsert ProjectEntry for active matched DO/UNO rows that don't yet have a ProjectEntry in db.projects
  // (keeps GR_Project tab, findProjectForUno, and Step 2 Project list complete without disturbing DBs with no matching entries)
  const matchedUnoBySl = new Map<number, UNOSuballocation>();
  for (const u of nextUnoSubs) {
    const r = unoIdToRow.get(u.id);
    if (r) matchedUnoBySl.set(r.sl, u);
  }
  const has1012DcOrUno =
    db.dcAllocations.some(
      (dc) => dc.category === 'জি আর' && memosLikelyMatch(dc.dcMemo, GR_PUJA_2026_DC_MEMO)
    ) || matchedUnoBySl.size > 0;

  if (has1012DcOrUno && activeRowBySl.size > 0) {
    for (const [sl, row] of activeRowBySl.entries()) {
      const nProj = normDoNo(row.projectNo);
      if (!nProj || existingProjectByNormNo.has(nProj)) continue;
      // Only create a companion ProjectEntry if there is already a matching UNO suballocation in db
      // (so any remaining pending allocation math in Step 2 is preserved accurately)
      const linkedUno = matchedUnoBySl.get(sl);
      if (!linkedUno) continue;

      const synthesized: ProjectEntry = {
        id: `proj-gr-1012-${nProj}`,
        category: 'জি আর',
        dcMemo: linkedUno.dcMemo?.trim() || GR_PUJA_2026_DC_MEMO,
        projectNo: row.projectNo,
        projectName: row.projectName,
        presidentName: isBlankOrPlaceholderName(linkedUno.recipientName, linkedUno.unionName)
          ? row.presidentName
          : linkedUno.recipientName,
        unionName: !isPlaceholderUnion(linkedUno.unionName) ? linkedUno.unionName : row.unionName,
        allocationQty: linkedUno.allocationQty || row.qtyMt,
        createdAt: linkedUno.createdAt || `${row.unoDate}T00:00:00.000Z`,
      };
      nextProjects.push(synthesized);
      existingProjectByNormNo.set(nProj, synthesized);
      updatedCount += 1;
    }
  }

  if (updatedCount === 0) {
    return { db, updatedCount: 0 };
  }

  return {
    db: {
      ...db,
      doIssues: nextDoIssues,
      unoSuballocations: nextUnoSubs,
      projects: nextProjects,
    },
    updatedCount,
  };
}
