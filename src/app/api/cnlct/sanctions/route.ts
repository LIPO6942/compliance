import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const CNLCT_PAGE_FR = 'https://www.cnlct.tn/fr/?page_id=1684';
const CNLCT_PAGE_AR = 'https://www.cnlct.tn/?page_id=2559';
const UN_XML_URL = 'https://scsanctions.un.org/resources/xml/fr/consolidated.xml';
const FALLBACK_FR_XLSX_URL =
  'https://www.cnlct.tn/fr/wp-content/uploads/2026/11/05__11_2026fr-1.xlsx';

async function fetchWithTimeout(url: string, timeoutMs: number, accept: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: accept,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Télécharge le dernier fichier Excel officiel du CNLCT côté serveur et le renvoie en Base64
 * pour parsing fiable côté client (évite les erreurs RSC/Server Actions et problèmes CORS).
 */
export async function GET() {
  let fullListUrl = FALLBACK_FR_XLSX_URL;
  let majUrl: string | null = null;
  let usedFallbackUrl = false;

  try {
    try {
      const pageRes = await fetchWithTimeout(
        CNLCT_PAGE_FR,
        7500,
        'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      );
      if (pageRes.ok) {
        const html = await pageRes.text();
        const xlsxRegex = /href=["']([^"']+\.xlsx)["']/gi;
        const xlsxUrls: string[] = [];
        let match: RegExpExecArray | null;
        while ((match = xlsxRegex.exec(html)) !== null) {
          const rawUrl = match[1].trim();
          const absUrl = rawUrl.startsWith('http')
            ? rawUrl
            : rawUrl.startsWith('/')
              ? `https://www.cnlct.tn${rawUrl}`
              : `https://www.cnlct.tn/fr/${rawUrl}`;
          xlsxUrls.push(absUrl);
        }
        if (xlsxUrls.length > 0) {
          fullListUrl =
            xlsxUrls.find((u) => /fr/i.test(u) && !/maj|supp/i.test(u)) || xlsxUrls[0];
          majUrl = xlsxUrls.find((u) => /maj/i.test(u)) || null;
        } else {
          usedFallbackUrl = true;
        }
      } else {
        usedFallbackUrl = true;
      }
    } catch {
      usedFallbackUrl = true;
    }

    const dateMatch = fullListUrl.match(/(\d{1,2})[_\-]+(\d{1,2})[_\-]+(\d{4})/);
    const publishedDate = dateMatch
      ? `${dateMatch[1]}/${dateMatch[2]}/${dateMatch[3]}`
      : '05/11/2026';

    const excelRes = await fetchWithTimeout(
      fullListUrl,
      8500,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/octet-stream,*/*'
    );

    if (!excelRes.ok) {
      return NextResponse.json({
        success: false,
        sourceUrl: fullListUrl,
        arabicSourceUrl: CNLCT_PAGE_AR,
        unXmlUrl: UN_XML_URL,
        error: `Le serveur CNLCT a répondu avec le statut HTTP ${excelRes.status}. Vous pouvez importer le fichier .xlsx manuellement.`,
      });
    }

    const arrayBuffer = await excelRes.arrayBuffer();
    if (!arrayBuffer || arrayBuffer.byteLength < 100) {
      return NextResponse.json({
        success: false,
        sourceUrl: fullListUrl,
        arabicSourceUrl: CNLCT_PAGE_AR,
        unXmlUrl: UN_XML_URL,
        error: 'Le fichier Excel renvoyé par cnlct.tn semble vide ou corrompu.',
      });
    }

    const base64Excel = Buffer.from(arrayBuffer).toString('base64');

    return NextResponse.json({
      success: true,
      base64Excel,
      publishedDate,
      sourceUrl: fullListUrl,
      updateUrl: majUrl,
      arabicSourceUrl: CNLCT_PAGE_AR,
      unXmlUrl: UN_XML_URL,
      usedFallbackUrl,
    });
  } catch (error: any) {
    const isAbort = error?.name === 'AbortError';
    return NextResponse.json({
      success: false,
      sourceUrl: CNLCT_PAGE_FR,
      arabicSourceUrl: CNLCT_PAGE_AR,
      unXmlUrl: UN_XML_URL,
      error: isAbort
        ? 'Délai dépassé lors de la connexion au portail cnlct.tn. Utilisez « Importer .xlsx » en local.'
        : error?.message || 'Impossible de joindre cnlct.tn depuis le serveur.',
    });
  }
}
