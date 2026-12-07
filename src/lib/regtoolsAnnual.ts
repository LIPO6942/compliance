import { AGENCY_GEOGRAPHY, getAgencyGeography } from "@/data/agencyGeography";

export const MONTH_NAMES_FR_FULL = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

export const MONTH_NAMES_FR_SHORT = [
  "Janv.",
  "Févr.",
  "Mars",
  "Avr.",
  "Mai",
  "Juin",
  "Juil.",
  "Août",
  "Sept.",
  "Oct.",
  "Nov.",
  "Déc.",
] as const;

export interface ParsedMonthKey {
  rawKey: string;
  baseKey: string; // e.g. "052026"
  portfolio: "NS" | "VIE" | "BOTH" | "";
  month: number; // 1..12, or 0 if invalid
  year: number; // e.g. 2026, or 0 if invalid
  sortScore: number; // year * 100 + month (e.g. 202612 < 202701)
  date: Date;
  monthLabel: string;
  shortLabel: string;
}

/**
 * Supprime le suffixe _NS ou _VIE d'une clé monthKey ("052026_NS" -> "052026").
 */
export function stripPortfolioSuffix(monthKey: string): string {
  return String(monthKey || "").trim().replace(/_(NS|VIE)$/i, "");
}

/**
 * Extrait l'année, le mois et un score numérique croissant (YYYYMM) depuis une clé MMAAAA[_NS|_VIE].
 * Garantit un tri chronologique exact lors du passage de Décembre 2026 ("122026") à Janvier 2027 ("012027").
 */
export function parseMonthKeyParts(monthKey: string): ParsedMonthKey {
  const rawKey = String(monthKey || "").trim();
  const baseKey = stripPortfolioSuffix(rawKey);
  const portfolioMatch = rawKey.match(/_(NS|VIE)$/i);
  const portfolio = portfolioMatch ? (portfolioMatch[1].toUpperCase() as "NS" | "VIE") : "";

  const m = baseKey.match(/^(\d{2})(\d{4})$/);
  if (!m) {
    return {
      rawKey,
      baseKey,
      portfolio,
      month: 0,
      year: 0,
      sortScore: 0,
      date: new Date(0),
      monthLabel: baseKey || "Inconnu",
      shortLabel: baseKey || "?",
    };
  }

  const month = parseInt(m[1], 10);
  const year = parseInt(m[2], 10);
  if (month < 1 || month > 12 || year < 2000) {
    return {
      rawKey,
      baseKey,
      portfolio,
      month: 0,
      year: 0,
      sortScore: 0,
      date: new Date(0),
      monthLabel: baseKey,
      shortLabel: baseKey,
    };
  }

  return {
    rawKey,
    baseKey,
    portfolio,
    month,
    year,
    sortScore: year * 100 + month,
    date: new Date(year, month - 1, 1),
    monthLabel: `${MONTH_NAMES_FR_FULL[month - 1]} ${year}`,
    shortLabel: MONTH_NAMES_FR_SHORT[month - 1],
  };
}

/**
 * Comparateur chronologique ascendant sur monthKey (ancien -> récent : 122026 avant 012027).
 */
export function compareMonthKeysAsc(aKey: string, bKey: string): number {
  const pa = parseMonthKeyParts(aKey);
  const pb = parseMonthKeyParts(bKey);
  if (pa.sortScore !== pb.sortScore) {
    return pa.sortScore - pb.sortScore;
  }
  return String(aKey || "").localeCompare(String(bKey || ""));
}

/**
 * Comparateur chronologique descendant sur monthKey (récent -> ancien : 012027 avant 122026).
 */
export function compareMonthKeysDesc(aKey: string, bKey: string): number {
  return compareMonthKeysAsc(bKey, aKey);
}

/**
 * Extrait l'année (ex: 2026) d'un rapport via monthKey en priorité, puis savedAt en secours.
 */
export function getReportYear(report: any): number {
  const parsed = parseMonthKeyParts(report?.monthKey || "");
  if (parsed.year >= 2000) return parsed.year;
  if (report?.savedAt) {
    const d = new Date(report.savedAt);
    if (!Number.isNaN(d.getTime())) return d.getFullYear();
  }
  return 0;
}

