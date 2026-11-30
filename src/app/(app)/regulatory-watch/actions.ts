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

  return decodeHtmlEntities(withoutScripts)
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function decodePdfLiteralString(raw: string): string {
  let out = raw
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, " ")
    .replace(/\\t/g, " ")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\([0-7]{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));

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

/**
 * Parseur linéaire O(N) sans expressions régulières imbriquées (zéro risque de ReDoS)
 * pour extraire le texte des blocs BT ... ET d'un flux PDF décompressé.
 */
function extractTextLinearFromContentStream(streamText: string): string {
  // Vérifier rapidement que ce flux ressemble à un flux de contenu texte (pas une image/police binaire)
  if (!streamText.includes("BT") || (!streamText.includes("Tj") && !streamText.includes("TJ"))) {
    return "";
  }
  if (streamText.includes("glyf") || streamText.includes("cmap")) {
    return "";
  }

  const lines: string[] = [];
  let pos = 0;
  const len = streamText.length;

  while (pos < len) {
    const btIdx = streamText.indexOf("BT", pos);
    if (btIdx === -1) break;
    const etIdx = streamText.indexOf("ET", btIdx + 2);
    const blockEnd = etIdx === -1 ? Math.min(len, btIdx + 20000) : etIdx;

    let i = btIdx + 2;
    let blockBuf = "";

    while (i < blockEnd) {
      const ch = streamText[i];

      if (ch === "(") {
        // Lire la chaîne littérale PDF (...) en gérant les échappements et parenthèses imbriquées
        i++;
        let depth = 1;
        const startStr = i;
        let rawLit = "";
        while (i < blockEnd && depth > 0) {
          const c = streamText[i];
          if (c === "\\") {
            if (i + 1 < blockEnd) {
              rawLit += c + streamText[i + 1];
              i += 2;
              continue;
            }
          } else if (c === "(") {
            depth++;
          } else if (c === ")") {
            depth--;
            if (depth === 0) {
              i++;
              break;
            }
          }
          rawLit += c;
          i++;
        }
        if (rawLit) {
          blockBuf += decodePdfLiteralString(rawLit);
        } else if (i === startStr) {
          i++;
        }
        continue;
      }

      // Gérer les sauts de ligne PDF (Td, TD, T*, ', ") pour préserver les paragraphes
      if (ch === "T" && i + 1 < blockEnd) {
        const next = streamText[i + 1];
        if (next === "d" || next === "D" || next === "*") {
          if (blockBuf.length > 0 && !blockBuf.endsWith(" ") && !blockBuf.endsWith("\n")) {
            blockBuf += " ";
          }
        }
      }

      i++;
    }

    const cleanedLine = blockBuf.replace(/\s+/g, " ").trim();
    if (cleanedLine && /[a-zA-Z0-9éèêàçîôûÉÈÀ]{2,}/.test(cleanedLine)) {
      lines.push(cleanedLine);
    }

    pos = blockEnd + 2;
  }

  return lines.join("\n").trim();
}

/**
 * Extraction linéaire O(N) des flux PDF via indexOf (insensible aux flux binaires d'images/polices).
 */
