"""Build one website model per country from prepared IPUMS data."""

import contextlib
import json
import sys
from typing import Annotated, Any

import numpy as np
import pandas as pd
import pycountry
import tyro

from lib_ipums import PER_COUNTRY, ROOT, STATE_PATH, cached_metadata, load_state, now_iso, selected_samples

OUT_DIR = ROOT.parent / "website" / "src" / "data" / "country_models"
GEO1_LABELS_PATH = ROOT / "resources" / "geolev1_labels.json"

SCHEMA_VERSION = "1.3"
INDEX_SCHEMA_VERSION = "1.1"

# Load readable region names from the IPUMS location PDF.
GEO1_LABELS: dict[str, str] = json.loads(GEO1_LABELS_PATH.read_text()) if GEO1_LABELS_PATH.exists() else {}

ADULTS = json.loads((ROOT / "resources" / "adult_population.json").read_text())
STATE = load_state(STATE_PATH)
SAMPLES = selected_samples(STATE)
EXTRACTS = {SAMPLES[sample]: batch["extract_id"] for batch in STATE["batches"] for sample in batch["samples"]}

# Direct size fields for individual samples and the Philippine survey.
SIZE_FIELDS = {"GBR": "UK2001A_HHSIZE", "CHE": "CH2011A_HHSIZE1", "NLD": "NL2011A_HHSIZE", "PHL": "PH2019J_HHSIZE"}
# In these four samples the harmonised count includes tractors.
CAR_FIELDS = {"BWA": "BW2011A_CAR", "FJI": "FJ2014A_AUTO", "MAR": "MA2014A_AUTO", "MMR": "MM2014A_AUTO"}
PH_REGION = "PH2019J_REGION1619"
NOT_APPLICABLE = {"MARST": 0, "RELIGION": 0, "EDATTAIN": 0, "EMPSTAT": 0, "AUTOS": 9, "PERSONS": 0}

# Names shown to users for each IPUMS field.
VAR_LABEL: dict[str, str] = {
    "GEOLEV1": "Home location",
    "AGE": "Age",
    "SEX": "Sex",
    "MARST": "Marital status",
    "RELIGION": "Religion",
    "RACE": "Race or ethnicity",
    "EDATTAIN": "Education",
    "EMPSTAT": "Employment",
    "URBAN": "Urban/rural",
    "AUTOS": "Cars",
    "PERSONS": "Household size",
}

US_RACE_LABELS = (
    "Hispanic or Latino",
    "White",
    "Black or African American",
    "Asian",
    "Multiracial",
    "American Indian or Alaska Native",
    "Native Hawaiian or Pacific Islander",
    "Other",
)


FIVE_YEAR = {"IRL": 85, "NLD": 80, "PSE": 95, "SVK": 80, "SVN": 85, "FIN": 91, "MAR": 75}
UK_BANDS = {
    18: (16, 19),
    22: (20, 24),
    27: (25, 29),
    37: (30, 44),
    52: (45, 59),
    62: (60, 64),
    67: (65, 69),
    72: (70, 74),
}


def age_bounds(iso: str, age: int) -> tuple[int, int]:
    if iso == "GBR":
        return UK_BANDS.get(age, (age, age))
    if iso not in FIVE_YEAR or (iso == "MAR" and age < 25):
        return age, age
    if age >= FIVE_YEAR[iso]:
        return FIVE_YEAR[iso], FIVE_YEAR[iso]
    if age == 18:
        return (16, 20) if iso == "FIN" else (15, 19)
    return age - 2, age + 2


def age_marginal(iso: str, codes: list[int], probs: list[float]) -> dict:
    """Split fitted bands evenly into years, leaving the open-ended group together."""
    ages, shares = [], []
    for code, share in zip(codes, probs, strict=True):
        low, high = age_bounds(iso, code)
        years = range(max(18, low), high + 1)
        ages.extend(years)
        shares.extend([share / len(years)] * len(years))
    return {"probs": shares, "uniqVals": ages}


def adults(iso: str, df: pd.DataFrame) -> tuple[pd.DataFrame, pd.Series]:
    low, high = age_bounds(iso, 18)
    first = (low + high) // 2
    df = df.loc[df.AGE.ge(first)].copy()
    weights = df.pop("PERWT").astype(float)
    if low < 18:
        mask = df.AGE.eq(first)
        weights.loc[mask] *= (high - 18 + 1) / (high - low + 1)
        df.loc[mask, "AGE"] = 18
    return df, weights


