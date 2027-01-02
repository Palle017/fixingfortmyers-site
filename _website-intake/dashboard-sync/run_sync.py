"""Quiet deterministic sync runner for Windows Task Scheduler; no customer content in status."""
from datetime import datetime, timezone
import json
from pathlib import Path
import subprocess
import sys
from time import monotonic

RUN_STARTED = monotonic()

ROOT = Path(__file__).resolve().parent
PRIVATE = ROOT.parent / 'dashboard-sync-private'
try:
    result = subprocess.run([sys.executable, str(ROOT / 'sync_dashboard.py'), '--config', str(PRIVATE / 'config.json')], capture_output=True, text=True, timeout=150, creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    raw = result.stdout.strip() or result.stderr.strip()
    try:
        detail = json.loads(raw)
    except (json.JSONDecodeError, ValueError):
        detail = {'ok': False, 'error': 'unexpected_sync_output'}
    status = {'checked_at': datetime.now(timezone.utc).isoformat(), 'exit_code': result.returncode, 'result': detail}
except Exception:
    status = {'checked_at': datetime.now(timezone.utc).isoformat(), 'exit_code': 1, 'result': {'ok': False, 'error': 'runner_failed'}}
PRIVATE.mkdir(exist_ok=True)
temporary = PRIVATE / 'last-run.tmp'
temporary.write_text(json.dumps(status, indent=2), encoding='utf-8')
temporary.replace(PRIVATE / 'last-run.json')
# Compare authoritative cloud IDs and completed Beside scans with the live dashboard.
# This does not scrape Beside, emit a fake heartbeat, or change owner decisions.
try:
    from reconcile_dashboard import run as reconcile_dashboard
    status['reconciliation'] = reconcile_dashboard(budget_seconds=max(0, min(45, 170-(monotonic()-RUN_STARTED))))
except Exception:
    status['reconciliation'] = {'ok': False, 'delivery_ok': False, 'error': 'reconciliation_failed'}
if not status['reconciliation'].get('ok'):
    status['exit_code'] = 1
status['legacy_sync_scope'] = 'Local legacy snapshot only. Authoritative source coverage is in reconciliation.'
temporary.write_text(json.dumps(status, indent=2), encoding='utf-8')
temporary.replace(PRIVATE / 'last-run.json')

# Optional real acquisition worker: the existing task polls explicit dashboard jobs.
# Readiness is proved against the signed-in source before publishing a heartbeat.
try:
    worker_enabled = json.loads((PRIVATE / 'config.json').read_text(encoding='utf-8-sig')).get('beside_refresh_enabled') is True
    if worker_enabled:
        from beside_refresh_runner import run_windows_slot as refresh_beside
        status['beside_refresh'] = refresh_beside(budget_seconds=max(0, min(145, 165-(monotonic()-RUN_STARTED))))
        if not status['beside_refresh'].get('ok'):
            status['exit_code'] = 1
        elif status['beside_refresh'].get('fresh_scan_performed'):
            status['reconciliation'] = reconcile_dashboard(budget_seconds=max(0, min(25, 170-(monotonic()-RUN_STARTED))))
            if not status['reconciliation'].get('ok'):
                status['exit_code'] = 1
    else:
        status['beside_refresh'] = {'enabled': False, 'fresh_scan_performed': False}
except Exception:
    status['beside_refresh'] = {'ok': False, 'error': 'beside_worker_failed', 'fresh_scan_performed': False}
    status['exit_code'] = 1
temporary.write_text(json.dumps(status, indent=2), encoding='utf-8')
temporary.replace(PRIVATE / 'last-run.json')

# Optional Beside failure alerts (off until beside_alerts.enabled); never changes the exit code.
try:
    import beside_alerts
    status['beside_alerts'] = beside_alerts.run(json.loads((PRIVATE / 'config.json').read_text(encoding='utf-8-sig')),
                                                status.get('beside_refresh'), PRIVATE)
except Exception:
    status['beside_alerts'] = {'ok': False, 'error': 'beside_alerts_failed'}
temporary.write_text(json.dumps(status, indent=2), encoding='utf-8')
temporary.replace(PRIVATE / 'last-run.json')

# Nudge Tony, then Raj, about untouched new leads. Off until followup.enabled in the private config;
# its failure never changes the lead-sync receipt or exit.
try:
    if 170-(monotonic()-RUN_STARTED) < 20:
        raise TimeoutError()
    import lead_followup
    sync_config = json.loads((PRIVATE / 'config.json').read_text(encoding='utf-8-sig'))
    followup = lead_followup.run(sync_config, lambda: lead_followup.owner_baseline(sync_config), PRIVATE)
    status['followup'] = {k: followup.get(k) for k in ('ok', 'enabled', 'pushes_sent', 'pushes_failed', 'error')}
except Exception:
    status['followup'] = {'ok': False, 'error': 'followup_failed'}
temporary.write_text(json.dumps(status, indent=2), encoding='utf-8')
temporary.replace(PRIVATE / 'last-run.json')

# SEO has its own daily receipt; its failure never changes the lead-sync receipt or exit.
try:
    from collect_seo import collect
    # Keep the existing three-minute task limit, including a slow lead-sync attempt.
    collect(PRIVATE, timeout_seconds=max(5, min(75, 170 - (monotonic() - RUN_STARTED))))
except Exception:
    pass
sys.exit(status['exit_code'])
