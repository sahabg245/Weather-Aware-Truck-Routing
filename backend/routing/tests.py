from django.test import SimpleTestCase
from routing.services.risk_engine import RiskLevel, evaluate_checkpoint
from routing.services.recommender import summarize_and_rank_routes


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