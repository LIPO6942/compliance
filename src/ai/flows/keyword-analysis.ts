
'use server';

/**
 * @fileOverview Analyzes a regulatory text based on a list of keywords.
 *
 * - analyzeRegulationByKeywords - A function that analyzes a regulation for a given set of keywords.
 * - analyzeRegulationByKeywordsDetailed - Detailed variant returning providerUsed metadata.
 * - AnalyzeRegulationByKeywordsInput - The input type for the analyzeRegulationByKeywords function.
 * - AnalyzeRegulationByKeywordsOutput - The return type for the analyzeRegulationByKeywords function.
 */

import { z } from 'zod';
import { LEGAL_KNOWLEDGE_BASE } from '../constants/knowledge-base';

const AnalyzeRegulationByKeywordsInputSchema = z.object({
  regulationText: z.string().describe('The text of the regulation to evaluate.'),
  keywords: z.array(z.string()).describe('A list of keywords to analyze the text against.'),
  customKnowledgeBase: z.string().optional().describe('Textes légaux de référence.'),
});
export type AnalyzeRegulationByKeywordsInput = z.infer<typeof AnalyzeRegulationByKeywordsInputSchema>;

export type AnalyzeRegulationByKeywordsOutput = Record<string, string[]>;
const AnalyzeRegulationByKeywordsOutputSchema = z.record(z.string(), z.array(z.string()));

export interface DetailedKeywordAnalysisResult {
  analysis: AnalyzeRegulationByKeywordsOutput;
  providerUsed: string;
}

/**
 * Strip DeepSeek/Qwen <think>...</think> blocks and markdown code fences.
 */
function stripThinkingAndFences(raw: string): string {
  let cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  if (!cleaned && raw.includes('<think>')) {
    cleaned = raw.replace(/<think>[\s\S]*/gi, '').trim();
  }
  if (!cleaned) cleaned = raw.trim();

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }
  return cleaned;
}

function parseJsonRecord(raw: string): Record<string, string[]> | null {
  if (!raw || !raw.trim()) return null;
  const cleaned = stripThinkingAndFences(raw);

  const tryParse = (candidate: string): Record<string, string[]> | null => {
    try {
      const obj = JSON.parse(candidate);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
      const out: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (Array.isArray(v)) {
          const pts = v.map((item) => String(item ?? '').trim()).filter(Boolean).slice(0, 3);
          if (pts.length > 0) out[k] = pts;
        } else if (typeof v === 'string' && v.trim()) {
          out[k] = [v.trim()];
        }
      }
      return Object.keys(out).length > 0 ? out : null;
    } catch {
      return null;
    }
  };

  const direct = tryParse(cleaned);
  if (direct) return direct;

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return tryParse(cleaned.slice(firstBrace, lastBrace + 1));
  }
  return null;
}

