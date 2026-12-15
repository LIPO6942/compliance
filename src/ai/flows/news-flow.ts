
'use server';

/**
 * @fileOverview A flow for fetching compliance news from multiple APIs (NewsAPI, GNews, MarketAux).
 *
 * - fetchComplianceNews - A function that returns a list of compliance news items.
 * - ComplianceNewsOutput - The return type for the fetchComplianceNews function.
 */

import { z } from 'zod';
import type { NewsItem, NewsFeedDiagnostics, NewsSourceDiagnostic, JortArticleFullTextResult, JortArticleMeta } from '@/types/compliance';
import Parser from 'rss-parser';
import { LEGAL_KNOWLEDGE_BASE } from '../constants/knowledge-base';

const createRssParser = () =>
    new Parser({
        timeout: 6500,
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            Accept: 'application/rss+xml, application/xml, text/xml, */*',
        },
    });

function extractItemDate(item: any): Date {
    const raw = item?.isoDate || item?.pubDate || item?.published || item?.updated;
    if (raw) {
        const parsed = new Date(raw);
        if (!Number.isNaN(parsed.getTime())) {
            return parsed;
        }
    }
    return new Date();
}

function sortRssItemsByDateDesc(items: any[]): any[] {
    return [...items].sort((a, b) => extractItemDate(b).getTime() - extractItemDate(a).getTime());
}

function decodeHtmlEntities(input: string): string {
    return input
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, "'")
        .replace(/&laquo;/gi, '«')
        .replace(/&raquo;/gi, '»')
        .replace(/&eacute;/gi, 'é')
        .replace(/&egrave;/gi, 'è')
        .replace(/&ecirc;/gi, 'ê')
        .replace(/&agrave;/gi, 'à')
        .replace(/&acirc;/gi, 'â')
        .replace(/&ocirc;/gi, 'ô')
        .replace(/&ucirc;/gi, 'û')
        .replace(/&ugrave;/gi, 'ù')
        .replace(/&ccedil;/gi, 'ç')
        .replace(/&icirc;/gi, 'î')
        .replace(/&iuml;/gi, 'ï')
        .replace(/&deg;/gi, '°')
        .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function parseFrenchDateToIso(input?: string): string | null {
    if (!input) return null;
    const clean = input.trim();
    const candidates: { iso: string; ts: number }[] = [];

    // 1. Format DD/MM/YYYY ou DD-MM-YYYY (collecter toutes les dates et prendre la plus récente)
    const slashMatches = clean.matchAll(/(\d{2})[\/\-](\d{2})[\/\-](20\d{2})/g);
    for (const m of slashMatches) {
        const day = Number(m[1]);
        const month = Number(m[2]);
        const year = Number(m[3]);
        if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
            const iso = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            candidates.push({ iso, ts: new Date(iso).getTime() });
        }
    }

    // 2. Format français littéral (ex: "04 Novembre 2026", "décembre 2025", "11 Novembre 2022")
    const months: Record<string, string> = {
        janvier: '01', janv: '01', février: '02', fevrier: '02', févr: '02', fevr: '02',
        mars: '03', avril: '04', mai: '05', juin: '06', juillet: '07', juil: '07',
        août: '08', aout: '08', septembre: '09', sept: '09', octobre: '10', oct: '10',
        novembre: '11', nov: '11', décembre: '12', decembre: '12', déc: '12', dec: '12',
    };
    const literalMatches = clean.toLowerCase().matchAll(/(?:(\d{1,2})\s+)?(janvier|janv|février|fevrier|févr|fevr|mars|avril|mai|juin|juillet|juil|août|aout|septembre|sept|octobre|oct|novembre|nov|décembre|decembre|déc|dec)\s+(20\d{2})/g);
    for (const m of literalMatches) {
        const day = (m[1] || '01').padStart(2, '0');
        const month = months[m[2]] || '01';
        const year = m[3];
        const iso = `${year}-${month}-${day}`;
        candidates.push({ iso, ts: new Date(iso).getTime() });
    }

    if (candidates.length > 0) {
        candidates.sort((a, b) => b.ts - a.ts);
        return candidates[0].iso;
    }

    return null;
}

function extractArchiveDocumentDate(title: string, urlOrFilename: string = '', fallbackIso: string = '2024-01-01'): string {
    const exact = parseFrenchDateToIso(title) || parseFrenchDateToIso(urlOrFilename);
    if (exact) return exact;

    // Recherche d'année explicite (ex: "n°01/2024", "n°2025/254", "2022-2024", "Loi n°2015-26")
    const combined = `${title} ${urlOrFilename}`;
    const currentYear = new Date().getFullYear();
    const yearMatches = Array.from(combined.matchAll(/\b(20[0-2]\d)\b/g))
        .map(m => Number(m[1]))
        .filter(y => y >= 2000 && y <= currentYear);

    if (yearMatches.length > 0) {
        const latestYear = Math.max(...yearMatches);
        return `${latestYear}-01-01`;
    }

    // Jamais la date d'aujourd'hui pour un document d'archive sans date !
    return fallbackIso;
}

function isJortText(title: string, description: string = '', source?: string): boolean {
    const text = `${title} ${description}`.toLowerCase();
    return (
        source === 'JORT' ||
        /\bjort\b/i.test(text) ||
        text.includes('journal officiel') ||
        /\bj\s*o\s+\d+\/20\d{2}/i.test(text) ||
        text.includes('الرائد الرسمي') ||
        text.includes('iort.gov.tn')
    );
}

function normalizeComplianceSearchText(value: string): string {
    return value.normalize('NFKC')
        .toLowerCase()
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .replace(/ـ/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function hasExplicitInsuranceSectorTerms(normalizedText: string): boolean {
    const sectorTerms = [
        'compagnie d\'assurance', 'compagnies d\'assurance', 'entreprise d\'assurance', 'entreprises d\'assurance',
        'societe d\'assurance', 'societes d\'assurance', 'secteur des assurances', 'code des assurances',
        'comite general des assurances', 'comité général des assurances', ' cga', 'cga ',
        'mae assurance', 'intermediaire d\'assurance', 'intermediaires d\'assurance',
        'intermédiaire d\'assurance', 'intermédiaires d\'assurance',
        'reassurance', 'réassurance', 'bancassurance', 'actuaire', 'takaful',
        'fonds de garantie des assures', 'fonds de garantie des assurés',
        'convention d’indemnisation', 'convention d\'indemnisation',
        'police d\'assurance', 'primes d\'assurance', 'solvabilité', 'solvabilite', 'prudentiel',
        'مؤسسات التامين', 'شركات التامين', 'شركة تامين', 'مجلة التامين', 'قانون التامين',
        'اقساط التامين', 'نشاط تامين', 'عقد التامين', 'المؤمن لهم', 'الهيئة العامة للتامين',
        'المعلوم الوحيد على التامينات', 'المعلوم الوحيد علي التامينات', 'اعادة التامين',
        'حساب ضمان ضحايا حوادث المرور', 'ضمانات لفائدة ضحايا حوادث المرور', 'ضحايا حوادث المرور'
    ];
    return sectorTerms.some(term => normalizedText.includes(normalizeComplianceSearchText(term)));
}

function isJortBudgetTableOnly(rawText: string): boolean {
    const normalized = normalizeComplianceSearchText(rawText);
    const looksLikeTable = /\|\s*\d[\d\s]{2,}\s*\|/.test(rawText) || normalized.includes(normalizeComplianceSearchText('رقم الفصل |')) || normalized.includes(normalizeComplianceSearchText('بيان المداخيل'));
    if (!looksLikeTable) return false;
    const hasNormativeClause = /(?:الفصل\s+(?:\d+|الأول|الاول)\s*[-–]|Article\s+(?:\d+|1er|premier)\s*[-–]|أمر|مرسوم|قرار|تضاف|يلغى|تلغى|ينقح|تنقح|تتكفل|تحدث|يحدث|décret|decret|arrêté|arrete|loi\s+n°)/i.test(rawText);
    return !hasNormativeClause;
}

function isFalsePositiveAssuranceContext(normalizedText: string): boolean {
    if (hasExplicitInsuranceSectorTerms(normalizedText)) {
        return false;
    }
    return /(caisse nationale d['’]assurance maladie|assurance maladie|\bcnam\b|\bcnss\b|\bcnrps\b|assurance[- ]qualit[eé]|assurance de la qualit[eé]|assurance sociale|التامين علي المرض|التامين الصحي|الصندوق الوطني للتامين علي المرض|ضمان الجودة)/.test(normalizedText);
}

function isInsuranceComplianceText(title: string, description: string = ''): boolean {
    const rawCombined = `${title} ${description}`;
    if (isJortText(title, description) && isJortBudgetTableOnly(rawCombined)) {
        return false;
    }
    const text = normalizeComplianceSearchText(rawCombined);
    if (isFalsePositiveAssuranceContext(text)) {
        return false;
    }

    const hasExplicitSector = hasExplicitInsuranceSectorTerms(text);
    const lcbftKeywords = [
        'lcb-ft', 'lab-ft', 'lab/ft', 'lba/ft', 'blanchiment',
        'financement du terrorisme', 'infractions terroristes', 'ctaf', 'cnlct',
        'gel des avoirs', 'gel de biens', 'gel d’avoirs', 'gel d\'avoirs',
        'sanctions financières', 'sanctions financieres', 'liste nationale', 'gafi', 'fatf',
        'غسل الأموال', 'تبييض الأموال', 'مكافحة غسل الأموال', 'تمويل الإرهاب',
        'مكافحة تمويل الإرهاب', 'لجنة التحاليل المالية', 'تجميد الأموال'
    ];
    const hasLcbft = lcbftKeywords.some(keyword => text.includes(normalizeComplianceSearchText(keyword)));

    // Pour le JORT, écarter les mentions purement fiscales/e-facturation ("الامتثال ... الفوترة")
    // et les lignes isolées de tableaux budgétaires sans contexte assurances / LCB-FT.
    if (!hasExplicitSector && !hasLcbft) {
        if (text.includes(normalizeComplianceSearchText('الفوترة'))) {
            return false;
        }
        if (isJortBudgetTableOnly(rawCombined)) {
            return false;
        }
    }

    const relevantKeywords = [
        'assurance', 'assurances', 'assureur', 'assureurs', 'réassurance', 'bancassurance',
        'comité général des assurances', 'cga ', ' cga', 'mae assurance', 'code des assurances',
        'intermédiaire d\'assurance', 'intermédiaires d\'assurance', 'cgagréments',
        'actuaire', 'fonds de garantie des assurés', 'externalisation', 'convention d’indemnisation',
        'convention d\'indemnisation', 'takaful', 'solvabilité', 'prudentiel',
        'lcb-ft', 'lab-ft', 'lab/ft', 'lba/ft', 'blanchiment',
        'financement du terrorisme', 'infractions terroristes', 'ctaf', 'cnlct',
        'gel des avoirs', 'gel de biens', 'gel d’avoirs', 'gel d\'avoirs',
        'sanctions financières', 'liste nationale', 'gafi', 'fatf',
        'conformité réglementaire', 'veille réglementaire', 'contrôle interne',
        'inpdp', 'données personnelles', 'protection des données',
        'تأمين', 'التأمين', 'تأمينات', 'مؤسسات التأمين', 'المؤمن لهم', 'الهيئة العامة للتأمين',
        'غسل الأموال', 'تبييض الأموال', 'مكافحة غسل الأموال', 'تمويل الإرهاب',
        'مكافحة تمويل الإرهاب', 'لجنة التحاليل المالية', 'تجميد الأموال', 'المعطيات الشخصية',
        'حماية المعطيات الشخصية', 'البنك المركزي التونسي', 'قانون التأمين', 'مجلة التأمين',
        'مكافحة الفساد', 'جرائم مالية', 'الجرائم المالية', 'التدقيق الداخلي', 'الحوكمة'
    ];
    return hasExplicitSector || hasLcbft || relevantKeywords.some(keyword => text.includes(normalizeComplianceSearchText(keyword)));
}
function isForeignOrOffTopic(title: string, description: string = ''): boolean {
    const text = `${title} ${description}`.toLowerCase();
    const foreignNoise = [
        'prim\'holstein', 'concours général agricole', 'tour de lombardie', 'paul seixas',
        'bvmac', 'maroc :', 'france :', 'algérie :', 'organisation mondiale de santé',
        'motocycle', 'motocycles', 'vente des motos', 'motos en tunisie',
        'mondial 2030', 'sonarges', 'coupe du monde', 'ligue 1', 'football',
        'hélicoptères', 'république centrafricaine', 'concession de sel', 'antimicrobiens'
    ];
    return foreignNoise.some(kw => text.includes(kw));
}

function isAdministrativeOrProcurementNoise(title: string, description: string = ''): boolean {
    const text = `${title} ${description}`.toLowerCase();
    const adminNoise = [
        'avis de consultation', 'consultation n°', 'consultation pour',
        'appel d\'offres', 'appel d’offres', 'appel d\'offre', 'appel d’offre',
        'cahier des charges', 'avis d\'adjudication', 'avis d’adjudication',
        'marché public', 'marchés publics', 'demande de prix', 'fourniture et installation',
        'désignation d\'un consultant', 'désignation d’un consultant', 'recrutement d\'un consultant',
        'consultant (erp)', 'consultant erp', 'solution erp', 'progiciel erp',
        'concours externe', 'concours externes', 'concours interne', 'ouverture de concours',
        'avis de recrutement', 'résultats du concours', 'liste des admis',
        'acquisition de matériel', 'achat de matériel', 'location de véhicule', 'travaux d\'aménagement',
        'إعلان استشارة', 'طلب عروض', 'مناظرة خارجية', 'انتداب'
    ];
    if (!adminNoise.some(kw => text.includes(kw))) return false;
    const isActualRegulation = /\b(décret|arrêté|circulaire|règlement n°|loi n°|lcb-ft|lab-ft|blanchiment)\b/i.test(text);
    return !isActualRegulation;
}

function isIrrelevantNoise(title: string, description: string = ''): boolean {
    if (isForeignOrOffTopic(title, description)) {
        return true;
    }
    if (isAdministrativeOrProcurementNoise(title, description)) {
        return true;
    }
    // Si c'est un article JORT sans aucun lien avec l'assurance ou la conformité/LCB-FT, l'exclure immédiatement
    if (isJortText(title, description) && !isInsuranceComplianceText(title, description)) {
        return true;
    }
    return false;
}

const ComplianceNewsOutputSchema = z.array(
    z.object({
        id: z.string().describe("Un identifiant unique pour l'actualité."),
        title: z.string().describe("Le titre de l'article de presse."),
        date: z.string().describe("La date de publication au format AAAA-MM-JJ."),
        source: z.enum(["NewsAPI", "GNews", "MarketAux", "Google News", "CGA", "JORT", "BCT", "CTAF", "GAFI", "OFAC", "UE", "AML Intelligence", "ComplyAdvantage", "KPMG", "FATF", "Juridoc.tn", "Autre"]).describe("La source de l'information."),
        description: z.string().describe("Une courte description (1-2 phrases) de l'actualité."),
        url: z.string().url().optional().describe("L'URL vers l'article complet, si disponible."),
        imageUrl: z.string().url().optional().describe("L'URL d'une image pour l'article."),
        score: z.number().optional(),
        isHighPriority: z.boolean().optional(),
        originalTitle: z.string().optional(),
        originalDescription: z.string().optional(),
        originalLanguage: z.string().optional(),
        isTranslated: z.boolean().optional(),
        country: z.string().optional(),
        isFlash: z.boolean().optional(),
        flashType: z.string().optional(),
        countryListChange: z.object({
            authority: z.enum(["GAFI", "UE"]),
            listType: z.enum(["black-list", "grey-list", "eu-high-risk"]),
            action: z.enum(["added", "removed", "updated"]),
            countries: z.array(z.string()),
            addedCountries: z.array(z.string()).optional(),
            removedCountries: z.array(z.string()).optional(),
            key: z.string(),
        }).optional(),
        translatedTitle: z.string().optional(),
        sector: z.string().optional(),
        openAccessUrl: z.string().url().optional(),
        openAccessLabel: z.string().optional(),
        jortMeta: z.object({
            year: z.number(),
            issue: z.string(),
            page: z.number(),
            language: z.enum(['ar', 'fr']),
            articleNumber: z.number().optional(),
            nextArticleNumber: z.number().optional(),
            sectionHeading: z.string().optional(),
            keyClauses: z.array(z.string()).optional(),
            fullText: z.string().optional(),
        }).optional(),
    })
).describe("Une liste d'articles d'actualité sur la conformité.");

export type ComplianceNewsOutput = z.infer<typeof ComplianceNewsOutputSchema>;

export async function fetchComplianceNews(): Promise<ComplianceNewsOutput> {
    const result = await fetchComplianceNewsFlowWithDiagnostics();
    return result.items;
}

export async function fetchComplianceNewsWithDiagnostics(): Promise<{
    items: ComplianceNewsOutput;
    diagnostics: NewsFeedDiagnostics;
}> {
    return fetchComplianceNewsFlowWithDiagnostics();
}

export async function summarizeNewsFlow(newsItems: NewsItem[]): Promise<string> {
    if (newsItems.length === 0) return "Aucune actualité à synthétiser.";

    const titles = newsItems.map(item => `- [${item.isHighPriority ? '🇹🇳 Tunisie' : '🌍 International'}] ${item.title}`).join('\n');
    const prompt = `Voici les dernières actualités de conformité réglementaire, LCB-FT, GRC et Sanctions :\n${titles}\n\nAgis en tant qu'expert GRC (Gouvernance, Risque et Conformité) spécialisé dans le secteur financier et assurantiel tunisien. Analyse ces actualités et fournis un "Briefing IA Stratégique" concis en 3 points clés structurés :
1. 🇹🇳 Priorités Réglementaires Tunisie : impact direct des textes et alertes locales (BCT, CGA, CTAF, JORT, MAE).
2. 🌍 Veille Internationale & Sanctions : tendances globales majeures (GAFI/FATF, UE, OFAC).
3. ⚡ Recommandations Opérationnelles : 2 actions concrètes immédiates pour la conformité.

Réponds en français, avec un ton exécutif, précis et percutant. Utilise des puces et emojis pertinents.`;

    return callGroqChatCompletion(prompt);
}

// Fetcher for NewsAPI.org
const fetchFromNewsAPI = async (): Promise<NewsItem[]> => {
    const NEWS_API_KEY = process.env.NEWS_API_KEY;
    if (!NEWS_API_KEY) return [];

    try {
        const query = encodeURIComponent('("conformité" OR "LCB-FT" OR "blanchiment" OR "CGA" OR "assurance") AND (Tunisie OR "CTAF" OR "INPDP" OR "GAFI")');
        const url = `https://newsapi.org/v2/everything?q=${query}&language=fr&sortBy=publishedAt&pageSize=20&apiKey=${NEWS_API_KEY}`;

        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!response.ok) return [];

        const newsData = await response.json() as { articles?: any[], status: string };
        if (newsData.status !== 'ok' || !newsData.articles) return [];

        return newsData.articles
            .map((article: any): NewsItem | null => {
                if (!article?.title || article.title === '[Removed]' || !article.url) return null;
                return {
                    id: article.url,
                    title: article.title,
                    date: new Date(article.publishedAt).toISOString().split('T')[0],
                    source: 'NewsAPI',
                    description: article.description || "Aucune description disponible.",
                    url: article.url,
                    imageUrl: article.urlToImage || undefined,
                };
            })
            .filter((item): item is NewsItem => item !== null);
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from NewsAPI:", error);
        return [];
    }
};

// Fetcher for GNews.io
const fetchFromGNews = async (): Promise<NewsItem[]> => {
    const GNEWS_API_KEY = process.env.GNEWS_API_KEY;
    if (!GNEWS_API_KEY) return [];

    try {
        const query = encodeURIComponent('"conformité" Tunisie OR "LCB-FT" OR "GAFI" OR "FATF" OR "CTAF" OR "CGA" Tunisie');
        const url = `https://gnews.io/api/v4/search?q=${query}&lang=fr&max=20&apikey=${GNEWS_API_KEY}`;

        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!response.ok) return [];

        const newsData = await response.json() as { articles?: any[] };
        if (!newsData.articles) return [];

        return newsData.articles
            .map((article: any): NewsItem | null => {
                if (!article?.title || !article.url) return null;
                return {
                    id: article.url,
                    title: article.title,
                    date: new Date(article.publishedAt).toISOString().split('T')[0],
                    source: 'GNews',
                    description: article.description || "Aucune description disponible.",
                    url: article.url,
                    imageUrl: article.image || undefined,
                };
            })
            .filter((item): item is NewsItem => item !== null);
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from GNews:", error);
        return [];
    }
};

// Fetcher for MarketAux
const fetchFromMarketAux = async (): Promise<NewsItem[]> => {
    const MARKETAUX_API_KEY = process.env.MARKETAUX_API_KEY;
    if (!MARKETAUX_API_KEY) return [];

    try {
        const query = encodeURIComponent('("compliance" OR "regulatory" OR "AML" OR "insurance")');
        const url = `https://api.marketaux.com/v1/news/all?search=${query}&language=fr,en&limit=15&api_token=${MARKETAUX_API_KEY}`;

        const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
        if (!response.ok) return [];

        const newsData = await response.json() as { data?: any[] };
        if (!newsData.data) return [];

        return newsData.data
            .map((article: any): NewsItem | null => {
                if (!article?.title || !article.url) return null;
                return {
                    id: article.uuid || article.url,
                    title: article.title,
                    date: new Date(article.published_on).toISOString().split('T')[0],
                    source: 'MarketAux',
                    description: article.description || "Aucune description disponible.",
                    url: article.url,
                    imageUrl: article.image_url || undefined,
                    country: 'INTL',
                };
            })
            .filter((item): item is NewsItem => item !== null);
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from MarketAux:", error);
        return [];
    }
};

// Fetcher for Google News RSS (Tunisie Conformité, Assurances CGA, CTAF, LCB-FT, INPDP)
const fetchFromGoogleNewsRSS = async (): Promise<NewsItem[]> => {
    try {
        const parser = createRssParser();
        const qAssurance = encodeURIComponent('("assurance" OR "assurances" OR "CGA") Tunisie (réglementation OR loi OR décret OR circulaire OR agrément OR conformité OR veille) when:45d');
        const qCompliance = encodeURIComponent('("CTAF" OR "INPDP" OR "LCB-FT" OR "blanchiment") Tunisie when:30d');

        const [feedAssurance, feedCompliance] = await Promise.allSettled([
            parser.parseURL(`https://news.google.com/rss/search?q=${qAssurance}&hl=fr&gl=TN&ceid=TN:fr`),
            parser.parseURL(`https://news.google.com/rss/search?q=${qCompliance}&hl=fr&gl=TN&ceid=TN:fr`),
        ]);

        const rawItems: any[] = [];
        if (feedAssurance.status === 'fulfilled' && feedAssurance.value.items) {
            rawItems.push(...feedAssurance.value.items);
        }
        if (feedCompliance.status === 'fulfilled' && feedCompliance.value.items) {
            rawItems.push(...feedCompliance.value.items);
        }

        const sortedItems = sortRssItemsByDateDesc(rawItems);

        return sortedItems
            .filter((item: any) => {
                if (!item.title || !item.link) return false;
                const desc = item.contentSnippet || '';
                if (isIrrelevantNoise(item.title, desc)) return false;
                return isInsuranceComplianceText(item.title, desc);
            })
            .slice(0, 20)
            .map((item: any): NewsItem => {
                const itemDate = extractItemDate(item);
                const fullText = `${item.title} ${item.contentSnippet || ''}`.toLowerCase();
                const isTn = /tunisie|tunisien|tunisienne|tunis|cga|ctaf|jort|bct|inpdp|cmf|juridoc/i.test(fullText);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split('T')[0],
                    source: 'Google News',
                    description: item.contentSnippet || 'Actualité réglementaire tunisienne.',
                    url: item.link,
                    imageUrl: undefined,
                    isHighPriority: isTn,
                    country: isTn ? 'TN' : 'INTL',
                };
            });

    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from Google News RSS:", error);
        return [];
    }
};

// Fetcher for AML Intelligence (direct RSS avec repli automatique Google News AML/OFAC)
const fetchFromAMLIntelligence = async (): Promise<NewsItem[]> => {
    const parser = createRssParser();
    try {
        const feed = await parser.parseURL(`https://amlintelligence.com/feed`);
        if (feed.items && feed.items.length > 0) {
            return sortRssItemsByDateDesc(feed.items).slice(0, 10).map((item: any): NewsItem | null => {
                if (!item.title || !item.link) return null;
                const itemDate = extractItemDate(item);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split('T')[0],
                    source: 'AML Intelligence',
                    description: item.contentSnippet || 'Actualité spécialisée LCB-FT.',
                    url: item.link,
                    imageUrl: undefined,
                    country: 'INTL',
                };
            }).filter((item: NewsItem | null): item is NewsItem => item !== null);
        }
    } catch {
        // Cloudflare 503 fréquent sur amlintelligence.com/feed : repli transparent sur Google News AML
    }

    try {
        const query = encodeURIComponent('("AML" OR "anti-money laundering" OR "financial crime compliance" OR "sanctions") when:14d');
        const fallbackUrl = `https://news.google.com/rss/search?q=${query}&hl=en&gl=US&ceid=US:en`;
        const feed = await parser.parseURL(fallbackUrl);
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items).slice(0, 10).map((item: any): NewsItem | null => {
            if (!item.title || !item.link) return null;
            const itemDate = extractItemDate(item);
            return {
                id: item.guid || item.link,
                title: item.title,
                date: itemDate.toISOString().split('T')[0],
                source: 'AML Intelligence',
                description: item.contentSnippet || 'Actualité internationale LCB-FT & Sanctions.',
                url: item.link,
                imageUrl: undefined,
                country: 'INTL',
            };
        }).filter((item: NewsItem | null): item is NewsItem => item !== null);
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching AML fallback:", error);
        return [];
    }
};

