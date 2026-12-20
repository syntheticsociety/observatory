"""Shared IPUMS sample selection and cache helpers."""

import json
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pycountry

ROOT = Path(__file__).resolve().parent.parent
STATE_PATH = ROOT / "state" / "extracts.json"
CACHE_ROOT = ROOT / "cache"
PER_COUNTRY = CACHE_ROOT / "per_country"
PREPARATION_VERSION = 3

# Map unusual IPUMS country abbreviations to standard three-letter codes.
IPUMS_TOKEN_TO_ISO3: dict[str, str] = {
    "uk": "GBR",
    "ps": "PSE",
    "ws": "WSM",
}

# Handle country names that the standard country-name library does not recognize.
COUNTRY_NAME_TO_ISO3: dict[str, str] = {
    "Bolivia": "BOL",
    "Bolivia, Plurinational State of": "BOL",
    "Côte d'Ivoire": "CIV",
    "Cote d'Ivoire": "CIV",
    "Czechoslovakia": "CZE",
    "Iran": "IRN",
    "Kyrgyz Republic": "KGZ",
    "Laos": "LAO",
    "Moldova": "MDA",
    "Palestine": "PSE",
    "Russia": "RUS",
    "South Korea": "KOR",
    "Korea, Republic of": "KOR",
    "Tanzania": "TZA",
    "Turkey": "TUR",
    "United Kingdom": "GBR",
    "United States": "USA",
    "Venezuela": "VEN",
    "Vietnam": "VNM",
}

# -- Country codes ----------------------------------------------------------


def token_to_iso3(token: str) -> str | None:
    """Convert an IPUMS country abbreviation to a three-letter code."""
    token = token.lower()
    if iso3 := IPUMS_TOKEN_TO_ISO3.get(token):
        return iso3
    match len(token):
        case 2 if c := pycountry.countries.get(alpha_2=token.upper()):
            return c.alpha_3
        case 3 if c := pycountry.countries.get(alpha_3=token.upper()):
            return c.alpha_3
    return None


def country_name_to_iso3(name: str) -> str | None:
    """Convert a country name to its three-letter code."""
    if iso3 := COUNTRY_NAME_TO_ISO3.get(name):
        return iso3
    if (c := pycountry.countries.get(name=name)) is not None:
        return c.alpha_3
    if (c := pycountry.countries.get(common_name=name)) is not None:
        return c.alpha_3
    try:
        if hits := pycountry.countries.search_fuzzy(name):
            return hits[0].alpha_3
    except LookupError:
        pass
    return None


def selected_samples(state: dict[str, Any]) -> dict[str, str]:
    """Map each reviewed sample ID to a distinct country."""
    samples: dict[str, str] = {}
    for batch in state["batches"]:
        for sample in batch["samples"]:
            match = re.fullmatch(r"([a-z]{2,3})(\d{4})[a-z]?", sample)
            if not match or int(match[2]) < 2001 or not (iso := token_to_iso3(match[1])) or iso in samples.values():
                raise ValueError(f"Invalid or duplicate country sample: {sample}")
            samples[sample] = iso
    return samples


def cached_metadata(iso3: str, extract_id: int | None) -> dict[str, Any] | None:
    """Return metadata only for a complete, current country cache."""
    if not all((PER_COUNTRY / f"{iso3}{suffix}").exists() for suffix in (".parquet", ".labels.json", ".meta.json")):
        return None
    meta = json.loads((PER_COUNTRY / f"{iso3}.meta.json").read_text())
    if meta.get("preparation_version") != PREPARATION_VERSION or meta.get("ipums_extract_id") != extract_id:
        return None
    return meta


# -- Saved progress ---------------------------------------------------------


def now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def load_state(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text()) if path.exists() else {"batches": []}


def save_state(path: Path, state: dict[str, Any]) -> None:
    """Save progress, writing to a temporary file first so a crash cannot truncate it."""
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(state, indent=2))
    tmp.replace(path)
