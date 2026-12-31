
import type { LucideIcon } from 'lucide-react';

export interface ComplianceTask {
  id: string;
  name: string;
  description?: string;
  completed: boolean;
  deadline?: string; // ISO date string
  documentIds?: string[];


  // GRC Engine Extensions
  processes?: string[];        // Relation many-to-many (IDs)
  risks?: string[];            // Relation many-to-many (IDs)
  controls?: string[];         // Relation many-to-many (IDs)
  grcWorkflowId?: string;      // Identifiant du processus lié (ex: processus-eer)
  grcNodeId?: string;          // Identifiant du noeud dans le diagramme Mermaid

  raci?: {
    responsible?: string;      // User ID (R)
    accountable?: string;      // User ID (A)
    consulted?: string[];      // User IDs (C)
    informed?: string[];       // User IDs (I)
  };

  frequency?: 'monthly' | 'quarterly' | 'annual' | 'one_time' | 'custom';
  kpi?: {
    name: string;
    target: string;
    unit: string;
    thresholdAlert?: number;
  };

  lastReviewDate?: string;
  nextReviewDate?: string;
  createdBy?: string;
  updatedAt?: string;
}

export interface ComplianceSubCategory {
  id: string;
  name: string;
  icon?: string;
  tasks: ComplianceTask[];
}

export interface ComplianceCategory {
  id: string;
  name: string;
  icon: string;
  subCategories: ComplianceSubCategory[];
}

// Document Types
export type DocumentStatus = "Validé" | "En Révision" | "Archivé" | "Obsolète";
export type DocumentType = string;

export interface DocumentTypeInfo {
  id: string;
  label: string;
}

export interface Document {
  id: string;
  name: string;
  type: DocumentType;
  version: string;
  status: DocumentStatus;
  lastUpdated: string;
  owner: string;
  tags?: string[];
  url?: string;
}

// Regulatory Alert Types (Previously IdentifiedRegulation)
export type AlertStatus = "Nouveau" | "En cours d'analyse" | "Traité" | "Archivé" | "Sans impact";
export type AlertCriticality = "Haute" | "Moyenne" | "Basse";
export type AlertType = "Nouvelle loi" | "Modification réglementaire" | "Alerte urgente" | "Risque Interne" | "Autre";

export interface IdentifiedRegulation {
  id: string;
  publicationDate: string;
  source: string;
  type: AlertType;
  summary: string;
  fullText: string;
  status: AlertStatus;
  criticality: AlertCriticality;
  deadline?: string;
  affectedDepartments?: string[];
  requiredActions?: string;
  analysisNotes?: string;
  keywords: string[];
  aiAnalysis?: Record<string, string[]>;
  sourceRiskId?: string; // Added to link alert to a risk
}

export interface CompletionCriterion {
  id: string;
  text: string;
  isCompleted: boolean;
}

// Training Registry Item
export interface TrainingRegistryItem {
  id: string;
  title: string;
  objective: string;
  duration: string;
  support: string;
  lastUpdated: string; // ISO date string
  completionCriteria: CompletionCriterion[];
  progress?: number;
  successRate?: number;
}

// Upcoming Training Session
export type UpcomingSessionType = "Obligatoire" | "Recommandée";
export interface UpcomingSession {
  id: string;
  title: string;
  date: string; // ISO date string or formatted string
  type: UpcomingSessionType;
  department: string;
  logisticsConfirmed?: boolean;
  materialsPrepared?: boolean;
  invitationsSent?: boolean;
  progress?: number;
  isCompleted?: boolean;
  participants?: number;
  totalInvitees?: number;
}

// Sensitization Campaign
export type SensitizationCampaignStatus = "En cours" | "Planifiée" | "Terminée";
export interface SensitizationCampaign {
  id: string;
  name: string;
  status: SensitizationCampaignStatus;
  launchDate: string; // ISO date string or formatted string
  target: string;
  completionCriteria: CompletionCriterion[];
  progress?: number;
}

// Annual Training Report Structure (Rapport Annuel LAB-FT)
export type RealizationDegree = "أنجز" | "أنجز جزئيا" | "لم ينجز";

export interface TrainingReportParticipant {
  id: string;
  participantNumber: number;
  participantName: string;
  entityName: string;
  trainer: string;
  topic: string;
  sessionDate: string;
  attendance?: boolean;
  scoreQCM?: string;
  notes?: string;
}

export interface TrainingProgramEvaluation {
  approvedProgram: string;
  modules: string[];
  realizationDegree: RealizationDegree;
  complianceNotes: string;
  exerciseYear: string;
  introText?: string;
}


