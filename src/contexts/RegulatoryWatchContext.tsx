'use client';

import React, { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import {
  RegulatoryWatchItem,
  ComplianceState,
  INITIAL_REGULATORY_WATCH_DATA,
} from '@/types/regulatoryWatch';
import { db, isFirebaseConfigured } from '@/lib/firebase';
import { useUser } from './UserContext';
import type { NewsItem } from '@/types/compliance';

const STORAGE_KEY = 'mae_regulatory_watch_register_v2026_realigned_clean';
const DRAFT_STORAGE_KEY = 'mae_regulatory_watch_draft_from_news';
const FIRESTORE_COLLECTION = 'regulatoryWatchRegister';
const FIRESTORE_DOC_ID = 'master';

export type WatchSyncStatus = 'loading' | 'firebase' | 'local';

interface RegulatoryWatchContextType {
  items: RegulatoryWatchItem[];
  syncStatus: WatchSyncStatus;
  lastSyncAt: string | null;
  pendingDraftItem: RegulatoryWatchItem | null;
  clearPendingDraft: () => void;
  saveAllItems: (newItems: RegulatoryWatchItem[]) => Promise<void>;
  addOrUpdateItem: (item: RegulatoryWatchItem, isEdit?: boolean) => Promise<void>;
  deleteItem: (id: number) => Promise<void>;
  quickUpdateStatus: (id: number, status: ComplianceState) => Promise<void>;
  resetToDefaults: () => Promise<void>;
  prepareDraftFromNews: (newsItem: NewsItem) => RegulatoryWatchItem;
}

const RegulatoryWatchContext = createContext<RegulatoryWatchContextType | undefined>(undefined);

function mapNewsItemToWatchDraft(newsItem: NewsItem, nextId: number): RegulatoryWatchItem {
  const titleLower = (newsItem.title || '').toLowerCase();
  const isLba = /lcb-ft|lab-ft|blanchiment|ctaf|cnlct|gel|sanction|terroris|ppe|pep/i.test(titleLower);
  const isData = /inpdp|données personnelles|protection des données/i.test(titleLower);
  const isJort = newsItem.source === 'JORT' || newsItem.flashType === 'JORT' || /\bjort\b/i.test(titleLower);

  const autorite =
    newsItem.flashType === 'CGA' || newsItem.source === 'CGA'
      ? 'CGA'
      : newsItem.flashType === 'CTAF' || newsItem.source === 'CTAF'
        ? 'CTAF'
        : isJort
          ? 'Présidence du Gouvernement / JORT'
          : /cnlct/i.test(titleLower)
            ? 'CNLCT'
            : newsItem.source || 'Veille Réglementaire';

  const typeTexte = /décret|decret/i.test(titleLower)
    ? 'Décret'
    : /arrêté|arrete/i.test(titleLower)
      ? 'Arrêté'
      : /circulaire/i.test(titleLower)
        ? 'Circulaire'
        : /règlement|avenant/i.test(titleLower)
          ? 'Règlement CGA'
          : /décision/i.test(titleLower)
            ? 'Décision'
            : /ligne.*directrice/i.test(titleLower)
              ? 'Lignes directrices'
              : 'Loi / Texte officiel';

  return {
    id: nextId,
    domaine: isLba ? 'LBA/FT/P' : isData ? 'Protection des Données' : 'Assurance Vie / Non-Vie',
    sousDomaine: isLba ? 'Sanctions / Vigilance' : isJort ? 'Parution JORT' : 'Réglementation sectorielle',
    typeTexte,
    referenceTexte: newsItem.title,
    dateTexte: newsItem.date || new Date().toISOString().split('T')[0],
    autorite,
    objet: newsItem.description || newsItem.title,
    articlesCles: newsItem.description || '',
    processus: isLba ? 'KYC / Filtrage / Conformité' : 'Direction Conformité / Juridique',
    obligation: 'Analyser l’applicabilité à la MAE Assurances et vérifier les impacts sur les procédures internes.',
    responsable: 'Direction Conformité',
    controleConformite: 'Analyse d’impact et revue documentaire',
    frequence: 'Continu',
    preuve: 'Note d’analyse d’impact, mise à jour procédure ou PV de contrôle',
    etatConformite: 'À déterminer',
    applicabilite: 'Oui',
    ecartConstat: '',
    actionCorrective: '',
    responsableAction: 'Conformité',
    echeance: '',
    statutAction: 'Non démarrée',
    source: `${newsItem.source}${newsItem.url ? ` — ${newsItem.openAccessUrl || newsItem.url}` : ''}`,
    sourceUrl: newsItem.openAccessUrl || newsItem.url || '',
    observations: `Importé depuis Intelligence Flux (${newsItem.date}).`,
    linkedDocumentIds: [],
    linkedControlRefs: [],
    updatedAt: new Date().toISOString(),
  };
}

export const RegulatoryWatchProvider = ({ children }: { children: ReactNode }) => {
  const { isLoaded } = useUser();
  const [items, setItems] = useState<RegulatoryWatchItem[]>(INITIAL_REGULATORY_WATCH_DATA);
  const [syncStatus, setSyncStatus] = useState<WatchSyncStatus>('loading');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const [pendingDraftItem, setPendingDraftItem] = useState<RegulatoryWatchItem | null>(null);

  // Charger d'abord le brouillon éventuel depuis sessionStorage
  useEffect(() => {
    try {
      const rawDraft = sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (rawDraft) {
        setPendingDraftItem(JSON.parse(rawDraft));
      }
    } catch {
      // ignorer
    }
  }, []);

  // Synchronisation initiale (localStorage -> Firestore temps réel)
  useEffect(() => {
    if (!isLoaded) return;

    let localFallback: RegulatoryWatchItem[] = INITIAL_REGULATORY_WATCH_DATA;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localFallback = parsed;
          setItems(parsed);
        }
      }
    } catch (e) {
      console.warn('[RegulatoryWatch] Erreur lecture localStorage:', e);
    }

    if (!isFirebaseConfigured || !db) {
      setSyncStatus('local');
      return;
    }

    let unsubscribe: (() => void) | undefined;
    (async () => {
      try {
        const { doc, onSnapshot, setDoc } = await import('firebase/firestore');
        const docRef = doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID);

        unsubscribe = onSnapshot(
          docRef,
          async (snap) => {
            if (snap.exists()) {
              const data = snap.data() as { items?: RegulatoryWatchItem[]; updatedAt?: string };
              if (Array.isArray(data.items) && data.items.length > 0) {
                setItems(data.items);
                setLastSyncAt(data.updatedAt || new Date().toISOString());
                setSyncStatus('firebase');
                try {
                  localStorage.setItem(STORAGE_KEY, JSON.stringify(data.items));
                } catch {}
                return;
              }
            }

            // Document absent ou vide dans Firestore : migrer automatiquement la base locale/initiale
            const nowIso = new Date().toISOString();
            await setDoc(docRef, { items: localFallback, updatedAt: nowIso }, { merge: true });
            setItems(localFallback);
            setLastSyncAt(nowIso);
            setSyncStatus('firebase');
          },
          (error) => {
            console.warn('[RegulatoryWatch] Erreur listener Firestore:', error);
            setSyncStatus('local');
          }
        );
      } catch (err) {
        console.warn('[RegulatoryWatch] Impossible d’initialiser Firestore:', err);
        setSyncStatus('local');
      }
    })();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [isLoaded]);

  const persistItems = useCallback(async (newItems: RegulatoryWatchItem[]) => {
    const nowIso = new Date().toISOString();
    setItems(newItems);
    setLastSyncAt(nowIso);

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(newItems));
    } catch (e) {
      console.warn('[RegulatoryWatch] Erreur écriture localStorage:', e);
    }

    if (isFirebaseConfigured && db) {
      try {
        const { doc, setDoc } = await import('firebase/firestore');
        // Nettoyer les valeurs undefined pour compatibilité stricte Firestore
        const sanitized = JSON.parse(JSON.stringify(newItems));
        await setDoc(
          doc(db, FIRESTORE_COLLECTION, FIRESTORE_DOC_ID),
          { items: sanitized, updatedAt: nowIso },
          { merge: true }
        );
        setSyncStatus('firebase');
      } catch (err) {
        console.error('[RegulatoryWatch] Erreur sauvegarde Firestore:', err);
      }
    }
  }, []);

  const addOrUpdateItem = useCallback(
    async (savedItem: RegulatoryWatchItem, isEdit?: boolean) => {
      const enriched = { ...savedItem, updatedAt: new Date().toISOString() };
      const exists = isEdit ?? items.some((i) => i.id === savedItem.id);
      const updated = exists
        ? items.map((i) => (i.id === savedItem.id ? enriched : i))
        : [...items, enriched];
      await persistItems(updated);
    },
    [items, persistItems]
  );

  const deleteItem = useCallback(
    async (id: number) => {
      const updated = items.filter((i) => i.id !== id);
      await persistItems(updated);
    },
    [items, persistItems]
  );

  const quickUpdateStatus = useCallback(
    async (id: number, status: ComplianceState) => {
      const nowIso = new Date().toISOString();
      const updated = items.map((item) =>
        item.id === id ? { ...item, etatConformite: status, updatedAt: nowIso } : item
      );
      await persistItems(updated);
    },
    [items, persistItems]
  );

  const resetToDefaults = useCallback(async () => {
    await persistItems(INITIAL_REGULATORY_WATCH_DATA);
  }, [persistItems]);

  const prepareDraftFromNews = useCallback(
    (newsItem: NewsItem) => {
      const nextId = items.length > 0 ? Math.max(...items.map((i) => i.id)) + 1 : 1;
      const draft = mapNewsItemToWatchDraft(newsItem, nextId);
      setPendingDraftItem(draft);
      try {
        sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
      } catch {}
      return draft;
    },
    [items]
  );

  const clearPendingDraft = useCallback(() => {
    setPendingDraftItem(null);
    try {
      sessionStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {}
  }, []);

  return (
    <RegulatoryWatchContext.Provider
      value={{
        items,
        syncStatus,
        lastSyncAt,
        pendingDraftItem,
        clearPendingDraft,
        saveAllItems: persistItems,
        addOrUpdateItem,
        deleteItem,
        quickUpdateStatus,
        resetToDefaults,
        prepareDraftFromNews,
      }}
    >
      {children}
    </RegulatoryWatchContext.Provider>
  );
};

export const useRegulatoryWatch = () => {
  const ctx = useContext(RegulatoryWatchContext);
  if (!ctx) {
    throw new Error('useRegulatoryWatch must be used within a RegulatoryWatchProvider');
  }
  return ctx;
};
