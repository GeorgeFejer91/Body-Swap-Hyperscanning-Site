import unittest

import numpy as np

import stage_eeg_previews as preview


class PreviewTest(unittest.TestCase):
    def test_full_condition_checks_camera_sample_indices_without_a_prior_excerpt(self):
        time = np.arange(0, 7, .004)
        values = np.column_stack([np.sin(2 * np.pi * 8 * time)] * 24)
        window = dict(first_sample_index='250', exclusive_stop_index='1250', first_sample_camera_s='11',
                      last_sample_camera_s='14.996', offset_s='10', reference_event_lsl_s='0', drift_ppm='0')
        data, flat = preview.condition_channels(window, 11, 4, time, values, preview.CHANNELS)
        self.assertEqual(data.shape, (24, 501))
        self.assertFalse(flat)
        self.assertNotEqual(data[0, 6], -128)
        self.assertEqual(data[0, -1], -128)
        with self.assertRaises(ValueError):
            preview.condition_channels(dict(window, offset_s='11'), 11, 4, time, values, preview.CHANNELS)

    def test_only_the_selected_condition_is_sampled_and_missing_data_stay_missing(self):
        time = np.arange(0, 7, .004)
        values = np.column_stack([i * np.sin(2 * np.pi * 10 * time) for i in range(1, 25)])
        values[(time > 3) & (time < 4), 0] = np.nan
        trace = dict(times=time.tolist(), values=(10 * values[:, 17]).tolist())
        grid = preview.sample_times(1, 5, 7)
        self.assertEqual((grid[0], grid[-1], len(grid)), (1, 5, 501))
        data, correlation = preview.sample_channels(time, values, trace, grid)
        self.assertEqual(data.shape, (24, 501))
        self.assertEqual(data[0, 310], -128)
        self.assertNotEqual(data[1, 310], -128)
        self.assertGreater(correlation, .99)
        self.assertAlmostEqual(data[23, 3] / 4, 24, delta=1)
        self.assertEqual(preview.sample_times(-2, 10, 6)[-1], 6)
        names = ['ref', *preview.CHANNELS[1:]]
        reordered, score = preview.sample_channels(time, values[:, ::-1], trace, grid, names[::-1])
        np.testing.assert_array_equal(reordered, data[::-1])
        self.assertAlmostEqual(score, correlation)

    def test_another_camera_cannot_supply_a_trial_clock(self):
        rows = [dict(camera_sha256='other', participant_id='005', trial_id='test')]
        with self.assertRaises(ValueError):
            preview.clock_for(rows, 'test', '005', 'selected')

    def test_flat_cz_is_reported_without_inventing_a_correlation(self):
        time = np.arange(0, 3, .004)
        values = np.zeros((len(time), 24))
        trace = dict(times=time.tolist(), values=[0] * len(time))
        data, score = preview.sample_channels(time, values, trace, preview.sample_times(.5, 2, 3))
        self.assertIsNone(score)
        self.assertFalse(data.any())

    def test_matching_cz_rows_recover_the_replays_dejittered_clock(self):
        time = np.arange(0, 7, .004)
        x = np.random.default_rng(42).standard_normal(len(time))
        y = preview.signal.sosfiltfilt(preview.bandpass(250), x)
        trace = dict(times=time[250:-250], values=y[250:-250] * 10)
        matched = preview.match_clock(time + .008, x, trace)
        np.testing.assert_allclose(matched, time, atol=1e-8)
        self.assertIsNone(preview.match_clock(time + 1, x, trace))