// Fetcher for ComplyAdvantage RSS
const fetchFromComplyAdvantage = async (): Promise<NewsItem[]> => {
    try {
        const parser = createRssParser();
        const url = `https://complyadvantage.com/feed`;

        const feed = await parser.parseURL(url);
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items).slice(0, 10).map((item: any): NewsItem | null => {
            if (!item.title || !item.link) return null;
            const itemDate = extractItemDate(item);
            return {
                id: item.guid || item.link,
                title: item.title,
                date: itemDate.toISOString().split('T')[0],
                source: 'ComplyAdvantage',
                description: item.contentSnippet || 'Analyses et perspectives de conformité.',
                url: item.link,
                imageUrl: undefined,
                country: 'INTL',
            };
        }).filter((item: NewsItem | null): item is NewsItem => item !== null);

    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from ComplyAdvantage RSS:", error);
        return [];
    }
};

// Fetcher for KPMG Compliance RSS (via Google News RSS with recency window)
const fetchFromKPMG = async (): Promise<NewsItem[]> => {
    try {
        const parser = createRssParser();
        const url = `https://news.google.com/rss/search?q=site:kpmg.com+(compliance+OR+regulatory+OR+insurance+OR+AML)+when:30d&hl=en&gl=US&ceid=US:en`;

        const feed = await parser.parseURL(url);
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items).slice(0, 5).map((item: any): NewsItem | null => {
            if (!item.title || !item.link) return null;
            const itemDate = extractItemDate(item);
            return {
                id: item.guid || item.link,
                title: item.title,
                date: itemDate.toISOString().split('T')[0],
                source: 'KPMG',
                description: item.contentSnippet || 'Insights réglementaires et conformité KPMG.',
                url: item.link,
                imageUrl: undefined,
                country: 'INTL',
            };
        }).filter((item: NewsItem | null): item is NewsItem => item !== null);

    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from KPMG RSS:", error);
        return [];
    }
};

// Fetcher for FATF (GAFI) Latest Publications (avec repli Google News si bloqué par 403)
const fetchFromFATF = async (): Promise<NewsItem[]> => {
    const parser = createRssParser();
    try {
        const feed = await parser.parseURL(`https://www.fatf-gafi.org/en/publications.rss`);
        if (feed.items && feed.items.length > 0) {
            return sortRssItemsByDateDesc(feed.items).slice(0, 10).map((item: any): NewsItem | null => {
                if (!item.title || !item.link) return null;
                const itemDate = extractItemDate(item);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split('T')[0],
                    source: 'FATF',
                    description: item.contentSnippet || 'Latest publications and guidance from the FATF-GAFI.',
                    url: item.link,
                    imageUrl: undefined,
                    country: 'INTL',
                };
            }).filter((item: NewsItem | null): item is NewsItem => item !== null);
        }
    } catch {
        // fatf-gafi.org retourne souvent 403 aux bots : repli automatique Google News GAFI/FATF
    }

    try {
        const query = encodeURIComponent('("FATF" OR "GAFI" OR "OFAC sanctions" OR "AMLA") when:14d');
        const fallbackUrl = `https://news.google.com/rss/search?q=${query}&hl=en&gl=US&ceid=US:en`;
        const feed = await parser.parseURL(fallbackUrl);
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items).slice(0, 8).map((item: any): NewsItem | null => {
            if (!item.title || !item.link) return null;
            const itemDate = extractItemDate(item);
            return {
                id: item.guid || item.link,
                title: item.title,
                date: itemDate.toISOString().split('T')[0],
                source: 'FATF',
                description: item.contentSnippet || 'Actualité internationale GAFI / FATF & Sanctions.',
                url: item.link,
                imageUrl: undefined,
                country: 'INTL',
            };
        }).filter((item: NewsItem | null): item is NewsItem => item !== null);
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching FATF fallback:", error);
        return [];
    }
};

// Fetcher ciblé des annonces officielles de la Commission européenne sur les pays tiers à haut risque.
const fetchFromEUHighRiskList = async (): Promise<NewsItem[]> => {
    try {
        const parser = createRssParser();
        const query = encodeURIComponent('site:finance.ec.europa.eu/news "high-risk third countries" when:90d');
        const feed = await parser.parseURL(
            "https://news.google.com/rss/search?q=" + query + "&hl=en&gl=US&ceid=US:en"
        );
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items)
            .filter((item: any) => item.title && item.link)
            .slice(0, 10)
            .map((item: any): NewsItem => {
                const itemDate = extractItemDate(item);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split("T")[0],
                    source: "UE",
                    description: decodeHtmlEntities(item.contentSnippet || item.content || "Mise à jour de la liste européenne des pays tiers à haut risque."),
                    url: item.link,
                    imageUrl: undefined,
                    country: "INTL",
                };
            });
    } catch (error) {
        console.error("[NEWS FLOW] Error fetching EU high-risk list updates:", error);
        return [];
    }
};

interface ParsedJuridocCard {
    url: string;
    title: string;
    description: string;
    date: string;
    reference: string;
}

const JURIDOC_AJAX_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'X-Requested-With': 'XMLHttpRequest',
    Accept: 'application/json, text/javascript, */*; q=0.01',
};

function parseJuridocAjaxCards(html: string): ParsedJuridocCard[] {
    if (!html) return [];
    const cards: ParsedJuridocCard[] = [];
    const cardRegex = /<div class="doc(?:ument)?-card[^>]*data-url="([^"]+)"[^>]*>([\s\S]*?)<\/div>\s*(?=<div class="doc(?:ument)?-card|<\/div>\s*<div class="documents-list"|<\/div>\s*$|$)/gi;

    let match: RegExpExecArray | null;
    while ((match = cardRegex.exec(html)) !== null) {
        const relUrl = match[1]?.trim() || '';
        const block = match[2] || '';

        const titleMatch = block.match(/<h3 class="doc-title">([\s\S]*?)<\/h3>/i);
        const descMatch = block.match(/<p class="doc-description">([\s\S]*?)<\/p>/i);
        const dateMatch = block.match(/Publi[ée]\s+le\s*:\s*(?:<strong>)?([^<]+)(?:<\/strong>)?/i);
        const refMatch = block.match(/R[ée]f[ée]rence\s*:\s*(?:<strong>)?([^<]+)(?:<\/strong>)?/i);

        const title = decodeHtmlEntities(titleMatch?.[1] || '');
        const description = decodeHtmlEntities(descMatch?.[1] || '');
        const rawDateText = decodeHtmlEntities(dateMatch?.[1] || '');
        const date = parseFrenchDateToIso(rawDateText) || extractArchiveDocumentDate(title, description, '2025-01-01');
        const reference = decodeHtmlEntities(refMatch?.[1] || '');

        if (title && relUrl) {
            cards.push({
                url: relUrl.startsWith('http') ? relUrl : `https://juridoc.tn${relUrl}`,
                title,
                description,
                date,
                reference,
            });
        }
    }

    return cards;
}

async function fetchJuridocAjaxEndpoint(endpointUrl: string): Promise<ParsedJuridocCard[]> {
    try {
        const res = await fetch(endpointUrl, {
            headers: JURIDOC_AJAX_HEADERS,
            cache: 'no-store',
            signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return [];
        const json = await res.json() as { success?: boolean; html?: string };
        if (!json?.success || !json?.html) return [];
        return parseJuridocAjaxCards(json.html);
    } catch (err) {
        console.warn(`[NEWS FLOW] Juridoc endpoint failed (${endpointUrl}):`, err);
        return [];
    }
}

// 1. Source directe JURIDOC.TN — Veille Assurances, Règlements CGA, Lignes directrices LBA/FT & CNLCT
const fetchFromJuridocAssurances = async (): Promise<NewsItem[]> => {
    try {
        const endpoints = [
            'https://juridoc.tn/fr/les-dernieres-parutions/ajax?days=30&categorie=208', // Dernières parutions Assurances
            'https://juridoc.tn/fr/category/215/ajax?page=1', // Règlements CGA Assurances
            'https://juridoc.tn/fr/category/717/ajax?page=1', // Lignes directrices Assurances & CNLCT
            'https://juridoc.tn/fr/category/566/ajax?page=1', // CNLCT : Liste nationale des sanctions
            'https://juridoc.tn/fr/category/208/ajax?page=1', // Droit des assurances (Lois/Décrets/Arrêtés récents)
        ];

        const settled = await Promise.allSettled(endpoints.map(fetchJuridocAjaxEndpoint));
        const allCards = settled
            .filter((r): r is PromiseFulfilledResult<ParsedJuridocCard[]> => r.status === 'fulfilled')
            .flatMap((r) => r.value);

        const seenUrls = new Set<string>();
        const items: NewsItem[] = [];

        for (const card of allCards) {
            if (seenUrls.has(card.url)) continue;
            seenUrls.add(card.url);

            const fullLower = `${card.title} ${card.description}`.toLowerCase();
            // Exclure la simple jurisprudence routière/civile non réglementaire
            const isCourtRuling = /قرار تعقيبي|tribunal|cassation|jugement|j p \d+/i.test(`${card.title} ${card.reference}`);
            if (isCourtRuling && !/lcb-ft|blanchiment|cga|ctaf|conformit/i.test(fullLower)) {
                continue;
            }

            const isCnlctOrCga = /cnlct|gel des avoirs|gel de biens|comité général des assurances|cga|règlement|avenant/i.test(fullLower);
            const desc = card.description
                ? `${card.reference ? `[Réf: ${card.reference}] ` : ''}${card.description}`
                : `${card.reference ? `Référence officielle : ${card.reference} — ` : ''}Publication juridique Assurances & Conformité sur Juridoc.tn.`;

            items.push({
                id: card.url,
                title: card.title,
                date: card.date,
                source: 'Juridoc.tn',
                description: desc,
                url: card.url,
                isHighPriority: true,
                country: 'TN',
                sector: 'assurance',
                isFlash: isCnlctOrCga,
                flashType: isCnlctOrCga ? 'CGA' : undefined,
            });
        }

        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        console.log(`[NEWS FLOW] Juridoc.tn Assurances direct: ${items.length} textes extraits.`);
        return items.slice(0, 15);
    } catch (error) {
        console.error("[NEWS FLOW] Error in fetchFromJuridocAssurances:", error);
        return [];
    }
};

// 2. Source directe JORT Officiel (JO 2026 & Lois/Décrets/Arrêtés récents filtrés Assurances & Conformité)
const fetchFromJortJuridocLegacy = async (): Promise<NewsItem[]> => {
    try {
        const jortEndpoints = [
            'https://juridoc.tn/fr/les-dernieres-parutions/ajax?days=45&categorie=399', // Lois/Décrets/Arrêtés parus au JORT (45j)
            'https://juridoc.tn/fr/category/928/ajax?page=1', // JO 2026 Page 1 (20 derniers JORT)
            'https://juridoc.tn/fr/category/928/ajax?page=2', // JO 2026 Page 2 (JORT précédents)
        ];

        const settled = await Promise.allSettled(jortEndpoints.map(fetchJuridocAjaxEndpoint));
        const allCards = settled
            .filter((r): r is PromiseFulfilledResult<ParsedJuridocCard[]> => r.status === 'fulfilled')
            .flatMap((r) => r.value);

        const seenUrls = new Set<string>();
        const items: NewsItem[] = [];

        for (const card of allCards) {
            if (seenUrls.has(card.url)) continue;
            seenUrls.add(card.url);

            // RÈGLE STRICTE : N'extraire depuis la JORT QUE ce qui concerne la conformité et la veille des assurances
            if (!isInsuranceComplianceText(card.title, card.description)) {
                continue;
            }

            const refPrefix = card.reference ? `[${card.reference}] ` : '';
            items.push({
                id: card.url,
                title: card.reference && !card.title.includes(card.reference) && /journal officiel/i.test(card.title)
                    ? `${card.title} — Conformité / Assurances`
                    : card.title,
                date: card.date,
                source: 'JORT',
                description: card.description ? `${refPrefix}${card.description}` : `${refPrefix}Texte officiel JORT applicable à la veille conformité des assurances.`,
                url: card.url,
                isHighPriority: true,
                country: 'TN',
                sector: 'assurance',
                isFlash: true,
                flashType: 'JORT',
            });
        }

        // Complément Google News JORT Assurances si peu de textes récents remontés
        try {
            const parser = createRssParser();
            const qJort = encodeURIComponent('"JORT" Tunisie (assurance OR assurances OR CGA OR CTAF OR blanchiment OR "LCB-FT" OR "code des assurances") when:60d');
            const feed = await parser.parseURL(`https://news.google.com/rss/search?q=${qJort}&hl=fr&gl=TN&ceid=TN:fr`);
            if (feed?.items) {
                for (const item of sortRssItemsByDateDesc(feed.items)) {
                    if (!item.title || !item.link || seenUrls.has(item.link)) continue;
                    const desc = item.contentSnippet || '';
                    if (isForeignOrOffTopic(item.title, desc)) continue;
                    if (!isInsuranceComplianceText(item.title, desc)) continue;

                    seenUrls.add(item.link);
                    items.push({
                        id: item.guid || item.link,
                        title: item.title,
                        date: extractItemDate(item).toISOString().split('T')[0],
                        source: 'JORT',
                        description: desc || 'Publication JORT relative à la conformité des assurances.',
                        url: item.link,
                        isHighPriority: true,
                        country: 'TN',
                        sector: 'assurance',
                        isFlash: true,
                        flashType: 'JORT',
                    });
                }
            }
        } catch {
            // Repli optionnel ignoré si erreur réseau
        }

        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        console.log(`[NEWS FLOW] JORT Officiel Assurances/Conformité: ${items.length} textes extraits.`);
        return items.slice(0, 12);
    } catch (error) {
        console.error("[NEWS FLOW] Error in fetchFromJortDirect:", error);
        return [];
    }
};

const JORT_DATA_INDEX_URL = 'https://index.jort.tn/';
const JORT_AUTH_SEARCH_API_URL = 'https://api.jort.tn/v1/search';
const JORT_AUTH_ISSUES_API_URL = 'https://api.jort.tn/v1/issues/journal-officiel';
const JORT_PUBLIC_SEARCH_API_URL = 'https://api.jort.tn/search';
const JORT_PUBLIC_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
    'Accept': 'application/json, text/plain, */*',
    'Accept-Language': 'fr-FR,fr;q=0.9,ar;q=0.8,en;q=0.7',
    'Origin': 'https://jort.tn',
    'Referer': 'https://jort.tn/',
};

type JortIndexData = {
    generated_at?: string;
    collections?: Array<{
        id?: string;
        years?: Record<string, { ar?: number; fr?: number }>;
    }>;
};

type JortSearchResult = {
    collection?: string;
    language?: string;
    year?: number | string;
    issue?: string | number;
    pdf_url?: string;
    jort_url?: string;
    page?: number | string;
    snippet?: string;
};

type JortSearchResponse = {
    results?: JortSearchResult[];
};

type JortValidHit = {
    query: { language: 'ar' | 'fr'; query: string; label: string };
    year: number;
    issue: number;
    page: number;
    language: 'ar' | 'fr';
    snippet: string;
    jortUrl?: string;
    pdfUrl?: string;
};

type JortArticleHeading = {
    articleNum: number;
    page: number;
    snippet: string;
    normalizedHeading: string;
    relevantToInsurance: boolean;
    expandedTitle?: string;
    expandedOpening?: string;
};

type JortPageGroup = {
    year: number;
    issue: number;
    page: number;
    language: 'ar' | 'fr';
    snippets: string[];
    labels: string[];
    searchTerms: string[];
    jortUrl?: string;
    pdfUrl?: string;
    fullPageText?: string;
    headings: JortArticleHeading[];
    prevPageHeadings: JortArticleHeading[];
};

type JortStructuredArticleEntry = {
    page: number;
    articleLabel: string;
    codeReference?: string;
    briefTitle: string;
    summary: string;
    textAnchor: string;
    excerpt: string;
    isSectorAssurance: boolean;
    isCoreCompliance: boolean;
};

function toWesternDigits(value: string): string {
    return value
        .replace(/[٠-٩]/g, digit => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
        .replace(/[۰-۹]/g, digit => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)));
}

function buildJortDirectAndViewerUrls(params: {
    language: 'ar' | 'fr';
    year: number;
    issueNo: string;
    page: number;
    pdfUrl?: string;
    jortUrl?: string;
    textAnchor?: string;
}): { url: string; openAccessUrl: string } {
    const rawPdf = params.pdfUrl?.trim();
    const canonicalPdfUrl = rawPdf && rawPdf.startsWith('https://jort.tn/pdf/')
        ? (rawPdf.endsWith('/') ? rawPdf : rawPdf + '/')
        : 'https://jort.tn/pdf/journal-officiel/' + params.language + '/' + params.year + '/' + params.issueNo + '/';
    const canonicalViewUrl = 'https://jort.tn/view/journal-officiel/' + params.language + '/' + params.year + '/' + params.issueNo + '/';
    const baseViewUrl = params.jortUrl ? params.jortUrl.split('#')[0] : canonicalViewUrl;
    const viewDeepUrl = params.textAnchor && params.textAnchor.trim()
        ? `${baseViewUrl}#:~:text=${encodeURIComponent(params.textAnchor.trim())}`
        : `${baseViewUrl}#page=${params.page}`;

    // Accès JORT ouvre directement le PDF à la page exacte; le lien secondaire ouvre la lecture web positionnée sur l'article.
    return {
        url: viewDeepUrl,
        openAccessUrl: canonicalPdfUrl + '#page=' + params.page,
    };
}

function parseArticleNumbersFromText(text: string): number[] {
    const clean = toWesternDigits(text);
    const nums: number[] = [];
    const rx = /(?:ا?لفصل|Article)\s+(\d+)/gi;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(clean)) !== null) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n >= 1 && n <= 999 && !nums.includes(n)) {
            nums.push(n);
        }
    }
    return nums;
}

function extractLeadingHeadingTitle(snippet: string, articleNum: number): string {
    const rawTrimmed = cleanSnippetEdges(toWesternDigits(snippet));
    // Pas de \b devant les lettres arabes (non-ASCII) : utiliser un séparateur explicite début / espace / ponctuation.
    const splitRx = new RegExp(`([\\s\\S]*?)(?:^|[\\s()»«.,;:])(?:ا?لفصل|Article)\\s+${articleNum}\\s*[-–:.]?\\s*([\\s\\S]*)`, 'i');
    const match = rawTrimmed.match(splitRx);
    if (!match) return rawTrimmed;
    const rawBefore = cleanSnippetEdges((match[1] || '').trim()).replace(/^[^(\n]*\)\s*/, '').trim();
    if (rawBefore.length >= 8) {
        return rawBefore;
    }
    const afterBody = cleanSnippetEdges((match[2] || '').trim());
    return afterBody || rawTrimmed;
}

function splitHeadingParts(snippet: string, articleNum: number): { before: string; after: string } {
    const raw = toWesternDigits(snippet).replace(/\.{2,}|…/g, ' ').replace(/\s+/g, ' ').trim();
    const splitRx = new RegExp(`([\\s\\S]*?)(?:^|[\\s()»«.,;:])(?:ا?لفصل|Article)\\s+${articleNum}\\s*[-–:.]?\\s*([\\s\\S]*)`, 'i');
    const m = raw.match(splitRx);
    if (!m) return { before: '', after: raw };
    return {
        before: (m[1] || '').trim(),
        after: (m[2] || '').trim(),
    };
}

function pickSearchQueryWords(text: string, fromEnd: boolean, maxWords = 3): string {
    const tokens = toWesternDigits(text)
        .replace(/^\s*(?:\d+\s*\)\s*)+/, '')
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .trim()
        .split(/\s+/)
        .filter(w => w.length >= 3);
    if (tokens.length === 0) return '';
    const slice = fromEnd ? tokens.slice(-maxWords) : tokens.slice(0, maxWords);
    return slice.join(' ');
}

async function fetchJortFullPagesIfAvailable(
    year: number,
    issueNo: string,
    language: 'ar' | 'fr',
    apiKey?: string
): Promise<Map<number, string>> {
    const pagesMap = new Map<number, string>();
    if (!apiKey) return pagesMap;
    try {
        const data = await fetchJortJson<any>(
            `${JORT_AUTH_ISSUES_API_URL}/${language}/${year}/${issueNo}`,
            `texte complet ${year}/${issueNo}`,
            { apiKey }
        );
        if (Array.isArray(data?.pages)) {
            data.pages.forEach((p: any, idx: number) => {
                const pageNum = Number(p?.page ?? idx + 1);
                const text = typeof p === 'string' ? p : String(p?.text || p?.content || p?.markdown || '');
                if (pageNum >= 1 && text.trim()) pagesMap.set(pageNum, text.trim());
            });
        } else if (typeof data?.markdown === 'string' || typeof data?.content === 'string') {
            const rawMd = String(data.markdown || data.content);
            const parts = rawMd.split(/<!--\s*page:(\d+)\s*-->/gi);
            for (let i = 1; i + 1 < parts.length; i += 2) {
                const pageNum = Number(parts[i]);
                const text = (parts[i + 1] || '').trim();
                if (pageNum >= 1 && text) pagesMap.set(pageNum, text);
            }
        }
    } catch {
        // Endpoint complet optionnel : repli transparent sur les recherches ciblées.
    }
    return pagesMap;
}

