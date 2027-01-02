import copy
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest import mock
import reconcile_dashboard as check


def row(source, key):
    return {'id':source+':'+key,'source':source,'source_id':key,'name':'Synthetic','phone':'2395550100','email':'',
        'vehicle':'Synthetic vehicle','concern':'Synthetic repair problem','source_status':'new',
        'source_updated_at':'2026-10-15T10:00:00Z','received_at':'2026-10-15T09:00:00Z',
        'stage':'current_review','notes':'Owner note stays private'}

def baseline(rows):
    return {'complete':True,'limit':1000,'leads':rows,'sources':[]}

class ReconciliationTests(unittest.TestCase):
    def setUp(self):
        self.rows=[row('website','web1'),row('beside','chat:b1'),row('beside-history','hist1')]
        self.events=[{'id':'web1','root_id':'web1','payload':{'name':'Synthetic','phone':'2395550100','vehicle':'Synthetic vehicle','details':'Synthetic repair problem','ownerTest':True}}]
        self.before=baseline(copy.deepcopy(self.rows))
    def check(self,rows=None,events=None):
        return check.compare(self.events if events is None else events,baseline(self.rows if rows is None else rows),self.before)
    def test_exact_ids_and_fields(self):
        result=self.check();self.assertTrue(result['delivery_ok']);self.assertEqual(result['website']['matched'],1)
        self.assertEqual(result['website']['owner_tests'],1);self.assertEqual(result['beside']['saved_cards'],1)
    def test_missing_website_fails(self):
        result=self.check(self.rows[1:]);self.assertFalse(result['delivery_ok']);self.assertEqual(result['website']['missing_ids'],['website:web1'])
    def test_missing_beside_fails(self):
        result=self.check([self.rows[0],self.rows[2]]);self.assertFalse(result['delivery_ok']);self.assertEqual(result['beside']['missing_ids'],['beside:chat:b1'])
    def test_duplicate_ids_rejected(self):
        with self.assertRaises(check.CheckError):self.check(self.rows+[self.rows[0]])
    def test_wrong_identity_rejected(self):
        self.rows[0]['id']='website:wrong'
        with self.assertRaises(check.CheckError):self.check()
    def test_truncated_baseline_rejected(self):
        self.before['complete']=False
        with self.assertRaises(check.CheckError):self.check()
    def test_limit_baseline_rejected(self):
        self.before['limit']=3
        with self.assertRaises(check.CheckError):self.check()
    def test_linked_voice_is_not_second_request(self):
        result=self.check(events=self.events+[{'id':'voice1','root_id':'web1','payload':{}}])
        self.assertEqual(result['website']['source_requests'],1);self.assertEqual(result['website']['linked_events'],1)
    def test_orphan_linked_event_rejected(self):
        with self.assertRaises(check.CheckError):self.check(events=self.events+[{'id':'voice1','root_id':'wrong','payload':{}}])
    def test_problem_loss_detected(self):
        self.rows[0]['concern']='';self.assertFalse(self.check()['delivery_ok'])
    def test_beside_source_regression_detected(self):
        self.rows[1]['vehicle']='';self.assertFalse(self.check()['delivery_ok'])
    def test_timestamp_loss_or_regression_alone_fails_saved_delivery(self):
        for index in (1,2):
            for timestamp in (None,'2000-01-01T12:00:00Z'):
                rows=copy.deepcopy(self.rows)
                rows[index]['source_updated_at']=timestamp
                result=self.check(rows)
                self.assertFalse(result['delivery_ok'])
                self.assertEqual(result['beside']['source_timestamp_regressions'],1)
                self.assertEqual(result['field_differences'],[{'id':rows[index]['id'],'field':'source_updated_at'}])

    def test_proof_coverage_uses_identity_not_net_change_in_count(self):
        replacement=row('beside','chat:new')
        result=self.check([self.rows[0],replacement,self.rows[2]])
        self.assertEqual(result['beside']['saved_cards'],1)
        self.assertEqual(result['beside']['matched_saved_cards'],0)
        self.assertEqual(result['beside']['outside_saved_proof'],1)
        self.assertFalse(result['delivery_ok'])
        result=self.check(self.rows+[replacement])
        self.assertTrue(result['delivery_ok'])
        self.assertEqual(result['beside']['matched_saved_cards'],1)
        self.assertEqual(result['beside']['outside_saved_proof'],1)
        self.assertFalse(result['beside']['all_saved_cards_in_proof'])

    def test_incomplete_dashboard_is_not_empty(self):
        for value in (None,{},baseline([{}]),baseline([row('beside','')]),{**baseline([]),'limit':False}):
            with self.assertRaises(check.CheckError):
                check.index_rows(value)
        self.assertEqual(check.index_rows(baseline([])),{})
    def test_newer_enrichment_allowed_but_blank_loss_not(self):
        self.rows[1]['source_updated_at']='2026-10-16T10:00:00Z';self.rows[1]['concern']='Newer verified details'
        self.assertTrue(self.check()['delivery_ok']);self.rows[1]['phone']='';self.assertFalse(self.check()['delivery_ok'])
    def test_owner_decisions_not_compared_or_mutated(self):
        self.rows[1]['stage']='completed';self.rows[1]['notes']='New owner note'
        before=copy.deepcopy(self.rows);self.assertTrue(self.check()['delivery_ok']);self.assertEqual(before,self.rows)
    def test_compare_does_not_modify_source_data(self):
        before=copy.deepcopy((self.rows,self.events,self.before));self.check()
        self.assertEqual(before,(self.rows,self.events,self.before))

