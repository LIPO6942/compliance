"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  BookOpen,
  ShieldAlert,
  FileText,
  Bell,
  StickyNote,
  Compass,
  ArrowRight,
  Command,
  CornerDownLeft,
  X,
  Layers,
  Sparkles
} from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useRegulatoryWatch } from "@/contexts/RegulatoryWatchContext";
import { useRiskMapping } from "@/contexts/RiskMappingContext";
import { useDocuments } from "@/contexts/DocumentsContext";
import { useIdentifiedRegulations } from "@/contexts/IdentifiedRegulationsContext";
import { useMemos } from "@/contexts/MemoContext";

interface SearchResultItem {
  id: string;
  category: "Navigation" | "Veille Réglementaire" | "Risques ABR" | "Documents" | "Alertes" | "Mémos";
  title: string;
  subtitle: string;
  href: string;
  badge?: string;
  icon: any;
}

const STATIC_ROUTES: SearchResultItem[] = [
  { id: "nav-dash", category: "Navigation", title: "Tableau de Bord Général", subtitle: "Indicateurs clés, santé conformité 360°, météo réglementaire", href: "/dashboard", icon: Compass },
  { id: "nav-plan", category: "Navigation", title: "Plan d'Organisation & Processus", subtitle: "Workflows de Conformité, organigramme, RACI", href: "/plan", icon: Compass },
  { id: "nav-eco", category: "Navigation", title: "Cartographie des Acteurs", subtitle: "Écosystème institutionnel et relations d'affaires", href: "/ecosystem", icon: Compass },
  { id: "nav-watch", category: "Navigation", title: "Assistance Conformité IA", subtitle: "Analyse cognitive de textes juridiques et mots-clés", href: "/regulatory-watch", icon: Sparkles },
  { id: "nav-reg-watch", category: "Navigation", title: "Registre de Veille Réglementaire", subtitle: "Textes officiels, statut d'application, documents et contrôles liés", href: "/non-conformite?tab=registre-veille", icon: BookOpen },
  { id: "nav-risk", category: "Navigation", title: "Matrice & Cartographie des Risques", subtitle: "Tableau ABR, plan d'actions, dispositif de maîtrise des risques (DMR)", href: "/risk-mapping", icon: ShieldAlert },
  { id: "nav-docs", category: "Navigation", title: "Gestion Documentaire & Preuves", subtitle: "Piste d'audit, procédures, politiques et attestations", href: "/documents", icon: FileText },
  { id: "nav-alerts", category: "Navigation", title: "Centre d'Alertes Conformité", subtitle: "Notifications Flash JORT / CGA et alertes prioritaires", href: "/alerts", icon: Bell },
  { id: "nav-regtools", category: "Navigation", title: "Rapprochement Clients RegTools", subtitle: "Détection des écarts de fiches KYC, suivi multi-mois et cross-filtrage CNLCT", href: "/regtools-diff", icon: Layers },
  { id: "nav-recette", category: "Navigation", title: "Cahier de Recette RegTools", subtitle: "Scénarios de test et validation fonctionnelle", href: "/cahier-recette", icon: Layers },
  { id: "nav-ctrl", category: "Navigation", title: "Contrôle & Suivi Opérationnel", subtitle: "Points de contrôle permanents et périodiques", href: "/controle-suivi", icon: Layers },
  { id: "nav-non-conf", category: "Navigation", title: "Gestion des Non-Conformités", subtitle: "Fiches d'incidents, plans de remédiation et registre de veille", href: "/non-conformite", icon: ShieldAlert },
  { id: "nav-training", category: "Navigation", title: "Formations & Sensibilisation", subtitle: "Modules LCB-FT et évaluation des collaborateurs", href: "/training", icon: Compass },
  { id: "nav-reports", category: "Navigation", title: "Rapports & Reporting Réglementaire", subtitle: "Exports d'audit et synthèses pour les autorités", href: "/reports", icon: FileText },
];

