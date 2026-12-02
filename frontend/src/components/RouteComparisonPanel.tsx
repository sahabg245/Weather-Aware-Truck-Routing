import React from 'react';
import {
  Alert,
  Box,
  Card,
  CardContent,
  Chip,
  Divider,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  CloudRain,
  CloudSnow,
  ShieldAlert,
  ShieldCheck,
  Wind,
} from 'lucide-react';
import type { AnalyzeRoutesResponse, Checkpoint, RouteOption } from '../types/routing';

const SYSTEM_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

interface RouteComparisonPanelProps {
  loading: boolean;
  data: AnalyzeRoutesResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  onSelectCheckpoint: (checkpoint: Checkpoint) => void;
  onCollapse: () => void;
}

const RISK_META: Record<number, { color: string; bg: string; dot: string }> = {
  1: { color: '#15803d', bg: '#dcfce7', dot: '#16a34a' },
  2: { color: '#a16207', bg: '#fef9c3', dot: '#eab308' },
  3: { color: '#c2410c', bg: '#ffedd5', dot: '#f97316' },
  4: { color: '#b91c1c', bg: '#fee2e2', dot: '#dc2626' },
  5: { color: '#7f1d1d', bg: '#fecaca', dot: '#7f1d1d' },
};

const ROUTE_LETTERS = ['A', 'B', 'C'];

function formatDuration(minutes: number): string {
  const hrs = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
}

function getRouteBadgeColor(route: RouteOption): { bg: string; fg: string } {
  if (route.summary.no_travel_miles > 0 || route.summary.severe_miles > 0) {
    return { bg: '#fee2e2', fg: '#b91c1c' };
  }
  if (route.summary.high_miles > 0) {
    return { bg: '#ffedd5', fg: '#c2410c' };
  }
  return { bg: '#dcfce7', fg: '#0d7a53' };
}

function getRouteMaxRiskLabel(route: RouteOption): { label: string; color: string } {
  const s = route.summary;
  if (s.no_travel_miles > 0) return { label: 'No Travel', color: '#7f1d1d' };
  if (s.severe_miles > 0) return { label: 'Severe risk', color: '#dc2626' };
  if (s.high_miles > 0) return { label: 'High risk', color: '#ea580c' };
  if (s.moderate_miles > 0) return { label: 'Moderate', color: '#ca8a04' };
  return { label: 'Low risk', color: '#16a34a' };
}

