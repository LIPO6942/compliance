"use server";

import { fetchJortArticleFullText, summarizeNewsFlow } from "@/ai/flows/news-flow";
import { type JortArticleFullTextResult, type NewsItem } from "@/types/compliance";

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
        return {
            articleLabel: item.title || "Article JORT",
            issueLabel: "JORT",
            date: item.date || "",
            arabicText: item.originalDescription || item.description || "",
            frenchSummary: item.description || "",
            frenchTranslation: item.description || "",
            coverage: "partial",
            sourceMode: "cached-metadata",
            officialUrl: item.url,
            error: message,
        };
    }
}
