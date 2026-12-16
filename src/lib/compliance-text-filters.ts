/**
 * Shared text classification and retention helpers for JORT / compliance feeds.
 * Safe for both Server Actions and Client Components.
 */

export const JORT_RETENTION_DAYS = 60;
export const JORT_RETENTION_MS = JORT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

export function normalizeComplianceSearchText(value: string): string {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u00C0-\u024F]/g, (ch) => ch.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
    .replace(/[\u064B-\u0652\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ـ/g, '')
    .replace(/\bassurance\s+s\b/g, 'assurances')
    .replace(/\s+/g, ' ')
    .trim();
}

const TAKAFUL_INDICATOR_PATTERNS: RegExp[] = [
  /\btakaful\b/i,
  /\bretakaful\b/i,
  /\bre-takaful\b/i,
  /تامين(?:ات)?\s+تكافلي(?:ة)?/i,
  /التامين(?:ات)?\s+التكافلي(?:ة)?/i,
  /مؤسس(?:ة|ات)\s+التامين\s+التكافلي/i,
  /شرك(?:ة|ات)\s+التامين\s+التكافلي/i,
  /نشاط\s+التامين\s+التكافلي/i,
  /التامين\s+التكافلي/i,
  /comite\s+de\s+supervision\s+de\s+la\s+(?:sharia|charia|chari[aâ])/i,
  /supervision\s+de\s+la\s+(?:sharia|charia|chari[aâ])/i,
  /هيئة\s+الرقابة\s+الشرعية/i,
  /(?:الفصل|فصل)\s*50\s*ثالثا\s+من\s+مجلة\s+التامين/i,
  /\b(?:article|art\.?)\s*50\s*ter\s+du\s+code\s+des\s+assurances/i,
];

const TAKAFUL_SECONDARY_CONTEXT_RX =
  /(?:\b(?:sharia|charia|chari[aâ]|fiqh)\b|فقه\s+المعاملات|رقابة\s+شرعية|تكافلي(?:ة)?)/i;
const INSURANCE_CONTEXT_RX =
  /(?:\bassurances?\b|code des assurances|\btakaful\b|تامين|التامين|مجلة التامين)/i;