class AuthorityTests(unittest.TestCase):
    def test_browser_refresh_owns_beside_status(self):
        import sync_dashboard as sync
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'config.json'
            path.write_text(json.dumps({'url':'https://example.invalid','service_token':'synthetic-service-token','sync_token':'synthetic-sync-token','website_source_authority':'cloud','beside_source_authority':'browser_refresh'}))
            config=sync.read_config(path)
            snapshot={'leads':[{'id':'preserved'}],'sources':[{'id':x} for x in ['website','beside','beside-history','zoho']]}
            result=sync.apply_source_authorities(snapshot,config)
            self.assertEqual(result['leads'],snapshot['leads']);self.assertEqual([x['id'] for x in result['sources']],['beside-history','zoho'])
    def test_existing_zoho_authority_kept(self):
        import sync_dashboard as sync
        data={'leads':[],'sources':[{'id':'beside'}]}
        self.assertEqual(sync.apply_source_authorities(data,{'beside_source_authority':'zoho_adapter'})['sources'],[])

class TimestampTests(unittest.TestCase):
    def test_latest_received_is_chronological_and_read_back(self):
        older={**row('beside','chat:old'),'received_at':'2026-12-31T18:30:00+02:00'}
        newer={**row('beside','chat:new'),'received_at':'2026-12-31T17:00:00Z'}
        when=check.latest_received_at(baseline([older,newer,row('website','ignored')]))
        self.assertEqual(when,'2026-12-31T17:00:00.000Z')
        descriptor={'name':'Test','status':'historical','detail':'Test','record_count':2,
                    'observed_at':when,'latest_record_at':when}
        self.assertFalse(check.metadata_matches({**descriptor,'latest_record_at':older['received_at']},descriptor))
        self.assertTrue(check.metadata_matches({**descriptor,'latest_record_at':newer['received_at']},descriptor))
        self.assertIsNone(check.latest_received_at(baseline([])))

    def test_published_timestamp_roundtrips_javascript_milliseconds(self):
        value=check.utc_millis()
        self.assertRegex(value,r'^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$')
        instant=check.instant(value)
        self.assertEqual(instant.microsecond % 1000,0)
        saved=instant.isoformat(timespec='milliseconds').replace('+00:00','Z')
        expected={'name':'Beside saved scans','status':'historical','record_count':19,'detail':'Synthetic','observed_at':value}
        self.assertTrue(check.metadata_matches({**expected,'observed_at':saved},expected))
    def test_true_millisecond_difference_is_still_rejected(self):
        expected={'name':'Beside saved scans','status':'historical','record_count':19,'detail':'Synthetic','observed_at':'2026-10-17T04:08:09.798Z'}
        self.assertFalse(check.metadata_matches({**expected,'observed_at':'2026-10-17T04:08:09.799Z'},expected))

    def test_equivalent_utc_spellings_match(self):
        expected={'name':'Beside saved scans','status':'historical','record_count':19,'detail':'Synthetic','observed_at':'2026-10-16T12:00:00+00:00'}
        saved={**expected,'observed_at':'2026-10-16T12:00:00.000Z'}
        self.assertTrue(check.metadata_matches(saved,expected))
    def test_different_instants_do_not_match(self):
        self.assertNotEqual(check.instant('2026-10-16T12:00:00Z'),check.instant('2026-10-16T12:01:00Z'))
    def test_offsets_are_compared_chronologically(self):
        self.assertLess(check.instant('2026-10-16T13:00:00+02:00'),check.instant('2026-10-16T12:00:00Z'))
    def test_historical_dates_remain_supported(self):
        self.assertEqual(check.instant('2026-09-26'),check.instant('2026-09-26T00:00:00Z'))
    def test_ambiguous_datetime_rejected(self):
        with self.assertRaises(check.CheckError):check.instant('2026-10-16T12:00:00')

