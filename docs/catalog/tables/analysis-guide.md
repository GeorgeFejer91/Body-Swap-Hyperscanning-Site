# Analysis dataset

The analysis tables use original study IDs and portable relative file paths. Trial IDs are `dyad/condition_task`. Tasks in trial IDs are expressed from the odd participant's protocol perspective. See `trial-participants.csv` for each participant's reviewed assignment and the basis for it. Even-numbered participants are on image-left in the verified room-camera views. Camera seats stay attached to the physical wearers through the headset swap.

## Tables

| Table | Contents and joins |
|---|---|
| `participants.csv` | Study ID, dyad ID, age in years, self-reported gender, and four handedness responses. One record per ID. Blank demographic fields indicate unavailable evidence. |
| `demographics-evidence.csv` | Intake and workbook SHA-256, source row coordinates, and match status. Participant 007 lacks verified intake demographics. |
| `dyads.csv`, `captures.csv` | Dyad roster and native XDF capture groups. Some dyads have multiple capture groups or recording variants. |
| `trials.csv` | All 432 planned trials with supported clock, task, condition, camera and behavioral evidence. Preserve review flags when filtering. |
| `trial-participants.csv` | Both study IDs for each trial, seat where known, reviewed role and protocol-derived role candidate, and per-wearer EEG checkpoint checks. |
| `questionnaire-ratings.csv` | Historical workbook ratings and explicit exclusion or estimate states. Use `observed_rating` for observed work. `planned_trial_id` maps the workbook condition and role to the protocol. `verified_trial_id` requires a reviewed questionnaire block tied to the exact selected interval. |
| `questionnaire-source-links.csv` | Original Unity block fingerprints, log row numbers, native prompt events, workbook matches, and review disposition. Source clock and workbook label disagreements remain visible. |
| `unity-label-corrections.csv` | The recorded and reviewed phase and role for each source-backed Unity correction. Join by `source_sha256` and the one-based `source_csv_record`. |
| `additional-unity-ratings.csv` | Verified original questionnaire recordings outside the main workbook linkage and early Unity evidence with unresolved perspective. Rows without a trial ID carry a recorded result with unverified placement. |
| `questionnaire-codebook.csv` | Item definitions and scales. `selfOther` uses 0–6. The five other items use 0–1. |
| `historical-intervals.csv` | Preserved event-table variants and original marker links. Some rows describe alternative labels, repeats, and rest starts. |
| `xdf-streams.csv`, `interval-signal-coverage.csv` | Native stream IDs and observed coverage. Join by XDF SHA-256 and stream ID. Interval-level records use the original interval ID. |
| `signal-files.csv` | Numerical payload paths, SHA-256, stream IDs, shapes, and time base. |
| `cardiac-stream-evidence.csv` | ECG packet evidence, original heart-rate and R–R stream classifications, publisher references, wearer evidence, and clock limitations. Join to `signal-files.csv` using `xdf_sha256` and `stream_id`. |
| `cardiac-recording-overlap.csv` | Verified shared ECG sample ranges between recordings from the same capture. Each side joins to `signal-files.csv` with its XDF checksum and stream ID. |
| `trial-eeg-windows.csv` | Sample bounds for each wearer in the 344 matched original camera windows. Join to `signal-files.csv` by both `xdf_sha256` and `stream_id`. These can identify a companion XDF when the trial's own XDF carries only markers. |
| `recovered-signal-files.csv` | The 120 recovered EEG rows for participant 066, with exact source byte range, checksum, and original sample clock. Four partial rows could not be recovered. |
| `replay-coverage.csv`, `replay-files.csv` | Coverage by planned trial and the portable replay assets. Join by `trial_id`. Interrupted attempts have distinct `replay_id` values and are kept outside the 432 planned trial rows. |
| `replay-clocks.csv` | Camera origin, playback endpoint, and condition timing for each replay. Join to `replay-files.csv` by `replay_id`. |
| `source-inventory.csv` | Source checksums and bytes. Use checksums to associate archive assets and their versions. Release derivatives have independent checksums. |

`pose_motion_status` in `trials.csv` records the pose evidence available to the movement-order audit. `review_flags` preserve the original audit notes. Use `replay-coverage.csv` for current playback availability, including replays with unavailable opening frames. In `trial-participants.csv`, use `assigned_role` for source-verified participant roles and `protocol_role_candidate` for the expected study assignment.