export const RouteComparisonPanel: React.FC<RouteComparisonPanelProps> = ({
  loading,
  data,
  selectedRouteId,
  onSelectRoute,
  onSelectCheckpoint,
  onCollapse,
}) => {
  if (!data) {
    return (
      <aside className="right-panel">
        <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
          <Typography
            variant="caption"
            sx={{ fontSize: 18,fontWeight: 900, letterSpacing: '0.08em', color: '#64748b', display: 'block' }}
          >
            SAFEST 3 ROUTES
          </Typography>
          <IconButton
            aria-label="Hide route comparison"
            title="Hide route comparison"
            size="small"
            onClick={onCollapse}
            sx={{ color: '#475569' }}
          >
            <ChevronRight size={17} />
          </IconButton>
        </Stack>
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
          {loading ? 'Analyzing 3 routes...' : ''}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {loading
            ? 'Fetching truck routes, ETA checkpoints'
            : 'Enter your origin, destination, departure time, and load weight to find best 3 weather-aware truck routes.'}
        </Typography>
      </aside>
    );
  }

  const recommended = data.routes.find((r) => r.is_recommended) || data.routes[0];
  const runnerUp = data.routes[1];
  const activeRoute = data.routes.find((r) => r.id === selectedRouteId) || recommended;

  const recSummaryText = (() => {
    const s = recommended.summary;
    if (s.has_no_travel) {
      return `All 3 routes include No Travel segments (${s.no_travel_miles} mi on Route A). Delaying departure is advised.`;
    }
    const parts = [`${s.severe_miles} Severe mi`, `${s.high_miles} High mi`];
    if (runnerUp && runnerUp.duration_minutes > recommended.duration_minutes) {
      const savedMins = Math.round(runnerUp.duration_minutes - recommended.duration_minutes);
      parts.push(`saves ${savedMins} min over Route B`);
    }
    return `${parts.join(' · ')} · Avg risk ${s.avg_risk_score.toFixed(2)}.`;
  })();

  return (
    <aside className="right-panel">
      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
        <Box>
          <Typography
            variant="caption"
            sx={{ fontWeight: 700, letterSpacing: '0.08em', color: '#0d7a53', display: 'block' }}
          >
            {data.routes.length} OPTIONS FOUND
          </Typography>
          <Typography variant="caption" color="text.secondary">
            Every {data.interval_miles} mi
          </Typography>
        </Box>
        <IconButton
          aria-label="Hide route comparison"
          title="Hide route comparison"
          size="small"
          onClick={onCollapse}
          sx={{ color: '#475569' }}
        >
          <ChevronRight size={17} />
        </IconButton>
      </Stack>

      <Typography variant="h6" sx={{ fontWeight: 700, mb: 1.5 }}>
        Route comparison
      </Typography>

      {recommended.summary.has_no_travel ? (
        <Alert
          severity="warning"
          icon={<AlertTriangle size={18} />}
          sx={{ mb: 1.75, borderRadius: '10px' }}
        >
          <Typography variant="caption" sx={{ fontWeight: 700, display: 'block' }}>
            No Safe Route Available
          </Typography>
          <Typography variant="caption" sx={{ display: 'block' }}>
            {recSummaryText}
          </Typography>
        </Alert>
      ) : (
        <Box
          sx={{
            mb: 1.75,
            p: 1.4,
            borderRadius: '12px',
            bgcolor: '#ecfdf5',
            border: '1px solid #bbf7d0',
          }}
        >
          <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
            <Box
              sx={{
                width: 32,
                height: 32,
                borderRadius: '8px',
                bgcolor: '#0d7a53',
                color: '#fff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <ShieldCheck size={17} />
            </Box>
            <Box>
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#065f46' }}>
                Route A is your safest choice
              </Typography>
              <Typography variant="caption" sx={{ color: '#047857', display: 'block' }}>
                {recSummaryText}
              </Typography>
            </Box>
          </Stack>
        </Box>
      )}

      <div className="route-cards-list">
        {data.routes.map((route, idx) => {
          const isSelected = route.id === activeRoute.id;
          const s = route.summary;
          const total = Math.max(1, route.distance_miles);
          const letter = ROUTE_LETTERS[idx] || String(idx + 1);
          const badge = getRouteBadgeColor(route);
          const maxRisk = getRouteMaxRiskLabel(route);

          return (
            <Card
              key={route.id}
              variant="outlined"
              className="route-card"
              onClick={() => onSelectRoute(route.id)}
              sx={{
                borderColor: isSelected ? '#0d7a53' : '#e2e8f0',
                borderWidth: isSelected ? 2 : 1,
                bgcolor: isSelected ? '#f8fcfa' : '#ffffff',
              }}
            >
              <CardContent sx={{ p: 1.5, '&:last-child': { pb: 1.5 } }}>
                <Stack
                  direction="row"
                  sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}
                >
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <span
                      className="route-letter-badge"
                      style={{ backgroundColor: badge.bg, color: badge.fg }}
                    >
                      {letter}
                    </span>
                    <Box>
                      <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
                        {route.is_recommended ? 'Recommended' : `Option ${letter}`}
                      </Typography>
                      <Typography variant="caption" color="text.secondary">
                        Rank #{route.rank} &bull; {route.checkpoints.length} checkpoints
                      </Typography>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                    {route.is_recommended && (
                      <Chip
                        label="Best"
                        size="small"
                        sx={{
                          bgcolor: '#dcfce7',
                          color: '#0d7a53',
                          fontWeight: 700,
                          height: 22,
                          fontSize: 11,
                        }}
                      />
                    )}
                    <ChevronRight size={16} color="#94a3b8" />
                  </Stack>
                </Stack>

                <Stack
                  direction="row"
                  sx={{
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 0.75,
                    mb: 0.75,
                  }}
                >
                  <Stack direction="row" spacing={1.25} sx={{ alignItems: 'center' }}>
                    <Stack direction="row" spacing={0.4} sx={{ alignItems: 'center' }}>
                      <Clock size={13} color="#475569" />
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>
                        {formatDuration(route.duration_minutes)}
                      </Typography>
                    </Stack>
                    <Typography variant="body2" color="text.secondary">
                      {route.distance_miles.toFixed(0)} mi
                    </Typography>
                  </Stack>

                  <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                    <span
                      className="legend-dot"
                      style={{ backgroundColor: maxRisk.color, width: 7, height: 7 }}
                    />
                    <Typography variant="caption" sx={{ fontWeight: 600, color: maxRisk.color }}>
                      {maxRisk.label}
                    </Typography>
                  </Stack>
                </Stack>

                <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between' }}>
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 10.5 }}>
                      Severe mi
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {s.severe_miles}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 10.5 }}>
                      High mi
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {s.high_miles}
                    </Typography>
                  </Box>
                  <Box>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontSize: 10.5 }}>
                      Avg risk
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>
                      {s.avg_risk_score.toFixed(2)}
                    </Typography>
                  </Box>
                </Stack>

                <div className="risk-bar" title="Risk mile breakdown">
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
      </div>

      <Divider sx={{ my: 2 }} />

      <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
          Checkpoints
        </Typography>
        <Typography  variant="caption" color="text.secondary" sx={{px:1.5}}>
          {activeRoute.checkpoints.length} total  
        </Typography>
      </Stack>

      <div className="checkpoint-timeline">
        {activeRoute.checkpoints.map((cp) => {
          const meta = RISK_META[cp.risk_score] || RISK_META[1];
          const etaShort = new Date(cp.eta_iso).toLocaleString([], {
            timeZone: SYSTEM_TIME_ZONE,
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
          });
          const hasSnow = cp.weather.snow_in_hr > 0;
          const hasRain = cp.weather.rain_in_hr > 0;

          return (
            <div
              key={cp.index}
              className="checkpoint-row"
              onClick={() => onSelectCheckpoint(cp)}
            >
              <span className="checkpoint-node" style={{ backgroundColor: meta.dot }} />
              <Box sx={{ minWidth: 0 }}>
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    Mile {cp.mile_marker}
                  </Typography>
                  <Chip
                    label={cp.risk_label}
                    size="small"
                    sx={{
                      height: 18,
                      fontSize: 10.5,
                      fontWeight: 700,
                      bgcolor: meta.bg,
                      color: meta.color,
                    }}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  ETA {etaShort}
                </Typography>
              </Box>

              <Stack sx={{ alignItems: 'flex-end', flexShrink: 0 }}>
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
                  {hasSnow ? (
                    <CloudSnow size={14} color="#0284c7" />
                  ) : hasRain ? (
                    <CloudRain size={14} color="#2563eb" />
                  ) : cp.risk_score >= 4 ? (
                    <ShieldAlert size={14} color={meta.color} />
                  ) : (
                    <Wind size={14} color="#64748b" />
                  )}
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: 12.5 }}>
                    {cp.weather.wind_mph} mph
                  </Typography>
                </Stack>
                <Typography variant="caption" color="text.secondary" sx={{ fontSize: 11 }}>
                  {hasSnow
                    ? `${cp.weather.snow_in_hr} in/hr snow`
                    : hasRain
                      ? `${cp.weather.rain_in_hr} in/hr rain`
                      : 'Dry road'}
                </Typography>
              </Stack>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
