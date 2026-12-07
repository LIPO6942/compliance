import * as XLSX from "xlsx";
import type { AnnualArchiveRecord, AnnualComplianceSummary } from "./regtoolsAnnual";

function escapeHtml(val: unknown): string {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function fmtNum(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return val.toLocaleString("fr-FR");
}

function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  return `${val.toFixed(2)}%`;
}

/**
 * Exporte le Bilan Annuel Conformité KYC en classeur Excel multi-onglets (.xlsx).
 */
export function exportAnnualComplianceExcel(
  summary: AnnualComplianceSummary,
  archive?: AnnualArchiveRecord | null
): void {
  const wb = XLSX.utils.book_new();
  const statusLabel = archive
    ? `CLOTURÉE ET FIGÉE LE ${new Date(archive.closedAt).toLocaleDateString("fr-FR")} par ${archive.closedByName || archive.closedByEmail}`
    : "EN COURS (CALCUL TEMPS RÉEL)";

  // 1. Onglet Synthèse Annuelle
  const summaryRows: any[][] = [
    [`MAE ASSURANCE — BILAN ANNUEL DE CONFORMITÉ KYC / REGTOOLS — EXERCICE ${summary.year}`],
    [`Statut : ${statusLabel}`],
    [`Généré le : ${new Date().toLocaleDateString("fr-FR")} à ${new Date().toLocaleTimeString("fr-FR")}`],
    [`Couverture : ${summary.monthsCoverageLabel} (${summary.firstMonthLabel} → ${summary.lastMonthLabel})`],
    [],
    ["INDICATEURS ANNUELS CONSOLIDÉS", "VALEUR", "MÉTHODE / DÉTAIL"],
    [
      "Taux de Conformité KYC Annuel (Combiné - Moyenne Pondérée)",
      `${summary.weightedCombinedPctExisting}%`,
      "Σ Conformes / Σ Adhérents vérifiés sur l'année",
    ],
    [
      "Taux d'Absence Annuel (Combiné - Moyenne Pondérée)",
      `${summary.weightedCombinedPctMissing}%`,
      "Σ Écarts / Σ Adhérents vérifiés sur l'année",
    ],
    [
      "Moyenne Simple (Arithmétique des taux mensuels Combinés)",
      `${summary.simpleCombinedPctExisting}%`,
      `Moyenne non pondérée sur ${summary.monthsCount} mois`,
    ],
    [
      "Évolution Début → Fin d'année",
      summary.deltaFirstToLastPts !== null
        ? `${summary.deltaFirstToLastPts > 0 ? "+" : ""}${summary.deltaFirstToLastPts} pts`
        : "—",
      `${summary.firstMonthLabel} → ${summary.lastMonthLabel}`,
    ],
    [
      "Moyenne Mensuelle Portefeuille Évalué (Adhérents/mois)",
      summary.avgMonthlyAdherents,
      `Cumul annuel vérifié : ${fmtNum(summary.cumulativeAdherents)} adhérents`,
    ],
    [
      "Moyenne Mensuelle Fiches Conformes",
      summary.avgMonthlyExisting,
      `Cumul annuel conformes : ${fmtNum(summary.cumulativeExisting)}`,
    ],
    [
      "Moyenne Mensuelle Écarts / Fiches Manquantes",
      summary.avgMonthlyMissing,
      `Cumul annuel écarts : ${fmtNum(summary.cumulativeMissing)}`,
    ],
    [],
    ["DÉCOMPOSITION PAR PORTEFEUILLE", "MOIS ENREGISTRÉS", "TAUX PRÉSENCE PONDÉRÉ", "TAUX ABSENCE PONDÉRÉ", "MOY. MENSUELLE ÉCARTS"],
    [
      "Non-Vie (NS)",
      summary.nsMonthsCount,
      summary.weightedNsPctExisting !== null ? `${summary.weightedNsPctExisting}%` : "—",
      summary.weightedNsPctMissing !== null ? `${summary.weightedNsPctMissing}%` : "—",
      summary.nsMonthsCount > 0 ? summary.nsAvgMonthlyMissing : "—",
    ],
    [
      "Assurance VIE",
      summary.vieMonthsCount,
      summary.weightedViePctExisting !== null ? `${summary.weightedViePctExisting}%` : "—",
      summary.weightedViePctMissing !== null ? `${summary.weightedViePctMissing}%` : "—",
      summary.vieMonthsCount > 0 ? summary.vieAvgMonthlyMissing : "—",
    ],
    [],
    ["POINTS REMARQUABLES", "MOIS", "TAUX CONFORMITÉ", "ÉCARTS DU MOIS"],
    [
      "Meilleur mois de l'exercice",
      summary.bestMonth?.monthLabel || "—",
      summary.bestMonth ? `${summary.bestMonth.pctExisting}%` : "—",
      summary.bestMonth ? summary.bestMonth.missing : "—",
    ],
    [
      "Mois le plus critique",
      summary.worstMonth?.monthLabel || "—",
      summary.worstMonth ? `${summary.worstMonth.pctExisting}%` : "—",
      summary.worstMonth ? summary.worstMonth.missing : "—",
    ],
  ];

  if (archive?.detailsPurgedAt) {
    summaryRows.push(
      [],
      [
        "Rétention INPDP",
        `Détails nominatifs purgés le ${new Date(archive.detailsPurgedAt).toLocaleDateString("fr-FR")}`,
        `Statistiques anonymisées conservées à 100% (${archive.purgedChunksCount ?? 0} lot(s) purgés)`,
      ]
    );
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary["!cols"] = [{ wch: 48 }, { wch: 24 }, { wch: 42 }, { wch: 22 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, "Synthese_Annuelle");

  // 2. Onglet Détail des 12 Mois
  const monthlyHeader = [
    "Mois",
    "Clé",
    "Contrats NS",
    "Adhérents NS",
    "Conformes NS",
    "Écarts NS",
    "Taux NS (%)",
    "Contrats VIE",
    "Adhérents VIE",
    "Conformes VIE",
    "Écarts VIE",
    "Taux VIE (%)",
    "Total Combiné",
    "Conformes Combiné",
    "Écarts Combiné",
    "Présence Combiné (%)",
    "Absence Combiné (%)",
    "Détails Nominatifs",
  ];
  const monthlyBody = summary.months.map((m) => [
    m.monthLabel,
    m.baseMonthKey,
    m.hasNs ? m.nsContracts : "",
    m.hasNs ? m.nsTotal : "",
    m.hasNs ? m.nsExisting : "",
    m.hasNs ? m.nsMissing : "",
    m.nsPctExisting ?? "",
    m.hasVie ? m.vieContracts : "",
    m.hasVie ? m.vieTotal : "",
    m.hasVie ? m.vieExisting : "",
    m.hasVie ? m.vieMissing : "",
    m.viePctExisting ?? "",
    m.combinedTotal,
    m.combinedExisting,
    m.combinedMissing,
    m.combinedPctExisting,
    m.combinedPctMissing,
    m.detailsPurged ? "Purgés (INPDP)" : "Conservés",
  ]);
  const monthlyFooter = [
    `MOYENNE / PONDÉRÉ ${summary.year}`,
    `${summary.monthsCount} mois`,
    summary.monthsCount > 0 ? Math.round(summary.months.reduce((s, m) => s + m.nsContracts, 0) / Math.max(1, summary.nsMonthsCount)) : 0,
    summary.nsMonthsCount > 0 ? Math.round(summary.nsCumulativeAdherents / summary.nsMonthsCount) : 0,
    summary.nsMonthsCount > 0 ? Math.round(summary.nsCumulativeExisting / summary.nsMonthsCount) : 0,
    summary.nsAvgMonthlyMissing,
    summary.weightedNsPctExisting ?? "",
    summary.monthsCount > 0 ? Math.round(summary.months.reduce((s, m) => s + m.vieContracts, 0) / Math.max(1, summary.vieMonthsCount)) : 0,
    summary.vieMonthsCount > 0 ? Math.round(summary.vieCumulativeAdherents / summary.vieMonthsCount) : 0,
    summary.vieMonthsCount > 0 ? Math.round(summary.vieCumulativeExisting / summary.vieMonthsCount) : 0,
    summary.vieAvgMonthlyMissing,
    summary.weightedViePctExisting ?? "",
    summary.avgMonthlyAdherents,
    summary.avgMonthlyExisting,
    summary.avgMonthlyMissing,
    summary.weightedCombinedPctExisting,
    summary.weightedCombinedPctMissing,
    summary.allDetailsPurged ? "Purgés" : "Actifs",
  ];
  const wsMonthly = XLSX.utils.aoa_to_sheet([
    [`SUIVI MENSUEL DES RAPPROCHEMENTS REGTOOLS — EXERCICE ${summary.year}`],
    [],
    monthlyHeader,
    ...monthlyBody,
    [],
    monthlyFooter,
  ]);
  wsMonthly["!cols"] = [
    { wch: 18 }, { wch: 10 },
    { wch: 12 }, { wch: 13 }, { wch: 13 }, { wch: 11 }, { wch: 12 },
    { wch: 12 }, { wch: 13 }, { wch: 13 }, { wch: 11 }, { wch: 12 },
    { wch: 14 }, { wch: 16 }, { wch: 14 }, { wch: 18 }, { wch: 18 }, { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, wsMonthly, "Suivi_Mensuel");

  // 3. Onglet Agences Consolidées sur l'Année
  const agencyHeader = [
    "Code Agence",
    "Libellé Agence / Gestionnaire",
    "Type",
    "Délégation",
    "Mois Actifs",
    "Moy. Mensuelle Adhérents",
    "Moy. Mensuelle Conformes",
    "Moy. Mensuelle Écarts",
    "Cumul Vérifié",
    "Cumul Écarts",
    "Taux Présence Pondéré (%)",
    "Taux Absence Pondéré (%)",
    "Moy. Simple Absence (%)",
    "Évolution Début->Fin (pts)",
  ];
  const agencyBody = summary.agencies.map((a) => [
    a.agence,
    a.nom,
    a.type,
    a.delegation,
    a.monthsPresent,
    a.avgMonthlyTotal,
    a.avgMonthlyExisting,
    a.avgMonthlyMissing,
    a.cumulativeTotal,
    a.cumulativeMissing,
    a.weightedPctExisting,
    a.weightedPctMissing,
    a.simpleAvgPctMissing,
    a.trendDeltaPts !== null ? a.trendDeltaPts : "",
  ]);
  const wsAgencies = XLSX.utils.aoa_to_sheet([
    [`CLASSEMENT ANNUEL CONSOLIDÉ DES AGENCES — EXERCICE ${summary.year}`],
    [],
    agencyHeader,
    ...agencyBody,
  ]);
  wsAgencies["!cols"] = [
    { wch: 14 }, { wch: 32 }, { wch: 14 }, { wch: 16 }, { wch: 12 },
    { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 14 }, { wch: 14 },
    { wch: 20 }, { wch: 20 }, { wch: 20 }, { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAgencies, "Bilan_Agences");

  // 4. Onglet Délégations
  const delHeader = [
    "Délégation Régionale",
    "Nb Agences",
    "Cumul Vérifié",
    "Cumul Conformes",
    "Cumul Écarts",
    "Moy. Mensuelle Écarts",
    "Taux Présence Pondéré (%)",
    "Taux Absence Pondéré (%)",
  ];
  const delBody = summary.delegations.map((d) => [
    d.name,
    d.agencyCount,
    d.cumulativeTotal,
    d.cumulativeExisting,
    d.cumulativeMissing,
    d.avgMonthlyMissing,
    d.weightedPctExisting,
    d.weightedPctMissing,
  ]);
  const wsDel = XLSX.utils.aoa_to_sheet([
    [`SYNTHÈSE ANNUELLE PAR DÉLÉGATION RÉGIONALE — EXERCICE ${summary.year}`],
    [],
    delHeader,
    ...delBody,
  ]);
  wsDel["!cols"] = [
    { wch: 24 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 22 }, { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDel, "Delegations");

  const suffix = archive ? "_CLOTURE" : "";
  XLSX.writeFile(wb, `MAE_Rapport_Annuel_Conformite_KYC_${summary.year}${suffix}.xlsx`);
}

/**
 * Génère et lance l'impression PDF Comité de Direction du Rapport Annuel Conformité KYC.
 */
export function printAnnualCompliancePdfReport(
  summary: AnnualComplianceSummary,
  archive?: AnnualArchiveRecord | null
): void {
  const generatedStr = new Date().toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const topRiskAgencies = [...summary.agencies]
    .filter((a) => a.avgMonthlyTotal >= 10)
    .sort((a, b) => b.weightedPctMissing - a.weightedPctMissing)
    .slice(0, 15);

  const topCompliantAgencies = [...summary.agencies]
    .filter((a) => a.avgMonthlyTotal >= 10)
    .sort((a, b) => b.weightedPctExisting - a.weightedPctExisting || b.avgMonthlyTotal - a.avgMonthlyTotal)
    .slice(0, 10);

  const closureBadge = archive
    ? `<span class="badge badge-closed">ARCHIVE OFFICIELLE CLÔTURÉE LE ${escapeHtml(new Date(archive.closedAt).toLocaleDateString("fr-FR"))}</span>`
    : `<span class="badge badge-open">EXERCICE EN COURS (${escapeHtml(summary.monthsCoverageLabel)})</span>`;

  const inpdpNote = archive?.detailsPurgedAt
    ? `<div class="note-inpdp"><strong>Traçabilité INPDP :</strong> Les lignes nominatives mensuelles ${summary.year} ont été purgées le ${escapeHtml(new Date(archive.detailsPurgedAt).toLocaleDateString("fr-FR"))}. Seuls les agrégats statistiques anonymisés sont conservés.</div>`
    : "";

  const htmlContent = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <title>Rapport Annuel Conformité KYC ${summary.year} — MAE Assurance</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body {
      font-family: 'Segoe UI', Roboto, Arial, sans-serif;
      color: #0f172a;
      margin: 0;
      padding: 0;
      font-size: 11px;
      line-height: 1.4;
      background: #ffffff;
    }
    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 3px solid #1e3a8a;
      padding-bottom: 10px;
      margin-bottom: 14px;
    }
    .header h1 {
      margin: 0;
      font-size: 19px;
      color: #0f172a;
      letter-spacing: -0.02em;
    }
    .header .sub {
      margin-top: 3px;
      color: #475569;
      font-size: 11px;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.04em;
    }
    .badge-closed { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
    .badge-open { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(5, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }
    .kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 8px;
      padding: 10px;
      background: #f8fafc;
    }
    .kpi-card .label {
      font-size: 9px;
      text-transform: uppercase;
      font-weight: 700;
      color: #64748b;
      letter-spacing: 0.04em;
    }
    .kpi-card .val {
      font-size: 20px;
      font-weight: 800;
      margin-top: 3px;
      color: #0f172a;
    }
    .kpi-card .hint {
      font-size: 9.5px;
      color: #475569;
      margin-top: 2px;
    }
    .emerald { color: #059669 !important; }
    .rose { color: #e11d48 !important; }
    .blue { color: #2563eb !important; }
    .purple { color: #7c3aed !important; }
    h2 {
      font-size: 13px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: #1e3a8a;
      border-left: 4px solid #1e3a8a;
      padding-left: 8px;
      margin: 14px 0 8px 0;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 12px;
      font-size: 10px;
    }
    th, td {
      border: 1px solid #cbd5e1;
      padding: 5px 7px;
      text-align: left;
    }
    th {
      background: #e2e8f0;
      font-weight: 700;
      color: #1e293b;
      text-transform: uppercase;
      font-size: 9px;
    }
    td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
    tr.total-row td {
      background: #eff6ff;
      font-weight: 800;
      border-top: 2px solid #1e3a8a;
    }
    .two-cols {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      page-break-inside: avoid;
    }
    .note-inpdp {
      background: #f0fdf4;
      border: 1px solid #86efac;
      color: #166534;
      padding: 7px 10px;
      border-radius: 6px;
      font-size: 10px;
      margin-bottom: 12px;
    }
    .footer {
      margin-top: 14px;
      border-top: 1px solid #cbd5e1;
      padding-top: 8px;
      display: flex;
      justify-content: space-between;
      font-size: 9.5px;
      color: #64748b;
    }
    .page-break { page-break-before: always; }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1>MAE ASSURANCE — RAPPORT ANNUEL DE CONFORMITÉ KYC (${summary.year})</h1>
      <div class="sub">
        Rapprochement Multi-Portefeuilles (Non-Vie &amp; Vie) ↔ Base RegTools • Périmètre : ${escapeHtml(summary.firstMonthLabel)} → ${escapeHtml(summary.lastMonthLabel)} (${escapeHtml(summary.monthsCoverageLabel)})
      </div>
    </div>
    <div style="text-align: right;">
      ${closureBadge}
      <div class="sub" style="margin-top:4px;">Édité le ${escapeHtml(generatedStr)}</div>
    </div>
  </div>

  ${inpdpNote}

  <div class="kpi-grid">
    <div class="kpi-card">
      <div class="label">Taux Annuel Combiné (Pondéré)</div>
      <div class="val emerald">${fmtPct(summary.weightedCombinedPctExisting)}</div>
      <div class="hint">Moy. simple : ${fmtPct(summary.simpleCombinedPctExisting)}</div>
    </div>
    <div class="kpi-card">
      <div class="label">Moyenne Non-Vie (NS)</div>
      <div class="val blue">${summary.weightedNsPctExisting !== null ? fmtPct(summary.weightedNsPctExisting) : "—"}</div>
      <div class="hint">${summary.nsMonthsCount} mois • ${fmtNum(summary.nsAvgMonthlyMissing)} écarts/mois</div>
    </div>
    <div class="kpi-card">
      <div class="label">Moyenne Assurance VIE</div>
      <div class="val purple">${summary.weightedViePctExisting !== null ? fmtPct(summary.weightedViePctExisting) : "—"}</div>
      <div class="hint">${summary.vieMonthsCount} mois • ${fmtNum(summary.vieAvgMonthlyMissing)} écarts/mois</div>
    </div>
    <div class="kpi-card">
      <div class="label">Moy. Mensuelle Écarts</div>
      <div class="val rose">${fmtNum(summary.avgMonthlyMissing)}</div>
      <div class="hint">Taux d'absence moyen : ${fmtPct(summary.weightedCombinedPctMissing)}</div>
    </div>
    <div class="kpi-card">
      <div class="label">Évolution Annuelle</div>
      <div class="val">${summary.deltaFirstToLastPts !== null ? `${summary.deltaFirstToLastPts > 0 ? "+" : ""}${summary.deltaFirstToLastPts} pts` : "—"}</div>
      <div class="hint">Vol. moy/mois : ${fmtNum(summary.avgMonthlyAdherents)} adhérents</div>
    </div>
  </div>

  <h2>1. Évolution Mensuelle et Moyenne Pondérée ${summary.year}</h2>
  <table>
    <thead>
      <tr>
        <th>Période</th>
        <th class="num">Vol. NS</th>
        <th class="num">Écarts NS</th>
        <th class="num">Taux NS</th>
        <th class="num">Vol. VIE</th>
        <th class="num">Écarts VIE</th>
        <th class="num">Taux VIE</th>
        <th class="num">Total Combiné</th>
        <th class="num">Conformes Combiné</th>
        <th class="num">Écarts Combiné</th>
        <th class="num">Conformité %</th>
      </tr>
    </thead>
    <tbody>
      ${summary.months
        .map(
          (m) => `
        <tr>
          <td><strong>${escapeHtml(m.monthLabel)}</strong></td>
          <td class="num">${m.hasNs ? fmtNum(m.nsTotal) : "—"}</td>
          <td class="num">${m.hasNs ? fmtNum(m.nsMissing) : "—"}</td>
          <td class="num">${m.nsPctExisting !== null ? fmtPct(m.nsPctExisting) : "—"}</td>
          <td class="num">${m.hasVie ? fmtNum(m.vieTotal) : "—"}</td>
          <td class="num">${m.hasVie ? fmtNum(m.vieMissing) : "—"}</td>
          <td class="num">${m.viePctExisting !== null ? fmtPct(m.viePctExisting) : "—"}</td>
          <td class="num">${fmtNum(m.combinedTotal)}</td>
          <td class="num">${fmtNum(m.combinedExisting)}</td>
          <td class="num rose">${fmtNum(m.combinedMissing)}</td>
          <td class="num emerald"><strong>${fmtPct(m.combinedPctExisting)}</strong></td>
        </tr>`
        )
        .join("")}
      <tr class="total-row">
        <td>MOYENNE / PONDÉRÉ ${summary.year}</td>
        <td class="num">${summary.nsMonthsCount > 0 ? fmtNum(Math.round(summary.nsCumulativeAdherents / summary.nsMonthsCount)) : "—"}</td>
        <td class="num">${summary.nsMonthsCount > 0 ? fmtNum(summary.nsAvgMonthlyMissing) : "—"}</td>
        <td class="num">${summary.weightedNsPctExisting !== null ? fmtPct(summary.weightedNsPctExisting) : "—"}</td>
        <td class="num">${summary.vieMonthsCount > 0 ? fmtNum(Math.round(summary.vieCumulativeAdherents / summary.vieMonthsCount)) : "—"}</td>
        <td class="num">${summary.vieMonthsCount > 0 ? fmtNum(summary.vieAvgMonthlyMissing) : "—"}</td>
        <td class="num">${summary.weightedViePctExisting !== null ? fmtPct(summary.weightedViePctExisting) : "—"}</td>
        <td class="num">${fmtNum(summary.avgMonthlyAdherents)} / mois</td>
        <td class="num">${fmtNum(summary.avgMonthlyExisting)} / mois</td>
        <td class="num">${fmtNum(summary.avgMonthlyMissing)} / mois</td>
        <td class="num">${fmtPct(summary.weightedCombinedPctExisting)}</td>
      </tr>
    </tbody>
  </table>

  <div class="two-cols">
    <div>
      <h2>2. Synthèse par Délégation Régionale</h2>
      <table>
        <thead>
          <tr>
            <th>Délégation</th>
            <th class="num">Agences</th>
            <th class="num">Écarts/mois</th>
            <th class="num">Conformité %</th>
            <th class="num">Absence %</th>
          </tr>
        </thead>
        <tbody>
          ${summary.delegations
            .map(
              (d) => `
            <tr>
              <td><strong>${escapeHtml(d.name)}</strong></td>
              <td class="num">${d.agencyCount}</td>
              <td class="num">${fmtNum(d.avgMonthlyMissing)}</td>
              <td class="num emerald">${fmtPct(d.weightedPctExisting)}</td>
              <td class="num rose">${fmtPct(d.weightedPctMissing)}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
    <div>
      <h2>3. Points Saillants &amp; Gouvernance Comité</h2>
      <table>
        <tbody>
          <tr><th>Meilleur mois</th><td>${escapeHtml(summary.bestMonth?.monthLabel || "—")} (${summary.bestMonth ? fmtPct(summary.bestMonth.pctExisting) : "—"})</td></tr>
          <tr><th>Mois le plus tendu</th><td>${escapeHtml(summary.worstMonth?.monthLabel || "—")} (${summary.worstMonth ? fmtPct(summary.worstMonth.pctExisting) : "—"})</td></tr>
          <tr><th>Agences suivies sur ${summary.year}</th><td>${summary.agencies.length} entités / codes gestionnaires</td></tr>
          ${
            summary.regtoolsSummary
              ? `<tr><th>Base RegTools (${escapeHtml(summary.regtoolsSummary.latestMonthLabel)})</th><td>${fmtNum(summary.regtoolsSummary.totalForms)} fiches • ${fmtNum(summary.regtoolsSummary.pepCount)} PEP • ${fmtNum(summary.regtoolsSummary.sanctionedCount)} sous sanctions • Score risque moy. ${summary.regtoolsSummary.avgRiskScore ?? "—"}/100</td></tr>`
              : ""
          }
          ${
            archive
              ? `<tr><th>Validation / Clôture</th><td>Clôturée par ${escapeHtml(archive.closedByName || archive.closedByEmail)} le ${escapeHtml(new Date(archive.closedAt).toLocaleDateString("fr-FR"))}</td></tr>`
              : `<tr><th>Statut de clôture</th><td>Non clôturée — chiffres évolutifs jusqu'à validation de Décembre ${summary.year}</td></tr>`
          }
        </tbody>
      </table>
    </div>
  </div>

  <div class="page-break"></div>

  <div class="two-cols">
    <div>
      <h2>4. Top 15 Points de Vente Prioritaires (Taux d'Absence Pondéré ${summary.year})</h2>
      <table>
        <thead>
          <tr>
            <th>Code</th>
            <th>Agence / Gestionnaire</th>
            <th>Délégation</th>
            <th class="num">Mois</th>
            <th class="num">Écarts/mois</th>
            <th class="num">Absence %</th>
          </tr>
        </thead>
        <tbody>
          ${topRiskAgencies
            .map(
              (a) => `
            <tr>
              <td>${escapeHtml(a.agence)}</td>
              <td>${escapeHtml(a.nom)}</td>
              <td>${escapeHtml(a.delegation)}</td>
              <td class="num">${a.monthsPresent}</td>
              <td class="num">${fmtNum(a.avgMonthlyMissing)}</td>
              <td class="num rose"><strong>${fmtPct(a.weightedPctMissing)}</strong></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
    <div>
      <h2>5. Top 10 Meilleures Performances Réseau (${summary.year})</h2>
      <table>
        <thead>
          <tr>
            <th>Code</th>
            <th>Agence / Gestionnaire</th>
            <th>Délégation</th>
            <th class="num">Mois</th>
            <th class="num">Vol./mois</th>
            <th class="num">Conformité %</th>
          </tr>
        </thead>
        <tbody>
          ${topCompliantAgencies
            .map(
              (a) => `
            <tr>
              <td>${escapeHtml(a.agence)}</td>
              <td>${escapeHtml(a.nom)}</td>
              <td>${escapeHtml(a.delegation)}</td>
              <td class="num">${a.monthsPresent}</td>
              <td class="num">${fmtNum(a.avgMonthlyTotal)}</td>
              <td class="num emerald"><strong>${fmtPct(a.weightedPctExisting)}</strong></td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  </div>

  <div class="footer">
    <span>MAE ASSURANCE — DIRECTION CONFORMITÉ LCB-FT &amp; CONTRÔLE INTERNE</span>
    <span>Document Comité de Conformité • Exercice ${summary.year}</span>
  </div>
</body>
</html>`;

  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.right = "0";
    iframe.style.bottom = "0";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.visibility = "hidden";
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow?.document;
    if (!doc) {
      window.print();
      return;
    }

    doc.open();
    doc.write(htmlContent);
    doc.close();

    setTimeout(() => {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(iframe)) {
          document.body.removeChild(iframe);
        }
      }, 3000);
    }, 600);
  } catch (err) {
    console.error("Erreur impression bilan annuel :", err);
    window.print();
  }
}
