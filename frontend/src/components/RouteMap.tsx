import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreglWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  Box,
  Button,
  Chip,
  FormControlLabel,
  Slider,
  Stack,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pause,
  Play,
} from 'lucide-react';
import type { AnalyzeRoutesResponse, Checkpoint, RouteOption } from '../types/routing';

maplibregl.setWorkerUrl(maplibreglWorkerUrl);

const SYSTEM_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

interface RouteMapProps {
  sectionRef?: React.RefObject<HTMLElement | null>;
  data: AnalyzeRoutesResponse | null;
  selectedRouteId: string | null;
  focusedCheckpoint: Checkpoint | null;
  originInput: string;
  destinationInput: string;
  departureLocal: string;
  onSelectRoute: (routeId: string) => void;
  tripPanelOpen: boolean;
  routesPanelOpen: boolean;
  onOpenTripPanel: () => void;
  onOpenRoutesPanel: () => void;
}

type HeatmapMetric = 'risk' | 'wind' | 'rain' | 'snow';

type GeoJsonDataArg = Parameters<maplibregl.GeoJSONSource['setData']>[0];

interface GeoJsonSourceHandle {
  setData: (data: GeoJsonDataArg) => void;
}

const RISK_COLORS: Record<number, string> = {
  1: '#16a34a',
  2: '#eab308',
  3: '#f97316',
  4: '#dc2626',
  5: '#7f1d1d',
};

const EMPTY_FC = { type: 'FeatureCollection', features: [] } as unknown as GeoJsonDataArg;

function getRouteStrokeColor(route: RouteOption, isSelected: boolean): string {
  const s = route.summary;
  if (isSelected) {
    if (s.no_travel_miles > 0) return '#7f1d1d';
    if (s.severe_miles > 0) return '#dc2626';
    return '#0d7a53';
  }
  if (s.no_travel_miles > 0 || s.severe_miles > 0) return '#dc2626';
  if (s.high_miles > 0) return '#f97316';
  if (s.moderate_miles > 0) return '#eab308';
  return '#64748b';
}

