"""Compare navigation profiles across two country groups."""

import pandas as pd
from scipy.stats import chi2_contingency, false_discovery_control

from navigation import OTHER_COUNTRIES, POLAND


def correct_p_values(p_values):
    """Use the same set of p-values for both multiple-testing corrections."""
    bonferroni = [min(p * len(p_values), 1.0) for p in p_values]
    fdr = false_discovery_control(p_values, method="by").tolist() if p_values else []
    return bonferroni, fdr


def test_profile_geography(profiles, country_counts, alpha):
    """Run a 2×2 Pearson chi-square test per profile when valid."""
    if not 0 < alpha < 1:
        raise ValueError("Alpha must be strictly between 0 and 1.")

    poland_total = sum(
        count for (_, group), count in country_counts.items() if group == POLAND
    )
    other_total = sum(
        count for (_, group), count in country_counts.items() if group == OTHER_COUNTRIES
    )

    rows = []
    valid_positions = []
    p_values = []
    for profile in profiles.itertuples(index=False):
        poland_count = country_counts.get((profile.profile_id, POLAND), 0)
        other_count = country_counts.get((profile.profile_id, OTHER_COUNTRIES), 0)
        poland_rate = poland_count / poland_total if poland_total else None
        other_rate = other_count / other_total if other_total else None
        both_groups = poland_total > 0 and other_total > 0
        row = {
            "profile_id": profile.profile_id,
            "profile": profile.profile,
            "poland_sessions": poland_count,
            "other_country_sessions": other_count,
            "unknown_country_sessions": profile.sessions - poland_count - other_count,
            "poland_profile_rate": poland_rate,
            "other_country_profile_rate": other_rate,
            "poland_minus_other_pp": 100 * (poland_rate - other_rate) if both_groups else None,
            "chi_square": None,
            "min_expected": None,
            "p_raw": None,
            "p_bonferroni": None,
            "p_fdr_by": None,
            "bonferroni_significant": None,
            "fdr_significant": None,
            "test_status": "Missing country group",
        }

        known_in_profile = poland_count + other_count
        if both_groups and 0 < known_in_profile < poland_total + other_total:
            table = [
                [poland_count, other_count],
                [poland_total - poland_count, other_total - other_count],
            ]
            result = chi2_contingency(table, correction=False)
            row["min_expected"] = float(result.expected_freq.min())
            if row["min_expected"] >= 5:
                row["chi_square"] = float(result.statistic)
                row["p_raw"] = float(result.pvalue)
                row["test_status"] = "Tested"
                valid_positions.append(len(rows))
                p_values.append(row["p_raw"])
            else:
                row["test_status"] = "Expected count below 5"
        elif both_groups:
            row["test_status"] = "Missing profile or comparison group"
        rows.append(row)

    bonferroni, fdr = correct_p_values(p_values)
    for position, adjusted_bonferroni, adjusted_fdr in zip(valid_positions, bonferroni, fdr):
        row = rows[position]
        row["p_bonferroni"] = adjusted_bonferroni
        row["p_fdr_by"] = adjusted_fdr
        row["bonferroni_significant"] = adjusted_bonferroni <= alpha
        row["fdr_significant"] = adjusted_fdr <= alpha
    return pd.DataFrame(rows)