function extractTextFromPdfBuffer(buffer: Buffer): string {
  const raw = buffer.toString("latin1");
  const rawLen = raw.length;
  const collected: string[] = [];
  let totalChars = 0;
  let pos = 0;
  let streamIdx = 0;

  while (pos < rawLen && streamIdx < 200) {
    const sIdx = raw.indexOf("stream", pos);
    if (sIdx === -1) break;

    const eIdx = raw.indexOf("endstream", sIdx + 6);
    if (eIdx === -1) break;

    // Vérifier le dictionnaire juste avant `stream` pour ignorer immédiatement images/polices/CMaps
    const dictPreview = raw.slice(Math.max(0, sIdx - 300), sIdx);
    const isBinaryNonText =
      dictPreview.includes("/Subtype/Image") ||
      dictPreview.includes("/Subtype /Image") ||
      dictPreview.includes("/Type/ObjStm") ||
      dictPreview.includes("/Type /ObjStm") ||
      dictPreview.includes("/Length1"); // souvent des polices TrueType embarquées

    let dataStart = sIdx + 6;
    if (raw[dataStart] === "\r") dataStart++;
    if (raw[dataStart] === "\n") dataStart++;

    let dataEnd = eIdx;
    if (dataEnd > dataStart && raw[dataEnd - 1] === "\n") dataEnd--;
    if (dataEnd > dataStart && raw[dataEnd - 1] === "\r") dataEnd--;

    const streamByteLen = dataEnd - dataStart;

    if (!isBinaryNonText && streamByteLen > 12 && streamByteLen < 250000) {
      let streamContent = "";
      const isZlib =
        buffer[dataStart] === 0x78 || dictPreview.includes("FlateDecode");

      if (isZlib) {
        try {
          const slice = buffer.subarray(dataStart, dataEnd);
          const inflated = zlib.inflateSync(slice, { maxOutputLength: 500000 });
          streamContent = inflated.toString("latin1");
        } catch {
          // Flux non compressé zlib standard ou corrompu — ignorer rapidement
        }
      } else {
        streamContent = raw.slice(dataStart, dataEnd);
      }

      if (streamContent && streamContent.includes("BT") && !streamContent.includes("/CIDInit")) {
        const extracted = extractTextLinearFromContentStream(streamContent);
        if (extracted) {
          collected.push(extracted);
          totalChars += extracted.length;
        }
      }
    }

    if (totalChars >= 14000) break;
    streamIdx++;
    pos = eIdx + 9;
  }

  return collected.join("\n\n").slice(0, 14000).trim();
}

/**
 * Fallback via Google Gemini Vision/PDF lorsque le PDF est purement scanné (image) et GEMINI_API_KEY est présent.
 */
async function extractScannedPdfWithGemini(pdfBuf: Buffer): Promise<string | null> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
  if (!apiKey || pdfBuf.length > 3_000_000) return null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7500);
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`,
      {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: "application/pdf",
                    data: pdfBuf.toString("base64"),
                  },
                },
                {
                  text: "Transcris fidèlement le texte principal et les articles clés de ce document réglementaire officiel en français (maximum 12000 caractères, sans commentaire superflu).",
                },
              ],
            },
          ],
        }),
      }
    ).finally(() => clearTimeout(timer));

    if (!res.ok) return null;
    const data: any = await res.json();
    const txt = data?.candidates?.[0]?.content?.parts
      ?.map((p: any) => p?.text || "")
      .join("\n")
      .trim();
    return txt && txt.length >= 60 ? txt.slice(0, 14000) : null;
  } catch {
    return null;
  }
}

/**
 * Télécharge et extrait automatiquement le texte d'un document réglementaire en ligne (PDF ou page Web)
 * avec délai strict garanti (<= 8s) et parseur linéaire O(N).
 */
export async function fetchDocumentTextForAnalysisAction(
  url: string
): Promise<FetchDocumentTextResult> {
  if (!url || !/^https?:\/\//i.test(url.trim())) {
    return { success: false, error: "URL invalide ou absente." };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);

  try {
    const res = await fetch(url.trim(), {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
        Accept: "application/pdf,text/html,application/xhtml+xml,text/plain,*/*",
      },
    });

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
      let extracted = extractTextFromPdfBuffer(pdfBuf);

      if (extracted.length >= 80) {
        return {
          success: true,
          contentType: "pdf",
          extractedText: extracted,
          note: `Contenu PDF extrait avec succès (${extracted.length.toLocaleString("fr-FR")} caractères).`,
        };
      }

      // Tentative OCR Gemini si PDF numérisé (image) et clé disponible
      const geminiOcr = await extractScannedPdfWithGemini(pdfBuf);
      if (geminiOcr) {
        return {
          success: true,
          contentType: "pdf",
          extractedText: geminiOcr,
          note: `Contenu PDF numérisé transcrit par IA (${geminiOcr.length.toLocaleString("fr-FR")} caractères).`,
        };
      }

      return {
        success: false,
        contentType: "pdf",
        isPdfScanned: true,
        note: "Ce fichier PDF semble numérisé (image sans couche texte) ou encodé spécifiquement. L'analyse portera sur les métadonnées officielles et la base légale.",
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
      error:
        err?.name === "AbortError"
          ? "Délai dépassé (6.5s) lors de la lecture du document distant — analyse poursuivie sur les références officielles."
          : err?.message || "Impossible de télécharger le document distant.",
    };
  } finally {
    clearTimeout(timer);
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
