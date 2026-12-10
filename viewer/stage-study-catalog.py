#!/usr/bin/env python3
"""Publish catalog tables and a browser index from a sealed analysis package."""

import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path
import shutil


TABLES = {
    "trials": ("Trials", "Planned and reviewed labels, source clocks, recorded exposure, and open checks."),
    "trial-participants": ("Trial participants", "Seat, assigned role, role candidate, and EEG coverage per participant and trial."),
    "participants": ("Participants and demographics", "Original IDs, age, self-reported gender, and four handedness responses."),
    "demographics-evidence": ("Demographic evidence", "Source checksums, row coordinates, and match status for each ID."),
    "dyads": ("Dyads", "Verified pair roster."),
    "captures": ("Capture groups", "Recording groups and session evidence by dyad."),
    "questionnaire-ratings": ("Questionnaire ratings", "Observed values, historical estimates, exclusions, and exact trial links."),
    "questionnaire-source-links": ("Questionnaire source links", "Original prompt windows, matching workbook records, and conflicting labels."),
    "unity-label-corrections": ("Unity label corrections", "Recorded and reviewed phase and role labels, linked by log checksum and CSV record."),
    "questionnaire-codebook": ("Questionnaire codebook", "Item definitions and recorded scales."),
    "additional-unity-ratings": ("Additional Unity ratings", "Original logged responses with separate trial-link status."),
    "xdf-streams": ("XDF streams", "Stream IDs, acquisition metadata, wearer evidence, and complete sample counts."),
    "interval-signal-coverage": ("Signal coverage by interval", "Stream overlap and sample counts on the assigned XDF clocks."),
    "signal-files": ("EEG and cardiac file index", "Portable NPZ paths, clocks, sample shapes, and checksums."),
    "cardiac-stream-evidence": ("Cardiac stream evidence", "Recoverable ECG packets, reported heart-rate and R–R data, and clock and wearer evidence."),
    "cardiac-recording-overlap": ("ECG recording overlap", "Exact shared sample ranges between recordings from the same capture."),
    "trial-eeg-windows": ("Trial EEG sample ranges", "Wearer-specific EEG arrays and sample bounds on reviewed camera clocks."),
    "recovered-signal-files": ("Recovered EEG fragment", "Verified source byte range, clock, and checksum for the recovered samples."),
    "historical-intervals": ("Historical intervals", "Archived trigger-table variants and original marker links."),
    "replay-coverage": ("Replay coverage", "Preview disposition for every planned trial."),
    "replay-files": ("Replay file index", "Portable replay paths, source checksums, and excerpts or interrupted attempts."),
    "replay-clocks": ("Replay clocks", "Original camera offsets, playback endpoints, and condition timing for each replay."),
    "source-inventory": ("Source inventory", "Original assets and historical variants referenced by checksum."),
}
WINDOW_STATUS = {
    "native_keyboard_and_camera": "Native markers and camera verified",
    "visual_movement_bounds": "Camera window with visual movement bounds",
    "candidate_camera_clock": "Candidate camera timing",
    "native_interval_in_camera_gap": "Native interval falls in a camera gap",
    "no_original_camera": "Original camera unavailable",
    "no_qualified_trial_window": "Trial window unverified",
}


def read_csv(path):
    with path.open(newline="", encoding="utf-8") as file:
        return list(csv.DictReader(file))


def copy_checked(source, dest, digest):
    with source.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != digest:
            raise ValueError(f"{source.name} differs from the payload checksum manifest")
    shutil.copyfile(source, dest)


