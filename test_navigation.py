import gzip
import unittest
from collections import Counter
from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

from geography import correct_p_values, test_profile_geography as compare_geography
from navigation import (
    OTHER_COUNTRIES,
    POLAND,
    PathCount,
    Session,
    choose_profile,
    country_group_for_code,
    iter_msnbc_sessions,
    load_shop_clickstream,
    mine_paths,
    session_paths,
    summarize_profiles,
)


class PathMiningTests(unittest.TestCase):
    def test_only_adjacent_paths_in_original_order(self):
        self.assertEqual(
            session_paths(("a", "b", "c")),
            {("a", "b"), ("b", "c"), ("a", "b", "c")},
        )

    def test_repeated_path_counts_once_and_cutoff_is_inclusive(self):
        sessions = [Session(1, ("a", "a", "a")), Session(2, ("b",))]
        total, paths = mine_paths(sessions, minimum_support=0.5)
        self.assertEqual(total, 2)
        self.assertEqual(
            paths,
            [PathCount(("a", "a", "a"), 1, 0.5), PathCount(("a", "a"), 1, 0.5)],
        )
        self.assertEqual(mine_paths(sessions, minimum_support=0.51), (2, []))

    def test_empty_dataset_and_invalid_support(self):
        self.assertEqual(mine_paths([], minimum_support=0.5), (0, []))
        with self.assertRaises(ValueError):
            mine_paths([], minimum_support=0)

    def test_profiles_prefer_length_then_rank_and_have_fallbacks(self):
        ranks = {("a", "b"): 1, ("a", "b", "c"): 2, ("b", "c", "d"): 3}
        self.assertEqual(choose_profile(("a", "b", "c", "d"), ranks), "path_02")
        self.assertEqual(choose_profile(("b", "c", "d"), ranks), "path_03")
        self.assertEqual(choose_profile(("a",), ranks), "single_click")
        self.assertEqual(choose_profile(("c", "a"), ranks), "other_multi_click")

    def test_profile_size_and_path_support_use_different_counts(self):
        sessions = [
            Session(1, ("a", "b", "c"), POLAND),
            Session(2, ("a", "b"), OTHER_COUNTRIES),
            Session(3, ("a",)),
            Session(4, ("c", "a")),
        ]
        selected_paths = [PathCount(("a", "b"), 2, 0.5), PathCount(("a", "b", "c"), 1, 0.25)]
        profiles, countries = summarize_profiles(sessions, selected_paths)
        self.assertEqual(profiles["sessions"].tolist(), [1, 1, 1, 1])
        self.assertEqual(profiles["profile_share"].sum(), 1.0)
        self.assertEqual(profiles.loc[0, "path_support"], 0.5)
        self.assertEqual(countries, Counter({("path_01", OTHER_COUNTRIES): 1, ("path_02", POLAND): 1}))


class DataLoadingTests(unittest.TestCase):
    def test_msnbc_decoder_uses_file_header(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as folder:
            path = Path(folder) / "fixture.seq.gz"
            with gzip.open(path, "wt", encoding="ascii") as source:
                source.write("% Different categories found in input file:\n\nzeta alpha\n\n% Sequences:\n2 1\n")
            self.assertEqual(list(iter_msnbc_sessions(path)), [Session(1, ("alpha", "zeta"))])

    def test_shop_loader_sorts_clicks_and_preserves_unknown_sessions(self):
        with TemporaryDirectory(dir=Path(__file__).parent) as folder:
            path = Path(folder) / "fixture.csv"
            path.write_text(
                "session ID;order;page 1 (main category);country\n"
                "1;2;3;29\n1;1;1;29\n2;1;4;12\n3;1;2;44\n4;1;2;42\n",
                encoding="ascii",
            )
            rows, sessions = load_shop_clickstream(path)
        self.assertEqual(rows, 5)
        self.assertEqual(
            sessions,
            [
                Session(1, ("trousers", "blouses"), POLAND),
                Session(2, ("sale",)),
                Session(3, ("skirts",)),
                Session(4, ("skirts",), OTHER_COUNTRIES),
            ],
        )
        self.assertIsNone(country_group_for_code(99))


class GeographyTests(unittest.TestCase):
    def test_multiple_testing_matches_hand_calculation(self):
        bonferroni, fdr = correct_p_values([0.01, 0.04, 0.03])
        for observed, expected in zip(bonferroni, [0.03, 0.12, 0.09]):
            self.assertAlmostEqual(observed, expected)
        for observed, expected in zip(fdr, [0.055, 0.07333333333333333, 0.07333333333333333]):
            self.assertAlmostEqual(observed, expected)
        self.assertEqual(correct_p_values([]), ([], []))

    def test_valid_sparse_empty_and_missing_country_tables(self):
        profiles = pd.DataFrame(
            [("a", "A", 100), ("b", "B", 100), ("sparse", "Sparse", 1), ("empty", "Empty", 0)],
            columns=["profile_id", "profile", "sessions"],
        )
        countries = {
            ("a", POLAND): 80,
            ("a", OTHER_COUNTRIES): 20,
            ("b", POLAND): 20,
            ("b", OTHER_COUNTRIES): 80,
            ("sparse", POLAND): 1,
        }
        tests = compare_geography(profiles, countries, alpha=0.05)
        self.assertEqual(
            tests["test_status"].tolist(),
            ["Tested", "Tested", "Expected count below 5", "Missing profile or comparison group"],
        )
        self.assertTrue(tests.loc[0, "bonferroni_significant"])
        self.assertTrue(tests.loc[0, "fdr_significant"])
        self.assertAlmostEqual(tests.loc[0, "p_bonferroni"], 2 * tests.loc[0, "p_raw"])
        self.assertTrue(pd.isna(tests.loc[2, "p_raw"]))
        self.assertEqual(tests.loc[0, "poland_minus_other_pp"], 100 * (80 / 101 - 20 / 100))

        without_others = {key: value for key, value in countries.items() if key[1] == POLAND}
        missing = compare_geography(profiles, without_others, alpha=0.05)
        self.assertTrue(missing["test_status"].eq("Missing country group").all())
        self.assertTrue(missing["p_raw"].isna().all())


if __name__ == "__main__":
    unittest.main()
