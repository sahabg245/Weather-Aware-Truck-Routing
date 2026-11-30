from .risk_engine import RiskLevel


def summarize_and_rank_routes(routes: list[dict]) -> list[dict]:
    """
    Summarize risk miles per route and rank them using PDF priority order:
      (0. Avoid No Travel miles first)
      1. Fewest Severe miles
      2. Fewest High miles
      3. Lowest average risk
      4. Shortest travel time
    Expects each route dict to contain:
      - duration_minutes: float
      - distance_miles: float
      - checkpoints: list of dicts with {"risk_score": int (1..5), "segment_miles": float}
    """
    for route in routes:
        checkpoints = route.get("checkpoints", [])
        no_travel_miles = 0.0
        severe_miles = 0.0
        high_miles = 0.0
        moderate_miles = 0.0
        low_miles = 0.0
        weighted_risk_sum = 0.0
        total_segment_miles = 0.0

        for cp in checkpoints:
            seg = float(cp.get("segment_miles", 0.0))
            score = int(cp["risk_score"])
            total_segment_miles += seg
            weighted_risk_sum += score * seg

            if score == RiskLevel.NO_TRAVEL:
                no_travel_miles += seg
            elif score == RiskLevel.SEVERE:
                severe_miles += seg
            elif score == RiskLevel.HIGH:
                high_miles += seg
            elif score == RiskLevel.MODERATE:
                moderate_miles += seg
            else:
                low_miles += seg

        avg_risk = (
            round(weighted_risk_sum / total_segment_miles, 3)
            if total_segment_miles > 0
            else 1.0
        )

        route["summary"] = {
            "no_travel_miles": round(no_travel_miles, 1),
            "severe_miles": round(severe_miles, 1),
            "high_miles": round(high_miles, 1),
            "moderate_miles": round(moderate_miles, 1),
            "low_miles": round(low_miles, 1),
            "avg_risk_score": avg_risk,
            "has_no_travel": no_travel_miles > 0,
        }

    ranked = sorted(
        routes,
        key=lambda r: (
            r["summary"]["no_travel_miles"],
            r["summary"]["severe_miles"],
            r["summary"]["high_miles"],
            r["summary"]["avg_risk_score"],
            r["duration_minutes"],
        ),
    )

    for idx, route in enumerate(ranked):
        route["rank"] = idx + 1
        route["is_recommended"] = idx == 0

    return ranked