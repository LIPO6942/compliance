"use client";

import React, { useMemo, useState, useEffect } from "react";
import {
  Calendar,
  Download,
  Printer,
  Lock,
  Unlock,
  ShieldCheck,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Search,
  ChevronLeft,
  ChevronRight,
  Trash2,
  CheckCircle2,
  BarChart3,
  Archive,
  RefreshCw,
  Info,
} from "lucide-react";
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  ReferenceLine,
  Legend,
  BarChart,
  Bar,
  Cell,
} from "recharts";
import { cn } from "@/lib/utils";
import {
  computeAnnualSummary,
  extractAvailableYears,
  type AnnualArchiveRecord,
  type AnnualComplianceSummary,
} from "@/lib/regtoolsAnnual";
import {
  exportAnnualComplianceExcel,
  printAnnualCompliancePdfReport,
} from "@/lib/regtoolsAnnualExport";

interface AnnualCompliancePanelProps {
  savedReports: any[];
  annualArchives: AnnualArchiveRecord[];
  resolveAgencyInfo: (code: any) => { code: string; name: string; type: string };
  resolveAgencyGeography: (code: any, name?: string) => { delegation?: string };
  initialYear?: number | null;
  onArchiveYear: (year: number, summary: AnnualComplianceSummary) => Promise<void>;
  onReopenYear?: (year: number) => Promise<void>;
  onPurgeYearDetails: (year: number, summary: AnnualComplianceSummary) => Promise<void>;
  onRefreshHistory: () => void;
  isProcessingAction?: boolean;
}

type AgencySortKey =
  | "agence"
  | "monthsPresent"
  | "avgMonthlyTotal"
  | "avgMonthlyMissing"
  | "weightedPctMissing"
  | "weightedPctExisting"
  | "trendDeltaPts";

