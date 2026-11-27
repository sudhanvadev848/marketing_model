"""Read browsing sessions, count paths, and assign navigation profiles."""

import gzip
from collections import Counter
from typing import NamedTuple

import pandas as pd


POLAND = "Poland"
OTHER_COUNTRIES = "Other known countries"
SHOP_CATEGORIES = {1: "trousers", 2: "skirts", 3: "blouses", 4: "sale"}


class Session(NamedTuple):
    session_id: int
    pages: tuple[str, ...]
    country_group: str | None = None


class PathCount(NamedTuple):
    pages: tuple[str, ...]
    sessions: int
    support: float


def iter_msnbc_sessions(path):
    """Stream the gzip file and use its header to decode numeric category IDs."""
    with gzip.open(path, "rt", encoding="ascii") as source:
        category_marker = next(
            (line for line in source if line.startswith("% Different categories")),
            None,
        )
        if category_marker is None:
            raise ValueError("The MSNBC file is missing its category header.")

        categories = next((line.split() for line in source if line.strip()), [])
        if not categories or categories[0].startswith("%"):
            raise ValueError("The MSNBC category list is empty.")

        for line in source:
            if line.strip() == "% Sequences:":
                break
        else:
            raise ValueError("The MSNBC file is missing its sequence header.")

        name_by_code = dict(enumerate(categories, start=1))
        for session_id, line in enumerate(source, start=1):
            if line.strip():
                pages = tuple(name_by_code[int(code)] for code in line.split())
                yield Session(session_id, pages)


def country_group_for_code(code):
    """Use the UCI codebook, including unidentified and domain-only codes."""
    if code == 29:
        return POLAND
    if 1 <= code <= 42 and code != 12:
        return OTHER_COUNTRIES
    return None


def load_shop_clickstream(path):
    """Return the source click count and the sessions reconstructed from it."""
    columns = ["session ID", "order", "page 1 (main category)", "country"]
    clicks = pd.read_csv(path, sep=";", usecols=columns, dtype=int)
    if clicks.duplicated(["session ID", "order"]).any():
        raise ValueError("The retail clickstream has duplicate orders in a session.")

    sessions = []
    sorted_clicks = clicks.sort_values(["session ID", "order"])
    for session_id, group in sorted_clicks.groupby("session ID", sort=False):
        pages = tuple(SHOP_CATEGORIES[code] for code in group["page 1 (main category)"])
        country_codes = group["country"].unique()
        country_group = None
        if len(country_codes) == 1:
            country_group = country_group_for_code(country_codes[0])
        sessions.append(Session(session_id, pages, country_group))
    return len(clicks), sessions


def session_paths(pages):
    """Collect the distinct adjacent pairs and triples in one session."""
    paths = set()
    for length in (2, 3):
        for start in range(len(pages) - length + 1):
            paths.add(pages[start : start + length])
    return paths


def mine_paths(sessions, minimum_support):
    """Return the session total and all paths meeting the support cutoff."""
    if not 0 < minimum_support <= 1:
        raise ValueError("Minimum support must be greater than 0 and at most 1.")

    total = 0
    counts = Counter()
    for session in sessions:
        total += 1
        counts.update(session_paths(session.pages))

    frequent_paths = []
    for pages, count in counts.items():
        support = count / total
        if support >= minimum_support:
            frequent_paths.append(PathCount(pages, count, support))

    frequent_paths.sort(key=lambda path: (-path.sessions, -len(path.pages), path.pages))
    return total, frequent_paths


def format_path(pages):
    return " → ".join(pages)


def path_table(frequent_paths):
    rows = [
        (format_path(path.pages), path.sessions, path.support) for path in frequent_paths
    ]
    return pd.DataFrame(rows, columns=["path", "sessions", "support"])


def choose_profile(pages, path_ranks):
    """Use the longest matching path, then its rank by support."""
    if len(pages) == 1:
        return "single_click"

    matches = session_paths(pages).intersection(path_ranks)
    best = min(matches, key=lambda path: (-len(path), path_ranks[path]), default=None)
    if best is None:
        return "other_multi_click"
    return f"path_{path_ranks[best]:02d}"


def summarize_profiles(sessions, selected_paths):
    """Count each assigned profile and its country groups in one pass."""
    ranks = {path.pages: rank for rank, path in enumerate(selected_paths, start=1)}
    profile_counts = Counter()
    country_counts = Counter()
    for session in sessions:
        profile_id = choose_profile(session.pages, ranks)
        profile_counts[profile_id] += 1
        if session.country_group is not None:
            country_counts[profile_id, session.country_group] += 1

    total = sum(profile_counts.values())
    definitions = [
        (f"path_{rank:02d}", format_path(path.pages), path.support)
        for rank, path in enumerate(selected_paths, start=1)
    ]
    definitions.extend(
        [
            ("single_click", "Single-click session", None),
            ("other_multi_click", "Unmatched multi-click session", None),
        ]
    )
    rows = []
    for profile_id, label, support in definitions:
        size = profile_counts[profile_id]
        rows.append((profile_id, label, support, size, size / total if total else 0.0))

    profiles = pd.DataFrame(
        rows, columns=["profile_id", "profile", "path_support", "sessions", "profile_share"]
    )
    return profiles, country_counts
