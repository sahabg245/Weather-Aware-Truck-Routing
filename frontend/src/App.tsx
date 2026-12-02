import { useCallback, useRef, useState } from 'react';
import { Box, Chip, Stack, Typography } from '@mui/material';
import { ChevronDown, ChevronUp, Truck } from 'lucide-react';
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
  const [tripPanelOpen, setTripPanelOpen] = useState(true);
  const [routesPanelOpen, setRoutesPanelOpen] = useState(false);

  const mapAreaRef = useRef<HTMLElement | null>(null);

  const handleFormValuesChange = useCallback((next: TripFormValues) => {
    setFormValues(next);
    setData(null);
    setSelectedRouteId(null);
    setFocusedCheckpoint(null);
    setError(null);
    
  }, []);

  const handleAnalyze = useCallback(async (payload: AnalyzeRoutesRequest) => {
    setTripPanelOpen(false);
    setRoutesPanelOpen(true);
    setLoading(true);
    setData(null);
    setSelectedRouteId(null);
    setFocusedCheckpoint(null);
    setError(null);
    try {
      const result = await analyzeRoutes(payload);
      setData(result);
      const recommended = result.routes.find((r) => r.is_recommended) || result.routes[0];
      setSelectedRouteId(recommended?.id || null);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected error occurred.';
      setError(message);
      setTripPanelOpen(true);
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

        </Stack>
      </header>

      <button
        type="button"
        className="mobile-trip-bar"
        onClick={() => setTripPanelOpen((prev) => !prev)}
        aria-expanded={tripPanelOpen}
        aria-label={`${tripPanelOpen ? 'Collapse' : 'Expand'} trip planner`}
      >
        <Box sx={{ minWidth: 0 }}>
          <Typography
            variant="caption"
            sx={{ color: '#0d7a53', fontWeight: 700, display: 'block', fontSize: 10.5 }}
          >
            {tripPanelOpen ? 'TRIP PLANNER OPEN' : 'TAP TO EDIT TRIP'}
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
          {tripPanelOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </Stack>
      </button>

      <main
        className={`workspace-grid${tripPanelOpen ? '' : ' trip-panel-closed'}${
          routesPanelOpen ? '' : ' routes-panel-closed'
        }`}
      >
        {tripPanelOpen && (
          <TripFormPanel
            values={formValues}
            loading={loading}
            error={error}
            onChangeValues={handleFormValuesChange}
            onSubmit={handleAnalyze}
            onCollapse={() => setTripPanelOpen(false)}
          />
        )}

        <RouteMap
          sectionRef={mapAreaRef}
          data={data}
          selectedRouteId={selectedRouteId}
          focusedCheckpoint={focusedCheckpoint}
          originInput={formValues.origin}
          destinationInput={formValues.destination}
          departureLocal={formValues.departureLocal}
          onSelectRoute={handleSelectRoute}
          tripPanelOpen={tripPanelOpen}
          routesPanelOpen={routesPanelOpen}
          onOpenTripPanel={() => setTripPanelOpen(true)}
          onOpenRoutesPanel={() => setRoutesPanelOpen(true)}
        />

        {routesPanelOpen && (
          <RouteComparisonPanel
            loading={loading}
            data={data}
            selectedRouteId={selectedRouteId}
            onSelectRoute={handleSelectRoute}
            onSelectCheckpoint={handleSelectCheckpoint}
            onCollapse={() => setRoutesPanelOpen(false)}
          />
        )}
      </main>

    </div>
  );
}
