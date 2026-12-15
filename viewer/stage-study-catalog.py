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
NATIVE_EEG_SCOPES = {"native_xdf_time_checkpoints", "no_native_eeg_samples_in_retained_xdfs"}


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
    native_eeg_assessed = Counter()
    native_trials = {r["trial_id"] for r in tables["trials"] if r["native_interval_id"]}
    sample_ranges = {(r["trial_id"], r["participant_id"]): r for r in tables.get("trial-eeg-windows", [])}
    for row in tables["trial-participants"]:
        samples = sample_ranges.get((row["trial_id"], row["participant_id"]))
        count = samples["finite_cz_sample_count"] if samples else row["eeg_samples_inside_window"]
        if not samples and count and row["trial_id"] in native_trials and row.get("eeg_check_scope") in NATIVE_EEG_SCOPES:
            native_eeg_assessed[row["trial_id"]] += 1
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
    empty_scalars = defaultdict(set)
    cardiac = {(r["xdf_sha256"], r["stream_id"]): r for r in tables.get("cardiac-stream-evidence", [])}
    planned = {(r["native_interval_id"], r["capture_id"]): r for r in tables["trials"] if r["native_interval_id"]}
    scalar_kinds = ("reported_heart_rate", "reported_rr_interval")
    for s in tables["interval-signal-coverage"]:
        marker, modality = s["interval_id"], s["modality"]
        stream = (s["xdf_sha256"], s["stream_id"])
        if linked_marker := s.get("planned_native_interval_id"):
            trial = planned.get((linked_marker, s["capture_group"]))
            if (not trial or trial["xdf_sha256"] != s["xdf_sha256"] or modality != "ecg"
                    or cardiac.get(stream, {}).get("value_kind") != "raw_ecg_words"
                    or s["clock_basis"] != "clock_corrected_with_lsl_offsets"
                    or int(s["samples_observed_in_interval"] or 0) <= 0):
                raise ValueError(f"Invalid planned cardiac interval link for {marker}")
            marker = linked_marker
        if modality == "ecg" and s["coverage"] == "clock_not_linked" and int(s["stream_sample_rows"] or 0) > 0:
            signals[marker].setdefault("unlinked_ecg", set()).add(stream)
        cardiac_stream = cardiac.get(stream, {})
        kind = cardiac_stream.get("value_kind")
        if stream in cardiac and s["coverage"] == "no_samples_in_interval":
            key = marker, s["capture_group"]
            trial = planned.get(key)
            if (not trial or trial["xdf_sha256"] != s["xdf_sha256"]
                    or kind not in scalar_kinds or cardiac_stream.get("decode_status") != "reported_scalar"
                    or s["clock_basis"] != "clock_corrected_with_lsl_offsets"
                    or s["samples_observed_in_interval"] != "0"):
                raise ValueError(f"Invalid empty cardiac stream window for {marker}")
            empty_scalars[key].add(stream)
        if int(s["samples_observed_in_interval"] or 0) <= 0:
            continue
        if kind in scalar_kinds and cardiac_stream.get("decode_status") == "reported_scalar":
            signals[marker].setdefault(kind, set()).add(stream)
        elif modality == "ecg":
            signals[marker].setdefault(modality, set()).add(stream)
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
        if native_eeg_assessed[key]:
            trials[-1]["eeg_native_clock_assessed_wearers"] = native_eeg_assessed[key]
        if t.get("clock_correspondence") == "native_start_visual_stop":
            windows = [sample_ranges[key, p["id"]] for p in evidence[key] if (key, p["id"]) in sample_ranges]
            last_samples = [float(w["last_sample_camera_s"]) for w in windows if w["last_sample_camera_s"]]
            if last_samples:
                tail_seconds = max(0, float(t["camera_stop_s"]) - max(last_samples))
                trials[-1]["eeg_native_start_visual_end"] = {"uncovered_tail_s": round(tail_seconds, 3)}
        if marker:
            if empty := empty_scalars.get((marker, t["capture_id"])):
                trials[-1]["checked_empty_cardiac_scalar_streams"] = len(empty)
            linked = [cardiac[s] for s in signals[marker].get("ecg", ()) if s in cardiac]
            unlinked = [cardiac[s] for s in signals[marker].get("unlinked_ecg", ()) if s in cardiac]
            scalars = {kind: signals[marker][kind] for kind in scalar_kinds if kind in signals[marker]}
            if scalars:
                trials[-1]["cardiac_scalar_coverage"] = {
                    "heart_rate_streams": len(scalars.get("reported_heart_rate", ())),
                    "rr_streams": len(scalars.get("reported_rr_interval", ())),
                    "unattributed_streams": sum(not cardiac[s]["participant_id"] for streams in scalars.values() for s in streams),
                }
            raw_layout_unresolved = sum(s["value_kind"] == "raw_ecg_words"
                                        and s["decode_status"] != "historical_packet_payload" for s in linked)
            packet_streams = [s for s in unlinked if s["decode_status"] == "historical_packet_payload"]
            if raw_layout_unresolved or packet_streams:
                trials[-1]["ecg_evidence"] = {
                    "linked_raw_layout_unresolved": raw_layout_unresolved,
                    "unlinked_packet_streams": len(packet_streams),
                    "unlinked_packet_wearers": len({s["participant_id"] for s in packet_streams if s["participant_id"]}),
                }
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