// Risk Mapping Types
export type RiskLevel = "Faible" | "Modéré" | "Élevé" | "Très élevé";

// Action item for Plan d'actions (one bullet point per corrective action)
export interface ActionItem {
  id: string;           // unique identifier (uuid-like)
  text: string;         // description of the action
  status: 0 | 33 | 66 | 100; // 0=Non initié, 33=Initié, 66=En cours, 100=Réalisé
}
export type RiskCategory = "Clients" | "Produits et Services" | "Pays et Zones Géographiques" | "Canaux de Distribution";

// Legacy types kept for backward compatibility
export type RiskLikelihood = "Faible" | "Modérée" | "Élevée" | "Très élevée";
export type RiskImpact = "Faible" | "Modéré" | "Élevé" | "Très élevé";

export interface RiskMappingItem {
  id: string;
  department: string;
  category: RiskCategory;
  regulatoryContent?: string; // Keep for backward compatibility
  riskDescription: string;
  subFactors?: string; // Sous facteurs de risques
  probabilite: number; // 1-4
  impact: number; // 1-4
  riskLevel: RiskLevel;
  expectedAction: string;
  justification?: string;
  owner?: string;
  lastUpdated: string;
  createdAt?: string; // Date de création initiale
  documentId?: string; // Optional linked document
  documentAnchor?: string; // Optional page/keyword for the linked document
  dmrEfficiency?: number; // 1 to 4
  dmrProbability?: number; // 1 to 4
  weaknessPoint?: string; // Point de faiblesse
  actionCorrective?: string; // Action corrective (texte libre, compat ascendante)
  actionItems?: ActionItem[]; // Actions correctives structurées (liste de points)
  deadline?: string; // Échéance
  responsible?: string; // Responsable
  completionLevel?: number; // Niveau d'avancement (0-100)
  // Dates spécifiques par tableau
  planActionLastUpdated?: string; // Date modif Plan d'actions
  planActionCreatedAt?: string; // Date création Plan d'actions
  dmrLastUpdated?: string; // Date modif DMR
  dmrCreatedAt?: string; // Date création DMR
  // Champs CTAF/GAFI — uniquement pour les risques « Pays et Zones Géographiques »
  ctafClassification?: "haut_risque" | "surveillance" | "retrait"; // Classification CTAF du pays
  ctafNotifRef?: string;   // Référence du signalement CTAF (ex: اشعار 237/2026)
  ctafComment?: string;    // Commentaire optionnel : motif / origine de la modification
}

export interface CustomKeyword {
  id: string;
  label: string;
}

export interface CountryListChange {
  authority: "GAFI" | "UE";
  listType: "black-list" | "grey-list" | "eu-high-risk";
  action: "added" | "removed" | "updated";
  countries: string[];
  addedCountries?: string[];
  removedCountries?: string[];
  key: string;
}

export interface NewsItem {
  id: string;
  title: string;
  date: string; // ISO Date String
  source: "NewsAPI" | "GNews" | "MarketAux" | "Google News" | "CGA" | "JORT" | "BCT" | "CTAF" | "GAFI" | "OFAC" | "UE" | "AML Intelligence" | "ComplyAdvantage" | "KPMG" | "FATF" | "Juridoc.tn" | "Autre";
  description: string;
  url?: string;
  imageUrl?: string;
  score?: number;
  isHighPriority?: boolean;
  originalTitle?: string;
  originalDescription?: string;
  originalLanguage?: string;
  isTranslated?: boolean;
  country?: 'TN' | 'INTL' | string;
  isFlash?: boolean;
  flashType?: 'JORT' | 'CGA' | 'BCT' | 'CTAF' | string;
  countryListChange?: CountryListChange;
  translatedTitle?: string;
  sector?: 'assurance' | 'banque' | 'autre';
  openAccessUrl?: string;
  openAccessLabel?: string;
  jortMeta?: JortArticleMeta;
}

export interface JortArticleMeta {
  year: number;
  issue: string;
  page: number;
  language: 'ar' | 'fr';
  articleNumber?: number;
  nextArticleNumber?: number;
  sectionHeading?: string;
  keyClauses?: string[];
  fullText?: string;
}

