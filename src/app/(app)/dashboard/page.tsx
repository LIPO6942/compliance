"use client";

import * as React from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ArrowRight, Bell, BookmarkPlus, FileText, FolderPlus, ShieldAlert, Users, Target, Lightbulb, Activity, HelpCircle, Map as LucideMapIcon, Newspaper, RefreshCw, History, PlusCircle, Workflow, TrendingUp, TrendingDown, ShieldCheck, BrainCircuit, CheckCircle2, AlertCircle, X, Zap, ChevronDown, Award, ClipboardEdit, PenLine, Languages, Globe, ExternalLink, Search as SearchIcon, BarChart3, Lock } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip as RechartsTooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, CartesianGrid, Legend } from 'recharts';
import { db, isFirebaseConfigured } from "@/lib/firebase";
import { getAgencyGeography } from "@/data/agencyGeography";
import {
  compareMonthKeysDesc,
  computeAnnualSummary,
  extractAvailableYears,
  getReportYear,
  parseMonthKeyParts,
  stripPortfolioSuffix,
  type AnnualArchiveRecord,
} from "@/lib/regtoolsAnnual";
import { COUNTRIES_DATA, computeCountryRisk } from "@/data/countriesData";
import { usePlanData } from "@/contexts/PlanDataContext";
import { useDocuments } from "@/contexts/DocumentsContext";
import { useDocumentTypes } from "@/contexts/DocumentTypesContext";
import { useIdentifiedRegulations } from "@/contexts/IdentifiedRegulationsContext";
import { useMatrixConfig } from "@/contexts/MatrixConfigContext";
import { parseCountryListMatrixNotes, resolveCountryMatrixNames, type CountryListMatrixNote } from "@/lib/country-list-notes";
import { JORT_RETENTION_DAYS, isTakafulOnlyInsuranceText, isWithinJortRetentionWindow } from "@/lib/compliance-text-filters";
import type { RiskMappingItem, ActivityItem, ComplianceTask, ActionItem, NewsItem, JortArticleFullTextResult } from "@/types/compliance";
import { useRouter } from "next/navigation";
import { Logo } from "@/components/icons/Logo";
import { useNews } from "@/contexts/NewsContext";
import { useRegulatoryWatch } from "@/contexts/RegulatoryWatchContext";
import { Badge } from "@/components/ui/badge";
import { format, parseISO, differenceInDays, isBefore, startOfDay } from "date-fns";
import { fr } from "date-fns/locale";
import { useRiskMapping } from "@/contexts/RiskMappingContext";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useTimeline } from "@/contexts/TimelineContext";
import { TimelineCard } from "@/components/timeline/TimelineCard";
import { continueJortArticleFullTextAction, getJortArticleFullTextAction, summarizeNewsAction, translateJortArticleAction } from "./actions";
import { buildJortResultFromCursorClient, runJortReconstructionStep } from "@/lib/jort-reconstructor-core";
import { useToast } from "@/hooks/use-toast";
import { Sparkles, Calendar as CalendarIcon, Check, Clock, ChevronLeft, ChevronRight, Copy } from "lucide-react";
import { useUser } from "@/contexts/UserContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { CreateActionAndDeadlineModal, type ComplianceActionPrefill } from "@/components/non-conformite/CreateActionAndDeadlineModal";

const complianceStatusBaseColors = {
  conforme: "#10b981", // emerald-500
  enCours: "#f59e0b",  // amber-500
  nonConforme: "#ef4444", // rose-500
  aucuneDonnee: "#94a3b8", // slate-400
};

