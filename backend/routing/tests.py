from datetime import datetime, timezone
from unittest.mock import Mock, patch

from django.test import SimpleTestCase
from routing.services.risk_engine import RiskLevel, evaluate_checkpoint
from routing.services.recommender import summarize_and_rank_routes
from routing.services.routing_service import (
    _raise_clean_http_error,
    fetch_three_routes,
)


def tomtom_route(distance_meters, travel_time_seconds, longitude):
    return {
        "summary": {
            "lengthInMeters": distance_meters,
            "travelTimeInSeconds": travel_time_seconds,
        },
        "legs": [
            {
                "points": [
                    {"longitude": longitude, "latitude": 41.0},
                    {"longitude": longitude + 1, "latitude": 42.0},
                ]
            }
        ],
    }


class RouteFallbackTests(SimpleTestCase):
    def test_no_route_for_one_waypoint_continues_to_next_fallback(self):
        origin = {"lat": 41.0, "lon": -88.0}
        destination = {"lat": 39.0, "lon": -86.0}
        depart_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
        route_responses = iter(
            [
                [
                    tomtom_route(160934, 3600, -88.0),
                ],
                [
                    tomtom_route(180000, 4200, -87.5),
                ],
                [
                    tomtom_route(200000, 4800, -86.5),
                ],
            ]
        )
        no_route_response = Mock(
            ok=False,
            status_code=400,
            text="NO_ROUTE_FOUND",
        )
        no_route_response.json.return_value = {"errorText": "NO_ROUTE_FOUND"}
        fallback_attempts = 0

        def fetch_candidate(*_args, via_point=None, **_kwargs):
            nonlocal fallback_attempts
            if via_point is None:
                return next(route_responses)
            fallback_attempts += 1
            if fallback_attempts == 1:
                _raise_clean_http_error(no_route_response, "TomTom Routing")
            return next(route_responses)

        with (
            patch("routing.services.routing_service.cache") as route_cache,
            patch(
                "routing.services.routing_service._fetch_tomtom_routes",
                side_effect=fetch_candidate,
            ),
        ):
            route_cache.get.return_value = None
            routes = fetch_three_routes(origin, destination, depart_at, 42000)

        self.assertEqual(len(routes), 3)
        self.assertEqual(fallback_attempts, 3)

    def test_returns_available_routes_when_all_fallbacks_have_no_route(self):
        origin = {"lat": 41.0, "lon": -88.0}
        destination = {"lat": 39.0, "lon": -86.0}
        depart_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
        no_route_response = Mock(
            ok=False,
            status_code=400,
            text="NO_ROUTE_FOUND",
        )
        no_route_response.json.return_value = {"errorText": "NO_ROUTE_FOUND"}
        fallback_attempts = 0

        def fetch_candidate(*_args, via_point=None, **_kwargs):
            nonlocal fallback_attempts
            if via_point is None:
                return [tomtom_route(160934, 3600, -88.0)]
            fallback_attempts += 1
            _raise_clean_http_error(no_route_response, "TomTom Routing")

        with (
            patch("routing.services.routing_service.cache") as route_cache,
            patch(
                "routing.services.routing_service._fetch_tomtom_routes",
                side_effect=fetch_candidate,
            ),
        ):
            route_cache.get.return_value = None
            routes = fetch_three_routes(origin, destination, depart_at, 42000)

        self.assertEqual(len(routes), 1)
        self.assertEqual(fallback_attempts, 4)

    def test_fallback_does_not_swallow_authentication_errors(self):
        origin = {"lat": 41.0, "lon": -88.0}
        destination = {"lat": 39.0, "lon": -86.0}
        depart_at = datetime(2026, 1, 1, tzinfo=timezone.utc)
        no_routes_error = ValueError("TomTom authentication failed.")

        with (
            patch("routing.services.routing_service.cache") as route_cache,
            patch(
                "routing.services.routing_service._fetch_tomtom_routes",
                side_effect=[
                    [tomtom_route(160934, 3600, -88.0)],
                    no_routes_error,
                ],
            ),
        ):
            route_cache.get.return_value = None
            with self.assertRaisesRegex(ValueError, "authentication failed"):
                fetch_three_routes(origin, destination, depart_at, 42000)