export const GlobalCommandSearch: React.FC = () => {
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const router = useRouter();

  // Contexts
  const { items: watchItems } = useRegulatoryWatch();
  const { risks } = useRiskMapping();
  const { documents } = useDocuments();
  const { identifiedRegulations } = useIdentifiedRegulations();
  const { memos } = useMemos();

  // Écouteur global pour Ctrl+K / Cmd+K
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsOpen((prev) => !prev);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Événement personnalisé pour ouvrir la recherche depuis un bouton du header
  useEffect(() => {
    const handleOpenEvent = () => setIsOpen(true);
    window.addEventListener("open-global-search", handleOpenEvent);
    return () => window.removeEventListener("open-global-search", handleOpenEvent);
  }, []);

  // Agrégation et filtrage des résultats
  const results: SearchResultItem[] = useMemo(() => {
    const q = query.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    if (!q) {
      // Afficher les raccourcis prioritaires par défaut
      return STATIC_ROUTES.slice(0, 8);
    }

    const matched: SearchResultItem[] = [];

    // 1. Navigation
    STATIC_ROUTES.forEach((route) => {
      const match =
        route.title.toLowerCase().includes(q) ||
        route.subtitle.toLowerCase().includes(q);
      if (match) matched.push(route);
    });

    // 2. Veille Réglementaire
    (watchItems || []).forEach((item) => {
      const titleN = (item.title || "").toLowerCase();
      const refN = (item.reference || "").toLowerCase();
      const domN = (item.domain || "").toLowerCase();
      const descN = (item.summary || "").toLowerCase();

      if (titleN.includes(q) || refN.includes(q) || domN.includes(q) || descN.includes(q)) {
        matched.push({
          id: `watch-${item.id}`,
          category: "Veille Réglementaire",
          title: item.title,
          subtitle: `${item.reference ? `Réf: ${item.reference} • ` : ""}${item.domain || "Général"} • Statut : ${item.status}`,
          href: "/non-conformite?tab=registre-veille",
          badge: item.impactLevel || item.status,
          icon: BookOpen,
        });
      }
    });

    // 3. Risques ABR
    (risks || []).forEach((risk) => {
      const descN = (risk.riskDescription || "").toLowerCase();
      const deptN = (risk.department || "").toLowerCase();
      const catN = (risk.category || "").toLowerCase();

      if (descN.includes(q) || deptN.includes(q) || catN.includes(q)) {
        matched.push({
          id: `risk-${risk.id}`,
          category: "Risques ABR",
          title: risk.riskDescription,
          subtitle: `${risk.department || "Direction"} • Catégorie : ${risk.category || "Générale"} • Probabilité : ${risk.probabilite}/4`,
          href: "/risk-mapping",
          badge: risk.riskLevel || "Modéré",
          icon: ShieldAlert,
        });
      }
    });

    // 4. Documents de Preuve
    (documents || []).forEach((doc) => {
      const nameN = (doc.name || "").toLowerCase();
      const typeN = (doc.type || "").toLowerCase();
      const ownerN = (doc.owner || "").toLowerCase();

      if (nameN.includes(q) || typeN.includes(q) || ownerN.includes(q)) {
        matched.push({
          id: `doc-${doc.id}`,
          category: "Documents",
          title: doc.name,
          subtitle: `Type: ${doc.type} • Version: ${doc.version} • Propriétaire: ${doc.owner}`,
          href: "/documents",
          badge: doc.status,
          icon: FileText,
        });
      }
    });

    // 5. Alertes Réglementaires
    (identifiedRegulations || []).forEach((alert) => {
      const titleN = (alert.title || "").toLowerCase();
      const srcN = (alert.source || "").toLowerCase();
      const sumN = (alert.summary || "").toLowerCase();

      if (titleN.includes(q) || srcN.includes(q) || sumN.includes(q)) {
        matched.push({
          id: `alert-${alert.id}`,
          category: "Alertes",
          title: alert.title,
          subtitle: `Source: ${alert.source} • Publié le: ${alert.publicationDate || "Récemment"}`,
          href: "/alerts",
          badge: alert.criticality || "Haute",
          icon: Bell,
        });
      }
    });

    // 6. Mémos Intelligents
    (memos || []).forEach((memo) => {
      const titleN = (memo.title || "").toLowerCase();
      const contN = (memo.content || "").toLowerCase();
      const secN = (memo.associatedSectionLabel || "").toLowerCase();

      if (titleN.includes(q) || contN.includes(q) || secN.includes(q)) {
        matched.push({
          id: `memo-${memo.id}`,
          category: "Mémos",
          title: memo.title,
          subtitle: `Section : ${memo.associatedSectionLabel} • Auteur : ${memo.authorName || "Équipe"}`,
          href: memo.associatedSectionHref || "/dashboard",
          badge: memo.priority,
          icon: StickyNote,
        });
      }
    });

    return matched.slice(0, 25);
  }, [query, watchItems, risks, documents, identifiedRegulations, memos]);

  // Réinitialiser la sélection lors du changement de requête
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Navigation clavier
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev < results.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) => (prev > 0 ? prev - 1 : results.length - 1));
    } else if (e.key === "Enter" && results[selectedIndex]) {
      e.preventDefault();
      handleSelect(results[selectedIndex]);
    }
  };

  const handleSelect = (item: SearchResultItem) => {
    setIsOpen(false);
    setQuery("");
    router.push(item.href);
  };

  return (
    <Dialog open={isOpen} onOpenChange={setIsOpen}>
      <DialogContent className="max-w-2xl p-0 gap-0 overflow-hidden bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl">
        {/* En-tête de recherche */}
        <div className="flex items-center px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 gap-3">
          <Search className="h-5 w-5 text-indigo-500" />
          <input
            autoFocus
            type="text"
            placeholder="Rechercher une loi, un risque, un document, une alerte, un mémo ou une page..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            className="flex-1 bg-transparent border-none outline-hidden text-sm font-medium text-slate-900 dark:text-white placeholder:text-slate-400"
          />
          <kbd className="hidden sm:inline-flex items-center gap-0.5 px-2 py-0.5 text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-md">
            Échap
          </kbd>
        </div>

        {/* Liste des résultats */}
        <div className="max-h-[380px] overflow-y-auto p-2 divide-y divide-slate-50 dark:divide-slate-800/40">
          {results.length > 0 ? (
            results.map((item, index) => {
              const Icon = item.icon;
              const isSelected = index === selectedIndex;
              return (
                <div
                  key={`${item.category}_${item.id}_${index}`}
                  onClick={() => handleSelect(item)}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={cn(
                    "flex items-center justify-between p-3 rounded-2xl cursor-pointer transition-all gap-3",
                    isSelected
                      ? "bg-indigo-50 dark:bg-indigo-950/40 text-indigo-900 dark:text-indigo-200"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300"
                  )}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={cn(
                        "p-2 rounded-xl shrink-0 transition-colors",
                        isSelected
                          ? "bg-indigo-600 text-white shadow-md shadow-indigo-500/20"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500"
                      )}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-wider text-indigo-500/80">
                          {item.category}
                        </span>
                        {item.badge && (
                          <Badge
                            variant="outline"
                            className="text-[9px] font-bold px-1.5 py-0 border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-300"
                          >
                            {item.badge}
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.subtitle}
                      </p>
                    </div>
                  </div>

                  <ArrowRight
                    className={cn(
                      "h-4 w-4 shrink-0 transition-transform",
                      isSelected
                        ? "text-indigo-600 translate-x-0.5 opacity-100"
                        : "text-slate-300 opacity-0"
                    )}
                  />
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center space-y-2">
              <Search className="h-8 w-8 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-500">
                Aucun résultat pour "{query}"
              </p>
              <p className="text-[10px] text-slate-400">
                Essayez un autre mot-clé (ex: "Circulaire", "Loi", "KYC", "Sinistre", "CTAF", "DMR").
              </p>
            </div>
          )}
        </div>

        {/* Pied de page du menu commande */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800 text-[10px] text-slate-400 font-bold">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border rounded shadow-2xs font-mono">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border rounded shadow-2xs font-mono">↓</kbd>
              Naviguer
            </span>
            <span className="flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-white dark:bg-slate-800 border rounded shadow-2xs font-mono">↵</kbd>
              Ouvrir
            </span>
          </div>
          <span>
            {results.length} résultat{results.length > 1 ? "s" : ""}
          </span>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export const GlobalSearchTrigger: React.FC = () => {
  const handleClick = () => {
    window.dispatchEvent(new CustomEvent("open-global-search"));
  };

  return (
    <button
      onClick={handleClick}
      className="hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition-all text-xs font-medium shadow-2xs"
      title="Recherche globale rapide (Ctrl + K)"
    >
      <Search className="h-3.5 w-3.5 text-indigo-500" />
      <span className="text-slate-400">Rechercher...</span>
      <kbd className="inline-flex items-center gap-0.5 text-[9px] font-black px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500">
        Ctrl K
      </kbd>
    </button>
  );
};
