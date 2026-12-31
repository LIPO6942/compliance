import type { JortReconstructionCursor } from '@/types/compliance';

const JORT_RECON_SERVER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    Origin: 'https://jort.tn',
    Referer: 'https://jort.tn/',
    Accept: 'application/json',
};

const AR_C1 = ['ا', 'م', 'ت', 'ع', 'ب', 'ف', 'و', 'ي', 'ل', 'أ', 'إ', 'ج', 'ق', 'س', 'ك', 'ن', 'ح', 'ص', 'د', 'ر', 'ش', 'ه', 'ض', 'خ', 'ط', 'ذ', 'غ', 'ز', 'ث', 'ظ'];
const AR_C_NEXT = ['ا', 'ل', 'م', 'ن', 'ت', 'ر', 'ي', 'و', 'ع', 'ب', 'ق', 'د', 'س', 'ف', 'ح', 'ج', 'ك', 'ص', 'ه', 'ض', 'ة', 'ى', 'أ', 'إ', 'ش', 'ط', 'ذ', 'غ', 'خ', 'ز', 'ث', 'ظ', 'ؤ', 'ئ', 'آ'];
const AR_AFTER_AL = ['م', 'ت', 'ع', 'ق', 'ف', 'ص', 'ب', 'س', 'ن', 'ا', 'ج', 'ح', 'د', 'و', 'ك', 'ر', 'ل', 'ي', 'ش', 'ذ', 'ض', 'خ', 'غ', 'ط', 'ه', 'ز', 'ث', 'ظ'];
const AR_AFTER_B = ['م', 'ا', 'ق', 'ع', 'ت', 'ل', 'ن', 'س', 'ح', 'ر', 'ص', 'و', 'ي', 'ش', 'ج', 'ف', 'ك', 'د', 'ض', 'أ', 'إ', 'ط', 'غ', 'خ', 'ز', 'ث', 'ظ'];
const AR_AFTER_W = ['ا', 'ي', 'ت', 'م', 'ع', 'ل', 'ك', 'ق', 'ن', 'ص', 'ح', 'ب', 'س', 'ف', 'ر', 'ج', 'د', 'ض', 'أ', 'إ', 'ه', 'ش', 'ط', 'خ', 'غ', 'ز', 'ذ', 'ث', 'ظ'];
const AR_AFTER_T = ['ا', 'ح', 'م', 'ع', 'ج', 'خ', 'س', 'ف', 'ق', 'ك', 'ن', 'و', 'ي', 'ص', 'ض', 'ر', 'ب', 'ل', 'د', 'ش', 'ط', 'ذ', 'غ', 'ز', 'ث', 'ظ'];
const FR_CHARS = ['d', 'l', 'e', 'a', 'p', 'c', 's', 'r', 'o', 'i', 'm', 'n', 't', 'u', 'f', 'v', 'b', 'q', 'g', 'j', 'h', 'é', 'à', 'ê', 'è', 'x', 'y', 'z'];

const AR_NUM_HINTS: Array<[RegExp, string]> = [
    [/إثني\s+عشر|اثني\s+عشر|إثنى\s+عشر|اثنى\s+عشر/, '12'],
    [/ثلاثين/, '30'],
    [/ثلاثة/, '3'],
    [/عشرين/, '20'],
    [/عشرة/, '10'],
    [/خمسين/, '50'],
    [/خمسة/, '5'],
    [/ستين/, '60'],
    [/ستة/, '6'],
    [/مائة/, '100'],
];

const WEAK_TWO = new Set([
    'على', 'في', 'من', 'الى', 'عن', 'مع', 'او', 'ان', 'كل', 'عند', 'بعد', 'قبل', 'هذا', 'هذه',
    'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'par', 'pour', 'sur', 'dans',
]);
const STOPS = new Set([
    'من', 'في', 'على', 'عن', 'الى', 'إلى', 'ما', 'او', 'أو', 'ان', 'أن',
    'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'à', 'par', 'pour', 'sur', 'dans', 'qui', 'que', 'un', 'une',
]);
const AR_2CHAR_WORDS = new Set([
    'من', 'في', 'أو', 'او', 'أن', 'ان', 'إذ', 'عن', 'مع', 'كل', 'به', 'ما', 'لا', 'قد', 'تم', 'بن', 'ذي', 'بل', 'كم', 'لم', 'لن', 'هو', 'هي', 'هم',
]);
const BOILERPLATE = new Set([
    'المالية', 'لسنة', 'تنقيحه', 'واتمامه', 'إتمامه', 'بالنصوص', 'اللاحقة', 'المؤرخ', 'المتعلق', 'بقانون', 'ديسمبر', 'يناير', 'جانفي', 'فيفري', 'مارس',
]);

const PUNCT_ALIGN = new Set([...'-\u2013\u2014.,:;()«»"\'/*#٭•،؛']);

const GLOBAL_JORT_SEARCH_CACHE_TTL_MS = 15 * 60 * 1000;
const GLOBAL_JORT_SEARCH_CACHE_MAX = 600;
const globalJortSearchCache = new Map<string, { ts: number; hits: PublicHit[]; total: number; ok: boolean }>();
let globalJortCooldownUntil = 0;

function readGlobalSearchCache(key: string): { hits: PublicHit[]; total: number; ok: boolean } | undefined {
    const entry = globalJortSearchCache.get(key);
    if (!entry) return undefined;
    if (Date.now() - entry.ts > GLOBAL_JORT_SEARCH_CACHE_TTL_MS) {
        globalJortSearchCache.delete(key);
        return undefined;
    }
    return { hits: entry.hits, total: entry.total, ok: entry.ok };
}