def trial_catalog(tables, replay_library):
    entries = defaultdict(list)
    ratings = Counter(r["verified_trial_id"] for r in tables["questionnaire-ratings"] if r["observed_rating"])
    evidence = defaultdict(list)
    sample_ranges = {(r["trial_id"], r["participant_id"]): r for r in tables.get("trial-eeg-windows", [])}
    for row in tables["trial-participants"]:
        samples = sample_ranges.get((row["trial_id"], row["participant_id"]))
        count = samples["finite_cz_sample_count"] if samples else row["eeg_samples_inside_window"]
        evidence[row["trial_id"]].append({
            "id": row["participant_id"], "role": row["assigned_role"],
            "role_candidate": row["protocol_role_candidate"], "seat": row["image_seat"],
            "eeg_finite_cz_samples_in_window": int(count) if count else None,
        })
    for pair, row in replay_library["dyads"].items():
        for take in row["takes"]:
            assert take["trial"].startswith(f"{pair}/")
            entries[take["trial"]].append({k: take[k] for k in ("key", "extent", "views")})
    signals = defaultdict(dict)
    for s in tables["interval-signal-coverage"]:
        marker, modality = s["interval_id"], s["modality"]
        if modality == "ecg" and s["coverage"] == "clock_not_linked" and int(s["stream_sample_rows"] or 0) > 0:
            signals[marker].setdefault("unlinked_ecg", set()).add((s["xdf_sha256"], s["stream_id"]))
        if modality != "ecg" or int(s["samples_observed_in_interval"] or 0) <= 0:
            continue
        signals[marker].setdefault(modality, set()).add((s["xdf_sha256"], s["stream_id"]))
    trials = []
    for t in tables["trials"]:
        key, marker = t["trial_id"], t["native_interval_id"]
        counts = [p["eeg_finite_cz_samples_in_window"] for p in evidence[key]]
        assessed = sum(value is not None for value in counts)
        eeg_wearers = sum((value or 0) > 0 for value in counts) if assessed else None
        camera = WINDOW_STATUS[t["camera_window_status"]]
        if t["assigned_label_evidence"] == "camera_task_viewing_mode_unresolved":
            camera = "Viewing mode unresolved · camera movement reviewed"
        trials.append({"id": key, "dyad": t["dyad_id"], "view": t["planned_condition"], "task": t["planned_odd_task"],
                       "camera": camera, "exposure": t["exposure_observation"],
                       "participants": evidence[key],
                       "eeg_wearers": eeg_wearers, "eeg_assessed_wearers": assessed,
                       "ecg_streams": len(signals[marker].get("ecg", [])) if marker else None,
                       "unlinked_ecg_streams": len(signals[marker].get("unlinked_ecg", [])) if marker else None,
                       "exact_rating_cells": ratings[key], "replays": entries[key]})
    return trials


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("payload", type=Path)
    parser.add_argument("downloads", type=Path)
    parser.add_argument("--site", type=Path, default=Path("docs"))
    args = parser.parse_args()
    root = args.site / "catalog"
    files = root / "tables"
    files.mkdir(parents=True, exist_ok=True)
    checksums = {path: digest for line in (args.payload / "SHA256SUMS").read_text().splitlines()
                 for digest, path in [line.split("  ", 1)]}
    tables, descriptors = {}, []
    for key, (title, description) in TABLES.items():
        name = f"{key}.csv"
        if key in {"trial-eeg-windows", "questionnaire-source-links", "cardiac-stream-evidence", "cardiac-recording-overlap",
                   "unity-label-corrections", "replay-clocks"} and name not in checksums:
            continue
        target = files / name
        copy_checked(args.payload / name, target, checksums[name])
        rows = read_csv(target)
        tables[key] = rows
        descriptors.append(dict(title=title, description=description, path=f"tables/{name}",
                                rows=len(rows), bytes=target.stat().st_size, sha256=checksums[name]))
    copy_checked(args.payload / "README.md", files / "analysis-guide.md", checksums["README.md"])
    shutil.copyfile(args.payload / "SHA256SUMS", files / "SHA256SUMS.txt")
    volumes = read_csv(args.downloads / "download-assets.csv")
    mapping = read_csv(args.downloads / "download-file-map.csv")
    assert {r["payload_path"] for r in mapping} == {"SHA256SUMS", *checksums}
    assert {r["asset"] for r in mapping} == {r["asset"] for r in volumes}
    assert all(int(v["bytes"]) < 2 * 1024**3 for v in volumes)
    for name in ("download-assets.csv", "download-file-map.csv"):
        shutil.copyfile(args.downloads / name, files / name)
    library = json.loads((args.site / "assets/study/replay-library/index.json").read_text())
    catalogue = dict(version=1, dyads=[r["dyad"] for r in tables["dyads"]], participant_count=len(tables["participants"]),
                     trials=trial_catalog(tables, library), tables=descriptors, downloads=volumes)
    assert len(catalogue["dyads"]) == 48 and catalogue["participant_count"] == 96 and len(catalogue["trials"]) == 432
    (root / "catalog.json").write_text(json.dumps(catalogue, ensure_ascii=False, separators=(",", ":")) + "\n",
                                      encoding="utf-8")
    availability = root / "published-downloads.json"
    if not availability.exists():
        availability.write_text('{"replays":false,"assets":[]}\n', encoding="utf-8")
    site_files = [path for path in args.site.rglob("*") if path.is_file()]
    assert all(path.stat().st_size < 100 * 1024**2 for path in site_files)
    site_bytes = sum(path.stat().st_size for path in site_files)
    assert site_bytes < 1_000_000_000
    print(f"Catalogued {len(catalogue['trials'])} trials, {len(descriptors)} tables and {len(volumes)} download volumes.")
    print(f"Site size: {site_bytes:,} bytes. Largest download: {max(int(v['bytes']) for v in volumes):,} bytes.")


if __name__ == "__main__":
    main()