function extractThreeBulletPoints(text: string): string[] {
  if (!text) return [];
  const cleaned = stripThinkingAndFences(text);

  const lines = cleaned
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const bullets = lines.filter((l) => /^[\-*\d•]+[\.)]?\s+/.test(l)).slice(0, 3);
  if (bullets.length > 0) {
    return bullets.map((b) => b.replace(/^[\-*\d•]+[\.)]?\s+/, '').trim());
  }

  return cleaned
    .split(/(?<=[\.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 3);
}

function buildBatchPrompt(regulationText: string, keywords: string[]): string {
  const truncatedText = regulationText.length > 14000
    ? regulationText.substring(0, 14000) + '\n...[Texte tronqué pour respect de la fenêtre contextuelle]'
    : regulationText;

  return `Tu es un expert senior en conformité réglementaire des assurances (CGA, BCT, CTAF, JORT, LCB-FT Tunisie et GAFI).
Analyse le texte réglementaire ci-dessous pour CHACUN des thèmes / mots-clés suivants :
${keywords.map((k, idx) => `${idx + 1}. "${k}"`).join('\n')}

Pour CHAQUE mot-clé, fournis exactement 3 points concis, opérationnels et en français :
1. Obligations Principales : Ce que le texte impose ou modifie concrètement par rapport à ce thème (avec références d'articles si disponibles).
2. Risques & Impacts MAE : Les risques réglementaires, financiers, LCB-FT ou opérationnels pour une compagnie d'assurances (MAE Assurances).
3. Action Prioritaire : La mesure concrète à intégrer au dispositif de contrôle, procédures ou fiches KYC.

Réponds UNIQUEMENT par un objet JSON valide dont les clés sont EXACTEMENT les libellés des mots-clés demandés, et les valeurs sont des tableaux de 3 chaînes de caractères. Exemple de structure attendue :
{
  "${keywords[0]}": [
    "Obligations Principales : ...",
    "Risques & Impacts : ...",
    "Action Prioritaire : ..."
  ]
}

TEXTE RÉGLEMENTAIRE À ANALYSER :
"""
${truncatedText}
"""`;
}

function buildSingleKeywordPrompt(regulationText: string, keyword: string): string {
  const truncatedText = regulationText.length > 10000
    ? regulationText.substring(0, 10000) + '\n...[Texte tronqué]'
    : regulationText;

  return `Tu es un expert en conformité réglementaire des assurances en Tunisie. Analyse le texte fourni sous l'angle spécifique du mot-clé "${keyword}".

Ta réponse doit être structurée en exactement 3 points numérotés en français :
1. Obligations Principales : Identifie les exigences liées au mot-clé.
2. Risques & Impacts : Décris le risque de non-conformité pour l'assureur.
3. Recommandation / Action : Propose une action prioritaire concrète.

Texte à analyser :
${truncatedText}`;
}

async function callGroqBatch(
  prompt: string,
  systemPrompt: string
): Promise<{ content: string; modelUsed: string } | null> {
  const apiKey =
    process.env.GROQ_API_KEY ||
    process.env.GROQ_KEY ||
    process.env.GROQ_APIKEY ||
    process.env.GROQ_TOKEN ||
    process.env.NEXT_PUBLIC_GROQ_API_KEY;

  if (!apiKey) {
    console.warn('[AI KeywordAnalysis] Aucune clé Groq configurée.');
    return null;
  }

  const configuredModel = process.env.GROQ_MODEL?.trim();
  const models = Array.from(
    new Set(
      [
        configuredModel,
        'llama-3.3-70b-versatile',
        'llama-3.1-8b-instant',
        'qwen/qwen3-32b',
        'qwen/qwen3.8-27b',
      ].filter((m): m is string => Boolean(m && m.length > 0))
    )
  );

  for (const model of models) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ],
          temperature: 0.2,
          response_format: { type: 'json_object' },
        }),
      });

      let finalRes = res;
      if (!res.ok) {
        // Retry once without response_format in case model rejects json_object
        const retryRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: 'system', content: systemPrompt },
              { role: 'user', content: prompt },
            ],
            temperature: 0.2,
          }),
        });
        if (retryRes.ok) {
          finalRes = retryRes;
        }
      }

      if (finalRes.ok) {
        const data: any = await finalRes.json();
        const content: string | undefined = data?.choices?.[0]?.message?.content;
        if (content && content.trim().length > 0) {
          return { content, modelUsed: `Groq (${model})` };
        }
      } else {
        console.warn(`[AI KeywordAnalysis] Groq ${model} HTTP ${finalRes.status}:`, await safeText(finalRes));
      }
    } catch (err) {
      console.warn(`[AI KeywordAnalysis] Groq ${model} error:`, err);
    }
  }

  return null;
}

async function callGeminiFallback(
  prompt: string,
  systemPrompt: string
): Promise<{ content: string; modelUsed: string } | null> {
  const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENAI_API_KEY;
  if (!apiKey) return null;

  const models = ['gemini-2.0-flash', 'gemini-1.5-flash'];
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: 'application/json',
          },
        }),
      });

      if (res.ok) {
        const data: any = await res.json();
        const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p?.text || '').join('\n').trim();
        if (text) {
          return { content: text, modelUsed: `Gemini (${model})` };
        }
      } else {
        console.warn(`[AI KeywordAnalysis] Gemini ${model} HTTP ${res.status}:`, await safeText(res));
      }
    } catch (err) {
      console.warn(`[AI KeywordAnalysis] Gemini ${model} error:`, err);
    }
  }
  return null;
}

