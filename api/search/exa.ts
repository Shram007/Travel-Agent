/**
 * api/search/exa.ts
 * Exa-powered searches for the agent's tools: things to do, hotels, flights
 * and general travel questions, grounded in live web pages.
 */

import type { SearchBackend } from '../../shared/tools.js';
import type { SearchResult } from '../../shared/types.js';

const EXA_URL = 'https://api.exa.ai/search';
const TIMEOUT_MS = 15_000;

function exaKey(): string | undefined {
  const key = process.env.EXA_API_KEY?.trim();
  return key && key !== 'MY_EXA_API_KEY' ? key : undefined;
}

export function isSearchConfigured(): boolean {
  return exaKey() !== undefined;
}

interface ExaResponse {
  results?: { title?: string | null; url?: string; highlights?: string[] }[];
  costDollars?: { total?: number };
}

export function createExaSearch(fetcher: typeof fetch = fetch): SearchBackend {
  async function search(query: string, numResults: number, maxCharacters: number): Promise<SearchResult> {
    const key = exaKey();
    if (!key) throw new Error('web search is not set up on this server. Answer from what you know and say so.');

    const response = await fetcher(EXA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ query, type: 'auto', numResults, contents: { highlights: { maxCharacters } } }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`Exa returned ${response.status}`);
      throw new Error(`the search service returned an error (${response.status}).`);
    }

    const data = (await response.json()) as ExaResponse;
    const results = data.results ?? [];
    return {
      highlights: results.flatMap((r) => r.highlights ?? []),
      sources: results
        .filter((r): r is typeof r & { url: string } => /^https?:\/\//.test(r.url ?? ''))
        .map((r) => ({ title: r.title || new URL(r.url).hostname, url: r.url })),
      costUsd: data.costDollars?.total ?? 0,
    };
  }

  return {
    activities: (city, country) => search(`Best things to do in ${city}, ${country}: travel guide, highlights, activities, food`, 5, 500),
    hotels: (city, country) => search(`Best hotels to stay in ${city}, ${country}: top-rated accommodation and prices`, 5, 400),
    flights: (origin, city, country) => search(`Flights from ${origin} to ${city}, ${country}: airlines, round-trip prices, flight time`, 4, 400),
    general: (query) => search(query, 6, 500),
  };
}