function writeGlobalSearchCache(key: string, val: { hits: PublicHit[]; total: number; ok: boolean }): void {
    if (!val.ok) return;
    if (globalJortSearchCache.size >= GLOBAL_JORT_SEARCH_CACHE_MAX) {
        const firstKey = globalJortSearchCache.keys().next().value;
        if (firstKey !== undefined) globalJortSearchCache.delete(firstKey);
    }
    globalJortSearchCache.set(key, { ts: Date.now(), hits: val.hits, total: val.total, ok: true });
}

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function toWesternNum(input: string): string {
    return input.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function repairJortOcrString(raw: string): string {
    let s = raw
        .replace(/^\s*(?:\.{2,}|…)+\s*/, '')
        .replace(/\s*(?:\.{2,}|…)+\s*$/, '');
    const pairs: Array<[RegExp, string]> = [
        [/الك\s+وميسا/g, 'الكوميسا'], [/ضحا\s+يا/g, 'ضحايا'], [/ض\s+حايا/g, 'ضحايا'],
        [/الزلكا\s+ف/g, 'الزلكاف'], [/ا\s+لسوق/g, 'السوق'], [/ال\s+سوق/g, 'السوق'],
        [/الف\s+ردية/g, 'الفردية'], [/إط\s+ار/g, 'إطار'], [/اط\s+ار/g, 'اطار'],
        [/التأم\s+ين/g, 'التأمين'], [/الق\s+وانين/g, 'القوانين'], [/بع\s+نوان/g, 'بعنوان'],
        [/إف\s+ريقية/g, 'إفريقية'], [/ا\s+لإفريقية/g, 'الإفريقية'], [/د\s+نانير/g, 'دنانير'],
        [/الجماع\s+ية/g, 'الجماعية'], [/المك\s+لف/g, 'المكلف'], [/التام\s+ين/g, 'التأمين'],
        [/الم\s+شتركين/g, 'المشتركين'], [/الصادرا\s+ت/g, 'الصادرات'], [/قر\s+ار/g, 'قرار'],
        [/الم\s+تعلق/g, 'المتعلق'], [/الفر\s+دية/g, 'الفردية'], [/تأ\s+مين/g, 'تأمين'],
        [/تنقيح\s+ه/g, 'تنقيحه'], [/إ\s+تمامه/g, 'إتمامه'], [/ت\s+كفل/g, 'تكفل'],
        [/ح\s+يز/g, 'حيز'], [/إتفا\s+قية/g, 'إتفاقية'], [/بمقتض\s+ى/g, 'بمقتضى'],
        [/الإلغاءا\s+ت/g, 'الإلغاءات'], [/الإدعاءا\s+ت/g, 'الإدعاءات'],
        [/كتتا\s+ب/g, 'كتاب'], [/تجد\s+يد/g, 'تجديد'], [/ات\s+فاقية/g, 'اتفاقية'],
        [/صناع\s+ة/g, 'صناعة'], [/عبار\s+ة/g, 'عبارة'], [/المؤم\s+ن/g, 'المؤمن'],
        [/ا\s+لإجراء/g, 'الإجراء'], [/متعا\s+مل/g, 'متعامل'], [/الش\s+هر/g, 'الشهر'],
        [/الإج\s+راء/g, 'الإجراء'], [/ا\s+لوزير/g, 'الوزير'],
        [/:{2,}/g, ':'], [/,,+/g, ','],
        [/\bassurance\s+s\b/gi, 'assurances'],
        [/\bnotam\s+ment\b/gi, 'notamment'],
        [/\bConstit\s+ution\b/gi, 'Constitution'],
        [/\bم\s+ن\s+/g, 'من '], [/\bف\s+ي\s+/g, 'في '],
    ];
    for (const [rx, good] of pairs) {
        s = s.replace(rx, good);
    }
    return s
        .replace(/[٭\u066D]/g, '•')
        .replace(/([»"])\.\1\./g, '$1.')
        .replace(/([»"])\.\s*\./g, '$1.')
        .replace(/"{2,}/g, '"')
        .replace(/»{2,}/g, '»')
        .replace(/\n\s*[-•]\s*\.\s*(?=\n|$)/g, '\n');
}

function cleanSnippetHtml(raw?: string): string {
    if (!raw) return '';
    return repairJortOcrString(
        raw
            .replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&')
            .replace(/&quot;/gi, '"')
            .replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, "'")
            .replace(/&laquo;/gi, '«')
            .replace(/&raquo;/gi, '»')
            .replace(/&deg;/gi, '°')
            .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
            .replace(/<\/?mark>/gi, '')
    );
}

interface AlignResult {
    norm: string;
    startMap: number[];
    endMap: number[];
}

export function normalizeJortAlign(s: string): AlignResult {
    const out: string[] = [];
    const startMap: number[] = [];
    const endMap: number[] = [];
    let i = 0;
    let lastSpace = false;
    while (i < s.length) {
        const chStart = i;
        let ch = s[i];
        if ((ch >= '\u064B' && ch <= '\u065F') || ch === '\u0670' || ch === '\u0640') {
            if (endMap.length > 0 && endMap[endMap.length - 1] === i) {
                endMap[endMap.length - 1] = i + 1;
            }
            i += 1;
            continue;
        }
        if (ch === 'أ' || ch === 'إ' || ch === 'آ') ch = 'ا';
        else if (ch === 'ى') ch = 'ي';
        else if (ch === 'ة') ch = 'ه';
        else if ('éèêë'.includes(ch)) ch = 'e';
        else if ('àâä'.includes(ch)) ch = 'a';
        else if ('îï'.includes(ch)) ch = 'i';
        else if ('ôö'.includes(ch)) ch = 'o';
        else if ('ùûü'.includes(ch)) ch = 'u';
        else if (ch === 'ç') ch = 'c';
        else if (PUNCT_ALIGN.has(ch)) ch = ' ';

        if (/\s/.test(ch)) {
            if (out.length > 0 && !lastSpace) {
                out.push(' ');
                startMap.push(chStart);
                endMap.push(i + 1);
                lastSpace = true;
            }
            i += 1;
            continue;
        }

        if (ch === '%' && i + 1 < s.length && /\d/.test(s[i + 1])) {
            let j = i + 1;
            while (j < s.length && /\d/.test(s[j])) {
                out.push(s[j]);
                startMap.push(j);
                endMap.push(j + 1);
                j += 1;
            }
            out.push('%');
            startMap.push(chStart);
            endMap.push(j);
            lastSpace = false;
            i = j;
            continue;
        }

        out.push(ch.toLowerCase());
        startMap.push(chStart);
        endMap.push(i + 1);
        lastSpace = false;
        i += 1;
    }
    return { norm: out.join(''), startMap, endMap };
}

export function sanitizeJortFtsQuery(q: string): string {
    return q
        .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
        .replace(/[\^:]/g, ' ')
        .replace(/(^|[\s(])"\*+/g, '$1"')
        .replace(/(^|[\s(])\*+/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();
}

function tokWords(seg: string): string[] {
    const cleanSeg = toWesternNum(seg).replace(/[\u064B-\u065F\u0670\u0640]/g, '');
    const raw = cleanSeg.match(/%?[0-9]+%?|[\p{L}\p{N}]+/gu) || [];
    return raw.filter(w => !/^(?:AND|OR|NOT|NEAR)$/i.test(w));
}

function isSafeOverlap(sub: string, wc: number, minChars = 9, minWords = 2): boolean {
    const s = sub.trim();
    if (s.length < minChars || wc < minWords) return false;
    if (wc >= 3) return true;
    if (wc === 2) {
        if (s.length >= 14) return true;
        return s.length >= 11 && !WEAK_TWO.has(s.split(' ')[0]);
    }
    return false;
}

const AR_NOUN_EQUIV_GROUPS: string[][] = [
    ['دينار', 'دنانير'], ['شهر', 'اشهر', 'شهور'], ['يوم', 'ايام'],
    ['عام', 'اعوام'], ['سنه', 'سنوات'], ['مره', 'مرات'], ['قسط', 'اقساط'],
];

function contradictsLeftCtx(baseBeforeNorm: string, snipBeforeNorm: string): boolean {
    const b = baseBeforeNorm.trim();
    const s = snipBeforeNorm.trim();
    if (s.length < 2 || b.length < 2) return false;
    const k = Math.min(b.length, s.length, 28);
    const bEnd = b.slice(-k).split(/\s+/).filter(Boolean);
    const sEnd = s.slice(-k).split(/\s+/).filter(Boolean);
    const stemMatch = (a: string, c: string): boolean => {
        if (a.endsWith(c) || c.endsWith(a)) return true;
        const sa = a.replace(/ا$/, '');
        const sc = c.replace(/ا$/, '');
        if (a.length >= 4 && c.length >= 4 && sa === sc) return true;
        return AR_NOUN_EQUIV_GROUPS.some(grp => grp.includes(sa) && grp.includes(sc));
    };
    if (bEnd.length && sEnd.length && bEnd[bEnd.length - 1].length >= 2 && sEnd[sEnd.length - 1].length >= 2) {
        if (!stemMatch(bEnd[bEnd.length - 1], sEnd[sEnd.length - 1])) return true;
    }
    if (bEnd.length >= 2 && sEnd.length >= 2 && bEnd[bEnd.length - 2].length >= 2 && sEnd[sEnd.length - 2].length >= 2) {
        if (!stemMatch(bEnd[bEnd.length - 2], sEnd[sEnd.length - 2])) return true;
    }
    return false;
}

function contradictsRightCtx(docAfterNorm: string, snipAfterNorm: string): boolean {
    const d = docAfterNorm.trim().split(/\s+/).filter(Boolean);
    const s = snipAfterNorm.trim().split(/\s+/).filter(Boolean);
    if (d.length && s.length && d[0].length >= 1 && s[0].length >= 1) {
        if (!d[0].startsWith(s[0]) && !s[0].startsWith(d[0])) return true;
    }
    return false;
}

function violatesLawYearPlausibility(base: string, add: string): boolean {
    const combined = `${base.slice(-120)}${add.slice(0, 80)}`;
    const m = combined.match(/المؤرخ\s+في\s+\d{1,2}\s+\S+\s+(20\d{2}|19\d{2})\s+المتعلق\s+بقانون\s+المالية\s+لسنة\s+(20\d{2}|19\d{2})\b/);
    if (m) {
        const sigY = Number(m[1]);
        const budY = Number(m[2]);
        if (budY < sigY || budY > sigY + 1) return true;
    }
    return false;
}

function wordSuffixFromEnd(s: string, endPos: number, minChars = 10): string {
    let start = endPos;
    let wordsSeen = 0;
    while (start > 0) {
        while (start > 0 && s[start - 1] === ' ') start--;
        while (start > 0 && s[start - 1] !== ' ') start--;
        wordsSeen++;
        if (wordsSeen >= 2 && endPos - start >= minChars) break;
        if (wordsSeen >= 5) break;
    }
    return s.slice(start, endPos).trim();
}

function tokensEquiv(a: string, b: string): boolean {
    if (a === b) return true;
    const sa = a.replace(/ا$/, '');
    const sc = b.replace(/ا$/, '');
    if (a.length >= 4 && b.length >= 4 && sa === sc) return true;
    return AR_NOUN_EQUIV_GROUPS.some(grp => grp.includes(sa) && grp.includes(sc));
}

function tokenSeqMatches(aStr: string, bStr: string, minToks = 2, maxToks = 6): boolean {
    const aToks = aStr.trim().split(/\s+/).filter(Boolean);
    const bToks = bStr.trim().split(/\s+/).filter(Boolean);
    const n = Math.min(aToks.length, bToks.length, maxToks);
    if (n < minToks) return false;
    for (let i = 0; i < n; i++) {
        if (tokensEquiv(aToks[i], bToks[i])) continue;
        // Allow truncated last token when `b` (the new snippet addition) is cut mid-word
        if (i === n - 1 && i === bToks.length - 1 && bToks[i].length >= 2 && aToks[i].startsWith(bToks[i])) {
            continue;
        }
        return false;
    }
    return true;
}

function findEquivSeqEnds(haystack: string, needle: string, maxStart: number): number[] {
    const ends: number[] = [];
    const seen = new Set<number>();
    const addEnd = (endIdx: number) => {
        if (!seen.has(endIdx)) {
            seen.add(endIdx);
            ends.push(endIdx);
        }
    };
    let pos = haystack.indexOf(needle);
    while (pos !== -1 && pos < maxStart) {
        addEnd(pos + needle.length);
        pos = haystack.indexOf(needle, pos + 4);
    }
    const nToks = needle.trim().split(/\s+/).filter(Boolean);
    if (nToks.length >= 2) {
        const sliceH = haystack.slice(0, Math.min(haystack.length, maxStart + needle.length + 24));
        const hToks: Array<{ tok: string; start: number; end: number }> = [];
        const rx = /\S+/g;
        let m: RegExpExecArray | null;
        while ((m = rx.exec(sliceH)) !== null) {
            hToks.push({ tok: m[0], start: m.index, end: m.index + m[0].length });
        }
        for (let i = 0; i <= hToks.length - nToks.length; i++) {
            if (hToks[i].start >= maxStart) break;
            let ok = true;
            for (let j = 0; j < nToks.length; j++) {
                const ht = hToks[i + j].tok;
                const nt = nToks[j];
                if (tokensEquiv(ht, nt)) continue;
                if (j === 0 && nToks.length >= 3 && nt.length >= 2 && ht.endsWith(nt)) continue;
                ok = false;
                break;
            }
            if (ok) addEnd(hToks[i + nToks.length - 1].end);
        }
    }
    return ends;
}

function repeatsEarlierContinuation(base: string, sub: string, nAdd: string, midWordJoin = false): boolean {
    if (!nAdd) return false;
    const nBase = normalizeJortAlign(base).norm.trimEnd();
    let endOfSub = nBase.length;
    if (!sub || !nBase.endsWith(sub)) {
        const lsp = nBase.lastIndexOf(' ');
        if (sub && lsp > 10 && nBase.slice(0, lsp).endsWith(sub)) {
            endOfSub = lsp;
        } else if (sub) {
            const rIdx = nBase.lastIndexOf(sub, Math.max(0, nBase.length - 40));
            if (rIdx >= 0) endOfSub = rIdx + sub.length;
        }
    }
    const checkSub = sub.length >= 16
        ? sub
        : wordSuffixFromEnd(nBase, endOfSub, 14);
    if (checkSub.length < 10) return false;
    const checkMatchesAt = (chk: string, addCmp: string, matchEndPos: number): boolean => {
        if (chk.length < 10 || addCmp.length < 3) return false;
        const cutoff = matchEndPos - chk.length - 4;
        if (cutoff < 15) return false;
        for (const endIdx of findEquivSeqEnds(nBase, chk, cutoff)) {
            const afterEarlier = nBase.slice(endIdx).trimStart();
            const cmpLen = Math.min(addCmp.length, afterEarlier.length);
            if (cmpLen >= 5 && afterEarlier.slice(0, cmpLen) === addCmp.slice(0, cmpLen)) {
                return true;
            }
            if (addCmp.length >= 3 && chk.length >= 16 && afterEarlier.startsWith(addCmp)) {
                return true;
            }
            if (tokenSeqMatches(afterEarlier, addCmp, 2, 6)) {
                return true;
            }
        }
        return false;
    };
    if (checkMatchesAt(checkSub, nAdd, endOfSub)) return true;
    // If the overlap split a word mid-token (e.g., "دين" + "ار" vs earlier "دنانير", or "ت" + "أم" vs "تأمين"), also compare the completed word!
    const lastSpChk = checkSub.lastIndexOf(' ');
    if (midWordJoin && lastSpChk >= 0) {
        const droppedTok = checkSub.slice(lastSpChk + 1);
        const beforeTokEnd = endOfSub - droppedTok.length - 1;
        const baseChk = lastSpChk >= 10
            ? checkSub.slice(0, lastSpChk).trimEnd()
            : (beforeTokEnd > 10 ? wordSuffixFromEnd(nBase, beforeTokEnd, 10) : '');
        if (droppedTok && baseChk.length >= 10 && checkMatchesAt(baseChk, `${droppedTok}${nAdd}`, beforeTokEnd)) {
            return true;
        }
    }
    return false;
}

export function mergeJortForwardPro(
    doc: string,
    snip: string,
    options: { minChars?: number; minWords?: number; requireLeftVerify?: boolean; allowRepeat?: boolean } = {}
): string | null {
    const { minChars = 9, minWords = 2, requireLeftVerify = false, allowRepeat = false } = options;
    if (!doc || !snip || doc.length > 16000) return null;
    const tailWin = doc.slice(-280);
    const { norm: nTailRaw, startMap: smTail } = normalizeJortAlign(tailWin);
    const nTail = nTailRaw.trimEnd();
    const { norm: nSnip, startMap: smSnip, endMap: emSnip } = normalizeJortAlign(snip);

    const lead = nSnip.length - nSnip.trimStart().length;
    const offsets = [lead];
    const fsp = nSnip.indexOf(' ', lead);
    if (fsp > lead && fsp <= lead + 14) {
        offsets.push(fsp + 1);
    }

    const finishMerge = (
        base: string,
        snipText: string,
        rawCut: number,
        snipOvStart: number,
        baseOvStartInTail: number,
        subNorm: string
    ): string | null => {
        let b = base;
        let add = snipText.slice(rawCut);
        if (requireLeftVerify && snipOvStart < 12) {
            const wordsOv = subNorm.trim().split(/\s+/).filter(Boolean);
            const rawOvStartWin = snipText.slice(Math.max(0, snipOvStart - 2), Math.min(snipText.length, snipOvStart + 24));
            const startsAtClause = /^\s*(?:\(\d{1,3}\)|\d{1,3}\))\s+\S+/.test(rawOvStartWin);
            const preBaseRaw = tailWin.slice(0, baseOvStartInTail);
            const baseAtBoundary = preBaseRaw.length === 0 || /(?:^|\n|[.!؟؛»:])\s*[\(\s]*$/.test(preBaseRaw);
            const nFullB = normalizeJortAlign(b).norm;
            const nSubCheck = subNorm.trim();
            const firstIdxB = nFullB.indexOf(nSubCheck);
            const uniqueInBase = firstIdxB >= 0 && nFullB.indexOf(nSubCheck, firstIdxB + 1) === -1;
            if (!(startsAtClause && baseAtBoundary && nSubCheck.length >= 24 && wordsOv.length >= 4 && uniqueInBase)) {
                return null;
            }
        }
        if (snipOvStart > 3 && baseOvStartInTail > 3) {
            const leftB = normalizeJortAlign(tailWin.slice(0, baseOvStartInTail)).norm;
            const leftS = normalizeJortAlign(snipText.slice(0, snipOvStart)).norm;
            if (contradictsLeftCtx(leftB, leftS)) return null;
        }
        if (violatesLawYearPlausibility(b, add)) return null;
        if (/(?:عبارة|عباره)\s*["«][^"»]{2,45}["»]\s*\S{0,8}$/.test(b.slice(-70)) && !/["«»]|الواردة/.test(snipText.slice(0, Math.max(60, rawCut + 25)))) {
            return null;
        }
        if (/^\s*["»]/.test(add) && !/["«][^"»]*$/.test(b.slice(-80))) {
            return null;
        }
        const preWin = snipText.slice(Math.max(0, snipOvStart - 25), snipOvStart);
        if (/["«][^"»]*$/.test(preWin) && !/["«][^"»]*$/.test(b.slice(-80))) {
            return null;
        }
        if (b.trimEnd().endsWith('(') && add.trimStart().startsWith('(')) {
            add = add.replace(/^\s*\(/, '');
        }
        if (add.startsWith(')') && b.trimEnd().endsWith(')')) {
            add = add.slice(1);
        }
        if (b.trimEnd().endsWith('.') && /^\s*\.(?!\.)/.test(add)) {
            add = add.replace(/^\s*\./, '');
        }
        const bTrimTail = b.trimEnd();
        const bLastPunct = bTrimTail.slice(-1);
        if ((bLastPunct === ':' || bLastPunct === '؛' || bLastPunct === '،') && add.trimStart().startsWith(bLastPunct)) {
            add = add.replace(new RegExp(`^\\s*${escapeRegExp(bLastPunct)}`), '');
        }
        if (/["»]\.$/.test(bTrimTail) && /^\s*["»]\.?/.test(add)) {
            add = add.replace(/^\s*["»]\.?/, '');
        } else if (/["»]$/.test(bTrimTail) && /^\s*["»]\./.test(add)) {
            add = add.replace(/^\s*["»]/, '');
        }
        if (b.trimEnd().endsWith('-') && /^\s*:/.test(add)) {
            b = b.trimEnd().slice(0, -1).trimEnd();
            add = ':' + add.replace(/^\s*:/, '');
        }
        // Strip running OR mid-word-truncated JORT page footers after closing punctuation (`\n\nعد`, `عدد 118`, `صفحة ...`, `الرائد الرسمي`)
        const pageFooterCutRx = /([.!؟؛»][ \t]*)\n+\s*(?:عدد(?:\s+\d+)?|عد|صفحة(?:\s+\d+)?|صفح|الرائد(?:\s+الرسمي)?|الرا|N°(?:\s*\d+)?|Page(?:\s+\d+)?|Pag|Journal(?:\s+[Oo]fficiel)?|Jour)(?:[^\n]{0,80})?(?:\s*\n+[^\n]{0,40})?$/iu;
        if (pageFooterCutRx.test(add)) {
            add = add.replace(pageFooterCutRx, '$1').trimEnd();
        } else {
            const addEndCut = /\n+\s*(?:عدد\s+\d+(?:\s*\n+\s*ال[^\n]*)?|صفحة\s+\d+(?:\s*\|\s*[^\n]*)?|الرائد\s+الرسمي(?:\s+لل[^\n]*)?|N°\s*\d+\s*\n+[^\n]*|Page\s+\d+(?:\s*\|\s*[^\n]*)?|Journal\s+[Oo]fficiel[^\n]*)(?:\s*\n+[^\n]{0,30})?$/iu;
            add = add.replace(addEndCut, '').trimEnd();
        }
        // Also catch case where closing `.` is at end of `b` and `add` itself starts directly with `\n\nعد` / `\nصفحة`
        if (/[.!؟؛»]\s*$/.test(b) && /^\s*\n+\s*(?:عدد|عد|صفحة|صفح|الرائد|الرا|N°|Page|Pag|Journal|Jour)\b/iu.test(add)) {
            return null;
        }
        if (add.trim().length < 1) return null;
        const nTailCheck = normalizeJortAlign(b.slice(-Math.max(48, add.length + 24))).norm.trimEnd();
        const nAdd = normalizeJortAlign(add).norm.trim();
        if (nAdd.length >= 10 && nTailCheck.includes(nAdd)) return null;
        const midWordJoin = Boolean(b && !/\s$/.test(b) && add && !/^\s/.test(add) && !(rawCut > 0 && /\s/.test(snipText[rawCut - 1])));
        if (!allowRepeat && repeatsEarlierContinuation(b, subNorm, nAdd, midWordJoin)) return null;
        if (b.endsWith('\n-.') || /\n\s*[-•]\s*\.\s*$/.test(b)) {
            b = b.replace(/\n\s*[-•]\s*\.\s*$/, '\n').trimEnd();
        }
        add = add.replace(/^\s*\.\s*\n+\s*(?=[-•])/, '');
        const needSp = Boolean(b && !/\s$/.test(b) && rawCut > 0 && /\s/.test(snipText[rawCut - 1]) && !/^\s/.test(add));
        return b + (needSp ? ' ' : '') + add;
    };

    for (const off of offsets) {
        const rem = nSnip.slice(off);
        const maxK = Math.min(nTail.length, rem.length);
        const minKLoop = !requireLeftVerify && off === lead ? 8 : 9;
        for (let k = maxK; k >= minKLoop; k--) {
            const sub = rem.slice(0, k);
            const wc = sub.trim().split(/\s+/).filter(Boolean).length;
            let okPass1 = isSafeOverlap(sub, wc, minChars, minWords);
            if (!okPass1 && !requireLeftVerify && off === lead && wc === 2 && minWords <= 2 && nTail.length > k && nTail[nTail.length - k - 1] !== ' ') {
                const spInSub = sub.indexOf(' ');
                const wStartIdx = nTail.lastIndexOf(' ', nTail.length - k - 1) + 1;
                const fullFirstWord = nTail.slice(wStartIdx, nTail.length - k + spInSub);
                const secondWord = sub.slice(spInSub + 1);
                if (fullFirstWord.length >= 4 && !WEAK_TWO.has(fullFirstWord) && secondWord.length >= 5 && (fullFirstWord.length + 1 + secondWord.length) >= 13) {
                    okPass1 = true;
                }
            }
            if (nTail.endsWith(sub) && okPass1) {
                const ovStart = off < smSnip.length ? smSnip[off] : 0;
                const lastOv = off + k - 1;
                const baseOvNIdx = nTail.length - k;
                const baseOvStart = baseOvNIdx < smTail.length ? smTail[baseOvNIdx] : 0;
                if (lastOv < emSnip.length) {
                    const res = finishMerge(doc, snip, emSnip[lastOv], ovStart, baseOvStart, sub);
                    if (res) return res;
                }
            }
        }
    }

    // Pass 2: complete cut trailing token (`partialTok`), including open numeric parens like `(1` -> `(12)` with mid-word snippet starts
    const lastSpTail = nTail.lastIndexOf(' ');
    if (minWords <= 2 && lastSpTail > 10 && !/\s$/.test(doc)) {
        const nTailPrev = nTail.slice(0, lastSpTail);
        const partialTok = nTail.slice(lastSpTail + 1);
        const rawPartialStartInTail = lastSpTail + 1 < smTail.length ? smTail[lastSpTail + 1] : tailWin.length;
        const rawDocWithoutPartial = doc.slice(0, doc.length - tailWin.length + rawPartialStartInTail);
        const isOpenParenDigit = /^\d{1,3}$/.test(partialTok) && /\(\s*(?:\d{1,3}\s+)*$/.test(rawDocWithoutPartial.trimEnd());

        if (partialTok.length >= 1 && partialTok.length <= 12) {
            for (const off of offsets) {
                const rem = nSnip.slice(off);
                const minSubK = isOpenParenDigit ? 3 : (off === lead && partialTok.length >= 6 ? 2 : (off === lead && partialTok.length >= 4 ? 4 : 8));
                const maxK = Math.min(nTailPrev.length, rem.length);
                for (let k = maxK; k >= minSubK; k--) {
                    const sub = rem.slice(0, k);
                    const wc = sub.trim().split(/\s+/).filter(Boolean).length;
                    const beforeSubIdx = nTailPrev.length - k;
                    const hasLeftBoundary = beforeSubIdx === 0 || nTailPrev[beforeSubIdx - 1] === ' ';
                    let okOv =
                        isSafeOverlap(sub, wc, minChars, minWords) ||
                        (off === lead && sub.includes(' ') && partialTok.length >= 4 && sub.length + 1 + partialTok.length >= 11) ||
                        (off === lead && !sub.includes(' ') && hasLeftBoundary && sub.length >= 2 && partialTok.length >= 6 && sub.length + 1 + partialTok.length >= 11);

                    if (!okOv && isOpenParenDigit && nTailPrev.endsWith(sub)) {
                        if (hasLeftBoundary) {
                            okOv = true;
                        } else if (off > lead) {
                            const clipFrag = nSnip.slice(lead, off - 1).trim();
                            const wPrevSp = nTailPrev.lastIndexOf(' ', beforeSubIdx - 1);
                            const subFirstSp = sub.indexOf(' ');
                            const prevW = nTailPrev.slice(wPrevSp === -1 ? 0 : wPrevSp + 1, beforeSubIdx + (subFirstSp === -1 ? sub.length : subFirstSp));
                            if (clipFrag && prevW.endsWith(clipFrag)) okOv = true;
                        } else if (off === lead && sub.length >= 4) {
                            okOv = true;
                        }
                    }

                    if (nTailPrev.endsWith(sub) && okOv) {
                        const nextTokIdx = off + k + 1;
                        if (nextTokIdx < nSnip.length && nSnip[off + k] === ' ') {
                            const nextSp = nSnip.indexOf(' ', nextTokIdx);
                            const nextTok = nextSp === -1 ? nSnip.slice(nextTokIdx) : nSnip.slice(nextTokIdx, nextSp);
                            if (nextTok.startsWith(partialTok) && nextTok.length > partialTok.length) {
                                const ovStart = off < smSnip.length ? smSnip[off] : 0;
                                const rawNextStart = nextTokIdx < smSnip.length ? smSnip[nextTokIdx] : undefined;
                                const baseOvNIdx = nTailPrev.length - k;
                                const baseOvStart = baseOvNIdx < smTail.length ? smTail[baseOvNIdx] : 0;
                                if (rawNextStart !== undefined) {
                                    if (ovStart > 3 && baseOvStart > 3) {
                                        const leftB = normalizeJortAlign(tailWin.slice(0, baseOvStart)).norm;
                                        const leftS = normalizeJortAlign(snip.slice(0, ovStart)).norm;
                                        if (contradictsLeftCtx(leftB, leftS)) continue;
                                    }
                                    let rest = snip.slice(rawNextStart);
                                    if (rawDocWithoutPartial.endsWith('(') && rest.startsWith('(')) {
                                        rest = rest.slice(1);
                                    }
                                    if (violatesLawYearPlausibility(rawDocWithoutPartial, rest)) continue;
                                    const pass2MidWord = Boolean(rawDocWithoutPartial && !/\s$/.test(rawDocWithoutPartial) && rest && !/^\s/.test(rest));
                                    if (!allowRepeat && repeatsEarlierContinuation(rawDocWithoutPartial, sub, normalizeJortAlign(rest).norm.trim(), pass2MidWord)) continue;
                                    return rawDocWithoutPartial + rest;
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    return null;
}

export function mergeJortBackwardPro(
    doc: string,
    snip: string,
    options: { allowWeakShort?: boolean } = {}
): string | null {
    const allowWeakShort = Boolean(options.allowWeakShort);
    if (!doc || !snip || doc.length > 16000) return null;
    const headWin = doc.slice(0, 280);
    const { norm: nHeadRaw } = normalizeJortAlign(headWin);
    const nHead = nHeadRaw.trimStart();
    const { norm: nSnip, startMap: smSnip } = normalizeJortAlign(snip);
    const nSnipR = nSnip.trimEnd();
    const ends = [nSnipR.length];
    const lsp = nSnipR.lastIndexOf(' ');
    if (lsp > 6) ends.push(lsp);

    for (const endPos of ends) {
        const snipSub = nSnip.slice(0, endPos);
        const maxK = Math.min(nHead.length, snipSub.length);
        for (let k = maxK; k >= 9; k--) {
            const pref = nHead.slice(0, k);
            const wc = pref.trim().split(/\s+/).filter(Boolean).length;
            const ovOk = isSafeOverlap(pref, wc) || (allowWeakShort && wc >= 2 && pref.length >= 10 && doc.length <= 42);
            if (snipSub.endsWith(pref) && ovOk) {
                const ovStart = endPos - k;
                if (ovStart > 0 && nSnip[ovStart - 1] !== ' ') continue;
                if (ovStart > 0 && ovStart < smSnip.length) {
                    const rawEnd = smSnip[ovStart];
                    const preAdd = snip.slice(0, rawEnd);
                    if (/["«]\s*$/.test(preAdd) && !/^[^"»]*["»]/.test(doc.slice(0, 80))) continue;
                    if (contradictsRightCtx(nHead.slice(k), nSnip.slice(endPos))) continue;
                    if (violatesLawYearPlausibility(preAdd, doc.slice(0, 80))) continue;
                    if (preAdd.trim().length >= 2) {
                        const nPre = normalizeJortAlign(preAdd).norm.trim();
                        if (nPre.length >= 10 && nHead.includes(nPre)) return null;
                        let cleanHead = doc;
                        const mPreTail = /(["«):])\s*$/.exec(preAdd);
                        const mDocLead = /^\s*(["«):])/.exec(cleanHead);
                        if (mPreTail && mDocLead && mPreTail[1] === mDocLead[1]) {
                            cleanHead = cleanHead.slice(mDocLead[0].length).trimStart();
                        }
                        const needSp = !/\s$/.test(preAdd) && (!cleanHead || !/\s/.test(cleanHead[0]));
                        return preAdd + (needSp ? ' ' : '') + cleanHead;
                    }
                }
            }
        }
    }

    const firstSpHead = nHead.indexOf(' ');
    if (firstSpHead > 0 && firstSpHead <= 12 && !/^\s/.test(doc)) {
        const headPartial = nHead.slice(0, firstSpHead);
        const nHeadRest = nHead.slice(firstSpHead + 1);
        for (const endPos of ends) {
            const snipSub = nSnip.slice(0, endPos);
            const maxK = Math.min(nHeadRest.length, snipSub.length);
            for (let k = maxK; k >= 5; k--) {
                const pref = nHeadRest.slice(0, k);
                const wc = pref.trim().split(/\s+/).filter(Boolean).length;
                const ovRestStart = endPos - k;
                if (ovRestStart > 1 && snipSub.endsWith(pref) && nSnip[ovRestStart - 1] === ' ') {
                    const wSp = nSnip.lastIndexOf(' ', ovRestStart - 2);
                    const wStartIdx = wSp === -1 ? 0 : wSp + 1;
                    const fullW = nSnip.slice(wStartIdx, ovRestStart - 1);
                    const totalOvLen = fullW.length + 1 + pref.length;
                    const okPair =
                        fullW.endsWith(headPartial) &&
                        fullW.length > headPartial.length &&
                        (wc >= 2
                            ? (isSafeOverlap(pref, wc) || (fullW.length >= 3 && pref.length >= 8 && totalOvLen >= 12))
                            : (headPartial.length >= 3 && pref.length >= 6 && totalOvLen >= 14));
                    if (okPair) {
                        if (contradictsRightCtx(nHeadRest.slice(k), nSnip.slice(endPos))) continue;
                        const rawCutEnd = smSnip[ovRestStart];
                        if (violatesLawYearPlausibility(snip.slice(0, rawCutEnd), doc.slice(0, 80))) continue;
                        const { endMap: emH } = normalizeJortAlign(headWin.trimStart());
                        const docTailStart = firstSpHead < emH.length ? emH[firstSpHead] : firstSpHead;
                        const preS = snip.slice(0, rawCutEnd);
                        let restD = doc.slice(docTailStart).trimStart();
                        if (preS.endsWith('(') && restD.startsWith('(')) {
                            restD = restD.slice(1);
                        }
                        return preS + restD;
                    }
                }
            }
        }
    }
    return null;
}

function getUniqueCtxAnchors(doc: string, isBack: boolean, maxCount = 3): string[] {
    const nDoc = normalizeJortAlign(doc).norm;
    const tailN = isBack ? nDoc.slice(0, 32) : nDoc.slice(-32);
    const isRepeated = !isBack && nDoc.length > 60 && nDoc.slice(0, -14).includes(tailN.slice(-18));
    const src = isBack ? doc.slice(Math.min(doc.length, 25), 280) : doc.slice(-280);
    const words = tokWords(src);
    const cands = isBack ? words.slice(3) : words.slice(0, Math.max(0, words.length - 2)).reverse();
    const out: string[] = [];
    const seen = new Set<string>();
    const pushAnchor = (w: string) => {
        if (!w || seen.has(w)) return;
        seen.add(w);
        out.push(w);
    };
    const spacedNums: string[] = [];
    const spacedParts = new Set<string>();
    const numMatches = src.match(/\b\d{1,3}(?:[\s\u00A0]+\d{3})+\b/g) || [];
    const orderedNums = isBack ? numMatches : [...numMatches].reverse();
    for (const nm of orderedNums) {
        const cleanNm = nm.replace(/[\s\u00A0]+/g, ' ').trim();
        const nNm = normalizeJortAlign(cleanNm).norm.trim();
        if (nNm.length >= 4 && (nDoc.split(nNm).length - 1) === 1) {
            const posNm = isBack ? nDoc.indexOf(nNm) : nDoc.lastIndexOf(nNm);
            if ((isBack && posNm <= 240) || (!isBack && posNm >= nDoc.length - 160)) {
                spacedNums.push(cleanNm);
                for (const pt of cleanNm.split(' ')) spacedParts.add(pt);
            }
        }
    }
    for (const sn of spacedNums) {
        if (out.length >= maxCount) break;
        pushAnchor(sn);
    }
    const nearFlex: string[] = [];
    const farPlain: string[] = [];
    const farFlex: string[] = [];
    const repPlain: string[] = [];
    const repFlex: string[] = [];
    for (let idx = 0; idx < cands.length; idx++) {
        const w = cands[idx];
        if (spacedParts.has(w)) continue;
        if ((w.length >= 4 || /^\d+$/.test(w)) && !STOPS.has(w) && !BOILERPLATE.has(w)) {
            const nw = normalizeJortAlign(w).norm.trim();
            if (nw.length < 3 && !/^\d{2,4}$/.test(nw)) continue;
            const occ = nDoc.split(nw).length - 1;
            const hasVar = /[أإآى]/.test(w);
            const isNear = occ === 1 && nDoc.lastIndexOf(nw) >= nDoc.length - 140;
            if (occ === 1) {
                if (isNear && !hasVar) pushAnchor(w);
                else if (isNear) nearFlex.push(w);
                else if (!hasVar) farPlain.push(w);
                else farFlex.push(w);
            } else if (!isRepeated && nDoc.indexOf(nw) >= nDoc.length - 240) {
                if (!hasVar) repPlain.push(w);
                else repFlex.push(w);
            }
            if (out.length >= maxCount) break;
        }
    }
    for (const bucket of [nearFlex, farPlain, farFlex, repPlain, repFlex]) {
        for (const w of bucket) {
            if (out.length >= maxCount) break;
            pushAnchor(w);
        }
    }
    return out;
}

function getUniqueCtxAnchor(doc: string, isBack: boolean): string {
    return getUniqueCtxAnchors(doc, isBack, 1)[0] || '';
}

function buildWalkerCands(
    doc: string,
    isBack: boolean,
    nextSubhdAnchor?: string
): Array<{ q: string; fb?: string }> {
    const seg = isBack ? doc.slice(0, 95) : doc.slice(-95);
    const hasOpenNum = !isBack && /\(\d{1,3}$/.test(seg.trimEnd());
    const segClean = hasOpenNum ? `${seg.trimEnd().replace(/\s*\(\d{1,3}$/, '')} ` : seg;
    const endsClean = /[\s.,:;)\n»"!؟،؛%]$/.test(segClean) || /\d+%?$/.test(segClean.trimEnd());
    const segTrim = isBack
        ? (segClean && !/^\s/.test(segClean) ? segClean.replace(/^\S+\s*/, '') : segClean)
        : (endsClean ? segClean : segClean.replace(/\s*\S+$/, ''));
    const tf = tokWords(segClean);
    const spans = segTrim
        .split(/[\n().:،؛«»\[\]–—/"']+/)
        .map(s => tokWords(s))
        .filter(arr => arr.length >= 1);
    const firstSpan = spans[0] || [];
    const lastSpan = spans[spans.length - 1] || [];
    const out: Array<{ q: string; fb?: string }> = [];
    const seen = new Set<string>();
    const anchW = getUniqueCtxAnchor(doc, isBack);

    const push = (rawQ: string, fb?: string) => {
        const c = sanitizeJortFtsQuery(rawQ);
        if (!c || c.replace(/["%*\s]/g, '').length < 4 || seen.has(c)) return;
        seen.add(c);
        out.push({ q: c, fb: fb ? sanitizeJortFtsQuery(fb) : undefined });
    };

    if (isBack) {
        if (nextSubhdAnchor && doc.length <= 45) {
            if (firstSpan.length >= 2) {
                push(`"${nextSubhdAnchor}" "${firstSpan[firstSpan.length - 2]} ${firstSpan[firstSpan.length - 1]}"`);
            }
            if (firstSpan.length >= 1) {
                push(`"${nextSubhdAnchor}" "${firstSpan[firstSpan.length - 1]}"`);
            }
            if (tf.length >= 1 && tf[tf.length - 1] !== firstSpan[firstSpan.length - 1]) {
                push(`"${nextSubhdAnchor}" "${tf[tf.length - 1]}"`);
            }
        }
        const isHeadBoiler = firstSpan.length >= 2 && (BOILERPLATE.has(firstSpan[0]) || BOILERPLATE.has(firstSpan[1]));
        if (isHeadBoiler && anchW && firstSpan.length >= 2) {
            push(`"${firstSpan[0]} ${firstSpan[1]}" "${anchW}"`);
        }
        if (firstSpan.length >= 3 && (STOPS.has(firstSpan[0]) || STOPS.has(firstSpan[1]) || BOILERPLATE.has(firstSpan[1]))) {
            const p3 = `${firstSpan[0]} ${firstSpan[1]} ${firstSpan[2]}`;
            push(`"${p3}"`, anchW && !firstSpan.slice(0, 3).includes(anchW) ? `"${p3}" "${anchW}"` : undefined);
        }
        if (firstSpan.length >= 2) {
            const p2 = `${firstSpan[0]} ${firstSpan[1]}`;
            push(`"${p2}"`, anchW && !firstSpan.slice(0, 2).includes(anchW) ? `"${p2}" "${anchW}"` : undefined);
        }
        if (firstSpan.length >= 3) {
            push(`"${firstSpan[1]} ${firstSpan[2]}"`);
        }
        if (firstSpan.length <= 2 && spans.length >= 2 && spans[1].length >= 1) {
            const w0 = firstSpan[0];
            if (w0) {
                if (anchW && anchW !== w0) push(`"${w0}" "${anchW}"`);
                const adjNonStops = spans.slice(1, 3).flat().filter(w => !STOPS.has(w) && (w.length >= 3 || /^\d+$/.test(w)));
                for (const nw of adjNonStops.slice(0, 2)) {
                    push(`"${w0}" "${nw}"`);
                }
            }
            if (spans[1].length >= 2) {
                const n2 = `${spans[1][0]} ${spans[1][1]}`;
                const n3 = spans[1].length >= 3 ? `${n2} ${spans[1][2]}` : '';
                if (n3 && (STOPS.has(spans[1][0]) || STOPS.has(spans[1][1]))) push(`"${n3}"`, w0 ? `"${w0}" "${n3}"` : undefined);
                push(`"${n2}"`, w0 ? `"${w0}" "${n2}"` : undefined);
            }
            if (w0) push(`"${w0}" "${spans[1][0]}"`);
        }
        if (tf.length >= 2 && (tf[0].length >= 5 || /^\s/.test(seg) || firstSpan.length < 2)) {
            const p0End = seg.indexOf(tf[1]) + tf[1].length;
            if (p0End > 0 && !/[().:،؛«»"]/.test(seg.slice(0, p0End))) {
                if (nextSubhdAnchor && doc.length <= 45) push(`"${nextSubhdAnchor}" "${tf[0]} ${tf[1]}"`);
                push(`"${tf[0]} ${tf[1]}"`);
            }
        }
        if (out.length === 0 && tf.length >= 2 && tf[0].length >= 3) {
            push(`"${tf[0]} ${tf[1]}"`);
        }
    } else {
        if (!endsClean && tf.length >= 2) {
            const partial = tf[tf.length - 1];
            const tailRaw = segClean.split(/[\n().:،؛«»\[\]–—/"']+/).pop() || '';
            const spToks = tokWords(tailRaw);
            const sameSpan = spToks.length >= 2;
            const prev = sameSpan ? spToks.slice(0, -1) : tf.slice(0, -1);
            if (!sameSpan && partial.length >= 4 && !/^\d+$/.test(partial)) {
                const prevSp = lastSpan.length >= 1 ? lastSpan : (spans[spans.length - 1] || []);
                if (prevSp.length >= 2) {
                    push(`"${prevSp[prevSp.length - 2]} ${prevSp[prevSp.length - 1]}" "${partial}"`, `"${prevSp[prevSp.length - 1]}" "${partial}"`);
                } else if (prevSp.length === 1) {
                    push(`"${prevSp[0]}" "${partial}"`);
                }
                if (anchW && anchW !== partial) push(`"${anchW}" "${partial}"`);
            }
            if (partial.length >= 2 && !/^\d+$/.test(partial) && prev.length >= 1 && !/[().:،؛"]/.test(segClean.slice(-Math.min(segClean.length, 18)))) {
                const pw = prev[prev.length - 1];
                // When the last token is >= 4 chars inside the SAME span, try exact pair first if repeated!
                if (sameSpan && partial.length >= 4 && anchW && anchW !== partial && anchW !== pw) {
                    push(`"${anchW}" "${pw} ${partial}"`, `"${pw} ${partial}"`);
                }
                if (sameSpan && partial.length <= 3 && prev.length >= 2) {
                    const tight3 = `"${prev[prev.length - 2]} ${pw} ${partial}"*`;
                    const tight3Anch = anchW && anchW !== pw && anchW !== partial && anchW !== prev[prev.length - 2]
                        ? `"${anchW}" "${prev[prev.length - 2]} ${pw} ${partial}"*`
                        : undefined;
                    if (tight3Anch) push(tight3Anch, tight3);
                    else push(tight3);
                }
                if (pw.length >= 3) {
                    const pStr = `"${pw}" ${partial}*`;
                    const pAnch = anchW && anchW !== pw ? `"${anchW}" "${pw}" ${partial}*` : undefined;
                    if ((BOILERPLATE.has(pw) || STOPS.has(pw)) && pAnch) {
                        push(pAnch, pStr);
                    } else {
                        push(pStr, pAnch);
                    }
                }
                if (sameSpan) {
                    const tight2 = `"${pw} ${partial}"*`;
                    const tight2Anch = anchW && anchW !== pw && anchW !== partial ? `"${anchW}" "${pw} ${partial}"*` : undefined;
                    if (prev.length >= 2) {
                        push(`"${prev[prev.length - 2]} ${pw}" ${partial}*`);
                    }
                    if (tight2Anch) push(tight2Anch, tight2);
                    else if (pw.length >= 4) push(tight2);
                }
            }
        }
        const isTailBoiler = lastSpan.length >= 2 && (BOILERPLATE.has(lastSpan[lastSpan.length - 1]) || BOILERPLATE.has(lastSpan[lastSpan.length - 2]));
        if (isTailBoiler && anchW && lastSpan.length >= 2) {
            push(`"${anchW}" "${lastSpan[lastSpan.length - 2]} ${lastSpan[lastSpan.length - 1]}"`);
        }
        if (lastSpan.length >= 2 && !STOPS.has(lastSpan[lastSpan.length - 2]) && !STOPS.has(lastSpan[lastSpan.length - 1])) {
            const p2 = `${lastSpan[lastSpan.length - 2]} ${lastSpan[lastSpan.length - 1]}`;
            const fb = anchW && !lastSpan.slice(-2).includes(anchW) ? `"${anchW}" "${p2}"` : undefined;
            push(`"${p2}"`, fb);
        }
        if (lastSpan.length >= 3 && (STOPS.has(lastSpan[lastSpan.length - 2]) || STOPS.has(lastSpan[lastSpan.length - 1]) || lastSpan.slice(-3).some(w => /^\d+$/.test(w)))) {
            const p3 = `${lastSpan[lastSpan.length - 3]} ${lastSpan[lastSpan.length - 2]} ${lastSpan[lastSpan.length - 1]}`;
            const fb = anchW && !lastSpan.slice(-3).includes(anchW) ? `"${anchW}" "${p3}"` : undefined;
            push(`"${p3}"`, fb);
        }
        if (lastSpan.length >= 2) {
            push(`"${lastSpan[lastSpan.length - 2]} ${lastSpan[lastSpan.length - 1]}"`);
        }
        if (lastSpan.length >= 3) {
            push(`"${lastSpan[lastSpan.length - 3]} ${lastSpan[lastSpan.length - 2]} ${lastSpan[lastSpan.length - 1]}"`);
        }
        if (lastSpan.length === 1 && spans.length >= 2 && spans[spans.length - 2].length >= 1) {
            const ps = spans[spans.length - 2];
            if (ps.length >= 2) push(`"${ps[ps.length - 2]} ${ps[ps.length - 1]}"`);
            push(`"${ps[ps.length - 1]}" "${lastSpan[0]}"`);
        }
    }
    return out;
}

type PublicHit = { page: number; rank: number; snip: string; lang: 'ar' | 'fr' };

async function searchPublicJortHits(
    query: string,
    year: number,
    paddedIssue: string,
    pages: number[],
    langFilter: 'fr' | undefined,
    textIsAr: boolean,
    sort: 'newest' | 'relevance' = 'newest',
    apiKey?: string
): Promise<{ hits: PublicHit[]; total: number; ok: boolean; rateLimited?: boolean }> {
    const qc = sanitizeJortFtsQuery(query);
    if (!qc) return { hits: [], total: 0, ok: true };
    const qs = new URLSearchParams({
        q: qc,
        collection: 'journal-officiel',
        year: String(year),
        sort,
        limit: '100',
    });
    if (langFilter) qs.set('lang', langFilter);
    const url = `https://api.jort.tn/search?${qs.toString()}`;
    const isBrowser = typeof window !== 'undefined';

    let hit429 = false;
    const maxAttempts = isBrowser ? 2 : 2;
    for (let att = 0; att < maxAttempts; att++) {
        try {
            const fetchInit: RequestInit = {
                cache: 'no-store',
                signal: typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
                    ? AbortSignal.timeout(6500)
                    : undefined,
            };
            if (!isBrowser) {
                const headers: Record<string, string> = { ...JORT_RECON_SERVER_HEADERS };
                if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
                fetchInit.headers = headers;
            }
            const res = await fetch(url, fetchInit);
            if (res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504) {
                hit429 = true;
                if (att === 0) {
                    await sleep(isBrowser ? 1100 : 750);
                    continue;
                }
                return { hits: [], total: 0, ok: false, rateLimited: true };
            }
            if (res.status >= 500) {
                if (att === 0) {
                    await sleep(750);
                    continue;
                }
                return { hits: [], total: 0, ok: false };
            }
            if (!res.ok) return { hits: [], total: 0, ok: false };
            const data: any = await res.json();
            const rawResults: any[] = Array.isArray(data?.results) ? data.results : [];
            const out: PublicHit[] = [];
            for (const x of rawResults) {
                const pg = Number(x?.page || 0);
                if (String(x?.issue || '').padStart(3, '0') !== paddedIssue || !pages.includes(pg)) continue;
                const sn = cleanSnippetHtml(String(x?.snippet || ''));
                const hasAr = /[\u0600-\u06FF]/.test(sn);
                if (!sn || (textIsAr && !hasAr) || (!textIsAr && hasAr)) continue;
                const rLang: 'ar' | 'fr' = x?.language === 'fr' ? 'fr' : 'ar';
                out.push({ page: pg, rank: rLang === 'fr' ? 0 : 1, snip: sn, lang: rLang });
            }
            out.sort((a, b) => (a.page - b.page) || (a.rank - b.rank));
            return { hits: out, total: Number(data?.total || rawResults.length || 0), ok: true };
        } catch {
            if (att === 0) await sleep(350);
        }
    }
    return { hits: [], total: 0, ok: false, rateLimited: hit429 };
}

export async function runJortReconstructionStep(params: {
    cursor?: JortReconstructionCursor;
    init?: {
        year: number;
        issue: string;
        page: number;
        language: 'ar' | 'fr';
        articleNum?: number;
        articleLabel: string;
        issueLabel: string;
        date: string;
        officialUrl?: string;
        heading?: string;
        seedSnippets?: string[];
    };
    maxCalls?: number;
    timeBudgetMs?: number;
    apiKey?: string;
}): Promise<JortReconstructionCursor | null> {
    const startedAt = Date.now();
    const stepMaxCalls = params.maxCalls ?? 20;
    const timeBudgetMs = params.timeBudgetMs ?? 5200;
    let stepCalls = 0;
    let totalStepOk = 0;
    let totalStepFailed = 0;
    let stepHadNetworkError = false;
    let hitRateLimit = false;

    const withinBudget = () => !hitRateLimit && stepCalls < stepMaxCalls && (Date.now() - startedAt) < timeBudgetMs;

    const c = params.cursor;
    const year = c ? c.year : params.init!.year;
    const issue = (c ? c.issue : params.init!.issue).padStart(3, '0');
    const page = c ? c.page : params.init!.page;
    const language = c ? c.language : params.init!.language;
    const isAr = language === 'ar';
    const lgApi: 'fr' | undefined = isAr ? undefined : 'fr';
    const headKw = isAr ? 'الفصل' : 'Article';

    let articleNum: number | undefined = c ? c.articleNum : params.init!.articleNum;
    const compileRxs = (anum?: number) => {
        if (!anum) return { hrx: null as RegExp | null, nextRx: null as RegExp | null, otherRx: null as RegExp | null };
        const kwPat = isAr ? `(?:ا?لفصل|${headKw}|Art\\.?)` : `(?:${headKw}|Art\\.?)`;
        const numPat = anum === 1 ? '(?:1|1er|premier|الأول|الاول)' : String(anum);
        return {
            hrx: new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?${kwPat}\\s*${numPat}\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i'),
            nextRx: new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?${kwPat}\\s*${anum + 1}\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i'),
            otherRx: new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?${kwPat}\\s*(?!${anum}\\b)\\d+\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i'),
        };
    };

    const ownHeadRx = isAr
        ? /(?:^|\n)\s*(?:[#*_]+\s*)?(?:(?:ال)?فصل|Article|Art\.?)\s*(\d+)\s*(?:\*{0,2}\s*[.\-:\u2013]|\s+[.\-:\u2013])/i
        : /(?:^|\n)\s*(?:[#*_]+\s*)?(?:Article|Art\.?)\s*(\d+)\s*(?:\*{0,2}\s*[.\-:\u2013]|\s+[.\-:\u2013])/i;

    let { hrx, nextRx, otherRx } = compileRxs(articleNum);
    let nextDiscoverState = c?.discoverState ? { ...c.discoverState } : undefined;
    let exhaustedDiscTailSig = c?.exhaustedDiscTailSig || '';
    let lastBridgeSig = '';

    const memCache = new Map<string, { hits: PublicHit[]; total: number; ok: boolean }>();
    const runBatch = async (
        queries: string[],
        pgs: number[],
        lg: 'fr' | undefined = lgApi,
        sort: 'newest' | 'relevance' = 'newest'
    ) => {
        const uncached: Array<{ qc: string; ck: string; gk: string }> = [];
        const queued = new Set<string>();
        for (const q of queries) {
            const qc = sanitizeJortFtsQuery(q);
            const ck = `${qc}||${lg || 'any'}||${pgs.join(',')}||${sort}`;
            const gk = `${year}||${issue}||${isAr ? 'ar' : 'fr'}||${ck}`;
            if (!qc) continue;
            if (!memCache.has(ck)) {
                const gHit = readGlobalSearchCache(gk);
                if (gHit) memCache.set(ck, gHit);
            }
            if (!memCache.has(ck) && !queued.has(ck) && withinBudget() && (stepCalls + uncached.length) < stepMaxCalls) {
                queued.add(ck);
                uncached.push({ qc, ck, gk });
            }
        }
        const batchConcurrency = Date.now() < globalJortCooldownUntil ? 1 : 2;
        const interBatchDelay = batchConcurrency === 1 ? 520 : 320;
        for (let i = 0; i < uncached.length && withinBudget(); i += batchConcurrency) {
            const slice = uncached.slice(i, i + batchConcurrency);
            stepCalls += slice.length;
            const settled = await Promise.all(
                slice.map(async item => ({
                    ck: item.ck,
                    gk: item.gk,
                    res: await searchPublicJortHits(item.qc, year, issue, pgs, lg, isAr, sort, params.apiKey),
                }))
            );
            for (const s of settled) {
                if (s.res.rateLimited) {
                    hitRateLimit = true;
                    globalJortCooldownUntil = Date.now() + 20000;
                }
                if (s.res.ok) {
                    totalStepOk += 1;
                    writeGlobalSearchCache(s.gk, { hits: s.res.hits, total: s.res.total, ok: true });
                } else {
                    totalStepFailed += 1;
                    stepHadNetworkError = true;
                }
                memCache.set(s.ck, { hits: s.res.hits, total: s.res.total, ok: s.res.ok });
            }
            if (hitRateLimit) break;
            if (i + batchConcurrency < uncached.length) await sleep(interBatchDelay);
        }
        return queries.map(q => {
            const qc = sanitizeJortFtsQuery(q);
            const ck = `${qc}||${lg || 'any'}||${pgs.join(',')}||${sort}`;
            return memCache.get(ck) || { hits: [], total: 0, ok: false };
        });
    };

    let deferredSiblingCheck: JortReconstructionCursor['pendingSibling'] | null = c?.pendingSibling
        ? { ...c.pendingSibling }
        : null;

    const detectSiblingBulletSkip = (buf: string, rawSnip: string, cand: string): boolean => {
        if (!cand || cand.length <= buf.length + 2) return false;
        const added = cand.slice(buf.length);
        const tailWinB = buf.slice(-700);
        const tailBullets = [...tailWinB.matchAll(/(?:^|\n)\s*[-•*]\s*([^\n]+)/g)];
        if (tailBullets.length === 0) return false;
        const lastBul = tailBullets[tailBullets.length - 1];
        const lastBulStartInBuf = Math.max(0, buf.length - tailWinB.length) + (lastBul.index ?? 0);
        const lastBulBody = lastBul[1].trim();
        // Require the current bullet stub at the tail of `buf` to be short (just opening), preceded by a completed bullet!
        if (lastBulBody.length > 35 || tailBullets.length < 2) return false;
        const prevBul = tailBullets[tailBullets.length - 2];
        const prevBulBody = prevBul[1].trim();
        if (prevBulBody.length < 55 || !/[.!؟؛]\s*$/.test(prevBulBody)) return false;
        const prevToks = tokWords(prevBulBody.slice(0, 120));
        const curStubToks = tokWords(lastBulBody);
        if (prevToks.length < 4 || curStubToks.length < 1) return false;
        const fullNewBulRaw = `${lastBulBody}${added}`;
        const newBulToks = tokWords(fullNewBulRaw.slice(0, 120));
        if (newBulToks.length < 4) return false;
        // Must share the same 2-word bullet opener (e.g. "بالنسبة لعقود" / "Pour les contrats")
        if (normalizeJortAlign(prevToks[0]).norm.trim() !== normalizeJortAlign(newBulToks[0]).norm.trim()) return false;
        if (normalizeJortAlign(prevToks[1]).norm.trim() !== normalizeJortAlign(newBulToks[1]).norm.trim()) return false;
        // Find the first diverging word between `prevBul` and `newBul` (e.g. `الفردية` vs `الجماعية`)
        let divIdx = -1;
        for (let i = 2; i < Math.min(prevToks.length, newBulToks.length, 7); i++) {
            if (normalizeJortAlign(prevToks[i]).norm.trim() !== normalizeJortAlign(newBulToks[i]).norm.trim()) {
                divIdx = i;
                break;
            }
        }
        if (divIdx < 0) return false;
        // Check if `rawSnip`'s left context before the bullet marker is short/ambiguous (shared closing sentence!)
        const mBulInSnip = /[-•*]/.exec(rawSnip);
        if (!mBulInSnip || mBulInSnip.index > 28) return false;
        const closeToks = tokWords(prevBulBody.slice(-45));
        const prevCloseW = closeToks.length > 0 ? closeToks[closeToks.length - 1] : '';
        if (prevCloseW.length < 3) return false;
        const mColonPre = /^([^.!؟؛\n:]{15,110}):/.exec(prevBulBody);
        let preColonPair = '';
        let oldDistW = '';
        if (mColonPre) {
            const pcToks = tokWords(mColonPre[1]);
            if (pcToks.length >= 3) {
                preColonPair = `${pcToks[pcToks.length - 3]} ${pcToks[pcToks.length - 2]}`;
                oldDistW = pcToks[pcToks.length - 1];
            }
        }
        if (!preColonPair || !oldDistW) return false;
        const sig = `__sibok:${prevToks.slice(0, divIdx + 1).join('_')}:${oldDistW}:${prevBulBody.slice(-18)}`;
        if (triedF.has(sig)) return false;
        deferredSiblingCheck = {
            sig,
            prevCloseW,
            openerWords: prevToks.slice(0, divIdx),
            subW: prevToks[divIdx],
            preColonPair,
            oldDistW,
            beforeBulletDoc: buf.slice(0, lastBulStartInBuf).trimEnd(),
            bulletOpenerRaw: prevToks.slice(0, divIdx + 1).join(' '),
            deferredCand: cand,
        };
        return true;
    };

    const tryHitsMergeFwd = (buf: string, hits: PublicHit[], allowRepeat = false): string | null => {
        const sorted = [...hits].sort((a, b) => a.rank - b.rank);
        for (const wantFrOnly of [true, false]) {
            let best: string | null = null;
            for (const h of sorted) {
                if (wantFrOnly && h.lang !== 'fr') continue;
                let snC = h.snip;
                if (nextRx) {
                    const tailSearch = snC.slice(6);
                    const mn = nextRx.exec(tailSearch);
                    if (mn) snC = snC.slice(0, 6 + mn.index).trimEnd();
                }
                const cand = mergeJortForwardPro(buf, snC, { allowRepeat });
                if (cand) {
                    const addedTrim = cand.trim().slice(buf.trim().length);
                    const hasWordChar = /[A-Za-z0-9\u00C0-\u024F\u0600-\u06FF]/.test(addedTrim);
                    if (addedTrim.length > 2 || (addedTrim.length >= 1 && hasWordChar)) {
                        if (!allowRepeat && buf === doc && detectSiblingBulletSkip(buf, snC, cand)) {
                            continue;
                        }
                        if (!best || cand.trim().length > best.trim().length) best = cand;
                    }
                }
            }
            if (best) return best;
        }
        return null;
    };

    const tryHitsMergeBack = (buf: string, hits: PublicHit[]): string | null => {
        const sorted = [...hits].sort((a, b) => a.rank - b.rank);
        for (const wantFrOnly of [true, false]) {
            let best: string | null = null;
            for (const h of sorted) {
                if (wantFrOnly && h.lang !== 'fr') continue;
                let snC = h.snip;
                if (nextRx) {
                    const mn = nextRx.exec(snC);
                    if (mn) snC = snC.slice(0, mn.index).trimEnd();
                }
                snC = snC.replace(/(?:^|\n)\s*#{2,6}(?:\.|\s+[^\n]+)?\s*$/g, '').trim();
                if (snC.length < 6) continue;
                if (nextSubhdAnchor) {
                    const normAnchRx = new RegExp(`(?:^|\\n|\\s)\\s*[#"«]*\\s*${escapeRegExp(nextSubhdAnchor)}(?:\\s+[^\\n]*)?$`, 'i');
                    snC = snC.replace(normAnchRx, '').trim();
                    const bareAnch = nextSubhdAnchor.replace(/^[أإآ]/, 'ا');
                    if (bareAnch !== nextSubhdAnchor) {
                        snC = snC.replace(new RegExp(`(?:^|\\n|\\s)\\s*[#"«]*\\s*${escapeRegExp(bareAnch)}(?:\\s+[^\\n]*)?$`, 'i'), '').trim();
                    }
                    if (snC.length < 6) continue;
                }
                const mc = mergeJortBackwardPro(buf, snC, { allowWeakShort: buf.length <= 42 });
                if (mc && mc.trim().length > buf.trim().length + 2) {
                    const preSlice = mc.slice(0, Math.max(0, mc.length - buf.length + 12));
                    if (otherRx && otherRx.test(preSlice)) continue;
                    // Prevent tailChunk from jumping back across a repeated law citation into doc's own opening article header or opening clause
                    if (buf === tailChunk && doc.length >= 40) {
                        const hitsOwnHeader = Boolean(hrx && hrx.test(preSlice));
                        const mTruncHead = articleNum ? new RegExp(`(?:^|\\n)\\s*(?:فصل|ل|ص|ticle|cle)?\\s*${articleNum}\\s*[-–.:]`, 'i').test(preSlice) : false;
                        const docAfterH = hrx ? doc.replace(hrx, '').trimStart() : doc.trimStart();
                        const nDocOpen = normalizeJortAlign(docAfterH.slice(0, 80)).norm.trim().split(/\s+/).filter(Boolean);
                        const seamWin = mc.slice(0, Math.min(mc.length, Math.max(0, mc.length - buf.length) + 60));
                        const nSeam = normalizeJortAlign(seamWin).norm;
                        let hitsOpeningClause = false;
                        for (let oi = 0; oi <= Math.min(2, nDocOpen.length - 3); oi++) {
                            const openKey = nDocOpen.slice(oi, oi + 3).join(' ');
                            if (openKey.length >= 10 && nSeam.includes(openKey)) {
                                hitsOpeningClause = true;
                                break;
                            }
                        }
                        if (hitsOwnHeader || mTruncHead || hitsOpeningClause) {
                            if (!mergeJortForwardPro(doc, mc, { minChars: 18, minWords: 3, requireLeftVerify: true })) continue;
                        }
                    }
                    if (!best || mc.trim().length > best.trim().length) best = mc;
                }
            }
            if (best) return best;
        }
        return null;
    };

    let doc = c ? c.doc : '';
    let tailChunk = c ? c.tailChunk : '';
    let actualPage = c ? c.actualPage : page;
    let tailPages = c ? [...c.tailPages] : [page, page + 1];
    let heading = c?.heading || params.init?.heading || '';
    let nextSubhdAnchor = c?.nextSubhdAnchor || '';
    let reachedEnd = c ? c.reachedEnd : false;
    let frontStalled = c ? c.frontStalled : 0;
    let backStalled = c ? c.backStalled : 0;
    let sawPageFooter = false;
    const triedF = new Set<string>(c ? c.triedF : []);
    const triedB = new Set<string>(c ? c.triedB : []);
    const seenQ = new Set<string>(c ? c.seenQ : []);
    let totalCalls = c ? c.totalCalls : 0;

    // Strip any leaked complete or truncated JORT page footer at end of doc from an earlier pass
    const docFooterTailRx = /([.!؟؛»][ \t]*)\n+\s*(?:عدد(?:\s+\d+)?|عد|صفحة(?:\s+\d+)?|صفح|الرائد(?:\s+الرسمي)?|الرا|N°(?:\s*\d+)?|Page(?:\s+\d+)?|Pag|Journal(?:\s+[Oo]fficiel)?|Jour)(?:[^\n]{0,80})?(?:\s*\n+[^\n]{0,40})?$/iu;
    const docFooterStripRx = /\n+\s*(?:عدد\s+\d+|صفحة\s+\d+|الرائد\s+الرسمي|Page\s+\d+|Journal\s+[Oo]fficiel)[\s\S]*$/iu;
    if (doc && (docFooterTailRx.test(doc) || docFooterStripRx.test(doc))) {
        doc = doc.replace(docFooterTailRx, '$1').replace(docFooterStripRx, '').trimEnd();
        sawPageFooter = true;
    }

    const detectFooterInHits = (hits: PublicHit[]) => {
        const dTail = tokWords(doc.slice(-30));
        if (dTail.length === 0) return;
        const lastW = normalizeJortAlign(dTail[dTail.length - 1]).norm.trim();
        const fRx = /(?:\n+\s*(?:عدد(?:\s+\d+)?|عد|صفحة(?:\s+\d+)?|صفح|الرائد(?:\s+الرسمي)?|Page(?:\s+\d+)?|Journal\s+[Oo]fficiel))|(?:عدد\s+\d+|صفحة\s+\d+|الرائد\s+الرسمي|Page\s+\d+|Journal\s+[Oo]fficiel)/;
        for (const h of hits) {
            if (!fRx.test(h.snip)) continue;
            const nSn = normalizeJortAlign(h.snip).norm;
            if (lastW && nSn.includes(lastW)) {
                sawPageFooter = true;
                break;
            }
        }
    };

    const seedTailFromNext = async (hitsNx: PublicHit[]) => {
        if (!nextRx || hitsNx.length === 0) return;
        const hdRx = /(?:^|\n|\s)\s*(?:(?:#{2,6}\s+|\d+\s*[-–]\s+|(?:[إا]رساء|دعم|تحديث|تعديل|[أا]حكام|تشغيل)\s+)[^\n.؛]{4,90})$/;
        const prioritized = [...hitsNx].sort((a, b) => {
            const aPre = nextRx!.test(a.snip) ? a.snip.slice(0, nextRx!.exec(a.snip)!.index) : '';
            const bPre = nextRx!.test(b.snip) ? b.snip.slice(0, nextRx!.exec(b.snip)!.index) : '';
            const aScore = (/[.!؟؛»"]/.test(aPre) ? 2 : 0) + (hdRx.test(aPre) ? 1 : 0);
            const bScore = (/[.!؟؛»"]/.test(bPre) ? 2 : 0) + (hdRx.test(bPre) ? 1 : 0);
            return bScore - aScore;
        });
        for (const hNx of prioritized) {
            const mn = nextRx.exec(hNx.snip);
            if (!mn) continue;
            const rawPre = hNx.snip.slice(0, mn.index).trim();
            const mHd = hdRx.exec(rawPre);
            if (mHd && !nextSubhdAnchor) {
                const hdToks = tokWords(mHd[0]).filter(w => w.length >= 4);
                if (hdToks.length > 0) nextSubhdAnchor = hdToks[0];
            }
            let nonHd = rawPre.replace(hdRx, '').trim();
            if (nonHd.length >= 14 && !/[.؟؛»:]\s*$/.test(nonHd) && !mHd && /^(?:#|\d+\s*[-–]|(?:ة|ية)\s)/.test(rawPre)) {
                nonHd = '';
            }
            if (nonHd.length >= 14 && !mHd && /[.!؟؛»"]/.test(nonHd)) {
                tailChunk = nonHd;
                tailPages = [hNx.page];
                break;
            } else {
                let seedHd = mHd ? mHd[0].trim() : rawPre;
                const pgsSub = hNx.page >= actualPage ? [hNx.page] : [actualPage, actualPage + 1];
                for (let bs = 0; bs < 4 && withinBudget(); bs++) {
                    const htoks = tokWords(seedHd).filter(w => w.length >= 3 && !/^\d+$/.test(w));
                    if (htoks.length < 2) break;
                    const qsB = [`"${htoks[0]} ${htoks[1]}"`];
                    if (htoks.length >= 4) qsB.push(`"${htoks[htoks.length - 2]} ${htoks[htoks.length - 1]}"`);
                    const rSubs = await runBatch(qsB, pgsSub, lgApi);
                    let mergedSeed: string | null = null;
                    for (const rs of rSubs) {
                        const sortedS = [...rs.hits].sort((a, b) => ((a.snip.includes('.') || a.snip.includes('؛') ? 0 : 1) - (b.snip.includes('.') || b.snip.includes('؛') ? 0 : 1)) || a.rank - b.rank);
                        for (const hs of sortedS) {
                            const mnh = nextRx.exec(hs.snip);
                            const hsnC = mnh ? hs.snip.slice(0, mnh.index).trimEnd() : hs.snip;
                            const mbs = mergeJortBackwardPro(seedHd, hsnC, { allowWeakShort: seedHd.length <= 42 });
                            if (mbs && mbs.length > seedHd.length + 2) {
                                mergedSeed = mbs;
                                break;
                            }
                        }
                        if (mergedSeed) break;
                    }
                    if (mergedSeed) {
                        seedHd = mergedSeed;
                        if (/[.!؟؛»"]/.test(seedHd)) break;
                    } else break;
                }
                const mSplitHd = /(?:\n|\s)\s*(?:#{2,6}\s+|\d+\s*[-–]\s+|(?:[إا]رساء|دعم|تحديث|تعديل|[أا]حكام|تشغيل)\s+)/.exec(seedHd);
                if (mSplitHd && mSplitHd.index >= 6) {
                    const hdToks = tokWords(seedHd.slice(mSplitHd.index)).filter(w => w.length >= 4);
                    if (hdToks.length > 0 && !nextSubhdAnchor) nextSubhdAnchor = hdToks[0];
                    tailChunk = seedHd.slice(0, mSplitHd.index).trim();
                    tailPages = pgsSub;
                    break;
                }
                const stripped = seedHd.replace(hdRx, '').trim();
                if (stripped.length >= 8) {
                    tailChunk = stripped;
                    tailPages = pgsSub;
                    break;
                }
                const mDotEnd = /^([\s\S]+[.!؟؛»"])\s*(?:\n|$)/.exec(seedHd);
                if (mDotEnd && mDotEnd[1].trim().length >= 8) {
                    tailChunk = mDotEnd[1].trim();
                    tailPages = pgsSub;
                    break;
                }
            }
        }
    };

    const adoptDiscoveredArticleNum = async (foundNum: number, matchedIndex: number) => {
        if (matchedIndex > 6 && !heading) {
            const pre = doc.slice(0, matchedIndex).replace(/^#+\s*/gm, '').trim();
            if (pre.length >= 6 && !/[.؛]$/.test(pre)) {
                const lines = pre.split('\n').map(l => l.trim()).filter(Boolean);
                const lastLine = lines[lines.length - 1];
                if (lastLine && lastLine.length >= 5) heading = lastLine;
            }
        }
        doc = doc.slice(matchedIndex).trimStart();
        if (isAr && doc.startsWith('فصل ')) doc = 'ال' + doc;
        articleNum = foundNum;
        ({ hrx, nextRx, otherRx } = compileRxs(articleNum));
        if (withinBudget()) {
            const nextQ = isAr ? `"الفصل ${articleNum + 1}"` : `"Article ${articleNum + 1}"`;
            const [rNx2] = await runBatch([nextQ], [actualPage, actualPage + 1], lgApi);
            await seedTailFromNext(rNx2.hits);
        }
    };

    const stepBackwardHeaderRecovery = async (): Promise<boolean> => {
        const mo = ownHeadRx.exec(doc);
        if (mo) {
            await adoptDiscoveredArticleNum(Number(mo[1]), mo.index);
            return true;
        }
        const bcs = buildWalkerCands(doc, true).filter(x => !triedB.has(x.q));
        if (bcs.length > 0 && withinBudget()) {
            triedB.add(bcs[0].q);
            const [rb] = await runBatch([bcs[0].q], [Math.max(1, actualPage - 1), actualPage], lgApi);
            const mb = tryHitsMergeBack(doc, rb.hits);
            if (mb) {
                doc = mb;
                const mo2 = ownHeadRx.exec(doc);
                if (mo2) await adoptDiscoveredArticleNum(Number(mo2[1]), mo2.index);
                return true;
            }
            if (bcs[0].fb && !triedB.has(bcs[0].fb) && withinBudget()) {
                triedB.add(bcs[0].fb);
                const [rfb] = await runBatch([bcs[0].fb], [Math.max(1, actualPage - 1), actualPage], lgApi);
                const mfb = tryHitsMergeBack(doc, rfb.hits);
                if (mfb) {
                    doc = mfb;
                    const mo2 = ownHeadRx.exec(doc);
                    if (mo2) await adoptDiscoveredArticleNum(Number(mo2[1]), mo2.index);
                    return true;
                }
            }
            if (bcs.length >= 2 && !triedB.has(bcs[1].q) && withinBudget()) {
                triedB.add(bcs[1].q);
                const [rb2] = await runBatch([bcs[1].q], [Math.max(1, actualPage - 1), actualPage], lgApi);
                const mb2 = tryHitsMergeBack(doc, rb2.hits);
                if (mb2) {
                    doc = mb2;
                    const mo2 = ownHeadRx.exec(doc);
                    if (mo2) await adoptDiscoveredArticleNum(Number(mo2[1]), mo2.index);
                    return true;
                }
            }
        }
        // When doc starts at a bullet without its article number, probe generic statutory lead-in phrases to step above the bullet!
        if (!articleNum && /^\s*[-•*]/.test(doc) && withinBudget()) {
            const bHeadToks = tokWords(doc.slice(0, 90)).filter(w => w.length >= 4 && !STOPS.has(w));
            if (bHeadToks.length >= 1) {
                const bw0 = bHeadToks[0];
                const leadPhrases = isAr ? ['بما يلي', 'كما يلي'] : ['comme suit', 'ci-après'];
                const leadQs = leadPhrases
                    .map(lp => sanitizeJortFtsQuery(`"${lp}" "${bw0}"`))
                    .filter(q => q && !triedB.has(q));
                if (leadQs.length > 0) {
                    const rLead = await runBatch(leadQs, [Math.max(1, actualPage - 1), actualPage], lgApi);
                    for (let li = 0; li < leadQs.length; li++) {
                        if (rLead[li].ok) triedB.add(leadQs[li]);
                        const mBack = tryHitsMergeBack(doc, rLead[li].hits);
                        if (mBack) {
                            doc = mBack;
                            const moL = ownHeadRx.exec(doc);
                            if (moL) await adoptDiscoveredArticleNum(Number(moL[1]), moL.index);
                            return true;
                        }
                        const nBw0 = normalizeJortAlign(bw0).norm.trim();
                        for (const hl of rLead[li].hits) {
                            const mBulEnd = /([\s\S]{6,}?)\n+\s*[-•*]\s*([^\s.!؟؛,:()«»"“”\n]+)\s*$/.exec(hl.snip);
                            if (!mBulEnd) continue;
                            const nSnEnd = normalizeJortAlign(mBulEnd[2]).norm.trim();
                            if (nSnEnd.length >= 4 && (nBw0.startsWith(nSnEnd) || nSnEnd.startsWith(nBw0))) {
                                doc = `${mBulEnd[1].trimEnd()}\n\n${doc.trimStart()}`;
                                const moL2 = ownHeadRx.exec(doc);
                                if (moL2) await adoptDiscoveredArticleNum(Number(moL2[1]), moL2.index);
                                return true;
                            }
                        }
                    }
                }
            }
        }
        const anchH = getUniqueCtxAnchor(doc, true) || getUniqueCtxAnchor(doc, false);
        if (anchH && withinBudget()) {
            const qHeadAnch = `"${headKw}" "${anchH}"`;
            if (!triedB.has(qHeadAnch)) {
                triedB.add(qHeadAnch);
                const [rHa] = await runBatch([qHeadAnch], [Math.max(1, actualPage - 1), actualPage], lgApi);
                const mha = tryHitsMergeBack(doc, rHa.hits);
                if (mha) {
                    doc = mha;
                    const mo3 = ownHeadRx.exec(doc);
                    if (mo3) await adoptDiscoveredArticleNum(Number(mo3[1]), mo3.index);
                    return true;
                }
            }
        }
        return false;
    };

    if (!c) {
        const cleanSeeds = (params.init?.seedSnippets || []).map(s => cleanSnippetHtml(s)).filter(Boolean);
        if (articleNum && hrx) {
            const headQ = isAr ? `"الفصل ${articleNum}"` : (articleNum === 1 ? '"Article premier"' : `"Article ${articleNum}"`);
            const nextQ = isAr ? `"الفصل ${articleNum + 1}"` : `"Article ${articleNum + 1}"`;
            const [rHd, rNx] = await Promise.all([
                runBatch([headQ], [Math.max(1, page - 1), page], lgApi),
                runBatch([nextQ], [page, page + 1], lgApi),
            ]);
            let startHit = rHd[0].hits.find(h => hrx!.test(h.snip));
            if (!startHit && withinBudget()) {
                const strictQ = isAr ? `"الفصل ${articleNum} -"` : `"Article ${articleNum} -"`;
                const rStrict = await runBatch([strictQ], [Math.max(1, page - 1), page], lgApi);
                startHit = rStrict[0].hits.find(h => hrx!.test(h.snip));
            }
            if (startHit) {
                actualPage = startHit.page;
                const mS = hrx.exec(startHit.snip);
                if (mS && mS.index > 6 && !heading) {
                    const pre = startHit.snip.slice(0, mS.index).replace(/^#+\s*/gm, '').trim();
                    if (pre.length >= 6 && !/[.؛]$/.test(pre)) heading = pre;
                }
                doc = startHit.snip.slice(mS ? mS.index : 0).trimStart();
                for (const h0 of rHd[0].hits) {
                    const m0 = hrx.exec(h0.snip);
                    if (m0) {
                        const sClean = h0.snip.slice(m0.index).trimStart();
                        const mf0 = mergeJortForwardPro(doc, sClean);
                        if (mf0 && mf0.length > doc.length + 2) doc = mf0;
                    }
                }
                await seedTailFromNext(rNx[0].hits);
            } else if (cleanSeeds.length > 0 && !hrx.test(cleanSeeds[0])) {
                // `articleNum` was likely extracted from a statutory citation (e.g. "على معنى الفصل 101")
                articleNum = undefined;
                ({ hrx, nextRx, otherRx } = compileRxs(undefined));
                heading = '';
            }
        }
        if (!doc && cleanSeeds.length > 0) {
            doc = cleanSeeds[0];
            for (const s of cleanSeeds.slice(1)) {
                const mf = mergeJortForwardPro(doc, s);
                if (mf && mf.length > doc.length + 2) doc = mf;
            }
        }
        if (!doc) return null;
        if (!articleNum) {
            for (let b = 0; b < 8 && !articleNum && withinBudget(); b++) {
                const progressed = await stepBackwardHeaderRecovery();
                if (!progressed) break;
            }
        }
        if (tailPages.length === 0) tailPages = [actualPage, actualPage + 1];
    }

    const pages = (tailChunk && tailPages.includes(actualPage)) ? [actualPage] : [actualPage, actualPage + 1];

    const discoverStep = async (text: string): Promise<{ text?: string; exhausted: boolean }> => {
        let discIncomplete = false;
        const runDiscBatch = async (
            queries: string[],
            pgs: number[] = pages,
            lg: 'fr' | undefined = lgApi,
            sort: 'newest' | 'relevance' = 'newest'
        ) => {
            const res = await runBatch(queries, pgs, lg, sort);
            if (res.some(r => !r.ok) || hitRateLimit || !withinBudget()) {
                discIncomplete = true;
            }
            return res;
        };
        const noDiscMatch = () => ({ exhausted: !deferredSiblingCheck && !discIncomplete && !hitRateLimit && withinBudget() });
        const seg = text.slice(-95);
        const nDocFull = normalizeJortAlign(text).norm;
        const tailRepWords = nDocFull.slice(-26).trim().split(/\s+/).filter(Boolean);
        const tailRep2 = tailRepWords.length >= 2 ? tailRepWords.slice(-2).join(' ') : tailRepWords.join(' ');
        const tailRep3 = tailRepWords.length >= 3 ? tailRepWords.slice(-3).join(' ') : tailRep2;
        const tailRep = tailRep2.length >= 6 ? tailRep2 : tailRep3;
        const isRepeatedZone = nDocFull.length > 65 && tailRep.length >= 6 && nDocFull.slice(0, -14).includes(tailRep);
        const ctxW = getUniqueCtxAnchor(text, false);
        let ctxReq = ctxW && isRepeatedZone ? `"${ctxW}" ` : '';
        const tailSig = text.slice(-24);

        const hitContradictsTailLeft = (buf: string, hits: PublicHit[], targetPhrase: string): boolean => {
            const nBuf = normalizeJortAlign(buf.slice(-140)).norm;
            const nPh = normalizeJortAlign(targetPhrase).norm.trim();
            if (nPh.length < 4) return false;
            const idxB = nBuf.lastIndexOf(nPh);
            if (idxB < 6) return false;
            const bufLeft = nBuf.slice(0, idxB);
            let sawLeft = false;
            for (const h of hits) {
                const nSn = normalizeJortAlign(h.snip).norm;
                const idxS = nSn.indexOf(nPh);
                if (idxS >= 5) {
                    sawLeft = true;
                    if (!contradictsLeftCtx(bufLeft, nSn.slice(0, idxS))) return false;
                }
            }
            return sawLeft;
        };

        const resumeExact = Boolean(nextDiscoverState && nextDiscoverState.tailSig === tailSig && nextDiscoverState.phrase);
        let curP = '';
        let idxStart = 0;
        let phaseStart: 'base' | 'ctx' = 'base';
        let phrase = '';
        let w1 = '';
        let w2 = '';
        let partial = '';

        if (!resumeExact) {
            const mOpenN = /\((\d[\d\s\u00A0]{0,8}|\d{0,3})$/.exec(seg.trimEnd());
            if (mOpenN && withinBudget()) {
                const numPfx = mOpenN[1].replace(/[\s\u00A0]+/g, ' ');
                const numSpaced = numPfx.includes(' ');
                let foundNum: string | null = null;
                if (!numSpaced) {
                    for (const [rxH, hv] of AR_NUM_HINTS) {
                        if ((!numPfx || hv.startsWith(numPfx)) && rxH.test(seg.slice(-48))) {
                            foundNum = hv;
                            break;
                        }
                    }
                }
                const baseToks = tokWords(seg.trimEnd().replace(/\s*\(\d[\d\s\u00A0]{0,8}$|\s*\($/, ''));
                const pw = baseToks.length > 0 ? baseToks[baseToks.length - 1] : '';
                if (!foundNum && (pw || numSpaced) && withinBudget()) {
                    const digits = numPfx ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [1, 2, 3, 4, 5, 6, 7, 8, 9];
                    const candNums = numSpaced
                        ? digits.map(d => `"(${numPfx}${d})"`).concat([`"(${numPfx})"`])
                        : digits.map(d => `"${pw} (${numPfx}${d})"`).concat(numPfx ? [`"${pw} (${numPfx})"`] : []);
                    const resN = (await runDiscBatch(candNums.slice(0, 6), pages)).concat(
                        withinBudget() ? await runDiscBatch(candNums.slice(6), pages) : []
                    );
                    for (let i = 0; i < resN.length; i++) {
                        if (resN[i].hits.length > 0) {
                            const cmN = tryHitsMergeFwd(text, resN[i].hits);
                            if (cmN) {
                                nextDiscoverState = undefined;
                                return { text: cmN, exhausted: false };
                            }
                            if (!foundNum) foundNum = i < digits.length ? `${numPfx}${digits[i]}` : numPfx;
                        }
                    }
                }
                if (foundNum && withinBudget()) {
                    const units = isAr
                        ? ['شهرا', 'شهر', 'أشهر', 'دينارا', 'يوما', 'سنة', 'بالمائة', 'من']
                        : ['jours', 'mois', 'ans', 'dinars', 'pour', 'de'];
                    const pfxs = ctxReq ? [ctxReq, ''] : (ctxW ? ['', `"${ctxW}" `] : ['']);
                    let hitUnit: string | undefined;
                    for (const uPfx of pfxs) {
                        // Prefer short `"(N) unit"` first so the 45-char snippet shifts past `(N)`
                        const uqsShort = units.slice(0, 6).map(u => `${uPfx}"(${foundNum}) ${u}"`);
                        for (let j = 0; j < uqsShort.length && withinBudget(); j += 4) {
                            const ru = await runDiscBatch(uqsShort.slice(j, j + 4), pages);
                            for (let iu = 0; iu < ru.length; iu++) {
                                if (ru[iu].hits.length > 0 && !hitUnit) hitUnit = units[j + iu];
                                const cm = tryHitsMergeFwd(text, ru[iu].hits);
                                if (cm) {
                                    nextDiscoverState = undefined;
                                    return { text: cm, exhausted: false };
                                }
                            }
                        }
                        if (!pw) continue;
                        const uqsLong = units.slice(0, 4).map(u => `${uPfx}"${pw} (${foundNum}) ${u}"`);
                        for (let j = 0; j < uqsLong.length && withinBudget(); j += 4) {
                            const ru = await runDiscBatch(uqsLong.slice(j, j + 4), pages);
                            for (let iu = 0; iu < ru.length; iu++) {
                                if (ru[iu].hits.length > 0 && !hitUnit) hitUnit = units[j + iu];
                                const cm = tryHitsMergeFwd(text, ru[iu].hits);
                                if (cm) {
                                    nextDiscoverState = undefined;
                                    return { text: cm, exhausted: false };
                                }
                            }
                        }
                    }
                    if (pw) {
                        phrase = hitUnit ? `(${foundNum}) ${hitUnit}` : `${pw} (${foundNum})`;
                        w1 = hitUnit ? foundNum : pw;
                        w2 = hitUnit ? hitUnit : foundNum;
                        curP = '';
                        idxStart = 0;
                        phaseStart = 'base';
                        nextDiscoverState = { tailSig, prefix: '', idx: 0, phase: 'base', phrase, w1, w2 };
                    } else {
                        return noDiscMatch();
                    }
                }
            }

            if (!nextDiscoverState || nextDiscoverState.tailSig !== tailSig || !nextDiscoverState.phrase) {
                const endsClean = /[\s.,:;)\n»"!؟،؛%]$/.test(seg);
                const segTok = seg.replace(/["«»)\]]+\s*$/, '');
                const tailToksD = tokWords(segTok.trimEnd());
                if (tailToksD.length >= 2 && /^\d+$/.test(tailToksD[tailToksD.length - 1]) && !endsClean && !/\(\d+$/.test(seg.trimEnd()) && withinBudget()) {
                    const dPfx = tailToksD[tailToksD.length - 1];
                    const pw = tailToksD[tailToksD.length - 2];
                    if (dPfx.length <= 3) {
                        const numCands = dPfx === '20'
                            ? ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2001', '2000']
                            : Array.from({ length: 10 }, (_, d) => `${dPfx}${d}`);
                        const rNum = await runDiscBatch(numCands.slice(0, 8).map(nc => `${ctxReq}"${pw} ${nc}"`), pages);
                        for (let i = 0; i < rNum.length; i++) {
                            if (rNum[i].hits.length > 0) {
                                const cm = tryHitsMergeFwd(text, rNum[i].hits);
                                if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                                const rNum2 = await runDiscBatch([`"${pw} ${numCands[i]}"`, `${ctxReq}"${pw} ${numCands[i]}"`], pages);
                                for (const r2 of rNum2) {
                                    const cm2 = tryHitsMergeFwd(text, r2.hits);
                                    if (cm2) { nextDiscoverState = undefined; return { text: cm2, exhausted: false }; }
                                }
                            }
                        }
                    }
                }

                const tf = tokWords(segTok);
                if (tf.length < 2) return noDiscMatch();
                partial = (endsClean || /^\d+$/.test(tf[tf.length - 1])) ? '' : tf[tf.length - 1];
                if (STOPS.has(partial)) partial = '';
                if (partial.length >= 3 && withinBudget()) {
                    const quickSh = await runDiscBatch([`"${partial}"*`, `${ctxReq}"${partial}"*`], pages);
                    for (const qh of quickSh) {
                        const cmQ = tryHitsMergeFwd(text, qh.hits);
                        if (cmQ) { nextDiscoverState = undefined; return { text: cmQ, exhausted: false }; }
                    }
                }
                let words: string[] = [];
                let unitCompleted = false;
                if (partial.length >= 1 && partial.length <= 3 && /\(\d{1,3}\)\s+\S+$/.test(segTok.trimEnd()) && withinBudget()) {
                    const mNumUnit = /\((\d{1,3})\)\s+\S+$/.exec(segTok.trimEnd());
                    if (mNumUnit) {
                        const unitList = isAr
                            ? ['دينارا', 'دنانير', 'دينار', 'شهرا', 'أشهر', 'شهر', 'يوما', 'أيام', 'يوم', 'عاما', 'أعوام', 'عام', 'سنوات', 'سنة', 'بالمائة']
                            : ['dinars', 'dinar', 'mois', 'jours', 'jour', 'ans', 'an', 'pour'];
                        const matchingUnits = unitList.filter(u => u.startsWith(partial));
                        if (matchingUnits.length > 0) {
                            const uqsP = matchingUnits.slice(0, 4).map(u => `"(${mNumUnit[1]}) ${u}"`);
                            const rUp = await runDiscBatch(uqsP, pages);
                            let matchedU = '';
                            let fallbackU = '';
                            const stripU = (s: string) => s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').toLowerCase();
                            for (let iu = 0; iu < rUp.length; iu++) {
                                if (rUp[iu].hits.length > 0) {
                                    const cmU = tryHitsMergeFwd(text, rUp[iu].hits);
                                    if (cmU) { nextDiscoverState = undefined; return { text: cmU, exhausted: false }; }
                                    const candU = matchingUnits[iu];
                                    if (!fallbackU) fallbackU = candU;
                                    const exactURx = new RegExp(`\\(\\s*${escapeRegExp(mNumUnit[1])}\\s*\\)\\s*${escapeRegExp(stripU(candU))}(?:\\s|[.!؟؛,:()«»"\\n]|$)`);
                                    if (!matchedU && rUp[iu].hits.some(h => exactURx.test(stripU(h.snip)))) {
                                        matchedU = candU;
                                    }
                                }
                            }
                            if (!matchedU) matchedU = fallbackU;
                            if (matchedU) {
                                const unitExtQs = [`"(${mNumUnit[1]}) ${matchedU}"`, `"${tf[tf.length - 3] || ''} (${mNumUnit[1]}) ${matchedU}"`].filter(q => !q.startsWith('" ('));
                                const rUe = await runDiscBatch(unitExtQs, pages);
                                for (const rue of rUe) {
                                    const cmUe = tryHitsMergeFwd(text, rue.hits);
                                    if (cmUe) { nextDiscoverState = undefined; return { text: cmUe, exhausted: false }; }
                                }
                                words = [...tf.slice(0, -1), matchedU];
                                partial = '';
                                unitCompleted = true;
                            }
                        }
                    }
                }
                if (!unitCompleted && partial.length >= 2 && withinBudget()) {
                    const segTrimP = segTok.trimEnd();
                    const segBeforePartial = segTrimP.endsWith(partial) ? segTrimP.slice(0, segTrimP.length - partial.length) : segTrimP;
                    const partialAfterPunct = /[.!؟؛:»«"“”\n]\s*(?:[-•*]\s*)?$/.test(segBeforePartial);
                    const mParWp = new RegExp(`(\\(${escapeRegExp(tf[tf.length - 2])}\\))\\s+${escapeRegExp(partial)}$`).exec(segTrimP);
                    const wp = mParWp ? mParWp[1] : tf[tf.length - 2];
                    const matchedWords: string[] = [];
                    if (!partialAfterPunct) {
                        const sufs = isAr
                            ? ['', 'ن', 'ة', 'ا', 'ه', 'ت', 'ين', 'ية', 'ان', 'ون', 'ي', 'م', 'اة']
                            : ['', 't', 's', 'e', 'n', 'ns', 'ts', 'es', 'er', 'é', 'ée', 'és', 'ées', 'ment'];
                        const stripForBound = (str: string) => str
                            .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
                            .replace(/[أإآ]/g, 'ا')
                            .replace(/ى/g, 'ي')
                            .toLowerCase();
                        const pNormBound = stripForBound(partial);
                        const partialCompleteRx = pNormBound.length >= 2
                            ? new RegExp(`${escapeRegExp(pNormBound)}(?:\\s+\\S|[.!؟؛,:()«»"\\n])`)
                            : null;
                        for (const pfQ of [ctxReq || '']) {
                            const compQs = sufs.map(sf => `${pfQ}"${wp} ${partial}${sf}"`);
                            for (let j = 0; j < compQs.length && withinBudget(); j += 4) {
                                const sufKey = `__suf:${tailSig}:${pfQ}:${j}`;
                                if (triedF.has(sufKey)) continue;
                                const rbS = await runDiscBatch(compQs.slice(j, j + 4), pages);
                                if (rbS.every(r => r.ok) && !hitRateLimit) triedF.add(sufKey);
                                for (let idxS = 0; idxS < rbS.length; idxS++) {
                                    const hitsS = rbS[idxS].hits;
                                    if (hitsS.length > 0) {
                                        const cmS = tryHitsMergeFwd(text, hitsS);
                                        if (cmS) { nextDiscoverState = undefined; return { text: cmS, exhausted: false }; }
                                        const sfVal = sufs[j + idxS];
                                        const candWord = partial + sfVal;
                                        const candBoundNorm = stripForBound(candWord);
                                        const candCompleteRx = candBoundNorm.length >= 2
                                            ? new RegExp(`${escapeRegExp(candBoundNorm)}(?:\\s+\\S|[.!؟؛,:()«»"\\n])`)
                                            : null;
                                        const hasCompleteBoundary = Boolean(
                                            (sfVal === '' ? partialCompleteRx : candCompleteRx) &&
                                            hitsS.some(h => (sfVal === '' ? partialCompleteRx! : candCompleteRx!).test(stripForBound(h.snip)))
                                        );
                                        if (hasCompleteBoundary && (sfVal !== '' || rbS[idxS].total <= 80) && !hitContradictsTailLeft(text, hitsS, `${wp} ${candWord}`)) {
                                            matchedWords.push(candWord);
                                        }
                                    }
                                }
                                if (matchedWords.length > 0 || discIncomplete || !withinBudget()) break;
                            }
                            if (matchedWords.length > 0 || discIncomplete || !withinBudget()) break;
                        }
                        if ((discIncomplete || !withinBudget()) && matchedWords.length === 0) {
                            return { exhausted: false };
                        }
                    }
                    const nonEmpty = matchedWords.filter(w => w.length > partial.length);
                    if (nonEmpty.length > 0) {
                        words = [...tf.slice(0, -1), nonEmpty[0]];
                        partial = '';
                    } else if (matchedWords.length > 0) {
                        words = tf;
                        partial = '';
                    } else if (partial.length >= 3 || partialAfterPunct) {
                        // Extend incomplete partial token character-by-character (`phrase = wp`, no space!)
                        w1 = tf.length >= 3 ? tf[tf.length - 3] : wp;
                        w2 = wp;
                        phrase = wp;
                        curP = partial;
                        idxStart = 0;
                        phaseStart = 'base';
                        nextDiscoverState = { tailSig, prefix: curP, idx: 0, phase: 'base', phrase, w1, w2 };
                        words = [];
                    } else {
                        words = tf.slice(0, -1);
                    }
                } else if (!unitCompleted && partial.length === 1) {
                    words = tf.slice(0, -1);
                } else if (!unitCompleted) {
                    words = tf;
                }
                if (phrase && curP === partial && !phrase.includes(' ')) {
                    // Already configured incomplete-partial extension state (`phrase = wp`, `curP = partial`)
                } else {
                    if (words.length < 2) return noDiscMatch();
                    w1 = words[words.length - 2];
                    w2 = words[words.length - 1];
                const mClosedN = /(\S+)\s+\((\d{1,3})\)\s*$/.exec(seg.trimEnd());
                if (mClosedN && withinBudget()) {
                    const numV = mClosedN[2];
                    const units = isAr
                        ? ['شهرا', 'شهر', 'أشهر', 'دينارا', 'يوما', 'سنة', 'بالمائة', 'إضافية']
                        : ['mois', 'jours', 'ans', 'dinars', 'pour', 'de'];
                    let matchedUnit: string | undefined;
                    const uqs = units.map(u => `"(${numV}) ${u}"`);
                    for (let j = 0; j < uqs.length && withinBudget(); j += 4) {
                        const ru = await runDiscBatch(uqs.slice(j, j + 4), pages);
                        for (let iu = 0; iu < ru.length; iu++) {
                            if (ru[iu].hits.length > 0 && !matchedUnit) matchedUnit = units[j + iu];
                            const cm = tryHitsMergeFwd(text, ru[iu].hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                    }
                    phrase = matchedUnit ? `(${numV}) ${matchedUnit}` : `${mClosedN[1]} (${numV})`;
                } else {
                    const curSpanRaw = seg.split(/[\n().:،؛«»\[\]–—/"']+/).pop() || '';
                    const curSpanToks = tokWords(curSpanRaw);
                    const crossPunct = curSpanToks.length < 2;
                    const wrapLeftRx = new RegExp(`\\(${escapeRegExp(w1)}\\)\\s+${escapeRegExp(w2)}`);
                    const wrapRightRx = new RegExp(`${escapeRegExp(w1)}\\s+\\(${escapeRegExp(w2)}\\)`);
                    phrase = crossPunct
                        ? w2
                        : ((unitCompleted || wrapLeftRx.test(seg))
                            ? `(${w1}) ${w2}`
                            : (wrapRightRx.test(seg) ? `${w1} (${w2})` : `${w1} ${w2}`));
                    if (crossPunct && !ctxReq && w1.length >= 3) {
                        ctxReq = `"${w1}" `;
                    }
                }
                if (discIncomplete || !withinBudget()) return { exhausted: false };
                curP = partial;
                idxStart = 0;
                phaseStart = 'base';
                nextDiscoverState = { tailSig, prefix: curP, idx: 0, phase: 'base', phrase, w1, w2 };
                }
            }
        } else if (nextDiscoverState) {
            curP = nextDiscoverState.prefix || '';
            idxStart = nextDiscoverState.idx || 0;
            phaseStart = nextDiscoverState.phase || 'base';
            phrase = nextDiscoverState.phrase || '';
            w1 = nextDiscoverState.w1 || '';
            w2 = nextDiscoverState.w2 || '';
        }

        if (!phrase || !withinBudget()) return noDiscMatch();

        if (!curP && new Set(['لسنة', 'سنة', 'عدد', 'في', 'بنسبة', 'نسبة']).has(w2) && withinBudget()) {
            const yCands = (w2 === 'لسنة' || w2 === 'سنة')
                ? ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2001', '2000']
                : ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
            const ry = await runDiscBatch(yCands.map(yc => `"${phrase} ${yc}"*`), pages);
            for (let i = 0; i < ry.length; i++) {
                if (ry[i].hits.length > 0) {
                    const cm = tryHitsMergeFwd(text, ry[i].hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    const ry2 = await runDiscBatch([`"${w2} ${yCands[i]}"`, `${ctxReq}"${w2} ${yCands[i]}"`], pages);
                    for (const r2 of ry2) {
                        const cm2 = tryHitsMergeFwd(text, r2.hits);
                        if (cm2) { nextDiscoverState = undefined; return { text: cm2, exhausted: false }; }
                    }
                    w1 = w2;
                    w2 = yCands[i];
                    phrase = `${w1} ${w2}`;
                    nextDiscoverState = { tailSig, prefix: '', idx: 0, phrase, w1, w2 };
                    break;
                }
            }
        }

        const triedBulletVerify = new Set<string>();
        const tryVerifyBulletJoin = async (hits: PublicHit[]): Promise<string | null> => {
            if (!hits || hits.length === 0 || !withinBudget()) return null;
            const segB = text.slice(-95);
            const mBE = /([.!؟؛:»«"“”\n]\s*[-•*]\s*)([^\s.!؟؛:»«"“”\n•*]{1,6})$/.exec(segB);
            if (!mBE) return null;
            const tokAfterB = mBE[2];
            const nTokB = normalizeJortAlign(tokAfterB).norm.trim();
            if (!nTokB) return null;
            const beforeBText = text.slice(0, text.length - mBE[0].length);
            const prevToks = tokWords(beforeBText.slice(-45));
            const prevW = prevToks.length > 0 ? prevToks[prevToks.length - 1] : '';
            const nPrevW = normalizeJortAlign(prevW).norm.trim();
            if (nPrevW.length < 3) return null;
            for (const h of hits) {
                let snRaw = h.snip;
                if (nextRx) {
                    const mn = nextRx.exec(snRaw.slice(6));
                    if (mn) snRaw = snRaw.slice(0, 6 + mn.index).trimEnd();
                }
                const mSnB = /^\s*[-•*]\s*([^\s.!؟؛:»«"“”\n•*]+)\s+([\s\S]{8,})/.exec(snRaw);
                if (!mSnB) continue;
                const firstW = mSnB[1];
                const nFirst = normalizeJortAlign(firstW).norm.trim();
                if (!nFirst.startsWith(nTokB)) continue;
                const snWords = tokWords(`${firstW} ${mSnB[2]}`);
                let divW = '';
                for (let wi = 2; wi < snWords.length; wi++) {
                    const w = snWords[wi];
                    if (w.length < 4 || STOPS.has(w)) continue;
                    const pfxNorm = normalizeJortAlign(snWords.slice(0, wi + 1).join(' ')).norm.trim();
                    if (pfxNorm.length >= 10 && !nDocFull.includes(pfxNorm)) {
                        divW = w;
                        break;
                    }
                }
                if (!divW) continue;
                const bKey = `${prevW}||${divW}`;
                if (triedBulletVerify.has(bKey) || triedF.has(`__bv:${bKey}`)) continue;
                triedBulletVerify.add(bKey);
                const verifyQ = sanitizeJortFtsQuery(`"${prevW}" "${divW}"`);
                if (!verifyQ || !withinBudget()) continue;
                const rv = await runDiscBatch([verifyQ], pages);
                if (rv[0].ok && !hitRateLimit) triedF.add(`__bv:${bKey}`);
                const nDivW = normalizeJortAlign(divW).norm.trim();
                for (const vh of rv[0].hits) {
                    const nV = normalizeJortAlign(vh.snip).norm;
                    const ip = nV.indexOf(nPrevW);
                    if (ip < 0) continue;
                    const afterP = nV.slice(ip + nPrevW.length).trimStart();
                    if (!afterP.startsWith(nFirst)) continue;
                    const afterF = afterP.slice(nFirst.length);
                    if (!afterF.includes(nDivW)) continue;
                    const body = snRaw.replace(/^\s*[-•*]\s*/, '');
                    const hasLeadingBullet = /^\s*[-•*]/.test(snRaw) || /[-•*]/.test(mBE[1]);
                    const preJoined = `${text.slice(0, text.length - mBE[0].length)}${mBE[1].replace(/[-•*]\s*$/, '')}`;
                    const joined = hasLeadingBullet
                        ? `${preJoined.trimEnd()}\n\n• ${body}`
                        : `${text.slice(0, text.length - tokAfterB.length)}${body}`;
                    if (joined.trim().length > text.trim().length + 4) {
                        if (new RegExp(`(?:^|\\n)\\s*[-•*]\\s*${escapeRegExp(firstW)}\\b`).test(beforeBText) && detectSiblingBulletSkip(text, snRaw, joined)) {
                            return null;
                        }
                        return joined;
                    }
                }
            }
            return null;
        };

        const saveDisc = (prefix: string, idx: number, phase: 'base' | 'ctx' = 'base') => {
            nextDiscoverState = { tailSig, prefix, idx, phase, phrase, w1, w2 };
        };

        const findChResumable = async (
            pfx: string,
            alphabet: string[],
            startJ = 0,
            withCtxFallback = true,
            startPhase: 'base' | 'ctx' = 'base',
            persistState = true
        ): Promise<{ status: 'merged' | 'ch' | 'budget' | 'none'; val?: string }> => {
            const hasBadAfterPunct = (hitsCheck: PublicHit[], candNextPfx: string): boolean => {
                if (!endsAtPunct || candNextPfx.length < 1) return false;
                const nTw = normalizeJortAlign(phrase).norm.trim();
                const nNp = normalizeJortAlign(candNextPfx).norm.trim();
                if (nTw.length < 3 || nNp.length < 1) return false;
                for (const h of hitsCheck) {
                    const nSn = normalizeJortAlign(h.snip).norm;
                    let pos = nSn.indexOf(nTw);
                    while (pos >= 0) {
                        const after = nSn.slice(pos + nTw.length).replace(/^[\s.!؟؛:»«"“”\n•*\-–—]+/, '');
                        if (after.length >= 1 && (after.startsWith(nNp) || nNp.startsWith(after))) {
                            return false;
                        }
                        pos = nSn.indexOf(nTw, pos + 1);
                    }
                }
                return true;
            };
            const segNormForPair = normalizeJortAlign(seg).norm;
            const buildDisambigQ = (origQ: string, ch: string): string => {
                if (endsAtPunct && !phrase.includes(' ') && w1 && w1 !== phrase) {
                    const nPair = normalizeJortAlign(`${w1} ${phrase}`).norm.trim();
                    if (nPair && segNormForPair.includes(nPair)) {
                        const qPair = sanitizeJortFtsQuery(`"${w1} ${phrase}" ${pfx}${ch}*`);
                        if (qPair && qPair !== origQ) return qPair;
                    }
                }
                if (ctxW && !origQ.includes(`"${ctxW}"`)) {
                    const qCtx = sanitizeJortFtsQuery(`"${ctxW}" ${origQ}`);
                    if (qCtx && qCtx !== origQ) return qCtx;
                }
                return '';
            };
            const scanPhase = async (cqs: string[], j0: number, phaseTag: 'base' | 'ctx'): Promise<{ status: 'merged' | 'ch' | 'budget' | 'none'; val?: string }> => {
                for (let j = j0; j < cqs.length; j += 4) {
                    if (!withinBudget()) {
                        if (persistState) saveDisc(pfx, j, phaseTag);
                        return { status: 'budget' };
                    }
                    const rb = await runDiscBatch(cqs.slice(j, j + 4), pages);
                    for (let idxC = 0; idxC < rb.length; idxC++) {
                        if (!rb[idxC].ok) break;
                        const ch = alphabet[j + idxC];
                        const candNextPfx = pfx + ch;
                        let hc = rb[idxC].hits;
                        let badAfterPunct = hc.length > 0 ? hasBadAfterPunct(hc, candNextPfx) : false;
                        const drowned = (hc.length > 0 && badAfterPunct) || (hc.length === 0 && rb[idxC].total >= 20);
                        if (drowned) {
                            const disQ = buildDisambigQ(cqs[j + idxC], ch);
                            if (disQ) {
                                if (!withinBudget()) {
                                    if (persistState) saveDisc(pfx, j + idxC, phaseTag);
                                    return { status: 'budget' };
                                }
                                const [rDis] = await runDiscBatch([disQ], pages);
                                if (!rDis.ok) {
                                    if (persistState) saveDisc(pfx, j + idxC, phaseTag);
                                    return { status: 'budget' };
                                }
                                if (rDis.hits.length > 0) {
                                    hc = rDis.hits;
                                    badAfterPunct = hasBadAfterPunct(hc, candNextPfx);
                                }
                            }
                        }
                        if (hc.length > 0) {
                            const cmI = tryHitsMergeFwd(text, hc);
                            if (cmI) {
                                nextDiscoverState = undefined;
                                return { status: 'merged', val: cmI };
                            }
                            const bvI = await tryVerifyBulletJoin(hc);
                            if (bvI) {
                                nextDiscoverState = undefined;
                                return { status: 'merged', val: bvI };
                            }
                            if (deferredSiblingCheck) {
                                if (persistState) saveDisc(pfx, j + idxC, phaseTag);
                                return { status: 'budget' };
                            }
                            if (!badAfterPunct && !hitContradictsTailLeft(text, hc, `${phrase} ${candNextPfx}`) && !hitContradictsTailLeft(text, hc, phrase)) {
                                if (persistState) saveDisc(candNextPfx, 0, 'base');
                                return { status: 'ch', val: ch };
                            }
                        }
                    }
                    let okPrefix = 0;
                    while (okPrefix < rb.length && rb[okPrefix].ok) okPrefix++;
                    if (okPrefix < rb.length || hitRateLimit) {
                        if (persistState) saveDisc(pfx, j + okPrefix, phaseTag);
                        return { status: 'budget' };
                    }
                }
                return { status: 'none' };
            };
            const segTrimB = seg.trimEnd();
            const mAfterPunct = /([.!؟؛:»«"“”\n]\s*(?:[-•*]\s*)?)([^\s.!؟؛:»«"“”\n•*]*)$/.exec(segTrimB);
            const tokAfterPunct = mAfterPunct ? mAfterPunct[2] : '';
            const endsAtPunct = Boolean(mAfterPunct && (!tokAfterPunct || (curP && curP.startsWith(tokAfterPunct))));
            const buildChQ = (useCtx: boolean, ch: string): string => {
                const pfxTerm = useCtx ? ctxReq : '';
                if (endsAtPunct) {
                    const baseSeg = (ctxReq && !phrase.includes(' ')) ? `${ctxReq}"${phrase}"` : `"${phrase}"`;
                    return useCtx && !baseSeg.startsWith(ctxReq) ? `${pfxTerm}${baseSeg} ${pfx}${ch}*` : `${baseSeg} ${pfx}${ch}*`;
                }
                return `${pfxTerm}"${phrase} ${pfx}${ch}"*`;
            };
            if (startPhase === 'base') {
                const resBase = await scanPhase(alphabet.map(ch => buildChQ(false, ch)), startJ, 'base');
                if (resBase.status !== 'none') return resBase;
            }
            if (withCtxFallback && ctxReq && !(endsAtPunct && !phrase.includes(' '))) {
                const jCtx0 = startPhase === 'ctx' ? startJ : 0;
                const resCtx = await scanPhase(alphabet.map(ch => buildChQ(true, ch)), jCtx0, 'ctx');
                if (resCtx.status !== 'none') return resCtx;
            }
            return { status: 'none' };
        };

        const trimAllowRepeatBeforeSentenceEnd = (baseText: string, merged: string | null): string | null => {
            if (!merged || merged.length <= baseText.length + 2) return null;
            let addPart = merged.slice(baseText.length);
            const mCut = /[.!؟؛]\s*(?:\n+\s*[-•*]|$)/.exec(addPart);
            if (mCut && mCut.index > 2) {
                addPart = addPart.slice(0, mCut.index).trimEnd();
            } else if (/^\s*[.!؟؛]/.test(addPart)) {
                return null;
            }
            if (addPart.trim().length < 2) return null;
            return baseText + addPart;
        };

        const specDivergesFromText = (candidate: string): boolean => {
            const specAddNorm = normalizeJortAlign(candidate.slice(text.length)).norm.trim();
            if (specAddNorm.length < 10) return false;
            const nTextBase = normalizeJortAlign(text).norm.trimEnd();
            const probe18 = specAddNorm.slice(0, Math.min(22, specAddNorm.length));
            const subProbe = wordSuffixFromEnd(nTextBase, nTextBase.length, 10);
            if (subProbe.length >= 8) {
                const cutoff = nTextBase.length - subProbe.length - 4;
                for (const endIdx of findEquivSeqEnds(nTextBase, subProbe, cutoff)) {
                    const prevAfter = nTextBase.slice(endIdx).trimStart();
                    const cmpL = Math.min(specAddNorm.length, prevAfter.length, 24);
                    if (cmpL >= 6 && specAddNorm.slice(0, cmpL) === prevAfter.slice(0, cmpL)) {
                        return false;
                    }
                    if (tokenSeqMatches(prevAfter, specAddNorm, 2, 6)) {
                        return false;
                    }
                    if (prevAfter.startsWith(probe18)) return false;
                }
            }
            const lastToksAdded = specAddNorm.split(/\s+/).filter(Boolean);
            if (lastToksAdded.length >= 2) {
                const endPair = lastToksAdded.slice(-2).join(' ');
                if (nTextBase.includes(endPair)) return false;
                if (findEquivSeqEnds(nTextBase, endPair, nTextBase.length).length > 0) return false;
                const lastT = lastToksAdded[lastToksAdded.length - 1];
                const prevT = lastToksAdded[lastToksAdded.length - 2];
                if (lastT.length >= 2) {
                    const baseToks = nTextBase.split(/\s+/).filter(Boolean);
                    for (let bi = 0; bi < baseToks.length - 1; bi++) {
                        if (tokensEquiv(baseToks[bi], prevT) && baseToks[bi + 1].startsWith(lastT)) {
                            return false;
                        }
                    }
                }
                return true;
            }
            return false;
        };

        const specAdvancedMeaningfully = (candidate: string): boolean => {
            if (candidate.length < text.length + 18) return false;
            const added = candidate.slice(text.length);
            if (/[.!؟؛]\s*\n+\s*[-•*]/.test(added)) return false;
            if (!specDivergesFromText(candidate)) return false;
            return Boolean(ctxW && text.indexOf(ctxW) >= Math.max(0, text.length - 300));
        };

        const runSpecFromHits = async (hitsList: Array<{ hits: PublicHit[] }>, allowForce = false): Promise<string | null> => {
            if ((!isRepeatedZone && !allowForce) || !withinBudget()) return null;
            const spMemoKey = `__sp:${tailSig}:${curP}`;
            if (triedF.has(spMemoKey)) return null;
            let specDoc: string | null = null;
            let specLeadSnip = '';
            const nTextLenEnd = normalizeJortAlign(text).norm.trimEnd();
            const textSubEnd = wordSuffixFromEnd(nTextLenEnd, nTextLenEnd.length, 10);
            for (const s of hitsList) {
                for (const hsOne of s.hits) {
                    const rCand = trimAllowRepeatBeforeSentenceEnd(text, tryHitsMergeFwd(text, [hsOne], true));
                    if (rCand && rCand.length > text.length + 3) {
                        const rAddNorm = normalizeJortAlign(rCand.slice(text.length)).norm.trim();
                        const rMid = Boolean(text && !/\s$/.test(text) && rCand[text.length] && !/\s/.test(rCand[text.length]));
                        const isAmtUnitRepeat =
                            /[:\d%]|دينار|دنانير|مليم|شهر|شهرا|أشهر|يوم|يوما|عام|سنة|dinar|dinars|mois|jour|jours|an|ans/i.test(textSubEnd) &&
                            repeatsEarlierContinuation(text, textSubEnd, rAddNorm, rMid);
                        if (isAmtUnitRepeat) continue;
                        specDoc = rCand;
                        specLeadSnip = hsOne.snip;
                        break;
                    }
                }
                if (specDoc) break;
            }
            if (!specDoc) return null;
            const acceptSpec = (cand: string): string | null => {
                if (detectSiblingBulletSkip(text, specLeadSnip, cand)) return null;
                return cand;
            };
            const triedSpecQ = new Set<string>();
            for (let hop = 0; specDoc && hop < 6 && withinBudget(); hop++) {
                if (hop >= 1 && specDivergesFromText(specDoc)) return acceptSpec(specDoc);
                const spAnchors = getUniqueCtxAnchors(specDoc, false, 3);
                const spWords = tokWords(specDoc.slice(-90));
                const spCands: string[] = [];
                const pushSp = (qStr: string) => {
                    const qc = sanitizeJortFtsQuery(qStr);
                    if (qc && !triedSpecQ.has(qc) && !spCands.includes(qc)) spCands.push(qc);
                };
                if (spWords.length >= 2) {
                    const spLast = spWords[spWords.length - 1];
                    const spPair = `${spWords[spWords.length - 2]} ${spLast}`;
                    if (spLast.length >= 3) {
                        for (const sa of spAnchors.slice(0, 2)) pushSp(`"${sa}" "${spPair}"`);
                        for (const sa of spAnchors.slice(0, 2)) pushSp(`"${sa}" "${spLast}"`);
                    } else {
                        pushSp(`"${spPair}"*`);
                        pushSp(`"${spWords[spWords.length - 2]}" ${spLast}*`);
                        if (spAnchors.length > 0) pushSp(`"${spAnchors[0]}" "${spPair}"`);
                    }
                }
                for (const wc of buildWalkerCands(specDoc, false)) {
                    if (wc.fb) pushSp(wc.fb);
                    pushSp(wc.q);
                }
                const finalSpCands = spCands.slice(0, 4);
                let advanced = false;
                if (finalSpCands.length > 0) {
                    for (const sq of finalSpCands) triedSpecQ.add(sq);
                    const rs = await runDiscBatch(finalSpCands, pages);
                    for (const r of rs) {
                        const chk = tryHitsMergeFwd(text, r.hits);
                        if (chk) return chk;
                    }
                    for (const r of rs) {
                        const nxtC = trimAllowRepeatBeforeSentenceEnd(specDoc, tryHitsMergeFwd(specDoc, r.hits, true))
                            || tryHitsMergeFwd(specDoc, r.hits, false);
                        if (nxtC && nxtC.length > specDoc.length + 2) {
                            specDoc = nxtC;
                            advanced = true;
                            if (specDivergesFromText(specDoc)) return acceptSpec(specDoc);
                            break;
                        }
                    }
                }
                if (!advanced) break;
            }
            if (specDoc && specAdvancedMeaningfully(specDoc)) return acceptSpec(specDoc);
            if (!discIncomplete && !hitRateLimit && withinBudget()) triedF.add(spMemoKey);
            return null;
        };

        const trySkipRepeatedSentence = async (): Promise<string | null> => {
            if (!isRepeatedZone || !withinBudget()) return null;
            const tailRaw = text.slice(-52);
            const { norm: nTailFull } = normalizeJortAlign(tailRaw);
            const tailWordsN = nTailFull.trim().split(/\s+/).filter(Boolean);
            const { norm: nFullText, endMap: emFull } = normalizeJortAlign(text);
            let probeKey = tailWordsN.length >= 4 ? tailWordsN.slice(-5).join(' ') : '';
            let rawDropLen = 0;
            let alignKeyLen = 0;
            if (probeKey.length < 18) {
                const nCurP = normalizeJortAlign(curP).norm.trim();
                const mRawP = !/\s$/.test(text) ? /([^\s.!؟؛,:()«»"]+)$/.exec(text) : null;
                if (mRawP && nCurP.length >= 3 && tailWordsN.length >= 4) {
                    const baseWords = tailWordsN.slice(-4, -1).join(' ');
                    const extKey = `${baseWords} ${nCurP}`;
                    if (extKey.length >= 14) {
                        probeKey = extKey;
                        alignKeyLen = baseWords.length;
                        rawDropLen = mRawP[1].length;
                    }
                }
            }
            const last2Ctx = tailWordsN.slice(-2).join(' ');
            const unitOrNumRx = /[:\d%]|دينار|دنانير|مليم|شهر|شهرا|أشهر|يوم|يوما|عام|سنة|dinar|dinars|mois|jour|jours|an|ans/i;
            const probeHasUnitOrNum = unitOrNumRx.test(probeKey);
            let hasSubstantiveCtx = /[:\d%]\s*$/.test(text.trimEnd()) || unitOrNumRx.test(last2Ctx);
            if (!probeKey || (rawDropLen === 0 && probeKey.length < (hasSubstantiveCtx ? 22 : 18))) return null;
            const cutoff = nFullText.length - probeKey.length - 8;
            if (cutoff < 12) return null;
            const prevPos = nFullText.lastIndexOf(probeKey, cutoff);
            if (prevPos < 0) return null;
            if (!hasSubstantiveCtx && probeHasUnitOrNum) {
                const curMatchKey = alignKeyLen > 0 ? probeKey.slice(0, alignKeyLen) : probeKey;
                const curPos = curMatchKey ? nFullText.lastIndexOf(curMatchKey) : -1;
                const prevLeadToks = nFullText.slice(Math.max(0, prevPos - 28), prevPos).trim().split(/\s+/).filter(Boolean).slice(-2);
                const curLeadToks = curPos > 0 ? nFullText.slice(Math.max(0, curPos - 28), curPos).trim().split(/\s+/).filter(Boolean).slice(-2) : [];
                if (
                    prevLeadToks.length >= 1 &&
                    curLeadToks.length >= 1 &&
                    tokensEquiv(prevLeadToks[prevLeadToks.length - 1], curLeadToks[curLeadToks.length - 1])
                ) {
                    // Same currency/time/number amount appeared right before this repeated clause (e.g. Bullet 5 vs Bullet 3 both "ثلاثة (3) دينار") -> NEVER blindly copy the earlier bullet!
                    hasSubstantiveCtx = true;
                }
            }
            const afterNormIdx = prevPos + (alignKeyLen > 0 ? alignKeyLen : probeKey.length);
            const rawAfterStart = afterNormIdx > 0 && afterNormIdx - 1 < emFull.length ? emFull[afterNormIdx - 1] : -1;
            if (rawAfterStart < 0 || rawAfterStart >= text.length) return null;
            const sliceAfter = text.slice(rawAfterStart, Math.min(text.length, rawAfterStart + 180));
            const mTerm = /^([\s\S]{4,140}?[.!؟؛])/.exec(sliceAfter);
            if (!mTerm) return null;
            const remSentence = mTerm[1];
            // Never copy a substantive clause containing colons, numbers, percentages, quotes, or currency/time units right at the end of the tail.
            // Instead, probe for the diverging word right before ':' or '(' (e.g., "شخص طبيعي:" vs "شخص معنوي:", "physique :" vs "morale :")
            // while verifying left context matches the repeated prefix word-for-word.
            if (hasSubstantiveCtx || /[:\d%«»"“”]/.test(remSentence)) {
                const mDivEnd = /^([\s\S]{3,110}?)(?::|\s*\(\d)/.exec(remSentence);
                if (mDivEnd && withinBudget()) {
                    const preDivRaw = mDivEnd[1];
                    const preDivToks = tokWords(preDivRaw);
                    const baseJoin = rawDropLen > 0 ? text.slice(0, text.length - rawDropLen).trimEnd() : text.trimEnd();
                    const droppedRaw = rawDropLen > 0 ? text.slice(text.length - rawDropLen) : '';
                    const baseEndToks = tokWords(baseJoin.slice(-45));
                    const fullBeforeEnd = [...baseEndToks, ...preDivToks.slice(0, -1)];
                    const probeAtDiv = async (pairA: string, pairB: string, oldNext: string, rawPfxKeep: string, maxChars: number, memoTag: string): Promise<string | null> => {
                        const nOldNext = normalizeJortAlign(oldNext).norm.trim();
                        if (nOldNext.length < 1 || !pairA || !pairB) return null;
                        const pairStr = `${pairA} ${pairB}`;
                        const nPair = normalizeJortAlign(pairStr).norm.trim();
                        const needsNoSp = rawDropLen === 0 && rawPfxKeep.length > 0 && !/^\s/.test(preDivRaw) && !/\s$/.test(baseJoin);
                        const restoreDrop = rawDropLen > 0 && rawPfxKeep.length > 0 && !/^\s/.test(preDivRaw) ? droppedRaw : '';
                        const prefixJoin = !rawPfxKeep ? '' : (restoreDrop ? ` ${restoreDrop}${rawPfxKeep}` : (needsNoSp || rawPfxKeep.startsWith(' ') ? rawPfxKeep : ` ${rawPfxKeep}`));
                        const expectedBeforePair = normalizeJortAlign(`${baseJoin}${prefixJoin}`).norm.trimEnd();
                        const pairStartInExp = expectedBeforePair.lastIndexOf(nPair);
                        const expLeftOfPair = pairStartInExp >= 0 ? expectedBeforePair.slice(0, pairStartInExp).trimEnd() : expectedBeforePair;
                        const oldFirstN = nOldNext[0];
                        const baseAlpha = isAr ? AR_C1 : FR_CHARS;
                        const candChars = baseAlpha.filter(ch => {
                            const nCh = normalizeJortAlign(ch).norm.trim();
                            return nCh && nCh !== oldFirstN;
                        });
                        for (let j = 0; j < Math.min(candChars.length, maxChars) && withinBudget(); j += 4) {
                            const rdivKey = `__${memoTag}:${tailSig}:${pairB}:${j}`;
                            if (triedF.has(rdivKey)) continue;
                            const qsDiv = candChars.slice(j, j + 4).map(ch => sanitizeJortFtsQuery(`"${pairStr} ${ch}"*`)).filter(Boolean);
                            if (qsDiv.length === 0) continue;
                            const rDiv = await runDiscBatch(qsDiv, pages);
                            if (rDiv.every(x => x.ok) && !hitRateLimit) triedF.add(rdivKey);
                            for (const rd of rDiv) {
                                for (const h of rd.hits) {
                                    const { norm: nSn, endMap: emSn, startMap: smSn } = normalizeJortAlign(h.snip);
                                    const pIdx = nSn.indexOf(nPair);
                                    if (pIdx < 0 || emSn.length === 0) continue;
                                    const snLeftRaw = h.snip.slice(0, smSn[pIdx] ?? 0);
                                    const nSnLeft = normalizeJortAlign(snLeftRaw).norm.trimEnd();
                                    if (nSnLeft.length >= 6 && expLeftOfPair.length >= 6 && contradictsLeftCtx(expLeftOfPair, nSnLeft)) continue;
                                    if (memoTag === 'rdiv' && rawPfxKeep.trim().length > 28 && nSnLeft.length < 10) continue;
                                    const afterPairStart = emSn[Math.min(emSn.length - 1, pIdx + nPair.length - 1)];
                                    const rawSnAfter = h.snip.slice(afterPairStart);
                                    const mNewW = /^\s*([^\s.!؟؛,:()«»"“”\n]+)/.exec(rawSnAfter);
                                    if (!mNewW) continue;
                                    const nNewW = normalizeJortAlign(mNewW[1]).norm.trim();
                                    if (!nNewW || nNewW === nOldNext) continue;
                                    if (nFullText.includes(`${nPair} ${nNewW}`)) continue;
                                    if ((nextRx && nextRx.test(rawSnAfter)) || (otherRx && otherRx.test(rawSnAfter))) continue;
                                    const joinedDiv = `${baseJoin}${prefixJoin}${rawSnAfter.startsWith(' ') ? '' : ' '}${rawSnAfter}`;
                                    if (joinedDiv.trim().length > text.trim().length + 6) return joinedDiv;
                                }
                            }
                        }
                        return null;
                    };
                    const oldNextEnd = preDivToks.length >= 1 ? preDivToks[preDivToks.length - 1] : '';
                    if (oldNextEnd.length >= 2 && fullBeforeEnd.length >= 2) {
                        const oldLastIdx = preDivRaw.lastIndexOf(oldNextEnd);
                        const rawPfxEnd = oldLastIdx >= 0 ? preDivRaw.slice(0, oldLastIdx).trimEnd() : '';
                        const dEnd = await probeAtDiv(fullBeforeEnd[fullBeforeEnd.length - 2], fullBeforeEnd[fullBeforeEnd.length - 1], oldNextEnd, rawPfxEnd, 12, 'rdiv');
                        if (dEnd) return dEnd;
                    }
                    // Also check connector/preposition pivot points inside the repeated clause (e.g. "à un" vs "à la", "من X" vs "من Y")
                    const midDivCands: Array<{ a: string; b: string; next: string; pfx: string }> = [];
                    for (let ti = 2; ti < preDivToks.length - 1 && midDivCands.length < 2; ti++) {
                        const pb = preDivToks[ti];
                        const pa = preDivToks[ti - 1];
                        const nxt = preDivToks[ti + 1];
                        if (!STOPS.has(pb.toLowerCase()) || pa.length < 4 || nxt.length < 1) continue;
                        const mSlice = new RegExp(`(${escapeRegExp(pb)})\\s+${escapeRegExp(nxt)}(?![\\p{L}\\p{N}])`, 'u').exec(preDivRaw);
                        if (!mSlice) continue;
                        midDivCands.push({ a: pa, b: pb, next: nxt, pfx: preDivRaw.slice(0, mSlice.index + mSlice[1].length) });
                    }
                    for (const mc of midDivCands) {
                        if (!withinBudget()) break;
                        const dMid = await probeAtDiv(mc.a, mc.b, mc.next, mc.pfx, 4, 'rdivm');
                        if (dMid) return dMid;
                    }
                }
                return null;
            }
            const sentBeforeDot = mTerm[1].slice(0, -1).trim();
            const fullSentEndToks = tokWords(text.slice(Math.max(0, rawAfterStart - 20), rawAfterStart) + sentBeforeDot);
            if (fullSentEndToks.length < 2) return null;
            const endPair = `${fullSentEndToks[fullSentEndToks.length - 2]} ${fullSentEndToks[fullSentEndToks.length - 1]}`;
            const anchors = getUniqueCtxAnchors(text, false, 3);
            if (anchors.length === 0) return null;
            const skipQs = anchors.slice(0, 2).map(a => sanitizeJortFtsQuery(`"${a}" "${endPair}"`)).filter(Boolean);
            if (skipQs.length === 0) return null;
            const rs = await runDiscBatch(skipQs, pages);
            for (const r of rs) {
                for (const h of r.hits) {
                    const { norm: nSn } = normalizeJortAlign(h.snip);
                    const { norm: nEndPair } = normalizeJortAlign(endPair);
                    if (!nSn.includes(nEndPair.trim())) continue;
                    const mAfter = /[.!؟؛](\s*(?:\n+\s*[-•*]|[-•*])\s*[\s\S]*|\s+[\s\S]{4,})/.exec(h.snip);
                    if (!mAfter) continue;
                    const baseJoin = rawDropLen > 0 ? text.slice(0, text.length - rawDropLen).trimEnd() : text;
                    const joined = `${baseJoin}${rawDropLen > 0 && !remSentence.startsWith(' ') ? ' ' : ''}${remSentence}`;
                    const mergedAfter = tryHitsMergeFwd(joined, [h], true);
                    if (mergedAfter && mergedAfter.length > joined.length + 2) {
                        return mergedAfter;
                    }
                    if (!hasSubstantiveCtx && probeKey.length >= 18) {
                        return joined;
                    }
                }
            }
            return null;
        };

        const shMemoKey = `__sh:${tailSig}:${curP}`;
        const sk0MemoKey = `__sk0:${tailSig}:${curP}`;
        const rpMemoKey = `__rp:${tailSig}:${curP}`;
        if (isRepeatedZone && idxStart === 0 && phaseStart === 'base' && curP.length >= 3 && !triedF.has(sk0MemoKey) && withinBudget()) {
            const skipResFast = await trySkipRepeatedSentence();
            if (skipResFast) { nextDiscoverState = undefined; return { text: skipResFast, exhausted: false }; }
            if (!discIncomplete && !hitRateLimit && withinBudget()) triedF.add(sk0MemoKey);
        }
        if (idxStart === 0 && phaseStart === 'base' && curP.length >= 3 && withinBudget()) {
            let shPfx: Array<{ hits: PublicHit[]; total: number; ok: boolean }> = [];
            if (!triedF.has(shMemoKey)) {
                shPfx = await runDiscBatch([`"${phrase}" ${curP}*`, `"${phrase} ${curP}"*`, `"${w2}" ${curP}*`, `${ctxReq}"${curP}"*`], pages);
                let shOk = shPfx.every(s => s.ok) && !hitRateLimit;
                for (const s of shPfx) {
                    const cm = tryHitsMergeFwd(text, s.hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                }
                if (shPfx.some(r => r.total > 80 && r.hits.length === 0) && withinBudget()) {
                    const relPfx = await runDiscBatch([`"${curP}"*`, `"${w2}" ${curP}*`], pages, lgApi, 'relevance');
                    if (relPfx.some(r => !r.ok) || hitRateLimit) shOk = false;
                    for (const r of relPfx) {
                        const cm = tryHitsMergeFwd(text, r.hits);
                        if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    }
                }
                // Record BEFORE speculative hops so budget exhaustion inside runSpecFromHits never causes an infinite retry loop
                if (shOk && withinBudget()) triedF.add(shMemoKey);
                const specRes0 = await runSpecFromHits(shPfx);
                if (specRes0) { nextDiscoverState = undefined; return { text: specRes0, exhausted: false }; }
            }
            // Speculative bridge through a repeated shared clause WITHOUT crossing an earlier sentence break
            const specToksEnd = tokWords(text.slice(-90));
            const exactLastPair = specToksEnd.length >= 2 ? `${specToksEnd[specToksEnd.length - 2]} ${specToksEnd[specToksEnd.length - 1]}` : '';
            const uniqAnchors = getUniqueCtxAnchors(text, false, 3);
            if (exactLastPair && !/[\s.,:;)\n»"!؟،؛%]$/.test(text) && !triedF.has(rpMemoKey) && withinBudget()) {
                const pairQs = uniqAnchors.map(a => `"${a}" "${exactLastPair}"`);
                if (uniqAnchors.length > 0 && curP.length >= 3) pairQs.push(`"${uniqAnchors[0]}" "${curP}"*`);
                if (pairQs.length > 0) {
                    const rp0 = await runDiscBatch(pairQs, pages);
                    for (const r of rp0) {
                        const cm = tryHitsMergeFwd(text, r.hits);
                        if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    }
                    if (rp0.every(r => r.ok) && !hitRateLimit && withinBudget()) triedF.add(rpMemoKey);
                }
            }
        }
        const uaMemoKey = `__ua:${tailSig}:${ctxW}:${w2}`;
        if (isRepeatedZone && idxStart === 0 && phaseStart === 'base' && ctxW && w2.length >= 4 && !triedF.has(uaMemoKey) && withinBudget()) {
            const uaQs = [`"${ctxW}" "${w2}"`];
            let cpQ = '';
            let cpPairNorm = '';
            // Also try the nearest 2-word anchor before ':' in the repeated tail (e.g. "مجلة التأمين" "دينار" -> skips 35-char alphabet scan!)
            const mColonPre = /([^.!؟؛\n:]{8,80}):[^.!؟؛\n:]{2,55}$/.exec(text.slice(-140));
            if (mColonPre) {
                const cpToks = tokWords(mColonPre[1]).filter(w => w.length >= 3 && !STOPS.has(w));
                if (cpToks.length >= 2) {
                    const cpPair = `${cpToks[cpToks.length - 2]} ${cpToks[cpToks.length - 1]}`;
                    cpQ = sanitizeJortFtsQuery(`"${cpPair}" "${w2}"`);
                    cpPairNorm = normalizeJortAlign(cpPair).norm.trim();
                    if (cpQ && !uaQs.includes(cpQ)) uaQs.unshift(cpQ);
                }
            }
            const rUa = await runDiscBatch(uaQs, pages);
            for (let ui = 0; ui < rUa.length; ui++) {
                const r = rUa[ui];
                const cm = tryHitsMergeFwd(text, r.hits);
                if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                // Only pre-seed `curP` from the colon-anchored hit when the anchor itself is visible AND the next char diverges from earlier `w2` occurrences
                if (!curP && cpPairNorm && uaQs[ui] === cpQ) {
                    const nW2 = normalizeJortAlign(w2).norm.trim();
                    for (const h of r.hits) {
                        const { norm: nSn, startMap: smSn, endMap: emSn } = normalizeJortAlign(h.snip);
                        const pi = nSn.indexOf(nW2);
                        if (pi < 0 || emSn.length === 0 || smSn.length === 0) continue;
                        if (!nSn.slice(0, pi).includes(cpPairNorm)) continue;
                        if (hitContradictsTailLeft(text, [h], w2)) continue;
                        const rawAft = h.snip.slice(emSn[Math.min(emSn.length - 1, pi + nW2.length - 1)]).trimStart();
                        if (rawAft && !/^[.!؟؛,:()«»"“”\n]/.test(rawAft)) {
                            const firstCh = rawAft[0];
                            const nFch = normalizeJortAlign(firstCh).norm.trim();
                            const targetAlpha = isAr ? AR_C1 : FR_CHARS;
                            if (nFch && !nDocFull.includes(`${nW2} ${nFch}`) && targetAlpha.includes(firstCh)) {
                                curP = firstCh;
                                idxStart = 0;
                                phaseStart = 'base';
                                saveDisc(curP, 0, 'base');
                                break;
                            }
                        }
                    }
                }
            }
            if (rUa.every(r => r.ok) && !hitRateLimit && withinBudget()) triedF.add(uaMemoKey);
        }

        if (curP && phrase && !phrase.includes(' ') && withinBudget()) {
            // Extending an incomplete partial word (`curP = 'بمقت'`, `phrase = 'له'`) without space
            if (idxStart === 0 && phaseStart === 'base' && curP.length >= 3 && withinBudget()) {
                // Fast check (1 batch of 4): is `curP` ALREADY a complete word followed by a new word? (e.g. "انخراط فردي ي"*)
                const nextWordStarters = isAr ? ['ا', 'م', 'ي', 'ت'] : ['d', 'l', 'e', 'a'];
                const spStQ = nextWordStarters.map(ch => `"${phrase} ${curP} ${ch}"*`);
                if (!triedF.has(spStQ[0])) {
                    const rSpSt = await runDiscBatch(spStQ, pages);
                    if (rSpSt.every(x => x.ok) && !hitRateLimit) triedF.add(spStQ[0]);
                    for (let si = 0; si < rSpSt.length; si++) {
                        const hsSp = rSpSt[si].hits;
                        if (hsSp.length > 0 && !hitContradictsTailLeft(text, hsSp, `${phrase} ${curP}`)) {
                            const cmSp = tryHitsMergeFwd(text, hsSp);
                            if (cmSp) { nextDiscoverState = undefined; return { text: cmSp, exhausted: false }; }
                            w1 = phrase;
                            w2 = curP;
                            phrase = `${phrase} ${curP}`;
                            curP = nextWordStarters[si];
                            idxStart = 0;
                            phaseStart = 'base';
                            saveDisc(curP, 0, 'base');
                            break;
                        }
                    }
                }
            }
            const segTrimExt0 = seg.trimEnd();
            const mApExt0 = /([.!؟؛:»«"“”\n]\s*(?:[-•*]\s*)?)([^\s.!؟؛:»«"“”\n•*]*)$/.exec(segTrimExt0);
            const extCrossPunct0 = Boolean(mApExt0 && (!mApExt0[2] || curP.startsWith(mApExt0[2])));
            if (isAr && curP.length >= 3 && /[ىة]$/.test(curP)) {
                // Arabic `ى` and `ة` are strictly word-final: never scan AR_C_NEXT to append letters mid-word
                w1 = phrase;
                w2 = curP;
                phrase = extCrossPunct0 ? curP : `${phrase} ${curP}`;
                curP = '';
                idxStart = 0;
                phaseStart = 'base';
                saveDisc('', 0, 'base');
            }
            for (let extStep = 0; extStep < 3 && curP && !phrase.includes(' ') && withinBudget(); extStep++) {
                const fExt = await findChResumable(curP, isAr ? AR_C_NEXT : FR_CHARS, idxStart, true, phaseStart);
                if (fExt.status === 'merged') return { text: fExt.val!, exhausted: false };
                if (fExt.status === 'budget') return { exhausted: false };
                if (fExt.status !== 'ch') {
                    if (fExt.status === 'none' && !discIncomplete && curP.length >= 3) {
                        // `curP` could not be extended inside the word -> it was already a complete word (`"فردي"`), advance to the next word!
                        w1 = phrase;
                        w2 = curP;
                        phrase = extCrossPunct0 ? curP : `${phrase} ${curP}`;
                        curP = '';
                        idxStart = 0;
                        phaseStart = 'base';
                        saveDisc('', 0, 'base');
                    }
                    break;
                }
                curP += fExt.val!;
                idxStart = 0;
                phaseStart = 'base';
                const segTrimExt = seg.trimEnd();
                const mApExt = /([.!؟؛:»«"“”\n]\s*(?:[-•*]\s*)?)([^\s.!؟؛:»«"“”\n•*]*)$/.exec(segTrimExt);
                const extCrossPunct = Boolean(mApExt && (!mApExt[2] || curP.startsWith(mApExt[2])));
                if (isAr && curP.length >= 3 && /[ىة]$/.test(curP)) {
                    w1 = phrase;
                    w2 = curP;
                    phrase = extCrossPunct ? curP : `${phrase} ${curP}`;
                    curP = '';
                    saveDisc('', 0, 'base');
                    break;
                }
                const extAnchor = ctxW ? `"${ctxW}" ` : `"${w1}" `;
                const phraseExtQ = extCrossPunct ? `${ctxReq}"${phrase}" ${curP}*` : `"${phrase} ${curP}"*`;
                const endChecks = isAr
                    ? [phraseExtQ, `${extAnchor}"${curP}ى"`, `${extAnchor}"${curP}ة"`, `"${curP}"*`]
                    : [phraseExtQ, `${extAnchor}"${curP}"*`, `"${curP}"*`];
                const rExt = await runDiscBatch(endChecks, pages);
                let finalizedPartial = false;
                for (let ei = 0; ei < rExt.length; ei++) {
                    const hitsE = rExt[ei].hits;
                    if (hitsE.length === 0) continue;
                    const cm = tryHitsMergeFwd(text, hitsE);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    if (isAr && (endChecks[ei].endsWith('ى"') || endChecks[ei].endsWith('ة"')) && !hitContradictsTailLeft(text, hitsE, curP)) {
                        const endCh = endChecks[ei].endsWith('ى"') ? 'ى' : 'ة';
                        const candFull = `${curP}${endCh}`;
                        w1 = phrase;
                        w2 = candFull;
                        phrase = extCrossPunct ? candFull : `${phrase} ${candFull}`;
                        curP = '';
                        saveDisc('', 0, 'base');
                        finalizedPartial = true;
                        break;
                    }
                    if (hitsE.some(h => new RegExp(`${escapeRegExp(curP)}(?:\\s+\\S|[.!؟؛,:()«»"\\n])`).test(h.snip))) {
                        w1 = phrase;
                        w2 = curP;
                        phrase = extCrossPunct ? curP : `${phrase} ${curP}`;
                        curP = '';
                        saveDisc('', 0, 'base');
                        finalizedPartial = true;
                        break;
                    }
                }
                if (finalizedPartial) break;
                if (extCrossPunct && ctxReq && rExt.some(r => r.hits.length > 0) && withinBudget()) {
                    const spExt = await runSpecFromHits(rExt, true);
                    if (spExt) { nextDiscoverState = undefined; return { text: spExt, exhausted: false }; }
                }
            }
        }

        if (isAr) {
            for (let arWordHop = 0; arWordHop < 2 && withinBudget(); arWordHop++) {
                if (curP.length === 0) {
                    const skMemoKey = `__sk:${tailSig}`;
                    if (isRepeatedZone && idxStart === 0 && phaseStart === 'base' && !triedF.has(skMemoKey) && withinBudget()) {
                        const skFast = await trySkipRepeatedSentence();
                        if (skFast) { nextDiscoverState = undefined; return { text: skFast, exhausted: false }; }
                        if (!discIncomplete && !hitRateLimit && withinBudget()) triedF.add(skMemoKey);
                    }
                    if (w1 === 'عدد' && /^\d+$/.test(w2) && withinBudget()) {
                        const fast = await runDiscBatch([`"${w2}" لسن*`], pages);
                        const cmF = tryHitsMergeFwd(text, fast[0].hits);
                        if (cmF) { nextDiscoverState = undefined; return { text: cmF, exhausted: false }; }
                    }
                    const f1 = await findChResumable('', AR_C1, idxStart, true, phaseStart);
                    if (f1.status === 'merged') return { text: f1.val!, exhausted: false };
                    if (f1.status === 'none' && isRepeatedZone && !discIncomplete && withinBudget()) {
                        const sk1 = await trySkipRepeatedSentence();
                        if (sk1) { nextDiscoverState = undefined; return { text: sk1, exhausted: false }; }
                    }
                    if (f1.status !== 'ch') return { exhausted: f1.status === 'none' && !discIncomplete && !hitRateLimit && withinBudget() };
                    curP = f1.val!;
                    idxStart = 0;
                    phaseStart = 'base';
                }
                if (curP.length === 1 && withinBudget()) {
                    const a2 = curP === 'ب' ? AR_AFTER_B : curP === 'و' ? AR_AFTER_W : curP === 'ت' ? AR_AFTER_T : AR_C_NEXT;
                    const f2 = await findChResumable(curP, a2, idxStart, true, phaseStart);
                    if (f2.status === 'merged') return { text: f2.val!, exhausted: false };
                    if (f2.status === 'none' && isRepeatedZone && !discIncomplete && withinBudget()) {
                        const sk2 = await trySkipRepeatedSentence();
                        if (sk2) { nextDiscoverState = undefined; return { text: sk2, exhausted: false }; }
                    }
                    if (f2.status !== 'ch') return { exhausted: f2.status === 'none' && !discIncomplete && !hitRateLimit && withinBudget() };
                    curP += f2.val!;
                    idxStart = 0;
                    phaseStart = 'base';
                    if (withinBudget()) {
                        const early2 = await runDiscBatch([`"${w2}" ${curP}*`, `"${phrase} ${curP}"*`], pages);
                        for (const he2 of early2) {
                            const cm = tryHitsMergeFwd(text, he2.hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                    }
                }
                if (curP.length === 2 && withinBudget()) {
                    if (arWordHop === 0 && AR_2CHAR_WORDS.has(curP)) {
                        const exact2 = await runDiscBatch([`"${w2} ${curP}"`, `"${phrase} ${curP}"`], pages);
                        for (const r of exact2) {
                            const cm = tryHitsMergeFwd(text, r.hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                        if (exact2.some(r => r.hits.length > 0 && !hitContradictsTailLeft(text, r.hits, `${w2} ${curP}`))) {
                            phrase = `${w2} ${curP}`;
                            w1 = w2;
                            w2 = curP;
                            curP = '';
                            idxStart = 0;
                            phaseStart = 'base';
                            saveDisc('', 0, 'base');
                            continue;
                        }
                    }
                    const a3 = curP === 'ال' ? AR_AFTER_AL : AR_C_NEXT;
                    const f3 = await findChResumable(curP, a3, idxStart, true, phaseStart);
                    if (f3.status === 'merged') return { text: f3.val!, exhausted: false };
                    if (f3.status === 'none' && arWordHop === 0 && !discIncomplete && withinBudget()) {
                        const exact2Fb = await runDiscBatch([`"${w2} ${curP}"`, `"${phrase} ${curP}"`], pages);
                        for (const r of exact2Fb) {
                            const cm = tryHitsMergeFwd(text, r.hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                        if (exact2Fb.some(r => r.hits.length > 0 && !hitContradictsTailLeft(text, r.hits, `${w2} ${curP}`))) {
                            phrase = `${w2} ${curP}`;
                            w1 = w2;
                            w2 = curP;
                            curP = '';
                            idxStart = 0;
                            phaseStart = 'base';
                            saveDisc('', 0, 'base');
                            continue;
                        }
                    }
                    if (f3.status === 'none' && isRepeatedZone && !discIncomplete && withinBudget()) {
                        const sk3 = await trySkipRepeatedSentence();
                        if (sk3) { nextDiscoverState = undefined; return { text: sk3, exhausted: false }; }
                    }
                    if (f3.status !== 'ch') return { exhausted: f3.status === 'none' && !discIncomplete && !hitRateLimit && withinBudget() };
                    curP += f3.val!;
                    idxStart = 0;
                    phaseStart = 'base';
                }
                break;
            }
        } else {
            const tryFrStopAdvance = async (stopWord: string, sIdx: number, sPhase: 'base' | 'ctx'): Promise<{ done: boolean; res?: { text?: string; exhausted: boolean } }> => {
                const fNext = await findChResumable(`${stopWord} `, FR_CHARS, sIdx, true, sPhase);
                if (fNext.status === 'merged') return { done: true, res: { text: fNext.val!, exhausted: false } };
                if (fNext.status === 'budget') return { done: true, res: { exhausted: false } };
                if (fNext.status === 'ch') {
                    phrase = `${phrase} ${stopWord}`;
                    w1 = w2;
                    w2 = stopWord;
                    curP = fNext.val!;
                    idxStart = 0;
                    phaseStart = 'base';
                    saveDisc(curP, 0, 'base');
                    for (let s2 = 0; s2 < 2 && withinBudget(); s2++) {
                        const fSub = await findChResumable(curP, FR_CHARS, 0);
                        if (fSub.status === 'merged') return { done: true, res: { text: fSub.val!, exhausted: false } };
                        if (fSub.status !== 'ch') break;
                        curP += fSub.val!;
                        saveDisc(curP, 0, 'base');
                    }
                    return { done: true };
                }
                return { done: false };
            };
            let advancedFrStop = false;
            if (curP.endsWith(' ')) {
                const stopRes = await tryFrStopAdvance(curP.trimEnd(), idxStart, phaseStart);
                if (stopRes.res) return stopRes.res;
                if (!stopRes.done) {
                    curP = curP.trimEnd();
                    idxStart = 0;
                    phaseStart = 'base';
                } else {
                    advancedFrStop = true;
                }
            } else if (idxStart === 0 && phaseStart === 'base' && STOPS.has(curP) && curP.length >= 2 && withinBudget()) {
                const stopRes = await tryFrStopAdvance(curP, 0, 'base');
                if (stopRes.res) return stopRes.res;
                if (stopRes.done) advancedFrStop = true;
            }
            if (!advancedFrStop) {
                for (let k = curP.length; k < 3 && withinBudget(); k++) {
                    const fx = await findChResumable(curP, FR_CHARS, idxStart, true, phaseStart);
                    if (fx.status === 'merged') return { text: fx.val!, exhausted: false };
                    if (fx.status !== 'ch') return { exhausted: fx.status === 'none' && !discIncomplete && !hitRateLimit && withinBudget() };
                    curP += fx.val!;
                    idxStart = 0;
                    phaseStart = 'base';
                    if (STOPS.has(curP) && curP.length >= 2 && withinBudget()) {
                        const stopRes = await tryFrStopAdvance(curP, 0, 'base');
                        if (stopRes.res) return stopRes.res;
                        if (stopRes.done) break;
                    }
                }
            }
        }

        if (curP.length < 3 || !withinBudget()) return { exhausted: false };
        const sh2MemoKey = `__sh2:${tailSig}:${curP}`;
        if (idxStart === 0 && phaseStart === 'base' && !triedF.has(sh2MemoKey) && withinBudget()) {
            const anchFb = ctxW ? `"${ctxW}" ` : '';
            const resShift = await runDiscBatch([`"${phrase}" ${curP}*`, `"${phrase} ${curP}"*`, `"${w2}" ${curP}*`, `${anchFb}"${curP}"*`], pages);
            let sh2Ok = resShift.every(r => r.ok) && !hitRateLimit;
            for (const r of resShift) {
                const cm = tryHitsMergeFwd(text, r.hits);
                if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                const bv = await tryVerifyBulletJoin(r.hits);
                if (bv) { nextDiscoverState = undefined; return { text: bv, exhausted: false }; }
            }
            if (resShift.some(r => r.total > 80 && r.hits.length === 0) && withinBudget()) {
                const relShift = await runDiscBatch([`"${curP}"*`, `"${w2}" ${curP}*`], pages, lgApi, 'relevance');
                if (relShift.some(r => !r.ok) || hitRateLimit) sh2Ok = false;
                for (const r of relShift) {
                    const cm = tryHitsMergeFwd(text, r.hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                }
            }
            // Record BEFORE speculative hops so budget exhaustion inside runSpecFromHits never causes an infinite retry loop
            if (sh2Ok && withinBudget()) triedF.add(sh2MemoKey);
            if (isRepeatedZone && curP.length >= 3 && withinBudget()) {
                const specRes3 = await runSpecFromHits(resShift);
                if (specRes3) { nextDiscoverState = undefined; return { text: specRes3, exhausted: false }; }
                const skipRes3 = await trySkipRepeatedSentence();
                if (skipRes3) { nextDiscoverState = undefined; return { text: skipRes3, exhausted: false }; }
            }
        }

        // Extend 3 -> 4 chars (`شهر` -> `شهرا`), then jump into next word if `curP` is part of an earlier repeated phrase (`"(12) شهرا"`)
        const f4DoneKey = `__f4n:${tailSig}:${curP}`;
        if (curP.length === 3 && !triedF.has(f4DoneKey) && withinBudget()) {
            const f4 = await findChResumable(curP, isAr ? AR_C_NEXT : FR_CHARS, idxStart, true, phaseStart);
            if (f4.status === 'merged') return { text: f4.val!, exhausted: false };
            if (f4.status === 'budget') return { exhausted: false };
            if (f4.status === 'none' && !discIncomplete && !hitRateLimit && withinBudget()) {
                triedF.add(f4DoneKey);
                idxStart = 0;
                phaseStart = 'base';
            }
            if (f4.status === 'ch' && withinBudget()) {
                curP += f4.val!;
                idxStart = 0;
                const resS4 = await runDiscBatch([`"${phrase}" ${curP}*`, `"${phrase} ${curP}"*`, `${ctxReq}"${curP}"*`, `"${w2}" ${curP}*`], pages);
                for (const r of resS4) {
                    const cm = tryHitsMergeFwd(text, r.hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                }
                if (resS4.some(r => r.total > 80 && r.hits.length === 0) && withinBudget()) {
                    const rel4 = await runDiscBatch([`"${curP}"*`], pages, lgApi, 'relevance');
                    for (const r of rel4) {
                        const cm = tryHitsMergeFwd(text, r.hits);
                        if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    }
                }
                const specRes4 = await runSpecFromHits(resS4);
                if (specRes4) { nextDiscoverState = undefined; return { text: specRes4, exhausted: false }; }
                const skipRes4 = await trySkipRepeatedSentence();
                if (skipRes4) { nextDiscoverState = undefined; return { text: skipRes4, exhausted: false }; }
            }
        }

        if (isAr && isRepeatedZone && curP.length === 3 && withinBudget()) {
            let foundNextCh = '';
            for (let j = 0; j < AR_C1.length && withinBudget(); j += 4) {
                const fnwKey = `__fnw:${tailSig}:${curP}:${j}`;
                if (triedF.has(fnwKey)) continue;
                const sliceCh = AR_C1.slice(j, j + 4);
                const rFnw = await runDiscBatch(sliceCh.map(ch => `"${phrase} ${curP} ${ch}"*`), pages);
                if (rFnw.every(x => x.ok) && !hitRateLimit) triedF.add(fnwKey);
                for (let ci = 0; ci < rFnw.length; ci++) {
                    if (!rFnw[ci].ok || rFnw[ci].hits.length === 0) continue;
                    const cm = tryHitsMergeFwd(text, rFnw[ci].hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                    if (!hitContradictsTailLeft(text, rFnw[ci].hits, `${phrase} ${curP}`)) {
                        foundNextCh = sliceCh[ci];
                        break;
                    }
                }
                if (foundNextCh) break;
                if (rFnw.some(x => !x.ok) || hitRateLimit) return { exhausted: false };
            }
            if (!foundNextCh && !withinBudget()) return { exhausted: false };
            if (foundNextCh && withinBudget()) {
                let curP2 = foundNextCh;
                const rNw1 = await runDiscBatch([`"${curP} ${curP2}"*`, `"${phrase} ${curP} ${curP2}"*`], pages);
                for (const r of rNw1) {
                    const cm = tryHitsMergeFwd(text, r.hits);
                    if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                }
                if (withinBudget()) {
                    const fNextW2 = await findChResumable(`${curP} ${curP2}`, AR_C_NEXT, 0, false, 'base', false);
                    if (fNextW2.status === 'merged') return { text: fNextW2.val!, exhausted: false };
                    if (fNextW2.status === 'ch' && withinBudget()) {
                        curP2 += fNextW2.val!;
                        const rNw2 = await runDiscBatch([`"${curP} ${curP2}"*`, `"${curP2}"*`], pages);
                        for (const r of rNw2) {
                            const cm = tryHitsMergeFwd(text, r.hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                    }
                }
            }
        }

        if (!isAr && curP.length === 4 && withinBudget()) {
            const f5 = await findChResumable(curP, FR_CHARS, 0);
            if (f5.status === 'merged') return { text: f5.val!, exhausted: false };
            if (f5.status === 'ch') curP += f5.val!;
            const batchedFr = [`"${curP}"*`, `"${curP}e"`, `"${curP}s"`, `"${curP}es"`, `"${curP}t"`];
            const rfwB = await runDiscBatch(batchedFr, pages);
            for (const r of rfwB) {
                const cm = tryHitsMergeFwd(text, r.hits);
                if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
            }
            if (withinBudget()) {
                const fFrNextW = await findChResumable(`${curP} `, FR_CHARS, 0, false, 'base', false);
                if (fFrNextW.status === 'merged') return { text: fFrNextW.val!, exhausted: false };
                if (fFrNextW.status === 'ch' && withinBudget()) {
                    let curP2 = fFrNextW.val!;
                    for (let nStep = 0; nStep < 2 && withinBudget(); nStep++) {
                        const fFrN2 = await findChResumable(`${curP} ${curP2}`, FR_CHARS, 0, false, 'base', false);
                        if (fFrN2.status === 'merged') return { text: fFrN2.val!, exhausted: false };
                        if (fFrN2.status !== 'ch') break;
                        curP2 += fFrN2.val!;
                    }
                    if (withinBudget()) {
                        const rFrNw = await runDiscBatch([`"${curP} ${curP2}"*`, `"${w2} ${curP} ${curP2}"*`, `"${curP2}"*`], pages);
                        for (const r of rFrNw) {
                            const cm = tryHitsMergeFwd(text, r.hits);
                            if (cm) { nextDiscoverState = undefined; return { text: cm, exhausted: false }; }
                        }
                    }
                }
            }
        }

        const sk2MemoKey = `__sk2:${tailSig}:${curP}`;
        if (isRepeatedZone && curP.length >= 3 && !triedF.has(sk2MemoKey) && withinBudget()) {
            const sk2 = await trySkipRepeatedSentence();
            if (sk2) { nextDiscoverState = undefined; return { text: sk2, exhausted: false }; }
            if (!discIncomplete && !hitRateLimit && withinBudget()) triedF.add(sk2MemoKey);
        }
        if (isRepeatedZone && !discIncomplete && withinBudget()) {
            const skEnd = await trySkipRepeatedSentence();
            if (skEnd) { nextDiscoverState = undefined; return { text: skEnd, exhausted: false }; }
        }
        return noDiscMatch();
    };

    for (let round = 0; round < 35 && withinBudget(); round++) {
        if (nextRx) {
            const mn = nextRx.exec(doc.slice(10));
            if (mn) {
                doc = doc.slice(0, 10 + mn.index).trimEnd();
                reachedEnd = true;
                tailChunk = '';
                nextDiscoverState = undefined;
                break;
            }
        }
        const mnSubhd = /(?<=[.!؟؛»])\s*\n+\s*(?:#{2,6}(?:\.|\s+[^\n]+|$)|\d+\s*[-–]\s+[^\n]+)$/.exec(doc.slice(20));
        if (mnSubhd) {
            doc = doc.slice(0, 20 + mnSubhd.index).trimEnd();
            reachedEnd = true;
            tailChunk = '';
            nextDiscoverState = undefined;
            break;
        }
        if (articleNum && /(?:ينشر هذا (?:القرار|الأمر|المرسوم|القانون) بالرائد الرسمي|publié au Journal officiel de la République tunisienne\.)/i.test(doc)) {
            reachedEnd = true;
            tailChunk = '';
            nextDiscoverState = undefined;
            break;
        }
        // If articleNum was discovered in a prior step whose budget expired before seeding next article's tail, seed it now
        if (!tailChunk && articleNum && nextRx && withinBudget()) {
            const nextQSeed = isAr ? `"الفصل ${articleNum + 1}"` : `"Article ${articleNum + 1}"`;
            if (!seenQ.has(nextQSeed)) {
                seenQ.add(nextQSeed);
                const [rNxLate] = await runBatch([nextQSeed], [actualPage, actualPage + 1], lgApi);
                await seedTailFromNext(rNxLate.hits);
            }
        }

        // Check cross-page bottom->top join after stalling on actualPage OR detecting bottom page footer
        const tailPageMin = tailPages.length > 0 ? Math.min(...tailPages) : actualPage;
        const canCheckPageBreak =
            !reachedEnd &&
            tailChunk &&
            tailPageMin > actualPage &&
            backStalled >= 2 &&
            (frontStalled >= 1 || sawPageFooter) &&
            /[.!؟؛»]\s*$/.test(doc.trim()) &&
            withinBudget();
        const joinCrossPageIfProven = async (): Promise<boolean> => {
            if (!canCheckPageBreak) return false;
            const dTailToks = tokWords(doc.slice(-70));
            const tHeadToks = tokWords(tailChunk.slice(0, 70));
            if (dTailToks.length < 2 || tHeadToks.length < 2) return false;
            const tHeadPair = `${tHeadToks[0]} ${tHeadToks[1]}`;
            const [rCur, rCurFoot, rNxHdr, rNxPage, rNxPlain] = await Promise.all([
                runBatch([`"${dTailToks[dTailToks.length - 2]} ${dTailToks[dTailToks.length - 1]}"`], [actualPage]),
                runBatch([`"${dTailToks[dTailToks.length - 2]} ${dTailToks[dTailToks.length - 1]}" "صفحة"`], [actualPage]),
                runBatch([`"الرائد الرسمي" "${tHeadPair}"`], tailPages),
                runBatch([`"صفحة" "${tHeadPair}"`], tailPages),
                runBatch([`"${tHeadPair}"`], tailPages),
            ]);
            const footerRx = /(?:عدد(?:\s+\d+)?|صفحة(?:\s+\d+)?|الرائد\s+الرسمي|Page(?:\s+\d+)?|Journal\s+[Oo]fficiel)/;
            const allCurHits = [...rCur[0].hits, ...rCurFoot[0].hits];
            const curAtPageEnd =
                allCurHits.some(h => {
                    const ld = Math.max(h.snip.lastIndexOf('.'), h.snip.lastIndexOf('؛'));
                    if (ld < 0) return false;
                    const afterDot = h.snip.slice(ld + 1);
                    return footerRx.test(afterDot) || /\n+\s*(?:عد|صفح|الرا|Pag|Jour)\b/.test(afterDot);
                }) &&
                !allCurHits.some(h => {
                    const ld = Math.max(h.snip.lastIndexOf('.'), h.snip.lastIndexOf('؛'));
                    if (ld < 0) return false;
                    const afterDot = h.snip.slice(ld + 1).trim();
                    return afterDot.length >= 6 && !footerRx.test(afterDot) && !/^(?:عدد|عد|صفحة|صفح|الرائد|الرا|N°|Page|Pag|Journal|Jour)/.test(afterDot);
                });
            const nHeadPair = normalizeJortAlign(tHeadPair).norm.trim();
            const hasProseBeforeTailHead = rNxPlain[0].hits.some(h => {
                const nSn = normalizeJortAlign(h.snip).norm;
                const pi = nSn.indexOf(nHeadPair);
                if (pi < 5) return false;
                const pre = h.snip.slice(0, Math.min(h.snip.length, pi)).trim();
                return pre.length >= 5 && !footerRx.test(pre);
            });
            const allNxHdrHits = [...rNxHdr[0].hits, ...rNxPage[0].hits];
            const nxAtPageStart = !hasProseBeforeTailHead && allNxHdrHits.some(h => /(?:عدد\s+\d+|صفحة\s+\d+|الرائد\s+الرسمي|Page\s+\d+|Journal\s+[Oo]fficiel)/.test(h.snip));
            if (curAtPageEnd && nxAtPageStart) {
                doc = `${doc.trimEnd()}\n\n${tailChunk.trimStart()}`;
                reachedEnd = true;
                tailChunk = '';
                nextDiscoverState = undefined;
                return true;
            }
            return false;
        };

        if (tailChunk) {
            const mfJoin = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: true });
            if (mfJoin) {
                doc = mfJoin;
                reachedEnd = true;
                tailChunk = '';
                nextDiscoverState = undefined;
                break;
            }
            if (await joinCrossPageIfProven()) break;
            // Generic doc <-> tailChunk bridge whenever either front moved onto a new boundary on the same page
            const brSig = `${doc.slice(-18)}||${tailChunk.slice(0, 18)}`;
            if (tailChunk.length >= 45 && tailPages.includes(actualPage) && brSig !== lastBridgeSig && withinBudget()) {
                lastBridgeSig = brSig;
                const dBrA = getUniqueCtxAnchors(doc, false, 2);
                const tBrW = tokWords(tailChunk.slice(0, 70)).filter(w => w.length >= 4 && !STOPS.has(w));
                const brQs: string[] = [];
                for (const da of dBrA) {
                    for (const tw of tBrW.slice(0, 2)) {
                        const q = sanitizeJortFtsQuery(`"${da}" "${tw}"`);
                        if (q && !triedF.has(q) && !brQs.includes(q)) brQs.push(q);
                    }
                }
                const finBr = brQs.slice(0, 2);
                if (finBr.length > 0) {
                    const rBr = await runBatch(finBr, [actualPage]);
                    for (let bi = 0; bi < finBr.length; bi++) {
                        if (rBr[bi].ok) triedF.add(finBr[bi]);
                    }
                    for (const rb of rBr) {
                        const cmBr = tryHitsMergeFwd(doc, rb.hits);
                        if (cmBr) {
                            doc = cmBr;
                            frontStalled = 0;
                            nextDiscoverState = undefined;
                            exhaustedDiscTailSig = '';
                            break;
                        }
                        const bcBr = tryHitsMergeBack(tailChunk, rb.hits);
                        if (bcBr) {
                            tailChunk = bcBr;
                            backStalled = 0;
                        }
                    }
                    const mfJoin2 = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: true });
                    if (mfJoin2) {
                        doc = mfJoin2;
                        reachedEnd = true;
                        tailChunk = '';
                        nextDiscoverState = undefined;
                        break;
                    }
                }
            }
            // Generic boilerplate-divergence bridge: when doc stalls inside a repeated law citation (e.g. "لسنة 2001 كما...")
            // and tailChunk sits on the same page, jump directly to the end of the repeated span paired with tailChunk's anchors.
            if (!reachedEnd && tailChunk.length >= 20 && tailPages.includes(actualPage) && withinBudget()) {
                const { norm: nDocAll, endMap: emDocAll } = normalizeJortAlign(doc);
                const docTailToksRaw = nDocAll.slice(-46).trim().split(/\s+/).filter(Boolean);
                const docTailToksN = (!/\s$/.test(doc) && docTailToksRaw.length >= 3 && docTailToksRaw[docTailToksRaw.length - 1].length <= 3)
                    ? docTailToksRaw.slice(0, -1)
                    : docTailToksRaw;
                const probeKey = docTailToksN.length >= 3
                    ? docTailToksN.slice(-3).join(' ')
                    : (docTailToksN.length >= 2 ? docTailToksN.slice(-2).join(' ') : '');
                const prevPos = probeKey.length >= 8 ? nDocAll.indexOf(probeKey) : -1;
                if (prevPos >= 0 && prevPos < nDocAll.length - probeKey.length - 12) {
                    const afterNormIdx = prevPos + probeKey.length;
                    const rawAfterStart = afterNormIdx > 0 && afterNormIdx - 1 < emDocAll.length ? emDocAll[afterNormIdx - 1] : -1;
                    if (rawAfterStart > 0 && rawAfterStart < doc.length) {
                        const rawAfterSlice = doc.slice(rawAfterStart, Math.min(doc.length, rawAfterStart + 150));
                        const mMid = /^([\s\S]{8,140}?)(?=[:.!؟؛])/.exec(rawAfterSlice);
                        if (mMid) {
                            const rawMid = mMid[1];
                            const midToks = tokWords(rawMid);
                            const midPairs: string[] = [];
                            for (let mi = midToks.length - 2; mi >= 0 && midPairs.length < 3; mi--) {
                                const a = midToks[mi];
                                const b = midToks[mi + 1];
                                if (a.length >= 4 && b.length >= 4 && !STOPS.has(a) && !STOPS.has(b)) {
                                    const pr = `${a} ${b}`;
                                    if (!midPairs.includes(pr)) midPairs.push(pr);
                                }
                            }
                            // Prioritize pairs just before the trailing divergent clause verb ("وتعوض بما يلي" / "remplacée comme suit")
                            const orderedPairs = midPairs.length >= 3
                                ? [midPairs[1], midPairs[2], midPairs[0]]
                                : (midPairs.length === 2 ? [midPairs[1], midPairs[0]] : midPairs);
                            const tailFirstSent = tailChunk.split(/[.!؟؛]/)[0] || tailChunk;
                            const rawTailToks = tokWords(tailFirstSent);
                            const tailAnchors: string[] = [];
                            for (let ti = 0; ti < rawTailToks.length; ti++) {
                                const tw = rawTailToks[ti];
                                if (ti === 0 && !/^\s/.test(tailChunk) && tw.length <= 2) continue;
                                if (tw.length >= 3 && !STOPS.has(tw) && !tailAnchors.includes(tw)) tailAnchors.push(tw);
                                if (tailAnchors.length >= 2) break;
                            }
                            const cqIdx = tailChunk.search(/["»]/);
                            const oqIdx = tailChunk.search(/["«]/);
                            if (cqIdx >= 0 && (oqIdx === -1 || (tailChunk[cqIdx] === '"' && tailChunk.indexOf('"', cqIdx + 1) === -1) || tailChunk[cqIdx] === '»')) {
                                const qkw = isAr ? 'عبارة' : 'expression';
                                if (!tailAnchors.includes(qkw)) tailAnchors.push(qkw);
                            }
                            const bpEntries: Array<{ q: string; mp: string }> = [];
                            for (const mp of orderedPairs) {
                                for (const ta of tailAnchors.slice(0, 3)) {
                                    const q = sanitizeJortFtsQuery(`"${mp}" "${ta}"`);
                                    if (q && !triedF.has(q) && !bpEntries.some(e => e.q === q)) bpEntries.push({ q, mp });
                                    if (bpEntries.length >= 4) break;
                                }
                                if (bpEntries.length >= 4) break;
                            }
                            if (bpEntries.length > 0) {
                                const finBp = bpEntries.map(e => e.q);
                                const rBp = await runBatch(finBp, [actualPage]);
                                for (let bi = 0; bi < finBp.length; bi++) {
                                    if (rBp[bi].ok) triedF.add(finBp[bi]);
                                }
                                const { norm: nMid, endMap: emMid } = normalizeJortAlign(rawMid);
                                let bridged: string | null = null;
                                for (let bi = 0; bi < rBp.length && !bridged; bi++) {
                                    const pairNorm = normalizeJortAlign(bpEntries[bi].mp).norm.trim();
                                    const mpIdx = nMid.indexOf(pairNorm);
                                    if (mpIdx < 0 || emMid.length === 0) continue;
                                    const rawMidEnd = emMid[Math.min(emMid.length - 1, mpIdx + pairNorm.length - 1)];
                                    const rawMidKeep = rawMid.slice(0, rawMidEnd);
                                    const nMidAfter = nMid.slice(mpIdx + pairNorm.length).trim();
                                    for (const h of rBp[bi].hits) {
                                        const { norm: nSn, endMap: emSn } = normalizeJortAlign(h.snip);
                                        const spIdx = nSn.indexOf(pairNorm);
                                        if (spIdx < 0 || emSn.length === 0) continue;
                                        const rawSnAfter = h.snip.slice(emSn[Math.min(emSn.length - 1, spIdx + pairNorm.length - 1)]);
                                        const nSnAfter = nSn.slice(spIdx + pairNorm.length).trim();
                                        const cmpL = Math.min(nSnAfter.length, nMidAfter.length, 12);
                                        if (nSnAfter.length < 6 || (cmpL >= 5 && nSnAfter.slice(0, cmpL) === nMidAfter.slice(0, cmpL))) continue;
                                        if (!tailAnchors.some(ta => nSnAfter.includes(normalizeJortAlign(ta).norm.trim()))) continue;
                                        const snNewProbe = nSnAfter.slice(0, Math.min(20, nSnAfter.length));
                                        if (snNewProbe.length >= 10 && nDocAll.includes(snNewProbe)) continue;
                                        if ((nextRx && nextRx.test(rawSnAfter)) || (otherRx && otherRx.test(rawSnAfter))) continue;
                                        const mTrailPart = !/\s$/.test(doc) ? /([^\s]+)$/.exec(doc) : null;
                                        const docBaseJoin = (mTrailPart && mTrailPart[1].length <= 3 && !/^[.!؟؛»"]$/.test(mTrailPart[1]) && rawMidKeep.trimStart().startsWith(mTrailPart[1]))
                                            ? doc.slice(0, doc.length - mTrailPart[1].length)
                                            : doc;
                                        const j1 = `${docBaseJoin.trimEnd()}${rawMidKeep.startsWith(' ') ? '' : ' '}${rawMidKeep}`;
                                        const candB = `${j1.trimEnd()}${rawSnAfter.startsWith(' ') ? '' : ' '}${rawSnAfter}`;
                                        if (candB.length > doc.length + 6) {
                                            bridged = candB;
                                            break;
                                        }
                                    }
                                }
                                if (bridged) {
                                    doc = bridged;
                                    frontStalled = 0;
                                    nextDiscoverState = undefined;
                                    exhaustedDiscTailSig = '';
                                    const mfJoinBp = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: true });
                                    if (mfJoinBp) {
                                        doc = mfJoinBp;
                                        reachedEnd = true;
                                        tailChunk = '';
                                        break;
                                    }
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
        }

        // Priority 1: recover true `articleNum` backward before advancing forward discover state
        if (!articleNum && withinBudget()) {
            const recovered = await stepBackwardHeaderRecovery();
            if (recovered) continue;
        }

        // Priority 1.5: if a forward merge tried to jump to a different sibling bullet opener across a short/ambiguous closing sentence,
        // verify whether the previous bullet's sub-header repeats with a new distinguishing word before `:` (e.g. "شخص طبيعي:" vs "شخص معنوي:")!
        if (deferredSiblingCheck && withinBudget()) {
            const sc = deferredSiblingCheck;
            deferredSiblingCheck = null;
            const nDocNormSc = normalizeJortAlign(doc).norm;
            const qSubRep = sanitizeJortFtsQuery(`"${sc.prevCloseW}" "${sc.subW}"`);
            let foundMissingSibling = false;
            if (qSubRep) {
                const [rSubRep] = await runBatch([qSubRep], pages);
                let sibOk = rSubRep.ok;
                const nCloseSc = normalizeJortAlign(sc.prevCloseW).norm.trim();
                const nSubSc = normalizeJortAlign(sc.subW).norm.trim();
                const subRepeats = rSubRep.hits.some(h => {
                    const nSn = normalizeJortAlign(h.snip).norm;
                    const ic = nSn.indexOf(nCloseSc);
                    return ic >= 0 && nSn.slice(ic + nCloseSc.length).includes(nSubSc);
                });
                if (subRepeats && withinBudget()) {
                    const oldFirstN = normalizeJortAlign(sc.oldDistW[0] || '').norm.trim();
                    const nPairSc = normalizeJortAlign(sc.preColonPair).norm.trim();
                    const baseAlSc = isAr ? AR_C1 : FR_CHARS;
                    const candAlSc = baseAlSc.filter(ch => {
                        const nCh = normalizeJortAlign(ch).norm.trim();
                        return nCh && nCh !== oldFirstN;
                    });
                    let allSibBatchesDone = true;
                    for (let j = 0; j < Math.min(candAlSc.length, 16) && !foundMissingSibling; j += 4) {
                        const sibPartKey = `__sibp:${sc.sig}:${j}`;
                        if (triedF.has(sibPartKey)) continue;
                        if (!withinBudget()) {
                            allSibBatchesDone = false;
                            break;
                        }
                        const qsSib = candAlSc.slice(j, j + 4).map(ch => sanitizeJortFtsQuery(`"${sc.preColonPair} ${ch}"*`)).filter(Boolean);
                        if (qsSib.length === 0) continue;
                        const rSib = await runBatch(qsSib, pages);
                        if (rSib.every(x => x.ok) && !hitRateLimit) {
                            triedF.add(sibPartKey);
                        } else {
                            sibOk = false;
                            allSibBatchesDone = false;
                        }
                        for (const rs of rSib) {
                            for (const h of rs.hits) {
                                const { norm: nSn, endMap: emSn } = normalizeJortAlign(h.snip);
                                const ip = nSn.indexOf(nPairSc);
                                if (ip < 0 || emSn.length === 0) continue;
                                const rawAft = h.snip.slice(emSn[Math.min(emSn.length - 1, ip + nPairSc.length - 1)]);
                                const mNw = /^\s*([^\s.!؟؛,:()«»"“”\n]+)/.exec(rawAft);
                                if (!mNw) continue;
                                const newDistW = mNw[1];
                                const nNewDist = normalizeJortAlign(newDistW).norm.trim();
                                if (!nNewDist || nDocNormSc.includes(`${nPairSc} ${nNewDist}`)) continue;
                                // Verify via `prevCloseW` + `newDistW` that this distinguishing word actually follows the shared closing sentence!
                                const qVer = sanitizeJortFtsQuery(`"${sc.prevCloseW}" "${newDistW}"`);
                                if (!qVer) continue;
                                if (!withinBudget()) { sibOk = false; allSibBatchesDone = false; break; }
                                const [rVer] = await runBatch([qVer], pages);
                                if (!rVer.ok) { sibOk = false; allSibBatchesDone = false; }
                                if (rVer.hits.length > 0 && rVer.hits.some(hv => normalizeJortAlign(hv.snip).norm.includes(nCloseSc))) {
                                    const qFill = sanitizeJortFtsQuery(`"${sc.openerWords[0]} ${sc.openerWords[1]} ${sc.subW}" "${newDistW}"`);
                                    const rFill = qFill && withinBudget() ? await runBatch([qFill], pages) : [{ hits: [], ok: false, total: 0 }];
                                    let allFillOk = !qFill || Boolean(rFill[0].ok);
                                    let midSeg = `${sc.preColonPair}${rawAft}`;
                                    const fillHit = rFill[0].hits.find(hf => normalizeJortAlign(hf.snip).norm.includes(nSubSc));
                                    if (fillHit) {
                                        const mfMid = mergeJortForwardPro(fillHit.snip.replace(/^\s*[-•*]\s*/, ''), midSeg, { minChars: 6, minWords: 1 });
                                        if (mfMid) midSeg = mfMid;
                                    }
                                    const nOp2 = normalizeJortAlign(`${sc.openerWords[0]} ${sc.openerWords[1]}`).norm.trim();
                                    const midHasSub = () => normalizeJortAlign(midSeg).norm.includes(nSubSc);
                                    for (let bk = 0; bk < 6 && !midHasSub() && withinBudget(); bk++) {
                                        const bcList = buildWalkerCands(midSeg, true).slice(0, 2);
                                        if (bcList.length === 0) break;
                                        let mBk: string | null = null;
                                        const candQs = [bcList[0].q, bcList[0].fb, bcList[1]?.q].filter((q): q is string => Boolean(q));
                                        for (const qBk of candQs) {
                                            if (!withinBudget()) { allFillOk = false; break; }
                                            const [rBk] = await runBatch([qBk], pages);
                                            if (!rBk.ok) allFillOk = false;
                                            mBk = tryHitsMergeBack(midSeg, rBk.hits);
                                            if (mBk && mBk.length > midSeg.length + 2) break;
                                            mBk = null;
                                        }
                                        if (mBk && mBk.length > midSeg.length + 2) midSeg = mBk;
                                        else break;
                                    }
                                    const cleanMid = midSeg.replace(/^\s*(?:[.…]+|\S{1,2}\s+)?[-•*]?\s*/, '');
                                    const { norm: nCleanMid, startMap: smCleanMid } = normalizeJortAlign(cleanMid);
                                    const nOpToks = sc.openerWords.map(w => normalizeJortAlign(w).norm.trim()).filter(Boolean);
                                    const opIdxN = nOp2 ? nCleanMid.indexOf(nOp2) : -1;
                                    const subIdxN = nSubSc ? nCleanMid.indexOf(nSubSc) : -1;
                                    const subRawStart = (subIdxN >= 0 && subIdxN < smCleanMid.length) ? smCleanMid[subIdxN] : -1;
                                    let finalBulBody: string | null = null;
                                    if (opIdxN >= 0 && opIdxN < smCleanMid.length && subIdxN >= opIdxN) {
                                        finalBulBody = cleanMid.slice(smCleanMid[opIdxN]);
                                    } else if (subIdxN >= 0 && subIdxN <= 4 && subRawStart >= 0) {
                                        finalBulBody = `${sc.openerWords.join(' ')} ${cleanMid.slice(subRawStart)}`;
                                    } else if (subIdxN > 4 && subRawStart >= 0) {
                                        const preSubToks = nCleanMid.slice(0, subIdxN).trim().split(/\s+/).filter(Boolean);
                                        const matchOpIdx = preSubToks.length > 0 ? nOpToks.indexOf(preSubToks[0]) : -1;
                                        if (preSubToks.length === 0) {
                                            finalBulBody = `${sc.openerWords.join(' ')} ${cleanMid.slice(subRawStart)}`;
                                        } else if (matchOpIdx >= 0) {
                                            const pfx = sc.openerWords.slice(0, matchOpIdx).join(' ');
                                            finalBulBody = pfx ? `${pfx} ${cleanMid}` : cleanMid;
                                        } else if (preSubToks[0].length >= 2 && nOpToks.some(t => t.endsWith(preSubToks[0]))) {
                                            const endIdx = nOpToks.findIndex(t => t.endsWith(preSubToks[0]));
                                            const afterToks = cleanMid.trim().split(/\s+/).slice(1).join(' ');
                                            finalBulBody = `${sc.openerWords.slice(0, endIdx + 1).join(' ')} ${afterToks}`;
                                        }
                                    }
                                    if (finalBulBody) {
                                        doc = `${sc.beforeBulletDoc}\n\n• ${finalBulBody}`;
                                        frontStalled = 0;
                                        nextDiscoverState = undefined;
                                        exhaustedDiscTailSig = '';
                                        foundMissingSibling = true;
                                        break;
                                    }
                                    if (!allFillOk || hitRateLimit || !withinBudget()) {
                                        sibOk = false;
                                        allSibBatchesDone = false;
                                        break;
                                    }
                                }
                            }
                            if (foundMissingSibling || !allSibBatchesDone) break;
                        }
                    }
                    if (!foundMissingSibling && allSibBatchesDone && sibOk && !hitRateLimit) {
                        triedF.add(sc.sig);
                        if (sc.deferredCand && sc.deferredCand.trim().length > doc.trim().length + 2) {
                            doc = sc.deferredCand;
                            frontStalled = 0;
                            nextDiscoverState = undefined;
                            exhaustedDiscTailSig = '';
                            continue;
                        }
                    } else if (!foundMissingSibling && (!allSibBatchesDone || !sibOk || hitRateLimit)) {
                        // Preserve sibling verification across chunk boundaries instead of losing `sc`
                        deferredSiblingCheck = sc;
                        exhaustedDiscTailSig = '';
                        break;
                    }
                } else if (rSubRep.ok && !hitRateLimit) {
                    triedF.add(sc.sig);
                    if (sc.deferredCand && sc.deferredCand.trim().length > doc.trim().length + 2) {
                        doc = sc.deferredCand;
                        frontStalled = 0;
                        nextDiscoverState = undefined;
                        exhaustedDiscTailSig = '';
                        continue;
                    }
                } else {
                    deferredSiblingCheck = sc;
                    exhaustedDiscTailSig = '';
                    break;
                }
            }
            if (foundMissingSibling) continue;
        }

        const stepBackwardTailOnce = async (): Promise<boolean> => {
            if (!tailChunk || backStalled >= 2 || !withinBudget()) return false;
            const bcsStep = buildWalkerCands(tailChunk, true, nextSubhdAnchor).filter(x => !triedB.has(x.q));
            if (bcsStep.length > 0) {
                const [rb1] = await runBatch([bcsStep[0].q], tailPages);
                if (rb1.ok) triedB.add(bcsStep[0].q);
                let bc = tryHitsMergeBack(tailChunk, rb1.hits);
                if (!bc && bcsStep[0].fb && !triedB.has(bcsStep[0].fb) && withinBudget()) {
                    const [rbFb] = await runBatch([bcsStep[0].fb], tailPages);
                    if (rbFb.ok) triedB.add(bcsStep[0].fb);
                    bc = tryHitsMergeBack(tailChunk, rbFb.hits);
                }
                if (!bc && bcsStep.length >= 2 && !triedB.has(bcsStep[1].q) && withinBudget()) {
                    const [rb2] = await runBatch([bcsStep[1].q], tailPages);
                    if (rb2.ok) triedB.add(bcsStep[1].q);
                    bc = tryHitsMergeBack(tailChunk, rb2.hits);
                }
                if (bc) {
                    tailChunk = bc;
                    backStalled = 0;
                    return true;
                }
            }
            if (withinBudget()) {
                const bAnchors = getUniqueCtxAnchors(tailChunk, true, 3);
                const bHead = tokWords(tailChunk.slice(0, 90));
                const bAltQs: string[] = [];
                if (bAnchors.length > 0 && bHead.length >= 2) {
                    const firstTwo = `${bHead[0]} ${bHead[1]}`;
                    for (const a of bAnchors) {
                        const aq = sanitizeJortFtsQuery(`"${a}" "${firstTwo}"`);
                        if (aq && !triedB.has(aq) && !bAltQs.includes(aq)) bAltQs.push(aq);
                    }
                }
                const closeQIdx = tailChunk.search(/["»]/);
                const openQIdx = tailChunk.search(/["«]/);
                const hasUnclosedClosingQuote = closeQIdx >= 0 && (openQIdx === -1 || (tailChunk[closeQIdx] === '"' && tailChunk.indexOf('"', closeQIdx + 1) === -1) || tailChunk[closeQIdx] === '»');
                if (hasUnclosedClosingQuote && bHead.length >= 2) {
                    const quoteKws = isAr ? ['عبارة'] : ['expression', 'termes', 'mention'];
                    for (const qk of quoteKws) {
                        for (const tk of bHead.slice(1, 4).filter(w => w.length >= 4)) {
                            const qq = sanitizeJortFtsQuery(`"${qk}" "${tk}"`);
                            if (qq && !triedB.has(qq) && !bAltQs.includes(qq)) bAltQs.push(qq);
                        }
                    }
                }
                const finalBAlt = bAltQs.slice(0, 4);
                if (finalBAlt.length > 0) {
                    const rbAlt = await runBatch(finalBAlt, tailPages);
                    for (let bi = 0; bi < finalBAlt.length; bi++) {
                        if (rbAlt[bi].ok) triedB.add(finalBAlt[bi]);
                    }
                    for (const rba of rbAlt) {
                        const cba = tryHitsMergeBack(tailChunk, rba.hits);
                        if (cba) {
                            tailChunk = cba;
                            backStalled = 0;
                            return true;
                        }
                    }
                }
            }
            if (withinBudget() && !stepHadNetworkError) backStalled += 1;
            return false;
        };

        // If doc already proved bottom page footer and tailChunk is on next page, walk tailChunk backward (don't probe footer!)
        if (sawPageFooter && tailChunk && tailPageMin > actualPage && backStalled < 2 && withinBudget()) {
            nextDiscoverState = undefined;
            frontStalled = Math.max(frontStalled, 1);
            await stepBackwardTailOnce();
            continue;
        }

        // Priority 2: resume saved mid-alphabet discover state without restarting at j = 0
        if (nextDiscoverState && nextDiscoverState.tailSig === doc.slice(-24) && withinBudget()) {
            if (tailChunk && backStalled < 2 && nextDiscoverState.idx === 0 && (nextDiscoverState.phase ?? 'base') === 'base' && withinBudget()) {
                await stepBackwardTailOnce();
            }
            const extR = await discoverStep(doc);
            if (extR.text && extR.text.trim().length > doc.trim().length + 2) {
                doc = extR.text;
                frontStalled = 0;
                nextDiscoverState = undefined;
                exhaustedDiscTailSig = '';
                continue;
            } else if (extR.exhausted) {
                exhaustedDiscTailSig = doc.slice(-24);
                nextDiscoverState = undefined;
                frontStalled += 1;
                continue;
            }
            break;
        }

        const fCands = buildWalkerCands(doc, false).filter(x => !triedF.has(x.q));
        const bCands = (tailChunk && backStalled < 2) ? buildWalkerCands(tailChunk, true, nextSubhdAnchor).filter(x => !triedB.has(x.q)) : [];
        if (fCands.length === 0 && bCands.length === 0) {
            if (frontStalled < 2 && exhaustedDiscTailSig !== doc.slice(-24) && withinBudget()) {
                const ext = await discoverStep(doc);
                if (ext.text && ext.text.trim().length > doc.trim().length + 2) {
                    doc = ext.text;
                    frontStalled = 0;
                    nextDiscoverState = undefined;
                    exhaustedDiscTailSig = '';
                    continue;
                } else if (ext.exhausted) {
                    exhaustedDiscTailSig = doc.slice(-24);
                    nextDiscoverState = undefined;
                    frontStalled += 1;
                    continue;
                }
            }
            if (exhaustedDiscTailSig === doc.slice(-24)) {
                frontStalled = Math.max(frontStalled, 2);
            }
            break;
        }

        const stepQs: string[] = [];
        const stepMeta: Array<{ dir: 'f' | 'b'; q: string; fb?: string }> = [];
        if (fCands.length > 0 && frontStalled < 2) {
            seenQ.add(fCands[0].q);
            stepQs.push(fCands[0].q);
            stepMeta.push({ dir: 'f', q: fCands[0].q, fb: fCands[0].fb });
        }
        if (bCands.length > 0 && backStalled < 2) {
            seenQ.add(bCands[0].q);
            stepQs.push(bCands[0].q);
            stepMeta.push({ dir: 'b', q: bCands[0].q, fb: bCands[0].fb });
        }
        if (stepQs.length === 0) break;

        let resPair: Array<{ hits: PublicHit[]; total: number; ok: boolean }> = [];
        const samePages = pages.join(',') === tailPages.join(',');
        if (stepMeta.length === 2 && !samePages) {
            const [rF, rB] = await Promise.all([runBatch([stepQs[0]], pages), runBatch([stepQs[1]], tailPages)]);
            resPair = [rF[0], rB[0]];
        } else if (stepMeta.length === 1 && stepMeta[0].dir === 'b') {
            resPair = await runBatch(stepQs, tailPages);
        } else {
            resPair = await runBatch(stepQs, pages);
        }

        const fbs: Array<{ dir: 'f' | 'b'; fb: string }> = [];
        let fOk = false;
        let bOk = false;
        for (let i = 0; i < stepMeta.length; i++) {
            const meta = stepMeta[i];
            const { hits, ok } = resPair[i];
            if (ok) {
                if (meta.dir === 'f') triedF.add(meta.q);
                else triedB.add(meta.q);
            }
            if (meta.dir === 'f') {
                detectFooterInHits(hits);
                const cand = tryHitsMergeFwd(doc, hits);
                if (cand) {
                    doc = cand;
                    fOk = true;
                    frontStalled = 0;
                    sawPageFooter = docFooterTailRx.test(doc) || docFooterStripRx.test(doc);
                    nextDiscoverState = undefined;
                } else if (meta.fb && !triedF.has(meta.fb)) {
                    fbs.push({ dir: 'f', fb: meta.fb });
                }
            } else {
                const bc = tryHitsMergeBack(tailChunk, hits);
                if (bc) {
                    tailChunk = bc;
                    bOk = true;
                    backStalled = 0;
                } else if (meta.fb && !triedB.has(meta.fb)) {
                    fbs.push({ dir: 'b', fb: meta.fb });
                }
            }
        }

        if (fbs.length > 0 && withinBudget()) {
            const fbSettled = await Promise.all(
                fbs.map(item => runBatch([item.fb], item.dir === 'b' ? tailPages : pages))
            );
            for (let i = 0; i < fbs.length; i++) {
                const item = fbs[i];
                const { hits, ok } = fbSettled[i][0];
                if (ok) {
                    if (item.dir === 'f') triedF.add(item.fb);
                    else triedB.add(item.fb);
                }
                if (item.dir === 'f' && !fOk) {
                    const cand = tryHitsMergeFwd(doc, hits);
                    if (cand) {
                        doc = cand;
                        fOk = true;
                        frontStalled = 0;
                        nextDiscoverState = undefined;
                    }
                } else if (item.dir === 'b' && !bOk && tailChunk) {
                    const subHits = hits.filter(h => tailPages.includes(h.page));
                    const bc = tryHitsMergeBack(tailChunk, subHits.length > 0 ? subHits : hits);
                    if (bc) {
                        tailChunk = bc;
                        bOk = true;
                        backStalled = 0;
                    }
                }
            }
        }

        if (!fOk && fCands.length > 0 && frontStalled < 2 && withinBudget()) {
            if (fCands.length >= 2 && !triedF.has(fCands[1].q)) {
                const r2 = await runBatch([fCands[1].q], pages);
                if (r2[0].ok) triedF.add(fCands[1].q);
                const c2 = tryHitsMergeFwd(doc, r2[0].hits);
                if (c2) {
                    doc = c2;
                    fOk = true;
                    frontStalled = 0;
                    nextDiscoverState = undefined;
                }
            }
            // Extra anchor probes for repeated clauses (e.g. `"ثلاثين"` vs `"معنوي"` at end of Bullet 4!)
            if (!fOk && withinBudget()) {
                const extraAnchors = getUniqueCtxAnchors(doc, false, 3).slice(1);
                const fTail = tokWords(doc.slice(-90));
                if (extraAnchors.length > 0 && fTail.length >= 2) {
                    const lastTwo = `${fTail[fTail.length - 2]} ${fTail[fTail.length - 1]}`;
                    const altQs = extraAnchors.map(a => sanitizeJortFtsQuery(`"${a}" "${lastTwo}"`)).filter(q => q && !triedF.has(q));
                    if (altQs.length > 0) {
                        const rAlt = await runBatch(altQs, pages);
                        for (let ai = 0; ai < altQs.length; ai++) {
                            if (rAlt[ai].ok) triedF.add(altQs[ai]);
                        }
                        for (const ra of rAlt) {
                            const cAlt = tryHitsMergeFwd(doc, ra.hits);
                            if (cAlt) {
                                doc = cAlt;
                                fOk = true;
                                frontStalled = 0;
                                nextDiscoverState = undefined;
                                break;
                            }
                        }
                    }
                }
            }
            // Generic next-article seam probe when next article is missing its leading tailChunk snippet
            if (!fOk && !tailChunk && articleNum && nextRx && withinBudget()) {
                const seamKey = `__nxseam:${doc.slice(-24)}`;
                if (!triedF.has(seamKey)) {
                    const fTailS = tokWords(doc.slice(-90));
                    const nextHead = isAr ? `الفصل ${articleNum + 1}` : `Article ${articleNum + 1}`;
                    const endsCleanS = /[\s.,:;)\n»"!؟،؛%]$/.test(doc);
                    const seamQs: string[] = [];
                    if (fTailS.length >= 1) {
                        const lastS = fTailS[fTailS.length - 1];
                        if (lastS.length >= 3) {
                            seamQs.push(sanitizeJortFtsQuery(endsCleanS ? `"${lastS}" "${nextHead}"` : `"${lastS}"* "${nextHead}"`));
                        }
                    }
                    if (fTailS.length >= 2) {
                        const prevS = fTailS[fTailS.length - 2];
                        if (prevS.length >= 4 && !STOPS.has(prevS)) {
                            seamQs.push(sanitizeJortFtsQuery(`"${prevS}" "${nextHead}"`));
                        }
                    }
                    const finSeam = seamQs.filter((q, idx, arr) => q && arr.indexOf(q) === idx && !triedF.has(q)).slice(0, 2);
                    if (finSeam.length > 0) {
                        const rSeam = await runBatch(finSeam, [actualPage, actualPage + 1], lgApi);
                        for (let si = 0; si < finSeam.length; si++) {
                            if (rSeam[si].ok) triedF.add(finSeam[si]);
                            const rawHit = rSeam[si].hits.find(h => {
                                if (!nextRx!.test(h.snip)) return false;
                                const mRaw = mergeJortForwardPro(doc, h.snip);
                                return Boolean(mRaw && nextRx!.test(mRaw.slice(10)));
                            });
                            if (rawHit) {
                                const mRaw = mergeJortForwardPro(doc, rawHit.snip)!;
                                const mnR = nextRx!.exec(mRaw.slice(10))!;
                                doc = mRaw.slice(0, 10 + mnR.index).trimEnd();
                                reachedEnd = true;
                                fOk = true;
                                tailChunk = '';
                                nextDiscoverState = undefined;
                                break;
                            }
                            const cSeam = tryHitsMergeFwd(doc, rSeam[si].hits);
                            if (cSeam) {
                                doc = cSeam;
                                fOk = true;
                                frontStalled = 0;
                                nextDiscoverState = undefined;
                                break;
                            }
                            if (!tailChunk && rSeam[si].hits.length > 0) {
                                await seedTailFromNext(rSeam[si].hits);
                            }
                        }
                        if (reachedEnd) break;
                        if (rSeam.every(r => r.ok) && !hitRateLimit && withinBudget()) triedF.add(seamKey);
                    }
                }
            }
            if (!fOk && exhaustedDiscTailSig !== doc.slice(-24) && withinBudget()) {
                const ext = await discoverStep(doc);
                if (ext.text && ext.text.trim().length > doc.trim().length + 2) {
                    doc = ext.text;
                    fOk = true;
                    frontStalled = 0;
                    nextDiscoverState = undefined;
                    exhaustedDiscTailSig = '';
                } else if (ext.exhausted) {
                    exhaustedDiscTailSig = doc.slice(-24);
                    nextDiscoverState = undefined;
                    frontStalled += 1;
                } else {
                    break;
                }
            } else if (!fOk && withinBudget() && !stepHadNetworkError) {
                frontStalled += 1;
            }
        }

        if (!bOk && bCands.length > 0 && backStalled < 2 && tailChunk && withinBudget()) {
            if (bCands.length >= 2 && !triedB.has(bCands[1].q)) {
                const rb2 = await runBatch([bCands[1].q], tailPages);
                if (rb2[0].ok) triedB.add(bCands[1].q);
                const cb2 = tryHitsMergeBack(tailChunk, rb2[0].hits);
                if (cb2) {
                    tailChunk = cb2;
                    bOk = true;
                    backStalled = 0;
                }
            }
            if (!bOk && withinBudget()) {
                const bAnchors = getUniqueCtxAnchors(tailChunk, true, 3);
                const bHead = tokWords(tailChunk.slice(0, 90));
                const bAltQs: string[] = [];
                if (bAnchors.length > 0 && bHead.length >= 2) {
                    const firstTwo = `${bHead[0]} ${bHead[1]}`;
                    for (const a of bAnchors) {
                        const aq = sanitizeJortFtsQuery(`"${a}" "${firstTwo}"`);
                        if (aq && !triedB.has(aq) && !bAltQs.includes(aq)) bAltQs.push(aq);
                    }
                }
                const closeQIdx = tailChunk.search(/["»]/);
                const openQIdx = tailChunk.search(/["«]/);
                const hasUnclosedClosingQuote = closeQIdx >= 0 && (openQIdx === -1 || (tailChunk[closeQIdx] === '"' && tailChunk.indexOf('"', closeQIdx + 1) === -1) || tailChunk[closeQIdx] === '»');
                if (hasUnclosedClosingQuote && bHead.length >= 2) {
                    const quoteKws = isAr ? ['عبارة'] : ['expression', 'termes', 'mention'];
                    for (const qk of quoteKws) {
                        for (const tk of bHead.slice(1, 4).filter(w => w.length >= 4)) {
                            const qq = sanitizeJortFtsQuery(`"${qk}" "${tk}"`);
                            if (qq && !triedB.has(qq) && !bAltQs.includes(qq)) bAltQs.push(qq);
                        }
                    }
                }
                const finalBAlt = bAltQs.slice(0, 4);
                if (finalBAlt.length > 0) {
                    const rbAlt = await runBatch(finalBAlt, tailPages);
                    for (let bi = 0; bi < finalBAlt.length; bi++) {
                        if (rbAlt[bi].ok) triedB.add(finalBAlt[bi]);
                    }
                    for (const rba of rbAlt) {
                        const cba = tryHitsMergeBack(tailChunk, rba.hits);
                        if (cba) {
                            tailChunk = cba;
                            bOk = true;
                            backStalled = 0;
                            break;
                        }
                    }
                }
            }
            if (!bOk && withinBudget() && !stepHadNetworkError) backStalled += 1;
        }

        if (frontStalled >= 2 && (!tailChunk || backStalled >= 2)) break;
    }

    if (!reachedEnd && tailChunk) {
        const mfEnd = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: !(frontStalled >= 1 && backStalled >= 2) });
        if (mfEnd) {
            doc = mfEnd;
            reachedEnd = true;
            tailChunk = '';
            nextDiscoverState = undefined;
        } else if (backStalled >= 2 && (frontStalled >= 1 || sawPageFooter) && Math.min(...tailPages) > actualPage && /[.!؟؛»]\s*$/.test(doc.trim()) && withinBudget()) {
            const dTailToks = tokWords(doc.slice(-70));
            const tHeadToks = tokWords(tailChunk.slice(0, 70));
            if (dTailToks.length >= 2 && tHeadToks.length >= 2) {
                const tHeadPair = `${tHeadToks[0]} ${tHeadToks[1]}`;
                const [rCur, rCurFoot, rNxHdr, rNxPage, rNxPlain] = await Promise.all([
                    runBatch([`"${dTailToks[dTailToks.length - 2]} ${dTailToks[dTailToks.length - 1]}"`], [actualPage]),
                    runBatch([`"${dTailToks[dTailToks.length - 2]} ${dTailToks[dTailToks.length - 1]}" "صفحة"`], [actualPage]),
                    runBatch([`"الرائد الرسمي" "${tHeadPair}"`], tailPages),
                    runBatch([`"صفحة" "${tHeadPair}"`], tailPages),
                    runBatch([`"${tHeadPair}"`], tailPages),
                ]);
                const footerRx = /(?:عدد\s+\d+|صفحة\s+\d+|الرائد\s+الرسمي|Page\s+\d+|Journal\s+[Oo]fficiel)/;
                const allCurHits = [...rCur[0].hits, ...rCurFoot[0].hits];
                const curAtPageEnd =
                    allCurHits.some(h => {
                        const ld = Math.max(h.snip.lastIndexOf('.'), h.snip.lastIndexOf('؛'));
                        return ld >= 0 && footerRx.test(h.snip.slice(ld + 1));
                    }) &&
                    !allCurHits.some(h => {
                        const ld = Math.max(h.snip.lastIndexOf('.'), h.snip.lastIndexOf('؛'));
                        if (ld < 0) return false;
                        const afterDot = h.snip.slice(ld + 1).trim();
                        return afterDot.length >= 6 && !footerRx.test(afterDot) && !/^(?:عدد|صفح|الرا|Page|N°|Journal)/.test(afterDot);
                    });
                const nHeadPair = normalizeJortAlign(tHeadPair).norm.trim();
                const hasProseBeforeTailHead = rNxPlain[0].hits.some(h => {
                    const nSn = normalizeJortAlign(h.snip).norm;
                    const pi = nSn.indexOf(nHeadPair);
                    if (pi < 5) return false;
                    const pre = h.snip.slice(0, Math.min(h.snip.length, pi)).trim();
                    return pre.length >= 5 && !footerRx.test(pre);
                });
                const allNxHdrHits = [...rNxHdr[0].hits, ...rNxPage[0].hits];
                const nxAtPageStart = !hasProseBeforeTailHead && allNxHdrHits.some(h => footerRx.test(h.snip));
                if (curAtPageEnd && nxAtPageStart) {
                    doc = `${doc.trimEnd()}\n\n${tailChunk.trimStart()}`;
                    reachedEnd = true;
                    tailChunk = '';
                    nextDiscoverState = undefined;
                }
            }
        }
    }

    totalCalls += stepCalls;
    const baseMeta = c || params.init!;
    const resolvedLabel = articleNum
        ? (isAr ? `الفصل ${articleNum}` : `Article ${articleNum}`)
        : baseMeta.articleLabel;

    return {
        year,
        issue,
        page,
        actualPage,
        tailPages,
        language,
        articleNum,
        articleLabel: resolvedLabel,
        issueLabel: baseMeta.issueLabel,
        date: baseMeta.date,
        officialUrl: baseMeta.officialUrl,
        heading: heading || undefined,
        doc: repairJortOcrString(doc).trim(),
        tailChunk: repairJortOcrString(tailChunk).trim(),
        nextSubhdAnchor: nextSubhdAnchor || undefined,
        reachedEnd,
        frontStalled,
        backStalled,
        triedF: Array.from(triedF).slice(-400),
        triedB: Array.from(triedB).slice(-200),
        seenQ: Array.from(seenQ).slice(-350),
        totalCalls,
        discoverState: nextDiscoverState,
        exhaustedDiscTailSig: exhaustedDiscTailSig || undefined,
        rateLimited: hitRateLimit || (totalStepFailed > 0 && totalStepOk === 0) || undefined,
        pendingSibling: (!reachedEnd && deferredSiblingCheck) ? deferredSiblingCheck : undefined,
    };
}

export function formatJortCursorForDisplay(cursor: JortReconstructionCursor): {
    heading: string;
    opening: string;
    clauses: string[];
    coverage: 'complete' | 'partial';
    textLang: 'ar' | 'fr';
} {
    const cleanTextBlock = (raw: string): string => repairJortOcrString(raw)
        .replace(/^#{1,6}\s*/gm, '')
        .replace(/(^|\n)\s*\*\s+(?!\*)/g, '$1\n\n• ')
        .replace(/\*+/g, '')
        .replace(/\n+\s*#{2,6}\s+[^\n]*$/g, '')
        .replace(/\n+\s*(?:عدد\s+\d+|صفحة\s+\d+\s*(?:\||$))(?:\s*\n+\s*(?:ال|الرائد[^\n]*))?\s*$/gu, '')
        .replace(/(^|[\n.:؛])\s*\(([1-9])\)\s+/g, '$1\n\n($2) ')
        .replace(/\s*[•]\s*/g, '\n\n• ')
        .replace(/\n\s*-\s+/g, '\n\n• ')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const heading = cleanTextBlock(cursor.heading || '');
    const opening = cleanTextBlock(cursor.doc || '');
    const clauses: string[] = [];

    if (!cursor.reachedEnd && cursor.tailChunk && cursor.tailChunk.trim().length >= 16) {
        let cleanTail = cleanTextBlock(cursor.tailChunk);
        const firstSp = cleanTail.indexOf(' ');
        if (firstSp > 0 && firstSp < 12 && !/^(?:[-•*]|\(\d+\)|وتكلف|وتحمل|ويجري|على|في|من|الفصل|Article)/.test(cleanTail)) {
            cleanTail = cleanTail.slice(firstSp + 1).trim();
        }
        const nOpen = normalizeJortAlign(opening).norm;
        const nTail = normalizeJortAlign(cleanTail).norm;
        const core = nTail.length > 26 ? nTail.slice(4, 24) : nTail;
        if (cleanTail.length >= 16 && (!core || !nOpen.includes(core))) {
            clauses.push(cleanTail);
        }
    }

    const combined = `${heading} ${opening} ${clauses.join(' ')}`;
    const textLang: 'ar' | 'fr' = /[\u0600-\u06FF]/.test(combined) ? 'ar' : cursor.language;
    return {
        heading,
        opening,
        clauses,
        coverage: cursor.reachedEnd ? 'complete' : 'partial',
        textLang,
    };
}

export function buildJortResultFromCursorClient(cursor: JortReconstructionCursor): {
    articleLabel: string;
    issueLabel: string;
    date: string;
    language: 'ar' | 'fr';
    arabicHeading?: string;
    arabicText: string;
    additionalClauses?: string[];
    frenchSummary: string;
    frenchTranslation: string;
    coverage: 'complete' | 'partial';
    sourceMode: 'public-search-reconstructed';
    officialUrl?: string;
    continuationCursor?: JortReconstructionCursor;
    lastCursor?: JortReconstructionCursor;
} {
    const formatted = formatJortCursorForDisplay(cursor);
    const canContinue =
        !cursor.reachedEnd &&
        !(cursor.frontStalled >= 2 && (!cursor.tailChunk || cursor.backStalled >= 2));
    return {
        articleLabel: cursor.articleNum
            ? (formatted.textLang === 'ar' ? `الفصل ${cursor.articleNum}` : `Article ${cursor.articleNum}`)
            : cursor.articleLabel,
        issueLabel: cursor.issueLabel,
        date: cursor.date,
        language: formatted.textLang,
        arabicHeading: formatted.heading || cursor.heading,
        arabicText: formatted.opening || 'Contenu indisponible pour cet article.',
        additionalClauses: formatted.clauses.length > 0 ? formatted.clauses : undefined,
        frenchSummary: '',
        frenchTranslation: '',
        coverage: formatted.coverage,
        sourceMode: 'public-search-reconstructed',
        officialUrl: cursor.officialUrl,
        continuationCursor: canContinue ? cursor : undefined,
        lastCursor: !cursor.reachedEnd ? cursor : undefined,
    };
}
