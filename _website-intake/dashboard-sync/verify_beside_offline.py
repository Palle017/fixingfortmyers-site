"""Run the portable synthetic scanner checks from this directory with Python -I -B.

Exclude browser launches, POSIX permissions, signals and fcntl-dependent tests.
The audit hook detects accidental side effects in these trusted fixtures. It is
not a security sandbox for arbitrary code. Run only as a separate test process.
"""
from contextlib import redirect_stderr, redirect_stdout
import io
import os
from pathlib import Path
import sys
import tempfile
import unittest


MODULES = (
    'test_beside_acquisition_integrity', 'test_beside_alerts', 'test_beside_budget_envelope',
    'test_beside_capture_diagnostics', 'test_beside_card_coverage', 'test_beside_evidence',
    'test_beside_extract', 'test_beside_identity', 'test_beside_intake', 'test_beside_keepalive',
    'test_beside_message_evidence', 'test_beside_message_times', 'test_beside_reception_copy',
    'test_beside_refresh_runner', 'test_beside_review_bridge', 'test_beside_review_clarity',
    'test_beside_runner_reliability', 'test_beside_scan_now', 'test_beside_schedule',
    'test_beside_skip_threads', 'test_beside_sparse_contact', 'test_beside_uia',
    'test_beside_visible_evidence', 'test_beside_worker_transport', 'test_capture_beside_linux',
    'test_lead_followup', 'test_reconcile_dashboard', 'test_sync_dashboard',
)
EXCLUDED = (
    'test_capture_beside_linux.RealDomExtraction.',
    'test_capture_beside_linux.SafetyAndWiring.test_private_create_only_output',
    'test_beside_scan_now.ScanNowTests.test_scan_now_runs_manual_under_lock',
    'test_beside_scan_now.ScanNowTests.test_scan_now_refuses_when_capture_running',
)


def cases(suite):
    for test in suite:
        if isinstance(test, unittest.TestSuite):
            yield from cases(test)
        elif not test.id().startswith(EXCLUDED):
            yield test


def main():
    base = Path(__file__).resolve().parent
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(base))
    blocked = []
    with tempfile.TemporaryDirectory(dir=base, prefix='private-synthetic-') as root:
        tempfile.tempdir = root

        def check(event, args):
            deny = event in ('subprocess.Popen', 'os.system', 'os.startfile', 'os.kill', 'os.spawn',
                             'os.exec', 'socket.connect', 'socket.getaddrinfo', 'socket.sendto', 'urllib.Request')
            if event == 'open' and isinstance(args[0], (str, bytes)):
                path = Path(os.fsdecode(args[0])).absolute()
                if args[2] & (os.O_WRONLY | os.O_RDWR | os.O_CREAT):
                    deny = not path.is_relative_to(root)
                elif os.name == 'nt':
                    deny = not any(path.is_relative_to(p) for p in (base, sys.prefix, sys.base_prefix))
            if deny:
                blocked.append(event)
                raise RuntimeError('offline_test_boundary')

        sys.addaudithook(check)
        with redirect_stdout(io.StringIO()), redirect_stderr(io.StringIO()):
            suite = unittest.TestSuite(cases(unittest.defaultTestLoader.loadTestsFromNames(MODULES)))
            result = unittest.TestResult()
            suite.run(result)
        print(f'{result.testsRun} tests, {len(result.skipped)} skipped, {len(result.errors)} errors, '
              f'{len(result.failures)} failures, {len(blocked)} blocked actions')
        for test, _ in result.errors + result.failures:
            print(test.id().split(' (')[0])
        if blocked:
            print('Blocked operations', sorted(set(blocked)))
        return int(not result.wasSuccessful() or bool(blocked) or not result.testsRun)


if __name__ == '__main__':
    raise SystemExit(main())
