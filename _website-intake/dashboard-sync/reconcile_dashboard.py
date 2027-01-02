"""Verify source IDs/fields against live Owner Desk using existing private APIs.
Writes source-status metadata only. Never writes inquiries or sends messages.
A saved-record reconciliation is not a fresh Beside scan.
"""
from __future__ import annotations
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import re
import time
from urllib import request, parse
from beside_attempt import SERVER_CODES, verified_receipt
from beside_card_coverage import CheckError, index_rows, parse_instant

PRIVATE = Path(r'C:\Users\LP15\PerfectTiming-Pipeline-private')
SYNC_CONFIG = Path(r'C:\Users\LP15\Codex\PerfectTiming-LeadDesk\dashboard-sync-private\config.json')
OWNER = 'https://perfect-timing-owner-desk.prudhvi-pallempati.chatgpt.site'
CLOUD = 'https://perfect-timing-cloud-intake.prudhvi-pallempati.chatgpt.site'
BESIDE = PRIVATE / 'beside-recovery-20261013'
REPORT = PRIVATE / 'dashboard-reconciliation-status.json'
SOURCE_FIELDS = ('name','phone','email','vehicle','concern','source_status')
class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def utc_millis():
    # The hosted TypeScript API persists JavaScript Date precision (milliseconds).
    # Generate matching precision instead of weakening exact readback verification.
    return datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')

def canonical(value):
    return json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'),allow_nan=False)
def load(path):
    return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def atomic_json(path,value):
    temp=path.with_name(path.name+'.'+str(os.getpid())+'.tmp')
    temp.write_text(canonical(value),encoding='utf-8')
    temp.replace(path)
def instant(value):
    """Compare instants, not ISO spelling or timezone offsets."""
    if value in (None,''):return None
    if not isinstance(value,str):raise CheckError('invalid_source_timestamp')
    try:
        parsed=datetime.fromisoformat(value.replace('Z','+00:00'))
        if parsed.tzinfo is None:
            if len(value)!=10:raise ValueError('offset required')
            parsed=parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)
    except (ValueError,OverflowError) as exc:
        raise CheckError('invalid_source_timestamp') from exc

def metadata_matches(saved,expected):
    return (isinstance(saved,dict)
        and all(saved.get(k)==expected[k] for k in ('name','status','record_count','detail'))
        and all(instant(saved.get(k))==instant(expected.get(k)) for k in ('observed_at','latest_record_at')))

def completed_proof_owner(receipt,proof,windows_refresh_enabled):
    """Who completed the live last-success job: 'local' (receipt matches this machine's proof) or
    'other_worker'. Strict when this machine runs Beside refresh: a mismatch then only passes if the
    live receipt is newer than the local proof (a later job by another worker); otherwise it fails."""
    if not isinstance(receipt,dict) or not isinstance(proof,dict):
        raise CheckError('beside_completed_job_and_local_proof_differ')
    live_at,local_at=parse_instant(receipt.get('capturedAt')),parse_instant(proof.get('captured_at'))
    if not live_at or not local_at or any(
            not isinstance(receipt.get(k),str) or not re.fullmatch('[a-f0-9]{64}',receipt[k])
            for k in ('planSha256','afterSha256')):
        raise CheckError('beside_completed_job_and_local_proof_differ')
    if receipt['planSha256']==proof.get('plan_sha256') and receipt['afterSha256']==proof.get('after_sha256'):
        if (live_at!=local_at or ('before_sha256' in proof and proof['before_sha256']!=receipt.get('beforeSha256'))
                or ('readback_at' in proof and parse_instant(proof['readback_at'])!=parse_instant(receipt.get('readbackAt')))):
            raise CheckError('beside_completed_job_and_local_proof_differ')
        return 'local'
    if not windows_refresh_enabled:
        return 'other_worker'
    if live_at>local_at:
        return 'other_worker'
    raise CheckError('beside_completed_job_and_local_proof_differ')

