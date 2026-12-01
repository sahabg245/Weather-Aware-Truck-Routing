import React, { useCallback, useRef, useState } from 'react';
import { Alert, Box, Chip, IconButton, Snackbar, Stack, Typography } from '@mui/material';
import { ChevronDown, ChevronUp, Menu, Truck, X } from 'lucide-react';
import { analyzeRoutes } from './api/routingApi';
import { RouteComparisonPanel } from './components/RouteComparisonPanel';
import { RouteMap } from './components/RouteMap';
import { TripFormPanel, type TripFormValues } from './components/TripFormPanel';
import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse, Checkpoint } from './types/routing';

function defaultDepartureLocal(): string {
  const now = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`;
}

export default function App() {
  const [formValues, setFormValues] = useState<TripFormValues>({
    origin: 'Chicago, IL, United States',
    destination: 'Indianapolis, IN, United States',
    departureLocal: defaultDepartureLocal(),
    loadWeight: '42000',
    intervalMiles: 25,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AnalyzeRoutesResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [focusedCheckpoint, setFocusedCheckpoint] = useState<Checkpoint | null>(null);
  const [mobileCollapsed, setMobileCollapsed] = useState(false);
  const [toastOpen, setToastOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const mapAreaRef = useRef<HTMLElement | null>(null);

  const handleCloseToast = (
    _event?: React.SyntheticEvent | Event | null,
    reason?: string
  ) => {
    if (reason === 'clickaway') return;
    setToastOpen(false);
  };

  const handleFormValuesChange = useCallback((next: TripFormValues) => {
    setFormValues(next);
    setData(null);
    setSelectedRouteId(null);
    setFocusedCheckpoint(null);
    setError(null);
    setToastOpen(false);
  }, []);

  const handleAnalyze = useCallback(async (payload: AnalyzeRoutesRequest) => {
    setLoading(true);
    setData(null);
    setSelectedRouteId(null);
    setFocusedCheckpoint(null);
    setError(null);
    setToastOpen(false);
    try {
      const result = await analyzeRoutes(payload);
      setData(result);
      const recommended = result.routes.find((r) => r.is_recommended) || result.routes[0];
      setSelectedRouteId(recommended?.id || null);
      setMobileCollapsed(true);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected error occurred.';
      setError(message);
      setToastMessage(message);
      setToastOpen(true);
      setMobileCollapsed(false);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSelectRoute = useCallback((routeId: string) => {
    setSelectedRouteId(routeId);
    setFocusedCheckpoint(null);
  }, []);

  const handleSelectCheckpoint = useCallback((checkpoint: Checkpoint) => {
    setFocusedCheckpoint(checkpoint);
    if (window.innerWidth <= 900) {
      mapAreaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  return (
    <div className="app-root">
      <header className="top-header">
        <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center', minWidth: 0 }}>
          <div className="brand-badge">
            <Truck size={18} />
          </div>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              variant="subtitle1"
              sx={{
                fontWeight: 700,
                lineHeight: 1.15,
                color: '#0f172a',
                fontSize: { xs: 14.5, sm: 16 },
              }}
            >
              Weather-Aware Truck Routing
            </Typography>
            <Typography
              variant="caption"
              sx={{
                display: { xs: 'none', sm: 'block' },
                color: '#64748b',
                letterSpacing: '0.06em',
                fontSize: 10,
                fontWeight: 600,
              }}
            >
              SAFER COMMERCIAL ROUTE PLANNER
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <div className="status-pill desktop-only">
            <span
              className="status-dot"
              style={{ backgroundColor: loading ? '#eab308' : '#16a34a' }}
            />
            <span>{loading ? 'Analyzing routes & weather...' : 'Live weather & truck routing'}</span>
          </div>

          <IconButton
            aria-label={mobileCollapsed ? 'Expand trip planner' : 'Collapse trip planner'}
            onClick={() => setMobileCollapsed((prev) => !prev)}
            sx={{ display: { xs: 'inline-flex', md: 'none' }, color: '#0f172a' }}
          >
            {mobileCollapsed ? <Menu size={20} /> : <X size={20} />}
          </IconButton>
        </Stack>
      </header>

      <div
        className="mobile-trip-bar"
        onClick={() => setMobileCollapsed((prev) => !prev)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') setMobileCollapsed((prev) => !prev);
        }}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            variant="caption"
            sx={{ color: '#0d7a53', fontWeight: 700, display: 'block', fontSize: 10.5 }}
          >
            {mobileCollapsed ? 'TAP TO EDIT TRIP' : 'TRIP PLANNER OPEN'}
          </Typography>
          <Typography
            variant="body2"
            sx={{
              fontWeight: 600,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {formValues.origin || 'Origin'} &rarr; {formValues.destination || 'Destination'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexShrink: 0 }}>
          <Chip
            label={`${Number(formValues.loadWeight || 0).toLocaleString()} lb · ${formValues.intervalMiles} mi`}
            size="small"
            sx={{ bgcolor: '#ecfdf5', color: '#065f46', fontWeight: 600, fontSize: 11 }}
          />
          {mobileCollapsed ? <ChevronDown size={18} /> : <ChevronUp size={18} />}
        </Stack>
      </div>

      <main className="workspace-grid">
        <TripFormPanel
          values={formValues}
          loading={loading}
          error={error}
          mobileCollapsed={mobileCollapsed}
          onChangeValues={handleFormValuesChange}
          onSubmit={handleAnalyze}
        />

        <RouteMap
          sectionRef={mapAreaRef}
          data={data}
          selectedRouteId={selectedRouteId}
          focusedCheckpoint={focusedCheckpoint}
          originInput={formValues.origin}
          destinationInput={formValues.destination}
          departureLocal={formValues.departureLocal}
          onSelectRoute={handleSelectRoute}
        />

        <RouteComparisonPanel
          loading={loading}
          data={data}
          selectedRouteId={selectedRouteId}
          onSelectRoute={handleSelectRoute}
          onSelectCheckpoint={handleSelectCheckpoint}
        />
      </main>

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
