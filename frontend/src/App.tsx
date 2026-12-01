import React, { useCallback, useState } from 'react';
import { Alert, Snackbar } from '@mui/material';
import { analyzeRoutes } from './api/routingApi';
import { RouteMap } from './components/RouteMap';
import { Sidebar } from './components/Sidebar';
import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse } from './types/routing';

export default function App() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyzeRoutesResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [toastOpen, setToastOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const handleCloseToast = (
    _event?: React.SyntheticEvent | Event | null,
    reason?: string
  ) => {
    if (reason === 'clickaway') return;
    setToastOpen(false);
  };

  const handleResetResults = useCallback(() => {
    setData(null);
    setSelectedRouteId(null);
    setError(null);
    setToastOpen(false);
  }, []);

  const handleAnalyze = useCallback(async (payload: AnalyzeRoutesRequest) => {
    setLoading(true);
    setData(null);
    setSelectedRouteId(null);
    setError(null);
    setToastOpen(false);
    try {
      const result = await analyzeRoutes(payload);
      setData(result);
      const recommended = result.routes.find((r) => r.is_recommended) || result.routes[0];
      setSelectedRouteId(recommended?.id || null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected error occurred.';
      setError(message);
      setToastMessage(message);
      setToastOpen(true);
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
        onInputsChanged={handleResetResults}
        onSubmit={handleAnalyze}
      />
      <RouteMap
        data={data}
        selectedRouteId={selectedRouteId}
        onSelectRoute={setSelectedRouteId}
      />

      <Snackbar
        open={toastOpen}
        autoHideDuration={6000}
        onClose={handleCloseToast}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
      >
        <Alert
          onClose={handleCloseToast}
          severity="error"
          variant="filled"
          sx={{ width: '100%', maxWidth: 460 }}
        >
          {toastMessage}
        </Alert>
      </Snackbar>
    </div>
  );
}