def scan_evidence(state,proof,windows_refresh_enabled,as_of):
    """Last successful capture and current worker liveness are independent measurements."""
    state=state if isinstance(state,dict) else {}
    worker=state.get('worker')
    worker=worker if isinstance(worker,dict) else {}
    seen=parse_instant(worker.get('lastSeenAt'))
    now=parse_instant(as_of)
    receipt=state.get('lastSuccessReceipt')
    status=state.get('status')
    result={'fresh_scan_performed':False,
        'scan_worker_online':worker.get('online') if type(worker.get('online')) is bool else None,
        'scan_worker_last_seen_at':seen.isoformat() if seen else None,
        'scan_worker_heartbeat_age_seconds':int((now-seen).total_seconds()) if now and seen and seen<=now else None,
        'queue_status':status if status in ('complete','idle','running','queued','attention','failed') else None,
        'last_verified_scan_at':None,'scan_readback_at':None,'completed_by':None,'scan_age_seconds':None,
        'receipt_status':'unavailable' if receipt is None else 'invalid','scan_counts':None,
        'skipped_basis':None,'scan_scope':None}
    if not verified_receipt(receipt) or (status=='complete' and 'receipt' in state
                                          and canonical(state['receipt'])!=canonical(receipt)):
        return result
    captured=parse_instant(receipt.get('capturedAt'))
    readback=parse_instant(receipt.get('readbackAt'))
    if not captured or not readback or not now or readback>now:
        return result
    owner=completed_proof_owner(receipt,proof,windows_refresh_enabled)
    result.update(last_verified_scan_at=captured.isoformat().replace('+00:00','Z'),
        scan_readback_at=readback.isoformat().replace('+00:00','Z'),
        scan_age_seconds=int((now-captured).total_seconds()),completed_by=owner,receipt_status='verified',
        scan_counts=dict(receipt['counts']),
        skipped_basis='not_rendered' if owner=='local' else 'worker_specific',
        scan_scope='bounded_rendered_window' if owner=='local' else None)
    return result

def compare(events,current,expected):
    actual,prior=index_rows(current),index_rows(expected)
    if len({row['id'] for row in events})!=len(events):
        raise CheckError('duplicate_cloud_ids')
    roots=[row for row in events if row['id']==row['root_id']]
    root_ids={row['id'] for row in roots}
    if any(row['root_id'] not in root_ids for row in events):
        raise CheckError('unmatched_linked_cloud_event')
    missing_web,missing_beside,differences=[],[],[]
    regressions=0
    for row in roots:
        key='website:'+row['id'];target=actual.get(key)
        if target is None:
            missing_web.append(key);continue
        payload=row['payload']
        for field in ('name','phone','email','vehicle'):
            if (payload.get(field) or '')!=(target.get(field) or ''):
                differences.append({'id':key,'field':field})
        if (payload.get('details') or '') not in (target.get('concern') or ''):
            differences.append({'id':key,'field':'repair_description'})
    for key,old in prior.items():
        if old['source'] not in ('beside','beside-history'):continue
        target=actual.get(key)
        if target is None:
            missing_beside.append(key);continue
        current_version,previous_version=instant(target.get('source_updated_at')),instant(old.get('source_updated_at'))
        if previous_version is not None and (current_version is None or current_version<previous_version):
            regressions+=1
            differences.append({'id':key,'field':'source_updated_at'})
        newer=current_version is not None and (previous_version is None or current_version>previous_version)
        for field in SOURCE_FIELDS:
            before,after=old.get(field) or '',target.get(field) or ''
            if before!=after and (not newer or (before and not after)):
                differences.append({'id':key,'field':field})
    counts=Counter(row['source'] for row in actual.values())
    prior_counts=Counter(row['source'] for row in prior.values())
    matched=sum(row['source']=='beside' and key in prior for key,row in actual.items())
    outside=counts['beside']-matched
    tests=sum(row['payload'].get('ownerTest') is True for row in roots)
    return {'delivery_ok':not(missing_web or missing_beside or differences),
        'dashboard_records':len(actual),'unique_dashboard_records':len(actual),
        'website':{'source_requests':len(roots),'matched':len(roots)-len(missing_web),'owner_tests':tests,
            'not_marked_as_test':len(roots)-tests,'linked_events':len(events)-len(roots),'missing_ids':missing_web},
        'beside':{'saved_cards':counts['beside'],'expected_saved_cards':prior_counts['beside'],
            'matched_saved_cards':matched,'outside_saved_proof':outside,
            'all_saved_cards_in_proof':outside==0,'source_timestamp_regressions':regressions,
            'saved_cards_without_source_time':sum(row['source']=='beside' and not parse_instant(row.get('source_updated_at'))
                                                   for row in actual.values()),
            'historical_cards':counts['beside-history'],'expected_historical_cards':prior_counts['beside-history'],'missing_ids':missing_beside},
        'field_differences':differences}

def metadata_publish_allowed(publish, state):
    # Unavailable queue state does not establish that the descriptor is free to update.
    return publish and isinstance(state,dict) and state.get('status') in ('complete','idle','attention','failed')

