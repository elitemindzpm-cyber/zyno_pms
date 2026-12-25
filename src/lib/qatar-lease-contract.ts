import { kvStore } from "@/lib/kv-store";
/**
 * QATAR BILINGUAL LEASE CONTRACT TEMPLATE (عقد إيجار ثنائي اللغة - دولة قطر)
 * 
 * Source of Truth: State of Qatar Standard Bilingual Tenancy Contract (IMG_0001.pdf / Wakara flat no.04.docx)
 * Header Page 1: Official Al Ameen Enterprises Letterhead Banner (Full width 100%, edge-to-edge)
 * Header Page 2+: Official Al Ameen Golden Key Logo positioned on right (Image 2)
 * Layout: Standard Authentic 4-Page A4 Contract:
 *   - Page 1: Letterhead, Title, Preamble, Clauses 1 - 5
 *   - Page 2: Header Logo, Clauses 6 - 13
 *   - Page 3: Header Logo, Clauses 14 - 17
 *   - Page 4: Header Logo, Clauses 18 - 22, Agreement text, Side-by-side Signature & Stamp Blocks
 * All pages have comfortable font sizing & line heights so each page is naturally balanced without large empty gaps.
 */

import { LEASE_WORDING_FIELDS } from './lease-wording';
import {
  AL_AMEEN_PAGE1_HEADER_BASE64,
  AL_AMEEN_PAGE2_PLUS_HEADER_BASE64,
  AL_AMEEN_HEADER_BANNER_BASE64
} from './header-banner-base64';

export interface LeaseContractData {
  contractNumber?: string;
  contractDate?: string;
  contractDateAr?: string;
  
  // Landlord Information
  landlordNameEn?: string;
  landlordNameAr?: string;
  landlordPoBox?: string;
  landlordAddressEn?: string;
  landlordAddressAr?: string;
  landlordPhone?: string;
  landlordEmail?: string;
  
  // Tenant Information
  tenantNameEn?: string;
  tenantNameAr?: string;
  tenantQid?: string;
  tenantPoBox?: string;
  tenantAddressEn?: string;
  tenantAddressAr?: string;
  tenantMobile?: string;
  tenantEmail?: string;
  tenantNationalityEn?: string;
  tenantNationalityAr?: string;
  occupancyConditionEn?: string;
  occupancyConditionAr?: string;
  
  // Property Information
  bedroomCount?: string | number;
  bedroomCountAr?: string | number;
  furnishingStatusEn?: string;
  furnishingStatusAr?: string;
  propertyUnitNumber?: string;
  electricityNumber?: string;
  waterNumber?: string;
  zoneEn?: string;
  zoneAr?: string;
  streetNameEn?: string;
  streetNameAr?: string;
  streetNumber?: string;
  buildingNumber?: string;
  propertyAddressEn?: string;
  propertyAddressAr?: string;
  propertyCode?: string;
  unitCode?: string;
  
  // Financial Information
  currency?: string;
  currencyAr?: string;
  monthlyRent?: number;
  monthlyRentWordsEn?: string;
  monthlyRentWordsAr?: string;
  currentChequeCount?: number;
  postDatedChequeCount?: number;
  postDatedChequeCountAr?: string;
  securityDepositMonthsEn?: string;
  depositClauseEn?: string;
  depositClauseAr?: string;
  securityDepositMonthsAr?: string;
  securityDepositAmount?: number;
  depositReceivedAmount?: number;
  landlordSignNameEn?: string;
  landlordSignNameAr?: string;
  tenantSignNameEn?: string;
  tenantSignNameAr?: string;
  rentPaymentGracePeriodDaysEn?: string;
  postDatedChequeCountEn?: string;
  // Terms agreed on the lease record (printed as "Additional Terms" when present)
  penaltiesEn?: string;
  maintenanceResponsibilityEn?: string;
  utilityResponsibilityEn?: string;
  parkingDetailsEn?: string;
  specialConditionsEn?: string;
  electricityWaterDeposit?: number;
  electricityWaterDepositWordsEn?: string;
  electricityWaterDepositWordsAr?: string;
  
  // Term & Duration
  leaseDurationWordsEn?: string;
  leaseDurationWordsAr?: string;
  leaseStartDate?: string;
  leaseStartDateAr?: string;
  leaseEndDate?: string;
  leaseEndDateAr?: string;
  leaseMonthsCount?: number;
  
  // Terms & Conditions Variables
  renewalNoticePeriodDays?: number;
  renewalNoticePeriodDaysAr?: string;
  inventoryReferenceEn?: string;
  inventoryReferenceAr?: string;
  rentPaymentGracePeriodDays?: number;
  rentPaymentGracePeriodDaysAr?: string;
  landlordTerminationNoticePeriodEn?: string;
  landlordTerminationNoticePeriodAr?: string;
  governingLawEn?: string;
  governingLawAr?: string;
  jurisdictionEn?: string;
  jurisdictionAr?: string;
  earlyVacationNoticePeriodEn?: string;
  earlyVacationNoticePeriodAr?: string;
  earlyVacationCompensationEn?: string;
  earlyVacationCompensationAr?: string;
  petPolicyEn?: string;
  petPolicyAr?: string;
  specialConditionsAr?: string;
  /** Print the "Additional Terms" block. Defaults to true. */
  showAdditionalTerms?: boolean;
  /** Deposit already held (renewal / carried forward): printed as "already received". */
  depositAlreadyReceived?: boolean;
  /** Extra deposit still to collect, e.g. when the tenant moves to a higher-rent unit. */
  depositBalanceDue?: number;

  // Rent-Free Concession & 13-Month Term Support
  hasRentFree?: boolean;
  rentFreeDays?: number;
  rentFreePosition?: string;
  
  // Signatures
  landlordSignatureDate?: string;
  landlordSignatureDateAr?: string;
  tenantSignatureDate?: string;
  tenantSignatureDateAr?: string;
}

// Standard wording defaults (the org can override them in Document Branding; see lease-wording.ts).
const WORDING_DEFAULTS: Record<string, string> = Object.fromEntries(
  LEASE_WORDING_FIELDS.flatMap((f) => [[f.key, f.value], [f.keyAr, f.valueAr]]),
);
function wording(key: string): string { return WORDING_DEFAULTS[key] ?? ""; }

// Landlord / Tenant responsibility wording in Arabic, so the Arabic column follows the English choice.
function responsibilityAr(v: string): string {
  const t = String(v || "").trim().toLowerCase();
  if (t === "landlord") return "المؤجر";
  if (t === "tenant") return "المستأجر";
  if (t === "shared" || t === "both") return "مشتركة بين المؤجر والمستأجر";
  return String(v);
}

// Convert numbers to Arabic currency words (Qatari Riyals)
export function numberToArabicWords(num: number): string {
  const ones = ["", "واحد", "اثنان", "ثلاثة", "أربعة", "خمسة", "ستة", "سبعة", "ثمانية", "تسعة"];
  const tens = ["", "عشرة", "عشرون", "ثلاثون", "أربعون", "خمسون", "ستون", "سبعون", "ثمانون", "تسعون"];
  const hundreds = ["", "مائة", "مائتان", "ثلاثمائة", "أربعمائة", "خمسمائة", "ستمائة", "سبعمائة", "ثمانمائة", "تسعمائة"];

  if (num === 0) return "صفر ريال قطري";
  if (num === 2000) return "ألفي ريال قطري فقط";
  if (num === 1000) return "ألف ريال قطري فقط";

  let n = Math.floor(num);
  const parts: string[] = [];

  // Thousands
  const th = Math.floor(n / 1000);
  if (th > 0) {
    if (th === 1) parts.push("ألف");
    else if (th === 2) parts.push("ألفان");
    else if (th >= 3 && th <= 10) parts.push(`${ones[th]} آلاف`);
    else if (th < 100) {
      const u = th % 10;
      const t = Math.floor(th / 10);
      if (t === 1 && u === 0) parts.push("عشرة آلاف");
      else if (u === 0) parts.push(`${tens[t]} ألفاً`);
      else parts.push(`${ones[u]} و${tens[t]} ألفاً`);
    } else {
      parts.push(`${th} ألف`);
    }
    n = n % 1000;
  }

  // Hundreds
  const h = Math.floor(n / 100);
  if (h > 0) {
    parts.push(hundreds[h]);
    n = n % 100;
  }

  // Tens and ones
  if (n > 0) {
    if (n < 10) {
      parts.push(ones[n]);
    } else if (n >= 11 && n <= 19) {
      const u = n % 10;
      const special = ["", "أحد عشر", "اثنا عشر", "ثلاثة عشر", "أربعة عشر", "خمسة عشر", "ستة عشر", "سبعة عشر", "ثمانية عشر", "تسعة عشر"];
      parts.push(special[u]);
    } else {
      const u = n % 10;
      const t = Math.floor(n / 10);
      if (u === 0) parts.push(tens[t]);
      else parts.push(`${ones[u]} و${tens[t]}`);
    }
  }

  return parts.join(" و ") + " ريال قطري فقط";
}

// Convert numbers to English currency words (Qatar Riyals)
export function numberToEnglishWords(num: number): string {
  const ones = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
  const teens = ["Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const tens = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

  if (num === 0) return "Zero Qatar Riyals only";

  function convertHundreds(n: number): string {
    let str = "";
    if (n >= 100) {
      str += ones[Math.floor(n / 100)] + " Hundred ";
      n %= 100;
    }
    if (n >= 10 && n <= 19) {
      str += teens[n - 10] + " ";
    } else if (n >= 20) {
      str += tens[Math.floor(n / 10)] + " ";
      if (n % 10 > 0) {
        str += ones[n % 10] + " ";
      }
    } else if (n > 0) {
      str += ones[n] + " ";
    }
    return str;
  }

  let result = "";
  const millions = Math.floor(num / 1000000);
  const thousands = Math.floor((num % 1000000) / 1000);
  const remainder = Math.floor(num % 1000);

  if (millions > 0) {
    result += convertHundreds(millions) + "Million ";
  }
  if (thousands > 0) {
    result += convertHundreds(thousands) + "Thousand ";
  }
  if (remainder > 0) {
    result += convertHundreds(remainder);
  }

  return "Qatar Riyals " + result.trim() + " only";
}

// Date formatting helpers without timezone shift
function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  if (!dateStr) return null;
  const raw = String(dateStr).trim();
  // Match YYYY-MM-DD (e.g., from DB or ISO string)
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const parts = raw.split('T')[0].split('-');
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1; // 0-indexed
    const day = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      return { year, month, day };
    }
  }
  // Match DD/MM/YYYY or DD-MM-YYYY
  if (/^\d{1,2}[\/-]\d{1,2}[\/-]\d{4}/.test(raw)) {
    const parts = raw.split('T')[0].split(/[\/-]/);
    const day = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const year = parseInt(parts[2], 10);
    if (!isNaN(year) && !isNaN(month) && !isNaN(day)) {
      return { year, month, day };
    }
  }
  // Fallback to JS Date
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) {
    return { year: d.getFullYear(), month: d.getMonth(), day: d.getDate() };
  }
  return null;
}

