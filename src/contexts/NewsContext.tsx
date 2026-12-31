
'use client';

import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useCallback } from 'react';
import type { NewsItem, NewsFeedDiagnostics } from '@/types/compliance';
import { fetchComplianceNewsWithDiagnostics } from '@/ai/flows/news-flow';
import {
  JORT_RETENTION_DAYS,
  isTakafulOnlyInsuranceText,
  isWithinJortRetentionWindow,
} from '@/lib/compliance-text-filters';
import { useUser } from './UserContext';

interface NewsContextType {
  news: NewsItem[];
  loading: boolean;
  diagnostics: NewsFeedDiagnostics | null;
  refetchNews: () => Promise<NewsFeedDiagnostics | null>;
  dismissNewsItem: (id: string) => void;
}

const NewsContext = createContext<NewsContextType | undefined>(undefined);

const NEWS_AUTO_REFRESH_INTERVAL_MS = 60 * 60 * 1000;
const DISMISSED_NEWS_STORAGE_KEY = 'mae_dismissed_news_ids_v1';
const RETAINED_JORT_STORAGE_KEY = 'mae_retained_jort_items_v3';

function getItemFullTextForFilter(item: NewsItem): string {
  return [
    item.title,
    item.description,
    item.originalTitle,
    item.originalDescription,
    item.jortMeta?.sectionHeading,
    ...(item.jortMeta?.keyClauses || []),
  ]
    .filter(Boolean)
    .join(' ');
}

function getJortCanonicalKey(item: NewsItem): string {
  if (item.jortMeta) {
    const art = item.jortMeta.articleNumber ?? item.id;
    return `${item.jortMeta.year}:${item.jortMeta.issue}:p${item.jortMeta.page}:a${art}`;
  }
  return item.id;
}

function filterValidRetainedJortItems(items: NewsItem[], nowMs: number): NewsItem[] {
  return items.filter(
    (item) =>
      item?.source === 'JORT' &&
      isWithinJortRetentionWindow(item.date, nowMs, JORT_RETENTION_DAYS) &&
      !isTakafulOnlyInsuranceText(getItemFullTextForFilter(item))
  );
}

function readStoredDismissedIds(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(DISMISSED_NEWS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeStoredDismissedIds(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DISMISSED_NEWS_STORAGE_KEY, JSON.stringify(ids.slice(-500)));
  } catch {
    // Ignorer les erreurs de quota localStorage
  }
}

function readStoredRetainedJortItems(): NewsItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RETAINED_JORT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return filterValidRetainedJortItems(parsed as NewsItem[], Date.now());
  } catch {
    return [];
  }
}

function writeStoredRetainedJortItems(items: NewsItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    const valid = filterValidRetainedJortItems(items, Date.now()).slice(0, 60);
    window.localStorage.setItem(RETAINED_JORT_STORAGE_KEY, JSON.stringify(valid));
  } catch {
    // Ignorer les erreurs de quota localStorage
  }
}

function mergeNewsWithRetainedJort(freshItems: NewsItem[], storedJortItems: NewsItem[]): {
  mergedAll: NewsItem[];
  retainedJort: NewsItem[];
} {
  const nowMs = Date.now();
  const cleanFresh = freshItems.filter(
    (item) =>
      !isTakafulOnlyInsuranceText(getItemFullTextForFilter(item)) &&
      (item.source !== 'JORT' || isWithinJortRetentionWindow(item.date, nowMs, JORT_RETENTION_DAYS))
  );

  const freshJort = cleanFresh.filter((item) => item.source === 'JORT');
  const freshOther = cleanFresh.filter((item) => item.source !== 'JORT');
  const jortByKey = new Map<string, NewsItem>();

  const freshDateByIssue = new Map<string, string>();
  for (const item of freshJort) {
    jortByKey.set(getJortCanonicalKey(item), item);
    if (item.jortMeta && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
      freshDateByIssue.set(`${item.jortMeta.year}:${item.jortMeta.issue}`, item.date);
    }
  }

  for (const oldItem of filterValidRetainedJortItems(storedJortItems, nowMs)) {
    const key = getJortCanonicalKey(oldItem);
    const issueKey = oldItem.jortMeta ? `${oldItem.jortMeta.year}:${oldItem.jortMeta.issue}` : '';
    const syncedDate = issueKey ? freshDateByIssue.get(issueKey) : undefined;
    const candidateOld = syncedDate && syncedDate !== oldItem.date ? { ...oldItem, date: syncedDate } : oldItem;
    if (!isWithinJortRetentionWindow(candidateOld.date, nowMs, JORT_RETENTION_DAYS)) continue;
    if (!jortByKey.has(key) && !freshJort.some((f) => f.id === candidateOld.id)) {
      jortByKey.set(key, candidateOld);
    }
  }

  const mergedJort = Array.from(jortByKey.values()).sort((a, b) => {
    const dateDiff = (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0);
    if (dateDiff !== 0) return dateDiff;
    if (a.source === 'JORT' && b.source === 'JORT') {
      const yearDiff = (b.jortMeta?.year || 0) - (a.jortMeta?.year || 0);
      if (yearDiff !== 0) return yearDiff;
      const issueDiff = Number(b.jortMeta?.issue || 0) - Number(a.jortMeta?.issue || 0);
      if (issueDiff !== 0) return issueDiff;
    }
    return (b.score || 0) - (a.score || 0);
  });

  return {
    mergedAll: [...mergedJort, ...freshOther],
    retainedJort: mergedJort,
  };
}

