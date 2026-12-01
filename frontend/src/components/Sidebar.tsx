import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Divider,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { AlertTriangle, Clock, MapPin, Navigation, Truck } from 'lucide-react';
import { suggestPlaces } from '../api/routingApi';
import type { AnalyzeRoutesRequest, AnalyzeRoutesResponse, RouteOption } from '../types/routing';

interface SidebarProps {
  loading: boolean;
  error: string | null;
  data: AnalyzeRoutesResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  onInputsChanged: () => void;
  onSubmit: (payload: AnalyzeRoutesRequest) => void;
}

interface LocationFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
}

// Session-level query cache so re-typing or backspacing doesn't re-hit the API
const sessionSuggestionCache = new Map<string, string[]>();

const LocationAutocomplete: React.FC<LocationFieldProps> = ({
  label,
  placeholder,
  value,
  onChange,
}) => {
  const [options, setOptions] = useState<string[]>([]);
  const [fetching, setFetching] = useState(false);
  const userTypedRef = useRef(false);

  useEffect(() => {
    if (!userTypedRef.current) return;
    const trimmed = value.trim();
    const lower = trimmed.toLowerCase();
    if (trimmed.length < 3 || sessionSuggestionCache.has(lower)) {
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setFetching(true);
      try {
        const results = await suggestPlaces(trimmed, controller.signal);
        const labels = results.map((r) => r.label);
        sessionSuggestionCache.set(lower, labels);
        setOptions(labels);
      } catch {
        // Ignore aborted requests
      } finally {
        setFetching(false);
      }
    }, 500);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value]);

  return (
    <Autocomplete
      freeSolo
      options={options}
      filterOptions={(x) => x}
      loading={fetching}
      inputValue={value}
      onInputChange={(_, newInputValue, reason) => {
        userTypedRef.current = reason === 'input';
        const lower = newInputValue.trim().toLowerCase();
        if (lower.length < 3) {
          setOptions([]);
        } else if (sessionSuggestionCache.has(lower)) {
          setOptions(sessionSuggestionCache.get(lower) || []);
        }
        onChange(newInputValue);
      }}
      onChange={(_, newValue) => {
        userTypedRef.current = false;
        if (typeof newValue === 'string') onChange(newValue);
      }}
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          size="small"
          fullWidth
          required
          placeholder={placeholder}
        />
      )}
    />
  );
};

