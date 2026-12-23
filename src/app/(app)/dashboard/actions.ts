"use server";

import { continueJortArticleFullText, fetchJortArticleFullText, summarizeNewsFlow, translateJortArticleToFrench } from "@/ai/flows/news-flow";
import { type JortArticleFullTextResult, type JortReconstructionCursor, type NewsItem } from "@/types/compliance";

export interface SummarizeNewsResult {
    summary?: string;
    error?: string;
}

export async function summarizeNewsAction(
    newsItems: NewsItem[]
): Promise<SummarizeNewsResult> {
    try {
        const summary = await summarizeNewsFlow(newsItems);
        return { summary };
    } catch (error) {
        console.error("Error in summarizeNewsAction:", error);
        const errorMessage = error instanceof Error ? error.message : "An unknown error occurred during AI synthesis.";
        return { error: errorMessage };
    }
}

export async function getJortArticleFullTextAction(
    item: NewsItem
): Promise<JortArticleFullTextResult> {
    try {
        return await fetchJortArticleFullText(item);
    } catch (error) {
        console.error("Error in getJortArticleFullTextAction:", error);
        const message = error instanceof Error ? error.message : "Erreur lors de la récupération de l'article JORT.";
        const fallbackText = item.originalDescription || item.description || "";
        return {
            articleLabel: item.title || "Article JORT",
            issueLabel: "JORT",
            date: item.date || "",
            language: /[\u0600-\u06FF]/.test(fallbackText) ? "ar" : "fr",
            arabicText: fallbackText,
            frenchSummary: "",
            frenchTranslation: "",
            coverage: "partial",
            sourceMode: "cached-metadata",
            officialUrl: item.url,
            error: message,
        };
    }
}

export async function continueJortArticleFullTextAction(
    cursor: JortReconstructionCursor
): Promise<JortArticleFullTextResult | null> {
    try {
        return await continueJortArticleFullText(cursor);
    } catch (error) {
        console.error("Error in continueJortArticleFullTextAction:", error);
        return null;
    }
}

export async function translateJortArticleAction(params: {
    arabicText: string;
    additionalClauses?: string[];
    issueLabel?: string;
    articleLabel?: string;
    arabicHeading?: string;
}): Promise<{ frenchSummary: string; frenchTranslation: string; error?: string }> {
    try {
        return await translateJortArticleToFrench(params);
    } catch (error) {
        console.error("Error in translateJortArticleAction:", error);
        return {
            frenchSummary: "",
            frenchTranslation: "",
            error: error instanceof Error ? error.message : "Erreur lors de la traduction de l'article JORT.",
        };
    }
}
