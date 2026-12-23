import type { JortReconstructionCursor } from '@/types/compliance';

const JORT_RECON_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    Origin: 'https://jort.tn',
    Referer: 'https://jort.tn/',
    Accept: 'application/json',
};

const AR_C1 = ['ا', 'م', 'ت', 'ع', 'ب', 'ف', 'و', 'ي', 'ل', 'أ', 'إ', 'ج', 'ق', 'س', 'ك', 'ن', 'ح', 'ص', 'د', 'ر', 'ش', 'ه', 'ض', 'خ', 'ط', 'ذ', 'غ', 'ز', 'ث', 'ظ'];
const AR_C_NEXT = ['ا', 'ل', 'م', 'ن', 'ت', 'ر', 'ي', 'و', 'ع', 'ب', 'ق', 'د', 'س', 'ف', 'ح', 'ج', 'ك', 'ص', 'ه', 'ض', 'أ', 'إ', 'ش', 'ط', 'ذ', 'غ', 'خ', 'ز', 'ث', 'ظ', 'ؤ', 'ئ'];
const AR_AFTER_AL = ['م', 'ت', 'ع', 'ق', 'ف', 'ص', 'ب', 'س', 'ن', 'ا', 'ج', 'ح', 'د', 'و', 'ك', 'ر', 'ل', 'ي', 'ش', 'ذ', 'ض', 'خ', 'غ', 'ط', 'ه', 'ز', 'ث', 'ظ'];
const AR_AFTER_B = ['م', 'ا', 'ق', 'ع', 'ت', 'ل', 'ن', 'س', 'ح', 'ر', 'ص', 'و', 'ي', 'ش', 'ج', 'ف', 'ك', 'د', 'ض', 'أ', 'إ', 'ط', 'غ', 'خ', 'ز', 'ث', 'ظ'];
const AR_AFTER_W = ['ا', 'ي', 'ت', 'م', 'ع', 'ل', 'ك', 'ق', 'ن', 'ص', 'ح', 'ب', 'س', 'ف', 'ر', 'ج', 'د', 'ض', 'أ', 'إ', 'ه', 'ش', 'ط', 'خ', 'غ', 'ز', 'ذ', 'ث', 'ظ'];
const AR_AFTER_T = ['ا', 'ح', 'م', 'ع', 'ج', 'خ', 'س', 'ف', 'ق', 'ك', 'ن', 'و', 'ي', 'ص', 'ض', 'ر', 'ب', 'ل', 'د', 'ش', 'ط', 'ذ', 'غ', 'ز', 'ث', 'ظ'];
const FR_CHARS = ['d', 'l', 'e', 'a', 'p', 'c', 's', 'r', 'o', 'i', 'm', 'n', 't', 'u', 'f', 'v', 'b', 'q', 'g', 'j', 'h', 'é', 'à', 'ê', 'è', 'x', 'y', 'z'];

const WEAK_TWO = new Set([
    'على', 'في', 'من', 'الى', 'عن', 'مع', 'او', 'ان', 'كل', 'عند', 'بعد', 'قبل', 'هذا', 'هذه',
    'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'par', 'pour', 'sur', 'dans',
]);
const STOPS = new Set([
    'من', 'في', 'على', 'عن', 'الى', 'إلى', 'ما', 'او', 'أو', 'ان', 'أن',
    'de', 'du', 'des', 'la', 'le', 'les', 'et', 'en', 'au', 'aux', 'à', 'par', 'pour', 'sur', 'dans', 'qui', 'que', 'un', 'une',
]);
const BOILERPLATE = new Set([
    'المالية', 'لسنة', 'تنقيحه', 'واتمامه', 'إتمامه', 'بالنصوص', 'اللاحقة', 'المؤرخ', 'المتعلق', 'بقانون', 'ديسمبر', 'يناير', 'جانفي', 'فيفري', 'مارس',
]);

const PUNCT_ALIGN = new Set([...'-\u2013\u2014.,:;()«»"\'/*#٭•،؛']);

