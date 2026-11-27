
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

export const NewsProvider = ({ children }: { children: ReactNode }) => {
  const [allNews, setAllNews] = useState<NewsItem[]>([]);
  const [diagnostics, setDiagnostics] = useState<NewsFeedDiagnostics | null>(null);
  const [dismissedNewsIds, setDismissedNewsIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const { isLoaded } = useUser();
  const hasFetched = useRef(false);

  const loadNews = useCallback(async (force = false): Promise<NewsFeedDiagnostics | null> => {
    if (hasFetched.current && !force) return null;

    hasFetched.current = true;
    setLoading(true);
    try {
      const { items, diagnostics: diag } = await fetchComplianceNewsWithDiagnostics();
      setAllNews(items);
      setDiagnostics(diag);
      setDismissedNewsIds([]); // Reset dismissed items on new fetch
      return diag;
    } catch (error) {
      console.error("Failed to fetch compliance news:", error);
      setAllNews([]);
      return null;
    } finally {
      setLoading(false);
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