function buildAutonomousComplianceAnalysis(
  regulationText: string,
  keywords: string[],
  knowledgeBase: string
): AnalyzeRegulationByKeywordsOutput {
  const lowerText = regulationText.toLowerCase();
  const isCga = /cga|comit[eé]\s+g[eé]n[eé]ral\s+des\s+assurances|r[eè]glement.*03\/2018|avenant/i.test(lowerText);
  const isJort = /jort|journal officiel|d[eé]cret|loi\s+n°|arr[eê]t[eé]/i.test(lowerText);
  const isCtaf = /ctaf|d[eé]claration de soup[çc]on|gel|sanction|lcb|lab|2015-26/i.test(lowerText);

  const detectedRefMatch = regulationText.match(/(?:r[eè]glement|avenant|loi|d[eé]cret|circulaire|d[eé]cision|avis)[^\n.;]{0,80}/i);
  const detectedRef = detectedRefMatch ? detectedRefMatch[0].trim() : 'texte réglementaire soumis';

  const authorityHint = isCga
    ? 'Comité Général des Assurances (CGA)'
    : isCtaf
      ? 'Commission Tunisienne des Analyses Financières (CTAF)'
      : isJort
        ? 'Journal Officiel de la République Tunisienne (JORT)'
        : 'Autorité réglementaire / Référentiel interne';

  const kbHint = /03\/2018|2019-02|2015-26/.test(knowledgeBase)
    ? 'Référentiels MAE vérifiés (Loi 2015-26, Règlements CGA 2019-02 / 03-2018)'
    : 'Base légale de conformité MAE';

  const result: AnalyzeRegulationByKeywordsOutput = {};
  for (const kw of keywords) {
    const kwLower = kw.toLowerCase();
    const mentionsKw = lowerText.includes(kwLower);

    const obligationPoint = mentionsKw
      ? `Obligations Principales : Le document (${detectedRef}) mentionne explicitement les exigences relatives à « ${kw} » sous l'autorité de ${authorityHint}. Vérifier les seuils, délais d'application et pièces justificatives exigées.`
      : `Obligations Principales : Analyse croisée du document (${detectedRef}) émanant de ${authorityHint} au regard du volet « ${kw} » (${kbHint}) afin d'évaluer d'éventuelles mises à jour des procédures ou diligences d'assurance.`;

    const riskPoint =
      /lab|lcb|ctaf|gel|sanction|soup[çc]on|pep|b[eé]n[eé]ficiaire|diligence/i.test(kwLower)
        ? `Risques & Impacts : Risque réglementaire et de sanction administrative/pécuniaire en cas de défaut d'actualisation du dispositif LCB-FT sur le volet « ${kw} » pour les contrats Vie et Non-Vie.`
        : `Risques & Impacts : Écart de conformité réglementaire et risque d'audit lors des contrôles périodiques de l'autorité de tutelle sur le périmètre « ${kw} ».`;

    const actionPoint = `Action Prioritaire : Archiver le texte intégral dans le Registre de Veille Réglementaire & Gestion Documentaire, vérifier l'impact sur les fiches KYC RegTools et programmer un point de contrôle « ${kw} ».`;

    result[kw] = [obligationPoint, riskPoint, actionPoint];
  }
  return result;
}