function defaultDepartureLocal(): string {
  const now = new Date(Date.now() + 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}`;
}

function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

export const Sidebar: React.FC<SidebarProps> = ({
  loading,
  error,
  data,
  selectedRouteId,
  onSelectRoute,
  onInputsChanged,
  onSubmit,
}) => {
  const [origin, setOrigin] = useState('Chicago, IL, United States');
  const [destination, setDestination] = useState('Indianapolis, IN, United States');
  const [departureLocal, setDepartureLocal] = useState(defaultDepartureLocal);
  const [loadWeight, setLoadWeight] = useState('42000');
  const [intervalMiles, setIntervalMiles] = useState<10 | 25 | 50>(25);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isoTime = new Date(departureLocal).toISOString();
    onSubmit({
      origin,
      destination,
      departure_time: isoTime,
      load_weight: Number(loadWeight) || 0,
      interval_miles: intervalMiles,
    });
  };

  const recommendedRoute = data?.routes.find((r) => r.is_recommended);

  return (
    <aside className="sidebar-panel">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
        <Truck size={22} color="#0c3b46" />
        <Typography variant="h6" sx={{ fontWeight: 700, color: '#0c3b46' }}>
          Weather-Aware Truck Routing
        </Typography>
      </Stack>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        Safest route balancing wind, rain &amp; snow risk, load weight &amp; travel time
      </Typography>

      <Box component="form" onSubmit={handleFormSubmit}>
        <Stack spacing={1.5}>
          <LocationAutocomplete
            label="Origin"
            placeholder="Type city name (e.g. Chicago)"
            value={origin}
            onChange={(val) => {
              setOrigin(val);
              onInputsChanged();
            }}
          />
          <LocationAutocomplete
            label="Destination"
            placeholder="Type city name (e.g. Dallas)"
            value={destination}
            onChange={(val) => {
              setDestination(val);
              onInputsChanged();
            }}
          />
          <TextField
            label="Departure Date & Time"
            type="datetime-local"
            size="small"
            fullWidth
            required
            value={departureLocal}
            onChange={(e) => {
              setDepartureLocal(e.target.value);
              onInputsChanged();
            }}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Load Weight (lbs)"
            type="number"
            size="small"
            fullWidth
            required
            slotProps={{ htmlInput: { min: 0, max: 120000, step: 500 } }}
            value={loadWeight}
            onChange={(e) => {
              setLoadWeight(e.target.value);
              onInputsChanged();
            }}
            helperText=">30,000 lb escalates 45–54 mph wind; >40,000 lb escalates 35–44 mph"
          />

          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
              Weather Sampling Interval
            </Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={intervalMiles}
              onChange={(_, val) => {
                if (val) {
                  setIntervalMiles(val);
                  onInputsChanged();
                }
              }}
            >
              <ToggleButton value={10}>10 mi</ToggleButton>
              <ToggleButton value={25}>25 mi</ToggleButton>
              <ToggleButton value={50}>50 mi</ToggleButton>
            </ToggleButtonGroup>
          </Box>

          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={loading}
            startIcon={loading ? undefined : <Navigation size={16} />}
            sx={{ bgcolor: '#0c3b46', '&:hover': { bgcolor: '#082c34' }, py: 1 }}
          >
            {loading ? <CircularProgress size={22} color="inherit" /> : 'Analyze 3 Truck Routes'}
          </Button>
        </Stack>
      </Box>

      {!loading && error && (
        <Alert severity="error" sx={{ mt: 2 }}>
          {error}
        </Alert>
      )}

      {recommendedRoute?.summary.has_no_travel && (
        <Alert severity="warning" icon={<AlertTriangle size={18} />} sx={{ mt: 2 }}>
          <strong>No Safe Route:</strong> All routes contain <em>No Travel</em> segments for this
          load weight. Consider delaying departure.
        </Alert>
      )}

      {data && (
        <>
          <Divider sx={{ my: 2 }} />
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 1 }}>
            <MapPin size={15} color="#475569" />
            <Typography variant="caption" color="text.secondary">
              {data.origin.label} &rarr; {data.destination.label}
            </Typography>
          </Stack>
          <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>
            Route Options ({data.routes.length})
          </Typography>
          <Stack spacing={1.5}>
            {data.routes.map((route: RouteOption) => {
              const isSelected = route.id === selectedRouteId;
              const s = route.summary;
              const total = Math.max(1, route.distance_miles);
              const lastCp = route.checkpoints[route.checkpoints.length - 1];
              const finalEta = lastCp
                ? new Date(lastCp.eta_iso).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit',
                  })
                : '';

              return (
                <Card
                  key={route.id}
                  variant="outlined"
                  className="route-card"
                  onClick={() => onSelectRoute(route.id)}
                  sx={{
                    borderColor: isSelected ? '#0c3b46' : '#e2e8f0',
                    borderWidth: isSelected ? 2 : 1,
                    bgcolor: isSelected ? '#f8fbfc' : '#ffffff',
                  }}
                >
                  <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                    <Stack
                      direction="row"
                      sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}
                    >
                      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                        #{route.rank} {route.label}
                      </Typography>
                      {route.is_recommended && (
                        <Chip label="Recommended" size="small" color="success" />
                      )}
                    </Stack>

                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 0.5, mb: 0.5 }}
                    >
                      <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                        <Clock size={14} color="#334155" />
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {formatDuration(route.duration_minutes)}
                        </Typography>
                      </Stack>
                      <Typography variant="body2" color="text.secondary">
                        {route.distance_miles.toFixed(0)} mi
                      </Typography>
                      <Typography variant="body2" color="text.secondary">
                        Avg Risk: {s.avg_risk_score.toFixed(2)}
                      </Typography>
                    </Stack>

                    {finalEta && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        sx={{ display: 'block', mb: 0.75 }}
                      >
                        Est. Arrival: {finalEta} ({route.checkpoints.length} checkpoints)
                      </Typography>
                    )}

                    <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.5 }}>
                      {s.no_travel_miles > 0 && (
                        <Chip
                          label={`No Travel: ${s.no_travel_miles} mi`}
                          size="small"
                          sx={{ bgcolor: '#7f1d1d', color: '#fff', fontSize: 11 }}
                        />
                      )}
                      {s.severe_miles > 0 && (
                        <Chip
                          label={`Severe: ${s.severe_miles} mi`}
                          size="small"
                          sx={{ bgcolor: '#dc2626', color: '#fff', fontSize: 11 }}
                        />
                      )}
                      {s.high_miles > 0 && (
                        <Chip
                          label={`High: ${s.high_miles} mi`}
                          size="small"
                          sx={{ bgcolor: '#f97316', color: '#fff', fontSize: 11 }}
                        />
                      )}
                      {s.no_travel_miles === 0 && s.severe_miles === 0 && s.high_miles === 0 && (
                        <Chip
                          label="Low/Moderate Risk"
                          size="small"
                          sx={{ bgcolor: '#dcfce7', color: '#166534', fontSize: 11 }}
                        />
                      )}
                    </Stack>

                    <div className="risk-bar" title="Risk mile distribution">
                      <div style={{ width: `${(s.low_miles / total) * 100}%`, background: '#16a34a' }} />
                      <div style={{ width: `${(s.moderate_miles / total) * 100}%`, background: '#eab308' }} />
                      <div style={{ width: `${(s.high_miles / total) * 100}%`, background: '#f97316' }} />
                      <div style={{ width: `${(s.severe_miles / total) * 100}%`, background: '#dc2626' }} />
                      <div style={{ width: `${(s.no_travel_miles / total) * 100}%`, background: '#7f1d1d' }} />
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </Stack>
        </>
      )}
    </aside>
  );
};