// Contract dates are printed as DD/MM/YYYY in both languages.
export function formatArabicDate(dateStr: string): string {
  if (!dateStr) return "01/09/2026";
  try {
    const parsed = parseDateParts(dateStr);
    if (!parsed) return dateStr;
    const day = String(parsed.day).padStart(2, "0");
    const month = String(parsed.month + 1).padStart(2, "0");
    return `${day}/${month}/${parsed.year}`;
  } catch {
    return dateStr;
  }
}

export function formatEnglishDate(dateStr: string): string {
  if (!dateStr) return "01/09/2026";
  try {
    const parsed = parseDateParts(dateStr);
    if (!parsed) return dateStr;
    const day = String(parsed.day).padStart(2, "0");
    const month = String(parsed.month + 1).padStart(2, "0");
    return `${day}/${month}/${parsed.year}`;
  } catch {
    return dateStr;
  }
}

// Deterministic QID generator if missing
function generateDeterministicQid(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  const positive = Math.abs(hash);
  return `28${String(positive).slice(0, 9).padEnd(9, "5")}`;
}

// Generate unique 4 digit deterministic number
function generate4DigitCode(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  const code = (Math.abs(hash) % 9000) + 1000;
  return String(code);
}

// Clean Property Code generator
function cleanPropertyCode(rawProp: string): string {
  if (!rawProp) return "PR01";
  const s = rawProp.trim().toUpperCase();
  if (s.includes("WAKRA") || s.includes("WAKARA")) return "WAK";
  if (s.includes("SALATA")) return "SLT";
  if (s.includes("LUSAIL")) return "LSL";
  if (s.includes("PEARL")) return "PRL";
  if (s.includes("MANSOURA")) return "MNS";
  if (s.includes("BIN MAHMOUD")) return "BMH";
  const matched = s.replace(/[^A-Z0-9]/g, '');
  return matched.slice(0, 4) || "PR01";
}

// Clean Unit Code generator
function cleanUnitCode(rawUnit: string): string {
  if (!rawUnit) return "U04";
  const s = String(rawUnit).trim().toUpperCase();
  const digits = s.replace(/\D/g, '');
  if (digits) {
    return `U${digits.padStart(2, '0')}`;
  }
  return s.replace(/[^A-Z0-9]/g, '') || "U04";
}

/**
 * Calculate the number of months between two ISO date strings.
 * e.g. "2026-11-01" to "2027-08-31" → 10
 */
function calculateMonthSpan(startDateStr: string, endDateStr: string): number {
  if (!startDateStr || !endDateStr) return 12;
  // Only the date part: a full timestamp (2027-10-31T00:00:00.000Z) made the end day unreadable and dropped a month.
  const [sy, sm, sd] = startDateStr.slice(0, 10).split('-').map(Number);
  const [ey, em, ed] = endDateStr.slice(0, 10).split('-').map(Number);
  if (!sy || !sm || !ey || !em) return 12;
  // The end date is inclusive, so measure to the day after it: 01/11/2026 - 31/10/2027 is exactly 12 months and
  // 15/11/2026 - 14/11/2027 is 12 too (the old "end day >= 27" rule got every mid-month lease wrong).
  const next = new Date(Date.UTC(ey, em - 1, (ed || 1) + 1));
  const ny = next.getUTCFullYear(), nm = next.getUTCMonth() + 1, nd = next.getUTCDate();
  let months = (ny - sy) * 12 + (nm - sm);
  const dayGap = nd - (sd || 1);
  if (dayGap >= 15) months += 1;
  else if (dayGap <= -15) months -= 1;
  return Math.max(1, months);
}

/**
 * Convert a month count to English words (for contract clause 5)
 */
function monthsToEnglishWords(n: number): string {
  const words: Record<number, string> = {
    1: 'one month', 2: 'two months', 3: 'three months', 4: 'four months',
    5: 'five months', 6: 'six months', 7: 'seven months', 8: 'eight months',
    9: 'nine months', 10: 'ten months', 11: 'eleven months', 12: 'one year',
    13: 'thirteen months', 14: 'fourteen months', 15: 'fifteen months',
    18: 'eighteen months', 24: 'two years',
  };
  return words[n] || `${n} months`;
}

/**
 * Convert a month count to Arabic words (for contract clause 5)
 */
function monthsToArabicWords(n: number): string {
  const words: Record<number, string> = {
    1: 'شهر واحد', 2: 'شهرين', 3: 'ثلاثة أشهر', 4: 'أربعة أشهر',
    5: 'خمسة أشهر', 6: 'ستة أشهر', 7: 'سبعة أشهر', 8: 'ثمانية أشهر',
    9: 'تسعة أشهر', 10: 'عشرة أشهر', 11: 'أحد عشر شهراً', 12: 'سنة واحدة',
    13: 'ثلاثة عشر شهراً', 14: 'أربعة عشر شهراً', 15: 'خمسة عشر شهراً',
    18: 'ثمانية عشر شهراً', 24: 'سنتان',
  };
  return words[n] || `${n} أشهر`;
}

/**
 * Convert bedroom count (number or string) to English word
 */
function bedroomsToEnglish(n: string | number): string {
  const num = Number(n);
  const map: Record<number, string> = { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five' };
  return map[num] || String(n);
}

/**
 * Convert bedroom count to Arabic word
 */
function bedroomsToArabic(n: string | number): string {
  const num = Number(n);
  const map: Record<number, string> = { 1: 'غرفة واحدة', 2: 'غرفتين', 3: 'ثلاث غرف', 4: 'أربع غرف', 5: 'خمس غرف' };
  return map[num] || String(n);
}

// Arabic name formatter
// ── English → Arabic transliteration (names, streets, addresses) ─────────────────────────────
// Used to pre-fill the Arabic side of the contract when no Arabic text is stored, so nobody has to type it.
// Known words come from a dictionary; anything else is spelled phonetically. The result is editable in the review dialog.
const AR_WORDS: Record<string, string> = {
  mohamed: "محمد", mohammed: "محمد", muhammad: "محمد", mohammad: "محمد", mohd: "محمد", ahmed: "أحمد", ahmad: "أحمد",
  ali: "علي", hassan: "حسن", hasan: "حسن", hussain: "حسين", hussein: "حسين", husain: "حسين", abdul: "عبد", abdel: "عبد",
  abdulla: "عبدالله", abdullah: "عبدالله", abdulrahman: "عبدالرحمن", abdulaziz: "عبدالعزيز", rahman: "الرحمن", rahim: "الرحيم",
  khalid: "خالد", khaled: "خالد", omar: "عمر", umar: "عمر", youssef: "يوسف", yousef: "يوسف", yusuf: "يوسف", ibrahim: "إبراهيم",
  ismail: "إسماعيل", ismael: "إسماعيل", mahmoud: "محمود", mahmood: "محمود", mustafa: "مصطفى", mostafa: "مصطفى", hamad: "حمد",
  hamid: "حميد", khalifa: "خليفة", saleh: "صالح", salih: "صالح", said: "سعيد", saeed: "سعيد", nasser: "ناصر", nasir: "ناصر",
  sultan: "سلطان", faisal: "فيصل", tariq: "طارق", tarek: "طارق", karim: "كريم", kareem: "كريم", fatima: "فاطمة", aisha: "عائشة",
  mariam: "مريم", maryam: "مريم", sarah: "سارة", sara: "سارة", george: "جورج", georges: "جورج", elias: "إلياس", john: "جون",
  joseph: "يوسف", michael: "مايكل", david: "ديفيد", mark: "مارك", peter: "بيتر", paul: "بول", maria: "ماريا", anna: "آنا",
  bin: "بن", ben: "بن", ibn: "ابن", bint: "بنت", abu: "أبو", umm: "أم", al: "ال", el: "ال", sheikh: "الشيخ", shaikh: "الشيخ",
  mr: "السيد", ms: "السيدة", mrs: "السيدة", miss: "الآنسة", dr: "الدكتور", eng: "المهندس", mslash: "السادة",
  company: "شركة", co: "شركة", trading: "للتجارة", contracting: "للمقاولات", est: "مؤسسة", establishment: "مؤسسة", group: "مجموعة",
  holding: "القابضة", international: "الدولية", enterprise: "للمشاريع", enterprises: "للمشاريع", services: "للخدمات", real: "", estate: "العقارات",
  embassy: "سفارة", consulate: "قنصلية", of: "", the: "", and: "و", llc: "ذ.م.م", wll: "ذ.م.م", "w.l.l": "ذ.م.م", "w.l.l.": "ذ.م.م",
  qatar: "قطر", doha: "الدوحة", wakra: "الوكرة", wakrah: "الوكرة", khor: "الخور", lusail: "لوسيل", rayyan: "الريان", sadd: "السد",
  mansoura: "المنصورة", mansour: "منصور", salwa: "سلوى", road: "طريق", street: "شارع", st: "شارع", village: "فيليج", tower: "برج",
  pakistan: "باكستان", india: "الهند", philippines: "الفلبين", lebanon: "لبنان", egypt: "مصر", jordan: "الأردن", syria: "سوريا",
  sudan: "السودان", yemen: "اليمن", turkey: "تركيا", nepal: "نيبال", bangladesh: "بنغلاديش", kenya: "كينيا", france: "فرنسا",
  usa: "الولايات المتحدة", uk: "المملكة المتحدة", germany: "ألمانيا", italy: "إيطاليا", spain: "إسبانيا", china: "الصين",
  kentz: "كينتز",
};
const AR_DIGRAPHS: Array<[string, string]> = [
  ["sch", "سك"], ["tch", "تش"], ["sh", "ش"], ["kh", "خ"], ["gh", "غ"], ["th", "ث"], ["dh", "ذ"], ["ch", "تش"], ["ph", "ف"],
  ["ck", "ك"], ["qu", "كو"], ["oo", "و"], ["ou", "و"], ["ee", "ي"], ["ea", "ي"], ["ai", "اي"], ["ay", "اي"], ["aa", "ا"],
  ["ie", "ي"], ["ei", "ي"], ["ll", "ل"], ["ss", "س"], ["tt", "ت"], ["nn", "ن"], ["mm", "م"], ["rr", "ر"], ["dd", "د"], ["ff", "ف"], ["zz", "ز"], ["bb", "ب"],
];
const AR_LETTERS: Record<string, string> = {
  b: "ب", c: "ك", d: "د", f: "ف", g: "ج", h: "ه", j: "ج", k: "ك", l: "ل", m: "م", n: "ن", p: "ب", q: "ق", r: "ر",
  s: "س", t: "ت", v: "ف", w: "و", x: "كس", y: "ي", z: "ز",
};
function transliterateWord(word: string): string {
  const w = word.toLowerCase();
  let out = "";
  let i = 0;
  while (i < w.length) {
    const rest = w.slice(i);
    const di = AR_DIGRAPHS.find(([k]) => rest.startsWith(k));
    if (di) { out += di[1]; i += di[0].length; continue; }
    const ch = w[i];
    const atStart = i === 0;
    const atEnd = i === w.length - 1;
    if ("aeiou".includes(ch)) {
      if (atStart) out += ch === "a" || ch === "o" || ch === "u" ? "أ" : "إ";
      else if (atEnd) out += ch === "a" ? "ا" : ch === "i" ? "ي" : ch === "o" ? "و" : ch === "u" ? "و" : "";
      else out += ch === "a" ? "ا" : ch === "i" ? "ي" : ch === "o" || ch === "u" ? "و" : ""; // medial "e" is not written
    } else if (ch === "c" && /[eiy]/.test(w[i + 1] || "")) out += "س";
    else if (AR_LETTERS[ch]) out += AR_LETTERS[ch];
    else if (/\d/.test(ch)) out += ch;
    i += 1;
  }
  return out;
}
/** Transliterates English text (name, street, address) to Arabic. Digits and punctuation are kept. */
export function englishToArabic(text: unknown): string {
  const src = String(text ?? "").trim();
  if (!src) return "";
  if (/[\u0600-\u06FF]/.test(src)) return src; // already Arabic
  const tokens = src.replace(/M\/s\.?/gi, " mslash ").split(/(\s+|[,\-–—/()]+)/).filter((t) => t !== "");
  const out: string[] = [];
  let glueNext = false;
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) continue;
    if (/^[,\-–—/()]+$/.test(tok)) { if (/[-–—/]/.test(tok) && out.length) out.push("-"); continue; }
    const key = tok.toLowerCase().replace(/\.+$/, "");
    let ar = Object.prototype.hasOwnProperty.call(AR_WORDS, key) ? AR_WORDS[key] : transliterateWord(tok);
    if (!ar) continue;
    if (glueNext) { out[out.length - 1] = out[out.length - 1] + ar; glueNext = false; continue; }
    if ((key === "al" || key === "el") ) { out.push(ar); glueNext = true; continue; }
    out.push(ar);
  }
  return out.join(" ").replace(/\s+-\s+/g, " - ").replace(/\s{2,}/g, " ").trim();
}
function toArabicTenantName(raw: string): string {
  if (!raw) return "";
  const m = raw.trim().match(/^(Mr\.?|Ms\.?|Mrs\.?|Miss|Dr\.?|Eng\.?|M\/s\.?)\s*(.*)$/i);
  const rest = m ? m[2] : raw.trim();
  return englishToArabic(rest);
}
function arabicTitleFor(raw: string): string {
  const m = String(raw || "").trim().match(/^(Mr|Ms|Mrs|Miss|Dr|Eng|M\/s)\b/i);
  const t = (m?.[1] || "Mr").toLowerCase();
  if (t === "m/s") return "السادة";
  if (t === "ms" || t === "mrs" || t === "miss") return "السيدة";
  if (t === "dr") return "الدكتور";
  if (t === "eng") return "المهندس";
  return "السيد";
}


