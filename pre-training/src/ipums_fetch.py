"""Download the selected IPUMS samples and save progress."""

import os
import sys
import time
from typing import Annotated, Any

import tyro
from dotenv import load_dotenv
from ipumspy import IpumsApiClient, MicrodataExtract
from ipumspy.api.exceptions import (
    IpumsApiRateLimitException,
    IpumsExtractFailure,
    IpumsTimeoutException,
)

from lib_ipums import CACHE_ROOT, ROOT, STATE_PATH, load_state, now_iso, save_state, selected_samples


def process_batch(
    client: IpumsApiClient,
    state: dict[str, Any],
    entry: dict[str, Any],
) -> None:
    batch_dir = CACHE_ROOT / entry["batch_id"]
    batch_dir.mkdir(parents=True, exist_ok=True)

    extract = None
    if entry["extract_id"] is not None:
        existing = client.get_extract_by_id(entry["extract_id"], "ipumsi")
        # Restore the ID needed by later requests.
        existing._id = entry["extract_id"]
        if client.extract_is_expired(existing, "ipumsi"):
            print(f"[{entry['batch_id']}] extract {entry['extract_id']} expired, resubmitting")
            entry["extract_id"] = None
        else:
            extract = existing

    if extract is None:
        extract = MicrodataExtract(
            collection="ipumsi",
            samples=entry["samples"],
            variables=state["variables"] + entry.get("extra_variables", []),
            description=f"observatory-v2 {entry['batch_id']} {now_iso()[:10]}",
            data_format="fixed_width",
        )
        client.submit_extract(extract)
        entry["extract_id"] = extract.extract_id
        entry["submitted_at"] = now_iso()
        entry["status"] = "submitted"
        save_state(STATE_PATH, state)
        print(f"[{entry['batch_id']}] submitted extract {extract.extract_id}")

    status = client.extract_status(extract, "ipumsi")
    print(f"[{entry['batch_id']}] extract {entry['extract_id']} status={status}")
    entry["status"] = status
    save_state(STATE_PATH, state)

    if status not in ("completed", "downloaded"):
        try:
            client.wait_for_extract(
                extract,
                collection="ipumsi",
                inital_wait_time=5,  # The library spells this option this way.
                max_wait_time=300,
                timeout=3 * 60 * 60,
            )
        except (IpumsExtractFailure, IpumsTimeoutException) as e:
            entry["status"] = "failed" if isinstance(e, IpumsExtractFailure) else "timeout"
            entry["error"] = str(e)
            save_state(STATE_PATH, state)
            raise
        entry["status"] = "completed"
        save_state(STATE_PATH, state)

    if entry["status"] != "downloaded":
        client.download_extract(extract, collection="ipumsi", download_dir=batch_dir)
        entry["status"] = "downloaded"
        entry["downloaded_at"] = now_iso()
        save_state(STATE_PATH, state)
        print(f"[{entry['batch_id']}] downloaded to {batch_dir}")


def main(
    dry_run: Annotated[bool, tyro.conf.arg(help="Print sample selection and exit.")] = False,
    only_samples: Annotated[
        tuple[str, ...], tyro.conf.arg(help="Restrict to batches containing these sample IDs.")
    ] = (),
    only_batch: Annotated[
        int | None,
        tyro.conf.arg(help="Process only batch index N."),
    ] = None,
    max_batches: Annotated[int | None, tyro.conf.arg(help="Stop after N batches.")] = None,
) -> None:
    state = load_state(STATE_PATH)
    samples = selected_samples(state)
    if not samples or not set(only_samples).issubset(samples):
        raise ValueError("Check sample IDs in state/extracts.json")
    batches = [
        b
        for i, b in enumerate(state["batches"])
        if (only_batch is None or i == only_batch)
        and (not only_samples or set(b["samples"]).intersection(only_samples))
    ]
    for batch in batches:
        print(batch["batch_id"], *batch["samples"])
    if dry_run:
        return

    load_dotenv(ROOT / ".env")
    if not (api_key := os.environ.get("IPUMS_API_KEY")):
        print(
            "ERROR: set IPUMS_API_KEY in env or .env (https://account.ipums.org/api_keys)",
            file=sys.stderr,
        )
        raise SystemExit(2)

    client = IpumsApiClient(api_key)
    processed = 0
    for entry in batches:
        if max_batches is not None and processed >= max_batches:
            break
        batch_id = entry["batch_id"]
        folder = CACHE_ROOT / batch_id
        if entry["status"] == "downloaded" and any(folder.glob("*.dat.gz")) and any(folder.glob("*.xml")):
            print(f"[{batch_id}] already downloaded, skipping")
            continue
        try:
            process_batch(client, state, entry)
        except IpumsApiRateLimitException:
            print(f"[{batch_id}] rate-limited, sleeping 60s")
            time.sleep(60)
            process_batch(client, state, entry)
        processed += 1

    print(f"\ndone. {processed} batches processed; state in {STATE_PATH}")


def cli() -> None:
    tyro.cli(main, description=__doc__, config=(tyro.conf.FlagCreatePairsOff,))


if __name__ == "__main__":
    cli()
