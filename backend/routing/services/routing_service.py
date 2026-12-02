import hashlib
import math
from datetime import datetime, timedelta, timezone
from urllib.parse import quote

import requests
from django.conf import settings
from django.core.cache import cache


EARTH_RADIUS_MILES = 3958.7613
METERS_PER_MILE = 1609.344
TOMTOM_BASE = "https://api.tomtom.com"
GEOAPIFY_AUTOCOMPLETE_URL = "https://api.geoapify.com/v1/geocode/autocomplete"


class NoRouteFoundError(ValueError):
    """Raised when the routing provider cannot find a drivable route."""


def haversine_miles(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lam = math.radians(lon2 - lon1)
    a = (
        math.sin(d_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(d_lam / 2) ** 2
    )
    return 2 * EARTH_RADIUS_MILES * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _raise_clean_http_error(resp: requests.Response, provider: str) -> None:
    if resp.ok:
        return
    detail = resp.text[:300]
    try:
        body = resp.json()
        detail = (
            body.get("detailedError", {}).get("message")
            or body.get("errorText")
            or body.get("error", {}).get("description")
            or body.get("reason")
            or detail
        )
    except ValueError:
        pass

    if "NO_ROUTE_FOUND" in detail or "no route" in detail.lower():
        raise NoRouteFoundError(
            "No drivable truck route was found between these two locations. "
            "Please check both cities and ensure they are connected by road."
        )
    if resp.status_code in (401, 403):
        raise ValueError(f"{provider} authentication failed. Please check your API key.")
    if resp.status_code == 429:
        raise ValueError(f"{provider} rate limit reached. Please wait a moment and try again.")

    raise requests.HTTPError(f"{provider} HTTP {resp.status_code}: {detail}", response=resp)


def geocode_place(query: str) -> dict:
    """Geocode an address/city using TomTom Search API (cached)."""
    api_key = settings.ROUTING_API_KEY
    if not api_key:
        raise ValueError("ROUTING_API_KEY is missing in backend/.env")

    clean_query = query.strip()
    cache_key = f"geo:{hashlib.md5(clean_query.lower().encode()).hexdigest()}"
    cached = cache.get(cache_key)
    if cached:
        return cached

    url = f"{TOMTOM_BASE}/search/2/geocode/{quote(clean_query)}.json"
    resp = requests.get(
        url,
        params={"key": api_key, "limit": 1},
        timeout=12,
    )
    _raise_clean_http_error(resp, "TomTom Geocode")
    results = resp.json().get("results", [])
    if not results:
        raise ValueError(f"Could not find location: '{clean_query}'")

    top = results[0]
    pos = top["position"]
    result = {
        "lat": float(pos["lat"]),
        "lon": float(pos["lon"]),
        "label": top.get("address", {}).get("freeformAddress", clean_query),
    }
    cache.set(cache_key, result, timeout=3600)
    return result


def suggest_places(query: str) -> list[dict]:
    """Return city/country autocomplete suggestions via Geoapify Places Autocomplete (cached)."""
    api_key = getattr(settings, "GEOAPIFY_API_KEY", "")
    if not api_key:
        raise ValueError("GEOAPIFY_API_KEY is missing in backend/.env")

    clean_query = query.strip()
    if len(clean_query) < 3:
        return []

    cache_key = f"suggest:geoapify:{hashlib.md5(clean_query.lower().encode()).hexdigest()}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    resp = requests.get(
        GEOAPIFY_AUTOCOMPLETE_URL,
        params={
            "text": clean_query,
            "type": "city",
            "limit": 8,
            "format": "json",
            "apiKey": api_key,
        },
        timeout=8,
    )
    _raise_clean_http_error(resp, "Geoapify Autocomplete")

    suggestions: list[dict] = []
    seen_labels: set[str] = set()
    for item in resp.json().get("results", []):
        city = str(item.get("city") or item.get("address_line1") or "").strip()
        region = str(item.get("state_code") or item.get("state") or "").strip()
        country = str(item.get("country") or "").strip()

        parts = [p for p in (city, region, country) if p]
        label = ", ".join(dict.fromkeys(parts)) if parts else str(item.get("formatted", "")).strip()
        if not label or label in seen_labels:
            continue
        seen_labels.add(label)

        suggestions.append(
            {
                "label": label,
                "lat": float(item.get("lat", 0.0)),
                "lon": float(item.get("lon", 0.0)),
            }
        )

    cache.set(cache_key, suggestions, timeout=3600)
    return suggestions


def _parse_tomtom_route(raw_route: dict, route_id: str, label: str) -> dict:
    summary = raw_route["summary"]
    points = []
    for leg in raw_route.get("legs", []):
        for pt in leg.get("points", []):
            points.append([float(pt["longitude"]), float(pt["latitude"])])

    return {
        "id": route_id,
        "label": label,
        "distance_miles": round(summary["lengthInMeters"] / METERS_PER_MILE, 2),
        "duration_minutes": round(summary["travelTimeInSeconds"] / 60.0, 1),
        "geometry": points,  # [[lon, lat], ...] for GeoJSON LineString
    }


def _fetch_tomtom_routes(
    origin: dict,
    destination: dict,
    depart_at: datetime,
    load_weight_lbs: float,
    via_point: tuple[float, float] | None = None,
    max_alternatives: int = 2,
) -> list[dict]:
    api_key = settings.ROUTING_API_KEY
    if via_point:
        coords_path = (
            f"{origin['lat']},{origin['lon']}:"
            f"{via_point[0]},{via_point[1]}:"
            f"{destination['lat']},{destination['lon']}"
        )
    else:
        coords_path = f"{origin['lat']},{origin['lon']}:{destination['lat']},{destination['lon']}"

    url = f"{TOMTOM_BASE}/routing/1/calculateRoute/{coords_path}/json"
    # Convert cargo weight (lb -> kg) + typical tractor-trailer base (~35,000 lb -> ~15,875 kg)
    total_vehicle_kg = int((load_weight_lbs + 35000) * 0.453592)

    depart_utc = depart_at.astimezone(timezone.utc)
    now_utc = datetime.now(timezone.utc)
    depart_param = (
        "now"
        if depart_utc <= now_utc + timedelta(minutes=1)
        else depart_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    )

    params = {
        "key": api_key,
        "travelMode": "truck",
        "vehicleWeight": total_vehicle_kg,
        "routeType": "fastest",
        "traffic": "true",
        "maxAlternatives": max_alternatives,
        "departAt": depart_param,
    }
    resp = requests.get(url, params=params, timeout=20)
    _raise_clean_http_error(resp, "TomTom Routing")
    return resp.json().get("routes", [])


def fetch_three_routes(
    origin: dict,
    destination: dict,
    depart_at: datetime,
    load_weight_lbs: float,
) -> list[dict]:
    """Fetch up to 3 distinct truck routes, trying midpoint-offset fallbacks if needed."""
    cache_key = (
        f"routes:{round(origin['lat'], 4)},{round(origin['lon'], 4)}:"
        f"{round(destination['lat'], 4)},{round(destination['lon'], 4)}:"
        f"{int(load_weight_lbs)}:{depart_at.strftime('%Y%m%d%H')}"
    )
    cached = cache.get(cache_key)
    if cached:
        return cached

    raw_routes = _fetch_tomtom_routes(
        origin, destination, depart_at, load_weight_lbs, max_alternatives=2
    )

    parsed: list[dict] = []
    seen_signatures: set[tuple] = set()

    for idx, r in enumerate(raw_routes):
        item = _parse_tomtom_route(r, f"route-{idx + 1}", f"Route {idx + 1}")
        sig = (round(item["distance_miles"], 0), round(item["duration_minutes"], 0))
        if sig not in seen_signatures:
            seen_signatures.add(sig)
            parsed.append(item)

    # Fallback: if TomTom returned < 3 routes, generate perpendicular detour routes
    if len(parsed) < 3:
        mid_lat = (origin["lat"] + destination["lat"]) / 2
        mid_lon = (origin["lon"] + destination["lon"]) / 2
        d_lat = destination["lat"] - origin["lat"]
        d_lon = destination["lon"] - origin["lon"]
        for sign in (0.18, -0.18, 0.30, -0.30):
            if len(parsed) >= 3:
                break
            via_lat = mid_lat - d_lon * sign
            via_lon = mid_lon + d_lat * sign
            try:
                extra = _fetch_tomtom_routes(
                    origin,
                    destination,
                    depart_at,
                    load_weight_lbs,
                    via_point=(via_lat, via_lon),
                    max_alternatives=0,
                )
                for r in extra:
                    item = _parse_tomtom_route(
                        r, f"route-{len(parsed) + 1}", f"Route {len(parsed) + 1}"
                    )
                    sig = (round(item["distance_miles"], 0), round(item["duration_minutes"], 0))
                    if sig not in seen_signatures:
                        seen_signatures.add(sig)
                        parsed.append(item)
                        break
            except (NoRouteFoundError, requests.RequestException):
                continue

    if not parsed:
        raise ValueError("No drivable truck routes found between origin and destination.")

    result = parsed[:3]
    cache.set(cache_key, result, timeout=900)
    return result


def sample_route_checkpoints(
    route: dict,
    interval_miles: int,
    depart_at: datetime,
) -> list[dict]:
    """
    Walk along route geometry and sample checkpoints every `interval_miles` (10, 25, or 50),
    plus Start (0 mi) and Destination, with interpolated ETA at each checkpoint.
    """
    coords = route["geometry"]
    if len(coords) < 2:
        return []

    total_miles = route["distance_miles"] or 1.0
    total_seconds = route["duration_minutes"] * 60.0

    # Build cumulative distance table
    cum_miles = [0.0]
    for i in range(1, len(coords)):
        lon1, lat1 = coords[i - 1]
        lon2, lat2 = coords[i]
        cum_miles.append(cum_miles[-1] + haversine_miles(lat1, lon1, lat2, lon2))

    polyline_total = cum_miles[-1] or 1.0
    # Target sample distances (in polyline miles)
    scale = total_miles / polyline_total
    targets = [0.0]
    d = float(interval_miles)
    while d < total_miles - (interval_miles * 0.15):
        targets.append(d)
        d += float(interval_miles)
    targets.append(total_miles)

    checkpoints = []
    seg_idx = 0

    for i, target_mile in enumerate(targets):
        poly_target = target_mile / scale
        while seg_idx < len(cum_miles) - 2 and cum_miles[seg_idx + 1] < poly_target:
            seg_idx += 1

        d0, d1 = cum_miles[seg_idx], cum_miles[seg_idx + 1]
        frac = 0.0 if d1 == d0 else max(0.0, min(1.0, (poly_target - d0) / (d1 - d0)))
        lon0, lat0 = coords[seg_idx]
        lon1, lat1 = coords[seg_idx + 1]

        cp_lon = lon0 + (lon1 - lon0) * frac
        cp_lat = lat0 + (lat1 - lat0) * frac

        eta_seconds = (target_mile / total_miles) * total_seconds
        eta_dt = depart_at + timedelta(seconds=eta_seconds)

        # Segment miles represented by this checkpoint for Severe/High mile totals
        if i == len(targets) - 1:
            segment_miles = 0.0
        else:
            segment_miles = targets[i + 1] - target_mile

        checkpoints.append(
            {
                "index": i,
                "mile_marker": round(target_mile, 1),
                "segment_miles": round(segment_miles, 2),
                "lat": round(cp_lat, 5),
                "lon": round(cp_lon, 5),
                "eta_iso": eta_dt.astimezone(timezone.utc).isoformat(),
            }
        )

    return checkpoints