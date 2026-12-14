
'use client';

import React, { createContext, useContext, useState, ReactNode, useEffect, useRef, useCallback } from 'react';
import type { NewsItem, NewsFeedDiagnostics } from '@/types/compliance';
import { fetchComplianceNewsWithDiagnostics } from '@/ai/flows/news-flow';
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

export const NewsProvider = ({ children }: { children: ReactNode }) => {
  const [allNews, setAllNews] = useState<NewsItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<NewsFeedDiagnostics | null>(null);
  const [dismissedNewsIds, setDismissedNewsIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { isLoaded } = useUser();
  const hasFetched = useRef(false);

  const isFetching = useRef(false);
  const lastFetchedAt = useRef(0);

  const loadNews = useCallback(async (
    force = false,
    options: { clearDismissed?: boolean; showLoading?: boolean } = {}
  ): Promise<NewsFeedDiagnostics | null> => {
    if ((hasFetched.current && !force) || isFetching.current) return null;

    isFetching.current = true;
    hasFetched.current = true;
    lastFetchedAt.current = Date.now();
    const showLoading = options.showLoading !== false;
    if (showLoading) setLoading(true);
    try {
      const { items, diagnostics: diag } = await fetchComplianceNewsWithDiagnostics();
      setAllNews(items);
      setDiagnostics(diag);
      if (options.clearDismissed !== false) setDismissedNewsIds([]);
      return diag;
    } catch (error) {
      console.error("Failed to fetch compliance news:", error);
      // Une actualisation périodique échouée ne doit pas effacer le dernier flux utilisable.
      if (showLoading) setAllNews([]);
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
      void loadNews(true, { clearDismissed: false, showLoading: false });
    };

    const intervalId = window.setInterval(refreshIfDue, NEWS_AUTO_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', refreshIfDue);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshIfDue);
    };
  }, [isLoaded, loadNews]);

  const dismissNewsItem = (id: string) => {
    setDismissedNewsIds(prev => [...prev, id]);
  };

  const visibleNews = allNews.filter(item => !dismissedNewsIds.includes(item.id));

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
