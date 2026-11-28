"""Backend API server and static frontend host for Web Navigation Profiling."""

import argparse
import functools
import json
import mimetypes
import threading
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import pandas as pd

from geography import test_profile_geography
from navigation import (
    SHOP_CATEGORIES,
    choose_profile,
    format_path,
    iter_msnbc_sessions,
    load_shop_clickstream,
    mine_paths,
    path_table,
    summarize_profiles,
)

BASE_DIR = Path(__file__).resolve().parent
RAW_DIR = BASE_DIR / "data" / "raw"
OUTPUT_DIR = BASE_DIR / "outputs"
FRONTEND_DIR = BASE_DIR / "frontend"

MSNBC_FILE = RAW_DIR / "msnbc990928.seq.gz"
RETAIL_FILE = RAW_DIR / "e-shop clothing 2008.csv"
ONLINE_SHOPPERS_FILE = RAW_DIR / "online_shoppers_intention.csv"

DEFAULT_MIN_SUPPORT = 0.005
DEFAULT_ALPHA = 0.05
DEFAULT_MAX_PROFILES = 10

_CACHE_LOCK = threading.Lock()
_RESULTS_CACHE: dict[tuple[float, float, int], dict] = {}
_RETAIL_SESSIONS_CACHE: tuple[int, list] | None = None
_ONLINE_SUMMARY_CACHE: list[dict] | None = None


def _df_to_records(df: pd.DataFrame) -> list[dict]:
    """Convert DataFrame to JSON-safe list of dicts (NaN -> None)."""
    clean = df.where(pd.notnull(df), None)
    records = clean.to_dict(orient="records")
    for row in records:
        for key, val in row.items():
            if pd.isna(val):
                row[key] = None
    return records


def _get_msnbc_categories() -> list[str]:
    """Read MSNBC category names from the gzip header."""
    import gzip

    with gzip.open(MSNBC_FILE, "rt", encoding="ascii") as source:
        for line in source:
            if line.startswith("% Different categories"):
                break
        for line in source:
            if line.strip():
                return line.split()
    return []


def _get_retail_sessions():
    global _RETAIL_SESSIONS_CACHE
    if _RETAIL_SESSIONS_CACHE is None:
        _RETAIL_SESSIONS_CACHE = load_shop_clickstream(RETAIL_FILE)
    return _RETAIL_SESSIONS_CACHE


def _summarize_online_shoppers() -> list[dict]:
    global _ONLINE_SUMMARY_CACHE
    if _ONLINE_SUMMARY_CACHE is not None:
        return _ONLINE_SUMMARY_CACHE

    csv_path = OUTPUT_DIR / "online_shoppers_by_region.csv"
    if csv_path.is_file():
        df = pd.read_csv(csv_path)
    else:
        raw = pd.read_csv(ONLINE_SHOPPERS_FILE)
        grouped = raw.groupby("Region", as_index=False).agg(
            sessions=("VisitorType", "size"),
            median_administrative_pages=("Administrative", "median"),
            median_informational_pages=("Informational", "median"),
            median_product_pages=("ProductRelated", "median"),
        )
        visitor_counts = (
            pd.crosstab(raw["Region"], raw["VisitorType"])
            .rename(columns=lambda c: f"visitors_{c}")
            .reset_index()
        )
        df = grouped.merge(visitor_counts, on="Region", how="left").sort_values("Region")

    _ONLINE_SUMMARY_CACHE = _df_to_records(df)
    return _ONLINE_SUMMARY_CACHE


def _load_default_from_outputs() -> dict | None:
    """Load precomputed CSV outputs for instant startup when default params are used."""
    required = [
        "msnbc_paths.csv",
        "msnbc_profiles.csv",
        "retail_paths.csv",
        "retail_profiles.csv",
        "retail_geography_tests.csv",
        "online_shoppers_by_region.csv",
    ]
    if not all((OUTPUT_DIR / name).is_file() for name in required):
        return None

    msnbc_paths = pd.read_csv(OUTPUT_DIR / "msnbc_paths.csv")
    msnbc_profiles = pd.read_csv(OUTPUT_DIR / "msnbc_profiles.csv")
    retail_paths = pd.read_csv(OUTPUT_DIR / "retail_paths.csv")
    retail_profiles = pd.read_csv(OUTPUT_DIR / "retail_profiles.csv")
    retail_geo = pd.read_csv(OUTPUT_DIR / "retail_geography_tests.csv")
    online_regions = pd.read_csv(OUTPUT_DIR / "online_shoppers_by_region.csv")

    return _build_payload(
        msnbc_total=int(msnbc_profiles["sessions"].sum()),
        retail_total=int(retail_profiles["sessions"].sum()),
        online_total=int(online_regions["sessions"].sum()),
        min_support=DEFAULT_MIN_SUPPORT,
        alpha=DEFAULT_ALPHA,
        max_profiles=DEFAULT_MAX_PROFILES,
        msnbc_paths=_df_to_records(msnbc_paths),
        msnbc_profiles=_df_to_records(msnbc_profiles),
        retail_paths=_df_to_records(retail_paths),
        retail_profiles=_df_to_records(retail_profiles),
        retail_geography_tests=_df_to_records(retail_geo),
        online_shoppers_by_region=_df_to_records(online_regions),
    )