def add_questions(iso: str, df: pd.DataFrame, labels: dict) -> None:
    labels.setdefault("EMPSTAT", {})["3"] = "Not in the labour force"
    if iso == "USA":
        df["RACE"] = us_race_ethnicity(df.pop("HISPAN"), df.pop("RACEUS"))
        labels["RACE"] = {str(i): label for i, label in enumerate(US_RACE_LABELS)}

    # Only long-form respondents in Mongolia (about 10% of adults) were asked about religion.
    if iso == "MNG":
        del df["RELIGION"]
    if iso in ("MAR", "NGA", "SVN"):
        df["GEOLEV1"] = df.GEOLEV1.mask(df.GEOLEV1.isin([504099, 566099, 705099]))
    if iso == "PHL":
        df["GEOLEV1"] = df[PH_REGION]
        labels["GEOLEV1"] = labels[PH_REGION]

    # PERSONS already counts everyone, including children. Exclude collective and artificially split units.
    size = df[SIZE_FIELDS.get(iso, "PERSONS")]
    if iso == "NLD":
        size = size.mask(size == 98)
    elif iso == "GBR":
        size = size.replace(9, 0)
    df["PERSONS"] = size.clip(upper=5).where(df.GQ.eq(10), 0)
    labels["PERSONS"] = {str(i): str(i) for i in range(1, 5)} | {"5": "5+"}

    if "AUTOS" in df:
        cars = df[CAR_FIELDS.get(iso, "AUTOS")]
        if iso in ("BWA", "MMR"):
            cars = cars.map({1: 7, 2: 0, 9: 9})
        elif iso in ("FJI", "MAR"):
            cars = cars.mask(cars == 9)
        if cars.eq(7).any():
            df["AUTOS"] = cars.mask(cars.between(1, 6), 7)
            labels["AUTOS"] = {"0": "No", "7": "Yes"}
        else:
            df["AUTOS"] = cars.mask(cars.between(3, 6), 2)
            labels["AUTOS"] = {"0": "0", "1": "1", "2": "2+"}


def choose_feature_columns(df: pd.DataFrame, weights: pd.Series) -> list[str]:
    columns = []
    for col in VAR_LABEL:
        if col not in df:
            continue
        valid = df[col].notna()
        if col in NOT_APPLICABLE:
            valid &= df[col].ne(NOT_APPLICABLE[col])
        if col in ("PERSONS", "URBAN", "AUTOS") and weights[valid].sum() < 0.9 * weights.sum():
            continue
        if df.loc[valid, col].nunique() >= 2:
            columns.append(col)
    return columns


def us_race_ethnicity(origin: pd.Series, race: pd.Series) -> np.ndarray:
    """Use Hispanic origin first, then the seven broad RACEUS groups from us2020a."""
    if origin.isna().any() or not (origin.eq(0) | origin.between(100, 498)).all():
        raise ValueError("Unrecognised HISPAN code")
    # RACEUS 630 (Hawaiian) falls inside the otherwise Asian range.
    groups = np.select(
        [
            origin.ne(0),
            race.eq(100),
            race.eq(200),
            race.between(400, 679) & race.ne(630),
            race.eq(800),
            race.between(300, 399),
            race.isin([630, 680, 682, 685, 689, 690, 699]),
            race.eq(700),
        ],
        np.arange(len(US_RACE_LABELS), dtype=np.int8),
        default=-1,
    )
    if (groups < 0).any():
        raise ValueError("Unrecognised RACEUS code")
    return groups


def build_uniq_vals(
    col: str,
    sorted_codes: list[int],
    labels: dict[str, dict[str, str]],
) -> list[Any]:
    """Return the values shown to users for a column."""
    if col == "GEOLEV1" and not labels.get("GEOLEV1"):
        return [GEO1_LABELS[str(c)] for c in sorted_codes]
    code_to_label = labels.get(col, {})
    return [None if c == NOT_APPLICABLE.get(col) else code_to_label.get(str(c), c) for c in sorted_codes]


def country_name(iso3: str) -> str:
    if iso3 == "PSE":
        return "Palestine"
    country = pycountry.countries.get(alpha_3=iso3)
    if country is None:
        return iso3
    return str(getattr(country, "common_name", None) or country.name)


