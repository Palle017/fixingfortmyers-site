"""Synthetic metadata only. No source reads, persisted customer keys or network traffic."""
import copy
import json
import unittest

from beside_card_coverage import inbound_card_coverage, rendered_message_coverage


ALPHA, BETA, GAMMA = ('prv_' + letter * 26 for letter in 'ABC')
NOW = '2026-12-31T10:00:00Z'
OLD = '2026-12-31T09:00:00Z'


def event(chat, **extra):
    return {'chat_id': chat, 'kind': 'text', 'direction': 'inbound', 'created_at': NOW, **extra}


def board(*chats):
    return {'complete': True, 'leads': [
        {'source': 'beside', 'source_id': 'chat:' + cid, 'id': 'beside:chat:' + cid,
         'source_updated_at': NOW, 'phone': 'SHARED', 'notes': 'PRIVATE', 'folder': 'junk'}
        for cid in chats]}


class InboundCoverageTests(unittest.TestCase):
    def test_overlap_repeats_and_same_contact_do_not_inflate_or_merge_threads(self):
        call = event(ALPHA, kind='call', outcome='missed', created_at=OLD)
        records = [call, call, event(ALPHA), event(ALPHA, kind='call', outcome='answered'),
                   event(BETA, kind='call', outcome='not_answered', phone='SHARED'),
                   event(GAMMA, direction='outbound')]
        cards = board(ALPHA, GAMMA)
        cards['leads'][0]['source_updated_at'] = OLD
        before = copy.deepcopy((records, cards))
        report = inbound_card_coverage(records, cards, complete=True)
        self.assertEqual(report['source_window'], 'complete')
        self.assertEqual(report['groups']['any'], {'threads': 2, 'no_exact_card': 1, 'source_older': 1,
                                                  'source_at_or_after': 0, 'time_unknown': 0})
        self.assertEqual(report['groups']['calls']['threads'], 2)
        self.assertEqual(report['groups']['missed_calls']['source_at_or_after'], 1)
        self.assertEqual(report['groups']['missed_calls']['no_exact_card'], 1)
        self.assertEqual(report['groups']['texts']['threads'], 1)
        self.assertEqual((records, cards), before)
        for token in (ALPHA, BETA, GAMMA, 'PRIVATE', 'SHARED'):
            self.assertNotIn(token, json.dumps(report))

    def test_missing_time_is_unknown_even_on_a_recently_edited_card(self):
        cards = board(ALPHA, BETA, GAMMA)
        cards['leads'][0].update(source_updated_at=None, owner_updated_at=NOW, received_at=NOW)
        cards['leads'][1]['source_updated_at'] = '2026-12-31T11:00:00+01:00'
        records = [event(ALPHA), event(BETA), event(GAMMA), event(GAMMA, created_at=None)]
        counts = inbound_card_coverage(records, cards)['groups']['texts']
        self.assertEqual(counts['source_at_or_after'], 1)
        self.assertEqual(counts['time_unknown'], 2)
        self.assertEqual(counts['source_older'], 0)

    def test_known_staleness_cannot_be_cleared_by_a_later_undated_observation(self):
        cards = board(ALPHA)
        cards['leads'][0]['source_updated_at'] = OLD
        items = [event(ALPHA, created_at=None), event(ALPHA)]
        first = inbound_card_coverage(items, cards)
        self.assertEqual(first, inbound_card_coverage(list(reversed(items)), cards))
        self.assertEqual(first['groups']['any']['source_older'], 1)

    def test_later_activity_is_not_a_missing_card_in_an_older_snapshot(self):
        cards = {**board(ALPHA), 'captured_at': OLD}
        report = inbound_card_coverage([event(BETA), event(ALPHA, created_at=OLD)], cards, complete=True)
        self.assertEqual(report['source_window'], 'partial')
        self.assertEqual(report['threads_after_dashboard_snapshot'], 1)
        self.assertEqual(report['groups']['any']['no_exact_card'], 0)
        self.assertEqual(report['groups']['any']['time_unknown'], 1)

    def test_invalid_explicit_snapshot_time_cannot_establish_a_gap(self):
        for stamp in (None, 'invalid', '2026-12-31T09:00:00'):
            cards = {**board(), 'captured_at': stamp}
            report = inbound_card_coverage([event(ALPHA)], cards, complete=True)
            self.assertEqual(report['dashboard'], 'dashboard_snapshot_time_invalid')
            self.assertEqual(report['groups']['any']['threads'], 1)
            self.assertIsNone(report['groups']['any']['no_exact_card'])

    def test_inaccessible_list_and_confirmed_empty_are_different(self):
        unavailable = inbound_card_coverage(None, board(), complete=True)
        self.assertEqual(unavailable['source_window'], 'unavailable')
        self.assertIsNone(unavailable['groups'])
        self.assertEqual(inbound_card_coverage([], board())['source_window'], 'partial')
        empty = inbound_card_coverage([], board(), complete=True)
        self.assertEqual(empty['source_window'], 'complete')
        self.assertEqual(empty['groups']['any']['threads'], 0)
        self.assertEqual(inbound_card_coverage([event(ALPHA)], board())['groups']['any']['no_exact_card'], 1)

    def test_invalid_source_ids_cannot_establish_a_missing_card(self):
        for source_id in ('chat:' + ALPHA + ' ', ' chat:' + ALPHA, 'x' * 151):
            cards = board(ALPHA)
            cards['leads'][0].update(id='beside:' + source_id, source_id=source_id)
            report = inbound_card_coverage([event(ALPHA)], cards)
            self.assertEqual(report['dashboard'], 'invalid_dashboard_source_identity')
            self.assertIsNone(report['groups']['any']['no_exact_card'])

    def test_incomplete_or_duplicate_cards_never_mean_zero_matches(self):
        for cards in (None, {}, {'complete': False, 'leads': []}, board(ALPHA, ALPHA),
                      {**board(ALPHA), 'limit': 1}, {'complete': True, 'leads': [{}]}):
            result = inbound_card_coverage([event(ALPHA)], cards)
            self.assertNotEqual(result['dashboard'], 'complete')
            self.assertEqual(result['groups']['any']['threads'], 1)
            self.assertIsNone(result['groups']['any']['no_exact_card'])
            self.assertIsNone(result['groups']['any']['source_older'])

    def test_invalid_identity_and_unknown_direction_leave_partial_evidence(self):
        result = inbound_card_coverage([event('PRIVATE'), event(BETA, direction='unknown'),
                                       event(ALPHA, kind='call', outcome='in_progress')], board(), complete=True)
        self.assertEqual(result['source_window'], 'partial')
        self.assertEqual(result['threads_with_unknown_call_outcomes'], 1)
        self.assertEqual(result['groups']['any']['threads'], 1)
        self.assertEqual(result['groups']['missed_calls']['threads'], 0)

    def test_rendered_recap_and_missing_message_id_never_prove_event_delivery(self):
        recap = {'id': BETA, 'messages': [{'kind': 'call'}]}
        self.assertEqual(rendered_message_coverage([recap], board())['source_window'], 'unavailable')
        message = {'id': ALPHA, 'acquisition': {'messages_verified': True}, 'messages': [
            {'id': None, 'at': OLD, 'direction': 'inbound', 'kind': 'message'}]}
        report = rendered_message_coverage([recap, message], board(ALPHA))
        self.assertIsNone(report['groups']['calls'])
        self.assertIsNone(report['groups']['missed_calls'])
        self.assertEqual(report['groups']['texts']['time_unknown'], 1)
        self.assertEqual(report['source_window'], 'partial')


if __name__ == '__main__':
    unittest.main()