def delivery_summary(events,current,expected):
    """Keep exact comparison keys in memory. Persist counts only, including on failure."""
    result=compare(events,current,expected)
    for source in ('website','beside'):
        result[source]['missing_count']=len(result[source].pop('missing_ids'))
    differences=result.pop('field_differences')
    result['field_difference_count']=len(differences)
    result['differences_by_field']=dict(Counter(item['field'] for item in differences))
    return result

def latest_received_at(baseline):
    # This field is the latest saved receipt, not a substitute for an inbound event clock.
    times=(instant(row.get('received_at')) for row in baseline['leads'] if row['source']=='beside')
    latest=max((moment for moment in times if moment is not None),default=None)
    return latest.isoformat(timespec='milliseconds').replace('+00:00','Z') if latest else None

def beside_scan_status(state, worker_online, scan_at):
    """Return truthful source status/detail; a worker heartbeat is not a fresh scan."""
    state=state if isinstance(state,dict) else {}
    queue_status=state.get('status')
    reason=state.get('errorCode') or state.get('error')
    if not isinstance(reason,str) or reason not in SERVER_CODES:
        reason=''
    when=parse_instant(scan_at)
    scan_at=when.isoformat().replace('+00:00','Z') if when else None
    if queue_status not in ('complete','idle') or worker_online is not True or not scan_at:
        if queue_status=='attention':
            label='Beside capture needs attention'
        elif queue_status=='failed' or worker_online is not True:
            label='Beside capture is unavailable'
        elif not scan_at:
            label='No verified Beside capture is recorded'
        else:
            label='Beside capture state is unverified'
        suffix=f' ({reason})' if reason else ''
        detail=(f'{label}{suffix}. Last verified scan: {scan_at or "not available"}. '
            'Calls and texts after that scan are UNVERIFIED. A worker heartbeat does not prove a fresh Beside capture.')
        return 'error',detail
    return 'historical',(
        f'Last verified scan: {scan_at}. This is a saved snapshot, not a live feed of every call/text. '
        'The worker is online; this check did not scrape new messages.')