export interface AnnualMonthRow {
  month: number; // 1..12
  baseMonthKey: string; // e.g. "052026"
  monthLabel: string;
  shortLabel: string;
  savedAt: string;
  // NS
  hasNs: boolean;
  nsContracts: number;
  nsTotal: number;
  nsExisting: number;
  nsMissing: number;
  nsPctExisting: number | null;
  nsPctMissing: number | null;
  // VIE
  hasVie: boolean;
  vieContracts: number;
  vieTotal: number;
  vieExisting: number;
  vieMissing: number;
  viePctExisting: number | null;
  viePctMissing: number | null;
  // Combiné
  combinedContracts: number;
  combinedTotal: number;
  combinedExisting: number;
  combinedMissing: number;
  combinedPctExisting: number;
  combinedPctMissing: number;
  // Traçabilité / INPDP
  sourceKeys: string[];
  detailsPurged: boolean;
}

export interface AnnualAgencyRow {
  agence: string;
  nom: string;
  type: string;
  delegation: string;
  monthsPresent: number;
  cumulativeContracts: number;
  cumulativeTotal: number;
  cumulativeExisting: number;
  cumulativeMissing: number;
  avgMonthlyTotal: number;
  avgMonthlyExisting: number;
  avgMonthlyMissing: number;
  weightedPctExisting: number;
  weightedPctMissing: number;
  simpleAvgPctMissing: number;
  firstMonthPctExisting: number | null;
  lastMonthPctExisting: number | null;
  trendDeltaPts: number | null;
}

export interface AnnualDelegationRow {
  name: string;
  agencyCount: number;
  cumulativeTotal: number;
  cumulativeExisting: number;
  cumulativeMissing: number;
  avgMonthlyMissing: number;
  weightedPctExisting: number;
  weightedPctMissing: number;
}

export interface AnnualComplianceSummary {
  year: number;
  monthsCount: number;
  monthsPresentNumbers: number[];
  monthsCoverageLabel: string;
  firstMonthLabel: string;
  lastMonthLabel: string;
  months: AnnualMonthRow[];
  // Totaux & moyennes pondérées Combiné
  cumulativeContracts: number;
  cumulativeAdherents: number;
  cumulativeExisting: number;
  cumulativeMissing: number;
  avgMonthlyContracts: number;
  avgMonthlyAdherents: number;
  avgMonthlyExisting: number;
  avgMonthlyMissing: number;
  weightedCombinedPctExisting: number;
  weightedCombinedPctMissing: number;
  simpleCombinedPctExisting: number;
  // Non-Vie (NS)
  nsMonthsCount: number;
  nsCumulativeAdherents: number;
  nsCumulativeExisting: number;
  nsCumulativeMissing: number;
  nsAvgMonthlyMissing: number;
  weightedNsPctExisting: number | null;
  weightedNsPctMissing: number | null;
  simpleNsPctExisting: number | null;
  // Vie
  vieMonthsCount: number;
  vieCumulativeAdherents: number;
  vieCumulativeExisting: number;
  vieCumulativeMissing: number;
  vieAvgMonthlyMissing: number;
  weightedViePctExisting: number | null;
  weightedViePctMissing: number | null;
  simpleViePctExisting: number | null;
  // Évolution & extrêmes
  deltaFirstToLastPts: number | null;
  bestMonth: { monthLabel: string; pctExisting: number; missing: number } | null;
  worstMonth: { monthLabel: string; pctExisting: number; missing: number } | null;
  // Synthèse RegTools (dernière situation connue de l'année + moyenne du risque)
  regtoolsSummary: {
    latestMonthLabel: string;
    totalForms: number;
    treatedCount: number;
    pepCount: number;
    sanctionedCount: number;
    avgRiskScore: number | null;
  } | null;
  agencies: AnnualAgencyRow[];
  delegations: AnnualDelegationRow[];
  sourceMonthKeys: string[];
  allDetailsPurged: boolean;
  anyDetailsPurged: boolean;
  generatedAt: string;
}

export interface AnnualArchiveRecord {
  year: number;
  yearKey: string;
  status: "CLOSED";
  closedAt: string;
  closedByName: string;
  closedByEmail: string;
  notes?: string;
  detailsPurgedAt?: string;
  detailsPurgedBy?: string;
  purgedChunksCount?: number;
  summary: AnnualComplianceSummary;
}

