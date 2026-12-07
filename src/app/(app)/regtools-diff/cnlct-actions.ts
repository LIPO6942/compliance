'use server';

import * as XLSX from 'xlsx';
import { parseCnlctWorkbookEntries, type CnlctSanctionEntry } from '@/lib/cnlctExcelParser';

export type { CnlctSanctionEntry };

export interface CnlctSyncResult {
  success: boolean;
  entries: CnlctSanctionEntry[];
  publishedDate?: string;
  sourceUrl?: string;
  updateUrl?: string;
  arabicSourceUrl?: string;
  unXmlUrl?: string;
  totalEntries: number;
  message?: string;
  error?: string;
}

/**
 * Récupère dynamiquement la dernière liste officielle du CNLCT depuis le portail officiel
 * cnlct.tn/fr/?page_id=1684 (version FR) et parse le fichier Excel officiel en détectant
 * automatiquement la ligne d'en-têtes (Nom, Prénom, Date naissance, Adresse, Divers/CIN...).
 */
export async function fetchLiveCnlctSanctionsAction(): Promise<CnlctSyncResult> {
  const pageUrl = 'https://www.cnlct.tn/fr/?page_id=1684';
  const pageUrlAr = 'https://www.cnlct.tn/?page_id=2559';
  const unXmlUrl = 'https://scsanctions.un.org/resources/xml/fr/consolidated.xml';

  try {
    const res = await fetch(pageUrl, {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });

    if (!res.ok) {
      throw new Error(`Le serveur CNLCT a répondu avec le statut HTTP ${res.status}`);
    }

    const html = await res.text();

    // Détecter tous les liens .xlsx
    const xlsxRegex = /href=["'](https?:\/\/[^"']+\.xlsx)["']/gi;
    const xlsxUrls: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = xlsxRegex.exec(html)) !== null) {
      xlsxUrls.push(match[1]);
    }

    if (xlsxUrls.length === 0) {
      throw new Error("Aucun lien de fichier Excel .xlsx n'a été trouvé sur la page officielle du CNLCT.");
    }

    // Prioriser la liste complète en français (ex: 05__11_2026fr-1.xlsx ou *fr*.xlsx sans MAJ)
    const fullListUrl = xlsxUrls.find(u => /fr/i.test(u) && !/maj/i.test(u)) || xlsxUrls[0];
    const majUrl = xlsxUrls.find(u => /maj/i.test(u));

    // Détecter la date publiée dans l'URL
    const dateMatch = fullListUrl.match(/(\d{1,2})[_\-]+(\d{1,2})[_\-]+(\d{4})/);
    const publishedDate = dateMatch ? `${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}` : 'Novembre 2026';

    // Télécharger le fichier Excel sans cache
    const excelRes = await fetch(fullListUrl, {
      cache: 'no-store',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
    });

    if (!excelRes.ok) {
      throw new Error(`Impossible de télécharger le fichier Excel CNLCT (${excelRes.status})`);
    }

    const arrayBuffer = await excelRes.arrayBuffer();
    const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: 'buffer' });
    const entries = parseCnlctWorkbookEntries(
      workbook,
      'CNLCT (Commission Nationale de Lutte Contre le Terrorisme)'
    );

    if (entries.length === 0) {
      throw new Error("Le fichier Excel CNLCT téléchargé ne contient aucune entité exploitable.");
    }

    return {
      success: true,
      entries,
      publishedDate,
      sourceUrl: fullListUrl,
      updateUrl: majUrl,
      arabicSourceUrl: pageUrlAr,
      unXmlUrl,
      totalEntries: entries.length,
      message: `Liste officielle CNLCT synchronisée avec succès (${entries.length} personnes/entités nommément identifiées au ${publishedDate}).`,
    };

  } catch (error: any) {
    console.error('Erreur lors du scraping/téléchargement CNLCT:', error);
    return {
      success: false,
      entries: [],
      sourceUrl: pageUrl,
      arabicSourceUrl: pageUrlAr,
      unXmlUrl,
      totalEntries: 0,
      error: error?.message || 'Erreur inconnue lors de la récupération de la liste CNLCT.',
    };
  }
}