function buildCheckpointPopupHtml(cp: {
  mile_marker: string | number;
  eta_iso: string;
  risk_label: string;
  color: string;
  wind_mph: string | number;
  rain_in_hr: string | number;
  snow_in_hr: string | number;
  reasons: string;
}): string {
  const etaStr = new Date(String(cp.eta_iso)).toLocaleString([], {
    timeZone: SYSTEM_TIME_ZONE,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `
    <div>
      <strong>Mile ${cp.mile_marker}</strong> &bull;
      <span style="color:${cp.color};font-weight:700">${cp.risk_label}</span>
      <div style="margin-top:4px;color:#475569">ETA: ${etaStr}</div>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:6px 0" />
      <div>Wind: <strong>${cp.wind_mph} mph</strong></div>
      <div>Rain: <strong>${cp.rain_in_hr} in/hr</strong></div>
      <div>Snow: <strong>${cp.snow_in_hr} in/hr</strong></div>
      <div style="margin-top:6px;font-size:11px;color:#334155">${cp.reasons}</div>
    </div>
  `;
}

export const RouteMap: React.FC<RouteMapProps> = ({
  sectionRef,
  data,
  selectedRouteId,
  focusedCheckpoint,
  originInput,
  destinationInput,
  departureLocal,
  onSelectRoute,
  tripPanelOpen,
  routesPanelOpen,
  onOpenTripPanel,
  onOpenRoutesPanel,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const onSelectRouteRef = useRef(onSelectRoute);
  const [mapReady, setMapReady] = useState(false);

  const [forecastHour, setForecastHour] = useState(0);
  const [metric, setMetric] = useState<HeatmapMetric>('risk');
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    onSelectRouteRef.current = onSelectRoute;
  }, [onSelectRoute]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [-95.7, 39.5],
      zoom: 4,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-right');

    map.on('load', () => {
      map.addSource('corridor-heatmap', { type: 'geojson', data: EMPTY_FC });
      map.addLayer({
        id: 'corridor-heatmap-layer',
        type: 'heatmap',
        source: 'corridor-heatmap',
        paint: {
          'heatmap-weight': ['interpolate', ['linear'], ['get', 'intensity'], 0, 0, 1, 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 3, 1.1, 9, 2.4],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 3, 24, 7, 42, 10, 60],
          'heatmap-opacity': 0.72,
          'heatmap-color': [
            'interpolate',
            ['linear'],
            ['heatmap-density'],
            0, 'rgba(0,0,0,0)',
            0.2, 'rgba(34, 197, 94, 0.55)',
            0.45, 'rgba(234, 179, 8, 0.72)',
            0.7, 'rgba(249, 115, 22, 0.85)',
            0.9, 'rgba(220, 38, 38, 0.92)',
            1.0, 'rgba(127, 29, 29, 0.98)',
          ],
        },
      });

      map.addSource('routes-source', { type: 'geojson', data: EMPTY_FC });
      map.addLayer({
        id: 'routes-alt-layer',
        type: 'line',
        source: 'routes-source',
        filter: ['==', ['get', 'selected'], false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'stroke'],
          'line-width': 4,
          'line-opacity': 0.65,
          'line-dasharray': [2, 1.5],
        },
      });

      map.addLayer({
        id: 'routes-active-layer',
        type: 'line',
        source: 'routes-source',
        filter: ['==', ['get', 'selected'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'stroke'],
          'line-width': 6,
          'line-opacity': 0.95,
        },
      });

      map.addSource('checkpoints-source', { type: 'geojson', data: EMPTY_FC });
      map.addLayer({
        id: 'checkpoints-layer',
        type: 'circle',
        source: 'checkpoints-source',
        paint: {
          'circle-radius': 6.5,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#ffffff',
        },
      });

      map.on('click', 'routes-alt-layer', (e: maplibregl.MapLayerMouseEvent) => {
        const routeId = e.features?.[0]?.properties?.id;
        if (routeId) onSelectRouteRef.current(String(routeId));
      });

      map.on('mouseenter', 'routes-alt-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'routes-alt-layer', () => {
        map.getCanvas().style.cursor = '';
      });

      map.on('mouseenter', 'checkpoints-layer', () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', 'checkpoints-layer', () => {
        map.getCanvas().style.cursor = '';
      });

      map.on('click', 'checkpoints-layer', (e: maplibregl.MapLayerMouseEvent) => {
        const feat = e.features?.[0];
        if (!feat || feat.geometry.type !== 'Point') return;
        const props = feat.properties as Record<string, string | number>;
        const coords = feat.geometry.coordinates as [number, number];

        const html = buildCheckpointPopupHtml({
          mile_marker: props.mile_marker,
          eta_iso: String(props.eta_iso),
          risk_label: String(props.risk_label),
          color: String(props.color),
          wind_mph: props.wind_mph,
          rain_in_hr: props.rain_in_hr,
          snow_in_hr: props.snow_in_hr,
          reasons: String(props.reasons),
        });

        popupRef.current?.remove();
        popupRef.current = new maplibregl.Popup({ offset: 12 })
          .setLngLat(coords)
          .setHTML(html)
          .addTo(map);
      });

      setMapReady(true);
    });

    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      popupRef.current?.remove();
      map.remove();
      mapRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !data) return;
    setForecastHour(0);
    setPlaying(false);

    const bounds = new maplibregl.LngLatBounds();
    data.routes.forEach((r) => r.geometry.forEach((pt) => bounds.extend(pt)));
    if (!bounds.isEmpty()) {
      const isCompact = window.innerWidth < 600;
      mapRef.current.fitBounds(bounds, {
        padding: isCompact
          ? { top: 40, bottom: 55, left: 28, right: 28 }
          : { top: 55, bottom: 65, left: 60, right: 60 },
      });
    }
  }, [data, mapReady]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const map = mapRef.current;
    const routesSrc = map.getSource('routes-source') as unknown as GeoJsonSourceHandle | undefined;
    const cpSrc = map.getSource('checkpoints-source') as unknown as GeoJsonSourceHandle | undefined;
    if (!routesSrc || !cpSrc) return;

    if (!data) {
      popupRef.current?.remove();
      originMarkerRef.current?.remove();
      destMarkerRef.current?.remove();
      originMarkerRef.current = null;
      destMarkerRef.current = null;
      routesSrc.setData(EMPTY_FC);
      cpSrc.setData(EMPTY_FC);
      return;
    }

    originMarkerRef.current?.remove();
    destMarkerRef.current?.remove();

    const SVG_NS = 'http://www.w3.org/2000/svg';

    const makeOriginPinEl = (titleText: string) => {
      const wrap = document.createElement('div');
      wrap.className = 'gmaps-origin-pin';
      wrap.title = `Origin: ${titleText}`;
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '22');
      svg.setAttribute('height', '22');
      svg.setAttribute('viewBox', '0 0 22 22');

      const outer = document.createElementNS(SVG_NS, 'circle');
      outer.setAttribute('cx', '11');
      outer.setAttribute('cy', '11');
      outer.setAttribute('r', '9');
      outer.setAttribute('fill', '#ffffff');
      outer.setAttribute('stroke', '#0f172a');
      outer.setAttribute('stroke-width', '4');

      const inner = document.createElementNS(SVG_NS, 'circle');
      inner.setAttribute('cx', '11');
      inner.setAttribute('cy', '11');
      inner.setAttribute('r', '3.5');
      inner.setAttribute('fill', '#0d7a53');

      svg.appendChild(outer);
      svg.appendChild(inner);
      wrap.appendChild(svg);
      return wrap;
    };

    const makeDestinationPinEl = (titleText: string) => {
      const wrap = document.createElement('div');
      wrap.className = 'gmaps-dest-pin';
      wrap.title = `Destination: ${titleText}`;
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('width', '30');
      svg.setAttribute('height', '40');
      svg.setAttribute('viewBox', '0 0 30 40');

      const pin = document.createElementNS(SVG_NS, 'path');
      pin.setAttribute(
        'd',
        'M15 1C7.268 1 1 7.268 1 15c0 10.5 14 24 14 24s14-13.5 14-24C29 7.268 22.732 1 15 1z'
      );
      pin.setAttribute('fill', '#ea4335');
      pin.setAttribute('stroke', '#ffffff');
      pin.setAttribute('stroke-width', '2');

      const hole = document.createElementNS(SVG_NS, 'circle');
      hole.setAttribute('cx', '15');
      hole.setAttribute('cy', '14.5');
      hole.setAttribute('r', '5.2');
      hole.setAttribute('fill', '#ffffff');

      svg.appendChild(pin);
      svg.appendChild(hole);
      wrap.appendChild(svg);
      return wrap;
    };

    originMarkerRef.current = new maplibregl.Marker({
      element: makeOriginPinEl(data.origin.label),
      anchor: 'center',
    })
      .setLngLat([data.origin.lon, data.origin.lat])
      .addTo(map);

    destMarkerRef.current = new maplibregl.Marker({
      element: makeDestinationPinEl(data.destination.label),
      anchor: 'bottom',
    })
      .setLngLat([data.destination.lon, data.destination.lat])
      .addTo(map);

    routesSrc.setData({
      type: 'FeatureCollection',
      features: data.routes.map((r) => {
        const isSelected = r.id === selectedRouteId;
        return {
          type: 'Feature',
          properties: {
            id: r.id,
            selected: isSelected,
            stroke: getRouteStrokeColor(r, isSelected),
          },
          geometry: { type: 'LineString', coordinates: r.geometry },
        };
      }),
    } as unknown as GeoJsonDataArg);

    const activeRoute =
      data.routes.find((r) => r.id === selectedRouteId) || data.routes[0];

    cpSrc.setData({
      type: 'FeatureCollection',
      features: (activeRoute?.checkpoints || []).map((cp: Checkpoint) => ({
        type: 'Feature',
        properties: {
          mile_marker: cp.mile_marker,
          eta_iso: cp.eta_iso,
          risk_label: cp.risk_label,
          color: RISK_COLORS[cp.risk_score] || '#16a34a',
          wind_mph: cp.weather.wind_mph,
          rain_in_hr: cp.weather.rain_in_hr,
          snow_in_hr: cp.weather.snow_in_hr,
          reasons: cp.reasons.join(' | '),
        },
        geometry: { type: 'Point', coordinates: [cp.lon, cp.lat] },
      })),
    } as unknown as GeoJsonDataArg);
  }, [data, selectedRouteId, mapReady]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !focusedCheckpoint) return;
    const map = mapRef.current;
    const color = RISK_COLORS[focusedCheckpoint.risk_score] || '#16a34a';
    const html = buildCheckpointPopupHtml({
      mile_marker: focusedCheckpoint.mile_marker,
      eta_iso: focusedCheckpoint.eta_iso,
      risk_label: focusedCheckpoint.risk_label,
      color,
      wind_mph: focusedCheckpoint.weather.wind_mph,
      rain_in_hr: focusedCheckpoint.weather.rain_in_hr,
      snow_in_hr: focusedCheckpoint.weather.snow_in_hr,
      reasons: focusedCheckpoint.reasons.join(' | '),
    });

    map.flyTo({
      center: [focusedCheckpoint.lon, focusedCheckpoint.lat],
      zoom: Math.max(map.getZoom(), 7.5),
      duration: 500,
    });

    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ offset: 12 })
      .setLngLat([focusedCheckpoint.lon, focusedCheckpoint.lat])
      .setHTML(html)
      .addTo(map);
  }, [focusedCheckpoint, mapReady]);

  useEffect(() => {
    if (!mapReady || !mapRef.current) return;
    const map = mapRef.current;
    const heatSrc = map.getSource('corridor-heatmap') as unknown as GeoJsonSourceHandle | undefined;
    if (!heatSrc) return;

    map.setLayoutProperty(
      'corridor-heatmap-layer',
      'visibility',
      showHeatmap && data ? 'visible' : 'none'
    );

    if (!data?.heatmap?.points?.length) {
      heatSrc.setData(EMPTY_FC);
      return;
    }

    heatSrc.setData({
      type: 'FeatureCollection',
      features: data.heatmap.points.map((pt) => {
        const h = pt.hours[forecastHour] || pt.hours[0];
        let intensity = 0.08;
        if (metric === 'risk') intensity = Math.max(0.08, (h.risk - 1) / 4);
        if (metric === 'wind') intensity = Math.min(1, h.wind / 60);
        if (metric === 'rain') intensity = Math.min(1, h.rain / 1.1);
        if (metric === 'snow') intensity = Math.min(1, h.snow / 3.2);

        return {
          type: 'Feature',
          properties: { intensity },
          geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
        };
      }),
    } as unknown as GeoJsonDataArg);
  }, [data, forecastHour, metric, showHeatmap, mapReady]);

  useEffect(() => {
    if (!playing || !data) return;
    const timer = window.setInterval(() => {
      setForecastHour((prev) => (prev >= 48 ? 0 : prev + 1));
    }, 350);
    return () => window.clearInterval(timer);
  }, [playing, data]);

  const activeTimestampLabel = useMemo(() => {
    const iso = data?.heatmap?.hour_timestamps?.[forecastHour];
    if (!iso) return `+${forecastHour}h`;
    return `${new Date(iso).toLocaleString([], {
      timeZone: SYSTEM_TIME_ZONE,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })} (+${forecastHour}h)`;
  }, [data, forecastHour]);

  const routeOriginText = data?.origin.label || originInput || 'Origin';
  const routeDestinationText = data?.destination.label || destinationInput || 'Destination';

  const departDateObj = departureLocal ? new Date(departureLocal) : new Date();
  const departDateLabel = departDateObj.toLocaleDateString([], {
    timeZone: SYSTEM_TIME_ZONE,
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const departTimeLabel = departDateObj.toLocaleTimeString([], {
    timeZone: SYSTEM_TIME_ZONE,
    hour: 'numeric',
    minute: '2-digit',
  });

  return (
    <section ref={sectionRef} className="center-panel">
      {(!tripPanelOpen || !routesPanelOpen) && (
        <div className="sidebar-reopen-controls">
          {!tripPanelOpen && (
            <Button
              className="sidebar-reopen-button sidebar-reopen-trip"
              variant="contained"
              size="small"
              aria-label="Show trip planner"
              onClick={onOpenTripPanel}
              startIcon={<ChevronRight size={16} />}
            >
              Trip planner
            </Button>
          )}
          {!routesPanelOpen && (
            <Button
              className="sidebar-reopen-button sidebar-reopen-routes"
              variant="contained"
              size="small"
              aria-label="Show route comparison"
              onClick={onOpenRoutesPanel}
              endIcon={<ChevronLeft size={16} />}
            >
              Routes
            </Button>
          )}
        </div>
      )}
      <div className="route-overview-bar">
        <Box className="route-overview-content" sx={{ minWidth: 0 }}>
          <Typography
            variant="caption"
            sx={{ fontWeight: 700, letterSpacing: '0.07em', color: '#0d7a53', display: 'block' }}
          >
            ROUTE OVERVIEW
          </Typography>
          <Stack className="route-location-flow" direction="row" spacing={1} useFlexGap>
            <Typography className="route-location-name" variant="subtitle2" title={routeOriginText}>
              {routeOriginText}
            </Typography>
            <ArrowRight className="route-location-arrow" size={19} aria-hidden="true" />
            <Typography
              className="route-location-name"
              variant="subtitle2"
              title={routeDestinationText}
            >
              {routeDestinationText}
            </Typography>
          </Stack>
        </Box>

        <Stack
          className="route-overview-meta"
          direction="row"
          spacing={1}
          sx={{ alignItems: 'center', flexWrap: 'wrap' }}
        >
          <Chip
            icon={<Calendar size={13} />}
            label={departDateLabel}
            size="small"
            variant="outlined"
            sx={{ borderRadius: '8px', fontSize: 12, bgcolor: '#f8fafc' }}
          />
          <Chip
            icon={<Clock size={13} />}
            label={departTimeLabel}
            title={`Departure time in ${SYSTEM_TIME_ZONE}`}
            size="small"
            variant="outlined"
            sx={{ borderRadius: '8px', fontSize: 12, bgcolor: '#f8fafc' }}
          />
        </Stack>
      </div>

      <div className="map-canvas-wrap">
        <div ref={containerRef} className="map-container" />

        <div className="legend-pill">
          {[
            { label: 'Low', color: '#16a34a' },
            { label: 'Moderate', color: '#eab308' },
            { label: 'High', color: '#f97316' },
            { label: 'Severe', color: '#dc2626' },
            { label: 'No Travel', color: '#7f1d1d' },
          ].map((item) => (
            <span key={item.label} className="legend-item">
              <span className="legend-dot" style={{ backgroundColor: item.color }} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
      </div>

      <div className="slider-dock">
        <Stack
          direction={{ xs: 'column', lg: 'row' }}
          spacing={{ xs: 1, lg: 2 }}
          sx={{ alignItems: { xs: 'stretch', lg: 'center' }, justifyContent: 'space-between' }}
        >
          <Box sx={{ minWidth: { xs: 0, lg: 195 } }}>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              Weather along corridor · local time (0–48h)
            </Typography>
            <Typography variant="body2" sx={{ fontWeight: 700, color: '#0d7a53', fontSize: 13 }}>
              {data ? activeTimestampLabel : 'Run route analysis to scrub 0–48h forecast'}
            </Typography>
          </Box>

          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', flex: 1, width: '100%', minWidth: 0 }}
          >
            <Button
              size="small"
              variant="outlined"
              disabled={!data}
              onClick={() => setPlaying((p) => !p)}
              startIcon={playing ? <Pause size={14} /> : <Play size={14} />}
              sx={{
                minWidth: 78,
                flexShrink: 0,
                borderColor: '#cbd5e1',
                color: '#0f172a',
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </Button>
            <Slider
              min={0}
              max={48}
              step={1}
              disabled={!data}
              value={forecastHour}
              onChange={(_, val) => setForecastHour(val as number)}
              valueLabelDisplay="auto"
              valueLabelFormat={(v) => `+${v}h`}
              sx={{ color: '#0d7a53' }}
            />
          </Stack>

          <Stack
            direction="row"
            spacing={1}
            sx={{
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 0.75,
            }}
          >
            <ToggleButtonGroup
              exclusive
              size="small"
              disabled={!data}
              value={metric}
              onChange={(_, val) => val && setMetric(val)}
            >
              <ToggleButton value="risk" sx={{ px: { xs: 1, sm: 1.3 }, textTransform: 'none' }}>
                Risk
              </ToggleButton>
              <ToggleButton value="wind" sx={{ px: { xs: 1, sm: 1.3 }, textTransform: 'none' }}>
                Wind
              </ToggleButton>
              <ToggleButton value="rain" sx={{ px: { xs: 1, sm: 1.3 }, textTransform: 'none' }}>
                Rain
              </ToggleButton>
              <ToggleButton value="snow" sx={{ px: { xs: 1, sm: 1.3 }, textTransform: 'none' }}>
                Snow
              </ToggleButton>
            </ToggleButtonGroup>

            <FormControlLabel
              sx={{ mr: 0 }}
              control={
                <Switch
                  size="small"
                  checked={showHeatmap}
                  disabled={!data}
                  onChange={(e) => setShowHeatmap(e.target.checked)}
                  color="success"
                />
              }
              label={<Typography variant="caption">Heatmap</Typography>}
            />
          </Stack>
        </Stack>
      </div>
    </section>
  );
};