export async function analyzeRegulationByKeywordsDetailed(
  input: AnalyzeRegulationByKeywordsInput
): Promise<DetailedKeywordAnalysisResult> {
  const parsed = AnalyzeRegulationByKeywordsInputSchema.parse(input);
  const { regulationText, keywords, customKnowledgeBase } = parsed;

  if (keywords.length === 0) {
    throw new Error('Veuillez sélectionner au moins un mot-clé pour lancer l\'analyse.');
  }

  const baseToUse =
    customKnowledgeBase && customKnowledgeBase.trim() !== ''
      ? customKnowledgeBase
      : LEGAL_KNOWLEDGE_BASE;

  const trimmedBase = baseToUse.length > 12000 ? baseToUse.substring(0, 12000) : baseToUse;

  const systemPrompt = `Tu es un assistant expert en conformité réglementaire des assurances tunisiennes et internationales (CGA, JORT, BCT, CTAF, LCB-FT).
Réponds uniquement en français. Utilise la BASE DE CONNAISSANCE suivante comme référence lorsque c'est pertinent :

${trimmedBase}`;

  const batchPrompt = buildBatchPrompt(regulationText, keywords);

  // 1. Tentative en 1 seul appel structuré via Groq (évite le rate-limit 429)
  const groqBatch = await callGroqBatch(batchPrompt, systemPrompt);
  if (groqBatch) {
    const parsedMap = parseJsonRecord(groqBatch.content);
    if (parsedMap) {
      // S'assurer que tous les mots-clés demandés ont une entrée
      const normalizedOut: AnalyzeRegulationByKeywordsOutput = {};
      for (const kw of keywords) {
        const directMatch =
          parsedMap[kw] ||
          Object.entries(parsedMap).find(([k]) => k.toLowerCase() === kw.toLowerCase())?.[1];
        if (directMatch && directMatch.length > 0) {
          normalizedOut[kw] = directMatch;
        }
      }
      if (Object.keys(normalizedOut).length > 0) {
        return {
          analysis: AnalyzeRegulationByKeywordsOutputSchema.parse(normalizedOut),
          providerUsed: groqBatch.modelUsed,
        };
      }
    }

    // Si le JSON n'a pas respecté le schéma mais que le texte est riche sur 1 seul mot-clé
    if (keywords.length === 1) {
      const pts = extractThreeBulletPoints(groqBatch.content);
      if (pts.length > 0) {
        return {
          analysis: { [keywords[0]]: pts },
          providerUsed: groqBatch.modelUsed,
        };
      }
    }
  }

  // 2. Fallback via Google Gemini si configuré
  const geminiBatch = await callGeminiFallback(batchPrompt, systemPrompt);
  if (geminiBatch) {
    const parsedMap = parseJsonRecord(geminiBatch.content);
    if (parsedMap) {
      const normalizedOut: AnalyzeRegulationByKeywordsOutput = {};
      for (const kw of keywords) {
        const directMatch =
          parsedMap[kw] ||
          Object.entries(parsedMap).find(([k]) => k.toLowerCase() === kw.toLowerCase())?.[1];
        if (directMatch && directMatch.length > 0) {
          normalizedOut[kw] = directMatch;
        }
      }
      if (Object.keys(normalizedOut).length > 0) {
        return {
          analysis: AnalyzeRegulationByKeywordsOutputSchema.parse(normalizedOut),
          providerUsed: geminiBatch.modelUsed,
        };
      }
    }
  }

  // 3. Repli séquentiel unitaire sur les 3 premiers mots-clés si batch refusé
  if (keywords.length > 1) {
    const sequentialOut: AnalyzeRegulationByKeywordsOutput = {};
    for (const kw of keywords.slice(0, 4)) {
      const singleRes = await callGroqBatch(buildSingleKeywordPrompt(regulationText, kw), systemPrompt);
      if (singleRes) {
        const pts = extractThreeBulletPoints(singleRes.content);
        if (pts.length > 0) {
          sequentialOut[kw] = pts;
        }
      }
    }
    if (Object.keys(sequentialOut).length > 0) {
      return {
        analysis: AnalyzeRegulationByKeywordsOutputSchema.parse(sequentialOut),
        providerUsed: 'Groq (Analyse séquentielle)',
      };
    }
  }

  // 4. Moteur autonome réglementaire de secours (évite tout écran blanc ou échec silencieux)
  const autonomous = buildAutonomousComplianceAnalysis(regulationText, keywords, trimmedBase);
  return {
    analysis: AnalyzeRegulationByKeywordsOutputSchema.parse(autonomous),
    providerUsed: 'Moteur Autonome Conformité (hors ligne / secours)',
  };
}

export async function analyzeRegulationByKeywords(
  input: AnalyzeRegulationByKeywordsInput
): Promise<AnalyzeRegulationByKeywordsOutput> {
  const { analysis } = await analyzeRegulationByKeywordsDetailed(input);
  return analysis;
}

async function safeText(res: any): Promise<string> {
  try {
    return await res.text();
  } catch {
    return '';
  }
}