async function enrichJortPagesWithArticleHeaders(
    pageGroups: JortPageGroup[],
    searchBaseUrl: string,
    year: number,
    issue: number,
    apiKey?: string
): Promise<void> {
    if (pageGroups.length === 0) return;
    const dominantLang: 'ar' | 'fr' = pageGroups.some(p => p.language === 'ar') ? 'ar' : 'fr';
    const issueNo = String(issue).padStart(3, '0');

    // 1) Si l'API authentifiée expose le texte complet par page, le récupérer en une requête.
    const fullPages = await fetchJortFullPagesIfAvailable(year, issueNo, dominantLang, apiKey);
    if (fullPages.size > 0) {
        pageGroups.forEach(group => {
            const cur = fullPages.get(group.page) || '';
            const prev = fullPages.get(group.page - 1) || '';
            if (cur) group.fullPageText = (prev ? prev.slice(-700) + '\n' : '') + cur;
            const parsedNums = parseArticleNumbersFromText(cur);
            parsedNums.forEach(num => {
                const rx = new RegExp(`([^\\n]{0,120}\\n?\\s*(?:الفصل|Article)\\s+${num}\\s*[-–:][\\s\\S]{0,600})`, 'i');
                const seg = cur.match(rx)?.[1] || '';
                if (seg) {
                    const norm = normalizeComplianceSearchText(seg);
                    group.headings.push({
                        articleNum: num,
                        page: group.page,
                        snippet: seg.replace(/\s+/g, ' ').trim(),
                        normalizedHeading: norm,
                        relevantToInsurance: hasExplicitInsuranceSectorTerms(norm) || isInsuranceComplianceText('', seg),
                    });
                }
            });
        });
        return;
    }

    // 2) En mode recherche, récupérer les ancres d'articles de l'édition courante puis sonder les articles entourant chaque page.
    const keyword = dominantLang === 'ar' ? 'الفصل' : 'Article';
    const anchorsByPage = new Map<number, number[]>();
    try {
        const params = new URLSearchParams({
            q: keyword,
            collection: 'journal-officiel',
            lang: dominantLang,
            year: String(year),
            sort: 'newest',
            limit: '100',
        });
        const anchorResp = await fetchJortJson<JortSearchResponse>(
            searchBaseUrl + '?' + params.toString(),
            'ancres articles JORT',
            { apiKey }
        );
        (anchorResp.results || []).forEach(r => {
            const rIssue = Number(toWesternDigits(String(r.issue || '')).replace(/\D/g, ''));
            const rPage = Number(toWesternDigits(String(r.page || '')));
            if (rIssue !== issue || !Number.isFinite(rPage) || rPage < 1) return;
            const cleanSnip = decodeHtmlEntities(r.snippet || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            const headingRx = /(?:ا?لفصل|Article)\s+(\d+)\s*[-–:]/gi;
            const headingNums: number[] = [];
            let hm: RegExpExecArray | null;
            while ((hm = headingRx.exec(toWesternDigits(cleanSnip))) !== null) {
                const n = Number(hm[1]);
                if (Number.isFinite(n) && n >= 1 && n <= 999 && !headingNums.includes(n)) headingNums.push(n);
            }
            const nums = headingNums.length > 0 ? headingNums : parseArticleNumbersFromText(cleanSnip);
            if (nums.length > 0) {
                const existing = anchorsByPage.get(rPage) || [];
                nums.forEach(n => { if (!existing.includes(n)) existing.push(n); });
                anchorsByPage.set(rPage, existing);
            }
        });
    } catch {
        return;
    }

    const candidateNumbers = new Set<number>();
    pageGroups.forEach(group => {
        const snippetNums = group.snippets.flatMap(parseArticleNumbersFromText).filter(n => n <= 200);
        const pageAnchors = anchorsByPage.get(group.page) || [];
        const prevAnchors = anchorsByPage.get(group.page - 1) || [];
        const nextAnchors = anchorsByPage.get(group.page + 1) || [];

        const anchorBase = [...prevAnchors, ...pageAnchors];
        if (anchorBase.length > 0 || snippetNums.length > 0) {
            const minA = anchorBase.length > 0
                ? Math.max(1, Math.min(...anchorBase))
                : Math.max(1, Math.min(...snippetNums) - 2);
            const validNext = nextAnchors.filter(n => n >= minA && n <= minA + 10);
            const maxA = validNext.length > 0
                ? Math.max(...validNext)
                : (pageAnchors.length > 0 ? Math.max(...pageAnchors) + 3 : minA + 6);
            for (let n = minA; n <= maxA && n <= minA + 6; n++) {
                candidateNumbers.add(n);
            }
        }
    });

    const probeList = Array.from(candidateNumbers).slice(0, 12);
    if (probeList.length === 0) return;

    const probedByPage = new Map<number, JortArticleHeading[]>();
    const probeResults = await Promise.allSettled(probeList.map(async num => {
        const phrase = `"${keyword} ${num} -"`;
        const params = new URLSearchParams({
            q: phrase,
            collection: 'journal-officiel',
            lang: dominantLang,
            year: String(year),
            sort: 'newest',
            limit: '5',
        });
        const resp = await fetchJortJson<JortSearchResponse>(
            searchBaseUrl + '?' + params.toString(),
            `article ${num}`,
            { apiKey }
        );
        return { num, results: resp.results || [] };
    }));

    probeResults.forEach(res => {
        if (res.status !== 'fulfilled') return;
        const { num, results } = res.value;
        results.forEach(r => {
            const rIssue = Number(toWesternDigits(String(r.issue || '')).replace(/\D/g, ''));
            const rPage = Number(toWesternDigits(String(r.page || '')));
            if (rIssue !== issue || !Number.isFinite(rPage) || rPage < 1) return;
            const cleanSnip = decodeHtmlEntities(r.snippet || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            const heading: JortArticleHeading = {
                articleNum: num,
                page: rPage,
                snippet: cleanSnip,
                normalizedHeading: normalizeComplianceSearchText(cleanSnip),
                relevantToInsurance: hasExplicitInsuranceSectorTerms(normalizeComplianceSearchText(cleanSnip))
                    || isInsuranceComplianceText('', cleanSnip),
            };
            const list = probedByPage.get(rPage) || [];
            if (!list.some(h => h.articleNum === num)) list.push(heading);
            probedByPage.set(rPage, list);
        });
    });

    pageGroups.forEach(group => {
        group.headings = (probedByPage.get(group.page) || []).sort((a, b) => a.articleNum - b.articleNum);
        group.prevPageHeadings = (probedByPage.get(group.page - 1) || []).sort((a, b) => a.articleNum - b.articleNum);
    });

    // Étape d'expansion sur les articles pertinents détectés : élargir le titre (avant) et le début de l'article (après)
    const headingsToExpand: Array<{ group: JortPageGroup; heading: JortArticleHeading }> = [];
    pageGroups.forEach(group => {
        selectRelevantArticleHeadings(group).forEach(heading => {
            if (heading.page === group.page) {
                headingsToExpand.push({ group, heading });
            }
        });
    });

    const expTasks: Array<Promise<void>> = [];
    headingsToExpand.slice(0, 5).forEach(({ group, heading }) => {
        const { before, after } = splitHeadingParts(heading.snippet, heading.articleNum);
        const qTitle = pickSearchQueryWords(before, true, 3);
        const qOpen = pickSearchQueryWords(after, false, 3);

        if (qTitle && qTitle.length >= 4) {
            expTasks.push((async () => {
                try {
                    const params = new URLSearchParams({
                        q: `"${qTitle}"`,
                        collection: 'journal-officiel',
                        lang: dominantLang,
                        year: String(year),
                        sort: 'newest',
                        limit: '4',
                    });
                    const resp = await fetchJortJson<JortSearchResponse>(
                        searchBaseUrl + '?' + params.toString(),
                        `titre art.${heading.articleNum}`,
                        { apiKey }
                    );
                    const match = (resp.results || []).find(r =>
                        Number(toWesternDigits(String(r.issue || '')).replace(/\D/g, '')) === issue
                        && Number(toWesternDigits(String(r.page || ''))) === group.page
                    );
                    if (match?.snippet) {
                        const clean = decodeHtmlEntities(match.snippet).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                        const { before: fullBefore } = splitHeadingParts(clean, heading.articleNum);
                        heading.expandedTitle = cleanSnippetEdges(fullBefore || clean).replace(/^[^(\n]*\)\s*/, '').trim();
                    }
                } catch { }
            })());
        }

        if (qOpen && qOpen.length >= 4) {
            expTasks.push((async () => {
                try {
                    const params = new URLSearchParams({
                        q: `"${qOpen}"`,
                        collection: 'journal-officiel',
                        lang: dominantLang,
                        year: String(year),
                        sort: 'newest',
                        limit: '4',
                    });
                    const resp = await fetchJortJson<JortSearchResponse>(
                        searchBaseUrl + '?' + params.toString(),
                        `contenu art.${heading.articleNum}`,
                        { apiKey }
                    );
                    const match = (resp.results || []).find(r =>
                        Number(toWesternDigits(String(r.issue || '')).replace(/\D/g, '')) === issue
                        && Number(toWesternDigits(String(r.page || ''))) === group.page
                    );
                    if (match?.snippet) {
                        const clean = decodeHtmlEntities(match.snippet).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
                        const { after: fullAfter } = splitHeadingParts(clean, heading.articleNum);
                        heading.expandedOpening = cleanSnippetEdges(fullAfter || clean);
                    }
                } catch { }
            })());
        }
    });

    if (expTasks.length > 0) {
        await Promise.allSettled(expTasks);
    }
}

async function callJortArticleSynthesisAi(
    pageGroups: JortPageGroup[],
    issueLabel: string
): Promise<Array<{
    page: number;
    articleNumber: string;
    codeReference?: string;
    briefTitle: string;
    summary: string;
    textAnchor?: string;
}> | null> {
    if (pageGroups.length === 0) return null;

    const contextPayload = pageGroups.map(g => ({
        page: g.page,
        language: g.language,
        themes: g.labels,
        domainExcerpts: g.snippets,
        articleHeadingsOnPage: g.headings.map(h => ({
            article: h.articleNum,
            title: h.expandedTitle || extractLeadingHeadingTitle(h.snippet, h.articleNum),
            opening: h.expandedOpening || splitHeadingParts(h.snippet, h.articleNum).after,
            rawText: h.snippet,
        })),
        previousPageEndHeadings: g.prevPageHeadings.slice(-2).map(h => ({
            article: h.articleNum,
            title: h.expandedTitle || extractLeadingHeadingTitle(h.snippet, h.articleNum),
            opening: h.expandedOpening || splitHeadingParts(h.snippet, h.articleNum).after,
        })),
        ...(g.fullPageText ? { fullTextExcerpt: g.fullPageText.slice(0, 2600) } : {}),
    }));

    const prompt = `Tu es un juriste expert en conformité des assurances en Tunisie.
Voici des extraits officiels du Journal Officiel (${issueLabel}).
RÈGLES STRICTES :
1. Ne jamais inventer un numéro d'article ou une disposition absente des extraits fournis.
2. Séparer CHAQUE article distinct pertinent en un objet JSON séparé (ex: Article 34 séparé de Article 35 ; Article 45 seul), concernant les assurances, la réassurance, les victimes d'accidents de la circulation, la LCB-FT ou les données personnelles.
3. Si un même article commence à la fin d'une page (ex. p. 12) et se poursuit sur la suivante (ex. p. 13), le fusionner sur SA PAGE DE DÉBUT sans doublon.
4. Pour chaque article retenu, donne :
   - "page": numéro de la page où l'article débute (entier parmi les pages fournies),
   - "articleNumber": ex. "Article 34", "Article 35", "Article 45" (un seul numéro par objet, ou "Dispositions réglementaires" si aucun numéro n'apparaît),
   - "codeReference": référence éventuelle citée dans CET article (ex. "Art. 43 Code des assurances" ou "Art. 101 Code des assurances", sinon ""),
   - "briefTitle": titre bref en français (5 à 10 mots) fidèle à l'article, sans mentionner la page,
   - "summary": 1 seule phrase courte en français (<= 22 mots) résumant l'essentiel (mesures, taux ou objet), sans mots tronqués,
   - "textAnchor": court texte arabe exact débutant l'article pour ancrage web (ex. "الفصل 34" ou "الفصل 45").

Extraits JORT ${issueLabel} :
${JSON.stringify(contextPayload, null, 2)}

Réponds UNIQUEMENT par un tableau JSON valide sans texte ni markdown autour.`;

    const groqKey =
        process.env.GROQ_API_KEY ||
        process.env.GROQ_KEY ||
        process.env.GROQ_APIKEY ||
        process.env.GROQ_TOKEN ||
        process.env.NEXT_PUBLIC_GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;

    let rawText = '';
    if (groqKey) {
        const groqModels = Array.from(new Set([
            process.env.GROQ_MODEL?.trim(),
            'llama-3.3-70b-versatile',
            'llama-3.1-8b-instant',
        ].filter((m): m is string => Boolean(m && m.length > 0))));

        for (const model of groqModels) {
            try {
                const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${groqKey}`,
                    },
                    body: JSON.stringify({
                        model,
                        messages: [{ role: 'user', content: prompt }],
                        temperature: 0.1,
                    }),
                    signal: AbortSignal.timeout(3500),
                });
                if (res.ok) {
                    const data: any = await res.json();
                    const candidate = String(data?.choices?.[0]?.message?.content || '')
                        .replace(/<think>[\s\S]*?<\/think>/gi, '')
                        .trim();
                    if (candidate) {
                        rawText = candidate;
                        break;
                    }
                } else if (res.status === 401 || res.status === 403 || res.status === 429) {
                    console.warn('[NEWS FLOW] JORT Groq HTTP ' + res.status);
                    break;
                }
            } catch {
                break;
            }
        }
    }

    if (!rawText && geminiKey) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey.trim())}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: prompt }] }],
                        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
                    }),
                    signal: AbortSignal.timeout(3500),
                }
            );
            if (res.ok) {
                const data: any = await res.json();
                rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
            } else {
                console.warn('[NEWS FLOW] JORT Gemini HTTP ' + res.status);
            }
        } catch {
            // Repli déterministe.
        }
    }

    if (!rawText) return null;
    try {
        const jsonMatch = rawText.match(/\[[\s\S]*\]/);
        const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : rawText);
        if (!Array.isArray(parsed) || parsed.length === 0) return null;

        const validPages = new Set(pageGroups.map(g => g.page));
        const validNums = new Set<number>();
        pageGroups.forEach(g => {
            g.headings.forEach(h => validNums.add(h.articleNum));
            g.prevPageHeadings.forEach(h => validNums.add(h.articleNum));
            parseArticleNumbersFromText(g.snippets.join(' ')).forEach(n => validNums.add(n));
        });

        const cleaned = parsed
            .filter((entry: any) =>
                entry
                && typeof entry.briefTitle === 'string'
                && entry.briefTitle.trim().length >= 8
                && validPages.has(Number(entry.page))
            )
            .map((entry: any) => {
                const rawArt = String(entry.articleNumber || '').trim();
                const mentionedNums = parseArticleNumbersFromText(rawArt);
                const safeArticle = mentionedNums.length === 0 || mentionedNums.every(n => validNums.has(n))
                    ? (rawArt || 'Dispositions réglementaires')
                    : 'Dispositions réglementaires';
                return {
                    page: Number(entry.page),
                    articleNumber: safeArticle,
                    codeReference: typeof entry.codeReference === 'string' && entry.codeReference.trim() ? entry.codeReference.trim() : undefined,
                    briefTitle: String(entry.briefTitle).replace(/\(p\.\s*\d+\)/gi, '').trim(),
                    summary: String(entry.summary || entry.briefTitle).replace(/\bpage\s+\d+\b/gi, '').trim(),
                    textAnchor: typeof entry.textAnchor === 'string' && entry.textAnchor.trim()
                        ? entry.textAnchor.trim()
                        : (typeof entry.highlightTerm === 'string' && entry.highlightTerm.trim() ? entry.highlightTerm.trim() : undefined),
                };
            });

        return cleaned.length > 0 ? cleaned : null;
    } catch {
        return null;
    }
}

function cleanSnippetEdges(raw: string): string {
    return raw
        .replace(/^\.{2,}/u, '')
        .replace(/\.{2,}$/u, '')
        .replace(/^[^"»\n]*["»]\.\s*/u, '')
        .replace(/\s+(?:ا?لفص|ا?لف|بن|عن|من|على|في|[\u0621-\u064A])\s*$/u, '')
        .replace(/^\s*[-–:]\s*/, '')
        .replace(/…/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function extractCodeInsuranceRefs(rawText: string): string[] {
    const clean = toWesternDigits(rawText);
    const refs: string[] = [];
    const rx = /(?:الفصل|Article)\s+(\d+)\s+(?:من\s+مجلة\s+الت[أا]مين|du\s+code\s+des\s+assurances)/gi;
    let m: RegExpExecArray | null;
    while ((m = rx.exec(clean)) !== null) {
        const ref = `Art. ${m[1]} Code des assurances`;
        if (!refs.includes(ref)) refs.push(ref);
    }
    return refs;
}

function selectRelevantArticleHeadings(group: JortPageGroup): JortArticleHeading[] {
    const domainNormalized = normalizeComplianceSearchText(group.snippets.join(' '));
    const domainTokens = domainNormalized
        .split(/\s+/)
        .filter(t => t.length >= 4 && !['التامين', 'تامين', 'الفصل', 'مجلة', 'العمل', 'قانون'].includes(t));

    // Filtrer les articles non pertinents explicitement identifiés par leur titre (ex: lait, TVA maritime, dons, solidarité générique).
    const directlyRelevant = group.headings.filter(h => {
        if (h.relevantToInsurance) return true;
        // Détecter un lien direct par chevauchement de locution d'ouverture (ex. "تتكفل الدولة" sur Art. 45).
        const headingBody = h.normalizedHeading.split(/[-–:]/).slice(1).join(' ').trim();
        const sharedCount = domainTokens.filter(tok => headingBody.includes(tok) || h.normalizedHeading.includes(tok)).length;
        return sharedCount >= 2;
    });

    if (directlyRelevant.length > 0) return directlyRelevant;

    // Si aucun article sur la page courante ne correspond mais qu'un article pertinent de la page précédente déborde (ex: Art. 45 p.12 -> p.13)
    const prevRelevant = group.prevPageHeadings.filter(h => {
        if (h.relevantToInsurance) return true;
        const sharedCount = domainTokens.filter(tok => h.normalizedHeading.includes(tok)).length;
        return sharedCount >= 2;
    });
    return prevRelevant;
}

async function fetchJortJson<T>(
    url: string,
    label: string,
    options: { apiKey?: string }
): Promise<T> {
    const headers: Record<string, string> = options.apiKey
        ? {
            Authorization: 'Bearer ' + options.apiKey,
            Accept: 'application/json',
        }
        : JORT_PUBLIC_HEADERS;

    const response = await fetch(url, {
        headers,
        // Une seule collecte horaire côté serveur évite de consommer le quota de l'API officielle.
        ...(options.apiKey ? { next: { revalidate: 60 * 60 } } : { cache: 'no-store' as const }),
        signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) {
        throw new Error('JORT ' + label + ' HTTP ' + response.status + '.');
    }
    return await response.json() as T;
}

function getTunisDate(isoTimestamp?: string): string {
    const parsed = isoTimestamp ? new Date(isoTimestamp) : new Date();
    const date = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Tunis',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
    return values.year + '-' + values.month + '-' + values.day;
}

const JORT_SEARCH_QUERIES: Array<{ language: 'ar' | 'fr'; query: string; label: string }> = [
    { language: 'ar', query: 'مؤسسات التأمين', label: 'assurance' },
    { language: 'ar', query: 'مجلة التأمين', label: 'Code des assurances' },
    { language: 'ar', query: 'التأمين', label: 'assurance' },
    { language: 'ar', query: 'غسل الأموال', label: 'lutte contre le blanchiment' },
    { language: 'ar', query: 'تمويل الإرهاب', label: 'financement du terrorisme' },
    { language: 'ar', query: 'لجنة التحاليل المالية', label: 'CTAF / LCB-FT' },
    { language: 'ar', query: 'المعطيات الشخصية', label: 'données personnelles' },
    { language: 'fr', query: 'code des assurances', label: 'Code des assurances' },
    { language: 'fr', query: 'assurance', label: 'assurance' },
    { language: 'fr', query: 'blanchiment', label: 'lutte contre le blanchiment' },
    { language: 'fr', query: 'LCB-FT', label: 'LCB-FT' },
    { language: 'fr', query: 'données personnelles', label: 'données personnelles' },
];

async function executeJortSearchTier(
    baseUrl: string,
    currentYear: number,
    apiKey?: string
): Promise<{ hits: JortValidHit[]; failedCount: number; totalCount: number }> {
    const searchResponses = await Promise.allSettled(JORT_SEARCH_QUERIES.map(async query => {
        const params = new URLSearchParams({
            q: query.query,
            collection: 'journal-officiel',
            year: String(currentYear),
            sort: 'newest',
            limit: '100',
        });
        if (query.language === 'fr') {
            params.set('lang', 'fr');
        }
        const response = await fetchJortJson<JortSearchResponse>(
            baseUrl + '?' + params.toString(),
            'recherche ' + query.language.toUpperCase() + ' (' + query.label + ')',
            { apiKey }
        );
        return { query, results: response.results || [] };
    }));

    const failedCount = searchResponses.filter(response => response.status === 'rejected').length;
    const hits: JortValidHit[] = [];

    searchResponses.forEach(response => {
        if (response.status !== 'fulfilled') return;
        const { query, results } = response.value;
        results.forEach(result => {
            const resultYear = Number(toWesternDigits(String(result.year || '')));
            const resultIssue = Number(toWesternDigits(String(result.issue || '')).replace(/\D/g, ''));
            const page = Number(toWesternDigits(String(result.page || '')));
            const language: 'ar' | 'fr' = result.language === 'fr' ? 'fr' : query.language;
            const snippet = decodeHtmlEntities(result.snippet || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
            if (result.collection !== 'journal-officiel'
                || resultYear !== currentYear
                || !Number.isFinite(resultIssue)
                || resultIssue < 1
                || !Number.isFinite(page)
                || page < 1
                || !snippet
                || !isInsuranceComplianceText('', snippet)
                || isIrrelevantNoise('JORT', snippet)) return;
            hits.push({
                query,
                year: resultYear,
                issue: resultIssue,
                page,
                language,
                snippet,
                jortUrl: result.jort_url,
                pdfUrl: result.pdf_url,
            });
        });
    });

    return { hits, failedCount, totalCount: JORT_SEARCH_QUERIES.length };
}

const JORT_PUBLIC_HEADERS: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json',
};

const sleepMs = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

function cleanJortSearchSnippet(raw?: string): string {
    if (!raw) return '';
    return decodeHtmlEntities(raw.replace(/<\/?mark>/gi, ''))
        .replace(/^\.{3}/, '')
        .replace(/\.{3}$/, '');
}

function cleanRawJortSnippetPreserveNewlines(raw?: string): string {
    if (!raw) return '';
    return raw
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&quot;/gi, '"')
        .replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, "'")
        .replace(/<\/?mark>/gi, '')
        .replace(/^\.{3}/, '')
        .replace(/\.{3}$/, '');
}

function isJortArticleHeading(text: string, articleNum: number): boolean {
    const pattern = new RegExp(`(?:^|\\n)\\s*(?:#{1,6}\\s*)?(?:الفصل|Article)\\s*${articleNum}\\s*(?:[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i');
    return pattern.test(text);
}

function normalizeJortAlignWithMap(s: string): { norm: string; idxMap: number[] } {
    const out: string[] = [];
    const idxMap: number[] = [];
    let i = 0;
    let lastSpace = false;
    while (i < s.length) {
        let ch = s[i];
        if ((ch >= '\u064B' && ch <= '\u0652') || ch === '\u0670') {
            i += 1;
            continue;
        }
        if (ch === 'أ' || ch === 'إ' || ch === 'آ') ch = 'ا';
        else if (ch === 'ى') ch = 'ي';
        else if ('-\u2013.,:;()«»"\''.includes(ch)) ch = ' ';

        if (/\s/.test(ch)) {
            if (out.length > 0 && !lastSpace) {
                out.push(' ');
                idxMap.push(i + 1);
                lastSpace = true;
            }
            i += 1;
            continue;
        }

        if (ch === '%' && i + 1 < s.length && /\d/.test(s[i + 1])) {
            let j = i + 1;
            while (j < s.length && /\d/.test(s[j])) {
                out.push(s[j]);
                idxMap.push(j + 1);
                j += 1;
            }
            out.push('%');
            idxMap.push(j);
            lastSpace = false;
            i = j;
            continue;
        }

        out.push(ch);
        idxMap.push(i + 1);
        lastSpace = false;
        i += 1;
    }
    return { norm: out.join(''), idxMap };
}

function mergeJortForwardStrict(doc: string, snip: string): string | null {
    const tailRaw = doc.slice(-260);
    const nTail = normalizeJortAlignWithMap(tailRaw).norm.trimEnd();
    const { norm: nSnip, idxMap: mapSnip } = normalizeJortAlignWithMap(snip);

    // Empêcher toute collision entre deux lois d'années différentes sur une même page (ex: 2024 vs 2000)
    const yearsTail = nTail.slice(-65).match(/\b(?:19\d\d|20\d\d)\b/g);
    const yearsSnip = nSnip.slice(0, 48).match(/\b(?:19\d\d|20\d\d)\b/g);
    if (yearsTail && yearsSnip && yearsTail[yearsTail.length - 1] !== yearsSnip[0]) {
        return null;
    }

    const startOffsets = [0];
    const firstSp = nSnip.indexOf(' ');
    if (firstSp > 0 && firstSp <= 10) {
        startOffsets.push(firstSp + 1);
    }

    for (const offset of startOffsets) {
        const rem = nSnip.slice(offset);
        const maxK = Math.min(nTail.length, rem.length);
        for (let k = maxK; k >= 17; k--) {
            const sub = rem.slice(0, k);
            const wordCount = sub.trim().split(/\s+/).filter(Boolean).length;
            if (nTail.endsWith(sub) && (wordCount >= 3 || sub.length >= 21)) {
                if (offset + k < nSnip.length - 2) {
                    const rawCut = mapSnip[offset + k - 1];
                    const add = snip.slice(rawCut);
                    if (add.trim().length >= 3) {
                        const needSp = Boolean(
                            doc &&
                            !/\s$/.test(doc) &&
                            rawCut > 0 &&
                            /\s/.test(snip[rawCut - 1]) &&
                            !/^\s/.test(add)
                        );
                        return doc + (needSp ? ' ' : '') + add;
                    }
                }
            }
        }
    }
    return null;
}

function mergeJortBackwardStrict(doc: string, snip: string): string | null {
    const headRaw = doc.slice(0, 260);
    const nHead = normalizeJortAlignWithMap(headRaw).norm.trimStart();
    const { norm: nSnip, idxMap: mapSnip } = normalizeJortAlignWithMap(snip);
    const nSnipR = nSnip.trimEnd();

    const endOffsets = [nSnipR.length];
    const lastSp = nSnipR.lastIndexOf(' ');
    if (lastSp > 14) endOffsets.push(lastSp);

    for (const endPos of endOffsets) {
        const snipSub = nSnip.slice(0, endPos);
        const maxK = Math.min(nHead.length, snipSub.length);
        for (let k = maxK; k >= 15; k--) {
            const pref = nHead.slice(0, k);
            const wordCount = pref.trim().split(/\s+/).filter(Boolean).length;
            if (snipSub.endsWith(pref) && (wordCount >= 2 || pref.length >= 18)) {
                if (endPos - k > 3) {
                    const rawEnd = mapSnip[endPos - k - 1];
                    const preAdd = snip.slice(0, rawEnd);
                    if (preAdd.trim().length >= 3) {
                        const needSp = !/\s$/.test(preAdd) && !/^\s/.test(doc);
                        return preAdd + (needSp ? ' ' : '') + doc;
                    }
                }
            }
        }
    }
    return null;
}

async function fetchPublicJortSearchJson(query: string, year: number): Promise<JortSearchResponse | null> {
    const params = new URLSearchParams({
        q: query,
        collection: 'journal-officiel',
        year: String(year),
        sort: 'newest',
        limit: '25',
    });
    const url = 'https://api.jort.tn/search?' + params.toString();
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const res = await fetch(url, {
                headers: JORT_PUBLIC_HEADERS,
                cache: 'no-store',
                signal: AbortSignal.timeout(6500),
            });
            if (res.status === 429 && attempt === 0) {
                await sleepMs(1100);
                continue;
            }
            if (!res.ok) return null;
            return (await res.json()) as JortSearchResponse;
        } catch {
            if (attempt === 0) await sleepMs(300);
        }
    }
    return null;
}

interface JortExtractedArticle {
    heading: string;
    opening: string;
    clauses: string[];
    fullVerbatim?: string;
    coverage: 'complete' | 'partial';
    sourceMode: 'api-v1-full' | 'public-search-reconstructed' | 'cached-metadata';
}

function sliceJortArticleFromIssuePages(
    pagesText: Array<{ page: number; text: string }>,
    targetPage: number,
    articleNum?: number
): JortExtractedArticle | null {
    const relevant = pagesText
        .filter(p => p.page >= Math.max(1, targetPage - 1) && p.page <= targetPage + 2)
        .sort((a, b) => a.page - b.page);
    if (relevant.length === 0) return null;

    const combined = relevant.map(p => p.text).join('\n\n');
    const cleanText = combined
        .replace(/الرائد الرسمي للجمهورية التونسية[^\n]*\n?/g, '')
        .replace(/\bعدد\s+\d{1,3}\s*\n/g, '')
        .replace(/\bصفحة\s+\d{1,4}\s*\n/g, '');

    if (!articleNum) {
        const targetOnly = pagesText.find(p => p.page === targetPage)?.text || cleanText;
        return {
            heading: '',
            opening: targetOnly.trim(),
            clauses: [],
            fullVerbatim: targetOnly.trim(),
            coverage: 'complete',
            sourceMode: 'api-v1-full',
        };
    }

    const artRegex = new RegExp(`(?:^|\\n)\\s*(?:#{1,6}\\s*)?(?:الفصل|Article)\\s*${articleNum}\\s*(?:[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`, 'i');
    const matchStart = artRegex.exec(cleanText);
    if (!matchStart) return null;

    // Capturer l'intitulé de section juste au-dessus du الفصل N
    const before = cleanText.slice(0, matchStart.index).trimEnd();
    const beforeLines = before.split(/\n+/).map(l => l.trim()).filter(Boolean);
    const headingParts: string[] = [];
    for (let i = beforeLines.length - 1; i >= 0; i--) {
        const line = beforeLines[i].replace(/^#+\s*/, '').trim();
        if (!line || /[.؛]$/.test(line) || /^(?:الفصل|Article)\s+\d+/i.test(line)) break;
        headingParts.unshift(line);
        if (headingParts.length >= 2) break;
    }
    const heading = headingParts.join(' — ').trim();

    const afterStart = cleanText.slice(matchStart.index);
    const nextArtRegex = /(?:^|\n)\s*(?:#{1,6}\s*)?(?:الفصل|Article)\s*(\d+)\s*(?:[.\-:\u2013]|\s+[.\-:\u2013])/gi;
    nextArtRegex.lastIndex = 5;
    let sliceEnd = afterStart.length;
    let nextMatch: RegExpExecArray | null;
    while ((nextMatch = nextArtRegex.exec(afterStart)) !== null) {
        if (Number(nextMatch[1]) !== articleNum) {
            sliceEnd = nextMatch.index;
            break;
        }
    }

    let bodyRaw = afterStart.slice(0, sliceEnd).trimEnd();
    // Retirer un éventuel titre de l'article suivant en bas du bloc
    const bodyLines = bodyRaw.split('\n');
    while (bodyLines.length > 2) {
        const tailLine = bodyLines[bodyLines.length - 1].trim();
        if (!tailLine) {
            bodyLines.pop();
            continue;
        }
        if (/^#{2,6}\s+/.test(tailLine) || (tailLine.length < 95 && !/[.؛)»]$/.test(tailLine) && !/^[-•*]/.test(tailLine))) {
            bodyLines.pop();
            continue;
        }
        break;
    }

    const bodyClean = bodyLines
        .map(l => l.replace(/^#{1,6}\s*/, ''))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    const fullVerbatim = heading ? `${heading}\n\n${bodyClean}` : bodyClean;
    return {
        heading,
        opening: bodyClean,
        clauses: [],
        fullVerbatim,
        coverage: 'complete',
        sourceMode: 'api-v1-full',
    };
}

async function fetchJortApiV1IssuePages(
    language: 'ar' | 'fr',
    year: number,
    issueStr: string,
    apiKey: string
): Promise<Array<{ page: number; text: string }> | null> {
    const paddedIssue = issueStr.padStart(3, '0');
    const url = `https://api.jort.tn/v1/issues/journal-officiel/${language}/${year}/${paddedIssue}`;
    try {
        const res = await fetch(url, {
            headers: {
                Authorization: `Bearer ${apiKey}`,
                Accept: 'application/json',
                'User-Agent': JORT_PUBLIC_HEADERS['User-Agent'],
            },
            cache: 'no-store',
            signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return null;
        const data: any = await res.json();
        const rawPages: any[] = Array.isArray(data?.pages) ? data.pages : Array.isArray(data?.results) ? data.results : [];
        if (rawPages.length === 0) return null;
        return rawPages
            .map((p: any, idx: number) => ({
                page: Number(p?.page ?? p?.page_number ?? idx + 1),
                text: String(p?.text ?? p?.content ?? p?.markdown ?? p?.ocr_text ?? '').trim(),
            }))
            .filter(p => p.text.length > 0);
    } catch {
        return null;
    }
}

async function reconstructJortArticleFromPublicSearch(params: {
    year: number;
    issue: string;
    page: number;
    articleNum?: number;
    maxCalls?: number;
    seedSnippets?: string[];
}): Promise<JortExtractedArticle | null> {
    const { year, issue, page, articleNum, maxCalls = 22, seedSnippets = [] } = params;
    const paddedIssue = String(issue).padStart(3, '0');
    let calls = 0;
    const seenQ = new Set<string>();

    const queryHits = async (q: string, pages: number[]): Promise<Array<{ lang: 'ar' | 'fr'; page: number; snip: string }>> => {
        const cleanQ = q.trim();
        if (!cleanQ || seenQ.has(cleanQ) || calls >= maxCalls) return [];
        seenQ.add(cleanQ);
        calls += 1;
        const resp = await fetchPublicJortSearchJson(cleanQ, year);
        if (calls > 1) await sleepMs(90);
        if (!resp?.results) return [];
        const out: Array<{ lang: 'ar' | 'fr'; page: number; snip: string }> = [];
        for (const r of resp.results) {
            const rIssue = String(r.issue || '').padStart(3, '0');
            const rPage = Number(r.page || 0);
            if (rIssue === paddedIssue && pages.includes(rPage)) {
                const snip = cleanRawJortSnippetPreserveNewlines(r.snippet);
                if (snip) out.push({ lang: r.language === 'fr' ? 'fr' : 'ar', page: rPage, snip });
            }
        }
        out.sort((a, b) => (a.page - b.page) || (a.lang === 'fr' ? -1 : 1));
        return out;
    };

    if (!articleNum) {
        const cleanSeeds = seedSnippets.filter(Boolean);
        return cleanSeeds.length > 0
            ? { heading: '', opening: cleanSeeds[0], clauses: cleanSeeds.slice(1), coverage: 'partial', sourceMode: 'public-search-reconstructed' }
            : null;
    }

    const h0 = await queryHits(`"الفصل ${articleNum}"`, [page]);
    let doc: string | null = null;
    for (const h of h0) {
        if (isJortArticleHeading(h.snip, articleNum) || new RegExp(`الفصل\\s*${articleNum}\\b`).test(h.snip)) {
            doc = h.snip;
            break;
        }
    }
    if (!doc) {
        const cleanSeeds = seedSnippets.filter(Boolean);
        return cleanSeeds.length > 0
            ? { heading: '', opening: cleanSeeds[0], clauses: cleanSeeds.slice(1), coverage: 'partial', sourceMode: 'public-search-reconstructed' }
            : null;
    }

    // 1. Remonter 1-2 pas en arrière pour capturer l'intitulé complet de la section
    for (let b = 0; b < 2; b++) {
        const head = doc.slice(0, 100);
        const hTrim = head && !/^\s/.test(head) ? head.replace(/^\S+/, '') : head;
        const hw = hTrim.match(/[\u0621-\u064A\u064B-\u06520-9]+/g) || [];
        if (hw.length >= 2) {
            const bh = await queryHits(hw.slice(0, 2).join(' '), [page]);
            let mergedBack = false;
            for (const h of bh) {
                const cand = mergeJortBackwardStrict(doc, h.snip);
                if (cand) {
                    doc = cand;
                    mergedBack = true;
                    break;
                }
            }
            if (!mergedBack) break;
        } else {
            break;
        }
    }

    let heading = '';
    const mArt = new RegExp(`(?:^|\\n)\\s*الفصل\\s*${articleNum}\\b`).exec(doc);
    if (mArt) {
        const pre = doc.slice(0, mArt.index).trim();
        if (pre) {
            const preLines = pre.split(/\n+/).map(l => l.replace(/^#+\s*/, '').trim()).filter(Boolean);
            const cleanPre: string[] = [];
            for (let i = preLines.length - 1; i >= 0; i--) {
                const ln = preLines[i];
                if (ln.endsWith('.') || /الفصل\s*\d+/.test(ln) || /^\d+-\s+/.test(ln)) break;
                cleanPre.unshift(ln);
            }
            heading = cleanPre.join(' ').trim();
        }
        doc = doc.slice(mArt.index).trimStart();
    }

    // 2. Marche avant stricte (ouverture continue)
    let curPage = page;
    let stalled = 0;
    let reachedEnd = false;
    const reserveForProbes = maxCalls <= 12 ? 4 : 7;
    let stepCap = Math.min(11, Math.max(2, maxCalls - calls - reserveForProbes));
    const nextArtPattern = new RegExp(`(?:^|\\n)\\s*(?:#{2,6}\\s*)?الفصل\\s*${articleNum + 1}\\s*(?:[.\\-:\\u2013]|\\s+[.\\-:\\u2013])`);

    while (stepCap > 0 && stalled < 3 && calls < maxCalls) {
        const mNext = nextArtPattern.exec(doc);
        if (mNext) {
            doc = doc.slice(0, mNext.index).trimEnd();
            reachedEnd = true;
            break;
        }
        const mNextSubHd = /\n\s*#{3,6}\s+[^\n]+$/.exec(doc);
        if (mNextSubHd && doc.length > 120) {
            doc = doc.slice(0, mNextSubHd.index).trimEnd();
            reachedEnd = true;
            break;
        }

        const tail = doc.slice(-115);
        const chopped = Boolean(tail && !/[\s.):،؛\n]$/.test(tail));
        const tTrim = chopped ? tail.replace(/\S+$/, '') : tail;
        const ws = tTrim.match(/[\u0621-\u064A\u064B-\u06520-9]+/g) || [];
        const wf = tail.match(/[\u0621-\u064A\u064B-\u06520-9]+/g) || [];
        const years = wf.slice(-6).filter(w => /^(?:19|20)\d\d$/.test(w));

        const cands: string[] = [];
        if (years.length > 0 && ws.length >= 2) {
            cands.push(Array.from(new Set([years[years.length - 1], ...ws.slice(-2)])).join(' '));
        }
        if (ws.length >= 2) cands.push(`"${ws.slice(-2).join(' ')}"`);
        if (wf.length >= 2) cands.push(`"${wf.slice(-2).join(' ')}"`);
        if (ws.length >= 3) cands.push(`"${ws.slice(-3).join(' ')}"`);
        if (wf.length >= 3) cands.push(`"${wf.slice(-3).join(' ')}"`);
        if (ws.length >= 4) cands.push(ws.slice(-4, -1).join(' '));

        const uniqueCands = Array.from(new Set(cands)).filter(c => !seenQ.has(c));
        if (uniqueCands.length === 0) break;

        let merged = false;
        for (const q of uniqueCands.slice(0, 2)) {
            const hits = await queryHits(q, [curPage, curPage + 1]);
            stepCap -= 1;
            for (const h of hits) {
                const cand = mergeJortForwardStrict(doc, h.snip);
                if (cand && cand.trim().length > doc.trim().length + 3) {
                    doc = cand;
                    curPage = h.page;
                    merged = true;
                    stalled = 0;
                    break;
                }
            }
            if (merged) break;
        }
        if (!merged) stalled += 1;
    }

    // 3. Collecter l'extrait voisin (الفصل N+1) pour interdire toute fuite inter-articles
    let nextNorm = '';
    if (!reachedEnd && calls < maxCalls) {
        const hn = await queryHits(`"الفصل ${articleNum + 1}"`, [page, page + 1]);
        for (const h of hn) {
            if (isJortArticleHeading(h.snip, articleNum + 1)) {
                nextNorm = normalizeJortAlignWithMap(h.snip).norm;
                break;
            }
        }
    }

    // 4. Clauses structurelles ciblées sur le SUJET EXACT de cet article (sans mélanger deux articles d'une même page)
    const clauses: string[] = [];
    const normOpen = normalizeJortAlignWithMap(`${heading} ${doc}`).norm;
    const seedUnique: string[] = [];

    for (const s of seedSnippets) {
        const ns = normalizeJortAlignWithMap(s).norm.trim();
        if (!ns || isJortArticleHeading(s, articleNum + 1) || isJortArticleHeading(s, articleNum - 1)) continue;
        if (nextNorm && ns.length > 18 && nextNorm.includes(ns.slice(4, 24))) continue;
        seedUnique.push(s);
    }

    const topicContext = normalizeJortAlignWithMap(`${heading} ${doc} ${seedUnique.join(' ')}`).norm;
    const topicProbes: string[] = [];

    if (/مؤسسات التامين|صناديق المشتركين|موارد الصندوق|الفصل 36/.test(topicContext)) {
        topicProbes.push(
            '"موارد الصندوق"',
            '"مساهمة مؤسسات التأمين" "بنسبة 1%"',
            '"ثلاثة (3) دينار" "قسط"',
            '"ثلاثين (30) دينار" "شخص معنوي"',
            '"الفصل 43" "انخراط فردي"',
            '"تضاف بعد عبارة" "الفصل 39"'
        );
    } else if (/تامين الصادرات|السوق الافريقية|الكوميسا|الفصل 101/.test(topicContext)) {
        topicProbes.push(
            '"صندوق ضمان مخاطر التصدير"',
            '"عقود تامين الصادرات"',
            '"الشركة المتصرفة" "تامين الصادرات"',
            '"إتفاقية خاصة" "الوزير المكلف بالمالية"'
        );
    } else if (/حوادث المرور|الفصل 18/.test(topicContext)) {
        topicProbes.push('"ضحايا حوادث المرور"');
    } else {
        // Sonde générique verrouillée sur les mots-clés propres à cet article
        const domainWords = (topicContext.match(/[\u0621-\u064A]{4,}/g) || []).filter(w => ![
            'الفصل', 'القانون', 'المؤرخ', 'ديسمبر', 'المتعلق', 'بقانون', 'المالية', 'تنقيحه',
            'واتمامه', 'بالنصوص', 'اللاحقة', 'وتعوض', 'اضاف', 'طالع', 'الفقرة', 'مجلة'
        ].includes(w));
        const uniqDomain = Array.from(new Set(domainWords)).slice(0, 3);
        if (uniqDomain.length >= 2) {
            topicProbes.push(`"${uniqDomain[0]} ${uniqDomain[1]}"`);
        }
    }

    const seenNorms = [normOpen];
    const addClauseIfClean = (rawSnip: string) => {
        const clean = rawSnip.replace(/^#+\s*/gm, '').trim();
        if (!clean || clean.length < 18) return;
        if (isJortArticleHeading(clean, articleNum + 1) || isJortArticleHeading(clean, articleNum - 1)) return;
        if (/^\d+-\s+دعم/.test(clean)) return;
        const nSn = normalizeJortAlignWithMap(clean).norm.trim();
        if (nextNorm && nSn.length > 18 && nextNorm.includes(nSn.slice(4, 24))) return;

        const mergedIntoOpen = mergeJortForwardStrict(doc, clean);
        if (mergedIntoOpen) {
            doc = mergedIntoOpen;
            seenNorms[0] = normalizeJortAlignWithMap(`${heading} ${doc}`).norm;
            return;
        }

        const core = nSn.length > 26 ? nSn.slice(4, 24) : nSn;
        if (core && seenNorms.some(sn => sn.includes(core))) return;

        for (let idx = 0; idx < clauses.length; idx++) {
            const mc = mergeJortForwardStrict(clauses[idx], clean);
            if (mc) {
                clauses[idx] = mc;
                seenNorms.push(nSn);
                return;
            }
        }
        clauses.push(clean);
        seenNorms.push(nSn);
    };

    for (const s of seedUnique) {
        addClauseIfClean(s);
    }

    for (const pq of topicProbes) {
        if (calls >= maxCalls) break;
        const hits = await queryHits(pq, [page, page + 1]);
        if (hits.length > 0) {
            // Vérifier que les extraits sur page partagée restent dans le thème ou sont liés par phrase exacte
            addClauseIfClean(hits[0].snip);
        }
    }

    return {
        heading: formatCleanArabicJortText(heading).replace(/^(?:ية|ة)\s+(?=\()/, ''),
        opening: formatCleanArabicJortText(doc),
        clauses: clauses.map(formatCleanArabicJortText),
        coverage: reachedEnd ? 'complete' : 'partial',
        sourceMode: 'public-search-reconstructed',
    };
}

function formatCleanArabicJortText(text: string): string {
    return text
        .replace(/^#{1,6}\s*/gm, '')
        .replace(/الك\s+وميسا/g, 'الكوميسا')
        .replace(/ضحا\s+يا/g, 'ضحايا')
        .replace(/الزلكا\s+ف/g, 'الزلكاف')
        .replace(/(^|[\n.:؛])\s*\(([1-9])\)\s+/g, '$1\n\n($2) ')
        .replace(/\s+-\s+(?=(?:مساهمة|بالنسبة|الموارد))/g, '\n- ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

function cleanFrenchJortSummaryText(text: string): string {
    return text
        .replace(/\bchapitres?\s+(\d+)/gi, (_m, n) => `Article ${n}`)
        .replace(/\bdu\s+Article\b/g, "de l'Article")
        .replace(/\bau\s+Article\b/g, "à l'Article")
        .replace(/\bEt\s+Mesa\s+et\s+Zalkaf\b/gi, '(COMESA et ZLECAf)')
        .replace(/\b\(?Al-K,?\s*Maysa\s+et\s+Zalkaf\)?/gi, '(COMESA et ZLECAf)')
        .replace(/\bMesa\s+et\s+Zalkaf\b/gi, 'COMESA et ZLECAf')
        .replace(/\bassume\s+la\s+responsabilité\s+de\s+[\.\u2026]*$/gi, "assure la prise en charge par l'État.")
        .replace(/\s+/g, ' ')
        .trim();
}

function preprocessArabicForTranslation(arabic: string): string {
    return formatCleanArabicJortText(arabic)
        .replace(/^(?:ية|ة|مين|لى)\s+(?=[\(\u0621-\u064A])/, '')
        .replace(/\(?\s*الك\s*وميسا\s+والزلكاف\s*\)?/g, '(COMESA et ZLECAf)')
        .replace(/\(الكوميسا والزلكاف\)/g, '(COMESA et ZLECAf)')
        .replace(/الكوميسا والزلكاف/g, 'COMESA et ZLECAf')
        .replace(/مجلة التأمين/g, 'Code des assurances')
        .trim();
}

async function generateJortFrenchSynthesisAndTranslation(params: {
    articleLabel: string;
    issueLabel: string;
    arabicHeading?: string;
    arabicBody: string;
    additionalClauses?: string[];
    includeFullTranslation: boolean;
}): Promise<{ briefTitle: string; frenchSummary: string; frenchTranslation: string }> {
    const { articleLabel, issueLabel, arabicHeading, arabicBody, additionalClauses = [], includeFullTranslation } = params;
    const rawCombinedAr = [arabicHeading, arabicBody, ...additionalClauses].filter(Boolean).join('\n\n').trim();
    const cleanedArForAi = rawCombinedAr.slice(0, 4500);

    const groqKey =
        process.env.GROQ_API_KEY ||
        process.env.GROQ_KEY ||
        process.env.GROQ_APIKEY ||
        process.env.GROQ_TOKEN ||
        process.env.NEXT_PUBLIC_GROQ_API_KEY;
    const geminiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;

    const systemInstruction = `Tu es un juriste expert en réglementation tunisienne des assurances (Code des assurances, Loi de finances, JORT).
À partir de l'extrait authentique du JORT fourni (sans jamais inventer ni extrapoler ce qui n'y figure pas), produis un JSON strict :
{
  "briefTitle": "Titre court en français (6 à 12 mots, fidèle au thème exact de l'article)",
  "frenchSummary": "Résumé opérationnel précis en français (2 phrases max, incluant impérativement les taux, montants en DT, durées, articles/lois modifiés si présents)",
  "frenchTranslation": "${includeFullTranslation ? 'Traduction fidèle, complète et structurée en français de tout le texte arabe fourni (garder la numérotation et les puces)' : ''}"
}
Interdictions : pas de troncature, pas d'invention, pas d'anglicisme ni de fautes de traduction littérale.`;

    const userPrompt = `${issueLabel} — ${articleLabel}\n\nTexte arabe officiel récupéré :\n${cleanedArForAi}`;

    if (groqKey) {
        const models = Array.from(new Set([
            process.env.GROQ_MODEL?.trim(),
            'llama-3.3-70b-versatile',
            'llama-3.1-8b-instant',
        ].filter((m): m is string => Boolean(m && m.length > 2))));

        for (const model of models) {
            try {
                const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${groqKey}`,
                    },
                    body: JSON.stringify({
                        model,
                        messages: [
                            { role: 'system', content: systemInstruction },
                            { role: 'user', content: userPrompt },
                        ],
                        temperature: 0.1,
                        response_format: { type: 'json_object' },
                    }),
                    signal: AbortSignal.timeout(6500),
                });
                if (!res.ok) continue;
                const data: any = await res.json();
                const content = String(data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
                const matchJson = content.match(/\{[\s\S]*\}/);
                if (matchJson) {
                    const parsed = JSON.parse(matchJson[0]);
                    if (parsed?.briefTitle && parsed?.frenchSummary) {
                        return {
                            briefTitle: cleanFrenchJortSummaryText(String(parsed.briefTitle)),
                            frenchSummary: cleanFrenchJortSummaryText(String(parsed.frenchSummary)),
                            frenchTranslation: String(parsed.frenchTranslation || '').trim(),
                        };
                    }
                }
            } catch {
                // Essayer modèle suivant / fallback
            }
        }
    }

    if (geminiKey) {
        try {
            const res = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        contents: [{ parts: [{ text: `${systemInstruction}\n\n${userPrompt}` }] }],
                        generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
                    }),
                    signal: AbortSignal.timeout(6500),
                }
            );
            if (res.ok) {
                const data: any = await res.json();
                const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '');
                const matchJson = rawText.match(/\{[\s\S]*\}/);
                if (matchJson) {
                    const parsed = JSON.parse(matchJson[0]);
                    if (parsed?.briefTitle && parsed?.frenchSummary) {
                        return {
                            briefTitle: cleanFrenchJortSummaryText(String(parsed.briefTitle)),
                            frenchSummary: cleanFrenchJortSummaryText(String(parsed.frenchSummary)),
                            frenchTranslation: String(parsed.frenchTranslation || '').trim(),
                        };
                    }
                }
            }
        } catch {
            // Fallback GTX déterministe
        }
    }

    // Fallback déterministe propre sans troncature ni erreurs grossières de traduction
    const cleanPiecesForGt = [arabicHeading, arabicBody, ...additionalClauses]
        .filter((x): x is string => Boolean(x && x.trim().length > 6))
        .map(p => preprocessArabicForTranslation(p))
        .map(p => p.length > 900 ? p.slice(0, 900) : p);

    const translatedChunks = await Promise.all(
        cleanPiecesForGt.slice(0, includeFullTranslation ? 6 : 3).map(async chunk => {
            const tr = await translateTextToFrench(chunk);
            return tr?.translated ? cleanFrenchJortSummaryText(tr.translated) : chunk;
        })
    );

    const frHeading = cleanPiecesForGt.length > 0 && arabicHeading
        ? (translatedChunks[0] || arabicHeading)
        : '';
    const frBodyParts = arabicHeading ? translatedChunks.slice(1) : translatedChunks;
    const summaryCandidate = [frHeading, frBodyParts[0], frBodyParts[1]]
        .filter(Boolean)
        .join(' — ')
        .trim();

    return {
        briefTitle: frHeading || `${articleLabel} (${issueLabel})`,
        frenchSummary: summaryCandidate || `${articleLabel} publié au JORT ${issueLabel}.`,
        frenchTranslation: translatedChunks.join('\n\n').trim(),
    };
}

export async function fetchJortArticleFullText(item: {
    id?: string;
    title?: string;
    date?: string;
    source?: string;
    url?: string;
    description?: string;
    originalTitle?: string;
    originalDescription?: string;
    jortMeta?: JortArticleMeta;
}): Promise<JortArticleFullTextResult> {
    const idParts = (item.id || '').match(/^jort:(\d{4}):(\d+):(ar|fr):p(\d+):/i);
    const titleIssueMatch = (item.title || '').match(/n°\s*(\d+)\s*\((\d{4})\)/i);
    const artMatch = (item.title || item.originalDescription || '').match(/\bArticle\s+(\d+)\b/i);

    const year = item.jortMeta?.year || (idParts ? Number(idParts[1]) : titleIssueMatch ? Number(titleIssueMatch[2]) : new Date().getFullYear());
    const issue = (item.jortMeta?.issue || (idParts ? idParts[2] : titleIssueMatch ? titleIssueMatch[1] : '001')).padStart(3, '0');
    const page = item.jortMeta?.page || (idParts ? Number(idParts[4]) : 1);
    const language: 'ar' | 'fr' = item.jortMeta?.language || (idParts?.[3] === 'fr' ? 'fr' : 'ar');
    const articleNum = item.jortMeta?.articleNumber ?? (artMatch ? Number(artMatch[1]) : undefined);

    const issueLabel = `n°${Number(issue)} (${year})`;
    const articleLabel = articleNum ? `Article ${articleNum}` : 'Disposition JORT';
    const officialUrl = item.url || `https://jort.tn/view/journal-officiel/${language}/${year}/${issue}/`;

    // 0. Si le texte complet verbatim a déjà été préchargé lors du fetch principal
    if (item.jortMeta?.fullText && item.jortMeta.fullText.trim().length > 60) {
        const syn = await generateJortFrenchSynthesisAndTranslation({
            articleLabel,
            issueLabel,
            arabicHeading: item.jortMeta.sectionHeading,
            arabicBody: item.jortMeta.fullText,
            includeFullTranslation: true,
        });
        return {
            articleLabel,
            issueLabel,
            date: item.date || '',
            arabicHeading: item.jortMeta.sectionHeading,
            arabicText: item.jortMeta.fullText,
            frenchSummary: syn.frenchSummary || item.description || '',
            frenchTranslation: syn.frenchTranslation,
            coverage: 'complete',
            sourceMode: 'api-v1-full',
            officialUrl,
        };
    }

    // 1. Priorité absolue : API officielle authentifiée si JORT_API_KEY est configurée
    const apiKey = process.env.JORT_API_KEY?.trim();
    if (apiKey) {
        const langOrder: Array<'ar' | 'fr'> = ['fr', 'ar'];
        for (const tryLang of langOrder) {
            const pages = await fetchJortApiV1IssuePages(tryLang, year, issue, apiKey);
            if (pages) {
                const sliced = sliceJortArticleFromIssuePages(pages, page, articleNum);
                if (sliced?.fullVerbatim) {
                    const syn = await generateJortFrenchSynthesisAndTranslation({
                        articleLabel,
                        issueLabel,
                        arabicHeading: sliced.heading,
                        arabicBody: sliced.fullVerbatim,
                        includeFullTranslation: true,
                    });
                    return {
                        articleLabel,
                        issueLabel,
                        date: item.date || '',
                        arabicHeading: sliced.heading,
                        arabicText: sliced.fullVerbatim,
                        frenchSummary: syn.frenchSummary || item.description || '',
                        frenchTranslation: syn.frenchTranslation,
                        coverage: 'complete',
                        sourceMode: 'api-v1-full',
                        officialUrl,
                    };
                }
            }
        }
    }

    // 2. Reconstruction stricte multi-clauses via API publique api.jort.tn/search
    const extracted = await reconstructJortArticleFromPublicSearch({
        year,
        issue,
        page,
        articleNum,
        maxCalls: 22,
        seedSnippets: item.jortMeta?.keyClauses || [],
    });

    if (extracted) {
        const syn = await generateJortFrenchSynthesisAndTranslation({
            articleLabel,
            issueLabel,
            arabicHeading: extracted.heading || item.jortMeta?.sectionHeading,
            arabicBody: extracted.opening,
            additionalClauses: extracted.clauses,
            includeFullTranslation: true,
        });
        return {
            articleLabel,
            issueLabel,
            date: item.date || '',
            arabicHeading: extracted.heading || item.jortMeta?.sectionHeading,
            arabicText: extracted.opening,
            additionalClauses: extracted.clauses.length > 0 ? extracted.clauses : undefined,
            frenchSummary: syn.frenchSummary || item.description || '',
            frenchTranslation: syn.frenchTranslation,
            coverage: extracted.coverage,
            sourceMode: extracted.sourceMode,
            officialUrl,
        };
    }

    const fallbackText = (item.originalDescription || item.description || '').trim();
    return {
        articleLabel,
        issueLabel,
        date: item.date || '',
        arabicHeading: item.jortMeta?.sectionHeading,
        arabicText: fallbackText || 'Contenu indisponible pour cet article.',
        frenchSummary: item.description || '',
        frenchTranslation: item.description || '',
        coverage: 'partial',
        sourceMode: 'cached-metadata',
        officialUrl,
    };
}

function jortSummaryNeedsEnrichment(
    titlePart: string,
    summary: string,
    recoveredArabic: string
): boolean {
    const combinedFr = `${titlePart} ${summary}`;
    if (
        !summary ||
        summary.length < 35 ||
        /[\u0600-\u06FF]/.test(combinedFr) ||
        /\b(?:du\s+Article|Chapitre\s+\d+|Et\s+Mesa|Zalkaf|assume\s+la\s+responsabilité|1\)\s+Les\s+dispositions)\b/i.test(combinedFr) ||
        /\s(?:de|du|des|à|au|et|pour)\s*\.{0,3}$/i.test(summary.trim())
    ) {
        return true;
    }
    const arHasRatesOrAmounts = /(?:\d+\s*%|%\s*\d+|\bدينار\b|\bشهرا\b|\bدنانير\b)/.test(recoveredArabic);
    const frMentionsNumbers = /(?:\d+\s*%|\bDT\b|\bdinars?\b|\bmois\b)/i.test(summary);
    if (arHasRatesOrAmounts && !frMentionsNumbers) return true;

    const arHasLawRef = /(?:القانون\s+عدد\s+\d+|الفصل\s+\d+\s+من)/.test(recoveredArabic);
    const frHasLawRef = /\b(?:art\.?|article|loi\s*n°?|code\s+des\s+assurances)\b/i.test(summary);
    return arHasLawRef && !frHasLawRef;
}

async function fetchFromJortLatestIssues(): Promise<NewsItem[]> {
    const apiKey = process.env.JORT_API_KEY?.trim();

    try {
        const currentYear = new Date().getFullYear();
        const indexPromise = fetchJortJson<JortIndexData>(JORT_DATA_INDEX_URL, 'index public', {}).catch(() => null);

        let searchMode: 'auth-api' | 'public-api' = 'public-api';
        let validHits: JortValidHit[] = [];
        let allSearchesFailed = false;

        if (apiKey) {
            const authTier = await executeJortSearchTier(JORT_AUTH_SEARCH_API_URL, currentYear, apiKey);
            validHits = authTier.hits;
            searchMode = 'auth-api';
            if (validHits.length === 0 && authTier.failedCount === authTier.totalCount) {
                console.warn('[NEWS FLOW] JORT API authentifiée indisponible, repli sur la recherche publique JORT.');
            }
        }

        // Repli automatique sur l'API publique JORT si la clé est absente ou si l'API authentifiée n'a rien renvoyé.
        if (validHits.length === 0) {
            const publicTier = await executeJortSearchTier(JORT_PUBLIC_SEARCH_API_URL, currentYear);
            if (publicTier.hits.length > 0) {
                validHits = publicTier.hits;
                searchMode = 'public-api';
            } else {
                allSearchesFailed = publicTier.failedCount === publicTier.totalCount;
            }
        }

        const index = await indexPromise;
        const indexYears = index?.collections?.find(collection => collection.id === 'journal-officiel')?.years;
        const indexIssueEntry = Object.entries(indexYears || {})
            .map(([year, counts]) => ({
                year: Number(year),
                issue: Math.max(Number(counts.ar || 0), Number(counts.fr || 0)),
            }))
            .filter(entry => entry.year === currentYear && entry.issue > 0)
            .sort((left, right) => right.issue - left.issue)[0];

        if (validHits.length === 0) {
            // Dernier repli vers Juridoc.tn (JO 2026) + Google News JORT Assurances si api.jort.tn est bloqué/indisponible.
            const legacyItems = await fetchFromJortJuridocLegacy();
            if (legacyItems.length > 0) {
                console.warn('[NEWS FLOW] JORT API sans résultat exploitable; repli actif via Juridoc.tn / Google News (' + legacyItems.length + ' textes).');
                return legacyItems;
            }
            if (allSearchesFailed) {
                throw new Error(apiKey
                    ? 'Toutes les recherches JORT ont échoué. Vérifiez la clé API, son accès et son quota.'
                    : 'JORT indisponible : configurez JORT_API_KEY ou vérifiez l’accès à api.jort.tn.');
            }
            console.warn('[NEWS FLOW] JORT : aucune publication pertinente trouvée dans les recherches de ' + currentYear + '.');
            return [];
        }

        // Retenir le numéro le plus récent qui contient réellement un article Assurance / Conformité.
        const latestSearchHit = [...validHits].sort((left, right) =>
            right.year - left.year || right.issue - left.issue
        )[0];

        const latestYear = latestSearchHit.year;
        const latestIssue = latestSearchHit.issue;
        const issueNumber = String(latestIssue).padStart(3, '0');
        const issueLabel = 'n°' + issueNumber + ' (' + latestYear + ')';
        const detectionDate = getTunisDate(index?.generated_at);
        const latestPublishedLabel = indexIssueEntry && indexIssueEntry.issue > latestIssue
            ? 'Dernier JORT vérifié : n°' + String(indexIssueEntry.issue).padStart(3, '0') + ' (' + currentYear + ') sans texte sectoriel ; dernier numéro pertinent : ' + issueLabel
            : 'Dernier numéro JORT vérifié : ' + issueLabel;

        const pageHits = new Map<string, JortPageGroup>();

        validHits
            .filter(hit => hit.year === latestYear && hit.issue === latestIssue)
            .forEach(hit => {
                const key = hit.year + ':' + hit.issue + ':' + hit.page;
                const existing = pageHits.get(key);
                if (!existing) {
                    pageHits.set(key, {
                        year: hit.year,
                        issue: hit.issue,
                        page: hit.page,
                        language: hit.language,
                        snippets: [hit.snippet],
                        labels: [hit.query.label],
                        searchTerms: [hit.query.query],
                        jortUrl: hit.jortUrl,
                        pdfUrl: hit.pdfUrl,
                        headings: [],
                        prevPageHeadings: [],
                    });
                    return;
                }

                if (!existing.labels.includes(hit.query.label)) existing.labels.push(hit.query.label);
                if (!existing.searchTerms.includes(hit.query.query)) existing.searchTerms.push(hit.query.query);
                if (hit.language === existing.language) {
                    if (!existing.snippets.includes(hit.snippet) && existing.snippets.length < 3) existing.snippets.push(hit.snippet);
                    if (!existing.jortUrl && hit.jortUrl) existing.jortUrl = hit.jortUrl;
                    if (!existing.pdfUrl && hit.pdfUrl) existing.pdfUrl = hit.pdfUrl;
                } else if (hit.language === 'ar' && existing.language !== 'ar') {
                    // Garder le texte arabe comme référence sans dupliquer la page.
                    existing.language = 'ar';
                    existing.snippets = [hit.snippet];
                    existing.searchTerms = [hit.query.query];
                    existing.jortUrl = hit.jortUrl;
                    existing.pdfUrl = hit.pdfUrl;
                }
            });

        const orderedGroups = Array.from(pageHits.values())
            .filter(g => !isJortBudgetTableOnly(g.snippets.join(' ')))
            .sort((a, b) => a.page - b.page);

        const activeSearchBase = searchMode === 'auth-api' ? JORT_AUTH_SEARCH_API_URL : JORT_PUBLIC_SEARCH_API_URL;
        await enrichJortPagesWithArticleHeaders(
            orderedGroups,
            activeSearchBase,
            latestYear,
            latestIssue,
            searchMode === 'auth-api' ? apiKey : undefined
        );

        // Synthèse IA (Groq / Gemini) pour identifier les numéros d'articles exacts et produire un résumé bref
        const aiEntries = await callJortArticleSynthesisAi(orderedGroups, issueLabel);
        const structuredEntries: JortStructuredArticleEntry[] = [];

        if (aiEntries && aiEntries.length > 0) {
            const seenKeys = new Set<string>();
            aiEntries.forEach((aiEntry, idx) => {
                const group = orderedGroups.find(g => g.page === aiEntry.page);
                if (!group) return;
                const dedupKey = `${aiEntry.page}:${normalizeComplianceSearchText(aiEntry.articleNumber)}`;
                if (seenKeys.has(dedupKey)) return;
                seenKeys.add(dedupKey);

                const rawCombined = [...group.headings.map(h => h.snippet), ...group.snippets].join(' … ');
                const normCombined = normalizeComplianceSearchText(rawCombined + ' ' + aiEntry.briefTitle + ' ' + aiEntry.summary);
                const isSectorAssurance = !isFalsePositiveAssuranceContext(normCombined) && (
                    hasExplicitInsuranceSectorTerms(normCombined)
                    || /assurance|reassurance|réassurance|bancassurance|cga|victimes d'accidents|تامين|التامين|ضحايا حوادث المرور/.test(normCombined)
                );
                const isCoreCompliance = /(blanchiment|financement du terrorisme|lcb-ft|lab-ft|ctaf|cnlct|غسل الاموال|تمويل الارهاب|لجنة التحاليل المالية)/.test(normCombined);
                const articleLabel = aiEntry.codeReference
                    ? `${aiEntry.articleNumber} (${aiEntry.codeReference})`
                    : aiEntry.articleNumber;

                const anchorNums = parseArticleNumbersFromText(aiEntry.articleNumber);
                const defaultAnchor = anchorNums.length > 0
                    ? `${group.language === 'ar' ? 'الفصل' : 'Article'} ${anchorNums[0]}`
                    : (group.searchTerms[0] || (group.language === 'ar' ? 'التأمين' : 'assurance'));

                structuredEntries.push({
                    page: group.page,
                    articleLabel,
                    codeReference: aiEntry.codeReference,
                    briefTitle: aiEntry.briefTitle,
                    summary: aiEntry.summary,
                    textAnchor: aiEntry.textAnchor || defaultAnchor,
                    excerpt: group.snippets[0] || rawCombined.slice(0, 350),
                    isSectorAssurance,
                    isCoreCompliance,
                });
                void idx;
            });
        }

        // Repli déterministe si l'IA n'a pas renvoyé de synthèse : un item séparé par article distinct, texte complet sans fragments tronqués
        if (structuredEntries.length === 0) {
            const mergedGroups: JortPageGroup[] = [];
            for (const group of orderedGroups) {
                const prev = mergedGroups[mergedGroups.length - 1];
                const ownHeadings = group.headings.filter(h =>
                    h.relevantToInsurance
                    || normalizeComplianceSearchText(group.snippets.join(' ')).split(/\s+/).filter(t => t.length >= 4 && h.normalizedHeading.includes(t)).length >= 2
                );
                if (prev && group.page === prev.page + 1 && ownHeadings.length === 0) {
                    const prevNums = selectRelevantArticleHeadings(prev).map(h => h.articleNum);
                    const curPrevRefs = group.prevPageHeadings.map(h => h.articleNum);
                    if (prevNums.some(n => curPrevRefs.includes(n)) || selectRelevantArticleHeadings(prev).length > 0) {
                        prev.snippets = Array.from(new Set([...prev.snippets, ...group.snippets])).slice(0, 5);
                        continue;
                    }
                }
                mergedGroups.push({ ...group });
            }

            const deterministicCandidates: Array<{
                group: JortPageGroup;
                articleNum: number | null;
                textAnchor: string;
                codeRefs: string[];
                rawConciseSource: string;
                briefArabicTitle: string;
                summaryArabic: string;
                isSectorAssurance: boolean;
                isCoreCompliance: boolean;
            }> = [];

            for (const group of mergedGroups) {
                const matchedHeadings = selectRelevantArticleHeadings(group);
                const cleanDomainPhrases = group.snippets.map(cleanSnippetEdges).filter(p => p.length >= 10);

                if (matchedHeadings.length === 0) {
                    const fallbackSrc = cleanDomainPhrases.slice(0, 2).join(' — ');
                    const codeRefs = extractCodeInsuranceRefs(group.snippets.join(' '));
                    const normAll = normalizeComplianceSearchText(group.snippets.join(' '));
                    deterministicCandidates.push({
                        group,
                        articleNum: null,
                        textAnchor: group.searchTerms[0] || (group.language === 'ar' ? 'التأمين' : 'assurance'),
                        codeRefs,
                        rawConciseSource: fallbackSrc,
                        briefArabicTitle: fallbackSrc,
                        summaryArabic: fallbackSrc,
                        isSectorAssurance: !isFalsePositiveAssuranceContext(normAll) && (hasExplicitInsuranceSectorTerms(normAll) || /assurance|reassurance|réassurance|bancassurance|cga|تامين|التامين|ضحايا حوادث المرور/.test(normAll)),
                        isCoreCompliance: /(blanchiment|financement du terrorisme|lcb-ft|lab-ft|ctaf|cnlct|غسل الاموال|تمويل الارهاب|لجنة التحاليل المالية)/.test(normAll),
                    });
                    continue;
                }

                // Associer chaque extrait thématique à l'article correspondant le plus pertinent
                const snippetsByHeading = new Map<number, string[]>();
                matchedHeadings.forEach(h => snippetsByHeading.set(h.articleNum, []));

                group.snippets.forEach(snip => {
                    const normSnip = normalizeComplianceSearchText(snip);
                    let bestNum = matchedHeadings[0].articleNum;
                    let bestScore = -1;
                    matchedHeadings.forEach(h => {
                        const hNorm = normalizeComplianceSearchText([h.expandedTitle, h.expandedOpening, h.snippet].filter(Boolean).join(' '));
                        const tokens = normSnip.split(/\s+/).filter(t => t.length >= 4);
                        let score = tokens.filter(t => hNorm.includes(t)).length;
                        if (h.relevantToInsurance && hasExplicitInsuranceSectorTerms(normSnip)) score += 1;
                        if (score > bestScore) {
                            bestScore = score;
                            bestNum = h.articleNum;
                        }
                    });
                    snippetsByHeading.get(bestNum)?.push(cleanSnippetEdges(snip));
                });

                matchedHeadings.forEach(heading => {
                    const relatedSnips = (snippetsByHeading.get(heading.articleNum) || []).filter(Boolean);
                    const titlePart = cleanSnippetEdges(heading.expandedTitle || extractLeadingHeadingTitle(heading.snippet, heading.articleNum))
                        .replace(/^[^\p{L}\p{N}(]+/u, '')
                        .replace(/^\S+\s+\(/, '(') // évite une fin de mot coupée avant parenthèse comme « فريقية (الكوميسا... »
                        .trim();
                    const openPart = cleanSnippetEdges(heading.expandedOpening || '');
                    // Écarter l'ouverture si elle se coupe en milieu de mot court (ex: "1) تلغى احكام الفصل 3") et privilégier les extraits complets
                    const usableOpen = openPart.length >= 18 && !/(?:الفصل|Article)\s+\d{1,2}$/.test(openPart) && !/^(?:\d+\)\s*)?تلغى أحكام الفصل/.test(normalizeComplianceSearchText(openPart))
                        ? openPart
                        : '';
                    const isOnlyParen = /^\([^)]+\)$/.test(titlePart);
                    const cleanTitlePart = titlePart && titlePart.length >= 10 && !isOnlyParen ? titlePart : '';
                    const summaryParts = [cleanTitlePart, usableOpen, ...relatedSnips.slice(0, 2), ...(isOnlyParen ? [titlePart] : [])].filter(Boolean);
                    const uniqueSummaryParts: string[] = [];
                    summaryParts.forEach(part => {
                        const pNorm = normalizeComplianceSearchText(part);
                        if (!uniqueSummaryParts.some(u => normalizeComplianceSearchText(u).includes(pNorm) || pNorm.includes(normalizeComplianceSearchText(u)))) {
                            uniqueSummaryParts.push(part);
                        }
                    });

                    const briefArabic = cleanTitlePart
                        || (usableOpen && relatedSnips[0] ? `${usableOpen} ${relatedSnips[0]}` : (usableOpen || relatedSnips[0]))
                        || extractLeadingHeadingTitle(heading.snippet, heading.articleNum);
                    const summaryArabic = uniqueSummaryParts.slice(0, 2).join(' — ') || briefArabic;
                    const combinedText = [heading.expandedTitle, heading.expandedOpening, heading.snippet, ...relatedSnips].filter(Boolean).join(' ');
                    const normAll = normalizeComplianceSearchText(combinedText);
                    const codeRefs = extractCodeInsuranceRefs(combinedText);

                    deterministicCandidates.push({
                        group,
                        articleNum: heading.articleNum,
                        textAnchor: `${group.language === 'ar' ? 'الفصل' : 'Article'} ${heading.articleNum}`,
                        codeRefs,
                        rawConciseSource: summaryArabic,
                        briefArabicTitle: briefArabic,
                        summaryArabic,
                        isSectorAssurance: !isFalsePositiveAssuranceContext(normAll) && (
                            hasExplicitInsuranceSectorTerms(normAll)
                            || /assurance|reassurance|réassurance|bancassurance|cga|تامين|التامين|ضحايا حوادث المرور/.test(normAll)
                        ),
                        isCoreCompliance: /(blanchiment|financement du terrorisme|lcb-ft|lab-ft|ctaf|cnlct|غسل الاموال|تمويل الارهاب|لجنة التحاليل المالية)/.test(normAll),
                    });
                });
            }

            const translatedDeterministics = await Promise.all(deterministicCandidates.map(async (cand): Promise<JortStructuredArticleEntry> => {
                const baseArticleLabel = cand.articleNum !== null ? `Article ${cand.articleNum}` : 'Dispositions réglementaires';
                const articleLabel = cand.codeRefs.length > 0
                    ? `${baseArticleLabel} (${cand.codeRefs[0]})`
                    : baseArticleLabel;

                const sanitizeFr = (text: string) => text
                    .replace(/\bchapitres?\s+(\d+)/gi, (_m, n) => `Article ${n}`)
                    .replace(/\s+/g, ' ')
                    .trim();
                const isCleanTranslation = (fr?: string) => Boolean(
                    fr
                    && fr.length >= 12
                    && !/\b(?:du|de|le|la|les|des|un|une)\s+[A-Z]\b/.test(fr)
                    && !/\s+[A-Z]$/.test(fr)
                    && !/\b(?:Et Mesa|Zalkaf|assume la responsabilité)\b/i.test(fr)
                );

                let finalBrief = cand.briefArabicTitle;
                let finalSummary = cand.summaryArabic;

                if (/[\u0600-\u06FF]/.test(cand.briefArabicTitle)) {
                    const trBrief = await translateTextToFrench(cand.briefArabicTitle.slice(0, 300));
                    const frBrief = trBrief?.translated ? sanitizeFr(trBrief.translated) : '';
                    if (isCleanTranslation(frBrief)) {
                        finalBrief = frBrief;
                    }
                }
                if (/[\u0600-\u06FF]/.test(cand.summaryArabic)) {
                    const trSum = await translateTextToFrench(cand.summaryArabic.slice(0, 500));
                    const frSum = trSum?.translated ? sanitizeFr(trSum.translated) : '';
                    if (isCleanTranslation(frSum)) {
                        finalSummary = frSum;
                    }
                }

                const briefTitle = finalBrief.length > 95
                    ? finalBrief.slice(0, 92).trimEnd() + '…'
                    : finalBrief;
                const cleanSummary = finalSummary.length > 175
                    ? finalSummary.slice(0, 172).trimEnd() + '…'
                    : finalSummary;

                return {
                    page: cand.group.page,
                    articleLabel,
                    codeReference: cand.codeRefs[0],
                    briefTitle: briefTitle || cand.group.labels.join(', '),
                    summary: cleanSummary || cand.summaryArabic,
                    textAnchor: cand.textAnchor,
                    excerpt: cand.summaryArabic,
                    isSectorAssurance: cand.isSectorAssurance,
                    isCoreCompliance: cand.isCoreCompliance,
                };
            }));

            structuredEntries.push(...translatedDeterministics);
        }

        const apiKeyForDashboard = process.env.JORT_API_KEY?.trim();
        let cachedV1Pages: Array<{ page: number; text: string }> | null = null;
        if (apiKeyForDashboard && orderedGroups.length > 0) {
            const firstGroup = orderedGroups[0];
            cachedV1Pages =
                (await fetchJortApiV1IssuePages('fr', firstGroup.year, String(issueNumber), apiKeyForDashboard)) ||
                (await fetchJortApiV1IssuePages('ar', firstGroup.year, String(issueNumber), apiKeyForDashboard));
        }

        const pageEntryCounts = new Map<number, number>();
        structuredEntries.forEach(e => pageEntryCounts.set(e.page, (pageEntryCounts.get(e.page) || 0) + 1));

        const enrichedEntries = [];
        for (let idx = 0; idx < structuredEntries.length; idx++) {
            const entry = structuredEntries[idx];
            const group = orderedGroups.find(g => g.page === entry.page) || orderedGroups[0];
            const artMatch = `${entry.textAnchor || ''} ${entry.articleLabel}`.match(/\b(?:الفصل|Article)\s*(\d+)\b/i);
            const articleNum = artMatch ? Number(artMatch[1]) : undefined;
            const isSharedPage = (pageEntryCounts.get(entry.page) || 0) > 1;
            const scopedSeeds = isSharedPage ? [entry.excerpt].filter(Boolean) : group.snippets;

            // Enrichir séquentiellement les 4 principaux articles pour éviter les rafales 429 sur api.jort.tn
            let extracted: JortExtractedArticle | null = null;
            if (cachedV1Pages) {
                extracted = sliceJortArticleFromIssuePages(cachedV1Pages, entry.page, articleNum);
            } else if (idx < 4) {
                extracted = await reconstructJortArticleFromPublicSearch({
                    year: group.year,
                    issue: String(issueNumber),
                    page: entry.page,
                    articleNum,
                    maxCalls: 9,
                    seedSnippets: scopedSeeds,
                });
            }

            let finalBrief = entry.briefTitle;
            let finalSummary = entry.summary;
            const combinedRecoveredAr = extracted
                ? [extracted.heading, extracted.opening, ...extracted.clauses].filter(Boolean).join('\n\n')
                : entry.excerpt;

            if (extracted && jortSummaryNeedsEnrichment(finalBrief, finalSummary, combinedRecoveredAr)) {
                const syn = await generateJortFrenchSynthesisAndTranslation({
                    articleLabel: entry.articleLabel,
                    issueLabel,
                    arabicHeading: extracted.heading,
                    arabicBody: extracted.fullVerbatim || extracted.opening,
                    additionalClauses: extracted.clauses,
                    includeFullTranslation: false,
                });
                if (syn.briefTitle) finalBrief = syn.briefTitle;
                if (syn.frenchSummary) finalSummary = syn.frenchSummary;
            }

            finalBrief = cleanFrenchJortSummaryText(finalBrief);
            finalSummary = cleanFrenchJortSummaryText(finalSummary);
            const clippedBrief = finalBrief.length > 105 ? finalBrief.slice(0, 102).trimEnd() + '…' : finalBrief;
            const clippedSummary = finalSummary.length > 260 ? finalSummary.slice(0, 257).trimEnd() + '…' : finalSummary;

            const jortMeta: JortArticleMeta = {
                year: group.year,
                issue: String(issueNumber).padStart(3, '0'),
                page: entry.page,
                language: group.language,
                articleNumber: articleNum,
                nextArticleNumber: articleNum ? articleNum + 1 : undefined,
                sectionHeading: extracted?.heading || undefined,
                keyClauses: extracted
                    ? [extracted.opening, ...extracted.clauses].filter(Boolean).slice(0, 6)
                    : (group.snippets.length > 0 ? group.snippets.slice(0, 4) : undefined),
                fullText: extracted?.fullVerbatim || undefined,
            };

            enrichedEntries.push({
                ...entry,
                briefTitle: clippedBrief,
                summary: clippedSummary,
                excerpt: combinedRecoveredAr || entry.excerpt,
                jortMeta,
            });
        }

        const items = enrichedEntries
            .map((entry, idx): NewsItem => {
                const group = orderedGroups.find(g => g.page === entry.page) || orderedGroups[0];
                const { url } = buildJortDirectAndViewerUrls({
                    language: group.language,
                    year: group.year,
                    issueNo: issueNumber,
                    page: entry.page,
                    pdfUrl: group.pdfUrl,
                    jortUrl: group.jortUrl,
                    textAnchor: entry.textAnchor,
                });

                const title = `JORT ${issueLabel} — ${entry.articleLabel} : ${entry.briefTitle}`;
                const arabicOriginalSnippet = entry.excerpt;
                const description = entry.summary;

                return {
                    id: `jort:${group.year}:${issueNumber}:${group.language}:p${entry.page}:a${idx}`,
                    title,
                    originalTitle: `JORT ${issueLabel} — ${entry.articleLabel} : ${arabicOriginalSnippet}`,
                    date: detectionDate,
                    source: 'JORT',
                    description,
                    originalDescription: `${entry.articleLabel} (${issueLabel}) : ${arabicOriginalSnippet}`,
                    translatedTitle: title,
                    isTranslated: !/[\u0600-\u06FF]/.test(entry.briefTitle) && group.language === 'ar',
                    originalLanguage: group.language,
                    url,
                    isHighPriority: true,
                    country: 'TN',
                    sector: entry.isSectorAssurance ? 'assurance' : 'autre',
                    score: (entry.isSectorAssurance ? 2 : 0) + 1,
                    isFlash: entry.isSectorAssurance || entry.isCoreCompliance,
                    flashType: entry.isSectorAssurance || entry.isCoreCompliance ? 'JORT' : undefined,
                    jortMeta: entry.jortMeta,
                };
            })
            .sort((a, b) => ((b.score || 0) - (a.score || 0)));

        console.log('[NEWS FLOW] JORT (' + searchMode + ') : ' + items.length + ' articles pertinents détectés — ' + latestPublishedLabel + '.');
        return items;
    } catch (error) {
        console.error('[NEWS FLOW] JORT — collecte impossible :', error);
        throw error;
    }
}

// Index global temporaire par requête des PDF officiels gratuits (CGA / CTAF) pour le recoupement avec Juridoc.tn
interface OfficialFreeDocRef {
    title: string;
    url: string;
    portal: 'CGA' | 'CTAF';
}

async function fetchCgaDirectDocs(): Promise<{ items: NewsItem[]; freeRefs: OfficialFreeDocRef[] }> {
    const pages = [
        { url: 'https://www.cga.gov.tn/index.php?L=0&id=33', label: 'Règlement CGA' },
        { url: 'https://www.cga.gov.tn/index.php?L=0&id=222', label: 'CGA LBA/FT/P' },
    ];

    try {
        const [pagesRes, homeRes] = await Promise.all([
            Promise.allSettled(
                pages.map(async (p) => {
                    const res = await fetch(p.url, {
                        headers: { 'User-Agent': JURIDOC_AJAX_HEADERS['User-Agent'] },
                        cache: 'no-store',
                        signal: AbortSignal.timeout(7000),
                    });
                    if (!res.ok) return { label: p.label, html: '' };
                    return { label: p.label, html: await res.text() };
                })
            ),
            fetch('https://www.cga.gov.tn/index.php?L=0', {
                headers: { 'User-Agent': JURIDOC_AJAX_HEADERS['User-Agent'] },
                cache: 'no-store',
                signal: AbortSignal.timeout(7000),
            }).then(r => (r.ok ? r.text() : '')).catch(() => ''),
        ]);

        const seenUrls = new Set<string>();
        const freeRefs: OfficialFreeDocRef[] = [];
        const items: NewsItem[] = [];
        const nowMs = Date.now();
        const flashWindowMs = 60 * 24 * 60 * 60 * 1000;

        for (const r of pagesRes) {
            if (r.status !== 'fulfilled' || !r.value.html) continue;
            const { html, label } = r.value;
            const linkRegex = /<a[^>]*href="(fileadmin\/[^"]*?\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi;
            let m: RegExpExecArray | null;

            while ((m = linkRegex.exec(html)) !== null) {
                const relPdf = m[1].trim();
                const fullUrl = `https://www.cga.gov.tn/${relPdf}`;
                const rawTitle = decodeHtmlEntities(m[2]);

                if (!rawTitle || rawTitle.length < 15 || /^(cga|règlement)$/i.test(rawTitle) || seenUrls.has(fullUrl)) {
                    continue;
                }
                seenUrls.add(fullUrl);
                freeRefs.push({ title: rawTitle, url: fullUrl, portal: 'CGA' });

                const isoDate = extractArchiveDocumentDate(rawTitle, relPdf, '2024-01-01');
                const dateMs = new Date(isoDate).getTime();

                // N'afficher dans le flux d'actualités que les documents CGA récents (>= fin 2025) avec leur VRAIE date !
                if (Number.isNaN(dateMs) || isoDate < '2025-11-01') {
                    continue;
                }

                const isRecentFlash = (nowMs - dateMs) <= flashWindowMs;
                items.push({
                    id: fullUrl,
                    title: rawTitle,
                    date: isoDate,
                    source: 'CGA',
                    description: `${label} — Document officiel en accès libre publié par le Comité Général des Assurances (Tunisie).`,
                    url: fullUrl,
                    isHighPriority: true,
                    country: 'TN',
                    sector: 'assurance',
                    isFlash: isRecentFlash,
                    flashType: isRecentFlash ? 'CGA' : undefined,
                });
            }
        }

        // Actualités récentes de la page d'accueil CGA (hors concours/consultations ERP/appels d'offres)
        if (homeRes) {
            const sliderRegex = /<div class="lof-item">[\s\S]*?<h3 class="lof-title"[^>]*><a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a><\/h3>\s*([\s\S]*?)<a[^>]*class="readmore"/gi;
            let sm: RegExpExecArray | null;
            while ((sm = sliderRegex.exec(homeRes)) !== null) {
                const relHref = decodeHtmlEntities(sm[1]).replace(/&amp;/g, '&');
                const dateTitle = decodeHtmlEntities(sm[2]);
                const summary = decodeHtmlEntities(sm[3]);
                const fullUrl = relHref.startsWith('http') ? relHref : `https://www.cga.gov.tn/${relHref}`;
                if (!summary || seenUrls.has(fullUrl)) continue;
                if (isAdministrativeOrProcurementNoise(summary)) continue;
                const parsedDate = parseFrenchDateToIso(dateTitle);
                if (!parsedDate || parsedDate < '2026-01-01') continue;

                seenUrls.add(fullUrl);
                const isRecentFlash = (nowMs - new Date(parsedDate).getTime()) <= flashWindowMs && /r[eè]glement|avenant|circulaire|lcb-ft|lab-ft|agr[eé]ment|portail|norme|code des assurances/i.test(summary);
                items.push({
                    id: fullUrl,
                    title: summary,
                    date: parsedDate,
                    source: 'CGA',
                    description: `Communiqué officiel CGA (${dateTitle}) — Comité Général des Assurances.`,
                    url: fullUrl,
                    isHighPriority: true,
                    country: 'TN',
                    sector: 'assurance',
                    isFlash: isRecentFlash,
                    flashType: isRecentFlash ? 'CGA' : undefined,
                });
            }
        }

        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        console.log(`[NEWS FLOW] CGA Officiel: ${items.length} textes récents, ${freeRefs.length} PDF gratuits indexés.`);
        return { items: items.slice(0, 8), freeRefs };
    } catch (error) {
        console.error("[NEWS FLOW] Error in fetchCgaDirectDocs:", error);
        return { items: [], freeRefs: [] };
    }
};

// 4. Source directe CTAF Officiel (ctaf.gov.tn — Signalements & Lignes directrices gratuits)
async function fetchCtafDirectDocs(): Promise<{ items: NewsItem[]; freeRefs: OfficialFreeDocRef[] }> {
    try {
        const res = await fetch('https://www.ctaf.gov.tn/', {
            headers: { 'User-Agent': JURIDOC_AJAX_HEADERS['User-Agent'] },
            cache: 'no-store',
            signal: AbortSignal.timeout(7000),
        });
        if (!res.ok) return { items: [], freeRefs: [] };
        const html = await res.text();

        const seenUrls = new Set<string>();
        const freeRefs: OfficialFreeDocRef[] = [];
        const items: NewsItem[] = [];
        const nowMs = Date.now();
        const flashWindowMs = 60 * 24 * 60 * 60 * 1000;

        // Extraire le libellé contextuel précédant chaque lien PDF sur ctaf.gov.tn
        const linkRegex = /([^<>]{10,240})<a[^>]*href="(data\/uploads\/pdf\/[^"]+\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi;
        let m: RegExpExecArray | null;
        while ((m = linkRegex.exec(html)) !== null) {
            const contextTitle = decodeHtmlEntities(m[1]).replace(/[\r\n]+/g, ' ').trim();
            const relPdf = m[2].trim();
            const langLabel = decodeHtmlEntities(m[3]);
            const fullUrl = `https://www.ctaf.gov.tn/${relPdf}`;

            if (!contextTitle || contextTitle.length < 12 || seenUrls.has(fullUrl)) continue;
            seenUrls.add(fullUrl);
            freeRefs.push({ title: `${contextTitle} ${langLabel}`.trim(), url: fullUrl, portal: 'CTAF' });

            const isoDate = extractArchiveDocumentDate(contextTitle, relPdf, '2024-01-01');
            const dateMs = new Date(isoDate).getTime();

            // Garder uniquement les publications CTAF récentes (>= 2026) et non strictement limitées aux banques
            if (Number.isNaN(dateMs) || isoDate < '2026-01-01') continue;

            items.push({
                id: fullUrl,
                title: `${contextTitle}${langLabel ? ` ${langLabel}` : ''}`,
                date: isoDate,
                source: 'CTAF',
                description: `Document officiel en accès libre publié par la CTAF (Commission Tunisienne des Analyses Financières).`,
                url: fullUrl,
                isHighPriority: true,
                country: 'TN',
                sector: 'assurance', // LCB-FT applicable aux professions financières & assurances
                isFlash: (nowMs - dateMs) <= flashWindowMs,
                flashType: (nowMs - dateMs) <= flashWindowMs ? 'CTAF' : undefined,
            });
        }

        return { items: items.slice(0, 5), freeRefs };
    } catch (error) {
        console.warn("[NEWS FLOW] Error in fetchCtafDirectDocs:", error);
        return { items: [], freeRefs: [] };
    }
}

function enrichWithOpenAccessSource(item: NewsItem, freeDocs: OfficialFreeDocRef[]): NewsItem {
    if (!item.url || !item.url.includes('juridoc.tn')) {
        return item;
    }

    const titleLower = `${item.title} ${item.description || ''}`.toLowerCase();

    // 1. Correspondance directe avec un PDF gratuit officiel du CGA ou de la CTAF
    const extractRefTokens = (s: string) =>
        s.toLowerCase()
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .replace(/[^a-z0-9]+/g, ' ')
            .trim()
            .split(/\s+/)
            .filter(t => t.length >= 3 || /^\d{2}$/.test(t));

    const itemTokens = new Set(extractRefTokens(item.title));
    let bestDoc: OfficialFreeDocRef | null = null;
    let bestScore = 0;

    for (const doc of freeDocs) {
        const docTokens = extractRefTokens(doc.title);
        const common = docTokens.filter(t => itemTokens.has(t));
        // Exiger un fort recouvrement (au moins 4 mots-clés significatifs ou un numéro + année concordants)
        const ratio = common.length / Math.max(4, Math.min(itemTokens.size, docTokens.length));
        if (common.length >= 4 && ratio > 0.35 && common.length > bestScore) {
            bestScore = common.length;
            bestDoc = doc;
        }
    }

    if (bestDoc) {
        return {
            ...item,
            openAccessUrl: bestDoc.url,
            openAccessLabel: `PDF gratuit (${bestDoc.portal})`,
        };
    }

    // 2. Orientation directe vers les portails institutionnels gratuits sans abonnement
    if (/cnlct|liste nationale|infractions terroristes/i.test(titleLower)) {
        return {
            ...item,
            openAccessUrl: 'https://www.cnlct.tn/?page_id=2559',
            openAccessLabel: 'Accès libre (CNLCT.tn)',
        };
    }
    if (/gel des avoirs|gel de biens|gel d[’']avoirs|sanctions financi[eè]res|commission nationale de lutte contre le terrorisme/i.test(titleLower)) {
        return {
            ...item,
            openAccessUrl: 'https://www.cnlct.tn/?page_id=1040',
            openAccessLabel: 'Accès libre (CNLCT.tn)',
        };
    }
    if (/ctaf|d[eé]claration des op[eé]rations suspectes/i.test(titleLower)) {
        return {
            ...item,
            openAccessUrl: 'https://www.ctaf.gov.tn/',
            openAccessLabel: 'Accès libre (CTAF.gov.tn)',
        };
    }
    if (/comit[eé] g[eé]n[eé]ral des assurances|cga|avenant au r[eè]glement|r[eè]glement n[°o]/i.test(titleLower)) {
        return {
            ...item,
            openAccessUrl: 'https://www.cga.gov.tn/index.php?L=0&id=33',
            openAccessLabel: 'Accès libre (CGA.gov.tn)',
        };
    }
    if (/code des assurances/i.test(titleLower)) {
        return {
            ...item,
            openAccessUrl: 'https://www.cga.gov.tn/index.php?L=0&id=28',
            openAccessLabel: 'Texte complet (CGA / FTUSA)',
        };
    }

    // 3. Recherche ciblée multi-portails publics + PDF pour les textes JORT/Lois/Décrets
    const cleanQueryTitle = item.title.replace(/— Conformité \/ Assurances/gi, '').slice(0, 90).trim();
    const searchQ = `"${cleanQueryTitle}" (site:cga.gov.tn OR site:cnlct.tn OR site:ctaf.gov.tn OR site:iort.gov.tn OR site:ftusanet.org OR site:bct.gov.tn OR filetype:pdf)`;
    return {
        ...item,
        openAccessUrl: `https://www.google.com/search?q=${encodeURIComponent(searchQ)}`,
        openAccessLabel: 'Chercher texte libre (Sources officielles)',
    };
}

type ArabicNewsCountry = 'TN' | 'INTL' | 'EG' | 'DZ' | 'MA' | 'LY' | 'SA' | 'AE' | 'QA' | 'KW' | 'BH' | 'OM' | 'JO' | 'IQ' | 'LB' | 'SY' | 'YE' | 'SD' | 'MR' | 'PS' | 'SO' | 'DJ';

const ARABIC_NEWS_COUNTRY_MARKERS: Array<{ country: Exclude<ArabicNewsCountry, 'TN' | 'INTL'>; pattern: RegExp }> = [
    { country: 'EG', pattern: /\begypt(?:ian)?\b|egypte|égypt(?:ien|ienne)s?|مصر|المصري(?:ة|ين)?|القاهرة|الحكومة المصرية|مجلس الوزراء المصري/i },
    { country: 'DZ', pattern: /\balgeria?n?\b|algérie|algérien(?:ne)?s?|الجزائر|جزائري|الجزائرية/i },
    { country: 'MA', pattern: /\bmorocco|maroc(?:ain)?\b|المغرب|مغربي|الرباط/i },
    { country: 'LY', pattern: /\blibya?n?\b|libye|libyen(?:ne)?s?|ليبيا|ليبي|طرابلس/i },
    { country: 'SA', pattern: /\bsaudi(?: arabia)?\b|arabie saoudite|السعودية|السعودي|الرياض/i },
    { country: 'AE', pattern: /\b(?:uae|united arab emirates)\b|émirats arabes|الإمارات|الامارات|الإماراتي|دبي|أبوظبي/i },
    { country: 'QA', pattern: /\bqatar(?:i)?\b|قطر|قطري|الدوحة/i },
    { country: 'KW', pattern: /\bkuwait(?:i)?\b|koweït|الكويت|كويتي/i },
    { country: 'BH', pattern: /\bbahrain(?:i)?\b|bahreïn|البحرين|بحريني/i },
    { country: 'OM', pattern: /\boman(?:i)?\b|oman\b|عمان|سلطنة عمان|مسقط/i },
    { country: 'JO', pattern: /\bjordan(?:ian)?\b|jordanie|الأردن|اردن|أردني/i },
    { country: 'IQ', pattern: /\biraq(?:i)?\b|irak|العراق|عراقي/i },
    { country: 'LB', pattern: /\bleban(?:on|ese)\b|liban|لبنان|لبناني|بيروت/i },
    { country: 'SY', pattern: /\bsyria?n?\b|syrie|سوريا|سوري|دمشق/i },
    { country: 'YE', pattern: /\byemen(?:i)?\b|yémen|اليمن|يمني/i },
    { country: 'SD', pattern: /\bsudan(?:ese)?\b|soudan|السودان|سوداني|الخرطوم/i },
    { country: 'MR', pattern: /\bmauritania?n?\b|mauritanie|موريتانيا|موريتاني/i },
    { country: 'PS', pattern: /\bpalestin(?:e|ian)\b|palestine|فلسطين|فلسطيني|غزة/i },
    { country: 'SO', pattern: /\bsomalia?n?\b|somalie|الصومال|صومالي/i },
    { country: 'DJ', pattern: /\bdjibouti\b|جيبوتي/i },
];

function classifyArabicNewsCountry(item: any): ArabicNewsCountry {
    const titleAndPublisher = String(item?.title || '') + ' ' + String(item?.creator || '') + ' ' + String(item?.author || '');
    const searchableText = titleAndPublisher + ' ' + String(item?.contentSnippet || '');
    const tunisianSignal = /tunisie|tunisia|tunisien(?:ne|s)?|تونس|التونسي|التونسية|الرائد الرسمي|\bjort\b|\bcga\b|\bctaf\b|\binpdp\b|juridoc|البنك المركزي التونسي|لجنة التحاليل المالية|الهيئة العامة للتأمين|هيئة حماية المعطيات الشخصية/i.test(searchableText);
    const foreignCountry = ARABIC_NEWS_COUNTRY_MARKERS.find(marker => marker.pattern.test(titleAndPublisher));

    // La langue arabe et le paramètre de recherche Google gl=TN ne prouvent pas que l'article concerne la Tunisie.
    if (foreignCountry && !tunisianSignal) return foreignCountry.country;
    return tunisianSignal ? 'TN' : 'INTL';
}

// Fetcher for Arabic News (specifically for Tunisia compliance & insurance)
const fetchFromArabicNews = async (): Promise<NewsItem[]> => {
    try {
        const parser = createRssParser();
        const keywords = [
            '"الهيئة العامة للتأمين"', // CGA
            '"لجنة التحاليل المالية"', // CTAF
            '("الرائد الرسمي" ("تأمين" OR "التأمين" OR "غسل الأموال" OR "الهيئة العامة للتأمين" OR "الامتثال" OR "معطيات شخصية"))', // JORT Assurance & Conformité
            '"هيئة حماية المعطيات الشخصية"', // INPDP
            '"مكافحة غسل الأموال" تونس', // AML
            '"شركات التأمين" تونس', // Insurance companies Tunisia
            '"الامتثال" تأمين تونس', // Compliance insurance Tunisia
        ];

        const query = encodeURIComponent(`(${keywords.join(' OR ')}) when:30d`);
        const url = `https://news.google.com/rss/search?q=${query}&hl=ar&gl=TN&ceid=TN:ar`;

        const feed = await parser.parseURL(url);
        if (!feed.items) return [];

        return sortRssItemsByDateDesc(feed.items)
            .filter((item: any) => item.title && item.link && !isIrrelevantNoise(item.title, item.contentSnippet || ''))
            .slice(0, 20)
            .map((item: any): NewsItem => {
                const itemDate = extractItemDate(item);
                const country = classifyArabicNewsCountry(item);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split('T')[0],
                    source: 'Autre',
                    description: item.contentSnippet || 'أخبار الامتثال والتنظيم.',
                    url: item.link,
                    imageUrl: undefined,
                    isHighPriority: country === 'TN',
                    country,
                };
            });

    } catch (error) {
        console.error("[NEWS FLOW] Error fetching from Arabic News:", error);
        return [];
    }
};
// Helper de traduction automatique vers le français (Google Translate GTX API rapide et fiable)
async function translateTextToFrench(text: string): Promise<{ translated: string; sourceLang: string } | null> {
    if (!text || text.trim().length === 0) return null;
    try {
        const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=fr&dt=t&q=${encodeURIComponent(text)}`;
        const res = await fetch(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
            },
            signal: AbortSignal.timeout(3500)
        });
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data) && Array.isArray(data[0])) {
                const translated = data[0].map((chunk: any) => chunk[0]).filter(Boolean).join('');
                const detectedLang = (data[2] || '').toLowerCase();
                // Si la langue détectée n'est pas le français et qu'une traduction est produite
                if (translated && detectedLang && detectedLang !== 'fr') {
                    return { translated: translated.trim(), sourceLang: detectedLang };
                }
            }
        }
    } catch {
        // Fallback transparent si timeout ou indisponible
    }
    return null;
}

// Vérifie si l'article concerne le secteur des assurances (directement ou via BCT/bancassurance)
function isInsuranceItem(item: NewsItem): boolean {
    if (item.sector === 'assurance') return true;
    const rawText = `${item.title} ${item.description || ''}`;
    const normalized = normalizeComplianceSearchText(rawText);
    if (isFalsePositiveAssuranceContext(normalized)) return false;
    return (
        item.source === 'CGA' ||
        item.flashType === 'CGA' ||
        hasExplicitInsuranceSectorTerms(normalized) ||
        normalized.includes('assurance') ||
        normalized.includes('assurances') ||
        normalized.includes('assureur') ||
        normalized.includes('assureurs') ||
        normalized.includes('cga') ||
        normalized.includes('mae') ||
        normalized.includes('bancassurance') ||
        normalized.includes('banque-assurance') ||
        normalized.includes('تامين') ||
        normalized.includes('التامين') ||
        normalized.includes('مؤمن') ||
        normalized.includes('تامينات')
    );
}

// Détecte si un article concerne SEULEMENT les banques (sans lien avec l'assurance)
function isPureBankingOnly(item: NewsItem): boolean {
    // RÈGLE : Si ça concerne la BCT pour les assurances (ou les assurances en général), on NE l'exclut PAS !
    if (isInsuranceItem(item)) {
        return false;
    }

    if (item.sector === 'banque') {
        return true;
    }

    const text = (item.title + " " + (item.description || "")).toLowerCase();
    const bankingKeywords = [
        'banque', 'banques', 'bancaire', 'bancaires', 'bct', 'tmm',
        'crédit bancaire', 'crédits bancaires', 'chèque', 'chèques',
        'compte bancaire', 'comptes bancaires', 'guichet bancaire', 'taux directeur',
        'البنك المركزي', 'البنوك', 'بنك', 'مصرف', 'مصرفي', 'القطاع البنكي',
        'قروض بنكية', 'شيكات', 'الفائدة المديرية', 'البنك المركزي التونسي'
    ];

    const hasBanking =
        item.source === 'BCT' ||
        item.flashType === 'BCT' ||
        bankingKeywords.some(kw => text.includes(kw));

    return hasBanking;
}

async function translateNewsItem(item: NewsItem): Promise<NewsItem> {
    const isInsurance = isInsuranceItem(item);
    const isPureBanking = isPureBankingOnly(item);

    // RÈGLE : Si l'article concerne seulement les banques, ne pas traduire directement
    if (isPureBanking) {
        return {
            ...item,
            originalTitle: item.title,
            isTranslated: false,
            sector: 'banque',
        };
    }

    // Cas JORT : synthèse, langue et traduction déjà gérées par article dans fetchFromJortLatestIssues
    if (item.source === 'JORT') {
        return {
            ...item,
            sector: isInsurance ? 'assurance' : item.sector,
        };
    }

    // RÈGLE : Les assurances SONT traduites directement en français
    // ainsi que les actualités internationales pertinentes (sans retraduire les titres déjà en français de Juridoc/CGA/JORT)
    const isEnglishSource = ['AML Intelligence', 'ComplyAdvantage', 'KPMG', 'FATF', 'MarketAux'].includes(item.source);
    const hasArabic = /[\u0600-\u06FF]/.test(item.title);
    const isFrenchInstitutional = ['Juridoc.tn', 'CGA', 'JORT'].includes(item.source) && !hasArabic;

    if (!isFrenchInstitutional && (isInsurance || isEnglishSource || hasArabic || !/[éèêàùçîôû]/.test(item.title))) {
        const translation = await translateTextToFrench(item.title);
        if (translation && translation.sourceLang !== 'fr') {
            return {
                ...item,
                originalTitle: item.title,
                title: translation.translated, // Traduction directe appliquée
                translatedTitle: translation.translated,
                isTranslated: true,
                originalLanguage: translation.sourceLang,
                sector: isInsurance ? 'assurance' : item.sector,
            };
        }
    }

    return {
        ...item,
        sector: isInsurance ? 'assurance' : item.sector,
    };
}

// Détection automatique des textes officiels et alertes flash (JORT Assurances/Conformité, CGA, BCT, CTAF)
function detectRegulatoryFlash(title: string, description: string, source: string): { isFlash: boolean; flashType?: 'JORT' | 'CGA' | 'BCT' | 'CTAF' } {
    if (isIrrelevantNoise(title, description)) {
        return { isFlash: false };
    }
    const text = (title + " " + (description || '')).toLowerCase();
    const titleLower = title.toLowerCase();
    const isOfficialText = text.includes('décret') || text.includes('decret') || text.includes('circulaire') || text.includes('arrêté') || text.includes('arrete') || text.includes('loi n°') || text.includes('loi organique') || text.includes('décision') || text.includes('décision générale') || text.includes('منشور') || text.includes('مرسوم') || text.includes('قرار');

    if (isJortText(title, description, source)) {
        if (isInsuranceComplianceText(title, description)) {
            return { isFlash: true, flashType: 'JORT' };
        }
        return { isFlash: false };
    }
    if (source === 'CGA' || text.includes('cga') || text.includes('comité général des assurances') || text.includes('الهيئة العامة للتأمين')) {
        if (isOfficialText || /\b(lcb-ft|lab-ft|règlement|avenant|réforme|sanction|gel des avoirs|intermédiaire|portail|norme)\b/i.test(titleLower)) {
            return { isFlash: true, flashType: 'CGA' };
        }
    }
    if (source === 'BCT' || text.includes('banque centrale de tunisie') || text.includes('bct') || text.includes('البنك المركزي')) {
        if (isOfficialText || text.includes('circulaire')) {
            return { isFlash: true, flashType: 'BCT' };
        }
    }
    if (source === 'CTAF' || text.includes('ctaf') || text.includes('commission des analyses financières') || text.includes('لجنة التحاليل المالية')) {
        return { isFlash: true, flashType: 'CTAF' };
    }
    return { isFlash: false };
}

function normalizeCountryListText(value: string): string {
    return value
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[’'`]/g, " ")
        .replace(/[^a-z0-9]+/g, " ")
        .replace(/\s+/g, " ")
        .trim();
}

const COUNTRY_LIST_NAME_ALIASES: Array<{ country: string; aliases: string[] }> = [
    { country: "Afghanistan", aliases: ["Afghanistan"] },
    { country: "Algérie", aliases: ["Algeria", "Algérie"] },
    { country: "Angola", aliases: ["Angola"] },
    { country: "Bolivie", aliases: ["Bolivia", "Bolivie"] },
    { country: "Bosnie-Herzégovine", aliases: ["Bosnia and Herzegovina", "Bosnie-Herzégovine"] },
    { country: "Îles Vierges britanniques", aliases: ["British Virgin Islands", "Virgin Islands (UK)", "Virgin Islands British"] },
    { country: "Cameroun", aliases: ["Cameroon", "Cameroun"] },
    { country: "Côte d’Ivoire", aliases: ["Côte d'Ivoire", "Cote d Ivoire", "Ivory Coast"] },
    { country: "République démocratique du Congo", aliases: ["Democratic Republic of the Congo", "Democratic Republic of Congo", "DR Congo", "DRC", "Congo DR"] },
    { country: "Corée du Nord", aliases: ["Democratic People's Republic of Korea", "Democratic People’s Republic of Korea", "DPRK", "North Korea", "Corée du Nord"] },
    { country: "Haïti", aliases: ["Haiti", "Haïti"] },
    { country: "Iran", aliases: ["Iran"] },
    { country: "Irak", aliases: ["Iraq", "Irak"] },
    { country: "Kenya", aliases: ["Kenya"] },
    { country: "Koweït", aliases: ["Kuwait", "Koweït"] },
    { country: "Laos", aliases: ["Lao People's Democratic Republic", "Lao People’s Democratic Republic", "Lao PDR", "Laos"] },
    { country: "Liban", aliases: ["Lebanon", "Liban"] },
    { country: "Monaco", aliases: ["Monaco"] },
    { country: "Myanmar", aliases: ["Myanmar", "Burma"] },
    { country: "Namibie", aliases: ["Namibia", "Namibie"] },
    { country: "Népal", aliases: ["Nepal", "Népal"] },
    { country: "Papouasie-Nouvelle-Guinée", aliases: ["Papua New Guinea", "Papouasie Nouvelle Guinée"] },
    { country: "Soudan du Sud", aliases: ["South Sudan", "Soudan du Sud"] },
    { country: "Syrie", aliases: ["Syria", "Syrie"] },
    { country: "Trinité-et-Tobago", aliases: ["Trinidad and Tobago", "Trinité-et-Tobago"] },
    { country: "Vanuatu", aliases: ["Vanuatu"] },
    { country: "Venezuela", aliases: ["Venezuela"] },
    { country: "Vietnam", aliases: ["Vietnam", "Viet Nam"] },
    { country: "Yémen", aliases: ["Yemen", "Yémen"] },
    { country: "Afrique du Sud", aliases: ["South Africa", "Afrique du Sud"] },
    { country: "Burkina Faso", aliases: ["Burkina Faso"] },
    { country: "Mali", aliases: ["Mali"] },
    { country: "Mozambique", aliases: ["Mozambique"] },
    { country: "Nigeria", aliases: ["Nigeria"] },
    { country: "Tanzanie", aliases: ["Tanzania", "Tanzanie"] },
];

const NORMALIZED_COUNTRY_ALIASES = COUNTRY_LIST_NAME_ALIASES
    .flatMap((entry) => entry.aliases.map((alias) => ({
        country: entry.country,
        alias: normalizeCountryListText(alias),
    })))
    .sort((a, b) => b.alias.length - a.alias.length);

function extractCountryListNames(text: string): string[] {
    const normalizedText = " " + normalizeCountryListText(text) + " ";
    const countries = new Set<string>();
    for (const entry of NORMALIZED_COUNTRY_ALIASES) {
        if (normalizedText.includes(" " + entry.alias + " ")) {
            countries.add(entry.country);
        }
    }
    return Array.from(countries).sort((a, b) => a.localeCompare(b, "fr"));
}

function extractCountryListActionCountries(text: string): { addedCountries: string[]; removedCountries: string[] } {
    const actionPattern = /\b(?:add(?:s|ed|ing)?|include[sd]?|place[sd]?|designat(?:e|es|ed)|classif(?:y|ies|ied)|ajout(?:s|e|er|é|és|ée|ées)?|inscri(?:t|ts|te|tes)|class(?:e|er|é|és|ée|ées)|list(?:s|ed|ing)|remov(?:e|es|ed|ing)|delist(?:s|ed|ing)?|drop(?:s|ped|ping)?|withdraw(?:s|n|ing)?|retrait(?:s)?|retir(?:e|er|é|és|ée|ées)|déclass(?:e|er|é|és|ée|ées)|exclu(?:t|e|es|s)|sorti(?:e|es|s)|supprim(?:e|er|é|és|ée|ées)|suppression(?:s)?)\b/gi;
    const matches = Array.from(text.matchAll(actionPattern));
    const addedCountries = new Set<string>();
    const removedCountries = new Set<string>();
    const assignedBySentence = new Map<number, Set<string>>();

    matches.forEach((match, index) => {
        const actionIndex = match.index ?? 0;
        const word = match[0];
        const sentenceStart = Math.max(
            text.lastIndexOf(".", actionIndex - 1),
            text.lastIndexOf(";", actionIndex - 1),
            text.lastIndexOf("\n", actionIndex - 1)
        ) + 1;
        const previous = matches[index - 1];
        const previousIndex = previous?.index ?? -1;
        const previousIsSameSentence = previousIndex >= sentenceStart;
        const segmentStart = previousIsSameSentence
            ? previousIndex + (previous?.[0].length ?? 0)
            : sentenceStart;
        const next = matches[index + 1];
        const nextIndex = next?.index ?? text.length;
        const periodIndex = text.indexOf(".", actionIndex + word.length);
        const semicolonIndex = text.indexOf(";", actionIndex + word.length);
        const sentenceEnd = Math.min(
            periodIndex < 0 ? text.length : periodIndex,
            semicolonIndex < 0 ? text.length : semicolonIndex
        );
        const segmentEnd = Math.min(nextIndex, sentenceEnd);
        const segment = text.slice(segmentStart, segmentEnd);
        const isNegative = /\b(?:not|never|will not|no longer)\s+(?:be\s+)?$/i.test(text.slice(Math.max(sentenceStart, actionIndex - 35), actionIndex));
        if (isNegative) return;

        const sentenceCountries = assignedBySentence.get(sentenceStart) || new Set<string>();
        const countries = extractCountryListNames(segment).filter(country => !sentenceCountries.has(country));
        const isRemoval = /^(?:remov|delist|drop|withdraw|retrait|retir|déclass|exclu|sorti|supprim|suppression)/i.test(word);
        const target = isRemoval ? removedCountries : addedCountries;
        countries.forEach(country => {
            target.add(country);
            sentenceCountries.add(country);
        });
        assignedBySentence.set(sentenceStart, sentenceCountries);
    });

    return {
        addedCountries: Array.from(addedCountries).sort((a, b) => a.localeCompare(b, "fr")),
        removedCountries: Array.from(removedCountries).sort((a, b) => a.localeCompare(b, "fr")),
    };
}

function detectCountryListChange(item: NewsItem, sourceDetails = ""): NonNullable<NewsItem["countryListChange"]> | undefined {
    const text = [item.originalTitle, item.title, item.description, item.url, sourceDetails]
        .filter(Boolean)
        .join(" ");
    const lower = text.toLowerCase();

    const euListPattern = /high[\s-]risk (?:list|third[\s-]countries?|third[\s-]country(?: jurisdictions?)?)|pays tiers? à haut risque|(?:liste|list)(?:\s+(?:des?|of))?\s+(?:(?:pays|countries)\s+)?(?:tiers?\s+)?(?:à|a)\s+haut\s+risque|liste noire|black[\s-]?list|2016\/1675/i;
    const fatfListPattern = /call for action|high[\s-]risk jurisdictions?|increased monitoring|grey[\s-]list|gray[\s-]list|black[\s-]?list|liste noire|liste grise/i;
    const isEuSource = item.source === "UE"
        || /finance\.ec\.europa\.eu|eur-lex\.europa\.eu/i.test(item.url || "")
        || /european commission|commission européenne|union européenne|european union|\b(?:ue|eu)\b/i.test(lower);
    const isFatfSource = item.source === "FATF"
        || item.source === "GAFI"
        || /fatf|gafi|financial action task force/i.test(lower);

    let authority: "GAFI" | "UE";
    let listType: "black-list" | "grey-list" | "eu-high-risk";

    if (euListPattern.test(lower) && isEuSource) {
        authority = "UE";
        listType = "eu-high-risk";
    } else if (fatfListPattern.test(lower) && isFatfSource) {
        authority = "GAFI";
        listType = /increased monitoring|grey[\s-]list|gray[\s-]list|liste grise/i.test(lower)
            ? "grey-list"
            : "black-list";
    } else {
        return undefined;
    }

    const hasAdded = /\b(?:add(?:s|ed|ing)?|include[sd]?|place[sd]?|designat(?:e|es|ed)|classif(?:y|ies|ied)|ajout(?:s|e|er|é|és|ée|ées)?|inscri(?:t|ts|te|tes)|class(?:e|er|é|és|ée|ées)|list(?:s|ed|ing))\b/i.test(text)
        && !/\b(?:not|never|will not|no longer)\s+(?:be\s+)?(?:added|included|placed|listed|classified)\b/i.test(text);
    const hasRemoved = /\b(?:remov(?:e|es|ed|ing)|delist(?:s|ed|ing)?|drop(?:s|ped|ping)?|withdraw(?:s|n|ing)?|no longer|taken off|retrait(?:s)?|retir(?:e|er|é|és|ée|ées)|déclass(?:e|er|é|és|ée|ées)|exclu(?:t|e|es|s)|sorti(?:e|es|s)|supprim(?:e|er|é|és|ée|ées)|suppression(?:s)?)\b/i.test(text);
    const hasUpdated = /\b(?:updated?|updates|update|amend(?:ed|s|ing)?|modifi(?:e|ed|er|é|és|ée|ées)|actualis(?:e|ed|er|é|és|ée|ées)|révis(?:e|er|é|és|ée|ées)|mise à jour)\b/i.test(text);
    if (!hasAdded && !hasRemoved && !hasUpdated) return undefined;

    const countryActions = extractCountryListActionCountries(text);
    const normalizedItemText = normalizeCountryListText(text);
    const isKnownEuCommissionUpdate = authority === "UE"
        && item.date.startsWith("2026-12-07")
        && (
            normalizedItemText.includes("commission updates list of high risk third countries in support of international fight against financial crime")
            || normalizedItemText.includes("commission met a jour la liste des pays tiers a haut risque en soutien a la lutte internationale contre la criminalite financiere")
            || /finance ec europa eu news commission updates list high risk third countries.*2026 12 07/.test(normalizedItemText)
        );
    // Google News ne fournit parfois qu’un extrait qui cite un seul pays.
    // Compléter cette annonce officielle UE avec les huit pays du communiqué de la Commission.
    const addedCountries = Array.from(new Set([
        ...countryActions.addedCountries,
        ...(isKnownEuCommissionUpdate ? ["Irak", "Koweït", "Papouasie-Nouvelle-Guinée"] : []),
    ])).sort((a, b) => a.localeCompare(b, "fr"));
    const removedCountries = Array.from(new Set([
        ...countryActions.removedCountries,
        ...(isKnownEuCommissionUpdate ? ["Algérie", "Côte d’Ivoire", "République démocratique du Congo", "Monaco", "Namibie"] : []),
    ])).sort((a, b) => a.localeCompare(b, "fr"));
    const countries = Array.from(new Set([
        ...extractCountryListNames([item.originalTitle, item.title].filter(Boolean).join(" ")),
        ...extractCountryListNames(item.description || ""),
        ...addedCountries,
        ...removedCountries,
    ])).sort((a, b) => a.localeCompare(b, "fr"));
    const action = addedCountries.length > 0 && removedCountries.length > 0
        ? "updated"
        : addedCountries.length > 0
            ? "added"
            : removedCountries.length > 0
                ? "removed"
                : (hasAdded && hasRemoved) || hasUpdated ? "updated" : hasAdded ? "added" : "removed";
    const identity = countries.length > 0
        ? countries.join("|")
        : normalizeCountryListText(item.originalTitle || item.title).slice(0, 140) + "|" + item.date;
    const key = [authority, listType, action, identity].join(":");

    return {
        authority,
        listType,
        action,
        countries,
        addedCountries,
        removedCountries,
        key,
    };
}

async function fetchOfficialCountryListAnnouncementText(rawUrl: string): Promise<string> {
    const officialHosts = [
        "finance.ec.europa.eu",
        "ec.europa.eu",
        "www.ec.europa.eu",
        "eur-lex.europa.eu",
        "fatf-gafi.org",
        "www.fatf-gafi.org",
    ];
    const allowedHosts = [...officialHosts, "news.google.com", "www.google.com"];
    let currentUrl: URL;

    try {
        currentUrl = new URL(rawUrl);
        if (currentUrl.protocol !== "https:" || !allowedHosts.includes(currentUrl.hostname)) return "";
    } catch {
        return "";
    }

    try {
        for (let redirectCount = 0; redirectCount <= 4; redirectCount += 1) {
            const response = await fetch(currentUrl.toString(), {
                redirect: "manual",
                headers: { "User-Agent": "Mozilla/5.0 (compatible; ComplianceNewsBot/1.0)" },
                signal: AbortSignal.timeout(4000),
            });

            if ([301, 302, 303, 307, 308].includes(response.status)) {
                const location = response.headers.get("location");
                if (!location || redirectCount === 4) return "";
                const nextUrl = new URL(location, currentUrl);
                if (nextUrl.protocol !== "https:" || !allowedHosts.includes(nextUrl.hostname)) return "";
                currentUrl = nextUrl;
                continue;
            }

            if (!response.ok || !officialHosts.includes(currentUrl.hostname)) return "";
            const html = await response.text();
            const withoutScripts = html
                .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
                .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ");
            const articleHtml = withoutScripts.match(/<article\b[^>]*>[\s\S]*?<\/article>/i)?.[0]
                || withoutScripts.match(/<main\b[^>]*>[\s\S]*?<\/main>/i)?.[0]
                || withoutScripts;
            const paragraphs = Array.from(articleHtml.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
                .map((match) => decodeHtmlEntities(match[1]))
                .filter((paragraph) => paragraph.length > 20);
            const updateParagraphs = paragraphs.filter((paragraph) =>
                /(?:list|liste|jurisdiction|pays)/i.test(paragraph)
                && /(?:add|added|adds|include|included|remove|removed|delist|delisted|delists|update|updated|amend|retrait|retire|ajout|ajoute|mise a jour|declass)/i.test(paragraph)
            );

            return (updateParagraphs.length > 0 ? updateParagraphs : paragraphs)
                .join(" ")
                .slice(0, 20000);
        }
    } catch {
        // Le flux garde son extrait RSS si la source officielle est indisponible.
    }

    return "";
}

async function fetchComplianceNewsFlowWithDiagnostics(): Promise<{
    items: ComplianceNewsOutput;
    diagnostics: NewsFeedDiagnostics;
}> {
    const cgaTask = fetchCgaDirectDocs();
    const ctafTask = fetchCtafDirectDocs();

    const sourceFetchers: { name: string; fn: () => Promise<NewsItem[]> }[] = [
        { name: 'Juridoc.tn Assurances', fn: fetchFromJuridocAssurances },
        { name: 'JORT — dernier numéro (API arabe/français)', fn: fetchFromJortLatestIssues },
        { name: 'CGA Officiel', fn: async () => (await cgaTask).items },
        { name: 'CTAF Officiel', fn: async () => (await ctafTask).items },
        { name: 'Google News TN', fn: fetchFromGoogleNewsRSS },
        { name: 'Presse Arabe TN', fn: fetchFromArabicNews },
        { name: 'ComplyAdvantage', fn: fetchFromComplyAdvantage },
        { name: 'GAFI / FATF', fn: fetchFromFATF },
        { name: 'UE - Pays tiers à haut risque', fn: fetchFromEUHighRiskList },
        { name: 'AML Intelligence', fn: fetchFromAMLIntelligence },
        { name: 'KPMG', fn: fetchFromKPMG },
        { name: 'NewsAPI', fn: fetchFromNewsAPI },
        { name: 'GNews', fn: fetchFromGNews },
        { name: 'MarketAux', fn: fetchFromMarketAux },
    ];

    const [results, cgaResolved, ctafResolved] = await Promise.all([
        Promise.allSettled(sourceFetchers.map((s) => s.fn())),
        cgaTask.catch(() => ({ items: [], freeRefs: [] })),
        ctafTask.catch(() => ({ items: [], freeRefs: [] })),
    ]);

    const allFreeOfficialDocs: OfficialFreeDocRef[] = [
        ...cgaResolved.freeRefs,
        ...ctafResolved.freeRefs,
    ];

    let allNews: NewsItem[] = [];
    const sourceDiagnostics: NewsSourceDiagnostic[] = [];

    results.forEach((result, idx) => {
        const sourceName = sourceFetchers[idx].name;
        if (result.status === 'fulfilled' && Array.isArray(result.value)) {
            const items = result.value;
            allNews.push(...items);
            const latestDate = items.length > 0
                ? items.map(i => i.date).sort().reverse()[0]
                : undefined;
            sourceDiagnostics.push({
                name: sourceName,
                status: items.length > 0 ? 'ok' : 'empty',
                count: items.length,
                latestDate,
            });
        } else {
            sourceDiagnostics.push({
                name: sourceName,
                status: 'error',
                count: 0,
            });
        }
    });

    console.log(`[NEWS FLOW] Total d'articles reçus de toutes les sources: ${allNews.length}.`);

    const uniqueNewsByUrl = new Map<string, NewsItem>();
    for (const item of allNews) {
        if (item.url && !uniqueNewsByUrl.has(item.url)) {
            uniqueNewsByUrl.set(item.url, item);
        }
    }
    const uniqueNews = Array.from(uniqueNewsByUrl.values());

    console.log(`[NEWS FLOW] Total d'articles uniques (après déduplication par URL): ${uniqueNews.length}.`);

    const tunisiaKeywords = [
        'tunisie', 'tunisia', 'tunisien', 'tunisienne', 'tunis', 'jort', 'bct', 'cga', 'ctaf', 'cmf', 'inpdp', 'juridoc', 'mae',
        'banque centrale', 'comité général des assurances', 'marché financier tunisien', 'loi tunisienne', 'dinar', 'carthage',
        'assurance tunisie', 'assurances tunisie', 'banque centrale de tunisie', 'تونس', 'التونسي', 'التونسية',
        'الرائد الرسمي', 'الهيئة العامة للتأمين', 'لجنة التحاليل المالية', 'البنك المركزي التونسي'
    ];

    const nowMs = Date.now();
    const recentFlashWindowMs = 60 * 24 * 60 * 60 * 1000;
    const officialCountryListDetails: Record<string, string> = Object.create(null);
    const countryListSourceCandidates = uniqueNews
        .filter((item) => {
            const itemMs = new Date(item.date).getTime();
            if (Number.isNaN(itemMs) || nowMs - itemMs > recentFlashWindowMs) return false;
            const text = `${item.originalTitle || ""} ${item.title || ""} ${item.description || ""}`.toLowerCase();
            const hasListContext = /high[\s-]?risk|pays tiers|liste noire|liste grise|jurisdictions under increased monitoring|fatf|gafi/.test(text);
            const hasMovement = /update|updated|amend|add|added|remove|removed|delist|retrait|retire|ajout|mise à jour/.test(text);
            let host = "";
            try { host = new URL(item.url || "").hostname; } catch { }
            const officialListSource = item.source === "UE" || item.source === "GAFI" || item.source === "FATF";
            return hasListContext && hasMovement && (officialListSource || host === "news.google.com");
        })
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 8);

    await Promise.all(countryListSourceCandidates.map(async (item) => {
        if (!item.url) return;
        const sourceDetails = await fetchOfficialCountryListAnnouncementText(item.url);
        if (sourceDetails) officialCountryListDetails[item.id] = sourceDetails;
    }));

    const scoredNews = uniqueNews.map(item => {
        const itemMs = new Date(item.date).getTime();
        let score = Number.isNaN(itemMs) ? nowMs : itemMs;
        const content = (item.title + " " + (item.description || '')).toLowerCase();
        const hasExplicitForeignCountry = Boolean(item.country && item.country !== 'TN' && item.country !== 'INTL');
        let isTunisiaRelated = item.isHighPriority || item.country === 'TN';

        // Des mots génériques comme « assurance » ou « conformité » ne suffisent pas à classer un article en Tunisie.
        if (!hasExplicitForeignCountry) {
            tunisiaKeywords.forEach(kw => {
                if (content.includes(kw.toLowerCase())) {
                    isTunisiaRelated = true;
                }
            });
        }

        if (item.source === 'Juridoc.tn' || item.source === 'CGA' || item.source === 'JORT' || item.source === 'BCT' || item.source === 'CTAF') {
            isTunisiaRelated = true;
        }

        const isRecent60d = !Number.isNaN(itemMs) && (nowMs - itemMs) <= recentFlashWindowMs;
        const detectedFlash = detectRegulatoryFlash(item.title, item.description || '', item.source);
        const countryListChange = isRecent60d ? (item.countryListChange || detectCountryListChange(item, officialCountryListDetails[item.id] || "")) : undefined;
        // Un document ancien (> 60 jours) garde sa vraie date mais n'est jamais promu en Flash récent
        const isFlash = isRecent60d && Boolean(item.isFlash || detectedFlash.isFlash);
        const flashType = isFlash ? (item.flashType || detectedFlash.flashType) : undefined;

        if (isFlash) {
            if (!hasExplicitForeignCountry) isTunisiaRelated = true;
            score += (24 * 60 * 60 * 1000 * 90);
        }

        const country = isTunisiaRelated ? 'TN' : (item.country || 'INTL');
        return enrichWithOpenAccessSource(
            {
                ...item,
                score,
                isHighPriority: isTunisiaRelated,
                country,
                isFlash,
                flashType,
                countryListChange,
            },
            allFreeOfficialDocs
        );
    });

    // RÈGLE 1 : Dès qu'un texte concerne seulement les banques, NE PAS L'AFFICHER.
    // RÈGLE 2 : Exclure tout texte JORT sans lien avec la conformité / veille réglementaire des assurances.
    // RÈGLE 3 : Garder le flux général récent, tout en conservant les textes JORT pertinents d'archives.
    const displayableNews = scoredNews.filter(item => {
        if (isIrrelevantNoise(item.title, item.description || '')) return false;
        if (isPureBankingOnly(item)) return false;
        if (isJortText(item.title, item.description || '', item.source) && !isInsuranceComplianceText(item.title, item.description || '')) {
            return false;
        }
        if (item.date < '2026-01-01' && item.source !== 'JORT') {
            return false;
        }
        return true;
    });

    // Une annonce peut remonter par plusieurs médias avec des titres ou des extraits différents.
    // Regrouper les variantes proches par autorité, liste, date de publication et pays concernés.
    const sourceRank = (item: NewsItem) =>
        item.source === 'UE' || item.source === 'FATF' || item.source === 'GAFI'
            || /finance\.ec\.europa\.eu|eur-lex\.europa\.eu|fatf-gafi\.org/i.test(item.url || '')
            ? 2
            : 1;

    const listUpdateCandidates = displayableNews
        .filter((item) => item.countryListChange)
        .sort((a, b) => sourceRank(b) - sourceRank(a) || new Date(b.date).getTime() - new Date(a.date).getTime());

    const deduplicatedListUpdates: NewsItem[] = [];
    const isDuplicateListAnnouncement = (left: NewsItem, right: NewsItem) => {
        const leftChange = left.countryListChange;
        const rightChange = right.countryListChange;
        if (!leftChange || !rightChange
            || leftChange.authority !== rightChange.authority
            || leftChange.listType !== rightChange.listType) {
            return false;
        }
        if (leftChange.key === rightChange.key) return true;

        const leftDate = new Date(left.date).getTime();
        const rightDate = new Date(right.date).getTime();
        if (Number.isNaN(leftDate) || Number.isNaN(rightDate)) return false;
        const daysApart = Math.abs(leftDate - rightDate) / (24 * 60 * 60 * 1000);
        if (daysApart > 30) return false;

        const sharedCountries = leftChange.countries.filter((country) => rightChange.countries.includes(country));
        const compatibleDirection = leftChange.action === rightChange.action
            || leftChange.action === 'updated'
            || rightChange.action === 'updated';

        if (sharedCountries.length > 0) return compatibleDirection;
        return daysApart <= 2 && compatibleDirection;
    };

    for (const item of listUpdateCandidates) {
        const duplicateIndex = deduplicatedListUpdates.findIndex((existing) =>
            isDuplicateListAnnouncement(existing, item)
        );
        if (duplicateIndex < 0) {
            deduplicatedListUpdates.push(item);
            continue;
        }

        const existing = deduplicatedListUpdates[duplicateIndex];
        const existingChange = existing.countryListChange!;
        const itemChange = item.countryListChange!;
        const preferredItem = sourceRank(item) > sourceRank(existing) ? item : existing;
        const preferredChange = preferredItem.countryListChange!;
        const countries = Array.from(new Set([...existingChange.countries, ...itemChange.countries]))
            .sort((a, b) => a.localeCompare(b, "fr"));
        const addedCountries = Array.from(new Set([
            ...(existingChange.addedCountries || []),
            ...(itemChange.addedCountries || []),
        ])).sort((a, b) => a.localeCompare(b, "fr"));
        const removedCountries = Array.from(new Set([
            ...(existingChange.removedCountries || []),
            ...(itemChange.removedCountries || []),
        ])).sort((a, b) => a.localeCompare(b, "fr"));
        const action = addedCountries.length > 0 && removedCountries.length > 0
            ? "updated"
            : addedCountries.length > 0
                ? "added"
                : removedCountries.length > 0
                    ? "removed"
                    : existingChange.action === itemChange.action
                        ? existingChange.action
                        : "updated";
        const identity = countries.length > 0
            ? countries.join("|")
            : normalizeCountryListText(preferredItem.originalTitle || preferredItem.title).slice(0, 140) + "|" + preferredItem.date;
        const key = [preferredChange.authority, preferredChange.listType, action, identity].join(":");

        deduplicatedListUpdates[duplicateIndex] = {
            ...preferredItem,
            countryListChange: {
                ...preferredChange,
                action,
                countries,
                addedCountries,
                removedCountries,
                key,
            },
        };
    }

    const deduplicatedDisplayableNews = [
        ...displayableNews.filter((item) => !item.countryListChange),
        ...deduplicatedListUpdates,
    ];

    // Séparer Tunisie et International pour garantir la fraîcheur ET la présence des deux volets
    const sortChronoWithRecentFlash = (a: NewsItem, b: NewsItem) => {
        const dateA = new Date(a.date).getTime() || 0;
        const dateB = new Date(b.date).getTime() || 0;
        const recentJortA = a.source === 'JORT' && (nowMs - dateA) <= recentFlashWindowMs ? 1 : 0;
        const recentJortB = b.source === 'JORT' && (nowMs - dateB) <= recentFlashWindowMs ? 1 : 0;
        if (recentJortB !== recentJortA) {
            return recentJortB - recentJortA;
        }
        if (recentJortA && recentJortB) {
            const jortAssuranceA = isInsuranceItem(a) ? 1 : 0;
            const jortAssuranceB = isInsuranceItem(b) ? 1 : 0;
            if (jortAssuranceB !== jortAssuranceA) {
                return jortAssuranceB - jortAssuranceA;
            }
            const jortTableA = /\|\s*\d[\d\s]{2,}\s*\|/.test(a.description || '') ? 1 : 0;
            const jortTableB = /\|\s*\d[\d\s]{2,}\s*\|/.test(b.description || '') ? 1 : 0;
            if (jortTableA !== jortTableB) {
                return jortTableA - jortTableB;
            }
            if ((b.score || 0) !== (a.score || 0)) {
                return (b.score || 0) - (a.score || 0);
            }
        }
        const recentFlashA = a.isFlash && (nowMs - dateA) <= recentFlashWindowMs ? 1 : 0;
        const recentFlashB = b.isFlash && (nowMs - dateB) <= recentFlashWindowMs ? 1 : 0;
        if (recentFlashB !== recentFlashA) {
            return recentFlashB - recentFlashA;
        }
        return dateB - dateA;
    };

    const tunisiaItems = deduplicatedDisplayableNews
        .filter(item => item.isHighPriority || item.country === 'TN')
        .sort(sortChronoWithRecentFlash)
        .slice(0, 25);

    const intlItems = deduplicatedDisplayableNews
        .filter(item => !item.isHighPriority && item.country !== 'TN')
        .sort(sortChronoWithRecentFlash)
        .slice(0, 15);

    // Priorité Tunisie puis International dans la liste globale ("Tous").
    // Conserver toutes les annonces de listes détectées même si le flux international est plafonné.
    const displayedListKeys = new Set([...tunisiaItems, ...intlItems].map(item => item.countryListChange?.key).filter(Boolean));
    const remainingListUpdates = deduplicatedListUpdates.filter((item) =>
        !displayedListKeys.has(item.countryListChange?.key)
    );
    const candidates = [...tunisiaItems, ...intlItems, ...remainingListUpdates];

    // Traduction automatique vers le français pour les articles en anglais ou en arabe
    const translatedResults = await Promise.allSettled(candidates.map(translateNewsItem));
    const finalizedNews: NewsItem[] = translatedResults.map((res, index) => {
        if (res.status === 'fulfilled') return res.value;
        return candidates[index];
    });

    const parsedItems = ComplianceNewsOutputSchema.parse(finalizedNews);

    const diagnostics: NewsFeedDiagnostics = {
        fetchedAt: new Date().toISOString(),
        totalFetched: parsedItems.length,
        tunisiaCount: parsedItems.filter(i => i.isHighPriority || i.country === 'TN').length,
        intlCount: parsedItems.filter(i => !i.isHighPriority && i.country !== 'TN').length,
        sources: sourceDiagnostics,
    };

    return { items: parsedItems, diagnostics };
}

async function callGroqChatCompletion(prompt: string): Promise<string> {
    const apiKey =
        process.env.GROQ_API_KEY ||
        process.env.GROQ_KEY ||
        process.env.GROQ_APIKEY ||
        process.env.GROQ_TOKEN ||
        process.env.NEXT_PUBLIC_GROQ_API_KEY;
    if (!apiKey) {
        console.error('[AI] Missing GROQ_API_KEY');
        return 'L\'assistant IA est temporairement indisponible (Clé API manquante).';
    }

    const model = process.env.GROQ_MODEL || 'qwen/qwen3.8-27b';

    try {
        const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({
                model,
                messages: [
                    {
                        role: 'system',
                        content: `Tu es un assistant expert en conformité GRC et LCB-FT tunisienne et internationale. 
                        Ta mission est de fournir des briefings stratégiques basés sur les actualités mondiales en les interprétant à travers le prisme de la réglementation locale.
                        
                        BASE DE CONNAISSANCE RÉGLEMENTAIRE (RÉFÉRENCE) :
                        ${LEGAL_KNOWLEDGE_BASE}`
                    },
                    { role: 'user', content: prompt },
                ],
                temperature: 0.4,
            }),
        });

        if (!res.ok) {
            console.error('[AI] Groq API error', res.status);
            return 'Erreur lors de la génération du briefing IA.';
        }

        const data: any = await res.json();
        let content: string | undefined = data?.choices?.[0]?.message?.content;
        if (content) {
            content = content.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
        }
        return content || 'Impossible de générer la synthèse.';
    } catch (err) {
        console.error('[AI] Groq request failed', err);
        return 'Erreur de connexion au moteur IA.';
    }
}