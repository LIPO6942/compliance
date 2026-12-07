export type { CnlctSanctionEntry } from '@/lib/cnlctExcelParser';

export interface CnlctSyncResult {
  success: boolean;
  publishedDate?: string;
  sourceUrl?: string;
  updateUrl?: string | null;
  arabicSourceUrl?: string;
  unXmlUrl?: string;
  base64Excel?: string;
  usedFallbackUrl?: boolean;
  error?: string;
}