export default function DashboardPage() {
  const { planData, activeWorkflows, workflowDataStatus } = usePlanData();
  const { documents, dataStatus: documentsDataStatus, addDocument } = useDocuments();
  const { documentTypes } = useDocumentTypes();
  const { identifiedRegulations, createAlertFromNewsItem } = useIdentifiedRegulations();
  const { risks, dataStatus: riskDataStatus, editRisk } = useRiskMapping();
  const { overrides: matrixOverrides, baselineOverrides, updateOverride, loading: matrixConfigLoading } = useMatrixConfig();
  const [savingCountryListKey, setSavingCountryListKey] = React.useState<string | null>(null);
  const [countryListNoteDialogItem, setCountryListNoteDialogItem] = React.useState<NewsItem | null>(null);
  const [isCountryListNoteDialogOpen, setIsCountryListNoteDialogOpen] = React.useState(false);
  const [isJortModalOpen, setIsJortModalOpen] = React.useState(false);
  const [selectedJortItem, setSelectedJortItem] = React.useState<NewsItem | null>(null);
  const [jortArticleLoading, setJortArticleLoading] = React.useState(false);
  const [jortArticleContinuing, setJortArticleContinuing] = React.useState(false);
  const [jortArticleData, setJortArticleData] = React.useState<JortArticleFullTextResult | null>(null);
  const [jortViewMode, setJortViewMode] = React.useState<'original' | 'fr'>('original');
  const [jortTranslating, setJortTranslating] = React.useState(false);
  const [jortCopied, setJortCopied] = React.useState(false);
  const jortArticleCacheRef = React.useRef<Record<string, JortArticleFullTextResult>>({});
  const jortModalReqIdRef = React.useRef(0);
  const jortViewModeRef = React.useRef<'original' | 'fr'>('original');
  const [selectedCountryListNames, setSelectedCountryListNames] = React.useState<string[]>([]);
  const [isMobileFlashActionsOpen, setIsMobileFlashActionsOpen] = React.useState(false);

  // Utilités pour le cycle des points d'action (idempotent avec risk-mapping/page)
  const cycleActionStatus = (s: number): 0 | 33 | 66 | 100 => {
    if (s === 0) return 33;
    if (s === 33) return 66;
    if (s === 66) return 100;
    return 0;
  };

  const actionStatusConfig: Record<number, { label: string; short: string; color: string; bg: string; border: string }> = {
    0: { label: 'Non initié', short: '0%', color: 'text-slate-500', bg: 'bg-slate-100 dark:bg-slate-800', border: 'border-slate-200 dark:border-slate-700' },
    33: { label: 'Initié', short: '33%', color: 'text-blue-600', bg: 'bg-blue-50 dark:bg-blue-900/30', border: 'border-blue-200 dark:border-blue-800' },
    66: { label: 'En cours', short: '66%', color: 'text-orange-600', bg: 'bg-orange-50 dark:bg-orange-900/30', border: 'border-orange-200 dark:border-orange-800' },
    100: { label: 'Réalisé', short: '100%', color: 'text-emerald-600', bg: 'bg-emerald-50 dark:bg-emerald-900/30', border: 'border-emerald-200 dark:border-emerald-800' },
  };
  const { news, loading: newsLoading, diagnostics, refetchNews, dismissNewsItem } = useNews();
  const { prepareDraftFromNews } = useRegulatoryWatch();
  const { events: timelineEvents, toggleValidation, prolongEvent, validateWithEvidence } = useTimeline();
  const { user } = useUser();
  const [isLoading, setIsLoading] = React.useState(true);
  const router = useRouter();

  const [activeTasksCount, setActiveTasksCount] = React.useState(0);
  const [overdueTasksCount, setOverdueTasksCount] = React.useState(0);
  const [overallCompliancePercentage, setOverallCompliancePercentage] = React.useState(0);
  const [complianceStatusData, setComplianceStatusData] = React.useState<any[]>([]);
  const [taskProgressData, setTaskProgressData] = React.useState<any[]>([]);
  const [newAlertsCount, setNewAlertsCount] = React.useState(0);
  const [lastActions, setLastActions] = React.useState<any[]>([]);
  const [newsSummary, setNewsSummary] = React.useState<string | null>(null);
  const [isSummarizing, setIsSummarizing] = React.useState(false);
  const [isBriefingExpanded, setIsBriefingExpanded] = React.useState(true);
  const [newsFilter, setNewsFilter] = React.useState<'all' | 'tunisia' | 'intl' | 'jort'>('all');
  const [showOriginalTitle, setShowOriginalTitle] = React.useState(false);
  const [isNewsModalOpen, setIsNewsModalOpen] = React.useState(false);
  const [newsModalSearch, setNewsModalSearch] = React.useState('');

  // Helper : Identifier les textes concernant le secteur des assurances (hors textes Takaful seuls)
  const isInsuranceItem = React.useCallback((item: NewsItem) => {
    const rawFullText = [
      item.title,
      item.description,
      item.originalTitle,
      item.originalDescription,
      item.jortMeta?.sectionHeading,
      ...(item.jortMeta?.keyClauses || []),
    ].filter(Boolean).join(' ');
    if (isTakafulOnlyInsuranceText(rawFullText)) return false;
    if (item.sector === 'assurance') return true;
    if (item.source === 'CGA' || item.flashType === 'CGA') return true;
    const text = (item.title + " " + (item.description || ""))
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[أإآ]/g, 'ا')
      .replace(/ى/g, 'ي');
    const hasSectorContext = /(compagnie|entreprise|societe|code|comite general|secteur|prime|police|intermediaire)s?\s+(?:d['’]|des\s+)assurances?|reassurance|réassurance|bancassurance|مؤسسات التامين|شركات التامين|مجلة التامين|اقساط التامين/.test(text);
    if (!hasSectorContext && /(caisse nationale d['’]assurance maladie|assurance maladie|\bcnam\b|assurance[- ]qualit|التامين علي المرض|الصندوق الوطني للتامين علي المرض|ضمان الجودة)/.test(text)) {
      return false;
    }
    return (
      hasSectorContext ||
      text.includes('assurance') ||
      text.includes('assurances') ||
      text.includes('assureur') ||
      text.includes('assureurs') ||
      text.includes('cga') ||
      text.includes('mae') ||
      text.includes('bancassurance') ||
      text.includes('banque-assurance') ||
      text.includes('تامين') ||
      text.includes('التامين') ||
      text.includes('مؤمن') ||
      text.includes('تامينات') ||
      text.includes('ضحايا حوادث المرور')
    );
  }, []);

  // Helper : Détecter si un texte concerne UNIQUEMENT les banques (sans lien avec l'assurance)
  // RÈGLE : Si ça concerne la BCT pour les assurances, ce n'est PAS exclu (on l'affiche !)
  const isPureBankingOnly = React.useCallback((item: NewsItem) => {
    if (isInsuranceItem(item)) {
      return false;
    }
    if (item.sector === 'banque') {
      return true;
    }
    const text = (item.title + " " + (item.description || "")).toLowerCase();
    const bankingKeywords = [
      'banque', 'banques', 'bancaire', 'bancaires', 'bct', 'tmm',
      'crédit', 'crédits', 'chèque', 'chèques', 'taux directeur',
      'البنك المركزي', 'البنوك', 'بنك', 'مصرف', 'مصرفي', 'القطاع البنكي',
      'قروض بنكية', 'شيكات', 'الفائدة المديرية', 'البنك المركزي التونسي'
    ];
    return item.source === 'BCT' || item.flashType === 'BCT' || bankingKeywords.some(kw => text.includes(kw));
  }, [isInsuranceItem]);

  // Flux d'actualités affichables : on exclut TOUT texte purement bancaire ou bruit administratif (consultations ERP, appels d'offres, concours...)
  const displayableNews = React.useMemo(() => {
    const adminNoiseRx = /avis de consultation|consultation n°|appel d['’]offres?|march[ée] public|cahier des charges|d[ée]signation d['’]un consultant|consultant \(erp\)|concours externe|concours interne|ouverture de concours|avis de recrutement/i;
    return news.filter(n => {
      const fullText = [
        n.title,
        n.description,
        n.originalTitle,
        n.originalDescription,
        n.jortMeta?.sectionHeading,
        ...(n.jortMeta?.keyClauses || []),
      ].filter(Boolean).join(' ');
      if (isTakafulOnlyInsuranceText(fullText)) return false;
      if (n.source === 'JORT' && !isWithinJortRetentionWindow(n.date, Date.now(), JORT_RETENTION_DAYS)) {
        return false;
      }
      if (isPureBankingOnly(n)) return false;
      const text = `${n.title || ''} ${n.description || ''}`;
      if (adminNoiseRx.test(text) && !/\b(décret|arrêté|circulaire|règlement n°|loi n°|lcb-ft|lab-ft|blanchiment)\b/i.test(text)) {
        return false;
      }
      return true;
    });
  }, [news, isPureBankingOnly]);

  const countryListUpdates = React.useMemo(() => {
    const updates: NewsItem[] = [];
    const sourceRank = (item: NewsItem) =>
      item.source === "UE" || item.source === "FATF" || item.source === "GAFI" ? 2 : 1;

    for (const item of displayableNews) {
      const change = item.countryListChange;
      if (!change) continue;
      const existingIndex = updates.findIndex(
        existing => existing.countryListChange?.key === change.key
      );
      if (existingIndex < 0) {
        updates.push(item);
      } else if (sourceRank(item) > sourceRank(updates[existingIndex])) {
        updates[existingIndex] = item;
      }
    }

    return updates.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [displayableNews]);

  const jortNewsCount = React.useMemo(() => displayableNews.filter(n => n.source === 'JORT').length, [displayableNews]);
  const nonJortNewsCount = React.useMemo(() => displayableNews.filter(n => n.source !== 'JORT').length, [displayableNews]);
  const tunisiaNewsCount = React.useMemo(() => displayableNews.filter(n => n.source !== 'JORT' && (n.isHighPriority || n.country === 'TN')).length, [displayableNews]);
  const intlNewsCount = React.useMemo(() => displayableNews.filter(n => n.source !== 'JORT' && !n.isHighPriority && n.country !== 'TN').length, [displayableNews]);

  const filteredNews = React.useMemo(() => {
    if (newsFilter === 'jort') {
      return displayableNews.filter(n => n.source === 'JORT');
    }
    if (newsFilter === 'tunisia') {
      return displayableNews.filter(n => n.source !== 'JORT' && (n.isHighPriority || n.country === 'TN'));
    }
    if (newsFilter === 'intl') {
      return displayableNews.filter(n => n.source !== 'JORT' && !n.isHighPriority && n.country !== 'TN');
    }
    // Dans "Tous", exclure le JORT (affiché dans sa pastille dédiée) afin que les autres sources restent visibles
    return displayableNews.filter(n => n.source !== 'JORT');
  }, [displayableNews, newsFilter]);

  const modalNewsList = React.useMemo(() => {
    let list = filteredNews;
    if (newsModalSearch.trim()) {
      const q = newsModalSearch.toLowerCase();
      list = list.filter(n =>
        n.title.toLowerCase().includes(q) ||
        (n.description && n.description.toLowerCase().includes(q)) ||
        (n.originalTitle && n.originalTitle.toLowerCase().includes(q)) ||
        n.source.toLowerCase().includes(q)
      );
    }
    return list;
  }, [filteredNews, newsModalSearch]);

  const [dismissedFlashIds, setDismissedFlashIds] = React.useState<string[]>([]);
  const [flashActionModalOpen, setFlashActionModalOpen] = React.useState(false);
  const [flashActionPrefill, setFlashActionPrefill] = React.useState<ComplianceActionPrefill | null>(null);

  const handleOpenFlashActionModal = (item: NewsItem) => {
    setFlashActionPrefill({
      title: `Mise en conformité : ${item.title}`,
      source: item.flashType || item.source || "CGA",
      regulatoryRef: `${item.title}${item.date ? ` (${item.date})` : ""}`,
      description: item.description || item.title,
      suggestedDomain: `${item.sector || ""} ${item.title}`,
    });
    setFlashActionModalOpen(true);
  };

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('dismissed_flash_ids');
        if (saved) setDismissedFlashIds(JSON.parse(saved));
      } catch { }
    }
  }, []);

  const [flashIndex, setFlashIndex] = React.useState(0);

  const flashItems = React.useMemo(() => {
    const cgaNormativeRx = /r[eè]glement|avenant|circulaire|lcb-ft|lab-ft|blanchiment|agr[eé]ment|norme|loi|d[eé]cret|arr[eê]t[eé]|sanction|gel des avoirs|code des assurances/i;
    const nowMs = Date.now();
    // Conserver tous les flashs pertinents (JORT non expirés, CGA, BCT assurances, listes GAFI/UE) triés du plus récent et priorisant l'assurance.
    return displayableNews
      .filter(n => (
        (n.source !== 'JORT' || isWithinJortRetentionWindow(n.date, nowMs, JORT_RETENTION_DAYS)) &&
        (
          n.countryListChange ||
          n.isFlash ||
          (n.source === 'JORT' && isInsuranceItem(n)) ||
          (n.source === 'CGA' && cgaNormativeRx.test(n.title || '')) ||
          (n.source === 'BCT' && isInsuranceItem(n))
        )
      ) && !dismissedFlashIds.includes(n.id))
      .sort((a, b) => {
        const tsOf = (d?: string) => {
          const t = d ? new Date(d).getTime() : 0;
          return Number.isFinite(t) ? t : 0;
        };
        const dateDiff = tsOf(b.date) - tsOf(a.date);
        if (dateDiff !== 0) return dateDiff;
        if (a.source === 'JORT' && b.source === 'JORT') {
          const yearDiff = (b.jortMeta?.year || 0) - (a.jortMeta?.year || 0);
          if (yearDiff !== 0) return yearDiff;
          const issueDiff = Number(b.jortMeta?.issue || 0) - Number(a.jortMeta?.issue || 0);
          if (issueDiff !== 0) return issueDiff;
        }
        const assuranceDiff = (isInsuranceItem(b) ? 1 : 0) - (isInsuranceItem(a) ? 1 : 0);
        if (assuranceDiff !== 0) return assuranceDiff;
        if (a.source === 'JORT' && b.source === 'JORT') {
          return (a.jortMeta?.page || 0) - (b.jortMeta?.page || 0);
        }
        return 0;
      });
  }, [displayableNews, dismissedFlashIds, isInsuranceItem]);

  const safeFlashIndex = flashItems.length > 0 ? Math.min(flashIndex, flashItems.length - 1) : 0;
  const activeFlash = flashItems[safeFlashIndex];

  const handleDismissFlash = (id: string) => {
    const updated = [...dismissedFlashIds, id];
    setDismissedFlashIds(updated);
    setFlashIndex(prev => Math.min(prev, Math.max(0, flashItems.length - 2)));
    if (typeof window !== 'undefined') {
      localStorage.setItem('dismissed_flash_ids', JSON.stringify(updated));
    }
  };

  const { toast } = useToast();

  const getCountryListNotesForCountry = (countryName: string) => {
    const notes = [
      ...parseCountryListMatrixNotes(baselineOverrides?.country?.[countryName]?.countryListNotes),
      ...parseCountryListMatrixNotes(matrixOverrides?.country?.[countryName]?.countryListNotes),
    ];
    const uniqueNotes: CountryListMatrixNote[] = [];
    for (const note of notes) {
      if (!uniqueNotes.some(existing => existing.key === note.key)) uniqueNotes.push(note);
    }
    return uniqueNotes;
  };

  const getCountryListActionForCountry = (item: NewsItem, countryName: string) => {
    const change = item.countryListChange!;
    const isAdded = change.addedCountries?.includes(countryName) || false;
    const isRemoved = change.removedCountries?.includes(countryName) || false;
    if (isAdded && isRemoved) return "updated" as const;
    if (isRemoved) return "removed" as const;
    if (isAdded) return "added" as const;
    return change.action;
  };

  const getCountryListNoteKey = (item: NewsItem, countryName: string) => {
    const change = item.countryListChange!;
    return [change.authority, change.listType, getCountryListActionForCountry(item, countryName), item.date, countryName].join(":");
  };

  const addCountryListNotesToMatrix = async (item: NewsItem, selectedNames?: string[]) => {
    const change = item.countryListChange;
    if (!change) return false;
    const resolvedNames = resolveCountryMatrixNames(change.countries);
    const countryNames = selectedNames
      ? resolvedNames.filter(countryName => selectedNames.includes(countryName))
      : resolvedNames;
    if (countryNames.length === 0) {
      toast({ title: "Aucun pays sélectionné", description: "Sélectionnez au moins un pays correspondant aux paramètres de la matrice.", variant: "destructive" });
      return false;
    }

    setSavingCountryListKey(change.key);
    let addedCount = 0;
    try {
      for (const countryName of countryNames) {
        const key = getCountryListNoteKey(item, countryName);
        const currentNotes = getCountryListNotesForCountry(countryName);
        if (currentNotes.some(note => note.key === key)) continue;

        const note: CountryListMatrixNote = {
          authority: change.authority,
          listType: change.listType,
          action: getCountryListActionForCountry(item, countryName),
          countries: [countryName],
          key,
          date: item.date,
          title: item.title,
          url: item.url,
        };
        await updateOverride("country", countryName, {
          countryListNotes: JSON.stringify([...currentNotes, note]),
        }, user?.name || user?.email || "Utilisateur", countryName);
        addedCount += 1;
      }

      toast({
        title: addedCount > 0 ? "Mention ajoutée à la matrice" : "Mention déjà présente",
        description: addedCount > 0
          ? `Une remarque de veille a été ajoutée pour ${addedCount} pays. Les niveaux de risque restent inchangés.`
          : "Cette actualité est déjà enregistrée dans les paramètres des pays sélectionnés.",
      });
      return true;
    } catch (error) {
      console.error("[Dashboard] Erreur lors de l'ajout des remarques pays :", error);
      toast({ title: "Échec de l'enregistrement", description: "La remarque n'a pas pu être enregistrée dans la matrice.", variant: "destructive" });
      return false;
    } finally {
      setSavingCountryListKey(null);
    }
  };

  const activeFlashCountryNames = activeFlash?.countryListChange
    ? resolveCountryMatrixNames(activeFlash.countryListChange.countries)
    : [];
  const activeFlashMentionAlreadySaved = Boolean(
    activeFlash?.countryListChange
    && activeFlashCountryNames.length > 0
    && activeFlashCountryNames.every(countryName =>
      getCountryListNotesForCountry(countryName).some(note =>
        note.key === getCountryListNoteKey(activeFlash!, countryName)
      )
    )
  );
  const activeFlashChangedCountryCount = activeFlash?.countryListChange
    ? new Set([
      ...(activeFlash.countryListChange.removedCountries || []),
      ...(activeFlash.countryListChange.addedCountries || []),
      ...(!activeFlash.countryListChange.removedCountries?.length && !activeFlash.countryListChange.addedCountries?.length
        ? activeFlash.countryListChange.countries
        : []),
    ]).size
    : 0;
  const countryListNoteDialogCountries = countryListNoteDialogItem?.countryListChange
    ? resolveCountryMatrixNames(countryListNoteDialogItem.countryListChange.countries)
    : [];
  const countryListMatrixButtonLabel = matrixConfigLoading
    ? "Chargement…"
    : savingCountryListKey === activeFlash?.countryListChange?.key
      ? "Enregistrement…"
      : activeFlashMentionAlreadySaved
        ? "Mention ajoutée"
        : "+ Mention Matrice";

  const handleRequestCountryListNote = (item: NewsItem) => {
    const countryNames = item.countryListChange
      ? resolveCountryMatrixNames(item.countryListChange.countries)
      : [];
    if (countryNames.length === 0) {
      toast({ title: "Aucun pays correspondant", description: "Les pays détectés ne correspondent pas aux pays paramétrés dans la matrice.", variant: "destructive" });
      return;
    }
    if (countryNames.length === 1) {
      void addCountryListNotesToMatrix(item, countryNames);
      return;
    }
    setCountryListNoteDialogItem(item);
    setSelectedCountryListNames(countryNames);
    setIsCountryListNoteDialogOpen(true);
  };

  const handleConvertFlashToAlert = async (item: any) => {
    try {
      await createAlertFromNewsItem(item);
      handleDismissFlash(item.id);
      toast({
        title: "🚨 Alerte Conformité créée avec succès",
        description: `Le texte officiel "${item.title.substring(0, 50)}..." a été intégré au Centre d'Alertes.`,
      });
    } catch (err) {
      toast({
        title: "Erreur",
        description: "Impossible d'ajouter l'alerte pour le moment.",
        variant: "destructive"
      });
    }
  };

  const handleAddToRegulatoryWatch = (item: NewsItem) => {
    prepareDraftFromNews(item);
    setIsNewsModalOpen(false);
    router.push('/non-conformite?tab=registre-veille');
  };

  const handleAnalyzeInRegulatoryWatch = (item: NewsItem) => {
    try {
      const payload = {
        title: item.title,
        description: item.description || '',
        source: item.source,
        date: item.date,
        url: item.openAccessUrl || item.url || '',
      };
      sessionStorage.setItem('pending_regulatory_analysis_item', JSON.stringify(payload));
    } catch { }
    setIsNewsModalOpen(false);
    router.push('/regulatory-watch');
  };

  const JORT_LOCAL_CACHE_KEY = 'jort_fulltext_cache_v10';
  const JORT_EXTRACTOR_VERSION = 4;

  const getJortSharedDocId = (item: NewsItem): string => {
    if (item.jortMeta) {
      const issue = String(item.jortMeta.issue || '').padStart(3, '0');
      const art = item.jortMeta.articleNumber ?? 'unk';
      return `jort_extracted_${item.jortMeta.year}_${issue}_p${item.jortMeta.page}_a${art}`;
    }
    const raw = (item.id || item.title || 'item')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80);
    return `jort_extracted_${raw || 'item'}`;
  };

  const stripUndefinedDeep = (val: any): any => {
    if (Array.isArray(val)) return val.map(stripUndefinedDeep).filter(v => v !== undefined);
    if (val && typeof val === 'object') {
      const out: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        if (v !== undefined) out[k] = stripUndefinedDeep(v);
      }
      return out;
    }
    return val;
  };

  const readStoredJortLocal = (cacheKey: string): JortArticleFullTextResult | null => {
    try {
      const raw = localStorage.getItem(JORT_LOCAL_CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Record<string, JortArticleFullTextResult>;
      const hit = parsed?.[cacheKey];
      if (!hit || !hit.arabicText || hit.arabicText.trim().length <= 40) return null;
      return hit;
    } catch {
      return null;
    }
  };

  const persistStoredJortLocal = (cacheKey: string, val: JortArticleFullTextResult) => {
    if (!val.arabicText || val.arabicText.trim().length <= 40) return;
    try {
      const raw = localStorage.getItem(JORT_LOCAL_CACHE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, JortArticleFullTextResult>) : {};
      const existing = parsed[cacheKey];
      if (existing?.coverage === 'complete' && val.coverage !== 'complete') return;
      if (
        existing?.coverage === 'partial' &&
        val.coverage === 'partial' &&
        (existing.arabicText?.length || 0) > (val.arabicText?.length || 0)
      ) {
        return;
      }
      const cleanVal: JortArticleFullTextResult = val.coverage === 'complete'
        ? { ...val, continuationCursor: undefined, lastCursor: undefined, extractorVersion: JORT_EXTRACTOR_VERSION }
        : {
            ...val,
            continuationCursor: undefined,
            lastCursor: val.lastCursor || val.continuationCursor,
            extractorVersion: JORT_EXTRACTOR_VERSION,
          };
      parsed[cacheKey] = stripUndefinedDeep(cleanVal);
      const keys = Object.keys(parsed);
      if (keys.length > 40) {
        delete parsed[keys[0]];
      }
      localStorage.setItem(JORT_LOCAL_CACHE_KEY, JSON.stringify(parsed));
    } catch { }
  };

  const readSharedJortFromFirestore = async (sharedDocId: string): Promise<JortArticleFullTextResult | null> => {
    if (!isFirebaseConfigured || !db) return null;
    try {
      const { doc, getDoc } = await import("firebase/firestore");
      const snap = await getDoc(doc(db, "news", sharedDocId));
      if (!snap.exists()) return null;
      const data = snap.data() as JortArticleFullTextResult;
      if (!data?.arabicText || data.arabicText.trim().length <= 40) return null;
      return data;
    } catch (err) {
      console.warn("Lecture cache partagé JORT Firestore impossible:", err);
      return null;
    }
  };

  const persistSharedJortToFirestore = async (sharedDocId: string, val: JortArticleFullTextResult) => {
    if (!isFirebaseConfigured || !db || !val.arabicText || val.arabicText.trim().length <= 40) return;
    if (val.coverage !== 'complete' && !val.lastCursor && !val.continuationCursor) return;
    try {
      const { doc, getDoc, setDoc } = await import("firebase/firestore");
      const ref = doc(db, "news", sharedDocId);
      if (val.coverage !== 'complete') {
        const snap = await getDoc(ref);
        if (snap.exists()) {
          const existing = snap.data() as JortArticleFullTextResult;
          if (existing?.coverage === 'complete') return;
          if ((existing?.arabicText?.length || 0) > (val.arabicText?.length || 0)) return;
        }
      }
      const rawCursor = val.coverage === 'complete' ? undefined : (val.lastCursor || val.continuationCursor);
      const compactCursor = rawCursor
        ? {
            ...rawCursor,
            triedF: (rawCursor.triedF || []).slice(-250),
            triedB: (rawCursor.triedB || []).slice(-150),
            seenQ: (rawCursor.seenQ || []).slice(-250),
          }
        : undefined;
      const payload = stripUndefinedDeep({
        ...val,
        continuationCursor: undefined,
        lastCursor: compactCursor,
        savedAt: new Date().toISOString(),
        savedBy: user?.email || undefined,
        extractorVersion: JORT_EXTRACTOR_VERSION,
      });
      await setDoc(ref, payload);
    } catch (err) {
      console.warn("Sauvegarde cache partagé JORT Firestore impossible:", err);
    }
  };

  const runJortContinuationLoop = async (
    reqId: number,
    cacheKey: string,
    sharedDocId: string,
    initialResult: JortArticleFullTextResult
  ) => {
    let current = initialResult;
    if (current.coverage !== 'partial' || !current.continuationCursor) return;
    setJortArticleContinuing(true);
    let useBrowserDirect = true;
    let consecutiveBrowserErrors = 0;
    let consecutiveRateLimits = 0;
    let progressSteps = 0;
    let rateLimitRetries = 0;
    let lastPersistedLen = current.arabicText?.length || 0;
    try {
      while (progressSteps < 140) {
        if (jortModalReqIdRef.current !== reqId || !current.continuationCursor || current.coverage === 'complete') {
          break;
        }

        let nextRes: JortArticleFullTextResult | null = null;
        let pauseMs = 280;
        let wasRateLimited = false;

        if (useBrowserDirect) {
          try {
            const prevCursor = current.continuationCursor;
            const nextCursor = await runJortReconstructionStep({
              cursor: prevCursor,
              maxCalls: 18,
              timeBudgetMs: 6500,
            });
            if (nextCursor && (nextCursor.totalCalls > prevCursor.totalCalls || nextCursor.reachedEnd || nextCursor.doc.length > prevCursor.doc.length || nextCursor.rateLimited)) {
              consecutiveBrowserErrors = 0;
              if (nextCursor.rateLimited) {
                consecutiveRateLimits += 1;
                pauseMs = consecutiveRateLimits >= 2 ? 5000 : 3200;
                wasRateLimited = true;
              } else {
                consecutiveRateLimits = 0;
              }
              nextRes = buildJortResultFromCursorClient(nextCursor);
            } else {
              consecutiveBrowserErrors += 1;
              if (consecutiveBrowserErrors >= 3) {
                useBrowserDirect = false;
              } else {
                pauseMs = 3000;
                wasRateLimited = true;
              }
            }
          } catch {
            consecutiveBrowserErrors += 1;
            if (consecutiveBrowserErrors >= 3) {
              useBrowserDirect = false;
            } else {
              pauseMs = 3000;
              wasRateLimited = true;
            }
          }
        }

        if (!useBrowserDirect && !nextRes && jortModalReqIdRef.current === reqId) {
          const srvRes = await continueJortArticleFullTextAction(current.continuationCursor);
          if (srvRes) {
            nextRes = srvRes;
            if (srvRes.continuationCursor?.rateLimited) {
              consecutiveRateLimits += 1;
              pauseMs = consecutiveRateLimits >= 2 ? 5000 : 3200;
              wasRateLimited = true;
            } else {
              consecutiveRateLimits = 0;
              pauseMs = 350;
            }
          } else {
            consecutiveRateLimits += 1;
            if (consecutiveRateLimits >= 4) break;
            pauseMs = 5000;
            wasRateLimited = true;
          }
        }

        if (wasRateLimited && rateLimitRetries < 120) {
          rateLimitRetries++;
        } else {
          progressSteps++;
        }

        if (jortModalReqIdRef.current !== reqId) break;
        if (!nextRes) {
          await new Promise(resolve => setTimeout(resolve, pauseMs));
          continue;
        }
        current = {
          ...nextRes,
          frenchSummary: nextRes.coverage === 'complete' ? '' : current.frenchSummary,
          frenchTranslation: nextRes.coverage === 'complete' ? '' : current.frenchTranslation,
        };
        jortArticleCacheRef.current[cacheKey] = current;
        setJortArticleData(current);
        persistStoredJortLocal(cacheKey, current);
        if (current.coverage === 'complete') {
          void persistSharedJortToFirestore(sharedDocId, current);
          if (jortViewModeRef.current === 'fr') {
            setJortTranslating(true);
            try {
              const tr = await translateJortArticleAction({
                arabicHeading: current.arabicHeading,
                arabicText: current.arabicText,
                additionalClauses: current.additionalClauses,
                issueLabel: current.issueLabel,
                articleLabel: current.articleLabel,
              });
              if (jortModalReqIdRef.current === reqId && !tr.error && (tr.frenchTranslation || tr.frenchSummary)) {
                current = {
                  ...current,
                  frenchSummary: tr.frenchSummary || current.frenchSummary,
                  frenchTranslation: tr.frenchTranslation || current.frenchTranslation,
                };
                jortArticleCacheRef.current[cacheKey] = current;
                setJortArticleData(current);
                persistStoredJortLocal(cacheKey, current);
                void persistSharedJortToFirestore(sharedDocId, current);
              }
            } finally {
              if (jortModalReqIdRef.current === reqId) setJortTranslating(false);
            }
          }
          break;
        }
        if (
          progressSteps > 0 &&
          progressSteps % 8 === 0 &&
          (current.arabicText?.length || 0) > lastPersistedLen
        ) {
          lastPersistedLen = current.arabicText?.length || 0;
          void persistSharedJortToFirestore(sharedDocId, current);
        }
        await new Promise(resolve => setTimeout(resolve, pauseMs));
      }
    } finally {
      if (current.coverage === 'partial' && (current.lastCursor || current.continuationCursor)) {
        persistStoredJortLocal(cacheKey, current);
        void persistSharedJortToFirestore(sharedDocId, current);
      }
      if (jortModalReqIdRef.current === reqId) {
        setJortArticleContinuing(false);
      }
    }
  };

  const handleRestartJortArticle = async () => {
    if (!selectedJortItem || jortArticleContinuing) return;
    const cacheKey = selectedJortItem.id || selectedJortItem.title;
    const sharedDocId = getJortSharedDocId(selectedJortItem);
    delete jortArticleCacheRef.current[cacheKey];
    try {
      const raw = localStorage.getItem(JORT_LOCAL_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, JortArticleFullTextResult>;
        delete parsed[cacheKey];
        localStorage.setItem(JORT_LOCAL_CACHE_KEY, JSON.stringify(parsed));
      }
    } catch { }
    if (isFirebaseConfigured && db) {
      try {
        const { doc, deleteDoc } = await import("firebase/firestore");
        await deleteDoc(doc(db, "news", sharedDocId));
      } catch { }
    }
    await handleOpenJortArticleModal(selectedJortItem);
  };

  const handleResumeJortArticle = async () => {
    if (!selectedJortItem || !jortArticleData || jortArticleContinuing || jortArticleData.coverage === 'complete') return;
    const reqId = ++jortModalReqIdRef.current;
    const cacheKey = selectedJortItem.id || selectedJortItem.title;
    const sharedDocId = getJortSharedDocId(selectedJortItem);
    const savedCursor = jortArticleData.continuationCursor || jortArticleData.lastCursor;
    if (savedCursor) {
      const stuckTail = savedCursor.doc.slice(-24);
      const keptTriedF = stuckTail
        ? (savedCursor.triedF || []).filter(k => !k.includes(stuckTail))
        : (savedCursor.triedF || []);
      const resetCursor = {
        ...savedCursor,
        frontStalled: 0,
        backStalled: 0,
        exhaustedDiscTailSig: undefined,
        discoverState: undefined,
        triedF: keptTriedF,
        rateLimited: undefined,
      };
      const resetRes: JortArticleFullTextResult = {
        ...jortArticleData,
        continuationCursor: resetCursor,
        lastCursor: resetCursor,
      };
      jortArticleCacheRef.current[cacheKey] = resetRes;
      setJortArticleData(resetRes);
      await runJortContinuationLoop(reqId, cacheKey, sharedDocId, resetRes);
      return;
    }
    if (selectedJortItem.jortMeta && jortArticleData.arabicText && jortArticleData.arabicText.trim().length > 40) {
      const meta = selectedJortItem.jortMeta;
      const seedCursor = {
        year: meta.year,
        issue: String(meta.issue || '').padStart(3, '0'),
        page: meta.page,
        actualPage: meta.page,
        tailPages: [meta.page, meta.page + 1],
        language: jortArticleData.language || meta.language,
        articleNum: meta.articleNumber,
        articleLabel: jortArticleData.articleLabel,
        issueLabel: jortArticleData.issueLabel,
        date: jortArticleData.date,
        officialUrl: jortArticleData.officialUrl,
        heading: jortArticleData.arabicHeading,
        doc: jortArticleData.arabicText,
        tailChunk: (jortArticleData.additionalClauses && jortArticleData.additionalClauses[0]) || '',
        reachedEnd: false,
        frontStalled: 0,
        backStalled: 0,
        triedF: [],
        triedB: [],
        seenQ: [],
        totalCalls: 0,
      };
      const resumedFromText: JortArticleFullTextResult = {
        ...jortArticleData,
        continuationCursor: seedCursor,
        lastCursor: seedCursor,
      };
      jortArticleCacheRef.current[cacheKey] = resumedFromText;
      setJortArticleData(resumedFromText);
      await runJortContinuationLoop(reqId, cacheKey, sharedDocId, resumedFromText);
      return;
    }
    delete jortArticleCacheRef.current[cacheKey];
    await handleOpenJortArticleModal(selectedJortItem);
  };

  const handleOpenJortArticleModal = async (item: NewsItem) => {
    const reqId = ++jortModalReqIdRef.current;
    setSelectedJortItem(item);
    setJortCopied(false);
    setJortTranslating(false);
    setJortArticleContinuing(false);
    setJortViewMode('original');
    jortViewModeRef.current = 'original';
    setIsJortModalOpen(true);

    const cacheKey = item.id || item.title;
    const sharedDocId = getJortSharedDocId(item);
    const localMem = jortArticleCacheRef.current[cacheKey];
    const localStored = readStoredJortLocal(cacheKey);
    const localBest =
      localMem?.coverage === 'complete'
        ? localMem
        : localStored?.coverage === 'complete'
          ? localStored
          : (localMem && localStored
              ? ((localMem.arabicText?.length || 0) >= (localStored.arabicText?.length || 0) ? localMem : localStored)
              : (localMem || localStored));

    if (localBest?.coverage === 'complete') {
      jortArticleCacheRef.current[cacheKey] = localBest;
      setJortArticleData(localBest);
      setJortArticleLoading(false);
      return;
    }

    if (localBest) {
      setJortArticleData(localBest);
      setJortArticleLoading(false);
    } else {
      setJortArticleData(null);
      setJortArticleLoading(true);
    }

    // Consulter le cache partagé Firestore (si un autre admin a déjà extrait l'article complet ou plus avancé)
    const shared = await readSharedJortFromFirestore(sharedDocId);
    if (jortModalReqIdRef.current !== reqId) return;
    if (shared?.coverage === 'complete') {
      jortArticleCacheRef.current[cacheKey] = shared;
      persistStoredJortLocal(cacheKey, shared);
      setJortArticleData(shared);
      setJortArticleLoading(false);
      return;
    }

    let current: JortArticleFullTextResult | null = null;
    const usableShared =
      shared && (shared.coverage === 'complete' || (shared.extractorVersion || 0) >= JORT_EXTRACTOR_VERSION)
        ? shared
        : null;
    if (usableShared && (!localBest || (usableShared.arabicText?.length || 0) > (localBest.arabicText?.length || 0))) {
      current = usableShared;
    } else if (localBest) {
      current = localBest;
    }

    if (current) {
      const savedCursor = current.continuationCursor || current.lastCursor;
      if (savedCursor && current.coverage === 'partial') {
        const autoCursor = {
          ...savedCursor,
          frontStalled: 0,
          backStalled: 0,
          exhaustedDiscTailSig: undefined,
          discoverState: undefined,
        };
        current = { ...current, continuationCursor: autoCursor, lastCursor: autoCursor };
      }
      jortArticleCacheRef.current[cacheKey] = current;
      setJortArticleData(current);
      setJortArticleLoading(false);
    } else {
      try {
        current = await getJortArticleFullTextAction(item);
      } catch {
        if (jortModalReqIdRef.current !== reqId) return;
        const fallbackText = item.originalDescription || item.description || "Contenu indisponible.";
        setJortArticleData({
          articleLabel: item.title || "Article JORT",
          issueLabel: "JORT",
          date: item.date || "",
          language: /[\u0600-\u06FF]/.test(fallbackText) ? "ar" : "fr",
          arabicText: fallbackText,
          frenchSummary: "",
          frenchTranslation: "",
          coverage: "partial",
          sourceMode: "cached-metadata",
          officialUrl: item.url,
          error: "Impossible de charger l'article complet pour le moment.",
        });
        setJortArticleLoading(false);
        return;
      }
      if (jortModalReqIdRef.current !== reqId) return;
      jortArticleCacheRef.current[cacheKey] = current;
      setJortArticleData(current);
      setJortArticleLoading(false);
      persistStoredJortLocal(cacheKey, current);
      if (current.coverage === 'complete') {
        void persistSharedJortToFirestore(sharedDocId, current);
      }
    }

    if (current.coverage === 'partial' && current.continuationCursor) {
      await runJortContinuationLoop(reqId, cacheKey, sharedDocId, current);
    }
  };

  const isJortArticleFrench = React.useMemo(() => {
    if (!jortArticleData) return false;
    if (jortArticleData.language === 'fr') return true;
    const raw = [
      jortArticleData.arabicHeading,
      jortArticleData.arabicText,
      ...(jortArticleData.additionalClauses || []),
    ].filter(Boolean).join(' ');
    return raw.length > 0 && !/[\u0600-\u06FF]/.test(raw);
  }, [jortArticleData]);

  const handleSwitchJortViewMode = async (mode: 'original' | 'fr') => {
    setJortViewMode(mode);
    jortViewModeRef.current = mode;
    if (mode !== 'fr' || !jortArticleData || isJortArticleFrench || jortArticleData.frenchTranslation || jortTranslating) {
      return;
    }
    setJortTranslating(true);
    try {
      const tr = await translateJortArticleAction({
        arabicHeading: jortArticleData.arabicHeading,
        arabicText: jortArticleData.arabicText,
        additionalClauses: jortArticleData.additionalClauses,
        issueLabel: jortArticleData.issueLabel,
        articleLabel: jortArticleData.articleLabel,
      });
      if (!tr.error && (tr.frenchTranslation || tr.frenchSummary)) {
        const updated: JortArticleFullTextResult = {
          ...jortArticleData,
          frenchSummary: tr.frenchSummary || jortArticleData.frenchSummary,
          frenchTranslation: tr.frenchTranslation || jortArticleData.frenchTranslation,
        };
        setJortArticleData(updated);
        if (selectedJortItem) {
          const cacheKey = selectedJortItem.id || selectedJortItem.title;
          jortArticleCacheRef.current[cacheKey] = updated;
          if (updated.coverage === 'complete') {
            persistStoredJortLocal(cacheKey, updated);
            void persistSharedJortToFirestore(getJortSharedDocId(selectedJortItem), updated);
          }
        }
      } else if (tr.error) {
        toast({
          variant: "destructive",
          title: "Traduction indisponible",
          description: tr.error,
        });
      }
    } catch {
      toast({
        variant: "destructive",
        title: "Traduction indisponible",
        description: "Impossible de traduire cet article JORT pour le moment.",
      });
    } finally {
      setJortTranslating(false);
    }
  };

  const buildEnrichedJortNewsItem = (item: NewsItem): NewsItem => {
    if (!jortArticleData) return item;
    const fullAr = [
      jortArticleData.arabicHeading,
      jortArticleData.arabicText,
      ...(jortArticleData.additionalClauses || []),
    ].filter(Boolean).join('\n\n');
    return {
      ...item,
      description: jortArticleData.frenchSummary || item.description,
      originalDescription: fullAr || item.originalDescription,
    };
  };

  const handleCopyJortArticle = async () => {
    if (!jortArticleData) return;
    const langTag = isJortArticleFrench ? 'FR' : 'AR';
    const parts = [
      `${selectedJortItem?.title || `${jortArticleData.articleLabel} — JORT ${jortArticleData.issueLabel}`}`,
      jortArticleData.frenchSummary ? `\nRésumé (FR) :\n${jortArticleData.frenchSummary}` : '',
      jortArticleData.arabicHeading ? `\n${jortArticleData.arabicHeading}` : '',
      `\nTexte officiel (${langTag}) :\n${jortArticleData.arabicText}`,
      ...(jortArticleData.additionalClauses?.length
        ? [`\nDispositions complémentaires :\n${jortArticleData.additionalClauses.join('\n\n')}`]
        : []),
      jortArticleData.frenchTranslation ? `\nTraduction française :\n${jortArticleData.frenchTranslation}` : '',
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(parts);
      setJortCopied(true);
      toast({
        title: "Article JORT copié",
        description: "Le texte complet de l'article a été copié.",
      });
      setTimeout(() => setJortCopied(false), 2500);
    } catch {
      toast({
        variant: "destructive",
        title: "Copie impossible",
        description: "Le navigateur a bloqué l'accès au presse-papier.",
      });
    }
  };

  const isRegulatoryDocumentItem = React.useCallback((item: NewsItem): boolean => {
    const url = (item.openAccessUrl || item.url || '').toLowerCase();
    const txt = `${item.title || ''} ${item.description || ''} ${item.source || ''}`.toLowerCase();
    return Boolean(
      url && (
        url.includes('.pdf') ||
        ['CGA', 'JORT', 'BCT', 'CTAF', 'Juridoc.tn', 'CNLCT'].includes(item.source) ||
        /(r[eè]glement|avenant|circulaire|d[eé]cision|arr[eê]t[eé]|d[eé]cret|loi\b|guide|avis|note|document)/.test(txt)
      )
    );
  }, []);

  const handleAddToDocumentManagement = async (item: NewsItem) => {
    const docUrl = item.openAccessUrl || item.url || '';
    const cleanTitle = (item.title || '').trim();
    const exists = documents.some(
      (d) =>
        (docUrl && d.url && d.url.trim() === docUrl.trim()) ||
        d.name.trim().toLowerCase() === cleanTitle.toLowerCase()
    );

    if (exists) {
      toast({
        title: "ℹ️ Déjà présent dans Gestion Documentaire",
        description: `Le document "${cleanTitle.substring(0, 60)}..." est déjà indexé dans le coffre documentaire.`,
      });
      return;
    }

    const legalTypeId =
      documentTypes.find((t) => /legal|officiel|reglem/i.test(t.id) || /légal|officiel|réglem/i.test(t.label))?.id ||
      documentTypes.find((t) => /veille/i.test(t.id))?.id ||
      documentTypes[0]?.id ||
      "legal-officiel";

    try {
      await addDocument({
        name: cleanTitle,
        type: legalTypeId,
        version: item.date || "1.0",
        owner: item.source || user?.name || "Veille Réglementaire",
        tags: [
          item.source,
          isInsuranceItem(item) ? "Assurances" : "Conformité",
          "Veille Officielle",
        ].filter(Boolean),
        url: docUrl,
      });

      toast({
        title: "📁 Ajouté à la Gestion Documentaire",
        description: `"${cleanTitle.substring(0, 55)}..." a été archivé dans /documents avec son lien officiel.`,
      });
    } catch {
      toast({
        variant: "destructive",
        title: "Erreur d'archivage",
        description: "Impossible d'ajouter ce document à la Gestion Documentaire pour le moment.",
      });
    }
  };

  const handleRefreshNews = async () => {
    const diag = await refetchNews();
    if (diag) {
      const activeSources = diag.sources.filter(s => s.status === 'ok').length;
      toast({
        title: "✅ Intelligence Flux actualisé",
        description: `${diag.totalFetched} actualités chargées (${diag.tunisiaCount} Tunisie • ${diag.intlCount} Intl) depuis ${activeSources} source(s) active(s).`,
      });
    } else {
      toast({
        title: "⚠️ Actualisation partielle",
        description: "Impossible de joindre les flux distants pour le moment.",
        variant: "destructive",
      });
    }
  };
  const [isClient, setIsClient] = React.useState(false);

  const [regtoolsHistory, setRegtoolsHistory] = React.useState<any[]>([]);
  const [annualArchives, setAnnualArchives] = React.useState<AnnualArchiveRecord[]>([]);
  const [loadingRegtools, setLoadingRegtools] = React.useState(true);
  const [criticalTypeFilter, setCriticalTypeFilter] = React.useState<"all" | "Agence" | "Succursale">("all");
  const [workflowsStats, setWorkflowsStats] = React.useState<{
    total: number;
    byCategory: Record<string, number>;
  }>({
    total: 6,
    byCategory: {
      'LAB/FT': 4,
      'Veille Réglementaire': 2,
    }
  });

  // ── Risk Factor Matrix Tracker ──
  const RISK_FACTORS = [
    { id: "pays", label: "Pays", icon: "🌍", color: "bg-blue-50 border-blue-200 text-blue-700 dark:bg-blue-950/30 dark:border-blue-800 dark:text-blue-300" },
    { id: "gouvernorats", label: "Gouvernorats", icon: "🗺️", color: "bg-violet-50 border-violet-200 text-violet-700 dark:bg-violet-950/30 dark:border-violet-800 dark:text-violet-300" },
    { id: "produits", label: "Produits", icon: "📦", color: "bg-amber-50 border-amber-200 text-amber-700 dark:bg-amber-950/30 dark:border-amber-800 dark:text-amber-300" },
    { id: "voie", label: "Voie de distribution / Vente", icon: "🔗", color: "bg-emerald-50 border-emerald-200 text-emerald-700 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-300" },
    { id: "activite", label: "Activité P. Morales", icon: "🏢", color: "bg-rose-50 border-rose-200 text-rose-700 dark:bg-rose-950/30 dark:border-rose-800 dark:text-rose-300" },
    { id: "profession", label: "Profession PP", icon: "👤", color: "bg-cyan-50 border-cyan-200 text-cyan-700 dark:bg-cyan-950/30 dark:border-cyan-800 dark:text-cyan-300" },
  ];
  const [riskFactorLogs, setRiskFactorLogs] = React.useState<any[]>([]);
  const [showAllRiskLogs, setShowAllRiskLogs] = React.useState(false);
  const [riskLogsModalView, setRiskLogsModalView] = React.useState<'consolidated' | 'all'>('consolidated');
  const dashboardRiskFactorLogs = React.useMemo(() => riskFactorLogs.filter((log) => {
    const note = String(log.note || "");
    const fieldSegment = note.match(/Modification sur\s*[«"]([^»"]+)[»"]\s*:\s*([^()]+)/i)?.[2] || "";
    const fields = [
      ...fieldSegment.split(","),
      ...Object.keys(log.changedFields || {}),
    ].map(field => field.trim().replace(/\s*\([^)]*\)/g, "").toLowerCase().replace(/[^a-z]/g, ""));

    const isCountryListNote = fields.includes("countrylistnotes");
    const changesRiskFactor = fields.some(field =>
      ["gafi", "corruption", "oecd", "terrorism", "otherdominant"].includes(field)
    );
    const riskChanged = Boolean(
      log.oldRisk && log.newRisk
      && String(log.oldRisk).toUpperCase() !== String(log.newRisk).toUpperCase()
    );

    // Les remarques de veille sont conservées dans les journaux d'audit, mais elles ne modifient pas le score.
    return !(isCountryListNote && !changesRiskFactor && !riskChanged);
  }), [riskFactorLogs]);

  // Computed / inferred risk transitions for individual matrix modification logs
  const riskTransitionsMap = React.useMemo(() => {
    const map: Record<string, { oldRisk: string; newRisk: string }> = {};
    if (!riskFactorLogs || riskFactorLogs.length === 0) return map;

    const unparsedLogs: any[] = [];
    riskFactorLogs.forEach((log) => {
      const key = log.id || log.date;
      if (log.oldRisk && log.newRisk) {
        map[key] = { oldRisk: log.oldRisk, newRisk: log.newRisk };
        return;
      }
      if (log.note) {
        const match = log.note.match(/\b(RE|RM|RF)\s*(?:→|->)\s*(RE|RM|RF)\b/i);
        if (match) {
          map[key] = { oldRisk: match[1].toUpperCase(), newRisk: match[2].toUpperCase() };
          return;
        }
      }
      unparsedLogs.push(log);
    });

    const chronological = [...unparsedLogs].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    const countryStates: Record<string, any> = {};

    chronological.forEach((log) => {
      const key = log.id || log.date;
      const note = log.note || "";
      const m = note.match(/Modification sur\s*[«"]([^»"]+)[»"]\s*:\s*([^()]+)/i);
      if (!m) return;
      const rawCountryName = m[1].trim();
      const rawFields = m[2].trim().toLowerCase();

      const baseCountry = COUNTRIES_DATA.find(
        (c) => c.name.toLowerCase() === rawCountryName.toLowerCase() || c.alpha3.toLowerCase() === rawCountryName.toLowerCase()
      );
      if (!baseCountry) return;

      if (!countryStates[baseCountry.name]) {
        countryStates[baseCountry.name] = {
          gafi: Boolean(baseCountry.gafi),
          corruption: Boolean(baseCountry.corruption),
          oecd: Boolean(baseCountry.oecd),
          terrorism: Boolean(baseCountry.terrorism),
          otherDominant: Boolean(baseCountry.otherDominant),
        };
      }

      const state = countryStates[baseCountry.name];
      const oldRisk = computeCountryRisk(state);

      if (rawFields.includes("gafi") && rawFields.includes("otherdominant")) {
        state.gafi = false;
        state.otherDominant = true;
      } else {
        if (rawFields.includes("gafi")) state.gafi = !state.gafi;
        if (rawFields.includes("corruption")) state.corruption = !state.corruption;
        if (rawFields.includes("terrorism")) state.terrorism = !state.terrorism;
        if (rawFields.includes("oecd")) state.oecd = !state.oecd;
        if (rawFields.includes("otherdominant")) state.otherDominant = !state.otherDominant;
      }

      const newRisk = computeCountryRisk(state);
      map[key] = { oldRisk, newRisk };
    });

    return map;
  }, [riskFactorLogs]);

  // Consolidate logs by country per day to only display the finality (e.g. RE -> RM)
  const consolidatedRiskLogs = React.useMemo(() => {
    if (!dashboardRiskFactorLogs || dashboardRiskFactorLogs.length === 0) return [];

    const chronological = [...dashboardRiskFactorLogs].sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
    );

    const countryStates: Record<string, any> = {};
    const stepData: Record<string, { oldRisk?: string; newRisk?: string; countryName?: string; fields: string[] }> = {};

    chronological.forEach((log) => {
      const key = log.id || log.date;
      const note = log.note || "";
      const m = note.match(/Modification sur\s*[«"]([^»"]+)[»"]\s*:\s*([^()]+)/i);

      let countryName = log.countryName;
      let fields: string[] = [];

      if (m) {
        if (!countryName) countryName = m[1].trim();
        fields = m[2]
          .split(",")
          .map((s: string) => s.trim().replace(/\s*\([^)]*\)/, ""))
          .filter(Boolean);
      }

      const baseCountry = countryName
        ? COUNTRIES_DATA.find(
          (c) =>
            c.name.toLowerCase() === countryName!.toLowerCase() ||
            c.alpha3.toLowerCase() === countryName!.toLowerCase()
        )
        : null;

      if (baseCountry) {
        const canonicalName = baseCountry.name;
        if (!countryStates[canonicalName]) {
          countryStates[canonicalName] = {
            gafi: Boolean(baseCountry.gafi),
            corruption: Boolean(baseCountry.corruption),
            oecd: Boolean(baseCountry.oecd),
            terrorism: Boolean(baseCountry.terrorism),
            otherDominant: Boolean(baseCountry.otherDominant),
            otherdominant: Boolean(baseCountry.otherDominant), // alias lowercase pour la lookup
          };
        }

        const state = countryStates[canonicalName];
        const oldRisk = log.oldRisk || riskTransitionsMap[key]?.oldRisk || computeCountryRisk(state);

        const rawFields = fields.map((f) => f.toLowerCase()).join(" ");
        if (rawFields.includes("gafi") && rawFields.includes("otherdominant")) {
          state.gafi = false;
          state.otherDominant = true;
          state.otherdominant = true; // alias sync
        } else {
          if (rawFields.includes("gafi")) state.gafi = !state.gafi;
          if (rawFields.includes("corruption")) state.corruption = !state.corruption;
          if (rawFields.includes("terrorism")) state.terrorism = !state.terrorism;
          if (rawFields.includes("oecd")) state.oecd = !state.oecd;
          if (rawFields.includes("otherdominant")) {
            state.otherDominant = !state.otherDominant;
            state.otherdominant = state.otherDominant; // alias sync
          }
        }

        const newRisk = log.newRisk || riskTransitionsMap[key]?.newRisk || computeCountryRisk(state);
        stepData[key] = { oldRisk, newRisk, countryName: canonicalName, fields };
      } else {
        stepData[key] = {
          oldRisk: log.oldRisk || riskTransitionsMap[key]?.oldRisk,
          newRisk: log.newRisk || riskTransitionsMap[key]?.newRisk,
          countryName: undefined,
          fields,
        };
      }
    });

    const buckets: Record<string, any> = {};

    chronological.forEach((log) => {
      const key = log.id || log.date;
      const step = stepData[key];
      const logDate = new Date(log.date);
      const dayKey = `${logDate.getFullYear()}-${String(logDate.getMonth() + 1).padStart(2, "0")}-${String(
        logDate.getDate()
      ).padStart(2, "0")}`;

      if (step?.countryName) {
        const groupKey = `country:${step.countryName.toLowerCase()}:${dayKey}`;
        if (!buckets[groupKey]) {
          buckets[groupKey] = {
            isCountryGroup: true,
            countryName: step.countryName,
            dayKey,
            startRisk: step.oldRisk,
            endRisk: step.newRisk,
            fields: [...step.fields],
            latestLog: log,
            count: 1,
          };
        } else {
          const bucket = buckets[groupKey];
          bucket.count += 1;
          bucket.endRisk = step.newRisk;
          step.fields.forEach((f) => {
            if (!bucket.fields.some((x: string) => x.toLowerCase() === f.toLowerCase())) {
              bucket.fields.push(f);
            }
          });
          bucket.latestLog = log;
        }
      } else {
        const groupKey = `item:${key}`;
        buckets[groupKey] = {
          isCountryGroup: false,
          latestLog: log,
          startRisk: step?.oldRisk,
          endRisk: step?.newRisk,
          count: 1,
        };
      }
    });

    const consolidated: any[] = [];

    // Mapping facteur dashboard → clé override
    const factorToCategory: Record<string, string> = {
      'Pays': 'country',
      'Gouvernorats': 'gov',
      'Produits': 'product',
      'Voie de distribution / Vente': 'dist',
      'Activité P. Morales': 'moral',
      'Profession PP': 'profession',
    };

    // Résoudre le commentaire depuis les overrides actuels pour les anciens logs
    const resolveComment = (log: any): string => {
      if (log.itemComment) return log.itemComment;
      // Extraire le nom de l'item depuis la note
      const noteMatch = (log.note || '').match(/Modification sur\s*[«"]([^»"]+)[»"]/i);
      const itemName = noteMatch ? noteMatch[1].trim() : (log.countryName || '');
      if (!itemName) return '';
      // Déduire la catégorie override depuis factors
      const factor = (log.factors || [])[0] || '';
      const catKey = factorToCategory[factor] || log.category || '';
      if (!catKey || !(matrixOverrides as any)[catKey]) return '';
      const catOverrides = (matrixOverrides as any)[catKey] as Record<string, any>;
      // Chercher d'abord par nom exact, puis insensible à la casse
      const itemObj = catOverrides[itemName]
        || Object.values(catOverrides).find((_v, i) =>
          Object.keys(catOverrides)[i].toLowerCase() === itemName.toLowerCase()
        )
        || null;
      if (!itemObj) return '';
      return (itemObj['other'] as string) || (itemObj['comment'] as string) || '';
    };

    Object.values(buckets).forEach((bucket) => {
      if (bucket.isCountryGroup) {
        const latest = bucket.latestLog;
        const fieldsStr = bucket.fields.join(", ");
        // État final : priorité à changedFields (tout type de catégorie), puis finalValues (pays uniquement), puis calcul local
        const finalState = latest.changedFields || latest.finalValues || countryStates[bucket.countryName] || null;
        consolidated.push({
          ...latest,
          id: `consolidated-${bucket.countryName}-${bucket.dayKey}`,
          date: latest.date,
          user: latest.user,
          factors: latest.factors || ["PAYS"],
          countryName: bucket.countryName,
          oldRisk: bucket.startRisk,
          newRisk: bucket.endRisk,
          note: `Modification sur « ${bucket.countryName} » : ${fieldsStr}`,
          groupedCount: bucket.count,
          finalState,
          itemComment: resolveComment({ ...latest, countryName: bucket.countryName }),
        });
      } else {
        const latestLog = bucket.latestLog;
        // Pour les non-pays (gouvernorats, produits, etc.) : utiliser changedFields
        const finalState = latestLog.changedFields || null;
        consolidated.push({
          ...latestLog,
          oldRisk: bucket.startRisk,
          newRisk: bucket.endRisk,
          groupedCount: 1,
          finalState,
          itemComment: resolveComment(latestLog),
        });
      }
    });

    return consolidated.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [dashboardRiskFactorLogs, riskTransitionsMap, matrixOverrides]);

  const renderRiskTransition = (transition?: { oldRisk?: string; newRisk?: string }) => {
    if (!transition || !transition.oldRisk || !transition.newRisk) return null;
    const isElevated = transition.newRisk === "RE" && transition.oldRisk !== "RE";
    const isReduced = (transition.oldRisk === "RE" && transition.newRisk !== "RE") || (transition.oldRisk === "RM" && transition.newRisk === "RF");

    const getRiskChip = (r: string) => {
      switch (r) {
        case "RE":
          return "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800";
        case "RM":
          return "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800";
        case "RF":
          return "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800";
        default:
          return "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700";
      }
    };

    return (
      <span
        className={cn(
          "inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-black border shadow-2xs tracking-tight",
          isReduced
            ? "bg-emerald-50/70 border-emerald-200/80 dark:bg-emerald-950/20 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200"
            : isElevated
              ? "bg-rose-50/70 border-rose-200/80 dark:bg-rose-950/20 dark:border-rose-800/60 text-rose-900 dark:text-rose-200"
              : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300"
        )}
        title={`Transition de risque : ${transition.oldRisk} → ${transition.newRisk}`}
      >
        <span className={cn("px-1.5 py-0.2 rounded font-black border text-[8.5px]", getRiskChip(transition.oldRisk))}>
          {transition.oldRisk}
        </span>
        <span className="text-slate-400 dark:text-slate-500 font-black text-[9px]">→</span>
        <span className={cn("px-1.5 py-0.2 rounded font-black border text-[8.5px]", getRiskChip(transition.newRisk))}>
          {transition.newRisk}
        </span>
      </span>
    );
  };

  const getMatrixFactorConfig = (factorName?: string) => {
    const norm = (factorName || "").toLowerCase().trim();
    if (norm.includes("pays") || norm.includes("country") || norm.includes("géo") || norm.includes("geo")) {
      return {
        label: "PAYS",
        icon: "🌍",
        badgeClass: "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-700 shadow-2xs",
        borderClass: "border-l-blue-500",
        avatarClass: "bg-blue-500/15 text-blue-700 dark:text-blue-300",
        cardBg: "bg-blue-50/30 dark:bg-blue-950/10",
      };
    }
    if (norm.includes("profession") || norm.includes("pp")) {
      return {
        label: "PROFESSION",
        icon: "👤",
        badgeClass: "bg-cyan-100 text-cyan-800 border-cyan-300 dark:bg-cyan-950/70 dark:text-cyan-300 dark:border-cyan-700 shadow-2xs",
        borderClass: "border-l-cyan-500",
        avatarClass: "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300",
        cardBg: "bg-cyan-50/30 dark:bg-cyan-950/10",
      };
    }
    if (norm.includes("activité") || norm.includes("activite") || norm.includes("morale") || norm.includes("pm")) {
      return {
        label: "ACTIVITÉ PM",
        icon: "🏢",
        badgeClass: "bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700 shadow-2xs",
        borderClass: "border-l-rose-500",
        avatarClass: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
        cardBg: "bg-rose-50/30 dark:bg-rose-950/10",
      };
    }
    if (norm.includes("gouv") || norm.includes("gov")) {
      return {
        label: "GOUVERNORAT",
        icon: "🗺️",
        badgeClass: "bg-violet-100 text-violet-800 border-violet-300 dark:bg-violet-950/70 dark:text-violet-300 dark:border-violet-700 shadow-2xs",
        borderClass: "border-l-violet-500",
        avatarClass: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
        cardBg: "bg-violet-50/30 dark:bg-violet-950/10",
      };
    }
    if (norm.includes("produit")) {
      return {
        label: "PRODUIT",
        icon: "📦",
        badgeClass: "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700 shadow-2xs",
        borderClass: "border-l-amber-500",
        avatarClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
        cardBg: "bg-amber-50/30 dark:bg-amber-950/10",
      };
    }
    if (norm.includes("voie") || norm.includes("canal") || norm.includes("dist") || norm.includes("vente")) {
      return {
        label: "DISTRIBUTION",
        icon: "🔗",
        badgeClass: "bg-emerald-100 text-emerald-800 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700 shadow-2xs",
        borderClass: "border-l-emerald-500",
        avatarClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        cardBg: "bg-emerald-50/30 dark:bg-emerald-950/10",
      };
    }
    return {
      label: (factorName || "MATRICE").toUpperCase(),
      icon: "⚙️",
      badgeClass: "bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 shadow-2xs",
      borderClass: "border-l-slate-400",
      avatarClass: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
      cardBg: "bg-slate-50/40 dark:bg-slate-900/10",
    };
  };

  const renderHighlightedNote = (note: string, finalState?: Record<string, boolean> | null, itemComment?: string) => {
    if (!note) return null;
    const m = note.match(/Modification sur\s*[«"]([^»"]+)[»"]\s*:\s*(.+)/i);
    if (!m) {
      return (
        <p className="text-[10px] text-slate-600 dark:text-slate-400 font-medium leading-relaxed break-words">
          &ldquo;{note}&rdquo;
        </p>
      );
    }

    const itemName = m[1].trim();
    const rawParams = m[2].trim();
    const allParams = rawParams
      .split(",")
      .map(p => p.trim())
      .filter(Boolean);

    const criteriaLabels: Record<string, string> = {
      gafi: "GAFI",
      otherdominant: "Autre facteur dominant",
      other: "Autre critère",
      corruption: "Corruption",
      oecd: "OCDE",
      terrorism: "Terrorisme",
      border: "Zone frontalière",
      port: "Port int.",
      airport: "Aéroport",
      market: "Contrebande",
      cash: "Argent liquide",
      objects: "Objets valeur",
      volume: "Volume élevé",
      noinfo: "Manque info",
      complexeval: "Éval. difficile",
      intermediary: "Intermédiation",
      liquid: "Liquidité",
      forex: "Devises",
      highvalue: "Capital élevé",
      fraud: "Fraude",
      countrylistnotes: "Note ajoutée",
      cap: "Capitalisation",
      complex: "Contrôle complexe",
      noncompliance: "Non-soumission",
      noculture: "Pas de culture",
      nocontact: "Sans contact",
      nooriginals: "Sans originaux",
    };

    // Afficher uniquement les paramètres dont la valeur finale est true
    // Lookup insensible à la casse (countryStates utilise camelCase, les clés de la note sont en lowercase)
    let params = allParams;
    if (finalState) {
      params = allParams.filter(param => {
        const key = param.toLowerCase().replace(/\s*\([^)]*\)/, "").replace(/\s+/g, "");
        const matchKey = Object.keys(finalState).find(k => k.toLowerCase() === key);
        return matchKey ? finalState[matchKey] === true : false;
      });
      // Fallback : si aucun paramètre à true, afficher tous
      if (params.length === 0) params = allParams;
    }

    return (
      <div className="text-[10px] text-slate-600 dark:text-slate-400 font-medium leading-relaxed break-words space-y-1">
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          <span className="text-slate-500 dark:text-slate-400">Sur</span>
          <span className="font-extrabold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 px-1.5 py-0.5 rounded-md border border-slate-200 dark:border-slate-700 shadow-2xs">
            « {itemName} »
          </span>
          <span className="text-slate-400 font-bold">:</span>
          <div className="inline-flex flex-wrap gap-1">
            {params.map((param, idx) => {
              const cleanParam = param.toLowerCase().replace(/\s*\([^)]*\)/, "");
              const displayLabel = criteriaLabels[cleanParam] || param;
              const isOtherParam = ['otherdominant', 'other'].includes(cleanParam.replace(/\s+/g, ''));
              return (
                <React.Fragment key={idx}>
                  <span
                    className="inline-flex items-center text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-900 dark:text-amber-200 border border-amber-300/60 dark:border-amber-700/60 shadow-2xs"
                  >
                    {displayLabel}
                  </span>
                  {isOtherParam && itemComment && (
                    <span className="inline-flex items-center text-[9px] italic px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200/60 dark:border-slate-700/40">
                      {itemComment}
                    </span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>
    );
  };

  // Real-time Firestore listener for collaborative risk factor logs
  React.useEffect(() => {
    const handleLogsCleared = () => {
      setRiskFactorLogs([]);
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === "risk_factor_logs") {
        try {
          setRiskFactorLogs(e.newValue ? JSON.parse(e.newValue) : []);
        } catch {
          setRiskFactorLogs([]);
        }
      }
    };

    window.addEventListener("risk_factor_logs_cleared", handleLogsCleared);
    window.addEventListener("storage", handleStorage);

    if (!isFirebaseConfigured || !db) {
      // Fallback to localStorage if Firestore not configured
      try {
        const stored = localStorage.getItem("risk_factor_logs");
        if (stored) setRiskFactorLogs(JSON.parse(stored));
      } catch { }
      return () => {
        window.removeEventListener("risk_factor_logs_cleared", handleLogsCleared);
        window.removeEventListener("storage", handleStorage);
      };
    }
    let unsubscribe: (() => void) | undefined;
    (async () => {
      const { collection, onSnapshot, query, orderBy } = await import("firebase/firestore");
      const q = query(collection(db, "riskFactorLogs"), orderBy("date", "desc"));
      unsubscribe = onSnapshot(q, (snapshot) => {
        const logs = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
        setRiskFactorLogs(logs);
      });
    })();
    return () => {
      if (unsubscribe) unsubscribe();
      window.removeEventListener("risk_factor_logs_cleared", handleLogsCleared);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);


  React.useEffect(() => {
    setIsClient(true);
  }, []);

  React.useEffect(() => {
    const fetchRegtoolsHistory = async () => {
      let reportsList: any[] = [];
      // 1. Fetch from Firestore if configured
      if (isFirebaseConfigured && db) {
        try {
          const { collection, getDocs, orderBy, query } = await import("firebase/firestore");
          const q = query(collection(db, "regtoolsHistory"), orderBy("savedAt", "desc"));
          const querySnapshot = await getDocs(q);
          querySnapshot.forEach((docSnap) => {
            reportsList.push({ id: docSnap.id, ...docSnap.data() });
          });
        } catch (err) {
          console.error("Erreur lors de la lecture de l'historique Firestore :", err);
        }
      }

      // 2. Load from localStorage as fallback or merge
      try {
        const localHistoryJSON = localStorage.getItem("regtools_history_list");
        if (localHistoryJSON) {
          const localList = JSON.parse(localHistoryJSON);
          localList.forEach((localReport: any) => {
            if (!reportsList.some(r => r.monthKey === localReport.monthKey)) {
              reportsList.push(localReport);
            }
          });
        }
      } catch (err) {
        console.error("Erreur lors de la lecture de l'historique local :", err);
      }

      // Fetch full details if needed (especially agencyStats)
      for (let i = 0; i < reportsList.length; i++) {
        const r = reportsList[i];
        if (!r.agencyStats) {
          try {
            const fullLocalReportJSON = localStorage.getItem(`regtools_report_${r.monthKey}`);
            if (fullLocalReportJSON) {
              const fullLocal = JSON.parse(fullLocalReportJSON);
              reportsList[i] = { ...reportsList[i], ...fullLocal };
            }
          } catch (e) {
            console.error(e);
          }
        }
      }

      // Sort chronologically descending (e.g. 012027 before 122026)
      reportsList.sort((a, b) => compareMonthKeysDesc(a.monthKey, b.monthKey));
      setRegtoolsHistory(reportsList);

      // Load frozen annual archives (regtoolsAnnualReports + localStorage fallback)
      const archivesList: AnnualArchiveRecord[] = [];
      if (isFirebaseConfigured && db) {
        try {
          const { collection, getDocs } = await import("firebase/firestore");
          const annSnap = await getDocs(collection(db, "regtoolsAnnualReports"));
          annSnap.forEach((docSnap) => {
            const d = docSnap.data() as AnnualArchiveRecord;
            if (d && d.year) archivesList.push({ ...d, yearKey: docSnap.id });
          });
        } catch (annErr) {
          console.warn("Erreur lecture archives annuelles Firestore:", annErr);
        }
      }
      try {
        const localAnnJSON = localStorage.getItem("regtools_annual_archives_list");
        if (localAnnJSON) {
          const localAnn: AnnualArchiveRecord[] = JSON.parse(localAnnJSON);
          localAnn.forEach((a) => {
            if (!archivesList.some((x) => Number(x.year) === Number(a.year))) {
              archivesList.push(a);
            }
          });
        }
      } catch (e) {
        console.warn("Erreur lecture archives annuelles locales:", e);
      }
      archivesList.sort((a, b) => Number(b.year) - Number(a.year));
      setAnnualArchives(archivesList);

      setLoadingRegtools(false);
    };

    fetchRegtoolsHistory();
  }, []);

  // ── Sync workflows breakdown by category (LAB/FT, Veille Réglementaire) ──
  React.useEffect(() => {
    if (!isFirebaseConfigured || !db) return;
    let unsub = () => { };
    import("firebase/firestore").then(({ collection, query, onSnapshot }) => {
      const q = query(collection(db, 'workflows'));
      unsub = onSnapshot(q, (snapshot) => {
        let labFt = 0;
        let veille = 0;
        snapshot.docs.forEach((d) => {
          const data = d.data();
          const tags = data.tags || [];
          if (tags.includes('Veille Réglementaire')) {
            veille++;
          } else {
            labFt++;
          }
        });
        const total = snapshot.docs.length || (labFt + veille);
        setWorkflowsStats({
          total,
          byCategory: {
            'LAB/FT': labFt,
            'Veille Réglementaire': veille,
          }
        });
      }, (err) => {
        console.warn("Erreur chargement workflows pour dashboard:", err);
      });
    }).catch(e => console.warn(e));

    return () => unsub();
  }, []);

  // Group reports by month (e.g. "Juin 2026")
  const reportsByMonth = React.useMemo(() => {
    const groups: Record<string, any[]> = {};
    regtoolsHistory.forEach(r => {
      const label = r.monthLabel || "Inconnu";
      if (!groups[label]) groups[label] = [];
      groups[label].push(r);
    });
    return groups;
  }, [regtoolsHistory]);

  const latestMonthLabel = React.useMemo(() => {
    if (regtoolsHistory.length === 0) return null;
    const sorted = [...regtoolsHistory].sort((a, b) => {
      const sa = parseMonthKeyParts(a.monthKey || "").sortScore;
      const sb = parseMonthKeyParts(b.monthKey || "").sortScore;
      if (sb !== sa) return sb - sa;
      return new Date(b.savedAt || 0).getTime() - new Date(a.savedAt || 0).getTime();
    });
    return sorted[0].monthLabel;
  }, [regtoolsHistory]);

  const latestReports = React.useMemo(() => {
    if (!latestMonthLabel) return [];
    return regtoolsHistory.filter(r => r.monthLabel === latestMonthLabel);
  }, [regtoolsHistory, latestMonthLabel]);

  const latestGlobalStats = React.useMemo(() => {
    let total = 0;
    let missing = 0;
    latestReports.forEach(r => {
      if (r.globalStats) {
        total += r.globalStats.total || 0;
        missing += r.globalStats.missing || 0;
      }
    });
    const existing = total - missing;
    const pctMissing = total > 0 ? parseFloat(((missing / total) * 100).toFixed(2)) : 0;
    const pctExisting = total > 0 ? parseFloat(((existing / total) * 100).toFixed(2)) : 0;
    return { total, missing, existing, pctMissing, pctExisting };
  }, [latestReports]);

  // ── Monthly KYC Compliance Trends (Combiné, Non-Vie, Vie) ──
  const kycMonthlyTrends = React.useMemo(() => {
    const groups: Record<string, {
      baseMonthKey: string;
      monthLabel: string;
      shortLabel: string;
      date: Date;
      nsTotal: number;
      nsExisting: number;
      nsPct: number | null;
      vieTotal: number;
      vieExisting: number;
      viePct: number | null;
      total: number;
      existing: number;
      combinedPct: number;
    }> = {};

    regtoolsHistory.forEach(r => {
      const monthKey = String(r.monthKey || "");
      const baseKey = monthKey.replace(/_(NS|VIE)$/i, "").substring(0, 6);
      if (!baseKey || baseKey.length < 6) return;

      const type = r.reconciliationType || (monthKey.includes("VIE") ? "VIE" : "NS");

      if (!groups[baseKey]) {
        const monthNum = parseInt(baseKey.substring(0, 2), 10);
        const yearNum = parseInt(baseKey.substring(2), 10);
        const dateObj = new Date(yearNum, monthNum - 1, 1);
        const monthNames = ["Janv.", "Févr.", "Mars", "Avr.", "Mai", "Juin", "Juil.", "Août", "Sept.", "Oct.", "Nov.", "Déc."];
        const shortLabel = monthNames[monthNum - 1] || baseKey;

        groups[baseKey] = {
          baseMonthKey: baseKey,
          monthLabel: r.monthLabel || `${shortLabel} ${yearNum}`,
          shortLabel,
          date: dateObj,
          nsTotal: 0,
          nsExisting: 0,
          nsPct: null,
          vieTotal: 0,
          vieExisting: 0,
          viePct: null,
          total: 0,
          existing: 0,
          combinedPct: 0,
        };
      }

      const total = r.globalStats?.totalAdherents || r.globalStats?.total || 0;
      const exist = r.globalStats?.existing ?? (total - (r.globalStats?.missing || 0));
      const pct = r.globalStats?.pctExisting !== undefined ? Number(r.globalStats.pctExisting) : (total > 0 ? parseFloat(((exist / total) * 100).toFixed(2)) : null);

      if (type === "VIE") {
        groups[baseKey].vieTotal += total;
        groups[baseKey].vieExisting += exist;
        groups[baseKey].viePct = pct !== null ? parseFloat(Number(pct).toFixed(2)) : null;
      } else {
        groups[baseKey].nsTotal += total;
        groups[baseKey].nsExisting += exist;
        groups[baseKey].nsPct = pct !== null ? parseFloat(Number(pct).toFixed(2)) : null;
      }

      groups[baseKey].total += total;
      groups[baseKey].existing += exist;
    });

    // Compute weighted combinedPct and sort chronologically (oldest to newest for trend chart)
    const sorted = Object.values(groups)
      .map(item => {
        const combined = item.total > 0
          ? parseFloat(((item.existing / item.total) * 100).toFixed(2))
          : (item.nsPct ?? item.viePct ?? 0);
        return {
          ...item,
          combinedPct: combined
        };
      })
      .sort((a, b) => a.date.getTime() - b.date.getTime());

    // Latest month & previous month
    const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    const previous = sorted.length > 1 ? sorted[sorted.length - 2] : null;
    const delta = (latest && previous)
      ? parseFloat((latest.combinedPct - previous.combinedPct).toFixed(2))
      : 0;

    return {
      history: sorted,
      latest,
      previous,
      delta
    };
  }, [regtoolsHistory]);

  // Aggregate RegTools KPIs for the latest reports with robust fallback for existing items
  const latestRegtoolsKPIs = React.useMemo(() => {
    let hasKPIs = false;
    const aggregated = {
      riskLevels: { Faible: 0, Moyen: 0, Eleve: 0 },
      formTypes: {} as Record<string, number>,
      pepCount: 0,
      sanctionedCount: 0,
      treatedCount: 0,
      avgRiskValueSum: 0,
      avgRiskValueCount: 0,
      totalForms: 0
    };

    // Take stats from the first report of the latest month that has regtoolsKPIs
    // to avoid double-counting between NS and VIE portfolios matching the same regtools file.
    latestReports.forEach(r => {
      if (r.regtoolsKPIs && !hasKPIs) {
        hasKPIs = true;
        const k = r.regtoolsKPIs;

        if (k.riskLevels) {
          aggregated.riskLevels.Faible = k.riskLevels.Faible || 0;
          aggregated.riskLevels.Moyen = k.riskLevels.Moyen || 0;
          aggregated.riskLevels.Eleve = k.riskLevels.Eleve || 0;

          // Dynamically compute Eleve if it was parsed as 0 due to historical accent mismatch bugs
          const totalF = k.totalForms || 0;
          const sum = aggregated.riskLevels.Faible + aggregated.riskLevels.Moyen + aggregated.riskLevels.Eleve;
          if (aggregated.riskLevels.Eleve === 0 && totalF > sum) {
            aggregated.riskLevels.Eleve = totalF - (aggregated.riskLevels.Faible + aggregated.riskLevels.Moyen);
          }
        }

        if (k.formTypes) {
          if (Array.isArray(k.formTypes)) {
            k.formTypes.forEach((ft: any) => {
              aggregated.formTypes[ft.name] = ft.count;
            });
          } else {
            Object.entries(k.formTypes).forEach(([name, count]: any) => {
              aggregated.formTypes[name] = count;
            });
          }
        }

        aggregated.pepCount = k.pepCount || 0;
        aggregated.sanctionedCount = k.sanctionedCount || 0;
        aggregated.treatedCount = k.treatedCount || 0;
        if (k.avgRiskValue > 0) {
          aggregated.avgRiskValueSum = k.avgRiskValue;
          aggregated.avgRiskValueCount = 1;
        }
        aggregated.totalForms = k.totalForms || 0;
      }
    });

    if (!hasKPIs) {
      // Fallback/Mock data reflecting the size of the 350k entries RegTools file
      const total = 350280;
      return {
        riskLevels: {
          Faible: Math.round(total * 0.25),
          Moyen: Math.round(total * 0.60),
          Eleve: Math.round(total * 0.15)
        },
        formTypes: [
          { name: "Personne physique", count: Math.round(total * 0.70) },
          { name: "Personne morale", count: Math.round(total * 0.18) },
          { name: "Assuré personne physique", count: Math.round(total * 0.08) },
          { name: "Représentant légal", count: Math.round(total * 0.04) }
        ],
        pepCount: Math.round(total * 0.03),
        sanctionedCount: Math.round(total * 0.005),
        treatedCount: Math.round(total * 0.95),
        avgRiskValue: 48.5,
        totalForms: total,
        isFallback: true
      };
    }

    return {
      riskLevels: aggregated.riskLevels,
      formTypes: Object.entries(aggregated.formTypes)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count),
      pepCount: aggregated.pepCount,
      sanctionedCount: aggregated.sanctionedCount,
      treatedCount: aggregated.treatedCount,
      avgRiskValue: aggregated.avgRiskValueCount > 0 ? parseFloat((aggregated.avgRiskValueSum / aggregated.avgRiskValueCount).toFixed(2)) : 0,
      totalForms: aggregated.totalForms,
      isFallback: false
    };
  }, [latestReports]);

  const riskLevelChartData = React.useMemo(() => {
    if (!latestRegtoolsKPIs) return [];
    return [
      { name: "Faible", value: latestRegtoolsKPIs.riskLevels.Faible, fill: "#10b981" },
      { name: "Moyen", value: latestRegtoolsKPIs.riskLevels.Moyen, fill: "#f59e0b" },
      { name: "Élevé", value: latestRegtoolsKPIs.riskLevels.Eleve, fill: "#ef4444" }
    ];
  }, [latestRegtoolsKPIs]);

  const formTypesChartData = React.useMemo(() => {
    if (!latestRegtoolsKPIs || !latestRegtoolsKPIs.formTypes) return [];
    return latestRegtoolsKPIs.formTypes.slice(0, 8);
  }, [latestRegtoolsKPIs]);

  // Année active la plus récente + bilan annuel pondéré (depuis archive figée ou calcul direct)
  const activeAnnualYear = React.useMemo(() => {
    return extractAvailableYears(regtoolsHistory, annualArchives)[0] || new Date().getFullYear();
  }, [regtoolsHistory, annualArchives]);

  const dashboardAnnualArchive = React.useMemo(() => {
    return annualArchives.find((a) => Number(a.year) === activeAnnualYear) || null;
  }, [annualArchives, activeAnnualYear]);

  const dashboardAnnualSummary = React.useMemo(() => {
    const live = computeAnnualSummary(regtoolsHistory, activeAnnualYear, undefined, getAgencyGeography);
    if (
      dashboardAnnualArchive?.summary &&
      live.monthsCount <= (dashboardAnnualArchive.summary.monthsCount || 0)
    ) {
      return dashboardAnnualArchive.summary;
    }
    return live;
  }, [regtoolsHistory, activeAnnualYear, dashboardAnnualArchive]);

  // Regional breakdown by delegation — average across all months of the active year
  const delegationStats = React.useMemo(() => {
    // Filter reports belonging to the active year via monthKey (fallback savedAt)
    const currentYearReports = regtoolsHistory.filter(r => getReportYear(r) === activeAnnualYear);

    // Collect unique base months within the year (avoid counting NS and VIE separately)
    const monthKeys = Array.from(new Set(currentYearReports.map((r: any) => stripPortfolioSuffix(r.monthKey)).filter(Boolean)));
    const numberOfMonths = monthKeys.length || 1;

    // Accumulate totals per delegation across all months of the year
    const delMap: Record<string, { name: string; total: number; missing: number }> = {};

    currentYearReports.forEach(r => {
      const stats = r.agencyStats || [];
      stats.forEach((stat: any) => {
        const geo = getAgencyGeography(stat.agence, stat.nom);
        const delName = geo.delegation || "Autre";
        if (!delMap[delName]) {
          delMap[delName] = { name: delName, total: 0, missing: 0 };
        }
        delMap[delName].total += stat.total || 0;
        delMap[delName].missing += stat.missing || 0;
      });
    });

    return Object.values(delMap).map(del => {
      const existing = del.total - del.missing;
      // Average pctMissing across the number of distinct months recorded
      const pctMissing = del.total > 0 ? parseFloat(((del.missing / del.total) * 100).toFixed(2)) : 0;
      const pctExisting = del.total > 0 ? parseFloat(((existing / del.total) * 100).toFixed(2)) : 0;
      return {
        ...del,
        existing,
        pctMissing,
        pctExisting,
        numberOfMonths
      };
      // Normalize dependency check for delegationStats
    }).sort((a, b) => b.pctMissing - a.pctMissing);
  }, [regtoolsHistory, activeAnnualYear]);

  // Top 5 critical agencies (highest missing rates)
  const criticalAgencies = React.useMemo(() => {
    const agencyMap: Record<string, { code: string; nom: string; type: string; total: number; missing: number }> = {};

    latestReports.forEach(r => {
      const stats = r.agencyStats || [];
      stats.forEach((stat: any) => {
        const code = stat.agence;
        const type = stat.type || "Inconnu";

        // Filter based on active filter tab
        if (criticalTypeFilter === "Agence" && type !== "Agence") return;
        if (criticalTypeFilter === "Succursale" && type !== "Succursale") return;

        if (!agencyMap[code]) {
          agencyMap[code] = {
            code,
            nom: stat.nom,
            type,
            total: 0,
            missing: 0
          };
        }
        agencyMap[code].total += stat.total || 0;
        agencyMap[code].missing += stat.missing || 0;
      });
    });

    return Object.values(agencyMap)
      .map(a => {
        const existing = a.total - a.missing;
        const pctMissing = a.total > 0 ? parseFloat(((a.missing / a.total) * 100).toFixed(2)) : 0;
        const pctExisting = a.total > 0 ? parseFloat(((existing / a.total) * 100).toFixed(2)) : 0;
        return {
          ...a,
          existing,
          pctMissing,
          pctExisting
        };
      })
      .filter(a => a.total >= 5) // Exclude very small sample size
      .sort((a, b) => b.pctMissing - a.pctMissing)
      .slice(0, 5);
  }, [latestReports, criticalTypeFilter]);

  // Monthly trends for line chart
  const monthlyTrendStats = React.useMemo(() => {
    const trend: any[] = [];
    Object.entries(reportsByMonth).forEach(([label, reports]) => {
      let total = 0;
      let missing = 0;
      reports.forEach(r => {
        if (r.globalStats) {
          total += r.globalStats.total || 0;
          missing += r.globalStats.missing || 0;
        }
      });
      const pctMissing = total > 0 ? parseFloat(((missing / total) * 100).toFixed(2)) : 0;
      const pctExisting = total > 0 ? parseFloat((((total - missing) / total) * 100).toFixed(2)) : 0;

      const minSavedAt = reports.reduce((min, r) => r.savedAt < min ? r.savedAt : min, reports[0].savedAt);
      const sortScore = Math.max(...reports.map(r => parseMonthKeyParts(r.monthKey || "").sortScore));

      trend.push({
        month: label,
        savedAt: minSavedAt,
        sortScore,
        total,
        missing,
        pctMissing,
        pctExisting
      });
    });

    return trend.sort((a, b) => {
      if (a.sortScore !== b.sortScore) return a.sortScore - b.sortScore;
      return new Date(a.savedAt).getTime() - new Date(b.savedAt).getTime();
    });
  }, [reportsByMonth]);

  // NS vs VIE Portfolio Comparison for the latest month
  const portfolioComparison = React.useMemo(() => {
    let nsTotal = 0;
    let nsMissing = 0;
    let vieTotal = 0;
    let vieMissing = 0;

    latestReports.forEach(r => {
      if (r.reconciliationType === "NS") {
        nsTotal += r.globalStats?.total || 0;
        nsMissing += r.globalStats?.missing || 0;
      } else if (r.reconciliationType === "VIE") {
        vieTotal += r.globalStats?.total || 0;
        vieMissing += r.globalStats?.missing || 0;
      }
    });

    const nsPctMissing = nsTotal > 0 ? parseFloat(((nsMissing / nsTotal) * 100).toFixed(2)) : 0;
    const viePctMissing = vieTotal > 0 ? parseFloat(((vieMissing / vieTotal) * 100).toFixed(2)) : 0;

    return [
      { name: "Non-Vie (NS)", total: nsTotal, missing: nsMissing, pctMissing: nsPctMissing, fill: "#2563eb" },
      { name: "Assurance VIE", total: vieTotal, missing: vieMissing, pctMissing: viePctMissing, fill: "#c084fc" }
    ].filter(p => p.total > 0);
  }, [latestReports]);

  const monthlyKycTrendIndicator = React.useMemo(() => {
    if (monthlyTrendStats.length < 2) return null;
    const current = monthlyTrendStats[monthlyTrendStats.length - 1];
    const previous = monthlyTrendStats[monthlyTrendStats.length - 2];
    const diff = parseFloat((current.pctMissing - previous.pctMissing).toFixed(2));
    return {
      diff,
      improved: diff < 0
    };
  }, [monthlyTrendStats]);

  // ── 360° Composite GRC Health Index — scores from available source data only ──
  const [showGrcExplainer, setShowGrcExplainer] = React.useState(false);

  const grcCompositePillars = React.useMemo(() => {
    // KYC : moyenne arithmétique des taux mensuels réellement présents dans RegTools.
    const monthlyRates = Object.values(reportsByMonth).map((monthReports: any[]) => {
      let total = 0;
      let missing = 0;
      monthReports.forEach((report: any) => {
        if (report.globalStats) {
          total += report.globalStats.total || 0;
          missing += report.globalStats.missing || 0;
        }
      });
      return total > 0 ? ((total - missing) / total) * 100 : null;
    }).filter((rate): rate is number => rate !== null);
    const kycPresenceRate = monthlyRates.length > 0
      ? Math.round(monthlyRates.reduce((sum, rate) => sum + rate, 0) / monthlyRates.length)
      : null;
    const monthCount = monthlyRates.length;

    // Les 5 processus sont le référentiel métier déjà affiché ; le nombre actif
    // vient du registre Firestore (activeWorkflows est un objet, pas un tableau).
    const activeWfCount = Object.keys(activeWorkflows || {}).length;
    const requiredWorkflowCount = 5;
    const today = startOfDay(new Date());
    const elapsedEvents = timelineEvents.filter((event) => {
      if (!event.date) return false;
      const eventDate = parseISO(String(event.date));
      return !Number.isNaN(eventDate.getTime()) && isBefore(eventDate, today);
    });
    const overdueEvents = elapsedEvents.filter((event) => !event.validated).length;
    const deadlineScore = elapsedEvents.length > 0
      ? Math.round(((elapsedEvents.length - overdueEvents) / elapsedEvents.length) * 100)
      : null;
    const workflowCoverageScore = Math.min(100, Math.round((activeWfCount / requiredWorkflowCount) * 100));
    const workflowSourceAvailable = workflowDataStatus === "real" || workflowDataStatus === "empty" || workflowDataStatus === "demo";
    const veilleScore = workflowSourceAvailable
      ? (deadlineScore === null ? workflowCoverageScore : Math.round((workflowCoverageScore + deadlineScore) / 2))
      : null;

    const riskSourceAvailable = riskDataStatus === "real" || riskDataStatus === "demo";
    const totalRisks = risks.length;
    const controlledRisks = risks.filter((risk) => risk.riskLevel === "Faible" || risk.riskLevel === "Modéré").length;
    const riskScore = riskSourceAvailable && totalRisks > 0
      ? Math.round((controlledRisks / totalRisks) * 100)
      : null;

    const documentSourceAvailable = documentsDataStatus === "real" || documentsDataStatus === "demo";
    const totalDocs = documents.length;
    const conformDocs = documents.filter((document) => document.status === "Validé" || document.status === "Conforme").length;
    const docScore = documentSourceAvailable && totalDocs > 0
      ? Math.round((conformDocs / totalDocs) * 100)
      : null;

    const riskRatioText = riskScore !== null
      ? controlledRisks + "/" + totalRisks + " risques sous contrôle (" + riskScore + "%)"
      : riskDataStatus === "empty" ? "Aucun risque enregistré"
        : riskDataStatus === "error" ? "Source risques indisponible"
          : "Données risques en cours de chargement";
    const documentRatioText = docScore !== null
      ? conformDocs + "/" + totalDocs + " documents validés (" + docScore + "%)"
      : documentsDataStatus === "empty" ? "Aucun document enregistré"
        : documentsDataStatus === "error" ? "Source documentaire indisponible"
          : "Données documentaires en cours de chargement";
    const workflowRatioText = veilleScore !== null
      ? activeWfCount + "/" + requiredWorkflowCount + " flux actifs • " + overdueEvents + " retard(s)"
      : "Source workflows indisponible";

    const pillars = [
      {
        id: "lab",
        name: "Connaissance client (KYC)",
        score: kycPresenceRate,
        weight: 35,
        color: "#f43f5e",
        textClass: "text-rose-400",
        bgBar: "bg-rose-500",
        route: "/regtools-diff",
        icon: ShieldAlert,
        ratioText: kycPresenceRate === null
          ? "Aucun rapport KYC exploitable"
          : "Moyenne KYC (" + monthCount + " mois) : " + kycPresenceRate + "%",
        formula: monthCount > 0
          ? "Moyenne arithmétique des taux mensuels de dossiers KYC présents."
          : "Non calculé tant qu'aucun rapport mensuel KYC n'est disponible.",
        source: "Rapprochement RegTools — rapports mensuels enregistrés",
        detail: kycPresenceRate === null
          ? "Aucune valeur de remplacement n'est utilisée."
          : "Calculé à partir des " + monthCount + " mois contenant un total KYC supérieur à zéro."
      },
      {
        id: "veille",
        name: "Veille & Workflows",
        score: veilleScore,
        weight: 25,
        color: "#818cf8",
        textClass: "text-indigo-400",
        bgBar: "bg-indigo-500",
        route: "/admin/workflows",
        icon: Workflow,
        ratioText: workflowRatioText,
        formula: deadlineScore === null
          ? "Flux actifs / 5 processus de référence."
          : "(Couverture des processus + échéances passées respectées) / 2.",
        source: "Registre des workflows et échéancier réglementaire",
        detail: deadlineScore === null
          ? "Aucune échéance passée disponible ; le score repose sur la couverture des workflows."
          : activeWfCount + " flux actifs sur " + requiredWorkflowCount + " attendus ; " + (elapsedEvents.length - overdueEvents) + " échéance(s) respectée(s) sur " + elapsedEvents.length + "."
      },
      {
        id: "risques",
        name: "Maîtrise des Risques",
        score: riskScore,
        weight: 25,
        color: "#fbbf24",
        textClass: "text-amber-400",
        bgBar: "bg-amber-500",
        route: "/risk-mapping",
        icon: TrendingUp,
        ratioText: riskRatioText,
        formula: totalRisks > 0
          ? "(Risques Faibles ou Modérés / Total des risques enregistrés) × 100."
          : "Non calculé tant qu'aucun risque n'est enregistré.",
        source: "Cartographie & Matrice des Risques 5x5",
        detail: riskScore === null
          ? "Aucune valeur de remplacement n'est utilisée."
          : controlledRisks + " risque(s) sur " + totalRisks + " sont classés Faibles ou Modérés."
      },
      {
        id: "docs",
        name: "Preuves & Documents",
        score: docScore,
        weight: 15,
        color: "#34d399",
        textClass: "text-emerald-400",
        bgBar: "bg-emerald-500",
        route: "/documents",
        icon: FileText,
        ratioText: documentRatioText,
        formula: totalDocs > 0
          ? "(Documents Validés / Total des documents enregistrés) × 100."
          : "Non calculé tant qu'aucun document n'est enregistré.",
        source: "Référentiel GED & preuves d'audit",
        detail: docScore === null
          ? "Aucune valeur de remplacement n'est utilisée."
          : conformDocs + " document(s) sur " + totalDocs + " sont validés."
      }
    ];

    const availablePillars = pillars.filter((pillar) => pillar.score !== null);
    const availableWeight = availablePillars.reduce((sum, pillar) => sum + pillar.weight, 0);
    const compositeScore = availableWeight > 0
      ? Math.round(availablePillars.reduce((sum, pillar) => sum + (pillar.score as number) * pillar.weight, 0) / availableWeight)
      : null;
    const isDemo = !isFirebaseConfigured
      || riskDataStatus === "demo"
      || documentsDataStatus === "demo"
      || workflowDataStatus === "demo";
    const isPartial = availableWeight < 100;
    const statusLabel = compositeScore === null
      ? "DONNÉES INSUFFISANTES"
      : isPartial ? "SCORE PARTIEL"
        : compositeScore >= 85 ? "SANTÉ CONFORMITÉ OPTIMALE"
          : compositeScore >= 70 ? "CONFORMITÉ SATISFAISANTE"
            : "ATTENTION REQUISE";
    const statusBadgeClass = compositeScore === null
      ? "border-slate-500/40 text-slate-300 bg-slate-500/15"
      : isPartial
        ? "border-amber-500/40 text-amber-300 bg-amber-500/15"
        : compositeScore >= 85
          ? "border-emerald-500/40 text-emerald-300 bg-emerald-500/15 ring-1 ring-emerald-500/20"
          : compositeScore >= 70
            ? "border-amber-500/40 text-amber-300 bg-amber-500/15 ring-1 ring-amber-500/20"
            : "border-rose-500/40 text-rose-300 bg-rose-500/15 ring-1 ring-rose-500/20";
    const formulaText = "Somme(score × poids) ÷ poids disponible (" + availableWeight + "%).";
    const calculationText = availablePillars.length > 0
      ? availablePillars.map((pillar) => "(" + pillar.score + "% × " + pillar.weight + "%)").join(" + ") + " ÷ " + availableWeight + "%"
      : "Aucun pilier n'est disponible ; score non calculé.";

    return {
      compositeScore,
      availableWeight,
      isPartial,
      isDemo,
      statusLabel,
      statusBadgeClass,
      formulaText,
      calculationText,
      pillars,
    };
  }, [reportsByMonth, activeWorkflows, workflowDataStatus, timelineEvents, risks, riskDataStatus, documents, documentsDataStatus, isFirebaseConfigured]);

  React.useEffect(() => {
    if (planData && documents && identifiedRegulations && risks) {
      const now = new Date();

      // Helper recursif pour compter toutes les tâches (y compris dans les branches)
      const getTaskStats = (tasks: ComplianceTask[]) => {
        let total = 0;
        let completed = 0;
        let overdue = 0;

        const recurse = (taskList: ComplianceTask[]) => {
          taskList.forEach(task => {
            total++;
            if (task.completed) completed++;
            else if (task.deadline && new Date(task.deadline) < now) overdue++;

            if (task.branches) {
              task.branches.forEach((branch) => {
                recurse(branch.tasks);
              });
            }
          });
        };

        recurse(tasks);
        return { total, completed, overdue };
      };

      const allTasksUnderlying = planData
        .filter(category => category.name !== "Processus Métiers Clés")
        .flatMap(category => category.subCategories.flatMap(subCategory => subCategory.tasks));

      const globalStats = getTaskStats(allTasksUnderlying);

      setOverdueTasksCount(globalStats.overdue);
      setActiveTasksCount(globalStats.total - globalStats.completed);

      // Conformité Globale = tâches complétées / total tâches
      setOverallCompliancePercentage(globalStats.total > 0 ? Math.round((globalStats.completed / globalStats.total) * 100) : 0);

      const conformeCount = documents.filter(d => d.status === "Validé").length;
      const enCoursCount = documents.filter(d => d.status === "En Révision").length;
      const nonConformeCount = documents.filter(d => d.status === "Obsolète").length;
      const totalRelevantDocsForPie = conformeCount + enCoursCount + nonConformeCount;

      let newComplianceStatusData: any[] = [];
      if (totalRelevantDocsForPie > 0) {
        newComplianceStatusData = [
          { status: "Conforme", value: conformeCount, fill: complianceStatusBaseColors.conforme },
          { status: "En Cours", value: enCoursCount, fill: complianceStatusBaseColors.enCours },
          { status: "Non Conforme", value: nonConformeCount, fill: complianceStatusBaseColors.nonConforme },
        ].filter(item => item.value > 0);
      }
      setComplianceStatusData(newComplianceStatusData);

      // Task Progress
      const newTaskProgressData = planData
        .filter(category => category.name !== "Processus Métiers Clés")
        .map(category => {
          const categoryTasks = category.subCategories.flatMap(sub => sub.tasks);
          const stats = getTaskStats(categoryTasks);
          return {
            id: category.id,
            name: category.name.substring(0, 15),
            progress: stats.total > 0 ? Math.round((stats.completed / stats.total) * 100) : 0,
            overdue: stats.overdue
          };
        }).filter(c => c.progress > 0 || c.overdue > 0).slice(0, 4);
      setTaskProgressData(newTaskProgressData);

      setNewAlertsCount(identifiedRegulations.filter(reg => reg.status === 'Nouveau').length);

      // Recent Actions
      const documentActions = documents.slice(0, 5).map(doc => ({
        id: `doc-${doc.id}`,
        description: `Mise à jour : ${doc.name}`,
        date: parseISO(doc.lastUpdated),
        Icon: FileText,
      }));

      const alertActions = identifiedRegulations.slice(0, 5).map(alert => ({
        id: `alert-${alert.id}`,
        description: `Nouvelle alerte : ${alert.summary.substring(0, 30)}...`,
        date: parseISO(alert.publicationDate),
        Icon: Bell,
      }));

      const allActions = [...documentActions, ...alertActions].sort((a, b) => b.date.getTime() - a.date.getTime());
      setLastActions(allActions.slice(0, 5));

      setIsLoading(false);
    }
  }, [planData, documents, identifiedRegulations, risks]);

  if (isLoading) {
    return (
      <div className="flex justify-center items-center h-[calc(100vh-10rem)]">
        <Logo className="h-12 w-12 animate-spin" />
        <p className="ml-4 text-lg text-muted-foreground">Intelligence Dashboard...</p>
      </div>
    );
  }

  const handleCardClick = (path: string) => {
    router.push(path);
  };

  const handleSummarizeNews = async () => {
    // Si un briefing existe déjà, on le plie/déplie
    if (newsSummary) {
      setIsBriefingExpanded(prev => !prev);
      return;
    }

    if (displayableNews.length === 0) return;
    setIsSummarizing(true);
    setIsBriefingExpanded(true);
    setNewsSummary(null);
    try {
      const result = await summarizeNewsAction(displayableNews.slice(0, 10));
      if (result.summary) {
        setNewsSummary(result.summary);
      } else if (result.error) {
        toast({
          title: "Erreur IA",
          description: result.error,
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error(error);
      toast({
        title: "Erreur",
        description: "Échec de la connexion au service IA.",
        variant: "destructive",
      });
    } finally {
      setIsSummarizing(false);
    }
  };

  return (
    <TooltipProvider delayDuration={300}>
      <div className="space-y-8 pb-10">
        {/* Header Space */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="h-2 w-2 rounded-full bg-primary animate-pulse" />
              <span className="text-[10px] font-bold text-primary uppercase tracking-[0.2em]">SaaS Compliance Monitor</span>
            </div>
            <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white uppercase italic">
              Dashboard <span className="text-primary font-black">Conformité</span> <span className="text-emerald-700 dark:text-emerald-500 font-black">MAE</span>
            </h1>
            <div className="flex items-center gap-4 mt-1">
              <p className="text-slate-500 text-xs flex items-center gap-2 font-medium">
                <Activity className="h-3.5 w-3.5 text-primary" /> Analyse Conformité • <span className="font-bold text-slate-700 dark:text-slate-300">{format(new Date(), 'dd MMMM yyyy', { locale: fr })}</span>
              </p>
              <div className="h-4 w-[1px] bg-slate-200 dark:bg-slate-800" />
              <div className="flex items-center gap-1.5">
                <div className="h-2 w-2 rounded-full bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)] animate-pulse" />
                <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Système Live</span>
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/quick-response')}
              className="group relative overflow-hidden rounded-xl border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 transition-all font-black text-[10px] uppercase tracking-widest px-4 h-9"
            >
              <Zap className="mr-2 h-4 w-4 text-primary animate-pulse" />
              Réponse Rapide
              <span className="absolute inset-x-0 bottom-0 h-0.5 bg-primary transform scale-x-0 group-hover:scale-x-100 transition-transform origin-left" />
            </Button>
            <Button variant="outline" size="sm" onClick={() => router.push('/regulatory-watch')} className="shadow-sm border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl h-9">
              <Lightbulb className="mr-2 h-4 w-4 text-amber-500" /> Assistant IA
            </Button>
            <Button size="sm" onClick={() => router.push('/plan')} className="bg-primary hover:bg-primary/90 shadow-lg shadow-primary/20 rounded-xl h-9">
              <PlusCircle className="mr-2 h-4 w-4" /> Gérer le Plan
            </Button>
          </div>
        </div>

        {/* Bandeau réglementaire de production : flash tunisien ou évolution GAFI / UE */}
        {activeFlash && (
          <div className="group/flash relative overflow-hidden rounded-2xl bg-gradient-to-r from-rose-950 via-rose-900 to-slate-900 border border-rose-500/40 p-3 sm:p-5 text-white shadow-xl shadow-rose-950/20 backdrop-blur-md animate-in fade-in slide-in-from-top-3 duration-500">
            <div className="absolute top-0 right-0 -mt-8 -mr-8 w-40 h-40 bg-rose-500/20 rounded-full blur-3xl pointer-events-none" />
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 sm:gap-4 relative z-10">
              <div className="flex items-start gap-2.5 sm:gap-3.5 min-w-0">
                <div className="p-2 sm:p-2.5 bg-rose-500/20 text-rose-400 rounded-xl border border-rose-500/30 animate-pulse mt-0.5 flex-shrink-0">
                  <ShieldAlert className="h-4 w-4 sm:h-5 sm:w-5" />
                </div>
                <div className="space-y-1 sm:space-y-1.5 min-w-0 w-full">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className="bg-rose-500 text-white text-[9px] font-black uppercase tracking-wider px-2 py-0.5 shadow-sm">
                      {activeFlash.countryListChange ? "🚨 MISE À JOUR DES LISTES GAFI / UE" : "🚨 FLASH RÉGLEMENTAIRE TUNISIE"}
                    </Badge>
                    <Badge variant="outline" className="text-rose-200 border-rose-400/40 bg-rose-500/10 text-[9px] font-bold">
                      Source : {activeFlash.countryListChange?.authority === "GAFI"
                        ? "GAFI / FATF"
                        : activeFlash.countryListChange?.authority === "UE"
                          ? "Union européenne"
                          : activeFlash.flashType || activeFlash.source}
                    </Badge>
                    {isInsuranceItem(activeFlash) && (
                      <Badge variant="outline" className="text-emerald-300 border-emerald-400/40 bg-emerald-500/20 text-[9px] font-bold" title="Texte réglementaire applicable au secteur des assurances">
                        🛡️ Assurance
                      </Badge>
                    )}
                    <span className="text-[10px] text-rose-200/80 font-medium">
                      Publié le {format(parseISO(activeFlash.date), 'dd MMMM yyyy', { locale: fr })}
                    </span>
                    {flashItems.length > 1 && (
                      <div className="inline-flex items-center gap-1 ml-1 bg-white/10 border border-rose-400/30 rounded-full px-1.5 py-0.5 text-[10px] font-bold text-rose-100">
                        <button
                          type="button"
                          onClick={() => setFlashIndex(prev => (prev - 1 + flashItems.length) % flashItems.length)}
                          className="hover:text-white p-0.5 rounded-full hover:bg-white/10 transition-colors"
                          title="Article flash précédent"
                          aria-label="Article flash précédent"
                        >
                          <ChevronLeft className="h-3 w-3" />
                        </button>
                        <span className="px-1">{safeFlashIndex + 1}/{flashItems.length}</span>
                        <button
                          type="button"
                          onClick={() => setFlashIndex(prev => (prev + 1) % flashItems.length)}
                          className="hover:text-white p-0.5 rounded-full hover:bg-white/10 transition-colors"
                          title="Article flash suivant"
                          aria-label="Article flash suivant"
                        >
                          <ChevronRight className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  {(() => {
                    const rawBannerTitle = showOriginalTitle && activeFlash.originalTitle ? activeFlash.originalTitle : activeFlash.title;
                    const rawBannerDesc = showOriginalTitle && activeFlash.originalDescription ? activeFlash.originalDescription : activeFlash.description;
                    const jortTitleParts = activeFlash.source === 'JORT'
                      ? rawBannerTitle.match(/^(JORT\s+[^—]+?)\s+—\s+([^:]+?)\s*:\s*([\s\S]+)$/)
                      : null;
                    const normBannerBody = jortTitleParts ? jortTitleParts[3].replace(/\s+/g, ' ').trim() : '';
                    const normBannerDesc = (rawBannerDesc || '').replace(/\s+/g, ' ').trim();
                    const isRedundantJortDesc = Boolean(
                      jortTitleParts
                      && normBannerDesc
                      && (normBannerDesc === normBannerBody || normBannerBody.startsWith(normBannerDesc))
                    );
                    return (
                      <>
                        <h4
                          dir={jortTitleParts ? "ltr" : "auto"}
                          className="text-xs sm:text-sm font-bold text-white leading-snug line-clamp-2 sm:line-clamp-none pr-5 lg:pr-0"
                          title={isInsuranceItem(activeFlash) ? "Texte officiel prioritaire - Secteur Assurances" : undefined}
                        >
                          {jortTitleParts ? (
                            <>
                              <bdi dir="ltr" className="text-rose-200/90">{jortTitleParts[1]}</bdi>
                              <span className="mx-1.5 text-rose-200/60">—</span>
                              <bdi dir="auto">{jortTitleParts[2].trim()}</bdi>
                              <span className="mx-1 text-rose-200/60">:</span>
                              <bdi dir="auto">{jortTitleParts[3].trim()}</bdi>
                            </>
                          ) : rawBannerTitle}
                        </h4>
                        {rawBannerDesc && !isRedundantJortDesc && (
                          <p dir="auto" className="hidden sm:block text-xs text-rose-100/75 line-clamp-2 leading-relaxed">
                            {rawBannerDesc}
                          </p>
                        )}
                      </>
                    );
                  })()}
                  {activeFlash.countryListChange && (
                    <p className="hidden sm:block text-[10px] font-semibold text-rose-100/90">
                      {activeFlash.countryListChange.removedCountries?.length ? (
                        <span>Pays retirés : {activeFlash.countryListChange.removedCountries.join(", ")}</span>
                      ) : null}
                      {activeFlash.countryListChange.removedCountries?.length && activeFlash.countryListChange.addedCountries?.length
                        ? <span> · </span>
                        : null}
                      {activeFlash.countryListChange.addedCountries?.length ? (
                        <span>Pays ajoutés : {activeFlash.countryListChange.addedCountries.join(", ")}</span>
                      ) : null}
                      {!activeFlash.countryListChange.removedCountries?.length && !activeFlash.countryListChange.addedCountries?.length
                        ? <span>Pays concernés : {activeFlash.countryListChange.countries.join(", ")}</span>
                        : null}
                    </p>
                  )}
                  {activeFlash.countryListChange && (
                    <div className="sm:hidden text-[10px] font-semibold text-rose-100/90">
                      <p>
                        {activeFlashChangedCountryCount} pays concerné{activeFlashChangedCountryCount > 1 ? "s" : ""}
                        {activeFlash.countryListChange.removedCountries?.length ? ` · ${activeFlash.countryListChange.removedCountries.length} retiré(s)` : ""}
                        {activeFlash.countryListChange.addedCountries?.length ? ` · ${activeFlash.countryListChange.addedCountries.length} ajouté(s)` : ""}
                      </p>
                      <details className="mt-1 text-rose-100/80">
                        <summary className="cursor-pointer w-fit">Voir les pays concernés</summary>
                        <div className="pt-1 leading-relaxed">
                          {activeFlash.countryListChange.removedCountries?.length ? (
                            <p>Retirés : {activeFlash.countryListChange.removedCountries.join(", ")}</p>
                          ) : null}
                          {activeFlash.countryListChange.addedCountries?.length ? (
                            <p>Ajoutés : {activeFlash.countryListChange.addedCountries.join(", ")}</p>
                          ) : null}
                          {!activeFlash.countryListChange.removedCountries?.length && !activeFlash.countryListChange.addedCountries?.length ? (
                            <p>Concernés : {activeFlash.countryListChange.countries.join(", ")}</p>
                          ) : null}
                        </div>
                      </details>
                    </div>
                  )}
                </div>
              </div>

              <div className={`${isMobileFlashActionsOpen ? "flex" : "hidden"} items-center gap-2 flex-wrap flex-shrink-0 self-end lg:self-center lg:flex`}>
                {/* Boutons révélés uniquement au survol de la souris sur le bandeau */}
                <div className={`items-center gap-1.5 flex-wrap transition-all duration-200 ${isMobileFlashActionsOpen ? "flex opacity-100 pointer-events-auto" : "hidden"} lg:flex lg:opacity-0 lg:pointer-events-none lg:group-hover/flash:opacity-100 lg:group-hover/flash:pointer-events-auto lg:group-focus-within/flash:opacity-100 lg:group-focus-within/flash:pointer-events-auto`}>
                  {activeFlash.source === 'JORT' ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleOpenJortArticleModal(activeFlash)}
                      className="h-8 text-xs font-bold text-rose-100 hover:text-white hover:bg-rose-500/20 rounded-xl gap-1.5"
                      title="Afficher le texte complet de cet article du JORT dans l'application"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Texte JORT
                    </Button>
                  ) : (
                    (activeFlash.openAccessUrl || activeFlash.url) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => window.open(activeFlash.openAccessUrl || activeFlash.url, '_blank', 'noopener,noreferrer')}
                        className="h-8 text-xs font-bold text-rose-200 hover:text-white hover:bg-rose-500/20 rounded-xl gap-1.5"
                        title={activeFlash.openAccessLabel || undefined}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        {activeFlash.openAccessUrl ? 'Accès libre' : 'Consulter'}
                      </Button>
                    )
                  )}
                  {activeFlash.countryListChange && activeFlashCountryNames.length > 0 && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={matrixConfigLoading || savingCountryListKey === activeFlash.countryListChange.key || activeFlashMentionAlreadySaved}
                      onClick={() => handleRequestCountryListNote(activeFlash)}
                      className="h-8 text-xs font-bold text-violet-200 hover:text-white hover:bg-violet-500/20 rounded-xl gap-1.5"
                      title="Ajouter la mention au paramètre Pays de la matrice des risques"
                    >
                      <PlusCircle className="h-3.5 w-3.5" />
                      {countryListMatrixButtonLabel}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleAddToRegulatoryWatch(activeFlash)}
                    className="h-8 text-xs font-bold text-emerald-200 hover:text-white hover:bg-emerald-500/20 rounded-xl gap-1.5"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    + Registre Veille
                  </Button>
                  {isRegulatoryDocumentItem(activeFlash) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleAddToDocumentManagement(activeFlash)}
                      className="h-8 text-xs font-bold text-amber-200 hover:text-white hover:bg-amber-500/20 rounded-xl gap-1.5"
                      title="Archiver ce document officiel dans Gestion Documentaire (/documents)"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      + Gestion Doc.
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleAnalyzeInRegulatoryWatch(activeFlash)}
                    className="h-8 text-xs font-bold text-indigo-200 hover:text-white hover:bg-indigo-500/20 rounded-xl gap-1.5"
                  >
                    <BrainCircuit className="h-3.5 w-3.5" />
                    Analyser (IA)
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleOpenFlashActionModal(activeFlash)}
                    className="h-8 text-xs font-bold text-cyan-200 hover:text-white hover:bg-cyan-500/20 rounded-xl gap-1.5"
                    title="Créer une échéance Dashboard et une tâche Plan de Conformité"
                  >
                    <CalendarIcon className="h-3.5 w-3.5" />
                    + Échéance / Plan
                  </Button>
                </div>
                <button
                  onClick={() => handleDismissFlash(activeFlash.id)}
                  className="hidden lg:block p-1.5 text-rose-300/70 hover:text-white hover:bg-white/10 rounded-lg transition-colors ml-1"
                  title={activeFlash.countryListChange ? "Masquer cette annonce de liste" : "Masquer cette notification flash"}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="lg:hidden flex items-center gap-2 flex-wrap">
                {activeFlash.countryListChange && activeFlashCountryNames.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={matrixConfigLoading || savingCountryListKey === activeFlash.countryListChange.key || activeFlashMentionAlreadySaved}
                    onClick={() => handleRequestCountryListNote(activeFlash)}
                    className="h-8 text-[11px] font-bold text-violet-100 bg-violet-500/15 hover:text-white hover:bg-violet-500/30 rounded-xl gap-1.5"
                    title="Ajouter la mention au paramètre Pays de la matrice des risques"
                  >
                    <PlusCircle className="h-3.5 w-3.5" />
                    {countryListMatrixButtonLabel}
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsMobileFlashActionsOpen(value => !value)}
                  className="h-8 text-[11px] font-bold text-rose-100 hover:text-white hover:bg-white/10 rounded-xl gap-1.5"
                  aria-expanded={isMobileFlashActionsOpen}
                >
                  Autres actions <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isMobileFlashActionsOpen ? "rotate-180" : ""}`} />
                </Button>
                <button
                  onClick={() => handleDismissFlash(activeFlash.id)}
                  className="ml-auto p-1.5 text-rose-200 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                  title={activeFlash.countryListChange ? "Masquer cette annonce de liste" : "Masquer cette notification flash"}
                  aria-label="Masquer le bandeau"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Regulatory Timeline - Interactive with Tabs */}
        <div className="space-y-4">
          <Tabs defaultValue="upcoming" className="w-full">
            <div className="flex items-center justify-between mb-4">
              <TabsList className="bg-slate-100/50 dark:bg-slate-900/50 border h-10 p-1 rounded-xl">
                <TabsTrigger value="upcoming" className="rounded-lg text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-white dark:data-[state=active]:bg-slate-800 shadow-sm">
                  <Clock className="h-3 w-3 mr-2" /> À Venir
                </TabsTrigger>
                <TabsTrigger value="overdue" className="rounded-lg text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-rose-500 data-[state=active]:text-white shadow-sm">
                  <AlertCircle className="h-3 w-3 mr-2" /> En Retard
                  {timelineEvents.filter(e => !e.validated && isBefore(parseISO(e.date), startOfDay(new Date()))).length > 0 && (
                    <Badge className="ml-2 bg-rose-600 text-white border-none h-4 px-1 text-[8px]">
                      {timelineEvents.filter(e => !e.validated && isBefore(parseISO(e.date), startOfDay(new Date()))).length}
                    </Badge>
                  )}
                </TabsTrigger>
              </TabsList>
              <Link href="/history">
                <Button variant="ghost" size="sm" className="text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-primary gap-1">
                  Historique <ChevronRight className="h-3 w-3" />
                </Button>
              </Link>
            </div>

            <TabsContent value="upcoming" className="mt-0">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {timelineEvents
                  .filter(event => {
                    const eventDate = parseISO(event.date);
                    return !isBefore(eventDate, startOfDay(new Date())) && !event.validated;
                  })
                  .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime())
                  .slice(0, 3)
                  .map((event) => (
                    <TimelineCard
                      key={event.id}
                      event={event}
                      onValidate={(eventId, evidenceIds) => {
                        validateWithEvidence(eventId, evidenceIds, user?.name);
                        toast({ title: "Échéance validée", description: "L'événement a été marqué comme terminé avec ses preuves." });
                      }}
                      onProlong={prolongEvent}
                    />
                  ))}
                {timelineEvents.filter(e => !e.validated && !isBefore(parseISO(e.date), startOfDay(new Date()))).length === 0 && (
                  <div className="md:col-span-3 py-10 text-center border-2 border-dashed rounded-3xl bg-slate-50/50">
                    <CheckCircle2 className="h-8 w-8 text-emerald-500 mx-auto mb-2 opacity-20" />
                    <p className="text-xs font-bold text-slate-400 uppercase italic">Aucune échéance à venir</p>
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="overdue" className="mt-0">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {timelineEvents
                  .filter(event => {
                    const eventDate = parseISO(event.date);
                    return isBefore(eventDate, startOfDay(new Date())) && !event.validated;
                  })
                  .sort((a, b) => parseISO(a.date).getTime() - parseISO(b.date).getTime())
                  .map((event) => (
                    <TimelineCard
                      key={event.id}
                      event={event}
                      isOverdue
                      onValidate={(eventId, evidenceIds) => {
                        validateWithEvidence(eventId, evidenceIds, user?.name);
                        toast({ title: "Incident clôturé", description: "L'échéance a été validée a posteriori." });
                      }}
                      onProlong={prolongEvent}
                    />
                  ))}
                {timelineEvents.filter(e => !e.validated && isBefore(parseISO(e.date), startOfDay(new Date()))).length === 0 && (
                  <div className="md:col-span-3 py-10 text-center border-2 border-slate-100 rounded-3xl bg-white/50 backdrop-blur-sm">
                    <ShieldCheck className="h-8 w-8 text-emerald-500 mx-auto mb-2 opacity-50" />
                    <p className="text-xs font-black text-emerald-600 uppercase italic tracking-widest">Aucun retard détecté</p>
                    <p className="text-[9px] text-slate-400 uppercase font-bold mt-1">Félicitations pour la tenue du calendrier</p>
                  </div>
                )}
              </div>
            </TabsContent>
          </Tabs>
        </div>

        {/* Main Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">

          {/* Left Column: Health Gauge */}
          <div className="lg:col-span-1 space-y-6">
            {/* 🛡️ Indice de Santé Conformité 360° (Multi-Piliers Composite) */}
            <Card
              className="border-none shadow-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/90 text-white overflow-hidden relative flex flex-col justify-between transition-all group"
            >
              <div className="absolute -right-12 -top-12 w-44 h-44 bg-indigo-500/15 rounded-full blur-3xl pointer-events-none" />
              <div className="absolute -left-12 -bottom-12 w-44 h-44 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

              {/* Header */}
              <CardHeader className="pb-2 pt-5 px-5 flex flex-row items-center justify-between">
                <div>
                  <div className="flex items-center gap-1.5 mb-1">
                    <ShieldCheck className="h-3.5 w-3.5 text-indigo-400" />
                    <span className="text-[10px] uppercase tracking-[0.2em] font-black text-slate-400">
                      Santé Conformité Globale
                    </span>
                  </div>
                  <Badge variant="outline" className={cn("text-[9px] font-black tracking-wider px-2 py-0.5", grcCompositePillars.statusBadgeClass)}>
                    ● {grcCompositePillars.statusLabel}
                  </Badge>
                </div>

                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        onClick={() => setShowGrcExplainer(true)}
                        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors"
                        title="Comprendre le calcul"
                      >
                        <HelpCircle className="h-4 w-4" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="left" className="max-w-[240px] text-xs p-3">
                      <p className="font-bold mb-1">Indice Composite 360°</p>
                      <p className="text-[11px] text-slate-300">
                        Calcul fondé sur les sources disponibles ; les piliers manquants sont exclus et le poids utilisé est indiqué. Cliquez pour voir la formule.
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </CardHeader>

              {/* Center Gauge & Score */}
              <CardContent className="px-5 pb-5 pt-1 space-y-4">
                <div
                  onClick={() => setShowGrcExplainer(true)}
                  className="flex items-center justify-between bg-white/[0.04] hover:bg-white/[0.07] backdrop-blur-md rounded-2xl p-3.5 border border-white/5 shadow-inner cursor-pointer transition-all"
                  title="Cliquer pour voir la formule complète"
                >
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-4xl font-black tracking-tighter text-white drop-shadow-sm">
                        {grcCompositePillars.compositeScore === null ? "—" : grcCompositePillars.compositeScore + "%"}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-400">/ 100</span>
                    </div>
                    <p className="text-[9px] text-slate-400 font-medium mt-0.5">
                      {grcCompositePillars.isDemo
                        ? "Données de démonstration"
                        : grcCompositePillars.availableWeight + "% des poids couverts"}
                    </p>
                  </div>

                  {/* Multi-segment radial preview */}
                  <div className="flex items-center gap-1.5">
                    {grcCompositePillars.pillars.map(p => (
                      <div
                        key={p.id}
                        className="flex flex-col items-center gap-1"
                        title={p.name + " (Poids " + p.weight + "%): " + (p.score === null ? "non calculé" : p.score + "%")}
                      >
                        <div className="w-2.5 h-8 rounded-full bg-white/10 overflow-hidden flex flex-col justify-end">
                          <div
                            className={cn("w-full transition-all duration-700", p.bgBar)}
                            style={{ height: (p.score ?? 0) + "%" }}
                          />
                        </div>
                        <span className="text-[8px] font-mono text-slate-400">{p.weight}%</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 4 Pillars Interactive List with Concrete Live Figures */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="text-[9px] uppercase tracking-wider font-black text-slate-400">
                      Décomposition par Pilier (Temps Réel)
                    </p>
                    <button
                      onClick={() => setShowGrcExplainer(true)}
                      className="text-[9px] text-indigo-400 hover:text-indigo-300 font-bold underline cursor-pointer"
                    >
                      Détail du calcul
                    </button>
                  </div>

                  {grcCompositePillars.pillars.map(pillar => {
                    const PillarIcon = pillar.icon;
                    return (
                      <div
                        key={pillar.id}
                        onClick={() => handleCardClick(pillar.route)}
                        className="group/item flex items-center justify-between p-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/5 cursor-pointer transition-all"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className="h-7 w-7 rounded-lg flex items-center justify-center shrink-0"
                            style={{ backgroundColor: `${pillar.color}20`, color: pillar.color }}
                          >
                            <PillarIcon className="h-3.5 w-3.5" />
                          </div>
                          <div className="truncate">
                            <div className="flex items-center gap-1.5">
                              <p className="text-[11px] font-black text-slate-200 group-hover/item:text-white truncate">
                                {pillar.name}
                              </p>
                              <span className="text-[8px] font-mono px-1 py-0.2 rounded bg-white/5 text-slate-400">
                                {pillar.weight}%
                              </span>
                            </div>
                            <p className="text-[9px] font-semibold text-slate-400 group-hover/item:text-slate-300 truncate">
                              {pillar.ratioText}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className={cn("text-xs font-black font-mono", pillar.textClass)}>
                            {pillar.score === null ? "—" : pillar.score + "%"}
                          </span>
                          <ChevronRight className="h-3 w-3 text-slate-500 group-hover/item:text-white group-hover/item:translate-x-0.5 transition-all" />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Quick Task Footer */}
                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/5">
                  <div className="text-center p-2 rounded-xl bg-white/[0.02]">
                    <p className="text-lg font-black text-slate-100 leading-tight">{activeTasksCount}</p>
                    <p className="text-[9px] uppercase font-bold text-slate-400">Tâches Actives</p>
                  </div>
                  <div className="text-center p-2 rounded-xl bg-white/[0.02]">
                    <p className={cn("text-lg font-black leading-tight", overdueTasksCount > 0 ? "text-rose-400" : "text-emerald-400")}>
                      {overdueTasksCount}
                    </p>
                    <p className="text-[9px] uppercase font-bold text-slate-400">
                      {overdueTasksCount > 0 ? "Retards" : "Retard"}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* ── Dialog Explicatif de la Méthodologie Conformité 360° ───────────────── */}
            <Dialog open={showGrcExplainer} onOpenChange={setShowGrcExplainer}>
              <DialogContent className="max-w-2xl bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
                <div className="space-y-4">
                  <div className="flex items-center gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="h-10 w-10 rounded-2xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="text-base font-black text-slate-900 dark:text-white">
                        Méthodologie de Calcul de l'Indice de Conformité 360°
                      </h3>
                      <p className="text-xs text-slate-500">
                        Transparence des données réelles et formules mathématiques appliquées
                      </p>
                    </div>
                  </div>

                  {/* Formule Composite */}
                  <div className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
                    <p className="font-black text-slate-700 dark:text-slate-200 uppercase text-[10px] tracking-wider">
                      📐 Formule Mathématique Globale :
                    </p>
                    <div className="font-mono text-[11px] text-indigo-600 dark:text-indigo-400 font-bold bg-white dark:bg-slate-900 p-2 rounded-xl border border-indigo-100 dark:border-indigo-900/40">
                      {grcCompositePillars.formulaText}
                    </div>
                    <p className="text-[11px] text-slate-500">
                      {grcCompositePillars.calculationText} = <span className="font-black text-slate-900 dark:text-white">{grcCompositePillars.compositeScore === null ? "—" : grcCompositePillars.compositeScore + "% / 100"}</span>
                    </p>
                  </div>

                  {/* Tableau des 4 Piliers */}
                  <div className="space-y-2.5">
                    {grcCompositePillars.pillars.map((p, idx) => {
                      const Icon = p.icon;
                      return (
                        <div key={p.id} className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="h-6 w-6 rounded-lg flex items-center justify-center text-xs" style={{ backgroundColor: `${p.color}20`, color: p.color }}>
                                <Icon className="h-3.5 w-3.5" />
                              </span>
                              <span className="text-xs font-black text-slate-800 dark:text-slate-200">
                                {idx + 1}. {p.name}
                              </span>
                              <Badge variant="outline" className="text-[9px] font-bold">
                                Poids {p.weight}%
                              </Badge>
                            </div>
                            <span className="font-mono font-black text-sm" style={{ color: p.color }}>
                              {p.score === null ? "—" : p.score + "%"}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] pt-1">
                            <div className="bg-slate-50 dark:bg-slate-800/40 p-2 rounded-xl">
                              <p className="text-[9px] uppercase font-bold text-slate-400">📊 Donnée Réelle Constatée</p>
                              <p className="font-semibold text-slate-700 dark:text-slate-300">{p.ratioText}</p>
                              <p className="text-[10px] text-slate-400 mt-0.5">Source : {p.source}</p>
                            </div>
                            <div className="bg-slate-50 dark:bg-slate-800/40 p-2 rounded-xl">
                              <p className="text-[9px] uppercase font-bold text-slate-400">📐 Formule de Calcul</p>
                              <p className="font-mono text-[10px] text-slate-700 dark:text-slate-300">{p.formula}</p>
                              <p className="text-[10px] text-slate-500 mt-0.5">{p.detail}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex justify-end">
                    <Button onClick={() => setShowGrcExplainer(false)} className="rounded-xl font-bold bg-indigo-600 hover:bg-indigo-700 text-white text-xs">
                      Fermer
                    </Button>
                  </div>
                </div>
              </DialogContent>
            </Dialog>

            <Tooltip>
              <TooltipTrigger asChild>
                <Card
                  className="shadow-xl border-primary/5 bg-white/50 backdrop-blur-md cursor-pointer hover:bg-white transition-all"
                  onClick={() => handleCardClick('/plan')}
                >
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-black uppercase tracking-widest flex items-center gap-2 text-muted-foreground">
                      <TrendingUp className="h-3 w-3 text-emerald-500" />
                      Performance Domaines
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-4">
                    {taskProgressData.map((item, i) => (
                      <div key={i} className="space-y-1.5">
                        <div className="flex justify-between text-[10px] font-black uppercase tracking-tight">
                          <span className="truncate max-w-[140px] text-slate-600 dark:text-slate-400">{item.name}</span>
                          <span className={item.overdue > 0 ? "text-rose-500" : "text-primary"}>{item.progress}%</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-1000 ${item.overdue > 0 ? 'bg-rose-500' : 'bg-primary'}`}
                            style={{ width: `${item.progress}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p className="font-bold mb-1">Progrès par Catégorie</p>
                <p className="text-xs">Avancement des tâches dans chaque pôle de conformité.</p>
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Card className="shadow-xl bg-white dark:bg-slate-900 border-none relative overflow-hidden group hover:shadow-primary/5 transition-all">
                  <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-bl-[100px] pointer-events-none" />
                  <CardHeader className="pb-3 border-b border-slate-50 dark:border-slate-800">
                    <CardTitle className="text-[11px] font-black uppercase tracking-[0.1em] text-slate-800 dark:text-slate-200 flex justify-between items-center">
                      <span className="flex items-center gap-2">
                        <Target className="h-4 w-4 text-primary" />
                        Pilote d'Actions
                      </span>
                      <Badge className="bg-primary/10 text-primary hover:bg-primary/20 transition-colors text-[9px] cursor-pointer" onClick={() => handleCardClick('/risk-mapping?tab=plan-actions')}>
                        VOIR TOUT
                      </Badge>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    {/* Global average header */}
                    {(() => {
                      const risksWithActions = risks.filter(r => {
                        const items = r.actionItems && r.actionItems.length > 0 ? r.actionItems : (r.actionCorrective ? r.actionCorrective.split(/[\n\+;•]+/).map(s => s.trim()).filter(s => s.length > 0) : []);
                        return items.length > 0;
                      });
                      if (risksWithActions.length === 0) return null;
                      const globalAvg = Math.round(risksWithActions.reduce((sum, r) => {
                        const items: ActionItem[] = r.actionItems && r.actionItems.length > 0 ? r.actionItems : (r.actionCorrective ? r.actionCorrective.split(/[\n\+;•]+/).map((s, i) => ({ id: `d-${i}`, text: s.trim(), status: 0 as 0 | 33 | 66 | 100 })).filter(it => it.text.length > 0) : []);
                        if (items.length === 0) return sum;
                        return sum + Math.round(items.reduce((a, it) => a + it.status, 0) / items.length);
                      }, 0) / risksWithActions.length);
                      const barColor = globalAvg >= 80 ? 'bg-emerald-500' : globalAvg >= 50 ? 'bg-orange-500' : globalAvg >= 20 ? 'bg-blue-500' : 'bg-slate-400';
                      const textColor = globalAvg >= 80 ? 'text-emerald-600' : globalAvg >= 50 ? 'text-orange-600' : globalAvg >= 20 ? 'text-blue-600' : 'text-slate-500';
                      return (
                        <div className="px-4 py-3 bg-slate-50/80 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2">
                              <Activity className="h-3.5 w-3.5 text-primary" />
                              <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">Avancement Global</span>
                            </div>
                            <span className={cn("text-lg font-black", textColor)}>{globalAvg}%</span>
                          </div>
                          <div className="h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mt-2">
                            <div className={cn("h-full rounded-full transition-all duration-700", barColor)} style={{ width: `${globalAvg}%` }} />
                          </div>
                        </div>
                      );
                    })()}
                    <div className="divide-y divide-slate-50 dark:divide-slate-800 relative z-10">
                      {risks
                        .filter(r => {
                          const items = r.actionItems && r.actionItems.length > 0 ? r.actionItems : (r.actionCorrective ? r.actionCorrective.split(/[\n\+;•]+/).map(s => s.trim()).filter(s => s.length > 0) : []);
                          return items.length > 0;
                        })
                        .filter(r => {
                          const items: ActionItem[] = r.actionItems && r.actionItems.length > 0 ? r.actionItems : [];
                          const avg = items.length > 0 ? Math.round(items.reduce((a, it) => a + it.status, 0) / items.length) : (r.completionLevel || 0);
                          return avg < 100;
                        })
                        .slice(0, 5)
                        .map(risk => {
                          const items: ActionItem[] = risk.actionItems && risk.actionItems.length > 0 ? risk.actionItems : (risk.actionCorrective ? risk.actionCorrective.split(/[\n\+;•]+/).map((s, i) => ({ id: `d-${i}`, text: s.trim(), status: 0 as 0 | 33 | 66 | 100 })).filter(it => it.text.length > 0) : []);
                          const avg = items.length > 0 ? Math.round(items.reduce((a, it) => a + it.status, 0) / items.length) : 0;
                          const completedCount = items.filter(it => it.status === 100).length;
                          const avgColor = avg >= 80 ? 'text-emerald-600' : avg >= 50 ? 'text-orange-600' : avg >= 20 ? 'text-blue-600' : 'text-slate-500';
                          const barColor = avg >= 80 ? 'bg-emerald-500' : avg >= 50 ? 'bg-orange-500' : avg >= 20 ? 'bg-blue-500' : 'bg-slate-400';

                          // Deadline indicator — 🔴 overdue, 🟠 <7d, 🟡 <30d, 🟢 future
                          let deadlineIndicator: React.ReactNode = null;
                          if (risk.deadline) {
                            const now = startOfDay(new Date());
                            const dlDate = parseISO(risk.deadline);
                            const daysLeft = differenceInDays(dlDate, now);
                            let dlColor = 'bg-emerald-500'; // > 30 days
                            let dlText = 'text-emerald-600';
                            let dlLabel = format(dlDate, 'dd/MM/yy');
                            if (daysLeft < 0) { dlColor = 'bg-rose-500'; dlText = 'text-rose-600'; dlLabel = 'Dépassée'; }
                            else if (daysLeft <= 7) { dlColor = 'bg-orange-500'; dlText = 'text-orange-600'; dlLabel = `${daysLeft}j`; }
                            else if (daysLeft <= 30) { dlColor = 'bg-yellow-500'; dlText = 'text-yellow-600'; dlLabel = `${daysLeft}j`; }
                            deadlineIndicator = (
                              <div className="flex items-center gap-1">
                                <div className={cn("h-1.5 w-1.5 rounded-full", dlColor)} />
                                <span className={cn("text-[8px] font-black uppercase", dlText)}>{dlLabel}</span>
                              </div>
                            );
                          }

                          return (
                            <div key={risk.id} className="p-4 hover:bg-slate-50/50 dark:hover:bg-slate-900/50 transition-colors group/item">
                              <div className="flex justify-between items-start gap-3 mb-2">
                                <div className="flex-1 min-w-0">
                                  <p className="text-[11px] font-bold leading-tight text-slate-700 dark:text-slate-300 line-clamp-1">{risk.riskDescription}</p>
                                  <div className="flex items-center gap-2 mt-1">
                                    <span className="text-[8px] font-black text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded">{completedCount}/{items.length} points</span>
                                    {deadlineIndicator}
                                  </div>
                                </div>
                                <span className={cn("text-sm font-black whitespace-nowrap", avgColor)}>{avg}%</span>
                              </div>

                              {/* Points d'actions interactifs */}
                              <div className="space-y-1 mt-2 mb-3">
                                {items.slice(0, 2).map((item, idx) => {
                                  const cfg = actionStatusConfig[item.status] || actionStatusConfig[0];
                                  return (
                                    <div key={item.id || idx} className="flex items-start gap-1.5 group/point">
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          const newStatus = cycleActionStatus(item.status);
                                          const updatedItems = items.map((it, i) => i === idx ? { ...it, status: newStatus } : it);
                                          const newAvg = Math.round(updatedItems.reduce((s, it) => s + it.status, 0) / updatedItems.length);
                                          editRisk(risk.id, {
                                            actionItems: updatedItems,
                                            completionLevel: newAvg,
                                            actionCorrective: updatedItems.map(it => it.text).join('\n'),
                                          } as any);
                                          toast({
                                            title: "Mise à jour rapide",
                                            description: `${item.text.substring(0, 30)}... → ${actionStatusConfig[newStatus].label}`
                                          });
                                          if (user) logAction({ userEmail: user.email, userName: user.name, action: 'PLAN_UPDATE', label: `Mise à jour via Dashboard: ${risk.riskDescription}`, detail: `Status: ${newStatus}%`, module: 'Tableau de bord' });
                                        }}
                                        className={cn(
                                          "flex-shrink-0 text-[7px] font-black px-1 py-0.5 rounded border transition-all hover:scale-110",
                                          cfg.bg, cfg.color, cfg.border
                                        )}
                                      >
                                        {cfg.short}
                                      </button>
                                      <span className={cn(
                                        "text-[9px] leading-tight line-clamp-1",
                                        item.status === 100 ? "line-through text-slate-400" : "text-slate-600 dark:text-slate-400"
                                      )}>
                                        {item.text}
                                      </span>
                                    </div>
                                  );
                                })}
                                {items.length > 2 && (
                                  <p className="text-[8px] text-slate-400 italic pl-1">+ {items.length - 2} autres actions...</p>
                                )}
                              </div>

                              <div className="h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div className={cn("h-full rounded-full transition-all duration-500", barColor)} style={{ width: `${avg}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      {risks.filter(r => (r.actionItems && r.actionItems.length > 0) || r.actionCorrective).length === 0 && (
                        <div className="p-8 text-center text-slate-400 text-xs italic font-medium">
                          Aucune action corrective en attente.
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </TooltipTrigger>
              <TooltipContent side="right">
                <p className="font-bold mb-1">Actions Correctives</p>
                <p className="text-xs">Avancement par risque avec indicateur d'échéance. 🔴 Dépassée 🟠 {'<'}7j 🟡 {'<'}30j 🟢 OK</p>
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Middle Column: 360 View */}
          <div className="lg:col-span-2 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Card
                    className="shadow-xl border-none bg-gradient-to-br from-violet-50/50 via-white to-white dark:from-violet-950/20 dark:to-slate-900 group overflow-hidden border-l-4 border-l-violet-600 cursor-pointer hover:scale-[1.02] transition-all flex flex-col justify-between"
                    onClick={() => handleCardClick('/regtools-diff')}
                  >
                    <CardHeader className="pb-1 pt-3.5 px-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-black uppercase tracking-wider text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
                          <Target className="h-3.5 w-3.5 text-violet-600" />
                          Tendance Conformité KYC
                        </span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300">
                          Cible : 98%
                        </span>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-1 pb-3 px-4 flex flex-col justify-between gap-1.5">
                      <div className="flex items-baseline justify-between">
                        <div className="flex items-baseline gap-2">
                          <p className="text-3xl font-black tracking-tight text-slate-900 dark:text-white">
                            {kycMonthlyTrends.latest ? `${kycMonthlyTrends.latest.combinedPct}%` : "—"}
                          </p>
                          {kycMonthlyTrends.previous && (
                            <div className={cn(
                              "flex items-center text-[10px] font-bold",
                              kycMonthlyTrends.delta > 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : kycMonthlyTrends.delta < 0
                                  ? "text-rose-600 dark:text-rose-400"
                                  : "text-slate-400"
                            )}>
                              {kycMonthlyTrends.delta > 0 ? (
                                <TrendingUp className="h-3 w-3 mr-0.5" />
                              ) : kycMonthlyTrends.delta < 0 ? (
                                <TrendingDown className="h-3 w-3 mr-0.5" />
                              ) : null}
                              <span>{kycMonthlyTrends.delta > 0 ? `+${kycMonthlyTrends.delta}%` : `${kycMonthlyTrends.delta}%`}</span>
                            </div>
                          )}
                        </div>
                        <span className="text-[9px] font-semibold text-slate-400">
                          {kycMonthlyTrends.latest?.monthLabel || "Dernier mois"}
                        </span>
                      </div>

                      {/* Details: Non-Vie & Vie */}
                      {kycMonthlyTrends.latest && (
                        <div className="flex items-center gap-2 text-[9px] font-semibold text-slate-500 dark:text-slate-400">
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                            Non-Vie : <strong className="text-slate-700 dark:text-slate-200">{kycMonthlyTrends.latest.nsPct !== null ? `${kycMonthlyTrends.latest.nsPct}%` : "—"}</strong>
                          </span>
                          <span>·</span>
                          <span className="flex items-center gap-1">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            Vie : <strong className="text-slate-700 dark:text-slate-200">{kycMonthlyTrends.latest.viePct !== null ? `${kycMonthlyTrends.latest.viePct}%` : "—"}</strong>
                          </span>
                        </div>
                      )}

                      {/* Mini Trend Chart */}
                      {kycMonthlyTrends.history.length > 0 ? (
                        <div className="h-14 w-full mt-1">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={kycMonthlyTrends.history} margin={{ top: 2, right: 4, left: 4, bottom: 0 }}>
                              <RechartsTooltip
                                content={({ active, payload }) => {
                                  if (!active || !payload || !payload.length) return null;
                                  const d = payload[0].payload;
                                  return (
                                    <div className="bg-slate-900 text-white text-[9px] p-2 rounded-lg shadow-lg border border-slate-700 space-y-0.5">
                                      <p className="font-bold border-b border-slate-800 pb-0.5">{d.monthLabel}</p>
                                      <p className="text-violet-300 font-black">Combiné : {d.combinedPct}%</p>
                                      {d.nsPct !== null && <p className="text-blue-300">Non-Vie : {d.nsPct}%</p>}
                                      {d.viePct !== null && <p className="text-emerald-300">Vie : {d.viePct}%</p>}
                                    </div>
                                  );
                                }}
                              />
                              <Line
                                type="monotone"
                                dataKey="combinedPct"
                                stroke="#8b5cf6"
                                strokeWidth={2.5}
                                dot={{ r: 2.5, fill: "#8b5cf6" }}
                                isAnimationActive={false}
                              />
                              <Line
                                type="monotone"
                                dataKey="nsPct"
                                stroke="#3b82f6"
                                strokeWidth={1.5}
                                strokeDasharray="3 3"
                                dot={false}
                                isAnimationActive={false}
                              />
                              <Line
                                type="monotone"
                                dataKey="viePct"
                                stroke="#10b981"
                                strokeWidth={1.5}
                                strokeDasharray="2 2"
                                dot={false}
                                isAnimationActive={false}
                              />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="h-10 flex items-center justify-center text-[10px] text-slate-400">
                          Chargement de l'historique...
                        </div>
                      )}

                      {/* Mini Legend */}
                      <div className="flex items-center justify-between text-[8px] font-bold text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-1">
                        <span className="flex items-center gap-1 text-violet-600 dark:text-violet-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-violet-500" />
                          Combiné
                        </span>
                        <span className="flex items-center gap-1 text-blue-600 dark:text-blue-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-blue-500" />
                          Non-Vie
                        </span>
                        <span className="flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                          Vie
                        </span>
                        <span className="text-indigo-600 dark:text-indigo-400 font-black">
                          {dashboardAnnualSummary.monthsCount > 0
                            ? `Moy. ${activeAnnualYear}: ${dashboardAnnualSummary.weightedCombinedPctExisting}%`
                            : `${kycMonthlyTrends.history.length} mois`}
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="font-bold mb-1">Tendance Conformité KYC</p>
                  <p className="text-xs">Évolution mensuelle des taux de rapprochement RegTools (Combiné, Non-Vie et Vie). Cliquez pour ouvrir l'outil.</p>
                </TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Card
                    className="shadow-xl border-none bg-gradient-to-br from-indigo-50/50 via-white to-white dark:from-indigo-950/20 dark:to-slate-900 group overflow-hidden border-l-4 border-l-indigo-600 cursor-pointer hover:scale-[1.02] transition-all flex flex-col justify-between"
                    onClick={() => handleCardClick('/admin/workflows')}
                  >
                    <CardHeader className="pb-1 pt-3.5 px-4">
                      <div className="flex items-center justify-between">
                        <span className="text-[10.5px] font-black uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                          <Workflow className="h-3.5 w-3.5 text-indigo-600" />
                          Workflows Métiers
                        </span>
                        <Badge variant="outline" className="text-[9px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800">
                          Gouvernance
                        </Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="pt-1 pb-3 px-4 flex flex-col justify-between gap-2.5">
                      <div className="flex items-baseline justify-between">
                        <div className="flex items-baseline gap-2">
                          <p className="text-3xl font-black tracking-tight text-slate-900 dark:text-white">
                            {workflowsStats.total}
                          </p>
                          <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider">
                            Processus Actifs
                          </span>
                        </div>
                        <span className="text-[9px] font-semibold text-slate-400">
                          2 Catégories
                        </span>
                      </div>

                      {/* Répartition par catégorie */}
                      <div className="grid grid-cols-2 gap-2">
                        {/* LAB/FT */}
                        <div className="p-2 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-900/40 flex items-center gap-2">
                          <div className="h-7 w-7 rounded-lg bg-rose-100 dark:bg-rose-900/50 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                            <ShieldAlert className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-black text-rose-700 dark:text-rose-300 leading-none">
                              {workflowsStats.byCategory['LAB/FT'] || 0}
                            </p>
                            <p className="text-[9px] font-bold text-rose-600/80 dark:text-rose-400 truncate mt-0.5">
                              LAB / FT
                            </p>
                          </div>
                        </div>

                        {/* Veille Réglementaire */}
                        <div className="p-2 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/40 flex items-center gap-2">
                          <div className="h-7 w-7 rounded-lg bg-indigo-100 dark:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 flex items-center justify-center shrink-0">
                            <FileText className="h-3.5 w-3.5" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-black text-indigo-700 dark:text-indigo-300 leading-none">
                              {workflowsStats.byCategory['Veille Réglementaire'] || 0}
                            </p>
                            <p className="text-[9px] font-bold text-indigo-600/80 dark:text-indigo-400 truncate mt-0.5">
                              Veille Régl.
                            </p>
                          </div>
                        </div>
                      </div>

                      {/* Footer / Link prompt */}
                      <div className="flex items-center justify-between text-[8px] font-bold text-slate-400 border-t border-slate-100 dark:border-slate-800/80 pt-1.5">
                        <span className="text-slate-500 dark:text-slate-400">
                          Organisés par catégorie réglementaire
                        </span>
                        <span className="flex items-center gap-0.5 text-indigo-600 dark:text-indigo-400 group-hover:translate-x-0.5 transition-transform">
                          Gérer les workflows <ArrowRight className="h-2.5 w-2.5" />
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </TooltipTrigger>
                <TooltipContent>
                  <p className="font-bold mb-1">Gestion des Workflows Métiers</p>
                  <p className="text-xs">Cliquez pour accéder à la page de gestion des diagrammes de processus (LAB/FT et Veille Réglementaire).</p>
                </TooltipContent>
              </Tooltip>
            </div>

            <Tooltip>
              <TooltipTrigger asChild>
                <Card
                  className="shadow-2xl border-none cursor-pointer hover:shadow-primary/5 transition-all"
                  onClick={() => handleCardClick('/documents')}
                >
                  <CardHeader className="flex flex-row items-center justify-between border-b pb-4">
                    <div className="space-y-1">
                      <CardTitle className="text-lg font-black font-headline tracking-tight">Répartition Documentaire</CardTitle>
                      <p className="text-xs text-muted-foreground italic font-medium">Analyse du volume de preuves par état de validation</p>
                    </div>
                    <div className="flex flex-col items-end">
                      <Badge className="bg-emerald-500/10 text-emerald-600 border-none text-[8px] font-black uppercase mb-1">Audit OK</Badge>
                      <span className="text-[10px] font-bold text-slate-400">Total: {documents.length} docs</span>
                    </div>
                  </CardHeader>
                  <CardContent className="p-6 space-y-6">
                    <div className="h-[200px]">
                      {isClient && (
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={complianceStatusData} layout="vertical" margin={{ left: -20, right: 40 }}>
                            <XAxis type="number" hide />
                            <YAxis dataKey="status" type="category" width={120} tick={{ fontSize: 10, fontWeight: 900, fill: 'currentColor' }} />
                            <RechartsTooltip cursor={{ fill: 'rgba(0,0,0,0.02)' }} contentStyle={{ borderRadius: '20px', border: 'none', boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1)' }} />
                            <Bar dataKey="value" radius={[0, 10, 10, 0]} barSize={24}>
                              {complianceStatusData.map((entry, index) => (
                                <Cell key={`cell-${index}`} fill={entry.fill} />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      )}
                    </div>

                    <div className="grid grid-cols-3 gap-3">
                      {complianceStatusData.map((s, i) => (
                        <div key={i} className="flex flex-col gap-1 bg-slate-50 dark:bg-slate-900/50 p-3 rounded-[1.5rem] border border-slate-100 dark:border-slate-800 transition-hover hover:bg-slate-100">
                          <div className="flex items-center gap-2">
                            <div className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: s.fill }} />
                            <span className="text-[9px] font-black uppercase opacity-60 truncate">{s.status}</span>
                          </div>
                          <span className="text-lg font-black">{s.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
                      <div className="flex justify-between items-center">
                        <div className="space-y-0.5">
                          <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Taux d'Efficacité</p>
                          <p className="text-sm font-bold">Traitement des preuves</p>
                        </div>
                        <div className="text-right">
                          <p className="text-lg font-black text-primary">84%</p>
                          <p className="text-[8px] font-bold text-emerald-500 flex items-center gap-0.5 justify-end"><TrendingUp className="h-2 w-2" /> +4.2%</p>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="flex justify-between text-[9px] font-black uppercase">
                          <span className="text-slate-500">Intégrité des Données</span>
                          <span className="text-primary">Stabilité Haute</span>
                        </div>
                        <div className="h-1.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div className="h-full bg-primary w-[92%] rounded-full shadow-[0_0_8px_rgba(37,99,235,0.4)]" />
                        </div>
                      </div>

                      <div className="flex items-center gap-3 p-3 bg-indigo-50/50 dark:bg-indigo-950/20 rounded-2xl border border-indigo-100/50 dark:border-indigo-900/50">
                        <FileText className="h-4 w-4 text-indigo-500" />
                        <p className="text-[10px] font-bold text-indigo-700 dark:text-indigo-300 leading-tight">
                          <span className="font-black uppercase">Insight :</span> 12 nouveaux documents attendent une révision complexe.
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                <p className="font-bold mb-1">Moteur Documentaire</p>
                <p className="text-xs">Visualisation de la validité de vos documents de preuve de conformité.</p>
              </TooltipContent>
            </Tooltip>
          </div>

          {/* Right Column: Risk Factor Tracker (replaces Derniers Signaux) */}
          <div className="lg:col-span-1 space-y-6">
            {/* Suivi des Modifications - Matrice des Risques */}
            <Card className="shadow-xl border-none border-t-4 border-t-amber-500 overflow-hidden">
              <CardHeader className="pb-3 border-b bg-slate-50/50 dark:bg-slate-900/20">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-xs font-black uppercase tracking-[0.15em] flex items-center gap-2 text-amber-600 dark:text-amber-400">
                    <History className="h-4 w-4" />
                    Modifications Matrice
                  </CardTitle>
                  <span className="text-[10px] font-bold text-slate-400 bg-slate-100 dark:bg-slate-800 rounded-full px-2 py-0.5">
                    {consolidatedRiskLogs.length} MAJ
                  </span>
                </div>
                <p className="text-[10px] text-slate-400 mt-0.5">Dernières modifications des facteurs et paramètres KYC</p>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                {/* Live logs list - Consolidated to only display the finality */}
                {consolidatedRiskLogs.length > 0 ? (
                  <div className="space-y-3 max-h-[380px] overflow-y-auto pr-1">
                    {consolidatedRiskLogs.slice(0, 6).map((log: any) => {
                      const userInitial = String(log.user || "U").trim().charAt(0).toUpperCase();
                      const trans = (log.oldRisk && log.newRisk) ? { oldRisk: log.oldRisk, newRisk: log.newRisk } : riskTransitionsMap[log.id || log.date];
                      const mainFactor = (log.factors && log.factors[0]) || (log.countryName ? "PAYS" : "MATRICE");
                      const factorCfg = getMatrixFactorConfig(mainFactor);
                      return (
                        <div
                          key={log.id || log.date}
                          className={cn(
                            "rounded-xl p-3 border border-slate-100 dark:border-slate-800/80 border-l-[3.5px] flex gap-3 hover:bg-slate-100/60 dark:hover:bg-slate-800/60 transition-all shadow-2xs",
                            factorCfg.borderClass,
                            factorCfg.cardBg
                          )}
                        >
                          <div className={cn("h-8 w-8 rounded-full flex items-center justify-center text-xs font-black shrink-0 shadow-inner", factorCfg.avatarClass)}>
                            {userInitial}
                          </div>
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 truncate">{log.user}</span>
                              <span className="text-[9px] text-slate-400 shrink-0 font-medium font-mono">
                                {new Date(log.date).toLocaleDateString("fr-FR", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className={cn("text-[8.5px] font-black uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 tracking-wider shadow-2xs", factorCfg.badgeClass)}>
                                <span>{factorCfg.icon}</span>
                                <span>{factorCfg.label}</span>
                              </span>
                              {renderRiskTransition(trans)}
                            </div>
                            {renderHighlightedNote(log.note, log.finalState, log.itemComment)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="text-center py-10 text-[10px] text-slate-300 dark:text-slate-600 italic">
                    Aucune modification enregistrée
                  </div>
                )}

                {/* View All Button */}
                {consolidatedRiskLogs.length > 6 && (
                  <button
                    onClick={() => setShowAllRiskLogs(true)}
                    className="w-full py-2 text-center text-xs font-bold text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200 bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/30 dark:hover:bg-slate-800/60 rounded-xl transition-all border border-slate-200/60 dark:border-slate-800/60 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Voir l&apos;historique complet ({consolidatedRiskLogs.length} modifications)
                  </button>
                )}
              </CardContent>
            </Card>

            <Card
              className="shadow-2xl overflow-hidden border-none bg-white dark:bg-slate-900 cursor-pointer hover:shadow-primary/20 transition-all group/card relative"
              onClick={() => setIsNewsModalOpen(true)}
            >
              <div className="absolute top-0 left-0 w-1 h-full bg-primary" />
              <CardHeader className="pb-3 pt-6 px-6 border-b border-slate-50 dark:border-slate-800">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-2">
                    <div className="p-2 bg-primary/10 rounded-lg">
                      <Newspaper className="h-4 w-4 text-primary" />
                    </div>
                    <CardTitle className="text-[11px] font-black uppercase tracking-[0.1em] text-slate-800 dark:text-slate-200 flex items-center gap-2">
                      Intelligence Flux
                      {diagnostics?.fetchedAt && (
                        <span
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[8px] font-extrabold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 tracking-normal normal-case"
                          title={`Dernière synchronisation en direct : ${format(parseISO(diagnostics.fetchedAt), 'dd MMM yyyy à HH:mm', { locale: fr })} (${diagnostics.sources.filter(s => s.status === 'ok').length} sources actives)`}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          LIVE {format(parseISO(diagnostics.fetchedAt), 'HH:mm')}
                        </span>
                      )}
                    </CardTitle>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 hover:bg-primary/10 text-primary transition-all active:scale-95"
                      onClick={(e) => { e.stopPropagation(); handleRefreshNews(); }}
                      title="Actualiser le flux en direct"
                    >
                      <RefreshCw className={`h-4 w-4 ${newsLoading ? 'animate-spin' : 'group-hover/card:rotate-180 transition-transform duration-500'}`} />
                    </Button>
                  </div>
                </div>

                {/* Filter Pills & Language Toggle */}
                <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-1.5 flex-wrap">
                  <div className="flex items-center gap-1 flex-wrap">
                    <button
                      onClick={(e) => { e.stopPropagation(); setNewsFilter('tunisia'); }}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1",
                        newsFilter === 'tunisia'
                          ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                      )}
                    >
                      🇹🇳 Tunisie ({tunisiaNewsCount})
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setNewsFilter('all'); }}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all",
                        newsFilter === 'all'
                          ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                      )}
                    >
                      Tous ({nonJortNewsCount})
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setNewsFilter('intl'); }}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1",
                        newsFilter === 'intl'
                          ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400"
                      )}
                    >
                      🌍 Intl ({intlNewsCount})
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setNewsFilter('jort'); }}
                      className={cn(
                        "px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1",
                        newsFilter === 'jort'
                          ? "bg-amber-600 text-white shadow-sm shadow-amber-600/30"
                          : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100"
                      )}
                      title="Afficher exclusivement les éditions du Journal Officiel (JORT)"
                    >
                      📜 JORT ({jortNewsCount})
                    </button>
                  </div>

                  <button
                    onClick={(e) => { e.stopPropagation(); setShowOriginalTitle(prev => !prev); }}
                    className={cn(
                      "px-2 py-0.5 rounded-md text-[9px] font-bold flex items-center gap-1 transition-all border",
                      showOriginalTitle
                        ? "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700"
                        : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                    )}
                    title="Basculer entre la traduction française et les titres d'origine"
                  >
                    <Languages className="h-3 w-3" />
                    {showOriginalTitle ? "VO" : "FR"}
                  </button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="divide-y divide-slate-50 dark:divide-slate-800">
                  {filteredNews.slice(0, 4).map((item) => {
                    const isInsurance = isInsuranceItem(item);
                    return (
                      <div
                        key={item.id}
                        className="group/item relative p-4 hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-all flex flex-col gap-2"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (item.source === 'JORT') {
                            handleOpenJortArticleModal(item);
                            return;
                          }
                          const targetUrl = item.openAccessUrl || item.url;
                          if (targetUrl) window.open(targetUrl, '_blank', 'noopener,noreferrer');
                        }}
                      >
                        <div className="flex justify-between items-center">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge className={cn(
                              "text-[9px] font-black uppercase px-2 py-0.5 border-none",
                              item.source === 'FATF' ? "bg-amber-500/10 text-amber-600" :
                                item.source === 'KPMG' ? "bg-blue-500/10 text-blue-600" :
                                  item.source === 'Juridoc.tn' ? "bg-teal-500/10 text-teal-600" :
                                    item.source === 'CGA' ? "bg-emerald-500/10 text-emerald-600" :
                                      item.source === 'BCT' ? "bg-sky-500/10 text-sky-600" :
                                        item.source === 'JORT' ? "bg-indigo-500/10 text-indigo-600" :
                                          "bg-primary/10 text-primary"
                            )}>
                              {item.source}
                            </Badge>
                            {item.isFlash ? (
                              <Badge className="text-[9px] font-black uppercase px-2 py-0.5 bg-rose-600 text-white border-none shadow-sm shadow-rose-600/30 animate-pulse">
                                ⚡ FLASH {item.flashType || 'JORT/CGA'}
                              </Badge>
                            ) : (item.isHighPriority || item.country === 'TN') ? (
                              <Badge className="text-[9px] font-black uppercase px-2 py-0.5 bg-rose-500/10 text-rose-600 border-none animate-pulse">
                                🇹🇳 Focus Tunisie
                              </Badge>
                            ) : null}
                            {isInsurance && (
                              <Badge
                                variant="outline"
                                className="text-[8px] font-bold px-1.5 py-0 border-emerald-300 text-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                                title="Texte réglementaire applicable au secteur des assurances"
                              >
                                🛡️ Assurance
                              </Badge>
                            )}
                            {item.isTranslated && (
                              <Badge
                                variant="outline"
                                className="text-[8px] font-bold px-1.5 py-0 border-blue-200 text-blue-600 bg-blue-50/50 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                title={
                                  isInsurance
                                    ? (item.originalTitle ? `Texte Assurance - Titre original (${item.originalLanguage?.toUpperCase()}): ${item.originalTitle}` : "Texte Assurance traduit en français")
                                    : undefined
                                }
                              >
                                🌐 Traduit ({item.originalLanguage?.toUpperCase() || 'EN'})
                              </Badge>
                            )}
                            {item.source === 'JORT' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenJortArticleModal(item);
                                }}
                                className="inline-flex items-center gap-1 text-[8px] font-bold px-1.5 py-0 rounded border border-rose-300 text-rose-700 bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 transition-colors"
                                title="Afficher le texte complet de cet article du JORT dans l'application"
                              >
                                <FileText className="h-2.5 w-2.5" /> Texte JORT
                              </button>
                            ) : (
                              item.openAccessUrl && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    window.open(item.openAccessUrl, '_blank', 'noopener,noreferrer');
                                  }}
                                  className="text-[8px] font-bold px-1.5 py-0 rounded border border-emerald-300 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 transition-colors"
                                  title={item.openAccessLabel || "Accéder gratuitement au texte intégral depuis une source officielle publique"}
                                >
                                  🔓 Accès libre
                                </button>
                              )
                            )}
                            <span className="text-[9px] font-bold text-slate-400">
                              {format(parseISO(item.date), 'dd MMM', { locale: fr })}
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover/item:opacity-100 sm:focus-within:opacity-100 transition-all">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:bg-amber-50 hover:text-amber-600 rounded-full"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAddToRegulatoryWatch(item);
                              }}
                              title="Ajouter au Registre de Veille Réglementaire"
                            >
                              <BookmarkPlus className="h-3.5 w-3.5 text-amber-600" />
                            </Button>
                            {isRegulatoryDocumentItem(item) && (
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7 hover:bg-emerald-50 hover:text-emerald-600 rounded-full"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleAddToDocumentManagement(item);
                                }}
                                title="Archiver ce document dans Gestion Documentaire"
                              >
                                <FolderPlus className="h-3.5 w-3.5 text-emerald-600" />
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:bg-indigo-50 hover:text-indigo-600 rounded-full"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleAnalyzeInRegulatoryWatch(item);
                              }}
                              title="Analyser avec Assistance Conformité IA"
                            >
                              <BrainCircuit className="h-3.5 w-3.5 text-indigo-600" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 hover:bg-slate-100 hover:text-slate-600 rounded-full"
                              onClick={(e) => {
                                e.stopPropagation();
                                dismissNewsItem(item.id);
                              }}
                              title="Masquer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                        <p
                          dir="auto"
                          className="text-[12.5px] font-bold leading-snug line-clamp-2 text-slate-700 dark:text-slate-300 group-hover/item:text-primary transition-colors"
                          title={
                            isInsurance
                              ? (item.isTranslated && !showOriginalTitle && item.originalTitle
                                ? `Texte Assurance - Titre original (${item.originalLanguage?.toUpperCase() || 'VO'}): ${item.originalTitle}`
                                : "Texte réglementaire - Secteur Assurances")
                              : undefined
                          }
                        >
                          {showOriginalTitle && item.originalTitle ? item.originalTitle : item.title}
                        </p>
                      </div>
                    );
                  })}
                </div>
                {filteredNews.length === 0 && (
                  <div className="p-8 text-center space-y-2">
                    <Activity className="h-8 w-8 text-slate-200 mx-auto" />
                    <p className="text-xs font-bold text-slate-400 uppercase italic">
                      {newsLoading ? "Actualisation en cours..." : "Aucune actualité trouvée"}
                    </p>
                  </div>
                )}
                <div
                  onClick={(e) => { e.stopPropagation(); setIsNewsModalOpen(true); }}
                  className="p-3.5 bg-slate-50/50 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800 flex items-center justify-center text-[10px] font-black uppercase tracking-widest text-slate-400 hover:text-primary transition-colors group/more"
                >
                  Explorer le flux complet ({filteredNews.length})
                  <ArrowRight className="ml-2 h-3.5 w-3.5 group-hover/more:translate-x-1 transition-transform" />
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Modal Flux Complet d'Intelligence Réglementaire */}
          <Dialog open={isNewsModalOpen} onOpenChange={setIsNewsModalOpen}>
            <DialogContent className="max-w-4xl h-[88vh] max-h-[88vh] bg-white dark:bg-slate-900 rounded-[2rem] p-6 shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
              <DialogHeader className="pb-4 border-b border-slate-100 dark:border-slate-800 space-y-3 shrink-0">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="p-2.5 bg-primary/10 rounded-2xl text-primary">
                      <Newspaper className="h-6 w-6" />
                    </div>
                    <div>
                      <DialogTitle className="text-xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2">
                        Intelligence Flux & Veille Réglementaire
                      </DialogTitle>
                      <DialogDescription className="text-xs text-slate-500">
                        Surveillance continue consolidée : Réglementation Tunisie (JORT, BCT, CGA, CTAF) et Veille mondiale (GAFI/FATF, UE, Sanctions).
                      </DialogDescription>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleRefreshNews}
                      disabled={newsLoading}
                      className="rounded-xl text-xs font-bold gap-2 border-slate-200 dark:border-slate-700"
                    >
                      <RefreshCw className={cn("h-3.5 w-3.5", newsLoading && "animate-spin")} />
                      Actualiser
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => { setIsNewsModalOpen(false); router.push('/regulatory-watch'); }}
                      className="rounded-xl text-xs font-bold gap-2 text-primary border-primary/20 hover:bg-primary/5"
                    >
                      <BrainCircuit className="h-3.5 w-3.5" />
                      Analyser un texte
                    </Button>
                  </div>
                </div>

                {/* État de santé des sources en direct */}
                {diagnostics && (
                  <div className="p-2.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="font-black uppercase tracking-wider text-slate-500 mr-1 flex items-center gap-1">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      Sources ({format(parseISO(diagnostics.fetchedAt), 'HH:mm:ss')}) :
                    </span>
                    {diagnostics.sources.map((src) => (
                      <span
                        key={src.name}
                        className={cn(
                          "px-2 py-0.5 rounded-md font-semibold border inline-flex items-center gap-1",
                          src.status === 'ok'
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60"
                            : src.status === 'empty'
                              ? "bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700"
                              : "bg-rose-50 text-rose-600 border-rose-200 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/60"
                        )}
                        title={src.latestDate ? `Dernier article : ${src.latestDate}` : 'Aucun article retourné ou clé non configurée'}
                      >
                        <span>{src.name}</span>
                        <span className="font-black">({src.count})</span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Barre de recherche et filtres de la modal */}
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                  <div className="relative w-full sm:w-72">
                    <SearchIcon className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <Input
                      placeholder="Filtrer par mot-clé (ex: CGA, BCT, GAFI)..."
                      value={newsModalSearch}
                      onChange={(e) => setNewsModalSearch(e.target.value)}
                      className="pl-9 h-9 text-xs rounded-xl bg-slate-50 dark:bg-slate-950/50 border-slate-200 dark:border-slate-800"
                    />
                    {newsModalSearch && (
                      <button
                        onClick={() => setNewsModalSearch('')}
                        className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-end">
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        onClick={() => setNewsFilter('tunisia')}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all",
                          newsFilter === 'tunisia'
                            ? "bg-rose-500 text-white shadow-sm shadow-rose-500/30"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-rose-600"
                        )}
                      >
                        🇹🇳 Focus Tunisie ({tunisiaNewsCount})
                      </button>
                      <button
                        onClick={() => setNewsFilter('all')}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all",
                          newsFilter === 'all'
                            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        )}
                      >
                        Tous ({nonJortNewsCount})
                      </button>
                      <button
                        onClick={() => setNewsFilter('intl')}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all",
                          newsFilter === 'intl'
                            ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/30"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-indigo-600"
                        )}
                      >
                        🌍 Intl ({intlNewsCount})
                      </button>
                      <button
                        onClick={() => setNewsFilter('jort')}
                        className={cn(
                          "px-3 py-1.5 rounded-full text-[10px] font-black uppercase tracking-wider transition-all",
                          newsFilter === 'jort'
                            ? "bg-amber-600 text-white shadow-sm shadow-amber-600/30"
                            : "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800/60 hover:bg-amber-100"
                        )}
                      >
                        📜 JORT ({jortNewsCount})
                      </button>
                    </div>

                    <button
                      onClick={() => setShowOriginalTitle(prev => !prev)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-[10px] font-bold flex items-center gap-1.5 transition-all border",
                        showOriginalTitle
                          ? "bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-700"
                          : "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                      )}
                      title="Basculer entre la traduction française et les titres originaux"
                    >
                      <Languages className="h-3 w-3" />
                      {showOriginalTitle ? "Titres VO" : "Titres FR"}
                    </button>
                  </div>
                </div>
              </DialogHeader>

              {/* Liste scrollable */}
              <div className="flex-1 min-h-0 overflow-y-auto pr-2 my-2">
                <div className="space-y-3 py-2">
                  {modalNewsList.map((item) => {
                    const isInsurance = isInsuranceItem(item);
                    return (
                      <div
                        key={item.id}
                        className="p-4 rounded-2xl border border-slate-100 dark:border-slate-800 hover:border-primary/20 hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition-all flex flex-col gap-2 group"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge className={cn(
                              "text-[9px] font-black uppercase px-2 py-0.5 border-none",
                              item.source === 'FATF' ? "bg-amber-500/10 text-amber-600" :
                                item.source === 'KPMG' ? "bg-blue-500/10 text-blue-600" :
                                  item.source === 'Juridoc.tn' ? "bg-teal-500/10 text-teal-600" :
                                    item.source === 'CGA' ? "bg-emerald-500/10 text-emerald-600" :
                                      item.source === 'BCT' ? "bg-sky-500/10 text-sky-600" :
                                        item.source === 'JORT' ? "bg-indigo-500/10 text-indigo-600" :
                                          "bg-primary/10 text-primary"
                            )}>
                              {item.source}
                            </Badge>
                            {item.isFlash ? (
                              <Badge className="text-[9px] font-black uppercase px-2 py-0.5 bg-rose-600 text-white border-none shadow-sm shadow-rose-600/30 animate-pulse">
                                ⚡ FLASH {item.flashType || 'JORT/CGA'}
                              </Badge>
                            ) : (item.isHighPriority || item.country === 'TN') ? (
                              <Badge className="text-[9px] font-black uppercase px-2 py-0.5 bg-rose-500/10 text-rose-600 border-none">
                                🇹🇳 Focus Tunisie
                              </Badge>
                            ) : null}
                            {isInsurance && (
                              <Badge variant="outline" className="text-[8px] font-bold px-1.5 py-0 border-emerald-300 text-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800" title="Texte réglementaire applicable au secteur des assurances">
                                🛡️ Assurance
                              </Badge>
                            )}
                            {item.isTranslated && (
                              <Badge
                                variant="outline"
                                className="text-[8px] font-bold px-1.5 py-0 border-blue-200 text-blue-600 bg-blue-50/50 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800"
                                title={
                                  isInsurance
                                    ? (item.originalTitle ? `Texte Assurance - Titre original (${item.originalLanguage?.toUpperCase()}): ${item.originalTitle}` : "Texte Assurance traduit en français")
                                    : undefined
                                }
                              >
                                🌐 Traduit ({item.originalLanguage?.toUpperCase() || 'EN'})
                              </Badge>
                            )}
                            <span className="text-[10px] font-bold text-slate-400">
                              {format(parseISO(item.date), 'dd MMMM yyyy', { locale: fr })}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 flex-wrap">
                            {item.source === 'JORT' ? (
                              <button
                                type="button"
                                onClick={() => handleOpenJortArticleModal(item)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 transition-colors shadow-2xs"
                                title="Afficher le texte complet de cet article du JORT dans l'application"
                              >
                                <FileText className="h-3 w-3" />
                                Texte JORT
                              </button>
                            ) : (
                              item.openAccessUrl && (
                                <a
                                  href={item.openAccessUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 transition-colors shadow-2xs"
                                  title="Accéder gratuitement au texte intégral depuis une source officielle publique (si Juridoc demande un abonnement)"
                                >
                                  🔓 {item.openAccessLabel || 'Source libre'}
                                  <ExternalLink className="h-2.5 w-2.5" />
                                </a>
                              )
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleAddToRegulatoryWatch(item)}
                              className="h-7 px-2.5 text-xs font-bold text-amber-700 hover:text-amber-800 hover:bg-amber-50 dark:hover:bg-amber-950/30 rounded-xl gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                              title="Ajouter ce texte officiel au Registre de Veille Réglementaire"
                            >
                              <BookmarkPlus className="h-3 w-3 text-amber-600" />
                              + Registre Veille
                            </Button>
                            {isRegulatoryDocumentItem(item) && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleAddToDocumentManagement(item)}
                                className="h-7 px-2.5 text-xs font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 rounded-xl gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                                title="Archiver ce document officiel dans Gestion Documentaire (/documents)"
                              >
                                <FolderPlus className="h-3 w-3 text-emerald-600" />
                                + Gestion Doc.
                              </Button>
                            )}
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleAnalyzeInRegulatoryWatch(item)}
                              className="h-7 px-2.5 text-xs font-bold text-indigo-600 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 rounded-xl gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity"
                              title="Analyser ce texte avec l'Assistance Conformité IA"
                            >
                              <BrainCircuit className="h-3 w-3 text-indigo-600" />
                              Analyser (IA)
                            </Button>
                            {item.source !== 'JORT' && item.url && (
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs font-bold text-primary flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity hover:underline"
                              >
                                Consulter <ExternalLink className="h-3 w-3" />
                              </a>
                            )}
                          </div>
                        </div>

                        {item.source === 'JORT' ? (
                          <button
                            type="button"
                            dir="auto"
                            onClick={() => handleOpenJortArticleModal(item)}
                            className="text-start text-sm font-bold text-slate-800 dark:text-slate-100 hover:text-primary transition-colors"
                            title={
                              isInsurance
                                ? (item.isTranslated && !showOriginalTitle && item.originalTitle
                                  ? `Texte Assurance - Titre original (${item.originalLanguage?.toUpperCase() || 'VO'}): ${item.originalTitle}`
                                  : "Afficher cet article JORT dans l'application")
                                : "Afficher cet article JORT dans l'application"
                            }
                          >
                            {showOriginalTitle && item.originalTitle ? item.originalTitle : item.title}
                          </button>
                        ) : (
                          <a
                            href={item.openAccessUrl || item.url || '#'}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm font-bold text-slate-800 dark:text-slate-100 hover:text-primary transition-colors"
                            title={
                              isInsurance
                                ? (item.isTranslated && !showOriginalTitle && item.originalTitle
                                  ? `Texte Assurance - Titre original (${item.originalLanguage?.toUpperCase() || 'VO'}): ${item.originalTitle}`
                                  : "Texte réglementaire - Secteur Assurances")
                                : undefined
                            }
                          >
                            {showOriginalTitle && item.originalTitle ? item.originalTitle : item.title}
                          </a>
                        )}

                        {item.isTranslated && showOriginalTitle && (
                          <p className="text-[11px] text-slate-500 italic">
                            Traduction FR : {item.title}
                          </p>
                        )}

                        {item.description && (
                          <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                            {showOriginalTitle && item.originalDescription ? item.originalDescription : item.description}
                          </p>
                        )}
                      </div>
                    );
                  })}

                  {modalNewsList.length === 0 && (
                    <div className="py-16 text-center space-y-2">
                      <Activity className="h-10 w-10 text-slate-300 mx-auto" />
                      <p className="text-sm font-bold text-slate-500">Aucun article ne correspond à votre filtre</p>
                    </div>
                  )}
                </div>
              </div>
            </DialogContent>
          </Dialog>

        </div>

        {/* Analyse KYC & Rapprochement RegTools Section */}
        {loadingRegtools ? (
          <Card className="border-none shadow-xl p-6 bg-white dark:bg-slate-900">
            <div className="flex items-center justify-center py-10 gap-2">
              <RefreshCw className="h-6 w-6 animate-spin text-primary" />
              <span className="text-sm font-semibold text-slate-500">Chargement de l'analyse RegTools...</span>
            </div>
          </Card>
        ) : regtoolsHistory.length === 0 ? (
          <Card className="border-2 border-dashed rounded-3xl p-8 text-center bg-slate-50/50 dark:bg-slate-900/10 hover:bg-slate-50 transition-all cursor-pointer" onClick={() => router.push('/regtools-diff')}>
            <ShieldAlert className="h-10 w-10 text-amber-500 mx-auto mb-3 opacity-60" />
            <h3 className="text-base font-bold text-slate-800 dark:text-slate-200">Analyse de Conformité KYC (RegTools)</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto leading-relaxed">
              Aucun rapport mensuel n'a été enregistré. Accédez à l'outil de rapprochement RegTools pour importer vos portefeuilles et sauvegarder vos rapports.
            </p>
            <Button size="sm" className="mt-4 bg-primary rounded-xl">
              Lancer un Rapprochement
            </Button>
          </Card>
        ) : (
          <div className="space-y-6">
            <div className="flex justify-between items-center gap-4 flex-wrap">
              <div>
                <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white uppercase italic">
                  Analyse de Conformité KYC <span className="text-primary font-black">RegTools</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
                  Rapport mensuel basé sur la période de <span className="font-bold text-slate-700 dark:text-slate-300">{latestMonthLabel}</span>
                </p>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap">
                {dashboardAnnualSummary.monthsCount > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.push(`/regtools-diff?tab=annual&year=${activeAnnualYear}`)}
                    className="shadow-sm border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-700 dark:text-indigo-300 rounded-xl text-xs font-bold tracking-wide gap-1.5"
                    title="Consulter la moyenne pondérée annuelle et la clôture d'exercice"
                  >
                    <BarChart3 className="h-3.5 w-3.5" />
                    <span>Moy. {activeAnnualYear} : {dashboardAnnualSummary.weightedCombinedPctExisting}%</span>
                    <span className="text-[10px] opacity-75">({dashboardAnnualSummary.monthsCount}m)</span>
                    {dashboardAnnualArchive && <Lock className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />}
                  </Button>
                )}
                <Button variant="outline" size="sm" onClick={() => router.push('/regtools-diff')} className="shadow-sm border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900 rounded-xl text-xs font-bold uppercase tracking-wider">
                  Accéder à l'Outil de Rapprochement <ArrowRight className="h-3 w-3 ml-1.5" />
                </Button>
              </div>
            </div>

            {/* KPI Cards Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Taux d'Absence KYC</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-rose-600 dark:text-rose-400">{latestGlobalStats.pctMissing}%</span>
                    {monthlyKycTrendIndicator && (
                      <span className={cn(
                        "text-[9px] font-bold px-1 py-0.5 rounded-md flex items-center",
                        monthlyKycTrendIndicator.improved
                          ? "bg-emerald-500/10 text-emerald-600"
                          : "bg-rose-500/10 text-rose-600"
                      )}>
                        {monthlyKycTrendIndicator.diff > 0 ? "+" : ""}{monthlyKycTrendIndicator.diff}%
                      </span>
                    )}
                  </div>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl shrink-0">
                  <Users className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Dossiers Rapprochés</span>
                  <p className="text-2xl font-black text-slate-800 dark:text-white mt-0.5">
                    {latestGlobalStats.total.toLocaleString("fr-FR")}
                  </p>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-purple-500/10 text-purple-600 dark:text-purple-400 rounded-xl shrink-0">
                  <Target className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Écarts (KYC Absents)</span>
                  <p className="text-2xl font-black text-rose-500 mt-0.5">
                    {latestGlobalStats.missing.toLocaleString("fr-FR")}
                  </p>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Taux de KYC Présents</span>
                  <p className="text-2xl font-black text-emerald-600 mt-0.5">
                    {latestGlobalStats.pctExisting}%
                  </p>
                </div>
              </Card>
            </div>

            {/* RegTools Portfolio Specific KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-violet-500/10 text-violet-600 dark:text-violet-400 rounded-xl shrink-0">
                  <Users className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Clients PEP</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-violet-600 dark:text-violet-400">{latestRegtoolsKPIs.pepCount}</span>
                    <span className="text-[9px] text-slate-400 font-medium">détectés</span>
                  </div>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-xl shrink-0">
                  <ShieldAlert className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Sous Sanctions</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-rose-600 dark:text-rose-400">{latestRegtoolsKPIs.sanctionedCount}</span>
                    <span className="text-[9px] text-slate-400 font-medium">critiques</span>
                  </div>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl shrink-0">
                  <CheckCircle2 className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Taux de Traitement</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                      {latestRegtoolsKPIs.totalForms > 0 ? Math.round((latestRegtoolsKPIs.treatedCount / latestRegtoolsKPIs.totalForms) * 100) : 0}%
                    </span>
                    <span className="text-[9px] text-slate-400 font-medium">({latestRegtoolsKPIs.treatedCount}/{latestRegtoolsKPIs.totalForms})</span>
                  </div>
                </div>
              </Card>

              <Card className="shadow-lg border-none bg-white dark:bg-slate-900 p-5 rounded-2xl relative overflow-hidden flex items-center gap-4">
                <div className="p-3.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl shrink-0">
                  <Activity className="h-6 w-6" />
                </div>
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">Risque Moyen (Score)</span>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-2xl font-black text-amber-600 dark:text-amber-400">{latestRegtoolsKPIs.avgRiskValue}</span>
                    <span className="text-[9px] text-slate-400 font-medium">/ 100</span>
                  </div>
                </div>
              </Card>
            </div>

            {/* Graphs Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Delegation Bar Chart */}
              <Card className="lg:col-span-7 bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm">Taux de Manquement KYC par Délégation</h3>
                  <p className="text-[10px] text-slate-400 font-medium">
                    Moyenne {activeAnnualYear} —{" "}
                    {delegationStats.length > 0 ? delegationStats[0].numberOfMonths : 0} mois enregistré(s)
                  </p>
                </div>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={delegationStats}
                      layout="vertical"
                      margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis type="number" fontSize={9} stroke="#94a3b8" unit="%" />
                      <YAxis dataKey="name" type="category" width={80} fontSize={9} stroke="#94a3b8" />
                      <RechartsTooltip
                        formatter={(value) => [`${value}% d'absence`, 'Absence KYC']}
                        contentStyle={{ fontSize: 10, borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}
                      />
                      <Bar dataKey="pctMissing" radius={[0, 4, 4, 0]} barSize={12}>
                        {delegationStats.map((entry, index) => (
                          <Cell key={`del-cell-${index}`} fill={entry.pctMissing > 15 ? "#ef4444" : entry.pctMissing > 5 ? "#f97316" : "#10b981"} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>

              {/* Monthly Trend Line Chart */}
              <Card className="lg:col-span-5 bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm">Tendance Mensuelle de Conformité</h3>
                  <p className="text-[10px] text-slate-400 font-medium">Évolution du taux d'absence et de conformité KYC</p>
                </div>
                <div className="h-[220px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={monthlyTrendStats} margin={{ top: 10, right: 10, left: -20, bottom: 5 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis dataKey="month" fontSize={9} stroke="#94a3b8" />
                      <YAxis fontSize={9} stroke="#94a3b8" unit="%" domain={[0, 100]} />
                      <RechartsTooltip contentStyle={{ fontSize: 10, borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                      <Legend verticalAlign="top" height={36} iconType="circle" wrapperStyle={{ fontSize: 9, fontWeight: 900 }} />
                      <Line type="monotone" name="KYC Présent (%)" dataKey="pctExisting" stroke="#10b981" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                      <Line type="monotone" name="KYC Absent (%)" dataKey="pctMissing" stroke="#ef4444" strokeWidth={3} dot={{ r: 4 }} activeDot={{ r: 6 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>

            {/* Répartition Risque & Type de Fiche Row */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Pie/Donut Chart for Risk Level */}
              <Card className="lg:col-span-5 bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm">Fiches par Niveau de Risque</h3>
                  <p className="text-[10px] text-slate-400 font-medium">Répartition des fiches importées dans RegTools</p>
                </div>
                <div className="h-[220px] w-full flex items-center justify-center relative">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={riskLevelChartData}
                        cx="50%"
                        cy="50%"
                        innerRadius={60}
                        outerRadius={85}
                        paddingAngle={4}
                        dataKey="value"
                      >
                        {riskLevelChartData.map((entry, index) => (
                          <Cell key={`risk-cell-${index}`} fill={entry.fill} />
                        ))}
                      </Pie>
                      <RechartsTooltip
                        formatter={(value) => [`${value} fiches`, 'Volume']}
                        contentStyle={{ fontSize: 10, borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  {/* Center info */}
                  <div className="absolute text-center">
                    <p className="text-2xl font-black text-slate-800 dark:text-white">
                      {latestRegtoolsKPIs.totalForms.toLocaleString("fr-FR")}
                    </p>
                    <p className="text-[8px] font-black uppercase text-slate-400 tracking-wider">Total Fiches</p>
                  </div>
                </div>
                {/* Custom Legend */}
                <div className="grid grid-cols-3 gap-2 text-center pt-2 border-t border-slate-50 dark:border-slate-800">
                  {riskLevelChartData.map((item, idx) => {
                    const pct = latestRegtoolsKPIs.totalForms > 0 ? (item.value / latestRegtoolsKPIs.totalForms) * 100 : 0;
                    const percentageLabel = pct === 0 ? "0%" : pct < 0.01 ? "< 0.01%" : pct < 1 ? `${pct.toFixed(2)}%` : `${Math.round(pct)}%`;
                    return (
                      <div key={`risk-leg-${idx}`} className="flex flex-col items-center">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2 h-2 rounded-full" style={{ backgroundColor: item.fill }} />
                          <span className="text-[10px] font-bold text-slate-600 dark:text-slate-400">{item.name}</span>
                        </div>
                        <p className="text-xs font-black text-slate-800 dark:text-white mt-0.5">{item.value.toLocaleString("fr-FR")} ({percentageLabel})</p>
                      </div>
                    );
                  })}
                </div>
              </Card>

              {/* Horizontal Bar Chart for Form Types */}
              <Card className="lg:col-span-7 bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm">Répartition par Type de Formulaire</h3>
                  <p className="text-[10px] text-slate-400 font-medium">Top des typologies de fiches de connaissance client</p>
                </div>
                <div className="h-[260px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={formTypesChartData}
                      layout="vertical"
                      margin={{ top: 5, right: 30, left: 20, bottom: 5 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                      <XAxis type="number" fontSize={9} stroke="#94a3b8" />
                      <YAxis dataKey="name" type="category" width={110} fontSize={8.5} fontWeight={700} stroke="#94a3b8" />
                      <RechartsTooltip
                        formatter={(value) => [`${value} fiches`, 'Volume']}
                        contentStyle={{ fontSize: 10, borderRadius: 12, border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }}
                      />
                      <Bar dataKey="count" radius={[0, 4, 4, 0]} barSize={12}>
                        {formTypesChartData.map((entry, index) => {
                          const colors = ["#2563eb", "#3b82f6", "#60a5fa", "#93c5fd", "#bfdbfe"];
                          const fill = colors[index % colors.length];
                          return <Cell key={`form-cell-${index}`} fill={fill} />;
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>

            {/* Critical Agencies & Portfolio comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Top 5 Critical Agencies */}
              <Card className="bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <div>
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm">Top 5 des Entités les plus Critiques</h3>
                    <p className="text-[10px] text-slate-400 font-medium">Taux d'absence de KYC le plus élevé (min. 5 clients)</p>
                  </div>
                  <div className="flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg text-[10px] font-bold self-start sm:self-center">
                    <button
                      onClick={() => setCriticalTypeFilter("all")}
                      className={`px-2.5 py-1 rounded-md transition-all ${criticalTypeFilter === "all" ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"}`}
                    >
                      Tout
                    </button>
                    <button
                      onClick={() => setCriticalTypeFilter("Agence")}
                      className={`px-2.5 py-1 rounded-md transition-all ${criticalTypeFilter === "Agence" ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"}`}
                    >
                      Agences
                    </button>
                    <button
                      onClick={() => setCriticalTypeFilter("Succursale")}
                      className={`px-2.5 py-1 rounded-md transition-all ${criticalTypeFilter === "Succursale" ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm" : "text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"}`}
                    >
                      Succursales
                    </button>
                  </div>
                </div>
                <div className="flex flex-col gap-3">
                  {criticalAgencies.map((agency, idx) => (
                    <div
                      key={`critical-ag-${idx}`}
                      className="p-3 bg-rose-500/5 hover:bg-rose-500/10 border border-rose-500/10 rounded-xl flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex items-center justify-center h-6 w-6 font-bold text-xs bg-rose-100 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-lg shrink-0">
                          {idx + 1}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{agency.nom}</p>
                          <p className="text-[9px] text-slate-400 font-medium">Code {agency.code} • {agency.type}</p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-extrabold text-rose-600 dark:text-rose-400">{agency.pctMissing}%</p>
                        <p className="text-[9px] text-slate-400 font-medium">{agency.missing} absents / {agency.total}</p>
                      </div>
                    </div>
                  ))}
                  {criticalAgencies.length === 0 && (
                    <div className="py-8 text-center text-xs text-slate-400 italic">
                      Aucune entité critique trouvée pour ce filtre.
                    </div>
                  )}
                </div>
              </Card>

              {/* Portfolio Comparison */}
              <Card className="bg-white dark:bg-slate-900 border-none shadow-xl p-5 flex flex-col justify-between gap-4">
                <div>
                  <h3 className="font-bold text-slate-800 dark:text-white text-sm">Taux d'Absence par Portefeuille</h3>
                  <p className="text-[10px] text-slate-400 font-medium">Comparaison des manquements KYC entre Non-Vie et Assurance VIE</p>
                </div>
                <div className="flex flex-col gap-6 justify-center flex-1">
                  {portfolioComparison.map((port, idx) => (
                    <div key={`port-comp-${idx}`} className="space-y-2">
                      <div className="flex justify-between items-center text-xs font-bold">
                        <span className="text-slate-600 dark:text-slate-400 flex items-center gap-2">
                          <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: port.fill }} />
                          {port.name}
                        </span>
                        <span className="text-rose-600 font-black">{port.pctMissing}% d'absence</span>
                      </div>
                      <div className="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-1000"
                          style={{ width: `${port.pctMissing}%`, backgroundColor: port.fill }}
                        />
                      </div>
                      <div className="flex justify-between text-[9px] text-slate-400 font-medium">
                        <span>{(port.total - port.missing).toLocaleString("fr-FR")} dossiers conformes</span>
                        <span>{port.missing.toLocaleString("fr-FR")} écarts</span>
                      </div>
                    </div>
                  ))}
                  {portfolioComparison.length === 0 && (
                    <p className="text-xs text-slate-400 italic text-center py-6">Pas de données comparatives disponibles.</p>
                  )}
                </div>
              </Card>
            </div>
          </div>
        )}


        {/* Action shortcuts */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <ModernActionCard icon={ShieldCheck} title="Alertes Conformité" href="/alerts" color="bg-rose-500" />
          <ModernActionCard icon={LucideMapIcon} title="Risques" href="/risk-mapping" color="bg-amber-500" />
          <ModernActionCard icon={FileText} title="Documents" href="/documents" color="bg-indigo-500" />
          <ModernActionCard icon={Users} title="Équipe" href="/team" color="bg-emerald-500" />
        </div>

        {/* Full Risk History Logs Modal */}
        {showAllRiskLogs && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl flex flex-col max-h-[85vh]">
              <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-1.5 bg-amber-100 dark:bg-amber-950/40 rounded-lg text-amber-600">
                    <History className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-900 dark:text-white text-sm">Historique complet des modifications</h3>
                    <p className="text-[10px] text-slate-400">Journal d&apos;audit de la matrice des risques KYC</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setRiskLogsModalView('consolidated')}
                      className={cn(
                        "px-2.5 py-1 text-[10px] font-bold rounded-lg transition-all",
                        riskLogsModalView === 'consolidated'
                          ? "bg-white dark:bg-slate-900 shadow-xs text-slate-800 dark:text-white"
                          : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      )}
                    >
                      Finalités ({consolidatedRiskLogs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setRiskLogsModalView('all')}
                      className={cn(
                        "px-2.5 py-1 text-[10px] font-bold rounded-lg transition-all",
                        riskLogsModalView === 'all'
                          ? "bg-white dark:bg-slate-900 shadow-xs text-slate-800 dark:text-white"
                          : "text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                      )}
                    >
                      Toutes les étapes ({dashboardRiskFactorLogs.length})
                    </button>
                  </div>
                  <button onClick={() => setShowAllRiskLogs(false)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-900 rounded-lg text-slate-400 hover:text-slate-600 transition-colors">✕</button>
                </div>
              </div>

              {/* Scrollable list */}
              <div className="p-5 overflow-y-auto space-y-3 flex-1">
                {(riskLogsModalView === 'consolidated' ? consolidatedRiskLogs : dashboardRiskFactorLogs).map((log: any) => {
                  const userInitial = String(log.user || "U").trim().charAt(0).toUpperCase();
                  const trans = (log.oldRisk && log.newRisk) ? { oldRisk: log.oldRisk, newRisk: log.newRisk } : riskTransitionsMap[log.id || log.date];
                  const mainFactor = (log.factors && log.factors[0]) || (log.countryName ? "PAYS" : "MATRICE");
                  const factorCfg = getMatrixFactorConfig(mainFactor);
                  return (
                    <div
                      key={`modal-log-${log.id || log.date}`}
                      className={cn(
                        "rounded-xl p-3 border border-slate-100 dark:border-slate-800/80 border-l-[3.5px] flex gap-3 hover:bg-slate-100/60 dark:hover:bg-slate-800/60 transition-all shadow-2xs",
                        factorCfg.borderClass,
                        factorCfg.cardBg
                      )}
                    >
                      <div className={cn("h-8 w-8 rounded-full flex items-center justify-center text-xs font-black shrink-0", factorCfg.avatarClass)}>
                        {userInitial}
                      </div>
                      <div className="space-y-1.5 flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold text-slate-700 dark:text-slate-200 truncate">{log.user}</span>
                          <span className="text-[9px] text-slate-400 shrink-0 font-medium font-mono">
                            {new Date(log.date).toLocaleDateString("fr-FR", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={cn("text-[8.5px] font-black uppercase px-2 py-0.5 rounded-md border flex items-center gap-1 tracking-wider shadow-2xs", factorCfg.badgeClass)}>
                            <span>{factorCfg.icon}</span>
                            <span>{factorCfg.label}</span>
                          </span>
                          {renderRiskTransition(trans)}
                        </div>
                        {renderHighlightedNote(log.note, log.finalState, log.itemComment)}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="p-5 border-t border-slate-100 dark:border-slate-800 flex justify-end">
                <button onClick={() => setShowAllRiskLogs(false)} className="px-4 py-2 text-xs font-semibold text-slate-600 border border-slate-200 dark:border-slate-700 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-900 transition-colors">Fermer</button>
              </div>
            </div>
          </div>
        )}

      </div>

      <Dialog
        open={isCountryListNoteDialogOpen}
        onOpenChange={(open) => {
          setIsCountryListNoteDialogOpen(open);
          if (!open) {
            setCountryListNoteDialogItem(null);
            setSelectedCountryListNames([]);
          }
        }}
      >
        <DialogContent className="max-w-lg max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>Sélectionner les pays à mentionner</DialogTitle>
            <DialogDescription>
              Tous les pays détectés sont sélectionnés. Décochez ceux que vous ne souhaitez pas ajouter à la matrice.
            </DialogDescription>
          </DialogHeader>
          {countryListNoteDialogItem?.countryListChange && (
            <>
              <div className="flex items-center justify-between gap-3 border-b pb-3">
                <span className="text-xs text-muted-foreground">
                  {selectedCountryListNames.length} sur {countryListNoteDialogCountries.length} pays sélectionnés
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedCountryListNames(
                    selectedCountryListNames.length === countryListNoteDialogCountries.length
                      ? []
                      : countryListNoteDialogCountries
                  )}
                >
                  {selectedCountryListNames.length === countryListNoteDialogCountries.length ? "Tout désélectionner" : "Tout sélectionner"}
                </Button>
              </div>
              <div className="max-h-[45vh] overflow-y-auto space-y-1 py-2">
                {countryListNoteDialogCountries.map(countryName => {
                  const item = countryListNoteDialogItem!;
                  const noteKey = getCountryListNoteKey(item, countryName);
                  const alreadySaved = getCountryListNotesForCountry(countryName).some(note => note.key === noteKey);
                  const isSelected = selectedCountryListNames.includes(countryName);
                  return (
                    <label
                      key={countryName}
                      className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 hover:bg-muted/50"
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => setSelectedCountryListNames(current =>
                          isSelected
                            ? current.filter(name => name !== countryName)
                            : [...current, countryName]
                        )}
                        className="mt-0.5 h-4 w-4 accent-violet-600"
                      />
                      <span className="min-w-0 flex-1 text-sm font-medium">{countryName}</span>
                      <span className="text-[10px] text-muted-foreground">
                        {getCountryListActionForCountry(item, countryName) === "removed"
                          ? "Retiré de la liste"
                          : getCountryListActionForCountry(item, countryName) === "added"
                            ? "Ajouté à la liste"
                            : "Mise à jour"}
                        {alreadySaved ? " · Déjà ajouté" : ""}
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="flex justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsCountryListNoteDialogOpen(false)}
                >
                  Annuler
                </Button>
                <Button
                  type="button"
                  disabled={selectedCountryListNames.length === 0 || matrixConfigLoading || savingCountryListKey === countryListNoteDialogItem.countryListChange.key}
                  onClick={async () => {
                    const item = countryListNoteDialogItem;
                    if (!item?.countryListChange) return;
                    const saved = await addCountryListNotesToMatrix(item, selectedCountryListNames);
                    if (saved) {
                      setIsCountryListNoteDialogOpen(false);
                      setCountryListNoteDialogItem(null);
                      setSelectedCountryListNames([]);
                    }
                  }}
                >
                  {savingCountryListKey === countryListNoteDialogItem.countryListChange.key
                    ? "Enregistrement…"
                    : `Ajouter ${selectedCountryListNames.length} mention(s)`}
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      <CreateActionAndDeadlineModal
        open={flashActionModalOpen}
        onOpenChange={setFlashActionModalOpen}
        prefill={flashActionPrefill}
      />

      {/* Modale de lecture intégrale d'un article JORT */}
      <Dialog
        open={isJortModalOpen}
        onOpenChange={(open) => {
          setIsJortModalOpen(open);
          if (!open) {
            jortModalReqIdRef.current += 1;
            setJortArticleContinuing(false);
            setJortCopied(false);
          }
        }}
      >
        <DialogContent className="max-w-3xl h-[86vh] max-h-[86vh] bg-white dark:bg-slate-900 rounded-[2rem] p-6 shadow-2xl border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden">
          <DialogHeader className="pb-4 border-b border-slate-100 dark:border-slate-800 space-y-3 shrink-0">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-rose-500/10 rounded-2xl text-rose-600 dark:text-rose-400 shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800">
                      JORT {jortArticleData?.issueLabel || 'Officiel'}
                    </span>
                    {jortArticleData?.articleLabel && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                        {jortArticleData.articleLabel}
                      </span>
                    )}
                    {jortArticleData && (
                      <span
                        title={jortArticleData.coverage === 'complete' && jortArticleData.savedAt ? "Article complet sauvegardé et partagé avec l'équipe" : undefined}
                        className={cn(
                          "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border",
                          jortArticleData.coverage === 'complete'
                            ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800"
                            : "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800"
                        )}
                      >
                        {jortArticleData.coverage === 'complete' ? 'Texte officiel complet' : 'Texte JORT extrait'}
                      </span>
                    )}
                    {jortArticleContinuing && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-50 text-sky-700 border border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800">
                        <RefreshCw className="h-3 w-3 animate-spin" />
                        Extraction de la suite jusqu&apos;à l&apos;article suivant…
                      </span>
                    )}
                    {!jortArticleContinuing && !jortArticleLoading && jortArticleData?.coverage === 'partial' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleResumeJortArticle()}
                          className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-600 hover:bg-sky-700 text-white transition-colors"
                        >
                          <RefreshCw className="h-3 w-3" />
                          Continuer l&apos;extraction
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRestartJortArticle()}
                          title="Relancer une extraction neuve depuis le début (utile si une ancienne sauvegarde partielle est erronée)"
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 dark:border-slate-600 transition-colors"
                        >
                          Recommencer
                        </button>
                      </>
                    )}
                  </div>
                  <DialogTitle dir="auto" className="text-base sm:text-lg font-black tracking-tight text-slate-900 dark:text-white leading-snug">
                    {selectedJortItem?.title || `${jortArticleData?.articleLabel || 'Article JORT'} — JORT ${jortArticleData?.issueLabel || ''}`}
                  </DialogTitle>
                  <DialogDescription className="text-xs text-slate-500">
                    Lecture dédiée exclusivement à cet article réglementaire du Journal Officiel de la République Tunisienne.
                  </DialogDescription>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200/70 dark:border-slate-700">
                <button
                  type="button"
                  onClick={() => void handleSwitchJortViewMode('original')}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all",
                    jortViewMode === 'original'
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                  )}
                >
                  {isJortArticleFrench ? "Texte officiel JORT (FR)" : "Texte officiel JORT"}
                </button>
                {!isJortArticleFrench && (
                  <button
                    type="button"
                    onClick={() => void handleSwitchJortViewMode('fr')}
                    disabled={jortArticleLoading || !jortArticleData}
                    className={cn(
                      "px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all",
                      jortViewMode === 'fr'
                        ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                        : "text-slate-500 hover:text-slate-800 dark:text-slate-400"
                    )}
                  >
                    Traduction française
                  </button>
                )}
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopyJortArticle}
                disabled={jortArticleLoading || !jortArticleData}
                className="h-8 rounded-xl text-xs font-bold gap-1.5"
              >
                {jortCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {jortCopied ? "Copié" : "Copier l'article"}
              </Button>
            </div>
          </DialogHeader>

          <div className="flex-1 min-h-0 overflow-y-auto pr-1 py-4 space-y-4">
            {jortArticleLoading ? (
              <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                <RefreshCw className="h-7 w-7 text-rose-500 animate-spin" />
                <div className="space-y-1">
                  <p className="text-sm font-bold text-slate-800 dark:text-slate-100">
                    Extraction du texte officiel de l&apos;article en cours…
                  </p>
                  <p className="text-xs text-slate-500">
                    Isolation et reconstitution du texte exact depuis l&apos;édition officielle du JORT.
                  </p>
                </div>
              </div>
            ) : jortArticleData ? (
              <>
                {jortArticleData.error && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                    {jortArticleData.error}
                  </div>
                )}

                {jortViewMode === 'original' && (
                  <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-200/70 dark:border-slate-800 pb-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-500">
                        {isJortArticleFrench ? "Texte officiel JORT (Français)" : "النص الرسمي (JORT — العربية)"}
                      </span>
                      <span className="text-[11px] font-bold text-slate-500">
                        {jortArticleData.articleLabel}
                      </span>
                    </div>

                    {jortArticleData.arabicHeading && (
                      <h4
                        dir={isJortArticleFrench ? "ltr" : "rtl"}
                        lang={isJortArticleFrench ? "fr" : "ar"}
                        className={cn(
                          "text-base font-black text-rose-900 dark:text-rose-200 leading-relaxed",
                          isJortArticleFrench ? "border-l-4 border-rose-500 pl-3" : "border-r-4 border-rose-500 pr-3"
                        )}
                      >
                        {jortArticleData.arabicHeading}
                      </h4>
                    )}

                    <div
                      dir={isJortArticleFrench ? "ltr" : "rtl"}
                      lang={isJortArticleFrench ? "fr" : "ar"}
                      className={cn(
                        "text-[15px] text-slate-900 dark:text-slate-100 whitespace-pre-line font-medium",
                        isJortArticleFrench ? "leading-relaxed" : "leading-[2.05]"
                      )}
                    >
                      {jortArticleData.arabicText}
                    </div>

                    {jortArticleData.additionalClauses && jortArticleData.additionalClauses.length > 0 && (
                      <div className="pt-3 border-t border-dashed border-slate-300 dark:border-slate-700 space-y-3">
                        <p className="text-[11px] font-bold text-slate-500 uppercase tracking-wide">
                          Dispositions et alinéas complémentaires de l&apos;article
                        </p>
                        {jortArticleData.additionalClauses.map((clause, cIdx) => (
                          <div
                            key={cIdx}
                            dir={isJortArticleFrench ? "ltr" : "rtl"}
                            lang={isJortArticleFrench ? "fr" : "ar"}
                            className={cn(
                              "p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 text-[14px] text-slate-800 dark:text-slate-200 whitespace-pre-line",
                              isJortArticleFrench ? "leading-relaxed" : "leading-[1.95]"
                            )}
                          >
                            {clause}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {jortViewMode === 'fr' && (
                  <div className="space-y-4">
                    {jortTranslating ? (
                      <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
                        <RefreshCw className="h-6 w-6 text-rose-500 animate-spin" />
                        <p className="text-xs font-semibold text-slate-500">Traduction française en cours…</p>
                      </div>
                    ) : (
                      <>
                        {jortArticleData.frenchSummary && (
                          <div className="p-4 rounded-2xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200/80 dark:border-rose-900/50 space-y-1.5">
                            <p className="text-[10px] font-black uppercase tracking-widest text-rose-700 dark:text-rose-300">
                              Synthèse Conformité (FR)
                            </p>
                            <p className="text-sm font-semibold text-slate-800 dark:text-slate-100 leading-relaxed">
                              {jortArticleData.frenchSummary}
                            </p>
                          </div>
                        )}
                        {jortArticleData.frenchTranslation && (
                          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 border-b border-slate-100 dark:border-slate-800 pb-2">
                              Traduction française de l&apos;article
                            </p>
                            <div className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
                              {jortArticleData.frenchTranslation}
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </>
            ) : null}
          </div>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              {selectedJortItem && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const enriched = buildEnrichedJortNewsItem(selectedJortItem);
                      setIsJortModalOpen(false);
                      handleAddToRegulatoryWatch(enriched);
                    }}
                    className="h-8 rounded-xl text-xs font-bold gap-1.5 border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                    + Registre Veille
                  </Button>
                  {isRegulatoryDocumentItem(selectedJortItem) && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        const enriched = buildEnrichedJortNewsItem(selectedJortItem);
                        handleAddToDocumentManagement(enriched);
                      }}
                      className="h-8 rounded-xl text-xs font-bold gap-1.5 border-amber-200 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                      + Gestion Doc.
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const enriched = buildEnrichedJortNewsItem(selectedJortItem);
                      setIsJortModalOpen(false);
                      handleAnalyzeInRegulatoryWatch(enriched);
                    }}
                    className="h-8 rounded-xl text-xs font-bold gap-1.5 border-indigo-200 text-indigo-700 hover:bg-indigo-50 dark:border-indigo-800 dark:text-indigo-300"
                  >
                    <BrainCircuit className="h-3.5 w-3.5" />
                    Analyser (IA)
                  </Button>
                </>
              )}
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsJortModalOpen(false)}
              className="h-8 rounded-xl text-xs font-bold"
            >
              Fermer
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}

function ModernActionCard({ icon: Icon, title, href, color }: { icon: any, title: string, href: string, color: string }) {
  return (
    <Link href={href}>
      <Card className="group hover:shadow-2xl transition-all duration-300 border-none bg-white dark:bg-slate-900 shadow-lg hover:-translate-y-1 overflow-hidden relative">
        <div className="absolute inset-0 bg-gradient-to-br from-white/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
        <CardContent className="p-5 flex items-center gap-4 relative z-10">
          <div className={`${color} p-3 rounded-2xl text-white shadow-lg shadow-current/20 group-hover:scale-110 group-hover:rotate-6 transition-all`}>
            <Icon className="h-6 w-6" />
          </div>
          <span className="font-black font-headline text-lg tracking-tighter text-slate-800 dark:text-slate-100">{title}</span>
          <ArrowRight className="ml-auto h-5 w-5 text-muted-foreground opacity-20 group-hover:opacity-100 -translate-x-4 group-hover:translate-x-0 transition-all text-primary" />
        </CardContent>
      </Card>
    </Link>
  );
}