const EN_COUNT_WORDS = ["zero","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen","twenty"];
const AR_COUNT_WORDS = ["صفر","واحد","اثنان","ثلاثة","أربعة","خمسة","ستة","سبعة","ثمانية","تسعة","عشرة","أحد عشر","اثنا عشر","ثلاثة عشر","أربعة عشر","خمسة عشر","ستة عشر","سبعة عشر","ثمانية عشر","تسعة عشر","عشرون"];
function countWordsEn(n: number): string { return EN_COUNT_WORDS[n] ?? String(n); }
function countWordsAr(n: number): string { return AR_COUNT_WORDS[n] ?? String(n); }

const EN_MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const AR_MONTHS = ["يناير","فبراير","مارس","أبريل","مايو","يونيو","يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return "th";
  return ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[day % 10] || "th";
}
// "04th January 2026" (the day's ending is raised, as printed on the contract)
export function longDateEnHtml(dateStr: string): string {
  const p = parseDateParts(dateStr);
  if (!p) return dateStr || "—";
  return `${String(p.day).padStart(2, "0")}<sup>${ordinalSuffix(p.day)}</sup> ${EN_MONTHS[p.month]} ${p.year}`;
}
// "04 يناير 2026"
export function longDateAr(dateStr: string): string {
  const p = parseDateParts(dateStr);
  if (!p) return dateStr || "—";
  return `${String(p.day).padStart(2, "0")} ${AR_MONTHS[p.month]} ${p.year}`;
}
// "Mr. RONALDO GILLES VILLAFRANCA": the title keeps its case, the name is capitalised
function upperNameKeepTitle(name: string): string {
  const m = String(name || "").trim().match(/^(Mr\.|Ms\.|Mrs\.|Dr\.|Eng\.|M\/s\.?)\s+(.*)$/i);
  return m ? `${m[1]} ${m[2].toUpperCase()}` : String(name || "—").toUpperCase();
}
function titleCaseName(name: string): string {
  return String(name || "—").trim().toLowerCase().replace(/(^|\s)(\S)/g, (_m, a, b) => a + b.toUpperCase()).replace(/^(Mr|Ms|Mrs|Dr|Eng)\.?\s/, (m0, t) => `${t}. `);
}