export function AnnualCompliancePanel({
  savedReports,
  annualArchives,
  resolveAgencyInfo,
  resolveAgencyGeography,
  initialYear,
  onArchiveYear,
  onReopenYear,
  onPurgeYearDetails,
  onRefreshHistory,
  isProcessingAction = false,
}: AnnualCompliancePanelProps) {
  const availableYears = useMemo(
    () => extractAvailableYears(savedReports, annualArchives),
    [savedReports, annualArchives]
  );

  const [selectedYear, setSelectedYear] = useState<number>(() => {
    if (initialYear && availableYears.includes(initialYear)) return initialYear;
    return availableYears[0] || new Date().getFullYear();
  });

  useEffect(() => {
    if (initialYear && availableYears.includes(initialYear)) {
      setSelectedYear(initialYear);
    } else if (!availableYears.includes(selectedYear) && availableYears.length > 0) {
      setSelectedYear(availableYears[0]);
    }
  }, [initialYear, availableYears, selectedYear]);

  // Archive figée correspondant à l'année sélectionnée
  const activeArchive = useMemo(
    () => annualArchives.find((a) => Number(a.year) === Number(selectedYear)) || null,
    [annualArchives, selectedYear]
  );

  // Calcul temps réel à partir des rapports mensuels
  const liveSummary = useMemo(
    () => computeAnnualSummary(savedReports, selectedYear, resolveAgencyInfo, resolveAgencyGeography),
    [savedReports, selectedYear, resolveAgencyInfo, resolveAgencyGeography]
  );

  // Si l'année est clôturée et qu'il n'y a plus de rapports locaux/Firestore ou que les détails ont été figés,
  // on s'appuie sur l'archive figée si les mois en live sont vides (ou l'utilisateur peut choisir vue Archive vs Live).
  const [preferLiveOverArchive, setPreferLiveOverArchive] = useState(false);

  const summary: AnnualComplianceSummary = useMemo(() => {
    if (activeArchive?.summary && (!preferLiveOverArchive || liveSummary.monthsCount === 0)) {
      return activeArchive.summary;
    }
    return liveSummary;
  }, [activeArchive, preferLiveOverArchive, liveSummary]);

  const hasNewerLiveDataThanArchive = Boolean(
    activeArchive?.summary &&
      liveSummary.monthsCount > (activeArchive.summary.monthsCount || 0)
  );

  // Filtres & tri du tableau agences
  const [agencySearch, setAgencySearch] = useState("");
  const [delegationFilter, setDelegationFilter] = useState("ALL");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [sortField, setSortField] = useState<AgencySortKey>("weightedPctMissing");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [agencyPage, setAgencyPage] = useState(1);
  const AGENCIES_PER_PAGE = 25;

  useEffect(() => {
    setAgencyPage(1);
  }, [agencySearch, delegationFilter, typeFilter, selectedYear]);

  const delegationOptions = useMemo(() => {
    const set = new Set<string>();
    summary.agencies.forEach((a) => {
      if (a.delegation) set.add(a.delegation);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [summary.agencies]);

  const filteredSortedAgencies = useMemo(() => {
    const q = agencySearch.trim().toLowerCase();
    const list = summary.agencies.filter((a) => {
      if (delegationFilter !== "ALL" && a.delegation !== delegationFilter) return false;
      if (typeFilter !== "ALL" && a.type !== typeFilter) return false;
      if (q) {
        const hay = `${a.agence} ${a.nom} ${a.delegation} ${a.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      if (sortField === "agence") {
        const cmp = a.agence.localeCompare(b.agence, undefined, { numeric: true, sensitivity: "base" });
        return sortDir === "asc" ? cmp : -cmp;
      }
      const va = a[sortField] ?? -999999;
      const vb = b[sortField] ?? -999999;
      return sortDir === "asc" ? Number(va) - Number(vb) : Number(vb) - Number(va);
    });
  }, [summary.agencies, agencySearch, delegationFilter, typeFilter, sortField, sortDir]);

  const totalAgencyPages = Math.max(1, Math.ceil(filteredSortedAgencies.length / AGENCIES_PER_PAGE));
  const paginatedAgencies = useMemo(() => {
    const safeP = Math.min(agencyPage, totalAgencyPages);
    const start = (safeP - 1) * AGENCIES_PER_PAGE;
    return filteredSortedAgencies.slice(start, start + AGENCIES_PER_PAGE);
  }, [filteredSortedAgencies, agencyPage, totalAgencyPages]);

  const handleSort = (key: AgencySortKey) => {
    if (sortField === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(key);
      setSortDir(key === "agence" ? "asc" : "desc");
    }
  };

  // Vérifier si les détails nominatifs existent encore en base pour l'année courante
  const hasPurgeableLiveDetails = useMemo(() => {
    return liveSummary.months.some((m) => !m.detailsPurged);
  }, [liveSummary.months]);

  return (
    <div className="space-y-6">
      {/* En-tête Bilan Annuel + Sélecteur d'Année + Actions */}
      <div className="bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950 text-white rounded-3xl p-6 shadow-xl border border-indigo-500/20 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-80 h-80 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30">
                <BarChart3 className="h-3.5 w-3.5" />
                Moyenne &amp; Clôture Annuelle
              </span>
              {activeArchive ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                  <Lock className="h-3 w-3" />
                  Année {selectedYear} Clôturée &amp; Figée
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-400/30">
                  <Calendar className="h-3 w-3" />
                  Exercice {selectedYear} En Cours ({summary.monthsCoverageLabel})
                </span>
              )}
              {activeArchive?.detailsPurgedAt && (
                <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-teal-500/20 text-teal-200 border border-teal-400/30">
                  <ShieldCheck className="h-3 w-3" />
                  INPDP : Détails Purgés
                </span>
              )}
            </div>
            <h2 className="text-2xl font-black tracking-tight">
              Bilan Annuel de Conformité KYC — Exercice {selectedYear}
            </h2>
            <p className="text-xs text-slate-300 max-w-2xl">
              Consolidation pondérée sur l&apos;année complète (Non-Vie, Vie et Combiné), classement annuel des agences et archivage figé indépendant des données nominatives.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Sélecteur d'année */}
            <div className="flex items-center gap-1 bg-white/10 p-1 rounded-xl border border-white/15">
              {availableYears.map((yr) => {
                const isArchived = annualArchives.some((a) => Number(a.year) === yr);
                return (
                  <button
                    key={yr}
                    onClick={() => {
                      setSelectedYear(yr);
                      setPreferLiveOverArchive(false);
                    }}
                    className={cn(
                      "px-3 py-1.5 rounded-lg text-xs font-black transition-all flex items-center gap-1",
                      selectedYear === yr
                        ? "bg-white text-slate-900 shadow-sm"
                        : "text-slate-200 hover:bg-white/10"
                    )}
                  >
                    <span>{yr}</span>
                    {isArchived && <Lock className="h-3 w-3 opacity-70" />}
                  </button>
                );
              })}
            </div>

            <button
              onClick={onRefreshHistory}
              className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/15 transition-all"
              title="Actualiser les données"
            >
              <RefreshCw className={cn("h-4 w-4", isProcessingAction && "animate-spin")} />
            </button>

            <button
              onClick={() => exportAnnualComplianceExcel(summary, activeArchive)}
              disabled={summary.monthsCount === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Excel {selectedYear}</span>
            </button>

            <button
              onClick={() => printAnnualCompliancePdfReport(summary, activeArchive)}
              disabled={summary.monthsCount === 0}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 disabled:opacity-40 text-xs font-bold shadow-md transition-all cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Rapport PDF Comité</span>
            </button>
          </div>
        </div>

        {/* Bandeau d'info si l'archive figée date d'avant un nouveau mois */}
        {hasNewerLiveDataThanArchive && (
          <div className="mt-4 p-3 rounded-2xl bg-amber-500/20 border border-amber-400/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-amber-100">
              <strong>Mise à jour disponible :</strong> {liveSummary.monthsCount} mois enregistrés en direct contre{" "}
              {activeArchive?.summary?.monthsCount} mois dans l&apos;archive figée.
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setPreferLiveOverArchive((v) => !v)}
                className="px-3 py-1 rounded-lg bg-white/15 hover:bg-white/25 font-bold text-white"
              >
                {preferLiveOverArchive ? "Voir l'archive figée" : "Prévisualiser le calcul en direct"}
              </button>
              <button
                onClick={() => onArchiveYear(selectedYear, liveSummary)}
                disabled={isProcessingAction}
                className="px-3 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-black"
              >
                Mettre à jour l&apos;archive figée
              </button>
            </div>
          </div>
        )}
      </div>

      {summary.monthsCount === 0 ? (
        <div className="bg-white dark:bg-slate-900 border-2 border-dashed border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-2">
          <Calendar className="h-10 w-10 text-slate-300 mx-auto" />
          <h3 className="text-base font-bold text-slate-800 dark:text-white">
            Aucun rapprochement enregistré pour {selectedYear}
          </h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Sauvegardez au moins un rapport mensuel (NS et/ou VIE) pour l&apos;année {selectedYear} afin d&apos;afficher les moyennes pondérées et préparer la clôture annuelle.
          </p>
        </div>
      ) : (
        <>
          {/* Cartes KPI Moyennes Pondérées */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Moyenne Pondérée Combinée */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  Moyenne Pondérée Combinée
                </span>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                  {summary.monthsCoverageLabel}
                </span>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-3xl font-black text-emerald-600 dark:text-emerald-400">
                  {summary.weightedCombinedPctExisting}%
                </span>
                {summary.deltaFirstToLastPts !== null && (
                  <span
                    className={cn(
                      "inline-flex items-center gap-0.5 text-xs font-bold",
                      summary.deltaFirstToLastPts >= 0 ? "text-emerald-600" : "text-rose-600"
                    )}
                  >
                    {summary.deltaFirstToLastPts >= 0 ? (
                      <TrendingUp className="h-3.5 w-3.5" />
                    ) : (
                      <TrendingDown className="h-3.5 w-3.5" />
                    )}
                    {summary.deltaFirstToLastPts > 0 ? "+" : ""}
                    {summary.deltaFirstToLastPts} pts
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Moy. simple mensuelle : <strong>{summary.simpleCombinedPctExisting}%</strong> •{" "}
                {summary.firstMonthLabel} → {summary.lastMonthLabel}
              </p>
            </div>

            {/* Non-Vie (NS) */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-blue-600 dark:text-blue-400">
                  Moyenne Non-Vie (NS)
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {summary.nsMonthsCount} mois
                </span>
              </div>
              <div className="text-3xl font-black text-slate-900 dark:text-white">
                {summary.weightedNsPctExisting !== null ? `${summary.weightedNsPctExisting}%` : "—"}
              </div>
              <p className="text-[11px] text-slate-500">
                Moy. écarts NS :{" "}
                <strong className="text-rose-600">
                  {summary.nsAvgMonthlyMissing.toLocaleString("fr-FR")} / mois
                </strong>{" "}
                ({summary.weightedNsPctMissing !== null ? `${summary.weightedNsPctMissing}%` : "—"})
              </p>
            </div>

            {/* Assurance VIE */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">
                  Moyenne Assurance VIE
                </span>
                <span className="text-[10px] font-bold text-slate-400">
                  {summary.vieMonthsCount} mois
                </span>
              </div>
              <div className="text-3xl font-black text-slate-900 dark:text-white">
                {summary.weightedViePctExisting !== null ? `${summary.weightedViePctExisting}%` : "—"}
              </div>
              <p className="text-[11px] text-slate-500">
                Moy. écarts VIE :{" "}
                <strong className="text-rose-600">
                  {summary.vieAvgMonthlyMissing.toLocaleString("fr-FR")} / mois
                </strong>{" "}
                ({summary.weightedViePctMissing !== null ? `${summary.weightedViePctMissing}%` : "—"})
              </p>
            </div>

            {/* Moyenne Mensuelle Écarts & Points Extrêmes */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  Stock Moyen d&apos;Écarts / Mois
                </span>
                <ShieldAlert className="h-4 w-4 text-rose-500" />
              </div>
              <div className="text-3xl font-black text-rose-600 dark:text-rose-400">
                {summary.avgMonthlyMissing.toLocaleString("fr-FR")}
              </div>
              <p className="text-[11px] text-slate-500">
                Sur moy. <strong>{summary.avgMonthlyAdherents.toLocaleString("fr-FR")}</strong> adhérents/mois • Pic :{" "}
                {summary.bestMonth ? `${summary.bestMonth.monthLabel} (${summary.bestMonth.pctExisting}%)` : "—"}
              </p>
            </div>
          </div>

          {/* Graphique Annuel & Panneau Clôture INPDP */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Courbe Annuelle */}
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Courbe de Conformité KYC {selectedYear} vs Moyenne Annuelle Pondérée
                  </h3>
                  <p className="text-xs text-slate-400">
                    La ligne pointillée verte indique la moyenne pondérée annuelle ({summary.weightedCombinedPctExisting}%).
                  </p>
                </div>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={summary.months} margin={{ top: 10, right: 20, left: -10, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="shortLabel" fontSize={11} stroke="#64748b" />
                    <YAxis
                      fontSize={11}
                      stroke="#64748b"
                      unit="%"
                      domain={["auto", 100]}
                    />
                    <RechartsTooltip
                      formatter={(val: any, name: any) => [`${val}%`, name]}
                      labelFormatter={(lbl, payload) => payload?.[0]?.payload?.monthLabel || lbl}
                      contentStyle={{
                        fontSize: 11,
                        borderRadius: 12,
                        border: "1px solid #cbd5e1",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <ReferenceLine
                      y={summary.weightedCombinedPctExisting}
                      stroke="#10b981"
                      strokeDasharray="5 5"
                      strokeWidth={2}
                      label={{
                        value: `Moy. ${selectedYear}: ${summary.weightedCombinedPctExisting}%`,
                        position: "insideTopRight",
                        fill: "#059669",
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                    <Line
                      type="monotone"
                      name="Combiné %"
                      dataKey="combinedPctExisting"
                      stroke="#7c3aed"
                      strokeWidth={3}
                      dot={{ r: 4 }}
                      activeDot={{ r: 6 }}
                    />
                    <Line
                      type="monotone"
                      name="Non-Vie (NS) %"
                      dataKey="nsPctExisting"
                      stroke="#2563eb"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                    <Line
                      type="monotone"
                      name="Assurance VIE %"
                      dataKey="viePctExisting"
                      stroke="#10b981"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      connectNulls
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Clôture Annuelle & Rétention INPDP */}
            <div className="lg:col-span-4 bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600">
                    <Archive className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Archivage Figé &amp; INPDP ({selectedYear})
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Collection <code className="font-mono">regtoolsAnnualReports/{selectedYear}</code>
                    </p>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700 text-xs space-y-1.5">
                  <div className="flex items-start gap-2">
                    <Info className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                    <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                      <strong>Moyenne pondérée :</strong> calculée par{" "}
                      <code className="text-[10px] bg-slate-200/60 dark:bg-slate-900 px-1 rounded">
                        Σ Conformes / Σ Total
                      </code>{" "}
                      pour refléter le poids réel de chaque mois (et non une moyenne simple biaisée).
                    </p>
                  </div>
                  <p className="text-[11px] text-slate-500 pl-6">
                    L&apos;archive annuelle ne contient <strong>aucun nom ni CIN client</strong> : uniquement les totaux, taux et statistiques par agence.
                  </p>
                </div>

                {activeArchive ? (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 text-xs space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>Exercice {selectedYear} clôturé et figé</span>
                    </div>
                    <p className="text-[11px] text-emerald-700/80 dark:text-emerald-300/80">
                      Le {new Date(activeArchive.closedAt).toLocaleDateString("fr-FR")} par{" "}
                      <strong>{activeArchive.closedByName || activeArchive.closedByEmail}</strong>.
                    </p>
                    {activeArchive.detailsPurgedAt && (
                      <p className="text-[11px] text-teal-700 dark:text-teal-300 font-semibold pt-1">
                        ✓ Détails nominatifs purgés le{" "}
                        {new Date(activeArchive.detailsPurgedAt).toLocaleDateString("fr-FR")} (
                        {activeArchive.purgedChunksCount ?? 0} lot(s)).
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300">
                    Cet exercice n&apos;est pas encore clôturé. Vous pourrez le figer dès la sauvegarde de Décembre {selectedYear} (ou dès maintenant comme point d&apos;étape).
                  </div>
                )}
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                {!activeArchive ? (
                  <button
                    onClick={() => onArchiveYear(selectedYear, liveSummary)}
                    disabled={isProcessingAction || liveSummary.monthsCount === 0}
                    className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer"
                  >
                    <Lock className="h-4 w-4" />
                    <span>Clôturer et Figer l&apos;Année {selectedYear}</span>
                  </button>
                ) : (
                  <div className="space-y-2">
                    <div className="flex gap-2">
                      <button
                        onClick={() => onArchiveYear(selectedYear, liveSummary)}
                        disabled={isProcessingAction || liveSummary.monthsCount === 0}
                        className="flex-1 py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                        title="Recalculer et mettre à jour l'archive figée avec les mois en base"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        <span>Recalculer</span>
                      </button>
                      {onReopenYear && (
                        <button
                          onClick={() => onReopenYear(selectedYear)}
                          disabled={isProcessingAction}
                          className="py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                          title="Supprimer le verrou d'archive (sans toucher aux rapports mensuels)"
                        >
                          <Unlock className="h-3.5 w-3.5" />
                          <span>Déverrouiller</span>
                        </button>
                      )}
                    </div>

                    {hasPurgeableLiveDetails && (
                      <button
                        onClick={() => onPurgeYearDetails(selectedYear, liveSummary)}
                        disabled={isProcessingAction}
                        className="w-full py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 hover:bg-rose-600 text-rose-700 hover:text-white dark:bg-rose-950/30 dark:text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Purger détails nominatifs {selectedYear} (INPDP)</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Tableau des 12 mois */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between flex-wrap gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Récapitulatif Mois par Mois — {selectedYear}
                </h3>
                <p className="text-xs text-slate-400">
                  Comparatif détaillé Non-Vie (NS), Assurance VIE et Combiné avec ligne de moyenne annuelle pondérée.
                </p>
              </div>
              <span className="text-xs font-bold text-slate-500">
                {summary.monthsCount} mois consolidé(s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-3">Mois</th>
                    <th className="p-3 text-right text-blue-600">Vol. NS</th>
                    <th className="p-3 text-right text-blue-600">Écarts NS</th>
                    <th className="p-3 text-right text-blue-600">Taux NS</th>
                    <th className="p-3 text-right text-purple-600">Vol. VIE</th>
                    <th className="p-3 text-right text-purple-600">Écarts VIE</th>
                    <th className="p-3 text-right text-purple-600">Taux VIE</th>
                    <th className="p-3 text-right">Total Combiné</th>
                    <th className="p-3 text-right">Écarts Combiné</th>
                    <th className="p-3 text-right text-emerald-600">Conformité %</th>
                    <th className="p-3 text-center">Détails</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {summary.months.map((m) => (
                    <tr
                      key={m.baseMonthKey}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="p-3 font-bold text-slate-900 dark:text-white whitespace-nowrap">
                        {m.monthLabel}
                      </td>
                      <td className="p-3 text-right font-mono">
                        {m.hasNs ? m.nsTotal.toLocaleString("fr-FR") : "—"}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-600">
                        {m.hasNs ? m.nsMissing.toLocaleString("fr-FR") : "—"}
                      </td>
                      <td className="p-3 text-right font-bold">
                        {m.nsPctExisting !== null ? `${m.nsPctExisting}%` : "—"}
                      </td>
                      <td className="p-3 text-right font-mono">
                        {m.hasVie ? m.vieTotal.toLocaleString("fr-FR") : "—"}
                      </td>
                      <td className="p-3 text-right font-mono text-rose-600">
                        {m.hasVie ? m.vieMissing.toLocaleString("fr-FR") : "—"}
                      </td>
                      <td className="p-3 text-right font-bold">
                        {m.viePctExisting !== null ? `${m.viePctExisting}%` : "—"}
                      </td>
                      <td className="p-3 text-right font-mono font-semibold">
                        {m.combinedTotal.toLocaleString("fr-FR")}
                      </td>
                      <td className="p-3 text-right font-mono font-bold text-rose-600">
                        {m.combinedMissing.toLocaleString("fr-FR")}
                      </td>
                      <td className="p-3 text-right">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[11px] font-black",
                            m.combinedPctExisting >= 98
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                              : m.combinedPctExisting >= 95
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                                : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                          )}
                        >
                          {m.combinedPctExisting}%
                        </span>
                      </td>
                      <td className="p-3 text-center">
                        {m.detailsPurged ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300">
                            Purgés INPDP
                          </span>
                        ) : (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            Complets
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {/* Ligne Moyenne Pondérée Annuelle */}
                  <tr className="bg-blue-50/70 dark:bg-blue-950/30 font-black border-t-2 border-blue-200 dark:border-blue-800">
                    <td className="p-3 text-blue-900 dark:text-blue-200">
                      MOYENNE / PONDÉRÉ {selectedYear}
                    </td>
                    <td className="p-3 text-right font-mono">
                      {summary.nsMonthsCount > 0
                        ? Math.round(summary.nsCumulativeAdherents / summary.nsMonthsCount).toLocaleString("fr-FR")
                        : "—"}
                    </td>
                    <td className="p-3 text-right font-mono text-rose-600">
                      {summary.nsMonthsCount > 0 ? summary.nsAvgMonthlyMissing.toLocaleString("fr-FR") : "—"}
                    </td>
                    <td className="p-3 text-right text-blue-700 dark:text-blue-300">
                      {summary.weightedNsPctExisting !== null ? `${summary.weightedNsPctExisting}%` : "—"}
                    </td>
                    <td className="p-3 text-right font-mono">
                      {summary.vieMonthsCount > 0
                        ? Math.round(summary.vieCumulativeAdherents / summary.vieMonthsCount).toLocaleString("fr-FR")
                        : "—"}
                    </td>
                    <td className="p-3 text-right font-mono text-rose-600">
                      {summary.vieMonthsCount > 0 ? summary.vieAvgMonthlyMissing.toLocaleString("fr-FR") : "—"}
                    </td>
                    <td className="p-3 text-right text-purple-700 dark:text-purple-300">
                      {summary.weightedViePctExisting !== null ? `${summary.weightedViePctExisting}%` : "—"}
                    </td>
                    <td className="p-3 text-right font-mono">
                      {summary.avgMonthlyAdherents.toLocaleString("fr-FR")} / m
                    </td>
                    <td className="p-3 text-right font-mono text-rose-600">
                      {summary.avgMonthlyMissing.toLocaleString("fr-FR")} / m
                    </td>
                    <td className="p-3 text-right text-emerald-700 dark:text-emerald-300">
                      {summary.weightedCombinedPctExisting}%
                    </td>
                    <td className="p-3 text-center text-[10px] text-slate-500">
                      {summary.monthsCoverageLabel}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* Synthèse par Délégation Régionale */}
          {summary.delegations.length > 0 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/70 dark:border-slate-800 shadow-sm space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Synthèse Annuelle Pondérée par Délégation Régionale ({selectedYear})
                </h3>
                <p className="text-xs text-slate-400">
                  Taux annuel d&apos;absence et de présence KYC pondéré par délégation sur les {summary.monthsCount} mois.
                </p>
              </div>
              <div className="h-[230px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.delegations}
                    layout="vertical"
                    margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                    <XAxis type="number" fontSize={10} stroke="#64748b" unit="%" />
                    <YAxis dataKey="name" type="category" width={110} fontSize={10} stroke="#475569" />
                    <RechartsTooltip
                      formatter={(val: any) => [`${val}% d'absence pondérée`, "Absence Annuelle"]}
                      contentStyle={{ fontSize: 11, borderRadius: 10 }}
                    />
                    <Bar dataKey="weightedPctMissing" radius={[0, 6, 6, 0]} barSize={14}>
                      {summary.delegations.map((d, i) => (
                        <Cell
                          key={`ann-del-${i}`}
                          fill={d.weightedPctMissing > 10 ? "#ef4444" : d.weightedPctMissing > 4 ? "#f59e0b" : "#10b981"}
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Classement Annuel Consolidé des Agences */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-sm overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Bilan Annuel Consolidé par Agence / Gestionnaire ({filteredSortedAgencies.length})
                </h3>
                <p className="text-xs text-slate-400">
                  Moyennes mensuelles et taux pondérés calculés sur la présence effective de chaque agence en {selectedYear}.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={agencySearch}
                    onChange={(e) => setAgencySearch(e.target.value)}
                    placeholder="Code, nom ou délégation..."
                    className="pl-8 pr-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="ALL">Tous types</option>
                  <option value="Agence">Agence</option>
                  <option value="Succursale">Succursale</option>
                  <option value="Courtier">Courtier</option>
                  <option value="Siège">Siège</option>
                </select>
                <select
                  value={delegationFilter}
                  onChange={(e) => setDelegationFilter(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                >
                  <option value="ALL">Toutes délégations</option>
                  {delegationOptions.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="p-3 cursor-pointer" onClick={() => handleSort("agence")}>
                      Code / Agence
                    </th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Délégation</th>
                    <th className="p-3 text-center cursor-pointer" onClick={() => handleSort("monthsPresent")}>
                      Mois
                    </th>
                    <th className="p-3 text-right cursor-pointer" onClick={() => handleSort("avgMonthlyTotal")}>
                      Moy. Adhérents/m
                    </th>
                    <th className="p-3 text-right cursor-pointer" onClick={() => handleSort("avgMonthlyMissing")}>
                      Moy. Écarts/m
                    </th>
                    <th className="p-3 text-right cursor-pointer" onClick={() => handleSort("weightedPctExisting")}>
                      Conformité Pondérée
                    </th>
                    <th className="p-3 text-right cursor-pointer" onClick={() => handleSort("weightedPctMissing")}>
                      Absence Pondérée
                    </th>
                    <th className="p-3 text-right cursor-pointer" onClick={() => handleSort("trendDeltaPts")}>
                      Évolution {selectedYear}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {paginatedAgencies.map((ag) => (
                    <tr key={ag.agence} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3">
                        <div className="font-bold text-slate-900 dark:text-white">{ag.agence}</div>
                        <div className="text-[11px] text-slate-500">{ag.nom}</div>
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{ag.type}</td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{ag.delegation}</td>
                      <td className="p-3 text-center font-mono">{ag.monthsPresent}</td>
                      <td className="p-3 text-right font-mono">{ag.avgMonthlyTotal.toLocaleString("fr-FR")}</td>
                      <td className="p-3 text-right font-mono font-bold text-rose-600">
                        {ag.avgMonthlyMissing.toLocaleString("fr-FR")}
                      </td>
                      <td className="p-3 text-right font-bold text-emerald-600">
                        {ag.weightedPctExisting}%
                      </td>
                      <td className="p-3 text-right">
                        <span
                          className={cn(
                            "px-2 py-0.5 rounded-full text-[11px] font-black",
                            ag.weightedPctMissing > 10
                              ? "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300"
                              : ag.weightedPctMissing > 3
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300"
                                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                          )}
                        >
                          {ag.weightedPctMissing}%
                        </span>
                      </td>
                      <td className="p-3 text-right font-bold">
                        {ag.trendDeltaPts !== null ? (
                          <span className={ag.trendDeltaPts >= 0 ? "text-emerald-600" : "text-rose-600"}>
                            {ag.trendDeltaPts > 0 ? `+${ag.trendDeltaPts}` : ag.trendDeltaPts} pts
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                  {paginatedAgencies.length === 0 && (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-400 italic">
                        Aucune agence trouvée pour ces critères.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {totalAgencyPages > 1 && (
              <div className="flex items-center justify-between p-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400 font-bold">
                  Page {Math.min(agencyPage, totalAgencyPages)} sur {totalAgencyPages} (
                  {filteredSortedAgencies.length} agences)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    disabled={agencyPage <= 1}
                    onClick={() => setAgencyPage((p) => Math.max(1, p - 1))}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 flex items-center gap-1 font-bold"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Précédent
                  </button>
                  <button
                    disabled={agencyPage >= totalAgencyPages}
                    onClick={() => setAgencyPage((p) => Math.min(totalAgencyPages, p + 1))}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 disabled:opacity-40 flex items-center gap-1 font-bold"
                  >
                    Suivant <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
