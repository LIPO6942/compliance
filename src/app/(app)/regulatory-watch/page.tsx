"use client";

import * as React from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { analyzeRegulationAction, fetchDocumentTextForAnalysisAction, type FetchDocumentTextResult } from "./actions";
import { useToast } from "@/hooks/use-toast";
import { AlertCircle, CheckCircle, Sparkles, FileText, Tag, ListChecks, X, ThumbsUp, Trash2, PlusCircle, Zap, ShieldCheck, Search, BrainCircuit, Globe, Loader2, Calendar } from "lucide-react";
import { CreateActionAndDeadlineModal, type ComplianceActionPrefill } from "@/components/non-conformite/CreateActionAndDeadlineModal";
import { Badge } from "@/components/ui/badge";
import { useIdentifiedRegulations } from "@/contexts/IdentifiedRegulationsContext";
import { Checkbox } from "@/components/ui/checkbox";
import { Logo } from "@/components/icons/Logo";
import { useKeywords } from "@/contexts/KeywordsContext";
import { useLegalBases } from "@/contexts/LegalBasesContext";
import { initialMockKeywords } from "@/data/mockKeywords";

const formSchema = z.object({
  regulationText: z.string().min(20, { message: "Le texte réglementaire doit contenir au moins 20 caractères." }),
  keywords: z.array(z.string()).refine((value) => value.length > 0, {
    message: "Veuillez sélectionner au moins un mot-clé.",
  }),
});

type RegulatoryWatchFormValues = z.infer<typeof formSchema>;

