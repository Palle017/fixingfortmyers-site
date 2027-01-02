"""Synthetic acquisition failures cannot be reported as completed refreshes."""
import copy
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock

import beside_refresh_runner as R
from test_beside_runner_reliability import Fixture, CID, REQUESTED, synthetic_receipt

OTHER = 'prv_' + 'B' * 26
ROWS = [{'conversation_id': CID}, {'conversation_id': OTHER}]


class AcquisitionIntegrityTests(unittest.TestCase):
    def test_short_windows_slot_cannot_advertise_or_queue_work(self):
        with mock.patch.object(R, 'run') as run:
            for budget in (0, 145, 165, 184):
                result = R.run_windows_slot(budget_seconds=budget)
                self.assertEqual(result['minimum_remaining_seconds'], 185)
                self.assertEqual(result['deferred_reason'], 'INSUFFICIENT_CAPTURE_BUDGET')
                self.assertFalse(result['worker_ready'])
                self.assertFalse(result['heartbeat_sent'])
                self.assertFalse(result['fresh_scan_performed'])
            run.assert_not_called()
            R.run_windows_slot(budget_seconds=240)
            run.assert_called_once_with(budget_seconds=240)

    def test_incomplete_baselines_cannot_confirm_or_advance_a_scan(self):
        for when in (1, 2, 3):
            with self.subTest(when=when), tempfile.TemporaryDirectory() as root:
                fixture = Fixture(root)
                calls = []
                def response(action, body):
                    if action == 'baseline' and fixture.state['status'] == 'running':
                        calls.append(action)
                        if len(calls) == when:
                            return {'ok': True, 'state': fixture.state, 'baseline': {'complete': False, 'leads': []}}
                fixture.worker_behavior = response
                result = fixture.run()
                self.assertFalse(result['ok'])
                self.assertEqual(result['error'], 'READBACK_MISMATCH' if when == 3 else 'BASELINE_UNAVAILABLE')
                self.assertNotIn('complete', fixture.actions)
                self.assertFalse((fixture.refresh / 'uia-checkpoint.json').exists())

    def test_valid_looking_receipt_from_another_plan_cannot_complete(self):
        with tempfile.TemporaryDirectory() as root:
            fixture = Fixture(root)
            fixture.queue.completion = lambda *args: {**synthetic_receipt(*args), 'planSha256': 'c'*64}
            result = fixture.run()
            self.assertFalse(result['ok'])
            self.assertEqual(result['error'], 'VERIFICATION_REQUIRED')
            self.assertNotIn('complete', fixture.actions)
            self.assertFalse((fixture.refresh / 'uia-checkpoint.json').exists())

    def test_only_the_selected_prefix_can_be_counted_as_read(self):
        for captures in ([{'conversation_id': OTHER}],
                         [{'conversation_id': CID}, {'conversation_id': CID}],
                         [{'id': 'prv_' + 'X' * 26}], [{}], [None], [{'conversation_id': CID, 'id': OTHER}]):
            with self.subTest(captures=captures), self.assertRaisesRegex(R.ScanError, 'SOURCE_IDENTITY_MISMATCH'):
                R.require_captured_changes(ROWS, captures)

    def test_misdirected_capture_never_becomes_a_successful_attempt(self):
        attempts = {'attempts': []}
        with self.assertRaisesRegex(R.ScanError, 'SOURCE_IDENTITY_MISMATCH'):
            R.read_with_selection_evidence(CID, lambda _: {'conversation_id': OTHER}, attempts, lambda _: None)
        self.assertEqual(attempts['attempts'][0]['outcome'], 'source_read_failed')

    def test_invalid_list_id_is_rejected_before_reading(self):
        for cid in (None, '', '../elsewhere', 10):
            with self.assertRaisesRegex(R.ScanError, 'SOURCE_IDENTITY_MISMATCH'):
                R.selected_changes({'records': [{'conversation_id': cid, 'label': 'Synthetic'}]}, {}, 1)

    def test_unchanged_but_overdue_rows_are_counted_even_with_absolute_previews(self):
        now = '2026-10-23T18:00:00Z'
        records = [{**row, 'label': 'Synthetic'} for row in ROWS]
        prior = {'records': {row['conversation_id']: {**row, 'checked_at': REQUESTED} for row in records}}
        inventory = {'records': records, 'captured_at': now}
        self.assertEqual(R.uninspected_preview_count(inventory, prior, [ROWS[0]]), 1)
        prior['records'][OTHER]['checked_at'] = now
        self.assertEqual(R.uninspected_preview_count(inventory, prior, [ROWS[0]]), 0)

    def test_mismatched_server_completion_does_not_advance_checkpoint_or_send_fail(self):
        for field in ('jobId', 'receipt', 'lastSuccessReceipt'):
            with self.subTest(field=field), tempfile.TemporaryDirectory() as root:
                fixture = Fixture(root)
                def response(action, body):
                    if action == 'complete':
                        state = {**fixture.state, 'status': 'complete', 'receipt': body['receipt'],
                                 'lastSuccessReceipt': body['receipt'], field: 'unrelated'}
                        return {'ok': True, 'state': state}
                fixture.worker_behavior = response
                result = fixture.run()
                self.assertFalse(result['ok'])
                self.assertFalse(result['fresh_scan_performed'])
                self.assertEqual(result['error'], 'VERIFICATION_REQUIRED')
                self.assertTrue(result['requires_review'])
                self.assertNotIn('fail', fixture.actions)
                self.assertNotIn('last_verified_job', json.loads(fixture.settings.read_text()))
                self.assertFalse((fixture.refresh / 'uia-checkpoint.json').exists())

    def test_partial_acquisition_failure_is_incomplete_even_with_saved_capture(self):
        with self.assertRaisesRegex(R.ScanError, 'CAPTURE_INCOMPLETE'):
            R.require_captured_changes(ROWS, [{'conversation_id': CID}], failures=[OTHER])

    def test_normalization_failure_is_incomplete_even_with_another_parsed_item(self):
        with self.assertRaisesRegex(R.ScanError, 'CAPTURE_INCOMPLETE'):
            R.require_captured_changes(ROWS, [{'id': CID}], held=[OTHER])

    def test_sparse_genuine_capture_is_not_rejected_for_missing_optional_fields(self):
        R.require_captured_changes([ROWS[0]], [{'id': CID, 'name': '', 'vehicle': '', 'concern': 'Can you check my car?'}],
                                   failures=[], held=[])

    def test_bounded_unattempted_rows_are_distinct_from_a_failed_source_read(self):
        R.require_captured_changes(ROWS, [{'conversation_id': CID}], failures=[], held=[])

    def test_partial_failure_never_imports_completes_or_advances_checkpoint(self):
        with tempfile.TemporaryDirectory() as root:
            fixture = Fixture(root)
            original_sub = fixture.sub

            def capture_sub(args, **kwargs):
                result = original_sub(args, **kwargs)
                if args[0] == 'synthetic-capture' and args[1] == 'inventory':
                    output = Path(args[2])
                    value = json.loads(output.read_text())
                    value['records'].append({'conversation_id': OTHER, 'label': 'Second synthetic activity'})
                    output.write_text(json.dumps(value))
                return result

            fixture.sub = capture_sub

            def partial_read(selected, read_one, *args, **kwargs):
                saved = read_one(CID)
                return [saved], [OTHER]

            with mock.patch.object(R, 'read_threads', side_effect=partial_read):
                result = fixture.run()
            self.assertFalse(result['ok'], result)
            self.assertFalse(result['fresh_scan_performed'], result)
            self.assertEqual(result['error'], 'CAPTURE_INCOMPLETE')
            self.assertEqual(fixture.imports, 0)
            self.assertNotIn('complete', fixture.actions)
            self.assertIn('fail', fixture.actions)
            self.assertFalse((fixture.refresh / 'uia-checkpoint.json').exists())
            self.assertTrue(list(fixture.runs.glob('*/thread-' + CID + '.json')))
            self.assertTrue(list(fixture.runs.glob('*/selection-attempts.json')))
            self.assertEqual(result['coverage']['thread_read_failures'], 1)
            self.assertEqual(result['coverage']['rendered_thread_captures'], 1)


if __name__ == '__main__':
    unittest.main()
