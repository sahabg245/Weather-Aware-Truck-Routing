from dataclasses import dataclass
from enum import IntEnum


class RiskLevel(IntEnum):
    """Numeric severity order matching the PDF risk tiers."""
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def label(self) -> str:
        return {
            RiskLevel.LOW: "Low",
            RiskLevel.MODERATE: "Moderate",
            RiskLevel.HIGH: "High",
            RiskLevel.SEVERE: "Severe",
            RiskLevel.NO_TRAVEL: "No Travel",
        }[self]


@dataclass(frozen=True)
class CheckpointRiskResult:
    wind_risk: RiskLevel
    rain_risk: RiskLevel
    snow_risk: RiskLevel
    overall_risk: RiskLevel
    risk_label: str
    reasons: list[str]


def classify_wind(wind_mph: float, load_weight_lbs: float) -> tuple[RiskLevel, str | None]:
    """
    Classify wind speed (mph) and apply PDF load-weight escalation rules:
      - >= 55 mph -> No Travel for any load
      - 45-54 mph + >30,000 lb -> No Travel (otherwise Severe)
      - 35-44 mph + >40,000 lb -> Severe (otherwise High)
      - 25-34 mph -> Moderate
      - < 25 mph -> Low
    """
    if wind_mph >= 55:
        return RiskLevel.NO_TRAVEL, f"Wind {wind_mph:.1f} mph (>=55 mph -> No Travel)"

    if 45 <= wind_mph < 55:
        if load_weight_lbs > 30000:
            return (
                RiskLevel.NO_TRAVEL,
                f"Wind {wind_mph:.1f} mph with load {load_weight_lbs:,.0f} lb (>30,000 lb -> No Travel)",
            )
        return RiskLevel.SEVERE, f"Wind {wind_mph:.1f} mph (45-54 mph -> Severe)"

    if 35 <= wind_mph < 45:
        if load_weight_lbs > 40000:
            return (
                RiskLevel.SEVERE,
                f"Wind {wind_mph:.1f} mph with load {load_weight_lbs:,.0f} lb (>40,000 lb -> Severe)",
            )
        return RiskLevel.HIGH, f"Wind {wind_mph:.1f} mph (35-44 mph -> High)"

    if 25 <= wind_mph < 35:
        return RiskLevel.MODERATE, f"Wind {wind_mph:.1f} mph (25-34 mph -> Moderate)"

    return RiskLevel.LOW, None


def classify_rain(rain_in_hr: float) -> tuple[RiskLevel, str | None]:
    """
    Classify rain rate (in/hr):
      - > 1.00 -> No Travel
      - 0.50 - 1.00 -> Severe
      - 0.25 - 0.50 -> High
      - 0.10 - 0.25 -> Moderate
      - < 0.10 -> Low
    """
    if rain_in_hr > 1.00:
        return RiskLevel.NO_TRAVEL, f"Rain {rain_in_hr:.2f} in/hr (>1.00 -> No Travel)"
    if rain_in_hr > 0.50:
        return RiskLevel.SEVERE, f"Rain {rain_in_hr:.2f} in/hr (0.50-1.00 -> Severe)"
    if rain_in_hr > 0.25:
        return RiskLevel.HIGH, f"Rain {rain_in_hr:.2f} in/hr (0.25-0.50 -> High)"
    if rain_in_hr >= 0.10:
        return RiskLevel.MODERATE, f"Rain {rain_in_hr:.2f} in/hr (0.10-0.25 -> Moderate)"
    return RiskLevel.LOW, None


def classify_snow(snow_in_hr: float) -> tuple[RiskLevel, str | None]:
    """
    Classify snow rate (in/hr):
      - > 3.0 -> No Travel
      - 2.0 - 3.0 -> Severe
      - 1.0 - 2.0 -> High
      - 0.5 - 1.0 -> Moderate
      - < 0.5 -> Low
    """
    if snow_in_hr > 3.0:
        return RiskLevel.NO_TRAVEL, f"Snow {snow_in_hr:.2f} in/hr (>3.0 -> No Travel)"
    if snow_in_hr > 2.0:
        return RiskLevel.SEVERE, f"Snow {snow_in_hr:.2f} in/hr (2.0-3.0 -> Severe)"
    if snow_in_hr > 1.0:
        return RiskLevel.HIGH, f"Snow {snow_in_hr:.2f} in/hr (1.0-2.0 -> High)"
    if snow_in_hr >= 0.5:
        return RiskLevel.MODERATE, f"Snow {snow_in_hr:.2f} in/hr (0.5-1.0 -> Moderate)"
    return RiskLevel.LOW, None


def evaluate_checkpoint( 
    wind_mph: float,
    rain_in_hr: float,
    snow_in_hr: float,
    load_weight_lbs: float,
) -> CheckpointRiskResult:
    """Compute overall checkpoint risk as the worst hazard across wind, rain, and snow."""
    wind_risk, wind_reason = classify_wind(wind_mph, load_weight_lbs)
    rain_risk, rain_reason = classify_rain(rain_in_hr)
    snow_risk, snow_reason = classify_snow(snow_in_hr)

    overall = max(wind_risk, rain_risk, snow_risk)
    reasons = [r for r in (wind_reason, rain_reason, snow_reason) if r is not None]
    if not reasons:
        reasons = ["Clear / Low weather risk"]

    return CheckpointRiskResult(
        wind_risk=wind_risk,
        rain_risk=rain_risk,
        snow_risk=snow_risk,
        overall_risk=overall,
        risk_label=overall.label,
        reasons=reasons,
    )