function round2(n: number): number {
  return parseFloat(n.toFixed(2));
}

function safeDivPct(numerator: number, denominator: number): number {
  if (!denominator || denominator <= 0) return 0;
  return round2((numerator / denominator) * 100);
}

/**
 * Calcule le Bilan Annuel complet et les moyennes pondérées pour une année donnée
 * à partir des rapports mensuels `regtoolsHistory`.
 */
export function computeAnnualSummary(
  reports: any[],
  year: number,
  resolveAgencyInfo?: (code: any) => { code: string; name: string; type: string },
  geoResolver?: (code: string, name?: string) => { delegation?: string }
): AnnualComplianceSummary {
  const resolveGeo = geoResolver || ((code: string, name?: string) => {
    const info = AGENCY_GEOGRAPHY?.[code] || AGENCY_GEOGRAPHY?.[String(code).padStart(3, "0")];
    if (info?.delegation) return info;
    return getAgencyGeography(code, name);
  });

  const yearReports = (reports || []).filter((r) => getReportYear(r) === year);

  // Grouper les rapports par mois de base (MMAAAA)
  const byMonthKey = new Map<string, { ns?: any; vie?: any; monthNum: number }>();

  yearReports.forEach((r) => {
    const parsed = parseMonthKeyParts(r.monthKey || "");
    if (!parsed.baseKey || parsed.month < 1 || parsed.month > 12) return;
    if (!byMonthKey.has(parsed.baseKey)) {
      byMonthKey.set(parsed.baseKey, { monthNum: parsed.month });
    }
    const bucket = byMonthKey.get(parsed.baseKey)!;
    const type = String(r.reconciliationType || (String(r.monthKey).toUpperCase().includes("VIE") ? "VIE" : "NS")).toUpperCase();
    if (type === "VIE") {
      // Prendre le plus récemment sauvegardé en cas de doublon
      if (!bucket.vie || String(r.savedAt || "") > String(bucket.vie.savedAt || "")) {
        bucket.vie = r;
      }
    } else {
      if (!bucket.ns || String(r.savedAt || "") > String(bucket.ns.savedAt || "")) {
        bucket.ns = r;
      }
    }
  });

  const sortedMonthEntries = Array.from(byMonthKey.entries()).sort((a, b) =>
    compareMonthKeysAsc(a[0], b[0])
  );

  // Accumulateurs par agence sur l'année
  const agencyAccMap = new Map<
    string,
    {
      agence: string;
      nom: string;
      type: string;
      delegation: string;
      monthsSeen: Set<string>;
      cumulativeContracts: number;
      cumulativeTotal: number;
      cumulativeExisting: number;
      cumulativeMissing: number;
      monthlyPctMissingList: number[];
      firstMonthPctExisting: number | null;
      lastMonthPctExisting: number | null;
    }
  >();

  const months: AnnualMonthRow[] = [];
  const sourceMonthKeys: string[] = [];

  let riskScoreSum = 0;
  let riskScoreCount = 0;
  let latestRegtoolsSnapshot: AnnualComplianceSummary["regtoolsSummary"] = null;

  for (const [baseKey, bucket] of sortedMonthEntries) {
    const parsed = parseMonthKeyParts(baseKey);
    const ns = bucket.ns;
    const vie = bucket.vie;

    const extractStats = (rep: any) => {
      if (!rep?.globalStats) {
        return { contracts: 0, total: 0, existing: 0, missing: 0 };
      }
      const g = rep.globalStats;
      const total = Number(g.totalAdherents ?? g.total ?? 0);
      const missing = Number(g.missing ?? 0);
      const existing = Number(g.existing ?? Math.max(0, total - missing));
      const contracts = Number(g.totalContracts ?? g.total ?? total);
      return { contracts, total, existing, missing };
    };

    const nsS = extractStats(ns);
    const vieS = extractStats(vie);

    const hasNs = Boolean(ns);
    const hasVie = Boolean(vie);

    const combinedContracts = nsS.contracts + vieS.contracts;
    const combinedTotal = nsS.total + vieS.total;
    const combinedExisting = nsS.existing + vieS.existing;
    const combinedMissing = nsS.missing + vieS.missing;

    const nsPctExisting = hasNs && nsS.total > 0 ? safeDivPct(nsS.existing, nsS.total) : null;
    const nsPctMissing = hasNs && nsS.total > 0 ? safeDivPct(nsS.missing, nsS.total) : null;
    const viePctExisting = hasVie && vieS.total > 0 ? safeDivPct(vieS.existing, vieS.total) : null;
    const viePctMissing = hasVie && vieS.total > 0 ? safeDivPct(vieS.missing, vieS.total) : null;

    const combinedPctExisting = safeDivPct(combinedExisting, combinedTotal);
    const combinedPctMissing = combinedTotal > 0 ? safeDivPct(combinedMissing, combinedTotal) : 0;

    const monthSourceKeys: string[] = [];
    if (ns?.monthKey) {
      monthSourceKeys.push(ns.monthKey);
      sourceMonthKeys.push(ns.monthKey);
    }
    if (vie?.monthKey) {
      monthSourceKeys.push(vie.monthKey);
      sourceMonthKeys.push(vie.monthKey);
    }

    const nsSaved = ns?.savedAt ? String(ns.savedAt) : "";
    const vieSaved = vie?.savedAt ? String(vie.savedAt) : "";
    const savedAt = vieSaved > nsSaved ? vieSaved : nsSaved;

    const detailsPurged =
      Boolean(ns ? ns.detailsPurged : true) && Boolean(vie ? vie.detailsPurged : true) && Boolean(ns || vie);

    months.push({
      month: parsed.month,
      baseMonthKey: baseKey,
      monthLabel: ns?.monthLabel || vie?.monthLabel || parsed.monthLabel,
      shortLabel: parsed.shortLabel,
      savedAt,
      hasNs,
      nsContracts: nsS.contracts,
      nsTotal: nsS.total,
      nsExisting: nsS.existing,
      nsMissing: nsS.missing,
      nsPctExisting,
      nsPctMissing,
      hasVie,
      vieContracts: vieS.contracts,
      vieTotal: vieS.total,
      vieExisting: vieS.existing,
      vieMissing: vieS.missing,
      viePctExisting,
      viePctMissing,
      combinedContracts,
      combinedTotal,
      combinedExisting,
      combinedMissing,
      combinedPctExisting,
      combinedPctMissing,
      sourceKeys: monthSourceKeys,
      detailsPurged,
    });

    // RegTools KPIs sur ce mois (éviter de compter deux fois NS et VIE du même mois)
    const repForKpi = ns?.regtoolsKPIs ? ns : vie?.regtoolsKPIs ? vie : null;
    if (repForKpi?.regtoolsKPIs) {
      const k = repForKpi.regtoolsKPIs;
      if (typeof k.avgRiskValue === "number" && k.avgRiskValue > 0) {
        riskScoreSum += k.avgRiskValue;
        riskScoreCount += 1;
      }
      if (k.totalForms > 0) {
        latestRegtoolsSnapshot = {
          latestMonthLabel: ns?.monthLabel || vie?.monthLabel || parsed.monthLabel,
          totalForms: k.totalForms || 0,
          treatedCount: k.treatedCount || 0,
          pepCount: k.pepCount || 0,
          sanctionedCount: k.sanctionedCount || 0,
          avgRiskScore: null,
        };
      }
    }

    // Fusionner les stats agences de ce mois (NS + VIE combinés sur le mois avant moyenne mensuelle)
    const monthAgencyMap = new Map<
      string,
      { nom: string; type: string; contracts: number; total: number; existing: number; missing: number }
    >();

    const consumeAgencyStats = (statsList: any[]) => {
      if (!Array.isArray(statsList)) return;
      for (const st of statsList) {
        const rawCode = String(st.agence || "Non spécifié").trim();
        const resolved = resolveAgencyInfo ? resolveAgencyInfo(rawCode) : { code: rawCode, name: st.nom || rawCode, type: st.type || "Autre" };
        const code = resolved.code || rawCode;
        const tot = Number(st.totalAdherents ?? st.total ?? 0);
        const mis = Number(st.missing ?? 0);
        const exi = Number(st.existing ?? Math.max(0, tot - mis));
        const cts = Number(st.totalContracts ?? st.total ?? tot);

        const prev = monthAgencyMap.get(code);
        if (prev) {
          prev.contracts += cts;
          prev.total += tot;
          prev.existing += exi;
          prev.missing += mis;
        } else {
          monthAgencyMap.set(code, {
            nom: resolved.name || st.nom || code,
            type: resolved.type || st.type || "Autre",
            contracts: cts,
            total: tot,
            existing: exi,
            missing: mis,
          });
        }
      }
    };

    if (ns?.agencyStats) consumeAgencyStats(ns.agencyStats);
    if (vie?.agencyStats) consumeAgencyStats(vie.agencyStats);

    monthAgencyMap.forEach((mStat, code) => {
      const geo = resolveGeo(code, mStat.nom);
      const delegation = geo?.delegation || "Autre";
      const mPctExisting = mStat.total > 0 ? safeDivPct(mStat.existing, mStat.total) : 100;
      const mPctMissing = mStat.total > 0 ? safeDivPct(mStat.missing, mStat.total) : 0;

      if (!agencyAccMap.has(code)) {
        agencyAccMap.set(code, {
          agence: code,
          nom: mStat.nom,
          type: mStat.type,
          delegation,
          monthsSeen: new Set([baseKey]),
          cumulativeContracts: mStat.contracts,
          cumulativeTotal: mStat.total,
          cumulativeExisting: mStat.existing,
          cumulativeMissing: mStat.missing,
          monthlyPctMissingList: [mPctMissing],
          firstMonthPctExisting: mPctExisting,
          lastMonthPctExisting: mPctExisting,
        });
      } else {
        const acc = agencyAccMap.get(code)!;
        acc.monthsSeen.add(baseKey);
        acc.cumulativeContracts += mStat.contracts;
        acc.cumulativeTotal += mStat.total;
        acc.cumulativeExisting += mStat.existing;
        acc.cumulativeMissing += mStat.missing;
        acc.monthlyPctMissingList.push(mPctMissing);
        acc.lastMonthPctExisting = mPctExisting;
      }
    });
  }

  if (latestRegtoolsSnapshot) {
    latestRegtoolsSnapshot.avgRiskScore =
      riskScoreCount > 0 ? round2(riskScoreSum / riskScoreCount) : null;
  }

  const monthsCount = months.length;
  const cumulativeContracts = months.reduce((s, m) => s + m.combinedContracts, 0);
  const cumulativeAdherents = months.reduce((s, m) => s + m.combinedTotal, 0);
  const cumulativeExisting = months.reduce((s, m) => s + m.combinedExisting, 0);
  const cumulativeMissing = months.reduce((s, m) => s + m.combinedMissing, 0);

  const avgMonthlyContracts = monthsCount > 0 ? Math.round(cumulativeContracts / monthsCount) : 0;
  const avgMonthlyAdherents = monthsCount > 0 ? Math.round(cumulativeAdherents / monthsCount) : 0;
  const avgMonthlyExisting = monthsCount > 0 ? Math.round(cumulativeExisting / monthsCount) : 0;
  const avgMonthlyMissing = monthsCount > 0 ? Math.round(cumulativeMissing / monthsCount) : 0;

  const weightedCombinedPctExisting = safeDivPct(cumulativeExisting, cumulativeAdherents);
  const weightedCombinedPctMissing = cumulativeAdherents > 0 ? safeDivPct(cumulativeMissing, cumulativeAdherents) : 0;
  const simpleCombinedPctExisting =
    monthsCount > 0
      ? round2(months.reduce((s, m) => s + m.combinedPctExisting, 0) / monthsCount)
      : 0;

  // Non-Vie (NS)
  const nsMonths = months.filter((m) => m.hasNs && m.nsTotal > 0);
  const nsMonthsCount = nsMonths.length;
  const nsCumulativeAdherents = nsMonths.reduce((s, m) => s + m.nsTotal, 0);
  const nsCumulativeExisting = nsMonths.reduce((s, m) => s + m.nsExisting, 0);
  const nsCumulativeMissing = nsMonths.reduce((s, m) => s + m.nsMissing, 0);
  const nsAvgMonthlyMissing = nsMonthsCount > 0 ? Math.round(nsCumulativeMissing / nsMonthsCount) : 0;
  const weightedNsPctExisting =
    nsCumulativeAdherents > 0 ? safeDivPct(nsCumulativeExisting, nsCumulativeAdherents) : null;
  const weightedNsPctMissing =
    nsCumulativeAdherents > 0 ? safeDivPct(nsCumulativeMissing, nsCumulativeAdherents) : null;
  const simpleNsPctExisting =
    nsMonthsCount > 0
      ? round2(nsMonths.reduce((s, m) => s + (m.nsPctExisting ?? 0), 0) / nsMonthsCount)
      : null;

  // Vie
  const vieMonths = months.filter((m) => m.hasVie && m.vieTotal > 0);
  const vieMonthsCount = vieMonths.length;
  const vieCumulativeAdherents = vieMonths.reduce((s, m) => s + m.vieTotal, 0);
  const vieCumulativeExisting = vieMonths.reduce((s, m) => s + m.vieExisting, 0);
  const vieCumulativeMissing = vieMonths.reduce((s, m) => s + m.vieMissing, 0);
  const vieAvgMonthlyMissing = vieMonthsCount > 0 ? Math.round(vieCumulativeMissing / vieMonthsCount) : 0;
  const weightedViePctExisting =
    vieCumulativeAdherents > 0 ? safeDivPct(vieCumulativeExisting, vieCumulativeAdherents) : null;
  const weightedViePctMissing =
    vieCumulativeAdherents > 0 ? safeDivPct(vieCumulativeMissing, vieCumulativeAdherents) : null;
  const simpleViePctExisting =
    vieMonthsCount > 0
      ? round2(vieMonths.reduce((s, m) => s + (m.viePctExisting ?? 0), 0) / vieMonthsCount)
      : null;

  const deltaFirstToLastPts =
    monthsCount >= 2
      ? round2(months[monthsCount - 1].combinedPctExisting - months[0].combinedPctExisting)
      : null;

  let bestMonth: AnnualComplianceSummary["bestMonth"] = null;
  let worstMonth: AnnualComplianceSummary["worstMonth"] = null;
  if (monthsCount > 0) {
    const sortedByPct = [...months].sort((a, b) => b.combinedPctExisting - a.combinedPctExisting);
    bestMonth = {
      monthLabel: sortedByPct[0].monthLabel,
      pctExisting: sortedByPct[0].combinedPctExisting,
      missing: sortedByPct[0].combinedMissing,
    };
    const worst = sortedByPct[sortedByPct.length - 1];
    worstMonth = {
      monthLabel: worst.monthLabel,
      pctExisting: worst.combinedPctExisting,
      missing: worst.combinedMissing,
    };
  }

  // Finaliser les agences consolidées
  const agencies: AnnualAgencyRow[] = Array.from(agencyAccMap.values())
    .map((acc) => {
      const mCount = acc.monthsSeen.size || 1;
      const weightedPctExisting = safeDivPct(acc.cumulativeExisting, acc.cumulativeTotal);
      const weightedPctMissing = acc.cumulativeTotal > 0 ? safeDivPct(acc.cumulativeMissing, acc.cumulativeTotal) : 0;
      const simpleAvgPctMissing = round2(
        acc.monthlyPctMissingList.reduce((s, v) => s + v, 0) / acc.monthlyPctMissingList.length
      );
      const trendDeltaPts =
        acc.monthsSeen.size >= 2 &&
        acc.firstMonthPctExisting !== null &&
        acc.lastMonthPctExisting !== null
          ? round2(acc.lastMonthPctExisting - acc.firstMonthPctExisting)
          : null;

      return {
        agence: acc.agence,
        nom: acc.nom,
        type: acc.type,
        delegation: acc.delegation,
        monthsPresent: acc.monthsSeen.size,
        cumulativeContracts: acc.cumulativeContracts,
        cumulativeTotal: acc.cumulativeTotal,
        cumulativeExisting: acc.cumulativeExisting,
        cumulativeMissing: acc.cumulativeMissing,
        avgMonthlyTotal: Math.round(acc.cumulativeTotal / mCount),
        avgMonthlyExisting: Math.round(acc.cumulativeExisting / mCount),
        avgMonthlyMissing: Math.round(acc.cumulativeMissing / mCount),
        weightedPctExisting,
        weightedPctMissing,
        simpleAvgPctMissing,
        firstMonthPctExisting: acc.firstMonthPctExisting,
        lastMonthPctExisting: acc.lastMonthPctExisting,
        trendDeltaPts,
      };
    })
    .sort((a, b) => b.weightedPctMissing - a.weightedPctMissing);

  // Délégations consolidées sur l'année
  const delMap = new Map<string, { agencyCount: number; total: number; existing: number; missing: number }>();
  agencies.forEach((ag) => {
    const key = ag.delegation || "Autre";
    const cur = delMap.get(key) || { agencyCount: 0, total: 0, existing: 0, missing: 0 };
    cur.agencyCount += 1;
    cur.total += ag.cumulativeTotal;
    cur.existing += ag.cumulativeExisting;
    cur.missing += ag.cumulativeMissing;
    delMap.set(key, cur);
  });

  const delegations: AnnualDelegationRow[] = Array.from(delMap.entries())
    .map(([name, d]) => ({
      name,
      agencyCount: d.agencyCount,
      cumulativeTotal: d.total,
      cumulativeExisting: d.existing,
      cumulativeMissing: d.missing,
      avgMonthlyMissing: monthsCount > 0 ? Math.round(d.missing / monthsCount) : 0,
      weightedPctExisting: safeDivPct(d.existing, d.total),
      weightedPctMissing: d.total > 0 ? safeDivPct(d.missing, d.total) : 0,
    }))
    .sort((a, b) => b.weightedPctMissing - a.weightedPctMissing);

  const monthsPresentNumbers = months.map((m) => m.month);
  const firstMonthLabel = monthsCount > 0 ? months[0].monthLabel : `Janvier ${year}`;
  const lastMonthLabel = monthsCount > 0 ? months[monthsCount - 1].monthLabel : `Décembre ${year}`;

  const allDetailsPurged = monthsCount > 0 && months.every((m) => m.detailsPurged);
  const anyDetailsPurged = months.some((m) => m.detailsPurged);

  return {
    year,
    monthsCount,
    monthsPresentNumbers,
    monthsCoverageLabel: `${monthsCount} / 12 mois`,
    firstMonthLabel,
    lastMonthLabel,
    months,
    cumulativeContracts,
    cumulativeAdherents,
    cumulativeExisting,
    cumulativeMissing,
    avgMonthlyContracts,
    avgMonthlyAdherents,
    avgMonthlyExisting,
    avgMonthlyMissing,
    weightedCombinedPctExisting,
    weightedCombinedPctMissing,
    simpleCombinedPctExisting,
    nsMonthsCount,
    nsCumulativeAdherents,
    nsCumulativeExisting,
    nsCumulativeMissing,
    nsAvgMonthlyMissing,
    weightedNsPctExisting,
    weightedNsPctMissing,
    simpleNsPctExisting,
    vieMonthsCount,
    vieCumulativeAdherents,
    vieCumulativeExisting,
    vieCumulativeMissing,
    vieAvgMonthlyMissing,
    weightedViePctExisting,
    weightedViePctMissing,
    simpleViePctExisting,
    deltaFirstToLastPts,
    bestMonth,
    worstMonth,
    regtoolsSummary: latestRegtoolsSnapshot,
    agencies,
    delegations,
    sourceMonthKeys,
    allDetailsPurged,
    anyDetailsPurged,
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Extrait la liste triée (décroissante) des années disponibles à partir des rapports et archives.
 */
export function extractAvailableYears(
  reports: any[],
  archives: AnnualArchiveRecord[] = []
): number[] {
  const years = new Set<number>();
  (reports || []).forEach((r) => {
    const y = getReportYear(r);
    if (y >= 2000) years.add(y);
  });
  (archives || []).forEach((a) => {
    if (a?.year >= 2000) years.add(a.year);
  });
  if (years.size === 0) {
    years.add(new Date().getFullYear());
  }
  return Array.from(years).sort((a, b) => b - a);
}
