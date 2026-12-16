import unittest

import numpy as np

import stage_eeg_previews as preview


class PreviewTest(unittest.TestCase):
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
