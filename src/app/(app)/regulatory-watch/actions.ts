"use server";

import {
  analyzeRegulationByKeywordsDetailed,
  type AnalyzeRegulationByKeywordsInput,
  type AnalyzeRegulationByKeywordsOutput,
} from "@/ai/flows/keyword-analysis";
import * as zlib from "zlib";

export interface AnalyzeRegulationResult {
  analysis?: AnalyzeRegulationByKeywordsOutput;
  providerUsed?: string;
  error?: string;
}

export interface FetchDocumentTextResult {
  success: boolean;
  extractedText?: string;
  contentType?: "pdf" | "html" | "text" | "unknown";
  isPdfScanned?: boolean;
  requiresSubscription?: boolean;
  note?: string;
  error?: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;|&rsquo;|&lsquo;/gi, "'")
    .replace(/&laquo;/gi, "«")
    .replace(/&raquo;/gi, "»")
    .replace(/&eacute;/gi, "é")
    .replace(/&egrave;/gi, "è")
    .replace(/&ecirc;/gi, "ê")
    .replace(/&agrave;/gi, "à")
    .replace(/&ccedil;/gi, "ç")
    .replace(/&ocirc;/gi, "ô")
    .replace(/&ucirc;/gi, "û")
    .replace(/&#(\d+);/g, (_, code) => {
      const n = Number(code);
      return Number.isFinite(n) ? String.fromCharCode(n) : _;
    });
}

function cleanHtmlToText(html: string): string {
  // Privilégier la zone principale (article/main) si présente
  const mainMatch =
    html.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
    html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const targetHtml = mainMatch?.[1] && mainMatch[1].length > 250 ? mainMatch[1] : html;

  const withoutScripts = targetHtml
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<(nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|li|tr|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  const decoded = decodeHtmlEntities(withoutScripts)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return decoded;
}

function decodePdfLiteralString(raw: string): string {
  // Handle basic PDF escapes & octal codes
  let out = raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));

  // Handle UTF-16BE BOM (\xFE\xFF)
  if (out.length >= 2 && out.charCodeAt(0) === 0xfe && out.charCodeAt(1) === 0xff) {
    let utf16 = "";
    for (let i = 2; i + 1 < out.length; i += 2) {
      const code = (out.charCodeAt(i) << 8) | out.charCodeAt(i + 1);
      if (code >= 32 || code === 10) utf16 += String.fromCharCode(code);
    }
    return utf16;
  }
  return out;
}

function extractReadableTextFromPdfStream(streamText: string): string {
  const chunks: string[] = [];

  // Match PDF text arrays: [ (abc) -12 (def) ] TJ
  const tjArrayRegex = /\[((?:[^\[\]]|\n)*?)\]\s*TJ/g;
  let arrMatch: RegExpExecArray | null;
  while ((arrMatch = tjArrayRegex.exec(streamText)) !== null) {
    const inner = arrMatch[1];
    const litRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
    let litMatch: RegExpExecArray | null;
    let line = "";
    while ((litMatch = litRegex.exec(inner)) !== null) {
      line += decodePdfLiteralString(litMatch[1]);
    }
    if (line.trim()) chunks.push(line.trim());
  }

  // Fallback / complementary: single literal strings (abc) Tj
  if (chunks.length < 5) {
    const tjRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)\s*Tj/g;
    let m: RegExpExecArray | null;
    while ((m = tjRegex.exec(streamText)) !== null) {
      const decoded = decodePdfLiteralString(m[1]).trim();
      if (decoded.length >= 2) chunks.push(decoded);
    }
  }

  return chunks.join(" ").replace(/\s+/g, " ").trim();
}