function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function toWesternNum(input: string): string {
    return input.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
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
        // Preserve trailing '*' on both word* and "phrase c"*, removing only leading/standalone '*'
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

function contradictsLeftCtx(baseBeforeNorm: string, snipBeforeNorm: string): boolean {
    const b = baseBeforeNorm.trim();
    const s = snipBeforeNorm.trim();
    if (s.length < 2 || b.length < 2) return false;
    const k = Math.min(b.length, s.length, 28);
    const bEnd = b.slice(-k).split(/\s+/).filter(Boolean);
    const sEnd = s.slice(-k).split(/\s+/).filter(Boolean);
    if (bEnd.length && sEnd.length && bEnd[bEnd.length - 1].length >= 2 && sEnd[sEnd.length - 1].length >= 2) {
        const bw = bEnd[bEnd.length - 1];
        const sw = sEnd[sEnd.length - 1];
        if (!bw.endsWith(sw) && !sw.endsWith(bw)) return true;
    }
    if (bEnd.length >= 2 && sEnd.length >= 2 && bEnd[bEnd.length - 2].length >= 2 && sEnd[sEnd.length - 2].length >= 2) {
        const bw2 = bEnd[bEnd.length - 2];
        const sw2 = sEnd[sEnd.length - 2];
        if (!bw2.endsWith(sw2) && !sw2.endsWith(bw2)) return true;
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

function repeatsEarlierContinuation(base: string, sub: string, nAdd: string): boolean {
    if (sub.length < 10 || nAdd.length < 4) return false;
    const nBase = normalizeJortAlign(base).norm;
    const cutoff = nBase.length - sub.length - 6;
    if (cutoff < 15) return false;
    let pos = nBase.indexOf(sub);
    while (pos !== -1 && pos < cutoff) {
        const afterEarlier = nBase.slice(pos + sub.length).trimStart();
        const cmpLen = Math.min(nAdd.length, afterEarlier.length, 18);
        if (cmpLen >= 5 && afterEarlier.slice(0, cmpLen) === nAdd.slice(0, cmpLen)) {
            return true;
        }
        pos = nBase.indexOf(sub, pos + 4);
    }
    return false;
}

export function mergeJortForwardPro(
    doc: string,
    snip: string,
    options: { minChars?: number; minWords?: number; requireLeftVerify?: boolean } = {}
): string | null {
    const { minChars = 9, minWords = 2, requireLeftVerify = false } = options;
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
        if (requireLeftVerify && subNorm.length < 42 && snipOvStart < 12) {
            return null;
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
        if (add.startsWith(')') && b.trimEnd().endsWith(')')) {
            add = add.slice(1);
        }
        if (b.trimEnd().endsWith('.') && /^\s*\.(?!\.)/.test(add)) {
            add = add.replace(/^\s*\./, '');
        }
        if (b.trimEnd().endsWith('-') && /^\s*:/.test(add)) {
            b = b.trimEnd().slice(0, -1).trimEnd();
            add = ':' + add.replace(/^\s*:/, '');
        }
        if (add.trim().length < 1) return null;
        const nTailCheck = normalizeJortAlign(b.slice(-260)).norm.trimEnd();
        const nAdd = normalizeJortAlign(add).norm.trim();
        if (nAdd.length >= 10 && nTailCheck.includes(nAdd)) return null;
        if (repeatsEarlierContinuation(b, subNorm, nAdd)) return null;
        const needSp = Boolean(b && !/\s$/.test(b) && rawCut > 0 && /\s/.test(snipText[rawCut - 1]) && !/^\s/.test(add));
        return b + (needSp ? ' ' : '') + add;
    };

    for (const off of offsets) {
        const rem = nSnip.slice(off);
        const maxK = Math.min(nTail.length, rem.length);
        for (let k = maxK; k >= 9; k--) {
            const sub = rem.slice(0, k);
            const wc = sub.trim().split(/\s+/).filter(Boolean).length;
            if (nTail.endsWith(sub) && isSafeOverlap(sub, wc, minChars, minWords)) {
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

    // Pass 2: complete cut trailing token (`partialTok`), including left-truncated multi-token bridges
    const lastSpTail = nTail.lastIndexOf(' ');
    if (minWords <= 2 && lastSpTail > 10 && !/\s$/.test(doc)) {
        const nTailPrev = nTail.slice(0, lastSpTail);
        const partialTok = nTail.slice(lastSpTail + 1);
        const rawPartialStartInTail = lastSpTail + 1 < smTail.length ? smTail[lastSpTail + 1] : tailWin.length;
        const rawDocWithoutPartial = doc.slice(0, doc.length - tailWin.length + rawPartialStartInTail);
        if (partialTok.length >= 1 && partialTok.length <= 12) {
            for (const off of offsets) {
                const rem = nSnip.slice(off);
                const minSubK = off === lead && partialTok.length >= 4 ? 4 : 8;
                const maxK = Math.min(nTailPrev.length, rem.length);
                for (let k = maxK; k >= minSubK; k--) {
                    const sub = rem.slice(0, k);
                    const wc = sub.trim().split(/\s+/).filter(Boolean).length;
                    const okOv =
                        isSafeOverlap(sub, wc, minChars, minWords) ||
                        (off === lead && sub.includes(' ') && partialTok.length >= 4 && sub.length + 1 + partialTok.length >= 11);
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
                                    if (repeatsEarlierContinuation(doc, sub, normalizeJortAlign(rest).norm.trim())) continue;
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

export function mergeJortBackwardPro(doc: string, snip: string): string | null {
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
            if (snipSub.endsWith(pref) && isSafeOverlap(pref, wc)) {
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
            for (let k = maxK; k >= 8; k--) {
                const pref = nHeadRest.slice(0, k);
                const wc = pref.trim().split(/\s+/).filter(Boolean).length;
                const ovRestStart = endPos - k;
                const okSafe = isSafeOverlap(pref, wc) || (wc >= 2 && pref.length >= 8 && headPartial.length + 1 + pref.length >= 11);
                if (ovRestStart > 1 && snipSub.endsWith(pref) && okSafe && nSnip[ovRestStart - 1] === ' ') {
                    if (contradictsRightCtx(nHeadRest.slice(k), nSnip.slice(endPos))) continue;
                    const wSp = nSnip.lastIndexOf(' ', ovRestStart - 2);
                    const wStartIdx = wSp === -1 ? 0 : wSp + 1;
                    const fullW = nSnip.slice(wStartIdx, ovRestStart - 1);
                    if (
                        fullW.endsWith(headPartial) &&
                        fullW.length > headPartial.length &&
                        (wStartIdx > 2 || (fullW.length >= 4 && wc >= 2 && pref.length >= 9))
                    ) {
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

function getUniqueCtxAnchor(doc: string, isBack: boolean): string {
    const nDoc = normalizeJortAlign(doc).norm;
    const tailN = isBack ? nDoc.slice(0, 32) : nDoc.slice(-32);
    const isRepeated = !isBack && nDoc.length > 60 && nDoc.slice(0, -25).includes(tailN.slice(-18));
    const src = isBack ? doc.slice(Math.min(doc.length, 25), 280) : doc.slice(-260);
    const words = tokWords(src);
    const cands = isBack ? words.slice(3) : words.slice(0, Math.max(0, words.length - 3)).reverse();
    let fallbackW = '';
    for (const w of cands) {
        if ((w.length >= 4 || /^\d+$/.test(w)) && !STOPS.has(w) && !BOILERPLATE.has(w)) {
            const nw = normalizeJortAlign(w).norm.trim();
            if (nw.length < 3) continue;
            const occ = nDoc.split(nw).length - 1;
            if (isRepeated && occ > 1) continue;
            if (!isRepeated || nDoc.indexOf(nw) >= nDoc.length - 220) {
                if (!/[يأإ]/.test(w)) return w;
                if (!fallbackW) fallbackW = w;
            }
        }
    }
    return fallbackW;
}

function buildWalkerCands(
    doc: string,
    isBack: boolean,
    nextSubhdAnchor?: string
): Array<{ q: string; fb?: string }> {
    const seg = isBack ? doc.slice(0, 95) : doc.slice(-95);
    const hasOpenNum = !isBack && /\(\d{1,3}$/.test(seg.trimEnd());
    const segClean = hasOpenNum ? `${seg.trimEnd().replace(/\s*\(\d{1,3}$/, '')} ` : seg;
    const endsClean = /[\s.,:;)\n»"!؟،؛%]$/.test(segClean);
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
        if (nextSubhdAnchor && doc.length < 180 && firstSpan.length >= 2) {
            push(`"${nextSubhdAnchor}" "${firstSpan[firstSpan.length - 2]} ${firstSpan[firstSpan.length - 1]}"`);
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
        if (firstSpan.length === 1 && spans.length >= 2 && spans[1].length >= 1) {
            push(`"${firstSpan[0]}" "${spans[1][0]}"`);
        }
        if (tf.length >= 2 && tf[0].length >= 3 && !/[().:،؛«»"]/.test(seg.slice(0, 25))) {
            push(`"${tf[0]} ${tf[1]}"`);
        }
    } else {
        if (!endsClean && tf.length >= 2) {
            const partial = tf[tf.length - 1];
            const tailRaw = segClean.split(/[\n().:،؛«»\[\]–—/"']+/).pop() || '';
            const spToks = tokWords(tailRaw);
            const prev = spToks.length >= 2 ? spToks.slice(0, -1) : tf.slice(0, -1);
            if (partial.length >= 2 && !/^\d+$/.test(partial) && prev.length >= 1 && !/[().:،؛"]/.test(segClean.slice(-Math.min(segClean.length, 18)))) {
                const pw = prev[prev.length - 1];
                if (pw.length >= 3) {
                    const pStr = `"${pw}" ${partial}*`;
                    const pAnch = anchW && anchW !== pw ? `"${anchW}" "${pw}" ${partial}*` : undefined;
                    if ((BOILERPLATE.has(pw) || STOPS.has(pw)) && pAnch) {
                        push(pAnch, pStr);
                    } else {
                        push(pStr, pAnch);
                    }
                }
                if (prev.length >= 2 && partial.length >= 2) {
                    push(`"${prev[prev.length - 2]} ${pw}" ${partial}*`);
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
    apiKey?: string
): Promise<{ hits: PublicHit[]; total: number }> {
    const qc = sanitizeJortFtsQuery(query);
    if (!qc) return { hits: [], total: 0 };
    const qs = new URLSearchParams({
        q: qc,
        collection: 'journal-officiel',
        year: String(year),
        sort: 'newest',
        limit: '100',
    });
    if (langFilter) qs.set('lang', langFilter);
    const url = `https://api.jort.tn/search?${qs.toString()}`;
    const headers: Record<string, string> = { ...JORT_RECON_HEADERS };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    for (let att = 0; att < 3; att++) {
        try {
            const res = await fetch(url, {
                headers,
                cache: 'no-store',
                signal: AbortSignal.timeout(6500),
            });
            if (res.status === 429 || res.status >= 500) {
                await sleep(750 * (att + 1));
                continue;
            }
            if (!res.ok) return { hits: [], total: 0 };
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
            return { hits: out, total: Number(data?.total || rawResults.length || 0) };
        } catch {
            if (att < 2) await sleep(500 * (att + 1));
        }
    }
    return { hits: [], total: 0 };
}

function escapeRegExp(s: string): string {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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
    const stepMaxCalls = params.maxCalls ?? 32;
    const timeBudgetMs = params.timeBudgetMs ?? 6500;
    let stepCalls = 0;

    const withinBudget = () => stepCalls < stepMaxCalls && (Date.now() - startedAt) < timeBudgetMs;

    const c = params.cursor;
    const year = c ? c.year : params.init!.year;
    const issue = (c ? c.issue : params.init!.issue).padStart(3, '0');
    const page = c ? c.page : params.init!.page;
    const language = c ? c.language : params.init!.language;
    const isAr = language === 'ar';
    const lgApi: 'fr' | undefined = isAr ? undefined : 'fr';
    const articleNum = c ? c.articleNum : params.init!.articleNum;
    const headKw = isAr ? 'الفصل' : 'Article';
    const numPat = articleNum === 1 ? '(?:1|1er|premier|الأول|الاول)' : String(articleNum ?? 0);
    const hrx = articleNum
        ? new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?(?:${headKw}|Art\\.?)\\s*${numPat}\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i')
        : null;
    const nextRx = articleNum
        ? new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?(?:${headKw}|Art\\.?)\\s*${articleNum + 1}\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i')
        : null;
    const otherRx = articleNum
        ? new RegExp(`(?:^|\\n)\\s*(?:[#*_]+\\s*)?(?:${headKw}|Art\\.?)\\s*(?!${articleNum}\\b)\\d+\\s*(?:\\*{0,2}\\s*[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i')
        : null;
    let nextDiscoverState: { tailSig: string; prefix: string } | undefined = c?.discoverState;

    const memCache = new Map<string, { hits: PublicHit[]; total: number }>();
    const runBatch = async (queries: string[], pgs: number[], lg: 'fr' | undefined = lgApi) => {
        const uncached: Array<{ qc: string; ck: string }> = [];
        const queued = new Set<string>();
        for (const q of queries) {
            const qc = sanitizeJortFtsQuery(q);
            const ck = `${qc}||${lg || 'any'}||${pgs.join(',')}`;
            if (qc && !memCache.has(ck) && !queued.has(ck) && withinBudget() && (stepCalls + uncached.length) < stepMaxCalls) {
                queued.add(ck);
                uncached.push({ qc, ck });
            }
        }
        for (let i = 0; i < uncached.length && withinBudget(); i += 4) {
            const slice = uncached.slice(i, i + 4);
            stepCalls += slice.length;
            const settled = await Promise.all(
                slice.map(async item => ({
                    ck: item.ck,
                    res: await searchPublicJortHits(item.qc, year, issue, pgs, lg, isAr, params.apiKey),
                }))
            );
            for (const s of settled) memCache.set(s.ck, s.res);
            if (i + 4 < uncached.length) await sleep(65);
        }
        return queries.map(q => {
            const qc = sanitizeJortFtsQuery(q);
            const ck = `${qc}||${lg || 'any'}||${pgs.join(',')}`;
            return memCache.get(ck) || { hits: [], total: 0 };
        });
    };

    const tryHitsMergeFwd = (buf: string, hits: PublicHit[]): string | null => {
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
                const cand = mergeJortForwardPro(buf, snC);
                if (cand && cand.trim().length > buf.trim().length + 2) {
                    if (!best || cand.trim().length > best.trim().length) best = cand;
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
                snC = snC.replace(/(?:^|\n|\s)\s*(?:#{2,6}(?:\.|\s+[^\n]+)|\d+\s*[-–.]\s+[^\n]+)\s*$/g, '').trim();
                if (snC.length < 6) continue;
                const mc = mergeJortBackwardPro(buf, snC);
                if (mc && mc.trim().length > buf.trim().length + 2) {
                    if (otherRx && otherRx.test(mc.slice(0, mc.length - buf.length + 12))) continue;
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
    const triedF = new Set<string>(c ? c.triedF : []);
    const triedB = new Set<string>(c ? c.triedB : []);
    const seenQ = new Set<string>(c ? c.seenQ : []);
    let totalCalls = c ? c.totalCalls : 0;

    if (!c) {
        const cleanSeeds = (params.init?.seedSnippets || []).map(s => cleanSnippetHtml(s)).filter(Boolean);
        if (articleNum && hrx) {
            const headQ = isAr ? `"الفصل ${articleNum}"` : (articleNum === 1 ? '"Article premier"' : `"Article ${articleNum}"`);
            const nextQ = isAr ? `"الفصل ${articleNum + 1}"` : `"Article ${articleNum + 1}"`;
            const [rHd, rNx] = await Promise.all([
                runBatch([headQ], [Math.max(1, page - 1), page], lgApi),
                runBatch([nextQ], [page, page + 1], lgApi),
            ]);
            let startHit = rHd[0].hits.find(h => hrx.test(h.snip));
            if (!startHit && withinBudget()) {
                const strictQ = isAr ? `"الفصل ${articleNum} -"` : `"Article ${articleNum} -"`;
                const rStrict = await runBatch([strictQ], [Math.max(1, page - 1), page], lgApi);
                startHit = rStrict[0].hits.find(h => hrx.test(h.snip)) || rStrict[0].hits[0];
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
            }
            // Seed backward tail before Article N+1 (preferring same page as N+1)
            for (const hNx of rNx[0].hits) {
                if (!nextRx) break;
                const mn = nextRx.exec(hNx.snip);
                if (!mn) continue;
                const rawPre = hNx.snip.slice(0, mn.index).trim();
                const hdRx = /(?:^|\n|\s)\s*(?:(?:#{2,6}\s+|\d+\s*[-–]\s+|(?:إرساء|دعم|تحديث|تعديل|أحكام|تشغيل)\s+)[^\n.؛]{4,90})$/;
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
                    for (let bs = 0; bs < 2 && withinBudget(); bs++) {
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
                                const mbs = mergeJortBackwardPro(seedHd, hsnC);
                                if (mbs && mbs.length > seedHd.length + 2) {
                                    mergedSeed = mbs;
                                    break;
                                }
                            }
                            if (mergedSeed) break;
                        }
                        if (mergedSeed) seedHd = mergedSeed;
                        else break;
                    }
                    const mSplitHd = /(?:\n|\s)\s*(?:#{2,6}\s+|\d+\s*[-–]\s+|(?:إرساء|دعم|تحديث|تعديل|أحكام|تشغيل)\s+)/.exec(seedHd);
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
        }
        if (!doc && cleanSeeds.length > 0) {
            doc = cleanSeeds[0];
            for (const s of cleanSeeds.slice(1)) {
                const mf = mergeJortForwardPro(doc, s);
                if (mf && mf.length > doc.length + 2) doc = mf;
            }
        }
        if (!doc) return null;
        if (tailPages.length === 0) tailPages = [actualPage, actualPage + 1];
    }

    const pages = [actualPage, actualPage + 1];

    const discoverStep = async (text: string): Promise<string | null> => {
        const seg = text.slice(-95);
        const nDocFull = normalizeJortAlign(text).norm;
        const tailRep = nDocFull.slice(-15);
        const isRepeatedZone = nDocFull.length > 60 && tailRep.trim().includes(' ') && nDocFull.slice(0, -22).includes(tailRep);
        const ctxW = getUniqueCtxAnchor(text, false);
        let ctxReq = ctxW && isRepeatedZone ? `"${ctxW}" ` : '';

        const mOpenN = /\((\d{1,3})$/.exec(seg.trimEnd());
        if (mOpenN && withinBudget()) {
            const numPfx = mOpenN[1];
            const baseToks = tokWords(seg.trimEnd().replace(/\s*\(\d{1,3}$/, ''));
            if (baseToks.length > 0) {
                const prevW = baseToks[baseToks.length - 1];
                const candNums = Array.from({ length: 10 }, (_, d) => `${ctxReq}"${prevW} (${numPfx}${d})"`).concat([`${ctxReq}"${prevW} (${numPfx})"`]);
                const resN = (await runBatch(candNums.slice(0, 6), pages)).concat(await runBatch(candNums.slice(6), pages));
                let foundNum: string | null = null;
                resN.forEach((rn, idx) => {
                    if (!foundNum && rn.hits.length > 0) foundNum = idx < 10 ? `${numPfx}${idx}` : numPfx;
                });
                if (foundNum && withinBudget()) {
                    const units = isAr
                        ? ['شهر', 'شهرا', 'دينار', 'دينارا', 'دنانير', 'يوم', 'يوما', 'سنة', 'سنوات', 'أشهر', 'بالمائة', 'من']
                        : ['jours', 'mois', 'ans', 'dinars', 'pour', 'de'];
                    const uqs = units.map(u => `${ctxReq}"(${foundNum}) ${u}"`);
                    for (let j = 0; j < uqs.length && withinBudget(); j += 6) {
                        const ru = await runBatch(uqs.slice(j, j + 6), pages);
                        for (const r of ru) {
                            const cm = tryHitsMergeFwd(text, r.hits);
                            if (cm) return cm;
                        }
                    }
                }
            }
        }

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
                const rNum = await runBatch(numCands.slice(0, 8).map(nc => `${ctxReq}"${pw} ${nc}"`), pages);
                for (let i = 0; i < rNum.length; i++) {
                    if (rNum[i].hits.length > 0) {
                        const cm = tryHitsMergeFwd(text, rNum[i].hits);
                        if (cm) return cm;
                        const rNum2 = await runBatch([`${ctxReq}"${pw} ${numCands[i]}"`, `"${pw} ${numCands[i]}"`], pages);
                        for (const r2 of rNum2) {
                            const cm2 = tryHitsMergeFwd(text, r2.hits);
                            if (cm2) return cm2;
                        }
                    }
                }
            }
        }

        const tf = tokWords(segTok);
        if (tf.length < 2) return null;
        let partial = endsClean ? '' : tf[tf.length - 1];
        if (STOPS.has(partial)) partial = '';
        if (partial.length >= 4 && withinBudget()) {
            const quickSh = await runBatch([`"${partial}"*`, `${ctxReq}"${partial}"*`], pages);
            for (const qh of quickSh) {
                const cmQ = tryHitsMergeFwd(text, qh.hits);
                if (cmQ) return cmQ;
            }
        }
        let words: string[];
        if (partial.length >= 2 && withinBudget()) {
            const wPrev = tf[tf.length - 2];
            const compRes = await runBatch([`${ctxReq}"${wPrev}" ${partial}*`], pages);
            const cm0 = tryHitsMergeFwd(text, compRes[0].hits);
            if (cm0) return cm0;
            const allSufs = isAr
                ? ['', 'ن', 'ة', 'ه', 'ا', 'ت', 'ين', 'ية', 'ان', 'ون', 'ي', 'ك', 'م', 'هم', 'ها']
                : ['', 't', 's', 'ts', 'e', 'es', 'er', 'é', 'ée', 'ées', 'és', 'ent', 'ment', 'tion'];
            const sufs = stepMaxCalls <= 32 ? allSufs.slice(0, 8) : allSufs;
            const compQs = sufs.map(sf => `${ctxReq}"${wPrev} ${partial}${sf}"`);
            const matchedWords: string[] = [];
            for (let j = 0; j < compQs.length && withinBudget(); j += 4) {
                const rbS = await runBatch(compQs.slice(j, j + 4), pages);
                for (let idxS = 0; idxS < rbS.length; idxS++) {
                    if (rbS[idxS].hits.length > 0) {
                        const cmS = tryHitsMergeFwd(text, rbS[idxS].hits);
                        if (cmS) return cmS;
                        matchedWords.push(partial + sufs[j + idxS]);
                    }
                }
                if (matchedWords.length > 0) break;
            }
            const nonEmpty = matchedWords.filter(w => w.length > partial.length);
            if (nonEmpty.length > 0) {
                words = [...tf.slice(0, -1), nonEmpty[0]];
                partial = '';
            } else if (matchedWords.length > 0) {
                words = tf;
                partial = '';
            } else {
                words = tf.slice(0, -1);
            }
        } else if (partial.length === 1) {
            words = tf.slice(0, -1);
        } else {
            words = tf;
        }

        if (words.length < 2 || !withinBudget()) return null;
        let w1 = words[words.length - 2];
        let w2 = words[words.length - 1];
        let phrase = '';
        const mClosedN = /(\S+)\s+\((\d{1,3})\)\s*$/.exec(seg.trimEnd());
        if (mClosedN && withinBudget()) {
            const numV = mClosedN[2];
            const units = isAr
                ? ['شهرا', 'شهر', 'أشهر', 'دينارا', 'دينار', 'دنانير', 'يوما', 'يوم', 'سنوات', 'بالمائة', 'إضافية']
                : ['mois', 'jours', 'ans', 'dinars', 'pour', 'de'];
            const uqs = units.map(u => `${ctxReq}"(${numV}) ${u}"`);
            for (let j = 0; j < uqs.length && withinBudget(); j += 6) {
                const ru = await runBatch(uqs.slice(j, j + 6), pages);
                for (const r of ru) {
                    const cm = tryHitsMergeFwd(text, r.hits);
                    if (cm) return cm;
                }
            }
            phrase = `${mClosedN[1]} (${numV})`;
        } else {
            const wrapRx = new RegExp(`\\(${escapeRegExp(w1)}\\)\\s+${escapeRegExp(w2)}`);
            phrase = wrapRx.test(seg) ? `(${w1}) ${w2}` : `${w1} ${w2}`;
        }

        if (ctxReq && withinBudget()) {
            const sanity = await runBatch([`${ctxReq}"${phrase}"`], pages);
            if (sanity[0].hits.length === 0) ctxReq = '';
        }

        if (!partial && new Set(['لسنة', 'سنة', 'عدد', 'في', 'بنسبة', 'نسبة']).has(w2) && withinBudget()) {
            const yCands = (w2 === 'لسنة' || w2 === 'سنة')
                ? ['2026', '2025', '2024', '2023', '2022', '2021', '2020', '2001', '2000']
                : ['1', '2', '3', '4', '5', '6', '7', '8', '9'];
            const ry = await runBatch(yCands.map(yc => `${ctxReq}"${phrase} ${yc}"*`), pages);
            for (let i = 0; i < ry.length; i++) {
                if (ry[i].hits.length > 0) {
                    const cm = tryHitsMergeFwd(text, ry[i].hits);
                    if (cm) return cm;
                    const ry2 = await runBatch([`${ctxReq}"${w2} ${yCands[i]}"`, `"${w2} ${yCands[i]}"`], pages);
                    for (const r2 of ry2) {
                        const cm2 = tryHitsMergeFwd(text, r2.hits);
                        if (cm2) return cm2;
                    }
                    w1 = w2;
                    w2 = yCands[i];
                    phrase = `${w1} ${w2}`;
                    break;
                }
            }
        }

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

        const findCh = async (pfx: string, alphabet: string[], useCtx = true): Promise<{ ch?: string; merged?: string }> => {
            const reqPfx = useCtx ? ctxReq : '';
            const cqs = alphabet.map(ch => `${reqPfx}"${phrase} ${pfx}${ch}"*`);
            let firstMatch: string | undefined;
            for (let j = 0; j < cqs.length && withinBudget(); j += 4) {
                const rb = await runBatch(cqs.slice(j, j + 4), pages);
                for (let idxC = 0; idxC < rb.length; idxC++) {
                    const hc = rb[idxC].hits;
                    if (hc.length > 0) {
                        const cmI = tryHitsMergeFwd(text, hc);
                        if (cmI) return { merged: cmI };
                        const ch = alphabet[j + idxC];
                        if (!firstMatch && !hitContradictsTailLeft(text, hc, `${phrase} ${pfx}${ch}`) && !hitContradictsTailLeft(text, hc, phrase)) {
                            firstMatch = ch;
                        }
                    }
                }
                if (firstMatch) return { ch: firstMatch };
            }
            if (useCtx && ctxReq && withinBudget()) return findCh(pfx, alphabet, false);
            return {};
        };

        const tailSig = text.slice(-24);
        let curP = (nextDiscoverState && nextDiscoverState.tailSig === tailSig && nextDiscoverState.prefix.length > partial.length)
            ? nextDiscoverState.prefix
            : partial;
        if (curP.length >= 3 && withinBudget()) {
            const shPfx = await runBatch([`${ctxReq}"${curP}"*`, `"${w2}" ${curP}*`, `"${curP}"*`], pages);
            for (const s of shPfx) {
                const cm = tryHitsMergeFwd(text, s.hits);
                if (cm) {
                    nextDiscoverState = undefined;
                    return cm;
                }
            }
        }
        const saveProgress = (p: string) => {
            if (p.length > partial.length) nextDiscoverState = { tailSig, prefix: p };
        };

        if (isAr) {
            if (!curP) {
                if (w1 === 'عدد' && /^\d+$/.test(w2) && withinBudget()) {
                    const fast = await runBatch([`"${w2}" لسن*`], pages);
                    const cmF = tryHitsMergeFwd(text, fast[0].hits);
                    if (cmF) {
                        nextDiscoverState = undefined;
                        return cmF;
                    }
                }
                const f1 = await findCh('', AR_C1);
                if (f1.merged) { nextDiscoverState = undefined; return f1.merged; }
                if (!f1.ch) return null;
                curP = f1.ch;
                saveProgress(curP);
            }
            if (curP.length === 1 && withinBudget()) {
                const a2 = curP === 'ب' ? AR_AFTER_B : curP === 'و' ? AR_AFTER_W : curP === 'ت' ? AR_AFTER_T : AR_C_NEXT;
                const f2 = await findCh(curP, a2);
                if (f2.merged) { nextDiscoverState = undefined; return f2.merged; }
                if (!f2.ch) return null;
                curP += f2.ch;
                saveProgress(curP);
                if (withinBudget()) {
                    const early2 = await runBatch([`${ctxReq}"${w2}" ${curP}*`, `"${w2}" ${curP}*`], pages);
                    for (const he2 of early2) {
                        const cm = tryHitsMergeFwd(text, he2.hits);
                        if (cm) { nextDiscoverState = undefined; return cm; }
                    }
                }
            }
            if (curP.length === 2 && withinBudget()) {
                const a3 = curP === 'ال' ? AR_AFTER_AL : AR_C_NEXT;
                const f3 = await findCh(curP, a3);
                if (f3.merged) { nextDiscoverState = undefined; return f3.merged; }
                if (!f3.ch) return null;
                curP += f3.ch;
                saveProgress(curP);
            }
        } else {
            for (let k = curP.length; k < 3 && withinBudget(); k++) {
                const fx = await findCh(curP, FR_CHARS);
                if (fx.merged) { nextDiscoverState = undefined; return fx.merged; }
                if (!fx.ch) break;
                curP += fx.ch;
                saveProgress(curP);
                if (STOPS.has(curP) && curP.length >= 2 && withinBudget()) {
                    const fNext = await findCh(`${curP} `, FR_CHARS);
                    if (fNext.merged) { nextDiscoverState = undefined; return fNext.merged; }
                    if (fNext.ch) {
                        phrase = `${phrase} ${curP}`;
                        w1 = w2;
                        w2 = curP;
                        curP = fNext.ch;
                        for (let s2 = 0; s2 < 2 && withinBudget(); s2++) {
                            const fSub = await findCh(curP, FR_CHARS);
                            if (fSub.merged) { nextDiscoverState = undefined; return fSub.merged; }
                            if (!fSub.ch) break;
                            curP += fSub.ch;
                        }
                    }
                    break;
                }
            }
        }

        if (curP.length < 3 || !withinBudget()) return null;
        const anchFb = ctxW ? `"${ctxW}" ` : '';
        const resShift = await runBatch([`${ctxReq}"${curP}"*`, `"${w2}" ${curP}*`, `${anchFb}"${curP}"*`, `${anchFb}"${w2}" ${curP}*`], pages);
        for (const r of resShift) {
            const cm = tryHitsMergeFwd(text, r.hits);
            if (cm) { nextDiscoverState = undefined; return cm; }
        }
        if (curP.length === 3 && withinBudget()) {
            const f4 = await findCh(curP, isAr ? AR_C_NEXT : FR_CHARS);
            if (f4.merged) { nextDiscoverState = undefined; return f4.merged; }
            if (f4.ch && withinBudget()) {
                curP += f4.ch;
                saveProgress(curP);
                const resS4 = await runBatch([`${ctxReq}"${curP}"*`, `"${w2}" ${curP}*`, `${anchFb}"${curP}"*`], pages);
                for (const r of resS4) {
                    const cm = tryHitsMergeFwd(text, r.hits);
                    if (cm) { nextDiscoverState = undefined; return cm; }
                }
                if (!isAr && withinBudget()) {
                    const f5 = await findCh(curP, FR_CHARS);
                    if (f5.merged) { nextDiscoverState = undefined; return f5.merged; }
                    if (f5.ch) { curP += f5.ch; saveProgress(curP); }
                    const batchedFr = [`"${curP}"*`, `"${curP}e"`, `"${curP}s"`, `"${curP}es"`, `"${curP}t"`];
                    const rfwB = await runBatch(batchedFr, pages);
                    for (const r of rfwB) {
                        const cm = tryHitsMergeFwd(text, r.hits);
                        if (cm) { nextDiscoverState = undefined; return cm; }
                    }
                }
            }
        }
        return null;
    };

    for (let round = 0; round < 35 && withinBudget(); round++) {
        if (nextRx) {
            const mn = nextRx.exec(doc.slice(10));
            if (mn) {
                doc = doc.slice(0, 10 + mn.index).trimEnd();
                reachedEnd = true;
                tailChunk = '';
                break;
            }
        }
        const mnSubhd = /(?<=[.!؟؛»])\s*\n+\s*(?:#{2,6}(?:\.|\s+[^\n]+|$)|\d+\s*[-–]\s+[^\n]+)$/.exec(doc.slice(20));
        if (mnSubhd) {
            doc = doc.slice(0, 20 + mnSubhd.index).trimEnd();
            reachedEnd = true;
            tailChunk = '';
            break;
        }
        if (articleNum && /(?:ينشر هذا (?:القرار|الأمر|المرسوم|القانون) بالرائد الرسمي|publié au Journal officiel de la République tunisienne\.)/i.test(doc)) {
            reachedEnd = true;
            tailChunk = '';
            break;
        }
        if (tailChunk) {
            const mfJoin = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: true });
            if (mfJoin) {
                doc = mfJoin;
                reachedEnd = true;
                tailChunk = '';
                break;
            }
        }

        const fCands = buildWalkerCands(doc, false).filter(x => !triedF.has(x.q));
        const bCands = (tailChunk && backStalled < 2) ? buildWalkerCands(tailChunk, true, nextSubhdAnchor).filter(x => !triedB.has(x.q)) : [];
        if (fCands.length === 0 && bCands.length === 0) break;

        const stepQs: string[] = [];
        const stepMeta: Array<{ dir: 'f' | 'b'; q: string; fb?: string }> = [];
        if (fCands.length > 0 && frontStalled < 2) {
            triedF.add(fCands[0].q);
            seenQ.add(fCands[0].q);
            stepQs.push(fCands[0].q);
            stepMeta.push({ dir: 'f', q: fCands[0].q, fb: fCands[0].fb });
        }
        if (bCands.length > 0 && backStalled < 2) {
            triedB.add(bCands[0].q);
            seenQ.add(bCands[0].q);
            stepQs.push(bCands[0].q);
            stepMeta.push({ dir: 'b', q: bCands[0].q, fb: bCands[0].fb });
        }
        if (stepQs.length === 0) break;

        let resPair: Array<{ hits: PublicHit[]; total: number }> = [];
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
            const { hits } = resPair[i];
            if (meta.dir === 'f') {
                const cand = tryHitsMergeFwd(doc, hits);
                if (cand) {
                    doc = cand;
                    fOk = true;
                    frontStalled = 0;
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
            for (const item of fbs) {
                if (item.dir === 'f') triedF.add(item.fb);
                else triedB.add(item.fb);
            }
            const fbSettled = await Promise.all(
                fbs.map(item => runBatch([item.fb], item.dir === 'b' ? tailPages : pages))
            );
            for (let i = 0; i < fbs.length; i++) {
                const item = fbs[i];
                const hits = fbSettled[i][0].hits;
                if (item.dir === 'f' && !fOk) {
                    const cand = tryHitsMergeFwd(doc, hits);
                    if (cand) {
                        doc = cand;
                        fOk = true;
                        frontStalled = 0;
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
                triedF.add(fCands[1].q);
                const r2 = await runBatch([fCands[1].q], pages);
                const c2 = tryHitsMergeFwd(doc, r2[0].hits);
                if (c2) {
                    doc = c2;
                    fOk = true;
                    frontStalled = 0;
                    nextDiscoverState = undefined;
                }
            }
            if (!fOk && withinBudget()) {
                const ext = await discoverStep(doc);
                if (ext && ext.trim().length > doc.trim().length + 2) {
                    doc = ext;
                    fOk = true;
                    frontStalled = 0;
                    nextDiscoverState = undefined;
                }
            }
            if (!fOk && withinBudget() && (Date.now() - startedAt) < timeBudgetMs - 400) {
                frontStalled += 1;
            }
        }

        if (!bOk && bCands.length > 0 && backStalled < 2 && tailChunk && withinBudget()) {
            if (bCands.length >= 2 && !triedB.has(bCands[1].q)) {
                triedB.add(bCands[1].q);
                const rb2 = await runBatch([bCands[1].q], tailPages);
                const cb2 = tryHitsMergeBack(tailChunk, rb2[0].hits);
                if (cb2) {
                    tailChunk = cb2;
                    bOk = true;
                    backStalled = 0;
                }
            }
            if (!bOk) backStalled += 1;
        }

        if (frontStalled >= 2 && (!tailChunk || backStalled >= 2)) break;
    }

    if (!reachedEnd && tailChunk) {
        const mfEnd = mergeJortForwardPro(doc, tailChunk, { minChars: 18, minWords: 3, requireLeftVerify: true });
        if (mfEnd) {
            doc = mfEnd;
            reachedEnd = true;
            tailChunk = '';
        } else if (Math.min(...tailPages) > actualPage && /[.!؟؛»]\s*$/.test(doc.trim()) && withinBudget()) {
            const dTailToks = tokWords(doc.slice(-60));
            const tHeadToks = tokWords(tailChunk.slice(0, 60));
            if (dTailToks.length >= 2 && tHeadToks.length >= 2) {
                const [rCur, rNxPg] = await Promise.all([
                    runBatch([`"${dTailToks[dTailToks.length - 2]} ${dTailToks[dTailToks.length - 1]}"`], [actualPage]),
                    runBatch([`"${tHeadToks[0]} ${tHeadToks[1]}"`], tailPages),
                ]);
                const nDocTailChk = normalizeJortAlign(doc.slice(-45)).norm.trim();
                const curEndsAtDoc = rCur[0].hits.length > 0 && rCur[0].hits.every(h => nDocTailChk.endsWith(normalizeJortAlign(h.snip).norm.trim().slice(-16)));
                const nTcHead = normalizeJortAlign(tailChunk.slice(0, 45)).norm.trim();
                const nxStartsAtTc = rNxPg[0].hits.some(h => normalizeJortAlign(h.snip).norm.trim().startsWith(nTcHead.slice(0, 18)));
                if (curEndsAtDoc && nxStartsAtTc) {
                    doc = `${doc.trimEnd()}\n\n${tailChunk.trimStart()}`;
                    reachedEnd = true;
                    tailChunk = '';
                }
            }
        }
    }

    totalCalls += stepCalls;
    const baseMeta = c || params.init!;
    return {
        year,
        issue,
        page,
        actualPage,
        tailPages,
        language,
        articleNum,
        articleLabel: baseMeta.articleLabel,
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
        triedF: Array.from(triedF).slice(-140),
        triedB: Array.from(triedB).slice(-100),
        seenQ: Array.from(seenQ).slice(-180),
        totalCalls,
        discoverState: nextDiscoverState,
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