def _build_payload(
    *,
    msnbc_total: int,
    retail_total: int,
    online_total: int,
    min_support: float,
    alpha: float,
    max_profiles: int,
    msnbc_paths: list[dict],
    msnbc_profiles: list[dict],
    retail_paths: list[dict],
    retail_profiles: list[dict],
    retail_geography_tests: list[dict],
    online_shoppers_by_region: list[dict],
) -> dict:
    tested = [r for r in retail_geography_tests if r.get("test_status") == "Tested"]
    bonferroni_sig = sum(1 for r in tested if r.get("bonferroni_significant") is True)
    fdr_sig = sum(1 for r in tested if r.get("fdr_significant") is True)
    poland_total = sum(int(r.get("poland_sessions") or 0) for r in retail_geography_tests)
    other_total = sum(int(r.get("other_country_sessions") or 0) for r in retail_geography_tests)
    unknown_total = sum(int(r.get("unknown_country_sessions") or 0) for r in retail_geography_tests)

    return {
        "config": {
            "min_support": min_support,
            "alpha": alpha,
            "max_profiles": max_profiles,
        },
        "summary": {
            "msnbc_sessions": msnbc_total,
            "msnbc_frequent_paths": len(msnbc_paths),
            "retail_sessions": retail_total,
            "retail_frequent_paths": len(retail_paths),
            "online_shoppers_sessions": online_total,
            "tested_profiles": len(tested),
            "bonferroni_significant": bonferroni_sig,
            "fdr_significant": fdr_sig,
            "poland_sessions": poland_total,
            "other_country_sessions": other_total,
            "unknown_country_sessions": unknown_total,
        },
        "categories": {
            "msnbc": _get_msnbc_categories(),
            "retail": list(SHOP_CATEGORIES.values()),
        },
        "msnbc_paths": msnbc_paths,
        "msnbc_profiles": msnbc_profiles,
        "retail_paths": retail_paths,
        "retail_profiles": retail_profiles,
        "retail_geography_tests": retail_geography_tests,
        "online_shoppers_by_region": online_shoppers_by_region,
    }


def compute_results(min_support: float, alpha: float, max_profiles: int) -> dict:
    """Compute or return cached navigation profiling and chi-square results."""
    key = (round(min_support, 6), round(alpha, 6), int(max_profiles))
    with _CACHE_LOCK:
        if key in _RESULTS_CACHE:
            return _RESULTS_CACHE[key]

    if key == (DEFAULT_MIN_SUPPORT, DEFAULT_ALPHA, DEFAULT_MAX_PROFILES):
        precomputed = _load_default_from_outputs()
        if precomputed is not None:
            with _CACHE_LOCK:
                _RESULTS_CACHE[key] = precomputed
            return precomputed

    msnbc_total, msnbc_frequent = mine_paths(iter_msnbc_sessions(MSNBC_FILE), min_support)
    msnbc_selected = msnbc_frequent[:max_profiles]
    msnbc_profiles_df, _ = summarize_profiles(iter_msnbc_sessions(MSNBC_FILE), msnbc_selected)

    _, retail_sessions = _get_retail_sessions()
    retail_total, retail_frequent = mine_paths(retail_sessions, min_support)
    retail_selected = retail_frequent[:max_profiles]
    retail_profiles_df, retail_countries = summarize_profiles(retail_sessions, retail_selected)
    retail_geo_df = test_profile_geography(retail_profiles_df, retail_countries, alpha)

    online_records = _summarize_online_shoppers()
    online_total = sum(int(r["sessions"]) for r in online_records)

    payload = _build_payload(
        msnbc_total=msnbc_total,
        retail_total=retail_total,
        online_total=online_total,
        min_support=min_support,
        alpha=alpha,
        max_profiles=max_profiles,
        msnbc_paths=_df_to_records(path_table(msnbc_frequent)),
        msnbc_profiles=_df_to_records(msnbc_profiles_df),
        retail_paths=_df_to_records(path_table(retail_frequent)),
        retail_profiles=_df_to_records(retail_profiles_df),
        retail_geography_tests=_df_to_records(retail_geo_df),
        online_shoppers_by_region=online_records,
    )
    with _CACHE_LOCK:
        _RESULTS_CACHE[key] = payload
    return payload


