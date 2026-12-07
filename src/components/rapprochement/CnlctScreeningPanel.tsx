"use client";

import React, { useState, useMemo, useEffect, useTransition, useRef } from "react";
import {
  ShieldAlert, ShieldCheck, Search, RefreshCw, Upload, Download,
  ExternalLink, CheckCircle2, AlertTriangle, XCircle, FileSpreadsheet,
  Building2, UserCheck, ArrowRight, Filter, Info, Eye, Zap, Check,
  Users, Calendar, ChevronLeft, ChevronRight, HelpCircle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { useIdentifiedRegulations } from "@/contexts/IdentifiedRegulationsContext";
import * as XLSX from "xlsx";
import {
  parseCnlctWorkbookEntries,
  extractCnlctCinPatterns,
  matchClientCinWithCnlct,
  type CnlctSanctionEntry,
  type CinMatchStatus,
} from "@/lib/cnlctExcelParser";

interface CnlctSyncApiResponse {
  success: boolean;
  base64Excel?: string;
  publishedDate?: string;
  sourceUrl?: string;
  updateUrl?: string | null;
  arabicSourceUrl?: string;
  unXmlUrl?: string;
  usedFallbackUrl?: boolean;
  error?: string;
}
import { db, isFirebaseConfigured } from "@/lib/firebase";
import {
  extractUniqueClientsFromRegtoolsRows,
  loadLatestRegtoolsSnapshot,
  saveLatestRegtoolsSnapshot,
  type LatestRegtoolsSnapshotMeta
} from "@/lib/regtoolsLatestStore";

// Tampons réutilisables sans allocation mémoire pour éviter les pauses Garbage Collector sur 350k+ clients
const MATCH_BUF_MAX = 256;
const _m1 = new Uint8Array(MATCH_BUF_MAX);
const _m2 = new Uint8Array(MATCH_BUF_MAX);

function computeCharMask(s: string): number {
  let mask = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 97 && c <= 122) mask |= (1 << (c - 97));
    else if (c >= 48 && c <= 57) mask |= (1 << 26);
  }
  return mask;
}

