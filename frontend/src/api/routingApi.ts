import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse } from '../types/routing';

const API_BASE = import.meta.env.VITE_API_BASE_URL;

export interface PlaceSuggestion {
  label: string;
  lat: number;
  lon: number;
}

export async function analyzeRoutes(
  payload: AnalyzeRoutesRequest
): Promise<AnalyzeRoutesResponse> {
  const response = await fetch(`${API_BASE}/api/analyze-routes/`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Failed to analyze truck routes.');
  }
  return data as AnalyzeRoutesResponse;
}

export async function suggestPlaces(
  query: string,
  signal?: AbortSignal
): Promise<PlaceSuggestion[]> {
  if (query.trim().length < 3) return [];
  const response = await fetch(
    `${API_BASE}/api/suggest-places/?q=${encodeURIComponent(query.trim())}`,
    { signal }
  );
  if (!response.ok) return [];
  const data = await response.json();
  return (data.suggestions || []) as PlaceSuggestion[];
}
