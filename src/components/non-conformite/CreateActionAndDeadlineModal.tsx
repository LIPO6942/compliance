"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useTimeline } from "@/contexts/TimelineContext";
import { usePlanData } from "@/contexts/PlanDataContext";
import { useToast } from "@/hooks/use-toast";
import { useUser } from "@/contexts/UserContext";
import { useActivityLog } from "@/contexts/ActivityLogContext";
import type { ComplianceCategory } from "@/types/compliance";
import { Calendar, CheckCircle2, ClipboardList, Sparkles } from "lucide-react";

export interface ComplianceActionPrefill {
  title: string;
  source?: string;
  description?: string;
  deadline?: string;
  suggestedDomain?: string;
  regulatoryRef?: string;
}

interface CreateActionAndDeadlineModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefill?: ComplianceActionPrefill | null;
  onCreated?: (res: {
    timelineCreated: boolean;
    planTaskCreated: boolean;
    deadline: string;
    title: string;
  }) => void;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().split("T")[0];
}

function normalizeToIsoDate(raw?: string): string {
  const str = String(raw || "").trim();
  if (!str) return addDaysIso(30);
  const iso = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const fr = str.match(/(\d{2})[/\-](\d{2})[/\-](\d{4})/);
  if (fr) return `${fr[3]}-${fr[2]}-${fr[1]}`;
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime()) && parsed.getFullYear() >= 2020) {
    return parsed.toISOString().split("T")[0];
  }
  return addDaysIso(30);
}

function inferAuthorityCategory(source?: string, ref?: string): string {
  const s = `${source || ""} ${ref || ""}`.toUpperCase();
  if (s.includes("CGA") || s.includes("ASSURANCE")) return "CGA";
  if (s.includes("CTAF")) return "CTAF";
  if (s.includes("CNLCT")) return "CNLCT";
  if (s.includes("JORT") || s.includes("IORT") || s.includes("DÉCRET") || s.includes("LOI")) return "JORT";
  if (s.includes("INPDP")) return "INPDP";
  if (s.includes("GAFI") || s.includes("FATF")) return "GAFI";
  if (s.includes("BCT")) return "BCT";
  return source?.trim() || "CGA";
}

function pickDefaultPlanTarget(
  planData: ComplianceCategory[],
  hintText: string
): { categoryId: string; subCategoryId: string } {
  const validCats = (planData || []).filter((c) => c.subCategories && c.subCategories.length > 0);
  if (validCats.length === 0) return { categoryId: "", subCategoryId: "" };

  const low = hintText.toLowerCase();
  const keywordGroups: { match: RegExp; catRx: RegExp }[] = [
    { match: /kyc|vigilance|client|beneficiaire|ppe|pep/i, catRx: /kyc|vigilance|client/i },
    { match: /reporting|declaration|soupçon|qlb|rapport annuel/i, catRx: /reporting|déclaration/i },
    { match: /formation|sensibilisation/i, catRx: /formation/i },
    { match: /risque|abr|cartographie|matrice/i, catRx: /risque|abr|cadre/i },
    { match: /controle|audit|interne|inspection/i, catRx: /contrôle|audit|suivi/i },
  ];

  for (const g of keywordGroups) {
    if (g.match.test(low)) {
      const cat = validCats.find((c) => g.catRx.test(c.name));
      if (cat) {
        return { categoryId: cat.id, subCategoryId: cat.subCategories[0].id };
      }
    }
  }

  return { categoryId: validCats[0].id, subCategoryId: validCats[0].subCategories[0].id };
}

