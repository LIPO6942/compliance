'use server';

import * as XLSX from 'xlsx';

export interface CnlctSanctionEntry {
  id: string;
  nom: string;
  prenom: string;
  fullName: string;
  dateLieuNaissance?: string;
  nationalite?: string;
  adresse?: string;
  decisionInscription?: string;
  justification?: string;
  derniereModification?: string;
  divers?: string;
  source: string;
}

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
 * cnlct.tn/fr/?page_id=1684 (version FR) et parse le fichier Excel officiel.
 */
export async function fetchLiveCnlctSanctionsAction(): Promise<CnlctSyncResult> {
  const pageUrl = 'https://www.cnlct.tn/fr/?page_id=1684';
  const pageUrlAr = 'https://www.cnlct.tn/?page_id=2559';
  const unXmlUrl = 'https://scsanctions.un.org/resources/xml/fr/consolidated.xml';

  try {
    const res = await fetch(pageUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      next: { revalidate: 3600 }, // Cache 1 heure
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

    // Détecter la date publiée dans l'URL ou dans la page
    const dateMatch = fullListUrl.match(/(\d{1,2})[_\-]+(\d{1,2})[_\-]+(\d{4})/);
    const publishedDate = dateMatch ? `${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}` : 'Novembre 2026';

    // Télécharger le fichier Excel
    const excelRes = await fetch(fullListUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      },
    });

    if (!excelRes.ok) {
      throw new Error(`Impossible de télécharger le fichier Excel CNLCT (${excelRes.status})`);
    }

    const arrayBuffer = await excelRes.arrayBuffer();
    const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    const rawRows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    const entries: CnlctSanctionEntry[] = rawRows.map((row, index) => {
      // Trouver les clés correspondantes de manière insensible à la casse et aux espaces
      const getVal = (patterns: RegExp[]): string => {
        for (const [key, val] of Object.entries(row)) {
          if (patterns.some(p => p.test(key))) {
            return String(val ?? '').trim();
          }
        }
        return '';
      };

      const nom = getVal([/^nom$/i, /nom\s*famille/i, /nom/i]);
      const prenom = getVal([/^pr[eé]nom$/i, /pr[eé]nom/i]);
      const fullName = `${prenom} ${nom}`.trim() || nom || prenom || `Entité #${index + 1}`;
      const dateLieuNaissance = getVal([/date.*lieu.*naiss/i, /naissance/i]);
      const nationalite = getVal([/nationalit[eé]/i]);
      const adresse = getVal([/adresse/i]);
      const decisionInscription = getVal([/d[eé]cision.*date/i, /d[eé]cision/i, /inscription/i]);
      const justification = getVal([/justification/i, /motif/i]);
      const derniereModification = getVal([/derni[eè]re.*modif/i, /modification/i]);
      const divers = getVal([/divers/i, /remarque/i, /observation/i]);

      return {
        id: `cnlct-${index + 1}`,
        nom,
        prenom,
        fullName,
        dateLieuNaissance,
        nationalite,
        adresse,
        decisionInscription,
        justification,
        derniereModification,
        divers,
        source: 'CNLCT (Commission Nationale de Lutte Contre le Terrorisme)',
      };
    }).filter(e => Boolean(e.nom || e.prenom || e.fullName));

    return {
      success: true,
      entries,
      publishedDate,
      sourceUrl: fullListUrl,
      updateUrl: majUrl,
      arabicSourceUrl: pageUrlAr,
      unXmlUrl,
      totalEntries: entries.length,
      message: `Liste officielle CNLCT synchronisée avec succès (${entries.length} entités/personnes répertoriées au ${publishedDate}).`,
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
