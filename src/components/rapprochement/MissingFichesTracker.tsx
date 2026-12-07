"use client";

import React, { useState, useMemo, useEffect } from "react";
import {
  ClipboardList, CheckCircle2, XCircle, AlertTriangle, Building2,
  Calendar, ChevronDown, ChevronRight, X, TrendingDown, TrendingUp,
  Minus, ArrowRight, RefreshCw, Hash, Loader2
} from "lucide-react";
import { cn } from "@/lib/utils";
import { compareMonthKeysAsc } from "@/lib/regtoolsAnnual";

// --- Helpers de formatage ---
const CAT_I_LABELS: Record<string, string> = {
  "1": "CARTE D'IDENTITE",
  "2": "PASSPORT",
  "3": "CARTE CONSULAIRE",
  "4": "CARTE DE SEJOUR",
  "5": "CARTE PROFESSIONNELLE",
  "6": "MATRICULE FISCAL",
};

const formatFieldValue = (key: string, val: string): string => {
  if (!val) return val;
  const kLower = key.toLowerCase().replace(/[_\s]/g, "");

  // CAT_I mapping
  if (kLower === "cati" || kLower === "cat") {
    const label = CAT_I_LABELS[val.trim()];
    return label ? `${val.trim()} - ${label}` : val;
  }

  // Date fields: serial number OR "D M YYYY" string
  if (
    kLower.includes("date") ||
    kLower.includes("sous") ||
    kLower.includes("naiss") ||
    kLower.includes("avt") ||
    kLower.includes("avn")
  ) {
    const num = Number(val);
    // Excel serial date (e.g. 46083.000243...)
    if (!isNaN(num) && num > 10000 && num < 100000) {
      const days = num - (num > 59 ? 25569 : 25568);
      const d = new Date(days * 24 * 3600 * 1000);
      return `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${d.getUTCFullYear()}`;
    }
    // Space-separated "D M YYYY"
    const m = val.trim().match(/^(\d{1,2})\s+(\d{1,2})\s+(\d{4})$/);
    if (m) return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3]}`;
  }

  return val;
};

// --- Point 3 : Detection OBNL et score de risque LCB-FT ---

// Mots-cles pour detecter une OBNL dans le nom du client (contexte tunisien)
const OBNL_KEYWORDS = [
  // Association (avec variantes de fautes de frappe)
  "association", "assosiation", "associaton", "assocation", "assosciation",
  " ass ", "ass.", "ass-", "l'ass", "laass",
  // Organisations
  "organisation", "organization", "org ",
  // Fondations
  "fondation", "foundation",
  // Comites
  "comite", "comité",
  // Amicales / clubs
  "amicale", "club",
  // Ligues / federations
  "ligue", "federation", "fédération",
  // Groupements / cooperatives
  "groupement", "cooperative", "coopérative",
  // Sections sportives
  "section sportive",
  // Bureaux / ONG
  "bureau", "ong ",
  // Termes arabes tunisiens
  "jemaia", "jamia", "rabita", "nadi",
  // Sport
  "sportif", "sportive", "sport ",
  "stade",          // ex: Stade Africain de Menzel Bourguiba
  "athletique", "athlétique",
  "olympique",
  "equipe",
  "cercle",
];

// Detecte si le nom indique une OBNL
const detectIsOBNL = (name: string): boolean => {
  if (!name) return false;
  const n = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return OBNL_KEYWORDS.some(kw => n.includes(kw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")));
};

// Detecte le type d'entite selon le masque de l'identifiant
// - 8 chiffres purs -> Personne Physique (CIN)
// - 7 chiffres + 1 lettre -> Personne Morale (Matricule Fiscal)
// - autre -> Passeport ou inconnu
const detectEntityType = (identifiant: string, catI?: string): "PP" | "PM" | "PASSEPORT" | "INCONNU" => {
  if (!identifiant) return "INCONNU";
  const id = identifiant.trim().toUpperCase();
  if (/^\d{8}$/.test(id)) return "PP";           // 8 chiffres -> CIN -> Personne Physique
  if (/^\d{7}[A-Z]$/.test(id)) return "PM";      // 7 chiffres + lettre -> Personne Morale
  if (catI === "6") return "PM";                  // CAT_I=6 (Matricule Fiscal) -> Personne Morale
  return "PASSEPORT";                             // Autre (passeport, etc.)
};

// Calcule le score de risque LCB-FT d'un client absent
// Retourne: "CRITIQUE" | "ELEVE" | "MOYEN" | "FAIBLE"
const computeRiskLevel = (
  identifiant: string,
  name: string,
  consecutiveMonths: number,
  catI?: string
): { level: "CRITIQUE" | "ELEVE" | "MOYEN" | "FAIBLE"; label: string; color: string; bg: string } => {
  const entityType = detectEntityType(identifiant, catI);
  const isOBNL = detectIsOBNL(name);

  // CRITIQUE : OBNL absent depuis 3+ mois
  if (isOBNL && consecutiveMonths >= 3) {
    return { level: "CRITIQUE", label: "CRITIQUE", color: "text-red-700 dark:text-red-300", bg: "bg-red-100 dark:bg-red-900/40 border-red-300 dark:border-red-700" };
  }
  // ELEVE : OBNL absent (quel que soit le nb de mois) OU Personne Morale absente 3+ mois
  if (isOBNL || (entityType === "PM" && consecutiveMonths >= 3)) {
    return { level: "ELEVE", label: "ELEVE", color: "text-orange-700 dark:text-orange-300", bg: "bg-orange-100 dark:bg-orange-900/40 border-orange-300 dark:border-orange-700" };
  }
  // MOYEN : Personne Morale absente
  if (entityType === "PM") {
    return { level: "MOYEN", label: "MOYEN", color: "text-amber-700 dark:text-amber-300", bg: "bg-amber-100 dark:bg-amber-900/40 border-amber-300 dark:border-amber-700" };
  }
  // FAIBLE : Personne Physique
  return { level: "FAIBLE", label: "FAIBLE", color: "text-slate-500 dark:text-slate-400", bg: "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700" };
};

// --- Types ---
interface AbsentClient {
  identifiant: string;
  name: string;
  agenceCode: string;
  agenceName: string;
  allFields: Record<string, string>;
}

interface AgencyEcart {
  agenceCode: string;
  agenceName: string;
  agenceType: string;
  missingCount: number;
  clients: AbsentClient[];
}

interface MonthEcartReport {
  monthKey: string;
  monthLabel: string;
  agencies: AgencyEcart[];
  totalMissing: number;
}

interface TrackerEntry {
  agenceCode: string;
  agenceName: string;
  agenceType: string;
  // Per month: resolved / still absent / new
  months: Record<string, {
    monthKey: string;
    monthLabel: string;
    missingCount: number;
    identifiants: string[];
    resolvedFromPrev: number;
    stillAbsent: number;
    newAbsent: number;
  }>;
}

interface MissingFichesTrackerProps {
  savedReports: any[];
  resolveAgencyInfo: (code: any) => { code: string; name: string; type: string };
  onClose?: () => void;
  isExternalLoading?: boolean;
}

// --- Helpers ---
// Returns sorted unique BASE month keys (e.g. "052026"), merging NS+VIE duplicates
const sortedMonthKeys = (reports: any[]): string[] => {
  const bases = new Set<string>();
  reports.forEach(r => {
    const base = String(r.monthKey || "").replace(/_(NS|VIE)$/i, "");
    if (base) bases.add(base);
  });
  return [...bases].sort(compareMonthKeysAsc);
};

// Merge all reports that share the same base month key into one combined report
const mergeReportsForBaseKey = (reports: any[], baseKey: string): any => {
  const matching = reports.filter(r =>
    String(r.monthKey || "").replace(/_(NS|VIE)$/i, "") === baseKey
  );
  if (matching.length === 0) return null;
  if (matching.length === 1) return matching[0];
  const merged = { ...matching[0] };
  const allMissing: any[] = [];
  const allSimilar: any[] = [];
  matching.forEach(r => {
    if (r.missingRows) allMissing.push(...r.missingRows);
    if (r.similarRows) allSimilar.push(...r.similarRows);
  });
  merged.missingRows = allMissing;
  merged.similarRows = allSimilar;
  merged.monthKey = baseKey;
  merged.reconciliationType = "BOTH";
  return merged;
};

const buildAgencyEcartForMonth = (
  report: any,
  resolveAgencyInfo: (code: any) => { code: string; name: string; type: string }
): AgencyEcart[] => {
  const agencyMap: Record<string, AgencyEcart> = {};

  const processRows = (rows: any[], idCol: string, agenceCol: string, nameCol: string) => {
    if (!rows || !Array.isArray(rows)) return;
    for (const row of rows) {
      const agRaw = row[agenceCol] || row["N_GESTIONNAIRE"] || "";
      const agInfo = resolveAgencyInfo(agRaw);
      const key = agInfo.code || String(agRaw).trim() || "UNKNOWN";

      const identifiant = String(row[idCol] || row["Identifiant"] || "").trim();
      const rawName = row[nameCol] || row["NOM_CLIENT"] || row["nom_client"] || row["Nom et prénom du souscripteur"] || "";

      const allFields: Record<string, string> = {};
      Object.entries(row).forEach(([k, v]) => {
        if (!k.startsWith("__") && v !== undefined && v !== null && v !== "") {
          allFields[k] = String(v);
        }
      });

      if (!agencyMap[key]) {
        agencyMap[key] = {
          agenceCode: agInfo.code,
          agenceName: agInfo.name || `Agence ${key}`,
          agenceType: agInfo.type || "Inconnu",
          missingCount: 0,
          clients: [],
        };
      }

      agencyMap[key].missingCount++;
      agencyMap[key].clients.push({
        identifiant,
        name: String(rawName).trim().toUpperCase(),
        agenceCode: agInfo.code,
        agenceName: agInfo.name || key,
        allFields,
      });
    }
  };

  const rType = report.reconciliationType || "NS";
  const nsIdCol = report.mapping?.nsId || "Identifiant";
  const nsAgCol = report.mapping?.nsAgence || "N_GESTIONNAIRE";
  const nsNameCol = (report.columnsNS || []).find((c: string) => /nom/i.test(c) && !/num|n_|n°/i.test(c)) || "NOM_CLIENT";
  const vieIdCol = report.mapping?.vieId || "Numéro de carte d identité ou matricule fiscal";
  const vieAgCol = report.mapping?.vieAgence || "Canal de souscription";
  const vieNameCol = (report.columnsVIE || []).find((c: string) => /nom/i.test(c) && !/num|n_|n°/i.test(c)) || "Nom et prénom du souscripteur";

  if (rType === "BOTH") {
    processRows((report.missingRows || []).filter((r: any) => r.__sourcePortfolio !== "VIE"), nsIdCol, nsAgCol, nsNameCol);
    processRows((report.missingRows || []).filter((r: any) => r.__sourcePortfolio === "VIE"), vieIdCol, vieAgCol, vieNameCol);
  } else if (rType === "VIE") {
    processRows(report.missingRows || [], vieIdCol, vieAgCol, vieNameCol);
  } else {
    processRows(report.missingRows || [], nsIdCol, nsAgCol, nsNameCol);
  }

  return Object.values(agencyMap).sort((a, b) => b.missingCount - a.missingCount);
};

// --- Main Component ---
export const MissingFichesTracker: React.FC<MissingFichesTrackerProps> = ({
  savedReports,
  resolveAgencyInfo,
  onClose,
  isExternalLoading = false,
}) => {
  const [expandedAgency, setExpandedAgency] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<"ALL" | "Succursale" | "Agence" | "courtier">("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "RESOLVED" | "PERSISTENT" | "NEW">("ALL");
  const [expandedClientRow, setExpandedClientRow] = useState<string | null>(null);
  const [enrichedReports, setEnrichedReports] = useState<any[]>(savedReports);
  const [isLoading, setIsLoading] = useState(false);
  const [filterLongAbsent, setFilterLongAbsent] = useState(false);

  const effectivelyLoading = isExternalLoading || isLoading;

  // Load full report data / unminify Firestore data on mount
  useEffect(() => {
    setIsLoading(true);

    const unminify = (minified: any[][], cols: string[]): any[] => {
      if (!minified || !cols || cols.length === 0) return [];
      return minified.map(rowArr => {
        const rowObj: any = {};
        cols.forEach((col, idx) => { rowObj[col] = rowArr[idx]; });
        const lastEl = rowArr[rowArr.length - 1];
        if (rowArr.length === cols.length + 1 && typeof lastEl === "string" && lastEl.startsWith("{")) {
          try { Object.assign(rowObj, JSON.parse(lastEl)); } catch (e) { /* ignore */ }
        }
        return rowObj;
      });
    };

    const enriched = savedReports.map(report => {
      if (report.missingRows && report.missingRows.length > 0) return report;

      let result = { ...report };

      // 1. Try localStorage
      try {
        const stored = localStorage.getItem(`regtools_report_${report.monthKey}`);
        if (stored) {
          const full = JSON.parse(stored);
          result = { ...result, ...full };
        }
      } catch (e) { /* ignore */ }

      // 2. Unminify from Firestore compressed data
      if ((!result.missingRows || result.missingRows.length === 0) && result.minifiedMissingRows && result.minifiedMissingRows.length > 0) {
        const cols = result.columnsNS || [];
        result.missingRows = unminify(result.minifiedMissingRows, cols);
      }
      if ((!result.similarRows || result.similarRows.length === 0) && result.minifiedSimilarRows && result.minifiedSimilarRows.length > 0) {
        const cols = result.columnsNS || [];
        result.similarRows = unminify(result.minifiedSimilarRows, cols);
      }

      return result;
    });

    setEnrichedReports(enriched);
    setIsLoading(false);
  }, [savedReports]);

  // Unique base months (strip _NS / _VIE suffix)
  const uniqueMonthCount = useMemo(() => {
    const bases = new Set(savedReports.map(r => String(r.monthKey).replace(/_(NS|VIE)$/i, "")));
    return bases.size;
  }, [savedReports]);

  // Build month-by-month per-agency ecart data
  const { months, trackerEntries, orderedMonthKeys } = useMemo(() => {
    const orderedKeys = sortedMonthKeys(enrichedReports);

    const monthAgencyIds: Record<string, Record<string, Set<string>>> = {};
    const monthEcartByReport: Record<string, AgencyEcart[]> = {};

    for (const baseKey of orderedKeys) {
      const report = mergeReportsForBaseKey(enrichedReports, baseKey);
      if (!report) continue;
      const mk = baseKey;
      const ecarts = buildAgencyEcartForMonth(report, resolveAgencyInfo);
      monthEcartByReport[mk] = ecarts;
      monthAgencyIds[mk] = {};
      for (const ag of ecarts) {
        monthAgencyIds[mk][ag.agenceCode] = new Set(ag.clients.map(c => c.identifiant).filter(Boolean));
      }
    }

    const allAgencies: Record<string, { name: string; type: string }> = {};
    Object.values(monthEcartByReport).forEach(ecarts => {
      ecarts.forEach(ag => {
        allAgencies[ag.agenceCode] = { name: ag.agenceName, type: ag.agenceType };
      });
    });

    const entries: TrackerEntry[] = Object.entries(allAgencies).map(([code, info]) => {
      const monthsData: TrackerEntry["months"] = {};

      orderedKeys.forEach((mk, idx) => {
        const report = mergeReportsForBaseKey(enrichedReports, mk);
        const monthLabel = report?.monthLabel || mk;
        const currentEcart = monthEcartByReport[mk]?.find(ag => ag.agenceCode === code);
        const currentIds = monthAgencyIds[mk]?.[code] || new Set<string>();

        let resolvedFromPrev = 0;
        let stillAbsent = 0;
        let newAbsent = 0;

        if (idx > 0) {
          const prevMk = orderedKeys[idx - 1];
          const prevIds = monthAgencyIds[prevMk]?.[code] || new Set<string>();
          resolvedFromPrev = [...prevIds].filter(id => id && !currentIds.has(id)).length;
          stillAbsent = [...prevIds].filter(id => id && currentIds.has(id)).length;
          newAbsent = [...currentIds].filter(id => id && !prevIds.has(id)).length;
        } else {
          newAbsent = currentIds.size;
        }

        monthsData[mk] = {
          monthKey: mk,
          monthLabel,
          missingCount: currentEcart?.missingCount || 0,
          identifiants: currentEcart?.clients.map(c => c.identifiant).filter(Boolean) || [],
          resolvedFromPrev,
          stillAbsent,
          newAbsent,
        };
      });

      return {
        agenceCode: code,
        agenceName: info.name,
        agenceType: info.type,
        months: monthsData,
      };
    });

    const lastMk = orderedKeys[orderedKeys.length - 1] || "";
    entries.sort((a, b) =>
      (b.months[lastMk]?.missingCount || 0) - (a.months[lastMk]?.missingCount || 0)
    );

    const monthsSummary: MonthEcartReport[] = orderedKeys.map(mk => {
      const report = mergeReportsForBaseKey(enrichedReports, mk);
      const ecarts = monthEcartByReport[mk] || [];
      return {
        monthKey: mk,
        monthLabel: report?.monthLabel || mk,
        agencies: ecarts,
        totalMissing: ecarts.reduce((s, a) => s + a.missingCount, 0),
      };
    });

    return { months: monthsSummary, trackerEntries: entries, orderedMonthKeys: orderedKeys };
  }, [enrichedReports, resolveAgencyInfo]);

  const lastMonthKey = orderedMonthKeys[orderedMonthKeys.length - 1] || "";
  const prevMonthKey = orderedMonthKeys[orderedMonthKeys.length - 2] || "";

  const filteredEntries = useMemo(() => {
    return trackerEntries.filter(e => {
      if (typeFilter !== "ALL" && e.agenceType !== typeFilter) return false;
      // Filtre absents 3+ mois
      if (filterLongAbsent) {
        const ids = e.months[lastMonthKey]?.identifiants || [];
        const hasLongAbsent = ids.some(id => {
          let count = 0;
          for (let i = orderedMonthKeys.length - 1; i >= 0; i--) {
            if (e.months[orderedMonthKeys[i]]?.identifiants.includes(id)) count++;
            else break;
          }
          return count >= 3;
        });
        if (!hasLongAbsent) return false;
      }
      if (statusFilter !== "ALL") {
        const lastData = e.months[lastMonthKey];
        const prevData = e.months[prevMonthKey];
        if (!lastData && !prevData) return false;
        if (statusFilter === "RESOLVED") {
          return (prevData?.missingCount || 0) > 0 && (lastData?.missingCount || 0) === 0;
        }
        if (statusFilter === "PERSISTENT") {
          return (lastData?.stillAbsent || 0) > 0;
        }
        if (statusFilter === "NEW") {
          return (lastData?.newAbsent || 0) > 0;
        }
      }
      return Object.values(e.months).some(m => m.missingCount > 0);
    });
  }, [trackerEntries, typeFilter, statusFilter, filterLongAbsent, lastMonthKey, prevMonthKey, orderedMonthKeys]);

  // Compteur global des clients absents 3+ mois consecutifs
  const longAbsentStats = useMemo(() => {
    let totalClients = 0;
    let agencyCount = 0;
    for (const entry of trackerEntries) {
      const ids = entry.months[lastMonthKey]?.identifiants || [];
      let entryHasLong = false;
      for (const id of ids) {
        let count = 0;
        for (let i = orderedMonthKeys.length - 1; i >= 0; i--) {
          if (entry.months[orderedMonthKeys[i]]?.identifiants.includes(id)) count++;
          else break;
        }
        if (count >= 3) { totalClients++; entryHasLong = true; }
      }
      if (entryHasLong) agencyCount++;
    }
    return { totalClients, agencyCount };
  }, [trackerEntries, lastMonthKey, orderedMonthKeys]);

  // ─── Taux de regularisation global (dernier mois) ───────────────────────────
  const globalRegularizationRate = useMemo(() => {
    const totalResolved = trackerEntries.reduce((s, e) => s + (e.months[lastMonthKey]?.resolvedFromPrev || 0), 0);
    const totalPrev = trackerEntries.reduce((s, e) => s + (e.months[prevMonthKey]?.missingCount || 0), 0);
    return totalPrev > 0 ? Math.round((totalResolved / totalPrev) * 100) : null;
  }, [trackerEntries, lastMonthKey, prevMonthKey]);

  // ─── Lookup identifiant → { name } pour detection OBNL parmi nouveaux absents ─
  const clientNameMap = useMemo(() => {
    const map: Record<string, string> = {};
    for (const baseKey of orderedMonthKeys) {
      const report = mergeReportsForBaseKey(enrichedReports, baseKey);
      if (!report) continue;
      const ecarts = buildAgencyEcartForMonth(report, resolveAgencyInfo);
      for (const ag of ecarts) {
        for (const client of ag.clients) {
          if (client.identifiant && !map[client.identifiant]) {
            map[client.identifiant] = client.name || "";
          }
        }
      }
    }
    return map;
  }, [enrichedReports, resolveAgencyInfo, orderedMonthKeys]);

  // ─── Nouveaux absents OBNL ce mois (premier mois d'absence = alerte immediate) ─
  const newObnlAlerts = useMemo(() => {
    const alerts: { agenceCode: string; agenceName: string; count: number; names: string[] }[] = [];
    for (const entry of trackerEntries) {
      const lastIds = entry.months[lastMonthKey]?.identifiants || [];
      const prevIds = new Set(entry.months[prevMonthKey]?.identifiants || []);
      // Nouveaux = presents dans lastMonth mais absents en prevMonth
      const newIds = lastIds.filter(id => !prevIds.has(id));
      const obnlNames: string[] = [];
      for (const id of newIds) {
        const name = clientNameMap[id] || "";
        if (name && detectIsOBNL(name)) obnlNames.push(name);
      }
      if (obnlNames.length > 0) {
        alerts.push({ agenceCode: entry.agenceCode, agenceName: entry.agenceName, count: obnlNames.length, names: obnlNames });
      }
    }
    return alerts;
  }, [trackerEntries, lastMonthKey, prevMonthKey, clientNameMap]);

  const totalLastMonth = months.find(m => m.monthKey === lastMonthKey)?.totalMissing || 0;
  const totalPrevMonth = months.find(m => m.monthKey === prevMonthKey)?.totalMissing || 0;
  const globalTrend = totalLastMonth - totalPrevMonth;

  return (
    <div className="flex flex-col h-full bg-white dark:bg-slate-950 rounded-3xl border border-slate-200/80 dark:border-slate-800/60 overflow-hidden shadow-xl">

      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 bg-gradient-to-r from-rose-50 to-orange-50 dark:from-rose-950/30 dark:to-orange-950/20 shrink-0">
        <div className="flex items-center gap-3">
          <div className="h-9 w-9 rounded-2xl bg-rose-600 flex items-center justify-center shadow-md shadow-rose-500/30">
            <ClipboardList className="h-4 w-4 text-white" />
          </div>
          <div>
            <h2 className="text-sm font-black text-slate-900 dark:text-white">Suivi des Fiches Absentes (Ecart)</h2>
            <p className="text-[10px] text-slate-500 mt-0.5 font-medium">
              Verification mois apres mois - resolutions et persistances
            </p>
          </div>
        </div>
        {onClose && (
          <button onClick={onClose} className="h-8 w-8 flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 hover:bg-white/80 dark:hover:bg-slate-800 transition-colors">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Alerte : clients absents 3+ mois */}
      {longAbsentStats.totalClients > 0 && (
        <button
          onClick={() => setFilterLongAbsent(f => !f)}
          className={cn(
            "w-full flex items-center gap-3 px-5 py-2.5 border-b text-left transition-all shrink-0",
            filterLongAbsent
              ? "bg-red-100 dark:bg-red-950/40 border-red-300 dark:border-red-800"
              : "bg-red-50 dark:bg-red-950/20 border-red-200 dark:border-red-900 hover:bg-red-100 dark:hover:bg-red-950/30"
          )}
        >
          <span className="text-base leading-none">⚠️</span>
          <span className="text-[10px] font-black text-red-700 dark:text-red-300">
            {longAbsentStats.totalClients} client{longAbsentStats.totalClients > 1 ? "s" : ""} absent{longAbsentStats.totalClients > 1 ? "s" : ""} depuis 3+ mois consecutifs
          </span>
          <span className="text-[9px] text-red-500 dark:text-red-400 font-semibold">
            ({longAbsentStats.agencyCount} agence{longAbsentStats.agencyCount > 1 ? "s" : ""})
          </span>
          <span className={cn(
            "ml-auto text-[9px] font-black px-2.5 py-1 rounded-lg transition-colors",
            filterLongAbsent
              ? "bg-red-600 text-white"
              : "bg-red-100 dark:bg-red-900/60 text-red-600 dark:text-red-300"
          )}>
            {filterLongAbsent ? "Filtré ✓" : "Voir →"}
          </span>
        </button>
      )}

      {/* Global KPIs */}
      <div className="grid grid-cols-5 border-b border-slate-100 dark:border-slate-800 shrink-0">
        {/* Fiches absentes */}
        <div className="px-4 py-3 text-center border-r border-slate-100 dark:border-slate-800">
          <p className="text-lg font-black text-rose-600">{totalLastMonth.toLocaleString("fr-FR")}</p>
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Fiches absentes actuelles</p>
        </div>
        {/* Tendance */}
        <div className="px-4 py-3 text-center border-r border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-center gap-1">
            <p className={cn("text-lg font-black", globalTrend < 0 ? "text-emerald-600" : globalTrend > 0 ? "text-rose-600" : "text-slate-600")}>
              {globalTrend > 0 ? "+" : ""}{globalTrend.toLocaleString("fr-FR")}
            </p>
            {globalTrend < 0 ? <TrendingDown className="h-4 w-4 text-emerald-500" /> : globalTrend > 0 ? <TrendingUp className="h-4 w-4 text-rose-500" /> : <Minus className="h-4 w-4 text-slate-400" />}
          </div>
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">vs. mois precedent</p>
        </div>
        {/* Agences persistantes — cliquable */}
        <button
          onClick={() => setStatusFilter(statusFilter === "PERSISTENT" ? "ALL" : "PERSISTENT")}
          className={cn(
            "px-4 py-3 text-center border-r border-slate-100 dark:border-slate-800 transition-all hover:bg-amber-50 dark:hover:bg-amber-950/20 group",
            statusFilter === "PERSISTENT" && "bg-amber-50 dark:bg-amber-950/20 ring-2 ring-inset ring-amber-400"
          )}
          title="Cliquer pour filtrer les agences persistantes"
        >
          <p className="text-lg font-black text-amber-600 group-hover:scale-110 transition-transform">
            {trackerEntries.filter(e => (e.months[lastMonthKey]?.stillAbsent || 0) > 0).length}
          </p>
          <p className={cn("text-[9px] font-bold uppercase tracking-wider transition-colors",
            statusFilter === "PERSISTENT" ? "text-amber-600" : "text-slate-500 group-hover:text-amber-500"
          )}>
            Agences persistantes {statusFilter === "PERSISTENT" ? "✓" : ""}
          </p>
        </button>
        {/* Agences regularisees — cliquable */}
        <button
          onClick={() => setStatusFilter(statusFilter === "RESOLVED" ? "ALL" : "RESOLVED")}
          className={cn(
            "px-4 py-3 text-center transition-all hover:bg-emerald-50 dark:hover:bg-emerald-950/20 group",
            statusFilter === "RESOLVED" && "bg-emerald-50 dark:bg-emerald-950/20 ring-2 ring-inset ring-emerald-400"
          )}
          title="Cliquer pour filtrer les agences regularisees"
        >
          <p className="text-lg font-black text-emerald-600 group-hover:scale-110 transition-transform">
            {trackerEntries.filter(e => (e.months[prevMonthKey]?.missingCount || 0) > 0 && (e.months[lastMonthKey]?.missingCount || 0) === 0).length}
          </p>
          <p className={cn("text-[9px] font-bold uppercase tracking-wider transition-colors",
            statusFilter === "RESOLVED" ? "text-emerald-600" : "text-slate-500 group-hover:text-emerald-500"
          )}>
            Agences regularisees {statusFilter === "RESOLVED" ? "✓" : ""}
          </p>
        </button>
        {/* Taux de regularisation global */}
        <div className="px-4 py-3 text-center">
          <p className={cn(
            "text-lg font-black",
            globalRegularizationRate === null ? "text-slate-400"
              : globalRegularizationRate >= 70 ? "text-emerald-600"
                : globalRegularizationRate >= 40 ? "text-amber-600"
                  : "text-rose-600"
          )}>
            {globalRegularizationRate === null ? "—" : `${globalRegularizationRate}%`}
          </p>
          <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Taux regularisation</p>
          {globalRegularizationRate !== null && (
            <p className="text-[8px] text-slate-400 mt-0.5">
              {trackerEntries.reduce((s, e) => s + (e.months[lastMonthKey]?.resolvedFromPrev || 0), 0)} resolu(s) / {totalPrevMonth} prev.
            </p>
          )}
        </div>
      </div>

      {/* Alerte : nouveaux absents OBNL ce mois */}
      {newObnlAlerts.length > 0 && (
        <div className="w-full flex items-start gap-3 px-5 py-2.5 border-b bg-purple-50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-900 shrink-0">
          <span className="text-base leading-none mt-0.5">🏛️</span>
          <div className="flex-1 min-w-0">
            <span className="text-[10px] font-black text-purple-700 dark:text-purple-300">
              {newObnlAlerts.reduce((s, a) => s + a.count, 0)} nouvelle{newObnlAlerts.reduce((s, a) => s + a.count, 0) > 1 ? "s" : ""} OBNL absente{newObnlAlerts.reduce((s, a) => s + a.count, 0) > 1 ? "s" : ""} ce mois — fiche KYC manquante à priorité immédiate
            </span>
            <div className="flex flex-wrap gap-1 mt-1">
              {newObnlAlerts.flatMap(a => a.names).slice(0, 5).map((name, i) => (
                <span key={i} className="text-[8px] font-bold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 px-1.5 py-0.5 rounded-md border border-purple-200 dark:border-purple-800 truncate max-w-[180px]">
                  {name}
                </span>
              ))}
              {newObnlAlerts.reduce((s, a) => s + a.count, 0) > 5 && (
                <span className="text-[8px] text-purple-500 font-semibold self-center">+{newObnlAlerts.reduce((s, a) => s + a.count, 0) - 5} autres</span>
              )}
            </div>
          </div>
          <span className="text-[8px] font-black px-2 py-1 rounded-lg bg-purple-600 text-white shrink-0 mt-0.5">
            LCB-FT
          </span>
        </div>
      )}

      {/* Month timeline */}
      {months.length > 0 && (
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-2">Timeline des ecarts</p>
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {months.map((m, i) => (
              <React.Fragment key={m.monthKey}>
                <div className="flex flex-col items-center shrink-0">
                  <span className="text-[9px] font-bold text-slate-500">{m.monthLabel}</span>
                  <div className={cn("mt-1 px-2.5 py-1 rounded-lg text-[10px] font-black border",
                    m.totalMissing === 0 ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                      : m.totalMissing > 1000 ? "bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
                        : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                  )}>
                    {m.totalMissing.toLocaleString("fr-FR")}
                  </div>
                </div>
                {i < months.length - 1 && <ArrowRight className="h-3.5 w-3.5 text-slate-300 dark:text-slate-700 shrink-0" />}
              </React.Fragment>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2 flex-wrap shrink-0">
        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mr-1">Type :</span>
        {(["ALL", "Succursale", "Agence", "courtier"] as const).map(t => (
          <button key={t} onClick={() => setTypeFilter(t)}
            className={cn("px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all",
              typeFilter === t ? "bg-rose-600 text-white border-rose-600" : "bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700 hover:border-rose-300")}>
            {t === "ALL" ? "Tous" : t}
          </button>
        ))}
        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 ml-2 mr-1">Statut :</span>
        {([
          ["ALL", "Tous", "slate"],
          ["PERSISTENT", "Persistantes", "amber"],
          ["NEW", "Nouvelles", "rose"],
          ["RESOLVED", "Regularisees", "emerald"],
        ] as const).map(([val, label, color]) => (
          <button key={val} onClick={() => setStatusFilter(val as any)}
            className={cn("px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all",
              statusFilter === val
                ? `bg-${color}-600 text-white border-${color}-600`
                : "bg-white dark:bg-slate-900 text-slate-500 border-slate-200 dark:border-slate-700")}>
            {label}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-slate-400 font-semibold">{filteredEntries.length} agence{filteredEntries.length > 1 ? "s" : ""}</span>
      </div>

      {/* Agency list */}
      <div className="flex-1 overflow-y-auto px-5 py-3 space-y-2">
        {savedReports.length < 2 ? (
          <div className="text-center py-16 text-slate-400 text-xs font-semibold">
            <RefreshCw className="h-8 w-8 mx-auto mb-3 opacity-40" />
            Importez au moins <strong>2 mois</strong> de rapprochement pour activer le suivi.
          </div>
        ) : effectivelyLoading ? (
          <div className="flex flex-col items-center justify-center py-16 gap-3 text-slate-400">
            <Loader2 className="h-8 w-8 animate-spin text-rose-400" />
            <p className="text-xs font-semibold">Chargement des donnees depuis Firestore...</p>
          </div>
        ) : filteredEntries.length === 0 ? (
          <div className="text-center py-16 text-slate-400 text-xs font-semibold">
            Aucune agence avec ecart trouvee pour ce filtre.
          </div>
        ) : filteredEntries.map(entry => {
          const isExpanded = expandedAgency === entry.agenceCode;
          const lastData = entry.months[lastMonthKey];
          const prevData = entry.months[prevMonthKey];
          const currentMissing = lastData?.missingCount || 0;
          const prevMissing = prevData?.missingCount || 0;
          const isResolved = prevMissing > 0 && currentMissing === 0;
          const isPersistent = (lastData?.stillAbsent || 0) > 0;
          const hasNew = (lastData?.newAbsent || 0) > 0;

          return (
            <div key={entry.agenceCode}
              className={cn("rounded-2xl border transition-all duration-200",
                isExpanded ? "border-rose-400 dark:border-rose-700 bg-rose-50/20 dark:bg-rose-950/10 shadow-sm"
                  : "border-slate-100 dark:border-slate-800 bg-slate-50/30 hover:border-slate-200 dark:hover:border-slate-700")}>

              <button className="w-full flex items-center gap-3 p-3 text-left"
                onClick={() => setExpandedAgency(isExpanded ? null : entry.agenceCode)}>
                <div className={cn("h-9 w-9 rounded-xl flex items-center justify-center shrink-0",
                  isResolved ? "bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600"
                    : isPersistent ? "bg-amber-100 dark:bg-amber-900/40 text-amber-600"
                      : hasNew ? "bg-rose-100 dark:bg-rose-900/40 text-rose-600"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-500")}>
                  <Building2 className="h-4 w-4" />
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-xs font-black text-slate-900 dark:text-white truncate">{entry.agenceName}</p>
                  <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                    <span className="text-[9px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-lg">{entry.agenceType}</span>
                    <span className="text-[9px] text-slate-400 font-mono">#{entry.agenceCode}</span>
                    {isResolved && <span className="flex items-center gap-1 text-[9px] font-black text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded-lg border border-emerald-200 dark:border-emerald-800"><CheckCircle2 className="h-2.5 w-2.5" />Regularisee</span>}
                    {isPersistent && <span className="flex items-center gap-1 text-[9px] font-black text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 rounded-lg border border-amber-200 dark:border-amber-800"><AlertTriangle className="h-2.5 w-2.5" />Persistante ({lastData?.stillAbsent})</span>}
                    {hasNew && !isPersistent && <span className="flex items-center gap-1 text-[9px] font-black text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 rounded-lg border border-rose-200 dark:border-rose-800"><XCircle className="h-2.5 w-2.5" />Nouveau ({lastData?.newAbsent})</span>}
                  </div>
                </div>

                {/* Month-by-month spark */}
                <div className="flex items-center gap-1 shrink-0">
                  {orderedMonthKeys.map(mk => {
                    const md = entry.months[mk];
                    const cnt = md?.missingCount || 0;
                    return (
                      <div key={mk} title={`${entry.months[mk]?.monthLabel || mk} : ${cnt} absent(s)`}
                        className={cn("w-6 h-6 rounded-lg flex items-center justify-center text-[9px] font-black border",
                          cnt === 0 ? "bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 border-emerald-200 dark:border-emerald-900"
                            : cnt > 50 ? "bg-rose-100 dark:bg-rose-950/40 text-rose-700 border-rose-200 dark:border-rose-900"
                              : "bg-amber-50 dark:bg-amber-950/30 text-amber-700 border-amber-200 dark:border-amber-900"
                        )}>
                        {cnt > 99 ? "99+" : cnt || "OK"}
                      </div>
                    );
                  })}
                </div>

                {isExpanded ? <ChevronDown className="h-4 w-4 text-rose-500 shrink-0" /> : <ChevronRight className="h-4 w-4 text-slate-300 shrink-0" />}
              </button>

              {/* Expanded detail */}
              {isExpanded && (
                <div className="px-3 pb-3 space-y-3">
                  {/* Month-by-month status table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-[10px]">
                      <thead>
                        <tr className="text-left text-[9px] font-black uppercase tracking-wider text-slate-400">
                          <th className="pb-2 pr-3">Mois</th>
                          <th className="pb-2 pr-3 text-right">Absents</th>
                          <th className="pb-2 pr-3 text-right text-emerald-600">Resolus</th>
                          <th className="pb-2 pr-3 text-right text-amber-600">Persistants</th>
                          <th className="pb-2 pr-3 text-right text-rose-600">Nouveaux</th>
                          <th className="pb-2 text-right text-blue-600">Taux %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {orderedMonthKeys.map((mk, idx) => {
                          const md = entry.months[mk];
                          if (!md) return null;
                          return (
                            <tr key={mk}>
                              <td className="py-2 pr-3 font-bold text-slate-700 dark:text-slate-300">{md.monthLabel}</td>
                              <td className={cn("py-2 pr-3 text-right font-black", md.missingCount > 0 ? "text-rose-600" : "text-emerald-600")}>
                                {md.missingCount}
                              </td>
                              <td className="py-2 pr-3 text-right font-bold text-emerald-600">{idx === 0 ? "-" : md.resolvedFromPrev || 0}</td>
                              <td className="py-2 pr-3 text-right font-bold text-amber-600">{idx === 0 ? "-" : md.stillAbsent || 0}</td>
                              <td className="py-2 pr-3 text-right font-bold text-rose-600">{idx === 0 ? md.missingCount : (md.newAbsent || 0)}</td>
                              <td className="py-2 text-right font-black text-[9px]">
                                {(() => {
                                  if (idx === 0) return <span className="text-slate-300">—</span>;
                                  const prevMk = orderedMonthKeys[idx - 1];
                                  const prevCount = entry.months[prevMk]?.missingCount || 0;
                                  const resolved = md.resolvedFromPrev || 0;
                                  if (prevCount === 0) return <span className="text-slate-300">—</span>;
                                  const rate = Math.round((resolved / prevCount) * 100);
                                  return (
                                    <span className={cn(
                                      "px-1.5 py-0.5 rounded-md",
                                      rate >= 70 ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                                        : rate >= 40 ? "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300"
                                          : "bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300"
                                    )}>{rate}%</span>
                                  );
                                })()}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Client list for latest month */}
                  {lastData && lastData.identifiants.length > 0 && (
                    <div>
                      <p className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1.5 px-1">
                        Clients encore absents - {lastData.monthLabel} ({lastData.missingCount})
                      </p>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {(() => {
                          const report = mergeReportsForBaseKey(enrichedReports, lastMonthKey);
                          if (!report) return null;
                          const ecarts = buildAgencyEcartForMonth(report, resolveAgencyInfo);
                          const agEcart = ecarts.find(a => a.agenceCode === entry.agenceCode);
                          if (!agEcart) return null;

                          const prevReport = mergeReportsForBaseKey(enrichedReports, prevMonthKey);
                          const prevEcarts = prevReport ? buildAgencyEcartForMonth(prevReport, resolveAgencyInfo) : [];
                          const prevAgEcart = prevEcarts.find(a => a.agenceCode === entry.agenceCode);
                          const prevIds = new Set<string>(
                            (prevAgEcart?.clients || []).map(c => c.identifiant).filter(Boolean)
                          );

                          return agEcart.clients.slice(0, 30).map((client, i) => {
                            const rowKey = `${entry.agenceCode}-${client.identifiant}-${i}`;
                            const isClientExp = expandedClientRow === rowKey;
                            const isPersistentClient = Boolean(client.identifiant && prevIds.has(client.identifiant));

                            // Point 4 — Compter les mois consecutifs d'absence
                            // On remonte dans orderedMonthKeys depuis le dernier mois
                            // en verifiant si l'identifiant du client apparait dans entry.months[mk].identifiants
                            // Cout zero : ces donnees sont deja calculees dans le useMemo principal
                            const consecutiveAbsentMonths = (() => {
                              if (!client.identifiant) return 1;
                              let count = 0;
                              for (let idx = orderedMonthKeys.length - 1; idx >= 0; idx--) {
                                const mk = orderedMonthKeys[idx];
                                const idsThisMonth = entry.months[mk]?.identifiants || [];
                                if (idsThisMonth.includes(client.identifiant)) {
                                  count++;
                                } else {
                                  break; // La chaine consecutive est rompue
                                }
                              }
                              return Math.max(count, 1);
                            })();
                            // Alerte rouge si absent depuis 3 mois ou plus
                            const isLongAbsent = consecutiveAbsentMonths >= 3;

                            // Resolve display name from allFields (NOM_CLIENT fallback)
                            const nomKey = Object.keys(client.allFields).find(k => {
                              const kn = k.toLowerCase().replace(/[_\s]/g, "");
                              return kn === "nomclient" || kn === "nom" || kn === "nomprenom";
                            });
                            const displayName =
                              client.name ||
                              (nomKey ? client.allFields[nomKey] : "") ||
                              client.allFields["NOM_CLIENT"] ||
                              client.allFields["nom_client"] ||
                              "";

                            // Try to find CIN from allFields
                            const cinKey = Object.keys(client.allFields).find(k => {
                              const kn = k.toLowerCase().replace(/[_\s]/g, "");
                              return kn === "cin" || kn === "cif";
                            });
                            const cinVal = cinKey ? client.allFields[cinKey] : client.identifiant;

                            // Point 3 : Score de risque LCB-FT
                            // - Detecte OBNL via mots-cles dans le nom (association, club, etc.)
                            // - Detecte type entite via masque identifiant (8 chiffres=PP, 7+lettre=PM)
                            // - Calcule niveau: CRITIQUE / ELEVE / MOYEN / FAIBLE
                            const catIVal = (() => {
                              const k = Object.keys(client.allFields).find(ck => ck.toLowerCase().replace(/[_\s]/g, "") === "cati");
                              return k ? client.allFields[k] : undefined;
                            })();
                            const riskInfo = computeRiskLevel(client.identifiant, displayName, consecutiveAbsentMonths, catIVal);
                            const isOBNLClient = detectIsOBNL(displayName);

                            return (
                              <div key={rowKey}
                                className={cn(
                                  "rounded-xl border overflow-hidden transition-colors",
                                  isLongAbsent
                                    ? "border-red-400 dark:border-red-700 bg-red-50/60 dark:bg-red-950/20"
                                    : isPersistentClient
                                      ? "border-amber-200 dark:border-amber-800/60 bg-amber-50/50 dark:bg-amber-950/10"
                                      : "border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900"
                                )}>
                                <button
                                  className="w-full flex items-center gap-2 px-3 py-2 text-left"
                                  onClick={() => setExpandedClientRow(isClientExp ? null : rowKey)}
                                >
                                  <Hash className="h-3 w-3 text-rose-400 shrink-0" />
                                  {/* Client name from NOM_CLIENT */}
                                  <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200 flex-1 truncate">
                                    {displayName || "(sans nom)"}
                                  </span>
                                  {/* CIN / identifiant badge */}
                                  {cinVal && (
                                    <span className="text-[9px] font-mono text-slate-500 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded-md shrink-0">
                                      {cinVal}
                                    </span>
                                  )}
                                  {/* Badge: absent depuis 3+ mois consecutifs */}
                                  {isLongAbsent && (
                                    <span
                                      title={`Absent depuis ${consecutiveAbsentMonths} mois consecutifs - priorite d'investigation`}
                                      className="shrink-0 flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-red-600 text-white text-[8px] font-black shadow-sm shadow-red-600/40"
                                    >
                                      ⚠ {consecutiveAbsentMonths}m
                                    </span>
                                  )}
                                  {/* Persistent badge */}
                                  {isPersistentClient && !isLongAbsent && (
                                    <span
                                      title="Persistant - absent egalement le mois precedent"
                                      className="shrink-0 h-4 w-4 flex items-center justify-center rounded-full bg-amber-500 text-white text-[8px] font-black shadow-sm shadow-amber-500/40"
                                    >
                                      P
                                    </span>
                                  )}
                                  {/* Badge risque LCB-FT (Point 3) */}
                                  {riskInfo.level !== "FAIBLE" && (
                                    <span
                                      title={`Risque LCB-FT ${riskInfo.level}${isOBNLClient ? " - Entite OBNL detectee" : ""}`}
                                      className={cn(
                                        "shrink-0 px-1.5 py-0.5 rounded-md text-[7px] font-black border",
                                        riskInfo.bg, riskInfo.color
                                      )}
                                    >
                                      {isOBNLClient ? "OBNL" : "PM"} {riskInfo.label}
                                    </span>
                                  )}
                                  {isClientExp ? <ChevronDown className="h-3 w-3 text-slate-400 shrink-0" /> : <ChevronRight className="h-3 w-3 text-slate-300 shrink-0" />}
                                </button>
                                {isClientExp && (
                                  <div className="px-3 pb-2 space-y-1">
                                    {/* Alerte longue absence */}
                                    {isLongAbsent && (
                                      <p className="text-[8px] font-black text-red-600 dark:text-red-400 flex items-center gap-1 bg-red-50 dark:bg-red-950/30 px-2 py-1 rounded-lg border border-red-200 dark:border-red-800">
                                        <span className="text-[9px]">⚠</span>
                                        Client absent depuis <strong>{consecutiveAbsentMonths} mois consecutifs</strong> - Priorite d'investigation maximale
                                      </p>
                                    )}
                                    {/* Score de risque LCB-FT (Point 3) */}
                                    {riskInfo.level !== "FAIBLE" && (
                                      <div className={cn("flex items-center gap-2 px-2 py-1 rounded-lg border text-[8px] font-bold", riskInfo.bg, riskInfo.color)}>
                                        <span className="font-black">Risque LCB-FT : {riskInfo.label}</span>
                                        <span className="font-normal opacity-80">
                                          {isOBNLClient
                                            ? `Entite OBNL detectee (mot-cle dans le nom) · ${consecutiveAbsentMonths} mois absent`
                                            : `Personne Morale · ${consecutiveAbsentMonths} mois absent`}
                                        </span>
                                      </div>
                                    )}
                                    {isPersistentClient && (
                                      <p className="text-[8px] font-black text-amber-600 dark:text-amber-400 flex items-center gap-1">
                                        <span className="h-3.5 w-3.5 flex items-center justify-center rounded-full bg-amber-500 text-white text-[7px] font-black">P</span>
                                        Persistant - absent egalement en {entry.months[prevMonthKey]?.monthLabel || "mois precedent"}
                                      </p>
                                    )}
                                    <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                                      {Object.entries(client.allFields).slice(0, 12).map(([k, v]) => (
                                        <div key={k} className="flex items-start gap-1.5">
                                          <span className="text-[8px] font-black uppercase text-slate-400 shrink-0 mt-0.5">{k.substring(0, 14)}:</span>
                                          <span
                                            className="text-[9px] text-slate-700 dark:text-slate-300 font-medium truncate"
                                            title={formatFieldValue(k, v)}
                                          >
                                            {formatFieldValue(k, v)}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </div>
                                )}
                              </div>
                            );
                          });
                        })()}
                        {lastData.missingCount > 30 && (
                          <p className="text-center text-[9px] text-slate-400 py-1 font-semibold">
                            + {lastData.missingCount - 30} autres clients absents...
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
