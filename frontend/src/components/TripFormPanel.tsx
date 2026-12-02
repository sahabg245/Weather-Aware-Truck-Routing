import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  CircularProgress,
  IconButton,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { ArrowRight, ArrowUpDown, Route, ShieldCheck } from 'lucide-react';
import { suggestPlaces } from '../api/routingApi';
import type { AnalyzeRoutesRequest } from '../types/routing';

export interface TripFormValues {
  origin: string;
  destination: string;
  departureLocal: string;
  loadWeight: string;
  intervalMiles: 10 | 25 | 50;
}

interface TripFormPanelProps {
  values: TripFormValues;
  loading: boolean;
  error: string | null;
  mobileCollapsed: boolean;
  onChangeValues: (next: TripFormValues) => void;
  onSubmit: (payload: AnalyzeRoutesRequest) => void;
}

interface LocationFieldProps {
  label: string;
  placeholder: string;
  value: string;
  onChange: (val: string) => void;
}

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
        // Ignore aborted or failed suggestion fetches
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

export const TripFormPanel: React.FC<TripFormPanelProps> = ({
  values,
  loading,
  error,
  mobileCollapsed,
  onChangeValues,
  onSubmit,
}) => {
  const numericWeight = Number(values.loadWeight) || 0;

  const loadRuleSummary =
    numericWeight > 40000
      ? `Active for ${numericWeight.toLocaleString()} lb: 35–44 mph wind escalates to Severe; 45+ mph escalates to No Travel.`
      : numericWeight > 30000
        ? `Active for ${numericWeight.toLocaleString()} lb: 45–54 mph wind escalates to No Travel.`
        : `Standard thresholds apply at ${numericWeight.toLocaleString()} lb (≥55 mph wind → No Travel).`;

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      origin: values.origin,
      destination: values.destination,
      departure_time: new Date(values.departureLocal).toISOString(),
      load_weight: numericWeight,
      interval_miles: values.intervalMiles,
    });
  };

  const handleSwap = () => {
    onChangeValues({
      ...values,
      origin: values.destination,
      destination: values.origin,
    });
  };

  return (
    <aside className={`left-panel${mobileCollapsed ? ' mobile-collapsed' : ''}`}>
      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}
      >
        <Typography
          variant="caption"
          sx={{ fontWeight: 700, letterSpacing: '0.08em', color: '#0d7a53' }}
        >
          NEW TRIP
        </Typography>
        {/* <Typography variant="h6" sx={{ fontWeight: 700, color: '#cbd5e1', lineHeight: 1 }}>
          01
        </Typography> */}
      </Stack>

      <Typography variant="h6" sx={{ fontWeight: 700, color: '#0f172a', mb: 0.5 }}>
        Plan a safer route
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        Compare 3 truck routes against checkpoint weather at estimated arrival time.
      </Typography>

      <Box component="form" onSubmit={handleFormSubmit}>
        <Stack spacing={1.5}>
          <div className="swap-row">
            <Stack spacing={1.25}>
              <LocationAutocomplete
                label="Origin"
                placeholder="Type city name (e.g. Chicago)"
                value={values.origin}
                onChange={(origin) => onChangeValues({ ...values, origin })}
              />
              <LocationAutocomplete
                label="Destination"
                placeholder="Type city name (e.g. Dallas)"
                value={values.destination}
                onChange={(destination) => onChangeValues({ ...values, destination })}
              />
            </Stack>
            <IconButton
              aria-label="Swap origin and destination"
              size="small"
              onClick={handleSwap}
              sx={{
                position: 'absolute',
                right: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                zIndex: 3,
                bgcolor: '#ffffff',
                border: '1px solid #cbd5e1',
                width: 30,
                height: 30,
                boxShadow: '0 2px 6px rgba(15, 23, 42, 0.1)',
                '&:hover': { bgcolor: '#f8fafc' },
              }}
            >
              <ArrowUpDown size={14} color="#0d7a53" />
            </IconButton>
          </div>

          <TextField
            label="Departure Date & Time"
            type="datetime-local"
            size="small"
            fullWidth
            required
            value={values.departureLocal}
            onChange={(e) => onChangeValues({ ...values, departureLocal: e.target.value })}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            label="Load weight (lb)"
            type="number"
            size="small"
            fullWidth
            required
            slotProps={{ htmlInput: { min: 0, max: 120000, step: 500 } }}
            value={values.loadWeight}
            onChange={(e) => onChangeValues({ ...values, loadWeight: e.target.value })}
          />

          <Box>
            <Stack
              direction="row"
              sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}
            >
              <Typography variant="caption" color="text.secondary">
                Weather checkpoints
              </Typography>
              <Typography variant="caption" sx={{ fontWeight: 600, color: '#0d7a53' }}>
                Every {values.intervalMiles} miles
              </Typography>
            </Stack>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={values.intervalMiles}
              onChange={(_, val) =>
                val && onChangeValues({ ...values, intervalMiles: val })
              }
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
            startIcon={loading ? undefined : <Route size={17} />}
            endIcon={loading ? undefined : <ArrowRight size={16} />}
            sx={{
              bgcolor: '#0d7a53',
              '&:hover': { bgcolor: '#095c3e' },
              py: 1.1,
              borderRadius: '10px',
              textTransform: 'none',
              fontWeight: 600,
              fontSize: 14,
            }}
          >
            {loading ? <CircularProgress size={22} color="inherit" /> : 'Find safest routes'}
          </Button>
        </Stack>
      </Box>

      {!loading && error && (
        <Alert severity="error" sx={{ mt: 2, borderRadius: '10px' }}>
          {error}
        </Alert>
      )}

      <Box
        sx={{
          mt: 2,
          p: 1.5,
          borderRadius: '10px',
          bgcolor: '#ecfdf5',
          border: '1px solid #bbf7d0',
        }}
      >
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
          <ShieldCheck size={18} color="#0d7a53" style={{ flexShrink: 0, marginTop: 2 }} />
          <Box>
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#065f46', display: 'block' }}>
              Load-aware safety
            </Typography>
            <Typography variant="caption" sx={{ color: '#047857', lineHeight: 1.35, display: 'block' }}>
              {loadRuleSummary}
            </Typography>
          </Box>
        </Stack>
      </Box>
    </aside>
  );
};