The Unity corrections preserve the logger's phase and role vocabulary. `verified_trial_id` is filled when the correction refers to the native interval selected for a planned trial. An empty trial ID retains a correction on its reviewed historical interval. Use `native_interval_id` and `event_table_sha256` to find that event-table record in `historical-intervals.csv`.

In `replay-coverage.csv`, `staged_public_preview` is the release path of the qualified replay for the planned trial. An empty path means no replay qualified for that trial. `local_browser_evidence` preserves the upstream EEG preview review status. Use `staged_extent` and `staged_eeg_views_with_trace` for the extent and EEG coverage of the published replay.

For a published replay, `opening_frames_without_pose` counts the consecutive frames before the first timestamp with any available joint track. A later frame can still have unavailable joints.

The portable replay `role` field preserves the source preview tag. The website displays individual leader and follower badges when the trial has a reviewed, complementary pair of wearer assignments. Individual roles remain unresolved for interrupted attempts. Joint action identifies the shared task.

In `trial-participants.csv`, `native_task_key_and_reviewed_camera_seat` identifies assignments supported by the original role key and reviewed seating. `assignment_keyboard_events_sha256` identifies the original keyboard export. `assignment_task_key_lsl_s` gives the role key timestamp on the trial clock. `assignment_movement_onset_agreement` records whether the reviewed movement sequence agreed with that assignment. The broader observed behavior audit is in `trials.csv`.

The reviewed pose tracks for eight 017–018 replays and two 019–020 replays preserve the previous frame timestamps, trial edges, camera references and EEG traces. The 027–028 third-person follower replay now covers the full recorded trial with both EEG traces.

For `017-018/control_freeflow`, the ankle and leg estimates use the reviewed camera-plane fit for all four planted shoes. Foot depth remains estimated.

The `091-092/3pp_leader` replay includes the complete source-marker interval and both EEG traces. The playback includes the recorded lead-in and closing frames. Use the clip-relative condition bounds in `replay-files.csv` to trim to the trial.

## Time and units

Each numerical signal file is a NumPy NPZ with ordered `values` samples by channel and one `native_time` per row. Load it with `numpy.load(path, allow_pickle=False)`. Omitted native timestamp values follow the XDF decoding rule applied by PyXDF. EEG exports include `lsl_offset_corrected_time_s`, calculated from the recorded LSL offset anchors without timestamp dejittering. Clock anchors remain available in `clock_anchor_time` and `clock_anchor_offset_seconds`. Each XDF has its own clock reference. Cross-recording alignment relies on the documented clock bridge. The historical EEG voltage transform preserves a separate preprocessing provenance. The numerical arrays retain the recorded amplitudes.

Cardiac arrays keep the original waveform words, heart-rate values, and R–R stream values under their corresponding stream IDs. The packet audit identifies recoverable waveform candidates and clock limitations. ECG voltage scaling, per-sample timing, and absolute alignment with EEG remain unresolved where indicated. Recording one or more cardiac streams in an XDF does not establish a participant assignment.

The ECG publisher crosswalk links streams with the same recorded stream name, publisher host, and LSL source identifier. `publisher_source_fingerprint` is the SHA-256 of that source identifier. `publisher_reference_station` describes the station in the reference session. Use `participant_id` and `wearer_evidence` to determine the wearer in the analysed session.

The ECG overlap table compares recordings within the same capture group. Each positive `matched_rows` entry verifies equal native timestamps and stored sample words across two contiguous NumPy slices. Use the zero-based `first_row_start` and `second_row_start` with `matched_rows` to select the corresponding ranges. Two files can share several disjoint ranges. Rows marked `no_exact_window_observed` record a comparison in which the source search found no matching window.

For `decode_status=historical_packet_payload`, a matching packet has 73 original integer rows at the same recorded device timestamp. The six-word prefix has words 2–4 equal to 1, 73, and 0, and word 6 equal to 73. The remaining 67 words fit the signed 24-bit range and are multiples of 256. Select complete matching packets from the beginning of each contiguous equal-timestamp group in the recorded tick range `5.9e17` to `6.1e17`. Stop at the first nonmatching packet in each group. Retain the source row indices and original packet timestamps with the extracted values. Some `RawECG`, `RawECG1` and `RawECG2` streams use an uncharacterized layout. Use the original stored values for `reported_scalar` streams and retain the recorded timestamp basis.

