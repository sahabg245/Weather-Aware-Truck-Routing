import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreglWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import {
  Box,
  Button,
  FormControlLabel,
  Slider,
  Stack,
  Switch,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { Pause, Play } from 'lucide-react';
import type { AnalyzeRoutesResponse, Checkpoint } from '../types/routing';

maplibregl.setWorkerUrl(maplibreglWorkerUrl);

interface RouteMapProps {
  data: AnalyzeRoutesResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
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

export const RouteMap: React.FC<RouteMapProps> = ({
  data,
  selectedRouteId,
  onSelectRoute,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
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
    });

    map.addControl(new maplibregl.NavigationControl(), 'top-left');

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
          'line-color': '#64748b',
          'line-width': 4,
          'line-opacity': 0.55,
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
          'line-color': '#0c3b46',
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
        const etaStr = new Date(String(props.eta_iso)).toLocaleString([], {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        });

        const html = `
          <div>
            <strong>Mile ${props.mile_marker}</strong> &bull;
            <span style="color:${props.color};font-weight:700">${props.risk_label}</span>
            <div style="margin-top:4px;color:#475569">ETA: ${etaStr}</div>
            <hr style="border:none;border-top:1px solid #e2e8f0;margin:6px 0" />
            <div>Wind: <strong>${props.wind_mph} mph</strong></div>
            <div>Rain: <strong>${props.rain_in_hr} in/hr</strong></div>
            <div>Snow: <strong>${props.snow_in_hr} in/hr</strong></div>
            <div style="margin-top:6px;font-size:11px;color:#334155">${props.reasons}</div>
          </div>
        `;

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
          ? { top: 45, bottom: 175, left: 24, right: 24 }
          : { top: 60, bottom: 135, left: 60, right: 60 },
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
      routesSrc.setData(EMPTY_FC);
      cpSrc.setData(EMPTY_FC);
      return;
    }

    routesSrc.setData({
      type: 'FeatureCollection',
      features: data.routes.map((r) => ({
        type: 'Feature',
        properties: { id: r.id, selected: r.id === selectedRouteId },
        geometry: { type: 'LineString', coordinates: r.geometry },
      })),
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
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })} (+${forecastHour}h)`;
  }, [data, forecastHour]);

  return (
    <div className="map-stage">
      <div ref={containerRef} className="map-container" />

      <div className="legend-overlay">
        <strong>Checkpoint Risk</strong>
        {[
          { label: 'Low', color: '#16a34a' },
          { label: 'Moderate', color: '#eab308' },
          { label: 'High', color: '#f97316' },
          { label: 'Severe', color: '#dc2626' },
          { label: 'No Travel', color: '#7f1d1d' },
        ].map((item) => (
          <div key={item.label} className="legend-row">
            <span className="legend-dot" style={{ background: item.color }} />
            <span>{item.label}</span>
          </div>
        ))}
      </div>

      {data && (
        <div className="slider-overlay">
          <Stack
            direction={{ xs: 'column', lg: 'row' }}
            spacing={{ xs: 1, lg: 2 }}
            sx={{ alignItems: { xs: 'stretch', lg: 'center' }, justifyContent: 'space-between' }}
          >
            <Box sx={{ minWidth: { xs: 0, lg: 210 } }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                Corridor Forecast (0–48h)
              </Typography>
              <Typography variant="body2" sx={{ fontWeight: 700, fontSize: { xs: 12.5, sm: 14 } }}>
                {activeTimestampLabel}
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
                onClick={() => setPlaying((p) => !p)}
                startIcon={playing ? <Pause size={14} /> : <Play size={14} />}
                sx={{ minWidth: { xs: 76, sm: 86 }, flexShrink: 0 }}
              >
                {playing ? 'Pause' : 'Play'}
              </Button>
              <Slider
                min={0}
                max={48}
                step={1}
                value={forecastHour}
                onChange={(_, val) => setForecastHour(val as number)}
                valueLabelDisplay="auto"
                valueLabelFormat={(v) => `+${v}h`}
                sx={{ color: '#0c3b46' }}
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
                value={metric}
                onChange={(_, val) => val && setMetric(val)}
              >
                <ToggleButton value="risk" sx={{ px: { xs: 1, sm: 1.5 } }}>Risk</ToggleButton>
                <ToggleButton value="wind" sx={{ px: { xs: 1, sm: 1.5 } }}>Wind</ToggleButton>
                <ToggleButton value="rain" sx={{ px: { xs: 1, sm: 1.5 } }}>Rain</ToggleButton>
                <ToggleButton value="snow" sx={{ px: { xs: 1, sm: 1.5 } }}>Snow</ToggleButton>
              </ToggleButtonGroup>
              <FormControlLabel
                sx={{ mr: 0 }}
                control={
                  <Switch
                    size="small"
                    checked={showHeatmap}
                    onChange={(e) => setShowHeatmap(e.target.checked)}
                  />
                }
                label={<Typography variant="caption">Heatmap</Typography>}
              />
            </Stack>
          </Stack>
        </div>
      )}
    </div>
  );
};