export const NewsProvider = ({ children }: { children: ReactNode }) => {
  const [allNews, setAllNews] = useState<NewsItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<NewsFeedDiagnostics | null>(null);
  const [dismissedNewsIds, setDismissedNewsIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { isLoaded } = useUser();
  const hasFetched = useRef(false);

  const isFetching = useRef(false);
  const lastFetchedAt = useRef(0);

  useEffect(() => {
    setDismissedNewsIds(readStoredDismissedIds());
    const storedJort = readStoredRetainedJortItems();
    if (storedJort.length > 0) {
      setAllNews((prev) => (prev.length === 0 ? storedJort : prev));
    }
  }, []);

  const loadNews = useCallback(async (
    force = false,
    options: { showLoading?: boolean } = {}
  ): Promise<NewsFeedDiagnostics | null> => {
    if ((hasFetched.current && !force) || isFetching.current) return null;

    isFetching.current = true;
    hasFetched.current = true;
    lastFetchedAt.current = Date.now();
    const showLoading = options.showLoading !== false;
    if (showLoading) setLoading(true);
    try {
      const { items, diagnostics: diag } = await fetchComplianceNewsWithDiagnostics();
      const storedJort = readStoredRetainedJortItems();
      const { mergedAll, retainedJort } = mergeNewsWithRetainedJort(items, storedJort);
      writeStoredRetainedJortItems(retainedJort);
      setAllNews(mergedAll);
      setDiagnostics(diag);
      return diag;
    } catch (error) {
      console.error("Failed to fetch compliance news:", error);
      // Conserver les éditions JORT non expirées déjà en mémoire/stockage local si la collecte échoue.
      const storedJort = readStoredRetainedJortItems();
      if (showLoading) {
        setAllNews((prev) => (prev.length > 0 ? prev : storedJort));
      }
      return null;
    } finally {
      isFetching.current = false;
      lastFetchedAt.current = Date.now();
      if (showLoading) setLoading(false);
    }
  }, []);

  const refetchNews = useCallback(async (): Promise<NewsFeedDiagnostics | null> => {
    return await loadNews(true);
  }, [loadNews]);
  
  useEffect(() => {
    if (!isLoaded || hasFetched.current) {
      return;
    }
    loadNews();
  }, [isLoaded, loadNews]);

  // Vérifier les sources, dont le JORT, à intervalles réguliers pendant que l'application est ouverte.
  useEffect(() => {
    if (!isLoaded) return;

    const refreshIfDue = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFetchedAt.current < NEWS_AUTO_REFRESH_INTERVAL_MS) return;
      void loadNews(true, { showLoading: false });
    };

    const intervalId = window.setInterval(refreshIfDue, NEWS_AUTO_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfDue);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
  }, [isLoaded, loadNews]);

  const dismissNewsItem = (id: string) => {
    setDismissedNewsIds((prev) => {
      const next = prev.includes(id) ? prev : [...prev, id];
      writeStoredDismissedIds(next);
      return next;
    });
  };

  const nowMs = Date.now();
  const visibleNews = allNews.filter((item) => {
    if (dismissedNewsIds.includes(item.id)) return false;
    if (item.source === 'JORT' && !isWithinJortRetentionWindow(item.date, nowMs, JORT_RETENTION_DAYS)) {
      return false;
    }
    if (isTakafulOnlyInsuranceText(getItemFullTextForFilter(item))) return false;
    return true;
  });

  return (
    <NewsContext.Provider value={{ news: visibleNews, loading, diagnostics, refetchNews, dismissNewsItem }}>
      {children}
    </NewsContext.Provider>
  );
};

export const useNews = () => {
  const context = useContext(NewsContext);
  if (context === undefined) {
    throw new Error('useNews must be used within a NewsProvider');
  }
  return context;
};
