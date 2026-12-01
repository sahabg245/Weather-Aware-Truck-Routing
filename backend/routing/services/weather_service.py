from datetime import datetime, timedelta, timezone

import requests
from django.core.cache import cache

from .risk_engine import evaluate_checkpoint
from .routing_service import haversine_miles

OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
CM_TO_INCH = 0.393701


def _fetch_open_meteo_batch(coords: list[tuple[float, float]]) -> list[dict]:
    """
    Fetch 5 days (120 hours UTC) of hourly wind (mph), rain (in/hr), and snowfall (in/hr)
    for up to 50 coordinates per request, using Django cache on rounded lat/lon.
    """
    results: list[dict | None] = [None] * len(coords)
    missing_indices: list[int] = []
    missing_coords: list[tuple[float, float]] = []

    for idx, (lat, lon) in enumerate(coords):
        key = f"wx:{round(lat, 2)}:{round(lon, 2)}"
        cached = cache.get(key)
        if cached is not None:
            results[idx] = cached
        else:
            missing_indices.append(idx)
            missing_coords.append((lat, lon))

    chunk_size = 50
    for start in range(0, len(missing_coords), chunk_size):
        chunk = missing_coords[start : start + chunk_size]
        chunk_idxs = missing_indices[start : start + chunk_size]

        resp = requests.get(
            OPEN_METEO_URL,
            params={
                "latitude": ",".join(f"{c[0]:.4f}" for c in chunk),
                "longitude": ",".join(f"{c[1]:.4f}" for c in chunk),
                "hourly": "wind_speed_10m,rain,snowfall",
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "timezone": "UTC",
                "forecast_days": 5,
            },
            timeout=20,
        )
        resp.raise_for_status()
        payload = resp.json()
        # Open-Meteo returns a dict for 1 location, or a list for 2+ locations
        items = [payload] if isinstance(payload, dict) else payload

        for i, item in enumerate(items):
            orig_idx = chunk_idxs[i]
            lat, lon = chunk[i]
            hourly = item.get("hourly", {})
            units = item.get("hourly_units", {})
            snow_unit = units.get("snowfall", "inch")
            snow_raw = hourly.get("snowfall", [])
            snow_in = (
                [round(float(v or 0) * CM_TO_INCH, 3) for v in snow_raw]
                if "cm" in snow_unit.lower()
                else [float(v or 0) for v in snow_raw]
            )
            normalized = {
                "time": hourly.get("time", []),
                "wind": [float(v or 0) for v in hourly.get("wind_speed_10m", [])],
                "rain": [float(v or 0) for v in hourly.get("rain", [])],
                "snow": snow_in,
            }
            results[orig_idx] = normalized
            cache.set(f"wx:{round(lat, 2)}:{round(lon, 2)}", normalized, timeout=900)

    return results  # type: ignore[return-value]


def _lookup_hour_values(wx: dict, target_dt: datetime) -> tuple[float, float, float]:
    """Match target UTC datetime to the nearest hourly forecast slot."""
    times = wx.get("time", [])
    if not times:
        return 0.0, 0.0, 0.0

    target_utc = target_dt.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
    target_key = target_utc.strftime("%Y-%m-%dT%H:00")

    try:
        idx = times.index(target_key)
    except ValueError:
        first_dt = datetime.fromisoformat(times[0]).replace(tzinfo=timezone.utc)
        idx = 0 if target_utc <= first_dt else len(times) - 1

    return wx["wind"][idx], wx["rain"][idx], wx["snow"][idx]


def enrich_routes_with_weather(routes: list[dict], load_weight_lbs: float) -> None:
    """Attach ETA-matched weather and risk classification to every checkpoint."""
    all_coords: list[tuple[float, float]] = []
    refs: list[dict] = []
    for route in routes:
        for cp in route["checkpoints"]:
            all_coords.append((cp["lat"], cp["lon"]))
            refs.append(cp)

    forecasts = _fetch_open_meteo_batch(all_coords)
    for cp, wx in zip(refs, forecasts):
        eta_dt = datetime.fromisoformat(cp["eta_iso"])
        wind, rain, snow = _lookup_hour_values(wx, eta_dt)
        risk = evaluate_checkpoint(wind, rain, snow, load_weight_lbs)
        cp["weather"] = {
            "wind_mph": round(wind, 1),
            "rain_in_hr": round(rain, 2),
            "snow_in_hr": round(snow, 2),
        }
        cp["risk_score"] = int(risk.overall_risk)
        cp["risk_label"] = risk.risk_label
        cp["reasons"] = risk.reasons


def build_corridor_heatmap_grid(
    routes: list[dict],
    depart_at: datetime,
    load_weight_lbs: float,
) -> dict:
    """
    Build a 0-48h pre-fetched weather heatmap grid along the trip corridor
    so the React forecast slider scrubs at 60fps with zero extra API calls.
    """
    corridor_anchors: list[tuple[float, float]] = []
    for route in routes:
        pts = route["geometry"]
        step = max(1, len(pts) // 20)
        for lon, lat in pts[::step]:
            corridor_anchors.append((lat, lon))

    lats = [p[0] for p in corridor_anchors]
    lons = [p[1] for p in corridor_anchors]
    min_lat, max_lat = min(lats) - 0.4, max(lats) + 0.4
    min_lon, max_lon = min(lons) - 0.4, max(lons) + 0.4

    grid_coords: list[tuple[float, float]] = []
    rows, cols = 8, 8
    for r in range(rows):
        lat = min_lat + (max_lat - min_lat) * (r / max(1, rows - 1))
        for c in range(cols):
            lon = min_lon + (max_lon - min_lon) * (c / max(1, cols - 1))
            if any(
                haversine_miles(lat, lon, a_lat, a_lon) <= 45.0
                for a_lat, a_lon in corridor_anchors
            ):
                grid_coords.append((round(lat, 4), round(lon, 4)))

    if not grid_coords:
        grid_coords = [(round(lat, 4), round(lon, 4)) for lat, lon in corridor_anchors[:25]]
    grid_coords = grid_coords[:60]

    forecasts = _fetch_open_meteo_batch(grid_coords)
    base_utc = depart_at.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)

    hour_timestamps = [(base_utc + timedelta(hours=h)).isoformat() for h in range(49)]

    points_payload = []
    for (lat, lon), wx in zip(grid_coords, forecasts):
        hours = []
        for h in range(49):
            t = base_utc + timedelta(hours=h)
            wind, rain, snow = _lookup_hour_values(wx, t)
            risk = evaluate_checkpoint(wind, rain, snow, load_weight_lbs)
            hours.append(
                {
                    "wind": round(wind, 1),
                    "rain": round(rain, 2),
                    "snow": round(snow, 2),
                    "risk": int(risk.overall_risk),
                }
            )
        points_payload.append({"lat": lat, "lon": lon, "hours": hours})

    return {
        "hour_timestamps": hour_timestamps,
        "points": points_payload,
    }