def fit_one(iso3: str) -> dict[str, Any] | None:
    parquet = PER_COUNTRY / f"{iso3}.parquet"
    if not parquet.exists():
        print(f"  [skip] {iso3}: missing cache files")
        return None

    meta = cached_metadata(iso3, EXTRACTS[iso3])
    if meta is None:
        raise ValueError(f"Incomplete or outdated cache for {iso3}. Run ipums-prepare first.")
    labels = json.loads((PER_COUNTRY / f"{iso3}.labels.json").read_text())
    wanted = set(VAR_LABEL) | {"PERWT", "GQ", SIZE_FIELDS.get(iso3), CAR_FIELDS.get(iso3)}
    if iso3 == "USA":
        wanted.update(("HISPAN", "RACEUS"))
    if iso3 == "PHL":
        wanted.add(PH_REGION)
    columns = [c for c in meta["columns"] if c in wanted]
    df, weights = adults(iso3, pd.read_parquet(parquet, columns=columns))
    add_questions(iso3, df, labels)

    feature_cols = choose_feature_columns(df, weights)
    if len(feature_cols) < 2:
        print(f"  [skip] {iso3}: only {len(feature_cols)} usable columns")
        return None

    n_rows = len(df)
    print(f"  fitting a Gaussian copula on {n_rows} rows × {len(feature_cols)} columns…")
    import correctmatch

    correctmatch.jl.seval("using Random; Random.seed!(42)")
    model = correctmatch.fit_model(df[feature_cols], weights=weights)
    sigma, probabilities = correctmatch.model_parameters(model)
    assert sigma.shape == (len(feature_cols), len(feature_cols))

    # Build the answer choices and frequencies shown on the site.
    marginals_out: dict[str, dict[str, Any]] = {}
    for col, probs in zip(feature_cols, probabilities, strict=True):
        sorted_codes = sorted(int(v) for v in df[col].dropna().unique())
        if len(sorted_codes) != len(probs) or not np.isclose(probs.sum(), 1):
            raise ValueError(f"{iso3}: invalid marginal for {col}")
        label = "Has a car" if col == "AUTOS" and 7 in sorted_codes else VAR_LABEL[col]
        if col == "AGE":
            marginals_out[label] = age_marginal(iso3, sorted_codes, probs.tolist())
        else:
            marginals_out[label] = {"probs": probs.tolist(), "uniqVals": build_uniq_vals(col, sorted_codes, labels)}

    weighted_population = round(weights.sum())

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": now_iso(),
        "iso3": iso3,
        "name": country_name(iso3),
        "source": {
            "ipums_collection": meta.get("ipums_collection", "ipumsi"),
            "ipums_extract_id": meta.get("ipums_extract_id"),
            "ipums_samples": meta.get("ipums_samples") or [],
            "ipums_country_code": meta.get("ipums_country_code"),
            "ipums_citation": meta.get("ipums_citation"),
            "n_persons": n_rows,
            "weighted_population": weighted_population,
        },
        "avail_var": list(marginals_out),
        "marginals": marginals_out,
        "pop_num": ADULTS[iso3],
        "corr": sigma.tolist(),
    }


def write_model(model: dict[str, Any]) -> dict[str, Any]:
    """Save a fitted model and return its manifest entry."""
    iso3 = model["iso3"]
    path = OUT_DIR / f"{iso3}.json"
    path.write_text(json.dumps(model, ensure_ascii=False, indent=2, allow_nan=False) + "\n")
    print(f"  wrote {path.relative_to(ROOT.parent)}")
    return {
        "iso3": iso3,
        "name": model["name"],
        "file": path.name,
        "n_persons": model["source"]["n_persons"],
        "pop_num": model["pop_num"],
        "n_attrs": len(model["avail_var"]),
        "avail_var": model["avail_var"],
        "ipums_samples": model["source"]["ipums_samples"],
    }


def write_manifest(entries: list[dict[str, Any]]) -> None:
    """Preserve other selected countries and Belgium when fitting a subset."""
    manifest_path = OUT_DIR / "manifest.json"
    existing: dict[str, Any] = {}
    if manifest_path.exists():
        with contextlib.suppress(json.JSONDecodeError):
            existing = json.loads(manifest_path.read_text())
    by_iso = {e["iso3"]: e for e in existing.get("countries", []) if e["iso3"] == "BEL" or e["iso3"] in EXTRACTS}
    by_iso.update({e["iso3"]: e for e in entries})
    countries = sorted(by_iso.values(), key=lambda x: x["iso3"])
    merged = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": now_iso(),
        "countries": countries,
    }
    manifest_path.write_text(json.dumps(merged, ensure_ascii=False, indent=2) + "\n")
    print(
        f"\nmanifest: {len(countries)} countries → {manifest_path.relative_to(ROOT.parent)}",
    )
    write_country_index(countries)


def write_country_index(countries: list[dict[str, Any]]) -> None:
    """Write the short country list that the browser loads before any single model."""
    index_path = OUT_DIR / "countries.json"
    index = {
        "schema_version": INDEX_SCHEMA_VERSION,
        "countries": [{k: c[k] for k in ("iso3", "name", "pop_num", "n_attrs")} for c in countries],
    }
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n")
    print(f"index: {len(countries)} countries → {index_path.relative_to(ROOT.parent)}")


def main(
    only: Annotated[tuple[str, ...], tyro.conf.arg(help="Restrict to these ISO3 codes.")] = (),
) -> None:
    if not PER_COUNTRY.exists():
        print(f"ERROR: {PER_COUNTRY} not found; run ipums-prepare first", file=sys.stderr)
        raise SystemExit(2)

    iso_list = sorted(EXTRACTS)
    if only:
        wanted = set(only)
        for missing in sorted(wanted - set(iso_list)):
            print(f"  ⚠ {missing}: no selected IPUMS sample")
        iso_list = [i for i in iso_list if i in wanted]

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    manifest_entries: list[dict[str, Any]] = []

    for iso3 in iso_list:
        print(f"[{iso3}]")
        out = fit_one(iso3)
        if out is None:
            continue
        manifest_entries.append(write_model(out))

    write_manifest(manifest_entries)


def cli() -> None:
    tyro.cli(main, description=__doc__, config=(tyro.conf.FlagCreatePairsOff,))


if __name__ == "__main__":
    cli()
