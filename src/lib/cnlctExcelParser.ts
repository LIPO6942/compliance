import * as XLSX from 'xlsx';

export interface CnlctSanctionEntry {
  id: string;
  numeroOrdre?: string;
  nom: string;
  prenom: string;
  fullName: string;
  shortName?: string;
  dateLieuNaissance?: string;
  nationalite?: string;
  adresse?: string;
  decisionInscription?: string;
  justification?: string;
  derniereModification?: string;
  divers?: string;
  source: string;
}

/**
 * Parse une feuille Excel CNLCT officielle (FR ou AR) en détectant dynamiquement la ligne d'en-têtes
 * (par ex. la ligne 2 contenant Prenom | Nom | Date et Lieu de naissance | Adresse | Nationalité...)
 * afin d'éviter de lire le titre d'en-tête global (ligne 1) comme noms de colonnes.
 */
export function parseCnlctWorkbookEntries(
  workbook: XLSX.WorkBook,
  sourceLabel: string
): CnlctSanctionEntry[] {
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) return [];
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];

  // Lire toutes les lignes sous forme de tableaux bruts pour localiser la vraie ligne d'en-têtes
  const matrix: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
  if (!matrix || matrix.length === 0) return [];

  const headerMatchers = [
    /^pr[eé]nom$/i,
    /^nom$/i,
    /date.*naissance/i,
    /adresse/i,
    /nationalit[eé]/i,
    /justification/i,
    /d[eé]cision/i,
    /الإسم/,
    /اللقب/,
    /الجنسية/,
  ];

  let headerRowIdx = 0;
  let bestMatchScore = -1;
  for (let r = 0; r < Math.min(15, matrix.length); r++) {
    const rowCells = matrix[r] || [];
    let score = 0;
    for (const cell of rowCells) {
      const txt = String(cell ?? '').trim();
      if (txt && headerMatchers.some((rx) => rx.test(txt))) {
        score++;
      }
    }
    if (score > bestMatchScore && score >= 2) {
      bestMatchScore = score;
      headerRowIdx = r;
    }
  }

  const headerCells = (matrix[headerRowIdx] || []).map((c, colIdx) => {
    const clean = String(c ?? '').replace(/\s+/g, ' ').trim();
    return clean || `COL_${colIdx}`;
  });

  // Reconstruire les lignes à partir de `headerRowIdx + 1`
  const entries: CnlctSanctionEntry[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const cells = matrix[r] || [];
    const rowObj: Record<string, string> = {};
    let hasAnyValue = false;
    for (let c = 0; c < headerCells.length; c++) {
      const val = String(cells[c] ?? '').trim();
      if (val) hasAnyValue = true;
      rowObj[headerCells[c]] = val;
    }
    if (!hasAnyValue) continue;

    const getVal = (patterns: RegExp[]): string => {
      for (const [k, v] of Object.entries(rowObj)) {
        if (patterns.some((p) => p.test(k)) && v) {
          return v;
        }
      }
      return '';
    };

    const rawSeq = String(cells[0] ?? '').trim();
    const nom = getVal([/^nom$/i, /nom\s*famille/i, /^اللقب$/]);
    const prenom = getVal([/^pr[eé]nom$/i, /^الإسم/, /pr[eé]nom/i]);
    const dateLieuNaissance = getVal([/date.*lieu.*naiss/i, /naissance/i, /تاريخ.*الولادة/]);
    const nationalite = getVal([/nationalit[eé]/i, /الجنسية/]);
    const adresse = getVal([/adresse/i, /العنوان/]);
    const decisionInscription = getVal([/d[eé]cision.*date/i, /d[eé]cision/i, /inscription/i]);
    const justification = getVal([/justification/i, /motif/i]);
    const derniereModification = getVal([/derni[eè]re.*modif/i, /modification/i, /آخر تعديل/]);
    const divers = getVal([/divers/i, /remarque/i, /observation/i]);

    const combinedFull = `${prenom} ${nom}`.replace(/\s+/g, ' ').trim();
    // Si c'est une ligne d'en-tête de section sans aucun nom/décision/naissance, on l'ignore
    if (!combinedFull && !dateLieuNaissance && !justification && !decisionInscription) {
      continue;
    }

    // Construire aussi une forme courte "PremierPrénom Nom" pour matcher les fiches clients sans patronyme paternel complet
    let shortName = '';
    if (prenom && nom) {
      const firstToken = prenom.split(/\s+/)[0]?.trim() || '';
      if (firstToken && firstToken.toLowerCase() !== nom.toLowerCase()) {
        shortName = `${firstToken} ${nom}`.trim();
      }
    }

    entries.push({
      id: rawSeq && /^\d+$/.test(rawSeq) ? `CNLCT #${rawSeq}` : `cnlct-${entries.length + 1}`,
      numeroOrdre: rawSeq && /^\d+$/.test(rawSeq) ? rawSeq : undefined,
      nom,
      prenom,
      fullName: combinedFull || divers.slice(0, 80) || justification.slice(0, 80) || `Ligne #${r + 1}`,
      shortName: shortName && shortName.toLowerCase() !== combinedFull.toLowerCase() ? shortName : undefined,
      dateLieuNaissance,
      nationalite,
      adresse,
      decisionInscription,
      justification,
      derniereModification,
      divers,
      source: sourceLabel,
    });
  }

  return entries;
}