function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const collected: string[] = [];

  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  let streamCount = 0;

  while ((match = streamRegex.exec(raw)) !== null && streamCount < 150) {
    streamCount++;
    const streamBytes = Buffer.from(match[1], "latin1");
    let inflated = "";
    try {
      inflated = zlib.inflateSync(streamBytes).toString("latin1");
    } catch {
      // Might be uncompressed stream or different filter
      if (/Tj|TJ/.test(match[1])) {
        inflated = match[1];
      }
    }

    if (inflated && (/BT[\s\S]*ET/.test(inflated) || /Tj|TJ/.test(inflated))) {
      const text = extractReadableTextFromPdfStream(inflated);
      if (text && /[a-zA-ZéèêàçîôûÉÈÀ]{3,}/.test(text)) {
        collected.push(text);
      }
    }

    if (collected.join("\n").length > 16000) break;
  }

  return collected.join("\n").replace(/\s{3,}/g, " ").trim().slice(0, 14000);
}

/**
 * Télécharge et extrait automatiquement le texte d'un document réglementaire en ligne (PDF ou page Web)
 * pour alimenter l'analyse IA sans obliger l'utilisateur à copier-coller manuellement.
 */
export async function fetchDocumentTextForAnalysisAction(
  url: string
): Promise<FetchDocumentTextResult> {
  if (!url || !/^https?:\/\//i.test(url.trim())) {
    return { success: false, error: "URL invalide ou absente." };
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);

    const res = await fetch(url.trim(), {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/pdf,text/html,application/xhtml+xml,text/plain,*/*",
      },
    });
    clearTimeout(timer);

    if (!res.ok) {
      return {
        success: false,
        error: `Le serveur source a répondu HTTP ${res.status}.`,
      };
    }

    const contentTypeHeader = (res.headers.get("content-type") || "").toLowerCase();
    const looksLikePdf = contentTypeHeader.includes("pdf") || /\.pdf(\?|$|#)/i.test(url);

    if (looksLikePdf) {
      const arrayBuf = await res.arrayBuffer();
      const pdfBuf = Buffer.from(arrayBuf);
      const extracted = extractTextFromPdfBuffer(pdfBuf);

      if (extracted.length >= 120) {
        return {
          success: true,
          contentType: "pdf",
          extractedText: extracted,
          note: `Contenu PDF extrait (${extracted.length.toLocaleString("fr-FR")} caractères).`,
        };
      }

      return {
        success: false,
        contentType: "pdf",
        isPdfScanned: true,
        note: "Ce fichier PDF semble numérisé (image sans couche texte) ou chiffré. L'analyse portera sur les métadonnées officielles et la base légale.",
      };
    }

    const htmlOrText = await res.text();
    if (!htmlOrText || htmlOrText.trim().length === 0) {
      return { success: false, contentType: "unknown", error: "Contenu distant vide." };
    }

    const cleanedText = cleanHtmlToText(htmlOrText);
    const hasPaywall =
      /vous\s+[eê]tes\s+abonn[eé]|identifiez-vous|acc[eé]der\s+imm[eé]diatement\s+[àa]\s+l'int[eé]gralit[eé]/i.test(
        cleanedText
      );

    return {
      success: cleanedText.length >= 80,
      contentType: "html",
      requiresSubscription: hasPaywall,
      extractedText: cleanedText.slice(0, 14000),
      note: hasPaywall
        ? "Extrait public récupéré (document complet protégé par abonnement sur la source)."
        : `Contenu web officiel extrait (${Math.min(cleanedText.length, 14000).toLocaleString("fr-FR")} caractères).`,
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.name === "AbortError"
        ? "Délai dépassé lors de la lecture du document distant."
        : err?.message || "Impossible de télécharger le document distant.",
    };
  }
}

export async function analyzeRegulationAction(
  regulationText: string,
  keywords: string[],
  customKnowledgeBase?: string
): Promise<AnalyzeRegulationResult> {
  try {
    const input: AnalyzeRegulationByKeywordsInput = {
      regulationText,
      keywords,
      customKnowledgeBase,
    };
    const { analysis, providerUsed } = await analyzeRegulationByKeywordsDetailed(input);
    return { analysis, providerUsed };
  } catch (error) {
    console.error("Error in analyzeRegulationAction:", error);
    const errorMessage =
      error instanceof Error ? error.message : "Une erreur est survenue lors de l'analyse IA.";
    return { error: errorMessage };
  }
}
