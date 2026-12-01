export type RiskLabel = 'Low' | 'Moderate' | 'High' | 'Severe' | 'No Travel';

export interface CheckpointWeather {
  wind_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
}

export interface Checkpoint {
  index: number;
  mile_marker: number;
  segment_miles: number;
  lat: number;
  lon: number;
  eta_iso: string;
  weather: CheckpointWeather;
  risk_score: number;
  risk_label: RiskLabel;
  reasons: string[];
}

export interface RouteSummary {
  no_travel_miles: number;
  severe_miles: number;
  high_miles: number;
  moderate_miles: number;
  low_miles: number;
  avg_risk_score: number;
  has_no_travel: boolean;
}

export interface RouteOption {
  id: string;
  label: string;
  rank: number;
  is_recommended: boolean;
  distance_miles: number;
  duration_minutes: number;
  geometry: [number, number][];
  checkpoints: Checkpoint[];
  summary: RouteSummary;
}

export interface HeatmapHourData {
  wind: number;
  rain: number;
  snow: number;
  risk: number;
}

export interface HeatmapPoint {
  lat: number;
  lon: number;
  hours: HeatmapHourData[];
}

export interface CorridorHeatmap {
  hour_timestamps: string[];
  points: HeatmapPoint[];
}

export interface AnalyzeRoutesRequest {
  origin: string;
  destination: string;
  departure_time: string;
  load_weight: number;
  interval_miles: 10 | 25 | 50;
}

export interface AnalyzeRoutesResponse {
  origin: { lat: number; lon: number; label: string };
  destination: { lat: number; lon: number; label: string };
  departure_time: string;
  load_weight: number;
  interval_miles: number;
  routes: RouteOption[];
  heatmap: CorridorHeatmap;
}