class RiskEngineTests(SimpleTestCase):
    def test_wind_thresholds_standard_load(self):
        self.assertEqual(evaluate_checkpoint(24.9, 0, 0, 20000).overall_risk, RiskLevel.LOW)
        self.assertEqual(evaluate_checkpoint(25.0, 0, 0, 20000).overall_risk, RiskLevel.MODERATE)
        self.assertEqual(evaluate_checkpoint(35.0, 0, 0, 20000).overall_risk, RiskLevel.HIGH)
        self.assertEqual(evaluate_checkpoint(45.0, 0, 0, 20000).overall_risk, RiskLevel.SEVERE)
        self.assertEqual(evaluate_checkpoint(55.0, 0, 0, 20000).overall_risk, RiskLevel.NO_TRAVEL)

    def test_load_weight_escalation_rules(self):
        # 45-54 mph + >30,000 lb -> No Travel
        self.assertEqual(evaluate_checkpoint(46.0, 0, 0, 30000).overall_risk, RiskLevel.SEVERE)
        self.assertEqual(evaluate_checkpoint(46.0, 0, 0, 30001).overall_risk, RiskLevel.NO_TRAVEL)

        # 35-44 mph + >40,000 lb -> Severe
        self.assertEqual(evaluate_checkpoint(38.0, 0, 0, 40000).overall_risk, RiskLevel.HIGH)
        self.assertEqual(evaluate_checkpoint(38.0, 0, 0, 40001).overall_risk, RiskLevel.SEVERE)

    def test_rain_and_snow_thresholds(self):
        self.assertEqual(evaluate_checkpoint(5, 0.09, 0, 20000).overall_risk, RiskLevel.LOW)
        self.assertEqual(evaluate_checkpoint(5, 0.15, 0, 20000).overall_risk, RiskLevel.MODERATE)
        self.assertEqual(evaluate_checkpoint(5, 0.35, 0, 20000).overall_risk, RiskLevel.HIGH)
        self.assertEqual(evaluate_checkpoint(5, 0.75, 0, 20000).overall_risk, RiskLevel.SEVERE)
        self.assertEqual(evaluate_checkpoint(5, 1.05, 0, 20000).overall_risk, RiskLevel.NO_TRAVEL)

        self.assertEqual(evaluate_checkpoint(5, 0, 0.4, 20000).overall_risk, RiskLevel.LOW)
        self.assertEqual(evaluate_checkpoint(5, 0, 0.7, 20000).overall_risk, RiskLevel.MODERATE)
        self.assertEqual(evaluate_checkpoint(5, 0, 1.5, 20000).overall_risk, RiskLevel.HIGH)
        self.assertEqual(evaluate_checkpoint(5, 0, 2.5, 20000).overall_risk, RiskLevel.SEVERE)
        self.assertEqual(evaluate_checkpoint(5, 0, 3.1, 20000).overall_risk, RiskLevel.NO_TRAVEL)


class RecommenderTests(SimpleTestCase):
    def test_recommendation_tie_breakers(self):
        routes = [
            {
                "id": "fast-but-severe",
                "duration_minutes": 180,
                "distance_miles": 150,
                "checkpoints": [{"risk_score": RiskLevel.SEVERE, "segment_miles": 25}],
            },
            {
                "id": "longer-but-fewer-high",
                "duration_minutes": 240,
                "distance_miles": 170,
                "checkpoints": [{"risk_score": RiskLevel.LOW, "segment_miles": 25}],
            },
            {
                "id": "medium-high-miles",
                "duration_minutes": 200,
                "distance_miles": 160,
                "checkpoints": [{"risk_score": RiskLevel.HIGH, "segment_miles": 25}],
            },
        ]
        ranked = summarize_and_rank_routes(routes)
        self.assertEqual([r["id"] for r in ranked], [
            "longer-but-fewer-high",
            "medium-high-miles",
            "fast-but-severe",
        ])
        self.assertTrue(ranked[0]["is_recommended"])