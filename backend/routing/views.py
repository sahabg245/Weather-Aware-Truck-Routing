from datetime import datetime, timezone

import requests
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from .services.recommender import summarize_and_rank_routes
from .services.routing_service import (
    fetch_three_routes,
    geocode_place,
    sample_route_checkpoints,
    suggest_places,
)
from .services.weather_service import (
    build_corridor_heatmap_grid,
    enrich_routes_with_weather,
)


class HealthCheckView(APIView):
    """GET / -> readiness probe for container hosts (e.g. Hugging Face Spaces)."""

    def get(self, _request):
        return Response({"status": "ok", "service": "Weather-Aware Truck Routing API"})


class SuggestPlacesView(APIView):
    """GET /api/suggest-places/?q=Chic -> returns city/region autocomplete suggestions."""

    def get(self, request):
        q = str(request.query_params.get("q", "")).strip()
        if len(q) < 3:
            return Response({"suggestions": []})
        try:
            suggestions = suggest_places(q)
            return Response({"suggestions": suggestions})
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except requests.RequestException as exc:
            return Response(
                {"error": f"External autocomplete API error: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )


class AnalyzeRoutesView(APIView):
    """
    POST /api/analyze-routes/
    Accepts origin, destination, departure_time, load_weight, and interval_miles (10/25/50).
    Returns 3 ranked truck routes with ETA-matched weather risks and a 0-48h corridor heatmap grid.
    """

    def post(self, request):
        data = request.data
        origin_text = str(data.get("origin", "")).strip()
        dest_text = str(data.get("destination", "")).strip()
        departure_raw = data.get("departure_time")

        if not origin_text or not dest_text:
            return Response(
                {"error": "Both origin and destination are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            load_weight = float(data.get("load_weight", 0))
            if load_weight < 0:
                raise ValueError
        except (TypeError, ValueError):
            return Response(
                {"error": "load_weight must be a non-negative number (lbs)."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            interval_miles = int(data.get("interval_miles", 25))
            if interval_miles not in (10, 25, 50):
                raise ValueError
        except (TypeError, ValueError):
            return Response(
                {"error": "interval_miles must be 10, 25, or 50."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            if departure_raw:
                depart_at = datetime.fromisoformat(str(departure_raw).replace("Z", "+00:00"))
                if depart_at.tzinfo is None:
                    depart_at = depart_at.replace(tzinfo=timezone.utc)
            else:
                depart_at = datetime.now(timezone.utc)
        except ValueError:
            return Response(
                {"error": "Invalid departure_time ISO format."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            origin = geocode_place(origin_text)
            destination = geocode_place(dest_text)
            routes = fetch_three_routes(origin, destination, depart_at, load_weight)

            for route in routes:
                route["checkpoints"] = sample_route_checkpoints(
                    route, interval_miles, depart_at
                )

            enrich_routes_with_weather(routes, load_weight)
            ranked_routes = summarize_and_rank_routes(routes)
            heatmap = build_corridor_heatmap_grid(ranked_routes, depart_at, load_weight)

            return Response(
                {
                    "origin": origin,
                    "destination": destination,
                    "departure_time": depart_at.isoformat(),
                    "load_weight": load_weight,
                    "interval_miles": interval_miles,
                    "routes": ranked_routes,
                    "heatmap": heatmap,
                }
            )
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except requests.RequestException as exc:
            return Response(
                {"error": f"External routing/weather API error: {exc}"},
                status=status.HTTP_502_BAD_GATEWAY,
            )
