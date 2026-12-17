import React from 'react';
import type { OfficerProfileSettings } from '../types/allocation';
import {
  accNum,
  formatInrBn,
  moneyTakaPaisaCells,
  takaInWordsBn,
} from '../shared/accountsEngine';
import { bnToEnDigits, toBnDigits } from '../shared/bnUtils';
import type { FrozenTr21Payload } from '../shared/officialArchiveUtils';
import { OfficialDualLogoHeader } from './OfficialDualLogoHeader';
import { useUnsignedReport } from '../shared/unsignedReportContext';

export interface Tr21A4PagesProps {
  data: FrozenTr21Payload;
  officer?: OfficerProfileSettings;
  hostRef?: React.RefObject<HTMLDivElement | null>;
}

export const Tr21A4Pages: React.FC<Tr21A4PagesProps> = ({ data, officer, hostRef }) => {
  const isUnsigned = useUnsignedReport();
  const ocDigits = bnToEnDigits(data.officeId || '').replace(/\D/g, '').slice(0, 7);
  const grossTkPs = moneyTakaPaisaCells(data.grossTotal);
  const dedTkPs = moneyTakaPaisaCells(data.dedTotal);
  const payTkPs = moneyTakaPaisaCells(data.payableTotal);

  const allocRows: Array<{ label: string; v: number }> = [
    { label: '১। শেষ বিলের নিট মোট আনীত', v: data.prevBillNet },
    {
      label: `২। শেষ বিলের পরে নতুন বরাদ্দ (স্মারক নং ${data.extraRef || '........'})`,
      v: accNum(data.extra),
    },
    {
      label: `৩। শেষ বিলের পরে সমর্পণ / সারেন্ডার (স্মারক নং ${data.reduceRef || '........'})`,
      v: accNum(data.reduce),
    },
    { label: '৪। নিট মোট (১+২-৩)', v: data.netBudgetTotal },
  ];

  const expRows: Array<{ label: string; v: number }> = [
    { label: '১। শেষ বিলের মোট ব্যয় আনীত (+)', v: accNum(data.prev) },
    { label: '২। বর্তমান বিলের জড়িত টাকা (+)', v: data.grossTotal },
    { label: '৩। প্রযোজ্য ক্ষেত্রে (+)', v: accNum(data.purta) },
    { label: '৪। মোট ব্যয় (১+২+৩)', v: data.cumExpTotal },
  ];

  // Suppress unused import lint if formatInrBn is referenced only indirectly
  void formatInrBn;

  return (
    <div
      ref={hostRef}
      className="official-print-pages-host flex flex-col items-center gap-5 min-w-[210mm]"
    >
      {/* PAGE 1 */}
      <div className="official-a4-page official-a4-page--portrait bg-white w-[210mm] min-h-[296.8mm] px-[10.5mm] py-[7mm] text-black flex flex-col text-[12px] leading-[1.45] shadow-md">
        {officer?.showLogosInReports !== false &&
        (officer?.leftLogoUrl || officer?.rightLogoUrl) ? (
          <OfficialDualLogoHeader officer={officer} mode="report" className="mb-1">
            <div className="text-center leading-tight">
              <div className="text-[11px]">টি. আর. ফরম নং ২১ (এস, আর ১৮৩ দ্রষ্টব্য)</div>
              <div className="text-[19px] font-semibold">
                ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল
              </div>
            </div>
          </OfficialDualLogoHeader>
        ) : (
          <div className="relative text-center min-h-[38px]">
            <div className="absolute left-0 top-0 text-left text-[11.5px] leading-[1.25]">
              টি. আর. ফরম নং ২১
              <br />
              (এস, আর ১৮৩ দ্রষ্টব্য)
            </div>
            <div className="text-[19px] font-semibold px-[140px]">
              ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল
            </div>
          </div>
        )}

        <div className="text-center mt-1">
          দপ্তর{' '}
          <span className="inline-block border-b border-dotted border-black px-2 min-w-[300px] text-center">
            {data.office}
          </span>
        </div>

        <div className="flex justify-between items-center mt-2.5 whitespace-nowrap gap-2">
          <span className="inline-flex items-center">
            প্রাতিষ্ঠানিক/ অপারেশন কোড *{' '}
            <span className="inline-flex ml-1.5">
              {Array.from({ length: 7 }, (_, i) => (
                <span
                  key={i}
                  className="inline-block w-[22px] h-[22px] border border-black border-l-0 first:border-l text-center leading-[20px] font-bold"
                >
                  {ocDigits[i] ? toBnDigits(ocDigits[i]) : ''}
                </span>
              ))}
            </span>
          </span>
          <span>
            টোকেন নং{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[100px] text-center">
              {toBnDigits(data.token)}
            </span>{' '}
            তারিখ{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[95px] text-center">
              {toBnDigits(data.tokenDate)}
            </span>
          </span>
        </div>

        <div className="flex justify-between items-center mt-2 whitespace-nowrap gap-2">
          <span>
            ভাউচার নং{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[90px] text-center">
              {toBnDigits(data.voucher)}
            </span>
          </span>
          <span>
            তারিখ{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[85px] text-center">
              {toBnDigits(data.voucherDate)}
            </span>
          </span>
          <span>
            টিআইএন নং{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[100px] text-center">
              {toBnDigits(data.tin)}
            </span>
          </span>
          <span>
            বিআইএন নং{' '}
            <span className="inline-block border-b border-dotted border-black px-1.5 min-w-[90px] text-center">
              {toBnDigits(data.bin)}
            </span>
          </span>
        </div>

        {/* Main Bill Table */}
        <table className="w-full border-collapse border border-black mt-2 flex-1">
          <thead>
            <tr className="text-center font-semibold">
              <th className="border border-black py-1 px-1.5 w-[21.3%]">অর্থনৈতিক কোড</th>
              <th className="border border-black py-1 px-1.5 w-[45.5%]">বিবরণ</th>
              <th className="border border-black py-1 px-1.5 w-[25.4%]">টাকার পরিমাণ</th>
              <th className="border border-black py-1 px-1.5 w-[7.8%]">পয়সা</th>
            </tr>
          </thead>
          <tbody>
            <tr className="align-top">
              <td className="border-r border-black px-1.5 py-1 text-center">
                {toBnDigits(data.code)}
              </td>
              <td className="border-r border-black px-1.5 py-1 font-bold">{data.title}</td>
              <td className="border-r border-black px-1.5 py-1" />
              <td className="px-1.5 py-1" />
            </tr>
            {data.items.map((it, i) => {
              const [tk, ps] = moneyTakaPaisaCells(accNum(it.amt));
              return (
                <tr key={i} className="align-top">
                  <td className="border-r border-black px-1.5 py-0.5" />
                  <td className="border-r border-black px-1.5 py-0.5 whitespace-pre-wrap">
                    {it.desc}
                  </td>
                  <td className="border-r border-black px-1.5 py-0.5 text-right tabular-nums">
                    {tk}
                  </td>
                  <td className="px-1.5 py-0.5 text-right tabular-nums">{ps}</td>
                </tr>
              );
            })}
            <tr className="h-[110px]">
              <td className="border-r border-black" />
              <td className="border-r border-black" />
              <td className="border-r border-black" />
              <td />
            </tr>

            <tr className="border-t border-black font-bold">
              <td colSpan={2} className="border-r border-black px-2 py-1 text-right">
                মোট টাকা (ক)
              </td>
              <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                {grossTkPs[0]}
              </td>
              <td className="px-1.5 py-1 text-right tabular-nums">{grossTkPs[1]}</td>
            </tr>

            <tr className="border-t border-black">
              <td colSpan={4} className="px-2 py-1 font-bold">
                কর্তন ও পরিশোধ
              </td>
            </tr>

            {data.deds.map((d, i) => {
              const amt = accNum(d.amt);
              const [tk, ps] = moneyTakaPaisaCells(amt);
              return (
                <tr key={i} className="border-t border-black">
                  <td className="border-r border-black p-0">
                    <div className="flex items-stretch min-h-[22px]">
                      <span className="w-[22%] border-r border-black flex items-center justify-center">
                        <span className="inline-block w-[12px] h-[12px] border border-black text-[10px] leading-[10px] text-center">
                          {amt > 0 ? '✓' : ''}
                        </span>
                      </span>
                      <span className="flex-1 text-center py-0.5 px-1">
                        {d.code ? toBnDigits(d.code) : ''}
                      </span>
                    </div>
                  </td>
                  <td className="border-r border-black px-1.5 py-0.5">{d.name}</td>
                  <td className="border-r border-black px-1.5 py-0.5 text-right tabular-nums">
                    {tk}
                  </td>
                  <td className="px-1.5 py-0.5 text-right tabular-nums">{ps}</td>
                </tr>
              );
            })}

            <tr className="border-t border-black font-bold">
              <td colSpan={2} className="border-r border-black px-2 py-1 text-right">
                কর্তন ও পরিশোধ বাবদ মোট আদায় (খ)
              </td>
              <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                {dedTkPs[0]}
              </td>
              <td className="px-1.5 py-1 text-right tabular-nums">{dedTkPs[1]}</td>
            </tr>

            <tr className="border-t border-black font-bold">
              <td className="border-r border-black p-0">
                <div className="flex items-stretch min-h-[22px]">
                  <span className="w-[22%] border-r border-black flex items-center justify-center">
                    <span className="inline-block w-[12px] h-[12px] border border-black text-[10px] leading-[10px] text-center">
                      {data.payableTotal > 0 ? '✓' : ''}
                    </span>
                  </span>
                  <span className="flex-1 text-center py-0.5 px-1">
                    {toBnDigits('8172108')}
                  </span>
                </div>
              </td>
              <td className="border-r border-black px-1.5 py-1">প্রদেয় বিল (ক-খ)</td>
              <td className="border-r border-black px-1.5 py-1 text-right tabular-nums">
                {payTkPs[0]}
              </td>
              <td className="px-1.5 py-1 text-right tabular-nums">{payTkPs[1]}</td>
            </tr>

            <tr className="border-t border-black">
              <td colSpan={4} className="px-2 py-1">
                <strong>টাকা (কথায়):</strong> {takaInWordsBn(data.payableTotal)}
              </td>
            </tr>
          </tbody>
        </table>

        {/* Page 1 Certificates */}
        <div className="mt-2 space-y-1 text-[11px] leading-[1.45] text-justify">
          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">১।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে, জনস্বার্থে এই ব্যয় অপরিহার্য ছিল। আমি আরও প্রত্যয়ন করছি যে,
              আমার জানা ও বিশ্বাস মতে, এই বিলে উল্লেখিত প্রদত্ত অর্থ নিম্নবর্ণিত ক্ষেত্র ব্যতীত প্রকৃত
              প্রাপককে প্রদান করা হয়েছে, তবে স্থায়ী অগ্রিমের টাকা অপেক্ষা দায় বেশি হওয়ায়, অবশিষ্ট
              পাওনা এই বিলে দাবিকৃত টাকা প্রাপ্তির পর প্রদান করা হবে। আমি যথাসম্ভব সকল ভাউচার
              গ্রহণ করেছি এবং সেগুলো এমনভাবে বাতিল করা হয়েছে যেন পুনরায় ব্যবহার করা না যায়।
              ২৫ টাকার সকল ঊর্ধ্বের ভাউচারসমূহ এমনভাবে সংরক্ষণ করা হয়েছে, যেন প্রয়োজনমত ৩
              বৎসরের মধ্যে এগুলো পেশ করা যায়। সকল পূর্ত কর্মের বিল এর সঙ্গে সংযুক্ত করা হলো।
            </div>
          </div>
          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">২।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে, যে সকল দ্রব্যের জন্য স্টোর অ্যাকাউন্টস সংরক্ষণ করা হয় সে সব
              দ্রব্যাদি স্টক রেজিস্টারে অন্তর্ভুক্ত করা হয়েছে।
            </div>
          </div>
          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">৩।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে, যে সব দ্রব্যাদি ক্রয়ের বিল পেশ করা হয়েছে, সে সব দ্রব্যের পরিমাণ
              সঠিক গুণগতমান ভাল, যে দরে ক্রয় করা হয়েছে, তা বাজার দরের অধিক নয়, এবং কার্যাদেশ বা
              চালান (ইনভয়েস)-এর যথাস্থানে লিপিবদ্ধ করা হয়েছে, যাতে একই দ্রব্যের জন্য দ্বিতীয়বার
              (ডুপ্লিকেট) অর্থ প্রদান এড়ানো যায়।
            </div>
          </div>
        </div>

        <div className="text-right text-[11px] mt-1">[অপর পৃষ্ঠা দ্রষ্টব্য]</div>

        <div className="mt-auto pt-1 text-[10px] leading-[1.35]">
          <div className="border-t border-black w-[36%] mb-1" />
          <em>
            * প্রতিষ্ঠানের ক্ষেত্রে ০৬ ডিজিট এবং বিশেষ কার্যক্রম/ প্রজেক্ট/ স্কিম -এর ক্ষেত্রে সাত (০৭)
            ডিজিটের কোড ব্যবহার করতে হবে।
          </em>
          <br />
          <em>
            <strong>বি: দ্র:-</strong> ক্রয়, সরবরাহ ও সেবা বাবদ ব্যয়ের বিল দাখিলের ক্ষেত্রে একটি
            নির্দিষ্ট অর্থনৈতিক কোডে অর্থ দাবি করতে হবে।
          </em>
        </div>
      </div>

      {/* PAGE 2 */}
      <div className="official-a4-page official-a4-page--portrait bg-white w-[210mm] min-h-[296.8mm] px-[10.5mm] py-[7mm] text-black flex flex-col text-[12px] leading-[1.45] shadow-md">
        <div className="text-center text-[14px] mb-1">২</div>

        <div className="space-y-1.5 text-[11.5px] leading-[1.5]">
          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">৪।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে-
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(ক)</span>
                <div>
                  এই বিলে দাবিকৃত প্রকৃত পরিবহণ ভাড়া দেওয়া হয়েছে এবং এটি অপরিহার্য ছিল এবং ভাড়ার
                  হার প্রচলিত যানবাহন ভাড়ার হারের মধ্যেই; এবং
                </div>
              </div>
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(খ)</span>
                <div>
                  সংশ্লিষ্ট সরকারি কর্মচারী সাধারণ বিধিবলে এই ভ্রমণের জন্য ব্যয় প্রাপ্য হন না, এবং
                  এর অতিরিক্ত কোন বিশেষ পারিশ্রমিক, এই দায়িত্ব পালনের জন্য প্রাপ্য হবেন না।
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">৫।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে, যে সকল অধস্তন কর্মচারীর বেতন এই বিলে দাবি করা হয়েছে তারা ঐ
              সময়ে প্রকৃতই সরকারি কাজে নিয়োজিত ছিলেন (এস, আর, ১৭১)।
            </div>
          </div>

          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">৬।</span>
            <div>
              প্রত্যয়ন করা যাচ্ছে যে-
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(ক)</span>
                <div>মনিহারি দ্রব্য বা স্ট্যাম্প বাবদ ২০ টাকার অধিক কোন ক্রয় স্থানীয়ভাবে হয়নি।</div>
              </div>
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(খ)</span>
                <div>ব্যক্তিগত কাজে ব্যবহৃত তাঁবু বহনের কোন ব্যয় এই বিলে অন্তর্ভুক্ত হয়নি।</div>
              </div>
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(গ)</span>
                <div>আবাসিক ভবনে ব্যবহৃত কোন বিদ্যুৎ বাবদ ব্যয় এই বিলে অন্তর্ভুক্ত হয়নি।</div>
              </div>
              <div className="flex gap-1.5 ml-3 mt-0.5">
                <span className="w-6 shrink-0">(ঘ)</span>
                <div>
                  এই বৎসরে প্রসেস প্রদত্ত পারিতোষিক টাকা{' '}
                  <span className="inline-block border-b border-dotted border-black px-2 min-w-[140px] text-center">
                    {data.reward ? toBnDigits(data.reward) : ''}
                  </span>{' '}
                  (যা গত ৩ বৎসরের জরিমানা বাবদ প্রাপ্ত গড় টাকার সামান্য অধিক হবে না)।
                </div>
              </div>
            </div>
          </div>

          <div className="flex gap-1.5">
            <span className="w-5 shrink-0">৭।</span>
            <div>
              যার নামে চেক ইস্যু করা হবে (প্রযোজ্য ক্ষেত্রে){' '}
              <span className="inline-block border-b border-dotted border-black px-2 min-w-[330px] text-center font-bold">
                {data.payee}
              </span>
            </div>
          </div>
        </div>

        {/* Signatory Grid */}
        {!isUnsigned && (
          <div className="grid grid-cols-2 gap-x-8 my-3 ml-3 text-[11.5px] leading-[24px]">
            <div>
              <div>* নিয়ন্ত্রণকারী/প্রতিস্বাক্ষরকারী কর্মকর্তার স্বাক্ষর</div>
              <div className="border-b border-dotted border-black h-4 w-[90%] mb-1" />
              <div>
                নাম <span className="inline-block border-b border-dotted border-black w-[210px]" />
              </div>
              <div>
                পদবী <span className="inline-block border-b border-dotted border-black w-[210px]" />
              </div>
              <div className="mt-2">সিল</div>
              <div>
                স্থান <span className="inline-block border-b border-dotted border-black w-[210px]" />
              </div>
              <div>
                তারিখ <span className="inline-block border-b border-dotted border-black w-[195px]" />
              </div>
            </div>

            <div>
              <div>
                বুঝে পেয়েছি{' '}
                <span className="inline-block border-b border-dotted border-black w-[220px]" />
              </div>
              <div>
                আয়ন কর্মকর্তার স্বাক্ষর{' '}
                <span className="inline-block border-b border-dotted border-black w-[170px]" />
              </div>
              <div>
                নাম{' '}
                <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                  {data.signName}
                </span>
              </div>
              <div>
                পদবী{' '}
                <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                  {data.signDesig}
                </span>
              </div>
              <div className="mt-2">সিল</div>
              <div>
                স্থান{' '}
                <span className="inline-block border-b border-dotted border-black w-[215px] text-center">
                  {data.signPlace}
                </span>
              </div>
              <div>
                তারিখ <span className="inline-block border-b border-dotted border-black w-[200px]" />
              </div>
            </div>
          </div>
        )}

        {/* Allocation vs Expenditure Small Tables */}
        <div className="grid grid-cols-2 gap-6 mt-1 text-[11.5px]">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[58%]">
                  বরাদ্দের হিসাব
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[28%]">
                  টাকা
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[14%]">
                  পয়সা
                </th>
              </tr>
            </thead>
            <tbody>
              {allocRows.map((row, idx) => {
                const [tk, ps] = moneyTakaPaisaCells(row.v);
                return (
                  <tr key={idx}>
                    <td className="border border-black px-1.5 py-1">{row.label}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                      {tk}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                      {ps}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[58%]">
                  ব্যয়ের হিসাব
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[28%]">
                  টাকা
                </th>
                <th className="border border-black px-1.5 py-1 text-center font-normal w-[14%]">
                  পয়সা
                </th>
              </tr>
            </thead>
            <tbody>
              {expRows.map((row, idx) => {
                const [tk, ps] = moneyTakaPaisaCells(row.v);
                return (
                  <tr key={idx}>
                    <td className="border border-black px-1.5 py-1">{row.label}</td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                      {tk}
                    </td>
                    <td className="border border-black px-1.5 py-1 text-right tabular-nums">
                      {ps}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="border-t border-black my-3" />

        <div className="text-center text-[13.5px] font-semibold mb-1">
          হিসাবরক্ষণ অফিসে ব্যবহারের জন্য
        </div>

        <div className="whitespace-nowrap mb-1.5">
          প্রদানের জন্য পাস করা হল, টাকা{' '}
          <span className="inline-block border-b border-dotted border-black w-[210px]" /> কথায়{' '}
          <span className="inline-block border-b border-dotted border-black w-[260px]" />
        </div>

        {!isUnsigned && (
          <div className="grid grid-cols-3 gap-5 mt-2 text-[11.5px] leading-[22px]">
            <div>
              <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
              <div>অডিটর (স্বাক্ষর)</div>
              <div>
                নাম <span className="inline-block border-b border-dotted border-black w-[140px]" />
              </div>
              <div>
                তাং <span className="inline-block border-b border-dotted border-black w-[125px]" />
              </div>
              <div>সিল</div>
            </div>
            <div>
              <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
              <div>সুপার (স্বাক্ষর)</div>
              <div>
                নাম <span className="inline-block border-b border-dotted border-black w-[140px]" />
              </div>
              <div>
                তাং <span className="inline-block border-b border-dotted border-black w-[140px]" />
              </div>
              <div>সিল</div>
              <div className="mt-2">
                চেক নং <span className="inline-block border-b border-dotted border-black w-[160px]" />
              </div>
            </div>
            <div>
              <div>নিরীক্ষা ও হিসাবরক্ষণ অফিসার (স্বাক্ষর)</div>
              <div>
                নাম <span className="inline-block border-b border-dotted border-black w-[160px]" />
              </div>
              <div>
                তাং <span className="inline-block border-b border-dotted border-black w-[160px]" />
              </div>
              <div>
                সিল <span className="inline-block border-b border-dotted border-black w-[140px]" />
              </div>
              <div className="mt-2">
                তারিখ <span className="inline-block border-b border-dotted border-black w-[140px]" />
              </div>
              <div className="border-t border-black w-[100px] mt-3 mb-0.5" />
              <div>চেক প্রদানকারীর স্বাক্ষর</div>
              <div>
                নাম <span className="inline-block border-b border-dotted border-black w-[180px]" />
              </div>
              <div>
                তাং <span className="inline-block border-b border-dotted border-black w-[145px]" />
              </div>
              <div>সিল</div>
            </div>
          </div>
        )}

        <div className="mt-auto text-[10px] leading-[1.35]">
          <div className="border-t border-black w-[36%] mb-1" />
          * কেবলমাত্র প্রযোজ্য ক্ষেত্রে
          <br />
          বি: দ্র:- এটি স্পষ্টভাবে স্মরণ রাখতে হবে যে, বরাদ্দের অতিরিক্ত ব্যয়ের জন্য আয়ন কর্মকর্তা
          ব্যক্তিগতভাবে দায়ী থাকবেন। বরাদ্দের অতিরিক্ত ব্যয়ের বিপরীতে যদি তিনি অতিরিক্ত বরাদ্দ মঞ্জুর
          করতে না পারেন, তবে অতিরিক্ত ব্যয়িত অর্থ তাঁর ব্যক্তিগত ভাতাদি হতে আদায় করা হবে।
        </div>
      </div>
    </div>
  );
};
