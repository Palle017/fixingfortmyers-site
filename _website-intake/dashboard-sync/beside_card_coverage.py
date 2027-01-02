"""Counts-only comparisons of an already scoped Beside window with an Owner Desk baseline.

No I/O. Callers supply metadata for one verified business line and one time window.
Matching a conversation or comparing its timestamp cannot prove delivery of every event.
"""
from datetime import datetime, timezone
import re


class CheckError(Exception):
    pass


def parse_instant(value):
    """Require an explicit offset for event, readback and worker timestamps."""
    if not isinstance(value, str):
        return None
    try:
        moment = datetime.fromisoformat(value.replace('Z', '+00:00'))
        return moment.astimezone(timezone.utc) if moment.tzinfo else None
    except (ValueError, OverflowError):
        return None


def index_rows(baseline):
    if not isinstance(baseline, dict) or baseline.get('complete') is not True:
        raise CheckError('dashboard_readback_incomplete')
    rows, limit = baseline.get('leads'), baseline.get('limit', 1000)
    if not isinstance(rows, list) or type(limit) is not int or limit <= 0:
        raise CheckError('dashboard_readback_incomplete')
    if len(rows) >= limit:
        raise CheckError('dashboard_readback_at_limit')
    indexed = {}
    for row in rows:
        if (not isinstance(row, dict) or any(not isinstance(row.get(k), str) or not row[k].strip()
                                             for k in ('id', 'source', 'source_id'))
                or row['source'] != row['source'].strip() or row['source_id'] != row['source_id'].strip()
                or len(row['source_id']) > 150 or row['id'] != row['source'] + ':' + row['source_id']):
            raise CheckError('invalid_dashboard_source_identity')
        if row['id'] in indexed:
            raise CheckError('duplicate_dashboard_ids')
        indexed[row['id']] = row
    return indexed


def inbound_card_coverage(events, baseline, *, complete=False):
    """Compare latest inbound activity per native chat ID, never by phone, name or body.

    Input rows carry chat_id, kind (call/text/message), direction, optional created_at
    and optional call outcome. A missed call also belongs to the calls group. Repeated
    observations of the same chat contribute only once to each group. Unknown clocks
    cannot clear a stale flag or certify a current card.
    """
    try:
        cards = index_rows(baseline)
        as_of = parse_instant(baseline.get('captured_at'))
        if 'captured_at' in baseline and as_of is None:
            raise CheckError('dashboard_snapshot_time_invalid')
        card_status = 'complete'
    except CheckError as exc:
        cards = as_of = None
        card_status = 'unavailable' if baseline is None else str(exc)
    result = {'source_window': 'unavailable', 'dashboard': card_status, 'groups': None}
    if not isinstance(events, list):
        return result

    groups = {name: {} for name in ('any', 'calls', 'missed_calls', 'texts')}
    after_snapshot = set()
    unknown_outcomes = set()
    incomplete = complete is not True
    for event in events:
        if not isinstance(event, dict) or event.get('direction') not in ('inbound', 'outbound'):
            incomplete = True
            continue
        if event['direction'] == 'outbound':
            continue
        cid, kind = event.get('chat_id'), event.get('kind')
        if (not isinstance(cid, str) or not re.fullmatch(r'prv_[A-Z0-9]{26}', cid)
                or kind not in ('call', 'text', 'message')):
            incomplete = True
            continue
        at = parse_instant(event.get('created_at'))
        if as_of and at and at > as_of:
            # A later event cannot establish a gap in an earlier card snapshot.
            after_snapshot.add(cid)
            incomplete = True
            continue
        categories = ['any', 'calls' if kind == 'call' else 'texts']
        if kind == 'call':
            if event.get('outcome') in ('missed', 'not_answered'):
                categories.append('missed_calls')
            elif event.get('outcome') not in ('answered', 'ai_receptionist', 'transferred', 'voicemail'):
                unknown_outcomes.add(cid)
                incomplete = True
        for category in categories:
            times = groups[category].setdefault(cid, set())
            times.add(at)

    result['source_window'] = 'partial' if incomplete else 'complete'
    result['threads_after_dashboard_snapshot'] = len(after_snapshot) if as_of else None
    result['threads_with_unknown_call_outcomes'] = len(unknown_outcomes)
    result['groups'] = {}
    for name, chats in groups.items():
        counts = {'threads': len(chats), 'no_exact_card': None, 'source_older': None,
                  'source_at_or_after': None, 'time_unknown': None}
        if cards is not None:
            counts.update(no_exact_card=0, source_older=0, source_at_or_after=0, time_unknown=0)
            for cid, times in chats.items():
                card = cards.get('beside:chat:' + cid)
                if card is None:
                    counts['no_exact_card'] += 1
                    continue
                version = parse_instant(card.get('source_updated_at'))
                if version and any(at and at > version for at in times):
                    counts['source_older'] += 1
                elif not version or None in times or (as_of and version > as_of):
                    counts['time_unknown'] += 1
                else:
                    counts['source_at_or_after'] += 1
        result['groups'][name] = counts
    return result


def rendered_message_coverage(conversations, baseline):
    """A rendered recap or an unverified surface supplies no message inventory."""
    verified = [item for item in conversations if item.get('acquisition', {}).get('messages_verified') is True]
    events = [{'chat_id': item['id'], 'direction': msg['direction'], 'kind': msg['kind'],
               'created_at': msg['at'] if msg['id'] else None}
              for item in verified for msg in item['messages']]
    result = inbound_card_coverage(events if verified else None, baseline, complete=False)
    if verified:
        # A verified message surface does not supply a call inventory.
        result['groups']['calls'] = result['groups']['missed_calls'] = None
        result['threads_with_unknown_call_outcomes'] = None
    return result