function popcount32(n: number): number {
  n = n - ((n >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Algorithme Jaro-Winkler optimisé (zéro allocation tableau)
function getJaroSimilarity(s1: string, s2: string): number {
  if (s1 === s2) return 1.0;
  let l1 = s1.length;
  let l2 = s2.length;
  if (l1 === 0 || l2 === 0) return 0.0;
  if (l1 > MATCH_BUF_MAX) l1 = MATCH_BUF_MAX;
  if (l2 > MATCH_BUF_MAX) l2 = MATCH_BUF_MAX;

  const matchDistance = Math.max(0, Math.floor(Math.max(l1, l2) / 2) - 1);
  _m1.fill(0, 0, l1);
  _m2.fill(0, 0, l2);

  let matches = 0;
  let transpositions = 0;

  for (let i = 0; i < l1; i++) {
    const start = i > matchDistance ? i - matchDistance : 0;
    const end = i + matchDistance + 1 < l2 ? i + matchDistance + 1 : l2;
    const ch = s1.charCodeAt(i);
    for (let j = start; j < end; j++) {
      if (_m2[j] !== 0 || ch !== s2.charCodeAt(j)) continue;
      _m1[i] = 1;
      _m2[j] = 1;
      matches++;
      break;
    }
  }

  if (matches === 0) return 0.0;
  let k = 0;
  for (let i = 0; i < l1; i++) {
    if (_m1[i] === 0) continue;
    while (_m2[k] === 0) k++;
    if (s1.charCodeAt(i) !== s2.charCodeAt(k)) transpositions++;
    k++;
  }

  return (matches / l1 + matches / l2 + (matches - transpositions / 2) / matches) / 3.0;
}

function getJaroWinklerSimilarity(s1: string, s2: string): number {
  const jaro = getJaroSimilarity(s1, s2);
  if (jaro === 1.0 || jaro === 0.0) return jaro;
  let prefix = 0;
  const maxP = Math.min(4, Math.min(s1.length, s2.length));
  for (let i = 0; i < maxP; i++) {
    if (s1.charCodeAt(i) === s2.charCodeAt(i)) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

function normalizeScreeningName(name: string): string {
  if (!name) return "";
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

interface PortfolioClient {
  identifiant: string;
  name: string;
  normName: string;
  agence: string;
  portfolio: string;
  monthKey: string;
}

export interface CnlctScreeningMatch {
  client: PortfolioClient;
  sanction: CnlctSanctionEntry;
  score: number; // 0 to 100
  matchType: "EXACT" | "HIGH" | "MEDIUM";
  matchedVariant?: string;
  cinMatchStatus?: CinMatchStatus;
  matchedCinPattern?: string;
  status: "PENDING" | "CONFIRMED" | "DISMISSED";
  notes?: string;
}

interface CnlctScreeningPanelProps {
  savedReports: any[];
  latestLiveRegtools?: {
    rows: any[];
    fileName?: string;
    idCol?: string;
  } | null;
}

export const CnlctScreeningPanel: React.FC<CnlctScreeningPanelProps> = ({
  savedReports,
  latestLiveRegtools = null,
}) => {
  const { toast } = useToast();
  const { addIdentifiedRegulation } = useIdentifiedRegulations();
  const [isPending, startTransition] = useTransition();

  // Données CNLCT
  const [cnlctEntries, setCnlctEntries] = useState<CnlctSanctionEntry[]>([]);
  const [publishedDate, setPublishedDate] = useState<string>("05/11/2026");
  const [sourceUrl, setSourceUrl] = useState<string>("https://www.cnlct.tn/fr/?page_id=1684");
  const [arabicUrl, setArabicUrl] = useState<string>("https://www.cnlct.tn/?page_id=2559");
  const [unXmlUrl, setUnXmlUrl] = useState<string>("https://scsanctions.un.org/resources/xml/fr/consolidated.xml");
  const [isLoadingLive, setIsLoadingLive] = useState(false);

  // Dernier fichier RegTools indexé (Cloud Firestore ou fichier actif en session)
  const [savedLatestClients, setSavedLatestClients] = useState<PortfolioClient[]>([]);
  const [savedLatestMeta, setSavedLatestMeta] = useState<LatestRegtoolsSnapshotMeta | null>(null);
  const [isLoadingLatestSnapshot, setIsLoadingLatestSnapshot] = useState(false);
  const [isIndexingRegtools, setIsIndexingRegtools] = useState(false);

  // Recherche unitaire
  const [unitSearchQuery, setUnitSearchQuery] = useState("");
  const [activeTab, setActiveTab] = useState<"cross" | "unit" | "sources" | "clients">("cross");

  // Périmètre de filtrage : par défaut les clients en écarts hors RegTools (ou dernier RegTools si aucun écart)
  const [selectedScope, setSelectedScope] = useState<"ECARTS_ONLY" | "LATEST_AND_ECARTS" | "LATEST_REGTOOLS" | "CUSTOM">("ECARTS_ONLY");
  const [includeCinMismatch, setIncludeCinMismatch] = useState(false);
  const [customClients, setCustomClients] = useState<PortfolioClient[]>([]);

  // Navigation dans la liste des clients
  const [clientSearchQuery, setClientSearchQuery] = useState("");
  const [clientCurrentPage, setClientCurrentPage] = useState(1);
  const CLIENTS_PER_PAGE = 40;

  // Filtrage portefeuille
  const [isScreening, setIsScreening] = useState(false);
  const [screeningProgress, setScreeningProgress] = useState<{ processed: number; total: number; pct: number } | null>(null);
  const cancelScreeningRef = useRef(false);
  const [screeningMatches, setScreeningMatches] = useState<CnlctScreeningMatch[]>([]);
  const [filterThreshold, setFilterThreshold] = useState<number>(98); // % (98%-100% : Nom + Prénom + CIN)
  const [filterStatus, setFilterStatus] = useState<"ALL" | "PENDING" | "CONFIRMED" | "DISMISSED">("ALL");
  const [searchMatchQuery, setSearchMatchQuery] = useState("");
  const [matchCurrentPage, setMatchCurrentPage] = useState(1);
  const MATCHES_PER_PAGE = 40;

  // Extraire la liste unique des clients depuis les rapports RegTools
  const portfolioClients: PortfolioClient[] = useMemo(() => {
    const map = new Map<string, PortfolioClient>();

    savedReports.forEach((report: any) => {
      const month = report.monthLabel || report.monthKey || "Rapport";
      const pType = report.reconciliationType || "NS";

      const processRows = (rows: any[], idKey: string, nameKey: string, agKey: string, portfolioTag: string) => {
        if (!Array.isArray(rows)) return;
        for (const row of rows) {
          const rawId = String(row[idKey] || row["Identifiant"] || row["CIN"] || "").trim();
          const rawName = String(row[nameKey] || row["NOM_CLIENT"] || row["Nom et prénom du souscripteur"] || "").trim();
          const rawAg = String(row[agKey] || row["N_GESTIONNAIRE"] || row["Canal de souscription"] || "").trim();
          if (!rawName) continue;

          const norm = normalizeScreeningName(rawName);
          const uniqueKey = `${norm}_${rawId}`;
          if (!map.has(uniqueKey)) {
            map.set(uniqueKey, {
              identifiant: rawId || "N/A",
              name: rawName,
              normName: norm,
              agence: rawAg || "Non spécifiée",
              portfolio: portfolioTag,
              monthKey: month,
            });
          }
        }
      };

      const nsIdCol = report.mapping?.nsId || "Identifiant";
      const nsNameCol = (report.columnsNS || []).find((c: string) => /nom/i.test(c) && !/num|n_|n°/i.test(c)) || "NOM_CLIENT";
      const nsAgCol = report.mapping?.nsAgence || "N_GESTIONNAIRE";

      const vieIdCol = report.mapping?.vieId || "Numéro de carte d identité ou matricule fiscal";
      const vieNameCol = (report.columnsVIE || []).find((c: string) => /nom/i.test(c) && !/num|n_|n°/i.test(c)) || "Nom et prénom du souscripteur";
      const vieAgCol = report.mapping?.vieAgence || "Canal de souscription";

      if (report.missingRows) {
        if (pType === "VIE") {
          processRows(report.missingRows, vieIdCol, vieNameCol, vieAgCol, "VIE");
        } else if (pType === "BOTH") {
          processRows(report.missingRows.filter((r: any) => r.__sourcePortfolio !== "VIE"), nsIdCol, nsNameCol, nsAgCol, "NS");
          processRows(report.missingRows.filter((r: any) => r.__sourcePortfolio === "VIE"), vieIdCol, vieNameCol, vieAgCol, "VIE");
        } else {
          processRows(report.missingRows, nsIdCol, nsNameCol, nsAgCol, "NS");
        }
      }
    });

    return Array.from(map.values());
  }, [savedReports]);

  // Chargement automatique depuis Firestore du DERNIER fichier RegTools le plus récent
  useEffect(() => {
    let cancelled = false;
    if (!isFirebaseConfigured || !db) return;
    setIsLoadingLatestSnapshot(true);
    loadLatestRegtoolsSnapshot(db)
      .then(({ meta, clients }) => {
        if (cancelled) return;
        if (meta) setSavedLatestMeta(meta);
        if (clients.length > 0) setSavedLatestClients(clients);
      })
      .catch((err) => {
        console.warn("[CNLCT] Impossible de charger le dernier snapshot RegTools:", err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingLatestSnapshot(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Clients extraits du fichier RegTools actif en session (priorité absolue si chargé)
  const liveRegtoolsClients: PortfolioClient[] = useMemo(() => {
    if (!latestLiveRegtools?.rows || latestLiveRegtools.rows.length === 0) return [];
    return extractUniqueClientsFromRegtoolsRows(
      latestLiveRegtools.rows,
      latestLiveRegtools.fileName || "Fichier RegTools en session",
      latestLiveRegtools.idCol
    );
  }, [latestLiveRegtools]);

  // Dernier fichier RegTools disponible (session active en priorité, sinon dernier snapshot Firestore)
  const latestRegtoolsClients: PortfolioClient[] = useMemo(() => {
    return liveRegtoolsClients.length > 0 ? liveRegtoolsClients : savedLatestClients;
  }, [liveRegtoolsClients, savedLatestClients]);

  const latestRegtoolsInfo = useMemo(() => {
    if (liveRegtoolsClients.length > 0) {
      return {
        fileName: latestLiveRegtools?.fileName || "Fichier RegTools en session",
        dateLabel: "Session active",
        count: liveRegtoolsClients.length,
        isLiveSession: true,
      };
    }
    if (savedLatestMeta && savedLatestClients.length > 0) {
      const formattedDate = (() => {
        try {
          return new Date(savedLatestMeta.uploadedAt).toLocaleDateString("fr-FR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit",
          });
        } catch {
          return savedLatestMeta.uploadedAt;
        }
      })();
      return {
        fileName: savedLatestMeta.fileName,
        dateLabel: formattedDate,
        count: savedLatestClients.length,
        isLiveSession: false,
      };
    }
    return null;
  }, [liveRegtoolsClients, latestLiveRegtools, savedLatestMeta, savedLatestClients]);

  // Fusion unique : Dernier fichier RegTools + Clients en Écarts hors RegTools
  const latestAndEcartsClients: PortfolioClient[] = useMemo(() => {
    if (portfolioClients.length === 0) return latestRegtoolsClients;
    if (latestRegtoolsClients.length === 0) return portfolioClients;
    const seen = new Set<string>();
    const combined: PortfolioClient[] = [];
    for (const c of latestRegtoolsClients) {
      const k = `${c.normName}_${c.identifiant}`;
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(c);
      }
    }
    for (const c of portfolioClients) {
      const k = `${c.normName}_${c.identifiant}`;
      if (!seen.has(k)) {
        seen.add(k);
        combined.push(c);
      }
    }
    return combined;
  }, [latestRegtoolsClients, portfolioClients]);

  // Sélection automatique du périmètre : privilégier les Écarts (hors RegTools) dès qu'il y en a, sinon Dernier RegTools
  useEffect(() => {
    if (portfolioClients.length > 0) {
      setSelectedScope((prev) => (prev === "CUSTOM" ? prev : "ECARTS_ONLY"));
    } else if (latestRegtoolsClients.length > 0) {
      setSelectedScope((prev) => (prev === "CUSTOM" ? prev : "LATEST_REGTOOLS"));
    }
  }, [portfolioClients.length, latestRegtoolsClients.length]);

  // Portefeuille actif selon le périmètre sélectionné
  const activePortfolioClients: PortfolioClient[] = useMemo(() => {
    if (selectedScope === "CUSTOM" && customClients.length > 0) {
      return customClients;
    }
    if (selectedScope === "LATEST_AND_ECARTS") {
      return latestAndEcartsClients;
    }
    if (selectedScope === "LATEST_REGTOOLS") {
      return latestRegtoolsClients;
    }
    return portfolioClients.length > 0 ? portfolioClients : latestRegtoolsClients;
  }, [selectedScope, customClients, latestAndEcartsClients, latestRegtoolsClients, portfolioClients]);

  // Uploader et enregistrer immédiatement le dernier fichier RegTools dans Firestore
  const handleUploadLatestRegtoolsFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsIndexingRegtools(true);

    const reader = new FileReader();
    reader.onload = async (evt) => {
      try {
        const buf = evt.target?.result;
        const workbook = XLSX.read(buf, { type: "array" });
        const sheetName = workbook.SheetNames[0];
        const rows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "" });
        const extracted = extractUniqueClientsFromRegtoolsRows(rows, file.name);

        if (extracted.length === 0) {
          toast({
            variant: "destructive",
            title: "Fichier RegTools non reconnu",
            description: "Aucune colonne de nom / identifiant client trouvée dans ce fichier.",
          });
          return;
        }

        setSavedLatestClients(extracted);
        setSelectedScope("LATEST_REGTOOLS");

        if (isFirebaseConfigured && db) {
          const meta = await saveLatestRegtoolsSnapshot(db, rows, file.name);
          if (meta) setSavedLatestMeta(meta);
        } else {
          setSavedLatestMeta({
            fileName: file.name,
            uploadedAt: new Date().toISOString(),
            totalRows: rows.length,
            totalClients: extracted.length,
            chunkCount: 1,
          });
        }

        toast({
          title: "✅ Dernier fichier RegTools indexé",
          description: `${extracted.length.toLocaleString("fr-FR")} clients uniques issus de "${file.name}" sont désormais utilisés par défaut pour le cross-filtrage CNLCT.`,
        });
      } catch (err: any) {
        toast({
          variant: "destructive",
          title: "Erreur d'import RegTools",
          description: err?.message || "Impossible de lire ce fichier Excel/CSV.",
        });
      } finally {
        setIsIndexingRegtools(false);
        e.target.value = "";
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Import ad-hoc d'un fichier client dédié (.xlsx, .csv)
  const handleCustomClientsUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const workbook = XLSX.read(bstr, { type: "binary" });
        const sheetName = workbook.SheetNames[0];
        const rows: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: "" });

        const mapped: PortfolioClient[] = [];
        const seen = new Set<string>();

        rows.forEach((row, idx) => {
          let rawName = "";
          let rawId = "";
          let rawAg = "";

          for (const [k, v] of Object.entries(row)) {
            const kl = k.toLowerCase();
            if (/nom|client|souscripteur|adherent/i.test(kl) && !/num|n_|n°/i.test(kl) && !rawName) {
              rawName = String(v ?? "").trim();
            } else if (/identifiant|cin|matricule|police|contrat/i.test(kl) && !rawId) {
              rawId = String(v ?? "").trim();
            } else if (/agence|gestionnaire|canal/i.test(kl) && !rawAg) {
              rawAg = String(v ?? "").trim();
            }
          }

          if (rawName) {
            const norm = normalizeScreeningName(rawName);
            const key = `${norm}_${rawId}`;
            if (!seen.has(key)) {
              seen.add(key);
              mapped.push({
                identifiant: rawId || `LIGNE-${idx + 1}`,
                name: rawName,
                normName: norm,
                agence: rawAg || "Non spécifiée",
                portfolio: "IMPORT_EXTERNE",
                monthKey: file.name,
              });
            }
          }
        });

        if (mapped.length === 0) {
          toast({
            variant: "destructive",
            title: "Aucun client détecté",
            description: "Le fichier ne semble pas contenir de colonne de nom de client.",
          });
          return;
        }

        setCustomClients(mapped);
        setSelectedScope("CUSTOM");
        toast({
          title: "📁 Fichier Clients Importé",
          description: `${mapped.length.toLocaleString("fr-FR")} clients uniques chargés depuis "${file.name}" pour le cross-filtrage.`,
        });
      } catch (err) {
        toast({
          variant: "destructive",
          title: "Erreur lecture fichier",
          description: "Format de fichier non pris en charge.",
        });
      }
    };
    reader.readAsBinaryString(file);
  };

  // Chargement initial ou synchronisation live via route API dédiée (/api/cnlct/sanctions)
  const handleSyncLiveCnlct = async () => {
    setIsLoadingLive(true);
    try {
      const response = await fetch("/api/cnlct/sanctions", {
        method: "GET",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(`Statut HTTP ${response.status}`);
      }
      const res: CnlctSyncApiResponse = await response.json();
      if (res.success && res.base64Excel) {
        const workbook = XLSX.read(res.base64Excel, { type: "base64" });
        const entries = parseCnlctWorkbookEntries(
          workbook,
          "CNLCT (Commission Nationale de Lutte Contre le Terrorisme)"
        );
        if (entries.length === 0) {
          throw new Error("Le fichier Excel CNLCT téléchargé ne contient aucune entité exploitable.");
        }

        setCnlctEntries(entries);
        if (res.publishedDate) setPublishedDate(res.publishedDate);
        if (res.sourceUrl) setSourceUrl(res.sourceUrl);
        if (res.arabicSourceUrl) setArabicUrl(res.arabicSourceUrl);
        if (res.unXmlUrl) setUnXmlUrl(res.unXmlUrl);

        toast({
          title: "✅ Liste CNLCT Synchronisée",
          description: `${entries.length.toLocaleString("fr-FR")} personnes/entités nommément identifiées chargées (édition du ${res.publishedDate || "05/11/2026"}).`,
        });
      } else {
        toast({
          variant: "destructive",
          title: "Synchronisation distante indisponible",
          description: res.error || "Impossible de joindre cnlct.tn pour le moment. Utilisez « Importer .xlsx ».",
        });
      }
    } catch (e: any) {
      toast({
        variant: "destructive",
        title: "Erreur de connexion CNLCT",
        description: `${e?.message || "Erreur réseau."} — Vous pouvez importer le fichier .xlsx manuellement via « Importer .xlsx ».`,
      });
    } finally {
      setIsLoadingLive(false);
    }
  };

  // Import manuel de fichier Excel (.xlsx CNLCT)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const buf = evt.target?.result;
        const workbook = XLSX.read(buf, { type: "array" });
        const mapped = parseCnlctWorkbookEntries(workbook, `Fichier Importé : ${file.name}`);

        if (mapped.length === 0) {
          toast({
            variant: "destructive",
            title: "Aucune entité détectée",
            description: "Le fichier ne contient pas de colonnes Nom / Prénom reconnues.",
          });
          return;
        }

        setCnlctEntries(mapped);
        setPublishedDate(file.name.replace(/\.[^/.]+$/, ""));
        toast({
          title: "📄 Fichier CNLCT importé",
          description: `${mapped.length} personnes/entités nommément chargées avec succès.`,
        });
      } catch (err: any) {
        toast({
          variant: "destructive",
          title: "Erreur lecture Excel",
          description: "Le format du fichier Excel n'a pas pu être analysé.",
        });
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsArrayBuffer(file);
  };

  // Exécution asynchrone et non-bloquante du Cross-Filtrage (380k+ clients sans geler Chrome)
  const runAutoScreening = async () => {
    if (cnlctEntries.length === 0) {
      toast({
        variant: "destructive",
        title: "Liste CNLCT non chargée",
        description: "Veuillez d'abord synchroniser la liste CNLCT ou importer un fichier Excel.",
      });
      return;
    }

    if (activePortfolioClients.length === 0) {
      toast({
        variant: "destructive",
        title: "Aucun client à filtrer",
        description: "Chargez d'abord un fichier RegTools ou sélectionnez un périmètre clients.",
      });
      return;
    }

    cancelScreeningRef.current = false;
    setIsScreening(true);
    setMatchCurrentPage(1);
    const totalClients = activePortfolioClients.length;
    setScreeningProgress({ processed: 0, total: totalClients, pct: 0 });

    // Laisser l'UI afficher la barre de progression immédiatement
    await new Promise((resolve) => setTimeout(resolve, 20));

    interface PrecompSanction {
      entry: CnlctSanctionEntry;
      normFull: string;
      normInv: string;
      normShort: string;
      normShortInv: string;
      maskFull: number;
      maskShort: number;
      cinPatterns: string[];
    }

    const precompSanctions: PrecompSanction[] = [];
    const exactMap = new Map<string, PrecompSanction[]>();

    const registerExact = (key: string, ps: PrecompSanction) => {
      if (!key) return;
      const list = exactMap.get(key);
      if (list) {
        if (!list.includes(ps)) list.push(ps);
      } else {
        exactMap.set(key, [ps]);
      }
    };

    for (const sanction of cnlctEntries) {
      const normFull = normalizeScreeningName(sanction.fullName);
      if (!normFull) continue;
      const normNom = normalizeScreeningName(sanction.nom);
      const normPrenom = normalizeScreeningName(sanction.prenom);
      const normInv = normNom && normPrenom ? `${normNom} ${normPrenom}`.trim() : normFull;
      const normShort = sanction.shortName ? normalizeScreeningName(sanction.shortName) : "";
      const firstPrenomWord = normPrenom ? normPrenom.split(" ")[0] || "" : "";
      const normShortInv =
        firstPrenomWord && normNom && firstPrenomWord !== normNom
          ? `${normNom} ${firstPrenomWord}`.trim()
          : "";

      const cinPatterns =
        sanction.cinPatterns && sanction.cinPatterns.length > 0
          ? sanction.cinPatterns
          : extractCnlctCinPatterns(sanction.divers);

      const ps: PrecompSanction = {
        entry: sanction,
        normFull,
        normInv,
        normShort,
        normShortInv,
        maskFull: computeCharMask(normFull),
        maskShort: normShort ? computeCharMask(normShort) : computeCharMask(normFull),
        cinPatterns,
      };
      precompSanctions.push(ps);
      registerExact(normFull, ps);
      registerExact(normInv, ps);
      registerExact(normShort, ps);
      registerExact(normShortInv, ps);
    }

    const matches: CnlctScreeningMatch[] = [];
    const CHUNK_SIZE = 4000;

    for (let start = 0; start < totalClients; start += CHUNK_SIZE) {
      if (cancelScreeningRef.current) break;

      const end = Math.min(start + CHUNK_SIZE, totalClients);
      for (let ci = start; ci < end; ci++) {
        const client = activePortfolioClients[ci];
        const cName = client.normName;
        if (!cName || cName.length < 3) continue;

        const cMask = computeCharMask(cName);
        const cPop = popcount32(cMask);
        const minCommonBits = Math.min(3, Math.max(1, Math.floor(cPop * 0.45)));

        // 1. Lookup exact O(1) + contrôle CIN CNLCT
        const exactHits = exactMap.get(cName);
        let exactSeen: Set<CnlctSanctionEntry> | null = null;
        if (exactHits) {
          exactSeen = new Set<CnlctSanctionEntry>();
          for (const ps of exactHits) {
            exactSeen.add(ps.entry);
            const cinRes = matchClientCinWithCnlct(client.identifiant, ps.cinPatterns);
            if (cinRes.status === "MISMATCH" && !includeCinMismatch) {
              continue;
            }
            const baseVariant =
              ps.normFull === cName
                ? "Nom complet identique"
                : ps.normShort === cName || ps.normShortInv === cName
                  ? "Prénom + Nom identiques (forme courte)"
                  : "Nom / Prénom inversés identiques";
            const matchedVariant =
              cinRes.status === "EXACT"
                ? `${baseVariant} + CIN 8/8`
                : cinRes.status === "PARTIAL_MATCH"
                  ? `${baseVariant} + CIN (${cinRes.matchedPattern})`
                  : cinRes.status === "MISMATCH"
                    ? `${baseVariant} (⚠️ CIN différent)`
                    : baseVariant;
            const score =
              cinRes.status === "EXACT"
                ? 100
                : cinRes.status === "PARTIAL_MATCH"
                  ? (ps.normFull === cName ? 100 : 99)
                  : cinRes.status === "MISMATCH"
                    ? 85
                    : 95;
            matches.push({
              client,
              sanction: ps.entry,
              score,
              matchType: score >= 98 ? "EXACT" : cinRes.status === "MISMATCH" ? "MEDIUM" : "HIGH",
              matchedVariant:
                cinRes.status === "UNKNOWN"
                  ? `${baseVariant} (sans confirmation CIN)`
                  : matchedVariant,
              cinMatchStatus: cinRes.status,
              matchedCinPattern: cinRes.matchedPattern,
              status: "PENDING",
            });
          }
        }

        // 2. Recherche croisée CIN CNLCT + similitude nominative filtrée par bitmask
        for (let si = 0; si < precompSanctions.length; si++) {
          const ps = precompSanctions[si];
          if (exactSeen && exactSeen.has(ps.entry)) continue;

          const cinRes =
            ps.cinPatterns.length > 0
              ? matchClientCinWithCnlct(client.identifiant, ps.cinPatterns)
              : { status: "UNKNOWN" as CinMatchStatus };

          // Si la fiche CNLCT a un CIN masqué et que le CIN client est différent, on ignore cet homonyme par défaut
          if (cinRes.status === "MISMATCH" && !includeCinMismatch) {
            continue;
          }

          // Cas fort : CIN complet 8/8 identique même avec variation de nom
          if (cinRes.status === "EXACT") {
            matches.push({
              client,
              sanction: ps.entry,
              score: 100,
              matchType: "EXACT",
              matchedVariant: `🪪 CIN complet identique (${cinRes.matchedPattern})`,
              cinMatchStatus: "EXACT",
              matchedCinPattern: cinRes.matchedPattern,
              status: "PENDING",
            });
            continue;
          }

          const unionMask = ps.maskFull | ps.maskShort;
          if (cinRes.status !== "PARTIAL_MATCH" && popcount32(cMask & unionMask) < minCommonBits) {
            continue;
          }

          let bestScore = 0;
          let matchedVariant = "";

          if (popcount32(cMask & ps.maskFull) >= minCommonBits || cinRes.status === "PARTIAL_MATCH") {
            const jwFull = getJaroWinklerSimilarity(cName, ps.normFull);
            const jwInv =
              ps.normInv !== ps.normFull ? getJaroWinklerSimilarity(cName, ps.normInv) : 0;
            const fullScore = Math.round(Math.max(jwFull, jwInv) * 100);
            if (fullScore > bestScore) {
              bestScore = fullScore;
              matchedVariant = jwInv > jwFull ? "Nom / Prénom inversés" : "Nom complet CNLCT";
            }
          }

          if (ps.normShort && (popcount32(cMask & ps.maskShort) >= minCommonBits || cinRes.status === "PARTIAL_MATCH")) {
            const jwShort = getJaroWinklerSimilarity(cName, ps.normShort);
            const jwShortInv = ps.normShortInv
              ? getJaroWinklerSimilarity(cName, ps.normShortInv)
              : 0;
            const shortScore = Math.round(Math.max(jwShort, jwShortInv) * 100);
            if (shortScore > bestScore) {
              bestScore = shortScore;
              matchedVariant = "Prénom + Nom (hors patronyme paternel)";
            }
          }

          if (cinRes.status === "PARTIAL_MATCH") {
            // CIN partiel CNLCT concordant + nom & prénom cohérents (>= 75% -> 98-99%, 65-74% -> 96%)
            if (bestScore >= 65) {
              const boostedScore = bestScore >= 94 ? 99 : bestScore >= 75 ? 98 : 96;
              matches.push({
                client,
                sanction: ps.entry,
                score: boostedScore,
                matchType: boostedScore >= 98 ? "EXACT" : "HIGH",
                matchedVariant: `🪪 CIN partiel (${cinRes.matchedPattern}) + ${matchedVariant}`,
                cinMatchStatus: "PARTIAL_MATCH",
                matchedCinPattern: cinRes.matchedPattern,
                status: "PENDING",
              });
            }
          } else if (cinRes.status === "MISMATCH") {
            // Uniquement si includeCinMismatch est coché et forte similitude nominative
            if (bestScore >= 90) {
              matches.push({
                client,
                sanction: ps.entry,
                score: Math.min(bestScore, 92),
                matchType: "MEDIUM",
                matchedVariant: `${matchedVariant} (⚠️ CIN différent)`,
                cinMatchStatus: "MISMATCH",
                status: "PENDING",
              });
            }
          } else {
            // Pas de CIN comparable (ex. Passeport/MF ou CNLCT sans CIN) : plafonné à 95% (masqué au seuil 98%-100%)
            if (bestScore >= 92) {
              matches.push({
                client,
                sanction: ps.entry,
                score: Math.min(bestScore, 95),
                matchType: "HIGH",
                matchedVariant: `${matchedVariant} (sans confirmation CIN)`,
                cinMatchStatus: "UNKNOWN",
                status: "PENDING",
              });
            }
          }
        }
      }

      const pct = Math.min(100, Math.round((end / totalClients) * 100));
      setScreeningProgress({ processed: end, total: totalClients, pct });
      // Rendre la main au thread UI pour éviter tout blocage du navigateur
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    matches.sort((a, b) => b.score - a.score);
    setScreeningMatches(matches);
    setIsScreening(false);
    setScreeningProgress(null);

    toast({
      title: cancelScreeningRef.current ? "⏹️ Cross-Filtrage interrompu" : "🛡️ Cross-Filtrage Terminé",
      description: cancelScreeningRef.current
        ? `Analyse arrêtée : ${matches.length} correspondance(s) déjà relevée(s).`
        : `${totalClients.toLocaleString("fr-FR")} clients MAE comparés à ${cnlctEntries.length.toLocaleString("fr-FR")} entités CNLCT : ${matches.length} alerte(s) identifiée(s).`,
    });
  };

  // Convertir une correspondance en Alerte Conformité formelle
  const handleEscalateToAlert = async (match: CnlctScreeningMatch) => {
    try {
      await addIdentifiedRegulation({
        title: `🚨 Alerte Sanction CNLCT : Correspondance Client [${match.client.name}] (${match.score}% concordance)`,
        source: "CNLCT",
        publicationDate: new Date().toISOString().split("T")[0],
        summary: `Filtrage LCB-FT CNLCT : Le client MAE "${match.client.name}" (ID: ${match.client.identifiant}, Agence: ${match.client.agence}, Portefeuille: ${match.client.portfolio}) présente une concordance de ${match.score}% avec l'entité sanctionnée "${match.sanction.fullName}". Décision : ${match.sanction.decisionInscription || 'Non spécifiée'}. Motif : ${match.sanction.justification || 'Inscription liste nationale'}.`,
        criticality: match.score >= 90 ? "Haute" : "Moyenne",
        status: "Nouveau",
        type: "Alerte urgente",
      });

      // Mettre à jour l'état local
      setScreeningMatches(prev =>
        prev.map(m =>
          m.client.identifiant === match.client.identifiant && m.sanction.id === match.sanction.id
            ? { ...m, status: "CONFIRMED" }
            : m
        )
      );

      toast({
        title: "🚨 Alerte Conformité générée",
        description: `Le dossier a été transféré au Centre d'Alertes pour analyse approfondie.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Erreur",
        description: "Impossible de créer l'alerte pour le moment.",
      });
    }
  };

  // Marquer comme faux positif
  const handleDismissMatch = (match: CnlctScreeningMatch) => {
    setScreeningMatches(prev =>
      prev.map(m =>
        m.client.identifiant === match.client.identifiant && m.sanction.id === match.sanction.id
          ? { ...m, status: "DISMISSED" }
          : m
      )
    );
    toast({
      title: "Statut mis à jour",
      description: "La correspondance a été classée comme faux positif.",
    });
  };

  // Exporter le PV d'audit en Excel
  const handleExportAuditExcel = () => {
    const dataToExport = screeningMatches.map(m => ({
      "Score (%)": `${m.score}%`,
      "Statut Conformité": m.status === "CONFIRMED" ? "Concordance Avérée" : m.status === "DISMISSED" ? "Faux Positif (Validé)" : "À Vérifier",
      "Nom Client MAE": m.client.name,
      "Identifiant Client": m.client.identifiant,
      "Agence MAE": m.client.agence,
      "Portefeuille": m.client.portfolio,
      "N° Liste CNLCT": m.sanction.id,
      "Nom Entité CNLCT": m.sanction.fullName,
      "Critère Rapprochement": m.matchedVariant || m.matchType,
      "Nationalité CNLCT": m.sanction.nationalite || "Tunisienne",
      "Date / Lieu Naissance": m.sanction.dateLieuNaissance || "N/A",
      "Adresse CNLCT": m.sanction.adresse || "N/A",
      "Décision CNLCT": m.sanction.decisionInscription || "N/A",
      "Justification CNLCT": m.sanction.justification || "N/A",
      "Divers / CIN CNLCT": m.sanction.divers || "N/A",
      "Date Contrôle": new Date().toLocaleDateString("fr-FR"),
      "Référence Source": `CNLCT ${publishedDate}`,
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "PV_Audit_Filtrage_CNLCT");
    XLSX.writeFile(wb, `PV_Audit_Filtrage_CNLCT_${new Date().toISOString().split("T")[0]}.xlsx`);

    toast({
      title: "📥 Export Excel Généré",
      description: "Le PV d'audit de filtrage CNLCT a été téléchargé.",
    });
  };

  // Filtrage des résultats affichés
  const displayedMatches = useMemo(() => {
    return screeningMatches.filter(m => {
      if (m.score < filterThreshold) return false;
      if (filterStatus !== "ALL" && m.status !== filterStatus) return false;
      if (searchMatchQuery.trim()) {
        const q = searchMatchQuery.toLowerCase();
        const clientMatch = m.client.name.toLowerCase().includes(q) || m.client.identifiant.toLowerCase().includes(q) || m.client.agence.toLowerCase().includes(q);
        const sanctionMatch =
          m.sanction.fullName.toLowerCase().includes(q) ||
          (m.sanction.nationalite || "").toLowerCase().includes(q) ||
          (m.sanction.divers || "").toLowerCase().includes(q) ||
          (m.sanction.id || "").toLowerCase().includes(q);
        return clientMatch || sanctionMatch;
      }
      return true;
    });
  }, [screeningMatches, filterThreshold, filterStatus, searchMatchQuery]);

  const totalMatchPages = Math.max(1, Math.ceil(displayedMatches.length / MATCHES_PER_PAGE));
  const paginatedMatches = useMemo(() => {
    const safePage = Math.min(matchCurrentPage, totalMatchPages);
    const start = (safePage - 1) * MATCHES_PER_PAGE;
    return displayedMatches.slice(start, start + MATCHES_PER_PAGE);
  }, [displayedMatches, matchCurrentPage, totalMatchPages]);

  // Filtrage pour la recherche unitaire
  const unitSearchResults = useMemo(() => {
    if (!unitSearchQuery.trim()) return cnlctEntries.slice(0, 50);
    const q = normalizeScreeningName(unitSearchQuery);
    return cnlctEntries.filter(entry => {
      const normFullName = normalizeScreeningName(entry.fullName);
      const normDesc = normalizeScreeningName(`${entry.dateLieuNaissance || ""} ${entry.adresse || ""} ${entry.nationalite || ""}`);
      return normFullName.includes(q) || normDesc.includes(q) || entry.id.includes(q);
    });
  }, [cnlctEntries, unitSearchQuery]);

  // Filtrage et pagination pour la liste des clients du portefeuille
  const searchedPortfolioClients = useMemo(() => {
    if (!clientSearchQuery.trim()) return activePortfolioClients;
    const q = clientSearchQuery.toLowerCase();
    return activePortfolioClients.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.identifiant.toLowerCase().includes(q) ||
      c.agence.toLowerCase().includes(q)
    );
  }, [activePortfolioClients, clientSearchQuery]);

  const totalClientPages = Math.max(1, Math.ceil(searchedPortfolioClients.length / CLIENTS_PER_PAGE));
  const paginatedClients = useMemo(() => {
    const start = (clientCurrentPage - 1) * CLIENTS_PER_PAGE;
    return searchedPortfolioClients.slice(start, start + CLIENTS_PER_PAGE);
  }, [searchedPortfolioClients, clientCurrentPage]);

  return (
    <div className="space-y-6">
      {/* ── BANNIÈRE D'INFORMATION & SOURCES OFFICIELLES CNLCT ── */}
      <Card className="border-none shadow-xl bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl overflow-hidden relative">
        <div className="absolute right-0 top-0 w-96 h-96 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <CardContent className="p-6 md:p-8 space-y-6 relative z-10">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Badge className="bg-indigo-500/20 text-indigo-300 border-indigo-400/30 text-[10px] font-black uppercase px-2.5 py-0.5">
                  Commission Nationale de Lutte Contre le Terrorisme
                </Badge>
                <Badge variant="outline" className="text-[10px] font-bold border-emerald-400/40 text-emerald-300 bg-emerald-500/10">
                  Édition Officielle : {publishedDate}
                </Badge>
              </div>
              <h2 className="text-2xl md:text-3xl font-black font-headline tracking-tight">
                Cross-Filtrage CNLCT ↔ Portefeuille Clients MAE
              </h2>
              <p className="text-xs md:text-sm text-slate-300 max-w-3xl leading-relaxed">
                Dispositif de contrôle de conformité LCB-FT : rapprochement continu du portefeuille des souscripteurs et adhérents MAE (Non-Vie & Vie) avec le registre national officiel des personnes et entités associées à des infractions terroristes (CNLCT Tunisie & ONU).
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                onClick={handleSyncLiveCnlct}
                disabled={isLoadingLive}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-2xl h-11 px-4 gap-2 shadow-lg shadow-indigo-500/20"
              >
                <RefreshCw className={cn("h-4 w-4", isLoadingLive && "animate-spin")} />
                {isLoadingLive ? "Synchronisation..." : "Synchroniser cnlct.tn"}
              </Button>

              <label className="cursor-pointer inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white text-xs font-bold rounded-2xl h-11 px-4 border border-white/20 transition-colors">
                <Upload className="h-4 w-4" />
                <span>Importer .xlsx</span>
                <input
                  type="file"
                  accept=".xlsx, .xls"
                  className="hidden"
                  onChange={handleFileUpload}
                />
              </label>
            </div>
          </div>

          {/* Sources de mise à jour officielles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-white/10 text-xs">
            <a
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors"
            >
              <div>
                <p className="font-bold text-white flex items-center gap-1.5">
                  🇫🇷 Liste Officielle FR
                  <ExternalLink className="h-3 w-3 text-indigo-400" />
                </p>
                <p className="text-[10px] text-slate-400">cnlct.tn/fr/?page_id=1684 (Excel + MAJ)</p>
              </div>
              <Badge className="bg-indigo-500/30 text-indigo-200 border-none text-[9px]">Source Live</Badge>
            </a>

            <a
              href={arabicUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors"
            >
              <div>
                <p className="font-bold text-white flex items-center gap-1.5">
                  🇹🇳 القائمة الوطنية AR
                  <ExternalLink className="h-3 w-3 text-emerald-400" />
                </p>
                <p className="text-[10px] text-slate-400">cnlct.tn/?page_id=2559 (تحيين رسمي)</p>
              </div>
              <Badge className="bg-emerald-500/30 text-emerald-200 border-none text-[9px]">AR</Badge>
            </a>

            <a
              href={unXmlUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between p-3 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 transition-colors"
            >
              <div>
                <p className="font-bold text-white flex items-center gap-1.5">
                  🇺🇳 Sanctions Consolidées ONU
                  <ExternalLink className="h-3 w-3 text-blue-400" />
                </p>
                <p className="text-[10px] text-slate-400">scsanctions.un.org (XML 1267/1989)</p>
              </div>
              <Badge className="bg-blue-500/30 text-blue-200 border-none text-[9px]">Consolidée</Badge>
            </a>
          </div>
        </CardContent>
      </Card>

      {/* ── CARTES KPI STATISTIQUES ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="shadow-sm border-slate-200/60 dark:border-slate-800 rounded-2xl">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 rounded-xl">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Base CNLCT Active</p>
              <p className="text-xl font-black text-slate-900 dark:text-white">
                {cnlctEntries.length.toLocaleString("fr-FR")}
              </p>
              <p className="text-[10px] text-indigo-600 font-bold">Individus & Entités</p>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-slate-200/60 dark:border-slate-800 rounded-2xl">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 bg-blue-50 dark:bg-blue-950/40 text-blue-600 rounded-xl">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">
                  {selectedScope === "LATEST_REGTOOLS" ? "Dernier RegTools Actif" : "Portefeuille Analysé"}
                </p>
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button type="button" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200">
                        <HelpCircle className="h-3 w-3" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs text-xs p-3 space-y-1">
                      <p className="font-bold text-slate-900 dark:text-white">Origine des {activePortfolioClients.length.toLocaleString("fr-FR")} clients :</p>
                      <p className="text-slate-600 dark:text-slate-300">
                        {selectedScope === "LATEST_REGTOOLS"
                          ? latestRegtoolsInfo
                            ? `Base globale RegTools la plus récente : "${latestRegtoolsInfo.fileName}" (${latestRegtoolsInfo.dateLabel}).`
                            : "Aucun export global RegTools indexé pour le moment. Chargez le dernier fichier RegTools ci-dessous."
                          : selectedScope === "CUSTOM"
                            ? `Fichier client brut importé (${customClients.length.toLocaleString("fr-FR")} lignes).`
                            : `Fiches en écart des rapprochements historiques enregistrés (${portfolioClients.length.toLocaleString("fr-FR")} dossiers).`}
                      </p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
              <p className="text-xl font-black text-slate-900 dark:text-white">
                {isLoadingLatestSnapshot && selectedScope === "LATEST_REGTOOLS" && activePortfolioClients.length === 0
                  ? "..."
                  : activePortfolioClients.length.toLocaleString("fr-FR")}
              </p>
              <p
                className="text-[10px] text-blue-600 font-bold truncate max-w-[180px]"
                title={
                  selectedScope === "LATEST_REGTOOLS" && latestRegtoolsInfo
                    ? `${latestRegtoolsInfo.fileName} (${latestRegtoolsInfo.dateLabel})`
                    : undefined
                }
              >
                {selectedScope === "LATEST_REGTOOLS"
                  ? latestRegtoolsInfo
                    ? `${latestRegtoolsInfo.fileName}`
                    : "Dernier RegTools à indexer"
                  : selectedScope === "CUSTOM"
                    ? "Fichier externe importé"
                    : "Écarts historiques (secours)"}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-slate-200/60 dark:border-slate-800 rounded-2xl">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 text-amber-600 rounded-xl">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Alertes Rapprochement</p>
              <p className="text-xl font-black text-amber-600">
                {screeningMatches.filter(m => m.status === "PENDING").length}
              </p>
              <p className="text-[10px] text-slate-500 font-bold">À investiguer</p>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-sm border-slate-200/60 dark:border-slate-800 rounded-2xl">
          <CardContent className="p-4 flex items-center gap-3">
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 rounded-xl">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">Dossiers Qualifiés</p>
              <p className="text-xl font-black text-emerald-600">
                {screeningMatches.filter(m => m.status !== "PENDING").length}
              </p>
              <p className="text-[10px] text-emerald-600 font-bold">Faux positifs / Confirmés</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── BARRE DE SÉLECTION DU PÉRIMÈTRE (TOUJOURS LE DERNIER REGTOOLS PAR DÉFAUT) ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200/70 dark:border-slate-800 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-indigo-500" />
            Source du Cross-Filtrage :
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedScope("ECARTS_ONLY")}
              className={cn(
                "px-3 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5",
                selectedScope === "ECARTS_ONLY"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              )}
              title="Clients NS/VIE en écart absents de RegTools (non encore filtrés par RegTools)"
            >
              <span>⚠️ Écarts hors RegTools ({portfolioClients.length.toLocaleString("fr-FR")})</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedScope("LATEST_AND_ECARTS")}
              className={cn(
                "px-3 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5",
                selectedScope === "LATEST_AND_ECARTS"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              )}
              title="Dernier fichier RegTools + tous les clients en écarts"
            >
              <span>🌐 RegTools + Écarts ({latestAndEcartsClients.length.toLocaleString("fr-FR")})</span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedScope("LATEST_REGTOOLS")}
              className={cn(
                "px-3 py-1.5 text-xs font-bold rounded-xl transition-all flex items-center gap-1.5",
                selectedScope === "LATEST_REGTOOLS"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              )}
              title={latestRegtoolsInfo ? `${latestRegtoolsInfo.fileName} (${latestRegtoolsInfo.dateLabel})` : "Dernier fichier RegTools global"}
            >
              <span>🎯 Dernier RegTools seul ({latestRegtoolsClients.length.toLocaleString("fr-FR")})</span>
            </button>

            {customClients.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedScope("CUSTOM")}
                className={cn(
                  "px-3 py-1.5 text-xs font-bold rounded-xl transition-all",
                  selectedScope === "CUSTOM"
                    ? "bg-emerald-600 text-white shadow-xs"
                    : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                )}
              >
                📁 Fichier Externe ({customClients.length.toLocaleString("fr-FR")})
              </button>
            )}
          </div>
          <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800" title="Par défaut, les homonymes dont le CIN contredit les chiffres CNLCT sont exclus.">
            <input
              type="checkbox"
              checked={includeCinMismatch}
              onChange={(e) => setIncludeCinMismatch(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Inclure homonymes si CIN différent</span>
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer inline-flex items-center gap-1.5 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-200 text-xs font-bold rounded-xl h-8 px-3 transition-colors shadow-2xs">
            <RefreshCw className={cn("h-3.5 w-3.5 text-indigo-600", isIndexingRegtools && "animate-spin")} />
            <span>{isIndexingRegtools ? "Indexation..." : "Indexer / MàJ Dernier RegTools (.xlsx/.csv)"}</span>
            <input
              type="file"
              accept=".xlsx, .xls, .csv"
              className="hidden"
              onChange={handleUploadLatestRegtoolsFile}
            />
          </label>
          <label className="cursor-pointer inline-flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl h-8 px-3 transition-colors shadow-2xs">
            <Upload className="h-3.5 w-3.5 text-slate-500" />
            <span>Fichier ponctuel</span>
            <input
              type="file"
              accept=".xlsx, .xls, .csv"
              className="hidden"
              onChange={handleCustomClientsUpload}
            />
          </label>
        </div>
      </div>

      {/* ── TABS DE NAVIGATION ── */}
      <Tabs value={activeTab} onValueChange={(v: any) => setActiveTab(v)} className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-2">
          <TabsList className="bg-slate-100 dark:bg-slate-800/80 p-1 rounded-2xl">
            <TabsTrigger value="cross" className="rounded-xl text-xs font-bold gap-1.5">
              <ShieldAlert className="h-3.5 w-3.5" />
              Filtrage Portefeuille ({displayedMatches.length})
            </TabsTrigger>
            <TabsTrigger value="clients" className="rounded-xl text-xs font-bold gap-1.5">
              <Users className="h-3.5 w-3.5" />
              Clients Analysés ({activePortfolioClients.length.toLocaleString("fr-FR")})
            </TabsTrigger>
            <TabsTrigger value="unit" className="rounded-xl text-xs font-bold gap-1.5">
              <Search className="h-3.5 w-3.5" />
              Recherche Unitaire ({cnlctEntries.length})
            </TabsTrigger>
            <TabsTrigger value="sources" className="rounded-xl text-xs font-bold gap-1.5">
              <Info className="h-3.5 w-3.5" />
              Méthodologie & Sources Live
            </TabsTrigger>
          </TabsList>

          {activeTab === "cross" && (
            <div className="flex items-center gap-2">
              {isScreening ? (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => { cancelScreeningRef.current = true; }}
                  className="rounded-xl text-xs font-bold h-9 gap-1.5"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Annuler ({screeningProgress?.pct ?? 0}%)
                </Button>
              ) : (
                <Button
                  onClick={runAutoScreening}
                  disabled={cnlctEntries.length === 0}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl h-9 gap-1.5 shadow-md shadow-emerald-500/20"
                >
                  <Zap className="h-3.5 w-3.5" />
                  Lancer le Cross-Filtrage (1-Clic)
                </Button>
              )}

              {screeningMatches.length > 0 && !isScreening && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleExportAuditExcel}
                  className="rounded-xl text-xs font-bold h-9 gap-1.5 border-slate-200 dark:border-slate-700"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exporter PV Excel
                </Button>
              )}
            </div>
          )}
        </div>

        {/* ── TAB 1 : CROSS-FILTRAGE PORTEFEUILLE ── */}
        <TabsContent value="cross" className="space-y-4 m-0">
          {isScreening && screeningProgress && (
            <Card className="border-indigo-200 dark:border-indigo-900 bg-indigo-50/60 dark:bg-indigo-950/30 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-indigo-800 dark:text-indigo-200">
                <span className="flex items-center gap-2">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-indigo-600" />
                  Rapprochement en cours sans blocage navigateur...
                </span>
                <span className="font-mono">
                  {screeningProgress.pct}% ({screeningProgress.processed.toLocaleString("fr-FR")} / {screeningProgress.total.toLocaleString("fr-FR")} clients)
                </span>
              </div>
              <div className="w-full h-2.5 bg-white dark:bg-slate-900 rounded-full overflow-hidden border border-indigo-100 dark:border-indigo-900">
                <div
                  className="h-full bg-indigo-600 transition-all duration-150 rounded-full"
                  style={{ width: `${screeningProgress.pct}%` }}
                />
              </div>
            </Card>
          )}

          {screeningMatches.length === 0 && !isScreening ? (
            <Card className="border-dashed border-2 border-slate-200 dark:border-slate-800 rounded-3xl p-12 text-center space-y-4">
              <div className="h-16 w-16 mx-auto rounded-3xl bg-indigo-50 dark:bg-indigo-950/40 flex items-center justify-center text-indigo-600">
                <ShieldAlert className="h-8 w-8" />
              </div>
              <div className="space-y-1.5 max-w-lg mx-auto">
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  Prêt pour le rapprochement CNLCT ↔ Portefeuille MAE
                </h3>
                <p className="text-xs text-slate-500">
                  {cnlctEntries.length > 0
                    ? `La liste officielle CNLCT (${cnlctEntries.length.toLocaleString("fr-FR")} entités) est prête. Cliquez sur le bouton pour comparer les ${activePortfolioClients.length.toLocaleString("fr-FR")} clients${latestRegtoolsInfo && selectedScope === "LATEST_REGTOOLS" ? ` du dernier fichier RegTools (${latestRegtoolsInfo.fileName})` : " du périmètre actif"}.`
                    : "Pour commencer, cliquez sur 'Synchroniser cnlct.tn' ou importez le fichier .xlsx officiel."}
                </p>
              </div>
              <div className="pt-2">
                {cnlctEntries.length === 0 ? (
                  <Button onClick={handleSyncLiveCnlct} disabled={isLoadingLive} className="rounded-2xl font-bold text-xs bg-indigo-600 hover:bg-indigo-700 text-white px-6">
                    <RefreshCw className={cn("h-4 w-4 mr-2", isLoadingLive && "animate-spin")} />
                    Synchroniser la liste officielle CNLCT
                  </Button>
                ) : (
                  <Button onClick={runAutoScreening} disabled={isScreening} className="rounded-2xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white px-6">
                    <Zap className="h-4 w-4 mr-2" />
                    Lancer le Cross-Filtrage Automatique
                  </Button>
                )}
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {/* Filtres de la liste des correspondances */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-64">
                    <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <Input
                      placeholder="Filtrer client, identifiant ou agence..."
                      value={searchMatchQuery}
                      onChange={(e) => setSearchMatchQuery(e.target.value)}
                      className="pl-9 h-9 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border-none font-medium"
                    />
                  </div>

                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      onClick={() => setFilterStatus("ALL")}
                      className={cn(
                        "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all",
                        filterStatus === "ALL" ? "bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-2xs" : "text-slate-500"
                      )}
                    >
                      Tous ({screeningMatches.length})
                    </button>
                    <button
                      onClick={() => setFilterStatus("PENDING")}
                      className={cn(
                        "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all",
                        filterStatus === "PENDING" ? "bg-white dark:bg-slate-950 text-amber-600 shadow-2xs" : "text-slate-500"
                      )}
                    >
                      À Vérifier ({screeningMatches.filter(m => m.status === "PENDING").length})
                    </button>
                    <button
                      onClick={() => setFilterStatus("CONFIRMED")}
                      className={cn(
                        "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all",
                        filterStatus === "CONFIRMED" ? "bg-white dark:bg-slate-950 text-rose-600 shadow-2xs" : "text-slate-500"
                      )}
                    >
                      Confirmés ({screeningMatches.filter(m => m.status === "CONFIRMED").length})
                    </button>
                    <button
                      onClick={() => setFilterStatus("DISMISSED")}
                      className={cn(
                        "px-2.5 py-1 text-[11px] font-bold rounded-lg transition-all",
                        filterStatus === "DISMISSED" ? "bg-white dark:bg-slate-950 text-emerald-600 shadow-2xs" : "text-slate-500"
                      )}
                    >
                      Faux Positifs ({screeningMatches.filter(m => m.status === "DISMISSED").length})
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold text-slate-400">Seuil (Nom + Prénom + CIN) :</span>
                  <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    {[90, 95, 98, 100].map(t => (
                      <button
                        key={t}
                        onClick={() => setFilterThreshold(t)}
                        className={cn(
                          "px-2 py-0.5 text-[10px] font-black rounded-lg transition-all",
                          filterThreshold === t ? "bg-indigo-600 text-white" : "text-slate-500 hover:text-slate-900 dark:hover:text-white"
                        )}
                      >
                        {t === 98 ? "98–100%" : `${t}%`}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Table des correspondances */}
              <div className="space-y-3">
                {paginatedMatches.map((m, idx) => (
                  <Card
                    key={`${m.client.identifiant}_${m.sanction.id}_${idx}`}
                    className={cn(
                      "shadow-sm border transition-all rounded-2xl overflow-hidden",
                      m.status === "CONFIRMED"
                        ? "border-rose-400 bg-rose-50/20 dark:bg-rose-950/20"
                        : m.status === "DISMISSED"
                          ? "border-slate-200 dark:border-slate-800 opacity-60"
                          : m.score >= 90
                            ? "border-amber-400 bg-amber-50/20 dark:bg-amber-950/20"
                            : "border-slate-200 dark:border-slate-800"
                    )}
                  >
                    <CardContent className="p-4 md:p-5 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      {/* Côté Gauche : Client MAE */}
                      <div className="space-y-1.5 lg:w-[28%]">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Client MAE</span>
                          <Badge variant="outline" className="text-[9px] font-bold">
                            Portefeuille {m.client.portfolio}
                          </Badge>
                        </div>
                        <h4 className="text-sm font-black text-slate-900 dark:text-white">
                          {m.client.name}
                        </h4>
                        <p className="text-xs text-slate-500 font-mono">
                          ID: <span className="font-bold text-slate-700 dark:text-slate-300">{m.client.identifiant}</span> • {m.client.agence}
                        </p>
                      </div>

                      {/* Centre : Score & Critère exact */}
                      <div className="flex flex-col items-start lg:items-center justify-center space-y-1.5 lg:w-[20%]">
                        <Badge
                          className={cn(
                            "text-[10px] font-black px-2.5 py-0.5 border-none",
                            m.score >= 95
                              ? "bg-rose-600 text-white"
                              : m.score >= 88
                                ? "bg-amber-500 text-white"
                                : "bg-indigo-500 text-white"
                          )}
                        >
                          Concordance : {m.score}%
                        </Badge>
                        <span className="text-[10px] font-bold text-slate-500 text-left lg:text-center">
                          {m.matchType === "EXACT"
                            ? `🎯 ${m.matchedVariant || "Nom identique"}`
                            : `🔍 ${m.matchedVariant || "Similitude phonétique"}`}
                        </span>
                      </div>

                      {/* Côté Droit : Fiche Complète Entité Sanctionnée CNLCT */}
                      <div className="space-y-1.5 lg:w-[37%] bg-rose-50/40 dark:bg-rose-950/20 p-3 rounded-xl border border-rose-100 dark:border-rose-900/40">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[10px] font-black uppercase tracking-wider text-rose-600">
                            Registre CNLCT • {m.sanction.id}
                          </span>
                          {m.sanction.nationalite && (
                            <Badge variant="secondary" className="text-[9px] font-bold">
                              {m.sanction.nationalite}
                            </Badge>
                          )}
                        </div>
                        <h4 className="text-sm font-black text-rose-700 dark:text-rose-400">
                          {m.sanction.fullName}
                        </h4>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5">
                          {m.sanction.dateLieuNaissance && (
                            <p><strong>Naissance :</strong> {m.sanction.dateLieuNaissance}</p>
                          )}
                          {m.sanction.adresse && (
                            <p><strong>Adresse :</strong> {m.sanction.adresse}</p>
                          )}
                          {m.sanction.decisionInscription && (
                            <p><strong>Décision :</strong> {m.sanction.decisionInscription}{m.sanction.derniereModification ? ` • MàJ: ${m.sanction.derniereModification}` : ""}</p>
                          )}
                          {m.sanction.divers && (
                            <p className="text-slate-700 dark:text-slate-200 whitespace-pre-line">
                              <strong>Identifiants / Divers :</strong> {m.sanction.divers}
                            </p>
                          )}
                          {m.sanction.justification && (
                            <p className="text-slate-500 italic line-clamp-2" title={m.sanction.justification}>
                              <strong>Motif :</strong> {m.sanction.justification}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center gap-2 lg:w-[15%] justify-end border-t lg:border-t-0 pt-3 lg:pt-0">
                        {m.status === "PENDING" && (
                          <div className="flex lg:flex-col gap-2">
                            <Button
                              size="sm"
                              onClick={() => handleEscalateToAlert(m)}
                              className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold gap-1.5 shadow-sm"
                            >
                              <Zap className="h-3 w-3" />
                              Créer Alerte
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDismissMatch(m)}
                              className="h-8 px-2.5 rounded-xl text-xs font-bold text-slate-600 border-slate-200 dark:border-slate-700"
                              title="Marquer comme Faux Positif après vérification"
                            >
                              Faux Positif
                            </Button>
                          </div>
                        )}

                        {m.status === "CONFIRMED" && (
                          <Badge className="bg-rose-500/20 text-rose-700 dark:text-rose-300 border-rose-300 text-[10px] font-black">
                            🚨 Alerte Transférée
                          </Badge>
                        )}

                        {m.status === "DISMISSED" && (
                          <Badge variant="outline" className="text-slate-400 border-slate-300 text-[10px] font-bold">
                            Faux Positif Validé
                          </Badge>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}

                {displayedMatches.length === 0 && !isScreening && (
                  <div className="p-8 text-center text-xs text-slate-400 font-bold bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800">
                    Aucune correspondance ne répond aux critères de filtrage sélectionnés ({filterThreshold}% seuil).
                  </div>
                )}

                {totalMatchPages > 1 && (
                  <div className="flex items-center justify-between p-3 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
                    <span className="text-slate-400 font-bold">
                      Page {Math.min(matchCurrentPage, totalMatchPages)} sur {totalMatchPages} ({displayedMatches.length.toLocaleString("fr-FR")} correspondances)
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={matchCurrentPage <= 1}
                        onClick={() => setMatchCurrentPage((p) => Math.max(1, p - 1))}
                        className="h-8 rounded-xl text-xs gap-1"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" /> Précédent
                      </Button>
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={matchCurrentPage >= totalMatchPages}
                        onClick={() => setMatchCurrentPage((p) => Math.min(totalMatchPages, p + 1))}
                        className="h-8 rounded-xl text-xs gap-1"
                      >
                        Suivant <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </TabsContent>

        {/* ── TAB 2 : RECHERCHE UNITAIRE RAPIDE ── */}
        <TabsContent value="unit" className="space-y-4 m-0">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 flex items-center gap-3">
            <Search className="h-4 w-4 text-slate-400" />
            <Input
              placeholder="Rechercher un nom, prénom, ville, CIN ou date dans le registre CNLCT..."
              value={unitSearchQuery}
              onChange={(e) => setUnitSearchQuery(e.target.value)}
              className="border-none bg-slate-50 dark:bg-slate-950 rounded-xl h-10 text-xs font-medium"
            />
          </div>

          <div className="space-y-2">
            {unitSearchResults.slice(0, 40).map((entry) => (
              <Card key={entry.id} className="border-slate-200/60 dark:border-slate-800 shadow-2xs rounded-2xl">
                <CardContent className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] font-black text-slate-400">{entry.id}</span>
                      <Badge variant="outline" className="text-[9px] font-bold text-rose-600 border-rose-200">
                        {entry.nationalite || "Nationalité non spécifiée"}
                      </Badge>
                    </div>
                    <p className="text-sm font-black text-slate-900 dark:text-white">
                      {entry.fullName}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      {entry.dateLieuNaissance ? `Né(e) : ${entry.dateLieuNaissance}` : ""} {entry.adresse ? `• Adresse : ${entry.adresse}` : ""}
                    </p>
                  </div>

                  <div className="md:w-1/3 text-right space-y-1">
                    <p className="text-[11px] text-slate-500 italic line-clamp-2">
                      {entry.justification || entry.decisionInscription || "Inscription au registre des sanctions"}
                    </p>
                    {entry.derniereModification && (
                      <p className="text-[10px] font-bold text-slate-400">
                        Dernière mise à jour : {entry.derniereModification}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}

            {unitSearchResults.length === 0 && (
              <div className="p-8 text-center text-xs text-slate-400 italic">
                Aucune entrée trouvée dans la base CNLCT pour "{unitSearchQuery}".
              </div>
            )}
          </div>
        </TabsContent>

        {/* ── TAB 3 : SOURCES & MÉTHODOLOGIE ── */}
        <TabsContent value="sources" className="space-y-4 m-0">
          <Card className="rounded-3xl border-slate-200 dark:border-slate-800 p-6 space-y-4 bg-white dark:bg-slate-900">
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              Où obtenir les dernières mises à jour officielles de la CNLCT ?
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              La <strong>Commission Nationale de Lutte Contre le Terrorisme (CNLCT)</strong> publie et met à jour en accès libre et gratuit la liste nationale des personnes, organisations et entités associées à des infractions terroristes directement sur son portail institutionnel officiel en République Tunisienne :
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  1. Portail Officiel Français (Fichier Excel .xlsx direct)
                </p>
                <p className="text-slate-500 text-[11px]">
                  Accessible à l'URL : <code className="text-indigo-600 font-mono">https://www.cnlct.tn/fr/?page_id=1684</code>.
                  Ce répertoire contient en permanence :
                </p>
                <ul className="list-disc pl-5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <li><strong>Liste intégrale au format Excel</strong> (ex: <code className="text-indigo-600 font-mono">05__11_2026fr-1.xlsx</code>).</li>
                  <li><strong>Fichier des dernières modifications</strong> (ex: <code className="text-indigo-600 font-mono">MAJ_05_11_2026-1.xlsx</code>).</li>
                </ul>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  2. Portail Officiel Arabe (القائمة الوطنية)
                </p>
                <p className="text-slate-500 text-[11px]">
                  Accessible à l'URL : <code className="text-emerald-600 font-mono">https://www.cnlct.tn/?page_id=2559</code>.
                  Publie les arrêtés d'inscription et les décrets d'actualisation en langue arabe :
                </p>
                <ul className="list-disc pl-5 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <li>Fichier complet en arabe : <code className="text-emerald-600 font-mono">05__11_2026_ar-1.xlsx</code></li>
                  <li>Fichier des ajouts / radiations : <code className="text-emerald-600 font-mono">تحيين05_11_2026.xlsx</code></li>
                </ul>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  3. Résolutions du Conseil de Sécurité de l'ONU
                </p>
                <p className="text-slate-500 text-[11px]">
                  La CNLCT intègre également les sanctions internationales via la page <code className="text-blue-600 font-mono">https://www.cnlct.tn/fr/?page_id=1683</code> qui pointe vers la liste consolidée officielle de l'ONU en XML :
                  <code className="text-blue-600 font-mono block mt-1">https://scsanctions.un.org/resources/xml/fr/consolidated.xml</code>
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                <p className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  4. Intégration dans l'Application Compliance MAE
                </p>
                <p className="text-slate-500 text-[11px]">
                  Notre moteur effectue un scraping automatisé à chaque clic sur <strong>Synchroniser cnlct.tn</strong> et intègre le fichier directement dans la mémoire de travail sans nécessiter de saisie manuelle. En cas de réseau restreint, le bouton <strong>Importer .xlsx</strong> permet de charger directement le fichier téléchargé depuis votre poste de travail.
                </p>
              </div>
            </div>
          </Card>
        </TabsContent>

        {/* ── TAB 4 : EXPLORATEUR DE CLIENTS DU PORTEFEUILLE ── */}
        <TabsContent value="clients" className="space-y-4 m-0">
          <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-2 p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
              <Info className="h-4 w-4 shrink-0 text-blue-600" />
              <p>
                <strong>Origine des {activePortfolioClients.length.toLocaleString("fr-FR")} dossiers :</strong>{" "}
                {selectedScope === "LATEST_REGTOOLS"
                  ? latestRegtoolsInfo
                    ? `Base globale issue du dernier fichier RegTools indexé ("${latestRegtoolsInfo.fileName}" • ${latestRegtoolsInfo.dateLabel}).`
                    : "Aucun fichier RegTools récent n'a encore été indexé : cliquez sur « Indexer / MàJ Dernier RegTools » ci-dessus pour l'enregistrer durablement."
                  : selectedScope === "CUSTOM"
                    ? "Clients extraits du fichier externe importé ponctuellement."
                    : "Souscripteurs et assurés présentant un écart (fiches manquantes KYC ou homonymies) dans l'historique des rapprochements enregistrés."}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <Input
                  placeholder="Rechercher par nom de client, identifiant / CIN, ou agence..."
                  value={clientSearchQuery}
                  onChange={(e) => {
                    setClientSearchQuery(e.target.value);
                    setClientCurrentPage(1);
                  }}
                  className="pl-9 bg-slate-50 dark:bg-slate-950 border-none rounded-xl h-10 text-xs font-medium"
                />
              </div>
              <div className="text-xs text-slate-400 font-bold">
                {searchedPortfolioClients.length.toLocaleString("fr-FR")} résultat{searchedPortfolioClients.length > 1 ? "s" : ""}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] font-black uppercase text-slate-400 border-b border-slate-100 dark:border-slate-800">
                  <tr>
                    <th className="p-3">#</th>
                    <th className="p-3">Nom & Prénom du Client</th>
                    <th className="p-3">Identifiant / CIN</th>
                    <th className="p-3">Agence</th>
                    <th className="p-3">Portefeuille</th>
                    <th className="p-3">Rapport Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {paginatedClients.map((client, idx) => (
                    <tr key={`${client.identifiant}_${client.normName}_${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="p-3 text-[10px] text-slate-400 font-mono">
                        {(clientCurrentPage - 1) * CLIENTS_PER_PAGE + idx + 1}
                      </td>
                      <td className="p-3 font-bold text-slate-900 dark:text-white">
                        {client.name}
                      </td>
                      <td className="p-3 font-mono text-slate-600 dark:text-slate-300">
                        {client.identifiant}
                      </td>
                      <td className="p-3 text-slate-500">
                        {client.agence}
                      </td>
                      <td className="p-3">
                        <Badge variant="outline" className="text-[9px] font-bold">
                          {client.portfolio}
                        </Badge>
                      </td>
                      <td className="p-3 text-[11px] text-slate-400 font-mono">
                        {client.monthKey}
                      </td>
                    </tr>
                  ))}
                  {paginatedClients.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-400 italic">
                        Aucun client ne correspond à votre recherche "{clientSearchQuery}".
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Pagination */}
            {totalClientPages > 1 && (
              <div className="flex items-center justify-between p-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-400 font-bold">
                  Page {clientCurrentPage} sur {totalClientPages} ({searchedPortfolioClients.length.toLocaleString("fr-FR")} clients)
                </span>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={clientCurrentPage <= 1}
                    onClick={() => setClientCurrentPage(p => Math.max(1, p - 1))}
                    className="h-8 rounded-xl text-xs gap-1"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Précédent
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={clientCurrentPage >= totalClientPages}
                    onClick={() => setClientCurrentPage(p => Math.min(totalClientPages, p + 1))}
                    className="h-8 rounded-xl text-xs gap-1"
                  >
                    Suivant <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
};
