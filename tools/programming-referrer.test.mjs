// An ad click ID in the module programming landing address must not be repeated
// in requests for page files. Home and request-a-repair already set this policy.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import {spawn, spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const PAGE = 'module-programming-fort-myers.html';
const POLICY = '<meta name="referrer" content="strict-origin">';

test('the module programming page limits the referrer before the first file is requested', () => {
  const html = read(PAGE);
  const policy = html.indexOf(POLICY);
  assert.ok(policy >= 0 && policy < html.search(/<(link|script|img)\b/i), PAGE);
  assert.equal(html.split(POLICY).length - 1, 1, PAGE);
  assert.match(read('index.html'), /<meta name="referrer" content="strict-origin">/);
  assert.match(read('request-a-repair.html'), /<meta name="referrer" content="strict-origin">/);
});

function chromeBinary() {
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = spawnSync('which', [name], {encoding: 'utf8'});
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim();
  }
  return '';
}

test('Chrome does not repeat a programming-page click ID in same-origin requests', {timeout: 30000}, async t => {
  const chrome = chromeBinary();
  if (!chrome) {
    t.skip('Chrome is not installed');
    return;
  }

  const clickId = 'PROGRAMMINGCLICKIDLEAKTEST';
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'application/javascript',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff2': 'font/woff2',
  };
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    requests.push({path: url.pathname, referer: req.headers.referer || ''});
    let name;
    try {
      name = decodeURIComponent(url.pathname).replace(/^\//, '') || 'index.html';
    } catch {
      res.writeHead(400);
      res.end();
      return;
    }
    if (!path.extname(name)) name += '.html';
    const target = path.resolve(root, name);
    if (!target.startsWith(root + path.sep) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    res.setHeader('Content-Type', types[path.extname(target)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.end(fs.readFileSync(target));
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'programming-referrer-'));
  const child = spawn(chrome, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    `--user-data-dir=${userData}`,
    '--remote-debugging-port=0',
    'about:blank',
  ], {stdio: ['ignore', 'pipe', 'pipe']});

  t.after(() => {
    child.kill('SIGKILL');
    server.close();
    fs.rmSync(userData, {recursive: true, force: true, maxRetries: 5, retryDelay: 100});
  });

  const debugPort = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Chrome debug port timeout')), 15000);
    let buf = '';
    child.stderr.on('data', chunk => {
      buf += chunk.toString();
      const match = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (match) {
        clearTimeout(timer);
        resolve(Number(match[1]));
      }
    });
    child.on('exit', code => {
      clearTimeout(timer);
      reject(new Error('Chrome exited ' + code));
    });
  });

  const version = await fetch(`http://127.0.0.1:${debugPort}/json/version`).then(r => r.json());
  const ws = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', reject);
  });
  t.after(() => ws.close());

  let nextId = 0;
  const pending = new Map();
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    if (msg.id && pending.has(msg.id)) {
      const waiter = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) waiter.reject(new Error(JSON.stringify(msg.error)));
      else waiter.resolve(msg.result);
    }
  });
  const send = (method, params = {}, sessionId) => {
    const id = ++nextId;
    ws.send(JSON.stringify({id, method, params, ...(sessionId ? {sessionId} : {})}));
    return new Promise((resolve, reject) => pending.set(id, {resolve, reject}));
  };

  const {targetId} = await send('Target.createTarget', {url: 'about:blank'});
  const {sessionId} = await send('Target.attachToTarget', {targetId, flatten: true});
  await send('Page.enable', {}, sessionId);
  const loaded = new Promise(resolve => {
    const onMsg = event => {
      const msg = JSON.parse(event.data);
      if (msg.sessionId === sessionId && msg.method === 'Page.loadEventFired') {
        ws.removeEventListener('message', onMsg);
        resolve();
      }
    };
    ws.addEventListener('message', onMsg);
  });
  await send('Page.navigate', {
    url: `${origin}/module-programming-fort-myers?gclid=${clickId}`,
  }, sessionId);
  await loaded;
  await new Promise(resolve => setTimeout(resolve, 2000));

  const sameOrigin = requests.filter(entry => entry.path);
  const leaking = sameOrigin.filter(entry => entry.referer.includes(clickId));
  assert.ok(sameOrigin.length >= 19, `expected the programming page assets, got ${sameOrigin.length}`);
  assert.equal(leaking.length, 0, leaking.map(entry => entry.path + ' ' + entry.referer).join('\n'));
  // Fonts named in the shared stylesheet send that file as the referrer. The
  // click ID still stays out of every same-origin request.
  const fontStylesheet = origin + '/self-hosted-fonts.css?v=20261227-referrer';
  for (const entry of sameOrigin) {
    if (!entry.referer) continue;
    assert.ok(
      entry.referer === origin + '/' || entry.referer === fontStylesheet,
      entry.path + ' ' + entry.referer,
    );
  }
});
