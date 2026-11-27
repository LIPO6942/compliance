
'use server';

/**
 * @fileOverview A flow for fetching compliance news from multiple APIs (NewsAPI, GNews, MarketAux).
 *
 * - fetchComplianceNews - A function that returns a list of compliance news items.
 * - ComplianceNewsOutput - The return type for the fetchComplianceNews function.
 */

import { z } from 'zod';
import type { NewsItem, NewsFeedDiagnostics, NewsSourceDiagnostic } from '@/types/compliance';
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

function parseFrenchDateToIso(input?: string): string {
    if (!input) return new Date().toISOString().split('T')[0];
    const clean = input.trim();

    // Format DD/MM/YYYY
    const slashMatch = clean.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (slashMatch) {
        return `${slashMatch[3]}-${slashMatch[2]}-${slashMatch[1]}`;
    }

    // Format français littéral (ex: "04 Novembre 2026", "décembre 2025", "11 Novembre 2022")
    const months: Record<string, string> = {
        janvier: '01', janv: '01', février: '02', fevrier: '02', févr: '02', fevr: '02',
        mars: '03', avril: '04', mai: '05', juin: '06', juillet: '07', juil: '07',
        août: '08', aout: '08', septembre: '09', sept: '09', octobre: '10', oct: '10',
        novembre: '11', nov: '11', décembre: '12', decembre: '12', déc: '12', dec: '12',
    };
    const literalMatch = clean.toLowerCase().match(/(?:(\d{1,2})\s+)?(janvier|janv|février|fevrier|févr|fevr|mars|avril|mai|juin|juillet|juil|août|aout|septembre|sept|octobre|oct|novembre|nov|décembre|decembre|déc|dec)\s+(20\d{2})/);
    if (literalMatch) {
        const day = (literalMatch[1] || '01').padStart(2, '0');
        const month = months[literalMatch[2]] || '01';
        const year = literalMatch[3];
        return `${year}-${month}-${day}`;
    }

    return new Date().toISOString().split('T')[0];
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

function isInsuranceComplianceText(title: string, description: string = ''): boolean {
    const text = `${title} ${description}`.toLowerCase();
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
        'تأمين', 'التأمين', 'تأمينات', 'الهيئة العامة للتأمين', 'الامتثال', 'غسل الأموال',
        'تمويل الإرهاب', 'لجنة التحاليل المالية', 'تجميد الأموال', 'المعطيات الشخصية'
    ];
    return relevantKeywords.some(kw => text.includes(kw));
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

function isIrrelevantNoise(title: string, description: string = ''): boolean {
    if (isForeignOrOffTopic(title, description)) {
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
        originalLanguage: z.string().optional(),
        isTranslated: z.boolean().optional(),
        country: z.string().optional(),
        isFlash: z.boolean().optional(),
        flashType: z.string().optional(),
        translatedTitle: z.string().optional(),
        sector: z.string().optional(),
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
        const date = parseFrenchDateToIso(decodeHtmlEntities(dateMatch?.[1] || ''));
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
const fetchFromJortDirect = async (): Promise<NewsItem[]> => {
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

// 3. Source directe CGA Officiel (cga.gov.tn — Règlements, Avenants & LBA/FT/P)
const fetchFromCgaDirect = async (): Promise<NewsItem[]> => {
    const pages = [
        { url: 'https://www.cga.gov.tn/index.php?L=0&id=33', label: 'Règlement CGA' },
        { url: 'https://www.cga.gov.tn/index.php?L=0&id=222', label: 'CGA LBA/FT/P' },
    ];

    try {
        const responses = await Promise.allSettled(
            pages.map(async (p) => {
                const res = await fetch(p.url, {
                    headers: { 'User-Agent': JURIDOC_AJAX_HEADERS['User-Agent'] },
                    cache: 'no-store',
                    signal: AbortSignal.timeout(7000),
                });
                if (!res.ok) return { label: p.label, html: '' };
                return { label: p.label, html: await res.text() };
            })
        );

        const seenUrls = new Set<string>();
        const items: NewsItem[] = [];

        for (const r of responses) {
            if (r.status !== 'fulfilled' || !r.value.html) continue;
            const { html, label } = r.value;
            const linkRegex = /<a[^>]*href="(fileadmin\/[^"]*?\.pdf)"[^>]*>([\s\S]*?)<\/a>/gi;
            let m: RegExpExecArray | null;
            let countOnPage = 0;

            while ((m = linkRegex.exec(html)) !== null && countOnPage < 6) {
                const relPdf = m[1].trim();
                const fullUrl = `https://www.cga.gov.tn/${relPdf}`;
                const rawTitle = decodeHtmlEntities(m[2]);

                if (!rawTitle || rawTitle.length < 15 || /^(cga|règlement)$/i.test(rawTitle) || seenUrls.has(fullUrl)) {
                    continue;
                }
                seenUrls.add(fullUrl);
                countOnPage++;

                const isoDate = parseFrenchDateToIso(rawTitle);
                items.push({
                    id: fullUrl,
                    title: rawTitle,
                    date: isoDate,
                    source: 'CGA',
                    description: `${label} — Document officiel publié par le Comité Général des Assurances (Tunisie).`,
                    url: fullUrl,
                    isHighPriority: true,
                    country: 'TN',
                    sector: 'assurance',
                    isFlash: true,
                    flashType: 'CGA',
                });
            }
        }

        items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        console.log(`[NEWS FLOW] CGA Officiel: ${items.length} textes extraits.`);
        return items.slice(0, 8);
    } catch (error) {
        console.error("[NEWS FLOW] Error in fetchFromCgaDirect:", error);
        return [];
    }
};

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
            .slice(0, 12)
            .map((item: any): NewsItem => {
                const itemDate = extractItemDate(item);
                return {
                    id: item.guid || item.link,
                    title: item.title,
                    date: itemDate.toISOString().split('T')[0],
                    source: 'Autre',
                    description: item.contentSnippet || 'أخبار الامتثال والتنظيم في تونس.',
                    url: item.link,
                    imageUrl: undefined,
                    isHighPriority: true,
                    country: 'TN',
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
    const text = (item.title + " " + (item.description || "")).toLowerCase();
    return (
        item.source === 'CGA' ||
        item.flashType === 'CGA' ||
        text.includes('assurance') ||
        text.includes('assurances') ||
        text.includes('assureur') ||
        text.includes('assureurs') ||
        text.includes('cga') ||
        text.includes('mae') ||
        text.includes('bancassurance') ||
        text.includes('banque-assurance') ||
        text.includes('تأمين') ||
        text.includes('التأمين') ||
        text.includes('مؤمن') ||
        text.includes('تأمينات')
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
                sector: isInsurance ? 'assurance' : undefined,
            };
        }
    }

    return {
        ...item,
        sector: isInsurance ? 'assurance' : undefined,
    };
}

// Détection automatique des textes officiels et alertes flash (JORT Assurances/Conformité, CGA, BCT, CTAF)
function detectRegulatoryFlash(title: string, description: string, source: string): { isFlash: boolean; flashType?: 'JORT' | 'CGA' | 'BCT' | 'CTAF' } {
    const text = (title + " " + (description || '')).toLowerCase();
    const isOfficialText = text.includes('décret') || text.includes('decret') || text.includes('circulaire') || text.includes('arrêté') || text.includes('arrete') || text.includes('loi n°') || text.includes('loi organique') || text.includes('décision') || text.includes('décision générale') || text.includes('منشور') || text.includes('مرسوم') || text.includes('قرار');

    if (isJortText(title, description, source)) {
        if (isInsuranceComplianceText(title, description)) {
            return { isFlash: true, flashType: 'JORT' };
        }
        return { isFlash: false };
    }
    if (source === 'CGA' || text.includes('cga') || text.includes('comité général des assurances') || text.includes('الهيئة العامة للتأمين')) {
        if (isOfficialText || text.includes('assurance') || text.includes('réforme') || text.includes('lcb-ft') || text.includes('règlement')) {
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

async function fetchComplianceNewsFlowWithDiagnostics(): Promise<{
    items: ComplianceNewsOutput;
    diagnostics: NewsFeedDiagnostics;
}> {
    const sourceFetchers: { name: string; fn: () => Promise<NewsItem[]> }[] = [
        { name: 'Juridoc.tn Assurances', fn: fetchFromJuridocAssurances },
        { name: 'JORT Officiel (JO 2026)', fn: fetchFromJortDirect },
        { name: 'CGA Officiel', fn: fetchFromCgaDirect },
        { name: 'Google News TN', fn: fetchFromGoogleNewsRSS },
        { name: 'Presse Arabe TN', fn: fetchFromArabicNews },
        { name: 'ComplyAdvantage', fn: fetchFromComplyAdvantage },
        { name: 'GAFI / FATF', fn: fetchFromFATF },
        { name: 'AML Intelligence', fn: fetchFromAMLIntelligence },
        { name: 'KPMG', fn: fetchFromKPMG },
        { name: 'NewsAPI', fn: fetchFromNewsAPI },
        { name: 'GNews', fn: fetchFromGNews },
        { name: 'MarketAux', fn: fetchFromMarketAux },
    ];

    const results = await Promise.allSettled(sourceFetchers.map((s) => s.fn()));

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
        'tunisie', 'tunisien', 'tunisienne', 'tunis', 'jort', 'bct', 'cga', 'ctaf', 'cmf', 'inpdp', 'juridoc', 'mae',
        'banque centrale', 'comité général des assurances', 'marché financier', 'loi tunisienne', 'dinar', 'carthage',
        'assurance tunisie', 'assurances tunisie', 'banque centrale de tunisie', 'الامتثال', 'التأمين', 'المركزي', 'تونس'
    ];

    const nowMs = Date.now();
    const recentFlashWindowMs = 35 * 24 * 60 * 60 * 1000;

    const scoredNews = uniqueNews.map(item => {
        const itemMs = new Date(item.date).getTime();
        let score = Number.isNaN(itemMs) ? nowMs : itemMs;
        const content = (item.title + " " + (item.description || '')).toLowerCase();
        let isTunisiaRelated = item.isHighPriority || item.country === 'TN';

        tunisiaKeywords.forEach(kw => {
            if (content.includes(kw.toLowerCase())) {
                isTunisiaRelated = true;
            }
        });

        if (item.source === 'Juridoc.tn' || item.source === 'CGA' || item.source === 'JORT' || item.source === 'BCT' || item.source === 'CTAF') {
            isTunisiaRelated = true;
        }

        const detectedFlash = detectRegulatoryFlash(item.title, item.description || '', item.source);
        const isFlash = Boolean(item.isFlash || detectedFlash.isFlash);
        const flashType = item.flashType || detectedFlash.flashType;

        if (isFlash) {
            isTunisiaRelated = true;
            score += (24 * 60 * 60 * 1000 * 90);
        }

        const country = isTunisiaRelated ? 'TN' : (item.country || 'INTL');
        return {
            ...item,
            score,
            isHighPriority: isTunisiaRelated,
            country,
            isFlash,
            flashType,
        };
    });

    // RÈGLE 1 : Dès qu'un texte concerne seulement les banques, NE PAS L'AFFICHER.
    // RÈGLE 2 : Exclure tout texte JORT sans lien avec la conformité / veille réglementaire des assurances.
    const displayableNews = scoredNews.filter(item => {
        if (isPureBankingOnly(item)) return false;
        if (isJortText(item.title, item.description || '', item.source) && !isInsuranceComplianceText(item.title, item.description || '')) {
            return false;
        }
        return true;
    });

    // Séparer Tunisie et International pour garantir la fraîcheur ET la présence des deux volets
    const sortChronoWithRecentFlash = (a: NewsItem, b: NewsItem) => {
        const dateA = new Date(a.date).getTime() || 0;
        const dateB = new Date(b.date).getTime() || 0;
        const recentFlashA = a.isFlash && (nowMs - dateA) <= recentFlashWindowMs ? 1 : 0;
        const recentFlashB = b.isFlash && (nowMs - dateB) <= recentFlashWindowMs ? 1 : 0;
        if (recentFlashB !== recentFlashA) {
            return recentFlashB - recentFlashA;
        }
        return dateB - dateA;
    };

    const tunisiaItems = displayableNews
        .filter(item => item.isHighPriority || item.country === 'TN')
        .sort(sortChronoWithRecentFlash)
        .slice(0, 25);

    const intlItems = displayableNews
        .filter(item => !item.isHighPriority && item.country !== 'TN')
        .sort(sortChronoWithRecentFlash)
        .slice(0, 15);

    // Priorité Tunisie puis International dans la liste globale ("Tous")
    const candidates = [...tunisiaItems, ...intlItems];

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