const OTHER_INSURANCE_TYPE_PATTERNS: RegExp[] = [
  // French explicit branches / types (excluding generic "assurance" / "code des assurances")
  /\bassurance[- ]vie\b/i,
  /\bassurance\s+sur\s+la\s+vie\b/i,
  /\bassurances?\s+de\s+personnes\b/i,
  /\bassurance\s+de\s+personnes\b/i,
  /\bcapitalisation\b/i,
  /\bnon[- ]vie\b/i,
  /\bbranches?\s+(?:vie|non[- ]vie)\b/i,
  /\bassurance[- ]auto(?:mobile)?\b/i,
  /\bassurance[- ]dommages?\b/i,
  /\bassurances?\s+de\s+dommages\b/i,
  /\bdommages\s+aux\s+biens\b/i,
  /\bassurance\s+responsabilite\b/i,
  /\bresponsabilite\s+civile\b/i,
  /\bassurance[- ]incendie\b/i,
  /\bassurance[- ]transport\b/i,
  /\bassurance[- ]maritime\b/i,
  /\bassurance[- ]aerienne\b/i,
  /\bassurance[- ]agricole\b/i,
  /\bassurance[- ]credit\b/i,
  /\bassurance[- ]caution\b/i,
  /\bassurance[- ](?:des\s+)?export(?:ation)?s?\b/i,
  /\bassurance[- ]maladie\b/i,
  /\bassurance[- ]sante\b/i,
  /\bassurance[- ]groupe\b/i,
  /\bassurance[- ]multirisque\b/i,
  /\bmicro[- ]assurance\b/i,
  /\bbancassurance\b/i,
  /\bassurances?\s+(?:conventionnelle?s?|classique?s?|traditionnelle?s?|mutuelle?s?)\b/i,
  /\bmutuelles?\s+d['’ ]assurance\b/i,
  /\btoutes?\s+(?:les\s+)?branches?\s+d['’ ]assurance\b/i,
  /\btous\s+(?:les\s+)?types?\s+d['’ ]assurance\b/i,
  /\bautres?\s+(?:types?|branches?|categories?)\s+d['’ ]assurance\b/i,
  // Arabic explicit branches / types
  /التامين\s+علي\s+الحياة/i,
  /تامين\s+علي\s+الحياة/i,
  /تكوين\s+الاموال/i,
  /تامين\s+الاشخاص/i,
  /التامين\s+علي\s+الاشخاص/i,
  /تامينات\s+الاشخاص/i,
  /تامين\s+الاضرار/i,
  /التامين\s+علي\s+الاضرار/i,
  /تامين\s+السيارات/i,
  /التامين\s+علي\s+السيارات/i,
  /المسؤولية\s+المدنية/i,
  /تامين\s+الصادرات/i,
  /التامين\s+علي\s+الصادرات/i,
  /تامين\s+القروض/i,
  /التامين\s+الفلاحي/i,
  /التامين\s+البحري/i,
  /تامين\s+الحريق/i,
  /تامين\s+النقل/i,
  /التامين\s+الجماعي/i,
  /التامين\s+الصحي/i,
  /التامين\s+علي\s+المرض/i,
  /التامين\s+المصغر/i,
  /التامين\s+البنكي/i,
  /التامين\s+التقليدي/i,
  /تامين\s+تقليدي/i,
  /التامين\s+التعاوني/i,
  /التامين\s+التعاضدي/i,
  /تامين\s+غير\s+الحياة/i,
  /جميع\s+اصناف\s+التامين/i,
  /مختلف\s+اصناف\s+التامين/i,
  /اصناف\s+التامين\s+الاخري/i,
  /فروع\s+التامين\s+الاخري/i,
  /باقي\s+اصناف\s+التامين/i,
  /ضحايا\s+حوادث\s+المرور/i,
  /victimes\s+d['’ ]accidents\s+de\s+la\s+circulation/i,
];

function mentionsOtherInsuranceType(normText: string): boolean {
  if (OTHER_INSURANCE_TYPE_PATTERNS.some((rx) => rx.test(normText))) {
    return true;
  }
  // Reassurance counts as another type only when it is not Takaful reinsurance ("retakaful" / "réassurance takaful")
  if (/\breassurance\b(?!\s*(?:takaful|islamique))/.test(normText) && !/\btakaful\s+(?:et\s+(?:de\s+)?)?reassurance\b/.test(normText)) {
    return true;
  }
  if (/اعادة\s+التامين(?!\s+التكافلي)/.test(normText) && !/التكافلي\s+و?اعادة\s+التامين/.test(normText)) {
    return true;
  }
  return false;
}

/**
 * Returns true when a text discusses Takaful insurance (including Sharia supervision committees)
 * without citing any other type/branch of insurance.
 */
export function isTakafulOnlyInsuranceText(rawText: string): boolean {
  if (!rawText || !rawText.trim()) return false;
  const norm = normalizeComplianceSearchText(rawText);

  const hasDirectTakaful = TAKAFUL_INDICATOR_PATTERNS.some((rx) => rx.test(norm));
  const hasSecondaryTakaful =
    TAKAFUL_SECONDARY_CONTEXT_RX.test(norm) && INSURANCE_CONTEXT_RX.test(norm);

  if (!hasDirectTakaful && !hasSecondaryTakaful) {
    return false;
  }

  return !mentionsOtherInsuranceType(norm);
}

export function isWithinJortRetentionWindow(
  isoDate?: string,
  nowMs: number = Date.now(),
  retentionDays: number = JORT_RETENTION_DAYS
): boolean {
  if (!isoDate) return false;
  const parsed = new Date(isoDate).getTime();
  if (Number.isNaN(parsed)) return false;
  return nowMs - parsed <= retentionDays * 24 * 60 * 60 * 1000;
}
