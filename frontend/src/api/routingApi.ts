import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse } from '../types/routing';

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000';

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

  let data: AnalyzeRoutesResponse & { error?: string };
  try {
    data = await response.json();
  } catch {
    throw new Error(`Server error (${response.status}). Please try again.`);
  }

  if (!response.ok) {
    throw new Error(data.error || 'Failed to analyze truck routes.');
  }
  return data;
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
  if (!response.ok) {
    throw new Error('Failed to fetch place suggestions.');
  }
  const data = await response.json();
  return (data.suggestions || []) as PlaceSuggestion[];
}