export function CreateActionAndDeadlineModal({
  open,
  onOpenChange,
  prefill,
  onCreated,
}: CreateActionAndDeadlineModalProps) {
  const { addEvent } = useTimeline();
  const { planData, addTask } = usePlanData();
  const { toast } = useToast();
  const { user } = useUser();
  const { logAction } = useActivityLog();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [deadline, setDeadline] = useState(addDaysIso(30));
  const [timelineCategory, setTimelineCategory] = useState("CGA");
  const [timelineColor, setTimelineColor] = useState("bg-rose-500");
  const [createTimelineEvent, setCreateTimelineEvent] = useState(true);
  const [createPlanTask, setCreatePlanTask] = useState(true);
  const [selectedCategoryId, setSelectedCategoryId] = useState("");
  const [selectedSubCategoryId, setSelectedSubCategoryId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const validCategories = useMemo(
    () => (planData || []).filter((c) => c.subCategories && c.subCategories.length > 0),
    [planData]
  );

  useEffect(() => {
    if (!open) return;
    const rawTitle = (prefill?.title || "").trim();
    const cleanedTitle = rawTitle.length > 140 ? `${rawTitle.slice(0, 137)}...` : rawTitle;
    setTitle(cleanedTitle || "Action réglementaire à planifier");
    setDescription(
      [prefill?.regulatoryRef ? `Référence : ${prefill.regulatoryRef}` : "", prefill?.description || ""]
        .filter(Boolean)
        .join("\n\n")
    );
    setDeadline(normalizeToIsoDate(prefill?.deadline));

    const inferredCat = inferAuthorityCategory(prefill?.source, prefill?.regulatoryRef || prefill?.title);
    setTimelineCategory(inferredCat);
    setTimelineColor(
      /cga|ctaf|cnlct|jort/i.test(inferredCat) ? "bg-rose-500" : "bg-indigo-600"
    );

    setCreateTimelineEvent(true);
    setCreatePlanTask(validCategories.length > 0);

    const target = pickDefaultPlanTarget(
      validCategories,
      `${prefill?.suggestedDomain || ""} ${prefill?.title || ""} ${prefill?.description || ""}`
    );
    setSelectedCategoryId(target.categoryId);
    setSelectedSubCategoryId(target.subCategoryId);
  }, [open, prefill, validCategories]);

  const currentSubCategories = useMemo(() => {
    const cat = validCategories.find((c) => c.id === selectedCategoryId);
    return cat?.subCategories || [];
  }, [validCategories, selectedCategoryId]);

  const handleCategoryChange = (catId: string) => {
    setSelectedCategoryId(catId);
    const cat = validCategories.find((c) => c.id === catId);
    if (cat && cat.subCategories.length > 0) {
      setSelectedSubCategoryId(cat.subCategories[0].id);
    } else {
      setSelectedSubCategoryId("");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ variant: "destructive", title: "Titre requis", description: "Veuillez saisir un libellé d'action." });
      return;
    }
    if (!createTimelineEvent && !createPlanTask) {
      toast({
        variant: "destructive",
        title: "Aucune destination cochée",
        description: "Sélectionnez au moins l'échéance Dashboard ou la tâche du Plan.",
      });
      return;
    }

    setIsSubmitting(true);
    let timelineCreated = false;
    let planTaskCreated = false;

    try {
      if (createTimelineEvent && deadline) {
        addEvent({
          date: deadline,
          title: title.trim(),
          category: timelineCategory.trim() || "CGA",
          color: timelineColor,
        });
        timelineCreated = true;
      }

      if (createPlanTask && selectedCategoryId && selectedSubCategoryId) {
        await addTask(selectedCategoryId, selectedSubCategoryId, {
          name: title.trim(),
          description: description.trim() || undefined,
          deadline: deadline ? new Date(deadline).toISOString() : undefined,
        });
        planTaskCreated = true;
      }

      logAction({
        userEmail: user?.email || "",
        userName: user?.name || "Utilisateur",
        action: "PLAN_UPDATE",
        label: `Veille → Plan & Échéance : ${title.trim()}`,
        detail: `Échéance : ${deadline} | Timeline: ${timelineCreated ? "Oui" : "Non"} | Plan: ${planTaskCreated ? "Oui" : "Non"}`,
        module: "Veille Réglementaire",
      });

      toast({
        title: "✅ Action & Échéance créées",
        description:
          timelineCreated && planTaskCreated
            ? `Échéance ajoutée au Dashboard (${deadline}) et tâche ajoutée au Plan de Conformité.`
            : timelineCreated
              ? `Échéance ajoutée au bloc À venir du Dashboard (${deadline}).`
              : `Tâche ajoutée au Plan de Conformité.`,
      });

      onCreated?.({
        timelineCreated,
        planTaskCreated,
        deadline,
        title: title.trim(),
      });
      onOpenChange(false);
    } catch (err: any) {
      console.error("Erreur création action/échéance:", err);
      toast({
        variant: "destructive",
        title: "Erreur lors de la création",
        description: err?.message || "Impossible de créer l'échéance ou la tâche.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-bold">
            <Sparkles className="h-5 w-5 text-indigo-600" />
            Transformer en Échéance &amp; Action Plan
          </DialogTitle>
          <DialogDescription className="text-xs">
            Créez en un clic une échéance réglementaire visible sur le Dashboard et/ou une tâche opérationnelle dans le Plan de Conformité.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 pt-1">
          <div className="space-y-1.5">
            <Label htmlFor="action-title" className="text-xs font-bold">
              Intitulé de l&apos;échéance / tâche *
            </Label>
            <Input
              id="action-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Mise en conformité Avenant CGA n°03/2018..."
              className="text-xs rounded-xl"
              required
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <Label htmlFor="action-deadline" className="text-xs font-bold flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-rose-600" />
                Date butoir / Échéance *
              </Label>
              <div className="flex items-center gap-1">
                {[
                  { label: "+15 j", days: 15 },
                  { label: "+30 j", days: 30 },
                  { label: "+90 j", days: 90 },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => setDeadline(addDaysIso(preset.days))}
                    className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setDeadline(`${new Date().getFullYear()}-12-31`)}
                  className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                >
                  31 déc.
                </button>
              </div>
            </div>
            <Input
              id="action-deadline"
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="text-xs rounded-xl font-mono"
              required={createTimelineEvent}
            />
          </div>

          {/* Option 1 : Échéance Dashboard */}
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={createTimelineEvent}
                onCheckedChange={(val) => setCreateTimelineEvent(Boolean(val))}
              />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-rose-500" />
                Afficher dans les Échéances du Dashboard (bloc « À venir »)
              </span>
            </label>

            {createTimelineEvent && (
              <div className="grid grid-cols-2 gap-2.5 pl-6">
                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-500">Autorité / Badge</Label>
                  <Input
                    value={timelineCategory}
                    onChange={(e) => setTimelineCategory(e.target.value)}
                    placeholder="CGA, JORT, CTAF..."
                    className="h-8 text-xs rounded-lg"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-500">Priorité visuelle</Label>
                  <Select value={timelineColor} onValueChange={setTimelineColor}>
                    <SelectTrigger className="h-8 text-xs rounded-lg">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bg-rose-500">Critique (Rouge)</SelectItem>
                      <SelectItem value="bg-amber-500">Importante (Ambre)</SelectItem>
                      <SelectItem value="bg-indigo-600">Standard (Indigo)</SelectItem>
                      <SelectItem value="bg-emerald-500">Suivi (Émeraude)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </div>

          {/* Option 2 : Tâche Plan de Conformité */}
          <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2.5">
            <label className="flex items-center gap-2 cursor-pointer">
              <Checkbox
                checked={createPlanTask}
                disabled={validCategories.length === 0}
                onCheckedChange={(val) => setCreatePlanTask(Boolean(val))}
              />
              <span className="text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                <ClipboardList className="h-3.5 w-3.5 text-indigo-600" />
                Créer la tâche dans le Plan de Conformité
              </span>
            </label>

            {createPlanTask && validCategories.length > 0 && (
              <div className="space-y-2 pl-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label className="text-[11px] text-slate-500">Pilier / Catégorie du Plan</Label>
                    <Select value={selectedCategoryId} onValueChange={handleCategoryChange}>
                      <SelectTrigger className="h-8 text-xs rounded-lg">
                        <SelectValue placeholder="Choisir catégorie..." />
                      </SelectTrigger>
                      <SelectContent>
                        {validCategories.map((cat) => (
                          <SelectItem key={cat.id} value={cat.id}>
                            {cat.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[11px] text-slate-500">Sous-catégorie</Label>
                    <Select value={selectedSubCategoryId} onValueChange={setSelectedSubCategoryId}>
                      <SelectTrigger className="h-8 text-xs rounded-lg">
                        <SelectValue placeholder="Choisir sous-catégorie..." />
                      </SelectTrigger>
                      <SelectContent>
                        {currentSubCategories.map((sub) => (
                          <SelectItem key={sub.id} value={sub.id}>
                            {sub.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-[11px] text-slate-500">Description / Points de mise en œuvre</Label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={3}
                    placeholder="Obligations et mesures extraites..."
                    className="text-xs rounded-lg resize-none"
                  />
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="pt-1 gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="text-xs rounded-xl"
            >
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs rounded-xl font-bold gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" />
              {isSubmitting ? "Création..." : "Créer l'action & l'échéance"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