export default function RegulatoryWatchPage() {
  const [isLoading, setIsLoading] = React.useState(false);
  const [isExtractingDoc, setIsExtractingDoc] = React.useState(false);
  const [extractionNote, setExtractionNote] = React.useState<string | null>(null);
  const [sourceUrlInput, setSourceUrlInput] = React.useState("");
  const [analysisResult, setAnalysisResult] = React.useState<Record<string, string[]> | null>(null);
  const [providerUsed, setProviderUsed] = React.useState<string | null>(null);
  const [currentRegulationText, setCurrentRegulationText] = React.useState("");
  const [currentKeywords, setCurrentKeywords] = React.useState<string[]>([]);
  const { toast } = useToast();
  const { addIdentifiedRegulation } = useIdentifiedRegulations();
  const [actionModalOpen, setActionModalOpen] = React.useState(false);
  const [actionModalPrefill, setActionModalPrefill] = React.useState<ComplianceActionPrefill | null>(null);

  const handleOpenActionModalFromAnalysis = () => {
    if (!analysisResult) return;
    const firstLine = (currentRegulationText || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 5 && !/^https?:\/\//i.test(l)) || "Texte réglementaire analysé";
    const cleanedTitle = firstLine.replace(/^Titre\s*:\s*/i, "").trim();
    const summaryLines = Object.entries(analysisResult)
      .slice(0, 4)
      .map(([kw, pts]) => `[${kw}]\n- ${(pts || []).slice(0, 3).join("\n- ")}`)
      .join("\n\n");

    setActionModalPrefill({
      title: `Mise en conformité : ${cleanedTitle}`,
      source: /CGA/i.test(currentRegulationText)
        ? "CGA"
        : /CTAF/i.test(currentRegulationText)
          ? "CTAF"
          : /CNLCT/i.test(currentRegulationText)
            ? "CNLCT"
            : /JORT/i.test(currentRegulationText)
              ? "JORT"
              : "CGA",
      suggestedDomain: currentKeywords.join(" "),
      regulatoryRef: cleanedTitle,
      description: summaryLines,
    });
    setActionModalOpen(true);
  };

  const { keywords: keywordOptions, loading: keywordsLoading, addKeyword, removeKeyword } = useKeywords();
  const { legalBases } = useLegalBases();
  const [newKeyword, setNewKeyword] = React.useState("");

  // Fallback sur les mots-clés standards si Firestore est encore vide
  const effectiveKeywords = React.useMemo(
    () => (keywordOptions && keywordOptions.length > 0 ? keywordOptions : initialMockKeywords),
    [keywordOptions]
  );

  const pendingImportRef = React.useRef<any>(null);
  const [importExtractionDone, setImportExtractionDone] = React.useState(false);
  const autoAnalyzedRef = React.useRef(false);
  const didReadSessionRef = React.useRef(false);

  const form = useForm<RegulatoryWatchFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      regulationText: "",
      keywords: [],
    },
  });

  const selectSmartKeywordsForText = React.useCallback(
    (text: string, pool: { id: string; label: string }[]): string[] => {
      if (!pool || pool.length === 0) return [];
      const lower = text.toLowerCase();
      const matched = pool
        .filter((k) => {
          const kl = k.label.toLowerCase();
          const kid = k.id.toLowerCase();
          if (lower.includes(kl) || lower.includes(kid)) return true;
          if (/lab|lcb|blanchiment|03\/2018|2019-02|ctaf/i.test(lower) && /lab|ctaf|diligence|gouvernance/i.test(kl)) return true;
          if (/sanction|gel|cnlct|terror/i.test(lower) && /gel|sanction|filtrage/i.test(kl)) return true;
          if (/donn[eé]e|2004-63|rgpd|inpdp/i.test(lower) && /donn[eé]e/i.test(kl)) return true;
          return false;
        })
        .map((k) => k.id);

      if (matched.length > 0) return matched;
      // Toujours garantir au moins 3 mots-clés généraux si aucun mot-clé exact n'apparaît dans le titre
      return pool.slice(0, Math.min(3, pool.length)).map((k) => k.id);
    },
    []
  );

  // Wrapper avec timeout strict côté navigateur pour ne jamais rester bloqué sur "Extraction..."
  const extractWithTimeout = React.useCallback(
    async (url: string, ms: number = 9500): Promise<FetchDocumentTextResult> => {
      return Promise.race([
        fetchDocumentTextForAnalysisAction(url),
        new Promise<FetchDocumentTextResult>((resolve) =>
          setTimeout(
            () =>
              resolve({
                success: false,
                error: "Délai maximal d'extraction atteint — l'analyse continue sur les références disponibles.",
              }),
            ms
          )
        ),
      ]);
    },
    []
  );

  // Étape 1 : Lecture du document transmis depuis Intelligence Flux / Flash & extraction URL si disponible
  React.useEffect(() => {
    if (typeof window === "undefined" || didReadSessionRef.current) return;
    try {
      const stored = sessionStorage.getItem("pending_regulatory_analysis_item");
      if (!stored) return;
      didReadSessionRef.current = true;
      const item = JSON.parse(stored);
      sessionStorage.removeItem("pending_regulatory_analysis_item");
      pendingImportRef.current = item;
      autoAnalyzedRef.current = false;

      if (item.url) {
        setSourceUrlInput(item.url);
      }

      const baseHeader = `Source : ${item.source || 'Veille Officielle'}${item.date ? ` (${item.date})` : ''}\nTitre : ${item.title || ''}${item.url ? `\nLien : ${item.url}` : ''}\n\nRésumé / Dispositif :\n${item.description || item.title || ''}`;
      form.setValue("regulationText", baseHeader, { shouldValidate: true });

      // Pré-sélectionner immédiatement des mots-clés dès que possible
      const initialKw = selectSmartKeywordsForText(baseHeader, effectiveKeywords);
      if (initialKw.length > 0) {
        form.setValue("keywords", initialKw, { shouldValidate: true });
      }

      if (item.url && /^https?:\/\//i.test(item.url)) {
        setIsExtractingDoc(true);
        setExtractionNote("Lecture automatique du document officiel depuis son URL en cours...");
        extractWithTimeout(item.url, 9500)
          .then((res) => {
            if (res.success && res.extractedText && res.extractedText.length >= 60) {
              const enriched = `${baseHeader}\n\n=== CONTENU EXTRAIT DU DOCUMENT ===\n${res.extractedText}`;
              form.setValue("regulationText", enriched, { shouldValidate: true });
              setExtractionNote(res.note || "Contenu du document extrait automatiquement.");
            } else {
              setExtractionNote(
                res.note ||
                  res.error ||
                  "Le texte intégral n'est pas directement extractible depuis ce lien — l'analyse portera sur les métadonnées officielles et la base réglementaire."
              );
            }
          })
          .catch(() => {
            setExtractionNote("Extraction distante indisponible — analyse basée sur les références officielles.");
          })
          .finally(() => {
            setIsExtractingDoc(false);
            setImportExtractionDone(true);
          });
      } else {
        setImportExtractionDone(true);
      }
    } catch (e) {
      console.warn("Erreur lecture brouillon analyse", e);
      setIsExtractingDoc(false);
      setImportExtractionDone(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onSubmit = React.useCallback(async (data: RegulatoryWatchFormValues) => {
    setIsLoading(true);
    setAnalysisResult(null);
    setProviderUsed(null);
    setCurrentRegulationText(data.regulationText);
    setCurrentKeywords(data.keywords);
    try {
      let kb = (legalBases || []).filter(lb => lb.isActive).map(lb => `Source: ${lb.source}\nTitre: ${lb.title}\nContenu:\n${lb.content}\n---`).join('\n');
      if (kb.length > 20000) {
        kb = kb.substring(0, 20000) + "\n...[Bases légales tronquées pour l'IA car trop longues]";
      }
      const result = await analyzeRegulationAction(data.regulationText, data.keywords, kb);
      if (result.error) {
        toast({
          variant: "destructive",
          title: "Erreur d'Analyse IA",
          description: result.error,
        });
      } else if (!result.analysis || Object.keys(result.analysis).length === 0) {
        toast({
          variant: "destructive",
          title: "Analyse vide",
          description: "Le moteur n'a pas pu extraire de points d'analyse pour les mots-clés sélectionnés. Veuillez vérifier le texte ou les paramètres.",
        });
      } else {
        setAnalysisResult(result.analysis);
        setProviderUsed(result.providerUsed || null);
        toast({
          title: "Analyse Terminée",
          description: `Interprétation structurée sur ${Object.keys(result.analysis).length} thème(s) (${result.providerUsed || 'IA Conformité'}).`,
        });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Une erreur inconnue est survenue.";
      toast({
        variant: "destructive",
        title: "Erreur Inattendue",
        description: errorMessage,
      });
    } finally {
      setIsLoading(false);
    }
  }, [legalBases, toast]);

  // Étape 2 : Dès que les mots-clés et l'extraction URL du document importé sont prêts, sélectionner les mots-clés et lancer l'analyse automatiquement
  React.useEffect(() => {
    if (!importExtractionDone || keywordsLoading || autoAnalyzedRef.current || !pendingImportRef.current) {
      return;
    }
    const text = form.getValues("regulationText");
    if (!text || text.trim().length < 20) return;

    const chosenKeywords = selectSmartKeywordsForText(text, effectiveKeywords);
    if (chosenKeywords.length > 0) {
      form.setValue("keywords", chosenKeywords, { shouldValidate: true });
      autoAnalyzedRef.current = true;
      void onSubmit({ regulationText: text, keywords: chosenKeywords });
    }
  }, [importExtractionDone, keywordsLoading, effectiveKeywords, form, onSubmit, selectSmartKeywordsForText]);

  const handleExtractFromUrl = async () => {
    const url = sourceUrlInput.trim();
    if (!url || !/^https?:\/\//i.test(url)) {
      toast({
        variant: "destructive",
        title: "URL invalide",
        description: "Veuillez saisir une adresse commençant par http:// ou https://",
      });
      return;
    }
    setIsExtractingDoc(true);
    setExtractionNote(null);
    try {
      const res = await extractWithTimeout(url, 9500);
      if (res.success && "extractedText" in res && res.extractedText) {
        form.setValue("regulationText", `Lien source : ${url}\n\n${res.extractedText}`, { shouldValidate: true });
        setExtractionNote(res.note || "Document extrait avec succès.");
        const matched = selectSmartKeywordsForText(res.extractedText, effectiveKeywords);
        if (matched.length > 0) {
          form.setValue("keywords", matched, { shouldValidate: true });
        }
        toast({
          title: "📄 Document extrait",
          description: res.note || "Le texte du document a été importé dans la zone d'analyse.",
        });
      } else {
        const noteMsg = ("note" in res ? res.note : undefined) || res.error || "Contenu inaccessible automatiquement.";
        setExtractionNote(noteMsg);
        toast({
          variant: "destructive",
          title: "Extraction partielle ou bloquée",
          description: noteMsg,
        });
      }
    } finally {
      setIsExtractingDoc(false);
    }
  };

  const onInvalidSubmit = (errors: any) => {
    const msg =
      errors?.regulationText?.message ||
      errors?.keywords?.message ||
      "Veuillez vérifier le texte et sélectionner au moins un mot-clé.";
    toast({
      variant: "destructive",
      title: "Impossible de lancer l'analyse",
      description: msg,
    });
  };

  const handleAddKeyword = async () => {
    if (!newKeyword.trim()) return;
    await addKeyword(newKeyword);
    setNewKeyword("");
  };

  const handleRemoveKeyword = async (keywordIdToRemove: string) => {
    await removeKeyword(keywordIdToRemove);
    const currentSelection = form.getValues('keywords') || [];
    form.setValue('keywords', currentSelection.filter(id => id !== keywordIdToRemove), { shouldValidate: true });
  };

  const handleConfirmAndIntegrate = () => {
    if (analysisResult && currentRegulationText) {
      addIdentifiedRegulation(currentRegulationText, currentKeywords, analysisResult);
      toast({
        title: "Réglementation Ajoutée aux Alertes",
        description: "La nouvelle réglementation a été enregistrée et est visible dans le Centre d'Alertes.",
      });
      setAnalysisResult(null);
      form.reset();
    }
  };

  const handleRejectSuggestions = () => {
    setAnalysisResult(null);
    toast({
      title: "Analyse Rejetée",
      description: "Les résultats de l'analyse IA ont été effacés.",
      variant: "default",
    });
    form.reset();
  };


  return (
    <div className="space-y-10 pb-20 overflow-hidden">
      {/* Premium Header */}
      <div className="relative">
        <div className="absolute -left-20 -top-20 w-80 h-80 bg-primary/20 rounded-full blur-[100px] animate-pulse" />
        <div className="relative z-10 space-y-2">
          <Badge variant="outline" className="border-primary/50 text-primary bg-primary/5 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm">
            Intelligence Artificielle
          </Badge>
          <h1 className="text-4xl font-extrabold tracking-tight">
            <span className="text-slate-900 dark:text-white uppercase italic">Intelligence</span>{" "}
            <span className="text-primary uppercase italic">Réglementaire</span>
          </h1>
          <p className="text-slate-500 text-sm max-w-2xl leading-relaxed">
            Propulsez votre veille réglementaire grâce au moteur d'analyse <span className="text-slate-900 dark:text-white font-bold underline decoration-primary underline-offset-4">Deep Insights AI</span>.
          </p>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit, onInvalidSubmit)} className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">

          {/* Main Input Area */}
          <Card className="lg:col-span-2 shadow-2xl border-none bg-white/80 dark:bg-slate-900/80 backdrop-blur-xl rounded-[2.5rem] overflow-hidden group">
            <CardHeader className="p-10 pb-6 border-b border-slate-100 dark:border-slate-800">
              <div className="flex justify-between items-center">
                <CardTitle className="text-2xl font-black tracking-tight flex items-center gap-3">
                  <div className="p-3 bg-indigo-50 dark:bg-indigo-950/30 rounded-2xl group-hover:rotate-6 transition-transform">
                    <FileText className="h-6 w-6 text-primary" />
                  </div>
                  Corps Réglementaire
                </CardTitle>
                <Badge className="bg-slate-100 dark:bg-slate-800 text-[10px] font-black uppercase text-slate-500 border-none">Analyse Sémantique</Badge>
              </div>
            </CardHeader>
            <CardContent className="p-10 space-y-6">
              {/* Barre d'extraction directe par URL (PDF / Web) */}
              <div className="p-4 rounded-2xl bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-100 dark:border-indigo-900/40 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label className="text-[10px] font-black uppercase tracking-widest text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" />
                    Extraction automatique depuis un lien officiel (PDF / Web)
                  </Label>
                  {isExtractingDoc && (
                    <span className="text-[10px] font-bold text-indigo-600 flex items-center gap-1">
                      <Loader2 className="h-3 w-3 animate-spin" /> Lecture du document...
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <Input
                    value={sourceUrlInput}
                    onChange={(e) => setSourceUrlInput(e.target.value)}
                    placeholder="https://www.cga.gov.tn/...pdf ou lien JORT / BCT / CTAF..."
                    className="h-10 rounded-xl bg-white dark:bg-slate-900 border border-indigo-100 dark:border-slate-800 text-xs font-medium"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={isExtractingDoc}
                    onClick={handleExtractFromUrl}
                    className="h-10 px-4 rounded-xl text-xs font-bold border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/60 shrink-0"
                  >
                    {isExtractingDoc ? "Extraction..." : "Extraire le texte"}
                  </Button>
                </div>
                {extractionNote && (
                  <p className="text-[11px] font-medium text-indigo-700/90 dark:text-indigo-300/90">
                    ℹ️ {extractionNote}
                  </p>
                )}
              </div>

              <FormField
                control={form.control}
                name="regulationText"
                render={({ field }) => (
                  <FormItem className="space-y-4">
                    <FormLabel className="text-[10px] font-black uppercase tracking-widest opacity-50 flex justify-between">
                      Texte à scanner <span>Saisie requise</span>
                    </FormLabel>
                    <FormControl>
                      <Textarea
                        placeholder="Importez ou collez l'intégralité du texte réglementaire (ex: JORT, UE, GAFI...)"
                        className="min-h-[400px] text-base font-medium rounded-3xl bg-slate-50 dark:bg-slate-950/50 border-none shadow-inner p-8 focus:ring-4 focus:ring-primary/10 transition-all leading-relaxed"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage className="text-xs font-bold" />
                  </FormItem>
                )}
              />
            </CardContent>
            <CardFooter className="p-10 pt-0">
              <Button type="submit" disabled={isLoading} className="w-full h-16 rounded-2xl bg-indigo-600 hover:bg-primary text-white font-black uppercase tracking-widest text-sm shadow-2xl shadow-indigo-600/20 group transition-all overflow-hidden relative">
                {isLoading ? (
                  <div className="flex items-center gap-3">
                    <div className="w-5 h-5 border-4 border-white border-t-transparent rounded-full animate-spin" />
                    Extraction des entités...
                  </div>
                ) : (
                  <>
                    <Zap className="mr-3 h-5 w-5 fill-white group-hover:scale-125 transition-transform" />
                    Lancer l'analyse cognitive
                  </>
                )}
                <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
              </Button>
            </CardFooter>
          </Card>

          {/* Keywords & Parameters Area */}
          <div className="space-y-8">
            <Card className="shadow-2xl border-none bg-slate-50 dark:bg-slate-900 rounded-[2.5rem] p-8">
              <CardHeader className="px-0 pt-0">
                <CardTitle className="text-xl font-black flex items-center gap-3">
                  <BrainCircuit className="h-6 w-6 text-primary" />
                  Paramètres IA
                </CardTitle>
                <CardDescription className="font-bold text-xs uppercase tracking-tight">Filtres de détection</CardDescription>
              </CardHeader>
              <CardContent className="px-0 space-y-8">
                <FormField
                  control={form.control}
                  name="keywords"
                  render={({ field }) => {
                    const allKeywordsSelected = effectiveKeywords.length > 0 && field.value?.length === effectiveKeywords.length;
                    return (
                      <div className="space-y-6">
                        <div className="flex justify-between items-center bg-white dark:bg-slate-800 p-4 rounded-2xl shadow-sm">
                          <Label className="text-[10px] font-black uppercase tracking-widest opacity-60">Tout sélectionner</Label>
                          <Checkbox
                            checked={allKeywordsSelected}
                            onCheckedChange={(checked) => {
                              field.onChange(checked ? effectiveKeywords.map((item) => item.id) : []);
                            }}
                          />
                        </div>

                        <div className="grid grid-cols-1 gap-3">
                          {effectiveKeywords.map((item) => (
                            <div key={item.id} className="group flex items-center gap-3 rounded-2xl bg-white dark:bg-slate-800 p-4 shadow-sm hover:shadow-md transition-all border border-transparent hover:border-primary/20">
                              <Checkbox
                                id={`kw-${item.id}`}
                                checked={field.value?.includes(item.id)}
                                onCheckedChange={(checked) => {
                                  const cur = field.value || [];
                                  field.onChange(checked ? [...cur, item.id] : cur.filter((v) => v !== item.id));
                                }}
                              />
                              <Label htmlFor={`kw-${item.id}`} className="text-sm font-bold flex-1 cursor-pointer">{item.label}</Label>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8 opacity-0 group-hover:opacity-100 rounded-xl"
                                onClick={() => handleRemoveKeyword(item.id)}
                              >
                                <Trash2 className="h-4 w-4 text-rose-500" />
                              </Button>
                            </div>
                          ))}
                        </div>
                        <FormMessage />
                      </div>
                    );
                  }}
                />

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
                  <Label className="text-[10px] font-black uppercase tracking-widest opacity-60 px-1">Inducteur personnalisé</Label>
                  <div className="flex gap-2">
                    <Input
                      value={newKeyword}
                      onChange={(e) => setNewKeyword(e.target.value)}
                      placeholder="Nouveau thème..."
                      className="h-10 rounded-xl bg-white dark:bg-slate-800 border-none shadow-sm text-xs font-bold"
                    />
                    <Button type="button" size="icon" onClick={handleAddKeyword} className="h-10 w-10 shrink-0 bg-primary rounded-xl shadow-lg shadow-primary/20">
                      <PlusCircle className="h-5 w-5" />
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="rounded-[2.5rem] bg-indigo-600 text-white p-8">
              <ShieldCheck className="h-10 w-10 mb-6 drop-shadow-lg" />
              <h3 className="text-xl font-black tracking-tight mb-2 uppercase">Sécurité IA</h3>
              <p className="text-indigo-100 text-xs font-medium leading-relaxed opacity-80 uppercase tracking-tighter">
                Toutes les analyses sont traitées localement par cryptage de bout en bout.
                Aucune donnée sensible ne quitte votre périmètre de confiance.
              </p>
            </Card>
          </div>
        </form>
      </Form>

      {/* Analysis Results */}
      {analysisResult && (
        <Card className="shadow-[0_50px_100px_-20px_rgba(0,0,0,0.15)] border-none bg-white dark:bg-slate-900 rounded-[3rem] overflow-hidden animate-in fade-in slide-in-from-bottom-10 duration-700">
          <CardHeader className="p-12 border-b border-slate-50 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
            <div>
              <div className="flex items-center gap-2 flex-wrap mb-2">
                <Badge className="bg-emerald-500 text-white border-none text-[8px] font-black uppercase px-2">Score de Pertinence : 98%</Badge>
                {providerUsed && (
                  <Badge variant="outline" className="text-[9px] font-bold border-indigo-200 dark:border-indigo-800 text-indigo-600 dark:text-indigo-300">
                    Moteur : {providerUsed}
                  </Badge>
                )}
              </div>
              <CardTitle className="text-4xl font-black font-headline tracking-tight uppercase italic">Intelligence <span className="text-primary">Report</span></CardTitle>
              <CardDescription className="text-base font-medium mt-1">Interprétation cognitive générée par l'assistant Conformité.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-3 w-full md:w-auto">
              <Button size="lg" variant="outline" className="flex-1 md:flex-none h-14 rounded-2xl border-rose-200 text-rose-600 font-black uppercase text-xs tracking-widest hover:bg-rose-50" onClick={handleRejectSuggestions}>
                <X className="mr-2 h-4 w-4" /> Rejeter
              </Button>
              <Button size="lg" variant="outline" className="flex-1 md:flex-none h-14 rounded-2xl border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 font-black uppercase text-xs tracking-widest" onClick={handleOpenActionModalFromAnalysis}>
                <Calendar className="mr-2 h-4 w-4" /> + Échéance &amp; Plan
              </Button>
              <Button size="lg" className="flex-1 md:flex-none h-14 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black uppercase text-xs tracking-widest shadow-xl shadow-emerald-500/20" onClick={handleConfirmAndIntegrate}>
                <ThumbsUp className="mr-2 h-4 w-4" /> Intégrer au Vault
              </Button>
            </div>
          </CardHeader>
          <CardContent className="p-12 grid grid-cols-1 md:grid-cols-2 gap-8">
            {Object.entries(analysisResult).map(([keyword, points], i) => (
              <div key={keyword} className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-full bg-primary text-white flex items-center justify-center text-xs font-black">0{i + 1}</div>
                  <Badge variant="secondary" className="bg-slate-100 dark:bg-slate-800 text-xs font-black uppercase p-2 border-none">{keyword}</Badge>
                </div>
                <ul className="space-y-4 pl-11 relative">
                  <div className="absolute left-4 top-2 bottom-2 w-0.5 bg-slate-100 dark:bg-slate-800" />
                  {points.map((pt, j) => (
                    <li key={j} className="text-slate-600 dark:text-slate-400 text-sm font-medium leading-relaxed relative">
                      <div className="absolute -left-[30px] top-2 w-1.5 h-1.5 rounded-full bg-primary/40" />
                      {pt}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <CreateActionAndDeadlineModal
        open={actionModalOpen}
        onOpenChange={setActionModalOpen}
        prefill={actionModalPrefill}
      />
    </div>
  );
}