export interface JortReconstructionCursor {
  year: number;
  issue: string;
  page: number;
  actualPage: number;
  tailPages: number[];
  language: 'ar' | 'fr';
  articleNum?: number;
  articleLabel: string;
  issueLabel: string;
  date: string;
  officialUrl?: string;
  heading?: string;
  doc: string;
  tailChunk: string;
  nextSubhdAnchor?: string;
  reachedEnd: boolean;
  frontStalled: number;
  backStalled: number;
  triedF: string[];
  triedB: string[];
  seenQ: string[];
  totalCalls: number;
  discoverState?: {
    tailSig: string;
    prefix: string;
    idx?: number;
    phase?: 'base' | 'ctx';
    phrase?: string;
    w1?: string;
    w2?: string;
  };
  exhaustedDiscTailSig?: string;
  rateLimited?: boolean;
  pendingSibling?: {
    sig: string;
    prevCloseW: string;
    openerWords: string[];
    subW: string;
    preColonPair: string;
    oldDistW: string;
    beforeBulletDoc: string;
    bulletOpenerRaw: string;
    deferredCand?: string;
  };
}

export interface JortArticleFullTextResult {
  articleLabel: string;
  issueLabel: string;
  date: string;
  language?: 'ar' | 'fr';
  arabicHeading?: string;
  arabicText: string;
  additionalClauses?: string[];
  frenchSummary: string;
  frenchTranslation: string;
  coverage: 'complete' | 'partial';
  sourceMode: 'api-v1-full' | 'public-search-reconstructed' | 'cached-metadata';
  officialUrl?: string;
  error?: string;
  continuationCursor?: JortReconstructionCursor;
  lastCursor?: JortReconstructionCursor;
  savedAt?: string;
  savedBy?: string;
  extractorVersion?: number;
}

export interface NewsSourceDiagnostic {
  name: string;
  status: 'ok' | 'empty' | 'error';
  count: number;
  latestDate?: string;
}

export interface NewsFeedDiagnostics {
  fetchedAt: string;
  totalFetched: number;
  tunisiaCount: number;
  intlCount: number;
  sources: NewsSourceDiagnostic[];
}

// Mermaid Workflow Types
export interface WorkflowVersion {
  id: string;
  mermaidCode: string;
  version: number;
  status: 'draft' | 'published';
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export type WorkflowDomain = 'Conformité' | 'Commercial' | 'Sinistre' | 'Technique';

export interface MermaidWorkflow {
  id: string;
  name: string;
  workflowId: string; // e.g., 'eer', 'gel'
  domain?: WorkflowDomain; // Added for grouping
  mermaidCode?: string; // Code Mermaid officiel synchronisé directement
  activeVersionId?: string;
  currentVersion: number;
  createdAt: string;
  updatedAt: string;
  processAssignees?: { userId: string; userName: string; role: string }[];
  tags?: string[]; // Etiquettes libres, réutilisables
  stepEntities?: Record<string, string>; // Entités assignées aux nœuds (saisie libre)
}

export type WorkflowTaskStatus = "En attente" | "En cours" | "Terminé";

export interface WorkflowTask {
  id: string;
  workflowId: string;
  nodeId: string; // ID du noeud dans le diagramme Mermaid
  taskName: string;
  responsibleUserId: string;
  responsibleUserName?: string;
  roleRequired: string;
  status: WorkflowTaskStatus;
  entity?: string; // Entité assignée à l'étape (saisie libre)
  assignedAt: string;
  completedAt?: string;
}

export interface AuditLog {
  id: string;
  taskId: string;
  workflowId: string;
  action: string; // e.g., "Assigned", "Status Update"
  performedByUserId: string;
  performedByUserName?: string;
  timestamp: string;
  details?: string;
}

export interface AvailableUser {
  id: string;
  name: string;
  role: string;
  email?: string;
  createdAt: string;
}

export interface AvailableRole {
  id: string;
  name: string;
  color?: string; // Pour un rendu élégant dans le diagramme
  createdAt: string;
}

export interface ActivityItem {
  id: string;
  description: string;
  date: Date;
  Icon: React.ComponentType<{ className?: string }>;
}

// Ecosystem Map Types
export type EcosystemNodeType = 'authority' | 'entity' | 'judicial' | 'service' | 'other';

export interface EcosystemNode {
  id: string;
  label: string;
  type: EcosystemNodeType;
  description?: string;
  category?: string;
  icon?: string; // Lucide icon name
  position: { x: number; y: number };
  data?: any;
}

export interface EcosystemEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: string;
}

export interface EcosystemMap {
  id: string;
  name: string;
  section: string; // To link to a specific section (e.g., 'lab-cft')
  nodes: EcosystemNode[];
  edges: EcosystemEdge[];
  createdAt: string;
  updatedAt: string;
}