/** "Street 840" → { name: "", number: "840" }; "Al Wakra Street 840" → { name: "Al Wakra", number: "840" }; "Salwa Road" → { name: "Salwa Road", number: "" } */
export function splitStreetValue(value: unknown): { name: string; number: string } {
  const s = String(value ?? "").trim();
  if (!s) return { name: "", number: "" };
  const m = s.match(/^(.*?)[\s,\-]*(?:no\.?|number|#)?\s*(\d+[A-Za-z]?)\s*$/i);
  const clean = (t: string) => t.replace(/\b(street|st\.?)\s*$/i, "").replace(/^\s*(street|st\.?)\s+/i, "").replace(/[\s,\-]+$/, "").trim();
  if (m) return { name: clean(m[1]), number: m[2] };
  return { name: clean(s) || s, number: "" };
}

/**
 * The deposit figures clause 4 prints for a lease. A renewal keeps the deposit already held on the lease it replaces
 * (security plus electricity / water), so its contract states the total received.
 * `register` is the deposit register (fin_deposits): an electricity / water deposit that was collected but never
 * written on the lease is read from there. A renewal whose earlier deposit was never recorded gives 0 received, which
 * the review dialog asks for.
 */
export function leaseDepositFacts(lease: any, leases: any[], register: any[] = []) {
  const registered = (l: any, type: string) => register
    .filter((r) => r?.lease_id && [l?.reservationId, l?.id].includes(r.lease_id) && String(r.deposit_type).toUpperCase() === type
      && !/refund|cancel|void|revers|transfer/i.test(String(r.status || "")))
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const securityOf = (l: any) => Number(l?.securityDeposit) || registered(l, "SECURITY");
  const utilityOf = (l: any) => Number(l?.utilityDeposit) || registered(l, "KAHRAMAA");
  const find = (l: any) => {
    const ref = String(l?.previousLeaseId || l?.renewalOf || "");
    return ref ? leases.find((x) => x !== l && [x.id, x.reservationId, x.contractNumber].some((k) => k && String(k) === ref)) : undefined;
  };
  const isRenewal = Boolean(lease.previousLeaseId || lease.renewalOf);
  const prev = find(lease);
  // A renewal is saved without its electricity / water deposit, so take it from the nearest earlier lease that has one.
  let heldUtility = 0;
  for (let l = prev, hop = 0; l && !heldUtility && hop < 12; l = find(l), hop++) heldUtility = utilityOf(l);
  const heldSecurity = prev ? securityOf(prev) : 0;

  const securityDepositAmount = securityOf(lease) || heldSecurity;
  const electricityWaterDeposit = utilityOf(lease) || heldUtility;
  const depositReceivedAmount = !isRenewal
    ? 0
    : lease.depositCollected
      ? Math.max(securityDepositAmount, heldSecurity) + electricityWaterDeposit
      : heldSecurity > 0 ? heldSecurity + heldUtility : 0;
  return { isRenewal, securityDepositAmount, electricityWaterDeposit, depositReceivedAmount };
}

/**
 * Builds full dynamic contract data matching the specific tenant and property
 */
export function buildContractData(raw: Partial<LeaseContractData> | any): LeaseContractData {
  const hasRentFree = Boolean(
    raw.has_rent_free ??
    raw.hasRentFree ??
    raw.rent_free_period_days ??
    raw.rentFreeDays
  );
  const rentFreeDays = raw.rent_free_days ?? raw.rent_free_period_days ?? raw.rentFreeDays ?? (hasRentFree ? 30 : 0);
  const rentFreePosition = raw.rent_free_position ?? raw.rentFreePosition ?? 'FIRST_MONTH';

  const rent = Number(raw.monthlyRent || raw.rent || raw.rental_amount || raw.current_rent || raw.price || 0);
  const deposit = Number(raw.securityDepositAmount ?? raw.securityDeposit ?? raw.security_deposit ?? raw.security_deposit_amount ?? 0);
  const utilDeposit = Number(raw.electricityWaterDeposit ?? raw.utilityDeposit ?? 0);

  const sDate = raw.startDate || raw.leaseStartDate || raw.commencement_date || raw.contract_start_date || "2026-09-01";
  const eDate = raw.endDate || raw.leaseEndDate || raw.expiry_date || raw.contract_end_date || "2027-08-31";

  const rawUnit = raw.unit || raw.unit_ref || raw.propertyUnitNumber || raw.unit_code || raw.unit_name || "—";
  const unitNum = String(rawUnit).replace(/^(Flat|Unit|Shop|Office|Villa)\s*/i, "").trim() || "—";
  const propName = raw.property || raw.propertyAddressEn || raw.property_name || raw.properties?.title || "—";
  const tenantName = raw.tenantName || raw.tenantNameEn || raw.tenant_name || raw.full_name || "—";
  const qid = raw.tenantQid || raw.qid || raw.qatar_id || raw.customer_qid || "—";
  const mobile = raw.tenantMobile || raw.phone || raw.mobile || raw.mobile_number || "—";

  // Enforce Requirement 4: Property Code - Unit Code - Unique 4 digit Number
  const pCode = raw.propertyCode || raw.properties?.property_code || cleanPropertyCode(propName);
  const uCode = raw.unitCode || cleanUnitCode(rawUnit);
  const unique4 = generate4DigitCode(`${tenantName}-${raw.id || sDate}-${unitNum}`);
  // The date the contract is made (signed), not the lease start date.
  const contractDateSrc = raw.contractDate || raw.contract_date || raw.agreement_date || raw.created_at || sDate;
  const standardContractNum = `${pCode}-${uCode}-${unique4}`;

  // Unit attributes — resolve from explicit fields first, then fall back gracefully
  // bedroomCount/bedrooms may come as number (2) or string ("2", "Two", "Three Bedrooms")
  const rawBedrooms = raw.bedroomCount ?? raw.bedrooms ?? raw.bedroom_count ?? raw.no_of_bedrooms ?? null;
  const bedroomsNum: number | null = rawBedrooms !== null
    ? (Number.isFinite(Number(rawBedrooms)) ? Number(rawBedrooms) : null)
    : null;
  const bedrooms = bedroomsNum !== null
    ? bedroomsToEnglish(bedroomsNum)
    : "—"; // not recorded on the unit

  const furnishingRaw = String(raw.furnishingStatusEn || raw.furnishing || raw.furnishing_type || "—").trim();
  const fl = furnishingRaw.toLowerCase();
  const furnishing = furnishingRaw === "—" ? "—" : fl.includes("unfurnished") || fl.includes("un-furnished") ? "Unfurnished" : fl.includes("semi") || fl.includes("partly") ? "Semi-Furnished" : "Furnished";
  const furnishingAr = furnishing === "—" ? "—" : furnishing === "Unfurnished" ? "غير مفروشة" : furnishing === "Semi-Furnished" ? "نصف مفروشة" : "مفروشة";

  // Meters — use explicit passed values first, then unit-level fields
  const elecMeter = raw.electricityNumber || raw.electricity_meter_no || raw.kahramaa_electricity_no || raw.elecMeter || "—";
  const waterMeter = raw.waterNumber || raw.water_meter_no || raw.kahramaa_water_no || raw.waterMeter || "—";
  const zone = raw.zoneEn || raw.area_zone || raw.zone || propName;
  const zoneAr = raw.zoneAr || raw.area_zone_ar || (/^[\d\s-]*$/.test(String(zone)) ? zone : englishToArabic(zone));
  // The property master keeps one "Street / Building Name" value (e.g. "Street 840" or "Al Wakra Street 840").
  // Split it into the street name and the street number so the contract does not print "Street Street 840".
  const splitStreet = splitStreetValue(raw.streetNumber || raw.street_building_name || raw.street_no || "");
  // "Street" is printed by the template, so a name that already says "Street" must not repeat it.
  const stripStreetWord = (t: unknown) => String(t ?? "").replace(/^(?:\s*(?:street|st\.?)\s+)+/i, "").replace(/(?:\s+(?:street|st\.?))+\s*$/i, "").replace(/^\s*(?:street|st\.?)\s*$/i, "").trim();
  const streetName = stripStreetWord(raw.streetNameEn || raw.street_name || raw.streetName || splitStreet.name);
  const streetNameAr = String(raw.streetNameAr || raw.street_name_ar || englishToArabic(streetName)).replace(/^\s*شارع\s+/, "").replace(/^\s*شارع\s*$/, "").trim();
  const street = splitStreet.number || "—";
  const building = raw.buildingNumber || raw.building_no || raw.plot_building_no || raw.block_tower || "—";

  const depositRatio = rent > 0 && deposit > 0 ? deposit / rent : 0;
  const depositWholeMonths = depositRatio > 0 && Number.isInteger(depositRatio) && depositRatio <= 12 ? depositRatio : 0;
  const depositMonthsEn = depositWholeMonths ? (depositWholeMonths === 1 ? "One month" : `${monthsToEnglishWords(depositWholeMonths)}`) : `QAR ${deposit.toLocaleString("en-US")}`;
  const depositMonthsAr = depositWholeMonths ? (depositWholeMonths === 1 ? "شهر واحد" : monthsToArabicWords(depositWholeMonths)) : `${deposit.toLocaleString("en-US")} ريال قطري`;
  const graceDays = Number(raw.rentPaymentGracePeriodDays ?? raw.gracePeriodDays ?? 7);
  const noticeDays = Number(raw.renewalNoticePeriodDays ?? raw.noticePeriodDays ?? 30);

  const termMonths: number = hasRentFree
    ? 13
    : (raw.leaseMonthsCount || (sDate && eDate ? calculateMonthSpan(sDate, eDate) : 12));

  // Cheques cannot outnumber the months of the term (a 6-month renewal = 1 current + 5 postdated), whatever
  // default count the lease record still carries.
  const pdcRaw = Number(raw.pdc_count ?? raw.pdcCount ?? raw.number_of_pdc ?? 12);
  const pdcTotal = Number.isFinite(termMonths) && termMonths > 0 && !hasRentFree ? Math.min(pdcRaw, termMonths) : pdcRaw;
  const postDatedCount = Math.max(0, pdcTotal - 1);

  const durationWordsEn = hasRentFree
    ? "13 months (12 paid + 1 rent-free concession month)"
    : (raw.leaseDurationWordsEn || monthsToEnglishWords(termMonths));
  const durationWordsAr = hasRentFree
    ? "13 شهراً (12 شهراً مدفوعاً + شهر إعفاء من الإيجار)"
    : (raw.leaseDurationWordsAr || monthsToArabicWords(termMonths));

  // Clause 4 (security deposit), in the two wordings Al Ameen uses:
  //  - new contract: "One month rent (i.e. Qr 5800/-) for security deposit and Qr 2000/- for Electricity / water deposit ..."
  //  - renewal:      "One month rent for security deposit and Qr 2000/- ... (received Qr 9500/- as deposit)", where the
  //    amount received is everything held for the tenant. It may differ from the current rent, as the rent can change.
  // A lease with no deposit says so.
  const receivedDeposit = Number(raw.depositReceivedAmount ?? raw.total_deposit_received ?? 0);
  const showReceived = Boolean(raw.isRenewal) && receivedDeposit > 0;
  const balanceDeposit = showReceived ? Math.max(0, deposit + utilDeposit - receivedDeposit) : 0;
  const amt = (n: number) => String(n); // no thousands separator, as in the standard contract ("Qr 5800/-")
  const utilEn = utilDeposit > 0 ? ` and Qr ${utilDeposit}/- for Electricity / water deposit` : "";
  const utilAr = utilDeposit > 0 ? ` و ${utilDeposit} ريال قطري كتأمين للكهرباء/المياه` : "";
  const receivedEn = showReceived
    ? ` (received Qr ${receivedDeposit}/- as deposit${balanceDeposit > 0 ? `; balance to be collected Qr ${balanceDeposit}/-` : ""})`
    : "";
  const receivedAr = showReceived
    ? ` (تم استلام ${receivedDeposit} ريال قطري كوديعة${balanceDeposit > 0 ? `؛ الرصيد المطلوب تحصيله ${balanceDeposit} ريال قطري` : ""})`
    : "";
  let depositClauseEn: string;
  let depositClauseAr: string;
  if (deposit > 0) {
    let lead: string;
    let leadAr: string;
    if (showReceived) {
      lead = `In addition, ${depositWholeMonths ? raw.securityDepositMonthsEn || depositMonthsEn : "One month"} rent for security deposit`;
      leadAr = `بالإضافة الى مبلغ إيجار ${depositWholeMonths ? raw.securityDepositMonthsAr || depositMonthsAr : "شهر واحد"} كضمان`;
    } else if (depositWholeMonths) {
      lead = `In addition, ${raw.securityDepositMonthsEn || depositMonthsEn} rent (i.e. Qr ${deposit}/-) for security deposit`;
      leadAr = `بالإضافة الى مبلغ إيجار ${raw.securityDepositMonthsAr || depositMonthsAr} (${deposit} ريال قطري) كضمان`;
    } else {
      lead = `In addition, a security deposit of Qr ${amt(deposit)}/-`;
      leadAr = `بالإضافة الى مبلغ تأمين قدره ${amt(deposit)} ريال قطري`;
    }
    depositClauseEn = `${lead}${utilEn} to be paid by the Tenant, which ${utilDeposit > 0 ? "are" : "is"} refundable at the end of Tenancy${receivedEn}.`;
    depositClauseAr = `${leadAr}${utilAr} يدفعه المستأجر. وهذا المبلغ قابل للاسترداد في نهاية فترة الايجار${receivedAr}.`;
  } else {
    depositClauseEn = `No security deposit is payable under this contract${utilDeposit > 0 ? ` other than Qr ${amt(utilDeposit)}/- for Electricity / water deposit, refundable at the end of Tenancy` : ""}.`;
    depositClauseAr = `لا يوجد مبلغ تأمين (ضمان) مستحق بموجب هذا العقد${utilDeposit > 0 ? ` باستثناء ${amt(utilDeposit)} ريال قطري كتأمين للكهرباء/المياه قابل للاسترداد في نهاية فترة الايجار` : ""}.`;
  }

  return {
    contractNumber: raw.contractNumber && String(raw.contractNumber).trim() ? String(raw.contractNumber).trim() : standardContractNum,
    contractDate: formatEnglishDate(contractDateSrc),
    contractDateAr: formatArabicDate(contractDateSrc),

    // Landlord: the organisation's Document Branding settings (passed in by the caller). The old Al Ameen
    // values stay only as a last resort when nothing is configured.
    landlordNameEn: raw.landlordNameEn || "M/s. AL AMEEN REAL ESTATE",
    landlordNameAr: raw.landlordNameAr || "السادة/ الأمين للعقارات",
    landlordPoBox: String(raw.landlordPoBox ?? "").trim(),
    landlordAddressEn: raw.landlordAddressEn || "Doha, Qatar",
    landlordAddressAr: raw.landlordAddressAr || "الدوحة- قطر",
    landlordSignNameEn: raw.landlordSignNameEn || String(raw.landlordNameEn || "Al Ameen Real Estate").replace(/^M\/s\.?\s*/i, "").replace(/\w\S*/g, (w: string) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()),
    landlordSignNameAr: raw.landlordSignNameAr || raw.landlordNameAr || "السادة/ الأمين للعقارات",
    tenantSignNameEn: raw.tenantSignNameEn || titleCaseName(tenantName),
    tenantSignNameAr: raw.tenantSignNameAr || raw.tenantNameAr || `${arabicTitleFor(tenantName)}/ ${toArabicTenantName(tenantName)}`,
    landlordPhone: raw.landlordPhone || "+974 4400 0000",
    landlordEmail: raw.landlordEmail || "leasing@property.qa",

    tenantNameEn: tenantName,
    tenantNameAr: raw.tenantNameAr || `${arabicTitleFor(tenantName)}/ ${toArabicTenantName(tenantName)}`,
    tenantQid: qid,
    tenantPoBox: raw.tenantPoBox || "—",
    // No invented address: print only what the customer record holds.
    tenantAddressEn: raw.tenantAddressEn || "",
    tenantAddressAr: raw.tenantAddressAr || englishToArabic(raw.tenantAddressEn) || "",
    tenantMobile: mobile,
    tenantEmail: raw.tenantEmail || "—",
    occupancyConditionEn: raw.occupancyConditionEn || wording("occupancyConditionEn"),
    occupancyConditionAr: raw.occupancyConditionAr || wording("occupancyConditionAr"),

    bedroomCount: bedrooms,
    bedroomCountAr: bedroomsNum !== null ? String(bedroomsNum) : "—",
    furnishingStatusEn: furnishing,
    furnishingStatusAr: furnishingAr,
    propertyUnitNumber: unitNum,
    electricityNumber: elecMeter,
    waterNumber: waterMeter,
    zoneEn: zone,
    zoneAr: zoneAr,
    streetNameEn: streetName,
    streetNameAr: streetNameAr,
    streetNumber: street,
    buildingNumber: building,
    propertyCode: pCode,
    unitCode: uCode,

    currency: raw.currency || "QAR",
    currencyAr: raw.currencyAr || "ريال قطري",
    monthlyRent: rent,
    monthlyRentWordsEn: raw.monthlyRentWordsEn || numberToEnglishWords(rent),
    monthlyRentWordsAr: raw.monthlyRentWordsAr || numberToArabicWords(rent),
    currentChequeCount: 1,
    postDatedChequeCount: postDatedCount,
    postDatedChequeCountAr: countWordsAr(postDatedCount),
    postDatedChequeCountEn: countWordsEn(postDatedCount),
    securityDepositMonthsEn: raw.securityDepositMonthsEn || depositMonthsEn,
    securityDepositMonthsAr: raw.securityDepositMonthsAr || depositMonthsAr,
    depositClauseEn,
    depositClauseAr,
    securityDepositAmount: deposit,
    // Only money actually collected. The agreed deposit is not "received" until it is, so no default here.
    showAdditionalTerms: raw.showAdditionalTerms !== false,
    depositAlreadyReceived: Boolean(raw.depositAlreadyReceived),
    depositBalanceDue: Number(raw.depositBalanceDue ?? 0),
    depositReceivedAmount: Number(raw.depositReceivedAmount ?? raw.total_deposit_received ?? 0),
    electricityWaterDeposit: utilDeposit,
    electricityWaterDepositWordsEn: raw.electricityWaterDepositWordsEn || numberToEnglishWords(utilDeposit),
    electricityWaterDepositWordsAr: raw.electricityWaterDepositWordsAr || numberToArabicWords(utilDeposit),

    leaseDurationWordsEn: durationWordsEn,
    leaseDurationWordsAr: durationWordsAr,
    leaseStartDate: formatEnglishDate(sDate),
    leaseStartDateAr: formatArabicDate(sDate),
    leaseEndDate: formatEnglishDate(eDate),
    leaseEndDateAr: formatArabicDate(eDate),
    leaseMonthsCount: termMonths,

    renewalNoticePeriodDays: noticeDays,
    renewalNoticePeriodDaysAr: raw.renewalNoticePeriodDaysAr || String(noticeDays),
    inventoryReferenceEn: raw.inventoryReferenceEn || wording("inventoryReferenceEn"),
    inventoryReferenceAr: raw.inventoryReferenceAr || wording("inventoryReferenceAr"),
    rentPaymentGracePeriodDays: graceDays,
    rentPaymentGracePeriodDaysAr: raw.rentPaymentGracePeriodDaysAr || countWordsAr(graceDays),
    rentPaymentGracePeriodDaysEn: raw.rentPaymentGracePeriodDaysEn || countWordsEn(graceDays),
    landlordTerminationNoticePeriodEn: raw.landlordTerminationNoticePeriodEn || wording("landlordTerminationNoticePeriodEn"),
    landlordTerminationNoticePeriodAr: raw.landlordTerminationNoticePeriodAr || wording("landlordTerminationNoticePeriodAr"),
    governingLawEn: raw.governingLawEn || wording("governingLawEn"),
    governingLawAr: raw.governingLawAr || wording("governingLawAr"),
    jurisdictionEn: raw.jurisdictionEn || wording("jurisdictionEn"),
    jurisdictionAr: raw.jurisdictionAr || wording("jurisdictionAr"),
    earlyVacationNoticePeriodEn: raw.earlyVacationNoticePeriodEn || wording("earlyVacationNoticePeriodEn"),
    earlyVacationNoticePeriodAr: raw.earlyVacationNoticePeriodAr || wording("earlyVacationNoticePeriodAr"),
    earlyVacationCompensationEn: raw.earlyVacationCompensationEn || wording("earlyVacationCompensationEn"),
    earlyVacationCompensationAr: raw.earlyVacationCompensationAr || wording("earlyVacationCompensationAr"),
    petPolicyEn: raw.petPolicyEn || wording("petPolicyEn"),
    petPolicyAr: raw.petPolicyAr || wording("petPolicyAr"),

    hasRentFree,
    rentFreeDays,
    rentFreePosition,

    penaltiesEn: raw.penaltiesEn || undefined,
    maintenanceResponsibilityEn: raw.maintenanceResponsibilityEn || undefined,
    utilityResponsibilityEn: raw.utilityResponsibilityEn || undefined,
    parkingDetailsEn: raw.parkingDetailsEn || undefined,
    specialConditionsEn: raw.specialConditionsEn || undefined,

    landlordSignatureDate: raw.landlordSignatureDate || formatEnglishDate(sDate),
    landlordSignatureDateAr: raw.landlordSignatureDateAr || formatArabicDate(sDate),
    tenantSignatureDate: raw.tenantSignatureDate || formatEnglishDate(sDate),
    tenantSignatureDateAr: raw.tenantSignatureDateAr || formatArabicDate(sDate),
  };
}

/**
 * Generates the authentic 4-Page Qatar Bilingual Lease Contract HTML exactly as per requirements
 */
export function generateBilingualLeaseContractHtml(inputData: Partial<LeaseContractData> | any): string {
  const d = buildContractData(inputData);

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <title>Lease Contract - ${d.contractNumber} - ${d.tenantNameEn}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Amiri:wght@400;700&family=Cairo:wght@400;600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    body {
      font-family: 'Inter', Arial, sans-serif;
      font-size: 9.3pt;
      line-height: 1.45;
      color: #0f172a;
      background: #f1f5f9;
      margin: 0;
      padding: 20px 0;
    }
    
    /* 3-Page A4 Sheet Wrapper */
    .page-sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 0 auto 20px auto;
      background: #ffffff;
      padding: 0;
      box-shadow: 0 4px 12px rgba(0,0,0,0.1);
      position: relative;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      box-sizing: border-box;
    }

    .page-content {
      flex-grow: 1;
      display: flex;
      flex-direction: column;
    }

    .page-body-padded {
      padding: 4px 12mm 0 12mm;
      display: flex;
      flex-direction: column;
      flex-grow: 1;
    }

    /* Page 1 Header Banner: 100% Full Edge-to-Edge bleed */
    .page1-header-banner {
      width: 100%;
      margin: 0;
      padding: 0;
      display: block;
      line-height: 0;
      overflow: hidden;
    }
    .page1-header-banner img {
      width: 100%;
      aspect-ratio: 1024 / 192;
      object-fit: contain;
      margin: 0;
      padding: 0;
      display: block;
      border: 0;
    }

    /* Page 2+ Header Logo on the Right (Image 2) */
    .page-header-secondary-wrapper {
      padding: 6mm 12mm 0 12mm;
    }
    .page-header-secondary {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      margin-bottom: 6px;
      padding-bottom: 4px;
      border-bottom: 1.5px solid #cbd5e1;
    }
    .page-header-secondary img {
      height: 48px;
      width: auto;
      object-fit: contain;
      display: block;
    }

    /* Top Reference Row */
    .top-ref-row {
      display: flex;
      justify-content: flex-start;
      align-items: center;
      margin-top: 4px;
      margin-bottom: 2px;
      font-weight: 700;
      font-size: 9.5pt;
      color: #0f172a;
    }

    /* Centered Title Banner (English and Arabic in the Middle) */
    .centered-title-banner {
      text-align: center;
      margin: 3px auto 8px auto;
      padding: 0;
    }
    .centered-title-banner .title-en {
      font-size: 14pt;
      font-weight: 800;
      letter-spacing: 2.5px;
      color: #0f172a;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .centered-title-banner .title-ar {
      font-family: 'Cairo', 'Amiri', Tahoma, sans-serif;
      font-size: 15.5pt;
      font-weight: 800;
      color: #0f172a;
      direction: rtl;
    }

    /* Bilingual Table without Borders */
    .contract-table {
      width: 100%;
      border-collapse: collapse;
      border: none;
      table-layout: fixed;
      margin-bottom: 0;
    }
    .contract-table td {
      border: none !important;
      padding: 5px 6px;
      vertical-align: top;
    }
    .col-en {
      width: 50%;
      direction: ltr;
      text-align: left;
      font-family: 'Inter', Arial, sans-serif;
      font-size: calc(10pt * var(--fs, 1));
      line-height: 1.5;
      color: #0f172a;
      padding-right: 14px !important;
    }
    .col-ar {
      width: 50%;
      direction: rtl;
      text-align: right;
      font-family: 'Cairo', 'Amiri', 'Traditional Arabic', Tahoma, sans-serif;
      font-size: calc(10.8pt * var(--fs, 1));
      line-height: 1.5;
      color: #0f172a;
      padding-left: 14px !important;
    }
    .page4-tight td { padding: 3.5px 6px; }
    .page4-tight .col-en { font-size: 9pt; line-height: 1.4; }
    .page4-tight .col-ar { font-size: 9.7pt; line-height: 1.42; }
    .clause-num {
      font-weight: 700;
    }
    .preamble-box {
      background: transparent;
      padding-bottom: 4px;
    }
    .preamble-box td > div {
      margin-bottom: 2px;
    }
    .note-text {
      font-style: italic;
      color: #334155;
      font-weight: 600;
      margin-top: 3px;
    }

    /* Page Footer */
    .page-footer {
      border-top: 1px solid #cbd5e1;
      padding: 4px 12mm 5px 12mm;
      margin-top: 4px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 8pt;
      color: #64748b;
    }

    /* Signatures Block */
    .signatures-block {
      width: 100%;
      border-collapse: collapse;
      border: none;
      margin-top: 8px;
    }
    .signatures-block td {
      border: none !important;
      padding: 4px 8px;
      vertical-align: top;
    }
    .sig-box {
      border: 1px solid #cbd5e1;
      border-radius: 4px;
      padding: 8px 12px;
      background: #fafafa;
    }
    .sig-header {
      display: flex;
      justify-content: space-between;
      border-bottom: 1px solid #cbd5e1;
      padding-bottom: 3px;
      margin-bottom: 4px;
      font-weight: 700;
      font-size: 9pt;
    }
    .stamp-box {
      height: 44px;
      border: 1px dashed #cbd5e1;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #94a3b8;
      font-size: 8pt;
      margin-top: 6px;
      text-transform: uppercase;
      letter-spacing: 1px;
    }

    /* Action bar for web preview */
    .action-bar {
      position: sticky;
      top: 0;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 24px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);
      z-index: 1000;
      margin-bottom: 15px;
    }
    .action-bar button {
      background: #2563eb;
      color: #ffffff;
      border: none;
      padding: 8px 20px;
      border-radius: 6px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 8px;
    }
    .action-bar button:hover {
      background: #1d4ed8;
    }

    @media print {
      html, body {
        background: #ffffff !important;
        padding: 0 !important;
        margin: 0 !important;
        width: 210mm !important;
        height: auto !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
      }
      .action-bar {
        display: none !important;
      }
      .page-sheet {
        width: 210mm !important;
        height: 297mm !important;
        max-height: 297mm !important;
        min-height: 297mm !important;
        margin: 0 !important;
        padding: 0 !important;
        box-shadow: none !important;
        border: none !important;
        page-break-after: always !important;
        page-break-inside: avoid !important;
        break-after: page !important;
        break-inside: avoid !important;
        overflow: hidden !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        box-sizing: border-box !important;
      }
      .page-sheet:last-child {
        page-break-after: avoid !important;
        break-after: avoid !important;
      }
    }
  </style>
</head>
<body>
  <!-- Print Action Bar -->
  <div class="action-bar">
    <div>
      <span style="font-weight: 700; font-size: 15px;">QATAR BILINGUAL LEASE CONTRACT (عقد إيجار ثنائي اللغة)</span>
      <span style="margin-left: 15px; color: #94a3b8; font-size: 13px;">Ref: ${d.contractNumber} | Tenant: ${d.tenantNameEn} | Unit: ${d.propertyUnitNumber}</span>
    </div>
    <div style="display: flex; gap: 10px;">
      <button onclick="window.print()">
        <svg width="18" height="18" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"></path></svg>
        Print / Save as PDF (A4)
      </button>
      <button onclick="window.close()" style="background: #475569;">Close</button>
    </div>
  </div>

  <!-- ==================== PAGE 1 ==================== -->
  <div class="page-sheet">
    <div class="page-content">
      <!-- Page 1 Header Banner (100% edge-to-edge bleed matching page margins) -->
      <div class="page1-header-banner">
        <img src="${AL_AMEEN_PAGE1_HEADER_BASE64}" alt="Al Ameen Real Estate" />
      </div>

      <div class="page-body-padded">
        <!-- Reference Row -->
        <div class="top-ref-row">
          <div>No: ${d.contractNumber}</div>
        </div>

        <!-- Centered Document Title in Middle of Page -->
        <div class="centered-title-banner">
          <div class="title-en">LEASE CONTRACT</div>
          <div class="title-ar">عــقـــــد إيـــــجــــــــــــــــار</div>
        </div>

        <!-- Clauses Table Page 1 (No Borders) -->
        <table class="contract-table">
          <!-- Preamble -->
          <tr class="preamble-box">
            <td class="col-en">
              <div>Contract is made on ${longDateEnHtml(d.contractDate || "")}</div>
              <div>This contract has been made between :</div>
              <div><strong>${d.landlordNameEn}</strong>, ${d.landlordPoBox ? `P.O.Box: ${d.landlordPoBox}, ` : ""}${d.landlordAddressEn} (herein after called LANDLORD) and</div>
              <div><strong>${upperNameKeepTitle(d.tenantNameEn || "")}</strong>, ID No: ${d.tenantQid}${d.tenantPoBox && d.tenantPoBox !== "—" ? `, P.O. Box: ${d.tenantPoBox}, Doha –Qatar` : ""}, Mob : ${d.tenantMobile}${d.tenantEmail && d.tenantEmail !== "—" ? `, Email : ${d.tenantEmail}` : ""}.<br/>(herein after called TENANT).</div>
              <div class="note-text"><strong>(Note: - ${d.occupancyConditionEn})</strong></div>
            </td>
            <td class="col-ar">
              <div>ابرمت هذا العقد بتاريخ ${longDateAr(d.contractDate || "")} م</div>
              <div>تم ابرام هذا العقد بين كلا من:</div>
              <div><strong>${d.landlordNameAr}</strong> ${d.landlordPoBox ? `ص .ب رقم: ${d.landlordPoBox} ` : ""}${d.landlordAddressAr} (ويشار اليها فيما يلي بعبارة المؤجر) و</div>
              <div><strong>${d.tenantNameAr}</strong> بطاقة الشخصية رقم: ${d.tenantQid}${d.tenantPoBox && d.tenantPoBox !== "—" ? ` ، ص.ب رقم ${d.tenantPoBox} الدوحة - قطر` : ""} ، رقم الجوال ${d.tenantMobile}${d.tenantEmail && d.tenantEmail !== "—" ? ` ، البريد الإلكتروني ${d.tenantEmail}` : ""} (ويشار اليها فيما يلي بعبارة المستأجر)</div>
              <div class="note-text"><strong>(ملاحظة : ${d.occupancyConditionAr})</strong></div>
            </td>
          </tr>

          <!-- Clause 1 (Flat details, meter numbers, and address) -->
          <tr>
            <td class="col-en">
              <span class="clause-num">1)</span>The LANDLORD hereby leases to the TENANT the premises <strong>${d.bedroomCount || ""} Bedrooms ${d.furnishingStatusEn || ""} Flat No: ${d.propertyUnitNumber || ""}, Electricity No. ${d.electricityNumber || ""}</strong>, Water No. ${d.waterNumber || ""} located at <strong>Zone ${d.zoneEn || ""}, Street ${d.streetNameEn ? `${d.streetNameEn} ` : ""}${d.streetNumber || ""}, Building ${d.buildingNumber || ""}.</strong>
            </td>
            <td class="col-ar">
              اجر المؤجر إلى المستأجر شقة ${d.furnishingStatusAr || ""} عدد(<strong>${d.bedroomCountAr || ""}</strong>) غرف النوم. <strong>رقم الشقة: ${d.propertyUnitNumber || ""} رقم الكهرباء: ${d.electricityNumber || ""}</strong> رقم الماء: ${d.waterNumber || ""} يقع في <strong>منطقة ${d.zoneAr || ""} ، شارع ${d.streetNameAr ? `${d.streetNameAr} ` : ""}رقم ${d.streetNumber || ""} ، مبنى رقم ${d.buildingNumber || ""}.</strong>
            </td>
          </tr>

          <!-- Clause 2 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">2)</span> The rent shall be <strong>Qrs.${d.monthlyRent}/-</strong> (${d.monthlyRentWordsEn}) per month payable, every month in advance (i.e. one current dated Cheque and remaining ${d.postDatedChequeCountEn} postdated cheques).${d.hasRentFree ? `<br/><span style="color: #0f172a; font-weight: 600;">[13-Month Term with 1-Month Rent-Free Concession: 12 cheques collected covering 12 paid months. ${d.rentFreePosition === 'LAST_MONTH' ? 'Month 13 is granted as a Rent-Free Concession.' : 'Month 1 is granted as a Rent-Free Concession.'}]</span>` : ''}
            </td>
            <td class="col-ar">
              يكون مبلغ الإيجار <strong>${d.monthlyRent} ريال قطري</strong> (${d.monthlyRentWordsAr}) شهريا ويسدد مقدما لكل شهر (وذلك شيك واحد تاريخ مؤرخة و${d.postDatedChequeCountAr} شيكات بتاريخ مؤجلة للدفع).${d.hasRentFree ? `<br/><span style="color: #0f172a; font-weight: 600;">[عقد لمدة 13 شهراً مع إعفاء شهر واحد: يتم تحصيل 12 شيكاً تغطي الأشهر المدفوعة. ${d.rentFreePosition === 'LAST_MONTH' ? 'الشهر 13 يعتبر شهر إعفاء مجاني.' : 'الشهر الأول يعتبر شهر إعفاء مجاني.'}]</span>` : ''}
            </td>
          </tr>

          <!-- Clause 3 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">3)</span> Landlord agrees to cash the postdated cheques on or after the due date on the cheques.
            </td>
            <td class="col-ar">
              وافق المؤجر على صرف الشيكات المؤجلة في نفس التاريخ أو بعد تاريخ استحقاق الشيكات.
            </td>
          </tr>

          <!-- Clause 4 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">4)</span> ${d.depositClauseEn}
            </td>
            <td class="col-ar">
              ${d.depositClauseAr}
            </td>
          </tr>

          <!-- Clause 5 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">5)</span> The lease terms shall be <strong>${d.leaseDurationWordsEn}</strong>, beginning <strong>${longDateEnHtml(d.leaseStartDate || "")}</strong> and ending <strong>${longDateEnHtml(d.leaseEndDate || "")}</strong> (${d.leaseMonthsCount} months irrevocable), renewable on the basis of mutual agreement of both parties.
            </td>
            <td class="col-ar">
              تكون مدة الايجار <strong>${d.leaseDurationWordsAr}</strong>، تبدأ من تاريخ <strong>${longDateAr(d.leaseStartDate || "")}</strong> وحتى <strong>${longDateAr(d.leaseEndDate || "")}</strong> (${d.leaseMonthsCount}شهور غير قابل للإلغاء) وقابلة للتجديد على موافقة كلى الطرفين.
            </td>
          </tr>

        </table>
      </div>
    </div>
    <div class="page-footer">
      <div><strong>1</strong> | Page</div>
    </div>
  </div>

  <!-- ==================== PAGE 2 ==================== -->
  <div class="page-sheet">
    <div class="page-content">
      <!-- Page 2+ Header (Image 2 on the right) -->
      <div class="page-header-secondary-wrapper">
        <div class="page-header-secondary">
          <img src="${AL_AMEEN_PAGE2_PLUS_HEADER_BASE64}" alt="Al Ameen Logo" />
        </div>
      </div>

      <div class="page-body-padded">
        <table class="contract-table">
          <!-- Clause 6 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">6)</span> This contract shall be renewable on the same terms for further period unless either party informs the other in writing by email of their desire to terminate the contract at ${d.renewalNoticePeriodDays} days prior to the expiry of this contract.
            </td>
            <td class="col-ar">
              يكون هذا العقد قابلاً للتجديد بنفس الشروط لفترة أخرى ما لم يقم أحد الطرفين بإبلاغ الطرف الآخر كتابيًا عبر البريد الإلكتروني برغبته في إنهاء العقد قبل ${d.renewalNoticePeriodDaysAr} يومًا من انتهاء هذا العقد.
            </td>
          </tr>

          <!-- Clause 7 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">7)</span> The TENANT to acknowledges having inspected the premises on the signing the contract after having inspected the premises and equipment with accessories as per the <strong>${d.inventoryReferenceEn}</strong>.
            </td>
            <td class="col-ar">
              يقر المستأجر بأنه عاين العقار عند توقيع العقد، بعد ان قام بتفتيش العقار والمعدات ذات اللوازم وفقا ل<strong>${d.inventoryReferenceAr}</strong>.
            </td>
          </tr>

          <!-- Clause 8 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">8)</span> The TENANT undertake to keep the leased premises in good condition and to use as agreed for the purpose for which it is leased and abstain from placing therein inflammable materials or anything which is likely to endanger the safety of leased premises.
            </td>
            <td class="col-ar">
              يتعهد المستأجر بالاحتفاظ العين المؤجرة في حالة جيدة واستخدامه على النحو المتفق عليه للغرض الذي يتم تأجيره والامتناع عن وضع مواد قابلة للاشتعال فيه او اي شيء من شأنه أن يعرض للخطر.
            </td>
          </tr>
          <!-- Clause 9 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">9)</span> The TENANT shall not make any changes to leased premises or effect any substantial modification whether through demolition, construction, removal of barriers or other construction work except pursuant to a written authorization from the LANDLORD.
            </td>
            <td class="col-ar">
              يتعهد المستأجر بعدم إحداث تغيير في العين المؤجرة او اي تعديلات جوهرية سواء عن طريق الهدم او إزالة البناء او الحواجز لأعمال البناء إلا بموجب إذن خطي من المؤجر.
            </td>
          </tr>

          <!-- Clause 10 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">10)</span> The TENANT may effect at its own cost improvements in the leased premises such as decoration and refurbishment works, install equipment to bring water, electricity, telephone and the like, provided that such works and installation shall be in accordance with standard procedure and usage.
            </td>
            <td class="col-ar">
              ويجوز للمستأجر أن يجري تحسينات على تكلفته الخاصة في العين المؤجرة مثل أعمال الديكور والتجديد ، وتركيب معدات لجلب المياه والكهرباء والهاتف وما شابه ذلك ، شريطة أن تكون هذه الأعمال والتركيب متفقة مع الإجراء والاستخدام المعياريين.
            </td>
          </tr>

          <!-- Clause 11 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">11)</span> To use the Property with customary care and to repair any damage caused by the TENANT or his guests, (reasonable wear and tear accepted) to the property including all fixtures, fittings and decorations. At the expiry of the Lease to return the premises in good state of repair and condition to the satisfaction of the LANDLORD.
            </td>
            <td class="col-ar">
              استخدام عين المؤجرة مع الرعاية العرفية وإصلاح أي ضرر يسببه المستأجر أو ضيوفه ، (البلى المعقول مقبولة) للممتلكات بما في ذلك كل التجهيزات والتجهيزات والأوسمة. وعند انتهاء مدة عقد الإيجار لإعادة العين في حالة جيدة من الإصلاح والحالة إلى ما يرضي المالك.
            </td>
          </tr>

          <!-- Clause 12 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">12)</span> ${/^(owner|landlord)/i.test(String(d.utilityResponsibilityEn || '').trim())
                ? 'Electricity and water consumption charges are borne by the Landlord. Any other consumption charges are to be paid by the Tenant.'
                : /^shared/i.test(String(d.utilityResponsibilityEn || '').trim())
                  ? 'Electricity, water and other consumption charges are shared between the Landlord and the Tenant as agreed.'
                  : 'Electricity, water or any other consumption charges to be paid by the Tenant.'}
            </td>
            <td class="col-ar">
              ${/^(owner|landlord)/i.test(String(d.utilityResponsibilityEn || '').trim())
                ? 'يتحمل المؤجر رسوم استهلاك الكهرباء والمياه، ويلتزم المستأجر بسداد أي رسوم استهلاك أخرى.'
                : /^shared/i.test(String(d.utilityResponsibilityEn || '').trim())
                  ? 'يتم تقاسم رسوم استهلاك الكهرباء والمياه والخدمات الأخرى بين المؤجر والمستأجر حسب الاتفاق.'
                  : 'يلتزم المستأجر بسداد جميع المستحقات من فواتير الكهرباء والمياه المستخدمات الأخرى.'}
            </td>
          </tr>

          <!-- Clause 13 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">13)</span> The LANDLORD undertake to carry out all maintenance of the Property throughout the term of this LEASE other than damages caused by the gross negligence or willful misconduct of the TENANT, its personnel occupying the property or its guests.
            </td>
            <td class="col-ar">
              يلتزم المؤجر بالقيام بالصيانة للعين المؤجرة طوال مدة عقد الإيجار غير الأضرار الناجمة عن الإهمال الجسيم أو سوء السلوك المتعمد من جانب المستأجر أو موظفيه الذين يسكنون في العقار أو ضيوفه.
            </td>
          </tr>

        </table>
      </div>
    </div>
    <div class="page-footer">
      <div><strong>2</strong> | Page</div>
    </div>
  </div>

  <!-- ==================== PAGE 3 ==================== -->
  <div class="page-sheet">
    <div class="page-content">
      <div class="page-header-secondary-wrapper">
        <div class="page-header-secondary">
          <img src="${AL_AMEEN_PAGE2_PLUS_HEADER_BASE64}" alt="Al Ameen Logo" />
        </div>
      </div>

      <div class="page-body-padded">
        <table class="contract-table">
          <!-- Clause 14 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">14)</span> The Landlord may terminate the contract even prior to its expiry date, and ask the Tenant to vacate the Subject of Tenancy immediately for any of the following reasons:<br/>
              <div style="padding-left: 10px; margin-top: 3px;">a) If the Tenant fails to pay the due rental within ${d.rentPaymentGracePeriodDaysEn} days from the due date.</div>
              <div style="padding-left: 10px; margin-top: 2px;">b) If the Tenant uses or allows the use of the Subject of Tenancy in a manner contrary to the reasonable terms and conditions of the Tenancy Contract and which contravenes public order or morals or prejudices the interest of the Landlord.</div>
              <div style="margin-top: 4px;">In such event of termination resulting from the reasons specified in (a) and (b) above, the Landlord shall have the right to take any necessary step against the Tenant which will include legal action to recover all dues and claim rental till the end date of the Tenancy Contract and also any compensation resulting from any such violation.</div>
            </td>
            <td class="col-ar">
              يحق للمؤجر إنهاء العقد قبل تاريخ انتهاء الصلاحية، ويطلب من المستأجر إخلاء موضوع الإيجار على الفور لأي من الأسباب التالية:-<br/>
              <div style="padding-right: 10px; margin-top: 3px;">ا) إذا فشل المستأجر في دفع الإيجار المستحق خلال ${d.rentPaymentGracePeriodDaysAr} أيام من تاريخ الاستحقاق.</div>
              <div style="padding-right: 10px; margin-top: 2px;">ب) إذا كان المستأجر يستخدم او يسمح باستخدام موضوع الإيجار بطريقة تتعارض مع الشروط والأحكام المعقولة لعقد الإيجار والتي تتعارض مع النظام العام او الآداب او تخل بمصلحة المؤجر.</div>
              <div style="margin-top: 4px;">وفي مثل هذه الحالة لإنهاء العقد عن الأسباب المذكورة في (أ) و (ب) أعلاه ، يكون للمؤجر الحق في اتخاذ اي اجراء الضرورية ضد المستأجر والتي ستتضمن إجراء قانونيا لاسترداد جميع المستحقات والمطالبة بالتأجير حتى نهاية تاريخ عقد الإيجار وأي تعويض نشأ عن اي من هذا المخالفة.</div>
            </td>
          </tr>

          <!-- Clause 15 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">15)</span> The LANDLORD shall have the right to terminate this LEASE and take possession of the property and eject the tenant giving ${d.landlordTerminationNoticePeriodEn} notice in writing if:<br/>
              <div style="padding-left: 10px; margin-top: 2px;">a. Assigns the leased premises to a third party without obtaining prior written approval from the LANDLORD.</div>
              <div style="padding-left: 10px; margin-top: 2px;">b. The TENANT is in breach of any obligations within this LEASE.</div>
              <div style="padding-left: 10px; margin-top: 2px;">c. In case of any cheque return from bank.</div>
              <div style="padding-left: 10px; margin-top: 2px;">d. In case of any other circumstances that are deemed force majeure by the LANDLORD.</div>
            </td>
            <td class="col-ar">
              ويحق للمؤجر إنهاء هذا الإيجار والاستيلاء على الممتلكات وإخلاء المستأجر بإعطائه إخطاراً خطياً مدته <strong>${d.landlordTerminationNoticePeriodAr}</strong> إذا:<br/>
              <div style="padding-right: 10px; margin-top: 2px;">أ. التنازل عن العين المؤجرة لطرف ثالث دون الحصول على موافقة خطية مسبقة من المؤجر.</div>
              <div style="padding-right: 10px; margin-top: 2px;">ب. إخلال المستأجر بأي من الالتزامات الواردة في هذا العقد.</div>
              <div style="padding-right: 10px; margin-top: 2px;">ج. في حال رجوع أي شيك من البنك.</div>
              <div style="padding-right: 10px; margin-top: 2px;">د. في حالة وجود أي ظروف أخرى يعتبرها المؤجر قوة قاهرة.</div>
            </td>
          </tr>

          <!-- Clause 16 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">16)</span> Any condition not appearing in this contract shall be governed by the <strong>${d.governingLawEn}</strong>.
            </td>
            <td class="col-ar">
              ويخضع أي شروط غير وارد في هذا العقد <strong>${d.governingLawAr}</strong>.
            </td>
          </tr>

          <!-- Clause 17 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">17)</span> The <strong>${d.jurisdictionEn}</strong> shall have jurisdiction to deal with and decide any dispute or difference arising from the implementation or interpretation of this contract.
            </td>
            <td class="col-ar">
              تختص <strong>${d.jurisdictionAr}</strong> حصريا بالفصل في أي نزاع ناشئ عن تطبيق وتنفيذ هذا العقد.
            </td>
          </tr>
        </table>
      </div>
    </div>
    <div class="page-footer">
      <div><strong>3</strong> | Page</div>
    </div>
  </div>

  <!-- ==================== PAGE 4 ==================== -->
  <div class="page-sheet">
    <div class="page-content">
      <!-- Page 2+ Header (Image 2 on the right) -->
      <div class="page-header-secondary-wrapper">
        <div class="page-header-secondary">
          <img src="${AL_AMEEN_PAGE2_PLUS_HEADER_BASE64}" alt="Al Ameen Logo" />
        </div>
      </div>

      <div class="page-body-padded">
        <table class="contract-table page4-tight">

          <!-- Clause 18 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">18)</span> The Tenant undertakes to observe and comply in full with the applicable Qatari Laws and Regulations related to the safety and security of the Leased Property. The Tenant shall be the sole responsible party, irrespective of the causes whatsoever, for any damage or theft of his personal belongings or of any asset within the boundaries of the leased Property premises due to any trespassing, intruder break –in activities, or fire incident (God forbid) that might be experienced by the Tenant during the timeline of this Tenancy Agreement.
            </td>
            <td class="col-ar">
              ويتعهد المستأجر بالتقيد بالقوانين والأنظمة القطرية المتعلقة بسلامة وأمن العين المؤجرة والامتثال الكامل لها. يكون المستأجر هو الطرف المسؤول الوحيد ، بغض النظر عن الأسباب أيا كانت ، عن أي ضرر أو سرقة لممتلكاته الشخصية أو لأية أصول تقع داخل حدود العين المؤجرة للممتلكات بسبب أي تعدي على الممتلكات أو اقتحام أو وقوع حوادث حريق. (لا سمح الله) والتي قد يمر بها المستأجر خلال الجدول الزمني هذه الاتفاقية الإيجار.
            </td>
          </tr>

          <!-- Clause 19, 20, 21, 22 -->
          <tr>
            <td class="col-en">
              <span class="clause-num">19)</span> Tenant shall maintain, at all times, good neighborhood practices and relations, and shall respect the local traditions of the private residences and public buildings & places surrounding the leased Property.<br/>
              <span class="clause-num">20)</span> If the TENANT intends to vacate the leased property prior to the expiry of the contractual lease term, the TENANT shall give <strong>${d.earlyVacationNoticePeriodEn}</strong> notice and pay the full rental for that month plus the equivalent of <strong>${d.earlyVacationCompensationEn}</strong> additional rent as compensation. If the Tenant leaves the country “for good” then there is no compensation charged on him, provided he should submit us the copy of the cancelled Residence Permit or termination letter from the company.${d.hasRentFree ? `<br/><div style="margin-top: 4px; padding: 4px 6px; background-color: #f8fafc; border-left: 2px solid #0f172a;"><strong>Concession Clawback Clause:</strong> The 1-month rent-free concession granted in ${d.rentFreePosition === 'LAST_MONTH' ? 'Month 13 (Completion Incentive)' : 'Month 1 (Move-in Incentive)'} is strictly contingent upon the Tenant fulfilling the full ${d.leaseMonthsCount || 13}-month contractual term. In the event of early termination or default by the Tenant, the rent-free concession shall be deemed revoked, and the full undiscounted rental for the concession month (${d.currency} ${d.monthlyRent}/-) shall immediately become due, payable, and deductible from the security deposit or collected via legal claim.</div>` : ''}<br/>
              <span class="clause-num">21)</span> All other charges, including municipal Fines & Penalties should be paid by the Tenant if they violate Public Hygiene Law No. 18.${d.hasRentFree ? ` <strong>Kahramaa & Utilities:</strong> Water, electricity, district cooling, and municipal charges are NOT free and remain 100% payable by the Tenant from Day 1 throughout any rent-free period.` : ''}<br/>
              <span class="clause-num">22)</span> ${d.petPolicyEn}
            </td>
            <td class="col-ar">
              يتعهدالمستأجر باحترام حق الجار ، ويحترم التقاليد المحلية للمساكن الخاصة والمباني العامة والأماكن المحيطة بالعين المؤجرة.<br/>
              إذا كان المستأجر ينوي إخلاء العقار المؤجر قبل انتهاء مدة الإيجار التعاقدي ، فيجب على المستأجر تقديم إشعار مدته <strong>${d.earlyVacationNoticePeriodAr}</strong> ودفع الإيجار الكامل لذلك الشهر بالإضافة إلى ما يعادل إيجار <strong>${d.earlyVacationCompensationAr}</strong> إضافي كتعويض. إذا غادر المستأجر البلد "نهائياً" ، فلن يتم تحصيل أي تعويض عليه ، بشرط أن يقدم لنا نسخة من تصريح الإقامة الملغى أو خطاب الإنهاء من الشركة.${d.hasRentFree ? `<br/><div style="margin-top: 4px; padding: 4px 6px; background-color: #f8fafc; border-right: 2px solid #0f172a; direction: rtl;"><strong>بند استرداد الإعفاء (الشرط الفاسخ للامتياز):</strong> إن إعفاء شهر الإيجار الممنوح في ${d.rentFreePosition === 'LAST_MONTH' ? 'الشهر 13 (مكافأة إتمام العقد)' : 'الشهر الأول (حافز الانتقال)'} مشروط بوفاء المستأجر بكامل مدة العقد (${d.leaseMonthsCount || 13} شهراً). في حال الإنهاء المبكر أو الإخلاء قبل انتهاء المدة، يعتبر الإعفاء لاغياً ويستحق إيجار شهر الإعفاء (${d.monthlyRent} ${d.currencyAr}) فوراً ويخصم من التأمين أو يُحصّل قانونياً.</div>` : ''}<br/>
              يجب على المستأجر دفع جميع الرسوم الأخرى، بما في ذلك الغرامات والعقوبات البلدية، إذا كان هناك انتهاك لقانون النظافة العامة رقم 18.${d.hasRentFree ? ` <strong>فواتير كهرماء والخدمات:</strong> رسوم الكهرباء والماء والتبريد والبلدية ليست مجانية ويلتزم المستأجر بسدادها من اليوم الأول وطوال فترة الإعفاء.` : ''}<br/>
              ${d.petPolicyAr}
            </td>
          </tr>

          <!-- Additional terms agreed on the lease record -->
          ${(d.showAdditionalTerms !== false && (d.penaltiesEn || d.maintenanceResponsibilityEn || d.utilityResponsibilityEn || d.parkingDetailsEn || d.specialConditionsEn)) ? `
          <tr>
            <td class="col-en">
              <strong>Additional Terms Agreed:</strong>
              ${d.maintenanceResponsibilityEn ? `<div>Maintenance responsibility: ${d.maintenanceResponsibilityEn}</div>` : ''}
              ${d.utilityResponsibilityEn ? `<div>Utility responsibility: ${d.utilityResponsibilityEn}</div>` : ''}
              ${d.parkingDetailsEn ? `<div>Parking / facilities: ${d.parkingDetailsEn}</div>` : ''}
              ${d.penaltiesEn ? `<div>Penalties: ${d.penaltiesEn}</div>` : ''}
              ${d.specialConditionsEn ? `<div>Special conditions: ${d.specialConditionsEn}</div>` : ''}
            </td>
            <td class="col-ar">
              <strong>شروط إضافية متفق عليها:</strong>
              ${d.maintenanceResponsibilityEn ? `<div>مسؤولية الصيانة: ${responsibilityAr(d.maintenanceResponsibilityEn)}</div>` : ''}
              ${d.utilityResponsibilityEn ? `<div>مسؤولية المرافق (الكهرباء والماء): ${responsibilityAr(d.utilityResponsibilityEn)}</div>` : ''}
              ${(d.parkingDetailsEn || d.penaltiesEn || d.specialConditionsEn) ? `<div style="direction:ltr; text-align:left;">See English column / انظر العمود الإنجليزي</div>` : ''}
            </td>
          </tr>` : ''}

          <!-- Agreement Acknowledgement -->
          <tr style="font-weight: 600;">
            <td class="col-en" style="padding-top: 6px !important;">
              We hereby agree to act in accordance with the terms and conditions of this LEASE.
            </td>
            <td class="col-ar" style="padding-top: 6px !important;">
              إقرارا بما تقدم ، بموجب هذا على العمل وفقا لأحكام وشروط هذا الإيجار.
            </td>
          </tr>
        </table>

        <!-- Signatures Block -->
        <table class="signatures-block" style="margin-top: 22px;">
          <tr>
            <td style="width: 50%; padding-right: 10px;">
              <div style="font-weight: 700; font-size: 10pt;">NAME OF LANDLORD</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl; text-align: left; font-weight: 700;">(اسم المؤجر)</div>
              <div style="margin-top: 4px;">${d.landlordSignNameEn}</div>
              <div>${d.landlordPoBox ? `P.O.Box: ${d.landlordPoBox}, ` : ""}${(d.landlordAddressEn || "").replace(/,\s*/g, "-")}</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl; text-align: left;">${d.landlordSignNameAr}</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl; text-align: left;">${d.landlordPoBox ? `ص .ب رقم: ${d.landlordPoBox} ، ` : ""}${d.landlordAddressAr}</div>
            </td>
            <td style="width: 50%; padding-left: 10px; text-align: right;">
              <div style="font-weight: 700; font-size: 10pt;">NAME OF TENANT</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl; font-weight: 700;">(اسم المستأجر)</div>
              <div style="margin-top: 4px;">${d.tenantSignNameEn}</div>
              <div>${d.tenantPoBox && d.tenantPoBox !== "—" ? `P.O.Box: ${d.tenantPoBox}, ` : ""}${(d.tenantAddressEn || "").replace(/\s*–\s*/g, "-")}</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl;">${d.tenantSignNameAr}</div>
              <div style="font-family: 'Cairo', sans-serif; direction: rtl;">${d.tenantPoBox && d.tenantPoBox !== "—" ? `ص .ب رقم :${d.tenantPoBox} ، ` : ""}${d.tenantAddressAr}</div>
            </td>
          </tr>
        </table>
      </div>
    </div>
    <div class="page-footer">
      <div><strong>4</strong> | Page</div>
    </div>
  </div>
  <script>
    // Each clause page is enlarged until it fills the A4 sheet, so no page ends with a large empty block.
    // The last page (signatures) keeps its fixed compact size.
    (function () {
      function fitPages() {
        var probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;height:297mm;width:1px';
        document.body.appendChild(probe);
        var limit = probe.offsetHeight;
        document.body.removeChild(probe);
        var sheets = document.querySelectorAll('.page-sheet');
        Array.prototype.forEach.call(sheets, function (sheet) {
          if (sheet.querySelector('.page4-tight')) return;
          var best = 1;
          // Measure the natural height of the content, not the stretched A4 sheet.
          sheet.style.minHeight = '0';
          for (var s = 1; s <= 1.45; s += 0.02) {
            sheet.style.setProperty('--fs', String(s));
            if (sheet.offsetHeight > limit - 6) break;
            best = s;
          }
          sheet.style.setProperty('--fs', String(best));
          sheet.style.minHeight = '';
        });
      }
      window.addEventListener('load', function () {
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitPages); else fitPages();
      });
    })();
  </script>
</body>
</html>`;
}

export function printBilingualLeaseContract(data: Partial<LeaseContractData> | any): void {
  const html = generateBilingualLeaseContractHtml(data);
  const printWindow = window.open("", "_blank", "width=920,height=1000,menubar=no,toolbar=no,location=no,status=no");
  if (printWindow) {
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.setTimeout(() => {
      printWindow.focus();
    }, 400);
  } else {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    document.body.appendChild(iframe);
    const doc = iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      window.setTimeout(() => {
        document.body.removeChild(iframe);
      }, 2000);
    }
  }
}