def run(*,publish=True,budget_seconds=45):
    started=time.monotonic();checked=utc_millis()
    result={'checked_at':checked,'ok':False,'delivery_ok':False,'delivery_status':'unverified'}
    try:
        if budget_seconds<5:raise CheckError('reconciliation_time_budget_unavailable')
        cc,sc=load(PRIVATE/'cloud-intake.json'),load(SYNC_CONFIG)
        if cc.get('url')!=CLOUD or sc.get('url','').removesuffix('/api/sync').rstrip('/')!=OWNER:
            raise CheckError('unexpected_service_destination')
        headers={'cloud':{'Authorization':'Bearer '+cc['private_token']},
            'owner':{'OAI-Sites-Authorization':'Bearer '+sc['service_token'],'x-owner-sync-token':sc['sync_token']}}
        opener=request.build_opener(request.ProxyHandler({}),NoRedirect())
        def call(kind,path,body=None):
            remaining=budget_seconds-(time.monotonic()-started)
            if remaining<=1:raise CheckError('reconciliation_deadline_reached')
            req=request.Request((CLOUD if kind=='cloud' else OWNER)+path,
                data=None if body is None else canonical(body).encode(),
                headers={'Content-Type':'application/json','Accept':'application/json','User-Agent':'PerfectTiming-ID-Reconciliation/1.0',**headers[kind]})
            with opener.open(req,timeout=min(15,remaining)) as response:
                raw=response.read(4_000_001)
                if len(raw)>4_000_000:raise CheckError('response_too_large')
                value=json.loads(raw)
                if value.get('ok') is not True:raise CheckError('service_response_unconfirmed')
                return value
        events,cursor=[],''
        for _ in range(100):
            page=call('cloud','/private/leads?after='+parse.quote(cursor,safe=''))
            events.extend(page['leads'])
            if len(page['leads'])<100:break
            if page['cursor']==cursor:raise CheckError('cloud_cursor_not_advancing')
            cursor=page['cursor']
        else:raise CheckError('cloud_pagination_limit')
        live=call('owner','/api/beside-refresh/worker',{'action':'baseline'})
        settings=load(BESIDE/'refresh/settings.json')
        proof_path=Path(settings['last_verified_job']).resolve()
        if not proof_path.is_relative_to((BESIDE/'refresh/runs').resolve()):raise CheckError('unexpected_beside_proof_path')
        proof=load(proof_path);expected=load(proof_path.parent/'ownerdesk-after.json')
        if hashlib.sha256(canonical(expected).encode()).hexdigest()!=proof['after_sha256']:
            raise CheckError('beside_readback_hash_mismatch')
        result.update(delivery_summary(events,live['baseline'],expected))
        # A receipt from another worker dates that scan. Only the separately hashed
        # local proof supplies the expected card IDs for this reconciliation.
        scan=scan_evidence(live['state'],proof,sc.get('beside_refresh_enabled') is True,
                           live['baseline'].get('captured_at',checked))
        result['beside'].update(scan)
        health=call('cloud','/private/health')
        result.update(cloud_pending_handoffs=health.get('pending'),cloud_pending_owner_alerts=health.get('owner_alerts_pending'),
            all_sources_live=False,customer_messages_sent=False,inquiry_records_written=0,dashboard_status_updated=False)
        result['metadata_deferred_for_scan'] = bool(publish and not metadata_publish_allowed(publish,live['state']))
        if metadata_publish_allowed(publish,live['state']):
            scan_status,scan_detail=beside_scan_status(live['state'],scan['scan_worker_online'],scan['last_verified_scan_at'])
            verdict='Saved-record reconciliation passed.' if result['delivery_ok'] else 'ACTION NEEDED: missing records or changed source fields. See private reconciliation receipt.'
            detail=(f"{verdict} {result['beside']['matched_saved_cards']} of {result['beside']['saved_cards']} current Beside cards in the saved proof. "
                f"{result['beside']['historical_cards']} historical cards saved. "
                f"{scan_detail} Website IDs checked: {result['website']['matched']}/{result['website']['source_requests']} including owner tests.")
            source={'id':'beside','name':'Beside saved scans','status':scan_status if result['delivery_ok'] else 'error',
                'observed_at':checked,'latest_record_at':latest_received_at(live['baseline']),
                'record_count':result['beside']['saved_cards'],'detail':detail}
            if len(detail)>600:raise CheckError('source_detail_too_long')
            ack=call('owner','/api/sync',{'leads':[],'sources':[source]})
            if type(ack.get('accepted')) is not int or ack['accepted']!=0:raise CheckError('metadata_update_not_confirmed')
            after=call('owner','/api/beside-refresh/worker',{'action':'baseline'})
            result.update(delivery_summary(events,after['baseline'],expected))
            # A local proof can predate many current cards. Check those against
            # the first read as well, even if the net card count did not change.
            transition=delivery_summary([],after['baseline'],live['baseline'])
            result['beside'].update(readback_missing_count=transition['beside']['missing_count'],
                readback_timestamp_regressions=transition['beside']['source_timestamp_regressions'])
            after_scan=scan_evidence(after['state'],proof,sc.get('beside_refresh_enabled') is True,
                                     after['baseline'].get('captured_at',checked))
            result['beside'].update(after_scan)
            if (live['state'].get('lastSuccessReceipt')!=after['state'].get('lastSuccessReceipt')
                    or scan['queue_status']!=after_scan['queue_status']
                    or scan['receipt_status']!=after_scan['receipt_status']
                    or scan['scan_worker_online']!=after_scan['scan_worker_online']):
                raise CheckError('beside_scan_changed_during_readback')
            if (not transition['delivery_ok'] or transition['beside']['outside_saved_proof']
                    or transition['beside']['historical_cards']!=transition['beside']['expected_historical_cards']
                    or latest_received_at(after['baseline'])!=source['latest_record_at']):
                raise CheckError('beside_cards_changed_during_readback')
            saved=next((x for x in after['baseline']['sources'] if x['id']=='beside'),None)
            if not metadata_matches(saved,source):
                raise CheckError('source_status_readback_mismatch')
            result['dashboard_status_updated']=True
        result['delivery_status']='matched_saved_proof' if result['delivery_ok'] else 'differences'
        result['ok']=(result['delivery_ok'] and health.get('pending')==0
                      and scan['receipt_status']=='verified' and scan['queue_status'] is not None)
    except Exception as exc:
        result.update(ok=False,delivery_ok=False,error=str(exc) if isinstance(exc,CheckError) else type(exc).__name__)
    result['duration_seconds']=round(time.monotonic()-started,3)
    atomic_json(REPORT,result)
    return result

if __name__=='__main__':
    result=run();print(canonical(result));raise SystemExit(0 if result['ok'] else 1)