The camera clock uses seconds from the original video's presented timeline. The trial clock uses LSL seconds in the recorded source XDF. Excerpt timing is measured relative to the replay's first presented pose. Skeletal quality flags describe observed, interpolated, or unavailable pose estimates. The EEG replay displays a filtered Cz trace as a preview. Use the full-channel numerical arrays for signal analysis.

In `replay-clocks.csv`, add `source_camera_at_replay_zero_s` to any replay timestamp to locate it on the original camera timeline. `last_pose_presentation_s` gives the time the final pose appears. `replay_display_end_s` includes the interval for which that pose stays on screen. The source condition bounds can extend beyond an excerpt. `condition_within_replay` identifies the replays that contain both bounds. `condition_timing_basis` identifies two native markers, a native start with a visually reviewed stop, or two visually reviewed bounds.

For the EEG window table, the camera time of an exported sample is

```text
camera_time = lsl_offset_corrected_time_s + offset_s
              + (lsl_offset_corrected_time_s - reference_event_lsl_s) * drift_ppm / 1e6
```

The window table stores the first and exclusive stop row indices in the exported NumPy arrays. Empty indices indicate no samples inside the window. Where `sample_index_state` is `mask_required`, apply the camera-time bounds to each row in the indexed slice. The finite Cz counts distinguish the numerical export from the earlier browser audit, which applied filtering and timestamp dejittering. Keep the per-window clock witness and original audit checksums when using the alignment.

### Load a trial EEG window in Python

```python
import csv
from pathlib import Path
import numpy as np

root = Path("study-data")
with (root / "trial-eeg-windows.csv").open(newline="", encoding="utf-8") as file:
    window = next(r for r in csv.DictReader(file)
                  if r["trial_id"] == "005-006/control_leader"
                  and r["participant_id"] == "005")

with (root / "signal-files.csv").open(newline="", encoding="utf-8") as file:
    asset = next(r for r in csv.DictReader(file)
                 if r["xdf_sha256"] == window["xdf_sha256"]
                 and r["stream_id"] == window["stream_id"])

if not window["first_sample_index"]:
    raise ValueError("This wearer has no EEG samples in the selected window")
rows = slice(int(window["first_sample_index"]), int(window["exclusive_stop_index"]))
with np.load(root / asset["payload_path"], allow_pickle=False) as signal:
    lsl = signal["lsl_offset_corrected_time_s"][rows]
    time = (lsl + float(window["offset_s"])
            + (lsl - float(window["reference_event_lsl_s"])) * float(window["drift_ppm"]) / 1e6)
    inside = (time >= float(window["camera_start_s"])) & (time <= float(window["camera_stop_s"]))
    camera_seconds = time[inside]
    eeg = signal["values"][rows][inside]
    channels = signal["channels"]
```

Run `sha256sum -c SHA256SUMS` from the directory containing the extracted tables, signals, and replays to verify the complete package. Source inventory rows document the retained originals that support the numerical arrays and replay derivatives. The package uses the original study identifiers.

The two 007–008 clips show raised-curtain lead-and-follow and joint-action movement. They appear alongside the candidate third-person trial IDs with `assigned_label_evidence=camera_task_viewing_mode_unresolved`. In these replay files, `condition` configures the renderer’s divider. The replay clock and highlighted movement windows use original camera frames. The original task keys and native timestamps in the trial table come from the keyboard recording. The clock correspondence remains estimated, and the retained XDFs contain no EEG samples for either wearer.

## Selection

Use the verified trial key and explicit evidence columns when combining outcomes, movement, and signals. Source paths and original evidence remain available in the private source crosswalk. Old names and case-specific annotations appear in the correction ledger. A blank means the relevant evidence is unavailable or unverified. A numerical zero is a value. Keep assigned tasks distinct from observed exposure and movement order.

The questionnaire source crosswalk compares the complete six-item response signature within each participant's workbook records. A verified link also requires a corroborated two-participant camera candidate and all response times inside the corresponding native prompt window. Workbook values and labels remain available as recorded. Use `workbook_value_agreement` and `prompt_timing_status` to identify a disagreement or unresolved clock. The additional Unity table retains responses without a matching verified workbook row. Where `assignment_evidence` is `both_prompt_linked_workbook_roles`, both participants' prompt-linked records corroborate the assigned roles.