class ActiveScanTests(unittest.TestCase):
    def test_active_scan_owns_source_descriptor(self):
        for status in ('queued','running','unknown',None):
            self.assertFalse(check.metadata_publish_allowed(True,{'status':status}))
        self.assertFalse(check.metadata_publish_allowed(True,None))
    def test_completed_scan_can_publish(self):
        self.assertTrue(check.metadata_publish_allowed(True,{'status':'complete'}))
        self.assertFalse(check.metadata_publish_allowed(False,{'status':'complete'}))

class BesideScanStatusTests(unittest.TestCase):
    def test_untrusted_status_and_timestamp_cannot_become_source_detail(self):
        status,detail=check.beside_scan_status({'status':'complete'},True,'PRIVATE')
        self.assertEqual(status,'error')
        self.assertNotIn('PRIVATE',detail)
        status,detail=check.beside_scan_status({'status':'failed','error':'PRIVATE'},True,None)
        self.assertNotIn('PRIVATE',detail)
        status,detail=check.beside_scan_status({'status':'failed','errorCode':'LEASE_EXPIRED'},True,None)
        self.assertIn('LEASE_EXPIRED',detail)

    def test_attention_queue_overrides_online_heartbeat(self):
        status,detail=check.beside_scan_status(
            {'status':'attention','error':'LEASE_EXPIRED'},True,'2026-11-02T18:33:30Z')
        self.assertEqual(status,'error')
        self.assertIn('needs attention (LEASE_EXPIRED)',detail)
        self.assertIn('Calls and texts after that scan are UNVERIFIED',detail)
        self.assertIn('heartbeat does not prove a fresh Beside capture',detail)

    def test_complete_queue_with_verified_scan_is_historical(self):
        status,detail=check.beside_scan_status(
            {'status':'complete'},True,'2026-11-02T18:33:30Z')
        self.assertEqual(status,'historical')
        self.assertIn('Last verified scan: 2026-11-02T18:33:30Z',detail)
        self.assertIn('not a live feed',detail)

    def test_missing_scan_is_error_even_if_worker_is_online(self):
        status,detail=check.beside_scan_status({'status':'complete'},True,None)
        self.assertEqual(status,'error')
        self.assertIn('No verified Beside capture is recorded',detail)
        self.assertIn('UNVERIFIED',detail)

    def test_offline_worker_marks_saved_snapshot_unverified(self):
        status,detail=check.beside_scan_status(
            {'status':'complete'},False,'2026-11-02T18:33:30Z')
        self.assertEqual(status,'error')
        self.assertIn('Beside capture is unavailable',detail)
        self.assertIn('UNVERIFIED',detail)