def classify_session(dataset: str, pages: list[str], min_support: float, max_profiles: int) -> dict:
    """Classify a custom page sequence using the mined profiles for the given dataset."""
    results = compute_results(min_support, DEFAULT_ALPHA, max_profiles)
    profiles = results["msnbc_profiles"] if dataset == "msnbc" else results["retail_profiles"]

    ranks: dict[tuple[str, ...], int] = {}
    profile_by_id: dict[str, dict] = {}
    for row in profiles:
        pid = row["profile_id"]
        profile_by_id[pid] = row
        if pid.startswith("path_"):
            rank = int(pid.split("_")[1])
            path_tuple = tuple(part.strip() for part in row["profile"].split("→"))
            ranks[path_tuple] = rank

    pages_tuple = tuple(p.strip() for p in pages if p.strip())
    if not pages_tuple:
        raise ValueError("Please provide at least one page category.")

    assigned_id = choose_profile(pages_tuple, ranks)
    assigned_row = profile_by_id.get(assigned_id, {})

    return {
        "dataset": dataset,
        "input_sequence": format_path(pages_tuple),
        "click_count": len(pages_tuple),
        "profile_id": assigned_id,
        "profile_label": assigned_row.get("profile", assigned_id),
        "path_support": assigned_row.get("path_support"),
        "profile_share": assigned_row.get("profile_share"),
    }


class ProfilingHandler(BaseHTTPRequestHandler):
    """Serve frontend static assets and JSON API endpoints."""

    def log_message(self, format, *args):
        # Keep console output clean and concise
        pass

    def _send_json(self, status: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _serve_file(self, file_path: Path):
        if not file_path.is_file():
            self._send_json(404, {"error": "Not found"})
            return
        mime, _ = mimetypes.guess_type(str(file_path))
        content = file_path.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", f"{mime or 'application/octet-stream'}; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self._send_json(200, {"status": "ok"})
            return

        if parsed.path == "/api/results":
            qs = parse_qs(parsed.query)
            try:
                min_support = float(qs.get("min_support", [DEFAULT_MIN_SUPPORT])[0])
                alpha = float(qs.get("alpha", [DEFAULT_ALPHA])[0])
                max_profiles = int(qs.get("max_profiles", [DEFAULT_MAX_PROFILES])[0])
                if not (0 < min_support <= 1):
                    raise ValueError("min_support must be between 0 and 1.")
                if not (0 < alpha < 1):
                    raise ValueError("alpha must be strictly between 0 and 1.")
                if not (1 <= max_profiles <= 50):
                    raise ValueError("max_profiles must be between 1 and 50.")
                payload = compute_results(min_support, alpha, max_profiles)
                self._send_json(200, payload)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return

        # Static frontend files
        rel_path = "index.html" if parsed.path in ("/", "") else parsed.path.lstrip("/")
        target = (FRONTEND_DIR / rel_path).resolve()
        if FRONTEND_DIR not in target.parents and target != FRONTEND_DIR:
            self._send_json(403, {"error": "Forbidden"})
            return
        self._serve_file(target)

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/classify":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw_body = self.rfile.read(length).decode("utf-8")
                data = json.loads(raw_body)
                dataset = data.get("dataset", "msnbc")
                if dataset not in ("msnbc", "retail"):
                    raise ValueError("dataset must be 'msnbc' or 'retail'.")
                pages = data.get("pages", [])
                min_support = float(data.get("min_support", DEFAULT_MIN_SUPPORT))
                max_profiles = int(data.get("max_profiles", DEFAULT_MAX_PROFILES))
                result = classify_session(dataset, pages, min_support, max_profiles)
                self._send_json(200, result)
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return
        self._send_json(404, {"error": "Not found"})


def main():
    parser = argparse.ArgumentParser(description="Run Web Navigation Profiling dashboard server.")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Port to listen on (default: 8000)")
    parser.add_argument("--no-browser", action="store_true", help="Do not open the browser automatically.")
    args = parser.parse_args()

    # Warm up default cache so first page load is instant
    compute_results(DEFAULT_MIN_SUPPORT, DEFAULT_ALPHA, DEFAULT_MAX_PROFILES)

    server = ThreadingHTTPServer((args.host, args.port), ProfilingHandler)
    url = f"http://{args.host}:{args.port}"
    print(f"Web Navigation Profiling server running at {url}", flush=True)
    if not args.no_browser:
        threading.Timer(0.6, functools.partial(webbrowser.open, url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server.")
        server.server_close()


if __name__ == "__main__":
    main()
