import { useCallback, useState } from 'react';
import { analyzeRoutes } from './api/routingApi';
import { RouteMap } from './components/RouteMap';
import { Sidebar } from './components/Sidebar';
import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse } from './types/routing';

export default function App() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyzeRoutesResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);

  const handleAnalyze = useCallback(async (payload: AnalyzeRoutesRequest) => {
    setLoading(true);
    setError(null);
    try {
      const result = await analyzeRoutes(payload);
      setData(result);
      const recommended = result.routes.find((r) => r.is_recommended) || result.routes[0];
      setSelectedRouteId(recommended?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unexpected error occurred.');
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <div className="app-shell">
      <Sidebar
        loading={loading}
        error={error}
        data={data}
        selectedRouteId={selectedRouteId}
        onSelectRoute={setSelectedRouteId}
        onSubmit={handleAnalyze}
      />
      <RouteMap
        data={data}
        selectedRouteId={selectedRouteId}
        onSelectRoute={setSelectedRouteId}
      />
    </div>
  );
}
