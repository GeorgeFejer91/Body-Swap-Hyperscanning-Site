# Analysis dataset

The analysis tables use original study IDs and portable relative file paths. Trial IDs are `dyad/condition_task`. Tasks in trial IDs are expressed from the odd participant's protocol perspective. See `trial-participants.csv` for each participant's reviewed assignment and the basis for it. Even-numbered participants are on image-left in the verified room-camera views. Camera seats stay attached to the physical wearers through the headset swap.

## Tables

| Table | Contents and joins |
|---|---|
| `participants.csv` | Study ID, dyad ID, age in years, self-reported gender, and four handedness responses. One record per ID. Blank demographic fields indicate unavailable evidence. |
| `demographics-evidence.csv` | Intake and workbook SHA-256, source row coordinates, and match status. Participant 007 has an incomplete anonymous intake without demographic answers. |
| `dyads.csv`, `captures.csv` | Dyad roster and native XDF capture groups. Some dyads have multiple capture groups or recording variants. |
| `trials.csv` | All 432 planned trials with supported clock, task, condition, camera and behavioral evidence. Preserve review flags when filtering. |
| `trial-participants.csv` | Both study IDs for each trial, seat where known, reviewed role and protocol-derived role candidate, and per-wearer EEG checkpoint checks. |
| `questionnaire-ratings.csv` | Historical workbook ratings and explicit exclusion or estimate states. Use `observed_rating` for observed work. `planned_trial_id` maps the workbook condition and role to the protocol. `verified_trial_id` requires a reviewed questionnaire block tied to the exact selected interval. |
| `additional-unity-ratings.csv` | Verified original questionnaire recordings outside the main workbook linkage and early Unity evidence with unresolved perspective. Rows without a trial ID carry a recorded result with unverified placement. |
| `questionnaire-codebook.csv` | Item definitions and scales. `selfOther` uses 0–6. The five other items use 0–1. |
| `historical-intervals.csv` | Preserved event-table variants and original marker links. Some rows describe alternative labels, repeats, and rest starts. |
| `xdf-streams.csv`, `interval-signal-coverage.csv` | Native stream IDs and observed coverage. Join by XDF SHA-256 and stream ID. Interval-level records use the original interval ID. |
| `signal-files.csv` | Numerical payload paths, SHA-256, stream IDs, shapes, and time base. |
| `recovered-signal-files.csv` | The 120 recovered EEG rows for participant 066, with exact source byte range, checksum, and original sample clock. Four partial rows could not be recovered. |
| `replay-coverage.csv`, `replay-files.csv` | Coverage by planned trial and the portable replay assets. Join by `trial_id`. Interrupted attempts have distinct `replay_id` values and are kept outside the 432 planned trial rows. |
| `source-inventory.csv` | Source checksums and bytes. Use checksums to associate archive assets and their versions. Release derivatives have independent checksums. |

## Time and units

Each signal archive is a NumPy NPZ with ordered `values` samples by channel and one `native_time` per row. Load it with `numpy.load(path, allow_pickle=False)`. Omitted native timestamp values follow the XDF decoding rule applied by PyXDF. EEG exports include `lsl_offset_corrected_time_s`, calculated from the recorded LSL offset anchors without timestamp dejittering. Clock anchors remain available in `clock_anchor_time` and `clock_anchor_offset_seconds`. Each XDF has its own clock reference. Cross-recording alignment relies on the documented clock bridge. The historical EEG voltage transform preserves a separate preprocessing provenance. The numerical arrays retain the recorded amplitudes.

Cardiac arrays keep the original waveform words, heart-rate values, and R–R stream values under their corresponding stream IDs. The packet audit identifies recoverable waveform candidates and clock limitations. ECG voltage scaling, per-sample timing, and absolute alignment with EEG remain unresolved where indicated. Recording one or more cardiac streams in an XDF does not establish a participant assignment.

The camera clock uses seconds from the original video's presented timeline. The trial clock uses LSL seconds in the recorded source XDF. Excerpt timing is measured relative to the replay's first presented pose. Skeletal quality flags describe observed, interpolated, or unavailable pose estimates. The EEG replay displays a filtered Cz trace as a preview. Use the full-channel numerical arrays for signal analysis.

Run `sha256sum -c SHA256SUMS` from the directory containing the extracted tables, signals, and replays to verify the complete package. Source inventory rows document the retained originals that support the numerical arrays and replay derivatives. The package uses the original study identifiers.

## Selection

Use the verified trial key and explicit evidence columns when combining outcomes, movement, and signals. Source paths and original evidence remain available in the private source crosswalk. Old names and case-specific annotations appear in the correction ledger. A blank means the relevant evidence is unavailable or unverified. A numerical zero is a value. Keep assigned tasks distinct from observed exposure and movement order.
