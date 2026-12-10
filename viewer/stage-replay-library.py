#!/usr/bin/env python3
"""Verify and install the portable study replay catalog for GitHub Pages."""

import argparse
from collections import defaultdict
import csv
import hashlib
import json
from math import isfinite
from pathlib import Path
import re
import shutil


VIEWS = {"control": ("Control", "control"), "1pp": ("1PP swap", "swap"),
         "3pp": ("3PP swap", "swap-open")}
TASKS = {"leader": "Odd leader task", "follower": "Even leader task", "freeflow": "Joint action"}
KEY = re.compile(r"(\d{3}-\d{3})/(control|1pp|3pp)_(leader|follower|freeflow)(?:/attempt-\d+)?")


def source_display_ends(index, audit):
    results = {}
    if index.is_file():
        existing = json.loads(index.read_text(encoding="utf-8"))
        results.update({take["key"]: take["sourceDisplayEnd"] for dyad in existing["dyads"].values()
                        for take in dyad["takes"] if "sourceDisplayEnd" in take})
    if audit:
        rows = json.loads(audit.read_text(encoding="utf-8"))["replays"]
        for row in rows:
            if "indexed_clip_duration_s" not in row:
                continue
            seconds = row["indexed_clip_duration_s"]
            start, end = (time - row["source_start_s"] for time in row["original_condition_s"])
            if not all(map(isfinite, (start, end, seconds))) or not (seconds > 0 and start < min(seconds, end) and end > 0):
                raise ValueError(f"Condition window does not intersect the replay for {row['replay']}")
            basis = {"native Start and Stop": "native", "visual movement bounds": "visual"}[row["condition_endpoints"]]
            results[row["replay"]] = {
                "seconds": seconds, "assetSha256": row["release_sha256"], "referenceSha256": row["reference_sha256"],
                "conditionWindow": {"start": start, "end": end, "basis": basis},
            }
    return results


def reviewed_leader(assignments, even, odd):
    if set(assignments) != {even, odd} or not all(row["assignment_evidence"] for row in assignments.values()):
        return None
    roles = tuple(assignments[wearer]["assigned_role"] for wearer in (even, odd))
    return {("leader", "follower"): "a", ("follower", "leader"): "b"}.get(roles)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("payload", type=Path)
    parser.add_argument("--assets", type=Path, default=Path("docs/assets/study"))
    parser.add_argument("--motion-timing", type=Path, help="Verified motion-only source display-end audit.")
    args = parser.parse_args()
    root = args.assets / "replay-library"
    index = root / "index.json"
    display_ends = source_display_ends(index, args.motion_timing)
    with (args.payload / "trials.csv").open(newline="", encoding="utf-8") as file:
        trials = {r["trial_id"]: r for r in csv.DictReader(file)}
    assignments = defaultdict(dict)
    with (args.payload / "trial-participants.csv").open(newline="", encoding="utf-8") as file:
        for row in csv.DictReader(file):
            trial_assignments = assignments[row["trial_id"]]
            wearer = row["participant_id"]
            if wearer in trial_assignments:
                raise ValueError(f"Duplicate participant assignment for {row['trial_id']}")
            trial_assignments[wearer] = row
    with (args.payload / "replay-files.csv").open(newline="", encoding="utf-8") as file:
        rows = list(csv.DictReader(file))
    if len({r["replay_id"] for r in rows}) != len(rows):
        raise ValueError("Duplicate replay ID")
    dyads = {}
    for row in sorted(rows, key=lambda r: r["replay_id"]):
        key = row["replay_id"]
        match = KEY.fullmatch(key)
        if not match or row["payload_path"] != f"replays/{key}.json.gz":
            raise ValueError(f"Unexpected replay path for {row['trial_id']}")
        pair, view, task = match.groups()
        if row["trial_id"] != f"{pair}/{view}_{task}" or row["trial_id"] not in trials:
            raise ValueError(f"Unexpected trial link for {key}")
        source = args.payload / row["payload_path"]
        with source.open("rb") as file:
            digest = hashlib.file_digest(file, "sha256").hexdigest()
        if source.stat().st_size != int(row["bytes"]) or digest != row["sha256"]:
            raise ValueError(f"Staged file checksum mismatch for {key}")
        path = root / f"{key}.json.gz"
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, path)
        odd, even = pair.split("-")
        for_pair = dyads.setdefault(pair, {"participants": {"A": even, "B": odd}, "takes": []})
        view_label, condition = VIEWS[view]
        trial = trials[row["trial_id"]]
        label = f"{view_label} · {TASKS[task]}"
        if row["extent"] == "interrupted":
            label = f"{view_label} · Interrupted attempt"
        elif trial["assigned_label_evidence"] == "camera_task_viewing_mode_unresolved":
            label = f"Viewing mode unresolved · {TASKS[task]}"
        divider = trial["divider_screen_early"] if row["source_camera_sha256"] == trial["camera_sha256"] and row["extent"] != "interrupted" else ""
        role = "joint" if task == "freeflow" else None
        if task != "freeflow" and row["extent"] != "interrupted":
            role = reviewed_leader(assignments[row["trial_id"]], even, odd)
        take = dict(key=key, path=f"replay-library/{key}.json.gz?v={digest[:12]}", label=label,
                    trial=row["trial_id"], condition=condition, extent=row["extent"],
                    views=int(row["eeg_views_with_trace"]), divider=divider, assignedRole=role)
        endpoint = display_ends.get(key)
        if endpoint and not take["views"] and endpoint["assetSha256"] == digest:
            take["sourceDisplayEnd"] = endpoint
        for_pair["takes"].append(take)
    index.write_text(json.dumps({"dyads": dyads}, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    shutil.copyfile(args.payload / "replay-coverage.csv", root / "coverage.csv")
    print(f"Installed {len(rows)} replays across {len(dyads)} dyads")


if __name__ == "__main__":
    main()