class CompletedProofOwnerTests(unittest.TestCase):
    PROOF={'plan_sha256':'a'*64,'after_sha256':'b'*64,'captured_at':'2026-10-21T09:02:40.000Z'}
    def test_matching_receipt_is_local(self):
        r={'planSha256':'a'*64,'afterSha256':'b'*64,'capturedAt':'2026-10-21T09:02:40.000Z'}
        self.assertEqual(check.completed_proof_owner(r,self.PROOF,True),'local')
    def test_missing_hashes_cannot_match(self):
        with self.assertRaises(check.CheckError):
            check.completed_proof_owner({},{},True)
    def test_windows_refresh_disabled_accepts_other_worker(self):
        r={'planSha256':'c'*64,'afterSha256':'d'*64,'capturedAt':'2026-10-22T00:17:56.069Z'}
        self.assertEqual(check.completed_proof_owner(r,self.PROOF,False),'other_worker')
    def test_enabled_accepts_only_a_newer_other_job(self):
        newer={'planSha256':'c'*64,'afterSha256':'d'*64,'capturedAt':'2026-10-22T00:17:56.069Z'}
        self.assertEqual(check.completed_proof_owner(newer,self.PROOF,True),'other_worker')
        same_time={'planSha256':'c'*64,'afterSha256':'d'*64,'capturedAt':'2026-10-21T09:02:40.000Z'}
        with self.assertRaises(check.CheckError):check.completed_proof_owner(same_time,self.PROOF,True)
        with self.assertRaises(check.CheckError):check.completed_proof_owner({},self.PROOF,True)

class CaptureReceiptTests(unittest.TestCase):
    def setUp(self):
        self.proof={'plan_sha256':'a'*64,'after_sha256':'b'*64,'captured_at':'2026-12-01T00:00:00Z'}
        self.counts={'conversationsRead':7,'conversationsChanged':2,'archivedObservations':14,
                     'newCards':1,'updatedCards':0,'heldCards':1,'skippedConversations':5,'confirmedBatches':1}
        self.receipt={'planSha256':'c'*64,'beforeSha256':'d'*64,'afterSha256':'e'*64,
                      'capturedAt':'2026-12-30T10:00:00Z','readbackAt':'2026-12-30T10:01:00Z',
                      'readbackVerified':True,'counts':self.counts}
        self.state={'status':'complete','worker':{'online':True,'lastSeenAt':'2026-12-31T09:59:59Z'},
                    'lastSuccessReceipt':self.receipt}
        self.now='2026-12-31T10:00:00Z'

    def evidence(self,**overrides):
        return check.scan_evidence({**self.state,**overrides},self.proof,False,self.now)

    def test_recent_heartbeat_does_not_rejuvenate_old_capture_or_explain_skips(self):
        data=self.evidence()
        self.assertTrue(data['scan_worker_online'])
        self.assertEqual(data['scan_worker_last_seen_at'],'2026-12-31T09:59:59+00:00')
        self.assertEqual(data['scan_worker_heartbeat_age_seconds'],1)
        self.assertEqual(data['scan_age_seconds'],86400)
        self.assertEqual(data['last_verified_scan_at'],self.receipt['capturedAt'])
        self.assertEqual(data['scan_readback_at'],self.receipt['readbackAt'])
        self.assertFalse(data['fresh_scan_performed'])
        self.assertEqual(data['completed_by'],'other_worker')
        self.assertEqual(data['scan_counts']['skippedConversations'],5)
        self.assertEqual(data['skipped_basis'],'worker_specific')
        self.assertIsNone(data['scan_scope'])
        self.assertIsNone(self.evidence(worker={'online':'false'})['scan_worker_online'])
        self.assertIsNone(self.evidence(worker=None)['scan_worker_online'])
        self.assertIs(self.evidence(worker={'online':False})['scan_worker_online'],False)

    def test_unavailable_or_future_heartbeat_does_not_look_zero_seconds_old(self):
        for seen in (None,'invalid','2026-12-31T10:00:01Z'):
            data=self.evidence(worker={'online':True,'lastSeenAt':seen})
            self.assertIsNone(data['scan_worker_heartbeat_age_seconds'])
            self.assertEqual(data['scan_age_seconds'],86400)
        data=self.evidence(worker={'online':True,'lastSeenAt':self.now},lastSuccessReceipt=None)
        self.assertEqual(data['scan_worker_heartbeat_age_seconds'],0)
        self.assertIsNone(data['scan_age_seconds'])

    def test_completed_queue_receipt_conflict_leaves_capture_unverified(self):
        conflicting={**self.receipt,'afterSha256':'a'*64}
        self.assertEqual(self.evidence(receipt=conflicting)['receipt_status'],'invalid')
        self.assertEqual(self.evidence(status='running',receipt=None)['receipt_status'],'verified')

    def test_local_proof_binds_capture_not_just_identical_hashes(self):
        local={**self.receipt,'planSha256':'a'*64,'afterSha256':'b'*64}
        with self.assertRaises(check.CheckError):
            self.evidence(lastSuccessReceipt=local)
        local['capturedAt']=self.proof['captured_at']
        data=self.evidence(lastSuccessReceipt=local)
        self.assertEqual(data['completed_by'],'local')
        self.assertEqual(data['skipped_basis'],'not_rendered')

    def test_absent_invalid_and_verified_empty_are_distinct(self):
        absent=self.evidence(lastSuccessReceipt=None)
        self.assertEqual(absent['receipt_status'],'unavailable')
        self.assertIsNone(absent['scan_counts'])
        empty=self.evidence(lastSuccessReceipt={**self.receipt,'counts':dict.fromkeys(self.counts,0)})
        self.assertEqual(empty['receipt_status'],'verified')
        self.assertEqual(empty['scan_counts']['conversationsRead'],0)
        for bad in ({},'PRIVATE',{**self.receipt,'readbackVerified':1},
                    {**self.receipt,'afterSha256':None},{**self.receipt,'counts':{'unverified':1}},
                    {**self.receipt,'counts':{**self.counts,'skippedConversations':8}},
                    {**self.receipt,'counts':{**self.counts,'heldCards':False}},
                    {**self.receipt,'capturedAt':'2026-12-30T10:02:00Z'},
                    {**self.receipt,'readbackAt':'2027-01-01T00:00:00Z'}):
            result=self.evidence(lastSuccessReceipt=bad)
            self.assertEqual(result['receipt_status'],'invalid')
            self.assertIsNone(result['scan_counts'])
            self.assertIsNone(result['last_verified_scan_at'])
            self.assertIsNone(result['completed_by'])

    def test_missing_and_changed_ids_never_enter_persisted_receipt(self):
        lost=row('beside','chat:PRIVATE_ID')
        old=row('beside','chat:PRIVATE_DIFFERENCE')
        result=check.delivery_summary([],baseline([{**old,'concern':'PRIVATE_TEXT'}]),baseline([lost,old]))
        self.assertEqual(result['beside']['missing_count'],1)
        self.assertEqual(result['differences_by_field'],{'concern':1})
        self.assertNotIn('PRIVATE',json.dumps(result))

    def simulate(self, change_after=False, edit_readback=None):
        # Every file, clock and HTTP response is synthetic. No transport is constructed.
        before=baseline([row('beside','chat:PRIVATE_RECORD')])
        current=baseline(before['leads']+[row('beside','chat:extra')])
        current['captured_at']=self.now
        self.proof['after_sha256']=hashlib.sha256(check.canonical(before).encode()).hexdigest()
        writes=[]
        def respond(req,timeout):
            if req.full_url.startswith(check.CLOUD):
                body={'pending':0,'owner_alerts_pending':0} if req.full_url.endswith('/health') else {'leads':[]}
            elif req.full_url.endswith('/api/sync'):
                payload=json.loads(req.data)
                self.assertEqual(payload['leads'],[])
                self.assertNotIn('PRIVATE',str(payload))
                writes.extend(payload['sources'])
                body={'accepted':0}
            else:
                self.assertEqual(json.loads(req.data),{'action':'baseline'})
                state=copy.deepcopy(self.state)
                if change_after and writes:
                    state['lastSuccessReceipt']['planSha256']='f'*64
                snapshot=copy.deepcopy(current)
                if edit_readback and writes:
                    edit_readback(snapshot['leads'])
                body={'state':state,'baseline':{**snapshot,'sources':list(writes)}}
            return io.BytesIO(json.dumps({'ok':True,**body}).encode())
        with tempfile.TemporaryDirectory() as root:
            base=Path(root)
            job=base/'refresh'/'runs'/'job'/'run-proof.json'
            files={'cloud-intake.json':{'url':check.CLOUD,'private_token':'SYNTHETIC'},
                   'config.json':{'url':check.OWNER,'service_token':'SYNTHETIC','sync_token':'SYNTHETIC'},
                   'settings.json':{'last_verified_job':str(job)},'run-proof.json':self.proof,
                   'ownerdesk-after.json':before}
            with mock.patch.multiple(check,PRIVATE=base,SYNC_CONFIG=base/'config.json',BESIDE=base,
                                     REPORT=base/'report.json'), \
                 mock.patch.object(check,'load',side_effect=lambda path:files[path.name]), \
                 mock.patch.object(check,'utc_millis',return_value=self.now), \
                 mock.patch.object(check.request,'build_opener',return_value=mock.Mock(open=respond)):
                result=check.run()
                self.assertEqual(json.loads((base/'report.json').read_text()),result)
                self.assertNotIn('PRIVATE',json.dumps(result))
                return result,writes

    def test_saved_subset_and_other_worker_scan_stay_separate_through_readback(self):
        result,writes=self.simulate()
        self.assertTrue(result['ok'],result)
        self.assertEqual(result['beside']['outside_saved_proof'],1)
        self.assertIn('1 of 2',writes[0]['detail'])
        self.assertEqual(result['beside']['scan_age_seconds'],86400)
        self.assertFalse(result['all_sources_live'])

    def test_new_scan_during_readback_is_not_verified_as_earlier_job(self):
        result,writes=self.simulate(change_after=True)
        self.assertFalse(result['ok'])
        self.assertFalse(result['dashboard_status_updated'])
        self.assertEqual(result['error'],'beside_scan_changed_during_readback')
        self.assertEqual(len(writes),1)

    def test_cards_outside_the_old_proof_are_checked_across_the_two_reads(self):
        def swap(rows):
            rows[1]=row('beside','chat:replacement')
        def rewind(rows):
            rows[1]['source_updated_at']='2001-01-01T00:00:00Z'
        for change in (swap,rewind):
            result,writes=self.simulate(edit_readback=change)
            self.assertFalse(result['ok'])
            self.assertEqual(result['error'],'beside_cards_changed_during_readback')
            self.assertEqual(len(writes),1)
            self.assertEqual(result['beside']['readback_missing_count'],int(change is swap))
            self.assertEqual(result['beside']['readback_timestamp_regressions'],int(change is rewind))

    def test_owner_only_edit_on_unbaselined_card_does_not_invalidate_readback(self):
        result,_=self.simulate(edit_readback=lambda rows:rows[1].update(notes='PRIVATE',folder='junk'))
        self.assertTrue(result['ok'])
        self.assertEqual(result['delivery_status'],'matched_saved_proof')

    def test_new_history_during_readback_invalidates_previous_snapshot_counts(self):
        result,_=self.simulate(edit_readback=lambda rows:rows.append(row('beside-history','added')))
        self.assertFalse(result['ok'])
        self.assertEqual(result['error'],'beside_cards_changed_during_readback')

    def test_invalid_receipt_does_not_claim_scan_even_when_saved_delivery_passes(self):
        self.state['lastSuccessReceipt']={'capturedAt':self.now}
        result,writes=self.simulate()
        self.assertTrue(result['delivery_ok'])
        self.assertFalse(result['ok'])
        self.assertEqual(writes[0]['status'],'error')
        self.assertIsNone(result['beside']['scan_counts'])
        self.assertIn('UNVERIFIED',writes[0]['detail'])

    def test_running_queue_keeps_last_scan_and_defers_status_changes(self):
        self.state['status']='running'
        result,writes=self.simulate()
        self.assertTrue(result['metadata_deferred_for_scan'])
        self.assertEqual(result['beside']['last_verified_scan_at'],self.receipt['capturedAt'])
        self.assertEqual(writes,[])


if __name__=='__main__':unittest.main()
